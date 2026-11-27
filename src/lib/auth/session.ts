import "server-only";
import { authBackend } from "./backend";

/**
 * The signed-in user id, verified (Supabase getClaims validates the JWT signature; local test
 * mode checks its HMAC), or null. Never trust a user id from the client.
 */
export async function getSessionUserId(): Promise<string | null> {
  return (await authBackend().claims())?.sub ?? null;
}

/** The signed-in user's verified phone (E.164, from the OTP sign-in) and id, or nulls. */
export async function getSessionPhone(): Promise<{ userId: string | null; phone: string | null }> {
  const c = await authBackend().claims();
  return { userId: c?.sub ?? null, phone: c?.phone ?? null };
}
