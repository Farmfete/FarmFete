/**
 * The pricing engine: a pure function from (input, config) to a priced quote.
 *
 * No database access and no clock: the server loads the config and passes "today", so the
 * same snapshot always produces the same quote (stored with every hold, re-runnable later).
 *
 * Layers, in order, for each night's room rate:
 *   1  base rate per unit per booking type
 *   2  Fri / Sat / Sun rate
 *   3  season or special date (% / amount / fixed), or the owner's dated override (replaces 1–3)
 *   ·  channel rate plan (Direct / OTA / Corporate)
 *   4  occupancy uplift (share of inventory booked that night)
 *   5  lead time (last-minute / early-bird)
 *   6  length-of-stay discount (highest tier reached)
 *      → rounded to the rupee, then floor / ceiling (10)
 *   8  promo code      } booking-level discounts, spread over the nights pro rata; a night
 *   9  repeat guest    } never drops below the floor (10)
 *   7  extra adults / children / pets above base occupancy (flat per night, not discounted)
 *   ·  meals (per person per night, C9), add-ons, manual adjustment (needs a reason), GST
 */
import { addDays, assertDate, nightsBetween } from "@/lib/format/dates";
import { taxPaise } from "@/lib/format/money";
import { addOnTotalPaise, type AddOnPriceType } from "./addons";

// ───────────────────────────── types ─────────────────────────────

export type SalesChannel = "DIRECT" | "OTA" | "CORPORATE";
export type BookingKind = "STAY" | "DAY_EVENT";
export type TaxCategory = "ACCOMMODATION_WITH_MEALS" | "ACCOMMODATION_ROOM_ONLY" | "FOOD" | "EVENT" | "OTHER_SERVICE" | "EXEMPT";
export type ActorRole = "owner" | "manager" | "guest";

export type UnitRateCfg = {
  basePaise: number; friPaise?: number | null; satPaise?: number | null; sunPaise?: number | null;
  extraAdultPaise: number; extraChildPaise: number; petPaise: number;
  floorPaise?: number | null; ceilingPaise?: number | null;
};
export type SeasonCfg = {
  id: string; name: string; kind: string; startDate: string; endDate: string; unitId: string | null;
  adjustType: "PERCENT" | "AMOUNT" | "FIXED"; adjustValue: number; priority: number; minNights: number | null; isActive: boolean;
};
export type RuleCfg = {
  id: string; kind: "OCCUPANCY" | "LAST_MINUTE" | "EARLY_BIRD" | "LENGTH_OF_STAY" | "REPEAT_GUEST"; name: string;
  adjustBp: number; thresholdBp?: number | null; days?: number | null; minNights?: number | null;
  /** REPEAT_GUEST tier: from the guest's Nth stay (2 = second stay). */
  minStays?: number | null;
  channel?: SalesChannel | null; isActive: boolean;
};
export type StayRuleCfg = {
  id: string; name: string; unitId: string | null; startDate: string | null; endDate: string | null; weekdays: number[];
  minNights: number | null; closedToArrival: boolean; closedToDeparture: boolean; isActive: boolean;
};
export type PromoCfg = {
  code: string; type: "PERCENT" | "FLAT"; value: number; maxDiscountPaise: number | null;
  validFrom: string | null; validTo: string | null; stayFrom: string | null; stayTo: string | null;
  appliesToKind: BookingKind | null; maxUses: number | null; usesCount: number; minNights: number | null;
  channels: SalesChannel[]; isActive: boolean;
};
export type AgeBandCfg = { label: string; minAge: number; maxAge: number | null; ratePercentBp: number; countsTowardOccupancy: boolean };
export type MealPlanCfg = { code: string; name: string; meals: string[]; adultPricePaise: number; childPricePaise: number };
export type AddOnCfg = { id: string; name: string; priceType: AddOnPriceType; pricePaise: number; taxCategory: TaxCategory };
export type TaxRuleCfg = { category: TaxCategory; minUnitDayPaise: number | null; maxUnitDayPaise: number | null; rateBp: number };

export type PricingConfig = {
  unit: { id: string; name: string; kind: string; baseOccupancy: number; maxOccupancy: number; petsAllowed: boolean; isActive: boolean };
  rate: UnitRateCfg | null;
  ratePlan: { id: string | null; code: string; name: string; channel: SalesChannel; adjustBp: number };
  seasons: SeasonCfg[];
  overrides: Record<string, { ratePaise: number; reason: string }>;
  rules: RuleCfg[];
  stayRules: StayRuleCfg[];
  /** Leaf units booked / total per night (other bookings, live holds and channel stays). */
  occupancy: Record<string, { booked: number; total: number }>;
  ageBands: AgeBandCfg[];
  mealPlan: MealPlanCfg | null;
  addOns: AddOnCfg[];
  /** The promo looked up by the code the guest typed (null when no such code). */
  promo: PromoCfg | null;
  tax: { provisional: boolean; rules: TaxRuleCfg[] } | null;
  managerDiscountCapBp: number;
};

