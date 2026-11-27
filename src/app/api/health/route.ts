// access: public-system — uptime probe: says whether the app can reach its database. No data.
import { systemPrisma } from "@/lib/db/client";

export async function GET() {
  const started = Date.now();
  try {
    await systemPrisma().$queryRaw`SELECT 1`;
    return Response.json({ ok: true, db: "ok", ms: Date.now() - started, release: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false, db: "unreachable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
