#!/usr/bin/env node
/* Тесты перестановки новогодней ёлки (декоративный слой, additive holidayTree).
 * Запуск: node tools/test_tree_move.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const cloudModule = require('../server/cloud.js');

let pass = 0;
let fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
  return false;
}
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function hex(n) { return crypto.randomBytes(n).toString('hex'); }

function makeSave(overrides) {
  const base = {
    v: 1,
    name: 'Игрок' + (1000000000 + Math.floor(Math.random() * 9000000000)),
    nameSet: true,
    createdAt: Date.now() - 100000,
    lastSeen: Date.now(),
    playerId: hex(16),
    resources: { gold: 500, elixir: 500, dark: 0, gems: 100 },
    xp: 0,
    xpAwards: {},
    buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 2, upTo: null, upEnd: null }],
    nextUid: 2,
    obstacles: [],
    trophies: 120,
    builders: 2,
    stats: {
      attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0,
      collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0,
      defenses: 0, buildersBought: 0
    },
    pve: { stars: {}, best: {}, gemStars: {}, rewarded: {}, firstGems: {} },
    achievements: {},
    rewardLedger: {},
    daily: { day: '', week: '', tasks: {}, weekly: {} },
    dailyOrder: { day: '', id: null, base: 0, claimed: false },
    gemOrders: {}
  };
  return Object.assign(base, overrides || {});
}

const CLIENT_FILES = [
  'js/config.js', 'js/core/bus.js', 'js/core/iso.js', 'js/core/scenes.js',
  'js/data/buildings.js', 'js/data/traps.js', 'js/data/units.js', 'js/data/citadel.js',
  'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
  'js/core/save_schema.js', 'js/core/rewards.js', 'js/core/season.js', 'js/core/cosmetics.js',
  'js/core/state.js', 'js/core/events.js', 'js/core/ny_activities.js',
  'js/pve/levels.js', 'js/pve/layouts_data.js', 'js/pve/layouts.js', 'js/pve/campaign.js',
  'js/battle/enemybase.js'
];

function loadFullClient() {
  const store = {};
  const ctx = {
    console: console,
    setTimeout: setTimeout, clearTimeout: clearTimeout,
    setInterval: function () { return 0; }, clearInterval: function () {},
    performance: { now: function () { return Date.now(); } },
    localStorage: {
      getItem: function (k) { return k in store ? store[k] : null; },
      setItem: function (k, v) { store[k] = String(v); },
      removeItem: function (k) { delete store[k]; }
    },
    document: { addEventListener: function () {}, getElementById: function () { return null; }, createElement: function () { return null; } },
    window: null
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const rel of CLIENT_FILES) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }
  return ctx.Sky;
}

const Sky = loadFullClient();
const Schema = Sky.SaveSchema;
const S = Sky.State;

/* ---------- 1. Схема и сервер ---------- */
{
  const good = makeSave({ holidayTree: { x: 12, y: 34 } });
  const normalized = Schema.normalize(good);
  ok('schema: валидный holidayTree сохраняется', eq(normalized.holidayTree, { x: 12, y: 34 }), normalized.holidayTree);
  ok('schema: problem пропускает валидный holidayTree', Schema.problem(good) === '', Schema.problem(good));
  for (const [bad, label] of [
    [{ x: -1, y: 2 }, 'x<0'],
    [{ x: 1.5, y: 2 }, 'дробный x'],
    [{ x: 44, y: 0 }, 'x>=GRID'],
    [{ x: '1', y: 2 }, 'строка'],
    [{ x: 1 }, 'нет y']
  ]) {
    const sv = makeSave({ holidayTree: bad });
    ok('schema: невалидный holidayTree отклоняется (' + label + ')',
      Schema.problem(sv) === 'bad_holiday_tree', Schema.problem(sv));
    ok('schema: normalize отбрасывает невалидный holidayTree (' + label + ')',
      Schema.normalize(sv).holidayTree === undefined, Schema.normalize(sv).holidayTree);
  }
  ok('схема/сервер: валидный holidayTree проходит saveProblem', cloudModule.saveProblem(good) === '', cloudModule.saveProblem(good));
  const badServer = makeSave({ holidayTree: { x: 44, y: 0 } });
  ok('схема/сервер: невалидный holidayTree отклоняется saveProblem',
    cloudModule.saveProblem(badServer) === 'save_bad_holiday_tree', cloudModule.saveProblem(badServer));
}

