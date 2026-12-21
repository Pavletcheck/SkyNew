/* SkyNew — серверный валидатор правдоподобности облачных сейвов.
 *
 * Политика: НЕ отклонять и не удалять сейв честного игрока и не менять
 * формат save. При явных аномалиях CloudStore помечает запись additive-
 * полем record.trust = { suspicious: true, flags: [...] } и исключает её
 * из публичного рейтинга, PvP-пула и серверных наград (/economy/claim).
 * На следующем /save/put флаги пересчитываются заново: если сейв исправлен
 * (или это легаси-сейв без аномалий), trust снимается.
 *
 * Проверки:
 *   - структура зданий/ловушек/стен против реальных лимитов Цитадели
 *     (server/plausibility_data.js сгенерирован из js/data);
 *   - уровни зданий/героев/исследований не выше maxLevel и требований TH;
 *   - координаты в пределах карты 44×44, уникальность uid;
 *   - размер армии/тренировки против вместимости лагерей;
 *   - достижимые лимиты ресурсов/опыта/кубков/звёзд Похода;
 *   - щедрые дельты между ревизиями (оплаченные алмазы, офлайн-добыча,
 *     награды и реклама учитываются с большим запасом).
 */
'use strict';

const DATA = require('./plausibility_data.js');
const LEGACY_IDS = require('./legacy_ids.js').LEGACY_IDS;
const dailyPrize = require('./daily_prize.js');
const eventsModule = require('./events.js');
const nyActivities = require('./ny_activities.js');
const retentionModule = require('./retention.js');
const timeModule = require('./time.js');

const GRID = DATA.GRID;
const ARMY_CAMP_CAP = [20, 30, 35, 40, 45, 50, 55, 60];
const DAY_MS = 24 * 3600 * 1000;
const EVENT_ACTIVE_DAYS = 26;
const MAX_EXTRA_POINTS = 400;
const DRIFT_POINTS = nyActivities.DRIFT_POINTS;
const MAX_DRIFTS_TOTAL = nyActivities.MAX_DRIFTS_TOTAL;

/* Абсолютные «потолки правдоподобия». Они заметно выше честных максимумов
   (TH10: 8.5M золота/эфира, 200k мрака, 99 уровень ≈ 247k опыта, реальные
   кубки — тысячи), но отсекают явные 1e12/1e9/1e7 из структурных лимитов. */
const MAX_GOLD_ELIXIR_FLOOR = 200000;
const MAX_DARK_FLOOR = 20000;
const MAX_GEMS_PLAUSIBLE = 5000000;
const MAX_TROPHIES_PLAUSIBLE = 200000;
const MAX_XP_PLAUSIBLE = 5000000;
const MAX_STAT_VALUE = 1e12;
const MAX_FORTRESS_SPOILS = 1e12;
const FORTRESS_CAP = 20;

const MAX_OFFLINE_MS = 30 * 24 * 3600 * 1000;

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function normType(type) {
  if (typeof type !== 'string') return '';
  return LEGACY_IDS[type] || type;
}

function trapLimitFor(total) {
  if (!(total > 0)) return 0;
  return Math.max(2, Math.min(8, Math.ceil(total / 4)));
}

function thDefFor(level) {
  const n = Math.max(1, Math.min(DATA.th.length, Math.floor(Number(level) || 1)));
  return DATA.th[n - 1];
}

/* Небесная крепость: spoils (награды войны до сбора) и garrison (подкрепления). */
function checkFortressBuilding(b, flags) {
  if (b.spoils != null) {
    const sp = b.spoils;
    if (!isObj(sp)) {
      flags.add('bad_fortress');
    } else {
      for (const cur of ['gold', 'elixir', 'dark', 'gems']) {
        if (sp[cur] == null) continue;
        const v = sp[cur];
        const max = cur === 'gems' ? MAX_GEMS_PLAUSIBLE : MAX_FORTRESS_SPOILS;
        if (!isFiniteNum(v) || !Number.isInteger(v) || v < 0 || v > max) {
          flags.add('bad_fortress');
        }
      }
    }
  }
  if (b.garrison != null) {
    const g = b.garrison;
    if (!isObj(g)) {
      flags.add('bad_fortress');
    } else {
      let used = 0;
      for (const id of Object.keys(g)) {
        const u = DATA.units[id];
        if (!u || u.kind !== 'troop') {
          flags.add('bad_fortress');
          continue;
        }
        const v = g[id];
        if (v === 0) continue;
        if (!isFiniteNum(v) || !Number.isInteger(v) || v < 1 || v > 1000000) {
          flags.add('bad_fortress');
          continue;
        }
        used += v * (u.housing || 1);
      }
      if (used > FORTRESS_CAP) flags.add('bad_fortress');
    }
  }
}

/* Суммарные spoils во всех крепостях сейва (для учёта легального сбора). */
function fortressSpoilsTotals(save) {
  const out = { gold: 0, elixir: 0, dark: 0, gems: 0 };
  if (!isObj(save) || !Array.isArray(save.buildings)) return out;
  for (const b of save.buildings) {
    if (!isObj(b) || normType(b.type) !== 'sky_fortress') continue;
    if (!isObj(b.spoils)) continue;
    for (const cur of ['gold', 'elixir', 'dark', 'gems']) {
      const v = b.spoils[cur];
      const max = cur === 'gems' ? MAX_GEMS_PLAUSIBLE : MAX_FORTRESS_SPOILS;
      if (isFiniteNum(v) && Number.isInteger(v) && v > 0 && v <= max) out[cur] += v;
    }
  }
  return out;
}

