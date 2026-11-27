import type { StaffActor } from "@/lib/access/actor";
import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { NotFound } from "@/lib/access/errors";
import { audit } from "@/lib/audit";
import type { Db } from "@/lib/db/scoped";
import { toE164 } from "@/lib/format/phone";
import { usedVariables, whatsappParams, type Vars } from "@/lib/notify/render";
import { TEMPLATES, TEMPLATE_BY_KEY, VARIABLE_HELP, type Channel } from "@/lib/notify/templates";
import { InvalidRequest } from "@/server/availability/engine";
import { channelsFromEnv, ChannelError } from "./channels";
import { renderMessage } from "./deliver";
import { resolveTemplate } from "./plan";
import { bookingVars, siteUrl } from "./vars";

const OWNER = { perm: "notification.manage" as const };
const CHANNEL = z.enum(["EMAIL", "WHATSAPP", "SMS", "IN_APP"]);

async function currentProperty(db: Db) {
  const p = await db.property.findFirst({ where: { isActive: true }, select: { id: true, organizationId: true }, orderBy: { createdAt: "asc" } });
  if (!p) throw new NotFound("No property");
  return p;
}

/** Every template with, per channel, whether it's on, the version in force and WhatsApp approval. */
export const templatesOverview = defineOp(OWNER, async ({ db, actor }) => {
  const org = actor.kind === "staff" ? actor.organizationId : "";
  const rows = await db.notificationTemplate.findMany({ where: { organizationId: org, locale: "en" }, orderBy: [{ key: "asc" }, { channel: "asc" }, { version: "desc" }], select: { key: true, channel: true, version: true, isActive: true, providerApproval: true, providerTemplateName: true, updatedAt: true } });
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(`${r.key}|${r.channel}`)) latest.set(`${r.key}|${r.channel}`, r);
  const since = new Date(Date.now() - 30 * 86_400_000);
  const counts = await db.notification.groupBy({ by: ["templateKey", "channel", "state"], where: { organizationId: org, createdAt: { gte: since } }, _count: { _all: true } });
  return TEMPLATES.map((t) => ({
    key: t.key, group: t.group, title: t.title, when: t.when,
    channels: t.channels.map((c) => {
      const r = latest.get(`${t.key}|${c}`);
      const sent30 = counts.filter((x) => x.templateKey === t.key && x.channel === c && ["SENT", "DELIVERED", "READ"].includes(x.state)).reduce((s, x) => s + x._count._all, 0);
      const failed30 = counts.filter((x) => x.templateKey === t.key && x.channel === c && x.state === "FAILED").reduce((s, x) => s + x._count._all, 0);
      return { channel: c, enabled: r ? r.isActive : t.enabledByDefault, version: r?.version ?? null, approval: c === "WHATSAPP" ? r?.providerApproval ?? "not synced" : null, updatedAt: r?.updatedAt ?? null, sent30, failed30 };
    }),
  }));
});

