/* SkyNew — серверный allowlist косметики (титулы/метки/рамки).
 *
 * Только оформление профиля, без каких-либо бонусов к силе/экономике.
 * Наружу (рейтинг, разведка PvP) отдаём безопасную проекцию только из
 * этого списка и только реально полученных игроком предметов: никогда
 * не пробрасываем произвольные строки из сейва, внутренние ключи игроков
 * или лишние поля.
 *
 * Титулы (kind:'title') — только соревновательные/статусные: сезон и
 * недельный рейтинг. Событие и удержание выдают метки/рамки.
 */
'use strict';

const ITEMS = [
  // Сезонные награды (зеркало js/core/season.js).
  { id: 'title_wind', kind: 'title', title: 'Ветер перемен', source: 'season' },
  { id: 'badge_scout', kind: 'badge', title: 'Разведчик архипелага', source: 'season' },
  { id: 'frame_sky', kind: 'frame', title: 'Небесная рамка', source: 'season' },
  { id: 'title_keeper', kind: 'title', title: 'Хранитель неба', source: 'season' },
  { id: 'badge_storm', kind: 'badge', title: 'Знак бури', source: 'season' },
  { id: 'frame_storm', kind: 'frame', title: 'Рамка «Гроза морей»', source: 'season' },
  { id: 'title_storm', kind: 'title', title: 'Гроза морей', source: 'season' },
  // Зимний караван / Снежные маяки (ny2026): только метки и рамки.
  { id: 'badge_ny_snowflake', kind: 'badge', title: 'Снежинка', source: 'event' },
  { id: 'frame_ny_frost', kind: 'frame', title: 'Морозный узор', source: 'event' },
  { id: 'badge_ny_winter_guest', kind: 'badge', title: 'Зимний гость', source: 'event' },
  { id: 'badge_ny_lantern', kind: 'badge', title: 'Огонёк маяка', source: 'event' },
  { id: 'badge_ny_keeper', kind: 'badge', title: 'Хранитель зимних огней', source: 'event' },
  { id: 'frame_ny_lights', kind: 'frame', title: 'Снежные огни', source: 'event' },
  { id: 'frame_ny_legend', kind: 'frame', title: 'Легенда Зимнего каравана', source: 'event' },
  { id: 'frame_ny_caravan', kind: 'frame', title: 'Зимний караван', source: 'event' },
  { id: 'frame_ny_archipelago', kind: 'frame', title: 'Снежинки архипелага', source: 'event' },
  { id: 'badge_ny_chronicler', kind: 'badge', title: 'Летописец 2026', source: 'event' },
  { id: 'badge_ny_metel', kind: 'badge', title: 'Покоритель Метели', source: 'event' },
  // Недельный рейтинг (только косметика, без бонусов).
  { id: 'title_rating_week_storm', kind: 'title', title: 'Герой недели', source: 'rating' },
  { id: 'badge_rating_week_wind', kind: 'badge', title: 'Знамя недели', source: 'rating' },
  // Удержание: подарок возвращения (метка). Титулов за удержание нет.
  { id: 'badge_returner', kind: 'badge', title: 'Возвращенец', source: 'retention' }
];

const KINDS = ['title', 'badge', 'frame'];
const SOURCES = ['season', 'event', 'rating', 'retention'];
const BY_ID = Object.create(null);
for (const item of ITEMS) BY_ID[item.id] = item;

/* Пороги сезонного трека (зеркало TRACK в js/core/season.js). */
const SEASON_THRESHOLDS = Object.create(null);
for (const item of ITEMS) {
  if (item.source !== 'season') continue;
  SEASON_THRESHOLDS[item.id] = {
    title_wind: 20, badge_scout: 60, frame_sky: 120, title_keeper: 200,
    badge_storm: 300, frame_storm: 420, title_storm: 600
  }[item.id];
}

/* Ключ серверного/клиентского ledger → косметический предмет события.
   Ключи event:ny26:* не менялись, менялись только id косметики. */
const EVENT_LEDGER_ITEMS = {
  'event:ny26:door:7': 'badge_ny_snowflake',
  'event:ny26:door:14': 'frame_ny_frost',
  'event:ny26:door:25': 'badge_ny_winter_guest',
  'event:ny26:track:1': 'badge_ny_lantern',
  'event:ny26:track:2': 'badge_ny_keeper',
  'event:ny26:track:4': 'frame_ny_lights',
  'event:ny26:track:6': 'frame_ny_legend',
  'event:ny26:track:8': 'frame_ny_caravan',
  'event:ny26:snow:all': 'frame_ny_archipelago',
  'event:ny26:yearbook': 'badge_ny_chronicler',
  'event:ny26:boss': 'badge_ny_metel'
};

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function hasOwn(o, k) {
  return Object.prototype.hasOwnProperty.call(o, k);
}

function toCount(v, cap) {
  let n = 0;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string') n = Number(v);
  else return 0;
  if (!isFinite(n) || n <= 0) return 0;
  n = Math.floor(n);
  return Math.min(cap == null ? 1e9 : cap, n);
}

/* Очки сезонной активности — точное зеркало progressFor() из
   js/core/season.js (без обращения к клиентским модулям). */
