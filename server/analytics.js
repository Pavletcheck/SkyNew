#!/usr/bin/env node
/* SkyNew — приём анонимной игровой аналитики (без PII и внешних SDK).
 *
 * Маршрут: POST /e   (подключается в server/payments.js)
 *   { "cid": "<32 hex>", "sid": "<16 hex>",
 *     "events": [ { "name": "battle_start", "ts": 1700000000000, "props": { ... } } ] }
 *
 * Контракт:
 *   - только имена из EVENT_NAMES (канонический словарь клиента);
 *   - props — плоские примитивы: до 20 ключей, строки до 120 символов;
 *     вложенные объекты/массивы отбрасываются;
 *   - запрещённые ключи (имя, аватар, vk_user_id, playerId, email, IP,
 *     токены) выкидываются, строки вычищаются от email/IP/32-hex id;
 *   - ts вне окна «48 часов назад … 5 минут вперёд» заменяется серверным.
 *
 * Лимиты: тело 64 КБ, 200 событий за запрос, 60 запросов в минуту на IP.
 * Ответ на успех — 204 No Content (клиент ничего не ждёт).
 *
 * Хранение: DATA_DIR/analytics/YYYY-MM-DD.jsonl (UTC), одна строка —
 * одно событие, запись O_APPEND с правами 0600. Каталог server/data/
 * в .gitignore: пользовательские данные не коммитятся.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const MAX_BODY = 64 * 1024;
const MAX_EVENTS = 200;
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60 * 1000;

const MAX_PROPS = 20;
const MAX_KEY = 32;
const MAX_STR = 120;
const MAX_TS_PAST_MS = 48 * 3600 * 1000;
const MAX_TS_FUTURE_MS = 5 * 60 * 1000;

const NAME_RE = /^[a-z][a-z0-9_]{1,47}$/;
const KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;
const CLIENT_ID_RE = /^[a-f0-9]{32}$/;
const SESSION_ID_RE = /^[a-f0-9]{16}$/;

/* Канонический словарь клиента (js/core/analytics.js). Чужие имена не
   пишем: иначе в логах могли бы оказаться произвольные значения полей. */
const EVENT_NAMES = new Set([
  'session_start',
  'session_end',
  'tutorial_step',
  'tutorial_skip',
  'battle_start',
  'battle_end',
  'store_open',
  'buy_click',
  'payment_start',
  'payment_success',
  'payment_fail',
  'raid_received',
  'cloud_sync_ok',
  'cloud_sync_fail',
  'daily_order',
  'js_error',
  'asset_error',
  'offline_return',
  'consent_accept',
  'play_click',
  'hub_open',
  'hub_tab',
  'reward_claim',
  'reward_grant',
  'daily_claim',
  'order_claim',
  'leaderboard_open',
  'leaderboard_filter',
  'leaderboard_my_rank',
  'snowball_sent',
  'snowball_opened',
  'snowball_blocked',
  'event_open',
  'advent_open',
  'event_track_view',
  'event_track_claim',
  'event_yearbook_open',
  'event_yearbook_share',
  'event_collection_unlock',
  'drift_clear',
  'drift_claim',
  'event_boss_start',
  'event_boss_end',
  'cosmetic_select',
  'return_visit',
  'welcome_back_open',
  'return_gift_claim',
  'return_quest_complete',
  'login_streak_claim',
  'streak_freeze_used',
  'onboard_step',
  'onboard_complete',
  'purchase',
  'refund',
  'charge',
  'payout',
  'subscription_activate',
  'subscription_cancel'
]);

/* Запрещённые ключи props. Сравниваем «плоскую» форму без подчёркиваний,
   поэтому playerId, player_id и player_ID одинаково отбрасываются. */
const BANNED_FLAT = new Set([
  'name', 'nickname', 'username', 'avatar', 'avatars', 'photo',
  'email', 'mail', 'phone', 'tel', 'ip', 'ipaddress', 'remoteaddr',
  'vkuserid', 'userid', 'playerid', 'player', 'playerkey',
  'token', 'authtoken', 'sign', 'signature', 'secret', 'password', 'pass',
  'cookie', 'authorization', 'sessionid', 'sid', 'cid',
  'proto', 'constructor', 'prototype'
]);

