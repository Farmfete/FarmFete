/**
 * The Owner's weekly workbook: a copy of the business in Excel, readable without the app.
 * One sheet each for the trial balance, this financial year's P&L, bookings, clients, queries,
 * payments received, expenses and every journal line. Runs as the Owner (RLS applies).
 */
import { defineOp } from "@/lib/access/op";
import type { Table } from "@/server/books/export";
import { reportTable } from "@/server/books/export";

const d = (x: Date | null | undefined) => (x ? x.toISOString().slice(0, 10) : null);
const R = (p: number | null | undefined) => (p == null ? null : p / 100);

export const weeklyExport = defineOp({ perm: ["books.read", "crm.read"], all: true }, async (ctx, asOf: string) => {
  const { db } = ctx;
  const tables: Table[] = [];
  tables.push(await reportTable.within(ctx, "trial", { asOf }));
  tables.push(await reportTable.within(ctx, "pnl", { kind: "fy", anchor: asOf, compare: "none" }));

  const bookings = await db.booking.findMany({
    orderBy: { checkInDate: "desc" },
    select: { code: true, status: true, source: true, channel: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true, balanceDuePaise: true, securityDepositPaise: true, createdAt: true, contact: { select: { firstName: true, lastName: true, phoneE164: true } }, bookingUnits: { select: { unit: { select: { name: true } } } } },
  });
  tables.push({
    title: "Bookings", subtitle: `${bookings.length} bookings`,
    columns: [["Code", "text"], ["Status", "text"], ["Source", "text"], ["Channel", "text"], ["Check-in", "text"], ["Check-out", "text"], ["Homes", "text"], ["Guest", "text"], ["Phone", "text"], ["Adults", "count"], ["Children", "count"], ["Balance due", "money"], ["Deposit", "money"], ["Created", "text"]].map(([label, kind]) => ({ label, kind: kind as Table["columns"][number]["kind"] })),
    rows: bookings.map((b) => ({ cells: [b.code, b.status, b.source, b.channel, d(b.checkInDate), d(b.checkOutDate), b.bookingUnits.map((u) => u.unit.name).join(", "), [b.contact.firstName, b.contact.lastName].filter(Boolean).join(" "), b.contact.phoneE164, b.adults, b.childAges.length, R(b.balanceDuePaise), R(b.securityDepositPaise), d(b.createdAt)] })),
  });

  const contacts = await db.contact.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "asc" }, select: { firstName: true, lastName: true, phoneE164: true, email: true, city: true, tags: true, createdAt: true, _count: { select: { bookings: true } } } });
  tables.push({
    title: "Clients", subtitle: `${contacts.length} clients`,
    columns: [{ label: "Name", kind: "text" }, { label: "Phone", kind: "text" }, { label: "Email", kind: "text" }, { label: "City", kind: "text" }, { label: "Tags", kind: "text" }, { label: "Bookings", kind: "count" }, { label: "Since", kind: "text" }],
    rows: contacts.map((c) => ({ cells: [[c.firstName, c.lastName].filter(Boolean).join(" "), c.phoneE164, c.email, c.city, c.tags.join(", "), c._count.bookings, d(c.createdAt)] })),
  });

  const enquiries = await db.enquiry.findMany({ orderBy: { createdAt: "desc" }, select: { createdAt: true, name: true, phoneE164: true, channel: true, status: true, checkIn: true, checkOut: true, message: true } });
  tables.push({
    title: "Queries", subtitle: `${enquiries.length} queries`,
    columns: [{ label: "Received", kind: "text" }, { label: "Name", kind: "text" }, { label: "Phone", kind: "text" }, { label: "Channel", kind: "text" }, { label: "Status", kind: "text" }, { label: "Check-in", kind: "text" }, { label: "Check-out", kind: "text" }, { label: "Message", kind: "text" }],
    rows: enquiries.map((e) => ({ cells: [d(e.createdAt), e.name, e.phoneE164, e.channel, e.status, d(e.checkIn), d(e.checkOut), e.message?.slice(0, 500) ?? null] })),
  });

  const receipts = await db.receipt.findMany({ orderBy: { receivedAt: "desc" }, select: { receiptNumber: true, receivedAt: true, method: true, purpose: true, status: true, amountPaise: true, providerTxnId: true, receiptAllocations: { select: { booking: { select: { code: true } } }, take: 1 } } });
  tables.push({
    title: "Payments received", subtitle: `${receipts.length} receipts`,
    columns: [{ label: "Receipt", kind: "text" }, { label: "Date", kind: "text" }, { label: "Booking", kind: "text" }, { label: "Method", kind: "text" }, { label: "For", kind: "text" }, { label: "Status", kind: "text" }, { label: "Amount", kind: "money" }, { label: "Reference", kind: "text" }],
    rows: receipts.map((r) => ({ cells: [r.receiptNumber, d(r.receivedAt), r.receiptAllocations[0]?.booking.code ?? null, r.method, r.purpose, r.status, R(r.amountPaise), r.providerTxnId] })),
  });

  const expenses = await db.expense.findMany({ orderBy: { incurredAt: "desc" }, select: { incurredAt: true, description: true, status: true, amountPaise: true, totalPaise: true, dueDate: true, vendor: { select: { name: true } }, categoryAccount: { select: { name: true } } } });
  tables.push({
    title: "Expenses", subtitle: `${expenses.length} expenses`,
    columns: [{ label: "Date", kind: "text" }, { label: "Vendor", kind: "text" }, { label: "Category", kind: "text" }, { label: "Description", kind: "text" }, { label: "Status", kind: "text" }, { label: "Amount", kind: "money" }, { label: "Total incl. GST", kind: "money" }, { label: "Due", kind: "text" }],
    rows: expenses.map((e) => ({ cells: [d(e.incurredAt), e.vendor?.name ?? null, e.categoryAccount.name, e.description, e.status, R(e.amountPaise), R(e.totalPaise), d(e.dueDate)] })),
  });

  const lines = await db.journalLine.findMany({ orderBy: [{ journalEntry: { effectiveDate: "asc" } }, { journalEntry: { number: "asc" } }], select: { debitPaise: true, creditPaise: true, account: { select: { code: true, name: true } }, journalEntry: { select: { number: true, effectiveDate: true, memo: true, sourceType: true } } } });
  tables.push({
    title: "Journal", subtitle: `${lines.length} lines`,
    columns: [{ label: "Entry", kind: "text" }, { label: "Date", kind: "text" }, { label: "Source", kind: "text" }, { label: "Memo", kind: "text" }, { label: "Account code", kind: "text" }, { label: "Account", kind: "text" }, { label: "Debit", kind: "money" }, { label: "Credit", kind: "money" }],
    rows: lines.map((l) => ({ cells: [String(l.journalEntry.number), d(l.journalEntry.effectiveDate), l.journalEntry.sourceType, l.journalEntry.memo, l.account.code, l.account.name, R(l.debitPaise || null), R(l.creditPaise || null)] })),
  });
  return tables;
});
