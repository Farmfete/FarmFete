import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { StaffActor } from "@/lib/access/actor";
import { audit } from "@/lib/audit";
import type { Db } from "@/lib/db/scoped";
import { addDays, todayLocal } from "@/lib/format/dates";
import { toE164 } from "@/lib/format/phone";
import { InvalidRequest, loadProperty } from "@/server/availability/engine";
import { currentPropertyId } from "@/server/availability/ops";
import { clientStats, statsFor, STAYED, type ClientStats } from "./stats";

/**
 * Client records: one profile per phone, with tags, dates to remember, notes, ID documents,
 * marketing opt-in and numbers computed from bookings and payments. Lists for win-back,
 * birthdays and anniversaries, and top guests. Merging duplicates and the CSV export are the
 * Owner's, and both are audit-logged.
 */

export const TAGS = ["VIP", "corporate", "family", "party", "blacklist"] as const;

const staff = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as StaffActor;
};
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const name = (c: { firstName: string; lastName: string | null }) => `${c.firstName} ${c.lastName ?? ""}`.trim();
const CONTACT = { id: true, firstName: true, lastName: true, phoneE164: true, email: true, city: true, companyName: true, tags: true, birthday: true, anniversary: true, isBlocked: true, createdAt: true } as const;

async function today(db: Db) {
  return todayLocal((await loadProperty(db, await currentPropertyId(db))).timezone);
}

/** Next occurrence (this year or next) of a birthday/anniversary, as YYYY-MM-DD. */
export function nextOccurrence(d: Date, from: string) {
  const md = d.toISOString().slice(5, 10);
  const year = Number(from.slice(0, 4));
  const thisYear = md === "02-29" && year % 4 !== 0 ? `${year}-02-28` : `${year}-${md}`;
  return thisYear >= from ? thisYear : `${year + 1}-${md === "02-29" ? "02-28" : md}`;
}

// ── lists ───────────────────────────────────────────────────────────────────

export const ClientFilter = z.object({
  list: z.enum(["all", "guests", "winback", "dates", "top", "blacklist"]).default("guests"),
  q: z.string().trim().max(80).optional(),
  tag: z.string().max(20).optional(),
  months: z.coerce.number().int().min(1).max(36).default(6),
  days: z.coerce.number().int().min(1).max(120).default(30),
  page: z.coerce.number().int().min(1).max(500).default(1),
});

export type ClientRow = {
  id: string; name: string; phone: string | null; email: string | null; city: string | null; company: string | null; tags: string[]; blocked: boolean;
  stats: ClientStats; upcomingDate: { kind: "birthday" | "anniversary"; date: string } | null;
};

/**
 * Clients and the working lists: guests (stayed at least once), win-back (no stay in N months),
 * birthdays and anniversaries in the next N days, top guests (lifetime revenue), blacklist.
 */
