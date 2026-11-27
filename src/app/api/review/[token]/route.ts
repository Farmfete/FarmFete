// access: public-system — the guest's one-tap review link (signed token); see src/server/reviews/public.ts.
import { headers } from "next/headers";
import { after } from "next/server";
import { ZodError } from "zod";
import { flushNotifications } from "@/jobs/notifications";
import { InvalidRequest } from "@/server/availability/engine";
import { clientIp, hit, LIMITS } from "@/server/security/rate-limit";
import { submitReviewByLink } from "@/server/reviews/public";

export async function POST(request: Request, ctx: RouteContext<"/api/review/[token]">) {
  const { token } = await ctx.params;
  const h = await headers();
  const ip = clientIp(h);
  if (!(await hit(`review:${ip}`, LIMITS.reviewPerIp)).ok) return Response.json({ error: "Too many tries from this connection. Please wait a few minutes." }, { status: 429 });
  try {
    const form = await request.formData();
    const data = JSON.parse(String(form.get("data") ?? "{}"));
    const photos = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0).slice(0, 6);
    const r = await submitReviewByLink(decodeURIComponent(token), data, photos);
    after(() => flushNotifications().catch((e) => console.error("[notify] flush failed", e))); // low-score alerts go out now
    return Response.json({ ok: true, thankYou: r.thankYou }, { status: 201 });
  } catch (err) {
    if (err instanceof ZodError) return Response.json({ error: err.issues[0]?.message ?? "Please check the form" }, { status: 400 });
    if (err instanceof InvalidRequest || err instanceof SyntaxError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
