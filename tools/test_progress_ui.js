#!/usr/bin/env node
/* Проверка единого хаба «Прогресс», достижений и интеграции с Sky.Progress:
 *   node tools/test_progress_ui.js
 * Без браузера: DOM-мок + реальные rewards.js / progress.js / achievements.js /
 * quests.js / progress_panel.js в VM.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

let pass = 0;
let fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}

class FakeEl {
  constructor(tag) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.style = {};
    this.dataset = {};
    this.attrs = {};
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
    this.scrollTop = 0;
    this._children = [];
    this._classes = new Set();
    this._listeners = {};
    this.isConnected = true;
    this._inner = '';
    const self = this;
    this.classList = {
      add: function (c) { self._classes.add(c); },
      remove: function (c) { self._classes.delete(c); },
      contains: function (c) { return self._classes.has(c); },
      toggle: function (c, force) {
        const on = force === undefined ? !self._classes.has(c) : !!force;
        if (on) self._classes.add(c); else self._classes.delete(c);
        return on;
      }
    };
  }
  get className() { return Array.from(this._classes).join(' '); }
  set className(v) { this._classes = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
  get innerHTML() { return this._inner; }
  set innerHTML(html) { this._inner = String(html || ''); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
  appendChild(el) { this._children.push(el); if (el) el.parentNode = this; return el; }
  removeChild(el) { this._children = this._children.filter(function (x) { return x !== el; }); return el; }
  contains() { return false; }
  focus() {}
  querySelector(sel) {
    if (sel === '.modal-body') return this._body || null;
    if (sel && sel.indexOf('data-pg-sec') >= 0) return null;
    return null;
  }
  querySelectorAll() { return []; }
}

// --- окружение ---
const toasts = [];
let progressRefreshCalls = 0;
let hudRefreshCalls = 0;
let modalCalls = [];
let lastPanel = null;
let lastBody = null;
let defenseOpenCalls = 0;
const pvpCalls = [];
const sceneCalls = [];
const pveCalls = [];
let citadelCalls = 0;

const document = {
  readyState: 'complete',
  head: { appendChild() {} },
  documentElement: { appendChild() {} },
  body: new FakeEl('body'),
  activeElement: null,
  addEventListener() {},
  getElementById() { return null; },
  querySelector() { return null; },
  createElement(tag) { return new FakeEl(tag); }
};

const busHandlers = {};
const Sky = {
  Config: { MAX_TH: 10 },
  Bus: {
    on(name, fn) { (busHandlers[name] = busHandlers[name] || []).push(fn); },
    emit(name, e) { (busHandlers[name] || []).forEach(function (fn) { fn(e); }); }
  },
  Data: {
    buildings: { citadel: { name: 'Цитадель' } },
    units: { strazh: { name: 'Страж Цитадели' } }
  },
  UI: {
    _icon(id) { return '<svg><use href="#i-' + id + '"/></svg>'; },
    _style() {},
    toast(text, kind) { toasts.push({ text: text, kind: kind }); },
    refresh() { hudRefreshCalls++; },
    _progressRefresh() { progressRefreshCalls++; },
    closeModal() {
      if (lastPanel) lastPanel.isConnected = false;
      lastPanel = null;
      lastBody = null;
    },
    modal(opts) {
      modalCalls.push(opts);
      const panel = new FakeEl('div');
      panel.className = 'modal panel';
      const body = new FakeEl('div');
      body.className = 'modal-body';
      body._inner = String(opts.bodyHTML || '');
      panel._body = body;
      panel._opts = opts;
      lastPanel = panel;
      lastBody = body;
      return panel;
    },
    openDefense() { defenseOpenCalls++; }
  },
  Pvp: {
    openRecon() { pvpCalls.push('recon'); },
    openJournal() { pvpCalls.push('journal'); },
    formatLeft(ms) { return Math.ceil((ms || 0) / 60000) + 'м'; }
  },
  Citadel: { open() { citadelCalls++; } },
  Scenes: {
    currentName: 'village',
    go(name, params) { sceneCalls.push({ name: name, params: params }); return { ok: true }; }
  },
  Defense: { open() { defenseOpenCalls++; } }
};
Sky.Pve = {
  list: Array.from({ length: 50 }, function (_, i) { return { id: i + 1 }; }),
  levels: {
    5: { id: 5, name: 'Грозовой пик', regionName: 'Остров 1' },
    10: { id: 10, name: 'Врата', regionName: 'Остров 2' }
  },
  totalStars() {
    let n = 0;
    for (const k in game.pve.stars) n += Number(game.pve.stars[k]) || 0;
    return n;
  },
  nextStatus() {
    return { id: 7, levelName: 'Тропа', regionName: 'Остров 2', needTH: 2, ok: false,
      allDone: false, reason: 'Пройди уровень 6', code: 'prev' };
  },
  openLevel(id) { pveCalls.push({ name: 'openLevel', id: id }); },
  returnToMap() { pveCalls.push({ name: 'returnToMap' }); }
};
Sky.Leagues = {
  list: [
    { id: 'meadows', name: 'Лига Бриза', min: 0, color: '#7bd389', reward: 0 },
    { id: 'cliffs', name: 'Лига Ветров', min: 400, color: '#8fc7e8', reward: 5 },
    { id: 'storms', name: 'Лига Гроз', min: 1000, color: '#a78bfa', reward: 7 },
    { id: 'sky', name: 'Небесная лига', min: 1800, color: '#ffd257', reward: 10 },
    { id: 'legend', name: 'Легенды небес', min: 3000, color: '#ff9a88', reward: 15 }
  ],
  progress(trophies) {
    return Sky.Progress.leagueProgress(trophies);
  }
};

// --- состояние игры ---
let orderPicked = null;
let orderProgress = 0;
let orderClaimed = false;
const dailyReady = { collect: true, train: false, win: false, battles: true };
const dailyClaimed = { collect: false, train: false, win: true, battles: false };
const orderDefs = [
  { id: 'raid', title: 'Дерзкий налёт', desc: 'Выиграй 2 боя', icon: 'swords', goal: 2, reward: 6, bonus: { currency: 'gold', amount: 1250 } },
  { id: 'build', title: 'Большая стройка', desc: 'Подними 2 уровня зданий', icon: 'hammer', goal: 2, reward: 5 },
  { id: 'harvest', title: 'Богатый улов', desc: 'Собери 1500 ресурсов', icon: 'gold', goal: 1500, reward: 4 }
];
const game = {
  name: 'Атлант',
  avatar: 'unit:strazh',
  xp: 250,
  resources: { gems: 0, gold: 0, elixir: 0, dark: 0 },
  buildings: [{ type: 'citadel', level: 5, uid: 1 }],
  army: {},
  attackLog: [],
  stats: { attacks: 2, wins: 2, stars: 4, lootGold: 100, lootElixir: 50, troopsTrained: 10, obstacles: 0 },
  pve: { stars: { 5: 3, 6: 1 } },
  trophies: 450,
  builders: 3,
  defenseLog: [{ id: 1, real: true, seen: false, stars: 1, repelled: true }],
  defenseStars: 1,
  raidsRepelled: 1,
  quests: { claimed: {} },
  achievements: { first_battle: 123, th2: 456, cups100: 789 },
  rewardLedger: {},
  xpAwards: {}
};
const state = {
  game: game,
  amount(cur) { return game.resources[cur] || 0; },
  formatNumber(n) { return String(Math.round(Number(n) || 0)); },
  xpInfo() { return { level: 4, xp: game.xp, into: 50, need: 100, pct: 50, max: false }; },
  thLevel() { return 5; },
  citadelGate(targetTH) {
    const t = Math.max(2, targetTH | 0);
    const bossId = (t - 1) * 5;
    const stars = (game.pve.stars[bossId] | 0) || 0;
    return {
      targetTH: t, bossId: bossId, need: 3, stars: stars, starsNeed: 3,
      maxed: 3, maxedNeed: 3, ok: true, enforced: true, errors: []
    };
  },
  dailyTasks(weekly) {
    if (weekly) {
      return [{ id: 'battles', title: 'Проведи 5 боёв', icon: 'swords', goal: 5, reward: 4,
        currency: 'gems', progress: 5, claimed: dailyClaimed.battles, ready: dailyReady.battles && !dailyClaimed.battles }];
    }
    return [
      { id: 'collect', title: 'Собери 300 ресурсов', icon: 'gold', goal: 300, reward: 1,
        currency: 'gems', progress: 300, claimed: dailyClaimed.collect, ready: dailyReady.collect && !dailyClaimed.collect },
      { id: 'train', title: 'Обучи 5 войск', icon: 'shield', goal: 5, reward: 1,
        currency: 'gems', progress: 2, claimed: dailyClaimed.train, ready: false },
      { id: 'win', title: 'Победи в 1 бою', icon: 'swords', goal: 1, reward: 1,
        currency: 'gems', progress: 1, claimed: dailyClaimed.win, ready: false }
    ];
  },
  dailyClaimableCount() {
    return this.dailyTasks(false).concat(this.dailyTasks(true)).filter(function (t) { return t.ready && !t.claimed; }).length;
  },
  dailyOrder() {
    if (!orderPicked) return { picked: false, choices: orderDefs };
    const def = orderDefs.find(function (d) { return d.id === orderPicked; });
    return {
      picked: true, def: def, progress: orderProgress, goal: def.goal,
      ready: orderProgress >= def.goal && !orderClaimed, claimed: orderClaimed
    };
  },
  pickDailyOrder(id) {
    const def = orderDefs.find(function (d) { return d.id === id; });
    if (!def) return { ok: false, error: 'Нет такого приказа' };
    if (orderPicked) return { ok: false, error: 'Приказ уже выбран' };
    orderPicked = id;
    orderProgress = 0;
    return { ok: true, def: def };
  },
  claimDailyOrder() {
    if (!orderPicked) return { ok: false, error: 'Сначала выбери приказ' };
    if (orderProgress < 2 || orderClaimed) return { ok: false, error: 'Ещё не готово' };
    const def = orderDefs.find(function (d) { return d.id === orderPicked; });
    orderClaimed = true;
    game.resources.gems += def.reward;
    return { ok: true, reward: def.reward };
  },
  dailyClaim(id, weekly) {
    const list = this.dailyTasks(weekly);
    const t = list.find(function (x) { return x.id === id; });
    if (!t || t.claimed || !t.ready) return { ok: false, error: 'Не готово' };
    const bag = weekly ? dailyClaimed : dailyClaimed;
    bag[id] = true;
    game.resources.gems += t.reward;
    return { ok: true, reward: t.reward, currency: 'gems' };
  },
  dailyRefresh() {},
  changed() {},
  awardXp(amount, key) {
    if (key && game.xpAwards[key]) return 0;
    if (key) game.xpAwards[key] = 1;
    game.xp += amount;
    return amount;
  },
  armyCap() { return 50; },
  armyUsed() { return 20; },
  trainingUsed() { return 30; },
  spellFactoryLevel() { return 0; },
  heroLevel() { return 0; },
  unseenRaids() { return 1; },
  defenseUnlocked() { return true; },
  shieldLeft() { return 0; },
  quietStatus() { return { active: true, left: 3600000 }; },
  defenseSummary() { return { rating: 100, defenses: 5, walls: 10, traps: 2 }; }
};
Sky.State = state;

const ctx = {
  window: null,
  console: console,
  document: document,
  Sky: Sky,
  setTimeout: function () { return 0; },
  clearTimeout: function () {},
  requestAnimationFrame: function (fn) { try { fn(); } catch (e) { console.error(e); } return 0; },
  addEventListener: function () {}
};
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['js/core/rewards.js', 'js/core/progress.js', 'js/ui/achievements.js', 'js/ui/quests.js', 'js/ui/progress_panel.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}

function bodyHTML() { return (lastBody && lastBody.innerHTML) || ''; }
function target(attrs) {
  const t = {
    disabled: !!attrs.disabled,
    closest() { return t; },
    getAttribute(k) { return k in attrs ? attrs[k] : null; }
  };
  return t;
}
function click(attrs) {
  ok('modal body click handler attached', !!(lastBody && lastBody._listeners.click && lastBody._listeners.click[0]));
  if (!lastBody || !lastBody._listeners.click || !lastBody._listeners.click[0]) return;
  lastBody._listeners.click[0]({ target: target(attrs), preventDefault() {}, stopPropagation() {} });
}

// --- 1. Достижения: чистая экономика и исправленные баги ---
const A = Sky.Achievements;
ok('достижений 24', A.total === 24 && A.list.length === 24, A.total);
ok('сумма наград 53 алмаза', A.totalReward === 53, A.totalReward);
ok('дубли first_battle/th2/cups100 убраны',
  !A.list.some(function (a) { return a.id === 'first_battle' || a.id === 'th2' || a.id === 'cups100'; }));
ok('старые ID в сейве игнорируются (earnedCount=0)', A.earnedCount() === 0, A.earnedCount());
ok('stars100 считает звёзды Похода', A.progress('stars100') === 4, A.progress('stars100'));
ok('perfect = 3★ на уровне Похода из pve.stars', A.progress('perfect') === 3, A.progress('perfect'));
ok('army_full = armyUsed+trainingUsed >= armyCap', A.progress('army_full') === 1, A.progress('army_full'));
const spell = A.list.find(function (a) { return a.id === 'spell_cauldron'; });
ok('«Фабрика чар» переименована в «Котёл чар»', spell && spell.title === 'Котёл чар', spell && spell.title);
const builderAch = A.list.find(function (a) { return a.id === 'builder1'; });
ok('builder1 = «Третья бригада»', builderAch && builderAch.title === 'Третья бригада' &&
  A.progress(builderAch) === 1, builderAch && builderAch.title);
ok('подсказка Цитадели: «Нужна Цитадель 8»',
  /Нужна Цитадель 8/.test(A.hint(A.list.find(function (a) { return a.id === 'th8'; }), 5)),
  A.hint(A.list.find(function (a) { return a.id === 'th8'; }), 5));
ok('ready-достижения: th5, perfect, repel1, army_full, builder1 = 5',
  A.claimableCount() === 5, A.claimable().map(function (a) { return a.id; }));

// --- 2. Бейджи Progress совпадают с хабом ---
// 2 готовых дела Совета + 5 достижений (12 алмазов) = 7 наград.
const badges0 = Sky.Progress.badges();
ok('Progress.badges: rewardsTotal = 7, council = 2, ach = 5',
  badges0.rewardsTotal === 7 && badges0.councilCount === 2 && badges0.achCount === 5 &&
  badges0.orderUnpicked === true, badges0);
const uiBadges0 = Sky.UI._progressBadges();
ok('UI._progressBadges нормализует счётчики', uiBadges0.total === 7 && uiBadges0.council === 2 &&
  uiBadges0.achievements === 5 && uiBadges0.orderUnpicked === true, uiBadges0);

// --- 3. Хаб «Сейчас» ---
ok('UI.openProgress(now) открывает модалку', Sky.UI.openProgress('now') === true && modalCalls.length === 1);
const initOpts = modalCalls[0];
ok('заголовок «Прогресс»', initOpts.title === 'Прогресс');
ok('у модалки «Прогресс» нет лишней нижней кнопки «Понятно»',
  Array.isArray(initOpts.actions) && initOpts.actions.length === 0, initOpts.actions);
let html = bodyHTML();
ok('4 вкладки с role=tab и aria-selected + roving tabindex', (html.match(/role="tab"/g) || []).length === 4 &&
  /aria-selected="true"[^>]*data-pg-tab="now"/.test(html) && /data-pg-tab="quests"/.test(html) &&
  /data-pg-tab="rewards"/.test(html) && /data-pg-tab="battles"/.test(html) &&
  /tabindex="0"[^>]*data-pg-tab="now"/.test(html) && /tabindex="-1"[^>]*data-pg-tab="quests"/.test(html), html.slice(0, 600));
ok('бейджи вкладок скрыты от скринридера, а aria-label осмысленный',
  /aria-label="Награды, доступно 5"/.test(html) && /aria-label="Задания, доступно 2"/.test(html) &&
  /class="pg-tab-badge[^"]*" aria-hidden="true"/.test(html), html.slice(0, 900));
ok('шапка: имя, уровень, XP, следующая награда',
  /Атлант/.test(html) && /Ур\. 4/.test(html) && /Следующая награда/.test(html));
ok('блок «Готово к получению»: 7 наград и +17 алмазов',
  /Готово к получению/.test(html) && /Наград: 7/.test(html) && /\+17 алмазов/.test(html));
ok('в «Сейчас» нет дубликата Приказа дня', !/data-pg-action="order-pick"/.test(html) && !/data-pg-sec="order"/.test(html));
ok('карточка «Испытание Цитадели» с боссом и зданиями',
  /Испытание Цитадели/.test(html) && /К боссу/.test(html) && /К Цитадели/.test(html) &&
  /Здания на максимуме/.test(html));
ok('рейтинг: переключатель периода и фильтр Цитадели в «Сейчас»',
  /data-pg-action="lb-scope"/.test(html) && /data-scope="week"/.test(html) &&
  /data-pg-control="lb-th"/.test(html) && /Все Цитадели/.test(html) &&
  /data-pg-sec="leaderboard"/.test(html));

// --- 3b. Клавиатурная навигация по вкладкам (Left/Right/Home/End) ---
function keydownTab(tab, key) {
  ok('modal body keydown handler attached', !!(lastBody && lastBody._listeners.keydown && lastBody._listeners.keydown[0]));
  if (!lastBody || !lastBody._listeners.keydown || !lastBody._listeners.keydown[0]) return;
  const t = { closest() { return t; }, getAttribute(k) { return k === 'data-pg-tab' ? tab : null; } };
  lastBody._listeners.keydown[0]({ key: key, target: t, preventDefault() {}, stopPropagation() {} });
}
keydownTab('now', 'ArrowRight');
html = bodyHTML();
ok('стрелка вправо переключает «Сейчас» → «Задания»', /aria-selected="true"[^>]*data-pg-tab="quests"/.test(html));
keydownTab('quests', 'End');
html = bodyHTML();
ok('End переключает на последнюю вкладку «Бои»', /aria-selected="true"[^>]*data-pg-tab="battles"/.test(html));
keydownTab('battles', 'Home');
html = bodyHTML();
ok('Home возвращает на «Сейчас»', /aria-selected="true"[^>]*data-pg-tab="now"/.test(html));
keydownTab('now', 'ArrowLeft');
html = bodyHTML();
ok('стрелка влево зацикливает «Сейчас» → «Бои»', /aria-selected="true"[^>]*data-pg-tab="battles"/.test(html));
click({ 'data-pg-tab': 'now' });

// --- 4. Вкладка «Задания» ---
click({ 'data-pg-tab': 'quests' });
html = bodyHTML();
ok('вкладка Задания активна', /aria-selected="true"[^>]*data-pg-tab="quests"/.test(html));
ok('Приказ дня живёт в «Заданиях»: 3 крупных варианта выбора и один блок',
  (html.match(/data-pg-action="order-pick"/g) || []).length === 3 &&
  (html.match(/data-pg-sec="order"/g) || []).length === 1);
ok('Дела Совета: 3 дневных + 1 недельное', (html.match(/class="pg-task/g) || []).length >= 4 &&
  /Дела Совета/.test(html) && /Забрать \+1/.test(html) && /В процессе/.test(html) && /Готово/.test(html));
ok('Обучение: 5 шагов, пока не пройдено', /Обучение/.test(html) && /Шаг 1 из 5/.test(html) && /Шаг 5 из 5/.test(html));
ok('в заданиях нет под-вкладок и кнопки «Скрыть»', !/Скрыть/.test(html) && !/data-qtab/.test(html));

// выбор приказа прямо из заданий
click({ 'data-pg-action': 'order-pick', 'data-id': 'raid' });
ok('приказ выбран', orderPicked === 'raid');
html = bodyHTML();
ok('активный приказ показывает прогресс и награду', /Дерзкий налёт/.test(html) && /0 \/ 2/.test(html) && /\+6/.test(html));
ok('бейдж «Сейчас»/вкладок обновился (без приказа готового: 7)',
  Sky.UI._progressBadges().total === 7 && Sky.UI._progressBadges().orderUnpicked === false);

// --- 5. Вкладка «Награды» ---
click({ 'data-pg-tab': 'rewards' });
html = bodyHTML();
ok('шапка наград: Собрано 0/24, Готово 5 · +12 алмазов',
  /Собрано 0\/24/.test(html) && /Готово 5 · \+12 алмазов/.test(html));
ok('фильтры: Все/Цитадель/Бои/Богатство/Армия/Деревня',
  ['Все', 'Цитадель', 'Бои', 'Богатство', 'Армия', 'Деревня'].every(function (n) { return html.indexOf(n) >= 0; }));
ok('сначала «можно забрать»: первая карточка с кнопкой «Забрать»',
  /pg-ach ready/.test(html) && /data-pg-action="claim-ach"/.test(html));
ok('Котёл чар и Третья бригада в списке', /Котёл чар/.test(html) && /Третья бригада/.test(html));
ok('неготовые показывают причину/«Ещё N»',
  /Нужна Цитадель 8/.test(html) && /Ещё \d+/.test(html));

// фильтр «Бои»
click({ 'data-pg-action': 'ach-filter', 'data-filter': 'battles' });
html = bodyHTML();
ok('фильтр Бои оставляет только боевые достижения',
  /Три звезды/.test(html) && !/Цитадель 5/.test(html) && !/Котёл чар/.test(html));
click({ 'data-pg-action': 'ach-filter', 'data-filter': 'all' });

// забрать одно достижение (builder1: +2 алмаза, +5 опыта)
const gemsBefore = game.resources.gems;
const xpBefore = game.xp;
click({ 'data-pg-action': 'claim-ach', 'data-id': 'builder1' });
ok('достижение builder1 получено', !!game.achievements.builder1);
ok('+2 алмаза и +5 опыта за достижение',
  game.resources.gems === gemsBefore + 2 && game.xp === xpBefore + 5,
  { gems: game.resources.gems, xp: game.xp });
ok('начисление записано в rewardLedger', !!game.rewardLedger['ach:builder1']);
ok('тост о награде и опыте', toasts.some(function (t) { return /\+2 алмазов! \+5 опыта/.test(t.text); }));
html = bodyHTML();
ok('после получения «Собрано 1/24» и «Готово 4»', /Собрано 1\/24/.test(html) && /Готово 4/.test(html));

// --- 6. Вкладка «Бои» ---
click({ 'data-pg-tab': 'battles' });
html = bodyHTML();
ok('Арена: кубки, лига, пороги и награды лиг',
  /Арена/.test(html) && /Лига Ветров/.test(html) && /400/.test(html) && /1000/.test(html) &&
  /1800/.test(html) && /3000/.test(html) && /\+5/.test(html) && /\+7/.test(html) &&
  /\+10/.test(html) && /\+15/.test(html));
ok('формула кубков: 2–3★ / 1★ / −8', /2–3★/.test(html) && /1★/.test(html) && /−8/.test(html));
ok('Поход: звёзды 4/150 и кнопка «На карту»', /Поход/.test(html) && /4 \/ 150/.test(html) && /На карту/.test(html));
ok('Защита: тихий час, новые бури, журнал', /Защита/.test(html) && /Тихий час/.test(html) &&
  /Новых: 1/.test(html) && /Журнал бурь/.test(html));

// навигационные кнопки
click({ 'data-pg-action': 'arena' });
ok('«На арену» вызывает Sky.Pvp.openRecon', pvpCalls[pvpCalls.length - 1] === 'recon');
Sky.UI.openProgress('battles');
click({ 'data-pg-action': 'battle-journal' });
ok('«Журнал боёв» вызывает Sky.Pvp.openJournal', pvpCalls[pvpCalls.length - 1] === 'journal');
Sky.UI.openProgress('battles');
click({ 'data-pg-action': 'map' });
ok('«На карту» вызывает Sky.Pve.returnToMap', pveCalls.some(function (c) { return c.name === 'returnToMap'; }));
Sky.UI.openProgress('battles');
click({ 'data-pg-action': 'go-boss', 'data-level': '10' });
ok('«К боссу» ведёт в Поход к уровню босса',
  sceneCalls.some(function (c) { return c.name === 'campaign' && c.params && c.params.level === 10; }));
Sky.UI.openProgress('battles');
click({ 'data-pg-action': 'go-citadel' });
ok('«К Цитадели» вызывает Sky.Citadel.open', citadelCalls === 1);
Sky.UI.openProgress('battles');
click({ 'data-pg-action': 'defense-journal' });
ok('«Журнал бурь» вызывает UI.openDefense', defenseOpenCalls >= 1);

// --- 7. «Забрать всё» через Sky.Progress.claimAllRewards ---
orderProgress = 2; // приказ готов
Sky.UI.openProgress('quests');
html = bodyHTML();
ok('готовый приказ показывает кнопку «Забрать +6» в «Заданиях»', /data-pg-action="order-claim"/.test(html) && /Забрать \+6/.test(html));
Sky.UI.openProgress('now');
const gemsBeforeAll = game.resources.gems;
const xpBeforeAll = game.xp;
click({ 'data-pg-action': 'claim-all' });
// осталось: 2 дела (1+4=5) + 4 достижения (4+3+1+2=10) + приказ (6) = 7 наград, +21 алмаз
ok('«Забрать всё» забрал 7 наград и +21 алмаз',
  game.resources.gems === gemsBeforeAll + 21,
  { before: gemsBeforeAll, after: game.resources.gems });
ok('приказ и дела получены', orderClaimed === true && dailyClaimed.collect === true && dailyClaimed.battles === true);
ok('оставшиеся 4 достижения получены (+20 XP)', game.xp === xpBeforeAll + 20, { xp: game.xp });
ok('бейдж наград обнулился', Sky.UI._progressBadges().total === 0 && Sky.Progress.badges().rewardsTotal === 0);
ok('после всего — «Пока всё получено»', /Пока всё получено/.test(bodyHTML()));
ok('повторный claim-all ничего не начисляет',
  Sky.Progress.claimAllRewards().count === 0);
const gemsAfterDup = game.resources.gems;
ok('алмазы не дублируются', gemsAfterDup === gemsBeforeAll + 21, game.resources.gems);

// --- 8. Адаптеры открывают нужную вкладку ---
Sky.UI.closeModal();
ok('Quests.open(council) открывает хаб на «Заданиях»',
  Sky.Quests.open('council') === true && /aria-selected="true"[^>]*data-pg-tab="quests"/.test(bodyHTML()));
ok('Quests.open(ach) открывает «Награды»',
  Sky.Quests.open('ach') === true && /aria-selected="true"[^>]*data-pg-tab="rewards"/.test(bodyHTML()));
ok('Sky.openAchievements() открывает «Награды»',
  Sky.openAchievements() === true && /aria-selected="true"[^>]*data-pg-tab="rewards"/.test(bodyHTML()));

// --- 9. Обучение: выполненные шаги и сворачивание после прохождения ---
game.buildings = Array.from({ length: 9 }, function (_, i) { return { type: i ? 'mine' : 'citadel', level: 2 }; });
game.army = { knight: 3 };
game.attackLog = [{ stars: 1 }];
Sky.Bus.emit('game:changed');
ok('5 обучающих шагов засчитаны', Sky.Quests.tutorialDone() === true && Sky.Quests.doneCount() === 5);
Sky.UI.openProgress('quests');
html = bodyHTML();
ok('после обучения — свёрнутая строка «Обучение пройдено»',
  /Обучение пройдено · 5 из 5/.test(html) && /data-pg-action="tut-toggle"/.test(html));
click({ 'data-pg-action': 'tut-toggle' });
html = bodyHTML();
ok('по клику обучение раскрывается и показывает «Получено ✓»',
  /Шаг 1 из 5/.test(html) && /Получено ✓/.test(html));

// --- 10. Статическая проверка: старых FAB и debug-скриптов нет ---
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
ok('index подключает progress_panel.js и progress.css',
  /css\/progress\.css\?v=[^"]+/.test(index) && /js\/ui\/progress_panel\.js\?v=[^"]+/.test(index));
ok('index подключает rewards/progress/save_schema без debug.js',
  /js\/core\/rewards\.js\?v=[^"]+/.test(index) && /js\/core\/progress\.js\?v=[^"]+/.test(index) &&
  !/js\/debug\.js/.test(index));
ok('index содержит новые SVG-символы i-gift/i-quest/i-medal/i-compass',
  /id="i-gift"/.test(index) && /id="i-quest"/.test(index) && /id="i-medal"/.test(index) && /id="i-compass"/.test(index));

// --- 11. Сезонная косметика: перенесена в окно ёлочки, не в «Награды» ---
{
  const sctx = {
    console: console,
    setTimeout: function () { return 0; }, clearTimeout: function () {},
    addEventListener: function () {}
  };
  sctx.window = sctx;
  const sgame = {
    name: 'СезонТест', xp: 100, avatar: '',
    resources: { gems: 0, gold: 0, elixir: 0, dark: 0 },
    buildings: [{ uid: 1, type: 'citadel', level: 3 }],
    stats: { attacks: 100, wins: 100 },
    pve: { stars: { 1: 3, 2: 3, 3: 3 } },
    achievements: { a: 1 },
    trophies: 1000,
    rewardLedger: {
      'event:ny26:track:2': { at: 1, reward: { gems: 1 } },
      'rating:week:2026-W51': { at: 1, reward: { gems: 0 }, meta: { cosmetic: 'title_rating_week_storm' } }
    },
    cosmetics: {}
  };
  const sToasts = [];
  let sBody = null;
  let sPanel = null;
  class SElem {
    constructor(tag) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.style = {}; this.dataset = {}; this.attrs = {};
      this.hidden = false; this.disabled = false; this.textContent = '';
      this.scrollTop = 0; this._children = []; this._classes = new Set();
      this._listeners = {}; this.isConnected = true; this._inner = '';
      const self = this;
      this.classList = {
        add: function (c) { self._classes.add(c); },
        remove: function (c) { self._classes.delete(c); },
        contains: function (c) { return self._classes.has(c); },
        toggle: function (c, f) {
          const on = f === undefined ? !self._classes.has(c) : !!f;
          if (on) self._classes.add(c); else self._classes.delete(c);
          return on;
        }
      };
    }
    get innerHTML() { return this._inner; }
    set innerHTML(v) { this._inner = String(v || ''); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); }
    appendChild(el) { this._children.push(el); return el; }
    removeChild(el) { return el; }
    contains() { return false; }
    focus() {}
    querySelector(sel) { return sel === '.modal-body' ? this._body || null : null; }
    querySelectorAll() { return []; }
  }
  const sUI = {
    _icon: function (id) { return '<svg><use href="#i-' + id + '"/></svg>'; },
    _style: function () {},
    toast: function (text, kind) { sToasts.push({ text: text, kind: kind }); },
    refresh: function () {},
    _progressRefresh: function () {},
    closeModal: function () {
      if (sPanel) sPanel.isConnected = false;
      sPanel = null;
      sBody = null;
    },
    modal: function (opts) {
      if (sPanel) sPanel.isConnected = false;
      const panel = new SElem('div');
      panel.className = 'modal panel';
      const body = new SElem('div');
      body.className = 'modal-body';
      body._inner = String(opts.bodyHTML || '');
      panel._body = body;
      panel._opts = opts;
      sPanel = panel;
      sBody = body;
      return panel;
    }
  };
  sctx.Sky = {
    Config: { MAX_TH: 10 },
    UI: sUI,
    State: {
      game: sgame,
      xpInfo: function () { return { level: 4, xp: sgame.xp, into: 0, need: 100, pct: 0, max: false }; },
      thLevel: function () { return 3; },
      formatNumber: function (n) { return String(Math.round(Number(n) || 0)); },
      changed: function () {},
      dailyRefresh: function () {},
      dailyClaimableCount: function () { return 0; },
      dailyTasks: function () { return []; },
      unseenRaids: function () { return 0; },
      dailyOrder: function () { return { picked: false, choices: [] }; }
    },
    Achievements: {
      list: [{ id: 'a1', title: 'Тест', desc: 'Тест', goal: 1, reward: 1, group: 'all', icon: 'star' }],
      groups: [{ id: 'all', name: 'Все', icon: 'star' }],
      progress: function () { return 0; },
      earned: function () { return false; }
    },
    Pvp: {}, Pve: {}, Leagues: null,
    Scenes: { currentName: 'village' },
    Bus: { on: function () {}, emit: function () {} },
    Track: { event: function () {} },
    Events: {
      state: function () {
        return { id: 'ny2026', enabled: true, phase: 'active', now: 1,
          dayKey: '2026-12-18', startsAt: 1, endsAt: 2, catchupEndsAt: 3 };
      },
      readySummary: function () {
        return { enabled: true, active: true, phase: 'active', ready: 0,
          doorsClaimed: 0, doorsTotal: 25, points: 0, tier: 0, tiersTotal: 9,
          snowClaimed: 0, snowTotal: 6, yearbookClaimed: false, shared: false,
          driftsToday: 0, driftsPerDay: 3, driftsTotal: 0,
          bossClaimed: false, bossStars: 0, bossAvailable: true };
      },
      doors: function () { return []; },
      drifts: function () { return null; },
      boss: function () { return null; },
      ensureBaseline: function () {},
      syncDrifts: function () {}
    }
  };
  vm.createContext(sctx);
  for (const f of ['js/core/season.js', 'js/core/cosmetics.js', 'js/ui/progress_panel.js', 'js/ui/events.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), sctx, { filename: f });
  }
  const SUI = sctx.Sky.UI;
  const clickEv = function (attrs) {
    const t = {
      closest: function () { return t; },
      getAttribute: function (k) { return k in attrs ? attrs[k] : null; }
    };
    if (!sBody || !sBody._listeners.click || !sBody._listeners.click[0]) {
      ok('окно сезона: обработчик клика привязан', false);
      return;
    }
    sBody._listeners.click[0]({ target: t, preventDefault: function () {}, stopPropagation: function () {} });
  };

  /* В «Наградах» сезонной карточки больше нет. */
  ok('сезон: «Награды» открываются без ошибок и без сезонной карточки',
    SUI.openProgress('rewards') === true);
  let hubHtml = bodyHTML();
  ok('сезон: в «Наградах» нет data-pg-sec="season" и списка сезонной косметики',
    !/data-pg-sec="season"/.test(hubHtml) && !/pg-season/.test(hubHtml) &&
    !/Ветер перемен/.test(hubHtml), hubHtml.slice(-600));

  /* Сезонная косметика живёт во вкладке «Сезон» окна ёлочки. */
  ok('сезон: окно ёлочки открывает вкладку «Сезон»',
    SUI.openEvent('season', { from: 'test' }) === true);
  let sh = sBody.innerHTML;
  ok('сезон: вкладка «Сезон» и косметика отрисованы в окне ёлочки',
    /data-ev-tab="season"/.test(sh) && /data-ev-sec="season"/.test(sh) &&
    /Ветер перемен/.test(sh) && /data-ev-action="season-select"/.test(sh) &&
    /aria-pressed="false"/.test(sh),
    sh.slice(-900));
  clickEv({ 'data-ev-action': 'season-select', 'data-id': 'title_wind', 'data-kind': 'title' });
  ok('сезон: выбор титула сохраняется в cosmetics.title',
    sgame.cosmetics && sgame.cosmetics.title === 'title_wind' && sgame.cosmetics.title);
  sh = sBody.innerHTML;
  ok('сезон: выбранный титул получает кнопку «Снять» и aria-pressed=true',
    /data-id="title_wind"[^>]*aria-pressed="true"[^>]*aria-label="Снять: Ветер перемен"/.test(sh) &&
    />Снять</.test(sh) && /Сейчас выбран: <b>Ветер перемен<\/b>/.test(sh),
    sh.slice(-1200));
  clickEv({ 'data-ev-action': 'season-select', 'data-id': 'title_wind', 'data-kind': 'title' });
  ok('сезон: повторный клик снимает титул',
    !(sgame.cosmetics && sgame.cosmetics.title) && !/Сейчас выбран:/.test(sBody.innerHTML));
  clickEv({ 'data-ev-action': 'season-select', 'data-id': 'badge_scout', 'data-kind': 'badge' });
  ok('сезон: выбор метки сохраняется', sgame.cosmetics.badge === 'badge_scout');
  clickEv({ 'data-ev-action': 'season-select', 'data-id': 'badge_scout', 'data-kind': 'badge' });
  ok('сезон: снятие метки работает', !(sgame.cosmetics && sgame.cosmetics.badge));
  clickEv({ 'data-ev-action': 'season-select', 'data-id': 'frame_sky', 'data-kind': 'frame' });
  ok('сезон: выбор рамки сохраняется', sgame.cosmetics.frame === 'frame_sky');
  clickEv({ 'data-ev-action': 'season-select', 'data-id': 'frame_sky', 'data-kind': 'frame' });
  ok('сезон: снятие рамки работает', !(sgame.cosmetics && sgame.cosmetics.frame));

  /* Рейтинговый титул выбран: виден в блоке сезона и снимается. */
  sgame.cosmetics = { title: 'title_rating_week_storm' };
  SUI.openEvent('season', { from: 'test' });
  sh = sBody.innerHTML;
  ok('сезон: выбранный рейтинговый титул виден и имеет «Снять»',
    /data-ev-season-extra="1"/.test(sh) && /Герой недели/.test(sh) &&
    /Выбранный титул · рейтинг/.test(sh) &&
    /data-id="title_rating_week_storm"[^>]*aria-pressed="true"/.test(sh) &&
    /Сейчас выбран: <b>Герой недели<\/b>/.test(sh), sh.slice(-1000));
  clickEv({ 'data-ev-action': 'season-select', 'data-id': 'title_rating_week_storm', 'data-kind': 'title' });
  ok('сезон: рейтинговый титул снимается кнопкой «Снять»',
    !(sgame.cosmetics && sgame.cosmetics.title) && !/data-ev-season-extra="1"/.test(sBody.innerHTML));

  /* Шапка «Сейчас»: выбранный титул не дублируется. */
  sgame.cosmetics = { title: 'title_wind' };
  SUI.openProgress('now');
  const heroHtml = sBody ? sBody.innerHTML : '';
  ok('шапка «Сейчас»: выбранный титул показывается один раз',
    (heroHtml.match(/Ветер перемен/g) || []).length === 1 &&
    /pg-hero-title/.test(heroHtml) && /Титул · сезон/.test(heroHtml),
    heroHtml.slice(0, 1200));
}

