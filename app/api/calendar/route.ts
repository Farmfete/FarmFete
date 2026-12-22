import { calendar } from "@/lib/bookings"; import { addMonths, isMonth, today } from "@/lib/dates";
import { dbReady } from "@/lib/db";
export async function GET(req: Request) {
  if (!dbReady()) return Response.json({ error: "Not open yet" }, { status: 503 });
  const m = new URL(req.url).searchParams.get("month"), from = (isMonth(m) ? m : today().slice(0, 7)) + "-01";
  if (from < addMonths(today(), 0) || from > addMonths(today(), 13)) return Response.json({ error: "Out of range" }, { status: 400 });
  return Response.json(await calendar(from, addMonths(from, 2)), { headers: { "cache-control": "no-store" } });
}
