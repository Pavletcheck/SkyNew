#!/usr/bin/env bash
#
# SkyNew — резервная копия данных сервера платежей.
#
# Запуск (обычно из systemd skynew-backup.service / вручную от root):
#   bash server/deploy/backup.sh
#
# Переменные окружения:
#   DATA_DIR          — что бэкапить (по умолчанию /var/lib/skynew-pay)
#   BACKUP_DIR        — куда складывать архивы (по умолчанию /var/backups/skynew-pay)
#   BACKUP_KEEP_DAYS  — сколько дней хранить локальные архивы (по умолчанию 14)
#   BACKUP_REMOTE     — опционально офсайт: user@host:/path или локальный каталог.
#                       Копируются .tar.gz и .sha256 через rsync (если есть),
#                       для локального пути без rsync — cp. Ошибка офсайта = exit 1.
#
# Снимок делается через staging-каталог: живые данные не блокируются,
# временные/мусорные файлы (.tmp-*, .health-*, .DS_Store и т.п.) в архив не
# попадают, структура JSON проверяется до упаковки и только потом архив
# атомарно заменяет целевой файл.
#
# Архив: <BACKUP_DIR>/skynew-pay-YYYYmmdd-HHMMSS.tar.gz (chmod 600) +
# рядом .sha256 (chmod 600). Секреты не печатаются.
#
set -euo pipefail
umask 077

SRC_DIR="${DATA_DIR:-/var/lib/skynew-pay}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/skynew-pay}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
REMOTE="${BACKUP_REMOTE:-}"
PREFIX="skynew-pay"

# В Git Bash/MSYS пути вида C:\... приводим к POSIX, чтобы tar/find не
# приняли двоеточие за удалённый хост (на Linux cygpath отсутствует).
if command -v cygpath >/dev/null 2>&1; then
  SRC_DIR="$(cygpath -u "$SRC_DIR")"
  BACKUP_DIR="$(cygpath -u "$BACKUP_DIR")"
fi

log() { printf '%s [backup] %s\n' "$(date -Is)" "$*"; }
warn() { printf '%s [backup] WARN: %s\n' "$(date -Is)" "$*" >&2; }
die() { printf '%s [backup] ERROR: %s\n' "$(date -Is)" "$*" >&2; exit 1; }

case "$KEEP_DAYS" in
  ''|*[!0-9]*) warn "BACKUP_KEEP_DAYS='$KEEP_DAYS' не число — использую 14"; KEEP_DAYS=14 ;;
esac
[ "$KEEP_DAYS" -ge 1 ] 2>/dev/null || KEEP_DAYS=14

SRC_DIR="${SRC_DIR%/}"
[ -n "$SRC_DIR" ] || die "некорректный DATA_DIR"
[ -d "$SRC_DIR" ] || die "каталог данных не найден: $SRC_DIR"
SRC_NAME="$(basename -- "$SRC_DIR")"
[ -n "$SRC_NAME" ] || die "не удалось определить имя каталога данных"

mkdir -p -- "$BACKUP_DIR" || die "не удалось создать $BACKUP_DIR"
chmod 700 -- "$BACKUP_DIR" 2>/dev/null || true

STAMP="$(date +%Y%m%d-%H%M%S)"
ARCHIVE="$BACKUP_DIR/${PREFIX}-${STAMP}.tar.gz"
SHA_FILE="$ARCHIVE.sha256"
TMP_ARCHIVE="$ARCHIVE.tmp.$$"
TMP_SHA="$SHA_FILE.tmp.$$"
STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/skynew-backup-stage.XXXXXX")" \
  || die "не удалось создать staging-каталог"
STAGE_PARENT="$STAGE_DIR/snapshot"
STAGE_DATA="$STAGE_PARENT/$SRC_NAME"
mkdir -p -- "$STAGE_DATA" || die "не удалось подготовить staging-каталог"

cleanup() {
  rm -f -- "$TMP_ARCHIVE" "$TMP_SHA" 2>/dev/null || true
  rm -rf -- "$STAGE_DIR" 2>/dev/null || true
}
trap cleanup EXIT

log "снимок $SRC_DIR -> staging"
# Копируем во временный каталог, исключая незавершённые/временные файлы.
# Атомарная запись сервера (tmp + rename) не мешает: читается либо старая,
# либо новая целая версия JSON-файла.
if ! tar \
  --exclude='*.tmp-*' \
  --exclude='*.tmp.*' \
  --exclude='*.tmp' \
  --exclude='.tmp-*' \
  --exclude='.health-*' \
  --exclude='.DS_Store' \
  --exclude='Thumbs.db' \
  --exclude='*.swp' \
  --exclude='*~' \
  -cf - -C "$SRC_DIR" . 2>/dev/null | tar -xf - -C "$STAGE_DATA"; then
  die "не удалось скопировать данные во staging"
fi

# В staging не должно остаться мусора.
TMP_LEFTOVER="$(find "$STAGE_DATA" \( \
    -name '*.tmp-*' -o -name '*.tmp.*' -o -name '*.tmp' -o -name '.tmp-*' \
    -o -name '.health-*' -o -name '.DS_Store' -o -name 'Thumbs.db' \
  \) -print -quit 2>/dev/null || true)"
