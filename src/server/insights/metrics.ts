import type { Db } from "@/lib/db/scoped";
import { CASH_SUBTYPES } from "@/lib/books/chart";
import { addDays, nightsBetween } from "@/lib/format/dates";
import { splitEven } from "@/server/books/post";

/**
 * One definition per number (library: callers guard). Dashboard, reports, the monthly PDF and
 * the reconciliation tests all call these, so a figure means the same thing everywhere.
 *
 * Stay-date figures (nights, occupancy, ADR, RevPAR, booked revenue) come from the bookings and
 * their bill lines dated on each night. Money figures (revenue, profit, balances) come from the
 * ledger: revenue is what check-outs recognised in the period (accrual, ADR-0011).
 */

export type Range = { from: string; to: string };
export const day = (s: string) => new Date(`${s}T00:00:00Z`);
export const iso = (d: Date) => d.toISOString().slice(0, 10);
export const pct = (x: number, of: number) => (of ? Math.round((x / of) * 1000) / 10 : null);
const days = (r: Range) => nightsBetween(r.from, addDays(r.to, 1));
const isWeekend = (d: string) => [5, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()); // Friday and Saturday nights

/** Bookings that hold their dates (the stay is sold). */
export const LIVE = ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN", "CHECKED_OUT", "CLOSED"] as const;

// ── inventory ───────────────────────────────────────────────────────────────

/** The homes that are actually slept in. "Entire Farm" is a way of selling them all, not an extra home. */
export async function physicalUnits(db: Db, propertyId: string) {
  const units = await db.unit.findMany({ where: { propertyId, isActive: true }, select: { id: true, name: true, kind: true, parentUnitId: true, sortOrder: true }, orderBy: { sortOrder: "asc" } });
  const physical = units.filter((u) => u.kind !== "WHOLE_PROPERTY" && u.kind !== "LAWN");
  const covers = new Map<string, string[]>();
  for (const u of units) {
    if (u.kind === "WHOLE_PROPERTY") {
      const kids = units.filter((c) => c.parentUnitId === u.id && c.kind !== "LAWN").map((c) => c.id);
      covers.set(u.id, kids.length ? kids : physical.map((p) => p.id));
    } else if (u.kind !== "LAWN") covers.set(u.id, [u.id]);
  }
  return { physical, covers, all: units };
}

/** Unit-nights closed for maintenance or the owner's own use, per physical unit, within the range. */
async function blockedNights(db: Db, propertyId: string, r: Range, covers: Map<string, string[]>) {
  const blocks = await db.inventoryBlock.findMany({ where: { propertyId, isActive: true, kind: { in: ["MAINTENANCE", "OWNER_BLOCK"] }, startAt: { lt: day(addDays(r.to, 1)) }, endAt: { gt: day(r.from) } }, select: { unitId: true, startAt: true, endAt: true } });
  const out = new Set<string>(); // unitId|date
  for (const b of blocks) {
    const s = iso(b.startAt) < r.from ? r.from : iso(b.startAt);
    const e = iso(b.endAt) > addDays(r.to, 1) ? addDays(r.to, 1) : iso(b.endAt);
    for (let d = s; d < e; d = addDays(d, 1)) for (const u of covers.get(b.unitId) ?? [b.unitId]) out.add(`${u}|${d}`);
  }
  return out;
}

export type NightRow = { bookingId: string; unitId: string; date: string; revenuePaise: number };

/**
 * Every physical unit-night sold in the range, with its room revenue: the stay's
 * accommodation lines for that night (plus extra-guest, early / late and discounts), split
 * evenly across the homes the booking holds that night.
 */
