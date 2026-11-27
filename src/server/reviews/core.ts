import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Db } from "@/lib/db/scoped";
import { InvalidRequest } from "@/server/availability/engine";
import { staffAlert } from "@/server/notify/bus";

/**
 * Reviews: the parts shared by the guest's review link, the guest portal and the admin panel.
 * One review per stay; low scores alert the Owner and Manager at once and open a follow-up task.
 */

export const CATEGORIES = ["cleanliness", "food", "staff", "location", "value", "amenities"] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = { cleanliness: "Cleanliness", food: "Food", staff: "Staff", location: "Location", value: "Value for money", amenities: "Amenities" };

export const REVIEW_LINK_DAYS = 60;

const secret = () => process.env.REVIEW_LINK_SECRET || process.env.NOTIFY_SIGNING_SECRET || process.env.CRON_SECRET || "dev-only";
const sign = (inviteId: string, bookingId: string) => createHmac("sha256", secret()).update(`review:${inviteId}:${bookingId}`).digest("base64url").slice(0, 32);
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * The guest's one-tap review link token: invite id + an HMAC over (invite, booking). Only the
 * hash is stored; the token itself can be recomputed for messages, never guessed.
 */
export async function ensureReviewInvite(db: Db, bookingId: string, now = new Date()): Promise<{ token: string; inviteId: string }> {
  const b = await db.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { organizationId: true, propertyId: true, checkOutDate: true } });
  let inv = await db.reviewInvite.findFirst({ where: { bookingId }, select: { id: true }, orderBy: { createdAt: "asc" } });
  if (!inv) {
    const expiresAt = new Date(Math.max(b.checkOutDate.getTime(), now.getTime()) + REVIEW_LINK_DAYS * 86_400_000);
    // the hash needs the id, so create with a placeholder hash first, then set the real one
    inv = await db.reviewInvite.create({ data: { organizationId: b.organizationId, propertyId: b.propertyId, bookingId, tokenHash: `pending:${bookingId}:${now.getTime()}`, expiresAt }, select: { id: true } });
  }
  const token = `${inv.id}.${sign(inv.id, bookingId)}`;
  await db.reviewInvite.update({ where: { id: inv.id }, data: { tokenHash: hashToken(token) }, select: { id: true } });
  return { token, inviteId: inv.id };
}

/** Checks a link token: right signature, known invite, not expired. Returns the booking. */
export async function verifyReviewToken(db: Db, token: string, now = new Date()) {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{32})$/.exec(token);
  if (!m) return null;
  const inv = await db.reviewInvite.findUnique({ where: { tokenHash: hashToken(token) }, select: { id: true, bookingId: true, expiresAt: true } });
  if (!inv || inv.id !== m[1]) return null;
  const expected = Buffer.from(sign(inv.id, inv.bookingId));
  const got = Buffer.from(m[2]);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  return { inviteId: inv.id, bookingId: inv.bookingId, expired: inv.expiresAt < now };
}

// ── staff on duty ───────────────────────────────────────────────────────────

/**
 * Who looked after this stay: whoever checked the guest in and out, whoever did its tasks
 * (room prep, set-ups, cleaning), and anyone signed in on the attendance clock during it.
 */
export async function staffOnDuty(db: Db, bookingId: string): Promise<{ membershipId: string; reason: string }[]> {
  const b = await db.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { propertyId: true, startAt: true, endAt: true, checkedInAt: true, checkedOutAt: true, checkInDetails: true, checkOutDetails: true } });
  const out = new Map<string, Set<string>>();
  const add = (id: unknown, why: string) => { if (typeof id === "string" && /^[0-9a-f-]{36}$/.test(id)) { const s = out.get(id) ?? new Set<string>(); s.add(why); out.set(id, s); } };
  const ci = (b.checkInDetails ?? {}) as Record<string, unknown>;
  const co = (b.checkOutDetails ?? {}) as Record<string, unknown>;
  add(ci.completedBy, "checked the guest in");
  add(ci.idsCheckedBy, "checked IDs");
  add(co.completedBy, "checked the guest out");
  add(co.inspectedBy, "inspected the home");
  const tasks = await db.task.findMany({ where: { bookingId, state: { in: ["SUBMITTED", "APPROVED"] }, assigneeMembershipId: { not: null } }, select: { assigneeMembershipId: true, kind: true } });
  const TASK: Record<string, string> = { ROOM_PREP: "room prep", ADDON_SETUP: "set-up", TURNOVER_CLEAN: "cleaning", STAYOVER_SERVICE: "stay-over service" };
  for (const t of tasks) add(t.assigneeMembershipId, TASK[t.kind] ?? "a task for this stay");
  const from = b.checkedInAt ?? b.startAt;
  const to = b.checkedOutAt ?? b.endAt;
  const shifts = await db.attendanceEvent.findMany({ where: { propertyId: b.propertyId, type: "SIGN_IN", serverAt: { gte: new Date(from.getTime() - 12 * 3_600_000), lte: to } }, select: { membershipId: true } });
  for (const s of shifts) add(s.membershipId, "on shift");
  return [...out.entries()].map(([membershipId, why]) => ({ membershipId, reason: [...why].join(", ") }));
}

// ── record a guest's review ─────────────────────────────────────────────────

const stars = z.coerce.number().int().min(1).max(5);
export const GuestReviewInput = z.object({
  rating: stars,
  categories: z.partialRecord(z.enum(CATEGORIES), stars).default({}),
  nps: z.coerce.number().int().min(0).max(10).optional(),
  body: z.string().trim().max(3000).optional().or(z.literal("")),
  displayName: z.string().trim().min(2, "The name to show with your review").max(60),
  publicationConsent: z.coerce.boolean().default(false),
});

