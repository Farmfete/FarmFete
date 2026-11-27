"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fields, runForm, type FormState } from "@/lib/forms";
import { rupeesToPaise } from "@/lib/format/money";
import { GatewayError, PaymentsNotConfigured } from "@/server/payments/gateway";
import {
  addCharge, addNote, checkIn, checkOut, closeBooking, confirmBooking, createOfflineBooking, markNoShow, modifyBooking, OfflineBookingInput,
  previewModify, quoteOffline, setSecurityDeposit, setTaskState, voidCharge, ModifyInput,
} from "@/server/bookings/backoffice";
import { applyDeposit, createOfflineWithPayment, recordPayment, refund, rejectReceipt, verifyReceipt } from "@/server/bookings/backoffice-money";

const paise = (s: string) => (s.trim() ? rupeesToPaise(s) : 0);
const detail = (code: string) => `/manager/bookings/${code}`;
const refresh = (code?: string) => () => {
  if (code) revalidatePath(detail(code));
  revalidatePath("/manager/bookings");
};

async function guarded(fn: () => Promise<FormState>): Promise<FormState> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof PaymentsNotConfigured) return { error: err.message };
    if (err instanceof GatewayError) return { error: `Razorpay said: ${err.message.replace(/^Razorpay [A-Z]+ \S+: /, "")}` };
    throw err;
  }
}

// ── new booking (structured input from the client form) ─────────────────────

export type OfflineQuoteResult = { ok: true; quote: Awaited<ReturnType<typeof quoteOffline.as>>["quote"]; advancePaise: number; advancePercent: number } | { ok: false; error: string };

export async function quoteOfflineAction(input: z.input<typeof OfflineBookingInput>["stay"]): Promise<OfflineQuoteResult> {
  try {
    const r = await quoteOffline.action(input);
    return r.ok ? { ok: true, ...r.data } : { ok: false, error: r.error };
  } catch (err) {
    if (err instanceof z.ZodError) return { ok: false, error: err.issues[0]?.message ?? "Check the details" };
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't price that stay" };
  }
}

export type CreateResult = { ok: true; code: string; paymentLink: string | null; message: string } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function createOfflineAction(input: z.input<typeof OfflineBookingInput>): Promise<CreateResult> {
  let out: CreateResult = { ok: false, error: "Something went wrong" };
  const state = await guarded(() => runForm(
    async () => {
      if (input.payment.mode === "record") {
        const r = await createOfflineWithPayment.action(input);
        return r.ok ? { ok: true as const, data: { code: r.data.code, paymentLink: null, note: "Booking held. The payment counts once someone else verifies it (Payments to verify)." } } : r;
      }
      const r = await createOfflineBooking.action(input);
      if (!r.ok) return r;
      const note = input.payment.mode === "on_account" ? "Booking confirmed on account." : input.payment.mode === "link" ? "Booking held. Send the guest the payment link; it confirms when they pay." : "Dates held.";
      return { ok: true as const, data: { code: r.data.code, paymentLink: r.data.paymentLink, note } };
    },
    "Saved.",
    (d) => { out = { ok: true, code: d.code, paymentLink: d.paymentLink, message: d.note }; refresh(d.code)(); },
  ));
  if (state?.ok) return out;
  return { ok: false, error: state?.error ?? "Something went wrong", fieldErrors: state?.fieldErrors };
}

// ── status ──────────────────────────────────────────────────────────────────

const STATUS = { confirm: confirmBooking, checkin: checkIn, checkout: checkOut, close: closeBooking } as const;
const STATUS_MSG = { confirm: "Booking confirmed.", checkin: "Checked in.", checkout: "Checked out.", close: "Booking closed." } as const;

export async function statusAction(code: string, op: keyof typeof STATUS): Promise<FormState> {
  return runForm(() => STATUS[op].action(code), STATUS_MSG[op], refresh(code));
}

export async function noShowAction(code: string, _prev: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "reason");
  return runForm(() => markNoShow.action(code, v.reason), "Marked as no-show. The dates are free again.", refresh(code));
}

// ── modify ──────────────────────────────────────────────────────────────────

