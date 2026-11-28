import { taskPhoto } from "@/server/tasks/assign";
import { privateFileResponse } from "@/server/storage/private-response";

/** A private task photo (guarded: the person who did it, or staff who check tasks). */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  let file: { storageKey: string; mimeType: string } | null = null;
  const res = await taskPhoto.route((f) => { file = f; return new Response(null); }, id);
  return file ? privateFileResponse(file) : res; // a 60-second signed link once access is checked
}
