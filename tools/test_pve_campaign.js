/* Проверка ПвЕ-кампании без браузера: node tools/test_pve_campaign.js
   Алмазы (один источник), прогресс/следующий уровень, pendingReward,
   нормализация сейва, кэш баз и гейт Цитадели без ловушек. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const store = {};
const ctx = {
  console,
  setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  performance: { now: () => Date.now() },
  localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  },
  document: { addEventListener() {}, getElementById: () => null, createElement: () => null },
  window: null
};
ctx.window = ctx;
vm.createContext(ctx);

const files = [
  'js/config.js', 'js/core/iso.js', 'js/core/bus.js', 'js/core/scenes.js',
  'js/data/buildings.js', 'js/data/traps.js', 'js/data/units.js', 'js/data/citadel.js',
  'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
  'js/pve/levels.js', 'js/pve/layouts_data.js', 'js/pve/layouts.js', 'js/pve/campaign.js',
  'js/core/state.js',
  'js/battle/enemybase.js', 'js/core/match.js', 'js/battle/battle.js'
];
for (const f of files) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });

const Sky = ctx.window.Sky;
const S = Sky.State;
const Pve = Sky.Pve;
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('  FAIL:', name, extra === undefined ? '' : JSON.stringify(extra));
  return false;
}

function fresh() {
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  S.game.pve = {};
  S.game.resources.gems = 0;
}

/* Имитирует полный путь боя: applyBattleResult (алмазы) → onBattleResult (прогресс/лут). */
function play(id, stars, percent) {
  const lv = Sky.PveData.levels[id];
  const res = {
    stars, percent, pvp: false, pveId: id, th: lv ? lv.th : 1,
    levelName: lv ? lv.name : '', regionName: lv ? lv.regionName : '',
    thDown: stars >= 2, loot: { gold: 0, elixir: 0, dark: 0 }
  };
  S.applyBattleResult(res);
  const pr = Pve.onBattleResult(id, res);
  return { res, pr };
}

