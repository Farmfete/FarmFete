import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { StaffActor } from "@/lib/access/actor";
import { systemPrisma } from "@/lib/db/client";
import type { Db } from "@/lib/db/scoped";
import { localDate } from "@/lib/format/dates";
import { splitTax } from "@/lib/payments/plan";
import { InvalidRequest } from "@/server/availability/engine";
import { bookingAccounts, postJournal, receiptNumber } from "@/server/payments/ledger";
import { allocateReceipt, bookingLedger, ensureExtrasFolio, postReceiptJournal, providerAccountFor, settleBooking } from "@/server/payments/settle";
import { bookRefund, refundableReceipts, submitRefund } from "@/server/payments/refunds";
import { requireGateway, type PaymentGateway } from "@/server/payments/gateway";
import { emit } from "@/server/notify/bus";
import { receiptPdf, stayBillPdf } from "./invoice-pdf";
import { createOfflineBooking, OfflineBookingInput } from "./backoffice";

/**
 * Money on a booking, recorded by staff: payments (advance, part, balance, security deposit)
 * in cash / UPI / bank / card / cheque / OTA payout, a second person verifying them, refunds
 * (by Razorpay or by hand) and deposit refunds, and applying a deposit to damages.
 *
 * The guard checks the staff member's permission and that RLS lets them see the booking;
 * the writes then run as the system, because they post to the ledger (which only the books
 * role may write directly). Every write is audited as the staff member. Rules:
 *  - a payment counts only once VERIFIED by someone other than whoever entered it;
 *  - a security deposit is never revenue: Dr cash/bank, Cr 2030 — until applied to charges;
 *  - due = total − net payments, always (bookingLedger).
 */

const staff = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as StaffActor;
};
async function visibleBooking(db: Db, code: string) {
  const b = await db.booking.findFirst({ where: { code: code.toUpperCase() }, select: { id: true } });
  if (!b) throw new NotFound("Booking not found");
  return b.id;
}
async function staffAudit(db: Db, a: StaffActor, x: { propertyId: string; action: string; entityType: string; entityId: string; after?: unknown; reason?: string }) {
  await db.auditLog.createMany({
    data: [{ organizationId: a.organizationId, propertyId: x.propertyId, actorKind: "staff", actorUserId: a.userId, actorMembershipId: a.membershipId, action: x.action, entityType: x.entityType, entityId: x.entityId, after: x.after === undefined ? undefined : JSON.parse(JSON.stringify(x.after)), reason: x.reason }],
  });
}

/** The Razorpay account row for payment links (registered on first use; only the books role may write it). */
// access: called only from createOfflineBooking (booking.manage), after its guard.
export async function providerAccount(propertyId: string, gateway: PaymentGateway) {
  return systemPrisma().$transaction((tx) => providerAccountFor(tx, propertyId, gateway));
}

/** Where money can be received into: cash in hand (yours, or the caretaker's), bank, gateway clearing. */
export const receivingAccounts = defineOp({ perm: "payment.record" }, async ({ actor }) => {
  const a = staff(actor);
  const rows = await systemPrisma().ledgerAccount.findMany({
    where: { organizationId: a.organizationId, isActive: true, subtype: { in: ["CASH", "BANK", "GATEWAY_CLEARING", "CHANNEL_RECEIVABLE"] } },
    select: { id: true, code: true, name: true, subtype: true, custodianMembershipId: true }, orderBy: { code: "asc" },
  });
  // Cash: staff without books access only see their own cash in hand.
  return rows.filter((r) => r.subtype !== "CASH" || a.baseRole === "OWNER_ADMIN" || a.baseRole === "MANAGER" || r.custodianMembershipId === a.membershipId);
});

