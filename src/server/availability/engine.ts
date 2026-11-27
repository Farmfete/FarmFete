/**
 * THE availability engine. Every read or write of inventory goes through this module:
 * staff and admin calendars, manual holds, public checkout holds, blocks, iCal import/export,
 * the hold sweeper and the seed. A test fails the build if any other module writes
 * ResourceClaim (tests/unit/guard-coverage.test.ts).
 *
 * The database is the final arbiter: the `rc_no_overlap` exclusion constraint makes two live
 * claims on one unit impossible, and claims always sit on leaf units, so "whole property
 * blocks every child and vice versa" holds whatever code path writes (PLAN.md §2.4).
 *
 * Functions take a transaction client `db`. Callers decide who `db` runs as: a guarded op
 * (least-privilege role, RLS applies) or the system (sweeper, iCal sync, public checkout).
 */
import type { Db } from "@/lib/db/scoped";
import { claimDates, claimIsLive, stateOfClaim, stronger, type CellState, type ClaimKind } from "@/lib/availability/states";
import { addDays, localDate, nightsBetween, stayTimes, todayLocal, zonedToInstant } from "@/lib/format/dates";
import { nextBookingCode } from "@/lib/format/booking-code.server";
import { toE164 } from "@/lib/format/phone";

// ───────────────────────────── types & errors ─────────────────────────────

export type StayWindow = { checkIn: string; checkOut: string };
export type TimeWindow = { startAt: Date; endAt: Date };
export type Window = StayWindow | TimeWindow;

export type Conflict = {
  unitId: string;
  unitName: string;
  state: Exclude<CellState, "free">;
  kind: ClaimKind;
  bookingCode?: string;
  source?: string; // "maintenance", "owner", "AIRBNB", ...
  startAt: Date;
  endAt: Date;
};

export class Unavailable extends Error {
  readonly code = "UNAVAILABLE";
  constructor(
    message: string,
    readonly conflicts: Conflict[] = [],
  ) {
    super(message);
  }
}

export class InvalidRequest extends Error {
  readonly code = "INVALID";
}

type PropertyCfg = {
  id: string;
  organizationId: string;
  timezone: string;
  checkInTime: string;
  checkOutTime: string;
  turnoverBufferMinutes: number;
  checkoutHoldMinutes: number;
  manualHoldMaxHours: number;
};

const PROPERTY_SELECT = {
  id: true, organizationId: true, timezone: true, checkInTime: true, checkOutTime: true,
  turnoverBufferMinutes: true, checkoutHoldMinutes: true, manualHoldMaxHours: true,
} as const;

export async function loadProperty(db: Db, propertyId: string): Promise<PropertyCfg> {
  const p = await db.property.findUnique({ where: { id: propertyId }, select: PROPERTY_SELECT });
  if (!p) throw new InvalidRequest("Property not found");
  return p;
}

/** Instants a window occupies. Stays use check-in/out times and the turnover buffer. */
export function resolveWindow(p: PropertyCfg, w: Window, withBuffer = true) {
  if ("checkIn" in w) {
    if (nightsBetween(w.checkIn, w.checkOut) < 1) throw new InvalidRequest("Check-out must be after check-in");
    const t = stayTimes(w.checkIn, w.checkOut, {
      checkInTime: p.checkInTime, checkOutTime: p.checkOutTime,
      bufferMinutes: withBuffer ? p.turnoverBufferMinutes : 0, tz: p.timezone,
    });
    return t;
  }
  if (!(w.endAt > w.startAt)) throw new InvalidRequest("End must be after start");
  const blockedUntil = new Date(w.endAt.getTime() + (withBuffer ? p.turnoverBufferMinutes * 60_000 : 0));
  return { startAt: w.startAt, endAt: w.endAt, blockedUntil };
}

// ───────────────────────────── unit tree ─────────────────────────────

/** Leaf units under each given unit (a unit with no children is its own leaf). */
export async function leafUnitIds(db: Db, unitIds: string[]): Promise<Map<string, string[]>> {
  const children = await db.unit.findMany({ where: { parentUnitId: { in: unitIds } }, select: { id: true, parentUnitId: true } });
  const out = new Map<string, string[]>();
  for (const id of unitIds) {
    const kids = children.filter((c) => c.parentUnitId === id).map((c) => c.id);
    out.set(id, kids.length ? kids : [id]);
  }
  return out;
}

