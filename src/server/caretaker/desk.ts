import "server-only";
import { ID_RETENTION_DAYS } from "@/lib/privacy";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { StaffActor } from "@/lib/access/actor";
import { systemPrisma } from "@/lib/db/client";
import type { Db } from "@/lib/db/scoped";
import { addDays, localDate, todayLocal } from "@/lib/format/dates";
import { InvalidRequest, loadProperty } from "@/server/availability/engine";
import { defaultStorage, type Storage } from "@/server/storage";
import { photoAssets, storePhotos } from "@/server/storage/photos";
import { bookingLedger, ensureExtrasFolio, ensureStayFolio, replanMeals, settleBooking } from "@/server/payments/settle";
import { bookingAccounts, postJournal } from "@/server/payments/ledger";
import { recogniseBooking } from "@/server/books/post";
import { bookRefund } from "@/server/payments/refunds";
import { splitTax } from "@/lib/payments/plan";
import { emit, staffAlert } from "@/server/notify/bus";
import { bookingSnapshot } from "@/server/notify/vars";
import { priceChange } from "@/server/bookings/changes-core";
import { checkIn as backofficeCheckIn } from "@/server/bookings/backoffice";
import { syncBookingTasks } from "@/server/tasks/booking-tasks";
import { repeatCounts } from "@/server/crm/stats";
import { boxExpected } from "@/server/caretaker/money";

/**
 * The caretaker's desk on the phone: who is coming (and what to collect), check-in (IDs,
 * actual headcount, payment), check-out (inspection, damages, deposit), extras on the spot,
 * incidents and the closing cash count.
 *
 * Each op is guarded by the caretaker's own permission and proves through RLS that the
 * booking is visible to them; writes that touch money or other people's records then run as
 * the system, audited as the caretaker, with the manager alerted where money is involved.
 * Rules the caretaker can't bend: payments still need a second person to verify; damage and
 * extra-guest charges are priced by the app; deposit money only goes back in their own cash.
 */

const iso = (d: Date) => d.toISOString().slice(0, 10);
const inr = (p: number) => `₹${Math.round(p / 100).toLocaleString("en-IN")}`;

const staff = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as StaffActor;
};
async function visible(db: Db, code: string) {
  const b = await db.booking.findFirst({ where: { code: code.toUpperCase() }, select: { id: true } });
  if (!b) throw new NotFound("Booking not found");
  return b.id;
}
async function audit(db: Db, a: StaffActor, x: { propertyId: string; action: string; entityType: string; entityId: string; after?: unknown; reason?: string }) {
  await db.auditLog.createMany({
    data: [{ organizationId: a.organizationId, propertyId: x.propertyId, actorKind: "staff", actorUserId: a.userId, actorMembershipId: a.membershipId, action: x.action, entityType: x.entityType, entityId: x.entityId, after: x.after === undefined ? undefined : JSON.parse(JSON.stringify(x.after)), reason: x.reason }],
  });
}
type Details = Record<string, unknown>;
async function mergeDetails(db: Db, bookingId: string, field: "checkInDetails" | "checkOutDetails", patch: Details) {
  const b = await db.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { checkInDetails: true, checkOutDetails: true } });
  const cur = ((b[field] ?? {}) as Details);
  await db.booking.update({ where: { id: bookingId }, data: { [field]: JSON.parse(JSON.stringify({ ...cur, ...patch })) }, select: { id: true } });
}

/** What's left of the security deposit to take (asked − received − waiting for verification). */
async function depositToCollect(db: Db, bookingId: string) {
  const l = await bookingLedger(db, bookingId);
  // Bill payments already taken but not yet verified by a second person still count as collected here.
  const pendingBill = (await db.receiptAllocation.aggregate({ where: { bookingId, folioId: { not: null }, receipt: { status: "PENDING_VERIFICATION" } }, _sum: { amountPaise: true } }))._sum.amountPaise ?? 0;
  return {
    ledger: l, pendingBillPaise: pendingBill,
    balanceToCollectPaise: Math.max(0, l.duePaise - pendingBill),
    depositDuePaise: Math.max(0, l.deposit.requiredPaise - l.deposit.receivedPaise - l.deposit.pendingPaise),
  };
}

async function bookingAddOns(db: Db, inputs: unknown) {
  const wanted = (((inputs ?? {}) as { input?: { addOns?: { addOnId: string; quantity: number }[]; pets?: number } }).input ?? {});
  const ids = (wanted.addOns ?? []).map((a) => a.addOnId);
  const rows = ids.length ? await db.addOn.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, needsCaretaker: true, needsKitchen: true } }) : [];
  return {
    pets: wanted.pets ?? 0,
    addOns: (wanted.addOns ?? []).map((a) => ({ ...a, ...(rows.find((r) => r.id === a.addOnId) ?? { name: "Add-on", needsCaretaker: false, needsKitchen: false }) })),
  };
}

const SOURCE: Record<string, string> = { WEBSITE: "Website", PHONE: "Phone", WHATSAPP: "WhatsApp", WALK_IN: "Walk-in", REFERRAL: "Referral", AGENT: "Agent / corporate", CHANNEL: "OTA", IMPORT: "Imported" };
const CHANNEL: Record<string, string> = { AIRBNB: "Airbnb", BOOKING_COM: "Booking.com", MAKEMYTRIP: "MakeMyTrip", AGODA: "Agoda", FAMILYFARMS: "FamilyFarms", OTHER: "OTA" };

// ── arrivals ────────────────────────────────────────────────────────────────

export type GuestCard = Awaited<ReturnType<typeof guestCards>>[number];

async function guestCards(sys: Db, ids: string[], a: StaffActor, today: string) {
  const out = [];
  const canPhone = a.permissions.has("crm.arrivals") || a.permissions.has("crm.read");
  const canMoney = a.permissions.has("folio.read");
  for (const id of ids) {
    const b = await sys.booking.findUniqueOrThrow({
      where: { id },
      select: {
        id: true, code: true, status: true, source: true, channel: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true, arrivalEta: true,
        vehicleNumbers: true, occasion: true, specialRequests: true, balanceDuePaise: true, preArrivalSubmittedAt: true, checkInDetails: true,
        contactId: true,
        contact: { select: { firstName: true, lastName: true, phoneE164: true } },
        bookingUnits: { select: { unitId: true, unit: { select: { name: true } }, mealPlan: { select: { name: true } } } },
        bookingGuests: { select: { id: true, guestIdDocuments: { where: { deletedAt: null }, select: { id: true } } } },
        quote: { select: { inputs: true } },
      },
    });
    const extras = await bookingAddOns(sys, b.quote?.inputs);
    const money = canMoney ? await depositToCollect(sys, b.id) : null;
    const checkIn = iso(b.checkInDate);
    out.push({
      code: b.code, status: b.status, checkIn, checkOut: iso(b.checkOutDate),
      when: b.status === "CHECKED_IN" ? (iso(b.checkOutDate) === today ? "leaving" : "in-house") : checkIn === today ? "today" : checkIn === addDays(today, 1) ? "tomorrow" : "later",
      name: `${b.contact.firstName} ${b.contact.lastName ?? ""}`.trim(), phone: canPhone ? b.contact.phoneE164 : null,
      type: b.channel !== "DIRECT" ? `${SOURCE[b.source] ?? b.source} · ${CHANNEL[b.channel] ?? b.channel}` : SOURCE[b.source] ?? b.source,
      units: b.bookingUnits.map((u) => u.unit.name), mealPlan: b.bookingUnits[0]?.mealPlan?.name ?? null,
      adults: b.adults, children: b.childAges, pets: extras.pets, eta: b.arrivalEta, vehicles: b.vehicleNumbers, occasion: b.occasion, requests: b.specialRequests,
      setUp: extras.addOns.filter((x) => x.needsCaretaker).map((x) => `${x.name}${x.quantity > 1 ? ` × ${x.quantity}` : ""}`),
      formIn: !!b.preArrivalSubmittedAt, guestsListed: b.bookingGuests.length, idsOnFile: b.bookingGuests.filter((g) => g.guestIdDocuments.length).length,
      balancePaise: canMoney ? money!.balanceToCollectPaise : null,
      depositDuePaise: canMoney ? money!.depositDuePaise : null,
      collectPaise: canMoney ? money!.balanceToCollectPaise + money!.depositDuePaise : null,
      pendingPaise: canMoney ? money!.ledger.deposit.pendingPaise + money!.pendingBillPaise : null,
      checkInDone: !!((b.checkInDetails ?? {}) as Details).idsCheckedAt,
      // earlier stays than this one (repeat-guest badge)
      stays: Math.max(0, ((await repeatCounts(sys, [b.contactId])).get(b.contactId) ?? 0) - (["CHECKED_IN", "CHECKED_OUT", "CLOSED"].includes(b.status) ? 1 : 0)),
    });
  }
  return out;
}

