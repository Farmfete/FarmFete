/**
 * Dynamic pricing against the real database: config loading, occupancy from real holds,
 * prices locked with holds (rule changes never reach them), frozen quotes, reasons for every
 * manual change, stay rules, Direct-cheapest, promo limits, and who may do what.
 */
import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/format/dates";
import { manualHold, bookingPrice } from "@/server/availability/ops";
import { publicCheckoutHold } from "@/server/availability/public";
import {
  bulkEditRates, loadHolidays, previewQuote, pricingCalendar, pricingSetup, saveRatePlan, saveUnitRate, savePromo,
} from "@/server/pricing/admin";
import { db, seed, staffActor } from "../support/actors";

let n = 0;
/** A distinct Monday-start window in 2030 per call (clear of the seed and other test files). */
function week(nights = 2) {
  const start = addDays("2030-01-07", n++ * 14); // Mondays
  return { checkIn: start, checkOut: addDays(start, nights) };
}
async function units() {
  const rows = await db().unit.findMany({ where: { propertyId: seed().propertyId }, select: { id: true, slug: true } });
  return Object.fromEntries(rows.map((u) => [u.slug, u.id])) as Record<"entire-farm" | "papas-villa" | "the-vanity" | "the-nest", string>;
}
const guest = (i: number) => ({ guestName: `Pricing Test ${i}`, guestPhone: `+9198400${String(10000 + i)}` });

describe("quotes from the database", () => {
  it("prices from the seeded rates and rules, with a consistent breakdown", async () => {
    const manager = await staffActor("manager");
    const u = await units();
    const w = week(2);
    const { quote } = await previewQuote.as(manager, { unitId: u["the-nest"], ...w, adults: 2, mealPlan: "MAP" });
    expect(quote.nightly.map((x) => x.steps[0].toPaise)).toEqual([550_000, 550_000]); // base ₹5,500 (placeholder)
    expect(quote.rulesApplied.map((r) => r.code)).toEqual(expect.arrayContaining(["EARLY_BIRD", "LENGTH_OF_STAY"]));
    expect(quote.lines.some((l) => l.kind === "MEAL")).toBe(true);
    expect(quote.totalPaise).toBe(quote.taxablePaise + quote.taxPaise);
    expect(quote.taxProvisional).toBe(true); // tax profile is still DRAFT
  });

  it("raises the rest by 10% once 45% of inventory is booked that night (real holds)", async () => {
    const manager = await staffActor("manager");
    const u = await units();
    const w = week(1);
    const before = await previewQuote.as(manager, { unitId: u["the-nest"], ...w, adults: 2 });
    expect(before.quote.rulesApplied.map((r) => r.code)).not.toContain("OCCUPANCY");
    await manualHold.as(manager, { unitId: u["papas-villa"], ...w, adults: 2, ...guest(1) });
    await manualHold.as(manager, { unitId: u["the-vanity"], ...w, adults: 2, ...guest(2) });
    const after = await previewQuote.as(manager, { unitId: u["the-nest"], ...w, adults: 2 });
    expect(after.quote.rulesApplied.find((r) => r.code === "OCCUPANCY")?.label).toMatch(/2 of 3 booked/);
    expect(after.quote.nightly[0].roomPaise).toBeGreaterThan(before.quote.nightly[0].roomPaise);
  });

  it("OTA prices sit above Direct; Direct can't be undercut", async () => {
    const owner = await staffActor("owner");
    const u = await units();
    const w = week(2);
    const direct = await previewQuote.as(owner, { unitId: u["papas-villa"], ...w, adults: 2, channel: "DIRECT" });
    const ota = await previewQuote.as(owner, { unitId: u["papas-villa"], ...w, adults: 2, channel: "OTA" });
    expect(ota.quote.subtotalPaise).toBeGreaterThan(direct.quote.subtotalPaise);
    const plans = (await pricingSetup.as(owner)).ratePlans;
    const otaPlan = plans.find((p) => p.channel === "OTA")!;
    await expect(saveRatePlan.as(owner, { id: otaPlan.id, name: "OTA", adjust: "-5", isActive: true })).rejects.toThrow(/Direct must stay the cheapest/);
  });
});

