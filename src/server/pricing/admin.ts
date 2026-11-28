import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import { audit } from "@/lib/audit";
import { addDays, assertDate, nightsBetween, todayLocal } from "@/lib/format/dates";
import { rupeesToPaise } from "@/lib/format/money";
import { baseNightRate, priceNight, restrictionsOn, seasonFor, weekday, type SalesChannel } from "@/lib/pricing/engine";
import { INDIAN_HOLIDAYS_2026_2027 } from "@/lib/pricing/holidays";
import { InvalidRequest, loadProperty } from "@/server/availability/engine";
import { currentPropertyId, roleForPricing } from "@/server/availability/ops";
import { loadPricingConfig } from "./config";
import { priceStay } from "./quote";

const OWNER = { perm: "pricing.manage" as const };
const READ = { perm: "pricing.read" as const };

// ── zod helpers ────────────────────────────────────────────────────────
const date = z.string().refine((d) => { try { assertDate(d); return true; } catch { return false; } }, "Use a valid date");
const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const rupees = z.union([z.string(), z.number()]).transform((v, ctx) => {
  try {
    const p = rupeesToPaise(v);
    if (p < 0) throw new RangeError();
    return p;
  } catch {
    ctx.addIssue({ code: "custom", message: "Enter an amount in rupees, e.g. 8500" });
    return z.NEVER;
  }
});
const optRupees = z.preprocess(blank, rupees.optional());
/** "15" → 1500 bp, "-7.5" → -750 bp */
const percentBp = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const n = Number(String(v).trim().replace(/%$/, ""));
  if (!Number.isFinite(n) || Math.abs(n) > 300) {
    ctx.addIssue({ code: "custom", message: "Enter a percentage, e.g. 15 or -10" });
    return z.NEVER;
  }
  return Math.round(n * 100);
});
const reason = z.string().trim().min(5, "Give a reason (at least 5 characters)").max(300);
const staffMember = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as { kind: "staff"; organizationId: string; membershipId: string };
};

// ── overview (Owner edits; Manager can view) ───────────────────────────

export const pricingSetup = defineOp(READ, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  const property = await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { managerDiscountCapBp: true, name: true } });
  const units = await db.unit.findMany({
    where: { propertyId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, kind: true, parentUnitId: true, baseOccupancy: true, maxOccupancy: true, isActive: true, unitRates: true },
  });
  const ratePlans = await db.ratePlan.findMany({ where: { propertyId }, orderBy: { sortOrder: "asc" } });
  const rules = await db.pricingRule.findMany({ where: { propertyId }, orderBy: [{ kind: "asc" }, { minNights: "asc" }] });
  const mealPlans = await db.mealPlanDef.findMany({ where: { propertyId, isActive: true }, select: { code: true, name: true, meals: true }, orderBy: { adultPricePaise: "asc" } });
  return { property, units, ratePlans, rules, mealPlans };
});

// ── layers 1, 2, 7, 10: unit rates ─────────────────────────────────────

export const UnitRateInput = z
  .object({
    unitId: z.string().uuid(),
    kind: z.enum(["STAY", "DAY_EVENT"]),
    base: rupees,
    fri: optRupees, sat: optRupees, sun: optRupees,
    extraAdult: z.preprocess(blank, rupees.default(0)),
    extraChild: z.preprocess(blank, rupees.default(0)),
    pet: z.preprocess(blank, rupees.default(0)),
    floor: optRupees, ceiling: optRupees,
  })
  .refine((v) => v.base > 0, { path: ["base"], message: "The base rate must be more than ₹0" })
  .refine((v) => !(v.floor && v.ceiling) || v.floor <= v.ceiling, { path: ["floor"], message: "The floor can't be above the ceiling" })
  .refine((v) => !v.floor || v.base >= v.floor, { path: ["base"], message: "The base rate is below the floor" })
  .refine((v) => !v.ceiling || v.base <= v.ceiling, { path: ["base"], message: "The base rate is above the ceiling" });

