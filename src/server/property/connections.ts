import "server-only";
import { defineOp } from "@/lib/access/op";
import { currentPropertyId } from "@/server/availability/ops";

/**
 * What's switched on: online payments (Razorpay), SMS codes (MSG91), email. Shows only whether
 * each key is set and which mode it is in, never a key itself. Owner only.
 */
type Status = "live" | "test" | "off";
export const connectionStatus = defineOp({ perm: "property.manage" }, async ({ db }) => {
  const e = process.env;
  const key = e.RAZORPAY_KEY_ID ?? "";
  const rzp: Status = !key || !e.RAZORPAY_KEY_SECRET ? "off" : key.startsWith("rzp_live_") ? "live" : "test";
  const propertyId = await currentPropertyId(db);
  const lastPaid = await db.paymentIntent.findFirst({ where: { propertyId, status: "SUCCEEDED" }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true, providerAccount: { select: { mode: true } } } });
  const sms: Status = e.MSG91_AUTH_KEY && e.MSG91_TEMPLATE_ID && e.SUPABASE_SMS_HOOK_SECRET ? "live" : e.AUTH_MODE === "local" ? "test" : "off";
  const email: Status = e.RESEND_API_KEY && e.EMAIL_FROM ? "live" : e.EMAIL_OUTBOX_DIR ? "test" : "off";
  return {
    payments: {
      status: rzp, webhookSecret: !!e.RAZORPAY_WEBHOOK_SECRET, lastPaidAt: lastPaid?.updatedAt ?? null, lastPaidMode: lastPaid?.providerAccount.mode ?? null,
      checklist: [
        { done: rzp !== "off", text: "Razorpay key id and secret are set (Vercel → Settings → Environment Variables)" },
        { done: rzp === "live", text: "Live keys (rzp_live_…) after Razorpay approves the account (PAN and bank verification)" },
        { done: !!e.RAZORPAY_WEBHOOK_SECRET, text: "Webhook added in Razorpay → Settings → Webhooks, pointing to /api/webhooks/razorpay, with its secret set" },
        { done: !!lastPaid, text: "A first real payment has come through" },
      ],
    },
    sms: {
      status: sms,
      checklist: [
        { done: !!e.MSG91_AUTH_KEY, text: "MSG91 auth key set" },
        { done: !!e.MSG91_TEMPLATE_ID, text: "DLT-approved OTP template id set (sender ID and template registered on DLT and linked in MSG91)" },
        { done: !!e.SUPABASE_SMS_HOOK_SECRET, text: "Supabase → Authentication → Hooks → Send SMS points to /api/webhooks/supabase-sms, and its secret is set" },
      ],
    },
    email: {
      status: email,
      checklist: [
        { done: !!e.RESEND_API_KEY, text: "Resend API key set, with your domain verified in Resend" },
        { done: !!e.EMAIL_FROM, text: "Sender address set (EMAIL_FROM)" },
        { done: false, text: "Supabase → Authentication → SMTP uses Resend, so sign-in codes by email come from your domain (check by hand)" },
      ],
    },
  };
});
