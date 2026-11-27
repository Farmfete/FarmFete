import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import { audit } from "@/lib/audit";
import type { Db } from "@/lib/db/scoped";
import { imageSize } from "@/lib/format/image-size";
import { LABELS, LABEL_KEYS, labelsOf } from "@/lib/content/labels";
import { PRESETS, ThemeSchema, themeOf, contrast, CONTRAST_PAIRS, type Theme } from "@/lib/content/theme";
import { PAGES } from "@/lib/content/pages";
import { InvalidRequest } from "@/server/availability/engine";
import { currentPropertyId } from "@/server/availability/ops";
import { defaultStorage, IMAGE_TYPES, MAX_IMAGE_BYTES, type Storage } from "@/server/storage";
import { move, storeImage } from "./admin";

/**
 * Owner-controlled website: theme (colours, fonts), brand images (logo, symbol), button and
 * menu text, page sections with photos anywhere, and the photo library they pick from. All
 * content.manage (Owner), audit-logged; the public site refreshes on save (updateTag "site").
 */
const EDIT = { perm: "content.manage" as const };
const staff = (actor: { kind: string }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  return actor as { kind: "staff"; organizationId: string; membershipId: string };
};
async function settingsRow(db: Db, a: { organizationId: string }, propertyId: string) {
  return db.siteSettings.upsert({ where: { propertyId }, create: { organizationId: a.organizationId, propertyId }, update: {}, select: { id: true, theme: true, labels: true, logoMediaId: true, logoDarkMediaId: true, symbolMediaId: true, heroMediaId: true, heroOverlay: true } });
}

// ── photo library ────────────────────────────────────────────────────────

/** Every public photo of the property (gallery, homes, experiences, sections, brand), newest first. */
export const photoLibrary = defineOp(EDIT, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  const storage = defaultStorage();
  const rows = await db.mediaAsset.findMany({
    where: { propertyId, kind: "IMAGE", isPrivate: false, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 500,
    select: { id: true, storageKey: true, alt: true, width: true, height: true, showInGallery: true, unit: { select: { name: true } } },
  });
  return rows.map((r) => ({ id: r.id, url: storage.publicUrl(r.storageKey), alt: r.alt ?? "", width: r.width, height: r.height, inGallery: r.showInGallery, unit: r.unit?.name ?? null }));
});

