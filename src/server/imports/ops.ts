import "server-only";
import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import type { StaffActor } from "@/lib/access/actor";
import { NotFound } from "@/lib/access/errors";
import { audit } from "@/lib/audit";
import { addDays, todayLocal } from "@/lib/format/dates";
import { InvalidRequest } from "@/server/availability/engine";
import { COLUMNS, KIND_LABEL, KIND_NOTES, KINDS, bookingSourceOf, channelOf, enquiryStatusOf, mapHeaders, parseDate, parsePaise, toE164, type Kind } from "./kinds";
import { readSheet } from "./read";
import type { Db } from "@/lib/db/scoped";

/**
 * Admin → Import data. Upload → every row is checked against FarmFete (dry run: nothing is
 * written except the staged rows) → the Owner reviews the preview → "Import" writes the valid
 * rows in one transaction. Duplicates and bad rows are listed by line and skipped.
 */

export type Checked = { rowNumber: number; raw: Record<string, string>; status: "VALID" | "INVALID" | "DUPLICATE_CANDIDATE"; errors: string[]; normalised: Record<string, unknown> | null; duplicateOfId?: string | null };

const staffOf = (a: unknown) => a as StaffActor;
const MAX_ROWS = 20_000;
const MAX_BYTES = 10 * 1024 * 1024;

type Ctx = { db: Db; organizationId: string; propertyId: string; legalEntityId: string; cutover: string };

async function context(db: Db, actor: StaffActor, cutover?: string): Promise<Ctx> {
  const p = await db.property.findFirstOrThrow({ where: { organizationId: actor.organizationId }, orderBy: { createdAt: "asc" }, select: { id: true, timezone: true, legalEntityId: true } });
  const c = cutover ?? todayLocal(p.timezone);
  if (!parseDate(c)) throw new InvalidRequest("Go-live date isn't a date");
  return { db, organizationId: actor.organizationId, propertyId: p.id, legalEntityId: p.legalEntityId, cutover: c };
}

const field = (raw: Record<string, string>, map: Record<string, string>, key: string) => (map[key] ? (raw[map[key]] ?? "").trim() : "");

// ── per-kind checks ───────────────────────────────────────────────────────────

async function checkContacts(ctx: Ctx, rows: { rowNumber: number; cells: Record<string, string> }[], map: Record<string, string>): Promise<Checked[]> {
  const phones = rows.map((r) => toE164(field(r.cells, map, "phone"))).filter((x): x is string => !!x);
  const emails = rows.map((r) => field(r.cells, map, "email").toLowerCase()).filter(Boolean);
  const existing = await ctx.db.contact.findMany({ where: { organizationId: ctx.organizationId, deletedAt: null, OR: [{ phoneE164: { in: phones } }, { email: { in: emails } }] }, select: { id: true, phoneE164: true, email: true } });
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const f = (k: string) => field(r.cells, map, k);
    const errors: string[] = [];
    const name = f("name");
    if (name.length < 2) errors.push("Name is missing");
    const phone = toE164(f("phone"));
    if (!phone) errors.push(f("phone") ? `"${f("phone")}" isn't a phone number` : "Phone is missing");
    const email = f("email").toLowerCase();
    if (email && !z.string().email().safeParse(email).success) errors.push(`"${email}" isn't an email address`);
    const birthday = f("birthday") ? parseDate(f("birthday")) : null;
    if (f("birthday") && !birthday) errors.push(`Birthday "${f("birthday")}" isn't a date`);
    const anniversary = f("anniversary") ? parseDate(f("anniversary")) : null;
    if (f("anniversary") && !anniversary) errors.push(`Anniversary "${f("anniversary")}" isn't a date`);
    const gstin = f("gstin").toUpperCase();
    if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) errors.push(`GSTIN "${gstin}" doesn't look right`);
    const normalised = { name, phone, email: email || null, city: f("city") || null, birthday, anniversary, company: f("company") || null, gstin: gstin || null, tags: f("tags").split(/[,;]/).map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 10), notes: f("notes") || null, ref: f("ref") || null };
    if (errors.length) return { rowNumber: r.rowNumber, raw: r.cells, status: "INVALID", errors, normalised: null };
    const dup = existing.find((e) => e.phoneE164 === phone || (email && e.email === email));
    if (dup) return { rowNumber: r.rowNumber, raw: r.cells, status: "DUPLICATE_CANDIDATE", errors: ["Already in FarmFete (same phone or email)"], normalised, duplicateOfId: dup.id };
    const prior = seen.get(phone!) ?? (email ? seen.get(email) : undefined);
    if (prior) return { rowNumber: r.rowNumber, raw: r.cells, status: "DUPLICATE_CANDIDATE", errors: [`Same client as row ${prior}`], normalised };
    seen.set(phone!, r.rowNumber);
    if (email) seen.set(email, r.rowNumber);
    return { rowNumber: r.rowNumber, raw: r.cells, status: "VALID", errors: [], normalised };
  });
}

