/* Проверка генератора ПвЕ-раскладок: node tools/test_pve_layouts.js
   Генерирует все 50 уровней (10 Цитаделей × 5) и проверяет инварианты,
   структуру базы (кольца/секции/ворота/ловушки), размещение складов,
   роль и рост сложности. */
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
  'js/data/buildings.js', 'js/data/traps.js', 'js/data/units.js', 'js/data/citadel.js',
  'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
  'js/pve/levels.js', 'js/pve/layouts_data.js', 'js/pve/layouts.js'
];
for (const f of files) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}

const Sky = ctx.window.Sky;
const N = Sky.Config.GRID;
const CX = N / 2, CY = N / 2;
const levels = Sky.PveData.list;
const TH = Sky.Data.townHall.levels;

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('  FAIL:', name, extra === undefined ? '' : JSON.stringify(extra));
  return false;
}

function maxLevelFor(def, th) {
  let maxLvl = 1;
  (def.levels || []).forEach(l => { if ((l.th || 1) <= th) maxLvl = Math.max(maxLvl, l.lvl); });
  return maxLvl;
}

function metricFn(geom) {
  if (geom === 'diamond') return (x, y) => Math.abs(x + 0.5 - CX) + Math.abs(y + 0.5 - CY);
  return (x, y) => Math.max(Math.abs(x + 0.5 - CX), Math.abs(y + 0.5 - CY));
}
function interiorMaxFor(geom, r) {
  return geom === 'diamond' ? r - 1 : r - 1.5;
}
function rectRange(metric, x, y, w, h) {
  let mn = 1e9, mx = -1e9;
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      const d = metric(xx, yy);
      if (d < mn) mn = d;
      if (d > mx) mx = d;
    }
  }
  return { min: mn, max: mx };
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

const ROLES = new Set(['training', 'farm', 'trophy', 'war', 'hybrid', 'boss']);
const bases = [];
const t0 = Date.now();

