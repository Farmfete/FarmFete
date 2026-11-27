/**
 * Production hardening that needs no database: CSRF origin checks, the local-auth switch can't be
 * turned on in a deployment, deployment env checks (live keys in production, test keys on
 * staging), signed file links, error-report scrubbing, every env var documented, no secrets in
 * the source tree.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
import { crossSite } from "@/proxy";
import { localAuthAllowed } from "@/lib/auth/local-mode";
import { checkDeploymentEnv } from "@/lib/env-check";
import { localSignedUrl, verifyLocalSignedUrl } from "@/server/storage";
import { scrubEvent } from "@/lib/observability";

const ROOT = path.resolve(__dirname, "../..");
const req = (method: string, url: string, headers: Record<string, string> = {}) => new NextRequest(url, { method, headers: { host: new URL(url).host, ...headers } });

describe("CSRF: state-changing API calls must come from our own pages", () => {
  it("allows same-origin, refuses other origins", () => {
    expect(crossSite(req("POST", "https://farmfete.in/api/checkout/otp", { origin: "https://farmfete.in" }))).toBeNull();
    expect(crossSite(req("POST", "https://farmfete.in/api/checkout/otp", { origin: "https://evil.example" }))?.status).toBe(403);
    expect(crossSite(req("DELETE", "https://farmfete.in/api/anything", { "sec-fetch-site": "cross-site" }))?.status).toBe(403);
    expect(crossSite(req("POST", "https://farmfete.in/api/enquiry"))?.status).toBe(403); // no origin, no fetch-site, no referer
    expect(crossSite(req("POST", "https://farmfete.in/api/enquiry", { referer: "https://farmfete.in/contact" }))).toBeNull();
  });
  it("leaves reads, webhooks, cron and feeds alone", () => {
    expect(crossSite(req("GET", "https://farmfete.in/api/files?k=x", { origin: "https://evil.example" }))).toBeNull();
    expect(crossSite(req("POST", "https://farmfete.in/api/webhooks/razorpay"))).toBeNull();
    expect(crossSite(req("POST", "https://farmfete.in/api/cron/payments"))).toBeNull();
  });
});

describe("local sign-in (tests only) can never run in a deployment", () => {
  const ok = { AUTH_MODE: "local", LOCAL_AUTH_SECRET: "x".repeat(32) };
  it("is on only with an explicit switch and a long secret", () => {
    expect(localAuthAllowed(ok)).toBe(true);
    expect(localAuthAllowed({ ...ok, LOCAL_AUTH_SECRET: "short" })).toBe(false);
    expect(localAuthAllowed({ LOCAL_AUTH_SECRET: "x".repeat(32) })).toBe(false);
  });
  it("is refused when Supabase is configured or on Vercel production", () => {
    expect(localAuthAllowed({ ...ok, NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co" })).toBe(false);
    expect(localAuthAllowed({ ...ok, VERCEL_ENV: "production" })).toBe(false);
  });
});

describe("deployment environment checks", () => {
  const full = {
    DATABASE_URL: "postgres://x", NEXT_PUBLIC_SITE_URL: "https://farmfete.in", NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s",
    CRON_SECRET: "c".repeat(40), NOTIFY_SIGNING_SECRET: "n".repeat(40), REVIEW_LINK_SECRET: "r".repeat(40), FILE_URL_SECRET: "f".repeat(40),
    RAZORPAY_KEY_ID: "rzp_live_abc", RAZORPAY_KEY_SECRET: "k", RAZORPAY_WEBHOOK_SECRET: "w", RESEND_API_KEY: "re_x", EMAIL_FROM: "FarmFete <stay@farmfete.in>",
    BUSINESS_LEGAL_NAME: "FarmFete LLP", BUSINESS_ADDRESS: "Karjat", GRIEVANCE_OFFICER_NAME: "A", GRIEVANCE_OFFICER_EMAIL: "privacy@farmfete.in", SENTRY_DSN: "https://k@o.ingest.sentry.io/1",
  };
  it("passes a complete production config and ignores local development", () => {
    expect(checkDeploymentEnv({ ...full, VERCEL_ENV: "production" })).toEqual([]);
    expect(checkDeploymentEnv({})).toEqual([]);
  });
  it("production needs live Razorpay keys; staging must never have them", () => {
    expect(checkDeploymentEnv({ ...full, VERCEL_ENV: "production", RAZORPAY_KEY_ID: "rzp_test_x" }).map((p) => p.key)).toContain("RAZORPAY_KEY_ID");
    expect(checkDeploymentEnv({ ...full, VERCEL_ENV: "preview" }).map((p) => p.key)).toContain("RAZORPAY_KEY_ID");
    expect(checkDeploymentEnv({ ...full, VERCEL_ENV: "preview", RAZORPAY_KEY_ID: "rzp_test_x" })).toEqual([]);
  });
  it("flags missing secrets, short secrets and test-only switches", () => {
    const p = checkDeploymentEnv({ ...full, VERCEL_ENV: "production", RAZORPAY_WEBHOOK_SECRET: "", CRON_SECRET: "short", AUTH_MODE: "local", EMAIL_OUTBOX_DIR: "/tmp/x", RAZORPAY_API_BASE: "http://127.0.0.1" });
    expect(p.map((x) => x.key).sort()).toEqual(["AUTH_MODE", "CRON_SECRET", "EMAIL_OUTBOX_DIR", "RAZORPAY_API_BASE", "RAZORPAY_WEBHOOK_SECRET"]);
  });
});

describe("signed links for private files", () => {
  it("works until it expires and can't be altered", () => {
    process.env.FILE_URL_SECRET = "t".repeat(40);
    const url = new URL(localSignedUrl("private/id/abc.jpg", 60, 1_000_000), "http://x");
    const [k, e, s] = ["k", "e", "s"].map((n) => url.searchParams.get(n)!);
    expect(verifyLocalSignedUrl(k, e, s, 1_000_000)).toBe(true);
    expect(verifyLocalSignedUrl(k, e, s, 1_000_000 + 61_000)).toBe(false);
    expect(verifyLocalSignedUrl("private/id/other.jpg", e, s, 1_000_000)).toBe(false);
    expect(verifyLocalSignedUrl(k, String(Number(e) + 3600), s, 1_000_000)).toBe(false);
  });
});

describe("error reports carry no personal data", () => {
  it("drops cookies, bodies and query strings; masks phones and emails", () => {
    const ev = scrubEvent({
      request: { url: "https://farmfete.in/guest/b/FF123?token=abc", cookies: { sb: "x" }, data: { phone: "+919812345678" }, headers: { cookie: "a", authorization: "b", "user-agent": "ua" } },
      user: { email: "a@b.com" }, message: "OTP to +91 98123 45678 failed for asha@example.com", exception: { values: [{ value: "duplicate 9812345678" }] },
    });
    expect(ev.request).toEqual({ url: "https://farmfete.in/guest/b/FF123", headers: { "user-agent": "ua" } });
    expect(ev.user).toBeUndefined();
    expect(ev.message).toBe("OTP to [number] failed for [email]");
    expect(ev.exception.values[0].value).toBe("duplicate [number]");
  });
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    if (/^(node_modules|\.next|generated|\.data|coverage)$/.test(n)) return [];
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe("secrets and configuration", () => {
  const files = [...walk(path.join(ROOT, "src")), ...walk(path.join(ROOT, "tools")), ...walk(path.join(ROOT, "scripts")).filter(() => true)].filter((f) => /\.(ts|tsx|mjs|js|sh)$/.test(f));
  it("every environment variable the app reads is documented in .env.example", () => {
    const example = readFileSync(path.join(ROOT, ".env.example"), "utf8");
    const documented = new Set([...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]));
    const PLATFORM = new Set(["NODE_ENV", "NEXT_RUNTIME", "VERCEL_ENV", "VERCEL_URL", "VERCEL_GIT_COMMIT_SHA", "CI", "TZ", "PORT", "HOME", "PATH"]);
    const used = new Set(files.filter((f) => f.includes(`${path.sep}src${path.sep}`)).flatMap((f) => [...readFileSync(f, "utf8").matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1])));
    const missing = [...used].filter((k) => !documented.has(k) && !PLATFORM.has(k)).sort();
    expect(missing).toEqual([]);
  });
  it("no live keys or private keys are in the source", () => {
    const leaks = files.filter((f) => /rzp_live_[A-Za-z0-9]{8,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|re_[A-Za-z0-9]{20,}|eyJhbGciOiJIUzI1NiIs[A-Za-z0-9_-]{40,}|sk_live_[A-Za-z0-9]{10,}/.test(readFileSync(f, "utf8")));
    expect(leaks.map((f) => path.relative(ROOT, f))).toEqual([]);
  });
  it(".env files are never shipped", () => {
    const ignore = readFileSync(path.join(ROOT, ".gitignore"), "utf8");
    expect(ignore).toMatch(/^\.env\*?$|^\.env$/m);
    expect(ignore).toMatch(/!\.env\.example/);
  });
});
