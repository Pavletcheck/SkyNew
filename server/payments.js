#!/usr/bin/env node
/* SkyNew — минимальный сервер платежей ВКонтакте для магазина алмазов.
 *
 * Только Node.js built-ins (http, crypto, fs, path, querystring, url).
 * Реализует серверную часть продажи виртуальных ценностей ВКонтакте:
 *   - POST /vk/payments   — уведомления VK (get_item, order_status_change)
 *   - GET  /vk/purchases  — заказы пользователя для клиента игры
 *   - POST /pay/link      — ссылка на оплату Prodamus (карты/СБП)
 *   - GET  /pay/purchases — заказы и подписка по player id
 *   - POST /pay/prodamus/webhook — уведомления Prodamus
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
const {
  CloudStore, handleCloudRequest, parseThFilter, parseLeaderboardScope
} = require('./cloud.js');
const { handlePvpRequest, townHallLevel, authorize } = require('./pvp.js');
const { serverNow, serverDayKey, serverWeekKey } = require('./time.js');
const eventsModule = require('./events.js');
const cosmeticsModule = require('./cosmetics.js');
const snowballModule = require('./snowball.js');
const clansModule = require('./clans.js');
const telegram = require('./telegram.js');

/* Аналитика: модуль создаёт отдельный агент. Require ленивый и в try/catch —
   если server/analytics.js ещё нет, /e отвечает 200 {ok:true, disabled:true}
   и сервер платежей продолжает работать. */
let analyticsModule;
function loadAnalyticsModule() {
  if (analyticsModule === undefined) {
    try {
      analyticsModule = require('./analytics.js');
    } catch (err) {
      if (!err || err.code !== 'MODULE_NOT_FOUND') {
        log('[analytics] не удалось загрузить server/analytics.js: ' + (err && err.message));
      }
      analyticsModule = null;
    }
  }
  return analyticsModule || null;
}

function loadAnalytics() {
  const mod = loadAnalyticsModule();
  return mod && typeof mod.handleAnalytics === 'function' ? mod : null;
}

/* Серверное событие аналитики (покупка/возврат/списание/подписка).
   Никогда не ломает платёжный поток: при любой ошибке — только warning. */
function trackServerEvent(config, name, props) {
  try {
    if (!config || config.analyticsEnabled === false) return false;
    const mod = loadAnalyticsModule();
    if (!mod || typeof mod.appendServerEvent !== 'function') return false;
    return mod.appendServerEvent(config, name, props) === true;
  } catch (err) {
    log('[analytics] server event "' + String(name) + '" не записано: ' +
        (err && err.message ? err.message : String(err)));
    return false;
  }
}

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

/* Цены в рублях для Prodamus (карты/СБП). Отдельный каталог: рублёвые
   заказы не смешиваются с VK-голосами и живут в отдельном web.json.
   Цена берётся только отсюда, из запроса клиента принимается лишь sku. */
const PRODAMUS_CATALOG = Object.freeze({
  gems_80: Object.freeze({ id: 'gems_80', gems: 80, price: 99, kind: 'gems', title: '80 алмазов' }),
  gems_240: Object.freeze({ id: 'gems_240', gems: 240, price: 249, kind: 'gems', title: '240 алмазов' }),
  gems_600: Object.freeze({ id: 'gems_600', gems: 600, price: 549, kind: 'gems', title: '600 алмазов' }),
  gems_1500: Object.freeze({ id: 'gems_1500', gems: 1500, price: 1199, kind: 'gems', title: '1500 алмазов' }),
  sub_sky: Object.freeze({ id: 'sub_sky', gems: 0, price: 249, kind: 'subscription', title: 'Подписка SkyNew' })
});

/* Подписка: первое успешное списание даёт 300 алмазов, продления — 200. */
const SUB_FIRST_GEMS = 300;
const SUB_RENEWAL_GEMS = 200;

const PRODAMUS_FETCH_TIMEOUT_MS = 8000;
const PENDING_TTL_MS = 30 * 24 * 3600 * 1000;

/* Простые лимиты запросов (правила ВК 1.2.6). In-memory, на процесс:
   для одного VPS этого достаточно; при нескольких процессах нужен Redis. */
const RATE_BUCKETS = new Map();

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

function rateLimited(res, corsHeaders) {
  sendJson(res, 429, { ok: false, error: 'rate_limited' }, corsHeaders);
}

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
      : String(env.ALLOWED_ORIGINS).trim(),
    prodamusFormUrl: env.PRODAMUS_FORM_URL == null
      ? ''
      : String(env.PRODAMUS_FORM_URL).trim().replace(/\/+$/, ''),
    prodamusSecret: env.PRODAMUS_SECRET == null ? '' : String(env.PRODAMUS_SECRET).trim(),
    prodamusSys: env.PRODAMUS_SYS == null ? '' : String(env.PRODAMUS_SYS).trim(),
    prodamusSubscriptionId: env.PRODAMUS_SUBSCRIPTION_ID == null
      ? ''
      : String(env.PRODAMUS_SUBSCRIPTION_ID).trim(),
    prodamusTestMode: /^(1|true|yes|on)$/i.test(
      String(env.PRODAMUS_TEST_MODE == null ? '' : env.PRODAMUS_TEST_MODE).trim()
    ),
    /* Секрет шифрования непрозрачных PvP-токенов соперника. Отдельный
       PVP_TOKEN_SECRET предпочтителен; иначе pvp.js берёт VK_APP_SECRET /
       PRODAMUS_SECRET, а без них — случайный секрет процесса. */
    pvpTokenSecret: env.PVP_TOKEN_SECRET == null ? '' : String(env.PVP_TOKEN_SECRET).trim(),
    cloudMaxBytes: toInt(env.CLOUD_MAX_BYTES, 512 * 1024) || 512 * 1024,
    /* Kill switch новых платежей по каналам: 1/true/on — канал выключен.
       Возвраты и уже созданные платежи продолжают обрабатываться. */
    killVkPayments: /^(1|true|yes|on)$/i.test(
      String(env.KILL_VK_PAYMENTS == null ? '' : env.KILL_VK_PAYMENTS).trim()
    ),
    killWebPayments: /^(1|true|yes|on)$/i.test(
      String(env.KILL_WEB_PAYMENTS == null ? '' : env.KILL_WEB_PAYMENTS).trim()
    ),
    /* Кланы: аварийное отключение мутаций и отдельно войны кланов. */
    clansDisabled: /^(1|true|yes|on)$/i.test(
      String(env.CLANS_DISABLED == null ? '' : env.CLANS_DISABLED).trim()
    ),
    clanWarDisabled: /^(1|true|yes|on)$/i.test(
      String(env.CLAN_WAR_DISABLED == null ? '' : env.CLAN_WAR_DISABLED).trim()
    ),
    /* Telegram Mini Apps: токен бота нужен только серверу для проверки
       initData. Пусто — /tg/auth и tg-авторизация отвечают not_configured. */
    telegramBotToken: env.TELEGRAM_BOT_TOKEN == null
      ? ''
      : String(env.TELEGRAM_BOT_TOKEN).trim(),
    telegramAuthMaxAgeSec: (function () {
      const v = parseNonNegativeInt(env.TELEGRAM_AUTH_MAX_AGE_SEC, 86400);
      return v > 0 ? v : 86400;
    })(),
    /* Минимальный свободный объём диска для /health (МБ, по умолчанию 64). */
    minFreeMb: parseNonNegativeInt(env.MIN_FREE_MB, 64),
    /* ANALYTICS_DISABLED=1 — не писать серверные события аналитики. */
    analyticsEnabled: !/^(1|true|yes|on)$/i.test(
      String(env.ANALYTICS_DISABLED == null ? '' : env.ANALYTICS_DISABLED).trim()
    ),
    /* /metrics: токен (если задан — обязателен) и каталог бэкапов для
       показателя свежести. Без METRICS_TOKEN доступен только напрямую с
       loopback (не через reverse proxy). */
    metricsToken: env.METRICS_TOKEN == null ? '' : String(env.METRICS_TOKEN).trim(),
    backupDir: env.BACKUP_DIR
      ? path.resolve(process.cwd(), String(env.BACKUP_DIR))
      : '/var/backups/skynew-pay'
  };
}

