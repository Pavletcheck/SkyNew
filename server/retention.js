/* SkyNew — серверная логика удержания (retention):
 *   1) 7-дневная серия подарка дня (streak:*)
 *   2) «Подарок возвращения» и 3 возвратных дела (return:gift:* / return:quest:*)
 *   3) «Первая неделя» для новичков после обучения (onboard:*)
 *
 * Модуль подключается в server/economy.js (каталог/проверка/выдача),
 * server/cloud.js (валидация additive-полей и фиксация возврата по
 * record.updated_at). Время и дни — серверные, Москва UTC+3.
 *
 * Все награды бесплатные, детерминированные и идемпотентные: ключ
 * разбирается по каталогу, награда фиксирована сервером, повторный claim
 * не начисляет дважды. Косметика — только оформление (allowlist).
 */
'use strict';

const timeModule = require('./time.js');
const cosmetics = require('./cosmetics.js');

const MSK_OFFSET_MS = 3 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
const HOUR_MS = 3600 * 1000;
const MAX_TIMESTAMP = 4102444800000;
const MAX_COUNTER = 1e9;

const STREAK_CYCLE = 7;

/* Подарок дня: базовые +2 алмаза сохранены в каждом дне.
   Дни 1–6: суммарно +10 дополнительных алмазов (2/2/2/2/2/3 всего),
   остальное — опыт и небольшие ресурсы. День 7: +7 алмазов (всего 9),
   опыт и ресурсы. Титулов за удержание нет (косметика удержания — только
   метка возвращения). */
const STREAK_DAYS = [
  { day: 1, reward: { gems: 2, gold: 0, elixir: 0, dark: 0, xp: 10 } },
  { day: 2, reward: { gems: 3, gold: 100, elixir: 0, dark: 0, xp: 15 } },
  { day: 3, reward: { gems: 4, gold: 150, elixir: 0, dark: 0, xp: 15 } },
  { day: 4, reward: { gems: 4, gold: 0, elixir: 150, dark: 0, xp: 20 } },
  { day: 5, reward: { gems: 4, gold: 200, elixir: 0, dark: 0, xp: 20 } },
  { day: 6, reward: { gems: 5, gold: 0, elixir: 200, dark: 0, xp: 25 } },
  { day: 7, reward: { gems: 9, gold: 300, elixir: 0, dark: 0, xp: 40 } }
];

const RETURN_MIN_ABSENCE_MS = 3 * DAY_MS;
const RETURN_COOLDOWN_MS = 30 * DAY_MS;
const RETURN_META_WINDOW_MS = 7 * DAY_MS;
const RETURN_SHIELD_HOURS = 4;
const RETURN_GIFT_REWARD = { gems: 3, gold: 0, elixir: 0, dark: 0, xp: 30 };
const RETURN_GIFT_COSMETIC = 'badge_returner';
const RETURN_QUESTS = [
  { id: 'collect', title: 'Собери 300 ресурсов', stat: 'collected', goal: 300,
    reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 15 } },
  { id: 'train', title: 'Обучи 3 войска', stat: 'troopsTrained', goal: 3,
    reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 15 } },
  { id: 'win', title: 'Победи в 1 бою', stat: 'wins', goal: 1,
    reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 20 } }
];

/* Первая неделя: 7 последовательных целей, суммарно 32 алмаза и 110 опыта. */
const ONBOARD_STEPS = [
  { n: 1, id: 'collect', title: 'Собери 200 ресурсов', desc: 'Собирай золото и эфир из жил и коллекторов',
    stat: 'collected', goal: 200, reward: { gems: 4, gold: 0, elixir: 0, dark: 0, xp: 10 } },
  { n: 2, id: 'train', title: 'Обучи 3 войск', desc: 'Тренируй войска в Тренировочном дворе',
    stat: 'troopsTrained', goal: 3, reward: { gems: 4, gold: 0, elixir: 0, dark: 0, xp: 10 } },
  { n: 3, id: 'battle', title: 'Проведи 1 бой', desc: 'Начни бой на Арене или в Походе',
    stat: 'attacks', goal: 1, reward: { gems: 4, gold: 0, elixir: 0, dark: 0, xp: 15 } },
  { n: 4, id: 'build', title: 'Улучши здание или Цитадель', desc: 'Подними уровень любого здания',
    stat: 'buildLevels', goal: 1, reward: { gems: 5, gold: 0, elixir: 0, dark: 0, xp: 15 } },
  { n: 5, id: 'win', title: 'Победи в 1 бою', desc: 'Получи хотя бы одну звезду в бою',
    stat: 'wins', goal: 1, reward: { gems: 5, gold: 0, elixir: 0, dark: 0, xp: 15 } },
  { n: 6, id: 'task', title: 'Выполни дело Совета или Приказ', desc: 'Забери награду за дело Совета или Приказ дня',
    stat: 'tasks', goal: 1, reward: { gems: 5, gold: 0, elixir: 0, dark: 0, xp: 20 } },
  { n: 7, id: 'battle2', title: 'Проведи ещё 2 боя', desc: 'Закрепи первый шаг двумя боями',
    stat: 'attacks', goal: 2, reward: { gems: 5, gold: 0, elixir: 0, dark: 0, xp: 25 } }
];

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

