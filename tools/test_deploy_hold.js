/* Высадка удержанием/проводкой по зелёной зоне: задержка 0.3 с.
 * Проверяем onPointer и deployHoldTick из Sky.Battle._test в vm. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
const ctx = {
  console,
  setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  performance: { now: () => Date.now() },
  document: { addEventListener() {}, getElementById: () => null, createElement: () => ({ getContext: () => null }) },
  window: null
};
ctx.window = ctx;
vm.createContext(ctx);
const files = [
  'js/config.js', 'js/core/iso.js', 'js/core/bus.js', 'js/core/scenes.js',
  'js/data/buildings.js', 'js/data/traps.js', 'js/data/units.js', 'js/data/citadel.js',
  'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
  'js/core/state.js', 'js/battle/enemybase.js', 'js/core/match.js', 'js/battle/battle.js'
];
for (const f of files) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
const Sky = ctx.window.Sky;
const T = Sky.Battle && Sky.Battle._test;
const S = Sky.Battle && Sky.Battle.state;
const scene = Sky.Battle && Sky.Battle.scene;
const N = Sky.Config.GRID;
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL: ' + name + (extra === undefined ? '' : ' ' + JSON.stringify(extra)));
}

if (!T || !S || !scene || typeof T.pointer !== 'function' || typeof T.deployHoldTick !== 'function') {
  console.log('FATAL: нет _test.pointer/deployHoldTick');
  process.exit(1);
}
ok('константа задержки удержания = 0.3 с', T.DEPLOY_HOLD_DELAY === 0.3, T.DEPLOY_HOLD_DELAY);

function mkHint() {
  return {
    textContent: '',
    classList: { add() {}, remove() {}, toggle() {} },
    style: {}
  };
}
function reset(greenCells, army) {
  T.clearDeployHold();
  S.active = true;
  S.recon = false;
  S.over = false;
  S.finished = false;
  S.started = false;
  S.clock = 0;
  S.timeLeft = 180;
  S.units = [];
  S.buildings = [];
  S.walls = [];
  S.traps = [];
  S.defenses = [];
  S.projectiles = [];
  S.effects = [];
  S.lootPops = [];
  S.activeSpells = [];
  S.lightningFx = [];
  S.heroFx = [];
  S.defenderFx = [];
  S.cards = {};
  S.spellCards = {};
  S.spells = {};
  S.order = [];
  S.army = Object.assign({}, army || { knight: 10 });
  S.heroSet = {};
  S.heroUsed = {};
  S.selected = 'knight';
  S.selectedSpell = null;
  S.spellTray = 'troops';
  S.deployed = 0;
  S.invalid = null;
  S.hover = null;
  S.deployHold = null;
  S._flashText = null;
  S._flashUntil = 0;
  S.ui = { hint: mkHint() };
  S.grid = { blocked: new Uint8Array(N * N), wallRef: new Array(N * N).fill(null) };
  S.deploy = new Uint8Array(N * N);
  for (const c of (greenCells || [[5, 5], [6, 5], [7, 5]])) S.deploy[c[1] * N + c[0]] = 1;
}
function pointer(type, x, y, extra) {
  return Object.assign({
    type, tile: (x == null ? null : { x, y }),
    wx: x, wy: y, x: 0, y: 0,
    dragged: type === 'drag' || type === 'up',
    pointerId: 1, pointers: (type === 'tap' || type === 'up' || type === 'cancel') ? 0 : 1
  }, extra || {});
}
function unitsAt(cell) {
  return S.units.filter(u => Math.floor(u.x) === cell[0] && Math.floor(u.y) === cell[1]).length;
}

/* 1. Короткий тап по зелёной клетке: высадка сразу на отпускании, задержки нет */
reset();
T.pointer(pointer('down', 5, 5));
ok('тап: down на зелёной клетке включает удержание и блокирует панораму',
  !!S.deployHold && scene.blockPan === true, { hold: S.deployHold, blockPan: scene.blockPan });
S.clock = 0.1;
T.deployHoldTick();
ok('тап: до 0.3 с юнит ещё не высажен', S.units.length === 0, S.units.length);
T.pointer(pointer('tap', 5, 5));
ok('тап: при отпускании до 0.3 с высаживает 1 юнита сразу',
  S.units.length === 1 && unitsAt([5, 5]) === 1 && !S.deployHold && scene.blockPan === false,
  { units: S.units.length, hold: S.deployHold });

