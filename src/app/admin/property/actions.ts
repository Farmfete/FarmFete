"use server";

import { revalidatePath, updateTag } from "next/cache";
import { fields, runForm, type FormState } from "@/lib/forms";
import {
  approveCancellationPolicy, saveCancellationDraft, saveHouseRules, updateBank, updateGst, updateLocation, updatePropertyDetails, updateTimes, updatePaymentSettings,
} from "@/server/property/settings";

// All of these are Owner-only: each op is guarded by property.manage.
const done = () => {
  updateTag("site"); // the website shows name, address, map pin, times and policies
  revalidatePath("/admin/property");
};

export async function detailsAction(_p: FormState, f: FormData): Promise<FormState> {
  return runForm(() => updatePropertyDetails.action(fields(f, "name", "addressLine1", "addressLine2", "city", "state", "pincode", "phone", "email")), "Details saved.", done);
}
export async function locationAction(_p: FormState, f: FormData): Promise<FormState> {
  return runForm(() => updateLocation.action(fields(f, "pin")), "Map pin saved.", done);
}
export async function timesAction(_p: FormState, f: FormData): Promise<FormState> {
  return runForm(() => updateTimes.action(fields(f, "checkInTime", "checkOutTime", "turnoverBufferMinutes")), "Times saved. They apply to new holds and bookings.", done);
}
export async function paymentsAction(_p: FormState, f: FormData): Promise<FormState> {
  return runForm(() => updatePaymentSettings.action(fields(f, "advancePercent", "checkoutHoldMinutes", "balanceLinkDaysBefore", "balanceReminderDays", "preArrivalOpensDays")), "Saved. Applies to new bookings.", done);
}
export async function gstAction(_p: FormState, f: FormData): Promise<FormState> {
  const v = fields(f, "legalName", "gstStatus", "gstin", "stateCode", "address");
  return runForm(() => updateGst.action({ ...v, gstStatus: v.gstStatus as "registered" }), "GST details saved.", done);
}
export async function bankAction(_p: FormState, f: FormData): Promise<FormState> {
  const v = fields(f, "bankAccountName", "bankName", "bankAccountNumber", "bankIfsc", "upiId", "keepAccount");
  // The full account number is never sent back to the browser; blank + "keep" means unchanged.
  const { keepAccount, ...rest } = v;
  return runForm(() => updateBank.action({ ...rest, keepExistingAccount: !rest.bankAccountNumber && keepAccount === "1" }), "Bank and UPI details saved.", done);
}
export async function houseRulesAction(_p: FormState, f: FormData): Promise<FormState> {
  return runForm(() => saveHouseRules.action(fields(f, "body")), "House rules published.", done);
}
export async function cancellationAction(_p: FormState, f: FormData): Promise<FormState> {
  const days = f.getAll("daysBefore").map(String);
  const pct = f.getAll("refundPercent").map(String);
  const tiers = days.map((d, i) => ({ daysBefore: d, refundPercent: pct[i] ?? "" })).filter((t) => t.daysBefore !== "" || t.refundPercent !== "");
  const nr = String(f.get("nonRefundableDiscountPercent") ?? "");
  return runForm(
    () => saveCancellationDraft.action({ body: String(f.get("body") ?? ""), tiers, nonRefundableDiscountPercent: nr === "" ? undefined : nr }),
    "Draft saved. Guests see it only after you approve it.",
    done,
  );
}
export async function approveCancellationAction(policyId: string, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => approveCancellationPolicy.action(policyId), "Approved. New bookings get this policy.", done);
}
