import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { StaffActor } from "@/lib/access/actor";
import { audit } from "@/lib/audit";
import { addDays, todayLocal } from "@/lib/format/dates";
import { InvalidRequest } from "@/server/availability/engine";
import { currentPropertyId } from "@/server/availability/ops";
import { staffAlert } from "@/server/notify/bus";
import { defaultStorage, type Storage } from "@/server/storage";
import { photoAssets, storePhotos } from "@/server/storage/photos";

/**
 * Tasks the Owner or a manager gives to a named staff member (ADR-0015):
 *   assign → the person is alerted (app, WhatsApp) → they do it, take photos, send it →
 *   the manager/Owner checks the photos → approved, or sent back with a reason (alerted again).
 * Assigning and checking need task.manage; doing needs task.work, and only on your own tasks.
 */
const staff = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as StaffActor;
};
const OPEN = ["SCHEDULED", "ASSIGNED", "ACCEPTED", "IN_PROGRESS", "BLOCKED", "REOPENED"] as const;

/** People a task can go to (active staff at this property), homes, and today's date. */
export const assignOptions = defineOp({ perm: "task.manage" }, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  const p = await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { timezone: true } });
  const people = await db.membership.findMany({
    where: { status: "ACTIVE", OR: [{ role: { baseRole: "OWNER_ADMIN" } }, { membershipProperties: { some: { propertyId } } }] },
    select: { id: true, displayName: true, role: { select: { baseRole: true, name: true } } },
    orderBy: { displayName: "asc" },
  });
  const units = await db.unit.findMany({ where: { propertyId, isActive: true }, select: { id: true, name: true }, orderBy: { sortOrder: "asc" } });
  return { people: people.map((m) => ({ id: m.id, name: m.displayName, role: m.role.name, baseRole: m.role.baseRole })), units, today: todayLocal(p.timezone) };
});

export const AssignInput = z.object({
  assigneeMembershipId: z.string().uuid("Choose who does it"),
  title: z.string().trim().min(3, "Say what needs doing").max(120),
  notes: z.string().trim().max(1000).optional().or(z.literal("")),
  unitId: z.string().uuid().optional().or(z.literal("")),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date"),
  dueTime: z.string().regex(/^\d{2}:\d{2}$/, "Choose the time").default("18:00"),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "CRITICAL"]).default("NORMAL"),
  photoRequired: z.boolean().default(true),
});

export const assignTask = defineOp({ perm: "task.manage" }, async ({ db, actor }, raw: z.input<typeof AssignInput>) => {
  const a = staff(actor);
  const v = AssignInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  const p = await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { timezone: true } });
  const today = todayLocal(p.timezone);
  if (v.dueDate < today) throw new InvalidRequest("The due date can't be in the past");
  if (v.dueDate > addDays(today, 365)) throw new InvalidRequest("Choose a date within a year");
  const who = await db.membership.findFirst({ where: { id: v.assigneeMembershipId, status: "ACTIVE" }, select: { id: true, displayName: true } });
  if (!who) throw new InvalidRequest("Choose who does it");
  if (v.unitId && !(await db.unit.findFirst({ where: { id: v.unitId, propertyId }, select: { id: true } }))) throw new InvalidRequest("Choose a home from the list");
  const dueAt = new Date(`${v.dueDate}T${v.dueTime}:00+05:30`); // property time (IST)
  const t = await db.task.create({
    data: {
      organizationId: a.organizationId, propertyId, kind: "ADMIN", title: v.title, notes: v.notes || null, state: "ASSIGNED", priority: v.priority,
      unitId: v.unitId || null, assigneeMembershipId: who.id, assignedByMembershipId: a.membershipId, originalDueAt: dueAt, dueAt, photoRequired: v.photoRequired,
    },
    select: { id: true },
  });
  await staffAlert(db, { organizationId: a.organizationId, propertyId }, {
    kind: "task.assigned", roles: [], membershipIds: [who.id], path: "/tasks",
    title: `New task from ${a.name}: ${v.title}`,
    detail: `Due ${v.dueDate.slice(8, 10)}/${v.dueDate.slice(5, 7)} at ${v.dueTime}.${v.notes ? ` ${v.notes.slice(0, 200)}` : ""}${v.photoRequired ? " Send a photo when it's done." : ""}`,
  }, `task.assigned:${t.id}`);
  await audit(db, actor, { action: "task.assigned", entityType: "Task", entityId: t.id, propertyId, after: { title: v.title, assignee: who.displayName, dueAt, photoRequired: v.photoRequired } });
  return { id: t.id, assignee: who.displayName };
});

