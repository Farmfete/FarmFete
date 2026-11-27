// access: public-system — public availability search (no PII): see src/server/availability/public.ts.
import { ZodError } from "zod";
import { publicSearch } from "@/server/availability/public";
import { InvalidRequest } from "@/server/availability/engine";

export async function GET(request: Request) {
  const q = Object.fromEntries(new URL(request.url).searchParams);
  try {
    return Response.json({ units: await publicSearch({ property: process.env.NEXT_PUBLIC_DEFAULT_ORG_SLUG ?? "farmfete", ...q }) });
  } catch (err) {
    if (err instanceof ZodError || err instanceof InvalidRequest) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
