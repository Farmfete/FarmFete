// access: public-system — a signed, 60-second link to a private file issued by a guarded route
// (local storage only; Supabase serves its own signed URLs). The HMAC is the capability.
import { localStorage, verifyLocalSignedUrl } from "@/server/storage";

export async function GET(request: Request) {
  const u = new URL(request.url);
  const k = u.searchParams.get("k") ?? "";
  if (!verifyLocalSignedUrl(k, u.searchParams.get("e") ?? "", u.searchParams.get("s") ?? "")) return new Response("Link expired", { status: 403 });
  const bytes = await localStorage().getPrivate(k);
  if (!bytes) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(bytes), { headers: { "content-type": "application/octet-stream", "cache-control": "private, no-store", "content-disposition": "inline" } });
}
