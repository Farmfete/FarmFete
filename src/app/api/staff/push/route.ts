import { savePushSubscription } from "@/server/notify/staff-alerts";

/** Staff PWA: register this device for alert pushes (guarded: signed-in staff, own membership). */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const r = await savePushSubscription.action(body, request.headers.get("user-agent") ?? undefined).catch((e: Error) => ({ ok: false as const, error: e.message }));
  return Response.json(r, { status: r.ok ? 200 : 400 });
}
