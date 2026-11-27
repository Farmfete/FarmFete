import "server-only";
import { defaultProvisioner } from "@/server/auth/provisioner";
import { ensureGuestLogin } from "@/server/guests/ensure-guest-login";
import type { Db } from "@/lib/db/scoped";
import { addDays, localDate, nightsBetween } from "@/lib/format/dates";
import { paymentStateFor, splitTax } from "@/lib/payments/plan";
import { firmUpBookingClaims, Unavailable } from "@/server/availability/engine";
import { emit, staffAlert } from "@/server/notify/bus";
import { bookingSnapshot } from "@/server/notify/vars";
import { syncBookingTasks } from "@/server/tasks/booking-tasks";
import { bookingAccounts, postJournal, receiptNumber } from "./ledger";
import type { PaymentGateway } from "./gateway";
import type { FolioLineKind } from "@/generated/prisma/client";

/**
 * Booking money: the STAY folio, what has been paid, confirmation once the up-front amount
 * is covered. Library code — the caller owns the transaction (the webhook and jobs run as the
 * system; staff ops run under their role) and has already decided the caller may do this.
 */

const QUOTE_TO_FOLIO: Record<string, FolioLineKind> = {
  ACCOMMODATION: "ACCOMMODATION", EXTRA_ADULT: "EXTRA_GUEST", CHILD: "EXTRA_GUEST", PET: "EXTRA_GUEST",
  MEAL: "MEAL", ADDON: "ADDON", EVENT_FEE: "EVENT", DISCOUNT: "DISCOUNT",
};
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Creates the STAY folio from the booking's accepted (frozen) quote, once. */
export async function ensureStayFolio(db: Db, bookingId: string): Promise<string> {
  const b = await db.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: { id: true, organizationId: true, propertyId: true, quoteId: true, checkInDate: true, folios: { where: { kind: "STAY" }, select: { id: true } } },
  });
  if (b.folios[0]) return b.folios[0].id;
  if (!b.quoteId) throw new Error(`booking ${bookingId} has no accepted quote to bill from`);
  const lines = await db.quoteLine.findMany({ where: { quoteId: b.quoteId }, orderBy: { sortOrder: "asc" } });
  const folio = await db.folio.create({ data: { organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id, kind: "STAY" }, select: { id: true } });
  await db.folioLine.createMany({
    data: lines.map((l) => ({
      organizationId: b.organizationId, propertyId: b.propertyId, folioId: folio.id, kind: QUOTE_TO_FOLIO[l.kind] ?? "ADJUSTMENT",
      serviceDate: l.serviceDate ?? b.checkInDate, description: l.description, quantity: l.quantity, unitPricePaise: l.unitPricePaise,
      amountPaise: l.amountPaise, taxCategory: l.taxCategory, taxRateBp: l.taxRateBp, taxPaise: l.taxPaise,
      sourceType: "quote_line", sourceId: l.id,
    })),
  });
  return folio.id;
}

export type StayAccount = {
  folioId: string | null;
  duePaise: number; taxablePaise: number; taxPaise: number;
  paidPaise: number; refundedPaise: number; netPaidPaise: number; balancePaise: number; requiredPaise: number;
  buckets: { accommodation: number; food: number; addons: number };
};

type FolioKind = "STAY" | "EXTRAS";