/* ================= 1. Алмазы ПвЕ: один источник истины ================= */
{
  fresh();
  const g = S.game;
  const lv1 = Sky.PveData.levels[1];
  const lv5 = Sky.PveData.levels[5];
  ok('алмазы: у обычного уровня 1 алмаз за первое прохождение, у босса тоже 1',
    lv1.firstReward.gems === 1 && lv5.firstReward.gems === 1,
    { lv1: lv1.firstReward.gems, lv5: lv5.firstReward.gems });

  // Первое 3★ обычного уровня: 1 за звёзды + 1 за первое прохождение.
  const a = play(1, 3, 100);
  ok('алмазы: первое 3★ даёт 1+1=2 без двойного счёта',
    a.res.gems === 2 && a.res.gemsStars === 1 && a.res.gemsFirst === 1 &&
    a.pr.reward.gems === 2 && a.pr.gems.total === 2 &&
    a.pr.gems.stars === 1 && a.pr.gems.first === 1 &&
    S.amount('gems') === 2 && Pve.stars(1) === 3 && g.pve.rewarded[1] === true,
    { res: a.res, pr: a.pr, gems: S.amount('gems'), pve: g.pve });
  ok('алмазы: onBattleResult возвращает имя уровня и региона',
    a.pr.levelName === lv1.name && a.pr.regionName === lv1.regionName,
    { levelName: a.pr.levelName, regionName: a.pr.regionName });

  // Повтор 3★: алмазов и первого лута нет.
  const goldAfterFirst = S.amount('gold');
  const b = play(1, 3, 100);
  ok('алмазы: повтор 3★ даёт 0',
    b.res.gems === 0 && b.res.gemsStars === 0 && b.res.gemsFirst === 0 &&
    b.pr.first === false && b.pr.reward.gems === 0 && b.pr.gems.total === 0 &&
    S.amount('gems') === 2 && S.amount('gold') === goldAfterFirst,
    { res: b.res, pr: b.pr, gems: S.amount('gems'), gold: S.amount('gold') });

  // 1★ → 3★: сначала 1 за звезду + 1 за первое; новые звёзды не превышают halfReward(3)=1.
  const c1 = play(2, 1, 50);
  ok('алмазы: первое 1★ даёт 1 за звезду + 1 за первое прохождение',
    c1.res.gems === 2 && c1.res.gemsStars === 1 && c1.res.gemsFirst === 1 &&
    c1.pr.first === true && S.amount('gems') === 4,
    { res: c1.res, pr: c1.pr, gems: S.amount('gems') });
  const c2 = play(2, 3, 100);
  ok('алмазы: 1★→3★ не превышает лимит 1 алмаз за звёзды уровня',
    c2.res.gems === 0 && c2.res.gemsStars === 0 && c2.res.gemsFirst === 0 &&
    c2.pr.first === false && c2.pr.gems.total === 0 &&
    c2.pr.reward.gems === 0 && S.amount('gems') === 4 &&
    Pve.stars(2) === 3 && g.pve.firstGems[2] === true,
    { res: c2.res, pr: c2.pr, gems: S.amount('gems') });

  // Босс: 1 за звёзды + 1 за первое прохождение.
  const boss = play(5, 3, 100);
  ok('алмазы: босс за первое 3★ даёт 1+1=2',
    boss.res.gems === 2 && boss.res.gemsStars === 1 && boss.res.gemsFirst === 1 &&
    boss.pr.first === true && boss.pr.firstReward.gems === 1 &&
    boss.pr.reward.gems === 2 && S.amount('gems') === 6 && Pve.stars(5) === 3,
    { res: boss.res, pr: boss.pr, gems: S.amount('gems') });

  // Повтор боя босса — 0.
  const boss2 = play(5, 3, 100);
  ok('алмазы: повтор босса даёт 0',
    boss2.res.gems === 0 && S.amount('gems') === 6, { res: boss2.res });

  // Журнал: pveId / levelName / regionName.
  const entry = g.attackLog[0];
  ok('журнал: ПвЕ хранит pveId, levelName, regionName',
    entry && entry.type === 'pve' && entry.pveId === 5 &&
    entry.levelName === lv5.name && entry.regionName === lv5.regionName,
    entry);

  // ПвП имя соперника в журнале.
  S.applyBattleResult({ stars: 2, percent: 70, pvp: true, trophies: 20, th: 5,
    opponentName: 'Враг Севера', loot: { gold: 0, elixir: 0, dark: 0 } });
  const pvpEntry = g.attackLog[0];
  ok('журнал: ПвП хранит имя соперника',
    pvpEntry && pvpEntry.type === 'pvp' && pvpEntry.opponentName === 'Враг Севера',
    pvpEntry);
}

/* ================= 2. Одиночный onBattleResult не начисляет алмазы ================= */
{
  fresh();
  const before = S.amount('gems');
  const pr = Pve.onBattleResult(3, { stars: 3, percent: 100 });
  ok('onBattleResult сам по себе не начисляет алмазы',
    S.amount('gems') === before && pr && pr.reward.gems === 0 &&
    pr.gems.total === 0 && pr.first === true && Pve.stars(3) === 3,
    { gems: S.amount('gems'), pr });
}

/* ================= 2b. onBattleResult видит начисленное, даже если res без gems ================= */
{
  fresh();
  S.applyBattleResult({ stars: 3, percent: 100, pvp: false, pveId: 1, loot: {} });
  const pr = Pve.onBattleResult(1, { stars: 3, percent: 100 });
  ok('onBattleResult: фактически начисленные алмазы подхватываются из applyBattleResult',
    pr.reward.gems === 2 && pr.gems.total === 2 && pr.gems.stars === 1 &&
    pr.gems.first === 1 && S.amount('gems') === 2,
    { reward: pr.reward, gems: pr.gems, bal: S.amount('gems') });
}

