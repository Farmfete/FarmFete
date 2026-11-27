import "server-only";
import { ID_RETENTION_DAYS } from "@/lib/privacy";
import { ensureReviewInvite, GuestReviewInput, recordGuestReview } from "@/server/reviews/core";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { GuestActor } from "@/lib/access/actor";
import { systemPrisma } from "@/lib/db/client";
import type { Db } from "@/lib/db/scoped";
import { addDays, assertDate, todayLocal } from "@/lib/format/dates";
import { InvalidRequest } from "@/server/availability/engine";
import { cancelBooking, cancellationQuote, ChangeWanted, currentStay, priceChange } from "@/server/bookings/changes-core";
import { emit, staffAlert } from "@/server/notify/bus";
import { bookingSnapshot } from "@/server/notify/vars";
import { requireGateway, type PaymentGateway } from "@/server/payments/gateway";
import { providerAccountFor, stayAccount } from "@/server/payments/settle";
import { defaultStorage, type Storage } from "@/server/storage";
import { ensureTaxInvoice, receiptPdf, stayBillPdf } from "@/server/bookings/invoice-pdf";

/**
 * Guest self-service. Guests only READ through their own database role (RLS shows them their
 * own bookings); what they change is written by the system here, after the guard has
 * signed them in and RLS has proven the booking is theirs. Each write is narrow, validated
 * and audited as the guest.
 */

const GUEST = { audience: ["guest" as const] };
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The booking, if (and only if) the signed-in guest can see it through RLS. */
async function ownBooking(db: Db, actor: GuestActor, code: string) {
  const b = await db.booking.findFirst({ where: { code: code.toUpperCase() }, select: { id: true, contactId: true } });
  if (!b) throw new NotFound("Booking not found");
  if (!actor.contactIds.includes(b.contactId)) throw new AccessDenied();
  return b.id;
}
const asGuest = (actor: { kind: string }) => {
  if (actor.kind !== "guest") throw new AccessDenied();
  return actor as GuestActor;
};

async function guestAudit(db: Db, actor: GuestActor, a: { propertyId: string; action: string; entityType: string; entityId: string; after?: unknown; reason?: string }) {
  await db.auditLog.createMany({
    data: [{
      organizationId: actor.organizationId, propertyId: a.propertyId, actorKind: "guest", actorUserId: actor.userId, action: a.action,
      entityType: a.entityType, entityId: a.entityId, after: a.after === undefined ? undefined : JSON.parse(JSON.stringify(a.after)), reason: a.reason,
    }],
  });
}

// ── pay the balance ─────────────────────────────────────────────────────────

/** Opens a Razorpay order for what is still due; the webhook records it like any payment. */
export const payBalance = defineOp(GUEST, async ({ db, actor }, code: string, gw?: PaymentGateway) => {
  const guest = asGuest(actor);
  const bookingId = await ownBooking(db, guest, code);
  const gateway = gw ?? requireGateway();
  const sys = systemPrisma();
  const prep = await sys.$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: { code: true, status: true, organizationId: true, propertyId: true, contact: { select: { firstName: true, lastName: true, phoneE164: true, email: true } } },
    });
    if (!["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"].includes(b.status)) throw new InvalidRequest("This booking can't take payments now");
    const acct = await stayAccount(tx, bookingId);
    if (acct.balancePaise < 100) throw new InvalidRequest("Nothing is due on this booking");
    const account = await providerAccountFor(tx, b.propertyId, gateway);
    return { b, acct, account };
  });
  const order = await gateway.createOrder({ amountPaise: prep.acct.balancePaise, receipt: `${prep.b.code}-BAL`, notes: { booking: prep.b.code, kind: "balance" } });
  await sys.paymentIntent.create({
    data: {
      organizationId: prep.b.organizationId, propertyId: prep.b.propertyId, bookingId, providerAccountId: prep.account.id,
      amountPaise: prep.acct.balancePaise, purpose: "STAY", kind: "BALANCE", providerOrderId: order.id, status: "CREATED",
    },
  });
  const c = prep.b.contact;
  return {
    orderId: order.id, keyId: gateway.keyId, amountPaise: prep.acct.balancePaise, code: prep.b.code,
    prefill: { name: [c.firstName, c.lastName].filter(Boolean).join(" "), email: c.email ?? undefined, contact: c.phoneE164 ?? undefined },
  };
});

