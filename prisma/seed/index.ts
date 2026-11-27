/**
 * Development seed. Run with `npm run db:seed` (or `npm run db:reset`).
 *
 * EVERY RATE, PRICE AND TAX FIGURE HERE IS A PLACEHOLDER. Shivam's rate card and the CA-approved
 * tax profile have not been received (PLAN.md §7 Q2/Q5); nothing below is a business decision.
 *
 * Creates: one organisation / legal entity / property, the 3 units + Entire Farm, one staff user
 * per role, 25 clients, 40 bookings across the past 6 and next 2 months (with meals, folios,
 * verified receipts and cash-basis journals), 30 enquiries and 15 reviews.
 */
import "dotenv/config";
import { randomBytes, createHash } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, Prisma } from "../../src/generated/prisma/client";
import { ROLE_PERMISSIONS, PERMISSIONS } from "../../src/lib/access/catalogue";
import { addDays, fiscalYear, localDate, nightsBetween, stayTimes, todayLocal, yymm, zonedToInstant } from "../../src/lib/format/dates";
import { formatBookingCode } from "../../src/lib/format/booking-code";
import { taxPaise } from "../../src/lib/format/money";
import { toE164 } from "../../src/lib/format/phone";
import { defaultProvisioner, type AuthProvisioner } from "../../src/server/auth/provisioner";
import { ensureGuestLogin } from "../../src/server/guests/ensure-guest-login";
import { claimUnits, createBlock, releaseBookingClaims } from "../../src/server/availability/engine";
import { newFeedToken } from "../../src/server/availability/ical-sync";
import { INDIAN_HOLIDAYS_2026_2027 } from "../../src/lib/pricing/holidays";
import { PAGES } from "../../src/lib/content/pages";
import { CHART } from "../../src/lib/books/chart";
import { recogniseBooking } from "../../src/server/books/post";

// ───────────────────────────── helpers ─────────────────────────────

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const PLACEHOLDER = "PLACEHOLDER — replace from Shivam's rate card";

export type SeedResult = {
  organizationId: string;
  propertyId: string;
  legalEntityId: string;
  staff: Record<"owner" | "manager" | "caretaker" | "kitchen", { userId: string; membershipId: string; email: string }>;
  bookingCount: number;
  contactCount: number;
};

export const SEED_STAFF = {
  owner: { email: "owner@farmfete.test", name: "FarmFete Owner", role: "owner" },
  manager: { email: "manager@farmfete.test", name: "Neha (Manager)", role: "manager" },
  caretaker: { email: "caretaker@farmfete.test", name: "Ramesh (Caretaker)", role: "caretaker" },
  kitchen: { email: "kitchen@farmfete.test", name: "Sunil (Chef)", role: "kitchen" },
} as const;

const FIRST = ["Aarav", "Priya", "Rohan", "Ananya", "Vikram", "Isha", "Kabir", "Meera", "Arjun", "Diya", "Kunal", "Sneha", "Rahul", "Tanvi", "Aditya", "Pooja", "Siddharth", "Nisha", "Varun", "Kavya", "Manish", "Ritika", "Harsh", "Neelam", "Yash"];
const LAST = ["Shah", "Mehta", "Iyer", "Kulkarni", "Desai", "Patil", "Joshi", "Rao", "Nair", "Kapoor", "Gupta", "Reddy", "Bhatt", "Chopra", "Malhotra", "Sinha", "Agarwal", "Pillai", "Banerjee", "Verma", "Saxena", "Pandey", "Jain", "Menon", "Thakur"];
const CITIES = ["Mumbai", "Pune", "Thane", "Navi Mumbai", "Nashik", "Ahmedabad", "Bengaluru", "Hyderabad"];

// ───────────────────────────── seed ─────────────────────────────

