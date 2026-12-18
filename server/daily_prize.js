/* SkyNew — серверная логика ежедневного приза входа (недельный цикл 7 дней).
 *
 * Правила владельца:
 *   - один клейм в московские сутки (время сервера, UTC+3);
 *   - дни идут строго подряд; пропуск хотя бы одного дня или новый день
 *     после 7-го начинают цикл с дня 1 (заморозки нет);
 *   - награда дня: алмазы + процент от максимальной вместимости складов
 *     золота и эфира игрока (State.capacity('gold'/'elixir')).
 *
 * Таблица наград (финальная):
 *   1: 1 алмаз + 5%   2: 1 алмаз + 6%   3: 2 алмаза + 8%
 *   4: 3 алмаза + 10% 5: 4 алмаза + 11% 6: 7 алмазов + 13%
 *   7: 10 алмазов + 15% золота и 15% эфира
 *
 * Ключ ledger: login:<YYYY-MM-DD>:<day>. Сервер считает день и серию сам
 * по record.economy.ledger, а вместимость — по save.buildings и таблицам
 * server/plausibility_data.js (сгенерированы из js/data). Клиентский
 * save.rewardLedger не является доказательством для новых ключей; при
 * cloud.put проверяются только честные офлайн-клеймы, продолжающие серию
 * с ожидаемого серверного дня, и импортируются в record.economy.ledger.
 */
'use strict';

const timeModule = require('./time.js');
const DATA = require('./plausibility_data.js');
const LEGACY_IDS = require('./legacy_ids.js').LEGACY_IDS;

const MSK_OFFSET_MS = 3 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
const CYCLE = 7;
const MAX_GEMS = 1e9;
const MAX_RESOURCE = 1e12;
const MAX_XP = 1e9;
const MAX_TS = 4102444800000;

const DAYS = [
  { day: 1, gems: 1, goldPct: 5, elixirPct: 5 },
  { day: 2, gems: 1, goldPct: 6, elixirPct: 6 },
  { day: 3, gems: 2, goldPct: 8, elixirPct: 8 },
  { day: 4, gems: 3, goldPct: 10, elixirPct: 10 },
  { day: 5, gems: 4, goldPct: 11, elixirPct: 11 },
  { day: 6, gems: 7, goldPct: 13, elixirPct: 13 },
  { day: 7, gems: 10, goldPct: 15, elixirPct: 15 }
];

const CATALOG = {
  cycle: CYCLE,
  days: DAYS,
  keyPrefix: 'login:',
  field: 'dailyPrize',
  sampleKeys: ['login:YYYY-MM-DD:1', 'login:YYYY-MM-DD:7']
};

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

function isIntNonNeg(v) {
  return typeof v === 'number' && Number.isFinite(v) &&
    v >= 0 && Math.floor(v) === v;
}

function cleanReward(raw) {
  const src = isPlainObject(raw) ? raw : {};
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
  try {
    if (timeModule && typeof timeModule.serverNow === 'function') {
      const n = Number(timeModule.serverNow());
      if (Number.isFinite(n)) return n;
    }
  } catch (e) { /* fallback */ }
  return Date.now();
}

function dayKeyOf(ms) {
  const n = Number.isFinite(Number(ms)) ? Number(ms) : serverNow();
  try {
    if (timeModule && typeof timeModule.serverDayKey === 'function') {
      const k = timeModule.serverDayKey(n);
      if (typeof k === 'string' && k) return k;
    }
  } catch (e) { /* fallback */ }
  return new Date(n + MSK_OFFSET_MS).toISOString().slice(0, 10);
}

/* Валидный календарный ключ даты (2026-02-31 отклоняется). */
function dayMs(dayKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dayKey || ''))) return NaN;
  const t = Date.parse(String(dayKey) + 'T00:00:00+03:00');
  if (!Number.isFinite(t)) return NaN;
  return dayKeyOf(t) === String(dayKey) ? t : NaN;
}

function isValidDayKey(dayKey) {
  return Number.isFinite(dayMs(dayKey));
}

function addDaysKey(dayKey, delta) {
  const base = dayMs(dayKey);
  if (!Number.isFinite(base)) return '';
  return dayKeyOf(base + Math.trunc(Number(delta) || 0) * DAY_MS);
}

