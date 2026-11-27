import "server-only";
import webpush from "web-push";

/**
 * Delivery adapters. Each is configured from the environment and can be swapped in tests.
 * - Email: Resend (HTTPS API).
 * - WhatsApp: Meta WhatsApp Cloud API (approved templates only). Most Indian BSPs either are
 *   Cloud API partners or offer the same template send; another provider is one adapter.
 * - SMS: Twilio (the same account Supabase uses for OTP). DLT-registered sender for India.
 * - Push: Web Push (VAPID) to the staff PWA.
 */

export type SendResult = { provider: string; id: string | null };
export type EmailMessage = { from: string; to: string; subject: string; html: string; text: string; attachments?: { filename: string; content: Uint8Array }[]; tags?: Record<string, string> };

export interface EmailAdapter { readonly provider: string; send(m: EmailMessage): Promise<SendResult> }
export interface WhatsAppAdapter {
  readonly provider: string;
  sendTemplate(m: { to: string; name: string; language: string; params: string[] }): Promise<SendResult>;
  /** Templates on the WhatsApp Business account with their review status. */
  listTemplates(): Promise<{ name: string; language: string; status: string }[]>;
}
export interface SmsAdapter { readonly provider: string; send(m: { to: string; body: string }): Promise<SendResult> }
export interface PushAdapter {
  readonly provider: string;
  readonly publicKey: string;
  send(sub: { endpoint: string; p256dh: string; auth: string }, payload: { title: string; body: string; url: string; tag?: string }): Promise<{ ok: boolean; gone: boolean }>;
}
export type Channels = { email: EmailAdapter | null; whatsapp: WhatsAppAdapter | null; sms: SmsAdapter | null; push: PushAdapter | null };

export class ChannelError extends Error {
  constructor(message: string, readonly permanent: boolean) {
    super(message);
    this.name = "ChannelError";
  }
}

async function json(res: Response) {
  const t = await res.text();
  try { return t ? JSON.parse(t) : null; } catch { return t; }
}
const permanent = (status: number) => status >= 400 && status < 500 && status !== 429;

export function resendEmail(apiKey: string, base = "https://api.resend.com"): EmailAdapter {
  return {
    provider: "resend",
    async send(m) {
      const res = await fetch(`${base}/emails`, {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          from: m.from, to: [m.to], subject: m.subject, html: m.html, text: m.text,
          attachments: m.attachments?.map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString("base64") })),
          tags: m.tags ? Object.entries(m.tags).map(([name, value]) => ({ name, value: value.replace(/[^A-Za-z0-9_-]/g, "_") })) : undefined,
        }),
        signal: AbortSignal.timeout(20_000),
      });
      const j = await json(res);
      if (!res.ok) throw new ChannelError(`Resend ${res.status}: ${j?.message ?? res.statusText}`, permanent(res.status));
      return { provider: "resend", id: j?.id ?? null };
    },
  };
}

export function metaWhatsApp(cfg: { token: string; phoneNumberId: string; wabaId?: string; base?: string }): WhatsAppAdapter {
  const base = (cfg.base ?? "https://graph.facebook.com/v21.0").replace(/\/$/, "");
  const auth = { authorization: `Bearer ${cfg.token}` };
  return {
    provider: "meta",
    async sendTemplate(m) {
      const res = await fetch(`${base}/${cfg.phoneNumberId}/messages`, {
        method: "POST",
        headers: { ...auth, "content-type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp", to: m.to.replace(/^\+/, ""), type: "template",
          template: { name: m.name, language: { code: m.language }, components: m.params.length ? [{ type: "body", parameters: m.params.map((text) => ({ type: "text", text })) }] : [] },
        }),
        signal: AbortSignal.timeout(20_000),
      });
      const j = await json(res);
      if (!res.ok) throw new ChannelError(`WhatsApp ${res.status}: ${j?.error?.message ?? res.statusText}`, permanent(res.status));
      return { provider: "meta", id: j?.messages?.[0]?.id ?? null };
    },
    async listTemplates() {
      if (!cfg.wabaId) throw new ChannelError("WHATSAPP_WABA_ID isn't set", true);
      const out: { name: string; language: string; status: string }[] = [];
      let url: string | null = `${base}/${cfg.wabaId}/message_templates?fields=name,language,status&limit=200`;
      for (let page = 0; url && page < 10; page++) {
        const res: Response = await fetch(url, { headers: auth, signal: AbortSignal.timeout(20_000) });
        const j = await json(res);
        if (!res.ok) throw new ChannelError(`WhatsApp ${res.status}: ${j?.error?.message ?? res.statusText}`, permanent(res.status));
        out.push(...(j.data ?? []).map((t: { name: string; language: string; status: string }) => ({ name: t.name, language: t.language, status: t.status })));
        url = j.paging?.next ?? null;
      }
      return out;
    },
  };
}