export type ThankYou = { high: boolean; links: { platform: "GOOGLE" | "AIRBNB" | "BOOKING_COM"; url: string }[] };

/** What the thank-you page offers: Google for every stay; Airbnb / Booking.com for guests who booked there. */
export async function thankYouFor(db: Db, bookingId: string, rating: number): Promise<ThankYou> {
  const b = await db.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { propertyId: true, channel: true } });
  const g = await db.guestInfo.findUnique({ where: { propertyId: b.propertyId }, select: { reviewHighScore: true, reviewExternalPrompt: true, googleReviewUrl: true, airbnbReviewUrl: true, bookingComReviewUrl: true } });
  const high = rating >= (g?.reviewHighScore ?? 4);
  const show = (g?.reviewExternalPrompt ?? "everyone") === "everyone" || high;
  const links: ThankYou["links"] = [];
  if (show && g?.googleReviewUrl) links.push({ platform: "GOOGLE", url: g.googleReviewUrl });
  if (show && b.channel === "AIRBNB" && g?.airbnbReviewUrl) links.push({ platform: "AIRBNB", url: g.airbnbReviewUrl });
  if (show && b.channel === "BOOKING_COM" && g?.bookingComReviewUrl) links.push({ platform: "BOOKING_COM", url: g.bookingComReviewUrl });
  return { high, links };
}

/**
 * Stores the review with the staff on duty. A low score alerts the Owner and Manager
 * immediately and opens a high-priority follow-up task; others notify the Manager.
 */
export async function recordGuestReview(db: Db, args: { bookingId: string; input: z.infer<typeof GuestReviewInput>; mediaIds: string[]; now?: Date }) {
  const now = args.now ?? new Date();
  const v = args.input;
  const b = await db.booking.findUniqueOrThrow({
    where: { id: args.bookingId },
    select: { id: true, code: true, status: true, organizationId: true, propertyId: true, contactId: true, bookingUnits: { select: { unitId: true, unit: { select: { name: true } } } }, contact: { select: { firstName: true, lastName: true, phoneE164: true } } },
  });
  if (!["CHECKED_OUT", "CLOSED"].includes(b.status)) throw new InvalidRequest("You can review your stay after check-out");
  if (await db.review.findFirst({ where: { bookingId: b.id }, select: { id: true } })) throw new InvalidRequest("Thanks — you've already reviewed this stay");
  const g = await db.guestInfo.findUnique({ where: { propertyId: b.propertyId }, select: { reviewLowScore: true } });
  const low = v.rating <= (g?.reviewLowScore ?? 3);
  const categories = Object.fromEntries(Object.entries(v.categories).filter(([, x]) => x));
  const r = await db.review.create({
    data: {
      organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id, contactId: b.contactId, unitId: b.bookingUnits[0]?.unitId ?? null, source: "DIRECT", reviewedAt: now,
      rating: v.rating, categoryRatings: Object.keys(categories).length ? categories : undefined, subRatings: Object.keys(categories).length ? categories : undefined, nps: v.nps ?? null,
      body: v.body || null, authorDisplayName: v.displayName, publicationConsent: v.publicationConsent, mediaIds: args.mediaIds,
      publishState: v.publicationConsent ? "AWAITING_APPROVAL" : "NOT_ELIGIBLE", state: low ? "ACTION_ASSIGNED" : "NEW",
    },
    select: { id: true },
  });
  const team = await staffOnDuty(db, b.id);
  if (team.length) await db.reviewStaff.createMany({ data: team.map((t) => ({ organizationId: b.organizationId, propertyId: b.propertyId, reviewId: r.id, membershipId: t.membershipId, reason: t.reason })), skipDuplicates: true });
  await db.reviewInvite.updateMany({ where: { bookingId: b.id }, data: { expiresAt: now } }); // the link is spent
  const who = `${b.contact.firstName} ${b.contact.lastName ?? ""}`.trim();
  const homes = b.bookingUnits.map((u) => u.unit.name).join(", ");
  const weak = Object.entries(categories).filter(([, x]) => (x as number) <= 3).map(([k, x]) => `${CATEGORY_LABEL[k as Category]} ${x}★`);
  if (low) {
    const due = new Date(now.getTime() + 4 * 3_600_000);
    const t = await db.task.create({
      data: { organizationId: b.organizationId, propertyId: b.propertyId, kind: "FOLLOW_UP", title: `Call ${who} about their ${v.rating}★ review (${b.code})`, priority: "HIGH", assigneeRole: "MANAGER", originalDueAt: due, dueAt: due, bookingId: b.id, unitId: b.bookingUnits[0]?.unitId ?? null },
      select: { id: true },
    });
    await db.review.update({ where: { id: r.id }, data: { improvementTaskId: t.id, lowScoreAlertedAt: now }, select: { id: true } });
    await staffAlert(db, { organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id }, {
      kind: "review.low_rating", roles: ["OWNER_ADMIN", "MANAGER"], hasMoney: false,
      title: `${v.rating}★ review from ${who} (${homes})`,
      detail: [weak.length ? `Low: ${weak.join(", ")}.` : null, v.nps !== undefined ? `Would recommend: ${v.nps}/10.` : null, v.body ? `“${v.body.slice(0, 220)}”` : "No comment left.", `Call them: ${b.contact.phoneE164 ?? "no phone"}. A follow-up task is on the board.`].filter(Boolean).join(" "),
    }, `review.low:${r.id}`);
  } else {
    await staffAlert(db, { organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id }, {
      kind: "review.received", roles: ["MANAGER"], hasMoney: false, title: `New ${v.rating}★ review from ${who}`, detail: (v.body ?? "").slice(0, 200) || "No comment left.",
    }, `review:${r.id}`);
  }
  return { id: r.id, low, thankYou: await thankYouFor(db, b.id, v.rating) };
}
