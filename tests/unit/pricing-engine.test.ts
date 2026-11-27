import { describe, expect, it } from "vitest";
import {
  allocate, applyBp, guestMix, PricingError, priceNight, quotePrice, roundToRupee, seasonFor,
  type PricingConfig, type QuoteInput, type RuleCfg, type SeasonCfg, type StayRuleCfg, type PromoCfg,
} from "@/lib/pricing/engine";
import { INDIAN_HOLIDAYS_2026_2027 } from "@/lib/pricing/holidays";
import { addDays, nightsBetween } from "@/lib/format/dates";

// Calendar used throughout: Mon 15 Feb 2027 … Fri 19, Sat 20, Sun 21 Feb 2027. "Today" is Mon 1 Feb 2027.
const TODAY = "2027-02-01";
const MON = "2027-02-15";
const FRI = "2027-02-19";
const SAT = "2027-02-20";
const SUN = "2027-02-21";

function cfg(over: Partial<PricingConfig> = {}): PricingConfig {
  return {
    unit: { id: "u1", name: "The Nest", kind: "COTTAGE", baseOccupancy: 2, maxOccupancy: 5, petsAllowed: true, isActive: true },
    rate: { basePaise: 1_000_000, friPaise: 1_100_000, satPaise: 1_200_000, sunPaise: null, extraAdultPaise: 150_000, extraChildPaise: 75_000, petPaise: 50_000, floorPaise: 700_000, ceilingPaise: 2_000_000 },
    ratePlan: { id: "rp-direct", code: "DIRECT", name: "Direct", channel: "DIRECT", adjustBp: 0 },
    seasons: [],
    overrides: {},
    rules: [],
    stayRules: [],
    occupancy: {},
    ageBands: [
      { label: "Under 5 (free)", minAge: 0, maxAge: 4, ratePercentBp: 0, countsTowardOccupancy: false },
      { label: "5 to 9 (half)", minAge: 5, maxAge: 9, ratePercentBp: 5000, countsTowardOccupancy: true },
      { label: "10+ (adult)", minAge: 10, maxAge: null, ratePercentBp: 10000, countsTowardOccupancy: true },
    ],
    mealPlan: null,
    addOns: [],
    promo: null,
    tax: {
      provisional: true,
      rules: [
        { category: "ACCOMMODATION_ROOM_ONLY", minUnitDayPaise: null, maxUnitDayPaise: 750_000, rateBp: 500 },
        { category: "ACCOMMODATION_ROOM_ONLY", minUnitDayPaise: 750_001, maxUnitDayPaise: null, rateBp: 1800 },
        { category: "ACCOMMODATION_WITH_MEALS", minUnitDayPaise: null, maxUnitDayPaise: 750_000, rateBp: 500 },
        { category: "ACCOMMODATION_WITH_MEALS", minUnitDayPaise: 750_001, maxUnitDayPaise: null, rateBp: 1800 },
        { category: "FOOD", minUnitDayPaise: null, maxUnitDayPaise: null, rateBp: 500 },
        { category: "OTHER_SERVICE", minUnitDayPaise: null, maxUnitDayPaise: null, rateBp: 1800 },
        { category: "EVENT", minUnitDayPaise: null, maxUnitDayPaise: null, rateBp: 1800 },
      ],
    },
    managerDiscountCapBp: 1000,
    ...over,
  };
}
const input = (over: Partial<QuoteInput> = {}): QuoteInput => ({
  kind: "STAY", checkIn: MON, checkOut: addDays(MON, 1), adults: 2, childAges: [], pets: 0, actor: "owner", today: TODAY, ...over,
});
const season = (over: Partial<SeasonCfg>): SeasonCfg => ({
  id: over.name ?? "s", name: "Season", kind: "PEAK", startDate: MON, endDate: addDays(MON, 30), unitId: null,
  adjustType: "PERCENT", adjustValue: 2000, priority: 0, minNights: null, isActive: true, ...over,
});
const rule = (over: Partial<RuleCfg> & Pick<RuleCfg, "kind">): RuleCfg => ({ id: over.kind, name: over.kind, adjustBp: 0, isActive: true, ...over });
const stayRule = (over: Partial<StayRuleCfg>): StayRuleCfg => ({
  id: "sr", name: "Rule", unitId: null, startDate: null, endDate: null, weekdays: [], minNights: null, closedToArrival: false, closedToDeparture: false, isActive: true, ...over,
});
const promo = (over: Partial<PromoCfg> = {}): PromoCfg => ({
  code: "WELCOME10", type: "PERCENT", value: 1000, maxDiscountPaise: null, validFrom: null, validTo: null, stayFrom: null, stayTo: null,
  appliesToKind: null, maxUses: null, usesCount: 0, minNights: null, channels: [], isActive: true, ...over,
});
const rooms = (q: ReturnType<typeof quotePrice>) => q.nightly.map((n) => n.roomPaise);
const codes = (q: ReturnType<typeof quotePrice>) => q.rulesApplied.map((r) => r.code);

