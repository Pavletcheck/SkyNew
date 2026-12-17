#!/usr/bin/env bash
#
# SkyNew — проверка восстановимости резервной копии (restore check).
#
# Запуск:
#   bash server/deploy/restore_check.sh [--archive FILE] [--dir BACKUP_DIR]
#
# Без --archive берёт самый свежий skynew-pay-*.tar.gz из BACKUP_DIR
# (по умолчанию /var/backups/skynew-pay). Распаковывает во временный каталог,
# при наличии <архив>.sha256 сверяет контрольную сумму, проверяет JSON и
# семантические инварианты (балансы VK = chargeable − refunded, ссылки
# delivered/revoked на существующие заказы, токены web-сейвов, корректность
# счётчиков), печатает сводку и удаляет временный каталог.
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

if command -v cygpath >/dev/null 2>&1; then
  HELP="$(cygpath -u -- "$BACKUP_DIR" 2>/dev/null || true)"
  [ -z "$HELP" ] || BACKUP_DIR="$HELP"
  if [ -n "$ARCHIVE" ]; then
    HELP="$(cygpath -u -- "$ARCHIVE" 2>/dev/null || true)"
    [ -z "$HELP" ] || ARCHIVE="$HELP"
  fi
fi

if [ -z "$ARCHIVE" ]; then
  [ -d "$BACKUP_DIR" ] || die "каталог бэкапов не найден: $BACKUP_DIR"
  ARCHIVE="$(ls -1t -- "$BACKUP_DIR"/skynew-pay-*.tar.gz 2>/dev/null | head -n1 || true)"
  [ -n "$ARCHIVE" ] || die "в $BACKUP_DIR нет архивов skynew-pay-*.tar.gz"
fi
[ -f "$ARCHIVE" ] || die "архив не найден: $ARCHIVE"
ARCHIVE="$(readlink -f -- "$ARCHIVE")"
if command -v cygpath >/dev/null 2>&1; then
  ARCHIVE="$(cygpath -u -- "$ARCHIVE" 2>/dev/null || printf '%s' "$ARCHIVE")"
fi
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
if [ -d "$TMP_DIR/skynew-pay" ]; then
  ROOT="$TMP_DIR/skynew-pay"
elif [ -f "$TMP_DIR/orders.json" ] || [ -f "$TMP_DIR/players.json" ] || \
     [ -f "$TMP_DIR/web.json" ] || [ -d "$TMP_DIR/cloud" ]; then
  ROOT="$TMP_DIR"
else
  FOUND=""
  for probe in orders.json players.json web.json; do
    FOUND="$(find "$TMP_DIR" -maxdepth 4 -type f -name "$probe" -print -quit 2>/dev/null || true)"
    [ -n "$FOUND" ] && break
  done
  if [ -z "$FOUND" ]; then
    FOUND="$(find "$TMP_DIR" -maxdepth 4 -type d -name cloud -print -quit 2>/dev/null || true)"
  fi
  if [ -n "$FOUND" ]; then
    if [ -d "$FOUND" ]; then
      ROOT="$(dirname -- "$FOUND")"
    else
      ROOT="$(dirname -- "$FOUND")"
    fi
  fi
fi
[ -n "$ROOT" ] && [ -d "$ROOT" ] || die "в архиве не найден каталог данных (orders.json/players.json)"

