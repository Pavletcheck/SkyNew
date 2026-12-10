#!/usr/bin/env bash
#
# SkyNew — установка сервера платежей ВКонтакте на Ubuntu 24.04 (VPS reg.ru).
#
# Запуск из корня проекта:
#   sudo bash server/deploy/install.sh pay.example.com [admin@example.com]
#
# Скрипт идемпотентный: повторный запуск обновляет код и конфиги, не трогая
# /etc/skynew-pay.env и /var/lib/skynew-pay. Секреты не создаёт и не печатает,
# SSH-конфиг не меняет.
#
set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"

SERVICE_USER="skynew"
APP_DIR="/opt/skynew-pay"
DATA_DIR="/var/lib/skynew-pay"
ENV_FILE="/etc/skynew-pay.env"
UNIT_FILE="/etc/systemd/system/skynew-pay.service"
CADDY_DIR="/etc/caddy"
CADDYFILE="$CADDY_DIR/Caddyfile"
CADDY_LOG_DIR="/var/log/caddy"
HEALTH_URL="http://127.0.0.1:8787/health"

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
[ "$(id -u)" -eq 0 ] || die "нужны права root: sudo bash server/deploy/install.sh <domain> [email]"

[ -n "$DOMAIN" ] || die "укажите домен: sudo bash server/deploy/install.sh pay.example.com [admin@example.com]"

case "$DOMAIN" in
  http://*|https://*|*/*|*:*) die "домен без схемы, слэшей и порта, например pay.example.com" ;;
esac
printf '%s' "$DOMAIN" | grep -Eq '^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$' \
  || die "некорректный домен: $DOMAIN"
[ -z "$EMAIL" ] || printf '%s' "$EMAIL" | grep -Eq '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' \
  || die "некорректный e-mail: $EMAIL"

[ -f "$SRC_DIR/payments.js" ] || die "не найден $SRC_DIR/payments.js — запускайте скрипт из корня проекта"
[ -f "$SRC_DIR/.env.example" ] || die "не найден $SRC_DIR/.env.example"
[ -f "$SCRIPT_DIR/Caddyfile" ] || die "не найден $SCRIPT_DIR/Caddyfile"
[ -f "$SCRIPT_DIR/skynew-pay.service" ] || die "не найден $SCRIPT_DIR/skynew-pay.service"
command -v systemctl >/dev/null 2>&1 || die "systemd не найден — скрипт рассчитан на Ubuntu 24.04"

log "Домен: $DOMAIN"
[ -n "$EMAIL" ] && log "E-mail для ACME: $EMAIL" || warn "e-mail не указан — Caddy выпустит сертификат без ACME-аккаунта"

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
# 4. Код сервера и systemd unit
###############################################################################
log "Копирую payments.js в $APP_DIR"
install -m 0644 -o root -g root "$SRC_DIR/payments.js" "$APP_DIR/payments.js"
ok "$APP_DIR/payments.js"

log "Устанавливаю $UNIT_FILE"
install -m 0644 -o root -g root "$SCRIPT_DIR/skynew-pay.service" "$UNIT_FILE"

NODE_BIN="$(command -v node)"
if [ "$NODE_BIN" != "/usr/bin/node" ]; then
  warn "node найден в $NODE_BIN, а unit запускает /usr/bin/node"
  if [ ! -e /usr/bin/node ]; then
    ln -s "$NODE_BIN" /usr/bin/node
    ok "создан симлинк /usr/bin/node -> $NODE_BIN"
  fi
fi

###############################################################################
# 5. Caddy: Caddyfile с доменом, валидация, reload
###############################################################################
if ! install -d -m 0750 -o caddy -g caddy "$CADDY_LOG_DIR" 2>/dev/null; then
  install -d -m 0755 "$CADDY_LOG_DIR"
  chown caddy:caddy "$CADDY_LOG_DIR" 2>/dev/null || true
fi
# Файл лога должен быть доступен caddy на запись (dir мог остаться root'овым
# при ручной установке).
touch "$CADDY_LOG_DIR/skynew-pay.log" 2>/dev/null || true
chown caddy:caddy "$CADDY_LOG_DIR/skynew-pay.log" 2>/dev/null || true
chmod 0640 "$CADDY_LOG_DIR/skynew-pay.log" 2>/dev/null || true

TMP_CADDY="$(mktemp)"
TMP_FILES+=("$TMP_CADDY")
sed "s|__DOMAIN__|$DOMAIN|g" "$SCRIPT_DIR/Caddyfile" > "$TMP_CADDY"
if [ -n "$EMAIL" ]; then
  sed -i "s|__EMAIL__|$EMAIL|g" "$TMP_CADDY"
else
  sed -i '/__EMAIL__/d' "$TMP_CADDY"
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
# 6. Firewall (до старта Caddy: ACME нужен входящий 80/tcp)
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
# 7. Сервисы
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

###############################################################################
# 8. Health-check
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
# 9. Что дальше
###############################################################################
SECRET_STATE="пусто"
if grep -Eq '^VK_APP_SECRET=[^[:space:]]+' "$ENV_FILE" 2>/dev/null; then
  SECRET_STATE="задан"
fi

cat <<EOF

$(printf '%s' "$C_OK")Установка завершена.$(printf '%s' "$C_OFF")

  Домен:        https://$DOMAIN
  Код:          $APP_DIR/payments.js
  Данные:       $DATA_DIR
  Env:          $ENV_FILE (600, VK_APP_SECRET: $SECRET_STATE)
  Сервис:       systemctl status skynew-pay
  Логи:         journalctl -u skynew-pay -f
  Caddy-лог:    $CADDY_LOG_DIR/skynew-pay.log

Дальше вручную:

  1. DNS: A-запись $DOMAIN -> IP этого VPS (в панели reg.ru).
     Проверка: dig +short $DOMAIN  (должен быть IP сервера)

  2. Заполнить секреты (не через историю команд, а редактором):
       sudo nano $ENV_FILE
     VK_APP_ID=...            # ID приложения/игры
     VK_APP_SECRET=...        # защищённый ключ, никому не показывать
     PUBLIC_URL=https://$DOMAIN
     DATA_DIR=$DATA_DIR
     ALLOWED_ORIGINS=https://pavletcheck.github.io

  3. Перезапустить и проверить:
       sudo systemctl restart skynew-pay
       curl -fsS https://$DOMAIN/health
     Если сертификат ещё не выпущен, подождите 1-2 минуты после появления DNS:
       journalctl -u caddy -n 50 --no-pager

  4. ВК: Платежи -> URL для платёжных уведомлений
       https://$DOMAIN/vk/payments
     Версия API 5.132, добавить тестировщиков платежей (админы с >= 1 голосом).

  5. Тестовая покупка от тестировщика: заказ должен появиться в
       curl -fsS "https://$DOMAIN/vk/purchases?..."
     и в логе: journalctl -u skynew-pay -f

  6. Только после успешной тестовой покупки включить платежи в игре:
       js/config.js -> PAYMENTS.url = 'https://$DOMAIN', PAYMENTS.enabled = true

EOF
