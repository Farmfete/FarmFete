"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { runApprovedImports } from "@/jobs/imports";
import { runForm, type FormState } from "@/lib/forms";
import { commitImport, discardImport, stageImport } from "@/server/imports/ops";
import type { Kind } from "@/server/imports/kinds";

export async function stageImportAction(_p: FormState, form: FormData): Promise<FormState> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the file", fieldErrors: { file: "Choose the file" } };
  let id = "";
  const r = await runForm(() => stageImport.action({ kind: String(form.get("kind")) as Kind, file, cutover: String(form.get("cutover") || "") || undefined }), "Checked.", (d) => { id = d.batchId; });
  if (id) redirect(`/admin/import/${id}`);
  return r;
}

export async function commitImportAction(id: string): Promise<FormState> {
  const r = await runForm(() => commitImport.action(id), "Importing… refresh in a moment to see the result.", () => {
    after(async () => { await runApprovedImports(); }); // after the response; the one-minute job retries if this is cut short
    revalidatePath(`/admin/import/${id}`);
  });
  return r;
}

export async function discardImportAction(id: string): Promise<FormState> {
  const r = await runForm(() => discardImport.action(id), "Discarded.");
  if (r?.ok) redirect("/admin/import");
  return r;
}
