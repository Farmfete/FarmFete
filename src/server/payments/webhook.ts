// access: public-system — Razorpay → us. Trust comes from the HMAC signature over the raw
// body (checked before anything is parsed or stored); each event is processed exactly once,
// keyed by x-razorpay-event-id, in the same transaction as the work it causes.
import "server-only";
import { createHash } from "node:crypto";
import { systemPrisma } from "@/lib/db/client";
import { verifyWebhookSignature } from "@/lib/payments/signature";
import { expireCheckoutHold } from "@/server/availability/engine";
import type { Db } from "@/lib/db/scoped";
import { webhookSecret } from "./gateway";
import { bookRefund } from "./refunds";
import { recordGatewayReceipt, settleBooking } from "./settle";
import { emit, staffAlert } from "@/server/notify/bus";

type Entity = Record<string, unknown> & { id: string };
type RazorpayEvent = {
  event: string;
  created_at?: number;
  payload: {
    payment?: { entity: Entity & { order_id?: string | null; amount: number; status: string; created_at?: number } };
    order?: { entity: Entity & { amount_paid?: number } };
    refund?: { entity: Entity & { payment_id: string; amount: number; status: string; notes?: Record<string, string> } };
    payment_link?: { entity: Entity & { status: string; order_id?: string | null } };
  };
};

export type WebhookOutcome = { status: number; body: { ok: boolean; result?: string; error?: string } };

export async function processRazorpayWebhook(
  rawBody: string,
  headers: { signature: string | null; eventId: string | null },
  opts: { now?: Date; secret?: string } = {},
): Promise<WebhookOutcome> {
  const secret = opts.secret ?? webhookSecret();
  if (!secret) return { status: 503, body: { ok: false, error: "webhook secret not configured" } };
  // Unsigned or wrongly signed requests are rejected and NOT stored: storing them under a
  // claimed event id would let a forger block the real event.
  if (!verifyWebhookSignature(rawBody, headers.signature, secret)) return { status: 401, body: { ok: false, error: "bad signature" } };
  let evt: RazorpayEvent;
  try {
    evt = JSON.parse(rawBody) as RazorpayEvent;
  } catch {
    return { status: 400, body: { ok: false, error: "malformed body" } };
  }
  const eventId = headers.eventId || `sha256:${createHash("sha256").update(rawBody).digest("hex")}`;
  const now = opts.now ?? new Date();
  const db = systemPrisma();
  try {
    const result = await db.$transaction(async (tx) => {
      const ins = await tx.webhookEvent.createMany({
        data: [{ provider: "razorpay", eventId, eventType: evt.event, payload: JSON.parse(rawBody), signatureOk: true, attempts: 1 }],
        skipDuplicates: true,
      });
      if (ins.count === 0) {
        const prior = await tx.webhookEvent.findUniqueOrThrow({ where: { provider_eventId: { provider: "razorpay", eventId } }, select: { processedAt: true } });
        if (prior.processedAt) return "duplicate";
        await tx.webhookEvent.update({ where: { provider_eventId: { provider: "razorpay", eventId } }, data: { attempts: { increment: 1 } } });
      }
      const r = await handle(tx, evt, now);
      await tx.webhookEvent.update({ where: { provider_eventId: { provider: "razorpay", eventId } }, data: { processedAt: now, error: null } });
      return r;
    }, { timeout: 30_000 });
    return { status: 200, body: { ok: true, result } };
  } catch (err) {
    // Record the failure outside the rolled-back transaction; Razorpay retries non-2xx.
    const msg = err instanceof Error ? err.message.slice(0, 500) : String(err);
    await db.webhookEvent.upsert({
      where: { provider_eventId: { provider: "razorpay", eventId } },
      create: { provider: "razorpay", eventId, eventType: evt.event, payload: JSON.parse(rawBody), signatureOk: true, attempts: 1, error: msg },
      update: { error: msg },
    });
    console.error(`[razorpay webhook] ${evt.event} ${eventId} failed:`, err);
    return { status: 500, body: { ok: false, error: "processing failed; will retry" } };
  }
}

