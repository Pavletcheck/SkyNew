/* SkyNew — клиентское ядро события «Зимний караван / Снежные маяки» (ny2026).
 *
 * Источник истины — сервер (server/events.js + ledger /economy/*).
 * Клиент кэширует последний валидный конфиг из /time (поле event) и умеет
 * безопасный офлайн-фолбэк через Rewards.grantOnce по тем же ключам
 * event:ny26:*, поэтому после синхронизации двойного начисления нет.
 * Kill switch на сервере (enabled:false / phase:'disabled') и отсутствие
 * кэша — fail-closed: эффекты события выключены.
 *
 * API:
 *   Sky.Events.init() / refresh()
 *   Sky.Events.state() / catalog() / info()
 *   Sky.Events.points(save) / progress(save)
 *   Sky.Events.doors() / track() / snow(save) / yearbook(save)
 *   Sky.Events.claimDoor(n) / claimTier(tier) / claimSnow(id) / claimYearbook()
 *   Sky.Events.claimableKeys() / readySummary() / claimAllReady(opts)
 *   Sky.Events.markShared() / addExtraPoints(n)
 *   Sky.Events.onVisual(name, fn) — хуки для будущего canvas-визуала
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const E = root.Sky.Events = root.Sky.Events || {};

  const EVENT_ID = 'ny2026';
  const LS_CFG = 'skyname_event_ny26_cfg_v1';
  const LS_INTRO = 'skyname_event_ny26_intro_v1';
  const DAY_MS = 24 * 3600 * 1000;
  const MSK_OFFSET_MS = 3 * 3600 * 1000;
  const MAX_EXTRA = 400;

  const STARTS_AT = Date.parse('2026-12-20T10:00:00+03:00');
  const ENDS_AT = Date.parse('2027-01-14T23:59:59.999+03:00');
  const CATCHUP_ENDS_AT = Date.parse('2027-01-18T23:59:59.999+03:00');
  const DOORS_START_DAY = '2026-12-20';
  const DOORS_COUNT = 25;

  const BASELINE_KEYS = ['attacks', 'wins', 'pvpWins', 'pveStars', 'pve3', 'buildLevels', 'tasks'];
  const LIMITS = {
    attacks: { per: 2, cap: 160 },
    wins: { per: 4, cap: 240 },
    pveStars: { per: 6, cap: 180 },
    buildLevels: { per: 8, cap: 200 },
    tasks: { per: 15, cap: 180 }
  };

  /* ---------------- каталог (зеркало server/events.js) ---------------- */

  const DOOR_GEMS = [
    1, 1, 1, 1, 1, 1, 1,
    1, 1, 1, 1, 1, 1, 1,
    1, 1, 1, 1, 1, 1, 1,
    1, 1, 1, 1
  ];
  const DOOR_COSMETICS = {
    7: { kind: 'badge', id: 'badge_ny_snowflake', title: 'Снежинка' },
    14: { kind: 'frame', id: 'frame_ny_frost', title: 'Морозный узор' },
    25: { kind: 'badge', id: 'badge_ny_winter_guest', title: 'Зимний гость' }
  };
  const DOOR_RESOURCES = {
    5: { gold: 150 },
    10: { elixir: 150 },
    15: { gold: 150 },
    20: { elixir: 150 },
    23: { dark: 15 }
  };

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function addDaysKey(dayKey, days) {
    const t = Date.parse(dayKey + 'T00:00:00+03:00') + days * DAY_MS + MSK_OFFSET_MS;
    return new Date(t).toISOString().slice(0, 10);
  }
  function mskDayKey(ms) {
    return new Date(Number(ms) + MSK_OFFSET_MS).toISOString().slice(0, 10);
  }

  function buildDoors() {
    const out = [];
    for (let n = 1; n <= DOORS_COUNT; n++) {
      const reward = { gems: DOOR_GEMS[n - 1] || 0, gold: 0, elixir: 0, dark: 0, xp: 10 };
      const res = DOOR_RESOURCES[n];
      if (res) {
        if (res.gold) reward.gold = res.gold;
        if (res.elixir) reward.elixir = res.elixir;
        if (res.dark) reward.dark = res.dark;
      }
      const c = DOOR_COSMETICS[n] || null;
      out.push({
        n: n,
        dayKey: addDaysKey(DOORS_START_DAY, n - 1),
        reward: reward,
        cosmetic: c ? { kind: c.kind, id: c.id, title: c.title } : null
      });
    }
    return out;
  }
  const DOORS = buildDoors();

  const TRACK_THRESHOLDS = [40, 100, 180, 280, 400, 540, 700, 880, 1100];
  const TRACK_GEMS = [1, 1, 1, 1, 1, 1, 1, 1, 1];
  const TRACK_XP = [10, 12, 15, 17, 20, 22, 25, 27, 30];
  const TRACK_COSMETICS = {
    1: { kind: 'badge', id: 'badge_ny_lantern', title: 'Огонёк маяка' },
    2: { kind: 'badge', id: 'badge_ny_keeper', title: 'Хранитель зимних огней' },
    4: { kind: 'frame', id: 'frame_ny_lights', title: 'Снежные огни' },
    6: { kind: 'frame', id: 'frame_ny_legend', title: 'Легенда Зимнего каравана' },
    8: { kind: 'frame', id: 'frame_ny_caravan', title: 'Зимний караван' }
  };
  function buildTrack() {
    const out = [];
    for (let i = 0; i < TRACK_THRESHOLDS.length; i++) {
      const tier = i + 1;
      const c = TRACK_COSMETICS[tier] || null;
      out.push({
        tier: tier,
        threshold: TRACK_THRESHOLDS[i],
        reward: { gems: TRACK_GEMS[i], gold: 0, elixir: 0, dark: 0, xp: TRACK_XP[i] },
        cosmetic: c ? { kind: c.kind, id: c.id, title: c.title } : null
      });
    }
    return out;
  }
  const TRACK = buildTrack();

  const SNOWFLAKES = [
    { id: 'door', title: 'Первая дверь', desc: 'Открой любую Снежную дверь',
      reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 10 } },
    { id: 'arena', title: 'Победа на Арене', desc: 'Выиграй бой на Арене',
      reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 10 } },
    { id: 'star3', title: 'Три звезды', desc: 'Получи новую 3★ в Походе',
      reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 10 } },
    { id: 'council', title: 'Совет острова', desc: 'Выполни 3 дела Совета или Приказа',
      reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 10 } },
    { id: 'build', title: 'Мастер зимы', desc: 'Улучши здание или Цитадель',
      reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 10 } },
    { id: 'yearbook_share', title: 'Летопись острова', desc: 'Поделись «Летописью 2026»',
      reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 10 } }
  ];
  const SNOW_ALL = {
    id: 'all', title: 'Снежинки архипелага',
    reward: { gems: 0, gold: 0, elixir: 0, dark: 0, xp: 25 },
    cosmetic: { kind: 'frame', id: 'frame_ny_archipelago', title: 'Снежинки архипелага' }
  };
  const YEARBOOK = {
    title: 'Небесная летопись 2026',
    reward: { gems: 5, gold: 0, elixir: 0, dark: 0, xp: 25 },
    cosmetic: { kind: 'badge', id: 'badge_ny_chronicler', title: 'Летописец 2026' }
  };

  /* ---------------- утилиты ---------------- */

  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function clone(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; } }
  function toInt(v, max) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return 0;
    const m = Math.floor(n);
    return max != null ? Math.min(max, m) : m;
  }
  function cleanReward(r) {
    const src = isObj(r) ? r : {};
    return {
      gems: toInt(src.gems, 1e9), gold: toInt(src.gold, 1e12),
      elixir: toInt(src.elixir, 1e12), dark: toInt(src.dark, 1e12),
      xp: toInt(src.xp, 1e9)
    };
  }
  function sumReward(a, b) {
    a.gems += b.gems; a.gold += b.gold; a.elixir += b.elixir;
    a.dark += b.dark; a.xp += b.xp; return a;
  }

  function stateApi() { return root.Sky && root.Sky.State ? root.Sky.State : null; }
  function game(save) {
    if (save) return isObj(save.game) && !isObj(save.rewardLedger) ? save.game : save;
    const S = stateApi();
    return S && S.game ? S.game : null;
  }
  function ledgerOf(g) { return g && isObj(g.rewardLedger) ? g.rewardLedger : null; }
  function ledgerHas(g, key) {
    const l = ledgerOf(g);
    return !!(l && hasOwn(l, key) && l[key]);
  }
  function ledgerHasPrefix(g, prefix) {
    const l = ledgerOf(g);
    if (!l) return false;
    for (const k in l) {
      if (hasOwn(l, k) && k.indexOf(prefix) === 0 && l[k]) return true;
    }
    return false;
  }
  function track(key, props) {
    try {
      if (root.Sky && root.Sky.Track && typeof root.Sky.Track.event === 'function') {
        root.Sky.Track.event(key, props || {});
      }
    } catch (e) { /* ignore */ }
  }

  /* ---------------- кэш конфига / фаза ---------------- */

  let cached = null; // { enabled, phase, startsAt, endsAt, catchupEndsAt, offsetMs, savedAt }
  let bound = false;
  let baselineTimer = 0;
  const visualHandlers = {};

  function lsGet(key) {
    try {
      const ls = root.localStorage;
      return ls && typeof ls.getItem === 'function' ? ls.getItem(key) : null;
    } catch (e) { return null; }
  }
  function lsSet(key, value) {
    try {
      const ls = root.localStorage;
      if (ls && typeof ls.setItem === 'function') ls.setItem(key, value);
    } catch (e) { /* ignore */ }
  }

  function parseCached(raw) {
    if (!isObj(raw) || raw.id !== EVENT_ID) return null;
    const enabled = raw.enabled === true;
    const startsAt = Number(raw.startsAt);
    const endsAt = Number(raw.endsAt);
    const catchupEndsAt = Number(raw.catchupEndsAt);
    const offsetMs = Number(raw.offsetMs);
    return {
      enabled: enabled,
      phase: enabled ? 'active' : 'disabled',
      startsAt: Number.isFinite(startsAt) && startsAt > 0 ? startsAt : STARTS_AT,
      endsAt: Number.isFinite(endsAt) && endsAt > 0 ? endsAt : ENDS_AT,
      catchupEndsAt: Number.isFinite(catchupEndsAt) && catchupEndsAt > 0 ? catchupEndsAt : CATCHUP_ENDS_AT,
      offsetMs: Number.isFinite(offsetMs) ? offsetMs : 0,
      dayKey: typeof raw.dayKey === 'string' ? raw.dayKey.slice(0, 10) : ''
    };
  }

  function loadCache() {
    const raw = lsGet(LS_CFG);
    if (!raw) return null;
    try { return parseCached(JSON.parse(raw)); } catch (e) { return null; }
  }

  function saveCache() {
    if (!cached) return;
    try { lsSet(LS_CFG, JSON.stringify(cached)); } catch (e) { /* ignore */ }
  }

  function nowMs() {
    return Date.now() + (cached && Number.isFinite(cached.offsetMs) ? cached.offsetMs : 0);
  }

  function computedPhase(now) {
    if (!cached || !cached.enabled) return 'disabled';
    if (now < cached.startsAt) return 'upcoming';
    if (now <= cached.endsAt) return 'active';
    if (now <= cached.catchupEndsAt) return 'catchup';
    return 'ended';
  }

  E.applyServerState = function (raw, fetchedAt) {
    if (!isObj(raw) || raw.id !== EVENT_ID) return false;
    const at = Number.isFinite(Number(fetchedAt)) ? Number(fetchedAt) : Date.now();
    const disabled = raw.enabled === false || raw.phase === 'disabled';
    const now = Number(raw.now);
    const serverNow = Number.isFinite(now) ? now : at;
    cached = {
      enabled: !disabled,
      phase: disabled ? 'disabled' : (typeof raw.phase === 'string' ? raw.phase : 'active'),
      startsAt: Number.isFinite(Number(raw.startsAt)) ? Number(raw.startsAt) : STARTS_AT,
      endsAt: Number.isFinite(Number(raw.endsAt)) ? Number(raw.endsAt) : ENDS_AT,
      catchupEndsAt: Number.isFinite(Number(raw.catchupEndsAt)) ? Number(raw.catchupEndsAt) : CATCHUP_ENDS_AT,
      offsetMs: serverNow - at,
      dayKey: typeof raw.dayKey === 'string' ? raw.dayKey.slice(0, 10) : mskDayKey(serverNow)
    };
    saveCache();
    try { E.ensureBaseline(); } catch (e) { /* ignore */ }
    emitChanged('state');
    return true;
  };

  E._setStateForTests = function (raw, fetchedAt) {
    if (raw == null) { cached = null; return false; }
    return E.applyServerState(raw, fetchedAt == null ? Date.now() : fetchedAt);
  };

  E.hasConfig = function () { return !!cached; };

  E.state = function () {
    if (!cached) {
      return {
        id: EVENT_ID, enabled: false, phase: 'disabled', active: false,
        now: Date.now(), dayKey: mskDayKey(Date.now()),
        startsAt: STARTS_AT, endsAt: ENDS_AT, catchupEndsAt: CATCHUP_ENDS_AT,
        doorsStartDay: DOORS_START_DAY, doorsCount: DOORS_COUNT, source: 'none'
      };
    }
    const now = nowMs();
    const phase = computedPhase(now);
    const enabled = !!cached.enabled && phase !== 'disabled';
    return {
      id: EVENT_ID,
      enabled: enabled,
      phase: enabled ? phase : 'disabled',
      active: enabled && (phase === 'active' || phase === 'catchup'),
      now: now,
      dayKey: mskDayKey(now),
      startsAt: cached.startsAt,
      endsAt: cached.endsAt,
      catchupEndsAt: cached.catchupEndsAt,
      doorsStartDay: DOORS_START_DAY,
      doorsCount: DOORS_COUNT,
      source: 'cache'
    };
  };

  function emitChanged(reason) {
    try {
      if (root.Sky && root.Sky.Bus && typeof root.Sky.Bus.emit === 'function') {
        root.Sky.Bus.emit('event:changed', { reason: reason || '' });
      }
    } catch (e) { /* ignore */ }
  }

  /* ---------------- активность и очки ---------------- */

  function pveStarsTotal(g) {
    const map = g && g.pve && g.pve.stars;
    let total = 0;
    if (isObj(map)) {
      for (const k in map) {
        if (!hasOwn(map, k)) continue;
        total += Math.max(0, Math.min(3, Math.floor(Number(map[k]) || 0)));
      }
    } else if (Array.isArray(map)) {
      for (let i = 0; i < map.length; i++) total += Math.max(0, Math.min(3, Math.floor(Number(map[i]) || 0)));
    }
    return total;
  }
  function pveThreeStarCount(g) {
    const map = g && g.pve && g.pve.stars;
    let n = 0;
    if (isObj(map)) {
      for (const k in map) if (hasOwn(map, k) && Math.floor(Number(map[k]) || 0) >= 3) n++;
    } else if (Array.isArray(map)) {
      for (let i = 0; i < map.length; i++) if (Math.floor(Number(map[i]) || 0) >= 3) n++;
    }
    return n;
  }
  function buildingLevelsTotal(g) {
    let total = 0;
    const list = g && Array.isArray(g.buildings) ? g.buildings : [];
    for (const b of list) {
      if (!b) continue;
      const lv = Math.floor(Number(b.level) || 0);
      if (lv > 0) total += Math.min(1000, lv);
    }
    return total;
  }
  function taskClaimsCount(g) {
    const l = ledgerOf(g);
    if (!l) return 0;
    let n = 0;
    for (const k in l) {
      if (hasOwn(l, k) && /^(daily|weekly|order):/.test(k)) n++;
    }
    return n;
  }
  function snapshot(g) {
    const stats = g && isObj(g.stats) ? g.stats : {};
    return {
      attacks: toInt(stats.attacks, 1e9),
      wins: toInt(stats.wins, 1e9),
      pvpWins: toInt(stats.pvpWins, 1e9),
      pveStars: toInt(pveStarsTotal(g), 1e9),
      pve3: toInt(pveThreeStarCount(g), 1e9),
      buildLevels: toInt(buildingLevelsTotal(g), 1e9),
      tasks: toInt(taskClaimsCount(g), 1e9)
    };
  }

  function cleanBaseline(raw) {
    const src = isObj(raw) ? raw : {};
    const out = {};
    for (const k of BASELINE_KEYS) out[k] = toInt(src[k], 1e9);
    return out;
  }

  function normalizeActivityFields(raw) {
    const NA = root.Sky && root.Sky.NyActivities;
    if (NA && typeof NA.normalizeDrifts === 'function' && typeof NA.normalizeBoss === 'function') {
      return { drifts: NA.normalizeDrifts(raw.drifts), boss: NA.normalizeBoss(raw.boss) };
    }
    const drifts = isObj(raw.drifts)
      ? {
          day: typeof raw.drifts.day === 'string' ? raw.drifts.day.slice(0, 10) : '',
          cells: Array.isArray(raw.drifts.cells) ? clone(raw.drifts.cells.slice(0, 3)) : [],
          cleared: Array.isArray(raw.drifts.cleared) ? clone(raw.drifts.cleared.slice(0, 3)) : [],
          total: toInt(raw.drifts.total, 1e9)
        }
      : { day: '', cells: [], cleared: [], total: 0 };
    const boss = isObj(raw.boss)
      ? {
          stars: Math.max(0, Math.min(3, toInt(raw.boss.stars, 3))),
          best: Math.max(0, Math.min(100, toInt(raw.boss.best, 100))),
          attempts: toInt(raw.boss.attempts, 1e9),
          last: toInt(raw.boss.last, 4102444800000)
        }
      : { stars: 0, best: 0, attempts: 0, last: 0 };
    return { drifts: drifts, boss: boss };
  }

  function normalizeState(raw) {
    if (!isObj(raw)) return null;
    const act = normalizeActivityFields(raw);
    return {
      v: 1,
      at: toInt(raw.at, 4102444800000),
      base: cleanBaseline(raw.base),
      extraPoints: Math.max(0, Math.min(MAX_EXTRA, Math.floor(Number(raw.extraPoints) || 0))),
      shared: raw.shared === true,
      intro: raw.intro === true,
      drifts: act.drifts,
      boss: act.boss
    };
  }

  E.ensureBaseline = function (save, nowArg) {
    const g = game(save);
    if (!g) return false;
    const st = E.state();
    if (!st.enabled || (st.phase !== 'active' && st.phase !== 'catchup')) {
      if (isObj(g.eventNy26)) {
        const norm = normalizeState(g.eventNy26);
        if (norm) g.eventNy26 = norm;
      }
      return false;
    }
    if (!isObj(g.eventNy26)) {
      const act = normalizeActivityFields({});
      g.eventNy26 = {
        v: 1,
        at: Math.floor(Number.isFinite(Number(nowArg)) ? Number(nowArg) : nowMs()),
        base: snapshot(g),
        extraPoints: 0,
        shared: false,
        intro: false,
        drifts: act.drifts,
        boss: act.boss
      };
      const S = stateApi();
      try { if (S && typeof S.scheduleSave === 'function') S.scheduleSave(); } catch (e) { /* ignore */ }
      emitChanged('baseline');
      return true;
    }
    const norm = normalizeState(g.eventNy26);
    g.eventNy26 = norm;
    return false;
  };

  function scheduleBaseline() {
    if (baselineTimer) return;
    const run = function () {
      baselineTimer = 0;
      try { E.ensureBaseline(); } catch (e) { /* ignore */ }
    };
    if (typeof setTimeout === 'function') baselineTimer = setTimeout(run, 0);
    else run();
  }

  function deltas(g) {
    const es = isObj(g) && isObj(g.eventNy26) ? normalizeState(g.eventNy26) : null;
    const base = es ? es.base : cleanBaseline({});
    const cur = snapshot(g);
    const out = {};
    for (const k of BASELINE_KEYS) out[k] = Math.max(0, (cur[k] || 0) - (base[k] || 0));
    return out;
  }
  E.deltas = function (save) { return deltas(game(save)); };

  E.pointsInfo = function (save) {
    const g = game(save);
    const st = E.state();
    const zero = {
      points: 0,
      breakdown: { battles: 0, wins: 0, pveStars: 0, buildings: 0, tasks: 0, extraPoints: 0 },
      extraPoints: 0, baseline: false, deltas: {}
    };
    if (!g || !st.enabled || (st.phase !== 'active' && st.phase !== 'catchup')) return zero;
    if (!isObj(g.eventNy26)) return zero;
    const es = normalizeState(g.eventNy26);
    const d = deltas(g);
    const breakdown = {
      battles: Math.min(LIMITS.attacks.cap, d.attacks * LIMITS.attacks.per),
      wins: Math.min(LIMITS.wins.cap, d.wins * LIMITS.wins.per),
      pveStars: Math.min(LIMITS.pveStars.cap, d.pveStars * LIMITS.pveStars.per),
      buildings: Math.min(LIMITS.buildLevels.cap, d.buildLevels * LIMITS.buildLevels.per),
      tasks: Math.min(LIMITS.tasks.cap, d.tasks * LIMITS.tasks.per),
      extraPoints: es ? es.extraPoints : 0
    };
    let points = 0;
    for (const k in breakdown) points += breakdown[k];
    return {
      points: Math.max(0, Math.floor(points)),
      breakdown: breakdown,
      extraPoints: breakdown.extraPoints,
      baseline: true,
      deltas: d
    };
  };

  E.points = function (save) { return E.pointsInfo(save).points; };

  E.addExtraPoints = function (n) {
    const g = game();
    if (!g) return false;
    E.ensureBaseline(g);
    if (!isObj(g.eventNy26)) return false;
    const add = Math.max(0, Math.floor(Number(n) || 0));
    if (!add) return false;
    g.eventNy26.extraPoints = Math.max(0, Math.min(MAX_EXTRA,
      Math.floor(Number(g.eventNy26.extraPoints) || 0) + add));
    const S = stateApi();
    try { if (S && typeof S.changed === 'function') S.changed(); } catch (e) { /* ignore */ }
    emitChanged('points');
    return true;
  };

  /* ---------------- статусы разделов ---------------- */

  E.catalog = function () {
    return clone({
      id: EVENT_ID, doors: DOORS, track: TRACK, snowflakes: SNOWFLAKES,
      snowAll: SNOW_ALL, yearbook: YEARBOOK, startsAt: STARTS_AT,
      endsAt: ENDS_AT, catchupEndsAt: CATCHUP_ENDS_AT, doorsStartDay: DOORS_START_DAY
    });
  };

  E.doors = function (save) {
    const g = game(save);
    const st = E.state();
    const today = st.dayKey;
    return DOORS.map(function (door) {
      const key = 'event:ny26:door:' + door.n;
      const claimed = !!(g && ledgerHas(g, key));
      let status;
      if (claimed) status = 'claimed';
      else if (!st.enabled || (st.phase !== 'active' && st.phase !== 'catchup')) {
        status = st.enabled && st.phase === 'upcoming' ? 'future' : 'ended';
      } else if (today < door.dayKey) status = 'future';
      else if (today > door.dayKey) status = 'catchup';
      else status = 'today';
      return {
        n: door.n,
        dayKey: door.dayKey,
        key: key,
        reward: cleanReward(door.reward),
        cosmetic: door.cosmetic ? clone(door.cosmetic) : null,
        claimed: claimed,
        available: (status === 'today' || status === 'catchup'),
        status: status,
        missed: status === 'catchup'
      };
    });
  };

  E.track = function (save) {
    const g = game(save);
    const st = E.state();
    const info = E.pointsInfo(g);
    const pts = info.points;
    return TRACK.map(function (t) {
      const key = 'event:ny26:track:' + t.tier;
      const claimed = !!(g && ledgerHas(g, key));
      const reached = pts >= t.threshold;
      const ready = !claimed && reached && st.enabled && (st.phase === 'active' || st.phase === 'catchup');
      return {
        tier: t.tier,
        threshold: t.threshold,
        key: key,
        reward: cleanReward(t.reward),
        cosmetic: t.cosmetic ? clone(t.cosmetic) : null,
        claimed: claimed,
        reached: reached,
        ready: ready
      };
    });
  };

  function snowCondition(g, id) {
    if (!g) return false;
    if (id === 'door') return ledgerHasPrefix(g, 'event:ny26:door:');
    if (id === 'yearbook_share') return !!(isObj(g.eventNy26) && g.eventNy26.shared === true);
    const d = deltas(g);
    if (id === 'arena') return (d.pvpWins || 0) >= 1;
    if (id === 'star3') return (d.pve3 || 0) >= 1;
    if (id === 'council') return (d.tasks || 0) >= 3;
    if (id === 'build') return (d.buildLevels || 0) >= 1;
    return false;
  }
  E.snowCondition = function (id, save) { return snowCondition(game(save), id); };

  E.snow = function (save) {
    const g = game(save);
    const st = E.state();
    const active = st.enabled && (st.phase === 'active' || st.phase === 'catchup');
    const list = SNOWFLAKES.map(function (s) {
      const key = 'event:ny26:snow:' + s.id;
      const claimed = !!(g && ledgerHas(g, key));
      const done = snowCondition(g, s.id);
      return {
        id: s.id, title: s.title, desc: s.desc,
        key: key, reward: cleanReward(s.reward),
        done: done, claimed: claimed,
        ready: active && done && !claimed
      };
    });
    const allClaimed = list.every(function (s) { return s.claimed; });
    const allDone = !!(g && ledgerHas(g, 'event:ny26:snow:all'));
    return {
      items: list,
      claimedCount: list.filter(function (s) { return s.claimed; }).length,
      allClaimed: allClaimed,
      allClaimedReward: allDone,
      allReady: active && allClaimed && !allDone,
      all: {
        key: 'event:ny26:snow:all', title: SNOW_ALL.title,
        reward: cleanReward(SNOW_ALL.reward),
        cosmetic: clone(SNOW_ALL.cosmetic),
        claimed: allDone, ready: active && allClaimed && !allDone
      }
    };
  };

  /* ---------------- «Небесная летопись 2026» ---------------- */

  function leagueNameOf(trophies) {
    if (root.Sky && root.Sky.Rewards && typeof root.Sky.Rewards.leagueForTrophies === 'function') {
      try {
        const l = root.Sky.Rewards.leagueForTrophies(trophies);
        if (l && l.name) return l.name;
      } catch (e) { /* fallback */ }
    }
    const t = Math.max(0, Math.floor(Number(trophies) || 0));
    if (t >= 3000) return 'Легенды небес';
    if (t >= 1800) return 'Небесная лига';
    if (t >= 1000) return 'Лига Гроз';
    if (t >= 400) return 'Лига Ветров';
    return 'Лига Бриза';
  }

  function localPlayerLevel(xp) {
    const S = stateApi();
    if (S && typeof S.playerLevel === 'function') {
      try { return S.playerLevel(xp); } catch (e) { /* fallback */ }
    }
    let v = Math.max(0, Math.floor(Number(xp) || 0));
    let lv = 1;
    function need(l) { return 25 * l * l + 25 * l - 50; }
    while (lv < 99 && v >= need(lv + 1)) lv++;
    return lv;
  }

  function thLevelOf(g) {
    const S = stateApi();
    if (S && typeof S.thLevel === 'function') {
      try { return Math.max(1, Math.floor(Number(S.thLevel()) || 1)); } catch (e) { /* fallback */ }
    }
    let best = 1;
    for (const b of (g && Array.isArray(g.buildings) ? g.buildings : [])) {
      if (!b || b.type !== 'citadel') continue;
      const lv = Math.max(1, Math.floor(Number(b.level) || 1));
      if (lv > best) best = lv;
    }
    return best;
  }

  function fmtDate(ms) {
    try {
      const d = new Date(Number(ms) + MSK_OFFSET_MS);
      if (isNaN(d.getTime())) return '';
      return pad2(d.getUTCDate()) + '.' + pad2(d.getUTCMonth() + 1) + '.' + d.getUTCFullYear();
    } catch (e) { return ''; }
  }

  E.yearbook = function (save) {
    const g = game(save);
    if (!g) return null;
    const st = E.state();
    const now = st.now;
    const createdAt = Number(g.createdAt);
    const hasCreated = Number.isFinite(createdAt) && createdAt > 0 && createdAt <= now + DAY_MS;
    const days = hasCreated ? Math.max(1, Math.floor((now - createdAt) / DAY_MS) + 1) : 0;
    const xp = Math.max(0, Math.floor(Number(g.xp) || 0));
    const trophies = Math.max(0, Math.floor(Number(g.trophies) || 0));
    const stats = isObj(g.stats) ? g.stats : {};
    const achievements = isObj(g.achievements) ? g.achievements : {};
    let achCount = 0;
    for (const k in achievements) if (hasOwn(achievements, k) && achievements[k]) achCount++;
    let buildings = 0;
    if (Array.isArray(g.buildings)) {
      for (const b of g.buildings) if (b && (Number(b.level) || 0) > 0) buildings++;
    }
    const stars = pveStarsTotal(g);
    const data = {
      days: days,
      startDate: hasCreated ? fmtDate(createdAt) : '',
      citadel: thLevelOf(g),
      level: localPlayerLevel(xp),
      xp: xp,
      trophies: trophies,
      league: leagueNameOf(trophies),
      battles: toInt(stats.attacks, 1e9),
      wins: toInt(stats.wins, 1e9),
      pveStars: stars,
      pveThree: pveThreeStarCount(g),
      loot: toInt(stats.lootGold, 1e15) + toInt(stats.lootElixir, 1e15),
      troopsTrained: toInt(stats.troopsTrained, 1e9),
      obstacles: toInt(stats.obstacles, 1e9),
      achievements: achCount,
      buildings: buildings,
      resources: {
        gold: toInt(g.resources && g.resources.gold, 1e15),
        elixir: toInt(g.resources && g.resources.elixir, 1e15),
        dark: toInt(g.resources && g.resources.dark, 1e15),
        gems: toInt(g.resources && g.resources.gems, 1e9)
      },
      claimed: ledgerHas(g, 'event:ny26:yearbook'),
      shared: !!(isObj(g.eventNy26) && g.eventNy26.shared === true)
    };
    return data;
  };

  E.yearbookText = function (save) {
    const y = E.yearbook(save);
    if (!y) return '';
    const parts = [];
    if (y.days > 0) parts.push('дней на острове — ' + y.days);
    parts.push('Цитадель ' + y.citadel);
    parts.push('уровень ' + y.level);
    parts.push('кубков ' + y.trophies + ' (' + y.league + ')');
    parts.push('боёв ' + y.battles + ', побед ' + y.wins);
    parts.push('звёзд Похода ' + y.pveStars);
    parts.push('достижений ' + y.achievements);
    return 'Небесная летопись 2026: ' + parts.join(', ') + '.';
  };

  /* ---------------- разбор ключей и локальная выдача ---------------- */

  function specForKey(key) {
    const k = String(key == null ? '' : key);
    let m = /^event:ny26:door:(\d{1,2})$/.exec(k);
    if (m) {
      const n = Number(m[1]);
      const door = DOORS[n - 1];
      if (!door) return { ok: false, error: 'unknown_reward' };
      return {
        ok: true, kind: 'event_door', id: 'door:' + n, key: 'event:ny26:door:' + n,
        reward: cleanReward(door.reward), door: n, doorDay: door.dayKey,
        cosmetic: door.cosmetic ? clone(door.cosmetic) : null
      };
    }
    m = /^event:ny26:track:([0-9]{1,4})$/.exec(k);
    if (m) {
      let tier = null;
      const raw = Number(m[1]);
      if (raw >= 1 && raw <= TRACK.length) tier = TRACK[raw - 1];
      if (!tier) {
        for (const t of TRACK) if (t.threshold === raw) tier = t;
      }
      if (!tier) return { ok: false, error: 'unknown_reward' };
      return {
        ok: true, kind: 'event_track', id: 'track:' + tier.tier,
        key: 'event:ny26:track:' + tier.tier,
        reward: cleanReward(tier.reward), tier: tier.tier, threshold: tier.threshold,
        cosmetic: tier.cosmetic ? clone(tier.cosmetic) : null
      };
    }
    m = /^event:ny26:snow:([a-z0-9_]+)$/.exec(k);
    if (m) {
      const id = m[1];
      if (id === 'all') {
        return {
          ok: true, kind: 'event_snow_all', id: 'snow:all', key: 'event:ny26:snow:all',
          reward: cleanReward(SNOW_ALL.reward), cosmetic: clone(SNOW_ALL.cosmetic)
        };
      }
      let found = null;
      for (const s of SNOWFLAKES) if (s.id === id) { found = s; break; }
      if (!found) return { ok: false, error: 'unknown_reward' };
      return {
        ok: true, kind: 'event_snow', id: 'snow:' + id, key: 'event:ny26:snow:' + id,
        snowId: id, reward: cleanReward(found.reward)
      };
    }
    if (k === 'event:ny26:yearbook') {
      return {
        ok: true, kind: 'event_yearbook', id: 'yearbook', key: 'event:ny26:yearbook',
        reward: cleanReward(YEARBOOK.reward), cosmetic: clone(YEARBOOK.cosmetic)
      };
    }
    const NA = root.Sky && root.Sky.NyActivities;
    if (NA && typeof NA.specForKey === 'function') {
      const actSpec = NA.specForKey(k);
      if (actSpec) return actSpec;
    }
    return { ok: false, error: 'bad_key' };
  }
  E.specForKey = specForKey;

  function unavailableError(st) {
    if (!st || !st.enabled || st.phase === 'disabled') return 'event_disabled';
    if (st.phase === 'upcoming') return 'event_upcoming';
    return 'event_ended';
  }

  function localEligible(spec, g) {
    const st = E.state();
    if (!st.enabled || (st.phase !== 'active' && st.phase !== 'catchup')) {
      return { ok: false, error: unavailableError(st) };
    }
    if (!g) return { ok: false, error: 'no_game' };
    if (spec.kind === 'event_door') {
      if (st.dayKey < spec.doorDay) return { ok: false, error: 'door_future' };
      return { ok: true };
    }
    if (spec.kind === 'event_track') {
      if (!isObj(g.eventNy26)) return { ok: false, error: 'no_baseline' };
      if (E.points(g) < spec.threshold) return { ok: false, error: 'not_eligible' };
      return { ok: true };
    }
    if (spec.kind === 'event_snow') {
      if (!snowCondition(g, spec.snowId)) return { ok: false, error: 'not_eligible' };
      return { ok: true };
    }
    if (spec.kind === 'event_snow_all') {
      for (const s of SNOWFLAKES) {
        if (!ledgerHas(g, 'event:ny26:snow:' + s.id)) return { ok: false, error: 'not_eligible' };
      }
      return { ok: true };
    }
    if (spec.kind === 'event_yearbook') {
      if (ledgerHas(g, spec.key)) return { ok: true };
      return { ok: true };
    }
    if (spec.kind === 'event_drift' || spec.kind === 'event_boss') {
      const NA = root.Sky && root.Sky.NyActivities;
      if (NA && typeof NA.localEligible === 'function') return NA.localEligible(spec, g);
      return { ok: false, error: 'not_eligible' };
    }
    return { ok: false, error: 'bad_key' };
  }

  function localFallback(key) {
    const spec = specForKey(key);
    if (!spec.ok) return { ok: false, error: spec.error };
    const g = game();
    if (!g) return { ok: false, error: 'no_game', reward: spec.reward };
    if (ledgerHas(g, spec.key)) {
      return { ok: true, already: true, key: spec.key, reward: spec.reward, offline: true };
    }
    const elig = localEligible(spec, g);
    if (!elig.ok) return { ok: false, error: elig.error, key: spec.key, reward: spec.reward };
    const R = root.Sky && root.Sky.Rewards;
    if (!R || typeof R.grantOnce !== 'function') {
      return { ok: false, error: 'no_rewards', key: spec.key, reward: spec.reward };
    }
    const meta = { kind: spec.kind, id: spec.id, event: EVENT_ID, source: 'event' };
    const res = R.grantOnce(spec.key, spec.reward, meta);
    if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'grant_failed', key: spec.key, reward: spec.reward };
    const S = stateApi();
    try { if (S && typeof S.changed === 'function') S.changed(); } catch (e) { /* ignore */ }
    emitChanged('claim');
    return {
      ok: true, already: !!res.already, key: spec.key,
      reward: spec.reward, offline: true, _fallback: true
    };
  }

  function economyReady() {
    try {
      const Eco = root.Sky && root.Sky.Economy;
      return !!(Eco && typeof Eco.tryClaim === 'function' && typeof Eco.ready === 'function' && Eco.ready());
    } catch (e) { return false; }
  }

  function claimKey(key, localFn) {
    const spec = specForKey(key);
    if (!spec.ok) return Promise.resolve({ ok: false, error: spec.error });
    const st = E.state();
    if (!st.enabled || (st.phase !== 'active' && st.phase !== 'catchup')) {
      return Promise.resolve({
        ok: false, error: unavailableError(st),
        key: spec.key
      });
    }
    E.ensureBaseline();
    if (economyReady()) {
      try {
        const p = root.Sky.Economy.tryClaim(spec.key, null, function () { return localFallback(spec.key); });
        if (p && typeof p.then === 'function') {
          return p.then(function (r) {
            if (r && r._fallback) r.offline = true;
            return r || { ok: false, error: 'claim_failed' };
          }, function () { return localFallback(spec.key); });
        }
        return Promise.resolve(p || localFallback(spec.key));
      } catch (e) { /* fallback below */ }
    }
    return Promise.resolve(localFallback(spec.key));
  }

  E.claimDoor = function (n) {
    const num = Math.floor(Number(n));
    if (!Number.isInteger(num) || num < 1 || num > DOORS_COUNT) {
      return Promise.resolve({ ok: false, error: 'unknown_reward' });
    }
    const door = DOORS[num - 1];
    const key = 'event:ny26:door:' + num;
    const g = game();
    if (g && ledgerHas(g, key)) {
      return Promise.resolve({ ok: true, already: true, key: key, reward: cleanReward(door.reward) });
    }
    const st = E.state();
    if (!st.enabled || (st.phase !== 'active' && st.phase !== 'catchup')) {
      return Promise.resolve({ ok: false, error: unavailableError(st), key: key });
    }
    if (st.dayKey < door.dayKey) {
      return Promise.resolve({ ok: false, error: 'door_future', key: key });
    }
    const late = st.dayKey > door.dayKey || st.phase === 'catchup';
    return claimKey(key).then(function (res) {
      if (res && res.ok && !res.already) {
        track('advent_open', {
          day: num,
          late: late ? 1 : 0,
          catchup: st.phase === 'catchup' ? 1 : 0,
          phase: st.phase
        });
        emitVisual('doorOpen', { n: num, reward: cleanReward(door.reward), cosmetic: door.cosmetic });
        emitChanged('door');
      }
      return res;
    });
  };

  E.claimTier = function (tier) {
    const num = Math.floor(Number(tier));
    const t = num >= 1 && num <= TRACK.length ? TRACK[num - 1] : null;
    if (!t) return Promise.resolve({ ok: false, error: 'unknown_reward' });
    const key = 'event:ny26:track:' + t.tier;
    const g = game();
    if (g && ledgerHas(g, key)) {
      return Promise.resolve({ ok: true, already: true, key: key, reward: cleanReward(t.reward) });
    }
    const st = E.state();
    if (!st.enabled || (st.phase !== 'active' && st.phase !== 'catchup')) {
      return Promise.resolve({ ok: false, error: unavailableError(st), key: key });
    }
    E.ensureBaseline();
    const pts = E.points();
    if (pts < t.threshold) {
      return Promise.resolve({ ok: false, error: 'not_eligible', reason: 'points', key: key });
    }
    return claimKey(key).then(function (res) {
      if (res && res.ok && !res.already) {
        track('event_track_claim', { tier: t.tier, threshold: t.threshold });
        emitVisual('trackClaim', { tier: t.tier, reward: cleanReward(t.reward), cosmetic: t.cosmetic });
        emitChanged('track');
      }
      return res;
    });
  };

  E.claimSnow = function (id) {
    const snowId = String(id == null ? '' : id);
    if (snowId === 'all') {
      const key = 'event:ny26:snow:all';
      return claimKey(key).then(function (res) {
        if (res && res.ok && !res.already) {
          track('event_collection_unlock', { id: 'all', complete: true });
          emitVisual('snowComplete', { reward: cleanReward(SNOW_ALL.reward), cosmetic: SNOW_ALL.cosmetic });
          emitChanged('snow');
        }
        return res;
      });
    }
    let found = null;
    for (const s of SNOWFLAKES) if (s.id === snowId) { found = s; break; }
    if (!found) return Promise.resolve({ ok: false, error: 'unknown_reward' });
    const key = 'event:ny26:snow:' + snowId;
    const g = game();
    if (g && ledgerHas(g, key)) {
      return Promise.resolve({ ok: true, already: true, key: key, reward: cleanReward(found.reward) });
    }
    if (!snowCondition(g, snowId)) {
      return Promise.resolve({ ok: false, error: 'not_eligible', reason: 'condition', key: key });
    }
    return claimKey(key).then(function (res) {
      if (res && res.ok && !res.already) {
        track('event_collection_unlock', { id: snowId, complete: false });
        emitVisual('snowflake', { id: snowId, reward: cleanReward(found.reward) });
        emitChanged('snow');
      }
      return res;
    });
  };

  E.claimYearbook = function () {
    const key = 'event:ny26:yearbook';
    const g = game();
    if (g && ledgerHas(g, key)) {
      return Promise.resolve({ ok: true, already: true, key: key, reward: cleanReward(YEARBOOK.reward) });
    }
    return claimKey(key).then(function (res) {
      if (res && res.ok && !res.already) {
        track('event_collection_unlock', { id: 'yearbook', complete: false });
        emitVisual('yearbook', { reward: cleanReward(YEARBOOK.reward), cosmetic: YEARBOOK.cosmetic });
        emitChanged('yearbook');
      }
      return res;
    });
  };

  E.markShared = function () {
    const g = game();
    if (!g) return false;
    const st = E.state();
    if (!st.enabled || (st.phase !== 'active' && st.phase !== 'catchup')) return false;
    E.ensureBaseline(g);
    if (!isObj(g.eventNy26)) return false;
    if (g.eventNy26.shared === true) return true;
    g.eventNy26.shared = true;
    const S = stateApi();
    try { if (S && typeof S.changed === 'function') S.changed(); } catch (e) { /* ignore */ }
    emitChanged('share');
    return true;
  };

  E.isShared = function () {
    const g = game();
    return !!(g && isObj(g.eventNy26) && g.eventNy26.shared === true);
  };

  /* ---------------- «Забрать всё» и бейджи ---------------- */

  E.claimableKeys = function (save) {
    const g = game(save);
    const st = E.state();
    const out = [];
    if (!g || !st.enabled || (st.phase !== 'active' && st.phase !== 'catchup')) return out;
    // Двери
    const doors = E.doors(g);
    for (const d of doors) {
      if (!d.available || d.claimed) continue;
      out.push({ key: d.key, kind: 'event_door', id: 'door:' + d.n, gems: d.reward.gems, reward: d.reward });
    }
    // Тиры
    const tiers = E.track(g);
    for (const t of tiers) {
      if (!t.ready) continue;
      out.push({ key: t.key, kind: 'event_track', id: 'track:' + t.tier, gems: t.reward.gems, reward: t.reward });
    }
    // Снежинки
    const snow = E.snow(g);
    for (const s of snow.items) {
      if (!s.ready) continue;
      out.push({ key: s.key, kind: 'event_snow', id: 'snow:' + s.id, gems: s.reward.gems, reward: s.reward });
    }
    if (snow.allReady) {
      out.push({ key: 'event:ny26:snow:all', kind: 'event_snow_all', id: 'snow:all', gems: 0, reward: snow.all.reward });
    }
    // Летопись
    if (!ledgerHas(g, 'event:ny26:yearbook')) {
      out.push({ key: 'event:ny26:yearbook', kind: 'event_yearbook', id: 'yearbook', gems: YEARBOOK.reward.gems, reward: cleanReward(YEARBOOK.reward) });
    }
    // Сугробы (10/20/30) и босс «Остров Метели»
    const NA = root.Sky && root.Sky.NyActivities;
    if (NA && typeof NA.claimableKeys === 'function') {
      const extra = NA.claimableKeys(g);
      if (Array.isArray(extra)) for (const it of extra) out.push(it);
    }
    return out;
  };

  E.readySummary = function (save) {
    const st = E.state();
    const g = game(save);
    const list = E.claimableKeys(g);
    let gems = 0;
    let count = 0;
    for (const item of list) {
      count += 1;
      gems += Math.max(0, Number(item.gems) || 0);
    }
    const y = g ? E.yearbook(g) : null;
    const doors = g ? E.doors(g) : [];
    const track = g ? E.track(g) : [];
    const snow = g ? E.snow(g) : { claimedCount: 0, items: [] };
    const pts = E.pointsInfo(g);
    let dr = null;
    let bs = null;
    try { if (g && typeof E.drifts === 'function') dr = E.drifts(g); } catch (e) { dr = null; }
    try { if (g && typeof E.boss === 'function') bs = E.boss(g); } catch (e) { bs = null; }
    return {
      enabled: st.enabled,
      phase: st.phase,
      active: st.enabled && (st.phase === 'active' || st.phase === 'catchup'),
      ready: count,
      gems: gems,
      doorsClaimed: doors.filter(function (d) { return d.claimed; }).length,
      doorsTotal: DOORS_COUNT,
      doorsAvailable: doors.filter(function (d) { return d.available && !d.claimed; }).length,
      points: pts.points,
      tier: track.filter(function (t) { return t.reached; }).length,
      tiersTotal: TRACK.length,
      snowClaimed: snow.claimedCount,
      snowTotal: SNOWFLAKES.length,
      snowAll: !!snow.allClaimedReward,
      yearbookClaimed: !!(y && y.claimed),
      shared: !!(y && y.shared),
      driftsToday: dr ? dr.clearedToday : 0,
      driftsPerDay: dr ? dr.perDay : 3,
      driftsTotal: dr ? dr.total : 0,
      driftsNext: dr ? dr.nextMilestone : 10,
      driftReady: !!(dr && dr.readyMilestones && dr.readyMilestones.length),
      driftMilestones: dr ? dr.claimedMilestones.length : 0,
      bossStars: bs ? bs.stars : 0,
      bossBest: bs ? bs.best : 0,
      bossAttempts: bs ? bs.attempts : 0,
      bossClaimed: !!(bs && bs.claimed),
      bossReady: !!(bs && bs.ready),
      bossAvailable: !!(bs && bs.available),
      bossState: bs ? bs.windowState : 'disabled',
      bossTh: bs ? bs.th : 1
    };
  };

  function localClaimAll() {
    const list = E.claimableKeys();
    const out = { ok: true, count: 0, gems: 0, offline: true, results: [] };
    for (const item of list) {
      const r = localFallback(item.key);
      out.results.push(r);
      if (r && r.ok && !r.already) {
        out.count += 1;
        out.gems += Math.max(0, Number(r.reward && r.reward.gems) || 0);
      }
    }
    return out;
  }

  E.claimAllReady = function (opts) {
    const o = opts || {};
    const list = E.claimableKeys();
    if (!list.length) return { ok: true, count: 0, gems: 0, results: [] };
    if (o.localOnly || !economyReady()) return localClaimAll();
    const Eco = root.Sky && root.Sky.Economy;
    let p;
    try { p = Eco.claimAll(list.map(function (x) { return { key: x.key }; })); }
    catch (e) { return localClaimAll(); }
    if (!p || typeof p.then !== 'function') return localClaimAll();
    return p.then(function (res) {
      if (!res || res.ok === false) {
        if (res && res.network) return localClaimAll();
        return { ok: false, error: (res && res.error) || 'claim_failed', count: 0, gems: 0, results: [] };
      }
      const results = Array.isArray(res.results) ? res.results : [];
      let count = 0;
      let gems = 0;
      for (const r of results) {
        if (!r || r.ok !== true || r.already) continue;
        count += 1;
        gems += Math.max(0, Number(r.reward && r.reward.gems) || 0);
      }
      emitChanged('claim-all');
      return { ok: true, count: count, gems: gems, results: results, rev: res.rev, save: res.save };
    }, function () { return localClaimAll(); });
  };

  /* ---------------- визуальные хуки для будущей волны ---------------- */

  E.onVisual = function (name, fn) {
    if (typeof name !== 'string' || !name || typeof fn !== 'function') return false;
    (visualHandlers[name] = visualHandlers[name] || []).push(fn);
    return true;
  };
  function emitVisual(name, payload) {
    const list = visualHandlers[name] || [];
    for (const fn of list) {
      try { fn(payload || {}); } catch (e) { /* визуал не должен ломать награды */ }
    }
    try {
      if (root.Sky && root.Sky.Bus && typeof root.Sky.Bus.emit === 'function') {
        root.Sky.Bus.emit('event:visual', { name: name, payload: payload || {} });
      }
    } catch (e) { /* ignore */ }
  }
  E.emitVisual = emitVisual;
  E.emitChanged = emitChanged;
  E.claimKey = claimKey;
  E.isVisualActive = function () {
    const st = E.state();
    return !!(st.enabled && st.phase === 'active');
  };

  /* ---------------- синхронизация и инициализация ---------------- */

  E.refresh = function () {
    const Eco = root.Sky && root.Sky.Economy;
    if (Eco && typeof Eco.syncTime === 'function') {
      try {
        return Promise.resolve(Eco.syncTime(true)).then(function () { return E.state(); });
      } catch (e) { /* fallthrough */ }
    }
    return Promise.resolve(E.state());
  };

  E.init = function () {
    E.bind();
    if (!cached) cached = loadCache();
    E.ensureBaseline();
    const Eco = root.Sky && root.Sky.Economy;
    if (Eco && typeof Eco.syncTime === 'function') {
      try { Eco.syncTime(true); } catch (e) { /* ignore */ }
    }
    return E.state();
  };

  E.bind = function () {
    if (bound) return;
    bound = true;
    try {
      const Bus = root.Sky && root.Sky.Bus;
      if (Bus && typeof Bus.on === 'function') {
        Bus.on('game:changed', function () { scheduleBaseline(); });
        Bus.on('cloud:remote', function () {
          scheduleBaseline();
          if (typeof E.refresh === 'function') { try { E.refresh(); } catch (e) { /* ignore */ } }
        });
        Bus.on('game:reset', function () {
          scheduleBaseline();
          emitChanged('reset');
        });
      }
    } catch (e) { /* ignore */ }
    try {
      if (root && typeof root.addEventListener === 'function') {
        root.addEventListener('online', function () { try { E.refresh(); } catch (e) { /* ignore */ } });
      }
    } catch (e) { /* ignore */ }
  };

  E._resetForTests = function () {
    cached = null;
    bound = false;
    baselineTimer = 0;
    for (const k in visualHandlers) delete visualHandlers[k];
    try {
      const ls = root.localStorage;
      if (ls && typeof ls.removeItem === 'function') {
        ls.removeItem(LS_CFG);
        ls.removeItem(LS_INTRO);
      }
    } catch (e) { /* ignore */ }
  };

  E.LS_CFG = LS_CFG;
  E.LS_INTRO = LS_INTRO;
  E.EVENT_ID = EVENT_ID;
  E._catalog = { doors: DOORS, track: TRACK, snowflakes: SNOWFLAKES };
  E._snapshot = snapshot;
})();
