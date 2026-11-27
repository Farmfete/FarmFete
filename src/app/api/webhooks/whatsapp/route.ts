// access: machine — Meta WhatsApp Cloud API webhooks: GET = subscription handshake (verify token),
// POST = delivery statuses and inbound STOP, authenticated by X-Hub-Signature-256 (app secret).
import { processWhatsAppWebhook, verifyWhatsAppSubscription } from "@/server/notify/webhooks";

export async function GET(request: Request) {
  const challenge = verifyWhatsAppSubscription(new URL(request.url).searchParams);
  return challenge ? new Response(challenge, { status: 200 }) : new Response("forbidden", { status: 403 });
}

export async function POST(request: Request) {
  const raw = await request.text();
  const r = await processWhatsAppWebhook(raw, request.headers.get("x-hub-signature-256"));
  return Response.json(r, { status: r.status });
}
