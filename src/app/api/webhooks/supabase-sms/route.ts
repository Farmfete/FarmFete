// access: machine — Supabase "Send SMS" auth hook; authenticated by its Standard Webhooks signature.
// Supabase generates the code and calls this; we deliver it through MSG91. Nothing is stored.
import { msg91Configured, sendOtpSms, verifyHookSignature } from "@/server/sms/msg91";

const fail = (status: number, message: string) => Response.json({ error: { http_code: status, message } }, { status });

export async function POST(request: Request) {
  if (!msg91Configured()) return fail(503, "SMS is not configured");
  const body = await request.text();
  const ok = verifyHookSignature(body, {
    id: request.headers.get("webhook-id"), timestamp: request.headers.get("webhook-timestamp"), signature: request.headers.get("webhook-signature"),
  }, process.env.SUPABASE_SMS_HOOK_SECRET!);
  if (!ok) return fail(401, "Bad signature");
  let payload: { user?: { phone?: string }; sms?: { otp?: string } };
  try { payload = JSON.parse(body); } catch { return fail(400, "Bad payload"); }
  const phone = payload.user?.phone ? `+${payload.user.phone.replace(/^\+/, "")}` : "";
  const otp = payload.sms?.otp ?? "";
  if (!phone || !/^\d{4,8}$/.test(otp)) return fail(400, "Missing phone or code");
  try {
    await sendOtpSms(phone, otp);
  } catch (e) {
    console.error("[sms-hook] send failed", (e as Error).message);
    return fail(502, "Could not send the code");
  }
  return Response.json({});
}
