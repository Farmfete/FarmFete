/**
 * Runs once per server instance before any request. (1) A deployment with a missing secret,
 * a test switch or the wrong Razorpay mode refuses to start, so it can't take a booking half
 * configured. (2) Sentry error monitoring, when SENTRY_DSN is set; personal data is scrubbed.
 */
import type { Instrumentation } from "next";
import { checkDeploymentEnv } from "@/lib/env-check";

export async function register() {
  const problems = checkDeploymentEnv();
  if (problems.length) {
    const list = problems.map((p) => `${p.key}: ${p.problem}`).join("; ");
    throw new Error(`[deploy] environment not ready (${process.env.VERCEL_ENV}): ${list}`);
  }
  if (process.env.SENTRY_DSN && (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge")) {
    const Sentry = await import("@sentry/nextjs");
    const { scrubEvent } = await import("@/lib/observability");
    Sentry.init({
      dsn: process.env.SENTRY_DSN, environment: process.env.SENTRY_ENVIRONMENT ?? process.env.VERCEL_ENV ?? "development",
      release: process.env.VERCEL_GIT_COMMIT_SHA, tracesSampleRate: 0.05, sendDefaultPii: false, beforeSend: scrubEvent,
    });
  }
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (!process.env.SENTRY_DSN) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.captureRequestError(err, request, context);
};
