#!/usr/bin/env bash
#
# SkyNew — обработчик systemd OnFailure (skynew-alert@<unit>.service).
# Запуск: /usr/local/sbin/skynew-alert.sh <failed-unit>
#
# Если задан ALERT_WEBHOOK_URL (в /etc/skynew-pay.env), отправляет POST JSON
# {"text":"SkyNew: unit <unit> завершился с ошибкой"}. Значения секретов и URL
# не печатаются. Без вебхука просто пишет событие в journal.
#
set -euo pipefail

UNIT="${1:-unknown}"
ALERT="${ALERT_WEBHOOK_URL:-}"
TIMEOUT="${ALERT_TIMEOUT:-5}"
case "$TIMEOUT" in
  ''|*[!0-9]*) TIMEOUT=5 ;;
esac

log() { printf '%s [skynew-alert] %s\n' "$(date -Is)" "$*" >&2; }

MSG="SkyNew: unit ${UNIT} завершился с ошибкой"
log "$MSG"
if command -v logger >/dev/null 2>&1; then
  logger -t skynew-alert -p daemon.err -- "$MSG" 2>/dev/null || true
fi

if [ -z "$ALERT" ]; then
  log "ALERT_WEBHOOK_URL не задан — алерт только в journal"
  exit 0
fi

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
  exit 1
fi
log "алерт отправлен"
exit 0