export const saveUnitRate = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof UnitRateInput>) => {
  const a = staffMember(actor);
  const v = UnitRateInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  const data = {
    basePaise: v.base, friPaise: v.fri ?? null, satPaise: v.sat ?? null, sunPaise: v.sun ?? null,
    extraAdultPaise: v.extraAdult, extraChildPaise: v.extraChild, petPaise: v.pet, floorPaise: v.floor ?? null, ceilingPaise: v.ceiling ?? null,
  };
  const before = await db.unitRate.findUnique({ where: { unitId_kind: { unitId: v.unitId, kind: v.kind } } });
  const row = await db.unitRate.upsert({
    where: { unitId_kind: { unitId: v.unitId, kind: v.kind } },
    create: { organizationId: a.organizationId, propertyId, unitId: v.unitId, kind: v.kind, ...data, sourceDocument: "Owner, /admin/pricing/rates" },
    update: { ...data, sourceDocument: "Owner, /admin/pricing/rates" },
    select: { id: true },
  });
  await audit(db, actor, { action: "pricing.unit_rate", entityType: "UnitRate", entityId: row.id, propertyId, before, after: { ...data, kind: v.kind, unitId: v.unitId } });
});

// ── channel rate plans ─────────────────────────────────────────────────

export const RatePlanInput = z.object({ id: z.string().uuid(), name: z.string().trim().min(2).max(60), adjust: percentBp, isActive: z.boolean() });

/** Direct is always the cheapest active plan (your brief), checked on every save. */
export const saveRatePlan = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof RatePlanInput>) => {
  const v = RatePlanInput.parse(raw);
  const plan = await db.ratePlan.findUnique({ where: { id: v.id } });
  if (!plan) throw new NotFound("Rate plan not found");
  if (plan.channel === "DIRECT" && !v.isActive) throw new InvalidRequest("The Direct plan can't be switched off: the website sells on it");
  const all = await db.ratePlan.findMany({ where: { propertyId: plan.propertyId } });
  const after = all.map((p) => (p.id === plan.id ? { ...p, adjustBp: v.adjust, isActive: v.isActive } : p)).filter((p) => p.isActive);
  const direct = after.find((p) => p.channel === "DIRECT");
  const cheaper = after.find((p) => p.channel !== "DIRECT" && direct && p.adjustBp < direct.adjustBp);
  if (cheaper) throw new InvalidRequest(`Direct must stay the cheapest: ${cheaper.name} would be ${(direct!.adjustBp - cheaper.adjustBp) / 100}% below it`);
  await db.ratePlan.update({ where: { id: plan.id }, data: { name: v.name, adjustBp: v.adjust, isActive: v.isActive }, select: { id: true } });
  await audit(db, actor, { action: "pricing.rate_plan", entityType: "RatePlan", entityId: plan.id, propertyId: plan.propertyId, before: { name: plan.name, adjustBp: plan.adjustBp, isActive: plan.isActive }, after: { name: v.name, adjustBp: v.adjust, isActive: v.isActive } });
});

// ── layers 4, 5, 6, 9: dynamic rules ───────────────────────────────────

export const RuleInput = z.object({
  id: z.string().uuid().optional(),
  kind: z.enum(["OCCUPANCY", "LAST_MINUTE", "EARLY_BIRD", "LENGTH_OF_STAY", "REPEAT_GUEST"]),
  name: z.string().trim().min(2).max(60),
  adjust: percentBp,
  threshold: z.preprocess(blank, percentBp.optional()),
  days: z.preprocess(blank, z.coerce.number().int().min(0).max(365).optional()),
  minNights: z.preprocess(blank, z.coerce.number().int().min(2).max(60).optional()),
  minStays: z.preprocess(blank, z.coerce.number().int().min(2).max(50).optional()),
  channel: z.preprocess(blank, z.enum(["DIRECT", "OTA", "CORPORATE"]).optional()),
  isActive: z.boolean(),
});

export const saveRule = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof RuleInput>) => {
  const a = staffMember(actor);
  const v = RuleInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  if (v.kind === "OCCUPANCY" && !(v.threshold && v.threshold > 0 && v.threshold <= 10_000)) throw new InvalidRequest("Set the occupancy threshold, e.g. 45 (%)");
  if ((v.kind === "LAST_MINUTE" || v.kind === "EARLY_BIRD") && v.days === undefined) throw new InvalidRequest("Set the number of days");
  if (v.kind === "LENGTH_OF_STAY" && !v.minNights) throw new InvalidRequest("Set the minimum nights for this tier");
  if (v.kind === "REPEAT_GUEST" && !v.minStays) throw new InvalidRequest("Set from which stay this tier applies, e.g. 2 (second stay)");
  const data = {
    kind: v.kind, name: v.name, adjustBp: v.adjust, thresholdBp: v.threshold ?? null, days: v.days ?? null, minNights: v.minNights ?? null, minStays: v.kind === "REPEAT_GUEST" ? v.minStays ?? null : null,
    channel: (v.channel ?? null) as SalesChannel | null, isActive: v.isActive,
  };
  const before = v.id ? await db.pricingRule.findUnique({ where: { id: v.id } }) : null;
  if (v.id && !before) throw new NotFound("Rule not found");
  if (before && (v.adjust < before.minAllowedBp || v.adjust > before.maxAllowedBp)) {
    throw new InvalidRequest(`Keep this rule between ${before.minAllowedBp / 100}% and ${before.maxAllowedBp / 100}%`);
  }
  const row = v.id
    ? await db.pricingRule.update({ where: { id: v.id }, data, select: { id: true } })
    : await db.pricingRule.create({ data: { organizationId: a.organizationId, propertyId, ...data }, select: { id: true } });
  await audit(db, actor, { action: v.id ? "pricing.rule.update" : "pricing.rule.create", entityType: "PricingRule", entityId: row.id, propertyId, before, after: data });
});

