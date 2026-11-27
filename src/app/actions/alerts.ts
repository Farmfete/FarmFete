"use server";

import { revalidatePath } from "next/cache";
import { runForm, type FormState } from "@/lib/forms";
import { acknowledgeAlert } from "@/server/notify/staff-alerts";

/** Acknowledge one of my alerts (guarded: signed-in staff; only their own). */
export async function acknowledgeAction(base: string, id: string): Promise<FormState> {
  return runForm(() => acknowledgeAlert.action(id), "Acknowledged.", () => {
    revalidatePath(`${base === "/admin" || base === "/manager" ? base : "/staff"}/alerts`);
    revalidatePath(base === "/admin" || base === "/manager" ? base : "/staff", "layout");
  });
}
