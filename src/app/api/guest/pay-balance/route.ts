import { z } from "zod";
import { NotFound, NotSignedIn } from "@/lib/access/errors";
import { payBalance } from "@/server/guest/self-service";
import { respond } from "../../checkout/_respond";

/** Guest portal: open a Razorpay order for the balance (guarded: signed-in guest, own booking only). */
export async function POST(request: Request) {
  const parsed = z.object({ code: z.string().min(4).max(20) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Missing booking code" }, { status: 400 });
  return respond(async () => {
    const r = await payBalance.action(parsed.data.code);
    if (!r.ok) throw r.code === "NOT_SIGNED_IN" ? new NotSignedIn() : new NotFound(r.error);
    return r.data;
  });
}
