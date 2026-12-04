/* Проверка игровой логики без браузера: node tools/test_state.js */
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
  document: { addEventListener() {}, getElementById: () => null },
  window: null
};
ctx.window = ctx;
vm.createContext(ctx);

const files = [
  'js/config.js', 'js/core/bus.js', 'js/core/scenes.js',
  'js/data/buildings.js', 'js/data/units.js', 'js/data/townhall.js',
  'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
  'js/core/state.js',
  'js/battle/enemybase.js', 'js/core/match.js'
];
for (const f of files) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });

const Sky = ctx.window.Sky;
const S = Sky.State;
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; }
  else { fail++; console.log('  FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); }
}

function raiseTH(level) {
  S.game.resources.gold = 1e9;
  while (S.thLevel() < level) {
    const th = S.th();
    const r = S.upgrade(th.uid);
    if (!r.ok) { ok('TH апгрейд до ' + level, false, r); break; }
    th.upEnd = Date.now() - 1;
    S.tick(true);
  }
}

S.newGame();
const g = S.game;
// остальные сценарии проверяют постройки в фиксированных точках — убираем заросли
g.obstacles = [];
g.lastObstacle = Date.now();

ok('стартовых зданий 8', g.buildings.length === 8, g.buildings.length);
ok('TH = 1', S.thLevel() === 1);
ok('ёмкость золота 2500', S.capacity('gold') === 2500, S.capacity('gold'));
ok('армия 20', S.armyCap() === 20, S.armyCap());
ok('строителей 2', S.game.builders === 2);
ok('лимит пушек на TH1 = 1', S.limitOf('cannon') === 1);
ok('башня лучников закрыта', S.unlocked('archer_tower') === false);

// добыча
g.resources.gold = 0;
const mine = g.buildings.find(b => b.type === 'gold_mine');
mine.lastCollect = Date.now() - 3600 * 1000;
const pending = S.pendingLoot(mine);
ok('шахта накопила > 0', pending > 0, pending);
const got = S.collect(mine.uid);
ok('сбор добавил золото', got > 0 && S.amount('gold') === got, { got, gold: S.amount('gold') });

// улучшение
g.resources.gold = 100000;
const cannon = g.buildings.find(b => b.type === 'cannon');
const before = S.amount('gold');
const up = S.upgrade(cannon.uid);
ok('пушка улучшается', up.ok, up);
ok('списано золото', S.amount('gold') < before);
ok('строитель занят', S.freeBuilders() === 1, S.freeBuilders());
cannon.upEnd = Date.now() - 1;
S.tick(true);
ok('пушка стала 2 ур.', cannon.level === 2, cannon.level);
ok('строитель освободился', S.freeBuilders() === 2);

// ратуша
g.resources.gold = 100000000;
g.resources.elixir = 100000000;
g.resources.dark = 10000000;
for (let i = 0; i < 9; i++) {
  const th = S.th();
  const r = S.upgrade(th.uid);
  if (!r.ok) { ok('TH апгрейд ' + (i + 1), false, r); break; }
  if (th.upEnd) th.upEnd = Date.now() - 1;
  S.tick(true);
}
ok('TH = 10', S.thLevel() === 10, S.thLevel());
ok('строителей на TH10 = 2 (два домика)', S.game.builders === 2, S.game.builders);
ok('лимит пушек на TH10 = 6', S.limitOf('cannon') === 6, S.limitOf('cannon'));
ok('стены открыты', S.limitOf('wall') === 275, S.limitOf('wall'));
ok('TH11 недоступен', !S.upgrade(S.th().uid).ok);

// размещение
const p = S.place('archer_tower', 30, 26);
ok('башня лучников строится', p.ok, p);
if (p.ok) {
  p.building.upEnd = Date.now() - 1;
  S.tick(true);
  ok('башня достроена', p.building.level === 1, p.building.level);
}

// стена: без строителя, мгновенно
const wall = S.place('wall', 5, 5);
ok('стена ставится', wall.ok, wall);
if (wall.ok) {
  const r = S.upgrade(wall.building.uid);
  ok('стена улучшается без строителя', r.ok && wall.building.level === 2, { r, lvl: wall.building.level });
}

// армия
g.army = {};
const canT = S.canTrain('knight', 5);
ok('рыцаря можно тренировать', canT, { cap: S.armyCap(), used: S.armyUsed() });
const tr = S.train('knight', 5);
ok('тренировка запущена', tr.ok, tr);
g.training[0].endAt = Date.now() - 1;
S.tick(true);
ok('рыцари в армии', (g.army.knight || 0) === 5, g.army.knight);
ok('армия занята', S.armyUsed() === 5, S.armyUsed());

// сохранение
S.save();
const raw = store[Sky.Config.SAVE_KEY];
ok('сохранение записано', !!raw && JSON.parse(raw).buildings.length === g.buildings.length);

// загрузка
const count = g.buildings.length;
S.game = null;
S.load();
// пустой obstacles в сейве миграция заполняет зарослями — убираем их для фиксированных точек
S.game.obstacles = [];
S.game.lastObstacle = Date.now();
ok('загрузка восстановила базу', S.game.buildings.length === count, S.game.buildings.length);
ok('TH после загрузки 10', S.thLevel() === 10, S.thLevel());

// бой
const res = { stars: 2, percent: 64, trophies: 25, th: 10, loot: { gold: 5000, elixir: 5000, dark: 100 } };
const goldBefore = S.amount('gold');
S.applyBattleResult(res);
ok('лут начислен', S.amount('gold') >= goldBefore, { goldBefore, after: S.amount('gold') });
ok('кубки начислены', S.game.trophies === 25, S.game.trophies);
ok('гемы за звёзды', S.amount('gems') >= 4, S.amount('gems'));

// все здания имеют уровни и лимиты
for (const [id, def] of Object.entries(Sky.Data.buildings)) {
  ok('уровни ' + id, def.levels.length > 0 && def.levels[0].lvl === 1, def.levels.length);
  ok('лимит ' + id, S.limitOf(id) > 0 || id === 'townhall', S.limitOf(id));
}

/* ================= регрессии по BUG_AUDIT ================= */

// №20: апгрейд героя мгновенный и не требует строителя
{
  const altar = S.place('hero_altar', 10, 4);
  ok('№20 алтарь героев ставится', altar.ok, altar);
  if (altar.ok) { altar.building.upEnd = Date.now() - 1; S.tick(true); }
  ok('№20 алтарь достроен', S.heroAltarLevel() > 0, S.heroAltarLevel());

  const hire = S.upgradeHero('king');
  ok('№20 герой нанят', hire.ok && S.heroLevel('king') === 1, hire);

  const cannon10 = S.game.buildings.find(b => b.type === 'cannon');
  const mine10 = S.game.buildings.find(b => b.type === 'gold_mine');
  const j1 = S.upgrade(cannon10.uid);
  const j2 = S.upgrade(mine10.uid);
  ok('№20 все строители заняты', j1.ok && j2.ok && S.freeBuilders() === 0, { j1, j2, free: S.freeBuilders() });

  const upHero = S.upgradeHero('king');
  ok('№20 апгрейд героя без строителей', upHero.ok && S.heroLevel('king') === 2, { upHero, lvl: S.heroLevel('king') });
  ok('№20 герой не занимает строителя', S.freeBuilders() === 0 && S.activeJobs() === 2, { free: S.freeBuilders(), jobs: S.activeJobs() });
}

// №1: «Собрать всё» не уничтожает остаток при полном складе
{
  S.newGame();
  const cap = S.capacity('gold');
  S.game.resources.gold = cap;
  const mine = S.game.buildings.find(b => b.type === 'gold_mine');
  mine.lastCollect = Date.now() - 3 * 3600 * 1000;
  const before = S.pendingLoot(mine);
  let full = 0;
  const off = Sky.Bus.on('loot:full', () => { full++; });
  const got = S.collectAll();
  off();
  ok('№1 полный склад: золото не добавилось', (got.gold || 0) === 0 && S.amount('gold') === cap, { got, gold: S.amount('gold'), cap });
  ok('№1 остаток остался в шахте', S.pendingLoot(mine) > 0 && S.pendingLoot(mine) >= before - 1, { before, after: S.pendingLoot(mine) });
  ok('№1 время сбора сдвинуто назад', mine.lastCollect < Date.now(), mine.lastCollect);
  ok('№1 событие «Склады полны»', full > 0, full);
}

// №3: битый сейв (пустой buildings) → бэкап и новая игра
{
  const bad = JSON.stringify({ v: 1, buildings: [], resources: { gold: 0, elixir: 0, dark: 0, gems: 0 }, nextUid: 1 });
  store[Sky.Config.SAVE_KEY] = bad;
  const before = Object.keys(store).filter(k => k.indexOf('skyname_save_backup_') === 0).length;
  S.game = null;
  S.load();
  const backups = Object.keys(store).filter(k => k.indexOf('skyname_save_backup_') === 0);
  ok('№3 битый сейв → новая игра', !!S.game && S.game.buildings.length === 8 && S.thLevel() === 1 && !!S.th(), { n: S.game && S.game.buildings.length, th: S.thLevel() });
  ok('№3 ресурсы новой игры заданы числами', ['gold', 'elixir', 'dark', 'gems'].every(c => typeof S.game.resources[c] === 'number' && Number.isFinite(S.game.resources[c])), S.game.resources);
  ok('№3 битый сейв забэкаплен', backups.length === before + 1 && backups.some(k => store[k] === bad), { before, after: backups.length });
}

// №7: строители от фактических домиков
{
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  ok('№7 стартовые 2 домика = 2 строителя', S.game.builders === 2, S.game.builders);
  S.game.resources.gold = 100000;
  for (let i = 0; i < 2; i++) {
    const th = S.th();
    const r = S.upgrade(th.uid);
    ok('№7 TH апгрейд ' + (i + 1), r.ok, r);
    if (th.upEnd) th.upEnd = Date.now() - 1;
    S.tick(true);
  }
  ok('№7 TH = 3', S.thLevel() === 3, S.thLevel());
  const hut = S.place('builder_hut', 5, 5);
  ok('№7 третий домик ставится', hut.ok, hut);
  if (hut.ok) hut.building.upEnd = Date.now() - 1;
  S.tick(true);
  ok('№7 три домика = 3 строителя', S.game.builders === 3 && S.buildersForTH() === 3, { builders: S.game.builders, calc: S.buildersForTH() });
  if (hut.ok) {
    S.sell(hut.building.uid);
    ok('№7 продажа домика = 2 строителя', S.game.builders === 2, S.game.builders);
  }
}

// №7 (доп.): домик мастера ставится мгновенно даже при занятых строителях
{
  S.game.resources.gold = 100000;
  S.game.resources.elixir = 100000;
  const cannon = S.game.buildings.find(b => b.type === 'cannon');
  const mine = S.game.buildings.find(b => b.type === 'gold_mine');
  const j1 = S.upgrade(cannon.uid);
  const j2 = S.upgrade(mine.uid);
  ok('№7 доп.: 2 строителя заняты', j1.ok && j2.ok && S.freeBuilders() === 0, { j1, j2, free: S.freeBuilders() });

  const hut = S.place('builder_hut', 5, 5);
  ok('№7 доп.: домик ставится без свободного строителя', hut.ok && hut.building.level === 1 && hut.building.upEnd == null, hut);
  ok('№7 доп.: третий домик дал 3 строителя', S.game.builders === 3 && S.buildersForTH() === 3, { builders: S.game.builders, calc: S.buildersForTH() });

  S.sell(hut.building.uid);
  ok('№7 доп.: продажа домика уменьшает строителей', S.game.builders === 2, S.game.builders);
  for (const b of S.game.buildings.filter(x => x.type === 'builder_hut')) S.sell(b.uid);
  ok('№7 доп.: строителей не меньше 1', S.game.builders === 1, S.game.builders);
}

// №9: тренировка требует достроенную казарму
{
  S.game.buildings = S.game.buildings.filter(b => b.type !== 'barracks');
  ok('№9 без казармы canTrain = false', S.canTrain('knight', 1) === false);
  const r = S.train('knight', 1);
  ok('№9 без казармы «Нужна казарма 1»', !r.ok && r.error === 'Нужна казарма 1', r);
}

// №14: отмена партии сдвигает очередь
{
  S.newGame();
  S.game.resources.elixir = 100000;
  const a = S.train('knight', 1);
  const b = S.train('knight', 5);
  const c = S.train('knight', 1);
  ok('№14 три партии поставлены', a.ok && b.ok && c.ok, { a, b, c });
  const oldStart = S.game.training[1].startAt;
  const oldDur = S.game.training[1].endAt - S.game.training[1].startAt;
  const t0 = Date.now();
  const r = S.cancelTrain(0);
  const rem = S.game.training;
  ok('№14 первая партия отменена', r.ok && rem.length === 2, rem.length);
  ok('№14 следующая стартует сразу', rem[0].startAt >= t0 && rem[0].startAt - t0 < 100 && rem[0].startAt < oldStart, { start: rem[0].startAt, t0, oldStart });
  ok('№14 длительность партии сохранена', rem[0].endAt - rem[0].startAt === oldDur, { now: rem[0].endAt - rem[0].startAt, oldDur });
  ok('№14 третья идёт сразу за второй', rem[1].startAt === rem[0].endAt, { s: rem[1].startAt, e: rem[0].endAt });
}

/* ================= размеры, строители, препятствия, казарма ================= */

// утверждённые размеры: 3×3, кроме особых зданий
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  const normal = [
    'cannon', 'archer_tower', 'mortar', 'air_defense', 'wizard_tower', 'air_sweeper',
    'bomb_tower', 'xbow', 'gold_mine', 'elixir_collector', 'dark_drill',
    'gold_storage', 'elixir_storage', 'dark_storage', 'barracks', 'laboratory', 'hero_altar'
  ];
  for (const id of normal) {
    const size = Sky.Data.buildings[id].size;
    ok('размер ' + id + ' 3×3', size[0] === 3 && size[1] === 3, size);
  }
  for (const id of ['hidden_tesla', 'inferno_tower', 'builder_hut']) {
    const size = Sky.Data.buildings[id].size;
    ok('размер ' + id + ' 2×2', size[0] === 2 && size[1] === 2, size);
  }
  for (const id of ['townhall', 'army_camp', 'clan_castle']) {
    const size = Sky.Data.buildings[id].size;
    ok('размер ' + id + ' 4×4', size[0] === 4 && size[1] === 4, size);
  }
  ok('размер wall 1×1', Sky.Data.buildings.wall.size[0] === 1 && Sky.Data.buildings.wall.size[1] === 1, Sky.Data.buildings.wall.size);
  ok('пушка 3×3', Sky.Data.buildings.cannon.size[0] === 3, Sky.Data.buildings.cannon.size);
  ok('домик мастера 2×2', Sky.Data.buildings.builder_hut.size[0] === 2, Sky.Data.buildings.builder_hut.size);
  ok('Цитадель 4×4', Sky.Data.buildings.townhall.size[0] === 4, Sky.Data.buildings.townhall.size);

  const cannon = S.place('cannon', 0, 0, true);
  ok('пушка 3×3 ставится', cannon.ok, cannon);
  ok('перекрытие 3×3 запрещено', S.canPlace('cannon', 1, 0) === false);
  ok('вплотную 3×3 разрешено', S.canPlace('cannon', 3, 0) === true);
  ok('лимит пушек на TH1 не сломан', S.limitOf('cannon') === 1, S.limitOf('cannon'));
}

