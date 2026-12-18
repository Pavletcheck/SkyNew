/* SkyNew — серверные активности события «Зимний караван / Снежные маяки»:
 *   • «Снежные сугробы» — 3 сугроба в московский день, очки трека и
 *     +1 алмаз за каждый 10-й расчищенный сугроб (максимум 3 за событие);
 *   • «Остров Метели» — временный босс Похода 25.12.2026–14.01.2027 (МСК),
 *     награда за первое 3★: 10 алмазов, опыт и метка «Покоритель Метели».
 *
 * Модуль чистый: без зависимостей от server/events.js (его подключает
 * events.js), только серверный allowlist косметики. Награды фиксированные,
 * ключи ledger: event:ny26:drift:<10|20|30> и event:ny26:boss.
 */
'use strict';

const cosmetics = require('./cosmetics.js');

const MSK_OFFSET_MS = 3 * 3600 * 1000;
const DRIFTS_PER_DAY = 3;
const DRIFT_POINTS = 3;
const DRIFT_XP = 5;
const DRIFT_STEP = 10;
const DRIFT_MAX_MILESTONES = 3;
const DRIFT_MILESTONES = [10, 20, 30];
const MAX_COORD = 200;
const MAX_COUNT = 100000;
const MAX_DRIFTS_TOTAL = 120; // 26 активных дней × 3 сугроба + запас
const MAX_TS = 4102444800000;

const BOSS_STARTS_AT = Date.parse('2026-12-25T00:00:00+03:00');
const BOSS_KEY = 'event:ny26:boss';
const BOSS_COSMETIC_ID = 'badge_ny_metel';
const BOSS_REWARD = {
  gems: 10, gold: 0, elixir: 0, dark: 0, xp: 60
};

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function toNonNegInt(v, cap) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const m = Math.floor(n);
  return cap != null ? Math.min(cap, m) : m;
}

function validDay(v) {
  if (typeof v !== 'string') return false;
  if (v === '') return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(v + 'T00:00:00+03:00');
  if (!Number.isFinite(t)) return false;
  try {
    return new Date(t + MSK_OFFSET_MS).toISOString().slice(0, 10) === v;
  } catch (e) { return false; }
}

function defaultDrifts() {
  return { day: '', cells: [], cleared: [], total: 0 };
}

function defaultBoss() {
  return { stars: 0, best: 0, attempts: 0, last: 0 };
}

/* Нормализация/валидация additive-поля eventNy26.drifts.
   strict=true (cloud/save_schema): мусор → false; strict=false: мягкая чистка. */
function normalizeDrifts(raw, strict) {
  if (raw == null) return null;
  if (!isPlainObject(raw)) return strict ? false : null;
  const out = defaultDrifts();

  if (raw.day != null) {
    if (strict && !validDay(raw.day)) return false;
    if (typeof raw.day === 'string') {
      const d = raw.day.slice(0, 10);
      out.day = validDay(d) ? d : '';
    } else if (strict) {
      return false;
    }
  }

  if (raw.cells != null) {
    if (!Array.isArray(raw.cells) || raw.cells.length > DRIFTS_PER_DAY) {
      if (strict) return false;
    } else {
      const seen = new Set();
      for (const c of raw.cells) {
        if (!Array.isArray(c) || c.length !== 2) {
          if (strict) return false;
          continue;
        }
        if (typeof c[0] !== 'number' || typeof c[1] !== 'number') {
          if (strict) return false;
          continue;
        }
        const x = c[0];
        const y = c[1];
        if (!Number.isFinite(x) || !Number.isFinite(y) ||
            Math.floor(x) !== x || Math.floor(y) !== y ||
            x < 0 || y < 0 || x > MAX_COORD || y > MAX_COORD) {
          if (strict) return false;
          continue;
        }
        const key = x + ',' + y;
        if (seen.has(key)) {
          if (strict) return false;
          continue;
        }
        seen.add(key);
        out.cells.push([x, y]);
      }
    }
  }

  if (raw.cleared != null) {
    if (!Array.isArray(raw.cleared) || raw.cleared.length > DRIFTS_PER_DAY) {
      if (strict) return false;
    } else {
      const seen = new Set();
      for (const v of raw.cleared) {
        if (typeof v !== 'number' || !Number.isFinite(v) ||
            Math.floor(v) !== v || v < 0 || v >= DRIFTS_PER_DAY) {
          if (strict) return false;
          continue;
        }
        if (seen.has(v)) {
          if (strict) return false;
          continue;
        }
        seen.add(v);
        out.cleared.push(v);
      }
      out.cleared.sort(function (a, b) { return a - b; });
    }
  }

  if (raw.total != null) {
    if (typeof raw.total !== 'number' || !Number.isFinite(raw.total) ||
        Math.floor(raw.total) !== raw.total || raw.total < 0 || raw.total > MAX_DRIFTS_TOTAL) {
      if (strict) return false;
      out.total = toNonNegInt(raw.total, MAX_DRIFTS_TOTAL);
    } else {
      out.total = raw.total;
    }
  }
  return out;
}

