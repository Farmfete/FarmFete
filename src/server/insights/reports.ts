import "server-only";
import { defineOp } from "@/lib/access/op";
import type { GuardContext } from "@/lib/access/guard";
import type { Db } from "@/lib/db/scoped";
import { addDays, nightsBetween, todayLocal } from "@/lib/format/dates";
import { InvalidRequest } from "@/server/availability/engine";
import { currentPropertyId } from "@/server/availability/ops";
import { reportTable, type Cell, type Table } from "@/server/books/export";
import { bookingTypeProfitability, lastYear, periodFor, previousPeriod, type Period, type PeriodKind } from "@/server/books/reports";
import { CATEGORIES, CATEGORY_LABEL } from "@/server/reviews/core";
import { STAYED } from "@/server/crm/stats";
import { CHANNEL_LABEL, LIVE, REAL_QUERY, bookingChannel, collections, day, duesByBooking, enquiryChannel, funnel, iso, ledgerPnl, occupancy, pct, positions, reviewStats, seasonOf, type Range } from "./metrics";

/**
 * The Owner's reports (books.read). Each has headline figures compared across periods, its
 * tables (the same ones the Excel / PDF exports write) and the charts drawn on screen.
 */

export const INSIGHT_REPORTS = ["funnel", "occupancy", "revenue", "pnl", "dues", "clients", "reviews", "pricing", "staff"] as const;
export type InsightName = (typeof INSIGHT_REPORTS)[number];
export const INSIGHT_TITLE: Record<InsightName, string> = {
  funnel: "Queries and conversion", occupancy: "Occupancy, ADR and RevPAR", revenue: "Revenue", pnl: "P&L and cash flow", dues: "Dues, refunds and discounts",
  clients: "Clients", reviews: "Reviews", pricing: "Pricing effectiveness", staff: "Staff",
};

export type Kind = "money" | "count" | "pct" | "rating" | "days" | "text";
export type Kpi = { label: string; value: number | null; kind: Kind };
export type Chart = { title: string; type: "bar" | "line" | "hbar"; x: string; data: Record<string, string | number | null>[]; series: { key: string; label: string }[]; kind: Kind };
export type InsightQuery = { kind?: PeriodKind; anchor?: string; from?: string; to?: string; compare?: "previous" | "last_year" | "both" | "none" };
export type Insight = { name: InsightName; title: string; periods: Period[]; kpis: { label: string; kind: Kind; values: (number | null)[] }[]; tables: Table[]; charts: Chart[] };

