import { staffDocument } from "@/server/bookings/backoffice-money";

/** Stay bill / tax invoice or a payment receipt as PDF (guarded: folio.read). */
export async function GET(_request: Request, ctx: RouteContext<"/manager/bookings/[code]/documents/[doc]">) {
  const { code, doc } = await ctx.params;
  return staffDocument.route(
    (f) => new Response(Buffer.from(f.bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${f.filename}"`, "cache-control": "private, no-store" } }),
    code, doc,
  );
}
