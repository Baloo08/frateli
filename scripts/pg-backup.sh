#!/bin/sh
set -eu

if [ -z "${DATABASE_URL_READONLY:-}" ]; then
  echo "[pg-backup] ERROR: DATABASE_URL_READONLY is required" >&2
  exit 1
fi

if [ -z "${R2_BACKUP_BUCKET:-}" ] || [ -z "${S3_ENDPOINT:-}" ]; then
  echo "[pg-backup] ERROR: R2_BACKUP_BUCKET and S3_ENDPOINT are required" >&2
  exit 1
fi

TIMESTAMP=$(date -u +"%Y-%m-%dT%H-%M-%SZ")
DUMP_FILE="/tmp/frateli_pg_${TIMESTAMP}.dump"

export AWS_ACCESS_KEY_ID="${AWS_ACCESS_KEY_ID:-${S3_ACCESS_KEY_ID:-}}"
export AWS_SECRET_ACCESS_KEY="${AWS_SECRET_ACCESS_KEY:-${S3_SECRET_ACCESS_KEY:-}}"
export AWS_DEFAULT_REGION="auto"

pg_dump --format=custom --compress=9 --no-owner --no-acl \
  "$DATABASE_URL_READONLY" -f "$DUMP_FILE"

aws s3 cp "$DUMP_FILE" \
  "s3://${R2_BACKUP_BUCKET}/postgres/${DUMP_FILE##*/}" \
  --endpoint-url "${S3_ENDPOINT}"

rm -f "$DUMP_FILE"
