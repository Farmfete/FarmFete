/**
 * Accounts against the real database (ADR-0011): accrual posting rules end to end, the trial
 * balance after every step, P&L revenue = what the bills recognised, deposits never income,
 * refunds and Razorpay fees, OTA commission and receivable, cash closing and the day lock,
 * reversal as the only correction, bank / Razorpay reconciliation, reports and exports,
 * and who can see what.
 */
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {}, revalidateTag: () => {}, revalidatePath: () => {} }));

import { addDays, todayLocal } from "@/lib/format/dates";
import { addCharge, checkIn, checkOut, createOfflineBooking } from "@/server/bookings/backoffice";
import { applyDeposit, createOfflineWithPayment, recordPayment, refund, verifyReceipt } from "@/server/bookings/backoffice-money";
import { cancelBookingStaff } from "@/server/payments/admin";
import { recordGatewayReceipt } from "@/server/payments/settle";
import { quoteOffline } from "@/server/bookings/backoffice";
import {
  accountStatement, approveExpense, balances, cashClosing, closeCashDay, createExpense, createTransfer, expenseList, manualEntry, reopenDays, reverseEntry,
} from "@/server/books/accounts";
import { bankDate, importBankStatement, importRazorpaySettlements, parseBankCsv, reconciliation } from "@/server/books/recon";
import { bookingTypeProfitability, cashFlow, gstSummary, lastYear, periodFor, previousPeriod, profitAndLoss, trialBalance, unitProfitability } from "@/server/books/reports";
import { reportTable, tableToPdf, tableToXlsx } from "@/server/books/export";
import { submitPurchase } from "@/server/kitchen/panel";
import { memoryStorage } from "@/server/storage";
import { db, seed, staffActor } from "../support/actors";

const today = todayLocal();
const key = async (k: string) => (await db().ledgerAccount.findFirstOrThrow({ where: { systemKey: k }, select: { id: true } })).id;
const unitId = async (name: string) => (await db().unit.findFirstOrThrow({ where: { propertyId: seed().propertyId, name }, select: { id: true } })).id;
let ph = 0;
const guest = (name: string) => ({ name, phone: `+9193${String(60_000_000 + ph++).padStart(8, "0")}` });
const storage = memoryStorage();
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3, ph])], "bill.jpg", { type: "image/jpeg" });

