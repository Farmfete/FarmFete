import "server-only";
import { randomUUID } from "node:crypto";
import type { Db } from "@/lib/db/scoped";
import { todayLocal, zonedToInstant } from "@/lib/format/dates";
import { PricingError, quotePrice, type ActorRole, type BookingKind, type PricingConfig, type Quote, type QuoteInput, type SalesChannel } from "@/lib/pricing/engine";
import { InvalidRequest, loadProperty } from "@/server/availability/engine";
import { loadPricingConfig, ruleVersion } from "./config";

export type QuoteRequest = {
  propertyId: string;
  unitId: string;
  kind?: BookingKind;
  channel?: SalesChannel;
  checkIn: string;
  checkOut: string;
  adults: number;
  childAges?: number[];
  pets?: number;
  mealPlanCode?: string | null;
  promoCode?: string | null;
  addOns?: { addOnId: string; quantity: number }[];
  contactId?: string | null;
  manualAdjustment?: { amountPaise: number; reason: string } | null;
  overrideReason?: string | null;
  excludeBookingId?: string;
  actor: ActorRole;
  now?: Date;
};

export type PricedQuote = { quote: Quote; input: QuoteInput; config: PricingConfig; ratePlanId: string | null; mealPlanId: string | null; ruleVersion: string };

/**
 * Layer 9 (repeat-guest discount): how many stays this guest has already completed (checked
 * out or closed; a stay in progress counts too). Merged duplicates count once, because their
 * bookings were moved onto the kept profile. Without a known guest, none.
 */
export async function priorStays(db: Db, contactId: string | null | undefined, excludeBookingId?: string): Promise<number> {
  if (!contactId) return 0;
  return db.booking.count({ where: { contactId, status: { in: ["CHECKED_IN", "CHECKED_OUT", "CLOSED"] }, ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}) } });
}

/** Loads the config and prices the stay. Pricing errors become InvalidRequest (a message for the user). */
export async function priceStay(db: Db, req: QuoteRequest): Promise<PricedQuote> {
  const p = await loadProperty(db, req.propertyId);
  const kind = req.kind ?? "STAY";
  const { config, ratePlanId, mealPlanId } = await loadPricingConfig(db, {
    propertyId: req.propertyId, unitId: req.unitId, kind, channel: req.channel ?? "DIRECT", checkIn: req.checkIn, checkOut: req.checkOut,
    mealPlanCode: req.mealPlanCode, promoCode: req.promoCode, excludeBookingId: req.excludeBookingId, now: req.now,
  });
  const input: QuoteInput = {
    kind, checkIn: req.checkIn, checkOut: req.checkOut, adults: req.adults, childAges: req.childAges ?? [], pets: req.pets ?? 0,
    promoCode: req.promoCode ?? null, addOns: req.addOns ?? [], priorStays: await priorStays(db, req.contactId, req.excludeBookingId),
    manualAdjustment: req.manualAdjustment ?? null, overrideReason: req.overrideReason ?? null, actor: req.actor,
    today: todayLocal(p.timezone, req.now ?? new Date()),
  };
  try {
    const quote = quotePrice(input, config);
    return { quote, input, config, ratePlanId, mealPlanId, ruleVersion: ruleVersion(config) };
  } catch (err) {
    if (err instanceof PricingError) throw new InvalidRequest(err.message);
    throw err;
  }
}

/**
 * Stores a quote with the full input + config snapshot (so it can be re-run and gives the
 * same result) and its lines. `accept: true` freezes it: the database then refuses any change
 * to its prices or lines, so later rule edits can never reach the booking sold at this price.
 */
