/**
 * Guest booking flow end to end against the real database and a local Razorpay stand-in
 * (same HTTP API, same signatures). Search → add-ons → pay the advance → the signed webhook
 * confirms → the booking is visible to admin, kitchen and caretaker; then the balance link,
 * failures and late payments, refunds, the guest portal, changes and cancellation.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {}, revalidateTag: () => {}, revalidatePath: () => {} }));

import { randomUUID } from "node:crypto";
import { loadActor, type GuestActor } from "@/lib/access/actor";
import { addDays } from "@/lib/format/dates";
import { checkoutCallback, checkoutExtras, checkoutOptions, checkoutQuote, checkoutStatus, startCheckout, type StartCheckout } from "@/server/payments/checkout";
import { processRazorpayWebhook } from "@/server/payments/webhook";
import { setGatewayForTests } from "@/server/payments/gateway";
import { bookingMoney, refundBooking, sendQueuedRefund } from "@/server/payments/admin";
import { bookingDetail } from "@/server/availability/ops";
import { mealBoard } from "@/server/kitchen/meal-board";
import { todayBoard } from "@/server/caretaker/today";
import { myBooking, myBookings } from "@/server/guest/bookings";
import { cancelMine, myCancellationQuote, myDocument, payBalance, quoteMyChange, requestChange, submitPreArrival } from "@/server/guest/self-service";
import { changeRequests, decideChange, previewChange } from "@/server/bookings/changes";
import { PRIVACY_NOTICE_VERSION } from "@/lib/privacy";
import { paidButNotConfirmed, runPaymentReconcile, runPreArrival } from "@/jobs/payments";
import { runDispatcher, runGuestJourney } from "@/jobs/notifications";
import { releaseExpiredHolds } from "@/server/availability/engine";
import { memoryStorage } from "@/server/storage";
import { db, seed, staffActor } from "../support/actors";
import { startFakeRazorpay, type FakeRazorpay, type SignedWebhook } from "../support/fake-razorpay";

let rzp: FakeRazorpay;
beforeAll(async () => {
  rzp = await startFakeRazorpay();
  setGatewayForTests(rzp.gateway);
});
afterAll(async () => {
  setGatewayForTests(null);
  await rzp.close();
});

const deliver = (w: SignedWebhook, signature = w.signature) => processRazorpayWebhook(w.body, { signature, eventId: w.eventId }, { secret: rzp.webhookSecret });
const slug = async () => (await db().property.findUniqueOrThrow({ where: { id: seed().propertyId }, select: { slug: true } })).slug;
let phoneN = 0;
const phone = () => `+9198${String(70_000_000 + phoneN++).padStart(8, "0")}`;
const unitId = async (name: string) => (await db().unit.findFirstOrThrow({ where: { propertyId: seed().propertyId, name }, select: { id: true } })).id;

async function checkout(over: Partial<StartCheckout> & { checkIn: string; checkOut: string; unitId: string }, ctx: { verified?: string | null; authUserId?: string } = {}) {
  const ph = (over.phone as string | undefined) ?? phone();
  const input: StartCheckout = {
    property: await slug(), adults: 2, childAges: [], pets: 0, addOns: [], name: "Asha Rao", phone: ph, email: `g${phoneN}@example.com`,
    acceptPolicies: true, plan: "ADVANCE", ...over,
  };
  return startCheckout(input, { verifiedPhone: ctx.verified === undefined ? ph : ctx.verified, authUserId: ctx.authUserId ?? randomUUID(), gateway: rzp.gateway });
}
const booking = (code: string) =>
  db().booking.findFirstOrThrow({ where: { code }, select: { id: true, status: true, paymentState: true, requiredUpfrontPaise: true, balanceDuePaise: true, policyAcceptedAt: true, contactId: true, contact: { select: { authUserId: true } } } });

describe("checkout → advance → webhook confirms → staff see it", () => {
  const checkIn = "2036-02-10";
  const checkOut = "2036-02-12";
  let code = "";
  let orderId = "";
  let advance = 0;
  let total = 0;
  let guest: GuestActor;

  it("step 1 lists free homes with prices and enforces stay rules", async () => {
    const opts = await checkoutOptions({ property: await slug(), checkIn, checkOut, adults: 2, childAges: [7] });
    const vanity = opts.find((o) => o.name === "The Vanity");
    expect(vanity?.available).toBe(true);
    expect(vanity && "quote" in vanity && vanity.quote?.totalPaise).toBeGreaterThan(0);
    // a home that can't fit the party isn't offered
    expect((await checkoutOptions({ property: await slug(), checkIn, checkOut, adults: 9 })).some((o) => o.name === "The Nest")).toBe(false);
  });

  it("step 2 prices add-ons live and offers the advance", async () => {
    const extras = await checkoutExtras(await slug());
    const bonfire = extras.addOns.find((a) => a.name === "Bonfire evening")!;
    expect(extras.policies.houseRules?.body).toMatch(/Pets are welcome/);
    const base = await checkoutQuote({ property: await slug(), unitId: await unitId("The Vanity"), checkIn, checkOut, adults: 2, childAges: [7], mealPlan: "MAP" });
    const withFire = await checkoutQuote({ property: await slug(), unitId: await unitId("The Vanity"), checkIn, checkOut, adults: 2, childAges: [7], mealPlan: "MAP", addOns: [{ addOnId: bonfire.id, quantity: 1 }] });
    expect(withFire.quote.totalPaise).toBeGreaterThan(base.quote.totalPaise);
    expect(withFire.quote.lines.some((l) => l.kind === "ADDON" && l.description.startsWith("Bonfire"))).toBe(true);
    expect(withFire.payment.advancePercent).toBe(30);
    expect(withFire.payment.advancePaise).toBe(Math.ceil((withFire.quote.totalPaise * 0.3) / 100) * 100);
    advance = withFire.payment.advancePaise!;
    total = withFire.quote.totalPaise;
  });

  it("refuses to hold without a verified phone or accepted policies", async () => {
    const u = await unitId("The Vanity");
    await expect(checkout({ unitId: u, checkIn, checkOut }, { verified: null })).rejects.toThrow(/verify your phone/);
    await expect(checkout({ unitId: u, checkIn, checkOut }, { verified: "+919000000001" })).rejects.toThrow(/verify your phone/);
    await expect(checkout({ unitId: u, checkIn, checkOut, acceptPolicies: false as never })).rejects.toThrow();
  });

  it("step 4 holds the dates and opens a Razorpay order for the advance", async () => {
    const extras = await checkoutExtras(await slug());
    const bonfire = extras.addOns.find((a) => a.name === "Bonfire evening")!;
    const authUserId = randomUUID();
    const r = await checkout({
      unitId: await unitId("The Vanity"), checkIn, checkOut, childAges: [7], mealPlan: "MAP", addOns: [{ addOnId: bonfire.id, quantity: 1 }],
      occasion: "Anniversary", arrivalEta: "13:30", billing: { name: "Rao Consulting LLP", gstin: "27AAAPL1234C1ZV", address: "12 Hill Road, Bandra West, Mumbai 400050" },
    }, { authUserId });
    code = r.code;
    orderId = r.orderId;
    expect(r.amountPaise).toBe(advance);
    expect(r.totalPaise).toBe(total);
    expect(rzp.orders.get(orderId)?.amount).toBe(advance);
    const b = await booking(code);
    expect(b.status).toBe("AWAITING_PAYMENT");
    expect(b.requiredUpfrontPaise).toBe(advance);
    expect(b.policyAcceptedAt).toBeInstanceOf(Date);
    expect(b.contact.authUserId).toBe(authUserId);
    // DPDP: the consent to process their data is recorded with the notice version they saw
    const consent = await db().contactConsent.findFirst({ where: { contact: { authUserId }, purpose: "DATA_PROCESSING" }, select: { state: true, noticeVersion: true, source: true } });
    expect(consent).toMatchObject({ noticeVersion: PRIVACY_NOTICE_VERSION, source: "website_checkout" });
    const claims = await db().resourceClaim.findMany({ where: { active: true, bookingUnit: { bookingId: b.id } }, select: { kind: true, holdExpiresAt: true } });
    expect(claims.length).toBeGreaterThan(0);
    expect(claims.every((c) => c.kind === "CHECKOUT_HOLD" && c.holdExpiresAt)).toBe(true);
    // the dates are taken while held
    await expect(checkout({ unitId: await unitId("The Vanity"), checkIn, checkOut })).rejects.toThrow(/no longer available/);
    const g = await loadActor(db(), authUserId);
    if (g.kind !== "guest") throw new Error("guest login not linked");
    guest = g;
  });

  it("the browser's word alone confirms nothing", async () => {
    await expect(checkoutCallback({ orderId, paymentId: "pay_forged0000001", signature: "00".repeat(32) }, { gateway: rzp.gateway, secret: rzp.keySecret })).rejects.toThrow(/signature/);
    // a correctly signed callback for a payment Razorpay doesn't have records nothing either
    const res = await checkoutCallback({ orderId, paymentId: "pay_notreal000001", signature: rzp.checkoutSignature(orderId, "pay_notreal000001") }, { gateway: rzp.gateway, secret: rzp.keySecret });
    expect(res.recorded).toBe(0);
    expect((await booking(code)).status).toBe("AWAITING_PAYMENT");
  });

  it("a forged webhook is rejected and not stored", async () => {
    const { webhook } = rzp.pay(orderId);
    const forged = await deliver(webhook, "ab".repeat(32));
    expect(forged.status).toBe(401);
    expect(await db().webhookEvent.count({ where: { eventId: webhook.eventId } })).toBe(0);
    expect((await booking(code)).status).toBe("AWAITING_PAYMENT");

    // the genuine one confirms the booking and books the money
    const ok = await deliver(webhook);
    expect(ok).toMatchObject({ status: 200, body: { result: "booking confirmed" } });
    const b = await booking(code);
    expect(b.status).toBe("CONFIRMED");
    expect(b.paymentState).toBe("PARTIALLY_PAID");
    expect(b.balanceDuePaise).toBe(total - advance);
    const claims = await db().resourceClaim.findMany({ where: { active: true, bookingUnit: { bookingId: b.id } }, select: { kind: true, holdExpiresAt: true } });
    expect(claims.every((c) => c.kind === "BOOKING" && c.holdExpiresAt === null)).toBe(true);

    // receipt + allocation + balanced journal: Dr Razorpay settlement, Cr Guest advances (accrual: revenue at check-out)
    const receipt = await db().receipt.findFirstOrThrow({ where: { receiptAllocations: { some: { bookingId: b.id } } }, select: { amountPaise: true, status: true, method: true, receiptNumber: true, journalEntryId: true } });
    expect(receipt).toMatchObject({ amountPaise: advance, status: "VERIFIED", method: "GATEWAY" });
    expect(receipt.receiptNumber).toMatch(/^RCPT\/\d{4}-\d{2}\/\d{4}$/);
    const lines = await db().journalLine.findMany({ where: { journalEntryId: receipt.journalEntryId! }, select: { debitPaise: true, creditPaise: true, account: { select: { code: true } } } });
    expect(lines.reduce((s, l) => s + l.debitPaise, 0)).toBe(advance);
    expect(lines.reduce((s, l) => s + l.creditPaise, 0)).toBe(advance);
    expect(lines.find((l) => l.debitPaise > 0)?.account.code).toBe("1030");
    expect(lines.map((l) => l.account.code).sort()).toEqual(["1030", "2010"]);
    // the booking's own guest confirmation and staff alerts are queued once
    await runDispatcher();
    expect(await db().notification.count({ where: { bookingId: b.id, event: "booking.confirmed", channel: "WHATSAPP", audience: "guest" } })).toBe(1);
    expect(await db().notification.count({ where: { bookingId: b.id, event: "booking.confirmed", channel: "EMAIL", audience: "guest" } })).toBe(1);
  });

  it("webhooks are idempotent: the same event, or another event for the same payment, changes nothing", async () => {
    const before = await db().receipt.count({ where: { receiptAllocations: { some: { booking: { code } } } } });
    const p = [...rzp.orders.values()].find((o) => o.id === orderId)!;
    expect(p.status).toBe("paid");
    const payment = (await rzp.gateway.fetchOrderPayments(orderId))[0];
    const replay = { body: JSON.stringify({ event: "order.paid", payload: { payment: { entity: payment }, order: { entity: { id: orderId } } } }), eventId: "evt_other_for_same_payment" };
    const r = await deliver({ ...replay, signature: (await import("@/lib/payments/signature")).hmacHex(rzp.webhookSecret, replay.body) });
    expect(r.body.result).toBe("duplicate payment");
    const again = await deliver({ ...replay, signature: (await import("@/lib/payments/signature")).hmacHex(rzp.webhookSecret, replay.body) });
    expect(again.body.result).toBe("duplicate");
    expect(await db().receipt.count({ where: { receiptAllocations: { some: { booking: { code } } } } })).toBe(before);
  });

  it("is visible in the admin, kitchen and caretaker panels", async () => {
    const admin = await bookingDetail.as(await staffActor("owner"), code);
    expect(admin.status).toBe("CONFIRMED");
    const money = await bookingMoney.as(await staffActor("manager"), code);
    expect(money.account.netPaidPaise).toBe(advance);
    expect(money.account.balancePaise).toBe(total - advance);

    const meals = await mealBoard.as(await staffActor("kitchen"), checkIn, 3);
    const mine = meals.filter((m) => m.bookingCode === code);
    // MAP, 2 nights: dinner on the 10th, breakfast + dinner on the 11th, breakfast on the 12th
    expect(mine.map((m) => `${m.date} ${m.meal}`).sort()).toEqual([`${checkIn} DINNER`, `${addDays(checkIn, 1)} BREAKFAST`, `${addDays(checkIn, 1)} DINNER`, `${checkOut} BREAKFAST`].sort());
    expect(JSON.stringify(mine)).not.toMatch(/Paise/);

    const care = await todayBoard.as(await staffActor("caretaker"), checkIn);
    const arrival = care.arrivals.find((a) => a.code === code);
    expect(arrival?.balanceDuePaise).toBe(total - advance);
    expect(arrival?.arrivalEta).toBe("13:30");
  });

  it("the guest portal shows the stay, what's paid and what's due", async () => {
    const list = await myBookings.as(guest);
    expect(list.map((b) => b.code)).toContain(code);
    const b = await myBooking.as(guest, code);
    expect(b.account).toMatchObject({ duePaise: total, netPaidPaise: advance, balancePaise: total - advance });
    expect(b.receipts).toHaveLength(1);
    expect(b.can.payBalance).toBe(true);
    expect(b.billingGstin).toBe("27AAAPL1234C1ZV");
    // another guest can't see it
    const mine = await booking(code);
    const other = await loadActor(db(), (await db().contact.findFirstOrThrow({ where: { authUserId: { not: null }, id: { not: mine.contactId } }, select: { authUserId: true } })).authUserId!);
    await expect(myBooking.as(other, code)).rejects.toThrow(/not found/i);
  });

  it("pre-arrival opens 5 days before; changes re-plan the kitchen board and alert staff", async () => {
    const early = new Date(`${addDays(checkIn, -9)}T05:00:00Z`);
    const form = {
      guests: [
        { fullName: "Asha Rao", age: 34, diet: "VEG" as const, allergyNotes: "Peanuts", idType: "AADHAAR" as const, idLast4: "1234" },
        { fullName: "Vikram Rao", age: 36, diet: "NON_VEG" as const },
        { fullName: "Mira Rao", age: 7, diet: "JAIN" as const },
      ],
      vehicleNumbers: ["MH 12 AB 1234"], arrivalEta: "15:00", specialRequests: "Cake at dinner on the 10th",
      meals: [{ date: checkIn, mealType: "DINNER" as const, diets: { VEG: 2, JAIN: 1 } }],
    };
    const storage = memoryStorage();
    await expect(submitPreArrival.as(guest, code, form, [], storage, early)).rejects.toThrow(/opens on/);
    const at = new Date(`${addDays(checkIn, -4)}T05:00:00Z`);
    const idFile = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], "aadhaar.jpg", { type: "image/jpeg" });
    const res = await submitPreArrival.as(guest, code, form, [idFile], storage, at);
    expect(res.saved).toBe(true);
    const b = await db().booking.findFirstOrThrow({ where: { code }, select: { id: true, arrivalEta: true, vehicleNumbers: true, bookingGuests: { select: { fullName: true, diet: true, guestIdDocuments: { select: { idType: true, mediaId: true, deleteDueAt: true, media: { select: { isPrivate: true, storageKey: true } } } } } } } });
    expect(b.arrivalEta).toBe("15:00");
    expect(b.vehicleNumbers).toEqual(["MH 12 AB 1234"]);
    expect(b.bookingGuests).toHaveLength(3);
    const doc = b.bookingGuests.find((g) => g.fullName === "Asha Rao")!.guestIdDocuments[0];
    expect(doc.media?.isPrivate).toBe(true);
    expect(storage.files.has(`private:${doc.media!.storageKey}`)).toBe(true);
    expect(doc.deleteDueAt.toISOString().slice(0, 10)).toBe(addDays(checkOut, 90));

    const meals = await mealBoard.as(await staffActor("kitchen"), checkIn, 3);
    const dinner = meals.find((m) => m.bookingCode === code && m.date === checkIn && m.meal === "DINNER")!;
    expect(dinner.diets).toEqual({ VEG: 2, JAIN: 1 });
    expect(dinner.allergies.join(" ")).toMatch(/Peanuts/);
    const breakfast = meals.find((m) => m.bookingCode === code && m.meal === "BREAKFAST")!;
    expect(breakfast.diets).toEqual({ VEG: 1, NON_VEG: 1, JAIN: 1 });
    await runDispatcher();
    const alerts = await db().notification.findMany({ where: { bookingId: b.id, templateKey: "staff.change", channel: "IN_APP" }, select: { ackRequired: true } });
    expect(alerts.length).toBeGreaterThanOrEqual(3); // owner, manager, caretaker, kitchen
    expect(alerts.every((a) => a.ackRequired)).toBe(true);
  });

  it("the balance link goes out 7 days before, a reminder at 3, and paying it settles the stay", async () => {
    const b = await booking(code);
    const day = (d: number) => new Date(`${addDays(checkIn, -d)}T04:00:00Z`);
    const journey = (type: string) => db().outboxEvent.count({ where: { bookingId: b.id, type } });
    await runGuestJourney({ now: day(8), gateway: rzp.gateway });
    expect(await journey("journey.t7")).toBe(0);
    await runGuestJourney({ now: day(7), gateway: rzp.gateway });
    await runGuestJourney({ now: day(7), gateway: rzp.gateway }); // idempotent
    const link = await db().paymentIntent.findFirstOrThrow({ where: { bookingId: b.id, kind: "BALANCE" }, select: { paymentLinkId: true, amountPaise: true, shortUrl: true } });
    expect(link.amountPaise).toBe(total - advance);
    expect(await journey("journey.t7")).toBe(1);
    await runDispatcher();
    const t7 = await db().notification.findFirstOrThrow({ where: { bookingId: b.id, templateKey: "guest.t7", channel: "EMAIL" }, select: { payload: true } });
    expect(JSON.stringify(t7.payload)).toContain(link.shortUrl!);
    await runGuestJourney({ now: day(3), gateway: rzp.gateway });
    expect(await journey("journey.t3")).toBe(1);
    expect(await db().paymentIntent.count({ where: { bookingId: b.id, kind: "BALANCE" } })).toBe(1);

    const { webhook } = rzp.payLink(link.paymentLinkId!);
    expect((await deliver(webhook)).body.result).toBe("payment recorded");
    const after = await booking(code);
    expect(after).toMatchObject({ paymentState: "PAID", balanceDuePaise: 0 });
    await runGuestJourney({ now: day(1), gateway: rzp.gateway });
    expect(await journey("journey.t1")).toBe(1);
    expect(await db().paymentIntent.count({ where: { bookingId: b.id, kind: "BALANCE" } })).toBe(1); // no new link once paid
  });

  it("the guest downloads the bill and receipts as PDF; a registered seller's bill becomes a numbered GST tax invoice after check-out", async () => {
    const bill = await myDocument.as(guest, code, "bill");
    expect(Buffer.from(bill.bytes).subarray(0, 5).toString()).toBe("%PDF-");
    expect(bill.filename).toBe(`bill-${code}.pdf`);
    const portal = await myBooking.as(guest, code);
    const receipt = await myDocument.as(guest, code, portal.receipts[0].id);
    expect(receipt.filename).toMatch(/^RCPT-/);
    await expect(myDocument.as(guest, code, randomUUID())).rejects.toThrow(/not found/i);

    const s = seed();
    const prop = await db().property.findUniqueOrThrow({ where: { id: s.propertyId }, select: { legalEntityId: true } });
    const entity = await db().legalEntity.findUniqueOrThrow({ where: { id: prop.legalEntityId }, select: { gstStatus: true, gstin: true } });
    const b = await booking(code);
    await db().legalEntity.update({ where: { id: prop.legalEntityId }, data: { gstStatus: "registered", gstin: "27ABCDE1234F1Z5" } });
    await db().taxProfile.updateMany({ where: { legalEntityId: prop.legalEntityId }, data: { status: "APPROVED" } });
    try {
      await db().booking.update({ where: { id: b.id }, data: { status: "CHECKED_IN", checkedInAt: new Date() } });
      await db().booking.update({ where: { id: b.id }, data: { status: "CHECKED_OUT", checkedOutAt: new Date() } });
      const inv = await myDocument.as(guest, code, "bill");
      expect(inv.filename).toMatch(/^INV-\d{4}-\d{2}-\d{4}\.pdf$/);
      const again = await myDocument.as(guest, code, "bill");
      expect(again.filename).toBe(inv.filename); // issued once, re-printed
      const row = await db().invoice.findFirstOrThrow({ where: { bookingId: b.id, kind: "TAX_INVOICE" }, select: { cgstPaise: true, sgstPaise: true, igstPaise: true, totalPaise: true, buyerGstin: true, _count: { select: { invoiceLines: true } } } });
      expect(row.buyerGstin).toBe("27AAAPL1234C1ZV");
      expect(row.igstPaise).toBe(0); // buyer in Maharashtra too: CGST + SGST
      expect(row.cgstPaise + row.sgstPaise).toBeGreaterThan(0);
      expect(row.totalPaise).toBe(total);
      expect(row._count.invoiceLines).toBeGreaterThan(0);
    } finally {
      await db().legalEntity.update({ where: { id: prop.legalEntityId }, data: { gstStatus: entity.gstStatus, gstin: entity.gstin } });
      await db().taxProfile.updateMany({ where: { legalEntityId: prop.legalEntityId }, data: { status: "DRAFT" } });
    }
  });

  it("refunds go out through Razorpay from admin and are booked when Razorpay processes them", async () => {
    const manager = await staffActor("manager");
    const kitchen = await staffActor("kitchen");
    await expect(refundBooking.as(kitchen, code, { amountPaise: 10000, reason: "test" })).rejects.toThrow();
    await expect(refundBooking.as(manager, code, { amountPaise: total + 100, reason: "too much" })).rejects.toThrow(/can be refunded/);
    const r = await refundBooking.as(manager, code, { amountPaise: 50000, reason: "Bonfire cancelled due to rain" });
    const refund = await db().refund.findUniqueOrThrow({ where: { id: r.refundIds[0] }, select: { status: true, providerRefundId: true } });
    expect(refund.status).toBe("PROCESSING");
    expect(rzp.refunds.get(refund.providerRefundId!)?.amount).toBe(50000);
    const res = await deliver(rzp.refundProcessed(refund.providerRefundId!));
    expect(res.body.result).toBe("refund booked");
    const done = await db().refund.findUniqueOrThrow({ where: { id: r.refundIds[0] }, select: { status: true, journalEntryId: true } });
    expect(done.status).toBe("SUCCEEDED");
    const jl = await db().journalLine.findMany({ where: { journalEntryId: done.journalEntryId! }, select: { debitPaise: true, creditPaise: true, account: { select: { code: true } } } });
    expect(jl.find((l) => l.creditPaise > 0)?.account.code).toBe("1030");
    expect(jl.reduce((s, l) => s + l.debitPaise - l.creditPaise, 0)).toBe(0);
    const money = await bookingMoney.as(manager, code);
    expect(money.account.refundedPaise).toBe(50000);
    expect(money.account.balancePaise).toBe(50000);
  });
});

describe("failed, abandoned and late payments", () => {
  const checkIn = "2036-03-15";
  const checkOut = "2036-03-17";

  it("a failed payment releases the hold at once; a retry that still succeeds reclaims the dates", async () => {
    const u = await unitId("The Nest");
    const r = await checkout({ unitId: u, checkIn, checkOut, plan: "FULL" });
    expect(r.amountPaise).toBe(r.totalPaise);
    expect((await deliver(rzp.fail(r.orderId))).body.result).toBe("payment failed");
    const b = await booking(r.code);
    expect(b.status).toBe("HOLD_EXPIRED");
    expect(await db().resourceClaim.count({ where: { active: true, bookingUnit: { bookingId: b.id } } })).toBe(0);
    // the guest retried inside Razorpay's window and it went through
    const { webhook } = rzp.pay(r.orderId);
    expect((await deliver(webhook)).body.result).toBe("booking confirmed");
    expect((await booking(r.code)).status).toBe("CONFIRMED");
  });

  it("a payment after someone else took the dates becomes a conflict for a manager — money recorded, no auto-refund", async () => {
    const u = await unitId("Papa's Villa");
    const first = await checkout({ unitId: u, checkIn, checkOut, plan: "FULL" });
    // the hold times out (sweep only this home, so other test files' holds are untouched)
    await db().$transaction((tx) => releaseExpiredHolds(tx, { now: new Date(Date.now() + 16 * 60_000), unitIds: [u] }));
    expect((await booking(first.code)).status).toBe("HOLD_EXPIRED");
    const second = await checkout({ unitId: u, checkIn, checkOut, plan: "FULL" });
    expect((await deliver(rzp.pay(second.orderId).webhook)).body.result).toBe("booking confirmed");
    expect((await deliver(rzp.pay(first.orderId).webhook)).body.result).toBe("payment conflict");
    const b = await booking(first.code);
    expect(b.status).toBe("PAYMENT_CONFLICT");
    expect(await db().receipt.count({ where: { receiptAllocations: { some: { bookingId: b.id } } } })).toBe(1);
    expect(await db().refund.count({ where: { bookingId: b.id } })).toBe(0);
    await runDispatcher();
    expect(await db().notification.count({ where: { bookingId: b.id, event: "staff.alert", templateKey: "staff.alert" } })).toBeGreaterThan(0);
    // the "captured but not confirmed" sweep finds it once, tells Owner and Manager, and doesn't repeat itself
    const later = new Date(Date.now() + 11 * 60_000);
    expect(await paidButNotConfirmed(later)).toBeGreaterThanOrEqual(1);
    await paidButNotConfirmed(later);
    await runDispatcher();
    const alerts = await db().notification.findMany({ where: { bookingId: b.id, event: "staff.alert" }, select: { payload: true, membershipId: true, channel: true } });
    const stuck = alerts.filter((a) => JSON.stringify(a.payload).includes("paid online but not confirmed"));
    expect(new Set(stuck.map((a) => `${a.membershipId}:${a.channel}`)).size).toBe(stuck.length); // once per person per channel: the second sweep repeated nothing
    expect(stuck.length).toBeGreaterThanOrEqual(2);
  });

  it("a lost webhook is recovered by asking Razorpay (reconcile job)", async () => {
    const r = await checkout({ unitId: await unitId("The Vanity"), checkIn, checkOut, plan: "FULL" });
    rzp.pay(r.orderId); // Razorpay has the payment; its webhook never arrives
    const res = await runPaymentReconcile({ now: new Date(Date.now() + 2 * 60_000), gateway: rzp.gateway });
    expect(res.recorded).toBeGreaterThanOrEqual(1);
    expect((await booking(r.code)).status).toBe("CONFIRMED");
    expect((await checkoutStatus({ code: r.code, orderId: r.orderId })).status).toBe("CONFIRMED");
    await expect(checkoutStatus({ code: r.code, orderId: "order_someoneelse1" })).rejects.toThrow();
  });
});

describe("guest changes and cancellation", () => {
  const checkIn = "2036-05-04";
  const checkOut = "2036-05-06";
  let code = "";
  let guest: GuestActor;

  beforeAll(async () => {
    const authUserId = randomUUID();
    const r = await checkout({ unitId: await unitId("The Vanity"), checkIn, checkOut, plan: "FULL", mealPlan: "CP" }, { authUserId });
    await deliver(rzp.pay(r.orderId).webhook);
    code = r.code;
    guest = (await loadActor(db(), authUserId)) as GuestActor;
  });

  it("a change is priced by the engine, approved by the manager, and the difference becomes the balance", async () => {
    const q = await quoteMyChange.as(guest, code, { checkIn, checkOut: addDays(checkOut, 1), adults: 2, childAges: [] });
    expect(q.differencePaise).toBeGreaterThan(0);
    const req = await requestChange.as(guest, code, { checkIn, checkOut: addDays(checkOut, 1), adults: 2, childAges: [] }, "One more night please");
    expect(req.kind).toBe("DATES");
    await expect(requestChange.as(guest, code, { checkIn, checkOut, adults: 3, childAges: [] })).rejects.toThrow(/already have a request/);
    const manager = await staffActor("manager");
    expect((await changeRequests.as(manager)).some((c) => c.id === req.id)).toBe(true);
    const preview = await previewChange.as(manager, req.id);
    expect(preview.kind).toBe("DATES");
    const res = await decideChange.as(manager, req.id, { approve: true, note: "Enjoy the extra night" });
    expect(res.approved).toBe(true);
    const b = await db().booking.findFirstOrThrow({ where: { code }, select: { checkOutDate: true, paymentState: true, balanceDuePaise: true } });
    expect(b.checkOutDate.toISOString().slice(0, 10)).toBe(addDays(checkOut, 1));
    expect(b.paymentState).toBe("PARTIALLY_PAID");
    expect(b.balanceDuePaise).toBe(q.differencePaise);
    // the guest pays the difference from the portal
    const pay = await payBalance.as(guest, code, rzp.gateway);
    expect(pay.amountPaise).toBe(q.differencePaise);
    await deliver(rzp.pay(pay.orderId).webhook);
    expect((await db().booking.findFirstOrThrow({ where: { code }, select: { paymentState: true } })).paymentState).toBe("PAID");
  });

  it("cancelling shows the refund first; under a proposed policy it goes to the manager, who sends the refund", async () => {
    const q = await myCancellationQuote.as(guest, code);
    expect(q.selfService).toBe(false); // the seeded policy is PROPOSED (DEC-04)
    expect(q.refundPercent).toBe(100);
    await expect(cancelMine.as(guest, code, q.refundPaise + 1)).rejects.toThrow(/changed/);
    const r = await cancelMine.as(guest, code, q.refundPaise, "Plans changed");
    expect(r).toMatchObject({ cancelled: false, requested: true });
    const manager = await staffActor("manager");
    const cr = (await changeRequests.as(manager)).find((c) => c.booking.code === code && c.kind === "CANCEL")!;
    await decideChange.as(manager, cr.id, { approve: true });
    const b = await db().booking.findFirstOrThrow({ where: { code }, select: { id: true, status: true } });
    expect(b.status).toBe("CANCELLED");
    expect(await db().resourceClaim.count({ where: { active: true, bookingUnit: { bookingId: b.id } } })).toBe(0);
    const refunds = await db().refund.findMany({ where: { bookingId: b.id }, select: { amountPaise: true, status: true } });
    expect(refunds.reduce((s, x) => s + x.amountPaise, 0)).toBe(q.refundPaise);
    expect(refunds.every((x) => x.status === "PROCESSING")).toBe(true);
    expect(await db().mealService.count({ where: { bookingId: b.id, status: "PLANNED" } })).toBe(0);
  });

  it("under an approved policy the guest cancels at once and the refund waits for a manager to send it", async () => {
    const s = seed();
    await db().policy.updateMany({ where: { propertyId: s.propertyId, kind: "CANCELLATION" }, data: { status: "APPROVED" } });
    try {
      const authUserId = randomUUID();
      const r = await checkout({ unitId: await unitId("The Nest"), checkIn, checkOut, plan: "FULL" }, { authUserId });
      await deliver(rzp.pay(r.orderId).webhook);
      const g = (await loadActor(db(), authUserId)) as GuestActor;
      const q = await myCancellationQuote.as(g, r.code);
      expect(q.selfService).toBe(true);
      const res = await cancelMine.as(g, r.code, q.refundPaise);
      expect(res.cancelled).toBe(true);
      const b = await db().booking.findFirstOrThrow({ where: { code: r.code }, select: { id: true, status: true } });
      expect(b.status).toBe("CANCELLED");
      const queued = await db().refund.findFirstOrThrow({ where: { bookingId: b.id }, select: { id: true, status: true } });
      expect(queued.status).toBe("APPROVAL_REQUIRED");
      await sendQueuedRefund.as(await staffActor("manager"), queued.id);
      expect((await db().refund.findUniqueOrThrow({ where: { id: queued.id }, select: { status: true } })).status).toBe("PROCESSING");
    } finally {
      await db().policy.updateMany({ where: { propertyId: s.propertyId, kind: "CANCELLATION" }, data: { status: "PROPOSED" } });
    }
  });

  it("the pre-arrival job moves bookings to PRE_ARRIVAL", async () => {
    const authUserId = randomUUID();
    const ci = "2036-07-20";
    const r = await checkout({ unitId: await unitId("The Nest"), checkIn: ci, checkOut: addDays(ci, 1), plan: "FULL" }, { authUserId });
    await deliver(rzp.pay(r.orderId).webhook);
    const now = new Date(`${addDays(ci, -5)}T04:00:00Z`);
    await runPreArrival({ now });
    await runPreArrival({ now });
    const b = await db().booking.findFirstOrThrow({ where: { code: r.code }, select: { id: true, status: true } });
    expect(b.status).toBe("PRE_ARRIVAL");

  });
});