/** Σ debits = Σ credits, over the whole ledger and per entry. */
async function expectBalanced() {
  const t = await trialBalance.as(await staffActor("owner"), addDays(today, 3650));
  expect(t.balanced).toBe(true);
  const bad = await db().$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM (SELECT "journalEntryId" FROM "JournalLine" GROUP BY 1 HAVING sum("debitPaise") <> sum("creditPaise")) x`;
  expect(bad[0].n).toBe(0);
}
/** A booking's balance on one account (credit-positive for liabilities and income). */
async function on(bookingId: string, k: string) {
  const s = await db().journalLine.aggregate({ where: { bookingId, accountId: await key(k) }, _sum: { debitPaise: true, creditPaise: true } });
  return (s._sum.creditPaise ?? 0) - (s._sum.debitPaise ?? 0);
}
async function revenue(bookingId: string) {
  const r = await db().journalLine.findMany({ where: { bookingId, account: { type: "INCOME" } }, select: { debitPaise: true, creditPaise: true } });
  return r.reduce((s, l) => s + l.creditPaise - l.debitPaise, 0);
}
/** A stay checking in yesterday and out today (booked far ahead, then moved). */
async function stayNow(opts: { unit?: string; bookingType?: "PHONE" | "OTA"; deposit?: number; ota?: boolean } = {}) {
  const manager = await staffActor("manager");
  const r = await createOfflineBooking.as(manager, {
    stay: { unitId: await unitId(opts.unit ?? "The Nest"), checkIn: `2039-0${1 + (ph % 8)}-10`, checkOut: `2039-0${1 + (ph % 8)}-12`, adults: 2, childAges: [], bookingType: opts.bookingType ?? "PHONE" },
    guest: guest(`Acct Guest ${ph}`), payment: { mode: opts.bookingType === "OTA" ? "on_account" : "hold" }, securityDepositPaise: opts.deposit ?? 0,
    ...(opts.bookingType === "OTA" ? { ota: { channel: "AIRBNB" as const, reference: `HM${ph}` } } : {}),
  });
  await db().booking.update({ where: { id: r.bookingId }, data: { checkInDate: new Date(`${addDays(today, -1)}T00:00:00Z`), checkOutDate: new Date(`${today}T00:00:00Z`) } });
  return r;
}

afterAll(async () => {
  await db().legalEntity.updateMany({ data: { booksLockedThrough: null } });
});

describe("posting rules (accrual)", () => {
  it("starts balanced: the seed's history went through the same rules", async () => {
    await expectBalanced();
    const t = await trialBalance.as(await staffActor("owner"));
    expect(t.rows.some((r) => r.systemKey === "guest_advances")).toBe(true);
  });

  it("an advance is a guest advance; check-out recognises the bill by income head with GST payable; P&L revenue = recognised", async () => {
    const manager = await staffActor("manager");
    const owner = await staffActor("owner");
    const r = await stayNow();
    const pay = await recordPayment.as(manager, r.code, { purpose: "STAY", amountPaise: r.requiredPaise, method: "UPI_TO_BANK", accountId: await key("bank_hdfc"), reference: `UTR77${ph}` });
    await verifyReceipt.as(owner, pay.receiptId);
    expect(await on(r.bookingId, "guest_advances")).toBe(r.requiredPaise);
    expect(await revenue(r.bookingId)).toBe(0);
    await checkIn.as(manager, r.code);
    await addCharge.as(manager, r.code, { kind: "ALA_CARTE", description: "Masala chai × 4", amountPaise: 24_000, taxRateBp: 500 });
    const p0 = await profitAndLoss.as(owner, { kind: "custom", from: today, to: today, compare: "none" });
    await checkOut.as(manager, r.code);
    const lines = await db().folioLine.findMany({ where: { folio: { bookingId: r.bookingId }, voidedAt: null }, select: { kind: true, amountPaise: true, taxPaise: true } });
    const taxable = lines.reduce((s, l) => s + l.amountPaise, 0);
    const tax = lines.reduce((s, l) => s + l.taxPaise, 0);
    expect(await revenue(r.bookingId)).toBe(taxable);
    expect(await on(r.bookingId, "gst_payable")).toBe(tax);
    expect(await on(r.bookingId, "rev_fnb")).toBe(24_000 + lines.filter((l) => l.kind === "MEAL").reduce((s, l) => s + l.amountPaise, 0));
    // the guest owes the rest: their advance account is in debit by exactly that
    expect(await on(r.bookingId, "guest_advances")).toBe(r.requiredPaise - taxable - tax);
    // the P&L moved by exactly what was recognised, and the revenue entry is dated check-out day
    const p1 = await profitAndLoss.as(owner, { kind: "custom", from: today, to: today, compare: "none" });
    expect(p1.revenue - p0.revenue).toBe(taxable);
    // check-out again (sweeps, settlements) posts nothing new
    const before = await db().journalEntry.count({ where: { sourceType: "REVENUE_RECOGNITION", journalLines: { some: { bookingId: r.bookingId } } } });
    const { recogniseBooking } = await import("@/server/books/post");
    await db().$transaction((tx) => recogniseBooking(tx, r.bookingId));
    expect(await db().journalEntry.count({ where: { sourceType: "REVENUE_RECOGNITION", journalLines: { some: { bookingId: r.bookingId } } } })).toBe(before);
    // the balance in cash clears the advance to zero
    const rest = await recordPayment.as(manager, r.code, { purpose: "STAY", amountPaise: taxable + tax - r.requiredPaise, method: "CASH", accountId: await key("cash_owner") });
    await verifyReceipt.as(owner, rest.receiptId);
    expect(await on(r.bookingId, "guest_advances")).toBe(0);
    await expectBalanced();
  });

  it("deposits never touch income: received, used for damage, refunded", async () => {
    const manager = await staffActor("manager");
    const owner = await staffActor("owner");
    const r = await stayNow({ unit: "The Vanity", deposit: 500_000 });
    const full = await recordPayment.as(manager, r.code, { purpose: "STAY", amountPaise: r.totalPaise, method: "UPI_TO_BANK", accountId: await key("bank_hdfc"), reference: `UTR88${ph}` });
    await verifyReceipt.as(owner, full.receiptId);
    const dep = await recordPayment.as(manager, r.code, { purpose: "SECURITY_DEPOSIT", amountPaise: 500_000, method: "CASH", accountId: await key("cash_owner") });
    await verifyReceipt.as(owner, dep.receiptId);
    expect(await on(r.bookingId, "deposits")).toBe(500_000);
    await checkIn.as(manager, r.code);
    await addCharge.as(manager, r.code, { kind: "DAMAGE", description: "Broken lamp", amountPaise: 150_000, taxRateBp: 0 });
    await checkOut.as(manager, r.code);
    const revAtCheckout = await revenue(r.bookingId);
    await applyDeposit.as(owner, r.code, 150_000);
    expect(await on(r.bookingId, "deposits")).toBe(350_000);
    expect(await revenue(r.bookingId)).toBe(revAtCheckout); // the damage was revenue at check-out; the deposit only paid it
    expect(await on(r.bookingId, "rev_other")).toBe(150_000);
    expect(await on(r.bookingId, "guest_advances")).toBe(0);
    await refund.as(owner, r.code, { from: "DEPOSIT", amountPaise: 350_000, method: "CASH", accountId: await key("cash_owner"), reason: "Deposit back" });
    expect(await on(r.bookingId, "deposits")).toBe(0);
    expect(await revenue(r.bookingId)).toBe(revAtCheckout);
    const depLines = await db().journalLine.findMany({ where: { bookingId: r.bookingId, journalEntry: { sourceType: { in: ["RECEIPT", "REFUND", "DEPOSIT_APPLIED"] } }, account: { type: "INCOME" } } });
    expect(depLines).toHaveLength(0);
    await expectBalanced();
  });

  it("a cancellation recognises only what is retained; refunds move the advance", async () => {
    const manager = await staffActor("manager");
    const owner = await staffActor("owner");
    const stay = { unitId: await unitId("The Nest"), checkIn: "2039-11-10", checkOut: "2039-11-12", adults: 2, childAges: [], bookingType: "PHONE" as const };
    const adv = (await quoteOffline.as(manager, stay)).advancePaise;
    const r = await createOfflineWithPayment.as(manager, { stay, guest: guest("Cancel Me"), payment: { mode: "record", amountPaise: adv, method: "CASH", accountId: await key("cash_owner") } });
    await verifyReceipt.as(owner, r.receipt.receiptId);
    await refund.as(owner, r.code, { from: "BILL", amountPaise: 100_000, method: "BANK_TRANSFER", accountId: await key("bank_hdfc"), reason: "Goodwill", reference: "NEFT-9" });
    expect(await on(r.bookingId, "guest_advances")).toBe(adv - 100_000);
    expect(await revenue(r.bookingId)).toBe(0);
    await cancelBookingStaff.as(owner, r.code, { refundPaise: 0, reason: "Keeping the rest per policy" });
    expect(await on(r.bookingId, "rev_cancellation")).toBe(adv - 100_000);
    expect(await on(r.bookingId, "guest_advances")).toBe(0);
    // refunding part of the retained amount later reduces the retention, not some other income
    await refund.as(owner, r.code, { from: "BILL", amountPaise: 50_000, method: "CASH", accountId: await key("cash_owner"), reason: "Goodwill after cancelling" });
    expect(await on(r.bookingId, "rev_cancellation")).toBe(adv - 150_000);
    expect(await on(r.bookingId, "guest_advances")).toBe(0);
    await expectBalanced();
  });

  it("OTA stays: gross revenue, commission expense, and the OTA owes the rest until its payout", async () => {
    const manager = await staffActor("manager");
    const owner = await staffActor("owner");
    const r = await stayNow({ bookingType: "OTA" });
    await checkIn.as(manager, r.code);
    await checkOut.as(manager, r.code);
    const stay = await db().folioLine.aggregate({ where: { folio: { bookingId: r.bookingId, kind: "STAY" }, voidedAt: null }, _sum: { amountPaise: true, taxPaise: true } });
    const commission = Math.round((stay._sum.amountPaise! * 1500) / 10_000); // Airbnb default 15%
    expect(await revenue(r.bookingId)).toBe(stay._sum.amountPaise);
    expect(-(await on(r.bookingId, "ota_commission"))).toBe(commission);
    expect(-(await on(r.bookingId, "ota_receivable"))).toBe(stay._sum.amountPaise! + stay._sum.taxPaise! - commission);
    expect(await on(r.bookingId, "guest_advances")).toBe(0);
    // the payout arrives: a transfer from OTA receivables to the bank
    await createTransfer.as(owner, { fromAccountId: await key("ota_receivable"), toAccountId: await key("bank_hdfc"), amountPaise: stay._sum.amountPaise! + stay._sum.taxPaise! - commission, date: today, reference: "AIRBNB-PAYOUT-1" });
    const b = await balances.as(owner);
    expect(b.rows.find((x) => x.systemKey === "ota_receivable")!.balancePaise).toBeGreaterThanOrEqual(0);
    await expectBalanced();
  });

  it("Razorpay payouts: gross receipt, fee expense per booking, net to the bank", async () => {
    const manager = await staffActor("manager");
    const owner = await staffActor("owner");
    const r = await createOfflineBooking.as(manager, {
      stay: { unitId: await unitId("The Vanity"), checkIn: "2039-12-10", checkOut: "2039-12-12", adults: 2, childAges: [], bookingType: "WHATSAPP" },
      guest: guest("Rzp Guest"), payment: { mode: "hold" },
    });
    const provider = await db().paymentProviderAccount.findFirst({ where: { provider: "RAZORPAY" }, select: { id: true } })
      ?? await db().paymentProviderAccount.create({ data: { organizationId: seed().organizationId, legalEntityId: seed().legalEntityId, provider: "RAZORPAY", merchantId: "rzp_test_accounts", credentialsRef: "RAZORPAY_KEY_SECRET", mode: "test", ledgerAccountId: await key("razorpay") }, select: { id: true } });
    const intent = await db().paymentIntent.create({ data: { organizationId: seed().organizationId, propertyId: seed().propertyId, bookingId: r.bookingId, providerAccountId: provider.id, kind: "CHECKOUT", purpose: "STAY", amountPaise: 1_000_000, status: "PENDING", providerOrderId: `order_acct_${ph}` } as never, select: { id: true } });
    const pid = `pay_acct${Date.now()}`;
    await db().$transaction((tx) => recordGatewayReceipt(tx, { intentId: intent.id, paymentId: pid, amountPaise: 1_000_000, at: new Date() }));
    expect(await on(r.bookingId, "guest_advances")).toBe(1_000_000);
    const bankBefore = (await balances.as(owner)).rows.find((x) => x.systemKey === "bank_sbi")!.balancePaise;
    const csv = `entity_id,type,debit,credit,amount,currency,fee,tax,settlement_id,settled_at,settlement_utr\n${pid},payment,0,9764,10000,INR,236,36,setl_A${ph},${today.split("-").reverse().join("/")} 10:00:00,UTR555${ph}\n`;
    const res = await importRazorpaySettlements.as(owner, await key("bank_sbi"), csv);
    expect(res).toMatchObject({ created: 1, unknownCount: 0 });
    expect((await importRazorpaySettlements.as(owner, await key("bank_sbi"), csv)).already).toBe(1);
    const after = await balances.as(owner);
    expect(after.rows.find((x) => x.systemKey === "bank_sbi")!.balancePaise - bankBefore).toBe(976_400);
    expect(-(await on(r.bookingId, "gateway_fees"))).toBe(23_600);
    const clearing = await db().journalLine.aggregate({ where: { accountId: await key("razorpay"), OR: [{ bookingId: r.bookingId }, { journalEntry: { sourceType: "SETTLEMENT", memo: { contains: `setl_A${ph - 0}` } } }] }, _sum: { debitPaise: true, creditPaise: true } });
    expect((clearing._sum.debitPaise ?? 0) - (clearing._sum.creditPaise ?? 0)).toBe(0);
    await expectBalanced();
  });

  it("expenses: kitchen bills reach the books on approval; managers' own spends post at once with the bill photo", async () => {
    const manager = await staffActor("manager");
    const k = await submitPurchase.as(await staffActor("kitchen"), { vendor: "Sabzi Mandi", description: "Vegetables", amountPaise: 184_000, paidBy: "MY_MONEY", requestKey: crypto.randomUUID() }, jpeg(), storage);
    expect(await db().journalEntry.count({ where: { sourceType: "EXPENSE", sourceId: k.id } })).toBe(0);
    await approveExpense.as(manager, k.id);
    const e = await db().expense.findUniqueOrThrow({ where: { id: k.id }, select: { status: true, journalEntryId: true } });
    expect(e.status).toBe("APPROVED"); // the kitchen staff paid: we owe them
    const jl = await db().journalLine.findMany({ where: { journalEntryId: e.journalEntryId! }, select: { debitPaise: true, creditPaise: true, account: { select: { systemKey: true } } } });
    expect(jl.find((l) => l.debitPaise)?.account.systemKey).toBe("fnb_purchases");
    expect(jl.find((l) => l.creditPaise)?.account.systemKey).toBe("staff_payable");
    await expect(createExpense.as(manager, { categoryAccountId: await key("diesel"), description: "Diesel 40 L", amountPaise: 400_000, date: today, paidFrom: await key("cash_property") }, null, storage)).rejects.toThrow(/photo of the bill/);
    const x = await createExpense.as(manager, { categoryAccountId: await key("diesel"), description: "Diesel 40 L", amountPaise: 400_000, date: today, paidFrom: await key("cash_property"), unitId: await unitId("The Nest") }, jpeg(), storage);
    expect((await db().expense.findUniqueOrThrow({ where: { id: x.id } })).status).toBe("PAID");
    expect((await expenseList.as(manager, { status: "paid" })).rows.some((r) => r.id === x.id)).toBe(true);
    await expect(createExpense.as(await staffActor("caretaker"), { categoryAccountId: await key("diesel"), description: "x", amountPaise: 100, date: today, paidFrom: "staff", noBillReason: "none" }, null, storage)).rejects.toThrow();
    await expectBalanced();
  });
});

describe("cash closing, day lock, reversal", () => {
  const D = addDays(today, -400);
  it("counted vs expected, the difference posted, the day locked; reversal is the only correction", async () => {
    const manager = await staffActor("manager");
    const owner = await staffActor("owner");
    // the cash box starts with ₹5,000 (opening balance), then a spend from it on day D
    await manualEntry.as(owner, { date: D, memo: "Opening cash", kind: "OPENING_BALANCE", lines: [{ accountId: await key("cash_property"), debitPaise: 500_000, creditPaise: 0 }, { accountId: await key("capital"), debitPaise: 0, creditPaise: 500_000 }] });
    const x = await createExpense.as(owner, { categoryAccountId: await key("housekeeping"), description: "Phenyl and mops", amountPaise: 60_000, date: D, paidFrom: await key("cash_property"), noBillReason: "Roadside shop" }, null, storage);
    const c = await cashClosing.as(manager, D);
    const accts = c.accounts.map((a) => ({ accountId: a.id, countedPaise: Math.max(0, a.expectedPaise) }));
    const prop = c.accounts.find((a) => a.name === "Cash at property")!;
    accts.find((a) => a.accountId === prop.id)!.countedPaise = prop.expectedPaise - 10_000; // ₹100 short
    expect(prop.expectedPaise).toBeGreaterThan(10_000);
    const res = await closeCashDay.as(manager, { date: D, counts: accts });
    expect(res.results.find((r) => r.account === "Cash at property")).toMatchObject({ variance: -10_000 });
    const v = await db().journalLine.findMany({ where: { journalEntry: { sourceType: "CASH_VARIANCE", effectiveDate: new Date(`${D}T00:00:00Z`) } }, select: { debitPaise: true, account: { select: { systemKey: true } } } });
    expect(v.find((l) => l.debitPaise)?.account.systemKey).toBe("misc");
    expect((await cashClosing.as(manager, D)).closed).toBe(true);
    // the closed day takes nothing more
    await expect(createExpense.as(owner, { categoryAccountId: await key("water"), description: "Tanker", amountPaise: 90_000, date: D, paidFrom: await key("cash_property"), noBillReason: "none" }, null, storage)).rejects.toThrow(/closed up to/);
    await expect(db().$executeRaw`INSERT INTO "JournalEntry" ("id","organizationId","legalEntityId","number","effectiveDate","memo","sourceType","createdAt","updatedAt") VALUES (gen_random_uuid(), ${seed().organizationId}::uuid, ${seed().legalEntityId}::uuid, 'X-1', ${new Date(`${D}T00:00:00Z`)}, 'sneak', 'MANUAL', now(), now())`).rejects.toThrow(/closed up to/);
    // a correction is a reversal dated on an open day
    const je = (await db().expense.findUniqueOrThrow({ where: { id: x.id }, select: { journalEntryId: true } })).journalEntryId!;
    await expect(reverseEntry.as(manager, je, "wrong")).rejects.toThrow();
    const rev = await reverseEntry.as(owner, je, "Bought for the neighbour, paid back");
    const re = await db().journalEntry.findUniqueOrThrow({ where: { id: rev.id }, select: { effectiveDate: true, reversesId: true } });
    expect(re.reversesId).toBe(je);
    expect(re.effectiveDate.toISOString().slice(0, 10) > D).toBe(true);
    await expect(reverseEntry.as(owner, je, "again")).rejects.toThrow(/already reversed/);
    expect((await db().expense.findUniqueOrThrow({ where: { id: x.id } })).status).toBe("VOID");
    // receipt / revenue entries are corrected where they came from, not reversed
    const recog = await db().journalEntry.findFirstOrThrow({ where: { sourceType: "REVENUE_RECOGNITION" }, select: { id: true } });
    await expect(reverseEntry.as(owner, recog.id, "nope")).rejects.toThrow(/corrected where they came from/);
    // the Owner can reopen, with a reason
    await expect(reopenDays.as(manager, D, "need to fix")).rejects.toThrow();
    await reopenDays.as(owner, D, "Count entered for the wrong box");
    expect((await cashClosing.as(manager, D)).closed).toBe(false);
    await expectBalanced();
  });

  it("opening balances and depreciation by manual entry (Owner); unbalanced entries are refused", async () => {
    const owner = await staffActor("owner");
    await expect(manualEntry.as(owner, { date: today, memo: "Bad", kind: "MANUAL", lines: [{ accountId: await key("fixed_assets"), debitPaise: 100, creditPaise: 0 }, { accountId: await key("capital"), debitPaise: 0, creditPaise: 90 }] })).rejects.toThrow(/equal/);
    await expect(manualEntry.as(owner, { date: today, memo: "Bad", kind: "MANUAL", lines: [{ accountId: await key("guest_advances"), debitPaise: 100, creditPaise: 0 }, { accountId: await key("capital"), debitPaise: 0, creditPaise: 100 }] })).rejects.toThrow(/Guest advances/);
    await manualEntry.as(owner, { date: today, memo: "Pool pump and solar", kind: "OPENING_BALANCE", lines: [{ accountId: await key("fixed_assets"), debitPaise: 36_000_000, creditPaise: 0 }, { accountId: await key("capital"), debitPaise: 0, creditPaise: 36_000_000 }] });
    await manualEntry.as(owner, { date: today, memo: "Depreciation", kind: "DEPRECIATION", lines: [{ accountId: await key("depreciation"), debitPaise: 300_000, creditPaise: 0 }, { accountId: await key("acc_depreciation"), debitPaise: 0, creditPaise: 300_000 }] });
    const p = await profitAndLoss.as(owner, { kind: "custom", from: today, to: today, compare: "none" });
    const pNo = await profitAndLoss.as(owner, { kind: "custom", from: today, to: today, compare: "none", depreciation: false });
    expect(p.netProfit).toBe(pNo.netProfit - 300_000);
    expect(p.ebitda).toBe(pNo.ebitda);
    await expectBalanced();
  });
});

describe("bank reconciliation", () => {
  it("reads HDFC and SBI style statements; auto-matches by amount, date and UTR; skips lines already uploaded", async () => {
    const owner = await staffActor("owner");
    expect(bankDate("05/11/26")).toBe("2026-11-05");
    expect(bankDate("5 Nov 2026")).toBe("2026-11-05");
    expect(bankDate("05-Nov-26")).toBe("2026-11-05");
    expect(parseBankCsv('Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance\n05/11/2026,05/11/2026,NEFT CR,UTR1,,"1,000.50","5,000.00"\n').rows[0]).toMatchObject({ date: "2026-11-05", amountPaise: 100_050 });
    // book side: cash deposited in the bank with a UTR, and an unrelated bank payment
    await createTransfer.as(owner, { fromAccountId: await key("cash_owner"), toAccountId: await key("bank_hdfc"), amountPaise: 2_500_000, date: today, reference: "UTR9988776655" });
    const d = today.split("-").reverse().join("/");
    const csv = `HDFC BANK LTD\nStatement of account\n\nDate,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n${d},CASH DEP UTR9988776655 BRANCH,0000UTR9988776655,${d},,"25,000.00","1,25,000.00"\n${d},BANK CHARGES,,${d},236.00,,"1,24,764.00"\n`;
    const r = await importBankStatement.as(owner, await key("bank_hdfc"), csv, "hdfc.csv");
    expect(r).toMatchObject({ lines: 2, matched: 1 });
    await expect(importBankStatement.as(owner, await key("bank_hdfc"), csv)).rejects.toThrow(/already uploaded/);
    const again = await importBankStatement.as(owner, await key("bank_hdfc"), csv + `${d},INTEREST,,${d},,10.00,"1,24,774.00"\n`);
    expect(again).toMatchObject({ lines: 1, duplicates: 2 });
    const view = await reconciliation.as(owner, await key("bank_hdfc"), today.slice(0, 7));
    expect(view.counts.matched).toBe(1);
    expect(view.rows.find((x) => x.description === "BANK CHARGES")!.matches).toHaveLength(0);
    expect(view.bankBalance?.paise).toBe(12_477_400);
    await expect(reconciliation.as(await staffActor("manager"), await key("bank_hdfc"))).rejects.toThrow();
  });
});

describe("reports", () => {
  it("periods: month, Indian FY quarters, FY Apr–Mar, previous and same period last year", () => {
    expect(periodFor("fy", "2026", "2026-11-20")).toMatchObject({ from: "2026-04-01", to: "2027-03-31" });
    expect(periodFor("quarter", "2026-Q4", "2026-11-20")).toMatchObject({ from: "2027-01-01", to: "2027-03-31" });
    expect(periodFor("quarter", undefined, "2026-11-20")).toMatchObject({ from: "2026-10-01", to: "2026-12-31" });
    expect(previousPeriod(periodFor("month", "2026-03", "x"))).toMatchObject({ from: "2026-02-01", to: "2026-02-28" });
    expect(previousPeriod(periodFor("quarter", "2026-Q1", "x"))).toMatchObject({ from: "2026-01-01", to: "2026-03-31" });
    expect(lastYear(periodFor("month", "2028-02", "x"))).toMatchObject({ from: "2027-02-01", to: "2027-02-28" });
  });

  it("P&L: revenue = recognised booking revenue; gross profit, EBITDA, net; % of revenue; three columns", async () => {
    const owner = await staffActor("owner");
    const from = addDays(today, -200);
    const p = await profitAndLoss.as(owner, { kind: "custom", from, to: today });
    expect(p.periods).toHaveLength(3);
    expect((await profitAndLoss.as(owner, { kind: "fy" })).periods).toHaveLength(2); // a year's previous period is last year
    const recognised = await db().journalLine.findMany({ where: { journalEntry: { effectiveDate: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${today}T00:00:00Z`) } }, account: { type: "INCOME" } }, select: { creditPaise: true, debitPaise: true, journalEntry: { select: { sourceType: true } } } });
    const fromBills = recognised.filter((l) => l.journalEntry.sourceType === "REVENUE_RECOGNITION").reduce((s, l) => s + l.creditPaise - l.debitPaise, 0);
    const other = recognised.filter((l) => l.journalEntry.sourceType !== "REVENUE_RECOGNITION").reduce((s, l) => s + l.creditPaise - l.debitPaise, 0); // cash over at closing
    expect(p.revenue).toBe(fromBills + other);
    const direct = p.lines.find((l) => l.key === "direct")!.values[0]!;
    expect(p.grossProfit).toBe(p.revenue - direct);
    expect(p.lines.find((l) => l.key === "revenue")!.pctOfRevenue).toBe(100);
    expect(p.lines.find((l) => l.key === "gm")!.values[0]).toBeCloseTo((p.grossProfit / p.revenue) * 100, 0);
    expect(p.ebitda).toBe(p.grossProfit - p.lines.find((l) => l.key === "opex")!.values[0]!);
  });

  it("cash flow ties opening to closing; GST output = GST payable from check-outs; profitability by home and type", async () => {
    const owner = await staffActor("owner");
    const q = { kind: "custom" as const, from: addDays(today, -200), to: today };
    const cf = await cashFlow.as(owner, q);
    expect(cf.ties).toBe(true);
    expect(cf.sections[0].lines.some((l) => l.label.startsWith("From guests"))).toBe(true);
    const g = await gstSummary.as(owner, q);
    const gst = await db().journalLine.aggregate({ where: { accountId: await key("gst_payable"), journalEntry: { sourceType: "REVENUE_RECOGNITION", effectiveDate: { gte: new Date(`${q.from}T00:00:00Z`), lte: new Date(`${q.to}T00:00:00Z`) } } }, _sum: { creditPaise: true, debitPaise: true } });
    expect(g.totalOutputPaise).toBe((gst._sum.creditPaise ?? 0) - (gst._sum.debitPaise ?? 0));
    expect(g.rates).toContain("500");
    const u = await unitProfitability.as(owner, q);
    expect(u.rows.find((r) => r.name === "The Nest")!.revenuePaise).toBeGreaterThan(0);
    const t = await bookingTypeProfitability.as(owner, q);
    const ota = t.rows.find((r) => r.type === "ota")!;
    expect(ota.commissionPaise).toBeGreaterThan(0);
    const p = await profitAndLoss.as(owner, { ...q, compare: "none" });
    expect(t.rows.reduce((s, r) => s + r.revenuePaise, 0)).toBeLessThanOrEqual(p.revenue);
  });

  it("exports: the same table as Excel and PDF", async () => {
    const owner = await staffActor("owner");
    const t = await reportTable.as(owner, "pnl", { kind: "fy" });
    expect(t.rows.some((r) => r.cells[0] === "EBITDA")).toBe(true);
    const x = await tableToXlsx(t);
    expect(Buffer.from(x.slice(0, 2)).toString()).toBe("PK");
    const pdf = await tableToPdf(await reportTable.as(owner, "gst", { kind: "fy" }));
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe("%PDF-");
    for (const name of ["trial", "cashflow", "units", "types"] as const) expect((await reportTable.as(owner, name, { kind: "fy" })).rows.length).toBeGreaterThan(0);
  });
});