function parseNonNegativeInt(value, fallback) {
  if (value == null || String(value).trim() === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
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
    this.webFile = path.join(dir, 'web.json');

    fs.mkdirSync(dir, { recursive: true });

    this.players = readJson(this.playersFile, { version: 1, players: {} });
    this.orders = readJson(this.ordersFile, { version: 1, seq: 0, orders: {} });
    this.web = readJson(this.webFile, { version: 1, orders: {}, pending: {}, subscriptions: {} });

    if (!this.players || typeof this.players !== 'object' || typeof this.players.players !== 'object') {
      throw new Error('players.json: ожидается объект {players:{...}}');
    }
    if (!this.orders || typeof this.orders !== 'object' ||
        typeof this.orders.orders !== 'object' || !Number.isInteger(this.orders.seq)) {
      throw new Error('orders.json: ожидается объект {seq:number, orders:{...}}');
    }
    if (!this.web || typeof this.web !== 'object' || Array.isArray(this.web) ||
        !isPlainObject(this.web.orders) || !isPlainObject(this.web.pending) ||
        !isPlainObject(this.web.subscriptions)) {
      throw new Error('web.json: ожидается объект {orders:{}, pending:{}, subscriptions:{}}');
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

  /* ------------------------------------------------------------------ */
  /* Prodamus (карты/СБП). Отдельный web.json — не смешивать с VK.       */
  /* ------------------------------------------------------------------ */

  /* Запомнить заказ до редиректа на платёжную страницу. В webhook Prodamus
     вернёт наш номер как order_num — по нему восстановим sku и игрока. */
  webPending(orderNum, data) {
    const key = String(orderNum);
    const now = new Date().toISOString();
    this.web.pending[key] = {
      player: String(data.player || ''),
      sku: String(data.sku || ''),
      kind: String(data.kind || ''),
      created_at: data.created_at || now
    };

    /* Чистим зависшие pending: Prodamus может не прислать webhook. */
    const cutoff = Date.now() - PENDING_TTL_MS;
    for (const pendingKey of Object.keys(this.web.pending)) {
      const entry = this.web.pending[pendingKey];
      const at = entry && typeof entry === 'object' ? Date.parse(entry.created_at) : NaN;
      if (!entry || typeof entry !== 'object' || !Number.isFinite(at) || at < cutoff) {
        delete this.web.pending[pendingKey];
      }
    }

    this.saveWeb();
  }

  webGetPending(orderNum) {
    const entry = this.web.pending[String(orderNum)];
    return entry && typeof entry === 'object' ? entry : null;
  }

  /* Идемпотентное начисление: ключ — order_id (+ payment_num у подписки). */
  webCharge(params) {
    const key = String(params.key);
    const existing = this.web.orders[key];
    if (existing && typeof existing === 'object') {
      return { order: existing, duplicate: true };
    }

    const now = new Date().toISOString();
    const order = {
      order_id: String(params.order_id),
      player: String(params.player),
      item: String(params.sku),
      gems: Math.max(0, Math.floor(Number(params.gems) || 0)),
      status: 'chargeable',
      kind: params.kind || null,
      test: params.test === true,
      subscription_id: params.subscription_id == null ? null : String(params.subscription_id),
      payment_num: params.payment_num == null ? null : String(params.payment_num),
      created_at: params.created_at || now,
      updated_at: now
    };

    this.web.orders[key] = order;
    this.saveWeb();
    return { order };
  }

  /* Поиск веб-заказа по order_id/order_num из уведомления о возврате.
     Ключ журнала у подписки — order_id:payment_num, поэтому сначала
     проверяем точное совпадение ключа, потом сканируем по order_id. */
  webFindOrder(orderNum, orderId) {
    const byKey = [orderNum, orderId]
      .filter((value) => value != null && value !== '')
      .map((value) => String(value));
    for (const key of byKey) {
      const order = this.web.orders[key];
      if (order && typeof order === 'object') return { key, order };
    }
    for (const key of Object.keys(this.web.orders)) {
      const order = this.web.orders[key];
      if (!order || typeof order !== 'object') continue;
      if (String(order.order_id) === byKey[0] || String(order.order_id) === byKey[1]) {
        return { key, order };
      }
    }
    /* Подписочные ключи: order_id:payment_num. */
    for (const key of Object.keys(this.web.orders)) {
      const base = String(key).split(':')[0];
      if (byKey.indexOf(base) < 0) continue;
      const order = this.web.orders[key];
      if (order && typeof order === 'object') return { key, order };
    }
    return null;
  }

  /* Возврат веб-заказа: идемпотентно, журнал сохраняется для бухгалтерии. */
  webRefund(key) {
    const order = this.web.orders[String(key)];
    if (!order || typeof order !== 'object') return { ok: false, error: 'not_found' };
    if (order.status === 'refunded') return { ok: true, order, duplicate: true };
    const now = new Date().toISOString();
    order.status = 'refunded';
    order.refunded_at = now;
    order.updated_at = now;
    this.saveWeb();
    return { ok: true, order };
  }

  webListOrders(player) {    const key = String(player);
    const out = [];
    /* order_id для клиента — ключ журнала: у подписки это
       order_id:payment_num, поэтому каждое продление уникально. */
    for (const orderKey of Object.keys(this.web.orders)) {
      const order = this.web.orders[orderKey];
      if (!order || typeof order !== 'object' || String(order.player) !== key) continue;
      out.push({
        order_id: orderKey,
        item: order.item,
        gems: Math.max(0, Math.floor(Number(order.gems) || 0)),
        status: order.status,
        created_at: order.created_at
      });
    }
    out.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    return out.slice(0, 500);
  }

  webSubscription(player) {
    const record = this.web.subscriptions[String(player)];
    if (!record || typeof record !== 'object') return null;
    return {
      active: record.active !== false,
      plan: record.plan || 'sub_sky',
      next_payment: record.next_payment == null ? null : String(record.next_payment),
      payment_num: record.payment_num == null ? null : Number(record.payment_num)
    };
  }

  webSetSubscription(player, data) {
    const key = String(player);
    const now = new Date().toISOString();
    const prev = isPlainObject(this.web.subscriptions[key]) ? this.web.subscriptions[key] : null;
    const src = data && typeof data === 'object' ? data : {};

    const record = {
      active: src.active === false ? false : true,
      plan: 'sub_sky',
      subscription_id: src.subscription_id != null
        ? String(src.subscription_id)
        : (prev && prev.subscription_id != null ? String(prev.subscription_id) : null),
      next_payment: src.next_payment != null && src.next_payment !== ''
        ? String(src.next_payment)
        : (prev && prev.next_payment != null ? String(prev.next_payment) : null),
      payment_num: src.payment_num != null && Number.isFinite(Number(src.payment_num))
        ? Number(src.payment_num)
        : (prev && prev.payment_num != null ? Number(prev.payment_num) : null),
      created_at: prev && prev.created_at ? prev.created_at : now,
      updated_at: now
    };

    this.web.subscriptions[key] = record;
    this.saveWeb();
    return record;
  }

  webDeactivateSubscription(player) {
    const key = String(player);
    const now = new Date().toISOString();
    const prev = isPlainObject(this.web.subscriptions[key]) ? this.web.subscriptions[key] : null;
    const record = Object.assign({
      plan: 'sub_sky',
      subscription_id: null,
      next_payment: null,
      payment_num: null,
      created_at: now
    }, prev || {}, { active: false, plan: 'sub_sky', updated_at: now });

    this.web.subscriptions[key] = record;
    this.saveWeb();
    return record;
  }

  webFindPlayerBySubscription(id) {
    if (id == null || id === '') return null;
    const target = String(id);
    let inactive = null;
    for (const player of Object.keys(this.web.subscriptions)) {
      const record = this.web.subscriptions[player];
      if (!record || typeof record !== 'object') continue;
      if (String(record.subscription_id == null ? '' : record.subscription_id) !== target) continue;
      if (record.active !== false) return player;
      if (!inactive) inactive = player;
    }
    return inactive;
  }

  /* Удаление данных игрока по требованию (правила ВК 1.1.10).
     Сейв и токен удаляет CloudStore; здесь обезличиваем покупки,
     сохраняя записи для бухгалтерии. */
  forgetPlayer(playerKey) {
    const key = String(playerKey || '');
    const now = new Date().toISOString();

    if (key.indexOf('web:') === 0) {
      const token = key.slice(4);
      let changed = false;
      for (const orderKey of Object.keys(this.web.orders)) {
        const order = this.web.orders[orderKey];
        if (!order || String(order.player) !== token) continue;
        order.player = 'deleted';
        order.deleted_at = now;
        order.updated_at = now;
        changed = true;
      }
      for (const pendingKey of Object.keys(this.web.pending)) {
        const entry = this.web.pending[pendingKey];
        if (!entry || String(entry.player) !== token) continue;
        delete this.web.pending[pendingKey];
        changed = true;
      }
      if (this.web.subscriptions[token]) {
        delete this.web.subscriptions[token];
        changed = true;
      }
      if (changed) this.saveWeb();
      return { ok: true };
    }

    if (key.indexOf('vk:') === 0) {
      const userId = key.slice(3);
      let changed = false;
      for (const orderKey of Object.keys(this.orders.orders)) {
        const order = this.orders.orders[orderKey];
        if (!order || String(order.user_id) !== userId) continue;
        order.user_id = null;
        order.deleted_at = now;
        order.updated_at = now;
        changed = true;
      }
      if (changed) this.saveOrders();
      if (this.players.players[userId]) {
        delete this.players.players[userId];
        this.savePlayers();
      }
      return { ok: true };
    }

    return { ok: false, error: 'bad_player' };
  }

  saveWeb() {
    writeJsonAtomic(this.webFile, this.web);
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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

/* Подпись Prodamus: значения → строки, рекурсивная сортировка ключей
   объектов (массивы сохраняют порядок), JSON.stringify, экранирование
   всех '/' как '\/', HMAC-SHA256 с секретом страницы, hex.
   Алгоритм из документации Prodamus для формы и уведомлений. */
function prodamusSignature(data, secret) {
  const json = JSON.stringify(sortKeysDeep(data)).replace(/\//g, '\\/');
  return crypto.createHmac('sha256', String(secret)).update(json, 'utf8').digest('hex');
}

function sortKeysDeep(value) {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (isPlainObject(value)) {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = sortKeysDeep(value[key]);
    return out;
  }
  return value == null ? '' : String(value);
}

/* Проверка подписи уведомления. Сравнение — timingSafeEqual. */
function prodamusVerify(data, signature, secret) {
  if (signature == null || signature === '') return false;
  const expected = prodamusSignature(data, secret);
  return safeEqual(expected, String(signature).trim().toLowerCase());
}

/* application/x-www-form-urlencoded с bracket-ключами
   (products[0][sku]=...) → nested-объект; числовые ключи 0..n-1 → массивы. */
function parseBracketForm(raw) {
  if (!raw) return {};
  const params = raw instanceof URLSearchParams ? raw : new URLSearchParams(String(raw));
  const root = {};
  for (const [key, value] of params) assignBracket(root, key, value);
  return bracketArrays(root);
}

function splitBracketKey(key) {
  const head = String(key).match(/^([^\[\]]+)/);
  if (!head) return null;
  const parts = [head[1]];
  const rest = String(key).slice(head[1].length);
  const re = /\[([^\]]*)\]/g;
  let match;
  while ((match = re.exec(rest)) !== null) parts.push(match[1]);
  return parts;
}

function assignBracket(root, key, value) {
  const parts = splitBracketKey(key);
  if (!parts || parts.length === 0) return;

  let node = root;
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    const last = i === parts.length - 1;

    if (part === '') {
      if (!Array.isArray(node)) return; // key[]= без массива-родителя
      if (last) {
        node.push(value);
        return;
      }
      const child = {};
      node.push(child);
      node = child;
      continue;
    }

    if (last) {
      node[part] = value;
      return;
    }

    let next = node[part];
    const nextIsIndex = parts[i + 1] === '' || /^\d+$/.test(parts[i + 1]);
    if (!isPlainObject(next) && !Array.isArray(next)) {
      next = nextIsIndex ? [] : {};
      node[part] = next;
    }
    node = next;
  }
}

function bracketArrays(value) {
  if (Array.isArray(value)) return value.map(bracketArrays);
  if (!isPlainObject(value)) return value;

  const keys = Object.keys(value);
  const out = {};
  for (const key of keys) out[key] = bracketArrays(value[key]);

  if (keys.length > 0 && keys.every((key) => /^\d+$/.test(key))) {
    const nums = keys.map(Number).sort((a, b) => a - b);
    if (nums.every((n, idx) => n === idx)) return nums.map((n) => out[String(n)]);
  }
  return out;
}

/* nested-объект → application/x-www-form-urlencoded (bracket-ключи). */
function flattenForm(data) {
  const params = new URLSearchParams();
  const walk = (value, key) => {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) walk(value[i], key + '[' + i + ']');
      return;
    }
    if (isPlainObject(value)) {
      for (const childKey of Object.keys(value)) {
        walk(value[childKey], key === '' ? childKey : key + '[' + childKey + ']');
      }
      return;
    }
    params.append(key, value == null ? '' : String(value));
  };

  walk(data, '');
  return params.toString();
}

/* ------------------------------------------------------------------ */
/* HTTP-утилиты                                                        */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Health, лидерборд, статус платежей                                  */
/* ------------------------------------------------------------------ */

const HEALTH_TTL_MS = 5000;
const DEFAULT_MIN_FREE_MB = 64;
const HEALTH_CACHE = new WeakMap();
const HEALTH_FALLBACK = { at: 0, result: null, lastLoggedError: '' };

function healthCacheEntry(config) {
  if (config && (typeof config === 'object' || typeof config === 'function')) {
    let entry = HEALTH_CACHE.get(config);
    if (!entry) {
      entry = { at: 0, result: null, lastLoggedError: '' };
      HEALTH_CACHE.set(config, entry);
    }
    return entry;
  }
  return HEALTH_FALLBACK;
}

function probeHealth(config) {
  const dir = config && config.dataDir
    ? String(config.dataDir)
    : path.join(__dirname, 'data');
  const probe = path.join(dir, '.health-' + process.pid + '-' +
    crypto.randomBytes(4).toString('hex'));
  try {
    const fd = fs.openSync(probe, 'w');
    try { fs.writeSync(fd, 'ok'); } finally { fs.closeSync(fd); }
    try { fs.unlinkSync(probe); } catch (e) { /* не критично */ }
  } catch (err) {
    return { status: 503, payload: { ok: false, error: 'data_dir_unwritable' } };
  }

  try {
    if (typeof fs.statfsSync === 'function') {
      const st = fs.statfsSync(dir);
      const bsize = Number(st && st.bsize);
      const bavail = Number(st && (st.bavail != null ? st.bavail : st.bfree));
      if (Number.isFinite(bsize) && bsize > 0 && Number.isFinite(bavail) && bavail >= 0) {
        const freeMb = Math.floor((bavail * bsize) / (1024 * 1024));
        const minFreeMb = config && config.minFreeMb != null &&
          Number.isFinite(Number(config.minFreeMb))
          ? Math.max(0, Math.floor(Number(config.minFreeMb)))
          : DEFAULT_MIN_FREE_MB;
        if (freeMb < minFreeMb) {
          return {
            status: 503,
            payload: { ok: false, error: 'disk_low', freeMb: freeMb, minFreeMb: minFreeMb }
          };
        }
      }
    }
  } catch (err) {
    /* statfs недоступен на некоторых ФС — не валим health из-за этого. */
  }

  return { status: 200, payload: { ok: true } };
}

function healthResult(config) {
  const entry = healthCacheEntry(config);
  const now = Date.now();
  if (entry.result && now - entry.at < HEALTH_TTL_MS) return entry.result;
  const result = probeHealth(config);
  entry.at = now;
  entry.result = result;
  return result;
}

function handleHealth(res, config, corsHeaders) {
  const result = healthResult(config);
  const entry = healthCacheEntry(config);
  if (result.status === 200) {
    entry.lastLoggedError = '';
  } else {
    const errorKey = String((result.payload && result.payload.error) || 'error');
    if (entry.lastLoggedError !== errorKey) {
      entry.lastLoggedError = errorKey;
      log('[health] ' + errorKey +
          (result.payload && result.payload.freeMb != null
            ? ' freeMb=' + result.payload.freeMb + ' minFreeMb=' + result.payload.minFreeMb
            : ''));
    }
  }
  sendJson(res, result.status, result.payload, corsHeaders);
}

const LEADERBOARD_LIMIT = 50;
const LEADERBOARD_LEAGUES = [
  { min: 0, name: 'Лига Бриза' },
  { min: 400, name: 'Лига Ветров' },
  { min: 1000, name: 'Лига Гроз' },
  { min: 1800, name: 'Небесная лига' },
  { min: 3000, name: 'Легенды небес' }
];

function leaderboardLeague(trophies) {
  let name = LEADERBOARD_LEAGUES[0].name;
  for (let i = 0; i < LEADERBOARD_LEAGUES.length; i++) {
    if (trophies >= LEADERBOARD_LEAGUES[i].min) name = LEADERBOARD_LEAGUES[i].name;
  }
  return name;
}

/* Топ-N (по умолчанию 50, не больше LEADERBOARD_LIMIT) только по публичным
   полям: без player/token/сейва/ресурсов. options: {scope, th}. */
function buildLeaderboard(cloud, limit, options) {
  const max = Number.isFinite(Number(limit))
    ? Math.max(1, Math.min(LEADERBOARD_LIMIT, Math.floor(Number(limit))))
    : LEADERBOARD_LIMIT;
  const opts = options || {};
  const scope = opts.scope === 'week' ? 'week' : 'all';
  const th = parseThFilter(opts.th != null ? opts.th : '');
  try {
    if (cloud && typeof cloud.getLeaderboard === 'function') {
      const cachedBoard = cloud.getLeaderboard('public', max, {
        scope: scope, th: th.ok && th.active ? th.label : ''
      });
      if (cachedBoard && Array.isArray(cachedBoard.players)) return cachedBoard;
    }
  } catch (err) { /* fallback на полный скан ниже */ }
  let records = [];
  try {
    if (cloud && typeof cloud.saves === 'function') records = cloud.saves();
  } catch (err) {
    records = [];
  }
  const nowMs = Date.now();
  const weekKey = serverWeekKey(nowMs);
  const list = [];
  if (Array.isArray(records)) {
    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      if (!record || !isPlainObject(record.save)) continue;
      const save = record.save;
      const trophiesRaw = save.trophies == null ? 0 : Number(save.trophies);
      if (!Number.isFinite(trophiesRaw) || trophiesRaw < 0 || trophiesRaw > 10000000) continue;
      const thLevel = townHallLevel(save);
      if (!Number.isFinite(thLevel) || thLevel < 1) continue;
      const thValue = Math.max(1, Math.min(100, Math.floor(thLevel)));
      if (th.ok && th.active && (thValue < th.min || thValue > th.max)) continue;
      const xpRaw = save.xp == null ? 0 : Number(save.xp);
      const xp = Number.isFinite(xpRaw) && xpRaw >= 0 && xpRaw <= 1000000000
        ? Math.floor(xpRaw) : 0;
      const name = typeof save.name === 'string' && save.name.trim()
        ? save.name.trim().slice(0, 32)
        : 'Игрок';
      const trophies = Math.floor(trophiesRaw);
      const rw = isPlainObject(record.ratingWeek) ? record.ratingWeek : {};
      const weekGain = rw.week === weekKey && Number.isFinite(Number(rw.gained))
        ? Math.max(0, Math.floor(Number(rw.gained))) : 0;
      list.push({
        name: name,
        th: thValue,
        trophies: trophies,
        xp: xp,
        league: leaderboardLeague(trophies),
        cosmetics: cosmeticsModule.publicProjection(save, record),
        weekGain: weekGain
      });
    }
  }
  list.sort(function (a, b) {
    if (scope === 'week' && b.weekGain !== a.weekGain) return b.weekGain - a.weekGain;
    if (b.trophies !== a.trophies) return b.trophies - a.trophies;
    if (b.xp !== a.xp) return b.xp - a.xp;
    return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
  });
  const players = list.slice(0, max).map(function (item, index) {
    const row = {
      rank: index + 1,
      name: item.name,
      th: item.th,
      trophies: item.trophies,
      xp: item.xp,
      league: item.league,
      cosmetics: item.cosmetics
    };
    if (scope === 'week') row.weekGain = item.weekGain;
    return row;
  });
  return {
    updatedAt: new Date(nowMs).toISOString(),
    weekKey: weekKey,
    scope: scope,
    th: th.ok && th.active ? th.label : null,
    players: players
  };
}

