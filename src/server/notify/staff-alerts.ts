import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import { systemPrisma } from "@/lib/db/client";

/**
 * A staff member's own alerts. They read their rows through their own role (RLS: own
 * membership only); acknowledging and registering a phone for push are narrow system writes
 * after the guard has signed them in and RLS has shown the row is theirs.
 */
const SELF = { perm: "people.self" as const };

export const myAlerts = defineOp(SELF, async ({ db, actor }, filter: "open" | "all" = "open") => {
  if (actor.kind !== "staff") throw new AccessDenied();
  const rows = await db.notification.findMany({
    where: { membershipId: actor.membershipId, channel: "IN_APP", state: { in: ["SENT", "DELIVERED", "READ"] }, ...(filter === "open" ? { OR: [{ ackRequired: true, acknowledgedAt: null }, { ackRequired: false, readAt: null }] } : {}) },
    select: { id: true, event: true, templateKey: true, subject: true, preview: true, createdAt: true, ackRequired: true, acknowledgedAt: true, readAt: true, bookingId: true, escalatedAt: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const codes = new Map<string, string>();
  for (const id of [...new Set(rows.map((r) => r.bookingId).filter((x): x is string => !!x))]) {
    const b = await db.booking.findUnique({ where: { id }, select: { code: true } });
    if (b) codes.set(id, b.code);
  }
  return rows.map((r) => ({ ...r, bookingCode: r.bookingId ? codes.get(r.bookingId) ?? null : null }));
});

export const myAlertCount = defineOp(SELF, async ({ db, actor }) => {
  if (actor.kind !== "staff") return 0;
  return db.notification.count({ where: { membershipId: actor.membershipId, channel: "IN_APP", state: { in: ["SENT", "DELIVERED", "READ"] }, OR: [{ ackRequired: true, acknowledgedAt: null }, { ackRequired: false, readAt: null }] } });
});

/** Acknowledge (alerts that need it) or mark read (the rest). Only your own alerts. */
export const acknowledgeAlert = defineOp(SELF, async ({ db, actor }, id: string) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  const mine = await db.notification.findFirst({ where: { id, membershipId: actor.membershipId, channel: "IN_APP" }, select: { id: true, ackRequired: true, propertyId: true } });
  if (!mine) throw new NotFound("Alert not found");
  const now = new Date();
  await systemPrisma().$transaction(async (tx) => {
    await tx.notification.updateMany({ where: { id, acknowledgedAt: null }, data: mine.ackRequired ? { acknowledgedAt: now, readAt: now } : { readAt: now } });
    if (mine.ackRequired) {
      await tx.auditLog.createMany({ data: [{ organizationId: actor.organizationId, propertyId: mine.propertyId, actorKind: "staff", actorUserId: actor.userId, actorMembershipId: actor.membershipId, action: "notification.acknowledged", entityType: "Notification", entityId: id }] });
    }
  });
  return { ok: true };
});

export const PushSubscriptionInput = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});

/** Registers this phone/browser for alert pushes (re-registering moves the endpoint to you). */
export const savePushSubscription = defineOp(SELF, async ({ actor }, raw: z.input<typeof PushSubscriptionInput>, userAgent?: string) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  const v = PushSubscriptionInput.parse(raw);
  await systemPrisma().pushSubscription.upsert({
    where: { endpoint: v.endpoint },
    create: { organizationId: actor.organizationId, membershipId: actor.membershipId, endpoint: v.endpoint, p256dh: v.keys.p256dh, auth: v.keys.auth, userAgent: userAgent?.slice(0, 200) },
    update: { organizationId: actor.organizationId, membershipId: actor.membershipId, p256dh: v.keys.p256dh, auth: v.keys.auth, failedAt: null, userAgent: userAgent?.slice(0, 200) },
  });
  return { ok: true };
});
