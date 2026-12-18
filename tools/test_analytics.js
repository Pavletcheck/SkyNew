#!/usr/bin/env node
/* Тесты аналитики SkyNew: приём событий, лимиты, запись JSONL, отсутствие PII,
 * батчинг клиента, pagehide/sendBeacon, автособытия шины.
 *
 * Запуск:
 *   node tools/test_analytics.js
 *
 * Серверная часть поднимается на свободном порту с временным DATA_DIR;
 * клиентская (js/core/analytics.js) грузится в vm с минимальным DOM-шимом.
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');

const analytics = require('../server/analytics.js');
const { handleAnalytics, EVENT_NAMES, MAX_EVENTS, MAX_BODY, RATE_LIMIT, dayKey } = analytics;

const ROOT = path.join(__dirname, '..');
const CLIENT_FILE = 'js/core/analytics.js';

const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

/* ------------------------------------------------------------------ */
/* Серверная песочница                                                 */
/* ------------------------------------------------------------------ */

function listenServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let url;
      try {
        url = new URL(req.url, 'http://127.0.0.1');
      } catch (err) {
        res.writeHead(400);
        res.end();
        return;
      }
      if (url.pathname === '/e') {
        handleAnalytics(req, res, server.config, { 'Access-Control-Allow-Origin': '*' })
          .catch((err) => {
            if (res.headersSent) return;
            res.writeHead(500);
            res.end();
          });
        return;
      }
      res.writeHead(404);
      res.end();
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.config = { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-analytics-')) };
      const address = server.address();
      resolve(server);
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    const dir = server.config && server.config.dataDir;
    server.close(() => {
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
      resolve();
    });
  });
}

/* Каждый тест — свой сервер: чистый DATA_DIR и чистые лимиты. */
async function withServer(fn) {
  const server = await listenServer();
  analytics.resetRateLimit();
  const address = server.address();
  const ctx = {
    dir: server.config.dataDir,
    baseUrl: 'http://127.0.0.1:' + address.port,
    async post(body, options) {
      const opts = options || {};
      const text = typeof body === 'string' ? body : JSON.stringify(body);
      const headers = Object.assign({
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(text)
      }, opts.headers || {});
      const res = await fetch(ctx.baseUrl + (opts.path || '/e'), {
        method: opts.method || 'POST',
        headers: headers,
        body: opts.method === 'GET' || opts.method === 'HEAD' ? undefined : text
      });
      const raw = await res.text();
      let json = null;
      try { json = raw ? JSON.parse(raw) : null; } catch (err) { json = null; }
      return { status: res.status, raw, json, headers: res.headers };
    }
  };
  try {
    return await fn(ctx);
  } finally {
    await closeServer(server);
  }
}

/* ------------------------------------------------------------------ */
/* Файлы                                                               */
/* ------------------------------------------------------------------ */

function analyticsDirectory(ctx) {
  return path.join(ctx.dir, 'analytics');
}

function analyticsFiles(ctx) {
  const dir = analyticsDirectory(ctx);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).sort();
}

function readEvents(ctx) {
  const dir = analyticsDirectory(ctx);
  const out = [];
  for (const file of analyticsFiles(ctx)) {
    const raw = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const line of raw.split('\n')) {
      if (!line) continue;
      out.push(JSON.parse(line));
    }
  }
  return out;
}

function readRaw(ctx) {
  const dir = analyticsDirectory(ctx);
  let raw = '';
  for (const file of analyticsFiles(ctx)) raw += fs.readFileSync(path.join(dir, file), 'utf8');
  return raw;
}

function event(name, props, ts) {
  const out = { name: name, ts: ts == null ? Date.now() : ts };
  if (props) out.props = props;
  return out;
}

const SAMPLE_CID = '0123456789abcdef0123456789abcdef';
const SAMPLE_SID = '0123456789abcdef';

function sampleBatch(n, name) {
  const events = [];
  for (let i = 0; i < n; i++) events.push(event(name || 'buy_click', { sku: 'gems_80', n: i }));
  return events;
}

/* ------------------------------------------------------------------ */
/* Тесты сервера                                                       */
/* ------------------------------------------------------------------ */

test('POST /e: батч пишется в JSONL и отвечает 204', async () => {
  await withServer(async (ctx) => {
    const res = await ctx.post({
      cid: SAMPLE_CID,
      sid: SAMPLE_SID,
      events: [
        event('session_start', { new: true, tut: 0, th: 1 }),
        event('battle_start', { mode: 'pve', th: 2 }),
        event('battle_end', { mode: 'pve', stars: 3, pct: 100, win: true })
      ]
    });
    assert.equal(res.status, 204);
    assert.equal(res.raw, '');

    const files = analyticsFiles(ctx);
    assert.equal(files.length, 1);
    assert.match(files[0], /^\d{4}-\d{2}-\d{2}\.jsonl$/);
    assert.equal(files[0], dayKey(Date.now()) + '.jsonl');

    const events = readEvents(ctx);
    assert.equal(events.length, 3);
    assert.deepEqual(events.map((e) => e.name), ['session_start', 'battle_start', 'battle_end']);
    assert.equal(events[0].cid, SAMPLE_CID);
    assert.equal(events[0].sid, SAMPLE_SID);
    assert.deepEqual(events[1].props, { mode: 'pve', th: 2 });
    assert.equal(events[2].props.stars, 3);
    assert.ok(events.every((e) => typeof e.ts === 'number'));
  });
});

