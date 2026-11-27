/**
 * CRM against the real database: queries captured from the website, WhatsApp and lapsed
 * checkouts, quick-add, the pipeline (lost reason required), follow-ups and response time,
 * availability and quotes with a pay-now link (paying converts the query), conversion with
 * everything pre-filled; client profiles with computed numbers, lists, the repeat-guest
 * discount tiers, duplicate merge and the CSV export (both Owner-only and logged).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {}, revalidateTag: () => {}, revalidatePath: () => {} }));

import { randomUUID } from "node:crypto";
import { addDays, todayLocal } from "@/lib/format/dates";
import { setGatewayForTests } from "@/server/payments/gateway";
import { abandonCheckout, startCheckout } from "@/server/payments/checkout";
import { processRazorpayWebhook } from "@/server/payments/webhook";
import { submitEnquiry } from "@/server/site/enquiry";
import { captureAbandonedCheckouts, closeStaleClicks, queryFromWhatsAppMessage, recordWhatsAppClick, remindFollowUps } from "@/server/crm/capture";
import { conversionPrefill, dueToday, logContact, moveQuery, queryAvailability, queryBoard, queryDetail, quickAddQuery, sendQuote, setFollowUp, updateQuery } from "@/server/crm/queries";
import { addClientNote, clientList, clientProfile, duplicateClients, exportClients, mergeClients, rebookPrefill, setMarketing, updateClient } from "@/server/crm/clients";
import { createOfflineBooking, quoteOffline, bookingsList } from "@/server/bookings/backoffice";
import { runDispatcher } from "@/jobs/notifications";
import { db, seed, staffActor } from "../support/actors";
import { startFakeRazorpay, type FakeRazorpay } from "../support/fake-razorpay";

let rzp: FakeRazorpay;
beforeAll(async () => {
  rzp = await startFakeRazorpay();
  setGatewayForTests(rzp.gateway);
});
afterAll(async () => {
  setGatewayForTests(null);
  await rzp.close();
});

/** Moves a confirmed booking into the past as a completed stay (through the allowed transitions). */
async function pastStay(id: string, ci: string, co: string) {
  await db().booking.update({ where: { id }, data: { checkInDate: new Date(`${ci}T00:00:00Z`), checkOutDate: new Date(`${co}T00:00:00Z`) } });
  await db().booking.update({ where: { id }, data: { status: "CHECKED_IN" } });
  await db().booking.update({ where: { id }, data: { status: "CHECKED_OUT" } });
}

let n = 0;
const phone = () => `+9193${String(30_000_000 + Math.floor(Math.random() * 1_000_000) * 10 + n++).padStart(8, "0").slice(-8)}`;
const unitId = async (name: string) => (await db().unit.findFirstOrThrow({ where: { propertyId: seed().propertyId, name }, select: { id: true } })).id;
const slug = async () => (await db().property.findUniqueOrThrow({ where: { id: seed().propertyId }, select: { slug: true } })).slug;
const alertsOf = async (kind: string) => (await db().outboxEvent.findMany({ where: { type: "staff.alert" }, select: { data: true } })).map((e) => e.data as { kind: string; title: string }).filter((d) => d.kind === kind);
const q = (id: string) => db().enquiry.findUniqueOrThrow({ where: { id } });

