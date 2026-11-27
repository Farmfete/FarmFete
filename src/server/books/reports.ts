import "server-only";
import { defineOp } from "@/lib/access/op";
import type { Db } from "@/lib/db/scoped";
import { CASH_SUBTYPES, pnlSection, type PnlSection } from "@/lib/books/chart";
import { addDays, nightsBetween, todayLocal } from "@/lib/format/dates";
import { InvalidRequest } from "@/server/availability/engine";
import { currentPropertyId } from "@/server/availability/ops";
import { readAccounts } from "./accounts-db";
import { splitEven } from "./post";

/**
 * Owner reports (books.read), all from the journal: P&L, trial balance, cash flow, GST, and
 * profitability by home and by booking type. Accrual (ADR-0011): revenue is what check-outs
 * and cancellations recognised in the period.
 */

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const pct = (x: number, of: number) => (of ? Math.round((x / of) * 1000) / 10 : null);

// ── periods ─────────────────────────────────────────────────────────────────

export type PeriodKind = "month" | "quarter" | "fy" | "custom";
export type Period = { kind: PeriodKind; from: string; to: string; label: string };

const lastDayOf = (y: number, m: number) => iso(new Date(Date.UTC(y, m, 0))); // m: 1-12
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fyStart = (d: string) => (Number(d.slice(5, 7)) >= 4 ? Number(d.slice(0, 4)) : Number(d.slice(0, 4)) - 1);

/** Month "2026-11", quarter "2026-Q3" (Indian FY quarters: Q1 = Apr–Jun), FY "2026" (Apr 2026–Mar 2027), or custom from/to. */
export function periodFor(kind: PeriodKind, anchor: string | undefined, today: string, from?: string, to?: string): Period {
  if (kind === "custom") {
    if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw new InvalidRequest("Choose a start and end date");
    return { kind, from, to, label: `${from} to ${to}` };
  }
  if (kind === "month") {
    const m = anchor && /^\d{4}-\d{2}$/.test(anchor) ? anchor : today.slice(0, 7);
    const y = Number(m.slice(0, 4));
    const mm = Number(m.slice(5, 7));
    return { kind, from: `${m}-01`, to: lastDayOf(y, mm), label: `${MON[mm - 1]} ${y}` };
  }
  if (kind === "quarter") {
    const q = anchor && /^\d{4}-Q[1-4]$/.test(anchor) ? anchor : (() => { const fy = fyStart(today); const mm = Number(today.slice(5, 7)); return `${fy}-Q${mm >= 4 ? Math.floor((mm - 4) / 3) + 1 : 4}`; })();
    const fy = Number(q.slice(0, 4));
    const n = Number(q.slice(6));
    const sm = 4 + (n - 1) * 3; // 4, 7, 10, 13
    const y = sm > 12 ? fy + 1 : fy;
    const m = sm > 12 ? sm - 12 : sm;
    return { kind, from: `${y}-${String(m).padStart(2, "0")}-01`, to: lastDayOf(y, m + 2), label: `Q${n} FY${String(fy).slice(2)}-${String(fy + 1).slice(2)} (${MON[m - 1]}–${MON[m + 1]} ${y})` };
  }
  const fy = anchor && /^\d{4}$/.test(anchor) ? Number(anchor) : fyStart(today);
  return { kind: "fy", from: `${fy}-04-01`, to: `${fy + 1}-03-31`, label: `FY ${fy}-${String(fy + 1).slice(2)}` };
}

const shiftYears = (d: string, n: number) => {
  const y = Number(d.slice(0, 4)) + n;
  const md = d.slice(5);
  return md === "02-29" ? `${y}-02-28` : `${y}-${md}`;
};
export function previousPeriod(p: Period): Period {
  if (p.kind === "month") { const d = addDays(p.from, -1); return periodFor("month", d.slice(0, 7), d); }
  if (p.kind === "quarter") return periodFor("quarter", undefined, addDays(p.from, -1));
  if (p.kind === "fy") return periodFor("fy", String(fyStart(p.from) - 1), p.from);
  const len = nightsBetween(p.from, p.to);
  const to = addDays(p.from, -1);
  return { kind: "custom", from: addDays(to, -len), to, label: `${addDays(to, -len)} to ${to}` };
}
export function lastYear(p: Period): Period {
  const from = shiftYears(p.from, -1);
  const to = p.kind === "month" ? lastDayOf(Number(from.slice(0, 4)), Number(from.slice(5, 7))) : shiftYears(p.to, -1);
  const lbl = p.kind === "custom" ? `${from} to ${to}` : p.kind === "fy" ? periodFor("fy", from.slice(0, 4), from).label : p.kind === "quarter" ? periodFor("quarter", undefined, from).label : periodFor("month", from.slice(0, 7), from).label;
  return { kind: p.kind, from, to, label: lbl };
}

