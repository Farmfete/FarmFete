import "server-only";
import { recogniseBooking } from "@/server/books/post";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { Actor } from "@/lib/access/actor";
import { audit } from "@/lib/audit";
import type { Db } from "@/lib/db/scoped";
import { addDays, assertDate, todayLocal } from "@/lib/format/dates";
import { toE164 } from "@/lib/format/phone";
import { upfrontFor } from "@/lib/payments/plan";
import { InvalidRequest, loadProperty, placeHold, releaseBookingClaims } from "@/server/availability/engine";
import { currentPropertyId } from "@/server/availability/ops";
import { assertBookable, priceStay, saveQuote } from "@/server/pricing/quote";
import { gatewayFromEnv, requireGateway } from "@/server/payments/gateway";
import { bookingLedger, ensureExtrasFolio, ensureStayFolio, settleBooking } from "@/server/payments/settle";
import { emit } from "@/server/notify/bus";
import { providerAccount } from "./backoffice-money";
import { bookingSnapshot } from "@/server/notify/vars";
import { syncBookingTasks } from "@/server/tasks/booking-tasks";
import { ensureTaxInvoice } from "./invoice-pdf";
import { applyChange, cancellationQuote, ChangeWanted, priceChange } from "./changes-core";
import { repeatCounts } from "@/server/crm/stats";

/**
 * The bookings back-office (/manager; the Owner sees it too). Everything runs under the
 * staff member's own role (RLS); money that moves the ledger goes through
 * backoffice-money.ts. Prices always come from the pricing engine, as online.
 */

const date = z.string().refine((d) => { try { assertDate(d); return true; } catch { return false; } }, "Use a valid date");
const iso = (d: Date) => d.toISOString().slice(0, 10);
const staffOnly = (actor: Actor) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor;
};
const pricingRole = (actor: Actor) => (actor.kind === "staff" && actor.baseRole === "OWNER_ADMIN" ? "owner" : "manager") as "owner" | "manager";

async function byCode(db: Db, code: string) {
  const b = await db.booking.findFirst({ where: { code: code.toUpperCase() }, select: { id: true, code: true, status: true, propertyId: true, organizationId: true, contactId: true, checkInDate: true, checkOutDate: true } });
  if (!b) throw new NotFound("Booking not found");
  return b;
}

// ── list ────────────────────────────────────────────────────────────────────

export const BookingFilter = z.object({
  from: date.optional(), to: date.optional(),
  status: z.string().max(200).optional(), // comma-separated
  unitId: z.string().uuid().optional(),
  source: z.enum(["WEBSITE", "PHONE", "WHATSAPP", "WALK_IN", "REFERRAL", "AGENT", "CHANNEL", "IMPORT"]).optional(),
  channel: z.enum(["DIRECT", "AIRBNB", "BOOKING_COM", "MAKEMYTRIP", "AGODA", "FAMILYFARMS", "OTHER"]).optional(),
  dues: z.coerce.boolean().optional(),
  formPending: z.coerce.boolean().optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});

const STATUSES = ["AWAITING_PAYMENT", "HELD", "CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN", "CHECKED_OUT", "CLOSED", "HOLD_EXPIRED", "CANCELLED", "NO_SHOW", "PAYMENT_CONFLICT"] as const;

