/**
 * Staff PWA panels against the real database: the caretaker's arrivals (amount to collect =
 * balance + deposit), check-in (IDs, headcount → extra-guest charge + manager alert, payment),
 * extras on the spot, check-out (inspection, damage with photo, deposit deduction and cash
 * return), incidents, the blind closing cash count; the kitchen's meal calendar, prep sheet and
 * purchases (no amounts, no guest contact); SOPs (role-filtered, phones resolved, Owner-edited);
 * and the offline snapshot.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {}, revalidateTag: () => {}, revalidatePath: () => {} }));

import { randomUUID } from "node:crypto";
import { addDays, todayLocal } from "@/lib/format/dates";
import { memoryStorage } from "@/server/storage";
import { bookingLedger } from "@/server/payments/settle";
import { createOfflineBooking } from "@/server/bookings/backoffice";
import { recordPayment, verifyReceipt } from "@/server/bookings/backoffice-money";
import {
  addExtra, addIdPhoto, arrivalsBoard, checkInSheet, checkOutSheet, completeCheckIn, completeCheckOut, confirmIds, extraMeal, incidentLog, myCashCount,
  recordHeadcount, reportDamage, reportIncident, saveInspection, settleDeposit, submitCashCount, tellManager,
} from "@/server/caretaker/desk";
import { mealCalendar, myPurchases, prepSheet, submitPurchase } from "@/server/kitchen/panel";
import { saveSop, sopAdminList, sopDetail, sopForEdit, sopLibrary } from "@/server/staff/sops";
import { offlineSnapshot } from "@/server/staff/offline";
import { db, seed, staffActor } from "../support/actors";

const storage = memoryStorage();
const photo = (name = "p.jpg") => new File([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3, Math.floor(Math.random() * 255)])], name, { type: "image/jpeg" });
const acct = async (code: string) => (await db().ledgerAccount.findFirstOrThrow({ where: { code }, select: { id: true } })).id;
const alerts = async (bookingId: string | null, kind: string) =>
  (await db().outboxEvent.findMany({ where: { type: "staff.alert", ...(bookingId ? { bookingId } : {}) }, select: { data: true } })).map((e) => e.data as { kind: string; roles: string[]; title: string; detail: string }).filter((d) => d.kind === kind);

let code = "";
let bookingId = "";
let today = "";
let guestPhone = "";

beforeAll(async () => {
  await db().membership.update({ where: { id: seed().staff.manager.membershipId }, data: { phone: "+919800000203" } });
  const p = await db().property.findUniqueOrThrow({ where: { id: seed().propertyId }, select: { timezone: true } });
  today = todayLocal(p.timezone);
  const manager = await staffActor("manager");
  const homes = await db().unit.findMany({ where: { propertyId: seed().propertyId, isActive: true, kind: { not: "WHOLE_PROPERTY" } }, select: { id: true }, orderBy: { sortOrder: "desc" } });
  guestPhone = `+9195${String(40_000_000 + Math.floor(Math.random() * 9_000_000)).padStart(8, "0")}`;
  let last: unknown;
  for (const h of homes) {
    try {
      const r = await createOfflineBooking.as(manager, {
        stay: { unitId: h.id, checkIn: today, checkOut: addDays(today, 1), adults: 2, childAges: [], bookingType: "CORPORATE" },
        guest: { name: "Ritu Sharma", phone: guestPhone, email: "ritu@example.com", occasion: "Anniversary", arrivalEta: "15:00", specialRequests: "Ground floor please" },
        securityDepositPaise: 500_000, payment: { mode: "on_account" },
      });
      code = r.code; bookingId = r.bookingId;
      break;
    } catch (e) { last = e; }
  }
  if (!code) throw last;
});

describe("caretaker: arrivals and check-in", () => {
  it("lists today's arrival with what to collect (balance + deposit) and the guest's phone", async () => {
    const board = await arrivalsBoard.as(await staffActor("caretaker"));
    const card = board.arrivals.find((c) => c.code === code)!;
    expect(card).toBeTruthy();
    expect(card.when).toBe("today");
    expect(card.phone).toBe(guestPhone);
    expect(card.occasion).toBe("Anniversary");
    const l = await bookingLedger(db(), bookingId);
    expect(card.balancePaise).toBe(l.duePaise);
    expect(card.depositDuePaise).toBe(500_000);
    expect(card.collectPaise).toBe(l.duePaise + 500_000);
    await expect(arrivalsBoard.as(await staffActor("kitchen"))).rejects.toThrow();
  });

  it("captures a missing ID photo for a new guest and records the IDs seen", async () => {
    const ct = await staffActor("caretaker");
    await expect(addIdPhoto.as(ct, code, { newGuestName: "Ritu Sharma", idType: "AADHAAR", idLast4: "1234" }, null, storage)).rejects.toThrow(/photo/);
    await addIdPhoto.as(ct, code, { newGuestName: "Ritu Sharma", idType: "AADHAAR", idLast4: "1234" }, photo(), storage);
    const sheet = await checkInSheet.as(ct, code);
    const g = sheet.guests.find((x) => x.name === "Ritu Sharma" && x.ids.length)!;
    expect(g.ids[0]).toMatchObject({ type: "AADHAAR", verified: true, byStaff: true });
    const doc = await db().guestIdDocument.findFirstOrThrow({ where: { id: g.ids[0].id }, select: { deleteDueAt: true, media: { select: { isPrivate: true } } } });
    expect(doc.media?.isPrivate).toBe(true);
    expect(doc.deleteDueAt.getTime()).toBeGreaterThan(Date.now() + 80 * 86_400_000);
    const r = await confirmIds.as(ct, code, [g.ids[0].id], "Matched the face");
    expect(r.verified).toBe(1);
  });

  it("an extra guest at the door is priced by the engine, billed, and the manager and kitchen are told", async () => {
    const ct = await staffActor("caretaker");
    const before = await bookingLedger(db(), bookingId);
    const same = await recordHeadcount.as(ct, code, { adults: 2, childAges: [], pets: 0 });
    expect(same.changed).toBe(false);
    const unit = await db().unit.findFirstOrThrow({ where: { bookingUnits: { some: { bookingId } } }, select: { baseOccupancy: true, maxOccupancy: true } });
    const arrived = Math.min(unit.maxOccupancy, unit.baseOccupancy + 1); // beyond what the base price covers
    const r = await recordHeadcount.as(ct, code, { adults: arrived, childAges: [], pets: 0 });
    expect(r.changed).toBe(true);
    const after = await bookingLedger(db(), bookingId);
    expect(r.chargePaise).toBeGreaterThan(0);
    expect(after.totalPaise - before.totalPaise).toBe(r.chargePaise);
    expect(after.duePaise).toBe(after.totalPaise - after.netPaidPaise);
    expect((await db().booking.findUniqueOrThrow({ where: { id: bookingId }, select: { adults: true } })).adults).toBe(arrived);
    const a = await alerts(bookingId, "checkin.headcount");
    expect(a.length).toBe(1);
    expect(a[0].roles).toEqual(["MANAGER"]);
    expect(a[0].title).toMatch(new RegExp(`${arrived} guests arrived, 2 booked`));
    expect(a[0].detail).toMatch(/Extra-guest charge/);
    expect(await db().outboxEvent.count({ where: { bookingId, type: "booking.changed" } })).toBeGreaterThan(0);
  });

  it("collects the balance by UPI (UTR) and the deposit in cash; the card shows nothing left to collect", async () => {
    const ct = await staffActor("caretaker");
    const l = await bookingLedger(db(), bookingId);
    await expect(recordPayment.as(ct, code, { purpose: "STAY", amountPaise: l.duePaise, method: "UPI_TO_BANK", accountId: await acct("1020") })).rejects.toThrow(/UTR/);
    await recordPayment.as(ct, code, { purpose: "STAY", amountPaise: l.duePaise, method: "UPI_TO_BANK", accountId: await acct("1020"), reference: `UTR${Date.now()}` });
    await recordPayment.as(ct, code, { purpose: "SECURITY_DEPOSIT", amountPaise: 500_000, method: "CASH", accountId: await acct("1011") });
    const card = (await arrivalsBoard.as(ct)).arrivals.find((c) => c.code === code)!;
    expect(card.collectPaise).toBe(0);
    expect(card.pendingPaise).toBe(l.duePaise + 500_000);
  });

  it("checks in; nothing owed so no 'not collected' alert; the manager then verifies the money", async () => {
    const ct = await staffActor("caretaker");
    await completeCheckIn.as(ct, code);
    expect((await db().booking.findUniqueOrThrow({ where: { id: bookingId }, select: { status: true } })).status).toBe("CHECKED_IN");
    expect(await alerts(bookingId, "checkin.owed")).toHaveLength(0);
    const manager = await staffActor("manager");
    for (const r of await db().receipt.findMany({ where: { status: "PENDING_VERIFICATION", receiptAllocations: { some: { bookingId } } }, select: { id: true } })) await verifyReceipt.as(manager, r.id);
    const l = await bookingLedger(db(), bookingId);
    expect(l.duePaise).toBe(0);
    expect(l.deposit.heldPaise).toBe(500_000);
  });
});

describe("caretaker: in the house", () => {
  it("adds an add-on on the spot at the list price and tells the manager", async () => {
    const ct = await staffActor("caretaker");
    const bonfire = await db().addOn.findFirstOrThrow({ where: { propertyId: seed().propertyId, name: "Bonfire evening" }, select: { id: true } });
    const r = await addExtra.as(ct, code, bonfire.id, 1);
    expect(r.amountPaise).toBeGreaterThan(150_000); // ₹1,500 + GST
    expect((await bookingLedger(db(), bookingId)).duePaise).toBe(r.amountPaise);
    const ev = await db().outboxEvent.findMany({ where: { bookingId, type: "booking.changed" }, select: { data: true } });
    const change = ev.map((e) => e.data as { source?: string; changes?: { to: string; roles: string[] }[] }).find((d) => d.source === "extra_on_spot")!;
    expect(change.changes![0].to).toMatch(/Bonfire/);
    expect(change.changes![0].roles).toEqual(expect.arrayContaining(["HOUSEKEEPING", "MANAGER"]));
  });

  it("extra plates alert the kitchen with old → new, and the manager to charge", async () => {
    const ct = await staffActor("caretaker");
    const r = await extraMeal.as(ct, code, { date: today, mealType: "DINNER", adults: 2, children: 1, note: "Friends visiting" });
    expect(r.after).toMatch(/2 adults, 1 children|adults/);
    const ev = await db().outboxEvent.findMany({ where: { bookingId, type: "booking.changed" }, select: { id: true, data: true } });
    const ch = ev.find((e) => (e.data as { source?: string }).source === "extra_meal")!;
    const c = (ch.data as { changes: { from: string; to: string; roles: string[] }[] }).changes[0];
    expect(c.roles).toContain("KITCHEN");
    expect(c.from).not.toBe(c.to);
    expect(JSON.stringify(c)).not.toMatch(/₹/);
    // the kitchen gets it as an alert to acknowledge, showing old → new
    const { runDispatcher } = await import("@/jobs/notifications");
    await runDispatcher();
    const n = await db().notification.findFirst({ where: { eventId: ch.id, channel: "IN_APP", membershipId: seed().staff.kitchen.membershipId }, select: { ackRequired: true, templateKey: true } });
    expect(n).toMatchObject({ ackRequired: true, templateKey: "staff.change" });
    expect((await alerts(bookingId, "meal.extra.charge"))[0].roles).toEqual(["MANAGER"]);
  });

  it("logs incidents with photos; medical goes to the manager and the owner", async () => {
    const ct = await staffActor("caretaker");
    await reportIncident.as(ct, { kind: "MEDICAL", description: "Guest twisted an ankle near the pool", bookingCode: code }, [photo()], storage);
    const m = (await alerts(bookingId, "incident.medical"))[0];
    expect(m.roles).toEqual(["MANAGER", "OWNER_ADMIN"]);
    expect(m.title).toMatch(/URGENT/);
    const kitchen = await staffActor("kitchen");
    await reportIncident.as(kitchen, { kind: "POWER", description: "Kitchen power tripped" }, [], storage);
    const log = await incidentLog.as(ct);
    expect(log.rows.some((r) => r.kind === "MEDICAL" && r.mediaIds.length === 1)).toBe(true);
    expect(log.rows.some((r) => r.kind === "POWER")).toBe(true); // caretaker looks after the property
    const kl = await incidentLog.as(kitchen);
    expect(kl.rows.every((r) => r.kind === "POWER")).toBe(true); // kitchen sees only its own
    expect(kl.canResolve).toBe(false);
    await tellManager.as(ct, "Guest asking for late check-out", code);
    expect((await alerts(bookingId, "staff.message")).length).toBe(1);
  });
});

describe("caretaker: check-out", () => {
  it("needs the inspection first; damage with a photo is charged (no GST) and the deposit pays it, rest back in cash", async () => {
    const ct = await staffActor("caretaker");
    await expect(completeCheckOut.as(ct, code)).rejects.toThrow(/inspection/);
    await expect(saveInspection.as(ct, code, { keys: "ok" })).rejects.toThrow(/every item/);
    const sheet = await checkOutSheet.as(ct, code);
    await saveInspection.as(ct, code, Object.fromEntries(sheet.inspection.map((i) => [i.key, i.key === "furniture" ? "issue" : "ok"])), "Chair leg broken");
    await expect(reportDamage.as(ct, code, { description: "Broken chair", amountPaise: 80_000 }, [], storage)).rejects.toThrow(/photo/);
    await reportDamage.as(ct, code, { description: "Broken chair", amountPaise: 80_000 }, [photo()], storage);
    const line = await db().folioLine.findFirstOrThrow({ where: { folio: { bookingId }, kind: "DAMAGE" }, select: { amountPaise: true, taxPaise: true } });
    expect(line).toEqual({ amountPaise: 80_000, taxPaise: 0 });
    const due = (await bookingLedger(db(), bookingId)).duePaise; // bonfire + damage
    const revBefore = await revenue();
    const r = await settleDeposit.as(ct, code, { deduct: true, rest: "CASH" });
    expect(r.deductedPaise).toBe(due);
    expect(r.returnedPaise).toBe(500_000 - due);
    const l = await bookingLedger(db(), bookingId);
    expect(l.duePaise).toBe(0);
    expect(l.deposit.heldPaise).toBe(0);
    expect(await revenue()).toBe(revBefore); // the deposit pays the bill; it is never income itself
    expect(await gstOnDeduction()).toBe(0);
    await completeCheckOut.as(ct, code);
    // accrual: at check-out the whole bill (before GST) becomes revenue, by income head
    const bill = await db().folioLine.aggregate({ where: { folio: { bookingId }, voidedAt: null }, _sum: { amountPaise: true } });
    expect(await revenue()).toBe(bill._sum.amountPaise);
    const heads = await db().journalLine.findMany({ where: { bookingId, account: { type: "INCOME" } }, select: { account: { select: { systemKey: true } } } });
    expect(new Set(heads.map((h) => h.account.systemKey))).toEqual(expect.objectContaining({}));
    expect(heads.some((h) => h.account.systemKey === "rev_other")).toBe(true); // the damage charge
    expect((await db().booking.findUniqueOrThrow({ where: { id: bookingId }, select: { status: true } })).status).toBe("CHECKED_OUT");
    expect((await alerts(bookingId, "deposit.settled")).length).toBe(1);
  });

  it("the closing cash count is blind; a difference alerts the manager and owner", async () => {
    const ct = await staffActor("caretaker");
    const before = await myCashCount.as(ct);
    expect(before.account?.name).toBe("Cash at property");
    // Ask what the books say by counting nothing, then count exactly.
    const probe = await submitCashCount.as(ct, { notes: {}, coinsPaise: 0 });
    const expected = probe.expectedPaise;
    const notes500 = Math.floor(expected / 50_000);
    const rest = expected - notes500 * 50_000;
    const ok = await submitCashCount.as(ct, { notes: { "500": notes500 }, coinsPaise: rest, note: "End of day" });
    expect(ok.variancePaise).toBe(0);
    const rows = await db().cashCount.findMany({ where: { countedByMembershipId: seed().staff.caretaker.membershipId } });
    expect(rows).toHaveLength(1); // same day: updated, not duplicated
    expect((await alerts(null, "cash.variance")).some((a) => a.roles.includes("OWNER_ADMIN"))).toBe(true);
    await expect(submitCashCount.as(await staffActor("kitchen"), { notes: {}, coinsPaise: 0 })).rejects.toThrow();
  });
});

async function revenue() {
  const rows = await db().journalLine.findMany({ where: { bookingId, account: { type: "INCOME" } }, select: { debitPaise: true, creditPaise: true } });
  return rows.reduce((s, r) => s + r.creditPaise - r.debitPaise, 0);
}
async function gstOnDeduction() {
  const e = await db().journalEntry.findMany({ where: { sourceType: "DEPOSIT_APPLIED", journalLines: { some: { bookingId } } }, select: { journalLines: { where: { account: { code: "2015" } }, select: { creditPaise: true } } } });
  return e.flatMap((x) => x.journalLines).reduce((s, l) => s + l.creditPaise, 0);
}

describe("kitchen", () => {
  it("meal calendar and prep sheet: headcounts, diets, times, packages — no amounts, no guest contact", async () => {
    const kitchen = await staffActor("kitchen");
    const cal = await mealCalendar.as(kitchen, today, 2);
    const json = JSON.stringify(cal);
    expect(json).not.toMatch(/Paise/);
    expect(json).not.toContain(guestPhone);
    expect(json).not.toContain("ritu@example.com");
    const sheet = await prepSheet.as(kitchen, today);
    expect(JSON.stringify(sheet)).not.toMatch(/Paise|@example/);
    for (const m of sheet.meals) {
      expect(m.time).toMatch(/^\d\d:\d\d$/);
      expect(m.adults).toBe(m.bookings.reduce((s, b) => s + b.adults, 0));
    }
  });

  it("purchases need a bill photo or a reason; a double tap saves once; the list shows no amounts", async () => {
    const kitchen = await staffActor("kitchen");
    const key = randomUUID();
    const input = { vendor: "Sharma Kirana", description: "Paneer 2 kg, milk 5 L", amountPaise: 184_000, paidBy: "MY_MONEY" as const, requestKey: key };
    await expect(submitPurchase.as(kitchen, input, null, storage)).rejects.toThrow(/bill/);
    const a = await submitPurchase.as(kitchen, input, photo("bill.jpg"), storage);
    const b = await submitPurchase.as(kitchen, input, photo("bill.jpg"), storage);
    expect(b).toEqual({ id: a.id, duplicate: true });
    const e = await db().expense.findUniqueOrThrow({ where: { id: a.id }, select: { status: true, totalPaise: true, fundingSource: true, receiptMediaIds: true, categoryAccount: { select: { code: true } } } });
    expect(e).toMatchObject({ status: "SUBMITTED", totalPaise: 184_000, fundingSource: "STAFF_PERSONAL", categoryAccount: { code: "5010" } });
    expect(e.receiptMediaIds).toHaveLength(1);
    await submitPurchase.as(kitchen, { ...input, requestKey: randomUUID(), paidBy: "SHOP_CREDIT", noBillReason: "Vendor gives no bill for vegetables" }, null, storage);
    const mine = await myPurchases.as(kitchen);
    expect(mine.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(mine)).not.toMatch(/Paise/);
    expect((await alerts(null, "expense.submitted")).length).toBeGreaterThanOrEqual(2);
  });
});

describe("SOPs", () => {
  it("each role sees its SOPs; phones are resolved; the Owner edits them", async () => {
    const ct = await staffActor("caretaker");
    const kitchen = await staffActor("kitchen");
    const lib = await sopLibrary.as(ct);
    for (const k of ["guest-early", "guest-late", "headcount", "balance-unpaid", "extras-on-the-spot", "early-checkout", "damage", "noise-rules", "power-water", "medical", "same-day-cancel"]) {
      expect(lib.map((s) => s.key), k).toContain(k);
    }
    const kl = (await sopLibrary.as(kitchen)).map((s) => s.key);
    expect(kl).toContain("medical");
    expect(kl).not.toContain("headcount");
    const med = await sopDetail.as(ct, "medical", code);
    expect(med.stepsHi.length).toBe(med.stepsEn.length);
    expect(med.call.find((c) => c.label === "Ambulance")?.phone).toBe("108");
    expect(med.call.find((c) => c.label === "Manager")?.phone).toBe("+919800000203");
    expect(med.actions).toContain("incident:MEDICAL");
    // the kitchen never gets the guest's number, even with a booking code
    const kmed = await sopDetail.as(kitchen, "medical", code);
    expect(kmed.call.some((c) => c.phone === guestPhone)).toBe(false);

    const owner = await staffActor("owner");
    const row = (await sopAdminList.as(owner)).find((s) => s.key === "power-water")!;
    const cur = await sopForEdit.as(owner, row.id);
    await saveSop.as(owner, { ...cur, stepsEn: `${cur.stepsEn}\nGenerator key is in the office drawer.`, roles: ["HOUSEKEEPING", "KITCHEN", "MANAGER"] });
    expect((await sopDetail.as(ct, "power-water")).stepsEn.at(-1)).toMatch(/Generator key/);
    await expect(saveSop.as(ct, { ...cur, roles: [] })).rejects.toThrow();
    await expect(saveSop.as(owner, { ...cur, roles: [], id: undefined, key: "x", actions: ["nope"] })).rejects.toThrow();
  });
});

describe("offline snapshot", () => {
  it("caretaker gets today's guests, tasks and SOPs; kitchen gets prep sheets with no money or guest contact", async () => {
    const c = await offlineSnapshot.as(await staffActor("caretaker"));
    expect(c.guests?.inHouse ?? c.guests?.arrivals).toBeTruthy();
    expect(c.sops.length).toBeGreaterThan(5);
    expect(c.sops[0].stepsHi.length).toBeGreaterThan(0);
    const k = await offlineSnapshot.as(await staffActor("kitchen"));
    expect(k.guests).toBeNull();
    expect(k.prep).toHaveLength(2);
    const json = JSON.stringify(k);
    expect(json).not.toMatch(/Paise/);
    expect(json).not.toContain(guestPhone);
    expect(json).not.toContain("@example.com");
  });
});
