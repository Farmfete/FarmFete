/**
 * Privacy and housekeeping (system context, daily): ID documents past their retention are
 * deleted; old rate-limit windows are pruned.
 */
import { purgeExpiredIds } from "@/server/privacy/requests";
import { pruneRateLimits } from "@/server/security/rate-limit";

export async function runPrivacy(now = new Date()) {
  const ids = await purgeExpiredIds({ now });
  const pruned = await pruneRateLimits(now);
  return { idsDeleted: ids.deleted, rateLimitsPruned: pruned };
}

export const PRIVACY_JOBS = {
  privacy: { everyMinutes: 24 * 60, run: () => runPrivacy() },
} as const;
