# Deploying FarmFete Stay CRM

Production runs on **Vercel (Mumbai, `bom1`)** and **Supabase (Mumbai, `ap-south-1`)**, so guests' data stays in India and every database round trip stays inside the same city. The other services:

- **Resend** sends email.
- **Razorpay** takes payments.
- **Sentry** reports errors.
- **GitHub Actions** runs the encrypted nightly backups.
- **An uptime monitor** watches the booking page.

There are two copies of everything:

| | Staging | Production |
|---|---|---|
| Git branch | `staging` | `main` |
| Vercel | Preview deployments of `staging`, at `staging.farmfete.in` (password-protected) | Production deployment, at `farmfete.in` and `www.farmfete.in` |
| Supabase project | `farmfete-staging` (Mumbai) | `farmfete-prod` (Mumbai, Pro plan) |
| Razorpay | **Test** keys (`rzp_test_…`) | **Live** keys (`rzp_live_…`) |
| Email | Resend, `mail.farmfete.in`, only to the team (test guest addresses) | Resend, `mail.farmfete.in` |
| Data | Go-live setup + made-up test bookings | Go-live setup + your imported data |

**The app checks this itself** (`src/lib/env-check.ts`, run at boot):

- Production refuses to start with test keys, a missing secret, or any test-only switch.
- Staging refuses to start with live keys.

So a mistake in the environment variables shows up as a failed deployment, not a wrong payment.

Replace `farmfete.in` everywhere below with your real domain.

---

## 1. Accounts and plans

| Service | Plan | Why |
|---|---|---|
| Vercel | **Pro** | Several jobs run every minute (holds, notifications, imports). The Hobby plan only allows daily cron jobs. Pro also gives function logs and deployment protection for staging. |
| Supabase | **Pro** for production (staging can be Free) | Pro gives daily backups and no pausing. Add **point-in-time recovery** if you can (DEPLOY §9). Choose Mumbai for both projects. |
| Razorpay | Business account, KYC done | Live mode needs the KYC approved and a settlement bank account. |
| Resend | Free tier covers ~3,000 emails/month; Pro if you'll send more | Confirmations, receipts, reminders, the Owner's reports. |
| SMS for guest OTP | Twilio, MessageBird, Vonage or Textlocal (Supabase supports these) | India requires **DLT registration** of your sender ID and OTP template before Indian numbers receive SMS. Start this early; it can take 1–2 weeks. |
| Sentry | Developer (free) | Error alerts by email. |
| Uptime monitor | Better Stack, UptimeRobot or similar (free tier) | 1-minute checks with SMS or phone alerts. |
| S3-compatible storage in India | AWS S3 `ap-south-1` or Cloudflare R2 | The nightly backup copies (§9). |
| GitHub | Private repository | Code, CI (`.github/workflows/ci.yml`), backups. |

---

## 2. Secrets: generate once per environment

Use a different value for each environment. Store them in your password manager first, then paste them into Vercel.

```bash
openssl rand -base64 32   # CRON_SECRET
openssl rand -base64 32   # NOTIFY_SIGNING_SECRET
openssl rand -base64 32   # REVIEW_LINK_SECRET
openssl rand -base64 32   # FILE_URL_SECRET
openssl rand -base64 48   # BACKUP_PASSPHRASE (GitHub only; also on paper, see docs/RESTORE.md)
```

---

## 3. Supabase (repeat for staging and production)

1. **Create the project.** Region **South Asia (Mumbai)**. Save the database password in your password manager.
2. **Settings → Database:**
   - Copy the **connection pooler** string (Transaction mode, port 6543) for `DATABASE_URL`.
   - Copy the **direct connection** (port 5432) for `DIRECT_URL`.
   - Turn on **SSL enforcement**.
3. **Apply the migrations** from your laptop, using the direct connection:
   ```bash
   DATABASE_URL="<direct url>" npx prisma migrate deploy
   ```
   This creates every table, the RLS policies, the app's Postgres roles and the database checks.