// миграция сейва: старые позиции с шагом 2 после роста зданий до 3×3
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  const a = S.place('cannon', 0, 0, true);
  const b = S.place('cannon', 2, 0, true);
  ok('старый сейв: пушки стоят вплотную', a.ok && b.ok, { a, b });
  ok('до миграции пересечение есть', S.buildingOverlaps(b.building) === true);
  S.game.obstacles.push({ uid: S.game.nextUid++, kind: 'bush', x: 2, y: 0, end: null });
  store[Sky.Config.SAVE_KEY] = JSON.stringify(S.game);

  S.game = null;
  S.load();
  const cannons = S.game.buildings.filter(x => x.type === 'cannon');
  ok('после миграции обе пушки на месте', cannons.length >= 2, cannons.length);
  ok('после миграции нет пересечений зданий', S.game.buildings.every(x => !S.buildingOverlaps(x)), true);
  ok('препятствия не под зданиями', S.game.obstacles.every(o => !S.at(o.x, o.y)), true);
}

// строители: 3-й с TH5, 4-й с TH8, домик ставится автоматически
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  S.game.resources.gems = 5000;

  ok('стартовые 2 домика = 2 строителя', S.game.builders === 2, S.game.builders);
  ok('на TH1 покупка недоступна (цена 0)', S.builderPrice() === 0, S.builderPrice());
  const gemsStart = S.amount('gems');
  const noBuy = S.buyBuilder();
  ok('3-й строитель только с TH5', !noBuy.ok && S.game.builders === 2 && S.amount('gems') === gemsStart, noBuy);

  raiseTH(5);
  ok('TH = 5', S.thLevel() === 5, S.thLevel());
  ok('на TH5 3-й строитель стоит 250', S.builderPrice() === 250, S.builderPrice());
  const hutsBefore = S.countOf('builder_hut');
  const gems3 = S.amount('gems');
  const buy3 = S.buyBuilder();
  ok('3-й строитель куплен', buy3.ok && S.game.builders === 3 && S.countOf('builder_hut') === hutsBefore + 1, { buy3, builders: S.game.builders, huts: S.countOf('builder_hut') });
  ok('гемы за 3-го списаны', S.amount('gems') === gems3 - 250, { before: gems3, after: S.amount('gems') });
  ok('домик поставлен целым и на свободное место', !!buy3.building && buy3.building.level === 1 && S.at(buy3.building.x, buy3.building.y) === buy3.building, buy3.building);

  ok('на TH5 4-й недоступен (цена 0)', S.builderPrice() === 0, S.builderPrice());
  const buy4early = S.buyBuilder();
  ok('4-й строитель только с TH8', !buy4early.ok && S.game.builders === 3 && S.amount('gems') === gems3 - 250, buy4early);

  raiseTH(8);
  ok('TH = 8', S.thLevel() === 8, S.thLevel());
  ok('на TH8 4-й строитель стоит 500', S.builderPrice() === 500, S.builderPrice());

  const findSpot = S.findBuilderHutSpot;
  S.findBuilderHutSpot = () => null;
  const gemsNoSpot = S.amount('gems');
  const noSpot = S.buyBuilder();
  S.findBuilderHutSpot = findSpot;
  ok('нет места → ошибка, гемы не списаны', !noSpot.ok && noSpot.error === 'Нет места для домика' && S.amount('gems') === gemsNoSpot && S.game.builders === 3, { noSpot, gems: S.amount('gems'), builders: S.game.builders });

  const gems4 = S.amount('gems');
  const buy4 = S.buyBuilder();
  ok('4-й строитель куплен', buy4.ok && S.game.builders === 4 && S.countOf('builder_hut') === hutsBefore + 2, { buy4, builders: S.game.builders, huts: S.countOf('builder_hut') });
  ok('гемы за 4-го списаны', S.amount('gems') === gems4 - 500, { before: gems4, after: S.amount('gems') });
  ok('максимум 4 строителя', S.builderPrice() === 0 && !S.buyBuilder().ok && S.game.builders === 4, S.game.builders);
}

