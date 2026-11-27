/**
 * Go-live setup of an EMPTY, migrated database: organisation, legal entity, property, the
 * homes, roles, chart of accounts, meal plans, add-ons, website copy and settings (placeholders
 * the Owner edits), and the Owner, invited by email. No demo guests, bookings or money.
 *
 *   DIRECT_URL=… NEXT_PUBLIC_SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… NEXT_PUBLIC_SITE_URL=https://farmfete.in \
 *   OWNER_EMAIL=owner@… OWNER_NAME="…" npx tsx tools/setup-production.ts
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { runSeed } from "../prisma/seed";

async function main() {
  const need = (k: string) => { const v = process.env[k]?.trim(); if (!v) throw new Error(`Set ${k}`); return v; };
  const url = need("DIRECT_URL");
  const ownerEmail = need("OWNER_EMAIL"), ownerName = need("OWNER_NAME"), siteUrl = need("NEXT_PUBLIC_SITE_URL");
  if (!/^https:\/\//.test(siteUrl) && !process.env.ALLOW_HTTP) throw new Error("NEXT_PUBLIC_SITE_URL must be https");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    await runSeed(prisma, { production: { ownerEmail, ownerName, siteUrl } });
    console.log(`\nDone. ${ownerEmail} has an invitation email: set a password, sign in at ${siteUrl}/login, then work through Admin → setup checklist.`);
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
