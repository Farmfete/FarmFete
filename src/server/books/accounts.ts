import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { StaffActor } from "@/lib/access/actor";
import { audit } from "@/lib/audit";
import type { Db } from "@/lib/db/scoped";
import { addDays, todayLocal } from "@/lib/format/dates";
import { DEFAULT_OTA_COMMISSION_BP, CASH_SUBTYPES } from "@/lib/books/chart";
import { InvalidRequest } from "@/server/availability/engine";
import { currentPropertyId } from "@/server/availability/ops";
import { defaultStorage, type Storage } from "@/server/storage";
import { photoAssets, storePhotos } from "@/server/storage/photos";
import { staffAlert } from "@/server/notify/bus";
import { readAccounts } from "./accounts-db";
import { balanceThrough, lockBooksThrough, postCashVariance, postExpense, postManual, postTransfer, reverseJournal, REVERSIBLE } from "./post";

/**
 * Accounts (ADR-0011). The Owner has everything. The Manager enters and approves expenses,
 * closes the day's cash and reads statements of money accounts (cash, bank, Razorpay, OTA
 * receivables, guest advances, deposits, GST, payables); never income or expense accounts.
 */

const staff = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as StaffActor;
};
const STATEMENTS = ["books.read", "books.statements"] as const;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");
const rupees = z.coerce.number().int("Amounts are in paise").positive("Enter an amount");

async function entity(db: Db) {
  const pid = await currentPropertyId(db);
  const p = await db.property.findUniqueOrThrow({ where: { id: pid }, select: { id: true, timezone: true, legalEntityId: true, legalEntity: { select: { booksLockedThrough: true, otaCommissionBp: true, name: true } } } });
  const locked = p.legalEntity.booksLockedThrough ? iso(p.legalEntity.booksLockedThrough) : null;
  return { propertyId: p.id, timezone: p.timezone, legalEntityId: p.legalEntityId, locked, today: todayLocal(p.timezone), otaRates: (p.legalEntity.otaCommissionBp ?? {}) as Record<string, number>, name: p.legalEntity.name };
}
function assertOpen(locked: string | null, d: string) {
  if (locked && d <= locked) throw new InvalidRequest(`The books are closed up to ${locked}. Use a later date${""}, or ask the Owner to reopen that day.`);
}
/** Normal balance: assets and expenses are debit-positive, the rest credit-positive. */
export const normal = (type: string, debitMinusCredit: number) => (type === "ASSET" || type === "EXPENSE" ? debitMinusCredit : -debitMinusCredit);

// ── balances ────────────────────────────────────────────────────────────────

export const balances = defineOp({ perm: [...STATEMENTS] }, async ({ db, actor }) => {
  const a = staff(actor);
  const e = await entity(db);
  const owner = a.permissions.has("books.read");
  const accts = await db.ledgerAccount.findMany({
    where: { legalEntityId: e.legalEntityId, isActive: true, type: { in: owner ? ["ASSET", "LIABILITY", "EQUITY"] : ["ASSET", "LIABILITY"] } },
    select: { id: true, code: true, name: true, type: true, subtype: true, systemKey: true, custodian: { select: { displayName: true } } }, orderBy: { code: "asc" },
  });
  const sums = await db.journalLine.groupBy({ by: ["accountId"], where: { accountId: { in: accts.map((x) => x.id) } }, _sum: { debitPaise: true, creditPaise: true } });
  const bal = new Map(sums.map((s) => [s.accountId, (s._sum.debitPaise ?? 0) - (s._sum.creditPaise ?? 0)]));
  const K = await readAccounts(db, e.legalEntityId);
  // Guest advances is one account; split it per booking into money held and money owed.
  let guestsOwe = 0;
  let held = 0;
  if (K.guest_advances) {
    const per = await db.journalLine.groupBy({ by: ["bookingId"], where: { accountId: K.guest_advances }, _sum: { debitPaise: true, creditPaise: true } });
    for (const p of per) {
      const v = (p._sum.creditPaise ?? 0) - (p._sum.debitPaise ?? 0);
      if (v > 0) held += v; else guestsOwe -= v;
    }
  }
  const pendingExpenses = await db.expense.count({ where: { status: { in: ["SUBMITTED", "NEEDS_EVIDENCE"] } } });
  const pendingReceipts = await db.receipt.count({ where: { status: "PENDING_VERIFICATION" } });
  const rows = accts.map((x) => ({ ...x, balancePaise: normal(x.type, bal.get(x.id) ?? 0) }));
  return {
    rows, lockedThrough: e.locked, today: e.today, owner, pendingExpenses, pendingReceipts,
    advances: { heldPaise: held, guestsOwePaise: guestsOwe },
    money: rows.filter((r) => (CASH_SUBTYPES as readonly string[]).includes(r.subtype)).reduce((s, r) => s + r.balancePaise, 0),
  };
});