// препятствия: спавн, блокировка, уборка строителем и гем
{
  S.newGame();
  const n0 = S.game.obstacles.length;
  ok('на новой игре 14–16 препятствий', n0 >= 14 && n0 <= 16, n0);
  const coords = new Set(S.game.obstacles.map(o => o.x + ',' + o.y));
  ok('препятствия не пересекаются', coords.size === n0, coords.size);
  ok('препятствия не на зданиях', S.game.obstacles.every(o => !S.at(o.x, o.y)), true);
  ok('препятствия в пределах поля', S.game.obstacles.every(o => o.x >= 0 && o.x < Sky.Config.GRID && o.y >= 0 && o.y < Sky.Config.GRID), true);

  const first = S.game.obstacles[0];
  ok('obstacleAt находит препятствие', S.obstacleAt(first.x, first.y) === first);
  ok('время уборки по видам', S.obstacleSeconds('bush') === 6 && S.obstacleSeconds('mushroom') === 8 && S.obstacleSeconds('rock') === 12 && S.obstacleSeconds('stump') === 15, [S.obstacleSeconds('bush'), S.obstacleSeconds('rock')]);
  ok('canPlace запрещает клетку с препятствием', S.canPlace('cannon', first.x, first.y) === false);

  const list = S.game.obstacles.slice(0, 3);
  const gems0 = S.amount('gems');
  const r1 = S.removeObstacle(list[0].uid);
  const r2 = S.removeObstacle(list[1].uid);
  ok('уборка запущена', r1.ok && r2.ok && list[0].end > Date.now(), { r1, r2 });
  ok('уборка занимает строителей', S.freeBuilders() === 0, S.freeBuilders());
  const r3 = S.removeObstacle(list[2].uid);
  ok('без свободного строителя уборка запрещена', !r3.ok, r3);

  let doneEvent = null;
  const off = Sky.Bus.on('obstacle:done', p => { doneEvent = p; });
  list[0].end = Date.now() - 1;
  S.tick(true);
  off();
  ok('препятствие убрано', !S.game.obstacles.some(o => o.uid === list[0].uid));
  ok('за уборку +1 гем', S.amount('gems') === gems0 + 1, { before: gems0, after: S.amount('gems') });
  ok('событие obstacle:done', !!doneEvent && doneEvent.kind === list[0].kind && doneEvent.gems === 1, doneEvent);
  ok('строитель освободился', S.freeBuilders() === 1, S.freeBuilders());
}