type Ctx = { db: Db; propertyId: string; legalEntityId: string; guard: GuardContext };
const R = (p: number | null | undefined) => (p === null || p === undefined ? null : p / 100);
const ist = (r: Range) => ({ gte: new Date(`${r.from}T00:00:00+05:30`), lt: new Date(`${addDays(r.to, 1)}T00:00:00+05:30`) });
const months = (r: Range) => { const out: string[] = []; for (let m = r.from.slice(0, 7); m <= r.to.slice(0, 7); m = addDays(`${m}-28`, 7).slice(0, 7)) out.push(m); return out; };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (m: string) => `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const tbl = (title: string, subtitle: string, columns: Table["columns"], rows: Cell[][], total?: Cell[]): Table => ({ title, subtitle, columns, rows: [...rows.map((cells) => ({ cells })), ...(total ? [{ cells: total, style: "total" as const }] : [])] });
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

// ── per-report definitions: headline figures for any range, and the detail for the main one ──

type Def = { kpis: (c: Ctx, r: Range) => Promise<Kpi[]>; detail: (c: Ctx, r: Range, p: Period, q: InsightQuery) => Promise<{ tables: Table[]; charts: Chart[] }> };

const DEFS: Record<InsightName, Def> = {
  // 1 ─ queries: cohort of queries received in the period (what became of them)
  funnel: {
    kpis: async (c, r) => {
      const f = await funnel(c.db, c.propertyId, r);
      const won = await c.db.enquiry.count({ where: { createdAt: ist(r), ...REAL_QUERY, status: "WON" } });
      return [
        { label: "Website visitors", value: f.steps[0].count, kind: "count" },
        { label: "Queries received", value: f.steps[1].count, kind: "count" },
        { label: "Quotes sent", value: f.steps[2].count, kind: "count" },
        { label: "Bookings confirmed", value: f.steps[3].count, kind: "count" },
        { label: "Queries that booked", value: pct(won, f.steps[1].count), kind: "pct" },
      ];
    },
    detail: async (c, r, p) => {
      const qs = await c.db.enquiry.findMany({ where: { createdAt: ist(r), ...REAL_QUERY }, select: { channel: true, status: true, quotedAt: true, firstResponseAt: true, createdAt: true, lostReason: true, assignee: { select: { displayName: true } } } });
      const agg = <K extends string>(key: (q: (typeof qs)[number]) => K) => {
        const m = new Map<K, typeof qs>();
        for (const q of qs) m.set(key(q), [...(m.get(key(q)) ?? []), q]);
        return [...m.entries()];
      };
      const row = (label: string, xs: typeof qs): Cell[] => {
        const won = xs.filter((x) => x.status === "WON").length;
        const resp = xs.filter((x) => x.firstResponseAt).map((x) => (x.firstResponseAt!.getTime() - x.createdAt.getTime()) / 60_000);
        return [label, xs.length, xs.filter((x) => x.quotedAt).length, won, xs.filter((x) => x.status === "LOST").length, pct(won, xs.length), median(resp) === null ? null : Math.round(median(resp)!)];
      };
      const cols: Table["columns"] = [{ label: "", kind: "text" }, { label: "Queries", kind: "count" }, { label: "Quoted", kind: "count" }, { label: "Booked", kind: "count" }, { label: "Lost", kind: "count" }, { label: "Booked %", kind: "pct" }, { label: "Median reply (min)", kind: "count" }];
      const bySource = agg((q) => enquiryChannel(q.channel)).map(([k, xs]) => row(CHANNEL_LABEL[k] ?? k, xs)).sort((a, b) => (b[1] as number) - (a[1] as number));
      const byMonth = months(r).map((m) => row(monthLabel(m), qs.filter((q) => iso(new Date(q.createdAt.getTime() + 19_800_000)).slice(0, 7) === m)));
      const byAssignee = agg((q) => q.assignee?.displayName ?? "Not assigned").map(([k, xs]) => row(k, xs)).sort((a, b) => (b[1] as number) - (a[1] as number));
      const lost = qs.filter((q) => q.status === "LOST");
      const reasons = agg((q) => (q.status === "LOST" ? (q.lostReason?.trim() || "No reason given") : "")).filter(([k]) => k).map(([k, xs]) => [k, xs.length, pct(xs.length, lost.length)] as Cell[]).sort((a, b) => (b[1] as number) - (a[1] as number));
      const f = await funnel(c.db, c.propertyId, r);
      const sub = `${p.label} · queries received in the period and what became of them`;
      return {
        tables: [
          tbl("By source", sub, cols, bySource, row("All", qs)),
          tbl("By month", sub, cols, byMonth),
          tbl("By who handled it", sub, cols, byAssignee),
          tbl("Why queries were lost", p.label, [{ label: "Reason", kind: "text" }, { label: "Queries", kind: "count" }, { label: "Share", kind: "pct" }], reasons),
          tbl("Website visitors by source", `${p.label} · distinct browsers`, [{ label: "Source", kind: "text" }, { label: "Visitors", kind: "count" }], f.visitorsBySource.map((v) => [v.source, v.visitors])),
        ],
        charts: [
          { title: "Funnel", type: "hbar", x: "label", data: f.steps.map((s) => ({ label: s.label, count: s.count })), series: [{ key: "count", label: "Count" }], kind: "count" },
          { title: "Queries and bookings by month", type: "line", x: "month", data: byMonth.map((m) => ({ month: m[0] as string, queries: m[1] as number, booked: m[3] as number })), series: [{ key: "queries", label: "Queries" }, { key: "booked", label: "Booked" }], kind: "count" },
        ],
      };
    },
  },

  // 2 ─ occupancy (stay nights in the period)
  occupancy: {
    kpis: async (c, r) => {
      const o = (await occupancy(c.db, c.propertyId, r)).total;
      return [
        { label: "Occupancy", value: o.occupancyPct, kind: "pct" }, { label: "ADR", value: o.adrPaise, kind: "money" }, { label: "RevPAR", value: o.revparPaise, kind: "money" },
        { label: "Nights sold", value: o.soldNights, kind: "count" }, { label: "Nights available", value: o.availableNights, kind: "count" }, { label: "Room revenue", value: o.roomRevenuePaise, kind: "money" },
      ];
    },
    detail: async (c, r, p) => {
      const o = await occupancy(c.db, c.propertyId, r);
      const cols: Table["columns"] = [{ label: "", kind: "text" }, { label: "Available", kind: "count" }, { label: "Sold", kind: "count" }, { label: "Occupancy", kind: "pct" }, { label: "Room revenue", kind: "money" }, { label: "ADR", kind: "money" }, { label: "RevPAR", kind: "money" }];
      const line = (label: string, x: typeof o.total): Cell[] => [label, x.availableNights, x.soldNights, x.occupancyPct, R(x.roomRevenuePaise), R(x.adrPaise), R(x.revparPaise)];
      const season = await seasonOf(c.db, c.propertyId, r);
      const groups = new Map<string, { sold: number; rev: number; dates: Set<string> }>();
      for (let d = r.from; d <= r.to; d = addDays(d, 1)) { const s = season(d)?.name ?? "Regular"; const g = groups.get(s) ?? { sold: 0, rev: 0, dates: new Set() }; g.dates.add(d); groups.set(s, g); }
      for (const n of o.nights) { const g = groups.get(season(n.date)?.name ?? "Regular")!; g.sold++; g.rev += n.revenuePaise; }
      const bySeason = [...groups.entries()].map(([name, g]) => { const avail = g.dates.size * o.physical.length; return [name, avail, g.sold, pct(g.sold, avail), R(g.rev), R(g.sold ? Math.round(g.rev / g.sold) : null), R(avail ? Math.round(g.rev / avail) : null)] as Cell[]; });
      const trend = [];
      for (const m of months(r)) { const mr = { from: `${m}-01` < r.from ? r.from : `${m}-01`, to: addDays(`${addDays(`${m}-28`, 7).slice(0, 7)}-01`, -1) > r.to ? r.to : addDays(`${addDays(`${m}-28`, 7).slice(0, 7)}-01`, -1) }; const x = (await occupancy(c.db, c.propertyId, mr)).total; trend.push({ month: monthLabel(m), occupancy: x.occupancyPct, adr: R(x.adrPaise) }); }
      return {
        tables: [
          tbl("By home", `${p.label} · physical homes; Entire Farm stays count in each home they cover`, cols, o.byUnit.map((u) => line(u.name, u)), line("All homes", o.total)),
          tbl("Weekday and weekend", `${p.label} · weekend = Friday and Saturday nights`, cols, [line("Weekday nights", o.weekday), line("Weekend nights", o.weekend)]),
          tbl("By season", `${p.label} · seasons from Pricing`, cols, bySeason),
        ],
        charts: [
          { title: "Occupancy by home", type: "bar", x: "name", data: o.byUnit.map((u) => ({ name: u.name, occupancy: u.occupancyPct })), series: [{ key: "occupancy", label: "Occupancy %" }], kind: "pct" },
          ...(trend.length > 1 ? [{ title: "Occupancy by month", type: "line" as const, x: "month", data: trend.map((t) => ({ month: t.month, occupancy: t.occupancy })), series: [{ key: "occupancy", label: "Occupancy %" }], kind: "pct" as const }] : []),
        ],
      };
    },
  },

  // 3 ─ revenue (recognised, from the ledger)
  revenue: {
    kpis: async (c, r) => {
      const l = await ledgerPnl(c.db, c.legalEntityId, r);
      const ch = await revenueByChannel(c, r);
      return [
        { label: "Revenue", value: l.revenuePaise, kind: "money" },
        { label: "Direct share", value: pct(ch.direct, l.revenuePaise), kind: "pct" },
        { label: "OTA share", value: pct(ch.ota, l.revenuePaise), kind: "pct" },
      ];
    },
    detail: async (c, r, p) => {
      const lines = await c.db.journalLine.groupBy({ by: ["accountId"], where: { journalEntry: { legalEntityId: c.legalEntityId, effectiveDate: { gte: day(r.from), lte: day(r.to) } }, account: { type: "INCOME" } }, _sum: { creditPaise: true, debitPaise: true } });
      const names = new Map((await c.db.ledgerAccount.findMany({ where: { id: { in: lines.map((l) => l.accountId) } }, select: { id: true, name: true, code: true } })).map((a) => [a.id, a]));
      const streams = lines.map((l) => ({ name: names.get(l.accountId)!.name, code: names.get(l.accountId)!.code, paise: (l._sum.creditPaise ?? 0) - (l._sum.debitPaise ?? 0) })).filter((s) => s.paise).sort((a, b) => a.code.localeCompare(b.code));
      const total = streams.reduce((s, x) => s + x.paise, 0);
      const ch = await revenueByChannel(c, r);
      const types = await bookingTypeProfitability.within(c.guard, { kind: "custom", from: r.from, to: r.to });
      const trend = [];
      for (const m of months(r)) trend.push({ month: monthLabel(m), revenue: R((await ledgerPnl(c.db, c.legalEntityId, { from: `${m}-01` < r.from ? r.from : `${m}-01`, to: addDays(`${addDays(`${m}-28`, 7).slice(0, 7)}-01`, -1) > r.to ? r.to : addDays(`${addDays(`${m}-28`, 7).slice(0, 7)}-01`, -1) })).revenuePaise) });
      const sub = `${p.label} · recognised at check-out (accrual)`;
      return {
        tables: [
          tbl("By stream", sub, [{ label: "Income head", kind: "text" }, { label: "Revenue", kind: "money" }, { label: "Share", kind: "pct" }], streams.map((s) => [s.name, R(s.paise), pct(s.paise, total)]), ["Total", R(total), 100]),
          tbl("Direct vs OTA", sub, [{ label: "Channel", kind: "text" }, { label: "Revenue", kind: "money" }, { label: "Share", kind: "pct" }], [["Direct (website, phone, WhatsApp, walk-in, referral, corporate)", R(ch.direct), pct(ch.direct, total)], ["OTA", R(ch.ota), pct(ch.ota, total)], ...(ch.other ? [["Not tied to a booking (e.g. cash over)", R(ch.other), pct(ch.other, total)] as Cell[]] : []), ...Object.entries(ch.byOta).map(([k, v]) => [`  of which ${k.replace("_", ".")}`, R(v), pct(v, total)] as Cell[])], ["Total", R(total), 100]),
          tbl("By booking type", sub, [{ label: "Type", kind: "text" }, { label: "Bookings", kind: "count" }, { label: "Revenue", kind: "money" }, { label: "Per booking", kind: "money" }, { label: "Commission + fees", kind: "money" }, { label: "Contribution", kind: "money" }, { label: "Margin", kind: "pct" }],
            types.rows.map((t) => [t.label, t.bookings, R(t.revenuePaise), R(t.perBookingPaise), R(t.commissionPaise + t.feesPaise), R(t.contributionPaise), t.marginPct])),
        ],
        charts: [
          { title: "Revenue by stream", type: "hbar", x: "name", data: streams.map((s) => ({ name: s.name, revenue: R(s.paise) })), series: [{ key: "revenue", label: "Revenue" }], kind: "money" },
          ...(trend.length > 1 ? [{ title: "Revenue by month", type: "bar" as const, x: "month", data: trend, series: [{ key: "revenue", label: "Revenue" }], kind: "money" as const }] : []),
        ],
      };
    },
  },

  // 4 ─ P&L and cash flow (ADR-0011)
  pnl: {
    kpis: async (c, r) => {
      const t = await import("@/server/books/reports");
      const x = await t.profitAndLoss.within(c.guard, { kind: "custom", from: r.from, to: r.to, compare: "none" });
      const cf = await t.cashFlow.within(c.guard, { kind: "custom", from: r.from, to: r.to });
      return [
        { label: "Revenue", value: x.revenue, kind: "money" }, { label: "Gross profit", value: x.grossProfit, kind: "money" }, { label: "EBITDA", value: x.ebitda, kind: "money" },
        { label: "Net profit", value: x.netProfit, kind: "money" }, { label: "Net cash flow", value: cf.netPaise, kind: "money" },
      ];
    },
    detail: async (c, r, _p, q) => ({
      tables: [
        await reportTable.within(c.guard, "pnl", { kind: "custom", from: r.from, to: r.to, compare: q.compare === "none" ? "none" : "both" }),
        await reportTable.within(c.guard, "cashflow", { kind: "custom", from: r.from, to: r.to }),
      ],
      charts: [],
    }),
  },

  // 5 ─ dues ageing, refunds, discounts and price overrides
  dues: {
    kpis: async (c, r) => {
      const pos = await positions(c.db, c.legalEntityId);
      const d = await discounts(c, r);
      const col = await collections(c.db, r);
      return [
        { label: "Dues outstanding (now)", value: pos.duesPaise, kind: "money" }, { label: "Refunds pending (now)", value: pos.refundsPendingPaise, kind: "money" },
        { label: "Refunded in the period", value: col.refundedPaise, kind: "money" }, { label: "Discounts given", value: d.total, kind: "money" }, { label: "Price overrides", value: d.overrides, kind: "count" },
      ];
    },
    detail: async (c, r, p) => {
      const today = todayLocal("Asia/Kolkata");
      const owing = (await duesByBooking(c.db)).map((x) => ({ ...x, balanceDuePaise: x.duePaise, contact: { firstName: x.firstName, lastName: x.lastName } }));
      const bucket = (b: (typeof owing)[number]) => {
        if (iso(b.checkInDate) > today) return "Not arrived yet";
        if (b.status === "CHECKED_IN" || iso(b.checkOutDate) >= today) return "In the house";
        const age = nightsBetween(iso(b.checkOutDate), today);
        return age <= 7 ? "Left 0–7 days ago" : age <= 30 ? "Left 8–30 days ago" : age <= 60 ? "Left 31–60 days ago" : "Left over 60 days ago";
      };
      const order = ["Not arrived yet", "In the house", "Left 0–7 days ago", "Left 8–30 days ago", "Left 31–60 days ago", "Left over 60 days ago"];
      const ageing = order.map((k) => { const xs = owing.filter((b) => bucket(b) === k); return [k, xs.length, R(xs.reduce((s, b) => s + b.balanceDuePaise, 0))] as Cell[]; });
      const total = owing.reduce((s, b) => s + b.balanceDuePaise, 0);
      const refunds = await c.db.refund.findMany({ where: { OR: [{ createdAt: ist(r) }, { status: { in: ["REQUESTED", "CALCULATED", "APPROVAL_REQUIRED", "APPROVED", "SUBMITTED", "PROCESSING", "RECONCILIATION_NEEDED"] } }] }, select: { status: true, amountPaise: true, reason: true, createdAt: true, succeededAt: true, booking: { select: { code: true } }, receipt: { select: { purpose: true } } }, orderBy: { createdAt: "desc" } });
      const statuses = [...new Set(refunds.map((x) => x.status))];
      const d = await discounts(c, r);
      return {
        tables: [
          tbl("Dues ageing", `As of ${today} · what guests still owe`, [{ label: "", kind: "text" }, { label: "Bookings", kind: "count" }, { label: "Due", kind: "money" }], ageing, ["Total", owing.length, R(total)]),
          tbl("Bookings with money due", `As of ${today}`, [{ label: "Booking", kind: "text" }, { label: "Guest", kind: "text" }, { label: "Check-out", kind: "text" }, { label: "Where", kind: "text" }, { label: "Due", kind: "money" }], owing.slice(0, 60).map((b) => [b.code, [b.contact.firstName, b.contact.lastName].filter(Boolean).join(" "), iso(b.checkOutDate), bucket(b), R(b.balanceDuePaise)])),
          tbl("Refunds", `${p.label}, and any still pending`, [{ label: "Status", kind: "text" }, { label: "Refunds", kind: "count" }, { label: "Amount", kind: "money" }], statuses.map((s) => { const xs = refunds.filter((x) => x.status === s); return [s.replace(/_/g, " ").toLowerCase(), xs.length, R(xs.reduce((t, x) => t + x.amountPaise, 0))] as Cell[]; })),
          tbl("Discounts and price overrides by who made the booking", `${p.label} · bookings confirmed in the period`, [{ label: "", kind: "text" }, { label: "Bookings", kind: "count" }, { label: "With a discount", kind: "count" }, { label: "Discount given", kind: "money" }, { label: "Price overrides", kind: "count" }], d.byUser.map((u) => [u.name, u.bookings, u.discounted, R(u.discountPaise), u.overrides]), ["Total", d.byUser.reduce((s, u) => s + u.bookings, 0), d.byUser.reduce((s, u) => s + u.discounted, 0), R(d.total), d.overrides]),
        ],
        charts: [{ title: "Dues by age", type: "bar", x: "bucket", data: ageing.map((a) => ({ bucket: a[0] as string, due: a[2] as number })), series: [{ key: "due", label: "Due" }], kind: "money" }],
      };
    },
  },

  // 6 ─ clients: who stayed (checked out in the period)
  clients: {
    kpis: async (c, r) => {
      const g = await guests(c, r);
      return [
        { label: "Guests who stayed", value: g.total, kind: "count" }, { label: "New", value: g.newCount, kind: "count" }, { label: "Repeat", value: g.repeat, kind: "count" },
        { label: "Repeat share", value: pct(g.repeat, g.total), kind: "pct" }, { label: "Returned within 12 months", value: g.returnRate, kind: "pct" },
      ];
    },
    detail: async (c, r, p) => {
      const g = await guests(c, r);
      return {
        tables: [
          tbl("New and repeat guests", `${p.label} · guests whose stay ended in the period`, [{ label: "", kind: "text" }, { label: "Guests", kind: "count" }, { label: "Share", kind: "pct" }, { label: "Revenue", kind: "money" }], [["New (first stay)", g.newCount, pct(g.newCount, g.total), R(g.newRevenue)], ["Repeat", g.repeat, pct(g.repeat, g.total), R(g.repeatRevenue)]], ["All", g.total, 100, R(g.newRevenue + g.repeatRevenue)]),
          tbl("Top guests", `${p.label} · by revenue recognised in the period`, [{ label: "Guest", kind: "text" }, { label: "Stays", kind: "count" }, { label: "Revenue", kind: "money" }, { label: "Stays ever", kind: "count" }], g.top.map((t) => [t.name, t.stays, R(t.revenue), t.lifetime])),
        ],
        charts: [{ title: "New vs repeat", type: "bar", x: "kind", data: [{ kind: "New", guests: g.newCount }, { kind: "Repeat", guests: g.repeat }], series: [{ key: "guests", label: "Guests" }], kind: "count" }],
      };
    },
  },

  // 7 ─ reviews
  reviews: {
    kpis: async (c, r) => {
      const s = await reviewStats(c.db, c.propertyId, r);
      return [{ label: "Reviews", value: s.count, kind: "count" }, { label: "Average rating", value: s.averageRating, kind: "rating" }, { label: "NPS", value: s.nps, kind: "count" }];
    },
    detail: async (c, r, p) => {
      const rows = await c.db.review.findMany({ where: { propertyId: c.propertyId, reviewedAt: ist(r) }, select: { rating: true, nps: true, categoryRatings: true, issueTags: true, reviewedAt: true, source: true } });
      const byMonth = [];
      for (const m of months(r)) {
        const xs = rows.filter((x) => iso(new Date(x.reviewedAt.getTime() + 19_800_000)).slice(0, 7) === m);
        const n = xs.map((x) => x.nps).filter((x): x is number => x !== null);
        byMonth.push([monthLabel(m), xs.length, xs.length ? Math.round((xs.reduce((s, x) => s + x.rating, 0) / xs.length) * 100) / 100 : null, n.length ? Math.round(((n.filter((x) => x >= 9).length - n.filter((x) => x <= 6).length) / n.length) * 100) : null] as Cell[]);
      }
      const cats = CATEGORIES.map((k) => { const xs = rows.map((x) => ((x.categoryRatings ?? {}) as Record<string, number>)[k]).filter((x): x is number => typeof x === "number"); return [CATEGORY_LABEL[k], xs.length, xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 100) / 100 : null] as Cell[]; });
      const tags = new Map<string, number>();
      for (const x of rows) for (const t of x.issueTags) tags.set(t, (tags.get(t) ?? 0) + 1);
      const bySource = [...new Set(rows.map((x) => x.source))].map((s) => { const xs = rows.filter((x) => x.source === s); return [s.replace("_", ".").toLowerCase().replace(/^./, (ch) => ch.toUpperCase()), xs.length, Math.round((xs.reduce((t, x) => t + x.rating, 0) / xs.length) * 100) / 100] as Cell[]; });
      return {
        tables: [
          tbl("By month", p.label, [{ label: "Month", kind: "text" }, { label: "Reviews", kind: "count" }, { label: "Average ★", kind: "count" }, { label: "NPS", kind: "count" }], byMonth),
          tbl("By source", p.label, [{ label: "Source", kind: "text" }, { label: "Reviews", kind: "count" }, { label: "Average ★", kind: "count" }], bySource),
          tbl("Category scores", `${p.label} · out of 5, our own form`, [{ label: "Category", kind: "text" }, { label: "Ratings", kind: "count" }, { label: "Average", kind: "count" }], cats),
          tbl("Issue tags", p.label, [{ label: "Tag", kind: "text" }, { label: "Reviews", kind: "count" }], [...tags.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => [t, n])),
        ],
        charts: [
          { title: "Average rating by month", type: "line", x: "month", data: byMonth.map((m) => ({ month: m[0] as string, rating: m[2] as number | null })), series: [{ key: "rating", label: "Average ★" }], kind: "rating" },
          { title: "Category scores", type: "hbar", x: "category", data: cats.map((x) => ({ category: x[0] as string, score: x[2] as number | null })), series: [{ key: "score", label: "Average" }], kind: "rating" },
        ],
      };
    },
  },

  // 8 ─ pricing: what nights sold for against the rate card; promo codes
  pricing: {
    kpis: async (c, r) => {
      const x = await realisation(c, r);
      const pr = await promos(c, r);
      return [
        { label: "Room revenue", value: x.total.realised, kind: "money" }, { label: "At rack rates", value: x.total.rack, kind: "money" }, { label: "Realisation", value: pct(x.total.realised, x.total.rack), kind: "pct" },
        { label: "Promo bookings", value: pr.reduce((s, p) => s + p.uses, 0), kind: "count" }, { label: "Promo discount", value: pr.reduce((s, p) => s + p.discount, 0), kind: "money" },
      ];
    },
    detail: async (c, r, p) => {
      const x = await realisation(c, r);
      const pr = await promos(c, r);
      const cols: Table["columns"] = [{ label: "", kind: "text" }, { label: "Nights", kind: "count" }, { label: "At rack rate", kind: "money" }, { label: "Sold for", kind: "money" }, { label: "Realisation", kind: "pct" }, { label: "Average a night", kind: "money" }];
      const line = (label: string, v: { nights: number; rack: number; realised: number }): Cell[] => [label, v.nights, R(v.rack), R(v.realised), pct(v.realised, v.rack), R(v.nights ? Math.round(v.realised / v.nights) : null)];
      return {
        tables: [
          tbl("Realised vs rack rate, by what was booked", `${p.label} · rack = the rate card (Pricing → Rates) for that night; sold for = the stay's room charges after discounts`, cols, x.byUnit.map((u) => line(u.name, u)), line("All", x.total)),
          tbl("Weekday and weekend", p.label, cols, [line("Weekday nights", x.weekday), line("Weekend nights", x.weekend)]),
          tbl("Promo codes", `${p.label} · bookings confirmed in the period`, [{ label: "Code", kind: "text" }, { label: "Bookings", kind: "count" }, { label: "Discount given", kind: "money" }, { label: "Bookings' value", kind: "money" }, { label: "Discount %", kind: "pct" }], pr.map((q) => [q.code, q.uses, R(q.discount), R(q.value), pct(q.discount, q.value + q.discount)])),
        ],
        charts: [{ title: "Realisation by home", type: "bar", x: "name", data: x.byUnit.map((u) => ({ name: u.name, realisation: pct(u.realised, u.rack) })), series: [{ key: "realisation", label: "Realisation %" }], kind: "pct" }],
      };
    },
  },

  // 9 ─ staff
  staff: {
    kpis: async (c, r) => {
      const s = await staffStats(c, r);
      return [
        { label: "Alerts acknowledged on time", value: pct(s.alerts.reduce((t, a) => t + a.onTime, 0), s.alerts.reduce((t, a) => t + a.total, 0)), kind: "pct" },
        { label: "Tasks completed", value: s.tasks.reduce((t, a) => t + a.done, 0), kind: "count" },
        { label: "Tasks done on time", value: pct(s.tasks.reduce((t, a) => t + a.onTime, 0), s.tasks.reduce((t, a) => t + a.done, 0)), kind: "pct" },
        { label: "Cash differences (net)", value: s.cash.reduce((t, a) => t + a.netPaise, 0), kind: "money" },
      ];
    },
    detail: async (c, r, p) => {
      const s = await staffStats(c, r);
      return {
        tables: [
          tbl("Alerts that need acknowledging", `${p.label} · on time = within the escalation window (${s.window} min)`, [{ label: "Staff", kind: "text" }, { label: "Alerts", kind: "count" }, { label: "Acknowledged", kind: "count" }, { label: "On time", kind: "count" }, { label: "On time %", kind: "pct" }, { label: "Median minutes", kind: "count" }], s.alerts.map((a) => [a.name, a.total, a.acked, a.onTime, pct(a.onTime, a.total), a.medianMin])),
          tbl("Tasks", `${p.label} · tasks due in the period`, [{ label: "Staff", kind: "text" }, { label: "Due", kind: "count" }, { label: "Completed", kind: "count" }, { label: "On time", kind: "count" }, { label: "On time %", kind: "pct" }, { label: "Still open", kind: "count" }], s.tasks.map((a) => [a.name, a.total, a.done, a.onTime, pct(a.onTime, a.done), a.open])),
          tbl("Cash counts", `${p.label} · counted vs the books`, [{ label: "Counted by", kind: "text" }, { label: "Counts", kind: "count" }, { label: "With a difference", kind: "count" }, { label: "Short", kind: "money" }, { label: "Over", kind: "money" }, { label: "Net", kind: "money" }], s.cash.map((a) => [a.name, a.counts, a.off, R(a.shortPaise), R(a.overPaise), R(a.netPaise)])),
        ],
        charts: [{ title: "Alerts acknowledged on time", type: "bar", x: "name", data: s.alerts.map((a) => ({ name: a.name, onTime: pct(a.onTime, a.total) })), series: [{ key: "onTime", label: "On time %" }], kind: "pct" }],
      };
    },
  },
};