4. **Authentication → URL configuration:**
   - Site URL: `https://farmfete.in` (staging: `https://staging.farmfete.in`).
   - Redirect URLs: `https://farmfete.in/auth/confirm`.
5. **Authentication → Providers:**
   - **Email** on, **"Allow new users to sign up" off**. Staff accounts are invite-only. Guests get theirs when they book.
   - **Phone** on, with your SMS provider and its DLT-approved sender ID and template, e.g. `Your FarmFete code is {{ .Code }}`.
6. **Authentication → Rate limits:** keep the defaults or lower them. The app has its own limits too (docs/SECURITY.md).
7. **Authentication → Emails (SMTP):** use Resend's SMTP, so invitations come from `mail.farmfete.in` instead of Supabase's shared sender.
8. **Storage:** create two buckets.
   - `media`, **public**: website photos.
   - `private`, **private**: ID documents, bills, incident and review photos.
   - Add **no policies** to `private`. Only the server, with the service role key, reads it, and visitors get 60-second signed links.
9. **Go-live setup** (production; staging the same way, with your own email):
   ```bash
   DIRECT_URL="<direct url>" NEXT_PUBLIC_SUPABASE_URL="https://<ref>.supabase.co" SUPABASE_SERVICE_ROLE_KEY="<service role key>" \
   NEXT_PUBLIC_SITE_URL="https://farmfete.in" OWNER_EMAIL="you@yourdomain" OWNER_NAME="Your Name" \
   npm run setup:production
   ```
   - **What it creates:**
     - the organisation, legal entity, property and the four homes;
     - the staff roles, chart of accounts, meal plans and add-ons;
     - the website copy and settings;
     - an invitation email to you.
   - **Everything is a placeholder** you edit in Admin, so check prices, GST, address and policies before launch.
   - **No guests, bookings or money are created.**
   - Never run `npm run db:seed` on staging or production: it creates demo guests and bookings.

---

## 4. Vercel

1. **Import the GitHub repository** as a new project (framework: Next.js). `vercel.json` already pins functions to **`bom1` (Mumbai)** and lists the scheduled jobs.
2. **Settings → Environment Variables.** Set every variable in `.env.example`, using the table below. Mark secrets as **Sensitive**.

| Variable | Production | Preview (staging) |
|---|---|---|
| `DATABASE_URL`, `DIRECT_URL` | prod pooler / direct | staging pooler / direct |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | prod project | staging project |
| `NEXT_PUBLIC_SITE_URL` | `https://farmfete.in` | `https://staging.farmfete.in` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | **live** | **test** |
| `RAZORPAY_WEBHOOK_SECRET` | live webhook's secret (§6) | test webhook's secret |
| `CRON_SECRET`, `NOTIFY_SIGNING_SECRET`, `REVIEW_LINK_SECRET`, `FILE_URL_SECRET` | generated (§2) | generated, different |
| `RESEND_API_KEY`, `EMAIL_FROM` | `FarmFete <stay@mail.farmfete.in>` | same domain, staging key |
| `BUSINESS_*`, `GRIEVANCE_OFFICER_*` | your legal details (shown on Privacy, Terms, Refund pages) | same |
| `ID_RETENTION_DAYS` | `90` | `90` |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_ENVIRONMENT` | DSN, `production` | same DSN, `staging` |
| WhatsApp / push / GA4 / Pixel variables | as in `.env.example`, when you use them | usually off |
| **Never set** `AUTH_MODE`, `LOCAL_*`, `EMAIL_OUTBOX_DIR`, `RAZORPAY_API_BASE`, `NEXT_DIST_DIR` | the app refuses to start if any is set | same |

3. **Settings → Git:** production branch `main`. Assign the preview domain `staging.farmfete.in` to the `staging` branch.
4. **Settings → Deployment Protection:** turn on **Vercel Authentication** (or Password Protection) for previews, so staging isn't public.
5. **Settings → Cron Jobs:** after the first production deploy, check that the jobs from `vercel.json` are listed.
   - Each job calls `/api/cron/<job>` with `Authorization: Bearer $CRON_SECRET`; Vercel adds the header itself when `CRON_SECRET` is set.
   - Cron jobs run on production only, never on previews. Staging jobs can be triggered by hand with `curl -H "authorization: Bearer $CRON_SECRET" https://staging.farmfete.in/api/cron/<job>`.