// оффлайн-респавн: за неделю база зарастает до 30
{
  S.newGame();
  S.game.lastObstacle = Date.now() - 7 * 24 * 3600 * 1000;
  S.tick(true);
  ok('за 7 дней оффлайна препятствий 30', S.game.obstacles.length === 30, S.game.obstacles.length);
  ok('новые препятствия не на зданиях', S.game.obstacles.every(o => !S.at(o.x, o.y)), true);
  ok('lastObstacle сдвинут вперёд', S.game.lastObstacle > Date.now() - 8 * 3600 * 1000, S.game.lastObstacle);
}

// казарма открывает войска по уровню
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  S.game.resources.elixir = 1e6;
  const barracks = S.game.buildings.find(b => b.type === 'barracks');
  ok('казарма 1: рыцарь доступен', S.canTrain('knight', 1) === true);
  ok('казарма 1: арбалетчик закрыт', S.canTrain('archer', 1) === false);
  ok('казарма 1: великан закрыт', S.canTrain('giant', 1) === false);
  const blocked = S.train('archer', 1);
  ok('казарма 1: «Нужна казарма 2»', !blocked.ok && blocked.error === 'Нужна казарма 2', blocked);

  raiseTH(5);
  barracks.level = 5;
  ok('казарма 5: маг доступен', S.canTrain('wizard', 1) === true, { lvl: barracks.level, th: S.thLevel() });
  ok('казарма 5: дракон закрыт', S.canTrain('dragon', 1) === false);
  ok('казарма 5: целитель закрыт', S.canTrain('healer', 1) === false);
}

