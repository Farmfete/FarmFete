// access: public-system — the unguessable token in the URL is the credential (OTA calendar feeds
// can't send auth headers). Feeds carry dates only, never guest details.
import { systemPrisma } from "@/lib/db/client";
import { exportFeed } from "@/server/availability/ical-sync";

export async function GET(_request: Request, ctx: RouteContext<"/api/ical/[file]">) {
  const { file } = await ctx.params;
  const token = file.replace(/\.ics$/, "");
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return new Response("Not found", { status: 404 });
  const body = await systemPrisma().$transaction((db) => exportFeed(db, token));
  if (!body) return new Response("Not found", { status: 404 });
  return new Response(body, {
    headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "private, max-age=300" },
  });
}
