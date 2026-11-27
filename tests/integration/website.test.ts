/**
 * The public website against the real database: the anonymous role sees only published
 * content, enquiries land in the Query Directory with their campaign source, bookings keep
 * their attribution, live nights and prices come from the engines, and only the owner edits.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

// Outside Next.js there is no cache scope; make the cache helpers no-ops for these tests.
vi.mock("next/cache", () => ({ cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {}, revalidateTag: () => {}, revalidatePath: () => {} }));

import { addDays } from "@/lib/format/dates";
import { encodeTouch, readAttribution } from "@/lib/attribution";
import { siteData } from "@/server/site/content";
import { submitEnquiry, rateLimited } from "@/server/site/enquiry";
import { publicCheckoutHold, publicNights, publicQuote, publicSearch, propertyToday, publicFromPrices } from "@/server/availability/public";
import { saveFaq, savePage, saveSettings, uploadGallery, saveItem, moveItem, itemList, contentOverview } from "@/server/site/admin";
import { memoryStorage } from "@/server/storage";
import { db, seed, staffActor } from "../support/actors";

const attribution = readAttribution((n) => ({ ff_ft: encodeTouch({ referrer: "https://www.google.com/search", landing: "/" }), ff_lt: encodeTouch({ utm_source: "instagram", utm_medium: "social", utm_campaign: "monsoon", landing: "/stay" }) })[n]);
let n = 0;
const window2 = () => { const s = addDays("2031-03-03", n++ * 7); return { checkIn: s, checkOut: addDays(s, 2) }; };
const slug = async () => (await db().property.findUniqueOrThrow({ where: { id: seed().propertyId }, select: { slug: true } })).slug;

describe("public content (anonymous role)", () => {
  let data: Awaited<ReturnType<typeof siteData>>;
  beforeAll(async () => { data = await siteData(); });

  it("has every page's text, SEO and the seeded collections", () => {
    expect(data.pages.home.text.heroHeading).toMatch(/Three homes/);
    expect(data.pages.events.seoTitle.length).toBeGreaterThan(10);
    expect(data.highlights.length).toBeGreaterThan(0);
    expect(data.experiences.find((e) => e.title === "Bonfire evening")?.addOn?.pricePaise).toBeGreaterThan(0);
    expect(data.units.map((u) => u.name)).toEqual(expect.arrayContaining(["Entire Farm", "Papa's Villa", "The Vanity", "The Nest"]));
  });

  it("shows only reviews the owner published with consent", async () => {
    const published = await db().review.count({ where: { propertyId: seed().propertyId, publishState: "PUBLISHED" } });
    const all = await db().review.count({ where: { propertyId: seed().propertyId } });
    expect(all).toBeGreaterThan(published);
    expect(data.reviews).toHaveLength(published);
    expect(data.rating?.count).toBe(published);
  });

  it("hides unpublished FAQs and items, unapproved policies and inactive add-ons", async () => {
    const owner = await staffActor("owner");
    await saveFaq.as(owner, null, { question: "Secret draft question?", answer: "Not yet public.", category: "General", isFeatured: false, isPublished: false });
    const fresh = await siteData();
    expect(fresh.faqs.some((f) => f.question === "Secret draft question?")).toBe(false);
    expect(fresh.cancellation).toBeNull(); // seeded policy is PROPOSED, not APPROVED
    expect(fresh.houseRules?.body).toMatch(/Pets are welcome/);
    expect(fresh.experiences.every((e) => e.addOn === null || e.addOn.name !== "Pet stay")).toBe(true);
  });

  it("never exposes private photos", async () => {
    const s = seed();
    await db().mediaAsset.create({ data: { organizationId: s.organizationId, propertyId: s.propertyId, kind: "IMAGE", storageKey: `private/${Date.now()}.jpg`, isPrivate: true, mimeType: "image/jpeg", bytes: 1, sha256: "x", showInGallery: true } });
    const fresh = await siteData();
    expect(fresh.gallery.some((g) => g.url.includes("private/"))).toBe(false);
  });
});

describe("enquiries → Query Directory, with source tracking", () => {
  it("stores a website enquiry with first and last touch and the page", async () => {
    const w = window2();
    const r = await submitEnquiry({ consent: "on", kind: "stay", name: "Asha Rao", phone: "98201 23456", email: "asha@example.com", ...w, adults: "4", children: "2", interest: "The Vanity", page: "/stay/the-vanity" }, attribution);
    const e = await db().enquiry.findFirstOrThrow({ where: { phoneE164: "+919820123456" }, orderBy: { createdAt: "desc" } });
    expect(r.reference).toBe(e.id.slice(0, 8).toUpperCase());
    expect(e).toMatchObject({ channel: "WEBSITE", status: "NEW", name: "Asha Rao", adults: 4, productInterest: "The Vanity" });
    expect(e.checkIn?.toISOString().slice(0, 10)).toBe(w.checkIn);
    expect(e.utm).toMatchObject({ firstTouch: { referrer: "https://www.google.com/search" }, lastTouch: { utm_source: "instagram", utm_campaign: "monsoon" }, page: "/stay/the-vanity" });
  });

  it("event enquiries carry the event type", async () => {
    await submitEnquiry({ consent: "on", kind: "event", name: "Rohan Mehta", phone: "+919820099887", eventType: "Team offsites", adults: "25", message: "Two days in March" }, null);
    const e = await db().enquiry.findFirstOrThrow({ where: { phoneE164: "+919820099887" } });
    expect(e).toMatchObject({ eventType: "Team offsites", productInterest: "Entire Farm (event)" });
    expect(e.utm).toMatchObject({ firstTouch: null, lastTouch: null });
  });

  it("rejects bad input and bots", async () => {
    await expect(submitEnquiry({ name: "A", phone: "1" }, null)).rejects.toThrow();
    // DPDP: no notice accepted, no enquiry
    await expect(submitEnquiry({ kind: "stay", name: "No Consent", phone: "+919820000199" }, null)).rejects.toThrow(/privacy notice/);
    await expect(submitEnquiry({ name: "Bot", phone: "+919820000111", website: "http://spam" }, null)).rejects.toThrow();
    await expect(submitEnquiry({ consent: "on", name: "Dates", phone: "+919820000112", checkIn: "2031-05-05", checkOut: "2031-05-04" }, null)).rejects.toThrow(/after check-in/);
  });

  it("rate-limits repeated enquiries from one connection", () => {
    const ip = `test-${Date.now()}`;
    const results = Array.from({ length: 6 }, () => rateLimited(ip));
    expect(results).toEqual([false, false, false, false, false, true]);
  });
});

describe("bookings keep their attribution", () => {
  it("an online checkout hold stores where the guest came from", async () => {
    const units = await db().unit.findMany({ where: { propertyId: seed().propertyId }, select: { id: true, slug: true } });
    const nest = units.find((u) => u.slug === "the-nest")!;
    const r = await publicCheckoutHold({ property: await slug(), unitId: nest.id, ...window2(), adults: 2, name: "Web Guest", phone: "+919820011223" }, new Date(), attribution);
    const b = await db().booking.findUniqueOrThrow({ where: { id: r.bookingId }, select: { attribution: true, source: true } });
    expect(b.source).toBe("WEBSITE");
    expect(b.attribution).toMatchObject({ lastTouch: { utm_source: "instagram" } });
  });
});

describe("live nights and prices", () => {
  it("the night strip lists each night with free homes and a from-price", async () => {
    const today = await propertyToday();
    const nights = await publicNights(today, 30);
    expect(nights).toHaveLength(30);
    expect(nights[0].date).toBe(today);
    for (const night of nights) {
      expect(night.totalHomes).toBe(3);
      expect(night.freeHomes).toBeGreaterThanOrEqual(0);
      if (night.freeHomes > 0) expect(night.fromPaise).toBeGreaterThan(0);
    }
  });

  it("search returns the Direct price for each free home; checkout charges the same", async () => {
    const w = window2();
    const units = await publicSearch({ property: await slug(), ...w, guests: 2 });
    const vanity = units.find((u) => u.name === "The Vanity")!;
    expect(vanity.available).toBe(true);
    expect(vanity.totalPaise).toBeGreaterThan(vanity.subtotalPaise!);
    const q = await publicQuote({ property: await slug(), unitId: vanity.unitId, ...w, adults: 2 });
    expect(q.quote.totalPaise).toBe(vanity.totalPaise);
    const hold = await publicCheckoutHold({ property: await slug(), unitId: vanity.unitId, ...w, adults: 2, name: "Same Price", phone: "+919820044556" });
    expect(hold.price.totalPaise).toBe(vanity.totalPaise);
  });

  it("homes too small for the group are left out; bigger ones are still offered", async () => {
    const units = await publicSearch({ property: await slug(), ...window2(), guests: 8 });
    expect(units.find((u) => u.name === "The Nest")?.available ?? false).toBe(false);
    expect(units.find((u) => u.name === "Papa's Villa")?.available).toBe(true);
  });

  it("each sellable home has a from-price", async () => {
    const prices = await publicFromPrices(await propertyToday());
    const sellable = await db().unit.count({ where: { propertyId: seed().propertyId, isActive: true, sellOnline: true } });
    expect(Object.keys(prices)).toHaveLength(sellable);
  });
});

describe("Admin > Website Content", () => {
  it("page text and SEO are validated and go live", async () => {
    const owner = await staffActor("owner");
    await expect(savePage.as(owner, "home", { heroHeading: "", seoTitle: "x", seoDesc: "y" })).rejects.toThrow(/SEO title|hero headline/);
    const def = { heroHeading: "A farm for your people.", heroSub: "Three homes.", seoTitle: "FarmFete: a farm for your people", seoDesc: "Three homes on a quiet farm, or the entire farm for your group. Pets welcome." };
    await savePage.as(owner, "home", def);
    expect((await siteData()).pages.home.text.heroHeading).toBe("A farm for your people.");
  });

  it("settings validate WhatsApp, GA4, Pixel and the exit-offer promo", async () => {
    const owner = await staffActor("owner");
    const base = { whatsappMessage: "Hi FarmFete, I'd like to stay.", exitOfferEnabled: false };
    await expect(saveSettings.as(owner, { ...base, whatsapp: "12" })).rejects.toThrow(/WhatsApp/);
    await expect(saveSettings.as(owner, { ...base, ga4: "UA-123" })).rejects.toThrow();
    await expect(saveSettings.as(owner, { ...base, exitOfferEnabled: true, exitOfferTitle: "Wait!", exitOfferPromoCode: "NOPE" })).rejects.toThrow(/doesn't exist/);
    await saveSettings.as(owner, { ...base, whatsapp: "98200 11111", ga4: "g-abc1234", pixel: "123456789", instagramHandle: "@farmfete", exitOfferEnabled: true, exitOfferTitle: "Before you go", exitOfferPromoCode: "welcome10" });
    const s = (await siteData()).settings;
    expect(s).toMatchObject({ whatsappE164: "+919820011111", ga4: "G-ABC1234", pixel: "123456789", instagramHandle: "farmfete", exitOffer: { title: "Before you go", code: "WELCOME10" } });
  });

  it("gallery uploads record size and tags; items reorder", async () => {
    const owner = await staffActor("owner");
    const storage = memoryStorage();
    const png = new Uint8Array(64);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x04, 0, 0, 0, 0x03, 0]);
    const file = new File([png], "pool.png", { type: "image/png" });
    const [id] = await uploadGallery.as(owner, [file], { alt: "Pool at sunset", area: "Pool", season: "Summer" }, storage);
    expect(await db().mediaAsset.findUniqueOrThrow({ where: { id } })).toMatchObject({ width: 1024, height: 768, area: "Pool", season: "Summer", showInGallery: true });
    expect((await siteData()).gallery.some((g) => g.area === "Pool" && g.alt === "Pool at sunset")).toBe(true);
    await expect(uploadGallery.as(owner, [file], { alt: "x", area: "Mars" }, storage)).rejects.toThrow();

    const before = (await itemList.as(owner, "HIGHLIGHT")).items.map((i) => i.id);
    await moveItem.as(owner, before[1], "up");
    const after = (await itemList.as(owner, "HIGHLIGHT")).items.map((i) => i.id);
    expect(after.slice(0, 2)).toEqual([before[1], before[0]]);
    await expect(saveItem.as(owner, "EXPERIENCE", null, { title: "Bad link", linkUrl: "javascript:alert(1)", isPublished: true }, null)).rejects.toThrow(/Links start/);
  });

  it("the checklist flags what's missing before launch", async () => {
    const o = await contentOverview.as(await staffActor("owner"));
    expect(o.todo.map((t) => t.label).join(" | ")).toMatch(/hero photo|property address/);
  });

  it("only the owner edits website content", async () => {
    for (const role of ["manager", "caretaker", "kitchen"] as const) {
      const a = await staffActor(role);
      await expect(savePage.as(a, "home", { heroHeading: "Hacked", seoTitle: "Hacked title here", seoDesc: "Hacked description that is long enough to pass validation rules." })).rejects.toThrow(/access/i);
      await expect(contentOverview.as(a)).rejects.toThrow(/access/i);
    }
  });
});