/** One folio's charges, payments (verified allocations to it) and refunds (of receipts paid into it). */
async function folioAccount(db: Db, bookingId: string, kind: FolioKind) {
  const folio = await db.folio.findFirst({
    where: { bookingId, kind },
    select: { id: true, isClosed: true, folioLines: { where: { voidedAt: null }, select: { kind: true, amountPaise: true, taxPaise: true } } },
  });
  const lines = folio?.folioLines ?? [];
  const taxable = lines.reduce((s, l) => s + l.amountPaise, 0);
  const tax = lines.reduce((s, l) => s + l.taxPaise, 0);
  const buckets = { accommodation: 0, food: 0, addons: 0 };
  for (const l of lines) {
    const k = l.kind === "MEAL" || l.kind === "ALA_CARTE" ? "food" : l.kind === "ADDON" ? "addons" : "accommodation";
    buckets[k] += l.amountPaise;
  }
  let paid = 0;
  let refunded = 0;
  if (folio) {
    paid = (await db.receiptAllocation.aggregate({ where: { bookingId, folioId: folio.id, receipt: { status: "VERIFIED" } }, _sum: { amountPaise: true } }))._sum.amountPaise ?? 0;
    // refunds of receipts paid into this folio (deposit receipts are refunded from the deposit, never from a folio)
    refunded = (await db.refund.aggregate({ where: { bookingId, status: "SUCCEEDED", receipt: { purpose: kind, receiptAllocations: { some: { folioId: folio.id } } } }, _sum: { amountPaise: true } }))._sum.amountPaise ?? 0;
  }
  return {
    folioId: folio?.id ?? null, isClosed: folio?.isClosed ?? false, duePaise: taxable + tax, taxablePaise: taxable, taxPaise: tax, paidPaise: paid, refundedPaise: refunded,
    netPaidPaise: paid - refunded, buckets: { accommodation: Math.max(0, buckets.accommodation), food: Math.max(0, buckets.food), addons: Math.max(0, buckets.addons) },
  };
}

/** What the stay costs, what has been paid towards it (verified, net of refunds) and what is left. */
export async function stayAccount(db: Db, bookingId: string): Promise<StayAccount> {
  const b = await db.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { requiredUpfrontPaise: true } });
  const f = await folioAccount(db, bookingId, "STAY");
  return {
    folioId: f.folioId, duePaise: f.duePaise, taxablePaise: f.taxablePaise, taxPaise: f.taxPaise,
    paidPaise: f.paidPaise, refundedPaise: f.refundedPaise, netPaidPaise: f.netPaidPaise, balancePaise: Math.max(0, f.duePaise - f.netPaidPaise),
    requiredPaise: Math.min(b.requiredUpfrontPaise ?? f.duePaise, f.duePaise), buckets: f.buckets,
  };
}

export type DepositAccount = { requiredPaise: number; receivedPaise: number; appliedPaise: number; refundedPaise: number; heldPaise: number; pendingPaise: number };

/** The refundable security deposit, kept apart from the bill: received, applied to damages, refunded, still held. */
export async function depositAccount(db: Db, bookingId: string): Promise<DepositAccount> {
  const b = await db.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { securityDepositPaise: true } });
  const received = (await db.receiptAllocation.aggregate({ where: { bookingId, folioId: null, receipt: { purpose: "SECURITY_DEPOSIT", status: "VERIFIED" } }, _sum: { amountPaise: true } }))._sum.amountPaise ?? 0;
  const pending = (await db.receiptAllocation.aggregate({ where: { bookingId, folioId: null, receipt: { purpose: "SECURITY_DEPOSIT", status: "PENDING_VERIFICATION" } }, _sum: { amountPaise: true } }))._sum.amountPaise ?? 0;
  const applied = (await db.receiptAllocation.aggregate({ where: { bookingId, folioId: { not: null }, receipt: { purpose: "SECURITY_DEPOSIT", status: "VERIFIED" } }, _sum: { amountPaise: true } }))._sum.amountPaise ?? 0;
  const refunded = (await db.refund.aggregate({ where: { bookingId, status: { in: ["SUCCEEDED", "PROCESSING", "SUBMITTED"] }, receipt: { purpose: "SECURITY_DEPOSIT" } }, _sum: { amountPaise: true } }))._sum.amountPaise ?? 0;
  return { requiredPaise: b.securityDepositPaise, receivedPaise: received, appliedPaise: applied, refundedPaise: refunded, heldPaise: received - applied - refunded, pendingPaise: pending };
}

export type BookingLedger = {
  stay: Awaited<ReturnType<typeof folioAccount>>;
  extras: Awaited<ReturnType<typeof folioAccount>>;
  deposit: DepositAccount;
  /** Charges on the bill (stay + extras). The deposit is not a charge. */
  totalPaise: number;
  /** Payments towards the bill, net of refunds. Deposit money counts only once applied to extras. */
  netPaidPaise: number;
  /** THE invariant: due = total − net payments (negative = in credit). */
  duePaise: number;
};