describe("helpers", () => {
  it("applyBp rounds half-up to the paisa", () => {
    expect(applyBp(1_000_000, 2000)).toBe(1_200_000);
    expect(applyBp(333, 5000)).toBe(500); // 499.5 → 500
    expect(applyBp(1_000_000, -1000)).toBe(900_000);
  });
  it("roundToRupee rounds half-up", () => {
    expect(roundToRupee(1_234_549)).toBe(1_234_500);
    expect(roundToRupee(1_234_550)).toBe(1_234_600);
  });
  it("allocate always sums exactly and keeps the sign", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(-100, [1, 1, 1]).reduce((a, b) => a + b)).toBe(-100);
    expect(allocate(1001, [3_000, 7_000])).toEqual([300, 701]);
    expect(allocate(50, [0, 0])).toEqual([0, 0]);
  });
});

describe("layer 1: base rate per unit per booking type", () => {
  it("prices a weekday night at the base rate, +GST", () => {
    const q = quotePrice(input(), cfg());
    expect(rooms(q)).toEqual([1_000_000]);
    expect(q.subtotalPaise).toBe(1_000_000);
    expect(q.taxPaise).toBe(180_000); // ₹10,000 per unit per day > ₹7,500 → 18%
    expect(q.totalPaise).toBe(1_180_000);
    expect(q.lines[0]).toMatchObject({ kind: "ACCOMMODATION", description: "The Nest · Mon 15 Feb", taxRateBp: 1800 });
  });

  it("day events use the unit's day-event rate and the EVENT tax category", () => {
    const q = quotePrice(input({ kind: "DAY_EVENT" }), cfg({ rate: { ...cfg().rate!, basePaise: 3_000_000, friPaise: null, satPaise: null, floorPaise: null, ceilingPaise: null } }));
    expect(q.lines[0]).toMatchObject({ kind: "EVENT_FEE", amountPaise: 3_000_000, taxCategory: "EVENT", taxRateBp: 1800 });
  });

  it("refuses when no rate is set", () => {
    expect(() => quotePrice(input(), cfg({ rate: null }))).toThrow(/No nightly rate/);
  });
});

describe("layer 2: Fri / Sat / Sun rates", () => {
  it("uses the weekday rate when set and the base when not", () => {
    const q = quotePrice(input({ checkIn: FRI, checkOut: addDays(SUN, 1) }), cfg());
    expect(rooms(q)).toEqual([1_100_000, 1_200_000, 1_000_000]); // Fri, Sat, Sun (no Sunday rate)
    expect(q.rulesApplied.find((r) => r.label === "Sat rate")?.detail).toBe("Sat 20 Feb");
  });
});

describe("layer 3: seasons and special dates", () => {
  it("applies a percentage on top of the day-of-week rate", () => {
    const q = quotePrice(input({ checkIn: SAT, checkOut: SUN }), cfg({ seasons: [season({ name: "Peak", adjustValue: 2000 })] }));
    expect(rooms(q)).toEqual([1_440_000]); // 12,000 × 1.2
  });

  it("supports an absolute amount and a fixed nightly rate", () => {
    expect(rooms(quotePrice(input(), cfg({ seasons: [season({ adjustType: "AMOUNT", adjustValue: -100_000 })] })))).toEqual([900_000]);
    expect(rooms(quotePrice(input(), cfg({ seasons: [season({ adjustType: "FIXED", adjustValue: 1_500_000 })] })))).toEqual([1_500_000]);
  });

  it("only one season applies per night: highest priority, then the shortest span", () => {
    const peak = season({ name: "Peak", adjustValue: 2000, startDate: "2027-01-01", endDate: "2027-04-01" });
    const fest = season({ name: "Festival", adjustValue: 5000, startDate: MON, endDate: addDays(MON, 2) });
    expect(seasonFor(cfg({ seasons: [peak, fest] }), MON)?.name).toBe("Festival"); // shorter wins at equal priority
    expect(seasonFor(cfg({ seasons: [{ ...peak, priority: 1 }, fest] }), MON)?.name).toBe("Peak");
    expect(rooms(quotePrice(input(), cfg({ seasons: [peak, fest] })))).toEqual([1_500_000]); // not 1.2 × 1.5
  });

  it("ignores inactive seasons, other units' seasons and dates outside the range (end is exclusive)", () => {
    const seasons = [season({ isActive: false }), season({ unitId: "other" }), season({ startDate: addDays(MON, 1), endDate: addDays(MON, 3) }), season({ startDate: addDays(MON, -3), endDate: MON })];
    expect(rooms(quotePrice(input(), cfg({ seasons })))).toEqual([1_000_000]);
  });

  it("an owner's dated override replaces layers 1–3 but later layers still apply", () => {
    const q = quotePrice(
      input({ checkIn: SAT, checkOut: addDays(SAT, 2) }),
      cfg({ seasons: [season({ adjustValue: 5000 })], overrides: { [SAT]: { ratePaise: 900_000, reason: "Slow weekend" } }, rules: [rule({ kind: "LENGTH_OF_STAY", minNights: 2, adjustBp: -1000 })] }),
    );
    expect(rooms(q)).toEqual([810_000, 1_350_000]); // Sat: 9,000 − 10% · Sun: 10,000 × 1.5 − 10%
    expect(q.nightly[0].steps.map((s) => s.code)).toEqual(["BASE", "OVERRIDE", "LENGTH_OF_STAY"]);
  });
});