export type ModifyPreview = { ok: true; beforePaise: number; afterPaise: number; differencePaise: number; paidPaise: number } | { ok: false; error: string };

export async function previewModifyAction(code: string, input: z.input<typeof ModifyInput>): Promise<ModifyPreview> {
  try {
    const r = await previewModify.action(code, input);
    if (!r.ok) return r;
    return { ok: true, beforePaise: r.data.beforePaise, afterPaise: r.data.afterPaise, differencePaise: r.data.differencePaise, paidPaise: r.data.paidPaise };
  } catch (err) {
    if (err instanceof z.ZodError) return { ok: false, error: err.issues[0]?.message ?? "Check the details" };
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't price that change" };
  }
}

export async function modifyAction(code: string, input: z.input<typeof ModifyInput>): Promise<FormState> {
  return guarded(() => runForm(() => modifyBooking.action(code, input), "Booking changed. Staff have been alerted to what changed.", refresh(code)));
}

// ── charges, deposit, notes ─────────────────────────────────────────────────

export async function addChargeAction(code: string, _prev: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "kind", "description", "amount", "gst", "date");
  return runForm(
    () => addCharge.action(code, { kind: v.kind as never, description: v.description, amountPaise: paise(v.amount), taxRateBp: Number(v.gst || 0), serviceDate: v.date || undefined }),
    "Charge added.", refresh(code),
  );
}

export async function voidChargeAction(code: string, lineId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "reason");
  return runForm(() => voidCharge.action(lineId, v.reason), "Charge voided.", refresh(code));
}

export async function setDepositAction(code: string, _prev: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "amount");
  return runForm(() => setSecurityDeposit.action(code, paise(v.amount)), "Security deposit updated.", refresh(code));
}

export async function addNoteAction(code: string, _prev: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "body");
  return runForm(() => addNote.action(code, v.body, form.get("pinned") === "on"), "Note added.", refresh(code));
}

// ── money ───────────────────────────────────────────────────────────────────

export async function recordPaymentAction(code: string, _prev: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "purpose", "amount", "method", "account", "reference", "date");
  return runForm(
    () => recordPayment.action(code, { purpose: v.purpose as never, amountPaise: paise(v.amount), method: v.method as never, accountId: v.account, reference: v.reference || undefined, receivedOn: v.date || undefined }),
    "Payment recorded. It counts once someone else verifies it.", () => { refresh(code)(); revalidatePath("/manager/payments"); },
  );
}

export async function verifyReceiptAction(code: string | null, receiptId: string): Promise<FormState> {
  return runForm(() => verifyReceipt.action(receiptId), "Verified and posted to the books.", () => { if (code) refresh(code)(); revalidatePath("/manager/payments"); });
}

export async function rejectReceiptAction(code: string | null, receiptId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "reason");
  return runForm(() => rejectReceipt.action(receiptId, v.reason), "Payment rejected.", () => { if (code) refresh(code)(); revalidatePath("/manager/payments"); });
}

export async function refundAction(code: string, _prev: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "from", "amount", "method", "account", "reason", "reference");
  return guarded(() => runForm(
    () => refund.action(code, { from: v.from as never, amountPaise: paise(v.amount), method: v.method as never, accountId: v.account || undefined, reason: v.reason, reference: v.reference || undefined }),
    v.method === "RAZORPAY" ? "Refund sent to Razorpay. It shows as done when Razorpay confirms." : "Refund recorded.", refresh(code),
  ));
}

export async function applyDepositAction(code: string, _prev: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "amount");
  return runForm(() => applyDeposit.action(code, paise(v.amount)), "Deposit applied to the charges.", refresh(code));
}

// ── tasks ───────────────────────────────────────────────────────────────────

export async function taskStateAction(taskId: string, state: "IN_PROGRESS" | "SUBMITTED" | "APPROVED" | "CANCELLED"): Promise<FormState> {
  return runForm(() => setTaskState.action(taskId, state), state === "APPROVED" ? "Approved." : state === "SUBMITTED" ? "Marked done." : "Updated.", () => revalidatePath("/manager/tasks"));
}