for (const lv of levels) {
  const base = Sky.PveLayouts.build(lv);
  const tag = 'lv' + lv.id + '(TH' + lv.th + ')';
  if (!ok(tag + ' построена', !!base)) continue;

  const build = base.buildings.filter(b => !b.wall);
  const walls = base.walls;
  const traps = base.traps || [];
  const thB = build.filter(b => b.type === 'citadel');
  const meta = base.meta || {};
  const geom = meta.geometry || 'square';
  const metric = metricFn(geom);
  const rO = meta.outerR || 0;
  const rI = meta.innerR || 0;
  const thRow = TH[lv.th - 1];
  const limits = thRow.limits || {};
  const spec = Sky.PveLayoutData.byId[base.specId] || null;

  ok(tag + ' одна цитадель', thB.length === 1, thB.length);
  ok(tag + ' лут > 0', base.loot.gold > 0 && base.loot.elixir > 0, base.loot);
  if (lv.th >= 2) ok(tag + ' есть стены', walls.length > 0, walls.length);
  if (lv.th === 1) ok(tag + ' на TH1 стен нет', walls.length === 0, walls.length);
  ok(tag + ' стены в лимите', walls.length <= thRow.maxWalls,
    { walls: walls.length, limit: thRow.maxWalls });
  if (meta.wallBudgetTarget !== undefined) {
    ok(tag + ' бюджет стен израсходован', walls.length === meta.wallBudgetTarget,
      { walls: walls.length, target: meta.wallBudgetTarget });
  }
  ok(tag + ' лимит построек соблюдён', build.length <= thRow.maxBuildings,
    { count: build.length, max: thRow.maxBuildings });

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
    // Зал героев в ПвЕ обязателен с Цитадели 1 (минимум 1), даже если
    // старые данные/лимиты ещё отдают 0; после обновления данных lim=1.
    const lim = b.type === 'heroes_hall'
      ? Math.max(1, limits.heroes_hall | 0)
      : (limits[b.type] || 0);
    if (counts[b.type] > lim) overLimit = [b.type, counts[b.type], lim];
    const def = Sky.Data.buildings[b.type];
    const maxLvl = maxLevelFor(def, lv.th);
    if (b.level > maxLvl) overLevel = [b.type, b.level, maxLvl];
  }
  ok(tag + ' лимиты соблюдены', !overLimit, overLimit);
  ok(tag + ' уровни не выше TH', !overLevel, overLevel);

  // Зал героев: есть на всех Цитаделях 1..10 (герои патрулируют и защищают базу)
  const hallList = build.filter(b => b.type === 'heroes_hall');
  ok(tag + ' есть Зал героев (ровно 1)', hallList.length === 1, hallList.length);
  if (lv.params === 5) {
    ok(tag + ' босс имеет Зал героев', hallList.length === 1, hallList.length);
  }

  // Защитные герои: открытые по Цитадели, уровень max(1, TH - unlockTH + 1),
  // позиции — свободные клетки рядом с Залом героев, не на краю поля.
  const heroDefs = Sky.Data.units;
  const expectedHeroes = [];
  for (const hid of ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets']) {
    const hu = heroDefs[hid];
    if (!hu || hu.kind !== 'hero') continue;
    const unlock = hu.unlockTH || 1;
    if (unlock > lv.th) continue;
    expectedHeroes.push({ id: hid, level: Math.max(1, lv.th - unlock + 1) });
  }
  const baseHeroes = Array.isArray(base.heroes) ? base.heroes : [];
  ok(tag + ' защитные герои заданы по Цитадели',
    baseHeroes.length === expectedHeroes.length &&
    expectedHeroes.every(eh => baseHeroes.some(h => h.id === eh.id && h.level === eh.level)),
    { got: baseHeroes.map(h => h.id + ':' + h.level), expected: expectedHeroes.map(h => h.id + ':' + h.level) });
  ok(tag + ' защитные герои не дублируются',
    new Set(baseHeroes.map(h => h.id)).size === baseHeroes.length, baseHeroes.map(h => h.id));
  const trapCellSet = new Set(traps.map(t => t.x + ',' + t.y));
  const badHeroPos = [];
  for (const h of baseHeroes) {
    if (!Number.isInteger(h.x) || !Number.isInteger(h.y) ||
        h.x < 2 || h.y < 2 || h.x >= N - 2 || h.y >= N - 2) {
      badHeroPos.push(['bounds', h]); continue;
    }
    if (occ[h.y * N + h.x]) badHeroPos.push(['overlapBuild', h]);
    if (trapCellSet.has(h.x + ',' + h.y)) badHeroPos.push(['overlapTrap', h]);
    const hall = hallList[0];
    if (hall) {
      const hcx = hall.x + hall.w / 2, hcy = hall.y + hall.h / 2;
      const dc = Math.hypot(h.x + 0.5 - hcx, h.y + 0.5 - hcy);
      const dx = Math.max(hall.x - (h.x + 0.5), 0, (h.x + 0.5) - (hall.x + hall.w));
      const dy = Math.max(hall.y - (h.y + 0.5), 0, (h.y + 0.5) - (hall.y + hall.h));
      if (dc > 3.2 || Math.hypot(dx, dy) > 2.6) badHeroPos.push(['far', h, dc]);
    }
  }
  ok(tag + ' защитники стоят рядом с Залом героев на свободных клетках',
    badHeroPos.length === 0, badHeroPos);

  // все доступные типы зданий присутствуют, босс использует полные лимиты
  const absent = [];
  const notFull = [];
  for (const t in limits) {
    const lim = limits[t] | 0;
    if (t === 'wall' || !lim) continue;
    if (!counts[t]) absent.push(t);
    if (lv.params === 5 && counts[t] !== lim) notFull.push([t, counts[t] || 0, lim]);
  }
  ok(tag + ' все доступные здания есть', absent.length === 0, absent);
  if (lv.params === 5) ok(tag + ' босс использует полные лимиты', notFull.length === 0, notFull);

  // цитадель: ферма — снаружи/в поясе, война/кубки — в центре
  if (spec && thB.length) {
    const th = thB[0];
    const tr = rectRange(metric, th.x, th.y, th.w, th.h);
    const farmIntent = spec.purpose === 'farm' || base.role === 'farm';
    const centerIntent = (spec.purpose === 'war' || spec.purpose === 'trophy' ||
      base.role === 'war' || base.role === 'trophy');
    if (farmIntent && lv.th >= 2) {
      const coreLim = rI > 0 ? interiorMaxFor(geom, rI) : interiorMaxFor(geom, rO);
      ok(tag + ' фермерская Цитадель не в ядре', tr.min > coreLim + 0.01,
        { min: tr.min, coreLim, rI, rO });
    } else if (centerIntent) {
      const cx = th.x + th.w / 2, cy = th.y + th.h / 2;
      ok(tag + ' боевая/кубковая Цитадель в центре',
        Math.abs(cx - CX) <= 1 && Math.abs(cy - CY) <= 1, { cx, cy });
      if (lv.th >= 2) {
        const lim = rO > 0 ? interiorMaxFor(geom, rO) : 99;
        ok(tag + ' Центр Цитадели внутри стен', tr.max <= lim + 0.01,
          { max: tr.max, lim });
      }
    }
  }

  // склады — внутри стен, добыча — снаружи/в буфере
  if (lv.th >= 2) {
    const storages = build.filter(b => b.def && b.def.category === 'storage');
    ok(tag + ' есть склады', storages.length > 0, storages.length);
    const outStore = storages.filter(b => {
      const r = rectRange(metric, b.x, b.y, b.w, b.h);
      return r.max > interiorMaxFor(geom, rO) + 0.01;
    });
    ok(tag + ' склады внутри стен', outStore.length === 0,
      outStore.map(b => [b.type, b.x, b.y]));
    const outsideReq = geom === 'diamond' ? rO + 1 : rO + 0.5;
    const resources = build.filter(b => b.type === 'gold_vein' ||
      b.type === 'cloud_catcher' || b.type === 'deep_drill');
    const badRes = resources.filter(b => {
      const r = rectRange(metric, b.x, b.y, b.w, b.h);
      return r.min < outsideReq - 0.01;
    });
    ok(tag + ' сборщики снаружи/в буфере', badRes.length === 0,
      badRes.map(b => [b.type, b.x, b.y]));
  }

  // секции стен и ворота
  if (lv.th >= 2) {
    ok(tag + ' есть ворота', (base.gates || []).length >= 2, base.gates);
    ok(tag + ' ворота размечены', (meta.gateCells || []).length >= 4,
      (meta.gateCells || []).length);
  }
  if (lv.th >= 4) {
    ok(tag + ' несколько секций/колец стен', base.compartments >= 2,
      base.compartments);
    ok(tag + ' есть внутренний контур/перегородки',
      rI > 0 || (meta.dividerRuns || 0) > 0,
      { rI, dividerRuns: meta.dividerRuns });
    const wq = [0, 0, 0, 0];
    for (const w of walls) {
      const q = (w.x + 0.5 >= CX ? 1 : 0) + (w.y + 0.5 >= CY ? 2 : 0);
      wq[q]++;
    }
    ok(tag + ' стены окружают базу со всех сторон', wq.every(n => n >= 2), wq);
  }

  // ПВО и распределение обороны
  const defs = build.filter(b => b.def && b.def.category === 'defense');
  const ads = defs.filter(b => b.type === 'sky_shield');
  if (lv.th >= 4) {
    ok(tag + ' есть ПВО', ads.length >= 1, ads.length);
    const badAD = ads.filter(b => {
      const r = rectRange(metric, b.x, b.y, b.w, b.h);
      return r.max > interiorMaxFor(geom, rO) + 0.01;
    });
    ok(tag + ' ПВО внутри стен', badAD.length === 0, badAD.length);
  }
  if (ads.length >= 2) {
    let minAD = 1e9;
    const adCenters = ads.map(b => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 }));
    for (let i = 0; i < adCenters.length; i++) {
      for (let j = i + 1; j < adCenters.length; j++) {
        minAD = Math.min(minAD, Math.hypot(
          adCenters[i].x - adCenters[j].x, adCenters[i].y - adCenters[j].y));
      }
    }
    ok(tag + ' ПВО разнесены (не в одной точке)',
      minAD >= Math.max(5, rO * 0.55), { minAD, rO });
    const aq = new Set();
    for (const c of adCenters) {
      aq.add((c.x >= CX ? 1 : 0) + (c.y >= CY ? 2 : 0));
    }
    ok(tag + ' ПВО в разных секторах', aq.size >= Math.min(ads.length, 2), aq.size);
  }
  if (lv.th >= 4 && defs.length >= 4) {
    const centers = defs.map(b => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 }));
    const qs = [0, 0, 0, 0];
    let minDx = 9, maxDx = -9, minDy = 9, maxDy = -9;
    for (const c of centers) {
      qs[(c.x >= CX ? 1 : 0) + (c.y >= CY ? 2 : 0)]++;
      minDx = Math.min(minDx, c.x); maxDx = Math.max(maxDx, c.x);
      minDy = Math.min(minDy, c.y); maxDy = Math.max(maxDy, c.y);
    }
    ok(tag + ' оборона распределена по секторам',
      qs.filter(n => n > 0).length >= 3 && Math.max(...qs) / centers.length <= 0.7,
      qs);
    const spread = Math.max(maxDx - minDx, maxDy - minDy);
    ok(tag + ' оборона не свалена в кучу', spread >= rO * 0.9,
      { spread, rO });
    // подавляющая часть обороны — внутри стен (кроме тесных TH2)
    let defOut = 0;
    for (const b of defs) {
      const r = rectRange(metric, b.x, b.y, b.w, b.h);
      if (r.min > rO - 0.5 + 0.01) defOut++;
    }
    ok(tag + ' оборона прикрывает базу изнутри',
      defOut <= Math.max(1, Math.floor(defs.length * 0.1)), { defOut, total: defs.length });
  }

  // ловушки: лимит, типы, коридоры/ворота/ПВО, без наложений
  const maxTraps = thRow.maxTraps || 0;
  if (lv.th >= 3) {
    ok(tag + ' есть ловушки', traps.length > 0, traps.length);
    ok(tag + ' ловушки в лимите TH', traps.length <= maxTraps,
      { traps: traps.length, limit: maxTraps });
    if (lv.params === 5) {
      ok(tag + ' босс использует все ловушки', traps.length === maxTraps,
        { traps: traps.length, maxTraps });
    }
  } else {
    ok(tag + ' на TH1–TH2 ловушек нет', traps.length === 0, traps.length);
  }
  const trapOcc = new Uint8Array(N * N);
  const gateCells = meta.gateCells || [];
  let trapBad = null;
  for (const t of traps) {
    const def = Sky.Data.buildings[t.type];
    if (!def || def.category !== 'trap') { trapBad = ['badType', t.type]; break; }
    if ((def.unlockTH || 1) > lv.th) { trapBad = ['lockedTrap', t.type, lv.th]; break; }
    if (t.x < 0 || t.y < 0 || t.x >= N || t.y >= N) { trapBad = ['bounds', t]; break; }
    if (occ[t.y * N + t.x]) { trapBad = ['overlapBuild', t]; break; }
    if (trapOcc[t.y * N + t.x]) { trapBad = ['overlapTrap', t]; break; }
    if (t.level > maxLevelFor(def, lv.th)) { trapBad = ['level', t]; break; }
    trapOcc[t.y * N + t.x] = 1;
    if (def.targets === 'air') {
      let md = 99;
      for (const a of ads) {
        const d = Math.abs(a.x + a.w / 2 - (t.x + 0.5)) +
          Math.abs(a.y + a.h / 2 - (t.y + 0.5));
        if (d < md) md = d;
      }
      if (md > 4.5) { trapBad = ['airFar', t, md]; break; }
    } else {
      let md = 99;
      for (const g of gateCells) {
        const d = Math.abs(g.x - t.x) + Math.abs(g.y - t.y);
        if (d < md) md = d;
      }
      if (md > 3) { trapBad = ['groundFar', t, md]; break; }
    }
  }
  ok(tag + ' ловушки стоят в коридорах/у ворот/ПВО', !trapBad, trapBad);

  // HP
  let hp = 0;
  for (const b of base.buildings) hp += b.maxHp || 0;

  // совместимость со сценой боя (battle.js пропускает записи без def)
  const noDef = base.buildings.filter(x => !x.def || !x.maxHp || !x.w);
  ok(tag + ' все объекты с def/hp (для боя)', noDef.length === 0, noDef.length);
  ok(tag + ' стены входят в buildings', lv.th < 2 || base.buildings.some(x => x.wall));

  // роль и архетип
  ok(tag + ' роль задана из набора', ROLES.has(base.role), base.role);
  ok(tag + ' роль уровня совпадает с раскладкой', lv.role === base.role,
    { level: lv.role, base: base.role });

  bases.push({
    id: lv.id, th: lv.th, param: lv.params, spec: base.specId,
    role: base.role, buildings: build.length, walls: walls.length,
    traps: traps.length, hp: hp, loot: base.loot.gold, rings: base.rings,
    compartments: base.compartments, hall: hallList.length,
    heroes: baseHeroes.map(h => ({ id: h.id, level: h.level }))
  });
}

