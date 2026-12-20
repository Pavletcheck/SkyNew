#!/usr/bin/env node
/* PWA-проверки SkyNew без браузера: node tools/test_pwa.js
 * manifest/иконки/мета/сборка, service worker, Sky.PWA (standalone/iOS/VK,
 * beforeinstallprompt, Fullscreen API, одноразовая подсказка установки). */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = function (rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); };
const exists = function (rel) { return fs.existsSync(path.join(root, rel)); };

let pass = 0;
let fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}

function pngInfo(rel) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) return null;
  const buf = fs.readFileSync(file);
  if (buf.length < 26) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i++) if (buf[i] !== sig[i]) return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), colorType: buf[25] };
}

function makeClassList(initial) {
  const set = new Set(Array.from(initial || []).map(String));
  return {
    add: function (c) { set.add(c); },
    remove: function (c) { set.delete(c); },
    contains: function (c) { return set.has(c); },
    toggle: function (c, force) {
      const on = force === undefined ? !set.has(c) : !!force;
      if (on) set.add(c); else set.delete(c);
      return on;
    }
  };
}

/* ================= 1. manifest.webmanifest + иконки ================= */
{
  ok('manifest: файл есть', exists('manifest.webmanifest'));
  let m = null;
  try { m = JSON.parse(read('manifest.webmanifest')); } catch (e) { m = null; }
  ok('manifest: валидный JSON', !!m && typeof m === 'object', m);
  if (m) {
    ok('manifest: name/short_name = SkyNew', m.name === 'SkyNew' && m.short_name === 'SkyNew', [m.name, m.short_name]);
    ok('manifest: lang ru, старт/скоуп/id = /',
      m.lang === 'ru' && m.start_url === '/' && m.scope === '/' && m.id === '/',
      { lang: m.lang, start_url: m.start_url, scope: m.scope, id: m.id });
    ok('manifest: display standalone, orientation any',
      m.display === 'standalone' && m.orientation === 'any', { display: m.display, orientation: m.orientation });
    ok('manifest: цвета #1e2942',
      m.background_color === '#1e2942' && m.theme_color === '#1e2942',
      { bg: m.background_color, theme: m.theme_color });
    ok('manifest: есть описание', typeof m.description === 'string' && m.description.length > 20);
    ok('manifest: массив иконок', Array.isArray(m.icons) && m.icons.length >= 3);
    if (Array.isArray(m.icons)) {
      for (const ic of m.icons) {
        const src = String(ic.src || '');
        ok('manifest: иконка ' + src + ' в assets/pwa и PNG',
          /^\.?\/?assets\/pwa\/[^/]+\.png$/.test(src) && exists(src.replace(/^\.?\//, '')),
          ic);
        const info = pngInfo(src.replace(/^\.?\//, ''));
        const sm = /^(\d+)x(\d+)$/.exec(String(ic.sizes || ''));
        ok('manifest: размер ' + src + ' = ' + ic.sizes,
          !!info && !!sm && info.w === Number(sm[1]) && info.h === Number(sm[2]) &&
          info.colorType === 2,
          { info, sizes: ic.sizes, colorType: info && info.colorType });
      }
      const any192 = m.icons.some(function (i) { return i && i.purpose === 'any' && i.sizes === '192x192'; });
      const any512 = m.icons.some(function (i) { return i && i.purpose === 'any' && i.sizes === '512x512'; });
      const mask512 = m.icons.some(function (i) { return i && i.purpose === 'maskable' && i.sizes === '512x512'; });
      ok('manifest: есть 192/512 any и 512 maskable', any192 && any512 && mask512, m.icons);
    }
  }
  const apple = pngInfo('assets/pwa/apple-touch-icon-180.png');
  ok('apple-touch-icon-180: PNG 180x180 без прозрачности (RGB)',
    !!apple && apple.w === 180 && apple.h === 180 && apple.colorType === 2, apple);
  {
    const html = read('index.html');
    const splashLinks = [];
    const re = /<link\b[^>]*rel="apple-touch-startup-image"[^>]*>/g;
    let m;
    while ((m = re.exec(html))) splashLinks.push(m[0]);
    const portrait = splashLinks.filter(function (t) { return /orientation:\s*portrait/.test(t); });
    const landscape = splashLinks.filter(function (t) { return /orientation:\s*landscape/.test(t); });
    ok('splash: apple-touch-startup-image для portrait и landscape (>=6 каждого)',
      portrait.length >= 6 && landscape.length >= 6, { portrait: portrait.length, landscape: landscape.length });
    ok('splash: есть типичные iPhone (390x844@3) и iPad (1024x1366@2)',
      /assets\/pwa\/splash-1170x2532\.png/.test(html) &&
      /assets\/pwa\/splash-1290x2796\.png/.test(html) &&
      /assets\/pwa\/splash-2048x2732\.png/.test(html) &&
      /assets\/pwa\/splash-2732x2048\.png/.test(html));
    let allOk = true;
    const bad = [];
    for (const tag of splashLinks) {
      const hm = /href="([^"]+)"/.exec(tag);
      const mm = /media="([^"]+)"/.exec(tag);
      if (!hm || !mm || !/orientation:\s*(portrait|landscape)/.test(mm[1])) { allOk = false; bad.push(tag); continue; }
      const rel = hm[1];
      const png = pngInfo(rel);
      const dim = /splash-(\d+)x(\d+)\.png$/.exec(rel);
      if (!png || !dim || png.w !== Number(dim[1]) || png.h !== Number(dim[2]) || png.colorType !== 2) {
        allOk = false;
        bad.push(rel);
      }
    }
    ok('splash: все файлы существуют, PNG RGB нужного размера и media с orientation',
      splashLinks.length > 0 && allOk, bad);
    const totalBytes = splashLinks.reduce(function (sum, tag) {
      const hm = /href="([^"]+)"/.exec(tag);
      if (!hm) return sum;
      try { return sum + fs.statSync(path.join(root, hm[1])).size; } catch (e) { return sum; }
    }, 0);
    ok('splash: суммарный размер разумный (<2 МБ)', totalBytes > 0 && totalBytes < 2 * 1024 * 1024, totalBytes);
  }
  const i512 = pngInfo('assets/pwa/icon-512.png');
  const mask = pngInfo('assets/pwa/icon-maskable-512.png');
  ok('icon-512 и icon-maskable-512: PNG 512x512 RGB',
    !!i512 && i512.w === 512 && i512.h === 512 && i512.colorType === 2 &&
    !!mask && mask.w === 512 && mask.h === 512 && mask.colorType === 2,
    { i512, mask });
}

