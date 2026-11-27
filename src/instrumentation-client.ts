/**
 * Browser error monitoring (Sentry) when NEXT_PUBLIC_SENTRY_DSN is set at build time. Loaded
 * lazily after the page is interactive, so it never delays the first paint; without a DSN it
 * isn't in the bundle at all. No replays, no PII.
 */
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  const start = () =>
    void Promise.all([import("@sentry/nextjs"), import("@/lib/observability")]).then(([Sentry, { scrubEvent }]) =>
      Sentry.init({ dsn: process.env.NEXT_PUBLIC_SENTRY_DSN, tracesSampleRate: 0, sendDefaultPii: false, beforeSend: scrubEvent }),
    );
  if (typeof window !== "undefined" && "requestIdleCallback" in window) window.requestIdleCallback(start, { timeout: 5000 });
  else setTimeout(start, 3000);
}
