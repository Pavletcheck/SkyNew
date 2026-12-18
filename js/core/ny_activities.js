/* SkyNew — клиентские активности события «Зимний караван / Снежные маяки»:
 *   • «Снежные сугробы» — 3 детерминированных сугроба в московский день;
 *   • «Остров Метели» — временный босс Похода 25.12.2026–14.01.2027 (МСК).
 *
 * Загружается после js/core/events.js и добавляет методы в Sky.Events:
 *   Sky.Events.drifts(save) / syncDrifts(save) / clearDrift(index)
 *   Sky.Events.claimDriftMilestone(m) / onBuildingPlaced(x,y,w,h)
 *   Sky.Events.boss(save) / startBoss() / onBossBattleResult(res) / claimBossReward()
 * Плюс Sky.NyActivities — чистые помощники (детерминированные клетки,
 * нормализация additive-полей, уровень босса).
 *
 * Награды идут через существующие ключи ledger event:ny26:drift:<10|20|30>
 * и event:ny26:boss (сервер проверяет факт/счётчик, офлайн — Rewards.grantOnce).
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const NA = root.Sky.NyActivities = root.Sky.NyActivities || {};
  const E = root.Sky.Events || null;

  const DRIFTS_PER_DAY = 3;
  const DRIFT_POINTS = 3;
  const DRIFT_XP = 5;
  const DRIFT_STEP = 10;
  const DRIFT_MAX_MILESTONES = 3;
  const DRIFT_MILESTONES = [10, 20, 30];
  const MAX_COORD = 200;
  const MAX_COUNT = 100000;
  const MAX_TS = 4102444800000;

  const BOSS_STARTS_AT = Date.parse('2026-12-25T00:00:00+03:00');
  const BOSS_KEY = 'event:ny26:boss';
  const BOSS_LEVEL_BASE = 900;
  const BOSS_REWARD = { gems: 10, gold: 0, elixir: 0, dark: 0, xp: 60 };
  const BOSS_COSMETIC = { kind: 'badge', id: 'badge_ny_metel', title: 'Покоритель Метели' };

  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function clone(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; } }
  function toNonNegInt(v, cap) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return 0;
    const m = Math.floor(n);
    return cap != null ? Math.min(cap, m) : m;
  }
  function cleanReward(r) {
    const src = isObj(r) ? r : {};
    return {
      gems: toNonNegInt(src.gems, 1e9),
      gold: toNonNegInt(src.gold, 1e12),
      elixir: toNonNegInt(src.elixir, 1e12),
      dark: toNonNegInt(src.dark, 1e12),
      xp: toNonNegInt(src.xp, 1e9)
    };
  }
  function stateApi() { return root.Sky && root.Sky.State ? root.Sky.State : null; }
  function game(save) {
    if (save) return isObj(save.game) && !isObj(save.rewardLedger) ? save.game : save;
    const S = stateApi();
    return S && S.game ? S.game : null;
  }
  function ledgerHas(g, key) {
    const l = g && isObj(g.rewardLedger) ? g.rewardLedger : null;
    return !!(l && hasOwn(l, key) && l[key]);
  }
  function scheduleSave() {
    try {
      const S = stateApi();
      if (S && typeof S.scheduleSave === 'function') S.scheduleSave();
    } catch (e) { /* ignore */ }
  }
  function notifyChanged() {
    try {
      const S = stateApi();
      if (S && typeof S.changed === 'function') S.changed();
    } catch (e) { /* ignore */ }
  }
  function track(name, props) {
    try {
      if (root.Sky && root.Sky.Track && typeof root.Sky.Track.event === 'function') {
        root.Sky.Track.event(name, props || {});
      }
    } catch (e) { /* ignore */ }
  }
  function emitVisual(name, payload) {
    try {
      if (E && typeof E.emitVisual === 'function') E.emitVisual(name, payload || {});
    } catch (e) { /* ignore */ }
  }

  /* ---------------- нормализация additive-полей ---------------- */

  function defaultDrifts() { return { day: '', cells: [], cleared: [], total: 0 }; }
  function defaultBoss() { return { stars: 0, best: 0, attempts: 0, last: 0 }; }

  function normalizeDrifts(raw) {
    const out = defaultDrifts();
    if (!isObj(raw)) return out;
    if (typeof raw.day === 'string' && (raw.day === '' || /^\d{4}-\d{2}-\d{2}$/.test(raw.day))) {
      out.day = raw.day.slice(0, 10);
    }
    if (Array.isArray(raw.cells)) {
      const seen = {};
      for (const c of raw.cells) {
        if (out.cells.length >= DRIFTS_PER_DAY) break;
        if (!Array.isArray(c) || c.length !== 2) continue;
        const x = Number(c[0]);
        const y = Number(c[1]);
        if (!Number.isFinite(x) || !Number.isFinite(y) ||
            Math.floor(x) !== x || Math.floor(y) !== y ||
            x < 0 || y < 0 || x > MAX_COORD || y > MAX_COORD) continue;
        const key = x + ',' + y;
        if (hasOwn(seen, key)) continue;
        seen[key] = true;
        out.cells.push([x, y]);
      }
    }
    if (Array.isArray(raw.cleared)) {
      const seen = {};
      for (const v of raw.cleared) {
        if (out.cleared.length >= DRIFTS_PER_DAY) break;
        const n = Number(v);
        if (!Number.isFinite(n) || Math.floor(n) !== n || n < 0 || n >= DRIFTS_PER_DAY) continue;
        if (hasOwn(seen, n)) continue;
        seen[n] = true;
        out.cleared.push(n);
      }
      out.cleared.sort(function (a, b) { return a - b; });
    }
    out.total = toNonNegInt(raw.total, MAX_COUNT);
    return out;
  }

  function normalizeBoss(raw) {
    const out = defaultBoss();
    if (!isObj(raw)) return out;
    out.stars = clamp(toNonNegInt(raw.stars, 3), 0, 3);
    out.best = clamp(toNonNegInt(raw.best, 100), 0, 100);
    out.attempts = toNonNegInt(raw.attempts, MAX_COUNT);
    out.last = toNonNegInt(raw.last, MAX_TS);
    return out;
  }

  NA.normalizeDrifts = normalizeDrifts;
  NA.normalizeBoss = normalizeBoss;
  NA.defaultDrifts = defaultDrifts;
  NA.defaultBoss = defaultBoss;

  /* ---------------- детерминированные сугробы ---------------- */

  function gridSize() {
    const C = root.Sky && root.Sky.Config;
    const g = Number(C && C.GRID);
    return Number.isFinite(g) && g > 0 ? Math.floor(g) : 44;
  }

  function hash32(str) {
    let h = 2166136261 >>> 0;
    const s = String(str == null ? '' : str);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildingSize(b) {
    const D = root.Sky && root.Sky.Data && root.Sky.Data.buildings;
    const def = b && D && D[b.type];
    const sz = def && Array.isArray(def.size) ? def.size : null;
    if (sz) return [Math.max(1, sz[0] | 0), Math.max(1, sz[1] | 0)];
    if (b && b.type === 'citadel') return [4, 4];
    return [1, 1];
  }

  function occupiedMask(save) {
    const G = gridSize();
    const occ = new Uint8Array(G * G);
    const mark = function (x0, y0, w, h) {
      for (let y = y0; y < y0 + h; y++) {
        if (y < 0 || y >= G) continue;
        for (let x = x0; x < x0 + w; x++) {
          if (x < 0 || x >= G) continue;
          occ[y * G + x] = 1;
        }
      }
    };
    const g = isObj(save) ? save : {};
    const buildings = Array.isArray(g.buildings) ? g.buildings : [];
    for (const b of buildings) {
      if (!b) continue;
      const sz = buildingSize(b);
      mark(Number(b.x) || 0, Number(b.y) || 0, sz[0], sz[1]);
    }
    const obstacles = Array.isArray(g.obstacles) ? g.obstacles : [];
    for (const o of obstacles) {
      if (!o) continue;
      mark(Number(o.x) || 0, Number(o.y) || 0, 1, 1);
    }
    return occ;
  }

  function playerSeedOf(save) {
    if (isObj(save) && typeof save.playerId === 'string' && save.playerId) return save.playerId;
    return 'local';
  }

  /* Три свободные клетки на день: сид = день + playerId, занятые клетки
     (здания/препятствия/Цитадель) исключаются. Чистая функция. */
  function generateDriftCells(save, dayKey) {
    const G = gridSize();
    const occ = occupiedMask(save);
    const free = [];
    for (let y = 0; y < G; y++) {
      for (let x = 0; x < G; x++) {
        if (!occ[y * G + x]) free.push([x, y]);
      }
    }
    if (free.length <= DRIFTS_PER_DAY) return free.slice(0, DRIFTS_PER_DAY);
    const rng = mulberry32(hash32('ny26:drift:' + String(dayKey || '') + ':' + playerSeedOf(save)));
    for (let i = free.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = free[i]; free[i] = free[j]; free[j] = t;
    }
    return free.slice(0, DRIFTS_PER_DAY);
  }
  NA.generateDriftCells = generateDriftCells;
  NA.occupiedMask = occupiedMask;

  function activeOf(st) {
    return !!(st && st.enabled && st.phase === 'active');
  }
  function liveOf(st) {
    return !!(st && st.enabled && (st.phase === 'active' || st.phase === 'catchup'));
  }

  function ensureDrifts(g, st, mutate) {
    if (!isObj(g)) return defaultDrifts();
    if (!isObj(g.eventNy26)) {
      if (liveOf(st) && E && typeof E.ensureBaseline === 'function') {
        try { E.ensureBaseline(g); } catch (e) { /* ignore */ }
      }
    }
    if (!isObj(g.eventNy26)) return defaultDrifts();
    let dr = normalizeDrifts(g.eventNy26.drifts);
    const active = activeOf(st);
    if (active && dr.day !== st.dayKey) {
      const next = {
        day: st.dayKey,
        cells: generateDriftCells(g, st.dayKey),
        cleared: [],
        total: dr.total
      };
      if (mutate) {
        g.eventNy26.drifts = next;
        scheduleSave();
      }
      return next;
    }
    if (mutate) g.eventNy26.drifts = dr;
    return dr;
  }

  function driftKey(m) { return 'event:ny26:drift:' + m; }

  function driftsInfo(save, mutate) {
    const g = game(save);
    const st = E ? E.state() : { enabled: false, phase: 'disabled' };
    const dr = ensureDrifts(g, st, !!mutate);
    const cleared = dr.cleared.slice();
    const active = activeOf(st);
    const live = liveOf(st);
    const cells = [];
    let clearedToday = 0;
    // Вне активной фазы (catchup/ended/disabled) сугробы не показываем:
    // в догон остаются только счётчик total и доступные награды 10/20/30.
    if (active && dr.day === st.dayKey) {
      for (let i = 0; i < dr.cells.length; i++) {
        const c = dr.cells[i];
        const done = cleared.indexOf(i) >= 0;
        if (done) clearedToday++;
        cells.push({ index: i, x: c[0], y: c[1], cleared: done });
      }
    }
    const claimedMilestones = [];
    for (const m of DRIFT_MILESTONES) {
      if (g && ledgerHas(g, driftKey(m))) claimedMilestones.push(m);
    }
    const readyMilestones = [];
    for (const m of DRIFT_MILESTONES) {
      if (dr.total >= m && claimedMilestones.indexOf(m) < 0 && live) readyMilestones.push(m);
    }
    let nextMilestone = null;
    for (const m of DRIFT_MILESTONES) {
      if (dr.total < m) { nextMilestone = m; break; }
    }
    return {
      key: 'drifts',
      day: dr.day,
      todayKey: st.dayKey || '',
      cells: cells,
      cleared: cleared,
      clearedToday: clearedToday,
      total: dr.total,
      perDay: DRIFTS_PER_DAY,
      nextMilestone: nextMilestone,
      pointsPerClear: DRIFT_POINTS,
      xpPerClear: DRIFT_XP,
      milestones: DRIFT_MILESTONES.slice(),
      claimedMilestones: claimedMilestones,
      readyMilestones: readyMilestones,
      canClearToday: active && clearedToday < cells.length,
      canClear: !!(g && active && cells.length > 0 && cells.some(function (c) { return !c.cleared; })),
      active: active,
      phase: st.phase || 'disabled',
      spawns: active
    };
  }

  /* ---------------- босс «Остров Метели» ---------------- */

  function playerTH(g) {
    const S = stateApi();
    try { if (S && typeof S.thLevel === 'function') return clamp(Math.floor(Number(S.thLevel()) || 1), 1, 10); } catch (e) { /* fallback */ }
    let best = 1;
    const list = g && Array.isArray(g.buildings) ? g.buildings : [];
    for (const b of list) {
      if (!b || b.type !== 'citadel') continue;
      const lv = Math.floor(Number(b.level) || 1);
      if (lv > best) best = lv;
    }
    return clamp(best, 1, 10);
  }

  function buildBossLevel(arg) {
    let th = 1;
    if (typeof arg === 'number') th = clamp(Math.round(arg) || 1, 1, 10);
    else th = playerTH(game(arg));
    const id = BOSS_LEVEL_BASE + th;
    let seed = hash32('ny26:metel:boss:th:' + th);
    if (!seed) seed = 7919;
    return {
      id: id,
      eventBoss: 'ny2026',
      th: th,
      region: 0,
      regionName: 'Остров Метели',
      name: 'Остров Метели',
      params: 5,
      archetypeId: '',
      role: 'boss',
      seed: seed,
      loot: { gold: 0, elixir: 0, dark: 0 },
      firstReward: { gold: 0, elixir: 0, dark: 0, gems: 0 }
    };
  }
  NA.buildBossLevel = buildBossLevel;
  NA.bossKey = BOSS_KEY;

  function bossInfo(save) {
    const g = game(save);
    const st = E ? E.state() : { enabled: false, phase: 'disabled', now: Date.now() };
    const bs = g && isObj(g.eventNy26) ? normalizeBoss(g.eventNy26.boss) : defaultBoss();
    const endsAt = Number(st.endsAt) || 0;
    const catchupEndsAt = Number(st.catchupEndsAt) || 0;
    const now = Number(st.now) || 0;
    const enabled = !!st.enabled;
    const phase = st.phase || 'disabled';
    let windowState = 'ended';
    if (!enabled || phase === 'disabled') windowState = 'disabled';
    else if (phase === 'upcoming' || now < BOSS_STARTS_AT) windowState = 'upcoming';
    else if (phase === 'ended') windowState = 'ended';
    else if (phase === 'catchup') windowState = 'catchup';
    else if (endsAt && now > endsAt) windowState = 'ended';
    else windowState = 'active';
    const available = enabled && phase === 'active' && now >= BOSS_STARTS_AT && (!endsAt || now <= endsAt);
    const claimWindow = enabled && (phase === 'active' || phase === 'catchup') &&
      now >= BOSS_STARTS_AT && (!catchupEndsAt || now <= catchupEndsAt);
    const claimed = !!(g && ledgerHas(g, BOSS_KEY));
    const ready = claimWindow && bs.stars >= 3 && !claimed;
    const level = buildBossLevel(g);
    return {
      key: BOSS_KEY,
      phase: phase,
      windowState: windowState,
      available: available,
      claimWindow: claimWindow,
      startsAt: BOSS_STARTS_AT,
      endsAt: endsAt,
      catchupEndsAt: catchupEndsAt,
      stars: bs.stars,
      best: bs.best,
      attempts: bs.attempts,
      last: bs.last,
      claimed: claimed,
      ready: ready,
      th: level.th,
      levelId: level.id,
      seed: level.seed,
      level: level,
      reward: cleanReward(BOSS_REWARD),
      cosmetic: clone(BOSS_COSMETIC),
      mapVisible: enabled && now >= BOSS_STARTS_AT && (phase === 'active' || phase === 'catchup') &&
        (!catchupEndsAt || now <= catchupEndsAt)
    };
  }

  function armyReady() {
    try {
      if (root.Sky && root.Sky.Pve && typeof root.Sky.Pve.armyReady === 'function') {
        return !!root.Sky.Pve.armyReady();
      }
    } catch (e) { /* fallback */ }
    const g = game();
    const army = (g && g.army) || {};
    const units = (root.Sky && root.Sky.Data && root.Sky.Data.units) || {};
    for (const id in army) {
      if (!hasOwn(army, id) || (Number(army[id]) || 0) <= 0) continue;
      const def = units[id];
      if (def && def.kind === 'hero') continue;
      return true;
    }
    return false;
  }

  function startBoss() {
    const g = game();
    if (!g || !E) return { ok: false, error: 'no_game' };
    const st = E.state();
    if (!st.enabled || st.phase === 'disabled') return { ok: false, error: 'event_disabled' };
    if (st.phase === 'upcoming') return { ok: false, error: 'event_upcoming' };
    if (st.phase === 'ended') return { ok: false, error: 'event_ended' };
    if (st.phase === 'catchup') return { ok: false, error: 'boss_closed' };
    if (Number(st.now) < BOSS_STARTS_AT) return { ok: false, error: 'boss_upcoming' };
    if (Number(st.endsAt) && Number(st.now) > Number(st.endsAt)) return { ok: false, error: 'event_ended' };
    if (!armyReady()) return { ok: false, error: 'army' };
    try { if (E.ensureBaseline) E.ensureBaseline(g); } catch (e) { /* ignore */ }
    if (!isObj(g.eventNy26)) return { ok: false, error: 'no_baseline' };
    const b = normalizeBoss(g.eventNy26.boss);
    b.attempts = Math.min(MAX_COUNT, (b.attempts || 0) + 1);
    b.last = Math.floor(Number(st.now) || Date.now());
    g.eventNy26.boss = b;
    scheduleSave();
    const lv = buildBossLevel(playerTH(g));
    track('event_boss_start', { th: lv.th, attempt: b.attempts, stars: b.stars });
    try {
      if (root.Sky && root.Sky.Scenes && typeof root.Sky.Scenes.go === 'function') {
        const res = root.Sky.Scenes.go('battle', { th: lv.th, pve: lv, seed: lv.seed });
        if (res && res.ok === false) return { ok: false, error: 'scene_failed' };
      }
    } catch (e) {
      return { ok: false, error: 'scene_failed' };
    }
    return { ok: true, level: lv, attempt: b.attempts, th: lv.th };
  }

  function onBossBattleResult(res) {
    const g = game();
    if (!g || !E) return null;
    const st = E.state();
    try { if (E.ensureBaseline) E.ensureBaseline(g); } catch (e) { /* ignore */ }
    if (!isObj(g.eventNy26)) return null;
    const prev = normalizeBoss(g.eventNy26.boss);
    res = res || {};
    const stars = clamp(Math.floor(Number(res.stars) || 0), 0, 3);
    const percent = clamp(Math.floor(Number(res.percent) || 0), 0, 100);
    const th = clamp(Math.floor(Number(res.th) || playerTH(g) || 1), 1, 10);
    const prevStars = prev.stars;
    const first = stars >= 3 && prevStars < 3;
    prev.stars = Math.max(prevStars, stars);
    prev.best = Math.max(prev.best || 0, percent);
    if (!(prev.attempts > 0)) prev.attempts = 1;
    prev.last = Math.floor(Number(st.now) || Date.now());
    g.eventNy26.boss = prev;
    let claim = null;
    if (stars >= 3 && !ledgerHas(g, BOSS_KEY)) claim = E.claimBossReward();
    scheduleSave();
    notifyChanged();
    track('event_boss_end', {
      th: th, stars: stars, win: stars > 0 ? 1 : 0, attempt: prev.attempts
    });
    const out = {
      ok: true,
      stars: stars,
      percent: percent,
      bestStars: prev.stars,
      bestPercent: prev.best,
      prevStars: prevStars,
      first: first,
      firstReward: first ? cleanReward(BOSS_REWARD) : null,
      reward: cleanReward(BOSS_REWARD),
      cosmetic: clone(BOSS_COSMETIC),
      attempt: prev.attempts,
      claimed: ledgerHas(g, BOSS_KEY),
      claim: claim,
      th: th,
      levelName: 'Остров Метели'
    };
    emitVisual('bossEnd', { stars: stars, first: first, th: th, attempt: prev.attempts });
    return out;
  }

  /* ---------------- выдача через ledger ---------------- */

  function specForKey(k) {
    const key = String(k == null ? '' : k);
    if (key === BOSS_KEY) {
      return {
        ok: true, kind: 'event_boss', id: 'boss', key: BOSS_KEY,
        reward: cleanReward(BOSS_REWARD), cosmetic: clone(BOSS_COSMETIC)
      };
    }
    if (key.indexOf('event:ny26:drift:') === 0) {
      const m = /^event:ny26:drift:(\d{1,3})$/.exec(key);
      if (!m) return { ok: false, error: 'unknown_reward' };
      const n = Number(m[1]);
      if (DRIFT_MILESTONES.indexOf(n) < 0) return { ok: false, error: 'unknown_reward' };
      return {
        ok: true, kind: 'event_drift', id: 'drift:' + n, key: driftKey(n),
        milestone: n, reward: cleanReward({ gems: 1 })
      };
    }
    return null;
  }

  function localEligible(spec, g) {
    if (!spec || !isObj(g)) return { ok: false, error: 'not_eligible' };
    if (spec.kind === 'event_drift') {
      const dr = isObj(g.eventNy26) ? normalizeDrifts(g.eventNy26.drifts) : defaultDrifts();
      if (dr.total < spec.milestone) return { ok: false, error: 'not_eligible', reason: 'drift_total' };
      return { ok: true };
    }
    if (spec.kind === 'event_boss') {
      const st = E ? E.state() : { now: Date.now() };
      if (Number(st.now) < BOSS_STARTS_AT) {
        return { ok: false, error: 'not_eligible', reason: 'boss_upcoming' };
      }
      const bs = isObj(g.eventNy26) ? normalizeBoss(g.eventNy26.boss) : defaultBoss();
      if (bs.stars < 3) return { ok: false, error: 'not_eligible', reason: 'boss_stars' };
      return { ok: true };
    }
    return { ok: false, error: 'bad_key' };
  }

  function claimableKeys(g) {
    const out = [];
    const st = E ? E.state() : { enabled: false };
    if (!g || !liveOf(st)) return out;
    const dr = isObj(g.eventNy26) ? normalizeDrifts(g.eventNy26.drifts) : defaultDrifts();
    for (const m of DRIFT_MILESTONES) {
      if (dr.total >= m && !ledgerHas(g, driftKey(m))) {
        out.push({
          key: driftKey(m), kind: 'event_drift', id: 'drift:' + m,
          gems: 1, reward: cleanReward({ gems: 1 })
        });
      }
    }
    if (Number(st.now) >= BOSS_STARTS_AT) {
      const bs = isObj(g.eventNy26) ? normalizeBoss(g.eventNy26.boss) : defaultBoss();
      if (bs.stars >= 3 && !ledgerHas(g, BOSS_KEY)) {
        out.push({
          key: BOSS_KEY, kind: 'event_boss', id: 'boss',
          gems: BOSS_REWARD.gems, reward: cleanReward(BOSS_REWARD)
        });
      }
    }
    return out;
  }

  function claimDriftMilestone(m) {
    const ms = Math.floor(Number(m));
    if (DRIFT_MILESTONES.indexOf(ms) < 0) return Promise.resolve({ ok: false, error: 'unknown_reward' });
    const key = driftKey(ms);
    const g = game();
    if (g && ledgerHas(g, key)) {
      return Promise.resolve({ ok: true, already: true, key: key, reward: cleanReward({ gems: 1 }) });
    }
    if (!E || typeof E.claimKey !== 'function') {
      return Promise.resolve({ ok: false, error: 'claim_unavailable', key: key });
    }
    let p;
    try { p = E.claimKey(key); } catch (e) { p = Promise.resolve({ ok: false, error: 'claim_failed', key: key }); }
    return Promise.resolve(p).then(function (r) {
      if (r && r.ok && !r.already) {
        track('drift_claim', { milestone: ms });
        emitVisual('driftClaim', { milestone: ms, reward: r.reward || { gems: 1 } });
      }
      return r;
    }, function () { return { ok: false, error: 'claim_failed', key: key }; });
  }

  function claimBossReward() {
    const g = game();
    if (g && ledgerHas(g, BOSS_KEY)) {
      return Promise.resolve({
        ok: true, already: true, key: BOSS_KEY,
        reward: cleanReward(BOSS_REWARD), cosmetic: clone(BOSS_COSMETIC)
      });
    }
    if (!E || typeof E.claimKey !== 'function') {
      return Promise.resolve({ ok: false, error: 'claim_unavailable', key: BOSS_KEY });
    }
    let p;
    try { p = E.claimKey(BOSS_KEY); } catch (e) { p = Promise.resolve({ ok: false, error: 'claim_failed', key: BOSS_KEY }); }
    return Promise.resolve(p).then(function (r) {
      if (r && r.ok && !r.already) {
        emitVisual('bossClaim', { reward: r.reward || cleanReward(BOSS_REWARD), cosmetic: clone(BOSS_COSMETIC) });
      }
      return r;
    }, function () { return { ok: false, error: 'claim_failed', key: BOSS_KEY }; });
  }

  function clearDriftInternal(index, opts) {
    const g = game();
    if (!g || !E) return { ok: false, error: 'no_game' };
    const st = E.state();
    if (!st.enabled || st.phase !== 'active') {
      return { ok: false, error: st.phase === 'catchup' ? 'event_catchup' : 'event_not_active' };
    }
    if (Number(st.now) < Number(st.startsAt) || Number(st.now) > Number(st.endsAt)) {
      return { ok: false, error: 'event_not_active' };
    }
    try { if (E.ensureBaseline) E.ensureBaseline(g); } catch (e) { /* ignore */ }
    if (!isObj(g.eventNy26)) return { ok: false, error: 'no_baseline' };
    const dr = ensureDrifts(g, st, true);
    const i = Math.floor(Number(index));
    if (!Number.isInteger(i) || i < 0 || i >= dr.cells.length) return { ok: false, error: 'no_drift' };
    if (dr.cleared.indexOf(i) >= 0) return { ok: false, error: 'already_cleared' };
    dr.cleared.push(i);
    dr.cleared.sort(function (a, b) { return a - b; });
    dr.total += 1;
    g.eventNy26.drifts = dr;

    let points = 0;
    try {
      if (typeof E.addExtraPoints === 'function') {
        E.addExtraPoints(DRIFT_POINTS);
        points = DRIFT_POINTS;
      } else {
        g.eventNy26.extraPoints = Math.min(400, (Number(g.eventNy26.extraPoints) || 0) + DRIFT_POINTS);
        points = DRIFT_POINTS;
      }
    } catch (e) { points = 0; }
    let xp = 0;
    try {
      const S = stateApi();
      if (S && typeof S.awardXp === 'function') {
        S.awardXp(DRIFT_XP, null, true);
        xp = DRIFT_XP;
      } else {
        g.xp = Math.max(0, Math.floor(Number(g.xp) || 0)) + DRIFT_XP;
        xp = DRIFT_XP;
      }
    } catch (e) { xp = 0; }
    scheduleSave();
    try {
      const S = stateApi();
      if (S && typeof S.changed === 'function') S.changed();
    } catch (e) { /* ignore */ }

    const total = dr.total;
    let milestone = null;
    let claim = null;
    if (total % DRIFT_STEP === 0 && (total / DRIFT_STEP) <= DRIFT_MAX_MILESTONES) {
      milestone = total;
      claim = claimDriftMilestone(milestone);
    }
    const by = opts && opts.by === 'build' ? 1 : 0;
    track('drift_clear', {
      index: i, total: total, today: dr.cleared.length, points: points, by: by
    });
    emitVisual('driftClear', {
      index: i, x: dr.cells[i] ? dr.cells[i][0] : 0, y: dr.cells[i] ? dr.cells[i][1] : 0,
      points: points, xp: xp, total: total, today: dr.cleared.length,
      milestone: milestone
    });
    return {
      ok: true, index: i, points: points, xp: xp,
      total: total, todayCleared: dr.cleared.length,
      milestone: milestone, claim: claim
    };
  }

  function onBuildingPlaced(x, y, w, h) {
    const g = game();
    if (!g || !E) return 0;
    if (!isObj(g.eventNy26) || !isObj(g.eventNy26.drifts)) return 0;
    const st = E.state();
    if (!st.enabled) return 0;
    const dr = normalizeDrifts(g.eventNy26.drifts);
    if (!dr.cells.length) return 0;
    const x0 = Math.floor(Number(x) || 0);
    const y0 = Math.floor(Number(y) || 0);
    const ww = Math.max(1, Math.floor(Number(w) || 1));
    const hh = Math.max(1, Math.floor(Number(h) || 1));
    let cleared = 0;
    for (let i = 0; i < dr.cells.length; i++) {
      if (dr.cleared.indexOf(i) >= 0) continue;
      const cx = dr.cells[i][0];
      const cy = dr.cells[i][1];
      if (cx < x0 || cx >= x0 + ww || cy < y0 || cy >= y0 + hh) continue;
      if (st.phase === 'active') {
        const r = clearDriftInternal(i, { by: 'build' });
        if (r && r.ok) cleared++;
      } else {
        // Вне активной фазы (catchup/ended и т.п.) просто помечаем сугроб
        // убранным, чтобы он не перекрывал здание, но НЕ увеличиваем
        // drifts.total и не начисляем очки/опыт.
        dr.cleared.push(i);
        dr.cleared.sort(function (a, b) { return a - b; });
        g.eventNy26.drifts = dr;
        cleared++;
      }
    }
    if (cleared) {
      scheduleSave();
      try {
        const S = stateApi();
        if (S && typeof S.changed === 'function') S.changed();
      } catch (e) { /* ignore */ }
    }
    return cleared;
  }

  NA.specForKey = specForKey;
  NA.localEligible = localEligible;
  NA.claimableKeys = claimableKeys;
  NA.driftsInfo = driftsInfo;
  NA.bossInfo = bossInfo;
  NA.startBoss = startBoss;
  NA.onBossBattleResult = onBossBattleResult;
  NA.clearDrift = clearDriftInternal;
  NA.claimDriftMilestone = claimDriftMilestone;
  NA.claimBossReward = claimBossReward;
  NA.BOSS_STARTS_AT = BOSS_STARTS_AT;
  NA.BOSS_KEY = BOSS_KEY;
  NA.BOSS_REWARD = BOSS_REWARD;
  NA.BOSS_COSMETIC = BOSS_COSMETIC;

  /* ---------------- методы Sky.Events ---------------- */

  if (E) {
    E.syncDrifts = function (save) {
      const g = game(save);
      const st = E.state();
      const dr = ensureDrifts(g, st, true);
      return dr;
    };
    E.drifts = function (save) { return driftsInfo(save, false); };
    E.clearDrift = function (index, opts) { return clearDriftInternal(index, opts); };
    E.onBuildingPlaced = function (x, y, w, h) { return onBuildingPlaced(x, y, w, h); };
    E.claimDriftMilestone = function (m) { return claimDriftMilestone(m); };
    E.boss = function (save) { return bossInfo(save); };
    E.startBoss = function () { return startBoss(); };
    E.onBossBattleResult = function (res) { return onBossBattleResult(res); };
    E.claimBossReward = function () { return claimBossReward(); };
  }
})();
