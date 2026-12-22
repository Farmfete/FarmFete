// The browser returns here after paying. The signature is checked and the amount is read from Razorpay, never from the browser.
import { recordOnlinePayment } from "@/lib/bookings"; import { notify } from "@/lib/notify"; import { capturedPayment, validSignature } from "@/lib/razorpay";
export async function POST(req: Request) {
  try {
    const j = await req.json(), oid = String(j.razorpay_order_id ?? ""), pid = String(j.razorpay_payment_id ?? "");
    if (!validSignature(`${oid}|${pid}`, String(j.razorpay_signature ?? ""), process.env.RAZORPAY_KEY_SECRET)) return Response.json({ error: "Payment could not be verified." }, { status: 400 });
    const p = await capturedPayment(pid); if (p.status !== "captured" || p.order_id !== oid) return Response.json({ pending: true });
    const r = await recordOnlinePayment(p); if (r?.isNew) await notify(r);
    return Response.json({ ok: true });
  } catch (e) { console.error("payment check failed", e); return Response.json({ pending: true }); } // Razorpay's own message to us still confirms it
}
