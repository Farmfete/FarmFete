import { one } from "@/lib/db";
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const small = new URL(req.url).searchParams.has("s"), m = await one(`select mime, ${small ? "small_data" : "full_data"} d from media where id=$1`, [(await params).id]);
  return m ? new Response(m.d, { headers: { "content-type": m.mime, "cache-control": "public, max-age=31536000, s-maxage=2592000, immutable" } }) : new Response("Not found", { status: 404 });
}
