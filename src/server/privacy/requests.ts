import "server-only";
import { createHash } from "node:crypto";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { GuestActor, StaffActor } from "@/lib/access/actor";
import { audit } from "@/lib/audit";
import { systemPrisma } from "@/lib/db/client";
import type { Db } from "@/lib/db/scoped";
import { ID_RETENTION_DAYS, PRIVACY_NOTICE_VERSION, RETENTION_EXCEPTIONS } from "@/lib/privacy";
import { InvalidRequest } from "@/server/availability/engine";
import { defaultProvisioner, type AuthProvisioner } from "@/server/auth/provisioner";
import { staffAlert } from "@/server/notify/bus";
import { defaultStorage, type Storage } from "@/server/storage";
import { hit, LIMITS } from "@/server/security/rate-limit";

/**
 * DPDP Act: a guest can download what we hold about them and ask for it to be erased. Erasure
 * anonymises the person (name, phone, email, birthday, ID documents, guests' names, notes,
 * messages, review text) and keeps the financial records the law requires, without contact
 * details. The Owner carries out each erasure (so a mistaken request can be stopped), and every
 * step is audit-logged. ID documents are also deleted automatically N days after check-out.
 */

const guest = (actor: { kind: string }) => {
  if (actor.kind !== "guest") throw new AccessDenied();
  return actor as GuestActor;
};

/** Everything held about this guest, as JSON (guest portal → Your data). */
export async function exportContactData(db: Db, contactId: string) {
  const c = await db.contact.findUniqueOrThrow({ where: { id: contactId }, select: { firstName: true, lastName: true, phoneE164: true, email: true, city: true, country: true, birthday: true, anniversary: true, companyName: true, gstin: true, language: true, createdAt: true } });
  const bookings = await db.booking.findMany({
    where: { contactId }, orderBy: { checkInDate: "desc" },
    select: {
      code: true, status: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true, occasion: true, specialRequests: true, arrivalEta: true, vehicleNumbers: true,
      bookingUnits: { select: { unit: { select: { name: true } } } },
      bookingGuests: { select: { fullName: true, age: true, diet: true, allergyNotes: true, nationality: true, guestIdDocuments: { where: { deletedAt: null }, select: { idType: true, idLast4: true, deleteDueAt: true } } } },
      folios: { select: { kind: true, folioLines: { where: { voidedAt: null }, select: { description: true, amountPaise: true, taxPaise: true, serviceDate: true } } } },
    },
  });
  const receipts = await db.receipt.findMany({ where: { contactId }, select: { receiptNumber: true, method: true, purpose: true, amountPaise: true, receivedAt: true, status: true } });
  const reviews = await db.review.findMany({ where: { contactId }, select: { rating: true, body: true, reviewedAt: true, authorDisplayName: true } });
  const consents = await db.contactConsent.findMany({ where: { contactId }, select: { purpose: true, state: true, capturedAt: true, source: true, noticeVersion: true } });
  const enquiries = await db.enquiry.findMany({ where: { contactId }, select: { createdAt: true, channel: true, message: true, checkIn: true, checkOut: true, status: true } });
  const messages = await db.message.findMany({ where: { contactId }, select: { createdAt: true, channel: true, direction: true, body: true }, orderBy: { createdAt: "desc" }, take: 500 });
  return { exportedAt: new Date().toISOString(), noticeVersion: PRIVACY_NOTICE_VERSION, you: c, bookings, payments: receipts, reviews, consents, enquiries, messages };
}

export const myDataExport = defineOp({ audience: ["guest" as const] }, async ({ actor }) => {
  // The guest role can't read receipts, messages or consents row by row (RLS); the export is the
  // DPDP exception, so it runs as system, scoped to the signed-in guest's own contact records.
  const g = guest(actor);
  const sys = systemPrisma();
  const out = [];
  for (const id of g.contactIds) {
    out.push(await exportContactData(sys, id));
    const c = await sys.contact.findUniqueOrThrow({ where: { id }, select: { organizationId: true, propertyId: true } });
    await sys.auditLog.createMany({ data: [{ organizationId: c.organizationId, propertyId: c.propertyId, actorKind: "guest", actorUserId: g.userId, action: "privacy.exported", entityType: "Contact", entityId: id }] });
  }
  return out.length === 1 ? out[0] : out;
});