// ── helpers shared by several reports ───────────────────────────────────────

async function revenueByChannel(c: Ctx, r: Range) {
  const lines = await c.db.journalLine.findMany({ where: { journalEntry: { legalEntityId: c.legalEntityId, effectiveDate: { gte: day(r.from), lte: day(r.to) } }, account: { type: "INCOME" } }, select: { creditPaise: true, debitPaise: true, bookingId: true } });
  const bookings = new Map((await c.db.booking.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.bookingId).filter((x): x is string => !!x))] } }, select: { id: true, channel: true, source: true } })).map((b) => [b.id, b]));
  let direct = 0, ota = 0, other = 0;
  const byOta: Record<string, number> = {};
  for (const l of lines) {
    const v = l.creditPaise - l.debitPaise;
    const b = l.bookingId ? bookings.get(l.bookingId) : undefined;
    if (!b) other += v;
    else if (bookingChannel(b) === "ota") { ota += v; byOta[b.channel] = (byOta[b.channel] ?? 0) + v; } else direct += v;
  }
  return { direct, ota, other, byOta };
}

async function discounts(c: Ctx, r: Range) {
  const bookings = await c.db.booking.findMany({ where: { propertyId: c.propertyId, confirmedAt: ist(r) }, select: { id: true, createdByMembershipId: true, quote: { select: { overrideReason: true } } } });
  const lines = await c.db.folioLine.findMany({ where: { kind: "DISCOUNT", voidedAt: null, folio: { bookingId: { in: bookings.map((b) => b.id) } } }, select: { amountPaise: true, folio: { select: { bookingId: true } } } });
  const disc = new Map<string, number>();
  for (const l of lines) disc.set(l.folio.bookingId, (disc.get(l.folio.bookingId) ?? 0) - l.amountPaise);
  const names = new Map((await c.db.membership.findMany({ where: { id: { in: bookings.map((b) => b.createdByMembershipId).filter((x): x is string => !!x) } }, select: { id: true, displayName: true } })).map((m) => [m.id, m.displayName]));
  const by = new Map<string, { name: string; bookings: number; discounted: number; discountPaise: number; overrides: number }>();
  for (const b of bookings) {
    const k = b.createdByMembershipId ?? "website";
    const x = by.get(k) ?? { name: b.createdByMembershipId ? names.get(b.createdByMembershipId) ?? "Staff" : "Website (pricing rules, promo codes)", bookings: 0, discounted: 0, discountPaise: 0, overrides: 0 };
    x.bookings++;
    const d = disc.get(b.id) ?? 0;
    if (d) { x.discounted++; x.discountPaise += d; }
    if (b.quote?.overrideReason) x.overrides++;
    by.set(k, x);
  }
  const byUser = [...by.values()].sort((a, b) => b.discountPaise - a.discountPaise);
  return { byUser, total: byUser.reduce((s, u) => s + u.discountPaise, 0), overrides: byUser.reduce((s, u) => s + u.overrides, 0) };
}

