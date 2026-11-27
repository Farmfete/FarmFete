import "server-only";
import { defineOp } from "@/lib/access/op";
import { addDays, todayLocal } from "@/lib/format/dates";
import { currentPropertyId } from "@/server/availability/ops";
import { bookingStats, collections, expenseOverview, forward, funnel, ledgerPnl, positions, reviewStats, type Range } from "./metrics";

/** This month, last month, and the same month last year (whole calendar months). */
export function monthRanges(today: string): { key: "this" | "last" | "lastYear"; label: string; range: Range }[] {
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = (y: number, m: number) => {
    const from = `${y}-${String(m).padStart(2, "0")}-01`;
    const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    return { from, to, label: `${MON[m - 1]} ${y}` };
  };
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const t = month(y, m);
  const l = m === 1 ? month(y - 1, 12) : month(y, m - 1);
  const ly = month(y - 1, m);
  return [
    { key: "this", label: `${t.label} (so far)`, range: { from: t.from, to: t.to } },
    { key: "last", label: l.label, range: { from: l.from, to: l.to } },
    { key: "lastYear", label: ly.label, range: { from: ly.from, to: ly.to } },
  ];
}

/** The Owner's dashboard: funnel, bookings, money, reviews, operations, the next 30 days. */
export const ownerDashboard = defineOp({ perm: "books.read" }, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  const p = await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { timezone: true, legalEntityId: true, preArrivalOpensDays: true, name: true } });
  const today = todayLocal(p.timezone);
  const periods = monthRanges(today);
  const cols = [];
  for (const per of periods) {
    // money in this month counts up to today (nothing is posted ahead); stays count the whole month on the books
    const ledgerRange = per.key === "this" ? { from: per.range.from, to: today } : per.range;
    cols.push({
      ...per,
      funnel: await funnel(db, propertyId, per.range),
      bookings: await bookingStats(db, propertyId, per.range),
      pnl: await ledgerPnl(db, p.legalEntityId, ledgerRange),
      collections: await collections(db, ledgerRange),
      reviews: await reviewStats(db, propertyId, per.range),
    });
  }
  const pos = await positions(db, p.legalEntityId);
  const latestReviews = await db.review.findMany({ where: { propertyId }, orderBy: { reviewedAt: "desc" }, take: 5, select: { id: true, rating: true, body: true, authorDisplayName: true, source: true, reviewedAt: true } });
  const g = await db.guestInfo.findUnique({ where: { propertyId }, select: { reviewLowScore: true } });
  const openLow = await db.review.findMany({ where: { propertyId, rating: { lte: g?.reviewLowScore ?? 3 }, state: { not: "RESOLVED" }, source: "DIRECT" }, orderBy: { reviewedAt: "desc" }, take: 10, select: { id: true, rating: true, authorDisplayName: true, reviewedAt: true, improvementTask: { select: { dueAt: true, state: true } } } });

  // operations, today
  const t0 = new Date(`${today}T00:00:00Z`);
  const arrivals = await db.booking.findMany({ where: { propertyId, checkInDate: t0, status: { in: ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"] } }, select: { code: true, status: true, contact: { select: { firstName: true, lastName: true } }, bookingUnits: { select: { unit: { select: { name: true } } } } } });
  const departures = await db.booking.findMany({ where: { propertyId, checkOutDate: t0, status: { in: ["CHECKED_IN", "CHECKED_OUT"] } }, select: { code: true, status: true, balanceDuePaise: true, contact: { select: { firstName: true, lastName: true } }, bookingUnits: { select: { unit: { select: { name: true } } } } } });
  const unacked = await db.notification.count({ where: { channel: "IN_APP", ackRequired: true, acknowledgedAt: null, state: { in: ["SENT", "DELIVERED", "READ"] } } });
  const preArrival = await db.booking.count({ where: { propertyId, status: { in: ["CONFIRMED", "PRE_ARRIVAL"] }, preArrivalSubmittedAt: null, checkInDate: { gte: t0, lte: new Date(`${addDays(today, p.preArrivalOpensDays)}T00:00:00Z`) } } });
  const unreconciled = {
    bankLines: await db.bankStatementLine.count({ where: { ignoredAt: null, reconciliationMatches: { none: {} } } }),
    receiptsToVerify: await db.receipt.count({ where: { status: "PENDING_VERIFICATION" } }),
    expensesToApprove: await db.expense.count({ where: { status: { in: ["SUBMITTED", "NEEDS_EVIDENCE"] } } }),
  };
  const next30 = await forward(db, propertyId, today, 30);
  return { today, property: p.name, periods: cols, positions: pos, latestReviews, openLow, arrivals, departures, unacked, preArrival, unreconciled, next30 };
});

export type Dashboard = Awaited<ReturnType<typeof ownerDashboard.as>>;

/** The month's expenses, loaded on its own so the rest of the dashboard shows without waiting. */
export const dashboardExpenses = defineOp({ perm: "books.read" }, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  const p = await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { timezone: true, legalEntityId: true } });
  const today = todayLocal(p.timezone);
  const [thisMonth, lastMonth] = monthRanges(today);
  return {
    this: await expenseOverview(db, p.legalEntityId, { from: thisMonth.range.from, to: today }),
    last: await expenseOverview(db, p.legalEntityId, lastMonth.range),
  };
});
export type DashboardExpenses = Awaited<ReturnType<typeof dashboardExpenses.as>>;