/* 2. Удержание на месте: первая высадка через 0.3 с, далее каждые 0.3 с */
reset();
T.pointer(pointer('down', 5, 5));
S.clock = 0.29; T.deployHoldTick();
ok('удержание: на 0.29 с высадки нет', S.units.length === 0, S.units.length);
S.clock = 0.30; T.deployHoldTick();
ok('удержание: на 0.30 с высажен 1-й юнит', S.units.length === 1 && S.deployHold && S.deployHold.fired === true,
  { units: S.units.length, hold: S.deployHold });
S.clock = 0.45; T.deployHoldTick();
ok('удержание: на 0.45 с второй юнит ещё не высажен', S.units.length === 1, S.units.length);
S.clock = 0.60; T.deployHoldTick();
ok('удержание: на 0.60 с высажен 2-й юнит', S.units.length === 2, S.units.length);
T.pointer(pointer('tap', 5, 5));
ok('удержание: отпускание после срабатывания не высаживает лишний юнит',
  S.units.length === 2 && !S.deployHold && scene.blockPan === false,
  { units: S.units.length, hold: S.deployHold });

/* 3. Проводка пальцем по зелёной зоне: высадка по текущей клетке под пальцем */
reset();
T.pointer(pointer('down', 5, 5));
S.clock = 0.31; T.deployHoldTick();
ok('проводка: первый юнит в (5,5)', S.units.length === 1 && unitsAt([5, 5]) === 1, S.units.map(u => [u.x, u.y]));
T.pointer(pointer('drag', 7, 5));
ok('проводка: drag обновляет клетку удержания на (7,5)', S.deployHold && S.deployHold.x === 7 && S.deployHold.y === 5, S.deployHold);
S.clock = 0.62; T.deployHoldTick();
ok('проводка: второй юнит в (7,5)', S.units.length === 2 && unitsAt([7, 5]) === 1, S.units.map(u => [u.x, u.y]));
T.pointer(pointer('drag', 15, 15)); // не зелёная клетка
S.clock = 0.93; T.deployHoldTick();
ok('проводка: на не-зелёной клетке высадки и ошибки нет',
  S.units.length === 2 && S.invalid === null && S.deployHold !== null,
  { units: S.units.length, invalid: S.invalid });
T.pointer(pointer('drag', 6, 5));
S.clock = 1.24; T.deployHoldTick();
ok('проводка: возврат на зелёную (6,5) — третий юнит',
  S.units.length === 3 && unitsAt([6, 5]) === 1, S.units.map(u => [u.x, u.y]));
T.pointer(pointer('up', 6, 5));
ok('проводка: отпускание очищает удержание и blockPan',
  !S.deployHold && scene.blockPan === false && S.units.length === 3, { hold: S.deployHold, blockPan: scene.blockPan });

/* 4. Второй палец (pinch) отменяет удержание, лишних высадок нет */
reset();
T.pointer(pointer('down', 5, 5, { pointerId: 1, pointers: 1 }));
ok('мультитач: удержание начато', !!S.deployHold && scene.blockPan === true);
T.pointer(pointer('down', 8, 8, { pointerId: 2, pointers: 2 }));
ok('мультитач: второй палец отменяет удержание и возвращает панораму',
  !S.deployHold && scene.blockPan === false, { hold: S.deployHold, blockPan: scene.blockPan });
S.clock = 1.0; T.deployHoldTick();
ok('мультитач: после отмены высадок нет', S.units.length === 0, S.units.length);

/* 5. Drag с не-зелёной клетки не запускает удержание (панорама камеры работает) */
reset();
T.pointer(pointer('down', 15, 15));
T.pointer(pointer('drag', 5, 5));
S.clock = 1.0; T.deployHoldTick();
ok('старт вне зелёной зоны не начинает удержание и не высаживает', !S.deployHold && S.units.length === 0,
  { hold: S.deployHold, units: S.units.length });

/* 6. Удержание заканчивается, когда армия закончилась */
reset([[5, 5]], { knight: 2 });
T.pointer(pointer('down', 5, 5));
S.clock = 0.30; T.deployHoldTick();
S.clock = 0.60; T.deployHoldTick();
ok('армия кончилась: высажено ровно 2 юнита', S.units.length === 2, S.units.length);
S.clock = 0.90; T.deployHoldTick();
ok('армия кончилась: удержание остановлено', S.units.length === 2 && !S.deployHold,
  { units: S.units.length, hold: S.deployHold });

/* 7. Радиус/наличие API */
ok('_test экспортирует pointer/deployHoldTick/clearDeployHold/DEPLOY_HOLD_DELAY',
  typeof T.pointer === 'function' && typeof T.deployHoldTick === 'function' &&
  typeof T.clearDeployHold === 'function' && T.DEPLOY_HOLD_DELAY === 0.3);

if (fail) {
  console.log('test_deploy_hold: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_deploy_hold: ' + pass + ' passed, 0 failed');
