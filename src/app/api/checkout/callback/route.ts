// access: public-system — Razorpay Checkout's success handler. The signature is checked, then the
// server asks Razorpay itself what was paid; the browser's word alone never confirms a booking.
import { checkoutCallback } from "@/server/payments/checkout";
import { respond } from "../_respond";

export async function POST(request: Request) {
  return respond(async () => checkoutCallback(await request.json()));
}