export const SAMPLE_VARS: Vars = {
  guest_name: "Asha", property_name: "FarmFete", booking_code: "FF-2612-014", checkin_date: "Thu 10 Dec 2026", checkout_date: "Sat 12 Dec 2026",
  checkin_time: "12:30 pm", checkout_time: "10:30 am", nights: 2, units: "Papa's Villa", guests: "4 adults, 1 child (6)", addons: "Bonfire evening",
  meals: "Breakfast + dinner", total: "₹33,347", paid: "₹10,100", due: "₹23,247", pay_link: `${siteUrl()}/guest/b/FF-2612-014`, portal_link: `${siteUrl()}/guest/b/FF-2612-014`,
  price_table: { text: "Papa's Villa · Thu 10 Dec: ₹11,400\nPapa's Villa · Fri 11 Dec: ₹13,110\nBonfire evening: ₹1,500\nGST 18%: ₹5,087\nTotal: ₹33,347", html: "<table width=\"100%\" style=\"font-size:15px\"><tr><td>Papa's Villa · Thu 10 Dec</td><td align=\"right\">₹11,400</td></tr><tr><td>Papa's Villa · Fri 11 Dec</td><td align=\"right\">₹13,110</td></tr><tr><td>Bonfire evening</td><td align=\"right\">₹1,500</td></tr><tr><td style=\"color:#5b6478\">GST 18%</td><td align=\"right\" style=\"color:#5b6478\">₹5,087</td></tr><tr><td><b>Total</b></td><td align=\"right\"><b>₹33,347</b></td></tr></table>" },
  form_link: `${siteUrl()}/guest/b/FF-2612-014/arrival`, form_opens_on: "Sat 5 Dec 2026", form_pending: "yes", pending_items: "balance ₹23,247 and arrival form",
  policy_summary: "15 or more days before check-in: full refund; 7–14 days: 50% refund; under 7 days: no refund", house_rules: "Pets are welcome.\nSmoking outside only.",
  maps_link: "https://maps.google.com/?q=18.75,73.40", directions: "Take the Lonavala exit, then 12 km towards the dam.", caretaker_name: "Ramesh", caretaker_phone: "+91 98200 00000",
  what_to_carry: "Torch, mosquito repellent, warm layer for the evening", wifi_name: "FarmFete-Guest", wifi_password: "mango2026", emergency_contacts: "Ambulance: 108\nNearest hospital: 14 km",
  review_link: `${siteUrl()}/guest/b/FF-2612-014/review`, rebook_link: `${siteUrl()}/book`, offer_code: "COMEBACK10", enquiry_dates: "Thu 10 Dec 2026 to Sat 12 Dec 2026",
  availability: "free: Papa's Villa (₹24,510 for 2 nights), The Nest (₹12,800 for 2 nights)", brochure_link: `${siteUrl()}/stay`, changes: "Dates: Thu 10 Dec → Sat 12 Dec becomes Fri 11 Dec → Sun 13 Dec\nGuests: 4 adults → 5 adults",
  refund_amount: "₹5,000", refund_status: "sent to your original payment; it takes 5–7 working days to show", note: "", amount: "₹10,100", receipt_number: "RCPT/2026-27/0042",
  unsubscribe_link: `${siteUrl()}/unsubscribe?t=sample`, staff_name: "Ramesh", role_title: "Caretaker", date: "Thu 10 Dec 2026", digest: "Today: Arriving: Asha Rao, Papa's Villa, 5 guests (FF-2612-014) ETA 13:30\nLeaving: none\nCollect: FF-2612-014 ₹23,247",
  alert_title: "Paid, but the dates were taken", detail: "FF-2612-014 paid after the hold lapsed.", link: `${siteUrl()}/staff/alerts`, minutes: 62,
};

/** Variables for the preview: from the most recent confirmed booking when there is one, else the sample. */
async function previewVars(db: Db, key: string): Promise<{ vars: Vars; source: string }> {
  if (TEMPLATE_BY_KEY[key]?.group === "guest") {
    const b = await db.booking.findFirst({ where: { status: { in: ["CONFIRMED", "PRE_ARRIVAL"] } }, orderBy: { confirmedAt: "desc" }, select: { id: true, code: true } });
    if (b) {
      const v = await bookingVars(db, b.id);
      const vars = Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith("_"))) as Vars;
      return { vars: { ...SAMPLE_VARS, ...vars, unsubscribe_link: "" }, source: `booking ${b.code}` };
    }
  }
  return { vars: TEMPLATE_BY_KEY[key]?.group === "marketing" ? SAMPLE_VARS : { ...SAMPLE_VARS, unsubscribe_link: "" }, source: "sample data" };
}

