import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import { audit } from "@/lib/audit";
import type { Db } from "@/lib/db/scoped";
import { imageSize } from "@/lib/format/image-size";
import { toE164 } from "@/lib/format/phone";
import { pageDef, PAGES, pageText, GALLERY_AREAS, GALLERY_SEASONS } from "@/lib/content/pages";
import { InvalidRequest } from "@/server/availability/engine";
import { currentPropertyId } from "@/server/availability/ops";
import { defaultStorage, IMAGE_TYPES, MAX_IMAGE_BYTES, type Storage } from "@/server/storage";

const EDIT = { perm: "content.manage" as const };
const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const staff = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as { kind: "staff"; organizationId: string; membershipId: string };
};
export const COLLECTIONS = ["HIGHLIGHT", "EXPERIENCE", "EVENT_TYPE", "INSTAGRAM"] as const;
export type Collection = (typeof COLLECTIONS)[number];
export const COLLECTION_LABEL: Record<Collection, string> = { HIGHLIGHT: "Highlights", EXPERIENCE: "Experiences", EVENT_TYPE: "Event types", INSTAGRAM: "Instagram strip" };

// ── images ─────────────────────────────────────────────────────────────

/** Stores one public image and returns its MediaAsset id. Dimensions are read from the file. */
export async function storeImage(db: Db, a: { organizationId: string; membershipId: string }, propertyId: string, f: File, extra: { alt?: string; caption?: string | null; area?: string | null; season?: string | null; showInGallery?: boolean }, storage: Storage) {
  const ext = IMAGE_TYPES[f.type];
  if (!ext) throw new InvalidRequest(`${f.name}: use JPG, PNG or WebP`);
  if (f.size > MAX_IMAGE_BYTES) throw new InvalidRequest(`${f.name}: photos must be under 8 MB`);
  const bytes = new Uint8Array(await f.arrayBuffer());
  const dims = imageSize(bytes);
  const key = `site/${randomUUID()}.${ext}`;
  await storage.put(key, bytes, f.type);
  const count = await db.mediaAsset.count({ where: { propertyId, showInGallery: true } });
  return (await db.mediaAsset.create({
    data: {
      organizationId: a.organizationId, propertyId, kind: "IMAGE", storageKey: key, isPrivate: false, mimeType: f.type, bytes: f.size,
      sha256: createHash("sha256").update(bytes).digest("hex"), width: dims?.width ?? null, height: dims?.height ?? null,
      alt: extra.alt ?? null, caption: extra.caption ?? null, area: extra.area ?? null, season: extra.season ?? null,
      showInGallery: extra.showInGallery ?? false, sortOrder: (count + 1) * 10, uploadedByMembershipId: a.membershipId,
    },
    select: { id: true },
  })).id;
}

/** Renumbers a list 10, 20, 30… then swaps the item with its neighbour. */
export async function move<T extends { id: string; sortOrder: number }>(rows: T[], id: string, dir: "up" | "down", update: (id: string, sortOrder: number) => Promise<unknown>) {
  const i = rows.findIndex((r) => r.id === id);
  if (i < 0) throw new NotFound("Not found");
  const j = dir === "up" ? i - 1 : i + 1;
  if (j < 0 || j >= rows.length) return;
  const order = rows.map((r) => r.id);
  [order[i], order[j]] = [order[j], order[i]];
  for (const [k, rid] of order.entries()) {
    const want = (k + 1) * 10;
    if (rows.find((r) => r.id === rid)!.sortOrder !== want) await update(rid, want);
  }
}

// ── overview + checklist ───────────────────────────────────────────────

