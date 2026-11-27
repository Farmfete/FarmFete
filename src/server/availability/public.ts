// access: public-system — guest-facing availability. Visitors aren't signed in, so these run
// as the system after strict input validation, and return only what a stranger may see
// (unit names and free/not-free; never who booked or why).
import "server-only";
import { z } from "zod";
import { systemPrisma } from "@/lib/db/client";
import { cacheLife, cacheTag } from "next/cache";
import { addDays, assertDate, nightsBetween, todayLocal } from "@/lib/format/dates";
import { priceNight } from "@/lib/pricing/engine";
import type { Attribution } from "@/lib/attribution";
import { loadPricingConfig } from "@/server/pricing/config";
import { calendar, InvalidRequest, loadProperty, placeHold, searchAvailability } from "./engine";
import { assertBookable, priceStay, saveQuote } from "@/server/pricing/quote";

const date = z.string().refine((d) => { try { assertDate(d); return true; } catch { return false; } }, "Invalid date");

export async function propertyBySlug(slug: string) {
  const p = await systemPrisma().property.findFirst({ where: { slug, isActive: true }, select: { id: true } });
  if (!p) throw new InvalidRequest("Unknown property");
  return p.id;
}

const ages = z.union([z.array(z.coerce.number().int().min(0).max(17)), z.string()]).optional().transform((v, ctx) => {
  if (Array.isArray(v)) return v;
  if (!v) return [] as number[];
  const a = v.split(",").filter(Boolean).map(Number);
  if (a.some((x) => !Number.isInteger(x) || x < 0 || x > 17)) {
    ctx.addIssue({ code: "custom", message: "Children's ages must be 0–17" });
    return z.NEVER;
  }
  return a;
});

export const PublicSearch = z.object({
  property: z.string().min(1).max(60),
  checkIn: date,
  checkOut: date,
  /** Adults (kept as "guests" for older callers). */
  guests: z.coerce.number().int().min(1).max(100),
  childAges: ages,
  pets: z.coerce.number().int().min(0).max(10).default(0),
  kind: z.enum(["WHOLE_PROPERTY", "COTTAGE", "ROOM", "LAWN"]).optional(),
});

export async function publicSearch(raw: unknown) {
  const input = PublicSearch.parse(raw);
  const propertyId = await propertyBySlug(input.property);
  return systemPrisma().$transaction(async (db) => {
    const rows = await searchAvailability(db, {
      propertyId, window: { checkIn: input.checkIn, checkOut: input.checkOut }, guests: input.guests, kind: input.kind, onlySellable: true,
    });
    // Website price for each free home: the Direct plan, exactly as checkout would charge it.
    type SearchOut = {
      unitId: string; name: string; kind: string; maxOccupancy: number; available: boolean;
      nights?: number; subtotalPaise?: number; taxPaise?: number; totalPaise?: number; perNightPaise?: number; note?: string | null;
    };
    const out: SearchOut[] = [];
    for (const r of rows) {
      const base = { unitId: r.unitId, name: r.name, kind: r.kind, maxOccupancy: r.maxOccupancy, available: r.available };
      if (!r.available) {
        out.push(base);
        continue;
      }
      try {
        const { quote } = await priceStay(db, {
          propertyId, unitId: r.unitId, channel: "DIRECT", checkIn: input.checkIn, checkOut: input.checkOut,
          adults: input.guests, childAges: input.childAges, pets: input.pets, actor: "guest",
        });
        out.push({
          ...base, available: quote.bookable, nights: quote.nights, subtotalPaise: quote.subtotalPaise - quote.discountPaise, taxPaise: quote.taxPaise, totalPaise: quote.totalPaise,
          perNightPaise: Math.round((quote.subtotalPaise - quote.discountPaise) / quote.nights), note: quote.restrictions[0]?.message ?? null,
        });
      } catch (err) {
        if (!(err instanceof InvalidRequest)) throw err;
        out.push({ ...base, available: false, note: err.message });
      }
    }
    return out;
  });
}

const sellable = { isActive: true, sellOnline: true } as const;

