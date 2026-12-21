/* SkyNew — собственная аналитика: батчи, без PII и внешних SDK.
 *
 * API:
 *   Sky.Track.event(name, props)  — записать событие (имя из словаря ниже);
 *   Sky.Track.flush({beacon})     — отправить очередь сейчас;
 *   Sky.Track.pending()           — сколько событий в очереди (отладка);
 *   Sky.Track.clientId()          — анонимный 32-hex id из localStorage;
 *   Sky.Track.setEnabled(false)   — выключить сбор (например, по выбору игрока).
 *
 * Отправка: POST /e (или <PAYMENTS.url>/e) с телом
 *   { cid, sid, events: [{ name, ts, props }] }.
 * Батч — 10 событий, таймер 10 с, на pagehide — sendBeacon. При ошибке сети
 * батч отбрасывается, очередь ограничена 40 событиями: бесконечного роста нет.
 *
 * Приватность: имя, аватар, vk_user_id, playerId, email, IP и токены не
 * уходят. В props попадают только плоские примитивы (до 20 ключей, строки
 * до 120 символов); строки дополнительно вычищаются. id клиента случайный.
 *
 * Автособытия: Sky.Bus (см. BUS_MAP) плюс безопасные «мосты» к уже
 * существующим точкам входа (Sky.Battle.start, Sky.State.applyBattleResult,
 * Sky.UI.openGems, Sky.Platform.buyItem/createWebPayment, Sky.Cloud.flush),
 * чтобы модуль работал самостоятельно, без правок UI и боя.
 */
