/**
 * CRM jobs (system context): lapsed website checkouts → queries with a follow-up task,
 * follow-up reminders, and closing anonymous WhatsApp clicks nobody wrote from.
 */
import { captureAbandonedCheckouts, closeStaleClicks, remindFollowUps } from "@/server/crm/capture";

export async function runCrm(now = new Date()) {
  const abandoned = await captureAbandonedCheckouts(now);
  const reminded = await remindFollowUps(now);
  const closed = await closeStaleClicks(now);
  return { abandoned, reminded, closed };
}

export const CRM_JOBS = {
  crm: { everyMinutes: 5, run: () => runCrm() },
} as const;