function isValidDayKey(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(v + 'T00:00:00+03:00');
  if (!Number.isFinite(t)) return false;
  try {
    return new Date(t + 3 * 3600 * 1000).toISOString().slice(0, 10) === v;
  } catch (e) { return false; }
}

/* Событие/удержание: невозможные значения и подозрительные additive-поля.
   Политика прежняя — не отклонять, а помечать trust.suspicious. */
function checkEventNy26(save, opts, flags, nowMs) {
  const es = save.eventNy26;
  if (es == null) return;
  if (!isObj(es)) { flags.add('event_state'); return; }
  let eventNow = nowMs;
  try {
    if (isFiniteNum(opts.eventNowMs)) eventNow = opts.eventNowMs;
    else if (isFiniteNum(opts.nowMs)) eventNow = opts.nowMs;
    else eventNow = eventsModule.resolveNow();
  } catch (e) { eventNow = nowMs; }
  const todayKey = eventsModule.dayKeyOf(eventNow);

  if (!eventsModule.isValidBaseline(es.base)) flags.add('event_base');
  else {
    const cur = eventsModule.activitySnapshot(save);
    for (const k of eventsModule.BASE_KEYS) {
      if (Number(es.base[k]) > Number(cur[k] || 0)) flags.add('event_base');
    }
  }
  const prev = opts.prevSave;
  if (isObj(prev) && isObj(prev.eventNy26) &&
      eventsModule.baselineChanged(prev.eventNy26, es)) {
    flags.add('event_baseline_changed');
  }
  if (opts.eventBaselineChanged === true) flags.add('event_baseline_changed');

  if (es.at != null) {
    if (!isFiniteNum(es.at) || !Number.isInteger(es.at) || es.at < 0 ||
        es.at > eventNow + 5 * 60 * 1000) flags.add('event_state');
  }
  if (es.shared != null && typeof es.shared !== 'boolean') flags.add('event_state');
  if (es.intro != null && typeof es.intro !== 'boolean') flags.add('event_state');

  const dr = (es.drifts != null) ? es.drifts : null;
  const driftTotal = (isObj(dr) && isFiniteNum(dr.total)) ? Math.floor(dr.total) : 0;
  if (es.extraPoints != null) {
    const ep = es.extraPoints;
    if (!isFiniteNum(ep) || !Number.isInteger(ep) || ep < 0 || ep > MAX_EXTRA_POINTS) {
      flags.add('event_extra_points');
    } else if (ep > driftTotal * DRIFT_POINTS) {
      flags.add('event_extra_points');
    }
  }
  if (dr != null) {
    if (!isObj(dr)) {
      flags.add('event_drifts');
    } else {
      if (dr.day != null && (typeof dr.day !== 'string' ||
          (dr.day !== '' && !isValidDayKey(dr.day)) || (dr.day && dr.day > todayKey))) {
        flags.add('event_drifts');
      }
      if (dr.total != null && (!isFiniteNum(dr.total) || !Number.isInteger(dr.total) ||
          dr.total < 0 || dr.total > MAX_DRIFTS_TOTAL)) {
        flags.add('event_drifts');
      }
      let allowedTotal = EVENT_ACTIVE_DAYS * 3;
      if (isFiniteNum(eventNow)) {
        if (eventNow < eventsModule.STARTS_AT) {
          allowedTotal = 0;
        } else {
          const end = Math.min(eventNow, eventsModule.ENDS_AT);
          const endKey = eventsModule.dayKeyOf(end);
          const startMs = Date.parse(eventsModule.DOORS_START_DAY + 'T00:00:00+03:00');
          const endMs = Date.parse(endKey + 'T00:00:00+03:00');
          const days = Math.max(1, Math.min(EVENT_ACTIVE_DAYS,
            Math.round((endMs - startMs) / DAY_MS) + 1));
          allowedTotal = days * 3;
        }
        if (isFiniteNum(dr.total) && dr.total > allowedTotal) flags.add('event_drifts_spike');
        if (eventNow < eventsModule.STARTS_AT &&
            (driftTotal > 0 ||
             (Array.isArray(dr.cells) && dr.cells.length > 0) ||
             (Array.isArray(dr.cleared) && dr.cleared.length > 0))) {
          flags.add('event_drifts_spike');
        }
      }
      if (isObj(prev) && isObj(prev.eventNy26) && isObj(prev.eventNy26.drifts) &&
          isFiniteNum(dr.total) && dr.total < (Number(prev.eventNy26.drifts.total) || 0)) {
        flags.add('event_drifts');
      }
      if (Array.isArray(dr.cells)) {
        if (dr.cells.length > nyActivities.DRIFTS_PER_DAY) flags.add('event_drifts');
        for (const c of dr.cells) {
          if (!Array.isArray(c) || c.length !== 2 ||
              !isFiniteNum(c[0]) || !isFiniteNum(c[1]) ||
              !Number.isInteger(c[0]) || !Number.isInteger(c[1]) ||
              c[0] < 0 || c[1] < 0 || c[0] >= GRID || c[1] >= GRID) {
            flags.add('event_drifts');
          }
        }
      } else if (dr.cells != null) flags.add('event_drifts');
      if (Array.isArray(dr.cleared)) {
        const cellCount = Array.isArray(dr.cells) ? dr.cells.length : 0;
        const seen = new Set();
        for (const v of dr.cleared) {
          if (!isFiniteNum(v) || !Number.isInteger(v) || v < 0 ||
              v >= nyActivities.DRIFTS_PER_DAY || v >= cellCount || seen.has(v)) {
            flags.add('event_drifts');
          } else {
            seen.add(v);
          }
        }
        if (isFiniteNum(dr.total) && dr.cleared.length > dr.total) flags.add('event_drifts');
      } else if (dr.cleared != null) flags.add('event_drifts');
    }
  }
  if (es.boss != null) {
    if (!isObj(es.boss)) {
      flags.add('event_boss');
    } else {
      const b = es.boss;
      const checks = [
        ['stars', 0, 3], ['best', 0, 100], ['attempts', 0, 100000],
        ['last', 0, 4102444800000]
      ];
      for (const c of checks) {
        const v = b[c[0]];
        if (v == null) continue;
        if (!isFiniteNum(v) || !Number.isInteger(v) || v < c[1] || v > c[2]) {
          flags.add('event_boss');
        }
      }
      const stars = Number(b.stars) || 0;
      const attempts = Number(b.attempts) || 0;
      const best = Number(b.best) || 0;
      const last = Number(b.last) || 0;
      if (isFiniteNum(eventNow) && eventNow < eventsModule.BOSS_STARTS_AT &&
          (stars > 0 || attempts > 0 || best > 0 || last > 0)) {
        flags.add('event_boss');
      }
      if (stars > 0 && attempts <= 0) flags.add('event_boss');
      if (stars > 0 && best <= 0) flags.add('event_boss');
      if (last > eventNow + 5 * 60 * 1000) flags.add('event_boss');
    }
  }
  if (es.shared === true && isFiniteNum(eventNow)) {
    let phase = '';
    try { phase = eventsModule.phaseAt(eventNow); } catch (e) { phase = ''; }
    if (phase === 'disabled' || phase === 'ended' || phase === 'upcoming' ||
        eventNow < eventsModule.STARTS_AT || eventNow > eventsModule.CATCHUP_ENDS_AT) {
      flags.add('event_shared');
    }
  }
}