export async function soldNights(db: Db, propertyId: string, r: Range): Promise<NightRow[]> {
  const { covers } = await physicalUnits(db, propertyId);
  const bookings = await db.booking.findMany({
    where: { propertyId, status: { in: [...LIVE] }, checkInDate: { lte: day(r.to) }, checkOutDate: { gt: day(r.from) }, kind: "STAY" },
    select: { id: true, checkInDate: true, checkOutDate: true, bookingUnits: { select: { unitId: true } } },
  });
  const lines = await db.folioLine.findMany({
    where: { folio: { bookingId: { in: bookings.map((b) => b.id) } }, voidedAt: null, kind: { in: ["ACCOMMODATION", "EXTRA_GUEST", "EARLY_CHECKIN", "LATE_CHECKOUT", "DISCOUNT"] } },
    select: { amountPaise: true, serviceDate: true, kind: true, folio: { select: { bookingId: true } } },
  });
  const rev = new Map<string, number>(); // bookingId|date
  for (const l of lines) {
    const k = `${l.folio.bookingId}|${iso(l.serviceDate)}`;
    rev.set(k, (rev.get(k) ?? 0) + l.amountPaise);
  }
  const out: NightRow[] = [];
  for (const b of bookings) {
    const units = [...new Set(b.bookingUnits.flatMap((u) => covers.get(u.unitId) ?? []))];
    if (!units.length) continue;
    const ci = iso(b.checkInDate);
    const co = iso(b.checkOutDate);
    for (let d = ci < r.from ? r.from : ci; d < co && d <= r.to; d = addDays(d, 1)) {
      // a discount dated on check-in day spreads over the stay's nights with the rest of the room revenue
      splitEven(rev.get(`${b.id}|${d}`) ?? 0, units.length).forEach((x, i) => out.push({ bookingId: b.id, unitId: units[i], date: d, revenuePaise: x }));
    }
  }
  return out;
}

export type Occupancy = { availableNights: number; soldNights: number; occupancyPct: number | null; roomRevenuePaise: number; adrPaise: number | null; revparPaise: number | null };
function occ(available: number, sold: number, revenue: number): Occupancy {
  return { availableNights: available, soldNights: sold, occupancyPct: pct(sold, available), roomRevenuePaise: revenue, adrPaise: sold ? Math.round(revenue / sold) : null, revparPaise: available ? Math.round(revenue / available) : null };
}

/** Occupancy, ADR (room revenue ÷ nights sold) and RevPAR (room revenue ÷ nights available). */
export async function occupancy(db: Db, propertyId: string, r: Range) {
  const { physical, covers } = await physicalUnits(db, propertyId);
  const blocked = await blockedNights(db, propertyId, r, covers);
  const nights = await soldNights(db, propertyId, r);
  const n = days(r);
  const avail = (filter: (u: string, d: string) => boolean) => {
    let c = 0;
    for (const u of physical) for (let d = r.from; d <= r.to; d = addDays(d, 1)) if (filter(u.id, d) && !blocked.has(`${u.id}|${d}`)) c++;
    return c;
  };
  const total = occ(physical.length * n - [...blocked].filter((k) => physical.some((u) => k.startsWith(u.id))).length, nights.length, nights.reduce((s, x) => s + x.revenuePaise, 0));
  const byUnit = physical.map((u) => {
    const mine = nights.filter((x) => x.unitId === u.id);
    return { unitId: u.id, name: u.name, ...occ(avail((id) => id === u.id), mine.length, mine.reduce((s, x) => s + x.revenuePaise, 0)) };
  });
  const part = (pred: (d: string) => boolean) => {
    const mine = nights.filter((x) => pred(x.date));
    return occ(avail((_, d) => pred(d)), mine.length, mine.reduce((s, x) => s + x.revenuePaise, 0));
  };
  return { total, byUnit, weekday: part((d) => !isWeekend(d)), weekend: part(isWeekend), nights, physical };
}

/** Each night's season (highest priority active season covering it, any unit), or "Regular". */
export async function seasonOf(db: Db, propertyId: string, r: Range) {
  const seasons = await db.season.findMany({ where: { propertyId, isActive: true, unitId: null, startDate: { lte: day(r.to) }, endDate: { gt: day(r.from) } }, select: { name: true, kind: true, startDate: true, endDate: true, priority: true }, orderBy: { priority: "desc" } });
  return (d: string) => seasons.find((s) => iso(s.startDate) <= d && d < iso(s.endDate)) ?? null;
}

// ── funnel ──────────────────────────────────────────────────────────────────

