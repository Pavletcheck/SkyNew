/* SkyNew — серверное событие «Зимний караван / Снежные маяки» (ny2026).
 *
 * Источник правды по окну события (Москва, UTC+3), каталогу наград и
 * проверке условий. Подключается в server/economy.js (ключи event:ny26:*)
 * и server/payments.js / economy /time (поле event).
 *
 * Окно (МСК):
 *   20.12.2026 10:00 — 14.01.2027 23:59  active
 *   15.01.2027 00:00 — 18.01.2027 23:59  catchup (догон наград/дверей)
 *   после 18.01.2027 23:59                ended
 *
 * Kill switch: NY_EVENT_DISABLED=1 (fail-closed: состояние disabled,
 * выдача наград отклоняется, клиент прячет эффекты).
 * Тестовые часы: NY_EVENT_NOW (ISO/ms) работает только при NY_EVENT_TEST=1
 * и NODE_ENV !== 'production'; плюс _setNow(ms) для юнит-тестов.
 *
 * Награды только бесплатные и детерминированные: никаких покупок,
 * случайных наград и новой валюты. Косметика — только оформление.
 */
'use strict';

const timeModule = require('./time.js');
const cosmetics = require('./cosmetics.js');
const nyActivities = require('./ny_activities.js');

const EVENT_ID = 'ny2026';
const MSK_OFFSET_MS = 3 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

function mskMs(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) throw new Error('events: bad date ' + iso);
  return t;
}

const STARTS_AT = mskMs('2026-12-20T10:00:00+03:00');
const ENDS_AT = mskMs('2027-01-14T23:59:59.999+03:00');
const CATCHUP_ENDS_AT = mskMs('2027-01-18T23:59:59.999+03:00');
const DOORS_START_DAY = '2026-12-20';
const DOORS_COUNT = 25;
const MAX_EXTRA_POINTS = 400;

let testNowMs = null;

function parseNowValue(value) {
  if (value == null) return NaN;
  const raw = String(value).trim();
  if (!raw) return NaN;
  if (/^-?\d+(\.\d+)?$/.test(raw)) {
    const n = Number(raw);
    return Number.isFinite(n) ? n : NaN;
  }
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : NaN;
}

/* Тестовые часы:
   - _setNow(ms) явно из юнит-тестов;
   - env NY_EVENT_NOW только если NY_EVENT_TEST=1 и не production;
   - иначе обычное серверное время (timeModule.serverNow динамически). */
function resolveNow(nowMs) {
  if (testNowMs != null) return testNowMs;
  const env = process.env || {};
  if (env.NY_EVENT_TEST === '1' && env.NODE_ENV !== 'production' && env.NY_EVENT_NOW != null) {
    const t = parseNowValue(env.NY_EVENT_NOW);
    if (Number.isFinite(t)) return t;
  }
  if (nowMs != null && Number.isFinite(Number(nowMs))) return Number(nowMs);
  try {
    const t = Number(timeModule.serverNow());
    if (Number.isFinite(t)) return t;
  } catch (e) { /* fallback */ }
  return Date.now();
}

function _setNow(ms) {
  if (ms == null) { testNowMs = null; return; }
  const n = Number(ms);
  testNowMs = Number.isFinite(n) ? n : null;
}

function _resetForTests() {
  testNowMs = null;
}