const URL_RE = /\bhttps?:\/\/[^\s"'<>]+/gi;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const HEX32_RE = /\b[0-9a-f]{32}\b/gi;
const IPV4_RE = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;
const IPV6_RE = /\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{0,4}\b/gi;
const IDNUM_RE = /\b\d{7,}\b/g;
const CTRL_RE = /[\u0000-\u001f\u007f]+/g;

const RATE_BUCKETS = new Map();

/* ------------------------------------------------------------------ */
/* Утилиты                                                             */
/* ------------------------------------------------------------------ */

function log(message) {
  console.log(new Date().toISOString() + ' ' + message);
}

function requestIp(req) {
  const x = req.headers && (req.headers['x-real-ip'] || req.headers['x-forwarded-for']);
  if (x) return String(x).split(',')[0].trim();
  return req.socket && req.socket.remoteAddress ? String(req.socket.remoteAddress) : 'unknown';
}

function rateAllow(key, limit, windowMs) {
  const now = Date.now();
  let bucket = RATE_BUCKETS.get(key);
  if (!bucket || now - bucket.start >= windowMs) {
    bucket = { start: now, count: 0 };
    RATE_BUCKETS.set(key, bucket);
  }
  bucket.count += 1;
  if (RATE_BUCKETS.size > 5000) {
    for (const [k, v] of RATE_BUCKETS) {
      if (now - v.start > windowMs) RATE_BUCKETS.delete(k);
    }
  }
  return bucket.count <= limit;
}

function resetRateLimit() {
  RATE_BUCKETS.clear();
}

function sendJson(res, status, payload, cors) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const headers = Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }, cors || {});
  res.writeHead(status, headers);
  res.end(body);
}

function sendNoContent(res, cors) {
  res.writeHead(204, Object.assign({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }, cors || {}));
  res.end();
}

/* ------------------------------------------------------------------ */
/* Очистка данных                                                      */
/* ------------------------------------------------------------------ */

function scrub(value) {
  return String(value)
    .replace(URL_RE, '[url]')
    .replace(EMAIL_RE, '[email]')
    .replace(HEX32_RE, '[id]')
    .replace(IPV6_RE, '[ip]')
    .replace(IPV4_RE, '[ip]')
    .replace(IDNUM_RE, '[num]')
    .replace(CTRL_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_STR);
}

function propKey(key) {
  const raw = String(key == null ? '' : key).toLowerCase();
  if (!KEY_RE.test(raw) || raw.length > MAX_KEY) return '';
  if (BANNED_FLAT.has(raw.replace(/_/g, ''))) return '';
  return raw;
}

function propValue(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!isFinite(value)) return null;
    return Math.max(-1e12, Math.min(1e12, Math.round(value * 1000) / 1000));
  }
  if (typeof value === 'string') {
    const text = scrub(value);
    return text ? text : null;
  }
  return null; // объекты, массивы, null, undefined не пишем
}

function sanitizeProps(props) {
  const out = {};
  if (!props || typeof props !== 'object' || Array.isArray(props)) return out;
  const keys = Object.keys(props);
  let n = 0;
  for (let i = 0; i < keys.length && n < MAX_PROPS; i++) {
    const key = propKey(keys[i]);
    if (!key || Object.prototype.hasOwnProperty.call(out, key)) continue;
    const value = propValue(props[keys[i]]);
    if (value === null) continue;
    out[key] = value;
    n += 1;
  }
  return out;
}

function clampTs(value, now) {
  const ts = Number(value);
  if (!isFinite(ts) || ts <= 0) return now;
  if (ts < now - MAX_TS_PAST_MS || ts > now + MAX_TS_FUTURE_MS) return now;
  return Math.round(ts);
}

/* Возвращает нормализованное событие или null, если оно не проходит. */
function sanitizeEvent(raw, now) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim().toLowerCase() : '';
  if (!NAME_RE.test(name) || !EVENT_NAMES.has(name)) return null;
  return {
    ts: clampTs(raw.ts, now == null ? Date.now() : now),
    name: name,
    props: sanitizeProps(raw.props)
  };
}

/* ------------------------------------------------------------------ */
/* Хранилище                                                           */
/* ------------------------------------------------------------------ */

function dayKey(ts) {
  const ms = typeof ts === 'number' && isFinite(ts) ? ts : Date.now();
  return new Date(ms).toISOString().slice(0, 10);
}

function analyticsDir(config) {
  const base = config && config.dataDir
    ? String(config.dataDir)
    : path.join(__dirname, 'data');
  return path.join(base, 'analytics');
}

function analyticsFile(config, ts) {
  return path.join(analyticsDir(config), dayKey(ts) + '.jsonl');
}

/* Одна строка — одно событие. Пишем пакетом через O_APPEND: при сбое
   процесса файл не останется с половиной JSON-строки (кроме последней). */
function appendEvents(config, events, cid, sid) {
  if (!Array.isArray(events) || events.length === 0) return 0;
  const dir = analyticsDir(config);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

  const groups = new Map();
  for (const event of events) {
    const day = dayKey(event.ts);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(event);
  }

  let written = 0;
  for (const [day, list] of groups) {
    let buffer = '';
    for (const event of list) {
      const record = { ts: event.ts, name: event.name };
      if (cid) record.cid = cid;
      if (sid) record.sid = sid;
      record.props = event.props;
      buffer += JSON.stringify(record) + '\n';
    }
    fs.appendFileSync(path.join(dir, day + '.jsonl'), buffer, {
      encoding: 'utf8',
      mode: 0o600,
      flag: 'a'
    });
    written += list.length;
  }
  return written;
}