/** Guests whose stay ended in the range: new (first stay) or repeat, and whether past guests came back. */
async function guests(c: Ctx, r: Range) {
  const stays = await c.db.booking.findMany({ where: { propertyId: c.propertyId, status: { in: [...STAYED] }, checkOutDate: { gte: day(r.from), lte: day(r.to) } }, select: { id: true, contactId: true, checkInDate: true, contact: { select: { firstName: true, lastName: true } } } });
  const contacts = [...new Set(stays.map((s) => s.contactId))];
  const all = await c.db.booking.findMany({ where: { contactId: { in: contacts }, status: { in: [...STAYED] } }, select: { contactId: true, checkInDate: true } });
  const firstIn = new Map<string, string>();
  for (const s of stays) { const d = iso(s.checkInDate); if (!firstIn.has(s.contactId) || d < firstIn.get(s.contactId)!) firstIn.set(s.contactId, d); }
  const repeat = new Set(contacts.filter((cid) => all.some((b) => b.contactId === cid && iso(b.checkInDate) < firstIn.get(cid)!)));
  const lines = await c.db.journalLine.findMany({ where: { journalEntry: { legalEntityId: c.legalEntityId, effectiveDate: { gte: day(r.from), lte: day(r.to) } }, account: { type: "INCOME" }, bookingId: { in: stays.map((s) => s.id) } }, select: { bookingId: true, creditPaise: true, debitPaise: true } });
  const byBooking = new Map<string, number>();
  for (const l of lines) byBooking.set(l.bookingId!, (byBooking.get(l.bookingId!) ?? 0) + l.creditPaise - l.debitPaise);
  const rev = new Map<string, number>();
  for (const s of stays) rev.set(s.contactId, (rev.get(s.contactId) ?? 0) + (byBooking.get(s.id) ?? 0));
  const newRevenue = [...rev.entries()].filter(([k]) => !repeat.has(k)).reduce((s, [, v]) => s + v, 0);
  const repeatRevenue = [...rev.entries()].filter(([k]) => repeat.has(k)).reduce((s, [, v]) => s + v, 0);
  // guests of the 12 months before the range: how many stayed again by the end of it
  const before = await c.db.booking.findMany({ where: { propertyId: c.propertyId, status: { in: [...STAYED] }, checkOutDate: { gte: day(addDays(r.from, -365)), lt: day(r.from) } }, select: { contactId: true, checkOutDate: true } });
  const prior = [...new Set(before.map((b) => b.contactId))];
  const back = prior.length ? (await c.db.booking.findMany({ where: { contactId: { in: prior }, status: { in: [...LIVE] }, checkInDate: { gte: day(addDays(r.from, -365)), lte: day(r.to) } }, select: { contactId: true, checkInDate: true } })) : [];
  const lastOut = new Map<string, string>();
  for (const b of before) { const d = iso(b.checkOutDate); if (!lastOut.has(b.contactId) || d < lastOut.get(b.contactId)!) lastOut.set(b.contactId, d); }
  const returned = prior.filter((cid) => back.some((b) => b.contactId === cid && iso(b.checkInDate) >= lastOut.get(cid)!)).length;
  const lifetime = new Map<string, number>();
  for (const b of all) lifetime.set(b.contactId, (lifetime.get(b.contactId) ?? 0) + 1);
  const top = contacts.map((cid) => { const s = stays.find((x) => x.contactId === cid)!; return { name: [s.contact.firstName, s.contact.lastName].filter(Boolean).join(" "), stays: stays.filter((x) => x.contactId === cid).length, revenue: rev.get(cid) ?? 0, lifetime: lifetime.get(cid) ?? 0 }; }).sort((a, b) => b.revenue - a.revenue).slice(0, 20);
  return { total: contacts.length, repeat: repeat.size, newCount: contacts.length - repeat.size, newRevenue, repeatRevenue, top, returnRate: pct(returned, prior.length) };
}

