import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { StaffActor } from "@/lib/access/actor";
import { audit } from "@/lib/audit";
import { systemPrisma } from "@/lib/db/client";
import type { Db } from "@/lib/db/scoped";
import { addDays, todayLocal } from "@/lib/format/dates";
import { InvalidRequest } from "@/server/availability/engine";
import { postHandover } from "@/server/books/post";
import { staffAlert } from "@/server/notify/bus";
import { defaultStorage, type Storage } from "@/server/storage";
import { photoAssets, storePhotos } from "@/server/storage/photos";

/**
 * The caretaker's cash box and spending, and the manager's side of it (ADR-0014).
 *
 *   Cash box   = cash the caretaker holds: what they collected from guests, minus what they
 *                spent from it, minus what they handed over. Same figure the daily count checks.
 *   Spending   = an expense with a bill photo, paid from the cash box, their own money (paid
 *                back later) or the business UPI. It waits for a manager; once approved it is in
 *                the books (P&L by category and home) through the posting library.
 *   Handover   = caretaker gives cash to the manager; it moves in the books when the manager
 *                confirms they received it (or disputes it).
 */
const inr = (p: number) => `₹${Math.round(p / 100).toLocaleString("en-IN")}`;
const staff = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as StaffActor;
};
async function propertyOf(db: Db) {
  const p = await db.property.findFirst({ where: { isActive: true }, select: { id: true, legalEntityId: true, timezone: true }, orderBy: { createdAt: "asc" } });
  if (!p) throw new NotFound("No property");
  return p;
}
async function myBox(sys: Db, a: StaffActor) {
  return sys.ledgerAccount.findFirst({ where: { organizationId: a.organizationId, subtype: "CASH", custodianMembershipId: a.membershipId, isActive: true }, select: { id: true, name: true, legalEntityId: true } });
}

const OPEN_EXPENSE = ["SUBMITTED", "NEEDS_EVIDENCE"] as const;

/**
 * What should be in a cash box now: posted balance, plus cash receipts not yet verified, minus
 * spends from the box not yet approved, minus handovers not yet confirmed. Used by the daily
 * count, so a caretaker who spent or handed over cash today isn't shown as short.
 */
export async function boxExpected(sys: Db, accountId: string) {
  const j = await sys.journalLine.aggregate({ where: { accountId }, _sum: { debitPaise: true, creditPaise: true } });
  const inPending = await sys.receipt.aggregate({ where: { depositAccountId: accountId, status: "PENDING_VERIFICATION", method: "CASH" }, _sum: { amountPaise: true } });
  const spentPending = await sys.expense.aggregate({ where: { fundingAccountId: accountId, fundingSource: "CASH_CUSTODY", status: { in: [...OPEN_EXPENSE] } }, _sum: { totalPaise: true } });
  const outPending = await sys.cashHandover.aggregate({ where: { fromAccountId: accountId, status: { in: ["INITIATED", "DISPUTED"] } }, _sum: { countedPaise: true } });
  const posted = (j._sum.debitPaise ?? 0) - (j._sum.creditPaise ?? 0);
  return {
    posted, receivedPending: inPending._sum.amountPaise ?? 0, spentPending: spentPending._sum.totalPaise ?? 0, handedPending: outPending._sum.countedPaise ?? 0,
    expected: posted + (inPending._sum.amountPaise ?? 0) - (spentPending._sum.totalPaise ?? 0) - (outPending._sum.countedPaise ?? 0),
  };
}

// ── caretaker: my cash box ─────────────────────────────────────────────────────

export type BoxMove = { at: Date; kind: "in" | "spent" | "handed"; what: string; amountPaise: number; status: "waiting" | "done" | "rejected" | "disputed" };

