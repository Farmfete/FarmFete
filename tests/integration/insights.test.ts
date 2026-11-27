/**
 * Owner dashboard and reports against the real database. Every number is recomputed here
 * straight from the ledger and the bookings tables (plain SQL / Prisma, not the metrics code)
 * and must match: revenue and profit = the P&L, collections = verified receipts, balances =
 * the ledger, nights / ADR = bookings and their bill lines, funnel = visits, queries, bookings.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {}, revalidateTag: () => {}, revalidatePath: () => {} }));

import { addDays, todayLocal } from "@/lib/format/dates";
import { ownerDashboard, monthRanges } from "@/server/insights/dashboard";
import { INSIGHT_REPORTS, insightReport, kpiTable } from "@/server/insights/reports";
import { ownerMonthlyReport, previousMonth } from "@/server/insights/monthly";
import { profitAndLoss } from "@/server/books/reports";
import { tablesToPdf, tablesToXlsx } from "@/server/books/export";
import { bookingLedger } from "@/server/payments/settle";
import { recordVisit, visitSource } from "@/server/site/visits";
import { setChannelsForTests, type EmailMessage } from "@/server/notify/channels";
import { runOwnerReport } from "@/jobs/owner-report";
import { db, seed, staffActor } from "../support/actors";

const today = todayLocal();
const LIVE = ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN", "CHECKED_OUT", "CLOSED"];
const q1 = async <T,>(sql: TemplateStringsArray, ...v: unknown[]) => (await db().$queryRaw<T[]>(sql, ...v))[0];

/** Physical home-nights sold in a range, straight from bookings (Entire Farm = each home). */
async function nightsSql(from: string, to: string) {
  const r = await q1<{ n: number }>`
    WITH physical AS (SELECT id FROM "Unit" WHERE "isActive" AND kind NOT IN ('WHOLE_PROPERTY', 'LAWN')),
    held AS (
      SELECT DISTINCT b.id, CASE WHEN u.kind = 'WHOLE_PROPERTY' THEN p.id ELSE u.id END AS unit, d::date AS night
        FROM "Booking" b JOIN "BookingUnit" bu ON bu."bookingId" = b.id JOIN "Unit" u ON u.id = bu."unitId"
        LEFT JOIN physical p ON u.kind = 'WHOLE_PROPERTY'
        CROSS JOIN generate_series(b."checkInDate", b."checkOutDate" - 1, interval '1 day') d
       WHERE b.status::text = ANY(${LIVE}) AND b.kind = 'STAY' AND d::date BETWEEN ${from}::date AND ${to}::date)
    SELECT count(*)::int AS n FROM held`;
  return r.n;
}
async function roomRevenueSql(from: string, to: string) {
  const r = await q1<{ s: number }>`
    SELECT coalesce(sum(fl."amountPaise"), 0)::int AS s FROM "FolioLine" fl JOIN "Folio" f ON f.id = fl."folioId" JOIN "Booking" b ON b.id = f."bookingId"
     WHERE fl."voidedAt" IS NULL AND fl.kind::text IN ('ACCOMMODATION', 'EXTRA_GUEST', 'EARLY_CHECKIN', 'LATE_CHECKOUT', 'DISCOUNT')
       AND b.status::text = ANY(${LIVE}) AND b.kind = 'STAY' AND fl."serviceDate" BETWEEN ${from}::date AND ${to}::date
       AND b."checkInDate" <= ${to}::date AND b."checkOutDate" > ${from}::date`;
  return r.s;
}
async function incomeSql(from: string, to: string) {
  const r = await q1<{ s: number }>`SELECT coalesce(sum(jl."creditPaise" - jl."debitPaise"), 0)::int AS s FROM "JournalLine" jl JOIN "JournalEntry" je ON je.id = jl."journalEntryId" JOIN "LedgerAccount" la ON la.id = jl."accountId" WHERE la.type = 'INCOME' AND je."effectiveDate" BETWEEN ${from}::date AND ${to}::date`;
  return r.s;
}