export const deleteRule = defineOp(OWNER, async ({ db, actor }, id: string) => {
  const r = await db.pricingRule.findUnique({ where: { id } });
  if (!r) throw new NotFound("Rule not found");
  if (r.kind !== "LENGTH_OF_STAY") throw new InvalidRequest("Switch this rule off instead; only length-of-stay tiers can be removed");
  await db.pricingRule.delete({ where: { id } });
  await audit(db, actor, { action: "pricing.rule.delete", entityType: "PricingRule", entityId: id, propertyId: r.propertyId, before: r });
});

export const saveDiscountCap = defineOp(OWNER, async ({ db, actor }, raw: { cap: string | number }) => {
  const cap = percentBp.parse(raw.cap);
  if (cap < 0 || cap > 10_000) throw new InvalidRequest("Use 0–100%");
  const id = await currentPropertyId(db);
  const before = await db.property.findUniqueOrThrow({ where: { id }, select: { managerDiscountCapBp: true } });
  await db.property.update({ where: { id }, data: { managerDiscountCapBp: cap }, select: { id: true } });
  await audit(db, actor, { action: "pricing.manager_cap", entityType: "Property", entityId: id, propertyId: id, before, after: { managerDiscountCapBp: cap } });
});

// ── layer 3: seasons & special dates ───────────────────────────────────

export const seasonList = defineOp(READ, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  const seasons = await db.season.findMany({ where: { propertyId }, orderBy: [{ startDate: "asc" }], include: { unit: { select: { name: true } } } });
  const stayRules = await db.stayRule.findMany({ where: { propertyId }, orderBy: [{ isActive: "desc" }, { startDate: "asc" }], include: { unit: { select: { name: true } } } });
  const units = await db.unit.findMany({ where: { propertyId }, select: { id: true, name: true }, orderBy: { sortOrder: "asc" } });
  return { seasons, stayRules, units };
});

export const SeasonInput = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(2).max(80),
    kind: z.enum(["PEAK", "OFF_SEASON", "LONG_WEEKEND", "FESTIVAL", "SPECIAL"]),
    firstNight: date,
    lastNight: date,
    unitId: z.preprocess(blank, z.string().uuid().optional()),
    adjustType: z.enum(["PERCENT", "AMOUNT", "FIXED"]),
    value: z.string().trim().min(1, "Enter the adjustment"),
    priority: z.coerce.number().int().min(0).max(10).default(0),
    minNights: z.preprocess(blank, z.coerce.number().int().min(1).max(30).optional()),
    note: z.preprocess(blank, z.string().trim().max(300).optional()),
    isActive: z.boolean(),
  })
  .refine((v) => v.lastNight >= v.firstNight, { path: ["lastNight"], message: "The last night can't be before the first" });

function seasonValue(type: "PERCENT" | "AMOUNT" | "FIXED", raw: string): number {
  if (type === "PERCENT") return percentBp.parse(raw);
  const neg = raw.trim().startsWith("-");
  const p = rupeesToPaise(raw.trim().replace(/^[-+]/, ""));
  if (type === "FIXED" && (neg || p <= 0)) throw new InvalidRequest("A fixed nightly rate must be more than ₹0");
  return neg ? -p : p;
}

