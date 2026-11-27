// access: public-anon — the public website's content. Runs as the anonymous database role
// (publicData), so it can only ever see what RLS publishes: published pages, FAQs, content items
// and reviews, approved policies, active units and non-private photos.
import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { labelsOf } from "@/lib/content/labels";
import { themeOf } from "@/lib/content/theme";
import { roomsOf } from "@/lib/content/units";
import { publicData } from "@/lib/access/guard";
import { pageText, PAGES } from "@/lib/content/pages";
import { defaultStorage } from "@/server/storage";

export const SITE_TAG = "site";

export type Img = { url: string; alt: string; width: number | null; height: number | null; caption?: string | null; area?: string | null; season?: string | null };

/** Everything the public pages read, cached until Admin > Website Content changes something. */
export async function siteData() {
  "use cache";
  cacheTag(SITE_TAG);
  cacheLife("hours");
  const storage = defaultStorage();
  const img = (m: { storageKey: string; alt: string | null; width: number | null; height: number | null; caption?: string | null; area?: string | null; season?: string | null }, fallbackAlt: string): Img => ({
    url: storage.publicUrl(m.storageKey), alt: m.alt || fallbackAlt, width: m.width, height: m.height, caption: m.caption ?? null, area: m.area ?? null, season: m.season ?? null,
  });
  return publicData(async (db) => {
    const property = await db.property.findFirstOrThrow({
      where: { isActive: true }, orderBy: { createdAt: "asc" },
      select: {
        id: true, slug: true, name: true, addressLine1: true, addressLine2: true, city: true, state: true, pincode: true, phone: true, email: true,
        latitude: true, longitude: true, mapUrl: true, checkInTime: true, checkOutTime: true,
      },
    });
    const mediaSel = { select: { storageKey: true, alt: true, width: true, height: true } } as const;
    const settings = await db.siteSettings.findFirst({ where: { propertyId: property.id }, include: { heroMedia: mediaSel, logoMedia: mediaSel, logoDarkMedia: mediaSel, symbolMedia: mediaSel } });
    const pageRows = await db.page.findMany({ where: { propertyId: property.id }, select: { slug: true, blocks: true, seoTitle: true, seoDesc: true } });
    const pages = Object.fromEntries(
      PAGES.map((def) => {
        const row = pageRows.find((r) => r.slug === def.slug);
        return [def.slug, { text: pageText(def.slug, row?.blocks), seoTitle: row?.seoTitle || def.seoTitle, seoDesc: row?.seoDesc || def.seoDesc, published: !!row }];
      }),
    );
    const unitRows = await db.unit.findMany({
      where: { propertyId: property.id, isActive: true }, orderBy: [{ sortOrder: "asc" }],
      select: {
        id: true, slug: true, name: true, kind: true, parentUnitId: true, shortDesc: true, description: true, bedrooms: true, bedCount: true, bedConfig: true,
        baseOccupancy: true, maxOccupancy: true, petsAllowed: true, sellOnline: true, instantBook: true, bhkLabel: true, headline: true, rooms: true, priceLabel: true,
        unitAmenities: { select: { amenity: { select: { name: true, category: true } } } },
        mediaAssets: { where: { deletedAt: null, isPrivate: false }, select: { storageKey: true, alt: true, width: true, height: true, caption: true }, orderBy: { sortOrder: "asc" } },
      },
    });
    const units = unitRows.map((u) => ({
      ...u, rooms: roomsOf(u.rooms), amenities: u.unitAmenities.map((a) => a.amenity), photos: u.mediaAssets.map((m) => img(m, u.name)),
      children: unitRows.filter((c) => c.parentUnitId === u.id).map((c) => c.name),
    }));
    const itemRows = await db.contentItem.findMany({
      where: { propertyId: property.id }, orderBy: [{ collection: "asc" }, { sortOrder: "asc" }],
      select: {
        id: true, collection: true, title: true, body: true, linkUrl: true, slug: true, longBody: true, galleryIds: true,
        media: { select: { storageKey: true, alt: true, width: true, height: true } },
        addOn: { select: { pricePaise: true, priceType: true, name: true } },
      },
    });
    // every photo the site shows by id (item galleries, page sections), in one query
    const sectionRows = await db.pageSection.findMany({ where: { propertyId: property.id }, orderBy: [{ pageSlug: "asc" }, { sortOrder: "asc" }], select: { id: true, pageSlug: true, kind: true, heading: true, body: true, mediaIds: true, ctaLabel: true, ctaHref: true, imageSide: true, tone: true } });
    const wanted = [...new Set([...itemRows.flatMap((i) => i.galleryIds), ...sectionRows.flatMap((x) => x.mediaIds)])];
    const pool = wanted.length ? await db.mediaAsset.findMany({ where: { id: { in: wanted }, deletedAt: null, isPrivate: false }, select: { id: true, storageKey: true, alt: true, width: true, height: true, caption: true } }) : [];
    const byId = new Map(pool.map((m) => [m.id, m]));
    const imgs = (ids: string[], alt: string) => ids.map((id) => byId.get(id)).filter((m): m is NonNullable<typeof m> => !!m).map((m) => img(m, alt));
    const items = itemRows.map(({ galleryIds, ...i }) => ({ ...i, image: i.media ? img(i.media, i.title) : null, gallery: imgs(galleryIds, i.title) }));
    const sections = sectionRows.map(({ mediaIds, ...x }) => ({ ...x, images: imgs(mediaIds, x.heading ?? property.name) }));
    const byCollection = (c: string) => items.filter((i) => i.collection === c);
    const faqs = await db.faq.findMany({ where: { propertyId: property.id }, orderBy: { sortOrder: "asc" }, select: { id: true, question: true, answer: true, category: true, isFeatured: true } });
    const gallery = await db.mediaAsset.findMany({
      where: { propertyId: property.id, kind: "IMAGE", deletedAt: null, isPrivate: false, OR: [{ showInGallery: true }, { unitId: { not: null } }] },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { storageKey: true, alt: true, width: true, height: true, caption: true, area: true, season: true, unit: { select: { name: true } } },
    });
    const reviewRows = await db.review.findMany({
      where: { propertyId: property.id, publishState: "PUBLISHED", source: "DIRECT" }, orderBy: { publishedAt: "desc" },
      select: { id: true, rating: true, body: true, redactedBody: true, authorDisplayName: true, publishedAt: true, responseBody: true },
    });
    const reviews = reviewRows.map((r) => ({ id: r.id, rating: r.rating, text: r.redactedBody ?? r.body ?? "", author: r.authorDisplayName, publishedAt: r.publishedAt, response: r.responseBody }));
    const policies = await db.policy.findMany({
      where: { propertyId: property.id, kind: { in: ["HOUSE_RULES", "CANCELLATION"] }, effectiveTo: null }, orderBy: { version: "desc" },
      select: { kind: true, body: true, rules: true, version: true, effectiveFrom: true },
    });
    const amenityNames = [...new Set(units.flatMap((u) => u.amenities.map((a) => a.name)))];
    return {
      property: { ...property, latitude: property.latitude ? Number(property.latitude) : null, longitude: property.longitude ? Number(property.longitude) : null },
      settings: {
        tagline: settings?.tagline ?? null, whatsappE164: settings?.whatsappE164 ?? null, whatsappMessage: settings?.whatsappMessage ?? "",
        instagramHandle: settings?.instagramHandle ?? null, ga4: settings?.ga4MeasurementId ?? null, pixel: settings?.metaPixelId ?? null,
        hero: settings?.heroMedia ? img(settings.heroMedia, property.name) : null, heroVideoUrl: settings?.heroVideoUrl ?? null, heroOverlay: settings?.heroOverlay ?? 35,
        logo: settings?.logoMedia ? img(settings.logoMedia, property.name) : null,
        logoDark: settings?.logoDarkMedia ? img(settings.logoDarkMedia, property.name) : null,
        symbol: settings?.symbolMedia ? img(settings.symbolMedia, property.name) : null,
        nearestCity: settings?.nearestCity ?? null, distanceKm: settings?.distanceKm ?? null, driveTime: settings?.driveTime ?? null,
        exitOffer: settings?.exitOfferEnabled && settings.exitOfferTitle ? { title: settings.exitOfferTitle, body: settings.exitOfferBody ?? "", code: settings.exitOfferPromoCode ?? null } : null,
      },
      theme: themeOf(settings?.theme), labels: labelsOf(settings?.labels), sections,
      pages, units,
      highlights: byCollection("HIGHLIGHT"), experiences: byCollection("EXPERIENCE"), eventTypes: byCollection("EVENT_TYPE"), instagram: byCollection("INSTAGRAM"),
      faqs,
      gallery: gallery.map((g) => img({ ...g, area: g.area ?? g.unit?.name ?? null }, g.caption ?? g.unit?.name ?? property.name)),
      reviews,
      rating: reviews.length ? { average: Math.round((reviews.reduce((a, r) => a + r.rating, 0) / reviews.length) * 10) / 10, count: reviews.length } : null,
      houseRules: policies.find((p) => p.kind === "HOUSE_RULES") ?? null,
      cancellation: policies.find((p) => p.kind === "CANCELLATION") ?? null,
      amenityNames,
    };
  });
}
export type SiteData = Awaited<ReturnType<typeof siteData>>;
export type SiteSection = SiteData["sections"][number];
export type SiteItem = SiteData["experiences"][number];
export type SiteUnit = SiteData["units"][number];
