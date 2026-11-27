import "server-only";
import { defaultStorage, type Storage } from "@/server/storage";

/** How long a signed link to a private file lives: long enough to open it, too short to share. */
export const SIGNED_URL_SECONDS = 60;

/**
 * The response for a private file after the caller's op has checked access: a redirect to a
 * 60-second signed URL (Supabase Storage), or the bytes themselves for local development.
 */
export async function privateFileResponse(f: { storageKey: string; mimeType: string }, storage: Storage = defaultStorage()): Promise<Response> {
  if (storage.kind === "supabase") return Response.redirect(await storage.signedPrivateUrl(f.storageKey, SIGNED_URL_SECONDS), 302);
  const bytes = await storage.getPrivate(f.storageKey);
  if (!bytes) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(bytes), { headers: { "content-type": f.mimeType, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