export type QuoteInput = {
  kind: BookingKind;
  checkIn: string;
  checkOut: string;
  adults: number;
  childAges: number[];
  pets: number;
  promoCode?: string | null;
  addOns?: { addOnId: string; quantity: number }[];
  /** @deprecated use priorStays; true = one earlier stay. */
  repeatGuest?: boolean;
  /** Completed stays this guest already had (the CRM counts them). */
  priorStays?: number;
  /** Negative = discount, positive = surcharge, on the room nights. Needs a reason. */
  manualAdjustment?: { amountPaise: number; reason: string } | null;
  /** Lets a hold go ahead despite a minimum-stay / closed-to-arrival rule. Needs a reason. */
  overrideReason?: string | null;
  actor: ActorRole;
  /** The property's local date when the quote is made. */
  today: string;
};

export type Step = { layer: number | "channel"; code: string; label: string; fromPaise: number; toPaise: number };

export type Night = {
  date: string;
  /** Room rate after layers 1–6, rounding and floor/ceiling: what the line shows. */
  roomPaise: number;
  /** After promo, repeat-guest and manual adjustment. */
  roomNetPaise: number;
  extrasPaise: number;
  mealsPaise: number;
  taxRateBp: number;
  steps: Step[];
};

export type LineKind = "ACCOMMODATION" | "EXTRA_ADULT" | "CHILD" | "PET" | "MEAL" | "EVENT_FEE" | "ADDON" | "DISCOUNT";
export type QuoteLine = {
  kind: LineKind;
  description: string;
  date?: string;
  quantity: number;
  unitPricePaise: number;
  amountPaise: number;
  taxCategory: TaxCategory;
  taxRateBp: number;
  taxPaise: number;
  code?: string;
  addOnId?: string;
  steps?: Step[];
};

export type Violation = { code: "MIN_STAY" | "CLOSED_TO_ARRIVAL" | "CLOSED_TO_DEPARTURE"; message: string; rule: string };
export type AppliedRule = { layer: number | "channel"; code: string; label: string; detail: string };

export type Quote = {
  kind: BookingKind;
  unitId: string;
  unitName: string;
  channel: SalesChannel;
  ratePlanCode: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: { adults: number; children: number; infants: number; pets: number; occupancy: number; extraAdults: number; extraChildren: number };
  nightly: Night[];
  lines: QuoteLine[];
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  taxPaise: number;
  totalPaise: number;
  taxes: { rateBp: number; taxablePaise: number; taxPaise: number }[];
  taxProvisional: boolean;
  rulesApplied: AppliedRule[];
  restrictions: Violation[];
  /** False when a restriction applies and nobody gave an override reason. */
  bookable: boolean;
  overridden: boolean;
  promo: { code: string; applied: boolean; reason?: string; discountPaise: number } | null;
  warnings: string[];
};

export class PricingError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = "PricingError";
  }
}

// ───────────────────────────── helpers ─────────────────────────────

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** amount × (1 + bp/10 000), half-up to the paisa. */
export function applyBp(amount: number, bp: number): number {
  return Math.floor((amount * (10_000 + bp) + 5_000) / 10_000);
}
const pct = (bp: number) => `${bp > 0 ? "+" : ""}${Number.isInteger(bp / 100) ? bp / 100 : (bp / 100).toFixed(2)}%`;
const rupees = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export const roundToRupee = (p: number) => Math.floor((p + 50) / 100) * 100;

/** Splits `total` across weights so the parts sum exactly to `total` (largest remainder). */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0 || total === 0) return weights.map(() => 0);
  const sign = Math.sign(total);
  const abs = Math.abs(total);
  const raw = weights.map((w) => (abs * w) / sum);
  const parts = raw.map(Math.floor);
  let rest = abs - parts.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    parts[i]++;
    rest--;
  }
  return parts.map((p) => p * sign);
}

const inRange = (d: string, start: string | null, endExcl: string | null) => (!start || d >= start) && (!endExcl || d < endExcl);
const appliesToUnit = (unitId: string | null, cfg: PricingConfig) => unitId === null || unitId === cfg.unit.id;
const channelOk = (r: { channel?: SalesChannel | null }, ch: SalesChannel) => !r.channel || r.channel === ch;

