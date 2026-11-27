"use server";

import { revalidatePath, updateTag } from "next/cache";
import { checked, fields, runForm, type FormState } from "@/lib/forms";
import { pageDef } from "@/lib/content/pages";
import {
  deleteFaq, deleteItem, moveFaq, moveItem, movePhoto, removeItemImage, removePhoto, saveFaq, saveItem, savePage, savePhoto, saveSettings,
  setHero, uploadGallery, type Collection,
} from "@/server/site/admin";

// Owner-only: every op is guarded by content.manage and audited. Each change refreshes the public site at once.
const done = () => {
  updateTag("site");
  revalidatePath("/admin/content", "layout");
};
const files = (f: FormData, name: string) => f.getAll(name).filter((v): v is File => v instanceof File && v.size > 0);
const ids = (f: FormData, name: string) => f.getAll(name).map(String).filter(Boolean);
const file = (f: FormData, name: string) => {
  const v = f.get(name);
  return v instanceof File && v.size > 0 ? v : null;
};

export async function pageAction(slug: string, _p: FormState, f: FormData): Promise<FormState> {
  const def = pageDef(slug);
  const v = fields(f, "seoTitle", "seoDesc", ...(def?.fields.map((x) => x.key) ?? []));
  return runForm(() => savePage.action(slug, v), "Saved and published.", done);
}
export async function itemAction(collection: Collection, id: string | null, _p: FormState, f: FormData): Promise<FormState> {
  const detail = collection === "EXPERIENCE" || collection === "EVENT_TYPE";
  const extra = detail ? { ...fields(f, "slug", "longBody"), galleryIds: f.has("galleryPicker") ? ids(f, "gallery") : undefined } : {};
  return runForm(() => saveItem.action(collection, id, { ...fields(f, "title", "body", "linkUrl", "addOnId"), ...extra, isPublished: checked(f, "isPublished") }, file(f, "image"), files(f, "galleryUpload")), id ? "Saved." : "Added.", done);
}
export async function moveItemAction(id: string, dir: "up" | "down", _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => moveItem.action(id, dir), "Moved.", done);
}
export async function deleteItemAction(id: string, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => deleteItem.action(id), "Deleted.", done);
}
export async function removeItemImageAction(id: string, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => removeItemImage.action(id), "Photo removed.", done);
}
export async function uploadGalleryAction(_p: FormState, f: FormData): Promise<FormState> {
  const files = f.getAll("photos").filter((x): x is File => x instanceof File);
  return runForm(() => uploadGallery.action(files, fields(f, "alt", "caption", "area", "season")), "Uploaded.", done);
}
export async function photoAction(id: string, _p: FormState, f: FormData): Promise<FormState> {
  return runForm(() => savePhoto.action(id, fields(f, "alt", "caption", "area", "season")), "Saved.", done);
}
export async function movePhotoAction(id: string, dir: "up" | "down", _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => movePhoto.action(id, dir), "Moved.", done);
}
export async function removePhotoAction(id: string, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => removePhoto.action(id), "Removed.", done);
}
export async function heroAction(id: string | null, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => setHero.action(id), id ? "Now the home page hero." : "Hero cleared.", done);
}
export async function faqAction(id: string | null, _p: FormState, f: FormData): Promise<FormState> {
  return runForm(() => saveFaq.action(id, { ...fields(f, "question", "answer", "category"), isFeatured: checked(f, "isFeatured"), isPublished: checked(f, "isPublished") }), id ? "Saved." : "Added.", done);
}
export async function moveFaqAction(id: string, dir: "up" | "down", _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => moveFaq.action(id, dir), "Moved.", done);
}
export async function deleteFaqAction(id: string, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => deleteFaq.action(id), "Deleted.", done);
}
export async function settingsAction(_p: FormState, f: FormData): Promise<FormState> {
  return runForm(
    () => saveSettings.action({
      ...fields(f, "tagline", "whatsapp", "whatsappMessage", "instagramHandle", "ga4", "pixel", "heroVideoUrl", "nearestCity", "distanceKm", "driveTime", "exitOfferTitle", "exitOfferBody", "exitOfferPromoCode"),
      exitOfferEnabled: checked(f, "exitOfferEnabled"),
    }),
    "Saved.",
    done,
  );
}