async function handle(db: Db, evt: RazorpayEvent, now: Date): Promise<string> {
  switch (evt.event) {
    case "payment.captured":
    case "order.paid": {
      const pay = evt.payload.payment?.entity;
      if (!pay?.order_id || pay.status !== "captured") return "ignored: not captured";
      const intent = await db.paymentIntent.findFirst({ where: { providerOrderId: pay.order_id }, select: { id: true, bookingId: true } });
      // Payment-link payments are matched by payment_link.paid (their order is made by Razorpay).
      if (!intent) return "ignored: unknown order";
      return captured(db, intent, pay, now);
    }
    case "payment_link.paid": {
      const link = evt.payload.payment_link?.entity;
      const pay = evt.payload.payment?.entity;
      if (!link || !pay || pay.status !== "captured") return "ignored: not captured";
      const intent = await db.paymentIntent.findFirst({ where: { paymentLinkId: link.id }, select: { id: true, bookingId: true } });
      if (!intent) return "ignored: unknown link";
      return captured(db, intent, pay, now);
    }
    case "payment.failed": {
      const pay = evt.payload.payment?.entity;
      if (!pay?.order_id) return "ignored";
      const intent = await db.paymentIntent.findFirst({ where: { providerOrderId: pay.order_id }, select: { id: true, bookingId: true, status: true, kind: true } });
      if (!intent || intent.status === "SUCCEEDED") return "ignored";
      await db.paymentIntent.update({ where: { id: intent.id }, data: { status: "FAILED", lastCheckedAt: now }, select: { id: true } });
      // Give the dates back at once. If the guest retries and pays on the same order, the
      // capture still confirms the booking as long as the dates are free (late-payment path).
      if (intent.kind === "CHECKOUT") await expireCheckoutHold(db, { bookingId: intent.bookingId, reason: "payment_failed", now });
      return "payment failed";
    }
    case "payment_link.expired":
    case "payment_link.cancelled": {
      const link = evt.payload.payment_link?.entity;
      if (!link) return "ignored";
      await db.paymentIntent.updateMany({ where: { paymentLinkId: link.id, status: { in: ["CREATED", "PENDING"] } }, data: { status: evt.event.endsWith("expired") ? "EXPIRED" : "CANCELLED" } });
      return "link closed";
    }
    case "refund.processed":
    case "refund.failed": {
      const rf = evt.payload.refund?.entity;
      if (!rf) return "ignored";
      const refund = await db.refund.findFirst({
        where: { OR: [{ providerRefundId: rf.id }, ...(rf.notes?.refund_id && /^[0-9a-f-]{36}$/.test(rf.notes.refund_id) ? [{ id: rf.notes.refund_id }] : [])] },
        select: { id: true, bookingId: true, status: true, organizationId: true, propertyId: true },
      });
      if (!refund) return "ignored: unknown refund";
      if (evt.event === "refund.processed") {
        await db.refund.update({ where: { id: refund.id }, data: { providerRefundId: rf.id }, select: { id: true } });
        const booked = await bookRefund(db, refund.id, now);
        await settleBooking(db, refund.bookingId, { now, trigger: "payments.refund_processed" });
        if (booked) {
          await emit(db, { type: "refund.processed", organizationId: refund.organizationId, propertyId: refund.propertyId, bookingId: refund.bookingId, data: { amountPaise: rf.amount }, dedupeKey: `refund.processed:${refund.id}` });
        }
        return "refund booked";
      }
      if (refund.status !== "SUCCEEDED") {
        await db.refund.update({ where: { id: refund.id }, data: { status: "FAILED" }, select: { id: true } });
        await staffAlert(db, { organizationId: refund.organizationId, propertyId: refund.propertyId, bookingId: refund.bookingId }, {
          kind: "refund.failed", title: "Refund failed", hasMoney: true, roles: ["MANAGER"], detail: "Razorpay couldn't complete a refund. Open the booking's Payments panel to resend it, or refund by bank transfer.",
        }, `refund.failed:${refund.id}`);
      }
      return "refund failed";
    }
    default:
      return `ignored: ${evt.event}`;
  }
}

async function captured(db: Db, intent: { id: string; bookingId: string }, pay: { id: string; amount: number; created_at?: number }, now: Date) {
  const r = await recordGatewayReceipt(db, { intentId: intent.id, paymentId: pay.id, amountPaise: pay.amount, at: pay.created_at ? new Date(pay.created_at * 1000) : now });
  if (r.duplicate) return "duplicate payment";
  const s = await settleBooking(db, intent.bookingId, { now, trigger: "payments.webhook" });
  const b = await db.booking.findUniqueOrThrow({ where: { id: intent.bookingId }, select: { status: true, organizationId: true, propertyId: true, code: true } });
  if (b.status === "CANCELLED" || b.status === "CLOSED") {
    // Money for a booking that no longer exists (e.g. paid after cancelling): a person decides.
    await staffAlert(db, { organizationId: b.organizationId, propertyId: b.propertyId, bookingId: intent.bookingId }, {
      kind: "payment.on_cancelled_booking", title: "Payment on a cancelled booking", hasMoney: true, roles: ["MANAGER"],
      detail: `${b.code} received ${Math.round(pay.amount / 100).toLocaleString("en-IN")} rupees after it was cancelled (${pay.id}). Decide: rebook or refund.`,
    }, `payment.on_cancelled:${pay.id}`);
  }
  return s.confirmed ? "booking confirmed" : s.conflict ? "payment conflict" : "payment recorded";
}