[ -z "$TMP_LEFTOVER" ] || die "в staging попал временный файл: ${TMP_LEFTOVER#$STAGE_DATA/}"

# Пустой DATA_DIR (свежая установка) — добавляем в снимок пустые базовые
# файлы, чтобы архив был восстановим и проходил restore_check.
HAS_DATA="$(find "$STAGE_DATA" -maxdepth 2 -type f \( \
    -name 'orders.json' -o -name 'players.json' -o -name 'web.json' \
    -o -path "*/cloud/*.json" -o -path "*/analytics/*.jsonl" \
  \) -print -quit 2>/dev/null || true)"
if [ -z "$HAS_DATA" ]; then
  warn "в $SRC_DIR нет файлов данных — создаю пустые orders.json/players.json в снимке"
  printf '{\n  "version": 1,\n  "seq": 0,\n  "orders": {}\n}\n' > "$STAGE_DATA/orders.json" \
    || die "не удалось создать orders.json в staging"
  printf '{\n  "version": 1,\n  "players": {}\n}\n' > "$STAGE_DATA/players.json" \
    || die "не удалось создать players.json в staging"
fi

# Проверка целостности снимка до упаковки: все JSON читаются, базовая
# структура ключевых файлов валидна. Node есть на сервере; python3 — fallback.
validate_snapshot() {
  local dir="$1"
  if command -v node >/dev/null 2>&1; then
    node - "$dir" <<'NODE'
'use strict';
const fs = require('fs');
const path = require('path');
const root = process.argv[2];
function fail(msg) {
  process.stderr.write('backup-validate: ' + msg + '\n');
  process.exit(1);
}
function plain(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function readJson(name) {
  const file = path.join(root, name);
  if (!fs.existsSync(file)) return null;
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { fail('не прочитан ' + name + ': ' + e.message); }
  try { return JSON.parse(raw); } catch (e) { fail('битый JSON: ' + name + ': ' + e.message); }
}
const orders = readJson('orders.json');
if (orders !== null) {
  if (!plain(orders) || !plain(orders.orders)) fail('orders.json: ожидается {orders:{...}}');
  if (!Number.isInteger(orders.seq) || orders.seq < 0) fail('orders.json: некорректный seq');
}
const players = readJson('players.json');
if (players !== null) {
  if (!plain(players) || !plain(players.players)) fail('players.json: ожидается {players:{...}}');
}
const web = readJson('web.json');
if (web !== null) {
  if (!plain(web)) fail('web.json: ожидается объект');
  else for (const field of ['orders', 'pending', 'subscriptions']) {
    if (web[field] != null && !plain(web[field])) fail('web.json: поле ' + field + ' должно быть объектом');
  }
}
const cloudDir = path.join(root, 'cloud');
if (fs.existsSync(cloudDir)) {
  if (!fs.statSync(cloudDir).isDirectory()) fail('cloud: не каталог');
  for (const name of fs.readdirSync(cloudDir)) {
    if (!/\.json$/.test(name)) continue;
    let rec;
    try { rec = JSON.parse(fs.readFileSync(path.join(cloudDir, name), 'utf8')); }
    catch (e) { fail('битый JSON: cloud/' + name + ': ' + e.message); }
    if (!plain(rec)) fail('cloud/' + name + ': ожидается объект');
    if (name === 'tokens.json' && !plain(rec.players)) fail('cloud/tokens.json: нет players');
  }
}
const analyticsDir = path.join(root, 'analytics');
if (fs.existsSync(analyticsDir) && fs.statSync(analyticsDir).isDirectory()) {
  for (const name of fs.readdirSync(analyticsDir)) {
    if (/\.jsonl$/.test(name)) {
      try { fs.readFileSync(path.join(analyticsDir, name), 'utf8'); }
      catch (e) { fail('не прочитан analytics/' + name + ': ' + e.message); }
    }
  }
}
process.stdout.write('ok\n');
NODE
  elif command -v python3 >/dev/null 2>&1; then
    python3 - "$dir" <<'PY'
import json, os, sys
root = sys.argv[1]
def fail(msg):
    sys.stderr.write('backup-validate: ' + msg + '\n')
    sys.exit(1)
def read_json(name):
    p = os.path.join(root, name)
    if not os.path.exists(p):
        return None
    try:
        with open(p, encoding='utf-8') as f:
            return json.load(f)
    except Exception as e:
        fail('битый JSON: %s: %s' % (name, e))
orders = read_json('orders.json')
if orders is not None and (not isinstance(orders, dict) or not isinstance(orders.get('orders'), dict)):
    fail('orders.json: ожидается {orders:{...}}')
players = read_json('players.json')
if players is not None and (not isinstance(players, dict) or not isinstance(players.get('players'), dict)):
    fail('players.json: ожидается {players:{...}}')
web = read_json('web.json')
if web is not None:
    if not isinstance(web, dict):
        fail('web.json: ожидается объект')
    else:
        for field in ('orders', 'pending', 'subscriptions'):
            if web.get(field) is not None and not isinstance(web.get(field), dict):
                fail('web.json: поле %s должно быть объектом' % field)
cloud = os.path.join(root, 'cloud')
if os.path.isdir(cloud):
    for name in sorted(os.listdir(cloud)):
        if not name.endswith('.json'):
            continue
        with open(os.path.join(cloud, name), encoding='utf-8') as f:
            try:
                rec = json.load(f)
            except Exception as e:
                fail('битый JSON: cloud/%s: %s' % (name, e))
        if not isinstance(rec, dict):
            fail('cloud/%s: ожидается объект' % name)
        if name == 'tokens.json' and not isinstance(rec.get('players'), dict):
            fail('cloud/tokens.json: нет players')
PY
  else
    warn "нет node/python3 — проверяю только размеры JSON"
    for f in "$dir/orders.json" "$dir/players.json" "$dir/web.json" "$dir/cloud"/*.json; do
      [ -f "$f" ] || continue
      [ -s "$f" ] || die "пустой JSON-файл в снимке: ${f#$dir/}"
    done
  fi
  return 0
}

if ! validate_snapshot "$STAGE_DATA"; then
  die "снимок данных не прошёл проверку целостности"
fi
log "staging-снимок проверен: JSON и минимальный набор согласованы"

log "упаковка $ARCHIVE"
if ! tar -czf "$TMP_ARCHIVE" -C "$STAGE_PARENT" "$SRC_NAME"; then
  die "tar завершился с ошибкой"
fi
chmod 600 -- "$TMP_ARCHIVE" || die "не удалось выставить права 600 на архив"
if ! tar -tzf "$TMP_ARCHIVE" >/dev/null 2>&1; then
  die "архив не читается после упаковки"
fi

# Контрольная сумма: формат совместим с `sha256sum -c` из каталога бэкапа.
HASH="$(sha256sum -- "$TMP_ARCHIVE" | awk '{print $1}')" || die "не удалось посчитать sha256"
[ -n "$HASH" ] || die "пустой sha256"
ARCHIVE_BASE="$(basename -- "$ARCHIVE")"
SHA_BASE="$(basename -- "$SHA_FILE")"
printf '%s  %s\n' "$HASH" "$ARCHIVE_BASE" > "$TMP_SHA" || die "не удалось записать .sha256"
chmod 600 -- "$TMP_SHA" || die "не удалось выставить права 600 на .sha256"

# Публикуем только готовые файлы (атомарная замена).
mv -f -- "$TMP_ARCHIVE" "$ARCHIVE" || die "не удалось переименовать архив"
if ! mv -f -- "$TMP_SHA" "$SHA_FILE"; then
  rm -f -- "$ARCHIVE" 2>/dev/null || true
  die "не удалось переименовать .sha256"
fi

SIZE="$(stat -c %s -- "$ARCHIVE" 2>/dev/null || echo '?')"
log "готово: $ARCHIVE_BASE ($SIZE байт), sha256: $HASH"

# Ротация: удаляем архивы старше KEEP_DAYS вместе с их .sha256.
OLD_LIST="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name "${PREFIX}-*.tar.gz" -mtime +"$KEEP_DAYS" -print 2>/dev/null || true)"
if [ -n "$OLD_LIST" ]; then
  while IFS= read -r old; do
    [ -n "$old" ] || continue
    [ "$old" = "$ARCHIVE" ] && continue
    rm -f -- "$old" "${old}.sha256" && log "удалён старый бэкап: $(basename -- "$old")"
  done <<< "$OLD_LIST"
fi

# Офсайт (опционально). Если задан, но не удался — код возврата 1.
if [ -n "$REMOTE" ]; then
  log "офсайт-копия: $REMOTE"
  case "$REMOTE" in
    *:*)
      # Удалённая цель user@host:/path (или host:/path): нужен rsync.
      if ! command -v rsync >/dev/null 2>&1; then
        die "BACKUP_REMOTE=$REMOTE требует rsync (установите rsync)"
      fi
      TARGET="$REMOTE"
      case "$TARGET" in
        */) ;;
        *) TARGET="${TARGET}/" ;;
      esac
      if ! rsync -pt -- "$ARCHIVE" "$SHA_FILE" "$TARGET"; then
        die "офсайт-копия не удалась: $REMOTE"
      fi
      ;;
    *)
      # Локальный каталог (абсолютный или относительный).
      DEST="$REMOTE"
      case "$DEST" in
        */) ;;
        *) DEST="${DEST}/" ;;
      esac
      if ! mkdir -p -- "$DEST"; then
        die "не удалось создать каталог офсайта: $REMOTE"
      fi
      if command -v rsync >/dev/null 2>&1; then
        if ! rsync -pt -- "$ARCHIVE" "$SHA_FILE" "$DEST"; then
          die "офсайт-копия (rsync) не удалась: $REMOTE"
        fi
      else
        if ! cp -p -- "$ARCHIVE" "$SHA_FILE" "$DEST"; then
          die "офсайт-копия (cp) не удалась: $REMOTE"
        fi
      fi
      ;;
  esac
  log "офсайт-копия создана: $REMOTE"
fi

log "бэкап завершён успешно"
exit 0
