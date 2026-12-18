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

const GRID = DATA.GRID;
const ARMY_CAMP_CAP = [20, 30, 35, 40, 45, 50, 55, 60];

/* Абсолютные «потолки правдоподобия». Они заметно выше честных максимумов
   (TH10: 8.5M золота/эфира, 200k мрака, 99 уровень ≈ 247k опыта, реальные
   кубки — тысячи), но отсекают явные 1e12/1e9/1e7 из структурных лимитов. */
const MAX_GOLD_ELIXIR_FLOOR = 200000;
const MAX_DARK_FLOOR = 20000;
const MAX_GEMS_PLAUSIBLE = 5000000;
const MAX_TROPHIES_PLAUSIBLE = 200000;
const MAX_XP_PLAUSIBLE = 5000000;
const MAX_STAT_VALUE = 1e12;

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

function evaluateSave(save, options) {
  const opts = options || {};
  const flags = new Set();
  if (!isObj(save)) return { suspicious: true, flags: ['bad_save'] };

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
  const prev = opts.prevSave;
  if (isObj(prev)) {
    const nowMs = isFiniteNum(opts.nowMs) ? opts.nowMs : Date.now();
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
    const gemDelta = (Number(res.gems) || 0) - (Number(prevRes.gems) || 0);
    if (gemDelta > 2500 + hours * 20000 + paidGems) flags.add('gems_spike');
    const goldDelta = (Number(res.gold) || 0) - (Number(prevRes.gold) || 0);
    const elixirDelta = (Number(res.elixir) || 0) - (Number(prevRes.elixir) || 0);
    if (goldDelta > 100000 + hours * 500000 || elixirDelta > 100000 + hours * 500000) {
      flags.add('resource_spike');
    }
    const darkDelta = (Number(res.dark) || 0) - (Number(prevRes.dark) || 0);
    if (darkDelta > 20000 + hours * 100000) flags.add('resource_spike');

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