// ── statement ───────────────────────────────────────────────────────────────

export const StatementQuery = z.object({ accountId: z.string().uuid(), from: date.optional(), to: date.optional() });

export const accountStatement = defineOp({ perm: [...STATEMENTS] }, async ({ db, actor }, raw: z.input<typeof StatementQuery>) => {
  const a = staff(actor);
  const q = StatementQuery.parse(raw);
  const e = await entity(db);
  const acct = await db.ledgerAccount.findUnique({ where: { id: q.accountId }, select: { id: true, code: true, name: true, type: true, subtype: true, systemKey: true } });
  if (!acct) throw new NotFound("Account not found");
  if (!a.permissions.has("books.read") && !["ASSET", "LIABILITY"].includes(acct.type)) throw new AccessDenied();
  const to = q.to ?? e.today;
  const from = q.from ?? addDays(to, -30);
  const opening = normal(acct.type, await balanceThrough(db, acct.id, addDays(from, -1)));
  const lines = await db.journalLine.findMany({
    where: { accountId: acct.id, journalEntry: { effectiveDate: { gte: day(from), lte: day(to) } } },
    select: {
      id: true, debitPaise: true, creditPaise: true, memo: true, bookingId: true, category: true,
      journalEntry: { select: { id: true, number: true, effectiveDate: true, memo: true, sourceType: true, sourceId: true, reversesId: true, postedAt: true } },
    },
    orderBy: [{ journalEntry: { effectiveDate: "asc" } }, { journalEntry: { postedAt: "asc" } }],
    take: 2000,
  });
  const codes = new Map((await db.booking.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.bookingId).filter((x): x is string => !!x))] } }, select: { id: true, code: true } })).map((b) => [b.id, b.code]));
  const reversed = new Set((await db.journalEntry.findMany({ where: { reversesId: { in: lines.map((l) => l.journalEntry.id) } }, select: { reversesId: true } })).map((r) => r.reversesId));
  let run = opening;
  const rows = lines.map((l) => {
    run += normal(acct.type, l.debitPaise - l.creditPaise);
    return {
      id: l.id, date: iso(l.journalEntry.effectiveDate), number: l.journalEntry.number, memo: l.memo && l.memo !== l.journalEntry.memo ? `${l.journalEntry.memo} · ${l.memo}` : l.journalEntry.memo,
      source: l.journalEntry.sourceType, entryId: l.journalEntry.id, bookingCode: l.bookingId ? codes.get(l.bookingId) ?? null : null,
      debitPaise: l.debitPaise, creditPaise: l.creditPaise, balancePaise: run,
      reversible: a.permissions.has("books.manage") && (REVERSIBLE as readonly string[]).includes(l.journalEntry.sourceType) && !reversed.has(l.journalEntry.id),
      reversed: reversed.has(l.journalEntry.id),
    };
  });
  const accounts = await db.ledgerAccount.findMany({
    where: { legalEntityId: e.legalEntityId, ...(a.permissions.has("books.read") ? {} : { type: { in: ["ASSET", "LIABILITY"] as ("ASSET")[] } }) },
    select: { id: true, code: true, name: true }, orderBy: { code: "asc" },
  });
  return { account: acct, from, to, openingPaise: opening, closingPaise: run, rows, accounts, debitLabel: acct.type === "ASSET" || acct.type === "EXPENSE" ? "In" : "Out", creditLabel: acct.type === "ASSET" || acct.type === "EXPENSE" ? "Out" : "In" };
});

// ── expenses ────────────────────────────────────────────────────────────────

export const ExpenseFilter = z.object({ status: z.enum(["open", "paid", "unpaid", "all"]).default("open"), month: z.string().regex(/^\d{4}-\d{2}$/).optional() });

