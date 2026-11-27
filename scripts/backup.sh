#!/usr/bin/env bash
# Nightly logical backup of the FarmFete database: pg_dump (custom format) → gpg AES-256 → S3-compatible bucket.
# Needs: BACKUP_DATABASE_URL (Supabase *direct* connection, port 5432, a read-only backup role is fine),
#        BACKUP_PASSPHRASE, and for upload BACKUP_S3_URI (s3://bucket/prefix) + AWS_* credentials
#        (+ BACKUP_S3_ENDPOINT for Cloudflare R2 / other S3-compatible stores).
# Usage: scripts/backup.sh [output-dir]      (without BACKUP_S3_URI it only writes the local file)
set -euo pipefail
: "${BACKUP_DATABASE_URL:?set BACKUP_DATABASE_URL}" "${BACKUP_PASSPHRASE:?set BACKUP_PASSPHRASE}"
out_dir="${1:-./backups}"
mkdir -p "$out_dir"
stamp="$(date -u +%Y-%m-%dT%H%MZ)"
file="$out_dir/farmfete-$stamp.dump.gpg"

# Schema + data of the app (public tables, app.* functions and triggers). Storage files are
# backed up separately (see docs/RESTORE.md); ID documents are deliberately NOT copied off-site.
pg_dump "$BACKUP_DATABASE_URL" --format=custom --compress=9 --no-owner --no-privileges \
  --schema=public --schema=app \
  | gpg --batch --yes --symmetric --cipher-algo AES256 --passphrase-fd 3 --output "$file" 3<<<"$BACKUP_PASSPHRASE"

# Supabase logins (auth.users / auth.identities), data only, so staff and guests keep their
# accounts after a restore into a fresh project. Optional: needs a role that can read auth.
if [ "${BACKUP_AUTH:-0}" = "1" ]; then
  pg_dump "$BACKUP_DATABASE_URL" --format=custom --data-only --no-owner --no-privileges --table=auth.users --table=auth.identities \
    | gpg --batch --yes --symmetric --cipher-algo AES256 --passphrase-fd 3 --output "${file%.dump.gpg}.auth.dump.gpg" 3<<<"$BACKUP_PASSPHRASE"
  echo "wrote ${file%.dump.gpg}.auth.dump.gpg"
fi

bytes=$(stat -c %s "$file" 2>/dev/null || stat -f %z "$file")
[ "$bytes" -gt 10000 ] || { echo "backup suspiciously small ($bytes bytes)" >&2; exit 1; }
sha256sum "$file" > "$file.sha256" 2>/dev/null || shasum -a 256 "$file" > "$file.sha256"
echo "wrote $file ($bytes bytes)"

if [ -n "${BACKUP_S3_URI:-}" ]; then
  endpoint=(); [ -n "${BACKUP_S3_ENDPOINT:-}" ] && endpoint=(--endpoint-url "$BACKUP_S3_ENDPOINT")
  aws s3 cp "${endpoint[@]}" "$file" "$BACKUP_S3_URI/$(basename "$file")"
  aws s3 cp "${endpoint[@]}" "$file.sha256" "$BACKUP_S3_URI/$(basename "$file").sha256"
  [ -f "${file%.dump.gpg}.auth.dump.gpg" ] && aws s3 cp "${endpoint[@]}" "${file%.dump.gpg}.auth.dump.gpg" "$BACKUP_S3_URI/"
  echo "uploaded to $BACKUP_S3_URI"
fi