/** SVG logos are allowed, but never one that could run code. */
function safeSvg(bytes: Uint8Array) {
  const text = new TextDecoder().decode(bytes);
  if (!/<svg[\s>]/i.test(text)) throw new InvalidRequest("That SVG file doesn't look like an image");
  if (/<script|<foreignObject|<iframe|<!ENTITY|javascript:|\son\w+\s*=|<use[^>]+href\s*=\s*["']https?:/i.test(text)) throw new InvalidRequest("That SVG contains scripts or links; export it again as plain SVG or PNG");
}

/** Uploads photos to the library (optionally into the public gallery too). Returns their ids. */
export async function addToLibrary(db: Db, a: { organizationId: string; membershipId: string }, propertyId: string, files: File[], opts: { alt: string; inGallery?: boolean; allowSvg?: boolean }, storage: Storage) {
  const ids: string[] = [];
  for (const f of files.filter((x) => x && x.size > 0)) {
    if (opts.allowSvg && f.type === "image/svg+xml") {
      if (f.size > 1024 * 1024) throw new InvalidRequest(`${f.name}: an SVG logo must be under 1 MB`);
      const bytes = new Uint8Array(await f.arrayBuffer());
      safeSvg(bytes);
      const key = `site/${randomUUID()}.svg`;
      await storage.put(key, bytes, f.type);
      const dims = new TextDecoder().decode(bytes).match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
      ids.push((await db.mediaAsset.create({
        data: {
          organizationId: a.organizationId, propertyId, kind: "IMAGE", storageKey: key, isPrivate: false, mimeType: f.type, bytes: f.size,
          sha256: createHash("sha256").update(bytes).digest("hex"), width: dims ? Math.round(Number(dims[1])) : null, height: dims ? Math.round(Number(dims[2])) : null,
          alt: opts.alt, uploadedByMembershipId: a.membershipId,
        },
        select: { id: true },
      })).id);
      continue;
    }
    ids.push(await storeImage(db, a, propertyId, f, { alt: opts.alt, showInGallery: opts.inGallery ?? false }, storage));
  }
  return ids;
}

export const uploadToLibrary = defineOp(EDIT, async ({ db, actor }, files: File[], alt: string, inGallery: boolean, storage: Storage = defaultStorage()) => {
  const a = staff(actor);
  if (alt.trim().length < 3) throw new InvalidRequest("Describe the photos in a few words (for people using screen readers and for Google)");
  const real = files.filter((f) => f && f.size > 0);
  if (!real.length) throw new InvalidRequest("Choose at least one photo");
  if (real.length > 12) throw new InvalidRequest("Upload up to 12 photos at a time");
  const propertyId = await currentPropertyId(db);
  const ids = await addToLibrary(db, a, propertyId, real, { alt: alt.trim(), inGallery }, storage);
  await audit(db, actor, { action: "content.library.upload", entityType: "MediaAsset", entityId: ids[0], propertyId, after: { count: ids.length, inGallery } });
  return ids;
});

async function ownPhotos(db: Db, propertyId: string, ids: string[]) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return [];
  const found = await db.mediaAsset.findMany({ where: { id: { in: unique }, propertyId, isPrivate: false, deletedAt: null }, select: { id: true } });
  if (found.length !== unique.length) throw new InvalidRequest("One of the chosen photos is no longer in the library");
  return unique;
}

// ── theme ────────────────────────────────────────────────────────────────

export const themeForEdit = defineOp(EDIT, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  const s = await db.siteSettings.findFirst({ where: { propertyId }, select: { theme: true } });
  return { theme: themeOf(s?.theme), saved: !!s?.theme, presets: PRESETS };
});

/** Warnings for colour pairs that would be hard to read (WCAG AA 4.5:1 for normal text). */
export function themeWarnings(t: Theme) {
  return CONTRAST_PAIRS.map(([fg, bg, what]) => ({ what, ratio: contrast(t.colours[fg], t.colours[bg]) })).filter((x) => x.ratio < 4.5);
}

export const saveTheme = defineOp(EDIT, async ({ db, actor }, raw: unknown) => {
  const a = staff(actor);
  const t = ThemeSchema.parse(raw);
  const propertyId = await currentPropertyId(db);
  const before = await settingsRow(db, a, propertyId);
  await db.siteSettings.update({ where: { propertyId }, data: { theme: t }, select: { id: true } });
  await audit(db, actor, { action: "content.theme", entityType: "SiteSettings", entityId: before.id, propertyId, before: { theme: before.theme }, after: { theme: t } });
  return { warnings: themeWarnings(t) };
});

// ── buttons, menu and short text ───────────────────────────────────────────

export const labelsForEdit = defineOp(EDIT, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  const s = await db.siteSettings.findFirst({ where: { propertyId }, select: { labels: true } });
  const saved = (s?.labels ?? {}) as Record<string, string>;
  return { defs: LABELS, values: labelsOf(saved), changed: Object.keys(saved).filter((k) => LABEL_KEYS.has(k)) };
});

export const saveLabels = defineOp(EDIT, async ({ db, actor }, raw: Record<string, string>) => {
  const a = staff(actor);
  const out: Record<string, string> = {};
  for (const d of LABELS) {
    const v = (raw[d.key] ?? "").trim();
    if (!v || v === d.default) continue; // only changes are stored
    if (v.length > 120) throw new InvalidRequest(`"${d.label}" is too long (120 characters at most)`);
    for (const ph of v.match(/\{(\w+)\}/g) ?? []) if (!(d.vars ?? []).includes(ph.slice(1, -1))) throw new InvalidRequest(`"${d.label}": ${ph} isn't available here${d.vars?.length ? ` (use ${d.vars.map((x) => `{${x}}`).join(", ")})` : ""}`);
    out[d.key] = v;
  }
  const propertyId = await currentPropertyId(db);
  const before = await settingsRow(db, a, propertyId);
  await db.siteSettings.update({ where: { propertyId }, data: { labels: out }, select: { id: true } });
  await audit(db, actor, { action: "content.labels", entityType: "SiteSettings", entityId: before.id, propertyId, before: { labels: before.labels }, after: { labels: out } });
  return { changed: Object.keys(out).length };
});

