/* SkyNew — версионированная офлайн-оболочка PWA.
 *
 * Что кэшируется:
 *   - shell-кэш skyname-shell-<version>: index.html, manifest.webmanifest,
 *     PWA-иконки/сплэши и CSS/JS из index.html (со списком из самого index —
 *     поэтому работает одинаково в dev и после build_release);
 *   - runtime-кэш skyname-runtime-v1: только небольшие картинки assets3d/
 *     по требованию, с жёстким лимитом записей/размера (LRU). Тысячи WebP
 *     целиком НЕ precache'ятся.
 *
 * Что НИКОГДА не кэшируется и всегда идёт только в сеть:
 *   /version.json, /sw.js, /save/*, /economy/*, /pvp/*, /time, /pay/*,
 *   /vk/*, /metrics*, /health, /leaderboard, /e, /payments/*, /static/*,
 *   любые не-GET и любые cross-origin запросы.
 *
 * Обновление SW: install НЕ вызывает skipWaiting сам. Новый SW ждёт
 * сообщения {type:'SKIP_WAITING'} от страницы (Sky.PWA отправляет его
 * только в безопасный момент — не в бою), после чего activate удаляет
 * старые shell-кэши и делает clients.claim(). Так обновление не подменяет
 * страницу посреди боя и не вызывает бесконечных перезагрузок.
 */
'use strict';

const SHELL_VERSION = '20261218-40';
const SHELL_CACHE = 'skyname-shell-' + SHELL_VERSION;
const RUNTIME_CACHE = 'skyname-runtime-v1';

const RUNTIME_MAX_ENTRIES = 128;
const RUNTIME_MAX_ENTRY_BYTES = 96 * 1024; // ~96 КБ на файл
// Суммарный лимит runtime-кэша (реальный LRU по Content-Length).
const RUNTIME_MAX_TOTAL_BYTES = 3 * 1024 * 1024;

const NETWORK_ONLY_PREFIXES = [
  '/save/', '/economy/', '/pvp/', '/clan/', '/pay/', '/vk/', '/static/',
  '/payments/', '/metrics'
];
const NETWORK_ONLY_EXACT = {
  '/version.json': true,
  '/sw.js': true,
  '/time': true,
  '/health': true,
  '/e': true,
  '/leaderboard': true
};

const FALLBACK_PWA_ASSETS = [
  'assets/pwa/icon-192.png',
  'assets/pwa/icon-512.png',
  'assets/pwa/icon-maskable-512.png',
  'assets/pwa/apple-touch-icon-180.png'
];

function swBaseUrl() {
  try {
    if (self.registration && self.registration.scope) return new URL(self.registration.scope).href;
    return new URL('./', self.location.href).href;
  } catch (e) {
    return '/';
  }
}

function absUrl(rel, base) {
  try {
    return new URL(rel, base || swBaseUrl()).href;
  } catch (e) {
    return '';
  }
}

function isSameOrigin(url) {
  try {
    return url.origin === new URL(self.location.href).origin;
  } catch (e) {
    return false;
  }
}

function isNetworkOnly(pathname) {
  if (NETWORK_ONLY_EXACT[pathname]) return true;
  for (const prefix of NETWORK_ONLY_PREFIXES) {
    if (pathname === prefix.slice(0, -1) || pathname.indexOf(prefix) === 0) return true;
  }
  return false;
}

function isNavigationRequest(request, url) {
  const path = url.pathname;
  if (request && request.mode === 'navigate') return true;
  if (path === '/' || path === '/index.html') return true;
  return false;
}

function isVersionedAsset(url) {
  const path = url.pathname;
  if (!/\.(?:css|js)$/i.test(path)) return false;
  return url.searchParams.has('v');
}

function isPwaStatic(pathname) {
  if (pathname === '/manifest.webmanifest') return true;
  if (pathname.indexOf('/assets/pwa/') === 0) return true;
  return false;
}

function isRuntimeImage(pathname) {
  if (pathname.indexOf('/assets3d/') !== 0) return false;
  return /\.(?:webp|png|jpe?g|gif|svg)$/i.test(pathname);
}

function offlineResponse() {
  try {
    return new Response('', { status: 504, statusText: 'Offline' });
  } catch (e) {
    return null;
  }
}

function fetchOk(url) {
  return fetch(url, { cache: 'reload', credentials: 'same-origin' }).then(function (res) {
    return res && res.ok && res.status === 200 ? res : null;
  }).catch(function () { return null; });
}

