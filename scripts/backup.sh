#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${PGSERVICE:?Set a PostgreSQL service for the backup operator}"
: "${PENDAR_BACKUP_DIR:?Set a mounted off-host backup directory}"
[[ -d "$PENDAR_BACKUP_DIR" && -w "$PENDAR_BACKUP_DIR" ]]
target="$PENDAR_BACKUP_DIR/pendar-$(date -u +%Y%m%dT%H%M%SZ).dump"
temp=$(mktemp "$PENDAR_BACKUP_DIR/.pendar-XXXXXX")
record() {
  psql -X -v ON_ERROR_STOP=1 -v status="$1" >/dev/null <<'SQL'
UPDATE pendar.settings SET backup_at = CASE WHEN :'status' = 'ok' THEN now() ELSE backup_at END, backup_status = :'status' WHERE id;
SQL
}
trap 'rm -f -- "$temp"; record failed || true' ERR
pg_dump --format=custom --file="$temp"
pg_restore --list "$temp" >/dev/null
mv -- "$temp" "$target"
record ok
trap - ERR
printf '%s\n' "$target"