// ── brand: logo, logo for dark backgrounds, symbol; hero darkening ────────────

const BRAND_SLOTS = { logo: "logoMediaId", logoDark: "logoDarkMediaId", symbol: "symbolMediaId", hero: "heroMediaId" } as const;
export type BrandSlot = keyof typeof BRAND_SLOTS;

export const brandForEdit = defineOp(EDIT, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  const storage = defaultStorage();
  const s = await db.siteSettings.findFirst({ where: { propertyId }, select: { heroOverlay: true, heroMedia: { select: { id: true, storageKey: true } }, logoMedia: { select: { id: true, storageKey: true } }, logoDarkMedia: { select: { id: true, storageKey: true } }, symbolMedia: { select: { id: true, storageKey: true } } } });
  const u = (m: { id: string; storageKey: string } | null | undefined) => (m ? { id: m.id, url: storage.publicUrl(m.storageKey) } : null);
  return { heroOverlay: s?.heroOverlay ?? 35, hero: u(s?.heroMedia), logo: u(s?.logoMedia), logoDark: u(s?.logoDarkMedia), symbol: u(s?.symbolMedia) };
});

/** Sets a brand image from an upload or from the library; null clears it. */
export const setBrandImage = defineOp(EDIT, async ({ db, actor }, slot: BrandSlot, input: { file?: File | null; mediaId?: string | null }, storage: Storage = defaultStorage()) => {
  const a = staff(actor);
  if (!(slot in BRAND_SLOTS)) throw new InvalidRequest("Unknown image");
  const propertyId = await currentPropertyId(db);
  let id: string | null = null;
  if (input.file && input.file.size > 0) {
    const okTypes = slot === "hero" ? Object.keys(IMAGE_TYPES) : [...Object.keys(IMAGE_TYPES), "image/svg+xml"];
    if (!okTypes.includes(input.file.type)) throw new InvalidRequest(slot === "hero" ? "Use a JPG, PNG or WebP photo" : "Use an SVG, PNG or WebP file");
    if (input.file.size > MAX_IMAGE_BYTES) throw new InvalidRequest("The file must be under 8 MB");
    if (slot === "symbol" && input.file.type !== "image/svg+xml") {
      const dims = imageSize(new Uint8Array(await input.file.slice(0, 64 * 1024).arrayBuffer()));
      if (dims && (dims.width < 256 || Math.abs(dims.width - dims.height) > dims.width * 0.05)) throw new InvalidRequest("The symbol should be square and at least 256 × 256 pixels (it becomes the browser and phone icon)");
    }
    const propName = (await db.property.findUniqueOrThrow({ where: { id: propertyId }, select: { name: true } })).name;
    [id] = await addToLibrary(db, a, propertyId, [input.file], { alt: slot === "hero" ? `${propName}` : `${propName} logo`, allowSvg: slot !== "hero" }, storage);
  } else if (input.mediaId) {
    [id] = await ownPhotos(db, propertyId, [input.mediaId]);
  }
  const before = await settingsRow(db, a, propertyId);
  await db.siteSettings.update({ where: { propertyId }, data: { [BRAND_SLOTS[slot]]: id }, select: { id: true } });
  await audit(db, actor, { action: `content.brand.${slot}`, entityType: "SiteSettings", entityId: before.id, propertyId, before: { [slot]: before[BRAND_SLOTS[slot]] }, after: { [slot]: id } });
  return { id };
});

