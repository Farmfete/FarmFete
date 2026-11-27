"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fields, runForm, type FormState } from "@/lib/forms";
import { blockDates, manualHold, releaseHoldOp, unblockDates } from "@/server/availability/ops";

type Base = "/admin" | "/staff";
const safeBase = (b: string): Base => (b === "/staff" ? "/staff" : "/admin");

/** Manual hold (≤ 24h) from the calendar or the New booking page. Guarded by booking.manage. */
export async function holdAction(base: string, _prev: FormState, form: FormData): Promise<FormState> {
  let code: string | undefined;
  const state = await runForm(
    () => {
      const v = fields(form, "unitId", "checkIn", "checkOut", "adults", "childAges", "guestName", "guestPhone", "guestEmail", "holdHours", "reason", "channel", "mealPlan", "pets", "promoCode", "adjustment", "priceReason");
      return manualHold.action({ ...v, channel: (v.channel || "DIRECT") as "DIRECT" });
    },
    "Hold placed.",
    (r) => { code = r.code; },
  );
  if (code) {
    revalidatePath(`${safeBase(base)}/calendar`);
    redirect(`${safeBase(base)}/bookings/${code}`);
  }
  return state;
}

/** Maintenance / owner block with a reason. Guarded by inventory.manage. */
export async function blockAction(base: string, _prev: FormState, form: FormData): Promise<FormState> {
  const input = fields(form, "unitId", "checkIn", "checkOut", "kind", "reason") as { unitId: string; checkIn: string; checkOut: string; kind: "MAINTENANCE"; reason: string };
  let done = false;
  const state = await runForm(() => blockDates.action(input), "Dates blocked.", () => { done = true; });
  if (done) {
    revalidatePath(`${safeBase(base)}/calendar`);
    redirect(`${safeBase(base)}/calendar?date=${input.checkIn}`);
  }
  return state;
}

export async function releaseHoldAction(base: string, bookingId: string, code: string, _prev: FormState, _form: FormData): Promise<FormState> {
  return runForm(() => releaseHoldOp.action(bookingId, "Released by staff"), "Hold released; the dates are free again.", () => {
    revalidatePath(`${safeBase(base)}/bookings/${code}`);
    revalidatePath(`${safeBase(base)}/calendar`);
  });
}

export async function unblockAction(base: string, blockId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  let done = false;
  const state = await runForm(() => unblockDates.action(blockId), "Block removed.", () => { done = true; });
  if (done) {
    revalidatePath(`${safeBase(base)}/calendar`);
    redirect(`${safeBase(base)}/calendar`);
  }
  return state;
}
