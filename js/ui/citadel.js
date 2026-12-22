/* SkyNew — «Цитадель N: что нового».
 * Показывает праздничную модалку после улучшения Цитадели (в т.ч. после
 * офлайн-завершения), один раз на уровень. Стили и иконки — только свои
 * (Sky.UI._style / SVG-спрайт), без внешних ассетов. */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  const SEEN_KEY = 'skyname_citadel_seen_v1';
  let memSeen = 0;          // запасной вариант, если localStorage недоступен
  let checkTimer = 0;
  let retryTimer = 0;
  let offlineWaitFrom = 0;
  let inited = false;

  /* ---------- утилиты ---------- */
  function icon(id, cls) {
    return UI._icon ? UI._icon(id, cls || '') : '';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber)
      ? Sky.State.formatNumber(n || 0) : String(Math.floor(n || 0));
  }
  function num(v) {
    const n = Number(v);
    return isFinite(n) ? n : 0;
  }
  function data(group) {
    return (Sky.Data && Sky.Data[group]) || {};
  }
  function defName(group, id) {
    const all = data(group);
    const d = all[id];
    if (d && d.name) return d.name;
    if (Sky.Data && typeof Sky.Data.displayName === 'function') {
      return Sky.Data.displayName(group, id);
    }
    return String(id || '');
  }
  function thName() {
    const all = data('buildings');
    const d = all.citadel;
    if (d && d.name) return d.name;
    return 'Цитадель';
  }

  /* ---------- localStorage ---------- */
  function loadSeen() {
    try {
      const raw = localStorage.getItem(SEEN_KEY);
      if (raw == null) return null;
      const n = parseInt(raw, 10);
      return (isFinite(n) && n >= 1) ? n : null;
    } catch (e) {
      return memSeen > 0 ? memSeen : null;
    }
  }
  function saveSeen(n) {
    n = Math.max(1, n | 0);
    memSeen = n;
    try { localStorage.setItem(SEEN_KEY, String(n)); } catch (e) { /* приватный режим */ }
  }

  /* ---------- данные об открытиях ---------- */
  function thLevels() {
    const t = Sky.Data && Sky.Data.townHall;
    return (t && Array.isArray(t.levels)) ? t.levels : [];
  }
  function levelDef(lvl) {
    return thLevels()[lvl - 1] || null;
  }

  function buildingIcon(id, d) {
    if (id === 'gold_vein' || id === 'gold_barn') return 'gold';
    if (id === 'cloud_catcher' || id === 'ether_storage' || id === 'spell_cauldron') return 'elixir';
    if (id === 'deep_drill' || id === 'mrak_storage' || id === 'lair' ||
        id === 'dark_cauldron') return 'dark';
    if (id === 'heroes_hall') return 'star';
    if (id === 'troop_workshop') return 'hammer';
    const cat = (d && d.category) || '';
    if (cat === 'trap') return 'bomb';
    if (cat === 'defense' || cat === 'wall') return 'shield';
    if (cat === 'army') return 'people';
    if (cat === 'resource' || cat === 'storage') return 'gold';
    return 'home';
  }

  function buildingTag(id, d) {
    if (id === 'heroes_hall') return 'Герои';
    if (id === 'troop_workshop') return 'Исследования';
    if (id === 'spell_cauldron' || id === 'dark_cauldron') return 'Заклинания';
    if (id === 'sky_fortress') return 'Крепость';
    const map = {
      defense: 'Оборона', wall: 'Защита', resource: 'Добыча',
      storage: 'Хранилище', army: 'Армия', trap: 'Ловушка', other: 'Особое'
    };
    return map[(d && d.category) || ''] || '';
  }

  function collectUnlocks(lvl) {
    const buildings = [], traps = [], troops = [], heroes = [], spells = [];

    const bAll = data('buildings');
    for (const id in bAll) {
      if (!Object.prototype.hasOwnProperty.call(bAll, id)) continue;
      if (id === 'citadel') continue;
      const d = bAll[id];
      if (!d) continue;
      if (num(d.unlockTH || 1) !== lvl) continue;
      const item = {
        id: id,
        name: d.name || defName('buildings', id),
        icon: buildingIcon(id, d),
        tag: buildingTag(id, d)
      };
      if (d.category === 'trap') traps.push(item);
      else buildings.push(item);
    }

    const uAll = data('units');
    for (const id in uAll) {
      if (!Object.prototype.hasOwnProperty.call(uAll, id)) continue;
      const u = uAll[id];
      if (!u) continue;
      if (num(u.unlockTH || 1) !== lvl) continue;
      const dark = !!(u.levels && u.levels[0] && u.levels[0].currency === 'dark');
      if (u.kind === 'hero') {
        heroes.push({
          id: id, name: u.name || defName('units', id),
          icon: 'star', tag: 'Герой'
        });
      } else {
        troops.push({
          id: id, name: u.name || defName('units', id),
          icon: 'swords', tag: dark ? 'Войско мрака' : 'Войско'
        });
      }
    }

    const sAll = data('spells');
    for (const id in sAll) {
      if (!Object.prototype.hasOwnProperty.call(sAll, id)) continue;
      const s = sAll[id];
      if (!s) continue;
      if (num(s.unlockTH || 1) !== lvl) continue;
      const dark = !!(s.levels && s.levels[0] && s.levels[0].currency === 'dark');
      spells.push({
        id: id, name: s.name || defName('spells', id),
        icon: dark ? 'dark' : 'elixir', tag: dark ? 'Заклинание мрака' : 'Заклинание'
      });
    }

    return { buildings: buildings, traps: traps, troops: troops, heroes: heroes, spells: spells };
  }

  function limitsFor(lvl) {
    const cur = levelDef(lvl) || {};
    const prev = levelDef(lvl - 1) || {};
    const rows = [];
    function add(ic, label, a, b) {
      a = num(a); b = num(b);
      if (b > a) rows.push({ icon: ic, label: label, from: a, to: b });
    }
    add('shield', 'Прочность: ' + thName(), prev.hp, cur.hp);
    add('home', 'Лимит построек', prev.maxBuildings, cur.maxBuildings);
    add('bomb', 'Лимит ловушек', prev.maxTraps, cur.maxTraps);
    const wallName = (data('buildings').wall && data('buildings').wall.name) || 'Частокол';
    add('shield', 'Лимит: ' + wallName, prev.maxWalls, cur.maxWalls);
    add('shield', 'Прочность: ' + wallName, prev.wallHp, cur.wallHp);

    const ps = prev.storageCap || {}, cs = cur.storageCap || {};
    add('gold', 'Запас золота', ps.gold, cs.gold);
    add('elixir', 'Запас эфира', ps.elixir, cs.elixir);
    add('dark', 'Запас мрака', ps.dark, cs.dark);
    add('people', 'Вместимость армии', prev.armyCap, cur.armyCap);

    const labName = (data('buildings').troop_workshop && data('buildings').troop_workshop.name) || 'Мастерская войск';
    add('hammer', 'Макс. уровень: ' + labName, prev.labLevel, cur.labLevel);

    const pl = prev.limits || {}, cl = cur.limits || {};
    const placeLimits = [];
    const keys = Object.keys(cl);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k === 'citadel' || k === 'wall') continue;
      const a = num(pl[k]), b = num(cl[k]);
      if (b > a) {
        const d = data('buildings')[k];
        placeLimits.push({
          id: k,
          name: defName('buildings', k),
          icon: buildingIcon(k, d),
          from: a,
          to: b
        });
      }
    }
    return { rows: rows, placeLimits: placeLimits };
  }

  function mechanicsFor(lvl) {
    const out = [];
    if (lvl === 2) {
      out.push({
        icon: 'shield', title: 'Журнал бурь',
        desc: 'Асинхронная защита деревни: смотри, кто нападал, и забирай сводку.'
      });
    }
    if (lvl === 4) {
      out.push({
        icon: 'shield', title: 'Небесная крепость',
        desc: 'Штаб клана: чат, войны клана и подкрепления соклановцев — до 20 мест под войска.'
      });
    }
    if (lvl === 5) {
      out.push({
        icon: 'hammer', title: 'Третья бригада мастеров',
        desc: 'В Доме мастеров можно нанять ещё одну бригаду за алмазы.'
      });
      out.push({
        icon: 'swords', title: 'Испытание Цитадели',
        desc: 'Для следующих улучшений понадобятся победа над боссом региона и здания на максимуме.'
      });
    }
    if (lvl === 8) {
      out.push({
        icon: 'hammer', title: 'Четвёртая бригада мастеров',
        desc: 'Лимит бригад вырос — можно нанять ещё одного мастера.'
      });
    }
    if (lvl === 9) {
      out.push({
        icon: 'hammer', title: 'Пятая бригада мастеров',
        desc: 'Максимум бригад — пять. Все мастера могут работать одновременно.'
      });
    }
    return out;
  }

  /* ---------- разметка ---------- */
  function cardsHTML(items) {
    return items.map(function (it) {
      return '<div class="citadel-card">' +
        '<span class="ci">' + icon(it.icon) + '</span>' +
        '<span class="ct"><b>' + esc(it.name) + '</b>' +
        (it.tag ? '<small>' + esc(it.tag) + '</small>' : '') +
        '</span></div>';
    }).join('');
  }

  function sectionHTML(title, ic, items) {
    if (!items || !items.length) return '';
    return '<div class="citadel-sec">' +
      '<div class="citadel-sec-h">' + icon(ic) +
      '<span>' + esc(title) + '</span><em>' + items.length + '</em></div>' +
      '<div class="citadel-grid">' + cardsHTML(items) + '</div>' +
      '</div>';
  }

  function limitsHTML(rows, placeLimits) {
    if ((!rows || !rows.length) && (!placeLimits || !placeLimits.length)) return '';
    let html = '<div class="citadel-sec">' +
      '<div class="citadel-sec-h">' + icon('up') +
      '<span>Лимиты и улучшения</span></div>';
    if (rows && rows.length) {
      html += '<div class="citadel-limits">' + rows.map(function (r) {
        return '<div class="citadel-limit">' +
          '<span class="ci">' + icon(r.icon) + '</span>' +
          '<span class="cl">' + esc(r.label) + '</span>' +
          '<span class="cv"><span class="was">' + esc(fmt(r.from)) + '</span>' +
          '<span class="arr">→</span><b>' + esc(fmt(r.to)) + '</b></span>' +
          '</div>';
      }).join('') + '</div>';
    }
    if (placeLimits && placeLimits.length) {
      html += '<div class="citadel-sub">Сколько можно построить</div>' +
        '<div class="citadel-chips">' + placeLimits.map(function (r) {
          return '<div class="citadel-chip" title="' + esc(r.name + ': ' + fmt(r.from) + ' → ' + fmt(r.to)) + '">' +
            icon(r.icon) + '<span>' + esc(r.name) + '</span><b>' + esc(fmt(r.to)) + '</b></div>';
        }).join('') + '</div>';
    }
    return html + '</div>';
  }

  function mechanicsHTML(items) {
    if (!items || !items.length) return '';
    return '<div class="citadel-sec">' +
      '<div class="citadel-sec-h">' + icon('star') +
      '<span>Новые возможности</span></div>' +
      '<div class="citadel-mechs">' + items.map(function (m) {
        return '<div class="citadel-mech">' +
          '<span class="ci">' + icon(m.icon) + '</span>' +
          '<span class="ct"><b>' + esc(m.title) + '</b><small>' + esc(m.desc) + '</small></span>' +
          '</div>';
      }).join('') + '</div></div>';
  }

  function levelHTML(lvl, multi) {
    const u = collectUnlocks(lvl);
    const lim = limitsFor(lvl);
    const mechs = mechanicsFor(lvl);
    const body = [
      sectionHTML('Новые постройки', 'home', u.buildings),
      sectionHTML('Новые ловушки', 'bomb', u.traps),
      sectionHTML('Новые войска', 'swords', u.troops),
      sectionHTML('Новые герои', 'star', u.heroes),
      sectionHTML('Новые заклинания', 'elixir', u.spells),
      limitsHTML(lim.rows, lim.placeLimits),
      mechanicsHTML(mechs)
    ].filter(Boolean).join('');

    const head = multi
      ? '<div class="citadel-lvlhead"><span class="citadel-lvlpill">' + esc(thName()) + ' ' + lvl + '</span><i></i></div>'
      : '';
    const empty = body ? '' : '<div class="citadel-empty">' + icon('up') +
      '<span>Цитадель стала крепче и открыла новые возможности для деревни.</span></div>';
    return '<div class="citadel-lvlblock">' + head + body + empty + '</div>';
  }

  function buildUpgradeHTML(seen, th) {
    const multi = th - seen > 1;
    const levels = [];
    for (let lvl = Math.max(2, seen + 1); lvl <= th; lvl++) levels.push(lvl);
    if (!levels.length) levels.push(th);

    const banner = '<div class="citadel-banner">' +
      '<span class="citadel-new">' + icon('star') + 'Новое</span>' +
      '<div class="citadel-banner-title">' +
      esc(multi ? ('Уровни ' + (seen + 1) + '–' + th + ' покорены!') : ('Уровень ' + th + ' покорён!')) +
      '</div>' +
      '<div class="citadel-banner-sub">' +
      esc(multi
        ? (thName() + ' выросла с ' + seen + ' до ' + th + ' — вот что открылось.')
        : ('Вот что нового открылось в деревне на уровне ' + th + '.')) +
      '</div></div>';

    const body = levels.map(function (lvl) { return levelHTML(lvl, multi); }).join('');
    return '<div class="citadel-up">' + banner + body + '</div>';
  }

  /* ---------- показ и ожидание ---------- */
  function tutorialActive(g) {
    const t = num(g && g.tutorial);
    return t >= 1 && t <= 5;
  }

  function panelOpen() {
    if (document.querySelector('#modal-root .modal-bg')) return true;
    if (document.querySelector(
      '#scene-ui .shop, #scene-ui .sky-army, #scene-ui .sheet, #scene-ui .sky-sheet, ' +
      '#scene-ui .sky-lab, #scene-ui .sky-spells')) return true;
    const loader = document.getElementById('loader');
    if (loader && !loader.classList.contains('hidden')) return true;
    const gate = document.getElementById('consent-gate');
    if (gate && !gate.classList.contains('hidden')) return true;
    const tut = document.getElementById('tut-root');
    if (tut && !tut.classList.contains('hidden')) return true;
    try {
      if (document.body && document.body.classList &&
          document.body.classList.contains('sky-profile-open')) return true;
      if (Sky.UI && typeof Sky.UI._profileIsOpen === 'function' && Sky.UI._profileIsOpen()) return true;
    } catch (e) { /* ignore */ }
    return false;
  }

  function canShowNow(g) {
    if (!(Sky.Scenes && Sky.Scenes.currentName === 'village')) return false;
    if (tutorialActive(g)) return false;
    if (panelOpen()) return false;
    // «Пока тебя не было» вот-вот откроется само — дадим ему слово первым.
    if (g && g.offlineSummary && Sky.Welcome && typeof Sky.Welcome.maybeShow === 'function') {
      const now = Date.now();
      if (!offlineWaitFrom) offlineWaitFrom = now;
      if (now - offlineWaitFrom < 3500) return false;
    } else {
      offlineWaitFrom = 0;
    }
    return true;
  }

  function clearRetry() {
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = 0; }
  }
  function scheduleRetry(ms) {
    if (retryTimer) return;
    retryTimer = setTimeout(function () {
      retryTimer = 0;
      maybeShow();
    }, ms == null ? 650 : ms);
  }
  function schedule(ms) {
    if (checkTimer) return;
    checkTimer = setTimeout(function () {
      checkTimer = 0;
      maybeShow();
    }, ms == null ? 400 : ms);
  }
  function clearTimers() {
    if (checkTimer) { clearTimeout(checkTimer); checkTimer = 0; }
    clearRetry();
  }

  function maybeShow() {
    if (!Sky.State || typeof Sky.State.thLevel !== 'function') return;
    const S = Sky.State;
    const g = S.game;
    if (!g) return;
    const th = Math.max(1, num(S.thLevel()));
    const seen = loadSeen();

    // Первый вход (новый игрок или старый сейв без метки), а также откат
    // на сохранение с меньшей Цитаделью — просто запоминаем уровень.
    if (seen == null || th < seen) {
      saveSeen(th);
      clearRetry();
      return;
    }
    if (th <= seen) {
      clearRetry();
      return;
    }
    if (!canShowNow(g)) {
      scheduleRetry(650);
      return;
    }
    if (!UI.modal) {
      scheduleRetry(650);
      return;
    }

    const html = buildUpgradeHTML(seen, th);
    const title = thName() + ' ' + th;
    try {
      UI.modal({
        title: title,
        icon: '#i-home',
        bodyHTML: html,
        actions: [{ label: 'Отлично', kind: 'primary', icon: '#i-check' }],
        dismissible: true
      });
    } catch (e) {
      console.error('[citadel] не удалось показать окно', e);
      scheduleRetry(1000);
      return;
    }
    saveSeen(th);
    clearRetry();
  }

  function onReset() {
    clearTimers();
    const S = Sky.State;
    const th = (S && S.game && typeof S.thLevel === 'function') ? num(S.thLevel()) : 1;
    saveSeen(Math.max(1, th || 1));
  }

  function watchRoots() {
    if (!window.MutationObserver) return;
    ['modal-root', 'scene-ui'].forEach(function (id) {
      const el = document.getElementById(id);
      if (!el) return;
      try {
        new MutationObserver(function () {
          if (loadSeen() != null) schedule(90);
        }).observe(el, { childList: true });
      } catch (e) { /* ignore */ }
    });
  }

  function init() {
    if (inited) return;
    inited = true;

    if (Sky.Bus && Sky.Bus.on) {
      Sky.Bus.on('game:changed', function () { schedule(380); });
      Sky.Bus.on('build:complete', function () { schedule(380); });
      Sky.Bus.on('tutorial:step', function () { schedule(500); });
      Sky.Bus.on('scene:changed', function (name) {
        if (name === 'village') schedule(1150);
        else schedule(250);
      });
      Sky.Bus.on('game:reset', onReset);
      Sky.Bus.on('cloud:remote', function () { schedule(600); });
      Sky.Bus.on('cloud:server-wins', function () { schedule(600); });
    }

    watchRoots();

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) schedule(300);
    });
    window.addEventListener('focus', function () { schedule(300); });

    const boot = function () {
      if (Sky.Scenes && Sky.Scenes.currentName === 'village') schedule(1300);
      else schedule(60);
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }

  /* ---------- стили ---------- */
  UI._style('citadel', [
    '.citadel-up{display:flex;flex-direction:column;gap:10px;margin:0 0 2px;}',
    '.citadel-banner{position:relative;overflow:hidden;padding:12px 14px;border-radius:18px;text-align:center;',
    '  background:linear-gradient(135deg,#263b66 0%,#15213b 58%,#2c2340 100%);',
    '  border:2px solid rgba(246,201,69,.55);',
    '  box-shadow:inset 0 1px 0 rgba(255,255,255,.10),0 4px 14px rgba(0,0,0,.28);}',
    '.citadel-banner::after{content:"";position:absolute;inset:-40% -20% auto;height:120%;pointer-events:none;',
    '  background:radial-gradient(ellipse at 50% 0%,rgba(255,210,87,.22),transparent 65%);}',
    '.citadel-new{position:relative;display:inline-flex;align-items:center;gap:5px;padding:3px 10px 3px 7px;',
    '  border-radius:999px;background:linear-gradient(180deg,#ffe28a,#ffb01f);color:#3a2a00;',
    '  font-size:11.5px;font-weight:900;letter-spacing:.06em;text-transform:uppercase;line-height:1.1;',
    '  box-shadow:0 2px 0 rgba(0,0,0,.28);}',
    '.citadel-new svg{width:15px;height:15px;flex:none;}',
    '.citadel-banner-title{position:relative;margin-top:7px;font-size:19px;font-weight:900;',
    '  line-height:1.15;color:#fff7dd;text-shadow:0 2px 0 rgba(0,0,0,.25);}',
    '.citadel-banner-sub{position:relative;margin-top:4px;font-size:13px;line-height:1.3;color:#c9d6ee;font-weight:700;}',
    '.citadel-lvlblock{display:flex;flex-direction:column;gap:8px;}',
    '.citadel-lvlhead{display:flex;align-items:center;gap:8px;margin-top:2px;}',
    '.citadel-lvlhead i{flex:1;height:2px;border-radius:2px;background:linear-gradient(90deg,rgba(246,201,69,.45),transparent);}',
    '.citadel-lvlpill{display:inline-flex;align-items:center;padding:3px 10px;border-radius:999px;',
    '  background:rgba(246,201,69,.14);border:1.5px solid rgba(246,201,69,.45);',
    '  color:#ffe9a8;font-size:12.5px;font-weight:900;line-height:1.15;}',
    '.citadel-sec{padding:10px;border-radius:16px;background:rgba(10,17,32,.42);',
    '  border:2px solid rgba(255,255,255,.07);}',
    '.citadel-sec-h{display:flex;align-items:center;gap:7px;margin-bottom:8px;',
    '  font-size:14px;font-weight:900;line-height:1.15;color:#ffe9a8;}',
    '.citadel-sec-h svg{width:20px;height:20px;flex:none;}',
    '.citadel-sec-h em{margin-left:auto;font-style:normal;font-size:12px;font-weight:800;color:var(--dim);',
    '  padding:2px 8px;border-radius:999px;background:rgba(255,255,255,.08);}',
    '.citadel-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;}',
    '@media (max-width:360px){.citadel-grid{grid-template-columns:1fr;}}',
    '.citadel-card{display:flex;align-items:center;gap:8px;min-width:0;padding:7px 8px;border-radius:12px;',
    '  background:linear-gradient(180deg,rgba(58,76,115,.72),rgba(30,41,66,.86));',
    '  border:2px solid rgba(246,201,69,.20);}',
    '.citadel-card .ci,.citadel-limit .ci,.citadel-mech .ci{flex:none;display:flex;align-items:center;justify-content:center;',
    '  border-radius:10px;background:rgba(246,201,69,.12);border:1.5px solid rgba(246,201,69,.34);}',
    '.citadel-card .ci{width:32px;height:32px;}',
    '.citadel-card .ci svg{width:21px;height:21px;}',
    '.citadel-card .ct,.citadel-mech .ct{min-width:0;display:flex;flex-direction:column;}',
    '.citadel-card b{font-size:13.5px;font-weight:900;line-height:1.15;color:#f3f6ff;overflow-wrap:anywhere;}',
    '.citadel-card small{display:block;margin-top:2px;font-size:11px;font-weight:700;line-height:1.15;color:var(--dim);}',
    '.citadel-limits{display:flex;flex-direction:column;gap:5px;}',
    '.citadel-limit{display:flex;align-items:center;gap:8px;min-width:0;padding:5px 8px;border-radius:11px;',
    '  background:rgba(0,0,0,.22);border:1.5px solid rgba(255,255,255,.05);font-size:13px;font-weight:800;}',
    '.citadel-limit .ci{width:26px;height:26px;border-radius:8px;}',
    '.citadel-limit .ci svg{width:18px;height:18px;}',
    '.citadel-limit .cl{flex:1;min-width:0;line-height:1.2;color:#e8eefc;overflow-wrap:anywhere;}',
    '.citadel-limit .cv{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;font-size:13px;}',
    '.citadel-limit .was{color:var(--dim);font-weight:700;font-size:12.5px;}',
    '.citadel-limit .arr{color:rgba(255,233,168,.55);font-size:12px;}',
    '.citadel-limit .cv b{color:#ffe9a8;font-size:14px;font-weight:900;}',
    '.citadel-sub{margin:9px 0 6px;font-size:12px;font-weight:800;color:var(--dim);line-height:1.2;}',
    '.citadel-chips{display:flex;flex-wrap:wrap;gap:5px;}',
    '.citadel-chip{display:inline-flex;align-items:center;gap:5px;max-width:100%;padding:4px 8px 4px 5px;',
    '  border-radius:999px;background:rgba(58,76,115,.55);border:1.5px solid rgba(255,255,255,.08);',
    '  font-size:12px;font-weight:800;line-height:1.15;color:#e8eefc;}',
    '.citadel-chip svg{width:16px;height:16px;flex:none;}',
    '.citadel-chip span{min-width:0;overflow-wrap:anywhere;}',
    '.citadel-chip b{color:#ffe9a8;font-weight:900;flex:none;}',
    '.citadel-mechs{display:flex;flex-direction:column;gap:6px;}',
    '.citadel-mech{display:flex;align-items:flex-start;gap:8px;padding:7px 8px;border-radius:12px;',
    '  background:linear-gradient(180deg,rgba(58,76,115,.72),rgba(30,41,66,.86));',
    '  border:2px solid rgba(246,201,69,.20);}',
    '.citadel-mech .ci{width:32px;height:32px;}',
    '.citadel-mech .ci svg{width:21px;height:21px;}',
    '.citadel-mech b{font-size:13.5px;font-weight:900;line-height:1.15;color:#ffe9a8;}',
    '.citadel-mech small{display:block;margin-top:2px;font-size:12px;font-weight:700;line-height:1.25;color:#c9d6ee;}',
    '.citadel-empty{display:flex;align-items:center;gap:8px;padding:10px;border-radius:14px;',
    '  background:rgba(10,17,32,.42);border:2px solid rgba(255,255,255,.07);',
    '  font-size:13px;font-weight:700;line-height:1.3;color:#c9d6ee;}',
    '.citadel-empty svg{width:24px;height:24px;flex:none;}'
  ].join('\n'));

  /* Открыть Цитадель: перейти в деревню и показать окно постройки. */
  function openCitadel() {
    const S = Sky.State;
    const th = S && typeof S.th === 'function' ? S.th() : null;
    const openSheet = function () {
      if (!th) return false;
      if (Sky.Village && typeof Sky.Village.openBuilding === 'function') {
        try {
          if (Sky.Village.selected !== undefined) Sky.Village.selected = th.uid;
          Sky.Village.openBuilding(th);
          return true;
        } catch (e) { console.warn('[citadel] open building', e); }
      }
      return false;
    };
    if (!Sky.Scenes || Sky.Scenes.currentName === 'village') {
      if (!openSheet()) {
        if (Sky.UI && Sky.UI.toast) Sky.UI.toast('Цитадель находится в деревне', 'good', 'i-home');
      }
      return true;
    }
    try { Sky.Scenes.go('village'); } catch (e) { /* ignore */ }
    setTimeout(openSheet, 70);
    return true;
  }

  Sky.Citadel = {
    key: SEEN_KEY,
    maybeShow: maybeShow,
    schedule: schedule,
    contentHTML: buildUpgradeHTML,
    open: openCitadel,
    openCitadel: openCitadel
  };

  init();
})();