function extractIndexAssetUrls(html, base) {
  const out = new Set();
  const tags = String(html || '').match(/<(?:script|link)\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const re = /\b(?:src|href)\s*=\s*["']([^"']+)["']/i;
    const m = re.exec(tag);
    if (!m) continue;
    const raw = m[1].trim();
    if (!raw || /^(?:https?:|data:|blob:|\/\/|#)/i.test(raw)) continue;
    const abs = absUrl(raw, base);
    if (!abs) continue;
    try {
      const u = new URL(abs);
      if (!isSameOrigin(u)) continue;
      if (isNetworkOnly(u.pathname)) continue;
      out.add(u.href);
    } catch (e) { /* ignore */ }
  }
  return out;
}

function extractManifestIconUrls(text, manifestUrl) {
  const out = new Set();
  let data = null;
  try { data = JSON.parse(text); } catch (e) { data = null; }
  if (!data || !Array.isArray(data.icons)) return out;
  for (const ic of data.icons) {
    if (!ic || typeof ic.src !== 'string') continue;
    const abs = absUrl(ic.src, manifestUrl);
    if (!abs) continue;
    try {
      const u = new URL(abs);
      if (isSameOrigin(u) && !isNetworkOnly(u.pathname)) out.add(u.href);
    } catch (e) { /* ignore */ }
  }
  return out;
}

async function cachePutOk(cache, url, response) {
  if (!cache || !response || !response.ok || response.status !== 200) return false;
  try {
    await cache.put(url, response.clone());
    return true;
  } catch (e) {
    return false;
  }
}

async function precacheShell() {
  const base = swBaseUrl();
  const indexUrl = absUrl('index.html', base);
  const scopeUrl = absUrl('./', base);
  const manifestUrl = absUrl('manifest.webmanifest', base);
  const cache = await caches.open(SHELL_CACHE);

  const indexRes = await fetch(indexUrl, { cache: 'reload', credentials: 'same-origin' });
  if (!indexRes || !indexRes.ok || indexRes.status !== 200) {
    throw new Error('shell_index_unavailable');
  }
  let html = '';
  try { html = await indexRes.clone().text(); } catch (e) { html = ''; }
  await cachePutOk(cache, indexUrl, indexRes);
  await cachePutOk(cache, scopeUrl, indexRes);

  const urls = extractIndexAssetUrls(html, base);
  urls.add(manifestUrl);
  for (const rel of FALLBACK_PWA_ASSETS) urls.add(absUrl(rel, base));
  urls.delete(indexUrl);
  urls.delete(scopeUrl);

  const results = await Promise.all(Array.from(urls).map(async function (url) {
    const res = await fetchOk(url);
    if (!res) return;
    await cachePutOk(cache, url, res);
  }));
  void results;

  // Иконки из манифеста (их может не быть в index.html).
  try {
    const manRes = await cache.match(manifestUrl);
    if (manRes) {
      const text = await manRes.clone().text();
      const iconUrls = extractManifestIconUrls(text, manifestUrl);
      await Promise.all(Array.from(iconUrls).map(async function (url) {
        if (await cache.match(url)) return;
        const res = await fetchOk(url);
        if (res) await cachePutOk(cache, url, res);
      }));
    }
  } catch (e) { /* манифест не критичен для install */ }
}

async function matchCachedIndex() {
  const cache = await caches.open(SHELL_CACHE);
  const indexUrl = absUrl('index.html', swBaseUrl());
  const scopeUrl = absUrl('./', swBaseUrl());
  return (await cache.match(indexUrl)) || (await cache.match(scopeUrl)) || null;
}

function isIndexNavigationPath(pathname) {
  return pathname === '/' || pathname === '/index.html';
}

/* В shell-кэш index.html/«/» кладём только ответ для / или /index.html
   и только если это действительно HTML игры (а не legal.html/заглушка). */
async function isGameIndexResponse(res) {
  try {
    const type = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
    if (type && !/text\/html/i.test(type)) return false;
    const text = await res.clone().text();
    return /id\s*=\s*["']app["']/i.test(text) && /js\/main\.js/i.test(text);
  } catch (e) { return false; }
}

async function handleNavigate(request) {
  try {
    const res = await fetch(request);
    if (res && res.ok && res.status === 200) {
      try {
        let navPath = '';
        try { navPath = new URL(request.url).pathname; } catch (e) { navPath = ''; }
        if (isIndexNavigationPath(navPath) && await isGameIndexResponse(res)) {
          const cache = await caches.open(SHELL_CACHE);
          await cachePutOk(cache, absUrl('index.html', swBaseUrl()), res);
          await cachePutOk(cache, absUrl('./', swBaseUrl()), res);
        }
      } catch (e) { /* ignore */ }
      return res;
    }
    const cached = await matchCachedIndex();
    if (cached) return cached;
    return res;
  } catch (e) {
    const cached = await matchCachedIndex();
    if (cached) return cached;
    return offlineResponse() || Response.error();
  }
}

/* Если страница/HTML осталась от прошлой версии и просит скрипт со старым
   ?v=, которого уже нет в текущем shell-кэше, а сети нет — отдаём тот же файл
   из текущего кэша без учёта query. Иначе игра могла не запуститься из-за
   504 на список скриптов при рассинхроне версий HTML и SW. */
async function matchCachedByPathname(url) {
  try {
    const cache = await caches.open(SHELL_CACHE);
    const keys = await cache.keys();
    const targetPath = url.pathname;
    for (const req of keys) {
      try {
        const u = new URL(req.url, self.location.href);
        if (u.pathname !== targetPath) continue;
        const hit = await cache.match(req);
        if (hit) return hit;
      } catch (e) { /* ignore */ }
    }
  } catch (e) { /* ignore */ }
  return null;
}

async function cacheFirstShell(request, url) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const res = await fetch(request);
    if (res && res.ok && res.status === 200) await cachePutOk(cache, url.href, res);
    return res;
  } catch (e) {
    const alt = await matchCachedByPathname(url);
    if (alt) return alt;
    return offlineResponse() || Response.error();
  }
}

async function trimRuntimeCache(cache) {
  try {
    const keys = await cache.keys();
    if (!keys.length) return;
    const sizes = [];
    let total = 0;
    for (let i = 0; i < keys.length; i++) {
      let len = 0;
      try {
        const res = await cache.match(keys[i]);
        if (res && res.headers && res.headers.get) {
          const n = Number(res.headers.get('content-length'));
          if (Number.isFinite(n) && n > 0) len = n;
        }
      } catch (e) { /* ignore */ }
      sizes.push(len);
      total += len;
    }
    let drop = 0;
    while (keys.length - drop > RUNTIME_MAX_ENTRIES ||
           (total > RUNTIME_MAX_TOTAL_BYTES && keys.length - drop > 1)) {
      const old = keys[drop];
      total -= sizes[drop] || 0;
      drop++;
      if (old) await cache.delete(old);
    }
  } catch (e) { /* ignore */ }
}

async function runtimeCacheStore(request, url, response) {
  try {
    const lenHeader = response.headers && response.headers.get && response.headers.get('content-length');
    if (lenHeader != null) {
      const len = Number(lenHeader);
      if (!Number.isFinite(len) || len <= 0 || len > RUNTIME_MAX_ENTRY_BYTES) return;
    } else {
      // Без Content-Length не рискуем тянуть тяжёлый файл в runtime-кэш.
      return;
    }
    if (RUNTIME_MAX_TOTAL_BYTES <= 0) return;
    const cache = await caches.open(RUNTIME_CACHE);
    await cache.put(url.href, response.clone());
    await trimRuntimeCache(cache);
  } catch (e) { /* ignore */ }
}

async function handleRuntimeImage(request, url) {
  const cache = await caches.open(RUNTIME_CACHE);
  let cached = null;
  try { cached = await cache.match(request); } catch (e) { cached = null; }
  try {
    const res = await fetch(request);
    if (res && res.ok && res.status === 200) {
      await runtimeCacheStore(request, url, res);
      return res;
    }
    if (cached) return cached;
    return res;
  } catch (e) {
    if (cached) return cached;
    return offlineResponse() || Response.error();
  }
}

self.addEventListener('install', function (event) {
  const task = precacheShell();
  if (event && typeof event.waitUntil === 'function') event.waitUntil(task);
});

self.addEventListener('message', function (event) {
  const data = event && event.data;
  if (data === 'SKIP_WAITING' || (data && typeof data === 'object' && data.type === 'SKIP_WAITING')) {
    try { self.skipWaiting(); } catch (e) { /* ignore */ }
  }
});

self.addEventListener('activate', function (event) {
  const task = (async function () {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map(function (key) {
        if (key === SHELL_CACHE || key === RUNTIME_CACHE) return null;
        return caches.delete(key);
      }));
    } catch (e) { /* ignore */ }
    try {
      if (self.clients && typeof self.clients.claim === 'function') await self.clients.claim();
    } catch (e) { /* ignore */ }
  })();
  if (event && typeof event.waitUntil === 'function') event.waitUntil(task);
});