/* ================= 3. Гейт Цитадели: ловушки не считаются зданиями ================= */
{
  fresh();
  const g = S.game;
  g.pve = { stars: { 20: 3 } };
  const thb = g.buildings.find(b => b.type === 'citadel');
  thb.level = 4;
  thb.upTo = null;
  thb.upEnd = null;
  g.buildings = g.buildings.filter(b => b.type === 'citadel');

  let trapType = null;
  for (const id in Sky.Data.buildings) {
    const d = Sky.Data.buildings[id];
    if (d && d.category === 'trap' && (d.unlockTH || 1) <= 4) { trapType = id; break; }
  }
  ok('гейт: нашёлся тип ловушки для TH4', !!trapType);
  for (let i = 0; i < 4; i++) {
    g.buildings.push({
      uid: g.nextUid++, type: trapType, x: i * 2, y: 0,
      level: S.maxLevelFor(trapType), upTo: null, upEnd: null,
      lastCollect: Date.now(), stored: 0
    });
  }
  g.buildings.push({
    uid: g.nextUid++, type: 'wall', x: 10, y: 10, level: S.maxLevelFor('wall'),
    upTo: null, upEnd: null, lastCollect: Date.now(), stored: 0
  });
  g.buildings.push({
    uid: g.nextUid++, type: 'masters_house', x: 12, y: 10, level: S.maxLevelFor('masters_house'),
    upTo: null, upEnd: null, lastCollect: Date.now(), stored: 0
  });
  const gate = S.citadelGate(5);
  ok('гейт: 4 max-ловушки, стена и хижина не проходят испытание Цитадели',
    S.maxedBuildingsForTH() === 0 && gate.maxed === 0 && gate.stars === 3 &&
    gate.ok === false && /Здания на максимуме/.test(gate.error),
    { maxed: S.maxedBuildingsForTH(), gate });

  // Обычное max-здание всё ещё считается.
  g.buildings.push({
    uid: g.nextUid++, type: 'yadrostrel', x: 20, y: 20, level: S.maxLevelFor('yadrostrel'),
    upTo: null, upEnd: null, lastCollect: Date.now(), stored: 0
  });
  ok('гейт: обычное здание на максимуме считается',
    S.maxedBuildingsForTH() === 1 && S.citadelGate(5).maxed === 1,
    { maxed: S.maxedBuildingsForTH() });
}

/* ================= 4. Нормализация game.pve при загрузке ================= */
{
  S.newGame();
  const save = JSON.parse(JSON.stringify(S.game));
  save.obstacles = [];
  save.lastObstacle = Date.now();
  save.pve = {
    stars: [1, 2, 3],
    best: { 1: 500, 2: '87', 60: 3, bad: 50 },
    rewarded: { 1: 1, 99: true },
    gemStars: { 1: '9' },
    firstGems: { 2: 1, 0: true },
    current: 999,
    last: -4,
    pendingReward: { gold: -5, elixir: '100', gems: 2 },
    seenMap: 1,
    fromMap: 'yes'
  };
  store[Sky.Config.SAVE_KEY] = JSON.stringify(save);
  S.game = null;
  S.load();
  const p = S.game.pve;
  ok('нормализация: массив pve заменён на объект',
    p && typeof p === 'object' && !Array.isArray(p) && p.stars && !Array.isArray(p.stars), p);
  ok('нормализация: best обрезан 0..100, битые ключи удалены',
    p.best[1] === 100 && p.best[2] === 87 && p.best[60] === undefined && p.best.bad === undefined,
    p.best);
  ok('нормализация: флаги boolean, id только 1..50',
    p.rewarded[1] === true && p.rewarded[99] === undefined &&
    p.firstGems[2] === true && p.firstGems[0] === undefined,
    { rewarded: p.rewarded, firstGems: p.firstGems });
  ok('нормализация: gemStars в 0..3, current/last/seenMap/fromMap',
    p.gemStars[1] === 3 && p.current === undefined && p.last === undefined &&
    p.seenMap === true && p.fromMap === true, p);
  ok('нормализация: pendingReward неотрицательный и числовой',
    p.pendingReward && p.pendingReward.gold === 0 &&
    p.pendingReward.elixir === 100 && p.pendingReward.gems === 2,
    p.pendingReward);

  // pve: [] → объект.
  const save2 = JSON.parse(JSON.stringify(S.game));
  save2.pve = [];
  store[Sky.Config.SAVE_KEY] = JSON.stringify(save2);
  S.game = null;
  S.load();
  ok('нормализация: pve: [] превращается в объект со звёздами',
    S.game.pve && typeof S.game.pve === 'object' && !Array.isArray(S.game.pve) &&
    S.game.pve.stars && typeof S.game.pve.stars === 'object', S.game.pve);
}