/** Best matching season for a night: highest priority, then the shortest span, then name. */
export function seasonFor(cfg: PricingConfig, date: string): SeasonCfg | null {
  const matches = cfg.seasons.filter((s) => s.isActive && appliesToUnit(s.unitId, cfg) && inRange(date, s.startDate, s.endDate));
  matches.sort((a, b) => b.priority - a.priority || nightsBetween(a.startDate, a.endDate) - nightsBetween(b.startDate, b.endDate) || a.name.localeCompare(b.name));
  return matches[0] ?? null;
}

function stayRulesOn(cfg: PricingConfig, date: string) {
  const wd = weekday(date);
  return cfg.stayRules.filter((r) => r.isActive && appliesToUnit(r.unitId, cfg) && inRange(date, r.startDate, r.endDate) && (r.weekdays.length === 0 || r.weekdays.includes(wd)));
}

export type GuestMix = { adultsEq: number; children: number; infants: number; occupancy: number };

/** Classifies children by age band: free infants, paying children, and children charged as adults. */
export function guestMix(adults: number, childAges: number[], bands: AgeBandCfg[]): GuestMix {
  let adultsEq = adults;
  let children = 0;
  let infants = 0;
  for (const age of childAges) {
    const band = bands.find((b) => age >= b.minAge && (b.maxAge === null || age <= b.maxAge));
    if (!band) throw new PricingError("AGE_BAND", `No age band covers age ${age}`);
    if (band.ratePercentBp >= 10_000) adultsEq++;
    else if (band.ratePercentBp === 0 && !band.countsTowardOccupancy) infants++;
    else children++;
  }
  const occupancy = adultsEq + children;
  return { adultsEq, children, infants, occupancy };
}

function taxRate(cfg: PricingConfig, category: TaxCategory, valuePaise: number): number {
  if (!cfg.tax || category === "EXEMPT") return 0;
  const r = cfg.tax.rules.find(
    (t) => t.category === category && (t.minUnitDayPaise === null || valuePaise >= t.minUnitDayPaise) && (t.maxUnitDayPaise === null || valuePaise <= t.maxUnitDayPaise),
  );
  return r?.rateBp ?? 0;
}

/** Why a promo can't be used, or null when it can. */
export function promoProblem(p: PromoCfg | null, code: string, input: QuoteInput, nights: number, channel: SalesChannel): string | null {
  if (!p || !p.isActive) return `“${code}” isn't a valid code`;
  if (p.validFrom && input.today < p.validFrom) return `“${code}” can be used from ${p.validFrom}`;
  if (p.validTo && input.today > p.validTo) return `“${code}” expired on ${p.validTo}`;
  if (p.stayFrom && input.checkIn < p.stayFrom) return `“${code}” is for stays from ${p.stayFrom}`;
  if (p.stayTo && addDays(input.checkOut, -1) > p.stayTo) return `“${code}” is for stays until ${p.stayTo}`;
  if (p.appliesToKind && p.appliesToKind !== input.kind) return `“${code}” doesn't apply to this booking type`;
  if (p.minNights && nights < p.minNights) return `“${code}” needs at least ${p.minNights} nights`;
  if (p.channels.length && !p.channels.includes(channel)) return `“${code}” isn't valid on this channel`;
  if (p.maxUses !== null && p.usesCount >= p.maxUses) return `“${code}” has been fully used`;
  return null;
}

/** Layers 1–3 only (base, weekday, season, or the owner's override): what a bulk "%" edit starts from. */
export function baseNightRate(cfg: PricingConfig, date: string): number {
  const steps = priceNight({ ...cfg, ratePlan: { ...cfg.ratePlan, adjustBp: 0 }, rules: [], rate: cfg.rate && { ...cfg.rate, floorPaise: null, ceilingPaise: null } }, date, { nights: 1, leadDays: 0 }).steps;
  return steps.filter((x) => x.layer === 1 || x.layer === 2 || x.layer === 3).at(-1)!.toPaise;
}

/** Stay rules in force on a date (for the pricing calendar). */
export function restrictionsOn(cfg: PricingConfig, date: string): { minNights: number; closedToArrival: boolean; closedToDeparture: boolean } {
  let minNights = 1;
  for (const x of cfg.seasons) if (x.isActive && x.minNights && appliesToUnit(x.unitId, cfg) && inRange(date, x.startDate, x.endDate)) minNights = Math.max(minNights, x.minNights);
  const rules = stayRulesOn(cfg, date);
  for (const r of rules) if (r.minNights) minNights = Math.max(minNights, r.minNights);
  return { minNights, closedToArrival: rules.some((r) => r.closedToArrival), closedToDeparture: rules.some((r) => r.closedToDeparture) };
}