export const expenseList = defineOp({ perm: "expense.read" }, async ({ db, actor }, raw: z.input<typeof ExpenseFilter> = {}) => {
  const a = staff(actor);
  const f = ExpenseFilter.safeParse(raw).data ?? { status: "open" as const };
  const range = f.month ? { gte: new Date(`${f.month}-01T00:00:00+05:30`), lt: new Date(new Date(`${f.month}-01T00:00:00+05:30`).getTime() + 31 * 86_400_000) } : undefined;
  const rows = await db.expense.findMany({
    where: {
      ...(f.status === "open" ? { status: { in: ["SUBMITTED", "NEEDS_EVIDENCE"] as ("SUBMITTED")[] } } : f.status === "paid" ? { status: "PAID" as const } : f.status === "unpaid" ? { status: "APPROVED" as const } : {}),
      ...(range ? { incurredAt: range } : {}),
    },
    select: {
      id: true, description: true, totalPaise: true, incurredAt: true, status: true, fundingSource: true, receiptMediaIds: true, missingReceiptReason: true, billRef: true,
      categoryAccount: { select: { name: true } }, fundingAccount: { select: { name: true } }, vendor: { select: { name: true } }, spentBy: { select: { displayName: true } }, unitId: true,
    },
    orderBy: { incurredAt: "desc" }, take: 200,
  });
  return { rows, filter: f, canApprove: a.permissions.has("expense.approve") };
});

/** What the expense form offers: categories (direct and operating costs), where money comes from, homes, staff. */
export const expenseForm = defineOp({ perm: "expense.approve" }, async ({ db }) => {
  const e = await entity(db);
  const categories = await db.ledgerAccount.findMany({ where: { legalEntityId: e.legalEntityId, isActive: true, type: "EXPENSE", subtype: { notIn: ["CHANNEL_COMMISSION", "GATEWAY_FEES", "DEPRECIATION"] } }, select: { id: true, code: true, name: true, subtype: true }, orderBy: { code: "asc" } });
  const money = await db.ledgerAccount.findMany({ where: { legalEntityId: e.legalEntityId, isActive: true, subtype: { in: ["CASH", "BANK"] } }, select: { id: true, name: true, subtype: true }, orderBy: { code: "asc" } });
  const units = await db.unit.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { sortOrder: "asc" } });
  const people = await db.membership.findMany({ where: { status: "ACTIVE" }, select: { id: true, displayName: true }, orderBy: { displayName: "asc" } });
  return { categories, money, units, people, today: e.today, lockedThrough: e.locked };
});

export const ExpenseInput = z.object({
  categoryAccountId: z.string().uuid("Choose a category"),
  description: z.string().trim().min(2, "Say what it was for").max(200),
  amountPaise: rupees,
  date,
  paidFrom: z.string().min(1, "Choose how it was paid"), // a cash/bank account id, "staff", or "credit"
  paidByMembershipId: z.string().uuid().optional().or(z.literal("")),
  vendor: z.string().trim().max(80).optional().or(z.literal("")),
  billRef: z.string().trim().max(60).optional().or(z.literal("")),
  unitId: z.string().uuid().optional().or(z.literal("")),
  noBillReason: z.string().trim().max(200).optional().or(z.literal("")),
});

/** A manager or the Owner records a spend: it goes straight into the books (they are the approver). */
export const createExpense = defineOp({ perm: "expense.approve" }, async ({ db, actor }, raw: z.input<typeof ExpenseInput>, bill: File | null, storage: Storage = defaultStorage()) => {
  const a = staff(actor);
  const v = ExpenseInput.parse(raw);
  const e = await entity(db);
  assertOpen(e.locked, v.date);
  if (v.date > e.today) throw new InvalidRequest("The date can't be in the future");
  const hasBill = !!bill && bill.size > 0;
  if (!hasBill && (v.noBillReason ?? "").length < 3) throw new InvalidRequest("Add a photo of the bill, or say why there is none");
  const cat = await db.ledgerAccount.findFirst({ where: { id: v.categoryAccountId, type: "EXPENSE", legalEntityId: e.legalEntityId }, select: { id: true } });
  if (!cat) throw new InvalidRequest("Choose a category");
  let fundingSource: "CASH_CUSTODY" | "BANK" | "STAFF_PERSONAL" | "ON_CREDIT";
  let fundingAccountId: string | null = null;
  if (v.paidFrom === "staff") fundingSource = "STAFF_PERSONAL";
  else if (v.paidFrom === "credit") {
    if (!v.vendor) throw new InvalidRequest("Name the supplier you owe");
    fundingSource = "ON_CREDIT";
  } else {
    const m = await db.ledgerAccount.findFirst({ where: { id: v.paidFrom, subtype: { in: ["CASH", "BANK"] } }, select: { id: true, subtype: true } });
    if (!m) throw new InvalidRequest("Choose how it was paid");
    fundingSource = m.subtype === "CASH" ? "CASH_CUSTODY" : "BANK";
    fundingAccountId = m.id;
  }
  const photos = hasBill ? await storePhotos(storage, [bill], `bills/${e.propertyId}`, { allowPdf: true, max: 1 }) : [];
  const receiptMediaIds = await photoAssets(db, { organizationId: a.organizationId, propertyId: e.propertyId, membershipId: a.membershipId }, photos);
  const vendor = v.vendor ? await db.vendor.upsert({ where: { organizationId_name: { organizationId: a.organizationId, name: v.vendor } }, create: { organizationId: a.organizationId, name: v.vendor }, update: {}, select: { id: true } }) : null;
  const x = await db.expense.create({
    data: {
      organizationId: a.organizationId, legalEntityId: e.legalEntityId, propertyId: e.propertyId, unitId: v.unitId || null, vendorId: vendor?.id ?? null, categoryAccountId: cat.id,
      status: "APPROVED", description: v.description, billRef: v.billRef || null, amountPaise: v.amountPaise, taxPaise: 0, totalPaise: v.amountPaise,
      incurredAt: new Date(`${v.date}T06:30:00Z`), fundingSource, fundingAccountId, spentByMembershipId: v.paidFrom === "staff" && v.paidByMembershipId ? v.paidByMembershipId : a.membershipId,
      approvedByMembershipId: a.membershipId, approvedAt: new Date(), receiptMediaIds, missingReceiptReason: hasBill ? null : v.noBillReason || null,
    },
    select: { id: true },
  });
  await postExpense(db, x.id, a.membershipId);
  await audit(db, actor, { action: "expense.recorded", entityType: "Expense", entityId: x.id, propertyId: e.propertyId, after: { amountPaise: v.amountPaise, category: cat.id, paidFrom: fundingSource } });
  return { id: x.id };
});