/** Upcoming check-ins (today, tomorrow, the next 7 days) and who is in the house. */
export const arrivalsBoard = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, days: number = 7) => {
  const a = staff(actor);
  const p = await loadProperty(db, await firstPropertyId(db));
  const today = todayLocal(p.timezone);
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const coming = await db.booking.findMany({ where: { checkInDate: { gte: d(today), lte: d(addDays(today, days)) }, status: { in: ["CONFIRMED", "PRE_ARRIVAL"] } }, select: { id: true }, orderBy: [{ checkInDate: "asc" }, { startAt: "asc" }] });
  const late = await db.booking.findMany({ where: { checkInDate: { lt: d(today), gte: d(addDays(today, -2)) }, status: { in: ["CONFIRMED", "PRE_ARRIVAL"] } }, select: { id: true } });
  const inHouse = await db.booking.findMany({ where: { status: "CHECKED_IN" }, select: { id: true }, orderBy: { checkOutDate: "asc" } });
  const sys = systemPrisma();
  return {
    today,
    overdue: await guestCards(sys, late.map((x) => x.id), a, today),
    arrivals: await guestCards(sys, coming.map((x) => x.id), a, today),
    inHouse: await guestCards(sys, inHouse.map((x) => x.id), a, today),
  };
});

async function firstPropertyId(db: Db) {
  const p = await db.property.findFirst({ where: { isActive: true }, select: { id: true }, orderBy: { createdAt: "asc" } });
  if (!p) throw new NotFound("No property");
  return p.id;
}

// ── check-in ────────────────────────────────────────────────────────────────

/** Everything the check-in screen needs for one booking. */
export const checkInSheet = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, code: string) => {
  const a = staff(actor);
  const id = await visible(db, code);
  const sys = systemPrisma();
  const b = await sys.booking.findUniqueOrThrow({
    where: { id },
    select: {
      propertyId: true, status: true, checkInDetails: true, checkOutDetails: true,
      bookingUnits: { select: { unit: { select: { maxOccupancy: true, readiness: true, name: true } } } },
      bookingGuests: { orderBy: { isPrimary: "desc" }, select: { id: true, fullName: true, age: true, isPrimary: true, isForeignNational: true, guestIdDocuments: { where: { deletedAt: null }, select: { id: true, idType: true, idLast4: true, verifiedByMembershipId: true, capturedByMembershipId: true } } } },
    },
  });
  const p = await loadProperty(sys, b.propertyId);
  const [card] = await guestCards(sys, [id], a, todayLocal(p.timezone));
  const accounts = a.permissions.has("payment.record")
    ? (await sys.ledgerAccount.findMany({ where: { organizationId: a.organizationId, isActive: true, subtype: { in: ["CASH", "BANK"] } }, select: { id: true, name: true, subtype: true, custodianMembershipId: true }, orderBy: { code: "asc" } }))
        .filter((x) => x.subtype === "BANK" || x.custodianMembershipId === a.membershipId)
    : [];
  const pending = a.permissions.has("folio.read")
    ? await sys.receipt.findMany({ where: { status: "PENDING_VERIFICATION", receiptAllocations: { some: { bookingId: id } } }, select: { id: true, amountPaise: true, purpose: true, method: true } })
    : [];
  return {
    ...card, maxOccupancy: Math.max(...b.bookingUnits.map((u) => u.unit.maxOccupancy)), readiness: b.bookingUnits.map((u) => ({ name: u.unit.name, readiness: u.unit.readiness })),
    guests: b.bookingGuests.map((g) => ({ id: g.id, name: g.fullName, age: g.age, primary: g.isPrimary, foreign: g.isForeignNational, ids: g.guestIdDocuments.map((d) => ({ id: d.id, type: d.idType, last4: d.idLast4, verified: !!d.verifiedByMembershipId, byStaff: !!d.capturedByMembershipId })) })),
    details: (b.checkInDetails ?? {}) as Details, outDetails: (b.checkOutDetails ?? {}) as Details, accounts, pending,
    canCheckIn: ["CONFIRMED", "PRE_ARRIVAL"].includes(b.status) && card.checkIn <= todayLocal(p.timezone),
  };
});

/** Marks the IDs the caretaker has looked at against the pre-arrival list. */
export const confirmIds = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, code: string, docIds: string[], note?: string) => {
  const a = staff(actor);
  const id = await visible(db, code);
  return systemPrisma().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    const ok = await tx.guestIdDocument.updateMany({ where: { id: { in: docIds }, bookingGuest: { bookingId: id }, deletedAt: null }, data: { verifiedByMembershipId: a.membershipId } });
    await mergeDetails(tx, id, "checkInDetails", { idsCheckedAt: new Date().toISOString(), idsCheckedBy: a.membershipId, idsSeen: ok.count, idNote: note?.trim() || null });
    await audit(tx, a, { propertyId: b.propertyId, action: "checkin.ids_verified", entityType: "Booking", entityId: id, after: { verified: ok.count, note } });
    return { verified: ok.count };
  });
});

export const IdPhotoInput = z.object({
  bookingGuestId: z.string().uuid().optional(),
  newGuestName: z.string().trim().min(2).max(120).optional(),
  idType: z.enum(["AADHAAR", "PASSPORT", "DRIVING_LICENCE", "VOTER_ID", "OTHER"]),
  idLast4: z.string().trim().regex(/^[0-9A-Za-z]{4}$/, "Last 4 characters of the ID number").optional().or(z.literal("")),
}).refine((v) => v.bookingGuestId || v.newGuestName, { message: "Choose the guest, or type the new guest's name", path: ["bookingGuestId"] });

