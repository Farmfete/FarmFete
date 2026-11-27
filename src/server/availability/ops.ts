import { toE164 } from "@/lib/format/phone";
import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { Actor } from "@/lib/access/actor";
import type { Db } from "@/lib/db/scoped";
import { audit } from "@/lib/audit";
import { addDays, assertDate, todayLocal } from "@/lib/format/dates";
import { rupeesToPaise } from "@/lib/format/money";
import { assertBookable, priceStay, saveQuote, storedQuote } from "@/server/pricing/quote";
import { calendar, createBlock, isAvailable, placeHold, releaseHold, removeBlock, searchAvailability } from "./engine";

const date = z.string().refine((d) => { try { assertDate(d); return true; } catch { return false; } }, "Use a valid date");
const stay = z.object({ checkIn: date, checkOut: date }).refine((w) => w.checkOut > w.checkIn, "Check-out must be after check-in");

/** The property this staff member is working in (first one they can see; multi-property picker comes in R3). */
export async function currentPropertyId(db: Db): Promise<string> {
  const p = await db.property.findFirst({ where: { isActive: true }, select: { id: true }, orderBy: { createdAt: "asc" } });
  if (!p) throw new NotFound("No property found");
  return p.id;
}

const membershipOf = (actor: Actor) => (actor.kind === "staff" ? actor.membershipId : null);

// ── reads ──────────────────────────────────────────────────────────────

export const checkAvailability = defineOp(
  { perm: "inventory.read" },
  async ({ db }, input: { unitIds: string[]; checkIn: string; checkOut: string }) => {
    const w = stay.parse(input);
    return isAvailable(db, { propertyId: await currentPropertyId(db), unitIds: input.unitIds, window: w });
  },
);

export const searchUnits = defineOp(
  { perm: "inventory.read" },
  async ({ db }, input: { checkIn: string; checkOut: string; guests: number; kind?: string | null }) => {
    const w = stay.parse(input);
    return searchAvailability(db, { propertyId: await currentPropertyId(db), window: w, guests: input.guests, kind: input.kind });
  },
);

export const calendarView = defineOp(
  { perm: "inventory.read" },
  async ({ db }, input: { from?: string; days?: number }) => {
    const propertyId = await currentPropertyId(db);
    const from = input.from ?? todayLocal();
    return calendar(db, { propertyId, from, days: input.days ?? 31 });
  },
);

