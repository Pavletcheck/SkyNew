/* SkyNew — проверка Telegram Mini Apps initData и авторизация tg:<id>.
 *
 * Клиент присылает строку Telegram.WebApp.initData в теле запроса:
 *   { tg: { initData: "<raw>" } }
 * Сервер проверяет HMAC-SHA256 по официальному алгоритму Telegram:
 *   secret_key = HMAC_SHA256(key="WebAppData", data=bot_token)
 *   hash = hex(HMAC_SHA256(key=secret_key, data=data_check_string))
 * где data_check_string — все поля initData, кроме hash (и, для совместимости,
 * без signature), отсортированные по имени и склеенные через \n как key=value.
 *
 * Без bot token / подписи / user.id авторизация невозможна.
 * initDataUnsafe с клиента никогда не принимается как доказательство.
 */
'use strict';

const crypto = require('node:crypto');

const TG_PLAYER_RE = /^tg:\d{1,20}$/;
const HASH_RE = /^[0-9a-f]{64}$/;
const MAX_INIT_DATA_BYTES = 16384;
const DEFAULT_MAX_AGE_SEC = 86400; // 24 часа; настраивается TELEGRAM_AUTH_MAX_AGE_SEC
const CLOCK_SKEW_SEC = 300;
const MAX_FIELD_COUNT = 64;
const MAX_VALUE_LEN = 4096;

function safeEqualHex(a, b) {
  const x = String(a || '').toLowerCase();
  const y = String(b || '').toLowerCase();
  if (!HASH_RE.test(x) || !HASH_RE.test(y)) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(x, 'hex'), Buffer.from(y, 'hex'));
  } catch (e) {
    return false;
  }
}

function parseInitData(raw) {
  if (typeof raw !== 'string') return null;
  /* Клиент может прислать строку как есть; редко встречаются ведущие #/? —
     они не являются частью query-string initData. */
  let text = raw.trim();
  if (text.length > MAX_INIT_DATA_BYTES * 3) return null;
  if (text.charAt(0) === '#' || text.charAt(0) === '?') text = text.slice(1);
  if (!text) return null;
  if (Buffer.byteLength(text, 'utf8') > MAX_INIT_DATA_BYTES) return null;

  let sp;
  try {
    sp = new URLSearchParams(text);
  } catch (e) {
    return null;
  }
  const fields = Object.create(null);
  let count = 0;
  const entries = Array.from(sp.entries());
  if (!entries.length || entries.length > MAX_FIELD_COUNT) return null;
  for (const [key, value] of entries) {
    if (!key || key.length > 128) return null;
    if (typeof value !== 'string' || value.length > MAX_VALUE_LEN) return null;
    if (Object.prototype.hasOwnProperty.call(fields, key)) return null;
    fields[key] = value;
    count += 1;
  }
  if (!count) return null;
  const hash = fields.hash;
  if (!HASH_RE.test(String(hash || '').toLowerCase())) return null;
  return { fields, hash: String(hash).toLowerCase() };
}

function checkString(fields, excludeSignature) {
  return Object.keys(fields)
    .filter(function (key) {
      if (key === 'hash') return false;
      if (excludeSignature && key === 'signature') return false;
      return true;
    })
    .sort(function (a, b) { return a < b ? -1 : (a > b ? 1 : 0); })
    .map(function (key) { return key + '=' + fields[key]; })
    .join('\n');
}

function computeHash(botToken, dataCheckString) {
  const secret = crypto.createHmac('sha256', 'WebAppData')
    .update(String(botToken))
    .digest();
  return crypto.createHmac('sha256', secret)
    .update(String(dataCheckString))
    .digest('hex');
}

function parseAuthDate(value) {
  if (typeof value !== 'string' || !/^\d{1,12}$/.test(value)) return 0;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function sanitizeUser(user) {
  const out = {};
  const str = function (v, max) {
    return typeof v === 'string' ? v.slice(0, max) : '';
  };
  out.id = String(user.id);
  if (typeof user.first_name === 'string') out.first_name = str(user.first_name, 64);
  if (typeof user.last_name === 'string') out.last_name = str(user.last_name, 64);
  if (typeof user.username === 'string') out.username = str(user.username, 32);
  if (typeof user.language_code === 'string') out.language_code = str(user.language_code, 16);
  if (typeof user.is_premium === 'boolean') out.is_premium = user.is_premium;
  return out;
}

function validateInitData(raw, botToken, opts) {
  const token = String(botToken == null ? '' : botToken).trim();
  if (!token) return { ok: false, error: 'not_configured' };
  const parsed = parseInitData(raw);
  if (!parsed) return { ok: false, error: 'bad_init_data' };
  const fields = parsed.fields;
  const hash = parsed.hash;

  /* Официальная проверка для бота: все поля кроме hash. Новые версии
     Telegram также добавляют signature; на всякий случай принимаем и
     вариант, где signature не входит в data-check-string. Оба варианта
     требуют знания bot token, поэтому не ослабляют проверку. */
  let valid = safeEqualHex(computeHash(token, checkString(fields, false)), hash);
  if (!valid && Object.prototype.hasOwnProperty.call(fields, 'signature')) {
    valid = safeEqualHex(computeHash(token, checkString(fields, true)), hash);
  }
  if (!valid) return { ok: false, error: 'bad_sign' };

  const authDate = parseAuthDate(fields.auth_date);
  if (!authDate) return { ok: false, error: 'bad_auth_date' };
  const nowMs = opts && opts.nowMs != null && Number.isFinite(Number(opts.nowMs))
    ? Number(opts.nowMs)
    : Date.now();
  const maxAgeSec = opts && opts.maxAgeSec != null && Number.isFinite(Number(opts.maxAgeSec))
    ? Number(opts.maxAgeSec)
    : DEFAULT_MAX_AGE_SEC;
  if (nowMs / 1000 - authDate > maxAgeSec) return { ok: false, error: 'auth_expired' };
  if (authDate * 1000 - nowMs > CLOCK_SKEW_SEC * 1000) return { ok: false, error: 'auth_future' };

  let user = null;
  try {
    user = JSON.parse(String(fields.user || ''));
  } catch (e) {
    return { ok: false, error: 'bad_user' };
  }
  if (!user || typeof user !== 'object' || Array.isArray(user)) {
    return { ok: false, error: 'bad_user' };
  }
  const userId = user.id != null ? String(user.id) : '';
  if (!/^\d{1,20}$/.test(userId)) return { ok: false, error: 'bad_player' };

  return {
    ok: true,
    player: 'tg:' + userId,
    userId: userId,
    user: sanitizeUser(user),
    authDate: authDate,
    queryId: typeof fields.query_id === 'string' ? fields.query_id.slice(0, 128) : '',
    startParam: typeof fields.start_param === 'string' ? fields.start_param.slice(0, 256) : ''
  };
}

function hasTgAuth(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  return Object.prototype.hasOwnProperty.call(obj, 'tg') ||
    Object.prototype.hasOwnProperty.call(obj, 'tgInitData');
}

function tgInitDataFrom(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return '';
  if (typeof obj.tg === 'string') return obj.tg;
  if (obj.tg && typeof obj.tg === 'object' && typeof obj.tg.initData === 'string') {
    return obj.tg.initData;
  }
  if (typeof obj.tgInitData === 'string') return obj.tgInitData;
  return '';
}

module.exports = {
  TG_PLAYER_RE,
  DEFAULT_MAX_AGE_SEC,
  parseInitData,
  validateInitData,
  hasTgAuth,
  tgInitDataFrom,
  computeHash,
  checkString
};