export const cashBox = defineOp({ perm: "cash.own" }, async ({ db, actor }) => {
  const a = staff(actor);
  const sys = systemPrisma();
  const p = await propertyOf(db);
  const today = todayLocal(p.timezone);
  const account = await myBox(sys, a);
  if (!account) return { account: null, today, balance: null, month: null, moves: [] as BoxMove[], receivers: [] };
  const balance = await boxExpected(sys, account.id);
  const since = new Date(`${addDays(today, -30)}T00:00:00+05:30`);
  const monthStart = new Date(`${today.slice(0, 7)}-01T00:00:00+05:30`);
  const receipts = await sys.receipt.findMany({ where: { depositAccountId: account.id, method: "CASH", receivedAt: { gte: since } }, select: { id: true, amountPaise: true, receivedAt: true, status: true, contact: { select: { firstName: true, lastName: true } } }, orderBy: { receivedAt: "desc" }, take: 60 });
  const spends = await sys.expense.findMany({ where: { fundingAccountId: account.id, fundingSource: "CASH_CUSTODY", incurredAt: { gte: since } }, select: { id: true, description: true, totalPaise: true, incurredAt: true, status: true }, orderBy: { incurredAt: "desc" }, take: 60 });
  const handed = await sys.cashHandover.findMany({ where: { fromAccountId: account.id, createdAt: { gte: since } }, select: { id: true, countedPaise: true, createdAt: true, status: true, toAccount: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 30 });
  const moves: BoxMove[] = [
    ...receipts.map((r) => ({ at: r.receivedAt, kind: "in" as const, what: r.contact ? `${r.contact.firstName} ${r.contact.lastName ?? ""}`.trim() : "Cash", amountPaise: r.amountPaise, status: r.status === "PENDING_VERIFICATION" ? "waiting" as const : r.status === "VERIFIED" ? "done" as const : "rejected" as const })),
    ...spends.map((s) => ({ at: s.incurredAt, kind: "spent" as const, what: s.description, amountPaise: s.totalPaise, status: (OPEN_EXPENSE as readonly string[]).includes(s.status) ? "waiting" as const : s.status === "REJECTED" || s.status === "VOID" ? "rejected" as const : "done" as const })),
    ...handed.map((h) => ({ at: h.createdAt, kind: "handed" as const, what: h.toAccount.name, amountPaise: h.countedPaise, status: h.status === "INITIATED" ? "waiting" as const : h.status === "DISPUTED" ? "disputed" as const : "done" as const })),
  ].sort((x, y) => y.at.getTime() - x.at.getTime());
  const inMonth = (m: BoxMove) => m.at >= monthStart && m.status !== "rejected";
  const sum = (k: BoxMove["kind"]) => moves.filter((m) => m.kind === k && inMonth(m)).reduce((s, m) => s + m.amountPaise, 0);
  const receivers = await sys.ledgerAccount.findMany({ where: { organizationId: a.organizationId, legalEntityId: account.legalEntityId, subtype: "CASH", isActive: true, id: { not: account.id } }, select: { id: true, name: true, systemKey: true }, orderBy: { code: "asc" } });
  receivers.sort((x, y) => Number(y.systemKey === "cash_manager") - Number(x.systemKey === "cash_manager")); // the manager first
  return { account: { id: account.id, name: account.name }, today, balance, month: { collected: sum("in"), spent: sum("spent"), handed: sum("handed") }, moves, receivers: receivers.map(({ id, name }) => ({ id, name })) };
});

// ── caretaker: record a spend ───────────────────────────────────────────────────

export const spendOptions = defineOp({ perm: "expense.submit" }, async ({ db, actor }) => {
  const a = staff(actor);
  const p = await propertyOf(db);
  const sys = systemPrisma();
  // Operating costs a caretaker buys for (not commissions, fees, depreciation).
  const categories = await sys.ledgerAccount.findMany({
    where: { legalEntityId: p.legalEntityId, isActive: true, type: "EXPENSE", subtype: { notIn: ["CHANNEL_COMMISSION", "GATEWAY_FEES", "DEPRECIATION"] } },
    select: { id: true, name: true }, orderBy: { code: "asc" },
  });
  const units = await db.unit.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { sortOrder: "asc" } });
  const box = await myBox(sys, a);
  return { categories, units, hasBox: !!box, today: todayLocal(p.timezone) };
});

export const SpendInput = z.object({
  categoryAccountId: z.string().uuid("Choose what it was for"),
  description: z.string().trim().min(2, "Write what you bought").max(200),
  amountPaise: z.coerce.number().int().positive("Enter the amount").max(50_000_000, "That amount is too large"),
  paidFrom: z.enum(["CASH_BOX", "MY_MONEY", "BUSINESS_UPI", "SHOP_CREDIT"]),
  vendor: z.string().trim().max(80).optional().or(z.literal("")),
  unitId: z.string().uuid().optional().or(z.literal("")),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  noBillReason: z.string().trim().max(200).optional().or(z.literal("")),
  requestKey: z.string().uuid(),
});