(function () {
  window.Sky = window.Sky || {};
  const Sky = window.Sky;
  if (Sky.Track) return; // повторное подключение скрипта ничего не ломает

  const CLIENT_KEY = 'skyname_analytics_id_v1';
  const SESSION_KEY = 'skyname_analytics_session_v1';
  const FIRST_KEY = 'skyname_first_open_v1';
  const PATH = '/e';

  const BATCH_MAX = 10;
  const FLUSH_MS = 10000;
  const QUEUE_MAX = 40;
  const SENDS_PER_FLUSH = 4;
  const DEDUPE_MS = 1000;
  const PLATFORM_WAIT_MS = 4000;
  const MAX_PROPS = 20;
  const MAX_STR = 120;
  const NAME_RE = /^[a-z][a-z0-9_]{1,47}$/;

  /* Канонический словарь: ровно те имена, которые принимает server/analytics.js. */
  const EVENTS = {
    session_start: 1,
    session_end: 1,
    tutorial_step: 1,
    tutorial_skip: 1,
    battle_start: 1,
    battle_end: 1,
    store_open: 1,
    buy_click: 1,
    payment_start: 1,
    payment_success: 1,
    payment_fail: 1,
    raid_received: 1,
    cloud_sync_ok: 1,
    cloud_sync_fail: 1,
    daily_order: 1,
    js_error: 1,
    asset_error: 1,
    offline_return: 1,
    consent_accept: 1,
    play_click: 1,
    hub_open: 1,
    hub_tab: 1,
    reward_claim: 1,
    reward_grant: 1,
    daily_claim: 1,
    order_claim: 1,
    leaderboard_open: 1,
    leaderboard_filter: 1,
    leaderboard_my_rank: 1,
    snowball_sent: 1,
    snowball_opened: 1,
    snowball_blocked: 1,
    event_open: 1,
    advent_open: 1,
    event_track_view: 1,
    event_track_claim: 1,
    event_yearbook_open: 1,
    event_yearbook_share: 1,
    event_collection_unlock: 1,
    drift_clear: 1,
    drift_claim: 1,
    event_boss_start: 1,
    event_boss_end: 1,
    cosmetic_select: 1,
    return_visit: 1,
    welcome_back_open: 1,
    return_gift_claim: 1,
    return_quest_complete: 1,
    daily_prize_claim: 1,
    login_streak_claim: 1,
    onboard_step: 1,
    onboard_complete: 1
  };

  /* Имена шины, которые другие модули уже шлют или могут начать слать. */
  const BUS_MAP = {
    'tutorial:step': 'tutorial_step',
    'tutorial:skip': 'tutorial_skip',
    'battle:start': 'battle_start',
    'battle:begin': 'battle_start',
    'battle:end': 'battle_end',
    'battle:finish': 'battle_end',
    'battle:result': 'battle_end',
    'store:open': 'store_open',
    'shop:open': 'store_open',
    'gems:open': 'store_open',
    'buy:click': 'buy_click',
    'store:buy': 'buy_click',
    'payment:start': 'payment_start',
    'payment:success': 'payment_success',
    'payment:fail': 'payment_fail',
    'payment:error': 'payment_fail',
    'raid:received': 'raid_received',
    'defense:raid': 'raid_received',
    'cloud:synced': 'cloud_sync_ok',
    'cloud:conflict': 'cloud_sync_fail',
    'cloud:error': 'cloud_sync_fail',
    'daily:order': 'daily_order',
    'offline:return': 'offline_return',
    'asset:error': 'asset_error',
    'assets:error': 'asset_error',
    'js:error': 'js_error',
    'hub:open': 'hub_open',
    'hub:tab': 'hub_tab',
    'reward:claim': 'reward_claim',
    'reward:grant': 'reward_grant',
    'daily:claim': 'daily_claim',
    'order:claim': 'order_claim',
    'leaderboard:open': 'leaderboard_open'
  };

  /* Ключи props, которые не пишем никогда (сравнение без подчёркиваний). */
  const BANNED_FLAT = {
    name: 1, nickname: 1, username: 1, avatar: 1, avatars: 1, photo: 1,
    email: 1, mail: 1, phone: 1, tel: 1, ip: 1, ipaddress: 1, remoteaddr: 1,
    vkuserid: 1, userid: 1, playerid: 1, player: 1, playerkey: 1,
    token: 1, authtoken: 1, sign: 1, signature: 1, secret: 1,
    password: 1, pass: 1, cookie: 1, authorization: 1, sessionid: 1,
    sid: 1, cid: 1, proto: 1, constructor: 1, prototype: 1
  };

  const URL_RE = /\bhttps?:\/\/[^\s"'<>]+/gi;
  const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
  const HEX32_RE = /\b[0-9a-f]{32}\b/gi;
  const IPV4_RE = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;
  const IPV6_RE = /\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{0,4}\b/gi;
  const IDNUM_RE = /\b\d{7,}\b/g;
  const CTRL_RE = /[\u0000-\u001f\u007f]+/g;

  let enabled = true;
  let queue = [];
  let timer = 0;
  let dropped = 0;
  let lastKey = '';
  let lastAt = 0;
  let cachedId = '';
  let bridgeTries = 0;
  let offlineAt = 0;
  let lastCloudOk = 0;
  let lastBattle = null;
  let sessionActive = false;
  let sessionStartAt = 0;
  let domReady = false;
  let platformSettled = false;
  let platformTimer = 0;
  let knownPlatform = '';
  let cachedVersion = '';
  const sessionId = randomHex(8);

  /* ---------------- случайные id ---------------- */

  function randomHex(bytes) {
    const n = Math.max(1, Math.floor(bytes));
    const c = window.crypto || window.msCrypto;
    try {
      if (c && typeof c.getRandomValues === 'function') {
        const buf = new Uint8Array(n);
        c.getRandomValues(buf);
        let out = '';
        for (let i = 0; i < buf.length; i++) {
          out += (buf[i] < 16 ? '0' : '') + buf[i].toString(16);
        }
        return out;
      }
    } catch (e) { /* fallback ниже */ }
    let out = '';
    for (let i = 0; i < n * 2; i++) out += '0123456789abcdef'[Math.floor(Math.random() * 16)];
    return out;
  }

  function isHex(value, len) {
    return typeof value === 'string' && value.length === len && /^[a-f0-9]+$/.test(value);
  }

  function clientId() {
    if (cachedId) return cachedId;
    let id = '';
    try { id = window.localStorage.getItem(CLIENT_KEY) || ''; } catch (e) { /* приватный режим */ }
    if (!isHex(id, 32)) {
      id = randomHex(16);
      try { window.localStorage.setItem(CLIENT_KEY, id); } catch (e) { /* ignore */ }
    }
    cachedId = id;
    return id;
  }

  /* ---------------- очистка значений ---------------- */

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

  function cleanKey(key) {
    const raw = String(key == null ? '' : key).toLowerCase();
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(raw)) return '';
    if (BANNED_FLAT[raw.replace(/_/g, '')]) return '';
    return raw;
  }

  function cleanValue(value) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') {
      if (!isFinite(value)) return null;
      return Math.max(-1e12, Math.min(1e12, Math.round(value * 1000) / 1000));
    }
    if (typeof value === 'string') {
      const text = scrub(value);
      return text ? text : null;
    }
    return null; // вложенные объекты/массивы не отправляем
  }

  function cleanProps(props) {
    const out = {};
    if (!props || typeof props !== 'object' || Array.isArray(props)) return out;
    const keys = Object.keys(props);
    let n = 0;
    for (let i = 0; i < keys.length && n < MAX_PROPS; i++) {
      const key = cleanKey(keys[i]);
      if (!key || Object.prototype.hasOwnProperty.call(out, key)) continue;
      const value = cleanValue(props[keys[i]]);
      if (value === null) continue;
      out[key] = value;
      n += 1;
    }
    return out;
  }

  /* ---------------- контекст события (без PII) ---------------- */

  function platformId() {
    const P = Sky.Platform;
    const id = P && P.id ? String(P.id) : (knownPlatform || 'web');
    return scrub(id).slice(0, 12) || 'web';
  }

  /* Версия релиза: Update.version() → ?v= в адресе/скриптах → Config.RELEASE
     → Config.VERSION → 'unknown'. Считается один раз и кэшируется, сетевых
     запросов не делает. */
  function queryVersion() {
    const loc = window.location;
    if (!loc) return '';
    const search = loc.search || '';
    const m = /[?&]v=([^&#]*)/.exec(search);
    if (!m) return '';
    try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
  }

  function scriptVersion() {
    const doc = window.document;
    if (!doc || typeof doc.querySelector !== 'function') return '';
    const srcs = ['script[src*="js/core/update.js"]', 'script[src*="?v="]'];
    for (let i = 0; i < srcs.length; i++) {
      let el = null;
      try { el = doc.querySelector(srcs[i]); } catch (e) { el = null; }
      if (!el || typeof el.getAttribute !== 'function') continue;
      const src = el.getAttribute('src') || '';
      const q = src.indexOf('?');
      if (q < 0) continue;
      const m = /(?:^|&)v=([^&#]*)/.exec(src.slice(q + 1));
      if (!m) continue;
      let val = m[1];
      try { val = decodeURIComponent(val); } catch (e) { /* как есть */ }
      if (val) return val;
    }
    return '';
  }

  function releaseVersion() {
    if (cachedVersion) return cachedVersion;
    let v = '';
    try {
      if (Sky.Update && typeof Sky.Update.version === 'function') {
        v = String(Sky.Update.version() || '');
      }
    } catch (e) { v = ''; }
    if (!v) v = queryVersion();
    if (!v) v = scriptVersion();
    const cfg = Sky.Config || {};
    if (!v && cfg.RELEASE) v = String(cfg.RELEASE);
    if (!v && cfg.VERSION) v = String(cfg.VERSION);
    /* Не пропускаем через scrub(): он маскирует длинные числа как [num],
       а версия релиза — это как раз дата/номер сборки (20261216-6). */
    v = String(v).trim().replace(/[^A-Za-z0-9._-]/g, '').slice(0, 16);
    if (!v) v = 'unknown';
    cachedVersion = v;
    return v;
  }

  function language() {
    const doc = window.document;
    let lang = '';
    try { lang = (doc && doc.documentElement && doc.documentElement.lang) || ''; } catch (e) { lang = ''; }
    if (!lang) {
      const nav = window.navigator;
      lang = (nav && nav.language) || '';
    }
    return scrub(String(lang || 'ru').split(/[-_]/)[0]).slice(0, 5) || 'ru';
  }

  function screenSize() {
    const screen = window.screen;
    let w = 0, h = 0;
    try {
      w = Math.floor((screen && screen.width) || window.innerWidth || 0);
      h = Math.floor((screen && screen.height) || window.innerHeight || 0);
    } catch (e) { w = 0; h = 0; }
    if (!(w > 0) || !(h > 0) || w > 20000 || h > 20000) return '';
    return w + 'x' + h;
  }

  function tutorialStep() {
    const S = Sky.State;
    const g = S && S.game;
    const step = g && typeof g.tutorial === 'number' ? Math.floor(g.tutorial) : 0;
    return Math.max(0, Math.min(99, step));
  }

  function townHallLevel() {
    const S = Sky.State;
    try {
      if (S && typeof S.thLevel === 'function') return Math.max(0, Math.min(99, S.thLevel() | 0));
    } catch (e) { /* ignore */ }
    return 0;
  }

  function context() {
    const ctx = {
      platform: platformId(),
      version: releaseVersion(),
      lang: language()
    };
    const size = screenSize();
    if (size) ctx.screen = size;
    const dpr = Number(window.devicePixelRatio);
    if (isFinite(dpr) && dpr > 0 && dpr <= 10) ctx.dpr = Math.round(dpr * 100) / 100;
    return ctx;
  }

  /* ---------------- очередь и отправка ---------------- */

  function endpoint() {
    const cfg = Sky.Config || {};
    if (cfg.ANALYTICS_URL) return String(cfg.ANALYTICS_URL);
    const pay = cfg.PAYMENTS && cfg.PAYMENTS.url;
    if (pay) return String(pay).replace(/\/+$/, '') + PATH;
    return PATH;
  }

  function isOffline() {
    const nav = window.navigator;
    return !!(nav && nav.onLine === false);
  }

  function sessionMarker() {
    try { return window.sessionStorage.getItem(SESSION_KEY) || ''; } catch (e) { return ''; }
  }

  function markSession() {
    try { window.sessionStorage.setItem(SESSION_KEY, '1'); } catch (e) { /* ignore */ }
  }

  function send(batch, beacon) {
    if (!batch || !batch.length) return false;
    let body;
    try {
      body = JSON.stringify({ cid: clientId(), sid: sessionId, events: batch });
    } catch (e) {
      return false;
    }
    const url = endpoint();

    if (beacon) {
      const nav = window.navigator;
      try {
        if (nav && typeof nav.sendBeacon === 'function') {
          let payload = body;
          if (typeof Blob === 'function') {
            payload = new Blob([body], { type: 'text/plain;charset=UTF-8' });
          }
          if (nav.sendBeacon(url, payload)) return true;
        }
      } catch (e) { /* ниже обычный fetch с keepalive */ }
    }

    try {
      const f = window.fetch;
      if (typeof f !== 'function') return false;
      const res = f(url, {
        method: 'POST',
        credentials: 'omit',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: body
      });
      if (res && typeof res.catch === 'function') {
        res.catch(function () { /* сеть недоступна: батч уже снят с очереди */ });
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function flush(opts) {
    const beacon = !!(opts && opts.beacon);
    if (!queue.length) return;
    if (!beacon && isOffline()) return; // копим в ограниченной очереди до online

    if (beacon) {
      const batch = queue.splice(0, queue.length);
      send(batch, true);
      return;
    }

    let sends = 0;
    while (queue.length && sends < SENDS_PER_FLUSH) {
      send(queue.splice(0, BATCH_MAX), false);
      sends += 1;
    }
  }

  function event(name, props, opts) {
    if (!enabled) return false;
    try {
      const key = String(name == null ? '' : name).toLowerCase();
      if (!NAME_RE.test(key) || !EVENTS[key]) return false;

      const merged = Object.assign(context(), cleanProps(props));
      const time = Date.now();
      const fingerprint = key + '|' + JSON.stringify(merged);
      if (!(opts && opts.force)) {
        if (fingerprint === lastKey && time - lastAt < DEDUPE_MS) return false;
        lastKey = fingerprint;
        lastAt = time;
      }

      if (queue.length >= QUEUE_MAX) {
        queue.shift();
        dropped += 1;
      }
      queue.push({ name: key, ts: time, props: merged });
      if (queue.length >= BATCH_MAX) flush();
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ---------------- сессия ---------------- */

  /* Первое открытие на устройстве/в браузере — персистентный флаг в
     localStorage. Очистка localStorage сбрасывает. Если localStorage
     недоступен, откатываемся на sessionStorage. */
  function isFirstOpen() {
    try {
      const ls = window.localStorage;
      if (ls) {
        let seen = null;
        try { seen = ls.getItem(FIRST_KEY); } catch (e) { seen = null; }
        if (seen) return false;
        try { ls.setItem(FIRST_KEY, '1'); } catch (e) { /* ignore */ }
        return true;
      }
    } catch (e) { /* fallback ниже */ }
    const fresh = !sessionMarker();
    markSession();
    return fresh;
  }

  function settlePlatform(id) {
    if (id) knownPlatform = scrub(String(id)).slice(0, 12);
    platformSettled = true;
    if (platformTimer) {
      try { clearTimeout(platformTimer); } catch (e) { /* ignore */ }
      platformTimer = 0;
    }
    maybeStartSession();
  }

  function maybeStartSession() {
    if (!domReady || !platformSettled) return;
    startSession();
  }

  function onDomReady() {
    domReady = true;
    if (!platformSettled) {
      if (!platformTimer) {
        try {
          platformTimer = setTimeout(function () {
            platformTimer = 0;
            settlePlatform('');
          }, PLATFORM_WAIT_MS);
        } catch (e) {
          platformTimer = 0;
          platformSettled = true;
        }
      }
    }
    maybeStartSession();
    installBridges();
  }

  function startSession() {
    if (sessionActive) return;
    sessionActive = true;
    sessionStartAt = Date.now();
    const isNew = isFirstOpen();
    markSession();
    event('session_start', {
      new: isNew,
      first_open: isNew,
      tut: tutorialStep(),
      th: townHallLevel()
    }, { force: true });
  }

  function endSession(reason) {
    if (!sessionActive) return;
    sessionActive = false;
    event('session_end', {
      dur: Math.max(0, Math.round((Date.now() - sessionStartAt) / 1000)),
      reason: scrub(reason || 'pagehide').slice(0, 16)
    }, { force: true });
  }

  /* ---------------- автособытия шины ---------------- */

  function payloadProps(payload, name) {
    if (!payload || typeof payload !== 'object') {
      return typeof payload === 'number' ? { step: payload } : {};
    }
    switch (name) {
      case 'tutorial_step':
        return { step: Number(payload) || payload.step || 0 };
      case 'raid_received':
        return {
          stars: Math.max(0, Math.min(3, Number(payload.stars) || 0)),
          repelled: payload.repelled === true,
          th: townHallLevel()
        };
      case 'battle_end':
        return {
          stars: Math.max(0, Math.min(3, Number(payload.stars) || 0)),
          pct: Math.max(0, Math.min(100, Number(payload.percent) || 0))
        };
      case 'buy_click':
        return { sku: payload.sku || payload.item || '', method: payload.method || '' };
      default:
        return cleanProps(payload);
    }
  }

  function bindBus() {
    const Bus = Sky.Bus;
    if (!Bus || typeof Bus.on !== 'function') return 1;
    if (Sky.Track.__busBound) return 0;
    Sky.Track.__busBound = true;
    for (const busName in BUS_MAP) {
      const canonical = BUS_MAP[busName];
      Bus.on(busName, function (payload) {
        event(canonical, payloadProps(payload, canonical));
      });
    }
    Bus.on('platform:ready', function (payload) {
      const id = payload && payload.id ? payload.id : '';
      settlePlatform(id);
    });
    return 0;
  }

  /* ---------------- системные события ---------------- */

  function fileName(value) {
    const text = String(value || '');
    if (!text) return '';
    const clean = text.split('#')[0].split('?')[0];
    const parts = clean.split('/');
    return scrub(parts[parts.length - 1] || '').slice(0, 64);
  }

  function bindErrors() {
    const win = window;
    if (!win || typeof win.addEventListener !== 'function') return;

    win.addEventListener('error', function (ev) {
      try {
        if (!ev) return;
        const target = ev.target;
        if (target && target !== win && (target.tagName || target.nodeName)) {
          const tag = String(target.tagName || target.nodeName || '').toLowerCase().slice(0, 12);
          const src = target.currentSrc || target.src || target.href || '';
          event('asset_error', { tag: tag, file: fileName(src) }, { force: true });
          return;
        }
        event('js_error', {
          kind: 'error',
          msg: scrub(ev.message || ''),
          src: fileName(ev.filename),
          line: Math.max(0, Number(ev.lineno) || 0)
        }, { force: true });
      } catch (e) { /* аналитика не должна влиять на обработку ошибок */ }
    }, true);

    win.addEventListener('unhandledrejection', function (ev) {
      try {
        const reason = ev && ev.reason;
        const msg = reason && reason.message ? reason.message : reason;
        event('js_error', {
          kind: 'promise',
          msg: scrub(msg && msg !== '[object Object]' ? msg : 'rejection')
        }, { force: true });
      } catch (e) { /* ignore */ }
    });
  }

  function bindNetwork() {
    const win = window;
    if (!win || typeof win.addEventListener !== 'function') return;

    if (isOffline()) offlineAt = Date.now();

    win.addEventListener('offline', function () {
      offlineAt = Date.now();
    });

    win.addEventListener('online', function () {
      if (!offlineAt) return;
      const seconds = Math.round((Date.now() - offlineAt) / 1000);
      offlineAt = 0;
      event('offline_return', { offline: Math.max(0, seconds) }, { force: true });
      flush();
    });
  }

  function bindLifecycle() {
    const doc = window.document;
    const win = window;
    if (!doc || typeof doc.addEventListener !== 'function') return;

    doc.addEventListener('visibilitychange', function () {
      if (doc.hidden) flush();
    });

    win.addEventListener('pagehide', function () {
      endSession('pagehide');
      flush({ beacon: true });
    });

    /* Возврат из bfcache: страница «ожила», начинаем новую сессию. */
    win.addEventListener('pageshow', function (ev) {
      if (ev && ev.persisted) maybeStartSession();
    });
  }

  /* ---------------- мосты к существующим точкам входа ---------------- */
  /* Каждый мост идемпотентен и помечает цель невидимым свойством. Если
     модуль подключён раньше UI, установка повторяется несколько раз. */

  function mark(target, key) {
    try {
      Object.defineProperty(target, key, { value: true, configurable: true, enumerable: false });
      return true;
    } catch (e) {
      return false;
    }
  }

  function battleMode(p) {
    if (!p || typeof p !== 'object') return 'ai';
    if (p.pve) return 'pve';
    /* Клановая война: отдельный режим, не AI и не PvP. */
    if (p.war || p.clanWar || (p.match && p.match.clanWar)) return 'clanwar';
    if (p.pvp) return 'pvp';
    return 'ai';
  }

  /* Явное завершение боя для режимов, которые не проходят через
     State.applyBattleResult (клановая война). Сбрасывает lastBattle. */
  function battleEnd(props, opts) {
    try {
      const p = props && typeof props === 'object' ? props : {};
      const mode = p.mode ? scrub(p.mode).slice(0, 16) : 'clanwar';
      const stars = Math.max(0, Math.min(3, Number(p.stars) || 0));
      const pctRaw = p.pct != null ? p.pct : p.percent;
      const pct = Math.max(0, Math.min(100, Math.round(Number(pctRaw) || 0)));
      const res = event('battle_end', {
        mode: mode,
        stars: stars,
        pct: pct,
        win: p.win != null ? !!p.win : stars > 0,
        th: Math.max(0, Math.min(99, Number(p.th) || 0)),
        loot: Math.max(0, Math.round(Number(p.loot) || 0))
      }, opts);
      lastBattle = null;
      return res;
    } catch (e) {
      lastBattle = null;
      return false;
    }
  }

  function bridgeBattle() {
    /* Единая точка входа в бой — Scenes.go('battle', params): через неё идут
       и Sky.Battle.start, и кампания ПвЕ. */
    const Scenes = Sky.Scenes;
    if (!Scenes || typeof Scenes.go !== 'function') return 1;
    if (Scenes.__analytics_battle) return 0;
    if (!mark(Scenes, '__analytics_battle')) return 1;
    const orig = Scenes.go;
    Scenes.go = function (name, params) {
      try {
        if (name === 'battle') {
          const p = params || {};
          /* Разведка (Арена → просмотр базы) открывает сцену боя с recon:true,
             но боя не запускает: не логируем ни battle_start, ни battle_end. */
          if (p.recon) {
            lastBattle = { mode: 'recon', recon: true, at: Date.now() };
          } else {
            const mode = battleMode(p);
            const th = Math.max(0, Math.min(99, Number(p.th) || 0));
            lastBattle = { mode: mode, at: Date.now() };
            event('battle_start', { mode: mode, th: th });
          }
        }
      } catch (e) { /* ignore */ }
      return orig.apply(this, arguments);
    };
    return 0;
  }

  function bridgeBattleResult() {
    const S = Sky.State;
    if (!S || typeof S.applyBattleResult !== 'function') return 1;
    if (S.__analytics_result) return 0;
    if (!mark(S, '__analytics_result')) return 1;
    const orig = S.applyBattleResult;
    S.applyBattleResult = function (res) {
      const out = orig.apply(this, arguments);
      try {
        const r = res || {};
        const fresh = lastBattle && (Date.now() - lastBattle.at) < 30 * 60 * 1000;
        if (fresh && lastBattle.recon) {
          lastBattle = null;
          return out;
        }
        /* Война кланов логирует battle_end сама (режим clanwar), не как PvP/AI. */
        if ((fresh && lastBattle.mode === 'clanwar') || (r.clanWar && r.pvp === false)) {
          lastBattle = null;
          return out;
        }
        const stars = Math.max(0, Math.min(3, Number(r.stars) || 0));
        const loot = r.loot && typeof r.loot === 'object'
          ? (Number(r.loot.gold) || 0) + (Number(r.loot.elixir) || 0) + (Number(r.loot.dark) || 0)
          : 0;
        event('battle_end', {
          mode: fresh ? lastBattle.mode : 'pvp',
          stars: stars,
          pct: Math.max(0, Math.min(100, Math.round(Number(r.percent) || 0))),
          win: stars > 0,
          th: Math.max(0, Math.min(99, Number(r.th) || 0)),
          loot: Math.max(0, Math.round(loot))
        });
        lastBattle = null;
      } catch (e) { /* ignore */ }
      return out;
    };
    return 0;
  }

  function bridgeStore() {
    const UI = Sky.UI;
    if (!UI || typeof UI.openGems !== 'function') return 1;
    if (UI.__analytics_gems) return 0;
    if (!mark(UI, '__analytics_gems')) return 1;
    const orig = UI.openGems;
    UI.openGems = function () {
      try {
        const scenes = Sky.Scenes;
        let from = 'gems';
        if (scenes && scenes.currentName) from = String(scenes.currentName);
        event('store_open', { from: scrub(from).slice(0, 16) });
      } catch (e) { /* ignore */ }
      return orig.apply(this, arguments);
    };
    return 0;
  }

  function bridgePayments() {
    const P = Sky.Platform;
    if (!P || typeof P.buyItem !== 'function' || typeof P.createWebPayment !== 'function') return 1;
    if (P.__analytics_pay) return 0;
    if (!mark(P, '__analytics_pay')) return 1;

    const buyItem = P.buyItem;
    const createWebPayment = P.createWebPayment;

    function wrap(original, method) {
      return function (sku) {
        try { event('payment_start', { sku: scrub(sku).slice(0, 32), method: method }); } catch (e) { /* ignore */ }
        let result;
        try {
          result = original.apply(this === undefined || this === null ? P : this, arguments);
        } catch (err) {
          try { event('payment_fail', { sku: scrub(sku).slice(0, 32), method: method, reason: 'throw' }); } catch (e) { /* ignore */ }
          throw err;
        }
        if (result && typeof result.then === 'function') {
          return result.then(function (r) {
            try {
              if (r && r.ok) {
                event('payment_success', { sku: scrub(sku).slice(0, 32), method: method });
              } else {
                event('payment_fail', {
                  sku: scrub(sku).slice(0, 32),
                  method: method,
                  reason: scrub((r && r.reason) || 'error').slice(0, 24)
                });
              }
            } catch (e) { /* ignore */ }
            return r;
          }, function (err) {
            try {
              event('payment_fail', { sku: scrub(sku).slice(0, 32), method: method, reason: 'error' });
            } catch (e) { /* ignore */ }
            throw err;
          });
        }
        return result;
      };
    }

    P.buyItem = wrap(buyItem, 'vk');
    P.createWebPayment = wrap(createWebPayment, 'web');
    return 0;
  }

  function bridgeCloud() {
    const Cloud = Sky.Cloud;
    if (!Cloud || typeof Cloud.flush !== 'function') return 1;
    if (Cloud.__analytics_sync) return 0;
    if (!mark(Cloud, '__analytics_sync')) return 1;
    const orig = Cloud.flush;
    Cloud.flush = function () {
      const result = orig.apply(Cloud, arguments);
      if (result && typeof result.then === 'function') {
        result.then(function (r) {
          try {
            if (!r || r.skipped) return;
            if (r.ok) {
              const now = Date.now();
              if (now - lastCloudOk < 60000) return; // не шумим на каждом автосейве
              lastCloudOk = now;
              event('cloud_sync_ok', { rev: Math.max(0, Number(r.rev) || 0) });
            } else {
              event('cloud_sync_fail', { reason: Cloud.offline ? 'offline' : 'error' });
            }
          } catch (e) { /* ignore */ }
        }, function () {
          try { event('cloud_sync_fail', { reason: 'error' }); } catch (e) { /* ignore */ }
        });
      }
      return result;
    };
    return 0;
  }

  /* ---------------- хаб, награды, рейтинг ---------------- */

  const REWARD_KIND_MAP = {
    level: 'level', league: 'league', ach: 'ach', achievement: 'ach',
    daily: 'daily', order: 'order', pve: 'pve', quest: 'other'
  };

  function keyPrefix(key) {
    const s = String(key == null ? '' : key).toLowerCase();
    const i = s.indexOf(':');
    const p = i >= 0 ? s.slice(0, i) : s;
    return /^[a-z][a-z0-9_]{0,15}$/.test(p) ? p : '';
  }

  function rewardProps(key, meta) {
    const prefix = keyPrefix(key);
    const metaKind = meta && typeof meta === 'object' && typeof meta.kind === 'string'
      ? scrub(meta.kind).toLowerCase().slice(0, 16) : '';
    const kind = REWARD_KIND_MAP[prefix] || REWARD_KIND_MAP[metaKind] || 'other';
    const source = prefix || (/^[a-z][a-z0-9_]{0,15}$/.test(metaKind) ? metaKind : kind);
    return {
      kind: kind,
      source: source,
      key: scrub(key).slice(0, 48)
    };
  }

  function sceneName() {
    try {
      const sc = Sky.Scenes && Sky.Scenes.currentName;
      if (sc) return scrub(sc).slice(0, 16);
    } catch (e) { /* ignore */ }
    return '';
  }

  function hubTabName(view) {
    let raw = view;
    const PUI = Sky.ProgressUI;
    if (PUI && typeof PUI.normalizeView === 'function') {
      try { raw = PUI.normalizeView(view); } catch (e) { /* как есть */ }
    }
    raw = String(raw == null || raw === '' ? 'now' : raw).toLowerCase();
    return scrub(raw).slice(0, 24) || 'now';
  }

  function wrapHubOpener(owner, prop, marker) {
    if (!owner || typeof owner[prop] !== 'function') return 1;
    if (owner[marker]) return 0;
    if (!mark(owner, marker)) return 1;
    const orig = owner[prop];
    owner[prop] = function (view) {
      const out = orig.apply(this, arguments);
      try {
        if (out !== false) {
          const props = { tab: hubTabName(view) };
          const from = sceneName();
          if (from) props.from = from;
          event('hub_open', props);
        }
      } catch (e) { /* ignore */ }
      return out;
    };
    return 0;
  }

  function bridgeHub() {
    const UI = Sky.UI;
    if (!UI) return 1;
    let pending = wrapHubOpener(UI, 'openProgress', '__analytics_progress');
    const PUI = Sky.ProgressUI;
    if (PUI && typeof PUI.open === 'function' && PUI.open !== UI.openProgress) {
      pending += wrapHubOpener(PUI, 'open', '__analytics_progress');
    }
    return pending;
  }

  function bridgeRewards() {
    const R = Sky.Rewards;
    if (!R || typeof R.grantOnce !== 'function') return 1;
    if (R.__analytics_grant) return 0;
    if (!mark(R, '__analytics_grant')) return 1;
    const orig = R.grantOnce;
    R.grantOnce = function (key, reward, meta) {
      const res = orig.apply(this, arguments);
      try {
        if (res && res.ok && !res.already) {
          event('reward_claim', rewardProps(key, meta));
        }
      } catch (e) { /* ignore */ }
      return res;
    };
    return 0;
  }

  function bridgeClaims() {
    const S = Sky.State;
    if (!S) return 1;
    let pending = 0;

    function wrap(method, marker, onOk) {
      if (typeof S[method] !== 'function') { pending += 1; return; }
      if (S[marker]) return;
      if (!mark(S, marker)) { pending += 1; return; }
      const orig = S[method];
      S[method] = function () {
        const res = orig.apply(this, arguments);
        try { if (res && res.ok) onOk(res, arguments, this); } catch (e) { /* ignore */ }
        return res;
      };
    }

    wrap('dailyClaim', '__analytics_daily', function (r, args) {
      const props = { kind: args && args[1] ? 'weekly' : 'daily' };
      const id = args && args[0] != null ? scrub(args[0]).slice(0, 16) : '';
      if (id) props.id = id;
      const reward = Number(r.reward);
      if (isFinite(reward) && reward > 0) props.reward = Math.round(reward);
      event('daily_claim', props);
    });

    wrap('claimDaily', '__analytics_daily_gift', function (r) {
      const props = { kind: 'gift' };
      const gems = Number(r.gems);
      if (isFinite(gems) && gems > 0) props.gems = Math.round(gems);
      const gold = Number(r.gold);
      if (isFinite(gold) && gold > 0) props.gold = Math.round(gold);
      const elixir = Number(r.elixir);
      if (isFinite(elixir) && elixir > 0) props.elixir = Math.round(elixir);
      event('daily_claim', props);
    });

    wrap('claimDailyOrder', '__analytics_order', function (r, args, self) {
      const props = {};
      try {
        const o = self && self.game && self.game.dailyOrder;
        const id = o && typeof o.id === 'string' ? scrub(o.id).slice(0, 16) : '';
        if (id) props.id = id;
      } catch (e) { /* ignore */ }
      const reward = Number(r.reward);
      if (isFinite(reward) && reward > 0) props.reward = Math.round(reward);
      const bonus = Number(r.bonus);
      if (isFinite(bonus) && bonus > 0) props.bonus = Math.round(bonus);
      event('order_claim', props);
    });

    return pending;
  }

  function bridgeLeaderboard() {
    const candidates = [
      [Sky.UI, 'openLeaderboard'],
      [Sky.UI, 'openRating'],
      [Sky.Economy, 'openLeaderboard'],
      [Sky.Economy, 'leaderboard'],
      [Sky.Leaderboard, 'open']
    ];
    for (const pair of candidates) {
      const owner = pair[0];
      const prop = pair[1];
      if (!owner || typeof owner[prop] !== 'function') continue;
      const marker = '__analytics_lb_' + prop;
      if (owner[marker]) continue;
      if (!mark(owner, marker)) continue;
      const orig = owner[prop];
      owner[prop] = (function (original) {
        return function () {
          const out = original.apply(this, arguments);
          try {
            const props = {};
            const from = sceneName();
            if (from) props.from = from;
            event('leaderboard_open', props);
          } catch (e) { /* ignore */ }
          return out;
        };
      })(orig);
    }
    return 0;
  }

  function bridgeClicks() {
    const doc = window.document;
    if (!doc || typeof doc.addEventListener !== 'function') return;
    if (doc.__analytics_click) return;
    try {
      Object.defineProperty(doc, '__analytics_click', { value: true, configurable: true, enumerable: false });
    } catch (e) { return; }

    doc.addEventListener('click', function (ev) {
      try {
        const target = ev && ev.target;
        if (target && typeof target.closest === 'function' && target.closest('.tut-skip')) {
          event('tutorial_skip', { step: tutorialStep() });
          return;
        }
        const tabEl = target && typeof target.closest === 'function'
          ? target.closest('[data-pg-tab]')
          : null;
        if (tabEl) {
          const selected = typeof tabEl.getAttribute === 'function'
            ? tabEl.getAttribute('aria-selected') : null;
          const tab = typeof tabEl.getAttribute === 'function'
            ? tabEl.getAttribute('data-pg-tab') : '';
          if (selected !== 'true' && tab) {
            event('hub_tab', { tab: scrub(tab).slice(0, 24) });
          }
          return;
        }
        const el = target && typeof target.closest === 'function'
          ? target.closest('[data-act="buy"],[data-act="sub"],[data-act="res"]')
          : null;
        if (!el || el.disabled) return;
        const act = el.getAttribute('data-act') || '';
        if (act === 'res') {
          event('buy_click', {
            kind: 'resource',
            cur: scrub(el.getAttribute('data-cur') || '').slice(0, 8),
            amount: Math.max(0, Number(el.getAttribute('data-amount')) || 0)
          });
        } else {
          event('buy_click', {
            kind: act === 'sub' ? 'subscription' : 'item',
            sku: scrub(el.getAttribute('data-item') || '').slice(0, 32)
          });
        }
      } catch (e) { /* клик важнее аналитики */ }
    }, true);
  }

  function installBridges() {
    const pending = bindBus() + bridgeBattle() + bridgeBattleResult() + bridgeStore() +
      bridgePayments() + bridgeCloud() + bridgeHub() + bridgeRewards() + bridgeClaims() +
      bridgeLeaderboard();
    if (pending > 0 && bridgeTries < 20) {
      bridgeTries += 1;
      setTimeout(installBridges, 500);
    }
  }

  function ready(fn) {
    const doc = window.document;
    if (!doc || doc.readyState === 'loading') {
      if (doc && typeof doc.addEventListener === 'function') {
        doc.addEventListener('DOMContentLoaded', fn);
        return;
      }
      setTimeout(fn, 0);
      return;
    }
    setTimeout(fn, 0);
  }

  /* ---------------- публичный API ---------------- */

  Sky.Track = {
    event: event,
    battleEnd: battleEnd,
    flush: flush,
    pending: function () { return queue.length; },
    dropped: function () { return dropped; },
    clientId: clientId,
    sessionId: sessionId,
    endpoint: endpoint,
    version: releaseVersion,
    /* Платформа инициализирована (вызывает main.js после Platform.init).
       start — алиас для совместимости. */
    ready: function (platform) {
      settlePlatform(platform || (Sky.Platform && Sky.Platform.id) || '');
      return true;
    },
    start: function (platform) {
      settlePlatform(platform || (Sky.Platform && Sky.Platform.id) || '');
      return true;
    },
    platform: platformId,
    setEnabled: function (value) {
      enabled = value !== false;
      if (!enabled) queue = [];
      return enabled;
    },
    isEnabled: function () { return enabled; }
  };

  bindBus();
  bindErrors();
  bindNetwork();
  bindLifecycle();
  bridgeClicks();
  startTimer();

  ready(function () {
    onDomReady();
  });

  function startTimer() {
    if (timer) return;
    try {
      timer = setInterval(function () { flush(); }, FLUSH_MS);
      if (timer && typeof timer.unref === 'function') timer.unref();
    } catch (e) { timer = 0; }
  }
})();
