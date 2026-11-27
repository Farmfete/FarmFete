#!/usr/bin/env bash
# Restore a FarmFete backup into an EMPTY database (a new Supabase project, a branch, or local Postgres).
# Usage: BACKUP_PASSPHRASE=… scripts/restore.sh <backup.dump.gpg | s3://…> <target-database-url>
# Logins (the optional *.auth.dump.gpg) are restored separately: see docs/RESTORE.md.
# Refuses to run against a database that already has FarmFete tables.
set -euo pipefail
src="${1:?backup file or s3 uri}"; target="${2:?target database url}"
: "${BACKUP_PASSPHRASE:?set BACKUP_PASSPHRASE}"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT

if [[ "$src" == s3://* ]]; then
  endpoint=(); [ -n "${BACKUP_S3_ENDPOINT:-}" ] && endpoint=(--endpoint-url "$BACKUP_S3_ENDPOINT")
  aws s3 cp "${endpoint[@]}" "$src" "$work/b.gpg"
  aws s3 cp "${endpoint[@]}" "$src.sha256" "$work/b.sha256" && (cd "$work" && [ "$(cut -d' ' -f1 b.sha256)" = "$(sha256sum b.gpg | cut -d' ' -f1)" ]) || { echo "checksum mismatch" >&2; exit 1; }
  src="$work/b.gpg"
fi

existing=$(psql "$target" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='Booking'")
[ "$existing" = "0" ] || { echo "target already has FarmFete tables — restore into an empty database" >&2; exit 1; }

gpg --batch --quiet --decrypt --passphrase-fd 3 --output "$work/b.dump" "$src" 3<<<"$BACKUP_PASSPHRASE"
args=(--no-owner --no-privileges --exit-on-error --single-transaction)
# the app's Postgres roles (cluster-wide; already there on a server that ran the migrations)
psql "$target" -v ON_ERROR_STOP=1 -qc "DO \$\$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['ff_owner','ff_manager','ff_custom','ff_caretaker','ff_kitchen','ff_guest','ff_anon'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT NOBYPASSRLS', r); END IF;
    EXECUTE format('GRANT %I TO %I', r, current_user);
  END LOOP; END \$\$"
# extensions aren't part of a schema dump; the app needs these (in public, as the migrations create them)
psql "$target" -v ON_ERROR_STOP=1 -qc 'CREATE EXTENSION IF NOT EXISTS citext; CREATE EXTENSION IF NOT EXISTS btree_gist; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS pgcrypto;'
# every database already has a "public" schema: skip creating it
pg_restore --list "$work/b.dump" | grep -v -E '^[0-9]+; [0-9]+ [0-9]+ SCHEMA - public ' > "$work/list"
pg_restore "${args[@]}" --use-list="$work/list" --dbname="$target" "$work/b.dump"
psql "$target" -v ON_ERROR_STOP=1 -qc "GRANT USAGE ON SCHEMA public, app TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon"
# re-apply grants and RLS (they're in the migrations, not the data)
PGOPTIONS="-c client_min_messages=warning" psql "$target" -v ON_ERROR_STOP=1 -q -f "$(dirname "$0")/../prisma/sql/rls.generated.sql"
psql "$target" -tAc "SELECT 'bookings: ' || count(*) FROM \"Booking\" UNION ALL SELECT 'journal lines: ' || count(*) FROM \"JournalLine\" UNION ALL SELECT 'trial balance difference (paise): ' || coalesce(sum(\"debitPaise\") - sum(\"creditPaise\"), 0) FROM \"JournalLine\""
echo "restored. Next: point DATABASE_URL at it, run npm run db:migrate (no-op if current), check /api/health."
