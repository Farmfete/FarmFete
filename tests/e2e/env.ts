/**
 * The end-to-end world: its own database (ff_e2e_test), its own build (.next-e2e), local sign-in
 * instead of Supabase, the fake Razorpay on :3299, and emails written to a folder. None of these
 * switches can be on in a deployment (src/lib/env-check.ts refuses to boot).
 */
import "dotenv/config";

const base = (process.env.TEST_DATABASE_URL ?? "postgresql://postgres@localhost:54322/ff_test").replace(/\/[^/]+$/, "");
export const E2E = {
  port: 3200,
  appUrl: "http://localhost:3200",
  fakePort: 3299,
  outbox: "/tmp/ff-e2e-outbox",
  otp: "246810",
  password: "e2e-password-farmfete",
  cronSecret: "e2e-cron-secret-0123456789abcdef0123456789",
  keyId: "rzp_test_e2e00000000001",
  keySecret: "e2e-key-secret",
  webhookSecret: "e2e-webhook-secret",
  databaseUrl: `${base}/ff_e2e_test`,
};

export const APP_ENV: Record<string, string> = {
  NODE_ENV: "production",
  NEXT_DIST_DIR: ".next-e2e",
  DATABASE_URL: E2E.databaseUrl,
  DIRECT_URL: E2E.databaseUrl,
  NEXT_PUBLIC_SITE_URL: E2E.appUrl,
  NEXT_PUBLIC_SUPABASE_URL: "",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
  SUPABASE_SERVICE_ROLE_KEY: "",
  AUTH_MODE: "local",
  LOCAL_AUTH_SECRET: "e2e-local-session-secret-0123456789abcdef",
  LOCAL_AUTH_PASSWORD: E2E.password,
  LOCAL_OTP_CODE: E2E.otp,
  LOCAL_AUTH_INSECURE_COOKIE: "1",
  EMAIL_OUTBOX_DIR: E2E.outbox,
  EMAIL_FROM: "FarmFete <stay@farmfete.test>",
  RAZORPAY_KEY_ID: E2E.keyId,
  RAZORPAY_KEY_SECRET: E2E.keySecret,
  RAZORPAY_WEBHOOK_SECRET: E2E.webhookSecret,
  RAZORPAY_API_BASE: `http://127.0.0.1:${E2E.fakePort}/v1`,
  CRON_SECRET: E2E.cronSecret,
  NOTIFY_SIGNING_SECRET: "e2e-notify-signing-secret-0123456789abcdef",
  REVIEW_LINK_SECRET: "e2e-review-link-secret-0123456789abcdef",
  FILE_URL_SECRET: "e2e-file-url-secret-0123456789abcdef01",
  LOCAL_UPLOADS_DIR: "/tmp/ff-e2e-uploads",
  RESEND_API_KEY: "",
  SENTRY_DSN: "",
  NEXT_PUBLIC_SENTRY_DSN: "",
};