export const saveHeroOverlay = defineOp(EDIT, async ({ db, actor }, overlay: number) => {
  const a = staff(actor);
  const v = z.coerce.number().int().min(0).max(80).parse(overlay);
  const propertyId = await currentPropertyId(db);
  const before = await settingsRow(db, a, propertyId);
  await db.siteSettings.update({ where: { propertyId }, data: { heroOverlay: v }, select: { id: true } });
  await audit(db, actor, { action: "content.hero_overlay", entityType: "SiteSettings", entityId: before.id, propertyId, before: { heroOverlay: before.heroOverlay }, after: { heroOverlay: v } });
});

// ── page sections ────────────────────────────────────────────────────────

/** Pages a section can go on: the site's pages, each home, each experience and event with its own page. */
export const sectionPages = defineOp(EDIT, async ({ db }) => {
  const propertyId = await currentPropertyId(db);
  const units = await db.unit.findMany({ where: { propertyId, isActive: true }, orderBy: { sortOrder: "asc" }, select: { slug: true, name: true } });
  const items = await db.contentItem.findMany({ where: { propertyId, slug: { not: null }, collection: { in: ["EXPERIENCE", "EVENT_TYPE"] } }, orderBy: { sortOrder: "asc" }, select: { slug: true, title: true, collection: true } });
  const counts = await db.pageSection.groupBy({ by: ["pageSlug"], where: { propertyId }, _count: { _all: true } });
  const n = new Map(counts.map((c) => [c.pageSlug, c._count._all]));
  const pages = [
    ...PAGES.filter((p) => !["book"].includes(p.slug)).map((p) => ({ key: p.slug, name: p.name, path: p.path })),
    ...units.map((u) => ({ key: `unit:${u.slug}`, name: `Home: ${u.name}`, path: `/stay/${u.slug}` })),
    ...items.map((i) => i.collection === "EXPERIENCE" ? { key: `experience:${i.slug}`, name: `Experience: ${i.title}`, path: `/experiences/${i.slug}` } : { key: `event:${i.slug}`, name: `Event: ${i.title}`, path: `/events/${i.slug}` }),
  ];
  return pages.map((p) => ({ ...p, sections: n.get(p.key) ?? 0 }));
});