async function context(db: Db) {
  const pid = await currentPropertyId(db);
  const p = await db.property.findUniqueOrThrow({ where: { id: pid }, select: { timezone: true, legalEntityId: true, legalEntity: { select: { name: true, gstStatus: true, gstin: true } } } });
  return { propertyId: pid, legalEntityId: p.legalEntityId, today: todayLocal(p.timezone), entity: p.legalEntity };
}

type Acct = { id: string; code: string; name: string; type: string; subtype: string; systemKey: string | null };
async function chart(db: Db, legalEntityId: string): Promise<Acct[]> {
  return db.ledgerAccount.findMany({ where: { legalEntityId }, select: { id: true, code: true, name: true, type: true, subtype: true, systemKey: true }, orderBy: { code: "asc" } });
}

/** Net movement per account in a date range (debit − credit). */
async function movements(db: Db, accountIds: string[], from: string, to: string) {
  const g = await db.journalLine.groupBy({ by: ["accountId"], where: { accountId: { in: accountIds }, journalEntry: { effectiveDate: { gte: day(from), lte: day(to) } } }, _sum: { debitPaise: true, creditPaise: true } });
  return new Map(g.map((x) => [x.accountId, (x._sum.debitPaise ?? 0) - (x._sum.creditPaise ?? 0)]));
}

// ── P&L ─────────────────────────────────────────────────────────────────────

export type PnlQuery = { kind?: PeriodKind; anchor?: string; from?: string; to?: string; compare?: "previous" | "last_year" | "both" | "none"; depreciation?: boolean };
export type PnlLine = { key: string; label: string; kind: "account" | "total" | "ratio" | "heading"; section?: PnlSection; values: (number | null)[]; pctOfRevenue: number | null };

export const profitAndLoss = defineOp({ perm: "books.read" }, async ({ db }, q: PnlQuery = {}) => {
  const c = await context(db);
  const period = periodFor(q.kind ?? "month", q.anchor, c.today, q.from, q.to);
  const compare = q.compare ?? "both";
  const periods = [period, ...(compare === "previous" || compare === "both" ? [previousPeriod(period)] : []), ...(compare === "last_year" || compare === "both" ? [lastYear(period)] : [])]
    .filter((p, i, all) => all.findIndex((x) => x.from === p.from && x.to === p.to) === i); // a year's previous period is last year: once
  const accts = (await chart(db, c.legalEntityId)).filter((a) => a.type === "INCOME" || a.type === "EXPENSE");
  const nets: Map<string, number>[] = [];
  for (const p of periods) nets.push(await movements(db, accts.map((a) => a.id), p.from, p.to));
  // income is credit-positive, expenses debit-positive
  const amt = (a: Acct, i: number) => { const v = nets[i].get(a.id) ?? 0; return a.type === "INCOME" ? -v : v; };
  const bySection = (s: PnlSection) => accts.filter((a) => pnlSection(a.type, a.subtype) === s);
  const sum = (s: PnlSection, i: number) => bySection(s).reduce((t, a) => t + amt(a, i), 0);
  const withDep = q.depreciation !== false;
  const revenue = periods.map((_, i) => sum("revenue", i));
  const direct = periods.map((_, i) => sum("direct", i));
  const opex = periods.map((_, i) => sum("operating", i));
  const below = periods.map((_, i) => (withDep ? sum("below", i) : 0));
  const gross = revenue.map((r, i) => r - direct[i]);
  const ebitda = gross.map((g, i) => g - opex[i]);
  const net = ebitda.map((e, i) => e - below[i]);
  const lines: PnlLine[] = [];
  const accountRows = (s: PnlSection) => {
    for (const a of bySection(s)) {
      const values = periods.map((_, i) => amt(a, i));
      if (values.every((v) => v === 0)) continue; // a head with nothing in any period stays off the page
      lines.push({ key: a.id, label: a.name, kind: "account", section: s, values, pctOfRevenue: pct(values[0], revenue[0]) });
    }
  };
  const total = (key: string, label: string, values: number[]) => lines.push({ key, label, kind: "total", values, pctOfRevenue: pct(values[0], revenue[0]) });
  const ratio = (key: string, label: string, num: number[]) => lines.push({ key, label, kind: "ratio", values: num.map((x, i) => pct(x, revenue[i])), pctOfRevenue: null });
  lines.push({ key: "h-rev", label: "Revenue", kind: "heading", values: [], pctOfRevenue: null });
  accountRows("revenue");
  total("revenue", "Total revenue", revenue);
  lines.push({ key: "h-direct", label: "Less direct costs", kind: "heading", values: [], pctOfRevenue: null });
  accountRows("direct");
  total("direct", "Total direct costs", direct);
  total("gross", "Gross profit", gross);
  ratio("gm", "Gross margin", gross);
  lines.push({ key: "h-opex", label: "Less operating expenses", kind: "heading", values: [], pctOfRevenue: null });
  accountRows("operating");
  total("opex", "Total operating expenses", opex);
  total("ebitda", "EBITDA", ebitda);
  ratio("ebitda-margin", "EBITDA margin", ebitda);
  if (withDep) {
    lines.push({ key: "h-below", label: "Less depreciation", kind: "heading", values: [], pctOfRevenue: null });
    accountRows("below");
  }
  total("net", "Net profit", net);
  ratio("net-margin", "Net margin", net);
  return { periods, lines, revenue: revenue[0], grossProfit: gross[0], ebitda: ebitda[0], netProfit: net[0], entity: c.entity.name, depreciation: withDep };
});

