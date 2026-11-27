// access: public-system — website checkout. Visitors aren't signed in, so these run as the
// system after strict input validation. The phone number must have been verified by OTP in
// this browser (the caller passes the verified number from the auth session); money is only
// ever counted when Razorpay itself reports it (webhook or a server-side fetch), never from
// what the browser says.
import "server-only";
import { PRIVACY_NOTICE_VERSION } from "@/lib/privacy";
import { z } from "zod";
import { systemPrisma } from "@/lib/db/client";
import type { Db } from "@/lib/db/scoped";
import { assertDate, nightsBetween, todayLocal } from "@/lib/format/dates";
import { toE164 } from "@/lib/format/phone";
import { upfrontFor, type PaymentPlan } from "@/lib/payments/plan";
import { verifyCheckoutSignature } from "@/lib/payments/signature";
import type { Attribution } from "@/lib/attribution";
import { expireCheckoutHold, InvalidRequest, loadProperty, placeHold, searchAvailability } from "@/server/availability/engine";
import { propertyBySlug } from "@/server/availability/public";
import { assertBookable, priceStay, saveQuote } from "@/server/pricing/quote";
import { keySecret, requireGateway, type PaymentGateway } from "./gateway";
import { currentPolicy, ensureStayFolio, providerAccountFor, recordGatewayReceipt, settleBooking, systemAudit } from "./settle";

const date = z.string().refine((d) => { try { assertDate(d); return true; } catch { return false; } }, "Invalid date");
const ages = z.array(z.coerce.number().int().min(0).max(17)).max(20).default([]);

const Party = z.object({
  property: z.string().min(1).max(60),
  checkIn: date,
  checkOut: date,
  adults: z.coerce.number().int().min(1).max(60),
  childAges: ages,
  pets: z.coerce.number().int().min(0).max(10).default(0),
});
const stay = <T extends z.ZodType<{ checkIn: string; checkOut: string }>>(s: T) =>
  s.refine((v) => v.checkOut > v.checkIn, { path: ["checkOut"], message: "Check-out must be after check-in" })
    .refine((v) => nightsBetween(v.checkIn, v.checkOut) <= 30, { path: ["checkOut"], message: "Book up to 30 nights online" });

export const CheckoutOptionsInput = stay(Party);

const Selection = Party.extend({
  unitId: z.string().uuid(),
  mealPlan: z.string().trim().max(10).optional(),
  promoCode: z.string().trim().max(40).optional(),
  addOns: z.array(z.object({ addOnId: z.string().uuid(), quantity: z.coerce.number().int().min(1).max(20) })).max(20).default([]),
});
export const CheckoutQuoteInput = stay(Selection);

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const StartCheckoutInput = stay(
  Selection.extend({
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(8).max(30),
    email: z.string().trim().toLowerCase().email().max(160),
    occasion: z.string().trim().max(60).optional(),
    arrivalEta: z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 14:30").optional(),
    specialRequests: z.string().trim().max(1000).optional(),
    billing: z.object({
      name: z.string().trim().min(2).max(160),
      gstin: z.string().trim().toUpperCase().regex(GSTIN, "That GSTIN doesn't look right"),
      address: z.string().trim().min(10).max(400),
    }).optional(),
    acceptPolicies: z.literal(true, { error: "Please accept the house rules, cancellation policy, terms and privacy notice" }),
    plan: z.enum(["FULL", "ADVANCE"]),
  }),
);
export type StartCheckout = z.input<typeof StartCheckoutInput>;

const DEFAULT_SLUG = () => process.env.NEXT_PUBLIC_DEFAULT_ORG_SLUG ?? "farmfete";