function cleanReward(raw) {
  const src = isPlainObject(raw) ? raw : {};
  return {
    gems: toInt(src.gems, 1e9),
    gold: toInt(src.gold, 1e12),
    elixir: toInt(src.elixir, 1e12),
    dark: toInt(src.dark, 1e12),
    xp: toInt(src.xp, 1e9)
  };
}

function cosmeticInfo(id) {
  if (typeof id !== 'string' || !id) return null;
  const it = cosmetics.item(id);
  if (!it) return null;
  return { kind: it.kind, id: it.id, title: it.title };
}

/* ------------------------------------------------------------------ */
/* Время (Москва, серверное)                                           */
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

function dayMs(dayKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dayKey || ''))) return NaN;
  const t = Date.parse(String(dayKey) + 'T00:00:00+03:00');
  return Number.isFinite(t) ? t : NaN;
}

function diffDays(a, b) {
  const ta = dayMs(a);
  const tb = dayMs(b);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return NaN;
  return Math.round((tb - ta) / DAY_MS);
}

/* ------------------------------------------------------------------ */
/* Счётчики по существующей статистике/журналу                         */
/* ------------------------------------------------------------------ */

function statsOf(save) {
  return (isPlainObject(save) && isPlainObject(save.stats)) ? save.stats : {};
}

function buildingLevelsTotal(save) {
  let n = 0;
  const list = (save && Array.isArray(save.buildings)) ? save.buildings : [];
  for (const b of list) {
    if (!b) continue;
    const lv = Math.floor(Number(b.level) || 0);
    if (lv > 0) n += Math.min(1000, lv);
  }
  return n;
}

function ledgerOf(save) {
  return (isPlainObject(save) && isPlainObject(save.rewardLedger)) ? save.rewardLedger : {};
}

function taskClaimsCount(save) {
  const l = ledgerOf(save);
  let n = 0;
  for (const k in l) {
    if (!hasOwn(l, k) || !l[k]) continue;
    if (/^(daily|weekly|order):/.test(k)) n++;
  }
  return n;
}

function currentCounters(save) {
  const st = statsOf(save);
  return {
    collected: toInt(st.collected, MAX_COUNTER),
    troopsTrained: toInt(st.troopsTrained, MAX_COUNTER),
    attacks: toInt(st.attacks, MAX_COUNTER),
    wins: toInt(st.wins, MAX_COUNTER),
    buildLevels: Math.min(MAX_COUNTER, buildingLevelsTotal(save)),
    tasks: Math.min(MAX_COUNTER, taskClaimsCount(save))
  };
}

function progressOf(save, base, stat) {
  const cur = currentCounters(save);
  const b = isPlainObject(base) ? toInt(base[stat], MAX_COUNTER) : 0;
  return Math.max(0, (cur[stat] || 0) - b);
}

/* ------------------------------------------------------------------ */
/* Серия подарка дня                                                    */
/* ------------------------------------------------------------------ */