/* ---------- 2. State.setHolidayTree ---------- */
{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  const citadel = g.buildings.find((b) => b.type === 'citadel');
  ok('state: есть метод setHolidayTree', typeof S.setHolidayTree === 'function');
  const r1 = S.setHolidayTree(0, 0);
  ok('state: ёлку можно переставить на свободную клетку', r1.ok && eq(g.holidayTree, { x: 0, y: 0 }), r1);
  ok('state: позиция попадает в сохраняемый сейв и normalize',
    Schema.normalize(JSON.parse(JSON.stringify(g))).holidayTree.x === 0);
  const r2 = S.setHolidayTree(citadel.x, citadel.y);
  ok('state: нельзя поставить ёлку на Цитадель', !r2.ok, r2);
  const r3 = S.setHolidayTree(-1, 0);
  ok('state: нельзя поставить ёлку вне карты', !r3.ok, r3);
  const r4 = S.setHolidayTree(1.2, 2);
  ok('state: нельзя поставить ёлку на дробную клетку', !r4.ok, r4);
  g.obstacles.push({ uid: 999, kind: 'bush', x: 1, y: 1, end: null });
  const r5 = S.setHolidayTree(1, 1);
  ok('state: нельзя поставить ёлку на препятствие', !r5.ok, r5);
  const r6 = S.setHolidayTree(3, 4);
  ok('state: перенос на другую свободную клетку обновляет позицию', r6.ok && eq(g.holidayTree, { x: 3, y: 4 }), r6);
  const r7 = S.resetHolidayTree();
  ok('state: resetHolidayTree возвращает стандартное место', r7.ok && g.holidayTree == null, g.holidayTree);
}

/* ---------- 3. Интеграция в деревню / UI ---------- */
{
  const village = read('js/village/village.js');
  ok('village: читает сохранённую позицию holidayTree и проверяет свободную клетку',
    /g\.holidayTree/.test(village) && /canTreeAt\(x, y\)/.test(village) &&
    /S\.setHolidayTree/.test(village));
  ok('village: тап по ёлке запускает перенос (hit-rect и режим treeMoving)',
    /treeHitAt\(px, py\)/.test(village) && /startTreeMove\(\)/.test(village) &&
    /tryTreeMove\(ev\)/.test(village) && /_nyTreeRect/.test(village) &&
    /this\.treeMoving/.test(village));
  ok('village: перенос ёлки использует place-bar и отменяется endTreeMove',
    /showPlaceBar\('tree'\)/.test(village) && /endTreeMove\(\)/.test(village) &&
    /isTree/.test(village) && /Выбери место для ёлки/.test(village));
  ok('village: ёлка остаётся декором, не добавляется в buildings/state',
    !/buildings\.push\(\{[^\n]*ny:/.test(village) &&
    /if \(nySpot && !this\.treeMoving\) list\.push/.test(village));
  ok('village: treeMoving держит blockPan, endTreeMove/closeAll сбрасывают',
    /if \(this\.placing \|\| this\.moving \|\| this\.treeMoving\) this\.blockPan = true;/.test(village) &&
    /endTreeMove\(\) \{[\s\S]*?this\.treeMoving = null;[\s\S]*?this\.blockPan = false;/.test(village) &&
    /closeAll\(\) \{[\s\S]*?this\.treeMoving = null;[\s\S]*?this\.blockPan = false;/.test(village));
  ok('village: кэш nyTreeSpot проверяет занятость и для custom=false, есть фолбэк',
    /spotFree\s*=/.test(village) && /spotFree\(this\._nySpot\)/.test(village) &&
    /!this\.canTreeAt\(x, y\)/.test(village) && /bestD/.test(village));
  const eventsUi = read('js/ui/events.js');
  ok('UI события: есть подсказка о перестановке ёлки',
    /переставить/.test(eventsUi) && /ёлк/i.test(eventsUi));
  ok('версия схемы не менялась (Config.VERSION=1)', Sky.Config.VERSION === 1);
}

console.log('test_tree_move: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