/**
 * The night strip on the home page: the next `days` nights, how many homes are free each
 * night, and the lowest 1-night Direct price among them (base occupancy, before GST).
 * Cached for a minute; checkout re-checks everything anyway.
 */
export async function publicNights(today: string, days = 30) {
  "use cache";
  cacheTag("availability", "pricing");
  cacheLife("minutes");
  const db = systemPrisma();
  const propertyId = await propertyBySlug(process.env.NEXT_PUBLIC_DEFAULT_ORG_SLUG ?? "farmfete");
  const cal = await db.$transaction((tx) => calendar(tx, { propertyId, from: today, days }), { timeout: 20_000 });
  const units = await db.unit.findMany({ where: { propertyId, ...sellable }, select: { id: true, name: true, kind: true } });
  const prices = new Map<string, Map<string, number>>();
  for (const u of units) {
    const { config } = await loadPricingConfig(db, { propertyId, unitId: u.id, kind: "STAY", channel: "DIRECT", checkIn: today, checkOut: addDays(today, days) });
    if (!config.rate) continue;
    const m = new Map<string, number>();
    for (const d of cal.dates) m.set(d, priceNight(config, d, { nights: 1, leadDays: nightsBetween(today, d) }).ratePaise);
    prices.set(u.id, m);
  }
  return cal.dates.map((date, i) => {
    const free = units.filter((u) => cal.rows.find((r) => r.unitId === u.id)?.cells[i].state === "free");
    const priced = free.map((u) => prices.get(u.id)?.get(date)).filter((x): x is number => typeof x === "number");
    return {
      date,
      freeHomes: free.filter((u) => u.kind !== "WHOLE_PROPERTY").length,
      totalHomes: units.filter((u) => u.kind !== "WHOLE_PROPERTY").length,
      wholeFarmFree: free.some((u) => u.kind === "WHOLE_PROPERTY"),
      fromPaise: priced.length ? Math.min(...priced) : null,
    };
  });
}

/** "From ₹X / night" per home: the lowest 1-night Direct rate over the next 90 nights. */
export async function publicFromPrices(today: string) {
  "use cache";
  cacheTag("pricing");
  cacheLife("hours");
  const db = systemPrisma();
  const propertyId = await propertyBySlug(process.env.NEXT_PUBLIC_DEFAULT_ORG_SLUG ?? "farmfete");
  const units = await db.unit.findMany({ where: { propertyId, ...sellable }, select: { id: true } });
  const out: Record<string, number> = {};
  for (const u of units) {
    const { config } = await loadPricingConfig(db, { propertyId, unitId: u.id, kind: "STAY", channel: "DIRECT", checkIn: today, checkOut: addDays(today, 90) });
    if (!config.rate) continue;
    let min = Infinity;
    for (let i = 0; i < 90; i++) {
      const d = addDays(today, i);
      min = Math.min(min, priceNight(config, d, { nights: 1, leadDays: i }).ratePaise);
    }
    if (Number.isFinite(min)) out[u.id] = min;
  }
  return out;
}

/** The property's local date (for callers outside a cached scope). */
export async function propertyToday(now = new Date()) {
  const propertyId = await propertyBySlug(process.env.NEXT_PUBLIC_DEFAULT_ORG_SLUG ?? "farmfete");
  const p = await systemPrisma().$transaction((tx) => loadProperty(tx, propertyId));
  return todayLocal(p.timezone, now);
}

export const CheckoutHoldInput = z.object({
  property: z.string().min(1).max(60),
  unitId: z.string().uuid(),
  checkIn: date,
  checkOut: date,
  adults: z.coerce.number().int().min(1).max(100),
  childAges: z.array(z.number().int().min(0).max(17)).max(50).default([]),
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(8).max(30),
  email: z.string().trim().email().max(160).optional(),
  pets: z.number().int().min(0).max(10).default(0),
  mealPlan: z.string().trim().max(10).optional(),
  promoCode: z.string().trim().max(40).optional(),
});

/**
 * Online checkout step 1: hold the dates for 15 minutes (property setting) while the guest
 * pays. Payment and confirmation arrive with the payments module; until then the hold simply
 * expires. Two guests racing for the same dates: exactly one gets the hold.
 */
