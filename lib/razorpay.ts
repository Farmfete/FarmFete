import { createHmac, timingSafeEqual } from "node:crypto";
const base = () => process.env.RAZORPAY_API_BASE ?? "https://api.razorpay.com/v1";
export const paymentsOn = () => !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
export const testMode = () => !!process.env.RAZORPAY_KEY_ID?.startsWith("rzp_test_");
async function call(path: string, body?: unknown) {
  const r = await fetch(base() + path, { method: body ? "POST" : "GET", signal: AbortSignal.timeout(15000), cache: "no-store",
    headers: { "content-type": "application/json", authorization: "Basic " + Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64") }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`Razorpay ${path.split("/")[1]}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
export type RzpPayment = { id: string; order_id: string; amount: number; currency: string; status: string; fee?: number | null };
export const createOrder = (amount: number, receipt: string): Promise<{ id: string }> => call("/orders", { amount, currency: "INR", receipt, payment_capture: 1 });
export async function capturedPayment(id: string): Promise<RzpPayment> {
  let p: RzpPayment = await call(`/payments/${encodeURIComponent(id)}`);
  if (p.status === "authorized") p = await call(`/payments/${encodeURIComponent(id)}/capture`, { amount: p.amount, currency: p.currency });
  return p;
}
export const orderPayments = async (orderId: string): Promise<RzpPayment[]> => (await call(`/orders/${encodeURIComponent(orderId)}/payments`)).items ?? [];
export function validSignature(body: string, signature: string | null, secret: string | undefined) {
  if (!signature || !secret) return false;
  const a = Buffer.from(createHmac("sha256", secret).update(body).digest("hex")), b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
