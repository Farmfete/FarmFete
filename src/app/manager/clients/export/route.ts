import { exportClients } from "@/server/crm/clients";

/** Clients as CSV (guarded: export.manage, Owner only; every export is audit-logged). */
export async function GET() {
  return exportClients.route((f) => new Response(f.body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${f.filename}"`, "cache-control": "private, no-store" } }));
}
