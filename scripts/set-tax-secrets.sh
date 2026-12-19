#!/usr/bin/env bash
# ตั้ง secret ของบอท Telegram ภาษีบน Cloudflare (ครั้งเดียวตอนย้ายจากแอป petshop-tax)
# อ่านค่าจาก ../petshop-tax/.env.local ตรง ๆ — ไม่ต้องก๊อป token เอง ค่าไม่โผล่บนจอ
#
#   ./scripts/set-tax-secrets.sh
set -euo pipefail
cd "$(dirname "$0")/.."

SRC=../petshop-tax/.env.local
[ -f "$SRC" ] || { echo "ไม่พบ $SRC" >&2; exit 1; }

if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then
  CLOUDFLARE_API_TOKEN=$(security find-generic-password -s cloudflare-armmani -w 2>/dev/null || true)
  export CLOUDFLARE_API_TOKEN
fi
[ -n "${CLOUDFLARE_API_TOKEN:-}" ] || { echo "ไม่พบ Cloudflare token ใน keychain (cloudflare-armmani)" >&2; exit 1; }

# ชื่อในไฟล์เดิม:ชื่อ secret บน Cloudflare
for pair in \
  TELEGRAM_BOT_TOKEN:TAX_TELEGRAM_BOT_TOKEN \
  TELEGRAM_WEBHOOK_SECRET:TAX_TELEGRAM_WEBHOOK_SECRET \
  TELEGRAM_ADMIN_CHAT_ID:TAX_TELEGRAM_ADMIN_CHAT_ID \
  ANTHROPIC_API_KEY:ANTHROPIC_API_KEY; do
  from=${pair%%:*}
  to=${pair##*:}
  value=$(grep "^${from}=" "$SRC" | head -1 | cut -d= -f2- | sed 's/^"//; s/"$//')
  [ -n "$value" ] || { echo "ไม่พบ ${from} ใน $SRC" >&2; exit 1; }
  printf '%s' "$value" | npx wrangler secret put "$to"
done

echo "ตั้ง secret ครบ 4 ตัวแล้ว"
