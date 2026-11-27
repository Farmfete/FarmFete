// access: public-system — a WhatsApp button tap on the public site; see src/server/crm/capture.ts.
import { randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { readAttribution } from "@/lib/attribution";
import { recordWhatsAppClick } from "@/server/crm/capture";
import { clientIp, hit, LIMITS } from "@/server/security/rate-limit";

const VISITOR = "ff_vid";

export async function POST(request: Request) {
  const h = await headers();
  const ip = clientIp(h);
  if (!(await hit(`wa:${ip}`, LIMITS.reviewPerIp)).ok) return new Response(null, { status: 204 });
  const jar = await cookies();
  let vid = jar.get(VISITOR)?.value;
  if (!vid || !/^[a-zA-Z0-9-]{8,64}$/.test(vid)) {
    vid = randomUUID();
    jar.set(VISITOR, vid, { path: "/", maxAge: 60 * 60 * 24 * 90, sameSite: "lax", httpOnly: true });
  }
  let page: string | null = null;
  try { page = String(((await request.json()) as { page?: unknown }).page ?? "").slice(0, 200) || null; } catch { /* beacon without body */ }
  await recordWhatsAppClick({ visitorId: vid, page, attribution: readAttribution((n) => jar.get(n)?.value) });
  return new Response(null, { status: 204 });
}
