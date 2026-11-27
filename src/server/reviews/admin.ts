import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { StaffActor } from "@/lib/access/actor";
import { audit } from "@/lib/audit";
import type { Db } from "@/lib/db/scoped";
import { InvalidRequest } from "@/server/availability/engine";
import { currentPropertyId } from "@/server/availability/ops";
import { CATEGORIES, CATEGORY_LABEL, type Category } from "./core";
import { parseCsv } from "@/lib/csv";

/**
 * The Reviews panel: every review in one place (our own form and Google / Airbnb /
 * Booking.com, typed in or imported), replies, publishing on the website, issue tags, and the
 * numbers. Runs under the staff member's role: review.read / review.manage; publishing is
 * review.publish (Owner).
 */

export const SOURCES = { DIRECT: "FarmFete", GOOGLE: "Google", AIRBNB: "Airbnb", BOOKING_COM: "Booking.com", MAKEMYTRIP: "MakeMyTrip", OTHER: "Other" } as const;
export type Source = keyof typeof SOURCES;
export const SUGGESTED_TAGS = ["AC", "food delay", "food quality", "cleanliness", "noise", "water / hot water", "power", "Wi-Fi", "staff behaviour", "check-in delay", "mosquitoes", "pool", "value for money", "directions"] as const;

const staff = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as StaffActor;
};
const monthOf = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 7); // IST month

// ── list & detail ───────────────────────────────────────────────────────────

export const ReviewFilter = z.object({
  source: z.enum(["DIRECT", "GOOGLE", "AIRBNB", "BOOKING_COM", "MAKEMYTRIP", "OTHER"]).optional(),
  score: z.enum(["1", "2", "3", "4", "5", "low", "high"]).optional(),
  unitId: z.string().uuid().optional(),
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  tag: z.string().max(40).optional(),
  status: z.enum(["unreplied", "awaiting_publish", "published", "open_issue"]).optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});

export const reviewList = defineOp({ perm: "review.read" }, async ({ db, actor }, raw: z.input<typeof ReviewFilter> = {}) => {
  const a = staff(actor);
  const p = ReviewFilter.safeParse(raw);
  const f = p.success ? p.data : ReviewFilter.parse({}); // a hand-edited URL shows everything rather than an error
  const pid = await currentPropertyId(db);
  const g = await db.guestInfo.findUnique({ where: { propertyId: pid }, select: { reviewLowScore: true, reviewHighScore: true } });
  const low = g?.reviewLowScore ?? 3;
  const high = g?.reviewHighScore ?? 4;
  const monthRange = f.month ? { gte: new Date(new Date(`${f.month}-01T00:00:00+05:30`)), lt: new Date(new Date(`${f.month}-01T00:00:00+05:30`).setUTCMonth(new Date(`${f.month}-01T00:00:00+05:30`).getUTCMonth() + 1)) } : undefined;
  const where = {
    ...(f.source ? { source: f.source } : {}),
    ...(f.score === "low" ? { rating: { lte: low } } : f.score === "high" ? { rating: { gte: high } } : f.score ? { rating: Number(f.score) } : {}),
    ...(f.unitId ? { unitId: f.unitId } : {}),
    ...(monthRange ? { reviewedAt: monthRange } : {}),
    ...(f.tag ? { issueTags: { has: f.tag } } : {}),
    ...(f.status === "unreplied" ? { respondedAt: null } : f.status === "awaiting_publish" ? { publishState: "AWAITING_APPROVAL" as const } : f.status === "published" ? { publishState: "PUBLISHED" as const } : f.status === "open_issue" ? { rating: { lte: low }, state: { not: "RESOLVED" as const } } : {}),
    ...(f.q ? { OR: [{ body: { contains: f.q, mode: "insensitive" as const } }, { authorDisplayName: { contains: f.q, mode: "insensitive" as const } }] } : {}),
  };
  const take = 30;
  const total = await db.review.count({ where });
  const rows = await db.review.findMany({
    where, orderBy: { reviewedAt: "desc" }, skip: (f.page - 1) * take, take,
    select: {
      id: true, source: true, rating: true, nps: true, body: true, authorDisplayName: true, reviewedAt: true, publishState: true, publicationConsent: true, state: true, issueTags: true,
      responseBody: true, respondedAt: true, categoryRatings: true, mediaIds: true, externalUrl: true, contactId: true,
      unit: { select: { name: true } }, booking: { select: { code: true } },
      reviewStaffs: { select: { reason: true, membership: { select: { displayName: true } } } },
      _count: { select: { reviewNotes: true } },
    },
  });
  const units = await db.unit.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { sortOrder: "asc" } });
  const tags = await db.review.findMany({ where: { issueTags: { isEmpty: false } }, select: { issueTags: true } });
  return {
    rows, total, page: f.page, pages: Math.max(1, Math.ceil(total / take)), units, low, high,
    tags: [...new Set([...SUGGESTED_TAGS, ...tags.flatMap((t) => t.issueTags)])].sort((x, y) => x.localeCompare(y)),
    canPublish: a.permissions.has("review.publish"), canManage: a.permissions.has("review.manage"),
  };
});