export const sectionList = defineOp(EDIT, async ({ db }, pageSlug: string) => {
  const propertyId = await currentPropertyId(db);
  const storage = defaultStorage();
  const rows = await db.pageSection.findMany({ where: { propertyId, pageSlug }, orderBy: { sortOrder: "asc" } });
  const ids = [...new Set(rows.flatMap((r) => r.mediaIds))];
  const media = ids.length ? await db.mediaAsset.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, storageKey: true, alt: true } }) : [];
  const m = new Map(media.map((x) => [x.id, { id: x.id, url: storage.publicUrl(x.storageKey), alt: x.alt ?? "" }]));
  return rows.map((r) => ({ ...r, images: r.mediaIds.map((id) => m.get(id)).filter((x): x is NonNullable<typeof x> => !!x) }));
});

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
export const SectionInput = z.object({
  kind: z.enum(["TEXT", "IMAGE", "GALLERY", "IMAGE_TEXT", "CTA"]),
  heading: z.preprocess(blank, z.string().trim().max(120).optional()),
  body: z.preprocess(blank, z.string().trim().max(4000).optional()),
  mediaIds: z.array(z.string().uuid()).max(24).default([]),
  ctaLabel: z.preprocess(blank, z.string().trim().max(40).optional()),
  ctaHref: z.preprocess(blank, z.string().trim().max(300).refine((v) => v.startsWith("/") || /^https:\/\//.test(v) || /^(tel|mailto):/.test(v), "Start the link with / (a page on this site) or https://").optional()),
  imageSide: z.enum(["left", "right"]).default("left"),
  tone: z.enum(["light", "dark", "brand"]).default("light"),
  isPublished: z.coerce.boolean().default(true),
}).superRefine((v, ctx) => {
  if ((v.kind === "IMAGE" || v.kind === "IMAGE_TEXT") && v.mediaIds.length < 1) ctx.addIssue({ code: "custom", path: ["mediaIds"], message: "Choose a photo" });
  if (v.kind === "GALLERY" && v.mediaIds.length < 2) ctx.addIssue({ code: "custom", path: ["mediaIds"], message: "Choose at least two photos" });
  if ((v.kind === "TEXT" || v.kind === "CTA") && !v.heading && !v.body) ctx.addIssue({ code: "custom", path: ["heading"], message: "Add a heading or some text" });
  if (v.kind === "CTA" && (!v.ctaLabel || !v.ctaHref)) ctx.addIssue({ code: "custom", path: ["ctaLabel"], message: "A call to action needs button text and a link" });
  if (!!v.ctaLabel !== !!v.ctaHref) ctx.addIssue({ code: "custom", path: ["ctaHref"], message: "Give both the button text and its link, or neither" });
});

export const saveSection = defineOp(EDIT, async ({ db, actor }, pageSlug: string, id: string | null, raw: z.input<typeof SectionInput>, uploads: File[] = [], storage: Storage = defaultStorage()) => {
  const a = staff(actor);
  if (!/^[a-z0-9-]+(:[a-z0-9-]+)?$/.test(pageSlug)) throw new InvalidRequest("Unknown page");
  const propertyId = await currentPropertyId(db);
  const v0 = { ...raw, mediaIds: raw.mediaIds ?? [] };
  // new photos uploaded with the section join the library and the section
  const uploaded = uploads.some((f) => f && f.size > 0) ? await addToLibrary(db, a, propertyId, uploads, { alt: (raw.heading as string | undefined)?.trim() || "Photo" }, storage) : [];
  const v = SectionInput.parse({ ...v0, mediaIds: [...v0.mediaIds, ...uploaded] });
  const mediaIds = await ownPhotos(db, propertyId, v.mediaIds);
  const data = { kind: v.kind, heading: v.heading ?? null, body: v.body ?? null, mediaIds, ctaLabel: v.ctaLabel ?? null, ctaHref: v.ctaHref ?? null, imageSide: v.imageSide, tone: v.tone, isPublished: v.isPublished };
  if (id) {
    const before = await db.pageSection.findFirst({ where: { id, propertyId } });
    if (!before) throw new NotFound("Section not found");
    await db.pageSection.update({ where: { id }, data, select: { id: true } });
    await audit(db, actor, { action: "content.section.update", entityType: "PageSection", entityId: id, propertyId, before, after: data });
    return { id };
  }
  const last = await db.pageSection.aggregate({ where: { propertyId, pageSlug }, _max: { sortOrder: true } });
  const r = await db.pageSection.create({ data: { organizationId: a.organizationId, propertyId, pageSlug, sortOrder: (last._max.sortOrder ?? 0) + 10, ...data }, select: { id: true } });
  await audit(db, actor, { action: "content.section.add", entityType: "PageSection", entityId: r.id, propertyId, after: { pageSlug, ...data } });
  return { id: r.id };
});

export const moveSection = defineOp(EDIT, async ({ db, actor }, id: string, dir: "up" | "down") => {
  const propertyId = await currentPropertyId(db);
  const s = await db.pageSection.findFirst({ where: { id, propertyId }, select: { pageSlug: true } });
  if (!s) throw new NotFound("Section not found");
  const rows = await db.pageSection.findMany({ where: { propertyId, pageSlug: s.pageSlug }, orderBy: { sortOrder: "asc" }, select: { id: true, sortOrder: true } });
  await move(rows, id, dir, (rid, sortOrder) => db.pageSection.update({ where: { id: rid }, data: { sortOrder }, select: { id: true } }));
  await audit(db, actor, { action: "content.section.move", entityType: "PageSection", entityId: id, propertyId, after: { dir } });
});

export const deleteSection = defineOp(EDIT, async ({ db, actor }, id: string) => {
  const propertyId = await currentPropertyId(db);
  const before = await db.pageSection.findFirst({ where: { id, propertyId } });
  if (!before) throw new NotFound("Section not found");
  await db.pageSection.delete({ where: { id } });
  await audit(db, actor, { action: "content.section.delete", entityType: "PageSection", entityId: id, propertyId, before });
});
