import { randomBytes } from "node:crypto"; import { audit, currentUser } from "@/lib/auth"; import { one, tx } from "@/lib/db"; import { DEFAULT_PHOTOS, type Photos } from "@/lib/content"; import { save } from "@/lib/settings";
export async function POST(req: Request) {
  const u = await currentUser(), o = req.headers.get("origin"); if (u?.role !== "owner" || (o && new URL(o).host !== req.headers.get("host"))) return new Response("Not allowed", { status: 403 });
  const f = await req.formData(), slot = String(f.get("slot")) as keyof Photos, full = f.get("full"), small = f.get("small"); if (!(slot in DEFAULT_PHOTOS) || !(full instanceof Blob) || !(small instanceof Blob)) return new Response("Bad request", { status: 400 });
  const a = Buffer.from(await full.arrayBuffer()), b = Buffer.from(await small.arrayBuffer()), jpg = (x: Buffer) => x.length > 100 && x[0] === 0xff && x[1] === 0xd8 && x[2] === 0xff; if (!jpg(a) || !jpg(b) || a.length > 4e6) return new Response("Not a photo", { status: 400 });
  const id = randomBytes(12).toString("base64url");
  await tx(async (db) => { await db.query("select pg_advisory_xact_lock(77)"); await db.query("insert into media(id,mime,full_data,small_data) values($1,'image/jpeg',$2,$3)", [id, a, b]);
    const cur = { ...DEFAULT_PHOTOS, ...((await one("select value from settings where key='photos'", [], db))?.value ?? {}) } as Photos, v = cur[slot]; await save("photos", { [slot]: Array.isArray(v) ? [...v, id] : id }, db);
    if (typeof v === "string" && v) await db.query("delete from media where id=$1", [v]); });
  await audit(u, "Added a website photo"); return Response.json({ id });
}