function diffDays(a, b) {
  const ta = dayMs(a);
  const tb = dayMs(b);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return NaN;
  return Math.round((tb - ta) / DAY_MS);
}

/* ------------------------------------------------------------------ */
/* Вместимость складов (зеркало State.capacity в js/core/state.js)     */
/* ------------------------------------------------------------------ */

function normType(type) {
  if (typeof type !== 'string') return '';
  return LEGACY_IDS[type] || type;
}

function resourceOfType(type) {
  const def = DATA.buildings[type];
  if (def && def.resource) return def.resource;
  if (type === 'gold_vein' || type === 'gold_barn') return 'gold';
  if (type === 'cloud_catcher' || type === 'ether_storage') return 'elixir';
  if (type === 'deep_drill' || type === 'mrak_storage') return 'dark';
  return null;
}

function thLevelOfSave(save) {
  if (!isPlainObject(save) || !Array.isArray(save.buildings)) return 1;
  for (const b of save.buildings) {
    if (!b || normType(b.type) !== 'citadel') continue;
    const level = Math.max(1, Math.floor(Number(b.level) || 1));
    const upTo = Number(b.upTo);
    return Number.isFinite(upTo) && upTo > 0 ? Math.min(level, Math.floor(upTo)) : level;
  }
  return 1;
}

function thDefFor(thLevel) {
  const max = Array.isArray(DATA.th) ? DATA.th.length : 0;
  if (!max) return null;
  const n = Math.max(1, Math.min(max, Math.floor(Number(thLevel) || 1)));
  return DATA.th[n - 1] || null;
}

function storageMaxForTH(cur, thLevel) {
  const thDef = thDefFor(thLevel);
  if (!thDef) return 0;
  const th = Math.max(1, Math.min(DATA.th.length, Math.floor(Number(thLevel) || 1)));
  let total = 0;
  for (const type of Object.keys(DATA.buildings)) {
    const def = DATA.buildings[type];
    if (!def || def.category !== 'storage' || resourceOfType(type) !== cur) continue;
    const limit = (thDef.limits && thDef.limits[type]) || 0;
    if (limit <= 0) continue;
    const caps = Array.isArray(def.capacity) ? def.capacity : [];
    const ths = Array.isArray(def.th) ? def.th : [];
    let best = 0;
    for (let i = 0; i < caps.length; i++) {
      if ((ths[i] || 1) <= th && (Number(caps[i]) || 0) > best) {
        best = Number(caps[i]) || 0;
      }
    }
    total += limit * best;
  }
  return total;
}

function storageCapacityOfSave(save, cur) {
  if (!isPlainObject(save)) return 0;
  const thLevel = thLevelOfSave(save);
  const thDef = thDefFor(thLevel);
  const thMax = thDef && thDef.storageCap ? Number(thDef.storageCap[cur]) || 0 : 0;
  if (thMax <= 0) return 0;

  let built = 0;
  const list = Array.isArray(save.buildings) ? save.buildings : [];
  for (const b of list) {
    if (!b) continue;
    const level = Math.floor(Number(b.level) || 0);
    if (level <= 0) continue;
    const type = normType(b.type);
    const def = DATA.buildings[type];
    if (!def || def.category !== 'storage') continue;
    if (resourceOfType(type) !== cur) continue;
    const caps = Array.isArray(def.capacity) ? def.capacity : [];
    if (!caps.length) continue;
    const idx = Math.max(0, Math.min(caps.length - 1, level - 1));
    built += Number(caps[idx]) || 0;
  }
  if (built <= 0) return 0;

  const maxPossible = storageMaxForTH(cur, thLevel);
  const base = Math.max(0, thMax - maxPossible);
  return Math.min(thMax, base + built);
}

/* ------------------------------------------------------------------ */
/* Награда дня                                                         */
/* ------------------------------------------------------------------ */

function dayDef(day) {
  const n = Math.floor(Number(day));
  if (!Number.isInteger(n) || n < 1 || n > CYCLE) return null;
  return DAYS[n - 1] || null;
}

