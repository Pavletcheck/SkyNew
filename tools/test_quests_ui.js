#!/usr/bin/env node
/* Проверка UI-доступа к «Делам»/«Совету»/«Приказу дня» после туториала:
 *   node tools/test_quests_ui.js
 * Без браузера: лёгкий DOM-мок + реальный js/ui/quests.js в VM.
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
    this.textContent = '';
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
  set className(v) {
    this._classes = new Set(String(v || '').split(/\s+/).filter(Boolean));
  }
  get innerHTML() { return this._inner; }
  set innerHTML(html) {
    this._inner = String(html || '');
    this._children = [];
    const self = this;
    function add(cls, text, extra) {
      const el = new FakeEl('span');
      el.className = cls;
      el.textContent = text || '';
      if (extra && extra.hidden) el.hidden = true;
      self._children.push(el);
      if (extra && extra.nestedB) {
        const b = new FakeEl('b');
        b.textContent = extra.nestedB;
        el._children.push(b);
      }
      return el;
    }
    if (this._inner.indexOf('q-badge') >= 0) {
      const m = /<span class="q-badge">([^<]*)<\/span>/.exec(this._inner);
      add('q-badge', m ? m[1] : '');
    }
    if (this._inner.indexOf('q-gem-badge') >= 0) {
      const m = /<span class="q-gem-badge"([^>]*)>[\s\S]*?<b>([^<]*)<\/b><\/span>/.exec(this._inner);
      add('q-gem-badge', '', { hidden: !!(m && /\bhidden\b/.test(m[1])), nestedB: m ? m[2] : '0' });
    }
    if (this._inner.indexOf('q-fab-txt') >= 0) add('q-fab-txt', '');
    if (this._inner.indexOf('q-fab-ico') >= 0) add('q-fab-ico', '');
  }
  addEventListener(type, fn) {
    (this._listeners[type] = this._listeners[type] || []).push(fn);
  }
  appendChild(el) {
    this._children.push(el);
    if (el) el.parentNode = this;
    return el;
  }
  removeChild(el) {
    this._children = this._children.filter(function (x) { return x !== el; });
    return el;
  }
  contains(el) { return this._children.indexOf(el) >= 0; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  querySelector(sel) {
    if (sel === 'b') {
      for (const c of this._children) if (c.tagName === 'B') return c;
      return null;
    }
    const cls = sel.charAt(0) === '.' ? sel.slice(1) : sel;
    for (const c of this._children) {
      if (c._classes.has(cls)) return c;
    }
    for (const c of this._children) {
      const r = c.querySelector(sel);
      if (r) return r;
    }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const cls = sel.charAt(0) === '.' ? sel.slice(1) : sel;
    for (const c of this._children) {
      if (c._classes.has(cls)) out.push(c);
      out.push.apply(out, c.querySelectorAll(sel));
    }
    return out;
  }
  click() {
    const ev = { target: this, preventDefault() {}, stopPropagation() {} };
    (this._listeners.click || []).forEach(function (fn) { fn(ev); });
  }
}

// --- DOM и окружение ---
const styles = [];
const uiEl = new FakeEl('div');
const body = new FakeEl('body');
let fabEl = null;
let modalPanel = null;
let modalBody = null;
const modalCalls = [];
const toasts = [];
let achievementsOpened = 0;

const document = {
  readyState: 'complete',
  head: { appendChild(el) { styles.push(el); } },
  documentElement: { appendChild() {} },
  body: body,
  addEventListener() {},
  getElementById(id) {
    if (id === 'ui') return uiEl;
    if (id === 'sky-style-quests') return styles.some(function (s) { return s.id === 'sky-style-quests'; }) ? {} : null;
    return null;
  },
  querySelector(sel) {
    if (sel === '.sky-quests') return fabEl;
    return null;
  },
  createElement(tag) {
    const el = new FakeEl(tag);
    if (tag === 'button') fabEl = el;
    return el;
  }
};

// --- игра и состояние ---
const allQuestsClaimed = { build: true, knights: true, upgrade1: true, battle: true, th2: true };
const orderDefs = [
  { id: 'raid', title: 'Дерзкий налёт', desc: 'Выиграй 2 боя', icon: 'swords', goal: 2, stat: 'wins', reward: 12 },
  { id: 'build', title: 'Большая стройка', desc: 'Подними 2 уровня зданий', icon: 'hammer', goal: 2, stat: 'levels', reward: 10 },
  { id: 'harvest', title: 'Богатый улов', desc: 'Собери 1500 ресурсов', icon: 'gold', goal: 1500, stat: 'collected', reward: 8 }
];
const game = {
  tutorial: 6,
  quests: { claimed: Object.assign({}, allQuestsClaimed) },
  buildings: Array.from({ length: 9 }, function (_, i) { return { type: i ? 'mine' : 'townhall', level: i ? 2 : 2 }; }),
  army: { knight: 3 },
  attackLog: [{ stars: 1 }],
  resources: { gems: 0, gold: 0, elixir: 0, dark: 0 },
  stats: {},
  dailyOrder: null,
  daily: { tasks: {}, weekly: {} }
};
let orderState = { picked: false, choices: orderDefs };
const dailyTasks = [
  { id: 'collect', title: 'Собери 300 ресурсов', icon: 'gold', goal: 300, reward: 2, progress: 300, claimed: false, ready: true },
  { id: 'train', title: 'Обучи 5 войск', icon: 'shield', goal: 5, reward: 2, progress: 5, claimed: false, ready: true }
];
const weeklyTasks = [
  { id: 'battles', title: 'Проведи 5 боёв', icon: 'swords', goal: 5, reward: 8, progress: 5, claimed: false, ready: true }
];

const state = {
  game: game,
  dailyRefresh() { return false; },
  dailyTasks(weekly) { return weekly ? weeklyTasks : dailyTasks; },
  dailyClaimableCount() {
    return dailyTasks.concat(weeklyTasks).filter(function (t) { return t.ready && !t.claimed; }).length;
  },
  dailyOrder() { return orderState; },
  pickDailyOrder(id) {
    const def = orderDefs.find(function (d) { return d.id === id; });
    if (!def) return { ok: false, error: 'Нет такого приказа' };
    orderState = { picked: true, def: def, progress: 0, goal: def.goal, ready: false, claimed: false };
    return { ok: true, def: def };
  },
  claimDailyOrder() {
    if (!orderState.picked) return { ok: false, error: 'Сначала выбери приказ' };
    if (!orderState.ready) return { ok: false, error: 'Ещё не готово' };
    orderState.claimed = true;
    orderState.ready = false;
    return { ok: true, reward: orderState.def.reward };
  },
  dailyClaim(id, weekly) {
    const list = weekly ? weeklyTasks : dailyTasks;
    const t = list.find(function (x) { return x.id === id; });
    if (!t || t.claimed || !t.ready) return { ok: false, error: 'Не готово' };
    t.claimed = true;
    t.ready = false;
    return { ok: true, reward: t.reward };
  },
  changed() {},
  thLevel() { return 2; }
};

const busHandlers = {};
const Sky = {
  State: state,
  Data: { buildings: { townhall: { name: 'Цитадель' } } },
  Bus: {
    on(name, fn) { (busHandlers[name] = busHandlers[name] || []).push(fn); },
    emit(name, e) { (busHandlers[name] || []).forEach(function (fn) { fn(e); }); }
  },
  openAchievements() { achievementsOpened++; },
  UI: {
    _style(id, css) {
      const s = new FakeEl('style');
      s.id = 'sky-style-' + id;
      s.textContent = css;
      document.head.appendChild(s);
    },
    _icon(id) { return '<svg><use href="#i-' + id + '"/></svg>'; },
    toast(text, kind) { toasts.push({ text: text, kind: kind }); },
    modal(opts) {
      modalCalls.push(opts);
      modalPanel = new FakeEl('div');
      modalPanel.className = 'modal panel';
      modalBody = new FakeEl('div');
      modalBody.className = 'modal-body';
      modalPanel._children.push(modalBody);
      modalBody.parentNode = modalPanel;
      return modalPanel;
    },
    closeModal() { modalPanel = null; modalBody = null; }
  }
};

const ctx = {
  window: null,
  console: console,
  document: document,
  Sky: Sky,
  setTimeout: function () { return 0; },
  clearTimeout: function () {},
  requestAnimationFrame: function () { return 0; },
  addEventListener: function () {},
  MutationObserver: undefined
};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'js/ui/quests.js'), 'utf8'), ctx, { filename: 'js/ui/quests.js' });

const Q = Sky.Quests;

function clickModal(attrs) {
  ok('modal body exists for click', !!modalBody);
  const handler = (modalBody._listeners.click || [])[0];
  ok('modal click handler attached', typeof handler === 'function');
  if (typeof handler !== 'function') return;
  const target = {
    closest(sel) {
      if (sel.indexOf('[data-order-pick]') >= 0 && attrs['data-order-pick'] != null) return target;
      if (sel.indexOf('[data-order-claim]') >= 0 && attrs['data-order-claim'] != null) return target;
      if (sel.indexOf('[data-claim-daily]') >= 0 && attrs['data-claim-daily'] != null) return target;
      if (sel.indexOf('[data-qtab]') >= 0 && attrs['data-qtab'] != null) return target;
      return null;
    },
    getAttribute(k) { return k in attrs ? attrs[k] : null; }
  };
  handler({ target: target, preventDefault() {}, stopPropagation() {} });
}

// --- 1. После туториала FAB не скрыт и переименован в «Дела» ---
ok('FAB создан', !!fabEl);
ok('FAB видим после туториала', fabEl && fabEl.style.display !== 'none', fabEl && fabEl.style.display);
const labelEl = fabEl.querySelector('.q-fab-txt');
const badgeEl = fabEl.querySelector('.q-badge');
const gemBadgeEl = fabEl.querySelector('.q-gem-badge');
ok('FAB подписан «Дела»', labelEl && labelEl.textContent === 'Дела', labelEl && labelEl.textContent);
ok('FAB напоминает «!» о невыбранном приказе', badgeEl && !badgeEl.hidden && badgeEl.textContent === '!');
ok('FAB считает награды Совета', gemBadgeEl && !gemBadgeEl.hidden && String(gemBadgeEl.querySelector('b').textContent) === '3',
  gemBadgeEl && gemBadgeEl.querySelector('b') && gemBadgeEl.querySelector('b').textContent);
ok('FAB aria напоминает про приказ', /выбери приказ/i.test(fabEl.getAttribute('aria-label') || ''), fabEl.getAttribute('aria-label'));

// --- 2. open('council') открывает вкладку «Совет» ---
const opened = Q.open('council');
ok('open(council) вернул true', opened === true);
let last = modalCalls[modalCalls.length - 1];
ok('Заголовок «Совет острова»', last && last.title === 'Совет острова', last && last.title);
ok('Есть выбор из 3 приказов', last && (last.bodyHTML.match(/data-order-pick=/g) || []).length === 3);
ok('Вкладка Совета с напоминанием/счётчиком', last && /data-council-badge/.test(last.bodyHTML));
ok('Приказ дня показывает «!» до выбора', last && /order-ready[^>]*>!<\/div>/.test(last.bodyHTML));

// --- 3. Выбор приказа и получение награды ---
clickModal({ 'data-order-pick': 'raid' });
ok('Приказ выбран', orderState.picked === true);
last = modalCalls[modalCalls.length - 1];
ok('После выбора показан активный приказ', last && /order-active/.test(last.bodyHTML));
orderState.progress = orderState.def.goal;
orderState.ready = true;
Sky.Bus.emit('game:changed');
last = modalCalls[modalCalls.length - 1];
ok('Кнопка «Забрать награду» появилась', last && /data-order-claim="1"/.test(last.bodyHTML));
clickModal({ 'data-order-claim': '1' });
ok('Награда приказа получена', orderState.claimed === true);
ok('Тост о награде показан', toasts.some(function (t) { return /Приказ выполнен/.test(t.text); }));

// --- 4. Дневное дело забирается ---
last = modalCalls[modalCalls.length - 1];
ok('Есть кнопка «Забрать» у дела Совета', /data-claim-daily=/.test(last.bodyHTML));
clickModal({ 'data-claim-daily': 'collect' });
ok('Дневное дело забрано', dailyTasks[0].claimed === true && dailyTasks[0].ready === false);

// --- 5. open() без аргумента открывает задания, open('ach') — достижения ---
const allClaimed = modalCalls.length;
Q.open();
last = modalCalls[modalCalls.length - 1];
ok('open() без аргумента открывает «Задания»', modalCalls.length > allClaimed && last.title === 'Задания', last && last.title);
ok('«Скрыть» доступна после выполнения заданий',
  Array.isArray(last.actions) && last.actions.some(function (a) { return a.label === 'Скрыть'; }));
const hideAct = last.actions.find(function (a) { return a.label === 'Скрыть'; });
if (hideAct) hideAct.onClick();
ok('После «Скрыть» FAB остаётся видимым', fabEl.style.display !== 'none', fabEl.style.display);
ok('После «Скрыть» FAB всё ещё «Дела»', labelEl.textContent === 'Дела');
Q.open();
last = modalCalls[modalCalls.length - 1];
ok('После «Скрыть» open() ведёт в «Совет»', last.title === 'Совет острова', last.title);
ok('После «Скрыть» вкладка заданий скрыта, Совет на месте',
  !/data-qtab="quests"/.test(last.bodyHTML) && /data-qtab="council"/.test(last.bodyHTML));
Q.open('ach');
ok('open(ach) открывает достижения', achievementsOpened === 1);
ok('open(quests) возвращает вкладку заданий', Q.open('quests') === true && modalCalls[modalCalls.length - 1].title === 'Задания');

// --- 6. Статическая проверка HUD: кнопка не прячется и открывает Совет ---
const hudSrc = fs.readFileSync(path.join(root, 'js/ui/hud.js'), 'utf8');
ok('HUD не скрывает data-hud-quests после туториала', !/questPill\.hidden\s*=\s*tutorialDone/.test(hudSrc));
ok('HUD открывает Совет после туториала', /Sky\.Quests\.open\(done \? 'council' : 'quests'\)/.test(hudSrc));
ok('HUD CSS не скрывает .sky-quests', !/#ui\.hud-d-active\s+\.sky-quests/.test(hudSrc));
ok('HUD подписывает кнопку «Дела»', /tutorialDone \? 'Дела' : 'Задания'/.test(hudSrc));

if (fail) {
  console.log('\ntest_quests_ui: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_quests_ui: ' + pass + ' passed, 0 failed');
