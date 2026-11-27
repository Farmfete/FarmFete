// access: public-system — throttling for sign-in, OTP and public forms, before anyone is known.
// Counts are kept in Postgres so every server instance sees the same window.
import "server-only";
import { systemPrisma } from "@/lib/db/client";

export type Limit = { max: number; windowSeconds: number };

/** Fixed-window counter: records one hit for `key` and says whether it's within the limit. */
export async function hit(key: string, limit: Limit, now = new Date()): Promise<{ ok: boolean; retryAfterSeconds: number }> {
  const rows = await systemPrisma().$queryRaw<{ hits: number; windowStart: Date }[]>`
    INSERT INTO "RateLimitBucket" ("id", "key", "windowStart", "hits", "createdAt", "updatedAt") VALUES (gen_random_uuid(), ${key.slice(0, 200)}, ${now}, 1, ${now}, ${now})
    ON CONFLICT ("key") DO UPDATE SET
      "hits" = CASE WHEN "RateLimitBucket"."windowStart" <= ${new Date(now.getTime() - limit.windowSeconds * 1000)} THEN 1 ELSE "RateLimitBucket"."hits" + 1 END,
      "windowStart" = CASE WHEN "RateLimitBucket"."windowStart" <= ${new Date(now.getTime() - limit.windowSeconds * 1000)} THEN ${now} ELSE "RateLimitBucket"."windowStart" END,
      "updatedAt" = ${now}
    RETURNING "hits", "windowStart"`;
  const r = rows[0];
  const retry = Math.max(1, Math.ceil((r.windowStart.getTime() + limit.windowSeconds * 1000 - now.getTime()) / 1000));
  return { ok: r.hits <= limit.max, retryAfterSeconds: retry };
}

/** All of the limits must pass (e.g. per person and per connection). Every one is counted. */
export async function hitAll(checks: [string, Limit][], now = new Date()) {
  let ok = true;
  let retry = 0;
  for (const [k, l] of checks) {
    const r = await hit(k, l, now);
    if (!r.ok) { ok = false; retry = Math.max(retry, r.retryAfterSeconds); }
  }
  return { ok, retryAfterSeconds: retry };
}

export const LIMITS = {
  staffLoginPerEmail: { max: 5, windowSeconds: 15 * 60 },
  staffLoginPerIp: { max: 20, windowSeconds: 15 * 60 },
  otpSendPerId: { max: 3, windowSeconds: 10 * 60 },
  otpSendPerIp: { max: 10, windowSeconds: 60 * 60 },
  otpVerifyPerId: { max: 5, windowSeconds: 10 * 60 },
  formPerIp: { max: 5, windowSeconds: 10 * 60 },
  reviewPerIp: { max: 10, windowSeconds: 10 * 60 },
  dataRequestPerContact: { max: 3, windowSeconds: 24 * 60 * 60 },
} satisfies Record<string, Limit>;

/** The client's address as Vercel reports it (not spoofable there), else the first forwarded hop. */
export function clientIp(h: Headers): string {
  return h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

/** Drops windows older than a day (job). */
export async function pruneRateLimits(now = new Date()) {
  return (await systemPrisma().rateLimitBucket.deleteMany({ where: { windowStart: { lt: new Date(now.getTime() - 86_400_000) } } })).count;
}
