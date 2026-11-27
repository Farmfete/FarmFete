import { randomUUID } from "node:crypto";
import type { Db } from "@/lib/db/scoped";
import { DEFAULT_OTA_COMMISSION_BP, incomeKeyFor } from "@/lib/books/chart";
import { localDate, todayLocal } from "@/lib/format/dates";
import { postJournal, signed, type JournalLineIn } from "@/server/payments/ledger";
import { accountsFor } from "./accounts-db";
import { asSystem } from "./system";

/**
 * The posting rules (library: callers own the transaction and the access check; the books are
 * written as the system, inside the caller's transaction). ADR-0011.
 *
 *   payment before / during the stay   Dr cash · bank · Razorpay        Cr Guest advances
 *   check-out (or cancellation)        Dr Guest advances                 Cr income heads (from the bill) + GST payable
 *   OTA booking at check-out           Dr OTA receivable + commission    Cr Guest advances
 *   deposit                            Dr cash · bank                    Cr Security deposits held (never income)
 *   Razorpay payout                    Dr bank (net) + gateway fees      Cr Razorpay settlement (gross)
 *
 * Recognition is computed from the bill, not accumulated: each run posts only the difference
 * between what the bill says and what is already in the books, so it is safe to run again and
 * a late damage charge or a refund after cancellation corrects itself.
 */

export const RECOGNISED_STATUSES = ["CHECKED_OUT", "CLOSED", "CANCELLED", "NO_SHOW"] as const;

/** Splits paise across n parts, the remainder going to the first parts. */
export function splitEven(amount: number, n: number): number[] {
  if (n <= 1) return [amount];
  const sign = amount < 0 ? -1 : 1;
  const abs = Math.abs(amount);
  const base = Math.floor(abs / n);
  return Array.from({ length: n }, (_, i) => sign * (base + (i < abs - base * n ? 1 : 0)));
}

type Key = string; // accountId|unitId|category
const keyOf = (accountId: string, unitId: string | null, category: string | null): Key => `${accountId}|${unitId ?? ""}|${category ?? ""}`;
const parseKey = (k: Key) => {
  const [accountId, unitId, category] = k.split("|");
  return { accountId, unitId: unitId || null, category: category || null };
};

async function existingNet(db: Db, bookingId: string, sourceType: "REVENUE_RECOGNITION" | "CHANNEL_CLAIM", sign: "credit" | "debit", exclude: string[]) {
  const rows = await db.journalLine.findMany({
    where: { bookingId, journalEntry: { sourceType }, accountId: { notIn: exclude } },
    select: { accountId: true, unitId: true, category: true, debitPaise: true, creditPaise: true },
  });
  const m = new Map<Key, number>();
  for (const r of rows) {
    const k = keyOf(r.accountId, r.unitId, r.category);
    m.set(k, (m.get(k) ?? 0) + (sign === "credit" ? r.creditPaise - r.debitPaise : r.debitPaise - r.creditPaise));
  }
  return m;
}

/** What the bill says should be recognised for this booking, by income head, home and GST rate. */
async function recognitionTarget(db: Db, b: { id: string; kind: "STAY" | "DAY_EVENT"; status: string; units: string[] }, A: Record<string, string>) {
  const t = new Map<Key, number>();
  if (!(RECOGNISED_STATUSES as readonly string[]).includes(b.status)) return t;
  const cancelled = b.status === "CANCELLED" || b.status === "NO_SHOW";
  const lines = await db.folioLine.findMany({
    where: { folio: { bookingId: b.id }, voidedAt: null, ...(cancelled ? { kind: "CANCELLATION_FEE" as const } : {}) },
    select: { kind: true, amountPaise: true, taxPaise: true, taxRateBp: true },
  });
  if (cancelled) {
    // Money on its way back to the guest isn't retained: hold it out until the refund is done.
    const pending = (await db.refund.aggregate({ where: { bookingId: b.id, status: { in: ["APPROVAL_REQUIRED", "APPROVED", "SUBMITTED", "PROCESSING"] }, receipt: { purpose: { not: "SECURITY_DEPOSIT" } } }, _sum: { amountPaise: true } }))._sum.amountPaise ?? 0;
    let left = pending;
    for (const l of lines) {
      const cut = Math.min(left, l.amountPaise);
      l.amountPaise -= cut;
      left -= cut;
    }
  }
  const units = b.units.length ? b.units : [null];
  for (const l of lines) {
    const acct = A[incomeKeyFor(l.kind, b.kind)];
    splitEven(l.amountPaise, units.length).forEach((x, i) => {
      const k = keyOf(acct, units[i], l.kind);
      t.set(k, (t.get(k) ?? 0) + x);
    });
    if (l.taxPaise) {
      const k = keyOf(A.gst_payable, null, `gst:${l.taxRateBp}`);
      t.set(k, (t.get(k) ?? 0) + l.taxPaise);
    }
  }
  return t;
}