/** Bookings with filters and search (phone, name or booking ID). Stays overlapping [from, to]. */
export const bookingsList = defineOp({ perm: "booking.read" }, async ({ db }, raw: z.input<typeof BookingFilter>) => {
  const f = BookingFilter.parse(raw);
  const statuses = f.status?.split(",").filter((s): s is (typeof STATUSES)[number] => (STATUSES as readonly string[]).includes(s));
  const q = f.q?.trim();
  const phone = q ? toE164(q) : null;
  const where = {
    ...(f.from ? { checkOutDate: { gt: new Date(`${f.from}T00:00:00Z`) } } : {}),
    ...(f.to ? { checkInDate: { lte: new Date(`${f.to}T00:00:00Z`) } } : {}),
    ...(statuses?.length ? { status: { in: statuses } } : { status: { notIn: ["HOLD_EXPIRED" as const] } }),
    ...(f.unitId ? { bookingUnits: { some: { unitId: f.unitId } } } : {}),
    ...(f.source ? { source: f.source } : {}),
    ...(f.channel ? { channel: f.channel } : {}),
    ...(f.dues ? { balanceDuePaise: { gt: 0 }, status: { in: ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN", "CHECKED_OUT", "PAYMENT_CONFLICT"] as ("CONFIRMED")[] } } : {}),
    ...(f.formPending ? { preArrivalSubmittedAt: null, status: { in: ["CONFIRMED", "PRE_ARRIVAL"] as ("CONFIRMED")[] } } : {}),
    ...(q ? {
      OR: [
        { code: { contains: q.toUpperCase() } },
        { contact: { firstName: { contains: q, mode: "insensitive" as const } } },
        { contact: { lastName: { contains: q, mode: "insensitive" as const } } },
        { contact: { email: { contains: q.toLowerCase() } } },
        ...(phone ? [{ contact: { phoneE164: phone } }] : [{ contact: { phoneE164: { contains: q.replace(/\D/g, "") || "~" } } }]),
      ],
    } : {}),
  };
  const take = 50;
  const total = await db.booking.count({ where });
  const rows = await db.booking.findMany({
    where, orderBy: [{ checkInDate: "asc" }, { code: "asc" }], skip: (f.page - 1) * take, take,
    select: {
      id: true, code: true, status: true, source: true, channel: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true,
      balanceDuePaise: true, paymentState: true, preArrivalSubmittedAt: true,
      contact: { select: { id: true, firstName: true, lastName: true, phoneE164: true, isBlocked: true } },
      bookingUnits: { select: { unit: { select: { name: true } } } },
      quote: { select: { totalPaise: true } },
    },
  });
  const units = await db.unit.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { sortOrder: "asc" } });
  const stays = await repeatCounts(db, rows.map((r) => r.contact.id));
  const STAYED = ["CHECKED_IN", "CHECKED_OUT", "CLOSED"];
  // earlier stays than this booking (the repeat-guest badge)
  return { rows: rows.map((r) => ({ ...r, stays: Math.max(0, (stays.get(r.contact.id) ?? 0) - (STAYED.includes(r.status) ? 1 : 0)) })), total, page: f.page, pages: Math.max(1, Math.ceil(total / take)), units };
});

// ── detail ──────────────────────────────────────────────────────────────────

export const backofficeBooking = defineOp({ perm: "booking.read" }, async ({ db, actor }, code: string) => {
  const a = staffOnly(actor);
  const b = await db.booking.findFirst({
    where: { code: code.toUpperCase() },
    select: {
      id: true, code: true, status: true, source: true, channel: true, channelRef: true, paymentPlan: true, requiredUpfrontPaise: true, securityDepositPaise: true,
      checkInDate: true, checkOutDate: true, adults: true, childAges: true, arrivalEta: true, occasion: true, specialRequests: true, vehicleNumbers: true,
      billingName: true, billingGstin: true, billingAddress: true, policyAcceptedAt: true, preArrivalSubmittedAt: true, holdExpiresAt: true,
      confirmedAt: true, checkedInAt: true, checkedOutAt: true, closedAt: true, cancelledAt: true, cancelReason: true, noShowAt: true, createdAt: true, propertyId: true, contactId: true,
      contact: { select: { id: true, firstName: true, lastName: true, phoneE164: true, email: true, companyName: true, gstin: true, isBlocked: true, blockedReason: true, tags: true } },
      bookingUnits: { select: { unitId: true, unit: { select: { name: true, kind: true } }, mealPlan: { select: { code: true, name: true } } } },
      bookingGuests: { select: { fullName: true, age: true, diet: true, allergyNotes: true, isPrimary: true, isForeignNational: true, nationality: true }, orderBy: { isPrimary: "desc" } },
      quote: { select: { inputs: true, channel: true, overrideReason: true, discountPaise: true } },
      mealServices: { where: { status: { not: "CANCELLED" } }, select: { date: true, mealType: true, dietCounts: true, allergyNotes: true }, orderBy: [{ date: "asc" }, { mealType: "asc" }] },
      bookingChangeRequests: { select: { id: true, kind: true, status: true, createdAt: true, note: true, decisionNote: true }, orderBy: { createdAt: "desc" }, take: 10 },
      tasks: { select: { id: true, title: true, kind: true, state: true, dueAt: true, assigneeRole: true, unit: { select: { name: true } } }, orderBy: { dueAt: "asc" } },
    },
  });
  if (!b) throw new NotFound("Booking not found");
  const canMoney = a.permissions.has("folio.read");
  const folios = canMoney
    ? await db.folio.findMany({
        where: { bookingId: b.id },
        select: { id: true, kind: true, isClosed: true, folioLines: { select: { id: true, kind: true, description: true, serviceDate: true, quantity: true, unitPricePaise: true, amountPaise: true, taxRateBp: true, taxPaise: true, voidedAt: true, voidReason: true, sourceType: true }, orderBy: [{ voidedAt: { sort: "asc", nulls: "first" } }, { serviceDate: "asc" }] } },
      })
    : [];
  const ledger = canMoney ? await bookingLedger(db, b.id) : null;
  const notes = a.permissions.has("crm.read")
    ? await db.contactNote.findMany({ where: { bookingId: b.id }, select: { id: true, body: true, createdAt: true, isPinned: true, author: { select: { displayName: true } } }, orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }] })
    : [];
  const ids = a.permissions.has("guestid.read") ? await db.guestIdDocument.count({ where: { bookingGuest: { bookingId: b.id }, deletedAt: null } }) : null;
  const payments = a.permissions.has("payment.read")
    ? await db.receipt.findMany({
        where: { receiptAllocations: { some: { bookingId: b.id } } },
        select: {
          id: true, receiptNumber: true, method: true, purpose: true, status: true, amountPaise: true, receivedAt: true, payerReference: true, enteredByMembershipId: true, verifiedAt: true,
          enteredBy: { select: { displayName: true } }, verifiedBy: { select: { displayName: true } }, depositAccount: { select: { name: true } },
        },
        orderBy: { receivedAt: "asc" },
      })
    : [];
  const refunds = a.permissions.has("payment.read")
    ? await db.refund.findMany({ where: { bookingId: b.id }, select: { id: true, amountPaise: true, status: true, reason: true, destination: true, createdAt: true, receipt: { select: { purpose: true, receiptNumber: true } } }, orderBy: { createdAt: "asc" } })
    : [];
  const links = a.permissions.has("payment.read")
    ? await db.paymentIntent.findMany({ where: { bookingId: b.id, shortUrl: { not: null } }, select: { id: true, kind: true, amountPaise: true, status: true, shortUrl: true, expiresAt: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 5 })
    : [];
  const invoices = a.permissions.has("invoice.read") ? await db.invoice.findMany({ where: { bookingId: b.id }, select: { id: true, kind: true, number: true, status: true, issuedAt: true, totalPaise: true } }) : [];
  const inputs = ((b.quote?.inputs ?? {}) as { input?: { pets?: number; addOns?: { addOnId: string; quantity: number }[]; manualAdjustment?: { amountPaise: number; reason: string } | null; promoCode?: string | null } }).input ?? {};
  const p = await loadProperty(db, b.propertyId);
  const today = todayLocal(p.timezone);
  const s = b.status;
  const upcoming = s === "CONFIRMED" || s === "PRE_ARRIVAL";
  const stays = Math.max(0, ((await repeatCounts(db, [b.contactId])).get(b.contactId) ?? 0) - (["CHECKED_IN", "CHECKED_OUT", "CLOSED"].includes(b.status) ? 1 : 0));
  return {
    stays,
    ...b, checkIn: iso(b.checkInDate), checkOut: iso(b.checkOutDate), pets: inputs.pets ?? 0, addOns: inputs.addOns ?? [], discount: inputs.manualAdjustment ?? null, promoCode: inputs.promoCode ?? null,
    folios, ledger, notes, idDocuments: ids, invoices, payments, refunds, links, today, me: a.membershipId,
    can: {
      money: canMoney,
      confirm: (s === "HELD" || s === "AWAITING_PAYMENT" || s === "HOLD_EXPIRED" || s === "PAYMENT_CONFLICT") && a.permissions.has("booking.manage"),
      checkIn: upcoming && today >= iso(b.checkInDate) && a.permissions.has("booking.checkin"),
      checkOut: s === "CHECKED_IN" && a.permissions.has("booking.checkin"),
      close: s === "CHECKED_OUT" && a.permissions.has("booking.manage"),
      cancel: upcoming && a.permissions.has("booking.manage") && a.permissions.has("payment.verify"),
      noShow: upcoming && today >= iso(b.checkInDate) && a.permissions.has("booking.manage"),
      modify: upcoming && a.permissions.has("booking.manage"),
      charge: ["CHECKED_IN", "CHECKED_OUT", "CONFIRMED", "PRE_ARRIVAL"].includes(s) && a.permissions.has("folio.manage"),
      record: a.permissions.has("payment.record"),
      verify: a.permissions.has("payment.verify"),
    },
  };
});