function isDisabled(env) {
  const e = env || process.env || {};
  const raw = String(e.NY_EVENT_DISABLED == null ? '' : e.NY_EVENT_DISABLED).trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

function dayKeyOf(ms) {
  const t = resolveNow(ms);
  try {
    const d = timeModule.serverDayKey(t);
    if (typeof d === 'string' && d) return d;
  } catch (e) { /* fallback */ }
  return new Date(t + MSK_OFFSET_MS).toISOString().slice(0, 10);
}

function dayMs(dayKey) {
  return Date.parse(dayKey + 'T00:00:00+03:00');
}

function addDaysKey(dayKey, days) {
  const base = dayMs(dayKey);
  return new Date(base + days * DAY_MS + MSK_OFFSET_MS).toISOString().slice(0, 10);
}

function phaseAt(ms, env) {
  if (isDisabled(env)) return 'disabled';
  const t = resolveNow(ms);
  if (t < STARTS_AT) return 'upcoming';
  if (t <= ENDS_AT) return 'active';
  if (t <= CATCHUP_ENDS_AT) return 'catchup';
  return 'ended';
}

function eventState(nowMs, env) {
  const now = resolveNow(nowMs);
  const phase = phaseAt(now, env);
  const disabled = phase === 'disabled';
  return {
    id: EVENT_ID,
    enabled: !disabled,
    phase: phase,
    now: now,
    dayKey: dayKeyOf(now),
    startsAt: START_MS(),
    endsAt: END_MS(),
    catchupEndsAt: CATCHUP_END_MS(),
    bossStartsAt: nyActivities.BOSS_STARTS_AT,
    doorsStartDay: DOORS_START_DAY,
    doorsCount: DOORS_COUNT,
    active: phase === 'active' || phase === 'catchup'
  };
}

function START_MS() { return STARTS_AT; }
function END_MS() { return ENDS_AT; }
function CATCHUP_END_MS() { return CATCHUP_ENDS_AT; }

/* ------------------------------------------------------------------ */
/* Каталог наград                                                      */
/* ------------------------------------------------------------------ */

/* 25 «Снежных дверей»: 20.12 – 13.01. Сумма алмазов 25 (по 1 за дверь),
   опыта 250, немного ресурсов (150/150/15) и 3 косметических предмета (дни 7, 14, 25). */
const DOOR_GEMS = [
  1, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1
];
const DOOR_COSMETICS = {
  7: 'badge_ny_snowflake',
  14: 'frame_ny_frost',
  25: 'badge_ny_winter_guest'
};
const DOOR_RESOURCES = {
  5: { gold: 150 },
  10: { elixir: 150 },
  15: { gold: 150 },
  20: { elixir: 150 },
  23: { dark: 15 }
};

function buildDoors() {
  const out = [];
  for (let n = 1; n <= DOORS_COUNT; n++) {
    const dayKey = addDaysKey(DOORS_START_DAY, n - 1);
    const reward = {
      gems: DOOR_GEMS[n - 1] || 0,
      gold: 0, elixir: 0, dark: 0, xp: 10
    };
    const res = DOOR_RESOURCES[n];
    if (res) {
      if (res.gold) reward.gold = res.gold;
      if (res.elixir) reward.elixir = res.elixir;
      if (res.dark) reward.dark = res.dark;
    }
    let cosmetic = null;
    if (DOOR_COSMETICS[n]) {
      const it = cosmetics.item(DOOR_COSMETICS[n]);
      if (it) cosmetic = { kind: it.kind, id: it.id, title: it.title };
    }
    out.push({
      n: n,
      dayKey: dayKey,
      reward: reward,
      cosmetic: cosmetic
    });
  }
  return out;
}
const DOORS = buildDoors();

function doorForDayKey(dayKey) {
  for (let i = 0; i < DOORS.length; i++) {
    if (DOORS[i].dayKey === dayKey) return DOORS[i].n;
  }
  return null;
}

/* 9 бесплатных тиров «Снежных маяков»: 40..1100 очков.
   Суммарно 9 алмазов, 178 опыта, 5 косметических предметов. */
const TRACK_THRESHOLDS = [40, 100, 180, 280, 400, 540, 700, 880, 1100];
const TRACK_GEMS = [1, 1, 1, 1, 1, 1, 1, 1, 1];
const TRACK_XP = [10, 12, 15, 17, 20, 22, 25, 27, 30];
const TRACK_COSMETICS = {
  1: 'badge_ny_lantern',
  2: 'badge_ny_keeper',
  4: 'frame_ny_lights',
  6: 'frame_ny_legend',
  8: 'frame_ny_caravan'
};

function buildTrack() {
  const out = [];
  for (let i = 0; i < TRACK_THRESHOLDS.length; i++) {
    const tier = i + 1;
    let cosmetic = null;
    if (TRACK_COSMETICS[tier]) {
      const it = cosmetics.item(TRACK_COSMETICS[tier]);
      if (it) cosmetic = { kind: it.kind, id: it.id, title: it.title };
    }
    out.push({
      tier: tier,
      threshold: TRACK_THRESHOLDS[i],
      reward: { gems: TRACK_GEMS[i], gold: 0, elixir: 0, dark: 0, xp: TRACK_XP[i] },
      cosmetic: cosmetic
    });
  }
  return out;
}
const TRACK = buildTrack();

/* 6 детерминированных снежинок. Условия считаются по сейву/журналу:
   - door: открыта хотя бы одна дверь события;
   - arena: победа на Арене (stats.pvpWins) после снимка;
   - star3: новая 3★ в Походе после снимка;
   - council: 3 дела Совета/Приказа (по ledger) после снимка;
   - build: улучшение здания/Цитадели (сумма уровней) после снимка;
   - yearbook_share: игрок поделился «Летописью 2026». */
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
  id: 'all',
  title: 'Снежинки архипелага',
  reward: { gems: 0, gold: 0, elixir: 0, dark: 0, xp: 25 },
  cosmetic: { kind: 'frame', id: 'frame_ny_archipelago', title: 'Снежинки архипелага' }
};

