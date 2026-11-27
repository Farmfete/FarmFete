// access: public-system — delivery receipts from WhatsApp (Meta) and Resend, and the marketing
// unsubscribe link. Each is authenticated by its provider's signature (or our HMAC token)
// before anything is read or written.
import "server-only";
import { queryFromWhatsAppMessage } from "@/server/crm/capture";
import { createHmac, timingSafeEqual } from "node:crypto";
import { systemPrisma } from "@/lib/db/client";
import { toE164 } from "@/lib/format/phone";
import { fallback } from "./deliver";
import { unsubscribeToken } from "./plan";

const safeEq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ── WhatsApp (Meta Cloud API) ───────────────────────────────────────────────

/** GET verification handshake when the webhook is registered in Meta's dashboard. */
export function verifyWhatsAppSubscription(q: URLSearchParams): string | null {
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  return token && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token ? q.get("hub.challenge") : null;
}

export function whatsappSignatureOk(raw: string, header: string | null, secret = process.env.WHATSAPP_APP_SECRET ?? "") {
  if (!secret || !header?.startsWith("sha256=")) return false;
  return safeEq(header.slice(7), createHmac("sha256", secret).update(raw).digest("hex"));
}

type WaStatus = { id: string; status: "sent" | "delivered" | "read" | "failed"; timestamp?: string; errors?: { code: number; title?: string; message?: string }[] };
type WaMessage = { from: string; type: string; text?: { body: string }; button?: { text: string } };

export async function processWhatsAppWebhook(raw: string, signature: string | null, opts: { secret?: string } = {}) {
  if (!whatsappSignatureOk(raw, signature, opts.secret)) return { status: 401, updated: 0, optOuts: 0 };
  const body = JSON.parse(raw) as { entry?: { changes?: { value?: { statuses?: WaStatus[]; messages?: WaMessage[]; contacts?: { wa_id?: string; profile?: { name?: string } }[] } }[] }[] };
  const db = systemPrisma();
  let updated = 0;
  let optOuts = 0;
  for (const change of body.entry?.flatMap((e) => e.changes ?? []) ?? []) {
    for (const s of change.value?.statuses ?? []) {
      const n = await db.notification.findFirst({ where: { provider: "meta", providerMessageId: s.id } });
      if (!n) continue;
      const at = s.timestamp ? new Date(Number(s.timestamp) * 1000) : new Date();
      if (s.status === "failed") {
        // Already failed or superseded: nothing to do. Otherwise record and fall back.
        if (n.state === "FAILED") continue;
        const err = s.errors?.map((e) => `${e.code} ${e.title ?? e.message ?? ""}`.trim()).join("; ") ?? "failed";
        await db.notification.update({ where: { id: n.id }, data: { state: "FAILED", failedAt: at, error: `WhatsApp: ${err}`.slice(0, 500) }, select: { id: true } });
        await fallback(db, n, n.preview ?? "");
      } else {
        // Statuses can arrive out of order: never move backwards.
        const rank = { SENT: 1, DELIVERED: 2, READ: 3 } as Record<string, number>;
        const to = s.status === "read" ? "READ" : s.status === "delivered" ? "DELIVERED" : "SENT";
        if ((rank[n.state] ?? 0) >= rank[to]) continue;
        await db.notification.update({ where: { id: n.id }, data: { state: to, ...(to === "DELIVERED" ? { deliveredAt: at } : to === "READ" ? { readAt: at, deliveredAt: n.deliveredAt ?? at } : {}) }, select: { id: true } });
      }
      updated++;
    }
    // Inbound "STOP" withdraws marketing consent for that number (transactional messages continue).
    for (const m of change.value?.messages ?? []) {
      const text = (m.text?.body ?? m.button?.text ?? "").trim().toUpperCase();
      if (!/^(STOP|UNSUBSCRIBE|STOP PROMOTIONS)$/.test(text)) {
        // A message from a new number becomes a query in the Query Directory.
        if (m.type === "text" && m.text?.body) {
          const name = change.value?.contacts?.find((c) => c.wa_id === m.from)?.profile?.name ?? null;
          await queryFromWhatsAppMessage({ from: m.from, name, text: m.text.body });
        }
        continue;
      }
      const phone = toE164(`+${m.from}`);
      if (!phone) continue;
      const contacts = await db.contact.findMany({ where: { phoneE164: phone }, select: { id: true, organizationId: true } });
      for (const c of contacts) {
        await db.contactConsent.create({ data: { organizationId: c.organizationId, contactId: c.id, purpose: "MARKETING_WHATSAPP", state: "WITHDRAWN", source: "whatsapp_stop", capturedAt: new Date() } });
        optOuts++;
      }
    }
  }
  return { status: 200, updated, optOuts };
}