/** Booked-unit nights in the range against the unit's rate card for each night (Fri / Sat / Sun rates where set). */
async function realisation(c: Ctx, r: Range) {
  const bookings = await c.db.booking.findMany({
    where: { propertyId: c.propertyId, status: { in: [...LIVE] }, kind: "STAY", checkInDate: { lte: day(r.to) }, checkOutDate: { gt: day(r.from) } },
    select: { id: true, checkInDate: true, checkOutDate: true, bookingUnits: { select: { unitId: true, unit: { select: { name: true } } } } },
  });
  const rates = new Map((await c.db.unitRate.findMany({ where: { propertyId: c.propertyId, kind: "STAY" }, select: { unitId: true, basePaise: true, friPaise: true, satPaise: true, sunPaise: true } })).map((x) => [x.unitId, x]));
  const lines = await c.db.folioLine.findMany({ where: { voidedAt: null, kind: { in: ["ACCOMMODATION", "EXTRA_GUEST", "DISCOUNT", "EARLY_CHECKIN", "LATE_CHECKOUT"] }, folio: { bookingId: { in: bookings.map((b) => b.id) } } }, select: { amountPaise: true, serviceDate: true, folio: { select: { bookingId: true } } } });
  const blank = () => ({ nights: 0, rack: 0, realised: 0 });
  const total = blank(), weekday = blank(), weekend = blank();
  const byUnit = new Map<string, { name: string; nights: number; rack: number; realised: number }>();
  for (const b of bookings) {
    const stayNights = nightsBetween(iso(b.checkInDate), iso(b.checkOutDate));
    const mine = lines.filter((l) => l.folio.bookingId === b.id);
    const stayRevenue = mine.reduce((s, l) => s + l.amountPaise, 0);
    for (let d = iso(b.checkInDate); d < iso(b.checkOutDate); d = addDays(d, 1)) {
      if (d < r.from || d > r.to) continue;
      const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
      const rack = b.bookingUnits.reduce((s, u) => { const x = rates.get(u.unitId); return s + (x ? (dow === 5 ? x.friPaise : dow === 6 ? x.satPaise : dow === 0 ? x.sunPaise : null) ?? x.basePaise : 0); }, 0);
      const realised = Math.round(stayRevenue / Math.max(1, stayNights)); // spread over the stay's nights (discounts included)
      const name = b.bookingUnits.map((u) => u.unit.name).join(" + ");
      for (const t of [total, dow === 5 || dow === 6 ? weekend : weekday]) { t.nights++; t.rack += rack; t.realised += realised; }
      const u = byUnit.get(name) ?? { name, ...blank() };
      u.nights++; u.rack += rack; u.realised += realised;
      byUnit.set(name, u);
    }
  }
  return { total, weekday, weekend, byUnit: [...byUnit.values()].sort((a, b) => b.nights - a.nights) };
}