const YEARBOOK = {
  key: 'event:ny26:yearbook',
  title: 'Небесная летопись 2026',
  reward: { gems: 5, gold: 0, elixir: 0, dark: 0, xp: 25 },
  cosmetic: { kind: 'badge', id: 'badge_ny_chronicler', title: 'Летописец 2026' }
};

const CATALOG = {
  id: EVENT_ID,
  startsAt: STARTS_AT,
  endsAt: ENDS_AT,
  catchupEndsAt: CATCHUP_ENDS_AT,
  bossStartsAt: nyActivities.BOSS_STARTS_AT,
  doorsStartDay: DOORS_START_DAY,
  doors: DOORS,
  trackThresholds: TRACK_THRESHOLDS.slice(),
  track: TRACK,
  snowflakes: SNOWFLAKES,
  snowAll: SNOW_ALL,
  yearbook: YEARBOOK,
  drifts: {
    perDay: nyActivities.DRIFTS_PER_DAY,
    points: nyActivities.DRIFT_POINTS,
    xp: nyActivities.DRIFT_XP,
    step: nyActivities.DRIFT_STEP,
    milestones: nyActivities.DRIFT_MILESTONES.slice()
  },
  boss: {
    startsAt: nyActivities.BOSS_STARTS_AT,
    key: nyActivities.BOSS_KEY,
    reward: nyActivities.BOSS_REWARD,
    cosmetic: nyActivities.bossCosmetic()
  },
  maxExtraPoints: MAX_EXTRA_POINTS
};

/* ------------------------------------------------------------------ */
/* Снимок активности и очки                                            */
/* ------------------------------------------------------------------ */

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function hasOwn(o, k) {
  return Object.prototype.hasOwnProperty.call(o, k);
}

function toNonNegInt(v, cap) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const m = Math.floor(n);
  return cap != null ? Math.min(cap, m) : m;
}

function pveStarsTotal(save) {
  const map = save && save.pve && save.pve.stars;
  let total = 0;
  if (isPlainObject(map)) {
    for (const k in map) {
      if (!hasOwn(map, k)) continue;
      total += Math.max(0, Math.min(3, Math.floor(Number(map[k]) || 0)));
    }
  } else if (Array.isArray(map)) {
    for (let i = 0; i < map.length; i++) {
      total += Math.max(0, Math.min(3, Math.floor(Number(map[i]) || 0)));
    }
  }
  return total;
}

function pveThreeStarCount(save) {
  const map = save && save.pve && save.pve.stars;
  let count = 0;
  if (isPlainObject(map)) {
    for (const k in map) {
      if (!hasOwn(map, k)) continue;
      if (Math.floor(Number(map[k]) || 0) >= 3) count++;
    }
  } else if (Array.isArray(map)) {
    for (let i = 0; i < map.length; i++) {
      if (Math.floor(Number(map[i]) || 0) >= 3) count++;
    }
  }
  return count;
}

function buildingLevelsTotal(save) {
  let total = 0;
  const list = save && Array.isArray(save.buildings) ? save.buildings : [];
  for (const b of list) {
    if (!b) continue;
    const lv = Math.floor(Number(b.level) || 0);
    if (lv > 0) total += Math.min(1000, lv);
  }
  return total;
}

function ledgerOf(save) {
  return save && isPlainObject(save.rewardLedger) ? save.rewardLedger : null;
}

