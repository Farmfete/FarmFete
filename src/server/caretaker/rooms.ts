import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import type { StaffActor } from "@/lib/access/actor";
import { audit } from "@/lib/audit";
import { systemPrisma } from "@/lib/db/client";
import { InvalidRequest } from "@/server/availability/engine";
import { staffAlert } from "@/server/notify/bus";
import { defaultStorage, type Storage } from "@/server/storage";
import { photoAssets, storePhotos } from "@/server/storage/photos";

/**
 * Room readiness per home, from the caretaker's phone. "Not ready" needs a note (and usually
 * photos) and alerts the manager; "Ready" closes any open report. The latest report sets
 * Unit.readiness, which check-in and the manager's board show.
 */
const staff = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as StaffActor;
};

export const READINESS_STATES = ["READY", "CLEANING", "DIRTY", "MAINTENANCE_BLOCKED"] as const;

export const roomsReadiness = defineOp({ perm: ["booking.checkin", "maintenance.read"] }, async ({ db }) => {
  const units = await db.unit.findMany({
    where: { isActive: true, children: { none: {} } }, // homes, not the whole-farm wrapper
    select: { id: true, name: true, readiness: true, bedConfig: true, bhkLabel: true },
    orderBy: { sortOrder: "asc" },
  });
  const open = await db.roomReport.findMany({
    where: { unitId: { in: units.map((u) => u.id) }, resolvedAt: null, status: { not: "READY" } },
    select: { id: true, unitId: true, status: true, note: true, mediaIds: true, createdAt: true, reportedBy: { select: { displayName: true } } },
    orderBy: { createdAt: "desc" },
  });
  return units.map((u) => ({ ...u, open: open.filter((r) => r.unitId === u.id) }));
});

export const ReadinessInput = z.object({
  status: z.enum(READINESS_STATES),
  note: z.string().trim().max(600).optional().or(z.literal("")),
});

export const reportReadiness = defineOp({ perm: "booking.checkin" }, async ({ db, actor }, unitId: string, raw: z.input<typeof ReadinessInput>, files: (File | null)[] = [], storage: Storage = defaultStorage()) => {
  const a = staff(actor);
  const v = ReadinessInput.parse(raw);
  // RLS proves the caretaker can see this home.
  const unit = await db.unit.findFirst({ where: { id: unitId, isActive: true }, select: { id: true, name: true, propertyId: true, readiness: true } });
  if (!unit) throw new NotFound("Home not found");
  if (v.status !== "READY" && (v.note ?? "").length < 3) throw new InvalidRequest("Write what isn't ready (for example: AC not cooling in bedroom 2)");
  const photos = await storePhotos(storage, files, `rooms/${unit.propertyId}`, { max: 6 });
  const sys = systemPrisma();
  return sys.$transaction(async (tx) => {
    const mediaIds = await photoAssets(tx, { organizationId: a.organizationId, propertyId: unit.propertyId, membershipId: a.membershipId }, photos);
    const r = await tx.roomReport.create({
      data: { organizationId: a.organizationId, propertyId: unit.propertyId, unitId: unit.id, status: v.status, note: v.note || null, mediaIds, reportedByMembershipId: a.membershipId, ...(v.status === "READY" ? { resolvedAt: new Date(), resolvedByMembershipId: a.membershipId } : {}) },
      select: { id: true },
    });
    if (v.status === "READY") await tx.roomReport.updateMany({ where: { unitId: unit.id, resolvedAt: null }, data: { resolvedAt: new Date(), resolvedByMembershipId: a.membershipId } });
    // Only the readiness column changes; the caretaker can't edit anything else about a home.
    await tx.unit.update({ where: { id: unit.id }, data: { readiness: v.status }, select: { id: true } });
    if (v.status !== "READY") {
      await staffAlert(tx, { organizationId: a.organizationId, propertyId: unit.propertyId }, {
        kind: "room.not_ready", roles: ["MANAGER", "OWNER_ADMIN"], title: `${unit.name} is not ready`, detail: `${a.name}: ${v.note}${mediaIds.length ? ` (${mediaIds.length} photo${mediaIds.length === 1 ? "" : "s"})` : ""}`,
      }, `room:${r.id}`);
    }
    await audit(tx, a, { propertyId: unit.propertyId, action: "room.readiness", entityType: "Unit", entityId: unit.id, before: { readiness: unit.readiness }, after: { readiness: v.status, note: v.note || null, photos: mediaIds.length } });
    return { id: r.id };
  });
});

/** A manager marks an open report fixed (the home becomes ready). */
export const resolveRoomReport = defineOp({ perm: "maintenance.manage" }, async ({ db, actor }, id: string) => {
  const a = staff(actor);
  const r = await db.roomReport.findFirst({ where: { id }, select: { id: true, unitId: true, propertyId: true, resolvedAt: true } });
  if (!r) throw new NotFound("Report not found");
  if (r.resolvedAt) return;
  const sys = systemPrisma();
  await sys.$transaction(async (tx) => {
    await tx.roomReport.updateMany({ where: { unitId: r.unitId, resolvedAt: null }, data: { resolvedAt: new Date(), resolvedByMembershipId: a.membershipId } });
    await tx.unit.update({ where: { id: r.unitId }, data: { readiness: "READY" }, select: { id: true } });
    await audit(tx, a, { propertyId: r.propertyId, action: "room.resolved", entityType: "RoomReport", entityId: id });
  });
});

/** A room-report photo: staff who can see readiness. */
export const roomPhoto = defineOp({ perm: ["booking.checkin", "maintenance.read"] }, async ({ db }, mediaId: string) => {
  const r = await db.roomReport.findFirst({ where: { mediaIds: { has: mediaId } }, select: { id: true } });
  if (!r) throw new NotFound("Photo not found");
  const m = await systemPrisma().mediaAsset.findUniqueOrThrow({ where: { id: mediaId }, select: { storageKey: true, mimeType: true } });
  return { storageKey: m.storageKey, mimeType: m.mimeType };
});