/** The staff member's own task with its photos (for the done screen). */
async function ownOpenTask(db: Parameters<Parameters<typeof defineOp>[1]>[0]["db"], a: StaffActor, id: string) {
  const t = await db.task.findFirst({
    where: { id, OR: [{ assigneeMembershipId: a.membershipId }, { assigneeMembershipId: null, assigneeRole: null }, { assigneeMembershipId: null, assigneeRole: a.baseRole as never }] },
    select: { id: true, title: true, state: true, propertyId: true, photoRequired: true, assignedByMembershipId: true, assigneeMembershipId: true },
  });
  if (!t) throw new NotFound("Task not found");
  return t;
}

export const SubmitInput = z.object({ note: z.string().trim().max(600).optional().or(z.literal("")) });

/** "Done": photos (if asked for, at least one) and a note; the task waits for checking. */
export const submitTask = defineOp({ perm: "task.work" }, async ({ db, actor }, id: string, raw: z.input<typeof SubmitInput>, files: (File | null)[] = [], storage: Storage = defaultStorage()) => {
  const a = staff(actor);
  const v = SubmitInput.parse(raw);
  const t = await ownOpenTask(db, a, id);
  if (!(OPEN as readonly string[]).includes(t.state)) throw new InvalidRequest(t.state === "SUBMITTED" ? "Already sent for checking" : "This task is closed");
  const real = files.filter((f): f is File => !!f && f.size > 0);
  if (t.photoRequired && !real.length) throw new InvalidRequest("Take at least one photo of the finished work");
  const photos = await storePhotos(storage, real, `tasks/${t.propertyId}`, { max: 6 });
  const mediaIds = await photoAssets(db, { organizationId: a.organizationId, propertyId: t.propertyId, membershipId: a.membershipId }, photos);
  for (const mediaId of mediaIds) await db.taskEvidence.create({ data: { organizationId: a.organizationId, propertyId: t.propertyId, taskId: t.id, mediaId, capturedAt: new Date() }, select: { id: true } });
  const now = new Date();
  await db.task.update({ where: { id: t.id }, data: { state: "SUBMITTED", submittedAt: now, submitNote: v.note || null, assigneeMembershipId: t.assigneeMembershipId ?? a.membershipId, startedAt: undefined }, select: { id: true } });
  // the person who assigned it is told; tasks the system made go to the managers
  await staffAlert(db, { organizationId: a.organizationId, propertyId: t.propertyId }, {
    kind: "task.submitted", roles: ["MANAGER"], ...(t.assignedByMembershipId && t.assignedByMembershipId !== a.membershipId ? { membershipIds: [t.assignedByMembershipId] } : {}), path: "/approvals",
    title: `${a.name} finished: ${t.title}`, detail: `${mediaIds.length ? `${mediaIds.length} photo${mediaIds.length === 1 ? "" : "s"}. ` : ""}${v.note ? v.note.slice(0, 200) : "Check and approve."}`,
  }, `task.submitted:${t.id}:${now.getTime()}`);
  await audit(db, actor, { action: "task.submitted", entityType: "Task", entityId: t.id, propertyId: t.propertyId, after: { photos: mediaIds.length, note: v.note || null } });
  return { photos: mediaIds.length };
});