// ───────────────────────────── reads ─────────────────────────────

export const CHANNEL_LABEL: Record<string, string> = {
  AIRBNB: "Airbnb", BOOKING_COM: "Booking.com", MAKEMYTRIP: "MakeMyTrip", AGODA: "Agoda", FAMILYFARMS: "FamilyFarms", OTHER: "Other channel",
};

const CLAIM_SELECT = {
  id: true, unitId: true, kind: true, startAt: true, endAt: true, blockedUntil: true, active: true, holdExpiresAt: true,
  unit: { select: { name: true } },
  bookingUnit: {
    select: {
      unitId: true,
      unit: { select: { name: true } },
      booking: {
        select: {
          id: true, code: true, status: true,
          bookingGuests: { where: { isPrimary: true }, select: { fullName: true }, take: 1 },
        },
      },
    },
  },
  block: { select: { id: true, reason: true, kind: true } },
  channelReservation: { select: { id: true, channel: true, guestName: true } },
} as const;

type ClaimRow = {
  id: string; unitId: string; kind: ClaimKind; startAt: Date; endAt: Date; blockedUntil: Date; active: boolean; holdExpiresAt: Date | null;
  unit: { name: string };
  bookingUnit: { unitId: string; unit: { name: string }; booking: { id: string; code: string; status: string; bookingGuests: { fullName: string }[] } } | null;
  block: { id: string; reason: string; kind: string } | null;
  channelReservation: { id: string; channel: string; guestName: string | null } | null;
};

function sourceOf(c: ClaimRow): string | undefined {
  if (c.block) return c.block.kind === "MAINTENANCE" ? "maintenance" : "owner";
  if (c.channelReservation) return c.channelReservation.channel;
  return undefined;
}

function toConflict(c: ClaimRow): Conflict {
  return {
    unitId: c.unitId, unitName: c.unit.name, state: stateOfClaim(c.kind), kind: c.kind,
    bookingCode: c.bookingUnit?.booking.code, source: sourceOf(c), startAt: c.startAt, endAt: c.endAt,
  };
}

/** Live claims on these leaf units that overlap [start, blockedUntil). */
async function liveClaims(db: Db, leafIds: string[], range: { start: Date; end: Date }, now: Date, excludeBookingId?: string) {
  const rows = (await db.resourceClaim.findMany({
    where: {
      unitId: { in: leafIds },
      active: true,
      startAt: { lt: range.end },
      blockedUntil: { gt: range.start },
      OR: [{ holdExpiresAt: null }, { holdExpiresAt: { gt: now } }],
      ...(excludeBookingId ? { NOT: { bookingUnit: { bookingId: excludeBookingId } } } : {}),
    },
    select: CLAIM_SELECT,
    orderBy: { startAt: "asc" },
  })) satisfies ClaimRow[];
  return rows;
}

export type AvailabilityResult = { available: boolean; conflicts: Conflict[] };

/**
 * isAvailable(units, dates): can ALL of these units be claimed for the window?
 * A whole-property unit is available only if every child is; a child is unavailable if the
 * whole property is booked (its claims sit on the child). Expired holds don't count.
 */
export async function isAvailable(
  db: Db,
  args: { propertyId: string; unitIds: string[]; window: Window; now?: Date; excludeBookingId?: string },
): Promise<AvailabilityResult> {
  const p = await loadProperty(db, args.propertyId);
  const t = resolveWindow(p, args.window);
  const leaves = [...new Set([...(await leafUnitIds(db, args.unitIds)).values()].flat())];
  const claims = await liveClaims(db, leaves, { start: t.startAt, end: t.blockedUntil }, args.now ?? new Date(), args.excludeBookingId);
  return { available: claims.length === 0, conflicts: claims.map(toConflict) };
}

export type SearchResult = {
  unitId: string; name: string; kind: string; maxOccupancy: number; baseOccupancy: number; bedrooms: number;
  available: boolean; conflicts: Conflict[]; children: string[];
};

/**
 * searchAvailability(dates, guests, type): units that fit `guests` and are free for the stay.
 * `onlySellable` hides inactive / offline units (public search); staff see everything active.
 */