/** Photo of an ID the guest didn't upload (private; deleted 120 days after check-out). */
export const addIdPhoto = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, code: string, raw: z.input<typeof IdPhotoInput>, file: File | null, storage: Storage = defaultStorage()) => {
  const a = staff(actor);
  const id = await visible(db, code);
  const v = IdPhotoInput.parse(raw);
  if (!file || file.size === 0) throw new InvalidRequest("Take a photo of the ID");
  const photos = await storePhotos(storage, [file], `ids/${id}`, { allowPdf: true, max: 1 });
  return systemPrisma().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id }, select: { organizationId: true, propertyId: true, checkOutDate: true } });
    let guestId = v.bookingGuestId ?? null;
    if (guestId) {
      const g = await tx.bookingGuest.findFirst({ where: { id: guestId, bookingId: id }, select: { id: true } });
      if (!g) throw new InvalidRequest("That guest isn't on this booking");
    } else {
      const g = await tx.bookingGuest.create({ data: { organizationId: b.organizationId, propertyId: b.propertyId, bookingId: id, fullName: v.newGuestName! }, select: { id: true } });
      guestId = g.id;
    }
    const deleteDueAt = new Date(new Date(`${iso(b.checkOutDate)}T00:00:00Z`).getTime() + ID_RETENTION_DAYS * 86_400_000);
    const [mediaId] = await photoAssets(tx, { organizationId: b.organizationId, propertyId: b.propertyId, membershipId: a.membershipId, deleteDueAt }, photos);
    const idPolicy = await tx.policy.findFirst({ where: { propertyId: b.propertyId, kind: "ID_CAPTURE", status: "APPROVED" }, orderBy: { version: "desc" }, select: { version: true } });
    const doc = await tx.guestIdDocument.create({
      data: { organizationId: b.organizationId, propertyId: b.propertyId, bookingGuestId: guestId, idType: v.idType, idLast4: v.idLast4 || null, mediaId, policyVersion: idPolicy?.version ?? 0, capturedByMembershipId: a.membershipId, verifiedByMembershipId: a.membershipId, deleteDueAt },
      select: { id: true },
    });
    await audit(tx, a, { propertyId: b.propertyId, action: "checkin.id_captured", entityType: "GuestIdDocument", entityId: doc.id, after: { idType: v.idType, booking: code } });
    return { id: doc.id };
  });
});

export const HeadcountInput = z.object({
  adults: z.coerce.number().int().min(1).max(60),
  childAges: z.array(z.coerce.number().int().min(0).max(17)).max(20).default([]),
  pets: z.coerce.number().int().min(0).max(10).default(0),
});

/**
 * The actual party at check-in. More people: the difference is priced by the engine (today's
 * rates, same home and dates) and added to the extras bill as one line; fewer: recorded for
 * the kitchen and the manager decides on any refund. Either way the kitchen is re-planned and
 * the manager gets a "what changed" alert.
 */
export const recordHeadcount = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, code: string, raw: z.input<typeof HeadcountInput>) => {
  const a = staff(actor);
  const id = await visible(db, code);
  const v = HeadcountInput.parse(raw);
  const now = new Date();
  return systemPrisma().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id }, select: { id: true, code: true, status: true, organizationId: true, propertyId: true, adults: true, childAges: true, checkInDate: true, checkOutDate: true, quote: { select: { inputs: true } }, property: { select: { timezone: true } } } });
    if (!["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"].includes(b.status)) throw new InvalidRequest("Only for guests arriving or in the house");
    const before = await bookingSnapshot(tx, id);
    const cur = await bookingAddOns(tx, b.quote?.inputs);
    const booked = { adults: b.adults, childAges: b.childAges, pets: cur.pets };
    const same = booked.adults === v.adults && booked.pets === v.pets && [...booked.childAges].sort().join() === [...v.childAges].sort().join();
    if (same) {
      await mergeDetails(tx, id, "checkInDetails", { headcount: { ...v, matched: true, at: now.toISOString(), by: a.membershipId } });
      return { changed: false as const, chargePaise: 0 };
    }
    const more = v.adults + v.childAges.length + v.pets > booked.adults + booked.childAges.length + booked.pets;
    let chargePaise = 0;
    let taxPaise = 0;
    let note: string | null = null;
    if (more) {
      const stay = { checkIn: iso(b.checkInDate), checkOut: iso(b.checkOutDate), addOns: [] };
      try {
        const was = await priceChange(tx, id, { ...stay, ...booked }, now);
        const will = await priceChange(tx, id, { ...stay, ...v }, now);
        chargePaise = Math.max(0, will.priced.quote.taxablePaise - was.priced.quote.taxablePaise);
        taxPaise = Math.max(0, will.priced.quote.taxPaise - was.priced.quote.taxPaise);
      } catch (err) {
        note = err instanceof Error ? err.message : "Couldn't price the extra guests";
      }
    }
    await tx.booking.update({ where: { id }, data: { adults: v.adults, childAges: v.childAges }, select: { id: true } });
    await replanMeals(tx, id, todayLocal(b.property.timezone, now));
    let lineId: string | null = null;
    if (chargePaise > 0) {
      // On the stay bill: a later change re-prices the stay from the actual party and replaces it.
      const folioId = await ensureStayFolio(tx, id);
      const extra = v.adults + v.childAges.length - booked.adults - booked.childAges.length;
      const line = await tx.folioLine.create({
        data: {
          organizationId: b.organizationId, propertyId: b.propertyId, folioId, kind: "EXTRA_GUEST", serviceDate: b.checkInDate,
          description: `Extra guests at check-in (${booked.adults + booked.childAges.length} booked, ${v.adults + v.childAges.length} arrived${v.pets !== booked.pets ? `, pets ${booked.pets}→${v.pets}` : ""})`,
          quantity: Math.max(1, extra), unitPricePaise: Math.round(chargePaise / Math.max(1, extra)), amountPaise: chargePaise,
          taxCategory: "ACCOMMODATION_WITH_MEALS", taxRateBp: chargePaise ? Math.round((taxPaise * 10_000) / chargePaise) : 0, taxPaise,
          sourceType: "headcount", approvedByMembershipId: a.membershipId,
        },
        select: { id: true },
      });
      lineId = line.id;
    }
    await settleBooking(tx, id, { now, trigger: "caretaker.headcount" });
    await mergeDetails(tx, id, "checkInDetails", { headcount: { ...v, booked, matched: false, chargePaise, taxPaise, folioLineId: lineId, note, at: now.toISOString(), by: a.membershipId } });
    await emit(tx, { type: "booking.changed", organizationId: b.organizationId, propertyId: b.propertyId, bookingId: id, data: { before, after: await bookingSnapshot(tx, id), source: "headcount" }, dedupeKey: `headcount.changed:${id}:${now.getTime()}` });
    await staffAlert(tx, { organizationId: b.organizationId, propertyId: b.propertyId, bookingId: id }, {
      kind: "checkin.headcount", hasMoney: true, roles: ["MANAGER"],
      title: `${b.code}: ${v.adults + v.childAges.length} guests arrived, ${booked.adults + booked.childAges.length} booked`,
      detail: more
        ? chargePaise ? `Extra-guest charge ${inr(chargePaise + taxPaise)} (incl. GST) added to the bill.` : `No charge added${note ? `: ${note}` : ""}. Please decide.`
        : "Fewer guests than booked. Kitchen updated. Decide whether anything is refunded.",
    }, `headcount:${id}:${now.getTime()}`);
    await audit(tx, a, { propertyId: b.propertyId, action: "checkin.headcount", entityType: "Booking", entityId: id, after: { booked, actual: v, chargePaise, taxPaise, note } });
    return { changed: true as const, chargePaise: chargePaise + taxPaise, note };
  });
});

