import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Razorpay signatures. Two different checks for two different moments:
 * - webhooks: HMAC-SHA256 of the RAW request body, keyed with the webhook secret
 *   (X-Razorpay-Signature). Never parse the body before checking it.
 * - checkout callback: HMAC-SHA256 of "order_id|payment_id", keyed with the API key secret.
 *   The browser callback only tells us to look; the webhook is what confirms a booking.
 */
export function hmacHex(secret: string, message: string | Buffer): string {
  return createHmac("sha256", secret).update(message).digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  if (!/^[0-9a-f]+$/i.test(a) || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

export function verifyWebhookSignature(rawBody: string | Buffer, signature: string | null | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  return safeEqualHex(signature.trim(), hmacHex(secret, rawBody));
}

export function verifyCheckoutSignature(
  p: { orderId: string; paymentId: string; signature: string },
  keySecret: string,
): boolean {
  if (!p.signature || !keySecret) return false;
  return safeEqualHex(p.signature.trim(), hmacHex(keySecret, `${p.orderId}|${p.paymentId}`));
}
