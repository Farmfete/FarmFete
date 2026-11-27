import "server-only";
import { z } from "zod";
import type { Db } from "@/lib/db/scoped";
import { assertDate, todayLocal, zonedToInstant } from "@/lib/format/dates";
import { cancellationRefund, type CancellationTier } from "@/lib/payments/plan";
import { claimUnits, InvalidRequest, loadProperty, releaseBookingClaims, Unavailable } from "@/server/availability/engine";
import { priceStay, saveQuote } from "@/server/pricing/quote";
import { currentPolicy, replanMeals, settleBooking, stayAccount } from "@/server/payments/settle";
import { planRefunds, submitRefund } from "@/server/payments/refunds";
import type { PaymentGateway } from "@/server/payments/gateway";
import { emit, staffAlert } from "@/server/notify/bus";
import { bookingSnapshot } from "@/server/notify/vars";
import { syncBookingTasks } from "@/server/tasks/booking-tasks";

/**
 * Booking changes and cancellations (library: callers own the transaction and the access
 * decision — a manager approving, or the system acting for the guest under an approved
 * policy). Every change is re-priced by the pricing engine; the difference is collected
 * through the balance flow or refunded to the original payment.
 */

const date = z.string().refine((d) => { try { assertDate(d); return true; } catch { return false; } }, "Invalid date");
export const ChangeWanted = z.object({
  checkIn: date,
  checkOut: date,
  adults: z.coerce.number().int().min(1).max(60),
  childAges: z.array(z.coerce.number().int().min(0).max(17)).max(20).default([]),
  pets: z.coerce.number().int().min(0).max(10).default(0),
  addOns: z.array(z.object({ addOnId: z.string().uuid(), quantity: z.coerce.number().int().min(1).max(20) })).max(20).default([]),
  /** Staff only: move to another home, change the meal plan. */
  unitId: z.string().uuid().optional(),
  mealPlan: z.string().trim().max(10).optional(),
}).refine((v) => v.checkOut > v.checkIn, { path: ["checkOut"], message: "Check-out must be after check-in" });
export type ChangeWanted = z.infer<typeof ChangeWanted>;

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** What the booking currently is, in the same shape as a change request. */
export async function currentStay(db: Db, bookingId: string) {
  const b = await db.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: {
      id: true, code: true, status: true, propertyId: true, organizationId: true, contactId: true, quoteId: true,
      checkInDate: true, checkOutDate: true, adults: true, childAges: true,
      bookingUnits: { select: { id: true, unitId: true, mealPlan: { select: { code: true } } } },
      quote: { select: { inputs: true, channel: true } },
    },
  });
  const input = ((b.quote?.inputs ?? {}) as { input?: { pets?: number; addOns?: { addOnId: string; quantity: number }[]; promoCode?: string | null } }).input ?? {};
  return {
    booking: b,
    stay: {
      checkIn: iso(b.checkInDate), checkOut: iso(b.checkOutDate), adults: b.adults, childAges: b.childAges,
      pets: input.pets ?? 0, addOns: input.addOns ?? [],
    } satisfies ChangeWanted,
    mealPlanCode: b.bookingUnits[0]?.mealPlan?.code ?? null,
    promoCode: input.promoCode ?? null,
    channel: (b.quote?.channel ?? "DIRECT") as "DIRECT" | "OTA" | "CORPORATE",
    manualAdjustment: ((b.quote?.inputs ?? {}) as { input?: { manualAdjustment?: { amountPaise: number; reason: string } | null } }).input?.manualAdjustment ?? null,
  };
}

/** Re-prices a requested change with the engine (the booking's own nights don't count against it). */
export type PriceOpts = { actor?: "owner" | "manager"; manualAdjustment?: { amountPaise: number; reason: string } | null };