test('все канонические имена принимаются (' + EVENT_NAMES.size + ')', async () => {
  await withServer(async (ctx) => {
    const names = Array.from(EVENT_NAMES);
    assert.ok(names.length >= 16);
    assert.equal(names.length, EVENT_NAMES.size);
    const res = await ctx.post({
      cid: SAMPLE_CID,
      events: names.map((name) => event(name, { ok: true }))
    });
    assert.equal(res.status, 204);
    assert.deepEqual(readEvents(ctx).map((e) => e.name), names);
  });
});

test('максимум 200 событий за запрос', async () => {
  await withServer(async (ctx) => {
    const res = await ctx.post({
      cid: SAMPLE_CID,
      events: sampleBatch(MAX_EVENTS + 50)
    });
    assert.equal(res.status, 204);
    const events = readEvents(ctx);
    assert.equal(events.length, MAX_EVENTS);
    assert.equal(events[events.length - 1].props.n, MAX_EVENTS - 1);
  });
});

test('тело больше 64 КБ → 413 и без записи', async () => {
  await withServer(async (ctx) => {
    const big = {
      cid: SAMPLE_CID,
      events: [event('js_error', { msg: 'x'.repeat(MAX_BODY + 1024) })]
    };
    const res = await ctx.post(big);
    assert.equal(res.status, 413);
    assert.equal(res.json && res.json.error, 'body_too_large');
    assert.deepEqual(analyticsFiles(ctx), []);
  });
});

test('битый JSON и неверная структура → 400', async () => {
  await withServer(async (ctx) => {
    let res = await ctx.post('{"events":[{"name":');
    assert.equal(res.status, 400);
    assert.equal(res.json && res.json.error, 'bad_json');

    res = await ctx.post({ cid: SAMPLE_CID, events: 'nope' });
    assert.equal(res.status, 400);
    assert.equal(res.json && res.json.error, 'bad_request');

    assert.deepEqual(analyticsFiles(ctx), []);
  });
});

test('метод GET → 405, чужой Content-Type → 415', async () => {
  await withServer(async (ctx) => {
    const res = await ctx.post(null, { method: 'GET' });
    assert.equal(res.status, 405);

    const bad = await ctx.post({ events: [] }, { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    assert.equal(bad.status, 415);
  });
});

test('sendBeacon с text/plain принимается', async () => {
  await withServer(async (ctx) => {
    const res = await ctx.post(
      { cid: SAMPLE_CID, events: [event('session_end', { dur: 5, reason: 'pagehide' })] },
      { headers: { 'Content-Type': 'text/plain;charset=UTF-8' } }
    );
    assert.equal(res.status, 204);
    assert.equal(readEvents(ctx).length, 1);
  });
});

test('лимит 60 запросов в минуту на IP', async () => {
  await withServer(async (ctx) => {
    const ip = { 'X-Forwarded-For': '203.0.113.7' };
    for (let i = 0; i < RATE_LIMIT; i++) {
      const res = await ctx.post({ events: [event('buy_click', { sku: 'gems_80' })] }, { headers: ip });
      assert.equal(res.status, 204, 'запрос ' + i);
    }
    const blocked = await ctx.post({ events: [event('buy_click')] }, { headers: ip });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.json && blocked.json.error, 'rate_limited');

    // Другой IP не затронут.
    const other = await ctx.post({ events: [event('buy_click')] },
      { headers: { 'X-Forwarded-For': '203.0.113.8' } });
    assert.equal(other.status, 204);
  });
});

test('PII и мусор в props не попадают в файл', async () => {
  await withServer(async (ctx) => {
    const res = await ctx.post({
      cid: SAMPLE_CID,
      events: [
        event('js_error', {
          msg: 'mail vasya@mail.ru from 10.1.2.3',
          src: 'https://cdn.example/game.js',
          name: 'Вася',
          avatar: 'https://cdn.example/ava.png',
          vk_user_id: 123456789,
          playerId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          email: 'vasya@mail.ru',
          ip: '10.1.2.3',
          token: 'secret-token',
          nested: { deep: 'yes' },
          list: [1, 2, 3],
          note: 'id bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
          long: 'x'.repeat(500)
        }),
        event('User Name', { ok: true }),
        event('buy_click', { sku: 'gems_80', amount: 99 })
      ]
    });
    assert.equal(res.status, 204);

    const raw = readRaw(ctx);
    for (const needle of ['Вася', 'vasya@mail.ru', '10.1.2.3', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '"vk_user_id"', 'secret-token', 'https://cdn.example/ava.png']) {
      assert.equal(raw.includes(needle), false, 'в файле не должно быть ' + needle);
    }

    const events = readEvents(ctx);
    assert.equal(events.length, 2); // событие с именем "User Name" отброшено
    assert.deepEqual(events.map((e) => e.name), ['js_error', 'buy_click']);

    const props = events[0].props;
    assert.equal(props.msg, 'mail [email] from [ip]');
    assert.equal(props.note, 'id [id]');
    assert.equal(props.long.length, 120);
    for (const key of ['name', 'avatar', 'vk_user_id', 'playerId', 'email', 'ip', 'token', 'nested', 'list']) {
      assert.equal(Object.prototype.hasOwnProperty.call(props, key), false, 'ключ ' + key);
    }
    assert.equal(events[1].props.amount, 99);
  });
});

test('одно событие = одна строка, переводы строк экранированы', async () => {
  await withServer(async (ctx) => {
    await ctx.post({
      cid: SAMPLE_CID,
      events: [event('js_error', { msg: 'line1\nline2\r\nline3' })]
    });
    const files = analyticsFiles(ctx);
    const raw = fs.readFileSync(path.join(analyticsDirectory(ctx), files[0]), 'utf8');
    assert.equal(raw.split('\n').filter(Boolean).length, 1);
    assert.equal(readEvents(ctx)[0].props.msg, 'line1 line2 line3');
  });
});

test('ts вне окна заменяется серверным временем', async () => {
  await withServer(async (ctx) => {
    const before = Date.now();
    await ctx.post({
      cid: SAMPLE_CID,
      events: [event('offline_return', { offline: 10 }, 1000)]
    });
    const ts = readEvents(ctx)[0].ts;
    assert.ok(ts >= before - 1000 && ts <= Date.now() + 1000, 'ts=' + ts);
  });
});

test('невалидный cid не пишется, без cid события тоже принимаются', async () => {
  await withServer(async (ctx) => {
    await ctx.post({ cid: 'not-a-client-id', events: [event('store_open', { from: 'gems' })] });
    const events = readEvents(ctx);
    assert.equal(events.length, 1);
    assert.equal(Object.prototype.hasOwnProperty.call(events[0], 'cid'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(events[0], 'sid'), false);
  });
});

/* ------------------------------------------------------------------ */
/* Клиент: vm с минимальным DOM-шимом                                  */
/* ------------------------------------------------------------------ */

function makeStorage() {
  const data = {};
  return {
    data,
    getItem: (key) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); },
    removeItem: (key) => { delete data[key]; }
  };
}

