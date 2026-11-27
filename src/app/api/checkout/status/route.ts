// access: public-system — the thank-you page polls this; the Razorpay order id is the capability. Minimal answer.
import { checkoutStatus } from "@/server/payments/checkout";
import { respond } from "../_respond";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  return respond(() => checkoutStatus({ code: q.get("code"), orderId: q.get("orderId") }));
}
