#!/usr/bin/env bash
#
# SkyNew — проверка /health сервера платежей для systemd timer.
# Запуск: skynew-healthcheck.sh (из skynew-healthcheck.service каждые 5 минут)
#
# Переменные окружения:
#   HEALTH_URL           — по умолчанию http://127.0.0.1:8787/health
#   ALERT_WEBHOOK_URL    — если задан, при ошибке шлёт POST JSON {"text": "..."}
#   HEALTH_TIMEOUT       — таймаут curl в секундах (по умолчанию 5)
#
# При ошибке пишет в journal (stderr -> journald) + slack-совместимый webhook,
# exit 1. При успехе exit 0.
#
set -euo pipefail

URL="${HEALTH_URL:-http://127.0.0.1:8787/health}"
ALERT="${ALERT_WEBHOOK_URL:-}"
TIMEOUT="${HEALTH_TIMEOUT:-5}"
case "$TIMEOUT" in
  ''|*[!0-9]*) TIMEOUT=5 ;;
esac

log() { printf '%s [skynew-healthcheck] %s\n' "$(date -Is)" "$*" >&2; }

RESPONSE=""
if RESPONSE="$(curl -fsS --max-time "$TIMEOUT" "$URL" 2>&1)"; then
  printf '%s [skynew-healthcheck] ok: %s -> %s\n' "$(date -Is)" "$URL" "$RESPONSE"
  exit 0
fi

MSG="SkyNew healthcheck FAILED: $URL — ${RESPONSE:-no response}"
log "$MSG"
if command -v logger >/dev/null 2>&1; then
  logger -t skynew-healthcheck -p daemon.err -- "$MSG" 2>/dev/null || true
fi

if [ -n "$ALERT" ]; then
  json_escape() {
    local value="$1"
    if command -v node >/dev/null 2>&1; then
      node -e 'process.stdout.write(JSON.stringify(process.argv[1] || ""))' "$value"
    elif command -v python3 >/dev/null 2>&1; then
      python3 -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$value"
    else
      printf '%s' "$value" | tr '\r\n\t' '   ' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/^/"/;s/$/"/'
    fi
  }
  TEXT_JSON="$(json_escape "$MSG")"
  PAYLOAD="{\"text\":$TEXT_JSON}"
  if ! curl -fsS --max-time "$TIMEOUT" -X POST \
      -H 'Content-Type: application/json' --data "$PAYLOAD" "$ALERT" >/dev/null 2>&1; then
    log "не удалось отправить алерт на ALERT_WEBHOOK_URL"
  fi
fi

exit 1
