import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied } from "@/lib/access/errors";
import type { StaffActor } from "@/lib/access/actor";
import { systemPrisma } from "@/lib/db/client";
import type { Db } from "@/lib/db/scoped";
import { addDays, todayLocal } from "@/lib/format/dates";
import { InvalidRequest } from "@/server/availability/engine";
import { defaultStorage, type Storage } from "@/server/storage";
import { photoAssets, storePhotos } from "@/server/storage/photos";
import { staffAlert } from "@/server/notify/bus";

/**
 * The kitchen's screens: meal calendar, the day's prep sheet, and purchases with a bill photo.
 * Reads run under the kitchen's own database role, which cannot SELECT any money column or
 * guest contact details; selects stay explicit so nothing extra is fetched.
 */

export const MEAL_ORDER = ["BREAKFAST", "LUNCH", "SNACKS", "BBQ", "DINNER"] as const;
export type MealKey = (typeof MEAL_ORDER)[number];
const DEFAULT_TIMES: Record<MealKey, string> = { BREAKFAST: "08:30", LUNCH: "13:30", SNACKS: "17:00", DINNER: "20:30", BBQ: "19:30" };
const DIETS = ["VEG", "NON_VEG", "JAIN", "VEGAN", "EGGETARIAN", "UNSPECIFIED"] as const;

const staff = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as StaffActor;
};

async function propertyFor(db: Db) {
  const p = await db.property.findFirst({ where: { isActive: true }, select: { id: true, organizationId: true, legalEntityId: true, timezone: true, mealTimes: true }, orderBy: { createdAt: "asc" } });
  if (!p) throw new InvalidRequest("No property");
  return p;
}

type MealRow = {
  id: string; date: string; meal: MealKey; time: string; adults: number; children: number; diets: Record<string, number>; allergies: string[];
  package: string | null; note: string | null; status: string; bookingCode: string | null; homes: string; leadGuest: string | null; bookingStatus: string | null;
};