/** One template on one channel: the text in force, its history, variables and a preview. */
export const templateDetail = defineOp(OWNER, async ({ db, actor }, key: string, channel: Channel) => {
  const def = TEMPLATE_BY_KEY[key];
  if (!def || !def.channels.includes(channel)) throw new NotFound("Template not found");
  const org = actor.kind === "staff" ? actor.organizationId : "";
  const t = await resolveTemplate(db, org, key, channel);
  const history = await db.notificationTemplate.findMany({ where: { organizationId: org, key, channel, locale: "en" }, orderBy: { version: "desc" }, take: 20, select: { version: true, createdAt: true, isActive: true, providerApproval: true } });
  const { vars, source } = await previewVars(db, key);
  const preview = await renderMessage(channel, { subject: t!.subject, body: t!.body }, vars);
  return {
    def: { key, title: def.title, when: def.when, group: def.group, variables: def.variables.map((v) => ({ name: v, help: VARIABLE_HELP[v] ?? "" })), attach: def.attach ?? null, defaults: def.defaults[channel] ?? null, whatsapp: def.whatsapp ?? null },
    template: t!, history, preview: { ...preview, source, waParams: t?.whatsapp ? whatsappParams(t.whatsapp.params, vars) : null },
  };
});

export const TemplateInput = z.object({
  subject: z.string().trim().max(200).optional(),
  body: z.string().trim().min(5, "Write the message").max(6000),
  providerTemplateName: z.string().trim().regex(/^[a-z0-9_]{1,512}$/, "Lowercase letters, numbers and _ (as in Meta)").optional(),
  providerLanguage: z.string().trim().regex(/^[a-z]{2}(_[A-Z]{2})?$/).default("en"),
  providerParams: z.string().trim().max(500).optional(), // "guest_name, booking_code, …"
});

function checkVariables(key: string, input: { subject?: string; body: string }) {
  const known = new Set(TEMPLATE_BY_KEY[key].variables);
  const unknown = usedVariables(`${input.subject ?? ""}\n${input.body}`).filter((v) => !known.has(v));
  if (unknown.length) throw new InvalidRequest(`Unknown variable${unknown.length > 1 ? "s" : ""}: ${unknown.map((u) => `{{${u}}}`).join(", ")}`);
}

/** Saving creates a new version; the on/off switch carries over. */
export const saveTemplate = defineOp(OWNER, async ({ db, actor }, key: string, channel: Channel, raw: z.input<typeof TemplateInput>) => {
  if (actor.kind !== "staff") throw new NotFound();
  const def = TEMPLATE_BY_KEY[key];
  if (!def || !def.channels.includes(CHANNEL.parse(channel))) throw new NotFound("Template not found");
  const v = TemplateInput.parse(raw);
  checkVariables(key, v);
  if (channel === "EMAIL" && !v.subject) throw new InvalidRequest("Emails need a subject");
  const params = v.providerParams ? v.providerParams.split(",").map((x) => x.trim()).filter(Boolean) : [];
  const unknownParams = params.filter((p) => !def.variables.includes(p));
  if (unknownParams.length) throw new InvalidRequest(`WhatsApp parameters must be variables of this template: ${unknownParams.join(", ")}`);
  const prev = await db.notificationTemplate.findFirst({ where: { organizationId: actor.organizationId, key, channel, locale: "en" }, orderBy: { version: "desc" } });
  const nameChanged = channel === "WHATSAPP" && prev?.providerTemplateName !== (v.providerTemplateName ?? def.whatsapp?.name);
  const row = await db.notificationTemplate.create({
    data: {
      organizationId: actor.organizationId, key, channel, locale: "en", version: (prev?.version ?? 0) + 1, subject: v.subject ?? null, body: v.body,
      isActive: prev ? prev.isActive : def.enabledByDefault, updatedByMembershipId: actor.membershipId,
      providerTemplateName: channel === "WHATSAPP" ? v.providerTemplateName ?? def.whatsapp?.name ?? null : null,
      providerLanguage: v.providerLanguage, providerParams: channel === "WHATSAPP" ? (params.length ? params : def.whatsapp?.params ?? []) : [],
      // A different Meta template name needs its own approval; same name keeps the synced status.
      providerApproval: channel === "WHATSAPP" ? (nameChanged ? "pending" : prev?.providerApproval ?? "pending") : null,
    },
    select: { version: true },
  });
  await audit(db, actor, { action: "notification.template_saved", entityType: "NotificationTemplate", entityId: `${key}:${channel}:v${row.version}`, after: { key, channel, version: row.version } });
  return row;
});