export const clientList = defineOp({ perm: "crm.read" }, async ({ db, actor }, raw: z.input<typeof ClientFilter> = {}) => {
  const a = staff(actor);
  const f = ClientFilter.parse(raw);
  const t = await today(db);
  const money = a.permissions.has("payment.read");
  const phone = f.q ? toE164(f.q) : null;
  const contacts = await db.contact.findMany({
    where: {
      mergedIntoId: null, deletedAt: null,
      ...(f.list === "blacklist" ? { OR: [{ isBlocked: true }, { tags: { has: "blacklist" } }] } : {}),
      ...(f.list === "dates" ? { OR: [{ birthday: { not: null } }, { anniversary: { not: null } }] } : {}),
      ...(f.tag ? { tags: { has: f.tag } } : {}),
      ...(f.q ? { OR: [{ firstName: { contains: f.q, mode: "insensitive" as const } }, { lastName: { contains: f.q, mode: "insensitive" as const } }, { email: { contains: f.q.toLowerCase() } }, { companyName: { contains: f.q, mode: "insensitive" as const } }, { city: { contains: f.q, mode: "insensitive" as const } }, { phoneE164: phone ?? { contains: f.q.replace(/\D/g, "") || "~" } }] } : {}),
    },
    select: CONTACT,
    orderBy: { createdAt: "desc" },
    take: 5000,
  });
  const stats = await clientStats(db, { contactIds: contacts.map((c) => c.id), money, today: t });
  const cutoff = addDays(t, -Math.round(f.months * 30.4));
  let rows: ClientRow[] = contacts.map((c) => {
    const s = statsFor(stats, c.id);
    const b = c.birthday ? nextOccurrence(c.birthday, t) : null;
    const an = c.anniversary ? nextOccurrence(c.anniversary, t) : null;
    const upcoming = b && (!an || b <= an) ? { kind: "birthday" as const, date: b } : an ? { kind: "anniversary" as const, date: an } : null;
    return { id: c.id, name: name(c), phone: c.phoneE164, email: c.email, city: c.city, company: c.companyName, tags: c.tags, blocked: c.isBlocked, stats: s, upcomingDate: upcoming };
  });
  if (f.list === "guests") rows = rows.filter((r) => r.stats.stays > 0);
  if (f.list === "winback") rows = rows.filter((r) => r.stats.stays > 0 && !r.stats.nextStay && (r.stats.lastStay ?? "") < cutoff && !r.blocked).sort((x, y) => (y.stats.lastStay ?? "").localeCompare(x.stats.lastStay ?? ""));
  if (f.list === "dates") rows = rows.filter((r) => r.upcomingDate && r.upcomingDate.date <= addDays(t, f.days)).sort((x, y) => x.upcomingDate!.date.localeCompare(y.upcomingDate!.date));
  if (f.list === "top") rows = rows.filter((r) => r.stats.stays > 0).sort((x, y) => (y.stats.revenuePaise ?? 0) - (x.stats.revenuePaise ?? 0) || y.stats.nights - x.stats.nights).slice(0, 50);
  const take = 50;
  return { rows: rows.slice((f.page - 1) * take, f.page * take), total: rows.length, page: f.page, pages: Math.max(1, Math.ceil(rows.length / take)), today: t, money, canExport: a.permissions.has("export.manage"), canMerge: a.baseRole === "OWNER_ADMIN" };
});

// ── profile ─────────────────────────────────────────────────────────────────

export const clientProfile = defineOp({ perm: "crm.read" }, async ({ db, actor }, id: string) => {
  const a = staff(actor);
  const c = await db.contact.findUnique({
    where: { id },
    select: { ...CONTACT, gstin: true, language: true, country: true, isForeignNational: true, blockedReason: true, source: true, mergedIntoId: true, authUserId: true },
  });
  if (!c) throw new NotFound("Client not found");
  if (c.mergedIntoId) return { mergedInto: c.mergedIntoId } as const;
  const t = await today(db);
  const money = a.permissions.has("payment.read");
  const stats = statsFor(await clientStats(db, { contactIds: [id], money, today: t }), id);
  const bookings = await db.booking.findMany({
    where: { contactId: id },
    select: { id: true, code: true, status: true, source: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true, occasion: true, ...(money ? { balanceDuePaise: true } : {}), quote: { select: { totalPaise: true } }, bookingUnits: { select: { unit: { select: { name: true } } } } },
    orderBy: { checkInDate: "desc" },
  });
  const queries = await db.enquiry.findMany({ where: { contactId: id }, select: { id: true, status: true, sourceDetail: true, createdAt: true, checkIn: true, checkOut: true, lostReason: true }, orderBy: { createdAt: "desc" }, take: 20 });
  const notes = await db.contactNote.findMany({ where: { contactId: id }, select: { id: true, body: true, isPinned: true, createdAt: true, bookingId: true, author: { select: { displayName: true } } }, orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }] });
  const consents = await db.contactConsent.findMany({ where: { contactId: id }, select: { purpose: true, state: true, capturedAt: true, source: true }, orderBy: { capturedAt: "desc" } });
  const latest = (p: string) => consents.find((x) => x.purpose === p)?.state ?? "UNKNOWN";
  const ids = a.permissions.has("guestid.read")
    ? await db.guestIdDocument.findMany({ where: { bookingGuest: { booking: { contactId: id } }, deletedAt: null }, select: { id: true, idType: true, idLast4: true, deleteDueAt: true, bookingGuest: { select: { fullName: true, booking: { select: { code: true } } } } }, orderBy: { createdAt: "desc" } })
    : null;
  const reviews = await db.review.findMany({ where: { OR: [{ contactId: id }, { bookingId: { in: bookings.map((b) => b.id) } }] }, select: { id: true, rating: true, body: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 10 });
  const dupes = a.baseRole === "OWNER_ADMIN" ? await duplicatesOf(db, { id, firstName: c.firstName, lastName: c.lastName, email: c.email, phoneE164: c.phoneE164, city: c.city }) : [];
  return {
    contact: { ...c, birthday: iso(c.birthday), anniversary: iso(c.anniversary), name: name(c), hasLogin: !!c.authUserId },
    stats, bookings: bookings.map((b) => ({ ...b, checkIn: iso(b.checkInDate)!, checkOut: iso(b.checkOutDate)! })), queries, notes, reviews, idDocuments: ids,
    marketing: { whatsapp: latest("MARKETING_WHATSAPP"), email: latest("MARKETING_EMAIL") },
    duplicates: dupes, today: t, money, canEdit: a.permissions.has("crm.manage"), canMerge: a.baseRole === "OWNER_ADMIN",
  };
});