/* Нормализация/валидация additive-поля eventNy26.boss. */
function normalizeBoss(raw, strict) {
  if (raw == null) return null;
  if (!isPlainObject(raw)) return strict ? false : null;
  const out = defaultBoss();

  if (raw.stars != null) {
    if (typeof raw.stars !== 'number' || !Number.isFinite(raw.stars) ||
        Math.floor(raw.stars) !== raw.stars || raw.stars < 0 || raw.stars > 3) {
      if (strict) return false;
      out.stars = Math.max(0, Math.min(3, Math.floor(Number(raw.stars) || 0)));
    } else {
      out.stars = raw.stars;
    }
  }
  if (raw.best != null) {
    if (typeof raw.best !== 'number' || !Number.isFinite(raw.best) ||
        Math.floor(raw.best) !== raw.best || raw.best < 0 || raw.best > 100) {
      if (strict) return false;
      out.best = Math.max(0, Math.min(100, Math.floor(Number(raw.best) || 0)));
    } else {
      out.best = raw.best;
    }
  }
  if (raw.attempts != null) {
    if (typeof raw.attempts !== 'number' || !Number.isFinite(raw.attempts) ||
        Math.floor(raw.attempts) !== raw.attempts || raw.attempts < 0 || raw.attempts > MAX_COUNT) {
      if (strict) return false;
      out.attempts = toNonNegInt(raw.attempts, MAX_COUNT);
    } else {
      out.attempts = raw.attempts;
    }
  }
  if (raw.last != null) {
    if (typeof raw.last !== 'number' || !Number.isFinite(raw.last) ||
        Math.floor(raw.last) !== raw.last || raw.last < 0 || raw.last > MAX_TS) {
      if (strict) return false;
      out.last = toNonNegInt(raw.last, MAX_TS);
    } else {
      out.last = raw.last;
    }
  }
  // Неизвестные поля в additive-объекте не сохраняем (строгая форма).
  return out;
}

function bossCosmetic() {
  const it = cosmetics.item(BOSS_COSMETIC_ID);
  if (it) return { kind: it.kind, id: it.id, title: it.title };
  return { kind: 'badge', id: BOSS_COSMETIC_ID, title: 'Покоритель Метели' };
}

/* Разбор ключей event:ny26:drift:<milestone> и event:ny26:boss.
   Возвращает null для чужих ключей. */
function resolveKey(text, nowMs) {
  const k = String(text == null ? '' : text);
  if (k === BOSS_KEY) {
    return {
      ok: true,
      kind: 'event_boss',
      id: 'boss',
      key: BOSS_KEY,
      event: 'ny2026',
      reward: Object.assign({}, BOSS_REWARD),
      cosmetic: bossCosmetic(),
      meta: { event: 'ny2026', type: 'boss' }
    };
  }
  if (k.indexOf('event:ny26:drift:') === 0) {
    const m = /^event:ny26:drift:(\d{1,3})$/.exec(k);
    if (!m) return { ok: false, error: 'unknown_reward' };
    const n = Number(m[1]);
    if (DRIFT_MILESTONES.indexOf(n) < 0) return { ok: false, error: 'unknown_reward' };
    return {
      ok: true,
      kind: 'event_drift',
      id: 'drift:' + n,
      key: 'event:ny26:drift:' + n,
      event: 'ny2026',
      reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 0 },
      cosmetic: null,
      milestone: n,
      meta: { event: 'ny2026', type: 'drift', milestone: n }
    };
  }
  void nowMs;
  return null;
}

/* Проверка условия по сейву (окно/фаза/kill switch уже проверены events.js). */
function eligibility(spec, save, nowMs) {
  if (!spec || !spec.ok) return { ok: false, error: (spec && spec.error) || 'bad_key' };
  if (!isPlainObject(save)) return { ok: false, error: 'not_eligible', reason: 'no_save' };
  const es = isPlainObject(save.eventNy26) ? save.eventNy26 : {};

  if (spec.kind === 'event_drift') {
    const dr = normalizeDrifts(es.drifts, false) || defaultDrifts();
    if (dr.total < spec.milestone) {
      return { ok: false, error: 'not_eligible', reason: 'drift_total', total: dr.total, milestone: spec.milestone };
    }
    return { ok: true };
  }
  if (spec.kind === 'event_boss') {
    const now = Number(nowMs);
    if (!Number.isFinite(now) || now < BOSS_STARTS_AT) {
      return { ok: false, error: 'not_eligible', reason: 'boss_upcoming' };
    }
    const bs = normalizeBoss(es.boss, false) || defaultBoss();
    if (bs.stars < 3) {
      return { ok: false, error: 'not_eligible', reason: 'boss_stars', stars: bs.stars };
    }
    return { ok: true };
  }
  return { ok: false, error: 'bad_key' };
}

module.exports = {
  MSK_OFFSET_MS,
  DRIFTS_PER_DAY,
  DRIFT_POINTS,
  DRIFT_XP,
  DRIFT_STEP,
  DRIFT_MAX_MILESTONES,
  DRIFT_MILESTONES,
  MAX_DRIFTS_TOTAL,
  BOSS_STARTS_AT,
  BOSS_KEY,
  BOSS_COSMETIC_ID,
  BOSS_REWARD,
  defaultDrifts,
  defaultBoss,
  normalizeDrifts,
  normalizeBoss,
  bossCosmetic,
  resolveKey,
  eligibility
};