describe("rule changes never alter a held or confirmed price", () => {
  it("a hold keeps its accepted quote after rates, seasons and overrides change", async () => {
    const owner = await staffActor("owner");
    const manager = await staffActor("manager");
    const u = await units();
    const w = week(2);
    const hold = await manualHold.as(manager, { unitId: u["the-vanity"], ...w, adults: 2, ...guest(3) });
    const booking = await db().booking.findUniqueOrThrow({ where: { id: hold.bookingId }, select: { quoteId: true } });
    expect(booking.quoteId).toBe(hold.quoteId);
    const q = await db().quote.findUniqueOrThrow({ where: { id: hold.quoteId } });
    expect(q).toMatchObject({ status: "ACCEPTED", totalPaise: hold.totalPaise });

    // owner raises the base rate and sets an override on those very nights
    const rate = await db().unitRate.findFirstOrThrow({ where: { unitId: u["the-vanity"], kind: "STAY" } });
    await saveUnitRate.as(owner, { unitId: u["the-vanity"], kind: "STAY", base: "9500", fri: "", sat: "", sun: "", extraAdult: "1500", extraChild: "750", pet: "500", floor: "5950", ceiling: "17000" });
    await bulkEditRates.as(owner, { unitIds: [u["the-vanity"]], firstNight: w.checkIn, lastNight: addDays(w.checkOut, -1), action: "set", value: "16000", reason: "Testing that holds keep their price" });

    const fresh = await previewQuote.as(owner, { unitId: u["the-vanity"], ...w, adults: 2 });
    expect(fresh.quote.totalPaise).not.toBe(hold.totalPaise);
    const stored = await bookingPrice.as(manager, hold.bookingId);
    expect(stored).toMatchObject({ totalPaise: hold.totalPaise, status: "ACCEPTED", reproducible: true });
    expect(stored!.lines.reduce((a, l) => a + l.amountPaise + l.taxPaise, 0)).toBe(hold.totalPaise);

    // put the rate back for the other tests
    await saveUnitRate.as(owner, {
      unitId: u["the-vanity"], kind: "STAY", base: String(rate.basePaise / 100), fri: rate.friPaise ? String(rate.friPaise / 100) : "", sat: rate.satPaise ? String(rate.satPaise / 100) : "", sun: "",
      extraAdult: "1500", extraChild: "750", pet: "500", floor: String(rate.floorPaise! / 100), ceiling: String(rate.ceilingPaise! / 100),
    });
  });

  it("the database refuses to change an accepted quote's prices or lines", async () => {
    const manager = await staffActor("manager");
    const u = await units();
    const hold = await manualHold.as(manager, { unitId: u["the-nest"], ...week(1), adults: 2, ...guest(4) });
    await expect(db().quote.update({ where: { id: hold.quoteId }, data: { totalPaise: 1 } })).rejects.toThrow(/frozen/);
    const line = await db().quoteLine.findFirstOrThrow({ where: { quoteId: hold.quoteId } });
    await expect(db().quoteLine.update({ where: { id: line.id }, data: { amountPaise: 1 } })).rejects.toThrow(/frozen/);
    await expect(db().quoteLine.delete({ where: { id: line.id } })).rejects.toThrow(/frozen/);
    await expect(db().quote.delete({ where: { id: hold.quoteId } })).rejects.toThrow();
  });

  it("online checkout returns the price and locks it the same way", async () => {
    const u = await units();
    const s = seed();
    const property = await db().property.findUniqueOrThrow({ where: { id: s.propertyId }, select: { slug: true } });
    const w = week(2);
    const r = await publicCheckoutHold({ property: property.slug, unitId: u["papas-villa"], ...w, adults: 2, name: "Web Guest", phone: "+919840099999", promoCode: "WELCOME10" });
    expect(r.price.promo).toMatchObject({ code: "WELCOME10", applied: true });
    expect(r.price.totalPaise).toBeGreaterThan(0);
    expect((await db().quote.findUniqueOrThrow({ where: { id: r.quoteId } })).status).toBe("ACCEPTED");
  });
});

