/**
 * Bookings back-office against the real database: offline bookings (phone/OTA/corporate) on
 * the online pricing engine, payment links, maker-checker receipts, status actions, modify
 * with re-pricing, extras and damages, the refundable security deposit, refunds, closing,
 * auto-created staff tasks — and the invariant through every step:
 *   due = total − net payments, always; the deposit is never counted as revenue.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {}, revalidateTag: () => {}, revalidatePath: () => {} }));

import { addDays, todayLocal } from "@/lib/format/dates";
import { setGatewayForTests } from "@/server/payments/gateway";
import { runPaymentReconcile } from "@/jobs/payments";
import { processRazorpayWebhook } from "@/server/payments/webhook";
import { bookingLedger } from "@/server/payments/settle";
import {
  addCharge, addNote, backofficeBooking, bookingsList, cancelPreview, checkIn, checkOut, closeBooking, confirmBooking, createOfflineBooking,
  markNoShow, modifyBooking, previewModify, quoteOffline, setTaskState, taskBoard, voidCharge,
} from "@/server/bookings/backoffice";
import { applyDeposit, bookingTimeline, createOfflineWithPayment, pendingReceipts, receivingAccounts, recordPayment, refund, rejectReceipt, verifyReceipt } from "@/server/bookings/backoffice-money";
import { mealBoard } from "@/server/kitchen/meal-board";
import { cancelBookingStaff } from "@/server/payments/admin";
import { db, seed, staffActor } from "../support/actors";
import { startFakeRazorpay, type FakeRazorpay } from "../support/fake-razorpay";

let rzp: FakeRazorpay;
beforeAll(async () => {
  rzp = await startFakeRazorpay();
  setGatewayForTests(rzp.gateway);
});
afterAll(async () => {
  setGatewayForTests(null);
  await rzp.close();
});

const unitId = async (name: string) => (await db().unit.findFirstOrThrow({ where: { propertyId: seed().propertyId, name }, select: { id: true } })).id;
const acct = async (code: string) => (await db().ledgerAccount.findFirstOrThrow({ where: { code }, select: { id: true } })).id;
let ph = 0;
const phone = () => `+9196${String(50_000_000 + ph++).padStart(8, "0")}`;
const guest = (name = "Kavya Menon") => ({ name, phone: phone(), email: `bo${ph}@example.com` });

/** The invariant, computed independently of bookingLedger from the raw rows. */
async function invariant(bookingId: string) {
  const lines = await db().folioLine.findMany({ where: { folio: { bookingId }, voidedAt: null }, select: { amountPaise: true, taxPaise: true } });
  const total = lines.reduce((s, l) => s + l.amountPaise + l.taxPaise, 0);
  const allocs = await db().receiptAllocation.findMany({ where: { bookingId, folioId: { not: null }, receipt: { status: "VERIFIED" } }, select: { amountPaise: true } });
  const refunds = await db().refund.findMany({ where: { bookingId, status: "SUCCEEDED", receipt: { purpose: { not: "SECURITY_DEPOSIT" } } }, select: { amountPaise: true } });
  const net = allocs.reduce((s, a) => s + a.amountPaise, 0) - refunds.reduce((s, r) => s + r.amountPaise, 0);
  const l = await bookingLedger(db(), bookingId);
  expect(l.totalPaise).toBe(total);
  expect(l.netPaidPaise).toBe(net);
  expect(l.duePaise).toBe(total - net);
  const b = await db().booking.findUniqueOrThrow({ where: { id: bookingId }, select: { balanceDuePaise: true } });
  expect(b.balanceDuePaise).toBe(Math.max(0, total - net));
  return l;
}