/* ================= 2. sw.js (офлайн-оболочка) ================= */
{
  ok('sw.js: файл есть', exists('sw.js'));
  const sw = read('sw.js');
  const noComments = sw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  ok('sw.js: install + skipWaiting по сообщению', /addEventListener\(\s*['"]install['"]/.test(noComments) && /skipWaiting\s*\(/.test(noComments) && /SKIP_WAITING/.test(noComments));
  ok('sw.js: activate + clients.claim', /addEventListener\(\s*['"]activate['"]/.test(noComments) && /clients\.claim\s*\(/.test(noComments));
  ok('sw.js: offline shell (caches/respondWith) и network-only API',
    /addEventListener\(\s*['"]fetch['"]/.test(noComments) && /respondWith\s*\(/.test(noComments) &&
    /caches\.open\s*\(/.test(noComments) && noComments.indexOf('/version.json') >= 0 &&
    noComments.indexOf('/save/') >= 0 && noComments.indexOf('/economy/') >= 0 &&
    noComments.indexOf('/pvp/') >= 0);
  const swInstallBlock = (function () {
    const a = noComments.indexOf("addEventListener('install'");
    const b = noComments.indexOf("addEventListener('message'", a);
    return a >= 0 && b > a ? noComments.slice(a, b) : '';
  })();
  ok('sw.js: install не вызывает skipWaiting сам, пока страница не разрешит',
    swInstallBlock.length > 0 && swInstallBlock.indexOf('skipWaiting') < 0);
  ok('sw.js: SHELL_VERSION = 20261218-30', /SHELL_VERSION\s*=\s*'20261218-30'/.test(sw));
}

/* ================= 3. index.html, версия, RELEASE/build/dev_server ================= */
{
  const html = read('index.html');
  const version = (JSON.parse(read('version.json')).version || '');
  ok('version: 20261218-30', version === '20261218-30', version);
  ok('index: версия 20261218-30', html.indexOf('?v=20261218-30') > 0 && html.indexOf('?v=20261217-8') < 0);
  const tokens = Array.from(new Set((html.match(/[?&]v=([^"'&\s>]+)/g) || []).map(function (s) { return s.slice(3); })));
  ok('index: все ?v= совпадают с version.json', tokens.length > 0 && tokens.every(function (v) { return v === version; }), tokens);
  const escVer = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  ok('index: link rel=manifest', /<link\s+rel="manifest"\s+href="manifest\.webmanifest">/.test(html));
  ok('index: apple-touch-icon 180x180', /<link\s+rel="apple-touch-icon"[^>]*href="assets\/pwa\/apple-touch-icon-180\.png"/.test(html));
  ok('index: apple-mobile-web-app-title SkyNew', /<meta\s+name="apple-mobile-web-app-title"\s+content="SkyNew">/.test(html));
  ok('index: apple-mobile-web-app-status-bar-style black-translucent',
    /<meta\s+name="apple-mobile-web-app-status-bar-style"\s+content="black-translucent">/.test(html));
  ok('index: подключён js/core/pwa.js нужной версии',
    new RegExp('src="js/core/pwa\\.js\\?v=' + escVer + '"').test(html));
  const posPwa = html.indexOf('js/core/pwa.js');
  const posProfile = html.indexOf('js/ui/profile.js');
  ok('index: pwa.js подключён до profile.js', posPwa > 0 && posProfile > posPwa, { posPwa, posProfile });

  ok('build_release: копирует manifest.webmanifest, sw.js и assets/pwa',
    /PWA_MANIFEST_REL\s*=\s*'manifest\.webmanifest'/.test(read('tools/build_release.js')) &&
    /copyRel\(PWA_MANIFEST_REL/.test(read('tools/build_release.js')) &&
    /copyRel\(SW_REL/.test(read('tools/build_release.js')) &&
    /copyDir\(PWA_ICONS_DIR/.test(read('tools/build_release.js')));
  const build = read('tools/build_release.js');
  ok('build_release: checkDist проверяет PWA-манифест, иконки (PNG IHDR), splash и sw.js',
    /checkPwaDist/.test(build) && /readPngInfo/.test(build) &&
    /apple-touch-icon-180\.png/.test(build) && /skipWaiting/.test(build) && /clients\.claim/.test(build) &&
    /PWA_REQUIRED_SPLASH/.test(build) && /apple-touch-startup-image/.test(build) &&
    /SHELL_VERSION/.test(build));
  ok('dev_server: MIME application/manifest+json для .webmanifest',
    /\.webmanifest['"]?\s*:\s*['"]application\/manifest\+json/.test(read('tools/dev_server.js')));
  ok('RELEASE.md: раздел «Изменения 20261217-8» с PWA/SW/подсказкой/fullscreen/ландшафтом',
    /## Изменения 20261217-8/.test(read('RELEASE.md')) &&
    /manifest\.webmanifest/.test(read('RELEASE.md')) &&
    /sw\.js/.test(read('RELEASE.md')) &&
    /beforeinstallprompt/.test(read('RELEASE.md')) &&
    /Fullscreen API/.test(read('RELEASE.md')) &&
    /landscape|ландшафт/i.test(read('RELEASE.md')));
  ok('RELEASE.md: новый раздел «Изменения 20261218-30» после шапки (очередь уведомлений + HUD)',
    /## Изменения 20261218-30/.test(read('RELEASE.md')) &&
    read('RELEASE.md').indexOf('## Изменения 20261218-30') <
      read('RELEASE.md').indexOf('## Изменения 20261217-8') &&
    /enqueueNotice/.test(read('RELEASE.md')) && /hud-bonus-col/.test(read('RELEASE.md')));
  ok('profile.js: кнопки data-act="install" и data-act="fullscreen" в .prof-actions',
    /data-act="install"/.test(read('js/ui/profile.js')) &&
    /data-act="fullscreen"/.test(read('js/ui/profile.js')) &&
    /prof-action/.test(read('js/ui/profile.js')) &&
    /pwa:fullscreen/.test(read('js/ui/profile.js')) &&
    /promptInstall/.test(read('js/ui/profile.js')) &&
    /toggleFullscreen/.test(read('js/ui/profile.js')));
  ok('style.css: standalone media и скрытие кнопок установки/фуллскрина',
    /@media \(display-mode: standalone\)/.test(read('css/style.css')) &&
    /data-act="install"[\s\S]*?display:\s*none !important/.test(read('css/style.css')));
}

/* ================= 4. Sky.PWA в vm-моках ================= */
const PWA_SRC = read('js/core/pwa.js');

function makeEnv(opts) {
  opts = opts || {};
  const storage = Object.assign({}, opts.storage || {});
  const calls = {
    modal: [],
    emitted: [],
    registered: [],
    promptCalls: 0,
    prevented: 0,
    unlocked: 0,
    closed: []
  };
  const winListeners = {};
  const docListeners = {};
  const busHandlers = {};
  const timers = { timeouts: [], intervals: [] };
  const state = {
    userAgent: opts.userAgent || 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    platform: opts.platform || 'iPhone',
    maxTouchPoints: opts.maxTouchPoints === undefined ? 5 : opts.maxTouchPoints,
    standaloneNav: !!opts.standaloneNav,
    matchMediaStandalone: !!opts.matchMediaStandalone,
    protocol: opts.protocol || 'https:',
    hostname: opts.hostname || 'skynew.space',
    search: opts.search || '',
    secureContext: opts.secureContext !== false,
    readyState: opts.readyState || 'loading',
    vkPlatform: !!opts.vkPlatform,
    vkBridge: !!opts.vkBridge,
    bodyClasses: new Set(opts.bodyClasses || []),
    hasModalBg: !!opts.hasModalBg,
    hasTutVisible: !!opts.hasTutVisible,
    hasGateVisible: !!opts.hasGateVisible,
    profileOpen: !!opts.profileOpen,
    sceneName: opts.sceneName || 'village',
    fullscreenEnabled: opts.fullscreenEnabled !== false,
    hasRequestFs: opts.hasRequestFs !== false,
    hasWebkitFs: !!opts.hasWebkitFs,
    fsElement: null,
    modalReturnsNull: !!opts.modalReturnsNull,
    hasSW: opts.serviceWorker !== false
  };
  const body = { classList: makeClassList(state.bodyClasses) };
  const documentElement = {
    classList: makeClassList([]),
    requestFullscreen: state.hasRequestFs
      ? function () { state.fsElement = documentElement; return Promise.resolve(); }
      : undefined,
    webkitRequestFullscreen: state.hasWebkitFs
      ? function () { state.fsElement = documentElement; return Promise.resolve(); }
      : undefined
  };
  const doc = {
    readyState: state.readyState,
    body: body,
    documentElement: documentElement,
    fullscreenEnabled: state.fullscreenEnabled,
    exitFullscreen: function () { state.fsElement = null; return Promise.resolve(); },
    webkitExitFullscreen: function () { state.fsElement = null; return Promise.resolve(); },
    getElementById: function (id) {
      if (id === 'tut-root') {
        return { classList: makeClassList(state.hasTutVisible ? [] : ['hidden']) };
      }
      if (id === 'consent-gate') {
        return { classList: makeClassList(state.hasGateVisible ? [] : ['hidden']) };
      }
      return null;
    },
    querySelector: function (sel) {
      if (sel === '#modal-root .modal-bg') return state.hasModalBg ? { tag: 'modal-bg' } : null;
      return null;
    },
    addEventListener: function (type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); }
  };
  Object.defineProperty(doc, 'fullscreenElement', { get: function () { return state.fsElement; } });
  Object.defineProperty(doc, 'webkitFullscreenElement', { get: function () { return state.fsElement; } });

  const nav = {
    userAgent: state.userAgent,
    platform: state.platform,
    maxTouchPoints: state.maxTouchPoints,
    serviceWorker: state.hasSW ? {
      register: function (p) { calls.registered.push(p); return Promise.resolve({ scope: '/' }); }
    } : undefined
  };
  Object.defineProperty(nav, 'standalone', { get: function () { return state.standaloneNav ? true : undefined; } });

  const localStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
    setItem: function (k, v) { storage[k] = String(v); },
    removeItem: function (k) { delete storage[k]; }
  };

  const sky = {
    Bus: {
      on: function (name, fn) { (busHandlers[name] = busHandlers[name] || []).push(fn); },
      emit: function (name, payload) {
        calls.emitted.push({ name: name, payload: payload });
        (busHandlers[name] || []).forEach(function (fn) { try { fn(payload); } catch (e) { /* ignore */ } });
      }
    },
    Scenes: { currentName: state.sceneName },
    UI: {
      modal: function (o) {
        calls.modal.push(o);
        return state.modalReturnsNull ? null : { tag: 'modal' };
      },
      _profileIsOpen: function () { return state.profileOpen; }
    }
  };
  /* Мини-очередь уведомлений, повторяющая контракт Sky.UI в panels.js:
     блокировка чужой модалкой/туториалом/профилем/гейтом, дедупликация,
     onClose при закрытии. */
  const notice = { queue: [], active: null };
  function noticeBlockedMock() {
    if (state.hasModalBg || state.hasTutVisible || state.profileOpen || state.hasGateVisible) return true;
    if (state.bodyClasses.has('sky-consent-open') || state.bodyClasses.has('sky-panel-open') ||
        state.bodyClasses.has('sky-profile-open')) return true;
    return false;
  }
  function pumpNoticeMock() {
    if (notice.active) return;
    if (!notice.queue.length) return;
    if (noticeBlockedMock()) return;
    let guard = 0;
    while (notice.queue.length && !notice.active && guard++ < 50) {
      const it = notice.queue.shift();
      if (typeof it.when === 'function') {
        let ready = false;
        try { ready = !!it.when(); } catch (e) { ready = false; }
        if (!ready) continue;
      }
      notice.active = it;
      let res;
      try { res = it.show(); } catch (e) { res = false; }
      if (res === false || state.modalReturnsNull) {
        notice.active = null;
      }
    }
  }
  sky.UI.enqueueNotice = function (opts) {
    opts = opts || {};
    if (!opts.id || typeof opts.show !== 'function') return false;
    if (notice.active && notice.active.id === opts.id) return false;
    if (notice.queue.some(function (it) { return it.id === opts.id; })) return false;
    notice.queue.push({
      id: String(opts.id),
      when: typeof opts.when === 'function' ? opts.when : null,
      show: opts.show,
      onClose: typeof opts.onClose === 'function' ? opts.onClose : null
    });
    pumpNoticeMock();
    return true;
  };
  if (opts.platformMissing) {
    // Sky.Platform ещё не инициализирован
  } else {
    sky.Platform = {
      isVkContext: function () { return state.vkPlatform; }
    };
  }

  const ctx = {
    console: console,
    URLSearchParams: URLSearchParams,
    URL: URL,
    document: doc,
    navigator: nav,
    localStorage: localStorage,
    location: {
      protocol: state.protocol,
      hostname: state.hostname,
      search: state.search,
      href: state.protocol + '//' + state.hostname + '/' + state.search
    },
    screen: {
      orientation: {
        unlock: function () { calls.unlocked++; },
        lock: function () { return Promise.resolve(); }
      }
    },
    matchMedia: function (q) {
      return { matches: /standalone/.test(q) ? state.matchMediaStandalone : false };
    },
    addEventListener: function (type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); },
    setTimeout: function (fn, ms) {
      const id = timers.timeouts.length + 1;
      timers.timeouts.push({ id: id, fn: fn, ms: ms });
      return id;
    },
    clearTimeout: function (id) { timers.timeouts = timers.timeouts.filter(function (t) { return t.id !== id; }); },
    setInterval: function (fn, ms) {
      const id = timers.intervals.length + 1;
      timers.intervals.push({ id: id, fn: fn, ms: ms });
      return id;
    },
    clearInterval: function (id) { timers.intervals = timers.intervals.filter(function (t) { return t.id !== id; }); }
  };
  ctx.window = ctx;
  ctx.isSecureContext = state.secureContext;
  ctx.Sky = sky;
  if (opts.vkBridge) ctx.vkBridge = { send: function () { return Promise.resolve({}); } };
  vm.createContext(ctx);
  vm.runInContext(PWA_SRC, ctx, { filename: 'js/core/pwa.js' });

  return {
    ctx: ctx,
    PWA: ctx.Sky.PWA,
    state: state,
    calls: calls,
    storage: storage,
    winListeners: winListeners,
    docListeners: docListeners,
    busHandlers: busHandlers,
    timers: timers,
    doc: doc,
    notice: notice,
    pumpQueue: pumpNoticeMock,
    closeNotice: function () {
      if (!notice.active) return false;
      const it = notice.active;
      notice.active = null;
      calls.closed.push(it.id);
      if (it.onClose) it.onClose();
      pumpNoticeMock();
      return true;
    },
    dispatchWindow: function (type, ev) {
      (winListeners[type] || []).forEach(function (fn) { fn(ev); });
    },
    dispatchDoc: function (type, ev) {
      (docListeners[type] || []).forEach(function (fn) { fn(ev); });
    }
  };
}

async function runPwaTests() {
  /* --- isStandalone / isIOS --- */
  ok('pwa: isStandalone false в обычном браузере', makeEnv({}).PWA.isStandalone() === false);
  ok('pwa: isStandalone true по matchMedia display-mode: standalone',
    makeEnv({ matchMediaStandalone: true }).PWA.isStandalone() === true);
  ok('pwa: isStandalone true по navigator.standalone (iOS)',
    makeEnv({ standaloneNav: true }).PWA.isStandalone() === true);

  ok('pwa: isIOS true для iPhone Safari', makeEnv({}).PWA.isIOS() === true);
  ok('pwa: isIOS false для Android',
    makeEnv({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36', platform: 'Linux armv8l', maxTouchPoints: 5 }).PWA.isIOS() === false);
  ok('pwa: isIOS true для iPadOS в десктопном режиме (MacIntel + touch)',
    makeEnv({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 5 }).PWA.isIOS() === true);

  /* --- isVK --- */
  ok('pwa: isVK true через Sky.Platform.isVkContext', makeEnv({ vkPlatform: true }).PWA.isVK() === true);
  ok('pwa: isVK true по vk_* параметрам URL даже без Sky.Platform',
    makeEnv({ platformMissing: true, search: '?vk_app_id=1&vk_user_id=2&sign=x' }).PWA.isVK() === true);
  ok('pwa: isVK true при наличии vkBridge', makeEnv({ vkBridge: true }).PWA.isVK() === true);
  ok('pwa: isVK false в обычном браузере', makeEnv({}).PWA.isVK() === false);

  /* --- installMode --- */
  ok('pwa: installMode ios на iPhone Safari', makeEnv({}).PWA.installMode() === 'ios');
  ok('pwa: installMode standalone', makeEnv({ matchMediaStandalone: true }).PWA.installMode() === 'standalone');
  ok('pwa: installMode none на Android без beforeinstallprompt',
    makeEnv({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36', platform: 'Linux armv8l' }).PWA.installMode() === 'none');
  ok('pwa: installMode none в ВК (даже на iPhone)',
    makeEnv({ vkPlatform: true }).PWA.installMode() === 'none');

  /* --- beforeinstallprompt / promptInstall --- */
  {
    const env = makeEnv({
      userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36',
      platform: 'Linux armv8l'
    });
    env.PWA.initInstallPrompt();
    ok('pwa: до события canInstall=false', env.PWA.canInstall() === false);
    let promptCalled = 0;
    const ev = {
      preventDefault: function () { env.calls.prevented++; },
      prompt: function () { promptCalled++; env.calls.promptCalls++; return Promise.resolve(); },
      userChoice: Promise.resolve({ outcome: 'accepted' })
    };
    env.dispatchWindow('beforeinstallprompt', ev);
    ok('pwa: beforeinstallprompt → preventDefault и сохранение события',
      env.calls.prevented === 1 && env.PWA.canInstall() === true);
    ok('pwa: installMode android при отложенном prompt', env.PWA.installMode() === 'android');
    ok('pwa: событие pwa:installprompt в шине',
      env.calls.emitted.some(function (e) { return e.name === 'pwa:installprompt' && e.payload.available === true; }));
    const res = await env.PWA.promptInstall();
    ok('pwa: promptInstall accepted → ok, prompt вызван, событие очищено',
      res && res.ok === true && res.outcome === 'accepted' && promptCalled === 1 && env.PWA.canInstall() === false, res);
    const res2 = await env.PWA.promptInstall();
    ok('pwa: повторный promptInstall без события → unavailable',
      res2 && res2.ok === false && res2.reason === 'unavailable', res2);
    env.dispatchWindow('appinstalled', {});
    ok('pwa: appinstalled эмитит pwa:install {installed:true}',
      env.calls.emitted.some(function (e) { return e.name === 'pwa:install' && e.payload.installed === true; }));
  }
  {
    const env = makeEnv({
      userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36',
      platform: 'Linux armv8l'
    });
    env.PWA.initInstallPrompt();
    env.dispatchWindow('beforeinstallprompt', {
      preventDefault: function () {},
      prompt: function () { return Promise.resolve(); },
      userChoice: Promise.resolve({ outcome: 'dismissed' })
    });
    const res = await env.PWA.promptInstall();
    ok('pwa: promptInstall dismissed → ok:false, reason cancelled, событие очищено',
      res && res.ok === false && res.reason === 'cancelled' && res.outcome === 'dismissed' && env.PWA.canInstall() === false, res);
  }
  {
    const env = makeEnv({});
    const res = await env.PWA.promptInstall();
    ok('pwa: promptInstall на iOS без события → ios_manual',
      res && res.ok === false && res.reason === 'ios_manual', res);
  }

  /* --- service worker registration --- */
  {
    const env = makeEnv({ serviceWorker: true });
    const p = env.PWA.registerServiceWorker();
    ok('pwa: sw регистрируется /sw.js в https secure context (updateViaCache: none)',
      !!p && env.calls.registered.length === 1 && env.calls.registered[0] === '/sw.js', env.calls.registered);
  }
  ok('pwa: sw не регистрируется в ВК',
    makeEnv({ serviceWorker: true, vkPlatform: true }).PWA.registerServiceWorker() === null);
  ok('pwa: sw не регистрируется в file://',
    makeEnv({ serviceWorker: true, protocol: 'file:', hostname: '' }).PWA.registerServiceWorker() === null);
  ok('pwa: sw не регистрируется на http вне localhost',
    makeEnv({ serviceWorker: true, protocol: 'http:', hostname: 'skynew.space' }).PWA.registerServiceWorker() === null);
  {
    const env = makeEnv({ serviceWorker: true, protocol: 'http:', hostname: '127.0.0.1' });
    env.PWA.registerServiceWorker();
    ok('pwa: sw регистрируется на http://127.0.0.1 (localhost)', env.calls.registered.length === 1);
  }
  ok('pwa: sw не регистрируется при isSecureContext=false',
    makeEnv({ serviceWorker: true, secureContext: false }).PWA.registerServiceWorker() === null);

  /* --- Fullscreen API --- */
  {
    const env = makeEnv({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36', platform: 'Linux armv8l' });
    ok('pwa: canFullscreen true при requestFullscreen + fullscreenEnabled',
      env.PWA.canFullscreen() === true);
    ok('pwa: isFullscreen изначально false', env.PWA.isFullscreen() === false);
    const on = await env.PWA.toggleFullscreen();
    ok('pwa: toggleFullscreen вход → true, isFullscreen, событие pwa:fullscreen',
      on === true && env.PWA.isFullscreen() === true &&
      env.calls.emitted.some(function (e) { return e.name === 'pwa:fullscreen' && e.payload.fullscreen === true; }),
      { on, emitted: env.calls.emitted });
    const off = await env.PWA.toggleFullscreen();
    ok('pwa: toggleFullscreen выход → false, unlock ориентации, событие pwa:fullscreen',
      off === false && env.PWA.isFullscreen() === false && env.calls.unlocked >= 1 &&
      env.calls.emitted.some(function (e) { return e.name === 'pwa:fullscreen' && e.payload.fullscreen === false; }),
      { off, unlocked: env.calls.unlocked });
  }
  ok('pwa: canFullscreen false без API (iPhone Safari)',
    makeEnv({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', platform: 'iPhone', hasRequestFs: false }).PWA.canFullscreen() === false);
  {
    const env = makeEnv({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      hasRequestFs: false
    });
    const res = await env.PWA.toggleFullscreen();
    ok('pwa: toggleFullscreen без API не падает и возвращает false', res === false);
  }
  ok('pwa: canFullscreen false при fullscreenEnabled=false',
    makeEnv({ fullscreenEnabled: false }).PWA.canFullscreen() === false);
  ok('pwa: canFullscreen false на iOS с одним webkit-API без стандартного',
    makeEnv({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      hasRequestFs: false,
      hasWebkitFs: true
    }).PWA.canFullscreen() === false);
  ok('pwa: canFullscreen true на iPad со стандартным API',
    makeEnv({
      userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
      platform: 'iPad'
    }).PWA.canFullscreen() === true);
  {
    const env = makeEnv({
      userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36',
      platform: 'Linux armv8l',
      hasRequestFs: false,
      hasWebkitFs: true
    });
    ok('pwa: canFullscreen true через webkitRequestFullscreen', env.PWA.canFullscreen() === true);
    const on = await env.PWA.toggleFullscreen();
    ok('pwa: webkitRequestFullscreen вход работает', on === true && env.PWA.isFullscreen() === true);
  }
  {
    const env = makeEnv({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36',
      platform: 'Win32'
    });
    env.PWA.init();
    env.state.fsElement = env.doc.documentElement;
    env.dispatchDoc('fullscreenchange', {});
    ok('pwa: fullscreenchange эмитит pwa:fullscreen {fullscreen:true}',
      env.calls.emitted.some(function (e) { return e.name === 'pwa:fullscreen' && e.payload.fullscreen === true; }));
    env.state.fsElement = null;
    env.dispatchDoc('fullscreenchange', {});
    ok('pwa: fullscreenchange при выходе эмитит fullscreen:false',
      env.calls.emitted.some(function (e) { return e.name === 'pwa:fullscreen' && e.payload.fullscreen === false; }));
  }

  /* --- одноразовая iOS-подсказка через общую очередь --- */
  {
    const env = makeEnv({});
    const queued = env.PWA.maybeShowInstallHint();
    const m = env.calls.modal[0];
    ok('hint: ставится в очередь и показывается на iOS в деревне без модалок',
      queued === true && env.notice.active && env.notice.active.id === 'pwa-install-hint' &&
      env.calls.modal.length === 1, env.notice);
    ok('hint: текст «Домой» / «Поделиться → На экран „Домой“ → Добавить» и кнопка «Понятно»',
      !!m && /Домой/.test(m.bodyHTML) && /Поделиться/.test(m.bodyHTML) &&
      /Добавить/.test(m.bodyHTML) &&
      Array.isArray(m.actions) && m.actions.length === 1 && m.actions[0].label === 'Понятно',
      m);
    ok('hint: до закрытия флаг ещё не ставится', !env.storage.skyname_pwa_install_hint_v1, env.storage);
    ok('hint: повторный enqueue, пока показано, дедуплицируется',
      env.PWA.maybeShowInstallHint() === false && env.calls.modal.length === 1);
    env.closeNotice();
    ok('hint: после закрытия факт показа запоминается в localStorage skyname_pwa_install_hint_v1',
      env.storage.skyname_pwa_install_hint_v1 === '1', env.storage);
    const again = env.PWA.maybeShowInstallHint();
    ok('hint: повторно не показывается', again === false && env.calls.modal.length === 1);
  }
  {
    const env = makeEnv({ storage: { skyname_pwa_install_hint_v1: '1' } });
    ok('hint: не показывается, если флаг уже стоит',
      env.PWA.maybeShowInstallHint() === false && env.calls.modal.length === 0);
  }
  {
    const env = makeEnv({ vkPlatform: true });
    ok('hint: не показывается в ВК и не ставит флаг',
      env.PWA.maybeShowInstallHint() === false && env.calls.modal.length === 0 &&
      !env.storage.skyname_pwa_install_hint_v1);
  }
  {
    const env = makeEnv({ matchMediaStandalone: true });
    ok('hint: не показывается в standalone',
      env.PWA.maybeShowInstallHint() === false && env.calls.modal.length === 0);
  }
  {
    const env = makeEnv({
      userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36',
      platform: 'Linux armv8l'
    });
    ok('hint: не показывается не на iOS',
      env.PWA.maybeShowInstallHint() === false && env.calls.modal.length === 0);
  }
  {
    const env = makeEnv({ hasModalBg: true });
    const first = env.PWA.maybeShowInstallHint();
    const blocked = first === true && env.calls.modal.length === 0 &&
      !env.storage.skyname_pwa_install_hint_v1 &&
      env.notice.queue.some(function (it) { return it.id === 'pwa-install-hint'; });
    env.state.hasModalBg = false;
    env.pumpQueue();
    const shownAfter = env.calls.modal.length === 1 && env.notice.active &&
      env.notice.active.id === 'pwa-install-hint';
    env.closeNotice();
    ok('hint: ждёт закрытия модалки (нет флага при блокировке), потом показывает и ставит флаг',
      blocked && shownAfter && env.storage.skyname_pwa_install_hint_v1 === '1');
  }
  {
    const env = makeEnv({ hasTutVisible: true });
    const queued = env.PWA.maybeShowInstallHint();
    const blocked = queued === true && env.calls.modal.length === 0 &&
      !env.storage.skyname_pwa_install_hint_v1 &&
      env.notice.queue.some(function (it) { return it.id === 'pwa-install-hint'; });
    env.state.hasTutVisible = false;
    env.pumpQueue();
    env.closeNotice();
    ok('hint: не перекрывает туториал — ждёт его закрытия в очереди',
      blocked && env.calls.modal.length === 1);
  }
  {
    const env = makeEnv({ profileOpen: true });
    const queued = env.PWA.maybeShowInstallHint();
    const blocked = queued === true && env.calls.modal.length === 0;
    env.state.profileOpen = false;
    env.pumpQueue();
    env.closeNotice();
    ok('hint: не показывается при открытом профиле — ждёт закрытия',
      blocked && env.calls.modal.length === 1);
  }
  {
    const env = makeEnv({ sceneName: 'battle' });
    ok('hint: не показывается вне деревни',
      env.PWA.maybeShowInstallHint() === false && env.calls.modal.length === 0);
  }
  {
    const env = makeEnv({ bodyClasses: ['sky-consent-open'] });
    const queued = env.PWA.maybeShowInstallHint();
    const blocked = queued === true && env.calls.modal.length === 0;
    env.state.bodyClasses.delete('sky-consent-open');
    env.pumpQueue();
    env.closeNotice();
    ok('hint: не перекрывает гейт 12+ — ждёт закрытия',
      blocked && env.calls.modal.length === 1);
  }
  {
    const env = makeEnv({ modalReturnsNull: true });
    const queued = env.PWA.maybeShowInstallHint();
    ok('hint: если модалка не создалась, флаг не ставится',
      queued === true && env.calls.modal.length === 1 &&
      !env.storage.skyname_pwa_install_hint_v1);
  }
  {
    const pwaSrc = read('js/core/pwa.js');
    ok('pwa: iOS-подсказка переведена на UI.enqueueNotice(id=pwa-install-hint), без своего setInterval',
      /UI\.enqueueNotice\s*\(/.test(pwaSrc) && /id:\s*'pwa-install-hint'/.test(pwaSrc) &&
      !/setInterval\s*\(/.test(pwaSrc));
  }
}

(async function main() {
  try {
    await runPwaTests();
  } catch (e) {
    fail++;
    console.log('  FAIL: исключение в PWA-тестах: ' + (e && e.stack ? e.stack : e));
  }
  if (fail) {
    console.log('\ntest_pwa: ' + pass + ' passed, ' + fail + ' failed');
    process.exit(1);
  }
  console.log('test_pwa: ' + pass + ' passed, 0 failed');
})();
