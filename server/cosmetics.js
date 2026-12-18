/* SkyNew — серверный allowlist косметики (титулы/метки/рамки).
 *
 * Только оформление профиля, без каких-либо бонусов к силе/экономике.
 * Наружу (рейтинг, разведка PvP) отдаём безопасную проекцию только из
 * этого списка: никогда не пробрасываем произвольные строки из сейва,
 * внутренние ключи игроков или лишние поля.
 */
'use strict';

const ITEMS = [
  // Сезонные награды (зеркало js/core/season.js).
  { id: 'title_wind', kind: 'title', title: 'Ветер перемен' },
  { id: 'badge_scout', kind: 'badge', title: 'Разведчик архипелага' },
  { id: 'frame_sky', kind: 'frame', title: 'Небесная рамка' },
  { id: 'title_keeper', kind: 'title', title: 'Хранитель неба' },
  { id: 'badge_storm', kind: 'badge', title: 'Знак бури' },
  { id: 'frame_storm', kind: 'frame', title: 'Рамка «Гроза морей»' },
  { id: 'title_storm', kind: 'title', title: 'Гроза морей' },
  // Зимний караван / Снежные маяки (ny2026).
  { id: 'badge_ny_snowflake', kind: 'badge', title: 'Снежинка' },
  { id: 'frame_ny_frost', kind: 'frame', title: 'Морозный узор' },
  { id: 'title_ny_winter_guest', kind: 'title', title: 'Зимний гость' },
  { id: 'badge_ny_lantern', kind: 'badge', title: 'Огонёк маяка' },
  { id: 'title_ny_lights', kind: 'title', title: 'Хранитель зимних огней' },
  { id: 'frame_ny_lights', kind: 'frame', title: 'Снежные огни' },
  { id: 'title_ny_legend', kind: 'title', title: 'Легенда Зимнего каравана' },
  { id: 'frame_ny_caravan', kind: 'frame', title: 'Зимний караван' },
  { id: 'frame_ny_archipelago', kind: 'frame', title: 'Снежинки архипелага' },
  { id: 'badge_ny_chronicler', kind: 'badge', title: 'Летописец 2026' },
  { id: 'title_ny_metel', kind: 'title', title: 'Покоритель Метели' },
  // Недельный рейтинг (только косметика, без бонусов).
  { id: 'title_rating_week_storm', kind: 'title', title: 'Гроза недели' },
  { id: 'badge_rating_week_wind', kind: 'badge', title: 'Ветер недели' },
  // Удержание: 7-дневная серия подарка дня и подарок возвращения.
  { id: 'title_streak_keeper', kind: 'title', title: 'Верный острову' },
  { id: 'badge_returner', kind: 'badge', title: 'Возвращенец' }
];

const KINDS = ['title', 'badge', 'frame'];
const BY_ID = Object.create(null);
for (const item of ITEMS) BY_ID[item.id] = item;

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function item(id) {
  if (typeof id !== 'string' || !id) return null;
  return Object.prototype.hasOwnProperty.call(BY_ID, id) ? BY_ID[id] : null;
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

/* Безопасная публичная проекция выбранной косметики:
   { title?: {id,title}, badge?: {id,title}, frame?: {id,title} }.
   Всё, чего нет в allowlist или что не совпало по типу, отбрасывается. */
function publicProjection(save) {
  const out = {};
  if (!isPlainObject(save) || !isPlainObject(save.cosmetics)) return out;
  const src = save.cosmetics;
  for (const kind of KINDS) {
    const id = src[kind];
    if (typeof id !== 'string') continue;
    const it = item(id);
    if (!it || it.kind !== kind) continue;
    out[kind] = { id: it.id, title: it.title };
  }
  return out;
}

module.exports = {
  ITEMS,
  KINDS,
  BY_ID,
  ALLOWLIST: ITEMS.map(function (x) { return x.id; }),
  item,
  isAllowed,
  labelOf,
  publicProjection
};