export const saveSeason = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof SeasonInput>) => {
  const a = staffMember(actor);
  const v = SeasonInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  let adjustValue: number;
  try { adjustValue = seasonValue(v.adjustType, v.value); } catch (e) { throw e instanceof InvalidRequest ? e : new InvalidRequest("Enter a percentage (15, -10) or rupees (2500, -1000)"); }
  const data = {
    name: v.name, kind: v.kind, startDate: new Date(`${v.firstNight}T00:00:00Z`), endDate: new Date(`${addDays(v.lastNight, 1)}T00:00:00Z`),
    unitId: v.unitId ?? null, adjustType: v.adjustType, adjustValue, priority: v.priority, minNights: v.minNights ?? null, note: v.note ?? null, isActive: v.isActive,
  };
  const before = v.id ? await db.season.findUnique({ where: { id: v.id } }) : null;
  const row = v.id
    ? await db.season.update({ where: { id: v.id }, data, select: { id: true } })
    : await db.season.create({ data: { organizationId: a.organizationId, propertyId, ...data }, select: { id: true } });
  await audit(db, actor, { action: v.id ? "pricing.season.update" : "pricing.season.create", entityType: "Season", entityId: row.id, propertyId, before, after: data });
});

export const deleteSeason = defineOp(OWNER, async ({ db, actor }, id: string) => {
  const s = await db.season.findUnique({ where: { id } });
  if (!s) throw new NotFound("Season not found");
  await db.season.delete({ where: { id } });
  await audit(db, actor, { action: "pricing.season.delete", entityType: "Season", entityId: id, propertyId: s.propertyId, before: s });
});

/** Adds any pre-loaded Indian holiday that isn't there yet (never duplicates, never overwrites your edits). */
export const loadHolidays = defineOp(OWNER, async ({ db, actor }) => {
  const a = staffMember(actor);
  const propertyId = await currentPropertyId(db);
  const have = new Set((await db.season.findMany({ where: { propertyId, source: { startsWith: "holidays:" } }, select: { source: true } })).map((s) => s.source));
  const missing = INDIAN_HOLIDAYS_2026_2027.filter((h) => !have.has(`holidays:${h.key}`));
  if (missing.length) {
    await db.season.createMany({
      data: missing.map((h) => ({
        organizationId: a.organizationId, propertyId, name: h.name, kind: h.kind, startDate: new Date(`${h.startDate}T00:00:00Z`), endDate: new Date(`${h.endDate}T00:00:00Z`),
        adjustType: "PERCENT" as const, adjustValue: h.adjustBp, priority: h.kind === "FESTIVAL" ? 1 : 0, minNights: h.minNights, source: `holidays:${h.key}`, note: `${h.note} · uplift is a placeholder`,
      })),
    });
  }
  await audit(db, actor, { action: "pricing.holidays.load", entityType: "Season", entityId: propertyId, propertyId, after: { added: missing.map((h) => h.key) } });
  return { added: missing.length };
});

// ── minimum stay / closed to arrival & departure ───────────────────────

export const StayRuleInput = z
  .object({
    name: z.string().trim().min(2).max(80),
    unitId: z.preprocess(blank, z.string().uuid().optional()),
    firstNight: z.preprocess(blank, date.optional()),
    lastNight: z.preprocess(blank, date.optional()),
    weekdays: z.array(z.coerce.number().int().min(0).max(6)).default([]),
    minNights: z.preprocess(blank, z.coerce.number().int().min(2).max(30).optional()),
    closedToArrival: z.boolean(),
    closedToDeparture: z.boolean(),
    reason,
  })
  .refine((v) => v.minNights || v.closedToArrival || v.closedToDeparture, { path: ["minNights"], message: "Set a minimum stay or close arrivals/departures" })
  .refine((v) => !v.firstNight || !v.lastNight || v.lastNight >= v.firstNight, { path: ["lastNight"], message: "The last date can't be before the first" });

export const addStayRule = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof StayRuleInput>) => {
  const a = staffMember(actor);
  const v = StayRuleInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  const data = {
    name: v.name, unitId: v.unitId ?? null,
    startDate: v.firstNight ? new Date(`${v.firstNight}T00:00:00Z`) : null, endDate: v.lastNight ? new Date(`${addDays(v.lastNight, 1)}T00:00:00Z`) : null,
    weekdays: [...new Set(v.weekdays)].sort(), minNights: v.minNights ?? null, closedToArrival: v.closedToArrival, closedToDeparture: v.closedToDeparture, reason: v.reason,
  };
  const row = await db.stayRule.create({ data: { organizationId: a.organizationId, propertyId, createdByMembershipId: a.membershipId, ...data }, select: { id: true } });
  await audit(db, actor, { action: "pricing.stay_rule.create", entityType: "StayRule", entityId: row.id, propertyId, after: data });
});

