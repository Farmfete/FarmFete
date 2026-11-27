import "server-only";
import type { Db } from "@/lib/db/scoped";
import { renderHtmlBlocks, renderText, whatsappParams, type Vars } from "@/lib/notify/render";
import { TEMPLATE_BY_KEY, type Channel } from "@/lib/notify/templates";
import { receiptPdf, stayBillPdf } from "@/server/bookings/invoice-pdf";
import { ChannelError, type Channels } from "./channels";
import { renderEmail } from "./email";
import { resolveTemplate, type OutboxRow, type Planned } from "./plan";
import { guestInfoFor, siteUrl } from "./vars";

/**
 * Queue → send. `persistPlanned` writes the send log rows (one per message per channel);
 * `sendNotification` delivers one claimed row and records the outcome. WhatsApp that can't
 * go (no approved template, provider error) falls back to email, or SMS if there's no email,
 * unless the guest already got this message by email.
 */

export async function persistPlanned(db: Db, e: OutboxRow, planned: Planned[]): Promise<number> {
  let n = 0;
  for (const p of planned) {
    const t = await resolveTemplate(db, e.organizationId, p.templateKey, p.channel);
    const suppressed = p.suppressedReason ?? (!t ? "no template for this channel" : !t.enabled ? "template switched off" : null);
    const res = await db.notification.createMany({
      data: [{
        organizationId: e.organizationId, propertyId: e.propertyId, event: e.type, channel: p.channel, recipient: p.recipient,
        contactId: p.contactId ?? null, bookingId: e.bookingId, membershipId: p.membershipId ?? null, audience: p.audience,
        templateKey: p.templateKey, payload: JSON.parse(JSON.stringify({ vars: p.vars, attach: p.attach ?? null })),
        dedupeKey: `${e.id}:${p.templateKey}:${p.channel}:${p.recipient}`, eventId: e.id, ackRequired: !!p.ackRequired && p.channel === "IN_APP",
        state: suppressed ? "FAILED" : "QUEUED", suppressedReason: suppressed, scheduledFor: p.scheduledFor ?? new Date(),
      }],
      skipDuplicates: true,
    });
    n += res.count;
  }
  return n;
}

/** Renders a message for a channel (used by the sender, the editor preview and test sends). */
export async function renderMessage(channel: Channel, tpl: { subject: string | null; body: string }, vars: Vars) {
  const text = renderText(tpl.body, vars);
  const subject = renderText(tpl.subject ?? "", vars).text;
  const html = channel === "EMAIL"
    ? await renderEmail({ preview: text.text.split("\n").find((l) => l.trim()) ?? subject, blocks: renderHtmlBlocks(tpl.body, vars).blocks, footer: "FarmFete", siteUrl: siteUrl(), unsubscribe: typeof vars.unsubscribe_link === "string" && vars.unsubscribe_link ? vars.unsubscribe_link : null })
    : null;
  return { subject, text: text.text, html, missing: text.missing };
}

type Row = NonNullable<Awaited<ReturnType<typeof loadRow>>>;
async function loadRow(db: Db, id: string) {
  return db.notification.findUnique({ where: { id } });
}

export type SendOutcome = "sent" | "failed" | "retry" | "skipped" | "fallback";

