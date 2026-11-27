/**
 * Owner-controlled website (ADR-0014): theme, button and menu text, logo, page sections with
 * photos, and the homes' website fields reach the public site (anonymous role) without code;
 * only the owner can change them, and hidden sections stay hidden.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {}, revalidateTag: () => {}, revalidatePath: () => {} }));

import { siteData } from "@/server/site/content";
import { deleteSection, labelsForEdit, moveSection, photoLibrary, saveLabels, saveSection, saveTheme, sectionList, sectionPages, setBrandImage, themeForEdit, uploadToLibrary } from "@/server/site/cms";
import { saveItem, itemList } from "@/server/site/admin";
import { saveUnit } from "@/server/property/units";
import { PRESETS } from "@/lib/content/theme";
import { memoryStorage } from "@/server/storage";
import { db, seed, staffActor } from "../support/actors";

const storage = memoryStorage();
const jpg = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, Math.floor(Math.random() * 255)])], "p.jpg", { type: "image/jpeg" });
const svg = (body = "<rect width='10' height='10'/>") => new File([`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 40'>${body}</svg>`], "logo.svg", { type: "image/svg+xml" });

describe("theme and text", () => {
  it("the owner's theme and labels reach the public site; contrast problems are reported", async () => {
    const owner = await staffActor("owner");
    const green = { ...PRESETS["farmfete-green"], name: "Test green" };
    expect((await saveTheme.as(owner, green)).warnings).toEqual([]);
    expect((await themeForEdit.as(owner)).theme.name).toBe("Test green");
    const bad = await saveTheme.as(owner, { ...green, colours: { ...green.colours, buttonText: "#2a5a33" } });
    expect(bad.warnings.map((w) => w.what)).toContain("Main button text");
    await saveTheme.as(owner, green);
    await expect(saveTheme.as(owner, { ...green, colours: { ...green.colours, brand: "green" } })).rejects.toThrow();

    await saveLabels.as(owner, { "nav.stay": "Stay", "cta.header": "Book your stay", "cta.bookHome": "Reserve {name}", "nights.available": "{count} {options} available for your group." });
    await expect(saveLabels.as(owner, { "cta.bookHome": "Reserve {house}" })).rejects.toThrow(/isn't available here/);
    const l = await labelsForEdit.as(owner);
    expect(l.changed).toEqual(expect.arrayContaining(["cta.header", "cta.bookHome"]));
    expect(l.changed).not.toContain("nav.stay"); // same as the default: not stored

    const site = await siteData();
    expect(site.theme.name).toBe("Test green");
    expect(site.labels["cta.header"]).toBe("Book your stay");
    expect(site.labels["nav.stay"]).toBe("Stay");
  });

  it("staff other than the owner can't change the website", async () => {
    const mgr = await staffActor("manager");
    await expect(saveTheme.as(mgr, PRESETS["black-white"])).rejects.toThrow();
    await expect(saveLabels.as(mgr, {})).rejects.toThrow();
  });
});

describe("logo, photos and sections", () => {
  it("an SVG logo is accepted, a scripted SVG is refused", async () => {
    const owner = await staffActor("owner");
    await setBrandImage.as(owner, "logoDark", { file: svg() }, storage);
    await expect(setBrandImage.as(owner, "logo", { file: svg("<script>alert(1)</script>") }, storage)).rejects.toThrow(/scripts/);
    expect((await siteData()).settings.logoDark?.url).toMatch(/\.svg$/);
  });

  it("sections with photos show on their page in order; hidden ones don't", async () => {
    const owner = await staffActor("owner");
    const ids = await uploadToLibrary.as(owner, [jpg(), jpg()], "Lawn at sunset", false, storage);
    expect((await photoLibrary.as(owner)).slice(0, 2).map((p) => p.id).sort()).toEqual([...ids].sort());
    const pages = await sectionPages.as(owner);
    expect(pages.map((p) => p.key)).toEqual(expect.arrayContaining(["home", "stay", "unit:papas-villa"]));

    const a = await saveSection.as(owner, "home", null, { kind: "IMAGE_TEXT", heading: "Evenings on the lawn", body: "Bonfire and stars.", mediaIds: [ids[0]], imageSide: "right", tone: "light", isPublished: true });
    const b = await saveSection.as(owner, "home", null, { kind: "GALLERY", heading: "The lawn", mediaIds: ids, tone: "dark", isPublished: true });
    const hidden = await saveSection.as(owner, "home", null, { kind: "TEXT", heading: "Draft", body: "Not yet", tone: "light", isPublished: false });
    await expect(saveSection.as(owner, "home", null, { kind: "GALLERY", mediaIds: [ids[0]], tone: "light", isPublished: true })).rejects.toThrow(/at least two/);
    await expect(saveSection.as(owner, "home", null, { kind: "CTA", heading: "Go", ctaLabel: "Book", ctaHref: "javascript:alert(1)", tone: "light", isPublished: true })).rejects.toThrow(/Start the link/);
    await moveSection.as(owner, b.id, "up");
    expect((await sectionList.as(owner, "home")).map((s) => s.id).slice(-3)).toEqual([b.id, a.id, hidden.id]);

    const site = await siteData();
    const home = site.sections.filter((s) => s.pageSlug === "home");
    expect(home.map((s) => s.heading)).toEqual(expect.arrayContaining(["Evenings on the lawn", "The lawn"]));
    expect(home.map((s) => s.heading)).not.toContain("Draft");
    expect(home.find((s) => s.heading === "The lawn")?.images).toHaveLength(2);
    for (const s of [a, b, hidden]) await deleteSection.as(owner, s.id);
  });
});

describe("homes and experiences", () => {
  it("BHK label, headline, price line and rooms show on the site", async () => {
    const owner = await staffActor("owner");
    const u = await db().unit.findFirstOrThrow({ where: { propertyId: seed().propertyId, slug: "papas-villa" }, include: { unitAmenities: true } });
    await saveUnit.as(owner, {
      id: u.id, name: u.name, kind: u.kind as "COTTAGE", parentUnitId: u.parentUnitId, maxOccupancy: u.maxOccupancy, baseOccupancy: u.baseOccupancy, bedrooms: u.bedrooms, bedCount: u.bedCount,
      bedConfig: u.bedConfig ?? "", amenityIds: u.unitAmenities.map((a) => a.amenityId), isActive: true, sellOnline: true, instantBook: true,
      bhkLabel: "3BHK villa", headline: "Three bedrooms around a courtyard", priceLabel: "From ₹12,000 a night",
      rooms: [{ name: "Master bedroom", beds: "1 king", bathroom: "Attached", description: "Opens onto the lawn" }, { name: "Loft", beds: "2 singles", bathroom: "", description: "" }],
    });
    const s = (await siteData()).units.find((x) => x.id === u.id)!;
    expect(s).toMatchObject({ bhkLabel: "3BHK villa", headline: "Three bedrooms around a courtyard", priceLabel: "From ₹12,000 a night" });
    expect(s.rooms.map((r) => r.name)).toEqual(["Master bedroom", "Loft"]);
    expect(u.maxOccupancy).toBe(12); // guest pricing: 3BHK up to 12
  });

  it("experiences get their own page with a long description and photos", async () => {
    const owner = await staffActor("owner");
    const { items } = await itemList.as(owner, "EXPERIENCE");
    const it0 = items[0];
    const lib = await uploadToLibrary.as(owner, [jpg(), jpg()], "Bonfire", false, storage);
    await saveItem.as(owner, "EXPERIENCE", it0.id, { title: it0.title, body: it0.body ?? "", isPublished: true, longBody: "We light it at dusk.\n\nMarshmallows included.", galleryIds: lib }, null, [], storage);
    const site = await siteData();
    const e = site.experiences.find((x) => x.id === it0.id)!;
    expect(e.slug).toMatch(/^[a-z0-9-]+$/);
    expect(e.longBody).toContain("Marshmallows");
    expect(e.gallery).toHaveLength(2);
  });
});