function rewardForDay(day, save) {
  const def = dayDef(day);
  if (!def) return cleanReward({});
  const goldCap = storageCapacityOfSave(save, 'gold');
  const elixirCap = storageCapacityOfSave(save, 'elixir');
  const gold = Math.floor(goldCap * def.goldPct / 100);
  const elixir = Math.floor(elixirCap * def.elixirPct / 100);
  return cleanReward({
    gems: def.gems,
    gold: gold > 0 ? gold : 0,
    elixir: elixir > 0 ? elixir : 0,
    dark: 0,
    xp: 0
  });
}

/* ------------------------------------------------------------------ */
/* История серверного ledger                                           */
/* ------------------------------------------------------------------ */

const LOGIN_KEY_RE = /^login:(\d{4}-\d{2}-\d{2}):([1-7])$/;

function parseLoginEntries(ledger) {
  const byKey = {};
  if (!isPlainObject(ledger)) return [];
  for (const k in ledger) {
    if (!hasOwn(ledger, k) || !ledger[k]) continue;
    const m = LOGIN_KEY_RE.exec(k);
    if (!m) continue;
    const dms = dayMs(m[1]);
    if (!Number.isFinite(dms)) continue;
    const day = Number(m[2]);
    if (!dayDef(day)) continue;
    const entry = ledger[k];
    const atRaw = isPlainObject(entry) ? Number(entry.at) : 0;
    const at = Number.isFinite(atRaw) && atRaw > 0 ? atRaw : dms;
    byKey[k] = {
      key: k,
      date: m[1],
      day: day,
      at: at,
      reward: isPlainObject(entry) && isPlainObject(entry.reward)
        ? cleanReward(entry.reward) : null
    };
  }
  const list = Object.keys(byKey).map(function (k) { return byKey[k]; });
  list.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.at !== b.at) return a.at - b.at;
    return a.day - b.day;
  });
  const byDate = [];
  for (const e of list) {
    const last = byDate[byDate.length - 1];
    if (last && last.date === e.date) byDate[byDate.length - 1] = e;
    else byDate.push(e);
  }
  return byDate;
}

function serverLedgerOf(record) {
  if (!isPlainObject(record) || !isPlainObject(record.economy)) return null;
  return isPlainObject(record.economy.ledger) ? record.economy.ledger : null;
}

/* План ежедневного приза на сейчас. Серия считается ТОЛЬКО по
   record.economy.ledger (серверная история); клиентский сейв не влияет. */
function derivePlan(save, record, nowMs) {
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : serverNow();
  const today = dayKeyOf(now);
  const entries = parseLoginEntries(serverLedgerOf(record));
  const latest = entries.length ? entries[entries.length - 1] : null;
  const nextMidnight = dayMs(today) + DAY_MS;

  function pack(day, claimed, reset, gapDays, keyDay, cycleDay, last) {
    const def = dayDef(day) || DAYS[0];
    const computed = rewardForDay(day, save);
    let reward = computed;
    if (claimed && last && last.reward && last.reward.gems === def.gems) {
      reward = cleanReward(last.reward);
    }
    return {
      today: today,
      entries: entries,
      last: last || null,
      lastDay: last ? last.date : '',
      claimedToday: !!claimed,
      cycleDay: cycleDay,
      completedDays: claimed ? cycleDay : (cycleDay > 1 ? cycleDay - 1 : 0),
      nextDay: day,
      gapDays: gapDays,
      reset: !!reset,
      key: 'login:' + today + ':' + keyDay,
      date: today,
      day: keyDay,
      goldPct: def.goldPct,
      elixirPct: def.elixirPct,
      reward: reward,
      nextReward: claimed
        ? rewardForDay(cycleDay === CYCLE ? 1 : cycleDay + 1, save)
        : reward,
      nextMidnight: nextMidnight
    };
  }

  if (!latest) {
    return pack(1, false, false, 0, 1, 0, null);
  }
  if (latest.date === today) {
    const cycleDay = latest.day;
    const nextDay = cycleDay === CYCLE ? 1 : cycleDay + 1;
    return pack(nextDay, true, false, 0, cycleDay, cycleDay, latest);
  }
  let gap = diffDays(latest.date, today);
  if (!Number.isFinite(gap) || gap < 1) gap = 1;
  let nextDay;
  let reset = false;
  if (gap === 1 && latest.day < CYCLE) {
    nextDay = latest.day + 1;
  } else {
    nextDay = 1;
    reset = true; // пропуск дня или новый цикл после 7-го
  }
  return pack(nextDay, false, reset, gap, nextDay, nextDay, latest);
}

