import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { RoomsSchema } from "@/lib/content/units";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import { InvalidRequest, releaseConnectorClaims } from "@/server/availability/engine";
import { assertSafeFeedUrl, newFeedToken } from "@/server/availability/ical-sync";
import { currentPropertyId } from "@/server/availability/ops";
import { defaultStorage, IMAGE_TYPES, MAX_IMAGE_BYTES, type Storage } from "@/server/storage";
import { friendlyDbError } from "./errors";
import { imageSize } from "@/lib/format/image-size";

const OWNER = { perm: "property.manage" as const };
export const UNIT_KINDS = ["WHOLE_PROPERTY", "COTTAGE", "ROOM", "LAWN"] as const;
export const UNIT_KIND_LABEL: Record<(typeof UNIT_KINDS)[number], string> = {
  WHOLE_PROPERTY: "Whole property", COTTAGE: "Cottage", ROOM: "Room", LAWN: "Lawn",
};
export const CHANNELS = ["AIRBNB", "BOOKING_COM", "MAKEMYTRIP", "AGODA", "FAMILYFARMS", "OTHER"] as const;

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "unit";

export const unitList = defineOp({ perm: "inventory.read" }, async ({ db }) =>
  db.unit.findMany({
    select: {
      id: true, code: true, name: true, kind: true, parentUnitId: true, maxOccupancy: true, baseOccupancy: true,
      bedrooms: true, bedCount: true, isActive: true, sellOnline: true, sortOrder: true,
      parent: { select: { name: true } },
      _count: { select: { mediaAssets: true, unitAmenities: true } },
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  }),
);

export const unitForEdit = defineOp(OWNER, async ({ db }, id: string | null) => {
  const propertyId = await currentPropertyId(db);
  const [amenities, parents] = [
    await db.amenity.findMany({ where: { propertyId }, select: { id: true, name: true, category: true }, orderBy: [{ category: "asc" }, { name: "asc" }] }),
    await db.unit.findMany({ where: { propertyId, kind: "WHOLE_PROPERTY", ...(id ? { NOT: { id } } : {}) }, select: { id: true, name: true } }),
  ];
  if (!id) return { unit: null, amenities, parents, photos: [], connectors: [], exportUrl: null, storage: defaultStorage().kind };
  const unit = await db.unit.findUnique({
    where: { id },
    include: { unitAmenities: { select: { amenityId: true } }, children: { select: { id: true, name: true } } },
  });
  if (!unit) throw new NotFound("Unit not found");
  const storage = defaultStorage();
  const photos = (await db.mediaAsset.findMany({ where: { unitId: id, deletedAt: null }, select: { id: true, storageKey: true, alt: true, sortOrder: true }, orderBy: { sortOrder: "asc" } }))
    .map((m) => ({ ...m, url: storage.publicUrl(m.storageKey) }));
  const connectors = await db.channelConnector.findMany({
    where: { unitId: id },
    select: { id: true, channel: true, importUrl: true, exportToken: true, isActive: true, lastFetchAt: true, lastSuccessAt: true, lastError: true, lastImportCount: true },
    orderBy: { channel: "asc" },
  });
  const base = env.siteUrl();
  return {
    unit, amenities, parents, photos, storage: storage.kind,
    exportUrl: `${base}/api/ical/${unit.icalExportToken}.ics`,
    connectors: connectors.map((c) => ({ ...c, exportUrl: `${base}/api/ical/${c.exportToken}.ics` })),
  };
});

export const UnitInput = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(2).max(80),
    kind: z.enum(UNIT_KINDS),
    parentUnitId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullable().optional()),
    maxOccupancy: z.coerce.number().int().min(1).max(500),
    baseOccupancy: z.coerce.number().int().min(1).max(500),
    bedrooms: z.coerce.number().int().min(0).max(50),
    bedCount: z.coerce.number().int().min(0).max(100),
    bedConfig: z.string().trim().max(200).optional(),
    shortDesc: z.string().trim().max(200).optional(),
    description: z.string().trim().max(5000).optional(),
    bhkLabel: z.string().trim().max(40).optional(),
    headline: z.string().trim().max(160).optional(),
    priceLabel: z.string().trim().max(80).optional(),
    rooms: RoomsSchema.optional(),
    amenityIds: z.array(z.string().uuid()).default([]),
    isActive: z.coerce.boolean().default(true),
    sellOnline: z.coerce.boolean().default(true),
    instantBook: z.coerce.boolean().default(true),
  })
  .refine((v) => v.baseOccupancy <= v.maxOccupancy, { message: "Base occupancy can't be more than max guests", path: ["baseOccupancy"] })
  .refine((v) => !(v.kind === "WHOLE_PROPERTY" && v.parentUnitId), { message: "A whole-property unit can't sit inside another unit", path: ["parentUnitId"] });

