"use server";
// access: auth-flow — these actions establish identity; they never read tenant data except
// through loadActor() for the signed-in user's own membership.

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { loadActor } from "@/lib/access/actor";
import { homeFor } from "@/lib/access/nav";
import { getSessionUserId } from "@/lib/auth/session";
import { systemPrisma } from "@/lib/db/client";
import { authBackend } from "@/lib/auth/backend";
import { clientIp, hitAll, LIMITS } from "@/server/security/rate-limit";
import { activateInvitedMemberships } from "@/server/auth/accept-invite";
import { OTP_SENT_MESSAGE, parseGuestIdentifier } from "@/server/auth/guest-otp";

export type FormState = { error?: string; message?: string; identifier?: string } | undefined;

const safeNext = (n: FormDataEntryValue | null, fallback: string) => {
  const s = typeof n === "string" ? n : "";
  return s.startsWith("/") && !s.startsWith("//") ? s : fallback;
};

/** Staff: email + password. Only people with an ACTIVE staff membership get in. */
export async function signInStaff(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = z
    .object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) })
    .safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: "Enter your email and password." };
  const ip = clientIp(await headers());
  const gate = await hitAll([[`login:email:${parsed.data.email}`, LIMITS.staffLoginPerEmail], [`login:ip:${ip}`, LIMITS.staffLoginPerIp]]);
  if (!gate.ok) return { error: `Too many attempts. Try again in ${Math.ceil(gate.retryAfterSeconds / 60)} minutes.` };

  const auth = authBackend();
  const r = await auth.signInWithPassword(parsed.data.email, parsed.data.password);
  if ("error" in r) return { error: "Email or password is incorrect." };

  const actor = await loadActor(systemPrisma(), r.userId);
  if (actor.kind !== "staff") {
    await auth.signOut();
    return { error: "This account has no active staff access. Ask the owner for an invite." };
  }
  redirect(safeNext(form.get("next"), homeFor(actor)));
}

export async function signOut(): Promise<void> {
  await authBackend().signOut();
  redirect("/");
}

/** Invitee sets a password after following the invite link (session comes from /auth/confirm). */
export async function acceptInvite(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = z
    .object({ password: z.string().min(10, "Use at least 10 characters."), confirm: z.string() })
    .refine((v) => v.password === v.confirm, { message: "Passwords don't match." })
    .safeParse({ password: form.get("password"), confirm: form.get("confirm") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your password." };

  const userId = await getSessionUserId();
  if (!userId) return { error: "Your invite link has expired. Ask the owner to resend it." };
  const { error } = await authBackend().updatePassword(parsed.data.password);
  if (error) return { error };
  const activated = await activateInvitedMemberships(userId);
  if (activated === 0) return { error: "No pending invite was found for this account." };
  const actor = await loadActor(systemPrisma(), userId);
  redirect(homeFor(actor));
}

/** Guests: request a one-time code by phone (SMS) or email. Never creates an account. */
export async function requestGuestOtp(_prev: FormState, form: FormData): Promise<FormState> {
  const identifier = String(form.get("identifier") ?? "");
  const id = parseGuestIdentifier(identifier);
  if (!id) return { error: "Enter the mobile number or email you booked with." };
  const key = "phone" in id ? id.phone : id.email;
  const gate = await hitAll([[`otp:send:${key}`, LIMITS.otpSendPerId], [`otp:send-ip:${clientIp(await headers())}`, LIMITS.otpSendPerIp]]);
  if (!gate.ok) return { error: `Too many codes requested. Try again in ${Math.ceil(gate.retryAfterSeconds / 60)} minutes.` };
  // createUser: false — guest logins only exist once a booking created them.
  const { error } = await authBackend().sendOtp(id, { createUser: false });
  if (error) return { error: "We couldn't send a code right now. Please try again." };
  return { message: OTP_SENT_MESSAGE, identifier: "phone" in id ? id.phone : id.email };
}

export async function verifyGuestOtp(_prev: FormState, form: FormData): Promise<FormState> {
  const identifier = String(form.get("identifier") ?? "");
  const token = String(form.get("token") ?? "").replace(/\s/g, "");
  const id = parseGuestIdentifier(identifier);
  if (!id || !/^\d{6}$/.test(token)) return { error: "Enter the 6-digit code.", identifier };
  const gate = await hitAll([[`otp:verify:${"phone" in id ? id.phone : id.email}`, LIMITS.otpVerifyPerId]]);
  if (!gate.ok) return { error: "Too many wrong codes. Ask for a new code in a few minutes.", identifier };
  const auth = authBackend();
  const r = await auth.verifyOtp(id, token, { createUser: false });
  if ("error" in r) return { error: "That code is wrong or has expired.", identifier };
  const actor = await loadActor(systemPrisma(), r.userId);
  if (actor.kind !== "guest") {
    await auth.signOut();
    return { error: "No booking is linked to these details yet." };
  }
  redirect(safeNext(form.get("next"), "/guest"));
}