export const setStayRuleActive = defineOp(OWNER, async ({ db, actor }, id: string, isActive: boolean) => {
  const r = await db.stayRule.findUnique({ where: { id } });
  if (!r) throw new NotFound("Rule not found");
  await db.stayRule.update({ where: { id }, data: { isActive }, select: { id: true } });
  await audit(db, actor, { action: "pricing.stay_rule.toggle", entityType: "StayRule", entityId: id, propertyId: r.propertyId, before: { isActive: r.isActive }, after: { isActive } });
});

// ── bulk edit a date range (owner's dated overrides) ───────────────────

export const BulkInput = z
  .object({
    unitIds: z.array(z.string().uuid()).min(1, "Pick at least one unit"),
    firstNight: date,
    lastNight: date,
    weekdays: z.array(z.coerce.number().int().min(0).max(6)).default([]),
    action: z.enum(["set", "percent", "clear"]),
    value: z.string().trim().max(20).default(""),
    reason,
  })
  .refine((v) => v.lastNight >= v.firstNight, { path: ["lastNight"], message: "The last night can't be before the first" })
  .refine((v) => nightsBetween(v.firstNight, v.lastNight) <= 366, { path: ["lastNight"], message: "Edit up to a year at a time" });

/**
 * Sets (or clears) the owner's nightly rate per unit and date. "%" starts from what the night
 * costs today at layers 1–3 (base / weekday / season / earlier override). New rates must sit
 * within the unit's floor and ceiling. Existing holds and bookings keep their frozen quotes.
 */
export const bulkEditRates = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof BulkInput>) => {
  const a = staffMember(actor);
  const v = BulkInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  const dates: string[] = [];
  for (let d = v.firstNight; d <= v.lastNight; d = addDays(d, 1)) if (!v.weekdays.length || v.weekdays.includes(weekday(d))) dates.push(d);
  if (!dates.length) throw new InvalidRequest("No nights in that range match the chosen weekdays");
  let changed = 0;
  for (const unitId of v.unitIds) {
    const from = new Date(`${dates[0]}T00:00:00Z`);
    const to = new Date(`${addDays(dates.at(-1)!, 1)}T00:00:00Z`);
    if (v.action === "clear") {
      changed += (await db.rateOverride.deleteMany({ where: { unitId, date: { gte: from, lt: to, in: dates.map((d) => new Date(`${d}T00:00:00Z`)) } } })).count;
      continue;
    }
    const { config } = await loadPricingConfig(db, { propertyId, unitId, kind: "STAY", channel: "DIRECT", checkIn: dates[0], checkOut: addDays(dates.at(-1)!, 1) });
    if (!config.rate) throw new InvalidRequest(`Set a base rate for ${config.unit.name} first`);
    let fixed: number | null = null;
    let bp = 0;
    try {
      if (v.action === "set") fixed = rupeesToPaise(v.value);
      else bp = percentBp.parse(v.value);
    } catch {
      throw new InvalidRequest(v.action === "set" ? "Enter the nightly rate in rupees, e.g. 9500" : "Enter a percentage, e.g. 10 or -15");
    }
    const bad: string[] = [];
    for (const d of dates) {
      const rate = fixed ?? Math.round(baseNightRate(config, d) * (10_000 + bp) / 10_000 / 100) * 100;
      if (rate <= 0 || (config.rate.floorPaise && rate < config.rate.floorPaise) || (config.rate.ceilingPaise && rate > config.rate.ceilingPaise)) {
        bad.push(d);
        continue;
      }
      await db.rateOverride.upsert({
        where: { unitId_date: { unitId, date: new Date(`${d}T00:00:00Z`) } },
        create: { organizationId: a.organizationId, propertyId, unitId, date: new Date(`${d}T00:00:00Z`), ratePaise: rate, reason: v.reason, createdByMembershipId: a.membershipId },
        update: { ratePaise: rate, reason: v.reason, createdByMembershipId: a.membershipId },
        select: { id: true },
      });
      changed++;
    }
    if (bad.length) {
      throw new InvalidRequest(`${config.unit.name}: the new rate would be outside its floor/ceiling on ${bad.slice(0, 5).join(", ")}${bad.length > 5 ? ` and ${bad.length - 5} more` : ""}. Nothing was changed.`);
    }
  }
  await audit(db, actor, { action: `pricing.bulk.${v.action}`, entityType: "RateOverride", entityId: propertyId, propertyId, after: { ...v, nights: dates.length, changed } });
  return { changed };
});