export const PaymentInput = z.object({
  purpose: z.enum(["STAY", "EXTRAS", "SECURITY_DEPOSIT"]),
  amountPaise: z.coerce.number().int().positive(),
  method: z.enum(["CASH", "UPI_TO_BANK", "BANK_TRANSFER", "CARD_POS", "CHEQUE", "CHANNEL_PAYOUT"]),
  accountId: z.string().uuid(),
  reference: z.string().trim().max(80).optional(),
  receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** Records money received. It counts once a second person verifies it (maker-checker). */
export const recordPayment = defineOp({ perm: "payment.record" }, async ({ db, actor }, code: string, raw: z.input<typeof PaymentInput>) => {
  const a = staff(actor);
  const bookingId = await visibleBooking(db, code);
  const v = PaymentInput.parse(raw);
  if (v.method !== "CASH" && !v.reference) throw new InvalidRequest("Enter the UTR / transaction / cheque reference");
  return systemPrisma().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { id: true, code: true, status: true, organizationId: true, propertyId: true, contactId: true, property: { select: { legalEntityId: true, timezone: true } } } });
    if (["CANCELLED", "CLOSED", "HOLD_EXPIRED"].includes(b.status) && v.purpose !== "SECURITY_DEPOSIT") throw new InvalidRequest("This booking can't take payments");
    const acct = await tx.ledgerAccount.findFirst({ where: { id: v.accountId, legalEntityId: b.property.legalEntityId, isActive: true }, select: { id: true, subtype: true } });
    if (!acct) throw new InvalidRequest("Choose where the money went");
    if (v.method === "CASH" && acct.subtype !== "CASH") throw new InvalidRequest("Cash goes into a cash-in-hand account");
    if (v.method !== "CASH" && acct.subtype === "CASH") throw new InvalidRequest("Only cash goes into cash in hand");
    if (v.reference) {
      const dup = await tx.receipt.findFirst({ where: { legalEntityId: b.property.legalEntityId, payerReference: v.reference, status: { not: "REJECTED" } }, select: { receiptNumber: true } });
      if (dup) throw new InvalidRequest(`That reference is already on receipt ${dup.receiptNumber}`);
    }
    if (v.purpose === "EXTRAS") await ensureExtrasFolio(tx, b.id);
    const receivedAt = v.receivedOn ? new Date(`${v.receivedOn}T06:30:00Z`) : new Date();
    const number = await receiptNumber(tx, b.organizationId, b.propertyId, b.property.legalEntityId, localDate(receivedAt, b.property.timezone));
    const r = await tx.receipt.create({
      data: {
        organizationId: b.organizationId, propertyId: b.propertyId, legalEntityId: b.property.legalEntityId, contactId: b.contactId, method: v.method, purpose: v.purpose,
        status: "PENDING_VERIFICATION", amountPaise: v.amountPaise, receivedAt, payerReference: v.reference ?? null, depositAccountId: acct.id, receiptNumber: number, enteredByMembershipId: a.membershipId,
      },
      select: { id: true },
    });
    await allocateReceipt(tx, { receiptId: r.id, bookingId: b.id, purpose: v.purpose, amountPaise: v.amountPaise });
    await staffAudit(tx, a, { propertyId: b.propertyId, action: "payment.recorded", entityType: "Receipt", entityId: r.id, after: { booking: b.code, ...v } });
    return { receiptId: r.id, receiptNumber: number, status: "PENDING_VERIFICATION" as const };
  });
});

/**
 * New offline booking with the money received now: the booking is created (and committed)
 * under the staff member's own access, then the payment is recorded against it for a second
 * person to verify. Same checks as doing the two steps by hand.
 */
export const createOfflineWithPayment = defineOp({ perm: ["booking.manage", "payment.record"], all: true }, async ({ actor }, raw: z.input<typeof OfflineBookingInput>) => {
  const v = OfflineBookingInput.parse(raw);
  if (v.payment.mode !== "record") throw new InvalidRequest("Use the plain create for this payment option");
  const a = staff(actor);
  const created = await createOfflineBooking.as(a, v);
  const p = v.payment;
  const r = await recordPayment.as(a, created.code, { purpose: "STAY", amountPaise: p.amountPaise, method: p.method, accountId: p.accountId, reference: p.reference });
  return { ...created, receipt: r };
});

