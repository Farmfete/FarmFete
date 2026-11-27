import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { EmailOtpType } from "@supabase/supabase-js";
import { systemPrisma } from "@/lib/db/client";
import { supabaseServer } from "@/lib/supabase/server";
import { LOCAL_SESSION_COOKIE, localAuthAllowed } from "./local-mode";

/**
 * Sign-in, OTP and session, behind one interface. Production and staging use Supabase Auth.
 * `AUTH_MODE=local` is for automated end-to-end tests on a machine without Supabase: a signed
 * session cookie, one shared staff password and one fixed OTP code from the environment. It is
 * refused on any Vercel production deployment and whenever Supabase is configured
 * (see local-mode.ts and instrumentation.ts).
 */

export type Claims = { sub: string; phone: string | null };
export type GuestId = { phone: string } | { email: string };

export interface AuthBackend {
  readonly kind: "supabase" | "local" | "none";
  claims(): Promise<Claims | null>;
  signInWithPassword(email: string, password: string): Promise<{ userId: string } | { error: string }>;
  signOut(): Promise<void>;
  sendOtp(id: GuestId, opts: { createUser: boolean }): Promise<{ error?: string; notFound?: boolean }>;
  verifyOtp(id: GuestId, token: string, opts: { createUser: boolean }): Promise<{ userId: string; phone: string | null } | { error: string }>;
  verifyEmailLink(type: EmailOtpType, tokenHash: string): Promise<boolean>;
  updatePassword(password: string): Promise<{ error?: string }>;
}

function supabaseBackend(): AuthBackend {
  return {
    kind: "supabase",
    async claims() {
      const s = await supabaseServer();
      const { data, error } = await s.auth.getClaims();
      if (error || !data?.claims?.sub) return null;
      const raw = typeof data.claims.phone === "string" && data.claims.phone ? data.claims.phone : null;
      return { sub: data.claims.sub, phone: raw ? (raw.startsWith("+") ? raw : `+${raw}`) : null };
    },
    async signInWithPassword(email, password) {
      const s = await supabaseServer();
      const { data, error } = await s.auth.signInWithPassword({ email, password });
      return error || !data.user ? { error: "invalid" } : { userId: data.user.id };
    },
    async signOut() {
      await (await supabaseServer()).auth.signOut();
    },
    async sendOtp(id, opts) {
      const s = await supabaseServer();
      const { error } = "phone" in id
        ? await s.auth.signInWithOtp({ phone: id.phone, options: { shouldCreateUser: opts.createUser, channel: "sms" } })
        : await s.auth.signInWithOtp({ email: id.email, options: { shouldCreateUser: opts.createUser } });
      if (!error) return {};
      if (/not found|signups not allowed|otp_disabled/i.test(error.message)) return { notFound: true };
      return { error: error.message };
    },
    async verifyOtp(id, token) {
      const s = await supabaseServer();
      const { data, error } = "phone" in id ? await s.auth.verifyOtp({ phone: id.phone, token, type: "sms" }) : await s.auth.verifyOtp({ email: id.email, token, type: "email" });
      if (error || !data.user) return { error: "invalid" };
      return { userId: data.user.id, phone: "phone" in id ? id.phone : null };
    },
    async verifyEmailLink(type, tokenHash) {
      const { error } = await (await supabaseServer()).auth.verifyOtp({ type, token_hash: tokenHash });
      return !error;
    },
    async updatePassword(password) {
      const { error } = await (await supabaseServer()).auth.updateUser({ password });
      return error ? { error: error.message } : {};
    },
  };
}

// ── local (end-to-end tests only) ───────────────────────────────────────────

const secret = () => process.env.LOCAL_AUTH_SECRET ?? "";
const sign = (payload: string) => createHmac("sha256", secret()).update(payload).digest("base64url");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** A stable id for a phone that has no login yet (what Supabase's shouldCreateUser does). */
const phoneUserId = (phone: string) => {
  const h = createHash("sha256").update(`local-guest:${phone}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

async function setSession(userId: string, phone: string | null) {
  const exp = Math.floor(Date.now() / 1000) + 8 * 3600;
  const payload = `${userId}.${exp}.${phone ?? ""}`;
  (await cookies()).set(LOCAL_SESSION_COOKIE, `${payload}.${sign(payload)}`, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production" && process.env.LOCAL_AUTH_INSECURE_COOKIE !== "1", maxAge: 8 * 3600 });
}

function localBackend(): AuthBackend {
  return {
    kind: "local",
    async claims() {
      const v = (await cookies()).get(LOCAL_SESSION_COOKIE)?.value;
      if (!v) return null;
      const i = v.lastIndexOf(".");
      const payload = v.slice(0, i);
      if (!same(v.slice(i + 1), sign(payload))) return null;
      const [sub, exp, phone] = payload.split(".");
      if (Number(exp) < Date.now() / 1000) return null;
      return { sub, phone: phone || null };
    },
    async signInWithPassword(email, password) {
      const want = process.env.LOCAL_AUTH_PASSWORD ?? "";
      if (!want || !same(password, want)) return { error: "invalid" };
      const u = await systemPrisma().user.findFirst({ where: { email }, select: { id: true } });
      if (!u) return { error: "invalid" };
      await setSession(u.id, null);
      return { userId: u.id };
    },
    async signOut() {
      (await cookies()).delete(LOCAL_SESSION_COOKIE);
    },
    async sendOtp(id, opts) {
      if (opts.createUser) return {};
      const c = await systemPrisma().contact.findFirst({ where: { ...("phone" in id ? { phoneE164: id.phone } : { email: id.email }), authUserId: { not: null } }, select: { id: true } });
      return c ? {} : { notFound: true };
    },
    async verifyOtp(id, token, opts) {
      const code = process.env.LOCAL_OTP_CODE ?? "";
      if (!/^\d{6}$/.test(code) || !same(token, code)) return { error: "invalid" };
      const c = await systemPrisma().contact.findFirst({ where: { ...("phone" in id ? { phoneE164: id.phone } : { email: id.email }), authUserId: { not: null } }, select: { authUserId: true } });
      const userId = c?.authUserId ?? (opts.createUser && "phone" in id ? phoneUserId(id.phone) : null);
      if (!userId) return { error: "invalid" };
      const phone = "phone" in id ? id.phone : null;
      await setSession(userId, phone);
      return { userId, phone };
    },
    async verifyEmailLink() {
      return false;
    },
    async updatePassword() {
      return { error: "Passwords are set in Supabase; local mode uses LOCAL_AUTH_PASSWORD." };
    },
  };
}

const none: AuthBackend = {
  kind: "none",
  claims: async () => null,
  signInWithPassword: async () => ({ error: "Sign-in isn't set up (Supabase)." }),
  signOut: async () => {},
  sendOtp: async () => ({ error: "Sign-in isn't set up (Supabase)." }),
  verifyOtp: async () => ({ error: "Sign-in isn't set up (Supabase)." }),
  verifyEmailLink: async () => false,
  updatePassword: async () => ({ error: "Sign-in isn't set up (Supabase)." }),
};

export function authBackend(): AuthBackend {
  if (localAuthAllowed()) return localBackend();
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) return supabaseBackend();
  return none;
}