async function meals(db: Db, from: string, days: number): Promise<MealRow[]> {
  const p = await propertyFor(db);
  const times = { ...DEFAULT_TIMES, ...((p.mealTimes ?? {}) as Partial<Record<MealKey, string>>) };
  const rows = await db.mealService.findMany({
    where: { date: { gte: new Date(`${from}T00:00:00Z`), lt: new Date(`${addDays(from, days)}T00:00:00Z`) }, status: { not: "CANCELLED" }, population: "GUEST" },
    select: {
      id: true, date: true, mealType: true, plannedAdults: true, plannedChildren: true, dietCounts: true, allergyNotes: true, servingTime: true, menuPackage: true, changeRequestNote: true, status: true,
      booking: { select: { code: true, status: true, bookingUnits: { select: { unit: { select: { name: true } } } }, bookingGuests: { where: { isPrimary: true }, select: { fullName: true } } } },
    },
    orderBy: [{ date: "asc" }],
  });
  return rows
    .filter((r) => !r.booking || !["CANCELLED", "NO_SHOW", "HOLD_EXPIRED"].includes(r.booking.status))
    .map((r) => ({
      id: r.id, date: r.date.toISOString().slice(0, 10), meal: r.mealType as MealKey, time: r.servingTime ?? times[r.mealType as MealKey],
      adults: r.plannedAdults, children: r.plannedChildren, diets: r.dietCounts as Record<string, number>,
      allergies: (r.allergyNotes ?? "").split(";").map((x) => x.trim()).filter(Boolean),
      package: r.menuPackage, note: r.changeRequestNote, status: r.status, bookingCode: r.booking?.code ?? null,
      homes: r.booking?.bookingUnits.map((u) => u.unit.name).join(", ") ?? "", leadGuest: r.booking?.bookingGuests[0]?.fullName ?? null, bookingStatus: r.booking?.status ?? null,
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || MEAL_ORDER.indexOf(a.meal) - MEAL_ORDER.indexOf(b.meal) || (a.bookingCode ?? "").localeCompare(b.bookingCode ?? ""));
}

/** Meal calendar: per booking, per day, per meal. */
export const mealCalendar = defineOp({ perm: "kitchen.read" }, async ({ db }, from?: string, days: number = 7) => {
  const p = await propertyFor(db);
  const start = from ?? todayLocal(p.timezone);
  return { from: start, days, today: todayLocal(p.timezone), rows: await meals(db, start, Math.min(Math.max(days, 1), 14)) };
});

export type PrepLine = { meal: MealKey; time: string; adults: number; children: number; diets: Record<string, number>; allergies: { code: string | null; text: string }[]; packages: Record<string, number>; bookings: { code: string | null; homes: string; adults: number; children: number; diets: Record<string, number>; note: string | null }[] };

/** The day's prep sheet: totals across bookings, per meal. */
export const prepSheet = defineOp({ perm: "kitchen.read" }, async ({ db }, date?: string) => {
  const p = await propertyFor(db);
  const day = date ?? todayLocal(p.timezone);
  const rows = await meals(db, day, 1);
  const out: PrepLine[] = [];
  for (const meal of MEAL_ORDER) {
    const list = rows.filter((r) => r.meal === meal);
    if (!list.length) continue;
    const diets: Record<string, number> = {};
    const packages: Record<string, number> = {};
    for (const r of list) {
      for (const [k, n] of Object.entries(r.diets)) diets[k] = (diets[k] ?? 0) + n;
      const pk = r.package ?? "—";
      packages[pk] = (packages[pk] ?? 0) + r.adults + r.children;
    }
    out.push({
      meal, time: list.map((r) => r.time).sort()[0], adults: list.reduce((s, r) => s + r.adults, 0), children: list.reduce((s, r) => s + r.children, 0),
      diets: Object.fromEntries(DIETS.filter((d) => diets[d]).map((d) => [d, diets[d]])), packages,
      allergies: list.flatMap((r) => r.allergies.map((t) => ({ code: r.bookingCode, text: t }))),
      bookings: list.map((r) => ({ code: r.bookingCode, homes: r.homes, adults: r.adults, children: r.children, diets: r.diets, note: r.note })),
    });
  }
  return { date: day, today: todayLocal(p.timezone), meals: out };
});

// ── purchases ───────────────────────────────────────────────────────────────

export const PurchaseInput = z.object({
  vendor: z.string().trim().min(2, "Shop or vendor name").max(80),
  description: z.string().trim().min(2, "What did you buy?").max(300),
  amountPaise: z.coerce.number().int().positive("Enter the bill amount"),
  paidBy: z.enum(["MY_MONEY", "SHOP_CREDIT", "BUSINESS_UPI"]),
  billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  noBillReason: z.string().trim().max(200).optional().or(z.literal("")),
  requestKey: z.string().uuid(),
});

const FUNDING = { MY_MONEY: "STAFF_PERSONAL", SHOP_CREDIT: "ON_CREDIT", BUSINESS_UPI: "BANK" } as const;

/**
 * A kitchen purchase with the bill photo, submitted for approval (it reaches the books once a
 * manager approves it). The same request key twice (a double tap on a slow phone) saves once.
 */
export const submitPurchase = defineOp({ perm: "expense.submit" }, async ({ db, actor }, raw: z.input<typeof PurchaseInput>, bill: File | null, storage: Storage = defaultStorage()) => {
  const a = staff(actor);
  const v = PurchaseInput.parse(raw);
  const hasBill = !!bill && bill.size > 0;
  if (!hasBill && (v.noBillReason ?? "").length < 3) throw new InvalidRequest("Take a photo of the bill, or say why there is none");
  const p = await propertyFor(db);
  const sys = systemPrisma();
  const dup = await sys.expense.findUnique({ where: { organizationId_requestKey: { organizationId: a.organizationId, requestKey: v.requestKey } }, select: { id: true } });
  if (dup) return { id: dup.id, duplicate: true };
  const photos = hasBill ? await storePhotos(storage, [bill], `bills/${p.id}`, { allowPdf: true, max: 1 }) : [];
  return sys.$transaction(async (tx) => {
    const category = await tx.ledgerAccount.findFirst({ where: { legalEntityId: p.legalEntityId, isActive: true, OR: [{ code: "5010" }, { sheetCategory: "Kitchen" }] }, select: { id: true }, orderBy: { code: "asc" } });
    if (!category) throw new InvalidRequest("No kitchen expense account set up yet. Ask the owner.");
    const bank = v.paidBy === "BUSINESS_UPI" ? await tx.ledgerAccount.findFirst({ where: { legalEntityId: p.legalEntityId, subtype: "BANK", isActive: true }, select: { id: true }, orderBy: { code: "asc" } }) : null;
    const vendor = await tx.vendor.upsert({ where: { organizationId_name: { organizationId: a.organizationId, name: v.vendor } }, create: { organizationId: a.organizationId, name: v.vendor, category: "Kitchen" }, update: {}, select: { id: true } });
    const receiptMediaIds = await photoAssets(tx, { organizationId: a.organizationId, propertyId: p.id, membershipId: a.membershipId }, photos);
    const e = await tx.expense.create({
      data: {
        organizationId: a.organizationId, legalEntityId: p.legalEntityId, propertyId: p.id, vendorId: vendor.id, categoryAccountId: category.id, status: "SUBMITTED",
        description: v.description, amountPaise: v.amountPaise, taxPaise: 0, totalPaise: v.amountPaise, incurredAt: v.billDate ? new Date(`${v.billDate}T06:30:00Z`) : new Date(),
        fundingSource: FUNDING[v.paidBy], fundingAccountId: bank?.id ?? null, spentByMembershipId: a.membershipId, receiptMediaIds,
        missingReceiptReason: hasBill ? null : v.noBillReason || null, requestKey: v.requestKey,
      },
      select: { id: true },
    });
    await staffAlert(tx, { organizationId: a.organizationId, propertyId: p.id }, {
      kind: "expense.submitted", roles: ["MANAGER"], hasMoney: true, title: `Kitchen purchase from ${v.vendor} to approve`,
      detail: `${v.description} — ₹${Math.round(v.amountPaise / 100).toLocaleString("en-IN")} (${v.paidBy === "MY_MONEY" ? `paid by ${a.name}, to reimburse` : v.paidBy === "SHOP_CREDIT" ? "on shop credit" : "paid by business UPI"})${hasBill ? "" : `. No bill: ${v.noBillReason}`}`,
    }, `expense:${e.id}`);
    await tx.auditLog.createMany({ data: [{ organizationId: a.organizationId, propertyId: p.id, actorKind: "staff", actorUserId: a.userId, actorMembershipId: a.membershipId, action: "expense.submitted", entityType: "Expense", entityId: e.id, after: { vendor: v.vendor, description: v.description, paidBy: v.paidBy, bill: hasBill } }] });
    return { id: e.id, duplicate: false };
  });
});

/** My recent purchases (no amounts on kitchen screens: what, where, when, status). */
export const myPurchases = defineOp({ perm: "expense.submit" }, async ({ actor }) => {
  const a = staff(actor);
  return systemPrisma().expense.findMany({
    where: { organizationId: a.organizationId, spentByMembershipId: a.membershipId },
    select: { id: true, description: true, status: true, incurredAt: true, createdAt: true, receiptMediaIds: true, missingReceiptReason: true, vendor: { select: { name: true } } },
    orderBy: { createdAt: "desc" }, take: 20,
  });
});