describe("who sees what", () => {
  it("manager: balances, money-account statements, expenses, cash closing; not income statements, reports, transfers or reconciliation", async () => {
    const manager = await staffActor("manager");
    const b = await balances.as(manager);
    expect(b.rows.every((r) => r.type === "ASSET" || r.type === "LIABILITY")).toBe(true);
    const s = await accountStatement.as(manager, { accountId: await key("cash_property"), from: addDays(today, -400), to: today });
    expect(s.rows.length).toBeGreaterThan(0);
    const last = s.rows[s.rows.length - 1];
    expect(last.balancePaise).toBe(s.closingPaise);
    await expect(accountStatement.as(manager, { accountId: await key("rev_stay") })).rejects.toThrow();
    await expect(profitAndLoss.as(manager)).rejects.toThrow();
    await expect(createTransfer.as(manager, { fromAccountId: await key("cash_owner"), toAccountId: await key("bank_hdfc"), amountPaise: 100, date: today })).rejects.toThrow();
    for (const role of ["caretaker", "kitchen"] as const) {
      await expect(balances.as(await staffActor(role))).rejects.toThrow();
      await expect(cashClosing.as(await staffActor(role))).rejects.toThrow();
    }
  });

  it("ends balanced", async () => {
    await expectBalanced();
  });
});

