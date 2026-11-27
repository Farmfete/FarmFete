import "server-only";
import { defineOp } from "@/lib/access/op";
import { addDays } from "@/lib/format/dates";
import { InvalidRequest } from "@/server/availability/engine";
import { currentPropertyId } from "@/server/availability/ops";
import { reportTable, type Table } from "@/server/books/export";
import { insightReport, kpiTable } from "./reports";
import { bookingStats, collections, funnel, ledgerPnl, positions, reviewStats, type Range } from "./metrics";

const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const R = (p: number | null) => (p === null ? null : p / 100);

/** The month before the one `today` is in ("2026-10" on any day of November). */
export const previousMonth = (today: string) => addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);

/**
 * The monthly owner report for a calendar month: the month at a glance (against the month
 * before and the same month last year), P&L, revenue, occupancy, queries, money owed and held,
 * reviews. Same functions as the dashboard and reports, so the PDF matches the screens.
 */
export const ownerMonthlyReport = defineOp({ perm: "books.read" }, async (guard, month: string) => {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new InvalidRequest("Choose a month");
  const { db } = guard;
  const propertyId = await currentPropertyId(db);
  const p = await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { name: true, legalEntityId: true } });
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const range = (yy: number, mm: number): Range => ({ from: `${yy}-${String(mm).padStart(2, "0")}-01`, to: new Date(Date.UTC(yy, mm, 0)).toISOString().slice(0, 10) });
  const periods = [{ label: `${MON[m - 1].slice(0, 3)} ${y}`, r: range(y, m) }, { label: m === 1 ? `Dec ${y - 1}` : `${MON[m - 2].slice(0, 3)} ${y}`, r: m === 1 ? range(y - 1, 12) : range(y, m - 1) }, { label: `${MON[m - 1].slice(0, 3)} ${y - 1}`, r: range(y - 1, m) }];
  const one = async (r: Range) => ({
    pnl: await ledgerPnl(db, p.legalEntityId, r), col: await collections(db, r), b: await bookingStats(db, propertyId, r),
    f: await funnel(db, propertyId, r), rv: await reviewStats(db, propertyId, r),
  });
  const cols: Awaited<ReturnType<typeof one>>[] = [];
  for (const per of periods) cols.push(await one(per.r));
  type Line = [string, "money" | "pct" | "count", (c: (typeof cols)[number]) => number | null];
  const lines: Line[] = [
    ["Revenue (recognised)", "money", (c) => R(c.pnl.revenuePaise)], ["Net profit", "money", (c) => R(c.pnl.profitPaise)], ["Collected from guests", "money", (c) => R(c.col.collectedPaise)],
    ["Bookings confirmed", "count", (c) => c.b.confirmed], ["Nights sold", "count", (c) => c.b.nightsSold], ["Occupancy", "pct", (c) => c.b.occupancyPct], ["ADR", "money", (c) => R(c.b.adrPaise)], ["RevPAR", "money", (c) => R(c.b.revparPaise)],
    ["Average lead time (days)", "count", (c) => c.b.avgLeadDays], ["Cancellations", "count", (c) => c.b.cancellations],
    ["Website visitors", "count", (c) => c.f.steps[0].count], ["Queries", "count", (c) => c.f.steps[1].count], ["Quotes sent", "count", (c) => c.f.steps[2].count],
    ["Average rating", "count", (c) => c.rv.averageRating], ["NPS", "count", (c) => c.rv.nps],
  ];
  const glance: Table = {
    title: "The month at a glance", subtitle: periods.map((x) => x.label).join(" vs "),
    columns: [{ label: "", kind: "text" }, ...periods.map((x) => ({ label: x.label, kind: "count" as const }))],
    rows: lines.map(([label, kind, f]) => ({ cells: [label, ...cols.map(f)], kind })),
  };
  const pos = await positions(db, p.legalEntityId);
  const position: Table = {
    title: "Money held and owed", subtitle: "Now (when the report was made)",
    columns: [{ label: "", kind: "text" }, { label: "Amount", kind: "money" }],
    rows: [
      ...pos.money.map((a) => ({ cells: [a.name, R(a.balancePaise)] })), { cells: ["Cash, bank and Razorpay", R(pos.moneyPaise)], style: "total" as const },
      { cells: [`Due from guests (${pos.duesBookings} bookings)`, R(pos.duesPaise)] }, { cells: [`Refunds pending (${pos.refundsPending})`, R(pos.refundsPendingPaise)] }, { cells: ["Security deposits held", R(pos.depositsHeldPaise)] },
    ],
  };
  const q = { kind: "month" as const, anchor: month, compare: "none" as const };
  const pick = async (name: Parameters<typeof insightReport.within>[1], titles: string[]) => (await insightReport.within(guard, name, q)).tables.filter((t) => titles.includes(t.title));
  const pnl = await reportTable.within(guard, "pnl", { kind: "month", anchor: month, compare: "both" });
  const reviews = await insightReport.within(guard, "reviews", q);
  const tables: Table[] = [
    glance, pnl,
    ...(await pick("revenue", ["By stream", "Direct vs OTA"])),
    ...(await pick("occupancy", ["By home", "Weekday and weekend"])),
    ...(await pick("funnel", ["By source", "Why queries were lost"])),
    position,
    ...(await pick("dues", ["Dues ageing"])),
    kpiTable(reviews), ...reviews.tables.filter((t) => t.title === "Issue tags" && t.rows.length),
  ];
  return { title: `${p.name}: owner report for ${MON[m - 1]} ${y}`, subtitle: `Accrual books (revenue at check-out). Compared with ${periods[1].label} and ${periods[2].label}.`, tables, month };
});
