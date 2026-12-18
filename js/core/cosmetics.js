/* SkyNew — косметика профиля: титулы, метки, рамки.
 *
 * Только оформление, без бонусов к силе/экономике. Чистый модуль
 * (браузер + Node, без DOM и сети). Allowlist совпадает с
 * server/cosmetics.js; чужие/произвольные id не выбираются и не
 * показываются публично.
 *
 * API:
 *   Sky.Cosmetics.items() / item(id) / label(id)
 *   Sky.Cosmetics.unlocked(save)             — доступные id (сезон + событие)
 *   Sky.Cosmetics.unlockedByKind(save, kind) — список предметов типа
 *   Sky.Cosmetics.selected(save)             — {title,badge,frame} id|null
 *   Sky.Cosmetics.select(save, kind, id)     — {ok, kind, id} | {ok:false,error}
 *   Sky.Cosmetics.publicProjection(save)     — {kind:{id,title}} только allowlist
 *   Sky.Cosmetics.fromPublic(raw)            — безопасно разобрать проекцию
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const C = root.Sky.Cosmetics = root.Sky.Cosmetics || {};

  const KINDS = ['title', 'badge', 'frame'];

  const LIST = [
    // Сезон (js/core/season.js)
    { id: 'title_wind', kind: 'title', title: 'Ветер перемен', source: 'season' },
    { id: 'badge_scout', kind: 'badge', title: 'Разведчик архипелага', source: 'season' },
    { id: 'frame_sky', kind: 'frame', title: 'Небесная рамка', source: 'season' },
    { id: 'title_keeper', kind: 'title', title: 'Хранитель неба', source: 'season' },
    { id: 'badge_storm', kind: 'badge', title: 'Знак бури', source: 'season' },
    { id: 'frame_storm', kind: 'frame', title: 'Рамка «Гроза морей»', source: 'season' },
    { id: 'title_storm', kind: 'title', title: 'Гроза морей', source: 'season' },
    // Зимний караван / Снежные маяки (ny2026)
    { id: 'badge_ny_snowflake', kind: 'badge', title: 'Снежинка', source: 'event' },
    { id: 'frame_ny_frost', kind: 'frame', title: 'Морозный узор', source: 'event' },
    { id: 'title_ny_winter_guest', kind: 'title', title: 'Зимний гость', source: 'event' },
    { id: 'badge_ny_lantern', kind: 'badge', title: 'Огонёк маяка', source: 'event' },
    { id: 'title_ny_lights', kind: 'title', title: 'Хранитель зимних огней', source: 'event' },
    { id: 'frame_ny_lights', kind: 'frame', title: 'Снежные огни', source: 'event' },
    { id: 'title_ny_legend', kind: 'title', title: 'Легенда Зимнего каравана', source: 'event' },
    { id: 'frame_ny_caravan', kind: 'frame', title: 'Зимний караван', source: 'event' },
    { id: 'frame_ny_archipelago', kind: 'frame', title: 'Снежинки архипелага', source: 'event' },
    { id: 'badge_ny_chronicler', kind: 'badge', title: 'Летописец 2026', source: 'event' },
    { id: 'title_ny_metel', kind: 'title', title: 'Покоритель Метели', source: 'event' },
    // Недельный рейтинг (только косметика, без бонусов).
    { id: 'title_rating_week_storm', kind: 'title', title: 'Гроза недели', source: 'rating' },
    { id: 'badge_rating_week_wind', kind: 'badge', title: 'Ветер недели', source: 'rating' },
    // Удержание: 7-дневная серия подарка дня и подарок возвращения.
    { id: 'title_streak_keeper', kind: 'title', title: 'Верный острову', source: 'retention' },
    { id: 'badge_returner', kind: 'badge', title: 'Возвращенец', source: 'retention' }
  ];

  const BY_ID = {};
  for (const it of LIST) BY_ID[it.id] = it;

  function isObj(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function hasOwn(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }

  function item(id) {
    if (typeof id !== 'string' || !id) return null;
    return hasOwn(BY_ID, id) ? BY_ID[id] : null;
  }

  function copyItem(it) {
    return it ? { id: it.id, kind: it.kind, title: it.title, source: it.source } : null;
  }

  C.items = function () { return LIST.map(copyItem); };
  C.item = function (id) { return copyItem(item(id)); };
  C.label = function (id) { const it = item(id); return it ? it.title : ''; };
  C.KINDS = KINDS.slice();
  C.ALLOWLIST = LIST.map(function (it) { return it.id; });
  C.isAllowed = function (id, kind) {
    const it = item(id);
    if (!it) return false;
    return kind == null ? true : it.kind === kind;
  };

  function ledgerHasPrefix(g, prefix) {
    const ledger = g && isObj(g.rewardLedger) ? g.rewardLedger : null;
    if (!ledger) return false;
    for (const k in ledger) {
      if (!hasOwn(ledger, k)) continue;
      if (k.indexOf(prefix) === 0 && ledger[k]) return true;
    }
    return false;
  }

  function ledgerHas(g, key) {
    const ledger = g && isObj(g.rewardLedger) ? g.rewardLedger : null;
    return !!(ledger && hasOwn(ledger, key) && ledger[key]);
  }

  function eventUnlocked(g) {
    const out = [];
    if (!isObj(g)) return out;
    if (ledgerHas(g, 'event:ny26:door:7')) out.push('badge_ny_snowflake');
    if (ledgerHas(g, 'event:ny26:door:14')) out.push('frame_ny_frost');
    if (ledgerHas(g, 'event:ny26:door:25')) out.push('title_ny_winter_guest');
    if (ledgerHas(g, 'event:ny26:track:1')) out.push('badge_ny_lantern');
    if (ledgerHas(g, 'event:ny26:track:2')) out.push('title_ny_lights');
    if (ledgerHas(g, 'event:ny26:track:4')) out.push('frame_ny_lights');
    if (ledgerHas(g, 'event:ny26:track:6')) out.push('title_ny_legend');
    if (ledgerHas(g, 'event:ny26:track:8')) out.push('frame_ny_caravan');
    if (ledgerHas(g, 'event:ny26:snow:all')) out.push('frame_ny_archipelago');
    if (ledgerHas(g, 'event:ny26:yearbook')) out.push('badge_ny_chronicler');
    if (ledgerHas(g, 'event:ny26:boss')) out.push('title_ny_metel');
    return out;
  }
  C.eventUnlocked = eventUnlocked;

  /* Награды удержания (серия 7 дней / возврат) открываются по ключам
     rewardLedger: клиент и сервер используют одни и те же ключи. */
  function retentionUnlocked(g) {
    const out = [];
    if (!isObj(g)) return out;
    const ledger = isObj(g.rewardLedger) ? g.rewardLedger : null;
    if (ledger) {
      for (const k in ledger) {
        if (!hasOwn(ledger, k) || !ledger[k]) continue;
        if (/^streak:\d{4}-\d{2}-\d{2}:7(?::f)?$/.test(k)) {
          if (out.indexOf('title_streak_keeper') < 0) out.push('title_streak_keeper');
        }
        if (k.indexOf('return:gift:') === 0) {
          if (out.indexOf('badge_returner') < 0) out.push('badge_returner');
        }
      }
    }
    return out;
  }
  C.retentionUnlocked = retentionUnlocked;

  function seasonUnlocked(g) {
    const S = root.Sky && root.Sky.Season;
    if (!S || typeof S.unlocked !== 'function') return [];
    try {
      const list = S.unlocked(g);
      return Array.isArray(list) ? list.slice() : [];
    } catch (e) { return []; }
  }

  /* Недельный рейтинг: косметика открывается записью в rewardLedger с
     ключом rating:week:<weekKey> (мета cosmetic от сервера). */
  function ratingUnlocked(g) {
    const out = [];
    const ledger = g && isObj(g.rewardLedger) ? g.rewardLedger : null;
    if (!ledger) return out;
    for (const k in ledger) {
      if (!hasOwn(ledger, k) || k.indexOf('rating:week:') !== 0) continue;
      const e = ledger[k];
      const meta = e && isObj(e.meta) ? e.meta : {};
      const id = typeof meta.cosmetic === 'string' ? meta.cosmetic : '';
      if (!id) continue;
      const it = item(id);
      if (it && it.source === 'rating' && out.indexOf(id) < 0) out.push(id);
    }
    return out;
  }
  C.ratingUnlocked = ratingUnlocked;

  C.unlocked = function (save) {
    const g = isObj(save) && isObj(save.game) && !isObj(save.rewardLedger) && !isObj(save.cosmetics)
      ? save.game : save;
    if (!isObj(g)) return [];
    const set = {};
    const add = function (id) {
      const it = item(id);
      if (it) set[id] = true;
    };
    seasonUnlocked(g).forEach(function (id) {
      const it = item(id);
      if (it && it.source === 'season') add(id);
    });
    eventUnlocked(g).forEach(add);
    ratingUnlocked(g).forEach(function (id) {
      const it = item(id);
      if (it && it.source === 'rating') add(id);
    });
    retentionUnlocked(g).forEach(add);
    return Object.keys(set);
  };

  C.unlockedByKind = function (save, kind) {
    if (KINDS.indexOf(kind) < 0) return [];
    const unlocked = C.unlocked(save);
    const out = [];
    for (const id of unlocked) {
      const it = item(id);
      if (it && it.kind === kind) out.push(copyItem(it));
    }
    return out;
  };

  function gameOf(save) {
    if (!isObj(save)) return null;
    if (isObj(save.game) && !isObj(save.rewardLedger) && !isObj(save.cosmetics)) return save.game;
    return save;
  }

  C.selected = function (save) {
    const g = gameOf(save);
    const out = { title: null, badge: null, frame: null };
    if (!g || !isObj(g.cosmetics)) return out;
    const unlocked = new Set(C.unlocked(g));
    for (const kind of KINDS) {
      const id = g.cosmetics[kind];
      if (typeof id !== 'string') continue;
      const it = item(id);
      if (!it || it.kind !== kind) continue;
      if (!unlocked.has(id)) continue;
      out[kind] = id;
    }
    return out;
  };

  C.selectedItem = function (save, kind) {
    const sel = C.selected(save);
    const id = sel[kind];
    return id ? copyItem(item(id)) : null;
  };

  C.select = function (save, kind, id) {
    const g = gameOf(save);
    if (!g) return { ok: false, error: 'bad_save' };
    if (KINDS.indexOf(kind) < 0) return { ok: false, error: 'bad_kind' };
    if (!isObj(g.cosmetics)) {
      if (id == null || id === '') return { ok: true, kind: kind, id: null };
      g.cosmetics = {};
    }
    if (id == null || id === '') {
      if (hasOwn(g.cosmetics, kind)) {
        delete g.cosmetics[kind];
        if (Object.keys(g.cosmetics).length === 0) delete g.cosmetics;
      }
      return { ok: true, kind: kind, id: null };
    }
    if (typeof id !== 'string') return { ok: false, error: 'bad_id' };
    const it = item(id);
    if (!it) return { ok: false, error: 'unknown' };
    if (it.kind !== kind) return { ok: false, error: 'bad_kind' };
    if (C.unlocked(g).indexOf(id) < 0) return { ok: false, error: 'locked' };
    g.cosmetics[kind] = id;
    return { ok: true, kind: kind, id: id };
  };

  /* Безопасная проекция для передачи наружу (в публичный рейтинг/разведку
     сервер её всё равно пересобирает по своему allowlist). */
  C.publicProjection = function (save) {
    const out = {};
    const sel = C.selected(save);
    for (const kind of KINDS) {
      const id = sel[kind];
      if (!id) continue;
      const it = item(id);
      if (!it || it.kind !== kind) continue;
      out[kind] = { id: it.id, title: it.title };
    }
    return out;
  };

  /* Разбор публичной проекции от сервера: берём только id из allowlist
     нужного типа и подставляем собственное каноническое название. */
  C.fromPublic = function (raw) {
    const out = {};
    if (!isObj(raw)) return out;
    for (const kind of KINDS) {
      const v = raw[kind];
      if (v == null) continue;
      let id = '';
      if (typeof v === 'string') id = v;
      else if (isObj(v) && typeof v.id === 'string') id = v.id;
      if (!id) continue;
      const it = item(id);
      if (!it || it.kind !== kind) continue;
      out[kind] = { id: it.id, title: it.title };
    }
    return out;
  };
})();