describe("channel rate plans", () => {
  it("OTA and corporate plans adjust on top of the season", () => {
    const q = quotePrice(input({ checkIn: SAT, checkOut: SUN }), cfg({ seasons: [season({ adjustValue: 2000 })], ratePlan: { id: "ota", code: "OTA", name: "OTA", channel: "OTA", adjustBp: 1800 } }));
    expect(rooms(q)).toEqual([1_699_200]); // 12,000 × 1.2 × 1.18
    expect(q.channel).toBe("OTA");
  });
});

describe("layer 4: occupancy", () => {
  const occ = rule({ kind: "OCCUPANCY", name: "High demand", thresholdBp: 4500, adjustBp: 1000 });
  it("raises the rate by 10% when 45% or more of inventory is booked that night", () => {
    expect(rooms(quotePrice(input(), cfg({ rules: [occ], occupancy: { [MON]: { booked: 2, total: 3 } } })))).toEqual([1_100_000]);
    expect(rooms(quotePrice(input(), cfg({ rules: [occ], occupancy: { [MON]: { booked: 1, total: 3 } } })))).toEqual([1_000_000]);
  });
  it("triggers at exactly the threshold", () => {
    expect(rooms(quotePrice(input(), cfg({ rules: [occ], occupancy: { [MON]: { booked: 9, total: 20 } } })))).toEqual([1_100_000]);
    expect(rooms(quotePrice(input(), cfg({ rules: [occ], occupancy: { [MON]: { booked: 8, total: 20 } } })))).toEqual([1_000_000]);
  });
  it("is evaluated night by night", () => {
    const q = quotePrice(input({ checkOut: addDays(MON, 2) }), cfg({ rules: [occ], occupancy: { [addDays(MON, 1)]: { booked: 3, total: 3 } } }));
    expect(rooms(q)).toEqual([1_000_000, 1_100_000]);
  });
});

describe("layer 5: lead time", () => {
  const rules = [rule({ kind: "LAST_MINUTE", name: "Last minute", days: 3, adjustBp: -1000 }), rule({ kind: "EARLY_BIRD", name: "Early bird", days: 60, adjustBp: -500 })];
  const at = (today: string) => rooms(quotePrice(input({ today }), cfg({ rules })))[0];
  it("last-minute applies to check-ins fewer than 3 days away", () => {
    expect(at(addDays(MON, -2))).toBe(900_000);
    expect(at(MON)).toBe(900_000); // same day
    expect(at(addDays(MON, -3))).toBe(1_000_000);
  });
  it("early-bird applies to check-ins more than 60 days away", () => {
    expect(at(addDays(MON, -61))).toBe(950_000);
    expect(at(addDays(MON, -60))).toBe(1_000_000);
  });
});

describe("layer 6: length of stay", () => {
  const rules = [rule({ kind: "LENGTH_OF_STAY", name: "2+ nights", minNights: 2, adjustBp: -500 }), rule({ kind: "LENGTH_OF_STAY", name: "4+ nights", minNights: 4, adjustBp: -1000 })];
  it("applies the highest tier reached, never both", () => {
    expect(rooms(quotePrice(input(), cfg({ rules })))).toEqual([1_000_000]);
    expect(rooms(quotePrice(input({ checkOut: addDays(MON, 2) }), cfg({ rules })))).toEqual([950_000, 950_000]);
    expect(rooms(quotePrice(input({ checkOut: addDays(MON, 4) }), cfg({ rules })))).toEqual([900_000, 900_000, 900_000, 900_000]);
    expect(rooms(quotePrice(input({ checkIn: addDays(FRI, -1), checkOut: addDays(FRI, 3) }), cfg({ rules })))).toEqual([900_000, 990_000, 1_080_000, 900_000]); // Thu, Fri, Sat, Sun
  });
  it("doesn't apply to day events", () => {
    const q = quotePrice(input({ kind: "DAY_EVENT", checkOut: addDays(MON, 2) }), cfg({ rules }));
    expect(codes(q)).not.toContain("LENGTH_OF_STAY");
  });
});