// Зал героев на всех TH 1..10 (по 5 уровней на Цитадель)
const hallByTh = {};
for (const b of bases) {
  hallByTh[b.th] = hallByTh[b.th] || 0;
  if (b.hall === 1) hallByTh[b.th]++;
}
ok('Зал героев присутствует на всех 50 уровнях (TH1..TH10)',
  bases.length === 50 && bases.every(b => b.hall === 1),
  bases.filter(b => b.hall !== 1).map(b => b.id + ':TH' + b.th + ':h' + b.hall));
ok('на каждой Цитадели 1..10 Зал героев есть во всех 5 базах',
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].every(th => hallByTh[th] === 5), hallByTh);

// Защитные герои по Цитаделям: TH2 → strazh 2 ур.; TH9 → 5 героев 9/7/5/3/1.
{
  const heroesStr = th => bases.filter(b => b.th === th)
    .map(b => b.heroes.map(h => h.id + ':' + h.level).join(','))
    .filter((v, i, a) => a.indexOf(v) === i);
  ok('TH1: только strazh 1 ур. во всех базах',
    bases.filter(b => b.th === 1).every(b => b.heroes.length === 1 &&
      b.heroes[0].id === 'strazh' && b.heroes[0].level === 1),
    bases.filter(b => b.th === 1).map(b => b.heroes));
  ok('TH2 (вкл. остров 2, уровень 8): ровно strazh 2 ур.',
    bases.filter(b => b.th === 2).every(b => b.heroes.length === 1 &&
      b.heroes[0].id === 'strazh' && b.heroes[0].level === 2),
    bases.filter(b => b.th === 2).map(b => b.heroes));
  const lv8 = bases.find(b => b.id === 8);
  ok('уровень 8 кампании (TH2): на базе strazh 2 ур.',
    !!lv8 && lv8.heroes.length === 1 && lv8.heroes[0].id === 'strazh' &&
      lv8.heroes[0].level === 2, lv8 && lv8.heroes);
  ok('TH3: strazh 3 + ohotnica 1',
    heroesStr(3).length === 1 && heroesStr(3)[0] === 'strazh:3,ohotnica:1', heroesStr(3));
  ok('TH5: strazh 5, ohotnica 3, iskrozhrets 1',
    heroesStr(5).length === 1 && heroesStr(5)[0] === 'strazh:5,ohotnica:3,iskrozhrets:1', heroesStr(5));
  ok('TH7: strazh 7, ohotnica 5, iskrozhrets 3, klinok 1',
    heroesStr(7).length === 1 &&
      heroesStr(7)[0] === 'strazh:7,ohotnica:5,iskrozhrets:3,klinok:1', heroesStr(7));
  ok('TH9: 5 героев с уровнями 9/7/5/3/1',
    heroesStr(9).length === 1 &&
      heroesStr(9)[0] === 'strazh:9,ohotnica:7,iskrozhrets:5,klinok:3,grozoderzhets:1', heroesStr(9));
  ok('TH10: 5 героев с уровнями 10/8/6/4/2',
    heroesStr(10).length === 1 &&
      heroesStr(10)[0] === 'strazh:10,ohotnica:8,iskrozhrets:6,klinok:4,grozoderzhets:2', heroesStr(10));
}