// ── trial balance ───────────────────────────────────────────────────────────

export const trialBalance = defineOp({ perm: "books.read" }, async ({ db }, asOf?: string) => {
  const c = await context(db);
  const d = asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : c.today;
  const accts = await chart(db, c.legalEntityId);
  const g = await db.journalLine.groupBy({ by: ["accountId"], where: { journalEntry: { legalEntityId: c.legalEntityId, effectiveDate: { lte: day(d) } } }, _sum: { debitPaise: true, creditPaise: true } });
  const m = new Map(g.map((x) => [x.accountId, (x._sum.debitPaise ?? 0) - (x._sum.creditPaise ?? 0)]));
  const rows = accts.map((a) => { const v = m.get(a.id) ?? 0; return { ...a, debitPaise: v > 0 ? v : 0, creditPaise: v < 0 ? -v : 0 }; }).filter((r) => r.debitPaise || r.creditPaise);
  const debit = rows.reduce((s, r) => s + r.debitPaise, 0);
  const credit = rows.reduce((s, r) => s + r.creditPaise, 0);
  return { asOf: d, rows, debitPaise: debit, creditPaise: credit, balanced: debit === credit };
});

// ── cash flow ───────────────────────────────────────────────────────────────

type FlowSection = "operating" | "investing" | "financing";
function flowLine(a: Acct): { section: FlowSection; label: string } {
  switch (a.systemKey) {
    case "guest_advances": return { section: "operating", label: "From guests (payments less refunds)" };
    case "deposits": return { section: "operating", label: "Security deposits (taken less returned)" };
    case "ota_receivable": return { section: "operating", label: "OTA payouts" };
    case "staff_payable": return { section: "operating", label: "Staff paid back" };
    case "payables": return { section: "operating", label: "Suppliers paid" };
    case "gst_payable": return { section: "operating", label: "GST paid" };
  }
  if (a.type === "INCOME") return { section: "operating", label: "Other income received" };
  if (a.type === "EXPENSE") {
    const s = pnlSection(a.type, a.subtype);
    return { section: "operating", label: s === "direct" ? `Direct costs paid: ${a.name}` : `Expenses paid: ${a.name}` };
  }
  if (a.subtype === "FIXED_ASSET") return { section: "investing", label: "Fixed assets bought" };
  if (a.type === "EQUITY") return { section: "financing", label: a.subtype === "DRAWINGS" ? "Owner's drawings" : "Owner's capital" };
  if (a.subtype === "LOAN") return { section: "financing", label: "Loans" };
  return { section: "operating", label: `Other: ${a.name}` };
}

/**
 * Direct method: every entry that moved cash, bank or Razorpay money is split by what was on
 * the other side. Moves between own money accounts (cash to bank) net to nothing.
 */