export const reviewDetail = defineOp({ perm: "review.read" }, async ({ db, actor }, id: string) => {
  const a = staff(actor);
  const r = await db.review.findUnique({
    where: { id },
    select: {
      id: true, source: true, rating: true, nps: true, body: true, redactedBody: true, authorDisplayName: true, reviewedAt: true, publishState: true, publicationConsent: true, publishedAt: true,
      state: true, issueTags: true, responseBody: true, respondedAt: true, categoryRatings: true, mediaIds: true, externalUrl: true, externalId: true, contactId: true, bookingId: true,
      unit: { select: { id: true, name: true } }, booking: { select: { code: true, checkInDate: true, checkOutDate: true, channel: true } },
      improvementTask: { select: { id: true, title: true, state: true, dueAt: true } },
      reviewStaffs: { select: { reason: true, membership: { select: { id: true, displayName: true } } } },
      reviewNotes: { select: { id: true, body: true, createdAt: true, author: { select: { displayName: true } } }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!r) throw new NotFound("Review not found");
  const contact = r.contactId ? await db.contact.findUnique({ where: { id: r.contactId }, select: { id: true, firstName: true, lastName: true, phoneE164: true } }).catch(() => null) : null;
  return { ...r, contact, canPublish: a.permissions.has("review.publish"), canManage: a.permissions.has("review.manage"), suggestedTags: SUGGESTED_TAGS };
});

// ── actions ─────────────────────────────────────────────────────────────────

/** An internal note (team only). */
export const addReviewNote = defineOp({ perm: "review.manage" }, async ({ db, actor }, id: string, body: string) => {
  const a = staff(actor);
  const text = body.trim();
  if (text.length < 2) throw new InvalidRequest("Write the note");
  const r = await db.review.findUnique({ where: { id }, select: { propertyId: true } });
  if (!r) throw new NotFound("Review not found");
  await db.reviewNote.create({ data: { organizationId: a.organizationId, propertyId: r.propertyId, reviewId: id, body: text.slice(0, 4000), authorMembershipId: a.membershipId }, select: { id: true } });
  await db.review.updateMany({ where: { id, state: "NEW" }, data: { state: "TRIAGED" } });
});

/**
 * Public reply: shown under the review on our website. For Google / Airbnb / Booking.com
 * reviews it records what we posted there (the reply itself is posted on that platform).
 */
export const replyToReview = defineOp({ perm: "review.manage" }, async ({ db, actor }, id: string, body: string) => {
  const a = staff(actor);
  const text = body.trim();
  const r = await db.review.findUnique({ where: { id }, select: { propertyId: true, responseBody: true } });
  if (!r) throw new NotFound("Review not found");
  await db.review.update({
    where: { id },
    data: text ? { responseBody: text.slice(0, 2000), respondedAt: new Date(), respondedByMembershipId: a.membershipId } : { responseBody: null, respondedAt: null, respondedByMembershipId: null },
    select: { id: true },
  });
  await audit(db, actor, { action: text ? "review.replied" : "review.reply_removed", entityType: "Review", entityId: id, propertyId: r.propertyId, before: { reply: r.responseBody }, after: { reply: text || null } });
});

/**
 * Show / hide on our website. Only our own reviews whose guest agreed to publication;
 * platform reviews stay on their platform (their terms, the guest's consent).
 */
export const setReviewPublished = defineOp({ perm: "review.publish" }, async ({ db, actor }, id: string, publish: boolean) => {
  const a = staff(actor);
  const r = await db.review.findUnique({ where: { id }, select: { propertyId: true, source: true, publicationConsent: true, publishState: true } });
  if (!r) throw new NotFound("Review not found");
  if (publish && r.source !== "DIRECT") throw new InvalidRequest("Reviews from Google, Airbnb or Booking.com stay on that platform; only our own guests' reviews are shown on the website.");
  if (publish && !r.publicationConsent) throw new InvalidRequest("The guest didn't agree to show this review on the website.");
  await db.review.update({
    where: { id },
    data: publish ? { publishState: "PUBLISHED", publishedAt: new Date(), approvedByMembershipId: a.membershipId } : { publishState: r.publicationConsent ? "WITHDRAWN" : "NOT_ELIGIBLE", publishedAt: null },
    select: { id: true },
  });
  await audit(db, actor, { action: publish ? "review.published" : "review.unpublished", entityType: "Review", entityId: id, propertyId: r.propertyId, before: { publishState: r.publishState } });
});

export const setReviewTags = defineOp({ perm: "review.manage" }, async ({ db, actor }, id: string, tags: string[]) => {
  const clean = [...new Set(tags.map((t) => t.trim()).filter((t) => t.length >= 2 && t.length <= 40))].slice(0, 12);
  const r = await db.review.findUnique({ where: { id }, select: { propertyId: true, issueTags: true } });
  if (!r) throw new NotFound("Review not found");
  await db.review.update({ where: { id }, data: { issueTags: clean }, select: { id: true } });
  await audit(db, actor, { action: "review.tagged", entityType: "Review", entityId: id, propertyId: r.propertyId, before: { tags: r.issueTags }, after: { tags: clean } });
});

/** Mark a review's issue handled (closes its follow-up task). */
export const resolveReview = defineOp({ perm: "review.manage" }, async ({ db, actor }, id: string, note?: string) => {
  const a = staff(actor);
  const r = await db.review.findUnique({ where: { id }, select: { propertyId: true, improvementTaskId: true } });
  if (!r) throw new NotFound("Review not found");
  await db.review.update({ where: { id }, data: { state: "RESOLVED" }, select: { id: true } });
  if (r.improvementTaskId) await db.task.updateMany({ where: { id: r.improvementTaskId, state: { notIn: ["APPROVED", "CANCELLED"] } }, data: { state: "APPROVED", approvedAt: new Date(), verifierMembershipId: a.membershipId } });
  if (note?.trim()) await db.reviewNote.create({ data: { organizationId: a.organizationId, propertyId: r.propertyId, reviewId: id, body: `Resolved: ${note.trim().slice(0, 2000)}`, authorMembershipId: a.membershipId }, select: { id: true } });
  await audit(db, actor, { action: "review.resolved", entityType: "Review", entityId: id, propertyId: r.propertyId, reason: note });
});

// ── external reviews ────────────────────────────────────────────────────────

const stars = z.coerce.number().int().min(1).max(5);
export const ExternalInput = z.object({
  source: z.enum(["GOOGLE", "AIRBNB", "BOOKING_COM", "MAKEMYTRIP", "OTHER"]),
  rating: stars,
  author: z.string().trim().min(1).max(80),
  reviewedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  body: z.string().trim().max(5000).optional().or(z.literal("")),
  url: z.string().trim().url().max(500).optional().or(z.literal("")),
  externalId: z.string().trim().max(200).optional().or(z.literal("")),
  bookingCode: z.string().trim().max(20).optional().or(z.literal("")),
  unitId: z.string().uuid().optional().or(z.literal("")),
  categories: z.partialRecord(z.enum(CATEGORIES), stars).default({}),
  reply: z.string().trim().max(2000).optional().or(z.literal("")),
});

/** The id used to spot a review imported twice: the platform's id, else a hash of who / when / what. */
const externalKey = (v: { source: string; externalId?: string; author: string; reviewedOn: string; body?: string; rating: number }) =>
  v.externalId || createHash("sha256").update(`${v.source}|${v.author.toLowerCase()}|${v.reviewedOn}|${v.rating}|${(v.body ?? "").trim().slice(0, 200)}`).digest("hex").slice(0, 40);

async function linkFor(db: Db, bookingCode?: string) {
  if (!bookingCode) return null;
  const b = await db.booking.findFirst({ where: { code: bookingCode.toUpperCase() }, select: { id: true, contactId: true, bookingUnits: { select: { unitId: true } } } });
  if (!b) throw new InvalidRequest(`No booking ${bookingCode.toUpperCase()}`);
  if (await db.review.findFirst({ where: { bookingId: b.id }, select: { id: true } })) return { id: null, contactId: b.contactId, unitId: b.bookingUnits[0]?.unitId ?? null }; // one review per booking is ours; link the guest only
  return { id: b.id, contactId: b.contactId, unitId: b.bookingUnits[0]?.unitId ?? null };
}

async function insertExternal(db: Db, a: StaffActor, pid: string, v: z.infer<typeof ExternalInput>, batch?: string): Promise<"added" | "duplicate"> {
  const key = externalKey({ ...v, body: v.body || undefined, externalId: v.externalId || undefined });
  if (await db.review.findFirst({ where: { source: v.source, externalId: key }, select: { id: true } })) return "duplicate";
  const link = await linkFor(db, v.bookingCode || undefined);
  const r = await db.review.create({
    data: {
      organizationId: a.organizationId, propertyId: pid, source: v.source, externalId: key, externalUrl: v.url || null, rating: v.rating, body: v.body || null, authorDisplayName: v.author,
      reviewedAt: new Date(`${v.reviewedOn}T06:30:00Z`), categoryRatings: Object.keys(v.categories).length ? v.categories : undefined, bookingId: link?.id ?? null, contactId: link?.contactId ?? null,
      unitId: v.unitId || link?.unitId || null, publicationConsent: false, publishState: "NOT_ELIGIBLE", createdByMembershipId: a.membershipId, importBatchId: batch ?? null,
      ...(v.reply ? { responseBody: v.reply, respondedAt: new Date(`${v.reviewedOn}T06:30:00Z`) } : {}),
    },
    select: { id: true },
  });
  if (link?.id) {
    const { staffOnDuty } = await import("./core");
    const team = await staffOnDuty(db, link.id);
    if (team.length) await db.reviewStaff.createMany({ data: team.map((t) => ({ organizationId: a.organizationId, propertyId: pid, reviewId: r.id, membershipId: t.membershipId, reason: t.reason })), skipDuplicates: true });
  }
  return "added";
}

export const addExternalReview = defineOp({ perm: "review.manage" }, async ({ db, actor }, raw: z.input<typeof ExternalInput>) => {
  const a = staff(actor);
  const v = ExternalInput.parse(raw);
  const pid = await currentPropertyId(db);
  const res = await insertExternal(db, a, pid, v);
  if (res === "duplicate") throw new InvalidRequest("That review is already here");
  await audit(db, actor, { action: "review.external_added", entityType: "Review", entityId: a.membershipId, propertyId: pid, after: { source: v.source, rating: v.rating, author: v.author } });
});

export { parseCsv } from "@/lib/csv";

const HEADERS: Record<string, string[]> = {
  rating: ["rating", "stars", "star rating", "score", "overall rating", "review score", "overall"],
  author: ["author", "reviewer", "name", "reviewer name", "guest name", "guest", "user"],
  date: ["date", "review date", "created", "created at", "reviewed on", "published", "date of review"],
  body: ["text", "review", "comment", "comments", "review text", "content", "body", "positive review", "public review"],
  negative: ["negative review", "dislikes"],
  id: ["id", "review id", "reviewid"],
  url: ["url", "link", "review url"],
  reply: ["reply", "response", "owner response", "host response", "property reply"],
  booking: ["booking", "booking code", "reservation", "reservation id", "confirmation code"],
  unit: ["listing", "property", "unit", "home", "listing name"],
};

function toDate(s: string): string | null {
  const t = s.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(t); // 25/12/2026 (Indian order)
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/** Booking.com rates out of 10, Google / Airbnb out of 5: everything is stored out of 5. */
function toStars(s: string): number | null {
  const n = Number(s.replace(",", ".").replace(/[^\d.]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(5, Math.max(1, Math.round(n > 5 ? n / 2 : n)));
}

/**
 * Imports a CSV exported from Google, Airbnb or Booking.com (or typed up). Columns are matched
 * by common header names; reviews already here are skipped; rows that can't be read are listed.
 */
export const importReviewsCsv = defineOp({ perm: "review.manage" }, async ({ db, actor }, source: z.infer<typeof ExternalInput>["source"], csv: string) => {
  const a = staff(actor);
  if (!(["GOOGLE", "AIRBNB", "BOOKING_COM", "MAKEMYTRIP", "OTHER"] as const).includes(source)) throw new InvalidRequest("Choose where the reviews come from");
  if (csv.length > 5_000_000) throw new InvalidRequest("The file is too big (5 MB at most)");
  const rows = parseCsv(csv);
  if (rows.length < 2) throw new InvalidRequest("The file has no reviews (a header row and at least one review)");
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (k: string) => head.findIndex((h) => HEADERS[k].includes(h));
  const c = Object.fromEntries(Object.keys(HEADERS).map((k) => [k, col(k)])) as Record<string, number>;
  if (c.rating < 0 || c.date < 0) throw new InvalidRequest(`Couldn't find the rating and date columns. Found: ${rows[0].join(", ")}`);
  const pid = await currentPropertyId(db);
  const units = await db.unit.findMany({ select: { id: true, name: true } });
  const batch = crypto.randomUUID();
  let added = 0;
  let duplicates = 0;
  const errors: { line: number; error: string }[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const get = (k: string) => (c[k] >= 0 ? (r[c[k]] ?? "").trim() : "");
    const rating = toStars(get("rating"));
    const date = toDate(get("date"));
    if (!rating || !date) { errors.push({ line: i + 1, error: !rating ? "no rating" : "no date" }); continue; }
    const body = [get("body"), get("negative") ? `Didn't like: ${get("negative")}` : ""].filter(Boolean).join("\n");
    const unitName = get("unit").toLowerCase();
    const unit = unitName ? units.find((u) => unitName.includes(u.name.toLowerCase())) : undefined;
    try {
      const res = await insertExternal(db, a, pid, ExternalInput.parse({
        source, rating, author: get("author") || "Guest", reviewedOn: date, body, url: /^https?:\/\//.test(get("url")) ? get("url") : "", externalId: get("id"),
        bookingCode: /^FF-/i.test(get("booking")) ? get("booking") : "", unitId: unit?.id ?? "", reply: get("reply"),
      }), batch);
      if (res === "added") added++; else duplicates++;
    } catch (err) {
      errors.push({ line: i + 1, error: err instanceof Error ? err.message.slice(0, 120) : "can't read" });
    }
  }
  await audit(db, actor, { action: "review.imported", entityType: "Review", entityId: batch, propertyId: pid, after: { source, added, duplicates, errors: errors.length } });
  return { added, duplicates, errors: errors.slice(0, 50) };
});

// ── analytics ───────────────────────────────────────────────────────────────

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 100) / 100 : null);

/** Ratings over time, by category, NPS, response rates, issue tags and staff on duty. */
export const reviewAnalytics = defineOp({ perm: "review.read" }, async ({ db }, months: number = 12, source?: Source) => {
  const pid = await currentPropertyId(db);
  const since = new Date(Date.now() - Math.min(36, Math.max(1, months)) * 31 * 86_400_000);
  const rows = await db.review.findMany({
    where: { propertyId: pid, reviewedAt: { gte: since }, ...(source ? { source } : {}) },
    select: { id: true, source: true, rating: true, nps: true, categoryRatings: true, issueTags: true, reviewedAt: true, respondedAt: true, state: true, unit: { select: { name: true } }, reviewStaffs: { select: { membershipId: true, membership: { select: { displayName: true } } } } },
  });
  const g = await db.guestInfo.findUnique({ where: { propertyId: pid }, select: { reviewLowScore: true } });
  const low = g?.reviewLowScore ?? 3;
  // by month (and source)
  const byMonth = new Map<string, { all: number[]; bySource: Record<string, number[]> }>();
  for (const r of rows) {
    const m = monthOf(r.reviewedAt);
    const x = byMonth.get(m) ?? { all: [], bySource: {} };
    x.all.push(r.rating);
    (x.bySource[r.source] ??= []).push(r.rating);
    byMonth.set(m, x);
  }
  const trend = [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, x]) => ({ month, average: avg(x.all), count: x.all.length, bySource: Object.fromEntries(Object.entries(x.bySource).map(([k, v]) => [k, avg(v)])) }));
  // categories (out of 5)
  const categories = CATEGORIES.map((k) => {
    const xs = rows.map((r) => ((r.categoryRatings ?? {}) as Partial<Record<Category, number>>)[k]).filter((x): x is number => typeof x === "number");
    return { key: k, label: CATEGORY_LABEL[k], average: avg(xs), count: xs.length };
  });
  // NPS (our own form)
  const nps = rows.map((r) => r.nps).filter((x): x is number => typeof x === "number");
  const promoters = nps.filter((x) => x >= 9).length;
  const detractors = nps.filter((x) => x <= 6).length;
  // response rates: guests who reviewed after being asked; reviews we replied to; low scores handled
  const invites = await db.reviewInvite.findMany({ where: { propertyId: pid, createdAt: { gte: since } }, select: { bookingId: true } });
  const answered = invites.length ? await db.review.count({ where: { bookingId: { in: invites.map((i) => i.bookingId) }, source: "DIRECT" } }) : 0;
  const lows = rows.filter((r) => r.rating <= low);
  // issue tags
  const tagCount = new Map<string, number>();
  for (const r of rows) for (const t of r.issueTags) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
  // staff on duty
  const byStaff = new Map<string, { name: string; ratings: number[] }>();
  for (const r of rows) for (const s of r.reviewStaffs) {
    const x = byStaff.get(s.membershipId) ?? { name: s.membership.displayName, ratings: [] };
    x.ratings.push(r.rating);
    byStaff.set(s.membershipId, x);
  }
  // by home
  const byUnit = new Map<string, number[]>();
  for (const r of rows) if (r.unit) byUnit.set(r.unit.name, [...(byUnit.get(r.unit.name) ?? []), r.rating]);
  return {
    months, count: rows.length, average: avg(rows.map((r) => r.rating)),
    bySource: Object.entries(SOURCES).map(([k, label]) => { const xs = rows.filter((r) => r.source === k).map((r) => r.rating); return { source: k, label, average: avg(xs), count: xs.length }; }).filter((x) => x.count),
    trend, categories,
    nps: nps.length ? { score: Math.round(((promoters - detractors) / nps.length) * 100), promoters, passives: nps.length - promoters - detractors, detractors, answers: nps.length } : null,
    responses: {
      requested: invites.length, reviewed: answered, guestResponseRate: invites.length ? Math.round((answered / invites.length) * 100) : null,
      replied: rows.filter((r) => r.respondedAt).length, replyRate: rows.length ? Math.round((rows.filter((r) => r.respondedAt).length / rows.length) * 100) : null,
      lowScores: lows.length, lowResolved: lows.filter((r) => r.state === "RESOLVED").length,
    },
    tags: [...tagCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([tag, count]) => ({ tag, count })),
    staff: [...byStaff.entries()].map(([id, x]) => ({ membershipId: id, name: x.name, average: avg(x.ratings), reviews: x.ratings.length })).sort((a, b) => b.reviews - a.reviews),
    units: [...byUnit.entries()].map(([name, xs]) => ({ name, average: avg(xs), count: xs.length })).sort((a, b) => a.name.localeCompare(b.name)),
  };
});

// ── settings ────────────────────────────────────────────────────────────────

export const ReviewSettingsInput = z.object({
  reviewRequestDelayDays: z.coerce.number().int().min(0).max(14),
  reviewLowScore: z.coerce.number().int().min(1).max(4),
  reviewHighScore: z.coerce.number().int().min(2).max(5),
  reviewExternalPrompt: z.enum(["everyone", "high_scores"]),
  googleReviewUrl: z.string().trim().url().max(500).optional().or(z.literal("")),
  airbnbReviewUrl: z.string().trim().url().max(500).optional().or(z.literal("")),
  bookingComReviewUrl: z.string().trim().url().max(500).optional().or(z.literal("")),
}).refine((v) => v.reviewLowScore < v.reviewHighScore, { path: ["reviewHighScore"], message: "The high score must be above the low score" });

export const reviewSettings = defineOp({ perm: "review.read" }, async ({ db }) => {
  const pid = await currentPropertyId(db);
  const g = await db.guestInfo.findUnique({ where: { propertyId: pid }, select: { reviewRequestDelayDays: true, reviewLowScore: true, reviewHighScore: true, reviewExternalPrompt: true, googleReviewUrl: true, airbnbReviewUrl: true, bookingComReviewUrl: true } });
  return g ?? { reviewRequestDelayDays: 1, reviewLowScore: 3, reviewHighScore: 4, reviewExternalPrompt: "everyone", googleReviewUrl: null, airbnbReviewUrl: null, bookingComReviewUrl: null };
});

export const saveReviewSettings = defineOp({ perm: "property.manage" }, async ({ db, actor }, raw: z.input<typeof ReviewSettingsInput>) => {
  const a = staff(actor);
  const v = ReviewSettingsInput.parse(raw);
  const pid = await currentPropertyId(db);
  const data = { ...v, googleReviewUrl: v.googleReviewUrl || null, airbnbReviewUrl: v.airbnbReviewUrl || null, bookingComReviewUrl: v.bookingComReviewUrl || null };
  await db.guestInfo.upsert({ where: { propertyId: pid }, create: { organizationId: a.organizationId, propertyId: pid, ...data }, update: data, select: { id: true } });
  await audit(db, actor, { action: "review.settings", entityType: "GuestInfo", entityId: pid, propertyId: pid, after: data });
});

/** A guest's review photo (private storage), for staff who can read reviews. */
export const reviewPhoto = defineOp({ perm: "review.read" }, async ({ db }, mediaId: string, _storage?: import("@/server/storage").Storage) => {
  const r = await db.review.findFirst({ where: { mediaIds: { has: mediaId } }, select: { id: true } });
  if (!r) throw new NotFound("Photo not found");
  const m = await db.mediaAsset.findUnique({ where: { id: mediaId }, select: { storageKey: true, mimeType: true } });
  if (!m) throw new NotFound("Photo not found");
  return { storageKey: m.storageKey, mimeType: m.mimeType };
});