// ── Resend (Svix-signed) ────────────────────────────────────────────────────

export function resendSignatureOk(raw: string, h: { id: string | null; timestamp: string | null; signature: string | null }, secret = process.env.RESEND_WEBHOOK_SECRET ?? "", now = Date.now()) {
  if (!secret || !h.id || !h.timestamp || !h.signature) return false;
  if (Math.abs(now / 1000 - Number(h.timestamp)) > 300) return false; // replay window
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${h.id}.${h.timestamp}.${raw}`).digest("base64");
  return h.signature.split(" ").some((part) => { const [, sig] = part.split(","); return !!sig && safeEq(sig, expected); });
}

export async function processResendWebhook(raw: string, h: { id: string | null; timestamp: string | null; signature: string | null }, opts: { secret?: string; now?: number } = {}) {
  if (!resendSignatureOk(raw, h, opts.secret, opts.now)) return { status: 401, updated: 0 };
  const evt = JSON.parse(raw) as { type: string; created_at?: string; data?: { email_id?: string; bounce?: { message?: string } } };
  const id = evt.data?.email_id;
  if (!id) return { status: 200, updated: 0 };
  const db = systemPrisma();
  const n = await db.notification.findFirst({ where: { provider: "resend", providerMessageId: id }, select: { id: true, state: true, deliveredAt: true } });
  if (!n) return { status: 200, updated: 0 };
  const at = evt.created_at ? new Date(evt.created_at) : new Date();
  const data =
    evt.type === "email.delivered" ? (n.state === "SENT" ? { state: "DELIVERED" as const, deliveredAt: at } : null)
    : evt.type === "email.opened" ? (n.state !== "READ" ? { state: "READ" as const, readAt: at, deliveredAt: n.deliveredAt ?? at } : null)
    : evt.type === "email.bounced" || evt.type === "email.complained" || evt.type === "email.failed" ? { state: "FAILED" as const, failedAt: at, error: `${evt.type}${evt.data?.bounce?.message ? `: ${evt.data.bounce.message}` : ""}`.slice(0, 500) }
    : null;
  if (!data) return { status: 200, updated: 0 };
  await db.notification.update({ where: { id: n.id }, data, select: { id: true } });
  return { status: 200, updated: 1 };
}

// ── unsubscribe link (marketing only) ───────────────────────────────────────

export function contactFromUnsubscribeToken(token: string): string | null {
  const [contactId] = token.split(".");
  if (!/^[0-9a-f-]{36}$/.test(contactId ?? "")) return null;
  return safeEq(token, unsubscribeToken(contactId)) ? contactId : null;
}

/** Withdraws email and WhatsApp marketing consent. Booking messages still arrive. */
export async function unsubscribe(token: string) {
  const contactId = contactFromUnsubscribeToken(token);
  if (!contactId) return { ok: false as const };
  const db = systemPrisma();
  const c = await db.contact.findUnique({ where: { id: contactId }, select: { id: true, organizationId: true } });
  if (!c) return { ok: false as const };
  await db.contactConsent.createMany({
    data: (["MARKETING_EMAIL", "MARKETING_WHATSAPP"] as const).map((purpose) => ({ organizationId: c.organizationId, contactId: c.id, purpose, state: "WITHDRAWN" as const, source: "unsubscribe_link", capturedAt: new Date() })),
  });
  return { ok: true as const };
}
