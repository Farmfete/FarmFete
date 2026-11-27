import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { NotFound } from "@/lib/access/errors";
import { audit } from "@/lib/audit";
import { InvalidRequest } from "@/server/availability/engine";
import { gatewayFromEnv } from "@/server/payments/gateway";
import { emit } from "@/server/notify/bus";
import { applyChange, cancelBooking, cancellationQuote, ChangeWanted, priceChange } from "./changes-core";

/** Guest change requests waiting for a decision (and the last few decided). */
export const changeRequests = defineOp({ perm: "booking.read" }, async ({ db }, status: "PENDING" | "ALL" = "PENDING") =>
  db.bookingChangeRequest.findMany({
    where: status === "PENDING" ? { status: "PENDING" } : {},
    select: {
      id: true, kind: true, status: true, requested: true, note: true, differencePaise: true, createdAt: true, decidedAt: true, decisionNote: true,
      booking: { select: { code: true, status: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true, contact: { select: { firstName: true, lastName: true } } } },
    },
    orderBy: { createdAt: status === "PENDING" ? "asc" : "desc" },
    take: 50,
  }),
);

/** The engine's price for a pending request, recomputed now (prices and availability may have moved). */
export const previewChange = defineOp({ perm: "booking.manage" }, async ({ db }, id: string) => {
  const cr = await db.bookingChangeRequest.findUnique({ where: { id }, select: { id: true, kind: true, status: true, requested: true, bookingId: true } });
  if (!cr) throw new NotFound("Request not found");
  if (cr.kind === "CANCEL") return { kind: "CANCEL" as const, cancel: await cancellationQuote(db, cr.bookingId, new Date()) };
  const wanted = ChangeWanted.parse(cr.requested);
  const { priced, cur, account, differencePaise } = await priceChange(db, cr.bookingId, wanted, new Date());
  return {
    kind: cr.kind, current: cur.stay, wanted, beforePaise: account.duePaise, afterPaise: priced.quote.totalPaise, differencePaise,
    paidPaise: account.netPaidPaise, bookable: priced.quote.bookable, restrictions: priced.quote.restrictions.map((r) => r.message),
    lines: priced.quote.lines.map((l) => ({ description: l.description, amountPaise: l.amountPaise })),
  };
});

export const DecideChange = z.object({
  approve: z.boolean(),
  note: z.string().trim().max(500).optional(),
  /** CANCEL only: refund to give (defaults to the policy amount). */
  refundPaise: z.coerce.number().int().min(0).optional(),
});

/** Approve or reject a guest's change. Approval re-prices and applies it; the guest is told either way. */
export const decideChange = defineOp({ perm: ["booking.manage", "payment.verify"], all: true }, async ({ db, actor }, id: string, raw: z.input<typeof DecideChange>) => {
  if (actor.kind !== "staff") throw new InvalidRequest("Staff only");
  const v = DecideChange.parse(raw);
  const cr = await db.bookingChangeRequest.findUnique({
    where: { id },
    select: { id: true, kind: true, status: true, requested: true, bookingId: true, booking: { select: { code: true, contactId: true, organizationId: true, propertyId: true } } },
  });
  if (!cr) throw new NotFound("Request not found");
  if (cr.status !== "PENDING") throw new InvalidRequest("This request was already decided");
  const now = new Date();
  let result: Record<string, unknown> = {};
  if (v.approve) {
    if (cr.kind === "CANCEL") {
      const q = await cancellationQuote(db, cr.bookingId, now);
      const refund = v.refundPaise ?? q.refundPaise;
      if (refund > q.paidPaise) throw new InvalidRequest("The refund can't be more than the guest paid");
      if (refund !== q.refundPaise && !v.note) throw new InvalidRequest("Give a reason when the refund differs from the policy");
      result = await cancelBooking(db, {
        bookingId: cr.bookingId, refundPaise: refund, reason: v.note || "Guest asked to cancel", now, actorMembershipId: actor.membershipId,
        refund: { mode: "send", gateway: refund > 0 ? gatewayFromEnv() : null }, trigger: "change_request.cancel",
        calculation: { policy: q.policy, policyRefundPaise: q.refundPaise, givenPaise: refund, daysBefore: q.daysBefore, refundPercent: q.refundPercent },
      });
    } else {
      result = await applyChange(db, { bookingId: cr.bookingId, wanted: ChangeWanted.parse(cr.requested), now, decidedByMembershipId: actor.membershipId, gateway: gatewayFromEnv(), reason: v.note || `guest request ${cr.kind.toLowerCase()}`, source: "change_approved", note: v.note ?? null });
    }
  }
  await db.bookingChangeRequest.update({
    where: { id },
    data: {
      status: v.approve ? "APPROVED" : "REJECTED", decidedByMembershipId: actor.membershipId, decidedAt: now, decisionNote: v.note ?? null,
      newQuoteId: typeof result.quoteId === "string" ? result.quoteId : null,
      differencePaise: typeof result.after === "number" && typeof result.before === "number" ? result.after - result.before : null,
    },
    select: { id: true },
  });
  if (!v.approve) {
    await emit(db, {
      type: "change.declined", organizationId: cr.booking.organizationId, propertyId: cr.booking.propertyId, bookingId: cr.bookingId, contactId: cr.booking.contactId,
      data: { note: v.note ?? null, kind: cr.kind }, dedupeKey: `change.declined:${id}`,
    });
  }
  await audit(db, actor, { action: v.approve ? "booking.change_approved" : "booking.change_rejected", entityType: "BookingChangeRequest", entityId: id, propertyId: cr.booking.propertyId, after: result, reason: v.note });
  return { approved: v.approve, ...result };
});