export async function priceChange(db: Db, bookingId: string, wanted: ChangeWanted, now: Date, opts: PriceOpts = {}) {
  const cur = await currentStay(db, bookingId);
  const unitId = wanted.unitId ?? cur.booking.bookingUnits[0]?.unitId;
  if (!unitId) throw new InvalidRequest("This booking has no home to change");
  const priced = await priceStay(db, {
    contactId: cur.booking.contactId,
    propertyId: cur.booking.propertyId, unitId, channel: cur.channel, checkIn: wanted.checkIn, checkOut: wanted.checkOut,
    adults: wanted.adults, childAges: wanted.childAges, pets: wanted.pets, addOns: wanted.addOns,
    mealPlanCode: wanted.mealPlan ?? cur.mealPlanCode, promoCode: cur.promoCode, actor: opts.actor ?? "manager", excludeBookingId: bookingId, now,
    // a discount given earlier carries over unless staff change it here
    manualAdjustment: opts.manualAdjustment === undefined ? cur.manualAdjustment : opts.manualAdjustment,
    overrideReason: opts.manualAdjustment?.reason ?? cur.manualAdjustment?.reason ?? null,
  });
  const acct = await stayAccount(db, bookingId);
  return { priced, cur, account: acct, differencePaise: priced.quote.totalPaise - acct.duePaise };
}

/**
 * Applies an approved change: new frozen quote, inventory moved to the new dates (refused if
 * they aren't free), the folio re-billed, meals re-planned. A higher price shows up as the
 * balance due; a lower one is refunded to the original payment (if a gateway is given).
 */
