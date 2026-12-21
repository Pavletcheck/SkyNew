/* SkyNew — серверная экономика наград: каталог, проверка условий и
 * идемпотентные claim-эндпоинты.
 *
 * Контракт (вызывается из server/payments.js):
 *   await handleEconomyRequest(req, res, url, config, cloud, store, corsHeaders)
 * Возвращает true, если маршрут обработан.
 *
 * Маршруты:
 *   POST /economy/state  {player,token} | {vk:{...}} | vk_*&sign | {tg:{initData}}
 *        → {ok, now, dayKey, weekKey, rev, ledger, keys}
 *   POST /economy/claim  + {key} | {kind, id}
 *        → {ok, already, key, reward, rev?, save?}
 *   POST /economy/sync   + {claims:[{key}|{kind,id}, ...]}
 *        → {ok, results:[{key, ok, already, reward, error?}], rev, save?}
 *   GET  /economy/time, /economy/leaderboard — дубли на случай, если
 *        внешний роутер не обработал /time или /leaderboard.
 *
 * Награда никогда не берётся из запроса: ключ разбирается по каталогу,
 * сумма фиксирована сервером. Журнал выдачи хранится в record.economy.ledger
 * (его не видит клиент и не может подделать), плюс дублируется в
 * save.rewardLedger/xpAwards, чтобы локальный State не начислил повторно.
 * Клиентский save.rewardLedger тоже считается признаком уже полученной
 * награды (перенос офлайн-прогресса без дублей).
 */
'use strict';

const cloudModule = require('./cloud.js');
const telegram = require('./telegram.js');
const saveProblem = cloudModule.saveProblem;
const parseThFilter = cloudModule.parseThFilter;
const parseLeaderboardScope = cloudModule.parseLeaderboardScope;
const eventsModule = require('./events.js');
const cosmeticsModule = require('./cosmetics.js');
const retentionModule = require('./retention.js');

let timeModule = null;
try { timeModule = require('./time.js'); } catch (e) { timeModule = null; }

const MSK_OFFSET_MS = 3 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
const MAX_LEVEL = 99;
const MAX_GEMS = 1e9;
const MAX_RESOURCE = 1e12;
const MAX_XP = 1e9;
const BODY_LIMIT_SMALL = 16 * 1024;
const BODY_LIMIT_SYNC = 64 * 1024;
const MAX_SYNC_CLAIMS = 100;
const MAX_LEDGER_KEYS = 5000;

const WEB_PLAYER_RE = /^web:[a-f0-9]{32}$/;
const TOKEN_RE = /^[a-f0-9]{64}$/;

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function hasOwn(o, k) {
  return Object.prototype.hasOwnProperty.call(o, k);
}

function toInt(v, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  const m = Math.max(0, Math.floor(n));
  return max != null ? Math.min(max, m) : m;
}

function cleanReward(reward) {
  const src = isPlainObject(reward) ? reward : {};
  return {
    gems: toInt(src.gems, MAX_GEMS),
    gold: toInt(src.gold, MAX_RESOURCE),
    elixir: toInt(src.elixir, MAX_RESOURCE),
    dark: toInt(src.dark, MAX_RESOURCE),
    xp: toInt(src.xp, MAX_XP)
  };
}

/* ------------------------------------------------------------------ */
/* Время (Москва, UTC+3)                                               */
/* ------------------------------------------------------------------ */

function serverNow() {
  if (timeModule && typeof timeModule.serverNow === 'function') {
    try {
      const n = Number(timeModule.serverNow());
      if (Number.isFinite(n)) return n;
    } catch (e) { /* fallback */ }
  }
  return Date.now();
}

function normalizeNow(ms) {
  if (ms == null) return serverNow();
  const n = Number(ms);
  return Number.isFinite(n) ? n : serverNow();
}

function moscowDate(ms) {
  return new Date(normalizeNow(ms) + MSK_OFFSET_MS);
}

function fallbackDayKey(ms) {
  return moscowDate(ms).toISOString().slice(0, 10);
}

function fallbackWeekKey(ms) {
  const d = moscowDate(ms);
  const day = d.getUTCDay() || 7;
  const thursday = new Date(Date.UTC(
    d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 4 - day
  ));
  const year = thursday.getUTCFullYear();
  const yearStart = Date.UTC(year, 0, 1);
  const week = Math.ceil((((thursday.getTime() - yearStart) / DAY_MS) + 1) / 7);
  return year + '-W' + String(week).padStart(2, '0');
}

function serverDayKey(ms) {
  if (timeModule && typeof timeModule.serverDayKey === 'function') {
    try {
      const k = timeModule.serverDayKey(ms == null ? serverNow() : ms);
      if (typeof k === 'string' && k) return k;
    } catch (e) { /* fallback */ }
  }
  return fallbackDayKey(ms);
}

function serverWeekKey(ms) {
  if (timeModule && typeof timeModule.serverWeekKey === 'function') {
    try {
      const k = timeModule.serverWeekKey(ms == null ? serverNow() : ms);
      if (typeof k === 'string' && k) return k;
    } catch (e) { /* fallback */ }
  }
  return fallbackWeekKey(ms);
}

/* Понедельник текущей недели по Москве ('YYYY-MM-DD'). Клиент без
   синхронизированного времени хранит неделю в старом формате, поэтому
   сервер принимает оба ключа для текущей недели. */
