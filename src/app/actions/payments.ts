"use server";

import { revalidatePath } from "next/cache";
import { fields, runForm, type FormState } from "@/lib/forms";
import { GatewayError, PaymentsNotConfigured } from "@/server/payments/gateway";
import { cancelBookingStaff, refundBooking, sendBalanceLink, sendQueuedRefund } from "@/server/payments/admin";
import { decideChange } from "@/server/bookings/changes";

const rupeesToPaise = (s: string) => Math.round(Number(String(s).replace(/[,₹\s]/g, "")) * 100);
const base = (b: string) => (b === "/staff" || b === "/manager" ? b : "/admin");

/** Gateway trouble is something the user can retry, not a crash. */
async function guarded(fn: () => Promise<FormState>): Promise<FormState> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof PaymentsNotConfigured) return { error: err.message };
    if (err instanceof GatewayError) return { error: `Razorpay said: ${err.message.replace(/^Razorpay [A-Z]+ \S+: /, "")}` };
    throw err;
  }
}

export async function refundAction(b: string, code: string, _prev: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "amount", "reason");
  return guarded(() => runForm(() => refundBooking.action(code, { amountPaise: rupeesToPaise(v.amount), reason: v.reason }), "Refund sent to Razorpay. It shows as done when Razorpay confirms.", () => revalidatePath(`${base(b)}/bookings/${code}`)));
}

export async function sendLinkAction(b: string, code: string): Promise<FormState> {
  return guarded(() => runForm(() => sendBalanceLink.action(code), "Payment link sent to the guest.", () => revalidatePath(`${base(b)}/bookings/${code}`)));
}

export async function sendQueuedRefundAction(b: string, code: string, refundId: string): Promise<FormState> {
  return guarded(() => runForm(() => sendQueuedRefund.action(refundId), "Refund sent to Razorpay.", () => revalidatePath(`${base(b)}/bookings/${code}`)));
}

export async function staffCancelAction(b: string, code: string, _prev: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "refund", "reason");
  return guarded(() => runForm(() => cancelBookingStaff.action(code, { refundPaise: rupeesToPaise(v.refund || "0"), reason: v.reason }), "Booking cancelled.", () => revalidatePath(`${base(b)}/bookings/${code}`)));
}

export async function decideChangeAction(id: string, approve: boolean, _prev: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "note", "refund");
  return guarded(() => runForm(
    () => decideChange.action(id, { approve, note: v.note || undefined, refundPaise: v.refund ? rupeesToPaise(v.refund) : undefined }),
    approve ? "Approved. The guest has been told." : "Declined. The guest has been told.",
    () => { revalidatePath("/admin/requests"); revalidatePath("/manager/requests"); },
  ));
}