export async function publicCheckoutHold(raw: unknown, now = new Date(), attribution: Attribution | null = null) {
  const input = CheckoutHoldInput.parse(raw);
  const propertyId = await propertyBySlug(input.property);
  return systemPrisma().$transaction(
    async (db) => {
      // Website price = Direct plan. The guest pays exactly this quote; it's frozen with the hold.
      const priced = await priceStay(db, {
        propertyId, unitId: input.unitId, channel: "DIRECT", checkIn: input.checkIn, checkOut: input.checkOut,
        adults: input.adults, childAges: input.childAges, pets: input.pets, mealPlanCode: input.mealPlan || null,
        promoCode: input.promoCode || null, actor: "guest", now,
      });
      assertBookable(priced.quote);
      const { quoteId } = await saveQuote(db, priced, { accept: true, now });
      const res = await placeHold(db, {
        propertyId, unitId: input.unitId, window: { checkIn: input.checkIn, checkOut: input.checkOut },
        adults: input.adults, childAges: input.childAges,
        guest: { name: input.name, phone: input.phone, email: input.email }, kind: "checkout", now, attribution,
        priced: { quoteId, ratePlanId: priced.ratePlanId, mealPlanId: priced.mealPlanId, occupancy: priced.quote.guests.occupancy },
      });
      await db.quote.update({ where: { id: quoteId }, data: { contactId: res.contactId }, select: { id: true } });
      const q = priced.quote;
      return {
        ...res, quoteId,
        price: {
          subtotalPaise: q.subtotalPaise, discountPaise: q.discountPaise, taxPaise: q.taxPaise, totalPaise: q.totalPaise, taxProvisional: q.taxProvisional,
          promo: q.promo, lines: q.lines.map((l) => ({ kind: l.kind, description: l.description, amountPaise: l.amountPaise, taxPaise: l.taxPaise })),
        },
      };
    },
    { timeout: 20_000 },
  );
}

/** Meal plans with their per-person prices, for the Experiences page. */
export async function publicMealPlans() {
  "use cache";
  cacheTag("pricing");
  cacheLife("hours");
  const propertyId = await propertyBySlug(process.env.NEXT_PUBLIC_DEFAULT_ORG_SLUG ?? "farmfete");
  return systemPrisma().mealPlanDef.findMany({
    where: { propertyId, isActive: true }, orderBy: { adultPricePaise: "asc" },
    select: { code: true, name: true, meals: true, adultPricePaise: true, childPricePaise: true },
  });
}

export const PublicQuote = z.object({
  property: z.string().min(1).max(60),
  unitId: z.string().uuid(),
  checkIn: date,
  checkOut: date,
  adults: z.coerce.number().int().min(1).max(100),
  childAges: ages,
  pets: z.coerce.number().int().min(0).max(10).default(0),
  mealPlan: z.string().trim().max(10).optional(),
  promoCode: z.string().trim().max(40).optional(),
});

/** The booking-request page: is it free, and the full Direct price breakdown (no PII). */
export async function publicQuote(raw: unknown) {
  const input = PublicQuote.parse(raw);
  const propertyId = await propertyBySlug(input.property);
  return systemPrisma().$transaction(async (db) => {
    const unit = await db.unit.findFirst({ where: { id: input.unitId, propertyId, isActive: true, sellOnline: true }, select: { id: true, name: true, slug: true, kind: true } });
    if (!unit) throw new InvalidRequest("That home isn't available to book online");
    const [avail] = await searchAvailability(db, { propertyId, window: { checkIn: input.checkIn, checkOut: input.checkOut }, guests: 1, onlySellable: true }).then((rows) => rows.filter((r) => r.unitId === unit.id));
    const { quote } = await priceStay(db, {
      propertyId, unitId: unit.id, channel: "DIRECT", checkIn: input.checkIn, checkOut: input.checkOut, adults: input.adults, childAges: input.childAges,
      pets: input.pets, mealPlanCode: input.mealPlan || null, promoCode: input.promoCode || null, actor: "guest",
    });
    return { unit, available: !!avail?.available, quote };
  }, { timeout: 20_000 });
}
