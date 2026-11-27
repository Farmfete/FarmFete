// access: machine — Resend delivery events (delivered, opened, bounced), authenticated by the Svix signature.
import { processResendWebhook } from "@/server/notify/webhooks";

export async function POST(request: Request) {
  const raw = await request.text();
  const r = await processResendWebhook(raw, { id: request.headers.get("svix-id"), timestamp: request.headers.get("svix-timestamp"), signature: request.headers.get("svix-signature") });
  return Response.json(r, { status: r.status });
}