/** Marks the guest checked in. Money still due is allowed but the manager is told. */
export const completeCheckIn = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, code: string) => {
  const a = staff(actor);
  const id = await visible(db, code);
  const r = await backofficeCheckIn.as(a, code);
  await systemPrisma().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id }, select: { code: true, organizationId: true, propertyId: true } });
    await mergeDetails(tx, id, "checkInDetails", { completedAt: new Date().toISOString(), completedBy: a.membershipId });
    const m = await depositToCollect(tx, id);
    const owed = m.balanceToCollectPaise + m.depositDuePaise;
    if (owed > 0) {
      await staffAlert(tx, { organizationId: b.organizationId, propertyId: b.propertyId, bookingId: id }, {
        kind: "checkin.owed", hasMoney: true, roles: ["MANAGER"], title: `${b.code} checked in with ${inr(owed)} not collected`,
        detail: `Balance ${inr(m.balanceToCollectPaise)}${m.depositDuePaise ? `, security deposit ${inr(m.depositDuePaise)}` : ""}.`,
      }, `checkin.owed:${id}`);
    }
  });
  return r;
});

// ── extras on the spot ──────────────────────────────────────────────────────

/** An add-on sold on the spot, priced by the engine for this stay, put on the extras bill. */
export const addExtra = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, code: string, addOnId: string, quantity: number) => {
  const a = staff(actor);
  const id = await visible(db, code);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) throw new InvalidRequest("Quantity 1 to 20");
  const now = new Date();
  return systemPrisma().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id }, select: { code: true, status: true, organizationId: true, propertyId: true, adults: true, childAges: true, checkInDate: true, checkOutDate: true, property: { select: { timezone: true } } } });
    if (!["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"].includes(b.status)) throw new InvalidRequest("Only for guests arriving or in the house");
    const addOn = await tx.addOn.findFirst({ where: { id: addOnId, propertyId: b.propertyId, isActive: true }, select: { id: true, name: true, needsKitchen: true, needsCaretaker: true, mealType: true } });
    if (!addOn) throw new InvalidRequest("That add-on isn't available");
    const cur = await bookingAddOns(tx, (await tx.booking.findUniqueOrThrow({ where: { id }, select: { quote: { select: { inputs: true } } } })).quote?.inputs);
    const r = await priceChange(tx, id, { checkIn: iso(b.checkInDate), checkOut: iso(b.checkOutDate), adults: b.adults, childAges: b.childAges, pets: cur.pets, addOns: [{ addOnId, quantity }] }, now);
    const line = r.priced.quote.lines.find((l) => l.addOnId === addOnId);
    if (!line) throw new InvalidRequest("Couldn't price that add-on");
    const folioId = await ensureExtrasFolio(tx, id);
    const today = todayLocal(b.property.timezone, now);
    const fl = await tx.folioLine.create({
      data: {
        organizationId: b.organizationId, propertyId: b.propertyId, folioId, kind: "ADDON", serviceDate: new Date(`${today}T00:00:00Z`), description: `${line.description} (on the spot)`,
        quantity, unitPricePaise: line.unitPricePaise, amountPaise: line.amountPaise, taxCategory: line.taxCategory, taxRateBp: line.taxRateBp, taxPaise: line.taxPaise,
        sourceType: "addon_spot", sourceId: addOnId, approvedByMembershipId: a.membershipId,
      },
      select: { id: true },
    });
    if (addOn.mealType) {
      await tx.mealService.createMany({ data: [{ organizationId: b.organizationId, propertyId: b.propertyId, date: new Date(`${today}T00:00:00Z`), mealType: addOn.mealType, population: "GUEST", bookingId: id, plannedAdults: b.adults, plannedChildren: b.childAges.length, dietCounts: { UNSPECIFIED: b.adults + b.childAges.length }, menuPackage: addOn.name }], skipDuplicates: true });
    }
    await settleBooking(tx, id, { now, trigger: "caretaker.extra" });
    const roles = [...(addOn.needsKitchen || addOn.mealType ? ["KITCHEN" as const] : []), ...(addOn.needsCaretaker ? ["HOUSEKEEPING" as const] : []), "MANAGER" as const];
    await emit(tx, {
      type: "booking.changed", organizationId: b.organizationId, propertyId: b.propertyId, bookingId: id, dedupeKey: `extra:${fl.id}`,
      data: { source: "extra_on_spot", changes: [{ field: "addOns", label: `Add-on today (${today})`, from: "—", to: `${addOn.name}${quantity > 1 ? ` × ${quantity}` : ""} for ${b.adults + b.childAges.length} guests`, roles }] },
    });
    await audit(tx, a, { propertyId: b.propertyId, action: "folio.extra_on_spot", entityType: "FolioLine", entityId: fl.id, after: { addOn: addOn.name, quantity, amountPaise: line.amountPaise, taxPaise: line.taxPaise } });
    return { amountPaise: line.amountPaise + line.taxPaise };
  });
});

export const ExtraMealInput = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mealType: z.enum(["BREAKFAST", "LUNCH", "SNACKS", "DINNER", "BBQ"]),
  adults: z.coerce.number().int().min(0).max(60),
  children: z.coerce.number().int().min(0).max(30),
  note: z.string().trim().max(200).optional(),
}).refine((v) => v.adults + v.children > 0, { message: "How many people?", path: ["adults"] });

/** Extra plates for a meal: the kitchen gets a what-changed alert; the manager charges it. */
export const extraMeal = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, code: string, raw: z.input<typeof ExtraMealInput>) => {
  const a = staff(actor);
  const id = await visible(db, code);
  const v = ExtraMealInput.parse(raw);
  return systemPrisma().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id }, select: { code: true, status: true, organizationId: true, propertyId: true, checkInDate: true, checkOutDate: true } });
    if (!["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN"].includes(b.status)) throw new InvalidRequest("Only for guests arriving or in the house");
    if (v.date < iso(b.checkInDate) || v.date > iso(b.checkOutDate)) throw new InvalidRequest("Pick a day of the stay");
    const date = new Date(`${v.date}T00:00:00Z`);
    const m = await tx.mealService.findFirst({ where: { bookingId: id, date, mealType: v.mealType, population: "GUEST", status: { not: "CANCELLED" } }, select: { id: true, plannedAdults: true, plannedChildren: true, dietCounts: true } });
    const was = m ? `${m.plannedAdults} adults, ${m.plannedChildren} children` : "none planned";
    if (m) {
      const diets = { ...(m.dietCounts as Record<string, number>) };
      diets.UNSPECIFIED = (diets.UNSPECIFIED ?? 0) + v.adults + v.children;
      await tx.mealService.update({ where: { id: m.id }, data: { plannedAdults: m.plannedAdults + v.adults, plannedChildren: m.plannedChildren + v.children, dietCounts: diets, changeRequestNote: v.note ?? null }, select: { id: true } });
    } else {
      await tx.mealService.create({ data: { organizationId: b.organizationId, propertyId: b.propertyId, date, mealType: v.mealType, population: "GUEST", bookingId: id, plannedAdults: v.adults, plannedChildren: v.children, dietCounts: { UNSPECIFIED: v.adults + v.children }, menuPackage: "Extra (on the spot)", changeRequestNote: v.note ?? null }, select: { id: true } });
    }
    const after = m ? `${m.plannedAdults + v.adults} adults, ${m.plannedChildren + v.children} children` : `${v.adults} adults, ${v.children} children`;
    const label = { BREAKFAST: "Breakfast", LUNCH: "Lunch", SNACKS: "Hi-tea", DINNER: "Dinner", BBQ: "BBQ" }[v.mealType];
    await emit(tx, {
      type: "booking.changed", organizationId: b.organizationId, propertyId: b.propertyId, bookingId: id, dedupeKey: `extra-meal:${id}:${Date.now()}`,
      data: { source: "extra_meal", changes: [{ field: "meals", label: `${label} ${v.date}`, from: was, to: `${after}${v.note ? ` (${v.note})` : ""}`, roles: ["KITCHEN", "MANAGER"] }] },
    });
    await staffAlert(tx, { organizationId: b.organizationId, propertyId: b.propertyId, bookingId: id }, {
      kind: "meal.extra.charge", roles: ["MANAGER"], hasMoney: true, title: `${b.code}: ${v.adults + v.children} extra plates for ${label} ${v.date}`, detail: "Add the charge to the bill (Charges → Add a charge).",
    }, `meal.extra.m:${id}:${Date.now()}`);
    await audit(tx, a, { propertyId: b.propertyId, action: "meal.extra", entityType: "Booking", entityId: id, after: v });
    return { after };
  });
});