describe("capture", () => {
  it("website form queries are tagged and land in the directory as New", async () => {
    const p = phone();
    await submitEnquiry({ consent: "on", kind: "stay", name: "Anjali Gupta", phone: p, email: "anjali@example.com", checkIn: "2039-01-10", checkOut: "2039-01-12", adults: 2 }, { firstTouch: { utm_source: "instagram" }, lastTouch: null });
    const row = await db().enquiry.findFirstOrThrow({ where: { phoneE164: p } });
    expect(row).toMatchObject({ sourceDetail: "website_form", queryType: "STAY", status: "NEW", flexibleDates: false });
    const board = await queryBoard.as(await staffActor("manager"), { q: "Anjali" });
    const r = board.rows.find((x) => x.id === row.id)!;
    expect(r.stage).toBe("NEW");
    expect(r.waitingMinutes).not.toBeNull();
  });

  it("a WhatsApp tap becomes an anonymous query that the first message from that number fills in", async () => {
    const vid = randomUUID();
    expect((await recordWhatsAppClick({ visitorId: vid, page: "/stay/the-nest", attribution: null })).recorded).toBe(true);
    expect((await recordWhatsAppClick({ visitorId: vid, page: "/", attribution: null })).recorded).toBe(false); // once a day
    const p = phone();
    const r = await queryFromWhatsAppMessage({ from: p.slice(1), name: "Kabir", text: "Is The Nest free next weekend?" });
    expect(r.created).toBe(true);
    const e = await q(r.enquiryId!);
    expect(e).toMatchObject({ phoneE164: p, name: "Kabir", sourceDetail: "whatsapp_click", visitorId: vid });
    expect(e.message).toMatch(/the-nest[\s\S]*Is The Nest free/);
    expect((await queryFromWhatsAppMessage({ from: p.slice(1), text: "Hello?" })).created).toBe(false); // same open query
    expect((await alertsOf("query.new")).length).toBeGreaterThan(0);
    // a click nobody followed up on is closed after two days
    const old = randomUUID();
    await recordWhatsAppClick({ visitorId: old, page: "/", attribution: null });
    await db().enquiry.updateMany({ where: { visitorId: old }, data: { createdAt: new Date(Date.now() - 3 * 86_400_000) } });
    expect(await closeStaleClicks()).toBeGreaterThanOrEqual(1);
    expect((await db().enquiry.findFirstOrThrow({ where: { visitorId: old } })).status).toBe("EXPIRED");
  });

  it("quick-add from a call: only the phone is needed; it starts as Contacted with a 0-minute response", async () => {
    const manager = await staffActor("manager");
    const p = phone();
    const r = await quickAddQuery.as(manager, { phone: p, channel: "PHONE", queryType: "PARTY", occasion: "30th birthday", adults: 15, budgetPaise: 5_000_000, notes: "Wants music till 11" });
    const e = await q(r.id);
    expect(e).toMatchObject({ status: "CONTACTED", sourceDetail: "quick_add", flexibleDates: true, name: "Guest", assigneeMembershipId: seed().staff.manager.membershipId });
    expect(e.firstResponseAt).not.toBeNull();
    expect(e.contactId).not.toBeNull();
    const again = await quickAddQuery.as(manager, { phone: p, name: "Rhea Sen" });
    expect(again.alsoOpen).toBe(r.id);
    await expect(quickAddQuery.as(await staffActor("kitchen"), { phone: phone() })).rejects.toThrow();
  });

  it("a lapsed website checkout becomes a query with a follow-up task (once)", async () => {
    const p = phone();
    const start = await startCheckout(
      { property: await slug(), unitId: await unitId("Papa's Villa"), checkIn: "2039-02-10", checkOut: "2039-02-12", adults: 2, childAges: [], pets: 0, addOns: [], name: "Tara Mehta", phone: p, email: "tara@example.com", acceptPolicies: true, plan: "ADVANCE" },
      { verifiedPhone: p, authUserId: randomUUID(), gateway: rzp.gateway },
    );
    await abandonCheckout({ orderId: start.orderId, reason: "dismissed" });
    expect(await captureAbandonedCheckouts()).toBeGreaterThanOrEqual(1);
    const e = await db().enquiry.findFirstOrThrow({ where: { phoneE164: p, sourceDetail: "abandoned_checkout" } });
    expect(e).toMatchObject({ status: "NEW", name: "Tara Mehta", queryType: "STAY" });
    expect(e.nextFollowUpAt).not.toBeNull();
    const task = await db().task.findFirstOrThrow({ where: { enquiryId: e.id } });
    expect(task).toMatchObject({ kind: "FOLLOW_UP", assigneeRole: "MANAGER", priority: "HIGH" });
    await captureAbandonedCheckouts();
    expect(await db().enquiry.count({ where: { phoneE164: p, sourceDetail: "abandoned_checkout" } })).toBe(1);
    expect((await alertsOf("query.abandoned")).length).toBeGreaterThan(0);
  });
});