describe("manual changes need a reason", () => {
  it("bulk edits are refused without a reason, and the database refuses a blank one", async () => {
    const owner = await staffActor("owner");
    const u = await units();
    const w = week(1);
    await expect(bulkEditRates.as(owner, { unitIds: [u["the-nest"]], firstNight: w.checkIn, lastNight: w.checkIn, action: "set", value: "6000", reason: "" })).rejects.toThrow(/reason/);
    const s = seed();
    await expect(
      db().rateOverride.create({ data: { organizationId: s.organizationId, propertyId: s.propertyId, unitId: u["the-nest"], date: new Date(`${w.checkIn}T00:00:00Z`), ratePaise: 600_000, reason: " ", createdByMembershipId: s.staff.owner.membershipId } }),
    ).rejects.toThrow(/rate_override_reason/);
  });

  it("bulk edits stay inside floor and ceiling, all or nothing", async () => {
    const owner = await staffActor("owner");
    const u = await units();
    const w = week(3);
    const last = addDays(w.checkOut, -1);
    await expect(bulkEditRates.as(owner, { unitIds: [u["the-nest"]], firstNight: w.checkIn, lastNight: last, action: "set", value: "50000", reason: "Way too high on purpose" })).rejects.toThrow(/floor\/ceiling/);
    expect(await db().rateOverride.count({ where: { unitId: u["the-nest"], date: { gte: new Date(`${w.checkIn}T00:00:00Z`), lte: new Date(`${last}T00:00:00Z`) } } })).toBe(0);
    const r = await bulkEditRates.as(owner, { unitIds: [u["the-nest"]], firstNight: w.checkIn, lastNight: last, action: "percent", value: "10", reason: "Local festival week" });
    expect(r.changed).toBe(3);
    const o = await db().rateOverride.findFirstOrThrow({ where: { unitId: u["the-nest"], date: new Date(`${w.checkIn}T00:00:00Z`) } });
    expect(o).toMatchObject({ ratePaise: 605_000, reason: "Local festival week" }); // ₹5,500 + 10%
    const cal = await pricingCalendar.as(owner, { from: w.checkIn, days: 3, channel: "DIRECT" });
    expect(cal.rows.find((x) => x.unitId === u["the-nest"])!.cells[0].override).toBe("Local festival week");
  });

  it("a manual price change on a hold needs a reason; managers stay within their cap", async () => {
    const manager = await staffActor("manager");
    const owner = await staffActor("owner");
    const u = await units();
    await expect(manualHold.as(manager, { unitId: u["the-nest"], ...week(1), adults: 2, ...guest(5), adjustment: "-500" })).rejects.toThrow(/needs a reason/);
    await expect(manualHold.as(manager, { unitId: u["the-nest"], ...week(1), adults: 2, ...guest(6), adjustment: "-4000", priceReason: "Old friend of the owner" })).rejects.toThrow(/Managers can discount up to/);
    const ok = await manualHold.as(owner, { unitId: u["the-nest"], ...week(1), adults: 2, ...guest(7), adjustment: "-4000", priceReason: "Old friend of the owner" });
    const q = await db().quote.findUniqueOrThrow({ where: { id: ok.quoteId } });
    expect(q.overrideReason).toBe("Old friend of the owner");
    expect(q.discountPaise).toBe(400_000);
  });
});

describe("minimum stay and closed-to-arrival", () => {
  // Mahavir Jayanti long weekend 2027: nights Sat 17 and Sun 18 Apr, 2-night minimum (pre-loaded)
  const lw = { checkIn: "2027-04-17", checkOut: "2027-04-18" };
  it("refuses a 1-night hold on a long weekend unless staff give a reason", async () => {
    const manager = await staffActor("manager");
    const u = await units();
    await expect(manualHold.as(manager, { unitId: u["the-nest"], ...lw, adults: 2, ...guest(8) })).rejects.toThrow(/minimum stay 2 nights/);
    const ok = await manualHold.as(manager, { unitId: u["the-nest"], ...lw, adults: 2, ...guest(9), priceReason: "Guest leaves early for a family event" });
    expect((await db().quote.findUniqueOrThrow({ where: { id: ok.quoteId } })).overrideReason).toMatch(/family event/);
  });
  it("the website can't override it", async () => {
    const u = await units();
    const property = await db().property.findUniqueOrThrow({ where: { id: seed().propertyId }, select: { slug: true } });
    await expect(publicCheckoutHold({ property: property.slug, unitId: u["the-vanity"], ...lw, adults: 2, name: "Web Guest", phone: "+919840088888" })).rejects.toThrow(/minimum stay/);
  });
  it("a no-Saturday-check-in rule, once switched on, applies", async () => {
    const owner = await staffActor("owner");
    const u = await units();
    const rule = await db().stayRule.findFirstOrThrow({ where: { name: "No Saturday check-ins" } });
    await db().stayRule.update({ where: { id: rule.id }, data: { isActive: true } });
    try {
      const sat = addDays(week(1).checkIn, 5);
      const r = await previewQuote.as(owner, { unitId: u["papas-villa"], checkIn: sat, checkOut: addDays(sat, 2), adults: 2 });
      expect(r.quote.restrictions.map((x) => x.code)).toEqual(["CLOSED_TO_ARRIVAL"]);
      expect(r.quote.bookable).toBe(false);
    } finally {
      await db().stayRule.update({ where: { id: rule.id }, data: { isActive: false } });
    }
  });
});

