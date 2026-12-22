import test, { after, before } from "node:test"; import assert from "node:assert/strict"; import { readFileSync } from "node:fs";
import { pool, rows, one } from "../lib/db.ts"; import * as B from "../lib/bookings.ts"; import { balances, profitAndLoss, BOOKING_MONEY, due } from "../lib/books.ts"; import { addDays, today, monthStart, addMonths } from "../lib/dates.ts"; import { toPaise } from "../lib/money.ts";
if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Refusing to run: DATABASE_URL must be a test database");
const T = today(), stay = (home: any, a: number, n: number, adults = 2) => ({ home, checkIn: addDays(T, a), checkOut: addDays(T, a + n), adults, children: 0, infants: 0 });
const who = (i = 0) => ({ name: "Test Guest", phone: "98765" + String(10000 + i), email: "" });
let k = 0; const order = async (b: any) => { const id = "order_" + ++k; await pool().query("update bookings set order_id=$2 where id=$1", [b.id, id]); return id; };
before(async () => { await pool().query("drop schema public cascade; create schema public"); await pool().query(readFileSync("db/schema.sql", "utf8")); });
after(() => pool().end());
test("40 people race for the same dates and one wins", async () => {
  const r = await Promise.allSettled(Array.from({ length: 40 }, (_, i) => B.createBooking(stay(["papa", "farm"][i % 2], 100, 2), who(i), { source: "website", hold: true })));
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1); assert.ok(r.filter((x) => x.status === "rejected").every((x: any) => x.reason instanceof B.UserError));
});
test("whole farm and single villas block each other; back-to-back is fine", async () => {
  await B.createBooking(stay("nest", 110, 2), who(), { source: "phone" });
  await assert.rejects(B.createBooking(stay("farm", 111, 2), who(), { source: "phone" }), B.UserError);
  await B.createBooking(stay("papa", 110, 2), who(), { source: "phone" }); await B.createBooking(stay("farm", 112, 1), who(), { source: "phone" });
  await assert.rejects(B.addBlock("nest", addDays(T, 112), addDays(T, 112), "x"), B.UserError);
});
test("one payment reported three times counts once", async () => {
  const b = await B.createBooking(stay("nest", 120, 1), who(), { source: "website", hold: true }), o = await order(b), p = { id: "pay_a", order_id: o, amount: b.advance_paise, fee: 100 };
  const r = await Promise.all([1, 2, 3].map(() => B.recordOnlinePayment(p))); assert.equal(r.filter((x) => x!.isNew).length, 1);
  assert.equal((await one("select status from bookings where id=$1", [b.id])).status, "confirmed"); assert.equal((await rows("select 1 from payments where booking_id=$1", [b.id])).length, 1);
});
test("paying late: confirmed if free, flagged if taken, money kept on record", async () => {
  const lapse = (b: any) => pool().query("update bookings set hold_expires_at=now()-interval '1 minute' where id=$1", [b.id]);
  const a = await B.createBooking(stay("nest", 130, 1), who(1), { source: "website", hold: true }), oa = await order(a); await lapse(a);
  const c = await B.createBooking(stay("nest", 130, 1), who(2), { source: "phone" }); assert.ok(c.id);
  const r = await B.recordOnlinePayment({ id: "pay_late", order_id: oa, amount: a.advance_paise }); assert.equal(r!.booking.status, "review");
  assert.equal((await rows("select 1 from nights where booking_id=$1", [c.id])).length, 1); assert.equal((await rows("select 1 from payments where booking_id=$1", [a.id])).length, 1);
  const d = await B.createBooking(stay("nest", 135, 1), who(3), { source: "website", hold: true }), od = await order(d); await lapse(d); await B.dropHold(d.id);
  assert.equal((await B.recordOnlinePayment({ id: "pay_late2", order_id: od, amount: d.advance_paise }))!.booking.status, "confirmed");
});
test("too little money never confirms; a changed price is refused; limits hold", async () => {
  const b = await B.createBooking(stay("nest", 140, 1), who(4), { source: "website", hold: true }), o = await order(b);
  assert.equal((await B.recordOnlinePayment({ id: "pay_small", order_id: o, amount: 100 }))!.booking.status, "review");
  await assert.rejects(B.createBooking(stay("nest", 150, 1), who(), { source: "website", expectPaise: 1 }), /price/); await assert.rejects(B.createBooking(stay("nest", 150, 1, 4), who(), { source: "website" }), /up to 3/);
  await assert.rejects(B.createBooking(stay("nest", -3, 1), who(), { source: "website" }), /past/);
  for (let i = 0; i < 3; i++) await B.createBooking(stay("nest", 160 + i, 1), who(50 + i), { source: "website", hold: true, visitor: "v" });
  await assert.rejects(B.createBooking(stay("nest", 170, 1), who(60), { source: "website", hold: true, visitor: "v" }), /unpaid/);
});
test("books: income only at check-out, GST apart, cash ties out", async () => {
  await pool().query("truncate bookings, payments, nights, charges, expenses, transfers cascade");
  const m = monthStart(T), range: [string, string] = [m, addMonths(m, 1)];
  const b = await B.createBooking(stay("nest", 0, 1), who(), { source: "phone", totalPaise: toPaise(10500) });
  await pool().query("insert into payments(booking_id,kind,account,amount_paise,paid_on) values($1,'payment','cash',$2,$3)", [b.id, toPaise(5000), T]);
  assert.equal((await profitAndLoss(...range)).totalIncome, 0); assert.equal((await balances()).advances, toPaise(5000));
  await pool().query("insert into charges(booking_id,description,amount_paise) values($1,'Dinner',$2)", [b.id, toPaise(2100)]);
  await B.checkOut(b.id); let s = await profitAndLoss(...range); assert.equal(s.totalIncome, toPaise(12000)); assert.equal(s.gst, toPaise(600)); assert.equal(s.income.extras, toPaise(2000));
  let x = await balances(); assert.equal(x.receivable, toPaise(7600)); assert.equal(x.advances, 0);
  await pool().query("insert into expenses(spent_on,category,description,amount_paise,account) values($1,'Other','x',$2,'cash')", [T, toPaise(1000)]);
  await pool().query("insert into transfers(moved_on,from_account,to_account,amount_paise) values($1,'cash','bank',$2)", [T, toPaise(500)]);
  x = await balances(); assert.equal(x.cash, toPaise(3500)); assert.equal(x.bank, toPaise(500)); assert.equal((await profitAndLoss(...range)).profit, toPaise(11000));
  assert.match((await one("select invoice_no n from bookings where id=$1", [b.id])).n, /^FF\/\d{4}-\d\d\/0001$/);
});
test("cancelling keeps the right share and frees the dates", async () => {
  const b = await B.createBooking(stay("nest", 10, 1), who(), { source: "phone", totalPaise: toPaise(10000) });
  await pool().query("insert into payments(booking_id,kind,account,amount_paise,paid_on) values($1,'payment','bank',$2,$3)", [b.id, toPaise(5000), T]);
  await B.cancelBooking(b.id, null); const r = await one(BOOKING_MONEY + " where b.id=$1", [b.id]);
  assert.equal(r.cancel_charge_paise, toPaise(1750)); assert.equal(due(r).refundDue, toPaise(3250)); await B.createBooking(stay("nest", 10, 1), who(), { source: "phone" });
});
test("changing dates keeps a booking whole even when the new dates are taken", async () => {
  const b = await B.createBooking(stay("papa", 20, 2), who(), { source: "phone" }); await B.createBooking(stay("papa", 25, 1), who(), { source: "phone" });
  await assert.rejects(B.changeStay(b.id, stay("papa", 24, 2), null), B.UserError); assert.equal((await rows("select 1 from nights where booking_id=$1", [b.id])).length, 2);
  await B.changeStay(b.id, stay("papa", 21, 2), null); assert.equal((await rows("select 1 from nights where booking_id=$1", [b.id])).length, 2);
});
test("meals: guests choose until 24 hours before, staff bill them, and billed ones stay put", async () => {
  const { getConfig, save } = await import("../lib/settings.ts"), { tx } = await import("../lib/db.ts"); await save("config", { mealLunch: 500, mealTea: 200, mealDinner: 600 }); const cfg = await getConfig();
  const d = (n: number) => addDays(T, n), v = { people: 4, picks: [`${d(300)}:lunch`, `${d(300)}:dinner`], notes: "No garlic", shown: 440000 };
  const b = await B.createBooking(stay("papa", 300, 2), who(), { source: "website", hold: true, meals: v }), list = () => rows("select * from meal_orders where booking_id=$1 order by day, meal", [b.id]);
  assert.equal((await list()).length, 2); assert.equal(b.total_paise, b.quote.totalPaise);
  const set = (x: any) => tx((db) => B.saveMeals(db, b, cfg, x));
  await assert.rejects(set({ ...v, shown: 1 }), /charges have just changed/); await assert.rejects(set({ ...v, picks: [`${d(302)}:lunch`], shown: 200000 }), /days of your stay/); await assert.rejects(set({ ...v, people: 99, shown: 99 * 110000 }), /how many/);
  const c = await one("insert into charges(booking_id,description,amount_paise) values($1,'Dinner',240000) returning id", [b.id]); await pool().query("update meal_orders set charge_id=$2 where booking_id=$1 and meal='dinner'", [b.id, c!.id]);
  await set({ people: 2, picks: [`${d(301)}:tea`], notes: "", shown: 40000 }); assert.deepEqual((await list()).map((m) => [m.meal, m.people]), [["dinner", 4], ["tea", 2]]);
  await pool().query("update bookings set status='confirmed', hold_expires_at=null where id=$1", [b.id]); await B.changeStay(b.id, stay("papa", 300, 1), null); assert.deepEqual((await list()).map((m) => m.meal), ["dinner"]);
  const soon = await B.createBooking(stay("nest", 0, 1), who(), { source: "phone" }); await assert.rejects(tx((db) => B.saveMeals(db, soon, cfg, { people: 2, picks: [`${T}:dinner`], notes: "", shown: 120000 })), /24 hours/);
});
