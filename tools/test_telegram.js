#!/usr/bin/env node
/* Тесты Telegram-адаптера SkyNew:
 *  - проверка initData (HMAC-SHA256 WebAppData, auth_date, user.id, signature);
 *  - серверная авторизация /tg/auth и tg:<id> в облаке/экономике/PvP;
 *  - клиентский Platform (Telegram.WebApp, ready/expand, safe-area, без оплат/PWA);
 *  - клиентский Cloud (authPayload, mode='tg', playerKey='tg:<id>').
 *
 * Запуск: node tools/test_telegram.js
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const telegram = require('../server/telegram.js');
const cloudModule = require('../server/cloud.js');
const pvp = require('../server/pvp.js');
const { createPaymentsServer } = require('../server/payments.js');

const BOT_TOKEN = '123456:TEST_TELEGRAM_BOT_TOKEN';
const USER_ID = '516396809';

let pass = 0;
let fail = 0;
function ok(name, cond, info) {
  if (cond) { pass += 1; return true; }
  fail += 1;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
  return false;
}

function clone(v) { return JSON.parse(JSON.stringify(v)); }

function makeInitData(token, user, opts) {
  const o = opts || {};
  const baseMs = o.nowMs != null ? Number(o.nowMs) : Date.now();
  const authDate = o.authDate != null ? o.authDate : Math.floor(baseMs / 1000);
  const fields = {
    query_id: o.queryId || 'AAHdF6IQAAAAAN0XohDhrOrc',
    user: JSON.stringify(user || {
      id: 516396809, first_name: 'Паша', last_name: 'Тест',
      username: 'pasha', language_code: 'ru', is_premium: true
    }),
    auth_date: String(authDate)
  };
  if (o.chatInstance) fields.chat_instance = o.chatInstance;
  if (o.startParam) fields.start_param = o.startParam;
  if (o.extra) {
    for (const k of Object.keys(o.extra)) fields[k] = o.extra[k];
  }
  const excludeSig = o.hashExcludeSignature === true;
  const hash = telegram.computeHash(token || BOT_TOKEN, telegram.checkString(fields, excludeSig));
  const sp = new URLSearchParams();
  const keys = Object.keys(fields).sort();
  for (const k of keys) sp.set(k, fields[k]);
  if (o.includeSignature) sp.set('signature', o.signature || 'test-ed25519-signature');
  sp.set('hash', hash);
  return sp.toString();
}

function makeSave(overrides) {
  const now = Date.parse('2026-12-19T12:00:00+03:00');
  const base = {
    v: 1,
    name: 'ТГИгрок' + (100000 + Math.floor(Math.random() * 899999)),
    nameSet: true,
    createdAt: now - 3600 * 1000,
    lastSeen: now,
    playerId: crypto.randomBytes(16).toString('hex'),
    resources: { gold: 500, elixir: 500, dark: 0, gems: 100 },
    xp: 0,
    xpAwards: {},
    buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 2, upTo: null, upEnd: null }],
    nextUid: 2,
    obstacles: [],
    trophies: 120,
    builders: 2,
    stats: {
      attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0,
      collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0,
      defenses: 0, buildersBought: 0
    },
    pve: { stars: {}, best: {}, gemStars: {}, rewarded: {}, firstGems: {} },
    achievements: {},
    rewardLedger: {},
    daily: { day: '', week: '', tasks: {}, weekly: {} },
    dailyOrder: { day: '', id: null, base: 0, claimed: false },
    gemOrders: {}
  };
  return Object.assign(base, overrides || {});
}

async function serverTests() {
  /* ---------- 1. Чистая проверка initData ---------- */
  {
    const nowMs = Date.parse('2026-12-19T12:00:00+03:00');
    const raw = makeInitData(BOT_TOKEN, null, { nowMs });
    const res = telegram.validateInitData(raw, BOT_TOKEN, { nowMs, maxAgeSec: 86400 });
    ok('validate: валидный initData даёт tg:<id>',
      res.ok === true && res.player === 'tg:' + USER_ID && res.userId === USER_ID &&
      res.user.username === 'pasha' && res.user.first_name === 'Паша' &&
      res.authDate === Math.floor(nowMs / 1000), res);
    ok('validate: start_param/query_id разбираются',
      telegram.validateInitData(makeInitData(BOT_TOKEN, null, {
        nowMs, startParam: 'skynew', queryId: 'QTEST'
      }), BOT_TOKEN, { nowMs, maxAgeSec: 86400 }).startParam === 'skynew');
    ok('validate: неверный bot token -> bad_sign',
      telegram.validateInitData(raw, '123456:OTHER_TOKEN', { nowMs, maxAgeSec: 86400 }).error === 'bad_sign');
    let sp = new URLSearchParams(raw);
    sp.set('user', JSON.stringify({ id: 999, first_name: 'Взлом' }));
    ok('validate: подмена user без пересчёта hash -> bad_sign',
      telegram.validateInitData(sp.toString(), BOT_TOKEN, { nowMs, maxAgeSec: 86400 }).error === 'bad_sign');
    sp = new URLSearchParams(raw); sp.delete('hash');
    ok('validate: без hash -> bad_init_data',
      telegram.validateInitData(sp.toString(), BOT_TOKEN, { nowMs, maxAgeSec: 86400 }).error === 'bad_init_data');
    ok('validate: битый hash -> bad_init_data',
      telegram.validateInitData(raw.replace(/hash=[^&]+/, 'hash=zzzz'), BOT_TOKEN, { nowMs, maxAgeSec: 86400 }).error === 'bad_init_data');
    const expiredRaw = makeInitData(BOT_TOKEN, null, { nowMs: nowMs - 2 * 86400 * 1000 });
    ok('validate: старый auth_date -> auth_expired',
      telegram.validateInitData(expiredRaw, BOT_TOKEN, { nowMs, maxAgeSec: 86400 }).error === 'auth_expired');
    const futureRaw = makeInitData(BOT_TOKEN, null, { nowMs: nowMs + 3600 * 1000 });
    ok('validate: будущий auth_date -> auth_future',
      telegram.validateInitData(futureRaw, BOT_TOKEN, { nowMs, maxAgeSec: 86400 }).error === 'auth_future');
    const badUserRaw = makeInitData(BOT_TOKEN, null, { nowMs, extra: { user: '{bad' } });
    ok('validate: битый JSON user -> bad_user',
      telegram.validateInitData(badUserRaw, BOT_TOKEN, { nowMs, maxAgeSec: 86400 }).error === 'bad_user');
    const badIdRaw = makeInitData(BOT_TOKEN, { id: 'abc', first_name: 'X' }, { nowMs });
    ok('validate: нецифровой user.id -> bad_player',
      telegram.validateInitData(badIdRaw, BOT_TOKEN, { nowMs, maxAgeSec: 86400 }).error === 'bad_player');
    ok('validate: без bot token -> not_configured',
      telegram.validateInitData(raw, '', { nowMs }).error === 'not_configured');
    const sigFields = {
      query_id: 'Q1',
      user: JSON.stringify({ id: 516396809, first_name: 'Паша' }),
      auth_date: String(Math.floor(nowMs / 1000))
    };
    const sigHash = telegram.computeHash(BOT_TOKEN, telegram.checkString(sigFields, true));
    const spSig = new URLSearchParams();
    for (const k of Object.keys(sigFields)) spSig.set(k, sigFields[k]);
    spSig.set('signature', 'ed25519-test');
    spSig.set('hash', sigHash);
    ok('validate: signature вне data-check-string принимается',
      telegram.validateInitData(spSig.toString(), BOT_TOKEN, { nowMs, maxAgeSec: 86400 }).ok === true);
    ok('tgInitDataFrom/hasTgAuth: формы tg и tgInitData',
      telegram.tgInitDataFrom({ tg: { initData: 'A' } }) === 'A' &&
      telegram.tgInitDataFrom({ tg: 'B' }) === 'B' &&
      telegram.tgInitDataFrom({ tgInitData: 'C' }) === 'C' &&
      telegram.hasTgAuth({ tg: { initData: '' } }) === true &&
      telegram.hasTgAuth({ vk: {} }) === false);
  }

  /* ---------- 2. HTTP: /tg/auth, облако, экономика, PvP ---------- */
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-telegram-'));
  const config = {
    VK_APP_ID: '51234567', VK_APP_SECRET: 'test-secret-telegram-0123456789',
    PUBLIC_URL: 'https://pay.example.test', PORT: '0', DATA_DIR: dataDir,
    ALLOWED_ORIGINS: '*',
    TELEGRAM_BOT_TOKEN: BOT_TOKEN,
    TELEGRAM_AUTH_MAX_AGE_SEC: '86400',
    PVP_TOKEN_SECRET: 'test-pvp-secret-telegram'
  };
  const server = createPaymentsServer(config);
  let baseUrl = '';
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      baseUrl = 'http://127.0.0.1:' + server.address().port;
      resolve();
    });
  });
  async function req(urlPath, options) {
    const res = await fetch(baseUrl + urlPath, options);
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
    return { status: res.status, json, text };
  }
  async function postJson(urlPath, body) {
    return req(urlPath, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  }
  try {
    const nowMs = Date.now();
    const initData = makeInitData(BOT_TOKEN, null, { nowMs });
    ok('config: TELEGRAM_BOT_TOKEN нормализован',
      server.config.telegramBotToken === BOT_TOKEN && server.config.telegramAuthMaxAgeSec === 86400);

    let r = await postJson('/tg/auth', { initData });
    ok('/tg/auth: валидный initData -> 200 user_id/player',
      r.status === 200 && r.json.ok === true && String(r.json.user_id) === USER_ID &&
      r.json.player === 'tg:' + USER_ID, r.json);

    r = await postJson('/tg/auth', { initData: initData.replace(/auth_date=\d+/, 'auth_date=1') });
    ok('/tg/auth: подделанный initData -> 403',
      r.status === 403 && r.json.ok === false && r.json.error === 'bad_sign', r.json);
    r = await req('/tg/auth', { method: 'GET' });
    ok('/tg/auth: GET -> 405', r.status === 405);

    r = await postJson('/save/get', { tg: { initData } });
    ok('/save/get tg: валидный initData -> 200 (пустой сейв)',
      r.status === 200 && r.json.ok === true, r.json);

    r = await postJson('/save/get', { tg: { initData: initData.replace(/user=[^&]+/, 'user=%7B%22id%22%3A999%7D') } });
    ok('/save/get tg: подмена user -> 403, не чужой сейв',
      r.status === 403 && r.json.ok === false && r.json.error === 'bad_sign', r.json);
    r = await postJson('/save/get', { tg: { initData: '' } });
    ok('/save/get tg: пустой initData -> 403',
      r.status === 403 && r.json.ok === false && r.json.error === 'bad_init_data', r.json);

    const save = makeSave({ name: 'ТГТестовый001' });
    r = await postJson('/save/put', { rev: 0, save, tg: { initData } });
    ok('/save/put tg: сохранение создано',
      r.status === 200 && r.json.ok === true && Number(r.json.rev) >= 1, r.json);
    r = await postJson('/save/get', { tg: { initData } });
    ok('/save/get tg: серверный сейв вернулся',
      r.status === 200 && r.json.ok === true && r.json.save &&
      r.json.save.name === 'ТГТестовый001', r.json && r.json.save && r.json.save.name);

    /* Второе устройство, тот же Telegram ID, но другой запуск (query_id):
       должно получить тот же облачный сейв tg:<id>. */
    const secondDeviceInit = makeInitData(BOT_TOKEN, null, { nowMs, queryId: 'SECONDDEVICE' });
    r = await postJson('/save/get', { tg: { initData: secondDeviceInit } });
    ok('/save/get tg: другое устройство с тем же Telegram ID получает тот же сейв',
      r.status === 200 && r.json.ok === true && r.json.save &&
      r.json.save.name === 'ТГТестовый001' &&
      (r.json.save.resources || {}).gold === 500, r.json && r.json.save && r.json.save.name);

    const otherInit = makeInitData(BOT_TOKEN, { id: 777001, first_name: 'Другой' }, { nowMs });
    r = await postJson('/save/get', { tg: { initData: otherInit } });
    ok('/save/get tg: второй игрок не видит чужой сейв',
      r.status === 200 && r.json.ok === true && !r.json.save, r.json);

    r = await postJson('/save/name-check', { tg: { initData }, name: 'ТГТестовый002' });
    ok('/save/name-check tg: доступна проверка имени',
      r.status === 200 && r.json.ok === true && typeof r.json.available === 'boolean', r.json);

    r = await postJson('/leaderboard/me', { tg: { initData }, scope: 'all' });
    ok('/leaderboard/me tg: доступно «моё место»',
      r.status === 200 && r.json.ok === true, r.json);

    r = await postJson('/economy/state', { tg: { initData } });
    ok('/economy/state tg: экономика принимает tg-авторизацию',
      r.status === 200 && r.json.ok === true, r.json);

    r = await postJson('/pvp/opponent', { tg: { initData } });
    ok('/pvp/opponent tg: PvP принимает tg-авторизацию',
      r.status === 200 && r.json.ok === true, r.json);

    r = await postJson('/pvp/snowball/inbox', { tg: { initData } });
    ok('/pvp/snowball/inbox tg: снежки принимают tg-авторизацию',
      r.status === 200 && r.json.ok === true, r.json);

    r = await postJson('/economy/state', { player: 'web:' + 'a'.repeat(32), token: 'b'.repeat(64) });
    ok('/economy/state web: старая авторизация не сломана',
      r.status === 403 || r.status === 404 || r.status === 400, r.json);

    /* PvP-токен соперника должен шифровать и tg:<id>. */
    const tokenTg = pvp.makeOpponentToken('tg:' + USER_ID, server.config);
    ok('pvp token: tg:<id> шифруется и декодируется',
      !!tokenTg && pvp.decodeOpponentToken(tokenTg, server.config) === 'tg:' + USER_ID);
    ok('pvp token: web/vk ключи по-прежнему поддерживаются',
      pvp.decodeOpponentToken(pvp.makeOpponentToken('web:' + 'c'.repeat(32), server.config), server.config) === 'web:' + 'c'.repeat(32) &&
      pvp.decodeOpponentToken(pvp.makeOpponentToken('vk:42', server.config), server.config) === 'vk:42');

    const authDirect = pvp.authorize({ tg: { initData } }, server.config, server.cloud);
    ok('pvp.authorize: tg -> ok/player',
      authDirect.ok === true && authDirect.player === 'tg:' + USER_ID, authDirect);
    const authBad = pvp.authorize({ tg: { initData: 'bad' } }, server.config, server.cloud);
    ok('pvp.authorize: битый initData -> отказ', authBad.ok === false);

    const authNoToken = pvp.authorize({ tg: { initData } },
      Object.assign({}, server.config, { telegramBotToken: '' }), server.cloud);
    ok('pvp.authorize: без токена бота -> not_configured',
      authNoToken.ok === false && authNoToken.error === 'not_configured', authNoToken);

    /* Статическая проверка Caddy/env/документации адаптера. */
    const caddyTemplate = fs.readFileSync(path.join(ROOT, 'server/deploy/Caddyfile'), 'utf8');
    const envExample = fs.readFileSync(path.join(ROOT, 'server/.env.example'), 'utf8');
    ok('deploy: Caddyfile шаблон проксирует /tg/*', /@api path[^\n]*\/tg\/\*/.test(caddyTemplate));
    ok('deploy: .env.example содержит TELEGRAM_BOT_TOKEN и max age',
      /TELEGRAM_BOT_TOKEN=/.test(envExample) && /TELEGRAM_AUTH_MAX_AGE_SEC=/.test(envExample));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

/* ---------- 3. Клиент: Platform и Cloud ---------- */

function makeFakeTelegram(initData, opts) {
  const o = opts || {};
  const events = {};
  const calls = { ready: 0, expand: 0, disableVerticalSwipes: 0, header: '', background: '', events: events };
  return {
    calls: calls,
    webApp: {
      initData: initData || '',
      viewportHeight: o.viewportHeight || 700,
      viewportStableHeight: o.viewportHeight || 700,
      safeAreaInset: o.safeAreaInset || { top: 24, bottom: 20, left: 0, right: 0 },
      contentSafeAreaInset: o.contentSafeAreaInset || { top: 12, bottom: 0, left: 0, right: 0 },
      ready: function () { calls.ready += 1; },
      expand: function () { calls.expand += 1; },
      disableVerticalSwipes: function () { calls.disableVerticalSwipes += 1; },
      setHeaderColor: function (c) { calls.header = c; },
      setBackgroundColor: function (c) { calls.background = c; },
      onEvent: function (name, fn) { events[name] = fn; }
    }
  };
}

function loadPlatform(opts) {
  const o = opts || {};
  const initData = o.initData != null ? o.initData : makeInitData(BOT_TOKEN, null, { nowMs: Date.now() });
  const fake = makeFakeTelegram(initData, o);
  const classes = new Set();
  const styleProps = {};
  const fetchCalls = [];
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    document: {
      readyState: 'complete', hidden: false,
      documentElement: {
        style: {
          setProperty(k, v) { styleProps[k] = String(v); },
          removeProperty(k) { delete styleProps[k]; }
        }
      },
      body: {
        classList: {
          toggle(c, on) { if (on === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); } else if (on) classes.add(c); else classes.delete(c); return classes.has(c); },
          add(c) { classes.add(c); },
          remove(c) { classes.delete(c); },
          contains(c) { return classes.has(c); }
        }
      },
      createElement() { return { set src(v) {}, set onload(v) {}, set onerror(v) {} }; },
      head: { appendChild() {} },
      getElementById() { return null; },
      addEventListener() {}
    },
    location: {
      origin: 'https://skynew.space',
      hostname: 'skynew.space',
      search: '',
      hash: o.hash != null ? o.hash : '#tgWebAppData=' + encodeURIComponent(initData) + '&tgWebAppPlatform=android'
    },
    navigator: { language: 'ru-RU', onLine: true },
    localStorage: {
      _m: {},
      getItem(k) { return this._m[k] == null ? null : this._m[k]; },
      setItem(k, v) { this._m[k] = String(v); },
      removeItem(k) { delete this._m[k]; }
    },
    URLSearchParams: URLSearchParams,
    AbortController: AbortController,
    setTimeout(fn) { return 0; },
    clearTimeout() {},
    setInterval() { return 0; },
    clearInterval() {},
    addEventListener() {},
    removeEventListener() {},
    fetch(url, init) {
      let body = null;
      try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) { body = null; }
      fetchCalls.push({ url: String(url), method: (init && init.method) || 'GET', body: body });
      if (o.fetch) return o.fetch(String(url), init, body);
      return Promise.resolve({
        ok: true, status: 200,
        json: function () { return Promise.resolve({ ok: true, user_id: USER_ID }); }
      });
    }
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  if (o.noTelegramObject !== true) {
    ctx.Telegram = { WebApp: fake.webApp };
  }
  if (o.hash === null) ctx.location.hash = '';
  vm.createContext(ctx);
  const files = ['js/platform/platform.js'];
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return { ctx, Sky: ctx.Sky, Platform: ctx.Sky.Platform, fake, classes, styleProps, fetchCalls, initData };
}