// ── pre-arrival form ────────────────────────────────────────────────────────

const DIETS = ["VEG", "NON_VEG", "JAIN", "VEGAN", "EGGETARIAN"] as const;
const date = z.string().refine((d) => { try { assertDate(d); return true; } catch { return false; } }, "Invalid date");
export const PreArrivalInput = z.object({
  guests: z.array(z.object({
    fullName: z.string().trim().min(2).max(120),
    age: z.coerce.number().int().min(0).max(110),
    diet: z.enum(DIETS),
    allergyNotes: z.string().trim().max(300).optional(),
    isForeignNational: z.boolean().default(false),
    nationality: z.string().trim().max(60).optional(),
    idType: z.enum(["AADHAAR", "PASSPORT", "DRIVING_LICENCE", "VOTER_ID", "OTHER"]).optional(),
    idLast4: z.string().trim().regex(/^[0-9A-Za-z]{4}$/, "Last 4 characters of the ID").optional(),
  })).min(1).max(60),
  vehicleNumbers: z.array(z.string().trim().toUpperCase().regex(/^[A-Z]{2}[ -]?\d{1,2}[ -]?[A-Z]{0,3}[ -]?\d{1,4}$/, "Vehicle numbers look like MH 12 AB 1234")).max(6).default([]),
  arrivalEta: z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 14:30"),
  specialRequests: z.string().trim().max(1000).optional(),
  meals: z.array(z.object({
    date,
    mealType: z.enum(["BREAKFAST", "LUNCH", "SNACKS", "DINNER"]),
    diets: z.partialRecord(z.enum(DIETS), z.coerce.number().int().min(0).max(60)),
  })).max(200).default([]),
});
export type PreArrival = z.input<typeof PreArrivalInput>;

const ID_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const MAX_ID_BYTES = 8 * 1024 * 1024;

/** Is the form open for this booking? (opens N days before check-in, closes at check-in). */
export async function preArrivalWindow(db: Db, bookingId: string, now = new Date()) {
  const b = await db.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { status: true, checkInDate: true, propertyId: true } });
  const p = await db.property.findUniqueOrThrow({ where: { id: b.propertyId }, select: { preArrivalOpensDays: true, timezone: true } });
  const today = todayLocal(p.timezone, now);
  const opensOn = addDays(iso(b.checkInDate), -p.preArrivalOpensDays);
  const open = ["CONFIRMED", "PRE_ARRIVAL"].includes(b.status) && today >= opensOn && today <= iso(b.checkInDate);
  return { open, opensOn, closesOn: iso(b.checkInDate), today };
}