export async function bookingLedger(db: Db, bookingId: string): Promise<BookingLedger> {
  const stay = await folioAccount(db, bookingId, "STAY");
  const extras = await folioAccount(db, bookingId, "EXTRAS");
  const deposit = await depositAccount(db, bookingId);
  const totalPaise = stay.duePaise + extras.duePaise;
  const netPaidPaise = stay.netPaidPaise + extras.netPaidPaise;
  return { stay, extras, deposit, totalPaise, netPaidPaise, duePaise: totalPaise - netPaidPaise };
}

/** The org's provider account row for the configured gateway (created on first use). */
export async function providerAccountFor(db: Db, propertyId: string, gateway: PaymentGateway) {
  const p = await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { organizationId: true, legalEntityId: true } });
  const existing = await db.paymentProviderAccount.findFirst({
    where: { provider: gateway.provider, merchantId: gateway.keyId },
    select: { id: true, ledgerAccountId: true, legalEntityId: true },
  });
  if (existing) return existing;
  const accts = await bookingAccounts(db, p.legalEntityId);
  return db.paymentProviderAccount.create({
    data: {
      organizationId: p.organizationId, legalEntityId: p.legalEntityId, provider: gateway.provider, merchantId: gateway.keyId,
      credentialsRef: "env:RAZORPAY_KEY_SECRET", mode: gateway.mode, ledgerAccountId: accts.clearing,
    },
    select: { id: true, ledgerAccountId: true, legalEntityId: true },
  });
}

export async function systemAudit(db: Db, a: { organizationId: string; propertyId: string; action: string; entityType: string; entityId: string; after?: unknown; reason?: string }) {
  await db.auditLog.createMany({
    data: [{
      organizationId: a.organizationId, propertyId: a.propertyId, actorKind: "system", action: a.action, entityType: a.entityType,
      entityId: a.entityId, after: a.after === undefined ? undefined : JSON.parse(JSON.stringify(a.after)), reason: a.reason,
    }],
  });
}

export type AllocPurpose = "STAY" | "EXTRAS" | "SECURITY_DEPOSIT";

/** The booking's EXTRAS folio (damages, à-la-carte, late checkout), created on first use. */
export async function ensureExtrasFolio(db: Db, bookingId: string): Promise<string> {
  const f = await db.folio.findFirst({ where: { bookingId, kind: "EXTRAS" }, select: { id: true } });
  if (f) return f.id;
  const b = await db.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { organizationId: true, propertyId: true } });
  return (await db.folio.create({ data: { organizationId: b.organizationId, propertyId: b.propertyId, bookingId, kind: "EXTRAS" }, select: { id: true } })).id;
}

/**
 * Allocates a receipt: stay and extras money to their folio (split into taxable value and GST
 * in the folio's proportion), a security deposit to no folio (it is held, not earned).
 */
export async function allocateReceipt(db: Db, a: { receiptId: string; bookingId: string; purpose: AllocPurpose; amountPaise: number }) {
  const b = await db.booking.findUniqueOrThrow({ where: { id: a.bookingId }, select: { organizationId: true, propertyId: true } });
  let folioId: string | null = null;
  let taxable = a.amountPaise;
  let tax = 0;
  if (a.purpose !== "SECURITY_DEPOSIT") {
    folioId = a.purpose === "STAY" ? await ensureStayFolio(db, a.bookingId) : await ensureExtrasFolio(db, a.bookingId);
    const f = await folioAccount(db, a.bookingId, a.purpose);
    ({ taxable, tax } = splitTax(a.amountPaise, f.taxablePaise, f.taxPaise));
  }
  await db.receiptAllocation.create({
    data: { organizationId: b.organizationId, propertyId: b.propertyId, receiptId: a.receiptId, bookingId: a.bookingId, folioId, amountPaise: a.amountPaise, taxableAmountPaise: taxable, taxPaise: tax },
  });
  return folioId;
}

/**
 * Books a verified receipt (accrual). Stay/extras money: Dr where it went (cash, bank, Razorpay);
 * Cr Guest advances, until check-out recognises the revenue. Deposit: Cr 2030 Security deposits
 * held, never revenue. Idempotent.
 */
