#!/usr/bin/env bash
# Deploy the scheduler worker (landbark-pos-cron)
#
# Separate from the site worker on purpose: this one only fires HTTPS requests on a
# schedule, so it is redeployed solely when workers/cron changes — adding a job to
# JOBS in src/index.ts means nothing until the matching cron is in its wrangler.jsonc
# AND this has run, because Cloudflare reads the schedule from the deployed worker.
#
# Same keychain token as the site worker: without it wrangler falls back to the OAuth
# login on this Mac (joodfangkhem, the JFK account) and dies with
# "Authentication error [code: 10000]".
set -euo pipefail

cd "$(dirname "$0")/../workers/cron"

if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then
  CLOUDFLARE_API_TOKEN=$(security find-generic-password -s cloudflare-armmani -w 2>/dev/null || true)
  export CLOUDFLARE_API_TOKEN
fi

if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then
  echo "ไม่พบ Cloudflare token ใน keychain (service: cloudflare-armmani)" >&2
  exit 1
fi

echo "Deploying landbark-pos-cron (account arm.maniii)..."
exec npx wrangler deploy