/** Approve a submitted expense (kitchen purchase, caretaker spend): it reaches the books. Not your own. */
export const approveExpense = defineOp({ perm: "expense.approve" }, async ({ db, actor }, id: string, categoryAccountId?: string) => {
  const a = staff(actor);
  const x = await db.expense.findUnique({ where: { id }, select: { id: true, status: true, spentByMembershipId: true, propertyId: true, incurredAt: true, categoryAccountId: true } });
  if (!x) throw new NotFound("Expense not found");
  if (!["SUBMITTED", "NEEDS_EVIDENCE"].includes(x.status)) throw new InvalidRequest("This expense isn't waiting for approval");
  if (x.spentByMembershipId === a.membershipId && !a.permissions.has("books.manage")) throw new InvalidRequest("Someone else has to approve your own expense");
  if (categoryAccountId && categoryAccountId !== x.categoryAccountId) {
    const ok = await db.ledgerAccount.findFirst({ where: { id: categoryAccountId, type: "EXPENSE" }, select: { id: true } });
    if (!ok) throw new InvalidRequest("Choose a category");
  }
  await db.expense.update({ where: { id }, data: { status: "APPROVED", approvedByMembershipId: a.membershipId, approvedAt: new Date(), ...(categoryAccountId ? { categoryAccountId } : {}) }, select: { id: true } });
  await postExpense(db, id, a.membershipId);
  await audit(db, actor, { action: "expense.approved", entityType: "Expense", entityId: id, propertyId: x.propertyId ?? undefined });
});

export const rejectExpense = defineOp({ perm: "expense.approve" }, async ({ db, actor }, id: string, reason: string) => {
  if (reason.trim().length < 3) throw new InvalidRequest("Say why");
  const x = await db.expense.findUnique({ where: { id }, select: { status: true, propertyId: true } });
  if (!x) throw new NotFound("Expense not found");
  if (!["SUBMITTED", "NEEDS_EVIDENCE"].includes(x.status)) throw new InvalidRequest("This expense isn't waiting for approval");
  await db.expense.update({ where: { id }, data: { status: "REJECTED" }, select: { id: true } });
  await audit(db, actor, { action: "expense.rejected", entityType: "Expense", entityId: id, propertyId: x.propertyId ?? undefined, reason: reason.trim() });
});

/** A bill photo (private), for staff who can read expenses. */
export const billPhoto = defineOp({ perm: "expense.read" }, async ({ db }, mediaId: string) => {
  if (!(await db.expense.findFirst({ where: { receiptMediaIds: { has: mediaId } }, select: { id: true } }))) throw new NotFound("Photo not found");
  const m = await db.mediaAsset.findUnique({ where: { id: mediaId }, select: { storageKey: true, mimeType: true } });
  if (!m) throw new NotFound("Photo not found");
  return { storageKey: m.storageKey, mimeType: m.mimeType };
});

// ── transfers (Owner) ───────────────────────────────────────────────────────