describe("layers in order", () => {
  it("stacks season → channel → occupancy → lead time → length of stay, then rounds", () => {
    const q = quotePrice(
      input({ checkIn: SAT, checkOut: addDays(SAT, 2), today: addDays(SAT, -1) }),
      cfg({
        seasons: [season({ adjustValue: 2000 })],
        ratePlan: { id: "ota", code: "OTA", name: "OTA", channel: "OTA", adjustBp: 1800 },
        occupancy: { [SAT]: { booked: 2, total: 3 } },
        rules: [rule({ kind: "OCCUPANCY", thresholdBp: 4500, adjustBp: 1000 }), rule({ kind: "LAST_MINUTE", days: 3, adjustBp: -1000 }), rule({ kind: "LENGTH_OF_STAY", minNights: 2, adjustBp: -500 })],
      }),
    );
    const sat = q.nightly[0].steps;
    expect(sat.map((s) => s.code)).toEqual(["BASE", "DAY_OF_WEEK", "SEASON", "CHANNEL", "OCCUPANCY", "LAST_MINUTE", "LENGTH_OF_STAY", "ROUND"]);
    // 12,000 → ×1.2 = 14,400 → ×1.18 = 16,992 → ×1.1 = 18,691.20 → ×0.9 = 16,822.08 → ×0.95 = 15,980.98 → ₹15,981
    expect(sat.map((s) => s.toPaise)).toEqual([1_000_000, 1_200_000, 1_440_000, 1_699_200, 1_869_120, 1_682_208, 1_598_098, 1_598_100]);
    expect(q.rulesApplied.map((r) => r.layer)).toEqual(["2", "3", "channel", "4", "5", "6"].map((l) => (l === "channel" ? l : Number(l))));
  });

  it("rules can be limited to one channel", () => {
    const rules = [rule({ kind: "LAST_MINUTE", days: 3, adjustBp: -1000, channel: "DIRECT" })];
    const ota = { id: "ota", code: "OTA", name: "OTA", channel: "OTA" as const, adjustBp: 0 };
    expect(rooms(quotePrice(input({ today: MON }), cfg({ rules })))).toEqual([900_000]);
    expect(rooms(quotePrice(input({ today: MON }), cfg({ rules, ratePlan: ota })))).toEqual([1_000_000]);
  });
});

describe("layer 10: floor and ceiling", () => {
  it("never prices a night below the floor or above the ceiling", () => {
    expect(rooms(quotePrice(input(), cfg({ seasons: [season({ adjustValue: -5000 })] })))).toEqual([700_000]);
    expect(rooms(quotePrice(input(), cfg({ seasons: [season({ adjustValue: 15000 })] })))).toEqual([2_000_000]);
    const q = quotePrice(input(), cfg({ seasons: [season({ adjustValue: -5000 })] }));
    expect(q.rulesApplied.map((r) => r.code)).toContain("FLOOR");
  });
});

