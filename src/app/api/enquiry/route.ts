// access: public-system — website enquiry form; see src/server/site/enquiry.ts.
import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { flushNotifications } from "@/jobs/notifications";
import { ZodError } from "zod";
import { readAttribution } from "@/lib/attribution";
import { submitEnquiry } from "@/server/site/enquiry";
import { clientIp, hit, LIMITS } from "@/server/security/rate-limit";
import { InvalidRequest } from "@/server/availability/engine";

export async function POST(request: Request) {
  const h = await headers();
  const ip = clientIp(h);
  if (!(await hit(`enquiry:${ip}`, LIMITS.formPerIp)).ok) return Response.json({ error: "Too many enquiries from this connection. Please message us on WhatsApp." }, { status: 429 });
  try {
    const jar = await cookies();
    const res = await submitEnquiry(await request.json(), readAttribution((n) => jar.get(n)?.value));
    after(() => flushNotifications().catch((e) => console.error("[notify] flush failed", e))); // reply within seconds, not at the next minute
    return Response.json(res, { status: 201 });
  } catch (err) {
    if (err instanceof ZodError) {
      const fieldErrors: Record<string, string> = {};
      for (const i of err.issues) fieldErrors[String(i.path[0] ?? "_")] ??= i.message;
      return Response.json({ error: "Please check the highlighted fields.", fieldErrors }, { status: 400 });
    }
    if (err instanceof InvalidRequest || err instanceof SyntaxError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
