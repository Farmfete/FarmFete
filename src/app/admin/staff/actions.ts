"use server";

import { revalidatePath } from "next/cache";
import { inviteStaff } from "@/server/staff/invite";

export type InviteState = { ok?: boolean; error?: string } | undefined;

/** Owner-only: guarded by inviteStaff's `staff.invite` permission. */
export async function inviteStaffAction(_prev: InviteState, form: FormData): Promise<InviteState> {
  try {
    const res = await inviteStaff.action({
      email: String(form.get("email") ?? ""),
      name: String(form.get("name") ?? ""),
      roleKey: String(form.get("roleKey") ?? "") as "manager",
      propertyIds: form.getAll("propertyIds").map(String),
    });
    if (!res.ok) return { error: res.error };
    revalidatePath("/admin/staff");
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Invite failed" };
  }
}
