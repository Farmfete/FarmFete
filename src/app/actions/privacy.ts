"use server";

import { revalidatePath } from "next/cache";
import { runForm, type FormState } from "@/lib/forms";
import { carryOutErasure, rejectDataRequest, requestErasure } from "@/server/privacy/requests";

export async function erasureAction(): Promise<FormState> {
  return runForm(() => requestErasure.action(), "Asked. The owner will reply within 30 days.");
}

export async function carryOutAction(id: string): Promise<FormState> {
  return runForm(() => carryOutErasure.action(id), "Erased. Financial records are kept without contact details.", () => revalidatePath("/admin/privacy"));
}

export async function rejectRequestAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  return runForm(() => rejectDataRequest.action(id, String(form.get("reason") ?? "")), "Rejected.", () => revalidatePath("/admin/privacy"));
}