// ── promo codes (layer 8) ──────────────────────────────────────────────

export const promoList = defineOp(READ, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  return db.coupon.findMany({ where: { propertyId }, orderBy: [{ isActive: "desc" }, { code: "asc" }] });
});

export const PromoInput = z
  .object({
    id: z.string().uuid().optional(),
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/, "3–30 letters, digits, - or _"),
    description: z.preprocess(blank, z.string().trim().max(200).optional()),
    type: z.enum(["PERCENT", "FLAT"]),
    value: z.string().trim().min(1, "Enter the discount"),
    maxDiscount: optRupees,
    validFrom: z.preprocess(blank, date.optional()),
    validTo: z.preprocess(blank, date.optional()),
    stayFrom: z.preprocess(blank, date.optional()),
    stayTo: z.preprocess(blank, date.optional()),
    maxUses: z.preprocess(blank, z.coerce.number().int().min(1).max(100_000).optional()),
    minNights: z.preprocess(blank, z.coerce.number().int().min(1).max(60).optional()),
    channels: z.array(z.enum(["DIRECT", "OTA", "CORPORATE"])).default([]),
    isActive: z.boolean(),
  })
  .refine((v) => !v.validFrom || !v.validTo || v.validTo >= v.validFrom, { path: ["validTo"], message: "Ends before it starts" })
  .refine((v) => !v.stayFrom || !v.stayTo || v.stayTo >= v.stayFrom, { path: ["stayTo"], message: "Ends before it starts" });

export const savePromo = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof PromoInput>) => {
  const a = staffMember(actor);
  const v = PromoInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  let value: number;
  if (v.type === "PERCENT") {
    value = percentBp.parse(v.value);
    if (value < 1 || value > 10_000) throw new InvalidRequest("Use 1–100%");
  } else {
    try { value = rupeesToPaise(v.value); } catch { throw new InvalidRequest("Enter the discount in rupees, e.g. 2000"); }
    if (value <= 0) throw new InvalidRequest("Enter the discount in rupees, e.g. 2000");
  }
  const d = (s?: string) => (s ? new Date(`${s}T00:00:00Z`) : null);
  const data = {
    code: v.code, description: v.description ?? null, type: v.type, value, maxDiscountPaise: v.maxDiscount ?? null,
    validFrom: d(v.validFrom), validTo: d(v.validTo), stayFrom: d(v.stayFrom), stayTo: d(v.stayTo),
    maxUses: v.maxUses ?? null, minNights: v.minNights ?? null, channels: v.channels, isActive: v.isActive,
  };
  const clash = await db.coupon.findFirst({ where: { propertyId, code: v.code, ...(v.id ? { NOT: { id: v.id } } : {}) }, select: { id: true } });
  if (clash) throw new InvalidRequest(`${v.code} already exists`);
  const before = v.id ? await db.coupon.findUnique({ where: { id: v.id } }) : null;
  const row = v.id
    ? await db.coupon.update({ where: { id: v.id }, data, select: { id: true } })
    : await db.coupon.create({ data: { organizationId: a.organizationId, propertyId, createdByMembershipId: a.membershipId, ...data }, select: { id: true } });
  await audit(db, actor, { action: v.id ? "pricing.promo.update" : "pricing.promo.create", entityType: "Coupon", entityId: row.id, propertyId, before, after: data });
});

// ── pricing calendar (heat-map) and quote preview ──────────────────────

export type HeatCell = {
  date: string; ratePaise: number | null; basePaise: number | null; season: string | null; override: string | null;
  minNights: number; closedToArrival: boolean; error?: string;
};

