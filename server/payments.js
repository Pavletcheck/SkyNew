#!/usr/bin/env node
/* SkyNew — минимальный сервер платежей ВКонтакте для магазина алмазов.
 *
 * Только Node.js built-ins (http, crypto, fs, path, querystring, url).
 * Реализует серверную часть продажи виртуальных ценностей ВКонтакте:
 *   - POST /vk/payments   — уведомления VK (get_item, order_status_change)
 *   - GET  /vk/purchases  — заказы пользователя для клиента игры
 *   - GET  /health        — проверка живости
 *   - GET  /static/gem.png — картинка товара для окна покупки
 *
 * Документация VK (проверено 2026-12):
 *   https://dev.vk.com/ru/api/payments/virtual-goods/vk
 *   https://dev.vk.com/ru/api/payments/notifications/vk
 *   https://dev.vk.com/ru/api/payments/notifications/get-item
 *   https://dev.vk.com/ru/api/payments/notifications/order-status-change
 *   https://dev.vk.com/ru/development/launch/launch-params-sign
 *
 * Важно: sig платёжных уведомлений — MD5(отсортированные "k=v" + секрет),
 * а sign параметров запуска — HMAC-SHA256 + base64url. Это разные алгоритмы.
 *
 * Запуск:
 *   node server/payments.js
 *   PORT=8787 VK_APP_ID=... VK_APP_SECRET=... PUBLIC_URL=https://... node server/payments.js
 */
'use strict';

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const querystring = require('querystring');

/* ------------------------------------------------------------------ */
/* Товары                                                              */
/* ------------------------------------------------------------------ */

const MAX_TITLE_LENGTH = 48;

/* Цены в голосах ВКонтакте. Дублируются на клиенте (js/ui/gems.js) только
   для подписи на кнопке; источник истины для выдачи — этот каталог.
   Никогда не берём цену/количество из item_price уведомления. */
const CATALOG = Object.freeze({
  gems_80: Object.freeze({ id: 'gems_80', gems: 80, price: 15, title: '80 алмазов' }),
  gems_240: Object.freeze({ id: 'gems_240', gems: 240, price: 39, title: '240 алмазов' }),
  gems_600: Object.freeze({ id: 'gems_600', gems: 600, price: 89, title: '600 алмазов' }),
  gems_1500: Object.freeze({ id: 'gems_1500', gems: 1500, price: 199, title: '1500 алмазов' })
});

const NOTIFICATION_TYPES = new Set([
  'get_item',
  'get_item_test',
  'order_status_change',
  'order_status_change_test'
]);

const ITEM_CACHE_SECONDS = 3600;