/** The guest's pre-arrival details. Changes are re-planned into the kitchen board and staff are alerted. */
export const submitPreArrival = defineOp(GUEST, async ({ db, actor }, code: string, raw: PreArrival, idFiles: (File | null)[] = [], storage: Storage = defaultStorage(), now: Date = new Date()) => {
  const guest = asGuest(actor);
  const bookingId = await ownBooking(db, guest, code);
  const v = PreArrivalInput.parse(raw);
  // Files go to private storage before the transaction (network); keys are random and unguessable.
  const stored: ({ key: string; mime: string; bytes: number; sha256: string } | null)[] = [];
  for (const f of v.guests.map((_, i) => idFiles[i] ?? null)) {
    if (!f || f.size === 0) { stored.push(null); continue; }
    const ext = ID_TYPES[f.type];
    if (!ext) throw new InvalidRequest(`${f.name}: upload a photo (JPG, PNG, WebP) or a PDF of the ID`);
    if (f.size > MAX_ID_BYTES) throw new InvalidRequest(`${f.name}: ID files must be under 8 MB`);
    const bytes = new Uint8Array(await f.arrayBuffer());
    const key = `ids/${bookingId}/${randomUUID()}.${ext}`;
    await storage.putPrivate(key, bytes, f.type);
    stored.push({ key, mime: f.type, bytes: f.size, sha256: createHash("sha256").update(bytes).digest("hex") });
  }

  return systemPrisma().$transaction(async (tx) => {
    const win = await preArrivalWindow(tx, bookingId, now);
    if (!win.open) throw new InvalidRequest(win.today < win.opensOn ? `The pre-arrival form opens on ${win.opensOn}` : "The pre-arrival form is closed for this booking");
    const b = await tx.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: {
        id: true, code: true, organizationId: true, propertyId: true, adults: true, childAges: true, checkInDate: true, checkOutDate: true,
        arrivalEta: true, vehicleNumbers: true, specialRequests: true, preArrivalSubmittedAt: true,
        bookingGuests: { select: { id: true, fullName: true, age: true, diet: true, allergyNotes: true, isPrimary: true, guestIdDocuments: { where: { deletedAt: null }, select: { id: true } } } },
        mealServices: { where: { status: "PLANNED" }, select: { id: true, date: true, mealType: true } },
      },
    });
    const snapBefore = await bookingSnapshot(tx, b.id);
    const party = b.adults + b.childAges.length;
    if (v.guests.length > party) throw new InvalidRequest(`This booking is for ${party} guest${party === 1 ? "" : "s"}; ask for a change to add more`);
    const idPolicy = await tx.policy.findFirst({ where: { propertyId: b.propertyId, kind: "ID_CAPTURE", status: "APPROVED" }, orderBy: { version: "desc" }, select: { version: true } });
    const deleteDueAt = new Date(new Date(`${iso(b.checkOutDate)}T00:00:00Z`).getTime() + ID_RETENTION_DAYS * 86_400_000);

    // Guests: the first is the primary guest (kept, so earlier staff-captured IDs stay attached).
    const before = { guests: b.bookingGuests.map((g) => ({ name: g.fullName, age: g.age, diet: g.diet, allergies: g.allergyNotes })), eta: b.arrivalEta, vehicles: b.vehicleNumbers, requests: b.specialRequests };
    const primary = b.bookingGuests.find((g) => g.isPrimary);
    const keep = new Set<string>();
    const guestIds: string[] = [];
    for (const [i, g] of v.guests.entries()) {
      const data = { fullName: g.fullName, age: g.age, diet: g.diet, allergyNotes: g.allergyNotes || null, isForeignNational: g.isForeignNational, nationality: g.nationality || null };
      const match = i === 0 ? primary : b.bookingGuests.find((x) => !x.isPrimary && !keep.has(x.id) && x.fullName.toLowerCase() === g.fullName.toLowerCase());
      if (match) {
        await tx.bookingGuest.update({ where: { id: match.id }, data, select: { id: true } });
        keep.add(match.id);
        guestIds.push(match.id);
      } else {
        const row = await tx.bookingGuest.create({ data: { organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id, isPrimary: i === 0 && !primary, ...data }, select: { id: true } });
        keep.add(row.id);
        guestIds.push(row.id);
      }
    }
    const gone = b.bookingGuests.filter((g) => !keep.has(g.id));
    if (gone.some((g) => g.guestIdDocuments.length)) throw new InvalidRequest("A guest whose ID is already on file can't be removed here; message us instead");
    if (gone.length) await tx.bookingGuest.deleteMany({ where: { id: { in: gone.map((g) => g.id) } } });

    // ID uploads → private media + GuestIdDocument (captured by the guest; staff verify at check-in).
    for (const [i, s] of stored.entries()) {
      if (!s) continue;
      const g = v.guests[i];
      if (!g.idType) throw new InvalidRequest(`Choose the ID type for ${g.fullName}`);
      const media = await tx.mediaAsset.create({
        data: { organizationId: b.organizationId, propertyId: b.propertyId, kind: s.mime === "application/pdf" ? "DOCUMENT" : "IMAGE", storageKey: s.key, isPrivate: true, mimeType: s.mime, bytes: s.bytes, sha256: s.sha256, deleteDueAt },
        select: { id: true },
      });
      await tx.guestIdDocument.create({
        data: { organizationId: b.organizationId, propertyId: b.propertyId, bookingGuestId: guestIds[i], idType: g.idType, idLast4: g.idLast4 ?? null, mediaId: media.id, policyVersion: idPolicy?.version ?? 0, deleteDueAt },
      });
    }

    await tx.booking.update({
      where: { id: b.id },
      data: { arrivalEta: v.arrivalEta, vehicleNumbers: v.vehicleNumbers.map((x) => x.replace(/[ -]+/g, " ")), specialRequests: v.specialRequests || null, preArrivalSubmittedAt: now },
      select: { id: true },
    });

    // Meals: per-day diet counts the kitchen cooks to; allergies travel with every meal.
    const allergies = v.guests.filter((g) => g.allergyNotes).map((g) => `${g.fullName}: ${g.allergyNotes}`).join("; ") || null;
    const defaultDiets: Record<string, number> = {};
    for (const g of v.guests) defaultDiets[g.diet] = (defaultDiets[g.diet] ?? 0) + 1;
    const unknown = party - v.guests.length;
    if (unknown > 0) defaultDiets.UNSPECIFIED = unknown;
    for (const m of b.mealServices) {
      const chosen = v.meals.find((x) => x.date === iso(m.date) && x.mealType === m.mealType);
      const diets = chosen ? Object.fromEntries(Object.entries(chosen.diets).filter(([, n]) => (n ?? 0) > 0)) : defaultDiets;
      const total = Object.values(diets).reduce((s, n) => s + (n ?? 0), 0);
      if (total > party) throw new InvalidRequest(`${iso(m.date)} ${m.mealType.toLowerCase()}: more plates than guests`);
      await tx.mealService.update({ where: { id: m.id }, data: { dietCounts: diets, allergyNotes: allergies }, select: { id: true } });
    }

    const after = { guests: v.guests.map((g) => ({ name: g.fullName, age: g.age, diet: g.diet, allergies: g.allergyNotes ?? null })), eta: v.arrivalEta, vehicles: v.vehicleNumbers, requests: v.specialRequests ?? null };
    const changed = Object.keys(after).filter((k) => JSON.stringify(after[k as keyof typeof after]) !== JSON.stringify(before[k as keyof typeof before]));
    // Staff alerts (Prompt 6 delivers them): kitchen for diets/allergies, caretaker for arrival and vehicles.
    // Staff see what changed, old vs new, by role (kitchen: meals and diets; caretaker: arrival, guests).
    await emit(tx, {
      type: "booking.changed", organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id,
      data: { before: snapBefore, after: await bookingSnapshot(tx, b.id), source: "guest_prearrival" }, dedupeKey: `prearrival:${b.id}:${now.getTime()}`,
    });
    await guestAudit(tx, guest, { propertyId: b.propertyId, action: "guest.prearrival", entityType: "Booking", entityId: b.id, after: { changed, idsUploaded: stored.filter(Boolean).length } });
    return { saved: true, changed };
  }, { timeout: 30_000 });
});