function taskClaimsCount(save) {
  const ledger = ledgerOf(save);
  if (!ledger) return 0;
  let n = 0;
  for (const k in ledger) {
    if (!hasOwn(ledger, k)) continue;
    if (/^(daily|weekly|order):/.test(k)) n++;
  }
  return n;
}

function ledgerHasPrefix(save, prefix) {
  const ledger = ledgerOf(save);
  if (!ledger) return false;
  for (const k in ledger) {
    if (!hasOwn(ledger, k)) continue;
    if (k.indexOf(prefix) === 0) return true;
  }
  return false;
}

function activitySnapshot(save) {
  const g = isPlainObject(save) ? save : {};
  const stats = isPlainObject(g.stats) ? g.stats : {};
  return {
    attacks: toNonNegInt(stats.attacks, 1e9),
    wins: toNonNegInt(stats.wins, 1e9),
    pvpWins: toNonNegInt(stats.pvpWins, 1e9),
    pveStars: toNonNegInt(pveStarsTotal(g), 1e9),
    pve3: toNonNegInt(pveThreeStarCount(g), 1e9),
    buildLevels: toNonNegInt(buildingLevelsTotal(g), 1e9),
    tasks: toNonNegInt(taskClaimsCount(g), 1e9)
  };
}

const BASE_KEYS = ['attacks', 'wins', 'pvpWins', 'pveStars', 'pve3', 'buildLevels', 'tasks'];
const MAX_TS = 4102444800000;

function cleanBaseline(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const out = {};
  for (const k of BASE_KEYS) out[k] = toNonNegInt(src[k], 1e9);
  return out;
}

/* Строгая проверка базовой статистики: должны присутствовать ВСЕ 7 ключей
   и все они — неотрицательные целые числа (без строк/NaN/дробей). */
function isValidBaseline(raw) {
  if (!isPlainObject(raw)) return false;
  for (const k of BASE_KEYS) {
    if (!hasOwn(raw, k)) return false;
    const v = raw[k];
    if (typeof v !== 'number' || !Number.isFinite(v) ||
        Math.floor(v) !== v || v < 0 || v > 1e9) return false;
  }
  return true;
}

/* Изменился ли уже сохранённый сервером baseline события. */
function baselineChanged(prevEvent, nextEvent) {
  if (!isPlainObject(prevEvent) || !isValidBaseline(prevEvent.base)) return false;
  if (!isPlainObject(nextEvent) || !isPlainObject(nextEvent.base)) return false;
  for (const k of BASE_KEYS) {
    if (Number(nextEvent.base[k]) !== Number(prevEvent.base[k])) return true;
  }
  return false;
}

/* Нормализация/валидация additive-поля save.eventNy26.
   Возвращает чистый объект или null, если вход пустой/невалидный.
   strictCheck=true — используется валидацией сейва (ошибка при мусоре). */
function normalizeEventState(raw, strictCheck) {
  if (raw == null) return null;
  if (!isPlainObject(raw)) return strictCheck ? false : null;
  if (strictCheck) {
    if (!isValidBaseline(raw.base)) return false;
    if (raw.bools != null) return false;
    if (raw.at != null) {
      if (typeof raw.at !== 'number' || !Number.isFinite(raw.at) ||
          Math.floor(raw.at) !== raw.at || raw.at < 0 || raw.at > MAX_TS) return false;
    }
    if (raw.shared != null && typeof raw.shared !== 'boolean') return false;
    if (raw.intro != null && typeof raw.intro !== 'boolean') return false;
    if (raw.extraPoints != null) {
      if (typeof raw.extraPoints !== 'number' || !Number.isFinite(raw.extraPoints) ||
          Math.floor(raw.extraPoints) !== raw.extraPoints ||
          raw.extraPoints < 0 || raw.extraPoints > MAX_EXTRA_POINTS) return false;
    }
  }
  const drifts = nyActivities.normalizeDrifts(raw.drifts, !!strictCheck);
  if (drifts === false) return false;
  const boss = nyActivities.normalizeBoss(raw.boss, !!strictCheck);
  if (boss === false) return false;
  const out = {
    v: 1,
    at: toNonNegInt(raw.at, MAX_TS),
    base: cleanBaseline(raw.base),
    extraPoints: 0,
    shared: raw.shared === true,
    intro: raw.intro === true,
    drifts: drifts || nyActivities.defaultDrifts(),
    boss: boss || nyActivities.defaultBoss()
  };
  if (raw.extraPoints != null) {
    const n = Number(raw.extraPoints);
    out.extraPoints = Math.max(0, Math.min(MAX_EXTRA_POINTS, Math.floor(Number(n) || 0)));
  }
  return out;
}

