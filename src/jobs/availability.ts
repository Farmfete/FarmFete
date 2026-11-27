/**
 * Background jobs for availability (run by src/jobs/worker.ts locally, or by
 * /api/cron/<job> on Vercel). System context: they act for the property, not a user.
 */
import { systemPrisma } from "@/lib/db/client";
import { releaseExpiredHolds } from "@/server/availability/engine";
import { syncAllConnectors, syncConnector, type Fetcher } from "@/server/availability/ical-sync";

/** Every minute: release expired holds (claims inactive, bookings HOLD_EXPIRED). */
export async function runHoldSweeper(now = new Date()) {
  return systemPrisma().$transaction((db) => releaseExpiredHolds(db, { now }));
}

/** Every 15 minutes: pull every OTA calendar (B8). */
export async function runCalendarSync(fetcher?: Fetcher, now = new Date()) {
  return syncAllConnectors(systemPrisma(), fetcher, now);
}

/** "Sync now" from the unit page. Caller must have authorised access to the connector first. */
export async function runConnectorSync(connectorId: string, fetcher?: Fetcher) {
  return syncConnector(systemPrisma(), connectorId, fetcher);
}

export const JOBS = {
  "release-holds": { everyMinutes: 1, run: () => runHoldSweeper() },
  "calendar-sync": { everyMinutes: 15, run: () => runCalendarSync() },
} as const;