/* Косметическая награда недельного топа: только оформление.
   Топ-3 — титул «Герой недели», топ-4..10 — метка «Знамя недели». */
function weeklyRewardInfo(cloud, player) {
  let nowMs = Date.now();
  try {
    if (cloud && typeof cloud._now === 'function') {
      const n = Number(cloud._now());
      if (Number.isFinite(n)) nowMs = n;
    }
  } catch (e) { /* ignore */ }
  const weekKey = serverWeekKey(nowMs);
  let info = null;
  try {
    info = cloud.getPlayerRank(player, { variant: 'public', scope: 'week' });
  } catch (e) { info = null; }
  const wk = info && info.weekKey ? info.weekKey : weekKey;
  const rank = info && info.rank ? info.rank : null;
  const gain = info && info.entry ? Math.max(0, Math.floor(Number(info.entry.weekGain) || 0)) : 0;
  const eligible = !!(rank && gain > 0 && rank <= 10);
  const tier = eligible ? (rank <= 3 ? 'top3' : 'top10') : null;
  const cosmeticId = tier === 'top3' ? 'title_rating_week_storm'
    : (tier === 'top10' ? 'badge_rating_week_wind' : '');
  const it = cosmeticId ? cosmeticsModule.item(cosmeticId) : null;
  let claimed = false;
  const key = 'rating:week:' + wk;
  try {
    const meta = typeof cloud.peekMeta === 'function' ? cloud.peekMeta(player) : null;
    const ledger = meta && isPlainObject(meta.economy) && isPlainObject(meta.economy.ledger)
      ? meta.economy.ledger : null;
    if (ledger && ledger[key]) claimed = true;
  } catch (e) { /* ignore */ }
  if (!claimed) {
    try {
      const p = typeof cloud.peek === 'function' ? cloud.peek(player) : null;
      if (p && isPlainObject(p.save) && isPlainObject(p.save.rewardLedger) &&
          p.save.rewardLedger[key]) {
        claimed = true;
      }
    } catch (e) { /* ignore */ }
  }
  return {
    weekKey: wk,
    key: key,
    rank: rank,
    gain: gain,
    eligible: eligible,
    claimed: claimed,
    tier: tier,
    cosmetic: it ? { kind: it.kind, id: it.id, title: it.title } : null
  };
}