/** Revenue (income accounts) and the 2030 deposit liability for a booking, from the journal. */
async function books(bookingId: string) {
  const rows = await db().journalLine.findMany({ where: { bookingId }, select: { debitPaise: true, creditPaise: true, account: { select: { code: true, type: true } } } });
  const revenue = rows.filter((r) => r.account.type === "INCOME").reduce((s, r) => s + r.creditPaise - r.debitPaise, 0);
  const deposits = rows.filter((r) => r.account.code === "2030").reduce((s, r) => s + r.creditPaise - r.debitPaise, 0);
  const advances = rows.filter((r) => r.account.code === "2010").reduce((s, r) => s + r.creditPaise - r.debitPaise, 0);
  return { revenue, deposits, advances };
}

describe("offline booking → cash → verify → stay → damages from the deposit → close", () => {
  let code = "";
  let bookingId = "";
  let total = 0;
  let unit = "";
  let today = "";

  it("creates a phone booking on the same pricing engine, with a discount and its reason", async () => {
    const manager = await staffActor("manager");
    const p = await db().property.findUniqueOrThrow({ where: { id: seed().propertyId }, select: { timezone: true } });
    today = todayLocal(p.timezone);
    // a home free from today for two nights (so check-in can happen in the test)
    const homes = await db().unit.findMany({ where: { propertyId: seed().propertyId, isActive: true }, select: { id: true, name: true }, orderBy: { sortOrder: "desc" } });
    let lastError: unknown = null;
    for (const h of homes) {
      const stay = { unitId: h.id, checkIn: today, checkOut: addDays(today, 2), adults: 2, childAges: [], bookingType: "PHONE" as const, discountPaise: 50_000, discountReason: "Repeat guest" };
      try {
        const q = await quoteOffline.as(manager, stay);
        expect(q.quote.totalPaise).toBeGreaterThan(0);
        const r = await createOfflineBooking.as(manager, { stay, guest: guest(), securityDepositPaise: 500_000, payment: { mode: "hold", hours: 24 } });
        code = r.code; bookingId = r.bookingId; total = r.totalPaise; unit = h.id;
        expect(r.totalPaise).toBe(q.quote.totalPaise);
        break;
      } catch (e) { lastError = e; }
    }
    if (!code) throw lastError;
    const b = await db().booking.findUniqueOrThrow({ where: { id: bookingId }, select: { status: true, source: true, securityDepositPaise: true, quote: { select: { inputs: true } } } });
    expect(b.status).toBe("HELD");
    expect(b.source).toBe("PHONE");
    expect(b.securityDepositPaise).toBe(500_000);
    expect(JSON.stringify(b.quote?.inputs)).toContain("Repeat guest");
    const l = await invariant(bookingId);
    expect(l.totalPaise).toBe(total);
    expect(l.duePaise).toBe(total);
  });

  it("won't confirm until the advance is verified by a second person", async () => {
    const manager = await staffActor("manager");
    const owner = await staffActor("owner");
    await expect(confirmBooking.as(manager, code)).rejects.toThrow(/Not paid enough/);
    const r = await recordPayment.as(manager, code, { purpose: "STAY", amountPaise: Math.ceil(total / 2), method: "UPI_TO_BANK", accountId: await acct("1020"), reference: `UTR${Date.now()}` });
    expect(r.status).toBe("PENDING_VERIFICATION");
    await invariant(bookingId); // pending money doesn't count
    expect((await bookingLedger(db(), bookingId)).netPaidPaise).toBe(0);
    await expect(verifyReceipt.as(manager, r.receiptId)).rejects.toThrow(/Someone else/);
    expect((await pendingReceipts.as(owner)).some((x) => x.id === r.receiptId)).toBe(true);
    const v = await verifyReceipt.as(owner, r.receiptId);
    expect(v.confirmed).toBe(true);
    const l = await invariant(bookingId);
    expect(l.netPaidPaise).toBe(Math.ceil(total / 2));
    // accrual: paid before the stay is a guest advance, not revenue
    expect(await books(bookingId)).toMatchObject({ revenue: 0, advances: Math.ceil(total / 2) });
  });

  it("a rejected receipt never counts; duplicate references are refused", async () => {
    const manager = await staffActor("manager");
    const owner = await staffActor("owner");
    const r = await recordPayment.as(manager, code, { purpose: "STAY", amountPaise: 10_000, method: "BANK_TRANSFER", accountId: await acct("1020"), reference: "DUPREF-1" });
    await expect(recordPayment.as(manager, code, { purpose: "STAY", amountPaise: 10_000, method: "BANK_TRANSFER", accountId: await acct("1020"), reference: "DUPREF-1" })).rejects.toThrow(/already on receipt/);
    await rejectReceipt.as(owner, r.receiptId, "Not in the bank statement");
    await invariant(bookingId);
  });

  it("creates staff tasks for the stay (room prep, turnover) — idempotently", async () => {
    const tasks = await db().task.findMany({ where: { bookingId, state: { not: "CANCELLED" } }, select: { kind: true, assigneeRole: true, occurrenceKey: true } });
    expect(tasks.some((t) => t.kind === "ROOM_PREP" && t.assigneeRole === "HOUSEKEEPING")).toBe(true);
    expect(tasks.some((t) => t.kind === "TURNOVER_CLEAN")).toBe(true);
    const { syncBookingTasks } = await import("@/server/tasks/booking-tasks");
    await syncBookingTasks(db(), bookingId);
    const again = await db().task.count({ where: { bookingId, state: { not: "CANCELLED" } } });
    expect(again).toBe(tasks.length);
    const board = await taskBoard.as(await staffActor("manager"), today, 3);
    const prep = board.tasks.find((t) => t.booking?.code === code && t.kind === "ROOM_PREP")!;
    expect(prep).toBeTruthy();
    await setTaskState.as(await staffActor("caretaker"), prep.id, "SUBMITTED");
    await expect(setTaskState.as(await staffActor("caretaker"), prep.id, "APPROVED")).rejects.toThrow();
    await setTaskState.as(await staffActor("manager"), prep.id, "APPROVED");
  });

  it("checks in, takes the security deposit (a liability, not revenue), adds charges", async () => {
    const manager = await staffActor("manager");
    const owner = await staffActor("owner");
    await checkIn.as(manager, code);
    const revBefore = (await books(bookingId)).revenue;
    const d = await recordPayment.as(manager, code, { purpose: "SECURITY_DEPOSIT", amountPaise: 500_000, method: "CASH", accountId: await acct("1010") });
    await verifyReceipt.as(owner, d.receiptId);
    let l = await invariant(bookingId);
    expect(l.deposit.heldPaise).toBe(500_000);
    let bk = await books(bookingId);
    expect(bk.revenue).toBe(revBefore); // deposit never counted as revenue
    expect(bk.deposits).toBe(500_000);
    // extras: an à-la-carte dinner (5% GST) and a damage (no GST), one voided
    await addCharge.as(manager, code, { kind: "ALA_CARTE", description: "Extra dinner ×2", amountPaise: 120_000, taxRateBp: 500 });
    await addCharge.as(manager, code, { kind: "DAMAGE", description: "Broken lamp", amountPaise: 150_000, taxRateBp: 0 });
    const wrong = await addCharge.as(manager, code, { kind: "LATE_CHECKOUT", description: "Late checkout", amountPaise: 99_900, taxRateBp: 1800 });
    await voidCharge.as(manager, wrong.id, "Waived — rain delayed departure");
    l = await invariant(bookingId);
    expect(l.extras.duePaise).toBe(120_000 + 6_000 + 150_000);
    expect(l.totalPaise).toBe(total + 276_000);
    bk = await books(bookingId);
    expect(bk.revenue).toBe(revBefore); // charges aren't revenue until check-out (accrual)
  });

  it("kitchen sees meals but no money", async () => {
    const kitchen = await staffActor("kitchen");
    const board = await mealBoard.as(kitchen, today);
    expect(JSON.stringify(board)).not.toMatch(/Paise/);
    await expect(backofficeBooking.as(kitchen, code)).rejects.toThrow();
  });

  it("checks out, applies the deposit to the damage, pays the rest, refunds the deposit balance, closes", async () => {
    const manager = await staffActor("manager");
    const owner = await staffActor("owner");
    await checkOut.as(manager, code);
    await expect(closeBooking.as(manager, code)).rejects.toThrow(/still due/);
    // accrual: check-out recognises the whole bill (before GST) as revenue, paid or not
    const bill = await db().folioLine.aggregate({ where: { folio: { bookingId }, voidedAt: null }, _sum: { amountPaise: true } });
    const revBefore = (await books(bookingId)).revenue;
    expect(revBefore).toBe(bill._sum.amountPaise);
    // the damage (₹1,500) comes out of the deposit: it pays the bill, revenue doesn't move
    await applyDeposit.as(owner, code, 150_000);
    let l = await invariant(bookingId);
    expect(l.deposit.heldPaise).toBe(350_000);
    expect(l.deposit.appliedPaise).toBe(150_000);
    let bk = await books(bookingId);
    expect(bk.deposits).toBe(350_000);
    expect(bk.revenue).toBe(revBefore);
    // can't apply more than the unpaid extras
    await expect(applyDeposit.as(owner, code, 300_000)).rejects.toThrow(/unpaid/);
    // the balance in cash, by the caretaker, verified by the manager
    const caretaker = await staffActor("caretaker");
    const cash = await receivingAccounts.as(caretaker);
    expect(cash.every((a) => a.subtype !== "CASH" || a.code === "1011")).toBe(true);
    const rest = l.duePaise;
    const r = await recordPayment.as(caretaker, code, { purpose: "STAY", amountPaise: rest, method: "CASH", accountId: await acct("1011") });
    await verifyReceipt.as(manager, r.receiptId);
    l = await invariant(bookingId);
    expect(l.duePaise).toBe(0);
    await expect(closeBooking.as(manager, code)).rejects.toThrow(/deposit is still held/);
    // refund the rest of the deposit in cash: 2030 goes to zero, revenue untouched
    const revAfterPay = (await books(bookingId)).revenue;
    await expect(refund.as(owner, code, { from: "DEPOSIT", amountPaise: 400_000, method: "CASH", accountId: await acct("1010"), reason: "Deposit return" })).rejects.toThrow(/Only/);
    await refund.as(owner, code, { from: "DEPOSIT", amountPaise: 350_000, method: "CASH", accountId: await acct("1010"), reason: "Deposit return" });
    l = await invariant(bookingId);
    expect(l.deposit.heldPaise).toBe(0);
    bk = await books(bookingId);
    expect(bk.deposits).toBe(0);
    expect(bk.revenue).toBe(revAfterPay);
    await closeBooking.as(manager, code);
    expect((await db().booking.findUniqueOrThrow({ where: { id: bookingId }, select: { status: true } })).status).toBe("CLOSED");
    expect((await db().folio.findMany({ where: { bookingId }, select: { isClosed: true } })).every((f) => f.isClosed)).toBe(true);
  });

  it("the timeline shows status changes, audited actions and messages", async () => {
    const t = await bookingTimeline.as(await staffActor("manager"), code);
    const titles = t.events.map((e) => e.title).join(" | ");
    expect(titles).toMatch(/checked in/);
    expect(titles).toMatch(/payment verified/);
    expect(titles).toMatch(/payment deposit refund/);
    expect(t.events.some((e) => e.title.includes("closed"))).toBe(true);
  });

  it("the list filters and searches", async () => {
    const manager = await staffActor("manager");
    const b = await db().booking.findUniqueOrThrow({ where: { id: bookingId }, select: { contact: { select: { phoneE164: true } } } });
    expect((await bookingsList.as(manager, { q: code })).rows.map((r) => r.code)).toContain(code);
    expect((await bookingsList.as(manager, { q: b.contact.phoneE164!.slice(-10) })).rows.map((r) => r.code)).toContain(code);
    expect((await bookingsList.as(manager, { q: "Kavya" })).rows.map((r) => r.code)).toContain(code);
    expect((await bookingsList.as(manager, { status: "CLOSED", unitId: unit, source: "PHONE" })).rows.map((r) => r.code)).toContain(code);
    expect((await bookingsList.as(manager, { dues: true })).rows.map((r) => r.code)).not.toContain(code);
  });
});

