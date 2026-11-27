// access: public-system — the guest's one-tap review link. No login: the signed token in the
// link is the capability (HMAC over the invite and its booking, only the hash stored, 60-day
// expiry, spent after one review). Runs as the system and touches only that booking's review.
import "server-only";
import { systemPrisma } from "@/lib/db/client";
import { InvalidRequest } from "@/server/availability/engine";
import { defaultStorage, type Storage } from "@/server/storage";
import { photoAssets, storePhotos } from "@/server/storage/photos";
import { GuestReviewInput, recordGuestReview, thankYouFor, verifyReviewToken, type ThankYou } from "./core";

export type ReviewLinkState =
  | { state: "invalid" }
  | { state: "expired" }
  | { state: "done"; firstName: string; thankYou: ThankYou }
  | { state: "early"; firstName: string }
  | { state: "open"; firstName: string; suggestedName: string; homes: string; checkIn: string; checkOut: string };

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** What the review page should show for this link. */
export async function reviewLink(token: string, now = new Date()): Promise<ReviewLinkState> {
  const db = systemPrisma();
  const t = await verifyReviewToken(db, token, now);
  if (!t) return { state: "invalid" };
  const b = await db.booking.findUniqueOrThrow({
    where: { id: t.bookingId },
    select: { status: true, checkInDate: true, checkOutDate: true, contact: { select: { firstName: true, lastName: true } }, bookingUnits: { select: { unit: { select: { name: true } } } }, review: { select: { rating: true } } },
  });
  const firstName = b.contact.firstName;
  if (b.review) return { state: "done", firstName, thankYou: await thankYouFor(db, t.bookingId, b.review.rating) };
  if (t.expired) return { state: "expired" };
  if (!["CHECKED_OUT", "CLOSED"].includes(b.status)) return { state: "early", firstName };
  const last = b.contact.lastName?.trim();
  return { state: "open", firstName, suggestedName: last ? `${firstName} ${last[0]}.` : firstName, homes: b.bookingUnits.map((u) => u.unit.name).join(", "), checkIn: iso(b.checkInDate), checkOut: iso(b.checkOutDate) };
}

/** The guest sends the review (with up to 6 photos). */
export async function submitReviewByLink(token: string, raw: unknown, photos: (File | null)[] = [], storage: Storage = defaultStorage(), now = new Date()) {
  const db = systemPrisma();
  const t = await verifyReviewToken(db, token, now);
  if (!t) throw new InvalidRequest("This review link isn't valid. Please use the link from your message.");
  if (t.expired) throw new InvalidRequest("This review link has expired.");
  const v = GuestReviewInput.parse(raw);
  const stored = await storePhotos(storage, photos, `reviews/${t.bookingId}`);
  return db.$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id: t.bookingId }, select: { organizationId: true, propertyId: true } });
    const mediaIds = await photoAssets(tx, { organizationId: b.organizationId, propertyId: b.propertyId, membershipId: null }, stored);
    const r = await recordGuestReview(tx, { bookingId: t.bookingId, input: v, mediaIds, now });
    await tx.auditLog.createMany({ data: [{ organizationId: b.organizationId, propertyId: b.propertyId, actorKind: "guest", action: "guest.review", entityType: "Review", entityId: r.id, after: { rating: v.rating, nps: v.nps ?? null, photos: mediaIds.length, via: "review_link" } }] });
    return r;
  });
}