export const TransferInput = z.object({
  fromAccountId: z.string().uuid("Choose where the money comes from"),
  toAccountId: z.string().uuid("Choose where it goes"),
  amountPaise: rupees,
  date,
  reference: z.string().trim().max(80).optional().or(z.literal("")),
}).refine((v) => v.fromAccountId !== v.toAccountId, { path: ["toAccountId"], message: "Choose two different accounts" });

export const transferForm = defineOp({ perm: "books.manage" }, async ({ db }) => {
  const e = await entity(db);
  const accounts = await db.ledgerAccount.findMany({ where: { legalEntityId: e.legalEntityId, isActive: true, type: { in: ["ASSET", "LIABILITY", "EQUITY"] }, subtype: { notIn: ["GUEST_ADVANCE", "SECURITY_DEPOSIT", "ACCUMULATED_DEPRECIATION"] } }, select: { id: true, code: true, name: true, type: true }, orderBy: { code: "asc" } });
  const recent = await db.transfer.findMany({ select: { id: true, amountPaise: true, transferDate: true, reference: true, fromAccount: { select: { name: true } }, toAccount: { select: { name: true } } }, orderBy: { transferDate: "desc" }, take: 20 });
  return { accounts, recent, today: e.today, lockedThrough: e.locked };
});

/** Money moving: cash to the bank, a bank to another, paying a staff member back, an OTA payout, the owner's capital or drawings. */
export const createTransfer = defineOp({ perm: "books.manage" }, async ({ db, actor }, raw: z.input<typeof TransferInput>) => {
  const a = staff(actor);
  const v = TransferInput.parse(raw);
  const e = await entity(db);
  assertOpen(e.locked, v.date);
  const t = await db.transfer.create({
    data: { organizationId: a.organizationId, propertyId: e.propertyId, legalEntityId: e.legalEntityId, fromAccountId: v.fromAccountId, toAccountId: v.toAccountId, amountPaise: v.amountPaise, transferDate: day(v.date), reference: v.reference || null, createdByMembershipId: a.membershipId },
    select: { id: true },
  });
  await postTransfer(db, t.id, a.membershipId);
  await audit(db, actor, { action: "books.transfer", entityType: "Transfer", entityId: t.id, propertyId: e.propertyId, after: v });
  return { id: t.id };
});

// ── daily cash closing ──────────────────────────────────────────────────────

/** Each cash account for the day: what the books say, the caretaker's count, anything not yet verified. */
export const cashClosing = defineOp({ perm: "books.statements" }, async ({ db }, dateRaw?: string) => {
  const e = await entity(db);
  const d = dateRaw && /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : e.today;
  const accounts = await db.ledgerAccount.findMany({ where: { legalEntityId: e.legalEntityId, isActive: true, subtype: "CASH" }, select: { id: true, name: true, custodian: { select: { displayName: true } } }, orderBy: { code: "asc" } });
  const out = [];
  for (const acct of accounts) {
    const count = await db.cashCount.findUnique({ where: { accountId_countDate: { accountId: acct.id, countDate: day(d) } }, select: { countedPaise: true, denominations: true, note: true, reviewedAt: true, variancePaise: true, expectedPaise: true, countedBy: { select: { displayName: true } } } });
    const pendingReceipts = await db.receipt.count({ where: { depositAccountId: acct.id, status: "PENDING_VERIFICATION", receivedAt: { lt: new Date(`${addDays(d, 1)}T00:00:00+05:30`) } } });
    const pendingExpenses = await db.expense.count({ where: { fundingAccountId: acct.id, status: { in: ["SUBMITTED", "NEEDS_EVIDENCE"] }, incurredAt: { lt: new Date(`${addDays(d, 1)}T00:00:00+05:30`) } } });
    out.push({ ...acct, expectedPaise: await balanceThrough(db, acct.id, d), count, pendingReceipts, pendingExpenses });
  }
  return { date: d, today: e.today, lockedThrough: e.locked, closed: !!e.locked && d <= e.locked, accounts: out };
});

export const CloseInput = z.object({
  date,
  counts: z.array(z.object({ accountId: z.string().uuid(), countedPaise: z.coerce.number().int().min(0), note: z.string().trim().max(300).optional().or(z.literal("")) })).min(1),
});

/**
 * Closes the day: each cash account's count is compared with the books, any difference is
 * posted (short or over), and the day locks. Payments and expenses still waiting to be verified
 * have to be dealt with first, so the expected figure is final.
 */