/* Серверное событие (покупка/возврат/списание/выплата/подписка) в тот же
   дневной JSONL. Никогда не бросает: недоступный каталог аналитики не
   должен ломать платёжный поток. Возвращает true только при записи. */
function appendServerEvent(config, name, props) {
  try {
    if (config && config.analyticsEnabled === false) return false;
    const normalized = typeof name === 'string' ? name.trim().toLowerCase() : '';
    if (!NAME_RE.test(normalized) || !EVENT_NAMES.has(normalized)) return false;
    const event = {
      ts: Date.now(),
      name: normalized,
      props: sanitizeProps(props)
    };
    appendEvents(config || {}, [event], 'server', 'server');
    return true;
  } catch (err) {
    try {
      log('[analytics] server event "' + String(name) + '" не записано: ' +
          (err && err.message ? err.message : String(err)));
    } catch (e) { /* ignore */ }
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;

    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > MAX_BODY) {
        done = true;
        reject(Object.assign(new Error('body_too_large'), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (done) return;
      done = true;
      reject(err);
    });
  });
}

function isJsonContentType(value) {
  const type = String(value || '').toLowerCase();
  if (!type) return true;
  return type.indexOf('application/json') === 0 ||
    type.indexOf('text/plain') === 0 ||
    type.indexOf('+json') !== -1;
}

/* Обработчик маршрута POST /e. Сам отвечает на все ошибки, поэтому
   роутер может просто вызвать его и завершить запрос. */
async function handleAnalytics(req, res, config, cors) {
  const headers = Object.assign({}, cors || {});
  const method = req.method || 'GET';

  if (method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, headers);
    return { accepted: 0, rejected: 0, overflow: 0 };
  }

  if (!rateAllow('analytics:' + requestIp(req), RATE_LIMIT, RATE_WINDOW_MS)) {
    sendJson(res, 429, { ok: false, error: 'rate_limited' }, headers);
    return { accepted: 0, rejected: 0, overflow: 0 };
  }

  if (!isJsonContentType(req.headers && req.headers['content-type'])) {
    sendJson(res, 415, { ok: false, error: 'unsupported_media_type' }, headers);
    return { accepted: 0, rejected: 0, overflow: 0 };
  }

  let raw;
  try {
    raw = await readBody(req);
  } catch (err) {
    const tooLarge = err && err.statusCode === 413;
    sendJson(res, tooLarge ? 413 : 400, {
      ok: false,
      error: tooLarge ? 'body_too_large' : 'bad_request'
    }, headers);
    return { accepted: 0, rejected: 0, overflow: 0 };
  }

  if (!raw || raw.length === 0) {
    sendNoContent(res, headers);
    return { accepted: 0, rejected: 0, overflow: 0 };
  }

  let payload;
  try {
    payload = JSON.parse(raw.toString('utf8'));
  } catch (err) {
    sendJson(res, 400, { ok: false, error: 'bad_json' }, headers);
    return { accepted: 0, rejected: 0, overflow: 0 };
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      !Array.isArray(payload.events)) {
    sendJson(res, 400, { ok: false, error: 'bad_request' }, headers);
    return { accepted: 0, rejected: 0, overflow: 0 };
  }

  const cid = typeof payload.cid === 'string' && CLIENT_ID_RE.test(payload.cid) ? payload.cid : '';
  const sid = typeof payload.sid === 'string' && SESSION_ID_RE.test(payload.sid) ? payload.sid : '';

  const now = Date.now();
  const accepted = [];
  let rejected = 0;
  const events = payload.events;
  const limit = Math.min(events.length, MAX_EVENTS);
  for (let i = 0; i < limit; i++) {
    const event = sanitizeEvent(events[i], now);
    if (event) accepted.push(event);
    else rejected += 1;
  }
  const overflow = Math.max(0, events.length - MAX_EVENTS);

  try {
    appendEvents(config, accepted, cid, sid);
  } catch (err) {
    log('[analytics] запись не удалась: ' + (err && err.message ? err.message : String(err)));
    sendJson(res, 500, { ok: false, error: 'write_failed' }, headers);
    return { accepted: 0, rejected: rejected, overflow: overflow };
  }

  if (rejected || overflow) {
    log('[analytics] пропущено событий: ' + rejected +
        (overflow ? ', сверх лимита: ' + overflow : ''));
  }

  sendNoContent(res, headers);
  return { accepted: accepted.length, rejected: rejected, overflow: overflow };
}

module.exports = {
  handleAnalytics,
  sanitizeEvent,
  sanitizeProps,
  analyticsDir,
  analyticsFile,
  appendEvents,
  appendServerEvent,
  dayKey,
  rateAllow,
  requestIp,
  resetRateLimit,
  EVENT_NAMES,
  MAX_BODY,
  MAX_EVENTS,
  RATE_LIMIT,
  RATE_WINDOW_MS
};