export const CHANNEL_LABEL: Record<string, string> = { website: "Website", whatsapp: "WhatsApp", phone: "Phone", instagram: "Instagram", email: "Email", walk_in: "Walk-in", referral: "Referral", ota: "OTA", agent: "Corporate / agent", import: "Imported", other: "Other" };
export const enquiryChannel = (c: string) => ({ WEBSITE: "website", WHATSAPP: "whatsapp", PHONE: "phone", INSTAGRAM: "instagram", EMAIL: "email", WALK_IN: "walk_in", REFERRAL: "referral", OTA: "ota", IMPORT: "import" } as Record<string, string>)[c] ?? "other";
export const bookingChannel = (b: { source: string; channel: string }) => (b.channel !== "DIRECT" ? "ota" : ({ WEBSITE: "website", PHONE: "phone", WHATSAPP: "whatsapp", WALK_IN: "walk_in", REFERRAL: "referral", AGENT: "agent", CHANNEL: "ota", IMPORT: "import" } as Record<string, string>)[b.source] ?? "other");

/** A query, not an anonymous WhatsApp tap nobody wrote from (those count as taps). */
export const REAL_QUERY = { NOT: { sourceDetail: "whatsapp_click", phoneE164: null } };

/**
 * Activity in the period, each step counted on its own date: visitors (distinct browsers),
 * queries received, queries quoted, bookings confirmed. Conversion = step ÷ previous step.
 */
export async function funnel(db: Db, propertyId: string, r: Range) {
  const range = { gte: day(r.from), lt: day(addDays(r.to, 1)) };
  const ist = { gte: new Date(`${r.from}T00:00:00+05:30`), lt: new Date(`${addDays(r.to, 1)}T00:00:00+05:30`) };
  const visits = await db.siteVisit.findMany({ where: { propertyId, visitDate: range }, select: { visitorId: true, source: true } });
  const visitors = new Set(visits.map((v) => v.visitorId)).size;
  const bySource = new Map<string, Set<string>>();
  for (const v of visits) bySource.set(v.source, (bySource.get(v.source) ?? new Set()).add(v.visitorId));
  const enquiries = await db.enquiry.findMany({ where: { createdAt: ist, ...REAL_QUERY }, select: { channel: true } });
  const quoted = await db.enquiry.findMany({ where: { quotedAt: ist, ...REAL_QUERY }, select: { channel: true } });
  const taps = await db.enquiry.count({ where: { createdAt: ist, sourceDetail: "whatsapp_click" } });
  const bookings = await db.booking.findMany({ where: { propertyId, confirmedAt: ist }, select: { source: true, channel: true } });
  const ch = new Map<string, { visitors: number; enquiries: number; quotes: number; bookings: number }>();
  const row = (k: string) => { const x = ch.get(k) ?? { visitors: 0, enquiries: 0, quotes: 0, bookings: 0 }; ch.set(k, x); return x; };
  row("website").visitors = visitors;
  for (const e of enquiries) row(enquiryChannel(e.channel)).enquiries++;
  for (const e of quoted) row(enquiryChannel(e.channel)).quotes++;
  for (const b of bookings) row(bookingChannel(b)).bookings++;
  const steps = [
    { key: "visitors", label: "Website visitors", count: visitors },
    { key: "enquiries", label: "Queries", count: enquiries.length },
    { key: "quotes", label: "Quotes sent", count: quoted.length },
    { key: "bookings", label: "Bookings confirmed", count: bookings.length },
  ].map((s, i, all) => ({ ...s, conversionPct: i ? pct(s.count, all[i - 1].count) : null }));
  return {
    steps, whatsappTaps: taps,
    byChannel: [...ch.entries()].map(([k, v]) => ({ key: k, label: CHANNEL_LABEL[k] ?? k, ...v, queryToBookingPct: pct(v.bookings, v.enquiries) })).sort((a, b) => b.bookings - a.bookings || b.enquiries - a.enquiries),
    visitorsBySource: [...bySource.entries()].map(([source, s]) => ({ source, visitors: s.size })).sort((a, b) => b.visitors - a.visitors),
  };
}

// ── bookings ────────────────────────────────────────────────────────────────