function loadClient(options) {
  const opts = options || {};
  const listeners = { doc: {}, win: {} };
  const sent = [];
  const beacons = [];
  const timers = [];
  const localStorage = opts.localStorage || makeStorage();
  const sessionStorage = opts.sessionStorage || makeStorage();
  const pendingFetches = [];

  const doc = {
    readyState: opts.readyState || 'complete',
    hidden: false,
    documentElement: { lang: 'ru' },
    addEventListener(type, fn) {
      (listeners.doc[type] = listeners.doc[type] || []).push(fn);
    }
  };

  const navigator = {
    onLine: opts.online !== false,
    language: 'ru-RU',
    sendBeacon(url, payload) {
      beacons.push({ url: url, payload: payload });
      return true;
    }
  };

  /* window — он же глобальный объект vm: скрипты игры используют и window.Sky,
     и голый Sky, как в браузере. */
  const win = {
    document: doc,
    navigator: navigator,
    localStorage: localStorage,
    sessionStorage: sessionStorage,
    screen: { width: 390, height: 844 },
    devicePixelRatio: 2,
    crypto: require('node:crypto').webcrypto,
    console: console,
    addEventListener(type, fn) {
      (listeners.win[type] = listeners.win[type] || []).push(fn);
    },
    fetch(url, init) {
      sent.push({ url: url, init: init, body: init && init.body });
      const response = { ok: true, status: 204 };
      pendingFetches.push(Promise.resolve(response));
      return Promise.resolve(response);
    },
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
    setInterval(fn) { timers.push(fn); return 1; },
    clearInterval() {}
  };
  win.window = win;
  if (opts.location) win.location = opts.location;
  if (!opts.blob) win.Blob = undefined;

  vm.createContext(win);
  for (const file of ['js/config.js', 'js/core/bus.js', CLIENT_FILE]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), win, { filename: file });
  }

  const Sky = win.Sky;

  function runTimers(limit) {
    let guard = 0;
    while (timers.length && guard < (limit || 100)) {
      const fn = timers.shift();
      fn();
      guard += 1;
    }
  }

  function emit(scope, type, payload) {
    const list = (listeners[scope] && listeners[scope][type]) || [];
    for (const fn of list.slice()) fn(payload || {});
  }

  function flushBody(index) {
    const item = sent[index || 0];
    return JSON.parse(item.body);
  }

  return {
    Sky, win, doc, navigator, sent, beacons, timers, localStorage, sessionStorage,
    runTimers, emit, flushBody, pendingFetches,
    docReady() { emit('doc', 'DOMContentLoaded', {}); },
    pagehide() { emit('win', 'pagehide', {}); }
  };
}

function allProps(client) {
  const names = [];
  for (const item of client.sent) {
    const body = JSON.parse(item.body);
    for (const ev of body.events) names.push(ev.name);
  }
  return names;
}