/** The guest asks for erasure (they are verified: signed in by OTP). */
export const requestErasure = defineOp({ audience: ["guest" as const] }, async ({ actor }) => {
  const g0 = guest(actor);
  if (!g0.contactIds.length) throw new NotFound("No guest record");
  const g = { contactId: g0.contactIds[0], userId: g0.userId };
  if (!(await hit(`privacy:${g.contactId}`, LIMITS.dataRequestPerContact)).ok) throw new InvalidRequest("You've already asked today; we'll be in touch.");
  const sys = systemPrisma();
  const c = await sys.contact.findUniqueOrThrow({ where: { id: g.contactId }, select: { organizationId: true, propertyId: true } });
  const open = await sys.dataRequest.findFirst({ where: { contactId: g.contactId, kind: "DELETE", status: "PENDING" }, select: { id: true } });
  if (open) return { id: open.id, already: true };
  const live = await sys.booking.count({ where: { contactId: g.contactId, status: { in: ["AWAITING_PAYMENT", "HELD", "CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"] } } });
  const r = await sys.dataRequest.create({ data: { organizationId: c.organizationId, propertyId: c.propertyId, contactId: g.contactId, kind: "DELETE", verifiedAt: new Date(), retentionExceptions: RETENTION_EXCEPTIONS }, select: { id: true } });
  const pid = c.propertyId ?? (await sys.property.findFirstOrThrow({ where: { organizationId: c.organizationId }, select: { id: true } })).id;
  await staffAlert(sys, { organizationId: c.organizationId, propertyId: pid }, { kind: "privacy.erasure_requested", roles: ["OWNER_ADMIN"], hasMoney: false, title: "A guest asked for their data to be deleted", detail: live ? `They have ${live} upcoming booking(s): erase after those stays, or talk to them first.` : "Review it in Admin → Privacy requests." }, `privacy:${r.id}`);
  await sys.auditLog.createMany({ data: [{ organizationId: c.organizationId, propertyId: pid, actorKind: "guest", actorUserId: g.userId, action: "privacy.erasure_requested", entityType: "DataRequest", entityId: r.id }] });
  return { id: r.id, already: false };
});

// ── Owner ───────────────────────────────────────────────────────────────────

export const dataRequests = defineOp({ perm: "org.manage" }, async ({ db }) =>
  db.dataRequest.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, kind: true, status: true, createdAt: true, completedAt: true, contactId: true, contact: { select: { firstName: true, lastName: true, phoneE164: true, email: true, deletedAt: true } } } }),
);

/** Erase a guest: anonymise personal data, keep financial records. Refused while they have a stay coming up or in progress. */
export const carryOutErasure = defineOp({ perm: "org.manage" }, async ({ actor }, requestId: string, opts: { storage?: Storage; provisioner?: AuthProvisioner } = {}) => {
  const a = actor as StaffActor;
  const sys = systemPrisma();
  const req = await sys.dataRequest.findFirst({ where: { id: requestId, organizationId: a.organizationId }, select: { id: true, contactId: true, status: true, kind: true } });
  if (!req) throw new NotFound("Request not found");
  if (req.kind !== "DELETE" || req.status !== "PENDING") throw new InvalidRequest("This request isn't waiting to be carried out");
  const live = await sys.booking.count({ where: { contactId: req.contactId, status: { in: ["AWAITING_PAYMENT", "HELD", "CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"] } } });
  if (live) throw new InvalidRequest(`The guest has ${live} booking(s) still to come or in progress. Erase after those stays, or cancel them first.`);
  const result = await anonymiseContact(req.contactId, { storage: opts.storage, provisioner: opts.provisioner });
  await sys.dataRequest.update({ where: { id: req.id }, data: { status: "APPROVED", completedAt: new Date(), reviewedByMembershipId: a.membershipId, retentionExceptions: RETENTION_EXCEPTIONS }, select: { id: true } });
  await audit(sys, actor, { action: "privacy.erased", entityType: "Contact", entityId: req.contactId, after: result });
  return result;
});

