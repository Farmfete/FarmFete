// Razorpay calls this for every payment, even if the guest closes the page. Set it up as a webhook for "payment.captured".
import { recordOnlinePayment } from "@/lib/bookings"; import { notify } from "@/lib/notify"; import { validSignature } from "@/lib/razorpay";
export async function POST(req: Request) {
  const raw = await req.text();
  if (!validSignature(raw, req.headers.get("x-razorpay-signature"), process.env.RAZORPAY_WEBHOOK_SECRET)) return new Response("bad signature", { status: 400 });
  const e = JSON.parse(raw), p = e.payload?.payment?.entity;
  if (e.event === "payment.captured" && p?.order_id) { const r = await recordOnlinePayment(p); if (r?.isNew) await notify(r); }
  return new Response("ok");
}