export const contentOverview = defineOp(EDIT, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  const p = await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { city: true, phone: true, email: true, latitude: true } });
  const s = await db.siteSettings.findFirst({ where: { propertyId } });
  const pages = await db.page.findMany({ where: { propertyId }, select: { slug: true, status: true, seoTitle: true, updatedAt: true } });
  const counts = Object.fromEntries(
    await (async () => {
      const out: [string, number][] = [];
      for (const c of COLLECTIONS) out.push([c, await db.contentItem.count({ where: { propertyId, collection: c, isPublished: true } })]);
      return out;
    })(),
  ) as Record<Collection, number>;
  const galleryCount = await db.mediaAsset.count({ where: { propertyId, showInGallery: true, deletedAt: null } });
  const faqCount = await db.faq.count({ where: { propertyId, isPublished: true } });
  const unitsWithoutPhotos = await db.unit.findMany({ where: { propertyId, isActive: true, mediaAssets: { none: { deletedAt: null } } }, select: { name: true } });
  const itemsWithoutImage = await db.contentItem.count({ where: { propertyId, isPublished: true, mediaId: null, collection: { in: ["EXPERIENCE", "EVENT_TYPE", "INSTAGRAM"] } } });
  const cancellation = await db.policy.findFirst({ where: { propertyId, kind: "CANCELLATION", status: "APPROVED", effectiveTo: null }, select: { id: true } });
  const todo: { label: string; href: string; important: boolean }[] = [];
  const add = (cond: boolean, label: string, href: string, important = true) => { if (cond) todo.push({ label, href, important }); };
  add(!s?.heroMediaId, "Add a hero photo for the home page", "/admin/content/gallery");
  add(unitsWithoutPhotos.length > 0, `Add photos of ${unitsWithoutPhotos.map((u) => u.name).join(", ")}`, "/admin/units");
  add(!s?.whatsappE164, "Add your WhatsApp number (shows the WhatsApp button)", "/admin/content/settings");
  add(p.city === "To be confirmed", "Add the property address", "/admin/property#details");
  add(!p.latitude, "Set the map pin", "/admin/property#location");
  add(!s?.nearestCity || !s?.distanceKm, "Add the distance from the nearest city", "/admin/content/settings");
  add(p.phone.includes("0000000000") || p.email.endsWith(".test"), "Add the real phone number and email", "/admin/property#details");
  add(!cancellation, "Approve the cancellation policy (the site shows a holding note until then)", "/admin/property#cancellation");
  add(galleryCount === 0, "Upload gallery photos", "/admin/content/gallery");
  add(itemsWithoutImage > 0, `${itemsWithoutImage} experience, event or Instagram item${itemsWithoutImage === 1 ? " has" : "s have"} no photo yet`, "/admin/content/items/EXPERIENCE", false);
  add(!s?.instagramHandle, "Add your Instagram handle", "/admin/content/settings", false);
  add(!s?.ga4MeasurementId && !s?.metaPixelId, "Connect Google Analytics 4 or Meta Pixel", "/admin/content/settings", false);
  return { pages: PAGES.map((d) => ({ ...d, row: pages.find((r) => r.slug === d.slug) ?? null })), counts, galleryCount, faqCount, todo };
});

// ── pages: text + SEO ──────────────────────────────────────────────────

export const pageForEdit = defineOp(EDIT, async ({ db }, slug: string) => {
  const def = pageDef(slug);
  if (!def) throw new NotFound("No such page");
  const propertyId = await currentPropertyId(db);
  const row = await db.page.findFirst({ where: { propertyId, slug } });
  return { def, text: pageText(slug, row?.blocks), seoTitle: row?.seoTitle ?? def.seoTitle, seoDesc: row?.seoDesc ?? def.seoDesc, status: row?.status ?? "DRAFT" };
});

export const savePage = defineOp(EDIT, async ({ db, actor }, slug: string, raw: Record<string, string>) => {
  const a = staff(actor);
  const def = pageDef(slug);
  if (!def) throw new NotFound("No such page");
  const fieldErrors: string[] = [];
  const blocks: Record<string, string> = {};
  for (const f of def.fields) {
    const v = (raw[f.key] ?? "").trim();
    if (v.length > (f.kind === "line" ? 160 : 4000)) fieldErrors.push(`${f.label} is too long`);
    blocks[f.key] = v;
  }
  const seoTitle = (raw.seoTitle ?? "").trim();
  const seoDesc = (raw.seoDesc ?? "").trim();
  if (seoTitle.length < 10 || seoTitle.length > 70) fieldErrors.push("SEO title: 10–70 characters (search results cut longer titles)");
  if (seoDesc.length < 50 || seoDesc.length > 170) fieldErrors.push("SEO description: 50–170 characters");
  if (slug === "home" && !blocks.heroHeading) fieldErrors.push("The hero headline can't be empty");
  if (fieldErrors.length) throw new InvalidRequest(fieldErrors.join(". "));
  const propertyId = await currentPropertyId(db);
  const before = await db.page.findFirst({ where: { propertyId, slug } });
  const data = { title: def.name, blocks, seoTitle, seoDesc, status: "PUBLISHED" as const, publishedAt: before?.publishedAt ?? new Date() };
  const row = before
    ? await db.page.update({ where: { id: before.id }, data, select: { id: true } })
    : await db.page.create({ data: { organizationId: a.organizationId, propertyId, slug, ...data }, select: { id: true } });
  await audit(db, actor, { action: "content.page.save", entityType: "Page", entityId: row.id, propertyId, before: before ? { blocks: before.blocks, seoTitle: before.seoTitle, seoDesc: before.seoDesc } : undefined, after: { blocks, seoTitle, seoDesc } });
});

