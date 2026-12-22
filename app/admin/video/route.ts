import { randomBytes } from "node:crypto"; import { audit, currentUser } from "@/lib/auth"; import { one, pool, tx } from "@/lib/db"; import { save } from "@/lib/settings"; import { VIDEO_PART, VIDEO_PARTS } from "@/lib/content";
const no = (m: string, s = 400) => new Response(m, { status: s });
/** The home page video arrives in pieces, because the host limits the size of one upload. The last piece makes it live. */
export async function POST(req: Request) {
  const u = await currentUser(), o = req.headers.get("origin"); if (u?.role !== "owner" || (o && new URL(o).host !== req.headers.get("host"))) return no("Not allowed", 403);
  const q = new URL(req.url).searchParams, n = Number(q.get("n")), of = Number(q.get("of")), id = n === 0 ? randomBytes(12).toString("base64url") : q.get("id") ?? "";
  if (!Number.isInteger(n) || !Number.isInteger(of) || n < 0 || n >= of || of > VIDEO_PARTS || !/^[\w-]{16}$/.test(id)) return no("Bad request");
  const d = Buffer.from(await req.arrayBuffer()); if (!d.length || d.length > VIDEO_PART) return no("Bad request"); if (n === 0 && d.toString("latin1", 4, 8) !== "ftyp") return no("Not a video");
  await pool().query("insert into video_parts(id,n,data) values($1,$2,$3) on conflict(id,n) do update set data=excluded.data", [id, n, d]);
  if (n === of - 1) {
    const ok = await tx(async (db) => { await db.query("select pg_advisory_xact_lock(78)"); if ((await one("select count(*) c from video_parts where id=$1", [id], db)).c !== of) return false; await save("video", { id, parts: of }, db); await db.query("delete from video_parts where id<>$1", [id]); return true; });
    if (!ok) return no("Some pieces are missing"); await audit(u, "Changed the home page video");
  }
  return Response.json({ id });
}