/** A caretaker's spend with the bill photo; waits for a manager. A double tap saves once. */
export const submitSpend = defineOp({ perm: "expense.submit" }, async ({ db, actor }, raw: z.input<typeof SpendInput>, bill: File | null, storage: Storage = defaultStorage()) => {
  const a = staff(actor);
  const v = SpendInput.parse(raw);
  const hasBill = !!bill && bill.size > 0;
  if (!hasBill && (v.noBillReason ?? "").length < 3) throw new InvalidRequest("Take a photo of the bill, or write why there is none");
  if (v.paidFrom === "SHOP_CREDIT" && !v.vendor) throw new InvalidRequest("Write the shop's name (you owe them)");
  const p = await propertyOf(db);
  const today = todayLocal(p.timezone);
  if (v.date && v.date > today) throw new InvalidRequest("The date can't be in the future");
  if (v.date && v.date < addDays(today, -30)) throw new InvalidRequest("Older than 30 days: give the bill to the manager instead");
  const sys = systemPrisma();
  const dup = await sys.expense.findUnique({ where: { organizationId_requestKey: { organizationId: a.organizationId, requestKey: v.requestKey } }, select: { id: true } });
  if (dup) return { id: dup.id, duplicate: true };
  const cat = await sys.ledgerAccount.findFirst({ where: { id: v.categoryAccountId, legalEntityId: p.legalEntityId, type: "EXPENSE", isActive: true }, select: { id: true, name: true } });
  if (!cat) throw new InvalidRequest("Choose what it was for");
  if (v.unitId && !(await db.unit.findFirst({ where: { id: v.unitId }, select: { id: true } }))) throw new InvalidRequest("Choose a home from the list");
  let fundingAccountId: string | null = null;
  if (v.paidFrom === "CASH_BOX") {
    const box = await myBox(sys, a);
    if (!box) throw new InvalidRequest("You don't have a cash box. Choose another way it was paid.");
    const bal = await boxExpected(sys, box.id);
    if (v.amountPaise > bal.expected) throw new InvalidRequest(`Your cash box has ${inr(Math.max(0, bal.expected))}. If you paid more, choose "My own money" for the rest.`);
    fundingAccountId = box.id;
  } else if (v.paidFrom === "BUSINESS_UPI") {
    fundingAccountId = (await sys.ledgerAccount.findFirst({ where: { legalEntityId: p.legalEntityId, subtype: "BANK", isActive: true }, select: { id: true }, orderBy: { code: "asc" } }))?.id ?? null;
  }
  const photos = hasBill ? await storePhotos(storage, [bill], `bills/${p.id}`, { allowPdf: true, max: 1 }) : [];
  return sys.$transaction(async (tx) => {
    const vendor = v.vendor ? await tx.vendor.upsert({ where: { organizationId_name: { organizationId: a.organizationId, name: v.vendor } }, create: { organizationId: a.organizationId, name: v.vendor }, update: {}, select: { id: true } }) : null;
    const receiptMediaIds = await photoAssets(tx, { organizationId: a.organizationId, propertyId: p.id, membershipId: a.membershipId }, photos);
    const FUNDING = { CASH_BOX: "CASH_CUSTODY", MY_MONEY: "STAFF_PERSONAL", BUSINESS_UPI: "BANK", SHOP_CREDIT: "ON_CREDIT" } as const;
    const e = await tx.expense.create({
      data: {
        organizationId: a.organizationId, legalEntityId: p.legalEntityId, propertyId: p.id, unitId: v.unitId || null, vendorId: vendor?.id ?? null, categoryAccountId: cat.id, status: "SUBMITTED",
        description: v.description, amountPaise: v.amountPaise, taxPaise: 0, totalPaise: v.amountPaise, incurredAt: v.date ? new Date(`${v.date}T06:30:00Z`) : new Date(),
        fundingSource: FUNDING[v.paidFrom], fundingAccountId, spentByMembershipId: a.membershipId, receiptMediaIds, missingReceiptReason: hasBill ? null : v.noBillReason || null, requestKey: v.requestKey,
      },
      select: { id: true },
    });
    const how = v.paidFrom === "CASH_BOX" ? "from the cash box" : v.paidFrom === "MY_MONEY" ? `paid by ${a.name}, to pay back` : v.paidFrom === "SHOP_CREDIT" ? "on shop credit" : "by business UPI";
    await staffAlert(tx, { organizationId: a.organizationId, propertyId: p.id }, {
      kind: "expense.submitted", roles: ["MANAGER"], hasMoney: true, title: `${a.name}: ${cat.name} ${inr(v.amountPaise)} to approve`,
      detail: `${v.description}${v.vendor ? ` (${v.vendor})` : ""}, ${how}${hasBill ? "" : `. No bill: ${v.noBillReason}`}`,
    }, `expense:${e.id}`);
    await audit(tx, a, { propertyId: p.id, action: "expense.submitted", entityType: "Expense", entityId: e.id, after: { category: cat.name, amountPaise: v.amountPaise, paidFrom: v.paidFrom, bill: hasBill } });
    return { id: e.id, duplicate: false };
  });
});