function loadCloudEnv(opts) {
  const o = opts || {};
  const requests = [];
  const timers = new Map();
  let nextTimer = 1;
  let handler = o.fetch || function () {
    return Promise.resolve({ status: 200, json: function () { return Promise.resolve({ ok: true }); } });
  };
  const initData = o.initData != null ? o.initData : makeInitData(BOT_TOKEN, null, { nowMs: Date.now() });
  const win = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    document: {
      visibilityState: 'visible', hidden: false,
      addEventListener() {}, removeEventListener() {}
    },
    atob: (s) => Buffer.from(String(s), 'base64').toString('binary'),
    btoa: (s) => Buffer.from(String(s), 'binary').toString('base64'),
    unescape: global.unescape,
    escape: global.escape,
    localStorage: {
      _m: {},
      getItem(k) { return this._m[k] == null ? null : this._m[k]; },
      setItem(k, v) { this._m[k] = String(v); },
      removeItem(k) { delete this._m[k]; }
    },
    location: { origin: 'https://skynew.space', href: 'https://skynew.space/', reload() {} },
    navigator: { onLine: true },
    addEventListener() {}, removeEventListener() {},
    setTimeout(fn, ms) {
      const id = nextTimer++;
      timers.set(id, { fn: fn, ms: ms });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    fetch(url, init) {
      let body = null;
      try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) { body = null; }
      const req = { url: String(url), method: (init && init.method) || 'GET', body: body };
      requests.push(req);
      return handler(req);
    }
  };
  win.window = win;
  win.globalThis = win;
  win.Telegram = { WebApp: { initData: initData } };
  vm.createContext(win);
  for (const file of ['js/config.js', 'js/core/bus.js', 'js/core/cloud.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), win, { filename: file });
  }
  win.Sky.Platform = {
    id: 'telegram',
    tgInitData: initData,
    tgUserId: USER_ID,
    isVkContext: function () { return false; },
    isTelegramContext: function () { return true; }
  };
  return {
    win: win, Sky: win.Sky, Cloud: win.Sky.Cloud, requests: requests,
    setHandler(fn) { handler = fn; }
  };
}