/** Step 1: which homes are free for the party, each with its full Direct price (min-stay rules applied). */
export async function checkoutOptions(raw: unknown) {
  const input = CheckoutOptionsInput.parse(raw);
  const propertyId = await propertyBySlug(input.property);
  return systemPrisma().$transaction(async (db) => {
    const rows = await searchAvailability(db, { propertyId, window: { checkIn: input.checkIn, checkOut: input.checkOut }, guests: input.adults, onlySellable: true });
    const out = [];
    for (const r of rows) {
      if (!r.available) {
        out.push({ unitId: r.unitId, name: r.name, kind: r.kind, sleeps: r.maxOccupancy, available: false as const, reason: "Booked for these dates" });
        continue;
      }
      try {
        const { quote } = await priceStay(db, {
          propertyId, unitId: r.unitId, channel: "DIRECT", checkIn: input.checkIn, checkOut: input.checkOut,
          adults: input.adults, childAges: input.childAges, pets: input.pets, actor: "guest",
        });
        out.push({
          unitId: r.unitId, name: r.name, kind: r.kind, sleeps: r.maxOccupancy, available: quote.bookable,
          reason: quote.restrictions.map((x) => x.message).join(". ") || null, quote: publicQuoteView(quote),
        });
      } catch (err) {
        if (!(err instanceof InvalidRequest)) throw err;
        out.push({ unitId: r.unitId, name: r.name, kind: r.kind, sleeps: r.maxOccupancy, available: false as const, reason: err.message });
      }
    }
    return out;
  }, { timeout: 20_000 });
}

type EngineQuote = Awaited<ReturnType<typeof priceStay>>["quote"];
function publicQuoteView(q: EngineQuote) {
  return {
    unitName: q.unitName, checkIn: q.checkIn, checkOut: q.checkOut, nights: q.nights, guests: q.guests,
    lines: q.lines.map((l) => ({ kind: l.kind, description: l.description, amountPaise: l.amountPaise, taxPaise: l.taxPaise, addOnId: l.addOnId ?? null })),
    taxes: q.taxes, subtotalPaise: q.subtotalPaise, discountPaise: q.discountPaise, taxPaise: q.taxPaise, totalPaise: q.totalPaise,
    taxProvisional: q.taxProvisional, promo: q.promo, restrictions: q.restrictions.map((r) => r.message), bookable: q.bookable,
  };
}
export type CheckoutQuoteView = ReturnType<typeof publicQuoteView>;

async function sellableAddOnIds(db: Db, propertyId: string, ids: string[]) {
  if (!ids.length) return;
  const ok = await db.addOn.count({ where: { propertyId, id: { in: ids }, isActive: true, sellOnline: true } });
  if (ok !== new Set(ids).size) throw new InvalidRequest("One of those add-ons can't be booked online");
}

/** Steps 2–3: the live price for a chosen home with add-ons, meal plan and promo code, plus the payment options. */
export async function checkoutQuote(raw: unknown) {
  const input = CheckoutQuoteInput.parse(raw);
  const propertyId = await propertyBySlug(input.property);
  return systemPrisma().$transaction(async (db) => {
    await sellableAddOnIds(db, propertyId, input.addOns.map((a) => a.addOnId));
    const { quote } = await priceStay(db, {
      propertyId, unitId: input.unitId, channel: "DIRECT", checkIn: input.checkIn, checkOut: input.checkOut, adults: input.adults,
      childAges: input.childAges, pets: input.pets, mealPlanCode: input.mealPlan || null, promoCode: input.promoCode || null, addOns: input.addOns, actor: "guest",
    });
    const p = await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { advancePercentBp: true, checkoutHoldMinutes: true } });
    return {
      quote: publicQuoteView(quote),
      payment: {
        advancePercent: p.advancePercentBp / 100,
        advancePaise: p.advancePercentBp > 0 ? upfrontFor(quote.totalPaise, "ADVANCE", p.advancePercentBp) : null,
        fullPaise: quote.totalPaise,
        holdMinutes: p.checkoutHoldMinutes,
      },
    };
  }, { timeout: 20_000 });
}