export async function applyChange(
  db: Db,
  args: { bookingId: string; wanted: ChangeWanted; now: Date; decidedByMembershipId: string | null; gateway: PaymentGateway | null; reason: string; source?: "change_approved" | "staff"; note?: string | null } & PriceOpts,
) {
  const { priced, cur, account } = await priceChange(db, args.bookingId, args.wanted, args.now, { actor: args.actor, manualAdjustment: args.manualAdjustment });
  if (!priced.quote.bookable && !priced.quote.overridden) {
    throw new InvalidRequest(priced.quote.restrictions.map((r) => r.message).join("; ") || "Those dates can't be booked");
  }
  const b = cur.booking;
  if (!["CONFIRMED", "PRE_ARRIVAL"].includes(b.status)) throw new InvalidRequest("Only upcoming confirmed bookings can be changed");
  const before = await bookingSnapshot(db, b.id);
  const p = await loadProperty(db, b.propertyId);
  const { quoteId } = await saveQuote(db, priced, { accept: true, now: args.now, contactId: b.contactId, createdByMembershipId: args.decidedByMembershipId });

  // Inventory: move the claim. Savepoint so "not free" can be reported without poisoning the transaction.
  const newUnitId = args.wanted.unitId ?? b.bookingUnits[0]?.unitId;
  const unitMoved = !!newUnitId && newUnitId !== b.bookingUnits[0]?.unitId;
  const datesMoved = cur.stay.checkIn !== args.wanted.checkIn || cur.stay.checkOut !== args.wanted.checkOut;
  if (unitMoved) {
    const u = await db.unit.findFirst({ where: { id: newUnitId, propertyId: b.propertyId, isActive: true }, select: { maxOccupancy: true, name: true } });
    if (!u) throw new InvalidRequest("That home isn't available");
    if (priced.quote.guests.occupancy > u.maxOccupancy) throw new InvalidRequest(`${u.name} sleeps up to ${u.maxOccupancy}`);
    await db.bookingUnit.update({ where: { id: b.bookingUnits[0].id }, data: { unitId: newUnitId }, select: { id: true } });
  }
  if (datesMoved || unitMoved) {
    await db.$executeRawUnsafe("SAVEPOINT ff_change");
    try {
      await releaseBookingClaims(db, { bookingId: b.id, reason: "date_change", now: args.now });
      for (const bu of b.bookingUnits) {
        await claimUnits(db, { propertyId: b.propertyId, unitId: unitMoved ? newUnitId! : bu.unitId, kind: "BOOKING", bookingUnitId: bu.id, now: args.now, window: { checkIn: args.wanted.checkIn, checkOut: args.wanted.checkOut } });
      }
      await db.$executeRawUnsafe("RELEASE SAVEPOINT ff_change");
    } catch (err) {
      await db.$executeRawUnsafe("ROLLBACK TO SAVEPOINT ff_change");
      if (err instanceof Unavailable) throw new InvalidRequest("Those dates are no longer free");
      throw err;
    }
  }
  await db.booking.update({
    where: { id: b.id },
    data: {
      quoteId, adults: args.wanted.adults, childAges: args.wanted.childAges,
      checkInDate: new Date(`${args.wanted.checkIn}T00:00:00Z`), checkOutDate: new Date(`${args.wanted.checkOut}T00:00:00Z`),
      startAt: zonedToInstant(args.wanted.checkIn, p.checkInTime, p.timezone), endAt: zonedToInstant(args.wanted.checkOut, p.checkOutTime, p.timezone),
      version: { increment: 1 },
    },
    select: { id: true },
  });
  await db.bookingUnit.updateMany({ where: { bookingId: b.id }, data: { adults: args.wanted.adults, childAges: args.wanted.childAges, mealPlanId: priced.mealPlanId, ratePlanId: priced.ratePlanId } });

  // Folio: void the old stay lines, bill the new quote.
  const folioId = account.folioId;
  if (folioId) {
    await db.folioLine.updateMany({ where: { folioId, voidedAt: null }, data: { voidedAt: args.now, voidReason: `Changed: ${args.reason}`.slice(0, 200), approvedByMembershipId: args.decidedByMembershipId } });
    const lines = await db.quoteLine.findMany({ where: { quoteId }, orderBy: { sortOrder: "asc" } });
    const KIND: Record<string, string> = { ACCOMMODATION: "ACCOMMODATION", EXTRA_ADULT: "EXTRA_GUEST", CHILD: "EXTRA_GUEST", PET: "EXTRA_GUEST", MEAL: "MEAL", ADDON: "ADDON", EVENT_FEE: "EVENT", DISCOUNT: "DISCOUNT" };
    await db.folioLine.createMany({
      data: lines.map((l) => ({
        organizationId: b.organizationId, propertyId: b.propertyId, folioId, kind: (KIND[l.kind] ?? "ADJUSTMENT") as never,
        serviceDate: l.serviceDate ?? new Date(`${args.wanted.checkIn}T00:00:00Z`), description: l.description, quantity: l.quantity,
        unitPricePaise: l.unitPricePaise, amountPaise: l.amountPaise, taxCategory: l.taxCategory, taxRateBp: l.taxRateBp, taxPaise: l.taxPaise,
        sourceType: "quote_line", sourceId: l.id, approvedByMembershipId: args.decidedByMembershipId,
      })),
    });
  }
  await replanMeals(db, b.id, todayLocal(p.timezone, args.now));
  await settleBooking(db, b.id, { now: args.now, trigger: "booking.change" });
  const after = await stayAccount(db, b.id);
  let refundedPaise = 0;
  const over = after.netPaidPaise - after.duePaise;
  if (over > 0 && args.gateway) {
    await submitRefund(db, args.gateway, { bookingId: b.id, amountPaise: over, reason: `Price went down after a change (${args.reason})`, calculation: { kind: "change", before: account.duePaise, after: after.duePaise }, approvedByMembershipId: args.decidedByMembershipId, now: args.now });
    refundedPaise = over;
  }
  await syncBookingTasks(db, b.id);
  await emit(db, {
    type: "booking.changed", organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id, contactId: b.contactId,
    data: { before, after: await bookingSnapshot(db, b.id), source: args.source ?? "change_approved", note: args.note ?? null, refundPaise: refundedPaise },
    dedupeKey: `booking.changed:${b.id}:${quoteId}`,
  });
  return { quoteId, before: account.duePaise, after: after.duePaise, balancePaise: Math.max(0, after.duePaise - after.netPaidPaise), refundedPaise };
}

