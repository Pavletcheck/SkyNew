/* SkyNew — миграция легаси-id ассетов в облачных сейвах.
 *
 * До релиза 20261217-4 внутренние id юнитов/зданий совпадали с именами
 * ассетов (в т.ч. заимствованными). Ассеты и id переименованы; этот модуль
 * переводит старые id в новые при чтении записи и перед сохранением, чтобы
 * прогресс игроков и PvP-базы не ломались после обновления.
 */
'use strict';

const LEGACY_IDS = Object.freeze({
  townhall: 'citadel', tesla: 'lightning_rod', cannon: 'yadrostrel',
  archer: 'arbalest', giant: 'velikan', goblin: 'skripun',
  wall_breaker: 'gromoboy', balloon: 'dirizhablik', wizard: 'charoplet',
  healer: 'tselitel', dragon: 'sky_serpent', baby_dragon: 'young_serpent',
  miner: 'zemlekop', minion: 'bes', hog: 'kavaleriya',
  valkyrie: 'vihrevaya', golem: 'stone_guard', witch: 'zaklinatelnitsa',
  lava_hound: 'flame_hound', bowler: 'valunshchik', ice_golem: 'frost_guard',
  archer_tower: 'arbalest_tower', mortar: 'rock_thrower',
  air_defense: 'sky_shield', wizard_tower: 'charodey_tower',
  air_sweeper: 'windmill', hidden_tesla: 'lightning_rod',
  bomb_tower: 'bomb_thrower', xbow: 'ballista', inferno_tower: 'sun_lighthouse',
  gold_mine: 'gold_vein', elixir_collector: 'cloud_catcher',
  dark_drill: 'deep_drill', gold_storage: 'gold_barn',
  elixir_storage: 'ether_storage', dark_storage: 'mrak_storage',
  army_camp: 'airship', barracks: 'training_yard', dark_barracks: 'lair',
  spell_factory: 'spell_cauldron', dark_spell_factory: 'dark_cauldron',
  laboratory: 'troop_workshop', clan_castle: 'sky_fortress',
  builder_hut: 'masters_house', hero_altar: 'heroes_hall'
});

const KEY_RE = new RegExp(
  '(^|[^a-z0-9])(' + Object.keys(LEGACY_IDS).sort((a, b) => b.length - a.length).join('|') + ')(?![a-z0-9])',
  'g'
);

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function migrateLegacyKey(key) {
  if (typeof key !== 'string' || !key) return key;
  KEY_RE.lastIndex = 0;
  return key.replace(KEY_RE, function (_m, pre, id) {
    return pre + (LEGACY_IDS[id] || id);
  });
}

function remapKeys(obj, maxEntries) {
  if (!isObj(obj)) return obj;
  const out = {};
  let n = 0;
  for (const k in obj) {
    if (!hasOwn(obj, k)) continue;
    const nk = migrateLegacyKey(k);
    if (!nk || n >= (maxEntries || 10000)) continue;
    if (!hasOwn(out, nk)) out[nk] = obj[k];
    n++;
  }
  return out;
}

/* Мутирует save на месте; возвращает true, если что-то изменилось. */
function migrateLegacySave(save) {
  if (!isObj(save)) return false;
  let changed = false;
  if (Array.isArray(save.buildings)) {
    for (const b of save.buildings) {
      if (isObj(b) && typeof b.type === 'string' && hasOwn(LEGACY_IDS, b.type)) {
        b.type = LEGACY_IDS[b.type];
        changed = true;
      }
    }
  }
  if (isObj(save.army)) {
    const next = remapKeys(save.army, 2000);
    if (JSON.stringify(next) !== JSON.stringify(save.army)) { save.army = next; changed = true; }
  }
  if (Array.isArray(save.training)) {
    for (const t of save.training) {
      if (isObj(t) && typeof t.unitId === 'string' && hasOwn(LEGACY_IDS, t.unitId)) {
        t.unitId = LEGACY_IDS[t.unitId];
        changed = true;
      }
    }
  }
  if (isObj(save.research) && isObj(save.research.levels)) {
    const next = remapKeys(save.research.levels, 2000);
    if (JSON.stringify(next) !== JSON.stringify(save.research.levels)) {
      save.research.levels = next;
      changed = true;
    }
  }
  if (Array.isArray(save.presets)) {
    for (const p of save.presets) {
      if (isObj(p) && isObj(p.army)) {
        const next = remapKeys(p.army, 2000);
        if (JSON.stringify(next) !== JSON.stringify(p.army)) { p.army = next; changed = true; }
      }
    }
  }
  for (const field of ['achievements', 'rewardLedger', 'xpAwards']) {
    if (isObj(save[field])) {
      const next = remapKeys(save[field], 10000);
      if (JSON.stringify(next) !== JSON.stringify(save[field])) { save[field] = next; changed = true; }
    }
  }
  if (isObj(save.quests) && isObj(save.quests.claimed)) {
    const next = remapKeys(save.quests.claimed, 5000);
    if (JSON.stringify(next) !== JSON.stringify(save.quests.claimed)) {
      save.quests.claimed = next;
      changed = true;
    }
  }
  return changed;
}

/* Миграция всей записи CloudStore: сейв + серверный журнал экономики. */
function migrateLegacyRecord(record) {
  if (!isObj(record)) return false;
  let changed = migrateLegacySave(record.save);
  if (isObj(record.economy) && isObj(record.economy.ledger)) {
    const next = remapKeys(record.economy.ledger, 10000);
    if (JSON.stringify(next) !== JSON.stringify(record.economy.ledger)) {
      record.economy.ledger = next;
      changed = true;
    }
  }
  return changed;
}

module.exports = {
  LEGACY_IDS,
  migrateLegacyKey,
  migrateLegacySave,
  migrateLegacyRecord
};