/** "Tell the manager": a free-text alert, with the booking when there is one. */
export const tellManager = defineOp({ perm: "people.self" }, async ({ db, actor }, text: string, code?: string | null) => {
  const a = staff(actor);
  const t = text.trim();
  if (t.length < 3) throw new InvalidRequest("Write a few words");
  const bookingId = code ? await visible(db, code) : null;
  const propertyId = await firstPropertyId(db);
  await systemPrisma().$transaction(async (tx) => {
    await staffAlert(tx, { organizationId: a.organizationId, propertyId, bookingId }, {
      kind: "staff.message", roles: ["MANAGER"], hasMoney: false, title: `${a.name}${code ? ` · ${code.toUpperCase()}` : ""}`, detail: t.slice(0, 500),
    }, `tell:${a.membershipId}:${Date.now()}`);
  });
});

// ── check-out ───────────────────────────────────────────────────────────────

export const INSPECTION = [
  { key: "keys", en: "Keys / remote returned", hi: "चाबी / रिमोट वापस मिले" },
  { key: "linen", en: "Bedsheets, towels counted", hi: "चादर, तौलिये गिने" },
  { key: "furniture", en: "Furniture and fittings OK", hi: "फ़र्नीचर और सामान ठीक" },
  { key: "electricals", en: "Lights, fans, AC, TV working", hi: "लाइट, पंखे, AC, TV चालू" },
  { key: "bathroom", en: "Taps, flush, geyser OK", hi: "नल, फ़्लश, गीज़र ठीक" },
  { key: "kitchenware", en: "Crockery and kitchenware complete", hi: "बर्तन पूरे हैं" },
  { key: "left-items", en: "Nothing left behind", hi: "कोई सामान छूटा नहीं" },
  { key: "pool-garden", en: "Pool / garden / outdoor area OK", hi: "पूल / बगीचा / बाहर की जगह ठीक" },
] as const;

export const checkOutSheet = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, code: string) => {
  const a = staff(actor);
  const id = await visible(db, code);
  const sys = systemPrisma();
  const b = await sys.booking.findUniqueOrThrow({ where: { id }, select: { status: true, propertyId: true, checkOutDetails: true } });
  const p = await loadProperty(sys, b.propertyId);
  const [card] = await guestCards(sys, [id], a, todayLocal(p.timezone));
  const ledger = a.permissions.has("folio.read") ? await bookingLedger(sys, id) : null;
  const damages = await sys.incident.findMany({ where: { bookingId: id, kind: "DAMAGE" }, select: { id: true, description: true, mediaIds: true, folioLineId: true, occurredAt: true }, orderBy: { occurredAt: "asc" } });
  const lines = damages.length ? await sys.folioLine.findMany({ where: { id: { in: damages.map((d) => d.folioLineId).filter((x): x is string => !!x) } }, select: { id: true, amountPaise: true, taxPaise: true, voidedAt: true } }) : [];
  const cash = await sys.ledgerAccount.findFirst({ where: { organizationId: a.organizationId, subtype: "CASH", custodianMembershipId: a.membershipId, isActive: true }, select: { id: true, name: true } });
  return {
    ...card, details: (b.checkOutDetails ?? {}) as Details, inspection: INSPECTION,
    damages: damages.map((d) => ({ ...d, line: lines.find((l) => l.id === d.folioLineId) ?? null })),
    money: ledger ? {
      stayDuePaise: ledger.stay.duePaise - ledger.stay.netPaidPaise, extrasDuePaise: ledger.extras.duePaise - ledger.extras.netPaidPaise, duePaise: ledger.duePaise,
      depositHeldPaise: ledger.deposit.heldPaise, depositPendingPaise: ledger.deposit.pendingPaise,
    } : null,
    myCash: cash, canCheckOut: b.status === "CHECKED_IN",
  };
});

export const saveInspection = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, code: string, results: Record<string, "ok" | "issue">, note?: string) => {
  const a = staff(actor);
  const id = await visible(db, code);
  const keys = new Set<string>(INSPECTION.map((i) => i.key));
  const clean = Object.fromEntries(Object.entries(results).filter(([k, v]) => keys.has(k) && (v === "ok" || v === "issue")));
  if (Object.keys(clean).length !== keys.size) throw new InvalidRequest("Tick every item: OK or problem");
  await systemPrisma().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    await mergeDetails(tx, id, "checkOutDetails", { inspection: clean, inspectionNote: note?.trim() || null, inspectedAt: new Date().toISOString(), inspectedBy: a.membershipId });
    await audit(tx, a, { propertyId: b.propertyId, action: "checkout.inspection", entityType: "Booking", entityId: id, after: { clean, note } });
  });
  return { issues: Object.values(clean).filter((v) => v === "issue").length };
});

export const DamageInput = z.object({
  description: z.string().trim().min(3, "What is damaged?").max(300),
  amountPaise: z.coerce.number().int().min(0).max(50_000_000),
  unitId: z.string().uuid().optional(),
});