// ── change requests ─────────────────────────────────────────────────────────

/** Asks the manager for new dates, guests or add-ons. The engine's price for it is shown first. */
export const quoteMyChange = defineOp(GUEST, async ({ db, actor }, code: string, raw: z.input<typeof ChangeWanted>) => {
  const guest = asGuest(actor);
  const bookingId = await ownBooking(db, guest, code);
  const wanted = ChangeWanted.parse(raw);
  return systemPrisma().$transaction(async (tx) => {
    const { priced, account, differencePaise } = await priceChange(tx, bookingId, wanted, new Date());
    return {
      afterPaise: priced.quote.totalPaise, beforePaise: account.duePaise, differencePaise, paidPaise: account.netPaidPaise,
      bookable: priced.quote.bookable, restrictions: priced.quote.restrictions.map((r) => r.message),
      lines: priced.quote.lines.map((l) => ({ description: l.description, amountPaise: l.amountPaise })),
    };
  }, { timeout: 20_000 });
});

export const requestChange = defineOp(GUEST, async ({ db, actor }, code: string, raw: z.input<typeof ChangeWanted>, note?: string) => {
  const guest = asGuest(actor);
  const bookingId = await ownBooking(db, guest, code);
  const wanted = ChangeWanted.parse(raw);
  return systemPrisma().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { code: true, status: true, organizationId: true, propertyId: true, contactId: true } });
    if (!["CONFIRMED", "PRE_ARRIVAL"].includes(b.status)) throw new InvalidRequest("Only upcoming bookings can be changed");
    const pending = await tx.bookingChangeRequest.count({ where: { bookingId, status: "PENDING" } });
    if (pending) throw new InvalidRequest("You already have a request waiting; we'll reply soon");
    const cur = await currentStay(tx, bookingId);
    const kind = cur.stay.checkIn !== wanted.checkIn || cur.stay.checkOut !== wanted.checkOut ? "DATES"
      : cur.stay.adults !== wanted.adults || cur.stay.childAges.join() !== wanted.childAges.join() || cur.stay.pets !== wanted.pets ? "GUESTS" : "ADDONS";
    if (kind === "ADDONS" && JSON.stringify(cur.stay.addOns) === JSON.stringify(wanted.addOns)) throw new InvalidRequest("Nothing has changed");
    const { differencePaise, priced } = await priceChange(tx, bookingId, wanted, new Date());
    const cr = await tx.bookingChangeRequest.create({
      data: {
        organizationId: b.organizationId, propertyId: b.propertyId, bookingId, kind, requested: wanted, note: note?.trim().slice(0, 500) || null,
        differencePaise, requestedByContactId: b.contactId,
      },
      select: { id: true },
    });
    await staffAlert(tx, { organizationId: b.organizationId, propertyId: b.propertyId, bookingId }, {
      kind: "guest.change_requested", title: "Guest asks for a change", hasMoney: true, roles: ["MANAGER"],
      detail: `${kind === "DATES" ? "New dates" : kind === "GUESTS" ? "Different guest count" : "Add-ons"} for ${b.code}; price ${differencePaise >= 0 ? "+" : "−"}${Math.abs(Math.round(differencePaise / 100)).toLocaleString("en-IN")} rupees${priced.quote.bookable ? "" : " (breaks a stay rule)"}. Approve or decline in Guest requests.`,
    }, `change:${cr.id}`);
    await guestAudit(tx, guest, { propertyId: b.propertyId, action: "guest.change_requested", entityType: "BookingChangeRequest", entityId: cr.id, after: { kind, wanted, differencePaise } });
    return { id: cr.id, kind, differencePaise };
  }, { timeout: 20_000 });
});

