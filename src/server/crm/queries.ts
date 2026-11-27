import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { StaffActor } from "@/lib/access/actor";
import { audit } from "@/lib/audit";
import type { Db } from "@/lib/db/scoped";
import { addDays, assertDate, nightsBetween, todayLocal, zonedToInstant } from "@/lib/format/dates";
import { toE164 } from "@/lib/format/phone";
import { InvalidRequest, loadProperty, searchAvailability } from "@/server/availability/engine";
import { currentPropertyId } from "@/server/availability/ops";
import { priceStay, saveQuote } from "@/server/pricing/quote";
import { emit } from "@/server/notify/bus";
import { createOfflineBooking } from "@/server/bookings/backoffice";
import { repeatCounts } from "./stats";

/**
 * Query Directory: every enquiry, however it came in (website form, WhatsApp, abandoned
 * checkout, a call or DM added in seconds), worked through New → Contacted → Quoted →
 * Negotiating → Converted / Lost. Runs under the staff member's own role (crm.*).
 *
 * Stage names on screen ↔ stored status: New=NEW, Contacted=CONTACTED (QUALIFIED is shown
 * there too), Quoted=QUOTED, Negotiating=AWAITING_DECISION, Converted=WON, Lost=LOST (and EXPIRED).
 */

export const STAGES = ["NEW", "CONTACTED", "QUOTED", "AWAITING_DECISION", "WON", "LOST"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<string, string> = { NEW: "New", CONTACTED: "Contacted", QUALIFIED: "Contacted", QUOTED: "Quoted", AWAITING_DECISION: "Negotiating", WON: "Converted", LOST: "Lost", EXPIRED: "Lost" };
export const stageOf = (s: string): Stage => (s === "QUALIFIED" ? "CONTACTED" : s === "EXPIRED" ? "LOST" : (s as Stage));
const OPEN = ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "AWAITING_DECISION"] as const;

export const SOURCES = {
  website_form: "Website form", whatsapp_click: "WhatsApp click", whatsapp_message: "WhatsApp message", abandoned_checkout: "Abandoned checkout",
  quick_add: "Added by staff", import: "Imported",
} as const;
export const QUERY_TYPES = { STAY: "Stay", EVENT: "Day event", CORPORATE: "Corporate / offsite", PARTY: "Party", OTHER: "Other" } as const;

const staff = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as StaffActor;
};
const date = z.string().refine((d) => { try { assertDate(d); return true; } catch { return false; } }, "Use a valid date");
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

async function findQuery(db: Db, id: string) {
  const q = await db.enquiry.findUnique({ where: { id }, select: { id: true, status: true, organizationId: true, propertyId: true, contactId: true, firstResponseAt: true, phoneE164: true, name: true, email: true } });
  if (!q) throw new NotFound("Query not found");
  return q;
}

/** The profile for this phone (one per phone), created when missing. */
async function contactFor(db: Db, a: StaffActor, x: { phone: string; name: string; email?: string | null; channel: string; propertyId: string }) {
  const found = await db.contact.findFirst({ where: { phoneE164: x.phone, mergedIntoId: null }, select: { id: true, email: true } });
  if (found) {
    if (x.email && !found.email) await db.contact.update({ where: { id: found.id }, data: { email: x.email }, select: { id: true } });
    return found.id;
  }
  const [firstName, ...rest] = x.name.trim().split(/\s+/);
  const c = await db.contact.create({
    data: { organizationId: a.organizationId, propertyId: x.propertyId, firstName: firstName || "Guest", lastName: rest.join(" ") || null, phoneE164: x.phone, email: x.email ?? null, source: x.channel as never },
    select: { id: true },
  });
  return c.id;
}

// ── directory ───────────────────────────────────────────────────────────────

export const QueryFilter = z.object({
  stage: z.enum(["open", "all", ...STAGES]).default("open"),
  source: z.string().max(40).optional(),
  assignee: z.string().max(40).optional(), // membership id | "me" | "none"
  q: z.string().trim().max(80).optional(),
});

