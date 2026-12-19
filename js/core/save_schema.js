/* SkyNew — схема сейва: чистые normalize / migrate / validate.
 *
 * Модуль не зависит от DOM и не мутирует входные объекты. Используется
 * State.load()/State.importSave() и зеркалит строгие проверки server/cloud.js:
 * сервер не должен принимать сейв, который клиент не сможет загрузить.
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const Schema = root.Sky.SaveSchema = root.Sky.SaveSchema || {};

  const MAX_TROPHIES = 1e7;
  const MAX_XP = 1e9;
  const MAX_RESOURCE = 1e12;
  const MAX_PENDING = 1e15;
  // «Разумный» верхний предел абсолютных меток времени (2100-01-01).
  const MAX_TIMESTAMP = 4102444800000;
  const RES_KEYS = ['gold', 'elixir', 'dark', 'gems'];
  const STAT_DEFAULTS = {
    attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0,
    collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0,
    defenses: 0, buildersBought: 0
  };
  const SETTINGS_DEFAULTS = {
    sound: true, music: true, quality: 'auto',
    sfxVolume: 0.55, musicVolume: 0.30, ambientVolume: 0.15
  };
  const HERO_DEFAULT = {
    strazh: { unlockTH: 1, maxLevel: 10 },
    ohotnica: { unlockTH: 3, maxLevel: 10 },
    iskrozhrets: { unlockTH: 5, maxLevel: 10 },
    klinok: { unlockTH: 7, maxLevel: 10 },
    grozoderzhets: { unlockTH: 9, maxLevel: 10 }
  };

  /* Герои в сейве: только известные 5 героев, без king/queen/prince и
     мусорных ключей; уровень зажат по текущей Цитадели и порогу открытия,
     таймеры/улучшение нормализованы. */
  function normalizeHeroes(rawHeroes, thLevel) {
    if (!isObj(rawHeroes)) return rawHeroes;
    const data = (root.Sky && root.Sky.Data && root.Sky.Data.units) || null;
    const th = clampInt(thLevel, 1, 1, 10);
    const out = {};
    const ids = Object.keys(HERO_DEFAULT);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (!hasOwn(rawHeroes, id)) continue;
      const src = rawHeroes[id];
      if (!isObj(src)) continue;
      const def = (data && data[id]) || HERO_DEFAULT[id];
      const unlock = Math.max(1, def.unlockTH || HERO_DEFAULT[id].unlockTH || 1);
      const levelsLen = (def.levels && def.levels.length) || def.maxLevel || 10;
      const maxLvl = th >= unlock ? Math.min(levelsLen, th) : 0;
      const lvl = clampInt(src.level, 0, 0, maxLvl);
      const h = { level: lvl };
      const recover = clampNum(src.recoverUntil != null ? src.recoverUntil : src.restUntil,
        0, 0, MAX_TIMESTAMP);
      h.recoverUntil = recover;
      h.restUntil = recover;
      h.abilityReadyAt = clampNum(src.abilityReadyAt, 0, 0, MAX_TIMESTAMP);
      let upTo = clampInt(src.upTo, 0, 0, maxLvl);
      let upgrading = src.upgrading === true && lvl > 0 && upTo > lvl;
      if (upgrading && upTo !== lvl + 1) {
        // Улучшение возможно только на следующий уровень.
        if (lvl + 1 <= maxLvl) upTo = lvl + 1; else upgrading = false;
      }
      if (!upgrading) {
        h.upgrading = false;
        h.upTo = 0;
        h.upEnd = 0;
        h.upTime = 0;
      } else {
        const upEnd = clampNum(src.upEnd, 0, 0, MAX_TIMESTAMP);
        if (!upEnd) {
          h.upgrading = false;
          h.upTo = 0;
          h.upEnd = 0;
          h.upTime = 0;
        } else {
          h.upgrading = true;
          h.upTo = upTo;
          h.upEnd = upEnd;
          h.upTime = clampNum(src.upTime, 0, 0, MAX_TIMESTAMP);
        }
      }
      out[id] = h;
    }
    return out;
  }
  Schema.normalizeHeroes = normalizeHeroes;

  const BAD_KEYS = { __proto__: true, constructor: true, prototype: true };

  /* Легаси-id внутренних ассетов до релиза 20261217-4: старые сейвы
     мигрируют при загрузке, чтобы прогресс игроков не потерялся. */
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
  const LEGACY_KEY_RE = new RegExp(
    '(^|[^a-z0-9])(' + Object.keys(LEGACY_IDS).sort((a, b) => b.length - a.length).join('|') + ')(?![a-z0-9])',
    'g'
  );
  function mapLegacyKey(key) {
    if (typeof key !== 'string' || !key) return key;
    LEGACY_KEY_RE.lastIndex = 0;
    return key.replace(LEGACY_KEY_RE, function (_m, pre, id) {
      return pre + (LEGACY_IDS[id] || id);
    });
  }
  function remapLegacyKeys(obj, maxEntries) {
    if (!isObj(obj)) return obj;
    const out = {};
    let n = 0;
    for (const k in obj) {
      if (!hasOwn(obj, k) || isBadKey(k)) continue;
      const nk = mapLegacyKey(k);
      if (!safeKey(nk) || isBadKey(nk)) continue;
      if (n >= (maxEntries || 10000)) break;
      if (!hasOwn(out, nk)) out[nk] = obj[k];
      n++;
    }
    return out;
  }
  Schema.LEGACY_IDS = LEGACY_IDS;
  Schema.migrateLegacyIds = function (g) {
    if (!isObj(g)) return g;
    if (Array.isArray(g.buildings)) {
      for (const b of g.buildings) {
        if (isObj(b) && typeof b.type === 'string' && hasOwn(LEGACY_IDS, b.type)) {
          b.type = LEGACY_IDS[b.type];
        }
      }
    }
    if (isObj(g.army)) g.army = remapLegacyKeys(g.army, 2000);
    if (typeof g.avatar === 'string') {
      const oldHeroAvatar = {
        'unit:king': 'unit:strazh',
        'unit:queen': 'unit:ohotnica',
        'unit:prince': 'unit:klinok'
      };
      if (hasOwn(oldHeroAvatar, g.avatar)) g.avatar = oldHeroAvatar[g.avatar];
    }
    if (Array.isArray(g.training)) {
      for (const t of g.training) {
        if (isObj(t) && typeof t.unitId === 'string' && hasOwn(LEGACY_IDS, t.unitId)) {
          t.unitId = LEGACY_IDS[t.unitId];
        }
      }
    }
    if (isObj(g.research) && isObj(g.research.levels)) {
      g.research.levels = remapLegacyKeys(g.research.levels, 2000);
    }
    if (Array.isArray(g.presets)) {
      for (const p of g.presets) {
        if (isObj(p) && isObj(p.army)) p.army = remapLegacyKeys(p.army, 2000);
      }
    }
    if (isObj(g.achievements)) g.achievements = remapLegacyKeys(g.achievements, 5000);
    if (isObj(g.rewardLedger)) g.rewardLedger = remapLegacyKeys(g.rewardLedger, 10000);
    if (isObj(g.xpAwards)) g.xpAwards = remapLegacyKeys(g.xpAwards, 10000);
    if (isObj(g.quests) && isObj(g.quests.claimed)) {
      g.quests.claimed = remapLegacyKeys(g.quests.claimed, 5000);
    }
    return g;
  };

  function isObj(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function safeKey(key) {
    return typeof key === 'string' && key.length > 0 && key.length <= 128 &&
      !BAD_KEYS[key];
  }

  function isBadKey(key) {
    return key === '__proto__' || key === 'constructor' || key === 'prototype';
  }

  /* Глубокий клон простых JSON-значений (без потери NaN до нормализации). */
  function cloneValue(v, seen) {
    if (v === null || typeof v !== 'object') return v;
    const map = seen || new Map();
    if (map.has(v)) return map.get(v);
    if (Array.isArray(v)) {
      const arr = [];
      map.set(v, arr);
      for (let i = 0; i < v.length; i++) arr.push(cloneValue(v[i], map));
      return arr;
    }
    const out = {};
    map.set(v, out);
    for (const k in v) {
      if (!hasOwn(v, k) || isBadKey(k)) continue;
      out[k] = cloneValue(v[k], map);
    }
    return out;
  }

  function toNumber(v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && v.trim() !== '') return Number(v);
    return NaN;
  }

  function clampNum(v, def, min, max) {
    const n = toNumber(v);
    if (!Number.isFinite(n)) return def;
    const lo = min == null ? -Infinity : min;
    const hi = max == null ? Infinity : max;
    return Math.max(lo, Math.min(hi, n));
  }

  function clampInt(v, def, min, max, round) {
    const n = toNumber(v);
    if (!Number.isFinite(n)) return def;
    const r = round === 'round' ? Math.round(n) : Math.floor(n);
    const lo = min == null ? -Infinity : min;
    const hi = max == null ? Infinity : max;
    return Math.max(lo, Math.min(hi, r));
  }

  function clampTimestamp(v) {
    return clampNum(v, 0, 0, MAX_TIMESTAMP);
  }

  function versionOf() {
    const c = root.Sky && root.Sky.Config && root.Sky.Config.VERSION;
    const n = Number(c);
    return Number.isFinite(n) ? n : (c == null ? 1 : c);
  }

  function versionOk(v) {
    if (v == null) return false;
    const cur = versionOf();
    const n = Number(v);
    const cn = Number(cur);
    if (Number.isFinite(n) && Number.isFinite(cn)) return n === cn;
    return String(v) === String(cur);
  }
  Schema.versionOk = versionOk;

  /* Имя по умолчанию для нового игрока: «Игрок» + 10 случайных цифр.
     Если js/core/names.js подключён — используем его генератор. */
  function defaultPlayerName() {
    const N = root.Sky && root.Sky.Names;
    if (N && typeof N.randomPlayerName === 'function') return N.randomPlayerName();
    let out = 'Игрок' + String(1 + Math.floor(Math.random() * 9));
    for (let i = 0; i < 9; i++) out += String(Math.floor(Math.random() * 10));
    return out;
  }
  Schema.defaultPlayerName = defaultPlayerName;

  function newPlayerId() {
    try {
      const c = (typeof crypto !== 'undefined' && crypto) ? crypto : null;
      if (c && typeof c.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        c.getRandomValues(bytes);
        let out = '';
        for (let i = 0; i < bytes.length; i++) {
          out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
        }
        return out;
      }
    } catch (e) { /* fallback ниже */ }
    let out = '';
    for (let i = 0; i < 32; i++) out += '0123456789abcdef'[Math.floor(Math.random() * 16)];
    return out;
  }

  function pveMaxId() {
    const D = root.Sky && root.Sky.PveData;
    if (D) {
      if (Array.isArray(D.list) && D.list.length > 0) return D.list.length;
      if (D.levels && typeof D.levels === 'object') {
        let max = 0;
        for (const k in D.levels) {
          if (!hasOwn(D.levels, k)) continue;
          const id = Number(k);
          if (Number.isFinite(id) && Math.round(id) === id && id > max) max = id;
        }
        if (max > 0) return max;
      }
    }
    return 50;
  }
  Schema.pveMaxId = pveMaxId;

  function normalizePve(raw) {
    const p = isObj(raw) ? cloneValue(raw) : {};
    const maxId = pveMaxId();

    function normMap(src, lo, hi, round) {
      const out = {};
      if (!isObj(src)) return out;
      for (const k in src) {
        if (!hasOwn(src, k)) continue;
        const id = Number(k);
        if (!Number.isFinite(id) || Math.round(id) !== id || id < 1 || id > maxId) continue;
        const v = clampInt(src[k], 0, lo, hi, round ? 'round' : 'floor');
        if (v > 0) out[id] = v;
      }
      return out;
    }
    function normFlags(src) {
      const out = {};
      if (!isObj(src)) return out;
      for (const k in src) {
        if (!hasOwn(src, k)) continue;
        const id = Number(k);
        if (!Number.isFinite(id) || Math.round(id) !== id || id < 1 || id > maxId) continue;
        if (src[k]) out[id] = true;
      }
      return out;
    }

    p.stars = normMap(p.stars, 0, 3);
    p.best = normMap(p.best, 0, 100);
    p.gemStars = normMap(p.gemStars, 0, 3);
    p.rewarded = normFlags(p.rewarded);
    p.firstGems = normFlags(p.firstGems);

    if (p.current != null) {
      const parsed = toNumber(p.current);
      if (Number.isFinite(parsed) && Math.round(parsed) >= 1 && Math.round(parsed) <= maxId) {
        p.current = Math.round(parsed);
      } else {
        delete p.current;
      }
    }
    if (p.last != null) {
      const parsed = toNumber(p.last);
      if (Number.isFinite(parsed) && Math.round(parsed) >= 1 && Math.round(parsed) <= maxId) {
        p.last = Math.round(parsed);
      } else {
        delete p.last;
      }
    }
    if (p.fromMap != null) p.fromMap = !!p.fromMap;
    if (p.seenMap != null) p.seenMap = !!p.seenMap;

    const pr = p.pendingReward;
    if (isObj(pr)) {
      const pend = {
        gold: clampInt(pr.gold, 0, 0, MAX_PENDING),
        elixir: clampInt(pr.elixir, 0, 0, MAX_PENDING),
        gems: clampInt(pr.gems, 0, 0, 1e9)
      };
      if (pend.gold > 0 || pend.elixir > 0 || pend.gems > 0) p.pendingReward = pend;
      else delete p.pendingReward;
    } else {
      delete p.pendingReward;
    }
    return p;
  }
  Schema.normalizePve = normalizePve;

  function normalizeBuilding(raw) {
    if (!isObj(raw)) return null;
    const b = cloneValue(raw);
    if (typeof b.type !== 'string' || !b.type.trim()) return null;
    b.type = b.type.trim();
    b.uid = clampInt(b.uid, 0, 0, 1e9);
    b.x = clampInt(b.x, 0, -1000, 10000);
    b.y = clampInt(b.y, 0, -1000, 10000);
    b.level = clampInt(b.level, 0, 0, 1000);
    // Зал героев строго одноуровневый: старые сейвы с улучшенным Залом
    // (ур. 2–4) откатываем к 1 уровню и снимаем незавершённое улучшение.
    if (b.type === 'heroes_hall' || b.type === 'hero_hall') {
      if (b.level > 1) {
        b.level = 1;
        b.upTo = null;
        b.upEnd = null;
        b.upTime = 0;
      } else if (b.level === 1 && b.upTo != null && b.upTo > 1) {
        b.upTo = null;
        b.upEnd = null;
        b.upTime = 0;
      }
    }
    if (b.upTo != null) {
      const upTo = clampInt(b.upTo, 0, 0, 1000);
      b.upTo = upTo > 0 ? upTo : null;
    } else {
      b.upTo = null;
    }
    b.upEnd = (b.upEnd == null) ? null : clampNum(b.upEnd, 0, 0, MAX_TIMESTAMP);
    b.upTime = clampNum(b.upTime, 0, 0, MAX_TIMESTAMP);
    b.lastCollect = clampNum(b.lastCollect, 0, 0, MAX_TIMESTAMP);
    b.stored = clampNum(b.stored, 0, 0, MAX_PENDING);
    return b;
  }

  function normalizeObstacle(raw) {
    if (!isObj(raw)) return null;
    if (typeof raw.kind !== 'string' || !raw.kind) return null;
    const o = cloneValue(raw);
    o.uid = clampInt(o.uid, 0, 0, 1e9);
    o.kind = o.kind.slice(0, 32);
    o.x = clampInt(o.x, 0, -1000, 10000);
    o.y = clampInt(o.y, 0, -1000, 10000);
    o.end = (o.end == null) ? null : clampNum(o.end, 0, 0, MAX_TIMESTAMP);
    return o;
  }

  function normalizePresets(raw) {
    const out = [null, null, null];
    if (!Array.isArray(raw)) return out;
    for (let i = 0; i < 3; i++) {
      const p = raw[i];
      if (!isObj(p) || !isObj(p.army)) continue;
      const army = {};
      for (const id in p.army) {
        if (!hasOwn(p.army, id) || !safeKey(id)) continue;
        const n = clampInt(p.army[id], 0, 0, 999);
        if (n > 0) army[id] = n;
      }
      if (!Object.keys(army).length) continue;
      let name = (typeof p.name === 'string' && p.name.trim())
        ? p.name.trim() : ('Рецепт ' + (i + 1));
      out[i] = { name: name.slice(0, 24), army: army };
    }
    return out;
  }

  function normalizeDailySlot(raw) {
    if (!isObj(raw)) return null;
    return {
      progress: clampInt(raw.progress, 0, 0, 1e9),
      claimed: !!raw.claimed,
      base: clampNum(raw.base, 0, 0, 1e9)
    };
  }

  function normalizeDailyBag(raw) {
    const out = {};
    if (!isObj(raw)) return out;
    for (const id in raw) {
      if (!hasOwn(raw, id) || !safeKey(id)) continue;
      const slot = normalizeDailySlot(raw[id]);
      if (slot) out[id] = slot;
    }
    return out;
  }

  function normalizeDaily(raw) {
    const d = isObj(raw) ? cloneValue(raw)
      : { day: '', week: '', tasks: {}, weekly: {} };
    d.day = (typeof d.day === 'string') ? d.day.slice(0, 32) : '';
    d.week = (typeof d.week === 'string') ? d.week.slice(0, 32) : '';
    d.tasks = normalizeDailyBag(d.tasks);
    d.weekly = normalizeDailyBag(d.weekly);
    return d;
  }

  function normalizeDailyOrder(raw) {
    const o = isObj(raw) ? cloneValue(raw)
      : { day: '', id: null, base: 0, claimed: false };
    o.day = (typeof o.day === 'string') ? o.day.slice(0, 32) : '';
    o.id = (typeof o.id === 'string' && o.id) ? o.id.slice(0, 64) : null;
    o.base = clampNum(o.base, 0, 0, 1e9);
    o.claimed = !!o.claimed;
    return o;
  }

  function normalizeReward(raw) {
    const out = { gems: 0, gold: 0, elixir: 0, dark: 0, xp: 0 };
    if (!isObj(raw)) return out;
    out.gems = clampInt(raw.gems, 0, 0, 1e9);
    out.gold = clampInt(raw.gold, 0, 0, MAX_PENDING);
    out.elixir = clampInt(raw.elixir, 0, 0, MAX_PENDING);
    out.dark = clampInt(raw.dark, 0, 0, MAX_PENDING);
    out.xp = clampInt(raw.xp, 0, 0, MAX_XP);
    return out;
  }

  function normalizeMapNumbers(raw, maxEntries) {
    const out = {};
    if (!isObj(raw)) return out;
    let n = 0;
    for (const k in raw) {
      if (!hasOwn(raw, k) || !safeKey(k)) continue;
      if (!raw[k]) continue;
      if (maxEntries && n >= maxEntries) break;
      const v = toNumber(raw[k]);
      if (Number.isFinite(v) && v >= 0) out[k] = v;
      else out[k] = 1;
      n++;
    }
    return out;
  }

  function normalizeRewardLedger(raw) {
    const out = {};
    if (!isObj(raw)) return out;
    let n = 0;
    for (const k in raw) {
      if (!hasOwn(raw, k) || !safeKey(k)) continue;
      if (n >= 5000) break;
      const v = raw[k];
      if (!v) continue;
      if (isObj(v)) {
        const entry = {
          at: clampNum(v.at, 0, 0, MAX_TIMESTAMP),
          reward: normalizeReward(v.reward)
        };
        if (typeof v.meta === 'string') {
          entry.meta = v.meta.slice(0, 200);
        } else if (isObj(v.meta)) {
          const meta = {};
          for (const mk in v.meta) {
            if (!hasOwn(v.meta, mk) || !safeKey(mk) || mk === 'silent') continue;
            const mv = v.meta[mk];
            if (mv == null) continue;
            if (typeof mv === 'string') meta[mk] = mv.slice(0, 200);
            else if (typeof mv === 'number' || typeof mv === 'boolean') meta[mk] = mv;
          }
          if (Object.keys(meta).length) entry.meta = meta;
        }
        out[k] = entry;
      } else {
        out[k] = { at: clampNum(v, 0, 0, MAX_TIMESTAMP), reward: normalizeReward(null) };
      }
      n++;
    }
    return out;
  }

  function normalizeSettings(raw) {
    const s = isObj(raw) ? cloneValue(raw) : {};
    const out = Object.assign({}, SETTINGS_DEFAULTS);
    for (const k in s) {
      if (!hasOwn(s, k) || isBadKey(k)) continue;
      out[k] = s[k];
    }
    out.sound = (typeof s.sound === 'boolean') ? s.sound : SETTINGS_DEFAULTS.sound;
    out.music = (typeof s.music === 'boolean') ? s.music : SETTINGS_DEFAULTS.music;
    out.quality = (typeof s.quality === 'string' && s.quality)
      ? s.quality : SETTINGS_DEFAULTS.quality;
    out.sfxVolume = clampNum(s.sfxVolume, SETTINGS_DEFAULTS.sfxVolume, 0, 1);
    out.musicVolume = clampNum(s.musicVolume, SETTINGS_DEFAULTS.musicVolume, 0, 1);
    out.ambientVolume = clampNum(s.ambientVolume, SETTINGS_DEFAULTS.ambientVolume, 0, 1);
    return out;
  }

  function normalizeStats(raw) {
    const out = {};
    for (const k in STAT_DEFAULTS) out[k] = STAT_DEFAULTS[k];
    if (!isObj(raw)) return out;
    for (const k in raw) {
      if (!hasOwn(raw, k) || !safeKey(k)) continue;
      const n = toNumber(raw[k]);
      if (!Number.isFinite(n) || n < 0) continue;
      out[k] = Math.floor(Math.min(1e15, n));
    }
    return out;
  }

  function normalizeGemOrders(raw) {
    const out = {};
    if (!isObj(raw)) return out;
    let n = 0;
    for (const k in raw) {
      if (!hasOwn(raw, k) || !safeKey(k)) continue;
      if (n >= 5000) break;
      const v = raw[k];
      const num = toNumber(v);
      if (Number.isFinite(num) && num >= 0) out[k] = num;
      else if (v === true) out[k] = 1;
      n++;
    }
    return out;
  }

  function normalizeAttackLog(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const item of raw.slice(0, 30)) {
      if (!isObj(item)) continue;
      const e = cloneValue(item);
      if (e.type !== 'pvp' && e.type !== 'pve') {
        e.type = (Number(e.trophies) || 0) !== 0 ? 'pvp' : 'pve';
      }
      const loot = isObj(e.loot) ? e.loot : {};
      e.loot = {
        gold: clampNum(loot.gold, 0, 0, MAX_PENDING),
        elixir: clampNum(loot.elixir, 0, 0, MAX_PENDING),
        dark: clampNum(loot.dark, 0, 0, MAX_PENDING)
      };
      /* Additive-поле для «Снежка»: непрозрачный токен недавнего соперника. */
      if (e.opponentToken != null) {
        if (typeof e.opponentToken === 'string' && e.opponentToken &&
            e.opponentToken.length <= 512) {
          e.opponentToken = e.opponentToken.slice(0, 512);
        } else {
          delete e.opponentToken;
        }
      }
      out.push(e);
    }
    return out;
  }

  function normalizeDefenseLog(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const item of raw) {
      if (!isObj(item) || item.real !== true) continue;
      const e = cloneValue(item);
      if (typeof e.seen !== 'boolean') e.seen = true;
      out.push(e);
      if (out.length >= 20) break;
    }
    return out;
  }

  function normalizePause(raw) {
    if (!isObj(raw)) return null;
    const until = clampNum(raw.until, 0, 0, MAX_TIMESTAMP);
    if (!(until > 0)) return null;
    const since = clampNum(raw.since, 0, 0, MAX_TIMESTAMP);
    return {
      since: since,
      until: Math.max(since, until),
      type: (typeof raw.type === 'string' && raw.type) ? raw.type.slice(0, 64) : 'any'
    };
  }

  function normalizeLoot(raw) {
    if (!isObj(raw)) return null;
    const out = {
      gold: clampInt(raw.gold, 0, 0, MAX_PENDING),
      elixir: clampInt(raw.elixir, 0, 0, MAX_PENDING),
      dark: clampInt(raw.dark, 0, 0, MAX_PENDING)
    };
    if (!out.gold && !out.elixir && !out.dark) return null;
    return out;
  }

  function normalizeOfflineSummary(raw) {
    if (!isObj(raw)) return null;
    const out = {
      at: clampNum(raw.at, 0, 0, MAX_TIMESTAMP),
      ms: clampNum(raw.ms, 0, 0, MAX_TIMESTAMP),
      gold: clampNum(raw.gold, 0, 0, MAX_PENDING),
      elixir: clampNum(raw.elixir, 0, 0, MAX_PENDING),
      dark: clampNum(raw.dark, 0, 0, MAX_PENDING),
      buildings: clampInt(raw.buildings, 0, 0, 1e6),
      troops: clampInt(raw.troops, 0, 0, 1e9),
      raids: clampInt(raw.raids, 0, 0, 1e6)
    };
    const total = out.gold + out.elixir + out.dark +
      out.buildings + out.troops + out.raids;
    return total > 0 ? out : null;
  }

  /* Косметические титулы/оформление: объект строк (ключ → id/название),
     не больше 100 записей и 200 символов на значение. */
  function normalizeCosmetics(raw) {
    const out = {};
    if (!isObj(raw)) return out;
    let n = 0;
    for (const k in raw) {
      if (!hasOwn(raw, k) || !safeKey(k) || isBadKey(k)) continue;
      if (n >= 100) break;
      const v = raw[k];
      if (typeof v !== 'string') continue;
      out[k] = v.slice(0, 200);
      n++;
    }
    return out;
  }

  /* Additive-поле события «Зимний караван / Снежные маяки» (ny2026):
     снимок базовой статистики, extraPoints (резерв под сугробы/босса),
     shared/intro. Зеркалит server/events.js. */
  const EVENT_BASE_KEYS = ['attacks', 'wins', 'pvpWins', 'pveStars', 'pve3', 'buildLevels', 'tasks'];
  const EVENT_DRIFTS_PER_DAY = 3;
  const EVENT_COORD_MAX = 200;
  const EVENT_DRIFTS_TOTAL_MAX = 120;
  function normalizeEventDrifts(raw) {
    const out = { day: '', cells: [], cleared: [], total: 0 };
    if (!isObj(raw)) return out;
    if (typeof raw.day === 'string' && (raw.day === '' || /^\d{4}-\d{2}-\d{2}$/.test(raw.day))) {
      out.day = raw.day.slice(0, 10);
    }
    if (Array.isArray(raw.cells)) {
      const seen = {};
      for (const c of raw.cells) {
        if (out.cells.length >= EVENT_DRIFTS_PER_DAY) break;
        if (!Array.isArray(c) || c.length !== 2) continue;
        const x = Number(c[0]);
        const y = Number(c[1]);
        if (!Number.isFinite(x) || !Number.isFinite(y) ||
            Math.floor(x) !== x || Math.floor(y) !== y ||
            x < 0 || y < 0 || x > EVENT_COORD_MAX || y > EVENT_COORD_MAX) continue;
        const key = x + ',' + y;
        if (hasOwn(seen, key)) continue;
        seen[key] = true;
        out.cells.push([x, y]);
      }
    }
    if (Array.isArray(raw.cleared)) {
      const seen = {};
      for (const v of raw.cleared) {
        if (out.cleared.length >= EVENT_DRIFTS_PER_DAY) break;
        const n = Number(v);
        if (!Number.isFinite(n) || Math.floor(n) !== n || n < 0 || n >= EVENT_DRIFTS_PER_DAY) continue;
        if (hasOwn(seen, n)) continue;
        seen[n] = true;
        out.cleared.push(n);
      }
      out.cleared.sort(function (a, b) { return a - b; });
    }
    out.total = clampInt(raw.total, 0, 0, EVENT_DRIFTS_TOTAL_MAX);
    return out;
  }
  function normalizeEventBoss(raw) {
    const out = { stars: 0, best: 0, attempts: 0, last: 0 };
    if (!isObj(raw)) return out;
    out.stars = clampInt(raw.stars, 0, 0, 3);
    out.best = clampInt(raw.best, 0, 0, 100);
    out.attempts = clampInt(raw.attempts, 0, 0, 100000);
    out.last = clampInt(raw.last, 0, 0, MAX_TIMESTAMP);
    return out;
  }
  Schema.normalizeEventDrifts = normalizeEventDrifts;
  Schema.normalizeEventBoss = normalizeEventBoss;

  function normalizeEventNy26(raw) {
    if (!isObj(raw)) return null;
    if (!isObj(raw.base)) return null;
    const base = {};
    for (const k of EVENT_BASE_KEYS) {
      if (!hasOwn(raw.base, k)) return null;
      const v = raw.base[k];
      if (typeof v !== 'number' || !Number.isFinite(v) ||
          Math.floor(v) !== v || v < 0 || v > 1e9) return null;
      base[k] = v;
    }
    return {
      v: 1,
      at: clampTimestamp(raw.at),
      base: base,
      extraPoints: clampInt(raw.extraPoints, 0, 0, 400),
      shared: raw.shared === true,
      intro: raw.intro === true,
      drifts: normalizeEventDrifts(raw.drifts),
      boss: normalizeEventBoss(raw.boss)
    };
  }
  Schema.normalizeEventNy26 = normalizeEventNy26;

  function problemEventDrifts(raw) {
    if (raw == null) return '';
    if (!isObj(raw)) return 'bad_event';
    if (raw.day != null) {
      if (typeof raw.day !== 'string' || raw.day.length > 10 ||
          (raw.day !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(raw.day))) return 'bad_event';
    }
    if (raw.cells != null) {
      if (!Array.isArray(raw.cells) || raw.cells.length > EVENT_DRIFTS_PER_DAY) return 'bad_event';
      const seen = {};
      for (const c of raw.cells) {
        if (!Array.isArray(c) || c.length !== 2) return 'bad_event';
        if (typeof c[0] !== 'number' || typeof c[1] !== 'number' ||
            !Number.isFinite(c[0]) || !Number.isFinite(c[1]) ||
            Math.floor(c[0]) !== c[0] || Math.floor(c[1]) !== c[1] ||
            c[0] < 0 || c[1] < 0 || c[0] > EVENT_COORD_MAX || c[1] > EVENT_COORD_MAX) {
          return 'bad_event';
        }
        const key = c[0] + ',' + c[1];
        if (hasOwn(seen, key)) return 'bad_event';
        seen[key] = true;
      }
    }
    if (raw.cleared != null) {
      if (!Array.isArray(raw.cleared) || raw.cleared.length > EVENT_DRIFTS_PER_DAY) return 'bad_event';
      const seen = {};
      for (const v of raw.cleared) {
        if (typeof v !== 'number' || !Number.isFinite(v) ||
            Math.floor(v) !== v || v < 0 || v >= EVENT_DRIFTS_PER_DAY) return 'bad_event';
        if (hasOwn(seen, v)) return 'bad_event';
        seen[v] = true;
      }
    }
    if (raw.total != null) {
      if (typeof raw.total !== 'number' || !Number.isFinite(raw.total) ||
          Math.floor(raw.total) !== raw.total || raw.total < 0 ||
          raw.total > EVENT_DRIFTS_TOTAL_MAX) {
        return 'bad_event';
      }
    }
    return '';
  }

  function problemEventBoss(raw) {
    if (raw == null) return '';
    if (!isObj(raw)) return 'bad_event';
    const checks = [
      ['stars', 0, 3], ['best', 0, 100], ['attempts', 0, 100000], ['last', 0, MAX_TIMESTAMP]
    ];
    for (const c of checks) {
      const key = c[0];
      if (raw[key] == null) continue;
      const v = raw[key];
      if (typeof v !== 'number' || !Number.isFinite(v) ||
          Math.floor(v) !== v || v < c[1] || v > c[2]) {
        return 'bad_event';
      }
    }
    return '';
  }

  function problemEventNy26(raw) {
    if (raw == null) return '';
    if (!isObj(raw)) return 'bad_event';
    if (!isObj(raw.base)) return 'bad_event';
    for (const k of EVENT_BASE_KEYS) {
      if (!hasOwn(raw.base, k)) return 'bad_event';
      const v = raw.base[k];
      if (typeof v !== 'number' || !Number.isFinite(v) ||
          Math.floor(v) !== v || v < 0 || v > 1e9) return 'bad_event';
    }
    if (raw.extraPoints != null) {
      const v = raw.extraPoints;
      if (typeof v !== 'number' || !Number.isFinite(v) ||
          Math.floor(v) !== v || v < 0 || v > 400) return 'bad_event';
    }
    if (raw.at != null) {
      const a = raw.at;
      if (typeof a !== 'number' || !Number.isFinite(a) ||
          Math.floor(a) !== a || a < 0 || a > MAX_TIMESTAMP) return 'bad_event';
    }
    if (raw.shared != null && typeof raw.shared !== 'boolean') return 'bad_event';
    if (raw.intro != null && typeof raw.intro !== 'boolean') return 'bad_event';
    if (raw.drifts != null) {
      const dp = problemEventDrifts(raw.drifts);
      if (dp) return dp;
    }
    if (raw.boss != null) {
      const bp = problemEventBoss(raw.boss);
      if (bp) return bp;
    }
    return '';
  }

  /* Декоративная новогодняя ёлка: additive-поле holidayTree = {x,y}
     (целые координаты клетки 0..GRID-1). Отсутствие поля — ёлка на
     стандартном месте у Цитадели. */
  const HOLIDAY_TREE_MAX = 43;
  function normalizeHolidayTree(raw) {
    if (!isObj(raw)) return null;
    const x = raw.x, y = raw.y;
    if (typeof x !== 'number' || typeof y !== 'number' ||
        !Number.isFinite(x) || !Number.isFinite(y) ||
        Math.floor(x) !== x || Math.floor(y) !== y ||
        x < 0 || y < 0 || x > HOLIDAY_TREE_MAX || y > HOLIDAY_TREE_MAX) return null;
    return { x: x, y: y };
  }
  function problemHolidayTree(raw) {
    if (raw == null) return '';
    if (!isObj(raw)) return 'bad_holiday_tree';
    const x = raw.x, y = raw.y;
    if (typeof x !== 'number' || typeof y !== 'number' ||
        !Number.isFinite(x) || !Number.isFinite(y) ||
        Math.floor(x) !== x || Math.floor(y) !== y ||
        x < 0 || y < 0 || x > HOLIDAY_TREE_MAX || y > HOLIDAY_TREE_MAX) {
      return 'bad_holiday_tree';
    }
    return '';
  }
  Schema.normalizeHolidayTree = normalizeHolidayTree;
  Schema.problemHolidayTree = problemHolidayTree;

  function normalizeGemShop(raw) {
    const s = isObj(raw) ? cloneValue(raw) : {};
    const adAt = isObj(s.adAt) ? s.adAt : {};
    s.adAt = {
      small: clampNum(adAt.small, 0, 0, MAX_TIMESTAMP),
      big: clampNum(adAt.big, 0, 0, MAX_TIMESTAMP)
    };
    return s;
  }

  /* Additive-поля удержания: серия подарка дня, возврат, первая неделя.
     Неизвестные поля не ломают старые сейвы; при наличии — строгая форма
     (зеркало server/retention.js). */
  function dateOrEmpty(v) {
    const s = typeof v === 'string' ? v : '';
    if (!s) return '';
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.slice(0, 10) : '';
  }

  function validDateOrEmpty(v) {
    if (typeof v !== 'string') return false;
    if (v === '') return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const t = Date.parse(v + 'T00:00:00+03:00');
    if (!Number.isFinite(t)) return false;
    return new Date(t + 3 * 3600 * 1000).toISOString().slice(0, 10) === v;
  }

  function normalizeGiftStreak(raw) {
    if (!isObj(raw)) return null;
    return {
      v: 1,
      lastDay: validDateOrEmpty(raw.lastDay) ? raw.lastDay : '',
      day: clampInt(raw.day, 0, 0, 7),
      freezeAvailable: typeof raw.freezeAvailable === 'boolean' ? raw.freezeAvailable : true
    };
  }
  Schema.normalizeGiftStreak = normalizeGiftStreak;

  /* Новый ежедневный приз входа: { v:1, lastDay:'YYYY-MM-DD'|'', day:0..7 }.
     Старое поле giftStreak v1 остаётся для совместимости старых сейвов. */
  function normalizeDailyPrize(raw) {
    if (!isObj(raw)) return null;
    return {
      v: 1,
      lastDay: validDateOrEmpty(raw.lastDay) ? raw.lastDay : '',
      day: clampInt(raw.day, 0, 0, 7)
    };
  }
  Schema.normalizeDailyPrize = normalizeDailyPrize;

  function normalizeReturnGift(raw) {
    if (!isObj(raw)) return null;
    const src = isObj(raw.base) ? raw.base : {};
    return {
      v: 1,
      active: raw.active === true,
      day: dateOrEmpty(raw.day),
      lastClaimAt: clampTimestamp(raw.lastClaimAt),
      serverActiveAt: clampTimestamp(raw.serverActiveAt),
      base: {
        collected: clampInt(src.collected, 0, 0, 1e9),
        troopsTrained: clampInt(src.troopsTrained, 0, 0, 1e9),
        wins: clampInt(src.wins, 0, 0, 1e9)
      }
    };
  }
  Schema.normalizeReturnGift = normalizeReturnGift;

  function normalizeOnboard(raw) {
    if (!isObj(raw)) return null;
    const src = isObj(raw.base) ? raw.base : {};
    return {
      v: 1,
      step: clampInt(raw.step, 0, 0, 7),
      startedAt: clampTimestamp(raw.startedAt),
      completedAt: clampTimestamp(raw.completedAt),
      introShown: raw.introShown === true,
      base: {
        collected: clampInt(src.collected, 0, 0, 1e9),
        troopsTrained: clampInt(src.troopsTrained, 0, 0, 1e9),
        attacks: clampInt(src.attacks, 0, 0, 1e9),
        wins: clampInt(src.wins, 0, 0, 1e9),
        buildLevels: clampInt(src.buildLevels, 0, 0, 1e9),
        tasks: clampInt(src.tasks, 0, 0, 1e9)
      }
    };
  }
  Schema.normalizeOnboard = normalizeOnboard;

  function validDayKeyStrict(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const t = Date.parse(v + 'T00:00:00+03:00');
    if (!Number.isFinite(t)) return false;
    try { return new Date(t + 3 * 3600 * 1000).toISOString().slice(0, 10) === v; }
    catch (e) { return false; }
  }

  function problemRetention(raw) {
    if (raw.dailyPrize != null) {
      const dp = raw.dailyPrize;
      if (!isObj(dp)) return 'bad_daily_prize';
      if (dp.v != null && (typeof dp.v !== 'number' || dp.v !== 1)) return 'bad_daily_prize';
      if (dp.lastDay != null && !validDateOrEmpty(dp.lastDay)) return 'bad_daily_prize';
      if (dp.day != null &&
          (typeof dp.day !== 'number' || !Number.isFinite(dp.day) ||
           Math.floor(dp.day) !== dp.day || dp.day < 0 || dp.day > 7)) {
        return 'bad_daily_prize';
      }
    }
    if (raw.giftStreak != null) {
      const gs = raw.giftStreak;
      if (!isObj(gs)) return 'bad_gift_streak';
      if (gs.v != null && (typeof gs.v !== 'number' || gs.v !== 1)) return 'bad_gift_streak';
      if (gs.lastDay != null &&
          (typeof gs.lastDay !== 'string' || gs.lastDay.length > 10 ||
           (gs.lastDay !== '' && !validDayKeyStrict(gs.lastDay)))) {
        return 'bad_gift_streak';
      }
      if (gs.day != null &&
          (typeof gs.day !== 'number' || !Number.isFinite(gs.day) ||
           Math.floor(gs.day) !== gs.day || gs.day < 0 || gs.day > 7)) {
        return 'bad_gift_streak';
      }
      if (typeof gs.day === 'number' && gs.day > 0 &&
          (typeof gs.lastDay !== 'string' || !gs.lastDay)) return 'bad_gift_streak';
      if (gs.freezeAvailable != null && typeof gs.freezeAvailable !== 'boolean') {
        return 'bad_gift_streak';
      }
    }
    if (raw.returnGift != null) {
      const rg = raw.returnGift;
      if (!isObj(rg)) return 'bad_return_gift';
      if (rg.v != null && (typeof rg.v !== 'number' || rg.v !== 1)) return 'bad_return_gift';
      if (rg.active != null && typeof rg.active !== 'boolean') return 'bad_return_gift';
      if (rg.day != null &&
          (typeof rg.day !== 'string' || rg.day.length > 10 ||
           (rg.day !== '' && !validDayKeyStrict(rg.day)))) {
        return 'bad_return_gift';
      }
      for (const k of ['lastClaimAt', 'serverActiveAt']) {
        if (rg[k] != null && (typeof rg[k] !== 'number' || !Number.isFinite(rg[k]) ||
            rg[k] < 0 || rg[k] > MAX_TIMESTAMP)) return 'bad_return_gift';
      }
      if (rg.active === true) {
        if (typeof rg.day !== 'string' || !validDayKeyStrict(rg.day)) return 'bad_return_gift';
        if (typeof rg.lastClaimAt !== 'number' || rg.lastClaimAt <= 0) return 'bad_return_gift';
        if (!isObj(rg.base)) return 'bad_return_gift';
        for (const k of ['collected', 'troopsTrained', 'wins']) {
          if (!hasOwn(rg.base, k)) return 'bad_return_gift';
        }
      }
      if (rg.base != null) {
        if (!isObj(rg.base)) return 'bad_return_gift';
        for (const k of ['collected', 'troopsTrained', 'wins']) {
          if (rg.base[k] == null) continue;
          const v = rg.base[k];
          if (typeof v !== 'number' || !Number.isFinite(v) ||
              Math.floor(v) !== v || v < 0 || v > 1e9) {
            return 'bad_return_gift';
          }
        }
      }
    }
    if (raw.onboard != null) {
      const ob = raw.onboard;
      if (!isObj(ob)) return 'bad_onboard';
      if (ob.v != null && (typeof ob.v !== 'number' || ob.v !== 1)) return 'bad_onboard';
      if (ob.step != null && (typeof ob.step !== 'number' || !Number.isFinite(ob.step) ||
          Math.floor(ob.step) !== ob.step || ob.step < 0 || ob.step > 7)) {
        return 'bad_onboard';
      }
      for (const k of ['startedAt', 'completedAt']) {
        if (ob[k] != null && (typeof ob[k] !== 'number' || !Number.isFinite(ob[k]) ||
            ob[k] < 0 || ob[k] > MAX_TIMESTAMP)) return 'bad_onboard';
      }
      if (typeof ob.completedAt === 'number' && ob.completedAt > 0 && ob.step !== 7) {
        return 'bad_onboard';
      }
      if (ob.introShown != null && typeof ob.introShown !== 'boolean') return 'bad_onboard';
      if (ob.base != null) {
        if (!isObj(ob.base)) return 'bad_onboard';
        for (const k of ['collected', 'troopsTrained', 'attacks', 'wins', 'buildLevels', 'tasks']) {
          if (!hasOwn(ob.base, k)) return 'bad_onboard';
          const v = ob.base[k];
          if (typeof v !== 'number' || !Number.isFinite(v) ||
              Math.floor(v) !== v || v < 0 || v > 1e9) {
            return 'bad_onboard';
          }
        }
      }
    }
    return '';
  }
  Schema.problemRetention = problemRetention;

  /* Нормализация сейва: возвращает новый объект с дефолтами и клэмпами.
     Неизвестные/будущие поля сохраняются (additive-совместимость). */
  Schema.normalize = function (raw) {
    if (!isObj(raw)) return null;
    raw = cloneValue(raw);
    Schema.migrateLegacyIds(raw);
    const now = Date.now();
    const g = cloneValue(raw);

    // Версия формата: сохраняем числом текущей версии (старые могли быть строкой).
    g.v = versionOf();

    /* Имя: новый игрок получает «ИгрокXXXXXXXXXX»; старые сейвы с дефолтным
       «Вождь» без выбранного имени мигрируют на такой же случайный формат,
       кастомные имена сохраняются. После туториала предлагаем сменить имя
       один раз (namePromptDone). */
    const rawName = typeof g.name === 'string' ? g.name.trim() : '';
    const oldNameSet = typeof g.nameSet === 'boolean' ? g.nameSet : null;
    const defaultName = !rawName || (oldNameSet !== true && rawName === 'Вождь');
    g.name = defaultName ? defaultPlayerName() : rawName;
    g.nameSet = true;
    g.nameEdits = clampInt(g.nameEdits, 0, 0, 1e6);
    if (typeof raw.namePromptDone === 'boolean') {
      g.namePromptDone = raw.namePromptDone;
    } else {
      g.namePromptDone = defaultName ? false : ((Number(raw.tutorial) || 0) >= 6);
    }
    if (typeof g.avatar !== 'string') g.avatar = '';
    g.createdAt = clampNum(g.createdAt, now, 1, MAX_TIMESTAMP);
    g.lastSeen = clampNum(g.lastSeen, now, 1, MAX_TIMESTAMP);
    g.lastDaily = clampNum(g.lastDaily, 0, 0, MAX_TIMESTAMP);
    g.lastAd = clampNum(g.lastAd, 0, 0, MAX_TIMESTAMP);

    // Additive-поля рекламы/косметики/сезона: безопасные дефолты и границы.
    g.adDay = (typeof g.adDay === 'string') ? g.adDay.slice(0, 10) : '';
    g.adCount = clampInt(g.adCount, 0, 0, 50);
    g.cosmetics = normalizeCosmetics(g.cosmetics);
    g.seasonSeen = (typeof g.seasonSeen === 'string') ? g.seasonSeen.slice(0, 32) : '';
    if (raw.eventNy26 != null) {
      const ev = normalizeEventNy26(raw.eventNy26);
      if (ev) g.eventNy26 = ev;
      else delete g.eventNy26;
    } else if ('eventNy26' in g) {
      delete g.eventNy26;
    }
    if (raw.holidayTree != null) {
      const ht = normalizeHolidayTree(raw.holidayTree);
      if (ht) g.holidayTree = ht;
      else delete g.holidayTree;
    } else if ('holidayTree' in g) {
      delete g.holidayTree;
    }
    if (raw.dailyPrize != null) {
      const dp = normalizeDailyPrize(raw.dailyPrize);
      if (dp) g.dailyPrize = dp; else delete g.dailyPrize;
    } else if ('dailyPrize' in g) {
      delete g.dailyPrize;
    }
    if (raw.giftStreak != null) {
      const gs = normalizeGiftStreak(raw.giftStreak);
      if (gs) g.giftStreak = gs; else delete g.giftStreak;
    } else if ('giftStreak' in g) {
      delete g.giftStreak;
    }
    if (raw.returnGift != null) {
      const rg = normalizeReturnGift(raw.returnGift);
      if (rg) g.returnGift = rg; else delete g.returnGift;
    } else if ('returnGift' in g) {
      delete g.returnGift;
    }
    if (raw.onboard != null) {
      const ob = normalizeOnboard(raw.onboard);
      if (ob) g.onboard = ob; else delete g.onboard;
    } else if ('onboard' in g) {
      delete g.onboard;
    }

    if (typeof g.playerId !== 'string' || !/^[0-9a-f]{32}$/.test(g.playerId)) {
      g.playerId = newPlayerId();
    }

    // Ресурсы — только конечные неотрицательные числа.
    const res = isObj(g.resources) ? g.resources : {};
    g.resources = {};
    for (const k of RES_KEYS) {
      g.resources[k] = clampNum(res[k], 0, 0, MAX_RESOURCE);
    }

    g.xp = clampInt(g.xp, 0, 0, MAX_XP);
    g.xpAwards = normalizeMapNumbers(g.xpAwards, 10000);

    g.builders = clampInt(g.builders, 2, 1, 5);
    g.trophies = clampInt(g.trophies, 0, 0, MAX_TROPHIES, 'round');
    g.shieldUntil = clampTimestamp(g.shieldUntil);
    g.quietUntil = clampTimestamp(g.quietUntil);
    g.quietSkipDay = /^\d{4}-\d{2}-\d{2}$/.test(String(g.quietSkipDay || ''))
      ? String(g.quietSkipDay) : '';

    g.stats = normalizeStats(g.stats);
    g.achievements = {};
    if (isObj(raw.achievements)) {
      let n = 0;
      for (const k in raw.achievements) {
        if (!hasOwn(raw.achievements, k) || !safeKey(k)) continue;
        if (n >= 5000) break;
        const v = raw.achievements[k];
        if (!v) continue;
        const num = toNumber(v);
        g.achievements[k] = (Number.isFinite(num) && num > 0) ? num : 1;
        n++;
      }
    }

    // Квесты: {claimed:{...}} + возможные будущие поля.
    const quests = isObj(g.quests) ? g.quests : {};
    const claimed = {};
    if (isObj(quests.claimed)) {
      for (const k in quests.claimed) {
        if (!hasOwn(quests.claimed, k) || !safeKey(k)) continue;
        if (quests.claimed[k]) claimed[k] = true;
      }
    }
    quests.claimed = claimed;
    g.quests = quests;

    g.daily = normalizeDaily(raw.daily);
    g.dailyOrder = normalizeDailyOrder(raw.dailyOrder);
    g.gemShop = normalizeGemShop(raw.gemShop);

    // Здания и препятствия.
    const buildings = [];
    const obstacles = [];
    let maxUid = 0;
    if (Array.isArray(raw.buildings)) {
      for (const item of raw.buildings) {
        const b = normalizeBuilding(item);
        if (!b) continue;
        if (b.uid > maxUid) maxUid = b.uid;
        buildings.push(b);
        if (buildings.length >= 1000) break;
      }
    }
    if (Array.isArray(raw.obstacles)) {
      for (const item of raw.obstacles) {
        const o = normalizeObstacle(item);
        if (!o) continue;
        if (o.uid > maxUid) maxUid = o.uid;
        obstacles.push(o);
        if (obstacles.length >= 500) break;
      }
    }
    let nextUid = clampInt(raw.nextUid, 1, 1, 1e9);
    if (nextUid <= maxUid) nextUid = maxUid + 1;
    const usedUids = new Set();
    for (const b of buildings) {
      if (b.uid > 0 && !usedUids.has(b.uid)) usedUids.add(b.uid);
      else b.uid = 0;
    }
    for (const o of obstacles) {
      if (o.uid > 0 && !usedUids.has(o.uid)) usedUids.add(o.uid);
      else o.uid = 0;
    }
    for (const b of buildings) {
      if (!b.uid) b.uid = nextUid++;
    }
    for (const o of obstacles) {
      if (!o.uid) o.uid = nextUid++;
    }
    g.buildings = buildings;
    g.obstacles = obstacles;
    g.nextUid = nextUid;
    g.lastObstacle = clampNum(g.lastObstacle, 0, 0, MAX_TIMESTAMP);
    // Герои: убираем старых king/queen/prince и неизвестные ключи, зажимаем
    // уровни по Цитадели/порогу открытия (как State.syncHeroUnlocks).
    if (isObj(raw.heroes)) {
      let thLvl = 1;
      for (let i = 0; i < buildings.length; i++) {
        if (buildings[i] && buildings[i].type === 'citadel') thLvl = Math.max(thLvl, buildings[i].level || 1);
      }
      g.heroes = normalizeHeroes(raw.heroes, thLvl);
    } else if (g.heroes !== undefined) {
      delete g.heroes;
    }

    g.attackLog = normalizeAttackLog(raw.attackLog);
    g.defenseLog = normalizeDefenseLog(raw.defenseLog);
    g.lastRaid = clampNum(raw.lastRaid, 0, 0, MAX_TIMESTAMP);
    g.defenseStars = clampInt(raw.defenseStars, 0, 0, 1e9);
    g.raidsRepelled = clampInt(raw.raidsRepelled, 0, 0, 1e9);
    g.raidSeq = clampInt(raw.raidSeq, 0, 0, 1e9);
    g.raidPending = !!raw.raidPending;

    g.presets = normalizePresets(raw.presets);
    g.pve = normalizePve(raw.pve);
    g.gemOrders = normalizeGemOrders(raw.gemOrders);
    g.rewardLedger = normalizeRewardLedger(raw.rewardLedger);
    g.offlineSummary = normalizeOfflineSummary(raw.offlineSummary);
    g.settings = normalizeSettings(raw.settings);

    g.tutorialGold = clampNum(raw.tutorialGold, 0, 0, 1e9);
    g.trainingPause = normalizePause(raw.trainingPause);
    g.pendingBattleLoot = normalizeLoot(raw.pendingBattleLoot);
    g.lootNotice = isObj(raw.lootNotice) ? cloneValue(raw.lootNotice) : null;

    // Поля, требующие миграции в State (tutorial/research/army/heroes),
    // остаются как есть, если присутствуют; отсутствующие не выдумываем.
    return g;
  };

  /* Миграция старого сейва: копия + приведение формата + нормализация.
     Возвращает новый объект или null для не-объекта. */
  Schema.migrate = function (raw) {
    if (!isObj(raw)) return null;
    const copy = cloneValue(raw);
    // Старые версии могли прислать v строкой — normalize выставит текущую.
    if (typeof copy.v === 'string' && copy.v.trim() !== '' && Number.isFinite(Number(copy.v))) {
      copy.v = Number(copy.v);
    }
    return Schema.normalize(copy);
  };

  /* Подробная проверка загружаемости сырого сейва (до normalize).
     Возвращает код проблемы или пустую строку. */
  Schema.problem = function (raw) {
    if (!isObj(raw)) return 'bad_save';
    if (!versionOk(raw.v)) return 'bad_version';
    if (!Array.isArray(raw.buildings) || raw.buildings.length === 0) return 'bad_buildings';
    if (!isObj(raw.resources)) return 'bad_resources';
    const r = raw.resources;
    for (const k of RES_KEYS) {
      if (typeof r[k] !== 'number' || !Number.isFinite(r[k])) return 'bad_resources';
    }
    if (typeof raw.nextUid !== 'number' || !Number.isFinite(raw.nextUid) || raw.nextUid < 1) {
      return 'bad_next_uid';
    }
    let maxUid = 0;
    let hasTownHall = false;
    for (const b of raw.buildings) {
      if (!isObj(b) || typeof b.type !== 'string' || !b.type) return 'bad_buildings';
      if (typeof b.uid !== 'number' || !Number.isFinite(b.uid)) return 'bad_buildings';
      if (typeof b.x !== 'number' || !Number.isFinite(b.x)) return 'bad_buildings';
      if (typeof b.y !== 'number' || !Number.isFinite(b.y)) return 'bad_buildings';
      if (typeof b.level !== 'number' || !Number.isFinite(b.level)) return 'bad_buildings';
      if (b.uid > maxUid) maxUid = b.uid;
      if (b.type === 'citadel' || LEGACY_IDS[b.type] === 'citadel') {
        hasTownHall = true;
        if (!(b.level >= 1)) return 'bad_buildings';
      }
    }
    if (!hasTownHall) return 'missing_citadel';
    if (!(raw.nextUid > maxUid)) return 'bad_next_uid';
    if (raw.obstacles != null) {
      if (!Array.isArray(raw.obstacles)) return 'bad_obstacles';
      for (const o of raw.obstacles) {
        if (!isObj(o)) return 'bad_obstacles';
        if (typeof o.uid !== 'number' || !Number.isFinite(o.uid)) return 'bad_obstacles';
        if (typeof o.kind !== 'string') return 'bad_obstacles';
        if (typeof o.x !== 'number' || !Number.isFinite(o.x) ||
            typeof o.y !== 'number' || !Number.isFinite(o.y)) return 'bad_obstacles';
      }
    }
    if (raw.lastObstacle != null &&
        (typeof raw.lastObstacle !== 'number' || !Number.isFinite(raw.lastObstacle))) {
      return 'bad_obstacles';
    }
    if (raw.adDay != null &&
        (typeof raw.adDay !== 'string' || raw.adDay.length > 10)) {
      return 'bad_ad_day';
    }
    if (raw.adCount != null &&
        (typeof raw.adCount !== 'number' || !Number.isFinite(raw.adCount) ||
         Math.floor(raw.adCount) !== raw.adCount || raw.adCount < 0 || raw.adCount > 50)) {
      return 'bad_ad_count';
    }
    if (raw.cosmetics != null) {
      if (!isObj(raw.cosmetics)) return 'bad_cosmetics';
      let entries = 0;
      for (const k in raw.cosmetics) {
        if (!hasOwn(raw.cosmetics, k)) continue;
        if (!safeKey(k)) return 'bad_cosmetics';
        const v = raw.cosmetics[k];
        if (typeof v !== 'string' || v.length > 200) return 'bad_cosmetics';
        entries += 1;
        if (entries > 100) return 'bad_cosmetics';
      }
    }
    if (raw.seasonSeen != null &&
        (typeof raw.seasonSeen !== 'string' || raw.seasonSeen.length > 32)) {
      return 'bad_season_seen';
    }
    if (raw.eventNy26 != null) {
      const evProblem = problemEventNy26(raw.eventNy26);
      if (evProblem) return evProblem;
    }
    if (raw.holidayTree != null) {
      const treeProblem = problemHolidayTree(raw.holidayTree);
      if (treeProblem) return treeProblem;
    }
    if (Array.isArray(raw.attackLog)) {
      for (const entry of raw.attackLog) {
        if (!isObj(entry)) continue;
        if (entry.opponentToken != null &&
            (typeof entry.opponentToken !== 'string' || entry.opponentToken.length > 512)) {
          return 'bad_attack_log';
        }
      }
    }
    const retentionProblem = problemRetention(raw);
    if (retentionProblem) return retentionProblem;
    if (raw.namePromptDone != null && typeof raw.namePromptDone !== 'boolean') {
      return 'bad_name_prompt';
    }
    for (const k of ['trophies', 'xp', 'shieldUntil', 'quietUntil']) {
      if (raw[k] != null &&
          (typeof raw[k] !== 'number' || !Number.isFinite(raw[k]))) {
        return 'bad_' + k;
      }
    }
    return '';
  };

  Schema.validate = function (raw) {
    return Schema.problem(raw) === '';
  };
})();
