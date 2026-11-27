# FarmFete Stay CRM — working conventions

Read `PLAN.md` (what we're building and why) and `docs/adr/` (decisions made while building).

## Commands
- `npm run verify` — schema/RLS freshness, typecheck, lint, all tests. Run before saying anything is done.
- `npm test` · `npm run test:unit` · `npm run test:integration` (integration needs `TEST_DATABASE_URL`)
- `npm run db:schema` after editing `prisma/schema.dsl.prisma` (never edit `prisma/schema.prisma` by hand)
- `npm run db:rls` after editing `src/lib/access/catalogue.ts` or `prisma/sql/*.sql`
- `npm run db:migrate:new` to create a migration; `npm run db:migrate` to apply; `npm run db:reset` to rebuild and seed

## Rules
1. **Every page, route handler and server action goes through the guard.** Define data access as `defineOp({ perm }, fn)` in `src/server/**` and call `.page()` / `.action()` / `.route()`. Never import `systemPrisma` in app code (only identity resolution and invite acceptance may; a test enforces this).
2. **Permissions live only in `src/lib/access/catalogue.ts`.** Adding a table means adding its `TABLE_POLICIES` entry, or `gen-rls` fails.
3. **Money is integer paise.** Use `src/lib/format/money.ts`. Never use floats. Any money column must end in `Paise`, so the kitchen role is automatically denied it.
4. **Dates:** stay dates are `YYYY-MM-DD` in the property timezone (IST); instants are UTC. Use `src/lib/format/dates.ts`.
5. **Inside an op, queries run sequentially** (one transaction = one connection). No `Promise.all` in `src/server`.
6. **Kitchen-facing queries use explicit `select`** without money fields. `select *` fails with "permission denied" for the kitchen role, by design.
7. **Writes that matter call `audit()`** in the same transaction.
8. **Proposed (unsigned) business rules stay gated** by `DecisionRecord` (PLAN.md §0). Don't hard-code rates, tax or refund policy. Seed values are placeholders.
9. Never commit secrets. `.env*` is gitignored except `.env.example`.
10. **The books post only through `src/server/books/post.ts`** (accrual, ADR-0011): receipts to Guest advances, revenue from the bill at check-out via `recogniseBooking`, never by hand. Entries are immutable; correct by reversal. `asSystem` (books written inside the caller's transaction) is for the posting library only (a test enforces this).

## Next.js 16 notes (this is not the Next.js you know)
- Docs ship in `node_modules/next/dist/docs/`. Read the relevant guide before using an API.
- Middleware is `src/proxy.ts`. Cache Components is on: anything reading cookies/session/clock must sit under `<Suspense>`. `currentActor()` calls `connection()` for this reason.
