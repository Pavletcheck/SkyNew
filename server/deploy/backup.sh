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

log() { printf '%s [backup] %s\n' "$(date -Is)" "$*"; }
warn() { printf '%s [backup] WARN: %s\n' "$(date -Is)" "$*" >&2; }
die() { printf '%s [backup] ERROR: %s\n' "$(date -Is)" "$*" >&2; exit 1; }

case "$KEEP_DAYS" in
  ''|*[!0-9]*) warn "BACKUP_KEEP_DAYS='$KEEP_DAYS' не число — использую 14"; KEEP_DAYS=14 ;;
esac
[ "$KEEP_DAYS" -ge 1 ] 2>/dev/null || KEEP_DAYS=14

[ -d "$SRC_DIR" ] || die "каталог данных не найден: $SRC_DIR"
install -d -m 0700 -- "$BACKUP_DIR" || die "не удалось создать $BACKUP_DIR"

STAMP="$(date +%Y%m%d-%H%M%S)"
ARCHIVE="$BACKUP_DIR/${PREFIX}-${STAMP}.tar.gz"
SHA_FILE="$ARCHIVE.sha256"
TMP_ARCHIVE="$ARCHIVE.tmp.$$"

cleanup() {
  rm -f -- "$TMP_ARCHIVE" "$TMP_ARCHIVE.sha256" 2>/dev/null || true
}
trap cleanup EXIT

log "бэкап $SRC_DIR -> $ARCHIVE"
if ! tar -czf "$TMP_ARCHIVE" -C "$(dirname -- "$SRC_DIR")" "$(basename -- "$SRC_DIR")"; then
  die "tar завершился с ошибкой"
fi
chmod 600 -- "$TMP_ARCHIVE" || die "не удалось выставить права 600 на архив"
mv -f -- "$TMP_ARCHIVE" "$ARCHIVE" || die "не удалось переименовать архив"

# Контрольная сумма: формат совместим с `sha256sum -c` из каталога бэкапа.
if ! (cd -- "$BACKUP_DIR" && sha256sum -- "$(basename -- "$ARCHIVE")" > "$(basename -- "$SHA_FILE")"); then
  rm -f -- "$ARCHIVE" 2>/dev/null || true
  die "не удалось посчитать sha256"
fi
chmod 600 -- "$SHA_FILE" || die "не удалось выставить права 600 на .sha256"

SIZE="$(stat -c %s -- "$ARCHIVE" 2>/dev/null || echo '?')"
log "готово: $(basename -- "$ARCHIVE") ($SIZE байт), sha256: $(cut -d' ' -f1 "$SHA_FILE")"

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