export const closeCashDay = defineOp({ perm: "books.statements" }, async ({ db, actor }, raw: z.input<typeof CloseInput>) => {
  const a = staff(actor);
  const v = CloseInput.parse(raw);
  const e = await entity(db);
  if (v.date > e.today) throw new InvalidRequest("You can't close a day that hasn't happened");
  assertOpen(e.locked, v.date);
  const all = await db.ledgerAccount.findMany({ where: { legalEntityId: e.legalEntityId, isActive: true, subtype: "CASH" }, select: { id: true, name: true } });
  const missing = all.filter((x) => !v.counts.some((c) => c.accountId === x.id));
  if (missing.length) throw new InvalidRequest(`Enter the count for ${missing.map((m) => m.name).join(", ")}`);
  const end = new Date(`${addDays(v.date, 1)}T00:00:00+05:30`);
  const waiting = await db.receipt.count({ where: { depositAccountId: { in: all.map((x) => x.id) }, status: "PENDING_VERIFICATION", receivedAt: { lt: end } } });
  if (waiting) throw new InvalidRequest(`${waiting} cash payment${waiting === 1 ? " is" : "s are"} still waiting to be verified. Verify or reject ${waiting === 1 ? "it" : "them"} first.`);
  const pendingSpend = await db.expense.count({ where: { fundingAccountId: { in: all.map((x) => x.id) }, status: { in: ["SUBMITTED", "NEEDS_EVIDENCE"] }, incurredAt: { lt: end } } });
  if (pendingSpend) throw new InvalidRequest(`${pendingSpend} cash expense${pendingSpend === 1 ? " is" : "s are"} waiting for approval. Approve or reject ${pendingSpend === 1 ? "it" : "them"} first.`);
  const results = [];
  for (const c of v.counts) {
    const acct = all.find((x) => x.id === c.accountId);
    if (!acct) throw new InvalidRequest("That isn't a cash account");
    const r = await postCashVariance(db, { accountId: acct.id, date: v.date, countedPaise: c.countedPaise, actorMembershipId: a.membershipId, note: c.note || null });
    const existing = await db.cashCount.findUnique({ where: { accountId_countDate: { accountId: acct.id, countDate: day(v.date) } }, select: { id: true } });
    const data = { countedPaise: c.countedPaise, expectedPaise: r.expected, variancePaise: r.variance, reviewedAt: new Date(), reviewedByMembershipId: a.membershipId, varianceJournalId: r.journalEntryId, ...(c.note ? { note: c.note } : {}) };
    if (existing) await db.cashCount.update({ where: { id: existing.id }, data, select: { id: true } });
    else await db.cashCount.create({ data: { organizationId: a.organizationId, propertyId: e.propertyId, accountId: acct.id, countDate: day(v.date), denominations: {}, countedByMembershipId: a.membershipId, ...data }, select: { id: true } });
    results.push({ account: acct.name, ...r });
  }
  await lockBooksThrough(db, e.legalEntityId, v.date);
  const off = results.filter((r) => r.variance);
  if (off.length) {
    await staffAlert(db, { organizationId: a.organizationId, propertyId: e.propertyId }, {
      kind: "cash.closed_variance", roles: ["OWNER_ADMIN"], hasMoney: true, title: `Cash closed for ${v.date} with a difference`,
      detail: off.map((r) => `${r.account}: ${r.variance > 0 ? "over" : "short"} ₹${(Math.abs(r.variance) / 100).toLocaleString("en-IN")}`).join("; "),
    }, `cash.closed:${e.legalEntityId}:${v.date}`);
  }
  await audit(db, actor, { action: "books.day_closed", entityType: "LegalEntity", entityId: e.legalEntityId, propertyId: e.propertyId, after: { date: v.date, results } });
  return { results };
});

/** The Owner reopens closed days (with a reason, logged). */
export const reopenDays = defineOp({ perm: "books.manage" }, async ({ db, actor }, from: string, reason: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new InvalidRequest("Choose a date");
  if (reason.trim().length < 5) throw new InvalidRequest("Give a reason (it's kept in the audit log)");
  const e = await entity(db);
  if (!e.locked || from > e.locked) throw new InvalidRequest("That day isn't closed");
  await lockBooksThrough(db, e.legalEntityId, addDays(from, -1) < "2000-01-01" ? null : addDays(from, -1));
  await audit(db, actor, { action: "books.days_reopened", entityType: "LegalEntity", entityId: e.legalEntityId, propertyId: e.propertyId, before: { lockedThrough: e.locked }, after: { lockedThrough: addDays(from, -1) }, reason: reason.trim() });
});

// ── corrections & manual entries (Owner) ────────────────────────────────────