/** Verify a payment someone else recorded: it posts to the books and may confirm the booking. */
export const verifyReceipt = defineOp({ perm: "payment.verify" }, async ({ db, actor }, receiptId: string) => {
  const a = staff(actor);
  const visible = await db.receipt.findUnique({ where: { id: receiptId }, select: { id: true } });
  if (!visible) throw new NotFound("Receipt not found");
  const now = new Date();
  return systemPrisma().$transaction(async (tx) => {
    const r = await tx.receipt.findUniqueOrThrow({ where: { id: receiptId }, select: { id: true, status: true, enteredByMembershipId: true, amountPaise: true, purpose: true, receiptNumber: true, propertyId: true, organizationId: true, contactId: true, receiptAllocations: { select: { bookingId: true } } } });
    if (r.status !== "PENDING_VERIFICATION") throw new InvalidRequest("This payment isn't waiting for verification");
    if (r.enteredByMembershipId === a.membershipId) throw new InvalidRequest("Someone else must verify a payment you recorded");
    await tx.receipt.update({ where: { id: r.id }, data: { status: "VERIFIED", verifiedByMembershipId: a.membershipId, verifiedAt: now }, select: { id: true } });
    await postReceiptJournal(tx, r.id);
    const bookingId = r.receiptAllocations[0].bookingId;
    const s = await settleBooking(tx, bookingId, { now, trigger: "backoffice.payment_verified" });
    if (r.purpose !== "SECURITY_DEPOSIT") {
      await emit(tx, { type: "payment.received", organizationId: r.organizationId, propertyId: r.propertyId, bookingId, contactId: r.contactId, data: { receiptId: r.id, amountPaise: r.amountPaise, receiptNumber: r.receiptNumber }, dedupeKey: `payment.received:${r.id}` });
    }
    await staffAudit(tx, a, { propertyId: r.propertyId, action: "payment.verified", entityType: "Receipt", entityId: r.id, after: { amountPaise: r.amountPaise, confirmed: s.confirmed } });
    return { confirmed: s.confirmed, status: s.status };
  });
});

export const rejectReceipt = defineOp({ perm: "payment.verify" }, async ({ db, actor }, receiptId: string, reason: string) => {
  const a = staff(actor);
  if (!reason || reason.trim().length < 3) throw new InvalidRequest("Give a reason");
  const visible = await db.receipt.findUnique({ where: { id: receiptId }, select: { id: true, propertyId: true, status: true } });
  if (!visible) throw new NotFound("Receipt not found");
  if (visible.status !== "PENDING_VERIFICATION") throw new InvalidRequest("Only payments waiting for verification can be rejected");
  await systemPrisma().$transaction(async (tx) => {
    await tx.receipt.update({ where: { id: receiptId }, data: { status: "REJECTED", verifiedByMembershipId: a.membershipId, verifiedAt: new Date() }, select: { id: true } });
    await staffAudit(tx, a, { propertyId: visible.propertyId, action: "payment.rejected", entityType: "Receipt", entityId: receiptId, reason });
  });
});

/** Payments waiting for a second person (the Approvals list). */
export const pendingReceipts = defineOp({ perm: "payment.verify" }, async ({ db }) =>
  db.receipt.findMany({
    where: { status: "PENDING_VERIFICATION" },
    select: { id: true, receiptNumber: true, method: true, purpose: true, amountPaise: true, receivedAt: true, payerReference: true, enteredByMembershipId: true, enteredBy: { select: { displayName: true } }, receiptAllocations: { select: { booking: { select: { code: true } } } } },
    orderBy: { receivedAt: "asc" },
  }),
);

export const RefundInput = z.object({
  from: z.enum(["BILL", "DEPOSIT"]),
  amountPaise: z.coerce.number().int().positive(),
  /** RAZORPAY = back to the guest's online payment; otherwise paid out by hand from `accountId`. */
  method: z.enum(["RAZORPAY", "CASH", "UPI_TO_BANK", "BANK_TRANSFER"]),
  accountId: z.string().uuid().optional(),
  reason: z.string().trim().min(3).max(300),
  reference: z.string().trim().max(80).optional(),
});

/**
 * Refunds and deposit refunds. Razorpay refunds are booked when Razorpay confirms them; cash
 * and bank refunds are booked at once (the money has left). Against the bill, at most what
 * was paid; against the deposit, at most what is still held.
 */