/** Queries for the kanban and the list, plus response-time and due-today numbers. */
export const queryBoard = defineOp({ perm: "crm.read" }, async ({ db, actor }, raw: z.input<typeof QueryFilter> = {}) => {
  const a = staff(actor);
  const f = QueryFilter.parse(raw);
  const p = await loadProperty(db, await currentPropertyId(db));
  const today = todayLocal(p.timezone);
  const endOfToday = zonedToInstant(addDays(today, 1), "00:00", p.timezone);
  const since = new Date(Date.now() - 60 * 86_400_000);
  const statusWhere =
    f.stage === "open" ? { status: { in: [...OPEN] } }
    : f.stage === "all" ? {}
    : f.stage === "CONTACTED" ? { status: { in: ["CONTACTED", "QUALIFIED"] as ("CONTACTED")[] } }
    : f.stage === "LOST" ? { status: { in: ["LOST", "EXPIRED"] as ("LOST")[] } }
    : { status: f.stage };
  const phone = f.q ? toE164(f.q) : null;
  const rows = await db.enquiry.findMany({
    where: {
      ...statusWhere,
      // closed queries only from the last 60 days on the board
      ...(f.stage === "all" || f.stage === "WON" || f.stage === "LOST" ? { updatedAt: { gte: since } } : {}),
      ...(f.source ? { sourceDetail: f.source } : {}),
      ...(f.assignee === "me" ? { assigneeMembershipId: a.membershipId } : f.assignee === "none" ? { assigneeMembershipId: null } : f.assignee ? { assigneeMembershipId: f.assignee } : {}),
      ...(f.q ? { OR: [{ name: { contains: f.q, mode: "insensitive" as const } }, { phoneE164: phone ?? { contains: f.q.replace(/\D/g, "") || "~" } }, { email: { contains: f.q.toLowerCase() } }] } : {}),
    },
    select: {
      id: true, name: true, phoneE164: true, email: true, channel: true, sourceDetail: true, status: true, queryType: true, eventType: true, occasion: true,
      checkIn: true, checkOut: true, flexibleDates: true, adults: true, childAges: true, budgetPaise: true, message: true, nextFollowUpAt: true,
      createdAt: true, firstResponseAt: true, lostReason: true, contactId: true, utm: true,
      assignee: { select: { id: true, displayName: true } },
    },
    orderBy: [{ createdAt: "desc" }],
    take: 300,
  });
  const repeats = await repeatCounts(db, rows.map((r) => r.contactId).filter((x): x is string => !!x));
  const responded = await db.enquiry.findMany({ where: { createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) }, firstResponseAt: { not: null } }, select: { createdAt: true, firstResponseAt: true } });
  const mins = responded.map((r) => (r.firstResponseAt!.getTime() - r.createdAt.getTime()) / 60_000).sort((x, y) => x - y);
  const staffList = await db.membership.findMany({ where: { status: "ACTIVE", role: { baseRole: { in: ["OWNER_ADMIN", "MANAGER"] } } }, select: { id: true, displayName: true }, orderBy: { displayName: "asc" } });
  return {
    today, me: a.membershipId, staff: staffList,
    rows: rows.map((r) => ({
      ...r, stage: stageOf(r.status), checkIn: iso(r.checkIn), checkOut: iso(r.checkOut),
      stays: r.contactId ? repeats.get(r.contactId) ?? 0 : 0,
      due: !!r.nextFollowUpAt && r.nextFollowUpAt < endOfToday && (OPEN as readonly string[]).includes(r.status),
      overdue: !!r.nextFollowUpAt && r.nextFollowUpAt.getTime() < Date.now() && (OPEN as readonly string[]).includes(r.status),
      responseMinutes: r.firstResponseAt ? Math.round((r.firstResponseAt.getTime() - r.createdAt.getTime()) / 60_000) : null,
      waitingMinutes: !r.firstResponseAt && r.status === "NEW" ? Math.round((Date.now() - r.createdAt.getTime()) / 60_000) : null,
    })),
    metrics: {
      medianResponseMinutes: mins.length ? Math.round(mins[Math.floor(mins.length / 2)]) : null,
      respondedIn30Days: mins.length,
      unanswered: rows.filter((r) => r.status === "NEW" && !r.firstResponseAt).length,
    },
  };
});

