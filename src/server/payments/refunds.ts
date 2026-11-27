import "server-only";
import { randomUUID } from "node:crypto";
import type { Db } from "@/lib/db/scoped";
import { localDate } from "@/lib/format/dates";
import { InvalidRequest } from "@/server/availability/engine";
import { bookingAccounts, postJournal } from "./ledger";
import type { PaymentGateway } from "./gateway";

/**
 * Refunds to the original gateway payment(s). Library: the caller owns the transaction and
 * the permission check (payment.verify for staff; the system for policy-approved
 * cancellations). Razorpay is told first inside the transaction, keyed by our submission
 * key, so a retry never refunds twice; success is booked when refund.processed arrives.
 */

/** Gateway receipts of a booking with what can still be refunded from each (newest first). */
export async function refundableReceipts(db: Db, bookingId: string, purpose: "BILL" | "DEPOSIT" = "BILL") {
  const receipts = await db.receipt.findMany({
    where: { status: "VERIFIED", method: "GATEWAY", providerTxnId: { not: null }, receiptAllocations: { some: { bookingId } }, purpose: purpose === "DEPOSIT" ? "SECURITY_DEPOSIT" : { not: "SECURITY_DEPOSIT" } },
    select: { id: true, amountPaise: true, providerTxnId: true, receivedAt: true, depositAccountId: true, receiptNumber: true, refunds: { where: { status: { notIn: ["FAILED", "REJECTED"] } }, select: { amountPaise: true } } },
    orderBy: { receivedAt: "desc" },
  });
  return receipts.map((r) => ({ ...r, refundablePaise: r.amountPaise - r.refunds.reduce((s, x) => s + x.amountPaise, 0) }));
}

/**
 * Creates refund rows against the booking's online payments (newest first). `queue` leaves
 * them APPROVAL_REQUIRED for a manager to send from admin; `send` submits them now.
 */
export async function planRefunds(
  db: Db,
  args: { bookingId: string; amountPaise: number; reason: string; calculation: Record<string, unknown>; approvedByMembershipId?: string | null; status: "APPROVAL_REQUIRED" | "APPROVED" },
): Promise<string[]> {
  if (!Number.isInteger(args.amountPaise) || args.amountPaise <= 0) throw new InvalidRequest("Refund amount must be more than zero");
  if (args.reason.trim().length < 3) throw new InvalidRequest("Give a reason for the refund");
  const receipts = await refundableReceipts(db, args.bookingId);
  const available = receipts.reduce((s, r) => s + r.refundablePaise, 0);
  if (args.amountPaise > available) throw new InvalidRequest(`Only ₹${(available / 100).toLocaleString("en-IN")} was paid online and can be refunded to the guest's payment`);
  const b = await db.booking.findUniqueOrThrow({ where: { id: args.bookingId }, select: { organizationId: true, propertyId: true } });
  let left = args.amountPaise;
  const ids: string[] = [];
  for (const r of receipts) {
    if (left <= 0) break;
    const take = Math.min(left, r.refundablePaise);
    if (take <= 0) continue;
    const refund = await db.refund.create({
      data: {
        organizationId: b.organizationId, propertyId: b.propertyId, receiptId: r.id, bookingId: args.bookingId, status: args.status,
        amountPaise: take, calculation: JSON.parse(JSON.stringify(args.calculation)), reason: args.reason.trim(), destination: "original_payment",
        approvedByMembershipId: args.approvedByMembershipId ?? null, submissionKey: randomUUID(), paidFromAccountId: r.depositAccountId,
      },
      select: { id: true },
    });
    ids.push(refund.id);
    left -= take;
  }
  await db.booking.update({ where: { id: args.bookingId }, data: { paymentState: "REFUND_PENDING" }, select: { id: true } });
  return ids;
}

/**
 * Sends one refund to Razorpay, keyed by its submission key (a retry can never refund twice).
 * It is booked in the ledger when refund.processed arrives (the webhook), not here.
 */
export async function sendRefund(db: Db, gateway: PaymentGateway, refundId: string, approvedByMembershipId?: string | null) {
  const r = await db.refund.findUniqueOrThrow({
    where: { id: refundId },
    select: { id: true, status: true, amountPaise: true, submissionKey: true, booking: { select: { code: true } }, receipt: { select: { providerTxnId: true } } },
  });
  if (!["APPROVAL_REQUIRED", "APPROVED", "FAILED"].includes(r.status)) throw new InvalidRequest("This refund was already sent");
  if (!r.receipt.providerTxnId) throw new InvalidRequest("This payment wasn't made online; refund it by bank transfer");
  const key = r.status === "FAILED" ? randomUUID() : r.submissionKey;
  const g = await gateway.refund({ paymentId: r.receipt.providerTxnId, amountPaise: r.amountPaise, idempotencyKey: key, notes: { booking: r.booking.code, refund_id: r.id } });
  await db.refund.update({
    where: { id: r.id },
    data: { providerRefundId: g.id, submissionKey: key, status: "PROCESSING", ...(approvedByMembershipId ? { approvedByMembershipId } : {}) },
    select: { id: true },
  });
  return { providerRefundId: g.id };
}

/** Plan and send at once (a manager's explicit refund). */
export async function submitRefund(
  db: Db,
  gateway: PaymentGateway,
  args: { bookingId: string; amountPaise: number; reason: string; calculation: Record<string, unknown>; approvedByMembershipId?: string | null; now?: Date },
): Promise<{ refundIds: string[] }> {
  const refundIds = await planRefunds(db, { ...args, status: "APPROVED" });
  for (const id of refundIds) await sendRefund(db, gateway, id);
  return { refundIds };
}

/**
 * Books a refund once the money has gone back (gateway confirmed, or cash/bank handed over):
 * a stay/extras refund reduces the guest's advance (if the stay was already recognised, the
 * check-out entry is corrected from the bill); a deposit refund reduces 2030. Credits the
 * account the money left from. Idempotent.
 */
export async function bookRefund(db: Db, refundId: string, at: Date): Promise<boolean> {
  const r = await db.refund.findUniqueOrThrow({
    where: { id: refundId },
    select: {
      id: true, organizationId: true, propertyId: true, bookingId: true, amountPaise: true, journalEntryId: true, paidFromAccountId: true,
      receipt: { select: { legalEntityId: true, receiptNumber: true, purpose: true } },
      booking: { select: { code: true, contactId: true, property: { select: { timezone: true } } } },
    },
  });
  if (r.journalEntryId) return false;
  const A = await bookingAccounts(db, r.receipt.legalEntityId);
  const debits = [{ accountId: r.receipt.purpose === "SECURITY_DEPOSIT" ? A.deposits : A.guestAdvances, debit: r.amountPaise, bookingId: r.bookingId, contactId: r.booking.contactId }];
  const jeId = await postJournal(db, {
    organizationId: r.organizationId, propertyId: r.propertyId, legalEntityId: r.receipt.legalEntityId, date: localDate(at, r.booking.property.timezone),
    memo: `${r.receipt.purpose === "SECURITY_DEPOSIT" ? "Deposit refund" : "Refund"} for ${r.booking.code} against ${r.receipt.receiptNumber}`, sourceType: "REFUND", sourceId: r.id,
    lines: [...debits, { accountId: r.paidFromAccountId, credit: r.amountPaise, bookingId: r.bookingId, contactId: r.booking.contactId }],
  });
  await db.refund.update({ where: { id: r.id }, data: { status: "SUCCEEDED", succeededAt: at, journalEntryId: jeId }, select: { id: true } });
  return true;
}
