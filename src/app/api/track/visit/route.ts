// access: public-system — a page view on the public site (visit counter); see src/server/site/visits.ts.
import { randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { recordVisit, visitLimited, type VisitIn } from "@/server/site/visits";

const VISITOR = "ff_vid";
const BOT = /bot|crawl|spider|slurp|preview|monitor|lighthouse|headless/i;

export async function POST(request: Request) {
  const h = await headers();
  if (BOT.test(h.get("user-agent") ?? "")) return new Response(null, { status: 204 });
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
  if (visitLimited(ip)) return new Response(null, { status: 204 });
  const jar = await cookies();
  let vid = jar.get(VISITOR)?.value;
  if (!vid || !/^[a-zA-Z0-9-]{8,64}$/.test(vid)) {
    vid = randomUUID();
    jar.set(VISITOR, vid, { path: "/", maxAge: 60 * 60 * 24 * 90, sameSite: "lax", httpOnly: true });
  }
  let body: VisitIn = {};
  try { body = (await request.json()) as VisitIn; } catch { /* empty beacon */ }
  await recordVisit(vid, { ...body, host: h.get("host") ?? undefined });
  return new Response(null, { status: 204 });
}