async function checkEnquiries(ctx: Ctx, rows: { rowNumber: number; cells: Record<string, string> }[], map: Record<string, string>): Promise<Checked[]> {
  const refs = rows.map((r) => field(r.cells, map, "ref")).filter(Boolean);
  const done = new Set((await ctx.db.enquiry.findMany({ where: { organizationId: ctx.organizationId, originalRef: { in: refs } }, select: { originalRef: true } })).map((e) => e.originalRef));
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const f = (k: string) => field(r.cells, map, k);
    const errors: string[] = [];
    const date = parseDate(f("date"));
    if (!date) errors.push(f("date") ? `Date "${f("date")}" isn't a date` : "Date received is missing");
    if (date && date > ctx.cutover) errors.push("Date received is after the go-live date");
    const name = f("name");
    if (name.length < 2) errors.push("Name is missing");
    const phone = f("phone") ? toE164(f("phone")) : null;
    if (f("phone") && !phone) errors.push(`"${f("phone")}" isn't a phone number`);
    const status = enquiryStatusOf(f("status"));
    if (!status) errors.push(`Status "${f("status")}" isn't one of New, Contacted, Quoted, Won, Lost`);
    const checkIn = f("checkIn") ? parseDate(f("checkIn")) : null;
    const checkOut = f("checkOut") ? parseDate(f("checkOut")) : null;
    if (f("checkIn") && !checkIn) errors.push(`Check-in "${f("checkIn")}" isn't a date`);
    if (f("checkOut") && !checkOut) errors.push(`Check-out "${f("checkOut")}" isn't a date`);
    if (checkIn && checkOut && checkOut <= checkIn) errors.push("Check-out must be after check-in");
    const adults = f("adults") ? Number(f("adults")) : null;
    if (adults !== null && (!Number.isInteger(adults) || adults < 1 || adults > 500)) errors.push(`Adults "${f("adults")}" isn't a number of people`);
    const normalised = { date, name, phone, email: f("email").toLowerCase() || null, channel: channelOf(f("channel")), sourceDetail: f("channel") || null, status, checkIn, checkOut, adults, message: f("message") || null, lostReason: f("lostReason") || null, ref: f("ref") || null };
    if (errors.length) return { rowNumber: r.rowNumber, raw: r.cells, status: "INVALID", errors, normalised: null };
    const key = normalised.ref ?? `${phone ?? name.toLowerCase()}|${date}|${checkIn ?? ""}`;
    if (normalised.ref && done.has(normalised.ref)) return { rowNumber: r.rowNumber, raw: r.cells, status: "DUPLICATE_CANDIDATE", errors: ["Already imported (same Old ID)"], normalised };
    if (seen.has(key)) return { rowNumber: r.rowNumber, raw: r.cells, status: "DUPLICATE_CANDIDATE", errors: [`Same query as row ${seen.get(key)}`], normalised };
    seen.set(key, r.rowNumber);
    return { rowNumber: r.rowNumber, raw: r.cells, status: "VALID", errors: [], normalised };
  });
}