function validateEventState(raw) {
  if (raw == null) return true;
  return normalizeEventState(raw, true) !== false;
}

/* Снимок базовой статистики на старте участия. Вызывается:
   - сервером при первом сохранении в окне события (cloud.put);
   - клиентом при первом взаимодействии/синхронизации.
   Во время upcoming/ended не создаётся. */
function ensureBaseline(save, nowMs, env) {
  if (!isPlainObject(save)) return false;
  const now = resolveNow(nowMs);
  const phase = phaseAt(now, env);
  if (phase !== 'active' && phase !== 'catchup') return false;
  const raw = save.eventNy26;
  if (raw == null) {
    save.eventNy26 = {
      v: 1,
      at: Math.floor(now),
      base: activitySnapshot(save),
      extraPoints: 0,
      shared: false,
      intro: false,
      drifts: nyActivities.defaultDrifts(),
      boss: nyActivities.defaultBoss()
    };
    return true;
  }
  const cleaned = normalizeEventState(raw, false);
  if (!cleaned) {
    save.eventNy26 = {
      v: 1,
      at: Math.floor(now),
      base: activitySnapshot(save),
      extraPoints: 0,
      shared: false,
      intro: false,
      drifts: nyActivities.defaultDrifts(),
      boss: nyActivities.defaultBoss()
    };
    return true;
  }
  // сохраняем только канонические поля (без мусора)
  save.eventNy26 = cleaned;
  return false;
}

const LIMITS = {
  attacks: { per: 2, cap: 160 },
  wins: { per: 4, cap: 240 },
  pveStars: { per: 6, cap: 180 },
  buildLevels: { per: 8, cap: 200 },
  tasks: { per: 15, cap: 180 }
};

function deltasOf(save) {
  const es = isPlainObject(save) && isPlainObject(save.eventNy26)
    ? normalizeEventState(save.eventNy26, false) : null;
  const base = es ? es.base : cleanBaseline({});
  const cur = activitySnapshot(save);
  const out = {};
  for (const k of BASE_KEYS) out[k] = Math.max(0, (cur[k] || 0) - (base[k] || 0));
  return out;
}

function pointsInfo(save, nowMs, env) {
  const state = eventState(nowMs, env);
  const enabled = state.enabled && (state.phase === 'active' || state.phase === 'catchup');
  const hasBaseline = !!(isPlainObject(save) && isPlainObject(save.eventNy26));
  if (!enabled || !hasBaseline) {
    return {
      points: 0, breakdown: { battles: 0, wins: 0, pveStars: 0, buildings: 0, tasks: 0, extraPoints: 0 },
      extraPoints: 0, baseline: hasBaseline
    };
  }
  const d = deltasOf(save);
  const es = normalizeEventState(save.eventNy26, false);
  const breakdown = {
    battles: Math.min(LIMITS.attacks.cap, d.attacks * LIMITS.attacks.per),
    wins: Math.min(LIMITS.wins.cap, d.wins * LIMITS.wins.per),
    pveStars: Math.min(LIMITS.pveStars.cap, d.pveStars * LIMITS.pveStars.per),
    buildings: Math.min(LIMITS.buildLevels.cap, d.buildLevels * LIMITS.buildLevels.per),
    tasks: Math.min(LIMITS.tasks.cap, d.tasks * LIMITS.tasks.per),
    extraPoints: es ? Math.max(0, Math.min(MAX_EXTRA_POINTS, es.extraPoints || 0)) : 0
  };
  let points = 0;
  for (const k in breakdown) points += breakdown[k];
  return {
    points: Math.max(0, Math.floor(points)),
    breakdown: breakdown,
    extraPoints: breakdown.extraPoints,
    deltas: d,
    baseline: true
  };
}

function pointsFor(save, nowMs, env) {
  return pointsInfo(save, nowMs, env).points;
}

/* ------------------------------------------------------------------ */
/* Разбор ключей event:ny26:*                                          */
/* ------------------------------------------------------------------ */

