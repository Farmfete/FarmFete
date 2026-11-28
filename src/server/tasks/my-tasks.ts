import "server-only";
import { defineOp } from "@/lib/access/op";

/** Open tasks assigned to me, plus unassigned ones in my properties. */
export const myTasks = defineOp({ perm: "task.work" }, async ({ db, actor }) => {
  const me = actor.kind === "staff" ? actor.membershipId : undefined;
  return db.task.findMany({
    where: {
      state: { notIn: ["APPROVED", "CANCELLED"] },
      // mine, my role's (booking tasks), or anyone's
      OR: [
        { assigneeMembershipId: me },
        { assigneeMembershipId: null, assigneeRole: null },
        ...(actor.kind === "staff" ? [{ assigneeMembershipId: null, assigneeRole: actor.baseRole as never }] : []),
      ],
    },
    select: { id: true, title: true, kind: true, state: true, priority: true, dueAt: true, notes: true, photoRequired: true, reviewNote: true, reopenCount: true, unit: { select: { name: true } } },
    orderBy: { dueAt: "asc" },
    take: 50,
  });
});