describe("promo codes", () => {
  it("respects channel, minimum nights and usage limits", async () => {
    const owner = await staffActor("owner");
    const u = await units();
    const w2 = week(2);
    const p = (over: object) => previewQuote.as(owner, { unitId: u["papas-villa"], adults: 2, promoCode: "WELCOME10", ...w2, ...over });
    expect((await p({})).quote.promo?.applied).toBe(true);
    expect((await p({ channel: "OTA" })).quote.promo?.reason).toMatch(/channel/);
    expect((await p({ checkOut: addDays(w2.checkIn, 1) })).quote.promo?.reason).toMatch(/at least 2 nights/);
    const promo = await db().coupon.findFirstOrThrow({ where: { code: "WELCOME10" } });
    await db().coupon.update({ where: { id: promo.id }, data: { usesCount: promo.maxUses! } });
    try {
      expect((await p({})).quote.promo?.reason).toMatch(/fully used/);
    } finally {
      await db().coupon.update({ where: { id: promo.id }, data: { usesCount: promo.usesCount } });
    }
  });
  it("codes are unique and validated", async () => {
    const owner = await staffActor("owner");
    await expect(savePromo.as(owner, { code: "welcome10", type: "PERCENT", value: "15", isActive: true })).rejects.toThrow(/already exists/);
    await expect(savePromo.as(owner, { code: "HUGE", type: "PERCENT", value: "150", isActive: true })).rejects.toThrow(/1–100%/);
  });
});

describe("holidays and the pricing calendar", () => {
  it("re-loading holidays never duplicates", async () => {
    const owner = await staffActor("owner");
    const before = await db().season.count();
    expect(await loadHolidays.as(owner)).toEqual({ added: 0 });
    expect(await db().season.count()).toBe(before);
  });
  it("the heat-map shows Diwali 2027 uplift and its 2-night minimum", async () => {
    const owner = await staffActor("owner");
    const u = await units();
    const cal = await pricingCalendar.as(owner, { from: "2027-10-26", days: 7, channel: "DIRECT" });
    const nest = cal.rows.find((r) => r.unitId === u["the-nest"])!;
    const diwali = nest.cells.find((c) => c.date === "2027-10-29")!;
    const before = nest.cells.find((c) => c.date === "2027-10-26")!;
    expect(diwali).toMatchObject({ season: "Diwali", minNights: 2 });
    expect(diwali.ratePaise!).toBeGreaterThan(before.ratePaise!);
  });
});

describe("who can do what", () => {
  it("the manager can view and quote, but not edit pricing", async () => {
    const manager = await staffActor("manager");
    const u = await units();
    await expect(previewQuote.as(manager, { unitId: u["the-nest"], ...week(1), adults: 2 })).resolves.toBeTruthy();
    await expect(pricingCalendar.as(manager, { from: "2030-06-01", days: 3, channel: "DIRECT" })).resolves.toBeTruthy();
    await expect(saveUnitRate.as(manager, { unitId: u["the-nest"], kind: "STAY", base: "1" })).rejects.toThrow(/access/i);
    await expect(bulkEditRates.as(manager, { unitIds: [u["the-nest"]], firstNight: "2030-06-01", lastNight: "2030-06-01", action: "set", value: "6000", reason: "Should be refused" })).rejects.toThrow(/access/i);
    await expect(loadHolidays.as(manager)).rejects.toThrow(/access/i);
  });
  it("the caretaker and kitchen can't see prices at all", async () => {
    const u = await units();
    for (const role of ["caretaker", "kitchen"] as const) {
      const a = await staffActor(role);
      await expect(previewQuote.as(a, { unitId: u["the-nest"], ...week(1), adults: 2 })).rejects.toThrow(/access/i);
      await expect(pricingCalendar.as(a, { from: "2030-06-01", days: 3, channel: "DIRECT" })).rejects.toThrow(/access/i);
    }
  });
  it("the caretaker sees a booking's locked price (they collect at checkout); the kitchen never does", async () => {
    const b = await db().booking.findFirstOrThrow({ where: { quoteId: { not: null } }, select: { id: true } });
    await expect(bookingPrice.as(await staffActor("caretaker"), b.id)).resolves.toMatchObject({ status: "ACCEPTED" });
    await expect(bookingPrice.as(await staffActor("kitchen"), b.id)).rejects.toThrow(/access/i);
  });
});