// В данных архетипов не осталось ссылок на удалённых героев king/queen/prince
ok('архетипы не ссылаются на удалённых героев (king/queen/prince)',
  !/\b(?:king|queen|prince)\b/i.test(JSON.stringify(Sky.PveLayoutData.archetypes)),
  Sky.PveLayoutData.archetypes.filter(a =>
    /\b(?:king|queen|prince)\b/i.test(JSON.stringify(a))).map(a => a.id));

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

// роли: первый уровень региона — обучающий, пятый — босс; все роли есть
ok('первый уровень каждого региона — обучающий',
  bases.filter(b => b.param === 1).every(b => b.role === 'training'));
ok('пятый уровень каждого региона — босс',
  bases.filter(b => b.param === 5).every(b => b.role === 'boss'));
const usedRoles = new Set(bases.map(b => b.role));
ok('в кампании представлены все 6 ролей',
  ['training', 'farm', 'trophy', 'war', 'hybrid', 'boss'].every(r => usedRoles.has(r)),
  Array.from(usedRoles));

// рост внутри региона: здания/стены/ловушки не убывают, HP растёт от 1 к 5
for (let th = 1; th <= 10; th++) {
  const row = bases.filter(b => b.th === th).sort((a, b) => a.param - b.param);
  let mono = true;
  for (let i = 1; i < row.length; i++) {
    if (row[i].buildings < row[i - 1].buildings ||
        row[i].walls < row[i - 1].walls ||
        row[i].traps < row[i - 1].traps) mono = false;
  }
  ok('TH' + th + ': рост зданий/стен/ловушек 1→5', mono,
    row.map(r => [r.buildings, r.walls, r.traps]));
  ok('TH' + th + ': HP босса выше старта', row[4].hp > row[0].hp,
    [row[0].hp, row[4].hp]);
}