// ── quote + create (offline) ────────────────────────────────────────────────

const SOURCE_TO = {
  PHONE: { source: "PHONE", pricing: "DIRECT" }, WALK_IN: { source: "WALK_IN", pricing: "DIRECT" }, WHATSAPP: { source: "WHATSAPP", pricing: "DIRECT" },
  REFERRAL: { source: "REFERRAL", pricing: "DIRECT" }, AGENT: { source: "AGENT", pricing: "DIRECT" },
  OTA: { source: "CHANNEL", pricing: "OTA" }, CORPORATE: { source: "AGENT", pricing: "CORPORATE" },
} as const;

const Stay = z.object({
  unitId: z.string().uuid(), checkIn: date, checkOut: date,
  adults: z.coerce.number().int().min(1).max(60), childAges: z.array(z.coerce.number().int().min(0).max(17)).max(20).default([]), pets: z.coerce.number().int().min(0).max(10).default(0),
  mealPlan: z.string().trim().max(10).optional(), promoCode: z.string().trim().max(40).optional(),
  addOns: z.array(z.object({ addOnId: z.string().uuid(), quantity: z.coerce.number().int().min(1).max(20) })).max(20).default([]),
  /** ₹ discount (positive number) with the reason; capped by the manager discount cap in the pricing engine. */
  discountPaise: z.coerce.number().int().min(0).default(0),
  discountReason: z.string().trim().max(300).optional(),
  overrideReason: z.string().trim().max(300).optional(),
  bookingType: z.enum(["PHONE", "WALK_IN", "WHATSAPP", "REFERRAL", "AGENT", "OTA", "CORPORATE"]).default("PHONE"),
  /** The guest's phone, when known: a returning guest gets the repeat-guest discount. */
  guestPhone: z.string().trim().max(30).optional(),
}).refine((v) => v.checkOut > v.checkIn, { path: ["checkOut"], message: "Check-out must be after check-in" })
  .refine((v) => !v.discountPaise || (v.discountReason ?? "").length >= 3, { path: ["discountReason"], message: "Give a reason for the discount" });