/* ------------------------------------------------------------------ */
/* Ключи / спецификации                                               */
/* ------------------------------------------------------------------ */

function resolveKey(text, nowMs) {
  const m = LOGIN_KEY_RE.exec(String(text == null ? '' : text));
  if (!m) return null;
  if (!Number.isFinite(dayMs(m[1]))) return { ok: false, error: 'bad_key' };
  const day = Number(m[2]);
  const def = dayDef(day);
  if (!def) return { ok: false, error: 'unknown_reward' };
  const today = dayKeyOf(nowMs);
  return {
    ok: true,
    retention: true,
    kind: 'daily_prize',
    id: String(day),
    key: 'login:' + m[1] + ':' + day,
    date: m[1],
    day: day,
    today: today,
    goldPct: def.goldPct,
    elixirPct: def.elixirPct,
    reward: cleanReward({ gems: def.gems }),
    cosmetic: null,
    meta: { kind: 'daily_prize', day: day, date: m[1] }
  };
}

function specFromKind(kind, id, nowMs) {
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : serverNow();
  const rawId = id == null ? '' : String(id);
  if (rawId.indexOf('login:') === 0) return resolveKey(rawId, now);
  if (/^\d{4}-\d{2}-\d{2}:[1-7]$/.test(rawId)) {
    const r = resolveKey('login:' + rawId, now);
    return r || { ok: false, error: 'bad_key' };
  }
  if (/^[1-7]$/.test(rawId)) {
    const r = resolveKey('login:' + dayKeyOf(now) + ':' + rawId, now);
    return r || { ok: false, error: 'bad_key' };
  }
  return { ok: false, error: 'bad_key' };
}

/* ------------------------------------------------------------------ */
/* Проверка условий и выдача                                           */
/* ------------------------------------------------------------------ */

function eligibility(spec, save, nowMs, record) {
  if (!isPlainObject(save)) return { ok: false, error: 'not_eligible', reason: 'no_save' };
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : serverNow();
  const today = dayKeyOf(now);
  if (!spec || spec.kind !== 'daily_prize') return { ok: false, error: 'bad_key' };
  if (spec.date !== today) return { ok: false, error: 'not_eligible', reason: 'day' };
  const plan = derivePlan(save, record || null, now);
  if (plan.claimedToday) return { ok: false, error: 'not_eligible', reason: 'day' };
  if (spec.day !== plan.nextDay) {
    return { ok: false, error: 'not_eligible', reason: 'streak' };
  }
  return { ok: true };
}

function applyClaim(save, record, spec, nowMs) {
  if (!isPlainObject(save)) return { ok: false, error: 'not_eligible', reason: 'no_save' };
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : serverNow();
  save.dailyPrize = {
    v: 1,
    lastDay: spec.date,
    day: spec.day
  };
  save.lastDaily = Math.floor(now);
  return { ok: true };
}

/* Уже получено? Для новых ключей доверяем ТОЛЬКО серверному ledger. */
function alreadyReward(spec, save, record) {
  if (!spec || spec.kind !== 'daily_prize') return null;
  const ledger = serverLedgerOf(record);
  if (!ledger) return null;
  if (!hasOwn(ledger, spec.key) || !ledger[spec.key]) return null;
  const entry = ledger[spec.key];
  return cleanReward(entry && isPlainObject(entry.reward) ? entry.reward : spec.reward);
}

/* ------------------------------------------------------------------ */
/* Офлайн-сверка при cloud.put                                         */
/* ------------------------------------------------------------------ */

/* Клиент мог получить приз офлайн через локальный Rewards.grantOnce —
   в save.rewardLedger лежит ключ login:D:day с точной суммой. При
   сохранении в облако переносим в серверный ledger только цепочку,
   которая строго продолжает серверную историю с ожидаемого дня, с
   корректной датой (не в будущем) и суммой не выше табличной.
   Поддельный день 7 без предыдущей серии не импортируется. */