export async function searchAvailability(
  db: Db,
  args: { propertyId: string; window: Window; guests: number; kind?: string | null; now?: Date; onlySellable?: boolean },
): Promise<SearchResult[]> {
  if (!Number.isInteger(args.guests) || args.guests < 1) throw new InvalidRequest("Guests must be at least 1");
  const p = await loadProperty(db, args.propertyId);
  const t = resolveWindow(p, args.window);
  const now = args.now ?? new Date();
  const units = await db.unit.findMany({
    where: {
      propertyId: args.propertyId,
      isActive: true,
      ...(args.onlySellable ? { sellOnline: true } : {}),
      ...(args.kind ? { kind: args.kind as never } : {}),
      maxOccupancy: { gte: args.guests },
    },
    select: { id: true, name: true, kind: true, maxOccupancy: true, baseOccupancy: true, bedrooms: true, sortOrder: true },
    orderBy: { sortOrder: "asc" },
  });
  if (!units.length) return [];
  const leaves = await leafUnitIds(db, units.map((u) => u.id));
  const allLeaves = [...new Set([...leaves.values()].flat())];
  const claims = await liveClaims(db, allLeaves, { start: t.startAt, end: t.blockedUntil }, now);
  return units.map((u) => {
    const mine = leaves.get(u.id)!;
    const conflicts = claims.filter((c) => mine.includes(c.unitId)).map(toConflict);
    return {
      unitId: u.id, name: u.name, kind: u.kind, maxOccupancy: u.maxOccupancy, baseOccupancy: u.baseOccupancy, bedrooms: u.bedrooms,
      available: conflicts.length === 0, conflicts, children: mine.filter((id) => id !== u.id),
    };
  });
}

// ───────────────────────────── calendar ─────────────────────────────

export type CalendarCell = {
  date: string;
  state: CellState;
  label?: string; // guest name / reason / channel
  bookingCode?: string;
  blockId?: string;
  reservationId?: string;
  source?: string;
  via?: string; // child row booked through the whole property ("Entire Farm")
  arrival?: boolean; // first night of the claim
};

export type CalendarRow = {
  unitId: string; name: string; kind: string; parentUnitId: string | null; isActive: boolean; cells: CalendarCell[];
};

/**
 * Units × dates grid for the staff/admin calendar. Each cell is one night (or one day for
 * a same-day event). Whole-property rows show the union of their children.
 */