async function guestContactId(db: Db, phone: string | undefined) {
  const e164 = phone ? toE164(phone) : null;
  if (!e164) return null;
  const c = await db.contact.findFirst({ where: { phoneE164: e164, mergedIntoId: null }, select: { id: true } });
  return c?.id ?? null;
}

async function priceOffline(db: Db, actor: Actor, propertyId: string, v: z.infer<typeof Stay>) {
  return priceStay(db, {
    contactId: await guestContactId(db, v.guestPhone),
    propertyId, unitId: v.unitId, channel: SOURCE_TO[v.bookingType].pricing, checkIn: v.checkIn, checkOut: v.checkOut, adults: v.adults, childAges: v.childAges,
    pets: v.pets, mealPlanCode: v.mealPlan || null, promoCode: v.promoCode || null, addOns: v.addOns, actor: pricingRole(actor),
    manualAdjustment: v.discountPaise ? { amountPaise: -v.discountPaise, reason: v.discountReason ?? "" } : null,
    overrideReason: v.overrideReason || null,
  });
}

/** The live price for the new-booking form (same engine as online). */
export const quoteOffline = defineOp({ perm: ["booking.manage", "pricing.read"], all: true }, async ({ db, actor }, raw: z.input<typeof Stay>) => {
  const v = Stay.parse(raw);
  const propertyId = await currentPropertyId(db);
  const { quote } = await priceOffline(db, actor, propertyId, v);
  const p = await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { advancePercentBp: true } });
  return { quote, advancePaise: upfrontFor(quote.totalPaise, "ADVANCE", p.advancePercentBp), advancePercent: p.advancePercentBp / 100 };
});

export const OfflineBookingInput = z.object({
  stay: Stay,
  guest: z.object({
    name: z.string().trim().min(2).max(120), phone: z.string().trim().min(8).max(30), email: z.string().trim().toLowerCase().email().max(160).optional().or(z.literal("")),
    occasion: z.string().trim().max(60).optional(), arrivalEta: z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional().or(z.literal("")),
    specialRequests: z.string().trim().max(1000).optional(),
    billing: z.object({ name: z.string().trim().min(2).max(160), gstin: z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "That GSTIN doesn't look right"), address: z.string().trim().min(10).max(400) }).optional(),
  }),
  ota: z.object({ channel: z.enum(["AIRBNB", "BOOKING_COM", "MAKEMYTRIP", "AGODA", "FAMILYFARMS", "OTHER"]), reference: z.string().trim().min(2).max(60) }).optional(),
  securityDepositPaise: z.coerce.number().int().min(0).max(10_000_000).default(0),
  /** The query this booking converts (Query Directory). */
  enquiryId: z.string().uuid().optional(),
  /** record = enter the money received now (verified by a second person); link = Razorpay payment link to the guest;
   *  on_account = OTA collects / corporate invoice (confirmed now); hold = keep the dates for up to 24 h. */
  payment: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("record"), amountPaise: z.coerce.number().int().positive(), method: z.enum(["CASH", "UPI_TO_BANK", "BANK_TRANSFER", "CARD_POS", "CHEQUE"]), accountId: z.string().uuid(), reference: z.string().trim().max(80).optional() }),
    z.object({ mode: z.literal("link"), plan: z.enum(["ADVANCE", "FULL"]) }),
    z.object({ mode: z.literal("on_account") }),
    z.object({ mode: z.literal("hold"), hours: z.coerce.number().int().min(1).max(24).default(24) }),
  ]),
});

/**
 * An offline booking: phone, walk-in, WhatsApp, OTA or corporate. Same fields and pricing as
 * online; the dates are held while money is collected, and the booking confirms when the
 * up-front amount is verified (or at once for OTA/corporate "on account").
 */