function checkLedgerKeys(map, eventNow, flags) {
  if (!isObj(map)) return;
  let todayKey = '';
  let weekKey = '';
  try { todayKey = eventsModule.dayKeyOf(eventNow); } catch (e) { todayKey = ''; }
  try { weekKey = timeModule.serverWeekKey(eventNow); } catch (e) { weekKey = ''; }
  for (const k of Object.keys(map)) {
    if (!map[k]) continue;
    if (k.indexOf('event:') === 0) {
      let res = null;
      try { res = eventsModule.resolveKey(k, eventNow); } catch (e) { res = null; }
      if (!res || (!res.ok && !['not_eligible', 'event_upcoming', 'event_ended', 'event_disabled']
        .includes(res.error))) {
        flags.add('reward_ledger_bad');
      }
      const m = /^event:ny26:snowball:(\d{4}-\d{2}-\d{2})$/.exec(k);
      if (m && (!isValidDayKey(m[1]) || (todayKey && m[1] > todayKey))) {
        flags.add('reward_ledger_future');
      }
      continue;
    }
    if (k.indexOf('clanwar:') === 0) {
      const cm = /^clanwar:(s\d{8}):(w_[a-f0-9]{6,24})$/.exec(k);
      if (!cm) { flags.add('reward_ledger_bad'); continue; }
      const centry = map[k];
      if (!isObj(centry)) { flags.add('reward_ledger_bad'); continue; }
      if (centry.kind != null && centry.kind !== 'clanwar') flags.add('reward_ledger_bad');
      if (centry.id != null && centry.id !== cm[2]) flags.add('reward_ledger_bad');
      if (centry.at != null && (!isFiniteNum(centry.at) || centry.at < 0 ||
          centry.at > eventNow + 5 * 60 * 1000)) flags.add('reward_ledger_bad');
      const crw = centry.reward;
      if (!isObj(crw)) { flags.add('reward_ledger_bad'); continue; }
      for (const cur of ['gems', 'gold', 'elixir', 'dark', 'xp']) {
        if (crw[cur] == null) continue;
        if (!isFiniteNum(crw[cur]) || !Number.isInteger(crw[cur]) ||
            crw[cur] < 0 || crw[cur] > 10000000) {
          flags.add('reward_ledger_bad');
        }
      }
      if (crw.toFortress != null && typeof crw.toFortress !== 'boolean') {
        flags.add('reward_ledger_bad');
      }
      continue;
    }
    let m = /^streak:(\d{4}-\d{2}-\d{2}):([1-7])(:f)?$/.exec(k);
    if (m) {
      if (!isValidDayKey(m[1])) flags.add('reward_ledger_bad');
      else if (todayKey && m[1] > todayKey) flags.add('reward_ledger_future');
      continue;
    }
    if (k.indexOf('streak:') === 0) { flags.add('reward_ledger_bad'); continue; }
    m = /^return:gift:(\d{4}-\d{2}-\d{2})$/.exec(k);
    if (m) {
      if (!isValidDayKey(m[1])) flags.add('reward_ledger_bad');
      else if (todayKey && m[1] > todayKey) flags.add('reward_ledger_future');
      continue;
    }
    m = /^return:quest:(\d{4}-\d{2}-\d{2}):([a-z0-9_]+)$/.exec(k);
    if (m) {
      if (!isValidDayKey(m[1]) || !retentionModule.RETURN_QUESTS.some(function (q) { return q.id === m[2]; })) {
        flags.add('reward_ledger_bad');
      } else if (todayKey && m[1] > todayKey) {
        flags.add('reward_ledger_future');
      }
      continue;
    }
    if (k.indexOf('return:') === 0) { flags.add('reward_ledger_bad'); continue; }
    m = /^onboard:(\d{1,2})$/.exec(k);
    if (m) {
      const n = Number(m[1]);
      if (!Number.isInteger(n) || n < 1 || n > retentionModule.ONBOARD_STEPS.length) {
        flags.add('reward_ledger_bad');
      }
      continue;
    }
    if (k.indexOf('onboard:') === 0) { flags.add('reward_ledger_bad'); continue; }
    m = /^rating:week:(\d{4}-W\d{2})$/.exec(k);
    if (m) {
      if (!/^\d{4}-W\d{2}$/.test(m[1])) flags.add('reward_ledger_bad');
      else if (weekKey && m[1] > weekKey) flags.add('reward_ledger_future');
      continue;
    }
    if (k.indexOf('rating:week:') === 0) { flags.add('reward_ledger_bad'); continue; }
  }
}

