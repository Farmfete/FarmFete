import "server-only";
import { defineOp } from "@/lib/access/op";
import { AccessDenied } from "@/lib/access/errors";
import type { StaffActor } from "@/lib/access/actor";
import { systemPrisma } from "@/lib/db/client";
import { addDays, todayLocal } from "@/lib/format/dates";
import { arrivalsBoard } from "@/server/caretaker/desk";
import { prepSheet } from "@/server/kitchen/panel";
import { myTasks } from "@/server/tasks/my-tasks";
import { myAlerts } from "@/server/notify/staff-alerts";
import { sopDetail, sopLibrary } from "@/server/staff/sops";

/**
 * What a staff phone keeps for offline reading: today's (and tomorrow's) work for this role,
 * plus the SOPs. Read-only; nothing here can be changed offline. Kitchen snapshots carry no
 * amounts and no guest contact details (same ops as the kitchen screens).
 */
export const offlineSnapshot = defineOp({ perm: "people.self" }, async ({ actor }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  const a = actor as StaffActor;
  const p = await systemPrisma().property.findFirst({ where: { organizationId: a.organizationId, isActive: true }, select: { timezone: true }, orderBy: { createdAt: "asc" } });
  const today = todayLocal(p?.timezone);
  const has = (x: string) => a.permissions.has(x as never);
  const sops = [];
  for (const s of await sopLibrary.as(a)) sops.push(await sopDetail.as(a, s.key));
  return {
    savedAt: new Date().toISOString(), membershipId: a.membershipId, role: a.baseRole, today,
    guests: has("booking.checkin") ? await arrivalsBoard.as(a, 1) : null,
    tasks: has("task.work") ? (await myTasks.as(a)).filter((t) => t.dueAt.toISOString().slice(0, 10) <= addDays(today, 1)) : [],
    prep: has("kitchen.read") ? [await prepSheet.as(a, today), await prepSheet.as(a, addDays(today, 1))] : null,
    alerts: (await myAlerts.as(a)).slice(0, 30).map((x) => ({ id: x.id, subject: x.subject, preview: x.preview, createdAt: x.createdAt, bookingCode: x.bookingCode })),
    sops,
  };
});