export async function bookingStats(db: Db, propertyId: string, r: Range) {
  const ist = { gte: new Date(`${r.from}T00:00:00+05:30`), lt: new Date(`${addDays(r.to, 1)}T00:00:00+05:30`) };
  const confirmed = await db.booking.findMany({ where: { propertyId, confirmedAt: ist }, select: { confirmedAt: true, checkInDate: true } });
  const lead = confirmed.map((b) => Math.max(0, Math.round((b.checkInDate.getTime() - new Date(`${new Date(b.confirmedAt!.getTime() + 19_800_000).toISOString().slice(0, 10)}T00:00:00Z`).getTime()) / 86_400_000)));
  const cancelled = await db.booking.findMany({ where: { propertyId, cancelledAt: ist }, select: { id: true } });
  const o = await occupancy(db, propertyId, r);
  return {
    confirmed: confirmed.length, nightsSold: o.total.soldNights, occupancyPct: o.total.occupancyPct, adrPaise: o.total.adrPaise, revparPaise: o.total.revparPaise,
    availableNights: o.total.availableNights, roomRevenuePaise: o.total.roomRevenuePaise,
    avgLeadDays: lead.length ? Math.round(lead.reduce((s, x) => s + x, 0) / lead.length) : null, cancellations: cancelled.length,
  };
}

// ── money (ledger) ──────────────────────────────────────────────────────────

/** Income − costs in the range, from the journal (= the P&L's total revenue and net profit). */
export async function ledgerPnl(db: Db, legalEntityId: string, r: Range) {
  const g = await db.journalLine.groupBy({
    by: ["accountId"], where: { journalEntry: { legalEntityId, effectiveDate: { gte: day(r.from), lte: day(r.to) } }, account: { type: { in: ["INCOME", "EXPENSE"] } } },
    _sum: { debitPaise: true, creditPaise: true },
  });
  const accts = new Map((await db.ledgerAccount.findMany({ where: { legalEntityId }, select: { id: true, type: true } })).map((a) => [a.id, a.type]));
  let revenue = 0;
  let costs = 0;
  for (const x of g) {
    const v = (x._sum.creditPaise ?? 0) - (x._sum.debitPaise ?? 0);
    if (accts.get(x.accountId) === "INCOME") revenue += v; else costs -= v;
  }
  return { revenuePaise: revenue, costsPaise: costs, profitPaise: revenue - costs };
}

/**
 * Where the money went in a month, from the books: expense accounts by category and by home;
 * who spent it (approved staff spends); what is still waiting for approval; the biggest items.
 * Caretaker and kitchen spends count once a manager approves them (they post through the
 * posting library), so this matches the P&L.
 */
