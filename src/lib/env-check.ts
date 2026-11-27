/**
 * What a deployment must have before it serves guests. Production (VERCEL_ENV=production) is
 * strict: live Razorpay keys, every secret set, no test-only switches. Staging (preview) must
 * use Razorpay TEST keys, so nobody can take real money from staging by mistake.
 */
export type EnvProblem = { key: string; problem: string };

const REQUIRED_EVERYWHERE = [
  "DATABASE_URL", "NEXT_PUBLIC_SITE_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY",
  "CRON_SECRET", "NOTIFY_SIGNING_SECRET", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "RESEND_API_KEY", "EMAIL_FROM",
];
const PRODUCTION_ONLY = ["REVIEW_LINK_SECRET", "FILE_URL_SECRET", "BUSINESS_LEGAL_NAME", "BUSINESS_ADDRESS", "GRIEVANCE_OFFICER_NAME", "GRIEVANCE_OFFICER_EMAIL", "SENTRY_DSN"];
const FORBIDDEN_IN_DEPLOYMENTS = ["AUTH_MODE", "LOCAL_AUTH_SECRET", "LOCAL_AUTH_PASSWORD", "LOCAL_OTP_CODE", "LOCAL_AUTH_INSECURE_COOKIE", "EMAIL_OUTBOX_DIR", "RAZORPAY_API_BASE"];

export function checkDeploymentEnv(env: Record<string, string | undefined> = process.env): EnvProblem[] {
  const stage = env.VERCEL_ENV;
  if (stage !== "production" && stage !== "preview") return []; // local development / CI
  const out: EnvProblem[] = [];
  const need = [...REQUIRED_EVERYWHERE, ...(stage === "production" ? PRODUCTION_ONLY : [])];
  for (const k of need) if (!env[k]?.trim()) out.push({ key: k, problem: "missing" });
  for (const k of FORBIDDEN_IN_DEPLOYMENTS) if (env[k]?.trim()) out.push({ key: k, problem: "test-only setting must not be set on a deployment" });
  const key = env.RAZORPAY_KEY_ID ?? "";
  if (stage === "production" && key && !key.startsWith("rzp_live_")) out.push({ key: "RAZORPAY_KEY_ID", problem: "production needs a live key (rzp_live_…)" });
  if (stage === "preview" && key.startsWith("rzp_live_")) out.push({ key: "RAZORPAY_KEY_ID", problem: "staging must use a test key (rzp_test_…), never live" });
  for (const k of ["CRON_SECRET", "NOTIFY_SIGNING_SECRET", "REVIEW_LINK_SECRET", "FILE_URL_SECRET"]) if (env[k] && env[k]!.length < 32) out.push({ key: k, problem: "too short (use openssl rand -base64 32)" });
  if (env.NEXT_PUBLIC_SITE_URL && stage === "production" && !env.NEXT_PUBLIC_SITE_URL.startsWith("https://")) out.push({ key: "NEXT_PUBLIC_SITE_URL", problem: "must be https" });
  return out;
}