export const cashFlow = defineOp({ perm: "books.read" }, async ({ db }, q: PnlQuery = {}) => {
  const c = await context(db);
  const period = periodFor(q.kind ?? "month", q.anchor, c.today, q.from, q.to);
  const accts = await chart(db, c.legalEntityId);
  const byId = new Map(accts.map((a) => [a.id, a]));
  const cashIds = accts.filter((a) => (CASH_SUBTYPES as readonly string[]).includes(a.subtype)).map((a) => a.id);
  const openingRaw = await db.journalLine.aggregate({ where: { accountId: { in: cashIds }, journalEntry: { effectiveDate: { lt: day(period.from) } } }, _sum: { debitPaise: true, creditPaise: true } });
  const opening = (openingRaw._sum.debitPaise ?? 0) - (openingRaw._sum.creditPaise ?? 0);
  const entries = await db.journalEntry.findMany({
    where: { legalEntityId: c.legalEntityId, effectiveDate: { gte: day(period.from), lte: day(period.to) }, journalLines: { some: { accountId: { in: cashIds } } } },
    select: { journalLines: { select: { accountId: true, debitPaise: true, creditPaise: true } } },
  });
  const flows = new Map<string, { section: FlowSection; label: string; amount: number }>();
  let internal = 0;
  for (const e of entries) {
    const others = e.journalLines.filter((l) => !cashIds.includes(l.accountId));
    if (!others.length) { internal++; continue; }
    for (const l of others) {
      const a = byId.get(l.accountId)!;
      const f = flowLine(a);
      const k = `${f.section}|${f.label}`;
      const x = flows.get(k) ?? { ...f, amount: 0 };
      x.amount += l.creditPaise - l.debitPaise; // Cr on the other side = cash in
      flows.set(k, x);
    }
  }
  const sections = (["operating", "investing", "financing"] as const).map((s) => {
    const lines = [...flows.values()].filter((f) => f.section === s && f.amount).sort((x, y) => Math.abs(y.amount) - Math.abs(x.amount));
    return { section: s, lines, totalPaise: lines.reduce((t, l) => t + l.amount, 0) };
  });
  const net = sections.reduce((t, s) => t + s.totalPaise, 0);
  const closingRaw = await db.journalLine.aggregate({ where: { accountId: { in: cashIds }, journalEntry: { effectiveDate: { lte: day(period.to) } } }, _sum: { debitPaise: true, creditPaise: true } });
  const closing = (closingRaw._sum.debitPaise ?? 0) - (closingRaw._sum.creditPaise ?? 0);
  return { period, openingPaise: opening, sections, netPaise: net, closingPaise: closing, internalMoves: internal, ties: opening + net === closing };
});

// ── GST ─────────────────────────────────────────────────────────────────────

/** Output GST by month (as recognised at check-out), by rate, against the taxable revenue it came with; GST paid and what's left. */
export const gstSummary = defineOp({ perm: "books.read" }, async ({ db }, q: PnlQuery = {}) => {
  const c = await context(db);
  const period = periodFor(q.kind ?? "fy", q.anchor, c.today, q.from, q.to);
  const K = await readAccounts(db, c.legalEntityId);
  const lines = await db.journalLine.findMany({
    where: { journalEntry: { legalEntityId: c.legalEntityId, effectiveDate: { gte: day(period.from), lte: day(period.to) } }, OR: [{ accountId: K.gst_payable }, { account: { type: "INCOME" }, journalEntry: { sourceType: "REVENUE_RECOGNITION" } }] },
    select: { accountId: true, debitPaise: true, creditPaise: true, category: true, journalEntry: { select: { effectiveDate: true, sourceType: true } } },
  });
  const months = new Map<string, { month: string; taxablePaise: number; outputPaise: number; paidPaise: number; byRate: Record<string, number> }>();
  for (const l of lines) {
    const m = iso(l.journalEntry.effectiveDate).slice(0, 7);
    const x = months.get(m) ?? { month: m, taxablePaise: 0, outputPaise: 0, paidPaise: 0, byRate: {} };
    const net = l.creditPaise - l.debitPaise;
    if (l.accountId === K.gst_payable) {
      if (l.journalEntry.sourceType === "REVENUE_RECOGNITION") {
        x.outputPaise += net;
        const rate = (l.category ?? "gst:0").replace("gst:", "");
        x.byRate[rate] = (x.byRate[rate] ?? 0) + net;
      } else x.paidPaise += -net; // paid to the government (a transfer from the bank) or adjusted
    } else x.taxablePaise += net;
    months.set(m, x);
  }
  const opening = K.gst_payable ? await db.journalLine.aggregate({ where: { accountId: K.gst_payable, journalEntry: { effectiveDate: { lt: day(period.from) } } }, _sum: { debitPaise: true, creditPaise: true } }) : null;
  let bal = opening ? (opening._sum.creditPaise ?? 0) - (opening._sum.debitPaise ?? 0) : 0;
  const rows = [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).map((r) => { bal += r.outputPaise - r.paidPaise; return { ...r, payablePaise: bal }; });
  const rates = [...new Set(rows.flatMap((r) => Object.keys(r.byRate)))].sort((a, b) => Number(a) - Number(b));
  return { period, rows, rates, openingPaise: opening ? (opening._sum.creditPaise ?? 0) - (opening._sum.debitPaise ?? 0) : 0, totalOutputPaise: rows.reduce((s, r) => s + r.outputPaise, 0), entity: c.entity };
});

