import { myDataExport } from "@/server/privacy/requests";

/** The guest's own data as a JSON download (signed-in guest). */
export async function GET() {
  return myDataExport.route((data) => new Response(JSON.stringify(data, null, 2), {
    headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="farmfete-my-data-${new Date().toISOString().slice(0, 10)}.json"`, "cache-control": "private, no-store" },
  }));
}