async function promos(c: Ctx, r: Range) {
  const red = await c.db.couponRedemption.findMany({ where: { releasedAt: null, booking: { confirmedAt: ist(r) } }, select: { discountPaise: true, bookingId: true, coupon: { select: { code: true } } } });
  const totals = new Map((await c.db.folioLine.groupBy({ by: ["folioId"], where: { voidedAt: null, folio: { bookingId: { in: red.map((x) => x.bookingId) } } }, _sum: { amountPaise: true } })).map((x) => [x.folioId, x._sum.amountPaise ?? 0]));
  const folios = await c.db.folio.findMany({ where: { bookingId: { in: red.map((x) => x.bookingId) } }, select: { id: true, bookingId: true } });
  const value = new Map<string, number>();
  for (const f of folios) value.set(f.bookingId, (value.get(f.bookingId) ?? 0) + (totals.get(f.id) ?? 0));
  const by = new Map<string, { code: string; uses: number; discount: number; value: number }>();
  for (const x of red) {
    const k = String(x.coupon.code).toUpperCase();
    const y = by.get(k) ?? { code: k, uses: 0, discount: 0, value: 0 };
    y.uses++; y.discount += x.discountPaise; y.value += value.get(x.bookingId) ?? 0;
    by.set(k, y);
  }
  return [...by.values()].sort((a, b) => b.uses - a.uses);
}

