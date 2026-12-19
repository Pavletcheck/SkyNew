#!/usr/bin/env node
/* Офлайн-оболочка PWA: статические проверки sw.js + VM-моки CacheStorage/fetch
 * (install precache, offline navigation fallback, API never cached, versioned
 * JS cache-first, cleanup old caches, skipWaiting/update flow, VK no SW,
 * ограниченный runtime-кэш без precache 3D-ассетов). */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = function (rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); };
const exists = function (rel) { return fs.existsSync(path.join(root, rel)); };
const version = JSON.parse(read('version.json')).version;

let pass = 0;
let fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}

const SW_SRC = read('sw.js');
const PWA_SRC = read('js/core/pwa.js');
const UPDATE_SRC = read('js/core/update.js');

/* ================= 1. Статические проверки ================= */
{
  const sw = SW_SRC;
  const noComments = sw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  ok('sw: SHELL_VERSION совпадает с version.json', new RegExp("SHELL_VERSION\\s*=\\s*['\"]" + version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "['\"]").test(sw));
  const precacheBody = (function () {
    const a = noComments.indexOf('async function precacheShell');
    const b = noComments.indexOf('async function matchCachedIndex');
    return a >= 0 && b > a ? noComments.slice(a, b) : '';
  })();
  ok('sw: precacheShell не перечисляет assets3d (оболочка из index.html)',
    precacheBody.length > 0 && precacheBody.indexOf('assets3d') < 0 && /extractIndexAssetUrls/.test(precacheBody));
  ok('sw: есть caches/respondWith/install/activate/message', /caches\.open\s*\(/.test(noComments) &&
    /respondWith\s*\(/.test(noComments) && /addEventListener\(\s*['"]install['"]/.test(noComments) &&
    /addEventListener\(\s*['"]activate['"]/.test(noComments) && /addEventListener\(\s*['"]message['"]/.test(noComments));
  const installBlock = (function () {
    const a = noComments.indexOf("addEventListener('install'");
    const b = noComments.indexOf("addEventListener('message'", a);
    return a >= 0 && b > a ? noComments.slice(a, b) : '';
  })();
  ok('sw: install НЕ вызывает skipWaiting напрямую (только по message)',
    installBlock.length > 0 && installBlock.indexOf('skipWaiting') < 0 &&
    /SKIP_WAITING/.test(noComments) && /skipWaiting\s*\(/.test(noComments));
  ok('sw: network-only API список содержит обязательные пути',
    ['/save/', '/economy/', '/pvp/', '/time', '/version.json', '/pay/', '/metrics', '/health']
      .every(function (p) { return sw.indexOf("'" + p + "'") >= 0; }));
  ok('sw: runtime-кэш ограничен (<=128 записей, <=96 КБ на файл, суммарный лимит 3 МБ)',
    /RUNTIME_MAX_ENTRIES\s*=\s*(?:[1-9]|[1-9][0-9]|1[01][0-9]|12[0-8])\b/.test(sw) &&
    /RUNTIME_MAX_ENTRY_BYTES\s*=\s*96\s*\*\s*1024/.test(sw) &&
    /RUNTIME_MAX_TOTAL_BYTES\s*=\s*3\s*\*\s*1024\s*\*\s*1024/.test(sw));
  ok('index: есть apple-touch-startup-image portrait и landscape', (function () {
    const html = read('index.html');
    return (html.match(/rel="apple-touch-startup-image"[^>]*orientation: portrait/g) || []).length >= 6 &&
      (html.match(/rel="apple-touch-startup-image"[^>]*orientation: landscape/g) || []).length >= 6;
  })());
}

/* ================= 2. VM-моки CacheStorage/fetch ================= */
function makeResponse(body, opts) {
  return new Response(body == null ? '' : body, opts || { status: 200 });
}

class MockCache {
  constructor(name) { this.name = name; this.map = new Map(); }
  _key(input) {
    if (typeof input === 'string') return input;
    if (input && typeof input.url === 'string') return input.url;
    return String(input);
  }
  async match(input) {
    const key = this._key(input);
    const res = this.map.get(key);
    return res ? res.clone() : undefined;
  }
  async put(input, response) {
    const key = this._key(input);
    this.map.set(key, response.clone());
  }
  async keys() {
    return Array.from(this.map.keys()).map(function (url) { return { url: url }; });
  }
  async delete(input) {
    const key = this._key(input);
    return this.map.delete(key);
  }
}

class MockCaches {
  constructor() { this.map = new Map(); }
  async open(name) {
    if (!this.map.has(name)) this.map.set(name, new MockCache(name));
    return this.map.get(name);
  }
  async keys() { return Array.from(this.map.keys()); }
  async delete(name) { return this.map.delete(name); }
  async has(name) { return this.map.has(name); }
}

function makeSwEnv() {
  const caches = new MockCaches();
  const listeners = {};
  const fetchLog = [];
  const state = { offline: false, skipWaiting: 0, claim: 0, responseOverrides: {} };
  const ctx = {
    console: console,
    URL: URL,
    Response: Response,
    Request: Request,
    Promise: Promise,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    caches: caches,
    location: { href: 'https://skynew.space/sw.js' },
    registration: { scope: 'https://skynew.space/' },
    clients: { claim: function () { state.claim++; return Promise.resolve(); } },
    skipWaiting: function () { state.skipWaiting++; return Promise.resolve(); }
  };
  function fakeFetch(input, init) {
    const raw = typeof input === 'string' ? input : (input && input.url) || String(input);
    const url = new URL(raw);
    fetchLog.push(url.pathname + url.search);
    if (state.offline) return Promise.reject(new Error('offline'));
    const key = url.pathname + url.search;
    if (Object.prototype.hasOwnProperty.call(state.responseOverrides, key)) {
      const ov = state.responseOverrides[key];
      if (ov instanceof Error) return Promise.reject(ov);
      return Promise.resolve(ov.clone());
    }
    const p = url.pathname;
    if (p === '/' || p === '/index.html') {
      return Promise.resolve(new Response(read('index.html'), {
        status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': String(Buffer.byteLength(read('index.html'))) }
      }));
    }
    if (p === '/manifest.webmanifest') {
      return Promise.resolve(new Response(read('manifest.webmanifest'), {
        status: 200, headers: { 'Content-Type': 'application/manifest+json' }
      }));
    }
    if (p.indexOf('/assets/pwa/') === 0) {
      if (!exists(p.slice(1))) return Promise.resolve(makeResponse('not found', { status: 404 }));
      return Promise.resolve(new Response('PNG', { status: 200, headers: { 'Content-Type': 'image/png', 'Content-Length': '3' } }));
    }
    const rel = p.slice(1);
    if (p.indexOf('/css/') === 0 || p.indexOf('/js/') === 0) {
      if (!exists(rel)) return Promise.resolve(makeResponse('not found', { status: 404 }));
      const text = read(rel);
      return Promise.resolve(new Response(text, {
        status: 200, headers: { 'Content-Type': p.endsWith('.css') ? 'text/css' : 'application/javascript', 'Content-Length': String(Buffer.byteLength(text)) }
      }));
    }
    if (p.indexOf('/assets3d/') === 0) {
      return Promise.resolve(new Response('WEBP', { status: 200, headers: { 'Content-Type': 'image/webp', 'Content-Length': '4' } }));
    }
    return Promise.resolve(makeResponse('not found', { status: 404 }));
  }
  ctx.fetch = fakeFetch;
  ctx.self = ctx;
  ctx.addEventListener = function (type, fn) {
    (listeners[type] = listeners[type] || []).push(fn);
  };
  vm.createContext(ctx);
  vm.runInContext(SW_SRC, ctx, { filename: 'sw.js' });

  async function dispatch(type, ev) {
    const waits = [];
    const event = Object.assign({}, ev || {});
    event.waitUntil = function (p) { waits.push(Promise.resolve(p)); };
    for (const fn of (listeners[type] || [])) fn(event);
    await Promise.all(waits);
    return event;
  }

  async function fetchEvent(url, opts) {
    opts = opts || {};
    let responded = null;
    const request = {
      url: new URL(url, 'https://skynew.space/').href,
      method: opts.method || 'GET',
      mode: opts.mode || 'cors'
    };
    const event = {
      request: request,
      respondWith: function (p) { responded = Promise.resolve(p); }
    };
    for (const fn of (listeners.fetch || [])) fn(event);
    let response = null;
    let error = null;
    if (responded) {
      try { response = await responded; } catch (e) { error = e; }
    }
    return { responded: !!responded, response: response, error: error };
  }

  return {
    ctx: ctx, caches: caches, state: state, fetchLog: fetchLog,
    dispatch: dispatch, fetchEvent: fetchEvent
  };
}

async function runSwVmTests() {
  const env = makeSwEnv();
  const SHELL = 'skyname-shell-' + version;
  const RUNTIME = 'skyname-runtime-v1';

  /* --- install: precache оболочки без 17k ассетов и без skipWaiting --- */
  const install = await env.dispatch('install', {});
  await install.waitUntil ? null : null;
  const shell = await env.caches.open(SHELL);
  const keys = Array.from(shell.map.keys());
  const indexUrl = 'https://skynew.space/index.html';
  const scopeUrl = 'https://skynew.space/';
  ok('install: index.html и / в shell-кэше', shell.map.has(indexUrl) && shell.map.has(scopeUrl), keys.length);
  ok('install: manifest и PWA-иконки в precache',
    shell.map.has('https://skynew.space/manifest.webmanifest') &&
    shell.map.has('https://skynew.space/assets/pwa/icon-192.png') &&
    shell.map.has('https://skynew.space/assets/pwa/icon-512.png') &&
    shell.map.has('https://skynew.space/assets/pwa/icon-maskable-512.png') &&
    shell.map.has('https://skynew.space/assets/pwa/apple-touch-icon-180.png'));
  ok('install: CSS/JS с ?v= из index.html в precache',
    shell.map.has('https://skynew.space/css/style.css?v=' + version) &&
    shell.map.has('https://skynew.space/js/main.js?v=' + version) &&
    shell.map.has('https://skynew.space/js/core/pwa.js?v=' + version) &&
    shell.map.has('https://skynew.space/js/config.js?v=' + version));
  ok('install: splash-экраны из index.html в precache',
    shell.map.has('https://skynew.space/assets/pwa/splash-1170x2532.png') &&
    shell.map.has('https://skynew.space/assets/pwa/splash-2048x2732.png'));
  ok('install: НЕ precache’ит assets3d (17k WebP) и api',
    keys.every(function (k) { return k.indexOf('/assets3d/') < 0; }) &&
    keys.every(function (k) { return !/\/save\/|\/economy\/|\/pvp\/|\/version\.json|\/time|\/pay\/|\/metrics|\/health/.test(k); }));
  ok('install: размер precache разумный (без тысяч ассетов)', keys.length > 20 && keys.length < 200, keys.length);
  ok('install: skipWaiting НЕ вызван автоматически', env.state.skipWaiting === 0);

  /* --- навигация: сеть свежая, кэш обновляется; офлайн — fallback --- */
  const liveMarker = '<!doctype html><title>SkyNew fresh</title><div id="app"></div><script src="js/main.js?v=test"></script>';
  env.state.responseOverrides['/'] = new Response(liveMarker, {
    status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
  const navOnline = await env.fetchEvent('/', { mode: 'navigate' });
  const navText = navOnline.response ? await navOnline.response.text() : '';
  ok('navigate online: network-first отдаёт свежий index', navOnline.responded && navText.indexOf('SkyNew fresh') >= 0, navText.slice(0, 60));
  const cachedAfterNav = await shell.match(indexUrl);
  const cachedText = cachedAfterNav ? await cachedAfterNav.text() : '';
  ok('navigate online: обновляет кэш index.html', cachedText.indexOf('SkyNew fresh') >= 0);

  env.state.responseOverrides['/'] = new Error('offline');
  env.state.offline = true;
  const navOffline = await env.fetchEvent('/', { mode: 'navigate' });
  const offText = navOffline.response ? await navOffline.response.text() : '';
  ok('navigate offline: fallback на закэшированный index.html',
    navOffline.responded && navOffline.response && navOffline.response.status === 200 &&
    offText.indexOf('SkyNew fresh') >= 0, { status: navOffline.response && navOffline.response.status });
  const navOffline2 = await env.fetchEvent('/index.html', { mode: 'navigate' });
  ok('navigate offline /index.html: fallback работает', navOffline2.response && navOffline2.response.status === 200);

  /* --- ошибка сети/500 при навигации не кэшируется --- */
  env.state.offline = false;
  const badHtml = '<html>500</html>';
  env.state.responseOverrides['/'] = new Response(badHtml, { status: 500, headers: { 'Content-Type': 'text/html' } });
  const nav500 = await env.fetchEvent('/', { mode: 'navigate' });
  ok('navigate 500: не кэширует ошибку, отдаёт fallback index',
    nav500.response && nav500.response.status === 200);
  const after500 = await shell.match(indexUrl);
  const after500Text = after500 ? await after500.text() : '';
  ok('navigate 500: кэш не затёрт ответом 500', after500Text.indexOf('SkyNew fresh') >= 0);

  /* --- P1-3: навигация на /legal.html не перезаписывает shell index --- */
  env.state.offline = false;
  env.state.responseOverrides['/legal.html'] = new Response(
    '<!doctype html><html><head><title>SkyNew - Обслуживание</title></head><body>legal page</body></html>',
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
  const navLegal = await env.fetchEvent('/legal.html', { mode: 'navigate' });
  const legalText = navLegal.response ? await navLegal.response.text() : '';
  ok('navigate /legal.html online: отдаёт саму страницу', navLegal.responded &&
    legalText.indexOf('legal page') >= 0, legalText.slice(0, 80));
  const shellIdxAfterLegal = await shell.match(indexUrl);
  const shellScopeAfterLegal = await shell.match(scopeUrl);
  const shellIdxText = shellIdxAfterLegal ? await shellIdxAfterLegal.text() : '';
  const shellScopeText = shellScopeAfterLegal ? await shellScopeAfterLegal.text() : '';
  ok('navigate /legal.html: shell index.html и / не перезаписаны legal',
    shellIdxText.indexOf('SkyNew fresh') >= 0 && shellIdxText.indexOf('legal page') < 0 &&
    shellScopeText.indexOf('SkyNew fresh') >= 0 && shellScopeText.indexOf('legal page') < 0);
  env.state.offline = true;
  env.state.responseOverrides['/'] = new Error('offline');
  const navGameOffline = await env.fetchEvent('/', { mode: 'navigate' });
  const gameOfflineText = navGameOffline.response ? await navGameOffline.response.text() : '';
  ok('офлайн / после legal.html: отдаётся игра, не legal',
    navGameOffline.response && navGameOffline.response.status === 200 &&
    gameOfflineText.indexOf('SkyNew fresh') >= 0 && gameOfflineText.indexOf('legal page') < 0,
    gameOfflineText.slice(0, 80));
  env.state.offline = false;

  /* --- API/version никогда не кэшируются и не перехватываются --- */
  const noCachePaths = [
    '/save/get', '/save/put', '/economy/claim', '/economy/state', '/pvp/opponent',
    '/time', '/version.json', '/pay/link', '/metrics', '/health', '/leaderboard', '/vk/purchases'
  ];
  let apiIntercepted = false;
  for (const p of noCachePaths) {
    const r = await env.fetchEvent(p);
    if (r.responded) apiIntercepted = true;
    if (shell.map.has('https://skynew.space' + p)) apiIntercepted = true;
  }
  ok('API/version: не перехватываются SW и не попадают в кэш', !apiIntercepted);

  /* --- версионированные CSS/JS: cache-first --- */
  env.state.offline = true;
  const beforeFetches = env.fetchLog.length;
  const jsRes = await env.fetchEvent('https://skynew.space/js/main.js?v=' + version);
  const jsText = jsRes.response ? await jsRes.response.text() : '';
  ok('versioned JS: cache-first отдаёт из кэша офлайн без сети',
    jsRes.response && jsRes.response.status === 200 && jsText.length > 100 &&
    env.fetchLog.length === beforeFetches, { status: jsRes.response && jsRes.response.status });
  const cssRes = await env.fetchEvent('https://skynew.space/css/style.css?v=' + version);
  ok('versioned CSS: cache-first офлайн', cssRes.response && cssRes.response.status === 200);
  const manRes = await env.fetchEvent('https://skynew.space/manifest.webmanifest');
  ok('manifest: cache-first офлайн', manRes.response && manRes.response.status === 200);
  const iconRes = await env.fetchEvent('https://skynew.space/assets/pwa/icon-192.png');
  ok('PWA icon: cache-first офлайн', iconRes.response && iconRes.response.status === 200);

  /* --- cache miss/ошибка не кэшируются --- */
  env.state.offline = false;
  env.state.responseOverrides['/js/missing.js?v=x'] = new Response('err', { status: 500 });
  const miss500 = await env.fetchEvent('https://skynew.space/js/missing.js?v=x');
  ok('versioned JS 500: не кэшируется', miss500.response && miss500.response.status === 500 &&
    !shell.map.has('https://skynew.space/js/missing.js?v=x'));
  env.state.responseOverrides['/js/fresh.js?v=next'] = new Response('fresh-js', {
    status: 200, headers: { 'Content-Type': 'application/javascript' }
  });
  const fresh1 = await env.fetchEvent('https://skynew.space/js/fresh.js?v=next');
  ok('versioned JS 200: кэшируется по требованию', fresh1.response && fresh1.response.status === 200 &&
    shell.map.has('https://skynew.space/js/fresh.js?v=next'));
  env.state.offline = true;
  const fresh2 = await env.fetchEvent('https://skynew.space/js/fresh.js?v=next');
  ok('versioned JS 200: затем cache-first офлайн', fresh2.response &&
    (await fresh2.response.text()) === 'fresh-js');

  /* --- runtime-кэш небольших картинок: ограниченный и LRU --- */
  env.state.offline = false;
  const small = await env.fetchEvent('https://skynew.space/assets3d/test-small.webp');
  const runtime = await env.caches.open(RUNTIME);
  ok('runtime: небольшая картинка кэшируется по требованию', small.response && small.response.status === 200 &&
    runtime.map.has('https://skynew.space/assets3d/test-small.webp'));
  env.state.responseOverrides['/assets3d/big.webp'] = new Response('BIG', {
    status: 200, headers: { 'Content-Type': 'image/webp', 'Content-Length': '500000' }
  });
  await env.fetchEvent('https://skynew.space/assets3d/big.webp');
  ok('runtime: большая картинка (>96 КБ) не кэшируется',
    !runtime.map.has('https://skynew.space/assets3d/big.webp'));
  env.state.offline = true;
  const smallOff = await env.fetchEvent('https://skynew.space/assets3d/test-small.webp');
  const smallOffText = smallOff.response ? await smallOff.response.text() : '';
  ok('runtime: закэшированная картинка доступна офлайн', smallOffText === 'WEBP');
  env.state.offline = false;
  for (let i = 0; i < 140; i++) {
    await env.fetchEvent('https://skynew.space/assets3d/lru-' + i + '.webp');
  }
  const runtimeKeys = Array.from(runtime.map.keys());
  ok('runtime: LRU-лимит записей соблюдается (<=128)', runtimeKeys.length <= 128 && runtimeKeys.length > 0 &&
    !runtimeKeys.some(function (k) { return /test-small\.webp$/.test(k); }), runtimeKeys.length);
  /* суммарный лимит байт: 128 записей по 30 КБ = 3.9 МБ > 3 МБ, старые вытесняются */
  env.state.responseOverrides = {};
  for (let i = 0; i < 140; i++) {
    env.state.responseOverrides['/assets3d/bytes-' + i + '.webp'] = new Response('x', {
      status: 200, headers: { 'Content-Type': 'image/webp', 'Content-Length': '30000' }
    });
    await env.fetchEvent('https://skynew.space/assets3d/bytes-' + i + '.webp');
  }
  const byteKeys = Array.from(runtime.map.keys());
  ok('runtime: суммарный лимит 3 МБ соблюдается (старые кадры вытесняются)',
    byteKeys.length > 0 && byteKeys.length <= Math.floor((3 * 1024 * 1024) / 30000) &&
    !byteKeys.some(function (k) { return /bytes-0\.webp$/.test(k); }) &&
    byteKeys.some(function (k) { return /bytes-139\.webp$/.test(k); }), byteKeys.length);
  runtime.map.clear();

  /* --- activate: удаляет старые кэши и делает clients.claim --- */
  const old1 = await env.caches.open('skyname-shell-20200101-1');
  await old1.put('https://skynew.space/index.html', new Response('old'));
  const old2 = await env.caches.open('old-legacy-cache');
  await old2.put('https://skynew.space/x', new Response('old'));
  await env.dispatch('activate', {});
  const names = await env.caches.keys();
  ok('activate: старые кэши удалены, shell/runtime сохранены',
    names.indexOf(SHELL) >= 0 && names.indexOf(RUNTIME) >= 0 &&
    names.indexOf('skyname-shell-20200101-1') < 0 && names.indexOf('old-legacy-cache') < 0, names);
  ok('activate: clients.claim вызван', env.state.claim >= 1);

  /* --- message SKIP_WAITING активирует новый SW --- */
  const beforeSkip = env.state.skipWaiting;
  await env.dispatch('message', { data: { type: 'NOOP' } });
  ok('message NOOP: skipWaiting не вызван', env.state.skipWaiting === beforeSkip);
  await env.dispatch('message', { data: { type: 'SKIP_WAITING' } });
  ok('message SKIP_WAITING: вызывает skipWaiting', env.state.skipWaiting === beforeSkip + 1);
}

/* ================= 3. Sky.PWA: ожидание и безопасное применение SW ================= */
async function runPwaSwFlow() {
  const busHandlers = {};
  const emitted = [];
  const timers = [];
  const posted = [];
  let controllerChange = null;
  const reg = {
    waiting: {
      postMessage: function (msg) { posted.push(msg); }
    },
    addEventListener: function () {}
  };
  const ctx = {
    console: console,
    URL: URL,
    URLSearchParams: URLSearchParams,
    setTimeout: function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; },
    clearTimeout: function () {},
    addEventListener: function () {},
    document: {
      readyState: 'loading',
      visibilityState: 'visible',
      body: { classList: { contains: function () { return false; }, add: function () {} } },
      documentElement: { classList: { add: function () {} } },
      addEventListener: function () {},
      getElementById: function () { return null; },
      querySelector: function () { return null; }
    },
    navigator: {
      userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36',
      platform: 'Linux armv8l',
      serviceWorker: {
        controller: { state: 'activated' },
        register: function (url) { return Promise.resolve(reg); },
        addEventListener: function (type, fn) { if (type === 'controllerchange') controllerChange = fn; }
      }
    },
    localStorage: {
      getItem: function () { return null; }, setItem: function () {}, removeItem: function () {}
    },
    location: { protocol: 'https:', hostname: 'skynew.space', href: 'https://skynew.space/', search: '' },
    isSecureContext: true,
    Sky: {
      Bus: {
        on: function (name, fn) { (busHandlers[name] = busHandlers[name] || []).push(fn); },
        emit: function (name, payload) {
          emitted.push({ name: name, payload: payload });
          (busHandlers[name] || []).forEach(function (fn) { fn(payload); });
        }
      },
      Scenes: { currentName: 'battle' },
      Config: { VERSION: 1, PAYMENTS: {} },
      UI: {},
      Cloud: { _saving: 0 },
      PWA: undefined
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(PWA_SRC, ctx, { filename: 'js/core/pwa.js' });
  const PWA = ctx.Sky.PWA;
  const p = PWA.registerServiceWorker();
  ok('PWA: registration возвращает промис /sw.js', !!p);
  await Promise.resolve();
  await Promise.resolve();
  ok('PWA: в бою ожидающий SW НЕ получает SKIP_WAITING', posted.length === 0);
  ok('PWA: hasPendingUpdate()=true при ожидающем SW', PWA.hasPendingUpdate() === true);
  ctx.Sky.Scenes.currentName = 'village';
  ctx.Sky.Bus.emit('scene:changed', 'village');
  while (timers.length) {
    const t = timers.shift();
    t.fn();
  }
  const skipped = posted.some(function (m) { return m && m.type === 'SKIP_WAITING'; });
  ok('PWA: после выхода из боя (village) отправляет SKIP_WAITING', skipped && posted.length === 1, posted);
  let reloaded = false;
  ctx.location.reload = function () { reloaded = true; };
  if (controllerChange) controllerChange();
  ok('PWA: controllerchange не перезагружает страницу сам (без reload-цикла)',
    !reloaded && emitted.some(function (e) { return e.name === 'pwa:sw-activated'; }));
  /* ВК: SW не регистрируется */
  const vkEnv = makePwaVkEnv();
  ok('PWA: в ВК registerServiceWorker() === null (SW не регистрируется)', vkEnv.PWA.registerServiceWorker() === null);
}

function makePwaVkEnv() {
  let regCalled = 0;
  const ctx = {
    console: console,
    URL: URL,
    URLSearchParams: URLSearchParams,
    setTimeout: function () { return 1; },
    clearTimeout: function () {},
    addEventListener: function () {},
    document: {
      readyState: 'loading',
      body: { classList: { contains: function () { return false; }, add: function () {} } },
      documentElement: { classList: { add: function () {} } },
      addEventListener: function () {},
      getElementById: function () { return null; },
      querySelector: function () { return null; }
    },
    navigator: {
      userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36',
      platform: 'Linux armv8l',
      serviceWorker: { register: function () { regCalled++; return Promise.resolve({}); } }
    },
    localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
    location: { protocol: 'https:', hostname: 'vk.com', href: 'https://vk.com/app1', search: '?vk_app_id=1&vk_user_id=2' },
    isSecureContext: true,
    Sky: {
      Bus: { on: function () {}, emit: function () {} },
      Platform: { isVkContext: function () { return true; } },
      Scenes: { currentName: 'village' },
      Config: { VERSION: 1 },
      UI: {}
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(PWA_SRC, ctx, { filename: 'js/core/pwa.js' });
  return { PWA: ctx.Sky.PWA, regCalls: function () { return regCalled; } };
}

/* ================= 4. Sky.Update: не перезагружает страницу в бою ================= */
async function runUpdateBattleGuard() {
  const busHandlers = {};
  const timers = [];
  let replaced = '';
  let timerSeq = 0;
  const ctx = {
    console: console,
    URL: URL,
    URLSearchParams: URLSearchParams,
    Promise: Promise,
    setTimeout: function (fn, ms) {
      const id = ++timerSeq;
      timers.push({ id: id, fn: fn, ms: ms });
      return id;
    },
    clearTimeout: function (id) {
      for (let i = timers.length - 1; i >= 0; i--) if (timers[i].id === id) timers.splice(i, 1);
    },
    sessionStorage: { getItem: function () { return ''; }, setItem: function () {} },
    location: { href: 'https://skynew.space/?v=old', search: '?v=old', pathname: '/', replace: function (u) { replaced = u; } },
    document: {
      visibilityState: 'visible',
      querySelector: function (sel) {
        if (sel.indexOf('update.js') >= 0) return { getAttribute: function () { return 'js/core/update.js?v=old'; } };
        return null;
      },
      getElementById: function () { return null; },
      addEventListener: function () {}
    },
    fetch: function () {
      return Promise.resolve(new Response(JSON.stringify({ version: 'new' }), {
        status: 200, headers: { 'Content-Type': 'application/json' }
      }));
    },
    Sky: {
      Scenes: { currentName: 'battle' },
      Bus: {
        on: function (name, fn) { (busHandlers[name] = busHandlers[name] || []).push(fn); },
        emit: function (name, payload) { (busHandlers[name] || []).forEach(function (fn) { fn(payload); }); }
      },
      PWA: { applyUpdate: function () {} }
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(UPDATE_SRC, ctx, { filename: 'js/core/update.js' });
  const Update = ctx.Sky.Update;
  const r1 = await Update.check();
  ok('Update: в бою check() не запускает перезагрузку',
    r1 === false && replaced === '' && !timers.some(function (t) { return t.ms === 60; }), timers);
  ctx.Sky.Scenes.currentName = 'village';
  ctx.Sky.Bus.emit('scene:changed', 'village');
  await new Promise(function (r) { setTimeout(r, 0); });
  await new Promise(function (r) { setTimeout(r, 0); });
  while (timers.length) {
    const t = timers.shift();
    if (t.ms === 60) t.fn();
  }
  ok('Update: после выхода из боя перезагружает на новую версию', /[?&]v=new/.test(replaced), replaced);
}

(async function main() {
  try {
    await runSwVmTests();
    await runPwaSwFlow();
    await runUpdateBattleGuard();
  } catch (e) {
    fail++;
    console.log('  FAIL: исключение в PWA offline тестах: ' + (e && e.stack ? e.stack : e));
  }
  if (fail) {
    console.log('\ntest_pwa_offline: ' + pass + ' passed, ' + fail + ' failed');
    process.exit(1);
  }
  console.log('test_pwa_offline: ' + pass + ' passed, 0 failed');
})();