# 3. Семантическая проверка. Node — основной (он есть на сервере), python3 — fallback.
if command -v node >/dev/null 2>&1; then
  if ! node - "$ROOT" <<'NODE'
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = process.argv[2];
const errors = [];
const warnings = [];
function isPlain(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function fail(msg) { errors.push(msg); }
function warn(msg) { warnings.push(msg); }
function parseFile(rel) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) return { exists: false, value: null };
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (e) { fail('не прочитан ' + rel + ': ' + e.message); return { exists: true, value: null, bad: true }; }
  try { return { exists: true, value: JSON.parse(raw) }; }
  catch (e) { fail('невалидный JSON: ' + rel + ': ' + e.message); return { exists: true, value: null, bad: true }; }
}
function toGems(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

/* ---------- VK orders / players ---------- */
let vkOrdersObj = {};
let vkOrderIds = new Set();
let vkOrdersCount = 0;
let playersCount = 0;
const ordersRes = parseFile('orders.json');
let ordersDoc = null;
if (ordersRes.exists) {
  if (!isPlain(ordersRes.value)) {
    fail('orders.json: ожидается объект');
  } else {
    ordersDoc = ordersRes.value;
    if (!isPlain(ordersDoc.orders)) {
      fail('orders.json: поле orders должно быть объектом');
    } else {
      vkOrdersObj = ordersDoc.orders;
      const seenApp = new Set();
      let maxApp = 0;
      for (const key of Object.keys(vkOrdersObj)) {
        const order = vkOrdersObj[key];
        vkOrdersCount += 1;
        vkOrderIds.add(String(key));
        if (order && order.order_id != null) vkOrderIds.add(String(order.order_id));
        if (!isPlain(order)) { fail('orders.json: заказ ' + key + ' не объект'); continue; }
        if (order.status !== 'chargeable' && order.status !== 'refunded') {
          fail('orders.json: заказ ' + key + ' имеет неизвестный статус ' + JSON.stringify(order.status));
        }
        const gems = toGems(order.gems);
        if (gems === null) fail('orders.json: заказ ' + key + ' имеет некорректный gems');
        if (order.app_order_id != null) {
          if (!Number.isInteger(order.app_order_id) || order.app_order_id < 0) {
            fail('orders.json: заказ ' + key + ' имеет некорректный app_order_id');
          } else {
            if (order.app_order_id > maxApp) maxApp = order.app_order_id;
            if (seenApp.has(order.app_order_id)) {
              fail('orders.json: повтор app_order_id=' + order.app_order_id);
            }
            seenApp.add(order.app_order_id);
          }
        }
      }
      if (!Number.isInteger(ordersDoc.seq) || ordersDoc.seq < 0) {
        fail('orders.json: seq должен быть целым >= 0');
      } else if (ordersDoc.seq < maxApp) {
        fail('orders.json: seq=' + ordersDoc.seq + ' меньше максимального app_order_id=' + maxApp);
      }
    }
  }
}

function expectedBalances(doc) {
  const map = new Map();
  if (!doc || !isPlain(doc.orders)) return map;
  const add = (uid, delta) => {
    if (uid == null || uid === '') return;
    const key = String(uid);
    map.set(key, (map.get(key) || 0) + delta);
  };
  for (const order of Object.values(doc.orders)) {
    if (!isPlain(order)) continue;
    const gems = Math.max(0, Math.floor(Number(order.gems) || 0));
    if (order.status === 'chargeable') add(order.user_id, gems);
    else if (order.status === 'refunded') add(order.user_id, -gems);
  }
  /* На случай легаси-структуры с отдельным списком/объектом возвратов. */
  const refunds = doc && doc.refunds;
  const refundList = Array.isArray(refunds) ? refunds : (isPlain(refunds) ? Object.values(refunds) : []);
  for (const refund of refundList) {
    if (!isPlain(refund)) continue;
    const gems = Math.max(0, Math.floor(Number(refund.gems != null ? refund.gems : refund.amount) || 0));
    add(refund.user_id != null ? refund.user_id : refund.userId, -gems);
  }
  /* Баланс = max(0, сумма chargeable − сумма refunded). */
  for (const [uid, value] of Array.from(map.entries())) {
    map.set(uid, Math.max(0, value));
  }
  return map;
}

const expected = expectedBalances(ordersDoc);
const playersRes = parseFile('players.json');
if (playersRes.exists) {
  if (!isPlain(playersRes.value)) {
    fail('players.json: ожидается объект');
  } else if (!isPlain(playersRes.value.players)) {
    fail('players.json: поле players должно быть объектом');
  } else {
    const players = playersRes.value.players;
    for (const key of Object.keys(players)) {
      playersCount += 1;
      const player = players[key];
      if (!isPlain(player)) { fail('players.json: игрок ' + key + ' не объект'); continue; }
      if (typeof player.balance !== 'number' || !Number.isFinite(player.balance) ||
          player.balance < 0 || Math.floor(player.balance) !== player.balance) {
        fail('players.json: игрок ' + key + ' имеет некорректный balance');
        continue;
      }
      const uid = player.vk_user_id != null ? String(player.vk_user_id) : String(key);
      const exp = expected.get(uid) || 0;
      if (player.balance !== exp) {
        fail('players.json: баланс игрока ' + uid + ' = ' + player.balance +
          ', ожидается ' + exp + ' (chargeable − refunded)');
      }
    }
    for (const [uid, exp] of expected) {
      if (exp > 0 && !Object.prototype.hasOwnProperty.call(players, uid)) {
        warn('players.json: нет записи для пользователя ' + uid +
          ' с ожидаемым балансом ' + exp);
      }
    }
  }
}

/* ---------- Prodamus web.json ---------- */
const webRes = parseFile('web.json');
let webOrders = {};
let webOrderRefs = new Set();
let webOrdersCount = 0;
let webRefundedCount = 0;
if (webRes.exists) {
  if (!isPlain(webRes.value)) {
    fail('web.json: ожидается объект');
  } else {
    const doc = webRes.value;
    for (const field of ['orders', 'pending', 'subscriptions']) {
      if (doc[field] != null && !isPlain(doc[field])) {
        fail('web.json: поле ' + field + ' должно быть объектом');
      } else if (doc[field] == null) {
        warn('web.json: нет поля ' + field + ' (легаси-формат — считаю пустым)');
      }
    }
    if (isPlain(doc.orders)) {
      webOrders = doc.orders;
      for (const key of Object.keys(webOrders)) {
        const order = webOrders[key];
        webOrdersCount += 1;
        webOrderRefs.add(String(key));
        if (isPlain(order) && order.order_id != null) webOrderRefs.add(String(order.order_id));
        if (!isPlain(order)) { fail('web.json: заказ ' + key + ' не объект'); continue; }
        if (order.status !== 'chargeable' && order.status !== 'refunded') {
          fail('web.json: заказ ' + key + ' имеет неизвестный статус ' + JSON.stringify(order.status));
        }
        if (order.status === 'refunded') webRefundedCount += 1;
        if (toGems(order.gems) === null) {
          fail('web.json: заказ ' + key + ' имеет некорректный gems');
        }
        if (order.player != null && order.player !== 'deleted' && typeof order.player !== 'string') {
          fail('web.json: заказ ' + key + ' имеет некорректный player');
        }
      }
    }
    if (isPlain(doc.subscriptions)) {
      for (const key of Object.keys(doc.subscriptions)) {
        if (!isPlain(doc.subscriptions[key])) {
          fail('web.json: подписка ' + key + ' не объект');
        }
      }
    }
  }
}

/* ---------- cloud: tokens + saves ---------- */
const cloudDir = path.join(root, 'cloud');
let tokensPlayers = null;
let tokensCount = 0;
let cloudSavesCount = 0;
let cloudFilesCount = 0;
if (fs.existsSync(cloudDir)) {
  let entries = [];
  try { entries = fs.readdirSync(cloudDir).filter((n) => /\.json$/.test(n)).sort(); }
  catch (e) { fail('cloud: не читается каталог: ' + e.message); }
  for (const name of entries) {
    cloudFilesCount += 1;
    const rel = 'cloud/' + name;
    let rec;
    try { rec = JSON.parse(fs.readFileSync(path.join(cloudDir, name), 'utf8')); }
    catch (e) { fail('невалидный JSON: ' + rel + ': ' + e.message); continue; }
    if (!isPlain(rec)) { fail(rel + ': ожидается объект'); continue; }
    if (name === 'tokens.json') {
      if (!isPlain(rec.players)) { fail('cloud/tokens.json: нет объекта players'); continue; }
      tokensPlayers = rec.players;
      for (const key of Object.keys(tokensPlayers)) {
        tokensCount += 1;
        const entry = tokensPlayers[key];
        if (!isPlain(entry)) { fail('cloud/tokens.json: запись ' + key + ' не объект'); continue; }
        if (!/^web:[a-f0-9]{32}$/.test(key)) {
          fail('cloud/tokens.json: некорректный ключ игрока (ожидается web:<32hex>)');
        }
        if (typeof entry.token_hash !== 'string' || !/^[a-f0-9]{64}$/.test(entry.token_hash)) {
          fail('cloud/tokens.json: у ' + key + ' некорректный token_hash');
        }
      }
      continue;
    }
    cloudSavesCount += 1;
    const player = rec.player == null ? '' : String(rec.player);
    if (!player) { fail(rel + ': отсутствует поле player'); continue; }
    if (!Number.isInteger(rec.rev) || rec.rev < 0) {
      fail(rel + ': rev должен быть целым >= 0');
    }
    if (!isPlain(rec.save)) {
      fail(rel + ': поле save должно быть объектом');
    }
    const isVk = player.indexOf('vk:') === 0;
    const isWeb = player.indexOf('web:') === 0;
    if (!isVk && !isWeb) fail(rel + ': неизвестный формат player');
    for (const field of ['delivered', 'revoked']) {
      if (rec[field] == null) continue; /* легаси-записи могли не иметь журнала */
      if (!isPlain(rec[field])) { fail(rel + ': поле ' + field + ' должно быть объектом'); continue; }
      const refSet = isVk ? vkOrderIds : (isWeb ? webOrderRefs : null);
      for (const orderId of Object.keys(rec[field])) {
        if (!refSet) continue;
        if (!refSet.has(String(orderId))) {
          fail(rel + ': ' + field + ' ссылается на несуществующий заказ ' + orderId);
        }
      }
    }
  }
}

if (tokensPlayers) {
  if (fs.existsSync(cloudDir)) {
    for (const name of fs.readdirSync(cloudDir)) {
      if (!/\.json$/.test(name) || name === 'tokens.json') continue;
      let rec;
      try { rec = JSON.parse(fs.readFileSync(path.join(cloudDir, name), 'utf8')); }
      catch (e) { continue; }
      if (!isPlain(rec) || rec.player == null) continue;
      const player = String(rec.player);
      if (player.indexOf('web:') === 0 &&
          !Object.prototype.hasOwnProperty.call(tokensPlayers, player)) {
        fail('cloud/' + name + ': web-сейв ' + player + ' не имеет токена в tokens.json');
      }
    }
  }
} else {
  let hasWebSave = false;
  if (fs.existsSync(cloudDir)) {
    for (const name of fs.readdirSync(cloudDir)) {
      if (!/\.json$/.test(name) || name === 'tokens.json') continue;
      try {
        const rec = JSON.parse(fs.readFileSync(path.join(cloudDir, name), 'utf8'));
        if (isPlain(rec) && typeof rec.player === 'string' && rec.player.indexOf('web:') === 0) {
          hasWebSave = true;
          break;
        }
      } catch (e) { /* ошибка JSON уже учтена выше */ }
    }
  }
  if (hasWebSave) fail('cloud/tokens.json отсутствует, но есть web-сейвы');
}

for (const w of warnings) console.log('[restore-check] WARN: ' + w);
if (errors.length) {
  for (const e of errors) console.error('[restore-check] ERROR: ' + e);
  process.exit(1);
}
console.log('[restore-check] семантика: ok (VK-заказов ' + vkOrdersCount +
  ', игроков ' + playersCount + ', web-заказов ' + webOrdersCount +
  ', возвратов web ' + webRefundedCount + ', облачных сейвов ' + cloudSavesCount +
  ', токенов ' + tokensCount + ')');
NODE
  then
    exit 1
  fi
elif command -v python3 >/dev/null 2>&1; then
  if ! python3 - "$ROOT" <<'PY'
import json, os, sys
root = sys.argv[1]
errors = []
def fail(msg): errors.append(msg)
def is_plain(v): return isinstance(v, dict)
def load(rel):
    p = os.path.join(root, rel)
    if not os.path.exists(p): return None, False
    try:
        with open(p, encoding='utf-8') as f: return json.load(f), True
    except Exception as e:
        fail('невалидный JSON: %s: %s' % (rel, e)); return None, True
orders, has_orders = load('orders.json')
vk_ids = set()
vk_orders = {}
if has_orders:
    if not is_plain(orders) or not is_plain(orders.get('orders')):
        fail('orders.json: ожидается {orders:{...}}')
    else:
        vk_orders = orders['orders']
        if not isinstance(orders.get('seq'), int) or orders.get('seq', -1) < 0:
            fail('orders.json: seq должен быть целым >= 0')
        for key, o in vk_orders.items():
            vk_ids.add(str(key))
            if not is_plain(o):
                fail('orders.json: заказ %s не объект' % key); continue
            if o.get('order_id') is not None: vk_ids.add(str(o.get('order_id')))
            if o.get('status') not in ('chargeable', 'refunded'):
                fail('orders.json: заказ %s имеет неизвестный статус' % key)
def gems_of(o):
    try:
        n = float(o.get('gems'))
        return int(n) if n >= 0 else None
    except Exception: return None
expected = {}
for o in [x for x in vk_orders.values() if is_plain(x)]:
    if o.get('status') not in ('chargeable', 'refunded'): continue
    uid = o.get('user_id')
    if uid is None: continue
    g = gems_of(o)
    if g is None: fail('orders.json: некорректный gems'); continue
    cur = expected.get(str(uid), 0)
    expected[str(uid)] = cur + (g if o['status'] == 'chargeable' else -g)
for k in list(expected):
    expected[k] = max(0, expected[k])
players, has_players = load('players.json')
if has_players:
    if not is_plain(players) or not is_plain(players.get('players')):
        fail('players.json: ожидается {players:{...}}')
    else:
        for key, p in players['players'].items():
            if not is_plain(p):
                fail('players.json: игрок %s не объект' % key); continue
            bal = p.get('balance')
            if not isinstance(bal, (int, float)) or isinstance(bal, bool) or bal < 0 or int(bal) != bal:
                fail('players.json: игрок %s имеет некорректный balance' % key); continue
            uid = str(p.get('vk_user_id') if p.get('vk_user_id') is not None else key)
            exp = expected.get(uid, 0)
            if int(bal) != exp:
                fail('players.json: баланс игрока %s = %s, ожидается %s' % (uid, bal, exp))
web, has_web = load('web.json')
web_ids = set()
if has_web:
    if not is_plain(web):
        fail('web.json: ожидается объект')
    else:
        for fld in ('orders', 'pending', 'subscriptions'):
            if web.get(fld) is not None and not is_plain(web.get(fld)):
                fail('web.json: поле %s должно быть объектом' % fld)
        for key, o in (web.get('orders') or {}).items():
            if not is_plain(o):
                fail('web.json: заказ %s не объект' % key); continue
            web_ids.add(str(key))
            if o.get('order_id') is not None: web_ids.add(str(o.get('order_id')))
            if o.get('status') not in ('chargeable', 'refunded'):
                fail('web.json: заказ %s имеет неизвестный статус' % key)
            if gems_of(o) is None: fail('web.json: заказ %s имеет некорректный gems' % key)
cloud = os.path.join(root, 'cloud')
tokens = None
if os.path.isdir(cloud):
    files = sorted(n for n in os.listdir(cloud) if n.endswith('.json'))
    for name in files:
        try:
            with open(os.path.join(cloud, name), encoding='utf-8') as f: rec = json.load(f)
        except Exception as e:
            fail('невалидный JSON: cloud/%s: %s' % (name, e)); continue
        if not is_plain(rec):
            fail('cloud/%s: ожидается объект' % name); continue
        if name == 'tokens.json':
            if not is_plain(rec.get('players')):
                fail('cloud/tokens.json: нет объекта players'); continue
            tokens = rec['players']
            for key, ent in tokens.items():
                if not is_plain(ent): fail('cloud/tokens.json: запись %s не объект' % key); continue
                if not (key.startswith('web:') and len(key) == 36):
                    fail('cloud/tokens.json: некорректный ключ игрока')
                th = ent.get('token_hash')
                if not isinstance(th, str) or len(th) != 64:
                    fail('cloud/tokens.json: у %s некорректный token_hash' % key)
            continue
        player = str(rec.get('player') or '')
        if not player: fail('cloud/%s: отсутствует player' % name); continue
        if not isinstance(rec.get('rev'), int) or rec.get('rev') < 0:
            fail('cloud/%s: некорректный rev' % name)
        if not is_plain(rec.get('save')): fail('cloud/%s: нет save' % name)
        for fld in ('delivered', 'revoked'):
            val = rec.get(fld)
            if val is None: continue
            if not is_plain(val): fail('cloud/%s: %s не объект' % (name, fld)); continue
            refs = vk_ids if player.startswith('vk:') else (web_ids if player.startswith('web:') else None)
            if refs is None: continue
            for oid in val:
                if str(oid) not in refs:
                    fail('cloud/%s: %s ссылается на несуществующий заказ %s' % (name, fld, oid))
if tokens:
    for name in (sorted(n for n in os.listdir(cloud) if n.endswith('.json')) if os.path.isdir(cloud) else []):
        if name == 'tokens.json': continue
        try:
            with open(os.path.join(cloud, name), encoding='utf-8') as f: rec = json.load(f)
        except Exception: continue
        if isinstance(rec, dict) and str(rec.get('player') or '').startswith('web:') and rec.get('player') not in tokens:
            fail('cloud/%s: web-сейв не имеет токена в tokens.json' % name)
elif os.path.isdir(cloud):
    for name in os.listdir(cloud):
        if not name.endswith('.json') or name == 'tokens.json': continue
        try:
            with open(os.path.join(cloud, name), encoding='utf-8') as f: rec = json.load(f)
        except Exception: continue
        if isinstance(rec, dict) and str(rec.get('player') or '').startswith('web:'):
            fail('cloud/tokens.json отсутствует, но есть web-сейвы'); break
for msg in errors:
    sys.stderr.write('[restore-check] ERROR: ' + msg + '\n')
if errors: sys.exit(1)
print('[restore-check] семантика: ok')
PY
  then
    exit 1
  fi
else
  die "нужен node или python3 для проверки JSON"
fi

TOTAL_FILES="$(find "$ROOT" -type f 2>/dev/null | wc -l | tr -d '[:space:]' || true)"
CLOUD_TOTAL=0
if [ -d "$ROOT/cloud" ]; then
  CLOUD_TOTAL="$(find "$ROOT/cloud" -maxdepth 1 -type f -name '*.json' 2>/dev/null | wc -l | tr -d '[:space:]' || true)"
fi
case "$CLOUD_TOTAL" in ''|*[!0-9]*) CLOUD_TOTAL=0 ;; esac
CLOUD_SAVES="$CLOUD_TOTAL"
if [ -f "$ROOT/cloud/tokens.json" ] && [ "$CLOUD_SAVES" -gt 0 ]; then
  CLOUD_SAVES=$((CLOUD_SAVES - 1))
fi
ORDERS_TOTAL=0
if [ -f "$ROOT/orders.json" ]; then
  if command -v node >/dev/null 2>&1; then
    ORDERS_TOTAL="$(node -e 'const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write(String(Object.keys((j&&j.orders)||{}).length));' "$ROOT/orders.json" 2>/dev/null || echo 0)"
  elif command -v python3 >/dev/null 2>&1; then
    ORDERS_TOTAL="$(python3 -c 'import json,sys; j=json.load(open(sys.argv[1],encoding="utf-8")); print(len((j or {}).get("orders") or {}))' "$ROOT/orders.json" 2>/dev/null || echo 0)"
  fi
fi
case "$ORDERS_TOTAL" in ''|*[!0-9]*) ORDERS_TOTAL="0" ;; esac

printf '%s [restore-check] СВОДКА: архив=%s, файлов=%s, облачных сохранений=%s, VK-заказов=%s — проверка пройдена\n' \
  "$(date -Is)" "$ARCHIVE_NAME" "$TOTAL_FILES" "$CLOUD_SAVES" "$ORDERS_TOTAL"
exit 0