// ── profitability by home and by booking type ───────────────────────────────

async function taggedLines(db: Db, legalEntityId: string, from: string, to: string) {
  return db.journalLine.findMany({
    where: { journalEntry: { legalEntityId, effectiveDate: { gte: day(from), lte: day(to) } }, account: { type: { in: ["INCOME", "EXPENSE"] } } },
    select: { debitPaise: true, creditPaise: true, unitId: true, bookingId: true, account: { select: { type: true, subtype: true } } },
  });
}

export const unitProfitability = defineOp({ perm: "books.read" }, async ({ db }, q: PnlQuery = {}) => {
  const c = await context(db);
  const period = periodFor(q.kind ?? "month", q.anchor, c.today, q.from, q.to);
  const units = await db.unit.findMany({ select: { id: true, name: true }, orderBy: { sortOrder: "asc" } });
  const lines = await taggedLines(db, c.legalEntityId, period.from, period.to);
  const bookingUnits = new Map<string, string[]>();
  for (const bu of await db.bookingUnit.findMany({ where: { bookingId: { in: [...new Set(lines.map((l) => l.bookingId).filter((x): x is string => !!x))] } }, select: { bookingId: true, unitId: true } })) bookingUnits.set(bu.bookingId, [...(bookingUnits.get(bu.bookingId) ?? []), bu.unitId]);
  const row = () => ({ revenuePaise: 0, directPaise: 0, operatingPaise: 0 });
  const per = new Map(units.map((u) => [u.id, row()]));
  const shared = row();
  const add = (target: ReturnType<typeof row>, l: (typeof lines)[number], amount: number) => {
    const s = pnlSection(l.account.type, l.account.subtype);
    if (s === "revenue") target.revenuePaise += amount;
    else if (s === "direct") target.directPaise += amount;
    else if (s === "operating") target.operatingPaise += amount;
  };
  for (const l of lines) {
    const amount = l.account.type === "INCOME" ? l.creditPaise - l.debitPaise : l.debitPaise - l.creditPaise;
    if (l.unitId && per.has(l.unitId)) { add(per.get(l.unitId)!, l, amount); continue; }
    const bu = l.bookingId ? bookingUnits.get(l.bookingId) : undefined;
    if (bu?.length) { splitEven(amount, bu.length).forEach((x, i) => { const t = per.get(bu[i]); if (t) add(t, l, x); }); continue; }
    add(shared, l, amount);
  }
  // nights sold: stays that checked out in the period
  const stays = await db.bookingUnit.findMany({ where: { booking: { status: { in: ["CHECKED_OUT", "CLOSED"] }, checkOutDate: { gte: day(period.from), lte: day(period.to) } } }, select: { unitId: true, booking: { select: { checkInDate: true, checkOutDate: true } } } });
  const nights = new Map<string, number>();
  for (const s of stays) nights.set(s.unitId, (nights.get(s.unitId) ?? 0) + nightsBetween(iso(s.booking.checkInDate), iso(s.booking.checkOutDate)));
  const totalRev = [...per.values()].reduce((t, r) => t + r.revenuePaise, 0);
  const sharedCost = shared.directPaise + shared.operatingPaise - shared.revenuePaise;
  const rows = units.map((u) => {
    const r = per.get(u.id)!;
    const contribution = r.revenuePaise - r.directPaise - r.operatingPaise;
    const share = totalRev ? Math.round((sharedCost * r.revenuePaise) / totalRev) : 0;
    const n = nights.get(u.id) ?? 0;
    return { unitId: u.id, name: u.name, ...r, contributionPaise: contribution, marginPct: pct(contribution, r.revenuePaise), nights: n, revenuePerNightPaise: n ? Math.round(r.revenuePaise / n) : null, sharedCostPaise: share, afterSharedPaise: contribution - share };
  }).filter((r) => r.revenuePaise || r.directPaise || r.operatingPaise || r.nights);
  return { period, rows, shared, sharedCostPaise: sharedCost };
});