export const reverseEntry = defineOp({ perm: "books.manage" }, async ({ db, actor }, journalEntryId: string, reason: string) => {
  const a = staff(actor);
  if (reason.trim().length < 3) throw new InvalidRequest("Say why it's being reversed");
  const e = await entity(db);
  try {
    const id = await reverseJournal(db, journalEntryId, { reason: reason.trim(), actorMembershipId: a.membershipId, date: e.today });
    await audit(db, actor, { action: "books.reversed", entityType: "JournalEntry", entityId: journalEntryId, propertyId: e.propertyId, reason: reason.trim(), after: { reversal: id } });
    return { id };
  } catch (err) {
    if (err instanceof Error && /reversed|corrected where/.test(err.message)) throw new InvalidRequest(err.message);
    throw err;
  }
});

export const ManualInput = z.object({
  date,
  memo: z.string().trim().min(3, "Describe the entry").max(200),
  kind: z.enum(["MANUAL", "OPENING_BALANCE", "DEPRECIATION"]),
  lines: z.array(z.object({ accountId: z.string().uuid(), debitPaise: z.coerce.number().int().min(0).default(0), creditPaise: z.coerce.number().int().min(0).default(0), unitId: z.string().uuid().optional().or(z.literal("")) }))
    .min(2, "At least two lines").max(30),
}).refine((v) => v.lines.every((l) => (l.debitPaise > 0) !== (l.creditPaise > 0)), { path: ["lines"], message: "Each line is either a debit or a credit" })
  .refine((v) => v.lines.reduce((s, l) => s + l.debitPaise, 0) === v.lines.reduce((s, l) => s + l.creditPaise, 0), { path: ["lines"], message: "Debits and credits must be equal" });

export const manualEntry = defineOp({ perm: "books.manage" }, async ({ db, actor }, raw: z.input<typeof ManualInput>) => {
  const a = staff(actor);
  const v = ManualInput.parse(raw);
  const e = await entity(db);
  assertOpen(e.locked, v.date);
  const ids = await db.ledgerAccount.findMany({ where: { id: { in: v.lines.map((l) => l.accountId) }, legalEntityId: e.legalEntityId }, select: { id: true, subtype: true } });
  if (ids.length !== new Set(v.lines.map((l) => l.accountId)).size) throw new InvalidRequest("Choose accounts from the chart");
  if (ids.some((x) => x.subtype === "GUEST_ADVANCE")) throw new InvalidRequest("Guest advances move only with guests' payments and stays");
  const id = await postManual(db, { legalEntityId: e.legalEntityId, date: v.date, memo: v.memo, kind: v.kind, actorMembershipId: a.membershipId, lines: v.lines.map((l) => ({ accountId: l.accountId, debit: l.debitPaise, credit: l.creditPaise, unitId: l.unitId || null })) });
  await audit(db, actor, { action: "books.manual_entry", entityType: "JournalEntry", entityId: id, propertyId: e.propertyId, after: v });
  return { id };
});

// ── chart of accounts (Owner) ───────────────────────────────────────────────

const SUBTYPES = {
  ASSET: ["CASH", "BANK", "OTHER_ASSET", "FIXED_ASSET"], LIABILITY: ["OTHER_LIABILITY", "LOAN", "ACCOUNTS_PAYABLE"], EQUITY: ["CAPITAL", "DRAWINGS"],
  INCOME: ["OTHER_REVENUE", "ACCOMMODATION_REVENUE", "FOOD_REVENUE", "EVENT_REVENUE"], EXPENSE: ["OPERATING_EXPENSE", "DIRECT_COST", "STAFF_COST", "INTEREST"],
} as const;

export const chartOfAccounts = defineOp({ perm: "books.read" }, async ({ db }) => {
  const e = await entity(db);
  const rows = await db.ledgerAccount.findMany({ where: { legalEntityId: e.legalEntityId }, select: { id: true, code: true, name: true, type: true, subtype: true, systemKey: true, isActive: true, bankLast4: true, custodianMembershipId: true, custodian: { select: { displayName: true } } }, orderBy: { code: "asc" } });
  // who can hold a cash box: active staff who collect money (Owner, Manager, Caretaker)
  const holders = await db.membership.findMany({ where: { status: "ACTIVE", role: { baseRole: { in: ["OWNER_ADMIN", "MANAGER", "HOUSEKEEPING"] } } }, select: { id: true, displayName: true }, orderBy: { displayName: "asc" } });
  const sums = await db.journalLine.groupBy({ by: ["accountId"], _sum: { debitPaise: true, creditPaise: true }, _count: { _all: true } });
  const m = new Map(sums.map((s) => [s.accountId, { bal: (s._sum.debitPaise ?? 0) - (s._sum.creditPaise ?? 0), n: s._count._all }]));
  return {
    rows: rows.map((r) => ({ ...r, balancePaise: normal(r.type, m.get(r.id)?.bal ?? 0), lines: m.get(r.id)?.n ?? 0 })),
    holders, subtypes: SUBTYPES, otaRates: Object.fromEntries(Object.entries(DEFAULT_OTA_COMMISSION_BP).map(([k, d]) => [k, e.otaRates[k] ?? d])),
  };
});

