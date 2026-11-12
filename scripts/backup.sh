#!/bin/bash
# Backs up the compose Postgres database and the S3 bucket into backups/<timestamp>/.
# Restore: pg_restore --clean --if-exists -d <db> db.dump, then rclone copy s3/ back to the bucket.
# Override STORAGE_* to back up another bucket (e.g. Cloudflare R2).
set -euo pipefail

cd "$(dirname "$0")/.." || exit 1

out="backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$out"

docker compose exec -T postgres pg_dump -U woolywonders -Fc woolywonders >"$out/db.dump"

# Shares garage's network namespace so localhost:3900 reaches the S3 API.
docker run --rm \
  --network "container:$(docker compose ps -q garage)" \
  -v "$PWD/$out:/out" \
  -e RCLONE_S3_PROVIDER=Other \
  -e RCLONE_S3_REGION=auto \
  -e RCLONE_S3_ENDPOINT="${STORAGE_ENDPOINT:-http://localhost:3900}" \
  -e RCLONE_S3_ACCESS_KEY_ID="${STORAGE_ACCESS_KEY_ID:-GK000000000000000000000000}" \
  -e RCLONE_S3_SECRET_ACCESS_KEY="${STORAGE_SECRET_ACCESS_KEY:-0000000000000000000000000000000000000000000000000000000000000000}" \
  rclone/rclone:1.68.2 copy ":s3:${STORAGE_BUCKET:-woolywonders}" /out/s3

echo "Backup written to $out"