/* 75x75 PNG (алмаз) — чтобы photo_url работал без внешнего хостинга картинок. */
const GEM_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAEsAAABLCAYAAAA4TnrqAAADP0lEQVR42u3bTWtTQRQG4P4ywYXgQhBcKIqIIqIoIooifhD8wCwKAQWLKEVcdOGi4KILF10IXQimWjFatWraxs9ogkYtdGHhlbfMDSdNk8zcm7Z37pyB9w88pOeeOXM6MKBHjx497WfTE5xnVMICanMROUbBLKC2TOIKo2AWUFufIs8omAXUtmcYZBTMAmr7FAqMgllA7XiOG4yCWUDtfIEhRsEsoHaXcJsJHswGau9LDDNBg9lC7X+Fe0ywYC5QB6cxwgQJ5gp1+DXuM8GBxYE6+gajTFBgcaGOv8UDJhiwJFAn32GMCQJsVzkZ1On3eMhkHoxQe2aR2zcXH+rsB4wzmQaTUAfmkT9UiQd1oYxHTGbBoholoY58ROHYJ3eo3CwmmEyCrSzmEurElwyd+uoGdXkOj5nMgXX66kmoM98wfK5qD3VtHkUmU2C92gMJdfE7Ri79sIOqLWGKyQyYbR8loa7WMJqvW0GVTPwHc204JdTgT4wVfvWEmjbxGyxuZy6hrjcwfvN3V6gZE3/Bkl5hJNStP5i487cjVNnET7CkUFGNklB3F1AEVoWqmPgH1i+oqEZJKAAloA3qs4lfYP2GimqUhAIwA7RAVU38AVsrqKhGSSgAFaAJVTfxA2ytoaIaJaEAVIFlpIZJ+sHWCyqqURIKQAPAQm1pOekGW2+oqEZJKACLTKrBNgrKYEiofybpBdtoLMKsxDJ/kvrr6gG2aH5pDVP0tW51AWtCmeKvX8QuYC1Qpr3QXqsDWN18JZtQpoENt4vvAtasURLKXJHCux/2AGupURKKl3BexoOZPFiAtRVzCcUxD8c9mZ9pWYKtWswlFAeJHChmdlrqANbxqyehOKrmyDpzc3hHsK5fPQnFxxA+imTmhScGWM/2QELxuY3Pbt6/HcYEs2oPJBQfdPmw6+2rdFwwlz5KQnFlgKsD3u07JAFzbTglFJdSuJzizSZNUrA4DaeE4toT159Sv6PVD7C4nbmE4mIdF+wyu3jbjzVJL6D6CZb0CuMFlK526z8NpBssOKgkYEFCxQULFioOWNBQrmDBQ7mAKZQDmEI5gCmUA5hCOYAplAOYQjmAKZQDmEI5gCmUnnDOf2317S//mkkEAAAAAElFTkSuQmCC',
  'base64'
);

const BODY_LIMIT = 256 * 1024;

/* ------------------------------------------------------------------ */
/* Конфиг                                                              */
/* ------------------------------------------------------------------ */

function normalizeConfig(source) {
  const env = source || process.env;

  /* Идемпотентность: start()/SDK-клиенты могут передать уже нормализованный
     объект (appSecret, appId, dataDir, ...). Повторная нормализация такого
     объекта потеряла бы секрет и app_id, поэтому возвращаем его как есть. */
  if (isNormalizedConfig(env)) return env;

  const dataDir = env.DATA_DIR
    ? path.resolve(process.cwd(), String(env.DATA_DIR))
    : path.join(__dirname, 'data');

  return {
    port: toInt(env.PORT, 8787),
    host: env.HOST ? String(env.HOST) : '0.0.0.0',
    appId: env.VK_APP_ID == null ? '' : String(env.VK_APP_ID).trim(),
    appSecret: env.VK_APP_SECRET == null ? '' : String(env.VK_APP_SECRET).trim(),
    publicUrl: env.PUBLIC_URL == null ? '' : String(env.PUBLIC_URL).trim().replace(/\/+$/, ''),
    dataDir,
    allowedOrigins: env.ALLOWED_ORIGINS == null || String(env.ALLOWED_ORIGINS).trim() === ''
      ? '*'
      : String(env.ALLOWED_ORIGINS).trim()
  };
}

/* Признак результата normalizeConfig(), а не сырого env: в env таких
   camelCase-полей нет. */
function isNormalizedConfig(value) {
  return !!value && typeof value === 'object' &&
    Object.prototype.hasOwnProperty.call(value, 'appSecret') &&
    Object.prototype.hasOwnProperty.call(value, 'allowedOrigins');
}