function cleanReward(raw) {
  const src = isPlainObject(raw) ? raw : {};
  return {
    gems: toNonNegInt(src.gems, 1e9),
    gold: toNonNegInt(src.gold, 1e12),
    elixir: toNonNegInt(src.elixir, 1e12),
    dark: toNonNegInt(src.dark, 1e12),
    xp: toNonNegInt(src.xp, 1e9)
  };
}

function presentCosmetic(raw) {
  if (!raw) return null;
  return { kind: raw.kind, id: raw.id, title: raw.title };
}

function trackTierSpec(rawId) {
  const id = String(rawId == null ? '' : rawId);
  if (!/^\d{1,4}$/.test(id)) return null;
  const n = Number(id);
  if (Number.isInteger(n) && n >= 1 && n <= TRACK.length) return TRACK[n - 1];
  // Допускаем и порог (event:ny26:track:280), канонизируем в номер тира.
  for (const t of TRACK) if (t.threshold === n) return t;
  return null;
}

function resolveKey(key, nowMs, env) {
  const now = resolveNow(nowMs);
  const text = String(key == null ? '' : key);
  if (text.indexOf('event:ny26:') !== 0) return { ok: false, error: 'bad_key' };
  if (isDisabled(env)) return { ok: false, error: 'event_disabled' };
  const state = eventState(now, env);
  if (state.phase === 'upcoming') return { ok: false, error: 'not_eligible', reason: 'event_upcoming' };
  if (state.phase === 'ended') return { ok: false, error: 'not_eligible', reason: 'event_ended' };
  if (state.phase !== 'active' && state.phase !== 'catchup') {
    return { ok: false, error: 'event_disabled' };
  }

  let m = /^event:ny26:door:(\d{1,2})$/.exec(text);
  if (m) {
    const n = Number(m[1]);
    if (!Number.isInteger(n) || n < 1 || n > DOORS.length) return { ok: false, error: 'unknown_reward' };
    const door = DOORS[n - 1];
    return {
      ok: true,
      kind: 'event_door',
      id: 'door:' + n,
      key: 'event:ny26:door:' + n,
      event: EVENT_ID,
      reward: cleanReward(door.reward),
      cosmetic: presentCosmetic(door.cosmetic),
      door: n,
      doorDay: door.dayKey,
      meta: { event: EVENT_ID, type: 'door', n: n }
    };
  }

  m = /^event:ny26:track:([0-9]{1,4})$/.exec(text);
  if (m) {
    const tier = trackTierSpec(m[1]);
    if (!tier) return { ok: false, error: 'unknown_reward' };
    return {
      ok: true,
      kind: 'event_track',
      id: 'track:' + tier.tier,
      key: 'event:ny26:track:' + tier.tier,
      event: EVENT_ID,
      reward: cleanReward(tier.reward),
      cosmetic: presentCosmetic(tier.cosmetic),
      threshold: tier.threshold,
      tier: tier.tier,
      meta: { event: EVENT_ID, type: 'track', tier: tier.tier, threshold: tier.threshold }
    };
  }

  m = /^event:ny26:snow:([a-z0-9_]+)$/.exec(text);
  if (m) {
    const id = m[1];
    if (id === 'all') {
      return {
        ok: true,
        kind: 'event_snow_all',
        id: 'snow:all',
        key: 'event:ny26:snow:all',
        event: EVENT_ID,
        reward: cleanReward(SNOW_ALL.reward),
        cosmetic: presentCosmetic(SNOW_ALL.cosmetic),
        meta: { event: EVENT_ID, type: 'snow_all' }
      };
    }
    let found = null;
    for (const s of SNOWFLAKES) if (s.id === id) { found = s; break; }
    if (!found) return { ok: false, error: 'unknown_reward' };
    return {
      ok: true,
      kind: 'event_snow',
      id: 'snow:' + id,
      key: 'event:ny26:snow:' + id,
      event: EVENT_ID,
      reward: cleanReward(found.reward),
      cosmetic: null,
      snowId: id,
      meta: { event: EVENT_ID, type: 'snow', id: id }
    };
  }

  if (text === 'event:ny26:yearbook') {
    return {
      ok: true,
      kind: 'event_yearbook',
      id: 'yearbook',
      key: 'event:ny26:yearbook',
      event: EVENT_ID,
      reward: cleanReward(YEARBOOK.reward),
      cosmetic: presentCosmetic(YEARBOOK.cosmetic),
      meta: { event: EVENT_ID, type: 'yearbook' }
    };
  }

  /* Сугробы (event:ny26:drift:<10|20|30>) и босс Острова Метели. */
  if (text === nyActivities.BOSS_KEY || text.indexOf('event:ny26:drift:') === 0) {
    const actSpec = nyActivities.resolveKey(text, now);
    if (!actSpec) return { ok: false, error: 'bad_key' };
    if (!actSpec.ok) return actSpec;
    return {
      ok: true,
      kind: actSpec.kind,
      id: actSpec.id,
      key: actSpec.key,
      event: EVENT_ID,
      reward: cleanReward(actSpec.reward),
      cosmetic: presentCosmetic(actSpec.cosmetic),
      milestone: actSpec.milestone,
      meta: actSpec.meta
    };
  }

  /* Первый входящий снежок за день: +1 алмаз. Условие подтверждает
     сервер по record.snowball.openedDay (economy подставляет
     spec.snowballConfirmed до проверки eligibility). */
  m = /^event:ny26:snowball:(\d{4}-\d{2}-\d{2})$/.exec(text);
  if (m) {
    const date = m[1];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'unknown_reward' };
    let checkDay = '';
    try {
      const t = Date.parse(date + 'T00:00:00+03:00');
      if (Number.isFinite(t) && t > 0) checkDay = timeModule.serverDayKey(t);
    } catch (e) { checkDay = ''; }
    if (checkDay !== date) return { ok: false, error: 'unknown_reward' };
    return {
      ok: true,
      kind: 'event_snowball',
      id: 'snowball:' + date,
      key: 'event:ny26:snowball:' + date,
      event: EVENT_ID,
      reward: cleanReward({ gems: 1 }),
      cosmetic: null,
      day: date,
      meta: { event: EVENT_ID, type: 'snowball', day: date }
    };
  }

  return { ok: false, error: 'bad_key' };
}