function parseStreakEntries(save, record) {
  const byKey = {};
  function addFrom(ledger, server) {
    if (!isPlainObject(ledger)) return;
    for (const k in ledger) {
      if (!hasOwn(ledger, k) || !ledger[k]) continue;
      const m = /^streak:(\d{4}-\d{2}-\d{2}):([1-7])(:f)?$/.exec(k);
      if (!m) continue;
      if (!Number.isFinite(dayMs(m[1]))) continue;
      const entry = ledger[k];
      const at = isPlainObject(entry) ? Number(entry.at) || dayMs(m[1]) : dayMs(m[1]);
      const prev = byKey[k];
      if (!prev || (server && !prev.server) || at > prev.at) {
        byKey[k] = {
          key: k,
          date: m[1],
          day: Number(m[2]),
          freeze: !!m[3],
          at: Number.isFinite(at) ? at : 0,
          server: !!server
        };
      }
    }
  }
  if (record && isPlainObject(record.economy) && isPlainObject(record.economy.ledger)) {
    addFrom(record.economy.ledger, true);
  }
  addFrom(ledgerOf(save), false);
  const list = Object.keys(byKey).map(function (k) { return byKey[k]; });
  list.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.day !== b.day) return a.day - b.day;
    return a.at - b.at;
  });
  // Одна запись на дату (канонический ключ).
  const byDate = [];
  for (const e of list) {
    const last = byDate[byDate.length - 1];
    if (last && last.date === e.date) byDate[byDate.length - 1] = e;
    else byDate.push(e);
  }
  return byDate;
}

function freezeAvailableFromEntries(entries) {
  if (!Array.isArray(entries) || !entries.length) return true;
  const latest = entries[entries.length - 1];
  if (latest.day === STREAK_CYCLE) return true; // цикл завершён, новый начнётся с чистой заморозкой
  let start = -1;
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].day === 1) { start = i; break; }
  }
  const current = start >= 0 ? entries.slice(start) : entries.slice();
  for (const e of current) if (e.freeze) return false;
  return true;
}

function deriveStreakPlan(save, record, nowMs) {
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : serverNow();
  const today = dayKeyOf(now);
  const entries = parseStreakEntries(save, record);
  const latest = entries.length ? entries[entries.length - 1] : null;
  const freezeAvailable = freezeAvailableFromEntries(entries);
  if (!latest) {
    return {
      today: today, entries: entries, last: null, claimedToday: false,
      cycleDay: 0, completedDays: 0, nextDay: 1, freezeAvailable: true,
      freezeUsed: false, freezeAfter: true, gapDays: 0, key:
        'streak:' + today + ':1', reward: cleanReward(STREAK_DAYS[0].reward),
      cosmetic: cosmeticInfo(STREAK_DAYS[0].cosmetic)
    };
  }
  if (latest.date === today) {
    const cycleDay = latest.day;
    const nextDay = cycleDay === STREAK_CYCLE ? 1 : cycleDay + 1;
    const dayDef = STREAK_DAYS[cycleDay - 1] || STREAK_DAYS[0];
    return {
      today: today, entries: entries, last: latest, claimedToday: true,
      cycleDay: cycleDay, completedDays: cycleDay, nextDay: nextDay,
      freezeAvailable: freezeAvailable, freezeUsed: false,
      freezeAfter: cycleDay === STREAK_CYCLE ? true : freezeAvailable,
      gapDays: 0, key: 'streak:' + today + ':' + cycleDay +
        (latest.freeze ? ':f' : ''),
      reward: cleanReward(dayDef.reward), cosmetic: cosmeticInfo(dayDef.cosmetic)
    };
  }
  let gap = diffDays(latest.date, today);
  if (!Number.isFinite(gap) || gap < 1) gap = 1;
  let nextDay;
  let freezeUsed = false;
  if (gap === 1) {
    nextDay = latest.day === STREAK_CYCLE ? 1 : latest.day + 1;
  } else if (gap === 2 && latest.day !== STREAK_CYCLE && freezeAvailable) {
    /* Пропущен ровно один московский день — тратим заморозку (1 раз за цикл). */
    nextDay = latest.day + 1;
    freezeUsed = true;
  } else {
    /* Пропуск без заморозки начинает новую серию с дня 1. */
    nextDay = 1;
  }
  const dayDef = STREAK_DAYS[nextDay - 1] || STREAK_DAYS[0];
  const key = 'streak:' + today + ':' + nextDay + (freezeUsed ? ':f' : '');
  const freezeAfter = (nextDay === STREAK_CYCLE || nextDay === 1)
    ? true : (freezeUsed ? false : freezeAvailable);
  return {
    today: today, entries: entries, last: latest, claimedToday: false,
    cycleDay: nextDay, completedDays: nextDay - 1,
    nextDay: nextDay, freezeAvailable: freezeAvailable,
    freezeUsed: freezeUsed, freezeAfter: freezeAfter, gapDays: gap,
    key: key, reward: cleanReward(dayDef.reward),
    cosmetic: cosmeticInfo(dayDef.cosmetic)
  };
}

