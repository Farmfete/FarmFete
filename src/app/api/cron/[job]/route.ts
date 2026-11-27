// access: machine — machine-to-machine: requires `Authorization: Bearer $CRON_SECRET`.
import { timingSafeEqual } from "node:crypto";
import { JOBS } from "@/jobs";

export async function GET(request: Request, ctx: RouteContext<"/api/cron/[job]">) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const { job } = await ctx.params;
  const j = JOBS[job as keyof typeof JOBS];
  if (!j) return Response.json({ error: "unknown job" }, { status: 404 });
  return Response.json({ job, result: await j.run() });
}
