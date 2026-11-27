# ADR-0013: Production readiness

Status: accepted · 2026-11-21 · Supersedes nothing; amends PLAN §6 (ID retention) and ADR-0011 (opening balances, cash custodian).

## Context

The brief asked for the app to be made ready for real guests and real money:

- security;
- live payments;
- India-specific legal and privacy work;
- reliability;
- performance;
- the staff PWA;
- data migration from Excel and Sheets;
- deployment;
- one end-to-end test of a whole stay.

This records what was built, what was decided, and what was found and fixed along the way.

## Overrides flagged (PLAN §0)

| Was | Now | Why |
|---|---|---|
| PLAN §6 / E1: guest ID photos kept **120 days** after check-out | **90 days** (`ID_RETENTION_DAYS`, default 90) | The brief says 90. Shorter retention is the safer side under DPDP. Applies from the date of the stay's end, an actual early departure, or a cancellation, no-show or expired hold. |
| ADR-0011: opening balances "entered as a manual journal" | **Imported** from a sheet, which must balance. They post as one `OPENING_BALANCE` entry dated the day before go-live, through `postManual`. A new **Opening balance equity (3000)** account is in the chart. | The brief asks for opening balances from Excel with a dry run. The new account keeps the books balanced while the accountant agrees the figures. |
| Review request "the day after **check-out date**" (ADR-0010) | The day after the guest **actually left** (early departures count from that day) | Found while building the end-to-end journey: an early leaver was asked a day late. |
| Cash custodian set only by the seed | The first caretaker to accept an invite becomes custodian of "Cash at property"; the Owner can hand any cash box to someone else on the chart of accounts | Found while writing the go-live setup: in production, with no seeded caretaker, the caretaker could not take cash at all. |

## Decisions

1. **Local sign-in mode, for tests only.** Supabase can't run in CI without network access to its images, so `AUTH_MODE=local` signs staff in with a shared password and guests with a fixed OTP. It is refused in four ways:
   - when Supabase is configured;
   - on `VERCEL_ENV=production`;
   - with a secret shorter than 32 characters;
   - by the boot check (`checkDeploymentEnv`), on any deployment.
2. **Boot-time environment check** (`src/lib/env-check.ts`, called from `instrumentation.ts`):
   - Production requires live Razorpay keys and every secret.
   - Staging (preview) refuses live keys.
   - Test switches refuse to boot on either.
   - A wrong setting fails the deployment, not a guest's payment.
3. **Rate limits in Postgres** (`RateLimitBucket`, a platform table revoked from all app roles), so every server instance shares one window. The limits are listed in docs/SECURITY.md.
4. **CSRF:**
   - Server actions rely on Next's Origin check.
   - `src/proxy.ts` refuses cross-site POST/PUT/PATCH/DELETE to `/api/*`. Webhooks, cron and iCal are exempt; they authenticate with HMAC or a bearer secret.
5. **Private files:** every private file goes through a guarded route that returns a 60-second signed URL. Viewing an ID document is audit-logged.
6. **Route audit:** a generated table in docs/SECURITY.md lists every page, route and action with its guard. `npm run verify` fails if the table is stale or any entry is unguarded (182 entries, 0 unguarded).
7. **Payments:**
   - The reconcile job now also asks Razorpay about **payment links**, not only checkout orders.
   - A new sweep finds **money captured but booking not confirmed** after 10 minutes (crash between receipt and confirmation, dates taken meanwhile, lapsed hold). It re-settles the booking, and if that fails, alerts the Owner and Manager once.
8. **DPDP:**
   - Consent with the notice version is recorded at checkout and on the enquiry form.
   - Privacy Policy, Terms and Refund pages are drafted from the business details in env.
   - Guests can download their data and ask for erasure from the guest portal. The Owner carries the erasure out.
   - Erasure anonymises the person and keeps the financial records (bills, receipts, journal) without contact details. It is refused while a stay is still to come.
   - The guest's Supabase login is deleted.
9. **Backups:**
   - Supabase's own daily backups (plus PITR, recommended).
   - A nightly `pg_dump` encrypted with GPG AES-256 to your own S3 / R2 bucket in India, with a Sunday restore drill that must balance the books.
   - The weekly Excel workbook emailed to the Owner.
   - The restore was tested here: the restored copy matched the source exactly (triggers, 571 RLS policies, grants), and the trial balance difference was 0.
10. **Error monitoring:** Sentry with personal data stripped (`src/lib/observability.ts`). The browser SDK loads lazily, only when its DSN is set, after the page is idle.
11. **Performance:**
    - Indexes for calendar, ledger, reports, reconciliation, funnel and send log.
    - A five-year synthetic history (`tools/load/synthetic.ts`) clones real app-written records back in time: 1,692 stays, 13k journal lines, 135k audit rows, 20k notifications.
    - Benchmarks in docs/PERFORMANCE.md; all 26 timed screens are within budget.
    - Two queries were rewritten after the load test found them slow: the audit trail (2.6 s → 4 ms) and the send log (780 ms → 25 ms). Both now filter by organisation, so Postgres uses the index instead of running the RLS function on every row.
    - The dues query now sums live bookings only (1.48 s → 0.83 s).
12. **Lighthouse:** 90+ on all 19 public pages (docs/LIGHTHOUSE.md). `/book`'s SEO score is the exception, by design: it is `noindex`.
    - Statically importing Sentry's browser SDK had cost about 5 points per page; removing it took performance back to 94–100.
    - `/book` had a 0.2 layout shift, now 0.