function resolveStreakKey(text, now) {
  const m = /^streak:(\d{4}-\d{2}-\d{2}):([1-7])(:f)?$/.exec(text);
  if (!m) return null;
  if (!Number.isFinite(dayMs(m[1]))) return { ok: false, error: 'bad_key' };
  const day = Number(m[2]);
  const def = STREAK_DAYS[day - 1];
  if (!def) return { ok: false, error: 'unknown_reward' };
  const key = 'streak:' + m[1] + ':' + day + (m[3] ? ':f' : '');
  return {
    ok: true, retention: true, kind: 'streak', id: String(day), key: key,
    date: m[1], day: day, freezeFlag: !!m[3],
    reward: cleanReward(def.reward),
    cosmetic: cosmeticInfo(def.cosmetic),
    meta: { kind: 'streak', day: day, date: m[1], freeze: !!m[3] }
  };
}

function eligibilityStreak(spec, save, now, record) {
  if (!isPlainObject(save)) return { ok: false, error: 'not_eligible', reason: 'no_save' };
  const today = dayKeyOf(now);
  if (spec.date !== today) return { ok: false, error: 'not_eligible', reason: 'day' };
  const plan = deriveStreakPlan(save, record || null, now);
  if (plan.claimedToday) return { ok: false, error: 'not_eligible', reason: 'day' };
  if (spec.day !== plan.nextDay) {
    return { ok: false, error: 'not_eligible', reason: 'streak' };
  }
  if (!!spec.freezeFlag !== !!plan.freezeUsed) {
    return { ok: false, error: 'not_eligible', reason: 'streak' };
  }
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Подарок возвращения и возвратные дела                               */
/* ------------------------------------------------------------------ */

function lastReturnClaimAt(save, record) {
  let last = 0;
  function scan(ledger) {
    if (!isPlainObject(ledger)) return;
    for (const k in ledger) {
      if (!hasOwn(ledger, k) || !ledger[k]) continue;
      const m = /^return:gift:(\d{4}-\d{2}-\d{2})$/.exec(k);
      if (!m) continue;
      const entry = ledger[k];
      let at = isPlainObject(entry) ? Number(entry.at) : 0;
      if (!Number.isFinite(at) || at <= 0) at = dayMs(m[1]);
      if (Number.isFinite(at) && at > last) last = at;
    }
  }
  if (record && isPlainObject(record.economy)) scan(record.economy.ledger);
  scan(ledgerOf(save));
  if (isPlainObject(save) && isPlainObject(save.returnGift)) {
    const direct = Number(save.returnGift.lastClaimAt);
    if (Number.isFinite(direct) && direct > last) last = direct;
  }
  return last;
}

function ledgerHasKey(save, record, key) {
  if (record && isPlainObject(record.economy) && isPlainObject(record.economy.ledger) &&
      hasOwn(record.economy.ledger, key) && record.economy.ledger[key]) return true;
  const l = ledgerOf(save);
  return !!(hasOwn(l, key) && l[key]);
}

function resolveReturnGiftKey(text, now) {
  const m = /^return:gift:(\d{4}-\d{2}-\d{2})$/.exec(text);
  if (!m) return null;
  if (!Number.isFinite(dayMs(m[1]))) return { ok: false, error: 'bad_key' };
  const cos = cosmeticInfo(RETURN_GIFT_COSMETIC);
  return {
    ok: true, retention: true, kind: 'return_gift', id: 'gift',
    key: 'return:gift:' + m[1], date: m[1],
    reward: cleanReward(RETURN_GIFT_REWARD),
    shieldHours: RETURN_SHIELD_HOURS,
    cosmetic: cos,
    meta: { kind: 'return_gift', date: m[1] }
  };
}

function resolveReturnQuestKey(text) {
  const m = /^return:quest:(\d{4}-\d{2}-\d{2}):([a-z0-9_]+)$/.exec(text);
  if (!m) return null;
  if (!Number.isFinite(dayMs(m[1]))) return { ok: false, error: 'bad_key' };
  const quest = RETURN_QUESTS.find(function (q) { return q.id === m[2]; });
  if (!quest) return { ok: false, error: 'unknown_reward' };
  return {
    ok: true, retention: true, kind: 'return_quest', id: quest.id,
    key: 'return:quest:' + m[1] + ':' + quest.id,
    returnDay: m[1], questId: quest.id, stat: quest.stat, goal: quest.goal,
    title: quest.title,
    reward: cleanReward(quest.reward),
    meta: { kind: 'return_quest', day: m[1], quest: quest.id }
  };
}

function eligibilityReturnGift(spec, save, now, record) {
  if (!isPlainObject(save)) return { ok: false, error: 'not_eligible', reason: 'no_save' };
  const today = dayKeyOf(now);
  if (spec.date !== today) return { ok: false, error: 'not_eligible', reason: 'day' };
  if ((Number(save.tutorial) || 0) < 6) {
    return { ok: false, error: 'not_eligible', reason: 'tutorial' };
  }
  if (!record || !isPlainObject(record.returnMeta)) {
    return { ok: false, error: 'not_eligible', reason: 'absence' };
  }
  const meta = record.returnMeta;
  const absentMs = Number(meta.absentMs) || 0;
  if (absentMs < RETURN_MIN_ABSENCE_MS) {
    return { ok: false, error: 'not_eligible', reason: 'absence' };
  }
  const detectedAt = Number(meta.at) || 0;
  if (detectedAt > 0 && now - detectedAt > RETURN_META_WINDOW_MS) {
    return { ok: false, error: 'not_eligible', reason: 'expired' };
  }
  if (Number(meta.claimedAt) > 0) {
    return { ok: false, error: 'not_eligible', reason: 'cooldown' };
  }
  const last = lastReturnClaimAt(save, record);
  if (last > 0 && (now - last) < RETURN_COOLDOWN_MS) {
    return { ok: false, error: 'not_eligible', reason: 'cooldown' };
  }
  return { ok: true };
}

function applyReturnGift(save, record, spec, nowTs) {
  const base = currentCounters(save);
  save.returnGift = {
    v: 1,
    active: true,
    day: spec.date,
    lastClaimAt: nowTs,
    serverActiveAt: nowTs,
    base: {
      collected: base.collected,
      troopsTrained: base.troopsTrained,
      wins: base.wins
    }
  };
  const until = nowTs + RETURN_SHIELD_HOURS * HOUR_MS;
  const curShield = Number(save.shieldUntil);
  save.shieldUntil = Math.max(
    (Number.isFinite(curShield) && curShield > 0) ? curShield : 0,
    until
  );
  if (record && isPlainObject(record)) {
    const meta = isPlainObject(record.returnMeta) ? Object.assign({}, record.returnMeta) : {};
    meta.claimedAt = nowTs;
    record.returnMeta = meta;
  }
  return { ok: true };
}

function eligibilityReturnQuest(spec, save, now) {
  if (!isPlainObject(save)) return { ok: false, error: 'not_eligible', reason: 'no_save' };
  const rg = isPlainObject(save.returnGift) ? save.returnGift : null;
  if (!rg || rg.active !== true) {
    return { ok: false, error: 'not_eligible', reason: 'no_return' };
  }
  if (typeof rg.day !== 'string' || rg.day !== spec.returnDay) {
    return { ok: false, error: 'not_eligible', reason: 'return_day' };
  }
  const quest = RETURN_QUESTS.find(function (q) { return q.id === spec.questId; });
  if (!quest) return { ok: false, error: 'unknown_reward' };
  const progress = progressOf(save, rg.base, quest.stat);
  if (progress < quest.goal) {
    return { ok: false, error: 'not_eligible', reason: 'progress', progress: progress, goal: quest.goal };
  }
  return { ok: true };
}

function applyReturnQuest(save, record, spec) {
  const rg = isPlainObject(save.returnGift) ? save.returnGift : null;
  if (!rg) return { ok: false, error: 'not_eligible', reason: 'no_return' };
  let all = true;
  for (const q of RETURN_QUESTS) {
    const key = 'return:quest:' + spec.returnDay + ':' + q.id;
    if (q.id !== spec.questId && !ledgerHasKey(save, record, key)) {
      all = false;
      break;
    }
  }
  if (all) rg.active = false;
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Первая неделя                                                       */
/* ------------------------------------------------------------------ */

function onboardClaims(save, record) {
  const set = {};
  function scan(ledger) {
    if (!isPlainObject(ledger)) return;
    for (const k in ledger) {
      if (!hasOwn(ledger, k) || !ledger[k]) continue;
      const m = /^onboard:([1-7])$/.exec(k);
      if (m) set[Number(m[1])] = true;
    }
  }
  if (record && isPlainObject(record.economy)) scan(record.economy.ledger);
  scan(ledgerOf(save));
  return set;
}

function resolveOnboardKey(text) {
  const m = /^onboard:([0-9]{1,2})$/.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  const step = ONBOARD_STEPS.find(function (s) { return s.n === n; });
  if (!step) return { ok: false, error: 'unknown_reward' };
  return {
    ok: true, retention: true, kind: 'onboard', id: String(step.n),
    key: 'onboard:' + step.n, step: step.n, stepId: step.id,
    stat: step.stat, goal: step.goal, title: step.title,
    reward: cleanReward(step.reward),
    meta: { kind: 'onboard', step: step.n }
  };
}

function eligibilityOnboard(spec, save, now, record) {
  if (!isPlainObject(save)) return { ok: false, error: 'not_eligible', reason: 'no_save' };
  if ((Number(save.tutorial) || 0) < 6) {
    return { ok: false, error: 'not_eligible', reason: 'tutorial' };
  }
  const ob = isPlainObject(save.onboard) ? save.onboard : null;
  if (!ob) return { ok: false, error: 'not_eligible', reason: 'onboard' };
  const step = ONBOARD_STEPS.find(function (s) { return s.n === spec.step; });
  if (!step) return { ok: false, error: 'unknown_reward' };
  if (toInt(ob.step, 7) !== step.n - 1) {
    return { ok: false, error: 'not_eligible', reason: 'step' };
  }
  const claims = onboardClaims(save, record);
  for (let i = 1; i < step.n; i++) {
    if (!claims[i]) return { ok: false, error: 'not_eligible', reason: 'step' };
  }
  if (claims[step.n]) return { ok: false, error: 'not_eligible', reason: 'claimed' };
  if (!isPlainObject(ob.base)) {
    return { ok: false, error: 'not_eligible', reason: 'progress' };
  }
  const progress = progressOf(save, ob.base, step.stat);
  if (progress < step.goal) {
    return { ok: false, error: 'not_eligible', reason: 'progress', progress: progress, goal: step.goal };
  }
  return { ok: true };
}

function applyOnboard(save, spec, nowTs) {
  const prev = isPlainObject(save.onboard) ? save.onboard : {};
  const base = currentCounters(save);
  const completedAt = spec.step === ONBOARD_STEPS.length
    ? nowTs
    : (Number(prev.completedAt) > 0 ? Number(prev.completedAt) : 0);
  save.onboard = {
    v: 1,
    step: spec.step,
    startedAt: Number(prev.startedAt) > 0 ? Number(prev.startedAt) : nowTs,
    completedAt: completedAt,
    introShown: prev.introShown === true,
    base: {
      collected: base.collected,
      troopsTrained: base.troopsTrained,
      attacks: base.attacks,
      wins: base.wins,
      buildLevels: base.buildLevels,
      tasks: base.tasks
    }
  };
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Ключи / kind                                                        */
/* ------------------------------------------------------------------ */

function isRetentionKey(text) {
  return typeof text === 'string' &&
    (text.indexOf('streak:') === 0 ||
      text.indexOf('return:') === 0 ||
      text.indexOf('onboard:') === 0);
}

function isRetentionSpec(spec) {
  if (!spec || typeof spec !== 'object') return false;
  if (spec.retention === true) return true;
  return spec.kind === 'streak' || spec.kind === 'return_gift' ||
    spec.kind === 'return_quest' || spec.kind === 'onboard';
}

function resolveKey(text, nowMs) {
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : serverNow();
  const key = String(text == null ? '' : text);
  if (key.indexOf('streak:') === 0) {
    const spec = resolveStreakKey(key, now);
    if (spec) return spec;
  }
  if (key.indexOf('return:gift:') === 0) {
    const spec = resolveReturnGiftKey(key, now);
    if (spec) return spec;
  }
  if (key.indexOf('return:quest:') === 0) {
    const spec = resolveReturnQuestKey(key);
    if (spec) return spec;
  }
  if (key.indexOf('onboard:') === 0) {
    const spec = resolveOnboardKey(key);
    if (spec) return spec;
  }
  return { ok: false, error: 'bad_key' };
}

function specFromKind(kind, id, nowMs) {
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : serverNow();
  const rawId = id == null ? '' : String(id);
  if (kind === 'streak') {
    if (rawId.indexOf('streak:') === 0) return resolveKey(rawId, now);
    return { ok: false, error: 'bad_key' };
  }
  if (kind === 'return') {
    if (rawId.indexOf('return:') === 0) return resolveKey(rawId, now);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawId) ? rawId : dayKeyOf(now);
    return resolveReturnGiftKey('return:gift:' + date, now) || { ok: false, error: 'bad_key' };
  }
  if (kind === 'return_quest') {
    if (rawId.indexOf('return:') === 0) return resolveKey(rawId, now);
    return resolveReturnQuestKey('return:quest:' + rawId) || { ok: false, error: 'bad_key' };
  }
  if (kind === 'onboard') {
    if (rawId.indexOf('onboard:') === 0) return resolveKey(rawId, now);
    const n = Number(rawId);
    if (!Number.isInteger(n) || n < 1 || n > ONBOARD_STEPS.length) {
      return { ok: false, error: 'bad_key' };
    }
    return resolveOnboardKey('onboard:' + n);
  }
  return { ok: false, error: 'bad_key' };
}

function eligibility(spec, save, nowMs, record) {
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : serverNow();
  if (!spec || !spec.ok) return { ok: false, error: (spec && spec.error) || 'bad_key' };
  if (spec.kind === 'streak') return eligibilityStreak(spec, save, now, record);
  if (spec.kind === 'return_gift') return eligibilityReturnGift(spec, save, now, record);
  if (spec.kind === 'return_quest') return eligibilityReturnQuest(spec, save, now);
  if (spec.kind === 'onboard') return eligibilityOnboard(spec, save, now, record);
  return { ok: false, error: 'bad_key' };
}

function applyClaim(save, record, spec, nowMs) {
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : serverNow();
  const nowTs = Math.floor(now);
  if (!isPlainObject(save)) return { ok: false, error: 'not_eligible', reason: 'no_save' };
  if (spec.kind === 'streak') {
    const plan = deriveStreakPlan(save, record, now);
    const freezeAfter = (spec.day === STREAK_CYCLE || spec.day === 1)
      ? true : (spec.freezeFlag ? false : plan.freezeAvailable);
    save.giftStreak = {
      v: 1,
      lastDay: spec.date,
      day: spec.day,
      freezeAvailable: freezeAfter
    };
    save.lastDaily = nowTs;
    return { ok: true };
  }
  if (spec.kind === 'return_gift') {
    return applyReturnGift(save, record, spec, nowTs);
  }
  if (spec.kind === 'return_quest') {
    return applyReturnQuest(save, record, spec);
  }
  if (spec.kind === 'onboard') {
    return applyOnboard(save, spec, nowTs);
  }
  return { ok: false, error: 'bad_key' };
}

/* ------------------------------------------------------------------ */
/* Активность на сервере: фиксация отсутствия 3+ дней                  */
/* ------------------------------------------------------------------ */

/* Вызывается cloud.put ДО обновления record.updated_at. Если игрок не
   заходил 3+ дней, запоминаем окно возврата в самой записи (клиентский
   lastSeen не участвует). */
function noteActivity(record, nowMs) {
  if (!isPlainObject(record) || !record.updated_at) return false;
  const prev = Date.parse(String(record.updated_at));
  if (!Number.isFinite(prev) || prev <= 0) return false;
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : serverNow();
  const gap = now - prev;
  if (gap < RETURN_MIN_ABSENCE_MS) return false;
  record.returnMeta = {
    at: now,
    prevUpdatedAt: prev,
    absentMs: gap,
    dayKey: dayKeyOf(now),
    claimedAt: 0
  };
  return true;
}

/* ------------------------------------------------------------------ */
/* Валидация additive-полей сейва                                      */
/* ------------------------------------------------------------------ */

function isDateOrEmpty(v) {
  if (v === '') return true;
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(dayMs(v));
}

function isTimeNumber(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_TIMESTAMP;
}

function validateGiftStreak(raw) {
  if (!isPlainObject(raw)) return false;
  if (raw.v != null && (typeof raw.v !== 'number' || raw.v !== 1)) return false;
  if (raw.lastDay != null && !isDateOrEmpty(raw.lastDay)) return false;
  if (raw.day != null && (typeof raw.day !== 'number' || !Number.isInteger(raw.day) ||
      raw.day < 0 || raw.day > STREAK_CYCLE)) return false;
  if (raw.freezeAvailable != null && typeof raw.freezeAvailable !== 'boolean') return false;
  return true;
}

function validateReturnGift(raw) {
  if (!isPlainObject(raw)) return false;
  if (raw.v != null && (typeof raw.v !== 'number' || raw.v !== 1)) return false;
  if (raw.active != null && typeof raw.active !== 'boolean') return false;
  if (raw.day != null && !isDateOrEmpty(raw.day)) return false;
  if (raw.lastClaimAt != null && !isTimeNumber(raw.lastClaimAt)) return false;
  if (raw.serverActiveAt != null && !isTimeNumber(raw.serverActiveAt)) return false;
  if (raw.base != null) {
    if (!isPlainObject(raw.base)) return false;
    for (const k of ['collected', 'troopsTrained', 'wins']) {
      if (raw.base[k] == null) continue;
      const v = raw.base[k];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > MAX_COUNTER) return false;
    }
  }
  return true;
}

function validateOnboard(raw) {
  if (!isPlainObject(raw)) return false;
  if (raw.v != null && (typeof raw.v !== 'number' || raw.v !== 1)) return false;
  if (raw.step != null && (typeof raw.step !== 'number' || !Number.isInteger(raw.step) ||
      raw.step < 0 || raw.step > ONBOARD_STEPS.length)) return false;
  if (raw.startedAt != null && !isTimeNumber(raw.startedAt)) return false;
  if (raw.completedAt != null && !isTimeNumber(raw.completedAt)) return false;
  if (raw.introShown != null && typeof raw.introShown !== 'boolean') return false;
  if (raw.base != null) {
    if (!isPlainObject(raw.base)) return false;
    for (const k of ['collected', 'troopsTrained', 'attacks', 'wins', 'buildLevels', 'tasks']) {
      if (raw.base[k] == null) continue;
      const v = raw.base[k];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > MAX_COUNTER) return false;
    }
  }
  return true;
}

