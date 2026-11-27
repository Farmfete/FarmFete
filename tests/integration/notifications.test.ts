/**
 * Notifications end to end against the real database, with recording stand-ins for Resend,
 * WhatsApp, SMS and push: the event bus fans out to guests and staff, templates are switched
 * and versioned, WhatsApp only goes on approved templates and falls back, every send is
 * logged, staff acknowledge "what changed" alerts or the manager is told, digests go once a
 * day per role, marketing respects opt-outs, and provider receipts are signature-checked.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {}, revalidateTag: () => {}, revalidatePath: () => {} }));

import { createHmac, randomUUID } from "node:crypto";
import { loadActor, type GuestActor } from "@/lib/access/actor";
import { renderHtmlBlocks, renderText } from "@/lib/notify/render";
import { startCheckout, type StartCheckout } from "@/server/payments/checkout";
import { processRazorpayWebhook } from "@/server/payments/webhook";
import { setGatewayForTests } from "@/server/payments/gateway";
import { submitEnquiry } from "@/server/site/enquiry";
import { requestChange } from "@/server/guest/self-service";
import { changeRequests, decideChange } from "@/server/bookings/changes";
import { setChannelsForTests, type Channels } from "@/server/notify/channels";
import { acknowledgeAlert, myAlerts } from "@/server/notify/staff-alerts";
import { previewDraft, saveGuestInfo, saveTemplate, sendLog, setTemplateEnabled, syncWhatsAppApprovals, templateDetail, templatesOverview, testSend } from "@/server/notify/admin";
import { processResendWebhook, processWhatsAppWebhook, unsubscribe } from "@/server/notify/webhooks";
import { unsubscribeToken } from "@/server/notify/plan";
import { runDigest, runDispatcher, runEscalations, runMarketing, runSender } from "@/jobs/notifications";
import { db, seed, staffActor } from "../support/actors";
import { startFakeRazorpay, type FakeRazorpay } from "../support/fake-razorpay";

// ── recording channels ──────────────────────────────────────────────────────
type Sent = { channel: string; to: string; subject?: string; text?: string; html?: string; name?: string; params?: string[]; attachments?: string[] };
const sent: Sent[] = [];
let waFails: ((to: string) => boolean) = () => false;
let approved = new Set<string>();
let n = 0;
const fake: Channels = {
  email: { provider: "resend", send: async (m) => { sent.push({ channel: "EMAIL", to: m.to, subject: m.subject, text: m.text, html: m.html, attachments: m.attachments?.map((a) => a.filename) }); return { provider: "resend", id: `em_${++n}` }; } },
  whatsapp: {
    provider: "meta",
    sendTemplate: async (m) => {
      if (waFails(m.to)) { const { ChannelError } = await import("@/server/notify/channels"); throw new ChannelError("WhatsApp 400: (#131026) Message undeliverable", true); }
      sent.push({ channel: "WHATSAPP", to: m.to, name: m.name, params: m.params }); return { provider: "meta", id: `wamid.${++n}` };
    },
    listTemplates: async () => [...approved].map((name) => ({ name, language: "en", status: "APPROVED" })),
  },
  sms: { provider: "twilio", send: async (m) => { sent.push({ channel: "SMS", to: m.to, text: m.body }); return { provider: "twilio", id: `SM${++n}` }; } },
  push: { provider: "webpush", publicKey: "test", send: async (_s, p) => { sent.push({ channel: "PUSH", to: _s.endpoint, text: p.title }); return { ok: true, gone: false }; } },
};
const flush = async (now?: Date) => { await runDispatcher(); return runSender({ channels: fake, now }); };

let rzp: FakeRazorpay;
beforeAll(async () => {
  rzp = await startFakeRazorpay();
  setGatewayForTests(rzp.gateway);
  setChannelsForTests(fake);
  const s = seed();
  // staff phones (WhatsApp to staff) and guest info
  await db().membership.update({ where: { id: s.staff.caretaker.membershipId }, data: { phone: "+919800000101" } });
  await db().membership.update({ where: { id: s.staff.kitchen.membershipId }, data: { phone: "+919800000102" } });
  await db().membership.update({ where: { id: s.staff.manager.membershipId }, data: { phone: "+919800000103" } });
  await saveGuestInfo.as(await staffActor("owner"), {
    wifiName: "FarmFete-Guest", wifiPassword: "mango2026", caretakerName: "Ramesh", caretakerPhone: "+91 98000 00101", emergencyContacts: "Ambulance: 108",
    whatToCarry: "Torch", directions: "12 km past the dam", rebookPromoCode: "COMEBACK10", alertEscalationMinutes: 60, digestHour: 8, marketingEnabled: false,
  });
  await runDispatcher(); // events from other files' setup don't count here
  await runSender({ channels: fake });
  sent.length = 0;
});
afterAll(async () => {
  setGatewayForTests(null);
  setChannelsForTests(null);
  await rzp.close();
});

const slug = async () => (await db().property.findUniqueOrThrow({ where: { id: seed().propertyId }, select: { slug: true } })).slug;
const unitId = async (name: string) => (await db().unit.findFirstOrThrow({ where: { propertyId: seed().propertyId, name }, select: { id: true } })).id;
let k = 0;
async function book(over: Partial<StartCheckout> & { checkIn: string; checkOut: string; unitId: string }, opts: { email?: string | null } = {}) {
  const phone = `+9197${String(60_000_000 + k++).padStart(8, "0")}`;
  const authUserId = randomUUID();
  const r = await startCheckout({ property: await slug(), adults: 2, childAges: [], pets: 0, addOns: [], name: "Meera Iyer", phone, email: opts.email === undefined ? `n${k}@example.com` : opts.email ?? `n${k}@example.com`, acceptPolicies: true, plan: "ADVANCE", ...over }, { verifiedPhone: phone, authUserId, gateway: rzp.gateway });
  const { webhook } = rzp.pay(r.orderId);
  await processRazorpayWebhook(webhook.body, { signature: webhook.signature, eventId: webhook.eventId }, { secret: rzp.webhookSecret });
  const b = await db().booking.findFirstOrThrow({ where: { code: r.code }, select: { id: true, contactId: true } });
  return { ...r, phone, authUserId, bookingId: b.id, contactId: b.contactId };
}

describe("templates render safely", () => {
  it("fills variables, sections and markdown; escapes everything else", () => {
    const t = renderText("Hi {{guest_name}}{{#due}}, due {{due}}{{/due}}{{^due}}, all paid{{/due}}.", { guest_name: "Asha", due: "" });
    expect(t.text).toBe("Hi Asha, all paid.");
    const h = renderHtmlBlocks("Hi **{{guest_name}}**\n\n- one\n- two\n\n{{price_table}}", { guest_name: "<script>x</script>", price_table: { text: "t", html: "<table><tr><td>₹1</td></tr></table>" } });
    expect(h.blocks[0]).toBe("<p style=\"margin:0\">Hi <strong>&lt;script&gt;x&lt;/script&gt;</strong></p>");
    expect(h.blocks[1]).toContain("<ul");
    expect(h.blocks[2]).toBe("<table><tr><td>₹1</td></tr></table>");
  });
});

describe("guest journey", () => {
  it("an enquiry gets thanks + brochure + availability by email; WhatsApp without an approved template is covered by the email", async () => {
    await submitEnquiry({ consent: "on", kind: "stay", name: "Kiran Shah", phone: "+919811122233", email: "kiran@example.com", checkIn: "2037-02-10", checkOut: "2037-02-12", adults: 2 }, null);
    await flush();
    const mail = sent.find((s) => s.channel === "EMAIL" && s.to === "kiran@example.com")!;
    expect(mail.subject).toBe("Thanks for writing to FarmFete");
    expect(mail.text).toMatch(/Tue 10 Feb 2037 to Thu 12 Feb 2037/);
    expect(mail.text).toMatch(/free: .*(Papa's Villa|The Vanity|The Nest)/);
    expect(mail.html).toContain("FarmFete");
    expect(sent.some((s) => s.channel === "WHATSAPP" && s.to === "+919811122233")).toBe(false);
    const wa = await db().notification.findFirstOrThrow({ where: { recipient: "+919811122233", channel: "WHATSAPP", templateKey: "guest.enquiry_received" } });
    expect(wa.state).toBe("FAILED");
    expect(wa.error).toMatch(/approved WhatsApp template/);
    expect(wa.suppressedReason).toMatch(/covered by the email/);
    expect(await db().notification.count({ where: { fallbackOfId: wa.id } })).toBe(0); // no SMS on top of the email
  });

  it("WhatsApp goes once Meta has approved the template; the confirmation email carries the bill PDF; staff are told", async () => {
    approved = new Set(["booking_confirmed", "payment_received", "staff_new_booking", "staff_booking_change", "staff_escalation", "staff_daily_digest", "booking_updated", "staff_alert"]);
    const synced = await syncWhatsAppApprovals.as(await staffActor("owner"));
    expect(synced.find((r) => r.key === "guest.booking_confirmed")?.status).toBe("approved");
    expect(synced.find((r) => r.key === "guest.t1")?.status).toBe("not submitted");
    sent.length = 0;
    const r = await book({ unitId: await unitId("The Vanity"), checkIn: "2037-03-03", checkOut: "2037-03-05", mealPlan: "MAP" });
    await flush();
    const wa = sent.find((s) => s.channel === "WHATSAPP" && s.to === r.phone && s.name === "booking_confirmed")!;
    expect(wa.params![0]).toBe("Meera");
    expect(wa.params![1]).toBe(r.code);
    const mail = sent.find((s) => s.channel === "EMAIL" && s.subject?.startsWith("You're booked"))!;
    expect(mail.attachments).toEqual([`bill-${r.code}.pdf`]);
    expect(mail.html).toContain("Balance due");
    // the payment receipt goes too, with its PDF
    expect(sent.find((s) => s.channel === "EMAIL" && s.subject?.startsWith("Receipt RCPT/"))?.attachments?.[0]).toMatch(/^RCPT-/);
    // staff: manager, caretaker, and kitchen because meals are included; in-app + WhatsApp + push
    const staff = await db().notification.findMany({ where: { bookingId: r.bookingId, templateKey: "staff.new_booking" }, select: { channel: true, membershipId: true, state: true } });
    const s = seed().staff;
    for (const m of [s.manager.membershipId, s.caretaker.membershipId, s.kitchen.membershipId]) {
      expect(staff.some((x) => x.membershipId === m && x.channel === "IN_APP" && x.state === "SENT")).toBe(true);
      expect(staff.some((x) => x.membershipId === m && x.channel === "WHATSAPP")).toBe(true);
    }
    // every send is logged with channel, template, recipient, status and time
    const log = await sendLog.as(await staffActor("owner"), { template: "guest.booking_confirmed" });
    const row = log.rows.find((x) => x.recipient === r.phone)!;
    expect(row).toMatchObject({ channel: "WHATSAPP", state: "SENT", provider: "meta" });
    expect(row.sentAt).toBeInstanceOf(Date);
  });

  it("WhatsApp failing for a guest with no email falls back to SMS", async () => {
    waFails = (to) => to.startsWith("+9197");
    sent.length = 0;
    const r = await book({ unitId: await unitId("The Nest"), checkIn: "2037-03-10", checkOut: "2037-03-11" }, { email: null });
    await db().contact.update({ where: { id: r.contactId }, data: { email: null } });
    await flush();
    await flush();
    waFails = () => false;
    const wa = await db().notification.findFirstOrThrow({ where: { bookingId: r.bookingId, templateKey: "guest.booking_confirmed", channel: "WHATSAPP" } });
    expect(wa.state).toBe("FAILED");
    const sms = await db().notification.findFirstOrThrow({ where: { fallbackOfId: wa.id } });
    expect(sms).toMatchObject({ channel: "SMS", state: "SENT", recipient: r.phone });
    expect(sent.find((s) => s.channel === "SMS" && s.to === r.phone)?.text).toMatch(new RegExp(r.code));
  });

  it("a template switched off is not sent, and the log says why", async () => {
    const owner = await staffActor("owner");
    await setTemplateEnabled.as(owner, "guest.payment_received", "EMAIL", false);
    try {
      const r = await book({ unitId: await unitId("Papa's Villa"), checkIn: "2037-04-01", checkOut: "2037-04-02" });
      await flush();
      const row = await db().notification.findFirstOrThrow({ where: { bookingId: r.bookingId, templateKey: "guest.payment_received", channel: "EMAIL" } });
      expect(row).toMatchObject({ state: "FAILED", suppressedReason: "template switched off" });
    } finally {
      await setTemplateEnabled.as(owner, "guest.payment_received", "EMAIL", true);
    }
  });

  it("an edited template creates a new version, is used for the next send, and unknown variables are refused", async () => {
    const owner = await staffActor("owner");
    await expect(saveTemplate.as(owner, "guest.payment_received", "EMAIL", { subject: "Got it", body: "Hi {{guest_name}} {{wifi_password}}" })).rejects.toThrow(/Unknown variable.*wifi_password/);
    const v = await saveTemplate.as(owner, "guest.payment_received", "EMAIL", { subject: "Payment {{amount}} received, {{guest_name}}", body: "Thank you, {{guest_name}}. {{amount}} for {{booking_code}}." });
    expect(v.version).toBeGreaterThanOrEqual(2);
    const d = await templateDetail.as(owner, "guest.payment_received", "EMAIL");
    expect(d.template.version).toBe(v.version);
    expect(d.preview.html).toContain("Thank you,");
    const draft = await previewDraft.as(owner, "guest.payment_received", "EMAIL", { subject: "x", body: "Hello {{nope}}" });
    expect(draft.unknown).toEqual(["nope"]);
    sent.length = 0;
    const r = await book({ unitId: await unitId("The Vanity"), checkIn: "2037-04-10", checkOut: "2037-04-11" });
    await flush();
    expect(sent.find((s) => s.channel === "EMAIL" && s.subject?.startsWith("Payment ₹"))?.text).toMatch(new RegExp(`Thank you, Meera\\. ₹[\\d,]+ for ${r.code}\\.`));
    const row = await db().notification.findFirstOrThrow({ where: { bookingId: r.bookingId, templateKey: "guest.payment_received", channel: "EMAIL" } });
    expect(row.templateVersion).toBe(v.version);
    // test-send goes to the address given and is logged
    await testSend.as(owner, "guest.payment_received", "EMAIL", { to: "owner@farmfete.test", subject: "Payment {{amount}}", body: "Test {{guest_name}}" });
    expect(sent.find((s) => s.to === "owner@farmfete.test")?.subject).toMatch(/^\[Test\] Payment/);
    expect((await sendLog.as(owner, { q: "owner@farmfete.test" })).rows[0]).toMatchObject({ event: "test", state: "SENT" });
    const overview = await templatesOverview.as(owner);
    expect(overview.find((t) => t.key === "guest.payment_received")?.channels.find((c) => c.channel === "EMAIL")?.version).toBe(v.version);
  });
});

describe("staff alerts: what changed, acknowledge, escalate", () => {
  let r: Awaited<ReturnType<typeof book>>;
  beforeAll(async () => {
    r = await book({ unitId: await unitId("Papa's Villa"), checkIn: "2037-05-05", checkOut: "2037-05-07", mealPlan: "MAP" });
    await flush();
    sent.length = 0;
  });

  it("a change shows each affected role old vs new; the kitchen never sees amounts; the guest gets the updated details", async () => {
    const guest = (await loadActor(db(), r.authUserId)) as GuestActor;
    await requestChange.as(guest, r.code, { checkIn: "2037-05-05", checkOut: "2037-05-08", adults: 3, childAges: [] }, "one more night, one more friend");
    const manager = await staffActor("manager");
    const cr = (await changeRequests.as(manager)).find((c) => c.booking.code === r.code)!;
    await decideChange.as(manager, cr.id, { approve: true, note: "Done!" });
    await flush();
    const s = seed().staff;
    const alert = (m: string) => db().notification.findFirstOrThrow({ where: { bookingId: r.bookingId, templateKey: "staff.change", channel: "IN_APP", membershipId: m }, select: { id: true, preview: true, ackRequired: true, payload: true } });
    const kitchen = await alert(s.kitchen.membershipId);
    const caretaker = await alert(s.caretaker.membershipId);
    const mgr = await alert(s.manager.membershipId);
    expect(mgr.ackRequired).toBe(true);
    expect(caretaker.preview).toMatch(/Dates: .*7 May → .*8 May/);
    expect(caretaker.preview).toMatch(/Guests: 2 adults → 3 adults/);
    expect(caretaker.preview).toMatch(/Amount due: ₹[\d,]+ → ₹[\d,]+/);
    expect(kitchen.preview).toMatch(/Guests: 2 adults → 3 adults/);
    expect(kitchen.preview).toMatch(/Meals:/);
    expect(kitchen.preview).not.toMatch(/₹|Amount due/);
    expect(JSON.stringify(kitchen.payload)).not.toMatch(/₹|Amount due/);
    // the guest hears about it
    expect(sent.some((x) => x.channel === "EMAIL" && x.subject === `Your booking ${r.code} has been updated`)).toBe(true);
    expect(sent.some((x) => x.channel === "WHATSAPP" && x.name === "staff_booking_change" && x.to === "+919800000102")).toBe(true);
  });

  it("staff see and acknowledge only their own alerts", async () => {
    const kitchen = await staffActor("kitchen");
    const caretaker = await staffActor("caretaker");
    const mine = await myAlerts.as(kitchen);
    const item = mine.find((a) => a.bookingCode === r.code && a.ackRequired)!;
    expect(item).toBeTruthy();
    await expect(acknowledgeAlert.as(caretaker, item.id)).rejects.toThrow(/not found/i);
    await acknowledgeAlert.as(kitchen, item.id);
    expect((await myAlerts.as(kitchen)).some((a) => a.id === item.id)).toBe(false);
    const row = await db().notification.findUniqueOrThrow({ where: { id: item.id }, select: { acknowledgedAt: true } });
    expect(row.acknowledgedAt).toBeInstanceOf(Date);
  });

  it("unacknowledged after an hour → the manager is alerted (once); acknowledged ones aren't escalated", async () => {
    const s = seed().staff;
    const later = new Date(Date.now() + 61 * 60_000);
    await runEscalations({ now: new Date(Date.now() + 30 * 60_000) });
    expect(await db().outboxEvent.count({ where: { bookingId: r.bookingId, type: "staff.escalation" } })).toBe(0);
    await runEscalations({ now: later });
    await runEscalations({ now: later });
    await flush(later);
    const caretakerAlert = await db().notification.findFirstOrThrow({ where: { bookingId: r.bookingId, templateKey: "staff.change", channel: "IN_APP", membershipId: s.caretaker.membershipId } });
    const kitchenAlert = await db().notification.findFirstOrThrow({ where: { bookingId: r.bookingId, templateKey: "staff.change", channel: "IN_APP", membershipId: s.kitchen.membershipId } });
    expect(caretakerAlert.escalatedAt).toBeInstanceOf(Date);
    expect(kitchenAlert.escalatedAt).toBeNull(); // acknowledged above
    const esc = await db().notification.findMany({ where: { bookingId: r.bookingId, templateKey: "staff.escalation", membershipId: s.manager.membershipId, channel: "IN_APP" }, select: { preview: true } });
    expect(esc.some((e) => /Ramesh \(Caretaker\) hasn't acknowledged this for 6\d minutes/.test(e.preview ?? ""))).toBe(true);
    // the manager's own unacknowledged alert goes to the owner instead
    const toOwner = await db().notification.count({ where: { bookingId: r.bookingId, templateKey: "staff.escalation", membershipId: s.owner.membershipId } });
    expect(toOwner).toBeGreaterThan(0);
    // no duplicates
    const before = await db().notification.count({ where: { templateKey: "staff.escalation", bookingId: r.bookingId } });
    await runEscalations({ now: new Date(later.getTime() + 3_600_000) });
    await flush();
    expect(await db().notification.count({ where: { templateKey: "staff.escalation", bookingId: r.bookingId } })).toBe(before);
  });

  it("the 8 am digest goes once a day to each role; the kitchen's has meals and no money", async () => {
    const date = "2037-05-05";
    const at = (hh: string) => new Date(`${date}T${hh}:00+05:30`);
    await runDigest({ now: at("07:30") });
    expect(await db().outboxEvent.count({ where: { type: "staff.digest", dedupeKey: { endsWith: `:${date}` } } })).toBe(0);
    await runDigest({ now: at("08:05") });
    await runDigest({ now: at("09:05") });
    await flush(at("08:06"));
    const errs = await db().outboxEvent.findMany({ where: { type: "staff.digest", error: { not: null } }, select: { error: true }, take: 1 });
    expect(errs).toEqual([]);
    const s = seed().staff;
    const events = (await db().outboxEvent.findMany({ where: { type: "staff.digest", dedupeKey: { endsWith: `:${date}` } }, select: { id: true } })).map((e) => e.id);
    const digest = (m: string) => db().notification.findFirstOrThrow({ where: { templateKey: "staff.digest", membershipId: m, channel: "IN_APP", eventId: { in: events } }, select: { preview: true } });
    const kitchen = await digest(s.kitchen.membershipId);
    const caretaker = await digest(s.caretaker.membershipId);
    expect(kitchen.preview).toMatch(new RegExp(`Arriving: Meera Iyer, Papa's Villa, 3 guests \\(${r.code}\\)`));
    expect(kitchen.preview).toMatch(/Meals: dinner 3/);
    expect(kitchen.preview).not.toMatch(/Collect|₹/);
    expect(caretaker.preview).toMatch(new RegExp(`Collect: ${r.code} ₹`));
    expect(caretaker.preview).not.toMatch(/Meals:/);
    expect(await db().notification.count({ where: { templateKey: "staff.digest", membershipId: s.kitchen.membershipId, channel: "IN_APP", eventId: { in: events } } })).toBe(1);
    // owner and manager also get it by email
    expect(await db().notification.count({ where: { templateKey: "staff.digest", membershipId: s.manager.membershipId, channel: "EMAIL", eventId: { in: events } } })).toBe(1);
  });
});

describe("marketing respects opt-outs", () => {
  it("off by default; when on, birthday wishes go to past guests unless they unsubscribed", async () => {
    const s = seed();
    const today = "2037-06-15";
    const now = new Date(`${today}T03:00:00Z`);
    const past = await db().contact.findMany({ where: { organizationId: s.organizationId, email: { not: null }, bookings: { some: { status: { in: ["CHECKED_OUT", "CLOSED"] } } } }, select: { id: true, email: true }, take: 2 });
    await db().contact.update({ where: { id: past[0].id }, data: { birthday: new Date("1990-06-15T00:00:00Z") } });
    await db().contact.update({ where: { id: past[1].id }, data: { birthday: new Date("1988-06-15T00:00:00Z") } });
    await runMarketing({ now });
    expect(await db().outboxEvent.count({ where: { type: "marketing.birthday" } })).toBe(0);
    const owner = await staffActor("owner");
    await saveGuestInfo.as(owner, { alertEscalationMinutes: 60, digestHour: 8, marketingEnabled: true, rebookPromoCode: "COMEBACK10", wifiName: "FarmFete-Guest", wifiPassword: "mango2026", caretakerName: "Ramesh", caretakerPhone: "+919800000101" });
    await setTemplateEnabled.as(owner, "marketing.birthday", "EMAIL", true);
    expect((await unsubscribe(unsubscribeToken(past[1].id))).ok).toBe(true);
    expect((await unsubscribe(`${past[1].id}.forged`)).ok).toBe(false);
    await runMarketing({ now });
    await runMarketing({ now });
    await flush(new Date(`${today}T05:00:00Z`));
    const rows = await db().notification.findMany({ where: { templateKey: "marketing.birthday", channel: "EMAIL" }, select: { contactId: true, state: true, suppressedReason: true } });
    expect(rows.find((x) => x.contactId === past[0].id)?.state).toBe("SENT");
    expect(rows.find((x) => x.contactId === past[1].id)?.suppressedReason).toBe("guest opted out");
    const mail = sent.find((x) => x.to === past[0].email && x.subject?.startsWith("Happy birthday"))!;
    expect(mail.html).toContain("Unsubscribe");
    await saveGuestInfo.as(owner, { alertEscalationMinutes: 60, digestHour: 8, marketingEnabled: false });
  });
});

describe("provider receipts", () => {
  it("WhatsApp statuses update the log (never backwards); a failure falls back; bad signatures are rejected; STOP opts out", async () => {
    const secret = "app-secret";
    const msg = await db().notification.findFirstOrThrow({ where: { provider: "meta", state: "SENT", audience: "guest" }, select: { id: true, providerMessageId: true, contactId: true } });
    const body = (statuses: unknown[], messages: unknown[] = []) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { statuses, messages } }] }] });
    const sign = (raw: string) => `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
    const read = body([{ id: msg.providerMessageId, status: "read", timestamp: "2100000000" }]);
    expect((await processWhatsAppWebhook(read, "sha256=00", { secret })).status).toBe(401);
    expect((await processWhatsAppWebhook(read, sign(read), { secret })).updated).toBe(1);
    const late = body([{ id: msg.providerMessageId, status: "delivered", timestamp: "2100000001" }]);
    await processWhatsAppWebhook(late, sign(late), { secret });
    expect((await db().notification.findUniqueOrThrow({ where: { id: msg.id }, select: { state: true } })).state).toBe("READ");

    const other = await db().notification.findFirstOrThrow({ where: { provider: "meta", state: "SENT", audience: "staff", templateKey: "staff.change" }, select: { id: true, providerMessageId: true } });
    const failed = body([{ id: other.providerMessageId, status: "failed", errors: [{ code: 131049, title: "Not delivered" }] }]);
    await processWhatsAppWebhook(failed, sign(failed), { secret });
    expect((await db().notification.findFirstOrThrow({ where: { fallbackOfId: other.id }, select: { channel: true } })).channel).toBe("SMS");

    const c = await db().contact.findUniqueOrThrow({ where: { id: msg.contactId! }, select: { phoneE164: true } });
    const stop = body([], [{ from: c.phoneE164!.slice(1), type: "text", text: { body: "STOP" } }]);
    expect((await processWhatsAppWebhook(stop, sign(stop), { secret })).optOuts).toBe(1);
    expect((await db().contactConsent.findFirstOrThrow({ where: { contactId: msg.contactId!, purpose: "MARKETING_WHATSAPP" }, orderBy: { capturedAt: "desc" } })).state).toBe("WITHDRAWN");
  });

  it("Resend events are Svix-verified", async () => {
    const msg = await db().notification.findFirstOrThrow({ where: { provider: "resend", state: "SENT" }, select: { id: true, providerMessageId: true } });
    const secretBytes = Buffer.from("resend-test-secret-bytes");
    const secret = `whsec_${secretBytes.toString("base64")}`;
    const raw = JSON.stringify({ type: "email.delivered", created_at: new Date().toISOString(), data: { email_id: msg.providerMessageId } });
    const id = "msg_1";
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac("sha256", secretBytes).update(`${id}.${ts}.${raw}`).digest("base64");
    expect((await processResendWebhook(raw, { id, timestamp: ts, signature: `v1,${"A".repeat(44)}` }, { secret })).status).toBe(401);
    expect((await processResendWebhook(raw, { id, timestamp: String(Number(ts) - 3600), signature: `v1,${sig}` }, { secret })).status).toBe(401); // replay
    expect((await processResendWebhook(raw, { id, timestamp: ts, signature: `v1,${sig}` }, { secret })).updated).toBe(1);
    expect((await db().notification.findUniqueOrThrow({ where: { id: msg.id }, select: { state: true } })).state).toBe("DELIVERED");
  });

  it("a message in flight when a worker died is never sent twice", async () => {
    const r = await db().notification.findFirstOrThrow({ where: { state: "SENT", channel: "EMAIL" }, select: { organizationId: true, propertyId: true } });
    const row = await db().notification.create({ data: { organizationId: r.organizationId, propertyId: r.propertyId, event: "test", channel: "EMAIL", recipient: "inflight@example.com", payload: {}, dedupeKey: `inflight:${randomUUID()}`, state: "UNKNOWN", audience: "guest", templateKey: "guest.thank_you" } });
    sent.length = 0;
    await runSender({ channels: fake });
    expect(sent.some((x) => x.to === "inflight@example.com")).toBe(false);
    expect((await db().notification.findUniqueOrThrow({ where: { id: row.id }, select: { state: true } })).state).toBe("UNKNOWN");
  });
});

