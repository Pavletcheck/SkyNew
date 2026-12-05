/* Проверка генератора ПвЕ-раскладок: node tools/test_pve_layouts.js
   Генерирует все 50 уровней (10 Цитаделей × 5) и проверяет инварианты. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const ctx = {
  console,
  setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  performance: { now: () => Date.now() },
  document: { addEventListener() {}, getElementById: () => null },
  window: null
};
ctx.window = ctx;
vm.createContext(ctx);

const files = [
  'js/config.js',
  'js/data/buildings.js', 'js/data/units.js', 'js/data/townhall.js',
  'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
  'js/pve/levels.js', 'js/pve/layouts_data.js', 'js/pve/layouts.js'
];
for (const f of files) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}

const Sky = ctx.window.Sky;
const N = Sky.Config.GRID;
const levels = Sky.PveData.list;
const TH = Sky.Data.townHall.levels;

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('  FAIL:', name, extra === undefined ? '' : JSON.stringify(extra));
  return false;
}

function hpOf(def, lvl) {
  if (!def || !def.levels) return 0;
  const l = def.levels[Math.max(0, Math.min(def.levels.length - 1, lvl - 1))];
  return (l && l.hp) || 0;
}

/* --- структура кампании: 50 уровней, по 5 на Цитадель --- */
ok('уровней ровно 50', levels.length === 50, levels.length);
ok('id идут 1..50 подряд',
  levels.every((lv, i) => lv.id === i + 1) && levels[49].id === 50,
  { first: levels[0] && levels[0].id, last: levels[49] && levels[49].id });

const perTH = {};
for (const lv of levels) perTH[lv.th] = (perTH[lv.th] || 0) + 1;
ok('по 5 уровней на каждую из 10 Цитаделей',
  Object.keys(perTH).length === 10 && Object.keys(perTH).every(th => perTH[th] === 5),
  perTH);
ok('последний уровень — Цитадель 10',
  levels[49].th === 10 && levels[49].region === 10,
  { th: levels[49].th, region: levels[49].region });
ok('регион = ceil(id/5)',
  levels.every(lv => lv.region === Math.ceil(lv.id / 5)));
ok('в реестре 26 архетипов', Sky.PveLayoutData.total === 26,
  Sky.PveLayoutData.total);

const bases = [];
const t0 = Date.now();

for (const lv of levels) {
  const base = Sky.PveLayouts.build(lv);
  const tag = 'lv' + lv.id + '(TH' + lv.th + ')';
  if (!ok(tag + ' построена', !!base)) continue;

  const build = base.buildings.filter(b => !b.wall);
  const walls = base.walls;
  const thB = build.filter(b => b.type === 'townhall');

  ok(tag + ' одна цитадель', thB.length === 1, thB.length);
  ok(tag + ' лут > 0', base.loot.gold > 0 && base.loot.elixir > 0, base.loot);
  if (lv.th >= 2) ok(tag + ' есть стены', walls.length > 0, walls.length);
  ok(tag + ' стены в лимите', walls.length <= TH[lv.th - 1].maxWalls,
    { walls: walls.length, limit: TH[lv.th - 1].maxWalls });

  // пересечения и границы
  const occ = new Uint8Array(N * N);
  let overlap = null, outField = null, edge = null;
  for (const b of base.buildings) {
    const s = b.w || 1, sy = b.h || 1;
    if (b.x < 0 || b.y < 0 || b.x + s > N || b.y + sy > N) { outField = b; break; }
    if (b.x < 2 || b.y < 2 || b.x + s > N - 2 || b.y + sy > N - 2) edge = b;
    for (let y = b.y; y < b.y + sy; y++) {
      for (let x = b.x; x < b.x + s; x++) {
        if (occ[y * N + x]) { overlap = [b.type, x, y, occ[y * N + x]]; break; }
        occ[y * N + x] = b.type;
      }
      if (overlap) break;
    }
    if (overlap) break;
  }
  ok(tag + ' без пересечений', !overlap, overlap);
  ok(tag + ' в границах поля', !outField, outField);
  ok(tag + ' не на краю поля', !edge, edge && [edge.type, edge.x, edge.y]);

  // лимиты и уровни
  const counts = {};
  let overLimit = null, overLevel = null;
  for (const b of build) {
    counts[b.type] = (counts[b.type] || 0) + 1;
    const lim = TH[lv.th - 1].limits[b.type] || 0;
    if (counts[b.type] > lim) overLimit = [b.type, counts[b.type], lim];
    const def = Sky.Data.buildings[b.type];
    let maxLvl = 1;
    (def.levels || []).forEach(l => { if ((l.th || 1) <= lv.th) maxLvl = Math.max(maxLvl, l.lvl); });
    if (b.level > maxLvl) overLevel = [b.type, b.level, maxLvl];
  }
  ok(tag + ' лимиты соблюдены', !overLimit, overLimit);
  ok(tag + ' уровни не выше TH', !overLevel, overLevel);

  // воздух
  if (lv.th >= 4) {
    ok(tag + ' есть ПВО', (counts.air_defense || 0) >= 1, counts.air_defense || 0);
  }

  // HP
  let hp = 0;
  for (const b of base.buildings) hp += b.maxHp || 0;

  // совместимость со сценой боя (battle.js пропускает записи без def)
  const noDef = base.buildings.filter(x => !x.def || !x.maxHp || !x.w);
  ok(tag + ' все объекты с def/hp (для боя)', noDef.length === 0, noDef.length);
  ok(tag + ' стены входят в buildings', lv.th < 2 || base.buildings.some(x => x.wall));

  bases.push({
    id: lv.id, th: lv.th, param: lv.params, spec: base.specId,
    buildings: build.length, walls: walls.length, hp: hp,
    loot: base.loot.gold, rings: base.rings
  });
}

