import { importTemplate } from "@/server/imports/ops";
import type { Kind } from "@/server/imports/kinds";

/** The import template workbook (import.manage). */
export async function GET(_req: Request, ctx: RouteContext<"/admin/import/template/[kind]">) {
  const { kind } = await ctx.params;
  return importTemplate.route((f) => new Response(Buffer.from(f.bytes), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${f.fileName}"`, "Cache-Control": "private, no-store" },
  }), kind.toUpperCase() as Kind);
}
