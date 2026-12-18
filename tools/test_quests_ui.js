#!/usr/bin/env node
/* Проверка обучающих заданий и адаптеров под единый хаб «Прогресс»:
 *   node tools/test_quests_ui.js
 * Без браузера: лёгкий DOM-мок + реальные js/core/rewards.js, js/ui/quests.js в VM.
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
  set className(v) { this._classes = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
  get innerHTML() { return this._inner; }
  set innerHTML(html) { this._inner = String(html || ''); }
  addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
  appendChild(el) { this._children.push(el); if (el) el.parentNode = this; return el; }
  removeChild(el) { this._children = this._children.filter(function (x) { return x !== el; }); return el; }
  contains(el) { return this._children.indexOf(el) >= 0; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
}

// --- DOM и окружение ---
const created = [];
const styles = [];
const toasts = [];
const document = {
  readyState: 'complete',
  head: { appendChild(el) { styles.push(el); } },
  documentElement: { appendChild() {} },
  body: new FakeEl('body'),
  addEventListener() {},
  getElementById() { return null; },
  querySelector() { return null; },
  createElement(tag) {
    const el = new FakeEl(tag);
    created.push(el);
    return el;
  }
};

const allQuestsClaimed = {};
const game = {
  tutorial: 6,
  quests: { claimed: allQuestsClaimed },
  buildings: Array.from({ length: 9 }, function (_, i) { return { type: i ? 'mine' : 'citadel', level: i ? 2 : 2 }; }),
  army: { knight: 3 },
  attackLog: [{ stars: 1 }],
  resources: { gems: 0, gold: 0, elixir: 0, dark: 0 },
  stats: {},
  xp: 0,
  rewardLedger: {},
  xpAwards: {}
};
const state = {
  game: game,
  dailyClaimableCount() { return 0; },
  dailyTasks() { return []; },
  dailyOrder() { return { picked: false, choices: [] }; },
  dailyRefresh() {},
  thLevel() { return 2; },
  changed() {},
  awardXp(amount, key) {
    if (key && game.xpAwards[key]) return 0;
    if (key) game.xpAwards[key] = 1;
    game.xp += amount;
    return amount;
  }
};
const busHandlers = {};
const Sky = {
  State: state,
  Data: { buildings: { citadel: { name: 'Цитадель' } } },
  Bus: {
    on(name, fn) { (busHandlers[name] = busHandlers[name] || []).push(fn); },
    emit(name, e) { (busHandlers[name] || []).forEach(function (fn) { fn(e); }); }
  },
  UI: {
    _style(id, css) {
      const s = new FakeEl('style');
      s.id = 'sky-style-' + id;
      s.textContent = css;
      document.head.appendChild(s);
    },
    _icon(id) { return '<svg><use href="#i-' + id + '"/></svg>'; },
    toast(text, kind) { toasts.push({ text: text, kind: kind }); },
    openProgress(view) { progressCalls.push(view); return true; }
  }
};
const progressCalls = [];
const ctx = {
  window: null,
  console: console,
  document: document,
  Sky: Sky,
  setTimeout: function () { return 0; },
  clearTimeout: function () {},
  requestAnimationFrame: function () { return 0; },
  addEventListener: function () {}
};
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['js/core/rewards.js', 'js/ui/quests.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const Q = Sky.Quests;

// --- 1. Плавающей кнопки и старых модалок больше нет ---
const qSrc = fs.readFileSync(path.join(root, 'js/ui/quests.js'), 'utf8');
ok('quests.js не создаёт .sky-quests FAB', !/sky-quests/.test(qSrc) && !/buildFab|placeFab|updateFab/.test(qSrc));
ok('quests.js не создаёт DOM-элементов', created.length === 0, created.length);
ok('quests.js не содержит старую CSS-панель', !/\.quest-tabs|\.council-card/.test(qSrc));

// --- 2. Автоначисление 5 обучающих шагов (идемпотентно через Rewards) ---
ok('tutorialDone после выполнения всех шагов', Q.tutorialDone() === true);
ok('doneCount = 5', Q.doneCount() === 5, Q.doneCount());
ok('total = 5', Q.total === 5, Q.total);
ok('алмазы начислены один раз (5+5+5+7+12=34)', game.resources.gems === 34, game.resources.gems);
ok('в rewardLedger 5 записей квестов',
  Object.keys(game.rewardLedger).filter(function (k) { return k.indexOf('quest:') === 0; }).length === 5,
  Object.keys(game.rewardLedger));
Sky.Bus.emit('game:changed');
Sky.Bus.emit('tick');
ok('повторный check не дублирует алмазы', game.resources.gems === 34, game.resources.gems);
const list = Q.list();
ok('list() отдаёт 5 шагов с флагами', list.length === 5 &&
  list.every(function (q) { return q.claimed && q.done && q.title && q.reward > 0; }), list);
ok('список квестов хранит новые награды (5/5/5/7/12)',
  JSON.stringify(list.map(function (q) { return q.reward; })) === JSON.stringify([5, 5, 5, 7, 12]),
  list.map(function (q) { return q.reward; }));
ok('list() сохраняет иконки и порядок', list[0].id === 'build' && list[4].id === 'th2');

// --- 3. open() ведёт в единый хаб на нужную вкладку ---
ok('open(council) → Progress quests/council', Q.open('council') === true && progressCalls.pop() === 'council');
ok('open(ach) → Progress rewards', Q.open('ach') === true && progressCalls.pop() === 'rewards');
ok('open(quests) → Progress quests', Q.open('quests') === true && progressCalls.pop() === 'quests');
ok('open() без аргумента → Progress quests', Q.open() === true && progressCalls.pop() === 'quests');
ok('open(now) → Progress now', Q.open('now') === true && progressCalls.pop() === 'now');
ok('open(battles) → Progress battles', Q.open('battles') === true && progressCalls.pop() === 'battles');

// --- 4. Статическая проверка HUD под новую систему ---
const hudSrc = fs.readFileSync(path.join(root, 'js/ui/hud.js'), 'utf8');
ok('HUD больше не знает hudVariant/варианты', !/hudVariant|variantRightHTML|defaultRightHTML|hud-v\d/.test(hudSrc));
ok('HUD не читает DOM .sky-quests / data-hud-quests / storm', !/\.sky-quests|data-hud-quests|data-hud-storms|sky-defense-fab/.test(hudSrc));
ok('HUD использует Sky.Progress.badges() и summary()', /Sky\.Progress\.badges/.test(hudSrc) && /Sky\.Progress\.summary/.test(hudSrc));
ok('HUD берёт иконку кубка #i-cup', /ICON\('cup'\)/.test(hudSrc));
ok('HUD содержит кнопку «Награды» с бейджем', /data-hud-rewards/.test(hudSrc) && /Награды/.test(hudSrc) && /data-reward-badge/.test(hudSrc));
ok('HUD ведёт медальон в «Сейчас», кубки в «Бои»',
  /openProgressHub\('now'\)/.test(hudSrc) && /openProgressHub\('battles'\)/.test(hudSrc));
ok('HUD не открывает старые окна уровня/кубков', !/function openLevel|function openTrophies/.test(hudSrc));
ok('HUD содержит fallback на Sky.State/Achievements', /Sky\.Achievements/.test(hudSrc) && /dailyClaimableCount/.test(hudSrc));

// --- 5. Адаптеры достижений и профиля (статическая проверка) ---
const achSrc = fs.readFileSync(path.join(root, 'js/ui/achievements.js'), 'utf8');
ok('achievements.open ведёт в хаб «Награды»', /UI\.openProgress\('rewards'\)/.test(achSrc));
ok('убраны дубли first_battle/th2/cups100', !/'first_battle'|'cups100'/.test(achSrc) && !/id: 'th2'/.test(achSrc));
const profSrc = fs.readFileSync(path.join(root, 'js/ui/profile.js'), 'utf8');
ok('профиль имеет кнопку «Прогресс» → openProgress(now)',
  /data-act="progress"/.test(profSrc) && /UI\.openProgress\('now'\)/.test(profSrc));
ok('в профиле убраны дублирующие кнопки Совета/Достижений/журналов',
  !/data-act="council"|data-act="ach"|data-act="defense"|data-act="battles"/.test(profSrc));
ok('профиль — доступный диалог (role=dialog/aria-modal/inert/focus-trap)',
  /setAttribute\('role', 'dialog'\)/.test(profSrc) && /aria-modal/.test(profSrc) &&
  /setProfileBackgroundInert/.test(profSrc) && /preventDefault\(\)/.test(profSrc));

// --- 6. defense.js больше не создаёт FAB и отдаёт журнал через API ---
const defSrc = fs.readFileSync(path.join(root, 'js/ui/defense.js'), 'utf8');
ok('defense.js не создаёт .sky-defense-fab', !/sky-defense-fab|buildFab|placeFab|updateFab/.test(defSrc));
ok('defense.js сохраняет open/UI.openDefense и unseen',
  /UI\.openDefense = openJournal/.test(defSrc) && /Sky\.Defense\.open = openJournal/.test(defSrc) &&
  /Sky\.Defense\.unseen/.test(defSrc));

if (fail) {
  console.log('\ntest_quests_ui: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_quests_ui: ' + pass + ' passed, 0 failed');
