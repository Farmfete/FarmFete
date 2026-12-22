import { saveMeals, UserError } from "@/lib/bookings"; import { one, tx } from "@/lib/db"; import { getConfig } from "@/lib/settings"; import { sendEmail } from "@/lib/email"; import { mealsText } from "@/lib/meals";
export async function POST(req: Request) {
  try {
    const { token, meals } = await req.json(); if (typeof token !== "string") throw new UserError("Open this page again from your booking link.");
    const cfg = await getConfig();
    const b = await tx(async (db) => { const b = await one("select * from bookings where token=$1 for update", [token], db); if (b?.status !== "confirmed") throw new UserError("Meals can only be added to a confirmed booking."); await saveMeals(db, b, cfg, meals); return b; });
    await sendEmail(cfg.notifyEmail, `Meals for booking ${b.code}`, [`${b.name}, ${b.phone}`, mealsText(cfg, meals).trim() || "No meals requested now."]);
    return Response.json({ ok: true });
  } catch (e) { if (e instanceof UserError) return Response.json({ error: e.message }, { status: 409 }); console.error("meals failed", e); return Response.json({ error: "That didn’t save. Please try again, or message us on WhatsApp." }, { status: 500 }); }
}