function log(message) {
  console.log(new Date().toISOString() + ' ' + message);
}

/* ------------------------------------------------------------------ */
/* Наблюдаемость: /metrics (JSON, без PII/секретов/query)              */
/* ------------------------------------------------------------------ */

const METRICS_LATENCY_BUCKETS = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 30000];
const METRICS_KNOWN_PATHS = new Set([
  '/health', '/time', '/leaderboard', '/leaderboard/me', '/payments/status', '/metrics',
  '/vk/auth', '/vk/payments', '/vk/purchases',
  '/tg/auth',
  '/pay/link', '/pay/purchases', '/pay/subscription/cancel', '/pay/prodamus/webhook',
  '/e', '/static/gem.png',
  '/save/register', '/save/verify', '/save/name-check', '/save/rotate',
  '/save/delete', '/save/get', '/save/put',
  '/pvp/opponent', '/pvp/target', '/pvp/result',
  '/pvp/snowball/send', '/pvp/snowball/inbox', '/pvp/snowball/open',
  '/clan/list', '/clan/rating', '/clan/season',
  '/economy/state', '/economy/claim', '/economy/sync',
  '/economy/time', '/economy/leaderboard'
]);

function normalizeMetricsPath(pathname) {
  const p = String(pathname || '');
  if (METRICS_KNOWN_PATHS.has(p)) return p;
  if (p.indexOf('/save/') === 0) return '/save/*';
  if (p.indexOf('/pvp/') === 0) return '/pvp/*';
  if (p.indexOf('/clan/') === 0) return '/clan/*';
  if (p.indexOf('/economy/') === 0) return '/economy/*';
  if (p.indexOf('/vk/') === 0) return '/vk/*';
  if (p.indexOf('/tg/') === 0) return '/tg/*';
  if (p.indexOf('/pay/') === 0) return '/pay/*';
  return '/other';
}

function isLoopbackAddress(addr) {
  const a = String(addr || '');
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1' ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(a);
}

function metricsTokenFromRequest(req) {
  const headers = req && req.headers ? req.headers : {};
  const direct = headers['x-metrics-token'];
  if (direct != null && String(direct).trim()) return String(direct).trim();
  const auth = headers.authorization;
  if (auth != null) {
    const m = /^Bearer\s+(.+)$/i.exec(String(auth).trim());
    if (m) return m[1].trim();
  }
  return '';
}

function metricsAuthorized(req, config) {
  const configured = config && config.metricsToken ? String(config.metricsToken) : '';
  const provided = metricsTokenFromRequest(req);
  if (configured) {
    if (!provided) return false;
    return safeEqual(provided, configured);
  }
  if (provided) return false;
  const headers = req && req.headers ? req.headers : {};
  /* Через Caddy/обратный прокси loopback-сокет тоже 127.0.0.1, поэтому
     запросы с forwarding-заголовками считаем внешними. */
  if (headers['x-forwarded-for'] || headers['x-real-ip'] || headers.forwarded) return false;
  return isLoopbackAddress(req && req.socket && req.socket.remoteAddress);
}

function readBackupStatus(config) {
  const dir = config && config.backupDir
    ? String(config.backupDir)
    : '/var/backups/skynew-pay';
  const result = {
    available: false,
    dirConfigured: !!dir,
    lastBackupAt: null,
    lastBackupAtMs: null,
    ageSeconds: null
  };
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (err) {
    return result;
  }
  let newest = 0;
  for (const name of names) {
    if (!/^skynew-pay-.*\.tar\.gz$/.test(name)) continue;
    try {
      const st = fs.statSync(path.join(dir, name));
      if (!st.isFile()) continue;
      const ms = st.mtimeMs;
      if (Number.isFinite(ms) && ms > newest) newest = ms;
    } catch (err) { /* пропускаем */ }
  }
  if (!newest) return result;
  result.available = true;
  result.lastBackupAtMs = Math.floor(newest);
  result.lastBackupAt = new Date(newest).toISOString();
  result.ageSeconds = Math.max(0, Math.round((Date.now() - newest) / 1000));
  return result;
}

function readStorageStats(config, cloud) {
  const dataDir = config && config.dataDir ? String(config.dataDir) : path.join(__dirname, 'data');
  const out = {
    cloud: { saves: 0, bytes: 0 },
    analytics: { files: 0, bytes: 0 },
    data: { files: 0, bytes: 0 }
  };
  try {
    if (cloud && typeof cloud.indexStats === 'function') {
      const cs = cloud.indexStats();
      out.cloud.saves = Number(cs.saves) || 0;
      out.cloud.bytes = Number(cs.bytes) || 0;
    }
  } catch (err) { /* ignore */ }
  try {
    const adir = path.join(dataDir, 'analytics');
    for (const name of fs.readdirSync(adir)) {
      if (!/\.jsonl$/.test(name)) continue;
      try {
        const st = fs.statSync(path.join(adir, name));
        if (!st.isFile()) continue;
        out.analytics.files += 1;
        out.analytics.bytes += st.size;
      } catch (err) { /* ignore */ }
    }
  } catch (err) { /* analytics может отсутствовать */ }
  try {
    for (const name of fs.readdirSync(dataDir)) {
      if (!/\.json$/.test(name)) continue;
      try {
        const st = fs.statSync(path.join(dataDir, name));
        if (!st.isFile()) continue;
        out.data.files += 1;
        out.data.bytes += st.size;
      } catch (err) { /* ignore */ }
    }
  } catch (err) { /* ignore */ }
  return out;
}