function toInt(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

/* ------------------------------------------------------------------ */
/* Хранилище: JSON в DATA_DIR, атомарная запись temp + rename          */
/* ------------------------------------------------------------------ */

class Store {
  constructor(dir) {
    this.dir = dir;
    this.playersFile = path.join(dir, 'players.json');
    this.ordersFile = path.join(dir, 'orders.json');

    fs.mkdirSync(dir, { recursive: true });

    this.players = readJson(this.playersFile, { version: 1, players: {} });
    this.orders = readJson(this.ordersFile, { version: 1, seq: 0, orders: {} });

    if (!this.players || typeof this.players !== 'object' || typeof this.players.players !== 'object') {
      throw new Error('players.json: ожидается объект {players:{...}}');
    }
    if (!this.orders || typeof this.orders !== 'object' ||
        typeof this.orders.orders !== 'object' || !Number.isInteger(this.orders.seq)) {
      throw new Error('orders.json: ожидается объект {seq:number, orders:{...}}');
    }

    this._reconcileBalances();
  }

  /* players.json — кеш баланса. Источник истины — orders.json: при старте
     пересчитываем баланс из заказов, поэтому сбой между записями двух файлов
     не приводит к расхождению. */
  _reconcileBalances() {
    const byUser = new Map();
    for (const key of Object.keys(this.players.players)) {
      const p = this.players.players[key];
      if (!p || typeof p !== 'object') {
        delete this.players.players[key];
        continue;
      }
      p.balance = 0;
      byUser.set(String(p.vk_user_id), p);
    }

    const orders = Object.values(this.orders.orders)
      .filter(Boolean)
      .sort((a, b) => (Number(a.app_order_id) || 0) - (Number(b.app_order_id) || 0));

    let changed = false;
    for (const order of orders) {
      if (order.user_id == null) continue;
      const userId = String(order.user_id);
      let player = byUser.get(userId);
      if (!player) {
        player = this._newPlayer(userId);
        byUser.set(userId, player);
        changed = true;
      }
      const gems = Math.max(0, Math.floor(Number(order.gems) || 0));
      if (order.status === 'chargeable') {
        player.balance += gems;
        changed = true;
      } else if (order.status === 'refunded') {
        player.balance = Math.max(0, player.balance - gems);
        changed = true;
      }
    }

    if (changed) this.savePlayers();
  }

  _newPlayer(userId) {
    const now = new Date().toISOString();
    const player = {
      vk_user_id: toSafeId(userId),
      balance: 0,
      created_at: now,
      updated_at: now
    };
    this.players.players[String(userId)] = player;
    return player;
  }

  ensurePlayer(userId) {
    const key = String(userId);
    const player = this.players.players[key];
    return player && typeof player === 'object' ? player : this._newPlayer(key);
  }

  getBalance(userId) {
    const player = this.players.players[String(userId)];
    return player ? Math.max(0, Math.floor(Number(player.balance) || 0)) : 0;
  }

  listOrders(userId) {
    const key = String(userId);
    const out = [];
    for (const order of Object.values(this.orders.orders)) {
      if (!order || String(order.user_id) !== key) continue;
      out.push({
        order_id: order.order_id,
        item: order.item == null ? null : order.item,
        gems: Math.max(0, Math.floor(Number(order.gems) || 0)),
        status: order.status,
        created_at: order.created_at
      });
    }
    out.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    return out.slice(0, 500);
  }

  /* chargeable: начислить ровно один раз на order_id. */
  charge(params) {
    const orderKey = String(params.order_id);
    const existing = this.orders.orders[orderKey];
    if (existing && typeof existing === 'object') {
      /* Повторное уведомление (в т. ч. после возврата) — не начисляем снова. */
      return { order: existing, duplicate: true };
    }

    const item = CATALOG[params.item];
    if (!item) return { error: 'unknown_item' };

    const userId = String(params.user_id);
    if (!/^\d+$/.test(userId)) return { error: 'bad_user' };

    const now = new Date().toISOString();
    const seq = this.orders.seq + 1;
    const order = {
      order_id: toSafeId(params.order_id),
      app_order_id: seq,
      user_id: toSafeId(userId),
      item: item.id,
      gems: item.gems,
      price: item.price,
      status: 'chargeable',
      test: /_test$/.test(String(params.notification_type || '')),
      site: params.site || null,
      receiver_id: params.receiver_id == null ? null : toSafeId(params.receiver_id),
      vk_item_id: params.item_id || null,
      created_at: fromUnixSeconds(params.date) || now,
      updated_at: now
    };

    this.orders.seq = seq;
    this.orders.orders[orderKey] = order;
    this.saveOrders(); // сначала журнал (источник истины)

    const player = this.ensurePlayer(userId);
    player.balance = Math.max(0, Math.floor(Number(player.balance) || 0) + item.gems);
    player.updated_at = now;
    this.savePlayers();

    return { order };
  }

  /* refunded: откатить начисление, баланс не уходит в минус. */
  refund(params) {
    const orderKey = String(params.order_id);
    const existing = this.orders.orders[orderKey];
    const now = new Date().toISOString();

    if (!existing || typeof existing !== 'object') {
      /* Заказ неизвестен (потеря данных). Вернуть голоса пользователю важнее,
         поэтому отвечаем успехом, но баланс не трогаем — списывать нечего.
         app_order_id всё равно должен быть уникальным, поэтому занимаем seq. */
      this.orders.seq += 1;
      this.saveOrders();
      return { order: null, unknown: true, app_order_id: this.orders.seq };
    }

    if (existing.status === 'refunded') {
      return { order: existing, duplicate: true };
    }

    existing.status = 'refunded';
    existing.refunded_at = now;
    existing.updated_at = now;
    this.saveOrders();

    const player = this.ensurePlayer(String(existing.user_id));
    player.balance = Math.max(0, Math.floor(Number(player.balance) || 0) - Math.max(0, Math.floor(Number(existing.gems) || 0)));
    player.updated_at = now;
    this.savePlayers();

    return { order: existing };
  }

  savePlayers() {
    writeJsonAtomic(this.playersFile, this.players);
  }

  saveOrders() {
    writeJsonAtomic(this.ordersFile, this.orders);
  }
}

function readJson(file, fallback) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return fallback;
    throw err;
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error('Не удалось разобрать ' + file + ': ' + err.message);
  }
}