| Job | Schedule (UTC) | Does |
|---|---|---|
| `release-holds` | every minute | frees unpaid holds after 15 minutes |
| `notify-dispatch`, `notify-send` | every minute | turns events into messages, then sends them |
| `imports` | every minute | runs data imports the Owner approved |
| `payments-reconcile` | every 5 min | asks Razorpay about orders and payment links whose webhook didn't arrive; alerts on paid-but-not-confirmed |
| `notify-escalate`, `crm` | every 5 min | unacknowledged alerts, query follow-ups |
| `calendar-sync` | every 15 min | OTA calendars (iCal) |
| `books`, `owner-report` | hourly | revenue recognition; the monthly owner report (sent on the 2nd) |
| `weekly-export` | hourly on Mondays | the Owner's weekly Excel workbook (sent once, after 7 am IST) |
| `pre-arrival`, `guest-journey`, `marketing`, `notify-digest` | daily | pre-arrival forms, balance links, review requests, daily digest |
| `privacy` | daily, 3 am IST | deletes ID documents 90 days after check-out; prunes rate-limit counters |

---

## 5. Domain and email DNS

### Website

In Vercel → **Domains**, add `farmfete.in` and `www.farmfete.in`, choose one to redirect to the other, and add `staging.farmfete.in` for the `staging` branch. Then at your DNS host add exactly the records Vercel shows: usually an `A` record for the apex and `CNAME cname.vercel-dns.com` for `www` and `staging`. HTTPS certificates are automatic.

### Email (Resend): SPF, DKIM, DMARC

Send from a **subdomain** (`mail.farmfete.in`), so the reputation of your main domain and any existing Google Workspace or Zoho mailboxes is untouched.

1. **Add the domain.** Resend → **Domains → Add domain** → `mail.farmfete.in` (region: the closest offered).
2. **Add exactly the records Resend shows** on the domain's **Records** tab. Copy and paste them; don't type. Typically:

| Purpose | Type | Name (at your DNS host) | Value |
|---|---|---|---|
| SPF (return path) | `MX` | `send.mail` | `feedback-smtp.<region>.amazonses.com`, priority 10 |
| SPF | `TXT` | `send.mail` | `v=spf1 include:amazonses.com ~all` |
| DKIM | `TXT` | `resend._domainkey.mail` | the long `p=…` key Resend gives you |

   - Domains created recently may be given **CNAME** records instead of these TXT/MX records. Add whatever the Records tab lists.
   - Many DNS hosts want only the part before your domain in "Name" (`send.mail`, not `send.mail.farmfete.in`).

3. **Click Verify** in Resend. It usually takes minutes, and up to 72 hours.
4. **Add DMARC** for the subdomain (and the root, if it has none yet). Start with monitoring, then tighten after two clean weeks of reports:

| Type | Name | Value |
|---|---|---|
| `TXT` | `_dmarc.mail` | `v=DMARC1; p=none; rua=mailto:dmarc@farmfete.in; adkim=s; aspf=r; pct=100` |

   Then move to `p=quarantine`, and later `p=reject`.

5. **Set the sender:**
   - `EMAIL_FROM="FarmFete <stay@mail.farmfete.in>"`.
   - Use Resend's SMTP for Supabase Auth emails (§3.7).
   - Set a reply-to inbox that someone reads.
6. **Test** by sending a confirmation to a Gmail address and checking "Show original": SPF, DKIM and DMARC must all say **PASS**.

---

## 6. Razorpay

**Test first, on staging:**

1. Razorpay dashboard, **Test mode** → Settings → API keys → generate. Put them in the staging variables.
2. Settings → **Webhooks → Add**:
   - URL `https://staging.farmfete.in/api/webhooks/razorpay`, with a strong secret (→ `RAZORPAY_WEBHOOK_SECRET`).
   - Events: `payment.captured`, `payment.failed`, `order.paid`, `payment_link.paid`, `payment_link.expired`, `payment_link.cancelled`, `refund.processed`, `refund.failed`.
