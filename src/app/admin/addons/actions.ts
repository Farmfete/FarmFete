"use server";

import { revalidatePath, updateTag } from "next/cache";
import { checked, fields, runForm, type FormState } from "@/lib/forms";
import { saveAddOn } from "@/server/property/addons";

/** Owner-only (property.manage). `id` null creates a new add-on. */
export async function saveAddOnAction(id: string | null, _p: FormState, f: FormData): Promise<FormState> {
  const v = fields(f, "name", "description", "priceType", "price");
  return runForm(
    () => saveAddOn.action({
      ...v, id: id ?? undefined, priceType: v.priceType as "PER_BOOKING",
      needsKitchen: checked(f, "needsKitchen"), needsCaretaker: checked(f, "needsCaretaker"), mealType: (String(f.get("mealType") ?? "") || "") as "", isActive: checked(f, "isActive"), sellOnline: checked(f, "sellOnline"),
    }),
    id ? "Saved." : "Add-on created.",
    () => { updateTag("site"); revalidatePath("/admin/addons"); },
  );
}