function writeJsonAtomic(file, value) {
  const data = JSON.stringify(value, null, 2) + '\n';
  const tmp = file + '.tmp-' + process.pid + '-' + crypto.randomBytes(4).toString('hex');
  let fd;
  try {
    fd = fs.openSync(tmp, 'w');
    fs.writeFileSync(fd, data, 'utf8');
    try { fs.fsyncSync(fd); } catch (e) { /* некоторые ФС не поддерживают */ }
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, file);
  } catch (err) {
    if (fd != null) { try { fs.closeSync(fd); } catch (e) { /* ignore */ } }
    try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ }
    throw err;
  }
}

function toSafeId(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : String(value);
}

function fromUnixSeconds(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  const date = new Date(n * 1000);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/* ------------------------------------------------------------------ */
/* Подписи                                                             */
/* ------------------------------------------------------------------ */

/* sig платёжного уведомления: MD5(конкатенация "k=v" по алфавиту, без sig,
   без разделителей, + защищённый ключ). Значения уже URL-декодированы.
   https://dev.vk.com/ru/api/payments/notifications/vk#Подпись параметров */
function notificationSignature(params, secret) {
  const keys = Object.keys(params).filter((key) => key !== 'sig').sort();
  let str = '';
  for (const key of keys) str += key + '=' + params[key];
  return crypto.createHash('md5').update(str + secret, 'utf8').digest('hex');
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a), 'utf8');
  const right = Buffer.from(String(b), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/* sign параметров запуска: только vk_*, сортировка по ключу,
   k=encodeURIComponent(v) через '&', HMAC-SHA256, base64url без '='.
   https://dev.vk.com/ru/development/launch/launch-params-sign */
function launchSignature(searchParams, secret) {
  const entries = [];
  const seen = new Set();
  for (const [key, value] of searchParams) {
    if (!key.startsWith('vk_')) continue;
    if (seen.has(key)) return { ok: false, reason: 'duplicate' };
    seen.add(key);
    entries.push([key, value]);
  }
  if (entries.length === 0) return { ok: false, reason: 'no_vk_params' };

  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  let base;
  try {
    base = entries.map(([key, value]) => key + '=' + encodeURIComponent(value)).join('&');
  } catch (err) {
    return { ok: false, reason: 'bad_encoding' };
  }

  const sign = crypto.createHmac('sha256', secret).update(base, 'utf8')
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const provided = searchParams.get('sign');
  if (!provided || !safeEqual(sign, provided)) {
    return { ok: false, reason: 'bad_sign', sign };
  }

  return { ok: true, sign, params: Object.fromEntries(entries) };
}

/* ------------------------------------------------------------------ */
/* HTTP-утилиты                                                        */
/* ------------------------------------------------------------------ */

function log(message) {
  console.log(new Date().toISOString() + ' ' + message);
}

function sendJson(res, status, payload, cors, extraHeaders) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const headers = Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }, cors || {}, extraHeaders || {});
  res.writeHead(status, headers);
  res.end(body);
}