function bodyText(client) {
  return client.sent.map((item) => item.body).join('\n') + '\n' +
    client.beacons.map((b) => (typeof b.payload === 'string' ? b.payload : '')).join('\n');
}

test('клиент: clientId — 32 hex, хранится в localStorage, стабилен', () => {
  const client = loadClient();
  const id = client.Sky.Track.clientId();
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.equal(client.Sky.Track.clientId(), id);
  assert.equal(client.localStorage.data.skyname_analytics_id_v1, id);
  assert.match(client.Sky.Track.sessionId, /^[0-9a-f]{16}$/);
});

test('клиент: батч ровно по 10 событий', () => {
  const client = loadClient();
  for (let i = 0; i < 9; i++) client.Sky.Track.event('buy_click', { sku: 'gems_80', n: i });
  assert.equal(client.sent.length, 0);
  assert.equal(client.Sky.Track.pending(), 9);

  client.Sky.Track.event('buy_click', { sku: 'gems_80', n: 9 });
  assert.equal(client.sent.length, 1);
  assert.equal(client.Sky.Track.pending(), 0);

  const body = client.flushBody(0);
  assert.match(body.cid, /^[0-9a-f]{32}$/);
  assert.match(body.sid, /^[0-9a-f]{16}$/);
  assert.equal(body.events.length, 10);
  assert.equal(body.events[0].name, 'buy_click');
  assert.ok(client.sent[0].url.endsWith('/e'));
  assert.equal(client.sent[0].init.credentials, 'omit');
  assert.equal(client.sent[0].init.headers['Content-Type'], 'application/json');
});

test('клиент: контекст platform/version/lang/screen без PII', () => {
  const client = loadClient();
  client.Sky.Track.event('session_start', { new: true });
  client.Sky.Track.flush();
  const props = client.flushBody(0).events[0].props;
  assert.equal(props.platform, 'web');
  assert.equal(props.version, '1');
  assert.equal(props.lang, 'ru');
  assert.equal(props.screen, '390x844');
  assert.equal(props.dpr, 2);
});

test('клиент: имя, аватар, id и email не уходят', () => {
  const client = loadClient();
  client.Sky.Track.event('buy_click', {
    sku: 'gems_80',
    name: 'Вася',
    avatar: 'https://cdn.example/ava.png',
    vk_user_id: 7654321,
    playerId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    email: 'vasya@mail.ru',
    ip: '10.1.2.3',
    note: 'id bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
  });
  client.Sky.Track.flush();

  const text = bodyText(client);
  for (const needle of ['Вася', 'ava.png', '"vk_user_id"', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'vasya@mail.ru', '10.1.2.3']) {
    assert.equal(text.includes(needle), false, 'не должно уходить: ' + needle);
  }
  const props = client.flushBody(0).events[0].props;
  for (const key of ['name', 'avatar', 'vk_user_id', 'playerId', 'email', 'ip']) {
    assert.equal(Object.prototype.hasOwnProperty.call(props, key), false, 'ключ ' + key);
  }
  assert.equal(props.note, 'id [id]');
});

test('клиент: неверные имена и повторы отбрасываются', () => {
  const client = loadClient();
  assert.equal(client.Sky.Track.event('Vasya Petrov', { a: 1 }), false);
  assert.equal(client.Sky.Track.event('battle-start', { a: 1 }), false);
  assert.equal(client.Sky.Track.pending(), 0);

  client.Sky.Track.event('battle_start', { mode: 'ai', th: 3 });
  client.Sky.Track.event('battle_start', { mode: 'ai', th: 3 });
  assert.equal(client.Sky.Track.pending(), 1);
});

test('клиент: офлайн-очередь ограничена 40, без бесконечного роста', () => {
  const client = loadClient({ online: false });
  for (let i = 0; i < 60; i++) client.Sky.Track.event('buy_click', { sku: 'gems_80', n: i });
  assert.ok(client.Sky.Track.pending() <= 40, 'pending=' + client.Sky.Track.pending());
  assert.ok(client.Sky.Track.dropped() >= 20);
  assert.equal(client.sent.length, 0);
});

test('клиент: pagehide → sendBeacon с session_end', () => {
  const client = loadClient();
  client.docReady();
  client.runTimers();
  assert.ok(client.Sky.Track.pending() >= 1);

  client.Sky.Track.event('battle_start', { mode: 'pvp', th: 4 });
  client.pagehide();

  assert.equal(client.beacons.length, 1);
  const body = JSON.parse(client.beacons[0].payload);
  const names = body.events.map((ev) => ev.name);
  assert.ok(names.includes('session_start'), names.join(','));
  assert.ok(names.includes('session_end'), names.join(','));
  assert.ok(names.includes('battle_start'), names.join(','));
  const end = body.events.find((ev) => ev.name === 'session_end');
  assert.equal(end.props.reason, 'pagehide');
  assert.equal(typeof end.props.dur, 'number');
  assert.equal(client.Sky.Track.pending(), 0);
});