// миграция старого сейва: obstacles есть, но пустой
{
  const oldSave = JSON.parse(JSON.stringify(S.game));
  oldSave.obstacles = [];
  oldSave.lastObstacle = Date.now();
  store[Sky.Config.SAVE_KEY] = JSON.stringify(oldSave);
  S.game = null;
  S.load();
  const n = S.game.obstacles.length;
  ok('пустой obstacles в сейве заполнен 14–16 препятствиями', n >= 14 && n <= 16, n);
  ok('lastObstacle задан после миграции', typeof S.game.lastObstacle === 'number' && S.game.lastObstacle > 0, S.game.lastObstacle);
}

/* ================= заклинания ================= */
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();

  ok('заклинания: без фабрики ёмкость 0 и молния закрыта', S.spellCap() === 0 && S.darkSpellCap() === 0 && S.spellLevel('lightning') === 0, { elixir: S.spellCap(), dark: S.darkSpellCap() });

  raiseTH(5);
  S.game.resources.elixir = 1e6;
  const spellFac = S.place('spell_factory', 0, 0, true);
  ok('заклинания: фабрика даёт 2 места, молния и лечение 1 ур., прыжок закрыт', spellFac.ok && S.spellFactoryLevel() === 1 && S.spellCap() === 2 && S.spellLevel('lightning') === 1 && S.spellLevel('heal') === 1 && S.spellLevel('jump') === 0, { fac: S.spellFactoryLevel(), cap: S.spellCap() });

  const elixir0 = S.amount('elixir');
  const healCost = S.spellLevelDef('heal').cost;
  const healBrew = S.brew('heal', 1);
  ok('заклинания: лечение варится и списывает цену', healBrew.ok && S.game.spellQueue.length === 1 && S.amount('elixir') === elixir0 - healCost, { healBrew, before: elixir0, after: S.amount('elixir'), cost: healCost });
  ok('заклинания: housing 2 занимает 2 места, второе не влезает', S.spellQueued('elixir') === 2 && S.spellUsed('elixir') === 0 && !S.brew('heal', 1).ok, { q: S.spellQueued('elixir'), u: S.spellUsed('elixir') });

  let brewed = null;
  const offSpell = Sky.Bus.on('spell:brewed', p => { brewed = p; });
  S.game.spellQueue[0].endAt = Date.now() - 1;
  S.tick(true);
  offSpell();
  ok('заклинания: варка завершена и есть событие', (S.game.spells.heal || 0) === 1 && !!brewed && brewed.id === 'heal', { spells: S.game.spells, brewed });
  ok('заклинания: расход из запаса', S.consumeSpell('heal') === true && !S.game.spells.heal && S.consumeSpell('heal') === false, S.game.spells);

  S.game.resources.elixir = 1e6;
  const lightningCost = S.spellLevelDef('lightning').cost;
  const lb1 = S.brew('lightning', 1);
  const lb2 = S.brew('lightning', 1);
  ok('заклинания: максимум 2 записи в очереди', lb1.ok && lb2.ok && !S.brew('lightning', 1).ok && S.game.spellQueue.length === 2);
  const elixirBeforeCancel = S.amount('elixir');
  const cancelled = S.cancelBrew(0);
  ok('заклинания: отмена вернула цену и сдвинула очередь', cancelled.ok && S.amount('elixir') === elixirBeforeCancel + lightningCost && S.game.spellQueue.length === 1 && S.spellQueueTimeLeft() > 0, { cancelled, queue: S.game.spellQueue, cost: lightningCost });

  // тёмная фабрика и яд
  S.game.spellQueue = [];
  S.game.spells = {};
  raiseTH(9);
  const darkFac = S.place('dark_spell_factory', 6, 0, true);
  S.game.resources.dark = 10000;
  ok('заклинания: тёмная фабрика и яд', darkFac.ok && S.darkSpellFactoryLevel() === 1 && S.darkSpellCap() === 1 && S.spellLevel('poison') === 1, { fac: S.darkSpellFactoryLevel(), cap: S.darkSpellCap(), lvl: S.spellLevel('poison') });
  const darkBefore = S.amount('dark');
  const poisonCost = S.spellLevelDef('poison').cost;
  const poisonBrew = S.brew('poison', 1);
  ok('заклинания: яд варится за мрак', poisonBrew.ok && S.amount('dark') === darkBefore - poisonCost, { poisonBrew, before: darkBefore, after: S.amount('dark'), cost: poisonCost });

  // уровень заклинания не выше уровня фабрики
  spellFac.building.level = 2;
  ok('заклинания: уровень ограничен фабрикой', S.spellLevel('lightning') === 2, S.spellLevel('lightning'));

  // поздняя фабрика даёт ёмкость из данных и уровни 6–7
  raiseTH(10);
  spellFac.building.level = 5;
  ok('заклинания: TH10 — 10 мест и молния 7 ур.', S.spellCap() === 10 && S.spellLevel('lightning') === 7, { cap: S.spellCap(), lvl: S.spellLevel('lightning') });

  // строители: 5-й открывается на TH9
  S.game.builders = 4;
  ok('строители: максимум 5, пятый на TH9 за 1000', S.maxBuilders() === 5 && S.builderGateTH() === 9 && S.builderPrice() === 1000, { max: S.maxBuilders(), gate: S.builderGateTH(), price: S.builderPrice() });

  // миграция старого сейва без spellQueue
  const oldSpellSave = JSON.parse(JSON.stringify(S.game));
  delete oldSpellSave.spellQueue;
  store[Sky.Config.SAVE_KEY] = JSON.stringify(oldSpellSave);
  S.game = null;
  S.load();
  ok('заклинания: spellQueue мигрирует в пустой массив', Array.isArray(S.game.spellQueue) && S.game.spellQueue.length === 0, S.game.spellQueue);
}