// ── cancellation ────────────────────────────────────────────────────────────

/** What cancelling now would refund, shown before the guest confirms. */
export const myCancellationQuote = defineOp(GUEST, async ({ db, actor }, code: string) => {
  const guest = asGuest(actor);
  const bookingId = await ownBooking(db, guest, code);
  return systemPrisma().$transaction((tx) => cancellationQuote(tx, bookingId, new Date()));
});

/**
 * Cancels per policy. Under an APPROVED cancellation policy the booking is cancelled at once
 * and the refund waits for a manager to send it (automatic refund submission stays gated,
 * PLAN D5/D6). While the policy is only proposed (DEC-04), this becomes a request instead.
 * `expectRefundPaise` is what the guest was shown; if the amount moved, nothing happens.
 */
export const cancelMine = defineOp(GUEST, async ({ db, actor }, code: string, expectRefundPaise: number, reason?: string) => {
  const guest = asGuest(actor);
  const bookingId = await ownBooking(db, guest, code);
  const now = new Date();
  return systemPrisma().$transaction(async (tx) => {
    const q = await cancellationQuote(tx, bookingId, now);
    if (q.refundPaise !== expectRefundPaise) throw new InvalidRequest("The refund amount has changed since you looked; please review it again");
    const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { code: true, status: true, organizationId: true, propertyId: true, contactId: true } });
    if (!["CONFIRMED", "PRE_ARRIVAL"].includes(b.status)) throw new InvalidRequest("This booking can't be cancelled online");
    const calculation = { policy: q.policy, daysBefore: q.daysBefore, refundPercent: q.refundPercent, refundPaise: q.refundPaise, paidPaise: q.paidPaise, totalPaise: q.totalPaise };
    if (q.selfService) {
      await cancelBooking(tx, { bookingId, refundPaise: q.refundPaise, calculation, reason: reason?.trim() || "Cancelled by the guest", now, actorMembershipId: null, refund: { mode: "queue" }, trigger: "guest.cancel" });
      await guestAudit(tx, guest, { propertyId: b.propertyId, action: "guest.cancel", entityType: "Booking", entityId: bookingId, after: calculation, reason });
      return { cancelled: true as const, requested: false as const, refundPaise: q.refundPaise };
    }
    const pending = await tx.bookingChangeRequest.count({ where: { bookingId, status: "PENDING" } });
    if (pending) throw new InvalidRequest("You already have a request waiting; we'll reply soon");
    const cr = await tx.bookingChangeRequest.create({
      data: { organizationId: b.organizationId, propertyId: b.propertyId, bookingId, kind: "CANCEL", requested: { reason: reason?.trim() || null, estimate: calculation }, note: reason?.trim() || null, differencePaise: -q.refundPaise, requestedByContactId: b.contactId },
      select: { id: true },
    });
    await staffAlert(tx, { organizationId: b.organizationId, propertyId: b.propertyId, bookingId }, {
      kind: "guest.cancel_requested", title: "Guest asks to cancel", hasMoney: true, roles: ["MANAGER"],
      detail: `${b.code}: policy refund ${Math.round(q.refundPaise / 100).toLocaleString("en-IN")} rupees. Approve or decline in Guest requests.`,
    }, `change:${cr.id}`);
    await guestAudit(tx, guest, { propertyId: b.propertyId, action: "guest.cancel_requested", entityType: "BookingChangeRequest", entityId: cr.id, after: calculation, reason });
    return { cancelled: false as const, requested: true as const, refundPaise: q.refundPaise };
  }, { timeout: 30_000 });
});