function serverMondayKey(ms) {
  const d = moscowDate(ms);
  const dow = d.getUTCDay() || 7; // Mon=1..Sun=7
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - (dow - 1)));
  return monday.toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* Каталог наград (зеркало js/core/rewards.js, js/ui/achievements.js,  */
/* js/core/state.js)                                                   */
/* ------------------------------------------------------------------ */

const LEVEL_REWARDS = { 2: 2, 3: 5, 5: 7, 7: 10, 10: 15 };

function levelReward(level) {
  const l = Math.floor(Number(level));
  if (!Number.isFinite(l) || l < 2 || l > MAX_LEVEL) return 0;
  if (hasOwn(LEVEL_REWARDS, l)) return LEVEL_REWARDS[l];
  if (l > 10 && l % 5 === 0) return 5;
  return 0;
}

const LEVELS = {};
for (let l = 2; l <= MAX_LEVEL; l++) {
  const gems = levelReward(l);
  if (gems > 0) LEVELS[l] = gems;
}

const LEAGUES = [
  { id: 'meadows', name: 'Лига Бриза', min: 0, gems: 0 },
  { id: 'cliffs', name: 'Лига Ветров', min: 400, gems: 5 },
  { id: 'storms', name: 'Лига Гроз', min: 1000, gems: 7 },
  { id: 'sky', name: 'Небесная лига', min: 1800, gems: 10 },
  { id: 'legend', name: 'Легенды небес', min: 3000, gems: 15 }
];
const LEAGUE_BY_ID = {};
for (const l of LEAGUES) LEAGUE_BY_ID[l.id] = l;

/* Формула опыта из js/core/state.js (xpForLevel/playerLevel). */
function xpForLevel(level) {
  const l = Math.max(1, Math.floor(Number(level) || 1));
  return 25 * l * l + 25 * l - 50;
}

function playerLevel(xp) {
  let value = Number(xp);
  if (!Number.isFinite(value) || value <= 0) return 1;
  value = Math.floor(value);
  let level = 1;
  while (level < MAX_LEVEL && value >= xpForLevel(level + 1)) level++;
  return level;
}

/* ---------- условия достижений (зеркало js/ui/achievements.js) ---------- */

function achNum(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function achClamp(v, a, b) {
  const n = Math.floor(Number(v) || 0);
  return n < a ? a : (n > b ? b : n);
}

function thLevelOf(save) {
  if (!isPlainObject(save) || !Array.isArray(save.buildings)) return 1;
  for (const b of save.buildings) {
    if (!b || b.type !== 'citadel') continue;
    const level = Number(b.level) || 1;
    if (b.upTo) return Math.min(level || 1, Number(b.upTo) || 1);
    return level || 1;
  }
  return 1;
}

function builtCountOf(save) {
  let n = 0;
  const list = (save && Array.isArray(save.buildings)) ? save.buildings : [];
  for (let i = 0; i < list.length; i++) {
    if (list[i] && (Number(list[i].level) || 0) > 0) n++;
  }
  return n;
}

function pveStarsTotal(save) {
  const map = save && save.pve && save.pve.stars;
  if (!isPlainObject(map)) return 0;
  let total = 0;
  for (const k in map) {
    if (!hasOwn(map, k)) continue;
    total += achClamp(achNum(map[k]), 0, 3);
  }
  return total;
}

function pveBestStar(save) {
  const map = save && save.pve && save.pve.stars;
  if (!isPlainObject(map)) return 0;
  let best = 0;
  for (const k in map) {
    if (!hasOwn(map, k)) continue;
    const s = achClamp(achNum(map[k]), 0, 3);
    if (s > best) best = s;
  }
  return best;
}

function isBuildingUpgrading(b, now) {
  return !!(b && b.upTo && b.upEnd && Number(b.upEnd) > now);
}

const UNIT_HOUSING = {
  knight: 1, arbalest: 1, velikan: 5, skripun: 1, gromoboy: 2,
  dirizhablik: 5, charoplet: 4, tselitel: 14, sky_serpent: 20, lancer: 25,
  young_serpent: 10, zemlekop: 6, bes: 2, kavaleriya: 5, vihrevaya: 8,
  stone_guard: 30, zaklinatelnitsa: 12, flame_hound: 30, valunshchik: 6, frost_guard: 15
};
const ARMY_CAMP_CAP = [20, 30, 35, 40, 45, 50, 55, 60];

function armyCapOf(save, now) {
  let cap = 0;
  const list = (save && Array.isArray(save.buildings)) ? save.buildings : [];
  for (const b of list) {
    if (!b || b.type !== 'airship' || !(Number(b.level) > 0)) continue;
    if (isBuildingUpgrading(b, now)) continue;
    const lvl = Math.max(1, Math.min(ARMY_CAMP_CAP.length, Math.floor(Number(b.level) || 1)));
    cap += ARMY_CAMP_CAP[lvl - 1];
  }
  return cap;
}

function housingOf(id) {
  return hasOwn(UNIT_HOUSING, id) ? UNIT_HOUSING[id] : 1;
}

function armyUsedOf(save) {
  let used = 0;
  const army = (save && isPlainObject(save.army)) ? save.army : {};
  for (const id in army) {
    if (!hasOwn(army, id)) continue;
    const n = achNum(army[id]);
    if (!n) continue;
    used += n * housingOf(id);
  }
  return used;
}

function trainingUsedOf(save) {
  let used = 0;
  const list = (save && Array.isArray(save.training)) ? save.training : [];
  for (const t of list) {
    if (!isPlainObject(t)) continue;
    used += achNum(t.count) * housingOf(t.unitId);
  }
  return used;
}

function armyFullOf(save, now) {
  const cap = armyCapOf(save, now);
  const used = armyUsedOf(save) + trainingUsedOf(save);
  return cap > 0 && used >= cap ? 1 : 0;
}

function spellFactoryLevelOf(save, now) {
  let l = 0;
  const list = (save && Array.isArray(save.buildings)) ? save.buildings : [];
  for (const b of list) {
    if (!b || b.type !== 'spell_cauldron') continue;
    if (isBuildingUpgrading(b, now)) continue;
    const lvl = Number(b.level) || 0;
    if (lvl > l) l = lvl;
  }
  return l;
}

function heroBestOf(save) {
  const heroes = (save && isPlainObject(save.heroes)) ? save.heroes : {};
  let best = 0;
  for (const id of ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets']) {
    const h = heroes[id];
    if (!isPlainObject(h)) continue;
    const lvl = achNum(h.level);
    if (lvl > best) best = lvl;
  }
  return best;
}

function builderCountOf(save) {
  return achNum(save && save.builders);
}

/* Достижения: id, награда алмазами, +5 опыта, цель и прогресс по save.
   Порядок и значения совпадают с LIST в js/ui/achievements.js. */
const ACHIEVEMENT_LIST = [
  { id: 'th5', goal: 5, gems: 4, xp: 5, progress: function (s) { return thLevelOf(s); } },
  { id: 'th8', goal: 8, gems: 6, xp: 5, progress: function (s) { return thLevelOf(s); } },
  { id: 'th10', goal: 10, gems: 8, xp: 5, progress: function (s) { return thLevelOf(s); } },

  { id: 'battles10', goal: 10, gems: 1, xp: 5, progress: function (s) { return achNum(s && s.stats && s.stats.attacks); } },
  { id: 'wins10', goal: 10, gems: 1, xp: 5, progress: function (s) { return achNum(s && s.stats && s.stats.wins); } },
  { id: 'wins30', goal: 30, gems: 3, xp: 5, progress: function (s) { return achNum(s && s.stats && s.stats.wins); } },
  { id: 'stars100', goal: 100, gems: 3, xp: 5, progress: function (s) { return pveStarsTotal(s); } },
  { id: 'perfect', goal: 3, gems: 3, xp: 5, progress: function (s) { return pveBestStar(s); } },
  { id: 'repel1', goal: 1, gems: 1, xp: 5, progress: function (s) { return achNum(s && s.raidsRepelled); } },
  { id: 'repel10', goal: 10, gems: 2, xp: 5, progress: function (s) { return achNum(s && s.raidsRepelled); } },
  { id: 'repel50', goal: 50, gems: 4, xp: 5, progress: function (s) { return achNum(s && s.raidsRepelled); } },

  { id: 'gold10k', goal: 10000, gems: 1, xp: 5, progress: function (s) { return achNum(s && s.stats && s.stats.lootGold); } },
  { id: 'gold100k', goal: 100000, gems: 1, xp: 5, progress: function (s) { return achNum(s && s.stats && s.stats.lootGold); } },
  { id: 'gold1m', goal: 1000000, gems: 3, xp: 5, progress: function (s) { return achNum(s && s.stats && s.stats.lootGold); } },
  { id: 'elix100k', goal: 100000, gems: 1, xp: 5, progress: function (s) { return achNum(s && s.stats && s.stats.lootElixir); } },

  { id: 'troops50', goal: 50, gems: 1, xp: 5, progress: function (s) { return achNum(s && s.stats && s.stats.troopsTrained); } },
  { id: 'troops250', goal: 250, gems: 1, xp: 5, progress: function (s) { return achNum(s && s.stats && s.stats.troopsTrained); } },
  { id: 'army_full', goal: 1, gems: 2, xp: 5, progress: function (s) { return armyFullOf(s, Date.now()); } },
  { id: 'spell_cauldron', goal: 1, gems: 1, xp: 5, progress: function (s) { return spellFactoryLevelOf(s, Date.now()); } },
  { id: 'hero1', goal: 1, gems: 1, xp: 5, progress: function (s) { return heroBestOf(s); } },

  { id: 'obst10', goal: 10, gems: 1, xp: 5, progress: function (s) { return achNum(s && s.stats && s.stats.obstacles); } },
  { id: 'obst50', goal: 50, gems: 1, xp: 5, progress: function (s) { return achNum(s && s.stats && s.stats.obstacles); } },
  { id: 'build25', goal: 25, gems: 1, xp: 5, progress: function (s) { return builtCountOf(s); } },
  { id: 'builder1', goal: 1, gems: 2, xp: 5, progress: function (s) { return Math.max(0, builderCountOf(s) - 2); } }
];

const ACHIEVEMENTS = {};
for (const a of ACHIEVEMENT_LIST) {
  ACHIEVEMENTS[a.id] = a;
}

/* Совет острова и Приказ дня (зеркало State._dailyDefs/_dailyOrderDefs). */
const DAILY_TASKS = {
  collect: { id: 'collect', goal: 300, gems: 1, stat: 'collected' },
  train: { id: 'train', goal: 5, gems: 1, stat: 'troopsTrained' },
  win: { id: 'win', goal: 1, gems: 1, stat: 'wins' }
};
const WEEKLY_TASKS = {
  battles: { id: 'battles', goal: 5, gems: 4, stat: 'attacks' }
};
const DAILY_ORDERS = {
  raid: { id: 'raid', goal: 2, stat: 'wins', gems: 6, bonus: { currency: 'gold', amount: 1250 } },
  build: { id: 'build', goal: 2, stat: 'levels', gems: 5, bonus: { currency: 'elixir', amount: 1250 } },
  harvest: { id: 'harvest', goal: 1500, stat: 'collected', gems: 4, bonus: { currency: 'gold', amount: 750 } }
};

/* PvE-звёзды и первое прохождение в каталог намеренно не входят:
   State._pveStarGems/_pveFirstGems начисляют алмазы напрямую и отмечают
   pve.gemStars/pve.firstGems в сейве. Повторный серверный пересчёт по
   pve.stars выдал бы те же алмазы второй раз. */
const catalog = {
  levels: LEVELS,
  levelReward: levelReward,
  leagues: LEAGUES,
  leagueById: LEAGUE_BY_ID,
  leagueRewards: LEAGUES.reduce(function (o, l) { if (l.gems > 0) o[l.id] = l.gems; return o; }, {}),
  achievements: ACHIEVEMENTS,
  achievementList: ACHIEVEMENT_LIST,
  daily: DAILY_TASKS,
  weekly: WEEKLY_TASKS,
  orders: DAILY_ORDERS,
  retention: retentionModule.CATALOG
};

/* ------------------------------------------------------------------ */
/* Ключи и награды                                                     */
/* ------------------------------------------------------------------ */

function levelRewardSpec(id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n < 2 || n > MAX_LEVEL) return { ok: false, error: 'unknown_reward' };
  const gems = levelReward(n);
  if (!(gems > 0)) return { ok: false, error: 'unknown_reward' };
  return { ok: true, kind: 'level', id: String(n), key: 'level:' + n, level: n, reward: cleanReward({ gems: gems }) };
}

function leagueRewardSpec(id) {
  const key = String(id == null ? '' : id);
  if (!hasOwn(LEAGUE_BY_ID, key)) return { ok: false, error: 'unknown_reward' };
  const l = LEAGUE_BY_ID[key];
  if (!(l.gems > 0)) return { ok: false, error: 'unknown_reward' };
  return { ok: true, kind: 'league', id: key, key: 'league:' + key, min: l.min, reward: cleanReward({ gems: l.gems }) };
}

function achievementRewardSpec(id) {
  const key = String(id == null ? '' : id);
  if (!hasOwn(ACHIEVEMENTS, key)) return { ok: false, error: 'unknown_reward' };
  const a = ACHIEVEMENTS[key];
  return {
    ok: true, kind: 'achievement', id: key, key: 'ach:' + key, goal: a.goal,
    reward: cleanReward({ gems: a.gems, xp: a.xp })
  };
}

function dailyRewardSpec(id, now) {
  const key = String(id == null ? '' : id);
  if (!hasOwn(DAILY_TASKS, key)) return { ok: false, error: 'unknown_reward' };
  const def = DAILY_TASKS[key];
  const date = serverDayKey(now);
  return {
    ok: true, kind: 'daily', id: key, date: date,
    key: 'daily:' + date + ':' + key,
    goal: def.goal, stat: def.stat,
    reward: cleanReward({ gems: def.gems })
  };
}

function weeklyRewardSpec(id, now) {
  const key = String(id == null ? '' : id);
  if (!hasOwn(WEEKLY_TASKS, key)) return { ok: false, error: 'unknown_reward' };
  const def = WEEKLY_TASKS[key];
  const week = serverWeekKey(now);
  return {
    ok: true, kind: 'weekly', id: key, date: week,
    key: 'weekly:' + week + ':' + key,
    goal: def.goal, stat: def.stat,
    reward: cleanReward({ gems: def.gems })
  };
}

function orderRewardSpec(id, now, dayOverride) {
  const key = String(id == null ? '' : id);
  if (!hasOwn(DAILY_ORDERS, key)) return { ok: false, error: 'unknown_reward' };
  const def = DAILY_ORDERS[key];
  const date = dayOverride || serverDayKey(now);
  const reward = { gems: def.gems };
  if (def.bonus && def.bonus.currency && def.bonus.amount > 0) {
    reward[def.bonus.currency] = (reward[def.bonus.currency] || 0) + def.bonus.amount;
  }
  return {
    ok: true, kind: 'order', id: key, date: date,
    key: 'order:' + date + ':' + key,
    goal: def.goal, stat: def.stat,
    bonus: def.bonus,
    reward: cleanReward(reward)
  };
}

/* Разбор ключа вида level:5 / league:cliffs / ach:th5 /
   daily:YYYY-MM-DD:collect / weekly:YYYY-Www:battles / order:YYYY-MM-DD:raid */
function resolveKey(key, nowMs) {
  const now = normalizeNow(nowMs);
  const text = String(key == null ? '' : key);
  /* Событие «Зимний караван / Снежные маяки»: event:ny26:* — логика в
     отдельном модуле server/events.js (окно МСК, kill switch, каталог). */
  if (text.indexOf('event:ny26:') === 0) {
    const evSpec = eventsModule.resolveKey(text, now);
    if (!evSpec || !evSpec.ok) return evSpec || { ok: false, error: 'bad_key' };
    evSpec.reward = cleanReward(evSpec.reward);
    return evSpec;
  }
  /* Недельная награда рейтинга: только косметика (титул/метка).
     Ранг и условия проверяются сервером по индексу в hydrateSpecForServer. */
  let m = /^rating:week:([0-9]{4}-W[0-9]{2})$/.exec(text);
  if (m) {
    return {
      ok: true,
      kind: 'rating_week',
      id: m[1],
      date: m[1],
      key: text,
      reward: cleanReward({}),
      cosmetic: null,
      meta: { type: 'rating_week', week: m[1] }
    };
  }
  /* Удержание: серия подарка дня, возврат, первая неделя. */
  if (retentionModule.isRetentionKey(text)) {
    const retSpec = retentionModule.resolveKey(text, now);
    if (!retSpec || !retSpec.ok) return retSpec || { ok: false, error: 'bad_key' };
    retSpec.reward = cleanReward(retSpec.reward);
    return retSpec;
  }
  m = /^level:([0-9]{1,3})$/.exec(text);
  if (m) {
    const spec = levelRewardSpec(m[1]);
    if (!spec.ok) return spec;
    // Канонический ключ: level:05 и level:5 не должны давать дубль.
    spec.key = 'level:' + spec.level;
    return spec;
  }
  m = /^league:([a-z0-9_]+)$/.exec(text);
  if (m) {
    const spec = leagueRewardSpec(m[1]);
    if (!spec.ok) return spec;
    spec.key = text;
    return spec;
  }
  m = /^ach:([a-z0-9_]+)$/.exec(text);
  if (m) {
    const spec = achievementRewardSpec(m[1]);
    if (!spec.ok) return spec;
    spec.key = text;
    return spec;
  }
  m = /^daily:([0-9]{4}-[0-9]{2}-[0-9]{2}):([a-z0-9_]+)$/.exec(text);
  if (m) {
    const spec = dailyRewardSpec(m[2], now);
    if (!spec.ok) return spec;
    spec.key = text;
    spec.date = m[1];
    return spec;
  }
  m = /^weekly:([0-9]{4}-W[0-9]{2}):([a-z0-9_]+)$/.exec(text);
  if (m) {
    const spec = weeklyRewardSpec(m[2], now);
    if (!spec.ok) return spec;
    spec.key = text;
    spec.date = m[1];
    return spec;
  }
  m = /^order:([0-9]{4}-[0-9]{2}-[0-9]{2}):([a-z0-9_]+)$/.exec(text);
  if (m) {
    const spec = orderRewardSpec(m[2], now, m[1]);
    if (!spec.ok) return spec;
    spec.key = text;
    return spec;
  }
  return { ok: false, error: 'bad_key' };
}

function normalizeKind(kind) {
  const k = String(kind == null ? '' : kind).toLowerCase();
  if (k === 'level' || k === 'levels') return 'level';
  if (k === 'league' || k === 'leagues') return 'league';
  if (k === 'achievement' || k === 'achievements' || k === 'ach') return 'achievement';
  if (k === 'daily' || k === 'daily_task' || k === 'task') return 'daily';
  if (k === 'weekly' || k === 'weekly_task') return 'weekly';
  if (k === 'order' || k === 'daily_order' || k === 'dailyorder') return 'order';
  if (k === 'event' || k === 'ny' || k === 'ny2026' || k === 'event_ny26') return 'event';
  if (k === 'login' || k === 'daily_prize' || k === 'dailyprize' ||
      k === 'login_prize' || k === 'daily_gift' || k === 'dailygift' ||
      k === 'login_streak') return 'daily_prize';
  if (k === 'streak') return 'streak';
  if (k === 'return' || k === 'return_gift' || k === 'returngift') return 'return';
  if (k === 'return_quest' || k === 'returnquest') return 'return_quest';
  if (k === 'onboard' || k === 'onboarding' || k === 'first_week') return 'onboard';
  return '';
}

/* Превращает {kind,id} или {key} из запроса в спецификацию каталога.
   Дата/неделя для daily/weekly/order всегда берётся серверная. */
function specFromBody(body, nowMs) {
  const now = normalizeNow(nowMs);
  if (!isPlainObject(body)) return { ok: false, error: 'bad_key' };
  if (typeof body.key === 'string' && body.key) {
    return resolveKey(body.key, now);
  }
  const kind = normalizeKind(body.kind);
  if (!kind) return { ok: false, error: 'bad_key' };
  let id = body.id;
  if (id == null && body.key == null) {
    // Для порядка можно не передавать id — возьмём из префикса key или
    // потребуем id; здесь только мягкая нормализация чисел.
  }
  if (kind === 'daily_prize' || kind === 'streak' || kind === 'return' ||
      kind === 'return_quest' || kind === 'onboard') {
    const rs = retentionModule.specFromKind(kind, id, now);
    if (rs && rs.ok) rs.reward = cleanReward(rs.reward);
    return rs || { ok: false, error: 'bad_key' };
  }
  if (kind === 'level') {
    if (typeof id === 'string') id = id.replace(/^level:/, '');
    let n = Number(id);
    if (!Number.isInteger(n) || n < 0) return { ok: false, error: 'bad_key' };
    return levelRewardSpec(n);
  }
  if (kind === 'league') {
    if (typeof id === 'string') id = id.replace(/^league:/, '');
    return leagueRewardSpec(id);
  }
  if (kind === 'achievement') {
    if (typeof id === 'string') id = id.replace(/^ach:/, '');
    return achievementRewardSpec(id);
  }
  if (kind === 'daily') {
    if (typeof id === 'string') id = id.replace(/^daily:[0-9-]+:/, '');
    return dailyRewardSpec(id, now);
  }
  if (kind === 'weekly') {
    if (typeof id === 'string') id = id.replace(/^weekly:[0-9W-]+:/, '');
    return weeklyRewardSpec(id, now);
  }
  if (kind === 'order') {
    if (typeof id === 'string') id = id.replace(/^order:[0-9-]+:/, '');
    return orderRewardSpec(id, now);
  }
  if (kind === 'event') {
    let keyText = typeof id === 'string' ? id : String(id == null ? '' : id);
    if (keyText.indexOf('event:') !== 0) keyText = 'event:' + keyText;
    return resolveKey(keyText, now);
  }
  return { ok: false, error: 'bad_key' };
}

function rewardForKey(key, nowMs) {
  const spec = resolveKey(key, nowMs);
  if (!spec.ok) return null;
  return cleanReward(spec.reward);
}

/* ------------------------------------------------------------------ */
/* Проверка условий по текущему save                                   */
/* ------------------------------------------------------------------ */

function statOf(save, key) {
  const stats = (save && isPlainObject(save.stats)) ? save.stats : {};
  return achNum(stats[key]);
}

function buildingLevelsOf(save) {
  let n = 0;
  const list = (save && Array.isArray(save.buildings)) ? save.buildings : [];
  for (const b of list) {
    if (b && Number(b.level) > 0) n += Number(b.level);
  }
  return n;
}

function slotProgress(slot, value, goal) {
  const rawBase = slot ? slot.base : null;
  const base = (rawBase != null && Number.isFinite(Number(rawBase))) ? Number(rawBase) : value;
  const diff = Math.floor(value - base);
  return Math.max(0, Math.min(goal, diff));
}

/* Подставляет серверное состояние, которого нет в сейве клиента:
   - rating_week: текущий недельный ранг из индекса CloudStore;
   - event_snowball: факт открытия входящего снежка сегодня из record.snowball.
   Вызывается в /economy/claim и /economy/sync до applyClaimInternal. */
function hydrateSpecForServer(spec, cloud, player, nowMs) {
  if (!spec || !spec.ok) return spec;
  const now = normalizeNow(nowMs);
  if (spec.kind === 'rating_week') {
    const week = serverWeekKey(now);
    if (spec.date !== week) {
      spec.serverEligibility = { ok: false, error: 'not_eligible', reason: 'week' };
      return spec;
    }
    let info = null;
    try {
      if (cloud && typeof cloud.getPlayerRank === 'function') {
        info = cloud.getPlayerRank(player, { variant: 'public', scope: 'week' });
      }
    } catch (e) { info = null; }
    const rank = info && info.rank ? Number(info.rank) : 0;
    const gain = info && info.entry ? Math.max(0, Math.floor(Number(info.entry.weekGain) || 0)) : 0;
    if (!rank || !info.ok) {
      spec.serverEligibility = { ok: false, error: 'not_eligible', reason: 'rank' };
      return spec;
    }
    if (gain <= 0) {
      spec.serverEligibility = { ok: false, error: 'not_eligible', reason: 'progress' };
      return spec;
    }
    if (rank > 10) {
      spec.serverEligibility = { ok: false, error: 'not_eligible', reason: 'rank' };
      return spec;
    }
    const tier = rank <= 3 ? 'top3' : 'top10';
    const cosmeticId = tier === 'top3' ? 'title_rating_week_storm' : 'badge_rating_week_wind';
    const it = cosmeticsModule.item(cosmeticId);
    spec.rating = { rank: rank, gain: gain, tier: tier, weekKey: week };
    spec.cosmetic = it ? { kind: it.kind, id: it.id, title: it.title } : null;
    spec.serverEligibility = { ok: true };
    return spec;
  }
  if (spec.kind === 'event_snowball') {
    let openedDay = '';
    try {
      const meta = cloud && typeof cloud.peekMeta === 'function' ? cloud.peekMeta(player) : null;
      const sb = meta && isPlainObject(meta.snowball) ? meta.snowball : null;
      openedDay = sb && typeof sb.openedDay === 'string' ? sb.openedDay : '';
    } catch (e) { openedDay = ''; }
    spec.snowballConfirmed = !!(spec.day && openedDay === spec.day);
    return spec;
  }
  return spec;
}

function eligibility(specOrKey, save, nowMs, record) {
  const now = normalizeNow(nowMs);
  const spec = typeof specOrKey === 'string' ? resolveKey(specOrKey, now) : specOrKey;
  if (!spec || !spec.ok) {
    return { ok: false, error: (spec && spec.error) || 'bad_key' };
  }
  if (spec.event === eventsModule.EVENT_ID || /^event_/.test(String(spec.kind || ''))) {
    return eventsModule.eligibility(spec, save, now);
  }
  if (spec.kind === 'rating_week') {
    if (spec.serverEligibility && spec.serverEligibility.ok === false) {
      return spec.serverEligibility;
    }
    if (spec.date !== serverWeekKey(now)) {
      return { ok: false, error: 'not_eligible', reason: 'week' };
    }
    if (!spec.rating || !spec.cosmetic) {
      return { ok: false, error: 'not_eligible', reason: 'rank' };
    }
    return { ok: true };
  }
  if (retentionModule.isRetentionSpec(spec)) {
    return retentionModule.eligibility(spec, save, now, record);
  }
  if (!isPlainObject(save)) {
    return { ok: false, error: 'not_eligible', reason: 'no_save' };
  }
  if (spec.kind === 'level') {
    const lvl = playerLevel(save.xp);
    if (lvl < spec.level) return { ok: false, error: 'not_eligible', reason: 'level' };
    return { ok: true };
  }
  if (spec.kind === 'league') {
    const t = achNum(save.trophies);
    if (t < spec.min) return { ok: false, error: 'not_eligible', reason: 'league' };
    return { ok: true };
  }
  if (spec.kind === 'achievement') {
    const a = ACHIEVEMENTS[spec.id];
    if (!a) return { ok: false, error: 'unknown_reward' };
    const p = Math.max(0, Math.min(a.goal, Math.floor(Number(a.progress(save)) || 0)));
    if (p < a.goal) return { ok: false, error: 'not_eligible', reason: 'achievement' };
    return { ok: true };
  }
  if (spec.kind === 'daily') {
    const today = serverDayKey(now);
    if (spec.date !== today) return { ok: false, error: 'not_eligible', reason: 'day' };
    const day = isPlainObject(save.daily) ? save.daily : null;
    if (!day || day.day !== today) return { ok: false, error: 'not_eligible', reason: 'day' };
    const bag = isPlainObject(day.tasks) ? day.tasks : {};
    const slot = isPlainObject(bag[spec.id]) ? bag[spec.id] : null;
    if (!slot) return { ok: false, error: 'not_eligible', reason: 'no_slot' };
    if (slot.claimed) return { ok: false, error: 'not_eligible', reason: 'claimed' };
    const def = DAILY_TASKS[spec.id];
    const progress = slotProgress(slot, statOf(save, def.stat), def.goal);
    if (progress < def.goal) return { ok: false, error: 'not_eligible', reason: 'progress' };
    return { ok: true };
  }
  if (spec.kind === 'weekly') {
    const week = serverWeekKey(now);
    const monday = serverMondayKey(now);
    if (spec.date !== week && spec.date !== monday) {
      return { ok: false, error: 'not_eligible', reason: 'week' };
    }
    const day = isPlainObject(save.daily) ? save.daily : null;
    if (!day || (day.week !== week && day.week !== monday)) {
      return { ok: false, error: 'not_eligible', reason: 'week' };
    }
    const bag = isPlainObject(day.weekly) ? day.weekly : {};
    const slot = isPlainObject(bag[spec.id]) ? bag[spec.id] : null;
    if (!slot) return { ok: false, error: 'not_eligible', reason: 'no_slot' };
    if (slot.claimed) return { ok: false, error: 'not_eligible', reason: 'claimed' };
    const def = WEEKLY_TASKS[spec.id];
    const progress = slotProgress(slot, statOf(save, def.stat), def.goal);
    if (progress < def.goal) return { ok: false, error: 'not_eligible', reason: 'progress' };
    return { ok: true };
  }
  if (spec.kind === 'order') {
    const today = serverDayKey(now);
    if (spec.date !== today) return { ok: false, error: 'not_eligible', reason: 'day' };
    const o = isPlainObject(save.dailyOrder) ? save.dailyOrder : null;
    if (!o || o.day !== today) return { ok: false, error: 'not_eligible', reason: 'day' };
    if (o.id !== spec.id) return { ok: false, error: 'not_eligible', reason: 'order' };
    if (o.claimed) return { ok: false, error: 'not_eligible', reason: 'claimed' };
    const def = DAILY_ORDERS[spec.id];
    const value = def.stat === 'levels' ? buildingLevelsOf(save) : statOf(save, def.stat);
    const progress = slotProgress({ base: o.base }, value, def.goal);
    if (progress < def.goal) return { ok: false, error: 'not_eligible', reason: 'progress' };
    return { ok: true };
  }
  return { ok: false, error: 'bad_key' };
}

/* Награды, для которых источник истины — только серверный
 * record.economy.ledger. Локальный save.rewardLedger/xpAwards можно
 * подделать, поэтому он не даёт already/награду. Сюда же попадают новые
 * daily-ключи (daily:*, dailyPrize*), когда их добавит каталог. */
function isServerLedgerOnly(spec) {
  if (!spec || !spec.ok) return false;
  if (spec.serverAuthoritative === true) return true;
  const kind = String(spec.kind || '');
  const key = String(spec.key || '');
  if (spec.event === eventsModule.EVENT_ID || /^event_/.test(kind) ||
      key.indexOf('event:') === 0) return true;
  if (kind === 'rating_week' || key.indexOf('rating:week:') === 0) return true;
  if (retentionModule.isRetentionSpec(spec)) return true;
  if (/^(streak|return_gift|return_quest|onboard)$/.test(kind)) return true;
  if (/^(streak:|return:|onboard:)/.test(key)) return true;
  if (/^(daily:|dailyPrize:|daily_prize:)/.test(key)) return true;
  if (kind === 'dailyPrize' || kind === 'daily_prize') return true;
  return false;
}

/* Уже получено? Серверный журнал; для не-серверных наград также
 * клиентский rewardLedger/xpAwards и предметные флаги.
 * Возвращает сохранённую награду или null. */
function alreadyReward(spec, save, record, nowMs) {
  if (!spec || !spec.ok) return null;
  const ledger = (record && isPlainObject(record.economy) && isPlainObject(record.economy.ledger))
    ? record.economy.ledger : null;
  if (ledger && hasOwn(ledger, spec.key) && ledger[spec.key]) {
    const entry = ledger[spec.key];
    return cleanReward(entry && entry.reward ? entry.reward : spec.reward);
  }
  const serverOnly = isServerLedgerOnly(spec);
  if (isPlainObject(save) && !serverOnly) {
    if (isPlainObject(save.rewardLedger) && hasOwn(save.rewardLedger, spec.key) &&
        save.rewardLedger[spec.key]) {
      const entry = save.rewardLedger[spec.key];
      return cleanReward(entry && isPlainObject(entry) && entry.reward ? entry.reward : spec.reward);
    }
    if (isPlainObject(save.xpAwards) && hasOwn(save.xpAwards, spec.key) && save.xpAwards[spec.key]) {
      return cleanReward(spec.reward);
    }
  }
  if (isPlainObject(save)) {
    if (!serverOnly && spec.kind === 'achievement') {
      const bag = isPlainObject(save.achievements) ? save.achievements : null;
      if (bag && bag[spec.id]) return cleanReward(spec.reward);
    }
    if (spec.kind === 'daily') {
      const day = isPlainObject(save.daily) ? save.daily : null;
      const slot = day && isPlainObject(day.tasks) && isPlainObject(day.tasks[spec.id])
        ? day.tasks[spec.id] : null;
      if (slot && slot.claimed && day.day === spec.date) return cleanReward(spec.reward);
    }
    if (!serverOnly && spec.kind === 'weekly') {
      const day = isPlainObject(save.daily) ? save.daily : null;
      const slot = day && isPlainObject(day.weekly) && isPlainObject(day.weekly[spec.id])
        ? day.weekly[spec.id] : null;
      const monday = serverMondayKey(nowMs);
      if (slot && slot.claimed && (day.week === spec.date || day.week === monday)) {
        return cleanReward(spec.reward);
      }
    }
    if (!serverOnly && spec.kind === 'order') {
      const o = isPlainObject(save.dailyOrder) ? save.dailyOrder : null;
      if (o && o.claimed && o.day === spec.date && o.id === spec.id) {
        return cleanReward(spec.reward);
      }
    }
  }
  return null;
}

function snapshotSave(save) {
  try { return JSON.parse(JSON.stringify(save)); } catch (e) { return null; }
}

function restoreSave(save, snap) {
  if (!snap || !isPlainObject(save)) return;
  for (const k of Object.keys(save)) delete save[k];
  for (const k of Object.keys(snap)) save[k] = snap[k];
}

function ensureRecordEconomy(record) {
  if (!isPlainObject(record.economy)) record.economy = {};
  if (!isPlainObject(record.economy.ledger)) record.economy.ledger = {};
  return record.economy;
}

function addResource(save, cur, amount) {
  const add = toInt(amount);
  if (!add) return;
  if (!isPlainObject(save.resources)) save.resources = {};
  const curVal = Number(save.resources[cur]);
  const base = Number.isFinite(curVal) && curVal > 0 ? Math.floor(curVal) : 0;
  save.resources[cur] = Math.min(MAX_RESOURCE, base + add);
}

/* Внутренняя выдача. Возвращает:
 *   {ok:true, key, reward, kind, id, meta} — начислено;
 *   {ok:false, already:true, key, reward} — уже было;
 *   {ok:false, error:'not_eligible'|'invalid_save'} — отказ. */
function applyClaimInternal(save, record, spec, nowMs, cloudMaxBytes) {
  const now = normalizeNow(nowMs);
  if (!spec || !spec.ok) return { ok: false, error: (spec && spec.error) || 'bad_key' };
  /* Помеченный античитом сейв не получает серверные награды (обычное
     облако/игра продолжает работать; флаг снимается легитимным put). */
  if (record && isPlainObject(record.trust) && record.trust.suspicious === true) {
    return { ok: false, error: 'flagged', reason: 'untrusted_save' };
  }
  /* Ежедневный приз: дата — строго сегодняшняя московская, сумма
     пересчитывается сервером по вместимости складов из save.buildings. */
  if (spec.kind === 'daily_prize') {
    const today = serverDayKey(now);
    if (spec.date !== today) {
      return { ok: false, error: 'not_eligible', reason: 'day' };
    }
    spec.reward = cleanReward(retentionModule.dailyPrizeReward(spec.day, save));
  }
  const stored = alreadyReward(spec, save, record, now);
  if (stored) {
    let meta = null;
    try {
      const ecoLedger = record && isPlainObject(record.economy) && isPlainObject(record.economy.ledger)
        ? record.economy.ledger : null;
      if (ecoLedger && isPlainObject(ecoLedger[spec.key]) && isPlainObject(ecoLedger[spec.key].meta)) {
        meta = ecoLedger[spec.key].meta;
      }
      if (!meta && isPlainObject(save) && isPlainObject(save.rewardLedger) &&
          isPlainObject(save.rewardLedger[spec.key]) && isPlainObject(save.rewardLedger[spec.key].meta)) {
        meta = save.rewardLedger[spec.key].meta;
      }
    } catch (e) { meta = null; }
    return {
      ok: false, already: true, key: spec.key, reward: stored,
      kind: spec.kind, id: spec.id, meta: meta
    };
  }
  const elig = eligibility(spec, save, now, record);
  if (!elig.ok) return elig;

  const eco = ensureRecordEconomy(record);
  const reward = cleanReward(spec.reward);
  const snap = snapshotSave(save);
  const nowTs = Math.floor(now);

  /* Побочные эффекты удержания (серия/возврат/первая неделя) применяем до
     общей выдачи награды, чтобы проверка saveProblem видела новые поля. */
  if (retentionModule.isRetentionSpec(spec)) {
    const rr = retentionModule.applyClaim(save, record, spec, now);
    if (!rr || rr.ok !== true) {
      restoreSave(save, snap);
      return rr || { ok: false, error: 'claim_failed' };
    }
  }

  if (!isPlainObject(save.resources)) save.resources = {};
  addResource(save, 'gems', reward.gems);
  addResource(save, 'gold', reward.gold);
  addResource(save, 'elixir', reward.elixir);
  addResource(save, 'dark', reward.dark);

  if (reward.xp > 0) {
    let xp = Number(save.xp);
    if (!Number.isFinite(xp) || xp < 0) xp = 0;
    save.xp = Math.min(MAX_XP, Math.floor(xp) + reward.xp);
    if (!isPlainObject(save.xpAwards)) save.xpAwards = {};
    save.xpAwards[spec.key] = 1;
  }

  if (!isPlainObject(save.rewardLedger)) save.rewardLedger = {};
  const ledgerMeta = { kind: spec.kind, id: spec.id };
  if (spec.cosmetic && spec.cosmetic.id) {
    ledgerMeta.cosmetic = spec.cosmetic.id;
    ledgerMeta.cosmeticKind = spec.cosmetic.kind;
  }
  if (spec.rating) {
    ledgerMeta.rank = spec.rating.rank;
    ledgerMeta.tier = spec.rating.tier;
  }
  save.rewardLedger[spec.key] = {
    at: nowTs,
    reward: reward,
    meta: ledgerMeta
  };
  const responseMeta = Object.assign({}, isPlainObject(spec.meta) ? spec.meta : {}, ledgerMeta);

  if (spec.kind === 'achievement') {
    if (!isPlainObject(save.achievements)) save.achievements = {};
    save.achievements[spec.id] = nowTs;
  } else if (spec.kind === 'daily') {
    if (isPlainObject(save.daily) && isPlainObject(save.daily.tasks) &&
        isPlainObject(save.daily.tasks[spec.id])) {
      save.daily.tasks[spec.id].claimed = true;
    }
  } else if (spec.kind === 'weekly') {
    if (isPlainObject(save.daily) && isPlainObject(save.daily.weekly) &&
        isPlainObject(save.daily.weekly[spec.id])) {
      save.daily.weekly[spec.id].claimed = true;
    }
  } else if (spec.kind === 'order') {
    if (isPlainObject(save.dailyOrder) && save.dailyOrder.id === spec.id) {
      save.dailyOrder.claimed = true;
    }
  }

  const maxBytes = Number(cloudMaxBytes) > 0 ? Number(cloudMaxBytes) : undefined;
  const problem = saveProblem(save, maxBytes);
  if (problem) {
    restoreSave(save, snap);
    return { ok: false, error: 'invalid_save', problem: problem };
  }

  eco.ledger[spec.key] = {
    at: nowTs,
    reward: reward,
    kind: spec.kind,
    id: spec.id,
    meta: ledgerMeta
  };
  // Журнал не должен разрастаться бесконечно.
  // Ключи clanwar:* защищаем от вытеснения: они нужны для идемпотентности
  // наград войн кланов; при переполнении удаляем сначала обычные ключи.
  const keys = Object.keys(eco.ledger);
  if (keys.length > MAX_LEDGER_KEYS) {
    const excess = keys.length - MAX_LEDGER_KEYS;
    const normal = keys.filter(function (k) { return k.indexOf('clanwar:') !== 0; });
    normal.sort(function (a, b) {
      const av = Number(eco.ledger[a] && eco.ledger[a].at) || 0;
      const bv = Number(eco.ledger[b] && eco.ledger[b].at) || 0;
      return av - bv;
    });
    const remove = Math.min(excess, normal.length);
    for (let i = 0; i < remove; i++) delete eco.ledger[normal[i]];
  }

  return {
    ok: true,
    key: spec.key,
    reward: reward,
    kind: spec.kind,
    id: spec.id,
    meta: responseMeta
  };
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

function sendJson(res, status, payload, extra) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }, extra || {}));
  res.end(body);
}

