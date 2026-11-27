import "server-only";
import { createHash } from "node:crypto";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { StaffActor } from "@/lib/access/actor";
import { audit } from "@/lib/audit";
import { parseCsv } from "@/lib/csv";
import type { Db } from "@/lib/db/scoped";
import { addDays, nightsBetween, todayLocal } from "@/lib/format/dates";
import { InvalidRequest } from "@/server/availability/engine";
import { currentPropertyId } from "@/server/availability/ops";
import { postSettlement, type SettlementIn } from "./post";

/**
 * Bank and Razorpay reconciliation (Owner). A bank statement (CSV from net banking) is matched
 * to what the books say went through that account: same amount, close dates, and the UTR /
 * reference where the bank shows one. A Razorpay settlement report posts each payout: what
 * arrived in the bank, the fees, and the payments it covers.
 */

const staff = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as StaffActor;
};
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 } as Record<string, number>;

/** Dates as banks write them: 05/11/26, 05/11/2026, 05-11-2026, 2026-11-05, 05 Nov 2026, 05-Nov-26. Day first (India). */
export function bankDate(raw: string): string | null {
  const s = raw.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s);
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = /^(\d{1,2})[\s-]([A-Za-z]{3})[a-z]*[\s-,]*(\d{2,4})/.exec(s);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  if (/^\d{10}$/.test(s)) return new Date(Number(s) * 1000 + 5.5 * 3_600_000).toISOString().slice(0, 10); // unix seconds (Razorpay)
  return null;
}
/** "1,23,456.70" / "₹ 500" / "(500.00)" → paise; blank → 0. */
export function bankAmount(raw: string): number {
  const s = raw.replace(/[₹,\s]/g, "").replace(/^\((.*)\)$/, "-$1").replace(/(Dr|Cr)$/i, "");
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

type Cols = { date: number; desc: number; ref: number; debit: number; credit: number; amount: number; drcr: number; balance: number };
function bankColumns(head: string[]): Cols | null {
  const h = head.map((x) => x.trim().toLowerCase());
  const find = (test: (x: string) => boolean) => h.findIndex(test);
  const date = find((x) => /^(txn |transaction |posting |tran )?date$|^date of transaction$/.test(x));
  const c: Cols = {
    date: date >= 0 ? date : find((x) => x.includes("date") && !x.includes("value")),
    desc: find((x) => /narration|description|particulars|remarks|details/.test(x)),
    ref: find((x) => /ref|chq|cheque|utr/.test(x)),
    debit: find((x) => /withdrawal|^debit|^dr\b|paid out/.test(x)),
    credit: find((x) => /deposit|^credit|^cr\b|paid in/.test(x)),
    amount: find((x) => /^amount/.test(x)),
    drcr: find((x) => /^(dr\/cr|cr\/dr|type|dr \/ cr)$/.test(x)),
    balance: find((x) => /balance/.test(x)),
  };
  if (c.date < 0 || (c.debit < 0 && c.credit < 0 && c.amount < 0)) return null;
  return c;
}

export type StatementRow = { date: string; description: string; ref: string | null; amountPaise: number; balancePaise: number | null };

/** Reads a bank statement CSV (header row found automatically below any preamble). */
export function parseBankCsv(text: string): { rows: StatementRow[]; skipped: number } {
  const all = parseCsv(text);
  const hi = all.findIndex((r) => bankColumns(r) !== null);
  if (hi < 0) throw new InvalidRequest("Couldn't find the date and amount columns. Download the statement as CSV (or Excel saved as CSV) from net banking.");
  const c = bankColumns(all[hi])!;
  const rows: StatementRow[] = [];
  let skipped = 0;
  for (const r of all.slice(hi + 1)) {
    const d = bankDate(r[c.date] ?? "");
    if (!d) { skipped++; continue; }
    let amount: number;
    if (c.debit >= 0 || c.credit >= 0) amount = (c.credit >= 0 ? bankAmount(r[c.credit] ?? "") : 0) - (c.debit >= 0 ? bankAmount(r[c.debit] ?? "") : 0);
    else {
      amount = bankAmount(r[c.amount] ?? "");
      const t = (c.drcr >= 0 ? r[c.drcr] : r[c.amount] ?? "").trim().toLowerCase();
      if (/^d|dr$/.test(t) && amount > 0) amount = -amount;
    }
    if (!amount || Number.isNaN(amount)) { skipped++; continue; }
    rows.push({ date: d, description: (r[c.desc] ?? "").trim().slice(0, 300), ref: c.ref >= 0 ? (r[c.ref] ?? "").trim().replace(/^0+$/, "") || null : null, amountPaise: amount, balancePaise: c.balance >= 0 ? bankAmount(r[c.balance] ?? "") || null : null });
  }
  if (!rows.length) throw new InvalidRequest("The file has no transactions in it");
  return { rows, skipped };
}

/** References worth matching on: the bank's own ref, and long digit/letter runs in the narration (UTRs). */
function tokens(...parts: (string | null | undefined)[]) {
  const out = new Set<string>();
  for (const p of parts) for (const t of (p ?? "").toUpperCase().match(/[A-Z0-9]{6,}/g) ?? []) if (/\d{4,}/.test(t)) out.add(t);
  return out;
}

async function bookSide(db: Db, accountId: string, from: string, to: string) {
  const lines = await db.journalLine.findMany({
    where: { accountId, journalEntry: { effectiveDate: { gte: day(from), lte: day(to) } }, reconciliationMatches: { none: {} } },
    select: { id: true, debitPaise: true, creditPaise: true, memo: true, journalEntry: { select: { id: true, number: true, memo: true, effectiveDate: true, sourceType: true, sourceId: true } } },
  });
  const entryIds = lines.map((l) => l.journalEntry.id);
  const receipts = await db.receipt.findMany({ where: { journalEntryId: { in: entryIds } }, select: { journalEntryId: true, payerReference: true, providerTxnId: true } });
  const transfers = await db.transfer.findMany({ where: { journalEntryId: { in: entryIds } }, select: { journalEntryId: true, reference: true } });
  const ref = new Map<string, string>();
  for (const r of receipts) ref.set(r.journalEntryId!, [r.payerReference, r.providerTxnId].filter(Boolean).join(" "));
  for (const t of transfers) ref.set(t.journalEntryId!, t.reference ?? "");
  return lines.map((l) => ({
    id: l.id, amountPaise: l.debitPaise - l.creditPaise, date: iso(l.journalEntry.effectiveDate), number: l.journalEntry.number, memo: l.journalEntry.memo,
    refs: tokens(l.memo, l.journalEntry.memo, ref.get(l.journalEntry.id)),
  }));
}

/** Scores a book line against a statement line (amount must be equal). */
function score(s: { date: string; refs: Set<string> }, b: { date: string; refs: Set<string> }) {
  const gap = Math.abs(nightsBetween(s.date < b.date ? s.date : b.date, s.date < b.date ? b.date : s.date));
  if (gap > 5) return 0;
  const refHit = [...s.refs].some((t) => [...b.refs].some((u) => u.includes(t) || t.includes(u)));
  return 40 + (refHit ? 40 : 0) + (gap === 0 ? 20 : gap <= 2 ? 10 : 0);
}

/** Matches every unmatched statement line of an import it can be sure of; the rest get suggestions on screen. */
async function autoMatch(db: Db, a: StaffActor, importId: string) {
  const imp = await db.bankStatementImport.findUniqueOrThrow({ where: { id: importId }, select: { accountId: true, periodFrom: true, periodTo: true, propertyId: true } });
  const lines = await db.bankStatementLine.findMany({ where: { importId, ignoredAt: null, reconciliationMatches: { none: {} } }, select: { id: true, txnDate: true, amountPaise: true, description: true, bankRef: true }, orderBy: { txnDate: "asc" } });
  const books = await bookSide(db, imp.accountId, addDays(iso(imp.periodFrom), -5), addDays(iso(imp.periodTo), 5));
  const used = new Set<string>();
  let matched = 0;
  for (const l of lines) {
    const s = { date: iso(l.txnDate), refs: tokens(l.description, l.bankRef) };
    const cands = books.filter((b) => !used.has(b.id) && b.amountPaise === l.amountPaise).map((b) => ({ b, sc: score(s, b) })).filter((x) => x.sc > 0).sort((x, y) => y.sc - x.sc);
    if (!cands.length) continue;
    const best = cands[0];
    const sure = best.sc >= 80 || (best.sc >= 60 && (cands.length === 1 || cands[1].sc < best.sc));
    if (!sure) continue;
    used.add(best.b.id);
    await db.reconciliationMatch.create({ data: { organizationId: a.organizationId, propertyId: imp.propertyId, statementLineId: l.id, journalLineId: best.b.id, amountPaise: l.amountPaise, confidence: best.sc, confirmedByMembershipId: a.membershipId }, select: { id: true } });
    matched++;
  }
  return matched;
}

export const bankAccounts = defineOp({ perm: "books.manage" }, async ({ db }) => {
  const pid = await currentPropertyId(db);
  const p = await db.property.findUniqueOrThrow({ where: { id: pid }, select: { legalEntityId: true } });
  return db.ledgerAccount.findMany({ where: { legalEntityId: p.legalEntityId, isActive: true, subtype: { in: ["BANK"] } }, select: { id: true, name: true, bankLast4: true }, orderBy: { code: "asc" } });
});

/** Upload a bank statement CSV: lines already imported (overlapping downloads) are skipped; clear matches are made at once. */
export const importBankStatement = defineOp({ perm: "books.manage" }, async ({ db, actor }, accountId: string, csv: string, fileName?: string) => {
  const a = staff(actor);
  if (csv.length > 5_000_000) throw new InvalidRequest("The file is too big (5 MB at most)");
  const acct = await db.ledgerAccount.findUnique({ where: { id: accountId }, select: { id: true, subtype: true, name: true } });
  if (!acct || acct.subtype !== "BANK") throw new InvalidRequest("Choose the bank account this statement is for");
  const sha = createHash("sha256").update(csv).digest("hex");
  if (await db.bankStatementImport.findFirst({ where: { accountId, fileSha256: sha }, select: { id: true } })) throw new InvalidRequest("This file was already uploaded");
  const { rows, skipped } = parseBankCsv(csv);
  const seen = new Map<string, number>();
  const hashed = rows.map((r) => {
    const base = `${r.date}|${r.amountPaise}|${r.description}|${r.ref ?? ""}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...r, hash: createHash("sha256").update(`${base}|${n}`).digest("hex").slice(0, 40) };
  });
  const already = new Set((await db.bankStatementLine.findMany({ where: { import: { accountId }, lineHash: { in: hashed.map((h) => h.hash) } }, select: { lineHash: true } })).map((x) => x.lineHash));
  const fresh = hashed.filter((h) => !already.has(h.hash));
  const dates = rows.map((r) => r.date).sort();
  const pid = await currentPropertyId(db);
  const last = [...rows].reverse().find((r) => r.balancePaise !== null);
  const imp = await db.bankStatementImport.create({
    data: { organizationId: a.organizationId, propertyId: pid, accountId, fileSha256: sha, periodFrom: day(dates[0]), periodTo: day(dates[dates.length - 1]), closingBalancePaise: last?.balancePaise ?? 0, importedByMembershipId: a.membershipId, kind: "bank", fileName: (fileName ?? "statement.csv").slice(0, 120) },
    select: { id: true },
  });
  if (fresh.length) await db.bankStatementLine.createMany({ data: fresh.map((r) => ({ organizationId: a.organizationId, propertyId: pid, importId: imp.id, txnDate: day(r.date), description: r.description, amountPaise: r.amountPaise, bankRef: r.ref, lineHash: r.hash })) });
  const matched = await autoMatch(db, a, imp.id);
  await audit(db, actor, { action: "books.statement_imported", entityType: "BankStatementImport", entityId: imp.id, propertyId: pid, after: { account: acct.name, lines: fresh.length, duplicates: rows.length - fresh.length, matched } });
  return { importId: imp.id, lines: fresh.length, duplicates: rows.length - fresh.length, skipped, matched };
});

/** The account's reconciliation for a month: statement lines (matched, suggested, open) and book lines the bank hasn't shown. */
export const reconciliation = defineOp({ perm: "books.manage" }, async ({ db }, accountId: string, month?: string) => {
  const pid = await currentPropertyId(db);
  const p = await db.property.findUniqueOrThrow({ where: { id: pid }, select: { timezone: true } });
  const m = month && /^\d{4}-\d{2}$/.test(month) ? month : todayLocal(p.timezone).slice(0, 7);
  const from = `${m}-01`;
  const to = addDays(`${new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 1)).toISOString().slice(0, 7)}-01`, -1);
  const acct = await db.ledgerAccount.findUnique({ where: { id: accountId }, select: { id: true, name: true, subtype: true } });
  if (!acct) throw new NotFound("Account not found");
  const lines = await db.bankStatementLine.findMany({
    where: { import: { accountId }, txnDate: { gte: day(from), lte: day(to) } },
    select: { id: true, txnDate: true, description: true, amountPaise: true, bankRef: true, ignoredAt: true, reconciliationMatches: { select: { id: true, confidence: true, journalLine: { select: { journalEntry: { select: { number: true, memo: true } } } } } } },
    orderBy: [{ txnDate: "asc" }, { createdAt: "asc" }],
  });
  const books = await bookSide(db, accountId, addDays(from, -5), addDays(to, 5));
  const rows = lines.map((l) => {
    const s = { date: iso(l.txnDate), refs: tokens(l.description, l.bankRef) };
    const suggestions = l.reconciliationMatches.length || l.ignoredAt ? [] : books.filter((b) => b.amountPaise === l.amountPaise).map((b) => ({ id: b.id, number: b.number, memo: b.memo, date: b.date, score: score(s, b) })).filter((x) => x.score > 0).sort((x, y) => y.score - x.score).slice(0, 3);
    return { id: l.id, date: s.date, description: l.description, ref: l.bankRef, amountPaise: l.amountPaise, ignored: !!l.ignoredAt, matches: l.reconciliationMatches, suggestions };
  });
  const inBooksOnly = books.filter((b) => b.date >= from && b.date <= to);
  const balance = await db.journalLine.aggregate({ where: { accountId, journalEntry: { effectiveDate: { lte: day(to) } } }, _sum: { debitPaise: true, creditPaise: true } });
  const imp = await db.bankStatementImport.findFirst({ where: { accountId, periodTo: { gte: day(from), lte: day(to) } }, orderBy: [{ periodTo: "desc" }, { createdAt: "desc" }], select: { closingBalancePaise: true, periodTo: true } });
  const accounts = await db.ledgerAccount.findMany({ where: { subtype: "BANK", isActive: true }, select: { id: true, name: true }, orderBy: { code: "asc" } });
  return {
    account: acct, accounts, month: m, from, to, rows, inBooksOnly,
    booksBalancePaise: (balance._sum.debitPaise ?? 0) - (balance._sum.creditPaise ?? 0), bankBalance: imp ? { paise: imp.closingBalancePaise, on: iso(imp.periodTo) } : null,
    counts: { matched: rows.filter((r) => r.matches.length).length, open: rows.filter((r) => !r.matches.length && !r.ignored).length, ignored: rows.filter((r) => r.ignored).length },
  };
});

/** Match a statement line to one or more book lines whose amounts add up to it. */
export const matchStatementLine = defineOp({ perm: "books.manage" }, async ({ db, actor }, statementLineId: string, journalLineIds: string[]) => {
  const a = staff(actor);
  const l = await db.bankStatementLine.findUnique({ where: { id: statementLineId }, select: { id: true, amountPaise: true, propertyId: true, import: { select: { accountId: true } }, reconciliationMatches: { select: { id: true } } } });
  if (!l) throw new NotFound("Statement line not found");
  if (l.reconciliationMatches.length) throw new InvalidRequest("Already matched");
  const jl = await db.journalLine.findMany({ where: { id: { in: journalLineIds }, accountId: l.import.accountId, reconciliationMatches: { none: {} } }, select: { id: true, debitPaise: true, creditPaise: true } });
  if (jl.length !== journalLineIds.length || !jl.length) throw new InvalidRequest("Choose entries on this account that aren't matched yet");
  const sum = jl.reduce((s, x) => s + x.debitPaise - x.creditPaise, 0);
  if (sum !== l.amountPaise) throw new InvalidRequest(`Those entries add up to ₹${(sum / 100).toLocaleString("en-IN")}, the bank shows ₹${(l.amountPaise / 100).toLocaleString("en-IN")}`);
  for (const x of jl) await db.reconciliationMatch.create({ data: { organizationId: a.organizationId, propertyId: l.propertyId, statementLineId: l.id, journalLineId: x.id, amountPaise: x.debitPaise - x.creditPaise, confidence: null, confirmedByMembershipId: a.membershipId }, select: { id: true } });
  await audit(db, actor, { action: "books.matched", entityType: "BankStatementLine", entityId: l.id, propertyId: l.propertyId ?? undefined, after: { journalLineIds } });
});

export const unmatchStatementLine = defineOp({ perm: "books.manage" }, async ({ db, actor }, statementLineId: string) => {
  const n = await db.reconciliationMatch.deleteMany({ where: { statementLineId } });
  await db.bankStatementLine.updateMany({ where: { id: statementLineId }, data: { ignoredAt: null } });
  await audit(db, actor, { action: "books.unmatched", entityType: "BankStatementLine", entityId: statementLineId, after: { removed: n.count } });
});

/** A line that isn't for these books (e.g. moving money between your own accounts, already in as one transfer). */
export const ignoreStatementLine = defineOp({ perm: "books.manage" }, async ({ db, actor }, statementLineId: string, reason: string) => {
  if (reason.trim().length < 3) throw new InvalidRequest("Say why this line isn't in the books");
  await db.bankStatementLine.update({ where: { id: statementLineId }, data: { ignoredAt: new Date() }, select: { id: true } });
  await audit(db, actor, { action: "books.statement_line_ignored", entityType: "BankStatementLine", entityId: statementLineId, reason: reason.trim() });
});

// ── Razorpay ────────────────────────────────────────────────────────────────

/**
 * Reads Razorpay's settlement report (Reports → Settlement recon, CSV): one row per payment /
 * refund / adjustment, with fee, tax, settlement id and UTR. Rupee amounts.
 */
export function parseRazorpayCsv(text: string) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new InvalidRequest("The file has no rows");
  const h = rows[0].map((x) => x.trim().toLowerCase());
  const col = (...names: string[]) => h.findIndex((x) => names.includes(x));
  const c = { id: col("entity_id", "id", "payment_id"), type: col("type", "entity_type"), amount: col("amount"), credit: col("credit"), debit: col("debit"), fee: col("fee", "fees"), tax: col("tax"), sid: col("settlement_id"), at: col("settled_at", "settlement_date", "settled_on"), utr: col("settlement_utr", "utr") };
  if (c.sid < 0 || c.amount < 0) throw new InvalidRequest("This doesn't look like Razorpay's settlement report: it needs settlement_id and amount columns (Reports → Settlement recon → CSV).");
  const rupee = (s: string | undefined) => Math.round(Number((s ?? "").replace(/,/g, "") || 0) * 100);
  const groups = new Map<string, { utr: string | null; at: string | null; rows: { id: string; type: string; amount: number; credit: number; debit: number; fee: number; tax: number }[] }>();
  for (const r of rows.slice(1)) {
    const sid = (r[c.sid] ?? "").trim();
    if (!sid) continue;
    const g = groups.get(sid) ?? { utr: null, at: null, rows: [] };
    g.utr ||= c.utr >= 0 ? (r[c.utr] ?? "").trim() || null : null;
    g.at ||= c.at >= 0 ? bankDate((r[c.at] ?? "").trim()) : null;
    g.rows.push({ id: (r[c.id] ?? "").trim(), type: (c.type >= 0 ? r[c.type] : "payment")?.trim().toLowerCase() ?? "payment", amount: rupee(r[c.amount]), credit: c.credit >= 0 ? rupee(r[c.credit]) : 0, debit: c.debit >= 0 ? rupee(r[c.debit]) : 0, fee: c.fee >= 0 ? rupee(r[c.fee]) : 0, tax: c.tax >= 0 ? rupee(r[c.tax]) : 0 });
    groups.set(sid, g);
  }
  return [...groups.entries()].map(([sid, g]) => {
    const payments = g.rows.filter((r) => r.type === "payment");
    const refunds = g.rows.filter((r) => r.type === "refund");
    const gross = payments.reduce((s, r) => s + r.amount, 0);
    const refundsPaise = refunds.reduce((s, r) => s + r.amount, 0);
    const fees = g.rows.reduce((s, r) => s + r.fee, 0); // Razorpay's fee includes the GST on it
    const tax = g.rows.reduce((s, r) => s + r.tax, 0);
    const hasCreditCols = g.rows.some((r) => r.credit || r.debit);
    const net = hasCreditCols ? g.rows.reduce((s, r) => s + r.credit - r.debit, 0) : gross - refundsPaise - fees;
    return { sid, utr: g.utr, settledOn: g.at, gross, refundsPaise, fees: fees + (gross - refundsPaise - fees - net), tax, net, payments };
  });
}

export const importRazorpaySettlements = defineOp({ perm: "books.manage" }, async ({ db, actor }, bankAccountId: string, csv: string) => {
  const a = staff(actor);
  const bank = await db.ledgerAccount.findUnique({ where: { id: bankAccountId }, select: { id: true, subtype: true, legalEntityId: true } });
  if (!bank || bank.subtype !== "BANK") throw new InvalidRequest("Choose the bank account Razorpay pays into");
  const groups = parseRazorpayCsv(csv);
  const provider = await db.paymentProviderAccount.findFirst({ where: { provider: "RAZORPAY", legalEntityId: bank.legalEntityId }, select: { id: true } });
  let created = 0;
  let already = 0;
  const unknown: string[] = [];
  const pid = await currentPropertyId(db);
  for (const g of groups) {
    if (!g.settledOn) continue; // not settled yet
    const fees: SettlementIn["fees"] = [];
    for (const p of g.payments) {
      const r = p.id ? await db.receipt.findFirst({ where: { providerTxnId: p.id }, select: { receiptAllocations: { select: { bookingId: true }, take: 1 } } }) : null;
      if (!r) unknown.push(p.id || "(no id)");
      fees.push({ bookingId: r?.receiptAllocations[0]?.bookingId ?? null, feePaise: p.fee });
    }
    const res = await postSettlement(db, {
      legalEntityId: bank.legalEntityId, bankAccountId: bank.id, providerAccountId: provider?.id ?? null, actorMembershipId: a.membershipId,
      s: { externalRef: g.sid, utr: g.utr, settledOn: g.settledOn, netPaise: g.net, grossPaise: g.gross, refundsPaise: g.refundsPaise, feesPaise: g.fees, feeTaxPaise: g.tax, fees },
    });
    if (res.created) created++; else already++;
  }
  await audit(db, actor, { action: "books.razorpay_imported", entityType: "Settlement", entityId: bank.id, propertyId: pid, after: { created, already, unknown: unknown.length } });
  return { created, already, unknownPayments: unknown.slice(0, 20), unknownCount: unknown.length };
});