/** Nightly rate per unit per date for a 1-night stay on `channel` (layers 1–6, 10), plus stay rules. */
export const pricingCalendar = defineOp(READ, async ({ db }, args: { from: string; days: number; channel: SalesChannel }) => {
  assertDate(args.from);
  const days = Math.min(Math.max(args.days, 1), 62);
  const propertyId = await currentPropertyId(db);
  const p = await loadProperty(db, propertyId);
  const today = todayLocal(p.timezone);
  const units = await db.unit.findMany({ where: { propertyId, isActive: true }, select: { id: true, name: true, kind: true, parentUnitId: true }, orderBy: [{ sortOrder: "asc" }] });
  const dates = Array.from({ length: days }, (_, i) => addDays(args.from, i));
  const rows: { unitId: string; name: string; kind: string; parentUnitId: string | null; basePaise: number | null; cells: HeatCell[] }[] = [];
  for (const u of units) {
    const { config } = await loadPricingConfig(db, { propertyId, unitId: u.id, kind: "STAY", channel: args.channel, checkIn: dates[0], checkOut: addDays(dates.at(-1)!, 1) });
    const cells = dates.map((d): HeatCell => {
      const r = restrictionsOn(config, d);
      const base = { date: d, season: seasonFor(config, d)?.name ?? null, override: config.overrides[d]?.reason ?? null, minNights: r.minNights, closedToArrival: r.closedToArrival };
      if (!config.rate) return { ...base, ratePaise: null, basePaise: null, error: "No rate set" };
      const lead = Math.max(0, nightsBetween(today, d));
      return { ...base, ratePaise: priceNight(config, d, { nights: 1, leadDays: lead }).ratePaise, basePaise: config.rate.basePaise };
    });
    rows.push({ unitId: u.id, name: u.name, kind: u.kind, parentUnitId: u.parentUnitId, basePaise: config.rate?.basePaise ?? null, cells });
  }
  return { dates, rows, today };
});

export const PreviewInput = z.object({
  unitId: z.string().uuid(),
  checkIn: date,
  checkOut: date,
  adults: z.coerce.number().int().min(1).max(100),
  childAges: z.array(z.number().int().min(0).max(17)).default([]),
  pets: z.coerce.number().int().min(0).max(10).default(0),
  channel: z.enum(["DIRECT", "OTA", "CORPORATE"]).default("DIRECT"),
  mealPlan: z.preprocess(blank, z.string().max(10).optional()),
  promoCode: z.preprocess(blank, z.string().trim().max(40).optional()),
  asGuest: z.boolean().default(true),
});

/** "What would a guest pay?" Owner and Manager. Nothing is saved. */
export const previewQuote = defineOp(READ, async ({ db, actor }, raw: z.input<typeof PreviewInput>) => {
  const v = PreviewInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  const priced = await priceStay(db, {
    propertyId, unitId: v.unitId, channel: v.channel, checkIn: v.checkIn, checkOut: v.checkOut, adults: v.adults, childAges: v.childAges, pets: v.pets,
    mealPlanCode: v.mealPlan ?? null, promoCode: v.promoCode ?? null, actor: v.asGuest ? "guest" : roleForPricing(actor),
  });
  return { quote: priced.quote, ruleVersion: priced.ruleVersion };
});


// ── week-by-week planner (per villa) ──────────────────────────────────────

/** Monday of the week containing `d` (YYYY-MM-DD). */
export function mondayOf(d: string) {
  const wd = weekday(d); // 0 = Sun
  return addDays(d, wd === 0 ? -6 : 1 - wd);
}
const weekSource = (unitId: string, monday: string) => `week:${unitId}:${monday}`;
/** Week changes win over holidays and seasons for the nights they cover (the Owner chose them for that week). */
export const WEEK_PRIORITY = 9;

/**
 * The next weeks for one villa: what a night costs on weekdays and at the weekend (after
 * seasons and the week's own change, before demand rules and GST), which seasons touch the
 * week, and the week change set here, if any.
 */