/* ================= 5. Pve.state() без побочных эффектов и без game ================= */
{
  S.newGame();
  S.game.pve = { stars: { 1: 2 }, best: { 1: 50 }, current: 2 };
  const before = JSON.stringify(S.game.pve);
  Pve.state();
  Pve.stars(1);
  Pve.best(1);
  Pve.totalStars();
  Pve.clearedCount();
  Pve.regionProgress(1);
  Pve.pending();
  Pve.nextStatus();
  Pve.canPlay(1);
  const after = JSON.stringify(S.game.pve);
  ok('state(): чтение не мутирует game.pve', before === after, { before, after });

  const savedGame = S.game;
  S.game = null;
  let threw = false;
  try {
    Pve.state();
    Pve.stars(1);
    Pve.totalStars();
    Pve.regionProgress(1);
    Pve.pending();
    Pve.nextStatus();
    Pve.canPlay(1);
  } catch (e) { threw = true; }
  ok('state(): без game не падает', !threw);
  S.game = savedGame;
}

/* ================= 6. nextStatus: расширенные поля и allDone ================= */
{
  S.newGame();
  S.game.pve = { stars: { 1: 3 } };
  const st = Pve.nextStatus();
  const lv2 = Sky.PveData.levels[2];
  ok('nextStatus: id/ok/levelName/regionName/needTH',
    st.id === 2 && st.ok === true && st.levelName === lv2.name &&
    st.regionName === lv2.regionName && st.needTH === 1 && st.allDone === false,
    st);

  S.game.pve = { stars: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 } };
  const locked = Pve.nextStatus();
  const lv6 = Sky.PveData.levels[6];
  ok('nextStatus: закрытый Цитаделью следующий уровень тоже описан',
    locked.id === 6 && locked.ok === false && locked.code === 'th' &&
    locked.needTH === 2 && locked.levelName === lv6.name &&
    locked.regionName === lv6.regionName && /Цитадель 2/.test(locked.reason),
    locked);

  const all = {};
  for (let id = 1; id <= 50; id++) all[id] = 3;
  S.game.pve = { stars: all };
  const done = Pve.nextStatus();
  ok('nextStatus: allDone с 150 звёздами',
    done.allDone === true && done.id === null && done.levelName === '' &&
    done.needTH === 0 && Pve.nextLevel() === null && Pve.totalStars() === 150,
    done);
}

/* ================= 7. pendingReward и немедленное сохранение ================= */
{
  fresh();
  const g = S.game;
  // Заполняем склады, чтобы первая награда не влезла и ушла в pending.
  g.resources.gold = S.capacity('gold');
  g.resources.elixir = S.capacity('elixir');
  for (const k in store) if (k === Sky.Config.SAVE_KEY) delete store[k];
  const a = play(1, 3, 100);
  ok('pending: первая награда частично отложена и алмазы начислены',
    a.pr.first === true && a.pr.reward.gems === 2 && S.amount('gems') === 2 &&
    a.pr.pending.gold > 0 && a.pr.pending.elixir > 0 &&
    a.pr.pendingTotal.gold === a.pr.pending.gold &&
    Pve.pending().gold === a.pr.pending.gold,
    { reward: a.pr.reward, pending: a.pr.pending, total: a.pr.pendingTotal, pub: Pve.pending() });

  const raw = store[Sky.Config.SAVE_KEY];
  let saved = null;
  try { saved = raw ? JSON.parse(raw) : null; } catch (e) { saved = null; }
  ok('pending: onBattleResult сохраняет сейв немедленно',
    !!saved && saved.pve && saved.pve.stars && saved.pve.stars[1] === 3 &&
    saved.pve.rewarded && saved.pve.rewarded[1] === true &&
    saved.pve.pendingReward && saved.pve.pendingReward.gold > 0,
    saved && saved.pve);

  // Освобождаем склады — отложенная награда зачисляется.
  const beforeGold = 0;
  g.resources.gold = beforeGold;
  g.resources.elixir = beforeGold;
  const claim = Pve.claimPending();
  ok('pending: claimPending зачисляет отложенное при появлении места',
    claim.ok === true && claim.claimed.gold > 0 && claim.claimed.elixir > 0 &&
    S.amount('gold') === claim.claimed.gold && S.amount('elixir') === claim.claimed.elixir &&
    Pve.pending().gold === 0 && Pve.pending().elixir === 0,
    { claim, pend: Pve.pending(), gold: S.amount('gold'), elixir: S.amount('elixir') });
}

