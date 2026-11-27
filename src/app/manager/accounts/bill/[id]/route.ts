import { billPhoto } from "@/server/books/accounts";
import { privateFileResponse } from "@/server/storage/private-response";

/** A bill photo from private storage (expense.read). */
export async function GET(_request: Request, ctx: RouteContext<"/manager/accounts/bill/[id]">) {
  const { id } = await ctx.params;
  let file: { storageKey: string; mimeType: string } | null = null;
  const res = await billPhoto.route((f) => { file = f; return new Response(null); }, id);
  return file ? privateFileResponse(file) : res; // a 60-second signed link once access is checked
}