/** My spends with amounts and where they are (caretaker; the kitchen keeps its no-amounts list). */
export const mySpends = defineOp({ perm: ["expense.submit", "cash.own"] }, async ({ db, actor }) => {
  const a = staff(actor);
  // RLS shows the caretaker their own expenses but not the expense accounts (the chart is
  // books-only), so the category names come from the system client, for these rows only.
  const rows = await db.expense.findMany({
    where: { spentByMembershipId: a.membershipId },
    select: { id: true, description: true, totalPaise: true, status: true, incurredAt: true, fundingSource: true, receiptMediaIds: true, categoryAccountId: true },
    orderBy: { createdAt: "desc" }, take: 20,
  });
  const names = new Map((await systemPrisma().ledgerAccount.findMany({ where: { organizationId: a.organizationId, id: { in: [...new Set(rows.map((r) => r.categoryAccountId))] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
  return rows.map(({ categoryAccountId, ...r }) => ({ ...r, categoryAccount: { name: names.get(categoryAccountId) ?? "Expense" } }));
});

// ── caretaker: hand over cash ──────────────────────────────────────────────────

export const HandoverInput = z.object({
  toAccountId: z.string().uuid("Choose who you gave it to"),
  amountPaise: z.coerce.number().int().positive("Enter the amount you gave"),
  note: z.string().trim().max(300).optional().or(z.literal("")),
  requestKey: z.string().uuid(),
});

export const handOver = defineOp({ perm: "cash.own" }, async ({ db, actor }, raw: z.input<typeof HandoverInput>) => {
  const a = staff(actor);
  const v = HandoverInput.parse(raw);
  const p = await propertyOf(db);
  const sys = systemPrisma();
  return sys.$transaction(async (tx) => {
    const from = await myBox(tx, a);
    if (!from) throw new InvalidRequest("You don't have a cash box");
    const to = await tx.ledgerAccount.findFirst({ where: { id: v.toAccountId, organizationId: a.organizationId, legalEntityId: from.legalEntityId, subtype: "CASH", isActive: true, NOT: { id: from.id } }, select: { id: true, name: true } });
    if (!to) throw new InvalidRequest("Choose who you gave it to");
    const already = await tx.cashHandover.findFirst({ where: { initiatedByMembershipId: a.membershipId, denominations: { path: ["requestKey"], equals: v.requestKey } }, select: { id: true } });
    if (already) return { id: already.id, duplicate: true };
    const bal = await boxExpected(tx, from.id);
    if (v.amountPaise > bal.expected) throw new InvalidRequest(`Your cash box has ${inr(Math.max(0, bal.expected))}; you can't hand over more than that`);
    const last = await tx.cashHandover.findFirst({ where: { fromAccountId: from.id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    const h = await tx.cashHandover.create({
      data: {
        organizationId: a.organizationId, propertyId: p.id, fromAccountId: from.id, toAccountId: to.id, periodFrom: last?.createdAt ?? new Date(0), periodTo: new Date(),
        expectedPaise: v.amountPaise, countedPaise: v.amountPaise, variancePaise: 0, denominations: { requestKey: v.requestKey, note: v.note || null, boxBeforePaise: bal.expected }, initiatedByMembershipId: a.membershipId,
      },
      select: { id: true },
    });
    await staffAlert(tx, { organizationId: a.organizationId, propertyId: p.id }, {
      kind: "cash.handover", roles: ["MANAGER", "OWNER_ADMIN"], hasMoney: true, title: `${a.name} handed over ${inr(v.amountPaise)} cash: confirm you received it`,
      detail: `${from.name} → ${to.name}${v.note ? `. Note: ${v.note}` : ""}`,
    }, `cash.handover:${h.id}`);
    await audit(tx, a, { propertyId: p.id, action: "cash.handover", entityType: "CashHandover", entityId: h.id, after: { to: to.name, amountPaise: v.amountPaise } });
    return { id: h.id, duplicate: false };
  });
});

// ── manager: review queue ──────────────────────────────────────────────────────

/** Everything waiting for a manager: spends, handovers, cash counts that didn't match, rooms not ready. */
export const reviewQueue = defineOp({ perm: "expense.approve" }, async ({ db, actor }) => {
  const a = staff(actor);
  const sys = systemPrisma();
  const p = await propertyOf(db);
  const spends = await db.expense.findMany({
    where: { status: { in: [...OPEN_EXPENSE] } },
    select: { id: true, description: true, totalPaise: true, incurredAt: true, fundingSource: true, receiptMediaIds: true, missingReceiptReason: true, spentByMembershipId: true, spentBy: { select: { displayName: true } }, categoryAccount: { select: { id: true, name: true } }, vendor: { select: { name: true } } },
    orderBy: { createdAt: "asc" }, take: 100,
  });
  const handovers = a.permissions.has("cash.handover.ack") ? await sys.cashHandover.findMany({
    where: { organizationId: a.organizationId, status: { in: ["INITIATED", "DISPUTED"] } },
    select: { id: true, countedPaise: true, createdAt: true, status: true, disputeNote: true, denominations: true, initiatedBy: { select: { displayName: true } }, toAccount: { select: { name: true, custodianMembershipId: true } }, fromAccount: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  }) : [];
  const counts = await sys.cashCount.findMany({
    where: { organizationId: a.organizationId, propertyId: p.id, reviewedAt: null, variancePaise: { not: 0 }, countDate: { gte: new Date(`${addDays(todayLocal(p.timezone), -14)}T00:00:00Z`) } },
    select: { id: true, countDate: true, countedPaise: true, expectedPaise: true, variancePaise: true, note: true, countedBy: { select: { displayName: true } }, account: { select: { name: true } } },
    orderBy: { countDate: "desc" },
  });
  const categories = await db.ledgerAccount.findMany({ where: { type: "EXPENSE", isActive: true, legalEntityId: p.legalEntityId }, select: { id: true, name: true }, orderBy: { code: "asc" } });
  return {
    me: a.membershipId, isOwner: a.permissions.has("books.manage"), categories,
    spends, counts,
    handovers: handovers.map((h) => ({ ...h, note: (h.denominations as { note?: string } | null)?.note ?? null, canConfirm: !h.toAccount.custodianMembershipId || h.toAccount.custodianMembershipId === a.membershipId || a.permissions.has("books.manage") })),
  };
});

export const confirmHandover = defineOp({ perm: "cash.handover.ack" }, async ({ db, actor }, id: string, received: boolean, note?: string) => {
  const a = staff(actor);
  await propertyOf(db);
  const sys = systemPrisma();
  return sys.$transaction(async (tx) => {
    const h = await tx.cashHandover.findFirst({ where: { id, organizationId: a.organizationId }, select: { id: true, status: true, propertyId: true, countedPaise: true, initiatedByMembershipId: true, toAccount: { select: { custodianMembershipId: true } } } });
    if (!h) throw new NotFound("Handover not found");
    if (!["INITIATED", "DISPUTED"].includes(h.status)) throw new InvalidRequest("This handover is already settled");
    if (h.initiatedByMembershipId === a.membershipId) throw new InvalidRequest("Someone else has to confirm cash you handed over");
    if (h.toAccount.custodianMembershipId && h.toAccount.custodianMembershipId !== a.membershipId && !a.permissions.has("books.manage")) throw new AccessDenied();
    if (!received) {
      if ((note ?? "").trim().length < 3) throw new InvalidRequest("Say what's wrong (for example, the amount you actually got)");
      await tx.cashHandover.update({ where: { id }, data: { status: "DISPUTED", disputeNote: note!.trim() }, select: { id: true } });
      await audit(tx, a, { propertyId: h.propertyId ?? undefined, action: "cash.handover.disputed", entityType: "CashHandover", entityId: id, reason: note!.trim() });
      return { status: "DISPUTED" as const };
    }
    await tx.cashHandover.update({ where: { id }, data: { status: h.status === "DISPUTED" ? "RESOLVED" : "ACKNOWLEDGED", acknowledgedByMembershipId: a.membershipId, acknowledgedAt: new Date() }, select: { id: true } });
    await postHandover(tx, id, a.membershipId);
    await audit(tx, a, { propertyId: h.propertyId ?? undefined, action: "cash.handover.confirmed", entityType: "CashHandover", entityId: id, after: { amountPaise: h.countedPaise } });
    return { status: "ACKNOWLEDGED" as const };
  });
});