3. Make a test booking with a test card or UPI (`success@razorpay`). It must reach **Confirmed**, and the guest must get the confirmation and receipt emails.

**Then live, on production:**

1. Switch to **Live mode** (KYC approved), generate live keys and put them in the production variables.
2. Add the same webhook with `https://farmfete.in/api/webhooks/razorpay` and a **new** secret.
3. Settings → **Payment methods:** UPI, cards, netbanking. Set the settlement schedule, and the bank account matching **Admin → Accounts → HDFC Bank** (or rename that account).
4. Make one real **₹1-level booking** of your own (use a test unit or a 100% promo, then refund it from Admin). Check:
   - confirmed;
   - receipt emailed;
   - the refund reaches Razorpay and shows as processed;
   - **Admin → Payments** matches the Razorpay dashboard.

**How webhooks are handled:**

- The app verifies each webhook's HMAC-SHA256 signature in constant time.
- It records each event id once, so retries and duplicates change nothing.
- Missed webhooks are recovered by `payments-reconcile` every 5 minutes.

---

## 7. Error monitoring (Sentry)

1. **Create a project** in Sentry: platform Next.js, data region EU or US.
2. **Copy the DSN** into `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN`. Set `SENTRY_ENVIRONMENT` per environment.
3. **Set up alerts:**
   - new issue → email the Owner;
   - more than 10 events in 5 minutes → email and phone.

What gets reported:

- **Server and browser errors.** The browser SDK loads only after the page is idle, so it never slows the public site.
- **No personal data.** Cookies, request bodies, query strings and user data are removed before sending, and phone numbers and emails in messages are masked (`src/lib/observability.ts`).
- **Release tagging.** Each deployment's errors are tagged with its git commit.

---

## 8. Uptime monitoring

Create these monitors (1-minute interval, alerts to the Owner's and Manager's phones):

| Monitor | URL | Check |
|---|---|---|
| App and database | `https://farmfete.in/api/health` | HTTP 200 and body contains `"db":"ok"` (returns 503 when the database is unreachable) |
| Booking page | `https://farmfete.in/book` | HTTP 200 and body contains `Book your stay` |
| Home page | `https://farmfete.in/` | HTTP 200 |
| Webhook endpoint reachable | `https://farmfete.in/api/webhooks/razorpay` (GET) | HTTP 405 (method not allowed means the route is up) |

Also set up:

- a **status page** if your monitor offers one;
- **SSL-expiry and domain-expiry alerts**.

---

## 9. Backups

The full procedure is in **[docs/RESTORE.md](docs/RESTORE.md)**. In short:

1. **Supabase's own backups.** Supabase Pro takes a daily backup. Add **Point-in-Time Recovery** for to-the-second restores.
2. **Nightly encrypted dump to your own bucket.** `.github/workflows/backup.yml` runs at 02:00 IST. Configure its secrets in GitHub → Settings → Environments → `production` (RESTORE.md lists them). Run it once by hand: Actions → backup → Run workflow.
3. **Weekly restore drill.** Every Sunday the workflow restores the dump into a throwaway database. It fails unless the books balance, and GitHub emails you if a run fails.
4. **Weekly Excel copy.** Every Monday the Owner gets the Excel workbook by email.
5. **Storage files.** Website photos: keep the originals. Bills: a weekly copy, `npx supabase storage cp -r ss:///private/bills ./bills-<date> --experimental`, kept with the backups. ID documents are deliberately not copied off-site.

---

## 10. Bringing your existing data in

After setup, before opening bookings:

1. **Admin → Import data:** download the four templates. Fill them from your Excel / Google Sheets, or upload your own sheet; common column names are recognised.
2. **Import in this order:**
   1. **opening balances** (the trial balance from your accountant for the day before go-live);
   2. **clients**;
   3. **queries**;
   4. **bookings**.