describe("pipeline", () => {
  let id = "";
  const p = phone();
  beforeAll(async () => {
    id = (await quickAddQuery.as(await staffActor("manager"), { phone: p, name: "Dev Malhotra", checkIn: "2039-03-10", checkOut: "2039-03-12", adults: 2, email: "dev@example.com" })).id;
  });

  it("Lost needs a reason; Converted only comes from a confirmed booking", async () => {
    const manager = await staffActor("manager");
    await expect(moveQuery.as(manager, id, "LOST")).rejects.toThrow(/why/);
    await expect(moveQuery.as(manager, id, "WON")).rejects.toThrow(/Convert to booking/);
    await moveQuery.as(manager, id, "AWAITING_DECISION");
    expect((await q(id)).status).toBe("AWAITING_DECISION");
    // the database refuses a reasonless Lost too
    await expect(db().enquiry.update({ where: { id }, data: { status: "LOST" } })).rejects.toThrow();
  });

  it("follow-ups: a task, the due-today list, one reminder", async () => {
    const manager = await staffActor("manager");
    await setFollowUp.as(manager, id, new Date(Date.now() - 60_000), "Call after 6");
    expect((await dueToday.as(manager)).some((x) => x.id === id)).toBe(true);
    expect(await db().task.count({ where: { enquiryId: id, kind: "FOLLOW_UP", state: { not: "CANCELLED" } } })).toBe(1);
    await remindFollowUps();
    await remindFollowUps();
    expect((await alertsOf("query.follow_up")).filter((a) => a.title.includes("Dev Malhotra"))).toHaveLength(1);
    await logContact.as(manager, id, "call", "Will confirm by evening");
    expect(await db().message.count({ where: { enquiryId: id } })).toBe(1);
  });

  it("checks availability with prices, then sends a price-only quote that is stored and messaged", async () => {
    const manager = await staffActor("manager");
    const av = await queryAvailability.as(manager, id);
    expect(av.nights).toBe(2);
    const free = av.homes.find((h) => h.available && h.price?.bookable)!;
    expect(free.price!.totalPaise).toBeGreaterThan(0);
    const r = await sendQuote.as(manager, id, { unitId: free.unitId, checkIn: "2039-03-10", checkOut: "2039-03-12", adults: 2, hold: false, channels: ["EMAIL", "WHATSAPP"] });
    const quote = await db().quote.findUniqueOrThrow({ where: { id: r.quoteId } });
    expect(quote).toMatchObject({ status: "SENT", enquiryId: id });
    expect((await q(id)).status).toBe("QUOTED");
    await runDispatcher();
    const sent = await db().notification.findMany({ where: { templateKey: "guest.quote", contactId: quote.contactId }, select: { channel: true } });
    expect(sent.map((s) => s.channel).sort()).toEqual(["EMAIL", "WHATSAPP"]);
    expect((await queryDetail.as(manager, id)).quotes).toHaveLength(1);
  });

  it("a quote with held dates and a pay-now link: paying confirms the booking and converts the query", async () => {
    const manager = await staffActor("manager");
    const r = await sendQuote.as(manager, id, { unitId: await unitId("The Vanity"), checkIn: "2039-03-20", checkOut: "2039-03-22", adults: 2, hold: true, plan: "ADVANCE", channels: ["WHATSAPP"] });
    expect(r.payLink).toMatch(/^https?:/);
    const b = await db().booking.findFirstOrThrow({ where: { code: r.bookingCode! }, select: { status: true, enquiryId: true } });
    expect(b).toEqual({ status: "HELD", enquiryId: id });
    const intent = await db().paymentIntent.findFirstOrThrow({ where: { booking: { code: r.bookingCode! } }, select: { providerOrderId: true } });
    const { webhook } = rzp.payLink(intent.providerOrderId);
    await processRazorpayWebhook(webhook.body, { signature: webhook.signature, eventId: webhook.eventId }, { secret: rzp.webhookSecret });
    expect((await db().booking.findFirstOrThrow({ where: { code: r.bookingCode! }, select: { status: true } })).status).toBe("CONFIRMED");
    const e = await q(id);
    expect(e.status).toBe("WON");
    expect(e.wonAt).not.toBeNull();
    expect(await db().task.count({ where: { enquiryId: id, state: { notIn: ["CANCELLED", "SUBMITTED", "APPROVED"] } } })).toBe(0);
    expect((await queryDetail.as(manager, id)).quotes.length).toBe(2);
  });

  it("convert to booking pre-fills everything and links the booking to the query", async () => {
    const manager = await staffActor("manager");
    const qid = (await quickAddQuery.as(manager, { phone: phone(), name: "Sethi Analytics", queryType: "CORPORATE", checkIn: "2039-04-10", checkOut: "2039-04-11", adults: 6, occasion: "Offsite", notes: "Projector needed", email: "ops@sethi.example" })).id;
    const pre = await conversionPrefill.as(manager, qid);
    expect(pre).toMatchObject({ bookingType: "CORPORATE", checkIn: "2039-04-10", checkOut: "2039-04-11", adults: 6, occasion: "Offsite", requests: "Projector needed", email: "ops@sethi.example" });
    const r = await createOfflineBooking.as(manager, {
      stay: { unitId: await unitId("Papa's Villa"), checkIn: pre.checkIn!, checkOut: pre.checkOut!, adults: pre.adults, childAges: pre.childAges, bookingType: pre.bookingType },
      guest: { name: pre.name, phone: pre.phone, email: pre.email, occasion: pre.occasion, specialRequests: pre.requests }, enquiryId: qid, payment: { mode: "on_account" },
    });
    expect((await db().booking.findUniqueOrThrow({ where: { id: r.bookingId }, select: { enquiryId: true, status: true } }))).toEqual({ enquiryId: qid, status: "CONFIRMED" });
    expect((await q(qid)).status).toBe("WON");
  });

  it("response time is reported across queries", async () => {
    const board = await queryBoard.as(await staffActor("manager"), { stage: "all" });
    expect(board.metrics.respondedIn30Days).toBeGreaterThan(0);
    expect(board.metrics.medianResponseMinutes).not.toBeNull();
    await updateQuery.as(await staffActor("manager"), id, { budgetPaise: 3_000_000 });
  });
});