// ── review ──────────────────────────────────────────────────────────────────

export const ReviewInput = GuestReviewInput;

/** After check-out: one review per stay (same rules as the one-tap review link). */
export const leaveReview = defineOp(GUEST, async ({ db, actor }, code: string, raw: z.input<typeof ReviewInput>) => {
  const guest = asGuest(actor);
  const bookingId = await ownBooking(db, guest, code);
  const v = ReviewInput.parse(raw);
  return systemPrisma().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { propertyId: true } });
    const r = await recordGuestReview(tx, { bookingId, input: v, mediaIds: [] });
    await guestAudit(tx, guest, { propertyId: b.propertyId, action: "guest.review", entityType: "Review", entityId: r.id, after: { rating: v.rating } });
    return { id: r.id, thankYou: r.thankYou };
  });
});

/** The guest's own review link (the same form the day-after message opens). */
export const myReviewLink = defineOp(GUEST, async ({ db, actor }, code: string) => {
  const guest = asGuest(actor);
  const bookingId = await ownBooking(db, guest, code);
  return systemPrisma().$transaction(async (tx) => (await ensureReviewInvite(tx, bookingId)).token);
});

// ── documents ───────────────────────────────────────────────────────────────

/**
 * The guest's bill (a GST tax invoice once issued, for registered sellers after check-out)
 * or a payment receipt, as PDF. `doc` is "bill" or a receipt id of this booking.
 */
export const myDocument = defineOp(GUEST, async ({ db, actor }, code: string, doc: string) => {
  const guest = asGuest(actor);
  const bookingId = await ownBooking(db, guest, code);
  return systemPrisma().$transaction(async (tx) => {
    if (doc === "bill") {
      await ensureTaxInvoice(tx, bookingId);
      return stayBillPdf(tx, bookingId);
    }
    if (!/^[0-9a-f-]{36}$/.test(doc)) throw new NotFound("Document not found");
    const r = await receiptPdf(tx, bookingId, doc);
    if (!r) throw new NotFound("Document not found");
    return r;
  });
});

/** The stay as it stands (dates, party, add-ons) and what can be added, for the change form. */
export const myStay = defineOp(GUEST, async ({ db, actor }, code: string) => {
  const guest = asGuest(actor);
  const bookingId = await ownBooking(db, guest, code);
  return systemPrisma().$transaction(async (tx) => {
    const cur = await currentStay(tx, bookingId);
    const addOns = await tx.addOn.findMany({
      where: { propertyId: cur.booking.propertyId, isActive: true, sellOnline: true },
      select: { id: true, name: true, pricePaise: true, priceType: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    return { stay: cur.stay, addOns, code: cur.booking.code, status: cur.booking.status };
  });
});