export async function saveQuote(
  db: Db,
  priced: PricedQuote,
  opts: { contactId?: string | null; createdByMembershipId?: string | null; accept: boolean; validUntil?: Date; now?: Date },
): Promise<{ quoteId: string }> {
  const unit = await db.unit.findUniqueOrThrow({ where: { id: priced.config.unit.id }, select: { propertyId: true } });
  const p = await loadProperty(db, unit.propertyId);
  const now = opts.now ?? new Date();
  const q = priced.quote;
  const startAt = zonedToInstant(q.checkIn, p.checkInTime, p.timezone);
  const endAt = q.kind === "STAY" ? zonedToInstant(q.checkOut, p.checkOutTime, p.timezone) : zonedToInstant(q.checkOut, "00:00", p.timezone);
  const quote = await db.quote.create({
    data: {
      organizationId: p.organizationId, propertyId: p.id, contactId: opts.contactId ?? null, quoteGroupId: randomUUID(), version: 1,
      status: "DRAFT", kind: q.kind, channel: q.channel, startAt, endAt, adults: q.guests.adults, childAges: priced.input.childAges,
      inputs: JSON.parse(JSON.stringify({ input: priced.input, config: priced.config })),
      ruleVersion: priced.ruleVersion, policySnapshot: { note: "cancellation policy is attached at confirmation (DEC-04)" },
      overrideReason: priced.input.overrideReason?.trim() || priced.input.manualAdjustment?.reason?.trim() || null,
      subtotalPaise: q.subtotalPaise, discountPaise: q.discountPaise, taxPaise: q.taxPaise, totalPaise: q.totalPaise,
      validUntil: opts.validUntil ?? new Date(now.getTime() + 7 * 86_400_000), createdByMembershipId: opts.createdByMembershipId ?? null,
    },
    select: { id: true },
  });
  await db.quoteLine.createMany({
    data: q.lines.map((l, i) => ({
      organizationId: p.organizationId, propertyId: p.id, quoteId: quote.id, kind: l.kind,
      unitId: q.unitId, ratePlanId: priced.ratePlanId, addOnId: l.addOnId ?? null,
      serviceDate: l.date ? new Date(`${l.date}T00:00:00Z`) : null, description: l.description, quantity: l.quantity,
      unitPricePaise: l.unitPricePaise, amountPaise: l.amountPaise, taxCategory: l.taxCategory, taxRateBp: l.taxRateBp, taxPaise: l.taxPaise,
      explanation: l.steps ? JSON.parse(JSON.stringify({ code: l.code ?? null, steps: l.steps })) : l.code ? { code: l.code } : undefined,
      sortOrder: i,
    })),
  });
  if (opts.accept) {
    await db.quote.update({ where: { id: quote.id }, data: { status: "ACCEPTED", acceptedAt: now }, select: { id: true } });
  }
  return { quoteId: quote.id };
}

/** The stay can't be held as priced: a stay rule applies and nobody gave a reason. */
export function assertBookable(q: Quote) {
  if (!q.bookable) {
    throw new InvalidRequest(`${q.restrictions.map((r) => r.message).join("; ")}. Choose other dates, or give a reason to override.`);
  }
}

/**
 * The price a booking was sold at: the stored (frozen) quote lines and totals. The snapshot is
 * re-run only to list the rules applied; if it ever disagreed with the stored totals, the stored
 * totals win and `reproducible` is false.
 */
export async function storedQuote(db: Db, quoteId: string) {
  const q = await db.quote.findUnique({ where: { id: quoteId }, include: { quoteLines: { orderBy: { sortOrder: "asc" } } } });
  if (!q) return null;
  const lines = q.quoteLines.map((l) => {
    const ex = (l.explanation ?? {}) as { code?: string; steps?: Quote["nightly"][number]["steps"] };
    return {
      kind: l.kind as Quote["lines"][number]["kind"], description: l.description, quantity: Number(l.quantity), unitPricePaise: l.unitPricePaise,
      amountPaise: l.amountPaise, taxCategory: (l.taxCategory ?? "EXEMPT") as Quote["lines"][number]["taxCategory"], taxRateBp: l.taxRateBp, taxPaise: l.taxPaise, steps: ex.steps, code: ex.code,
    };
  });
  const byRate = new Map<number, { rateBp: number; taxablePaise: number; taxPaise: number }>();
  for (const l of lines) {
    const g = byRate.get(l.taxRateBp) ?? { rateBp: l.taxRateBp, taxablePaise: 0, taxPaise: 0 };
    g.taxablePaise += l.amountPaise;
    g.taxPaise += l.taxPaise;
    byRate.set(l.taxRateBp, g);
  }
  const snap = q.inputs as { input: QuoteInput; config: PricingConfig };
  let rerun: Quote | null = null;
  try { rerun = quotePrice(snap.input, snap.config); } catch { rerun = null; }
  return {
    id: q.id, status: q.status, acceptedAt: q.acceptedAt, channel: q.channel, ruleVersion: q.ruleVersion, overrideReason: q.overrideReason,
    lines, subtotalPaise: q.subtotalPaise, discountPaise: q.discountPaise, taxPaise: q.taxPaise, totalPaise: q.totalPaise,
    taxes: [...byRate.values()].filter((g) => g.taxablePaise !== 0).sort((a, b) => a.rateBp - b.rateBp),
    taxProvisional: rerun?.taxProvisional ?? true,
    rulesApplied: rerun?.rulesApplied ?? [], restrictions: rerun?.restrictions ?? [], overridden: rerun?.overridden ?? false, warnings: rerun?.warnings ?? [],
    reproducible: rerun !== null && rerun.totalPaise === q.totalPaise,
  };
}