export const createOfflineBooking = defineOp({ perm: "booking.manage" }, async ({ db, actor }, raw: z.input<typeof OfflineBookingInput>) => {
  const a = staffOnly(actor);
  const v = OfflineBookingInput.parse(raw);
  const s = v.stay;
  if (v.payment.mode === "on_account" && s.bookingType !== "OTA" && s.bookingType !== "CORPORATE") throw new InvalidRequest("Only OTA and corporate bookings can be confirmed on account");
  if (s.bookingType === "OTA" && !v.ota) throw new InvalidRequest("Choose the OTA and enter its reservation number");
  if (v.payment.mode === "record" && !a.permissions.has("payment.record")) throw new AccessDenied();
  const phone = toE164(v.guest.phone);
  if (!phone) throw new InvalidRequest("That phone number doesn't look right");
  const propertyId = await currentPropertyId(db);
  const p = await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { advancePercentBp: true, organizationId: true } });
  const priced = await priceOffline(db, actor, propertyId, { ...s, guestPhone: phone });
  assertBookable(priced.quote);
  if (v.payment.mode === "record" && v.payment.amountPaise > priced.quote.totalPaise) throw new InvalidRequest("That's more than the stay costs; take the extra as a security deposit");
  const { quoteId } = await saveQuote(db, priced, { accept: true, createdByMembershipId: a.membershipId });
  const hold = await placeHold(db, {
    propertyId, unitId: s.unitId, window: { checkIn: s.checkIn, checkOut: s.checkOut }, adults: s.adults, childAges: s.childAges,
    guest: { name: v.guest.name, phone, email: v.guest.email || undefined }, kind: "manual", holdHours: v.payment.mode === "hold" ? v.payment.hours : 24,
    reason: `${s.bookingType.toLowerCase().replace("_", "-")} booking`, createdByMembershipId: a.membershipId,
    priced: { quoteId, ratePlanId: priced.ratePlanId, mealPlanId: priced.mealPlanId, occupancy: priced.quote.guests.occupancy },
    source: SOURCE_TO[s.bookingType].source, channel: v.ota?.channel ?? "DIRECT", channelRef: v.ota?.reference ?? null,
  });
  await db.quote.update({ where: { id: quoteId }, data: { contactId: hold.contactId }, select: { id: true } });
  const total = priced.quote.totalPaise;
  const plan = v.payment.mode === "on_account" ? "ON_ACCOUNT" : v.payment.mode === "link" && v.payment.plan === "FULL" ? "FULL" : "ADVANCE";
  const required = plan === "ON_ACCOUNT" ? 0 : plan === "FULL" ? null : upfrontFor(total, "ADVANCE", p.advancePercentBp);
  await db.booking.update({
    where: { id: hold.bookingId },
    data: {
      paymentPlan: plan, requiredUpfrontPaise: required, securityDepositPaise: v.securityDepositPaise,
      occasion: v.guest.occasion || null, arrivalEta: v.guest.arrivalEta || null, specialRequests: v.guest.specialRequests || null,
      billingName: v.guest.billing?.name ?? null, billingGstin: v.guest.billing?.gstin ?? null, billingAddress: v.guest.billing?.address ?? null,
      enquiryId: v.enquiryId ?? null,
    },
    select: { id: true },
  });
  if (v.enquiryId) {
    const now = new Date();
    await db.enquiry.updateMany({ where: { id: v.enquiryId }, data: { contactId: hold.contactId } });
    await db.enquiry.updateMany({ where: { id: v.enquiryId, firstResponseAt: null }, data: { firstResponseAt: now } });
    await db.quote.updateMany({ where: { id: quoteId }, data: { enquiryId: v.enquiryId } });
  }
  if (v.guest.email) await db.contact.updateMany({ where: { id: hold.contactId, email: null }, data: { email: v.guest.email } });
  await ensureStayFolio(db, hold.bookingId);
  let link: string | null = null;
  if (v.payment.mode === "link") {
    const gateway = requireGateway();
    const amount = plan === "FULL" ? total : required!;
    const account = await providerAccount(propertyId, gateway);
    const g = await gateway.createPaymentLink({
      amountPaise: amount, referenceId: `${hold.code}-${plan === "FULL" ? "FULL" : "ADV"}`, description: `FarmFete stay ${hold.code}: ${plan === "FULL" ? "full payment" : "advance to confirm"}`,
      customer: { name: v.guest.name, contact: phone, email: v.guest.email || null }, expireBy: hold.holdExpiresAt,
      callbackUrl: `${(process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "")}/guest/b/${hold.code}`, notes: { booking: hold.code, kind: "checkout" },
    });
    await db.paymentIntent.create({
      data: { organizationId: p.organizationId, propertyId, bookingId: hold.bookingId, providerAccountId: account.id, amountPaise: amount, purpose: "STAY", kind: "CHECKOUT", providerOrderId: g.id, paymentLinkId: g.id, shortUrl: g.short_url, status: "CREATED", expiresAt: hold.holdExpiresAt },
    });
    link = g.short_url;
  }
  // On account confirms at once (nothing required up front); otherwise this just records what's due.
  await settleBooking(db, hold.bookingId, { now: new Date(), trigger: v.payment.mode === "on_account" ? "backoffice.on_account" : "backoffice.created" });
  await audit(db, actor, {
    action: "booking.create_offline", entityType: "Booking", entityId: hold.bookingId, propertyId,
    after: { code: hold.code, type: s.bookingType, ota: v.ota ?? null, plan, requiredPaise: required, totalPaise: total, depositPaise: v.securityDepositPaise, payment: v.payment.mode, discountPaise: s.discountPaise, discountReason: s.discountReason ?? null },
  });
  return { bookingId: hold.bookingId, code: hold.code, totalPaise: total, requiredPaise: required ?? total, paymentLink: link, holdExpiresAt: hold.holdExpiresAt };
});

// ── status actions ──────────────────────────────────────────────────────────

async function transition(db: Db, actor: Actor, b: { id: string; organizationId: string; propertyId: string; status: string }, to: "CHECKED_IN" | "CHECKED_OUT" | "CLOSED" | "NO_SHOW", data: Record<string, unknown>, reason?: string) {
  const r = await db.booking.updateMany({ where: { id: b.id, status: b.status as never }, data: { status: to, ...data } });
  if (!r.count) throw new InvalidRequest("The booking changed meanwhile; reload and try again");
  await db.bookingStatusHistory.createMany({ data: [{ organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id, fromStatus: b.status as never, toStatus: to, trigger: `backoffice.${to.toLowerCase()}`, reason, actorMembershipId: actor.kind === "staff" ? actor.membershipId : null }] });
  await audit(db, actor, { action: `booking.${to.toLowerCase()}`, entityType: "Booking", entityId: b.id, propertyId: b.propertyId, before: { status: b.status }, after: { status: to }, reason });
}