/* Карточка клана в «Прогрессе»: состояния авторизации/загрузки/без клана и несколько бейджей. */
{
  const progSrc = fs.readFileSync(path.join(root, 'js/ui/progress_panel.js'), 'utf8');
  const clanCardMatch = progSrc.match(/function clanCardHTML\(\)[\s\S]*?\n  \}/);
  const clanCardSrc = clanCardMatch ? clanCardMatch[0] : '';
  ok('прогресс: карточка клана учитывает authAvailable/loading',
    /authAvailable/.test(clanCardSrc) && /loading/.test(clanCardSrc) &&
    /Войди в облако, чтобы открыть клан/.test(clanCardSrc) &&
    /Загружаем данные клана…/.test(clanCardSrc) &&
    /Найди клан или создай свой \(Цитадель 4 и 50 алмазов\)/.test(clanCardSrc),
    clanCardSrc.slice(0, 600));
  ok('прогресс: карточка клана поддерживает несколько бейджей',
    /badges\.push\('Война идёт'\)/.test(clanCardSrc) &&
    /badges\.push\('Ждём соперника'\)/.test(clanCardSrc) &&
    /badges\.push\('Заявки: ' \+ sm\.applications\)/.test(clanCardSrc) &&
    /badges\.push\('Приглашения: ' \+ sm\.invites\)/.test(clanCardSrc) &&
    /pg-clan-badges/.test(clanCardSrc) &&
    /badges\.map/.test(clanCardSrc),
    clanCardSrc.slice(0, 900));
}

if (fail) {
  console.log('\ntest_progress_ui: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_progress_ui: ' + pass + ' passed, 0 failed');