export async function runSeed(
  prisma: PrismaClient,
  opts: {
    provisioner?: AuthProvisioner; staffPassword?: string; now?: Date; log?: (m: string) => void;
    /** Go-live setup: the property, homes, roles, chart, settings and website copy, and the Owner (invited by email). No demo guests, bookings or money. */
    production?: { ownerEmail: string; ownerName: string; siteUrl: string };
  } = {},
): Promise<SeedResult> {
  const log = opts.log ?? console.log;
  const provisioner = opts.provisioner ?? defaultProvisioner();
  const staffPassword = opts.staffPassword ?? process.env.SEED_STAFF_PASSWORD;
  const demo = !opts.production;
  if (demo && provisioner.kind === "supabase" && !staffPassword) {
    throw new Error("Set SEED_STAFF_PASSWORD to seed staff users into Supabase Auth");
  }
  const now = opts.now ?? new Date();
  const today = todayLocal("Asia/Kolkata", now);
  const rand = rng(20261118);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

  if (await prisma.organization.findUnique({ where: { slug: "farmfete" } })) {
    throw new Error("Seed data already exists (organization 'farmfete'). Run `npm run db:reset` for a clean database.");
  }

  // Auth identities first (outside the DB transaction: they live in Supabase Auth).
  // production: only the Owner, invited by email (sets their own password); the Owner invites the team in Admin → Staff
  const people = (opts.production
    ? [["owner", { email: opts.production.ownerEmail.trim().toLowerCase(), name: opts.production.ownerName, role: "owner" }]]
    : Object.entries(SEED_STAFF)) as [keyof typeof SEED_STAFF, { email: string; name: string; role: string }][];
  const staffIds = {} as Record<keyof typeof SEED_STAFF, string>;
  for (const [k, s] of people) {
    staffIds[k] = opts.production
      ? await provisioner.inviteStaffUser({ email: s.email, name: s.name, redirectTo: `${opts.production.siteUrl.replace(/\/$/, "")}/auth/confirm?next=/invite/set-password` })
      : await provisioner.createStaffUser({ email: s.email, password: staffPassword ?? "offline", name: s.name });
  }
  log(`auth: ${provisioner.kind} provisioner, ${people.length} staff identit${people.length === 1 ? "y" : "ies"}`);

  const result = await prisma.$transaction(
    async (tx) => {
      // ── organisation, entity, property ─────────────────────────────
      const org = await tx.organization.create({ data: { name: "FarmFete", slug: "farmfete", status: "ACTIVE" } });
      const organizationId = org.id;
      const entity = await tx.legalEntity.create({
        data: {
          organizationId, name: "FarmFete (proprietorship)", entityType: "PROPRIETORSHIP",
          gstStatus: "applied", stateCode: "27", address: "Address to be confirmed", invoicePrefix: "INV",
          effectiveFrom: day("2026-04-01"),
        },
      });
      const property = await tx.property.create({
        data: {
          organizationId, legalEntityId: entity.id, slug: "farmfete", name: "FarmFete",
          addressLine1: "Address to be confirmed", city: "To be confirmed", state: "Maharashtra", pincode: "TBC",
          phone: "+910000000000", email: "stay@farmfete.test",
          checkInTime: "12:30", checkOutTime: "10:30", turnoverBufferMinutes: 120, manualHoldMaxHours: 24,
          settings: { placeholder: true },
        },
      });
      const propertyId = property.id;
      const P = { organizationId, propertyId };
      await tx.propertyEntityPeriod.create({ data: { ...P, legalEntityId: entity.id, effectiveFrom: day("2026-04-01") } });

      // ── roles & staff ───────────────────────────────────────────────
      const roleDefs = [
        { key: "owner", name: "Owner / Admin", baseRole: "OWNER_ADMIN" as const, permissions: [...PERMISSIONS], maxDiscountBp: 3000, maxEventDiscountBp: 2500 },
        { key: "manager", name: "Manager", baseRole: "MANAGER" as const, permissions: [...ROLE_PERMISSIONS.MANAGER], maxDiscountBp: 1000, maxEventDiscountBp: 1000 },
        { key: "caretaker", name: "Caretaker", baseRole: "HOUSEKEEPING" as const, permissions: [...ROLE_PERMISSIONS.HOUSEKEEPING] },
        { key: "kitchen", name: "Kitchen", baseRole: "KITCHEN" as const, permissions: [...ROLE_PERMISSIONS.KITCHEN] },
      ];
      const roles: Record<string, string> = {};
      for (const r of roleDefs) roles[r.key] = (await tx.role.create({ data: { organizationId, isSystem: true, ...r } })).id;

      const staff = {} as SeedResult["staff"];
      for (const [k, s] of people) {
        await tx.user.create({ data: { id: staffIds[k], email: s.email, name: s.name } });
        const m = await tx.membership.create({
          data: {
            organizationId, userId: staffIds[k], roleId: roles[s.role], displayName: s.name, status: "ACTIVE",
            preferredLanguage: k === "caretaker" || k === "kitchen" ? "hi" : "en",
            invitedAt: now, acceptedAt: now, activeFrom: day(addDays(today, -200)),
          },
        });
        if (k !== "owner") await tx.membershipProperty.create({ data: { ...P, membershipId: m.id } });
        staff[k] = { userId: staffIds[k], membershipId: m.id, email: s.email };
      }

      // ── decisions (spec 00): everything open until approved ─────────
      const decisions: [string, string[], string, string[]][] = [
        ["DEC-01", ["A3"], "Unpaid confirmation override", ["booking.unpaid_override"]],
        ["DEC-02", ["C4", "C7"], "Tax slabs (CA validation)", ["tax.invoice.live"]],
        ["DEC-03", ["C5"], "GST tax point on receipts", ["tax.invoice.live"]],
        ["DEC-04", ["D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8"], "Payments, cancellation & refund policy", ["refund.auto", "guest.self_cancel", "voucher", "deposit"]],
        ["DEC-05", ["E1"], "ID count per room and retention trigger", ["checkin.id_enforcement"]],
        ["DEC-06", ["E2"], "Foreign-guest reporting", ["checkin.foreign_report"]],
        ["DEC-07", ["G6"], "Invoicing legal entity", ["tax.invoice.live"]],
        ["DEC-08", ["H1", "H2", "H5"], "Hosting, support owner, budget", []],
        ["DEC-09", ["C8", "B13"], "Child age boundary and event discount cap", ["pricing.child_rates"]],
      ];
      await tx.decisionRecord.createMany({
        data: decisions.map(([code, refs, question, gated]) => ({
          organizationId, code, questionRefs: refs, question, currentText: "See PLAN.md §7", status: "OPEN", gatedFeatures: gated,
        })),
      });

      // ── units (B1). Entire Farm is the whole-property unit; the three homes are its children,
      // so booking one blocks the others through the availability engine. Capacities are
      // placeholders, editable in /admin/units.
      const amenityNames = [
        ["Private lawn", "Outdoors"], ["Bonfire pit", "Outdoors"], ["Swimming pool", "Outdoors"], ["Parking", "Outdoors"],
        ["Air conditioning", "In-room"], ["Wi-Fi", "In-room"], ["Kitchenette", "In-room"], ["Hot water", "In-room"], ["Pet friendly", "Policies"],
      ] as const;
      const amenities: Record<string, string> = {};
      for (const [i, [name, category]] of amenityNames.entries()) {
        amenities[name] = (await tx.amenity.create({ data: { ...P, name, category, sortOrder: i } })).id;
      }
      const unitDefs = [
        { code: "FARM", slug: "entire-farm", name: "Entire Farm", kind: "WHOLE_PROPERTY" as const, bedrooms: 6, bedCount: 9, baseOccupancy: 20, maxOccupancy: 20, bedConfig: "All three homes", nightly: 2400000, extra: 0, instantBook: false, amen: ["Private lawn", "Bonfire pit", "Swimming pool", "Parking", "Wi-Fi", "Pet friendly"] },
        { code: "PAPA", slug: "papas-villa", name: "Papa's Villa", kind: "COTTAGE" as const, bedrooms: 3, bedCount: 4, baseOccupancy: 6, maxOccupancy: 12, bedConfig: "3BHK · 2 King, 2 Queen", nightly: 1200000, extra: 150_000, instantBook: true, amen: ["Air conditioning", "Wi-Fi", "Kitchenette", "Hot water", "Pet friendly", "Parking"] },
        { code: "VANITY", slug: "the-vanity", name: "The Vanity", kind: "COTTAGE" as const, bedrooms: 2, bedCount: 3, baseOccupancy: 4, maxOccupancy: 6, bedConfig: "2BHK · 1 King, 2 Queen", nightly: 850000, extra: 100_000, instantBook: true, amen: ["Air conditioning", "Wi-Fi", "Hot water", "Pet friendly", "Parking"] },
        { code: "NEST", slug: "the-nest", name: "The Nest", kind: "COTTAGE" as const, bedrooms: 1, bedCount: 2, baseOccupancy: 2, maxOccupancy: 4, bedConfig: "1BHK · 1 King, 1 sofa-bed", nightly: 550000, extra: 100_000, instantBook: true, amen: ["Air conditioning", "Wi-Fi", "Hot water", "Parking"] },
      ];
      const units: Record<string, string> = {};
      for (const [i, u] of unitDefs.entries()) {
        const row = await tx.unit.create({
          data: {
            ...P, code: u.code, slug: u.slug, name: u.name, kind: u.kind, parentUnitId: u.kind === "WHOLE_PROPERTY" ? null : units.FARM,
            bedrooms: u.bedrooms, bedCount: u.bedCount, baseOccupancy: u.baseOccupancy, maxOccupancy: u.maxOccupancy, bedConfig: u.bedConfig,
            instantBook: u.instantBook, icalExportToken: newFeedToken(), sortOrder: i * 10,
            shortDesc: u.kind === "WHOLE_PROPERTY" ? "All three homes, the lawns and the pool, just for your group." : `${u.bedrooms}-bedroom home on the farm.`,
          },
        });
        units[u.code] = row.id;
        await tx.unitAmenity.createMany({ data: u.amen.map((a) => ({ ...P, unitId: row.id, amenityId: amenities[a] })) });
      }
      const leavesOf = (code: string) => (code === "FARM" ? [units.PAPA, units.VANITY, units.NEST] : [units[code]]);
      const productDefs = unitDefs.map((u) => ({ slug: u.slug, name: u.name, code: u.code, max: u.maxOccupancy, nightly: u.nightly, extra: u.extra }));

      // add-ons (PLACEHOLDER prices)
      await tx.addOn.createMany({
        data: [
          { ...P, name: "Bonfire evening", priceType: "PER_BOOKING", pricePaise: 150000, taxCategory: "OTHER_SERVICE", needsCaretaker: true, sortOrder: 1, description: PLACEHOLDER },
          { ...P, name: "Birthday decor", priceType: "PER_BOOKING", pricePaise: 350000, taxCategory: "OTHER_SERVICE", needsCaretaker: true, sortOrder: 2, description: PLACEHOLDER },
          { ...P, name: "Barbecue dinner", priceType: "PER_PERSON", pricePaise: 90000, taxCategory: "FOOD", needsKitchen: true, mealType: "BBQ" as const, sortOrder: 3, description: PLACEHOLDER },
          { ...P, name: "Extra mattress", priceType: "PER_NIGHT", pricePaise: 80000, taxCategory: "ACCOMMODATION_WITH_MEALS", needsCaretaker: true, sortOrder: 4, description: PLACEHOLDER },
          { ...P, name: "Pet stay", priceType: "PER_NIGHT", pricePaise: 50000, taxCategory: "OTHER_SERVICE", needsCaretaker: true, sortOrder: 5, description: PLACEHOLDER, isActive: false },
        ],
      });

      // house rules from B12 (approved: the owner set them); cancellation tiers from D4 stay PROPOSED (DEC-04)
      await tx.policy.create({
        data: {
          ...P, kind: "HOUSE_RULES", version: 1, status: "APPROVED", title: "House rules", effectiveFrom: now,
          body: "Pets are welcome.\nSmoking outside only.\nCheck-in 12:30, check-out 10:30.\nPlease respect quiet hours after 10 pm.",
        },
      });
      await tx.policy.create({
        data: {
          ...P, kind: "CANCELLATION", version: 1, status: "PROPOSED", title: "Cancellation policy", decisionCode: "DEC-04", effectiveFrom: now,
          body: "Proposed (D4, awaiting Shivam's policies PDF): more than 15 days before arrival 100% refund; 7–15 days 50%; under 7 days no refund. Non-refundable rate 10% off.",
          rules: { tiers: [{ daysBefore: 15, refundPercent: 100 }, { daysBefore: 7, refundPercent: 50 }, { daysBefore: 0, refundPercent: 0 }], nonRefundableDiscountPercent: 10 },
        },
      });

      // meal plans (C9: per person) & age bands (C8; boundary at 10 pending DEC-09)
      const mealDefs = [
        { code: "EP", name: "Room only", meals: [] as ("BREAKFAST" | "LUNCH" | "SNACKS" | "DINNER")[], adult: 0 },
        { code: "CP", name: "Breakfast", meals: ["BREAKFAST" as const], adult: 45000 },
        { code: "MAP", name: "Breakfast + dinner", meals: ["BREAKFAST" as const, "DINNER" as const], adult: 110000 },
        { code: "AP", name: "All meals", meals: ["BREAKFAST" as const, "LUNCH" as const, "SNACKS" as const, "DINNER" as const], adult: 160000 },
      ];
      const mealPlans: Record<string, { id: string; meals: string[]; adult: number }> = {};
      for (const m of mealDefs) {
        const row = await tx.mealPlanDef.create({ data: { ...P, code: m.code, name: m.name, meals: m.meals, adultPricePaise: m.adult, childPricePaise: Math.round(m.adult / 2) } });
        mealPlans[m.code] = { id: row.id, meals: m.meals, adult: m.adult };
      }
      await tx.ageBand.createMany({
        data: [
          { ...P, label: "Under 5 (free)", minAge: 0, maxAge: 4, ratePercentBp: 0, countsTowardOccupancy: false, policyVersion: 1 },
          { ...P, label: "5 to 9 (half)", minAge: 5, maxAge: 9, ratePercentBp: 5000, policyVersion: 1 },
          { ...P, label: "10+ (adult)", minAge: 10, maxAge: null, ratePercentBp: 10000, policyVersion: 1 },
        ],
      });

      // ── pricing (PLACEHOLDERS until Shivam's rate card; every value is editable in /admin/pricing) ──
      const plans = {
        DIRECT: (await tx.ratePlan.create({ data: { ...P, code: "DIRECT", name: "Direct", channel: "DIRECT", adjustBp: 0, sortOrder: 1 } })).id,
        OTA: (await tx.ratePlan.create({ data: { ...P, code: "OTA", name: "OTA", channel: "OTA", adjustBp: 1800, sortOrder: 2 } })).id,
        CORPORATE: (await tx.ratePlan.create({ data: { ...P, code: "CORPORATE", name: "Corporate", channel: "CORPORATE", adjustBp: 500, sortOrder: 3 } })).id,
      };
      const products: Record<string, { id: string; units: string[]; nightly: number; max: number }> = {};
      for (const p of productDefs) {
        const weekend = Math.round((p.nightly * 1.15) / 100) * 100;
        await tx.unitRate.create({
          data: {
            ...P, unitId: units[p.code], kind: "STAY", basePaise: p.nightly, friPaise: weekend, satPaise: weekend, sunPaise: null,
            extraAdultPaise: p.extra, extraChildPaise: p.extra, petPaise: 50_000,
            floorPaise: Math.round(p.nightly * 0.7), ceilingPaise: p.nightly * 2, sourceDocument: PLACEHOLDER,
          },
        });
        products[p.slug] = { id: units[p.code], units: leavesOf(p.code), nightly: p.nightly, max: p.max };
      }
      await tx.unitRate.create({ data: { ...P, unitId: units.FARM, kind: "DAY_EVENT", basePaise: 3_000_000, extraAdultPaise: 50_000, sourceDocument: PLACEHOLDER } });
      await tx.pricingRule.createMany({
        data: [
          { ...P, kind: "OCCUPANCY", name: "High demand", thresholdBp: 4500, adjustBp: 1000 },
          { ...P, kind: "LAST_MINUTE", name: "Last minute", days: 3, adjustBp: -1000 },
          { ...P, kind: "EARLY_BIRD", name: "Early bird", days: 60, adjustBp: -500 },
          { ...P, kind: "LENGTH_OF_STAY", name: "2+ nights", minNights: 2, adjustBp: -500 },
          { ...P, kind: "LENGTH_OF_STAY", name: "4+ nights", minNights: 4, adjustBp: -1000 },
          { ...P, kind: "REPEAT_GUEST", name: "Welcome back (2nd stay)", adjustBp: -500, minStays: 2 },
          { ...P, kind: "REPEAT_GUEST", name: "Welcome back (4th stay)", adjustBp: -1000, minStays: 4 },
        ],
      });
      await tx.season.createMany({
        data: INDIAN_HOLIDAYS_2026_2027.map((h) => ({
          ...P, name: h.name, kind: h.kind, startDate: day(h.startDate), endDate: day(h.endDate), adjustType: "PERCENT" as const, adjustValue: h.adjustBp,
          priority: h.kind === "FESTIVAL" ? 1 : 0, minNights: h.minNights, source: `holidays:${h.key}`, note: `${h.note} · uplift is a placeholder`,
        })),
      });
      await tx.stayRule.create({
        data: { ...P, name: "No Saturday check-ins", weekdays: [6], closedToArrival: true, reason: "Example from the brief; switched off until the owner decides", isActive: false, createdByMembershipId: staff.owner.membershipId },
      });
      await tx.coupon.createMany({
        data: [
          { ...P, code: "WELCOME10", type: "PERCENT", value: 1000, description: "10% off direct bookings of 2+ nights", minNights: 2, channels: ["DIRECT"], maxUses: 50, createdByMembershipId: staff.owner.membershipId },
          { ...P, code: "MONSOON2000", type: "FLAT", value: 200_000, description: "₹2,000 off monsoon stays of 3+ nights", minNights: 3, stayFrom: day("2027-06-15"), stayTo: day("2027-09-30"), maxUses: 30, createdByMembershipId: staff.owner.membershipId },
        ],
      });

      // tax profile: DRAFT placeholder, never used for live invoices (DEC-02/03). Slab on value per
      // unit per day (Q5): up to ₹7,500 → 5%, above → 18%; meals follow the room. Awaiting the CA.
      const taxProfile = await tx.taxProfile.create({
        data: { organizationId, legalEntityId: entity.id, name: "PLACEHOLDER — awaiting CA sign-off", status: "DRAFT", effectiveFrom: day("2026-04-01") },
      });
      const T = { organizationId, taxProfileId: taxProfile.id, note: "placeholder (Q5)" };
      await tx.taxRule.createMany({
        data: [
          { ...T, category: "ACCOMMODATION_WITH_MEALS", maxUnitDayPaise: 750_000, rateBp: 500, sacCode: "9963" },
          { ...T, category: "ACCOMMODATION_WITH_MEALS", minUnitDayPaise: 750_001, rateBp: 1800, sacCode: "9963" },
          { ...T, category: "ACCOMMODATION_ROOM_ONLY", maxUnitDayPaise: 750_000, rateBp: 500, sacCode: "9963" },
          { ...T, category: "ACCOMMODATION_ROOM_ONLY", minUnitDayPaise: 750_001, rateBp: 1800, sacCode: "9963" },
          { ...T, category: "FOOD", rateBp: 500, sacCode: "9963" },
          { ...T, category: "EVENT", rateBp: 1800, sacCode: "9963" },
          { ...T, category: "OTHER_SERVICE", rateBp: 1800, sacCode: "9997" },
        ],
      });

      // ── chart of accounts (src/lib/books/chart.ts; ADR-0011) ─────────
      const keyed: Record<string, string> = {};
      for (const c of CHART) {
        keyed[c.key] = (await tx.ledgerAccount.create({
          data: {
            organizationId, legalEntityId: entity.id, code: c.code, name: c.name, type: c.type, subtype: c.subtype as Prisma.LedgerAccountCreateInput["subtype"], systemKey: c.key, isSystem: true,
            costBehaviour: c.costBehaviour ?? "NOT_APPLICABLE",
            custodianMembershipId: c.custodian === "owner" ? staff.owner.membershipId : c.custodian === "caretaker" ? (staff.caretaker?.membershipId ?? null) : c.custodian === "manager" ? (staff.manager?.membershipId ?? null) : null,
            propertyId: c.custodian === "caretaker" ? propertyId : null,
          },
        })).id;
      }
      const A = {
        cashAdmin: keyed.cash_owner, cashCaretaker: keyed.cash_property, bank: keyed.bank_hdfc, clearing: keyed.razorpay,
        advances: keyed.guest_advances, deposits: keyed.deposits, staffPayable: keyed.staff_payable,
        kitchen: keyed.fnb_purchases, fuel: keyed.diesel, upkeep: keyed.repairs,
      };
      const toRecognise: string[] = [];

      // sequences (journal / receipt numbers per FY)
      const seq: Record<string, number> = {};
      const next = (k: string) => (seq[k] = (seq[k] ?? 0) + 1);
      async function postJournal(args: {
        date: string; memo: string; sourceType: Prisma.JournalEntryCreateInput["sourceType"]; sourceId: string;
        lines: { accountId: string; debit?: number; credit?: number; bookingId?: string; contactId?: string; membershipId?: string }[];
      }) {
        const fy = fiscalYear(args.date);
        const je = await tx.journalEntry.create({
          data: {
            organizationId, propertyId, legalEntityId: entity.id, number: `JV/${fy}/${String(next(`jv:${fy}`)).padStart(6, "0")}`,
            effectiveDate: day(args.date), memo: args.memo, sourceType: args.sourceType, sourceId: args.sourceId,
          },
        });
        await tx.journalLine.createMany({
          data: args.lines.filter((l) => (l.debit ?? 0) > 0 || (l.credit ?? 0) > 0).map((l) => ({
            organizationId, propertyId, journalEntryId: je.id, accountId: l.accountId,
            debitPaise: l.debit ?? 0, creditPaise: l.credit ?? 0, bookingId: l.bookingId, contactId: l.contactId, membershipId: l.membershipId,
          })),
        });
        return je.id;
      }

      // demo data from here (development, tests); the go-live setup skips it
      const occupied = new Map<string, [string, string][]>(); // unitId -> [checkIn, checkOut)
      const free = (unitIds: string[], ci: string, co: string) =>
        unitIds.every((u) => (occupied.get(u) ?? []).every(([a, b]) => co <= a || ci >= b));
      const take = (unitIds: string[], ci: string, co: string) => unitIds.forEach((u) => occupied.set(u, [...(occupied.get(u) ?? []), [ci, co]]));
      const counters: Record<string, number> = {};
      let bookingCount = 0;
      const firstBookingContacts = new Set<string>();
      const contacts: { id: string; name: string; hasEmail: boolean }[] = [];
      if (demo) {
      // ── contacts (25) ───────────────────────────────────────────────
      for (let i = 0; i < 25; i++) {
        const first = FIRST[i];
        const last = LAST[(i * 7) % LAST.length];
        const phone = toE164(`9${String(800000000 + i * 104729).slice(0, 9)}`)!;
        const hasEmail = i % 3 !== 2;
        const c = await tx.contact.create({
          data: {
            organizationId, propertyId, firstName: first, lastName: last, phoneE164: phone,
            email: hasEmail ? `${first}.${last}${i}@example.com`.toLowerCase() : null,
            city: pick(CITIES), source: pick(["WEBSITE", "WHATSAPP", "PHONE", "INSTAGRAM", "REFERRAL", "OTA"] as const),
            tags: i % 5 === 0 ? ["repeat"] : [], birthday: i % 4 === 0 ? day(`19${80 + (i % 15)}-0${1 + (i % 9)}-1${i % 9}`) : null,
          },
        });
        await tx.contactConsent.create({
          data: { organizationId, propertyId, contactId: c.id, purpose: "TRANSACTIONAL_WHATSAPP", state: "GRANTED", source: "booking_form", capturedAt: now },
        });
        contacts.push({ id: c.id, name: `${first} ${last}`, hasEmail });
      }

      // ── bookings (40) ───────────────────────────────────────────────
      type Slot = { product: string; checkIn: string; checkOut: string };

      const slots: Slot[] = [];
      const tryPlace = (product: string, ci: string, nights: number) => {
        const co = addDays(ci, nights);
        if (!free(products[product].units, ci, co)) return false;
        take(products[product].units, ci, co);
        slots.push({ product, checkIn: ci, checkOut: co });
        return true;
      };
      // fixed anchors: in-house now, arriving within 3 days, two manual holds later
      tryPlace("the-nest", addDays(today, -1), 3);
      tryPlace("the-vanity", addDays(today, 2), 2);
      const windowStart = addDays(today, -183);
      const span = 183 + 61;
      for (let i = 0; slots.length < 40 && i < 400; i++) {
        const ci = addDays(windowStart, Math.floor((i % 40) * (span / 40)) + int(0, 4) + Math.floor(i / 40));
        if (ci > addDays(today, 58)) continue;
        const product = pick(["papas-villa", "papas-villa", "the-vanity", "the-vanity", "the-nest", "the-nest", "the-nest", "entire-farm"]);
        tryPlace(product, ci, int(1, 4));
      }
      slots.sort((a, b) => a.checkIn.localeCompare(b.checkIn));
      if (slots.length !== 40) throw new Error(`could only place ${slots.length} bookings`);

      const past = slots.filter((s) => s.checkOut <= today);
      const cancelledIdx = new Set([past[3], past[11]].filter(Boolean).map((s) => slots.indexOf(s)));
      const noShowIdx = new Set([past[7]].filter(Boolean).map((s) => slots.indexOf(s)));
      const future = slots.filter((s) => s.checkIn > addDays(today, 3));
      const heldIdx = new Set(future.slice(-2).map((s) => slots.indexOf(s)));

      const receiptSeq: Record<string, number> = {};
      const closedBookings: { id: string; contactId: string; checkOut: string; name: string }[] = [];

      for (const [i, s] of slots.entries()) {
        const prod = products[s.product];
        const contact = contacts[i % 25 === 24 ? 3 : (i * 11) % 24]; // some repeat guests; contact 24 never books
        const nights = nightsBetween(s.checkIn, s.checkOut);
        const createdAt = zonedToInstant(addDays(s.checkIn, -int(3, 40)), "11:00");
        const createdAtSafe = createdAt > now ? new Date(now.getTime() - 3_600_000) : createdAt;
        const ym = yymm(createdAtSafe);
        counters[ym] = (counters[ym] ?? 0) + 1;
        const code = formatBookingCode("FF", ym, counters[ym]);

        const status: Prisma.BookingCreateInput["status"] = cancelledIdx.has(i) ? "CANCELLED"
          : noShowIdx.has(i) ? "NO_SHOW"
          : heldIdx.has(i) ? "HELD"
          : s.checkOut <= today ? "CLOSED"
          : s.checkIn <= today ? "CHECKED_IN"
          : s.checkIn <= addDays(today, 3) ? "PRE_ARRIVAL"
          : "CONFIRMED";
        const paid = !["CANCELLED", "HELD"].includes(status);
        const mealCode = pick(["CP", "CP", "MAP", "MAP", "AP", "EP"]);
        const adults = Math.min(int(2, 6), prod.max - 1);
        const childAges = rand() < 0.4 ? [int(2, 12)] : [];
        const times = stayTimes(s.checkIn, s.checkOut, { checkInTime: "12:30", checkOutTime: "10:30", bufferMinutes: 120 });

        const booking = await tx.booking.create({
          data: {
            ...P, code, contactId: contact.id, kind: "STAY", status, paymentState: paid ? "PAID" : "UNPAID",
            source: pick(["WEBSITE", "PHONE", "WHATSAPP", "REFERRAL"] as const),
            startAt: times.startAt, endAt: times.endAt, checkInDate: day(s.checkIn), checkOutDate: day(s.checkOut),
            adults, childAges,
            holdExpiresAt: status === "HELD" ? new Date(now.getTime() + 20 * 3_600_000) : null,
            holdReason: status === "HELD" ? "Awaiting bank transfer" : null,
            policySnapshot: { placeholder: true, cancellation: "pending DEC-04", houseRules: "draft" },
            taxProfileId: taxProfile.id,
            confirmedAt: paid ? new Date(createdAtSafe.getTime() + 3_600_000) : null,
            checkedInAt: ["CHECKED_IN", "CLOSED"].includes(status) ? times.startAt : null,
            checkedOutAt: status === "CLOSED" ? times.endAt : null,
            closedAt: status === "CLOSED" ? times.endAt : null,
            cancelledAt: status === "CANCELLED" ? new Date(times.startAt.getTime() - 5 * 86_400_000) : null,
            cancelReason: status === "CANCELLED" ? "Guest changed plans before paying" : null,
            noShowAt: status === "NO_SHOW" ? new Date(times.startAt.getTime() + 86_400_000) : null,
            createdByMembershipId: staff.manager.membershipId,
            createdAt: createdAtSafe,
          },
        });
        bookingCount++;
        const bu = await tx.bookingUnit.create({
          data: { ...P, bookingId: booking.id, unitId: prod.id, ratePlanId: plans.DIRECT, mealPlanId: mealPlans[mealCode].id, adults, childAges },
        });
        const claimActive = !["CANCELLED", "NO_SHOW"].includes(status);
        // Through the availability engine, like every other writer of inventory.
        await claimUnits(tx, {
          propertyId, unitId: prod.id, window: { checkIn: s.checkIn, checkOut: s.checkOut }, now,
          kind: status === "HELD" ? "MANUAL_HOLD" : "BOOKING", bookingUnitId: bu.id,
          holdExpiresAt: status === "HELD" ? booking.holdExpiresAt : null,
        });
        if (!claimActive) {
          await releaseBookingClaims(tx, { bookingId: booking.id, reason: status === "CANCELLED" ? "cancelled" : "no_show", now: booking.cancelledAt ?? booking.noShowAt ?? now });
        }
        await tx.bookingStatusHistory.create({
          data: { ...P, bookingId: booking.id, fromStatus: null, toStatus: status, trigger: "seed.import", actorMembershipId: staff.manager.membershipId },
        });

        // guests
        const diets = ["VEG", "VEG", "NON_VEG", "JAIN"] as const;
        await tx.bookingGuest.createMany({
          data: [
            { ...P, bookingId: booking.id, fullName: contact.name, isPrimary: true, age: int(28, 60), diet: pick(diets) },
            ...Array.from({ length: Math.min(adults - 1, 3) }, (_, k) => ({
              ...P, bookingId: booking.id, fullName: `${pick(FIRST)} ${contact.name.split(" ")[1]}`, age: int(20, 65), diet: pick(diets),
              allergyNotes: k === 0 && rand() < 0.3 ? "Peanut allergy" : null,
            })),
            ...childAges.map((age) => ({ ...P, bookingId: booking.id, fullName: `Child (${age})`, age, diet: "VEG" as const })),
          ],
        });

        // STAY folio: nights + meals (+5% PLACEHOLDER tax)
        const folio = await tx.folio.create({ data: { ...P, bookingId: booking.id, kind: "STAY", isClosed: status === "CLOSED" } });
        const plan = mealPlans[mealCode];
        const childMealUnits = childAges.filter((a) => a >= 5 && a <= 9).length * 0.5 + childAges.filter((a) => a >= 10).length;
        const lines: Prisma.FolioLineCreateManyInput[] = [];
        let accTaxable = 0, mealTaxable = 0, tax = 0;
        for (let n = 0; n < nights; n++) {
          const d = addDays(s.checkIn, n);
          const weekend = [5, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay());
          const nightly = weekend ? Math.round(prod.nightly * 1.15) : prod.nightly;
          const t1 = taxPaise(nightly, 500);
          lines.push({ ...P, folioId: folio.id, kind: "ACCOMMODATION", serviceDate: day(d), description: `${s.product} night ${n + 1} (${PLACEHOLDER})`, quantity: 1, unitPricePaise: nightly, amountPaise: nightly, taxCategory: "ACCOMMODATION_WITH_MEALS", taxRateBp: 500, taxPaise: t1, sourceType: "seed", sourceId: null });
          accTaxable += nightly; tax += t1;
          if (plan.adult > 0) {
            const persons = adults + childMealUnits;
            const amount = Math.round(plan.adult * persons);
            const t2 = taxPaise(amount, 500);
            lines.push({ ...P, folioId: folio.id, kind: "MEAL", serviceDate: day(d), description: `${mealCode} meals × ${persons} persons`, quantity: new Prisma.Decimal(persons), unitPricePaise: plan.adult, amountPaise: amount, taxCategory: "ACCOMMODATION_WITH_MEALS", taxRateBp: 500, taxPaise: t2 });
            mealTaxable += amount; tax += t2;
          }
        }
        await tx.folioLine.createMany({ data: lines });
        const total = accTaxable + mealTaxable + tax;

        if (paid) {
          const method = pick(["GATEWAY", "GATEWAY", "UPI_TO_BANK", "UPI_TO_BANK", "CASH", "BANK_TRANSFER"] as const);
          const depositAccountId = method === "GATEWAY" ? A.clearing : method === "CASH" ? A.cashCaretaker : A.bank;
          const receivedAt = new Date(createdAtSafe.getTime() + 2_700_000);
          const fy = fiscalYear(localDate(receivedAt));
          receiptSeq[fy] = (receiptSeq[fy] ?? 0) + 1;
          const offline = method !== "GATEWAY";
          const receipt = await tx.receipt.create({
            data: {
              ...P, legalEntityId: entity.id, contactId: contact.id, method, purpose: "STAY", status: "VERIFIED",
              amountPaise: total, receivedAt, depositAccountId,
              payerReference: offline ? `UTR${int(100000000, 999999999)}` : null,
              providerTxnId: offline ? null : `pay_${randomBytes(7).toString("hex")}`,
              receiptNumber: `RCPT/${fy}/${String(receiptSeq[fy]).padStart(4, "0")}`,
              enteredByMembershipId: offline ? (method === "CASH" ? staff.caretaker.membershipId : staff.manager.membershipId) : null,
              verifiedByMembershipId: offline ? staff.owner.membershipId : null,
              verifiedAt: new Date(receivedAt.getTime() + 600_000),
            },
          });
          await tx.receiptAllocation.create({
            data: { ...P, receiptId: receipt.id, bookingId: booking.id, folioId: folio.id, amountPaise: total, taxableAmountPaise: accTaxable + mealTaxable, taxPaise: tax },
          });
          const jeId = await postJournal({
            date: localDate(receivedAt), memo: `Receipt ${receipt.receiptNumber} for ${code}`, sourceType: "RECEIPT", sourceId: receipt.id,
            lines: [
              { accountId: depositAccountId, debit: total, bookingId: booking.id, contactId: contact.id },
              { accountId: A.advances, credit: total, bookingId: booking.id, contactId: contact.id },
            ],
          });
          await tx.receipt.update({ where: { id: receipt.id }, data: { journalEntryId: jeId } });
          if (status === "NO_SHOW") {
            // the bill becomes the retained advance (as settleBooking does for a no-show)
            await tx.folioLine.updateMany({ where: { folioId: folio.id }, data: { voidedAt: booking.noShowAt!, voidReason: "No-show" } });
            await tx.folioLine.create({ data: { ...P, folioId: folio.id, kind: "CANCELLATION_FEE", serviceDate: day(s.checkIn), description: "No-show: advance retained", quantity: 1, unitPricePaise: total, amountPaise: total, taxCategory: "OTHER_SERVICE", taxRateBp: 0, taxPaise: 0, sourceType: "retained" } });
          }
        }
        if (status === "CLOSED" || status === "NO_SHOW") toRecognise.push(booking.id);

        // in-house guests have an open EXTRAS folio (unpaid; settled at checkout)
        if (status === "CHECKED_IN") {
          const extras = await tx.folio.create({ data: { ...P, bookingId: booking.id, kind: "EXTRAS" } });
          await tx.folioLine.createMany({
            data: [
              { ...P, folioId: extras.id, kind: "ALA_CARTE", serviceDate: day(today), description: "Masala chai × 4", quantity: 4, unitPricePaise: 6000, amountPaise: 24000, taxCategory: "FOOD", taxRateBp: 500, taxPaise: 1200, sourceType: "seed" },
              { ...P, folioId: extras.id, kind: "ADDON", serviceDate: day(today), description: "Bonfire evening", quantity: 1, unitPricePaise: 150000, amountPaise: 150000, taxCategory: "OTHER_SERVICE", taxRateBp: 500, taxPaise: 7500, sourceType: "seed" },
            ],
          });
        }

        // meals for the kitchen board
        if (claimActive && status !== "HELD" && plan.meals.length) {
          const services: Prisma.MealServiceCreateManyInput[] = [];
          for (let n = 0; n <= nights; n++) {
            const d = addDays(s.checkIn, n);
            for (const meal of plan.meals) {
              if (meal === "BREAKFAST" && n === 0) continue; // first morning: not yet arrived
              if (meal !== "BREAKFAST" && n === nights) continue; // checkout day: left after breakfast
              const veg = Math.ceil((adults + childAges.length) * 0.7);
              services.push({
                ...P, date: day(d), mealType: meal as Prisma.MealServiceCreateManyInput["mealType"], population: "GUEST", bookingId: booking.id,
                plannedAdults: adults, plannedChildren: childAges.length,
                dietCounts: { VEG: veg, NON_VEG: adults + childAges.length - veg },
                status: d < today ? "SERVED" : "PLANNED", actualServings: d < today ? adults + childAges.length : null,
              });
            }
          }
          await tx.mealService.createMany({ data: services });
        }

        if (status === "CLOSED") closedBookings.push({ id: booking.id, contactId: contact.id, checkOut: s.checkOut, name: contact.name });
        firstBookingContacts.add(contact.id);
      }

      // ── expenses (on-the-spot, cash basis) ───────────────────────────
      for (let k = 0; k < 12; k++) {
        const d = addDays(today, -int(1, 170));
        const kind = pick([["kitchen", A.kitchen, "Vegetables & dairy"], ["fuel", A.fuel, "Generator diesel"], ["upkeep", A.upkeep, "Plumbing repair"]] as const);
        const amount = int(800, 9000) * 100;
        const byCaretaker = k % 2 === 0;
        const spender = byCaretaker ? staff.caretaker : staff.manager;
        const exp = await tx.expense.create({
          data: {
            organizationId, propertyId, legalEntityId: entity.id, categoryAccountId: kind[1], status: "PAID",
            description: kind[2], amountPaise: amount, taxPaise: 0, totalPaise: amount,
            incurredAt: zonedToInstant(d, "10:00"), fundingSource: byCaretaker ? "CASH_CUSTODY" : "STAFF_PERSONAL",
            fundingAccountId: byCaretaker ? A.cashCaretaker : null,
            spentByMembershipId: spender.membershipId, approvedByMembershipId: staff.owner.membershipId, approvedAt: zonedToInstant(d, "18:00"),
          },
        });
        const jeId = await postJournal({
          date: d, memo: `${kind[2]} (${byCaretaker ? "caretaker cash" : "manager paid personally"})`, sourceType: "EXPENSE", sourceId: exp.id,
          lines: [
            { accountId: kind[1], debit: amount },
            byCaretaker
              ? { accountId: A.cashCaretaker, credit: amount, membershipId: spender.membershipId }
              : { accountId: A.staffPayable, credit: amount, membershipId: spender.membershipId },
          ],
        });
        await tx.expense.update({ where: { id: exp.id }, data: { journalEntryId: jeId } });
      }

      // ── enquiries (30) ───────────────────────────────────────────────
      const statuses = ["NEW", "NEW", "CONTACTED", "QUALIFIED", "QUOTED", "AWAITING_DECISION", "WON", "LOST", "LOST", "EXPIRED"] as const;
      for (let k = 0; k < 30; k++) {
        const known = k % 3 === 0 ? contacts[(k * 5) % 25] : null;
        const name = known?.name ?? `${pick(FIRST)} ${pick(LAST)}`;
        const st = statuses[k % statuses.length];
        const start = addDays(today, int(-20, 75));
        const enq = await tx.enquiry.create({
          data: {
            organizationId, propertyId, contactId: known?.id, channel: pick(["WEBSITE", "WHATSAPP", "PHONE", "INSTAGRAM", "OTA"] as const),
            name, phoneE164: toE164(`7${String(700000000 + k * 7919).slice(0, 9)}`), productInterest: pick(productDefs).name,
            adults: int(2, 12), childAges: rand() < 0.3 ? [int(3, 11)] : [], budgetPaise: rand() < 0.4 ? int(10, 60) * 100000 : null,
            message: pick(["Is the villa available for a long weekend?", "Do you allow pets?", "Birthday celebration for 10 people", "Corporate offsite enquiry", "Rates for Entire Farm?"]),
            status: st, lostReason: st === "LOST" ? pick(["Price", "Dates unavailable", "Chose another property"]) : null,
            assigneeMembershipId: staff.manager.membershipId,
            nextFollowUpAt: ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "AWAITING_DECISION"].includes(st) ? zonedToInstant(addDays(today, int(0, 7)), "11:00") : null,
            createdAt: zonedToInstant(addDays(start, -int(5, 30)) < today ? addDays(start, -int(5, 30)) : today, "09:30"),
          },
        });
        await tx.enquiryDate.create({ data: { organizationId, propertyId, enquiryId: enq.id, startDate: day(start), endDate: day(addDays(start, int(1, 3))) } });
        if (rand() < 0.3) await tx.enquiryDate.create({ data: { organizationId, propertyId, enquiryId: enq.id, startDate: day(addDays(start, 7)), endDate: day(addDays(start, 9)), isPrimary: false } });
      }

      // ── reviews (15) on closed stays ─────────────────────────────────
      const ratings = [5, 5, 5, 5, 5, 5, 5, 5, 5, 4, 4, 4, 3, 3, 2];
      for (const [k, b] of closedBookings.slice(-15).entries()) {
        const rating = ratings[k];
        const consent = rating >= 4 && k % 4 !== 3;
        const publish = consent && k < 9;
        let improvementTaskId: string | null = null;
        if (rating <= 3) {
          const due = zonedToInstant(addDays(today, 3), "18:00");
          improvementTaskId = (await tx.task.create({
            data: { ...P, kind: "GUEST_REQUEST", title: `Follow up ${rating}★ feedback from ${b.name}`, state: "ASSIGNED", priority: "HIGH", bookingId: b.id, assigneeMembershipId: staff.manager.membershipId, originalDueAt: due, dueAt: due },
          })).id;
        }
        await tx.reviewInvite.create({
          data: { ...P, bookingId: b.id, tokenHash: createHash("sha256").update(randomBytes(16)).digest("hex"), sentAt: zonedToInstant(addDays(b.checkOut, 1), "11:00"), expiresAt: zonedToInstant(addDays(b.checkOut, 31), "11:00") },
        });
        await tx.review.create({
          data: {
            ...P, bookingId: b.id, contactId: b.contactId, rating,
            subRatings: { cleanliness: Math.min(5, rating + (k % 2)), food: rating, staff: Math.min(5, rating + 1), value: Math.max(1, rating - (k % 2)) },
            body: rating >= 4 ? pick(["Lovely stay, the food was outstanding.", "Peaceful farm, kids loved the animals.", "Ramesh was very helpful. Will come back!"]) : pick(["Room was not ready at check-in.", "Hot water was intermittent.", "Food was good but service slow."]),
            authorDisplayName: `${b.name.split(" ")[0]} ${b.name.split(" ")[1][0]}.`,
            publicationConsent: consent,
            state: rating <= 3 ? "ACTION_ASSIGNED" : "TRIAGED",
            publishState: publish ? "PUBLISHED" : consent ? "AWAITING_APPROVAL" : "NOT_ELIGIBLE",
            approvedByMembershipId: publish ? staff.owner.membershipId : null,
            publishedAt: publish ? zonedToInstant(addDays(b.checkOut, 3), "10:00") : null,
            improvementTaskId,
            createdAt: zonedToInstant(addDays(b.checkOut, 1), "20:00"),
          },
        });
      }

      } // demo

      // ── website content (Admin > Website Content). Copy states only what's known; location,
      // contact channels and photos stay empty until the owner adds them. ──
      for (const pg of PAGES) {
        await tx.page.create({
          data: { ...P, slug: pg.slug, title: pg.name, blocks: Object.fromEntries(pg.fields.map((f) => [f.key, f.default])), seoTitle: pg.seoTitle, seoDesc: pg.seoDesc, status: "PUBLISHED", publishedAt: now },
        });
      }
      await tx.siteSettings.create({ data: { ...P, tagline: "A family farmstay: three homes, or the whole farm" } });
      // What guests are told (Admin → Messages → Settings). Placeholders: fill in before launch.
      await tx.guestInfo.create({
        data: { ...P, caretakerName: demo ? "Ramesh" : null, caretakerMembershipId: staff.caretaker?.membershipId ?? null, emergencyContacts: "Ambulance: 108\nPolice: 112", whatToCarry: "Torch, mosquito repellent, a warm layer for the evening", alertEscalationMinutes: 60, digestHour: 8, marketingEnabled: false },
      });
      const addOnId = async (name: string) => (await tx.addOn.findFirst({ where: { propertyId, name }, select: { id: true } }))?.id ?? null;
      const items: { collection: "HIGHLIGHT" | "EXPERIENCE" | "EVENT_TYPE" | "INSTAGRAM"; title: string; body?: string; addOn?: string; linkUrl?: string }[] = [
        { collection: "HIGHLIGHT", title: "One home, or the whole farm", body: "Papa's Villa, The Vanity and The Nest can be booked on their own, or all together when you come as a big group." },
        { collection: "HIGHLIGHT", title: "Pets come too", body: "Dogs are welcome in the homes and on the lawns." },
        { collection: "HIGHLIGHT", title: "Meals from our kitchen", body: "Breakfast, lunch and dinner cooked here, priced per person per night." },
        { collection: "HIGHLIGHT", title: "A pool and open lawns", body: "Room for the children to run and the grown-ups to do nothing." },
        { collection: "HIGHLIGHT", title: "Bonfires after dark", body: "Ask for a bonfire evening and we'll set it up on the lawn." },
        { collection: "EXPERIENCE", title: "Farm meals", body: "Pick room only, breakfast, breakfast and dinner, or all meals when you book.", linkUrl: "/experiences#meals" },
        { collection: "EXPERIENCE", title: "Bonfire evening", body: "A fire on the lawn, set up and looked after by our caretaker.", addOn: "Bonfire evening" },
        { collection: "EXPERIENCE", title: "Barbecue dinner", body: "Grilled outdoors for your group, priced per person.", addOn: "Barbecue dinner" },
        { collection: "EXPERIENCE", title: "Birthday decor", body: "Balloons, lights and a cake table, ready when you arrive.", addOn: "Birthday decor" },
        { collection: "EXPERIENCE", title: "Events and celebrations", body: "Birthdays, offsites and family functions, quoted to your plans.", linkUrl: "/events" },
        { collection: "EVENT_TYPE", title: "Birthdays", body: "Decor, cake table, bonfire and a long dinner on the lawn." },
        { collection: "EVENT_TYPE", title: "Team offsites", body: "Take the entire farm for a day or a weekend: space to meet, eat and switch off." },
        { collection: "EVENT_TYPE", title: "Pre-wedding and family functions", body: "Mehendi, haldi or a get-together before the big day, with the whole farm to yourselves." },
        { collection: "EVENT_TYPE", title: "Anniversaries and small gatherings", body: "A quiet celebration for a few, or a full house for many." },
      ];
      for (const [i, it] of items.entries()) {
        await tx.contentItem.create({
          data: { ...P, collection: it.collection, title: it.title, body: it.body ?? null, addOnId: it.addOn ? await addOnId(it.addOn) : null, linkUrl: it.linkUrl ?? null, sortOrder: i * 10 },
        });
      }
      const faqs: { q: string; a: string; c: string; featured?: boolean }[] = [
        { c: "Your stay", q: "What are the check-in and check-out times?", a: "Check-in is from 12:30 pm and check-out is by 10:30 am. We need the two hours in between to clean and prepare the home for the next guests.", featured: true },
        { c: "Your stay", q: "Can we bring our dog?", a: "Yes. Pets are welcome. Tell us when you book so we can add the pet charge and keep the home ready.", featured: true },
        { c: "Your stay", q: "Can we book all three homes together?", a: "Yes. Book the Entire Farm and you get every home, the lawns and the pool for your group. When the farm is booked as a whole, no other guests stay.", featured: true },
        { c: "Your stay", q: "Is smoking allowed?", a: "Only outdoors. Please don't smoke inside the homes." },
        { c: "Meals", q: "Do you serve meals?", a: "Yes. Choose a meal plan when you book: room only, breakfast, breakfast and dinner, or all meals. Meals are priced per person per night." },
        { c: "Meals", q: "How are children charged?", a: "Children under 5 stay and eat free. Children from 5 to 9 are charged half for meals and as extra guests. From 10 years they're charged as adults." },
        { c: "Booking and payment", q: "How do I confirm a booking?", a: "Pick your dates and home, and we'll hold them for you while you pay. A booking is confirmed once the full payment is received.", featured: true },
        { c: "Booking and payment", q: "What is your cancellation policy?", a: "See our cancellation policy page. The terms that apply to your booking are shown before you pay." },
        { c: "Booking and payment", q: "Are prices inclusive of GST?", a: "Prices are shown before GST. GST is added at checkout and shown on your bill." },
        { c: "Events", q: "Can we host a party or event?", a: "Yes, with the Entire Farm booked. Tell us about your event on the Events page and we'll send a quote." },
      ];
      for (const [i, f] of faqs.entries()) {
        await tx.faq.create({ data: { ...P, question: f.q, answer: f.a, category: f.c, isFeatured: !!f.featured, sortOrder: i * 10 } });
      }

      if (demo) {
      // two maintenance blocks on free nights in the coming weeks, through the engine
      const blocked: string[] = [];
      for (const [code, reason] of [["NEST", "Geyser replacement"], ["VANITY", "Repainting the verandah"]] as const) {
        for (let offset = 10; offset < 60; offset++) {
          const ci = addDays(today, offset);
          if (!free([units[code]], ci, addDays(ci, 2))) continue;
          const b = await createBlock(tx, {
            propertyId, unitId: units[code], window: { checkIn: ci, checkOut: addDays(ci, 2) }, kind: "MAINTENANCE", reason,
            createdByMembershipId: staff.owner.membershipId, now,
          });
          take([units[code]], ci, addDays(ci, 2));
          blocked.push(b.id);
          break;
        }
      }

      // booking-code counters so the app continues the sequence
      for (const [ym, n] of Object.entries(counters)) {
        await tx.numberSequence.create({ data: { organizationId, propertyId, key: `booking:${propertyId}:${ym}`, prefix: "FF", nextValue: n + 1 } });
      }

      // website visits (the funnel's first step): ~13 months of anonymous daily visitors
      const SOURCES = [["google", "organic"], ["google", "organic"], ["direct", null], ["direct", null], ["instagram", "social"], ["google", "cpc"], ["facebook", "social"], ["whatsapp", "social"]] as const;
      const visits: Prisma.SiteVisitCreateManyInput[] = [];
      for (let k = 395; k >= 0; k--) {
        const d = addDays(today, -k);
        const weekend = [0, 5, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay());
        for (let v = int(weekend ? 25 : 12, weekend ? 60 : 35); v > 0; v--) {
          const [source, medium] = pick(SOURCES);
          visits.push({ ...P, visitDate: day(d), visitorId: `seed-${k}-${v}`, source, medium, landingPath: pick(["/", "/", "/stay/papas-villa", "/stay/the-nest", "/events", "/gallery"]), pages: int(1, 6) });
        }
      }
      await tx.siteVisit.createMany({ data: visits });

      // revenue for past stays, through the real posting rules (accrual, from each bill)
      for (const id of toRecognise) await recogniseBooking(tx as never, id, { now });
      } // demo

      return { organizationId, propertyId, legalEntityId: entity.id, staff, bookingCount, contactCount: contacts.length, firstBookingContacts: [...firstBookingContacts] };
    },
    { timeout: 180_000, maxWait: 10_000 },
  );

  // Guest logins are created on first booking (outside the DB transaction: Supabase Auth).
  let created = 0;
  for (const contactId of result.firstBookingContacts) {
    const r = await ensureGuestLogin(prisma, provisioner, contactId);
    if (r.created) created++;
  }
  log(demo ? `seeded: ${result.bookingCount} bookings, ${result.contactCount} clients (${created} guest logins), 30 enquiries, 15 reviews` : `go-live setup done; invitation sent to ${opts.production!.ownerEmail}`);
  const { firstBookingContacts: _omit, ...rest } = result;
  void _omit;
  return rest;
}

// CLI
if (require.main === module) {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL! }) });
  runSeed(prisma)
    .then((r) => {
      console.log("\nSeed logins (staff, password = $SEED_STAFF_PASSWORD):");
      for (const [role, s] of Object.entries(r.staff)) console.log(`  ${role.padEnd(10)} ${s.email}`);
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