/** The add-ons a guest can pick online, and the policies they accept at step 3. */
export async function checkoutExtras(slug = DEFAULT_SLUG()) {
  const propertyId = await propertyBySlug(slug);
  return systemPrisma().$transaction(async (db) => {
    const addOns = await db.addOn.findMany({
      where: { propertyId, isActive: true, sellOnline: true },
      select: { id: true, name: true, description: true, pricePaise: true, priceType: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    const mealPlans = await db.mealPlanDef.findMany({ where: { propertyId, isActive: true }, select: { code: true, name: true, meals: true, adultPricePaise: true, childPricePaise: true }, orderBy: { adultPricePaise: "asc" } });
    const houseRules = await currentPolicy(db, propertyId, "HOUSE_RULES");
    const cancellation = await currentPolicy(db, propertyId, "CANCELLATION");
    const p = await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { advancePercentBp: true, checkoutHoldMinutes: true } });
    return {
      addOns, mealPlans,
      policies: {
        houseRules: houseRules && { version: houseRules.version, status: houseRules.status, title: houseRules.title, body: houseRules.body },
        cancellation: cancellation && { version: cancellation.version, status: cancellation.status, title: cancellation.title, body: cancellation.body },
      },
      advancePercent: p.advancePercentBp / 100,
      holdMinutes: p.checkoutHoldMinutes,
    };
  });
}

/**
 * Step 4: hold the dates (15 minutes, property setting), freeze the price, and open a
 * Razorpay order for the advance or the full amount. Two guests racing for the same dates:
 * exactly one gets the hold. The booking confirms only when Razorpay reports the payment.
 */
export async function startCheckout(
  raw: unknown,
  ctx: { verifiedPhone: string | null; authUserId: string | null; attribution?: Attribution | null; now?: Date; gateway?: PaymentGateway },
) {
  const input = StartCheckoutInput.parse(raw);
  const now = ctx.now ?? new Date();
  const phone = toE164(input.phone);
  if (!phone) throw new InvalidRequest("That phone number doesn't look right");
  if (!ctx.verifiedPhone || toE164(ctx.verifiedPhone) !== phone) throw new InvalidRequest("Please verify your phone number with the code we sent");
  const gateway = ctx.gateway ?? requireGateway();
  const propertyId = await propertyBySlug(input.property);
  const db = systemPrisma();

  const held = await db.$transaction(async (tx) => {
    await sellableAddOnIds(tx, propertyId, input.addOns.map((a) => a.addOnId));
    // A returning guest (known by their verified phone) gets the repeat-guest discount here.
    const org = (await tx.property.findUniqueOrThrow({ where: { id: propertyId }, select: { organizationId: true } })).organizationId;
    const known = await tx.contact.findFirst({ where: { organizationId: org, phoneE164: phone, mergedIntoId: null }, select: { id: true } });
    const priced = await priceStay(tx, {
      contactId: known?.id ?? null,
      propertyId, unitId: input.unitId, channel: "DIRECT", checkIn: input.checkIn, checkOut: input.checkOut, adults: input.adults,
      childAges: input.childAges, pets: input.pets, mealPlanCode: input.mealPlan || null, promoCode: input.promoCode || null,
      addOns: input.addOns, actor: "guest", now,
    });
    assertBookable(priced.quote);
    const { quoteId } = await saveQuote(tx, priced, { accept: true, now });
    const hold = await placeHold(tx, {
      propertyId, unitId: input.unitId, window: { checkIn: input.checkIn, checkOut: input.checkOut }, adults: input.adults, childAges: input.childAges,
      guest: { name: input.name, phone, email: input.email }, kind: "checkout", now, attribution: ctx.attribution ?? null,
      priced: { quoteId, ratePlanId: priced.ratePlanId, mealPlanId: priced.mealPlanId, occupancy: priced.quote.guests.occupancy },
    });
    await tx.quote.update({ where: { id: quoteId }, data: { contactId: hold.contactId }, select: { id: true } });
    const p = await tx.property.findUniqueOrThrow({ where: { id: propertyId }, select: { advancePercentBp: true, organizationId: true } });
    const plan: PaymentPlan = input.plan === "ADVANCE" && p.advancePercentBp > 0 ? "ADVANCE" : "FULL";
    const total = priced.quote.totalPaise;
    const upfront = upfrontFor(total, plan, p.advancePercentBp);
    await tx.booking.update({
      where: { id: hold.bookingId },
      data: {
        occasion: input.occasion || null, arrivalEta: input.arrivalEta || null, specialRequests: input.specialRequests || null,
        billingName: input.billing?.name ?? null, billingGstin: input.billing?.gstin ?? null, billingAddress: input.billing?.address ?? null,
        policyAcceptedAt: now, paymentPlan: plan, requiredUpfrontPaise: plan === "ADVANCE" ? upfront : null,
        policySnapshot: {
          acceptedAt: now.toISOString(),
          houseRules: await currentPolicy(tx, propertyId, "HOUSE_RULES").then((x) => x && { version: x.version, status: x.status }),
          cancellation: await currentPolicy(tx, propertyId, "CANCELLATION").then((x) => x && { version: x.version, status: x.status, rules: x.rules }),
        },
      },
      select: { id: true },
    });
    // Contact details the guest just gave (an existing contact keeps its name; the email fills a gap).
    const c = await tx.contact.findUniqueOrThrow({ where: { id: hold.contactId }, select: { email: true, authUserId: true, organizationId: true, gstin: true, companyName: true } });
    const link = ctx.authUserId && !c.authUserId
      ? !(await tx.contact.findFirst({ where: { organizationId: c.organizationId, authUserId: ctx.authUserId }, select: { id: true } }))
      : false;
    await tx.contact.update({
      where: { id: hold.contactId },
      data: {
        ...(c.email ? {} : { email: input.email }),
        ...(link ? { authUserId: ctx.authUserId } : {}),
        ...(input.billing && !c.gstin ? { gstin: input.billing.gstin, companyName: c.companyName ?? input.billing.name } : {}),
      },
      select: { id: true },
    });
    // DPDP: the privacy notice the guest accepted, by version
    await tx.contactConsent.create({ data: { organizationId: c.organizationId, propertyId, contactId: hold.contactId, purpose: "DATA_PROCESSING", state: "GRANTED", source: "website_checkout", noticeVersion: PRIVACY_NOTICE_VERSION, capturedAt: now }, select: { id: true } });
    await ensureStayFolio(tx, hold.bookingId);
    const account = await providerAccountFor(tx, propertyId, gateway);
    await systemAudit(tx, {
      organizationId: p.organizationId, propertyId, action: "booking.checkout_started", entityType: "Booking", entityId: hold.bookingId,
      after: { plan, upfrontPaise: upfront, totalPaise: total, policiesAcceptedAt: now.toISOString() },
    });
    return { ...hold, quoteId, plan, total, upfront, providerAccountId: account.id, organizationId: p.organizationId };
  }, { timeout: 20_000 });

  // Network call outside the database transaction; if Razorpay is down, give the dates back.
  let order;
  try {
    order = await gateway.createOrder({ amountPaise: held.upfront, receipt: held.code, notes: { booking: held.code, plan: held.plan } });
  } catch (err) {
    await db.$transaction((tx) => expireCheckoutHold(tx, { bookingId: held.bookingId, reason: "gateway_order_failed", now }));
    throw err;
  }
  await db.paymentIntent.create({
    data: {
      organizationId: held.organizationId, propertyId, bookingId: held.bookingId, providerAccountId: held.providerAccountId,
      amountPaise: held.upfront, purpose: "STAY", kind: "CHECKOUT", providerOrderId: order.id, status: "CREATED", expiresAt: held.holdExpiresAt,
    },
  });
  return {
    code: held.code, orderId: order.id, keyId: gateway.keyId, amountPaise: held.upfront, totalPaise: held.total, plan: held.plan,
    holdExpiresAt: held.holdExpiresAt, prefill: { name: input.name, email: input.email, contact: phone },
  };
}

/**
 * Asks Razorpay (server to server) what happened to an order and records any captured
 * payment. Used after the browser callback, by the reconcile job, and by the status page —
 * so a booking still confirms if the webhook is late or lost. Idempotent.
 */
export async function reconcileOrder(orderId: string, opts: { now?: Date; gateway?: PaymentGateway } = {}) {
  const gateway = opts.gateway ?? requireGateway();
  const now = opts.now ?? new Date();
  const db = systemPrisma();
  const intent = await db.paymentIntent.findFirst({ where: { providerOrderId: orderId }, select: { id: true } });
  if (!intent) return { recorded: 0 };
  const payments = await gateway.fetchOrderPayments(orderId);
  let recorded = 0;
  for (const p of payments.filter((x) => x.status === "captured")) {
    const r = await db.$transaction(async (tx) => {
      const res = await recordGatewayReceipt(tx, { intentId: intent.id, paymentId: p.id, amountPaise: p.amount, at: p.created_at ? new Date(p.created_at * 1000) : now });
      const i = await tx.paymentIntent.findUniqueOrThrow({ where: { id: intent.id }, select: { bookingId: true } });
      if (!res.duplicate) await settleBooking(tx, i.bookingId, { now, trigger: "payments.reconcile" });
      return res;
    }, { timeout: 20_000 });
    if (!r.duplicate) recorded++;
  }
  await db.paymentIntent.update({ where: { id: intent.id }, data: { lastCheckedAt: now }, select: { id: true } });
  return { recorded };
}

/** The browser says Razorpay accepted the payment: check its signature, then ask Razorpay. */
export async function checkoutCallback(raw: unknown, opts: { gateway?: PaymentGateway; secret?: string } = {}) {
  const v = z.object({ orderId: z.string().min(5).max(60), paymentId: z.string().min(5).max(60), signature: z.string().min(10).max(200) }).parse(raw);
  if (!verifyCheckoutSignature(v, opts.secret ?? keySecret())) throw new InvalidRequest("Payment signature didn't match");
  await systemPrisma().paymentIntent.updateMany({ where: { providerOrderId: v.orderId, status: "CREATED" }, data: { status: "PENDING" } });
  return reconcileOrder(v.orderId, { gateway: opts.gateway });
}

/** The guest closed the payment window or the payment failed: release the dates now. */
export async function abandonCheckout(raw: unknown, now = new Date()) {
  const v = z.object({ orderId: z.string().min(5).max(60), reason: z.enum(["dismissed", "failed"]) }).parse(raw);
  return systemPrisma().$transaction(async (tx) => {
    const intent = await tx.paymentIntent.findFirst({ where: { providerOrderId: v.orderId, kind: "CHECKOUT" }, select: { id: true, bookingId: true, status: true } });
    if (!intent || intent.status === "SUCCEEDED") return { released: false };
    await tx.paymentIntent.update({ where: { id: intent.id }, data: { status: v.reason === "failed" ? "FAILED" : "CANCELLED" }, select: { id: true } });
    return { released: await expireCheckoutHold(tx, { bookingId: intent.bookingId, reason: `payment_${v.reason}`, now }) };
  });
}

/**
 * The thank-you page polls this. The order id is the capability (only the browser that paid
 * has it), and the answer is minimal: no names, no amounts beyond what this guest just paid.
 */
export async function checkoutStatus(raw: unknown) {
  const v = z.object({ code: z.string().min(4).max(20), orderId: z.string().min(5).max(60) }).parse(raw);
  const intent = await systemPrisma().paymentIntent.findFirst({
    where: { providerOrderId: v.orderId, booking: { code: v.code.toUpperCase() } },
    select: { status: true, amountPaise: true, booking: { select: { code: true, status: true, paymentState: true, checkInDate: true, checkOutDate: true } } },
  });
  if (!intent) throw new InvalidRequest("We couldn't find that payment");
  const b = intent.booking;
  return {
    code: b.code, status: b.status, paymentState: b.paymentState, intent: intent.status, amountPaise: intent.amountPaise,
    checkIn: b.checkInDate.toISOString().slice(0, 10), checkOut: b.checkOutDate.toISOString().slice(0, 10),
  };
}

/** The property's local today (for pages outside a cached scope). */
export async function checkoutToday(now = new Date()) {
  const propertyId = await propertyBySlug(DEFAULT_SLUG());
  const p = await systemPrisma().$transaction((tx) => loadProperty(tx, propertyId));
  return todayLocal(p.timezone, now);
}