function checkRetentionAdditive(save, flags, nowMs) {
  const now = isFiniteNum(nowMs) ? nowMs : Date.now();
  if (save.holidayTree != null) {
    const ht = save.holidayTree;
    if (!isObj(ht) || !isFiniteNum(ht.x) || !isFiniteNum(ht.y) ||
        !Number.isInteger(ht.x) || !Number.isInteger(ht.y) ||
        ht.x < 0 || ht.y < 0 || ht.x >= GRID || ht.y >= GRID) {
      flags.add('holiday_tree');
    }
  }
  const cur = eventsModule.activitySnapshot(save);
  const stats = isObj(save.stats) ? save.stats : {};
  cur.collected = Math.max(0, Math.floor(Number(stats.collected) || 0));
  cur.troopsTrained = Math.max(0, Math.floor(Number(stats.troopsTrained) || 0));
  if (save.returnGift != null) {
    const rg = save.returnGift;
    if (!isObj(rg)) {
      flags.add('return_gift');
    } else {
      if (rg.active != null && typeof rg.active !== 'boolean') flags.add('return_gift');
      if (rg.day != null && (typeof rg.day !== 'string' ||
          (rg.day !== '' && !isValidDayKey(rg.day)))) flags.add('return_gift');
      for (const k of ['lastClaimAt', 'serverActiveAt']) {
        if (rg[k] != null && (!isFiniteNum(rg[k]) || rg[k] < 0 ||
            rg[k] > now + 5 * 60 * 1000)) flags.add('return_gift');
      }
      if (rg.active === true) {
        if (typeof rg.day !== 'string' || !isValidDayKey(rg.day) ||
            !(Number(rg.lastClaimAt) > 0) || !isObj(rg.base)) {
          flags.add('return_gift');
        }
      }
      if (rg.base != null) {
        if (!isObj(rg.base)) flags.add('return_gift');
        else {
          for (const k of ['collected', 'troopsTrained', 'wins']) {
            if (rg.base[k] == null) continue;
            const v = rg.base[k];
            if (!isFiniteNum(v) || !Number.isInteger(v) || v < 0 || v > 1e9) {
              flags.add('return_gift');
            } else if (v > cur[k]) {
              flags.add('return_gift');
            }
          }
        }
      }
    }
  }
  if (save.onboard != null) {
    const ob = save.onboard;
    if (!isObj(ob)) {
      flags.add('onboard');
    } else {
      if (ob.step != null && (!isFiniteNum(ob.step) || !Number.isInteger(ob.step) ||
          ob.step < 0 || ob.step > retentionModule.ONBOARD_STEPS.length)) {
        flags.add('onboard');
      }
      for (const k of ['startedAt', 'completedAt']) {
        if (ob[k] != null && (!isFiniteNum(ob[k]) || ob[k] < 0 ||
            ob[k] > now + 5 * 60 * 1000)) flags.add('onboard');
      }
      if (ob.introShown != null && typeof ob.introShown !== 'boolean') flags.add('onboard');
      if (Number(ob.step) > 0 && !(Number(ob.startedAt) > 0)) flags.add('onboard');
      if (Number(ob.completedAt) > 0 && Number(ob.step) !== retentionModule.ONBOARD_STEPS.length) {
        flags.add('onboard');
      }
      if (ob.base != null) {
        if (!isObj(ob.base)) flags.add('onboard');
        else {
          for (const k of ['collected', 'troopsTrained', 'attacks', 'wins', 'buildLevels', 'tasks']) {
            if (ob.base[k] == null) continue;
            const v = ob.base[k];
            if (!isFiniteNum(v) || !Number.isInteger(v) || v < 0 || v > 1e9) {
              flags.add('onboard');
            } else if (v > Number(cur[k] || 0)) {
              flags.add('onboard');
            }
          }
        }
      }
    }
  }
  if (save.giftStreak != null) {
    const gs = save.giftStreak;
    if (!isObj(gs)) flags.add('retention_fields');
    else {
      if (gs.day != null && (!isFiniteNum(gs.day) || !Number.isInteger(gs.day) ||
          gs.day < 0 || gs.day > retentionModule.STREAK_CYCLE)) flags.add('retention_fields');
      if (gs.lastDay != null) {
        if (typeof gs.lastDay !== 'string' ||
            (gs.lastDay !== '' && !isValidDayKey(gs.lastDay))) flags.add('retention_fields');
        else if (gs.lastDay) {
          try {
            const today = timeModule.serverDayKey(now);
            if (gs.lastDay > today) flags.add('reward_ledger_future');
          } catch (e) { /* ignore */ }
        }
      }
      if (gs.freezeAvailable != null && typeof gs.freezeAvailable !== 'boolean') {
        flags.add('retention_fields');
      }
    }
  }
}