export async function postReceiptJournal(db: Db, receiptId: string, note?: string): Promise<string> {
  const r = await db.receipt.findUniqueOrThrow({
    where: { id: receiptId },
    select: {
      id: true, organizationId: true, propertyId: true, legalEntityId: true, purpose: true, amountPaise: true, receivedAt: true, depositAccountId: true, receiptNumber: true, journalEntryId: true, contactId: true,
      receiptAllocations: { select: { bookingId: true, booking: { select: { code: true, property: { select: { timezone: true } } } } } },
    },
  });
  if (r.journalEntryId) return r.journalEntryId;
  const alloc = r.receiptAllocations[0];
  if (!alloc) throw new Error(`receipt ${receiptId} has no allocation`);
  const A = await bookingAccounts(db, r.legalEntityId);
  const date = localDate(r.receivedAt, alloc.booking.property.timezone);
  const base = { bookingId: alloc.bookingId };
  const lines: Parameters<typeof postJournal>[1]["lines"] = [
    { accountId: r.depositAccountId, debit: r.amountPaise, ...base, contactId: r.contactId },
    { accountId: r.purpose === "SECURITY_DEPOSIT" ? A.deposits : A.guestAdvances, credit: r.amountPaise, ...base, contactId: r.contactId },
  ];
  const jeId = await postJournal(db, {
    organizationId: r.organizationId, propertyId: r.propertyId, legalEntityId: r.legalEntityId, date, sourceType: "RECEIPT", sourceId: r.id,
    memo: `${r.purpose === "SECURITY_DEPOSIT" ? "Security deposit" : "Receipt"} ${r.receiptNumber ?? ""} for ${alloc.booking.code}${note ? ` (${note})` : ""}`, lines,
  });
  await db.receipt.update({ where: { id: r.id }, data: { journalEntryId: jeId }, select: { id: true } });
  return jeId;
}

/**
 * Records a captured gateway payment against its intent: VERIFIED receipt (the gateway's
 * signed webhook is the verification), allocation to the STAY folio and the journal entry
 * (Dr Razorpay settlement; Cr Guest advances). Idempotent per payment id.
 */
export async function recordGatewayReceipt(
  db: Db,
  args: { intentId: string; paymentId: string; amountPaise: number; at: Date },
): Promise<{ receiptId: string; duplicate: boolean }> {
  const intent = await db.paymentIntent.findUniqueOrThrow({
    where: { id: args.intentId },
    select: {
      id: true, organizationId: true, propertyId: true, bookingId: true, purpose: true,
      providerAccount: { select: { legalEntityId: true, ledgerAccountId: true } },
      booking: { select: { code: true, contactId: true, property: { select: { timezone: true } } } },
    },
  });
  const dup = await db.receipt.findFirst({ where: { intentId: intent.id, providerTxnId: args.paymentId }, select: { id: true } });
  if (dup) return { receiptId: dup.id, duplicate: true };

  const date = localDate(args.at, intent.booking.property.timezone);
  const legalEntityId = intent.providerAccount.legalEntityId;
  const number = await receiptNumber(db, intent.organizationId, intent.propertyId, legalEntityId, date);
  const receipt = await db.receipt.create({
    data: {
      organizationId: intent.organizationId, propertyId: intent.propertyId, legalEntityId, contactId: intent.booking.contactId,
      method: "GATEWAY", purpose: intent.purpose, status: "VERIFIED", amountPaise: args.amountPaise, receivedAt: args.at,
      intentId: intent.id, providerTxnId: args.paymentId, depositAccountId: intent.providerAccount.ledgerAccountId,
      receiptNumber: number, verifiedAt: args.at,
    },
    select: { id: true },
  });
  await allocateReceipt(db, { receiptId: receipt.id, bookingId: intent.bookingId, purpose: intent.purpose as AllocPurpose, amountPaise: args.amountPaise });
  await postReceiptJournal(db, receipt.id, `Razorpay ${args.paymentId}`);
  await db.paymentIntent.update({ where: { id: intent.id }, data: { status: "SUCCEEDED", providerPaymentId: args.paymentId, lastCheckedAt: args.at }, select: { id: true } });
  await emit(db, {
    type: "payment.received", organizationId: intent.organizationId, propertyId: intent.propertyId, bookingId: intent.bookingId, contactId: intent.booking.contactId,
    data: { receiptId: receipt.id, amountPaise: args.amountPaise, receiptNumber: number }, dedupeKey: `payment.received:${receipt.id}`,
  });
  return { receiptId: receipt.id, duplicate: false };
}