describe("who holds the cash", () => {
  it("the Owner hands a cash box to someone (and only cash boxes are held by a person)", async () => {
    const owner = await staffActor("owner");
    const { chartOfAccounts: chart, saveAccount: save } = await import("@/server/books/accounts");
    const c = await chart.as(owner);
    const box = c.rows.find((r) => r.systemKey === "cash_property")!;
    const bank = c.rows.find((r) => r.subtype === "BANK")!;
    const manager = (await staffActor("manager")).membershipId;
    expect(c.holders.map((h) => h.id)).toContain(manager);
    const was = box.custodianMembershipId;
    await save.as(owner, { id: box.id, code: box.code, name: box.name, type: box.type as "ASSET", subtype: box.subtype, custodianMembershipId: manager });
    expect((await db().ledgerAccount.findUniqueOrThrow({ where: { id: box.id }, select: { custodianMembershipId: true } })).custodianMembershipId).toBe(manager);
    await expect(save.as(owner, { id: bank.id, code: bank.code, name: bank.name, type: bank.type as "ASSET", subtype: bank.subtype, custodianMembershipId: manager })).rejects.toThrow(/Only cash/);
    await save.as(owner, { id: box.id, code: box.code, name: box.name, type: box.type as "ASSET", subtype: box.subtype, custodianMembershipId: was ?? "" });
    await expect(save.as(await staffActor("manager"), { id: box.id, code: box.code, name: box.name, type: "ASSET", subtype: "CASH", custodianMembershipId: manager })).rejects.toThrow();
  });
});