function createMetricsCollector(config, cloud) {
  const startedAt = Date.now();
  const buckets = METRICS_LATENCY_BUCKETS.map((le) => ({ le: le, count: 0 }));
  const state = {
    total: 0,
    byStatus: Object.create(null),
    byEndpoint: Object.create(null),
    errors5xx: 0,
    conflicts409: 0,
    rateLimited429: 0,
    latency: { count: 0, sumMs: 0, maxMs: 0, buckets: buckets }
  };
  const lagSamples = [];
  let lagLast = 0;
  let lagMax = 0;
  let expectedTick = Date.now() + 1000;
  const tick = () => {
    const now = Date.now();
    const lag = Math.max(0, now - expectedTick);
    expectedTick = now + 1000;
    lagLast = lag;
    if (lag > lagMax) lagMax = lag;
    lagSamples.push(lag);
    if (lagSamples.length > 120) lagSamples.shift();
  };
  const timer = setInterval(tick, 1000);
  if (typeof timer.unref === 'function') timer.unref();

  function stop() {
    try { clearInterval(timer); } catch (e) { /* ignore */ }
  }

  function observe(req, status, durationMs) {
    const code = Number(status) || 0;
    const ms = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
    state.total += 1;
    const codeKey = String(code);
    state.byStatus[codeKey] = (state.byStatus[codeKey] || 0) + 1;
    if (code >= 500) state.errors5xx += 1;
    if (code === 409) state.conflicts409 += 1;
    if (code === 429) state.rateLimited429 += 1;
    let pathname = '/other';
    try {
      pathname = new URL(req && req.url ? req.url : '/', 'http://localhost').pathname;
    } catch (err) { pathname = '/other'; }
    const endpoint = normalizeMetricsPath(pathname);
    if (!state.byEndpoint[endpoint]) state.byEndpoint[endpoint] = { total: 0, byStatus: {} };
    const ep = state.byEndpoint[endpoint];
    ep.total += 1;
    ep.byStatus[codeKey] = (ep.byStatus[codeKey] || 0) + 1;
    state.latency.count += 1;
    state.latency.sumMs += ms;
    if (ms > state.latency.maxMs) state.latency.maxMs = ms;
    for (const bucket of state.latency.buckets) {
      if (ms <= bucket.le) bucket.count += 1;
    }
  }

  function percentile(sorted, p) {
    if (!sorted.length) return 0;
    const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1));
    return sorted[idx];
  }

  function latencySummary() {
    const total = state.latency.count;
    const pct = (p) => {
      if (!total) return 0;
      const target = Math.ceil((p / 100) * total);
      for (const bucket of state.latency.buckets) {
        if (bucket.count >= target) return bucket.le;
      }
      return METRICS_LATENCY_BUCKETS[METRICS_LATENCY_BUCKETS.length - 1];
    };
    return {
      count: total,
      sumMs: Math.round(state.latency.sumMs * 1000) / 1000,
      avgMs: total ? Math.round((state.latency.sumMs / total) * 1000) / 1000 : 0,
      maxMs: Math.round(state.latency.maxMs * 1000) / 1000,
      p50Ms: pct(50),
      p90Ms: pct(90),
      p95Ms: pct(95),
      p99Ms: pct(99),
      buckets: state.latency.buckets.map((b) => ({ le: b.le, count: b.count }))
    };
  }

  function snapshot() {
    const storage = readStorageStats(config, cloud);
    const backup = readBackupStatus(config);
    const mem = typeof process.memoryUsage === 'function' ? process.memoryUsage() : {};
    const sortedLag = lagSamples.slice().sort((a, b) => a - b);
    const byStatus = {};
    for (const key of Object.keys(state.byStatus)) byStatus[key] = state.byStatus[key];
    const byEndpoint = {};
    for (const key of Object.keys(state.byEndpoint)) {
      const ep = state.byEndpoint[key];
      const epStatus = {};
      for (const sc of Object.keys(ep.byStatus)) epStatus[sc] = ep.byStatus[sc];
      byEndpoint[key] = { total: ep.total, byStatus: epStatus };
    }
    return {
      ok: true,
      generatedAt: new Date().toISOString(),
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      processUptimeSeconds: Math.floor(process.uptime()),
      memory: {
        rssBytes: Number(mem.rss) || 0,
        heapTotalBytes: Number(mem.heapTotal) || 0,
        heapUsedBytes: Number(mem.heapUsed) || 0,
        externalBytes: Number(mem.external) || 0
      },
      requests: {
        total: state.total,
        byStatus: byStatus,
        byEndpoint: byEndpoint,
        errors5xx: state.errors5xx,
        conflict409: state.conflicts409,
        rateLimited429: state.rateLimited429
      },
      latencyMs: latencySummary(),
      eventLoopLagMs: {
        last: lagLast,
        max: lagMax,
        p95: percentile(sortedLag, 95)
      },
      cloud: storage.cloud,
      analytics: storage.analytics,
      data: storage.data,
      backup: backup,
      lastBackupAt: backup.lastBackupAt,
      backupAgeSeconds: backup.ageSeconds
    };
  }

  return { observe: observe, snapshot: snapshot, stop: stop };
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