export async function calendar(
  db: Db,
  args: { propertyId: string; from: string; days: number; now?: Date },
): Promise<{ from: string; dates: string[]; rows: CalendarRow[]; timezone: string }> {
  if (args.days < 1 || args.days > 62) throw new InvalidRequest("Calendar range must be 1 to 62 days");
  const p = await loadProperty(db, args.propertyId);
  const now = args.now ?? new Date();
  const dates = Array.from({ length: args.days }, (_, i) => addDays(args.from, i));
  const units = await db.unit.findMany({
    where: { propertyId: args.propertyId },
    select: { id: true, name: true, kind: true, parentUnitId: true, isActive: true, sortOrder: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  const leaves = await leafUnitIds(db, units.map((u) => u.id));
  const rangeStart = resolveWindow(p, { checkIn: args.from, checkOut: addDays(args.from, 1) }).startAt;
  const rangeEnd = resolveWindow(p, { checkIn: addDays(args.from, args.days - 1), checkOut: addDays(args.from, args.days) }).endAt;
  const claims = (await db.resourceClaim.findMany({
    where: {
      unitId: { in: [...new Set([...leaves.values()].flat())] },
      active: true,
      startAt: { lt: new Date(rangeEnd.getTime() + 86_400_000) },
      endAt: { gt: new Date(rangeStart.getTime() - 86_400_000) },
    },
    select: CLAIM_SELECT,
  })) satisfies ClaimRow[];
  const live = claims.filter((c) => claimIsLive(c, now));

  const cellsFor = (unitId: string): CalendarCell[] => {
    const mine = live.filter((c) => leaves.get(unitId)!.includes(c.unitId));
    const byDate = new Map<string, CalendarCell>(dates.map((d) => [d, { date: d, state: "free" as CellState }]));
    for (const c of mine) {
      const ds = claimDates(c, p.timezone);
      for (const [i, d] of ds.entries()) {
        const cell = byDate.get(d);
        if (!cell) continue;
        const state = stateOfClaim(c.kind);
        if (stronger(state, cell.state) !== state && cell.state !== "free") continue;
        Object.assign(cell, {
          state,
          bookingCode: c.bookingUnit?.booking.code,
          label: c.bookingUnit?.booking.bookingGuests[0]?.fullName ?? c.block?.reason ?? (c.channelReservation ? (c.channelReservation.guestName ?? CHANNEL_LABEL[c.channelReservation.channel] ?? c.channelReservation.channel) : undefined),
          blockId: c.block?.id,
          reservationId: c.channelReservation?.id,
          source: sourceOf(c),
          // a child booked through the whole property, or a whole-property row showing a child booking
          via: c.bookingUnit && c.bookingUnit.unitId !== unitId ? c.bookingUnit.unit.name : undefined,
          arrival: i === 0,
        });
      }
    }
    return dates.map((d) => byDate.get(d)!);
  };

  // whole-property units first, each followed by its children
  const ordered = [
    ...units.filter((u) => u.kind === "WHOLE_PROPERTY").flatMap((w) => [w, ...units.filter((u) => u.parentUnitId === w.id)]),
    ...units.filter((u) => u.kind !== "WHOLE_PROPERTY" && !u.parentUnitId),
  ];
  return {
    from: args.from,
    dates,
    timezone: p.timezone,
    rows: ordered.map((u) => ({ unitId: u.id, name: u.name, kind: u.kind, parentUnitId: u.parentUnitId, isActive: u.isActive, cells: cellsFor(u.id) })),
  };
}

// ───────────────────────────── writes ─────────────────────────────

function isExclusionViolation(err: unknown) {
  return /23P01|rc_no_overlap|exclusion constraint|conflicting key value/i.test(String((err as Error)?.message ?? err));
}

/**
 * Inserts one claim per leaf unit. If any leaf is taken the whole insert fails (the caller's
 * transaction rolls back) and Unavailable is thrown with what's in the way.
 */
export async function claimUnits(
  db: Db,
  args: {
    propertyId: string; unitId: string; window: Window; kind: ClaimKind; now?: Date;
    bookingUnitId?: string; blockId?: string; channelReservationId?: string; holdExpiresAt?: Date | null;
  },
): Promise<{ leafIds: string[]; startAt: Date; endAt: Date; blockedUntil: Date }> {
  const p = await loadProperty(db, args.propertyId);
  const isStay = ["BOOKING", "MANUAL_HOLD", "CHECKOUT_HOLD", "CHANNEL"].includes(args.kind);
  const t = resolveWindow(p, args.window, isStay);
  const leaves = (await leafUnitIds(db, [args.unitId])).get(args.unitId)!;
  const now = args.now ?? new Date();
  // Expired holds still sit in the table until the sweeper runs; release the ones in our way.
  await releaseExpiredHolds(db, { now, unitIds: leaves, range: { start: t.startAt, end: t.blockedUntil } });
  try {
    await db.resourceClaim.createMany({
      data: leaves.map((unitId) => ({
        organizationId: p.organizationId, propertyId: p.id, unitId, kind: args.kind,
        startAt: t.startAt, endAt: t.endAt, blockedUntil: t.blockedUntil,
        bookingUnitId: args.bookingUnitId, blockId: args.blockId, channelReservationId: args.channelReservationId,
        holdExpiresAt: args.holdExpiresAt ?? null,
      })),
    });
  } catch (err) {
    if (isExclusionViolation(err)) throw new Unavailable("Those dates are no longer available.");
    throw err;
  }
  return { leafIds: leaves, ...t };
}

/**
 * Frees holds whose time is up: claims become inactive and their bookings HOLD_EXPIRED.
 * Called by the sweeper every minute, and inline before every new claim.
 */
export async function releaseExpiredHolds(
  db: Db,
  args: { now?: Date; unitIds?: string[]; range?: { start: Date; end: Date } } = {},
): Promise<number> {
  const now = args.now ?? new Date();
  const expired = await db.resourceClaim.findMany({
    where: {
      active: true,
      kind: { in: ["MANUAL_HOLD", "CHECKOUT_HOLD"] },
      holdExpiresAt: { lte: now },
      ...(args.unitIds ? { unitId: { in: args.unitIds } } : {}),
      ...(args.range ? { startAt: { lt: args.range.end }, blockedUntil: { gt: args.range.start } } : {}),
    },
    select: { id: true, bookingUnit: { select: { bookingId: true } } },
  });
  if (!expired.length) return 0;
  await db.resourceClaim.updateMany({
    where: { id: { in: expired.map((c) => c.id) }, active: true },
    data: { active: false, holdExpiresAt: null, releasedAt: now, releaseReason: "hold_expired" },
  });
  const bookingIds = [...new Set(expired.map((c) => c.bookingUnit?.bookingId).filter((x): x is string => !!x))];
  for (const id of bookingIds) {
    const still = await db.resourceClaim.count({ where: { active: true, bookingUnit: { bookingId: id } } });
    if (still > 0) continue;
    const b = await db.booking.updateMany({
      where: { id, status: { in: ["HELD", "AWAITING_PAYMENT"] } },
      data: { status: "HOLD_EXPIRED", holdExpiresAt: null },
    });
    if (b.count) {
      const bk = await db.booking.findUniqueOrThrow({ where: { id }, select: { organizationId: true, propertyId: true } });
      await db.bookingStatusHistory.createMany({
        data: [{ organizationId: bk.organizationId, propertyId: bk.propertyId, bookingId: id, toStatus: "HOLD_EXPIRED", trigger: "availability.hold_expired" }],
      });
    }
  }
  return expired.length;
}

export type HoldInput = {
  propertyId: string;
  unitId: string;
  window: StayWindow;
  adults: number;
  childAges?: number[];
  guest: { contactId?: string; name?: string; phone?: string; email?: string };
  kind: "manual" | "checkout";
  /** Manual holds only: hours until expiry (capped at the property's maximum, 24h). */
  holdHours?: number;
  reason?: string;
  createdByMembershipId?: string | null;
  now?: Date;
  /** From the pricing engine: the accepted quote the hold is sold at, and its plans. */
  priced?: { quoteId: string; ratePlanId: string | null; mealPlanId: string | null; occupancy: number };
  /** Where the guest came from (website bookings). */
  attribution?: unknown;
  /** Staff bookings: how it came in, and the OTA/agent and its reference. */
  source?: "PHONE" | "WHATSAPP" | "WALK_IN" | "REFERRAL" | "AGENT" | "CHANNEL";
  channel?: "DIRECT" | "AIRBNB" | "BOOKING_COM" | "MAKEMYTRIP" | "AGODA" | "FAMILYFARMS" | "OTHER";
  channelRef?: string | null;
};

/**
 * Places a hold: Booking (HELD for manual, AWAITING_PAYMENT for online checkout) +
 * BookingUnit + one claim per leaf unit, all in the caller's transaction. Two simultaneous
 * holds for the same dates: exactly one commits, the other gets Unavailable.
 */
export async function placeHold(db: Db, input: HoldInput) {
  const now = input.now ?? new Date();
  const p = await loadProperty(db, input.propertyId);
  const unit = await db.unit.findFirst({
    where: { id: input.unitId, propertyId: input.propertyId },
    select: { id: true, name: true, isActive: true, maxOccupancy: true, sellOnline: true },
  });
  if (!unit || !unit.isActive) throw new InvalidRequest("That unit isn't available for booking");
  if (input.kind === "checkout" && !unit.sellOnline) throw new InvalidRequest("That unit can't be booked online");
  const childAges = input.childAges ?? [];
  // The pricing engine counts guests by age band (infants don't take a bed); without it, everyone counts.
  const guests = input.priced?.occupancy ?? input.adults + childAges.length;
  if (input.adults < 1) throw new InvalidRequest("At least one adult is needed");
  if (guests > unit.maxOccupancy) throw new InvalidRequest(`${unit.name} sleeps up to ${unit.maxOccupancy}`);
  if (input.window.checkIn < todayLocal(p.timezone, now)) throw new InvalidRequest("Check-in can't be in the past");

  const holdMs =
    input.kind === "checkout"
      ? p.checkoutHoldMinutes * 60_000
      : Math.min(input.holdHours ?? p.manualHoldMaxHours, p.manualHoldMaxHours) * 3_600_000;
  if (holdMs <= 0) throw new InvalidRequest("Hold duration must be positive");
  const holdExpiresAt = new Date(now.getTime() + holdMs);

  const contactId = input.guest.contactId ?? (await findOrCreateContact(db, p, input.guest));
  const contact = await db.contact.findUniqueOrThrow({ where: { id: contactId }, select: { firstName: true, lastName: true } });
  const t = resolveWindow(p, input.window);
  const code = await nextBookingCode(db, { organizationId: p.organizationId, propertyId: p.id, at: now, tz: p.timezone });
  const status = input.kind === "checkout" ? "AWAITING_PAYMENT" : "HELD";
  const booking = await db.booking.create({
    data: {
      organizationId: p.organizationId, propertyId: p.id, code, contactId, kind: "STAY", status,
      source: input.kind === "checkout" ? "WEBSITE" : input.source ?? "PHONE",
      channel: input.channel ?? "DIRECT", channelRef: input.channelRef ?? null,
      startAt: t.startAt, endAt: t.endAt,
      checkInDate: new Date(`${input.window.checkIn}T00:00:00Z`), checkOutDate: new Date(`${input.window.checkOut}T00:00:00Z`),
      adults: input.adults, childAges, holdExpiresAt, holdReason: input.reason ?? null,
      policySnapshot: { pending: "policy snapshot taken at confirmation" },
      createdByMembershipId: input.createdByMembershipId ?? null,
      quoteId: input.priced?.quoteId ?? null,
      attribution: input.attribution ? JSON.parse(JSON.stringify(input.attribution)) : undefined,
    },
    select: { id: true, code: true, status: true },
  });
  const bu = await db.bookingUnit.create({
    data: {
      organizationId: p.organizationId, propertyId: p.id, bookingId: booking.id, unitId: unit.id, adults: input.adults, childAges,
      ratePlanId: input.priced?.ratePlanId ?? null, mealPlanId: input.priced?.mealPlanId ?? null,
    },
    select: { id: true },
  });
  await db.bookingGuest.createMany({
    data: [{ organizationId: p.organizationId, propertyId: p.id, bookingId: booking.id, fullName: [contact.firstName, contact.lastName].filter(Boolean).join(" "), isPrimary: true }],
  });
  await db.bookingStatusHistory.createMany({
    data: [{ organizationId: p.organizationId, propertyId: p.id, bookingId: booking.id, toStatus: status, trigger: `availability.${input.kind}_hold`, actorMembershipId: input.createdByMembershipId ?? null }],
  });
  await claimUnits(db, {
    propertyId: p.id, unitId: unit.id, window: input.window, now,
    kind: input.kind === "checkout" ? "CHECKOUT_HOLD" : "MANUAL_HOLD", bookingUnitId: bu.id, holdExpiresAt,
  });
  return { bookingId: booking.id, code: booking.code, status: booking.status, contactId, holdExpiresAt, unitName: unit.name };
}

async function findOrCreateContact(db: Db, p: PropertyCfg, g: HoldInput["guest"]): Promise<string> {
  const phone = g.phone ? toE164(g.phone) : null;
  if (g.phone && !phone) throw new InvalidRequest("That phone number doesn't look right");
  const email = g.email?.trim().toLowerCase() || null;
  if (!phone && !email) throw new InvalidRequest("A phone number or email is needed for the guest");
  const existing = await db.contact.findFirst({
    where: { organizationId: p.organizationId, OR: [...(phone ? [{ phoneE164: phone }] : []), ...(email ? [{ email }] : [])] },
    select: { id: true },
  });
  if (existing) return existing.id;
  const name = (g.name ?? "").trim();
  if (name.length < 2) throw new InvalidRequest("Enter the guest's name");
  const [firstName, ...rest] = name.split(/\s+/);
  const c = await db.contact.create({
    data: { organizationId: p.organizationId, propertyId: p.id, firstName, lastName: rest.join(" ") || null, phoneE164: phone, email },
    select: { id: true },
  });
  return c.id;
}

/** Releases a booking's hold early (staff "release" / guest abandons checkout). */
export async function releaseHold(db: Db, args: { bookingId: string; now?: Date; reason?: string; actorMembershipId?: string | null }) {
  const now = args.now ?? new Date();
  const b = await db.booking.findUniqueOrThrow({ where: { id: args.bookingId }, select: { id: true, status: true, organizationId: true, propertyId: true } });
  if (!["HELD", "AWAITING_PAYMENT"].includes(b.status)) throw new InvalidRequest("Only holds can be released");
  await db.resourceClaim.updateMany({
    where: { active: true, bookingUnit: { bookingId: b.id } },
    data: { active: false, holdExpiresAt: null, releasedAt: now, releaseReason: args.reason ?? "released" },
  });
  await db.booking.update({ where: { id: b.id }, data: { status: "CANCELLED", cancelledAt: now, cancelReason: args.reason ?? "Hold released", holdExpiresAt: null }, select: { id: true } });
  await db.bookingStatusHistory.createMany({
    data: [{ organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id, fromStatus: b.status as never, toStatus: "CANCELLED", trigger: "availability.release", reason: args.reason, actorMembershipId: args.actorMembershipId ?? null }],
  });
}

/** Releases every live claim of a booking (cancellation, no-show release, date change). */
export async function releaseBookingClaims(db: Db, args: { bookingId: string; reason: string; now?: Date }) {
  const now = args.now ?? new Date();
  const r = await db.resourceClaim.updateMany({
    where: { active: true, bookingUnit: { bookingId: args.bookingId } },
    data: { active: false, holdExpiresAt: null, releasedAt: now, releaseReason: args.reason },
  });
  return r.count;
}

/** A channel reservation moved or disappeared from its feed: free its nights. */
export async function releaseReservationClaims(db: Db, args: { reservationId: string; now?: Date }) {
  const r = await db.resourceClaim.updateMany({
    where: { channelReservationId: args.reservationId, active: true },
    data: { active: false, releasedAt: args.now ?? new Date(), releaseReason: "channel_changed" },
  });
  return r.count;
}

/** A channel calendar was disconnected: its imported nights stop being refreshed, so free them. */
export async function releaseConnectorClaims(db: Db, args: { connectorId: string; now?: Date }) {
  const r = await db.resourceClaim.updateMany({
    where: { active: true, channelReservation: { connectorId: args.connectorId } },
    data: { active: false, releasedAt: args.now ?? new Date(), releaseReason: "channel_disconnected" },
  });
  return r.count;
}

/**
 * Share of inventory booked per night, for the pricing engine's occupancy layer: leaf units
 * with a live booking, hold or channel stay, out of all active leaf units. Blocks don't count
 * as demand.
 */
export async function occupancyByNight(
  db: Db,
  args: { propertyId: string; from: string; to: string; now?: Date; excludeBookingId?: string },
): Promise<Record<string, { booked: number; total: number }>> {
  const now = args.now ?? new Date();
  const p = await loadProperty(db, args.propertyId);
  const units = await db.unit.findMany({ where: { propertyId: p.id, isActive: true }, select: { id: true, parentUnitId: true } });
  const parents = new Set(units.map((u) => u.parentUnitId).filter(Boolean));
  const leaves = units.filter((u) => !parents.has(u.id)).map((u) => u.id);
  const start = zonedToInstant(args.from, "00:00", p.timezone);
  const end = zonedToInstant(args.to, "23:59", p.timezone);
  const claims = await db.resourceClaim.findMany({
    where: {
      unitId: { in: leaves }, active: true, kind: { in: ["BOOKING", "MANUAL_HOLD", "CHECKOUT_HOLD", "CHANNEL"] },
      startAt: { lt: end }, endAt: { gt: start },
      OR: [{ holdExpiresAt: null }, { holdExpiresAt: { gt: now } }],
      ...(args.excludeBookingId ? { NOT: { bookingUnit: { bookingId: args.excludeBookingId } } } : {}),
    },
    select: { unitId: true, startAt: true, endAt: true },
  });
  const out: Record<string, { booked: number; total: number }> = {};
  for (let d = args.from; d <= args.to; d = addDays(d, 1)) out[d] = { booked: 0, total: leaves.length };
  const seen = new Set<string>();
  for (const c of claims) {
    for (const d of claimDates(c, p.timezone)) {
      if (!out[d] || seen.has(`${c.unitId}|${d}`)) continue;
      seen.add(`${c.unitId}|${d}`);
      out[d].booked++;
    }
  }
  return out;
}

/** Manual block (maintenance / owner use). Date range = nights, like a stay. */
export async function createBlock(
  db: Db,
  args: { propertyId: string; unitId: string; window: StayWindow; kind: "MAINTENANCE" | "OWNER_BLOCK"; reason: string; createdByMembershipId: string; now?: Date },
) {
  const reason = args.reason.trim();
  if (reason.length < 3) throw new InvalidRequest("Give a reason for the block");
  const p = await loadProperty(db, args.propertyId);
  const t = resolveWindow(p, args.window, false);
  const block = await db.inventoryBlock.create({
    data: {
      organizationId: p.organizationId, propertyId: p.id, unitId: args.unitId, kind: args.kind,
      startAt: t.startAt, endAt: t.endAt, reason, createdByMembershipId: args.createdByMembershipId,
    },
    select: { id: true },
  });
  await claimUnits(db, { propertyId: p.id, unitId: args.unitId, window: args.window, kind: args.kind, blockId: block.id, now: args.now });
  return block;
}

export async function removeBlock(db: Db, args: { blockId: string; now?: Date }) {
  const now = args.now ?? new Date();
  await db.resourceClaim.updateMany({ where: { blockId: args.blockId, active: true }, data: { active: false, releasedAt: now, releaseReason: "unblocked" } });
  await db.inventoryBlock.update({ where: { id: args.blockId }, data: { isActive: false }, select: { id: true } });
}

/** The night range of a claim as calendar dates (for iCal and display). */
export function claimDateRange(c: { startAt: Date; endAt: Date }, tz: string): { startDate: string; endDate: string } {
  const startDate = localDate(c.startAt, tz);
  const endDate = localDate(c.endAt, tz);
  return { startDate, endDate: endDate > startDate ? endDate : addDays(startDate, 1) };
}

/**
 * Payment confirmed a held booking: its hold claims become firm BOOKING claims (no expiry).
 * If the hold already lapsed (late payment), the dates are claimed again; when someone else
 * has taken them meanwhile this throws Unavailable and the caller records a payment conflict.
 */
export async function firmUpBookingClaims(db: Db, args: { bookingId: string; now?: Date }): Promise<"converted" | "reclaimed"> {
  const now = args.now ?? new Date();
  const live = await db.resourceClaim.updateMany({
    where: { active: true, kind: { in: ["CHECKOUT_HOLD", "MANUAL_HOLD"] }, bookingUnit: { bookingId: args.bookingId } },
    data: { kind: "BOOKING", holdExpiresAt: null },
  });
  if (live.count > 0) return "converted";
  const firm = await db.resourceClaim.count({ where: { active: true, kind: "BOOKING", bookingUnit: { bookingId: args.bookingId } } });
  if (firm > 0) return "converted";
  const b = await db.booking.findUniqueOrThrow({
    where: { id: args.bookingId },
    select: { propertyId: true, checkInDate: true, checkOutDate: true, bookingUnits: { select: { id: true, unitId: true } } },
  });
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  // A failed INSERT aborts the whole transaction; the savepoint lets the caller carry on and
  // record the conflict (the money still has to be accounted for).
  await db.$executeRawUnsafe("SAVEPOINT ff_reclaim");
  try {
    for (const bu of b.bookingUnits) {
      await claimUnits(db, {
        propertyId: b.propertyId, unitId: bu.unitId, kind: "BOOKING", bookingUnitId: bu.id, now,
        window: { checkIn: iso(b.checkInDate), checkOut: iso(b.checkOutDate) },
      });
    }
  } catch (err) {
    await db.$executeRawUnsafe("ROLLBACK TO SAVEPOINT ff_reclaim");
    throw err;
  }
  await db.$executeRawUnsafe("RELEASE SAVEPOINT ff_reclaim");
  return "reclaimed";
}

/**
 * Ends an online checkout hold early because the payment failed or was abandoned. The booking
 * becomes HOLD_EXPIRED (not CANCELLED) so a payment that still lands later — a retry inside
 * the gateway window — can confirm it if the dates are still free.
 */
export async function expireCheckoutHold(db: Db, args: { bookingId: string; reason: string; now?: Date }): Promise<boolean> {
  const now = args.now ?? new Date();
  const b = await db.booking.findUniqueOrThrow({ where: { id: args.bookingId }, select: { status: true, organizationId: true, propertyId: true } });
  if (b.status !== "AWAITING_PAYMENT") return false;
  await db.resourceClaim.updateMany({
    where: { active: true, kind: "CHECKOUT_HOLD", bookingUnit: { bookingId: args.bookingId } },
    data: { active: false, holdExpiresAt: null, releasedAt: now, releaseReason: args.reason },
  });
  await db.booking.update({ where: { id: args.bookingId }, data: { status: "HOLD_EXPIRED", holdExpiresAt: null }, select: { id: true } });
  await db.bookingStatusHistory.createMany({
    data: [{ organizationId: b.organizationId, propertyId: b.propertyId, bookingId: args.bookingId, fromStatus: "AWAITING_PAYMENT", toStatus: "HOLD_EXPIRED", trigger: "payments.hold_released", reason: args.reason }],
  });
  return true;
}
