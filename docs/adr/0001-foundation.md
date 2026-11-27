# ADR 0001 — Foundation build: where it deviates from PLAN.md v2

Date: 18 Nov 2026 · Status: accepted (review welcome)

| Topic | PLAN.md v2 | Built | Why |
|---|---|---|---|
| Identity | Custom `StaffSession`, `GuestSession`, `OtpChallenge` tables | **Supabase Auth** owns passwords, OTP and sessions. Those three tables are gone. `User.id` = `auth.users.id`; `Contact.authUserId` links a guest to their login | You chose Supabase; duplicating its session store would be two sources of truth |
| `propertyId` | Org-level tables (contacts, ledger, vendors, payroll) had no `propertyId` | **Every tenant table has `propertyId`**: required on property-scoped tables (75), an optional dimension on org/entity-level tables (46, null = shared). Exempt: `LegalEntity`, `Property`, `Role`, `Membership` (they define tenancy itself) | Your foundation brief asked for it on all tenant tables; the optional form keeps shared guests, books and costs possible |
| Booking code | `FF-26-00042` | **`FF-YYMM-###`** per property per month (creation month, IST); widens past 999 instead of wrapping | Your brief |
| Prisma | "current major" | **7.10.1 pinned**. npm `latest` currently points at an 8.0 release candidate | Stability |
| Roles | Editable roles | System roles seeded from `src/lib/access/catalogue.ts`; each base role has a **database ceiling** (Postgres role + grants). A custom role can narrow but never exceed its base role | Lets the database enforce limits that survive role edits |
| "Amounts" for Kitchen | — | Any column named `*Paise` / `*PaiseMilli`. Kitchen's Postgres role has **no SELECT on any of them**, including on its own expense entries (it can enter an amount but not read amounts back) | Strict reading of "Kitchen cannot read amounts"; can be relaxed for own entries later |
| Data API | — | Supabase `anon`/`authenticated` roles have **no grants** on app tables and `public` isn't exposed over the Data API. All data goes through the server guard | One enforcement path |

## How access control is enforced (two layers, one source)

1. `src/lib/access/catalogue.ts` declares permissions, role permission sets and a per-table policy.
2. **App layer:** `guard()` / `defineOp()` check permissions in TypeScript (deny by default) for every page, action and route. `tests/unit/guard-coverage.test.ts` fails the build if a page, route or server action doesn't go through it.
3. **Database layer:** `tools/gen-rls.ts` generates GRANTs and RLS policies from the same catalogue. Each guarded request runs in a transaction that does `SET LOCAL ROLE ff_<role>` and sets `request.jwt.claims` (the Supabase convention), so a bug in a query cannot read past the policy. Policies call `app.has_any_perm()`, which reads the same `Role.permissions` the guard reads.

## Known limits of this foundation
- No booking/payment/refund flows yet (R1 steps 2–4). `onBookingCreated()` / `ensureGuestLogin()` is the hook those flows will call.
- Owner/admin MFA (TOTP) isn't enforced yet; Supabase supports it. Turning it on is an R1 hardening item.
- Staff PINs (A2) are in the schema (`Membership.pinHash`) but there's no PIN unlock screen yet.
- The posting engine (journals from receipts) runs as the seed's system role today. Managers verifying receipts in R1 will need a SECURITY DEFINER posting function, because only `books.manage` may write the ledger.