/** Delivers one notification the caller has claimed (state UNKNOWN = in flight). */
export async function sendNotification(db: Db, id: string, ch: Channels, now = new Date()): Promise<SendOutcome> {
  const n = await loadRow(db, id);
  if (!n) return "skipped";
  const payload = (n.payload ?? {}) as { vars?: Vars; attach?: { kind: "bill" | "receipt"; receiptId?: string } | null; fallbackText?: string };
  const vars = payload.vars ?? {};
  const t = n.templateKey ? await resolveTemplate(db, n.organizationId, n.templateKey, n.channel as Channel) : null;
  // A fallback SMS/email re-uses the WhatsApp wording when its own channel has no template.
  const body = t?.body ?? payload.fallbackText ?? "";
  const subjectTpl = t?.subject ?? (n.templateKey ? TEMPLATE_BY_KEY[n.templateKey]?.title ?? "FarmFete" : "FarmFete");
  const text = renderText(body, vars).text;
  const subject = renderText(subjectTpl, vars).text;
  const done = (data: Parameters<typeof db.notification.update>[0]["data"]) => db.notification.update({ where: { id }, data: { ...data, templateVersion: t?.version ?? null }, select: { id: true } });
  try {
    switch (n.channel) {
      case "IN_APP": {
        await done({ state: "SENT", sentAt: now, subject, preview: text, provider: ch.push ? "webpush" : "in_app" });
        if (ch.push && n.membershipId) await pushTo(db, ch, n.membershipId, { title: subject, body: text.slice(0, 180), url: String(vars.link ?? `${siteUrl()}/staff/alerts`), tag: n.id });
        return "sent";
      }
      case "EMAIL": {
        if (!ch.email) throw new ChannelError("email isn't set up (RESEND_API_KEY)", true);
        const info = n.propertyId ? await guestInfoFor(db, n.propertyId) : null;
        const html = await renderEmail({
          preview: text.split("\n").find((l) => l.trim()) ?? subject, blocks: renderHtmlBlocks(body, vars).blocks,
          footer: "FarmFete", siteUrl: siteUrl(), unsubscribe: typeof vars.unsubscribe_link === "string" && vars.unsubscribe_link ? vars.unsubscribe_link : null,
        });
        const attachments = await attachmentsFor(db, n, payload.attach ?? null);
        const r = await ch.email.send({
          from: info?.emailFrom || process.env.EMAIL_FROM || "FarmFete <onboarding@resend.dev>", to: n.recipient, subject, html, text, attachments,
          tags: { template: n.templateKey ?? "none", event: n.event },
        });
        await done({ state: "SENT", sentAt: now, subject, preview: text, provider: r.provider, providerMessageId: r.id });
        return "sent";
      }
      case "WHATSAPP": {
        if (!ch.whatsapp) throw new ChannelError("WhatsApp isn't set up (WHATSAPP_TOKEN)", true);
        if (!t?.whatsapp?.approved) throw new ChannelError(`no Meta-approved WhatsApp template "${t?.whatsapp?.name ?? n.templateKey}"`, true);
        const r = await ch.whatsapp.sendTemplate({ to: n.recipient, name: t.whatsapp.name, language: t.whatsapp.language, params: whatsappParams(t.whatsapp.params, vars) });
        await done({ state: "SENT", sentAt: now, preview: text, provider: r.provider, providerMessageId: r.id });
        return "sent";
      }
      case "SMS": {
        if (!ch.sms) throw new ChannelError("SMS isn't set up (TWILIO_ACCOUNT_SID)", true);
        const r = await ch.sms.send({ to: n.recipient, body: text });
        await done({ state: "SENT", sentAt: now, preview: text, provider: r.provider, providerMessageId: r.id });
        return "sent";
      }
    }
    return "skipped";
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    const isPermanent = err instanceof ChannelError ? err.permanent : false;
    if (!isPermanent && n.attempts < 3) {
      await db.notification.update({ where: { id }, data: { state: "QUEUED", error: msg, scheduledFor: new Date(now.getTime() + 5 * 60_000 * n.attempts) }, select: { id: true } });
      return "retry";
    }
    await db.notification.update({ where: { id }, data: { state: "FAILED", failedAt: now, error: msg, preview: text, subject: n.channel === "EMAIL" ? subject : null, templateVersion: t?.version ?? null }, select: { id: true } });
    return (await fallback(db, n, text)) ? "fallback" : "failed";
  }
}

/** WhatsApp didn't go: email instead (unless they got this by email already), else SMS. */
export async function fallback(db: Db, n: Row, text: string): Promise<boolean> {
  if (n.channel !== "WHATSAPP" || n.fallbackOfId) return false;
  const isStaff = n.audience === "staff";
  let channel: "EMAIL" | "SMS" | null = null;
  let recipient: string | null = null;
  if (isStaff) {
    // in-app already reached them; SMS only for alerts that need acknowledging
    if (n.templateKey !== "staff.change" && n.templateKey !== "staff.escalation") return false;
    channel = "SMS";
    recipient = n.recipient;
  } else {
    const emailed = n.eventId ? await db.notification.count({ where: { eventId: n.eventId, contactId: n.contactId, channel: "EMAIL", state: { in: ["QUEUED", "SENT", "DELIVERED", "READ", "UNKNOWN"] } } }) : 0;
    if (emailed > 0) {
      await db.notification.update({ where: { id: n.id }, data: { suppressedReason: "covered by the email sent for the same message" }, select: { id: true } });
      return false;
    }
    const c = n.contactId ? await db.contact.findUnique({ where: { id: n.contactId }, select: { email: true } }) : null;
    if (c?.email) { channel = "EMAIL"; recipient = c.email; } else { channel = "SMS"; recipient = n.recipient; }
  }
  const payload = (n.payload ?? {}) as Record<string, unknown>;
  const r = await db.notification.createMany({
    data: [{
      organizationId: n.organizationId, propertyId: n.propertyId, event: n.event, channel, recipient: recipient!, contactId: n.contactId, bookingId: n.bookingId,
      membershipId: n.membershipId, audience: n.audience, templateKey: n.templateKey, payload: JSON.parse(JSON.stringify({ ...payload, fallbackText: text })),
      dedupeKey: `${n.dedupeKey}:fallback`, eventId: n.eventId, fallbackOfId: n.id, state: "QUEUED", scheduledFor: new Date(),
    }],
    skipDuplicates: true,
  });
  return r.count > 0;
}

async function attachmentsFor(db: Db, n: Row, attach: { kind: "bill" | "receipt"; receiptId?: string } | null) {
  if (!attach || !n.bookingId) return undefined;
  const doc = attach.kind === "bill" ? await stayBillPdf(db, n.bookingId) : attach.receiptId ? await receiptPdf(db, n.bookingId, attach.receiptId) : null;
  return doc ? [{ filename: doc.filename, content: doc.bytes }] : undefined;
}

export async function pushTo(db: Db, ch: Channels, membershipId: string, msg: { title: string; body: string; url: string; tag?: string }) {
  if (!ch.push) return 0;
  const subs = await db.pushSubscription.findMany({ where: { membershipId, failedAt: null } });
  let ok = 0;
  for (const s of subs) {
    const r = await ch.push.send(s, msg);
    if (r.ok) { ok++; await db.pushSubscription.update({ where: { id: s.id }, data: { lastSuccessAt: new Date() }, select: { id: true } }); }
    else if (r.gone) await db.pushSubscription.update({ where: { id: s.id }, data: { failedAt: new Date() }, select: { id: true } });
  }
  return ok;
}