export async function expenseOverview(db: Db, legalEntityId: string, r: Range) {
  const inRange = { journalEntry: { legalEntityId, effectiveDate: { gte: day(r.from), lte: day(r.to) } }, account: { type: "EXPENSE" as const } };
  const byAcct = await db.journalLine.groupBy({ by: ["accountId"], where: inRange, _sum: { debitPaise: true, creditPaise: true } });
  const byUnit = await db.journalLine.groupBy({ by: ["unitId"], where: inRange, _sum: { debitPaise: true, creditPaise: true } });
  const names = new Map((await db.ledgerAccount.findMany({ where: { legalEntityId, type: "EXPENSE" }, select: { id: true, name: true } })).map((a) => [a.id, a.name]));
  const units = new Map((await db.unit.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const net = (x: { _sum: { debitPaise: number | null; creditPaise: number | null } }) => (x._sum.debitPaise ?? 0) - (x._sum.creditPaise ?? 0);
  const categories = byAcct.map((x) => ({ id: x.accountId, name: names.get(x.accountId) ?? "Other", paise: net(x) })).filter((x) => x.paise !== 0).sort((a, b) => b.paise - a.paise);
  const homes = byUnit.map((x) => ({ id: x.unitId, name: x.unitId ? units.get(x.unitId) ?? "Home" : "Whole farm / shared", paise: net(x) })).filter((x) => x.paise !== 0).sort((a, b) => b.paise - a.paise);
  const ist = { gte: new Date(`${r.from}T00:00:00+05:30`), lt: new Date(`${addDays(r.to, 1)}T00:00:00+05:30`) };
  const done = ["APPROVED", "PARTIALLY_PAID", "PAID", "RECONCILED"] as ("APPROVED")[];
  const byPerson = await db.expense.groupBy({ by: ["spentByMembershipId"], where: { legalEntityId, status: { in: done }, incurredAt: ist }, _sum: { totalPaise: true }, _count: { _all: true } });
  const people = new Map((await db.membership.findMany({ where: { id: { in: byPerson.map((x) => x.spentByMembershipId) } }, select: { id: true, displayName: true } })).map((m) => [m.id, m.displayName]));
  const pending = await db.expense.aggregate({ where: { legalEntityId, status: { in: ["SUBMITTED", "NEEDS_EVIDENCE"] } }, _sum: { totalPaise: true }, _count: { _all: true } });
  const top = await db.expense.findMany({ where: { legalEntityId, status: { in: done }, incurredAt: ist }, orderBy: { totalPaise: "desc" }, take: 5, select: { id: true, description: true, totalPaise: true, incurredAt: true, categoryAccount: { select: { name: true } }, spentBy: { select: { displayName: true } } } });
  return {
    totalPaise: categories.reduce((s, c) => s + c.paise, 0), categories, homes,
    people: byPerson.map((x) => ({ id: x.spentByMembershipId, name: people.get(x.spentByMembershipId) ?? "Staff", paise: x._sum.totalPaise ?? 0, count: x._count._all })).sort((a, b) => b.paise - a.paise),
    pending: { paise: pending._sum.totalPaise ?? 0, count: pending._count._all },
    top,
  };
}

/** Money received from guests (verified receipts, deposits excluded) and refunds paid out, in the range. */
export async function collections(db: Db, r: Range) {
  const ist = { gte: new Date(`${r.from}T00:00:00+05:30`), lt: new Date(`${addDays(r.to, 1)}T00:00:00+05:30`) };
  const rec = await db.receipt.aggregate({ where: { status: "VERIFIED", purpose: { not: "SECURITY_DEPOSIT" }, receivedAt: ist }, _sum: { amountPaise: true }, _count: { _all: true } });
  const ref = await db.refund.aggregate({ where: { status: "SUCCEEDED", succeededAt: ist, receipt: { purpose: { not: "SECURITY_DEPOSIT" } } }, _sum: { amountPaise: true } });
  return { collectedPaise: rec._sum.amountPaise ?? 0, receipts: rec._count._all, refundedPaise: ref._sum.amountPaise ?? 0 };
}

/** What is owed and held right now. */
export async function positions(db: Db, legalEntityId: string) {
  const accts = await db.ledgerAccount.findMany({ where: { legalEntityId, isActive: true }, select: { id: true, name: true, subtype: true, systemKey: true } });
  const sums = new Map((await db.journalLine.groupBy({ by: ["accountId"], where: { accountId: { in: accts.map((a) => a.id) } }, _sum: { debitPaise: true, creditPaise: true } })).map((s) => [s.accountId, (s._sum.debitPaise ?? 0) - (s._sum.creditPaise ?? 0)]));
  const money = accts.filter((a) => (CASH_SUBTYPES as readonly string[]).includes(a.subtype)).map((a) => ({ id: a.id, name: a.name, subtype: a.subtype, balancePaise: sums.get(a.id) ?? 0 }));
  const deposits = accts.find((a) => a.systemKey === "deposits");
  const dues = await duesByBooking(db);
  const pending = await db.refund.aggregate({ where: { status: { in: ["REQUESTED", "CALCULATED", "APPROVAL_REQUIRED", "APPROVED", "SUBMITTED", "PROCESSING", "RECONCILIATION_NEEDED"] } }, _sum: { amountPaise: true }, _count: { _all: true } });
  return {
    money, moneyPaise: money.reduce((s, a) => s + a.balancePaise, 0),
    depositsHeldPaise: deposits ? 0 - (sums.get(deposits.id) ?? 0) : 0,
    duesPaise: dues.reduce((t, d) => t + d.duePaise, 0), duesBookings: dues.length,
    refundsPendingPaise: pending._sum.amountPaise ?? 0, refundsPending: pending._count._all,
  };
}

/**
 * What each live booking still owes, from its bill and payments (the bookings ledger's rule:
 * due = bill − verified payments to it + refunds of those payments). Deposits aren't the bill.
 */
export async function duesByBooking(db: Db) {
  return db.$queryRaw<{ id: string; code: string; status: string; checkInDate: Date; checkOutDate: Date; channel: string; firstName: string; lastName: string | null; duePaise: number }[]>`
    WITH live AS MATERIALIZED (SELECT id FROM "Booking" WHERE status IN ('CONFIRMED', 'PRE_ARRIVAL', 'CHECKED_IN', 'CHECKED_OUT', 'PAYMENT_CONFLICT')),
    -- only live bookings' lines: closed history stays out of the sums (and out of the RLS checks)
    bill AS (SELECT f."bookingId" AS id, sum(fl."amountPaise" + fl."taxPaise") AS t FROM "FolioLine" fl JOIN "Folio" f ON f.id = fl."folioId" WHERE fl."voidedAt" IS NULL AND f."bookingId" IN (SELECT id FROM live) GROUP BY 1),
    paid AS (SELECT ra."bookingId" AS id, sum(ra."amountPaise") AS p FROM "ReceiptAllocation" ra JOIN "Receipt" r ON r.id = ra."receiptId" WHERE r.status = 'VERIFIED' AND ra."folioId" IS NOT NULL AND ra."bookingId" IN (SELECT id FROM live) GROUP BY 1),
    back AS (SELECT rf."bookingId" AS id, sum(rf."amountPaise") AS x FROM "Refund" rf JOIN "Receipt" r ON r.id = rf."receiptId" WHERE rf.status = 'SUCCEEDED' AND r.purpose <> 'SECURITY_DEPOSIT' AND rf."bookingId" IN (SELECT id FROM live) GROUP BY 1)
    SELECT b.id, b.code, b.status::text AS status, b."checkInDate", b."checkOutDate", b.channel::text AS channel, c."firstName", c."lastName",
           (coalesce(bill.t, 0) - coalesce(paid.p, 0) + coalesce(back.x, 0))::int AS "duePaise"
      FROM "Booking" b JOIN live ON live.id = b.id JOIN "Contact" c ON c.id = b."contactId"
      LEFT JOIN bill ON bill.id = b.id LEFT JOIN paid ON paid.id = b.id LEFT JOIN back ON back.id = b.id
     WHERE true
       AND coalesce(bill.t, 0) - coalesce(paid.p, 0) + coalesce(back.x, 0) > 0
     ORDER BY b."checkOutDate"`;
}

// ── reviews ─────────────────────────────────────────────────────────────────

export async function reviewStats(db: Db, propertyId: string, r: Range) {
  const rows = await db.review.findMany({ where: { propertyId, reviewedAt: { gte: new Date(`${r.from}T00:00:00+05:30`), lt: new Date(`${addDays(r.to, 1)}T00:00:00+05:30`) } }, select: { rating: true, nps: true } });
  const nps = rows.map((x) => x.nps).filter((x): x is number => x !== null);
  return {
    count: rows.length, averageRating: rows.length ? Math.round((rows.reduce((s, x) => s + x.rating, 0) / rows.length) * 100) / 100 : null,
    nps: nps.length ? Math.round(((nps.filter((x) => x >= 9).length - nps.filter((x) => x <= 6).length) / nps.length) * 100) : null, npsAnswers: nps.length,
  };
}

// ── next 30 days ────────────────────────────────────────────────────────────

/** Each coming night: homes taken (of the physical ones) and revenue on the books for that date (bill lines before GST). */
export async function forward(db: Db, propertyId: string, from: string, n = 30) {
  const r = { from, to: addDays(from, n - 1) };
  const o = await occupancy(db, propertyId, r);
  const lines = await db.folioLine.findMany({
    where: { voidedAt: null, serviceDate: { gte: day(r.from), lte: day(r.to) }, folio: { booking: { status: { in: [...LIVE] } } } },
    select: { amountPaise: true, serviceDate: true },
  });
  const byDay = new Map<string, number>();
  for (const l of lines) byDay.set(iso(l.serviceDate), (byDay.get(iso(l.serviceDate)) ?? 0) + l.amountPaise);
  const units = o.physical.length;
  const out = [];
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) {
    const taken = new Set(o.nights.filter((x) => x.date === d).map((x) => x.unitId)).size;
    out.push({ date: d, taken, units, occupancyPct: pct(taken, units), bookedPaise: byDay.get(d) ?? 0, weekend: isWeekend(d) });
  }
  return { days: out, bookedPaise: out.reduce((s, x) => s + x.bookedPaise, 0), occupancyPct: o.total.occupancyPct };
}