function pveStarsTotal(pve, flags) {
  if (!isObj(pve) || pve.stars == null) return 0;
  if (!isObj(pve.stars)) {
    flags.add('pve_stars');
    return 0;
  }
  let total = 0;
  for (const key of Object.keys(pve.stars)) {
    const id = Number(key);
    if (!Number.isInteger(id) || id < 1 || id > DATA.pve.maxId) {
      flags.add('pve_stars');
      continue;
    }
    const value = pve.stars[key];
    if (!isFiniteNum(value) || !Number.isInteger(value) || value < 0 || value > 3) {
      flags.add('pve_stars');
      continue;
    }
    total += value;
  }
  if (total > DATA.pve.totalStars) flags.add('pve_stars');
  return total;
}

function hasStreakKey(ledger, date, day) {
  if (!isObj(ledger)) return false;
  const base = 'streak:' + date + ':' + day;
  return !!(ledger[base] || ledger[base + ':f']);
}

/* Ежедневный приз входа (dailyPrize) и старая серия (giftStreak):
   корректные даты/диапазоны, без будущих дат, отрицательных сумм и
   прыжков дня (день 7 без предыдущих дней серии). */
function checkRetentionFields(save, flags, nowMs) {
  const todayKey = dailyPrize.dayKeyOf(nowMs);
  const ledger = isObj(save.rewardLedger) ? save.rewardLedger : {};

  if (save.dailyPrize != null) {
    const dp = save.dailyPrize;
    if (!isObj(dp)) {
      flags.add('daily_prize');
    } else {
      if (dp.v != null && dp.v !== 1) flags.add('daily_prize');
      const dayOk = dp.day == null ||
        (isFiniteNum(dp.day) && Number.isInteger(dp.day) && dp.day >= 0 && dp.day <= 7);
      if (!dayOk) flags.add('daily_prize');
      const lastOk = dp.lastDay == null ||
        (typeof dp.lastDay === 'string' &&
          (dp.lastDay === '' || dailyPrize.isValidDayKey(dp.lastDay)));
      if (!lastOk) flags.add('daily_prize');
      if (dayOk && lastOk) {
        const day = dp.day == null ? 0 : dp.day;
        const lastDay = typeof dp.lastDay === 'string' ? dp.lastDay : '';
        if (lastDay && day === 0) flags.add('daily_prize');
        if (!lastDay && day > 0) flags.add('daily_prize');
        if (lastDay && lastDay > todayKey) flags.add('daily_prize_future');
        if (lastDay && day > 0) {
          if (!ledger['login:' + lastDay + ':' + day]) flags.add('daily_prize_history');
          if (day > 1) {
            const prevDate = dailyPrize.addDaysKey(lastDay, -1);
            if (!prevDate || !ledger['login:' + prevDate + ':' + (day - 1)]) {
              flags.add('daily_prize_history');
            }
          }
        }
      }
    }
  }

  /* Ключи login:* в rewardLedger: формат, будущие даты, суммы и цепочка. */
  const loginKeys = [];
  for (const k of Object.keys(ledger)) {
    if (!ledger[k]) continue;
    const m = /^login:(\d{4}-\d{2}-\d{2}):([1-7])$/.exec(k);
    if (!m) continue;
    if (!dailyPrize.isValidDayKey(m[1])) {
      flags.add('daily_prize');
      continue;
    }
    const day = Number(m[2]);
    const def = dailyPrize.dayDef(day);
    if (!def) continue;
    if (m[1] > todayKey) flags.add('daily_prize_future');
    const entry = ledger[k];
    if (isObj(entry) && isObj(entry.reward)) {
      const rw = entry.reward;
      for (const cur of ['gems', 'gold', 'elixir', 'dark', 'xp']) {
        if (rw[cur] == null) continue;
        if (!isFiniteNum(rw[cur]) || rw[cur] < 0) flags.add('daily_prize');
      }
      if (isFiniteNum(rw.gems) && rw.gems !== def.gems) flags.add('daily_prize');
    }
    loginKeys.push({ date: m[1], day: day });
  }
  for (const it of loginKeys) {
    if (it.day > 1) {
      const prevDate = dailyPrize.addDaysKey(it.date, -1);
      if (!prevDate || !ledger['login:' + prevDate + ':' + (it.day - 1)]) {
        flags.add('daily_prize_history');
      }
    }
  }

  /* Старое поле giftStreak v1 (совместимость загрузки старых сейвов). */
  if (save.giftStreak != null) {
    const gs = save.giftStreak;
    if (!isObj(gs)) {
      flags.add('gift_streak');
    } else {
      if (gs.v != null && gs.v !== 1) flags.add('gift_streak');
      const dayOk = gs.day == null ||
        (isFiniteNum(gs.day) && Number.isInteger(gs.day) && gs.day >= 0 && gs.day <= 7);
      if (!dayOk) flags.add('gift_streak');
      const lastOk = gs.lastDay == null ||
        (typeof gs.lastDay === 'string' &&
          (gs.lastDay === '' || dailyPrize.isValidDayKey(gs.lastDay)));
      if (!lastOk) flags.add('gift_streak');
      if (gs.freezeAvailable != null && typeof gs.freezeAvailable !== 'boolean') {
        flags.add('gift_streak');
      }
      if (dayOk && lastOk) {
        const day = gs.day == null ? 0 : gs.day;
        const lastDay = typeof gs.lastDay === 'string' ? gs.lastDay : '';
        if (lastDay && day === 0) flags.add('gift_streak');
        if (!lastDay && day > 0) flags.add('gift_streak');
        if (lastDay && lastDay > todayKey) flags.add('gift_streak_future');
        if (lastDay && day > 0) {
          if (!hasStreakKey(ledger, lastDay, day)) flags.add('gift_streak_history');
          if (day > 1) {
            const prevDate = dailyPrize.addDaysKey(lastDay, -1);
            if (!prevDate || !hasStreakKey(ledger, prevDate, day - 1)) {
              flags.add('gift_streak_history');
            }
          }
        }
      }
    }
  }

  /* Старые ключи streak:* — только формат/будущая дата/суммы. */
  for (const k of Object.keys(ledger)) {
    if (!ledger[k]) continue;
    const m = /^streak:(\d{4}-\d{2}-\d{2}):([1-7])(:f)?$/.exec(k);
    if (!m) continue;
    if (!dailyPrize.isValidDayKey(m[1])) {
      flags.add('gift_streak');
      continue;
    }
    if (m[1] > todayKey) flags.add('gift_streak_future');
    const entry = ledger[k];
    if (isObj(entry) && isObj(entry.reward)) {
      for (const cur of ['gems', 'gold', 'elixir', 'dark', 'xp']) {
        if (entry.reward[cur] == null) continue;
        if (!isFiniteNum(entry.reward[cur]) || entry.reward[cur] < 0) flags.add('gift_streak');
      }
    }
  }
}