// все 26 архетипов должны встретиться среди 50 уровней
const usedSpecs = new Set(bases.map(b => b.spec).filter(Boolean));
ok('использованы все 26 архетипов', usedSpecs.size === 26,
  { used: usedSpecs.size, list: Array.from(usedSpecs) });
ok('у каждого уровня есть архетип', bases.length === 50 &&
  bases.every(b => !!b.spec), bases.filter(b => !b.spec).map(b => b.id));
ok('соседние уровни региона не повторяют архетип', (() => {
  for (let i = 1; i < bases.length; i++) {
    if (bases[i].th !== bases[i - 1].th) continue;
    if (bases[i].spec === bases[i - 1].spec) return false;
  }
  return true;
})(), bases.map(b => b.id + ':' + b.spec));

// детерминизм
for (let i = 0; i < levels.length; i += 7) {
  const a = Sky.PveLayouts.build(levels[i]);
  const b = Sky.PveLayouts.build(levels[i]);
  const ja = JSON.stringify(a.buildings.map(x => [x.type, x.level, x.x, x.y]))
    + JSON.stringify(a.walls.map(x => [x.x, x.y]));
  const jb = JSON.stringify(b.buildings.map(x => [x.type, x.level, x.x, x.y]))
    + JSON.stringify(b.walls.map(x => [x.x, x.y]));
  ok('детерминизм lv' + levels[i].id, ja === jb);
}

// HP растёт с номером уровня
let hpDrops = 0, hpTies = 0;
for (let i = 1; i < bases.length; i++) {
  if (bases[i].hp < bases[i - 1].hp) {
    hpDrops++;
    if (hpDrops <= 6) {
      console.log('  HP вниз: lv' + (i) + ' ' + bases[i - 1].hp + ' → lv' + (i + 1) + ' ' + bases[i].hp);
    }
  } else if (bases[i].hp === bases[i - 1].hp) hpTies++;
}
ok('суммарное HP не падает с номером уровня', hpDrops === 0, { hpDrops, hpTies });

// сводка
const byTh = {};
for (const b of bases) {
  const r = byTh[b.th] = byTh[b.th] || { n: 0, walls: 0, bld: 0, hp: 0, loot: 0 };
  r.n++; r.walls += b.walls; r.bld += b.buildings; r.hp += b.hp; r.loot += b.loot;
}

console.log('');
console.log('TH | баз | стен ср. | зданий ср. | HP ср.   | лут ср.  | стены 1→5');
console.log('---+-----+----------+------------+----------+----------+------------------');
for (let th = 1; th <= 10; th++) {
  const r = byTh[th];
  if (!r) continue;
  const seq = bases.filter(b => b.th === th).map(b => b.walls).join(',');
  console.log(
    String(th).padStart(2) + ' | ' +
    String(r.n).padStart(3) + ' | ' +
    (r.walls / r.n).toFixed(1).padStart(8) + ' | ' +
    (r.bld / r.n).toFixed(1).padStart(10) + ' | ' +
    Math.round(r.hp / r.n).toString().padStart(8) + ' | ' +
    Math.round(r.loot / r.n).toString().padStart(8) + ' | ' +
    seq
  );
}
console.log('');
console.log('Архетипы: ' + Array.from(new Set(bases.map(b => b.spec))).join(', '));
console.log('Сгенерировано за ' + (Date.now() - t0) + ' мс');
console.log('Проверок: ' + pass + ' ок, ' + fail + ' провалов');
process.exit(fail ? 1 : 0);
