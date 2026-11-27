// access: public-system — online checkout hold (15 min). See src/server/availability/public.ts.
import { cookies } from "next/headers";
import { ZodError } from "zod";
import { readAttribution } from "@/lib/attribution";
import { publicCheckoutHold } from "@/server/availability/public";
import { InvalidRequest, Unavailable } from "@/server/availability/engine";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const jar = await cookies();
    const hold = await publicCheckoutHold({ property: process.env.NEXT_PUBLIC_DEFAULT_ORG_SLUG ?? "farmfete", ...body }, new Date(), readAttribution((n) => jar.get(n)?.value));
    return Response.json({ code: hold.code, holdExpiresAt: hold.holdExpiresAt, price: hold.price }, { status: 201 });
  } catch (err) {
    if (err instanceof Unavailable) return Response.json({ error: err.message }, { status: 409 });
    if (err instanceof ZodError || err instanceof InvalidRequest || err instanceof SyntaxError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    throw err;
  }
}