export const refund = defineOp({ perm: "payment.verify" }, async ({ db, actor }, code: string, raw: z.input<typeof RefundInput>) => {
  const a = staff(actor);
  const bookingId = await visibleBooking(db, code);
  const v = RefundInput.parse(raw);
  const now = new Date();
  return systemPrisma().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { id: true, code: true, organizationId: true, propertyId: true } });
    const ledger = await bookingLedger(tx, b.id);
    const limit = v.from === "DEPOSIT" ? ledger.deposit.heldPaise : ledger.netPaidPaise;
    if (v.amountPaise > limit) throw new InvalidRequest(v.from === "DEPOSIT" ? `Only ₹${(limit / 100).toLocaleString("en-IN")} of the deposit is held` : `Only ₹${(limit / 100).toLocaleString("en-IN")} has been paid`);
    let ids: string[];
    if (v.method === "RAZORPAY") {
      if (v.from === "DEPOSIT") {
        const online = (await refundableReceipts(tx, b.id, "DEPOSIT")).reduce((s, r) => s + r.refundablePaise, 0);
        if (online < v.amountPaise) throw new InvalidRequest("The deposit wasn't paid online; refund it by cash or bank");
        const gateway = requireGateway();
        // Same path as bill refunds, restricted to deposit receipts.
        ids = [];
        let left = v.amountPaise;
        for (const r of await refundableReceipts(tx, b.id, "DEPOSIT")) {
          if (left <= 0) break;
          const take = Math.min(left, r.refundablePaise);
          const row = await tx.refund.create({ data: { organizationId: b.organizationId, propertyId: b.propertyId, receiptId: r.id, bookingId: b.id, status: "APPROVED", amountPaise: take, calculation: { kind: "deposit" }, reason: v.reason, destination: "original_payment", approvedByMembershipId: a.membershipId, submissionKey: randomUUID(), paidFromAccountId: r.depositAccountId }, select: { id: true, submissionKey: true } });
          const g = await gateway.refund({ paymentId: r.providerTxnId!, amountPaise: take, idempotencyKey: row.submissionKey, notes: { booking: b.code, refund_id: row.id } });
          await tx.refund.update({ where: { id: row.id }, data: { providerRefundId: g.id, status: "PROCESSING" }, select: { id: true } });
          ids.push(row.id);
          left -= take;
        }
      } else {
        ids = (await submitRefund(tx, requireGateway(), { bookingId: b.id, amountPaise: v.amountPaise, reason: v.reason, calculation: { kind: "manual", by: a.membershipId }, approvedByMembershipId: a.membershipId, now })).refundIds;
      }
    } else {
      if (!v.accountId) throw new InvalidRequest("Choose the account the refund is paid from");
      const acct = await tx.ledgerAccount.findFirst({ where: { id: v.accountId, isActive: true, subtype: { in: ["CASH", "BANK"] } }, select: { id: true, subtype: true } });
      if (!acct || (v.method === "CASH") !== (acct.subtype === "CASH")) throw new InvalidRequest(v.method === "CASH" ? "Cash refunds come out of a cash-in-hand account" : "Bank/UPI refunds come out of a bank account");
      // Against the newest receipts of the right kind that still have money left.
      const receipts = await tx.receipt.findMany({
        where: { status: "VERIFIED", receiptAllocations: { some: { bookingId: b.id } }, purpose: v.from === "DEPOSIT" ? "SECURITY_DEPOSIT" : { not: "SECURITY_DEPOSIT" } },
        select: { id: true, amountPaise: true, refunds: { where: { status: { notIn: ["FAILED", "REJECTED"] } }, select: { amountPaise: true } }, receiptAllocations: { where: { folioId: { not: null } }, select: { amountPaise: true } } },
        orderBy: { receivedAt: "desc" },
      });
      ids = [];
      let left = v.amountPaise;
      for (const r of receipts) {
        if (left <= 0) break;
        const applied = v.from === "DEPOSIT" ? r.receiptAllocations.reduce((s, x) => s + x.amountPaise, 0) : 0;
        const room = r.amountPaise - applied - r.refunds.reduce((s, x) => s + x.amountPaise, 0);
        const take = Math.min(left, room);
        if (take <= 0) continue;
        const row = await tx.refund.create({
          data: { organizationId: b.organizationId, propertyId: b.propertyId, receiptId: r.id, bookingId: b.id, status: "APPROVED", amountPaise: take, calculation: { kind: v.from === "DEPOSIT" ? "deposit" : "manual", method: v.method, reference: v.reference ?? null }, reason: v.reason, destination: v.method.toLowerCase(), approvedByMembershipId: a.membershipId, submissionKey: randomUUID(), paidFromAccountId: acct.id },
          select: { id: true },
        });
        await bookRefund(tx, row.id, now);
        ids.push(row.id);
        left -= take;
      }
      if (left > 0) throw new InvalidRequest("Not enough paid against this booking to refund that much");
    }
    await settleBooking(tx, b.id, { now, trigger: "backoffice.refund" });
    await staffAudit(tx, a, { propertyId: b.propertyId, action: v.from === "DEPOSIT" ? "payment.deposit_refund" : "payment.refund", entityType: "Booking", entityId: b.id, after: { ...v, refunds: ids }, reason: v.reason });
    return { refundIds: ids };
  });
});