export function twilioSms(cfg: { accountSid: string; authToken: string; from?: string; messagingServiceSid?: string; base?: string }): SmsAdapter {
  const base = cfg.base ?? "https://api.twilio.com";
  return {
    provider: "twilio",
    async send(m) {
      const form = new URLSearchParams({ To: m.to, Body: m.body.slice(0, 1500) });
      if (cfg.messagingServiceSid) form.set("MessagingServiceSid", cfg.messagingServiceSid);
      else if (cfg.from) form.set("From", cfg.from);
      const res = await fetch(`${base}/2010-04-01/Accounts/${cfg.accountSid}/Messages.json`, {
        method: "POST",
        headers: { authorization: "Basic " + Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString("base64"), "content-type": "application/x-www-form-urlencoded" },
        body: form, signal: AbortSignal.timeout(20_000),
      });
      const j = await json(res);
      if (!res.ok) throw new ChannelError(`SMS ${res.status}: ${j?.message ?? res.statusText}`, permanent(res.status));
      return { provider: "twilio", id: j?.sid ?? null };
    },
  };
}

export function vapidPush(cfg: { publicKey: string; privateKey: string; subject: string }): PushAdapter {
  webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
  return {
    provider: "webpush",
    publicKey: cfg.publicKey,
    async send(sub, payload) {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 3600, urgency: "high" });
        return { ok: true, gone: false };
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode ?? 0;
        return { ok: false, gone: status === 404 || status === 410 };
      }
    },
  };
}

let override: Partial<Channels> | null = null;
/** Tests (and only tests) swap the adapters. */
export function setChannelsForTests(c: Partial<Channels> | null) {
  override = c;
}

/**
 * Test / local only: each email is written to EMAIL_OUTBOX_DIR as JSON instead of being sent
 * (the end-to-end journey reads the confirmation and review emails from there). Deployments
 * refuse to boot with EMAIL_OUTBOX_DIR set (src/lib/env-check.ts).
 */
export function fileEmail(dir: string): EmailAdapter {
  return {
    provider: "outbox",
    async send(m) {
      const { mkdir, writeFile } = await import("node:fs/promises");
      const { join } = await import("node:path");
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, `${id}.json`), JSON.stringify({ ...m, attachments: m.attachments?.map((a) => ({ filename: a.filename, bytes: a.content.length })), id }, null, 2));
      return { provider: "outbox", id };
    },
  };
}

export function channelsFromEnv(): Channels {
  const env = process.env;
  const outbox = env.EMAIL_OUTBOX_DIR && env.VERCEL_ENV !== "production" ? fileEmail(env.EMAIL_OUTBOX_DIR) : null;
  const fromEnv: Channels = {
    email: outbox ?? (env.RESEND_API_KEY ? resendEmail(env.RESEND_API_KEY) : null),
    whatsapp: env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID ? metaWhatsApp({ token: env.WHATSAPP_TOKEN, phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID, wabaId: env.WHATSAPP_WABA_ID }) : null,
    sms: env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? twilioSms({ accountSid: env.TWILIO_ACCOUNT_SID, authToken: env.TWILIO_AUTH_TOKEN, from: env.TWILIO_SMS_FROM, messagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID }) : null,
    push: env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY ? vapidPush({ publicKey: env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || "mailto:stay@farmfete.in" }) : null,
  };
  return override ? { ...fromEnv, ...override } : fromEnv;
}