export const ClientEdit = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().max(80).optional().or(z.literal("")),
  email: z.string().trim().toLowerCase().email().max(160).optional().or(z.literal("")),
  city: z.string().trim().max(80).optional().or(z.literal("")),
  companyName: z.string().trim().max(160).optional().or(z.literal("")),
  gstin: z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "That GSTIN doesn't look right").optional().or(z.literal("")),
  birthday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  anniversary: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  tags: z.array(z.string().trim().min(1).max(20)).max(12).default([]),
  blockedReason: z.string().trim().max(300).optional().or(z.literal("")),
});

/** Profile details and tags. "blacklist" blocks the guest (a reason is required) and shows a warning on their bookings. */
export const updateClient = defineOp({ perm: "crm.manage" }, async ({ db, actor }, id: string, raw: z.input<typeof ClientEdit>) => {
  const v = ClientEdit.parse(raw);
  const before = await db.contact.findUnique({ where: { id }, select: { ...CONTACT, gstin: true, blockedReason: true, mergedIntoId: true } });
  if (!before || before.mergedIntoId) throw new NotFound("Client not found");
  const tags = [...new Set(v.tags.map((t) => (TAGS as readonly string[]).find((x) => x.toLowerCase() === t.toLowerCase()) ?? t))];
  const blocked = tags.includes("blacklist");
  if (blocked && (v.blockedReason ?? before.blockedReason ?? "").trim().length < 3) throw new InvalidRequest("Say why this guest is blacklisted");
  if (v.email) {
    const clash = await db.contact.findFirst({ where: { email: v.email, id: { not: id }, mergedIntoId: null }, select: { id: true } });
    if (clash) throw new InvalidRequest("Another client has that email: merge the two profiles instead (Owner)");
  }
  const data = {
    firstName: v.firstName, lastName: v.lastName || null, email: v.email || null, city: v.city || null, companyName: v.companyName || null, gstin: v.gstin || null,
    birthday: v.birthday ? new Date(`${v.birthday}T00:00:00Z`) : null, anniversary: v.anniversary ? new Date(`${v.anniversary}T00:00:00Z`) : null,
    tags, isBlocked: blocked, blockedReason: blocked ? (v.blockedReason || before.blockedReason) : null,
  };
  await db.contact.update({ where: { id }, data, select: { id: true } });
  await audit(db, actor, { action: "crm.client_updated", entityType: "Contact", entityId: id, before: { tags: before.tags, isBlocked: before.isBlocked }, after: { ...data, birthday: v.birthday || null, anniversary: v.anniversary || null } });
});