export const saveUnit = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof UnitInput>) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  const input = UnitInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  const fields = {
    name: input.name, kind: input.kind, parentUnitId: input.kind === "WHOLE_PROPERTY" ? null : (input.parentUnitId ?? null),
    maxOccupancy: input.maxOccupancy, baseOccupancy: input.baseOccupancy, bedrooms: input.bedrooms, bedCount: input.bedCount,
    bedConfig: input.bedConfig || null, shortDesc: input.shortDesc || null, description: input.description || null,
    bhkLabel: input.bhkLabel || null, headline: input.headline || null, priceLabel: input.priceLabel || null,
    ...(input.rooms ? { rooms: input.rooms.filter((r) => r.name) } : {}),
    isActive: input.isActive, sellOnline: input.sellOnline, instantBook: input.instantBook,
  };
  try {
    let id = input.id;
    let before: unknown;
    if (id) {
      before = await db.unit.findUnique({ where: { id }, select: Object.fromEntries(Object.keys(fields).map((k) => [k, true])) as never });
      if (!before) throw new NotFound("Unit not found");
      await db.unit.update({ where: { id }, data: fields, select: { id: true } });
    } else {
      const base = slugify(input.name);
      const taken = await db.unit.count({ where: { propertyId, slug: { startsWith: base } } });
      const slug = taken ? `${base}-${taken + 1}` : base;
      id = (await db.unit.create({
        data: {
          organizationId: actor.organizationId, propertyId, ...fields, slug,
          code: slug.toUpperCase().replace(/-/g, "_").slice(0, 20), icalExportToken: newFeedToken(),
          sortOrder: (await db.unit.count({ where: { propertyId } })) * 10,
        },
        select: { id: true },
      })).id;
    }
    await db.unitAmenity.deleteMany({ where: { unitId: id } });
    if (input.amenityIds.length) {
      await db.unitAmenity.createMany({ data: input.amenityIds.map((amenityId) => ({ organizationId: actor.organizationId, propertyId, unitId: id!, amenityId })) });
    }
    await audit(db, actor, { action: input.id ? "unit.update" : "unit.create", entityType: "Unit", entityId: id, propertyId, before, after: { ...fields, amenityIds: input.amenityIds } });
    return { id };
  } catch (err) {
    if (err instanceof InvalidRequest || err instanceof NotFound) throw err;
    friendlyDbError(err);
  }
});

export const AmenityInput = z.object({ name: z.string().trim().min(2).max(60), category: z.string().trim().max(40).optional() });

export const addAmenity = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof AmenityInput>) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  const input = AmenityInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  const existing = await db.amenity.findFirst({ where: { propertyId, name: { equals: input.name, mode: "insensitive" } }, select: { id: true } });
  if (existing) return existing;
  return db.amenity.create({ data: { organizationId: actor.organizationId, propertyId, name: input.name, category: input.category || null }, select: { id: true } });
});

// ── photos ────────────────────────────────────────────────────────────

export const uploadUnitPhotos = defineOp(OWNER, async ({ db, actor }, unitId: string, files: File[], storage: Storage = defaultStorage()) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  const unit = await db.unit.findUnique({ where: { id: unitId }, select: { id: true, propertyId: true, name: true } });
  if (!unit) throw new NotFound("Unit not found");
  const real = files.filter((f) => f && f.size > 0);
  if (!real.length) throw new InvalidRequest("Choose at least one photo");
  if (real.length > 6) throw new InvalidRequest("Upload up to 6 photos at a time");
  let order = (await db.mediaAsset.count({ where: { unitId } })) * 10;
  const created: string[] = [];
  for (const f of real) {
    const ext = IMAGE_TYPES[f.type];
    if (!ext) throw new InvalidRequest(`${f.name}: use JPG, PNG or WebP`);
    if (f.size > MAX_IMAGE_BYTES) throw new InvalidRequest(`${f.name}: photos must be under 8 MB`);
    const bytes = new Uint8Array(await f.arrayBuffer());
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const dims = imageSize(bytes);
    const key = `units/${unit.id}/${randomUUID()}.${ext}`;
    await storage.put(key, bytes, f.type);
    const m = await db.mediaAsset.create({
      data: {
        organizationId: actor.organizationId, propertyId: unit.propertyId, kind: "IMAGE", storageKey: key, isPrivate: false,
        mimeType: f.type, bytes: f.size, sha256, alt: unit.name, width: dims?.width ?? null, height: dims?.height ?? null, unitId: unit.id, sortOrder: (order += 10), uploadedByMembershipId: actor.membershipId,
      },
      select: { id: true },
    });
    created.push(m.id);
  }
  await audit(db, actor, { action: "unit.photos.add", entityType: "Unit", entityId: unit.id, propertyId: unit.propertyId, after: { count: created.length } });
  return created;
});