function readJsonBody(req, limit) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', function (chunk) {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        const err = new Error('too_large');
        err.statusCode = 413;
        try { req.destroy(); } catch (e) { /* ignore */ }
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', function () {
      if (done) return;
      done = true;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      let parsed;
      try { parsed = JSON.parse(raw); } catch (e) {
        const err = new Error('bad_json');
        err.statusCode = 400;
        reject(err);
        return;
      }
      if (!isPlainObject(parsed)) {
        const err = new Error('bad_json');
        err.statusCode = 400;
        reject(err);
        return;
      }
      resolve(parsed);
    });
    req.on('error', function (err) {
      if (done) return;
      done = true;
      reject(err);
    });
  });
}

function vkParamsFrom(obj) {
  const out = {};
  const source = isPlainObject(obj && obj.vk) ? obj.vk : obj;
  if (!source) return out;
  for (const key in source) {
    if (!hasOwn(source, key)) continue;
    if (key === 'sign' || key === 'odr' || key.indexOf('vk_') === 0) out[key] = source[key];
  }
  return out;
}

function authFromBody(body, config, cloud) {
  if (!isPlainObject(body)) return { ok: false, error: 'bad_player' };
  if (body.player != null) {
    const player = String(body.player);
    const token = body.token != null ? String(body.token) : '';
    if (!WEB_PLAYER_RE.test(player)) return { ok: false, error: 'bad_player' };
    if (!TOKEN_RE.test(token)) return { ok: false, error: 'token_mismatch' };
    const result = cloud.authWeb(player, token);
    if (!result || !result.ok) return { ok: false, error: (result && result.error) || 'token_mismatch' };
    return { ok: true, player: player };
  }
  if (telegram.hasTgAuth(body)) {
    if (!config || !config.telegramBotToken) return { ok: false, error: 'not_configured' };
    const result = cloud.authTelegram(
      telegram.tgInitDataFrom(body),
      config.telegramBotToken,
      { maxAgeSec: config.telegramAuthMaxAgeSec }
    );
    if (!result || !result.ok) return { ok: false, error: (result && result.error) || 'bad_init_data' };
    return { ok: true, player: result.player };
  }
  const source = isPlainObject(body.vk) ? body.vk : body;
  const vk = vkParamsFrom(body);
  const hasVk = !!(source && (
    source.vk_user_id != null || source.vk_app_id != null ||
    source.vk_ != null || source.sign != null
  )) || Object.keys(vk).length > 0;
  if (!hasVk) return { ok: false, error: 'bad_player' };
  if (config && !config.appSecret) return { ok: false, error: 'not_configured' };
  const result = cloud.authVk(vk, config && config.appId, config && config.appSecret);
  if (!result || !result.ok) return { ok: false, error: (result && result.error) || 'bad_sign' };
  return { ok: true, player: result.player };
}