function seasonProgress(save) {
  const g = isPlainObject(save) ? save : null;
  if (!g) return 0;
  let attacks = 0;
  let wins = 0;
  if (isPlainObject(g.stats)) {
    attacks = toCount(g.stats.attacks, 1e9);
    wins = toCount(g.stats.wins, 1e9);
  }
  let pveStars = 0;
  if (isPlainObject(g.pve)) {
    const stars = g.pve.stars;
    if (isPlainObject(stars)) {
      for (const k in stars) {
        if (!hasOwn(stars, k)) continue;
        pveStars += toCount(stars[k], 3);
      }
    } else if (Array.isArray(stars)) {
      for (let i = 0; i < stars.length; i++) pveStars += toCount(stars[i], 3);
    }
  }
  let achCount = 0;
  if (isPlainObject(g.achievements)) {
    for (const k in g.achievements) {
      if (!hasOwn(g.achievements, k)) continue;
      if (g.achievements[k]) achCount += 1;
    }
  } else if (Array.isArray(g.achievements)) {
    for (let i = 0; i < g.achievements.length; i++) {
      if (g.achievements[i]) achCount += 1;
    }
  }
  const trophies = toCount(g.trophies, 1e7);
  const buildings = Array.isArray(g.buildings) ? Math.min(500, g.buildings.length) : 0;
  const points =
    Math.min(150, attacks * 2) +
    Math.min(180, wins * 3) +
    Math.min(150, pveStars * 3) +
    Math.min(100, achCount * 5) +
    Math.min(100, Math.floor(trophies / 20)) +
    Math.min(100, buildings * 2);
  return Math.max(0, Math.floor(points));
}

function item(id) {
  if (typeof id !== 'string' || !id) return null;
  return hasOwn(BY_ID, id) ? BY_ID[id] : null;
}

function isAllowed(id, kind) {
  const it = item(id);
  if (!it) return false;
  return kind == null ? true : it.kind === kind;
}

function labelOf(id) {
  const it = item(id);
  return it ? it.title : '';
}

function ledgersOf(save, record) {
  const list = [];
  if (isPlainObject(save) && isPlainObject(save.rewardLedger)) list.push(save.rewardLedger);
  if (isPlainObject(record) && isPlainObject(record.economy) &&
      isPlainObject(record.economy.ledger)) {
    list.push(record.economy.ledger);
  }
  return list;
}

function ledgerHas(ledgers, key) {
  for (const led of ledgers) {
    if (hasOwn(led, key) && led[key]) return true;
  }
  return false;
}

function ledgerHasPrefix(ledgers, prefix) {
  for (const led of ledgers) {
    for (const k in led) {
      if (!hasOwn(led, k)) continue;
      if (k.indexOf(prefix) === 0 && led[k]) return true;
    }
  }
  return false;
}

function ledgerMetaCosmetic(entry) {
  if (!entry || typeof entry !== 'object') return '';
  const meta = isPlainObject(entry.meta) ? entry.meta : null;
  if (meta && typeof meta.cosmetic === 'string' && meta.cosmetic) return meta.cosmetic;
  if (typeof entry.cosmetic === 'string' && entry.cosmetic) return entry.cosmetic;
  return '';
}

/* Множество реально полученных предметов. Зеркало клиентского
   Sky.Cosmetics.unlocked(): сезон — по очкам активности, событие/рейтинг/
   удержание — по ключам rewardLedger (плюс серверный ledger записи, если
   передан record). Возвращает объект-множество id → true. */
function ownedSet(save, record) {
  const out = Object.create(null);
  const add = function (id) {
    if (item(id)) out[id] = true;
  };
  if (!isPlainObject(save)) return out;

  const points = seasonProgress(save);
  for (const it of ITEMS) {
    if (it.source === 'season' && typeof SEASON_THRESHOLDS[it.id] === 'number' &&
        points >= SEASON_THRESHOLDS[it.id]) {
      add(it.id);
    }
  }

  const ledgers = ledgersOf(save, record);
  for (const key in EVENT_LEDGER_ITEMS) {
    if (!hasOwn(EVENT_LEDGER_ITEMS, key)) continue;
    if (ledgerHas(ledgers, key)) add(EVENT_LEDGER_ITEMS[key]);
  }

  for (const led of ledgers) {
    for (const k in led) {
      if (!hasOwn(led, k) || !led[k]) continue;
      if (k.indexOf('rating:week:') === 0) {
        const id = ledgerMetaCosmetic(led[k]);
        const it = item(id);
        if (it && it.source === 'rating') add(id);
      } else if (k.indexOf('return:gift:') === 0) {
        add('badge_returner');
      }
    }
  }
  return out;
}

function owned(save, id, record) {
  if (typeof id !== 'string' || !item(id)) return false;
  return ownedSet(save, record)[id] === true;
}

/* Безопасная публичная проекция выбранной косметики:
   { title?: {id,title}, badge?: {id,title}, frame?: {id,title} }.
   Всё, чего нет в allowlist, что не совпало по типу или не заработано
   игроком (не подтверждено прогрессом/ledger), отбрасывается. */
function publicProjection(save, record) {
  const out = {};
  if (!isPlainObject(save) || !isPlainObject(save.cosmetics)) return out;
  const ownedIds = ownedSet(save, record);
  const src = save.cosmetics;
  for (const kind of KINDS) {
    const id = src[kind];
    if (typeof id !== 'string') continue;
    const it = item(id);
    if (!it || it.kind !== kind) continue;
    if (!ownedIds[it.id]) continue;
    out[kind] = { id: it.id, title: it.title };
  }
  return out;
}

module.exports = {
  ITEMS,
  KINDS,
  SOURCES,
  SEASON_THRESHOLDS,
  EVENT_LEDGER_ITEMS,
  BY_ID,
  ALLOWLIST: ITEMS.map(function (x) { return x.id; }),
  item,
  isAllowed,
  labelOf,
  seasonProgress,
  ownedSet,
  owned,
  publicProjection
};
