#!/usr/bin/env bash
#
# SkyNew — проверка /health сервера платежей и свежести бэкапа для systemd timer.
# Запуск: skynew-healthcheck.sh (из skynew-healthcheck.service каждые 5 минут)
#
# Переменные окружения:
#   HEALTH_URL             — по умолчанию http://127.0.0.1:8787/health
#   ALERT_WEBHOOK_URL      — если задан, при ошибке шлёт POST JSON {"text": "..."}
#                            (значение URL и секреты в логи не попадают)
#   HEALTH_TIMEOUT         — таймаут curl в секундах (по умолчанию 5)
#   BACKUP_DIR             — каталог бэкапов (по умолчанию /var/backups/skynew-pay)
#   MAX_BACKUP_AGE_HOURS   — максимальный возраст последнего бэкапа в часах
#                            (по умолчанию 26; 0 — отключить проверку свежести)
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
BACKUP_DIR="${BACKUP_DIR:-/var/backups/skynew-pay}"
if command -v cygpath >/dev/null 2>&1; then
  BACKUP_DIR="$(cygpath -u -- "$BACKUP_DIR" 2>/dev/null || printf '%s' "$BACKUP_DIR")"
fi
MAX_BACKUP_AGE_HOURS="${MAX_BACKUP_AGE_HOURS:-26}"
case "$MAX_BACKUP_AGE_HOURS" in
  ''|*[!0-9]*) MAX_BACKUP_AGE_HOURS=26 ;;
esac

log() { printf '%s [skynew-healthcheck] %s\n' "$(date -Is)" "$*" >&2; }

FAILURES=()

RESPONSE=""
if RESPONSE="$(curl -fsS --max-time "$TIMEOUT" "$URL" 2>&1)"; then
  printf '%s [skynew-healthcheck] ok: %s -> %s\n' "$(date -Is)" "$URL" "$RESPONSE"
else
  MSG="health FAILED: $URL — ${RESPONSE:-no response}"
  log "$MSG"
  FAILURES+=("$MSG")
fi

# Свежесть последнего бэкапа (защита от «бэкапы молча перестали делаться»).
if [ "$MAX_BACKUP_AGE_HOURS" -gt 0 ]; then
  LATEST="$(ls -1t -- "$BACKUP_DIR"/skynew-pay-*.tar.gz 2>/dev/null | head -n1 || true)"
  if [ -z "$LATEST" ] || [ ! -f "$LATEST" ]; then
    MSG="backup FAILED: в $BACKUP_DIR нет архивов skynew-pay-*.tar.gz"
    log "$MSG"
    FAILURES+=("$MSG")
  else
    MTIME="$(stat -c %Y -- "$LATEST" 2>/dev/null || date -r "$LATEST" +%s 2>/dev/null || echo 0)"
    case "$MTIME" in ''|*[!0-9]*) MTIME=0 ;; esac
    NOW="$(date +%s)"
    AGE=$((NOW - MTIME))
    [ "$AGE" -ge 0 ] || AGE=0
    MAX_SEC=$((MAX_BACKUP_AGE_HOURS * 3600))
    if [ "$MTIME" -le 0 ] || [ "$AGE" -gt "$MAX_SEC" ]; then
      MSG="backup FAILED: последний бэкап $(basename -- "$LATEST") старше ${MAX_BACKUP_AGE_HOURS} ч (возраст ${AGE} с)"
      log "$MSG"
      FAILURES+=("$MSG")
    else
      printf '%s [skynew-healthcheck] ok: backup %s, возраст %s с (макс %s ч)\n' \
        "$(date -Is)" "$(basename -- "$LATEST")" "$AGE" "$MAX_BACKUP_AGE_HOURS"
    fi
  fi
else
  log "проверка свежести бэкапа отключена (MAX_BACKUP_AGE_HOURS=0)"
fi

if [ "${#FAILURES[@]}" -eq 0 ]; then
  exit 0
fi

MSG="SkyNew healthcheck FAILED:"
for item in "${FAILURES[@]}"; do
  MSG="$MSG; $item"
done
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