function authStatus(error) {
  if (error === 'not_configured') return 503;
  if (error === 'bad_player' || error === 'bad_json' || error === 'bad_key') return 400;
  return 403;
}

function ledgerOfState(auth, cloud) {
  const player = auth.player;
  let rev = 0;
  let serverLedger = {};
  let save = null;
  let meta = null;
  if (cloud && typeof cloud.peekMeta === 'function') {
    meta = cloud.peekMeta(player);
  }
  if (meta) {
    rev = Number(meta.rev) || 0;
    if (isPlainObject(meta.economy) && isPlainObject(meta.economy.ledger)) {
      serverLedger = meta.economy.ledger;
    }
  }
  // peekMeta не отдаёт save; для объединения с клиентским ledger читаем
  // save отдельно (peek без побочных эффектов). Если peek нет — только серверный.
  if (cloud && typeof cloud.peek === 'function') {
    try {
      const p = cloud.peek(player);
      if (p) {
        if (!meta) rev = Number(p.rev) || rev;
        if (isPlainObject(p.save)) save = p.save;
      }
    } catch (e) { /* ignore */ }
  } else if (!meta && cloud && typeof cloud.get === 'function') {
    // Крайний fallback для старого CloudStore (может вплавить заказы).
    try {
      const g = cloud.get(player);
      if (g && g.ok) {
        rev = Number(g.rev) || rev;
        if (isPlainObject(g.save)) save = g.save;
      }
    } catch (e) { /* ignore */ }
  }
  const ledger = {};
  let count = 0;
  if (isPlainObject(serverLedger)) {
    for (const k in serverLedger) {
      if (!hasOwn(serverLedger, k) || count >= MAX_LEDGER_KEYS) continue;
      const e = serverLedger[k];
      ledger[k] = {
        at: Number(e && e.at) || 0,
        reward: cleanReward(e && e.reward),
        server: true
      };
      count++;
    }
  }
  if (save && isPlainObject(save.rewardLedger)) {
    for (const k in save.rewardLedger) {
      if (!hasOwn(save.rewardLedger, k) || count >= MAX_LEDGER_KEYS) continue;
      if (hasOwn(ledger, k)) continue;
      const e = save.rewardLedger[k];
      ledger[k] = {
        at: Number(e && e.at) || 0,
        reward: cleanReward(e && e.reward),
        server: false
      };
      count++;
    }
  }
  return { rev: rev, ledger: ledger, keys: Object.keys(ledger).sort() };
}

