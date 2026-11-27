import { roomPhoto } from "@/server/caretaker/rooms";
import { privateFileResponse } from "@/server/storage/private-response";

/** A private room-report photo (guarded: staff who see readiness). */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  let file: { storageKey: string; mimeType: string } | null = null;
  const res = await roomPhoto.route((f) => { file = f; return new Response(null); }, id);
  return file ? privateFileResponse(file) : res; // a 60-second signed link once access is checked
}