function reconcileOnPut(save, record, nowMs) {
  if (!isPlainObject(save) || !isPlainObject(record)) return 0;
  const clientLedger = isPlainObject(save.rewardLedger) ? save.rewardLedger : null;
  if (!clientLedger) return 0;
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : serverNow();
  const today = dayKeyOf(now);

  const candidates = [];
  for (const k in clientLedger) {
    if (!hasOwn(clientLedger, k) || !clientLedger[k]) continue;
    const m = LOGIN_KEY_RE.exec(k);
    if (!m) continue;
    if (!Number.isFinite(dayMs(m[1]))) continue;
    candidates.push({
      key: k,
      date: m[1],
      day: Number(m[2]),
      entry: clientLedger[k]
    });
  }
  if (!candidates.length) return 0;
  candidates.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.day - b.day;
  });

  const serverLedger = serverLedgerOf(record);
  const existing = parseLoginEntries(serverLedger);
  let last = existing.length ? existing[existing.length - 1] : null;
  let imported = 0;

  for (const c of candidates) {
    if (last && c.date <= last.date) continue;
    if (c.date > today) continue;
    if (last && hasOwn(serverLedger || {}, c.key)) continue;
    const def = dayDef(c.day);
    if (!def) continue;
    let expected;
    if (!last) {
      expected = 1;
    } else {
      const gap = diffDays(last.date, c.date);
      expected = (gap === 1 && last.day < CYCLE) ? last.day + 1 : 1;
    }
    if (c.day !== expected) continue;

    const entry = c.entry;
    const raw = isPlainObject(entry) && isPlainObject(entry.reward) ? entry.reward : null;
    if (!raw) continue;
    if (!isIntNonNeg(raw.gems) || !isIntNonNeg(raw.gold) ||
        !isIntNonNeg(raw.elixir)) continue;
    if (raw.gems !== def.gems) continue;
    const goldCap = storageCapacityOfSave(save, 'gold');
    const elixirCap = storageCapacityOfSave(save, 'elixir');
    const maxGold = Math.floor(goldCap * def.goldPct / 100);
    const maxElixir = Math.floor(elixirCap * def.elixirPct / 100);
    if (raw.gold > maxGold || raw.elixir > maxElixir) continue;

    if (!isPlainObject(record.economy)) record.economy = {};
    if (!isPlainObject(record.economy.ledger)) record.economy.ledger = {};
    const atRaw = Number(entry.at);
    const at = Number.isFinite(atRaw) && atRaw > 0
      ? Math.min(Math.floor(atRaw), Math.floor(now)) : dayMs(c.date);
    record.economy.ledger[c.key] = {
      at: at,
      reward: cleanReward({
        gems: raw.gems, gold: raw.gold, elixir: raw.elixir, dark: 0, xp: 0
      }),
      kind: 'daily_prize',
      id: String(c.day)
    };
    last = { date: c.date, day: c.day };
    imported += 1;
  }
  return imported;
}

/* ------------------------------------------------------------------ */
/* Валидация additive-поля save.dailyPrize                             */
/* ------------------------------------------------------------------ */

function validateDailyPrize(raw) {
  if (!isPlainObject(raw)) return false;
  if (raw.v != null && (typeof raw.v !== 'number' || raw.v !== 1)) return false;
  if (raw.lastDay != null) {
    if (typeof raw.lastDay !== 'string' || raw.lastDay.length > 10) return false;
    if (raw.lastDay !== '' && !isValidDayKey(raw.lastDay)) return false;
  }
  if (raw.day != null) {
    if (typeof raw.day !== 'number' || !Number.isFinite(raw.day) ||
        !Number.isInteger(raw.day) || raw.day < 0 || raw.day > CYCLE) return false;
  }
  return true;
}

module.exports = {
  CYCLE,
  DAYS,
  CATALOG,
  MSK_OFFSET_MS,
  DAY_MS,
  cleanReward,
  dayKeyOf,
  dayMs,
  isValidDayKey,
  addDaysKey,
  diffDays,
  serverNow,
  thLevelOfSave,
  storageMaxForTH,
  storageCapacityOfSave,
  dayDef,
  rewardForDay,
  parseLoginEntries,
  derivePlan,
  resolveKey,
  specFromKind,
  eligibility,
  applyClaim,
  alreadyReward,
  reconcileOnPut,
  validateDailyPrize,
  MAX_TS
};