self.addEventListener('fetch', function (event) {
  const request = event && event.request;
  if (!request || request.method !== 'GET') return;
  let url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (!isSameOrigin(url)) return;

  const pathname = url.pathname;
  if (isNetworkOnly(pathname)) return;

  if (isNavigationRequest(request, url)) {
    if (typeof event.respondWith === 'function') event.respondWith(handleNavigate(request));
    return;
  }

  if (isVersionedAsset(url) || isPwaStatic(pathname)) {
    if (typeof event.respondWith === 'function') event.respondWith(cacheFirstShell(request, url));
    return;
  }

  if (isRuntimeImage(pathname)) {
    if (typeof event.respondWith === 'function') event.respondWith(handleRuntimeImage(request, url));
    return;
  }

  // Остальная статика (аудио, неверсионированные файлы) — только сеть,
  // без кэширования, чтобы не раздувать хранилище.
});

self.SKYNEW_SW = {
  SHELL_VERSION: SHELL_VERSION,
  SHELL_CACHE: SHELL_CACHE,
  RUNTIME_CACHE: RUNTIME_CACHE,
  RUNTIME_MAX_ENTRIES: RUNTIME_MAX_ENTRIES,
  RUNTIME_MAX_ENTRY_BYTES: RUNTIME_MAX_ENTRY_BYTES,
  RUNTIME_MAX_TOTAL_BYTES: RUNTIME_MAX_TOTAL_BYTES,
  isNetworkOnly: isNetworkOnly,
  extractIndexAssetUrls: extractIndexAssetUrls
};