/* ================= 8. Кэш баз и единый источник лута ================= */
{
  fresh();
  const lv1 = Sky.PveData.levels[1];
  const a = Pve.generate(1);
  const b = Pve.generate(1);
  ok('кэш: generate возвращает клон, а не тот же объект',
    !!a && !!b && a !== b && a.buildings !== b.buildings &&
    a.walls !== b.walls && a.loot !== b.loot, { a: !!a, b: !!b });

  ok('кэш: generate переносит защитных героев (клон массива)',
    Array.isArray(a.heroes) && Array.isArray(b.heroes) && a.heroes !== b.heroes &&
    a.heroes.length === 1 && a.heroes[0] !== b.heroes[0] &&
    a.heroes[0].id === 'strazh' && a.heroes[0].level === 1,
    { a: a.heroes, b: b.heroes });
  const origX = a.buildings[0].x;
  const origWalls = a.walls.length;
  a.buildings[0].x = 99;
  a.buildings.push({ type: 'yadrostrel', x: 0, y: 0, level: 1, w: 3, h: 3 });
  if (a.walls[0]) a.walls[0].x = 77;
  a.loot.gold = 1;
  a.heroes[0].level = 99;
  a.heroes.push({ id: 'fake', level: 1, x: 0, y: 0 });
  if (a.meta && Array.isArray(a.meta.gateCells)) a.meta.gateCells.push({ x: 1, y: 1 });
  const c = Pve.generate(1);
  ok('кэш: мутация клона героев не портит кэш',
    c.heroes.length === 1 && c.heroes[0].id === 'strazh' && c.heroes[0].level === 1,
    c.heroes);
  ok('кэш: мутация результата боем/вызовом не портит кэш',
    c.buildings.length === b.buildings.length && c.buildings[0].x === origX &&
    c.walls.length === origWalls && (!a.walls[0] || c.walls[0].x !== 77) &&
    c.loot.gold === lv1.loot.gold,
    { x: c.buildings[0].x, n: c.buildings.length, loot: c.loot });

  const loot = Pve.lootFor(lv1);
  ok('лут: Pve.generate использует единый loot из levels.js',
    loot.gold === lv1.loot.gold && loot.elixir === lv1.loot.elixir &&
    loot.dark === lv1.loot.dark && c.loot.gold === loot.gold &&
    c.loot.elixir === loot.elixir && c.loot.dark === loot.dark,
    { loot, level: lv1.loot, base: c.loot });

  const fb = Pve.lootFor({ loot: null }, { gold: 7, elixir: 8, dark: 0 });
  ok('лут: fallback на layouts.loot, если в levels нет',
    fb.gold === 7 && fb.elixir === 8 && fb.dark === 0, fb);

  Pve.generate(2);
  Pve.generate(3);
  ok('кэш: LRU не разрастается больше 2 баз', Pve._baseCache.size <= 2, Pve._baseCache.size);

  const d1 = JSON.stringify(Pve.generate(2).buildings.map(x => [x.type, x.level, x.x, x.y]));
  const d2 = JSON.stringify(Pve.generate(2).buildings.map(x => [x.type, x.level, x.x, x.y]));
  ok('кэш: генерация остаётся детерминированной', d1 === d2);
}

/* ================= 8b. Зал героев на всех Цитаделях 1..10 ================= */
{
  fresh();
  const noBase = [], hallBad = [];
  const hallByTh = {};
  for (let id = 1; id <= 50; id++) {
    const base = Pve.generate(id);
    if (!base || !Array.isArray(base.buildings)) { noBase.push(id); continue; }
    const halls = base.buildings.filter(b => b && !b.wall && b.type === 'heroes_hall');
    if (halls.length === 1) hallByTh[base.th] = (hallByTh[base.th] || 0) + 1;
    if (halls.length !== 1) hallBad.push({ id, th: base.th, halls: halls.length });
  }
  ok('базы TH1..TH10 (50 уровней) генерируются без ошибок',
    noBase.length === 0, noBase);
  ok('Зал героев есть ровно 1 на каждом из 50 уровней, включая TH1',
    hallBad.length === 0 && [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].every(th => hallByTh[th] === 5),
    { hallBad: hallBad.slice(0, 5), hallByTh });

  // EnemyBase (ПвП/фолбэк): Зал героев тоже на всех TH, включая TH1.
  const ebBad = [];
  for (let th = 1; th <= 10; th++) {
    const eb = Sky.EnemyBase.generate(th, 20261219 + th);
    const blds = eb.buildings.filter(b => !b.wall);
    const halls = blds.filter(b => b.type === 'heroes_hall');
    const row = Sky.Data.townHall.levels[th - 1];
    if (halls.length !== 1 || blds.length > row.maxBuildings) {
      ebBad.push({ th, halls: halls.length, bld: blds.length, max: row.maxBuildings });
    }
  }
  ok('EnemyBase: Зал героев на TH1..TH10, лимит построек не превышен',
    ebBad.length === 0, ebBad);
}