// детерминизм
for (let i = 0; i < levels.length; i += 7) {
  const a = Sky.PveLayouts.build(levels[i]);
  const b = Sky.PveLayouts.build(levels[i]);
  if (!ok('детерминизм lv' + levels[i].id + ' построен', !!a && !!b)) continue;
  const ja = JSON.stringify(a.buildings.map(x => [x.type, x.level, x.x, x.y]))
    + JSON.stringify(a.walls.map(x => [x.x, x.y]))
    + JSON.stringify((a.traps || []).map(x => [x.type, x.level, x.x, x.y]))
    + JSON.stringify((a.heroes || []).map(x => [x.id, x.level, x.x, x.y]));
  const jb = JSON.stringify(b.buildings.map(x => [x.type, x.level, x.x, x.y]))
    + JSON.stringify(b.walls.map(x => [x.x, x.y]))
    + JSON.stringify((b.traps || []).map(x => [x.type, x.level, x.x, x.y]))
    + JSON.stringify((b.heroes || []).map(x => [x.id, x.level, x.x, x.y]));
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
  const r = byTh[b.th] = byTh[b.th] || { n: 0, walls: 0, bld: 0, traps: 0, hp: 0, loot: 0 };
  r.n++; r.walls += b.walls; r.bld += b.buildings; r.traps += b.traps;
  r.hp += b.hp; r.loot += b.loot;
}