/** Damage found: photos + an incident, and (with an amount) a charge on the extras bill (no GST). */
export const reportDamage = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, code: string, raw: z.input<typeof DamageInput>, files: (File | null)[] = [], storage: Storage = defaultStorage()) => {
  const a = staff(actor);
  const id = await visible(db, code);
  const v = DamageInput.parse(raw);
  if (!files.some((f) => f && f.size > 0)) throw new InvalidRequest("Take at least one photo of the damage");
  const photos = await storePhotos(storage, files, `incidents/${id}`);
  return systemPrisma().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id }, select: { code: true, status: true, organizationId: true, propertyId: true, checkOutDate: true, bookingUnits: { select: { unitId: true } } } });
    if (!["CHECKED_IN", "CHECKED_OUT"].includes(b.status)) throw new InvalidRequest("Damages are recorded during or right after the stay");
    const mediaIds = await photoAssets(tx, { organizationId: b.organizationId, propertyId: b.propertyId, membershipId: a.membershipId }, photos);
    let lineId: string | null = null;
    if (v.amountPaise > 0) {
      const folioId = await ensureExtrasFolio(tx, id);
      const l = await tx.folioLine.create({
        data: { organizationId: b.organizationId, propertyId: b.propertyId, folioId, kind: "DAMAGE", serviceDate: b.checkOutDate, description: `Damage: ${v.description}`, quantity: 1, unitPricePaise: v.amountPaise, amountPaise: v.amountPaise, taxCategory: "OTHER_SERVICE", taxRateBp: 0, taxPaise: 0, sourceType: "damage", approvedByMembershipId: a.membershipId },
        select: { id: true },
      });
      lineId = l.id;
    }
    const inc = await tx.incident.create({
      data: { organizationId: b.organizationId, propertyId: b.propertyId, kind: "DAMAGE", severity: "NORMAL", bookingId: id, unitId: v.unitId ?? b.bookingUnits[0]?.unitId ?? null, description: v.description, mediaIds, reportedByMembershipId: a.membershipId, folioLineId: lineId },
      select: { id: true },
    });
    await settleBooking(tx, id, { now: new Date(), trigger: "caretaker.damage" });
    await staffAlert(tx, { organizationId: b.organizationId, propertyId: b.propertyId, bookingId: id }, {
      kind: "damage.reported", roles: ["MANAGER"], hasMoney: true, title: `${b.code}: damage — ${v.description}`,
      detail: v.amountPaise ? `${inr(v.amountPaise)} charged to the guest (no GST), ${photos.length} photo${photos.length === 1 ? "" : "s"}. Check the amount; void it in the back office if wrong.` : `No amount entered; ${photos.length} photo${photos.length === 1 ? "" : "s"}. Decide the charge.`,
    }, `damage:${inc.id}`);
    await audit(tx, a, { propertyId: b.propertyId, action: "incident.damage", entityType: "Incident", entityId: inc.id, after: { ...v, booking: b.code, photos: mediaIds.length } });
    return { incidentId: inc.id, chargedPaise: v.amountPaise };
  });
});

export const DepositInput = z.object({
  /** Use the deposit for unpaid extras/damages first. */
  deduct: z.coerce.boolean().default(true),
  /** What happens to the rest: back in cash now (from my cash), or the manager sends it. */
  rest: z.enum(["CASH", "MANAGER"]),
});

/**
 * The deposit at check-out. A deposit still waiting for verification can only go back whole
 * (the receipt is reversed: nothing was posted); deductions need it verified first.
 */
export const settleDeposit = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, code: string, raw: z.input<typeof DepositInput>) => {
  const a = staff(actor);
  if (!a.permissions.has("payment.record")) throw new AccessDenied();
  const id = await visible(db, code);
  const v = DepositInput.parse(raw);
  const now = new Date();
  return systemPrisma().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id }, select: { code: true, status: true, organizationId: true, propertyId: true, property: { select: { timezone: true, legalEntityId: true } } } });
    if (!["CHECKED_IN", "CHECKED_OUT"].includes(b.status)) throw new InvalidRequest("The deposit is settled at check-out");
    let l = await bookingLedger(tx, id);
    // What the deposit may pay: unpaid extras, but never more than the whole bill still owes
    // (a stay paid in excess covers part of the extras first).
    const unpaidExtras = Math.max(0, Math.min(l.extras.duePaise - l.extras.netPaidPaise, l.duePaise));
    const cash = await tx.ledgerAccount.findFirst({ where: { organizationId: a.organizationId, subtype: "CASH", custodianMembershipId: a.membershipId, isActive: true }, select: { id: true } });
    let returnedPaise = 0;
    let deductedPaise = 0;
    let reversedPaise = 0;

    // Unverified deposits: only a full return, by reversing the receipt.
    if (l.deposit.pendingPaise > 0) {
      if (v.deduct && unpaidExtras > 0) throw new InvalidRequest("The deposit hasn't been verified yet. Ask the manager to verify it before deducting.");
      if (v.rest === "CASH") {
        const pend = await tx.receipt.findMany({ where: { status: "PENDING_VERIFICATION", purpose: "SECURITY_DEPOSIT", receiptAllocations: { some: { bookingId: id } } }, select: { id: true, amountPaise: true, method: true } });
        if (pend.some((r) => r.method !== "CASH")) throw new InvalidRequest("A deposit paid by UPI/bank goes back by bank: choose “Manager sends it”.");
        await tx.receipt.updateMany({ where: { id: { in: pend.map((r) => r.id) } }, data: { status: "REVERSED" } });
        reversedPaise = pend.reduce((s, r) => s + r.amountPaise, 0);
      }
    }

    // Deduct verified deposit for unpaid extras (Dr 2030, Cr revenue + GST).
    if (v.deduct && unpaidExtras > 0 && l.deposit.heldPaise > 0) {
      const take = Math.min(unpaidExtras, l.deposit.heldPaise);
      const folioId = await ensureExtrasFolio(tx, id);
      const A = await bookingAccounts(tx, b.property.legalEntityId);
      const receipts = await tx.receipt.findMany({
        where: { status: "VERIFIED", purpose: "SECURITY_DEPOSIT", receiptAllocations: { some: { bookingId: id } } },
        select: { id: true, amountPaise: true, receiptNumber: true, refunds: { where: { status: { notIn: ["FAILED", "REJECTED"] } }, select: { amountPaise: true } }, receiptAllocations: { where: { folioId: { not: null } }, select: { amountPaise: true } } },
        orderBy: { receivedAt: "asc" },
      });
      let left = take;
      for (const r of receipts) {
        if (left <= 0) break;
        const room = r.amountPaise - r.receiptAllocations.reduce((s, x) => s + x.amountPaise, 0) - r.refunds.reduce((s, x) => s + x.amountPaise, 0);
        const amt = Math.min(left, room);
        if (amt <= 0) continue;
        const { taxable, tax } = splitTax(amt, l.extras.taxablePaise, l.extras.taxPaise);
        const alloc = await tx.receiptAllocation.create({ data: { organizationId: b.organizationId, propertyId: b.propertyId, receiptId: r.id, bookingId: id, folioId, amountPaise: amt, taxableAmountPaise: taxable, taxPaise: tax }, select: { id: true } });
        await postJournal(tx, {
          organizationId: b.organizationId, propertyId: b.propertyId, legalEntityId: b.property.legalEntityId, date: localDate(now, b.property.timezone),
          memo: `Deposit ${r.receiptNumber} applied to charges on ${b.code} (at check-out)`, sourceType: "DEPOSIT_APPLIED", sourceId: alloc.id, actorMembershipId: a.membershipId,
          lines: [
            { accountId: A.deposits, debit: amt, bookingId: id },
            { accountId: A.guestAdvances, credit: amt, bookingId: id }, // the deposit pays the bill; never income
          ],
        });
        left -= amt;
      }
      deductedPaise = take - left;
      l = await bookingLedger(tx, id);
    }

    // The rest of the verified deposit back in cash from my cash in hand.
    if (v.rest === "CASH" && l.deposit.heldPaise > 0) {
      if (!cash) throw new InvalidRequest("You don't have a cash account; choose “Manager sends it”");
      const receipts = await tx.receipt.findMany({
        where: { status: "VERIFIED", purpose: "SECURITY_DEPOSIT", receiptAllocations: { some: { bookingId: id } } },
        select: { id: true, amountPaise: true, refunds: { where: { status: { notIn: ["FAILED", "REJECTED"] } }, select: { amountPaise: true } }, receiptAllocations: { where: { folioId: { not: null } }, select: { amountPaise: true } } },
        orderBy: { receivedAt: "desc" },
      });
      let left = l.deposit.heldPaise;
      for (const r of receipts) {
        if (left <= 0) break;
        const room = r.amountPaise - r.receiptAllocations.reduce((s, x) => s + x.amountPaise, 0) - r.refunds.reduce((s, x) => s + x.amountPaise, 0);
        const amt = Math.min(left, room);
        if (amt <= 0) continue;
        const row = await tx.refund.create({
          data: { organizationId: b.organizationId, propertyId: b.propertyId, receiptId: r.id, bookingId: id, status: "APPROVED", amountPaise: amt, calculation: { kind: "deposit", at: "checkout" }, reason: "Security deposit returned at check-out", destination: "cash", approvedByMembershipId: a.membershipId, submissionKey: randomUUID(), paidFromAccountId: cash.id },
          select: { id: true },
        });
        await bookRefund(tx, row.id, now);
        returnedPaise += amt;
        left -= amt;
      }
    }
    await settleBooking(tx, id, { now, trigger: "caretaker.deposit" });
    l = await bookingLedger(tx, id);
    const managerToSend = v.rest === "MANAGER" ? l.deposit.heldPaise + l.deposit.pendingPaise : 0;
    await mergeDetails(tx, id, "checkOutDetails", { deposit: { deductedPaise, returnedPaise: returnedPaise + reversedPaise, managerToSendPaise: managerToSend, at: now.toISOString(), by: a.membershipId } });
    await staffAlert(tx, { organizationId: b.organizationId, propertyId: b.propertyId, bookingId: id }, {
      kind: "deposit.settled", roles: ["MANAGER"], hasMoney: true, title: `${b.code}: security deposit at check-out`,
      detail: [deductedPaise ? `${inr(deductedPaise)} used for charges` : null, returnedPaise + reversedPaise ? `${inr(returnedPaise + reversedPaise)} returned in cash by ${a.name}` : null, managerToSend ? `${inr(managerToSend)} for you to refund` : null].filter(Boolean).join("; ") || "Nothing held.",
    }, `deposit.settled:${id}:${now.getTime()}`);
    await audit(tx, a, { propertyId: b.propertyId, action: "checkout.deposit", entityType: "Booking", entityId: id, after: { deductedPaise, returnedPaise, reversedPaise, managerToSend } });
    return { deductedPaise, returnedPaise: returnedPaise + reversedPaise, managerToSendPaise: managerToSend };
  });
});