function evaluateSave(save, options) {
  const opts = options || {};
  const flags = new Set();
  if (!isObj(save)) return { suspicious: true, flags: ['bad_save'] };

  const evalNowMs = isFiniteNum(opts.nowMs) ? opts.nowMs : Date.now();
  checkRetentionFields(save, flags, evalNowMs);

  const buildings = Array.isArray(save.buildings) ? save.buildings : [];

  /* Уровень Цитадели: как State.thLevel() — при апгрейде upTo не повышает
     текущий TH, поэтому берём level (не выше max). */
  let thLevel = 1;
  let citadelCount = 0;
  for (const b of buildings) {
    if (!isObj(b)) continue;
    if (normType(b.type) === 'citadel') {
      citadelCount++;
      const lvl = Math.floor(Number(b.level) || 1);
      if (lvl > thLevel) thLevel = lvl;
    }
  }
  if (citadelCount === 0) flags.add('building_limit');
  if (thLevel > DATA.th.length) {
    flags.add('building_level');
    thLevel = DATA.th.length;
  }
  if (thLevel < 1) thLevel = 1;
  const thDef = thDefFor(thLevel);

  const counts = Object.create(null);
  const seenUids = new Set();
  for (const b of buildings) {
    if (!isObj(b)) {
      flags.add('unknown_building');
      continue;
    }
    const type = normType(b.type);
    const def = DATA.buildings[type];
    counts[type] = (counts[type] || 0) + 1;
    if (isFiniteNum(b.uid) && Number.isInteger(b.uid) && b.uid > 0) {
      if (seenUids.has(b.uid)) flags.add('duplicate_uid');
      else seenUids.add(b.uid);
    }
    const size = (def && def.size) || [1, 1];
    if (!isFiniteNum(b.x) || !isFiniteNum(b.y) ||
        !Number.isInteger(b.x) || !Number.isInteger(b.y) ||
        b.x < 0 || b.y < 0 || b.x + size[0] > GRID || b.y + size[1] > GRID) {
      flags.add('coords');
    }
    if (!def) {
      flags.add('unknown_building');
      continue;
    }
    if (type === 'sky_fortress') checkFortressBuilding(b, flags);
    const level = b.level;
    if (!isFiniteNum(level) || !Number.isInteger(level) || level < 0) {
      flags.add('building_level');
    } else {
      if (level > def.maxLevel) flags.add('building_level');
      else if (level >= 1 && type !== 'wall' && def.th && def.th[level - 1] > thLevel) {
        flags.add('building_level');
      }
    }
    if (b.upTo != null && b.upTo !== 0) {
      const up = b.upTo;
      if (!isFiniteNum(up) || !Number.isInteger(up) || up < 1 || up > def.maxLevel) {
        flags.add('building_level');
      } else if (isFiniteNum(level) && Number.isInteger(level) && up !== level + 1) {
        // Апгрейд всегда на следующий уровень (level 0 -> upTo 1 при стройке).
        flags.add('building_level');
      } else if (type !== 'wall' && type !== 'citadel' && def.th && def.th[up - 1] > thLevel) {
        flags.add('building_level');
      }
    }
  }

  /* Количество зданий/стен/ловушек против лимитов текущей Цитадели. */
  const limits = thDef.limits || {};
  const trapTotal = thDef.maxTraps || 0;
  let trapCount = 0;
  for (const type of Object.keys(counts)) {
    const def = DATA.buildings[type];
    if (!def) continue;
    const count = counts[type];
    if (type === 'wall') {
      // +1 запас для легаси-сейвов/старых клиентов, где стена могла быть на TH1.
      if (count > Math.max(1, (thDef.maxWalls || 0) + 1)) flags.add('building_limit');
    } else if (def.category === 'trap') {
      trapCount += count;
      const limit = Math.min(trapTotal, trapLimitFor(trapTotal));
      if (count > limit) flags.add('building_limit');
    } else {
      const limit = limits[type] == null ? 0 : limits[type];
      if (count > limit) flags.add('building_limit');
    }
  }
  if (trapCount > trapTotal) flags.add('building_limit');

  /* Препятствия: координаты в пределах карты и уникальность uid. */
  if (Array.isArray(save.obstacles)) {
    for (const o of save.obstacles) {
      if (!isObj(o)) continue;
      if (isFiniteNum(o.uid) && Number.isInteger(o.uid) && o.uid > 0) {
        if (seenUids.has(o.uid)) flags.add('duplicate_uid');
        else seenUids.add(o.uid);
      }
      if (!isFiniteNum(o.x) || !isFiniteNum(o.y) ||
          !Number.isInteger(o.x) || !Number.isInteger(o.y) ||
          o.x < 0 || o.y < 0 || o.x >= GRID || o.y >= GRID) {
        flags.add('coords');
      }
    }
  }

  /* Армия и тренировка: известные юниты и вместимость лагерей. */
  let armyCap = 0;
  for (const b of buildings) {
    if (!isObj(b)) continue;
    if (normType(b.type) === 'airship') {
      const lvl = Math.floor(Number(b.level) || 0);
      if (lvl >= 1) {
        const capped = Math.min(ARMY_CAMP_CAP.length, lvl);
        armyCap += ARMY_CAMP_CAP[capped - 1];
      }
    }
  }
  let armyUsed = 0;
  if (save.army != null) {
    if (!isObj(save.army)) {
      flags.add('bad_army');
    } else {
      for (const id of Object.keys(save.army)) {
        const n = save.army[id];
        if (!isFiniteNum(n) || !Number.isInteger(n) || n < 0 || n > 1000000) {
          flags.add('bad_army');
          continue;
        }
        if (n === 0) continue;
        const u = DATA.units[id];
        if (!u || u.kind !== 'troop') {
          flags.add('bad_army');
          continue;
        }
        armyUsed += n * (u.housing || 1);
      }
    }
  }
  if (Array.isArray(save.training)) {
    for (const t of save.training) {
      if (!isObj(t)) continue;
      const n = t.count;
      if (!isFiniteNum(n) || !Number.isInteger(n) || n < 0 || n > 1000000) {
        flags.add('bad_army');
        continue;
      }
      if (n === 0) continue;
      const u = DATA.units[t.unitId];
      if (!u || u.kind !== 'troop') {
        flags.add('bad_army');
        continue;
      }
      armyUsed += n * (u.housing || 1);
    }
  }
  if (armyUsed > (armyCap > 0 ? armyCap + 60 : 200)) flags.add('army_overflow');

  /* Герои: уровень в пределах maxLevel и требований Цитадели. */
  if (isObj(save.heroes)) {
    let hasHeroesHall = false;
    if (Array.isArray(save.buildings)) {
      for (const b of save.buildings) {
        if (!isObj(b) || b.wall) continue;
        const bt = LEGACY_IDS[b.type] || b.type;
        if ((bt === 'heroes_hall' || bt === 'hero_hall') && isFiniteNum(b.level) && b.level >= 1) {
          hasHeroesHall = true;
          break;
        }
      }
    }
    for (const id of Object.keys(save.heroes)) {
      const h = save.heroes[id];
      if (!isObj(h)) continue;
      const u = DATA.units[id];
      if (!u || u.kind !== 'hero') continue;
      const lvl = h.level == null ? 0 : h.level;
      if (!isFiniteNum(lvl) || !Number.isInteger(lvl) || lvl < 0 ||
          lvl > u.maxLevel || (lvl >= 1 && u.th[lvl - 1] > thLevel)) {
        flags.add('hero_level');
      }
      // Уровни выше 1-го качаются только в Зале героев.
      if (lvl > 1 && !hasHeroesHall) flags.add('hero_level');
      if (h.upgrading === true) {
        const up = h.upTo;
        if (!hasHeroesHall || !isFiniteNum(lvl) || !Number.isInteger(lvl) || lvl < 1 ||
            !isFiniteNum(up) || !Number.isInteger(up) || up !== lvl + 1 ||
            up > u.maxLevel || (up >= 1 && u.th[up - 1] > thLevel)) {
          flags.add('hero_level');
        }
      }
      if (h.upTo != null && h.upTo !== 0) {
        const up = h.upTo;
        if (!isFiniteNum(up) || !Number.isInteger(up) || up < 1 ||
            up > u.maxLevel || (up >= 1 && u.th[up - 1] > thLevel)) {
          flags.add('hero_level');
        }
      }
    }
  }

  /* Исследования войск и заклинаний. */
  if (isObj(save.research)) {
    if (isObj(save.research.levels)) {
      for (const id of Object.keys(save.research.levels)) {
        const u = DATA.units[id];
        if (!u || u.kind === 'hero') continue;
        const lvl = save.research.levels[id];
        if (!isFiniteNum(lvl) || !Number.isInteger(lvl) || lvl < 0 ||
            lvl > u.maxLevel || (lvl >= 1 && u.th[lvl - 1] > thLevel)) {
          flags.add('research_level');
        }
      }
    }
    const sp = save.research.spells;
    if (isObj(sp) && isObj(sp.levels)) {
      for (const id of Object.keys(sp.levels)) {
        const s = DATA.spells[id];
        if (!s) continue;
        const lvl = sp.levels[id];
        if (!isFiniteNum(lvl) || !Number.isInteger(lvl) || lvl < 0 ||
            lvl > s.maxLevel || (lvl >= 1 && s.th[lvl - 1] > thLevel)) {
          flags.add('research_level');
        }
      }
    }
  }

  /* Статистика и Поход (50 уровней × 3 звезды = 150). */
  if (save.stats != null) {
    if (!isObj(save.stats)) {
      flags.add('bad_stats');
    } else {
      for (const key of Object.keys(save.stats)) {
        const v = save.stats[key];
        if (!isFiniteNum(v) || v < 0 || v > MAX_STAT_VALUE) flags.add('bad_stats');
      }
    }
  }
  if (save.pve != null && !isObj(save.pve)) flags.add('pve_stars');
  const starsTotal = pveStarsTotal(save.pve, flags);

  /* Ресурсы: щедрые потолки относительно вместимости текущей Цитадели. */
  const res = isObj(save.resources) ? save.resources : {};
  const caps = {
    gold: Math.max(MAX_GOLD_ELIXIR_FLOOR, ((thDef.storageCap && thDef.storageCap.gold) || 0) * 4),
    elixir: Math.max(MAX_GOLD_ELIXIR_FLOOR, ((thDef.storageCap && thDef.storageCap.elixir) || 0) * 4),
    dark: Math.max(MAX_DARK_FLOOR, ((thDef.storageCap && thDef.storageCap.dark) || 0) * 4),
    gems: MAX_GEMS_PLAUSIBLE
  };
  for (const cur of ['gold', 'elixir', 'dark', 'gems']) {
    const v = res[cur];
    if (!isFiniteNum(v) || v < 0 || v > caps[cur]) flags.add('resources_implausible');
  }

  const trophies = save.trophies == null ? 0 : save.trophies;
  if (!isFiniteNum(trophies) || trophies < 0 || trophies > MAX_TROPHIES_PLAUSIBLE) {
    flags.add('trophies_implausible');
  }
  const xp = save.xp == null ? 0 : save.xp;
  if (!isFiniteNum(xp) || xp < 0 || xp > MAX_XP_PLAUSIBLE) {
    flags.add('xp_implausible');
  }

  /* Дельта между ревизиями: пороги щедрые, учитывают офлайн-добычу,
     награды, рекламу, бурсты и оплаченные алмазы (paidGems). */
  const baseNowMs = isFiniteNum(opts.nowMs) ? opts.nowMs : Date.now();
  checkEventNy26(save, opts, flags, baseNowMs);
  if (isObj(save.rewardLedger)) checkLedgerKeys(save.rewardLedger, baseNowMs, flags);
  if (isObj(save.xpAwards)) checkLedgerKeys(save.xpAwards, baseNowMs, flags);
  checkRetentionAdditive(save, flags, baseNowMs);

  const prev = opts.prevSave;
  if (isObj(prev)) {
    const nowMs = baseNowMs;
    let prevMs = 0;
    if (opts.prevUpdatedAt) {
      const parsed = Date.parse(String(opts.prevUpdatedAt));
      if (Number.isFinite(parsed)) prevMs = parsed;
    }
    if (!prevMs && isFiniteNum(prev.lastSeen)) prevMs = prev.lastSeen;
    let elapsed = (prevMs > 0 && nowMs > prevMs) ? (nowMs - prevMs) : 0;
    if (elapsed > MAX_OFFLINE_MS) elapsed = MAX_OFFLINE_MS;
    const hours = elapsed / 3600000;

    const prevRes = isObj(prev.resources) ? prev.resources : {};
    const paidGems = Math.max(0, Math.floor(Number(opts.paidGems) || 0));
    const prevSpoils = fortressSpoilsTotals(prev);
    const curSpoils = fortressSpoilsTotals(save);
    const spent = {};
    for (const cur of ['gold', 'elixir', 'dark', 'gems']) {
      spent[cur] = Math.max(0, prevSpoils[cur] - curSpoils[cur]);
    }
    const gemDelta = (Number(res.gems) || 0) - (Number(prevRes.gems) || 0);
    if (gemDelta > 2500 + hours * 20000 + paidGems + spent.gems) flags.add('gems_spike');
    const goldDelta = (Number(res.gold) || 0) - (Number(prevRes.gold) || 0);
    const elixirDelta = (Number(res.elixir) || 0) - (Number(prevRes.elixir) || 0);
    if (goldDelta > 100000 + hours * 500000 + spent.gold ||
        elixirDelta > 100000 + hours * 500000 + spent.elixir) {
      flags.add('resource_spike');
    }
    const darkDelta = (Number(res.dark) || 0) - (Number(prevRes.dark) || 0);
    if (darkDelta > 20000 + hours * 100000 + spent.dark) flags.add('resource_spike');

    const prevTrophies = Number(prev.trophies) || 0;
    if ((Number(trophies) || 0) - prevTrophies > 1500 + hours * 5000) flags.add('trophies_spike');
    const prevXp = Number(prev.xp) || 0;
    if ((Number(xp) || 0) - prevXp > 10000 + hours * 100000) flags.add('xp_spike');

    const prevFlagsTmp = new Set();
    const prevStars = pveStarsTotal(prev.pve, prevFlagsTmp);
    if (starsTotal - prevStars > 45 + Math.floor(hours * 20)) flags.add('stars_spike');
  }

  const list = Array.from(flags).sort();
  return { suspicious: list.length > 0, flags: list };
}

function isFlaggedRecord(record) {
  return !!(record && record.trust && record.trust.suspicious === true);
}

module.exports = {
  evaluateSave,
  isFlaggedRecord,
  fortressSpoilsTotals,
  DATA,
  LIMITS: {
    GRID,
    MAX_GEMS_PLAUSIBLE,
    MAX_TROPHIES_PLAUSIBLE,
    MAX_XP_PLAUSIBLE,
    MAX_GOLD_ELIXIR_FLOOR,
    MAX_DARK_FLOOR
  }
};
