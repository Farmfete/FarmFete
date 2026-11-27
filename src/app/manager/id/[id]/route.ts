import { idDocumentFile } from "@/server/privacy/requests";
import { privateFileResponse } from "@/server/storage/private-response";

/** A guest's ID document (guestid.read): a 60-second signed link; every view is audit-logged. */
export async function GET(_request: Request, ctx: RouteContext<"/manager/id/[id]">) {
  const { id } = await ctx.params;
  let file: { storageKey: string; mimeType: string } | null = null;
  const res = await idDocumentFile.route((f) => { file = f; return new Response(null); }, id);
  return file ? privateFileResponse(file) : res;
}
