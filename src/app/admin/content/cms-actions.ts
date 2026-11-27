"use server";

import { revalidatePath, updateTag } from "next/cache";
import { fields, runForm, type FormState } from "@/lib/forms";
import { COLOUR_ROLES } from "@/lib/content/theme";
import { LABELS } from "@/lib/content/labels";
import {
  deleteSection, moveSection, saveHeroOverlay, saveLabels, saveSection, saveTheme, setBrandImage, uploadToLibrary, type BrandSlot,
} from "@/server/site/cms";

// Owner-only (content.manage): theme, brand images, button/menu text, page sections, photo library.
const done = () => {
  updateTag("site");
  revalidatePath("/admin/content", "layout");
};
const files = (f: FormData, name: string) => f.getAll(name).filter((v): v is File => v instanceof File && v.size > 0);

export async function themeAction(_p: FormState, f: FormData): Promise<FormState> {
  const theme = {
    name: String(f.get("name") ?? "Custom"),
    colours: Object.fromEntries(Object.keys(COLOUR_ROLES).map((k) => [k, String(f.get(`c_${k}`) ?? "")])),
    fonts: { heading: String(f.get("fontHeading")), subtext: String(f.get("fontSubtext")), body: String(f.get("fontBody")) },
    corners: String(f.get("corners") ?? "round"),
    headingCase: String(f.get("headingCase") ?? "as-written"),
  };
  return runForm(() => saveTheme.action(theme), "Theme saved. The website uses it now.", done);
}

export async function labelsAction(_p: FormState, f: FormData): Promise<FormState> {
  const raw = Object.fromEntries(LABELS.map((d) => [d.key, String(f.get(d.key) ?? "")]));
  return runForm(() => saveLabels.action(raw), "Saved. The website uses the new text now.", done);
}

export async function brandImageAction(slot: BrandSlot, _p: FormState, f: FormData): Promise<FormState> {
  const file = files(f, "file")[0] ?? null;
  const mediaId = f.getAll("pick").map(String).find(Boolean) ?? null;
  if (!file && !mediaId) return { error: "Upload a file or choose one from the library" };
  return runForm(() => setBrandImage.action(slot, { file, mediaId }), "Saved.", done);
}
export async function clearBrandImageAction(slot: BrandSlot, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => setBrandImage.action(slot, { mediaId: null }), "Removed.", done);
}
export async function heroOverlayAction(_p: FormState, f: FormData): Promise<FormState> {
  return runForm(() => saveHeroOverlay.action(Number(f.get("heroOverlay") ?? 35)), "Saved.", done);
}

export async function libraryUploadAction(_p: FormState, f: FormData): Promise<FormState> {
  return runForm(() => uploadToLibrary.action(files(f, "photos"), String(f.get("alt") ?? ""), f.get("inGallery") === "on"), "Uploaded.", done);
}

export async function sectionAction(pageSlug: string, id: string | null, _p: FormState, f: FormData): Promise<FormState> {
  const v = fields(f, "kind", "heading", "body", "ctaLabel", "ctaHref", "imageSide", "tone");
  const input = { ...v, kind: v.kind as "TEXT", imageSide: (v.imageSide || "left") as "left", tone: (v.tone || "light") as "light", mediaIds: f.getAll("media").map(String).filter(Boolean), isPublished: f.get("isPublished") === "on" };
  return runForm(() => saveSection.action(pageSlug, id, input, files(f, "mediaUpload")), id ? "Saved." : "Section added.", done);
}
export async function moveSectionAction(id: string, dir: "up" | "down", _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => moveSection.action(id, dir), "Moved.", done);
}
export async function deleteSectionAction(id: string, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => deleteSection.action(id), "Deleted.", done);
}
