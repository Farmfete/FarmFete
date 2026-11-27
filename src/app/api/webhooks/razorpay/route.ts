// access: machine — Razorpay webhooks. Authenticated by the X-Razorpay-Signature HMAC over the raw body;
// idempotent per x-razorpay-event-id. See src/server/payments/webhook.ts.
import { after } from "next/server";
import { flushNotifications } from "@/jobs/notifications";
import { processRazorpayWebhook } from "@/server/payments/webhook";

export async function POST(request: Request) {
  const raw = await request.text(); // raw body: the signature is over these exact bytes
  const out = await processRazorpayWebhook(raw, {
    signature: request.headers.get("x-razorpay-signature"),
    eventId: request.headers.get("x-razorpay-event-id"),
  });
  if (out.status === 200) after(() => flushNotifications().catch((e) => console.error("[notify] flush failed", e)));
  return Response.json(out.body, { status: out.status });
}