/** Marks the guest checked out (the bill may still have extras due: the manager closes it). */
export const completeCheckOut = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, code: string) => {
  const a = staff(actor);
  const id = await visible(db, code);
  const sys = systemPrisma();
  const pre = await sys.booking.findUniqueOrThrow({ where: { id }, select: { checkOutDetails: true } });
  if (!((pre.checkOutDetails ?? {}) as Details).inspectedAt) throw new InvalidRequest("Do the inspection checklist first");
  // Same transition as the back office's check-out; run as the system because cancelling the
  // remaining meals is a kitchen-board write the caretaker's role doesn't have.
  return sys.$transaction(async (tx) => {
    const now = new Date();
    const b = await tx.booking.findUniqueOrThrow({ where: { id }, select: { code: true, status: true, organizationId: true, propertyId: true } });
    const moved = await tx.booking.updateMany({ where: { id, status: "CHECKED_IN" }, data: { status: "CHECKED_OUT", checkedOutAt: now, actualDepartureAt: now } });
    if (!moved.count) throw new InvalidRequest("Only checked-in guests can check out");
    await tx.bookingStatusHistory.createMany({ data: [{ organizationId: b.organizationId, propertyId: b.propertyId, bookingId: id, fromStatus: "CHECKED_IN", toStatus: "CHECKED_OUT", trigger: "caretaker.checkout", actorMembershipId: a.membershipId }] });
    await tx.mealService.updateMany({ where: { bookingId: id, status: "PLANNED", date: { gt: now } }, data: { status: "CANCELLED" } });
    await syncBookingTasks(tx, id);
    await audit(tx, a, { propertyId: b.propertyId, action: "booking.checked_out", entityType: "Booking", entityId: id, after: { status: "CHECKED_OUT" } });
    await mergeDetails(tx, id, "checkOutDetails", { completedAt: now.toISOString(), completedBy: a.membershipId });
    await recogniseBooking(tx, id, { now, actorMembershipId: a.membershipId });
    const l = await bookingLedger(tx, id);
    if (l.duePaise > 0 || l.deposit.heldPaise > 0 || l.deposit.pendingPaise > 0) {
      await staffAlert(tx, { organizationId: b.organizationId, propertyId: b.propertyId, bookingId: id }, {
        kind: "checkout.open", roles: ["MANAGER"], hasMoney: true, title: `${b.code} checked out: money still open`,
        detail: [l.duePaise > 0 ? `${inr(l.duePaise)} due` : null, l.deposit.heldPaise + l.deposit.pendingPaise > 0 ? `${inr(l.deposit.heldPaise + l.deposit.pendingPaise)} deposit to refund or verify` : null].filter(Boolean).join("; ") + ". Close the booking when settled.",
      }, `checkout.open:${id}`);
    }
    return { status: "CHECKED_OUT" as const };
  });
});

// ── incidents ───────────────────────────────────────────────────────────────

export const IncidentInput = z.object({
  kind: z.enum(["DAMAGE", "NOISE_RULES", "POWER", "WATER", "MEDICAL", "SAFETY", "GUEST_COMPLAINT", "LOST_FOUND", "OTHER"]),
  severity: z.enum(["LOW", "NORMAL", "HIGH", "CRITICAL"]).default("NORMAL"),
  bookingCode: z.string().trim().max(20).optional().or(z.literal("")),
  unitId: z.string().uuid().optional().or(z.literal("")),
  description: z.string().trim().min(3, "Say what happened").max(1000),
});

const URGENT = new Set(["MEDICAL", "SAFETY"]);

/** Anyone on staff can log an incident (with photos); medical/safety alert the manager and owner at once. */
export const reportIncident = defineOp({ perm: ["maintenance.report", "booking.checkin"] }, async ({ db, actor }, raw: z.input<typeof IncidentInput>, files: (File | null)[] = [], storage: Storage = defaultStorage()) => {
  const a = staff(actor);
  const v = IncidentInput.parse(raw);
  const bookingId = v.bookingCode ? await visible(db, v.bookingCode) : null;
  const propertyId = await firstPropertyId(db);
  const photos = await storePhotos(storage, files, `incidents/${bookingId ?? "property"}`);
  return systemPrisma().$transaction(async (tx) => {
    const mediaIds = await photoAssets(tx, { organizationId: a.organizationId, propertyId, membershipId: a.membershipId }, photos);
    const severity = URGENT.has(v.kind) && (v.severity === "LOW" || v.severity === "NORMAL") ? "HIGH" : v.severity;
    const inc = await tx.incident.create({
      data: { organizationId: a.organizationId, propertyId, kind: v.kind, severity, bookingId, unitId: v.unitId || null, description: v.description, mediaIds, reportedByMembershipId: a.membershipId },
      select: { id: true },
    });
    const code = bookingId ? (await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { code: true } })).code : null;
    await staffAlert(tx, { organizationId: a.organizationId, propertyId, bookingId }, {
      kind: `incident.${v.kind.toLowerCase()}`, roles: URGENT.has(v.kind) || severity === "CRITICAL" ? ["MANAGER", "OWNER_ADMIN"] : ["MANAGER"], hasMoney: false,
      title: `${URGENT.has(v.kind) ? "URGENT: " : ""}${v.kind.replace(/_/g, " ").toLowerCase()}${code ? ` · ${code}` : ""}`, detail: `${v.description.slice(0, 300)} — ${a.name}${photos.length ? ` (${photos.length} photo${photos.length === 1 ? "" : "s"})` : ""}`,
    }, `incident:${inc.id}`);
    await audit(tx, a, { propertyId, action: "incident.reported", entityType: "Incident", entityId: inc.id, after: { kind: v.kind, severity, booking: code, photos: mediaIds.length } });
    return { id: inc.id };
  });
});