export const removeUnitPhoto = defineOp(OWNER, async ({ db, actor }, mediaId: string, storage: Storage = defaultStorage()) => {
  const m = await db.mediaAsset.findUnique({ where: { id: mediaId }, select: { id: true, storageKey: true, unitId: true, propertyId: true } });
  if (!m?.unitId) throw new NotFound("Photo not found");
  await db.mediaAsset.update({ where: { id: m.id }, data: { deletedAt: new Date(), unitId: null }, select: { id: true } });
  await storage.remove(m.storageKey);
  await audit(db, actor, { action: "unit.photos.remove", entityType: "Unit", entityId: m.unitId, propertyId: m.propertyId, after: { mediaId } });
});

// ── channel calendars (iCal) ───────────────────────────────────────────

export const ConnectorInput = z.object({
  unitId: z.string().uuid(),
  channel: z.enum(CHANNELS),
  importUrl: z.string().trim().max(2000).refine((u) => { try { assertSafeFeedUrl(u); return true; } catch { return false; } }, "Paste the https:// calendar export link from the channel"),
});

export const addConnector = defineOp(OWNER, async ({ db, actor }, raw: z.input<typeof ConnectorInput>) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  const input = ConnectorInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  const exists = await db.channelConnector.findFirst({ where: { unitId: input.unitId, channel: input.channel }, select: { id: true } });
  const c = exists
    ? await db.channelConnector.update({ where: { id: exists.id }, data: { importUrl: input.importUrl, isActive: true, lastError: null }, select: { id: true } })
    : await db.channelConnector.create({
        data: { organizationId: actor.organizationId, propertyId, unitId: input.unitId, channel: input.channel, capability: "ICAL", importUrl: input.importUrl, exportToken: newFeedToken(), freshnessTargetMinutes: 15 },
        select: { id: true },
      });
  await audit(db, actor, { action: "channel.connect", entityType: "ChannelConnector", entityId: c.id, propertyId, after: { channel: input.channel, unitId: input.unitId } });
  return c;
});

export const disconnectConnector = defineOp(OWNER, async ({ db, actor }, connectorId: string) => {
  const c = await db.channelConnector.findUnique({ where: { id: connectorId }, select: { id: true, propertyId: true } });
  if (!c) throw new NotFound("Connector not found");
  await db.channelConnector.update({ where: { id: c.id }, data: { isActive: false }, select: { id: true } });
  // Its imported blocks stop being refreshed; release them so they don't linger forever.
  await releaseConnectorClaims(db, { connectorId: c.id });
  await audit(db, actor, { action: "channel.disconnect", entityType: "ChannelConnector", entityId: c.id, propertyId: c.propertyId, after: { isActive: false } });
});

/** "Sync now": authorise by reading the connector as the owner; the caller then runs the system sync. */
export const authoriseConnectorSync = defineOp(OWNER, async ({ db }, connectorId: string) => {
  const c = await db.channelConnector.findUnique({ where: { id: connectorId }, select: { id: true, isActive: true } });
  if (!c) throw new NotFound("Connector not found");
  if (!c.isActive) throw new InvalidRequest("This calendar is disconnected");
  return c.id;
});

/** New secret for the unit's export link (the old link stops working, e.g. after a leak). */
export const regenerateUnitFeed = defineOp(OWNER, async ({ db, actor }, unitId: string) => {
  const u = await db.unit.findUnique({ where: { id: unitId }, select: { id: true, propertyId: true } });
  if (!u) throw new NotFound("Unit not found");
  await db.unit.update({ where: { id: u.id }, data: { icalExportToken: newFeedToken() }, select: { id: true } });
  await audit(db, actor, { action: "unit.ical.regenerate", entityType: "Unit", entityId: u.id, propertyId: u.propertyId });
});