/** Marketing opt-in / opt-out per channel, recorded with who and when (booking messages are unaffected). */
export const setMarketing = defineOp({ perm: "crm.manage" }, async ({ db, actor }, id: string, channel: "WHATSAPP" | "EMAIL", optIn: boolean) => {
  const a = staff(actor);
  const c = await db.contact.findUnique({ where: { id }, select: { id: true } });
  if (!c) throw new NotFound("Client not found");
  await db.contactConsent.create({ data: { organizationId: a.organizationId, contactId: id, purpose: channel === "WHATSAPP" ? "MARKETING_WHATSAPP" : "MARKETING_EMAIL", state: optIn ? "GRANTED" : "WITHDRAWN", source: `staff:${a.membershipId}`, capturedAt: new Date() } });
  await audit(db, actor, { action: "crm.marketing_consent", entityType: "Contact", entityId: id, after: { channel, optIn } });
});

export const addClientNote = defineOp({ perm: "crm.manage" }, async ({ db, actor }, id: string, body: string, pinned: boolean = false) => {
  const a = staff(actor);
  const text = body.trim();
  if (text.length < 2) throw new InvalidRequest("Write the note");
  await db.contactNote.create({ data: { organizationId: a.organizationId, contactId: id, body: text.slice(0, 4000), isPinned: pinned, authorMembershipId: a.membershipId }, select: { id: true } });
});

/** Prefill for "Rebook": same home, party, meal plan and add-ons; new dates chosen by staff. */
export const rebookPrefill = defineOp({ perm: ["booking.manage", "crm.read"], all: true }, async ({ db }, code: string) => {
  const b = await db.booking.findFirst({
    where: { code: code.toUpperCase() },
    select: { code: true, adults: true, childAges: true, occasion: true, specialRequests: true, channel: true, source: true, quote: { select: { inputs: true } }, bookingUnits: { select: { unitId: true, mealPlan: { select: { code: true } } } }, contact: { select: { firstName: true, lastName: true, phoneE164: true, email: true } } },
  });
  if (!b) throw new NotFound("Booking not found");
  const input = ((b.quote?.inputs ?? {}) as { input?: { pets?: number; addOns?: { addOnId: string; quantity: number }[] } }).input ?? {};
  return {
    from: b.code, unitId: b.bookingUnits[0]?.unitId ?? null, mealPlan: b.bookingUnits[0]?.mealPlan?.code ?? null, adults: b.adults, childAges: b.childAges, pets: input.pets ?? 0,
    addOns: input.addOns ?? [], name: name(b.contact), phone: b.contact.phoneE164 ?? "", email: b.contact.email ?? "", occasion: b.occasion ?? "", requests: b.specialRequests ?? "",
    bookingType: (b.source === "CHANNEL" ? "PHONE" : b.source === "WALK_IN" ? "WALK_IN" : b.source === "WHATSAPP" ? "WHATSAPP" : "PHONE") as "PHONE",
  };
});

// ── duplicates & merge (Owner) ──────────────────────────────────────────────

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-zऀ-ॿ]/g, "");
const last10 = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-10);

async function duplicatesOf(db: Db, c: { id: string; firstName: string; lastName: string | null; email: string | null; phoneE164: string | null; city: string | null }) {
  const or = [
    ...(c.email ? [{ email: c.email }] : []),
    ...(c.phoneE164 ? [{ phoneE164: { endsWith: last10(c.phoneE164) } }] : []),
    { firstName: { equals: c.firstName, mode: "insensitive" as const }, ...(c.lastName ? { lastName: { equals: c.lastName, mode: "insensitive" as const } } : {}) },
  ];
  const rows = await db.contact.findMany({ where: { id: { not: c.id }, mergedIntoId: null, deletedAt: null, OR: or }, select: { id: true, firstName: true, lastName: true, phoneE164: true, email: true, city: true }, take: 20 });
  return rows.map((r) => {
    const why = [
      c.email && r.email === c.email ? "same email" : null,
      c.phoneE164 && last10(r.phoneE164) === last10(c.phoneE164) ? "same phone" : null,
      norm(r.firstName + (r.lastName ?? "")) === norm(c.firstName + (c.lastName ?? "")) ? (r.city && c.city && norm(r.city) === norm(c.city) ? "same name and city" : "same name") : null,
    ].filter(Boolean) as string[];
    return { id: r.id, name: name(r), phone: r.phoneE164, email: r.email, city: r.city, why };
  }).filter((r) => r.why.length && !(r.why.length === 1 && r.why[0] === "same name" && !c.lastName));
}

