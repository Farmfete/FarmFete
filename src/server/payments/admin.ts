import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { NotFound } from "@/lib/access/errors";
import { audit } from "@/lib/audit";
import type { Db } from "@/lib/db/scoped";
import { InvalidRequest } from "@/server/availability/engine";
import { cancelBooking, cancellationQuote } from "@/server/bookings/changes-core";
import { gatewayFromEnv, requireGateway } from "./gateway";
import { refundableReceipts, sendRefund, submitRefund } from "./refunds";
import { stayAccount } from "./settle";

const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

async function bookingByCode(db: Db, code: string) {
  const b = await db.booking.findFirst({
    where: { code: code.toUpperCase() },
    select: { id: true, code: true, status: true, paymentState: true, paymentPlan: true, requiredUpfrontPaise: true, propertyId: true, contactId: true, checkInDate: true, contact: { select: { firstName: true, lastName: true, phoneE164: true, email: true } } },
  });
  if (!b) throw new NotFound("Booking not found");
  return b;
}

/** Money on one booking: due, paid, balance, every payment attempt, receipt and refund (Owner, Manager). */
export const bookingMoney = defineOp({ perm: "payment.read" }, async ({ db }, code: string) => {
  const b = await bookingByCode(db, code);
  const account = await stayAccount(db, b.id);
  const intents = await db.paymentIntent.findMany({
    where: { bookingId: b.id },
    select: { id: true, kind: true, status: true, amountPaise: true, providerOrderId: true, providerPaymentId: true, shortUrl: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  const receipts = await db.receipt.findMany({
    where: { receiptAllocations: { some: { bookingId: b.id } } },
    select: { id: true, receiptNumber: true, method: true, status: true, amountPaise: true, receivedAt: true, providerTxnId: true },
    orderBy: { receivedAt: "asc" },
  });
  const refunds = await db.refund.findMany({
    where: { bookingId: b.id },
    select: { id: true, status: true, amountPaise: true, reason: true, providerRefundId: true, createdAt: true, succeededAt: true },
    orderBy: { createdAt: "desc" },
  });
  const refundable = (await refundableReceipts(db, b.id)).reduce((s, r) => s + r.refundablePaise, 0);
  const cancel = ["CONFIRMED", "PRE_ARRIVAL"].includes(b.status) ? await cancellationQuote(db, b.id, new Date()) : null;
  return { booking: b, account, intents, receipts, refunds, refundablePaise: refundable, cancel, gatewayReady: !!gatewayFromEnv() };
});

export const RefundInput = z.object({
  amountPaise: z.coerce.number().int().positive(),
  reason: z.string().trim().min(3).max(300),
});

/** Refund to the guest's original online payment, through Razorpay (Owner, Manager). */
export const refundBooking = defineOp({ perm: "payment.verify" }, async ({ db, actor }, code: string, raw: z.input<typeof RefundInput>) => {
  if (actor.kind !== "staff") throw new InvalidRequest("Staff only");
  const v = RefundInput.parse(raw);
  const b = await bookingByCode(db, code);
  const res = await submitRefund(db, requireGateway(), { bookingId: b.id, amountPaise: v.amountPaise, reason: v.reason, calculation: { kind: "manual", by: actor.membershipId }, approvedByMembershipId: actor.membershipId });
  await audit(db, actor, { action: "payment.refund", entityType: "Booking", entityId: b.id, propertyId: b.propertyId, after: { amountPaise: v.amountPaise, refunds: res.refundIds }, reason: v.reason });
  return res;
});

/** Sends the guest a Razorpay payment link for the balance now (instead of waiting for the schedule). */
export const sendBalanceLink = defineOp({ perm: "payment.verify" }, async ({ db, actor }, code: string) => {
  if (actor.kind !== "staff") throw new InvalidRequest("Staff only");
  const b = await bookingByCode(db, code);
  const acct = await stayAccount(db, b.id);
  if (acct.balancePaise <= 0) throw new InvalidRequest("Nothing is due on this booking");
  const gateway = requireGateway();
  const account = await db.paymentProviderAccount.findFirst({ where: { provider: gateway.provider, merchantId: gateway.keyId }, select: { id: true } });
  if (!account) throw new InvalidRequest("Take one online payment first so the Razorpay account is registered");
  const g = await gateway.createPaymentLink({
    amountPaise: acct.balancePaise, referenceId: `${b.code}-BAL-${acct.balancePaise}-${Date.now().toString(36)}`, description: `Balance for your FarmFete stay ${b.code}`,
    customer: { name: [b.contact.firstName, b.contact.lastName].filter(Boolean).join(" "), contact: b.contact.phoneE164, email: b.contact.email },
    callbackUrl: `${siteUrl()}/guest/b/${b.code}`, notes: { booking: b.code, kind: "balance" },
  });
  await db.paymentIntent.create({
    data: {
      organizationId: actor.organizationId, propertyId: b.propertyId, bookingId: b.id, providerAccountId: account.id, amountPaise: acct.balancePaise,
      purpose: "STAY", kind: "BALANCE", providerOrderId: g.id, paymentLinkId: g.id, shortUrl: g.short_url, status: "CREATED",
    },
  });
  await audit(db, actor, { action: "payment.link_sent", entityType: "Booking", entityId: b.id, propertyId: b.propertyId, after: { amountPaise: acct.balancePaise, link: g.id } });
  return { shortUrl: g.short_url, amountPaise: acct.balancePaise };
});

export const StaffCancelInput = z.object({
  refundPaise: z.coerce.number().int().min(0),
  reason: z.string().trim().min(3).max(300),
});

/** Cancels a booking for the guest; the refund defaults to the policy amount and can be changed with a reason. */
export const cancelBookingStaff = defineOp({ perm: ["booking.manage", "payment.verify"], all: true }, async ({ db, actor }, code: string, raw: z.input<typeof StaffCancelInput>) => {
  if (actor.kind !== "staff") throw new InvalidRequest("Staff only");
  const v = StaffCancelInput.parse(raw);
  const b = await bookingByCode(db, code);
  const q = await cancellationQuote(db, b.id, new Date());
  if (v.refundPaise > q.paidPaise) throw new InvalidRequest("The refund can't be more than the guest paid");
  const res = await cancelBooking(db, {
    bookingId: b.id, refundPaise: v.refundPaise, reason: v.reason, now: new Date(), actorMembershipId: actor.membershipId,
    refund: { mode: "send", gateway: v.refundPaise > 0 ? requireGateway() : null }, trigger: "admin.cancel",
    calculation: { policy: q.policy, policyRefundPaise: q.refundPaise, givenPaise: v.refundPaise, daysBefore: q.daysBefore, refundPercent: q.refundPercent },
  });
  await audit(db, actor, { action: "booking.cancel", entityType: "Booking", entityId: b.id, propertyId: b.propertyId, after: { refundPaise: v.refundPaise, policyRefundPaise: q.refundPaise }, reason: v.reason });
  return res;
});

/** Sends a refund that is waiting for approval (e.g. from a guest's self-cancellation) to Razorpay. */
export const sendQueuedRefund = defineOp({ perm: "payment.verify" }, async ({ db, actor }, refundId: string) => {
  if (actor.kind !== "staff") throw new InvalidRequest("Staff only");
  const r = await db.refund.findUnique({ where: { id: refundId }, select: { id: true, bookingId: true, propertyId: true, amountPaise: true } });
  if (!r) throw new NotFound("Refund not found");
  const res = await sendRefund(db, requireGateway(), r.id, actor.membershipId);
  await audit(db, actor, { action: "payment.refund_sent", entityType: "Refund", entityId: r.id, propertyId: r.propertyId, after: { amountPaise: r.amountPaise, ...res } });
  return res;
});
