/* SkyNew — сезонный пропуск без P2W: только бесплатная косметика.
 *
 * Чистый модуль (браузер + Node, без DOM и сети). Сезон определяется
 * детерминированно по UTC-дате: календарный месяц, название и id сезона
 * зависят только от года и месяца. Никаких покупок, валют и бонусов к
 * ресурсам/силе: награды трека — только титулы, метки и рамки профиля.
 *
 * API:
 *   Sky.Season.seasonInfo(now?)      -> { id, number, title, startsAt, endsAt, items, track }
 *   Sky.Season.progressFor(save)     -> очки активности (целое >= 0), save не мутируется
 *   Sky.Season.unlocked(save)        -> массив id доступных косметических наград
 *   Sky.Season.selectedTitle(save)   -> выбранный титул или null
 *   Sky.Season.setTitle(save, id)    -> { ok, title?, error? }; меняет только save.cosmetics
 *
 * Трек бесплатный и одинаковый для всех; очки считаются из уже существующих
 * полей сейва (бои, победы, звёзды ПвЕ, достижения, кубки, постройки).
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const Season = root.Sky.Season = root.Sky.Season || {};

  const NAMES = ['Ветров', 'Маяков', 'Рассветов', 'Странствий', 'Туманов', 'Приливов'];

  function makeItem(id, kind, title, desc, icon, points) {
    return {
      id: id,
      kind: kind,
      title: title,
      desc: desc,
      icon: icon,
      points: points,
      threshold: points,
      cosmetic: true
    };
  }

  /* 7 бесплатных косметических наград. Ни одна не даёт преимуществ. */
  const TRACK = [
    makeItem('title_wind', 'title', 'Ветер перемен',
      'Титул для профиля. Только оформление, без преимуществ в бою.',
      'star', 20),
    makeItem('badge_scout', 'badge', 'Разведчик архипелага',
      'Метка для профиля. Только оформление, без преимуществ.',
      'compass', 60),
    makeItem('frame_sky', 'frame', 'Небесная рамка',
      'Рамка аватара. Только оформление, без преимуществ.',
      'medal', 120),
    makeItem('title_keeper', 'title', 'Хранитель неба',
      'Титул для профиля. Только оформление, без преимуществ в бою.',
      'shield', 200),
    makeItem('badge_storm', 'badge', 'Знак бури',
      'Метка для профиля. Только оформление, без преимуществ.',
      'cup', 300),
    makeItem('frame_storm', 'frame', 'Рамка «Гроза морей»',
      'Рамка аватара. Только оформление, без преимуществ.',
      'gift', 420),
    makeItem('title_storm', 'title', 'Гроза морей',
      'Титул для профиля. Только оформление, без преимуществ в бою.',
      'medal', 600)
  ];

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function toMs(now) {
    if (typeof now === 'number' && isFinite(now)) return now;
    if (now && typeof now === 'object' && typeof now.getTime === 'function') {
      const t = now.getTime();
      if (typeof t === 'number' && isFinite(t)) return t;
    }
    if (typeof now === 'string') {
      const t = Date.parse(now);
      if (isFinite(t)) return t;
    }
    return Date.now();
  }

  function trackCopy() {
    return TRACK.map(function (it) {
      return {
        id: it.id, kind: it.kind, title: it.title, desc: it.desc,
        icon: it.icon, points: it.points, threshold: it.threshold,
        cosmetic: it.cosmetic
      };
    });
  }

  function seasonInfo(now) {
    const ms = toMs(now);
    const d = new Date(ms);
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth();
    const startsAt = Date.UTC(year, month, 1);
    const endsAt = Date.UTC(year, month + 1, 1);
    const total = year * 12 + month;
    const idx = ((total % NAMES.length) + NAMES.length) % NAMES.length;
    const items = trackCopy();
    return {
      id: year + '-' + pad2(month + 1),
      number: total,
      title: 'Сезон «' + NAMES[idx] + '»',
      startsAt: startsAt,
      endsAt: endsAt,
      items: items,
      track: items
    };
  }

  function isObj(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  /* Обёртка { game: {...} } тоже поддерживается: UI может передать как сам
     сейв (game), так и состояние целиком. */
  function gameOf(save) {
    if (!isObj(save)) return null;
    if (isObj(save.game) && !('stats' in save) && !('buildings' in save) &&
        !('trophies' in save) && !('cosmetics' in save)) {
      return save.game;
    }
    return save;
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

  /* Очки активности: чистое чтение безопасных полей сейва. */
  function progressFor(save) {
    const g = gameOf(save);
    if (!g) return 0;

    let attacks = 0;
    let wins = 0;
    if (isObj(g.stats)) {
      attacks = toCount(g.stats.attacks, 1e9);
      wins = toCount(g.stats.wins, 1e9);
    }

    let pveStars = 0;
    if (isObj(g.pve)) {
      const stars = g.pve.stars;
      if (isObj(stars)) {
        for (const k in stars) {
          if (!Object.prototype.hasOwnProperty.call(stars, k)) continue;
          pveStars += toCount(stars[k], 3);
        }
      } else if (Array.isArray(stars)) {
        for (let i = 0; i < stars.length; i++) pveStars += toCount(stars[i], 3);
      }
    }

    let achCount = 0;
    if (isObj(g.achievements)) {
      for (const k in g.achievements) {
        if (!Object.prototype.hasOwnProperty.call(g.achievements, k)) continue;
        if (g.achievements[k]) achCount += 1;
      }
    } else if (Array.isArray(g.achievements)) {
      for (let i = 0; i < g.achievements.length; i++) {
        if (g.achievements[i]) achCount += 1;
      }
    }

    const trophies = toCount(g.trophies, 1e7);
    const buildings = Array.isArray(g.buildings)
      ? Math.min(500, g.buildings.length) : 0;

    const points =
      Math.min(150, attacks * 2) +
      Math.min(180, wins * 3) +
      Math.min(150, pveStars * 3) +
      Math.min(100, achCount * 5) +
      Math.min(100, Math.floor(trophies / 20)) +
      Math.min(100, buildings * 2);

    return Math.max(0, Math.floor(points));
  }

  function findItem(id) {
    if (typeof id !== 'string' || !id) return null;
    for (let i = 0; i < TRACK.length; i++) {
      if (TRACK[i].id === id) return TRACK[i];
    }
    return null;
  }

  function unlocked(save) {
    const pts = progressFor(save);
    const out = [];
    for (let i = 0; i < TRACK.length; i++) {
      if (pts >= TRACK[i].points) out.push(TRACK[i].id);
    }
    return out;
  }

  function selectedTitle(save) {
    /* Если модуль косметики подключён — выбранный титул общий для сезона
       и рейтинга (Sky.Cosmetics.selected). Без него работает старый
       сезонный фолбэк ниже. */
    const Cos = root.Sky && root.Sky.Cosmetics;
    if (Cos && typeof Cos.selected === 'function') {
      try {
        const sel = Cos.selected(save);
        return (sel && typeof sel.title === 'string' && sel.title) ? sel.title : null;
      } catch (e) { /* fallback ниже */ }
    }
    const g = gameOf(save);
    if (!g || !isObj(g.cosmetics)) return null;
    const id = g.cosmetics.title;
    if (typeof id !== 'string') return null;
    const item = findItem(id);
    if (!item || item.kind !== 'title') return null;
    return id;
  }

  function setTitle(save, id) {
    const g = gameOf(save);
    if (!g) return { ok: false, error: 'bad_save' };
    if (id == null || id === '') {
      if (isObj(g.cosmetics)) {
        if (Object.prototype.hasOwnProperty.call(g.cosmetics, 'title')) {
          delete g.cosmetics.title;
        }
        if (Object.keys(g.cosmetics).length === 0) delete g.cosmetics;
      }
      return { ok: true, title: null };
    }
    if (typeof id !== 'string') return { ok: false, error: 'bad_id' };
    const item = findItem(id);
    if (!item || item.kind !== 'title') return { ok: false, error: 'unknown' };
    if (progressFor(g) < item.points) return { ok: false, error: 'locked' };
    if (!isObj(g.cosmetics)) g.cosmetics = {};
    g.cosmetics.title = id;
    return { ok: true, title: id };
  }

  /* Обобщённый выбор оформления (title/badge/frame) с учётом сезонных и
     новогодних предметов. Делегирует Sky.Cosmetics, если модуль подключён;
     иначе работает только с сезонными титулами, как раньше. */
  function selected(save) {
    const Cos = root.Sky && root.Sky.Cosmetics;
    if (Cos && typeof Cos.selected === 'function') {
      try { return Cos.selected(save); } catch (e) { /* fallback ниже */ }
    }
    const g = gameOf(save);
    const out = { title: null, badge: null, frame: null };
    if (!g || !isObj(g.cosmetics)) return out;
    for (const kind of ['title', 'badge', 'frame']) {
      const id = g.cosmetics[kind];
      if (typeof id !== 'string') continue;
      const item = findItem(id);
      if (item && item.kind === kind && progressFor(g) >= item.points) out[kind] = id;
    }
    return out;
  }

  function setCosmetic(save, kind, id) {
    const Cos = root.Sky && root.Sky.Cosmetics;
    if (Cos && typeof Cos.select === 'function') {
      try { return Cos.select(save, kind, id); } catch (e) { /* fallback ниже */ }
    }
    if (kind === 'title') {
      const r = setTitle(save, id);
      if (r && r.ok) return { ok: true, kind: 'title', id: r.title };
      return r;
    }
    const g = gameOf(save);
    if (!g) return { ok: false, error: 'bad_save' };
    if (kind !== 'badge' && kind !== 'frame') return { ok: false, error: 'bad_kind' };
    if (id == null || id === '') {
      if (isObj(g.cosmetics)) {
        if (Object.prototype.hasOwnProperty.call(g.cosmetics, kind)) delete g.cosmetics[kind];
        if (Object.keys(g.cosmetics).length === 0) delete g.cosmetics;
      }
      return { ok: true, kind: kind, id: null };
    }
    if (typeof id !== 'string') return { ok: false, error: 'bad_id' };
    const item = findItem(id);
    if (!item || item.kind !== kind) return { ok: false, error: 'unknown' };
    if (progressFor(g) < item.points) return { ok: false, error: 'locked' };
    if (!isObj(g.cosmetics)) g.cosmetics = {};
    g.cosmetics[kind] = id;
    return { ok: true, kind: kind, id: id };
  }

  Season.seasonInfo = seasonInfo;
  Season.progressFor = progressFor;
  Season.unlocked = unlocked;
  Season.selectedTitle = selectedTitle;
  Season.setTitle = setTitle;
  Season.selected = selected;
  Season.setCosmetic = setCosmetic;
})();