function parseLimit(value, dflt, max) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return dflt;
  return Math.max(1, Math.min(max, Math.floor(n)));
}

const BOARD_LEAGUES = [
  { min: 0, name: 'Лига Бриза' },
  { min: 400, name: 'Лига Ветров' },
  { min: 1000, name: 'Лига Гроз' },
  { min: 1800, name: 'Небесная лига' },
  { min: 3000, name: 'Легенды небес' }
];

function leagueNameFor(trophies) {
  let name = BOARD_LEAGUES[0].name;
  for (const l of BOARD_LEAGUES) if (trophies >= l.min) name = l.name;
  return name;
}

function buildLeaderboard(cloud, limit, options) {
  const opts = options || {};
  const scope = opts.scope === 'week' ? 'week' : 'all';
  const th = parseThFilter(opts.th != null ? opts.th : '');
  try {
    if (cloud && typeof cloud.getLeaderboard === 'function') {
      const board = cloud.getLeaderboard('economy', limit, {
        scope: scope, th: th.ok && th.active ? th.label : ''
      });
      if (board && Array.isArray(board.players)) return board;
    }
  } catch (e) { /* fallback на полный скан ниже */ }
  let records = [];
  try {
    if (cloud && typeof cloud.saves === 'function') records = cloud.saves();
  } catch (e) { records = []; }
  const nowMs = Date.now();
  const weekKey = serverWeekKey(nowMs);
  const list = [];
  if (Array.isArray(records)) {
    for (const record of records) {
      if (!record || !isPlainObject(record.save)) continue;
      if (isPlainObject(record.trust) && record.trust.suspicious === true) continue;
      const save = record.save;
      const tRaw = save.trophies == null ? 0 : Number(save.trophies);
      if (!Number.isFinite(tRaw) || tRaw < 0 || tRaw > 1e7) continue;
      const thLevel = Math.max(1, Math.min(100, Math.floor(thLevelOf(save) || 1)));
      if (th.ok && th.active && (thLevel < th.min || thLevel > th.max)) continue;
      const xp = Number.isFinite(Number(save.xp)) && Number(save.xp) >= 0 && Number(save.xp) <= MAX_XP
        ? Math.floor(Number(save.xp)) : 0;
      const name = typeof save.name === 'string' && save.name.trim()
        ? save.name.trim().slice(0, 32) : 'Вождь';
      const trophies = Math.floor(tRaw);
      const rw = isPlainObject(record.ratingWeek) ? record.ratingWeek : {};
      const weekGain = rw.week === weekKey && Number.isFinite(Number(rw.gained))
        ? Math.max(0, Math.floor(Number(rw.gained))) : 0;
      list.push({
        name: name, th: thLevel, trophies: trophies, xp: xp,
        level: playerLevel(xp), league: leagueNameFor(trophies),
        cosmetics: cosmeticsModule.publicProjection(save, record),
        weekGain: weekGain
      });
    }
  }
  list.sort(function (a, b) {
    if (scope === 'week' && b.weekGain !== a.weekGain) return b.weekGain - a.weekGain;
    if (b.trophies !== a.trophies) return b.trophies - a.trophies;
    if (b.xp !== a.xp) return b.xp - a.xp;
    return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
  });
  const players = list.slice(0, limit).map(function (item, index) {
    const row = {
      rank: index + 1,
      name: item.name,
      th: item.th,
      trophies: item.trophies,
      xp: item.xp,
      level: item.level,
      league: item.league,
      cosmetics: item.cosmetics
    };
    if (scope === 'week') row.weekGain = item.weekGain;
    return row;
  });
  return {
    updatedAt: new Date(nowMs).toISOString(),
    weekKey: weekKey,
    scope: scope,
    th: th.ok && th.active ? th.label : null,
    players: players
  };
}