/** The guest's meals for the stay, planned from the booking's meal plan (kitchen board). */
export async function planMeals(db: Db, bookingId: string) {
  const b = await db.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: {
      organizationId: true, propertyId: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true,
      bookingUnits: { select: { mealPlan: { select: { meals: true, name: true } } } },
      bookingGuests: { select: { diet: true, allergyNotes: true } },
      quote: { select: { inputs: true } },
    },
  });
  const meals = [...new Set(b.bookingUnits.flatMap((u) => u.mealPlan?.meals ?? []))];
  const plan = b.bookingUnits.map((u) => u.mealPlan?.name).find(Boolean) ?? null;
  // Add-ons that are meals (BBQ night): planned on the arrival evening.
  const wanted = (((b.quote?.inputs ?? {}) as { input?: { addOns?: { addOnId: string; quantity: number }[] } }).input?.addOns ?? []);
  const mealAddOns = wanted.length
    ? await db.addOn.findMany({ where: { id: { in: wanted.map((a) => a.addOnId) }, mealType: { not: null } }, select: { name: true, mealType: true } })
    : [];
  if (!meals.length && !mealAddOns.length) return 0;
  const checkIn = iso(b.checkInDate);
  const nights = nightsBetween(checkIn, iso(b.checkOutDate));
  const people = b.adults + b.childAges.length;
  const diets: Record<string, number> = {};
  for (const g of b.bookingGuests) if (g.diet) diets[g.diet] = (diets[g.diet] ?? 0) + 1;
  const known = Object.values(diets).reduce((s, n) => s + n, 0);
  if (known < people) diets.UNSPECIFIED = people - known;
  const allergies = b.bookingGuests.map((g) => g.allergyNotes).filter(Boolean).join("; ") || null;
  const base = { organizationId: b.organizationId, propertyId: b.propertyId, population: "GUEST" as const, bookingId, plannedAdults: b.adults, plannedChildren: b.childAges.length, dietCounts: diets, allergyNotes: allergies };
  const rows = [];
  for (let n = 0; n <= nights; n++) {
    const d = addDays(checkIn, n);
    for (const meal of meals) {
      if (meal === "BREAKFAST" && n === 0) continue; // arrival day: not here for breakfast
      if (meal !== "BREAKFAST" && n === nights) continue; // departure day: leaves after breakfast
      rows.push({ ...base, date: new Date(`${d}T00:00:00Z`), mealType: meal, menuPackage: plan });
    }
  }
  for (const a of mealAddOns) rows.push({ ...base, date: new Date(`${checkIn}T00:00:00Z`), mealType: a.mealType!, menuPackage: a.name });
  const res = await db.mealService.createMany({ data: rows, skipDuplicates: true });
  return res.count;
}

/** Re-plans upcoming (not yet locked) meals after the guest's pre-arrival form or a change. */
export async function replanMeals(db: Db, bookingId: string, today: string) {
  await db.mealService.deleteMany({ where: { bookingId, status: "PLANNED", date: { gte: new Date(`${today}T00:00:00Z`) } } });
  return planMeals(db, bookingId);
}

/** The policy in force: the approved one, else the latest proposal (shown to guests as such). */
export async function currentPolicy(db: Db, propertyId: string, kind: "HOUSE_RULES" | "CANCELLATION") {
  const rows = await db.policy.findMany({
    where: { propertyId, kind, effectiveTo: null, status: { in: ["APPROVED", "PROPOSED"] } },
    orderBy: { version: "desc" },
    select: { id: true, version: true, status: true, title: true, body: true, rules: true, decisionCode: true },
  });
  return rows.find((r) => r.status === "APPROVED") ?? rows[0] ?? null;
}

async function policySnapshot(db: Db, propertyId: string, acceptedAt: Date | null) {
  const pick = async (kind: "HOUSE_RULES" | "CANCELLATION") => currentPolicy(db, propertyId, kind);
  return JSON.parse(JSON.stringify({ houseRules: await pick("HOUSE_RULES"), cancellation: await pick("CANCELLATION"), acceptedAt }));
}