/* ------------------------------------------------------------------ */
/* Проверка условий по сейву/ledger                                    */
/* ------------------------------------------------------------------ */

function snowCondition(save, snowId, nowMs, env) {
  const g = isPlainObject(save) ? save : {};
  if (snowId === 'door') return ledgerHasPrefix(g, 'event:ny26:door:');
  if (snowId === 'yearbook_share') {
    return !!(isPlainObject(g.eventNy26) && g.eventNy26.shared === true);
  }
  const info = pointsInfo(g, nowMs, env);
  const d = info.deltas || {};
  if (snowId === 'arena') return (d.pvpWins || 0) >= 1;
  if (snowId === 'star3') return (d.pve3 || 0) >= 1;
  if (snowId === 'council') return (d.tasks || 0) >= 3;
  if (snowId === 'build') return (d.buildLevels || 0) >= 1;
  return false;
}

function eligibility(spec, save, nowMs, env) {
  const now = resolveNow(nowMs);
  if (!spec || !spec.ok) return { ok: false, error: (spec && spec.error) || 'bad_key' };
  if (isDisabled(env)) return { ok: false, error: 'event_disabled' };
  const state = eventState(now, env);
  if (state.phase === 'upcoming') return { ok: false, error: 'not_eligible', reason: 'event_upcoming' };
  if (state.phase === 'ended') return { ok: false, error: 'not_eligible', reason: 'event_ended' };
  if (state.phase !== 'active' && state.phase !== 'catchup') {
    return { ok: false, error: 'event_disabled' };
  }
  if (!isPlainObject(save)) return { ok: false, error: 'not_eligible', reason: 'no_save' };

  if (spec.kind === 'event_door') {
    if (state.phase === 'catchup') {
      // Догон: пропущенные двери доступны до конца catchup.
    }
    const today = dayKeyOf(now);
    if (today < spec.doorDay) {
      return { ok: false, error: 'not_eligible', reason: 'door_future' };
    }
    if (now < STARTS_AT) return { ok: false, error: 'not_eligible', reason: 'event_upcoming' };
    return { ok: true };
  }
  if (spec.kind === 'event_track') {
    if (!isPlainObject(save.eventNy26)) {
      return { ok: false, error: 'not_eligible', reason: 'no_baseline' };
    }
    const pts = pointsFor(save, now, env);
    if (pts < spec.threshold) {
      return { ok: false, error: 'not_eligible', reason: 'points', points: pts, threshold: spec.threshold };
    }
    return { ok: true };
  }
  if (spec.kind === 'event_snow') {
    if (!snowCondition(save, spec.snowId, now, env)) {
      return { ok: false, error: 'not_eligible', reason: 'condition' };
    }
    return { ok: true };
  }
  if (spec.kind === 'event_snow_all') {
    for (const s of SNOWFLAKES) {
      const key = 'event:ny26:snow:' + s.id;
      const hasKey = !!(ledgerOf(save) && ledgerOf(save)[key]);
      if (!hasKey) return { ok: false, error: 'not_eligible', reason: 'snowflakes' };
    }
    return { ok: true };
  }
  if (spec.kind === 'event_yearbook') {
    return { ok: true };
  }
  if (spec.kind === 'event_drift' || spec.kind === 'event_boss') {
    return nyActivities.eligibility(spec, save, now);
  }
  if (spec.kind === 'event_snowball') {
    const today = dayKeyOf(now);
    if (!spec.day || spec.day !== today) {
      return { ok: false, error: 'not_eligible', reason: 'day' };
    }
    if (spec.snowballConfirmed !== true) {
      return { ok: false, error: 'not_eligible', reason: 'snowball' };
    }
    return { ok: true };
  }
  return { ok: false, error: 'bad_key' };
}

