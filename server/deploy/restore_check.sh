#!/usr/bin/env bash
#
# SkyNew — проверка восстановимости резервной копии (restore check).
#
# Запуск:
#   bash server/deploy/restore_check.sh [--archive FILE]
#
# Без --archive берёт самый свежий skynew-pay-*.tar.gz из BACKUP_DIR
# (по умолчанию /var/backups/skynew-pay). Распаковывает во временный каталог,
# при наличии <архив>.sha256 сверяет контрольную сумму, проверяет JSON
# (orders.json, players.json, web.json при наличии, cloud/*.json) через node
# (или python3), печатает сводку и удаляет временный каталог.
# /var/lib/skynew-pay не трогает. Exit 0 — проверка пройдена, 1 — ошибка.
#
set -euo pipefail
umask 077

BACKUP_DIR="${BACKUP_DIR:-/var/backups/skynew-pay}"
ARCHIVE=""

log() { printf '%s [restore-check] %s\n' "$(date -Is)" "$*"; }
die() { printf '%s [restore-check] ERROR: %s\n' "$(date -Is)" "$*" >&2; exit 1; }

while [ "$#" -gt 0 ]; do
  case "$1" in
    --archive)
      [ "$#" -ge 2 ] || die "--archive требует путь к файлу"
      ARCHIVE="$2"
      shift 2
      ;;
    --archive=*)
      ARCHIVE="${1#--archive=}"
      shift
      ;;
    --dir)
      [ "$#" -ge 2 ] || die "--dir требует путь"
      BACKUP_DIR="$2"
      shift 2
      ;;
    --dir=*)
      BACKUP_DIR="${1#--dir=}"
      shift
      ;;
    -h|--help)
      printf 'Использование: %s [--archive FILE] [--dir BACKUP_DIR]\n' "$0"
      exit 0
      ;;
    *)
      die "неизвестный аргумент: $1"
      ;;
  esac
done

if [ -z "$ARCHIVE" ]; then
  [ -d "$BACKUP_DIR" ] || die "каталог бэкапов не найден: $BACKUP_DIR"
  ARCHIVE="$(ls -1t -- "$BACKUP_DIR"/skynew-pay-*.tar.gz 2>/dev/null | head -n1 || true)"
  [ -n "$ARCHIVE" ] || die "в $BACKUP_DIR нет архивов skynew-pay-*.tar.gz"
fi
[ -f "$ARCHIVE" ] || die "архив не найден: $ARCHIVE"
ARCHIVE="$(readlink -f -- "$ARCHIVE")"
ARCHIVE_DIR="$(dirname -- "$ARCHIVE")"
ARCHIVE_NAME="$(basename -- "$ARCHIVE")"

log "архив: $ARCHIVE"

# 1. Контрольная сумма рядом с архивом (если есть).
SHA_FILE="${ARCHIVE}.sha256"
if [ -f "$SHA_FILE" ]; then
  command -v sha256sum >/dev/null 2>&1 || die "нет sha256sum для проверки $SHA_FILE"
  if ! (cd -- "$ARCHIVE_DIR" && sha256sum -c -- "$(basename -- "$SHA_FILE")" >/dev/null 2>&1); then
    die "sha256 не совпадает: $SHA_FILE"
  fi
  log "sha256: ok"
else
  log "sha256: файла .sha256 нет — пропускаю сверку"
fi

# 2. Распаковка во временный каталог (рабочие данные не трогаем).
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/skynew-restore-check.XXXXXX")"
cleanup() { rm -rf -- "$TMP_DIR" 2>/dev/null || true; }
trap cleanup EXIT

if ! tar -xzf "$ARCHIVE" -C "$TMP_DIR"; then
  die "не удалось распаковать архив"
fi

ROOT=""
if [ -f "$TMP_DIR/skynew-pay/orders.json" ] || [ -f "$TMP_DIR/skynew-pay/players.json" ]; then
  ROOT="$TMP_DIR/skynew-pay"