/** Likely duplicates across all clients: same email, same last 10 phone digits, or same full name (and city). */
export const duplicateClients = defineOp({ perm: "crm.read" }, async ({ db, actor }) => {
  const a = staff(actor);
  if (a.baseRole !== "OWNER_ADMIN") throw new AccessDenied();
  const all = await db.contact.findMany({ where: { mergedIntoId: null, deletedAt: null }, select: { id: true, firstName: true, lastName: true, phoneE164: true, email: true, city: true, createdAt: true }, orderBy: { createdAt: "asc" } });
  const groups = new Map<string, typeof all>();
  const add = (k: string, c: (typeof all)[number]) => { const g = groups.get(k) ?? []; g.push(c); groups.set(k, g); };
  for (const c of all) {
    if (c.email) add(`e:${c.email.toLowerCase()}`, c);
    if (c.phoneE164) add(`p:${last10(c.phoneE164)}`, c);
    if (c.lastName) add(`n:${norm(c.firstName + c.lastName)}:${norm(c.city)}`, c);
  }
  const seen = new Set<string>();
  const out: { reason: string; clients: { id: string; name: string; phone: string | null; email: string | null; city: string | null }[] }[] = [];
  for (const [k, g] of groups) {
    if (g.length < 2) continue;
    const key = g.map((x) => x.id).sort().join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ reason: k.startsWith("e:") ? "Same email" : k.startsWith("p:") ? "Same phone" : "Same name and city", clients: g.map((x) => ({ id: x.id, name: name(x), phone: x.phoneE164, email: x.email, city: x.city })) });
  }
  return out;
});

/**
 * Merges `dropId` into `keepId` (Owner only): bookings, queries, quotes, notes, consents,
 * messages, receipts and reviews move to the kept profile; empty fields are filled from the
 * other; tags are combined; the guest login moves if the kept profile has none. The other
 * profile stays, marked as merged (its phone is freed). Audit-logged with what moved.
 */
export const mergeClients = defineOp({ perm: "crm.manage" }, async ({ db, actor }, keepId: string, dropId: string) => {
  const a = staff(actor);
  if (a.baseRole !== "OWNER_ADMIN") throw new AccessDenied();
  if (keepId === dropId) throw new InvalidRequest("Pick two different clients");
  const keep = await db.contact.findUnique({ where: { id: keepId } });
  const drop = await db.contact.findUnique({ where: { id: dropId } });
  if (!keep || !drop || keep.mergedIntoId || drop.mergedIntoId) throw new NotFound("Client not found");
  const moved = {
    bookings: (await db.booking.updateMany({ where: { contactId: dropId }, data: { contactId: keepId } })).count,
    queries: (await db.enquiry.updateMany({ where: { contactId: dropId }, data: { contactId: keepId } })).count,
    quotes: (await db.quote.updateMany({ where: { contactId: dropId }, data: { contactId: keepId } })).count,
    notes: (await db.contactNote.updateMany({ where: { contactId: dropId }, data: { contactId: keepId } })).count,
    consents: (await db.contactConsent.updateMany({ where: { contactId: dropId }, data: { contactId: keepId } })).count,
    messages: (await db.message.updateMany({ where: { contactId: dropId }, data: { contactId: keepId } })).count,
    receipts: (await db.receipt.updateMany({ where: { contactId: dropId }, data: { contactId: keepId } })).count,
    reviews: (await db.review.updateMany({ where: { contactId: dropId }, data: { contactId: keepId } })).count,
  };
  const login = !keep.authUserId && drop.authUserId ? drop.authUserId : null;
  await db.contact.update({
    where: { id: dropId },
    data: { mergedIntoId: keepId, phoneE164: null, email: null, authUserId: null, tags: [], originalRef: [drop.originalRef, drop.phoneE164 ? `phone:${drop.phoneE164}` : null, drop.email ? `email:${drop.email}` : null].filter(Boolean).join(" ") || null },
    select: { id: true },
  });
  await db.contact.update({
    where: { id: keepId },
    data: {
      phoneE164: keep.phoneE164 ?? drop.phoneE164, email: keep.email ?? drop.email, lastName: keep.lastName ?? drop.lastName, city: keep.city ?? drop.city, companyName: keep.companyName ?? drop.companyName,
      gstin: keep.gstin ?? drop.gstin, birthday: keep.birthday ?? drop.birthday, anniversary: keep.anniversary ?? drop.anniversary, tags: [...new Set([...keep.tags, ...drop.tags])],
      isBlocked: keep.isBlocked || drop.isBlocked, blockedReason: keep.blockedReason ?? drop.blockedReason, ...(login ? { authUserId: login } : {}),
    },
    select: { id: true },
  });
  if (drop.phoneE164 && keep.phoneE164 && drop.phoneE164 !== keep.phoneE164) {
    await db.contactNote.create({ data: { organizationId: a.organizationId, contactId: keepId, body: `Also reached on ${drop.phoneE164} (merged profile).`, isPinned: true, authorMembershipId: a.membershipId }, select: { id: true } });
  }
  await audit(db, actor, { action: "crm.clients_merged", entityType: "Contact", entityId: keepId, before: { dropped: { id: dropId, name: name(drop), phone: drop.phoneE164, email: drop.email } }, after: { moved, loginMoved: !!login } });
  return moved;
});