/**
 * Uses part of the held deposit for damages / extra charges: the deposit receipt is allocated
 * to the EXTRAS folio and that part becomes revenue (Dr 2030 deposits; Cr revenue; Cr GST).
 */
export const applyDeposit = defineOp({ perm: "payment.verify" }, async ({ db, actor }, code: string, amountPaise: number) => {
  const a = staff(actor);
  const bookingId = await visibleBooking(db, code);
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw new InvalidRequest("Enter an amount");
  const now = new Date();
  return systemPrisma().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { id: true, code: true, organizationId: true, propertyId: true, property: { select: { timezone: true, legalEntityId: true } } } });
    const l = await bookingLedger(tx, b.id);
    if (amountPaise > l.deposit.heldPaise) throw new InvalidRequest(`Only ₹${(l.deposit.heldPaise / 100).toLocaleString("en-IN")} of the deposit is held`);
    const extrasDue = Math.min(l.extras.duePaise - l.extras.netPaidPaise, l.duePaise);
    if (amountPaise > extrasDue) throw new InvalidRequest(`Only ₹${(Math.max(0, extrasDue) / 100).toLocaleString("en-IN")} of extra charges are unpaid`);
    const folioId = await ensureExtrasFolio(tx, b.id);
    const receipts = await tx.receipt.findMany({
      where: { status: "VERIFIED", purpose: "SECURITY_DEPOSIT", receiptAllocations: { some: { bookingId: b.id } } },
      select: { id: true, amountPaise: true, receiptNumber: true, refunds: { where: { status: { notIn: ["FAILED", "REJECTED"] } }, select: { amountPaise: true } }, receiptAllocations: { where: { folioId: { not: null } }, select: { amountPaise: true } } },
      orderBy: { receivedAt: "asc" },
    });
    const A = await bookingAccounts(tx, b.property.legalEntityId);
    let left = amountPaise;
    for (const r of receipts) {
      if (left <= 0) break;
      const room = r.amountPaise - r.receiptAllocations.reduce((s, x) => s + x.amountPaise, 0) - r.refunds.reduce((s, x) => s + x.amountPaise, 0);
      const take = Math.min(left, room);
      if (take <= 0) continue;
      const { taxable, tax } = splitTax(take, l.extras.taxablePaise, l.extras.taxPaise);
      const alloc = await tx.receiptAllocation.create({ data: { organizationId: b.organizationId, propertyId: b.propertyId, receiptId: r.id, bookingId: b.id, folioId, amountPaise: take, taxableAmountPaise: taxable, taxPaise: tax }, select: { id: true } });
      await postJournal(tx, {
        organizationId: b.organizationId, propertyId: b.propertyId, legalEntityId: b.property.legalEntityId, date: localDate(now, b.property.timezone),
        memo: `Deposit ${r.receiptNumber} applied to charges on ${b.code}`, sourceType: "DEPOSIT_APPLIED", sourceId: alloc.id, actorMembershipId: a.membershipId,
        lines: [
          { accountId: A.deposits, debit: take, bookingId: b.id },
          { accountId: A.guestAdvances, credit: take, bookingId: b.id }, // the deposit pays the bill; never income
        ],
      });
      left -= take;
    }
    await settleBooking(tx, b.id, { now, trigger: "backoffice.deposit_applied" });
    await staffAudit(tx, a, { propertyId: b.propertyId, action: "payment.deposit_applied", entityType: "Booking", entityId: b.id, after: { amountPaise } });
    return { appliedPaise: amountPaise };
  });
});

