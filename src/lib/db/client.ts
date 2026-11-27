import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

/**
 * Raw Prisma client. It connects as the database owner, which BYPASSES row-level security.
 * Only `runAs()` (scoped.ts), migrations, the seed and system jobs may use it directly.
 * Application code goes through `guard()`, which always switches to a least-privilege role.
 */
export function createPrisma(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  // Production runs far from the database (and through a pooler), so a transaction's few round
  // trips can take seconds. Prisma's defaults (2 s to get a connection, 5 s to finish) made
  // saves like the caretaker's cash count fail after the user pressed Save.
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }), transactionOptions: { maxWait: 10_000, timeout: 20_000 } });
}

const globalForPrisma = globalThis as unknown as { __ffPrisma?: PrismaClient };

export function systemPrisma(): PrismaClient {
  if (!globalForPrisma.__ffPrisma) globalForPrisma.__ffPrisma = createPrisma();
  return globalForPrisma.__ffPrisma;
}

export type { PrismaClient };
