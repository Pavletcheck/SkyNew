/* SkyNew — облачные сейвы.
 *
 * Сервер хранит полный прогресс и является источником истины. Клиент:
 *  - при старте забирает серверный сейв (если он новее локального);
 *  - отправляет изменения с ревизией (rev), при 409 — перечитывает сервер;
 *  - офлайн играет на локальном кэше и повторяет отправку;
 *  - для сайта использует playerId игры + отдельный токен сохранения;
 *  - для ВК — подписанные launch-параметры.
 *
 * API: Sky.Cloud.init(localRaw) -> Promise<{save, rev, credited, pushLocal}>
 *      Sky.Cloud.queue(raw)  — отложенная отправка
 *      Sky.Cloud.flush()     — отправить сейчас
 *      Sky.Cloud.resolveConflict()
 */
(function () {
  window.Sky = window.Sky || {};
  const Cloud = Sky.Cloud = Sky.Cloud || {};

  const ID_KEY = 'skyname_cloud_id_v1';
  const TOKEN_KEY = 'skyname_cloud_token_v1';
  const META_KEY = 'skyname_cloud_meta_v1';
  const CONFLICT_KEY = 'skyname_cloud_conflict_v1';
  const CONFLICT_PREV_KEY = 'skyname_cloud_conflict_prev_v1';
  const CONFLICT_ARCHIVE_KEY = 'skyname_cloud_conflict_archive_v1';
  const FORCE_SERVER_KEY = 'skyname_cloud_force_server_v1';
  const BACKUP_KEY = 'skyname_cloud_backup_before_import_v1';
  const BACKUP_PREV_KEY = 'skyname_cloud_backup_before_import_prev_v1';
  const RECOVERY_ACK_KEY = 'skyname_cloud_recovery_ack_v1';
  const AUTOPLAY_KEY = 'skyname_cloud_autoplay_v1';
  const PUSH_DELAY = 12000;
  const RETRY_DELAY = 30000;
  const RETRY_MAX_DELAY = 300000;
  const FETCH_TIMEOUT = 8000;
  const LOCK_NAME = 'skyname-cloud-sync';
  const CHANNEL_NAME = 'skyname-cloud-v1';
  const RECOVERY_PREFIX = 'SKYNEW1.';
  const ARCHIVE_MAX_ENTRIES = 3;
  const ARCHIVE_MAX_CHARS = 900 * 1024;

  Cloud.enabled = false;
  Cloud.mode = '';
  Cloud.playerKey = '';
  Cloud.webId = '';
  Cloud.rev = 0;
  Cloud.updatedAt = null;
  Cloud.serverActivityAt = null;
  Cloud.returnMeta = null;
  Cloud.save = null;
  Cloud.credited = 0;
  Cloud.pushLocal = false;
  Cloud.offline = false;
  Cloud.conflict = false;
  Cloud.remoteRev = 0;
  Cloud.localRaw = null;
  Cloud._timer = 0;
  Cloud._retry = 0;
  Cloud._dirty = null;
  Cloud._lastPushed = '';
  Cloud._lastPushAt = 0;
  Cloud._bound = false;
  Cloud._resolving = false;
  Cloud._reloadTimer = 0;
  Cloud._channel = null;
  Cloud._deferred = false;
  Cloud.deferred = false;
  Cloud._connecting = false;
  Cloud._gen = 0;
  Cloud._initAbort = null;
  Cloud._reconnectPromise = null;
  Cloud._conflictReason = '';
  Cloud._saving = 0;
  Cloud._lastSyncAt = null;
  Cloud._lastError = '';
  Cloud._statusKey = '';
  Cloud._retryAttempt = 0;
  Cloud._everSynced = false;
  Cloud._noServer = false;
  Cloud._authBlocked = false;
  Cloud._needPull = false;
  Cloud._firstUpload = false;
  Cloud._conflictLocalRaw = '';

  /* Отмена запланированного retry (успешная отправка/импорт/восстановление). */
  function clearRetry() {
    if (Cloud._retry) {
      try { clearTimeout(Cloud._retry); } catch (e) { /* ignore */ }
      Cloud._retry = 0;
    }
  }

  function resetRetryBackoff() {
    clearRetry();
    Cloud._retryAttempt = 0;
  }

  /* ---------- статус синхронизации для UI ---------- */

  Cloud.hasUnsynced = function () {
    if (Cloud._dirty) return true;
    if (!Cloud.localRaw) return false;
    return Cloud.localRaw !== Cloud._lastPushed;
  };

  Cloud.status = function () {
    const mode = (Cloud.mode === 'web' || Cloud.mode === 'vk' || Cloud.mode === 'tg') ? Cloud.mode : null;
    const pending = Cloud.hasUnsynced();
    const online = (typeof navigator === 'undefined' || navigator.onLine !== false);
    let state = 'local';
    if (Cloud._saving > 0) state = 'saving';
    else if (Cloud._noServer) state = 'local';
    else if (Cloud.offline || (!online && mode)) state = 'offline';
    else if (Cloud._lastError) state = 'error';
    else if (pending) state = 'dirty';
    else if (mode && Cloud._everSynced) state = 'saved';
    else state = 'local';
    let localState = 'ok';
    let localError = '';
    let localMessage = '';
    try {
      const S = Sky.State;
      if (S && typeof S.saveStatus === 'function') {
        const ls = S.saveStatus();
        localState = ls.ok ? (ls.storage || 'localStorage') : 'failed';
        localError = ls.ok ? '' : (ls.error || 'save_failed');
        localMessage = ls.ok ? '' : (ls.message || '');
      }
    } catch (e) { /* ignore */ }
    return {
      state: state,
      lastSyncAt: Cloud._lastSyncAt || null,
      lastError: Cloud._lastError || '',
      rev: Cloud.rev,
      pending: pending,
      mode: mode,
      localState: localState,
      localError: localError,
      localMessage: localMessage
    };
  };

  Cloud._emitStatus = function (force) {
    let s;
    try { s = Cloud.status(); } catch (e) { return null; }
    const key = [
      s.state, s.pending ? 1 : 0, s.rev, s.mode || '',
      s.lastSyncAt || 0, s.lastError || '',
      s.localState || '', s.localError || '', s.localMessage || ''
    ].join('|');
    if (force || key !== Cloud._statusKey) {
      Cloud._statusKey = key;
      try {
        if (Sky.Bus && typeof Sky.Bus.emit === 'function') {
          Sky.Bus.emit('cloud:status', s);
        }
      } catch (e) { /* ignore */ }
    }
    return s;
  };

  function emitStatus(force) {
    try { Cloud._emitStatus(force); } catch (e) { /* ignore */ }
  }

  function clearQueueTimer() {
    if (Cloud._timer) {
      try { clearTimeout(Cloud._timer); } catch (e) { /* ignore */ }
      Cloud._timer = 0;
    }
  }

  function setDeferred(v) {
    Cloud._deferred = !!v;
    Cloud.deferred = !!v;
  }

  /* Каноническое сравнение сейвов без изменчивых мета-полей: lastSeen и
     offlineSummary не должны делать локальный сейв «новым» на облаке. */
  function canonicalSave(value, skipTop, isTop) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) {
      const parts = [];
      for (let i = 0; i < value.length; i++) parts.push(canonicalSave(value[i], null, false));
      return '[' + parts.join(',') + ']';
    }
    const keys = Object.keys(value).filter(function (k) {
      if (isTop && skipTop && skipTop[k]) return false;
      return true;
    }).sort();
    const parts = [];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      parts.push(JSON.stringify(k) + ':' + canonicalSave(value[k], null, false));
    }
    return '{' + parts.join(',') + '}';
  }

  function sameSave(a, b) {
    if (!a || !b) return !a && !b;
    try {
      const skip = { lastSeen: true, offlineSummary: true };
      return canonicalSave(a, skip, true) === canonicalSave(b, skip, true);
    } catch (e) {
      return false;
    }
  }

  /* Сохранение конфликтного бэкапа без безвозвратной потери старых:
     предыдущий CONFLICT_KEY уходит в CONFLICT_PREV_KEY и в ротируемый
     архив (не больше ARCHIVE_MAX_ENTRIES записей и ARCHIVE_MAX_CHARS). */
  function trimConflictArchive(list) {
    const out = Array.isArray(list) ? list.filter(function (x) {
      return typeof x === 'string' && x;
    }) : [];
    while (out.length > ARCHIVE_MAX_ENTRIES) out.shift();
    let chars = 0;
    for (let i = 0; i < out.length; i++) chars += out[i].length;
    while (out.length && chars > ARCHIVE_MAX_CHARS) {
      const dropped = out.shift();
      chars -= dropped.length;
    }
    return out;
  }

  function pushConflictArchive(raw) {
    if (!raw || typeof raw !== 'string') return;
    let archive = [];
    try {
      const parsed = JSON.parse(readLS(CONFLICT_ARCHIVE_KEY) || '[]');
      if (Array.isArray(parsed)) archive = parsed.filter(function (x) { return typeof x === 'string'; });
    } catch (e) { archive = []; }
    if (archive[archive.length - 1] === raw) return;
    archive = archive.filter(function (x) { return x !== raw; });
    archive.push(raw);
    archive = trimConflictArchive(archive);
    while (true) {
      if (!archive.length) {
        removeLS(CONFLICT_ARCHIVE_KEY);
        return;
      }
      if (lsSetSafe(CONFLICT_ARCHIVE_KEY, JSON.stringify(archive))) return;
      archive.shift();
    }
  }

  function backupConflict(raw) {
    if (!raw) return '';
    const current = readLS(CONFLICT_KEY);
    if (current && current !== raw) {
      const prev = readLS(CONFLICT_PREV_KEY);
      if (prev !== current) {
        if (prev) pushConflictArchive(prev);
        writeLS(CONFLICT_PREV_KEY, current);
      }
      pushConflictArchive(current);
    }
    writeLS(CONFLICT_KEY, raw);
    return CONFLICT_KEY;
  }

  function isHex(value, len) {
    return typeof value === 'string' && value.length === len && /^[a-f0-9]+$/.test(value);
  }

  function randomHex(bytes) {
    const n = Math.max(1, Math.floor(bytes));
    try {
      const buf = new Uint8Array(n);
      (window.crypto || window.msCrypto).getRandomValues(buf);
      let out = '';
      for (let i = 0; i < buf.length; i++) out += (buf[i] < 16 ? '0' : '') + buf[i].toString(16);
      return out;
    } catch (e) {
      let out = '';
      for (let i = 0; i < n * 2; i++) out += Math.floor(Math.random() * 16).toString(16);
      return out;
    }
  }

  function readLS(key) {
    try { return localStorage.getItem(key) || ''; } catch (e) { return ''; }
  }

  function lsSetSafe(key, value) {
    try {
      const SS = Sky.SaveStore;
      if (SS && typeof SS.setLocal === 'function') {
        const res = SS.setLocal(key, value);
        return !!(res && res.ok);
      }
    } catch (e) { /* fallback ниже */ }
    try { localStorage.setItem(key, String(value)); return true; } catch (e) { return false; }
  }

  function writeLS(key, value) {
    lsSetSafe(key, value);
  }

  /* Локальная копия сейва: при переполнении localStorage — IndexedDB. */
  function writeSaveLocal(key, raw) {
    try {
      const SS = Sky.SaveStore;
      if (SS && typeof SS.setLocal === 'function') {
        const res = SS.setLocal(key, raw);
        if (res && res.ok) return true;
        if (typeof SS.putFallback === 'function' && typeof SS.idbAvailable === 'function' && SS.idbAvailable()) {
          try {
            const p = SS.putFallback(key, raw);
            if (p && typeof p.catch === 'function') p.catch(function () {});
          } catch (e) { /* ignore */ }
        }
        return false;
      }
    } catch (e) { /* ignore */ }
    return lsSetSafe(key, raw);
  }

  function removeLS(key) {
    try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  /* ---------- мультивкладки: блокировка, канал, безопасная перезагрузка ---------- */

  /* Сериализует pull/push между вкладками (navigator.locks есть в secure
     context; иначе — обычный промис, как раньше). */
  function withSyncLock(task) {
    const locks = (typeof navigator !== 'undefined') ? navigator.locks : null;
    if (locks && typeof locks.request === 'function') {
      try {
        return Promise.resolve(locks.request(LOCK_NAME, function () { return task(); }));
      } catch (e) { /* ниже — без блокировки */ }
    }
    return Promise.resolve().then(task);
  }

  function initChannel() {
    if (Cloud._channel || typeof BroadcastChannel !== 'function') return;
    try {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.onmessage = function (ev) {
        const msg = ev && ev.data;
        if (!msg || msg.type !== 'rev') return;
        if (!Cloud.playerKey || msg.playerKey !== Cloud.playerKey) return;
        const rev = Math.max(0, Math.floor(Number(msg.rev) || 0));
        if (!(rev > Cloud.remoteRev)) return;
        Cloud.remoteRev = rev;
        try { Sky.Bus.emit('cloud:remote', { rev: rev }); } catch (e) { /* ignore */ }
      };
      Cloud._channel = ch;
    } catch (e) { Cloud._channel = null; }
  }

  function announceRev() {
    const ch = Cloud._channel;
    if (!ch) return;
    try {
      ch.postMessage({ type: 'rev', playerKey: Cloud.playerKey, rev: Cloud.rev, at: Date.now() });
    } catch (e) { /* ignore */ }
  }

  function inBattle() {
    try {
      return !!(Sky.Scenes && Sky.Scenes.currentName === 'battle');
    } catch (e) { return false; }
  }

  /* Перезагрузка только в безопасный момент: бой нельзя прерывать
     (потеряется прогресс сцены и отчёт защитнику). Ждём выхода из боя. */
  function snapshotBeforeReload() {
    try {
      if (readLS(FORCE_SERVER_KEY) === '1' || Cloud._resolving) {
        const latest = Cloud._dirty || Cloud.localRaw;
        if (latest) backupConflict(latest);
      }
    } catch (e) { /* ignore */ }
  }

  function scheduleReload(delay) {
    if (Cloud._reloadTimer) return;
    const wait = typeof delay === 'number' ? delay : 700;
    setTimeout(function () {
      if (!inBattle()) {
        snapshotBeforeReload();
        try { window.location.reload(); } catch (e) { /* ignore */ }
        return;
      }
      /* В бою: проверяем сцену, пока не выйдем. */
      Cloud._reloadTimer = setInterval(function () {
        let battle = true;
        try { battle = inBattle(); } catch (e) { battle = false; }
        if (battle) return;
        clearInterval(Cloud._reloadTimer);
        Cloud._reloadTimer = 0;
        snapshotBeforeReload();
        try { window.location.reload(); } catch (e) { /* ignore */ }
      }, 2000);
    }, wait);
  }

  /* Автозапуск игры после служебной перезагрузки (подтянули серверный сейв
     или разрешили конфликт), если игрок уже был в деревне, а не на лоадере. */
  function markAutoPlayIfInGame() {
    try {
      const loader = (typeof document !== 'undefined' && document.getElementById)
        ? document.getElementById('loader') : null;
      if (loader && loader.classList && loader.classList.contains('hidden') &&
          typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(AUTOPLAY_KEY, '1');
      }
    } catch (e) { /* ignore */ }
  }

  /* Сервер оказался новее: локальную копию — в CONFLICT_KEY (с сохранением
     предыдущего бэкапа), игрока — понятным событием/тостом, без молчаливой
     потери прогресса. */
  function noteServerWins(localRaw, reason) {
    if (!localRaw) return;
    backupConflict(localRaw);
    Cloud._conflictLocalRaw = localRaw;
    Cloud.conflict = true;
    Cloud._conflictReason = reason || 'server';
    try {
      Sky.Bus.emit('cloud:server-wins', {
        rev: Cloud.rev,
        reason: reason || 'server',
        backupKey: CONFLICT_KEY
      });
    } catch (e) { /* ignore */ }
    if (Sky.UI && Sky.UI.toast) {
      Sky.UI.toast('Загружен прогресс с другого устройства. Локальная копия сохранена.', 'bad', '#i-clock');
    }
  }

  /* ---------- код восстановления аккаунта ---------- */

  function b64urlEncode(text) {
    const b64 = window.btoa(unescape(encodeURIComponent(String(text))));
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64urlDecode(text) {
    const s = String(text).replace(/-/g, '+').replace(/_/g, '/');
    const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
    return decodeURIComponent(escape(window.atob(s + pad)));
  }

  function parseSave(raw) {
    if (!raw) return null;
    try {
      const g = JSON.parse(raw);
      return g && typeof g === 'object' && !Array.isArray(g) ? g : null;
    } catch (e) {
      return null;
    }
  }

  function baseUrl() {
    const cfg = (Sky.Config && Sky.Config.PAYMENTS) || {};
    const url = cfg.url ? String(cfg.url).replace(/\/+$/, '') : '';
    return url || (window.location && window.location.origin ? window.location.origin : '');
  }

  function vkParams() {
    const out = {};
    try {
      const q = new URLSearchParams(window.location.search || '');
      q.forEach(function (value, key) {
        if (key === 'sign' || key === 'odr' || key.indexOf('vk_') === 0) out[key] = value;
      });
    } catch (e) { /* ignore */ }
    return out;
  }

  function tgInitData() {
    try {
      const P = Sky.Platform;
      if (P && typeof P.tgInitData === 'string' && P.tgInitData) return P.tgInitData;
    } catch (e) { /* ignore */ }
    try {
      const tg = window.Telegram && window.Telegram.WebApp;
      if (tg && typeof tg.initData === 'string') return tg.initData;
    } catch (e) { /* ignore */ }
    return '';
  }

  function tgUserId() {
    try {
      const P = Sky.Platform;
      if (P && typeof P.tgUserId === 'string' && /^\d{1,20}$/.test(P.tgUserId)) return P.tgUserId;
    } catch (e) { /* ignore */ }
    try {
      const raw = tgInitData();
      const sp = new URLSearchParams(String(raw || ''));
      const user = JSON.parse(sp.get('user') || '{}');
      const id = user && user.id != null ? String(user.id) : '';
      return /^\d{1,20}$/.test(id) ? id : '';
    } catch (e) { return ''; }
  }

  function tgAuthBody() {
    return { tg: { initData: tgInitData() } };
  }

  function metaRead() {
    try {
      const raw = readLS(META_KEY);
      if (!raw) return null;
      const m = JSON.parse(raw);
      return m && typeof m === 'object' ? m : null;
    } catch (e) { return null; }
  }

  function metaWrite(rev, updatedAt) {
    writeLS(META_KEY, JSON.stringify({
      playerKey: Cloud.playerKey,
      rev: rev,
      updated_at: updatedAt || null,
      syncedAt: Date.now()
    }));
  }

  function requestJson(path, options) {
    const opts = options || {};
    const url = baseUrl() + path;
    const init = {
      method: opts.method || 'GET',
      credentials: 'omit',
      cache: 'no-store',
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    };

    const run = function () {
      if (typeof AbortController === 'function') {
        const ctrl = new AbortController();
        init.signal = ctrl.signal;
        let onAbort = null;
        if (opts.signal) {
          if (opts.signal.aborted) {
            try { ctrl.abort(); } catch (e) { /* ignore */ }
          } else if (typeof opts.signal.addEventListener === 'function') {
            onAbort = function () { try { ctrl.abort(); } catch (e) { /* ignore */ } };
            try { opts.signal.addEventListener('abort', onAbort); } catch (e) { onAbort = null; }
          }
        }
        const cleanup = function () {
          if (onAbort && opts.signal && typeof opts.signal.removeEventListener === 'function') {
            try { opts.signal.removeEventListener('abort', onAbort); } catch (e) { /* ignore */ }
          }
          onAbort = null;
        };
        const t = setTimeout(function () { try { ctrl.abort(); } catch (e) { /* ignore */ } }, FETCH_TIMEOUT);
        return fetch(url, init).then(function (res) {
          clearTimeout(t);
          cleanup();
          return res;
        }, function (err) {
          clearTimeout(t);
          cleanup();
          throw err;
        });
      }
      return fetch(url, init);
    };

    return run().then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (json) {
        return { status: res.status, json: json || {} };
      });
    });
  }

  /* playerId игры должен совпадать с тем, что уходит в платежи.
     Для старого сейва без playerId вписываем сгенерированный ID в сейв. */
  function resolveWebId(raw) {
    const g = parseSave(raw);
    let id = g && isHex(g.playerId, 32) ? g.playerId : '';
    if (!id) {
      const stored = readLS(ID_KEY);
      id = isHex(stored, 32) ? stored : randomHex(16);
      if (g) {
        g.playerId = id;
        try {
          raw = JSON.stringify(g);
          if (Sky.Config && Sky.Config.SAVE_KEY) writeSaveLocal(Sky.Config.SAVE_KEY, raw);
        } catch (e) { /* ignore */ }
      }
    }
    writeLS(ID_KEY, id);
    Cloud.webId = id;
    Cloud.localRaw = raw || null;
    return id;
  }

  function ensureToken() {
    let token = readLS(TOKEN_KEY);
    if (!isHex(token, 64)) {
      token = randomHex(32);
      writeLS(TOKEN_KEY, token);
    }
    return token;
  }

  Cloud.init = function (localRaw) {
    Cloud._gen = (Cloud._gen || 0) + 1;
    const gen = Cloud._gen;
    const stale = function () { return gen !== Cloud._gen; };
    const staleResult = function () {
      return { stale: true, save: null, rev: 0, credited: 0, pushLocal: false, offline: true };
    };
    setDeferred(false);
    Cloud._connecting = true;
    Cloud._needPull = true;
    clearRetry();
    clearQueueTimer();
    try { if (Cloud._initAbort) Cloud._initAbort.abort(); } catch (e) { /* ignore */ }
    Cloud._initAbort = (typeof AbortController === 'function') ? new AbortController() : null;
    const signal = Cloud._initAbort ? Cloud._initAbort.signal : undefined;
    const finishBind = function (res) {
      if (stale()) return staleResult();
      Cloud._connecting = false;
      if (gen === Cloud._gen && Cloud._initAbort) Cloud._initAbort = null;
      Cloud._bind();
      emitStatus();
      return res;
    };

    const vk = vkParams();
    Cloud.localRaw = localRaw || null;
    Cloud.save = null;
    Cloud.rev = 0;
    Cloud.serverActivityAt = null;
    Cloud.returnMeta = null;
    Cloud.credited = 0;
    Cloud.pushLocal = false;
    Cloud.offline = false;
    Cloud.conflict = false;
    Cloud._lastError = '';
    Cloud._noServer = false;
    Cloud._authBlocked = false;
    Cloud._firstUpload = false;

    const tgRaw = tgInitData();
    const isTg = !!((Sky.Platform && Sky.Platform.id === 'telegram') || tgRaw);
    if (isTg) {
      Cloud.mode = 'tg';
      Cloud.webId = '';
      Cloud.playerKey = 'tg:' + (tgUserId() || '0');
      if (!tgRaw) {
        Cloud.enabled = false;
        Cloud.offline = false;
        Cloud._authBlocked = true;
        Cloud._lastError = 'missing_init';
        emitStatus();
        return Promise.resolve(Cloud._offlineResult()).then(finishBind);
      }
      Cloud.enabled = true;
      emitStatus();
      return Cloud._pull({ gen: gen, signal: signal }).catch(function () {
        if (stale()) return staleResult();
        Cloud.offline = true;
        Cloud._lastError = 'offline';
        Cloud.enabled = false;
        setDeferred(true);
        Cloud._scheduleRetry(Cloud.localRaw, 8000);
        emitStatus();
        return Cloud._offlineResult();
      }).then(finishBind);
    }

    if (vk.vk_user_id && vk.sign) {
      Cloud.mode = 'vk';
      Cloud.playerKey = 'vk:' + vk.vk_user_id;
      Cloud.enabled = true;
      emitStatus();
      return Cloud._pull({ gen: gen, signal: signal }).catch(function () {
        if (stale()) return staleResult();
        Cloud.offline = true;
        Cloud._lastError = 'offline';
        Cloud.enabled = false;
        setDeferred(true);
        Cloud._scheduleRetry(Cloud.localRaw);
        emitStatus();
        return Cloud._offlineResult();
      }).then(finishBind);
    }

    Cloud.mode = 'web';
    const id = resolveWebId(Cloud.localRaw);
    Cloud.playerKey = 'web:' + id;
    const token = ensureToken();
    Cloud.enabled = true;
    emitStatus();

    return requestJson('/save/register', {
      method: 'POST',
      body: { player: Cloud.playerKey, token: token },
      signal: signal
    }).then(function (res) {
      if (stale()) return staleResult();
      if (res.status === 404 || res.status === 405) {
        Cloud.enabled = false;
        Cloud._noServer = true;
        Cloud.offline = false;
        Cloud._lastError = '';
        emitStatus();
        return Cloud._offlineResult();
      }
      if (!res.json || res.json.ok !== true) {
        Cloud.enabled = false;
        const err = (res.json && res.json.error) || 'register_failed';
        if (res.status === 403) {
          Cloud.offline = false;
          Cloud._authBlocked = true;
          Cloud._lastError = err;
        } else if (res.status >= 500 || res.status === 429) {
          Cloud._lastError = 'server';
          setDeferred(true);
          Cloud._scheduleRetry(Cloud.localRaw);
        } else {
          Cloud._lastError = err;
        }
        if (window.console) console.warn('[cloud] регистрация не удалась', res.status, res.json);
        emitStatus();
        return Cloud._offlineResult();
      }
      return Cloud._pull({ gen: gen, signal: signal });
    }).catch(function () {
      if (stale()) return staleResult();
      Cloud.offline = true;
      Cloud._lastError = 'offline';
      Cloud.enabled = false;
      setDeferred(true);
      Cloud._scheduleRetry(Cloud.localRaw);
      emitStatus();
      return Cloud._offlineResult();
    }).then(finishBind);
  };

  /* Таймаут старта в main.js: отменяем текущую попытку (generation+abort),
     не теряя локальный сейв. Повторная попытка — на следующем flush /
     visibility / online (см. reconnect и _bind). */
  Cloud.cancelInit = function () {
    Cloud._gen = (Cloud._gen || 0) + 1;
    Cloud._connecting = false;
    try { if (Cloud._initAbort) Cloud._initAbort.abort(); } catch (e) { /* ignore */ }
    Cloud._initAbort = null;
    Cloud.enabled = false;
    Cloud.offline = true;
    Cloud._lastError = 'offline';
    setDeferred(true);
    resetRetryBackoff();
    clearQueueTimer();
    Cloud._bind();
    /* Не оставляем игрока навсегда без облака: при зависшем старте
       (VPN/нестабильная сеть) пробуем переподключиться автоматически. */
    Cloud._scheduleRetry(Cloud.localRaw, 8000);
    emitStatus();
  };

  Cloud.reconnect = function () {
    if (Cloud._reconnectPromise) return Cloud._reconnectPromise;
    if (Cloud.enabled && !Cloud._deferred) return Promise.resolve({ ok: true, skipped: true });
    const raw = Cloud._dirty || Cloud.localRaw;
    setDeferred(false);
    Cloud._reconnectPromise = Cloud.init(raw).then(function (res) {
      Cloud._reconnectPromise = null;
      if (!res || res.stale) {
        setDeferred(true);
        emitStatus();
        return res || { ok: false, offline: true };
      }
      if (!Cloud.enabled) {
        setDeferred(true);
        emitStatus();
        return res;
      }
      if (res.offline) {
        setDeferred(true);
        Cloud.enabled = false;
        Cloud._scheduleRetry(Cloud.localRaw, 8000);
        emitStatus();
        return res;
      }
      if (res.pushLocal) {
        const latest = Cloud._dirty || Cloud.localRaw || raw;
        if (latest) {
          return Cloud.push(latest, { rev: res.rev }).then(function (pr) {
            return Object.assign({}, res, { pushed: pr });
          });
        }
      }
      if (Cloud.conflict) {
        /* Сервер отличается от локального: _pullNow уже сохранил бэкап,
           перезагрузимся в безопасный момент на серверный сейв. */
        Cloud.resolveConflict();
        emitStatus();
        return res;
      }
      /* Догрузили серверный сейв после таймаута/офлайна на старте, а в
         памяти уже другая игра (например, новый локальный прогресс или
         пустой старт на втором устройстве) — применяем серверный сейв
         перезагрузкой, иначе следующее сохранение может его затереть. */
      if (res && res.save && !res.pushLocal) {
        let runningRaw = '';
        try {
          if (Sky.State && Sky.State.game) runningRaw = JSON.stringify(Sky.State.game);
        } catch (e) { runningRaw = ''; }
        const running = parseSave(runningRaw);
        if (running && !sameSave(running, res.save)) {
          try { writeSaveLocal(saveKeyName(), JSON.stringify(res.save)); } catch (e) { /* ignore */ }
          writeLS(FORCE_SERVER_KEY, '1');
          markAutoPlayIfInGame();
          emitStatus();
          scheduleReload(500);
          return Object.assign({}, res, { applied: true, reloadScheduled: true });
        }
      }
      emitStatus();
      return res;
    }, function () {
      Cloud._reconnectPromise = null;
      setDeferred(true);
      Cloud.enabled = false;
      Cloud.offline = true;
      Cloud._lastError = 'offline';
      Cloud._scheduleRetry(Cloud.localRaw, 8000);
      emitStatus();
      return { ok: false, offline: true, error: 'reconnect_failed' };
    });
    return Cloud._reconnectPromise;
  };

  function normReturnMeta(meta) {
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
    const at = Number(meta.at);
    const absentMs = Number(meta.absentMs);
    const claimedAt = Number(meta.claimedAt);
    return {
      at: Number.isFinite(at) && at > 0 ? Math.floor(at) : 0,
      absentMs: Number.isFinite(absentMs) && absentMs > 0 ? Math.floor(absentMs) : 0,
      dayKey: typeof meta.dayKey === 'string' ? meta.dayKey.slice(0, 10) : '',
      claimedAt: Number.isFinite(claimedAt) && claimedAt > 0 ? Math.floor(claimedAt) : 0
    };
  }
  Cloud._normReturnMeta = normReturnMeta;

  Cloud._offlineResult = function () {
    const local = parseSave(Cloud.localRaw);
    return {
      save: local || null,
      rev: 0,
      credited: 0,
      pushLocal: false,
      offline: true
    };
  };

  Cloud._pull = function (options) {
    return withSyncLock(function () { return Cloud._pullNow(options); });
  };

  Cloud._pullNow = function (options) {
    const opts = options || {};
    const gen = opts.gen != null ? opts.gen : Cloud._gen;
    const stale = function () { return gen !== Cloud._gen; };
    const staleResult = function () {
      return { stale: true, save: null, rev: 0, credited: 0, pushLocal: false, offline: true };
    };
    const signal = opts.signal ||
      (Cloud._initAbort && Cloud._initAbort.signal ? Cloud._initAbort.signal : undefined);
    /* POST: токен сейва не должен попадать в query/access-логи.
       GET-вариант остаётся на сервере для старых клиентов. */
    let pending;
    if (Cloud.mode === 'tg') {
      pending = requestJson('/save/get', { method: 'POST', body: tgAuthBody(), signal: signal });
    } else if (Cloud.mode === 'vk') {
      pending = requestJson('/save/get', { method: 'POST', body: { vk: vkParams() }, signal: signal });
    } else {
      pending = requestJson('/save/get', {
        method: 'POST',
        body: { player: Cloud.playerKey, token: readLS(TOKEN_KEY) },
        signal: signal
      });
    }

    return pending.then(function (res) {
      if (stale()) return staleResult();
      if (res.status === 404 || res.status === 405) {
        Cloud.enabled = false;
        Cloud._noServer = true;
        Cloud.offline = false;
        Cloud._lastError = '';
        Cloud._needPull = false;
        emitStatus();
        return Cloud._offlineResult();
      }
      if (res.status !== 200 || !res.json || res.json.ok !== true) {
        const errCode = (res.json && res.json.error) || '';
        if (res.status === 403) {
          /* Токен устарел (например, код обновили на другом устройстве):
             локальный сейв не теряем, показываем понятную ошибку. */
          Cloud.enabled = false;
          Cloud.offline = false;
          Cloud._authBlocked = true;
          Cloud._lastError = errCode || 'unauthorized';
          emitStatus();
          return Cloud._offlineResult();
        }
        Cloud.enabled = false;
        setDeferred(true);
        Cloud._lastError = res.status >= 500 ? 'server' : (errCode || 'error');
        Cloud._scheduleRetry(Cloud.localRaw);
        emitStatus();
        return Cloud._offlineResult();
      }

      Cloud.offline = false;
      Cloud._lastError = '';
      Cloud._noServer = false;
      Cloud._authBlocked = false;
      Cloud._needPull = false;
      Cloud._everSynced = true;
      Cloud._lastSyncAt = Date.now();
      Cloud.rev = Number(res.json.rev) || 0;
      Cloud.updatedAt = res.json.updated_at || null;
      {
        const seen = res.json.updated_at ? Date.parse(res.json.updated_at) : NaN;
        if (Number.isFinite(seen) && seen > 0) Cloud.serverActivityAt = seen;
      }
      Cloud.returnMeta = normReturnMeta(res.json.returnMeta);
      Cloud.credited = Math.max(0, Math.floor(Number(res.json.credited) || 0));

      const local = parseSave(Cloud.localRaw);
      const meta = metaRead();
      const serverSave = res.json.save && typeof res.json.save === 'object' ? res.json.save : null;
      const forceServer = readLS(FORCE_SERVER_KEY) === '1';
      /* Пока сервер не отдал запись, это первый импорт локального сейва
         в новый облачный аккаунт: имя из локальной копии может быть
         занято (см. обработку name_* в _pushNow). */
      Cloud._firstUpload = !serverSave;

      if (!serverSave) {
        /* На сервере пусто — переносим локальный прогресс. */
        if (forceServer) removeLS(FORCE_SERVER_KEY);
        Cloud.save = local;
        Cloud.pushLocal = !!local;
        emitStatus();
        return {
          save: local,
          rev: 0,
          credited: 0,
          pushLocal: Cloud.pushLocal,
          offline: false
        };
      }

      /* После конфликта сервер обязан победить: иначе локальная копия
         снова затрёт чужой прогресс. */
      if (forceServer) {
        removeLS(FORCE_SERVER_KEY);
        const oldRaw = Cloud.localRaw;
        if (oldRaw && !sameSave(parseSave(oldRaw), serverSave)) backupConflict(oldRaw);
        Cloud.save = serverSave;
        const serverRaw = JSON.stringify(serverSave);
        Cloud.localRaw = serverRaw;
        writeSaveLocal(saveKeyName(), serverRaw);
        Cloud._lastPushed = serverRaw;
        metaWrite(Cloud.rev, Cloud.updatedAt);
        emitStatus();
        return {
          save: serverSave,
          rev: Cloud.rev,
          credited: Cloud.credited,
          pushLocal: false,
          offline: false
        };
      }

      if (stale()) return staleResult();
      /* Локальный прогресс, накопленный офлайн, не должен потеряться:
         сервер не менялся с прошлой синхронизации (rev совпадает с meta),
         а локальный сейв отличается по существу — отправляем его.
         lastSeen/offlineSummary не считаются изменением. Иначе побеждает
         сервер; при отсутствии/повреждении meta или расхождении локальная
         копия обязательно бэкапится (CONFLICT_KEY + событие), не молча. */
      const metaValid = !!(meta && meta.playerKey === Cloud.playerKey &&
        Number.isFinite(Number(meta.rev)));
      const differs = !!(local && serverSave && !sameSave(local, serverSave));
      const localNewer = !!(metaValid && Number(meta.rev) === Cloud.rev &&
        local && differs);

      if (localNewer) {
        Cloud.save = local;
        Cloud.pushLocal = true;
        emitStatus();
        return {
          save: local,
          rev: Cloud.rev,
          credited: 0,
          pushLocal: true,
          offline: false
        };
      }

      if (differs) {
        let reason = 'rev';
        if (!metaValid) reason = 'no_meta';
        else if (Number(meta.rev) !== Cloud.rev) {
          reason = Cloud.rev > Number(meta.rev) ? 'rev' : 'rev_mismatch';
        }
        noteServerWins(Cloud.localRaw, reason);
      }

      Cloud.save = serverSave;
      const serverRaw = JSON.stringify(serverSave);
      Cloud.localRaw = serverRaw;
      /* Сразу кладём серверный сейв в локальный кэш: даже если следующий
         запуск/перезагрузка пройдёт без сети, прогресс с другого устройства
         всё равно откроется. */
      writeSaveLocal(saveKeyName(), serverRaw);
      Cloud._lastPushed = serverRaw;
      metaWrite(Cloud.rev, Cloud.updatedAt);
      emitStatus();
      return {
        save: serverSave,
        rev: Cloud.rev,
        credited: Cloud.credited,
        pushLocal: false,
        offline: false
      };
    }).catch(function () {
      if (stale()) return staleResult();
      Cloud.offline = true;
      Cloud._lastError = 'offline';
      Cloud.enabled = false;
      setDeferred(true);
      Cloud._scheduleRetry(Cloud.localRaw, 8000);
      emitStatus();
      return Cloud._offlineResult();
    });
  };

  function makeFreshPlayerName(oldName) {
    let N = null;
    try { N = Sky.Names; } catch (e) { N = null; }
    for (let i = 0; i < 8; i++) {
      let name = '';
      try {
        if (N && typeof N.randomPlayerName === 'function') name = String(N.randomPlayerName() || '');
      } catch (e) { name = ''; }
      if (!name) name = 'Игрок' + String(1000000000 + Math.floor(Math.random() * 9000000000));
      if (!name || name === oldName) continue;
      try {
        if (N && typeof N.validateName === 'function') {
          const v = N.validateName(name);
          if (v && v.ok === false) continue;
        }
      } catch (e) { /* ignore */ }
      return name;
    }
    return '';
  }

  /* Первый импорт локального сейва в новый облачный аккаунт (например,
     Telegram): имя из локальной копии может быть занято другим игроком.
     Меняем только name, сохраняем локально и повторяем отправку с новым именем. */
  function autoRenameImportedSave(save, newName) {
    const oldName = save && save.name;
    if (!save || !newName) return '';
    save.name = newName;
    let renamedRaw = '';
    try { renamedRaw = JSON.stringify(save); } catch (e) { return ''; }
    Cloud.localRaw = renamedRaw;
    try {
      const S = Sky.State;
      if (S && S.game && typeof S.game === 'object' &&
          (S.game.name == null || S.game.name === oldName)) {
        S.game.name = newName;
      }
      if (S && typeof S._writeLocal === 'function') S._writeLocal(renamedRaw);
      else if (Sky.Config && Sky.Config.SAVE_KEY) writeSaveLocal(Sky.Config.SAVE_KEY, renamedRaw);
    } catch (e) { /* ignore */ }
    try {
      if (Cloud._dirty && typeof Cloud._dirty === 'string') {
        const d = JSON.parse(Cloud._dirty);
        if (d && typeof d === 'object' && d.name === oldName) {
          d.name = newName;
          Cloud._dirty = JSON.stringify(d);
        }
      }
    } catch (e) { /* ignore */ }
    try {
      if (Cloud.save && typeof Cloud.save === 'object' && Cloud.save.name === oldName) {
        Cloud.save.name = newName;
      }
    } catch (e) { /* ignore */ }
    return renamedRaw;
  }

  Cloud.push = function (raw, options) {
    return withSyncLock(function () { return Cloud._pushNow(raw, options); });
  };

  Cloud._pushNow = function (raw, options) {
    if (!Cloud.enabled) return Promise.resolve({ ok: false, reason: 'disabled' });
    if (!parseSave(raw)) return Promise.resolve({ ok: false, reason: 'bad_save' });

    Cloud._saving += 1;
    emitStatus();
    let finished = false;
    const finish = function (result) {
      if (!finished) {
        finished = true;
        Cloud._saving = Math.max(0, Cloud._saving - 1);
        emitStatus();
      }
      return result;
    };

    const send = function (rawNow, renames) {
      const save = parseSave(rawNow);
      if (!save) return Promise.resolve(finish({ ok: false, reason: 'bad_save' }));
      const body = { rev: Cloud.rev, save: save };
      if (Cloud.mode === 'tg') {
        body.tg = { initData: tgInitData() };
      } else if (Cloud.mode === 'vk') {
        body.vk = vkParams();
      } else {
        body.player = Cloud.playerKey;
        body.token = readLS(TOKEN_KEY);
      }

      return requestJson('/save/put', { method: 'POST', body: body }).then(function (res) {
        if (res.status === 200 && res.json && res.json.ok === true) {
          Cloud.offline = false;
          Cloud.conflict = false;
          Cloud._lastError = '';
          Cloud._authBlocked = false;
          Cloud._everSynced = true;
          Cloud._firstUpload = false;
          Cloud._lastSyncAt = Date.now();
          Cloud.rev = Number(res.json.rev) || Cloud.rev + 1;
          Cloud.updatedAt = res.json.updated_at || null;
          if (res.json && Object.prototype.hasOwnProperty.call(res.json, 'returnMeta')) {
            Cloud.returnMeta = normReturnMeta(res.json.returnMeta);
          }
          {
            const seen = res.json.updated_at ? Date.parse(res.json.updated_at) : NaN;
            if (Number.isFinite(seen) && seen > 0) Cloud.serverActivityAt = seen;
          }
          Cloud.credited = Math.max(0, Math.floor(Number(res.json.credited) || 0));
          Cloud._lastPushed = rawNow;
          Cloud._lastPushAt = Date.now();
          if (Cloud._dirty === rawNow) Cloud._dirty = null;
          resetRetryBackoff();
          metaWrite(Cloud.rev, Cloud.updatedAt);
          announceRev();
          if (Cloud.credited > 0) {
            /* Сервер вплавил покупки в присланный сейв. Чтобы клиент не
               затёр их следующей отправкой, сразу добавляем те же заказы
               в текущую игру. */
            const list = Array.isArray(res.json.orders) ? res.json.orders : [];
            if (Sky.State && Sky.State.game && list.length) {
              const g = Sky.State.game;
              if (!g.gemOrders || typeof g.gemOrders !== 'object') g.gemOrders = {};
              if (!g.resources || typeof g.resources !== 'object') g.resources = {};
              for (const item of list) {
                const id = item && item.order_id != null ? String(item.order_id) : '';
                if (!id || g.gemOrders[id] != null) continue;
                g.gemOrders[id] = Date.now();
                g.resources.gems = Math.max(0, Math.floor(Number(g.resources.gems) || 0)) +
                  Math.max(0, Math.floor(Number(item.gems) || 0));
              }
              Cloud._lastPushed = '';
              if (Sky.State.changed) Sky.State.changed();
            }
            try { Sky.Bus.emit('cloud:credited', { gems: Cloud.credited }); } catch (e) { /* ignore */ }
          }
          return finish({ ok: true, rev: Cloud.rev, credited: Cloud.credited });
        }

        if (res.status === 409) {
          Cloud.conflict = true;
          Cloud._conflictReason = 'conflict';
          Cloud._lastError = 'conflict';
          Cloud.rev = Number(res.json && res.json.rev) || Cloud.rev;
          /* Не теряем ни отправленный снимок, ни более свежий локальный. */
          const latest = Cloud._dirty || Cloud.localRaw || rawNow;
          backupConflict(rawNow);
          if (latest && latest !== rawNow) backupConflict(latest);
          clearRetry();
          clearQueueTimer();
          try {
            Sky.Bus.emit('cloud:conflict', {
              rev: Cloud.rev, backedUp: true, backupKey: CONFLICT_KEY
            });
          } catch (e) { /* ignore */ }
          return finish({ ok: false, reason: 'conflict', rev: Cloud.rev });
        }

        if (res.status === 403) {
          /* Старый токен после ротации кода на другом устройстве: не
             затираем локальный прогресс и не долбим сервер повторами. */
          Cloud.enabled = false;
          Cloud.offline = false;
          Cloud._authBlocked = true;
          Cloud._lastError = (res.json && res.json.error) || 'unauthorized';
          clearRetry();
          clearQueueTimer();
          return finish({ ok: false, reason: Cloud._lastError, status: 403 });
        }

        if (res.status === 413) {
          Cloud.enabled = false;
          Cloud.offline = false;
          Cloud._lastError = 'too_large';
          clearRetry();
          if (window.console) console.warn('[cloud] сейв больше лимита сервера');
          return finish({ ok: false, reason: 'too_large' });
        }
        /* Сервер отклонил имя (занято/запрещено). При первом импорте
           локального сейва в новый аккаунт автоматически выдаём свободное
           «ИгрокXXXXXXXXXX» и повторяем — иначе игрок навсегда остаётся
           без облака. Для уже существующего аккаунта не переименовываем
           молча: показываем ошибку синхронизации. */
        if (res.status === 400 && res.json && typeof res.json.error === 'string' &&
            res.json.error.indexOf('name_') === 0) {
          if (Cloud._firstUpload && renames < 3) {
            const fresh = makeFreshPlayerName(save.name);
            const renamedRaw = fresh ? autoRenameImportedSave(save, fresh) : '';
            if (renamedRaw) {
              emitStatus();
              return send(renamedRaw, renames + 1);
            }
          }
          Cloud.offline = false;
          Cloud._lastError = res.json.error;
          clearRetry();
          clearQueueTimer();
          try { emitStatus(); } catch (e) { /* ignore */ }
          return finish({ ok: false, reason: res.json.error, status: 400 });
        }

        Cloud._lastError = res.status >= 500 ? 'server' : 'error';
        Cloud.offline = (typeof navigator !== 'undefined' && navigator.onLine === false);
        Cloud._scheduleRetry(rawNow);
        return finish({ ok: false, reason: 'error', status: res.status });
      }).catch(function () {
        Cloud.offline = true;
        Cloud._lastError = 'offline';
        Cloud._scheduleRetry(rawNow);
        return finish({ ok: false, reason: 'offline' });
      });
    };

    return send(raw, 0);
  };

  /* Retry не запоминает старый снимок: в момент срабатывания всегда берётся
     актуальный _dirty/localRaw (иначе терялись изменения после ошибки). */
  Cloud._scheduleRetry = function (raw, firstDelay) {
    if (Cloud._retry) return;
    if (!(raw || Cloud._dirty || Cloud.localRaw || Cloud._deferred)) return;
    const attempt = Cloud._retryAttempt || 0;
    const override = Number(firstDelay);
    const delay = (Number.isFinite(override) && override > 0)
      ? Math.max(1000, Math.min(override, RETRY_MAX_DELAY))
      : Math.min(RETRY_DELAY * Math.pow(2, attempt), RETRY_MAX_DELAY);
    Cloud._retryAttempt = attempt + 1;
    Cloud._retry = setTimeout(function () {
      Cloud._retry = 0;
      if (!Cloud.enabled) {
        if (Cloud._deferred) Cloud.flush();
        return;
      }
      const latest = Cloud._dirty || Cloud.localRaw;
      if (!latest) return;
      Cloud.flush();
    }, delay);
  };

  Cloud.queue = function (raw) {
    if (!raw) return;
    /* localRaw обновляем всегда: даже при отложенном подключении или
       выключенном облаке актуальный снимок будет отправлен позже. */
    Cloud.localRaw = raw;
    if (!Cloud.enabled) {
      if (Cloud._deferred) Cloud._scheduleRetry(raw, 8000);
      emitStatus();
      return;
    }
    if (!Cloud._timer) {
      const since = Cloud._lastPushAt ? Date.now() - Cloud._lastPushAt : PUSH_DELAY;
      const wait = Math.max(1000, PUSH_DELAY - since);
      Cloud._timer = setTimeout(function () {
        Cloud._timer = 0;
        Cloud.flush();
      }, wait);
    }
    emitStatus();
  };

  Cloud.flush = function () {
    clearQueueTimer();
    if (!Cloud.enabled) {
      if (Cloud._deferred) return Cloud.reconnect();
      return Promise.resolve({ ok: false });
    }
    const raw = Cloud._dirty || Cloud.localRaw;
    Cloud._dirty = null;
    if (!raw) return Promise.resolve({ ok: false });
    if (raw === Cloud._lastPushed) {
      resetRetryBackoff();
      emitStatus();
      return Promise.resolve({ ok: true, skipped: true });
    }
    return Cloud.push(raw).then(function (res) {
      if (res && (res.ok || res.skipped)) resetRetryBackoff();
      return res;
    });
  };

  /* Конфликт: сервер новее. Сохраняем локальную копию в бэкап,
     помечаем «сервер главнее» и перезагружаемся в безопасный момент.
     При старте загрузится серверный сейв, локальная копия останется в
     CONFLICT_KEY (skyname_cloud_conflict_v1). В бою перезагрузка
     отложена до выхода из сцены battle — сессия не обрывается. */
  Cloud.resolveConflict = function () {
    if (Cloud._resolving) return;
    Cloud._resolving = true;
    const local = Cloud._dirty || Cloud.localRaw;
    /* Если локальный бэкап уже снят в noteServerWins/_pushNow, не затираем
       его только что подтянутым серверным сейвом. */
    const backupWasTaken = !!(Cloud._conflictLocalRaw &&
      readLS(CONFLICT_KEY) === Cloud._conflictLocalRaw);
    if (local && !backupWasTaken) backupConflict(local);
    Cloud._conflictLocalRaw = '';
    clearRetry();
    clearQueueTimer();
    Cloud._dirty = null;
    /* После конфликта сервер — источник истины: никакие фоновые записи не
       должны затереть его до перезагрузки. Локальный сейв остаётся в
       CONFLICT_KEY (и обновляется перед reload), а init после reload снова
       включит облако. */
    Cloud.enabled = false;
    writeLS(FORCE_SERVER_KEY, '1');
    markAutoPlayIfInGame();
    try {
      Sky.Bus.emit('cloud:conflict-resolved', {
        rev: Cloud.rev, backupKey: CONFLICT_KEY, backedUp: !!(local || backupWasTaken)
      });
    } catch (e) { /* ignore */ }
    if (Sky.UI && Sky.UI.toast) {
      Sky.UI.toast('Прогресс обновлён с другого устройства', 'bad', '#i-clock');
    }
    scheduleReload(700);
  };

  /* Код восстановления аккаунта: player + token в безопасном формате
     (не ссылка, без query). Только для web-режима. UI не трогаем —
     профиль вызывает эти функции сам. */
  function currentWebId() {
    if (isHex(Cloud.webId, 32)) return Cloud.webId;
    const stored = readLS(ID_KEY);
    return isHex(stored, 32) ? stored : '';
  }

  Cloud.exportRecovery = function () {
    if (Cloud.mode === 'vk' || Cloud.mode === 'tg') return null;
    const webId = currentWebId();
    if (Cloud.mode !== 'web' || !webId) {
      return { ok: false, error: 'web_only' };
    }
    const token = readLS(TOKEN_KEY);
    if (!isHex(token, 64)) return { ok: false, error: 'no_credentials' };
    const payload = JSON.stringify({
      v: 1,
      player: 'web:' + webId,
      token: token,
      at: Date.now()
    });
    return {
      ok: true,
      code: RECOVERY_PREFIX + b64urlEncode(payload),
      player: 'web:' + webId
    };
  };

  /* Флаг «игрок сохранил/подтвердил код восстановления». Привязан к
     webId, чтобы после смены аккаунта напоминание снова появилось. */
  Cloud.recoveryAcknowledged = function () {
    if (Cloud.mode === 'vk' || Cloud.mode === 'tg') return true;
    const webId = currentWebId();
    if (!webId) return false;
    return readLS(RECOVERY_ACK_KEY) === webId;
  };

  Cloud.ackRecovery = function () {
    const webId = currentWebId();
    if (webId) writeLS(RECOVERY_ACK_KEY, webId);
    else writeLS(RECOVERY_ACK_KEY, '1');
    return true;
  };

  /* Ротация кода восстановления: сервер меняет token_hash, старый код
     сразу перестаёт работать. Сейв и ревизия не меняются. */
  Cloud.rotateRecovery = function () {
    if (Cloud.mode === 'vk' || Cloud.mode === 'tg') return Promise.resolve({ ok: false, error: 'web_only' });
    const webId = currentWebId();
    if (Cloud.mode !== 'web' || !webId) {
      return Promise.resolve({ ok: false, error: 'web_only' });
    }
    const token = readLS(TOKEN_KEY);
    if (!isHex(token, 64)) return Promise.resolve({ ok: false, error: 'no_credentials' });
    const player = 'web:' + webId;
    return requestJson('/save/rotate', {
      method: 'POST',
      body: { player: player, token: token }
    }).then(function (res) {
      if (res.status === 200 && res.json && res.json.ok === true &&
          isHex(res.json.token, 64)) {
        writeLS(TOKEN_KEY, res.json.token);
        /* Новый код игрок ещё не сохранил — напоминание вернётся. */
        removeLS(RECOVERY_ACK_KEY);
        const exp = Cloud.exportRecovery();
        const recovery = (exp && exp.ok && exp.code) ? exp.code
          : (typeof res.json.recovery === 'string' ? res.json.recovery : '');
        emitStatus();
        return { ok: true, recovery: recovery, token: res.json.token, player: player };
      }
      if (res.status === 403) {
        const err = (res.json && res.json.error) || '';
        return {
          ok: false,
          error: err === 'token_mismatch' ? 'token_mismatch' : 'unauthorized',
          status: 403
        };
      }
      if (res.status === 400) {
        return { ok: false, error: (res.json && res.json.error) || 'bad_request' };
      }
      if (res.status === 404 || res.status === 405) {
        return { ok: false, error: 'not_supported' };
      }
      return { ok: false, error: 'server' };
    }).catch(function () {
      return { ok: false, error: 'offline', offline: true };
    });
  };

  function saveKeyName() {
    return (Sky.Config && Sky.Config.SAVE_KEY) || 'skyname_save_v1';
  }

  function readBackup() {
    const raw = readLS(BACKUP_KEY);
    if (!raw) return null;
    try {
      const b = JSON.parse(raw);
      return b && typeof b === 'object' && !Array.isArray(b) ? b : null;
    } catch (e) { return null; }
  }

  /* Есть ли резервная копия локального прогресса, снятая перед импортом. */
  Cloud.hasImportBackup = function () {
    const b = readBackup();
    return !!(b && typeof b.save === 'string' && b.save.length > 0);
  };

  /* Вернуть локальный прогресс, сохранённый перед импортом кода.
     Креды тоже возвращаем, если они были в бэкапе. */
  Cloud.restoreImportBackup = function () {
    const b = readBackup();
    if (!b || typeof b.save !== 'string' || !b.save) {
      return { ok: false, error: 'no_backup' };
    }
    const saveKey = saveKeyName();
    writeSaveLocal(saveKey, b.save);
    const player = String(b.player || '').toLowerCase();
    const token = String(b.token || '').toLowerCase();
    if (isHex(player, 32)) writeLS(ID_KEY, player); else removeLS(ID_KEY);
    if (isHex(token, 64)) writeLS(TOKEN_KEY, token); else removeLS(TOKEN_KEY);
    removeLS(META_KEY);
    removeLS(CONFLICT_KEY);
    removeLS(FORCE_SERVER_KEY);
    removeLS(RECOVERY_ACK_KEY);
    Cloud.localRaw = b.save;
    Cloud._dirty = null;
    Cloud._lastPushed = '';
    Cloud._lastPushAt = 0;
    Cloud._lastError = '';
    Cloud.offline = false;
    resetRetryBackoff();
    clearQueueTimer();
    setDeferred(false);
    removeLS(BACKUP_KEY);
    emitStatus();
    scheduleReload(400);
    return { ok: true, reload: true };
  };

  function backupBeforeImport() {
    const saveKey = saveKeyName();
    const oldSave = readLS(saveKey) || (typeof Cloud.localRaw === 'string' ? Cloud.localRaw : '');
    const oldPlayer = readLS(ID_KEY);
    const oldToken = readLS(TOKEN_KEY);
    if (!oldSave && !oldPlayer && !oldToken) return false;
    const nextRaw = JSON.stringify({
      v: 1,
      save: oldSave || '',
      player: isHex(oldPlayer, 32) ? oldPlayer : '',
      token: isHex(oldToken, 64) ? oldToken : '',
      at: Date.now()
    });
    const prevBackup = readLS(BACKUP_KEY);
    if (prevBackup && prevBackup !== nextRaw) writeLS(BACKUP_PREV_KEY, prevBackup);
    writeLS(BACKUP_KEY, nextRaw);
    return true;
  }

  function verifyRecoveryCredentials(player, token) {
    return requestJson('/save/verify', {
      method: 'POST',
      body: { player: 'web:' + player, token: token }
    }).then(function (res) {
      if (res.status === 200 && res.json && res.json.ok === true) {
        return { ok: true };
      }
      if (res.status === 400 || res.status === 403 || res.status === 404) {
        return { ok: false, error: 'unauthorized' };
      }
      return { ok: false, error: 'server' };
    }).catch(function () {
      return { ok: false, error: 'offline' };
    });
  }

  /* Импорт кода восстановления: формат → серверная проверка /save/verify →
     бэкап текущего сейва → localStorage → reload. До успешной проверки
     локальные ключи и сейв не меняются. Возвращает Promise. */
  Cloud.importRecovery = function (code) {
    const text = String(code == null ? '' : code).replace(/\s+/g, '');
    if (text.indexOf(RECOVERY_PREFIX) !== 0) {
      return Promise.resolve({ ok: false, error: 'bad_format' });
    }
    let data;
    try {
      data = JSON.parse(b64urlDecode(text.slice(RECOVERY_PREFIX.length)));
    } catch (e) {
      return Promise.resolve({ ok: false, error: 'bad_format' });
    }
    const player = String(data && data.player || '').replace(/^web:/, '').toLowerCase();
    const token = String(data && data.token || '').toLowerCase();
    if (!isHex(player, 32) || !isHex(token, 64)) {
      return Promise.resolve({ ok: false, error: 'bad_code' });
    }

    return verifyRecoveryCredentials(player, token).then(function (check) {
      if (!check.ok) return check;

      /* Текущий локальный прогресс сохраняем в бэкап: его можно вернуть
         кнопкой в профиле, если перенесли не тот аккаунт. */
      backupBeforeImport();
      writeLS(ID_KEY, player);
      writeLS(TOKEN_KEY, token);
      removeLS(META_KEY);
      removeLS(CONFLICT_KEY);
      removeLS(FORCE_SERVER_KEY);
      removeLS(RECOVERY_ACK_KEY);
      /* Локальный сейв мог принадлежать другому аккаунту: при следующем
         resolveWebId() он бы перебил импортированный playerId и облако
         отключилось бы с 403. Чистим сейв (он уже в бэкапе) и очередь
         отправки — после reload серверный сейв импортированного игрока
         станет источником истины. */
      removeLS(saveKeyName());
      try {
        const SS = Sky.SaveStore;
        if (SS && typeof SS.removeFallback === 'function') {
          const p = SS.removeFallback(saveKeyName());
          if (p && typeof p.catch === 'function') p.catch(function () {});
        }
      } catch (e) { /* ignore */ }
      Cloud.localRaw = null;
      Cloud._dirty = null;
      Cloud._lastPushed = '';
      Cloud._lastPushAt = 0;
      resetRetryBackoff();
      clearQueueTimer();
      setDeferred(false);
      Cloud._connecting = false;
      Cloud._gen = (Cloud._gen || 0) + 1;
      try { if (Cloud._initAbort) Cloud._initAbort.abort(); } catch (e) { /* ignore */ }
      Cloud._initAbort = null;
      Cloud._reconnectPromise = null;
      Cloud.mode = 'web';
      Cloud.webId = player;
      Cloud.playerKey = 'web:' + player;
      Cloud.enabled = true;
      Cloud.rev = 0;
      Cloud.updatedAt = null;
      Cloud.serverActivityAt = null;
      Cloud.returnMeta = null;
      Cloud.save = null;
      Cloud._lastError = '';
      Cloud.offline = false;
      emitStatus();
      scheduleReload(400);
      return { ok: true, player: 'web:' + player, reload: true };
    });
  };

  Cloud._bind = function () {
    if (Cloud._bound) return;
    Cloud._bound = true;
    initChannel();
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        Cloud.flush();
      } else if (Cloud._deferred) {
        /* Вернулись на вкладку после таймаута/офлайна — пробуем подключиться. */
        Cloud.flush();
      }
    });
    window.addEventListener('pagehide', function () {
      if (!Cloud.enabled) return;
      const raw = Cloud._dirty || Cloud.localRaw;
      if (!raw) return;
      if (raw === Cloud._lastPushed) return;
      try {
        if (navigator.sendBeacon) {
          const body = { rev: Cloud.rev, save: parseSave(raw) };
          if (Cloud.mode === 'tg') body.tg = { initData: tgInitData() };
          else if (Cloud.mode === 'vk') body.vk = vkParams();
          else { body.player = Cloud.playerKey; body.token = readLS(TOKEN_KEY); }
          const sent = navigator.sendBeacon(baseUrl() + '/save/put',
            new Blob([JSON.stringify(body)], { type: 'application/json' }));
          if (sent) return;
        }
      } catch (e) { /* ignore */ }
      Cloud.flush();
    });
    window.addEventListener('beforeunload', function (ev) {
      /* Предупреждаем только на сайте и только при неотправленных
         изменениях: потеря базы при закрытии вкладки офлайн. */
      if (Cloud.mode !== 'web') return;
      if (Cloud._noServer || Cloud._authBlocked) return;
      if (!Cloud.hasUnsynced()) return;
      try {
        ev.preventDefault();
        ev.returnValue = '';
        return '';
      } catch (e) { /* ignore */ }
    });
    window.addEventListener('offline', function () {
      Cloud.offline = true;
      Cloud._lastError = 'offline';
      emitStatus();
    });
    window.addEventListener('online', function () {
      Cloud.offline = false;
      if (Cloud._lastError === 'offline') Cloud._lastError = '';
      if (Cloud.enabled || Cloud._deferred) Cloud.flush();
      emitStatus();
    });
    /* Возврат в WebView/на вкладку после переключения VPN или из фона. */
    const resume = function () {
      if (Cloud._deferred && !(typeof document !== 'undefined' && document.hidden)) {
        Cloud.flush();
      }
    };
    window.addEventListener('pageshow', resume);
    window.addEventListener('focus', resume);
  };

  /* Авторизация для серверных ПвП-маршрутов: те же данные, что уходят
     в /save/*. Возвращает null, если облако выключено/не авторизовано. */
  Cloud.authPayload = function () {
    if (!Cloud.enabled) return null;
    if (Cloud.mode === 'tg') {
      const raw = tgInitData();
      if (!raw) return null;
      return { tg: { initData: raw } };
    }
    if (Cloud.mode === 'vk') {
      const vk = vkParams();
      if (!vk.vk_user_id || !vk.sign) return null;
      return { vk: vk };
    }
    if (!Cloud.playerKey || Cloud.playerKey.indexOf('web:') !== 0) return null;
    const token = readLS(TOKEN_KEY);
    if (!isHex(token, 64)) return null;
    return { player: Cloud.playerKey, token: token };
  };

  /* Удаление облачных данных по требованию игрока (правила ВК 1.1.10). */
  Cloud.deleteAll = function () {
    if (!Cloud.playerKey) return Promise.resolve({ ok: true, local: true });
    const body = Cloud.mode === 'tg'
      ? { tg: { initData: tgInitData() } }
      : (Cloud.mode === 'vk'
        ? { vk: vkParams() }
        : { player: Cloud.playerKey, token: readLS(TOKEN_KEY) });
    return requestJson('/save/delete', { method: 'POST', body: body }).then(function (res) {
      if (res.status === 200 && res.json && res.json.ok === true) {
        removeLS(META_KEY);
        removeLS(CONFLICT_KEY);
        removeLS(CONFLICT_PREV_KEY);
        removeLS(CONFLICT_ARCHIVE_KEY);
        removeLS(FORCE_SERVER_KEY);
        removeLS(RECOVERY_ACK_KEY);
        removeLS(TOKEN_KEY);
        removeLS(ID_KEY);
        removeLS(saveKeyName());
        try {
          const SS = Sky.SaveStore;
          if (SS && typeof SS.removeFallback === 'function') {
            const p = SS.removeFallback(saveKeyName());
            if (p && typeof p.catch === 'function') p.catch(function () {});
          }
        } catch (e) { /* ignore */ }
        resetRetryBackoff();
        clearQueueTimer();
        setDeferred(false);
        Cloud.save = null;
        Cloud.rev = 0;
        Cloud.enabled = false;
        Cloud._lastError = '';
        Cloud.offline = false;
        emitStatus();
        return { ok: true };
      }
      return { ok: false, status: res.status, error: (res.json && res.json.error) || 'error' };
    }).catch(function () {
      return { ok: false, error: 'offline' };
    });
  };

  /* ---------- безопасное применение серверного сейва ---------- */

  function isFortressType(t) { return t === 'sky_fortress' || t === 'clan_castle'; }
  function stripFortressFields(b) {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return b;
    if (!isFortressType(b.type)) return b;
    const out = {};
    Object.keys(b).forEach(function (k) {
      if (k !== 'spoils' && k !== 'garrison') out[k] = b[k];
    });
    return out;
  }
  function cloneValue(v) {
    if (v === undefined) return undefined;
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function fortressBuildingKey(b, idx) {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
    const uid = b.uid != null ? String(b.uid) : '';
    return (uid ? 'u:' + uid : 'i:' + idx) + '|' + String(b.type || '');
  }
  /* Различия buildings допустимы только в spoils/garrison зданий крепости.
     Возвращает список обновлений (с индексами локальных зданий) или null. */
  function fortressBuildingsPlan(localList, serverList) {
    if (!Array.isArray(localList) || !Array.isArray(serverList)) return null;
    if (localList.length !== serverList.length) return null;
    const localByKey = {};
    for (let i = 0; i < localList.length; i++) {
      const b = localList[i];
      if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
      const k = fortressBuildingKey(b, i);
      if (!k || Object.prototype.hasOwnProperty.call(localByKey, k)) return null;
      localByKey[k] = { b: b, idx: i };
    }
    const updates = [];
    const seen = {};
    for (let i = 0; i < serverList.length; i++) {
      const sb = serverList[i];
      if (!sb || typeof sb !== 'object' || Array.isArray(sb)) return null;
      const k = fortressBuildingKey(sb, i);
      if (!k || seen[k] || !localByKey[k]) return null;
      seen[k] = 1;
      const lb = localByKey[k].b;
      let same = false;
      try {
        same = canonicalSave(stripFortressFields(lb), null, false) ===
          canonicalSave(stripFortressFields(sb), null, false);
      } catch (e) { same = false; }
      if (!same) return null;
      if (isFortressType(sb.type)) {
        updates.push({ idx: localByKey[k].idx, key: k, type: sb.type, uid: sb.uid, server: sb });
      }
    }
    return updates;
  }
  function copyFortressFields(dst, src) {
    if (!dst || typeof dst !== 'object') return false;
    let changed = false;
    for (const field of ['spoils', 'garrison']) {
      const hasSrc = src && typeof src === 'object' &&
        Object.prototype.hasOwnProperty.call(src, field);
      if (hasSrc) {
        const before = dst[field] === undefined ? undefined : canonicalSave(dst[field], null, false);
        const after = canonicalSave(src[field], null, false);
        if (before !== after) {
          dst[field] = cloneValue(src[field]);
          changed = true;
        }
      } else if (Object.prototype.hasOwnProperty.call(dst, field)) {
        delete dst[field];
        changed = true;
      }
    }
    return changed;
  }
  function planGameFortressUpdates(updates) {
    const S = Sky.State;
    const g = S && S.game;
    if (!g || !Array.isArray(g.buildings)) return { ok: true, targets: [] };
    const targets = [];
    for (const u of updates) {
      let found = -1;
      for (let i = 0; i < g.buildings.length; i++) {
        const gb = g.buildings[i];
        if (!gb || typeof gb !== 'object') continue;
        if (String(gb.type || '') !== String(u.type || '')) continue;
        if (u.uid != null && String(gb.uid) === String(u.uid)) { found = i; break; }
        if (u.uid == null && i === u.idx) { found = i; break; }
      }
      if (found < 0) return { ok: false };
      targets.push({ gb: g.buildings[found], server: u.server });
    }
    return { ok: true, targets: targets };
  }
  function notifyGameChanged() {
    let called = false;
    try {
      const S = Sky.State;
      if (S && typeof S.changed === 'function') { S.changed(); called = true; }
    } catch (e) { /* ignore */ }
    if (!called) {
      try { if (Sky.Bus && typeof Sky.Bus.emit === 'function') Sky.Bus.emit('game:changed'); } catch (e) { /* ignore */ }
    }
  }
  function applyServerResourcesToGame(resources) {
    let appliedGame = false;
    try {
      const Eco = Sky.Economy;
      if (Eco && typeof Eco.applyServerSave === 'function') {
        appliedGame = Eco.applyServerSave({ resources: resources }) !== false;
      }
    } catch (e) { appliedGame = false; }
    if (!appliedGame) {
      try {
        const S = Sky.State;
        const g = S && S.game;
        if (g) {
          if (!g.resources || typeof g.resources !== 'object') g.resources = {};
          let changed = false;
          for (const cur of ['gold', 'elixir', 'dark', 'gems']) {
            if (!Object.prototype.hasOwnProperty.call(resources, cur)) continue;
            const v = Math.max(0, Math.floor(Number(resources[cur]) || 0));
            if (Number(g.resources[cur]) !== v) { g.resources[cur] = v; changed = true; }
          }
          if (changed && typeof S.changed === 'function') S.changed();
        }
      } catch (e) { /* ignore */ }
    }
    return appliedGame;
  }

  /* Безопасное применение серверного сейва, который отличается от локального
     только ресурсами и/или spoils/garrison Небесной крепости. Вызывается
     кланом после сверки /clan/state с /save/get. При расхождении других
     полей возвращает conflict, чтобы сработал штатный бэкап/перезагрузка. */
  Cloud.applyServerSync = function (input) {
    const i = input || {};
    const serverSave = i.save && typeof i.save === 'object' && !Array.isArray(i.save) ? i.save : null;
    const rev = Math.max(0, Math.floor(Number(i.rev) || 0));
    if (!serverSave || !rev) return { ok: false, reason: 'bad_payload' };
    if (rev <= (Number(Cloud.rev) || 0)) return { ok: false, reason: 'not_newer' };
    if (Cloud.hasUnsynced() || Cloud._dirty || (Number(Cloud._saving) || 0) > 0) {
      return { ok: false, reason: 'unsynced' };
    }
    const localRaw = Cloud.localRaw || '';
    const local = parseSave(localRaw);
    if (!local) return { ok: false, reason: 'no_local' };
    const skipTop = { lastSeen: true, offlineSummary: true };
    const keys = {};
    Object.keys(local).forEach(function (k) { if (!skipTop[k]) keys[k] = 1; });
    Object.keys(serverSave).forEach(function (k) { if (!skipTop[k]) keys[k] = 1; });
    const diff = [];
    for (const k of Object.keys(keys)) {
      let same = false;
      try {
        same = canonicalSave(local[k], null, false) === canonicalSave(serverSave[k], null, false);
      } catch (e) { same = false; }
      if (!same) diff.push(k);
    }
    if (!diff.length) {
      Cloud.rev = rev;
      Cloud.updatedAt = i.updated_at || Cloud.updatedAt || null;
      Cloud._lastError = '';
      Cloud.offline = false;
      Cloud._lastSyncAt = Date.now();
      Cloud._lastPushed = localRaw;
      Cloud.save = local;
      metaWrite(rev, Cloud.updatedAt);
      emitStatus();
      return { ok: true, applied: false };
    }
    if (diff.length === 1 && diff[0] === 'resources' &&
        serverSave.resources && typeof serverSave.resources === 'object' &&
        !Array.isArray(serverSave.resources)) {
      applyServerResourcesToGame(serverSave.resources);
      const merged = Object.assign({}, local, { resources: serverSave.resources });
      let mergedRaw = '';
      try { mergedRaw = JSON.stringify(merged); } catch (e) { return { ok: false, reason: 'bad_payload' }; }
      Cloud.save = merged;
      Cloud.localRaw = mergedRaw;
      Cloud._lastPushed = mergedRaw;
      Cloud._dirty = null;
      Cloud._lastPushAt = Date.now();
      Cloud.rev = rev;
      Cloud.updatedAt = i.updated_at || Cloud.updatedAt || null;
      Cloud._lastError = '';
      Cloud.offline = false;
      Cloud._lastSyncAt = Date.now();
      try { writeSaveLocal(saveKeyName(), mergedRaw); } catch (e) { /* ignore */ }
      metaWrite(rev, Cloud.updatedAt);
      announceRev();
      emitStatus();
      return { ok: true, applied: true };
    }
    const hasResources = diff.indexOf('resources') >= 0;
    const hasBuildings = diff.indexOf('buildings') >= 0;
    const allowed = diff.every(function (k) { return k === 'resources' || k === 'buildings'; });
    if (!allowed) return { ok: false, conflict: true, diff: diff };
    if (hasResources && (!serverSave.resources || typeof serverSave.resources !== 'object' ||
        Array.isArray(serverSave.resources))) {
      return { ok: false, conflict: true, diff: diff };
    }
    if (!hasBuildings) return { ok: false, conflict: true, diff: diff };
    const updates = fortressBuildingsPlan(local.buildings, serverSave.buildings);
    if (!updates) return { ok: false, conflict: true, diff: diff };
    const plan = planGameFortressUpdates(updates);
    if (!plan.ok) return { ok: false, conflict: true, diff: diff };
    let gameChanged = false;
    if (hasResources) {
      try { applyServerResourcesToGame(serverSave.resources); } catch (e) { /* ignore */ }
    }
    for (const t of plan.targets) {
      if (copyFortressFields(t.gb, t.server)) gameChanged = true;
    }
    if (gameChanged) notifyGameChanged();
    const merged = Object.assign({}, local);
    if (hasResources) merged.resources = cloneValue(serverSave.resources);
    const mb = local.buildings.map(function (b) { return Object.assign({}, b); });
    for (const u of updates) {
      if (mb[u.idx]) copyFortressFields(mb[u.idx], u.server);
    }
    merged.buildings = mb;
    let mergedRaw = '';
    try { mergedRaw = JSON.stringify(merged); } catch (e) { return { ok: false, reason: 'bad_payload' }; }
    Cloud.save = merged;
    Cloud.localRaw = mergedRaw;
    Cloud._lastPushed = mergedRaw;
    Cloud._dirty = null;
    Cloud._lastPushAt = Date.now();
    Cloud.rev = rev;
    Cloud.updatedAt = i.updated_at || Cloud.updatedAt || null;
    Cloud._lastError = '';
    Cloud.offline = false;
    Cloud._lastSyncAt = Date.now();
    try { writeSaveLocal(saveKeyName(), mergedRaw); } catch (e) { /* ignore */ }
    metaWrite(rev, Cloud.updatedAt);
    announceRev();
    emitStatus();
    return { ok: true, applied: true };
  };

  /* Внутренние помощники для тестов сохранности локальных бэкапов. */
  Cloud._backupConflict = backupConflict;
  Cloud._pushConflictArchive = pushConflictArchive;
  Cloud._trimConflictArchive = trimConflictArchive;

  /* Ответ на cloud:conflict в main.js. */
  if (Sky.Bus && Sky.Bus.on) {
    Sky.Bus.on('cloud:conflict', function () {
      Cloud.resolveConflict();
    });
  }
})();
