/* SkyNew — клиентский слой серверной экономики наград.
 *
 * Sky.Economy:
 *   available() / ready()       — можно ли идти на сервер (облако online + авторизация)
 *   authPayload()               — {player,token} или {vk:{...}} из Sky.Cloud
 *   init() / bind()             — ленивая привязка и синхронизация времени
 *   syncTime()                  — GET /time (Москва UTC+3), кэш offset
 *   dayKey(date) / weekKey(date)— серверное время, если синхронизировано, иначе локально
 *   claim(kind, id, extra)      — POST /economy/claim, применяет ответ к State
 *   claimAll(list)              — POST /economy/sync (пакетно, «Забрать всё»)
 *   tryClaim(kind, id, localFn) — online → Promise; офлайн/ошибка сети → localFn()
 *   leaderboard(limit)          — GET /leaderboard
 *
 * Все методы безопасны без загруженного облака/сети: ready() вернёт false,
 * и существующие синхронные начисления работают как раньше.
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const Eco = root.Sky.Economy = root.Sky.Economy || {};

  const MSK_OFFSET_MS = 3 * 3600 * 1000;
  const DAY_MS = 24 * 3600 * 1000;
  const FETCH_TIMEOUT = 8000;
  const TIME_CACHE_MS = 5 * 60 * 1000;
  const OFFLINE_COOLDOWN_MS = 15000;
  const MAX_SYNC_CLAIMS = 100;

  let offsetMs = 0;
  let timeSynced = false;
  let lastTimeSyncAt = 0;
  let syncPromise = null;
  let bound = false;
  let offlineUntil = 0;
  let queue = Promise.resolve();
  const autoLevelBusy = {};

  function isObj(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function sky() { return root.Sky || {}; }

  function stateApi() {
    const S = sky().State;
    return S && S.game ? S : null;
  }

  function clone(v) {
    if (v == null) return v;
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return null; }
  }

  function toInt(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.floor(n);
  }

  function cleanReward(reward) {
    const r = isObj(reward) ? reward : {};
    return {
      gems: toInt(r.gems), gold: toInt(r.gold), elixir: toInt(r.elixir),
      dark: toInt(r.dark), xp: toInt(r.xp)
    };
  }

  /* ------------------------------------------------------------------ */
  /* Время                                                               */
  /* ------------------------------------------------------------------ */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function localDayKey(date) {
    const d = date != null ? new Date(date) : new Date();
    if (isNaN(d.getTime())) return localDayKey(null);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function localWeekKey(date) {
    const d = date != null ? new Date(date) : new Date();
    if (isNaN(d.getTime())) return localWeekKey(null);
    d.setHours(0, 0, 0, 0);
    const shift = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - shift);
    return localDayKey(d);
  }

  function mskDayKey(ms) {
    const n = Number.isFinite(Number(ms)) ? Number(ms) : Date.now();
    return new Date(n + MSK_OFFSET_MS).toISOString().slice(0, 10);
  }

  function isoWeekKey(ms) {
    const n = Number.isFinite(Number(ms)) ? Number(ms) : Date.now();
    const d = new Date(n + MSK_OFFSET_MS);
    const day = d.getUTCDay() || 7;
    const thursday = new Date(Date.UTC(
      d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 4 - day
    ));
    const year = thursday.getUTCFullYear();
    const yearStart = Date.UTC(year, 0, 1);
    const week = Math.ceil((((thursday.getTime() - yearStart) / DAY_MS) + 1) / 7);
    return year + '-W' + pad2(week);
  }

  Eco.now = function () {
    return timeSynced ? (Date.now() + offsetMs) : Date.now();
  };

  Eco.timeSynced = function () { return timeSynced; };

  Eco.dayKey = function (date) {
    if (timeSynced) {
      if (date == null) return mskDayKey(Date.now() + offsetMs);
      const ms = new Date(date).getTime();
      return mskDayKey(Number.isFinite(ms) ? ms : (Date.now() + offsetMs));
    }
    return localDayKey(date);
  };

  Eco.weekKey = function (date) {
    if (timeSynced) {
      if (date == null) return isoWeekKey(Date.now() + offsetMs);
      const ms = new Date(date).getTime();
      return isoWeekKey(Number.isFinite(ms) ? ms : (Date.now() + offsetMs));
    }
    return localWeekKey(date);
  };

  /* ------------------------------------------------------------------ */
  /* Транспорт                                                           */
  /* ------------------------------------------------------------------ */

  function baseUrl() {
    const cfg = (sky().Config && sky().Config.PAYMENTS) || {};
    const url = cfg.url ? String(cfg.url).replace(/\/+$/, '') : '';
    if (url) return url;
    try {
      return (root.location && root.location.origin) ? String(root.location.origin) : '';
    } catch (e) { return ''; }
  }

  async function requestJson(path, options) {
    const opts = options || {};
    if (typeof fetch !== 'function') {
      const err = new Error('no_fetch');
      err.network = true;
      throw err;
    }
    const url = baseUrl() + path;
    const init = {
      method: opts.method || 'GET',
      credentials: 'omit',
      cache: 'no-store',
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    };
    let timer = null;
    let controller = null;
    try {
      if (typeof AbortController === 'function') {
        controller = new AbortController();
        init.signal = controller.signal;
        const timeout = Number(opts.timeout) > 0 ? Number(opts.timeout) : FETCH_TIMEOUT;
        timer = setTimeout(function () {
          try { controller.abort(); } catch (e) { /* ignore */ }
        }, timeout);
      }
    } catch (e) { controller = null; }

    try {
      const res = await fetch(url, init);
      let json = {};
      try {
        if (res && typeof res.json === 'function') json = await res.json();
        else if (res && res.json) json = res.json;
      } catch (e) { json = {}; }
      return { status: Number(res && res.status) || 0, json: isObj(json) ? json : {} };
    } finally {
      if (timer) { try { clearTimeout(timer); } catch (e) { /* ignore */ } }
    }
  }

  Eco.authPayload = function () {
    const C = sky().Cloud;
    if (C && typeof C.authPayload === 'function') {
      try {
        const a = C.authPayload();
        return isObj(a) ? a : null;
      } catch (e) { return null; }
    }
    return null;
  };

  Eco.available = function () {
    try {
      if (typeof fetch !== 'function') return false;
      const C = sky().Cloud;
      if (!C || !C.enabled) return false;
      if (C.offline || C.conflict) return false;
      if (!baseUrl()) return false;
      return !!Eco.authPayload();
    } catch (e) { return false; }
  };

  Eco.ready = function () {
    if (Date.now() < offlineUntil) return false;
    return Eco.available();
  };

  Eco.suspend = function (ms) {
    const t = Number.isFinite(Number(ms)) && Number(ms) > 0 ? Number(ms) : OFFLINE_COOLDOWN_MS;
    offlineUntil = Date.now() + t;
  };

  Eco.errorText = function (code) {
    switch (String(code || '')) {
      case 'not_eligible': return 'Награда ещё не готова';
      case 'unknown_reward': return 'Такая награда недоступна';
      case 'bad_key': return 'Такая награда недоступна';
      case 'not_found': return 'Сохранение не найдено на сервере';
      case 'not_registered': return 'Сохранение ещё не зарегистрировано';
      case 'token_mismatch': return 'Вход устарел — перезайди в игру';
      case 'bad_sign': return 'Не удалось подтвердить вход';
      case 'not_configured': return 'Сервер наград временно недоступен';
      case 'offline':
      case 'server_error': return 'Нет связи с сервером';
      default: return 'Не удалось получить награду';
    }
  };

  Eco.bind = function () {
    if (bound) return;
    bound = true;
    try {
      if (typeof root.addEventListener === 'function') {
        root.addEventListener('online', function () {
          offlineUntil = 0;
          if (Eco.available()) {
            try { Eco.syncTime(true); } catch (e) { /* ignore */ }
          }
        });
      }
    } catch (e) { /* ignore */ }
    try {
      const Bus = sky().Bus;
      if (Bus && typeof Bus.on === 'function') {
        Bus.on('cloud:remote', function () {
          if (Date.now() - lastTimeSyncAt > 60000) {
            try { Eco.syncTime(true); } catch (e) { /* ignore */ }
          }
        });
      }
    } catch (e) { /* ignore */ }
  };

  Eco.init = function () {
    Eco.bind();
    if (!Eco.available()) return Promise.resolve(false);
    if (timeSynced && Date.now() - lastTimeSyncAt < TIME_CACHE_MS) return Promise.resolve(true);
    return Eco.syncTime(true);
  };

  Eco.syncTime = function (force) {
    if (!force && timeSynced && Date.now() - lastTimeSyncAt < TIME_CACHE_MS) {
      return Promise.resolve(true);
    }
    if (syncPromise) return syncPromise;
    if (typeof fetch !== 'function' || !baseUrl()) {
      return Promise.resolve(false);
    }
    Eco.bind();
    const run = requestJson('/time', { method: 'GET', timeout: 5000 }).then(function (res) {
      if ((res.status === 404 || res.status === 405) && baseUrl()) {
        return requestJson('/economy/time', { method: 'GET', timeout: 5000 });
      }
      return res;
    }).then(function (res) {
      const j = res && res.json;
      if (res && res.status === 200 && isObj(j) && j.ok === true && Number.isFinite(Number(j.now))) {
        offsetMs = Number(j.now) - Date.now();
        timeSynced = true;
        lastTimeSyncAt = Date.now();
        /* Событие «Зимний караван / Снежные маяки»: сервер — источник истины,
           /time отдаёт поле event (окно МСК + kill switch). Кэшируем его
           для безопасного офлайн-фолбэка. */
        try {
          if (isObj(j.event) && sky().Events && typeof sky().Events.applyServerState === 'function') {
            sky().Events.applyServerState(j.event, Date.now());
          }
        } catch (e) { /* событие не должно ломать /time */ }
        return true;
      }
      return false;
    }).catch(function () { return false; }).then(function (ok) {
      syncPromise = null;
      return ok;
    });
    syncPromise = run;
    return run;
  };

  /* ------------------------------------------------------------------ */
  /* Очередь и применение ответов сервера                                */
  /* ------------------------------------------------------------------ */

  function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.then(function () {}, function () {});
    return run;
  }

  function preflush() {
    try {
      const S = stateApi();
      if (S && typeof S.save === 'function') {
        try { S.save(); } catch (e) { /* ignore */ }
      }
    } catch (e) { /* ignore */ }
    try {
      const C = sky().Cloud;
      if (C && typeof C.flush === 'function') {
        return Promise.resolve(C.flush()).catch(function () { return null; });
      }
    } catch (e) { /* ignore */ }
    return Promise.resolve(null);
  }

  function cleanLedgerMeta(metaRaw, kind, id) {
    const out = {};
    if (isObj(metaRaw)) {
      for (const k in metaRaw) {
        if (!Object.prototype.hasOwnProperty.call(metaRaw, k)) continue;
        const v = metaRaw[k];
        if (v == null) continue;
        if (typeof v === 'string') out[k] = v.slice(0, 80);
        else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
        else if (typeof v === 'boolean') out[k] = v;
      }
    }
    if (!out.kind && kind) out.kind = String(kind).slice(0, 40);
    if (!('kind' in out)) out.kind = '';
    if (!('id' in out) && id != null && id !== '') out.id = String(id).slice(0, 80);
    if (!('id' in out)) out.id = '';
    return out;
  }

  function markLedgerLocal(key, reward, kind, id, metaRaw) {
    const S = stateApi();
    if (!S) return;
    const g = S.game;
    if (!g) return;
    const rw = cleanReward(reward);
    if (key) {
      if (!isObj(g.rewardLedger)) g.rewardLedger = {};
      const incoming = cleanLedgerMeta(metaRaw, kind, id);
      if (!g.rewardLedger[key]) {
        g.rewardLedger[key] = { at: Date.now(), reward: rw, meta: incoming };
      } else {
        const entry = g.rewardLedger[key];
        if (!isObj(entry)) {
          g.rewardLedger[key] = { at: Date.now(), reward: rw, meta: incoming };
        } else {
          if (!isObj(entry.meta)) entry.meta = {};
          for (const k in incoming) {
            if (!Object.prototype.hasOwnProperty.call(incoming, k)) continue;
            if (incoming[k] !== '' && incoming[k] != null) entry.meta[k] = incoming[k];
            else if (!(k in entry.meta)) entry.meta[k] = incoming[k];
          }
        }
      }
      if (rw.xp > 0) {
        if (!isObj(g.xpAwards)) g.xpAwards = {};
        g.xpAwards[key] = 1;
      }
    }
    if (kind === 'achievement' && id) {
      if (!isObj(g.achievements)) g.achievements = {};
      if (!g.achievements[id]) g.achievements[id] = Date.now();
    }
    if (kind === 'daily' && id && isObj(g.daily) && isObj(g.daily.tasks) && isObj(g.daily.tasks[id])) {
      if (typeof g.daily.day === 'string') {
        const today = Eco.dayKey();
        if (g.daily.day === today) g.daily.tasks[id].claimed = true;
      }
    }
    if (kind === 'weekly' && id && isObj(g.daily) && isObj(g.daily.weekly) && isObj(g.daily.weekly[id])) {
      if (typeof g.daily.week === 'string') g.daily.weekly[id].claimed = true;
    }
    if (kind === 'order' && isObj(g.dailyOrder)) {
      if (!id || g.dailyOrder.id === id) g.dailyOrder.claimed = true;
    }
    if (key && String(key).indexOf('login:') === 0) {
      const m = /^login:(\d{4}-\d{2}-\d{2}):([1-7])$/.exec(String(key));
      if (m) {
        if (!isObj(g.dailyPrize)) g.dailyPrize = { v: 1, lastDay: '', day: 0 };
        g.dailyPrize.v = 1;
        g.dailyPrize.lastDay = m[1];
        g.dailyPrize.day = Number(m[2]);
      }
    }
  }

  function markClaimedByKey(key, reward, request, metaRaw) {
    const req = isObj(request) ? request : {};
    let kind = req.kind || '';
    let id = req.id != null ? req.id : '';
    const k = String(key || '');
    if (!kind && k) {
      if (k.indexOf('level:') === 0) { kind = 'level'; id = k.slice(6); }
      else if (k.indexOf('league:') === 0) { kind = 'league'; id = k.slice(7); }
      else if (k.indexOf('ach:') === 0) { kind = 'achievement'; id = k.slice(4); }
      else if (k.indexOf('daily:') === 0) {
        const parts = k.split(':');
        kind = 'daily'; id = parts[2] || '';
      } else if (k.indexOf('weekly:') === 0) {
        const parts = k.split(':');
        kind = 'weekly'; id = parts[2] || '';
      } else if (k.indexOf('order:') === 0) {
        const parts = k.split(':');
        kind = 'order'; id = parts[2] || '';
      } else if (k.indexOf('rating:week:') === 0) {
        kind = 'rating_week'; id = k.slice(12);
      } else if (k.indexOf('event:') === 0) {
        kind = 'event';
        id = k.indexOf('event:ny26:') === 0 ? k.slice(6) : k.slice(6);
      } else if (k.indexOf('login:') === 0) {
        const parts = k.split(':');
        kind = 'daily_prize'; id = parts[2] || '';
      } else if (k.indexOf('streak:') === 0) {
        kind = 'streak'; id = k.slice(7);
      } else if (k.indexOf('return:quest:') === 0) {
        kind = 'return_quest'; id = k.slice(13);
      } else if (k.indexOf('return:gift:') === 0) {
        kind = 'return_gift'; id = k.slice(12);
      } else if (k.indexOf('onboard:') === 0) {
        kind = 'onboard'; id = k.slice(8);
      }
    }
    markLedgerLocal(key, reward, kind, id, metaRaw);
  }

  function addRewardNoSave(key, reward, request, metaRaw) {
    const S = stateApi();
    if (!S) return;
    const g = S.game;
    if (!g) return;
    const rw = cleanReward(reward);
    if (!isObj(g.resources)) g.resources = {};
    for (const cur of ['gems', 'gold', 'elixir', 'dark']) {
      if (!rw[cur]) continue;
      const v = Number(g.resources[cur]);
      g.resources[cur] = Math.max(0, Number.isFinite(v) ? Math.floor(v) : 0) + rw[cur];
    }
    if (rw.xp > 0) {
      const xp = Number(g.xp);
      g.xp = Math.max(0, Number.isFinite(xp) ? Math.floor(xp) : 0) + rw.xp;
    }
    const req = isObj(request) ? request : {};
    const kind = req.kind || '';
    const id = req.id != null ? req.id : '';
    markLedgerLocal(key, rw, kind, id, metaRaw);
  }

  function levelRewardOf(level) {
    try {
      const R = sky().Rewards;
      if (R && typeof R.levelReward === 'function') return toInt(R.levelReward(level));
    } catch (e) { /* ignore */ }
    if (level === 2) return 5;
    if (level === 3) return 10;
    if (level === 5) return 15;
    if (level === 7) return 20;
    if (level === 10) return 30;
    if (level > 10 && level <= 99 && level % 5 === 0) return 10;
    return 0;
  }

  function playerLevelOf(xp) {
    const S = stateApi();
    if (S && typeof S.playerLevel === 'function') {
      try { return S.playerLevel(xp); } catch (e) { /* ignore */ }
    }
    let value = Math.max(0, Math.floor(Number(xp) || 0));
    let level = 1;
    function need(l) { return 25 * l * l + 25 * l - 50; }
    while (level < 99 && value >= need(level + 1)) level++;
    return level;
  }

  function localLevelGrant(lv) {
    const S = stateApi();
    const g = S && S.game;
    if (!g) return { ok: false, error: 'no_game' };
    const gems = levelRewardOf(lv);
    if (!gems) return { ok: false, error: 'unknown_reward' };
    try {
      const R = sky().Rewards;
      if (R && typeof R.grantOnce === 'function') {
        const r = R.grantOnce('level:' + lv, { gems: gems },
          { level: lv, source: 'level', silent: true });
        if (r && r.ok) {
          try { if (S.scheduleSave) S.scheduleSave(); } catch (e) { /* ignore */ }
          return r;
        }
      }
      if (!isObj(g.resources)) g.resources = {};
      g.resources.gems = (Number(g.resources.gems) || 0) + gems;
      if (!isObj(g.rewardLedger)) g.rewardLedger = {};
      g.rewardLedger['level:' + lv] = { at: Date.now(), reward: { gems: gems } };
      try { if (S.changed) S.changed(); } catch (e) { /* ignore */ }
      return { ok: true, already: false, reward: { gems: gems } };
    } catch (e) {
      return { ok: false, error: 'grant_failed' };
    }
  }

  function scheduleAutoLevelClaims(beforeXp, afterXp) {
    if (!(Number(afterXp) > Number(beforeXp))) return;
    if (!Eco.ready()) return;
    const before = playerLevelOf(beforeXp);
    const after = playerLevelOf(afterXp);
    if (after <= before) return;
    const levels = [];
    for (let lv = before + 1; lv <= after; lv++) {
      if (!levelRewardOf(lv)) continue;
      const S = stateApi();
      const g = S && S.game;
      if (g && isObj(g.rewardLedger) && g.rewardLedger['level:' + lv]) continue;
      levels.push(lv);
    }
    if (!levels.length) return;
    Promise.resolve().then(function () {
      for (const lv of levels) {
        const key = 'level:' + lv;
        if (autoLevelBusy[key]) continue;
        autoLevelBusy[key] = true;
        Promise.resolve(Eco.tryClaim('level', lv, function () { return localLevelGrant(lv); }))
          .catch(function () {})
          .then(function () { delete autoLevelBusy[key]; });
      }
    });
  }

  function applyServerSave(save) {
    const S = stateApi();
    if (!S || !isObj(save)) return false;
    const g = S.game;
    if (!g) return false;
    const beforeXp = Number(g.xp) || 0;
    if (isObj(save.resources)) {
      if (!isObj(g.resources)) g.resources = {};
      const r = clone(save.resources);
      if (isObj(r)) g.resources = r;
    }
    if (typeof save.xp === 'number' && Number.isFinite(save.xp) && save.xp >= 0) {
      g.xp = save.xp;
    }
    if (isObj(save.xpAwards)) {
      const v = clone(save.xpAwards);
      if (isObj(v)) g.xpAwards = v;
    }
    if (isObj(save.rewardLedger)) {
      const v = clone(save.rewardLedger);
      if (isObj(v)) g.rewardLedger = v;
    }
    if (isObj(save.achievements)) {
      const v = clone(save.achievements);
      if (isObj(v)) g.achievements = v;
    }
    if (isObj(save.daily)) {
      const v = clone(save.daily);
      if (isObj(v)) g.daily = v;
    }
    if (isObj(save.dailyOrder)) {
      const v = clone(save.dailyOrder);
      if (isObj(v)) g.dailyOrder = v;
    }
    if (isObj(save.cosmetics)) {
      const v = clone(save.cosmetics);
      if (isObj(v)) g.cosmetics = v;
    }
    if (isObj(save.eventNy26)) {
      const v = clone(save.eventNy26);
      if (isObj(v)) g.eventNy26 = v;
    }
    if (isObj(save.dailyPrize)) {
      const dp = save.dailyPrize;
      const day = Math.max(0, Math.min(7, Math.floor(Number(dp.day) || 0)));
      const lastDay = (typeof dp.lastDay === 'string' &&
        (dp.lastDay === '' || /^\d{4}-\d{2}-\d{2}$/.test(dp.lastDay))) ? dp.lastDay : '';
      g.dailyPrize = { v: 1, lastDay: lastDay, day: lastDay ? day : 0 };
    }
    if (isObj(save.holidayTree)) {
      const v = clone(save.holidayTree);
      if (isObj(v)) g.holidayTree = v;
    } else if (Object.prototype.hasOwnProperty.call(save, 'holidayTree') && save.holidayTree == null) {
      try { delete g.holidayTree; } catch (e) { /* ignore */ }
    }
    if (isObj(save.giftStreak)) {
      const v = clone(save.giftStreak);
      if (isObj(v)) g.giftStreak = v;
    }
    if (isObj(save.returnGift)) {
      const v = clone(save.returnGift);
      if (isObj(v)) g.returnGift = v;
    }
    if (isObj(save.onboard)) {
      const v = clone(save.onboard);
      if (isObj(v)) g.onboard = v;
    }
    /* Будущие additive-поля (dailyPrize и т.п.) не теряем при применении
       серверного сейва, даже если модуль ещё не знает их форму. */
    for (const extraKey of ['dailyPrize', 'dailyGift']) {
      if (Object.prototype.hasOwnProperty.call(save, extraKey) && save[extraKey] !== undefined) {
        const v = clone(save[extraKey]);
        if (v !== undefined) g[extraKey] = v;
      }
    }
    if (typeof save.shieldUntil === 'number' && Number.isFinite(save.shieldUntil) && save.shieldUntil >= 0) {
      g.shieldUntil = save.shieldUntil;
    }
    if (typeof save.lastDaily === 'number' && Number.isFinite(save.lastDaily) && save.lastDaily >= 0) {
      g.lastDaily = save.lastDaily;
    }
    try { if (typeof S.changed === 'function') S.changed(); } catch (e) { /* ignore */ }
    const afterXp = Number(g.xp) || 0;
    if (afterXp > beforeXp) scheduleAutoLevelClaims(beforeXp, afterXp);
    return true;
  }

  function updateCloudRev(res) {
    if (!res || !Number.isFinite(Number(res.rev))) return;
    try {
      const C = sky().Cloud;
      if (!C) return;
      C.rev = Number(res.rev);
      if (typeof C.updatedAt !== 'undefined') C.updatedAt = new Date().toISOString();
      if (C.enabled) C.offline = false;
    } catch (e) { /* ignore */ }
  }

  function applyClaimResponse(res, request) {
    if (!isObj(res) || res.ok !== true) return;
    if (res.save && isObj(res.save)) {
      applyServerSave(res.save);
      if (res.key && isObj(res.meta)) markClaimedByKey(res.key, res.reward, request, res.meta);
    } else if (res.already) {
      markClaimedByKey(res.key, res.reward, request, res.meta);
      const S = stateApi();
      if (S) {
        try { if (typeof S.changed === 'function') S.changed(); } catch (e) { /* ignore */ }
      }
    } else {
      addRewardNoSave(res.key, res.reward, request, res.meta);
      const S = stateApi();
      if (S) {
        try { if (typeof S.changed === 'function') S.changed(); } catch (e) { /* ignore */ }
      }
    }
    updateCloudRev(res);
    try {
      const Bus = sky().Bus;
      if (Bus && typeof Bus.emit === 'function') {
        Bus.emit('economy:claim', {
          key: res.key || '',
          reward: cleanReward(res.reward),
          already: !!res.already
        });
      }
    } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ */
  /* Claim / sync                                                        */
  /* ------------------------------------------------------------------ */

  function buildClaimBody(auth, kind, id, extra) {
    const body = Object.assign({}, auth);
    const ex = isObj(extra) ? extra : {};
    if (typeof ex.key === 'string' && ex.key) {
      body.key = ex.key;
    } else if (id == null && typeof kind === 'string' && kind.indexOf(':') > 0) {
      body.key = kind;
    } else {
      body.kind = String(kind || '');
      if (id != null) body.id = (typeof id === 'number') ? id : String(id).slice(0, 80);
    }
    return body;
  }

  function requestClaim(kind, id, extra) {
    const auth = Eco.authPayload();
    if (!auth) return Promise.resolve({ ok: false, error: 'offline', network: true });
    const body = buildClaimBody(auth, kind, id, extra);
    return requestJson('/economy/claim', { method: 'POST', body: body, timeout: FETCH_TIMEOUT })
      .then(function (res) {
        if (res.status === 0) return { ok: false, error: 'offline', network: true };
        if (res.status >= 500 || res.status === 503) {
          return {
            ok: false, error: (res.json && res.json.error) || 'server_error',
            network: true, status: res.status
          };
        }
        const j = res.json || {};
        if (res.status !== 200 || j.ok !== true) {
          return {
            ok: false,
            error: j.error || ('http_' + res.status),
            reason: j.reason || '',
            status: res.status,
            network: false
          };
        }
        const reward = cleanReward(j.reward);
        const out = {
          ok: true,
          already: !!j.already,
          key: j.key || body.key || '',
          kind: j.kind || kind || '',
          id: j.id != null ? j.id : (id != null ? id : ''),
          reward: reward,
          meta: isObj(j.meta) ? j.meta : null,
          cosmetic: isObj(j.cosmetic) ? j.cosmetic : null,
          rev: j.rev,
          save: j.save,
          server: true
        };
        applyClaimResponse(out, { kind: kind, id: id, extra: extra });
        return out;
      })
      .catch(function () { return { ok: false, error: 'offline', network: true }; });
  }

  Eco.claim = function (kind, id, extra) {
    if (!Eco.ready()) {
      return Promise.resolve({ ok: false, error: 'offline', network: true });
    }
    Eco.bind();
    return enqueue(function () {
      return preflush().then(function () { return requestClaim(kind, id, extra); });
    }).then(function (r) {
      if (r && r.network) Eco.suspend();
      return r;
    });
  };

  /* Online → Promise; офлайн или ошибка сети → синхронный localFn().
     Ошибка валидации (4xx) возвращает {ok:false, error, network:false}
     без локального начисления. */
  Eco.tryClaim = function (kind, id, localFn) {
    if (!Eco.ready()) {
      return typeof localFn === 'function' ? localFn() : { ok: false, error: 'offline', network: true };
    }
    Eco.bind();
    const job = enqueue(function () {
      return preflush().then(function () { return requestClaim(kind, id); });
    });
    return job.then(function (r) {
      if (r && r.network) {
        Eco.suspend();
        if (typeof localFn === 'function') {
          let lr;
          try { lr = localFn(); } catch (e) { lr = null; }
          if (isObj(lr)) {
            if (!Object.prototype.hasOwnProperty.call(lr, '_fallback')) lr._fallback = true;
            lr.offline = true;
            return lr;
          }
          return { _fallback: true, ok: true, result: lr, offline: true };
        }
        return r;
      }
      return r;
    });
  };

  function sanitizeClaimItem(item) {
    if (typeof item === 'string') return { key: item.slice(0, 120) };
    if (!isObj(item)) return null;
    const out = {};
    if (typeof item.key === 'string' && item.key) out.key = item.key.slice(0, 120);
    if (typeof item.kind === 'string' && item.kind) out.kind = item.kind.slice(0, 40);
    if (item.id != null) out.id = (typeof item.id === 'number') ? item.id : String(item.id).slice(0, 80);
    return (out.key || out.kind) ? out : null;
  }

  Eco.claimAll = function (claims, opts) {
    const list = Array.isArray(claims) ? claims.slice(0, MAX_SYNC_CLAIMS)
      .map(sanitizeClaimItem).filter(Boolean) : [];
    if (!list.length) {
      return Promise.resolve({ ok: true, results: [], rev: 0, empty: true });
    }
    if (!Eco.ready()) {
      return Promise.resolve({ ok: false, error: 'offline', network: true });
    }
    Eco.bind();
    const auth = Eco.authPayload();
    if (!auth) return Promise.resolve({ ok: false, error: 'offline', network: true });
    const body = Object.assign({}, auth, { claims: list });
    return enqueue(function () {
      return preflush().then(function () {
        return requestJson('/economy/sync', { method: 'POST', body: body, timeout: FETCH_TIMEOUT });
      });
    }).then(function (res) {
      if (res.status === 0) {
        Eco.suspend();
        return { ok: false, error: 'offline', network: true };
      }
      if (res.status >= 500 || res.status === 503) {
        Eco.suspend();
        return {
          ok: false,
          error: (res.json && res.json.error) || 'server_error',
          network: true, status: res.status
        };
      }
      const j = res.json || {};
      if (res.status !== 200 || j.ok !== true) {
        return { ok: false, error: j.error || ('http_' + res.status), status: res.status, network: false };
      }
      const results = Array.isArray(j.results) ? j.results : [];
      if (isObj(j.save)) {
        applyServerSave(j.save);
        updateCloudRev({ rev: j.rev });
        // Если сервер не пометил какие-то ключи в ledger (защита от рассинхрона),
        // добиваем локальные пометки по результатам.
        for (let i = 0; i < results.length; i++) {
          const r = results[i];
          if (!r || r.ok !== true) continue;
          if (r.already && r.key) markClaimedByKey(r.key, r.reward, list[i], r.meta);
        }
        try {
          const Bus = sky().Bus;
          if (Bus && typeof Bus.emit === 'function') {
            Bus.emit('economy:sync', { count: results.filter(function (x) { return x && x.ok && !x.already; }).length });
          }
        } catch (e) { /* ignore */ }
      } else {
        for (let i = 0; i < results.length; i++) {
          const r = results[i];
          if (!r || r.ok !== true) continue;
          if (!r.already) addRewardNoSave(r.key, r.reward, list[i], r.meta);
          else markClaimedByKey(r.key, r.reward, list[i], r.meta);
        }
        const S = stateApi();
        if (S) { try { if (typeof S.changed === 'function') S.changed(); } catch (e) { /* ignore */ } }
        updateCloudRev({ rev: j.rev });
      }
      return {
        ok: true, results: results, rev: j.rev, save: j.save,
        already: results.length > 0 && results.every(function (x) { return x && (x.already || !x.ok); })
      };
    }).catch(function () {
      Eco.suspend();
      return { ok: false, error: 'offline', network: true };
    });
  };

  /* ------------------------------------------------------------------ */
  /* Состояние журнала и рейтинг                                         */
  /* ------------------------------------------------------------------ */

  Eco.state = function () {
    if (!Eco.ready()) return Promise.resolve({ ok: false, error: 'offline', network: true });
    Eco.bind();
    const auth = Eco.authPayload();
    if (!auth) return Promise.resolve({ ok: false, error: 'offline', network: true });
    return requestJson('/economy/state', {
      method: 'POST', body: Object.assign({}, auth), timeout: FETCH_TIMEOUT
    }).then(function (res) {
      if (res.status === 0) return { ok: false, error: 'offline', network: true };
      const j = res.json || {};
      if (res.status !== 200 || j.ok !== true) {
        return { ok: false, error: j.error || ('http_' + res.status), network: res.status >= 500 };
      }
      return j;
    }).catch(function () { return { ok: false, error: 'offline', network: true }; });
  };

  function normalizeBoardPlayer(p, idx) {
    const trophies = Math.max(0, Math.floor(Number(p && p.trophies) || 0));
    const th = Math.max(1, Math.floor(Number(p && (p.th != null ? p.th : p.citadel)) || 1));
    const xp = Math.max(0, Math.floor(Number(p && p.xp) || 0));
    let cosmetics = {};
    try {
      const Cos = sky().Cosmetics;
      if (Cos && typeof Cos.fromPublic === 'function') {
        cosmetics = Cos.fromPublic(p && p.cosmetics);
      }
    } catch (e) { cosmetics = {}; }
    return {
      rank: Math.max(1, Math.floor(Number(p && p.rank) || (idx != null ? idx + 1 : 1))),
      name: String((p && p.name) || 'Вождь').slice(0, 40),
      th: th,
      trophies: trophies,
      xp: xp,
      level: Math.max(1, Math.floor(Number(p && p.level) || playerLevelOf(xp))),
      league: String((p && p.league) || ''),
      weekGain: Math.max(0, Math.floor(Number(p && p.weekGain) || 0)),
      cosmetics: cosmetics
    };
  }

  function boardQuery(limit, options) {
    const opts = isObj(options) ? options : {};
    let q = 'limit=' + limit;
    if (opts.scope === 'week') q += '&scope=week';
    else if (opts.scope === 'all') {
      // по умолчанию сервер и так all — не удлиняем URL без нужды
      if (opts.explicitScope) q += '&scope=all';
    }
    if (opts.th != null && String(opts.th).trim() !== '' && String(opts.th) !== 'all') {
      q += '&th=' + encodeURIComponent(String(opts.th).trim());
    }
    return q;
  }

  Eco.leaderboard = function (limit, options) {
    let lim = Math.floor(Number(limit));
    if (!Number.isFinite(lim) || lim <= 0) lim = 20;
    lim = Math.max(1, Math.min(50, lim));
    if (typeof fetch !== 'function' || !baseUrl()) {
      return Promise.resolve({ ok: false, players: [], error: 'offline', offline: true });
    }
    const qs = boardQuery(lim, options);
    const load = function (path) {
      return requestJson(path, { method: 'GET', timeout: FETCH_TIMEOUT });
    };
    return load('/leaderboard?' + qs).then(function (res) {
      if (res.status === 404) return load('/economy/leaderboard?' + qs);
      return res;
    }).then(function (res) {
      const j = res && res.json ? res.json : {};
      if (res && res.status === 200 && isObj(j) && j.ok === true) {
        const raw = Array.isArray(j.players) ? j.players
          : (Array.isArray(j.top) ? j.top : []);
        const players = raw.slice(0, lim).map(function (p, idx) {
          return normalizeBoardPlayer(p, idx);
        });
        return {
          ok: true, players: players, updatedAt: j.updatedAt || null,
          scope: j.scope === 'week' ? 'week' : 'all',
          th: j.th != null ? String(j.th) : null,
          weekKey: j.weekKey || null
        };
      }
      return {
        ok: false, players: [],
        error: (j && j.error) || ('http_' + (res && res.status)),
        offline: !res || res.status === 0 || res.status >= 500
      };
    }).catch(function () {
      return { ok: false, players: [], error: 'offline', offline: true };
    });
  };

  /* «Моё место» в рейтинге: POST с токеном/подписью в теле (не в query).
     Ответ сервера уже без player/token; нормализуем и отдаём UI. */
  Eco.leaderboardMe = function (options) {
    if (!Eco.ready()) {
      return Promise.resolve({ ok: false, error: 'offline', offline: true });
    }
    const auth = Eco.authPayload();
    if (!auth) return Promise.resolve({ ok: false, error: 'unauthorized', offline: true });
    const opts = isObj(options) ? options : {};
    const body = Object.assign({}, auth);
    body.scope = opts.scope === 'week' ? 'week' : 'all';
    if (opts.th != null && String(opts.th).trim() !== '' && String(opts.th) !== 'all') {
      body.th = String(opts.th).trim();
    }
    return requestJson('/leaderboard/me', { method: 'POST', body: body, timeout: FETCH_TIMEOUT })
      .then(function (res) {
        if (res.status === 0) return { ok: false, error: 'offline', offline: true };
        const j = res.json || {};
        if (res.status !== 200 || j.ok !== true) {
          return {
            ok: false,
            error: j.error || ('http_' + res.status),
            offline: res.status >= 500 || res.status === 503
          };
        }
        const wr = isObj(j.weeklyReward) ? j.weeklyReward : {};
        const cosmetic = isObj(wr.cosmetic) ? {
          id: String(wr.cosmetic.id || '').slice(0, 80),
          kind: String(wr.cosmetic.kind || '').slice(0, 16),
          title: String(wr.cosmetic.title || '').slice(0, 80)
        } : null;
        return {
          ok: true,
          updatedAt: j.updatedAt || null,
          scope: j.scope === 'week' ? 'week' : 'all',
          th: j.th != null ? String(j.th) : null,
          weekKey: j.weekKey || null,
          rank: Number.isFinite(Number(j.rank)) && Number(j.rank) > 0
            ? Math.floor(Number(j.rank)) : null,
          totalPlayers: Math.max(0, Math.floor(Number(j.totalPlayers) || 0)),
          topPercent: Number.isFinite(Number(j.topPercent)) ? Number(j.topPercent) : null,
          me: isObj(j.me) ? normalizeBoardPlayer(j.me, null) : null,
          neighbors: (Array.isArray(j.neighbors) ? j.neighbors : [])
            .filter(isObj).slice(0, 4).map(function (p) { return normalizeBoardPlayer(p, null); }),
          weeklyReward: {
            weekKey: String(wr.weekKey || j.weekKey || ''),
            key: String(wr.key || '').slice(0, 64),
            rank: Number.isFinite(Number(wr.rank)) && Number(wr.rank) > 0 ? Math.floor(Number(wr.rank)) : null,
            gain: Math.max(0, Math.floor(Number(wr.gain) || 0)),
            eligible: wr.eligible === true,
            claimed: wr.claimed === true,
            tier: wr.tier ? String(wr.tier).slice(0, 16) : null,
            cosmetic: cosmetic
          }
        };
      }).catch(function () {
        return { ok: false, error: 'offline', offline: true };
      });
  };

  /* Применение серверного сейва (в т.ч. после /economy/claim|sync). */
  Eco.applyServerSave = applyServerSave;
  Eco.syncServerSave = applyServerSave;

  /* Тестовые хелперы (не влияют на игру). */
  Eco._resetForTests = function () {
    offsetMs = 0;
    timeSynced = false;
    lastTimeSyncAt = 0;
    syncPromise = null;
    offlineUntil = 0;
    queue = Promise.resolve();
  };

  if (root.Sky && root.Sky.Bus && typeof root.Sky.Bus.on === 'function') {
    try {
      root.Sky.Bus.on('platform:ready', function () {
        try { Eco.init(); } catch (e) { /* ignore */ }
      });
    } catch (e) { /* ignore */ }
  }
})();