/** Follow-ups due today (and overdue), with the follow-up tasks for abandoned checkouts. */
export const dueToday = defineOp({ perm: "crm.read" }, async ({ db }) => {
  const p = await loadProperty(db, await currentPropertyId(db));
  const today = todayLocal(p.timezone);
  const end = zonedToInstant(addDays(today, 1), "00:00", p.timezone);
  return db.enquiry.findMany({
    where: { status: { in: [...OPEN] }, nextFollowUpAt: { lt: end } },
    select: { id: true, name: true, phoneE164: true, status: true, sourceDetail: true, nextFollowUpAt: true, checkIn: true, checkOut: true, assignee: { select: { displayName: true } } },
    orderBy: { nextFollowUpAt: "asc" },
  });
});

// ── capture by staff ────────────────────────────────────────────────────────

export const QuickAddInput = z.object({
  phone: z.string().trim().min(8, "Phone number").max(30),
  name: z.string().trim().max(120).optional().or(z.literal("")),
  channel: z.enum(["PHONE", "WHATSAPP", "INSTAGRAM", "EMAIL", "WALK_IN", "REFERRAL", "OTA", "WEBSITE"]).default("PHONE"),
  checkIn: date.optional().or(z.literal("")),
  checkOut: date.optional().or(z.literal("")),
  flexible: z.coerce.boolean().default(false),
  adults: z.coerce.number().int().min(0).max(500).optional(),
  children: z.coerce.number().int().min(0).max(200).optional(),
  queryType: z.enum(["STAY", "EVENT", "CORPORATE", "PARTY", "OTHER"]).default("STAY"),
  budgetPaise: z.coerce.number().int().min(0).optional(),
  occasion: z.string().trim().max(80).optional().or(z.literal("")),
  notes: z.string().trim().max(2000).optional().or(z.literal("")),
  assignee: z.string().max(40).optional(), // membership id; default me
  email: z.string().trim().toLowerCase().email().max(160).optional().or(z.literal("")),
}).refine((v) => !v.checkIn || !v.checkOut || v.checkOut > v.checkIn, { path: ["checkOut"], message: "Check-out after check-in" });

/**
 * A call or DM, logged in seconds: only the phone is required. Staff are already talking to
 * them, so the query starts as Contacted (response time 0).
 */
export const quickAddQuery = defineOp({ perm: "crm.manage" }, async ({ db, actor }, raw: z.input<typeof QuickAddInput>) => {
  const a = staff(actor);
  const v = QuickAddInput.parse(raw);
  const phone = toE164(v.phone);
  if (!phone) throw new InvalidRequest("That phone number doesn't look right");
  const propertyId = await currentPropertyId(db);
  const existing = await db.enquiry.findFirst({ where: { phoneE164: phone, status: { in: [...OPEN] } }, select: { id: true, name: true } });
  const name = v.name || existing?.name || "Guest";
  const contactId = await contactFor(db, a, { phone, name, email: v.email || null, channel: v.channel, propertyId });
  const now = new Date();
  const assignee = v.assignee && v.assignee !== "me" ? v.assignee : a.membershipId;
  const e = await db.enquiry.create({
    data: {
      organizationId: a.organizationId, propertyId, contactId, channel: v.channel, sourceDetail: "quick_add", name, phoneE164: phone, email: v.email || null,
      checkIn: v.checkIn ? new Date(`${v.checkIn}T00:00:00Z`) : null, checkOut: v.checkOut ? new Date(`${v.checkOut}T00:00:00Z`) : null, flexibleDates: v.flexible || !v.checkIn,
      adults: v.adults ?? null, childAges: Array.from({ length: v.children ?? 0 }, () => 8), queryType: v.queryType, budgetPaise: v.budgetPaise || null,
      occasion: v.occasion || null, message: v.notes || null, status: "CONTACTED", firstResponseAt: now, assigneeMembershipId: assignee, createdByMembershipId: a.membershipId,
    },
    select: { id: true },
  });
  await audit(db, actor, { action: "crm.query_added", entityType: "Enquiry", entityId: e.id, propertyId, after: { channel: v.channel, queryType: v.queryType, duplicateOf: existing?.id ?? null } });
  return { id: e.id, alsoOpen: existing?.id ?? null };
});