// ── export (Owner) ──────────────────────────────────────────────────────────

const csv = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // no formula injection in spreadsheets
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** All clients with their numbers, as CSV. Owner only; every export is logged. */
export const exportClients = defineOp({ perm: "export.manage" }, async ({ db, actor }) => {
  const a = staff(actor);
  if (a.baseRole !== "OWNER_ADMIN") throw new AccessDenied();
  const t = await today(db);
  const contacts = await db.contact.findMany({ where: { mergedIntoId: null, deletedAt: null }, select: { ...CONTACT, gstin: true }, orderBy: { createdAt: "asc" } });
  const stats = await clientStats(db, { contactIds: contacts.map((c) => c.id), money: true, today: t });
  const consents = await db.contactConsent.findMany({ where: { purpose: { in: ["MARKETING_WHATSAPP", "MARKETING_EMAIL"] } }, select: { contactId: true, purpose: true, state: true, capturedAt: true }, orderBy: { capturedAt: "asc" } });
  const latest = new Map<string, string>();
  for (const c of consents) latest.set(`${c.contactId}:${c.purpose}`, c.state);
  const head = ["name", "phone", "email", "city", "company", "gstin", "tags", "birthday", "anniversary", "stays", "nights", "lifetime_revenue_inr", "average_spend_inr", "last_stay", "cancellations", "dues_inr", "preferred_home", "usual_occasion", "average_rating", "whatsapp_marketing", "email_marketing", "blacklisted"];
  const rupees = (p: number | null) => (p === null ? "" : (p / 100).toFixed(2));
  const lines = [head.join(",")];
  for (const c of contacts) {
    const s = statsFor(stats, c.id);
    lines.push([name(c), c.phoneE164, c.email, c.city, c.companyName, c.gstin, c.tags.join(" "), iso(c.birthday), iso(c.anniversary), s.stays, s.nights, rupees(s.revenuePaise), rupees(s.averageSpendPaise), s.lastStay, s.cancellations, rupees(s.duesPaise), s.preferredUnit, s.usualOccasion, s.averageRating, latest.get(`${c.id}:MARKETING_WHATSAPP`) ?? "UNKNOWN", latest.get(`${c.id}:MARKETING_EMAIL`) ?? "UNKNOWN", c.isBlocked ? "yes" : ""].map(csv).join(","));
  }
  await audit(db, actor, { action: "crm.clients_exported", entityType: "Contact", entityId: a.membershipId, after: { rows: contacts.length, at: new Date().toISOString() } });
  return { filename: `farmfete-clients-${t}.csv`, body: `﻿${lines.join("\r\n")}\r\n` };
});

/** Repeat-guest numbers for a set of contacts (the badge). */
export { repeatCounts } from "./stats";
export const stayStatuses = STAYED;