export const AccountInput = z.object({
  id: z.string().uuid().optional().or(z.literal("")),
  code: z.string().trim().regex(/^\d{4}$/, "A four-digit code"),
  name: z.string().trim().min(2).max(80),
  type: z.enum(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"]),
  subtype: z.string(),
  bankLast4: z.string().trim().regex(/^\d{4}$/).optional().or(z.literal("")),
  isActive: z.coerce.boolean().default(true),
  /** Cash accounts: who holds this cash (sees it, takes payments into it, counts it at closing). */
  custodianMembershipId: z.string().uuid().optional().or(z.literal("")),
});

/** Add an account, or rename / renumber / switch one off. System accounts keep their type; an account with a balance stays on. */
export const saveAccount = defineOp({ perm: "books.manage" }, async ({ db, actor }, raw: z.input<typeof AccountInput>) => {
  const a = staff(actor);
  const v = AccountInput.parse(raw);
  const e = await entity(db);
  const clash = await db.ledgerAccount.findFirst({ where: { legalEntityId: e.legalEntityId, code: v.code, ...(v.id ? { id: { not: v.id } } : {}) }, select: { id: true } });
  if (clash) throw new InvalidRequest(`Code ${v.code} is taken`);
  if (v.id) {
    const cur = await db.ledgerAccount.findUnique({ where: { id: v.id }, select: { systemKey: true, type: true } });
    if (!cur) throw new NotFound("Account not found");
    if (!v.isActive) {
      const s = await db.journalLine.aggregate({ where: { accountId: v.id }, _sum: { debitPaise: true, creditPaise: true } });
      if ((s._sum.debitPaise ?? 0) !== (s._sum.creditPaise ?? 0)) throw new InvalidRequest("This account has a balance; move it first, then switch the account off");
      if (cur.systemKey && ["guest_advances", "deposits", "gst_payable", "razorpay", "ota_receivable", "ota_commission", "gateway_fees", "misc", "rev_other"].includes(cur.systemKey)) throw new InvalidRequest("The posting rules use this account; it stays on");
    }
    const holder = v.custodianMembershipId === undefined ? {} : { custodianMembershipId: v.custodianMembershipId || null };
    if (v.custodianMembershipId) {
      const m = await db.membership.findFirst({ where: { id: v.custodianMembershipId, status: "ACTIVE" }, select: { id: true } });
      if (!m) throw new InvalidRequest("Choose an active member of staff");
      if (v.subtype !== "CASH") throw new InvalidRequest("Only cash accounts are held by a person");
    }
    await db.ledgerAccount.update({ where: { id: v.id }, data: { code: v.code, name: v.name, bankLast4: v.bankLast4 || null, isActive: v.isActive, ...holder }, select: { id: true } });
    await audit(db, actor, { action: "books.account_saved", entityType: "LedgerAccount", entityId: v.id, propertyId: e.propertyId, after: v });
    return { id: v.id };
  }
  if (!(SUBTYPES[v.type] as readonly string[]).includes(v.subtype)) throw new InvalidRequest("Choose what kind of account it is");
  const r = await db.ledgerAccount.create({
    data: { organizationId: a.organizationId, legalEntityId: e.legalEntityId, code: v.code, name: v.name, type: v.type, subtype: v.subtype as never, bankLast4: v.bankLast4 || null, propertyId: v.subtype === "CASH" ? e.propertyId : null },
    select: { id: true },
  });
  await audit(db, actor, { action: "books.account_added", entityType: "LedgerAccount", entityId: r.id, propertyId: e.propertyId, after: v });
  return { id: r.id };
});

export const saveOtaRates = defineOp({ perm: "books.manage" }, async ({ db, actor }, rates: Record<string, number>) => {
  const e = await entity(db);
  const clean = Object.fromEntries(Object.entries(rates).filter(([k, v]) => k in DEFAULT_OTA_COMMISSION_BP && Number.isInteger(v) && v >= 0 && v <= 5000));
  await db.legalEntity.update({ where: { id: e.legalEntityId }, data: { otaCommissionBp: clean }, select: { id: true } });
  await audit(db, actor, { action: "books.ota_rates", entityType: "LegalEntity", entityId: e.legalEntityId, propertyId: e.propertyId, after: clean });
});