13. **PWA:**
    - PNG and maskable icons, shortcuts and Apple touch icon.
    - The service worker precaches the offline page's own scripts, so the offline "today" view works even if the phone loses signal before ever opening it.
    - Navigation fallback is limited to `/staff`.
    - Installability and the offline view are checked in Chrome by the e2e suite.
14. **Imports** (Admin → Import data, Owner only):
    - **Input:** Excel or CSV, with headers matched loosely. Templates with notes can be downloaded.
    - **Dry run:** each row is checked against the database, and duplicates and date clashes are caught. Problems are listed by line.
    - **Import:** writes all valid rows or none, after the Owner approves. It runs in the background (`after()`, retried by a one-minute job), because a large file could outlast a request transaction.
    - **Past stays** are history: the `importedHistory` flag means the books never recognise them again, since that revenue is already in the old books.
    - **Stays to come** take their dates through the availability engine and plan their meals. Their guests get a sign-in. Advances post Dr Opening balance equity, Cr Guest advances (`postImportedAdvance` in post.ts), so the bank isn't counted twice.
15. **Go-live setup** (`npm run setup:production`): the seed's structural half, plus the Owner invited by email. It creates no demo data, which is tested on an empty database.
16. **Deployment:**
    - Vercel `bom1` + Supabase Mumbai, separate staging and production.
    - Per-minute crons need Vercel Pro.
    - Resend on a sending subdomain with SPF, DKIM and DMARC (start `p=none`, move to `reject`).
    - Full runbook in DEPLOY.md.
17. **End-to-end journey** (`tests/e2e/journey.spec.ts`, Playwright, production build, Pixel 7 profile):
    - **The flow:** website search → advance through Razorpay (signed webhook delivered by the fake) → confirmation email → kitchen sees dinner → caretaker checks IDs, takes the balance in cash, checks in → manager verifies the cash → inspection and check-out → review request email → review → review in the panel → stay revenue in this month's P&L → Owner dashboard opens.
    - **Also checked:** the staff app is installable and today's work opens offline.
    - **Runs:** in CI on every push (`.github/workflows/ci.yml`).

## Bugs found and fixed while doing this

- **Owner dashboard crashed in production builds.** A server page called `fmt()` from a client module; dev mode tolerated it. `fmt` moved to `src/lib/insights/format.ts`, and a scan found no other server imports of client functions.
- **Guest data export and erasure were staff-only by default** (no `audience`). Fixed and tested.
- **Plain-text emails showed HTML entities** (`Papa&#39;s Villa`). The price table text now uses raw labels.
- **The review page read the clock during prerender.** It now calls `connection()` first.
- **Imported or erased guests broke the "every confirmed guest can sign in" invariant.** Upcoming imported guests now get sign-ins; erased guests and history are excluded by design.
- **No production bootstrap existed** (the only seed made demo data). Added `setup:production`.
- **No way to set who holds a cash box.** See the overrides table.

## Consequences

- **Migration `20261130090000_production`** (the insights migration is now FROZEN):
  - `RateLimitBucket`;
  - `Booking.importBatchId`, `originalRef` and `importedHistory`;
  - 11 indexes.
- **New env:**
  - `FILE_URL_SECRET`, `APP_ORIGINS`;
  - `BUSINESS_*`, `GRIEVANCE_OFFICER_*`, `ID_RETENTION_DAYS`;
  - `SENTRY_*`;
  - test-only: `AUTH_MODE`, `LOCAL_*`, `EMAIL_OUTBOX_DIR`, `NEXT_DIST_DIR`;
  - backup secrets, in GitHub only.
- **New jobs:** `privacy` (daily), `weekly-export` (Mondays), `imports` (every minute).
- **Tests:** 648 unit and integration tests (was 608), including `security`, `imports`, `reliability` and `setup-production`; the e2e journey; the load benchmark (`npm run test:load`).

## Remaining risks before go-live

The full list, with owners and order, is in the delivery note. In short:

1. **The legal texts are drafts.** Privacy, Terms, Refund and the consent wording need a lawyer.
   - The DPDP Rules' main obligations apply from 13 May 2027. The flows are ready ahead of that, but **children's data** (guests under 18 named at pre-arrival) needs the counsel's view on verifiable parental consent.
   - A **breach-response runbook** (72-hour notice to the Board) still has to be written.
2. **The GST profile is still a draft.** Invoices can't be tax invoices until the CA approves rates and HSN/SAC codes.
3. **Placeholder prices and policies.** The cancellation policy is still PROPOSED, so every cancellation goes to the Manager.
4. **SMS OTP needs DLT registration**, which takes 1–2 weeks. Until then, guests can't verify their phone on the website.
5. **RLS cost on large aggregates.** The policies call a SECURITY DEFINER function per row. Today's screens are within budget at five years' volume (dashboard 0.8 s), but more years or properties will slow the aggregate reports. The fix is to rewrite the policies to evaluate membership once per query (`(SELECT …)` initplans); planned, not done.
6. **Imported history has no money.** Reports before go-live show stays and guests, not revenue. Revenue for those periods is in the old books.
7. **Single person on call.** Alerts go to the Owner's and Manager's phones. Decide who answers a 2 am "paid but not confirmed" alert.
8. **The e2e journey uses a fake Razorpay and local sign-in.** The real gateway, Supabase phone OTP and Resend delivery are only proven by the staging run in DEPLOY §11.
9. **Vercel Cron Jobs are being moved to "Schedules" by Vercel.** Watch for the migration notice; the endpoints don't change.