export const QueryEdit = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  email: z.string().trim().toLowerCase().email().max(160).optional().or(z.literal("")),
  checkIn: date.optional().or(z.literal("")),
  checkOut: date.optional().or(z.literal("")),
  flexible: z.coerce.boolean().optional(),
  adults: z.coerce.number().int().min(0).max(500).optional(),
  children: z.coerce.number().int().min(0).max(200).optional(),
  queryType: z.enum(["STAY", "EVENT", "CORPORATE", "PARTY", "OTHER"]).optional(),
  budgetPaise: z.coerce.number().int().min(0).optional(),
  occasion: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(2000).optional(),
  assignee: z.string().max(40).optional(),
});

export const updateQuery = defineOp({ perm: "crm.manage" }, async ({ db, actor }, id: string, raw: z.input<typeof QueryEdit>) => {
  const q = await findQuery(db, id);
  const v = QueryEdit.parse(raw);
  if (v.checkIn && v.checkOut && v.checkOut <= v.checkIn) throw new InvalidRequest("Check-out after check-in");
  const data = {
    ...(v.name !== undefined ? { name: v.name } : {}),
    ...(v.email !== undefined ? { email: v.email || null } : {}),
    ...(v.checkIn !== undefined ? { checkIn: v.checkIn ? new Date(`${v.checkIn}T00:00:00Z`) : null } : {}),
    ...(v.checkOut !== undefined ? { checkOut: v.checkOut ? new Date(`${v.checkOut}T00:00:00Z`) : null } : {}),
    ...(v.flexible !== undefined ? { flexibleDates: v.flexible } : {}),
    ...(v.adults !== undefined ? { adults: v.adults || null } : {}),
    ...(v.children !== undefined ? { childAges: Array.from({ length: v.children }, () => 8) } : {}),
    ...(v.queryType ? { queryType: v.queryType } : {}),
    ...(v.budgetPaise !== undefined ? { budgetPaise: v.budgetPaise || null } : {}),
    ...(v.occasion !== undefined ? { occasion: v.occasion || null } : {}),
    ...(v.notes !== undefined ? { message: v.notes || null } : {}),
    ...(v.assignee !== undefined ? { assigneeMembershipId: v.assignee || null } : {}),
  };
  await db.enquiry.update({ where: { id }, data, select: { id: true } });
  await audit(db, actor, { action: "crm.query_updated", entityType: "Enquiry", entityId: id, propertyId: q.propertyId ?? undefined, after: data });
});