/** Tasks sent for checking, with their photos (managers and the Owner). */
export const tasksToReview = defineOp({ perm: "task.manage" }, async ({ db, actor }) => {
  const a = staff(actor);
  const rows = await db.task.findMany({
    where: { state: "SUBMITTED" },
    select: {
      id: true, title: true, notes: true, submitNote: true, submittedAt: true, dueAt: true, photoRequired: true, assigneeMembershipId: true,
      assignee: { select: { displayName: true } }, unit: { select: { name: true } }, booking: { select: { code: true } },
      taskEvidences: { select: { mediaId: true }, orderBy: { uploadedAt: "asc" } },
    },
    orderBy: { submittedAt: "asc" }, take: 100,
  });
  return rows.map((r) => ({ ...r, mine: r.assigneeMembershipId === a.membershipId && !a.permissions.has("books.manage") }));
});

export const ReviewInput = z.object({ decision: z.enum(["approve", "reopen"]), note: z.string().trim().max(600).optional().or(z.literal("")) });

/** Approve, or send back with a reason (the staff member is alerted). Not your own work, unless you're the Owner. */
export const reviewTask = defineOp({ perm: "task.manage" }, async ({ db, actor }, id: string, raw: z.input<typeof ReviewInput>) => {
  const a = staff(actor);
  const v = ReviewInput.parse(raw);
  const t = await db.task.findFirst({ where: { id }, select: { id: true, title: true, state: true, propertyId: true, assigneeMembershipId: true, reopenCount: true } });
  if (!t) throw new NotFound("Task not found");
  if (t.state !== "SUBMITTED") throw new InvalidRequest("This task isn't waiting for checking");
  if (t.assigneeMembershipId === a.membershipId && !a.permissions.has("books.manage")) throw new InvalidRequest("Someone else has to check your own task");
  const now = new Date();
  if (v.decision === "approve") {
    await db.task.update({ where: { id }, data: { state: "APPROVED", approvedAt: now, verifierMembershipId: a.membershipId, qaResult: "pass", reviewNote: v.note || null }, select: { id: true } });
  } else {
    if ((v.note ?? "").length < 3) throw new InvalidRequest("Say what still needs doing");
    await db.task.update({ where: { id }, data: { state: "REOPENED", verifierMembershipId: a.membershipId, qaResult: "fail", reviewNote: v.note!, reopenCount: t.reopenCount + 1, submittedAt: null }, select: { id: true } });
  }
  if (t.assigneeMembershipId) {
    await staffAlert(db, { organizationId: a.organizationId, propertyId: t.propertyId }, {
      kind: v.decision === "approve" ? "task.approved" : "task.reopened", roles: [], membershipIds: [t.assigneeMembershipId], path: "/tasks",
      title: v.decision === "approve" ? `Approved: ${t.title}` : `Sent back: ${t.title}`,
      detail: v.decision === "approve" ? (v.note || `Checked by ${a.name}. Thank you.`) : `${a.name}: ${v.note}`,
    }, `task.${v.decision}:${t.id}:${now.getTime()}`);
  }
  await audit(db, actor, { action: v.decision === "approve" ? "task.approved" : "task.reopened", entityType: "Task", entityId: id, propertyId: t.propertyId, after: { note: v.note || null } });
});

/** A task photo: the person who did it, or anyone who checks tasks. */
export const taskPhoto = defineOp({ perm: ["task.work", "task.manage"] }, async ({ db, actor }, mediaId: string) => {
  const a = staff(actor);
  const e = await db.taskEvidence.findFirst({ where: { mediaId }, select: { task: { select: { assigneeMembershipId: true } }, media: { select: { storageKey: true, mimeType: true } } } });
  if (!e) throw new NotFound("Photo not found");
  if (!a.permissions.has("task.manage") && e.task.assigneeMembershipId !== a.membershipId) throw new AccessDenied();
  return { storageKey: e.media.storageKey, mimeType: e.media.mimeType };
});