async function staffStats(c: Ctx, r: Range) {
  const g = await c.db.guestInfo.findUnique({ where: { propertyId: c.propertyId }, select: { alertEscalationMinutes: true } });
  const window = g?.alertEscalationMinutes ?? 60;
  const notes = await c.db.notification.findMany({ where: { channel: "IN_APP", ackRequired: true, createdAt: ist(r), membershipId: { not: null } }, select: { membershipId: true, createdAt: true, acknowledgedAt: true } });
  const tasks = await c.db.task.findMany({ where: { propertyId: c.propertyId, dueAt: ist(r), state: { not: "CANCELLED" }, assigneeMembershipId: { not: null } }, select: { assigneeMembershipId: true, state: true, dueAt: true, submittedAt: true, approvedAt: true } });
  const counts = await c.db.cashCount.findMany({ where: { countDate: { gte: day(r.from), lte: day(r.to) } }, select: { countedByMembershipId: true, variancePaise: true } });
  const ids = [...new Set([...notes.map((n) => n.membershipId!), ...tasks.map((t) => t.assigneeMembershipId!), ...counts.map((x) => x.countedByMembershipId)])];
  const names = new Map((await c.db.membership.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } })).map((m) => [m.id, m.displayName]));
  const name = (id: string) => names.get(id) ?? "Staff";
  const alerts = [...new Set(notes.map((n) => n.membershipId!))].map((id) => {
    const xs = notes.filter((n) => n.membershipId === id);
    const mins = xs.filter((n) => n.acknowledgedAt).map((n) => (n.acknowledgedAt!.getTime() - n.createdAt.getTime()) / 60_000);
    return { name: name(id), total: xs.length, acked: mins.length, onTime: mins.filter((m) => m <= window).length, medianMin: median(mins) === null ? null : Math.round(median(mins)!) };
  }).sort((a, b) => b.total - a.total);
  const taskRows = [...new Set(tasks.map((t) => t.assigneeMembershipId!))].map((id) => {
    const xs = tasks.filter((t) => t.assigneeMembershipId === id);
    const done = xs.filter((t) => t.state === "SUBMITTED" || t.state === "APPROVED");
    return { name: name(id), total: xs.length, done: done.length, onTime: done.filter((t) => (t.submittedAt ?? t.approvedAt ?? t.dueAt) <= t.dueAt).length, open: xs.length - done.length };
  }).sort((a, b) => b.total - a.total);
  const cash = [...new Set(counts.map((x) => x.countedByMembershipId))].map((id) => {
    const xs = counts.filter((x) => x.countedByMembershipId === id);
    return { name: name(id), counts: xs.length, off: xs.filter((x) => x.variancePaise).length, shortPaise: xs.filter((x) => x.variancePaise < 0).reduce((s, x) => s + x.variancePaise, 0), overPaise: xs.filter((x) => x.variancePaise > 0).reduce((s, x) => s + x.variancePaise, 0), netPaise: xs.reduce((s, x) => s + x.variancePaise, 0) };
  });
  return { alerts, tasks: taskRows, cash, window };
}