/* ------------------------------------------------------------------ */
/* Подготовка сейва (cloud.put) и публичное состояние                  */
/* ------------------------------------------------------------------ */

/* Вызывается в cloud.put до строгой проверки saveProblem:
   - валидный/нормализованный eventNy26 остаётся;
   - уже сохранённый сервером baseline (prevEvent) не меняется клиентом:
     base/at фиксируются серверными, при отсутствии eventNy26 состояние
     восстанавливается из предыдущей записи;
   - в окне события при отсутствии снимка сервер сам создаёт снимок;
   - мусор не трогаем (его отклонит saveProblem). */
function prepareSave(save, nowMs, env, prevEvent) {
  if (!isPlainObject(save)) return;
  const now = resolveNow(nowMs);
  const phase = phaseAt(now, env);
  const prev = isPlainObject(prevEvent) && validateEventState(prevEvent)
    ? normalizeEventState(prevEvent, false) : null;
  if (save.eventNy26 == null) {
    if (prev && isValidBaseline(prev.base)) {
      try { save.eventNy26 = JSON.parse(JSON.stringify(prev)); } catch (e) { /* ignore */ }
    } else {
      ensureBaseline(save, now, env);
    }
    return;
  }
  if (!isPlainObject(save.eventNy26) || !validateEventState(save.eventNy26)) return;
  const norm = normalizeEventState(save.eventNy26, false);
  if (!norm) return;
  if (prev && isValidBaseline(prev.base)) {
    norm.base = cleanBaseline(prev.base);
    if (Number(prev.at) > 0) norm.at = Math.floor(Number(prev.at));
  } else if (phase === 'active' || phase === 'catchup') {
    /* Нет сохранённого baseline — сервер фиксирует снимок сам. */
    norm.base = activitySnapshot(save);
    norm.at = Math.floor(now);
  }
  save.eventNy26 = norm;
}

module.exports = {
  EVENT_ID,
  STARTS_AT,
  ENDS_AT,
  CATCHUP_ENDS_AT,
  DOORS_START_DAY,
  DOORS_COUNT,
  MAX_EXTRA_POINTS,
  BOSS_STARTS_AT: nyActivities.BOSS_STARTS_AT,
  CATALOG,
  doors: DOORS,
  track: TRACK,
  snowflakes: SNOWFLAKES,
  snowAll: SNOW_ALL,
  yearbook: YEARBOOK,
  resolveNow,
  isDisabled,
  phaseAt,
  eventState,
  dayKeyOf,
  resolveKey,
  eligibility,
  pointsFor,
  pointsInfo,
  activitySnapshot,
  deltasOf,
  snowCondition,
  ensureBaseline,
  isValidBaseline,
  baselineChanged,
  normalizeEventState,
  validateEventState,
  prepareSave,
  BASE_KEYS,
  cleanReward,
  _setNow,
  _resetForTests
};
