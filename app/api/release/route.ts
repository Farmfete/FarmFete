// The guest closed the payment window, so let the dates go. If the payment still arrives, it is matched and re-checked.
import { dropHold } from "@/lib/bookings"; import { one } from "@/lib/db";
export async function POST(req: Request) { const { token } = await req.json().catch(() => ({})); const b = typeof token === "string" ? await one("select id from bookings where token=$1 and status='hold'", [token]) : null; if (b) await dropHold(b.id); return Response.json({ ok: true }); }