describe("OTA, corporate, payment link, modify, cancel, no-show", () => {
  it("an OTA booking is confirmed on account with its channel and reservation number", async () => {
    const manager = await staffActor("manager");
    const r = await createOfflineBooking.as(manager, {
      stay: { unitId: await unitId("The Nest"), checkIn: "2038-03-10", checkOut: "2038-03-12", adults: 2, childAges: [], bookingType: "OTA" },
      guest: guest("Rohan Das"), ota: { channel: "AIRBNB", reference: "HMABC123" }, payment: { mode: "on_account" },
    });
    const b = await db().booking.findUniqueOrThrow({ where: { id: r.bookingId }, select: { status: true, source: true, channel: true, channelRef: true, paymentPlan: true, balanceDuePaise: true } });
    expect(b).toMatchObject({ status: "CONFIRMED", source: "CHANNEL", channel: "AIRBNB", channelRef: "HMABC123", paymentPlan: "ON_ACCOUNT" });
    expect(b.balanceDuePaise).toBe(r.totalPaise);
    await invariant(r.bookingId);
    // OTA payout recorded later
    const p = await recordPayment.as(manager, r.code, { purpose: "STAY", amountPaise: r.totalPaise, method: "CHANNEL_PAYOUT", accountId: await acct("1020"), reference: "AIRBNB-PAYOUT-77" });
    await verifyReceipt.as(await staffActor("owner"), p.receiptId);
    expect((await invariant(r.bookingId)).duePaise).toBe(0);
    expect((await bookingsList.as(manager, { channel: "AIRBNB" })).rows.some((x) => x.code === r.code)).toBe(true);
  });

  it("only OTA/corporate can go on account", async () => {
    await expect(createOfflineBooking.as(await staffActor("manager"), {
      stay: { unitId: await unitId("The Nest"), checkIn: "2038-04-10", checkOut: "2038-04-12", adults: 2, childAges: [], bookingType: "PHONE" },
      guest: guest(), payment: { mode: "on_account" },
    })).rejects.toThrow(/on account/);
  });

  it("a payment link confirms the booking when the guest pays", async () => {
    const manager = await staffActor("manager");
    const r = await createOfflineBooking.as(manager, {
      stay: { unitId: await unitId("The Vanity"), checkIn: "2038-05-10", checkOut: "2038-05-12", adults: 2, childAges: [], bookingType: "WHATSAPP" },
      guest: guest("Isha Kapoor"), payment: { mode: "link", plan: "ADVANCE" },
    });
    expect(r.paymentLink).toMatch(/^https?:\/\//);
    const intent = await db().paymentIntent.findFirstOrThrow({ where: { bookingId: r.bookingId }, select: { providerOrderId: true, amountPaise: true } });
    expect(intent.amountPaise).toBe(r.requiredPaise);
    const { webhook } = rzp.payLink(intent.providerOrderId);
    await processRazorpayWebhook(webhook.body, { signature: webhook.signature, eventId: webhook.eventId }, { secret: rzp.webhookSecret });
    const b = await db().booking.findUniqueOrThrow({ where: { id: r.bookingId }, select: { status: true, source: true } });
    expect(b).toEqual({ status: "CONFIRMED", source: "WHATSAPP" });
    await invariant(r.bookingId);
  });

  it("a paid link whose webhook never arrived is found by the reconcile job", async () => {
    const manager = await staffActor("manager");
    const r = await createOfflineBooking.as(manager, {
      stay: { unitId: await unitId("The Nest"), checkIn: "2038-06-10", checkOut: "2038-06-12", adults: 2, childAges: [], bookingType: "PHONE" },
      guest: guest("Rohan Mehta"), payment: { mode: "link", plan: "ADVANCE" },
    });
    const intent = await db().paymentIntent.findFirstOrThrow({ where: { bookingId: r.bookingId }, select: { providerOrderId: true } });
    rzp.payLink(intent.providerOrderId); // paid; webhook lost
    const res = await runPaymentReconcile({ now: new Date(Date.now() + 2 * 60_000), gateway: rzp.gateway });
    expect(res.recorded).toBeGreaterThanOrEqual(1);
    expect((await db().booking.findUniqueOrThrow({ where: { id: r.bookingId }, select: { status: true } })).status).toBe("CONFIRMED");
    const again = await runPaymentReconcile({ now: new Date(Date.now() + 3 * 60_000), gateway: rzp.gateway });
    expect(await db().receipt.count({ where: { receiptAllocations: { some: { bookingId: r.bookingId } } } })).toBe(1);
    expect(again.recorded).toBe(0);
    await invariant(r.bookingId);
  }, 30_000);

  it("modify re-prices, shows the difference and alerts staff", async () => {
    const manager = await staffActor("manager");
    const owner = await staffActor("owner");
    const r = await createOfflineBooking.as(manager, {
      stay: { unitId: await unitId("The Vanity"), checkIn: "2038-06-10", checkOut: "2038-06-12", adults: 2, childAges: [], bookingType: "CORPORATE" },
      guest: { ...guest("Arjun Sethi"), billing: { name: "Sethi Analytics Pvt Ltd", gstin: "27AAACS1234A1Z5", address: "4th floor, BKC, Mumbai 400051" } },
      payment: { mode: "on_account" },
    });
    await invariant(r.bookingId);
    const preview = await previewModify.as(manager, r.code, { wanted: { checkIn: "2038-06-10", checkOut: "2038-06-13", adults: 3, childAges: [], addOns: [] }, reason: "Added a night" });
    expect(preview.differencePaise).toBeGreaterThan(0);
    await modifyBooking.as(manager, r.code, { wanted: { checkIn: "2038-06-10", checkOut: "2038-06-13", adults: 3, childAges: [], addOns: [] }, reason: "Added a night" });
    const l = await invariant(r.bookingId);
    expect(l.totalPaise).toBe(r.totalPaise + preview.differencePaise);
    const ev = await db().outboxEvent.findFirst({ where: { bookingId: r.bookingId, type: "booking.changed" }, select: { data: true } });
    expect(JSON.stringify(ev?.data)).toContain("2038-06-13");
    // a discount needs a reason and is capped for managers by the engine
    await modifyBooking.as(owner, r.code, { wanted: { checkIn: "2038-06-10", checkOut: "2038-06-13", adults: 3, childAges: [], addOns: [] }, discountPaise: 100_000, discountReason: "Corporate rate", reason: "Corporate rate agreed" });
    expect((await invariant(r.bookingId)).totalPaise).toBeLessThan(l.totalPaise);
    // notes and the detail page
    await addNote.as(manager, r.code, "Invoice to accounts@sethi.example", true);
    const d = await backofficeBooking.as(manager, r.code);
    expect(d.notes[0].body).toMatch(/Invoice/);
    expect(d.billingGstin).toBe("27AAACS1234A1Z5");
    expect(d.ledger?.duePaise).toBe((await bookingLedger(db(), r.bookingId)).duePaise);
  });

  it("cancel proposes the policy refund; no-show releases the dates", async () => {
    const manager = await staffActor("manager");
    const owner = await staffActor("owner");
    const stay = { unitId: await unitId("The Nest"), checkIn: "2038-07-10", checkOut: "2038-07-12", adults: 2, childAges: [], bookingType: "PHONE" as const };
    const adv = (await quoteOffline.as(manager, stay)).advancePaise;
    const r = await createOfflineWithPayment.as(manager, { stay, guest: guest("Neha Joshi"), payment: { mode: "record", amountPaise: adv, method: "CASH", accountId: await acct("1010") } });
    expect((await db().booking.findUniqueOrThrow({ where: { id: r.bookingId }, select: { status: true } })).status).toBe("HELD");
    expect((await verifyReceipt.as(owner, r.receipt.receiptId)).confirmed).toBe(true);
    const q = await cancelPreview.as(manager, r.code);
    expect(q.refundPaise).toBe(adv); // > 15 days out: full refund of what was paid
    await invariant(r.bookingId);
    // a bill refund by bank reverses revenue and keeps the invariant
    await refund.as(owner, r.code, { from: "BILL", amountPaise: 100_000, method: "BANK_TRANSFER", accountId: await acct("1020"), reason: "Goodwill", reference: "NEFT-1" });
    expect((await invariant(r.bookingId)).netPaidPaise).toBe(adv - 100_000);
    // no-show only from the check-in day
    await expect(markNoShow.as(manager, r.code, "Didn't arrive")).rejects.toThrow(/check-in day/);
    // cancel: the policy refund is proposed but can be overridden with a reason; the rest goes back in cash
    await cancelBookingStaff.as(owner, r.code, { refundPaise: 0, reason: "Refunding the rest in cash at the desk" });
    const c = await db().booking.findUniqueOrThrow({ where: { id: r.bookingId }, select: { status: true } });
    expect(c.status).toBe("CANCELLED");
    expect(await db().resourceClaim.count({ where: { bookingUnit: { bookingId: r.bookingId }, active: true } })).toBe(0);
    expect(await db().task.count({ where: { bookingId: r.bookingId, state: { not: "CANCELLED" } } })).toBe(0);
    await refund.as(owner, r.code, { from: "BILL", amountPaise: adv - 100_000, method: "CASH", accountId: await acct("1010"), reason: "Cancellation refund" });
    expect((await invariant(r.bookingId)).netPaidPaise).toBe(0);
  });

  it("no-show from the check-in day releases the dates and alerts staff", async () => {
    const manager = await staffActor("manager");
    const p = await db().property.findUniqueOrThrow({ where: { id: seed().propertyId }, select: { timezone: true } });
    const today = todayLocal(p.timezone);
    // Book ahead, then bring the check-in date to today (other test files may hold today's homes).
    const made = await createOfflineBooking.as(manager, { stay: { unitId: await unitId("The Nest"), checkIn: "2038-08-10", checkOut: "2038-08-11", adults: 2, childAges: [], bookingType: "OTA" }, guest: guest("Vikram Rao"), ota: { channel: "BOOKING_COM", reference: `BDC${Date.now()}` }, payment: { mode: "on_account" } });
    await db().booking.update({ where: { id: made.bookingId }, data: { checkInDate: new Date(`${today}T00:00:00Z`) } });
    expect(made).toBeTruthy();
    await markNoShow.as(manager, made!.code, "Guest didn't arrive; OTA informed");
    const b = await db().booking.findUniqueOrThrow({ where: { id: made!.bookingId }, select: { status: true } });
    expect(b.status).toBe("NO_SHOW");
    expect(await db().resourceClaim.count({ where: { bookingUnit: { bookingId: made!.bookingId }, active: true } })).toBe(0);
    const ev = await db().outboxEvent.findFirst({ where: { bookingId: made!.bookingId, type: "booking.changed" }, select: { data: true } });
    expect(JSON.stringify(ev?.data)).toContain("NO_SHOW");
    await invariant(made!.bookingId);
  });
});