3. **Every upload is a dry run first.** Check the preview line by line. Rows with errors or duplicates are skipped and listed, then **Import** writes the good rows in one go, all or nothing.
4. **Past stays** come in as history (calendar, clients, repeat-guest discounts) without touching the books. **Stays still to come** take their dates, show for the caretaker and kitchen, and carry any advance already paid.
5. **Don't count advances twice.** Leave guest advances for imported bookings out of the opening balances; the bookings import adds them.

---

## 11. Go-live checklist

Work through it on **staging** first, then on production.

**Content and rules (Admin)**

- [ ] Property: legal name, address, map pin, phone, WhatsApp, check-in and check-out times.
- [ ] GST: GSTIN, tax profile **approved by your CA**. The seeded one is a draft and is never used for invoices.
- [ ] Prices, meal plans, add-ons, child age bands. The seeded values are placeholders.
- [ ] Cancellation policy **approved**. Until then, every cancellation goes to the Manager.
- [ ] House rules, Privacy Policy, Terms and Refund pages reviewed **by a lawyer**. The texts are drafts.
- [ ] Website copy and real photos for each home. Illustrations are shown until you upload photos.
- [ ] Guest info: caretaker name, emergency numbers, what to carry, Wi-Fi.

**People**

- [ ] Invite the Manager, Caretaker and Kitchen (Admin → Staff). Each signs in on their own phone and installs the app ("Add to Home screen").
- [ ] Each turns on alerts on their phone (Alerts → "Alerts on this phone").
- [ ] Set the caretaker as custodian of "Cash at property" (Back office → Accounts → Chart).

**Integrations**

- [ ] Razorpay live keys and webhook; ₹1 real booking and refund (§6).
- [ ] Email passes SPF, DKIM and DMARC (§5); the confirmation lands in the inbox, not spam.
- [ ] Guest OTP SMS arrives on Jio, Airtel and Vi numbers (DLT).
- [ ] WhatsApp templates approved, if used.
- [ ] Sentry receives a test error (§7); the uptime monitors are green (§8).
- [ ] Backup workflow ran and the restore drill passed (§9).

**Data and dry run**

- [ ] Opening balances imported and **trial balance agrees with your accountant's**.
- [ ] Clients, queries and bookings imported; upcoming stays checked against your old sheet one by one.
- [ ] Staff walk through a stay on staging: website booking → kitchen → check-in and balance → check-out → review.
- [ ] OTA calendars (iCal) connected both ways. Block a night on each OTA and see it here, and the reverse.

**Launch**

- [ ] Point the domain at production; remove any "coming soon" page.
- [ ] Make the first real booking yourself.
- [ ] For the first week: check Admin → Payments against the Razorpay dashboard daily, and Sentry for new errors.

---

## 12. Releasing changes

1. **Work on a branch** and open a pull request. CI runs the schema, RLS and route-audit checks, types, lint, all tests, the production build, and the Playwright journey.
2. **Merge to `staging`.** The change deploys to staging, with its database migrations applied by hand:
   ```bash
   DATABASE_URL=<staging direct> npx prisma migrate deploy
   ```
3. **Check staging, then merge to `main`.** Apply the production migrations **before** the deploy finishes:
   ```bash
   DATABASE_URL=<prod direct> npx prisma migrate deploy
   ```
   Migrations are written to be additive, so the old code keeps working against the new schema during the switch.
4. **Rollback.** Vercel → Deployments → the previous production deployment → **Promote**. Migrations don't roll back automatically. If a migration itself was wrong, restore the database (docs/RESTORE.md) and redeploy the matching commit.

## 13. Where things are documented

| Topic | File |
|---|---|
| Restoring from backup | `docs/RESTORE.md` |
| Security layers, and the generated audit of every route and its guard | `docs/SECURITY.md` |
| Load test with five years of data | `docs/PERFORMANCE.md` (`npm run test:load`) |
| Lighthouse scores for public pages | `docs/LIGHTHOUSE.md` (`tools/lighthouse.sh`) |
| Decisions | `docs/adr/` (latest: ADR-0013, production readiness) |
| End-to-end journey | `tests/e2e/journey.spec.ts` (`npm run test:e2e`) |
