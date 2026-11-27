/**
 * The end-to-end test sign-in mode (no "server-only": the proxy reads it too). Allowed only when
 * AUTH_MODE=local, a LOCAL_AUTH_SECRET of 32+ characters is set, Supabase is NOT configured, and
 * this isn't a Vercel production deployment. instrumentation.ts refuses to boot a production
 * deployment that asks for it.
 */
export const LOCAL_SESSION_COOKIE = "ff_local_session";

export function localAuthAllowed(env: Record<string, string | undefined> = process.env): boolean {
  return env.AUTH_MODE === "local" && (env.LOCAL_AUTH_SECRET ?? "").length >= 32 && !env.NEXT_PUBLIC_SUPABASE_URL && env.VERCEL_ENV !== "production";
}

/** Verifies the local session cookie with Web Crypto (works in the proxy). Returns the user id. */
export async function verifyLocalSession(value: string | undefined, secret = process.env.LOCAL_AUTH_SECRET ?? ""): Promise<string | null> {
  if (!value || !secret) return null;
  const i = value.lastIndexOf(".");
  const payload = value.slice(0, i);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
  const expect = btoa(String.fromCharCode(...mac)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (expect !== value.slice(i + 1)) return null;
  const [sub, exp] = payload.split(".");
  return Number(exp) > Date.now() / 1000 ? sub : null;
}
