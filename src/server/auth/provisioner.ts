import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Creates Supabase Auth identities. The app uses the Supabase implementation; tests and the
 * offline seed use `offlineProvisioner`, which only mints ids (nobody can log in with them).
 */
export interface AuthProvisioner {
  readonly kind: "supabase" | "offline";
  /** Staff created directly with a password (seed only — real staff are invited). */
  createStaffUser(input: { email: string; password: string; name: string }): Promise<string>;
  /** Staff invite: Supabase emails a link; the user sets their own password. */
  inviteStaffUser(input: { email: string; name: string; redirectTo: string }): Promise<string>;
  /** Passwordless guest identity; the guest signs in later with an OTP to this phone/email. */
  createGuestUser(input: { email?: string | null; phone?: string | null; name: string }): Promise<string>;
  /** Removes a login (privacy erasure). */
  deleteUser?(id: string): Promise<void>;
}

export function offlineProvisioner(): AuthProvisioner {
  return {
    kind: "offline",
    createStaffUser: async () => randomUUID(),
    inviteStaffUser: async () => randomUUID(),
    createGuestUser: async () => randomUUID(),
    deleteUser: async () => {},
  };
}

export function supabaseProvisioner(
  admin: SupabaseClient = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  }),
): AuthProvisioner {
  async function findExisting(match: { email?: string | null; phone?: string | null }): Promise<string | null> {
    const phone = match.phone?.replace(/^\+/, "");
    for (let page = 1; page <= 20; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw error;
      const hit = data.users.find(
        (u) => (match.email && u.email?.toLowerCase() === match.email.toLowerCase()) || (phone && u.phone === phone),
      );
      if (hit) return hit.id;
      if (data.users.length < 1000) return null;
    }
    return null;
  }
  const alreadyExists = (e: { code?: string; status?: number; message?: string }) =>
    e.code === "email_exists" || e.code === "phone_exists" || e.status === 422 || /already been registered/i.test(e.message ?? "");

  return {
    kind: "supabase",
    async createStaffUser({ email, password, name }) {
      const { data, error } = await admin.auth.admin.createUser({
        email, password, email_confirm: true,
        user_metadata: { name }, app_metadata: { kind: "staff" },
      });
      if (error) {
        if (alreadyExists(error)) {
          const id = await findExisting({ email });
          if (id) return id;
        }
        throw error;
      }
      return data.user.id;
    },
    async inviteStaffUser({ email, name, redirectTo }) {
      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: { name }, redirectTo });
      if (error) throw error;
      await admin.auth.admin.updateUserById(data.user.id, { app_metadata: { kind: "staff" } });
      return data.user.id;
    },
    async createGuestUser({ email, phone, name }) {
      if (!email && !phone) throw new Error("guest login needs a phone or email");
      const { data, error } = await admin.auth.admin.createUser({
        ...(email ? { email, email_confirm: true } : {}),
        ...(phone ? { phone, phone_confirm: true } : {}),
        user_metadata: { name }, app_metadata: { kind: "guest" },
      });
      if (error) {
        if (alreadyExists(error)) {
          const id = await findExisting({ email, phone });
          if (id) return id;
        }
        throw error;
      }
      return data.user.id;
    },
    async deleteUser(id) {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error && !/not found/i.test(error.message)) throw error;
    },
  };
}

/** Supabase when its admin credentials are configured, otherwise offline (tests). */
export function defaultProvisioner(): AuthProvisioner {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && key && key !== "local-placeholder") return supabaseProvisioner();
  return offlineProvisioner();
}
