/* ИИ юнитов в бою: обход стен и отсутствие «зависаний» у цели.
 * node tools/test_unit_ai_pathing.js
 *  - рыцарь у стены вне радиуса атаки не стоит столбом, а подходит и бьёт;
 *  - клетка стены не выбирается точкой подхода к зданию (иначе герой/юнит
 *    ломает стену вместо соседнего дирижабля);
 *  - путь к цели ищется через ворота/просветы, а не сквозь стену. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const ctx = {
  console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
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
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('  FAIL: ' + name + (extra === undefined ? '' : ' ' + JSON.stringify(extra)));
  return false;
}
if (!T || !S) {
  console.log('FATAL: Sky.Battle._test не загрузился');
  process.exit(1);
}

function run(seconds, dt) {
  dt = dt || 0.05;
  const frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i++) {
    S.clock += dt;
    T.updateUnits(dt);
  }
}
function hugeHp(arr) {
  for (const b of arr) { b.hp = 100000; b.maxHp = 100000; }
}
function wallHpSum() {
  let n = 0;
  for (const w of S.walls) n += w.hp;
  return n;
}

/* 1. Рыцарь у стены: цель — стена, но он чуть дальше радиуса атаки.
   Раньше пустой путь (старт = клетка подхода) уводил в fallback и юнит
   замирал. Теперь он подходит вплотную и бьёт стену. */
{
  T.resetCombat({
    th: 1,
    buildings: [{ type: 'citadel', level: 1, x: 30, y: 30 }],
    walls: [{ type: 'wall', level: 1, x: 10, y: 10 }],
    heroes: [], loot: { gold: 0, elixir: 0, dark: 0 }
  });
  S.clock = 0;
  const wall = S.walls[0];
  wall.hp = 10000; wall.maxHp = 10000;
  const k = T.spawnUnit('knight', 9, 10);
  k.x = 9.0; k.y = 10.5; k.hp = 10000; k.maxHp = 10000;
  k.target = wall; k.path = null;
  const x0 = k.x;
  run(6);
  ok('рыцарь у стены не стоит на месте, а подходит', Math.abs(k.x - x0) > 0.05,
    { x0, x: k.x });
  ok('рыцарь у стены наносит урон стене', wall.hp < 10000, wall.hp);
}

/* 2. Дирижабль вплотную к стене: клетка стены — ближайшая к юниту в кольце
   подхода. Раньше goalFor выбирал её, moveUnit переключал цель на стену,
   и герой/юнит бил стену вместо дирижабля. Теперь подход идёт с другой
   стороны, стена не тронута, дирижабль получает урон. */
{
  T.resetCombat({
    th: 1,
    buildings: [{ type: 'airship', level: 1, x: 10, y: 10 }],
    walls: [{ type: 'wall', level: 1, x: 9, y: 10 }],
    heroes: [], loot: { gold: 0, elixir: 0, dark: 0 }
  });
  S.clock = 0;
  const air = S.buildings[0];
  const wall = S.walls[0];
  hugeHp([air, wall]);
  const k = T.spawnUnit('knight', 8, 10);
  k.x = 8.5; k.y = 10.5; k.hp = 100000; k.maxHp = 100000;
  run(20);
  ok('юнит у стены бьёт соседний дирижабль, а не стену',
    air.hp < 100000 && wall.hp === 100000,
    { airHp: air.hp, wallHp: wall.hp, target: k.target && k.target.type });
}

/* 3. Герой внутри кольца стен с воротами идёт к дирижаблю снаружи через
   ворота, а не ломает стену по короткому пути. */
{
  const cx = 22, cy = 22, R = 7;
  const walls = [];
  const gate = new Set([(cx + R) + ',' + (cy - 1), (cx + R) + ',' + cy]);
  for (let x = cx - R; x <= cx + R; x++) {
    for (const y of [cy - R, cy + R]) walls.push({ type: 'wall', level: 1, x, y });
  }
  for (let y = cy - R + 1; y <= cy + R - 1; y++) {
    for (const x of [cx - R, cx + R]) {
      if (gate.has(x + ',' + y)) continue;
      walls.push({ type: 'wall', level: 1, x, y });
    }
  }
  T.resetCombat({
    th: 1,
    buildings: [{ type: 'airship', level: 1, x: cx + R + 3, y: cy - 2 }],
    walls,
    heroes: [], loot: { gold: 0, elixir: 0, dark: 0 }
  });
  S.clock = 0;
  const air = S.buildings[0];
  hugeHp([air].concat(S.walls));
  const before = wallHpSum();
  const h = T.spawnUnit('klinok', cx, cy);
  h.x = cx + 0.5; h.y = cy + 0.5; h.hp = 100000; h.maxHp = 100000;
  run(120);
  ok('герой обходит стены через ворота и добирается до дирижабля',
    air.hp < 100000, { airHp: air.hp, target: h.target && h.target.type });
  ok('герой не ломает стены, когда есть путь через ворота',
    wallHpSum() === before, { before, after: wallHpSum() });
}

console.log('test_unit_ai_pathing: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