elif [ -f "$TMP_DIR/orders.json" ] || [ -f "$TMP_DIR/players.json" ]; then
  ROOT="$TMP_DIR"
else
  ORDER_FILE="$(find "$TMP_DIR" -maxdepth 4 -type f -name orders.json -print -quit 2>/dev/null || true)"
  if [ -n "$ORDER_FILE" ]; then
    ROOT="$(dirname -- "$ORDER_FILE")"
  else
    PLAYERS_FILE="$(find "$TMP_DIR" -maxdepth 4 -type f -name players.json -print -quit 2>/dev/null || true)"
    if [ -n "$PLAYERS_FILE" ]; then
      ROOT="$(dirname -- "$PLAYERS_FILE")"
    fi
  fi
fi
[ -n "$ROOT" ] && [ -d "$ROOT" ] || die "в архиве не найден каталог данных (orders.json/players.json)"

# 3. Парсер JSON: node, иначе python3.
JSON_TOOL=""
if command -v node >/dev/null 2>&1; then
  JSON_TOOL="node"
elif command -v python3 >/dev/null 2>&1; then
  JSON_TOOL="python3"
else
  die "нужен node или python3 для проверки JSON"
fi

check_json() {
  local file="$1"
  if [ "$JSON_TOOL" = "node" ]; then
    node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$file" >/dev/null 2>&1
  else
    python3 -c 'import json,sys; json.load(open(sys.argv[1], encoding="utf-8"))' "$file" >/dev/null 2>&1
  fi
}

for required in orders.json players.json; do
  [ -f "$ROOT/$required" ] || die "нет обязательного файла $required"
  check_json "$ROOT/$required" || die "невалидный JSON: $required"
done
log "orders.json, players.json: JSON ok"

if [ -f "$ROOT/web.json" ]; then
  check_json "$ROOT/web.json" || die "невалидный JSON: web.json"
  log "web.json: JSON ok"
else
  log "web.json: отсутствует (допустимо)"
fi

CLOUD_TOTAL=0
CLOUD_SAVES=0
if [ -d "$ROOT/cloud" ]; then
  while IFS= read -r -d '' cloud_file; do
    CLOUD_TOTAL=$((CLOUD_TOTAL + 1))
    check_json "$cloud_file" || die "невалидный JSON: cloud/$(basename -- "$cloud_file")"
    case "$(basename -- "$cloud_file")" in
      tokens.json) ;;
      *.json) CLOUD_SAVES=$((CLOUD_SAVES + 1)) ;;
    esac
  done < <(find "$ROOT/cloud" -maxdepth 1 -type f -name '*.json' -print0 2>/dev/null | sort -z)
  log "cloud/*.json: проверено $CLOUD_TOTAL файл(ов), сохранений $CLOUD_SAVES"
else
  log "cloud/: каталога нет (допустимо)"
fi

TOTAL_FILES="$(find "$ROOT" -type f 2>/dev/null | wc -l | tr -d '[:space:]')"
ORDERS_TOTAL="0"
if [ -f "$ROOT/orders.json" ]; then
  if [ "$JSON_TOOL" = "node" ]; then
    ORDERS_TOTAL="$(node -e 'const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write(String(Object.keys((j&&j.orders)||{}).length));' "$ROOT/orders.json" 2>/dev/null || true)"
  else
    ORDERS_TOTAL="$(python3 -c 'import json,sys; j=json.load(open(sys.argv[1],encoding="utf-8")); print(len((j or {}).get("orders") or {}))' "$ROOT/orders.json" 2>/dev/null || true)"
  fi
  case "$ORDERS_TOTAL" in
    ''|*[!0-9]*) ORDERS_TOTAL="0" ;;
  esac
fi

printf '%s [restore-check] СВОДКА: архив=%s, файлов=%s, облачных сохранений=%s, VK-заказов=%s — проверка пройдена\n' \
  "$(date -Is)" "$ARCHIVE_NAME" "$TOTAL_FILES" "$CLOUD_SAVES" "$ORDERS_TOTAL"
exit 0
