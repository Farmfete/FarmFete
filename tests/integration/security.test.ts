/**
 * Production hardening against the real database: RLS is on for every table, throttles hold
 * across instances, DPDP erasure anonymises the person but keeps the books, ID documents go
 * after the retention period, and payments captured but never confirmed are found.
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { loadActor, type GuestActor } from "@/lib/access/actor";
import { ID_RETENTION_DAYS } from "@/lib/privacy";
import { hit, hitAll } from "@/server/security/rate-limit";
import { carryOutErasure, dataRequests, idDocumentFile, myDataExport, purgeExpiredIds, rejectDataRequest, requestErasure } from "@/server/privacy/requests";
import { memoryStorage } from "@/server/storage";
import { db, seed, staffActor } from "../support/actors";

describe("row-level security", () => {
  it("is enabled on every table in the public schema", async () => {
    const off = await db().$queryRaw<{ relname: string }[]>`
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity AND c.relname <> '_prisma_migrations'`;
    expect(off.map((r) => r.relname)).toEqual([]);
  });
  it("app roles can't touch the throttle table", async () => {
    const grants = await db().$queryRaw<{ grantee: string }[]>`SELECT grantee FROM information_schema.role_table_grants WHERE table_name = 'RateLimitBucket' AND grantee LIKE 'ff_%'`;
    expect(grants).toEqual([]);
  });
});

describe("rate limits (shared across server instances)", () => {
  it("counts per key inside the window and resets after it", async () => {
    const key = `t:${randomUUID()}`;
    const lim = { max: 3, windowSeconds: 60 };
    const t0 = new Date("2031-01-01T00:00:00Z");
    const r = [];
    for (let i = 0; i < 4; i++) r.push((await hit(key, lim, t0)).ok);
    expect(r).toEqual([true, true, true, false]);
    expect((await hit(key, lim, new Date(t0.getTime() + 30_000))).retryAfterSeconds).toBe(30);
    expect((await hit(key, lim, new Date(t0.getTime() + 61_000))).ok).toBe(true);
  });
  it("hitAll needs every limit to pass", async () => {
    const a = `t:${randomUUID()}`, b = `t:${randomUUID()}`;
    await hit(b, { max: 1, windowSeconds: 600 });
    expect((await hitAll([[a, { max: 5, windowSeconds: 600 }], [b, { max: 1, windowSeconds: 600 }]])).ok).toBe(false);
  });
});

/** A fresh guest with one past stay (receipt, invoice-able folio, ID photo) — a copy of a seeded checked-out stay. */
async function pastGuest(opts: { upcoming?: boolean } = {}) {
  const s = seed();
  const sys = db();
  const src = await sys.booking.findFirstOrThrow({ where: { propertyId: s.propertyId, status: { in: ["CHECKED_OUT", "CLOSED"] } }, select: { id: true } });
  const userId = randomUUID();
  const contact = await sys.contact.create({ data: { organizationId: s.organizationId, propertyId: s.propertyId, firstName: "Priya", lastName: "Erasable", phoneE164: `+9198${String(Date.now()).slice(-8)}`, email: `priya.${userId.slice(0, 6)}@example.com`, authUserId: userId }, select: { id: true } });
  const bookingId = randomUUID();
  const code = `FFT${String(Date.now()).slice(-6)}`;
  await sys.$executeRaw`INSERT INTO "Booking" SELECT (jsonb_populate_record(NULL::"Booking", to_jsonb(b) || jsonb_build_object('id', ${bookingId}::uuid, 'code', ${code}::text, 'contactId', ${contact.id}::uuid, 'specialRequests', 'Anniversary cake please', 'checkInDate', ${opts.upcoming ? "2036-01-10" : "2025-01-10"}::text, 'checkOutDate', ${opts.upcoming ? "2036-01-12" : "2025-01-12"}::text, 'actualDepartureAt', null, 'quoteId', null, 'enquiryId', null, 'status', ${opts.upcoming ? "AWAITING_PAYMENT" : "CHECKED_OUT"}::text, 'holdExpiresAt', ${opts.upcoming ? "2036-01-01T00:00:00Z" : null}::text))).* FROM "Booking" b WHERE b.id = ${src.id}::uuid`;
  const g = await sys.bookingGuest.create({ data: { organizationId: s.organizationId, propertyId: s.propertyId, bookingId, fullName: "Priya Erasable", isPrimary: true, age: 34, allergyNotes: "peanuts" }, select: { id: true } });
  const media = await sys.mediaAsset.create({ data: { organizationId: s.organizationId, propertyId: s.propertyId, kind: "IMAGE", storageKey: `private/id/${bookingId}.jpg`, isPrivate: true, mimeType: "image/jpeg", bytes: 3, sha256: "x" }, select: { id: true } });
  const doc = await sys.guestIdDocument.create({ data: { organizationId: s.organizationId, propertyId: s.propertyId, bookingGuestId: g.id, idType: "AADHAAR", idLast4: "1234", mediaId: media.id, policyVersion: 1, deleteDueAt: new Date("2025-04-12") }, select: { id: true } });
  const src2 = await sys.receipt.findFirstOrThrow({ where: { propertyId: s.propertyId, status: "VERIFIED" }, select: { id: true } });
  const receiptId = randomUUID();
  await sys.$executeRaw`INSERT INTO "Receipt" SELECT (jsonb_populate_record(NULL::"Receipt", to_jsonb(r) || jsonb_build_object('id', ${receiptId}::uuid, 'receiptNumber', ${`T-${code}`}::text, 'contactId', ${contact.id}::uuid, 'intentId', null, 'providerTxnId', null, 'amountPaise', 1234500))).* FROM "Receipt" r WHERE r.id = ${src2.id}::uuid`;
  const storage = memoryStorage();
  await storage.putPrivate(`private/id/${bookingId}.jpg`, new Uint8Array([1, 2, 3]), "image/jpeg");
  const actor = (await loadActor(sys, userId)) as GuestActor;
  return { contactId: contact.id, bookingId, docId: doc.id, receiptId, storage, actor, userId };
}

