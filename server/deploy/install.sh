#!/usr/bin/env bash
#
# SkyNew — установка на Ubuntu 24.04 (VPS reg.ru): сервер платежей ВКонтакте
# и статика игры на одном домене за Caddy.
#
# Запуск из корня проекта:
#   sudo bash server/deploy/install.sh game.example.com [admin@example.com] [источник игры]
#
# Источник игры — третий аргумент или переменные окружения:
#   GAME_ARCHIVE=/path/skynew-dist.tar.gz   архив с содержимым dist/
#   GAME_DIR=/path/dist                     каталог собранной игры
# Без источника ставится только сервер платежей (API-only): статика в
# GAME_ROOT не трогается, установка не падает.
#
# Скрипт идемпотентный: повторный запуск обновляет код и конфиги, не трогая
# /etc/skynew-pay.env, /var/lib/skynew-pay и уже установленную статику, если
# игра не передана. Секреты не создаёт и не печатает, SSH-конфиг не меняет.
#
set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"
GAME_SOURCE="${3:-}"

SERVICE_USER="skynew"
APP_DIR="/opt/skynew-pay"
DATA_DIR="/var/lib/skynew-pay"
ENV_FILE="/etc/skynew-pay.env"
UNIT_FILE="/etc/systemd/system/skynew-pay.service"
CADDY_DIR="/etc/caddy"
CADDYFILE="$CADDY_DIR/Caddyfile"
CADDY_LOG_DIR="/var/log/caddy"
CADDY_LOG_FILE="$CADDY_LOG_DIR/skynew.log"
HEALTH_URL="http://127.0.0.1:8787/health"
SBIN_DIR="/usr/local/sbin"
SYSTEMD_DIR="/etc/systemd/system"
OPS_SMOKE_FAILED=0
BACKUP_KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"

# Корень статики игры. Можно переопределить: GAME_ROOT=/srv/skynew ...
GAME_ROOT="${GAME_ROOT:-/var/www/skynew}"
GAME_ARCHIVE="${GAME_ARCHIVE:-}"
GAME_DIR="${GAME_DIR:-}"

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd -- "$SCRIPT_DIR/../.." && pwd)"
SRC_DIR="$PROJECT_ROOT/server"

if [ -t 1 ]; then
  C_OK=$'\033[32m'; C_WARN=$'\033[33m'; C_ERR=$'\033[31m'; C_DIM=$'\033[2m'; C_OFF=$'\033[0m'
else
  C_OK=''; C_WARN=''; C_ERR=''; C_DIM=''; C_OFF=''
fi

log()  { printf '%s==>%s %s\n' "$C_DIM" "$C_OFF" "$*"; }
ok()   { printf '%s  ok%s %s\n' "$C_OK" "$C_OFF" "$*"; }
warn() { printf '%s  !!%s %s\n' "$C_WARN" "$C_OFF" "$*" >&2; }
die()  { printf '%s error:%s %s\n' "$C_ERR" "$C_OFF" "$*" >&2; exit 1; }