function diff(target: Map<Key, number>, existing: Map<Key, number>) {
  const out: { key: Key; amount: number }[] = [];
  for (const k of new Set([...target.keys(), ...existing.keys()])) {
    const d = (target.get(k) ?? 0) - (existing.get(k) ?? 0);
    if (d) out.push({ key: k, amount: d });
  }
  return out;
}

/**
 * Brings the books in line with the booking's bill: recognises revenue and GST at check-out,
 * cancellation or no-show (and corrects it if the bill changes later); for OTA bookings, moves
 * what the OTA still has to pay into OTA receivables, net of its commission. Idempotent.
 */
export async function recogniseBooking(db: Db, bookingId: string, opts: { now?: Date; actorMembershipId?: string | null } = {}) {
  return asSystem(db, async (db) => {
    const now = opts.now ?? new Date();
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`books:${bookingId}`}))`;
    const b = await db.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: {
        id: true, code: true, kind: true, status: true, channel: true, channelCommissionPaise: true, organizationId: true, propertyId: true, contactId: true,
        checkOutDate: true, cancelledAt: true, noShowAt: true, importedHistory: true,
        property: { select: { timezone: true, legalEntityId: true, legalEntity: { select: { otaCommissionBp: true } } } },
        bookingUnits: { select: { unitId: true } },
      },
    });
    // a stay that ended before go-live is history: its revenue is in the old books / opening balances
    if (b.importedHistory) return [];
    const A = await accountsFor(db, b.property.legalEntityId);
    const units = [...new Set(b.bookingUnits.map((u) => u.unitId))];
    const today = todayLocal(b.property.timezone, now);
    const posted: string[] = [];

    // 1. revenue + GST from the bill
    const target = await recognitionTarget(db, { id: b.id, kind: b.kind, status: b.status, units }, A);
    const existing = await existingNet(db, b.id, "REVENUE_RECOGNITION", "credit", [A.guest_advances]);
    const deltas = diff(target, existing);
    if (deltas.length) {
      const first = existing.size === 0;
      const eventDate = b.status === "CANCELLED" && b.cancelledAt ? localDate(b.cancelledAt, b.property.timezone)
        : b.status === "NO_SHOW" && b.noShowAt ? localDate(b.noShowAt, b.property.timezone)
        : b.checkOutDate.toISOString().slice(0, 10);
      const date = first && eventDate < today ? eventDate : today;
      const total = deltas.reduce((s, d) => s + d.amount, 0);
      const lines: JournalLineIn[] = [
        signed(A.guest_advances, total, { bookingId: b.id, contactId: b.contactId }),
        ...deltas.map((d) => { const k = parseKey(d.key); return signed(k.accountId, -d.amount, { bookingId: b.id, unitId: k.unitId, category: k.category }); }),
      ];
      const what = b.status === "CANCELLED" ? "cancellation" : b.status === "NO_SHOW" ? "no-show" : "check-out";
      posted.push(await postJournal(db, {
        organizationId: b.organizationId, propertyId: b.propertyId, legalEntityId: b.property.legalEntityId, date, sourceType: "REVENUE_RECOGNITION", sourceId: randomUUID(),
        memo: first ? `Revenue for ${b.code} (${what})` : `Revenue for ${b.code}: bill changed after ${what}`, actorMembershipId: opts.actorMembershipId ?? null, lines,
      }));
    }

    // 2. OTA bookings: the OTA pays what the guest didn't pay us directly, less its commission
    if (b.channel !== "DIRECT" && (b.status === "CHECKED_OUT" || b.status === "CLOSED")) {
      const { bookingLedger } = await import("@/server/payments/settle");
      const l = await bookingLedger(db, b.id);
      const claim = Math.max(0, l.stay.duePaise - l.stay.netPaidPaise);
      const rates = (b.property.legalEntity.otaCommissionBp ?? {}) as Record<string, number>;
      const bp = rates[b.channel] ?? DEFAULT_OTA_COMMISSION_BP[b.channel] ?? 0;
      const commission = b.channelCommissionPaise ?? Math.round((l.stay.taxablePaise * bp) / 10_000);
      const t = new Map<Key, number>();
      if (claim) t.set(keyOf(A.guest_advances, null, "claim"), claim);
      splitEven(commission, Math.max(1, units.length)).forEach((x, i) => { if (x) t.set(keyOf(A.ota_commission, units[i] ?? null, "commission"), x); });
      // existing, as positive "claim" credits on advances and positive commission debits
      const rows = await db.journalLine.findMany({ where: { bookingId: b.id, journalEntry: { sourceType: "CHANNEL_CLAIM" }, accountId: { in: [A.guest_advances, A.ota_commission] } }, select: { accountId: true, unitId: true, category: true, debitPaise: true, creditPaise: true } });
      const ex = new Map<Key, number>();
      for (const r of rows) {
        const k = keyOf(r.accountId, r.unitId, r.category);
        ex.set(k, (ex.get(k) ?? 0) + (r.accountId === A.guest_advances ? r.creditPaise - r.debitPaise : r.debitPaise - r.creditPaise));
      }
      const d = diff(t, ex);
      if (d.length) {
        const dClaim = d.filter((x) => parseKey(x.key).accountId === A.guest_advances).reduce((s, x) => s + x.amount, 0);
        const dComm = d.filter((x) => parseKey(x.key).accountId === A.ota_commission);
        const commTotal = dComm.reduce((s, x) => s + x.amount, 0);
        posted.push(await postJournal(db, {
          organizationId: b.organizationId, propertyId: b.propertyId, legalEntityId: b.property.legalEntityId, date: today, sourceType: "CHANNEL_CLAIM", sourceId: randomUUID(),
          memo: `${b.channel.replace("_", ".")} owes for ${b.code}, less commission`, actorMembershipId: opts.actorMembershipId ?? null,
          lines: [
            signed(A.guest_advances, -dClaim, { bookingId: b.id, category: "claim" }),
            ...dComm.map((x) => { const k = parseKey(x.key); return signed(A.ota_commission, x.amount, { bookingId: b.id, unitId: k.unitId, category: "commission" }); }),
            signed(A.ota_receivable, dClaim - commTotal, { bookingId: b.id, memo: b.channel }),
          ],
        }));
      }
    }
    return posted;
  });
}

/** Runs recognition for every booking that may be out of step (job safety net). */
export async function recogniseRecent(db: Db, sinceDays = 3, now = new Date()) {
  const since = new Date(now.getTime() - sinceDays * 86_400_000);
  const ids = await db.booking.findMany({
    where: {
      status: { in: [...RECOGNISED_STATUSES] },
      OR: [{ updatedAt: { gte: since } }, { folios: { some: { folioLines: { some: { OR: [{ createdAt: { gte: since } }, { updatedAt: { gte: since } }] } } } } }],
    },
    select: { id: true }, take: 500,
  });
  let n = 0;
  for (const { id } of ids) n += (await recogniseBooking(db, id, { now })).length;
  return n;
}

// ── expenses, transfers, reversals ───────────────────────────────────────────

/**
 * Books an approved expense: Dr its category (with the home it was for), Cr where the money came
 * from: cash or bank paid now; the staff member's payable if they paid personally; suppliers
 * payable if bought on credit. Idempotent.
 */
export async function postExpense(db: Db, expenseId: string, actorMembershipId: string | null) {
  return asSystem(db, async (db) => {
    const e = await db.expense.findUniqueOrThrow({
      where: { id: expenseId },
      select: {
        id: true, organizationId: true, propertyId: true, legalEntityId: true, description: true, totalPaise: true, incurredAt: true, fundingSource: true, fundingAccountId: true,
        categoryAccountId: true, unitId: true, vendorId: true, spentByMembershipId: true, journalEntryId: true, vendor: { select: { name: true } },
      },
    });
    if (e.journalEntryId) return e.journalEntryId;
    const A = await accountsFor(db, e.legalEntityId);
    const p = e.propertyId ? await db.property.findUnique({ where: { id: e.propertyId }, select: { timezone: true } }) : null;
    const credit: JournalLineIn =
      e.fundingSource === "CASH_CUSTODY" || e.fundingSource === "BANK" ? { accountId: e.fundingAccountId ?? A.bank_hdfc, credit: e.totalPaise, membershipId: e.spentByMembershipId }
      : e.fundingSource === "STAFF_PERSONAL" ? { accountId: A.staff_payable, credit: e.totalPaise, membershipId: e.spentByMembershipId }
      : { accountId: A.payables, credit: e.totalPaise, vendorId: e.vendorId };
    const propertyId = e.propertyId ?? (await db.property.findFirstOrThrow({ where: { legalEntityId: e.legalEntityId }, select: { id: true } })).id;
    const je = await postJournal(db, {
      organizationId: e.organizationId, propertyId, legalEntityId: e.legalEntityId, date: localDate(e.incurredAt, p?.timezone), sourceType: "EXPENSE", sourceId: e.id, actorMembershipId,
      memo: `${e.description}${e.vendor ? ` (${e.vendor.name})` : ""}`,
      lines: [{ accountId: e.categoryAccountId, debit: e.totalPaise, unitId: e.unitId, vendorId: e.vendorId }, credit],
    });
    const paid = e.fundingSource === "CASH_CUSTODY" || e.fundingSource === "BANK";
    await db.expense.update({ where: { id: e.id }, data: { journalEntryId: je, status: paid ? "PAID" : "APPROVED" }, select: { id: true } });
    return je;
  });
}

/** Money moved between accounts (deposit cash in the bank, pay a staff member back, OTA payout). */
export async function postTransfer(db: Db, transferId: string, actorMembershipId: string) {
  return asSystem(db, async (db) => {
    const t = await db.transfer.findUniqueOrThrow({
      where: { id: transferId },
      select: { id: true, organizationId: true, propertyId: true, legalEntityId: true, fromAccountId: true, toAccountId: true, amountPaise: true, transferDate: true, reference: true, journalEntryId: true, fromAccount: { select: { name: true } }, toAccount: { select: { name: true } } },
    });
    if (t.journalEntryId) return t.journalEntryId;
    const propertyId = t.propertyId ?? (await db.property.findFirstOrThrow({ where: { legalEntityId: t.legalEntityId }, select: { id: true } })).id;
    const je = await postJournal(db, {
      organizationId: t.organizationId, propertyId, legalEntityId: t.legalEntityId, date: t.transferDate.toISOString().slice(0, 10), sourceType: "TRANSFER", sourceId: t.id, actorMembershipId,
      memo: `${t.fromAccount.name} → ${t.toAccount.name}${t.reference ? ` (${t.reference})` : ""}`,
      lines: [{ accountId: t.toAccountId, debit: t.amountPaise, memo: t.reference ?? undefined }, { accountId: t.fromAccountId, credit: t.amountPaise, memo: t.reference ?? undefined }],
    });
    await db.transfer.update({ where: { id: t.id }, data: { journalEntryId: je }, select: { id: true } });
    return je;
  });
}

/**
 * Cash handed from one person's cash box to another's (caretaker → manager), once the receiver
 * confirms they got it: Dr the receiver's cash, Cr the giver's. Idempotent.
 */
export async function postHandover(db: Db, handoverId: string, actorMembershipId: string) {
  return asSystem(db, async (db) => {
    const h = await db.cashHandover.findUniqueOrThrow({
      where: { id: handoverId },
      select: { id: true, organizationId: true, propertyId: true, fromAccountId: true, toAccountId: true, countedPaise: true, acknowledgedAt: true, journalEntryId: true, fromAccount: { select: { name: true, legalEntityId: true } }, toAccount: { select: { name: true } } },
    });
    if (h.journalEntryId) return h.journalEntryId;
    const propertyId = h.propertyId ?? (await db.property.findFirstOrThrow({ where: { legalEntityId: h.fromAccount.legalEntityId }, select: { id: true } })).id;
    const p = await db.property.findUnique({ where: { id: propertyId }, select: { timezone: true } });
    const je = await postJournal(db, {
      organizationId: h.organizationId, propertyId, legalEntityId: h.fromAccount.legalEntityId, date: localDate(h.acknowledgedAt ?? new Date(), p?.timezone), sourceType: "CASH_HANDOVER", sourceId: h.id, actorMembershipId,
      memo: `Cash handed over: ${h.fromAccount.name} → ${h.toAccount.name}`,
      lines: [{ accountId: h.toAccountId, debit: h.countedPaise }, { accountId: h.fromAccountId, credit: h.countedPaise }],
    });
    await db.cashHandover.update({ where: { id: h.id }, data: { journalEntryId: je }, select: { id: true } });
    return je;
  });
}

/** Sources that are corrected by reversing their entry. Money from guests is corrected in payments (refunds), bills by voiding lines. */
export const REVERSIBLE = ["EXPENSE", "TRANSFER", "MANUAL", "OPENING_BALANCE", "DEPRECIATION", "CASH_VARIANCE", "SETTLEMENT"] as const;

/** The only correction: a mirror entry dated on an open day, linked to the original. */
export async function reverseJournal(db: Db, journalEntryId: string, args: { reason: string; actorMembershipId: string; date: string }) {
  return asSystem(db, async (db) => {
    const je = await db.journalEntry.findUniqueOrThrow({
      where: { id: journalEntryId },
      select: { id: true, organizationId: true, propertyId: true, legalEntityId: true, number: true, memo: true, sourceType: true, sourceId: true, reversesId: true },
    });
    if (!(REVERSIBLE as readonly string[]).includes(je.sourceType)) throw new Error(`${je.sourceType.toLowerCase()} entries are corrected where they came from, not reversed`);
    if (await db.journalEntry.findFirst({ where: { reversesId: je.id }, select: { id: true } })) throw new Error("This entry is already reversed");
    const lines = await db.journalLine.findMany({ where: { journalEntryId: je.id }, select: { accountId: true, debitPaise: true, creditPaise: true, bookingId: true, contactId: true, vendorId: true, membershipId: true, unitId: true, category: true } });
    const id = await postJournal(db, {
      organizationId: je.organizationId, propertyId: je.propertyId!, legalEntityId: je.legalEntityId, date: args.date, sourceType: "REVERSAL", sourceId: je.id, actorMembershipId: args.actorMembershipId,
      memo: `Reversal of ${je.number}: ${args.reason}`, reversesId: je.id,
      lines: lines.map((l) => ({ accountId: l.accountId, debit: l.creditPaise, credit: l.debitPaise, bookingId: l.bookingId, contactId: l.contactId, vendorId: l.vendorId, membershipId: l.membershipId, unitId: l.unitId, category: l.category })),
    });
    if (je.sourceType === "EXPENSE" && je.sourceId) await db.expense.updateMany({ where: { id: je.sourceId }, data: { status: "VOID" } });
    return id;
  });
}

// ── cash closing, manual entries, Razorpay settlements ──────────────────────

/** Balance of an account (debit-positive) through a date. */
export async function balanceThrough(db: Db, accountId: string, date: string) {
  const s = await db.journalLine.aggregate({ where: { accountId, journalEntry: { effectiveDate: { lte: new Date(`${date}T00:00:00Z`) } } }, _sum: { debitPaise: true, creditPaise: true } });
  return (s._sum.debitPaise ?? 0) - (s._sum.creditPaise ?? 0);
}

/**
 * Closes a cash account for a day: the difference between counted and the books is posted
 * (short: Misc. expense; over: Other income) dated that day. Returns the entry, if any.
 */
export async function postCashVariance(db: Db, args: { accountId: string; date: string; countedPaise: number; actorMembershipId: string; note?: string | null }) {
  return asSystem(db, async (db) => {
    const acct = await db.ledgerAccount.findUniqueOrThrow({ where: { id: args.accountId }, select: { id: true, name: true, organizationId: true, legalEntityId: true, propertyId: true } });
    const expected = await balanceThrough(db, acct.id, args.date);
    const variance = args.countedPaise - expected;
    if (!variance) return { expected, variance, journalEntryId: null as string | null };
    const A = await accountsFor(db, acct.legalEntityId);
    const propertyId = acct.propertyId ?? (await db.property.findFirstOrThrow({ where: { legalEntityId: acct.legalEntityId }, select: { id: true } })).id;
    const journalEntryId = await postJournal(db, {
      organizationId: acct.organizationId, propertyId, legalEntityId: acct.legalEntityId, date: args.date, sourceType: "CASH_VARIANCE", sourceId: randomUUID(), actorMembershipId: args.actorMembershipId,
      memo: `Cash closing ${args.date}: ${acct.name} ${variance > 0 ? "over" : "short"}${args.note ? ` (${args.note})` : ""}`,
      lines: variance > 0
        ? [{ accountId: acct.id, debit: variance }, { accountId: A.rev_other, credit: variance, category: "cash_over" }]
        : [{ accountId: A.misc, debit: -variance, category: "cash_short" }, { accountId: acct.id, credit: -variance }],
    });
    return { expected, variance, journalEntryId };
  });
}

/** Locks the books through a date (nothing can be posted on or before it). */
export async function lockBooksThrough(db: Db, legalEntityId: string, date: string | null) {
  return asSystem(db, async (db) => {
    await db.legalEntity.update({ where: { id: legalEntityId }, data: { booksLockedThrough: date ? new Date(`${date}T00:00:00Z`) : null }, select: { id: true } });
  });
}

/** Owner's own entry (opening balances, depreciation, a correction): balanced lines on chart accounts. */
export async function postManual(db: Db, args: {
  legalEntityId: string; date: string; memo: string; kind: "MANUAL" | "OPENING_BALANCE" | "DEPRECIATION"; actorMembershipId: string;
  lines: { accountId: string; debit: number; credit: number; unitId?: string | null }[];
}) {
  return asSystem(db, async (db) => {
    const le = await db.legalEntity.findUniqueOrThrow({ where: { id: args.legalEntityId }, select: { organizationId: true } });
    const propertyId = (await db.property.findFirstOrThrow({ where: { legalEntityId: args.legalEntityId }, select: { id: true } })).id;
    return postJournal(db, {
      organizationId: le.organizationId, propertyId, legalEntityId: args.legalEntityId, date: args.date, sourceType: args.kind, sourceId: randomUUID(), actorMembershipId: args.actorMembershipId,
      memo: args.memo, lines: args.lines.map((l) => ({ accountId: l.accountId, debit: l.debit || undefined, credit: l.credit || undefined, unitId: l.unitId ?? null })),
    });
  });
}

/**
 * Go-live: an advance a guest paid in the previous system for a stay still to come. The cash is
 * already in the opening bank / cash balances, so it moves from opening balance equity to guest
 * advances (never debits a money account twice). The receipt then settles the booking as usual.
 */
export async function postImportedAdvance(db: Db, args: { receiptId: string; date: string; actorMembershipId: string }) {
  return asSystem(db, async (db) => {
    const r = await db.receipt.findUniqueOrThrow({
      where: { id: args.receiptId },
      select: { id: true, amountPaise: true, organizationId: true, propertyId: true, legalEntityId: true, contactId: true, receiptNumber: true, journalEntryId: true, receiptAllocations: { select: { bookingId: true }, take: 1 } },
    });
    if (r.journalEntryId) return r.journalEntryId;
    const A = await accountsFor(db, r.legalEntityId);
    const bookingId = r.receiptAllocations[0]?.bookingId ?? null;
    const id = await postJournal(db, {
      organizationId: r.organizationId, propertyId: r.propertyId, legalEntityId: r.legalEntityId, date: args.date, sourceType: "OPENING_BALANCE", sourceId: r.id,
      memo: `Advance paid before go-live (${r.receiptNumber})`, actorMembershipId: args.actorMembershipId,
      lines: [
        { accountId: A.opening_equity, debit: r.amountPaise, bookingId, contactId: r.contactId },
        { accountId: A.guest_advances, credit: r.amountPaise, bookingId, contactId: r.contactId },
      ],
    });
    await db.receipt.update({ where: { id: r.id }, data: { journalEntryId: id }, select: { id: true } });
    return id;
  });
}

export type SettlementIn = {
  externalRef: string; utr: string | null; settledOn: string; netPaise: number; grossPaise: number; refundsPaise: number; feesPaise: number; feeTaxPaise: number;
  fees: { bookingId: string | null; feePaise: number }[];
};

/**
 * A Razorpay payout: Dr the bank with what arrived, Dr gateway fees (per booking where known),
 * Cr Razorpay settlement with the payments less refunds it covers. Idempotent per settlement id.
 */
export async function postSettlement(db: Db, args: { legalEntityId: string; bankAccountId: string; providerAccountId: string | null; actorMembershipId: string; s: SettlementIn }) {
  return asSystem(db, async (db) => {
    const le = await db.legalEntity.findUniqueOrThrow({ where: { id: args.legalEntityId }, select: { organizationId: true } });
    const found = await db.settlement.findFirst({ where: { organizationId: le.organizationId, kind: "GATEWAY", externalRef: args.s.externalRef }, select: { id: true, journalEntryId: true } });
    if (found?.journalEntryId) return { id: found.id, created: false };
    const A = await accountsFor(db, args.legalEntityId);
    const propertyId = (await db.property.findFirstOrThrow({ where: { legalEntityId: args.legalEntityId }, select: { id: true } })).id;
    const st = found ?? await db.settlement.create({
      data: {
        organizationId: le.organizationId, propertyId, kind: "GATEWAY", providerAccountId: args.providerAccountId, externalRef: args.s.externalRef, bankAccountId: args.bankAccountId,
        grossPaise: args.s.grossPaise, refundsPaise: args.s.refundsPaise, feesPaise: args.s.feesPaise, feeTaxPaise: args.s.feeTaxPaise, expectedNetPaise: args.s.netPaise,
        bankCreditPaise: args.s.netPaise, settledAt: new Date(`${args.s.settledOn}T06:30:00Z`), status: "RECEIVED",
      },
      select: { id: true },
    });
    const feeLines = args.s.fees.filter((f) => f.feePaise).map((f) => ({ accountId: A.gateway_fees, debit: f.feePaise, bookingId: f.bookingId, category: "razorpay_fee" }));
    const feeSum = feeLines.reduce((s, l) => s + l.debit, 0);
    const unassigned = args.s.feesPaise - feeSum;
    const jeId = await postJournal(db, {
      organizationId: le.organizationId, propertyId, legalEntityId: args.legalEntityId, date: args.s.settledOn, sourceType: "SETTLEMENT", sourceId: st.id, actorMembershipId: args.actorMembershipId,
      memo: `Razorpay payout ${args.s.externalRef}${args.s.utr ? ` UTR ${args.s.utr}` : ""}`,
      lines: [
        { accountId: args.bankAccountId, debit: args.s.netPaise, memo: args.s.utr ?? args.s.externalRef },
        ...feeLines,
        ...(unassigned ? [signed(A.gateway_fees, unassigned, { category: "razorpay_fee" })] : []),
        { accountId: A.razorpay, credit: args.s.grossPaise - args.s.refundsPaise },
      ],
    });
    await db.settlement.update({ where: { id: st.id }, data: { journalEntryId: jeId }, select: { id: true } });
    return { id: st.id, created: true };
  });
}