/** Confirm a held booking: needs the up-front amount verified (or "on account"). */
export const confirmBooking = defineOp({ perm: "booking.manage" }, async ({ db }, code: string) => {
  const b = await byCode(db, code);
  const r = await settleBooking(db, b.id, { now: new Date(), trigger: "backoffice.confirm" });
  if (r.confirmed || r.status === "CONFIRMED") return r;
  if (r.conflict) throw new InvalidRequest("The dates were taken meanwhile; move the booking to other dates or another home");
  throw new InvalidRequest(`Not paid enough to confirm: ₹${(r.account.netPaidPaise / 100).toLocaleString("en-IN")} verified of ₹${(r.account.requiredPaise / 100).toLocaleString("en-IN")} needed. Record the payment and have it verified, or send a payment link.`);
});

export const checkIn = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, code: string) => {
  const b = await byCode(db, code);
  if (!["CONFIRMED", "PRE_ARRIVAL"].includes(b.status)) throw new InvalidRequest("Only confirmed bookings can check in");
  const p = await loadProperty(db, b.propertyId);
  if (todayLocal(p.timezone) < iso(b.checkInDate)) throw new InvalidRequest(`Check-in is on ${iso(b.checkInDate)}`);
  await transition(db, actor, b, "CHECKED_IN", { checkedInAt: new Date() });
  await syncBookingTasks(db, b.id);
  await emit(db, { type: "journey.checkin_day", organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id, dedupeKey: `journey.checkin:${b.id}` });
  return { status: "CHECKED_IN" };
});

export const checkOut = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, code: string) => {
  const b = await byCode(db, code);
  if (b.status !== "CHECKED_IN") throw new InvalidRequest("Only checked-in guests can check out");
  await transition(db, actor, b, "CHECKED_OUT", { checkedOutAt: new Date(), actualDepartureAt: new Date() });
  await recogniseBooking(db, b.id, { actorMembershipId: actor.kind === "staff" ? actor.membershipId : null });
  await db.mealService.updateMany({ where: { bookingId: b.id, status: "PLANNED", date: { gt: new Date() } }, data: { status: "CANCELLED" } });
  await syncBookingTasks(db, b.id);
  // GST invoice is issued at check-out for registered sellers (the guest can download it from their page).
  if (actor.kind === "staff" && actor.permissions.has("invoice.manage")) await ensureTaxInvoice(db, b.id);
  return { status: "CHECKED_OUT" };
});

/** Close after check-out: nothing due on the bill and the deposit returned or applied. */
export const closeBooking = defineOp({ perm: "booking.manage" }, async ({ db, actor }, code: string) => {
  const b = await byCode(db, code);
  if (b.status !== "CHECKED_OUT") throw new InvalidRequest("Close a booking after check-out");
  const l = await bookingLedger(db, b.id);
  if (l.duePaise > 0) throw new InvalidRequest(`₹${(l.duePaise / 100).toLocaleString("en-IN")} is still due`);
  if (l.duePaise < 0) throw new InvalidRequest(`The guest is ₹${(-l.duePaise / 100).toLocaleString("en-IN")} in credit; refund it first`);
  if (l.deposit.heldPaise > 0) throw new InvalidRequest(`₹${(l.deposit.heldPaise / 100).toLocaleString("en-IN")} of the security deposit is still held; refund it or apply it to charges`);
  if (l.deposit.pendingPaise > 0) throw new InvalidRequest("A deposit payment is waiting to be verified");
  await db.folio.updateMany({ where: { bookingId: b.id }, data: { isClosed: true, closedAt: new Date() } });
  await transition(db, actor, b, "CLOSED", { closedAt: new Date() });
  return { status: "CLOSED" };
});

/** No-show: from check-in day; the dates are released for resale (Q16). Advance retained (B10). */
export const markNoShow = defineOp({ perm: "booking.manage" }, async ({ db, actor }, code: string, reason: string) => {
  const b = await byCode(db, code);
  if (!["CONFIRMED", "PRE_ARRIVAL"].includes(b.status)) throw new InvalidRequest("Only confirmed bookings can be marked no-show");
  const p = await loadProperty(db, b.propertyId);
  if (todayLocal(p.timezone) < iso(b.checkInDate)) throw new InvalidRequest("A no-show can be marked from the check-in day");
  if (!reason || reason.trim().length < 3) throw new InvalidRequest("Give a reason");
  const before = await bookingSnapshot(db, b.id);
  await releaseBookingClaims(db, { bookingId: b.id, reason: "no_show", now: new Date() });
  await transition(db, actor, b, "NO_SHOW", { noShowAt: new Date() }, reason.trim());
  await db.mealService.updateMany({ where: { bookingId: b.id, status: "PLANNED" }, data: { status: "CANCELLED" } });
  await syncBookingTasks(db, b.id);
  await settleBooking(db, b.id, { now: new Date(), trigger: "backoffice.no_show" });
  await emit(db, { type: "booking.changed", organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id, data: { before, after: await bookingSnapshot(db, b.id), source: "no_show" }, dedupeKey: `booking.no_show:${b.id}` });
  return { status: "NO_SHOW" };
});