export const bookingDetail = defineOp({ perm: "booking.read" }, async ({ db }, code: string) => {
  const b = await db.booking.findFirst({
    where: { code: code.toUpperCase() },
    select: {
      id: true, code: true, status: true, paymentState: true, source: true, checkInDate: true, checkOutDate: true,
      adults: true, childAges: true, holdExpiresAt: true, holdReason: true, createdAt: true,
      occasion: true, arrivalEta: true, specialRequests: true, vehicleNumbers: true, billingName: true, billingGstin: true, policyAcceptedAt: true, preArrivalSubmittedAt: true,
      bookingUnits: { select: { unit: { select: { name: true, kind: true } } } },
      bookingGuests: { select: { fullName: true, isPrimary: true } },
      bookingStatusHistories: { select: { toStatus: true, trigger: true, createdAt: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!b) throw new NotFound("Booking not found");
  return b;
});

/** The frozen price of a booking (folio.read: Owner and Manager; not caretaker or kitchen). */
export const bookingPrice = defineOp({ perm: "folio.read" }, async ({ db }, bookingId: string) => {
  const b = await db.booking.findUnique({ where: { id: bookingId }, select: { quoteId: true } });
  if (!b?.quoteId) return null;
  return storedQuote(db, b.quoteId);
});

export const blockDetail = defineOp({ perm: "inventory.read" }, async ({ db }, blockId: string) => {
  const b = await db.inventoryBlock.findUnique({
    where: { id: blockId },
    select: { id: true, kind: true, reason: true, startAt: true, endAt: true, isActive: true, unit: { select: { name: true } } },
  });
  if (!b) throw new NotFound("Block not found");
  return b;
});

// ── writes ─────────────────────────────────────────────────────────────

export const ManualHoldInput = z.object({
  unitId: z.string().uuid(),
  checkIn: date,
  checkOut: date,
  adults: z.coerce.number().int().min(1).max(100),
  /** Children's ages, e.g. "4, 9". Ages drive child pricing (C8), so they aren't guessed. */
  childAges: z.string().trim().max(100).default("").transform((v, ctx) => {
    if (!v) return [] as number[];
    const ages = v.split(/[,\s]+/).filter(Boolean).map(Number);
    if (ages.some((a) => !Number.isInteger(a) || a < 0 || a > 17)) {
      ctx.addIssue({ code: "custom", message: "Children's ages must be whole numbers from 0 to 17, e.g. 4, 9" });
      return z.NEVER;
    }
    return ages;
  }),
  guestName: z.string().trim().max(120).optional(),
  guestPhone: z.string().trim().max(30).optional(),
  guestEmail: z.string().trim().max(160).optional(),
  holdHours: z.coerce.number().int().min(1).max(24).default(24),
  reason: z.string().trim().max(300).optional(),
  // ── pricing: the hold is sold at this quote, frozen ──
  channel: z.enum(["DIRECT", "OTA", "CORPORATE"]).default("DIRECT"),
  mealPlan: z.string().trim().max(10).optional(),
  pets: z.coerce.number().int().min(0).max(10).default(0),
  promoCode: z.string().trim().max(40).optional(),
  /** ₹, negative for a discount ("-1500"), positive for a surcharge. */
  adjustment: z.string().trim().max(20).optional().transform((v, ctx) => {
    if (!v) return 0;
    try {
      return rupeesToPaise(v);
    } catch {
      ctx.addIssue({ code: "custom", message: "Enter rupees, e.g. -1500 for a discount" });
      return z.NEVER;
    }
  }),
  /** Required for a manual price change or to override a minimum-stay / closed-to-arrival rule. */
  priceReason: z.string().trim().max(300).optional(),
});

export const roleForPricing = (actor: Actor) => (actor.kind === "staff" && actor.baseRole === "OWNER_ADMIN" ? "owner" : "manager") as "owner" | "manager";

/** Manager/owner places a manual hold (≤ 24h). Confirmation needs full payment (B3/B5). */
export const manualHold = defineOp({ perm: "booking.manage" }, async ({ db, actor }, raw: z.input<typeof ManualHoldInput>) => {
  const input = ManualHoldInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  const phone = input.guestPhone ? toE164(input.guestPhone) : null;
  const known = phone ? await db.contact.findFirst({ where: { phoneE164: phone, mergedIntoId: null }, select: { id: true } }) : null;
  const priced = await priceStay(db, {
    contactId: known?.id ?? null,
    propertyId, unitId: input.unitId, channel: input.channel, checkIn: input.checkIn, checkOut: input.checkOut,
    adults: input.adults, childAges: input.childAges, pets: input.pets, mealPlanCode: input.mealPlan || null, promoCode: input.promoCode || null,
    manualAdjustment: input.adjustment ? { amountPaise: input.adjustment, reason: input.priceReason ?? "" } : null,
    overrideReason: input.priceReason || null, actor: roleForPricing(actor),
  });
  assertBookable(priced.quote);
  const { quoteId } = await saveQuote(db, priced, { accept: true, createdByMembershipId: membershipOf(actor) });
  const res = await placeHold(db, {
    propertyId,
    priced: { quoteId, ratePlanId: priced.ratePlanId, mealPlanId: priced.mealPlanId, occupancy: priced.quote.guests.occupancy },
    unitId: input.unitId,
    window: { checkIn: input.checkIn, checkOut: input.checkOut },
    adults: input.adults,
    childAges: input.childAges,
    guest: { name: input.guestName, phone: input.guestPhone, email: input.guestEmail || undefined },
    kind: "manual",
    holdHours: input.holdHours,
    reason: input.reason,
    createdByMembershipId: membershipOf(actor),
  });
  await db.quote.update({ where: { id: quoteId }, data: { contactId: res.contactId }, select: { id: true } });
  await audit(db, actor, {
    action: "booking.hold.manual", entityType: "Booking", entityId: res.bookingId,
    after: { code: res.code, status: res.status, holdExpiresAt: res.holdExpiresAt, unit: res.unitName, quoteId, totalPaise: priced.quote.totalPaise, priceReason: input.priceReason || null },
  });
  return { ...res, quoteId, totalPaise: priced.quote.totalPaise };
});

export const releaseHoldOp = defineOp({ perm: "booking.manage" }, async ({ db, actor }, bookingId: string, reason?: string) => {
  await releaseHold(db, { bookingId, reason, actorMembershipId: membershipOf(actor) });
  await audit(db, actor, { action: "booking.hold.release", entityType: "Booking", entityId: bookingId, after: { status: "CANCELLED", reason } });
});

export const BlockInput = z.object({
  unitId: z.string().uuid(),
  checkIn: date,
  checkOut: date,
  kind: z.enum(["MAINTENANCE", "OWNER_BLOCK"]),
  reason: z.string().trim().min(3, "Give a reason for the block").max(300),
});

export const blockDates = defineOp({ perm: "inventory.manage" }, async ({ db, actor }, raw: z.input<typeof BlockInput>) => {
  const input = BlockInput.parse(raw);
  if (actor.kind !== "staff") throw new AccessDenied();
  const block = await createBlock(db, {
    propertyId: await currentPropertyId(db), unitId: input.unitId, window: { checkIn: input.checkIn, checkOut: input.checkOut },
    kind: input.kind, reason: input.reason, createdByMembershipId: actor.membershipId,
  });
  await audit(db, actor, { action: "inventory.block", entityType: "InventoryBlock", entityId: block.id, after: input });
  return block;
});

export const unblockDates = defineOp({ perm: "inventory.manage" }, async ({ db, actor }, blockId: string) => {
  await removeBlock(db, { blockId });
  await audit(db, actor, { action: "inventory.unblock", entityType: "InventoryBlock", entityId: blockId, after: { isActive: false } });
});

/** Default calendar window: whole month for "month", 7 days for "week". */
export function calendarRange(view: "month" | "week", anchor: string) {
  if (view === "week") return { from: anchor, days: 7, prev: addDays(anchor, -7), next: addDays(anchor, 7) };
  const [y, m] = anchor.split("-").map(Number);
  const from = `${y}-${String(m).padStart(2, "0")}-01`;
  const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const prevMonth = m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
  const days = Math.round((Date.parse(nextMonth) - Date.parse(from)) / 86_400_000);
  return { from, days, prev: prevMonth, next: nextMonth };
}