/**
 * A cancelled or no-show stay is no longer sold: its stay charges are voided and replaced by
 * one "retained" line equal to what is kept after refunds (cancellation fee / forfeited
 * advance). So the bill always reads true: due = total − net payments, and a cancelled
 * booking with its refunds done owes nothing. Re-run after each refund. GST on the retained
 * amount is not decided (DEC); the line carries 0% until it is.
 */
async function rebaseRetained(db: Db, bookingId: string, status: "CANCELLED" | "NO_SHOW") {
  const folio = await db.folio.findFirst({ where: { bookingId, kind: "STAY" }, select: { id: true, organizationId: true, propertyId: true, folioLines: { where: { voidedAt: null }, select: { id: true, kind: true, amountPaise: true } } } });
  if (!folio) return;
  const f = await folioAccount(db, bookingId, "STAY");
  const keep = Math.max(0, f.netPaidPaise);
  const sold = folio.folioLines.filter((l) => l.kind !== "CANCELLATION_FEE");
  const fees = folio.folioLines.filter((l) => l.kind === "CANCELLATION_FEE");
  if (!sold.length && fees.length === 1 && fees[0].amountPaise === keep) return;
  const now = new Date();
  const why = status === "NO_SHOW" ? "No-show" : "Booking cancelled";
  if (sold.length) await db.folioLine.updateMany({ where: { id: { in: sold.map((l) => l.id) } }, data: { voidedAt: now, voidReason: why } });
  if (fees.length) await db.folioLine.updateMany({ where: { id: { in: fees.map((l) => l.id) } }, data: { voidedAt: now, voidReason: "Retained amount recalculated" } });
  if (keep > 0) {
    const b = await db.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { checkInDate: true } });
    await db.folioLine.create({
      data: {
        organizationId: folio.organizationId, propertyId: folio.propertyId, folioId: folio.id, kind: "CANCELLATION_FEE", serviceDate: b.checkInDate,
        description: status === "NO_SHOW" ? "No-show: advance retained" : "Cancellation: amount retained per policy", quantity: 1, unitPricePaise: keep, amountPaise: keep,
        taxCategory: "OTHER_SERVICE", taxRateBp: 0, taxPaise: 0, sourceType: "retained",
      },
      select: { id: true },
    });
  }
}

/**
 * A confirmed booking converts its query (Query Directory): the one it was made from, or
 * the guest's open queries for about the same dates (a guest who enquired, then booked online).
 */
async function convertQueries(db: Db, bookingId: string, now: Date) {
  const b = await db.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { enquiryId: true, contactId: true, checkInDate: true } });
  const near = (d: Date) => ({ gte: new Date(d.getTime() - 3 * 86_400_000), lte: new Date(d.getTime() + 3 * 86_400_000) });
  const open = { in: ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "AWAITING_DECISION"] as ("NEW")[] };
  const ids = (await db.enquiry.findMany({
    where: { OR: [...(b.enquiryId ? [{ id: b.enquiryId }] : []), { contactId: b.contactId, status: open, OR: [{ checkIn: null }, { checkIn: near(b.checkInDate) }] }] },
    select: { id: true }, orderBy: { createdAt: "desc" },
  })).map((e) => e.id);
  if (!ids.length) return;
  await db.enquiry.updateMany({ where: { id: { in: ids }, status: { not: "WON" } }, data: { status: "WON", wonAt: now, nextFollowUpAt: null } });
  await db.task.updateMany({ where: { enquiryId: { in: ids }, state: { notIn: ["APPROVED", "CANCELLED", "SUBMITTED"] } }, data: { state: "CANCELLED" } });
  if (!b.enquiryId) await db.booking.update({ where: { id: bookingId }, data: { enquiryId: ids[0] }, select: { id: true } });
}

export type SettleResult = { status: string; paymentState: string; confirmed: boolean; conflict: boolean; account: StayAccount };

/**
 * After money moves: update the payment state, and confirm a held booking once verified
 * payments cover its up-front amount. Payment that arrives after the hold lapsed reclaims
 * the dates if still free; if not, the booking becomes PAYMENT_CONFLICT for a manager.
 */