export const rejectDataRequest = defineOp({ perm: "org.manage" }, async ({ db, actor }, requestId: string, reason: string) => {
  if (reason.trim().length < 5) throw new InvalidRequest("Give the reason (it's sent to the guest)");
  await db.dataRequest.update({ where: { id: requestId }, data: { status: "REJECTED", completedAt: new Date(), retentionExceptions: [reason.trim()] }, select: { id: true } });
  await audit(db, actor, { action: "privacy.request_rejected", entityType: "DataRequest", entityId: requestId, reason: reason.trim() });
});

/** The anonymisation itself (system). Idempotent. */
export async function anonymiseContact(contactId: string, opts: { storage?: Storage; provisioner?: AuthProvisioner; now?: Date } = {}) {
  const sys = systemPrisma();
  const storage = opts.storage ?? defaultStorage();
  const now = opts.now ?? new Date();
  const c = await sys.contact.findUniqueOrThrow({ where: { id: contactId }, select: { id: true, authUserId: true, organizationId: true } });
  const tag = createHash("sha256").update(contactId).digest("hex").slice(0, 8);
  // ID documents: the files go first (outside the transaction), then the records
  const docs = await sys.guestIdDocument.findMany({ where: { bookingGuest: { booking: { contactId } }, deletedAt: null }, select: { id: true, media: { select: { id: true, storageKey: true } } } });
  for (const d of docs) if (d.media) await storage.removePrivate(d.media.storageKey);
  const reviewMedia = (await sys.review.findMany({ where: { contactId }, select: { mediaIds: true } })).flatMap((r) => r.mediaIds);
  const reviewKeys = await sys.mediaAsset.findMany({ where: { id: { in: reviewMedia } }, select: { storageKey: true } });
  for (const m of reviewKeys) await storage.removePrivate(m.storageKey);
  const counts = await sys.$transaction(async (tx) => {
    const bookings = await tx.booking.findMany({ where: { contactId }, select: { id: true, invoices: { where: { status: "ISSUED" }, select: { id: true } } } });
    const ids = bookings.map((b) => b.id);
    await tx.guestIdDocument.updateMany({ where: { id: { in: docs.map((d) => d.id) } }, data: { deletedAt: now, idLast4: null, deletionProof: `erasure:${tag}` } });
    await tx.mediaAsset.updateMany({ where: { id: { in: [...docs.map((d) => d.media?.id).filter((x): x is string => !!x), ...reviewMedia] } }, data: { deletedAt: now } });
    const guests = await tx.bookingGuest.findMany({ where: { bookingId: { in: ids } }, select: { id: true, isPrimary: true }, orderBy: { isPrimary: "desc" } });
    for (const [i, g] of guests.entries()) await tx.bookingGuest.update({ where: { id: g.id }, data: { fullName: g.isPrimary ? "Erased guest" : `Guest ${i + 1}`, age: null, nationality: null, allergyNotes: null }, select: { id: true } });
    for (const b of bookings) {
      await tx.booking.update({
        where: { id: b.id },
        data: { specialRequests: null, occasion: null, arrivalEta: null, vehicleNumbers: [], checkInDetails: undefined, attribution: undefined, ...(b.invoices.length ? {} : { billingName: null, billingAddress: null, billingGstin: null }) },
        select: { id: true },
      });
    }
    await tx.$executeRaw`UPDATE "Booking" SET "checkInDetails" = NULL, "attribution" = NULL WHERE "contactId" = ${contactId}::uuid`;
    const notes = await tx.contactNote.deleteMany({ where: { contactId } });
    await tx.contactConsent.deleteMany({ where: { contactId } });
    await tx.enquiry.updateMany({ where: { contactId }, data: { name: "Erased guest", phoneE164: null, email: null, message: null, occasion: null } });
    await tx.$executeRaw`UPDATE "Enquiry" SET "utm" = NULL WHERE "contactId" = ${contactId}::uuid`;
    const msgs = await tx.message.updateMany({ where: { contactId }, data: { body: "[erased]" } });
    await tx.notification.updateMany({ where: { contactId }, data: { recipient: "[erased]", preview: null, subject: null } });
    await tx.$executeRaw`UPDATE "Notification" SET "payload" = '{}'::jsonb WHERE "contactId" = ${contactId}::uuid`;
    await tx.review.updateMany({ where: { contactId }, data: { body: null, redactedBody: null, authorDisplayName: "Former guest", mediaIds: [], publishState: "WITHDRAWN", publicationConsent: false } });
    await tx.contact.update({
      where: { id: contactId },
      data: { firstName: "Erased", lastName: `guest ${tag}`, phoneE164: null, email: null, city: null, birthday: null, anniversary: null, companyName: null, gstin: null, tags: [], authUserId: null, deletedAt: now, blockedReason: null },
      select: { id: true },
    });
    return { bookings: ids.length, idDocuments: docs.length, notes: notes.count, messages: msgs.count };
  });
  if (c.authUserId) await (opts.provisioner ?? defaultProvisioner()).deleteUser?.(c.authUserId).catch(() => {}); // the login goes too
  return counts;
}