// ── content items (highlights, experiences, event types, Instagram) ────

export const itemList = defineOp(EDIT, async ({ db }, collection: Collection) => {
  const propertyId = await currentPropertyId(db);
  const storage = defaultStorage();
  const items = await db.contentItem.findMany({
    where: { propertyId, collection }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: { media: { select: { storageKey: true, alt: true } }, addOn: { select: { name: true } } },
  });
  const addOns = await db.addOn.findMany({ where: { propertyId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  return { items: items.map((i) => ({ ...i, imageUrl: i.media ? storage.publicUrl(i.media.storageKey) : null })), addOns };
});

export const ItemInput = z.object({
  title: z.string().trim().min(2, "Add a title").max(120),
  body: z.preprocess(blank, z.string().trim().max(600).optional()),
  linkUrl: z.preprocess(blank, z.string().trim().max(300).regex(/^(https:\/\/|\/)/, "Links start with / (a page on this site) or https://").optional()),
  addOnId: z.preprocess(blank, z.string().uuid().optional()),
  isPublished: z.boolean(),
  slug: z.preprocess(blank, z.string().trim().toLowerCase().max(60).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes (e.g. bonfire-night)").optional()),
  longBody: z.preprocess(blank, z.string().trim().max(8000).optional()),
  galleryIds: z.array(z.string().uuid()).max(24).optional(),
});
const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "item";

export const saveItem = defineOp(EDIT, async ({ db, actor }, collection: Collection, id: string | null, raw: z.input<typeof ItemInput>, image: File | null, galleryUploads: File[] = [], storage: Storage = defaultStorage()) => {
  const a = staff(actor);
  const v = ItemInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  const newPhotos = galleryUploads.filter((f) => f && f.size > 0);
  if (newPhotos.length > 12) throw new InvalidRequest("Upload up to 12 photos at a time");
  if (newPhotos.length) {
    const added: string[] = [];
    for (const f of newPhotos) added.push(await storeImage(db, a, propertyId, f, { alt: v.title }, storage));
    v.galleryIds = [...(v.galleryIds ?? []), ...added];
  }
  const mediaId = image && image.size > 0 ? await storeImage(db, a, propertyId, image, { alt: v.title }, storage) : undefined;
  const detail = collection === "EXPERIENCE" || collection === "EVENT_TYPE";
  let slug: string | null = null;
  if (detail) {
    // every experience/event gets its own page; the address follows the title unless set
    const want = v.slug ?? slugify(v.title);
    slug = want;
    for (let n = 2; await db.contentItem.findFirst({ where: { propertyId, collection, slug, ...(id ? { id: { not: id } } : {}) }, select: { id: true } }); n++) slug = `${want}-${n}`;
  }
  let galleryIds: string[] | undefined;
  if (detail && v.galleryIds) {
    const uniq = [...new Set(v.galleryIds)];
    const ok = uniq.length ? await db.mediaAsset.findMany({ where: { id: { in: uniq }, propertyId, deletedAt: null, isPrivate: false }, select: { id: true } }) : [];
    const okSet = new Set(ok.map((x) => x.id));
    galleryIds = uniq.filter((x) => okSet.has(x));
  }
  const data = { title: v.title, body: v.body ?? null, linkUrl: v.linkUrl ?? null, addOnId: collection === "EXPERIENCE" ? (v.addOnId ?? null) : null, isPublished: v.isPublished, ...(mediaId ? { mediaId } : {}), ...(detail ? { slug, longBody: v.longBody ?? null } : {}), ...(galleryIds ? { galleryIds } : {}) };
  let rowId = id;
  if (id) {
    const before = await db.contentItem.findFirst({ where: { id, propertyId, collection } });
    if (!before) throw new NotFound("Item not found");
    await db.contentItem.update({ where: { id }, data, select: { id: true } });
    await audit(db, actor, { action: "content.item.update", entityType: "ContentItem", entityId: id, propertyId, before, after: data });
  } else {
    const last = await db.contentItem.findFirst({ where: { propertyId, collection }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
    rowId = (await db.contentItem.create({ data: { organizationId: a.organizationId, propertyId, collection, sortOrder: (last?.sortOrder ?? 0) + 10, ...data }, select: { id: true } })).id;
    await audit(db, actor, { action: "content.item.create", entityType: "ContentItem", entityId: rowId, propertyId, after: { collection, ...data } });
  }
  return { id: rowId! };
});

export const moveItem = defineOp(EDIT, async ({ db, actor }, id: string, dir: "up" | "down") => {
  const item = await db.contentItem.findUnique({ where: { id }, select: { collection: true, propertyId: true } });
  if (!item) throw new NotFound("Item not found");
  const rows = await db.contentItem.findMany({ where: { propertyId: item.propertyId, collection: item.collection }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, sortOrder: true } });
  await move(rows, id, dir, (rid, sortOrder) => db.contentItem.update({ where: { id: rid }, data: { sortOrder }, select: { id: true } }));
  await audit(db, actor, { action: "content.item.move", entityType: "ContentItem", entityId: id, propertyId: item.propertyId, after: { dir } });
});

export const deleteItem = defineOp(EDIT, async ({ db, actor }, id: string) => {
  const item = await db.contentItem.findUnique({ where: { id } });
  if (!item) throw new NotFound("Item not found");
  await db.contentItem.delete({ where: { id } });
  await audit(db, actor, { action: "content.item.delete", entityType: "ContentItem", entityId: id, propertyId: item.propertyId, before: item });
});

export const removeItemImage = defineOp(EDIT, async ({ db, actor }, id: string) => {
  const item = await db.contentItem.findUnique({ where: { id }, select: { propertyId: true, mediaId: true } });
  if (!item) throw new NotFound("Item not found");
  await db.contentItem.update({ where: { id }, data: { mediaId: null }, select: { id: true } });
  await audit(db, actor, { action: "content.item.image_remove", entityType: "ContentItem", entityId: id, propertyId: item.propertyId, before: { mediaId: item.mediaId } });
});

// ── gallery ────────────────────────────────────────────────────────────

export const galleryList = defineOp(EDIT, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  const storage = defaultStorage();
  const rows = await db.mediaAsset.findMany({
    where: { propertyId, showInGallery: true, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, storageKey: true, alt: true, caption: true, area: true, season: true, width: true, height: true, sortOrder: true },
  });
  const s = await db.siteSettings.findFirst({ where: { propertyId }, select: { heroMediaId: true } });
  return { photos: rows.map((r) => ({ ...r, url: storage.publicUrl(r.storageKey) })), heroMediaId: s?.heroMediaId ?? null, areas: GALLERY_AREAS, seasons: GALLERY_SEASONS, storage: storage.kind };
});

const tag = (list: readonly string[]) => z.preprocess(blank, z.string().refine((v) => list.includes(v), "Pick from the list").optional());
export const PhotoMeta = z.object({
  alt: z.string().trim().min(3, "Describe the photo for people using screen readers").max(200),
  caption: z.preprocess(blank, z.string().trim().max(200).optional()),
  area: tag(GALLERY_AREAS),
  season: tag(GALLERY_SEASONS),
});

export const uploadGallery = defineOp(EDIT, async ({ db, actor }, files: File[], raw: z.input<typeof PhotoMeta>, storage: Storage = defaultStorage()) => {
  const a = staff(actor);
  const meta = PhotoMeta.parse(raw);
  const real = files.filter((f) => f && f.size > 0);
  if (!real.length) throw new InvalidRequest("Choose at least one photo");
  if (real.length > 6) throw new InvalidRequest("Upload up to 6 photos at a time");
  const propertyId = await currentPropertyId(db);
  const ids: string[] = [];
  for (const f of real) ids.push(await storeImage(db, a, propertyId, f, { ...meta, showInGallery: true }, storage));
  await audit(db, actor, { action: "content.gallery.upload", entityType: "MediaAsset", entityId: ids[0], propertyId, after: { count: ids.length, ...meta } });
  return ids;
});

export const savePhoto = defineOp(EDIT, async ({ db, actor }, id: string, raw: z.input<typeof PhotoMeta>) => {
  const meta = PhotoMeta.parse(raw);
  const m = await db.mediaAsset.findUnique({ where: { id }, select: { propertyId: true, alt: true, caption: true, area: true, season: true } });
  if (!m) throw new NotFound("Photo not found");
  const data = { alt: meta.alt, caption: meta.caption ?? null, area: meta.area ?? null, season: meta.season ?? null };
  await db.mediaAsset.update({ where: { id }, data, select: { id: true } });
  await audit(db, actor, { action: "content.gallery.update", entityType: "MediaAsset", entityId: id, propertyId: m.propertyId, before: m, after: data });
});

export const movePhoto = defineOp(EDIT, async ({ db, actor }, id: string, dir: "up" | "down") => {
  const propertyId = await currentPropertyId(db);
  const rows = await db.mediaAsset.findMany({ where: { propertyId, showInGallery: true, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, sortOrder: true } });
  await move(rows, id, dir, (rid, sortOrder) => db.mediaAsset.update({ where: { id: rid }, data: { sortOrder }, select: { id: true } }));
  await audit(db, actor, { action: "content.gallery.move", entityType: "MediaAsset", entityId: id, propertyId, after: { dir } });
});

export const removePhoto = defineOp(EDIT, async ({ db, actor }, id: string, storage: Storage = defaultStorage()) => {
  const m = await db.mediaAsset.findUnique({ where: { id }, select: { propertyId: true, storageKey: true, showInGallery: true } });
  if (!m?.showInGallery) throw new NotFound("Photo not found");
  const propertyId = m.propertyId;
  await db.siteSettings.updateMany({ where: { propertyId, heroMediaId: id }, data: { heroMediaId: null } });
  await db.contentItem.updateMany({ where: { propertyId, mediaId: id }, data: { mediaId: null } });
  await db.mediaAsset.update({ where: { id }, data: { deletedAt: new Date(), showInGallery: false }, select: { id: true } });
  await storage.remove(m.storageKey);
  await audit(db, actor, { action: "content.gallery.remove", entityType: "MediaAsset", entityId: id, propertyId });
});

export const setHero = defineOp(EDIT, async ({ db, actor }, mediaId: string | null) => {
  const a = staff(actor);
  const propertyId = await currentPropertyId(db);
  if (mediaId && !(await db.mediaAsset.findFirst({ where: { id: mediaId, propertyId, deletedAt: null, isPrivate: false }, select: { id: true } }))) throw new NotFound("Photo not found");
  await db.siteSettings.upsert({ where: { propertyId }, create: { organizationId: a.organizationId, propertyId, heroMediaId: mediaId }, update: { heroMediaId: mediaId }, select: { id: true } });
  await audit(db, actor, { action: "content.hero", entityType: "SiteSettings", entityId: propertyId, propertyId, after: { heroMediaId: mediaId } });
});

// ── FAQs ───────────────────────────────────────────────────────────────

export const faqList = defineOp(EDIT, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  return db.faq.findMany({ where: { propertyId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
});

export const FaqInput = z.object({
  question: z.string().trim().min(5, "Write the question").max(200),
  answer: z.string().trim().min(5, "Write the answer").max(2000),
  category: z.string().trim().min(2).max(40).default("General"),
  isFeatured: z.boolean(),
  isPublished: z.boolean(),
});

export const saveFaq = defineOp(EDIT, async ({ db, actor }, id: string | null, raw: z.input<typeof FaqInput>) => {
  const a = staff(actor);
  const v = FaqInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  if (id) {
    const before = await db.faq.findFirst({ where: { id, propertyId } });
    if (!before) throw new NotFound("FAQ not found");
    await db.faq.update({ where: { id }, data: v, select: { id: true } });
    await audit(db, actor, { action: "content.faq.update", entityType: "Faq", entityId: id, propertyId, before, after: v });
  } else {
    const last = await db.faq.findFirst({ where: { propertyId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
    const row = await db.faq.create({ data: { organizationId: a.organizationId, propertyId, ...v, sortOrder: (last?.sortOrder ?? 0) + 10 }, select: { id: true } });
    await audit(db, actor, { action: "content.faq.create", entityType: "Faq", entityId: row.id, propertyId, after: v });
  }
});

export const moveFaq = defineOp(EDIT, async ({ db, actor }, id: string, dir: "up" | "down") => {
  const propertyId = await currentPropertyId(db);
  const rows = await db.faq.findMany({ where: { propertyId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, sortOrder: true } });
  await move(rows, id, dir, (rid, sortOrder) => db.faq.update({ where: { id: rid }, data: { sortOrder }, select: { id: true } }));
  await audit(db, actor, { action: "content.faq.move", entityType: "Faq", entityId: id, propertyId, after: { dir } });
});

export const deleteFaq = defineOp(EDIT, async ({ db, actor }, id: string) => {
  const f = await db.faq.findUnique({ where: { id } });
  if (!f) throw new NotFound("FAQ not found");
  await db.faq.delete({ where: { id } });
  await audit(db, actor, { action: "content.faq.delete", entityType: "Faq", entityId: id, propertyId: f.propertyId, before: f });
});

// ── site settings ──────────────────────────────────────────────────────

export const settingsForEdit = defineOp(EDIT, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  const promos = await db.coupon.findMany({ where: { propertyId, isActive: true }, select: { code: true }, orderBy: { code: "asc" } });
  return { settings: await db.siteSettings.findFirst({ where: { propertyId } }), promos: promos.map((p) => p.code) };
});

export const SettingsInput = z
  .object({
    tagline: z.preprocess(blank, z.string().trim().max(120).optional()),
    whatsapp: z.preprocess(blank, z.string().trim().max(30).optional()),
    whatsappMessage: z.string().trim().min(5, "Write the message guests start with").max(300),
    instagramHandle: z.preprocess((v) => (typeof v === "string" ? blank(v.trim().replace(/^@/, "")) : v), z.string().regex(/^[A-Za-z0-9._]{1,30}$/, "Just the handle, e.g. farmfete").optional()),
    ga4: z.preprocess(blank, z.string().trim().toUpperCase().regex(/^G-[A-Z0-9]{4,20}$/, "Looks like G-XXXXXXXXXX").optional()),
    pixel: z.preprocess(blank, z.string().trim().regex(/^\d{6,20}$/, "The Pixel ID is a number").optional()),
    heroVideoUrl: z.preprocess(blank, z.string().trim().max(500).regex(/^(https:\/\/|\/)/, "Use an https:// link to an MP4 file").optional()),
    nearestCity: z.preprocess(blank, z.string().trim().max(60).optional()),
    distanceKm: z.preprocess(blank, z.coerce.number().int().min(1).max(5000).optional()),
    driveTime: z.preprocess(blank, z.string().trim().max(40).optional()),
    exitOfferEnabled: z.boolean(),
    exitOfferTitle: z.preprocess(blank, z.string().trim().max(80).optional()),
    exitOfferBody: z.preprocess(blank, z.string().trim().max(300).optional()),
    exitOfferPromoCode: z.preprocess(blank, z.string().trim().toUpperCase().max(30).optional()),
  })
  .refine((v) => !v.exitOfferEnabled || v.exitOfferTitle, { path: ["exitOfferTitle"], message: "Give the offer a title, or switch it off" });

export const saveSettings = defineOp(EDIT, async ({ db, actor }, raw: z.input<typeof SettingsInput>) => {
  const a = staff(actor);
  const v = SettingsInput.parse(raw);
  const whatsappE164 = v.whatsapp ? toE164(v.whatsapp) : null;
  if (v.whatsapp && !whatsappE164) throw new InvalidRequest("That WhatsApp number doesn't look right");
  const propertyId = await currentPropertyId(db);
  if (v.exitOfferPromoCode && !(await db.coupon.findFirst({ where: { propertyId, code: v.exitOfferPromoCode, isActive: true }, select: { id: true } }))) {
    throw new InvalidRequest(`Promo code ${v.exitOfferPromoCode} doesn't exist or is switched off. Create it in Pricing > Promo codes first.`);
  }
  const data = {
    tagline: v.tagline ?? null, whatsappE164, whatsappMessage: v.whatsappMessage, instagramHandle: v.instagramHandle ?? null,
    ga4MeasurementId: v.ga4 ?? null, metaPixelId: v.pixel ?? null, heroVideoUrl: v.heroVideoUrl ?? null,
    nearestCity: v.nearestCity ?? null, distanceKm: v.distanceKm ?? null, driveTime: v.driveTime ?? null,
    exitOfferEnabled: v.exitOfferEnabled, exitOfferTitle: v.exitOfferTitle ?? null, exitOfferBody: v.exitOfferBody ?? null, exitOfferPromoCode: v.exitOfferPromoCode ?? null,
  };
  const before = await db.siteSettings.findFirst({ where: { propertyId } });
  await db.siteSettings.upsert({ where: { propertyId }, create: { organizationId: a.organizationId, propertyId, ...data }, update: data, select: { id: true } });
  await audit(db, actor, { action: "content.settings", entityType: "SiteSettings", entityId: propertyId, propertyId, before, after: data });
});