/** The stay bill / tax invoice or a payment receipt as PDF, for staff who can see the bill. */
export const staffDocument = defineOp({ perm: "folio.read" }, async ({ db }, code: string, doc: string) => {
  const bookingId = await visibleBooking(db, code);
  return systemPrisma().$transaction(async (tx) => {
    if (doc === "bill") return stayBillPdf(tx, bookingId);
    if (!/^[0-9a-f-]{36}$/.test(doc)) throw new NotFound("Document not found");
    const r = await receiptPdf(tx, bookingId, doc);
    if (!r) throw new NotFound("Document not found");
    return r;
  });
});

/** The booking's story: status changes, every audited action, and every message sent. */
export const bookingTimeline = defineOp({ perm: "booking.read" }, async ({ db, actor }, code: string) => {
  const a = staff(actor);
  const bookingId = await visibleBooking(db, code);
  const sys = systemPrisma();
  const related = [
    bookingId,
    ...(await sys.receipt.findMany({ where: { receiptAllocations: { some: { bookingId } } }, select: { id: true } })).map((r) => r.id),
    ...(await sys.refund.findMany({ where: { bookingId }, select: { id: true } })).map((r) => r.id),
    ...(await sys.bookingChangeRequest.findMany({ where: { bookingId }, select: { id: true } })).map((r) => r.id),
    ...(await sys.folioLine.findMany({ where: { folio: { bookingId } }, select: { id: true } })).map((r) => r.id),
  ];
  const logs = await sys.auditLog.findMany({ where: { organizationId: a.organizationId, entityId: { in: related } }, select: { id: true, createdAt: true, action: true, actorKind: true, actorMembershipId: true, reason: true, after: true }, orderBy: { createdAt: "desc" }, take: 200 });
  const people = new Map((await sys.membership.findMany({ where: { id: { in: [...new Set(logs.map((l) => l.actorMembershipId).filter((x): x is string => !!x))] } }, select: { id: true, displayName: true } })).map((m) => [m.id, m.displayName]));
  const history = await db.bookingStatusHistory.findMany({ where: { bookingId }, select: { createdAt: true, fromStatus: true, toStatus: true, trigger: true, reason: true, actorMembershipId: true }, orderBy: { createdAt: "desc" } });
  const canMoney = a.permissions.has("payment.read");
  const messages = await sys.notification.findMany({
    where: { bookingId, ...(canMoney ? {} : { audience: "staff" }) },
    select: { id: true, createdAt: true, sentAt: true, channel: true, audience: true, templateKey: true, recipient: true, state: true, suppressedReason: true, subject: true, error: true, acknowledgedAt: true, ackRequired: true },
    orderBy: { createdAt: "desc" }, take: 200,
  });
  // Amounts stay out of the timeline for roles that can't see money.
  const strip = (v: unknown) => (canMoney ? v : JSON.parse(JSON.stringify(v ?? null, (k, x) => (/Paise$/.test(k) ? undefined : x))));
  return {
    events: [
      ...history.map((h) => ({ at: h.createdAt, kind: "status" as const, title: `${h.fromStatus ? `${h.fromStatus.toLowerCase().replace(/_/g, " ")} → ` : ""}${h.toStatus.toLowerCase().replace(/_/g, " ")}`, detail: h.reason ?? h.trigger, who: h.actorMembershipId ? people.get(h.actorMembershipId) ?? "staff" : "system" })),
      ...logs.map((l) => ({ at: l.createdAt, kind: "audit" as const, title: l.action.replace(/[._]/g, " "), detail: l.reason ?? (canMoney ? summarise(strip(l.after)) : null), who: l.actorMembershipId ? people.get(l.actorMembershipId) ?? "staff" : l.actorKind })),
    ].sort((x, y) => y.at.getTime() - x.at.getTime()),
    messages,
  };
});

function summarise(v: unknown): string | null {
  if (!v || typeof v !== "object") return null;
  const e = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== null && x !== undefined && typeof x !== "object").slice(0, 5);
  return e.length ? e.map(([k, x]) => `${k}: ${/Paise$/.test(k) ? `₹${(Number(x) / 100).toLocaleString("en-IN")}` : String(x)}`).join(", ") : null;
}


