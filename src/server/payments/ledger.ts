import type { Db } from "@/lib/db/scoped";
import { addDays, fiscalYear } from "@/lib/format/dates";
import type { JournalSource } from "@/generated/prisma/client";
import { accountsFor } from "@/server/books/accounts-db";

/**
 * Double-entry posting helpers (library: callers own the transaction and the access check).
 * Accrual (ADR-0011): money paid before or during a stay is a Guest advance (liability); the
 * stay's revenue and GST are recognised from its bill at check-out (src/server/books/post.ts).
 * Security deposits are a separate liability and never income.
 */

/**
 * Next number in a per-entity series ("JV/2026-27/000123"). The counter row is locked by the
 * upsert, so concurrent postings never share a number. The first use of a series starts
 * after the highest number already on file (seeded or imported history).
 */
export async function nextNumber(
  db: Db,
  args: { organizationId: string; propertyId: string; series: string; width: number; existingMax: () => Promise<string | null> },
): Promise<string> {
  const key = `num:${args.series}`;
  const found = await db.numberSequence.findFirst({ where: { organizationId: args.organizationId, key }, select: { id: true } });
  let start = 1;
  if (!found) {
    const max = await args.existingMax();
    const n = max ? Number(max.match(/(\d+)$/)?.[1] ?? 0) : 0;
    start = n + 1;
  }
  const rows = await db.$queryRaw<{ seq: number }[]>`
    INSERT INTO "NumberSequence" ("id", "organizationId", "propertyId", "key", "prefix", "nextValue", "createdAt", "updatedAt")
    VALUES (gen_random_uuid(), ${args.organizationId}::uuid, ${args.propertyId}::uuid, ${key}, ${args.series}, ${start + 1}, now(), now())
    ON CONFLICT ("organizationId", "key")
    DO UPDATE SET "nextValue" = "NumberSequence"."nextValue" + 1, "updatedAt" = now()
    RETURNING ("nextValue" - 1)::int AS seq`;
  return `${args.series}/${String(rows[0].seq).padStart(args.width, "0")}`;
}

export async function journalNumber(db: Db, organizationId: string, propertyId: string, legalEntityId: string, date: string) {
  const series = `JV/${fiscalYear(date)}`;
  return nextNumber(db, {
    organizationId, propertyId, series, width: 6,
    existingMax: async () =>
      (await db.journalEntry.findFirst({ where: { legalEntityId, number: { startsWith: `${series}/` } }, orderBy: { number: "desc" }, select: { number: true } }))?.number ?? null,
  });
}

export async function receiptNumber(db: Db, organizationId: string, propertyId: string, legalEntityId: string, date: string) {
  const series = `RCPT/${fiscalYear(date)}`;
  return nextNumber(db, {
    organizationId, propertyId, series, width: 4,
    existingMax: async () =>
      (await db.receipt.findFirst({ where: { legalEntityId, receiptNumber: { startsWith: `${series}/` } }, orderBy: { receiptNumber: "desc" }, select: { receiptNumber: true } }))?.receiptNumber ?? null,
  });
}

export type LedgerAccounts = { clearing: string; guestAdvances: string; gstPayable: string; deposits: string };

/** The accounts a booking's money moves through (by chart key; created on first use). */
export async function bookingAccounts(db: Db, legalEntityId: string): Promise<LedgerAccounts> {
  const A = await accountsFor(db, legalEntityId);
  return { clearing: A.razorpay, guestAdvances: A.guest_advances, gstPayable: A.gst_payable, deposits: A.deposits };
}

export type JournalLineIn = {
  accountId: string; debit?: number; credit?: number; bookingId?: string | null; contactId?: string | null; memo?: string;
  unitId?: string | null; vendorId?: string | null; membershipId?: string | null; category?: string | null;
};

/** The first date the books are open on (the day after the last cash closing), or null. */
export async function firstOpenDate(db: Db, legalEntityId: string): Promise<string | null> {
  const le = await db.legalEntity.findUnique({ where: { id: legalEntityId }, select: { booksLockedThrough: true } });
  return le?.booksLockedThrough ? addDays(le.booksLockedThrough.toISOString().slice(0, 10), 1) : null;
}

/**
 * Posts one balanced journal entry. Throws if debits ≠ credits (the books never drift).
 * A date inside a closed day moves to the first open day (system postings such as a late
 * webhook); screens that take a date refuse closed days before getting here.
 */
export async function postJournal(
  db: Db,
  args: {
    organizationId: string; propertyId: string; legalEntityId: string; date: string; memo: string;
    sourceType: JournalSource; sourceId: string; actorMembershipId?: string | null; lines: JournalLineIn[]; reversesId?: string;
  },
): Promise<string> {
  const lines = args.lines.filter((l) => (l.debit ?? 0) > 0 || (l.credit ?? 0) > 0);
  const dr = lines.reduce((s, l) => s + (l.debit ?? 0), 0);
  const cr = lines.reduce((s, l) => s + (l.credit ?? 0), 0);
  if (dr !== cr || dr === 0) throw new Error(`unbalanced journal "${args.memo}": Dr ${dr} ≠ Cr ${cr}`);
  const open = await firstOpenDate(db, args.legalEntityId);
  const date = open && args.date < open ? open : args.date;
  const number = await journalNumber(db, args.organizationId, args.propertyId, args.legalEntityId, date);
  const je = await db.journalEntry.create({
    data: {
      organizationId: args.organizationId, propertyId: args.propertyId, legalEntityId: args.legalEntityId, number,
      effectiveDate: new Date(`${date}T00:00:00Z`), memo: args.memo, sourceType: args.sourceType, sourceId: args.sourceId,
      actorMembershipId: args.actorMembershipId ?? null, reversesId: args.reversesId ?? null,
    },
    select: { id: true },
  });
  await db.journalLine.createMany({
    data: lines.map((l) => ({
      organizationId: args.organizationId, propertyId: args.propertyId, journalEntryId: je.id, accountId: l.accountId,
      debitPaise: l.debit ?? 0, creditPaise: l.credit ?? 0, bookingId: l.bookingId ?? null, contactId: l.contactId ?? null, memo: l.memo,
      unitId: l.unitId ?? null, vendorId: l.vendorId ?? null, membershipId: l.membershipId ?? null, category: l.category ?? null,
    })),
  });
  return je.id;
}

/** Signed amount → a debit (positive) or credit (negative) line. */
export const signed = (accountId: string, amount: number, extra: Omit<JournalLineIn, "accountId" | "debit" | "credit"> = {}): JournalLineIn =>
  amount >= 0 ? { accountId, debit: amount, ...extra } : { accountId, credit: -amount, ...extra };