// ── modify ──────────────────────────────────────────────────────────────────

export const ModifyInput = z.object({
  wanted: ChangeWanted,
  discountPaise: z.coerce.number().int().min(0).optional(),
  discountReason: z.string().trim().max(300).optional(),
  reason: z.string().trim().min(3, "Say why (shown in the timeline)").max(300),
});

const adj = (v: z.infer<typeof ModifyInput>) => (v.discountPaise === undefined ? undefined : v.discountPaise ? { amountPaise: -v.discountPaise, reason: v.discountReason ?? v.reason } : null);

/** New dates/home/guests/add-ons/meals, re-priced now; shows the difference before saving. */
export const previewModify = defineOp({ perm: "booking.manage" }, async ({ db, actor }, code: string, raw: z.input<typeof ModifyInput>) => {
  const b = await byCode(db, code);
  const v = ModifyInput.parse(raw);
  const r = await priceChange(db, b.id, v.wanted, new Date(), { actor: pricingRole(actor), manualAdjustment: adj(v) });
  return { beforePaise: r.account.duePaise, afterPaise: r.priced.quote.totalPaise, differencePaise: r.differencePaise, paidPaise: r.account.netPaidPaise, quote: r.priced.quote };
});

export const modifyBooking = defineOp({ perm: "booking.manage" }, async ({ db, actor }, code: string, raw: z.input<typeof ModifyInput>) => {
  const a = staffOnly(actor);
  const b = await byCode(db, code);
  const v = ModifyInput.parse(raw);
  const res = await applyChange(db, {
    bookingId: b.id, wanted: v.wanted, now: new Date(), decidedByMembershipId: a.membershipId,
    gateway: a.permissions.has("payment.verify") ? gatewayFromEnv() : null, reason: v.reason, source: "staff", note: v.reason,
    actor: pricingRole(actor), manualAdjustment: adj(v),
  });
  await audit(db, actor, { action: "booking.modified", entityType: "Booking", entityId: b.id, propertyId: b.propertyId, after: { wanted: v.wanted, ...res }, reason: v.reason });
  return res;
});

// ── charges (post-checkout too) ─────────────────────────────────────────────

export const ChargeInput = z.object({
  kind: z.enum(["DAMAGE", "LATE_CHECKOUT", "EARLY_CHECKIN", "ALA_CARTE", "ADDON", "ADJUSTMENT"]),
  description: z.string().trim().min(3).max(200),
  amountPaise: z.coerce.number().int().positive(),
  taxRateBp: z.coerce.number().int().refine((v) => [0, 500, 1200, 1800].includes(v), "GST 0, 5, 12 or 18%"),
  serviceDate: date.optional(),
});

/** Damages and extra charges go on the EXTRAS folio (settled at check-out or from the deposit). */
export const addCharge = defineOp({ perm: "folio.manage" }, async ({ db, actor }, code: string, raw: z.input<typeof ChargeInput>) => {
  const a = staffOnly(actor);
  const b = await byCode(db, code);
  if (!["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN", "CHECKED_OUT"].includes(b.status)) throw new InvalidRequest("Charges can't be added to this booking");
  const v = ChargeInput.parse(raw);
  const before = await bookingSnapshot(db, b.id);
  const folioId = await ensureExtrasFolio(db, b.id);
  const tax = Math.round((v.amountPaise * v.taxRateBp) / 10_000);
  const line = await db.folioLine.create({
    data: {
      organizationId: b.organizationId, propertyId: b.propertyId, folioId, kind: v.kind, serviceDate: new Date(`${v.serviceDate ?? iso(b.checkOutDate)}T00:00:00Z`),
      description: v.description, quantity: 1, unitPricePaise: v.amountPaise, amountPaise: v.amountPaise, taxCategory: v.kind === "ALA_CARTE" ? "FOOD" : "OTHER_SERVICE", taxRateBp: v.taxRateBp, taxPaise: tax,
      sourceType: "manual", approvedByMembershipId: a.membershipId,
    },
    select: { id: true },
  });
  await settleBooking(db, b.id, { now: new Date(), trigger: "backoffice.charge" });
  if (b.status !== "CHECKED_OUT") {
    await emit(db, { type: "booking.changed", organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id, data: { before, after: await bookingSnapshot(db, b.id), source: "charge" }, dedupeKey: `charge:${line.id}` });
  }
  await audit(db, actor, { action: "folio.charge_added", entityType: "FolioLine", entityId: line.id, propertyId: b.propertyId, after: { ...v, taxPaise: tax, booking: b.code } });
  return { id: line.id };
});