/** Per-template on/off (per channel). */
export const setTemplateEnabled = defineOp(OWNER, async ({ db, actor }, key: string, channel: Channel, enabled: boolean) => {
  if (actor.kind !== "staff") throw new NotFound();
  const def = TEMPLATE_BY_KEY[key];
  if (!def || !def.channels.includes(channel)) throw new NotFound("Template not found");
  const prev = await db.notificationTemplate.findFirst({ where: { organizationId: actor.organizationId, key, channel, locale: "en" }, orderBy: { version: "desc" } });
  if (prev) await db.notificationTemplate.update({ where: { id: prev.id }, data: { isActive: enabled }, select: { id: true } });
  else {
    const d = def.defaults[channel]!;
    await db.notificationTemplate.create({
      data: {
        organizationId: actor.organizationId, key, channel, locale: "en", version: 1, subject: d.subject ?? null, body: d.body, isActive: enabled, updatedByMembershipId: actor.membershipId,
        providerTemplateName: channel === "WHATSAPP" ? def.whatsapp?.name ?? null : null, providerParams: channel === "WHATSAPP" ? def.whatsapp?.params ?? [] : [], providerApproval: channel === "WHATSAPP" ? "pending" : null,
      },
    });
  }
  await audit(db, actor, { action: enabled ? "notification.template_on" : "notification.template_off", entityType: "NotificationTemplate", entityId: `${key}:${channel}` });
  return { enabled };
});

/** Preview an unsaved edit. */
export const previewDraft = defineOp(OWNER, async ({ db }, key: string, channel: Channel, raw: { subject?: string; body: string }) => {
  if (!TEMPLATE_BY_KEY[key]) throw new NotFound("Template not found");
  const { vars, source } = await previewVars(db, key);
  const known = new Set(TEMPLATE_BY_KEY[key].variables);
  const unknown = usedVariables(`${raw.subject ?? ""}\n${raw.body}`).filter((v) => !known.has(v));
  return { ...(await renderMessage(channel, { subject: raw.subject ?? null, body: raw.body }, vars)), source, unknown };
});

export const TestSendInput = z.object({ to: z.string().trim().min(5).max(160), subject: z.string().trim().max(200).optional(), body: z.string().trim().min(1).max(6000) });

