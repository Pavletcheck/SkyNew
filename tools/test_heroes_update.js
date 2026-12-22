/* Проверка патруля героев в деревне и серверного достижения «Первый герой»:
   node tools/test_heroes_update.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) pass++;
  else { fail++; console.log('  FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); }
}

const store = {};
const ctx = {
  console, setTimeout, clearTimeout,
  setInterval: () => 0, clearInterval: () => {},
  performance: { now: () => Date.now() },
  localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  },
  document: { addEventListener() {}, getElementById: () => null },
  window: null
};
ctx.window = ctx;
vm.createContext(ctx);
const files = [
  'js/config.js', 'js/core/iso.js', 'js/core/bus.js', 'js/core/scenes.js',
  'js/core/names.js', 'js/core/save_schema.js', 'js/core/rewards.js',
  'js/data/buildings.js', 'js/data/traps.js', 'js/data/units.js',
  'js/data/citadel.js', 'js/data/spells.js', 'js/data/index.js',
  'js/data/econ.js', 'js/core/state.js', 'js/village/village.js'
];
for (const f of files) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const Sky = ctx.window.Sky;
const S = Sky.State;
const V = Sky.Village;
const IDS = ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets'];

S.newGame();
const g = S.game;
g.obstacles = [];
S.th().level = 9;
S.syncHeroUnlocks();
g.army = { knight: 2 };
let roster = V.patrolRoster();
ok('патруль: открытые герои идут первыми в утверждённом порядке',
  roster.slice(0, 5).map(r => r.id).join(',') === IDS.join(',') &&
  roster.slice(0, 5).every(r => r.hero === true && r.level >= 1),
  roster.slice(0, 6).map(r => ({ id: r.id, hero: r.hero, lvl: r.level })));
ok('патруль: обычные войска идут после героев',
  roster[5] && roster[5].id === 'knight' && roster[5].hero === false, roster[5]);

S.newGame();
const g5 = S.game;
g5.obstacles = [];
S.th().level = 5;
S.syncHeroUnlocks();
g5.army = { knight: 2 };
roster = V.patrolRoster();
ok('патруль: на Цитадели 5 гуляют только 3 открытых героя',
  roster.filter(r => r.hero).map(r => r.id).join(',') === IDS.slice(0, 3).join(','),
  roster.filter(r => r.hero).map(r => r.id));

g5.army = { knight: 100 };
roster = V.patrolRoster();
ok('патруль: лимит PATROL_MAX сохранён (<= 28)', roster.length <= 28 && roster.length === 28,
  roster.length);

const hall = g5.buildings.find(b => b.type === 'heroes_hall') ||
  S.place('heroes_hall', 0, 0, true).building;
ok('патруль: герои привязаны к Залу героев',
  !!hall && V.patrolAnchors('heroes_hall').some(b => b.uid === hall.uid),
  V.patrolAnchors('heroes_hall').length);

{
  // Патруль героев вокруг Зала: увеличенный радиус, обход Зала, без застревания.
  S.newGame();
  const gp = S.game;
  gp.obstacles = [];
  S.th().level = 9;
  S.syncHeroUnlocks();
  gp.army = {};
  gp.buildings = gp.buildings.filter(b => b.type === 'citadel' || b.type === 'airship');
  const hallP = S.place('heroes_hall', 8, 20, true).building;
  V.syncPatrol(true);
  const heroesP = V.patrol.filter(u => u.hero);
  const home = V.heroPatrolHome(hallP);
  ok('патруль героев: увеличенный радиус вокруг Зала (кольцо ~2.9–5.2 клетки)',
    !!hallP && heroesP.length === 5 && home.minR >= 2.8 && home.maxR >= 5 &&
    heroesP.every(u => u.home && u.home.maxR === home.maxR &&
      !V._pathBlocked(Math.floor(u.x), Math.floor(u.y), null)),
    { n: heroesP.length, home: home, pos: heroesP.map(u => [u.x, u.y]) });
  const prevPos = heroesP.map(u => ({ x: u.x, y: u.y }));
  const moved = heroesP.map(() => 0);
  const lastTargets = heroesP.map(() => null);
  const changes = heroesP.map(() => 0);
  let minD = Infinity, maxD = 0, blockedHits = 0, inHall = 0;
  for (let i = 0; i < 1800; i++) {
    V.updatePatrol(0.05);
    for (let k = 0; k < heroesP.length; k++) {
      const u = heroesP[k];
      const d = Math.hypot(u.x - home.cx, u.y - home.cy);
      if (d < minD) minD = d;
      if (d > maxD) maxD = d;
      if (V._pathBlocked(Math.floor(u.x), Math.floor(u.y), null)) blockedHits++;
      const gx = Math.floor(u.x), gy = Math.floor(u.y);
      if (gx >= hallP.x && gx < hallP.x + 3 && gy >= hallP.y && gy < hallP.y + 3) inHall++;
      moved[k] += Math.hypot(u.x - prevPos[k].x, u.y - prevPos[k].y);
      prevPos[k].x = u.x; prevPos[k].y = u.y;
      if (u.target && u.target !== lastTargets[k]) { changes[k]++; lastTargets[k] = u.target; }
    }
  }
  ok('патруль героев: 90 с симуляции — не входят в Зал/препятствия и не застревают',
    blockedHits === 0 && inHall === 0 && moved.every(m => m > 4) &&
    changes.some(n => n >= 1) && minD >= home.minR - 0.8 &&
    maxD <= home.maxR + 0.5,
    { blockedHits: blockedHits, inHall: inHall, moved: moved.map(m => +m.toFixed(1)),
      changes: changes, minD: +minD.toFixed(2), maxD: +maxD.toFixed(2) });
}

// Серверное достижение hero1 считает новых героев, а не старых.
const economy = require(path.join(root, 'server', 'economy.js'));
const hero1 = economy.catalog.achievementList.find(a => a.id === 'hero1');
ok('сервер: достижение hero1 есть в каталоге', !!hero1 && typeof hero1.progress === 'function');
if (hero1) {
  const oldSave = { heroes: { king: { level: 5 }, queen: { level: 4 }, prince: { level: 3 } } };
  const newSave = { heroes: { strazh: { level: 2 }, grozoderzhets: { level: 4 } } };
  ok('сервер: hero1 не засчитывает старых king/queen/prince', hero1.progress(oldSave) === 0,
    hero1.progress(oldSave));
  ok('сервер: hero1 считает максимум по новым 5 героям', hero1.progress(newSave) === 4,
    hero1.progress(newSave));
}

// Blender-ассеты новых героев: портреты/иконки в манифесте и подключение иконок в UI.
{
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'assets3d', 'manifest.json'), 'utf8'));
  const block = manifest.heroes_new && manifest.heroes_new.heroes;
  let assetsOk = !!block && Object.keys(block).length === IDS.length;
  if (assetsOk) {
    for (const id of IDS) {
      const h = block[id];
      if (!h || !h.icon || !h.portrait) { assetsOk = false; break; }
      for (const rel of [h.icon, h.portrait]) {
        const f = path.join(root, rel);
        if (!/^assets3d\/heroes_new\/[a-z]+\/(icon|portrait)\.webp$/.test(rel) ||
            !fs.existsSync(f) || fs.statSync(f).size < 5000) { assetsOk = false; break; }
      }
    }
  }
  ok('Blender-ассеты героев: manifest heroes_new + 5 icon/portrait WebP', assetsOk);
  const panels = fs.readFileSync(path.join(root, 'js', 'ui', 'panels.js'), 'utf8');
  ok('UI героев: карточки используют assets3d/heroes_new/<id>/icon.webp с canvas-fallback',
    /assets3d\/heroes_new\//.test(panels) && /uc-hero-img/.test(panels) &&
    /function bindHeroImage/.test(panels) && /uc-art\.has-img canvas\{visibility:hidden;\}/.test(panels));
}

// Компактные карточки Зала героев и модалка «Подробнее».
{
  const panelsSrc = fs.readFileSync(path.join(root, 'js', 'ui', 'panels.js'), 'utf8');
  ok('UI героев: нет разметки/стилей DPS-HP-статов, длинных пассивок и способностей на карточке',
    !/uc-hero-stats/.test(panelsSrc) && !/uc-passive/.test(panelsSrc) && !/uc-ability/.test(panelsSrc));
  ok('UI героев: сетка 2 колонки на узких и 5 в ряд на широких, компактные кнопки/подробности',
    /\.heroes-grid\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/.test(panelsSrc) &&
    /@media \(min-width:760px\)\{\.heroes-grid\{grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/.test(panelsSrc) &&
    /\.uc-hero-more\{/.test(panelsSrc) && /\.hero-det\{/.test(panelsSrc) &&
    /\.hero-card \.uc-btns \.btn\{height:38px;min-height:38px;/.test(panelsSrc));

  const toasts = [];
  const styles = {};
  const busHandlers = {};
  const upgradeCalls = [];
  let mockTh = 5;
  let mockAltar = 3;
  let mockGems = 100;
  let syncCalls = 0;
  let formatTime = function (sec) { return Math.ceil(sec) + 'с'; };

  const pctx = {
    console,
    setTimeout: function () { return 0; },
    clearTimeout: function () {},
    setInterval: function () { return 1; },
    clearInterval: function () {},
    requestAnimationFrame: function () { return 0; },
    addEventListener: function () {},
    navigator: {},
    performance: { now: function () { return Date.now(); } },
    document: {
      body: {
        classList: { toggle: function () {}, add: function () {}, remove: function () {}, contains: function () { return false; } },
        contains: function () { return false; },
        appendChild: function () {}
      },
      getElementById: function () { return null; },
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
      createElement: function () {
        return {
          style: {},
          classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } },
          setAttribute: function () {}, removeAttribute: function () {},
          appendChild: function () {}, addEventListener: function () {},
          querySelector: function () { return null; }, querySelectorAll: function () { return []; }
        };
      },
      addEventListener: function () {}, removeEventListener: function () {}
    }
  };
  pctx.window = pctx;
  vm.createContext(pctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/data/units.js'), 'utf8'), pctx, { filename: 'js/data/units.js' });
  const PSky = pctx.Sky;
  PSky.Config = { MAX_TH: 10 };
  PSky.Bus = {
    on: function (name, fn) { (busHandlers[name] = busHandlers[name] || []).push(fn); return function () {}; },
    emit: function (name, payload) { (busHandlers[name] || []).forEach(function (fn) { fn(payload); }); }
  };
  PSky.Audio = { play: function () {} };
  PSky.Data.buildings = { citadel: { name: 'Цитадель' } };
  const heroLevels = { strazh: 2, ohotnica: 1, iskrozhrets: 1, klinok: 0, grozoderzhets: 0 };
  const heroGame = {
    heroes: {
      strazh: { level: 2, upgrading: false },
      ohotnica: { level: 1, upgrading: true, upTo: 2, upEnd: Date.now() + 600000, upTime: 900000 },
      iskrozhrets: { level: 1 },
      klinok: { level: 0 },
      grozoderzhets: { level: 0 }
    }
  };
  PSky.State = {
    game: heroGame,
    heroIds: function () { return IDS.slice(); },
    syncHeroUnlocks: function () { syncCalls++; return false; },
    heroLevel: function (id) { return heroLevels[id] || 0; },
    heroAltarLevel: function () { return mockAltar; },
    isBuildingUpgrading: function () { return false; },
    thLevel: function () { return mockTh; },
    amount: function (cur) { return cur === 'gems' ? mockGems : 0; },
    canAfford: function () { return true; },
    formatNumber: function (n) { return String(Math.round(Number(n) || 0)); },
    formatTime: function (sec) { return formatTime(sec); },
    heroRecoverLeft: function (id) { return id === 'iskrozhrets' ? 125 : 0; },
    heroRestLeft: function (id) { return id === 'iskrozhrets' ? 125 : 0; },
    heroAbilityCooldownLeft: function (id) { return id === 'iskrozhrets' ? 125 : 0; },
    heroAbilityCooldown: function () { return 1800; },
    heroUpgradeLeft: function (id) { return id === 'ohotnica' ? 600 : 0; },
    heroBoostCost: function () { return 15; },
    heroUpgradeCost: function (lvl) { return lvl === 3 ? 80000 : 6800; },
    heroUpgradeTime: function () { return 1800; },
    upgradeHero: function (id) { upgradeCalls.push(id); return { ok: true, job: { id: id, instant: false } }; }
  };
  PSky.UI = {
    _style: function (id, css) { styles[id] = String(css); },
    _icon: function (id) { return '<svg data-i="' + id + '"></svg>'; },
    toast: function (text, kind) { toasts.push({ text: text, kind: kind }); },
    refresh: function () {}
  };
  vm.runInContext(panelsSrc, pctx, { filename: 'js/ui/panels.js' });
  const PUI = PSky.UI;

  let lastOpts = null;
  let panelMoreBtn = null;
  let panelCard = null;
  const fakePanel = function (opts) {
    const body = { innerHTML: opts.bodyHTML || '' };
    return {
      isConnected: true,
      querySelector: function (sel) { return sel === '.modal-body' ? body : null; },
      querySelectorAll: function (sel) {
        if (sel === '[data-hero-more]') return panelMoreBtn ? [panelMoreBtn] : [];
        if (sel === '[data-hero]') return panelCard ? [panelCard] : [];
        return [];
      }
    };
  };
  PUI.modal = function (opts) { lastOpts = opts; return fakePanel(opts); };

  PUI.openHeroes();
  const body = (lastOpts && lastOpts.bodyHTML) || '';
  ok('Зал героев: открывается, вызывает syncHeroUnlocks и показывает 5 героев в утверждённом порядке',
    lastOpts && lastOpts.title === 'Зал героев' && syncCalls >= 1 &&
    (body.match(/data-hero="/g) || []).length === 5 &&
    IDS.every(function (id, i) {
      const pos = body.indexOf('data-hero="' + id + '"');
      const prev = i === 0 ? 0 : body.indexOf('data-hero="' + IDS[i - 1] + '"');
      return pos > 0 && (i === 0 || pos > prev);
    }), lastOpts && lastOpts.title);
  ok('карточка героя: роль, имя способности без описаний, уровень/макс, «Подробнее»',
    /class="uc-hero-role">Танк · ближний бой</.test(body) &&
    /class="uc-hero-role">Стрелок · дальний</.test(body) &&
    /class="uc-hero-role">Маг · огонь</.test(body) &&
    /class="uc-hero-role">Ассасин · ближний</.test(body) &&
    /class="uc-hero-role">Маг · воздух</.test(body) &&
    /class="uc-hero-ab">⚡<span>Несокрушимый бастион<\/span>/.test(body) &&
    /Уровень 2 \/ 5/.test(body) &&
    (body.match(/data-hero-more="/g) || []).length === 5 &&
    /data-hero-more="strazh"[\s\S]*?<span>Подробнее<\/span>/.test(body));
  ok('карточка героя: нет DPS/HP-цифр и длинных описаний пассивки/способности',
    !/\bDPS\b/.test(body) && !/\bHP\b/.test(body) &&
    !/Получает на 20% меньше/.test(body) && !/8 сек: щит 35%/.test(body) &&
    !/class="uc-hero-stats"/.test(body) && !/class="uc-passive"/.test(body) && !/class="uc-ability"/.test(body));
  ok('карточка героя: статусы закрыт / улучшение / восстановление / откат с data-атрибутами',
    /class="uc-lock"/.test(body) && /Закрыт · Цитадель 7/.test(body) && />Цитадель 7<\/button>/.test(body) &&
    /data-hup="ohotnica"/.test(body) && /data-hup-time/.test(body) && /data-hup-bar/.test(body) &&
    /data-hup-boost="ohotnica"/.test(body) && /data-hup-cost/.test(body) &&
    /data-rest="iskrozhrets"/.test(body) && /data-cd="iskrozhrets"/.test(body));
  ok('карточка восстанавливающегося героя: кнопка отключена «Восстановление»',
    /class="btn btn-primary uc-add poor" disabled>Восстановление<\/button>/.test(body),
    (body.match(/uc-add[^>]*>[^<]*<\/button>/g) || []).slice(0, 3));
  ok('карточка героя: кнопка улучшения с ценой золотом и эфиром и временем',
    /class="uc-hero-meta"/.test(body) && /class="uc-cost gold"/.test(body) &&
    /class="uc-cost elixir"/.test(body) && /40000/.test(body) &&
    /30м/.test(body) && /Улучшить/.test(body));

  // «Максимум» на 10 уровне.
  mockTh = 10;
  heroLevels.strazh = 10;
  PUI.openHeroes();
  const maxBody = (lastOpts && lastOpts.bodyHTML) || '';
  ok('карточка героя: на максимуме — «Максимум» и уровень 10 / 10',
    /Уровень 10 \/ 10/.test(maxBody) && /Максимум/.test(maxBody));
  mockTh = 5;
  heroLevels.strazh = 2;

  // Без Зала героев показываем требование.
  mockAltar = 0;
  PUI.openHeroes();
  const noHallBody = (lastOpts && lastOpts.bodyHTML) || '';
  ok('Зал героев: без постройки показывает «Построй Зал героев» и «Нужен Зал»',
    /Сначала построй <b>Зал героев<\/b>/.test(noHallBody) &&
    /Построй Зал героев/.test(noHallBody) && /Нужен Зал/.test(noHallBody));
  mockAltar = 3;

  // Кнопка «Подробнее» открывает модалку с полной информацией.
  let moreClick = null;
  panelMoreBtn = {
    getAttribute: function (k) { return k === 'data-hero-more' ? 'strazh' : null; },
    addEventListener: function (type, fn) { if (type === 'click') moreClick = fn; }
  };
  PUI.openHeroes();
  ok('кнопка «Подробнее» привязана в bindHeroesPanel', typeof moreClick === 'function');
  if (moreClick) moreClick({ stopPropagation: function () {} });
  const detOpts = lastOpts || {};
  const detBody = detOpts.bodyHTML || '';
  ok('«Подробнее» открывает модалку героя с ролью, статами, пассивкой, способностью и откатом',
    detOpts.title === 'Страж Цитадели' &&
    /class="hero-det"/.test(detBody) && /Танк · ближний бой/.test(detBody) &&
    /DPS<\/span><b>50/.test(detBody) && /HP<\/span><b>728/.test(detBody) &&
    /→/.test(detBody) &&
    /Пассивка · Каменная плоть/.test(detBody) && /Получает на 20% меньше урона/.test(detBody) &&
    /Способность · Несокрушимый бастион/.test(detBody) && /8 сек: щит 35% макс\. HP/.test(detBody) &&
    /Откат: 30м/.test(detBody));
  ok('«Подробнее»: стоимость золотом/эфиром и время следующего уровня + кнопка «Назад» к Залу героев',
    /40000/.test(detBody) && /class="uc-cost gold"/.test(detBody) &&
    /class="uc-cost elixir"/.test(detBody) && /30м/.test(detBody) &&
    /Уровень 3/.test(detBody) &&
    Array.isArray(detOpts.actions) &&
    detOpts.actions.some(function (a) { return a.label === 'Назад' && typeof a.onClick === 'function'; }));
  const backAct = Array.isArray(detOpts.actions) ? detOpts.actions.filter(function (a) { return a.label === 'Назад'; })[0] : null;
  if (backAct) backAct.onClick({});
  ok('«Подробнее»: «Назад» возвращает в Зал героев', lastOpts && lastOpts.title === 'Зал героев');

  // Кнопка улучшения по-прежнему вызывает upgradeHero.
  panelMoreBtn = null;
  let addClick = null;
  const fakeAdd = {
    disabled: false,
    addEventListener: function (type, fn) { if (type === 'click') addClick = fn; }
  };
  panelCard = {
    getAttribute: function (k) { return k === 'data-hero' ? 'strazh' : null; },
    querySelector: function (sel) {
      if (sel === '.uc-add') return fakeAdd;
      return null;
    }
  };
  PUI.openHeroes();
  const before = upgradeCalls.length;
  if (addClick) addClick({ stopPropagation: function () {} });
  ok('карточка героя: кнопка «Улучшить» вызывает Sky.State.upgradeHero и показывает тост',
    typeof addClick === 'function' && upgradeCalls.length === before + 1 &&
    upgradeCalls[upgradeCalls.length - 1] === 'strazh' &&
    toasts.some(function (t) { return /Герой отправился на улучшение/.test(t.text); }),
    { calls: upgradeCalls, toasts: toasts.slice(-2) });

  ok('UI героев: подсказка про макс. уровень = Цитадель и пороги 1/3/5/7/9 сохранена',
    /Макс\. уровень = уровень Цитадели/.test(body) && /1\/3\/5\/7\/9/.test(body));
  ok('UI героев: стили карточек/деталей зарегистрированы через UI._style',
    /\.heroes-grid\{/.test(styles.panels || '') && /\.hero-det\{/.test(styles.panels || ''));
}

if (fail) {
  console.log('test_heroes_update: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_heroes_update: ' + pass + ' passed, 0 failed');