test('клиент: session_start один раз за загрузку', () => {
  const client = loadClient();
  client.docReady();
  client.docReady();
  client.runTimers();
  client.Sky.Track.flush();
  let starts = 0;
  for (const item of client.sent.concat(client.beacons)) {
    const body = JSON.parse(typeof item.payload === 'string' ? item.payload : item.body);
    starts += body.events.filter((ev) => ev.name === 'session_start').length;
  }
  assert.equal(starts, 1);
});

test('клиент: автособытия из Sky.Bus (defense:raid → raid_received)', () => {
  const client = loadClient();
  client.Sky.Bus.emit('defense:raid', { stars: 2, repelled: true, loss: { gold: 100 } });
  client.Sky.Bus.emit('tutorial:step', 3);
  client.Sky.Track.flush();
  const events = client.flushBody(0).events;
  const raid = events.find((ev) => ev.name === 'raid_received');
  const tutorial = events.find((ev) => ev.name === 'tutorial_step');
  assert.ok(raid && raid.props.stars === 2 && raid.props.repelled === true);
  assert.ok(tutorial && tutorial.props.step === 3);
  assert.equal(Object.prototype.hasOwnProperty.call(raid.props, 'loss'), false);
});

test('клиент: js_error и asset_error без URL и секретов', () => {
  const client = loadClient();
  client.emit('win', 'error', {
    message: 'boom vasya@mail.ru',
    filename: 'https://cdn.example/js/battle.js?v=secret',
    lineno: 42
  });
  client.emit('win', 'error', {
    target: { tagName: 'IMG', src: 'https://cdn.example/art/tile.webp?token=abc' }
  });
  client.Sky.Track.flush();

  const events = client.flushBody(0).events;
  const js = events.find((ev) => ev.name === 'js_error');
  const asset = events.find((ev) => ev.name === 'asset_error');
  assert.equal(js.props.msg, 'boom [email]');
  assert.equal(js.props.src, 'battle.js');
  assert.equal(js.props.line, 42);
  assert.equal(asset.props.tag, 'img');
  assert.equal(asset.props.file, 'tile.webp');
  assert.equal(bodyText(client).includes('secret'), false);
});

test('клиент: online после offline → offline_return', () => {
  const client = loadClient({ online: false });
  client.navigator.onLine = true;
  client.emit('win', 'online', {});
  client.Sky.Track.flush();
  const events = client.flushBody(0).events;
  const ev = events.find((item) => item.name === 'offline_return');
  assert.ok(ev, 'нет offline_return');
  assert.ok(ev.props.offline >= 0);
});

test('клиент: мосты battle/store/payment работают сами', async () => {
  const client = loadClient();
  const Sky = client.Sky;
  const calls = { bought: 0, opened: 0, cloud: 0 };

  Sky.Scenes = {
    currentName: 'village',
    go(name, params) { calls.scene = { name: name, params: params }; },
    register() {}
  };
  Sky.Battle = {
    start(params) { Sky.Scenes.go('battle', params); }
  };
  Sky.State = {
    applyBattleResult(res) { calls.result = res; return { ok: true }; }
  };
  Sky.UI = {
    openGems() { calls.opened += 1; }
  };
  Sky.Platform = {
    id: 'vk',
    buyItem() { calls.bought += 1; return Promise.resolve({ ok: true, orderId: '1' }); },
    createWebPayment() { return Promise.resolve({ ok: false, reason: 'cancel' }); }
  };
  Sky.Cloud = {
    offline: false,
    flush() { calls.cloud += 1; return Promise.resolve({ ok: true, rev: 7 }); }
  };

  client.docReady();
  client.runTimers();

  Sky.Battle.start({ pve: { id: 5 }, th: 4 });
  assert.equal(calls.scene.name, 'battle');
  Sky.State.applyBattleResult({ stars: 3, percent: 100, th: 4, loot: { gold: 10, elixir: 5, dark: 1 } });
  Sky.UI.openGems();
  await Sky.Platform.buyItem('gems_80');
  await Sky.Platform.createWebPayment('sub_sky');
  await Sky.Cloud.flush();

  assert.equal(calls.bought, 1);
  assert.equal(calls.opened, 1);
  assert.equal(calls.cloud, 1);

  client.Sky.Track.flush();
  const events = [];
  for (const item of client.sent) events.push.apply(events, JSON.parse(item.body).events);
  const names = events.map((ev) => ev.name);
  for (const name of ['battle_start', 'battle_end', 'store_open',
    'payment_start', 'payment_success', 'payment_fail', 'cloud_sync_ok']) {
    assert.ok(names.includes(name), 'нет ' + name + ' в ' + names.join(','));
  }
  assert.equal(events.filter((ev) => ev.name === 'payment_start').length, 2);
  const start = events.find((ev) => ev.name === 'battle_start');
  assert.equal(start.props.mode, 'pve');
  const end = events.find((ev) => ev.name === 'battle_end');
  assert.equal(end.props.stars, 3);
  assert.equal(end.props.loot, 16);
  const buy = events.find((ev) => ev.name === 'payment_start');
  assert.equal(buy.props.sku, 'gems_80');
});