// ── the op ──────────────────────────────────────────────────────────────────

export const insightReport = defineOp({ perm: "books.read" }, async (guard, name: InsightName, q: InsightQuery = {}): Promise<Insight> => {
  if (!(INSIGHT_REPORTS as readonly string[]).includes(name)) throw new InvalidRequest("Unknown report");
  const propertyId = await currentPropertyId(guard.db);
  const p = await guard.db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { timezone: true, legalEntityId: true } });
  const c: Ctx = { db: guard.db, propertyId, legalEntityId: p.legalEntityId, guard };
  const today = todayLocal(p.timezone);
  const period = periodFor(q.kind ?? "month", q.anchor, today, q.from, q.to);
  const compare = q.compare ?? "both";
  const periods = [period, ...(compare === "previous" || compare === "both" ? [previousPeriod(period)] : []), ...(compare === "last_year" || compare === "both" ? [lastYear(period)] : [])]
    .filter((x, i, all) => all.findIndex((y) => y.from === x.from && y.to === x.to) === i);
  const def = DEFS[name];
  const sets: Kpi[][] = [];
  for (const per of periods) sets.push(await def.kpis(c, { from: per.from, to: per.to }));
  const kpis = sets[0].map((k, i) => ({ label: k.label, kind: k.kind, values: sets.map((s) => s[i].value) }));
  const { tables, charts } = await def.detail(c, { from: period.from, to: period.to }, period, q);
  return { name, title: INSIGHT_TITLE[name], periods, kpis, tables, charts };
});

/** The headline comparison as a table (screen and exports). */
export function kpiTable(x: Insight): Table {
  const conv = (v: number | null, k: Kind) => (v === null ? null : k === "money" ? v / 100 : v);
  return {
    title: x.title, subtitle: x.periods.map((p) => p.label).join(" vs "),
    columns: [{ label: "", kind: "text" }, ...x.periods.map((p) => ({ label: p.label, kind: "count" as const }))],
    rows: x.kpis.map((k) => ({ cells: [k.label, ...k.values.map((v) => conv(v, k.kind))], kind: k.kind === "money" ? "money" : k.kind === "pct" ? "pct" : "count" })),
  };
}