/** Moves a query along the pipeline. Lost needs a reason; Converted happens when a booking confirms. */
export const moveQuery = defineOp({ perm: "crm.manage" }, async ({ db, actor }, id: string, stage: Stage, lostReason?: string) => {
  const q = await findQuery(db, id);
  if (!STAGES.includes(stage)) throw new InvalidRequest("Unknown stage");
  if (stage === "WON") {
    const linked = await db.booking.findFirst({ where: { enquiryId: id, status: { in: ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN", "CHECKED_OUT", "CLOSED"] } }, select: { code: true } });
    if (!linked) throw new InvalidRequest("A query becomes Converted when its booking is confirmed. Use “Convert to booking”.");
  }
  if (stage === "LOST" && (lostReason ?? "").trim().length < 3) throw new InvalidRequest("Say why it was lost");
  const now = new Date();
  await db.enquiry.update({
    where: { id },
    data: {
      status: stage,
      ...(stage === "LOST" ? { lostReason: lostReason!.trim(), lostAt: now, nextFollowUpAt: null } : { lostReason: null, lostAt: null }),
      ...(stage === "WON" ? { wonAt: now, nextFollowUpAt: null } : {}),
      ...(stage === "QUOTED" ? { quotedAt: now } : {}),
      ...(stage !== "NEW" && !q.firstResponseAt ? { firstResponseAt: now } : {}),
    },
    select: { id: true },
  });
  if (stage === "LOST" || stage === "WON") await db.task.updateMany({ where: { enquiryId: id, state: { notIn: ["APPROVED", "CANCELLED", "SUBMITTED"] } }, data: { state: "CANCELLED" } });
  await audit(db, actor, { action: "crm.query_stage", entityType: "Enquiry", entityId: id, propertyId: q.propertyId ?? undefined, before: { status: q.status }, after: { status: stage, lostReason: lostReason ?? null } });
});

/** "Called them" / "Messaged them": counts as the first response. */
export const logContact = defineOp({ perm: "crm.manage" }, async ({ db, actor }, id: string, how: "call" | "whatsapp" | "email", note?: string) => {
  const a = staff(actor);
  const q = await findQuery(db, id);
  const now = new Date();
  await db.enquiry.update({ where: { id }, data: { ...(q.firstResponseAt ? {} : { firstResponseAt: now }), ...(q.status === "NEW" ? { status: "CONTACTED" } : {}) }, select: { id: true } });
  await db.message.create({
    data: { organizationId: a.organizationId, propertyId: q.propertyId, contactId: q.contactId, enquiryId: id, channel: how === "email" ? "EMAIL" : how === "whatsapp" ? "WHATSAPP" : "IN_APP", direction: "OUTBOUND", body: `${how === "call" ? "Called" : how === "whatsapp" ? "WhatsApp" : "Email"}${note ? `: ${note.slice(0, 1000)}` : ""}`, state: "SENT", sentByMembershipId: a.membershipId },
    select: { id: true },
  });
});

/** Reminder to follow up (also a task on the manager's board). */
export const setFollowUp = defineOp({ perm: "crm.manage" }, async ({ db, actor }, id: string, at: Date | null, note?: string) => {
  const a = staff(actor);
  const q = await findQuery(db, id);
  await db.enquiry.update({ where: { id }, data: { nextFollowUpAt: at, followUpAlertedAt: null }, select: { id: true } });
  await db.task.updateMany({ where: { enquiryId: id, kind: "FOLLOW_UP", state: { notIn: ["APPROVED", "CANCELLED", "SUBMITTED"] } }, data: { state: "CANCELLED" } });
  if (at && q.propertyId) {
    const who = await db.enquiry.findUniqueOrThrow({ where: { id }, select: { assigneeMembershipId: true, name: true } });
    await db.task.create({
      data: {
        organizationId: a.organizationId, propertyId: q.propertyId, kind: "FOLLOW_UP", title: `Follow up: ${who.name}${note ? ` — ${note.slice(0, 80)}` : ""}`, priority: "NORMAL",
        assigneeMembershipId: who.assigneeMembershipId, assigneeRole: who.assigneeMembershipId ? null : "MANAGER", originalDueAt: at, dueAt: at, enquiryId: id, state: who.assigneeMembershipId ? "ASSIGNED" : "SCHEDULED",
      },
      select: { id: true },
    });
  }
});

// ── detail ──────────────────────────────────────────────────────────────────

export const queryDetail = defineOp({ perm: "crm.read" }, async ({ db, actor }, id: string) => {
  const a = staff(actor);
  const q = await db.enquiry.findUnique({
    where: { id },
    select: {
      id: true, name: true, phoneE164: true, email: true, channel: true, sourceDetail: true, status: true, queryType: true, eventType: true, occasion: true, productInterest: true,
      checkIn: true, checkOut: true, flexibleDates: true, adults: true, childAges: true, budgetPaise: true, message: true, nextFollowUpAt: true, lostReason: true,
      createdAt: true, firstResponseAt: true, quotedAt: true, wonAt: true, lostAt: true, utm: true, contactId: true, abandonedBookingId: true, propertyId: true,
      assignee: { select: { id: true, displayName: true } },
      enquiryDates: { select: { startDate: true, endDate: true, isPrimary: true } },
    },
  });
  if (!q) throw new NotFound("Query not found");
  const quotes = a.permissions.has("folio.read")
    ? await db.quote.findMany({ where: { enquiryId: id }, select: { id: true, status: true, totalPaise: true, validUntil: true, createdAt: true, adults: true, childAges: true, inputs: true, acceptedAt: true }, orderBy: { createdAt: "desc" } })
    : [];
  const bookings = await db.booking.findMany({ where: { OR: [{ enquiryId: id }, ...(q.abandonedBookingId ? [{ id: q.abandonedBookingId }] : [])] }, select: { id: true, code: true, status: true, checkInDate: true, checkOutDate: true, holdExpiresAt: true }, orderBy: { createdAt: "desc" } });
  const messages = await db.message.findMany({ where: { enquiryId: id }, select: { id: true, createdAt: true, channel: true, direction: true, body: true, sentByMembershipId: true }, orderBy: { createdAt: "desc" }, take: 30 });
  const tasks = await db.task.findMany({ where: { enquiryId: id }, select: { id: true, title: true, state: true, dueAt: true }, orderBy: { dueAt: "desc" }, take: 10 });
  const stays = q.contactId ? (await repeatCounts(db, [q.contactId])).get(q.contactId) ?? 0 : 0;
  const staffList = await db.membership.findMany({ where: { status: "ACTIVE", role: { baseRole: { in: ["OWNER_ADMIN", "MANAGER"] } } }, select: { id: true, displayName: true }, orderBy: { displayName: "asc" } });
  return {
    ...q, stage: stageOf(q.status), checkIn: iso(q.checkIn), checkOut: iso(q.checkOut), stays,
    quotes: quotes.map((x) => {
      const i = (x.inputs as { input?: { checkIn?: string; checkOut?: string }; config?: { unit?: { name?: string } } }) ?? {};
      return { id: x.id, status: x.status, totalPaise: x.totalPaise, validUntil: x.validUntil, createdAt: x.createdAt, adults: x.adults, childAges: x.childAges, unit: i.config?.unit?.name ?? "—", checkIn: i.input?.checkIn ?? null, checkOut: i.input?.checkOut ?? null, accepted: !!x.acceptedAt };
    }),
    bookings: bookings.map((b) => ({ ...b, checkIn: iso(b.checkInDate), checkOut: iso(b.checkOutDate) })),
    messages, tasks, staff: staffList,
    canQuote: a.permissions.has("booking.manage") && a.permissions.has("pricing.read"),
  };
});

/** Free homes and their prices for the query's dates and party (same engine as the website). */
export const queryAvailability = defineOp({ perm: ["crm.read", "inventory.read"], all: true }, async ({ db }, id: string, override?: { checkIn: string; checkOut: string; adults: number; children: number }) => {
  const q = await db.enquiry.findUnique({ where: { id }, select: { checkIn: true, checkOut: true, adults: true, childAges: true, contactId: true, phoneE164: true } });
  if (!q) throw new NotFound("Query not found");
  const ci = override?.checkIn ?? iso(q.checkIn);
  const co = override?.checkOut ?? iso(q.checkOut);
  if (!ci || !co) throw new InvalidRequest("Add the dates first (or pick some for a flexible query)");
  assertDate(ci); assertDate(co);
  if (co <= ci) throw new InvalidRequest("Check-out after check-in");
  const adults = Math.max(1, override?.adults ?? q.adults ?? 2);
  const childAges = override ? Array.from({ length: override.children }, () => 8) : q.childAges;
  const propertyId = await currentPropertyId(db);
  const contactId = q.contactId ?? (q.phoneE164 ? (await db.contact.findFirst({ where: { phoneE164: q.phoneE164, mergedIntoId: null }, select: { id: true } }))?.id : null) ?? null;
  const found = await searchAvailability(db, { propertyId, window: { checkIn: ci, checkOut: co }, guests: adults + childAges.length });
  const out = [];
  for (const r of found) {
    let price: { totalPaise: number; bookable: boolean; repeat: string | null; note: string | null } | null = null;
    if (r.available) {
      try {
        const { quote } = await priceStay(db, { propertyId, unitId: r.unitId, channel: "DIRECT", checkIn: ci, checkOut: co, adults, childAges, contactId, actor: "manager" });
        price = { totalPaise: quote.totalPaise, bookable: quote.bookable, repeat: quote.rulesApplied.find((x) => x.code === "REPEAT_GUEST")?.label ?? null, note: quote.restrictions.map((x) => x.message).join("; ") || null };
      } catch (err) { price = { totalPaise: 0, bookable: false, repeat: null, note: err instanceof Error ? err.message : "Can't price" }; }
    }
    out.push({ unitId: r.unitId, name: r.name, maxOccupancy: r.maxOccupancy, available: r.available, conflicts: r.conflicts.map((c) => c.bookingCode ?? c.source ?? "blocked"), price });
  }
  return { checkIn: ci, checkOut: co, nights: nightsBetween(ci, co), adults, children: childAges.length, homes: out };
});

// ── quote ───────────────────────────────────────────────────────────────────

export const SendQuoteInput = z.object({
  unitId: z.string().uuid(),
  checkIn: date, checkOut: date,
  adults: z.coerce.number().int().min(1).max(60),
  children: z.coerce.number().int().min(0).max(20).default(0),
  mealPlan: z.string().trim().max(10).optional().or(z.literal("")),
  addOns: z.array(z.object({ addOnId: z.string().uuid(), quantity: z.coerce.number().int().min(1).max(20) })).max(20).default([]),
  discountPaise: z.coerce.number().int().min(0).default(0),
  discountReason: z.string().trim().max(300).optional(),
  /** Hold the dates and include a pay-now link (advance or full). Otherwise a price only. */
  hold: z.coerce.boolean().default(true),
  plan: z.enum(["ADVANCE", "FULL"]).default("ADVANCE"),
  channels: z.array(z.enum(["WHATSAPP", "EMAIL"])).min(1, "Send by WhatsApp or email").default(["WHATSAPP", "EMAIL"]),
  email: z.string().trim().toLowerCase().email().optional().or(z.literal("")),
  validDays: z.coerce.number().int().min(1).max(14).default(3),
}).refine((v) => v.checkOut > v.checkIn, { path: ["checkOut"], message: "Check-out after check-in" })
  .refine((v) => !v.discountPaise || (v.discountReason ?? "").length >= 3, { path: ["discountReason"], message: "Give a reason for the discount" });

/**
 * Sends a quote priced by the engine, stored with the query. With "hold", the dates are held
 * (24 h) as a booking with a Razorpay pay-now link; paying confirms it and converts the query.
 */
export const sendQuote = defineOp({ perm: ["crm.manage", "booking.manage"], all: true }, async ({ db, actor }, id: string, raw: z.input<typeof SendQuoteInput>) => {
  const a = staff(actor);
  const q = await findQuery(db, id);
  const v = SendQuoteInput.parse(raw);
  if (!q.phoneE164) throw new InvalidRequest("Add the guest's phone number first");
  const now = new Date();
  const email = v.email || q.email || null;
  if (v.channels.includes("EMAIL") && v.channels.length === 1 && !email) throw new InvalidRequest("Add an email address, or send by WhatsApp");
  const childAges = Array.from({ length: v.children }, () => 8);
  let quoteId: string;
  let payLink: string | null = null;
  let payAmount: number | null = null;
  let code: string | null = null;
  if (v.hold) {
    const r = await createOfflineBooking.as(a, {
      stay: { unitId: v.unitId, checkIn: v.checkIn, checkOut: v.checkOut, adults: v.adults, childAges, mealPlan: v.mealPlan || undefined, addOns: v.addOns, discountPaise: v.discountPaise, discountReason: v.discountReason, bookingType: "PHONE" },
      guest: { name: q.name, phone: q.phoneE164, email: email ?? "" }, enquiryId: id, payment: { mode: "link", plan: v.plan },
    });
    const b = await db.booking.findUniqueOrThrow({ where: { id: r.bookingId }, select: { quoteId: true, contactId: true } });
    quoteId = b.quoteId!;
    payLink = r.paymentLink;
    payAmount = r.requiredPaise;
    code = r.code;
    await db.enquiry.update({ where: { id }, data: { contactId: b.contactId }, select: { id: true } });
  } else {
    const propertyId = await currentPropertyId(db);
    const contactId = q.contactId ?? (await contactFor(db, a, { phone: q.phoneE164, name: q.name, email, channel: "PHONE", propertyId }));
    const priced = await priceStay(db, {
      propertyId, unitId: v.unitId, channel: "DIRECT", checkIn: v.checkIn, checkOut: v.checkOut, adults: v.adults, childAges, mealPlanCode: v.mealPlan || null, addOns: v.addOns, contactId,
      manualAdjustment: v.discountPaise ? { amountPaise: -v.discountPaise, reason: v.discountReason ?? "" } : null, overrideReason: v.discountReason || null,
      actor: a.baseRole === "OWNER_ADMIN" ? "owner" : "manager",
    });
    const saved = await saveQuote(db, priced, { accept: false, contactId, createdByMembershipId: a.membershipId, validUntil: new Date(now.getTime() + v.validDays * 86_400_000) });
    quoteId = saved.quoteId;
    await db.quote.update({ where: { id: quoteId }, data: { status: "SENT", enquiryId: id }, select: { id: true } });
    if (!q.contactId) await db.enquiry.update({ where: { id }, data: { contactId }, select: { id: true } });
  }
  if (email && email !== q.email) await db.enquiry.update({ where: { id }, data: { email }, select: { id: true } });
  await db.enquiry.update({ where: { id }, data: { status: "QUOTED", quotedAt: now, ...(q.firstResponseAt ? {} : { firstResponseAt: now }) }, select: { id: true } });
  await emit(db, {
    type: "quote.sent", organizationId: q.organizationId, propertyId: q.propertyId ?? (await currentPropertyId(db)), enquiryId: id, contactId: q.contactId,
    data: { quoteId, payLink, payAmountPaise: payAmount, channels: v.channels, email }, dedupeKey: `quote.sent:${quoteId}`,
  });
  await audit(db, actor, { action: "crm.quote_sent", entityType: "Enquiry", entityId: id, propertyId: q.propertyId ?? undefined, after: { quoteId, hold: v.hold, booking: code, channels: v.channels } });
  return { quoteId, bookingCode: code, payLink };
});

/** Everything the new-booking form needs to convert this query. */
export const conversionPrefill = defineOp({ perm: ["crm.read", "booking.manage"], all: true }, async ({ db }, id: string) => {
  const q = await db.enquiry.findUnique({ where: { id }, select: { id: true, name: true, phoneE164: true, email: true, channel: true, queryType: true, checkIn: true, checkOut: true, adults: true, childAges: true, occasion: true, message: true, status: true } });
  if (!q) throw new NotFound("Query not found");
  const bookingType = q.queryType === "CORPORATE" ? "CORPORATE" : q.channel === "WHATSAPP" ? "WHATSAPP" : q.channel === "WALK_IN" ? "WALK_IN" : q.channel === "REFERRAL" ? "REFERRAL" : q.channel === "OTA" ? "OTA" : "PHONE";
  return {
    enquiryId: q.id, bookingType: bookingType as "PHONE", name: q.name, phone: q.phoneE164 ?? "", email: q.email ?? "", checkIn: iso(q.checkIn), checkOut: iso(q.checkOut),
    adults: q.adults ?? 2, childAges: q.childAges, occasion: q.occasion ?? "", requests: q.message ?? "", closed: q.status === "WON" || q.status === "LOST",
  };
});