// ================= журнал бурь =================
{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  g.lastObstacle = Date.now();
  ok('бури: поля журнала созданы', Array.isArray(g.defenseLog) && g.defenseLog.length === 0 &&
    g.lastRaid > 0 && g.defenseStars === 0 && g.raidsRepelled === 0 && g.raidPending === false,
    { log: g.defenseLog.length, lastRaid: g.lastRaid, stars: g.defenseStars });

  const early = S.checkRaids({ now: g.lastRaid + 7 * 3600 * 1000, seed: 11 });
  ok('бури: раньше 8 часов тихо', early.generated === 0 && g.defenseLog.length === 0, early);

  const onTime = S.checkRaids({ now: g.lastRaid + 8 * 3600 * 1000 + 1, seed: 11 });
  ok('бури: после 8 часов приходит 1–3', onTime.generated >= 1 && onTime.generated <= 3 &&
    g.defenseLog.length === onTime.generated, { res: onTime, log: g.defenseLog.length });
  ok('бури: у отчёта есть звёзды и потери', onTime.reports.every(r =>
    r.stars >= 0 && r.stars <= 3 && r.loss && typeof r.loss.gold === 'number'), onTime.reports);
}

{
  // тестовый интервал
  Sky.Config.DEFENSE_INTERVAL_MS = 2 * 3600 * 1000;
  S.newGame();
  const g = S.game;
  const early = S.checkRaids({ now: g.lastRaid + 1 * 3600 * 1000, seed: 5 });
  const due = S.checkRaids({ now: g.lastRaid + 2 * 3600 * 1000 + 1, seed: 5 });
  delete Sky.Config.DEFENSE_INTERVAL_MS;
  ok('бури: тестовый интервал учитывается', early.generated === 0 && due.generated >= 1,
    { early: early.generated, due: due.generated });
}