export async function settleBooking(db: Db, bookingId: string, opts: { now: Date; trigger: string }): Promise<SettleResult> {
  const b = await db.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: { id: true, code: true, status: true, organizationId: true, propertyId: true, contactId: true, policyAcceptedAt: true, checkInDate: true },
  });
  if (b.status === "CANCELLED" || b.status === "NO_SHOW") await rebaseRetained(db, bookingId, b.status);
  const acct = await stayAccount(db, bookingId);
  const ledger = await bookingLedger(db, bookingId);
  const paymentState = paymentStateFor(ledger.totalPaise, ledger.netPaidPaise);
  const balanceDue = Math.max(0, ledger.duePaise);
  const holdable = ["AWAITING_PAYMENT", "HELD", "HOLD_EXPIRED", "PAYMENT_CONFLICT"].includes(b.status);
  let status = b.status as string;
  let confirmed = false;
  let conflict = false;
  if (holdable && acct.duePaise > 0 && acct.netPaidPaise >= acct.requiredPaise) {
    try {
      await firmUpBookingClaims(db, { bookingId, now: opts.now });
      await db.booking.update({
        where: { id: bookingId },
        data: {
          status: "CONFIRMED", confirmedAt: opts.now, holdExpiresAt: null, paymentState, balanceDuePaise: balanceDue,
          policySnapshot: await policySnapshot(db, b.propertyId, b.policyAcceptedAt),
        },
        select: { id: true },
      });
      await db.bookingStatusHistory.createMany({ data: [{ organizationId: b.organizationId, propertyId: b.propertyId, bookingId, fromStatus: b.status, toStatus: "CONFIRMED", trigger: opts.trigger }] });
      await planMeals(db, bookingId);
      await syncBookingTasks(db, bookingId);
      await convertQueries(db, bookingId, opts.now);
      // Bookings taken by staff (phone, OTA, walk-in) get the guest a sign-in on confirmation too.
      await ensureGuestLogin(db as never, defaultProvisioner(), b.contactId);
      await emit(db, {
        type: "booking.confirmed", organizationId: b.organizationId, propertyId: b.propertyId, bookingId, contactId: b.contactId,
        data: { snapshot: await bookingSnapshot(db, bookingId) }, dedupeKey: `booking.confirmed:${bookingId}`,
      });
      status = "CONFIRMED";
      confirmed = true;
    } catch (err) {
      if (!(err instanceof Unavailable)) throw err;
      conflict = true;
      if (b.status !== "PAYMENT_CONFLICT") {
        await db.booking.update({ where: { id: bookingId }, data: { status: "PAYMENT_CONFLICT", holdExpiresAt: null, paymentState, balanceDuePaise: balanceDue }, select: { id: true } });
        await db.bookingStatusHistory.createMany({
          data: [{ organizationId: b.organizationId, propertyId: b.propertyId, bookingId, fromStatus: b.status, toStatus: "PAYMENT_CONFLICT", trigger: opts.trigger, reason: "Paid after the hold lapsed; the dates were taken" }],
        });
        await staffAlert(db, { organizationId: b.organizationId, propertyId: b.propertyId, bookingId }, {
          kind: "payment.conflict", title: "Paid, but the dates were taken", hasMoney: true, roles: ["MANAGER"],
          detail: `${b.code} paid ${Math.round(acct.netPaidPaise / 100).toLocaleString("en-IN")} rupees after the hold lapsed and the dates went to someone else. Call the guest: move the stay or refund.`,
        }, `payment.conflict:${bookingId}`);
      }
      status = "PAYMENT_CONFLICT";
    }
  } else {
    // A lapsed hold owes nothing (the stay never happened); cancelled / no-show stays owe their extras, if any.
    await db.booking.update({ where: { id: bookingId }, data: { paymentState, balanceDuePaise: b.status === "HOLD_EXPIRED" ? 0 : balanceDue }, select: { id: true } });
  }
  // the books follow the bill: revenue at check-out / cancellation, corrected when it changes
  const { recogniseBooking } = await import("@/server/books/post");
  await recogniseBooking(db, bookingId, { now: opts.now });
  return { status, paymentState, confirmed, conflict, account: acct };
}
