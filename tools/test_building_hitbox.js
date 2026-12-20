/* Хитбоксы зданий в бою: 85% от футпринта (на 15% меньше).
 * Проверяем buildingHitbox / rectDist / targetPoint из Sky.Battle._test. */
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
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL: ' + name + (extra === undefined ? '' : ' ' + JSON.stringify(extra)));
}
function near(a, b, eps) { return Math.abs(a - b) <= (eps == null ? 1e-6 : eps); }

ok('Sky.Battle._test содержит строительные хитбоксы', !!(T && typeof T.buildingHitbox === 'function' && typeof T.rectDist === 'function' && typeof T.targetPoint === 'function'));
ok('масштаб хитбокса зданий = 0.85 (−15%)', T && T.BUILDING_HITBOX_SCALE === 0.85, T && T.BUILDING_HITBOX_SCALE);

const b = { x: 10, y: 10, w: 2, h: 2, cx: 11, cy: 11, wall: false };
const hb = T.buildingHitbox(b);
ok('здание 2×2: внутренний прямоугольник 1.7×1.7 по центру',
  near(hb.x, 10.15, 1e-9) && near(hb.y, 10.15, 1e-9) && near(hb.w, 1.7, 1e-9) && near(hb.h, 1.7, 1e-9), hb);
ok('центр здания не сдвигается', near(hb.x + hb.w / 2, b.x + b.w / 2, 1e-9) && near(hb.y + hb.h / 2, b.y + b.h / 2, 1e-9));

ok('точка на старом краю (10.05,10.05) теперь вне хитбокса: dist=0.15√2',
  near(T.rectDist(10.05, 10.05, b), Math.hypot(0.10, 0.10), 1e-6), T.rectDist(10.05, 10.05, b));
ok('точка на старом краю (10,11) теперь на 0.15 клетки от хитбокса',
  near(T.rectDist(10, 11, b), 0.15, 1e-6), T.rectDist(10, 11, b));
ok('внутри нового хитбокса (10.5,10.5) dist=0',
  T.rectDist(10.5, 10.5, b) === 0, T.rectDist(10.5, 10.5, b));

const top = T.targetPoint({ x: 10.05, y: 10.05 }, b);
ok('targetPoint для юнита у угла клампится во внутренний прямоугольник (10.15,10.15)',
  near(top.x, 10.15, 1e-9) && near(top.y, 10.15, 1e-9), top);
const out = T.targetPoint({ x: 12.5, y: 11.95 }, b);
ok('targetPoint для юнита у правого края: (11.85, 11.85)',
  near(out.x, 11.85, 1e-9) && near(out.y, 11.85, 1e-9), out);
const center = T.targetPoint({ x: 11, y: 11 }, b);
ok('targetPoint для юнита над центром = центр', near(center.x, 11) && near(center.y, 11), center);

const wall = { x: 5, y: 5, w: 1, h: 1, cx: 5.5, cy: 5.5, wall: true };
const wh = T.buildingHitbox(wall);
ok('стена 1×1: хитбокс 0.85×0.85 со сдвигом 0.075',
  near(wh.x, 5.075, 1e-9) && near(wh.y, 5.075, 1e-9) && near(wh.w, 0.85, 1e-9) && near(wh.h, 0.85, 1e-9), wh);
ok('стена 1×1: дистанция из соседней клетки (4.5,5.5) = 0.575 вместо 0.5 (+15%)',
  near(T.rectDist(4.5, 5.5, wall), 0.575, 1e-6), T.rectDist(4.5, 5.5, wall));

const defender = { x: 7.3, y: 8.2, w: 0, h: 0, team: 'defender' };
const dh = T.buildingHitbox(defender);
ok('точечная цель (защитник, w/h=0) не сжимается и не ломается',
  near(dh.x, 7.3) && near(dh.y, 8.2) && dh.w === 0 && dh.h === 0, dh);
ok('rectDist до защитника = евклидово расстояние до центра',
  near(T.rectDist(10.3, 12.2, defender), 5, 1e-6), T.rectDist(10.3, 12.2, defender));
const dtp = T.targetPoint({ x: 10, y: 10 }, defender);
ok('targetPoint по защитнику = его центр', near(dtp.x, 7.3) && near(dtp.y, 8.2), dtp);

// Ближний бой: у края старого футпринта (0.5 клетки от стены) уже не достаёт,
// а вплотную/чуть ближе — достаёт.
const meleeRange = 0.45;
const atHalf = T.rectDist(9.5, 11, b) <= meleeRange + 0.15;
const atNear = T.rectDist(9.7, 11, b) <= meleeRange + 0.15;
ok('ближник в 0.5 клетки от здания (9.5) не бьёт по воздуху', !atHalf, T.rectDist(9.5, 11, b));
ok('ближник в 0.3 клетки от здания (9.7) достаёт', atNear, T.rectDist(9.7, 11, b));

if (fail) {
  console.log('test_building_hitbox: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_building_hitbox: ' + pass + ' passed, 0 failed');
