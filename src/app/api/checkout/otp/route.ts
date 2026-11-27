// access: auth-flow — phone verification for checkout (Supabase SMS OTP). Verifying signs the guest in,
// so the booking they make is linked to this login and the guest portal opens without another code.
import { headers } from "next/headers";
import { z } from "zod";
import { toE164 } from "@/lib/format/phone";
import { authBackend } from "@/lib/auth/backend";
import { clientIp, hitAll, LIMITS } from "@/server/security/rate-limit";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("send"), phone: z.string().min(8).max(30) }),
  z.object({ action: z.literal("verify"), phone: z.string().min(8).max(30), code: z.string().regex(/^\d{6}$/) }),
]);

export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter your mobile number and the 6-digit code" }, { status: 400 });
  const phone = toE164(parsed.data.phone);
  if (!phone) return Response.json({ error: "That phone number doesn't look right" }, { status: 400 });
  const auth = authBackend();
  if (auth.kind === "none") return Response.json({ error: "Phone verification isn't set up yet. Please call or WhatsApp us to book." }, { status: 503 });
  const ip = clientIp(await headers());
  if (parsed.data.action === "send") {
    const gate = await hitAll([[`otp:send:${phone}`, LIMITS.otpSendPerId], [`otp:send-ip:${ip}`, LIMITS.otpSendPerIp]]);
    if (!gate.ok) return Response.json({ error: "Too many codes requested. Wait a few minutes." }, { status: 429, headers: { "retry-after": String(gate.retryAfterSeconds) } });
    // A guest login is created on first verification; it only ever sees this person's own bookings.
    const { error } = await auth.sendOtp({ phone }, { createUser: true });
    if (error) return Response.json({ error: "We couldn't send a code right now. Please try again." }, { status: 502 });
    return Response.json({ sent: true });
  }
  const gate = await hitAll([[`otp:verify:${phone}`, LIMITS.otpVerifyPerId]]);
  if (!gate.ok) return Response.json({ error: "Too many wrong codes. Ask for a new code in a few minutes." }, { status: 429, headers: { "retry-after": String(gate.retryAfterSeconds) } });
  const r = await auth.verifyOtp({ phone }, parsed.data.code, { createUser: true });
  if ("error" in r) return Response.json({ error: "That code is wrong or has expired" }, { status: 400 });
  return Response.json({ verified: true, phone });
}
