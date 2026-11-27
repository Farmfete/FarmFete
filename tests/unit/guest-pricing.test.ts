import { describe, expect, it } from "vitest";
import { PricingError, quotePrice, type PricingConfig, type QuoteInput } from "@/lib/pricing/engine";

/**
 * The owner's guest pricing (Nov 2026 change list): 2BHK 4 included up to 6, ₹1,000 per extra
 * guest; 3BHK 6 included up to 12, ₹1,500; Entire Farm 20 included, up to 20, no extra charge.
 * Extra-guest charges are per extra guest per night; children count from age 5.
 */
const MON = "2027-02-15", TUE = "2027-02-16", WED = "2027-02-17";
const bands = [
  { label: "Under 5 (free)", minAge: 0, maxAge: 4, ratePercentBp: 0, countsTowardOccupancy: false },
  { label: "5 to 9 (half)", minAge: 5, maxAge: 9, ratePercentBp: 5000, countsTowardOccupancy: true },
  { label: "10+ (adult)", minAge: 10, maxAge: null, ratePercentBp: 10000, countsTowardOccupancy: true },
];
const unit = (name: string, base: number, max: number, extra: number, kind = "COTTAGE"): PricingConfig => ({
  unit: { id: name, name, kind, baseOccupancy: base, maxOccupancy: max, petsAllowed: true, isActive: true },
  rate: { basePaise: 1_000_000, friPaise: null, satPaise: null, sunPaise: null, extraAdultPaise: extra, extraChildPaise: extra, petPaise: 0, floorPaise: null, ceilingPaise: null },
  ratePlan: { id: "rp", code: "DIRECT", name: "Direct", channel: "DIRECT", adjustBp: 0 },
  seasons: [], overrides: {}, rules: [], stayRules: [], occupancy: {}, ageBands: bands, mealPlan: null, addOns: [], promo: null,
  tax: { provisional: true, rules: [{ category: "ACCOMMODATION_ROOM_ONLY", minUnitDayPaise: null, maxUnitDayPaise: null, rateBp: 1800 }] },
  managerDiscountCapBp: 1000,
});
const stay = (adults: number, childAges: number[] = [], nights = 1): QuoteInput => ({
  kind: "STAY", checkIn: MON, checkOut: nights === 2 ? WED : TUE, adults, childAges, pets: 0, actor: "guest", today: "2027-02-01",
});
const extraTotal = (q: ReturnType<typeof quotePrice>) => q.lines.filter((l) => l.kind === "EXTRA_ADULT" || l.kind === "CHILD").reduce((s, l) => s + l.amountPaise, 0);

const vanity = unit("The Vanity", 4, 6, 100_000);
const papa = unit("Papa's Villa", 6, 12, 150_000);
const farm = unit("Entire Farm", 20, 20, 0, "WHOLE_PROPERTY");

describe("guest pricing", () => {
  it("2BHK: 4 included, ₹1,000 per extra guest per night, up to 6", () => {
    expect(extraTotal(quotePrice(stay(4), vanity))).toBe(0);
    expect(extraTotal(quotePrice(stay(6), vanity))).toBe(200_000);
    expect(extraTotal(quotePrice(stay(6, [], 2), vanity))).toBe(400_000);
    expect(() => quotePrice(stay(7), vanity)).toThrow(PricingError);
  });
  it("3BHK: 6 included, ₹1,500 per extra guest per night, up to 12", () => {
    expect(extraTotal(quotePrice(stay(12), papa))).toBe(6 * 150_000);
    expect(() => quotePrice(stay(13), papa)).toThrow(PricingError);
  });
  it("Entire Farm: up to 20 with no extra-guest charge", () => {
    expect(extraTotal(quotePrice(stay(20), farm))).toBe(0);
    expect(() => quotePrice(stay(21), farm)).toThrow(PricingError);
  });
  it("children count from age 5; under-5s are free and don't count", () => {
    expect(extraTotal(quotePrice(stay(4, [3, 2]), vanity))).toBe(0);
    expect(extraTotal(quotePrice(stay(4, [7]), vanity))).toBe(100_000);
    expect(() => quotePrice(stay(6, [8]), vanity)).toThrow(PricingError); // a 5-to-9 counts towards the 6
    expect(() => quotePrice(stay(6, [1, 3]), vanity)).not.toThrow(); // under-5s don't
  });
});