function vkError(code, message, critical) {
  return { error: { error_code: code, error_msg: message, critical: critical !== false } };
}

function resolveCors(origin, allowed) {
  if (allowed === '*') return { 'Access-Control-Allow-Origin': '*' };
  const list = allowed.split(',').map((s) => s.trim()).filter(Boolean);
  if (!origin) return {};
  if (list.includes(origin)) {
    return { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' };
  }
  return null;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let failed = false;

    req.on('data', (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > BODY_LIMIT) {
        failed = true;
        reject(Object.assign(new Error('Body too large'), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (failed) return;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (failed) return;
      failed = true;
      reject(err);
    });
  });
}

function parseFormBody(raw) {
  if (!raw) return {};
  const parsed = querystring.parse(raw);
  const out = {};
  for (const key of Object.keys(parsed)) {
    const value = parsed[key];
    if (Array.isArray(value)) {
      throw Object.assign(new Error('Duplicate parameter: ' + key), { statusCode: 400 });
    }
    out[key] = value;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Обработчики                                                         */
/* ------------------------------------------------------------------ */

async function handlePayments(req, res, config, store, cors) {
  const contentType = String(req.headers['content-type'] || '');
  if (contentType && !contentType.toLowerCase().startsWith('application/x-www-form-urlencoded')) {
    sendJson(res, 415, vkError(11, 'Ожидается application/x-www-form-urlencoded'), cors);
    return;
  }

  const raw = (await readBody(req)).toString('utf8');
  let params;
  try {
    params = parseFormBody(raw);
  } catch (err) {
    sendJson(res, err.statusCode || 400, vkError(11, 'Некорректное тело запроса'), cors);
    return;
  }

  const type = params.notification_type;
  if (!type) {
    sendJson(res, 400, vkError(11, 'Отсутствует notification_type'), cors);
    return;
  }
  if (!NOTIFICATION_TYPES.has(type)) {
    log('[payments] unknown notification_type=' + type);
    sendJson(res, 400, vkError(11, 'Неизвестный тип уведомления'), cors);
    return;
  }

  if (!config.appSecret) {
    log('[payments] ERROR: VK_APP_SECRET не задан — уведомления отклоняются');
    sendJson(res, 500, vkError(1, 'Сервер не настроен: отсутствует VK_APP_SECRET', false), cors);
    return;
  }

  const expected = notificationSignature(params, config.appSecret);
  if (!params.sig || !safeEqual(expected, params.sig)) {
    log('[payments] bad sig type=' + type + ' order=' + (params.order_id || '-'));
    sendJson(res, 403, vkError(10, 'Несовпадение вычисленной и переданной подписи параметров'), cors);
    return;
  }

  if (config.appId && String(params.app_id) !== String(config.appId)) {
    log('[payments] app_id mismatch: got=' + String(params.app_id) + ' expected=' + config.appId);
    sendJson(res, 403, vkError(11, 'Запрос относится к другому приложению'), cors);
    return;
  }

  if (type === 'get_item' || type === 'get_item_test') {
    handleGetItem(res, params, config, cors);
    return;
  }
  handleOrderStatusChange(res, params, store, cors);
}

function handleGetItem(res, params, config, cors) {
  const item = CATALOG[params.item];
  if (!item) {
    log('[payments] get_item unknown item=' + String(params.item));
    sendJson(res, 200, vkError(20, 'Товара не существует'), cors);
    return;
  }

  const response = {
    item_id: item.id,
    title: item.title.slice(0, MAX_TITLE_LENGTH),
    price: item.price,
    discount: 0,
    expiration: ITEM_CACHE_SECONDS
  };
  if (config.publicUrl) response.photo_url = config.publicUrl + '/static/gem.png';

  log('[payments] get_item item=' + item.id + ' price=' + item.price +
      ' test=' + (params.notification_type === 'get_item_test'));
  sendJson(res, 200, { response }, cors);
}

function handleOrderStatusChange(res, params, store, cors) {
  const status = params.status;

  /* VK присылает числовой order_id; строки вида __proto__ не пускаем. */
  if (!/^\d+$/.test(String(params.order_id == null ? '' : params.order_id))) {
    sendJson(res, 400, vkError(11, 'Некорректный order_id'), cors);
    return;
  }

  if (status === 'chargeable') {
    const result = store.charge(params);
    if (result.error === 'unknown_item') {
      log('[payments] chargeable unknown item=' + String(params.item) + ' order=' + params.order_id);
      sendJson(res, 200, vkError(20, 'Товара не существует'), cors);
      return;
    }
    if (result.error === 'bad_user') {
      sendJson(res, 400, vkError(11, 'Некорректный user_id'), cors);
      return;
    }

    const order = result.order;
    log('[payments] chargeable order=' + order.order_id + ' user=' + order.user_id +
        ' item=' + order.item + ' gems=' + order.gems +
        (result.duplicate ? ' duplicate=1' : '') + (order.test ? ' test=1' : ''));
    sendJson(res, 200, {
      response: { order_id: order.order_id, app_order_id: order.app_order_id }
    }, cors);
    return;
  }

  /* Документация местами пишет 'refund' (пример кода), а таблица параметров —
     'refunded'. Принимаем оба: это всё равно только возврат. */
  if (status === 'refunded' || status === 'refund') {
    const result = store.refund(params);
    const order = result.order;
    const orderId = order ? order.order_id : toSafeId(params.order_id);

    if (result.unknown) {
      log('[payments] refunded UNKNOWN order=' + params.order_id + ' user=' + params.user_id +
          ' — заказ не найден, баланс не изменён');
      sendJson(res, 200, {
        response: { order_id: orderId, app_order_id: result.app_order_id }
      }, cors);
      return;
    }

    log('[payments] refunded order=' + order.order_id + ' user=' + order.user_id +
        ' gems=' + order.gems + (result.duplicate ? ' duplicate=1' : ''));
    sendJson(res, 200, {
      response: { order_id: order.order_id, app_order_id: order.app_order_id }
    }, cors);
    return;
  }

  log('[payments] unknown status=' + String(status) + ' order=' + (params.order_id || '-'));
  sendJson(res, 200, vkError(11, 'Неизвестный статус заказа'), cors);
}

function handlePurchases(res, url, config, store, cors) {
  if (!config.appSecret) {
    sendJson(res, 500, { ok: false, error: 'not_configured' }, cors);
    return;
  }

  const verified = launchSignature(url.searchParams, config.appSecret);
  if (!verified.ok) {
    log('[purchases] bad sign reason=' + verified.reason);
    sendJson(res, 403, { ok: false, error: 'invalid_sign' }, cors);
    return;
  }

  const appId = url.searchParams.get('vk_app_id');
  if (!config.appId || String(appId) !== String(config.appId)) {
    log('[purchases] app_id mismatch: got=' + String(appId));
    sendJson(res, 403, { ok: false, error: 'invalid_app' }, cors);
    return;
  }

  const sign = url.searchParams.get('sign');
  if (!sign) {
    sendJson(res, 403, { ok: false, error: 'invalid_sign' }, cors);
    return;
  }

  const userId = url.searchParams.get('vk_user_id');
  if (!userId || !/^\d+$/.test(userId)) {
    sendJson(res, 400, { ok: false, error: 'invalid_user' }, cors);
    return;
  }

  sendJson(res, 200, {
    ok: true,
    orders: store.listOrders(userId),
    balance: store.getBalance(userId)
  }, cors);
}

function handleStaticGem(res, cors) {
  res.writeHead(200, Object.assign({
    'Content-Type': 'image/png',
    'Content-Length': GEM_PNG.length,
    'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff'
  }, cors || {}));
  res.end(GEM_PNG);
}

/* ------------------------------------------------------------------ */
/* Роутер                                                              */
/* ------------------------------------------------------------------ */

async function handleRequest(req, res, config, store) {
  let url;
  try {
    url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  } catch (err) {
    sendJson(res, 400, { ok: false, error: 'bad_request' }, {});
    return;
  }

  const cors = resolveCors(req.headers.origin, config.allowedOrigins);
  const method = req.method || 'GET';

  if (method === 'OPTIONS') {
    if (cors === null) {
      res.writeHead(403, { 'Content-Length': 0 });
      res.end();
      return;
    }
    res.writeHead(204, Object.assign({}, cors, {
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Accept',
      'Access-Control-Max-Age': '86400',
      'Content-Length': 0
    }));
    res.end();
    return;
  }

  /* Если origin не разрешён — для простых запросов просто не отдаём CORS,
     браузер сам заблокирует ответ. */
  const corsHeaders = cors || {};

  if (url.pathname === '/health') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    sendJson(res, 200, { ok: true }, corsHeaders);
    return;
  }

  if (url.pathname === '/vk/payments') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    await handlePayments(req, res, config, store, corsHeaders);
    return;
  }

  if (url.pathname === '/vk/purchases') {
    if (method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    handlePurchases(res, url, config, store, corsHeaders);
    return;
  }

  if (url.pathname === '/static/gem.png') {
    handleStaticGem(res, corsHeaders);
    return;
  }

  sendJson(res, 404, { ok: false, error: 'not_found' }, corsHeaders);
}

/* ------------------------------------------------------------------ */
/* Публичный API                                                       */
/* ------------------------------------------------------------------ */

function createPaymentsServer(options) {
  const config = normalizeConfig(options);
  const store = new Store(config.dataDir);

  const server = http.createServer((req, res) => {
    handleRequest(req, res, config, store).catch((err) => {
      log('[payments] ERROR ' + (err && err.message ? err.message : String(err)));
      if (res.headersSent) {
        try { res.end(); } catch (e) { /* ignore */ }
        return;
      }
      const status = err && err.statusCode ? err.statusCode : 500;
      sendJson(res, status, vkError(status === 413 ? 11 : 1, 'Внутренняя ошибка сервера', false), {});
    });
  });

  server.config = config;
  server.store = store;
  return server;
}

function start() {
  /* Единственная нормализация — внутри createPaymentsServer. Передаём сырой
     process.env и дальше берём уже готовый config у сервера: иначе повторная
     нормализация потеряла бы appSecret/appId/dataDir. */
  const server = createPaymentsServer(process.env);
  const config = server.config;

  if (!config.appSecret) {
    log('[payments] WARNING: VK_APP_SECRET не задан — платёжные уведомления будут отклоняться');
  }
  if (!config.appId) {
    log('[payments] WARNING: VK_APP_ID не задан — проверка app_id отключена');
  }

  server.listen(config.port, config.host, () => {
    const address = server.address();
    const port = address && typeof address === 'object' ? address.port : config.port;
    log('[payments] listening on http://' + config.host + ':' + port);
    log('[payments] data dir: ' + config.dataDir);
    log('[payments] public url: ' + (config.publicUrl || '(не задан, photo_url отключён)'));
    log('[payments] allowed origins: ' + config.allowedOrigins);
  });

  const shutdown = (signal) => {
    log('[payments] ' + signal + ', остановка');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return server;
}

if (require.main === module) {
  start();
}

module.exports = {
  CATALOG,
  createPaymentsServer,
  normalizeConfig,
  notificationSignature,
  launchSignature,
  Store
};