/** What cancelling today would refund under the current cancellation policy. */
export async function cancellationQuote(db: Db, bookingId: string, now: Date) {
  const b = await db.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { propertyId: true, checkInDate: true, status: true } });
  const p = await loadProperty(db, b.propertyId);
  const policy = await currentPolicy(db, b.propertyId, "CANCELLATION");
  const tiers = ((policy?.rules ?? {}) as { tiers?: CancellationTier[] }).tiers ?? [];
  const acct = await stayAccount(db, bookingId);
  const calc = cancellationRefund({ tiers, totalPaise: acct.duePaise, paidPaise: acct.netPaidPaise, today: todayLocal(p.timezone, now), checkIn: iso(b.checkInDate) });
  return {
    ...calc, paidPaise: acct.netPaidPaise, totalPaise: acct.duePaise,
    policy: policy ? { id: policy.id, version: policy.version, status: policy.status, title: policy.title } : null,
    /** Only an approved policy lets a guest cancel on their own; otherwise a manager decides (DEC-04). */
    selfService: policy?.status === "APPROVED",
  };
}

/** Cancels a confirmed booking: frees the dates, cancels planned meals, refunds what's due. */
export async function cancelBooking(
  db: Db,
  args: {
    bookingId: string; refundPaise: number; calculation: Record<string, unknown>; reason: string; now: Date; actorMembershipId: string | null; trigger: string;
    /** "send": submit to Razorpay now (a manager decided). "queue": a manager sends it from admin. */
    refund: { mode: "send"; gateway: PaymentGateway | null } | { mode: "queue" };
  },
) {
  const b = await db.booking.findUniqueOrThrow({ where: { id: args.bookingId }, select: { id: true, code: true, status: true, organizationId: true, propertyId: true, contactId: true } });
  if (!["CONFIRMED", "PRE_ARRIVAL"].includes(b.status)) throw new InvalidRequest("Only upcoming confirmed bookings can be cancelled");
  const before = await bookingSnapshot(db, b.id);
  await releaseBookingClaims(db, { bookingId: b.id, reason: "cancelled", now: args.now });
  await db.booking.update({ where: { id: b.id }, data: { status: "CANCELLED", cancelledAt: args.now, cancelReason: args.reason.slice(0, 500), balanceDuePaise: 0 }, select: { id: true } });
  await db.bookingStatusHistory.createMany({
    data: [{ organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id, fromStatus: b.status, toStatus: "CANCELLED", trigger: args.trigger, reason: args.reason.slice(0, 500), actorMembershipId: args.actorMembershipId }],
  });
  await db.mealService.updateMany({ where: { bookingId: b.id, status: "PLANNED" }, data: { status: "CANCELLED" } });
  await syncBookingTasks(db, b.id);
  if (args.refundPaise > 0) {
    const r = { bookingId: b.id, amountPaise: args.refundPaise, reason: `Cancellation: ${args.reason}`, calculation: args.calculation, approvedByMembershipId: args.actorMembershipId, now: args.now };
    if (args.refund.mode === "queue") await planRefunds(db, { ...r, status: "APPROVAL_REQUIRED" });
    else if (!args.refund.gateway) throw new InvalidRequest("Online payments aren't set up, so the refund can't be sent automatically");
    else await submitRefund(db, args.refund.gateway, r);
    if (args.refund.mode === "queue") {
      await staffAlert(db, { organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id }, {
        kind: "refund.awaiting_approval", title: "Refund to send", hasMoney: true, roles: ["MANAGER"],
        detail: `The guest cancelled ${b.code}. Send their refund of ${Math.round(args.refundPaise / 100).toLocaleString("en-IN")} rupees from the booking's Payments panel.`,
      }, `refund.queue:${b.id}`);
    }
  }
  await settleBooking(db, b.id, { now: args.now, trigger: args.trigger }); // retained amount on the bill, and in the books
  await emit(db, {
    type: "booking.cancelled", organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id, contactId: b.contactId,
    data: { before, refundPaise: args.refundPaise, refundQueued: args.refund.mode === "queue", reason: args.reason }, dedupeKey: `booking.cancelled:${b.id}`,
  });
  return { refundPaise: args.refundPaise };
}