{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  g.resources = { gold: 100000, elixir: 50000, dark: 10000, gems: 321 };
  g.trophies = 777;
  const before = { gold: g.resources.gold, elixir: g.resources.elixir, dark: g.resources.dark, gems: g.resources.gems, trophies: g.trophies };
  const res = S.checkRaids({ force: true, count: 3, seed: 424242 });
  const lossesOk = res.reports.every(r => {
    if (r.stars >= 2) {
      if (!(r.lossPct > 0 && r.lossPct <= 0.05)) return false;
    } else if (r.lossPct !== 0) return false;
    return r.loss.gold <= Math.floor(before.gold * 0.05) &&
      r.loss.elixir <= Math.floor(before.elixir * 0.05) &&
      r.loss.dark <= Math.floor(before.dark * 0.05);
  });
  ok('бури: потери только при 2–3★ и не больше 5 %', lossesOk, res.reports);
  ok('бури: склады не уходят в минус', g.resources.gold >= 0 && g.resources.elixir >= 0 &&
    g.resources.dark >= 0, g.resources);
  ok('бури: кубки и кристаллы не отбираются', g.trophies === before.trophies &&
    g.resources.gems === before.gems, { trophies: g.trophies, gems: g.resources.gems });
  const sumStars = res.reports.reduce((s, r) => s + r.stars, 0);
  const repelled = res.reports.filter(r => r.stars <= 1).length;
  ok('бури: defenseStars и отбитые считаются', g.defenseStars === sumStars && g.raidsRepelled === repelled,
    { stars: g.defenseStars, repelled: g.raidsRepelled, sumStars, repelledExpect: repelled });
}

{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  for (let i = 0; i < 8; i++) S.checkRaids({ force: true, count: 3, seed: 1000 + i });
  ok('бури: журнал хранит максимум 20', g.defenseLog.length === 20 && g.raidSeq === 24,
    { log: g.defenseLog.length, seq: g.raidSeq });
  ok('бури: новые отчёты сверху', g.defenseLog[0].id === g.raidSeq && g.defenseLog[19].id === 5,
    { first: g.defenseLog[0].id, last: g.defenseLog[19].id, seq: g.raidSeq });
}

