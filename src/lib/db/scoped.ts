import type { PrismaClient } from "@/generated/prisma/client";
import { DB_ROLE } from "@/lib/access/catalogue";
import { systemPrisma } from "./client";

/** Transaction client handed to guarded code. */
export type Db = Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;

const ALLOWED_DB_ROLES = new Set(Object.values(DB_ROLE));

export type DbIdentity = {
  /** Supabase auth user id (null for anonymous visitors). */
  userId: string | null;
  /** Postgres role to run as: ff_owner, ff_manager, ff_caretaker, ff_kitchen, ff_custom, ff_guest, ff_anon. */
  dbRole: string;
};

/**
 * Runs `fn` in one transaction as a least-privilege Postgres role with the user's identity
 * set the way Supabase does (`request.jwt.claims.sub`). Every RLS policy and column grant
 * applies to everything `fn` does.
 */
export async function runAs<T>(
  identity: DbIdentity,
  fn: (db: Db) => Promise<T>,
  client: PrismaClient = systemPrisma(),
): Promise<T> {
  if (!ALLOWED_DB_ROLES.has(identity.dbRole)) throw new Error(`refusing unknown db role ${identity.dbRole}`);
  return client.$transaction(
    async (tx) => {
      const claims = JSON.stringify({ sub: identity.userId, role: identity.dbRole });
      await tx.$executeRaw`SELECT set_config('request.jwt.claims', ${claims}, true)`;
      // Role name comes from the fixed allowlist above, never from user input.
      await tx.$executeRawUnsafe(`SET LOCAL ROLE ${identity.dbRole}`);
      return fn(tx as Db);
    },
    { maxWait: 5_000, timeout: 20_000 },
  );
}

/** Postgres SQLSTATEs the guard translates into access errors. */
export function isPermissionDenied(err: unknown): boolean {
  const s = String((err as { message?: string })?.message ?? err);
  return /permission denied|42501|insufficient_privilege/i.test(s);
}
