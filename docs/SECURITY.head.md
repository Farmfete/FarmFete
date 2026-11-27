# Security

How FarmFete Stay CRM protects guests' data and the owner's money. The route table at the end is
generated from the code (`npx tsx tools/route-audit.ts`); `npm run verify` fails if it's stale or if
anything is unguarded.

## Layers

1. **Every page, route and server action goes through the guard.** `defineOp` declares who may run
   an operation (staff permission from `src/lib/access/catalogue.ts`, or guest-only); `.page`,
   `.action`, `.route`, `.as` and `.within` all call `authorize()` before the function runs. Public
   and machine endpoints carry an `// access:` marker saying why they are open. The guard-coverage
   test fails the build when a file has neither.
2. **Row-level security on every table.** Each request runs as a Postgres role (`ff_owner`,
   `ff_manager`, `ff_caretaker`, `ff_kitchen`, `ff_guest`, `ff_anon`) with the user id set, so a
   missed check in code still can't read another property's or guest's rows. Kitchen policies hide
   money columns. Platform tables (`RateLimitBucket`, job tables) are revoked from all app roles.
   `systemPrisma` (bypasses RLS) is allowed only in the files the guard-coverage test lists.
3. **Private files** (ID documents, bills, incident and review photos) are in the private bucket.
   They're served only through a guarded route that redirects to a 60-second signed URL (Supabase)
   or an HMAC-signed local link. Every ID view is audit-logged. IDs are deleted 90 days after
   check-out (`ID_RETENTION_DAYS`).
4. **Sign-in throttling** in Postgres (shared by all instances): staff login 5/15 min per email and
   20 per IP; OTP send 3/10 min per number and 10/hour per IP; OTP verify 5/10 min; public forms
   5/10 min per IP; reviews 10/10 min; erasure requests 3/day.
5. **CSRF.** Server actions get Next.js's Origin check. `src/proxy.ts` refuses state-changing
   `/api/*` calls whose Origin (or Sec-Fetch-Site / Referer) isn't this site or `APP_ORIGINS`.
   Webhooks, cron and iCal are exempt; they authenticate with HMAC signatures or `CRON_SECRET`.
   Auth cookies are `HttpOnly`, `SameSite=Lax`, `Secure`.
6. **Input validation.** Every action and route parses its input with zod before touching the
   database; money is integer paise, dates are `YYYY-MM-DD`; uploads are type- and size-checked
   (8 MB images).
7. **Headers.** CSP (production), HSTS, `X-Frame-Options: DENY`, `nosniff`, a strict Referrer-Policy
   and Permissions-Policy, and `Cache-Control: private, no-store` on every signed-in area.
8. **Secrets only in env.** `.env*` is git-ignored (except `.env.example`). A test fails if any
   `process.env` variable is undocumented or a live key pattern appears in source. Deployments refuse
   to boot with a missing secret, a test-only switch, live Razorpay keys on staging, or test keys
   in production (`src/lib/env-check.ts`).
9. **Payments.** The browser's word confirms nothing. Bookings are confirmed by the signed webhook
   (HMAC-SHA256, constant-time compare, idempotent per event and per payment id). The reconcile job
   (every 5 minutes) asks Razorpay about open orders and payment links. Payments captured but not
   confirmed after 10 minutes alert the Owner and Manager.
10. **Audit log.** Important writes, ID views, exports and erasures are recorded with who, when and
    what changed.
11. **Errors** go to Sentry with cookies, bodies, query strings and user data dropped, and phone
    numbers and emails masked.