async function handleEconomyRequest(req, res, url, config, cloud, store, corsHeaders) {
  const method = req.method || 'GET';
  const pathname = url && url.pathname ? url.pathname : '';
  const headers = Object.assign({}, corsHeaders || {});

  if (!cloud) {
    sendJson(res, 503, { ok: false, error: 'not_configured' }, headers);
    return true;
  }

  if (pathname === '/economy/time' || pathname === '/time') {
    if (method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, headers);
      return true;
    }
    const now = serverNow();
    sendJson(res, 200, {
      ok: true, now: now, dayKey: serverDayKey(now), weekKey: serverWeekKey(now),
      event: eventsModule.eventState(now)
    }, headers);
    return true;
  }

  if (pathname === '/economy/leaderboard' || pathname === '/leaderboard') {
    if (method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, headers);
      return true;
    }
    const scope = parseLeaderboardScope(url.searchParams && url.searchParams.get('scope'));
    if (!scope) {
      sendJson(res, 400, { ok: false, error: 'bad_scope' }, headers);
      return true;
    }
    const th = parseThFilter(url.searchParams && url.searchParams.get('th'));
    if (!th.ok) {
      sendJson(res, 400, { ok: false, error: 'bad_th' }, headers);
      return true;
    }
    let limit = 20;
    try { limit = parseLimit(url.searchParams && url.searchParams.get('limit'), 20, 100); } catch (e) { limit = 20; }
    const board = buildLeaderboard(cloud, limit, {
      scope: scope, th: th.active ? th.label : ''
    });
    sendJson(res, 200, {
      ok: true, updatedAt: board.updatedAt,
      weekKey: board.weekKey, scope: scope, th: th.active ? th.label : null,
      players: board.players, top: board.players
    }, headers);
    return true;
  }

  if (pathname === '/economy/state') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, headers);
      return true;
    }
    let body;
    try {
      body = await readJsonBody(req, BODY_LIMIT_SMALL);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: 'bad_json' }, headers);
      return true;
    }
    const auth = authFromBody(body, config, cloud);
    if (!auth.ok) {
      sendJson(res, authStatus(auth.error), { ok: false, error: auth.error }, headers);
      return true;
    }
    const now = serverNow();
    const state = ledgerOfState(auth, cloud);
    sendJson(res, 200, {
      ok: true,
      now: now,
      dayKey: serverDayKey(now),
      weekKey: serverWeekKey(now),
      rev: state.rev,
      ledger: state.ledger,
      keys: state.keys,
      event: eventsModule.eventState(now)
    }, headers);
    return true;
  }

  if (pathname === '/economy/claim') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, headers);
      return true;
    }
    let body;
    try {
      body = await readJsonBody(req, BODY_LIMIT_SMALL);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: 'bad_json' }, headers);
      return true;
    }
    const auth = authFromBody(body, config, cloud);
    if (!auth.ok) {
      sendJson(res, authStatus(auth.error), { ok: false, error: auth.error }, headers);
      return true;
    }
    const now = serverNow();
    let spec = specFromBody(body, now);
    if (!spec.ok) {
      sendJson(res, 400, { ok: false, error: spec.error }, headers);
      return true;
    }
    spec = hydrateSpecForServer(spec, cloud, auth.player, now);
    let mutatedSave = null;
    let upd;
    try {
      upd = cloud.update(auth.player, function (save, record) {
        mutatedSave = save;
        return applyClaimInternal(save, record, spec, now,
          cloud && Number.isFinite(Number(cloud.maxBytes)) ? cloud.maxBytes : undefined);
      });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: 'claim_failed' }, headers);
      return true;
    }
    if (!upd || upd.ok !== true) {
      if (upd && upd.already) {
        let meta = isPlainObject(upd.meta) ? upd.meta : null;
        if (!meta && mutatedSave && isPlainObject(mutatedSave.rewardLedger) &&
            isPlainObject(mutatedSave.rewardLedger[spec.key]) &&
            isPlainObject(mutatedSave.rewardLedger[spec.key].meta)) {
          meta = mutatedSave.rewardLedger[spec.key].meta;
        }
        const cosmeticItem = meta && typeof meta.cosmetic === 'string'
          ? cosmeticsModule.item(meta.cosmetic) : null;
        sendJson(res, 200, {
          ok: true, already: true, key: spec.key,
          reward: cleanReward(upd.reward || spec.reward),
          kind: upd.kind || spec.kind,
          id: upd.id != null ? upd.id : spec.id,
          meta: meta,
          cosmetic: cosmeticItem
            ? { kind: cosmeticItem.kind, id: cosmeticItem.id, title: cosmeticItem.title }
            : (spec.cosmetic || null),
          rev: stateRev(auth, cloud),
          save: mutatedSave
        }, headers);
        return true;
      }
      const error = (upd && upd.error) || 'claim_failed';
      if (error === 'flagged') {
        sendJson(res, 403, { ok: false, error: 'flagged', key: spec.key }, headers);
        return true;
      }
      if (error === 'not_found') {
        sendJson(res, 404, { ok: false, error: 'not_found' }, headers);
        return true;
      }
      if (error === 'not_eligible') {
        sendJson(res, 403, {
          ok: false, error: 'not_eligible', reason: upd.reason || '', key: spec.key
        }, headers);
        return true;
      }
      if (error === 'invalid_save') {
        sendJson(res, 409, { ok: false, error: 'invalid_save', key: spec.key }, headers);
        return true;
      }
      const status = error === 'bad_key' || error === 'unknown_reward' ? 400 : 500;
      sendJson(res, status, { ok: false, error: error, key: spec.key }, headers);
      return true;
    }
    const r = upd.result || {};
    const rMeta = isPlainObject(r.meta) ? r.meta : null;
    const rCos = rMeta && typeof rMeta.cosmetic === 'string'
      ? cosmeticsModule.item(rMeta.cosmetic) : null;
    sendJson(res, 200, {
      ok: true,
      already: false,
      key: r.key || spec.key,
      reward: cleanReward(r.reward || spec.reward),
      kind: r.kind || spec.kind,
      id: r.id || spec.id,
      meta: rMeta || r.meta || spec.meta || null,
      cosmetic: rCos ? { kind: rCos.kind, id: rCos.id, title: rCos.title } : (spec.cosmetic || null),
      rev: upd.rev,
      save: mutatedSave
    }, headers);
    return true;
  }

  if (pathname === '/economy/sync') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, headers);
      return true;
    }
    let body;
    try {
      body = await readJsonBody(req, BODY_LIMIT_SYNC);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: 'bad_json' }, headers);
      return true;
    }
    const auth = authFromBody(body, config, cloud);
    if (!auth.ok) {
      sendJson(res, authStatus(auth.error), { ok: false, error: auth.error }, headers);
      return true;
    }
    const claims = Array.isArray(body.claims) ? body.claims.slice(0, MAX_SYNC_CLAIMS) : [];
    if (!Array.isArray(body.claims)) {
      sendJson(res, 400, { ok: false, error: 'bad_claims' }, headers);
      return true;
    }
    const now = serverNow();
    let mutatedSave = null;
    const results = [];
    let changed = false;
    let currentRev = 0;
    let upd;
    try {
      upd = cloud.update(auth.player, function (save, record) {
        mutatedSave = save;
        currentRev = Number(record.rev) || 0;
        for (const raw of claims) {
          let spec = specFromBody(raw, now);
          if (!spec.ok) {
            results.push({
              key: (raw && typeof raw.key === 'string' && raw.key) || null,
              kind: raw && raw.kind || null,
              id: raw && raw.id != null ? raw.id : null,
              ok: false, already: false, error: spec.error || 'bad_key'
            });
            continue;
          }
          spec = hydrateSpecForServer(spec, cloud, auth.player, now);
          const res = applyClaimInternal(save, record, spec, now,
            cloud && Number.isFinite(Number(cloud.maxBytes)) ? cloud.maxBytes : undefined);
          if (res.ok) {
            changed = true;
            results.push({
              key: spec.key, kind: spec.kind, id: spec.id,
              ok: true, already: false, reward: cleanReward(res.reward),
              meta: isPlainObject(res.meta) ? res.meta : null
            });
          } else if (res.already) {
            results.push({
              key: spec.key, kind: spec.kind, id: spec.id,
              ok: true, already: true, reward: cleanReward(res.reward || spec.reward),
              meta: isPlainObject(res.meta) ? res.meta : null
            });
          } else {
            results.push({
              key: spec.key, kind: spec.kind, id: spec.id,
              ok: false, already: false, error: res.error || 'not_eligible',
              reason: res.reason || ''
            });
          }
        }
        if (!changed) return { ok: false, no_change: true };
        return { ok: true };
      });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: 'sync_failed' }, headers);
      return true;
    }
    if (!upd || (upd.ok !== true && !upd.no_change)) {
      const error = (upd && upd.error) || 'sync_failed';
      if (error === 'flagged') {
        sendJson(res, 403, { ok: false, error: 'flagged', results: results }, headers);
        return true;
      }
      if (error === 'not_found') {
        sendJson(res, 404, { ok: false, error: 'not_found' }, headers);
        return true;
      }
      sendJson(res, 500, { ok: false, error: error }, headers);
      return true;
    }
    if (results.length && results.every(function (r) { return r && r.error === 'flagged'; })) {
      sendJson(res, 403, { ok: false, error: 'flagged', results: results }, headers);
      return true;
    }
    const rev = upd.ok ? Number(upd.rev) || 0 : stateRev(auth, cloud, currentRev);
    sendJson(res, 200, {
      ok: true,
      results: results,
      rev: rev,
      save: mutatedSave
    }, headers);
    return true;
  }

  return false;
}

function stateRev(auth, cloud, fallback) {
  try {
    if (cloud && typeof cloud.peekMeta === 'function') {
      const m = cloud.peekMeta(auth.player);
      if (m) return Number(m.rev) || 0;
    }
    if (cloud && typeof cloud.peek === 'function') {
      const p = cloud.peek(auth.player);
      if (p) return Number(p.rev) || 0;
    }
  } catch (e) { /* ignore */ }
  return Number(fallback) || 0;
}

module.exports = {
  catalog,
  CATALOG: catalog,
  rewardForKey,
  eligibility,
  resolveKey,
  specFromBody,
  cleanReward,
  levelReward,
  xpForLevel,
  playerLevel,
  serverNow,
  serverDayKey,
  serverWeekKey,
  serverMondayKey,
  authFromBody,
  hydrateSpecForServer,
  handleEconomyRequest,
  buildLeaderboard,
  isServerLedgerOnly
};