test('клиент: endpoint берётся из PAYMENTS.url', () => {
  const client = loadClient();
  client.Sky.Config.PAYMENTS.url = 'https://skynew.space/';
  assert.equal(client.Sky.Track.endpoint(), 'https://skynew.space/e');
  client.Sky.Config.ANALYTICS_URL = 'https://metrics.example/e';
  assert.equal(client.Sky.Track.endpoint(), 'https://metrics.example/e');
});

test('клиент: setEnabled(false) останавливает сбор', () => {
  const client = loadClient();
  client.Sky.Track.setEnabled(false);
  assert.equal(client.Sky.Track.event('battle_start', { mode: 'ai' }), false);
  assert.equal(client.Sky.Track.pending(), 0);
  client.Sky.Track.setEnabled(true);
  assert.equal(client.Sky.Track.event('battle_start', { mode: 'ai' }), true);
});

function sentEvents(client) {
  const events = [];
  for (const item of client.sent) {
    events.push.apply(events, JSON.parse(item.body).events);
  }
  for (const item of client.beacons) {
    events.push.apply(events, JSON.parse(item.payload).events);
  }
  return events;
}

test('клиент: session_start ждёт платформу и уходит с vk + версией Update', () => {
  const client = loadClient({ readyState: 'loading' });
  client.win.Sky.Update = { version: () => '20261216-6' };
  client.win.Sky.Platform = { id: 'local' };
  client.docReady(); // DOMContentLoaded: таймер платформы ещё не сработал
  assert.equal(sentEvents(client).filter((e) => e.name === 'session_start').length, 0);

  client.win.Sky.Platform.id = 'vk';
  client.win.Sky.Track.ready('vk');
  client.runTimers();
  client.Sky.Track.flush();

  const starts = sentEvents(client).filter((e) => e.name === 'session_start');
  assert.equal(starts.length, 1, 'session_start должен уйти ровно один раз');
  assert.equal(starts[0].props.platform, 'vk');
  assert.equal(starts[0].props.version, '20261216-6');
});

test('клиент: platform:ready из шины и актуальная платформа в следующих событиях', () => {
  const client = loadClient({ readyState: 'loading' });
  client.win.Sky.Platform = { id: 'yandex' };
  client.docReady();
  client.win.Sky.Bus.emit('platform:ready', { id: 'yandex' });
  client.runTimers();
  client.Sky.Track.event('battle_start', { mode: 'pve', th: 1 });
  client.Sky.Track.flush();

  const events = sentEvents(client);
  const start = events.find((e) => e.name === 'session_start');
  const battle = events.find((e) => e.name === 'battle_start');
  assert.equal(start.props.platform, 'yandex');
  assert.equal(battle.props.platform, 'yandex');
});

test('клиент: версия из ?v=, если Sky.Update недоступен', () => {
  const client = loadClient({ location: { search: '?v=20261216-9&r=1', href: 'https://x/?v=20261216-9&r=1' } });
  client.Sky.Track.event('buy_click', { sku: 'gems_80' });
  client.Sky.Track.flush();
  const props = client.flushBody(0).events[0].props;
  assert.equal(props.version, '20261216-9');
});

test('клиент: new/first_open — только при первом открытии, повторно false', () => {
  const shared = makeStorage();

  const first = loadClient({ localStorage: shared });
  first.docReady();
  first.runTimers();
  first.Sky.Track.flush();
  const e1 = sentEvents(first).find((e) => e.name === 'session_start');
  assert.equal(e1.props.new, true);
  assert.equal(e1.props.first_open, true);
  assert.ok(shared.data.skyname_first_open_v1);

  const second = loadClient({ localStorage: shared });
  second.docReady();
  second.runTimers();
  second.Sky.Track.flush();
  const e2 = sentEvents(second).find((e) => e.name === 'session_start');
  assert.equal(e2.props.new, false);
  assert.equal(e2.props.first_open, false);

  shared.removeItem('skyname_first_open_v1');
  const reset = loadClient({ localStorage: shared });
  reset.docReady();
  reset.runTimers();
  reset.Sky.Track.flush();
  const e3 = sentEvents(reset).find((e) => e.name === 'session_start');
  assert.equal(e3.props.new, true);
  assert.equal(e3.props.first_open, true);
});

test('клиент: consent_accept/play_click/tutorial_skip принимаются', () => {
  const client = loadClient();
  assert.equal(client.Sky.Track.event('consent_accept', { ctx: 'web' }), true);
  assert.equal(client.Sky.Track.event('play_click', { from: 'loader' }), true);
  assert.equal(client.Sky.Track.event('tutorial_skip', { step: 2 }), true);
  assert.equal(client.Sky.Track.event('tutorial_skip', { step: 2 }), false);
  assert.equal(client.Sky.Track.event('unknown_event', {}), false);
});