const TYPE_LABEL: Record<string, string> = { website: "Website (direct)", offline: "Phone, WhatsApp, walk-in", referral: "Referral", corporate: "Corporate / agent", ota: "OTA", day: "Day picnic / event", import: "Imported" };
function bookingType(b: { kind: string; source: string; channel: string; quote: { channel: string } | null }) {
  if (b.kind === "DAY_EVENT") return "day";
  if (b.channel !== "DIRECT" || b.source === "CHANNEL") return "ota";
  if (b.quote?.channel === "CORPORATE" || b.source === "AGENT") return "corporate";
  if (b.source === "WEBSITE") return "website";
  if (b.source === "REFERRAL") return "referral";
  if (b.source === "IMPORT") return "import";
  return "offline";
}

export const bookingTypeProfitability = defineOp({ perm: "books.read" }, async ({ db }, q: PnlQuery = {}) => {
  const c = await context(db);
  const period = periodFor(q.kind ?? "month", q.anchor, c.today, q.from, q.to);
  const lines = (await taggedLines(db, c.legalEntityId, period.from, period.to)).filter((l) => l.bookingId);
  const bookings = await db.booking.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.bookingId!))] } }, select: { id: true, kind: true, source: true, channel: true, quote: { select: { channel: true } } } });
  const type = new Map(bookings.map((b) => [b.id, bookingType(b)]));
  const agg = new Map<string, { type: string; bookings: Set<string>; revenuePaise: number; commissionPaise: number; feesPaise: number; otherDirectPaise: number }>();
  for (const l of lines) {
    const t = type.get(l.bookingId!) ?? "offline";
    const x = agg.get(t) ?? { type: t, bookings: new Set(), revenuePaise: 0, commissionPaise: 0, feesPaise: 0, otherDirectPaise: 0 };
    if (l.account.type === "INCOME") { x.revenuePaise += l.creditPaise - l.debitPaise; x.bookings.add(l.bookingId!); }
    else if (l.account.subtype === "CHANNEL_COMMISSION") x.commissionPaise += l.debitPaise - l.creditPaise;
    else if (l.account.subtype === "GATEWAY_FEES") x.feesPaise += l.debitPaise - l.creditPaise;
    else x.otherDirectPaise += l.debitPaise - l.creditPaise;
    agg.set(t, x);
  }
  const rows = [...agg.values()].map((x) => {
    const direct = x.commissionPaise + x.feesPaise + x.otherDirectPaise;
    const contribution = x.revenuePaise - direct;
    return { type: x.type, label: TYPE_LABEL[x.type] ?? x.type, bookings: x.bookings.size, revenuePaise: x.revenuePaise, commissionPaise: x.commissionPaise, feesPaise: x.feesPaise, otherDirectPaise: x.otherDirectPaise, contributionPaise: contribution, marginPct: pct(contribution, x.revenuePaise), perBookingPaise: x.bookings.size ? Math.round(x.revenuePaise / x.bookings.size) : null };
  }).sort((a, b) => b.revenuePaise - a.revenuePaise);
  return { period, rows };
});

/** Recognised revenue for bookings in a range, straight from their bills (used to cross-check the P&L). */
export async function recognisedFromBills(db: Db, from: string, to: string) {
  const entries = await db.journalLine.findMany({ where: { journalEntry: { sourceType: "REVENUE_RECOGNITION", effectiveDate: { gte: day(from), lte: day(to) } }, account: { type: "INCOME" } }, select: { creditPaise: true, debitPaise: true } });
  return entries.reduce((s, l) => s + l.creditPaise - l.debitPaise, 0);
}
