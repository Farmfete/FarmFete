import "server-only";
import { createHash } from "node:crypto";
import type { Db } from "@/lib/db/scoped";
import { addDays } from "@/lib/format/dates";
import type { BookingKind, PricingConfig, SalesChannel } from "@/lib/pricing/engine";
import { InvalidRequest, occupancyByNight } from "@/server/availability/engine";

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export type ConfigRequest = {
  propertyId: string;
  unitId: string;
  kind: BookingKind;
  channel: SalesChannel;
  checkIn: string;
  checkOut: string;
  mealPlanCode?: string | null;
  promoCode?: string | null;
  /** Re-pricing an existing booking: don't count it towards occupancy. */
  excludeBookingId?: string;
  now?: Date;
};

/**
 * Everything the pricing engine needs for one unit and date range, read in the caller's
 * transaction (so the caller's role decides what may be read). Dates become YYYY-MM-DD.
 */
export async function loadPricingConfig(db: Db, req: ConfigRequest): Promise<{ config: PricingConfig; ratePlanId: string | null; mealPlanId: string | null }> {
  const unit = await db.unit.findFirst({
    where: { id: req.unitId, propertyId: req.propertyId },
    select: { id: true, name: true, kind: true, baseOccupancy: true, maxOccupancy: true, petsAllowed: true, isActive: true },
  });
  if (!unit) throw new InvalidRequest("Unit not found");
  const property = await db.property.findUniqueOrThrow({ where: { id: req.propertyId }, select: { managerDiscountCapBp: true, legalEntityId: true } });
  const rate = await db.unitRate.findUnique({ where: { unitId_kind: { unitId: unit.id, kind: req.kind } } });
  const plan = await db.ratePlan.findFirst({ where: { propertyId: req.propertyId, channel: req.channel, isActive: true }, orderBy: { sortOrder: "asc" } });
  if (!plan) throw new InvalidRequest(`No active ${req.channel.toLowerCase()} rate plan`);
  const from = new Date(`${req.checkIn}T00:00:00Z`);
  const to = new Date(`${req.checkOut}T00:00:00Z`);
  const lastNight = addDays(req.checkOut, -1);
  const seasons = await db.season.findMany({
    where: { propertyId: req.propertyId, isActive: true, startDate: { lt: to }, endDate: { gt: from }, OR: [{ unitId: null }, { unitId: unit.id }] },
    orderBy: { startDate: "asc" },
  });
  const overrides = await db.rateOverride.findMany({ where: { unitId: unit.id, date: { gte: from, lt: to } }, select: { date: true, ratePaise: true, reason: true } });
  const rules = await db.pricingRule.findMany({ where: { propertyId: req.propertyId }, orderBy: { kind: "asc" } });
  // stay rules can bite on the check-out date too (closed to departure)
  const stayRules = await db.stayRule.findMany({
    where: {
      propertyId: req.propertyId, isActive: true, OR: [{ unitId: null }, { unitId: unit.id }],
      AND: [{ OR: [{ startDate: null }, { startDate: { lte: to } }] }, { OR: [{ endDate: null }, { endDate: { gt: from } }] }],
    },
  });
  const ageBands = await db.ageBand.findMany({ where: { propertyId: req.propertyId }, orderBy: { minAge: "asc" } });
  const mealPlan = req.mealPlanCode
    ? await db.mealPlanDef.findFirst({ where: { propertyId: req.propertyId, code: req.mealPlanCode, isActive: true } })
    : null;
  if (req.mealPlanCode && !mealPlan) throw new InvalidRequest(`Meal plan ${req.mealPlanCode} isn't available`);
  const addOns = await db.addOn.findMany({ where: { propertyId: req.propertyId, isActive: true }, select: { id: true, name: true, priceType: true, pricePaise: true, taxCategory: true } });
  const promoRow = req.promoCode?.trim() ? await db.coupon.findFirst({ where: { propertyId: req.propertyId, code: req.promoCode.trim() } }) : null;
  const taxProfile = await db.taxProfile.findFirst({
    where: { legalEntityId: property.legalEntityId, status: { not: "RETIRED" } },
    orderBy: { effectiveFrom: "desc" },
    include: { taxRules: true },
  });
  const occupancy = await occupancyByNight(db, { propertyId: req.propertyId, from: req.checkIn, to: lastNight, now: req.now, excludeBookingId: req.excludeBookingId });

  const config: PricingConfig = {
    unit,
    rate: rate && {
      basePaise: rate.basePaise, friPaise: rate.friPaise, satPaise: rate.satPaise, sunPaise: rate.sunPaise,
      extraAdultPaise: rate.extraAdultPaise, extraChildPaise: rate.extraChildPaise, petPaise: rate.petPaise,
      floorPaise: rate.floorPaise, ceilingPaise: rate.ceilingPaise,
    },
    ratePlan: { id: plan.id, code: plan.code, name: plan.name, channel: plan.channel, adjustBp: plan.adjustBp },
    seasons: seasons.map((x) => ({
      id: x.id, name: x.name, kind: x.kind, startDate: iso(x.startDate)!, endDate: iso(x.endDate)!, unitId: x.unitId,
      adjustType: x.adjustType, adjustValue: x.adjustValue, priority: x.priority, minNights: x.minNights, isActive: x.isActive,
    })),
    overrides: Object.fromEntries(overrides.map((o) => [iso(o.date)!, { ratePaise: o.ratePaise, reason: o.reason }])),
    rules: rules.map((r) => ({ id: r.id, kind: r.kind, name: r.name, adjustBp: r.adjustBp, thresholdBp: r.thresholdBp, days: r.days, minNights: r.minNights, minStays: r.minStays, channel: r.channel, isActive: r.isActive })),
    stayRules: stayRules.map((r) => ({
      id: r.id, name: r.name, unitId: r.unitId, startDate: iso(r.startDate), endDate: iso(r.endDate), weekdays: r.weekdays,
      minNights: r.minNights, closedToArrival: r.closedToArrival, closedToDeparture: r.closedToDeparture, isActive: r.isActive,
    })),
    occupancy,
    ageBands: ageBands.map((b) => ({ label: b.label, minAge: b.minAge, maxAge: b.maxAge, ratePercentBp: b.ratePercentBp, countsTowardOccupancy: b.countsTowardOccupancy })),
    mealPlan: mealPlan && { code: mealPlan.code, name: mealPlan.name, meals: mealPlan.meals, adultPricePaise: mealPlan.adultPricePaise, childPricePaise: mealPlan.childPricePaise },
    addOns,
    promo: promoRow && {
      code: promoRow.code, type: promoRow.type, value: promoRow.value, maxDiscountPaise: promoRow.maxDiscountPaise,
      validFrom: iso(promoRow.validFrom), validTo: iso(promoRow.validTo), stayFrom: iso(promoRow.stayFrom), stayTo: iso(promoRow.stayTo),
      appliesToKind: promoRow.appliesToKind, maxUses: promoRow.maxUses, usesCount: promoRow.usesCount, minNights: promoRow.minNights,
      channels: promoRow.channels, isActive: promoRow.isActive,
    },
    tax: taxProfile && {
      provisional: taxProfile.status !== "APPROVED",
      rules: taxProfile.taxRules.map((t) => ({ category: t.category, minUnitDayPaise: t.minUnitDayPaise, maxUnitDayPaise: t.maxUnitDayPaise, rateBp: t.rateBp })),
    },
    managerDiscountCapBp: property.managerDiscountCapBp,
  };
  return { config, ratePlanId: plan.id, mealPlanId: mealPlan?.id ?? null };
}

/** Stable fingerprint of the rates and rules a quote used (Quote.ruleVersion). */
export function ruleVersion(config: PricingConfig): string {
  const stable = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(stable) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable((v as Record<string, unknown>)[k])])) : v;
  return createHash("sha256").update(JSON.stringify(stable(config))).digest("hex").slice(0, 16);
}