test('клиент: разведка (recon:true) не логирует battle_start/battle_end, обычные бои — да', () => {
  const client = loadClient();
  const Sky = client.Sky;
  const calls = [];
  Sky.Scenes = {
    currentName: 'village',
    go(name, params) { calls.push({ name: name, params: params }); }
  };
  Sky.State = {
    applyBattleResult(res) { calls.push({ result: res }); return { ok: true }; }
  };
  client.docReady();
  client.runTimers();

  // Разведка: сцена боя с recon:true, боя нет.
  Sky.Scenes.go('battle', { recon: true, th: 3, seed: 7, match: { pvp: true } });
  // Даже если бы результат разведки случайно применился — battle_end не шлём.
  Sky.State.applyBattleResult({ stars: 0, percent: 0, pvp: true });

  Sky.Scenes.go('battle', { th: 4, pvp: { attackId: 'a1' } });
  Sky.State.applyBattleResult({ stars: 2, percent: 60, th: 4, loot: { gold: 5 } });
  Sky.Scenes.go('battle', { th: 2 });
  Sky.State.applyBattleResult({ stars: 1, percent: 30, th: 2, loot: { gold: 1 } });
  Sky.Scenes.go('battle', { th: 1, pve: { id: 1 } });
  Sky.State.applyBattleResult({ stars: 3, percent: 100, th: 1, loot: { gold: 1 }, pvp: false });

  assert.equal(calls.length, 8);
  Sky.Track.flush();
  const events = sentEvents(client);
  const starts = events.filter((e) => e.name === 'battle_start');
  const ends = events.filter((e) => e.name === 'battle_end');
  assert.equal(starts.length, 3);
  assert.deepEqual(starts.map((e) => e.props.mode), ['pvp', 'ai', 'pve']);
  assert.equal(ends.length, 3);
  assert.deepEqual(ends.map((e) => e.props.mode), ['pvp', 'ai', 'pve']);
  assert.equal(ends[0].props.stars, 2);
  assert.equal(ends[2].props.stars, 3);
});

test('клиент: события хаба/наград/рейтинга в каноне и принимаются сервером', async () => {
  const NEW = ['hub_open', 'hub_tab', 'reward_claim', 'reward_grant',
    'daily_claim', 'order_claim', 'leaderboard_open'];
  const client = loadClient();
  for (const name of NEW) {
    assert.equal(client.Sky.Track.event(name, { ok: true }), true, name);
  }
  client.Sky.Track.flush();
  const names = sentEvents(client).map((e) => e.name);
  for (const name of NEW) assert.ok(names.includes(name), name);

  await withServer(async (ctx) => {
    const res = await ctx.post({ cid: SAMPLE_CID, events: NEW.map((n) => event(n, { ok: true })) });
    assert.equal(res.status, 204);
    assert.deepEqual(readEvents(ctx).map((e) => e.name), NEW);
  });
});

test('клиент: hub_open (UI/ProgressUI), hub_tab по клику и leaderboard_open', () => {
  const client = loadClient();
  const Sky = client.Sky;
  let opened = 0;
  const calls = [];
  Sky.Scenes = { currentName: 'village', go() {} };
  Sky.UI = {
    openProgress(view) { opened += 1; calls.push(view); return true; },
    openLeaderboard() { calls.push('lb'); }
  };
  Sky.ProgressUI = {
    normalizeView(v) { return v === 'council' ? 'quests' : String(v || 'now'); },
    open(view) { opened += 1; calls.push('pui:' + view); return true; }
  };
  client.docReady();
  client.runTimers();

  assert.equal(Sky.UI.openProgress('rewards', {}), true);
  assert.equal(Sky.UI.openProgress('council', {}), true);
  assert.equal(Sky.ProgressUI.open('battles'), true);
  Sky.UI.openLeaderboard();
  assert.equal(opened, 3);

  // Клик по неактивной вкладке хаба → hub_tab; по активной — нет.
  const inactiveTab = {
    getAttribute(n) {
      if (n === 'data-pg-tab') return 'quests';
      if (n === 'aria-selected') return 'false';
      return null;
    }
  };
  const activeTab = {
    getAttribute(n) {
      if (n === 'data-pg-tab') return 'quests';
      if (n === 'aria-selected') return 'true';
      return null;
    }
  };
  client.emit('doc', 'click', {
    target: { closest(sel) { return sel === '[data-pg-tab]' ? inactiveTab : null; } }
  });
  client.emit('doc', 'click', {
    target: { closest(sel) { return sel === '[data-pg-tab]' ? activeTab : null; } }
  });

  Sky.Track.flush();
  const events = sentEvents(client);
  const opens = events.filter((e) => e.name === 'hub_open');
  assert.equal(opens.length, 3);
  assert.deepEqual(opens.map((e) => e.props.tab), ['rewards', 'quests', 'battles']);
  assert.ok(opens.every((e) => e.props.from === 'village'));
  const tabs = events.filter((e) => e.name === 'hub_tab');
  assert.equal(tabs.length, 1);
  assert.equal(tabs[0].props.tab, 'quests');
  const lb = events.filter((e) => e.name === 'leaderboard_open');
  assert.equal(lb.length, 1);
  assert.equal(lb[0].props.from, 'village');
});