describe("dashboard reconciles with the ledger and bookings", () => {
  it("money: revenue and profit = P&L; collections = verified receipts; balances = ledger; deposits and dues = bookings", async () => {
    const owner = await staffActor("owner");
    const d = await ownerDashboard.as(owner);
    const months = monthRanges(today);
    for (const [i, per] of d.periods.entries()) {
      const r = i === 0 ? { from: months[0].range.from, to: today } : months[i].range;
      const p = await profitAndLoss.as(owner, { kind: "custom", from: r.from, to: r.to, compare: "none" });
      expect(per.pnl.revenuePaise).toBe(p.revenue);
      expect(per.pnl.revenuePaise).toBe(await incomeSql(r.from, r.to));
      expect(per.pnl.profitPaise).toBe(p.netProfit);
      const rec = await q1<{ s: number }>`SELECT coalesce(sum("amountPaise"), 0)::int AS s FROM "Receipt" WHERE status = 'VERIFIED' AND purpose <> 'SECURITY_DEPOSIT' AND "receivedAt" >= ${new Date(`${r.from}T00:00:00+05:30`)} AND "receivedAt" < ${new Date(`${addDays(r.to, 1)}T00:00:00+05:30`)}`;
      expect(per.collections.collectedPaise).toBe(rec.s);
    }
    const money = await q1<{ s: number }>`SELECT coalesce(sum(jl."debitPaise" - jl."creditPaise"), 0)::int AS s FROM "JournalLine" jl JOIN "LedgerAccount" la ON la.id = jl."accountId" WHERE la.subtype IN ('CASH', 'BANK', 'GATEWAY_CLEARING') AND la."isActive"`;
    expect(d.positions.moneyPaise).toBe(money.s);
    const dep = await q1<{ s: number }>`SELECT coalesce(sum(jl."creditPaise" - jl."debitPaise"), 0)::int AS s FROM "JournalLine" jl JOIN "LedgerAccount" la ON la.id = jl."accountId" WHERE la."systemKey" = 'deposits'`;
    expect(d.positions.depositsHeldPaise).toBe(dep.s);
    // dues = every live booking's own ledger (due = bill − net payments), summed
    const live = await db().booking.findMany({ where: { status: { in: ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN", "CHECKED_OUT", "PAYMENT_CONFLICT"] } }, select: { id: true } });
    let dues = 0;
    let held = 0;
    for (const b of live) { const l = await bookingLedger(db(), b.id); dues += Math.max(0, l.duePaise); held += l.deposit.heldPaise; }
    expect(d.positions.duesPaise).toBe(dues);
    const closed = await db().booking.findMany({ where: { status: { notIn: ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN", "CHECKED_OUT", "PAYMENT_CONFLICT"] } }, select: { id: true } });
    for (const b of closed) held += (await bookingLedger(db(), b.id)).deposit.heldPaise;
    expect(d.positions.depositsHeldPaise).toBe(held);
  });

  it("bookings: nights sold, room revenue, ADR and RevPAR = bookings and their bill lines; occupancy over the physical homes", async () => {
    const d = await ownerDashboard.as(await staffActor("owner"));
    const homes = await db().unit.count({ where: { isActive: true, kind: { notIn: ["WHOLE_PROPERTY", "LAWN"] } } });
    for (const [i, per] of monthRanges(today).entries()) {
      const b = d.periods[i].bookings;
      expect(b.nightsSold).toBe(await nightsSql(per.range.from, per.range.to));
      expect(b.roomRevenuePaise).toBe(await roomRevenueSql(per.range.from, per.range.to));
      expect(b.adrPaise).toBe(b.nightsSold ? Math.round(b.roomRevenuePaise / b.nightsSold) : null);
      expect(b.availableNights).toBeLessThanOrEqual(homes * (Number(per.range.to.slice(8)) ));
      expect(b.revparPaise).toBe(b.availableNights ? Math.round(b.roomRevenuePaise / b.availableNights) : null);
      const conf = await q1<{ n: number }>`SELECT count(*)::int AS n FROM "Booking" WHERE "confirmedAt" >= ${new Date(`${per.range.from}T00:00:00+05:30`)} AND "confirmedAt" < ${new Date(`${addDays(per.range.to, 1)}T00:00:00+05:30`)}`;
      expect(b.confirmed).toBe(conf.n);
    }
  });

  it("funnel, reviews, operations and the next 30 days = the raw tables", async () => {
    const d = await ownerDashboard.as(await staffActor("owner"));
    const per = monthRanges(today)[1].range; // last month: complete
    const f = d.periods[1].funnel;
    const vis = await q1<{ n: number }>`SELECT count(DISTINCT "visitorId")::int AS n FROM "SiteVisit" WHERE "visitDate" BETWEEN ${per.from}::date AND ${per.to}::date`;
    expect(f.steps[0].count).toBe(vis.n);
    expect(vis.n).toBeGreaterThan(100);
    const enq = await q1<{ n: number }>`SELECT count(*)::int AS n FROM "Enquiry" WHERE "createdAt" >= ${new Date(`${per.from}T00:00:00+05:30`)} AND "createdAt" < ${new Date(`${addDays(per.to, 1)}T00:00:00+05:30`)} AND NOT ("sourceDetail" IS NOT DISTINCT FROM 'whatsapp_click' AND "phoneE164" IS NULL)`;
    expect(f.steps[1].count).toBe(enq.n);
    expect(f.byChannel.reduce((s, c) => s + c.enquiries, 0)).toBe(enq.n);
    expect(f.byChannel.reduce((s, c) => s + c.bookings, 0)).toBe(f.steps[3].count);
    expect(f.steps[1].conversionPct).toBe(vis.n ? Math.round((enq.n / vis.n) * 1000) / 10 : null);
    // reviews
    const rv = await q1<{ n: number; a: number | null }>`SELECT count(*)::int AS n, round(avg(rating)::numeric, 2)::float AS a FROM "Review" WHERE "reviewedAt" >= ${new Date(`${per.from}T00:00:00+05:30`)} AND "reviewedAt" < ${new Date(`${addDays(per.to, 1)}T00:00:00+05:30`)}`;
    expect(d.periods[1].reviews.count).toBe(rv.n);
    expect(d.periods[1].reviews.averageRating).toBe(rv.a);
    expect(d.latestReviews.length).toBeLessThanOrEqual(5);
    // operations
    expect(d.arrivals.length).toBe(await db().booking.count({ where: { checkInDate: new Date(`${today}T00:00:00Z`), status: { in: ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"] } } }));
    expect(d.unreconciled.receiptsToVerify).toBe(await db().receipt.count({ where: { status: "PENDING_VERIFICATION" } }));
    // next 30 days
    const booked = await q1<{ s: number }>`SELECT coalesce(sum(fl."amountPaise"), 0)::int AS s FROM "FolioLine" fl JOIN "Folio" f ON f.id = fl."folioId" JOIN "Booking" b ON b.id = f."bookingId" WHERE fl."voidedAt" IS NULL AND b.status::text = ANY(${LIVE}) AND fl."serviceDate" BETWEEN ${today}::date AND ${addDays(today, 29)}::date`;
    expect(d.next30.days).toHaveLength(30);
    expect(d.next30.bookedPaise).toBe(booked.s);
    expect(d.next30.days.reduce((s, x) => s + x.taken, 0)).toBe(await nightsSql(today, addDays(today, 29)));
  });

  it("is the Owner's", async () => {
    await expect(ownerDashboard.as(await staffActor("manager"))).rejects.toThrow();
    await expect(insightReport.as(await staffActor("manager"), "revenue")).rejects.toThrow();
  });
});

describe("reports", () => {
  const owner = () => staffActor("owner");
  const q = { kind: "custom" as const, from: addDays(today, -365), to: today, compare: "both" as const };

  it("every report runs, compares three periods, and exports to Excel and PDF", async () => {
    for (const name of INSIGHT_REPORTS) {
      const x = await insightReport.as(await owner(), name, q);
      expect(x.periods).toHaveLength(3);
      expect(x.kpis.every((k) => k.values.length === 3)).toBe(true);
      expect(x.tables.length).toBeGreaterThan(0);
      const tables = [kpiTable(x), ...x.tables];
      expect(Buffer.from((await tablesToXlsx(tables)).slice(0, 2)).toString()).toBe("PK");
      expect(Buffer.from((await tablesToPdf(tables, { title: x.title, subtitle: "test" })).slice(0, 5)).toString()).toBe("%PDF-");
    }
  });

  it("revenue: streams, direct + OTA and the P&L agree", async () => {
    const x = await insightReport.as(await owner(), "revenue", q);
    const total = x.kpis.find((k) => k.label === "Revenue")!.values[0]!;
    expect(total).toBe(await incomeSql(q.from, q.to));
    const streams = x.tables.find((t) => t.title === "By stream")!;
    expect(streams.rows.filter((r) => !r.style).reduce((s, r) => s + Math.round((r.cells[1] as number) * 100), 0)).toBe(total);
    const ch = x.tables.find((t) => t.title === "Direct vs OTA")!;
    expect(ch.rows.filter((r) => !r.style && !String(r.cells[0]).startsWith("  of which")).reduce((s, r) => s + Math.round((r.cells[1] as number) * 100), 0)).toBe(total);
  });

  it("occupancy: homes add up to the total; weekday + weekend = all; matches the bookings", async () => {
    const x = await insightReport.as(await owner(), "occupancy", q);
    const byHome = x.tables.find((t) => t.title === "By home")!;
    const body = byHome.rows.filter((r) => !r.style);
    const total = byHome.rows.find((r) => r.style === "total")!;
    expect(body.reduce((s, r) => s + (r.cells[2] as number), 0)).toBe(total.cells[2]);
    expect(total.cells[2]).toBe(await nightsSql(q.from, q.to));
    const wk = x.tables.find((t) => t.title === "Weekday and weekend")!;
    expect((wk.rows[0].cells[2] as number) + (wk.rows[1].cells[2] as number)).toBe(total.cells[2]);
    expect(Math.round((total.cells[4] as number) * 100)).toBe(await roomRevenueSql(q.from, q.to));
  });

  it("queries: the source table adds up to queries received; lost reasons add up to lost", async () => {
    const x = await insightReport.as(await owner(), "funnel", q);
    const src = x.tables.find((t) => t.title === "By source")!;
    const all = src.rows.find((r) => r.style === "total")!;
    expect(src.rows.filter((r) => !r.style).reduce((s, r) => s + (r.cells[1] as number), 0)).toBe(all.cells[1]);
    const lost = x.tables.find((t) => t.title === "Why queries were lost")!;
    expect(lost.rows.reduce((s, r) => s + (r.cells[1] as number), 0)).toBe(all.cells[4]);
  });

  it("dues ageing = dues outstanding; clients new + repeat = all; staff and pricing figures are consistent", async () => {
    const d = await insightReport.as(await owner(), "dues", q);
    const ageing = d.tables.find((t) => t.title === "Dues ageing")!;
    const dash = await ownerDashboard.as(await owner());
    expect(Math.round((ageing.rows.find((r) => r.style === "total")!.cells[2] as number) * 100)).toBe(dash.positions.duesPaise);
    const c = await insightReport.as(await owner(), "clients", q);
    const nr = c.tables[0];
    expect((nr.rows[0].cells[1] as number) + (nr.rows[1].cells[1] as number)).toBe(nr.rows[2].cells[1]);
    const stayed = await q1<{ n: number }>`SELECT count(DISTINCT "contactId")::int AS n FROM "Booking" WHERE status IN ('CHECKED_IN', 'CHECKED_OUT', 'CLOSED') AND "checkOutDate" BETWEEN ${q.from}::date AND ${q.to}::date`;
    expect(nr.rows[2].cells[1]).toBe(stayed.n);
    const p = await insightReport.as(await owner(), "pricing", q);
    const all = p.tables[0].rows.find((r) => r.style === "total")!;
    expect(all.cells[4]).toBe((all.cells[2] as number) ? Math.round(((all.cells[3] as number) / (all.cells[2] as number)) * 1000) / 10 : null);
    const s = await insightReport.as(await owner(), "staff", q);
    const cash = await q1<{ s: number }>`SELECT coalesce(sum("variancePaise"), 0)::int AS s FROM "CashCount" WHERE "countDate" BETWEEN ${q.from}::date AND ${q.to}::date`;
    expect(s.kpis.find((k) => k.label === "Cash differences (net)")!.values[0]).toBe(cash.s);
  });

  it("P&L report = the books' P&L", async () => {
    const x = await insightReport.as(await owner(), "pnl", { ...q, compare: "none" });
    const p = await profitAndLoss.as(await owner(), { kind: "custom", from: q.from, to: q.to, compare: "none" });
    expect(x.kpis.find((k) => k.label === "Net profit")!.values[0]).toBe(p.netProfit);
    expect(x.tables[0].title).toBe("Profit and loss");
  });
});

describe("monthly owner report", () => {
  it("goes to the Owner by email as a PDF from the 2nd, once; its numbers are the ledger's", async () => {
    const sent: EmailMessage[] = [];
    setChannelsForTests({ email: { provider: "test", send: async (m) => { sent.push(m); return { provider: "test", id: `e${sent.length}` }; } } });
    try {
      const first = new Date(`${today.slice(0, 7)}-01T10:00:00+05:30`);
      expect((await runOwnerReport(first)).sent).toBe(0); // the 1st: not yet
      const second = new Date(`${today.slice(0, 7)}-02T10:00:00+05:30`);
      expect((await runOwnerReport(second)).sent).toBe(1);
      expect(sent).toHaveLength(1);
      expect(sent[0].to).toBe((await db().user.findUniqueOrThrow({ where: { id: seed().staff.owner.userId }, select: { email: true } })).email);
      expect(Buffer.from(sent[0].attachments![0].content.slice(0, 5)).toString()).toBe("%PDF-");
      expect((await runOwnerReport(new Date(`${today.slice(0, 7)}-03T10:00:00+05:30`))).sent).toBe(0); // already sent
      expect(sent).toHaveLength(1);
      const month = previousMonth(today);
      expect(await db().reportDispatch.findFirst({ where: { kind: "owner_monthly", period: month, sentAt: { not: null } } })).toBeTruthy();
      const r = await ownerMonthlyReport.as(await staffActor("owner"), month);
      const glance = r.tables[0];
      const to = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
      expect(Math.round((glance.rows[0].cells[1] as number) * 100)).toBe(await incomeSql(`${month}-01`, to));
      expect(glance.rows.find((x) => x.cells[0] === "Nights sold")!.cells[1]).toBe(await nightsSql(`${month}-01`, to));
    } finally {
      setChannelsForTests(null);
    }
  });
});

describe("website visits", () => {
  it("classifies where visits came from and counts a browser once a day", async () => {
    expect(visitSource({ utm_source: "Newsletter", utm_medium: "email" })).toEqual({ source: "newsletter", medium: "email" });
    expect(visitSource({ gclid: "x" })).toEqual({ source: "google", medium: "cpc" });
    expect(visitSource({ referrer: "https://www.google.co.in/" })).toEqual({ source: "google", medium: "organic" });
    expect(visitSource({ referrer: "https://l.instagram.com/x", fbclid: "y" })).toEqual({ source: "instagram", medium: "social" });
    expect(visitSource({ referrer: "https://farmfete.in/stay", host: "farmfete.in" })).toEqual({ source: "direct", medium: null });
    expect(visitSource({ referrer: "https://blog.example.com/post" })).toEqual({ source: "blog.example.com", medium: "referral" });
    const before = await db().siteVisit.count();
    await recordVisit("test-visitor-1", { page: "/", referrer: "https://www.google.com/" });
    await recordVisit("test-visitor-1", { page: "/stay/the-nest" });
    expect(await db().siteVisit.count()).toBe(before + 1);
    const v = await db().siteVisit.findFirstOrThrow({ where: { visitorId: "test-visitor-1" } });
    expect(v).toMatchObject({ pages: 2, source: "google", landingPath: "/" });
  });
});