/** Recent incidents: everything for managers, your own for others. */
export const incidentLog = defineOp({ perm: ["maintenance.report", "maintenance.read", "booking.checkin"] }, async ({ actor }, days: number = 14) => {
  const a = staff(actor);
  const all = a.permissions.has("maintenance.read") || a.permissions.has("booking.manage");
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await systemPrisma().incident.findMany({
    where: { organizationId: a.organizationId, ...(all ? {} : { reportedByMembershipId: a.membershipId }), OR: [{ occurredAt: { gte: since } }, { resolvedAt: null }] },
    select: { id: true, kind: true, severity: true, description: true, mediaIds: true, occurredAt: true, resolvedAt: true, resolution: true, booking: { select: { code: true } }, unit: { select: { name: true } }, reportedBy: { select: { displayName: true } } },
    orderBy: { occurredAt: "desc" }, take: 100,
  });
  return { rows, canResolve: a.permissions.has("maintenance.manage") || a.permissions.has("booking.manage") };
});

export const resolveIncident = defineOp({ perm: ["maintenance.manage", "booking.manage"] }, async ({ actor }, id: string, resolution: string) => {
  const a = staff(actor);
  if (resolution.trim().length < 3) throw new InvalidRequest("Say how it was resolved");
  await systemPrisma().$transaction(async (tx) => {
    const inc = await tx.incident.findFirst({ where: { id, organizationId: a.organizationId }, select: { id: true, propertyId: true } });
    if (!inc) throw new NotFound("Incident not found");
    await tx.incident.update({ where: { id }, data: { resolution: resolution.trim(), resolvedAt: new Date(), resolvedByMembershipId: a.membershipId }, select: { id: true } });
    await audit(tx, a, { propertyId: inc.propertyId, action: "incident.resolved", entityType: "Incident", entityId: id, reason: resolution });
  });
});

/** A private incident/damage photo, for staff who can see the incident. */
export const incidentPhoto = defineOp({ perm: ["maintenance.report", "maintenance.read", "booking.checkin"] }, async ({ actor }, mediaId: string) => {
  const a = staff(actor);
  const sys = systemPrisma();
  const inc = await sys.incident.findFirst({ where: { organizationId: a.organizationId, mediaIds: { has: mediaId } }, select: { reportedByMembershipId: true } });
  if (!inc) throw new NotFound("Photo not found");
  if (inc.reportedByMembershipId !== a.membershipId && !a.permissions.has("maintenance.read") && !a.permissions.has("booking.manage")) throw new AccessDenied();
  const m = await sys.mediaAsset.findUniqueOrThrow({ where: { id: mediaId }, select: { storageKey: true, mimeType: true } });
  return { storageKey: m.storageKey, mimeType: m.mimeType };
});

// ── closing cash count ──────────────────────────────────────────────────────

export const NOTES = [500, 200, 100, 50, 20, 10] as const;
export const CashCountInput = z.object({
  notes: z.record(z.string(), z.coerce.number().int().min(0).max(10_000)),
  coinsPaise: z.coerce.number().int().min(0).max(10_000_000).default(0),
  note: z.string().trim().max(300).optional(),
});

/** Cash that should be in the box: see boxExpected (pending receipts in; pending spends and handovers out). */
async function expectedCash(sys: Db, accountId: string) {
  return (await boxExpected(sys, accountId)).expected;
}

export const myCashCount = defineOp({ perm: "cash.own" }, async ({ db, actor }) => {
  const a = staff(actor);
  const sys = systemPrisma();
  const account = await sys.ledgerAccount.findFirst({ where: { organizationId: a.organizationId, subtype: "CASH", custodianMembershipId: a.membershipId, isActive: true }, select: { id: true, name: true } });
  const p = await loadProperty(db, await firstPropertyId(db));
  const today = todayLocal(p.timezone);
  const recent = account ? await sys.cashCount.findMany({ where: { accountId: account.id }, select: { id: true, countDate: true, countedPaise: true, expectedPaise: true, variancePaise: true, note: true, reviewedAt: true }, orderBy: { countDate: "desc" }, take: 7 }) : [];
  return { account, today, todayDone: recent.some((r) => iso(r.countDate) === today), recent };
});

/** Blind count: the expected amount is worked out and shown only after saving. Differences alert the manager. */
export const submitCashCount = defineOp({ perm: "cash.own" }, async ({ db, actor }, raw: z.input<typeof CashCountInput>) => {
  const a = staff(actor);
  const v = CashCountInput.parse(raw);
  const counted = NOTES.reduce((s, n) => s + (v.notes[String(n)] ?? 0) * n * 100, 0) + v.coinsPaise;
  const propertyId = await firstPropertyId(db);
  const p = await loadProperty(db, propertyId);
  const today = todayLocal(p.timezone);
  return systemPrisma().$transaction(async (tx) => {
    const account = await tx.ledgerAccount.findFirst({ where: { organizationId: a.organizationId, subtype: "CASH", custodianMembershipId: a.membershipId, isActive: true }, select: { id: true, name: true } });
    if (!account) throw new InvalidRequest("You don't hold a cash account. Ask the owner to set one up.");
    const expected = await expectedCash(tx, account.id);
    const denominations = { ...Object.fromEntries(NOTES.map((n) => [String(n), v.notes[String(n)] ?? 0])), coinsPaise: v.coinsPaise };
    const existing = await tx.cashCount.findUnique({ where: { accountId_countDate: { accountId: account.id, countDate: new Date(`${today}T00:00:00Z`) } }, select: { id: true } });
    const data = { denominations, countedPaise: counted, expectedPaise: expected, variancePaise: counted - expected, note: v.note || null, countedByMembershipId: a.membershipId, reviewedAt: null, reviewedByMembershipId: null };
    const row = existing
      ? await tx.cashCount.update({ where: { id: existing.id }, data, select: { id: true } })
      : await tx.cashCount.create({ data: { organizationId: a.organizationId, propertyId, accountId: account.id, countDate: new Date(`${today}T00:00:00Z`), ...data }, select: { id: true } });
    if (counted !== expected) {
      await staffAlert(tx, { organizationId: a.organizationId, propertyId }, {
        kind: "cash.variance", roles: ["MANAGER", "OWNER_ADMIN"], hasMoney: true, title: `Cash count: ${account.name} is ${counted > expected ? "over" : "short"} by ${inr(Math.abs(counted - expected))}`,
        detail: `Counted ${inr(counted)}, books say ${inr(expected)}.${v.note ? ` Note: ${v.note}` : ""}`,
      }, `cash.variance:${row.id}:${counted}`);
    }
    await audit(tx, a, { propertyId, action: "cash.counted", entityType: "CashCount", entityId: row.id, after: { counted, expected, denominations } });
    return { countedPaise: counted, expectedPaise: expected, variancePaise: counted - expected, accountName: account.name };
  });
});