async function clientTests() {
  /* Platform: валидный Telegram-запуск. */
  {
    const env = loadPlatform();
    const P = env.Platform;
    await P.init();
    if (P.tgVerifyPromise) await P.tgVerifyPromise;
    ok('client Platform: id=telegram, isTelegramContext, tgUserId',
      P.id === 'telegram' && P.isTelegramContext() === true &&
      P.isVkContext() === false && P.tgUserId === USER_ID, {
        id: P.id, uid: P.tgUserId, ctx: P.isTelegramContext()
      });
    ok('client Platform: ready/expand/disableVerticalSwipes вызваны',
      env.fake.calls.ready === 1 && env.fake.calls.expand === 1 &&
      env.fake.calls.disableVerticalSwipes === 1, env.fake.calls);
    ok('client Platform: цвета Telegram выставлены',
      env.fake.calls.header === '#1e2942' && env.fake.calls.background === '#1e2942');
    ok('client Platform: safe-area и viewport применены',
      env.styleProps['--safe-t'] === '36px' && env.styleProps['--safe-b'] === '20px' &&
      env.styleProps['--vvh'] === '700px', env.styleProps);
    ok('client Platform: body.tg-mode добавлен', env.classes.has('tg-mode'));
    ok('client Platform: /tg/auth вызван с initData',
      env.fetchCalls.some((x) => /\/tg\/auth$/.test(x.url) && x.method === 'POST' &&
        x.body && x.body.initData === P.tgInitData), env.fetchCalls);
    ok('client Platform: authError пуст после успешной проверки', P.authError === '');
    ok('client Platform: оплаты/реклама/PWA недоступны',
      P.canPurchase() === false && P.canWebPay() === false && P.canShowAd() === false &&
      P.purchaseMode() === null && P.purchaseState() === 'unavailable');
    ok('client Platform: platformName=Telegram', P.platformName() === 'Telegram');

    /* Событие viewportChanged обновляет CSS-переменные. */
    env.fake.webApp.viewportHeight = 620;
    env.fake.webApp.safeAreaInset = { top: 10, bottom: 0, left: 0, right: 0 };
    env.fake.webApp.contentSafeAreaInset = { top: 2, bottom: 4, left: 0, right: 0 };
    if (env.fake.calls.events.viewportChanged) env.fake.calls.events.viewportChanged();
    ok('client Platform: viewportChanged обновляет --vvh/--safe-*',
      env.styleProps['--vvh'] === '620px' && env.styleProps['--safe-t'] === '12px' &&
      env.styleProps['--safe-b'] === '4px', env.styleProps);

    /* BackButton вызывает UI._onPlatformBack. */
    let backCalled = 0;
    env.Sky.UI = { _onPlatformBack: function () { backCalled += 1; return true; } };
    if (env.fake.calls.events.backButtonClicked) env.fake.calls.events.backButtonClicked();
    ok('client Platform: backButtonClicked вызывает UI._onPlatformBack', backCalled === 1);

    /* Нет initData -> понятная ошибка запуска. */
    P.tgInitData = '';
    env.fake.webApp.initData = '';
    env.ctx.location.hash = '';
    const miss = await P.verifyTelegramLaunch();
    ok('client Platform: нет initData -> missing_init',
      miss.ok === false && miss.error === 'missing_init' && P.authError === 'missing_init', miss);
    P.tgInitData = makeInitData(BOT_TOKEN, null, { nowMs: Date.now() });
    env.fake.webApp.initData = P.tgInitData;
  }

  /* Platform: без telegram-web-app.js (сеть с блокировкой telegram.org) —
     initData берётся из launch-hash, запуск не блокируется. */
  {
    const env = loadPlatform({ noTelegramObject: true });
    await env.Platform.init();
    ok('client Platform fallback: initData из hash, id=telegram, auth вызван',
      env.Platform.id === 'telegram' &&
      env.Platform.tgInitData === env.initData &&
      env.Platform.tgUserId === USER_ID &&
      env.Platform.authError === '' &&
      env.fetchCalls.some((x) => /\/tg\/auth$/.test(x.url) &&
        x.body && x.body.initData === env.initData), {
        id: env.Platform.id, uid: env.Platform.tgUserId,
        authError: env.Platform.authError, calls: env.fetchCalls.length
      });
  }

  /* Platform: зависший /tg/auth (VPN/нестабильная сеть) не блокирует старт:
     initData уйдёт на /save/*, а сервер проверит его там. */
  {
    const env = loadPlatform({ fetch: function () { return new Promise(function () {}); } });
    const t0 = Date.now();
    await env.Platform.init();
    ok('client Platform: зависший /tg/auth не блокирует запуск',
      env.Platform.id === 'telegram' && (Date.now() - t0) < 1000 &&
      !!env.Platform.tgVerifyPromise && env.Platform.authError === '',
      { id: env.Platform.id, ms: Date.now() - t0, hasVerify: !!env.Platform.tgVerifyPromise });
  }

  /* Platform: сервер отклонил initData -> invalid_init (фоновая проверка). */
  {
    const env = loadPlatform({
      fetch: function () {
        return Promise.resolve({ ok: false, status: 403, json: function () { return Promise.resolve({ ok: false, error: 'bad_sign' }); } });
      }
    });
    await env.Platform.init();
    if (env.Platform.tgVerifyPromise) await env.Platform.tgVerifyPromise;
    ok('client Platform: 403 от /tg/auth -> invalid_init',
      env.Platform.authError === 'invalid_init');
  }

  /* Platform: initData переживает reload без hash (sessionStorage этой вкладки). */
  {
    const session = {};
    const env = loadPlatform({ noTelegramObject: true });
    env.ctx.sessionStorage = {
      getItem(k) { return Object.prototype.hasOwnProperty.call(session, k) ? session[k] : null; },
      setItem(k, v) { session[k] = String(v); },
      removeItem(k) { delete session[k]; }
    };
    await env.Platform.init();
    if (env.Platform.tgVerifyPromise) await env.Platform.tgVerifyPromise;
    env.ctx.location.hash = '';
    env.ctx.Sky.Platform = null;
    const env2 = loadPlatform({ noTelegramObject: true, hash: '' });
    env2.ctx.sessionStorage = env.ctx.sessionStorage;
    await env2.Platform.init();
    ok('client Platform: reload без hash берёт initData из sessionStorage',
      env2.Platform.id === 'telegram' && env2.Platform.tgInitData === env.initData &&
      env2.Platform.tgUserId === USER_ID,
      { id: env2.Platform.id, uid: env2.Platform.tgUserId, hasInit: !!env2.Platform.tgInitData });
  }

  /* Cloud: режим tg, authPayload и тела запросов. */
  {
    const env = loadCloudEnv({
      fetch: function (req) {
        if (req.url.indexOf('/save/get') >= 0) {
          return Promise.resolve({ status: 200, json: function () {
            return Promise.resolve({ ok: true, save: null, rev: 0, credited: 0 });
          } });
        }
        return Promise.resolve({ status: 200, json: function () { return Promise.resolve({ ok: true }); } });
      }
    });
    const C = env.Cloud;
    await C.init(null);
    ok('client Cloud: mode=tg, playerKey=tg:<id>, enabled',
      C.mode === 'tg' && C.playerKey === 'tg:' + USER_ID && C.enabled === true, {
        mode: C.mode, key: C.playerKey, enabled: C.enabled
      });
    const getReq = env.requests.find((r) => r.url.indexOf('/save/get') >= 0);
    ok('client Cloud: /save/get отправляет tg.initData',
      !!getReq && getReq.body && getReq.body.tg &&
      getReq.body.tg.initData === env.Sky.Platform.tgInitData, getReq && getReq.body);
    const auth = C.authPayload();
    ok('client Cloud: authPayload -> {tg:{initData}}',
      !!auth && !!auth.tg && auth.tg.initData === env.Sky.Platform.tgInitData, auth);
    ok('client Cloud: recovery-код для tg не выдаётся',
      C.exportRecovery() === null && C.recoveryAcknowledged() === true);
    const delP = C.deleteAll();
    await delP;
    const delReq = env.requests.find((r) => r.url.indexOf('/save/delete') >= 0);
    ok('client Cloud: deleteAll отправляет tg.initData',
      !!delReq && delReq.body && delReq.body.tg &&
      delReq.body.tg.initData === env.Sky.Platform.tgInitData, delReq && delReq.body);
  }

  /* Cloud: первый импорт локального сейва в новый TG-аккаунт с занятым
     именем (например, localStorage общий с сайтом) — сервер отвечает
     400 name_taken; клиент должен выдать новое имя и сохранить прогресс. */
  {
    const initialSave = makeSave({ name: 'Ks1MaX' });
    const puts = [];
    let writtenLocal = '';
    const env = loadCloudEnv({
      fetch: function (req) {
        if (req.url.indexOf('/save/get') >= 0) {
          return Promise.resolve({ status: 200, json: function () {
            return Promise.resolve({ ok: true, save: null, rev: 0, credited: 0 });
          } });
        }
        if (req.url.indexOf('/save/put') >= 0) {
          puts.push(req.body);
          if (req.body && req.body.save && req.body.save.name === 'Ks1MaX') {
            return Promise.resolve({ status: 400, json: function () {
              return Promise.resolve({ ok: false, error: 'name_taken', message: 'Это имя уже занято' });
            } });
          }
          return Promise.resolve({ status: 200, json: function () {
            return Promise.resolve({
              ok: true, rev: 1, updated_at: '2026-12-19T12:00:00.000Z', credited: 0
            });
          } });
        }
        return Promise.resolve({ status: 200, json: function () { return Promise.resolve({ ok: true }); } });
      }
    });
    const C = env.Cloud;
    env.Sky.Names = {
      randomPlayerName: function () { return 'Игрок4815162342'; },
      validateName: function (n) { return { ok: n === 'Игрок4815162342', name: n }; }
    };
    env.Sky.State = {
      game: { name: 'Ks1MaX' },
      _writeLocal: function (raw) { writtenLocal = raw; }
    };
    await C.init(null);
    ok('client Cloud: пустой сервер -> первый импорт (_firstUpload)',
      C._firstUpload === true, { firstUpload: C._firstUpload });
    const pushRes = await C.push(JSON.stringify(initialSave));
    ok('client Cloud: name_taken на первом импорте -> автопереименование и retry',
      pushRes && pushRes.ok === true && C.rev === 1 && puts.length === 2 &&
      puts[0].save.name === 'Ks1MaX' && puts[1].save.name === 'Игрок4815162342' &&
      puts[1].rev === 0,
      { res: pushRes, names: puts.map((p) => p.save && p.save.name), rev: C.rev });
    ok('client Cloud: после автопереименования имя обновлено в State/локали/облаке',
      env.Sky.State.game.name === 'Игрок4815162342' &&
      C.localRaw.indexOf('Игрок4815162342') >= 0 &&
      C.localRaw.indexOf('Ks1MaX') < 0 &&
      writtenLocal.indexOf('Игрок4815162342') >= 0 &&
      C._firstUpload === false,
      { stateName: env.Sky.State.game.name, firstUpload: C._firstUpload });
  }

  /* Cloud: у существующего аккаунта имя не переименовывается молча. */
  {
    const serverSave = makeSave({ name: 'СтароеИмя' });
    const puts = [];
    const env = loadCloudEnv({
      fetch: function (req) {
        if (req.url.indexOf('/save/get') >= 0) {
          return Promise.resolve({ status: 200, json: function () {
            return Promise.resolve({
              ok: true, save: serverSave, rev: 3,
              updated_at: '2026-12-19T12:00:00.000Z', credited: 0
            });
          } });
        }
        if (req.url.indexOf('/save/put') >= 0) {
          puts.push(req.body);
          return Promise.resolve({ status: 400, json: function () {
            return Promise.resolve({ ok: false, error: 'name_taken', message: 'Это имя уже занято' });
          } });
        }
        return Promise.resolve({ status: 200, json: function () { return Promise.resolve({ ok: true }); } });
      }
    });
    const C = env.Cloud;
    env.Sky.Names = {
      randomPlayerName: function () { return 'Игрок9999999999'; },
      validateName: function (n) { return { ok: true, name: n }; }
    };
    env.Sky.State = { game: { name: 'ЧужоеИмя' }, _writeLocal: function () {} };
    await C.init(null);
    const res = await C.push(JSON.stringify(makeSave({ name: 'ЧужоеИмя' })));
    ok('client Cloud: name_taken в существующем аккаунте -> без молчаливого переименования',
      res && res.ok === false && res.reason === 'name_taken' && puts.length === 1 &&
      env.Sky.State.game.name === 'ЧужоеИмя' && C._lastError === 'name_taken',
      { res: res, puts: puts.length, stateName: env.Sky.State.game.name, err: C._lastError });
  }

  /* Cloud TG: таймаут /save/get на старте (VPN/сеть) -> cancelInit планирует
     retry; reconnect подтягивает сейв tg:<id> с другого устройства, кладёт
     его в локальный кэш, сохраняет локальный бэкап и перезагружает игру. */
  {
    const localSave = makeSave({
      name: 'Игрок1111111111',
      resources: { gold: 50, elixir: 500, dark: 0, gems: 100 }
    });
    const serverSave = makeSave({
      name: 'Игрок2222222222',
      resources: { gold: 777, elixir: 500, dark: 0, gems: 100 }
    });
    const localRaw = JSON.stringify(localSave);
    let phase = 1;
    let pendingGet = null;
    const env = loadCloudEnv({
      fetch: function (req) {
        if (req.url.indexOf('/save/get') >= 0) {
          if (phase === 1) {
            return new Promise(function (resolve) {
              pendingGet = function () {
                resolve({ status: 200, json: function () {
                  return Promise.resolve({ ok: true, save: null, rev: 0, credited: 0 });
                } });
              };
            });
          }
          return Promise.resolve({ status: 200, json: function () {
            return Promise.resolve({
              ok: true, save: serverSave, rev: 7,
              updated_at: '2026-12-19T12:00:00.000Z', credited: 0
            });
          } });
        }
        return Promise.resolve({ status: 200, json: function () { return Promise.resolve({ ok: true }); } });
      }
    });
    const C = env.Cloud;
    const initP = C.init(localRaw);
    await Promise.resolve();
    C.cancelInit();
    ok('client Cloud tg: cancelInit планирует автоматический reconnect',
      C._deferred === true && !!C._retry,
      { deferred: C._deferred, retry: C._retry });
    if (pendingGet) pendingGet();
    await initP;

    /* Игрок уже в деревне (лоадер скрыт) — после reload автозапуск. */
    env.win.document.getElementById = function (id) {
      return id === 'loader'
        ? { classList: { contains: function (c) { return c === 'hidden'; } } }
        : null;
    };
    const session = {};
    env.win.sessionStorage = {
      getItem(k) { return Object.prototype.hasOwnProperty.call(session, k) ? session[k] : null; },
      setItem(k, v) { session[k] = String(v); },
      removeItem(k) { delete session[k]; }
    };
    phase = 2;
    await C.flush();
    await new Promise(function (r) { setTimeout(r, 10); });
    const savedKeys = env.win.localStorage._m;
    const cached = JSON.parse(savedKeys[env.Sky.Config.SAVE_KEY] || 'null');
    const conflictRaw = savedKeys['skyname_cloud_conflict_v1'] || '';
    const getReq = env.requests.filter(function (r) { return r.url.indexOf('/save/get') >= 0; }).pop();
    ok('client Cloud tg: reconnect подтягивает серверный сейв после таймаута',
      !!cached && cached.resources && cached.resources.gold === 777 &&
      cached.name === 'Игрок2222222222' &&
      savedKeys['skyname_cloud_force_server_v1'] === '1' &&
      C.conflict === true &&
      !!getReq && getReq.body && getReq.body.tg &&
      getReq.body.tg.initData === env.Sky.Platform.tgInitData,
      { gold: cached && cached.resources && cached.resources.gold, force: savedKeys['skyname_cloud_force_server_v1'] });
    ok('client Cloud tg: локальный бэкап не затёрт серверным сейвом',
      conflictRaw === localRaw, { conflictHead: conflictRaw.slice(0, 80), localHead: localRaw.slice(0, 80) });
    ok('client Cloud tg: после подтягивания сейва выставлен автозапуск игры',
      session.skyname_cloud_autoplay_v1 === '1', session);
  }

  /* Cloud TG: на втором устройстве локального сейва не было — reconnect
     применяет серверный сейв (без ложного конфликта и перезаписи). */
  {
    const serverSave = makeSave({
      name: 'Игрок3333333333',
      resources: { gold: 888, elixir: 500, dark: 0, gems: 100 }
    });
    const freshSave = makeSave({
      name: 'Игрок4444444444',
      resources: { gold: 1000, elixir: 1000, dark: 0, gems: 100 }
    });
    let phase = 1;
    let pendingGet = null;
    const env = loadCloudEnv({
      fetch: function (req) {
        if (req.url.indexOf('/save/get') >= 0) {
          if (phase === 1) {
            return new Promise(function (resolve) {
              pendingGet = function () {
                resolve({ status: 200, json: function () {
                  return Promise.resolve({ ok: true, save: null, rev: 0, credited: 0 });
                } });
              };
            });
          }
          return Promise.resolve({ status: 200, json: function () {
            return Promise.resolve({
              ok: true, save: serverSave, rev: 4,
              updated_at: '2026-12-19T12:00:00.000Z', credited: 0
            });
          } });
        }
        return Promise.resolve({ status: 200, json: function () { return Promise.resolve({ ok: true }); } });
      }
    });
    const C = env.Cloud;
    env.Sky.State = { game: freshSave, _writeLocal: function () {} };
    const initP = C.init(null);
    await Promise.resolve();
    C.cancelInit();
    if (pendingGet) pendingGet();
    await initP;
    env.win.document.getElementById = function (id) {
      return id === 'loader'
        ? { classList: { contains: function (c) { return c === 'hidden'; } } }
        : null;
    };
    const session = {};
    env.win.sessionStorage = {
      getItem(k) { return Object.prototype.hasOwnProperty.call(session, k) ? session[k] : null; },
      setItem(k, v) { session[k] = String(v); },
      removeItem(k) { delete session[k]; }
    };
    phase = 2;
    const applyRes = await C.flush();
    await new Promise(function (r) { setTimeout(r, 10); });
    const savedKeys = env.win.localStorage._m;
    const cached = JSON.parse(savedKeys[env.Sky.Config.SAVE_KEY] || 'null');
    ok('client Cloud tg: второй девайс без локального сейва получает серверный',
      applyRes && applyRes.applied === true &&
      !!cached && cached.resources && cached.resources.gold === 888 &&
      savedKeys['skyname_cloud_force_server_v1'] === '1' &&
      session.skyname_cloud_autoplay_v1 === '1',
      { res: applyRes && { applied: applyRes.applied, rev: applyRes.rev },
        gold: cached && cached.resources && cached.resources.gold,
        force: savedKeys['skyname_cloud_force_server_v1'], autoplay: session.skyname_cloud_autoplay_v1 });
  }

  /* Cloud: нет initData -> облако не создаёт web-аккаунт. */
  {
    const env = loadCloudEnv({ initData: '', fetch: function () {
      return Promise.resolve({ status: 500, json: function () { return Promise.resolve({}); } });
    } });
    const C = env.Cloud;
    await C.init(null);
    ok('client Cloud: tg без initData -> mode=tg, облако выключено, web-регистрации нет',
      C.mode === 'tg' && C.enabled === false && C._authBlocked === true &&
      !env.requests.some((r) => r.url.indexOf('/save/register') >= 0), {
        mode: C.mode, enabled: C.enabled, authBlocked: C._authBlocked, reqs: env.requests.length
      });
  }

  /* PWA/профиль: Telegram-контекст скрывает установку/полный экран и восстановление. */
  {
    const pwa = fs.readFileSync(path.join(ROOT, 'js/core/pwa.js'), 'utf8');
    const prof = fs.readFileSync(path.join(ROOT, 'js/ui/profile.js'), 'utf8');
    const css = fs.readFileSync(path.join(ROOT, 'css/style.css'), 'utf8');
    ok('PWA: isTelegram() и запрет install/fullscreen в Telegram',
      /function isTelegram\(/.test(pwa) && /isVK\(\) \|\| isTelegram\(\)/.test(pwa) &&
      /isTelegram:\s*isTelegram/.test(pwa));
    ok('profile: Telegram скрывает код восстановления/перенос/документы и PWA-кнопки',
      /isLinkedPlatform\(\)/.test(prof) && /isTelegramContext\(\)/.test(prof) &&
      /Сохранено в облаке Telegram/.test(prof) && /isTelegramContext\(\)\) return out/.test(prof));
    ok('CSS: tg-mode скрывает legal-links', /body\.tg-mode \.legal-links\s*\{\s*display:\s*none/.test(css));
  }
}

(async function main() {
  try {
    await serverTests();
    await clientTests();
  } catch (err) {
    fail += 1;
    console.log('  FAIL: тест упал: ' + (err && err.stack ? err.stack : err));
  }
  if (fail) {
    console.log('\ntest_telegram: ' + pass + ' passed, ' + fail + ' failed');
    process.exit(1);
  }
  console.log('test_telegram: ' + pass + ' passed, 0 failed');
})();
