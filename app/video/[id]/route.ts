import { one } from "@/lib/db";
/** One piece of the home page video. Pieces never change, so the host's network can keep copies and spare the database. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const n = Number(new URL(req.url).searchParams.get("n") ?? 0), p = Number.isInteger(n) && n >= 0 && n < 100 ? await one("select data from video_parts where id=$1 and n=$2", [(await params).id, n]) : null;
  return p ? new Response(p.data, { headers: { "content-type": "application/octet-stream", "cache-control": "public, max-age=31536000, s-maxage=2592000, immutable" } }) : new Response("Not found", { status: 404 });
}
