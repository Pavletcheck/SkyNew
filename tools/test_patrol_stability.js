/* Патруль деревни: при найме новых войск/героев уже гуляющие фигурки
 * остаются на своих местах, а не телепортируются в случайную точку.
 * node tools/test_patrol_stability.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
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
for (const f of files) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });

const Sky = ctx.window.Sky;
const S = Sky.State;
const V = Sky.Village;
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('  FAIL: ' + name + (extra === undefined ? '' : ' ' + JSON.stringify(extra)));
  return false;
}

S.newGame();
const g = S.game;
g.obstacles = [];
S.th().level = 9;
S.syncHeroUnlocks();
const hall = g.buildings.find(b => b.type === 'heroes_hall') || S.place('heroes_hall', 8, 20, true).building;
ok('в деревне есть Зал героев и дирижабль',
  !!hall && g.buildings.some(b => b.type === 'airship'));
g.army = {};

V.syncPatrol(true);
const heroes0 = V.patrol.filter(u => u.hero);
ok('стартовый патруль: 5 героев', heroes0.length === 5, heroes0.length);
const heroSnap = heroes0.map(u => ({ ref: u, id: u.id, x: u.x, y: u.y, target: u.target, path: u.path }));

// Появилось 5 рыцарей (тренировка завершилась).
g.army = { knight: 5 };
V.syncPatrol();
const heroes1 = V.patrol.filter(u => u.hero);
const knights1 = V.patrol.filter(u => !u.hero && u.id === 'knight');
ok('после найма 5 рыцарей герои те же объекты и на тех же местах',
  heroes1.length === 5 && heroSnap.every(s => {
    const now = heroes1.find(u => u.id === s.id);
    return now === s.ref && now.x === s.x && now.y === s.y;
  }),
  heroes1.map(u => [u.id, u.x, u.y]));
ok('появилось ровно 5 рыцарей в патруле', knights1.length === 5, knights1.length);
ok('герои не дублируются в патруле', new Set(V.patrol).size === V.patrol.length);

const knightSnap = knights1.map(u => ({ ref: u, x: u.x, y: u.y, id: u.id }));

// Появилось ещё 3 рыцаря: старые 5 не телепортируются, новые добавляются.
g.army = { knight: 8 };
V.syncPatrol();
const knights2 = V.patrol.filter(u => !u.hero && u.id === 'knight');
ok('после +3 рыцарей прежние 5 остаются на местах',
  knights2.length === 8 && knightSnap.every(s => {
    const now = knights2.find(u => u === s.ref);
    return !!now && now.x === s.x && now.y === s.y;
  }),
  { total: knights2.length });
const heroes2 = V.patrol.filter(u => u.hero);
ok('герои не сдвинулись и после второго найма',
  heroes2.length === 5 && heroSnap.every(s => {
    const now = heroes2.find(u => u.id === s.id);
    return now === s.ref && now.x === s.x && now.y === s.y;
  }));

// Часть войск ушла в бой (2 рыцаря): лишние фигурки убираются без перескока оставшихся.
g.army = { knight: 2 };
V.syncPatrol();
const knights3 = V.patrol.filter(u => !u.hero && u.id === 'knight');
ok('при уменьшении отряда остаются 2 прежних рыцаря на своих местах',
  knights3.length === 2 && knights3.every(k => knightSnap.some(s => s.ref === k && s.x === k.x && s.y === k.y)),
  knights3.map(k => [k.x, k.y]));

// Уровень героя вырос: фигурка та же, позиция сохраняется.
g.heroes.ohotnica.level = 2;
V.syncPatrol();
const oh = V.patrol.find(u => u.hero && u.id === 'ohotnica');
const oh0 = heroSnap.find(s => s.id === 'ohotnica').ref;
ok('повышение уровня героя не телепортирует фигурку',
  oh === oh0 && oh.level === 2, { level: oh && oh.level });

// Патруль двигался до найма — после найма путь/цель не сбрасываются.
V.updatePatrol(0.05);
const beforeX = knightSnap[0].ref.x, beforeY = knightSnap[0].ref.y;
const beforeTarget = knightSnap[0].ref.target;
g.army = { knight: 3 };
V.syncPatrol();
ok('движение существующего юнита не сбрасывается при найме',
  knightSnap[0].ref.x === beforeX && knightSnap[0].ref.y === beforeY &&
  knightSnap[0].ref.target === beforeTarget);

console.log('test_patrol_stability: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
