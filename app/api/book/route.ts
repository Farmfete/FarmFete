import { createHash } from "node:crypto"; import { headers } from "next/headers";
import { createBooking, dropHold, UserError } from "@/lib/bookings"; import { createOrder, paymentsOn } from "@/lib/razorpay"; import { pool } from "@/lib/db"; import { HOME_NAME, type Home } from "@/lib/config";
export async function POST(req: Request) {
  let b: any = null;
  try {
    if (!paymentsOn()) throw new UserError("Online payment isn’t open yet. Please send your dates on WhatsApp.");
    const j = await req.json(), h = await headers(), visitor = createHash("sha256").update((h.get("x-forwarded-for") ?? "").split(",")[0] + "|" + (process.env.RAZORPAY_KEY_SECRET ?? "")).digest("hex").slice(0, 24);
    if (!j.email) throw new UserError("Enter your email so we can send the confirmation.");
    b = await createBooking({ home: j.home, checkIn: j.checkIn, checkOut: j.checkOut, adults: j.adults, children: j.children, infants: j.infants }, j, { source: "website", hold: true, visitor, expectPaise: Number(j.totalPaise), meals: j.meals });
    const o = await createOrder(b.advance_paise, b.code);
    await pool().query("update bookings set order_id=$2 where id=$1", [b.id, o.id]);
    return Response.json({ key: process.env.RAZORPAY_KEY_ID, orderId: o.id, amount: b.advance_paise, code: b.code, token: b.token, description: HOME_NAME[b.home as Home], name: b.name, phone: b.phone, email: b.email });
  } catch (e) {
    if (b) await dropHold(b.id).catch(() => {});
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: 409 });
    console.error("booking failed", e); return Response.json({ error: "We couldn’t start the payment. Nothing has been charged. Please try again, or message us on WhatsApp." }, { status: 500 });
  }
}