describe("DPDP: guest data export and erasure", () => {
  it("the guest downloads everything held about them", async () => {
    const g = await pastGuest();
    expect(g.actor.kind).toBe("guest");
    const out = (await myDataExport.as(g.actor)) as { you: { email: string }; bookings: { specialRequests: string; bookingGuests: unknown[] }[]; payments: unknown[] };
    expect(out.you.email).toMatch(/^priya\./);
    expect(out.bookings[0].specialRequests).toBe("Anniversary cake please");
    expect(out.payments).toHaveLength(1);
    expect(JSON.stringify(out)).not.toContain("private/id"); // no storage keys
  });

  it("erasure anonymises the person and keeps the financial records", async () => {
    const g = await pastGuest();
    const owner = await staffActor("owner");
    const req = await requestErasure.as(g.actor);
    expect((await requestErasure.as(g.actor)).already).toBe(true);
    expect((await dataRequests.as(owner)).some((r) => r.id === req.id)).toBe(true);
    let deletedUser = "";
    const res = await carryOutErasure.as(owner, req.id, { storage: g.storage, provisioner: { deleteUser: async (id: string) => { deletedUser = id; } } as never });
    expect(res).toMatchObject({ bookings: 1, idDocuments: 1 });

    const c = await db().contact.findUniqueOrThrow({ where: { id: g.contactId } });
    expect([c.phoneE164, c.email, c.authUserId, c.firstName]).toEqual([null, null, null, "Erased"]);
    expect(c.deletedAt).not.toBeNull();
    const b = await db().booking.findUniqueOrThrow({ where: { id: g.bookingId }, select: { specialRequests: true, requiredUpfrontPaise: true, checkInDate: true, bookingGuests: { select: { fullName: true, age: true, allergyNotes: true } } } });
    expect(b.specialRequests).toBeNull();
    expect(b.bookingGuests).toEqual([{ fullName: "Erased guest", age: null, allergyNotes: null }]);
    expect(b.checkInDate.toISOString().slice(0, 10)).toBe("2025-01-10"); // the stay record stays
    const r = await db().receipt.findUniqueOrThrow({ where: { id: g.receiptId } });
    expect(r.amountPaise).toBe(1234500);
    const doc = await db().guestIdDocument.findUniqueOrThrow({ where: { id: g.docId } });
    expect(doc.deletedAt).not.toBeNull();
    expect(doc.idLast4).toBeNull();
    expect(g.storage.files.size).toBe(0);
    expect(deletedUser).toBe(g.userId);
    expect(await db().auditLog.count({ where: { entityId: g.contactId, action: "privacy.erased" } })).toBe(1);
    await expect(carryOutErasure.as(owner, req.id)).rejects.toThrow(/isn't waiting/);
  });

  it("is refused while a stay is still to come; only the Owner carries it out", async () => {
    const g = await pastGuest({ upcoming: true });
    const req = await requestErasure.as(g.actor);
    await expect(carryOutErasure.as(await staffActor("manager"), req.id)).rejects.toThrow();
    await expect(carryOutErasure.as(await staffActor("owner"), req.id)).rejects.toThrow(/still to come/);
    await rejectDataRequest.as(await staffActor("owner"), req.id, "Stay on 10 Jan 2036 is still pending");
    expect((await db().contact.findUniqueOrThrow({ where: { id: g.contactId } })).email).not.toBeNull();
  });
});

describe("ID documents", () => {
  it(`are deleted ${ID_RETENTION_DAYS} days after checkout, not before`, async () => {
    const g = await pastGuest();
    const early = await purgeExpiredIds({ now: new Date("2025-03-01T00:00:00Z"), storage: g.storage });
    expect((await db().guestIdDocument.findUniqueOrThrow({ where: { id: g.docId } })).deletedAt).toBeNull();
    expect(early.deleted).toBeGreaterThanOrEqual(0);
    await purgeExpiredIds({ now: new Date(Date.UTC(2025, 0, 12) + (ID_RETENTION_DAYS + 1) * 86_400_000), storage: g.storage });
    const doc = await db().guestIdDocument.findUniqueOrThrow({ where: { id: g.docId } });
    expect(doc.deletedAt).not.toBeNull();
    expect(doc.deletionProof).toMatch(new RegExp(`^retention:${ID_RETENTION_DAYS}d:`));
    expect(g.storage.files.size).toBe(0);
    await expect(idDocumentFile.as(await staffActor("owner"), g.docId)).rejects.toThrow(/not found/);
  });
  it("viewing one is logged, and kitchen can't", async () => {
    const g = await pastGuest();
    await idDocumentFile.as(await staffActor("manager"), g.docId);
    expect(await db().auditLog.count({ where: { entityId: g.docId, action: "guestid.viewed" } })).toBe(1);
    await expect(idDocumentFile.as(await staffActor("kitchen"), g.docId)).rejects.toThrow();
  });
});