describe("layer 7: extra guests above base occupancy", () => {
  it("charges extra adults, then extra paying children, per night; infants are free", () => {
    // base 2: 3 adults fill it → 1 extra adult; child 7 → extra child; child 3 → free infant; pet
    const q = quotePrice(input({ adults: 3, childAges: [7, 3], pets: 1, checkOut: addDays(MON, 2) }), cfg());
    expect(q.guests).toMatchObject({ adults: 3, children: 1, infants: 1, occupancy: 4, extraAdults: 1, extraChildren: 1, pets: 1 });
    const extra = (k: string) => q.lines.filter((l) => l.kind === k).reduce((a, l) => a + l.amountPaise, 0);
    expect(extra("EXTRA_ADULT")).toBe(2 * 150_000);
    expect(extra("CHILD")).toBe(2 * 75_000);
    expect(extra("PET")).toBe(2 * 50_000);
  });
  it("children inside base occupancy aren't charged; a child of 10+ counts as an adult", () => {
    expect(quotePrice(input({ adults: 1, childAges: [6] }), cfg()).guests).toMatchObject({ extraAdults: 0, extraChildren: 0 });
    expect(quotePrice(input({ adults: 2, childAges: [12] }), cfg()).guests).toMatchObject({ extraAdults: 1, extraChildren: 0 });
    expect(guestMix(2, [0, 4, 5, 9, 10], cfg().ageBands)).toEqual({ adultsEq: 3, children: 2, infants: 2, occupancy: 5 });
  });
  it("extras aren't touched by percentage rules or discounts", () => {
    const q = quotePrice(input({ adults: 3, promoCode: "WELCOME10" }), cfg({ seasons: [season({ adjustValue: 5000 })], promo: promo() }));
    expect(q.lines.find((l) => l.kind === "EXTRA_ADULT")?.amountPaise).toBe(150_000);
  });
  it("refuses parties above max occupancy, and pets where they aren't allowed", () => {
    expect(() => quotePrice(input({ adults: 4, childAges: [8, 6] }), cfg())).toThrow(/sleeps up to 5/);
    expect(quotePrice(input({ adults: 4, childAges: [1, 2] }), cfg()).guests.occupancy).toBe(4); // infants don't count
    expect(() => quotePrice(input({ pets: 1 }), cfg({ unit: { ...cfg().unit, petsAllowed: false } }))).toThrow(/doesn't allow pets/);
  });
});

describe("meals (per person per night)", () => {
  const map = { code: "MAP", name: "Breakfast + dinner", meals: ["BREAKFAST", "DINNER"], adultPricePaise: 110_000, childPricePaise: 55_000 };
  it("charges adults and paying children; infants eat free; taxed with the room", () => {
    const q = quotePrice(input({ childAges: [6, 2], checkOut: addDays(MON, 2) }), cfg({ mealPlan: map }));
    const meals = q.lines.filter((l) => l.kind === "MEAL");
    expect(meals).toHaveLength(1);
    expect(meals[0]).toMatchObject({ quantity: 2, amountPaise: 2 * (2 * 110_000 + 55_000), taxCategory: "ACCOMMODATION_WITH_MEALS", taxRateBp: 1800 });
    expect(q.lines[0].taxCategory).toBe("ACCOMMODATION_WITH_MEALS");
  });
  it("room-only plans add nothing", () => {
    const q = quotePrice(input(), cfg({ mealPlan: { ...map, code: "EP", meals: [] } }));
    expect(q.lines.some((l) => l.kind === "MEAL")).toBe(false);
    expect(q.lines[0].taxCategory).toBe("ACCOMMODATION_ROOM_ONLY");
  });
});

describe("layer 8: promo codes", () => {
  it("takes a percentage off the room nights only", () => {
    const q = quotePrice(input({ promoCode: "welcome10", checkOut: addDays(MON, 2), adults: 3 }), cfg({ promo: promo() }));
    expect(q.promo).toEqual({ code: "WELCOME10", applied: true, discountPaise: 200_000 });
    expect(q.discountPaise).toBe(200_000);
    expect(q.subtotalPaise).toBe(2_000_000 + 2 * 150_000);
  });
  it("a flat promo is spread over the nights; a cap limits a percentage promo", () => {
    const flat = quotePrice(input({ promoCode: "FLAT", checkOut: addDays(MON, 3) }), cfg({ promo: promo({ code: "FLAT", type: "FLAT", value: 100_000 }) }));
    expect(flat.discountPaise).toBe(100_000);
    expect(flat.nightly.map((n) => n.roomNetPaise)).toEqual([966_666, 966_667, 966_667]);
    const capped = quotePrice(input({ promoCode: "WELCOME10" }), cfg({ promo: promo({ maxDiscountPaise: 50_000 }) }));
    expect(capped.discountPaise).toBe(50_000);
  });
  it("a promo can't push a night below the floor", () => {
    const q = quotePrice(input({ promoCode: "BIG" }), cfg({ promo: promo({ code: "BIG", value: 5000 }) }));
    expect(q.nightly[0].roomNetPaise).toBe(700_000);
    expect(q.discountPaise).toBe(300_000);
    expect(q.warnings.join()).toMatch(/limited by the floor/);
  });
  it.each([
    ["unknown code", { promo: null }, {}, /isn't a valid code/],
    ["inactive", { promo: promo({ isActive: false }) }, {}, /isn't a valid code/],
    ["not yet valid", { promo: promo({ validFrom: "2027-02-10" }) }, {}, /can be used from/],
    ["expired", { promo: promo({ validTo: "2027-01-31" }) }, {}, /expired/],
    ["stay window", { promo: promo({ stayTo: MON }) }, { checkOut: addDays(MON, 2) }, /stays until/],
    ["minimum nights", { promo: promo({ minNights: 2 }) }, {}, /at least 2 nights/],
    ["channel", { promo: promo({ channels: ["OTA"] }) }, {}, /this channel/],
    ["usage limit", { promo: promo({ maxUses: 5, usesCount: 5 }) }, {}, /fully used/],
    ["booking type", { promo: promo({ appliesToKind: "DAY_EVENT" }) }, {}, /booking type/],
  ] as const)("is refused when %s, and the quote is priced without it", (_n, c, i, msg) => {
    const q = quotePrice(input({ promoCode: "WELCOME10", ...i }), cfg(c as Partial<PricingConfig>));
    expect(q.promo?.applied).toBe(false);
    expect(q.promo?.reason).toMatch(msg);
    expect(q.discountPaise).toBe(0);
    expect(q.warnings.join()).toMatch(msg);
  });
});

describe("layer 9: repeat guest (hook)", () => {
  const repeat = rule({ kind: "REPEAT_GUEST", name: "Welcome back", adjustBp: -500 });
  it("applies only when the CRM marks the guest as returning and the rule is on", () => {
    expect(quotePrice(input({ repeatGuest: true }), cfg({ rules: [repeat] })).discountPaise).toBe(50_000);
    expect(quotePrice(input({ repeatGuest: false }), cfg({ rules: [repeat] })).discountPaise).toBe(0);
    expect(quotePrice(input({ repeatGuest: true }), cfg({ rules: [{ ...repeat, isActive: false }] })).discountPaise).toBe(0);
  });
  it("stacks after the promo, on the already-discounted rate", () => {
    const q = quotePrice(input({ repeatGuest: true, promoCode: "WELCOME10" }), cfg({ rules: [repeat], promo: promo() }));
    expect(q.discountPaise).toBe(100_000 + 45_000);
    expect(codes(q).indexOf("PROMO")).toBeLessThan(codes(q).indexOf("REPEAT_GUEST"));
  });
});

describe("layer 9: repeat-guest tiers (5% from the 2nd stay, 10% from the 4th)", () => {
  const t2 = rule({ kind: "REPEAT_GUEST", name: "Welcome back (2nd stay)", adjustBp: -500, minStays: 2 });
  const t4 = rule({ kind: "REPEAT_GUEST", name: "Welcome back (4th stay)", adjustBp: -1000, minStays: 4 });
  const off = (prior: number) => quotePrice(input({ priorStays: prior }), cfg({ rules: [t4, t2] })).discountPaise;
  it("first stay: nothing; 2nd and 3rd: 5%; 4th and later: 10% (never both)", () => {
    expect(off(0)).toBe(0);
    expect(off(1)).toBe(50_000);
    expect(off(2)).toBe(50_000);
    expect(off(3)).toBe(100_000);
    expect(off(9)).toBe(100_000);
  });
  it("labels the stay number and respects the on/off switch per tier", () => {
    const q = quotePrice(input({ priorStays: 3 }), cfg({ rules: [{ ...t4, isActive: false }, t2] }));
    expect(q.discountPaise).toBe(50_000);
    expect(q.rulesApplied.find((r) => r.code === "REPEAT_GUEST")?.label).toMatch(/stay no\. 4/);
  });
});

describe("manual adjustments", () => {
  it("need a reason", () => {
    expect(() => quotePrice(input({ manualAdjustment: { amountPaise: -10_000, reason: "" } }), cfg())).toThrow(/needs a reason/);
  });
  it("managers stay within their discount cap; the owner can go further", () => {
    const m = (amountPaise: number, actor: "owner" | "manager") => quotePrice(input({ actor, manualAdjustment: { amountPaise, reason: "Friend of the family" } }), cfg());
    expect(m(-100_000, "manager").discountPaise).toBe(100_000); // 10% of ₹10,000
    expect(() => m(-100_100, "manager")).toThrow(/up to 10%/);
    expect(m(-400_000, "owner").nightly[0].roomNetPaise).toBe(600_000); // below floor: a deliberate, recorded decision
  });
  it("guests can't adjust prices, and surcharges are allowed with a reason", () => {
    expect(() => quotePrice(input({ actor: "guest", manualAdjustment: { amountPaise: -1, reason: "please please" } }), cfg())).toThrow(/Only staff/);
    const q = quotePrice(input({ manualAdjustment: { amountPaise: 50_000, reason: "Late checkout 4 pm" } }), cfg());
    expect(q.totalPaise).toBe(Math.round(1_050_000 * 1.18));
    expect(q.rulesApplied.at(-1)?.detail).toMatch(/Late checkout/);
  });
});

describe("minimum stay and closed-to-arrival rules", () => {
  it("a 2-night minimum on a long weekend blocks a 1-night stay touching it", () => {
    const lw = season({ name: "Long weekend", kind: "LONG_WEEKEND", startDate: SAT, endDate: addDays(SAT, 2), adjustValue: 1500, minNights: 2 });
    const q = quotePrice(input({ checkIn: SUN, checkOut: addDays(SUN, 1) }), cfg({ seasons: [lw] }));
    expect(q.restrictions).toEqual([{ code: "MIN_STAY", rule: "Long weekend", message: "Long weekend: minimum stay 2 nights" }]);
    expect(q.bookable).toBe(false);
    expect(q.totalPaise).toBeGreaterThan(0); // still priced, so staff can see what it would cost
    expect(quotePrice(input({ checkIn: SAT, checkOut: addDays(SAT, 2) }), cfg({ seasons: [lw] })).bookable).toBe(true);
  });
  it("no Saturday check-ins; departures can be closed too; rules can be dated and per unit", () => {
    const rules = [stayRule({ name: "No Saturday check-ins", weekdays: [6], closedToArrival: true }), stayRule({ name: "No Monday check-outs", weekdays: [1], closedToDeparture: true })];
    expect(quotePrice(input({ checkIn: SAT, checkOut: addDays(SAT, 1) }), cfg({ stayRules: rules })).restrictions.map((r) => r.code)).toEqual(["CLOSED_TO_ARRIVAL"]);
    expect(quotePrice(input({ checkIn: SUN, checkOut: addDays(SUN, 1) }), cfg({ stayRules: rules })).restrictions.map((r) => r.code)).toEqual(["CLOSED_TO_DEPARTURE"]);
    expect(quotePrice(input({ checkIn: FRI, checkOut: SAT }), cfg({ stayRules: rules })).bookable).toBe(true);
    const otherUnit = [stayRule({ name: "x", unitId: "other", closedToArrival: true })];
    const outOfRange = [stayRule({ name: "x", startDate: "2027-03-01", endDate: "2027-04-01", closedToArrival: true })];
    expect(quotePrice(input(), cfg({ stayRules: otherUnit })).bookable).toBe(true);
    expect(quotePrice(input(), cfg({ stayRules: outOfRange })).bookable).toBe(true);
  });
  it("staff can override with a reason; guests can't; a weak reason is refused", () => {
    const rules = [stayRule({ name: "No Saturday check-ins", weekdays: [6], closedToArrival: true })];
    const at = { checkIn: SAT, checkOut: addDays(SAT, 1) };
    const ok = quotePrice(input({ ...at, overrideReason: "Repeat corporate client" }), cfg({ stayRules: rules }));
    expect(ok).toMatchObject({ bookable: true, overridden: true });
    expect(codes(ok)).toContain("OVERRIDE_RESTRICTION");
    expect(() => quotePrice(input({ ...at, overrideReason: "ok" }), cfg({ stayRules: rules }))).toThrow(/reason/);
    expect(() => quotePrice(input({ ...at, actor: "guest", overrideReason: "I really want it" }), cfg({ stayRules: rules }))).toThrow(/only be overridden by staff/);
  });
});

describe("GST (provisional slab on value per unit per day)", () => {
  it("taxes ₹7,500 and under at 5% and above at 18%, night by night", () => {
    const q = quotePrice(input({ checkIn: SUN, checkOut: addDays(SUN, 2) }), cfg({ overrides: { [SUN]: { ratePaise: 750_000, reason: "test" } } }));
    expect(q.nightly.map((n) => n.taxRateBp)).toEqual([500, 1800]);
    expect(q.taxes).toEqual([
      { rateBp: 500, taxablePaise: 750_000, taxPaise: 37_500 },
      { rateBp: 1800, taxablePaise: 1_000_000, taxPaise: 180_000 },
    ]);
    expect(q.taxProvisional).toBe(true);
    expect(q.warnings.join()).toMatch(/provisional/);
  });
  it("the slab follows the price after discounts, and discount lines carry the night's rate", () => {
    const q = quotePrice(input({ promoCode: "WELCOME10", checkIn: SUN, checkOut: addDays(SUN, 1) }), cfg({ promo: promo({ value: 2500 }) }));
    expect(q.nightly[0]).toMatchObject({ roomNetPaise: 750_000, taxRateBp: 500 });
    expect(q.lines.find((l) => l.kind === "DISCOUNT")).toMatchObject({ amountPaise: -250_000, taxRateBp: 500 });
    expect(q.taxPaise).toBe(37_500);
  });
  it("add-ons use their own category; no tax profile means no GST and a warning", () => {
    const addOns = [{ id: "a1", name: "Bonfire", priceType: "PER_BOOKING" as const, pricePaise: 150_000, taxCategory: "OTHER_SERVICE" as const }, { id: "a2", name: "BBQ", priceType: "PER_PERSON" as const, pricePaise: 90_000, taxCategory: "FOOD" as const }];
    const q = quotePrice(input({ addOns: [{ addOnId: "a1", quantity: 1 }, { addOnId: "a2", quantity: 1 }] }), cfg({ addOns }));
    expect(q.lines.filter((l) => l.kind === "ADDON").map((l) => [l.amountPaise, l.taxRateBp])).toEqual([[150_000, 1800], [180_000, 500]]);
    const none = quotePrice(input(), cfg({ tax: null }));
    expect(none.taxPaise).toBe(0);
    expect(none.warnings.join()).toMatch(/No tax profile/);
  });
});

describe("totals and breakdown", () => {
  const busy = () =>
    quotePrice(
      input({ checkIn: FRI, checkOut: addDays(FRI, 4), adults: 3, childAges: [7, 2], pets: 1, promoCode: "WELCOME10", addOns: [{ addOnId: "a1", quantity: 2 }], manualAdjustment: { amountPaise: -12_345, reason: "Rounding for the guest" } }),
      cfg({
        mealPlan: { code: "MAP", name: "Breakfast + dinner", meals: ["BREAKFAST", "DINNER"], adultPricePaise: 110_000, childPricePaise: 55_000 },
        seasons: [season({ adjustValue: 1500, startDate: SAT, endDate: addDays(SAT, 1) })],
        rules: [rule({ kind: "LENGTH_OF_STAY", minNights: 4, adjustBp: -1000 })],
        promo: promo(),
        addOns: [{ id: "a1", name: "Bonfire", priceType: "PER_BOOKING", pricePaise: 150_000, taxCategory: "OTHER_SERVICE" }],
      }),
    );
  it("adds up: lines = subtotal − discounts, total = taxable + GST, tax summary = line taxes", () => {
    const q = busy();
    const sum = (f: (l: (typeof q.lines)[number]) => number) => q.lines.reduce((a, l) => a + f(l), 0);
    expect(sum((l) => l.amountPaise)).toBe(q.taxablePaise);
    expect(q.taxablePaise).toBe(q.subtotalPaise - q.discountPaise);
    expect(sum((l) => l.taxPaise)).toBe(q.taxPaise);
    expect(q.taxes.reduce((a, t) => a + t.taxPaise, 0)).toBe(q.taxPaise);
    expect(q.taxes.reduce((a, t) => a + t.taxablePaise, 0)).toBe(q.taxablePaise);
    expect(q.totalPaise).toBe(q.taxablePaise + q.taxPaise);
    for (const l of q.lines) expect(Number.isInteger(l.amountPaise) && Number.isInteger(l.taxPaise)).toBe(true);
  });
  it("explains every night step by step and lists every rule applied", () => {
    const q = busy();
    expect(q.lines.filter((l) => l.kind === "ACCOMMODATION").every((l) => l.steps!.length >= 2)).toBe(true);
    expect(codes(q)).toEqual(expect.arrayContaining(["DAY_OF_WEEK", "SEASON", "LENGTH_OF_STAY", "EXTRA_GUESTS", "PROMO", "MANUAL"]));
    expect(q.lines.map((l) => l.kind)).toEqual(expect.arrayContaining(["ACCOMMODATION", "EXTRA_ADULT", "CHILD", "PET", "MEAL", "DISCOUNT", "ADDON"]));
  });
  it("is deterministic: the stored snapshot reproduces the quote exactly", () => {
    const i = input({ checkIn: FRI, checkOut: addDays(FRI, 3), promoCode: "WELCOME10" });
    const c = cfg({ promo: promo(), seasons: [season({})] });
    const snapshot = JSON.parse(JSON.stringify({ i, c }));
    expect(quotePrice(snapshot.i, snapshot.c)).toEqual(quotePrice(i, c));
  });
});

describe("input validation", () => {
  it.each([
    [{ checkOut: MON }, /after check-in/],
    [{ checkIn: "2027-01-31", checkOut: TODAY }, /in the past/],
    [{ adults: 0 }, /At least one adult/],
    [{ childAges: [-1] }, /No age band/],
    [{ checkOut: addDays(MON, 61) }, /60 nights/],
    [{ checkIn: "2027-02-30" }, /Not a date/],
  ] as const)("refuses %o", (over, msg) => {
    expect(() => quotePrice(input(over as Partial<QuoteInput>), cfg())).toThrow(msg);
  });
  it("errors are PricingErrors with a code", () => {
    try {
      quotePrice(input({ adults: 9 }), cfg());
    } catch (e) {
      expect(e).toBeInstanceOf(PricingError);
      expect((e as PricingError).code).toBe("TOO_MANY_GUESTS");
    }
  });
  it("refuses inactive units", () => {
    expect(() => quotePrice(input(), cfg({ unit: { ...cfg().unit, isActive: false } }))).toThrow(/isn't open/);
  });
});

describe("heat-map nightly rate", () => {
  it("priceNight is the same number a 1-night quote shows", () => {
    const c = cfg({ seasons: [season({ adjustValue: 2000 })], rules: [rule({ kind: "EARLY_BIRD", days: 10, adjustBp: -500 })] });
    for (const d of [MON, FRI, SAT]) {
      const lead = nightsBetween(TODAY, d);
      expect(priceNight(c, d, { nights: 1, leadDays: lead }).ratePaise).toBe(quotePrice(input({ checkIn: d, checkOut: addDays(d, 1) }), c).nightly[0].roomPaise);
    }
  });
});

describe("pre-loaded Indian holidays 2026–2027", () => {
  const H = INDIAN_HOLIDAYS_2026_2027;
  const wd = (d: string) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${d}T00:00:00Z`).getUTCDay()];
  const covering = (key: string, night: string) => {
    const h = H.find((x) => x.key === key)!;
    return night >= h.startDate && night < h.endDate;
  };
  it("has unique keys and sane ranges", () => {
    expect(new Set(H.map((h) => h.key)).size).toBe(H.length);
    for (const h of H) {
      expect(h.endDate > h.startDate).toBe(true);
      expect(nightsBetween(h.startDate, h.endDate)).toBeLessThanOrEqual(10);
    }
  });
  it("covers the festival nights (DoPT dates)", () => {
    expect(covering("2026-diwali", "2026-11-08")).toBe(true);
    expect(covering("2027-diwali", "2027-10-29")).toBe(true);
    expect(covering("2026-holi", "2026-03-04")).toBe(true);
    expect(covering("2027-holi", "2027-03-23")).toBe(true);
    expect(covering("2026-christmas-new-year", "2026-12-31")).toBe(true);
    expect(covering("2027-christmas-new-year", "2027-12-25")).toBe(true);
  });
  it("long weekends sit next to the holiday that makes them", () => {
    expect(wd("2026-01-26")).toBe("Mon");
    expect(wd("2026-10-02")).toBe("Fri");
    expect(wd("2027-01-26")).toBe("Tue");
    expect(wd("2027-03-26")).toBe("Fri");
    expect(wd("2027-04-19")).toBe("Mon");
    for (const h of H.filter((x) => x.kind === "LONG_WEEKEND")) expect(h.minNights).toBe(2);
  });
});
