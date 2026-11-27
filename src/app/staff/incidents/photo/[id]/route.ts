import { incidentPhoto } from "@/server/caretaker/desk";
import { privateFileResponse } from "@/server/storage/private-response";

/** A private incident photo (guarded: the reporter, or staff who look after incidents). */
export async function GET(_request: Request, ctx: RouteContext<"/staff/incidents/photo/[id]">) {
  const { id } = await ctx.params;
  let file: { storageKey: string; mimeType: string } | null = null;
  const res = await incidentPhoto.route((f) => { file = f; return new Response(null); }, id);
  return file ? privateFileResponse(file) : res; // a 60-second signed link once access is checked
}