// ───────────────────────────── one night ─────────────────────────────

/**
 * Layers 1–6 + channel + rounding + floor/ceiling for one night. Also used by the pricing
 * calendar heat-map (with nights = 1, so no length-of-stay tier).
 */
export function priceNight(cfg: PricingConfig, date: string, ctx: { nights: number; leadDays: number }): { ratePaise: number; steps: Step[] } {
  const rate = cfg.rate;
  if (!rate) throw new PricingError("NO_RATE", `No rate is set for ${cfg.unit.name}`);
  const steps: Step[] = [];
  const step = (layer: Step["layer"], code: string, label: string, from: number, to: number) => {
    steps.push({ layer, code, label, fromPaise: from, toPaise: to });
    return to;
  };
  let r = step(1, "BASE", "Base rate", 0, rate.basePaise);
  const override = cfg.overrides[date];
  if (override) {
    r = step(3, "OVERRIDE", `Owner's rate for this date (${override.reason})`, r, override.ratePaise);
  } else {
    const wd = weekday(date);
    const dow = wd === 5 ? rate.friPaise : wd === 6 ? rate.satPaise : wd === 0 ? rate.sunPaise : null;
    if (dow) r = step(2, "DAY_OF_WEEK", `${WEEKDAY[wd]} rate`, r, dow);
    const s = seasonFor(cfg, date);
    if (s) {
      const label = `${s.name} (${s.adjustType === "PERCENT" ? pct(s.adjustValue) : s.adjustType === "AMOUNT" ? `${s.adjustValue >= 0 ? "+" : "−"}${rupees(Math.abs(s.adjustValue))}` : `fixed ${rupees(s.adjustValue)}`})`;
      const to = s.adjustType === "PERCENT" ? applyBp(r, s.adjustValue) : s.adjustType === "AMOUNT" ? r + s.adjustValue : s.adjustValue;
      r = step(3, "SEASON", label, r, Math.max(0, to));
    }
  }
  if (cfg.ratePlan.adjustBp) r = step("channel", "CHANNEL", `${cfg.ratePlan.name} rate plan (${pct(cfg.ratePlan.adjustBp)})`, r, applyBp(r, cfg.ratePlan.adjustBp));

  const rules = cfg.rules.filter((x) => x.isActive && channelOk(x, cfg.ratePlan.channel));
  const occ = cfg.occupancy[date];
  for (const rule of rules.filter((x) => x.kind === "OCCUPANCY")) {
    if (occ && occ.total > 0 && rule.thresholdBp && occ.booked * 10_000 >= rule.thresholdBp * occ.total) {
      r = step(4, "OCCUPANCY", `${rule.name}: ${occ.booked} of ${occ.total} booked (${pct(rule.adjustBp)})`, r, applyBp(r, rule.adjustBp));
    }
  }
  for (const rule of rules.filter((x) => x.kind === "LAST_MINUTE" || x.kind === "EARLY_BIRD")) {
    const days = rule.days ?? 0;
    const hit = rule.kind === "LAST_MINUTE" ? ctx.leadDays < days : ctx.leadDays > days;
    if (hit) r = step(5, rule.kind, `${rule.name}: arriving in ${ctx.leadDays} day${ctx.leadDays === 1 ? "" : "s"} (${pct(rule.adjustBp)})`, r, applyBp(r, rule.adjustBp));
  }
  const tier = rules
    .filter((x) => x.kind === "LENGTH_OF_STAY" && (x.minNights ?? 0) <= ctx.nights)
    .sort((a, b) => (b.minNights ?? 0) - (a.minNights ?? 0))[0];
  if (tier) r = step(6, "LENGTH_OF_STAY", `${tier.name}: ${ctx.nights} nights (${pct(tier.adjustBp)})`, r, applyBp(r, tier.adjustBp));

  const rounded = roundToRupee(r);
  if (rounded !== r) r = step(6, "ROUND", "Rounded to the rupee", r, rounded);
  if (rate.floorPaise && r < rate.floorPaise) r = step(10, "FLOOR", `Floor ${rupees(rate.floorPaise)}`, r, rate.floorPaise);
  if (rate.ceilingPaise && r > rate.ceilingPaise) r = step(10, "CEILING", `Ceiling ${rupees(rate.ceilingPaise)}`, r, rate.ceilingPaise);
  return { ratePaise: r, steps };
}

// ───────────────────────────── the quote ─────────────────────────────