/** Sends the (possibly unsaved) text to one address now, with preview data, and logs it. */
export const testSend = defineOp(OWNER, async ({ db, actor }, key: string, channel: Channel, raw: z.input<typeof TestSendInput>) => {
  if (actor.kind !== "staff") throw new NotFound();
  const v = TestSendInput.parse(raw);
  const p = await currentProperty(db);
  const ch = channelsFromEnv();
  const { vars } = await previewVars(db, key);
  const m = await renderMessage(channel, { subject: v.subject ?? null, body: v.body }, vars);
  const to = channel === "EMAIL" ? z.string().email().parse(v.to.toLowerCase()) : toE164(v.to);
  if (!to) throw new InvalidRequest("Enter a valid mobile number");
  const t = await resolveTemplate(db, actor.organizationId, key, channel);
  let result: { provider: string; id: string | null } | null = null;
  let error: string | null = null;
  try {
    if (channel === "EMAIL") {
      if (!ch.email) throw new ChannelError("Email isn't set up: add RESEND_API_KEY", true);
      result = await ch.email.send({ from: process.env.EMAIL_FROM || "FarmFete <onboarding@resend.dev>", to, subject: `[Test] ${m.subject}`, html: m.html!, text: m.text, tags: { template: key, event: "test" } });
    } else if (channel === "WHATSAPP") {
      if (!ch.whatsapp) throw new ChannelError("WhatsApp isn't set up: add WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID", true);
      if (!t?.whatsapp?.approved) throw new ChannelError(`"${t?.whatsapp?.name}" isn't approved by Meta yet — sync approvals after Meta approves it`, true);
      result = await ch.whatsapp.sendTemplate({ to, name: t.whatsapp.name, language: t.whatsapp.language, params: whatsappParams(t.whatsapp.params, vars) });
    } else if (channel === "SMS") {
      if (!ch.sms) throw new ChannelError("SMS isn't set up: add TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN", true);
      result = await ch.sms.send({ to, body: m.text });
    } else throw new ChannelError("In-app messages can't be test-sent; they appear in the staff Alerts page", true);
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  const now = new Date();
  await db.notification.createMany({
    data: [{
      organizationId: actor.organizationId, propertyId: p.id, event: "test", channel, recipient: to, membershipId: actor.membershipId, audience: "staff",
      templateKey: key, templateVersion: t?.version ?? null, payload: {}, dedupeKey: `test:${key}:${channel}:${now.getTime()}`, subject: m.subject || null, preview: m.text,
      state: error ? "FAILED" : "SENT", sentAt: error ? null : now, failedAt: error ? now : null, error, provider: result?.provider ?? null, providerMessageId: result?.id ?? null,
    }],
  });
  if (error) throw new InvalidRequest(error);
  return { sent: true, provider: result?.provider };
});

/** Reads Meta's template review status (APPROVED/PENDING/REJECTED) into each WhatsApp template. */
export const syncWhatsAppApprovals = defineOp(OWNER, async ({ db, actor }) => {
  if (actor.kind !== "staff") throw new NotFound();
  const ch = channelsFromEnv();
  if (!ch.whatsapp) throw new InvalidRequest("WhatsApp isn't set up: add WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_WABA_ID");
  const remote = await ch.whatsapp.listTemplates().catch((e: Error) => { throw new InvalidRequest(e.message); });
  const result: { key: string; name: string; status: string }[] = [];
  for (const def of TEMPLATES.filter((t) => t.channels.includes("WHATSAPP"))) {
    const t = await resolveTemplate(db, actor.organizationId, def.key, "WHATSAPP");
    const name = t?.whatsapp?.name ?? def.whatsapp?.name;
    if (!name) continue;
    const match = remote.find((r) => r.name === name && (r.language === (t?.whatsapp?.language ?? "en") || r.language.startsWith(t?.whatsapp?.language ?? "en")));
    const status = match ? match.status.toLowerCase() : "missing";
    const approval = status === "approved" ? "approved" : status === "rejected" ? "rejected" : status === "missing" ? "not submitted" : "pending";
    const prev = await db.notificationTemplate.findFirst({ where: { organizationId: actor.organizationId, key: def.key, channel: "WHATSAPP", locale: "en" }, orderBy: { version: "desc" } });
    if (prev) await db.notificationTemplate.update({ where: { id: prev.id }, data: { providerApproval: approval }, select: { id: true } });
    else {
      const d = def.defaults.WHATSAPP!;
      await db.notificationTemplate.create({ data: { organizationId: actor.organizationId, key: def.key, channel: "WHATSAPP", locale: "en", version: 1, body: d.body, isActive: def.enabledByDefault, providerTemplateName: name, providerParams: def.whatsapp?.params ?? [], providerApproval: approval } });
    }
    result.push({ key: def.key, name, status: approval });
  }
  await audit(db, actor, { action: "notification.whatsapp_synced", entityType: "NotificationTemplate", entityId: "whatsapp", after: { approved: result.filter((r) => r.status === "approved").length } });
  return result;
});

export const LogFilter = z.object({
  channel: CHANNEL.optional(), state: z.enum(["QUEUED", "SENT", "DELIVERED", "READ", "FAILED", "UNKNOWN"]).optional(),
  template: z.string().max(60).optional(), q: z.string().trim().max(100).optional(), audience: z.enum(["guest", "staff"]).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

/** The send log: every message with channel, template, recipient, status and times. */
export const sendLog = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof LogFilter>) => {
  const f = LogFilter.parse(raw);
  const where = {
    organizationId: (actor as StaffActor).organizationId, // index-friendly; RLS still applies
    ...(f.channel ? { channel: f.channel } : {}), ...(f.state ? { state: f.state } : {}), ...(f.template ? { templateKey: f.template } : {}), ...(f.audience ? { audience: f.audience } : {}),
    ...(f.q ? { OR: [{ recipient: { contains: f.q, mode: "insensitive" as const } }, { event: { contains: f.q } }, { subject: { contains: f.q, mode: "insensitive" as const } }] } : {}),
  };
  const take = 50;
  // counting stops at 1,000: an exact total of five years of messages would check RLS on every row
  const total = await db.notification.count({ where, take: 1001 });
  const rows = await db.notification.findMany({
    where, orderBy: { createdAt: "desc" }, skip: (f.page - 1) * take, take,
    select: { id: true, createdAt: true, scheduledFor: true, sentAt: true, deliveredAt: true, readAt: true, failedAt: true, event: true, channel: true, audience: true, templateKey: true, templateVersion: true, recipient: true, state: true, error: true, suppressedReason: true, provider: true, subject: true, preview: true, bookingId: true, fallbackOfId: true, ackRequired: true, acknowledgedAt: true, escalatedAt: true },
  });
  return { rows, total: Math.min(total, 1000), more: total > 1000, page: f.page, pages: Math.max(1, Math.ceil(Math.min(total, 1000) / take)) };
});

export const GuestInfoInput = z.object({
  wifiName: z.string().trim().max(80).optional(), wifiPassword: z.string().trim().max(80).optional(),
  caretakerName: z.string().trim().max(80).optional(), caretakerPhone: z.string().trim().max(30).optional(),
  emergencyContacts: z.string().trim().max(1000).optional(), whatToCarry: z.string().trim().max(1000).optional(), directions: z.string().trim().max(2000).optional(),
  brochureUrl: z.string().trim().url().max(500).optional().or(z.literal("")), rebookPromoCode: z.string().trim().toUpperCase().max(40).optional(),
  emailFrom: z.string().trim().max(160).regex(/^(.+<)?[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>?$/, "Like: FarmFete <stay@farmfete.in>").optional().or(z.literal("")),
  staffAlertsWhatsappE164: z.string().trim().max(30).optional(),
  alertEscalationMinutes: z.coerce.number().int().min(5).max(1440), digestHour: z.coerce.number().int().min(0).max(23),
  marketingEnabled: z.boolean(),
});

export const guestInfo = defineOp(OWNER, async ({ db }) => {
  const p = await currentProperty(db);
  return db.guestInfo.findUnique({ where: { propertyId: p.id } });
});

export const saveGuestInfo = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof GuestInfoInput>) => {
  const v = GuestInfoInput.parse(raw);
  const p = await currentProperty(db);
  const shared = v.staffAlertsWhatsappE164 ? toE164(v.staffAlertsWhatsappE164) : null;
  if (v.staffAlertsWhatsappE164 && !shared) throw new InvalidRequest("The staff WhatsApp number doesn't look right");
  const caretaker = v.caretakerPhone ? toE164(v.caretakerPhone) : null;
  const data = { ...v, brochureUrl: v.brochureUrl || null, emailFrom: v.emailFrom || null, staffAlertsWhatsappE164: shared, caretakerPhone: caretaker ?? (v.caretakerPhone || null) };
  await db.guestInfo.upsert({ where: { propertyId: p.id }, create: { organizationId: p.organizationId, propertyId: p.id, ...data }, update: data });
  await audit(db, actor, { action: "notification.guest_info", entityType: "GuestInfo", entityId: p.id, propertyId: p.id, after: { ...data, wifiPassword: data.wifiPassword ? "•••" : null } });
});
