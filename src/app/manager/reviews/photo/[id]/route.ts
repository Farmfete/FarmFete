import { reviewPhoto } from "@/server/reviews/admin";
import { privateFileResponse } from "@/server/storage/private-response";

/** A guest's review photo from private storage (review.read). */
export async function GET(_request: Request, ctx: RouteContext<"/manager/reviews/photo/[id]">) {
  const { id } = await ctx.params;
  let file: { storageKey: string; mimeType: string } | null = null;
  const res = await reviewPhoto.route((f) => { file = f; return new Response(null); }, id);
  return file ? privateFileResponse(file) : res; // a 60-second signed link once access is checked
}