function validateSaveFields(save) {
  if (!isPlainObject(save)) return true;
  if (save.giftStreak != null && !validateGiftStreak(save.giftStreak)) return 'save_bad_gift_streak';
  if (save.returnGift != null && !validateReturnGift(save.returnGift)) return 'save_bad_return_gift';
  if (save.onboard != null && !validateOnboard(save.onboard)) return 'save_bad_onboard';
  return '';
}

const CATALOG = {
  streakDays: STREAK_DAYS,
  return: {
    minAbsenceMs: RETURN_MIN_ABSENCE_MS,
    cooldownMs: RETURN_COOLDOWN_MS,
    shieldHours: RETURN_SHIELD_HOURS,
    gift: { reward: RETURN_GIFT_REWARD, cosmetic: RETURN_GIFT_COSMETIC },
    quests: RETURN_QUESTS
  },
  onboard: ONBOARD_STEPS
};

module.exports = {
  STREAK_CYCLE,
  STREAK_DAYS,
  RETURN_MIN_ABSENCE_MS,
  RETURN_COOLDOWN_MS,
  RETURN_META_WINDOW_MS,
  RETURN_SHIELD_HOURS,
  RETURN_GIFT_REWARD,
  RETURN_GIFT_COSMETIC,
  RETURN_QUESTS,
  ONBOARD_STEPS,
  CATALOG,
  cleanReward,
  currentCounters,
  deriveStreakPlan,
  parseStreakEntries,
  lastReturnClaimAt,
  onboardClaims,
  isRetentionKey,
  isRetentionSpec,
  resolveKey,
  specFromKind,
  eligibility,
  applyClaim,
  noteActivity,
  validateGiftStreak,
  validateReturnGift,
  validateOnboard,
  validateSaveFields,
  dayKeyOf,
  serverNow
};