export function quotePrice(input: QuoteInput, cfg: PricingConfig): Quote {
  for (const d of [input.checkIn, input.checkOut, input.today]) {
    try { assertDate(d); } catch { throw new PricingError("BAD_DATE", `Not a date: ${d}`); }
  }
  const nights = nightsBetween(input.checkIn, input.checkOut);
  if (nights < 1) throw new PricingError("BAD_DATES", "Check-out must be after check-in");
  if (nights > 60) throw new PricingError("TOO_LONG", "Quotes are limited to 60 nights");
  if (input.checkIn < input.today) throw new PricingError("PAST", "Check-in is in the past");
  if (!cfg.unit.isActive) throw new PricingError("INACTIVE", `${cfg.unit.name} isn't open for bookings`);
  if (!Number.isInteger(input.adults) || input.adults < 1) throw new PricingError("GUESTS", "At least one adult is needed");
  if (!Number.isInteger(input.pets) || input.pets < 0) throw new PricingError("PETS", "Pets must be 0 or more");
  if (input.pets > 0 && !cfg.unit.petsAllowed) throw new PricingError("PETS", `${cfg.unit.name} doesn't allow pets`);
  const mix = guestMix(input.adults, input.childAges, cfg.ageBands);
  if (mix.occupancy > cfg.unit.maxOccupancy) {
    throw new PricingError("TOO_MANY_GUESTS", `${cfg.unit.name} sleeps up to ${cfg.unit.maxOccupancy}; this party counts as ${mix.occupancy}`);
  }
  const rate = cfg.rate;
  if (!rate) throw new PricingError("NO_RATE", `No ${input.kind === "STAY" ? "nightly" : "day-event"} rate is set for ${cfg.unit.name}`);
  const isStay = input.kind === "STAY";
  const reasonOk = (s?: string | null) => !!s && s.trim().length >= 5;

  const warnings: string[] = [];
  const dates = Array.from({ length: nights }, (_, i) => addDays(input.checkIn, i));
  const leadDays = nightsBetween(input.today, input.checkIn);

  // ── restrictions (minimum stay, closed to arrival/departure) ──
  const restrictions: Violation[] = [];
  if (isStay) {
    let need = 1;
    let needBy = "";
    for (const d of dates) {
      for (const s of cfg.seasons.filter((x) => x.isActive && x.minNights && appliesToUnit(x.unitId, cfg) && inRange(d, x.startDate, x.endDate))) {
        if (s.minNights! > need) { need = s.minNights!; needBy = s.name; }
      }
      for (const r of stayRulesOn(cfg, d)) if (r.minNights && r.minNights > need) { need = r.minNights; needBy = r.name; }
    }
    if (nights < need) restrictions.push({ code: "MIN_STAY", rule: needBy, message: `${needBy}: minimum stay ${need} nights` });
    for (const r of stayRulesOn(cfg, input.checkIn).filter((x) => x.closedToArrival)) {
      restrictions.push({ code: "CLOSED_TO_ARRIVAL", rule: r.name, message: `${r.name}: no check-ins on ${WEEKDAY[weekday(input.checkIn)]} ${input.checkIn}` });
    }
    for (const r of stayRulesOn(cfg, input.checkOut).filter((x) => x.closedToDeparture)) {
      restrictions.push({ code: "CLOSED_TO_DEPARTURE", rule: r.name, message: `${r.name}: no check-outs on ${WEEKDAY[weekday(input.checkOut)]} ${input.checkOut}` });
    }
  }
  const overridden = restrictions.length > 0 && reasonOk(input.overrideReason);
  if (restrictions.length && input.overrideReason && !overridden) throw new PricingError("REASON", "Give a reason (5+ characters) to override a stay rule");
  if (overridden && input.actor === "guest") throw new PricingError("OVERRIDE", "Stay rules can only be overridden by staff");

  // ── layers 1–6, 10: room rate per night ──
  const nightly = dates.map((date) => {
    const { ratePaise, steps } = priceNight(cfg, date, { nights: isStay ? nights : 1, leadDays });
    return { date, roomPaise: ratePaise, roomNetPaise: ratePaise, steps, extrasPaise: 0, mealsPaise: 0, taxRateBp: 0 } as Night;
  });
  const roomTotal = () => nightly.reduce((a, n) => a + n.roomNetPaise, 0);

  // Booking-level discount spread over the nights; a night never goes below the floor.
  const spread = (amount: number) => {
    const parts = allocate(amount, nightly.map((n) => n.roomNetPaise));
    let realised = 0;
    const perNight = nightly.map((n, i) => {
      const target = n.roomNetPaise - parts[i];
      const net = rate.floorPaise ? Math.max(target, Math.min(rate.floorPaise, n.roomNetPaise)) : Math.max(0, target);
      const d = n.roomNetPaise - net;
      n.roomNetPaise = net;
      realised += d;
      return d;
    });
    return { realised, perNight, limited: realised < amount };
  };

  const discounts: { code: string; layer: number; label: string; perNight: number[] }[] = [];
  const rulesApplied: AppliedRule[] = [];

  // ── layer 8: promo ──
  let promo: Quote["promo"] = null;
  const code = input.promoCode?.trim();
  if (code) {
    const problem = promoProblem(cfg.promo, code, input, nights, cfg.ratePlan.channel);
    if (problem) {
      promo = { code: code.toUpperCase(), applied: false, reason: problem, discountPaise: 0 };
      warnings.push(`Promo not applied: ${problem}`);
    } else {
      const p = cfg.promo!;
      let amount = p.type === "PERCENT" ? Math.floor((roomTotal() * p.value + 5_000) / 10_000) : Math.min(p.value, roomTotal());
      if (p.maxDiscountPaise !== null) amount = Math.min(amount, p.maxDiscountPaise);
      const { realised, perNight, limited } = spread(amount);
      const label = `Promo ${p.code.toUpperCase()} (${p.type === "PERCENT" ? `${p.value / 100}% off` : `${rupees(p.value)} off`})`;
      discounts.push({ code: "PROMO", layer: 8, label, perNight });
      promo = { code: p.code.toUpperCase(), applied: true, discountPaise: realised };
      rulesApplied.push({ layer: 8, code: "PROMO", label, detail: `−${rupees(realised)}${limited ? " (limited by the floor)" : ""}` });
      if (limited) warnings.push(`${label} was limited by the floor price`);
    }
  }

  // ── layer 9: repeat guest — the highest tier this stay reaches (this is stay N = prior + 1) ──
  const stayNo = (input.priorStays ?? (input.repeatGuest ? 1 : 0)) + 1;
  const repeat = stayNo >= 2
    ? cfg.rules
        .filter((r) => r.kind === "REPEAT_GUEST" && r.isActive && channelOk(r, cfg.ratePlan.channel) && (r.minStays ?? 2) <= stayNo)
        .sort((a, b) => (b.minStays ?? 2) - (a.minStays ?? 2) || a.adjustBp - b.adjustBp)[0]
    : undefined;
  if (repeat && repeat.adjustBp < 0) {
    const amount = Math.floor((roomTotal() * -repeat.adjustBp + 5_000) / 10_000);
    const { realised, perNight, limited } = spread(amount);
    const label = `${repeat.name} (${pct(repeat.adjustBp)}, stay no. ${stayNo})`;
    discounts.push({ code: "REPEAT_GUEST", layer: 9, label, perNight });
    rulesApplied.push({ layer: 9, code: "REPEAT_GUEST", label, detail: `−${rupees(realised)}${limited ? " (limited by the floor)" : ""}` });
  }

  // ── layer 7: extra guests above base occupancy ──
  const baseLeft = Math.max(0, cfg.unit.baseOccupancy - mix.adultsEq);
  const extraAdults = Math.max(0, mix.adultsEq - cfg.unit.baseOccupancy);
  const extraChildren = Math.max(0, mix.children - baseLeft);
  const extrasPerNight = extraAdults * rate.extraAdultPaise + extraChildren * rate.extraChildPaise + input.pets * rate.petPaise;
  for (const n of nightly) n.extrasPaise = extrasPerNight;

  // ── meals (per person per night; infants eat free) ──
  const meal = isStay && cfg.mealPlan && cfg.mealPlan.meals.length ? cfg.mealPlan : null;
  const mealPerNight = meal ? mix.adultsEq * meal.adultPricePaise + mix.children * meal.childPricePaise : 0;
  for (const n of nightly) n.mealsPaise = mealPerNight;

  // ── manual adjustment (staff only, with a reason; managers within their cap) ──
  const manual = input.manualAdjustment && input.manualAdjustment.amountPaise !== 0 ? input.manualAdjustment : null;
  if (manual) {
    if (input.actor === "guest") throw new PricingError("ADJUST", "Only staff can adjust a price");
    if (!reasonOk(manual.reason)) throw new PricingError("REASON", "A manual price change needs a reason (5+ characters)");
    if (!Number.isInteger(manual.amountPaise)) throw new PricingError("ADJUST", "Adjustment must be whole paise");
    const before = roomTotal() + nightly.reduce((a, n) => a + n.extrasPaise + n.mealsPaise, 0);
    if (manual.amountPaise < 0) {
      const cap = Math.floor((before * cfg.managerDiscountCapBp) / 10_000);
      if (input.actor === "manager" && -manual.amountPaise > cap) {
        throw new PricingError("CAP", `Managers can discount up to ${cfg.managerDiscountCapBp / 100}% (${rupees(cap)}) on this stay; ask the owner for more`);
      }
      if (-manual.amountPaise > roomTotal()) throw new PricingError("ADJUST", "The discount is larger than the room charges");
    }
    const parts = allocate(-manual.amountPaise, nightly.map((n) => n.roomNetPaise || 1));
    nightly.forEach((n, i) => { n.roomNetPaise -= parts[i]; });
    discounts.push({ code: "MANUAL", layer: 0, label: `Manual ${manual.amountPaise < 0 ? "discount" : "adjustment"}: ${manual.reason.trim()}`, perNight: parts });
    rulesApplied.push({ layer: 0, code: "MANUAL", label: "Manual adjustment", detail: `${manual.amountPaise < 0 ? "−" : "+"}${rupees(Math.abs(manual.amountPaise))}: ${manual.reason.trim()}` });
  }

  // ── tax rate per night: value of the unit per day decides the slab (provisional, Q5) ──
  const accCategory: TaxCategory = !isStay ? "EVENT" : meal ? "ACCOMMODATION_WITH_MEALS" : "ACCOMMODATION_ROOM_ONLY";
  for (const n of nightly) n.taxRateBp = taxRate(cfg, accCategory, n.roomNetPaise + n.extrasPaise);
  if (!cfg.tax) warnings.push("No tax profile is set up: GST is not included");
  else if (cfg.tax.provisional) warnings.push("GST is provisional until the CA signs off the tax profile");

  // ── lines ──
  const lines: QuoteLine[] = [];
  const line = (l: Omit<QuoteLine, "taxPaise">) => lines.push({ ...l, taxPaise: taxPaise(l.amountPaise, l.taxRateBp) });
  const unitWord = isStay ? "night" : "day";
  const fmtDate = (d: string) => `${WEEKDAY[weekday(d)]} ${Number(d.slice(8))} ${new Date(`${d}T00:00:00Z`).toLocaleString("en-IN", { month: "short", timeZone: "UTC" })}`;
  for (const n of nightly) {
    line({
      kind: isStay ? "ACCOMMODATION" : "EVENT_FEE", description: `${cfg.unit.name} · ${fmtDate(n.date)}`, date: n.date, quantity: 1,
      unitPricePaise: n.roomPaise, amountPaise: n.roomPaise, taxCategory: accCategory, taxRateBp: n.taxRateBp, steps: n.steps,
    });
  }
  /** One line per tax rate, so a booking straddling the ₹7,500 slab taxes each night correctly. */
  const perRate = (kind: LineKind, describe: (count: number) => string, perNightPaise: (n: Night) => number, unitPrice: number, code?: string) => {
    const groups = new Map<number, Night[]>();
    for (const n of nightly) if (perNightPaise(n) !== 0) groups.set(n.taxRateBp, [...(groups.get(n.taxRateBp) ?? []), n]);
    for (const [rateBp, ns] of groups) {
      line({
        kind, description: describe(ns.length), quantity: ns.length, unitPricePaise: unitPrice, code,
        amountPaise: ns.reduce((a, n) => a + perNightPaise(n), 0), taxCategory: accCategory, taxRateBp: rateBp,
      });
    }
  };
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (extraAdults) perRate("EXTRA_ADULT", (c) => `Extra adult × ${extraAdults} · ${plural(c, unitWord)}`, () => extraAdults * rate.extraAdultPaise, extraAdults * rate.extraAdultPaise, "EXTRA_GUESTS");
  if (extraChildren) perRate("CHILD", (c) => `Extra child × ${extraChildren} · ${plural(c, unitWord)}`, () => extraChildren * rate.extraChildPaise, extraChildren * rate.extraChildPaise, "EXTRA_GUESTS");
  if (input.pets) perRate("PET", (c) => `Pet × ${input.pets} · ${plural(c, unitWord)}`, () => input.pets * rate.petPaise, input.pets * rate.petPaise, "EXTRA_GUESTS");
  if (meal && mealPerNight) {
    const who = [`${mix.adultsEq} × ${rupees(meal.adultPricePaise)}`, mix.children ? `${mix.children} child × ${rupees(meal.childPricePaise)}` : null].filter(Boolean).join(" + ");
    perRate("MEAL", (c) => `Meals: ${meal.name} (${who}) · ${plural(c, "night")}`, (n) => n.mealsPaise, mealPerNight, "MEALS");
  }
  for (const d of discounts) {
    const groups = new Map<number, number>();
    nightly.forEach((n, i) => { if (d.perNight[i]) groups.set(n.taxRateBp, (groups.get(n.taxRateBp) ?? 0) + d.perNight[i]); });
    for (const [rateBp, amount] of groups) {
      line({ kind: "DISCOUNT", description: d.label, quantity: 1, unitPricePaise: -amount, amountPaise: -amount, taxCategory: accCategory, taxRateBp: rateBp, code: d.code });
    }
  }
  for (const req of input.addOns ?? []) {
    const a = cfg.addOns.find((x) => x.id === req.addOnId);
    if (!a) throw new PricingError("ADDON", "That add-on isn't available");
    if (!Number.isInteger(req.quantity) || req.quantity < 1 || req.quantity > 50) throw new PricingError("ADDON", `${a.name}: quantity must be 1–50`);
    const amount = addOnTotalPaise(a, { guests: mix.adultsEq + mix.children, nights, quantity: req.quantity });
    const r = a.taxCategory.startsWith("ACCOMMODATION") ? nightly[0].taxRateBp : taxRate(cfg, a.taxCategory, amount);
    line({ kind: "ADDON", description: `${a.name}${req.quantity > 1 ? ` × ${req.quantity}` : ""}`, quantity: req.quantity, unitPricePaise: Math.round(amount / req.quantity), amountPaise: amount, taxCategory: a.taxCategory, taxRateBp: r, addOnId: a.id, code: "ADDON" });
  }

  // ── totals ──
  const subtotalPaise = lines.filter((l) => l.kind !== "DISCOUNT").reduce((a, l) => a + l.amountPaise, 0);
  const discountPaise = lines.filter((l) => l.kind === "DISCOUNT").reduce((a, l) => a - l.amountPaise, 0);
  const taxablePaise = subtotalPaise - discountPaise;
  const tax = lines.reduce((a, l) => a + l.taxPaise, 0);
  const byRate = new Map<number, { rateBp: number; taxablePaise: number; taxPaise: number }>();
  for (const l of lines) {
    const g = byRate.get(l.taxRateBp) ?? { rateBp: l.taxRateBp, taxablePaise: 0, taxPaise: 0 };
    g.taxablePaise += l.amountPaise;
    g.taxPaise += l.taxPaise;
    byRate.set(l.taxRateBp, g);
  }

  // ── what was applied, in layer order ──
  const seen = new Map<string, { s: Step; dates: string[] }>();
  for (const n of nightly) {
    for (const s of n.steps) {
      if (s.code === "BASE" || s.code === "ROUND") continue;
      const key = `${s.code}|${s.label}`;
      const e = seen.get(key) ?? { s, dates: [] };
      e.dates.push(n.date);
      seen.set(key, e);
    }
  }
  const nightRules: AppliedRule[] = [...seen.values()].map(({ s, dates: ds }) => ({
    layer: s.layer, code: s.code, label: s.label, detail: ds.length === nights ? `every ${unitWord}` : ds.map(fmtDate).join(", "),
  }));
  if (extraAdults || extraChildren || input.pets) {
    nightRules.push({ layer: 7, code: "EXTRA_GUESTS", label: "Extra guests above base occupancy", detail: [extraAdults && `${extraAdults} adult`, extraChildren && `${extraChildren} child`, input.pets && `${input.pets} pet`].filter(Boolean).join(", ") });
  }
  const order = (r: AppliedRule) => (r.layer === "channel" ? 3.5 : r.layer === 0 ? 11 : r.layer);
  const allRules = [...nightRules, ...rulesApplied].sort((a, b) => order(a) - order(b));
  if (overridden) allRules.push({ layer: 0, code: "OVERRIDE_RESTRICTION", label: "Stay rule overridden", detail: input.overrideReason!.trim() });

  return {
    kind: input.kind, unitId: cfg.unit.id, unitName: cfg.unit.name, channel: cfg.ratePlan.channel, ratePlanCode: cfg.ratePlan.code,
    checkIn: input.checkIn, checkOut: input.checkOut, nights,
    guests: { adults: input.adults, children: input.childAges.length - mix.infants, infants: mix.infants, pets: input.pets, occupancy: mix.occupancy, extraAdults, extraChildren },
    nightly, lines, subtotalPaise, discountPaise, taxablePaise, taxPaise: tax, totalPaise: taxablePaise + tax,
    taxes: [...byRate.values()].filter((g) => g.taxablePaise !== 0).sort((a, b) => a.rateBp - b.rateBp),
    taxProvisional: !cfg.tax || cfg.tax.provisional,
    rulesApplied: allRules, restrictions, bookable: restrictions.length === 0 || overridden, overridden, promo, warnings,
  };
}
