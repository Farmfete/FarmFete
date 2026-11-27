import { myDocument } from "@/server/guest/self-service";

/** Bill / tax invoice or a payment receipt as PDF (guarded: the signed-in guest's own booking). */
export async function GET(_request: Request, ctx: RouteContext<"/guest/b/[code]/documents/[doc]">) {
  const { code, doc } = await ctx.params;
  return myDocument.route(
    (f) => new Response(Buffer.from(f.bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${f.filename}"`, "cache-control": "private, no-store" } }),
    code, doc,
  );
}