/* Валидатор не пропускает некорректных героев/позиции/отсутствие Зала. */
{
  const bad = Sky.PveLayouts.validate({
    th: 1,
    buildings: [{ type: 'citadel', level: 1, x: 20, y: 20 }],
    walls: [], traps: [],
    heroes: [
      { id: 'grozoderzhets', level: 99, x: 0, y: 0 },
      { id: 'strazh', level: 99, x: 20, y: 20 }
    ],
    loot: {}
  });
  ok('validate: без Зала героев защитники отбрасываются', !!bad && bad.heroes.length === 0,
    bad && bad.heroes);
  const bad2 = Sky.PveLayouts.validate({
    th: 2,
    buildings: [
      { type: 'citadel', level: 2, x: 20, y: 20 },
      { type: 'heroes_hall', level: 1, x: 10, y: 10 }
    ],
    walls: [], traps: [],
    heroes: [
      { id: 'grozoderzhets', level: 1, x: 8, y: 8 },
      { id: 'strazh', level: 9, x: 8, y: 9 },
      { id: 'strazh', level: 2, x: 10, y: 10 },
      { id: 'strazh', level: 2, x: 8, y: 8 },
      { id: 'ohotnica', level: 1, x: 9, y: 9 }
    ],
    loot: {}
  });
  ok('validate: закрытый герой/уровень выше Цитадели/наложение/занятая клетка отбрасываются',
    !!bad2 && bad2.heroes.length === 1 && bad2.heroes[0].id === 'strazh' &&
      bad2.heroes[0].level === 2 && bad2.heroes[0].x === 8 && bad2.heroes[0].y === 8,
    bad2 && bad2.heroes);
}

console.log('');
console.log('TH | баз | стен ср. | зданий ср. | лов. ср. | HP ср.   | лут ср.  | стены 1→5');
console.log('---+-----+----------+------------+----------+----------+----------+------------------');
for (let th = 1; th <= 10; th++) {
  const r = byTh[th];
  if (!r) continue;
  const seq = bases.filter(b => b.th === th).map(b => b.walls).join(',');
  console.log(
    String(th).padStart(2) + ' | ' +
    String(r.n).padStart(3) + ' | ' +
    (r.walls / r.n).toFixed(1).padStart(8) + ' | ' +
    (r.bld / r.n).toFixed(1).padStart(10) + ' | ' +
    (r.traps / r.n).toFixed(1).padStart(8) + ' | ' +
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