export const weekPlanner = defineOp(READ, async ({ db }, unitId: string | null, fromRaw?: string, weeks: number = 26) => {
  const propertyId = await currentPropertyId(db);
  const p = await loadProperty(db, propertyId);
  const today = todayLocal(p.timezone);
  const units = await db.unit.findMany({ where: { propertyId, isActive: true }, select: { id: true, name: true }, orderBy: { sortOrder: "asc" } });
  if (!units.length) return { units, unit: null, rows: [], from: mondayOf(today), weeks: 0 };
  const unit = units.find((u) => u.id === unitId) ?? units[0];
  let from = mondayOf(today);
  if (fromRaw) { try { assertDate(fromRaw); from = mondayOf(fromRaw); } catch { /* keep this week */ } }
  const n = Math.min(Math.max(weeks, 1), 52);
  const end = addDays(from, n * 7);
  const { config } = await loadPricingConfig(db, { propertyId, unitId: unit.id, kind: "STAY", channel: "DIRECT", checkIn: from, checkOut: end });
  const own = await db.season.findMany({ where: { propertyId, unitId: unit.id, source: { startsWith: `week:${unit.id}:` } }, select: { id: true, source: true, adjustType: true, adjustValue: true, minNights: true, isActive: true } });
  const ownBy = new Map(own.map((s) => [s.source.split(":")[2], s]));
  const rows = [];
  for (let w = 0; w < n; w++) {
    const monday = addDays(from, w * 7);
    const nights = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
    const priced = nights.map((d) => {
      if (!config.rate) return { date: d, paise: null as number | null, season: null as string | null };
      // the night's price from rates and seasons only (no lead-time, occupancy or length-of-stay rules)
      const s = seasonFor(config, d);
      const r = priceNight({ ...config, rules: [], occupancy: {} }, d, { nights: 1, leadDays: 365 });
      return { date: d, paise: r.ratePaise, season: s?.name ?? null };
    });
    const isWeekend = (d: string) => [5, 6].includes(weekday(d)); // Fri and Sat nights
    const span = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? { min: Math.min(...v), max: Math.max(...v) } : null; };
    rows.push({
      monday, sunday: addDays(monday, 6), past: addDays(monday, 6) < today,
      weekdays: span(priced.filter((x) => !isWeekend(x.date)).map((x) => x.paise)),
      weekend: span(priced.filter((x) => isWeekend(x.date)).map((x) => x.paise)),
      seasons: [...new Set(priced.map((x) => x.season).filter((x): x is string => !!x && !x.startsWith("Week of")))],
      change: ownBy.get(monday) ?? null,
    });
  }
  return { units, unit, rows, from, weeks: n, base: config.rate ? { weekday: config.rate.basePaise, fri: config.rate.friPaise, sat: config.rate.satPaise, floor: config.rate.floorPaise, ceiling: config.rate.ceilingPaise } : null };
});

export const WeekChangeInput = z.object({
  unitIds: z.array(z.string().uuid()).min(1, "Choose a villa"),
  mondays: z.array(date).min(1, "Tick at least one week").max(52),
  mode: z.enum(["set", "clear"]),
  adjustType: z.enum(["PERCENT", "AMOUNT", "FIXED"]).default("PERCENT"),
  value: z.string().trim().default(""),
  minNights: z.preprocess(blank, z.coerce.number().int().min(1).max(14).optional()),
});

/** Sets (or removes) a price change for whole weeks, for one or more villas. One season row per villa per week. */
export const applyWeekChange = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof WeekChangeInput>) => {
  const a = staffMember(actor);
  const v = WeekChangeInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  const units = await db.unit.findMany({ where: { propertyId, id: { in: v.unitIds } }, select: { id: true, name: true } });
  if (units.length !== new Set(v.unitIds).size) throw new InvalidRequest("Choose a villa from the list");
  const mondays = [...new Set(v.mondays.map(mondayOf))].sort();
  let adjustValue = 0;
  if (v.mode === "set") {
    if (!v.value) throw new InvalidRequest("Enter the change, e.g. 20 for +20% or -1000 for ₹1,000 less a night");
    try { adjustValue = seasonValue(v.adjustType, v.value); } catch (e) { throw e instanceof InvalidRequest ? e : new InvalidRequest("Enter a percentage (20, -10) or rupees (2500, -1000)"); }
  }
  let changed = 0;
  for (const u of units) {
    for (const monday of mondays) {
      const source = weekSource(u.id, monday);
      const before = await db.season.findFirst({ where: { propertyId, source } });
      if (v.mode === "clear") {
        if (before) { await db.season.delete({ where: { id: before.id } }); changed++; }
        continue;
      }
      const data = {
        name: `Week of ${monday}`, kind: "SPECIAL" as const, startDate: new Date(`${monday}T00:00:00Z`), endDate: new Date(`${addDays(monday, 7)}T00:00:00Z`),
        unitId: u.id, adjustType: v.adjustType, adjustValue, priority: WEEK_PRIORITY, minNights: v.minNights ?? null, isActive: true, source, note: "Set in the week planner",
      };
      if (before) await db.season.update({ where: { id: before.id }, data, select: { id: true } });
      else await db.season.create({ data: { organizationId: a.organizationId, propertyId, ...data }, select: { id: true } });
      changed++;
    }
  }
  await audit(db, actor, { action: v.mode === "set" ? "pricing.weeks.set" : "pricing.weeks.clear", entityType: "Season", entityId: units[0].id, propertyId, after: { villas: units.map((u) => u.name), weeks: mondays, adjustType: v.adjustType, adjustValue, minNights: v.minNights ?? null } });
  return { changed, weeks: mondays.length, villas: units.length };
});
