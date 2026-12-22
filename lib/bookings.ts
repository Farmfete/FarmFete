import { randomBytes } from "node:crypto";
import { HOMES, HOME_NAME, units, type Config, type Home, type Unit } from "./config.ts";
import { addDays, isDate, nightsBetween, today, fy } from "./dates.ts";
import { one, pool, rows, tx, type Db } from "./db.ts";
import { cancelPercent, nightPrice, quote, type Rule } from "./pricing.ts";
import { getConfig, getContent, getRules } from "./settings.ts";
import { MEALS, mealPrice, mealsOpen, mealsTotal, mostPlates, type Meal, type MealChoice } from "./meals.ts";
import { byKind, cleanDishes, countDishes, parseMenu } from "./menu.ts";

/** A problem worth showing to the person, as opposed to a fault. */
export class UserError extends Error {}
export type StayInput = { home: Home; checkIn: string; checkOut: string; adults: number; children: number; infants: number };
export type Person = { name: string; phone: string; email?: string | null; notes?: string | null };

export function checkStay(s: StayInput, cfg: Config, opts: { past?: boolean } = {}) {
  if (!HOMES.includes(s.home)) throw new UserError("Choose a villa.");
  if (!isDate(s.checkIn) || !isDate(s.checkOut) || s.checkOut <= s.checkIn) throw new UserError("Choose a check-in and a later check-out date.");
  const nights = nightsBetween(s.checkIn, s.checkOut).length;
  if (nights > 30) throw new UserError("For stays longer than 30 nights, please call us.");
  if (!opts.past && s.checkIn < today()) throw new UserError("Check-in can’t be in the past.");
  if (s.checkIn > addDays(today(), 365)) throw new UserError("We take bookings up to a year ahead.");
  for (const n of [s.adults, s.children, s.infants]) if (!Number.isInteger(n) || n < 0) throw new UserError("Check the number of guests.");
  if (s.adults < 1) throw new UserError("At least one adult has to stay.");
  if (s.adults + s.children > cfg.max[s.home]) throw new UserError(`${HOME_NAME[s.home]} takes up to ${cfg.max[s.home]} guests aged 5 and over.`);
  if (s.infants > 6) throw new UserError("For more than 6 children under 5, please call us.");
}
export function checkPerson(p: Person): Person {
  const name = String(p.name ?? "").trim().slice(0, 100), digits = String(p.phone ?? "").replace(/[^\d+]/g, ""), email = String(p.email ?? "").trim().slice(0, 200);
  if (name.length < 2) throw new UserError("Enter the guest’s name.");
  if (!/^\+?\d{10,15}$/.test(digits)) throw new UserError("Enter a phone number with at least 10 digits.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError("Check the email address.");
  return { name, phone: digits, email: email || null, notes: String(p.notes ?? "").trim().slice(0, 1000) || null };
}

/** Frees the nights of unpaid holds that have run out. */
export async function releaseExpired(db: Db) {
  await db.query(`with x as (update bookings set status='expired' where status='hold' and hold_expires_at < clock_timestamp() returning id) delete from nights where booking_id in (select id from x)`);
}
/** Takes every night or none. The primary key on (unit, night) refuses a double booking. */
async function claim(db: Db, home: Home, dates: string[], col: "booking_id" | "block_id", id: number) {
  const r = await db.query(`insert into nights(unit, night, ${col}) select u, n, $3 from unnest($1::text[]) u cross join unnest($2::date[]) n order by 1,2 on conflict do nothing`, [units(home), dates, id]);
  if (r.rowCount !== units(home).length * dates.length) throw new UserError("Those dates have just been taken. Please choose other dates.");
}

export async function availability(from: string, to: string, db: Db = pool()) {
  const taken = await rows<{ unit: Unit; night: string }>(`select n.unit, n.night from nights n left join bookings b on b.id=n.booking_id
    where n.night >= $1 and n.night < $2 and not (b.status is not null and b.status='hold' and b.hold_expires_at < now())`, [from, to], db);
  return new Set(taken.map((t) => `${t.unit}:${t.night}`));
}
export async function calendar(from: string, to: string) {
  const [taken, cfg, rules] = await Promise.all([availability(from, to), getConfig(), getRules()]);
  return nightsBetween(from, to).map((date) => ({ date, homes: Object.fromEntries(HOMES.map((h) => { const p = nightPrice(h, date, cfg, rules);
    return [h, { free: date >= today() && units(h).every((u) => !taken.has(`${u}:${date}`)), price: p.room / 100, label: p.labels[0] ?? null }]; })) as Record<Home, { free: boolean; price: number; label: string | null }> }));
}

const newCode = () => "FF" + Array.from(randomBytes(5), (b) => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[b % 31]).join("");
export async function createBooking(s: StayInput, person: Person, o: { source: string; hold?: boolean; visitor?: string; totalPaise?: number; expectPaise?: number; past?: boolean; meals?: MealChoice | null }) {
  return tx(async (db) => {
    const cfg = await getConfig(db), rules: Rule[] = await getRules(db);
    checkStay(s, cfg, { past: o.past }); const p = checkPerson(person);
    await releaseExpired(db);
    if (o.visitor) {
      const n = await one(`select count(*) n from bookings where status='hold' and (visitor=$1 or phone=$2)`, [o.visitor, p.phone], db);
      if (n.n >= 3) throw new UserError("You already have unpaid bookings waiting. They clear after 15 minutes, or you can call us.");
    }
    const q = quote(s, cfg, rules);
    if (o.expectPaise != null && o.expectPaise !== q.totalPaise) throw new UserError("The price for these dates has just changed. Please check the new total and try again.");
    if (o.totalPaise != null) { q.totalPaise = o.totalPaise; q.advancePaise = Math.min(q.advancePaise, o.totalPaise); }
    const b = await one(`insert into bookings(code,token,home,check_in,check_out,adults,children,infants,name,phone,email,notes,source,status,quote,total_paise,gst_pct,advance_paise,hold_expires_at,visitor)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18, case when $14='hold' then clock_timestamp() + make_interval(mins => $19) end, $20) returning *`,
      [newCode(), randomBytes(18).toString("base64url"), s.home, s.checkIn, s.checkOut, s.adults, s.children, s.infants, p.name, p.phone, p.email, p.notes, o.source, o.hold ? "hold" : "confirmed", JSON.stringify(q), q.totalPaise, q.gstPct, q.advancePaise, cfg.holdMinutes, o.visitor ?? null], db);
    await claim(db, s.home, nightsBetween(s.checkIn, s.checkOut), "booking_id", b.id);
    if (o.meals && (o.meals.picks?.length || countDishes(o.meals.dishes))) await saveMeals(db, b, cfg, o.meals);
    return b;
  });
}

/** Replaces the guest's meal requests, leaving any already on the bill. Meals are paid at check-out, so they never change the advance. */
export async function saveMeals(db: Db, b: any, cfg: Config, v: MealChoice) {
  if (!mealsOpen(b.check_in)) throw new UserError("Meals need 24 hours’ notice before check-in. Please message us and we’ll see what the kitchen can do.");
  const days = nightsBetween(b.check_in, b.check_out), picks = [...new Set(Array.isArray(v?.picks) ? v.picks : [])];
  for (const p of picks) { const [d, m, x] = String(p).split(":"); if (x !== undefined || !days.includes(d) || !MEALS.includes(m as Meal)) throw new UserError("Choose meals for the days of your stay."); }
  if (!Number.isInteger(v.people) || v.people < 1 || v.people > mostPlates(cfg.max, b.home)) throw new UserError("Check how many people are eating.");
  if ((v.shown ?? null) !== mealsTotal(cfg, { ...v, picks })) throw new UserError("Meal charges have just changed. Please refresh the page and check them.");
  await db.query("delete from meal_orders where booking_id=$1 and charge_id is null", [b.id]);
  for (const p of picks) { const [d, m] = p.split(":"); await db.query("insert into meal_orders(booking_id,day,meal,people,price_paise) values($1,$2,$3,$4,$5) on conflict (booking_id,day,meal) do nothing", [b.id, d, m, v.people, mealPrice(cfg, m as Meal)]); }
  const ordered = (await rows("select distinct meal from meal_orders where booking_id=$1", [b.id], db)).map((r) => r.meal), dishes = cleanDishes(v.dishes, byKind(parseMenu((await getContent(db)).dishes)), [...ordered, "breakfast"]);
  await db.query("update bookings set meal_notes=$2, meal_dishes=$3 where id=$1", [b.id, String(v.notes ?? "").trim().slice(0, 1000) || null, countDishes(dishes) ? JSON.stringify(dishes) : null]);
}

/** Lets go of a hold when starting the payment failed. */
export const dropHold = (id: number) => tx(async (db) => { const r = await db.query(`update bookings set status='expired' where id=$1 and status='hold'`, [id]); if (r.rowCount) await db.query("delete from nights where booking_id=$1", [id]); });

/** Records an online payment once, however many times Razorpay or the browser reports it, and confirms the stay. */
export async function recordOnlinePayment(p: { id: string; order_id: string; amount: number; fee?: number | null; currency?: string }) {
  return tx(async (db) => {
    const b = await one("select * from bookings where order_id=$1 for update", [p.order_id], db);
    if (!b || (p.currency && p.currency !== "INR")) return null;
    const ins = await db.query(`insert into payments(booking_id,kind,account,amount_paise,fee_paise,paid_on,razorpay_id,note,created_by) values($1,'payment','razorpay',$2,$3,$4,$5,'Paid on the website','website') on conflict (razorpay_id) do nothing`, [b.id, p.amount, p.fee ?? 0, today(), p.id]);
    if (!ins.rowCount) { if (p.fee) await db.query("update payments set fee_paise=$2 where razorpay_id=$1 and fee_paise=0", [p.id, p.fee]); return { booking: b, paid: 0, isNew: false }; }
    const paid = (await one("select coalesce(sum(case kind when 'payment' then amount_paise else -amount_paise end),0) s from payments where booking_id=$1", [b.id], db)).s;
    let status = b.status;
    if (["hold", "expired"].includes(status)) {
      if (paid < b.advance_paise) status = "review";
      else {
        status = "confirmed";
        if (b.status === "expired") { // paid after the hold ran out: take the dates back if they are still free
          await db.query("savepoint s"); await releaseExpired(db);
          try { await claim(db, b.home, nightsBetween(b.check_in, b.check_out), "booking_id", b.id); }
          catch (e) { if (!(e instanceof UserError)) throw e; await db.query("rollback to savepoint s"); status = "review"; }
        }
      }
      await db.query("update bookings set status=$2, hold_expires_at=null where id=$1", [b.id, status]);
    }
    return { booking: { ...b, status }, paid, isNew: true };
  });
}

export async function addBlock(home: Home, from: string, to: string, reason: string) {
  if (!HOMES.includes(home) || !isDate(from) || !isDate(to) || to < from) throw new UserError("Choose a first and last night.");
  if (nightsBetween(from, to).length > 366) throw new UserError("Block up to a year at a time.");
  return tx(async (db) => { await releaseExpired(db); const b = await one("insert into blocks(home,date_from,date_to,reason) values($1,$2,$3,$4) returning id", [home, from, to, reason || "Blocked"], db);
    try { await claim(db, home, nightsBetween(from, addDays(to, 1)), "block_id", b.id); } catch (e) { throw e instanceof UserError ? new UserError("Some of those nights are already booked or blocked.") : e; } });
}

export async function changeStay(id: number, s: StayInput, totalPaise: number | null) {
  return tx(async (db) => {
    const b = await one("select * from bookings where id=$1 for update", [id], db), cfg = await getConfig(db);
    if (!b || !["confirmed", "review"].includes(b.status)) throw new UserError("Only a confirmed booking can be changed.");
    checkStay(s, cfg, { past: true }); await releaseExpired(db);
    await db.query("delete from nights where booking_id=$1", [id]);
    await claim(db, s.home, nightsBetween(s.checkIn, s.checkOut), "booking_id", id);
    const q = quote(s, cfg, await getRules(db)); if (totalPaise != null) q.totalPaise = totalPaise;
    q.gstPct = b.gst_pct;
    await db.query("update bookings set home=$2,check_in=$3,check_out=$4,adults=$5,children=$6,infants=$7,quote=$8,total_paise=$9,status='confirmed' where id=$1", [id, s.home, s.checkIn, s.checkOut, s.adults, s.children, s.infants, JSON.stringify(q), q.totalPaise]);
    await db.query("delete from meal_orders where booking_id=$1 and charge_id is null and (day < $2 or day >= $3)", [id, s.checkIn, s.checkOut]);
  });
}

export async function checkOut(id: number) {
  return tx(async (db) => {
    const b = await one("select * from bookings where id=$1 for update", [id], db);
    if (b?.status !== "confirmed") throw new UserError("Only a confirmed booking can be checked out.");
    const t = today(); if (b.check_in > t) throw new UserError("This stay hasn’t started yet.");
    const year = fy(t), key = `invoice:${year}`;
    const n = (await one(`insert into settings(key,value) values($1,'1') on conflict(key) do update set value=to_jsonb((settings.value)::text::int + 1) returning value`, [key], db)).value;
    await db.query("update bookings set status='checked_out', checked_out_on=$2, invoice_no=$3 where id=$1", [id, t, `FF/${year}/${String(n).padStart(4, "0")}`]);
    await db.query("delete from nights where booking_id=$1 and night >= $2", [id, t]); // an early departure frees the rest
  });
}

export async function cancelBooking(id: number, chargePaise: number | null) {
  return tx(async (db) => {
    const b = await one("select * from bookings where id=$1 for update", [id], db);
    if (!b || !["confirmed", "review", "hold"].includes(b.status)) throw new UserError("This booking can’t be cancelled.");
    const paid = (await one("select coalesce(sum(case kind when 'payment' then amount_paise else -amount_paise end),0) s from payments where booking_id=$1", [id], db)).s;
    const charge = b.status === "review" ? chargePaise ?? 0 : chargePaise ?? Math.round((paid * cancelPercent(b.check_in)) / 100);
    if (!Number.isFinite(charge) || charge < 0 || charge > paid) throw new UserError("The amount kept can’t be more than the guest has paid.");
    await db.query("update bookings set status='cancelled', cancelled_on=$2, cancel_charge_paise=$3, hold_expires_at=null where id=$1", [id, today(), charge]);
    await db.query("delete from nights where booking_id=$1", [id]);
  });
}