async function checkBookings(ctx: Ctx, rows: { rowNumber: number; cells: Record<string, string> }[], map: Record<string, string>): Promise<Checked[]> {
  const units = await ctx.db.unit.findMany({ where: { propertyId: ctx.propertyId }, select: { id: true, name: true, slug: true, parentUnitId: true, kind: true } });
  const leaves = (id: string): string[] => { const kids = units.filter((u) => u.parentUnitId === id); return kids.length ? kids.flatMap((k) => leaves(k.id)) : [id]; };
  const plans = await ctx.db.mealPlanDef.findMany({ where: { propertyId: ctx.propertyId, isActive: true }, select: { id: true, code: true } });
  const unitOf = (s: string) => { const k = s.toLowerCase().replace(/[^a-z0-9]/g, ""); return units.find((u) => u.name.toLowerCase().replace(/[^a-z0-9]/g, "") === k || u.slug.replace(/-/g, "") === k); };
  const refs = rows.map((r) => field(r.cells, map, "ref")).filter(Boolean);
  const done = new Set((await ctx.db.booking.findMany({ where: { propertyId: ctx.propertyId, originalRef: { in: refs } }, select: { originalRef: true } })).map((b) => b.originalRef));
  const claimed: { rowNumber: number; leaves: string[]; from: string; to: string }[] = [];
  const out: Checked[] = [];
  for (const r of rows) {
    const f = (k: string) => field(r.cells, map, k);
    const errors: string[] = [];
    const ref = f("ref");
    if (!ref) errors.push("Booking ref is missing");
    const name = f("name");
    if (name.length < 2) errors.push("Guest name is missing");
    const phone = toE164(f("phone"));
    if (!phone) errors.push(f("phone") ? `"${f("phone")}" isn't a phone number` : "Phone is missing");
    const unit = unitOf(f("unit"));
    if (!unit) errors.push(f("unit") ? `No home called "${f("unit")}" (use ${units.map((u) => u.name).join(", ")})` : "Home is missing");
    const checkIn = parseDate(f("checkIn")), checkOut = parseDate(f("checkOut"));
    if (!checkIn) errors.push(f("checkIn") ? `Check-in "${f("checkIn")}" isn't a date` : "Check-in is missing");
    if (!checkOut) errors.push(f("checkOut") ? `Check-out "${f("checkOut")}" isn't a date` : "Check-out is missing");
    if (checkIn && checkOut && checkOut <= checkIn) errors.push("Check-out must be after check-in");
    if (checkIn && checkOut && checkOut > addDays(checkIn, 60)) errors.push("Stays longer than 60 nights need to be entered by hand");
    const adults = Number(f("adults"));
    if (!Number.isInteger(adults) || adults < 1 || adults > 60) errors.push(`Adults "${f("adults")}" isn't a number of people`);
    const childAges = f("children") ? f("children").split(/[,;\s]+/).filter(Boolean).map(Number) : [];
    if (childAges.some((a) => !Number.isInteger(a) || a < 0 || a > 17)) errors.push(`Children's ages "${f("children")}": give each child's age (0–17), comma-separated`);
    const total = parsePaise(f("total"));
    if (total === null || Number.isNaN(total) || total < 0) errors.push(f("total") ? `Total "${f("total")}" isn't an amount` : "Total is missing");
    const paid = parsePaise(f("paid")) ?? 0;
    if (Number.isNaN(paid) || paid < 0) errors.push(`Paid "${f("paid")}" isn't an amount`);
    else if (total !== null && !Number.isNaN(total) && paid > total) errors.push("Paid is more than the total");
    const gst = f("gstPct") ? Number(f("gstPct").replace("%", "")) : 0;
    if (![0, 5, 12, 18].includes(gst)) errors.push(`GST % "${f("gstPct")}" should be 0, 5, 12 or 18`);
    const cancelled = /cancel/i.test(f("status"));
    if (f("status") && !cancelled && !/confirm|booked|paid|done|completed|checked/i.test(f("status"))) errors.push(`Status "${f("status")}" should be Confirmed or Cancelled`);
    const plan = f("mealPlan") ? plans.find((p) => p.code.toLowerCase() === f("mealPlan").toLowerCase()) : null;
    if (f("mealPlan") && !plan) errors.push(`Meal plan "${f("mealPlan")}" isn't one of ${plans.map((p) => p.code).join(", ")}`);
    const src = bookingSourceOf(f("source"));
    if (!src) errors.push(`Booked via "${f("source")}" isn't recognised`);
    const history = !!checkOut && checkOut <= ctx.cutover;
    if (!history && checkIn && checkIn < ctx.cutover && !cancelled) errors.push("This stay is under way on the go-live date: enter it by hand after go-live (check-in needs the caretaker)");
    const normalised = { ref, name, phone, email: f("email").toLowerCase() || null, unitId: unit?.id ?? null, unitName: unit?.name ?? null, checkIn, checkOut, adults, childAges, totalPaise: total, paidPaise: paid, gstPct: gst, mealPlanId: plan?.id ?? null, cancelled, history, source: src?.source, channel: src?.channel, notes: f("notes") || null };
    if (errors.length) { out.push({ rowNumber: r.rowNumber, raw: r.cells, status: "INVALID", errors, normalised: null }); continue; }
    if (done.has(ref)) { out.push({ rowNumber: r.rowNumber, raw: r.cells, status: "DUPLICATE_CANDIDATE", errors: ["Already imported (same booking ref)"], normalised }); continue; }
    if (out.some((o) => o.normalised?.ref === ref && o.status === "VALID")) { out.push({ rowNumber: r.rowNumber, raw: r.cells, status: "DUPLICATE_CANDIDATE", errors: ["Same booking ref as an earlier row"], normalised }); continue; }
    if (!cancelled) {
      // dates must be free: against FarmFete's calendar and the other rows of this file
      const ls = leaves(unit!.id);
      const clash = await ctx.db.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int n FROM "ResourceClaim" c WHERE c."organizationId" = ${ctx.organizationId}::uuid AND c.active AND c."unitId" = ANY(${ls}::uuid[])
          AND tstzrange(c."startAt", c."blockedUntil") && tstzrange(${checkIn}::date::timestamptz + interval '6 hours', ${checkOut}::date::timestamptz + interval '4 hours')`;
      const other = claimed.find((c) => c.leaves.some((l) => ls.includes(l)) && c.from < checkOut! && checkIn! < c.to);
      if (clash[0].n || other) {
        out.push({ rowNumber: r.rowNumber, raw: r.cells, status: "INVALID", errors: [other ? `Dates clash with row ${other.rowNumber} (${unit!.name})` : `${unit!.name} is already booked or blocked on some of these nights in FarmFete`], normalised: null });
        continue;
      }
      claimed.push({ rowNumber: r.rowNumber, leaves: ls, from: checkIn!, to: checkOut! });
    }
    out.push({ rowNumber: r.rowNumber, raw: r.cells, status: "VALID", errors: [], normalised });
  }
  return out;
}

async function checkOpening(ctx: Ctx, rows: { rowNumber: number; cells: Record<string, string> }[], map: Record<string, string>): Promise<{ rows: Checked[]; batchErrors: string[] }> {
  const accounts = await ctx.db.ledgerAccount.findMany({ where: { legalEntityId: ctx.legalEntityId }, select: { id: true, code: true, name: true, type: true, systemKey: true, isActive: true } });
  const find = (s: string) => { const k = s.trim().toLowerCase(); return accounts.find((a) => a.code === s.trim() || a.name.toLowerCase() === k || `${a.code} ${a.name}`.toLowerCase() === k); };
  const out: Checked[] = rows.map((r) => {
    const f = (k: string) => field(r.cells, map, k);
    const errors: string[] = [];
    const acc = find(f("account"));
    if (!acc) errors.push(f("account") ? `No account "${f("account")}" in the chart (use its code or exact name)` : "Account is missing");
    const debit = parsePaise(f("debit")) ?? 0, credit = parsePaise(f("credit")) ?? 0;
    if (Number.isNaN(debit) || Number.isNaN(credit) || debit < 0 || credit < 0) errors.push("Debit and credit must be amounts (not negative)");
    else if (debit && credit) errors.push("Give either a debit or a credit, not both");
    else if (!debit && !credit) errors.push("Debit and credit are both empty");
    const normalised = { accountId: acc?.id, account: acc ? `${acc.code} ${acc.name}` : null, debitPaise: debit, creditPaise: credit, note: f("note") || null };
    return errors.length ? { rowNumber: r.rowNumber, raw: r.cells, status: "INVALID" as const, errors, normalised: null } : { rowNumber: r.rowNumber, raw: r.cells, status: "VALID" as const, errors: [], normalised };
  });
  const batchErrors: string[] = [];
  const ok = out.filter((r) => r.status === "VALID");
  const dr = ok.reduce((s, r) => s + (r.normalised!.debitPaise as number), 0), cr = ok.reduce((s, r) => s + (r.normalised!.creditPaise as number), 0);
  if (out.some((r) => r.status === "INVALID")) batchErrors.push("Fix the rows with errors first: opening balances go in all together");
  if (dr !== cr) batchErrors.push(`Debits (₹${(dr / 100).toLocaleString("en-IN")}) and credits (₹${(cr / 100).toLocaleString("en-IN")}) differ by ₹${(Math.abs(dr - cr) / 100).toLocaleString("en-IN")}. Put the difference in "Opening balance equity" (3000) once your accountant agrees it.`);
  const seen = new Set<string>();
  for (const r of ok) { const id = r.normalised!.accountId as string; if (seen.has(id)) batchErrors.push(`${r.normalised!.account} appears more than once`); seen.add(id); }
  const openings = await ctx.db.journalEntry.findMany({ where: { legalEntityId: ctx.legalEntityId, sourceType: "OPENING_BALANCE", memo: { startsWith: "Opening balances" } }, select: { id: true } });
  const reversed = openings.length ? await ctx.db.journalEntry.count({ where: { reversesId: { in: openings.map((o) => o.id) } } }) : 0;
  if (openings.length > reversed) batchErrors.push("Opening balances are already in the books. Reverse that entry first (Admin → Accounts → Journal) if they need correcting.");
  return { rows: out, batchErrors };
}

// ── ops ──────────────────────────────────────────────────────────────────────

/** Dry run: read, check every row, stage the result. Nothing outside the import tables changes. */
export const stageImport = defineOp({ perm: "import.manage" }, async ({ db, actor }, input: { kind: Kind; file: File; cutover?: string }) => {
  const a = staffOf(actor);
  if (!KINDS.includes(input.kind)) throw new InvalidRequest("Choose what you're importing");
  if (input.kind === "OPENING_BALANCES" && !a.permissions.has("books.manage")) throw new InvalidRequest("Only the Owner (books) can import opening balances");
  if (!input.file || input.file.size === 0) throw new InvalidRequest("Choose a file");
  if (input.file.size > MAX_BYTES) throw new InvalidRequest("That file is over 10 MB; split it");
  const bytes = new Uint8Array(await input.file.arrayBuffer());
  let sheet;
  try { sheet = await readSheet(bytes, input.file.name); } catch (e) { throw new InvalidRequest(e instanceof Error ? e.message : "Couldn't read the file"); }
  if (sheet.rows.length > MAX_ROWS) throw new InvalidRequest(`That's ${sheet.rows.length} rows; import at most ${MAX_ROWS} at a time`);
  const { map, missing } = mapHeaders(input.kind, sheet.headers);
  if (missing.length) throw new InvalidRequest(`The file needs these columns: ${missing.join(", ")}. Download the template to see the layout.`);
  const ctx = await context(db, a, input.cutover);
  let checked: Checked[];
  let batchErrors: string[] = [];
  if (input.kind === "CONTACTS") checked = await checkContacts(ctx, sheet.rows, map);
  else if (input.kind === "ENQUIRIES") checked = await checkEnquiries(ctx, sheet.rows, map);
  else if (input.kind === "BOOKINGS") checked = await checkBookings(ctx, sheet.rows, map);
  else ({ rows: checked, batchErrors } = await checkOpening(ctx, sheet.rows, map));
  const sha = createHash("sha256").update(bytes).digest("hex");
  // a re-upload of the same file replaces its earlier staging (unless it was imported)
  const prev = await db.importBatch.findFirst({ where: { fileSha256: sha, kind: input.kind }, select: { id: true, status: true } });
  if (prev?.status === "COMPLETED") throw new InvalidRequest("This exact file was already imported");
  if (prev) await db.importBatch.delete({ where: { id: prev.id } });
  const count = (s: string) => checked.filter((c) => c.status === s).length;
  const batch = await db.importBatch.create({
    data: {
      organizationId: a.organizationId, kind: input.kind, fileName: input.file.name.slice(0, 200), fileSha256: sha, status: "PREVIEWED",
      mapping: { columns: map, cutover: ctx.cutover, batchErrors, unmatchedHeaders: sheet.headers.filter((h) => h && !Object.values(map).includes(h)) },
      totalRows: checked.length, validRows: count("VALID"), duplicateRows: count("DUPLICATE_CANDIDATE"), failedRows: count("INVALID"),
    },
    select: { id: true },
  });
  for (let i = 0; i < checked.length; i += 500) {
    await db.importRow.createMany({
      data: checked.slice(i, i + 500).map((c) => ({ organizationId: a.organizationId, batchId: batch.id, rowNumber: c.rowNumber, raw: c.raw, normalised: (c.normalised ?? undefined) as never, status: c.status, errors: c.errors, duplicateOfId: c.duplicateOfId ?? null })),
    });
  }
  await audit(db, actor, { action: "import.previewed", entityType: "ImportBatch", entityId: batch.id, after: { kind: input.kind, file: input.file.name, rows: checked.length, valid: count("VALID") } });
  return { batchId: batch.id };
});

export const importBatches = defineOp({ perm: "import.manage" }, async ({ db }) =>
  db.importBatch.findMany({ orderBy: { createdAt: "desc" }, take: 50, select: { id: true, kind: true, fileName: true, status: true, totalRows: true, validRows: true, importedRows: true, duplicateRows: true, failedRows: true, createdAt: true, mapping: true } }),
);

export const importPreview = defineOp({ perm: "import.manage" }, async ({ db }, batchId: string, filter: "all" | "problems" = "all") => {
  const b = await db.importBatch.findFirst({ where: { id: batchId }, select: { id: true, kind: true, fileName: true, status: true, totalRows: true, validRows: true, importedRows: true, duplicateRows: true, failedRows: true, createdAt: true, mapping: true } });
  if (!b) throw new NotFound("Import not found");
  const rows = await db.importRow.findMany({
    where: { batchId, ...(filter === "problems" ? { status: { in: ["INVALID", "DUPLICATE_CANDIDATE"] } } : {}) },
    orderBy: { rowNumber: "asc" }, take: 1000, select: { rowNumber: true, status: true, errors: true, normalised: true, raw: true, createdEntityId: true },
  });
  const m = (b.mapping ?? {}) as { batchErrors?: string[]; cutover?: string; columns?: Record<string, string>; unmatchedHeaders?: string[]; failure?: string };
  const opening = b.kind === "OPENING_BALANCES" ? rows.filter((r) => r.status === "VALID").reduce((s, r) => { const n = r.normalised as { debitPaise: number; creditPaise: number }; return { debit: s.debit + n.debitPaise, credit: s.credit + n.creditPaise }; }, { debit: 0, credit: 0 }) : null;
  const bookings = b.kind === "BOOKINGS" ? rows.filter((r) => r.status === "VALID").reduce((s, r) => { const n = r.normalised as { history: boolean; cancelled: boolean; paidPaise: number; totalPaise: number }; return n.history ? { ...s, history: s.history + 1 } : n.cancelled ? { ...s, cancelled: s.cancelled + 1 } : { ...s, upcoming: s.upcoming + 1, advancesPaise: s.advancesPaise + n.paidPaise, duePaise: s.duePaise + n.totalPaise - n.paidPaise }; }, { history: 0, upcoming: 0, cancelled: 0, advancesPaise: 0, duePaise: 0 }) : null;
  return { batch: b, rows, failure: m.failure ?? null, batchErrors: m.batchErrors ?? [], cutover: m.cutover ?? null, columns: m.columns ?? {}, unmatchedHeaders: m.unmatchedHeaders ?? [], opening, bookings, label: KIND_LABEL[b.kind as Kind] };
});

/**
 * The Owner approves the import. The rows are written right after (runApprovedImports, all or
 * nothing, outside this short request transaction so a large file can't time it out).
 */
export const commitImport = defineOp({ perm: "import.manage" }, async ({ db, actor }, batchId: string) => {
  const a = staffOf(actor);
  const b = await db.importBatch.findFirst({ where: { id: batchId }, select: { id: true, kind: true, status: true, mapping: true, validRows: true } });
  if (!b) throw new NotFound("Import not found");
  if (b.status !== "PREVIEWED") throw new InvalidRequest(b.status === "COMPLETED" ? "Already imported" : b.status === "APPROVED" || b.status === "IMPORTING" ? "Already importing" : "Check the file again before importing");
  if (b.kind === "OPENING_BALANCES" && !a.permissions.has("books.manage")) throw new InvalidRequest("Only the Owner (books) can import opening balances");
  const m = (b.mapping ?? {}) as { batchErrors?: string[]; cutover: string };
  if (m.batchErrors?.length) throw new InvalidRequest(m.batchErrors[0]);
  if (!b.validRows) throw new InvalidRequest("No rows to import");
  await db.importBatch.update({ where: { id: b.id }, data: { status: "APPROVED", approvedByMembershipId: a.membershipId }, select: { id: true } });
  await audit(db, actor, { action: "import.approved", entityType: "ImportBatch", entityId: b.id, after: { rows: b.validRows, cutover: m.cutover } });
  return { batchId: b.id, rows: b.validRows };
});

export const discardImport = defineOp({ perm: "import.manage" }, async ({ db, actor }, batchId: string) => {
  const b = await db.importBatch.findFirst({ where: { id: batchId }, select: { id: true, status: true } });
  if (!b) throw new NotFound("Import not found");
  if (b.status === "COMPLETED") throw new InvalidRequest("Imported data stays; correct it in FarmFete");
  await db.importBatch.delete({ where: { id: b.id } });
  await audit(db, actor, { action: "import.discarded", entityType: "ImportBatch", entityId: b.id });
});

/** The template workbook for a kind: the columns, an example row, and a Notes sheet. */
export const importTemplate = defineOp({ perm: "import.manage" }, async (_ctx, kind: Kind) => {
  if (!KINDS.includes(kind)) throw new NotFound("No such template");
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(KIND_LABEL[kind]);
  const cols = COLUMNS[kind];
  ws.columns = cols.map((c) => ({ header: c.required ? `${c.label}` : c.label, key: c.key, width: Math.max(14, c.label.length + 4) }));
  ws.getRow(1).font = { bold: true };
  cols.forEach((c, i) => { if (c.required) ws.getRow(1).getCell(i + 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8F0E9" } }; });
  ws.addRow(Object.fromEntries(cols.map((c) => [c.key, c.example])));
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const notes = wb.addWorksheet("Notes");
  notes.columns = [{ header: "Column", key: "c", width: 22 }, { header: "Required", key: "r", width: 10 }, { header: "What to put", key: "h", width: 90 }];
  notes.getRow(1).font = { bold: true };
  for (const c of cols) notes.addRow({ c: c.label, r: c.required ? "Yes" : "", h: [c.help, c.aliases?.length ? `Also recognised: ${c.aliases.join(", ")}` : ""].filter(Boolean).join(". ") });
  notes.addRow({});
  for (const n of KIND_NOTES[kind]) notes.addRow({ h: n });
  notes.addRow({ h: "Delete the example row before uploading. From Google Sheets: File → Download → Microsoft Excel (.xlsx) or CSV." });
  return { fileName: `farmfete-import-${kind.toLowerCase().replace("_", "-")}.xlsx`, bytes: new Uint8Array(await wb.xlsx.writeBuffer()) };
});