test('клиент: grantOnce → reward_claim (kind/source/key), already и ошибки не логируются', () => {
  const client = loadClient();
  const Sky = client.Sky;
  let grants = 0;
  Sky.Rewards = {
    grantOnce(key) {
      grants += 1;
      if (key === 'fail:x') return { ok: false, already: false };
      if (key === 'ach:done') return { ok: true, already: true };
      return { ok: true, already: false, reward: { gems: 5 } };
    }
  };
  Sky.State = {
    game: { dailyOrder: { id: 'raid' } },
    dailyClaim(id) { return { ok: id !== 'bad', reward: 3, currency: 'gems' }; },
    claimDaily() { return { ok: true, gems: 2 }; },
    claimDailyOrder() {
      return this.game.dailyOrder.id === 'raid'
        ? { ok: true, reward: 12, bonus: 2500, bonusCurrency: 'gold' }
        : { ok: false };
    }
  };
  client.docReady();
  client.runTimers();

  Sky.Rewards.grantOnce('ach:first_win', { gems: 5 }, { kind: 'ach' });
  Sky.Rewards.grantOnce('level:2', { gems: 5 });
  Sky.Rewards.grantOnce('quest:q1', { gems: 5 }, { kind: 'quest' });
  Sky.Rewards.grantOnce('ach:done', { gems: 5 });
  Sky.Rewards.grantOnce('fail:x', { gems: 5 });
  assert.equal(grants, 5);

  Sky.State.dailyClaim('win', false);
  Sky.State.dailyClaim('bad', false);
  Sky.State.dailyClaim('battles', true);
  Sky.State.claimDaily();
  Sky.State.claimDailyOrder();

  Sky.Track.flush();
  const events = sentEvents(client);
  const claims = events.filter((e) => e.name === 'reward_claim');
  assert.equal(claims.length, 3);
  assert.deepEqual(claims.map((e) => e.props.kind), ['ach', 'level', 'other']);
  assert.deepEqual(claims.map((e) => e.props.source), ['ach', 'level', 'quest']);
  assert.equal(claims[0].props.key, 'ach:first_win');

  const daily = events.filter((e) => e.name === 'daily_claim');
  assert.equal(daily.length, 3);
  assert.deepEqual(daily.map((e) => e.props.kind), ['daily', 'weekly', 'gift']);
  assert.equal(daily[0].props.id, 'win');
  assert.equal(daily[0].props.reward, 3);
  assert.equal(daily[2].props.gems, 2);

  const order = events.filter((e) => e.name === 'order_claim');
  assert.equal(order.length, 1);
  assert.equal(order[0].props.id, 'raid');
  assert.equal(order[0].props.reward, 12);
  assert.equal(order[0].props.bonus, 2500);
});

test('клиент: payment_start/payment_success после Track.ready несут платформу vk', async () => {
  const client = loadClient({ readyState: 'loading' });
  const Sky = client.Sky;
  Sky.Platform = {
    id: 'vk',
    buyItem() { return Promise.resolve({ ok: true, orderId: '1' }); },
    createWebPayment() { return Promise.resolve({ ok: true }); }
  };
  client.docReady();
  client.runTimers();
  Sky.Track.ready('vk');
  const res = await Sky.Platform.buyItem('gems_80');
  assert.equal(res.ok, true);
  Sky.Track.flush();

  const events = sentEvents(client);
  const start = events.find((e) => e.name === 'payment_start');
  const ok = events.find((e) => e.name === 'payment_success');
  assert.ok(start && ok);
  assert.equal(start.props.platform, 'vk');
  assert.equal(ok.props.platform, 'vk');
  assert.equal(start.props.sku, 'gems_80');
  assert.equal(start.props.method, 'vk');
});

/* ------------------------------------------------------------------ */
/* Запуск                                                              */
/* ------------------------------------------------------------------ */

test('клиент: события удержания в словаре и принимаются сервером', async () => {
  const NEW = ['return_visit', 'welcome_back_open', 'return_gift_claim',
    'return_quest_complete', 'login_streak_claim', 'streak_freeze_used',
    'onboard_step', 'onboard_complete'];
  const client = loadClient();
  for (const name of NEW) {
    assert.equal(client.Sky.Track.event(name, { days: 3, day: 4, step: 2 }), true, name);
  }
  client.Sky.Track.flush();
  const names = sentEvents(client).map((e) => e.name);
  for (const name of NEW) assert.ok(names.includes(name), name);

  await withServer(async (ctx) => {
    const res = await ctx.post({
      cid: SAMPLE_CID,
      events: NEW.map((n) => event(n, { days: 3, day: 4, step: 2 }))
    });
    assert.equal(res.status, 204);
    assert.deepEqual(readEvents(ctx).map((e) => e.name), NEW);
  });
});

async function main() {
  let passed = 0;
  const failed = [];

  for (const item of tests) {
    try {
      await item.fn();
      passed += 1;
      console.log('ok ' + passed + ' - ' + item.name);
    } catch (err) {
      failed.push({ name: item.name, err });
      console.error('not ok - ' + item.name);
      console.error('  ' + String(err && err.stack ? err.stack : err).replace(/\n/g, '\n  '));
    }
  }

  console.log('');
  console.log('Итог: ' + passed + ' ok, ' + failed.length + ' fail');
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
