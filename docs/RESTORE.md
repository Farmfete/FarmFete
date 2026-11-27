# Backups and restore

FarmFete keeps three independent copies of its data.

| Copy | What | Where | Kept | Restores in |
|---|---|---|---|---|
| Supabase daily backups (Pro) plus point-in-time recovery (PITR add-on, recommended) | the whole database | Supabase, Mumbai | 7 days (PITR: to the second) | minutes, from the Supabase dashboard |
| Nightly encrypted dump (`.github/workflows/backup.yml` → `scripts/backup.sh`) | app tables and functions, plus logins | your S3 / R2 bucket in India | set a bucket lifecycle rule: 35 nightly, 12 monthly | about 5 minutes (drill below) |
| Weekly Excel workbook, emailed to the Owner on Monday mornings | bookings, clients, queries, payments, expenses, journal, trial balance, P&L | the Owner's inbox | for ever | not a restore; it's for reading and for re-import |

Storage files (photos, bills) are in Supabase Storage, which is not part of the database backups.
- **Public website photos:** keep the originals in Google Drive.
- **Bills:** a weekly `supabase storage cp` of the `private/bills` prefix (DEPLOY.md §9) is the copy.
- **ID documents:** never copied off-site, on purpose. They are deleted 90 days after check-out, and a copy would outlive that promise.

## The nightly dump

- **Format and encryption:** the dump is `pg_dump --format=custom` of the `public` and `app` schemas, encrypted with GPG AES-256 using `BACKUP_PASSPHRASE`. A SHA-256 checksum is stored next to it.
- **Logins:** with `BACKUP_AUTH=1`, Supabase logins (`auth.users`, `auth.identities`) go to a separate data-only file.
- **Restore drill:** every Sunday the workflow restores the fresh dump into a throwaway Postgres 17. It fails unless the trial balance comes out at exactly zero difference.

**Keep the passphrase in two places, outside GitHub**: the Owner's password manager and a sealed paper copy. Without it the backups can't be opened.

### Secrets for the workflow (GitHub → Settings → Environments → production)

| Secret | Value |
|---|---|
| `BACKUP_DATABASE_URL` | Supabase **direct** connection string (port 5432, not the pooler). Use a dedicated read-only role, see below. |
| `BACKUP_PASSPHRASE` | `openssl rand -base64 48` |
| `BACKUP_S3_URI` | `s3://farmfete-backups/prod` |
| `BACKUP_S3_ENDPOINT` | Only for R2 or another S3-compatible store, e.g. `https://<account>.r2.cloudflarestorage.com`. |
| `BACKUP_AWS_ACCESS_KEY_ID`, `BACKUP_AWS_SECRET_ACCESS_KEY` | A key that can only `PutObject` and `GetObject` on that bucket. It must not have delete rights. |

To create the read-only backup role, run this in the Supabase SQL editor:

```sql
CREATE ROLE ff_backup LOGIN PASSWORD '<long random>' BYPASSRLS;
GRANT USAGE ON SCHEMA public, app, auth TO ff_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public, app TO ff_backup;
GRANT SELECT ON auth.users, auth.identities TO ff_backup;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO ff_backup;
```

Turn on bucket versioning and object lock (or an R2 retention rule). Then a leaked key can't erase the history.

## Which restore do I need?

- **Someone deleted or changed rows by mistake, in the last 7 days.** Use Supabase PITR: Dashboard → Database → Backups → Point in time. Restore to a time just before the mistake. This restores the *whole* project, so tell staff to stop entering data first. Note what was entered after that time, and re-enter it.
- **Supabase project lost, or the account is locked out.** Use the nightly dump into a new project. Follow the steps below.
- **You only want to look at old data.** Restore the dump into a local or branch database. Never restore it over production.

## Restoring the nightly dump into a new Supabase project

Practised on the seed data, a restore takes about 3 seconds. It is printed at the end of `scripts/restore.sh`. Expect a few minutes for five years of real data.

1. **Create the project.** Create a Supabase project in **Mumbai (ap-south-1)**, then apply the migrations to create the roles and functions: `DATABASE_URL=<direct url> npx prisma migrate deploy`.
2. **Empty the app tables.** Run this in the SQL editor:
   `DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA app CASCADE;`
   The restore script refuses to write over existing FarmFete tables.
3. **Restore.** Run:
   ```bash
   BACKUP_PASSPHRASE='…' scripts/restore.sh s3://farmfete-backups/prod/farmfete-<date>.dump.gpg '<direct url>'
   ```
   The script does the following:
   - checks the checksum and decrypts the dump;
   - creates the extensions and app roles if they are missing;
   - restores in a single transaction, so a failure leaves nothing half-done;
   - re-applies the grants and RLS policies;
   - prints booking and journal counts, and the trial-balance difference (must be 0).
4. **Restore logins**, if you have the `.auth.dump.gpg` file:
   ```bash
   gpg -d farmfete-<date>.auth.dump.gpg > auth.dump
   pg_restore --data-only --disable-triggers -d '<direct url>' auth.dump
   ```
   If you don't have it, invite staff again (Admin → People). Guests just sign in again with OTP. Their bookings are matched by phone number.
5. **Point the app at the new database.**
   - In Vercel production, set `DATABASE_URL`, `DIRECT_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`, then redeploy.
   - Create the `media` (public) and `private` storage buckets with their policies (DEPLOY.md §4). Re-upload the website photos.
6. **Check the app.**
   - `/api/health` returns `{"ok":true,"db":"ok"}`.
   - Admin → Reports → Trial balance balances.
   - Today's arrivals show for the caretaker.
   - A ₹1 test booking on the website reaches CONFIRMED.
7. **Reconcile with Razorpay.**
   - Payments made between the backup time and now aren't in the restored database.
   - Run `/api/cron/payments-reconcile`, which re-records them from Razorpay for open orders.
   - Compare the Razorpay dashboard's captured payments since the backup time against Admin → Payments. Enter any that are missing (cash and UPI taken at the farm too).

## Local practice

```bash
set -a; . ./.env; set +a
BACKUP_DATABASE_URL="$DIRECT_URL" BACKUP_PASSPHRASE=practice scripts/backup.sh /tmp/bk
psql "${DIRECT_URL%/*}/postgres" -c "CREATE DATABASE ff_restore_test"
BACKUP_PASSPHRASE=practice scripts/restore.sh /tmp/bk/*.dump.gpg "${DIRECT_URL%/*}/ff_restore_test"
```