// ── ID documents ────────────────────────────────────────────────────────────

/** A guest's ID document (staff with guestid.read); every view is logged. */
export const idDocumentFile = defineOp({ perm: "guestid.read" }, async ({ db, actor }, docId: string) => {
  const d = await db.guestIdDocument.findFirst({ where: { id: docId, deletedAt: null }, select: { id: true, propertyId: true, media: { select: { storageKey: true, mimeType: true } } } });
  if (!d?.media) throw new NotFound("ID document not found (it may have been deleted)");
  await audit(db, actor, { action: "guestid.viewed", entityType: "GuestIdDocument", entityId: d.id, propertyId: d.propertyId });
  return { storageKey: d.media.storageKey, mimeType: d.media.mimeType };
});

/**
 * Job: ID documents go ID_RETENTION_DAYS after the stay ended (actual departure if later than
 * planned), or after a cancellation / no-show. The file is deleted from storage; the record keeps
 * only that it existed and when it was deleted.
 */
export async function purgeExpiredIds(opts: { now?: Date; storage?: Storage } = {}) {
  const now = opts.now ?? new Date();
  const storage = opts.storage ?? defaultStorage();
  const sys = systemPrisma();
  const cutoff = new Date(now.getTime() - ID_RETENTION_DAYS * 86_400_000);
  const due = await sys.guestIdDocument.findMany({
    where: {
      deletedAt: null,
      bookingGuest: { booking: { OR: [
        { status: { in: ["CHECKED_OUT", "CLOSED"] }, checkOutDate: { lte: cutoff }, OR: [{ actualDepartureAt: null }, { actualDepartureAt: { lte: cutoff } }] },
        { status: { in: ["CANCELLED", "NO_SHOW", "HOLD_EXPIRED"] }, updatedAt: { lte: cutoff } },
      ] } },
    },
    select: { id: true, organizationId: true, propertyId: true, media: { select: { id: true, storageKey: true } } }, take: 500,
  });
  let deleted = 0;
  for (const d of due) {
    if (d.media) await storage.removePrivate(d.media.storageKey);
    await sys.$transaction(async (tx) => {
      await tx.guestIdDocument.update({ where: { id: d.id }, data: { deletedAt: now, deletionProof: `retention:${ID_RETENTION_DAYS}d:${createHash("sha256").update(d.media?.storageKey ?? d.id).digest("hex").slice(0, 16)}` }, select: { id: true } });
      if (d.media) await tx.mediaAsset.update({ where: { id: d.media.id }, data: { deletedAt: now }, select: { id: true } });
      await tx.auditLog.createMany({ data: [{ organizationId: d.organizationId, propertyId: d.propertyId, actorKind: "system", action: "guestid.auto_deleted", entityType: "GuestIdDocument", entityId: d.id, after: { retentionDays: ID_RETENTION_DAYS } }] });
    });
    deleted++;
  }
  return { deleted };
}