{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  const res = S.checkRaids({ force: true, count: 2, seed: 77 });
  ok('бури: raidPending и непрочитанные', g.raidPending === true && S.unseenRaids() === 2, {
    pending: g.raidPending, unseen: S.unseenRaids(), res
  });
  S.markRaidsSeen();
  ok('бури: открытие журнала снимает флаг', g.raidPending === false && S.unseenRaids() === 0,
    { pending: g.raidPending, unseen: S.unseenRaids() });
}

{
  // миграция старого сейва без полей журнала
  S.newGame();
  const oldSave = JSON.parse(JSON.stringify(S.game));
  delete oldSave.defenseLog;
  delete oldSave.lastRaid;
  delete oldSave.defenseStars;
  delete oldSave.raidsRepelled;
  delete oldSave.raidSeq;
  delete oldSave.raidPending;
  store[Sky.Config.SAVE_KEY] = JSON.stringify(oldSave);
  S.game = null;
  S.load();
  const g = S.game;
  ok('бури: старый сейв мигрирует', Array.isArray(g.defenseLog) && g.defenseLog.length === 0 &&
    g.lastRaid > 0 && g.defenseStars === 0 && g.raidsRepelled === 0 &&
    g.raidSeq === 0 && g.raidPending === false, {
      log: g.defenseLog, lastRaid: g.lastRaid, stars: g.defenseStars,
      repelled: g.raidsRepelled, seq: g.raidSeq, pending: g.raidPending
    });
}

{
  // рейтинг обороны зависит от пушек/стен
  S.newGame();
  const g = S.game;
  const r0 = S.defenseRating();
  g.buildings.push({
    uid: g.nextUid++, type: 'cannon', x: 0, y: 0, level: 3,
    upTo: null, upEnd: null, lastCollect: Date.now(), stored: 0
  });
  const r1 = S.defenseRating();
  g.buildings.push({
    uid: g.nextUid++, type: 'wall', x: 2, y: 0, level: 3,
    upTo: null, upEnd: null, lastCollect: Date.now(), stored: 0
  });
  const r2 = S.defenseRating();
  ok('бури: рейтинг растёт от обороны и стен', r0 > 0 && r1 > r0 && r2 > r1, { r0, r1, r2 });
}

// ================= ПвП-матчмейкинг =================
{
  const m = Sky.Match.pick({ th: 5, trophies: 120, seed: 2024 });
  ok('матч: TH в полосе ±1', m.th >= 4 && m.th <= 6 && m.pvp === true && m.seed >= 0, m);
  ok('матч: кубки соперника в заявленной полосе', Math.abs(m.trophies - 120) <= m.band,
    { opp: m.trophies, band: m.band });

  let thOk = true;
  for (let th = 1; th <= 10; th++) {
    const mm = Sky.Match.pick({ th, trophies: th * 80, seed: 300 + th });
    if (mm.th < Math.max(1, th - 1) || mm.th > Math.min(10, th + 1)) thOk = false;
  }
  ok('матч: на всех Цитаделях TH ±1', thOk);
}

{
  const m = Sky.Match.pick({ th: 6, trophies: 900, seed: 888 });
  const enemy = Sky.EnemyBase.generate(m.th, m.seed);
  const beforeGold = enemy.loot.gold;
  const beforeDefHp = (enemy.buildings.find(b => b.def && b.def.category === 'defense') || {}).hp || 0;
  Sky.Match.apply(enemy, m);
  const ratio = beforeGold > 0 ? enemy.loot.gold / beforeGold : 1;
  const def = enemy.buildings.find(b => b.def && b.def.category === 'defense');
  ok('матч: лут масштабируется в разумных пределах', ratio >= 0.85 && ratio <= 1.35,
    { ratio, loot: enemy.loot, match: m });
  ok('матч: сложность меняет только оборону и в пределах ±20 %', def &&
    def.hp === def.maxHp && (!beforeDefHp || (def.hp / beforeDefHp >= 0.9 && def.hp / beforeDefHp <= 1.2)),
    { beforeDefHp, after: def && def.hp, match: m });
  ok('матч: база не пустая', enemy.buildings.length >= 5 && !!enemy.thBuilding &&
    enemy.buildings.some(b => b.def && b.def.category === 'defense'),
    { count: enemy.buildings.length });
}

console.log('\n' + (fail === 0 ? 'ВСЁ ОК' : 'ЕСТЬ ОШИБКИ') + ': ' + pass + ' ок, ' + fail + ' ошибок');
process.exit(fail ? 1 : 0);