function sendText(res, status, text, extraHeaders) {
  const body = Buffer.from(String(text), 'utf8');
  res.writeHead(status, Object.assign({
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }, extraHeaders || {}));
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

/* JSON-тело для POST-вариантов API (не для VK/Prodamus-уведомлений). */
async function readJsonBody(req, limit) {
  const cap = Number(limit) > 0 ? Number(limit) : BODY_LIMIT;
  const raw = (await readBody(req)).toString('utf8');
  if (!raw) return {};
  if (Buffer.byteLength(raw, 'utf8') > cap) {
    throw Object.assign(new Error('body_too_large'), { statusCode: 413 });
  }
  try {
    const parsed = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : {};
  } catch (err) {
    throw Object.assign(new Error('bad_json'), { statusCode: 400 });
  }
}

/* ------------------------------------------------------------------ */
/* Обработчики                                                         */
/* ------------------------------------------------------------------ */

async function handlePayments(req, res, config, store, cors, cloud) {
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
  handleOrderStatusChange(res, params, store, cors, cloud, config);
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

/* Возврат покупки: отзываем алмазы из облачного сейва. Ошибка облака не
   должна ломать ответ VK (иначе VK будет ретраить возврат) — только лог. */
function revokeCloudGems(cloud, playerKey, gems, orderId) {
  if (!cloud || typeof cloud.revokeGems !== 'function' || !playerKey) return;
  try {
    const result = cloud.revokeGems(playerKey, gems, { orderId: orderId });
    if (result && result.ok === false && result.error === 'not_found') {
      log('[payments] refund cloud: сейва ' + playerKey + ' нет — списывать нечего');
      return;
    }
    log('[payments] refund cloud player=' + playerKey + ' order=' + String(orderId) +
        ' applied=' + (result ? result.applied : 0) +
        (result && result.duplicate ? ' duplicate=1' : ''));
  } catch (err) {
    log('[payments] refund cloud ERROR player=' + playerKey + ': ' + (err && err.message));
  }
}

function handleOrderStatusChange(res, params, store, cors, cloud, config) {
  const status = params.status;

  /* VK присылает числовой order_id; строки вида __proto__ не пускаем. */
  if (!/^\d+$/.test(String(params.order_id == null ? '' : params.order_id))) {
    sendJson(res, 400, vkError(11, 'Некорректный order_id'), cors);
    return;
  }

  if (status === 'chargeable') {
    /* Kill switch: новые начисления VK выключены, но возвраты ниже
       продолжают обрабатываться (бухгалтерия и откат баланса). */
    if (config && config.killVkPayments) {
      log('[payments] chargeable отклонён: KILL_VK_PAYMENTS order=' + String(params.order_id));
      sendJson(res, 200, vkError(1, 'Приём платежей ВКонтакте временно приостановлен', false), cors);
      return;
    }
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
    if (!result.duplicate) {
      trackServerEvent(config, 'purchase', {
        channel: 'vk',
        order: order.order_id,
        sku: order.item,
        gems: order.gems,
        price: order.price,
        currency: 'votes',
        test: order.test === true
      });
    }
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

    if (!result.duplicate) {
      revokeCloudGems(cloud, 'vk:' + String(order.user_id), order.gems, order.order_id);
      trackServerEvent(config, 'refund', {
        channel: 'vk',
        order: order.order_id,
        sku: order.item,
        gems: order.gems,
        currency: 'votes',
        test: order.test === true
      });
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

/* ------------------------------------------------------------------ */
/* Prodamus: /pay/link, /pay/purchases, /pay/prodamus/webhook          */
/* ------------------------------------------------------------------ */

const PLAYER_RE = /^[0-9a-f]{32}$/;

function newOrderNum() {
  return 'web-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');
}

function normalizePaymentDate(value) {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[1] + '-' + iso[2] + '-' + iso[3];
  const date = new Date(text);
  if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10);
  return text;
}

async function handlePayLink(req, res, config, store, cors) {
  if (config.killWebPayments) {
    log('[prodamus] /pay/link: KILL_WEB_PAYMENTS — новые платежи отключены');
    sendJson(res, 503, { ok: false, error: 'payments_disabled' }, cors);
    return;
  }
  let body;
  try {
    const raw = (await readBody(req)).toString('utf8');
    body = raw ? JSON.parse(raw) : {};
  } catch (err) {
    const tooLarge = err && err.statusCode === 413;
    sendJson(res, tooLarge ? 413 : 400,
      { ok: false, error: tooLarge ? 'body_too_large' : 'bad_json' }, cors);
    return;
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    sendJson(res, 400, { ok: false, error: 'bad_request' }, cors);
    return;
  }

  const player = String(body.player == null ? '' : body.player).trim().toLowerCase();
  if (!PLAYER_RE.test(player)) {
    sendJson(res, 400, { ok: false, error: 'invalid_player' }, cors);
    return;
  }

  const sku = String(body.sku == null ? '' : body.sku).trim();
  const item = Object.prototype.hasOwnProperty.call(PRODAMUS_CATALOG, sku) ? PRODAMUS_CATALOG[sku] : null;
  if (!item) {
    sendJson(res, 400, { ok: false, error: 'unknown_sku' }, cors);
    return;
  }

  if (!config.prodamusFormUrl || !config.prodamusSecret || !config.publicUrl) {
    log('[prodamus] /pay/link: не заданы PRODAMUS_FORM_URL/PRODAMUS_SECRET/PUBLIC_URL');
    sendJson(res, 503, { ok: false, error: 'not_configured' }, cors);
    return;
  }
  if (item.kind === 'subscription' && !config.prodamusSubscriptionId) {
    log('[prodamus] /pay/link: для sub_sky не задан PRODAMUS_SUBSCRIPTION_ID');
    sendJson(res, 503, { ok: false, error: 'not_configured' }, cors);
    return;
  }

  const orderNum = newOrderNum();
  const data = {
    do: 'link',
    order_id: orderNum,
    customer_extra: player,
    _param_player: player
  };

  if (item.kind === 'subscription') {
    data.subscription = config.prodamusSubscriptionId;
  } else {
    data.products = [{ name: item.title, price: String(item.price), quantity: '1', sku: item.id }];
    data.currency = 'rub';
  }

  data.urlReturn = config.publicUrl + '/';
  data.urlSuccess = config.publicUrl + '/?paid=1';
  data.urlNotification = config.publicUrl + '/pay/prodamus/webhook';
  if (config.prodamusSys) data.sys = config.prodamusSys;

  /* Сохраняем pending до похода к Prodamus: webhook должен восстановить sku,
     даже если ответ формы потеряется. */
  store.webPending(orderNum, {
    player,
    sku: item.id,
    kind: item.kind,
    created_at: new Date().toISOString()
  });

  const signature = prodamusSignature(data, config.prodamusSecret);
  const search = new URLSearchParams(flattenForm(data));
  search.set('signature', signature);
  const target = config.prodamusFormUrl + '?' + search.toString();

  let responseText = '';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PRODAMUS_FETCH_TIMEOUT_MS);
    try {
      const upstream = await fetch(target, {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'text/plain, text/html;q=0.9, */*;q=0.8' }
      });
      responseText = (await upstream.text()).trim();
      if (!upstream.ok) {
        log('[prodamus] form HTTP ' + upstream.status + ' order=' + orderNum);
        sendJson(res, 502, { ok: false, error: 'prodamus_unavailable' }, cors);
        return;
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    log('[prodamus] form недоступна order=' + orderNum + ': ' +
        (err && err.name === 'AbortError' ? 'timeout' : String(err && err.message || err)));
    sendJson(res, 502, { ok: false, error: 'prodamus_unavailable' }, cors);
    return;
  }

  if (!/^https?:\/\//i.test(responseText)) {
    log('[prodamus] form вернула не ссылку order=' + orderNum + ' body=' +
        JSON.stringify(responseText.slice(0, 120)));
    sendJson(res, 502, { ok: false, error: 'bad_response' }, cors);
    return;
  }

  log('[prodamus] link sku=' + item.id + ' player=' + player + ' order=' + orderNum);
  sendJson(res, 200, { ok: true, url: responseText }, cors);
}

/* /pay/purchases — заказы и подписка веб-игрока.
   Только для владельца: player + token из облачной пары (CloudStore.authWeb).
   GET с query оставлен совместимым, POST передаёт те же поля в JSON-теле,
   чтобы токен не попадал в access-логи. Без/с чужим токеном — 403. */
async function handlePayPurchases(req, res, url, config, store, cloud, cors) {
  const method = req.method || 'GET';
  let source;
  if (method === 'POST') {
    try {
      source = await readJsonBody(req, 16 * 1024);
    } catch (err) {
      sendJson(res, err && err.statusCode === 413 ? 413 : 400,
        { ok: false, error: 'bad_json' }, cors);
      return;
    }
  } else {
    source = {};
    url.searchParams.forEach((value, key) => { source[key] = value; });
  }

  /* Принимаем и "web:<32hex>", и чистый playerId (32 hex). */
  const player = String(source.player == null ? '' : source.player).trim().toLowerCase()
    .replace(/^web:/, '');
  if (!PLAYER_RE.test(player)) {
    sendJson(res, 400, { ok: false, error: 'invalid_player' }, cors);
    return;
  }

  const token = source.token == null ? '' : String(source.token);
  if (!token) {
    sendJson(res, 403, { ok: false, error: 'unauthorized' }, cors);
    return;
  }
  const auth = cloud && typeof cloud.authWeb === 'function'
    ? cloud.authWeb('web:' + player, token)
    : { ok: false, error: 'not_configured' };
  if (!auth.ok) {
    sendJson(res, 403, {
      ok: false,
      error: auth.error === 'not_registered' ? 'unauthorized' : (auth.error || 'unauthorized')
    }, cors);
    return;
  }

  sendJson(res, 200, {
    ok: true,
    orders: store.webListOrders(player),
    subscription: store.webSubscription(player)
  }, cors);
}

/* Отмена автопродления подписки владельцем. Требует player + token
   (CloudStore.authWeb), как и /pay/purchases: чужую подписку отменить нельзя.
   Оплаченный период остаётся, следующие списания прекращаются. */
async function handleSubscriptionCancel(req, res, config, store, cloud, cors) {
  if ((req.method || 'GET') !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, cors);
    return;
  }

  let source;
  try {
    source = await readJsonBody(req, 16 * 1024);
  } catch (err) {
    sendJson(res, err && err.statusCode === 413 ? 413 : 400,
      { ok: false, error: 'bad_json' }, cors);
    return;
  }

  const player = String(source.player == null ? '' : source.player).trim().toLowerCase()
    .replace(/^web:/, '');
  if (!PLAYER_RE.test(player)) {
    sendJson(res, 400, { ok: false, error: 'invalid_player' }, cors);
    return;
  }

  const token = source.token == null ? '' : String(source.token);
  if (!token) {
    sendJson(res, 403, { ok: false, error: 'unauthorized' }, cors);
    return;
  }
  const auth = cloud && typeof cloud.authWeb === 'function'
    ? cloud.authWeb('web:' + player, token)
    : { ok: false, error: 'not_configured' };
  if (!auth.ok) {
    sendJson(res, 403, { ok: false, error: auth.error || 'unauthorized' }, cors);
    return;
  }

  /* Локально фиксируем отмену: сервер перестаёт считать подписку активной.
     Если у Prodamus настроен API отмены, здесь же нужно дернуть его;
     пока внешний вызов не настроен — возвращаем состояние. */
  const record = store.webDeactivateSubscription(player);
  trackServerEvent(config, 'subscription_cancel', {
    channel: 'web',
    kind: 'subscription',
    action: 'cancel',
    sku: 'sub_sky'
  });
  sendJson(res, 200, {
    ok: true,
    subscription: store.webSubscription(player),
    cancelled_at: record && record.updated_at ? record.updated_at : new Date().toISOString()
  }, cors);
}

async function handleProdamusWebhook(req, res, config, store, cloud) {
  let data;
  try {
    const raw = (await readBody(req)).toString('utf8');
    data = parseBracketForm(raw);
  } catch (err) {
    const tooLarge = err && err.statusCode === 413;
    sendText(res, tooLarge ? 413 : 400, tooLarge ? 'body_too_large' : 'bad_request');
    return;
  }

  if (!data || typeof data !== 'object' || Object.keys(data).length === 0) {
    sendText(res, 400, 'bad_request');
    return;
  }

  if (!config.prodamusSecret) {
    log('[prodamus] webhook: PRODAMUS_SECRET не задан — уведомление отклонено');
    sendText(res, 500, 'not_configured');
    return;
  }

  const signature = req.headers.sign == null ? '' : String(req.headers.sign).trim();
  let test = false;
  let verified = prodamusVerify(data, signature, config.prodamusSecret);
  if (!verified && config.prodamusTestMode &&
      prodamusVerify(data, signature, config.prodamusSecret + 'demo')) {
    verified = true;
    test = true;
  }
  if (!verified) {
    log('[prodamus] webhook: неверная подпись order=' +
        String(data.order_num || data.order_id || '-'));
    sendText(res, 400, 'bad_signature');
    return;
  }

  const sub = isPlainObject(data.subscription) ? data.subscription : null;
  const subId = sub && sub.id != null ? String(sub.id) : '';
  const action = String(
    (sub && (sub.action_code || sub.type)) || data.notification_code || data.action_code || ''
  ).toLowerCase();
  const stopped = /deactivation|deactivate|finish/.test(action);

  let player = String(data._param_player || '').trim().toLowerCase();
  if (!PLAYER_RE.test(player)) player = String(data.customer_extra || '').trim().toLowerCase();
  if (!PLAYER_RE.test(player) && subId) {
    player = String(store.webFindPlayerBySubscription(subId) || '');
  }
  if (!PLAYER_RE.test(player)) {
    log('[prodamus] webhook: не удалось определить игрока order=' +
        String(data.order_num || data.order_id || '-') + ' sub=' + (subId || '-'));
    sendText(res, 200, 'success');
    return;
  }

  const status = String(data.payment_status || '').toLowerCase();

  /* Возврат: помечаем заказ refunded и отзываем алмазы из облачного
     сейва. Идемпотентно по ключу заказа; повтор ничего не спишет.
     Ошибка облака не должна ломать ответ Prodamus (иначе ретраи). */
  if (/^refund/.test(status)) {
    const orderNum = data.order_num != null ? String(data.order_num)
      : (data.order_id != null ? String(data.order_id) : '');
    const found = store.webFindOrder(orderNum, data.order_id);
    if (!found) {
      log('[prodamus] webhook refund: заказ не найден order=' + (orderNum || '-') +
          ' payment=' + (data.order_id || '-') + ' — без списания');
      sendText(res, 200, 'success');
      return;
    }
    const refunded = store.webRefund(found.key);
    if (!refunded.duplicate) {
      revokeCloudGems(cloud, 'web:' + player, refunded.order.gems, found.key);
      trackServerEvent(config, 'refund', {
        channel: 'web',
        order: found.key,
        sku: refunded.order.item,
        gems: refunded.order.gems,
        currency: 'rub',
        test: refunded.order.test === true
      });
    }
    log('[prodamus] webhook refund order=' + found.key + ' player=' + player +
        ' gems=' + refunded.order.gems + (refunded.duplicate ? ' duplicate=1' : ''));
    sendText(res, 200, 'success');
    return;
  }

  if (stopped) {
    store.webDeactivateSubscription(player);
    trackServerEvent(config, 'subscription_cancel', {
      channel: 'web',
      kind: 'subscription',
      action: 'cancel',
      sku: 'sub_sky'
    });
    log('[prodamus] webhook: подписка выключена player=' + player + ' action=' + action);
    sendText(res, 200, 'success');
    return;
  }

  if (status !== 'success') {
    log('[prodamus] webhook: status=' + (status || '-') + ' order=' +
        String(data.order_num || data.order_id || '-') + ' — без начисления');
    sendText(res, 200, 'success');
    return;
  }

  const orderNum = data.order_num != null ? String(data.order_num)
    : (data.order_id != null ? String(data.order_id) : '');
  let pending = orderNum ? store.webGetPending(orderNum) : null;
  if (!pending && data.order_id != null) pending = store.webGetPending(String(data.order_id));

  let sku = pending ? String(pending.sku || '') : '';
  if (!sku && (sub || store.webSubscription(player))) sku = 'sub_sky';

  const item = sku && Object.prototype.hasOwnProperty.call(PRODAMUS_CATALOG, sku)
    ? PRODAMUS_CATALOG[sku]
    : null;
  if (!item) {
    log('[prodamus] webhook: неизвестный sku=' + (sku || '-') + ' order=' + (orderNum || '-'));
    sendText(res, 200, 'success');
    return;
  }

  const orderId = data.order_id != null ? String(data.order_id) : orderNum;
  if (!orderId) {
    log('[prodamus] webhook: нет order_id/order_num — начисление пропущено');
    sendText(res, 200, 'success');
    return;
  }

  const paymentNum = sub && sub.payment_num != null ? String(sub.payment_num) : '';
  const key = orderId + (sub ? ':' + paymentNum : '');

  let gems = item.gems;
  if (item.kind === 'subscription') {
    const prev = store.webSubscription(player);
    const num = paymentNum === '' ? null : Number(paymentNum);
    const first = !prev || (Number.isFinite(num) && num <= 1);
    gems = first ? SUB_FIRST_GEMS : SUB_RENEWAL_GEMS;
  }

  const prevSubscription = item.kind === 'subscription' ? store.webSubscription(player) : null;
  const result = store.webCharge({
    key,
    order_id: orderId,
    player,
    sku: item.id,
    gems,
    kind: item.kind,
    test,
    subscription_id: subId || null,
    payment_num: paymentNum === '' ? null : paymentNum,
    created_at: fromUnixSeconds(data.date) || new Date().toISOString()
  });
  if (!result.duplicate) {
    trackServerEvent(config, 'charge', {
      channel: 'web',
      order: orderId,
      sku: item.id,
      gems: gems,
      price: item.price,
      currency: 'rub',
      kind: item.kind,
      test: test === true
    });
  }

  if (item.kind === 'subscription') {
    store.webSetSubscription(player, {
      active: true,
      subscription_id: subId || config.prodamusSubscriptionId || null,
      next_payment: normalizePaymentDate(sub && (sub.date_next_payment || sub.next_payment)),
      payment_num: paymentNum === '' ? null : Number(paymentNum)
    });
    if (!result.duplicate && (!prevSubscription || prevSubscription.active === false)) {
      trackServerEvent(config, 'subscription_activate', {
        channel: 'web',
        kind: 'subscription',
        action: 'activate',
        sku: item.id,
        gems: gems
      });
    }
  }

  log('[prodamus] charged order=' + orderId + ' player=' + player + ' sku=' + item.id +
      ' gems=' + result.order.gems +
      (result.duplicate ? ' duplicate=1' : '') + (test ? ' test=1' : ''));
  sendText(res, 200, 'success');
}

function handleVkAuth(res, url, config, cors) {
  if (!config.appSecret) {
    sendJson(res, 503, { ok: false, error: 'not_configured' }, cors);
    return;
  }
  const verified = launchSignature(url.searchParams, config.appSecret);
  if (!verified.ok) {
    sendJson(res, 403, {
      ok: false,
      error: verified.reason === 'bad_sign' ? 'invalid_sign' : verified.reason
    }, cors);
    return;
  }
  const params = verified.params || {};
  if (!params.vk_user_id || !/^\d+$/.test(String(params.vk_user_id))) {
    sendJson(res, 403, { ok: false, error: 'missing_sign' }, cors);
    return;
  }
  if (config.appId && String(params.vk_app_id || '') !== String(config.appId)) {
    sendJson(res, 403, { ok: false, error: 'bad_app' }, cors);
    return;
  }
  sendJson(res, 200, { ok: true, user_id: Number(params.vk_user_id) }, cors);
}

/* Проверка запуска Telegram Mini App: клиент присылает raw initData.
   Используется для понятной ошибки на старте; остальные /save,/pvp,/economy
   проверяют initData самостоятельно через CloudStore.authTelegram. */
async function handleTelegramAuth(req, res, config, cors) {
  if (!config.telegramBotToken) {
    sendJson(res, 503, { ok: false, error: 'not_configured' }, cors);
    return;
  }
  let body;
  try {
    body = await readJsonBody(req, 16 * 1024);
  } catch (err) {
    sendJson(res, err && err.statusCode === 413 ? 413 : 400,
      { ok: false, error: 'bad_json' }, cors);
    return;
  }
  const raw = typeof body.initData === 'string'
    ? body.initData
    : telegram.tgInitDataFrom(body);
  const result = telegram.validateInitData(raw, config.telegramBotToken, {
    maxAgeSec: config.telegramAuthMaxAgeSec
  });
  if (!result.ok) {
    sendJson(res, 403, { ok: false, error: result.error }, cors);
    return;
  }
  sendJson(res, 200, {
    ok: true,
    user_id: result.userId,
    player: result.player,
    user: result.user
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

async function handleRequest(req, res, config, store, cloud, metrics, clanStore) {
  let url;
  try {
    url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  } catch (err) {
    sendJson(res, 400, { ok: false, error: 'bad_request' }, {});
    return;
  }

  const cors = resolveCors(req.headers.origin, config.allowedOrigins);
  const method = req.method || 'GET';

  /* Наблюдаемость: только локально/по токену; снаружи Caddy отдаёт 404. */
  if (url.pathname === '/metrics') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, {});
      return;
    }
    if (!metricsAuthorized(req, config)) {
      sendJson(res, 403, { ok: false, error: 'forbidden' }, {});
      return;
    }
    const payload = metrics ? metrics.snapshot() : {
      ok: true, generatedAt: new Date().toISOString()
    };
    if (method === 'HEAD') {
      const body = Buffer.from(JSON.stringify(payload), 'utf8');
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      res.end();
      return;
    }
    sendJson(res, 200, payload, {});
    return;
  }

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
    handleHealth(res, config, corsHeaders);
    return;
  }

  if (url.pathname === '/time') {
    if (method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    if (!rateAllow('time:' + requestIp(req), 120, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    const now = serverNow();
    sendJson(res, 200, {
      ok: true,
      now: now,
      dayKey: serverDayKey(now),
      weekKey: serverWeekKey(now),
      event: eventsModule.eventState(now)
    }, corsHeaders);
    return;
  }

  if (url.pathname === '/leaderboard/me') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    if (!rateAllow('leaderboardme:' + requestIp(req), 60, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    let body;
    try {
      body = await readJsonBody(req, 16 * 1024);
    } catch (err) {
      sendJson(res, err && err.statusCode === 413 ? 413 : 400,
        { ok: false, error: 'bad_json' }, corsHeaders);
      return;
    }
    const auth = authorize(body, config, cloud);
    if (!auth || !auth.ok) {
      sendJson(res, auth && auth.error === 'not_configured' ? 503 : 403,
        { ok: false, error: (auth && auth.error) || 'unauthorized' }, corsHeaders);
      return;
    }
    const scope = parseLeaderboardScope(body.scope != null ? body.scope : 'all');
    if (!scope) {
      sendJson(res, 400, { ok: false, error: 'bad_scope' }, corsHeaders);
      return;
    }
    const th = parseThFilter(body.th != null ? body.th : '');
    if (!th.ok) {
      sendJson(res, 400, { ok: false, error: 'bad_th' }, corsHeaders);
      return;
    }
    if (!cloud || typeof cloud.getPlayerRank !== 'function') {
      sendJson(res, 503, { ok: false, error: 'not_configured' }, corsHeaders);
      return;
    }
    const info = cloud.getPlayerRank(auth.player, {
      variant: 'public', scope: scope, th: th.active ? th.label : ''
    });
    if (!info || info.ok !== true) {
      sendJson(res, 500, { ok: false, error: 'leaderboard_failed' }, corsHeaders);
      return;
    }
    const total = Math.max(0, Number(info.totalPlayers) || 0);
    const rank = info.rank ? Number(info.rank) : null;
    const topPercent = rank && total > 0
      ? Math.round((rank / total) * 1000) / 10
      : null;
    sendJson(res, 200, {
      ok: true,
      updatedAt: info.updatedAt,
      scope: scope,
      th: th.active ? th.label : null,
      weekKey: info.weekKey,
      rank: rank,
      totalPlayers: total,
      topPercent: topPercent,
      me: info.entry || null,
      neighbors: Array.isArray(info.neighbors) ? info.neighbors : [],
      weeklyReward: weeklyRewardInfo(cloud, auth.player)
    }, corsHeaders);
    return;
  }

  if (url.pathname === '/leaderboard') {
    if (method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    if (!rateAllow('leaderboard:' + requestIp(req), 60, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    const scope = parseLeaderboardScope(url.searchParams.get('scope'));
    if (!scope) {
      sendJson(res, 400, { ok: false, error: 'bad_scope' }, corsHeaders);
      return;
    }
    const th = parseThFilter(url.searchParams.get('th'));
    if (!th.ok) {
      sendJson(res, 400, { ok: false, error: 'bad_th' }, corsHeaders);
      return;
    }
    const limitRaw = Number(url.searchParams.get('limit'));
    const limit = Number.isFinite(limitRaw) && limitRaw >= 1
      ? Math.min(LEADERBOARD_LIMIT, Math.floor(limitRaw))
      : LEADERBOARD_LIMIT;
    const board = buildLeaderboard(cloud, limit, {
      scope: scope, th: th.active ? th.label : ''
    });
    sendJson(res, 200, {
      ok: true,
      updatedAt: board.updatedAt,
      weekKey: board.weekKey,
      scope: scope,
      th: th.active ? th.label : null,
      players: board.players
    }, corsHeaders);
    return;
  }

  if (url.pathname === '/payments/status') {
    if (method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    if (!rateAllow('paystatus:' + requestIp(req), 60, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    sendJson(res, 200, {
      ok: true,
      vk: !config.killVkPayments,
      web: !config.killWebPayments
    }, corsHeaders);
    return;
  }

  if (url.pathname === '/vk/auth') {
    if (method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    if (!rateAllow('vkauth:' + requestIp(req), 60, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    handleVkAuth(res, url, config, corsHeaders);
    return;
  }

  if (url.pathname === '/tg/auth') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    if (!rateAllow('tgauth:' + requestIp(req), 60, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    await handleTelegramAuth(req, res, config, corsHeaders);
    return;
  }

  if (url.pathname === '/vk/payments') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    await handlePayments(req, res, config, store, corsHeaders, cloud);
    return;
  }

  if (url.pathname === '/vk/purchases') {
    if (method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    if (!rateAllow('vkpurch:' + requestIp(req), 60, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    handlePurchases(res, url, config, store, corsHeaders);
    return;
  }

  if (url.pathname === '/pay/link') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    if (!rateAllow('paylink:' + requestIp(req), 15, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    await handlePayLink(req, res, config, store, corsHeaders);
    return;
  }

  if (url.pathname === '/pay/purchases') {
    if (method !== 'GET' && method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    if (!rateAllow('paypurch:' + requestIp(req), 60, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    await handlePayPurchases(req, res, url, config, store, cloud, corsHeaders);
    return;
  }

  if (url.pathname === '/pay/subscription/cancel') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    if (!rateAllow('paycancel:' + requestIp(req), 10, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    await handleSubscriptionCancel(req, res, config, store, cloud, corsHeaders);
    return;
  }

  if (url.pathname === '/pay/prodamus/webhook') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, {});
      return;
    }
    await handleProdamusWebhook(req, res, config, store, cloud);
    return;
  }

  /* Аналитика (клиентский модуль — другой агент): POST /e {events:[...]}.
     Лимит 60 запросов в минуту на IP, без PII. Если server/analytics.js
     ещё не установлен — 200 {ok:true, disabled:true}, сборка не ломается. */
  if (url.pathname === '/e') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, corsHeaders);
      return;
    }
    if (!rateAllow('analytics:' + requestIp(req), 60, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    const analytics = loadAnalytics();
    if (!analytics) {
      sendJson(res, 200, { ok: true, disabled: true }, corsHeaders);
      return;
    }
    const handled = await analytics.handleAnalytics(req, res, config, corsHeaders);
    if (handled === false) {
      sendJson(res, 200, { ok: true }, corsHeaders);
    }
    return;
  }

  /* Экономика/хаб (server/economy.js — отдельный модуль): /economy/*.
     Ленивый require в try/catch: если модуля ещё нет — 503 not_available.
     Сигнатура: handleEconomyRequest(req, res, url, config, cloud, store, cors)
       → Promise<boolean>; true — ответ отправлен, false — маршрут не найден. */
  if (url.pathname.indexOf('/economy/') === 0) {
    if (!rateAllow('economy:' + requestIp(req), 120, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    let economy = null;
    try {
      economy = require('./economy.js');
    } catch (err) {
      if (!err || err.code !== 'MODULE_NOT_FOUND') {
        log('[economy] не удалось загрузить server/economy.js: ' + (err && err.message));
      }
      economy = null;
    }
    if (!economy || typeof economy.handleEconomyRequest !== 'function') {
      sendJson(res, 503, { ok: false, error: 'not_available' }, corsHeaders);
      return;
    }
    let handled = false;
    try {
      handled = await economy.handleEconomyRequest(
        req, res, url, config, cloud, store, corsHeaders
      );
    } catch (err) {
      log('[economy] ошибка обработчика: ' + (err && err.message ? err.message : String(err)));
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: 'economy_error' }, corsHeaders);
      }
      return;
    }
    if (handled === true) return;
    sendJson(res, 404, { ok: false, error: 'not_found' }, corsHeaders);
    return;
  }

  /* Реальные ПвП-нападения: подбор чужой базы и запись отчёта защитнику.
     Лимит 30 запросов в минуту на IP на оба маршрута. */
  if (url.pathname === '/pvp/opponent' || url.pathname === '/pvp/result' || url.pathname === '/pvp/target') {
    if (!rateAllow('pvp:' + requestIp(req), 30, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    const handled = await handlePvpRequest(req, res, url, config, cloud, corsHeaders);
    if (handled) return;
  }

  /* «Снежки»: безопасная социалка (тот же прокси /pvp/*). Отдельный
     лимит по IP + серверные лимиты по игроку/аккаунту внутри модуля. */
  if (url.pathname.indexOf('/pvp/snowball/') === 0) {
    if (!rateAllow('snowball:' + requestIp(req), 40, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    let handled = false;
    try {
      handled = await snowballModule.handleSnowballRequest(
        req, res, url, config, cloud, corsHeaders
      );
    } catch (err) {
      log('[snowball] ошибка обработчика: ' + (err && err.message ? err.message : String(err)));
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: 'snowball_error' }, corsHeaders);
      }
      return;
    }
    if (handled) return;
  }

  /* Кланы/чат/рейтинг/сезонные войны: /clan/* (server/clans.js). */
  if (url.pathname.indexOf('/clan/') === 0) {
    if (!rateAllow('clan:' + requestIp(req), 120, 60000)) {
      rateLimited(res, corsHeaders);
      return;
    }
    let handled = false;
    try {
      handled = await clansModule.handleClanRequest(
        req, res, url, config, cloud, clanStore, corsHeaders
      );
    } catch (err) {
      log('[clans] ошибка обработчика: ' + (err && err.message ? err.message : String(err)));
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: 'clan_error' }, corsHeaders);
      }
      return;
    }
    if (handled) return;
    sendJson(res, 404, { ok: false, error: 'not_found' }, corsHeaders);
    return;
  }

  /* Облачные сейвы: /save/register, /save/get, /save/put, /save/delete.
     Покупки вплавляются в сейв сервером (см. server/cloud.js). */
  if (url.pathname.indexOf('/save/') === 0) {
    const ip = requestIp(req);
    const limitOk = url.pathname === '/save/delete'
      ? rateAllow('savedel:' + ip, 10, 60000)
      : rateAllow('save:' + ip, 300, 60000);
    if (!limitOk) {
      rateLimited(res, corsHeaders);
      return;
    }
    const handled = await handleCloudRequest(req, res, url, config, cloud, corsHeaders,
      function (playerKey) {
        const forgotten = store.forgetPlayer(playerKey);
        if (clanStore) {
          try {
            clanStore.removePlayer(playerKey, serverNow());
          } catch (e) {
            log('[clans] removePlayer failed: ' + (e && e.message ? e.message : String(e)));
            throw e;
          }
        }
        return forgotten;
      });
    if (handled) return;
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
  const cloud = new CloudStore({
    dir: path.join(config.dataDir, 'cloud'),
    maxBytes: config.cloudMaxBytes,
    pending: {
      list: function (playerKey) {
        const key = String(playerKey || '');
        if (key.indexOf('web:') === 0) return store.webListOrders(key.slice(4));
        if (key.indexOf('vk:') === 0) return store.listOrders(key.slice(3));
        return [];
      }
    }
  });
  const clanStore = new clansModule.ClanStore({
    dir: path.join(config.dataDir, 'clans'),
    cloud: cloud
  });

  const collector = createMetricsCollector(config, cloud);
  const server = http.createServer((req, res) => {
    const startedNs = process.hrtime.bigint();
    let recorded = false;
    const record = () => {
      if (recorded) return;
      recorded = true;
      let elapsedMs = 0;
      try {
        elapsedMs = Number(process.hrtime.bigint() - startedNs) / 1e6;
      } catch (e) { elapsedMs = 0; }
      collector.observe(req, res.statusCode, elapsedMs);
    };
    res.once('finish', record);
    res.once('close', record);
    handleRequest(req, res, config, store, cloud, collector, clanStore).catch((err) => {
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
  server.cloud = cloud;
  server.clans = clanStore;
  server.metrics = collector;
  server.on('close', () => collector.stop());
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
  if (!config.prodamusSecret) {
    log('[payments] WARNING: PRODAMUS_SECRET не задан — /pay/link вернёт 503, webhook отклоняется');
  } else if (!config.prodamusFormUrl) {
    log('[payments] WARNING: PRODAMUS_FORM_URL не задан — /pay/link вернёт 503');
  }
  if (!config.telegramBotToken) {
    log('[payments] WARNING: TELEGRAM_BOT_TOKEN не задан — Telegram-вход отключён');
  }

  server.listen(config.port, config.host, () => {
    const address = server.address();
    const port = address && typeof address === 'object' ? address.port : config.port;
    log('[payments] listening on http://' + config.host + ':' + port);
    log('[payments] data dir: ' + config.dataDir);
    log('[payments] public url: ' + (config.publicUrl || '(не задан, photo_url отключён)'));
    log('[payments] allowed origins: ' + config.allowedOrigins);
    log('[payments] prodamus: ' + (config.prodamusFormUrl || '(не задан)') +
        (config.prodamusTestMode ? ' (test mode)' : ''));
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
  PRODAMUS_CATALOG,
  createPaymentsServer,
  normalizeConfig,
  notificationSignature,
  launchSignature,
  prodamusSignature,
  prodamusVerify,
  parseBracketForm,
  flattenForm,
  Store,
  metricsAuthorized,
  normalizeMetricsPath
};
