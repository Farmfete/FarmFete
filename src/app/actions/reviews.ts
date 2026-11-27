"use server";

import { revalidatePath, updateTag } from "next/cache";
import { fields, runForm, type FormState } from "@/lib/forms";
import {
  addExternalReview, addReviewNote, importReviewsCsv, replyToReview, resolveReview, saveReviewSettings, setReviewPublished, setReviewTags, type Source,
} from "@/server/reviews/admin";
import { CATEGORIES } from "@/server/reviews/core";

const refresh = (id?: string) => () => {
  revalidatePath("/manager/reviews");
  if (id) revalidatePath(`/manager/reviews/${id}`);
};

export async function reviewNoteAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  return runForm(() => addReviewNote.action(id, String(form.get("body") ?? "")), "Note added.", refresh(id));
}

export async function reviewReplyAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  const body = String(form.get("body") ?? "");
  return runForm(() => replyToReview.action(id, body), body.trim() ? "Reply saved." : "Reply removed.", () => { refresh(id)(); updateTag("site"); });
}

export async function publishAction(id: string, publish: boolean): Promise<FormState> {
  return runForm(() => setReviewPublished.action(id, publish), publish ? "Shown on the website." : "Taken off the website.", () => {
    refresh(id)();
    updateTag("site"); // the website's reviews section
  });
}

export async function reviewTagsAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  const tags = [...form.getAll("tag").map(String), ...String(form.get("extra") ?? "").split(",")];
  return runForm(() => setReviewTags.action(id, tags), "Tags saved.", refresh(id));
}

export async function resolveReviewAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  return runForm(() => resolveReview.action(id, String(form.get("note") ?? "")), "Marked handled.", refresh(id));
}

export async function externalReviewAction(_p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "source", "rating", "author", "reviewedOn", "body", "url", "externalId", "bookingCode", "unitId", "reply");
  const categories = Object.fromEntries(CATEGORIES.map((k) => [k, String(form.get(`cat-${k}`) ?? "")]).filter(([, x]) => x));
  return runForm(() => addExternalReview.action({ ...v, source: v.source as "GOOGLE", rating: Number(v.rating), categories }), "Review added.", refresh());
}

export async function importReviewsAction(_p: FormState, form: FormData): Promise<FormState> {
  const file = form.get("file");
  const source = String(form.get("source") ?? "") as Exclude<Source, "DIRECT">;
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the CSV file" };
  let summary = "";
  const r = await runForm(async () => importReviewsCsv.action(source, await file.text()), "Imported.", (d) => {
    summary = `Imported ${d.added}; ${d.duplicates} already here.${d.errors.length ? ` Couldn't read ${d.errors.length} row${d.errors.length === 1 ? "" : "s"}: ${d.errors.slice(0, 5).map((e) => `line ${e.line} (${e.error})`).join(", ")}.` : ""}`;
    refresh()();
  });
  return r?.ok ? { ok: true, message: summary } : r;
}

export async function reviewSettingsAction(_p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "reviewRequestDelayDays", "reviewLowScore", "reviewHighScore", "reviewExternalPrompt", "googleReviewUrl", "airbnbReviewUrl", "bookingComReviewUrl");
  return runForm(() => saveReviewSettings.action({ ...v, reviewExternalPrompt: v.reviewExternalPrompt as "everyone" }), "Saved.", () => revalidatePath("/manager/reviews/settings"));
}
