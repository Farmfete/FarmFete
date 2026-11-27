/**
 * Books job (system context): every legal entity has the full chart, and any booking whose bill
 * changed after check-out / cancellation (or that a crash left behind) is brought into the books.
 * Recognition itself also runs inside check-out, cancellation and every payment settlement.
 */
import { systemPrisma } from "@/lib/db/client";
import { ensureChart } from "@/server/books/accounts-db";
import { recogniseRecent } from "@/server/books/post";

export async function runBooks(now = new Date()) {
  const db = systemPrisma();
  const entities = await db.legalEntity.findMany({ where: { isActive: true }, select: { id: true } });
  for (const e of entities) await db.$transaction((tx) => ensureChart(tx, e.id));
  const entries = await db.$transaction((tx) => recogniseRecent(tx, 3, now), { timeout: 120_000 });
  return { entries };
}

export const BOOKS_JOBS = {
  books: { everyMinutes: 60, run: () => runBooks() },
} as const;