export const voidCharge = defineOp({ perm: "folio.manage" }, async ({ db, actor }, lineId: string, reason: string) => {
  const a = staffOnly(actor);
  if (!reason || reason.trim().length < 3) throw new InvalidRequest("Give a reason");
  const l = await db.folioLine.findUnique({ where: { id: lineId }, select: { id: true, voidedAt: true, folio: { select: { kind: true, isClosed: true, bookingId: true, propertyId: true } } } });
  if (!l) throw new NotFound("Charge not found");
  if (l.folio.kind !== "EXTRAS") throw new InvalidRequest("Stay charges change through Modify (re-priced by the engine)");
  if (l.folio.isClosed || l.voidedAt) throw new InvalidRequest("This charge can't be voided");
  await db.folioLine.update({ where: { id: lineId }, data: { voidedAt: new Date(), voidReason: reason.trim(), approvedByMembershipId: a.membershipId }, select: { id: true } });
  await settleBooking(db, l.folio.bookingId, { now: new Date(), trigger: "backoffice.void_charge" });
  await audit(db, actor, { action: "folio.charge_voided", entityType: "FolioLine", entityId: lineId, propertyId: l.folio.propertyId, reason });
});

/** The refundable deposit asked for (tracked apart from the bill). */
export const setSecurityDeposit = defineOp({ perm: "booking.manage" }, async ({ db, actor }, code: string, amountPaise: number) => {
  const b = await byCode(db, code);
  if (!Number.isInteger(amountPaise) || amountPaise < 0) throw new InvalidRequest("Enter the deposit in rupees");
  await db.booking.update({ where: { id: b.id }, data: { securityDepositPaise: amountPaise }, select: { id: true } });
  await audit(db, actor, { action: "booking.deposit_set", entityType: "Booking", entityId: b.id, propertyId: b.propertyId, after: { securityDepositPaise: amountPaise } });
});

// ── notes ───────────────────────────────────────────────────────────────────

export const addNote = defineOp({ perm: "crm.manage" }, async ({ db, actor }, code: string, body: string, pinned: boolean = false) => {
  const a = staffOnly(actor);
  const b = await byCode(db, code);
  const text = body.trim();
  if (text.length < 2) throw new InvalidRequest("Write the note");
  const n = await db.contactNote.create({ data: { organizationId: b.organizationId, contactId: b.contactId, bookingId: b.id, body: text.slice(0, 4000), isPinned: pinned, authorMembershipId: a.membershipId }, select: { id: true } });
  return n;
});

// ── task board ──────────────────────────────────────────────────────────────

export const taskBoard = defineOp({ perm: "task.read" }, async ({ db }, from: string, days: number = 3) => {
  assertDate(from);
  const start = new Date(`${addDays(from, -1)}T18:30:00Z`); // from IST midnight
  const end = new Date(`${addDays(from, days - 1)}T18:30:00Z`);
  const tasks = await db.task.findMany({
    where: { dueAt: { gte: start, lt: end }, state: { not: "CANCELLED" } },
    select: { id: true, title: true, kind: true, state: true, priority: true, dueAt: true, assigneeRole: true, assignee: { select: { displayName: true } }, unit: { select: { name: true } }, booking: { select: { code: true } } },
    orderBy: { dueAt: "asc" },
  });
  const overdue = await db.task.findMany({
    where: { dueAt: { lt: start }, state: { notIn: ["CANCELLED", "APPROVED", "SUBMITTED"] } },
    select: { id: true, title: true, kind: true, state: true, priority: true, dueAt: true, assigneeRole: true, assignee: { select: { displayName: true } }, unit: { select: { name: true } }, booking: { select: { code: true } } },
    orderBy: { dueAt: "asc" }, take: 50,
  });
  return { tasks, overdue };
});

export const setTaskState = defineOp({ perm: ["task.work", "task.manage"] }, async ({ db, actor }, taskId: string, state: "IN_PROGRESS" | "SUBMITTED" | "APPROVED" | "CANCELLED") => {
  const a = staffOnly(actor);
  const t = await db.task.findUnique({ where: { id: taskId }, select: { id: true, state: true, propertyId: true, photoRequired: true } });
  if (!t) throw new NotFound("Task not found");
  if ((state === "APPROVED" || state === "CANCELLED") && !a.permissions.has("task.manage")) throw new AccessDenied();
  if (state === "SUBMITTED" && t.photoRequired) throw new InvalidRequest("This task needs a photo: open it and send it with a photo");
  const now = new Date();
  await db.task.update({
    where: { id: taskId },
    data: { state, ...(state === "IN_PROGRESS" ? { startedAt: now, assigneeMembershipId: a.membershipId } : {}), ...(state === "SUBMITTED" ? { submittedAt: now, assigneeMembershipId: a.membershipId } : {}), ...(state === "APPROVED" ? { approvedAt: now, verifierMembershipId: a.membershipId } : {}) },
    select: { id: true },
  });
  await audit(db, actor, { action: `task.${state.toLowerCase()}`, entityType: "Task", entityId: taskId, propertyId: t.propertyId, before: { state: t.state }, after: { state } });
});

/** Proposed cancellation refund (policy), shown in the cancel dialog. */
export const cancelPreview = defineOp({ perm: "booking.manage" }, async ({ db }, code: string) => {
  const b = await byCode(db, code);
  return cancellationQuote(db, b.id, new Date());
});


