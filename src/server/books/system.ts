// access: system-escalation — the posting rules write the books (journal entries are Owner /
// system only) inside the caller's own transaction, so a check-out and its revenue entry commit
// together or not at all. Only library code in src/server/books and src/server/payments calls
// this, after the caller's op has passed its guard. Covered by tests/unit/guard-coverage.test.ts.
import type { Db } from "@/lib/db/scoped";

/** Runs `fn` as the system (the connection's own role) and restores the caller's role after. */
export async function asSystem<T>(db: Db, fn: (db: Db) => Promise<T>): Promise<T> {
  const [{ role }] = await db.$queryRaw<{ role: string }[]>`SELECT current_user::text AS role`;
  if (!role.startsWith("ff_")) return fn(db); // already the system
  if (!/^ff_[a-z]+$/.test(role)) throw new Error(`unexpected role ${role}`);
  await db.$executeRawUnsafe("RESET ROLE");
  try {
    return await fn(db);
  } finally {
    await db.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
  }
}
