/* SkyNew — клиент кланов: состояние, API, чат, рейтинг, сезонные войны.
 *
 * Сервер — источник истины. Все запросы авторизуются тем же
 * Cloud.authPayload(), что /save/* и /pvp/* (токен/подпись только в теле POST).
 * В памяти хранится последнее состояние для UI; локально в сейв не пишется.
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const Clan = root.Sky.Clan = root.Sky.Clan || {};

  const FETCH_TIMEOUT = 8000;
  const OUTBOX_KEY = 'skyname_clan_war_outbox_v1';
  const OUTBOX_MAX = 10;
  const LAST_WAR_SEEN_PREFIX = 'skyname_clan_last_war_seen_v1:';
  const META_KEY = 'skyname_cloud_meta_v1';
  const RATING_TTL = 15000;
  const MAX_WAR_ROSTER = 20;
  const MAX_MEMBERS = 100;
  const SEASON_DAYS = 10;
  const CREATE_TH = 4;
  const CREATE_GEMS = 50;
  const WAR_ATTACKS_PER_DAY = 5;
  const WAR_WIN_GEMS = 25;

  let data = null;
  let loaded = false;
  let loading = false;
  let error = '';
  let searchCache = null;
  let ratingCache = null;
  let ratingInflight = null;
  let ratingAt = 0;
  let lastRefreshAt = 0;
  let inflight = null;
  let outboxBusy = false;
  let bound = false;
  let serverOffset = 0;
  let refreshGen = 0;
  let outboxGen = 0;

  function sky() { return root.Sky || {}; }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function toInt(v, dflt) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.floor(n) : (dflt || 0);
  }
  function safeNonNeg(v) { return Math.max(0, toInt(v, 0)); }

  function currentPlayerKey() {
    const C = sky().Cloud;
    return C && C.playerKey ? String(C.playerKey) : '';
  }

  function baseUrl() {
    const cfg = (sky().Config && sky().Config.PAYMENTS) || {};
    const url = cfg.url ? String(cfg.url).replace(/\/+$/, '') : '';
    if (url) return url;
    try { return (root.location && root.location.origin) ? String(root.location.origin) : ''; }
    catch (e) { return ''; }
  }

  function authPayload() {
    try {
      const C = sky().Cloud;
      if (C && typeof C.authPayload === 'function') {
        const a = C.authPayload();
        if (isObj(a) && (a.player || a.vk || a.tg)) return a;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function request(path, opts) {
    const o = opts || {};
    const base = baseUrl();
    if (typeof fetch !== 'function' || !base) {
      return Promise.resolve({ status: 0, json: { ok: false, error: 'offline' }, offline: true });
    }
    const init = {
      method: o.method || 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: {}
    };
    if (o.method !== 'GET') {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(o.body || {});
    }
    let timer = null;
    let timedOut = false;
    try {
      if (typeof AbortController === 'function') {
        const ctrl = new AbortController();
        init.signal = ctrl.signal;
        timer = setTimeout(function () { timedOut = true; try { ctrl.abort(); } catch (e) { /* ignore */ } }, FETCH_TIMEOUT);
      }
    } catch (e) { /* ignore */ }
    return fetch(base + path, init).then(function (res) {
      if (timer) { try { clearTimeout(timer); } catch (e) { /* ignore */ } }
      return res.json().catch(function () { return {}; }).then(function (json) {
        return { status: Number(res && res.status) || 0, json: isObj(json) ? json : {}, offline: false };
      });
    }, function () {
      if (timer) { try { clearTimeout(timer); } catch (e) { /* ignore */ } }
      return {
        status: 0,
        json: { ok: false, error: timedOut ? 'timeout' : 'offline' },
        offline: true,
        timedOut: timedOut
      };
    });
  }

  function postClan(pathname, body) {
    const auth = authPayload();
    if (!auth) {
      return Promise.resolve({
        ok: false, error: 'unauthorized', status: 0,
        offline: false, authError: true, retryable: true
      });
    }
    return request('/clan/' + pathname, {
      method: 'POST',
      body: Object.assign({}, auth, body || {})
    }).then(function (res) {
      const j = res.json || {};
      const out = Object.assign({}, j);
      if (out.ok !== true) {
        if (!out.error) {
          out.error = res.timedOut ? 'timeout' : (res.status === 0 ? 'offline' : ('http_' + res.status));
        }
      }
      out.status = res.status;
      out.timedOut = !!res.timedOut;
      out.offline = res.status === 0 || !!res.timedOut || (!!res.offline && res.status === 0);
      out.retryable = out.offline || res.status >= 500 ||
        out.error === 'unauthorized' || out.error === 'bad_auth' || out.error === 'not_configured';
      return out;
    }, function () {
      return {
        ok: false, error: 'offline', status: 0, offline: true, retryable: true
      };
    });
  }

  function emitChanged() {
    try {
      const Bus = sky().Bus;
      if (Bus && typeof Bus.emit === 'function') {
        Bus.emit('clan:changed', { loaded: loaded, inClan: !!(data && data.clan) });
      }
    } catch (e) { /* ignore */ }
  }

  function toast(text, kind, ic) {
    try {
      if (sky().UI && typeof sky().UI.toast === 'function') sky().UI.toast(text, kind || 'bad', ic || '#i-x');
    } catch (e) { /* ignore */ }
  }

  /* ---------- безопасная синхронизация ресурсов и крепости из /clan/state ---------- */

  function canonValue(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) {
      const parts = [];
      for (let i = 0; i < v.length; i++) parts.push(canonValue(v[i]));
      return '[' + parts.join(',') + ']';
    }
    const keys = Object.keys(v).sort();
    const parts = [];
    for (let i = 0; i < keys.length; i++) {
      parts.push(JSON.stringify(keys[i]) + ':' + canonValue(v[keys[i]]));
    }
    return '{' + parts.join(',') + '}';
  }
  function cloneJson(v) {
    if (v === undefined) return undefined;
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  const FORTRESS_TYPES = { sky_fortress: 1, clan_castle: 1 };
  function isFortressType(t) { return !!FORTRESS_TYPES[String(t || '')]; }
  function stripFortressFields(b) {
    if (!isObj(b)) return b;
    if (!isFortressType(b.type)) return b;
    const out = {};
    for (const k of Object.keys(b)) {
      if (k === 'spoils' || k === 'garrison') continue;
      out[k] = b[k];
    }
    return out;
  }
  function buildingKey(b, idx) {
    if (!isObj(b)) return null;
    const uid = b.uid != null ? String(b.uid) : '';
    return (uid ? 'u:' + uid : 'i:' + idx) + '|' + String(b.type || '');
  }
  /* Проверяет, что различия buildings сводятся только к spoils/garrison
     зданий крепости. Возвращает список обновлений или null (конфликт). */
  function fortressBuildingsPlan(localList, serverList) {
    if (!Array.isArray(localList) || !Array.isArray(serverList)) return null;
    if (localList.length !== serverList.length) return null;
    const localByKey = {};
    for (let i = 0; i < localList.length; i++) {
      const b = localList[i];
      if (!isObj(b)) return null;
      const k = buildingKey(b, i);
      if (!k || Object.prototype.hasOwnProperty.call(localByKey, k)) return null;
      localByKey[k] = { b: b, idx: i };
    }
    const updates = [];
    const seen = {};
    for (let i = 0; i < serverList.length; i++) {
      const sb = serverList[i];
      if (!isObj(sb)) return null;
      const k = buildingKey(sb, i);
      if (!k || seen[k] || !localByKey[k]) return null;
      seen[k] = 1;
      const lb = localByKey[k].b;
      let same = false;
      try { same = canonValue(stripFortressFields(lb)) === canonValue(stripFortressFields(sb)); }
      catch (e) { same = false; }
      if (!same) return null;
      if (isFortressType(sb.type)) {
        updates.push({ idx: localByKey[k].idx, key: k, type: sb.type, uid: sb.uid, server: sb, local: lb });
      }
    }
    return updates;
  }
  function copyFortressFields(dst, src) {
    if (!isObj(dst)) return false;
    let changed = false;
    for (const field of ['spoils', 'garrison']) {
      const hasSrc = isObj(src) && Object.prototype.hasOwnProperty.call(src, field);
      if (hasSrc) {
        const before = dst[field] === undefined ? undefined : canonValue(dst[field]);
        const after = canonValue(src[field]);
        if (before !== after) {
          dst[field] = cloneJson(src[field]);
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
    const S = sky().State;
    const g = S && S.game;
    if (!g || !Array.isArray(g.buildings)) return { ok: true, targets: [] };
    const targets = [];
    for (const u of updates) {
      let found = -1;
      for (let i = 0; i < g.buildings.length; i++) {
        const gb = g.buildings[i];
        if (!isObj(gb)) continue;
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
    const S = sky().State;
    let called = false;
    try {
      if (S && typeof S.changed === 'function') { S.changed(); called = true; }
    } catch (e) { /* ignore */ }
    if (!called) {
      try {
        const Bus = sky().Bus;
        if (Bus && typeof Bus.emit === 'function') Bus.emit('game:changed');
      } catch (e) { /* ignore */ }
    }
  }

  function applyResourcesToGame(resources, skipNotify) {
    if (!isObj(resources)) return false;
    const S = sky().State;
    const g = S && S.game;
    if (!g) return false;
    if (!isObj(g.resources)) g.resources = {};
    let changed = false;
    for (const cur of ['gold', 'elixir', 'dark', 'gems']) {
      if (!Object.prototype.hasOwnProperty.call(resources, cur)) continue;
      const v = safeNonNeg(resources[cur]);
      if (Number(g.resources[cur]) !== v) { g.resources[cur] = v; changed = true; }
    }
    if (changed && !skipNotify) notifyGameChanged();
    return changed;
  }

  function fetchServerSave() {
    const auth = authPayload();
    if (!auth) return Promise.resolve(null);
    return request('/save/get', { method: 'POST', body: auth }).then(function (res) {
      if (!res || res.status !== 200 || !res.json || res.json.ok !== true) return null;
      const save = res.json.save;
      const rev = safeNonNeg(res.json.rev);
      if (!isObj(save) || !(rev > 0)) return null;
      return { ok: true, save: save, rev: rev, updatedAt: res.json.updated_at || null };
    }, function () { return null; });
  }

  function diffSaveKeys(a, b) {
    const skip = { lastSeen: true, offlineSummary: true };
    const keys = {};
    if (isObj(a)) Object.keys(a).forEach(function (k) { if (!skip[k]) keys[k] = 1; });
    if (isObj(b)) Object.keys(b).forEach(function (k) { if (!skip[k]) keys[k] = 1; });
    const out = [];
    for (const k of Object.keys(keys)) {
      const av = isObj(a) ? a[k] : undefined;
      const bv = isObj(b) ? b[k] : undefined;
      let same = false;
      try { same = canonValue(av) === canonValue(bv); } catch (e) { same = false; }
      if (!same) out.push(k);
    }
    return out;
  }

  function writeMetaRev(rev, updatedAt, playerKey) {
    try {
      if (!root.localStorage) return;
      root.localStorage.setItem(META_KEY, JSON.stringify({
        playerKey: playerKey || currentPlayerKey(),
        rev: rev,
        updated_at: updatedAt || null,
        syncedAt: Date.now()
      }));
    } catch (e) { /* ignore */ }
  }

  /* Безопасное применение ответа /save/get без метода Cloud.applyServerSync
     (минимальные моки/старые сборки). */
  function applyServerSaveSafe(Cloud, serverRes, cloudRev) {
    const localRaw = typeof Cloud.localRaw === 'string' ? Cloud.localRaw : '';
    let local = null;
    try { local = localRaw ? JSON.parse(localRaw) : null; } catch (e) { local = null; }
    if (!isObj(local) || !isObj(serverRes.save)) return { ok: false, reason: 'no_local' };
    const serverSave = serverRes.save;
    const diff = diffSaveKeys(local, serverSave);
    if (!diff.length) {
      Cloud.rev = cloudRev;
      Cloud.updatedAt = serverRes.updatedAt || Cloud.updatedAt || null;
      Cloud._lastError = '';
      Cloud.offline = false;
      writeMetaRev(cloudRev, Cloud.updatedAt, Cloud.playerKey);
      return { ok: true, applied: false };
    }
    const hasResources = diff.indexOf('resources') >= 0;
    const hasBuildings = diff.indexOf('buildings') >= 0;
    const allowed = diff.every(function (k) { return k === 'resources' || k === 'buildings'; });
    if (!allowed) return { ok: false, conflict: true, diff: diff };
    if (hasResources && !isObj(serverSave.resources)) {
      return { ok: false, conflict: true, diff: diff };
    }
    let updates = null;
    let plan = { ok: true, targets: [] };
    if (hasBuildings) {
      updates = fortressBuildingsPlan(local.buildings, serverSave.buildings);
      if (!updates) return { ok: false, conflict: true, diff: diff };
      plan = planGameFortressUpdates(updates);
      if (!plan.ok) return { ok: false, conflict: true, diff: diff };
    }
    let gameChanged = false;
    if (hasResources) {
      if (applyResourcesToGame(serverSave.resources, true)) gameChanged = true;
    }
    if (hasBuildings) {
      for (const t of plan.targets) {
        if (copyFortressFields(t.gb, t.server)) gameChanged = true;
      }
    }
    if (gameChanged) notifyGameChanged();
    const merged = Object.assign({}, local);
    if (hasResources) merged.resources = cloneJson(serverSave.resources);
    if (hasBuildings) {
      const mb = local.buildings.map(function (b) { return Object.assign({}, b); });
      for (const u of updates) {
        if (mb[u.idx]) copyFortressFields(mb[u.idx], u.server);
      }
      merged.buildings = mb;
    }
    let raw = '';
    try { raw = JSON.stringify(merged); } catch (e) { return { ok: false, reason: 'bad_payload' }; }
    Cloud.localRaw = raw;
    Cloud._lastPushed = raw;
    Cloud._dirty = null;
    Cloud.save = merged;
    Cloud.rev = cloudRev;
    Cloud.updatedAt = serverRes.updatedAt || Cloud.updatedAt || null;
    Cloud._lastError = '';
    Cloud.offline = false;
    writeMetaRev(cloudRev, Cloud.updatedAt, Cloud.playerKey);
    try {
      const key = (sky().Config && sky().Config.SAVE_KEY) || 'skyname_save_v1';
      if (root.localStorage) root.localStorage.setItem(key, raw);
    } catch (e) { /* ignore */ }
    try { if (typeof Cloud._emitStatus === 'function') Cloud._emitStatus(); } catch (e) { /* ignore */ }
    return { ok: true, applied: true };
  }

  function syncCloud(s) {
    if (!isObj(s)) return;
    try {
      const Cloud = sky().Cloud;
      if (!Cloud) return;
      const cloudRev = safeNonNeg(s.cloudRev);
      if (!(cloudRev > 0)) return;
      const currentRev = safeNonNeg(Cloud.rev);
      const hasTracking = typeof Cloud.hasUnsynced === 'function' ||
        Object.prototype.hasOwnProperty.call(Cloud, 'localRaw') ||
        typeof Cloud.applyServerSync === 'function';

      /* Совместимость с минимальными моками Cloud в старых тестах. */
      if (!hasTracking) {
        if (cloudRev > currentRev) {
          Cloud.rev = cloudRev;
          Cloud._lastError = '';
          Cloud.offline = false;
        }
        applyResourcesToGame(s.resources);
        return;
      }

      const isUnsynced = function () {
        return (typeof Cloud.hasUnsynced === 'function' && Cloud.hasUnsynced()) ||
          !!Cloud._dirty || (Number(Cloud._saving) || 0) > 0;
      };

      if (isUnsynced()) return;

      if (cloudRev > currentRev) {
        const finishApply = function (serverRes) {
          if (!serverRes || !serverRes.ok) return;
          if (isUnsynced()) return;
          if (cloudRev <= safeNonNeg(Cloud.rev)) return;
          let applied;
          if (typeof Cloud.applyServerSync === 'function') {
            try {
              applied = Cloud.applyServerSync({
                save: serverRes.save,
                rev: Math.max(cloudRev, serverRes.rev || 0),
                updated_at: serverRes.updatedAt
              });
            } catch (e) { applied = { ok: false, reason: 'error' }; }
          } else {
            applied = applyServerSaveSafe(Cloud, serverRes, Math.max(cloudRev, serverRes.rev || 0));
          }
          if (applied && applied.conflict) {
            try {
              if (typeof Cloud.resolveConflict === 'function') Cloud.resolveConflict();
            } catch (e) { /* ignore */ }
          }
        };
        fetchServerSave().then(finishApply, function () { /* оставляем rev как есть */ });
        return;
      }

      /* Та же ревизия: серверные ресурсы из state безопасны, только если
         локальных несохранённых изменений нет. */
      if (cloudRev === currentRev) applyResourcesToGame(s.resources);
    } catch (e) { /* ignore */ }
  }

  function applyState(s) {
    if (!isObj(s) || s.ok === false) return false;
    data = s;
    loaded = true;
    error = '';
    lastRefreshAt = Date.now();
    const n = Number(s.now);
    if (Number.isFinite(n) && n > 0) serverOffset = Date.now() - n;
    syncCloud(s);
    emitChanged();
    return true;
  }

  function emitError() {
    try {
      const Bus = sky().Bus;
      if (Bus && typeof Bus.emit === 'function') {
        Bus.emit('clan:changed', { loaded: loaded, error: error });
      }
    } catch (e) { /* ignore */ }
  }

  function refresh(opts) {
    const o = opts || {};
    if (inflight && !o.force) return inflight;
    if (!authPayload()) {
      return Promise.resolve({ ok: false, error: 'unauthorized', offline: false, status: 0 });
    }
    const myGen = ++refreshGen;
    loading = true;
    const p = postClan('state', {}).then(function (res) {
      if (myGen !== refreshGen) return res;
      loading = false;
      if (res.ok === true) {
        applyState(res);
        try { Clan.flushOutbox(); } catch (e) { /* ignore */ }
        return res;
      }
      error = res.error || 'error';
      emitError();
      return res;
    }, function () {
      if (myGen !== refreshGen) return { ok: false, error: 'stale', status: 0 };
      loading = false;
      error = 'offline';
      emitError();
      return { ok: false, error: 'offline', offline: true, status: 0 };
    });
    inflight = p;
    p.then(function () { if (inflight === p) inflight = null; },
      function () { if (inflight === p) inflight = null; });
    return p;
  }

  function refreshIfStale(maxAgeMs) {
    const age = maxAgeMs != null ? maxAgeMs : 30000;
    if (loading) return inflight || Promise.resolve(data);
    if (loaded && Date.now() - lastRefreshAt < age) return Promise.resolve(data);
    return refresh();
  }

  function action(name, body) {
    return postClan(name, body || {}).then(function (res) {
      if (res.ok === true) {
        if (res.state) {
          /* Ответ действия свежее любого ещё летящего refresh. */
          refreshGen += 1;
          loading = false;
          inflight = null;
          applyState(res.state);
        } else if (name !== 'war/target' && name !== 'war/result' && name !== 'apply' && name !== 'chat') {
          try { refresh({ force: true }); } catch (e) { /* ignore */ }
        }
      }
      return res;
    }, function () {
      return { ok: false, error: 'offline', offline: true, status: 0 };
    });
  }

  function publicGet(pathname) {
    return request(pathname, { method: 'GET' }).then(function (res) {
      const j = res.json || {};
      const out = Object.assign({}, j);
      if (out.ok !== true && !out.error) {
        out.error = res.timedOut ? 'timeout' : (res.offline ? 'offline' : ('http_' + res.status));
      }
      out.status = res.status;
      out.offline = !!res.offline || res.status === 0;
      return out;
    }, function () {
      return { ok: false, error: 'offline', offline: true, status: 0 };
    });
  }

  /* ---------- поиск/рейтинг ---------- */

  Clan.search = function (query) {
    const q = String(query == null ? '' : query).trim().slice(0, 40);
    return publicGet('/clan/list?q=' + encodeURIComponent(q) + '&limit=30').then(function (j) {
      if (j.ok === true && Array.isArray(j.clans)) {
        searchCache = { q: q, clans: j.clans };
        return { ok: true, clans: j.clans, q: q };
      }
      return { ok: false, error: j.error || 'offline', clans: [] };
    });
  };
  Clan.lastSearch = function () { return searchCache; };

  Clan.rating = function (force) {
    const f = !!force || !!(force && force.force);
    if (ratingInflight) return ratingInflight;
    if (!f && ratingCache && ratingCache.ok === true && (Date.now() - ratingAt) < RATING_TTL) {
      return Promise.resolve(ratingCache);
    }
    const gen = refreshGen;
    let p = null;
    p = publicGet('/clan/rating?limit=50').then(function (j) {
      if (ratingInflight === p) ratingInflight = null;
      if (gen !== refreshGen) return { ok: false, error: 'stale', clans: [], stale: true };
      if (j.ok === true && Array.isArray(j.clans)) {
        ratingCache = Object.assign({}, j, { stale: false });
        ratingAt = Date.now();
        return ratingCache;
      }
      if (ratingCache && ratingCache.ok === true) {
        ratingCache = Object.assign({}, ratingCache, { stale: true });
      }
      return {
        ok: false,
        error: j.error || 'offline',
        clans: [],
        offline: !!j.offline,
        stale: !!(ratingCache && ratingCache.ok === true)
      };
    }, function () {
      if (ratingInflight === p) ratingInflight = null;
      if (gen !== refreshGen) return { ok: false, error: 'stale', clans: [], stale: true };
      if (ratingCache && ratingCache.ok === true) {
        ratingCache = Object.assign({}, ratingCache, { stale: true });
      }
      return { ok: false, error: 'offline', clans: [], offline: true, stale: !!(ratingCache && ratingCache.ok === true) };
    });
    ratingInflight = p;
    return p;
  };
  Clan.lastRating = function () { return ratingCache; };

  /* ---------- действия ---------- */

  Clan.create = function (name, tag, description) {
    return action('create', { name: name, tag: tag, description: description || '' });
  };
  Clan.apply = function (clanId, message) {
    return action('apply', { clanId: clanId, message: message || '' });
  };
  Clan.accept = function (applicationId) {
    return action('accept', { applicationId: applicationId });
  };
  Clan.reject = function (applicationId) {
    return action('reject', { applicationId: applicationId });
  };
  Clan.invite = function (name) {
    return postClan('invite', { name: name }).then(function (res) {
      if (res.ok === true) { try { refresh({ force: true }); } catch (e) { /* ignore */ } }
      return res;
    }, function () { return { ok: false, error: 'offline', offline: true, status: 0 }; });
  };
  Clan.acceptInvite = function (inviteId) {
    return action('invite-accept', { inviteId: inviteId });
  };
  Clan.declineInvite = function (inviteId) {
    return action('invite-decline', { inviteId: inviteId });
  };
  Clan.leave = function () { return action('leave', {}); };
  Clan.kick = function (memberId) { return action('kick', { memberId: memberId }); };
  Clan.setRole = function (memberId, role) { return action('role', { memberId: memberId, role: role }); };
  Clan.transfer = function (memberId) { return action('transfer', { memberId: memberId }); };
  Clan.disband = function () { return action('disband', {}); };
  Clan.settings = function (payload) { return action('settings', payload || {}); };

  /* ---------- подкрепления и Небесная крепость ---------- */

  Clan.requestReinforce = function () { return action('reinforce/request', {}); };
  Clan.cancelReinforce = function (requestId) {
    return action('reinforce/cancel', requestId ? { requestId: String(requestId) } : {});
  };
  Clan.donate = function (requestId, unitId, count) {
    return action('reinforce/donate', {
      requestId: String(requestId || ''),
      unitId: String(unitId || ''),
      count: Math.max(1, Math.floor(Number(count) || 1))
    });
  };

  function normFortress(src) {
    if (!isObj(src)) {
      return { hasFortress: false, capacity: 20, used: 0, free: 20, garrison: [] };
    }
    const capacity = Math.max(1, safeNonNeg(src.capacity) || 20);
    const used = safeNonNeg(src.used);
    const free = src.free != null ? safeNonNeg(src.free) : Math.max(0, capacity - used);
    const garrison = Array.isArray(src.garrison) ? src.garrison.map(function (g) {
      if (!isObj(g)) return null;
      const unitId = String(g.unitId || '');
      if (!unitId) return null;
      return {
        unitId: unitId,
        count: safeNonNeg(g.count),
        housing: safeNonNeg(g.housing)
      };
    }).filter(Boolean) : [];
    return {
      hasFortress: !!src.hasFortress,
      capacity: capacity,
      used: used,
      free: free,
      garrison: garrison
    };
  }
  function fortressBrief(f) {
    const n = normFortress(f);
    return { hasFortress: n.hasFortress, capacity: n.capacity, used: n.used, free: n.free };
  }
  Clan.fortressInfo = function () {
    return normFortress(data && data.fortress);
  };

  Clan.sendChat = function (text) {
    return postClan('chat', { text: text }).then(function (res) {
      if (res.ok === true && res.message && data && Array.isArray(data.chat)) {
        data.chat.push(res.message);
        if (data.chat.length > 50) data.chat = data.chat.slice(-50);
        emitChanged();
      }
      return res;
    }, function () { return { ok: false, error: 'offline', offline: true, status: 0 }; });
  };

  Clan.enterWar = function (roster) {
    return action('war/enter', { roster: Array.isArray(roster) ? roster.slice(0, MAX_WAR_ROSTER) : [] });
  };
  Clan.cancelWar = function () { return action('war/cancel', {}); };

  /* ---------- бой с зеркалом ---------- */

  Clan.attackMirror = function (mirrorId) {
    return postClan('war/target', { mirrorId: String(mirrorId || '') }).then(function (res) {
      if (res.ok !== true) return res;
      const P = sky().Pvp;
      if (!P || typeof P.opponentEntry !== 'function' || typeof P.start !== 'function') {
        return { ok: false, error: 'battle_unavailable' };
      }
      const entry = P.opponentEntry(res.opponent);
      if (!entry || !entry.enemy) return { ok: false, error: 'bad_mirror' };
      const ticketId = String(
        res.ticketId != null ? res.ticketId :
          (res.ticket && res.ticket.ticketId != null ? res.ticket.ticketId :
            (res.mirror && res.mirror.ticketId != null ? res.mirror.ticketId : ''))
      );
      entry.clanWar = {
        mirrorId: String(res.mirror && res.mirror.mirrorId || mirrorId),
        matchId: String(res.mirror && res.mirror.matchId || ''),
        seasonId: String(res.mirror && res.mirror.seasonId || ''),
        defenderName: String(res.mirror && res.mirror.name || 'Игрок'),
        ticketId: ticketId
      };
      const started = P.start(entry);
      if (!started) return { ok: false, error: 'battle_failed' };
      return { ok: true, started: true, ticketId: ticketId };
    }, function () {
      return { ok: false, error: 'offline', offline: true, status: 0 };
    });
  };

  function newAttackId() {
    try {
      const c = root.crypto || (typeof crypto !== 'undefined' ? crypto : null);
      if (c && typeof c.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        c.getRandomValues(bytes);
        let out = '';
        for (let i = 0; i < bytes.length; i++) {
          out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
        }
        return out;
      }
    } catch (e) { /* ignore */ }
    let out = '';
    for (let i = 0; i < 32; i++) out += '0123456789abcdef'[Math.floor(Math.random() * 16)];
    return out;
  }

  /* ---------- outbox результатов войны ---------- */

  function readOutboxRaw() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(OUTBOX_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (e) {
        return isObj(e) && typeof e.mirrorId === 'string' && typeof e.attackId === 'string';
      });
    } catch (e) { return []; }
  }
  function writeOutbox(list) {
    try {
      if (!root.localStorage) return;
      const arr = (list || []).slice(-OUTBOX_MAX);
      if (!arr.length) {
        if (typeof root.localStorage.removeItem === 'function') root.localStorage.removeItem(OUTBOX_KEY);
        else root.localStorage.setItem(OUTBOX_KEY, '[]');
      } else {
        root.localStorage.setItem(OUTBOX_KEY, JSON.stringify(arr));
      }
    } catch (e) { /* ignore */ }
  }
  function readOutbox(me) {
    const all = readOutboxRaw();
    const key = me != null ? String(me) : currentPlayerKey();
    if (!key) return all.filter(function (e) { return !e.playerKey; });
    let foreign = false;
    const own = [];
    for (const e of all) {
      if (e.playerKey && String(e.playerKey) !== key) { foreign = true; continue; }
      own.push(e);
    }
    if (foreign) writeOutbox(own);
    return own;
  }
  function queueOutbox(entry) {
    const me = currentPlayerKey();
    const list = readOutbox(me);
    if (list.some(function (e) { return e.attackId === entry.attackId; })) return;
    const item = Object.assign({}, entry);
    if (!item.playerKey && me) item.playerKey = me;
    list.push(item);
    writeOutbox(list.length > OUTBOX_MAX ? list.slice(-OUTBOX_MAX) : list);
  }
  function clearOutboxStorage() {
    try {
      if (!root.localStorage) return;
      if (typeof root.localStorage.removeItem === 'function') root.localStorage.removeItem(OUTBOX_KEY);
      else root.localStorage.setItem(OUTBOX_KEY, '[]');
    } catch (e) { /* ignore */ }
  }

  const FINAL_ERRORS = {
    war_disabled: 1, attack_limit: 1, pair_limit: 1, mirror_limit: 1,
    season_ended: 1, bad_ticket: 1, ticket_expired: 1, not_in_war: 1,
    not_in_roster: 1, flagged: 1, bad_attack_id: 1, mirror_not_found: 1,
    not_found: 1, bad_target: 1
  };
  const AUTH_ERRORS = {
    unauthorized: 1, bad_auth: 1, token_mismatch: 1, auth_failed: 1
  };
  const RETRY_ERRORS = {
    offline: 1, timeout: 1, abort: 1, network: 1, not_configured: 1,
    server_error: 1, server: 1, internal: 1, bad_gateway: 1, unavailable: 1
  };
  function resultOutcomeClass(res) {
    if (!res) return 'retry';
    if (res.ok === true) return 'ok';
    const err = String(res.error || '').toLowerCase();
    const status = Number(res.status) || 0;
    if (err === 'war_disabled') return 'drop_final';
    if (FINAL_ERRORS[err]) return 'drop_final';
    if (AUTH_ERRORS[err]) return 'retry';
    if (RETRY_ERRORS[err]) return 'retry';
    if (status === 0 || res.timedOut || res.offline) return 'retry';
    if (status >= 500) return 'retry';
    if (status >= 400 && status < 500) return 'drop_final';
    return 'retry';
  }

  Clan.flushOutbox = function () {
    if (outboxBusy) return Promise.resolve();
    const auth = authPayload();
    if (!auth) return Promise.resolve();
    const me = currentPlayerKey();
    let list = readOutbox(me);
    if (!list.length) return Promise.resolve();
    outboxBusy = true;
    const myGen = outboxGen;
    let finished = false;
    const finish = function () {
      if (finished) return;
      finished = true;
      if (myGen === outboxGen) outboxBusy = false;
    };
    const step = function () {
      if (myGen !== outboxGen) return Promise.resolve();
      list = readOutbox(me);
      if (!list.length) return Promise.resolve();
      const item = list[0];
      const drop = function () {
        const rest = readOutbox(me).filter(function (e) { return e.attackId !== item.attackId; });
        writeOutbox(rest);
      };
      if (!item.ticketId) {
        drop();
        toast(Clan.errorText('bad_ticket'), 'bad', '#i-x');
        try { refresh({ force: true }); } catch (e) { /* ignore */ }
        return step();
      }
      const payload = {
        mirrorId: item.mirrorId,
        attackId: item.attackId,
        stars: Math.max(0, Math.min(3, safeNonNeg(item.stars))),
        ticketId: String(item.ticketId)
      };
      if (item.matchId) payload.matchId = String(item.matchId);
      if (item.seasonId) payload.seasonId = String(item.seasonId);
      return postClan('war/result', payload).then(function (res) {
        if (myGen !== outboxGen) return;
        if (res.ok === true) {
          drop();
          try { refresh({ force: true }); } catch (e) { /* ignore */ }
          return step();
        }
        const kind = resultOutcomeClass(res);
        if (kind === 'drop_final') {
          drop();
          toast(Clan.errorText(res.error || 'error'), 'bad', '#i-x');
          try { refresh({ force: true }); } catch (e) { /* ignore */ }
          return step();
        }
        return null;
      }, function () {
        return null;
      });
    };
    return step().then(function () { finish(); }, function () { finish(); });
  };

  /* Вызывается боем при завершении клановой войны (см. battle.js finish). */
  Clan.onBattleFinished = function (res, war) {
    if (!war || !war.mirrorId) return Promise.resolve({ ok: false, error: 'bad_war' });
    const stars = Math.max(0, Math.min(3, Math.floor(Number(res && res.stars) || 0)));
    const ticketId = war.ticketId != null ? String(war.ticketId) : '';
    if (!ticketId) {
      toast(Clan.errorText('bad_ticket'), 'bad', '#i-x');
      try { refresh({ force: true }); } catch (e) { /* ignore */ }
      return Promise.resolve({ ok: false, error: 'bad_ticket' });
    }
    const payload = {
      mirrorId: String(war.mirrorId),
      attackId: newAttackId(),
      stars: stars,
      ticketId: ticketId
    };
    const matchId = war.matchId ? String(war.matchId) : '';
    const seasonId = war.seasonId ? String(war.seasonId) : '';
    if (matchId) payload.matchId = matchId;
    if (seasonId) payload.seasonId = seasonId;
    const playerKey = currentPlayerKey();
    const outboxItem = {
      playerKey: playerKey,
      mirrorId: payload.mirrorId,
      attackId: payload.attackId,
      stars: stars,
      ticketId: ticketId,
      matchId: matchId,
      seasonId: seasonId
    };
    return postClan('war/result', payload).then(function (out) {
      if (out.ok === true) {
        const pts = safeNonNeg(out.points);
        toast(out.duplicate ? 'Бой уже учтён в войне'
          : ('Вклад в войну: +' + pts + ' ' + (pts === 1 ? 'очко' : (pts >= 2 && pts <= 4 ? 'очка' : 'очков'))),
          pts > 0 ? 'good' : 'bad', '#i-swords');
        try { refresh({ force: true }); } catch (e) { /* ignore */ }
        return out;
      }
      const kind = resultOutcomeClass(out);
      if (kind === 'retry') {
        queueOutbox(outboxItem);
        if (out.offline || out.status === 0) {
          toast('Нет связи — результат войны отправится позже', 'bad', '#i-clock');
        } else {
          toast(Clan.errorText(out.error), 'bad', '#i-x');
        }
      } else {
        toast(Clan.errorText(out.error), 'bad', '#i-x');
        try { refresh({ force: true }); } catch (e) { /* ignore */ }
      }
      return out;
    }, function () {
      queueOutbox(outboxItem);
      toast('Нет связи — результат войны отправится позже', 'bad', '#i-clock');
      return { ok: false, error: 'offline', offline: true, status: 0 };
    });
  };

  /* ---------- сводка для профиля/хаба ---------- */

  function lastWarKey(lw) {
    if (!lw || typeof lw !== 'object') return '';
    return String(lw.seasonId || '') + '|' + String(lw.at || 0) + '|' + String(lw.outcome || '');
  }
  function isLastWarSeen(lw) {
    const k = lastWarKey(lw);
    if (!k) return true;
    try {
      if (!root.localStorage) return true;
      const seen = root.localStorage.getItem(LAST_WAR_SEEN_PREFIX + currentPlayerKey());
      return seen === k;
    } catch (e) { return true; }
  }
  Clan.lastWarKey = lastWarKey;
  Clan.markLastWarSeen = function (lw) {
    const k = lastWarKey(lw);
    if (!k) return false;
    try {
      if (!root.localStorage) return false;
      root.localStorage.setItem(LAST_WAR_SEEN_PREFIX + currentPlayerKey(), k);
      return true;
    } catch (e) { return false; }
  };

  Clan.state = function () { return data; };
  Clan.loaded = function () { return loaded; };
  Clan.loading = function () { return loading; };
  Clan.error = function () { return error; };
  Clan.authAvailable = function () { return !!authPayload(); };
  Clan.serverOffset = function () { return serverOffset; };
  Clan.now = function () { return Date.now() - serverOffset; };

  Clan.summary = function () {
    const fortDefault = { hasFortress: false, capacity: 20, used: 0, free: 20 };
    if (!data) {
      return {
        loaded: false, inClan: false, invites: 0, applications: 0, lastWar: null, lastWarSeen: true,
        fortress: fortDefault, openRequest: false
      };
    }
    const invites = Array.isArray(data.invites) ? data.invites.length : 0;
    const c = data.clan;
    if (!c) {
      return {
        loaded: true, inClan: false, invites: invites, applications: 0, lastWar: null, lastWarSeen: true,
        fortress: fortDefault, openRequest: false
      };
    }
    const war = data.war || {};
    const match = war.match || null;
    const lw = data.lastWar || null;
    const openRequest = Array.isArray(data.chat) && data.chat.some(function (m) {
      return isObj(m) && m.kind === 'request' && m.mine && m.open;
    });
    return {
      loaded: true,
      inClan: true,
      id: c.id,
      name: c.name,
      tag: c.tag,
      role: data.role || 'member',
      members: c.members ? c.members.length : 0,
      maxMembers: safeNonNeg(c.maxMembers) || MAX_MEMBERS,
      rating: safeNonNeg(c.rating),
      applications: Array.isArray(data.applications) ? data.applications.length : 0,
      invites: invites,
      warEntered: !!war.entered,
      warMatched: !!(match && !match.finalized),
      warWaiting: !!war.waiting,
      warEndsAt: safeNonNeg(war.endsAt),
      lastWar: lw,
      lastWarSeen: lw ? isLastWarSeen(lw) : true,
      fortress: fortressBrief(data.fortress),
      openRequest: !!openRequest
    };
  };

  Clan.roleLabel = function (role) {
    if (role === 'leader') return 'Лидер';
    if (role === 'officer') return 'Офицер';
    return 'Участник';
  };

  Clan.formatLeft = function (ms) {
    const s = Math.max(0, Math.ceil(Number(ms || 0) / 1000));
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (d > 0) return d + 'д ' + h + 'ч';
    if (h > 0) return h + 'ч ' + m + 'м';
    if (m > 0) return m + 'м';
    return s + 'с';
  };

  Clan.errorText = function (code) {
    const map = {
      unauthorized: 'Нужен вход в облако',
      bad_auth: 'Ошибка авторизации — войди в облако заново',
      offline: 'Нет связи с сервером.',
      timeout: 'Связь не отвечает — проверь интернет и попробуй ещё раз.',
      abort: 'Запрос отменён — попробуй ещё раз',
      not_in_clan: 'Ты не в клане',
      already_in_clan: 'Ты уже в клане',
      already_applied: 'Заявка уже отправлена',
      too_many_applications: 'Слишком много активных заявок',
      applications_full: 'В клане слишком много заявок',
      clan_full: 'В клане нет свободных мест',
      tag_taken: 'Этот тег уже занят',
      name_taken: 'Клан с таким названием уже есть',
      need_citadel: 'Нужна Цитадель 4',
      need_gems: 'Нужно 50 алмазов',
      payment_failed: 'Не удалось списать алмазы — попробуй позже',
      write_failed: 'Не удалось сохранить данные — попробуй позже',
      not_found: 'Не найдено',
      bad_name: 'Название: 3–24 символа, буквы/цифры/пробел/дефис',
      bad_tag: 'Тег: 2–5 букв или цифр',
      bad_description: 'Описание до 160 символов',
      name_forbidden: 'Это название запрещено',
      tag_forbidden: 'Этот тег запрещён',
      tag_reserved: 'Этот тег зарезервирован',
      description_forbidden: 'В описании запрещены слова или ссылки',
      bad_application: 'Сообщение заявки содержит запрещённые слова или ссылки',
      bad_message: 'Сообщение пустое или слишком длинное',
      message_forbidden: 'В чате запрещены ссылки и мат',
      chat_cooldown: 'Не так быстро — подожди пару секунд.',
      profile_cooldown: 'Название и тег можно менять раз в 7 дней',
      not_officer: 'Нужны права офицера',
      not_leader: 'Только лидер может это сделать',
      officers_full: 'Достигнут лимит офицеров (12)',
      bad_role: 'Недопустимая роль',
      cannot_kick_leader: 'Лидера нельзя исключить',
      cannot_change_leader: 'Роль лидера не меняется',
      cannot_kick_self: 'Нельзя исключить себя',
      not_allowed: 'Недостаточно прав',
      bad_target: 'Нельзя выбрать этого игрока',
      leader_cannot_leave: 'Сначала передай лидерство или распусти клан',
      war_active: 'Нельзя во время активной войны',
      cooldown: 'Подожди перед вступлением в клан',
      flagged: 'Сейчас это действие недоступно.',
      empty_roster: 'Выбери хотя бы одного участника войны',
      roster_too_large: 'В войне участвует до 20 игроков',
      member_unavailable: 'У выбранного игрока нет доступной базы',
      already_in_war: 'Клан уже участвует в этой войне',
      already_matched: 'Соперник уже найден',
      season_ended: 'Сезон войны завершён',
      not_in_war: 'Клан не участвует в войне',
      not_in_roster: 'Ты не в списке участников войны',
      war_disabled: 'Кланы временно недоступны.',
      not_configured: 'Кланы временно недоступны.',
      clans_disabled: 'Кланы временно недоступны.',
      attack_limit: 'На сегодня лимит атак исчерпан',
      pair_limit: 'Это зеркало уже атаковано сегодня',
      mirror_limit: 'Это зеркало уже атаковали слишком много раз',
      mirror_not_found: 'Зеркало не найдено',
      bad_ticket: 'Бой не подтверждён — обнови вкладку «Война» и попробуй снова.',
      ticket_expired: 'Время боя истекло — обнови вкладку «Война» и попробуй снова.',
      bad_attack_id: 'Некорректный идентификатор атаки',
      application_not_found: 'Заявка не найдена',
      member_not_found: 'Участник не найден',
      invite_not_found: 'Приглашение уже неактуально',
      invite_expired: 'Приглашение устарело',
      invite_self: 'Нельзя пригласить себя',
      invite_disabled: 'Приглашения временно недоступны',
      invite_cooldown: 'Подожди перед новым приглашением',
      invite_flagged: 'Игроку недоступны приглашения',
      ambiguous_name: 'Найдено несколько игроков с таким именем — уточни имя',
      player_not_found: 'Игрок с таким именем не найден',
      player_in_clan: 'Игрок уже состоит в клане',
      already_invited: 'Этому игроку уже отправлено приглашение',
      invites_full: 'Слишком много активных приглашений',
      bad_mirror: 'Не удалось открыть зеркало боя',
      battle_unavailable: 'Бой сейчас недоступен',
      invalid_save: 'Сохранение недоступно — войди в игру заново',
      reward_error: 'Не удалось начислить награду — попробуй позже',
      no_fortress: 'Сначала построй Небесную крепость',
      fortress_full: 'В крепости нет свободных мест',
      already_requested: 'Запрос подкрепления уже отправлен',
      reinforce_cooldown: 'Запрос можно отправить раз в минуту',
      request_not_found: 'Запрос уже неактуален',
      not_enough_troops: 'В армии недостаточно этих войск',
      bad_unit: 'Неизвестное войско',
      bad_count: 'Некорректное количество',
      self_donate: 'Нельзя отправить подкрепление самому себе',
      duplicate: 'Действие уже выполнено',
      bad_json: 'Не удалось выполнить действие — попробуй ещё раз.',
      too_large: 'Не удалось выполнить действие — попробуй ещё раз.',
      method_not_allowed: 'Не удалось выполнить действие — попробуй ещё раз.',
      error: 'Не удалось выполнить действие'
    };
    const key = String(code || '');
    if (map[key]) return map[key];
    if (key.indexOf('invite_') === 0) return 'Не удалось отправить приглашение';
    if (/^http_5\d\d$/.test(key)) return 'Ошибка сервера — попробуй позже';
    if (/^http_4\d\d$/.test(key)) return 'Не удалось выполнить действие — попробуй ещё раз.';
    return 'Не удалось выполнить действие';
  };

  function resetRuntime() {
    refreshGen += 1;
    outboxGen += 1;
    data = null;
    loaded = false;
    loading = false;
    error = '';
    searchCache = null;
    ratingCache = null;
    ratingInflight = null;
    ratingAt = 0;
    lastRefreshAt = 0;
    inflight = null;
    outboxBusy = false;
    serverOffset = 0;
    clearOutboxStorage();
  }

  Clan.bind = function () {
    if (bound) return;
    bound = true;
    const maybeInitialRefresh = function () {
      const C = sky().Cloud;
      if (!authPayload() || loaded || loading) return;
      if (C && C._everSynced === false) return;
      refresh();
    };
    try {
      const Bus = sky().Bus;
      if (Bus && typeof Bus.on === 'function') {
        Bus.on('cloud:status', maybeInitialRefresh);
        Bus.on('save:status', maybeInitialRefresh);
        Bus.on('scene:changed', function (name) {
          if (name === 'village' && authPayload()) {
            refreshIfStale(30000);
            try { Clan.flushOutbox(); } catch (e) { /* ignore */ }
          }
        });
        Bus.on('game:reset', function () {
          resetRuntime();
          emitChanged();
        });
        Bus.on('online', function () {
          if (!authPayload()) return;
          try { Clan.flushOutbox(); } catch (e) { /* ignore */ }
          if (loaded) refresh({ force: true });
        });
      }
    } catch (e) { /* ignore */ }
    if (root.addEventListener) {
      try {
        root.addEventListener('online', function () {
          if (authPayload()) Clan.flushOutbox();
        });
      } catch (e) { /* ignore */ }
    }
    try {
      const doc = root.document;
      if (doc && typeof doc.addEventListener === 'function') {
        doc.addEventListener('visibilitychange', function () {
          if (doc.hidden) return;
          if (authPayload()) Clan.flushOutbox();
        });
      }
    } catch (e) { /* ignore */ }
    /* Первичная загрузка после инициализации облака. */
    try {
      if (typeof setTimeout === 'function') {
        setTimeout(maybeInitialRefresh, 1500);
      }
    } catch (e) { /* ignore */ }
  };

  Clan._resetForTests = function () {
    refreshGen += 1;
    outboxGen += 1;
    data = null; loaded = false; loading = false; error = '';
    searchCache = null; ratingCache = null; ratingInflight = null; ratingAt = 0;
    lastRefreshAt = 0; inflight = null; outboxBusy = false; serverOffset = 0;
  };
  Clan._OUTBOX_KEY = OUTBOX_KEY;
  Clan._MAX_WAR_ROSTER = MAX_WAR_ROSTER;
  Clan._MAX_MEMBERS = MAX_MEMBERS;
  Clan._SEASON_DAYS = SEASON_DAYS;
  Clan._CREATE_TH = CREATE_TH;
  Clan._CREATE_GEMS = CREATE_GEMS;
  Clan._WAR_ATTACKS_PER_DAY = WAR_ATTACKS_PER_DAY;
  Clan._WAR_WIN_GEMS = WAR_WIN_GEMS;
  Clan.refreshIfStale = refreshIfStale;
  Clan.refresh = refresh;

  Clan.bind();
})();