TMP_FILES=()
cleanup() { [ ${#TMP_FILES[@]} -eq 0 ] || rm -f -- "${TMP_FILES[@]}"; }
trap cleanup EXIT

###############################################################################
# 1. Проверки окружения и аргументов
###############################################################################
[ "$(id -u)" -eq 0 ] || die "нужны права root: sudo bash server/deploy/install.sh <domain> [email] [game.tar.gz|dist-dir]"

[ -n "$DOMAIN" ] || die "укажите домен: sudo bash server/deploy/install.sh game.example.com [admin@example.com] [game.tar.gz|dist-dir]"

case "$DOMAIN" in
  http://*|https://*|*/*|*:*) die "домен без схемы, слэшей и порта, например game.example.com" ;;
esac
printf '%s' "$DOMAIN" | grep -Eq '^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$' \
  || die "некорректный домен: $DOMAIN"
[ -z "$EMAIL" ] || printf '%s' "$EMAIL" | grep -Eq '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' \
  || die "некорректный e-mail: $EMAIL"

# Третий аргумент: каталог или архив. Переменные окружения — запасной путь.
if [ -n "$GAME_SOURCE" ]; then
  if [ -d "$GAME_SOURCE" ]; then
    [ -z "$GAME_DIR" ] || warn "GAME_DIR=$GAME_DIR перекрыт аргументом $GAME_SOURCE"
    GAME_DIR="$GAME_SOURCE"
  elif [ -f "$GAME_SOURCE" ]; then
    [ -z "$GAME_ARCHIVE" ] || warn "GAME_ARCHIVE=$GAME_ARCHIVE перекрыт аргументом $GAME_SOURCE"
    GAME_ARCHIVE="$GAME_SOURCE"
  else
    die "источник игры не найден: $GAME_SOURCE (ожидается каталог dist/ или tar.gz)"
  fi
fi

if [ -n "$GAME_ARCHIVE" ] && [ -n "$GAME_DIR" ]; then
  warn "переданы и GAME_ARCHIVE, и GAME_DIR — использую архив: $GAME_ARCHIVE"
  GAME_DIR=""
fi

GAME_SRC_KIND=""
if [ -n "$GAME_ARCHIVE" ]; then
  [ -f "$GAME_ARCHIVE" ] || die "GAME_ARCHIVE не найден: $GAME_ARCHIVE"
  GAME_ARCHIVE="$(readlink -f -- "$GAME_ARCHIVE")"
  GAME_SRC_KIND="archive"
elif [ -n "$GAME_DIR" ]; then
  [ -d "$GAME_DIR" ] || die "GAME_DIR не найден: $GAME_DIR"
  GAME_DIR="$(readlink -f -- "$GAME_DIR")"
  GAME_SRC_KIND="dir"
fi

case "$GAME_ROOT" in
  /) die "GAME_ROOT не может быть корнем файловой системы" ;;
  /*) ;;
  *) die "GAME_ROOT должен быть абсолютным путём: $GAME_ROOT" ;;
esac
case "$GAME_ROOT" in
  *'|'*) die "некорректный GAME_ROOT (символ |): $GAME_ROOT" ;;
esac
GAME_ROOT="${GAME_ROOT%/}"

[ -f "$SRC_DIR/payments.js" ] || die "не найден $SRC_DIR/payments.js — запускайте скрипт из корня проекта"
[ -f "$SRC_DIR/.env.example" ] || die "не найден $SRC_DIR/.env.example"
[ -f "$SCRIPT_DIR/Caddyfile" ] || die "не найден $SCRIPT_DIR/Caddyfile"
[ -f "$SCRIPT_DIR/skynew-pay.service" ] || die "не найден $SCRIPT_DIR/skynew-pay.service"
for f in backup.sh restore_check.sh healthcheck.sh alert.sh \
         skynew-healthcheck.service skynew-healthcheck.timer \
         skynew-backup.service skynew-backup.timer skynew-alert@.service; do
  [ -f "$SCRIPT_DIR/$f" ] || die "не найден $SCRIPT_DIR/$f"
done
command -v systemctl >/dev/null 2>&1 || die "systemd не найден — скрипт рассчитан на Ubuntu 24.04"

log "Домен: $DOMAIN"
log "Корень статики игры: $GAME_ROOT"
[ -n "$EMAIL" ] && log "E-mail для ACME: $EMAIL" || warn "e-mail не указан — Caddy выпустит сертификат без ACME-аккаунта"
if [ -n "$GAME_ARCHIVE" ]; then
  log "Источник игры (архив): $GAME_ARCHIVE"
elif [ -n "$GAME_DIR" ]; then
  log "Источник игры (каталог): $GAME_DIR"
else
  warn "игра не передана — будет установлен только сервер платежей (API-only)"
fi

export DEBIAN_FRONTEND=noninteractive

###############################################################################
# 2. Пакеты: nodejs >= 18, caddy, curl, ca-certificates, ufw
###############################################################################
log "Обновляю список пакетов"
apt-get update -qq

log "Устанавливаю базовые пакеты"
apt-get install -y -qq curl ca-certificates ufw >/dev/null

node_major() {
  command -v node >/dev/null 2>&1 || { echo 0; return; }
  local v
  v="$(node -v 2>/dev/null | sed -n 's/^v\([0-9]\{1,\}\).*/\1/p' | head -n1)"
  echo "${v:-0}"
}

if [ "$(node_major)" -lt 18 ]; then
  log "Ставлю nodejs из репозитория Ubuntu"
  apt-get install -y -qq nodejs >/dev/null 2>&1 || true
fi

if [ "$(node_major)" -lt 18 ]; then
  log "В репозитории Node.js старше 18 (или его нет) — подключаю NodeSource 22"
  NODESOURCE_SH="$(mktemp)"
  TMP_FILES+=("$NODESOURCE_SH")
  curl -fsSL https://deb.nodesource.com/setup_22.x -o "$NODESOURCE_SH" \
    || die "не удалось скачать setup_22.x с nodesource.com"
  bash "$NODESOURCE_SH" >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi

[ "$(node_major)" -ge 18 ] || die "не удалось установить Node.js >= 18"
ok "Node.js $(node -v)"

install_caddy() {
  if command -v caddy >/dev/null 2>&1; then
    ok "Caddy уже установлен: $(caddy version 2>/dev/null | head -n1)"
    return
  fi
  log "Устанавливаю Caddy из репозитория Ubuntu"
  if apt-get install -y -qq caddy >/dev/null 2>&1 && command -v caddy >/dev/null 2>&1; then
    ok "Caddy установлен: $(caddy version 2>/dev/null | head -n1)"
    return
  fi
  log "Пакета caddy нет в репозитории — подключаю официальный репозиторий Caddy"
  apt-get install -y -qq gnupg >/dev/null
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key \
    | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg \
    || die "не удалось получить GPG-ключ репозитория Caddy"
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt \
    -o /etc/apt/sources.list.d/caddy-stable.list \
    || die "не удалось получить описание репозитория Caddy"
  apt-get update -qq
  apt-get install -y -qq caddy >/dev/null
  command -v caddy >/dev/null 2>&1 || die "Caddy не установился"
  ok "Caddy установлен: $(caddy version 2>/dev/null | head -n1)"
}
install_caddy

###############################################################################
# 3. Системный пользователь, каталоги, env-файл
###############################################################################
if ! getent group "$SERVICE_USER" >/dev/null 2>&1; then
  log "Создаю системную группу $SERVICE_USER"
  groupadd --system "$SERVICE_USER"
fi

if id -u "$SERVICE_USER" >/dev/null 2>&1; then
  ok "пользователь $SERVICE_USER уже есть"
else
  log "Создаю системного пользователя $SERVICE_USER"
  useradd --system --no-create-home \
          --home-dir "$APP_DIR" \
          --shell /usr/sbin/nologin \
          --gid "$SERVICE_USER" \
          --comment "SkyNew payments" \
          "$SERVICE_USER"
  ok "пользователь $SERVICE_USER создан (вход запрещён)"
fi

install -d -m 0755 -o root   -g root   "$APP_DIR"
install -d -m 0750 -o "$SERVICE_USER" -g "$SERVICE_USER" "$DATA_DIR"
chown -R "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR"
ok "каталоги: $APP_DIR, $DATA_DIR"

if [ -f "$ENV_FILE" ]; then
  ok "оставляю существующий $ENV_FILE (не перезаписываю)"
else
  log "Создаю $ENV_FILE из server/.env.example"
  install -m 0600 -o root -g root "$SRC_DIR/.env.example" "$ENV_FILE"
  # Не секреты, но зависят от машины и домена: подставляем сразу.
  sed -i "s|^DATA_DIR=.*|DATA_DIR=$DATA_DIR|" "$ENV_FILE"
  sed -i "s|^PUBLIC_URL=.*|PUBLIC_URL=https://$DOMAIN|" "$ENV_FILE"
  ok "$ENV_FILE создан (600). Заполните VK_APP_ID и VK_APP_SECRET"
fi
chown root:root "$ENV_FILE"
chmod 0600 "$ENV_FILE"

###############################################################################
# 4. Код сервера (все server/*.js через staging + rollback) и systemd unit
###############################################################################
install_server_code() {
  local stage backup ts count=0 src req
  ts="$(date +%Y%m%d-%H%M%S)"
  stage="${APP_DIR}.new-$$"
  rm -rf -- "$stage"
  install -d -m 0755 -o root -g root "$stage" || die "не удалось создать staging $stage"

  # Копируем ВСЕ server/*.js: payments.js, cloud.js, pvp.js, analytics.js,
  # time.js, economy.js и любые будущие модули (без ручного списка).
  for src in "$SRC_DIR"/*.js; do
    [ -f "$src" ] || continue
    if ! install -m 0644 -o root -g root "$src" "$stage/$(basename -- "$src")"; then
      rm -rf -- "$stage"
      die "не удалось скопировать $(basename -- "$src") в staging"
    fi
    count=$((count + 1))
  done
  if [ "$count" -eq 0 ]; then
    rm -rf -- "$stage"
    die "в $SRC_DIR не найдено ни одного *.js"
  fi
  for req in payments.js cloud.js pvp.js analytics.js time.js; do
    if [ ! -f "$stage/$req" ]; then
      rm -rf -- "$stage"
      die "не найден обязательный модуль server/$req"
    fi
  done

  backup="${APP_DIR}.bak-${ts}"
  if [ -d "$APP_DIR" ]; then
    if ! mv -- "$APP_DIR" "$backup"; then
      rm -rf -- "$stage"
      die "не удалось сохранить бэкап $APP_DIR в $backup"
    fi
  fi
  if ! mv -- "$stage" "$APP_DIR"; then
    rm -rf -- "$APP_DIR" 2>/dev/null || true
    if [ -d "$backup" ]; then
      mv -- "$backup" "$APP_DIR" || warn "не удалось вернуть бэкап $backup"
    fi
    rm -rf -- "$stage" 2>/dev/null || true
    die "не удалось заменить $APP_DIR — возвращён бэкап"
  fi
  ok "код сервера ($count *.js) установлен в $APP_DIR (бэкап: $backup)"
}
log "Копирую все server/*.js в $APP_DIR (staging + rollback)"
install_server_code

log "Устанавливаю systemd unit/timer файлы в $SYSTEMD_DIR"
for unit in skynew-pay.service \
            skynew-healthcheck.service skynew-healthcheck.timer \
            skynew-backup.service skynew-backup.timer skynew-alert@.service; do
  install -m 0644 -o root -g root "$SCRIPT_DIR/$unit" "$SYSTEMD_DIR/$unit" \
    || die "не удалось установить $SYSTEMD_DIR/$unit"
done
ok "unit/timer установлены"

install -d -m 0755 -o root -g root "$SBIN_DIR" || die "не удалось создать $SBIN_DIR"
install -m 0755 -o root -g root "$SCRIPT_DIR/backup.sh" "$SBIN_DIR/skynew-backup.sh" \
  || die "не удалось установить skynew-backup.sh"
install -m 0755 -o root -g root "$SCRIPT_DIR/restore_check.sh" "$SBIN_DIR/skynew-restore-check.sh" \
  || die "не удалось установить skynew-restore-check.sh"
install -m 0755 -o root -g root "$SCRIPT_DIR/healthcheck.sh" "$SBIN_DIR/skynew-healthcheck.sh" \
  || die "не удалось установить skynew-healthcheck.sh"
install -m 0755 -o root -g root "$SCRIPT_DIR/alert.sh" "$SBIN_DIR/skynew-alert.sh" \
  || die "не удалось установить skynew-alert.sh"
ok "ops-скрипты установлены в $SBIN_DIR (skynew-backup/restore-check/healthcheck/alert)"

NODE_BIN="$(command -v node)"
if [ "$NODE_BIN" != "/usr/bin/node" ]; then
  warn "node найден в $NODE_BIN, а unit запускает /usr/bin/node"
  if [ ! -e /usr/bin/node ]; then
    ln -s "$NODE_BIN" /usr/bin/node
    ok "создан симлинк /usr/bin/node -> $NODE_BIN"
  fi
fi

###############################################################################
# 5. Статика игры: распаковать архив / скопировать каталог в GAME_ROOT
###############################################################################
install_static() {
  local stage content inner old root_parent

  root_parent="$(dirname -- "$GAME_ROOT")"
  [ -d "$root_parent" ] || install -d -m 0755 -o root -g root "$root_parent"

  if [ -z "$GAME_SRC_KIND" ]; then
    if [ -f "$GAME_ROOT/index.html" ]; then
      ok "статика игры уже установлена: $GAME_ROOT (не трогаю)"
    elif [ -d "$GAME_ROOT" ] && [ -n "$(ls -A -- "$GAME_ROOT" 2>/dev/null || true)" ]; then
      warn "в $GAME_ROOT есть файлы, но нет index.html — проверьте установку статики"
    else
      [ -d "$GAME_ROOT" ] || install -d -m 0755 -o root -g root "$GAME_ROOT"
      warn "игра не передана (GAME_ARCHIVE/GAME_DIR) — статика в $GAME_ROOT не установлена"
    fi
    return 0
  fi

  stage="$(mktemp -d "$root_parent/.skynew-stage.XXXXXX")"
  if [ "$GAME_SRC_KIND" = "archive" ]; then
    log "Распаковываю $GAME_ARCHIVE"
    if ! tar -xzf "$GAME_ARCHIVE" -C "$stage"; then
      rm -rf -- "$stage"
      die "не удалось распаковать $GAME_ARCHIVE"
    fi
  else
    log "Копирую игру из $GAME_DIR"
    if ! cp -a -- "$GAME_DIR/." "$stage/"; then
      rm -rf -- "$stage"
      die "не удалось скопировать $GAME_DIR"
    fi
  fi

  content="$stage"
  if [ ! -f "$content/index.html" ]; then
    # Архив мог быть собран с верхней папкой (dist/…): разворачиваем одну.
    inner="$(find "$stage" -mindepth 1 -maxdepth 1 -type d | head -n1)"
    if [ -n "$inner" ] && [ -f "$inner/index.html" ] \
       && [ "$(find "$stage" -mindepth 1 -maxdepth 1 | wc -l)" -eq 1 ]; then
      content="$inner"
    else
      rm -rf -- "$stage"
      die "в источнике игры нет index.html (нужно содержимое dist/, а не корень проекта)"
    fi
  fi
  ok "источник игры: $(du -sh -- "$content" 2>/dev/null | cut -f1 || echo '?')"

  # Подмена каталога целиком: старые файлы не остаются, окно без статики —
  # доли секунды (для игры это допустимо).
  if [ -d "$GAME_ROOT" ]; then
    old="$GAME_ROOT.old-$(date +%Y%m%d-%H%M%S)"
    if ! mv -- "$GAME_ROOT" "$old"; then
      rm -rf -- "$stage"
      die "не удалось заменить $GAME_ROOT"
    fi
    mv -- "$content" "$GAME_ROOT"
    rm -rf -- "$stage" "$old"
  else
    mv -- "$content" "$GAME_ROOT"
    rm -rf -- "$stage"
  fi
  ok "игра установлена в $GAME_ROOT"

  if getent passwd caddy >/dev/null 2>&1 && chown -R caddy:caddy "$GAME_ROOT" 2>/dev/null; then
    ok "владелец: caddy:caddy"
  else
    chown -R root:root "$GAME_ROOT" 2>/dev/null || true
    warn "не удалось выставить caddy:caddy — статика остаётся root:root (Caddy прочитает её и так)"
  fi
  chmod -R a+rX "$GAME_ROOT" || warn "не удалось выставить права a+rX на $GAME_ROOT"
  ok "права на статику: a+rX"
}
install_static

###############################################################################
# 6. Caddy: Caddyfile с доменом и корнем статики, валидация, reload
###############################################################################
if ! install -d -m 0750 -o caddy -g caddy "$CADDY_LOG_DIR" 2>/dev/null; then
  install -d -m 0755 "$CADDY_LOG_DIR"
  chown caddy:caddy "$CADDY_LOG_DIR" 2>/dev/null || true
fi
# Файл лога должен быть доступен caddy на запись (dir мог остаться root'овым
# при ручной установке).
touch "$CADDY_LOG_FILE" 2>/dev/null || true
chown caddy:caddy "$CADDY_LOG_FILE" 2>/dev/null || true
chmod 0640 "$CADDY_LOG_FILE" 2>/dev/null || true

TMP_CADDY="$(mktemp)"
TMP_FILES+=("$TMP_CADDY")
sed -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__GAME_ROOT__|$GAME_ROOT|g" \
  "$SCRIPT_DIR/Caddyfile" > "$TMP_CADDY"
if [ -n "$EMAIL" ]; then
  sed -i "s|__EMAIL__|$EMAIL|g" "$TMP_CADDY"
else
  # Без e-mail глобальный блок не нужен — удаляем его целиком, чтобы не
  # оставлять пустую пару { } в начале Caddyfile.
  TMP_CADDY_NEW="$(mktemp)"
  TMP_FILES+=("$TMP_CADDY_NEW")
  awk '
    BEGIN { in_global = 0 }
    !in_global && $0 == "{" { in_global = 1; next }
    in_global && $0 == "}" { in_global = 0; next }
    !in_global { print }
  ' "$TMP_CADDY" > "$TMP_CADDY_NEW"
  mv -- "$TMP_CADDY_NEW" "$TMP_CADDY"
fi

CADDY_BACKUP=""
if [ -f "$CADDYFILE" ]; then
  CADDY_BACKUP="$CADDYFILE.bak-$(date +%Y%m%d-%H%M%S)"
  cp -a "$CADDYFILE" "$CADDY_BACKUP"
  ok "бэкап предыдущего Caddyfile: $CADDY_BACKUP"
  # Держим не больше пяти бэкапов.
  { ls -1t "$CADDYFILE".bak-* 2>/dev/null || true; } | tail -n +6 | xargs -r rm -f || true
fi

install -m 0644 -o root -g root "$TMP_CADDY" "$CADDYFILE"

if command -v caddy >/dev/null 2>&1; then
  if caddy validate --config "$CADDYFILE" --adapter caddyfile >/tmp/skynew-caddy-validate.log 2>&1; then
    ok "caddy validate пройден"
  else
    warn "caddy validate не прошёл:"
    sed 's/^/      /' /tmp/skynew-caddy-validate.log >&2 || true
    if [ -n "$CADDY_BACKUP" ]; then
      cp -a "$CADDY_BACKUP" "$CADDYFILE"
      warn "вернул предыдущий Caddyfile"
    else
      rm -f "$CADDYFILE"
    fi
    die "Caddyfile не установлен"
  fi
else
  warn "caddy не найден, пропускаю проверку конфига"
fi

###############################################################################
# 7. Firewall (до старта Caddy: ACME нужен входящий 80/tcp)
###############################################################################
if command -v ufw >/dev/null 2>&1; then
  log "Настраиваю ufw"
  UFW_APPS="$(ufw app list 2>/dev/null || true)"
  if printf '%s' "$UFW_APPS" | grep -q '^OpenSSH'; then
    ufw allow OpenSSH >/dev/null
  else
    ufw allow 22/tcp >/dev/null
  fi
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
  ok "ufw включён: 22 (SSH), 80, 443"
  ufw status | sed 's/^/      /'
else
  warn "ufw не найден — настройте фаервол вручную"
fi

###############################################################################
# 8. Сервисы
###############################################################################
log "Включаю сервисы"
systemctl daemon-reload

systemctl enable caddy >/dev/null 2>&1 || true
systemctl restart caddy
systemctl is-active --quiet caddy || die "caddy не запустился: journalctl -u caddy -n 50"
ok "caddy перезапущен"

systemctl enable skynew-pay >/dev/null
systemctl restart skynew-pay
ok "skynew-pay запущен"

log "Включаю таймеры бэкапа и healthcheck"
systemctl enable --now skynew-healthcheck.timer >/dev/null \
  || warn "не удалось включить skynew-healthcheck.timer"
systemctl enable --now skynew-backup.timer >/dev/null \
  || warn "не удалось включить skynew-backup.timer"
systemctl is-active --quiet skynew-healthcheck.timer && ok "skynew-healthcheck.timer активен" \
  || warn "skynew-healthcheck.timer не активен"
systemctl is-active --quiet skynew-backup.timer && ok "skynew-backup.timer активен" \
  || warn "skynew-backup.timer не активен"

###############################################################################
# 9. Health-check API (локальный, обязательный)
###############################################################################
log "Проверяю $HEALTH_URL"
HEALTH_BODY=""
for _ in $(seq 1 30); do
  if HEALTH_BODY="$(curl -fsS --max-time 2 "$HEALTH_URL" 2>/dev/null)"; then
    ok "сервер отвечает: $HEALTH_BODY"
    break
  fi
  HEALTH_BODY=""
  sleep 1
done

if [ -z "$HEALTH_BODY" ]; then
  warn "health-check не прошёл. Диагностика:"
  systemctl status skynew-pay --no-pager -l | sed 's/^/      /' >&2 || true
  journalctl -u skynew-pay -n 30 --no-pager | sed 's/^/      /' >&2 || true
  die "сервис не поднялся — смотрите вывод выше"
fi

###############################################################################
# 9b. Smoke-тест бэкапа и проверки восстановления
###############################################################################
log "Smoke-тест: резервная копия и restore_check"
if "$SBIN_DIR/skynew-backup.sh"; then
  ok "skynew-backup.sh: бэкап создан"
else
  warn "skynew-backup.sh завершился с ошибкой — проверьте $DATA_DIR и /var/backups/skynew-pay"
  OPS_SMOKE_FAILED=1
fi
if "$SBIN_DIR/skynew-restore-check.sh"; then
  ok "skynew-restore-check.sh: архив читается и JSON валиден"
else
  warn "skynew-restore-check.sh завершился с ошибкой — архив повреждён или неполный"
  OPS_SMOKE_FAILED=1
fi

###############################################################################
# 10. Проверка через публичный домен (предупреждаем, но не падаем)
###############################################################################
PUBLIC_DNS_OK=0
if getent hosts "$DOMAIN" >/dev/null 2>&1; then
  PUBLIC_DNS_OK=1
  ok "DNS: $DOMAIN -> $(getent hosts "$DOMAIN" | awk '{print $1}' | paste -sd, -)"
else
  warn "DNS: $DOMAIN пока не разрешается — A-запись ещё не готова (dig +short $DOMAIN)"
fi

if [ "$PUBLIC_DNS_OK" -eq 1 ]; then
  log "Проверяю https://$DOMAIN/"
  ROOT_CODE="$(curl -sSI -o /dev/null -w '%{http_code}' --max-time 15 "https://$DOMAIN/" 2>/dev/null || true)"
  case "$ROOT_CODE" in
    200|301|302|304) ok "https://$DOMAIN/ отвечает HTTP $ROOT_CODE" ;;
    ""|000) warn "https://$DOMAIN/ не открылся — сертификат мог ещё не выпуститься: journalctl -u caddy -n 50 --no-pager" ;;
    *) warn "https://$DOMAIN/ вернул HTTP $ROOT_CODE — проверьте статику в $GAME_ROOT и Caddyfile" ;;
  esac

  HEALTH_CODE="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 "https://$DOMAIN/health" 2>/dev/null || true)"
  case "$HEALTH_CODE" in
    200) ok "https://$DOMAIN/health отвечает HTTP 200" ;;
    ""|000) warn "https://$DOMAIN/health недоступен — DNS, сертификат или прокси: journalctl -u caddy -n 50 --no-pager" ;;
    *) warn "https://$DOMAIN/health вернул HTTP $HEALTH_CODE" ;;
  esac
else
  warn "пропускаю проверку https://$DOMAIN — сначала A-запись на IP этого VPS"
fi

###############################################################################
# 11. Что дальше
###############################################################################
SECRET_STATE="пусто"
if grep -Eq '^VK_APP_SECRET=[^[:space:]]+' "$ENV_FILE" 2>/dev/null; then
  SECRET_STATE="задан"
fi

STATIC_STATE="не установлена"
if [ -f "$GAME_ROOT/index.html" ]; then
  STATIC_STATE="установлена"
fi

cat <<EOF

$(printf '%s' "$C_OK")Установка завершена.$(printf '%s' "$C_OFF")

  Домен:        https://$DOMAIN
  Игра:         $GAME_ROOT ($STATIC_STATE)
  Код API:      $APP_DIR/payments.js
  Данные:       $DATA_DIR
  Env:          $ENV_FILE (600, VK_APP_SECRET: $SECRET_STATE)
  Сервис:       systemctl status skynew-pay
  Логи API:     journalctl -u skynew-pay -f
  Access-лог:   $CADDY_LOG_FILE
  Бэкапы:       /var/backups/skynew-pay (skynew-backup.timer, 04:30, хранить $BACKUP_KEEP_DAYS дн.)
  Healthcheck:  skynew-healthcheck.timer (каждые 5 минут, ALERT_WEBHOOK_URL опционально)
  Проверка бэкапа вручную: /usr/local/sbin/skynew-restore-check.sh

Дальше вручную:

  1. DNS: A-запись $DOMAIN -> IP этого VPS (в панели reg.ru).
     Проверка: dig +short $DOMAIN  (должен быть IP сервера)

  2. Заполнить секреты (не через историю команд, а редактором):
       sudo nano $ENV_FILE
     VK_APP_ID=...            # ID приложения/игры
     VK_APP_SECRET=...        # защищённый ключ, никому не показывать
     PUBLIC_URL=https://$DOMAIN
     DATA_DIR=$DATA_DIR
     ALLOWED_ORIGINS=https://$DOMAIN

  3. Перезапустить и проверить:
       sudo systemctl restart skynew-pay
       curl -fsS https://$DOMAIN/health
     Если сертификат ещё не выпущен, подождите 1-2 минуты после появления DNS:
       journalctl -u caddy -n 50 --no-pager

  4. ВК, «Размещение»: Web и «Мобильная версия сайта» -> https://$DOMAIN/
     Режим разработки -> https://$DOMAIN/?debug=1

  5. ВК, «Платежи» -> URL для платёжных уведомлений
       https://$DOMAIN/vk/payments
     Версия API 5.132, добавить тестировщиков платежей (админы с >= 1 голосом).

  6. Тестовая покупка от тестировщика: заказ должен появиться в
       curl -fsS "https://$DOMAIN/vk/purchases?..."
     и в логе: journalctl -u skynew-pay -f

  7. Только после успешной тестовой покупки включить платежи в игре:
       js/config.js -> PAYMENTS.url = 'https://$DOMAIN', PAYMENTS.enabled = true
     затем пересобрать dist/ и загрузить js/config.js (или весь dist) на VPS.

EOF

if [ "$OPS_SMOKE_FAILED" -ne 0 ]; then
  warn "Установка завершена, но smoke-тест бэкапа/restore_check не прошёл — исправьте причину и запустите /usr/local/sbin/skynew-backup.sh и skynew-restore-check.sh вручную"
  exit 1
fi