describe("clients and the repeat-guest discount", () => {
  let contactId = "";
  const p = phone();
  const t = todayLocal();

  beforeAll(async () => {
    // A guest with past stays: one in 2025 and one long ago, both checked out.
    const manager = await staffActor("manager");
    const make = async (ci: string, co: string, unit: string, occasion: string) => {
      const r = await createOfflineBooking.as(manager, { stay: { unitId: await unitId(unit), checkIn: ci, checkOut: co, adults: 2, childAges: [], bookingType: "CORPORATE" }, guest: { name: "Meher Kapoor", phone: p, occasion }, payment: { mode: "on_account" } });
      return r.bookingId;
    };
    const a = await make("2040-01-10", "2040-01-13", "The Nest", "Anniversary");
    const b = await make("2040-02-10", "2040-02-12", "The Nest", "anniversary");
    // move them into the past and mark them as stayed
    await pastStay(a, "2025-01-10", "2025-01-13");
    await pastStay(b, "2025-03-10", "2025-03-12");
    contactId = (await db().contact.findFirstOrThrow({ where: { phoneE164: p } })).id;
  });

  it("a returning guest gets 5% from the 2nd stay and 10% from the 4th, recognised by phone", async () => {
    const manager = await staffActor("manager");
    const stay = { unitId: await unitId("The Nest"), checkIn: "2041-05-10", checkOut: "2041-05-12", adults: 2, childAges: [], bookingType: "PHONE" as const };
    const stranger = await quoteOffline.as(manager, { ...stay, guestPhone: phone() });
    const known = await quoteOffline.as(manager, { ...stay, guestPhone: p }); // 2 earlier stays → this is the 3rd
    const label = known.quote.rulesApplied.find((r) => r.code === "REPEAT_GUEST")?.label ?? "";
    expect(label).toMatch(/2nd stay.*stay no\. 3/);
    expect(stranger.quote.rulesApplied.some((r) => r.code === "REPEAT_GUEST")).toBe(false);
    // a third past stay → the next one is the 4th: 10%
    const extra = await createOfflineBooking.as(manager, { stay: { ...stay, checkIn: "2041-06-10", checkOut: "2041-06-11", bookingType: "CORPORATE" }, guest: { name: "Meher Kapoor", phone: p }, payment: { mode: "on_account" } });
    await pastStay(extra.bookingId, "2025-04-10", "2025-04-11");
    const fourth = await quoteOffline.as(manager, { ...stay, guestPhone: p });
    expect(fourth.quote.rulesApplied.find((r) => r.code === "REPEAT_GUEST")?.label).toMatch(/4th stay.*stay no\. 4/);
    expect(fourth.quote.discountPaise).toBeGreaterThan(known.quote.discountPaise);
    // the badge everywhere: bookings list carries the stay count
    const rows = (await bookingsList.as(manager, { q: "Meher", status: "CHECKED_OUT" })).rows;
    expect(rows.length).toBe(3);
    expect(rows.every((r) => r.stays === 2)).toBe(true); // each shows the other two as earlier stays
  });

  it("the profile computes stays, nights, last stay, cancellations, preferred home and usual occasion", async () => {
    const owner = await staffActor("owner");
    const prof = await clientProfile.as(owner, contactId);
    if ("mergedInto" in prof) throw new Error("unexpected merge");
    expect(prof.stats).toMatchObject({ stays: 3, nights: 6, lastStay: "2025-04-11", cancellations: 0, preferredUnit: "The Nest", usualOccasion: "Anniversary" });
    expect(prof.stats.revenuePaise).toBe(0); // on account, nothing paid in this test
    expect(prof.bookings.length).toBe(3);
  });

  it("edits, tags, marketing opt-in, notes; blacklist needs a reason", async () => {
    const manager = await staffActor("manager");
    const birthday = `1990-${addDays(t, 10).slice(5)}`;
    await expect(updateClient.as(manager, contactId, { firstName: "Meher", lastName: "Kapoor", tags: ["blacklist"] })).rejects.toThrow(/why/);
    await updateClient.as(manager, contactId, { firstName: "Meher", lastName: "Kapoor", city: "Mumbai", companyName: "Kapoor & Co", birthday, tags: ["vip", "family"] });
    await setMarketing.as(manager, contactId, "WHATSAPP", true);
    await addClientNote.as(manager, contactId, "Prefers the room facing the lake", true);
    const prof = await clientProfile.as(manager, contactId);
    if ("mergedInto" in prof) throw new Error("unexpected merge");
    expect(prof.contact.tags).toEqual(["VIP", "family"]);
    expect(prof.marketing.whatsapp).toBe("GRANTED");
    expect(prof.notes[0].body).toMatch(/lake/);
    expect(prof.stats.revenuePaise).toBe(0);
  });

  it("lists: win-back (no stay in 6 months), birthdays coming up, top guests", async () => {
    const manager = await staffActor("manager");
    expect((await clientList.as(manager, { list: "winback", months: 6 })).rows.some((r) => r.id === contactId)).toBe(true);
    const dates = await clientList.as(manager, { list: "dates", days: 30 });
    expect(dates.rows.find((r) => r.id === contactId)?.upcomingDate?.kind).toBe("birthday");
    expect((await clientList.as(manager, { list: "top" })).rows.length).toBeGreaterThan(0);
    expect((await clientList.as(manager, { q: "Kapoor" })).rows.some((r) => r.id === contactId)).toBe(true);
  });

  it("rebook clones a past booking's home, party and guest", async () => {
    const code = (await db().booking.findFirstOrThrow({ where: { contactId }, select: { code: true } })).code;
    const r = await rebookPrefill.as(await staffActor("manager"), code);
    expect(r).toMatchObject({ unitId: await unitId("The Nest"), adults: 2, phone: p, name: "Meher Kapoor" });
  });

  it("duplicates are found and merged by the Owner only; stays then count once on the kept profile", async () => {
    const dupPhone = phone();
    const dup = await db().contact.create({ data: { organizationId: seed().organizationId, firstName: "Meher", lastName: "Kapoor", phoneE164: dupPhone, email: "meher@example.com", city: "Mumbai" } });
    const groups = await duplicateClients.as(await staffActor("owner"));
    expect(groups.some((g) => g.clients.some((c) => c.id === dup.id) && g.clients.some((c) => c.id === contactId))).toBe(true);
    await expect(duplicateClients.as(await staffActor("manager"))).rejects.toThrow();
    await expect(mergeClients.as(await staffActor("manager"), contactId, dup.id)).rejects.toThrow();
    const moved = await mergeClients.as(await staffActor("owner"), contactId, dup.id);
    expect(moved.bookings).toBe(0);
    const kept = await db().contact.findUniqueOrThrow({ where: { id: contactId } });
    const gone = await db().contact.findUniqueOrThrow({ where: { id: dup.id } });
    expect(gone.mergedIntoId).toBe(contactId);
    expect(gone.phoneE164).toBeNull();
    expect(kept.email).toBe("meher@example.com"); // filled from the other profile
    expect(await db().auditLog.count({ where: { action: "crm.clients_merged", entityId: contactId } })).toBe(1);
    expect((await clientProfile.as(await staffActor("owner"), dup.id))).toEqual({ mergedInto: contactId });
  });

  it("CSV export is Owner-only, logged, and safe to open in a spreadsheet", async () => {
    await db().contact.create({ data: { organizationId: seed().organizationId, firstName: "=HYPERLINK(\"x\")", phoneE164: phone() } });
    await expect(exportClients.as(await staffActor("manager"))).rejects.toThrow();
    const r = await exportClients.as(await staffActor("owner"));
    expect(r.filename).toMatch(/\.csv$/);
    const lines = r.body.split("\r\n");
    expect(lines[0]).toMatch(/^﻿name,phone,email/);
    expect(r.body).toContain("Meher Kapoor");
    expect(r.body).not.toMatch(/(^|,)=HYPERLINK/m);
    expect(r.body).toContain("'=HYPERLINK");
    expect(await db().auditLog.count({ where: { action: "crm.clients_exported" } })).toBeGreaterThanOrEqual(1);
  });
});
