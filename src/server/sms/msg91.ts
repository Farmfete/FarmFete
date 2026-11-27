import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Guest sign-in codes by SMS through MSG91, called by Supabase's "Send SMS" auth hook.
 * India requires DLT: the sender ID (header) and the OTP template must be registered on DLT
 * and linked in MSG91 before messages are delivered. Keys come from the environment only.
 */
export function msg91Configured() {
  return !!(process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID && process.env.SUPABASE_SMS_HOOK_SECRET);
}

/** Verifies a Standard Webhooks signature (what Supabase auth hooks send). */
export function verifyHookSignature(body: string, h: { id: string | null; timestamp: string | null; signature: string | null }, secret: string, nowSec = Math.floor(Date.now() / 1000)) {
  if (!h.id || !h.timestamp || !h.signature) return false;
  const ts = Number(h.timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > 5 * 60) return false; // replay window
  const key = Buffer.from(secret.replace(/^v1,/, "").replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${h.id}.${h.timestamp}.${body}`).digest();
  for (const part of h.signature.split(" ")) {
    const [ver, sig] = part.split(",");
    if (ver !== "v1" || !sig) continue;
    const got = Buffer.from(sig, "base64");
    if (got.length === expected.length && timingSafeEqual(got, expected)) return true;
  }
  return false;
}

/** Sends the code with MSG91's Flow API. The template's variable for the code defaults to "otp". */
export async function sendOtpSms(phoneE164: string, otp: string, fetchImpl: typeof fetch = fetch) {
  const mobile = phoneE164.replace(/^\+/, "");
  if (!/^\d{10,15}$/.test(mobile)) throw new Error("bad phone number");
  const recipient: Record<string, string> = { mobiles: mobile, [process.env.MSG91_OTP_VAR || "otp"]: otp };
  const body: Record<string, unknown> = { template_id: process.env.MSG91_TEMPLATE_ID, short_url: "0", recipients: [recipient] };
  if (process.env.MSG91_SENDER_ID) body.sender = process.env.MSG91_SENDER_ID;
  const r = await fetchImpl("https://control.msg91.com/api/v5/flow", {
    method: "POST",
    headers: { authkey: process.env.MSG91_AUTH_KEY!, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const j = (await r.json().catch(() => ({}))) as { type?: string; message?: string };
  if (!r.ok || j.type === "error") throw new Error(`MSG91: ${j.message ?? r.status}`);
}