/* ================= 9. Стены ПвЕ не дублируются после cloneBase + resetCombat ================= */
{
  fresh();
  const BT = Sky.Battle && Sky.Battle._test;
  ok('стены: Sky.Battle._test.resetCombat доступен', !!(BT && BT.resetCombat));
  if (BT && BT.resetCombat) {
    /* 9a. Уровень 10: клон один раз, walls ссылаются на те же объекты, что и
       соответствующие стены в buildings. */
    const base10 = Pve.generate(10);
    const cached10 = Pve._baseCache.get('id:10');
    ok('стены: уровень 10 сгенерирован и лежит в кэше', !!base10 && !!cached10);
    if (base10 && cached10) {
      const wallSet10 = new Set(base10.walls);
      let allWallsInBuildings = true;
      let allDistinctFromCache = true;
      for (let i = 0; i < base10.walls.length; i++) {
        const w = base10.walls[i];
        if (base10.buildings.indexOf(w) < 0) allWallsInBuildings = false;
        if (cached10.walls[i] === w) allDistinctFromCache = false;
      }
      for (let i = 0; i < base10.buildings.length; i++) {
        if (base10.buildings[i] === cached10.buildings[i]) allDistinctFromCache = false;
      }
      /* Старый→новый маппинг: каждая стена из кэша должна дать тот же клон,
         что и в buildings на той же позиции. */
      let mappingOk = true;
      for (let i = 0; i < cached10.walls.length; i++) {
        const bi = cached10.buildings.indexOf(cached10.walls[i]);
        if (bi < 0 || base10.walls[i] !== base10.buildings[bi]) mappingOk = false;
      }
      ok('стены: уровень 10 — walls.length как в исходной раскладке, без дублей',
        base10.walls.length === cached10.walls.length &&
        wallSet10.size === base10.walls.length &&
        base10.walls.length > 0,
        { got: base10.walls.length, expected: cached10.walls.length, unique: wallSet10.size });
      ok('стены: уровень 10 — buildings и walls делят одни клоны (старый→новый)',
        allWallsInBuildings && mappingOk && allDistinctFromCache,
        { allWallsInBuildings, mappingOk, allDistinctFromCache });

      const beforeStory = JSON.stringify(base10.buildings.map(b => [b.type, b.x, b.y, b.level, b.hp]));
      BT.resetCombat(base10);
      const BS = Sky.Battle.state;
      const uids = new Set(BS.walls.map(w => w.uid));
      const nonWallCount = cached10.buildings.length - cached10.walls.length;
      ok('стены: resetCombat(уровень 10) не дублирует стены',
        BS.walls.length === base10.walls.length &&
        uids.size === BS.walls.length &&
        BS.buildings.length === nonWallCount,
        { walls: BS.walls.length, expected: base10.walls.length, uids: uids.size,
          buildings: BS.buildings.length, expectedBuildings: nonWallCount });

      /* Бой не мутирует кэш: следующий generate даёт те же данные и новые ссылки. */
      const afterStory = JSON.stringify(base10.buildings.map(b => [b.type, b.x, b.y, b.level, b.hp]));
      const fresh10 = Pve.generate(10);
      const freshStory = JSON.stringify(fresh10.buildings.map(b => [b.type, b.x, b.y, b.level, b.hp]));
      ok('стены: resetCombat не мутирует ни результат generate, ни кэш',
        beforeStory === afterStory && freshStory === beforeStory &&
        fresh10.walls.length === base10.walls.length &&
        fresh10.walls[0] !== base10.walls[0],
        { sameClone: beforeStory === afterStory, sameFresh: freshStory === beforeStory });
    }

    /* 9b. Уровни 6–50: после generate + resetCombat стен ровно столько же,
       сколько wall-объектов в раскладке, и ни одного дубля. */
    let checked = 0;
    let dupLevels = [];
    for (let id = 6; id <= 50; id++) {
      if (!Sky.PveData.levels[id]) continue;
      checked++;
      const gen = Pve.generate(id);
      if (!gen) { dupLevels.push({ id, error: 'no_base' }); continue; }
      const wallObjs = gen.buildings.filter(b => b && (b.wall || b.type === 'wall'));
      const uniqueRefs = new Set(gen.walls);
      if (gen.walls.length !== wallObjs.length || uniqueRefs.size !== gen.walls.length) {
        dupLevels.push({ id, walls: gen.walls.length, wallObjs: wallObjs.length, unique: uniqueRefs.size });
        continue;
      }
      BT.resetCombat(gen);
      const BS = Sky.Battle.state;
      const battleUids = new Set(BS.walls.map(w => w.uid));
      if (BS.walls.length !== wallObjs.length || battleUids.size !== BS.walls.length) {
        dupLevels.push({
          id, battleWalls: BS.walls.length, expected: wallObjs.length,
          battleUnique: battleUids.size
        });
      }
    }
    ok('стены: уровни 6–50 (минимум 10) без дублей после generate + resetCombat',
      checked >= 10 && dupLevels.length === 0, { checked, dupLevels: dupLevels.slice(0, 5) });

    /* 9c. Граничные раскладки: стена только в walls и стена в обоих массивах. */
    const origBuild = Sky.PveLayouts && Sky.PveLayouts.build;
    try {
      const rawWall = { type: 'wall', x: 2, y: 2, level: 1, wall: true };
      const rawTH = { type: 'citadel', x: 5, y: 5, level: 1 };
      const rawOnlyWall = { type: 'wall', x: 3, y: 3, level: 1, wall: true };
      if (Sky.PveLayouts) {
        Sky.PveLayouts.build = function (lv) {
          if (lv && lv.id === 999) {
            return { th: 1, seed: 1, buildings: [rawTH, rawWall], walls: [rawWall], traps: [], loot: { gold: 1, elixir: 1, dark: 0 } };
          }
          if (lv && lv.id === 998) {
            return { th: 1, seed: 1, buildings: [rawTH], walls: [rawOnlyWall], traps: [], loot: { gold: 1, elixir: 1, dark: 0 } };
          }
          return origBuild ? origBuild(lv) : null;
        };
        const shared = Pve.generate({ id: 999, seed: 1, th: 1, loot: { gold: 1, elixir: 1, dark: 0 } });
        ok('стены: общая стена в buildings/walls — один клон и одна ссылка',
          !!shared && shared.buildings.length === 2 && shared.walls.length === 1 &&
          shared.walls[0] === shared.buildings[1] && shared.walls[0] !== rawWall &&
          shared.buildings[0] !== rawTH, shared && {
            buildings: shared.buildings.length, walls: shared.walls.length,
            sameRef: shared.walls[0] === shared.buildings[1]
          });
        if (shared) {
          BT.resetCombat(shared);
          ok('стены: общая стена не дублируется в бою',
            Sky.Battle.state.walls.length === 1 && Sky.Battle.state.buildings.length === 1,
            { walls: Sky.Battle.state.walls.length, buildings: Sky.Battle.state.buildings.length });
        }
        const only = Pve.generate({ id: 998, seed: 1, th: 1, loot: { gold: 1, elixir: 1, dark: 0 } });
        ok('стены: стена только в walls клонируется и попадает в бой',
          !!only && only.buildings.length === 1 && only.walls.length === 1 &&
          only.walls[0] !== rawOnlyWall, only && {
            buildings: only.buildings.length, walls: only.walls.length
          });
        if (only) {
          BT.resetCombat(only);
          ok('стены: стена только в walls не теряется и не дублируется',
            Sky.Battle.state.walls.length === 1 && Sky.Battle.state.buildings.length === 1,
            { walls: Sky.Battle.state.walls.length, buildings: Sky.Battle.state.buildings.length });
        }
        Pve._baseCache.delete('id:999');
        Pve._baseCache.delete('id:998');
      }
    } finally {
      if (Sky.PveLayouts) Sky.PveLayouts.build = origBuild;
    }
  }
}

console.log('');
console.log('ПвЕ-кампания: ' + pass + ' ок, ' + fail + ' провалов');
process.exit(fail ? 1 : 0);
