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
  'js/config.js', 'js/core/iso.js', 'js/core/bus.js', 'js/core/scenes.js',
  'js/core/names.js', 'js/core/save_schema.js', 'js/core/rewards.js',
  'js/data/buildings.js', 'js/data/traps.js', 'js/data/units.js', 'js/data/citadel.js',
  'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
  'js/pve/levels.js', 'js/pve/layouts_data.js', 'js/pve/layouts.js', 'js/pve/campaign.js',
  'js/core/state.js', 'js/core/progress.js',
  'js/battle/enemybase.js', 'js/core/match.js', 'js/battle/battle.js',
  'js/ui/pvp.js'
];
for (const f of files) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });

const Sky = ctx.window.Sky;
const S = Sky.State;
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; }
  else { fail++; console.log('  FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); }
}

// Новое «Испытание Цитадели»: для старых сценариев заранее закрываем условия.
function satisfyCitadelGate(targetTH) {
  const gate = S.citadelGate(targetTH || (S.thLevel() + 1));
  if (!S.game.pve) S.game.pve = {};
  if (!S.game.pve.stars) S.game.pve.stars = {};
  S.game.pve.stars[gate.bossId] = 3;
  for (const b of S.game.buildings) {
    if (b.type === 'citadel' || b.type === 'wall' || b.type === 'masters_house') continue;
    if (!b.level || b.level <= 0) continue;
    const max = S.maxLevelFor(b.type);
    if (max > b.level) b.level = max;
  }
}

function raiseTH(level) {
  S.game.resources.gold = 1e9;
  while (S.thLevel() < level) {
    satisfyCitadelGate();
    const th = S.th();
    const r = S.upgrade(th.uid);
    if (!r.ok) { ok('TH апгрейд до ' + level, false, r); break; }
    th.upEnd = Date.now() - 1;
    S.tick(true);
  }
}

// Ставит/убирает склады напрямую: нужен точный комплект для проверки ёмкости.
function setStorages(type, count, level, x0) {
  S.game.buildings = S.game.buildings.filter(b => b.type !== type);
  const lvl = level == null ? S.maxLevelFor(type) : level;
  const start = x0 == null ? 0 : x0;
  for (let i = 0; i < count; i++) {
    S.game.buildings.push({
      uid: S.game.nextUid++, type, x: start + i * 4, y: 40, level: lvl,
      upTo: null, upEnd: null, lastCollect: Date.now(), stored: 0
    });
  }
}

// Стартовой пушки больше нет — тестам она нужна явно (бесплатно и сразу).
function placeCannon(x, y) {
  return S.place('yadrostrel', x == null ? 24 : x, y == null ? 17 : y, true);
}

S.newGame();
const g = S.game;
// остальные сценарии проверяют постройки в фиксированных точках — убираем заросли
g.obstacles = [];
g.lastObstacle = Date.now();

ok('стартовых зданий 9', g.buildings.length === 9, g.buildings.length);
ok('на старте нет пушки', !g.buildings.some(b => b.type === 'yadrostrel'));
const startMine = g.buildings.find(b => b.type === 'gold_vein');
const startMinePending = S.pendingLoot(startMine);
ok('стартовая жила копит 50 золота', startMine.stored === 50 &&
  startMinePending >= 50 && startMinePending <= 51, { stored: startMine.stored, pending: startMinePending });
ok('TH = 1', S.thLevel() === 1);
ok('ёмкость золота 1500', S.capacity('gold') === 1500, S.capacity('gold'));
ok('армия 20', S.armyCap() === 20, S.armyCap());
ok('бригад 2', S.game.builders === 2);
ok('лимит пушек на TH1 = 1', S.limitOf('yadrostrel') === 1);
ok('башня лучников закрыта', S.unlocked('arbalest_tower') === false);

/* ================= ПвЕ: 50 уровней, регионы, звёзды ================= */
{
  const D = Sky.PveData;
  const ids = D.list.map(l => l.id);
  ok('ПвЕ: ровно 50 уровней', D.list.length === 50, D.list.length);
  ok('ПвЕ: id идут 1..50 без пропусков', ids.length === 50 &&
    ids.every((id, i) => id === i + 1) && ids[49] === 50,
    { first: ids[0], last: ids[49] });
  ok('ПвЕ: 10 регионов по 5 уровней', D.regions.length === 10 &&
    D.regions.every(r => r.levels.length === 5),
    D.regions.map(r => r.levels.length));

  const perTH = {};
  for (const lv of D.list) perTH[lv.th] = (perTH[lv.th] || 0) + 1;
  ok('ПвЕ: на каждую Цитадель ровно 5 уровней',
    Object.keys(perTH).length === 10 &&
    Object.keys(perTH).every(th => perTH[th] === 5), perTH);
  ok('ПвЕ: последний уровень — id 50, Цитадель 10',
    D.list[49].id === 50 && D.list[49].th === 10 && D.list[49].region === 10,
    D.list[49]);
  ok('ПвЕ: максимум звёзд 150', D.totalStars === 150 && D.list.length * 3 === 150,
    D.totalStars);

  ok('ПвЕ: регион = ceil(id/5), имя и Цитадель совпадают',
    D.list.every(lv => lv.region === Math.ceil(lv.id / 5) &&
      lv.th === lv.region && lv.regionName === D.regions[lv.region - 1].name));
  ok('ПвЕ: боссы регионов — 5, 10, … 50',
    D.list.filter(lv => lv.params === 5).map(lv => lv.id).join(',') ===
      '5,10,15,20,25,30,35,40,45,50');
  ok('ПвЕ: задействованы все 26 архетипов',
    D.archetypes.length === 26 && D.archetypeCount === 26 &&
    new Set(D.list.map(lv => lv.archetypeId)).size === 26,
    { ids: D.archetypes.length, used: new Set(D.list.map(lv => lv.archetypeId)).size });

  ok('ПвЕ: гейт Цитадели по 5 уровней',
    Sky.Pve.requiredTH(1) === 1 && Sky.Pve.requiredTH(5) === 1 &&
    Sky.Pve.requiredTH(6) === 2 && Sky.Pve.requiredTH(50) === 10,
    [1, 5, 6, 50].map(id => Sky.Pve.requiredTH(id)));
  const rpEmpty = Sky.Pve.regionProgress(1);
  ok('ПвЕ: прогресс региона 5 уровней × 3 звезды',
    rpEmpty.levels === 5 && rpEmpty.max === 15 && rpEmpty.stars === 0 &&
    rpEmpty.cleared === 0, rpEmpty);

  S.game.pve = { stars: { 5: 3, 6: 2 } };
  ok('ПвЕ: звёзды суммируются по уровням', Sky.Pve.totalStars() === 5,
    Sky.Pve.totalStars());
  const rpSome = Sky.Pve.regionProgress(1);
  ok('ПвЕ: прогресс региона видит собранные звёзды',
    rpSome.stars === 3 && rpSome.cleared === 1 && rpSome.percent === 20, rpSome);

  S.game.pve = { stars: { 1: 1, 2: 1, 3: 1, 4: 1 } };
  const c5 = Sky.Pve.canPlay(5);
  const c6 = Sky.Pve.canPlay(6);
  ok('ПвЕ: уровень 5 ещё на TH1, уровень 6 уже требует TH2',
    c5.ok && !c6.ok && c6.code === 'th',
    { c5, c6, th: S.thLevel() });
  S.game.pve = { stars: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 } };
  const next6 = Sky.Pve.nextStatus();
  ok('ПвЕ: следующий уровень после босса TH1 закрыт Цитаделью 2',
    next6.id === 6 && !next6.ok && next6.code === 'th', next6);
  S.game.pve = { stars: {} };
}

// добыча
g.resources.gold = 0;
const mine = g.buildings.find(b => b.type === 'gold_vein');
mine.lastCollect = Date.now() - 3600 * 1000;
const pending = S.pendingLoot(mine);
ok('шахта накопила > 0', pending > 0, pending);
const got = S.collect(mine.uid);
ok('сбор добавил золото', got > 0 && S.amount('gold') === got, { got, gold: S.amount('gold') });

// улучшение
g.resources.gold = 100000;
const yadrostrel = placeCannon().building;
const before = S.amount('gold');
const up = S.upgrade(yadrostrel.uid);
ok('пушка улучшается', up.ok, up);
ok('списано золото', S.amount('gold') < before);
ok('бригада занят', S.freeBuilders() === 1, S.freeBuilders());
yadrostrel.upEnd = Date.now() - 1;
S.tick(true);
ok('пушка стала 2 ур.', yadrostrel.level === 2, yadrostrel.level);
ok('бригада освободился', S.freeBuilders() === 2);

// ратуша
g.resources.gold = 100000000;
g.resources.elixir = 100000000;
g.resources.dark = 10000000;
for (let i = 0; i < 9; i++) {
  satisfyCitadelGate();
  const th = S.th();
  const r = S.upgrade(th.uid);
  if (!r.ok) { ok('TH апгрейд ' + (i + 1), false, r); break; }
  if (th.upEnd) th.upEnd = Date.now() - 1;
  S.tick(true);
}
ok('TH = 10', S.thLevel() === 10, S.thLevel());
ok('бригад на TH10 = 2 (два домика)', S.game.builders === 2, S.game.builders);
ok('лимит пушек на TH10 = 6', S.limitOf('yadrostrel') === 6, S.limitOf('yadrostrel'));
ok('стены открыты', S.limitOf('wall') === 275, S.limitOf('wall'));
ok('TH11 недоступен', !S.upgrade(S.th().uid).ok);

// размещение
const p = S.place('arbalest_tower', 30, 26);
ok('башня лучников строится', p.ok, p);
if (p.ok) {
  p.building.upEnd = Date.now() - 1;
  S.tick(true);
  ok('башня достроена', p.building.level === 1, p.building.level);
}

// стена: без бригады, мгновенно
const wall = S.place('wall', 5, 5);
ok('стена ставится', wall.ok, wall);
if (wall.ok) {
  const r = S.upgrade(wall.building.uid);
  ok('стена улучшается без бригады', r.ok && wall.building.level === 2, { r, lvl: wall.building.level });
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
const gemsBeforeBattle = S.amount('gems');
S.applyBattleResult(res);
ok('лут начислен', S.amount('gold') >= goldBefore, { goldBefore, after: S.amount('gold') });
ok('кубки начислены', S.game.trophies === 25, S.game.trophies);
ok('гемы за звёзды (halfReward: 2★ → 1)', S.amount('gems') === gemsBeforeBattle + 1 && res.gems === 1,
  { before: gemsBeforeBattle, after: S.amount('gems'), res: res.gems });

// все здания имеют уровни и лимиты
for (const [id, def] of Object.entries(Sky.Data.buildings)) {
  ok('уровни ' + id, def.levels.length > 0 && def.levels[0].lvl === 1, def.levels.length);
  ok('лимит ' + id, S.limitOf(id) > 0 || id === 'citadel', S.limitOf(id));
}

/* ================= регрессии по BUG_AUDIT ================= */

// №20: улучшение героя идёт по таймеру и занимает бригаду
{
  S.game.resources.gold = 1e7;
  S.game.resources.elixir = 1e7;
  S.game.resources.dark = 1e6;
  ok('№20 герои открыты автоматически на TH10 (5 героев, 1 ур.)',
    S.heroIds().join(',') === 'strazh,ohotnica,iskrozhrets,klinok,grozoderzhets' &&
    S.heroIds().every(id => S.heroLevel(id) === 1), S.heroIds().map(id => [id, S.heroLevel(id)]));

  const altar = S.place('heroes_hall', 10, 4);
  ok('№20 зал героев ставится', altar.ok, altar);
  if (altar.ok) { altar.building.upEnd = Date.now() - 1; S.tick(true); }
  ok('№20 зал героев достроен', S.heroAltarLevel() > 0, S.heroAltarLevel());

  const cannon10 = S.game.buildings.find(b => b.type === 'yadrostrel');
  const mine10 = S.game.buildings.find(b => b.type === 'gold_vein');
  const j1 = S.upgrade(cannon10.uid);
  const j2 = S.upgrade(mine10.uid);
  ok('№20 все бригады заняты', j1.ok && j2.ok && S.freeBuilders() === 0, { j1, j2, free: S.freeBuilders() });

  const noBrigade = S.upgradeHero('strazh');
  ok('№20 без свободной бригады улучшение запрещено', !noBrigade.ok && /бригад/.test(noBrigade.error), noBrigade);

  // освобождаем бригаду и запускаем таймер
  cannon10.upEnd = Date.now() - 1;
  S.tick(true);
  const elixirBefore = S.amount('elixir');
  const goldBefore = S.amount('gold');
  const upHero = S.upgradeHero('strazh');
  const h = S.game.heroes.strazh;
  ok('№20 улучшение героя запускает таймер, занимает бригаду и стоит 3400 золота + 3400 эфира',
    upHero.ok && S.heroLevel('strazh') === 1 && h.upgrading === true &&
    h.upTo === 2 && h.upEnd > Date.now() && S.freeBuilders() === 0 &&
    S.activeJobs() === 2 && S.heroUpgradeLeft('strazh') > 0 &&
    elixirBefore - S.amount('elixir') === 3400 && goldBefore - S.amount('gold') === 3400 &&
    upHero.job.seconds === 900,
    { upHero, h, free: S.freeBuilders(), jobs: S.activeJobs(),
      spentElixir: elixirBefore - S.amount('elixir'), spentGold: goldBefore - S.amount('gold') });

  // герой на улучшении не может в бой и на восстановление
  S.restHeroes(['strazh']);
  ok('№20 улучшаемого героя нельзя в бой и на восстановление',
    !S.canBattleHero('strazh') && S.heroRestLeft('strazh') === 0,
    { battle: S.canBattleHero('strazh'), rest: S.heroRestLeft('strazh') });

  let heroEvent = null;
  const offHero = Sky.Bus.on('hero:upgraded', p => { heroEvent = p; });
  h.upEnd = Date.now() - 1;
  ok('№20 истёкшее улучшение не блокирует героя и ускорение бесплатно',
    !S.heroIsUpgrading('strazh') && S.heroBoostCost('strazh') === 0 &&
      S.canBattleHero('strazh'),
    { up: S.heroIsUpgrading('strazh'), cost: S.heroBoostCost('strazh'),
      battle: S.canBattleHero('strazh') });
  S.tick(true);
  offHero();
  ok('№20 таймер завершает улучшение, освобождает бригаду и шлёт событие',
    S.heroLevel('strazh') === 2 && !h.upgrading && h.upTo === 0 && h.upEnd === 0 &&
    S.freeBuilders() === 1 && !!heroEvent && heroEvent.level === 2,
    { lvl: S.heroLevel('strazh'), h, free: S.freeBuilders(), heroEvent });

  // Зал героев продать нельзя (иначе прокачанные герои остаются без Зала).
  const hallForSell = S.game.buildings.find(b => b.type === 'heroes_hall');
  const sellHall = hallForSell ? S.sell(hallForSell.uid) : null;
  ok('№20 Зал героев продать нельзя',
    !!sellHall && sellHall.ok === false && /Зал героев/.test(sellHall.error) &&
      S.game.buildings.some(b => b.type === 'heroes_hall'),
    sellHall);

  // погибшего (восстанавливающегося) героя нельзя отправить на улучшение
  S.restHeroes(['strazh']);
  const restingUp = S.upgradeHero('strazh');
  ok('№20 восстанавливающегося героя нельзя улучшать',
    !restingUp.ok && restingUp.error === 'Герой отдыхает',
    { restingUp, rest: S.heroRestLeft('strazh') });
  h.recoverUntil = 0;
  h.restUntil = 0;
  h.abilityReadyAt = 0;
}

// №20б: ускорение героя считается по общей формуле (1 алмаз / 10 минут)
{
  S.game.resources.elixir = 1e7;
  S.game.resources.gems = 10000;
  // Изолируем проверку стоимости от наград за новый уровень (xp).
  S.game.xp = 0;
  const up = S.upgradeHero('strazh');
  const left = S.heroUpgradeLeft('strazh');
  const cost = S.heroBoostCost('strazh');
  const gems0 = S.amount('gems');
  const boost = S.heroBoost('strazh');
  ok('№20б герой: цена ускорения = boostCost, уровень выдаётся сразу',
    up.ok && cost === S.boostCost(left) && boost.ok && boost.cost === cost &&
    S.amount('gems') === gems0 - cost && S.heroLevel('strazh') === 3 &&
    !S.game.heroes.strazh.upgrading,
    { up, left, cost, boost, gems0, gems: S.amount('gems'), lvl: S.heroLevel('strazh') });
}

// №1: «Собрать всё» не уничтожает остаток при полном складе
{
  S.newGame();
  const cap = S.capacity('gold');
  S.game.resources.gold = cap;
  const mine = S.game.buildings.find(b => b.type === 'gold_vein');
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
  ok('№3 битый сейв → новая игра', !!S.game && S.game.buildings.length === 9 && S.thLevel() === 1 && !!S.th(), { n: S.game && S.game.buildings.length, th: S.thLevel() });
  ok('№3 ресурсы новой игры заданы числами', ['gold', 'elixir', 'dark', 'gems'].every(c => typeof S.game.resources[c] === 'number' && Number.isFinite(S.game.resources[c])), S.game.resources);
  ok('№3 битый сейв забэкаплен', backups.length === before + 1 && backups.some(k => store[k] === bad), { before, after: backups.length });
}

// №7: бригады от фактических домиков
{
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  ok('№7 стартовые 2 домика = 2 бригады', S.game.builders === 2, S.game.builders);
  S.game.resources.gold = 100000;
  for (let i = 0; i < 2; i++) {
    satisfyCitadelGate();
    const th = S.th();
    const r = S.upgrade(th.uid);
    ok('№7 TH апгрейд ' + (i + 1), r.ok, r);
    if (th.upEnd) th.upEnd = Date.now() - 1;
    S.tick(true);
  }
  ok('№7 TH = 3', S.thLevel() === 3, S.thLevel());
  const hut = S.place('masters_house', 5, 5);
  ok('№7 третий домик ставится', hut.ok, hut);
  if (hut.ok) hut.building.upEnd = Date.now() - 1;
  S.tick(true);
  ok('№7 три домика = 3 бригады', S.game.builders === 3 && S.buildersForTH() === 3, { builders: S.game.builders, calc: S.buildersForTH() });
  if (hut.ok) {
    S.sell(hut.building.uid);
    ok('№7 продажа домика = 2 бригады', S.game.builders === 2, S.game.builders);
  }
}

// №7 (доп.): хижина бригады ставится мгновенно даже при занятых бригадых
{
  S.game.resources.gold = 100000;
  S.game.resources.elixir = 100000;
  const yadrostrel = placeCannon().building;
  const mine = S.game.buildings.find(b => b.type === 'gold_vein');
  const j1 = S.upgrade(yadrostrel.uid);
  const j2 = S.upgrade(mine.uid);
  ok('№7 доп.: 2 бригады заняты', j1.ok && j2.ok && S.freeBuilders() === 0, { j1, j2, free: S.freeBuilders() });

  const hut = S.place('masters_house', 5, 5);
  ok('№7 доп.: домик ставится без свободного бригады', hut.ok && hut.building.level === 1 && hut.building.upEnd == null, hut);
  ok('№7 доп.: третий домик дал 3 бригады', S.game.builders === 3 && S.buildersForTH() === 3, { builders: S.game.builders, calc: S.buildersForTH() });

  S.sell(hut.building.uid);
  ok('№7 доп.: продажа домика уменьшает бригад', S.game.builders === 2, S.game.builders);
  for (const b of S.game.buildings.filter(x => x.type === 'masters_house')) S.sell(b.uid);
  ok('№7 доп.: бригад не меньше 1', S.game.builders === 1, S.game.builders);
}

// №9: тренировка требует достроенную казарму
{
  S.game.buildings = S.game.buildings.filter(b => b.type !== 'training_yard');
  ok('№9 без казармы canTrain = false', S.canTrain('knight', 1) === false);
  const r = S.train('knight', 1);
  ok('№9 без казармы «Нужна казарма 1»', !r.ok && r.error === 'Нужен Тренировочный двор 1', r);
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

// ускорение тренировки за алмазы
{
  S.newGame();
  S.game.resources.elixir = 100000;
  S.game.resources.gems = 50;
  const a = S.train('knight', 1);
  const b = S.train('knight', 2);
  ok('ускорение тренировки: две партии в очереди', a.ok && b.ok && S.game.training.length === 2,
    { a, b, training: S.game.training });

  const gems0 = S.amount('gems');
  const army0 = S.game.army.knight || 0;
  const cost = S.trainBoostCost(0);
  const t0 = Date.now();
  const boost = S.boostTrain(0);
  ok('ускорение тренировки: партия завершена, войска в армии, алмазы списаны',
    boost.ok && boost.cost === cost && S.game.training.length === 1 &&
    (S.game.army.knight || 0) === army0 + 1 && S.amount('gems') === gems0 - cost,
    { boost, cost, gems0, gems: S.amount('gems'), army: S.game.army, training: S.game.training });

  const rest = S.game.training[0];
  S.game.resources.gems = 0;
  const poor = S.boostTrain(0);
  ok('ускорение тренировки: следующая стартует сразу, без алмазов отказ',
    !!rest && rest.startAt >= t0 && rest.startAt - t0 < 1000 &&
    !poor.ok && poor.error === 'Не хватает алмазов' && S.game.training.length === 1,
    { rest, poor });
}

/* ================= размеры, бригады, препятствия, казарма ================= */

// утверждённые размеры: 3×3, кроме особых зданий
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  const normal = [
    'yadrostrel', 'arbalest_tower', 'rock_thrower', 'sky_shield', 'charodey_tower', 'windmill',
    'bomb_thrower', 'ballista', 'gold_vein', 'cloud_catcher', 'deep_drill',
    'gold_barn', 'ether_storage', 'mrak_storage', 'training_yard', 'troop_workshop', 'heroes_hall'
  ];
  for (const id of normal) {
    const size = Sky.Data.buildings[id].size;
    ok('размер ' + id + ' 3×3', size[0] === 3 && size[1] === 3, size);
  }
  for (const id of ['lightning_rod', 'sun_lighthouse', 'masters_house']) {
    const size = Sky.Data.buildings[id].size;
    ok('размер ' + id + ' 2×2', size[0] === 2 && size[1] === 2, size);
  }
  for (const id of ['citadel', 'airship', 'sky_fortress']) {
    const size = Sky.Data.buildings[id].size;
    ok('размер ' + id + ' 4×4', size[0] === 4 && size[1] === 4, size);
  }
  ok('размер wall 1×1', Sky.Data.buildings.wall.size[0] === 1 && Sky.Data.buildings.wall.size[1] === 1, Sky.Data.buildings.wall.size);
  ok('пушка 3×3', Sky.Data.buildings.yadrostrel.size[0] === 3, Sky.Data.buildings.yadrostrel.size);
  ok('хижина бригады 2×2', Sky.Data.buildings.masters_house.size[0] === 2, Sky.Data.buildings.masters_house.size);
  ok('Цитадель 4×4', Sky.Data.buildings.citadel.size[0] === 4, Sky.Data.buildings.citadel.size);

  const yadrostrel = S.place('yadrostrel', 0, 0, true);
  ok('пушка 3×3 ставится', yadrostrel.ok, yadrostrel);
  ok('перекрытие 3×3 запрещено', S.canPlace('yadrostrel', 1, 0) === false);
  ok('вплотную 3×3 разрешено', S.canPlace('yadrostrel', 3, 0) === true);
  ok('лимит пушек на TH1 не сломан', S.limitOf('yadrostrel') === 1, S.limitOf('yadrostrel'));
}

// реальные времена строительства/улучшений из таблицы (без сжатия ×0.12)
{
  const B = Sky.Data.buildings;
  const TH_TIMES = [0, 10, 1800, 10800, 21600, 43200, 64800, 86400, 172800, 259200];
  ok('время Цитадели TH1–10 совпадает с таблицей',
    B.citadel.levels.every(function (l, i) { return l.time === TH_TIMES[i]; }),
    B.citadel.levels.map(function (l) { return l.time; }));
  ok('Пушка: 5с / 30с / 2м / 20м / 30м',
    B.yadrostrel.levels.slice(0, 5).map(function (l) { return l.time; }).join(',') === '5,30,120,1200,1800',
    B.yadrostrel.levels.slice(0, 5).map(function (l) { return l.time; }));
  ok('Золотая жила: 5с / 15с / 1м', B.gold_vein.levels[0].time === 5 &&
    B.gold_vein.levels[1].time === 15 && B.gold_vein.levels[2].time === 60,
    B.gold_vein.levels.slice(0, 3).map(function (l) { return l.time; }));
  ok('Тренировочный двор: последний уровень TH10 = 4 дня',
    B.training_yard.levels[B.training_yard.levels.length - 1].time === 345600,
    B.training_yard.levels[B.training_yard.levels.length - 1].time);
  ok('Цитадель TH10 строится 3 дня', TH_TIMES[9] === 3 * 86400 && B.citadel.levels[9].time === 3 * 86400,
    B.citadel.levels[9].time);
  ok('Стены остаются мгновенными (в CSV времени нет)',
    B.wall.levels.every(function (l) { return l.time === 0; }),
    B.wall.levels.map(function (l) { return l.time; }));
  ok('Герой: открытие мгновенное, 2-й уровень Стража — 15 минут',
    Sky.Data.units.strazh.levels[0].time === 0 && Sky.Data.units.strazh.levels[1].time === 900,
    { l1: Sky.Data.units.strazh.levels[0].time, l2: Sky.Data.units.strazh.levels[1].time });
  ok('Исследования: время из таблицы (рыцарь 2 ур. — 30 мин, дракон 5 ур. — 3 дня)',
    Sky.Data.units.knight.levels[1].researchTime === 1800 &&
    Sky.Data.units.sky_serpent.levels[4].researchTime === 259200,
    { knight: Sky.Data.units.knight.levels[1].researchTime, sky_serpent: Sky.Data.units.sky_serpent.levels[4].researchTime });
  ok('formatTime показывает дни и часы', S.formatTime(2 * 86400 + 4 * 3600) === '2д 4ч',
    S.formatTime(2 * 86400 + 4 * 3600));
  ok('formatTime показывает часы и минуты', S.formatTime(3 * 3600 + 30 * 60) === '3ч 30м',
    S.formatTime(3 * 3600 + 30 * 60));
  ok('buildCost Пушки берёт время из данных', S.buildCost('yadrostrel').time === 5,
    S.buildCost('yadrostrel'));

  S.newGame();
  S.game.obstacles = [];
  const yadrostrel = S.place('yadrostrel', 0, 0, true);
  const upCannon = S.upgrade(yadrostrel.building.uid);
  ok('улучшение Пушки 2 ур. занимает 30 с из таблицы',
    upCannon.ok && yadrostrel.building.upTime === 30 * 1000,
    { upCannon, upTime: yadrostrel.building.upTime });
}

// миграция сейва: старые позиции с шагом 2 после роста зданий до 3×3
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  const a = S.place('yadrostrel', 0, 0, true);
  const b = S.place('yadrostrel', 2, 0, true);
  ok('старый сейв: пушки стоят вплотную', a.ok && b.ok, { a, b });
  ok('до миграции пересечение есть', S.buildingOverlaps(b.building) === true);
  S.game.obstacles.push({ uid: S.game.nextUid++, kind: 'bush', x: 2, y: 0, end: null });
  store[Sky.Config.SAVE_KEY] = JSON.stringify(S.game);

  S.game = null;
  S.load();
  const cannons = S.game.buildings.filter(x => x.type === 'yadrostrel');
  ok('после миграции обе пушки на месте', cannons.length >= 2, cannons.length);
  ok('после миграции нет пересечений зданий', S.game.buildings.every(x => !S.buildingOverlaps(x)), true);
  ok('препятствия не под зданиями', S.game.obstacles.every(o => !S.at(o.x, o.y)), true);
}

// бригады: 3-й с TH5, 4-й с TH8, домик ставится автоматически
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  S.game.resources.gems = 5000;

  ok('стартовые 2 домика = 2 бригады', S.game.builders === 2, S.game.builders);
  ok('на TH1 покупка недоступна (цена 0)', S.builderPrice() === 0, S.builderPrice());
  const gemsStart = S.amount('gems');
  const noBuy = S.buyBuilder();
  ok('3-й бригада только с TH5', !noBuy.ok && S.game.builders === 2 && S.amount('gems') === gemsStart, noBuy);

  raiseTH(5);
  ok('TH = 5', S.thLevel() === 5, S.thLevel());
  ok('на TH5 3-й бригада стоит 250', S.builderPrice() === 250, S.builderPrice());
  const hutsBefore = S.countOf('masters_house');
  const gems3 = S.amount('gems');
  const buy3 = S.buyBuilder();
  ok('3-й бригада куплен', buy3.ok && S.game.builders === 3 && S.countOf('masters_house') === hutsBefore + 1, { buy3, builders: S.game.builders, huts: S.countOf('masters_house') });
  ok('гемы за 3-го списаны', S.amount('gems') === gems3 - 250, { before: gems3, after: S.amount('gems') });
  ok('домик поставлен целым и на свободное место', !!buy3.building && buy3.building.level === 1 && S.at(buy3.building.x, buy3.building.y) === buy3.building, buy3.building);

  ok('на TH5 4-й недоступен (цена 0)', S.builderPrice() === 0, S.builderPrice());
  const buy4early = S.buyBuilder();
  ok('4-й бригада только с TH8', !buy4early.ok && S.game.builders === 3 && S.amount('gems') === gems3 - 250, buy4early);

  raiseTH(8);
  ok('TH = 8', S.thLevel() === 8, S.thLevel());
  ok('на TH8 4-й бригада стоит 500', S.builderPrice() === 500, S.builderPrice());

  const findSpot = S.findBuilderHutSpot;
  S.findBuilderHutSpot = () => null;
  const gemsNoSpot = S.amount('gems');
  const noSpot = S.buyBuilder();
  S.findBuilderHutSpot = findSpot;
  ok('нет места → ошибка, гемы не списаны', !noSpot.ok && noSpot.error === 'Нет места для домика' && S.amount('gems') === gemsNoSpot && S.game.builders === 3, { noSpot, gems: S.amount('gems'), builders: S.game.builders });

  const gems4 = S.amount('gems');
  const buy4 = S.buyBuilder();
  ok('4-й бригада куплен', buy4.ok && S.game.builders === 4 && S.countOf('masters_house') === hutsBefore + 2, { buy4, builders: S.game.builders, huts: S.countOf('masters_house') });
  ok('гемы за 4-го списаны', S.amount('gems') === gems4 - 500, { before: gems4, after: S.amount('gems') });
  ok('максимум 4 бригады', S.builderPrice() === 0 && !S.buyBuilder().ok && S.game.builders === 4, S.game.builders);
}

// препятствия: спавн, блокировка, уборка бригадой и гем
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
  ok('canPlace запрещает клетку с препятствием', S.canPlace('yadrostrel', first.x, first.y) === false);

  const list = S.game.obstacles.slice(0, 3);
  const gems0 = S.amount('gems');
  const r1 = S.removeObstacle(list[0].uid);
  const r2 = S.removeObstacle(list[1].uid);
  ok('уборка запущена', r1.ok && r2.ok && list[0].end > Date.now(), { r1, r2 });
  ok('уборка занимает бригад', S.freeBuilders() === 0, S.freeBuilders());
  const r3 = S.removeObstacle(list[2].uid);
  ok('без свободного бригады уборка запрещена', !r3.ok, r3);

  let doneEvent = null;
  const off = Sky.Bus.on('obstacle:done', p => { doneEvent = p; });
  list[0].end = Date.now() - 1;
  S.tick(true);
  off();
  ok('препятствие убрано', !S.game.obstacles.some(o => o.uid === list[0].uid));
  ok('за уборку +1 гем', S.amount('gems') === gems0 + 1, { before: gems0, after: S.amount('gems') });
  ok('событие obstacle:done', !!doneEvent && doneEvent.kind === list[0].kind && doneEvent.gems === 1, doneEvent);
  ok('бригада освободился', S.freeBuilders() === 1, S.freeBuilders());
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
  const training_yard = S.game.buildings.find(b => b.type === 'training_yard');
  ok('казарма 1: рыцарь доступен', S.canTrain('knight', 1) === true);
  ok('казарма 1: арбалетчик закрыт', S.canTrain('arbalest', 1) === false);
  ok('казарма 1: великан закрыт', S.canTrain('velikan', 1) === false);
  const blocked = S.train('arbalest', 1);
  ok('казарма 1: «Нужна казарма 2»', !blocked.ok && blocked.error === 'Нужен Тренировочный двор 2', blocked);

  raiseTH(5);
  training_yard.level = 5;
  ok('казарма 5: маг ещё закрыт', S.canTrain('charoplet', 1) === false,
    { lvl: training_yard.level, th: S.thLevel() });
  ok('казарма 5: громобой доступен', S.canTrain('gromoboy', 1) === true);

  raiseTH(9);
  training_yard.level = 7;
  ok('казарма 7: маг доступен', S.canTrain('charoplet', 1) === true);
  ok('казарма 7: целитель закрыт', S.canTrain('tselitel', 1) === false);
  training_yard.level = 8;
  ok('казарма 8: целитель доступен', S.canTrain('tselitel', 1) === true);
  ok('казарма 8: дракон закрыт', S.canTrain('sky_serpent', 1) === false);
  training_yard.level = 9;
  ok('казарма 9: дракон доступен', S.canTrain('sky_serpent', 1) === true);
}

// тёмные войска нанимаются только в Логове, светлые — только в казарме
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  S.game.resources.elixir = 1e6;
  S.game.resources.dark = 1e6;

  const darkIds = ['bes', 'kavaleriya', 'vihrevaya', 'stone_guard', 'zaklinatelnitsa', 'flame_hound', 'valunshchik', 'frost_guard'];
  ok('unitIsDark: все 8 тёмных и не knight/arbalest',
    darkIds.every(id => S.unitIsDark(id) === true) &&
    !S.unitIsDark('knight') && !S.unitIsDark('arbalest') &&
    S.training_yardNeedFor('frost_guard') === 7 && S.training_yardNeedFor('knight') === 1);

  raiseTH(7);
  S.game.resources.elixir = 1e6;
  S.game.resources.dark = 1e6;

  const darkList = S.unitsForBarracks(true);
  const lightList = S.unitsForBarracks(false);
  const darkSet = new Set(darkList.map(u => u.id));
  const lightSet = new Set(lightList.map(u => u.id));
  ok('фильтр: в списке Логова только тёмные', darkList.length > 0 && darkList.every(u => S.unitIsDark(u.id)));
  ok('фильтр: казарма только светлые и списки не пересекаются',
    lightList.length > 0 && lightList.every(u => !S.unitIsDark(u.id)) &&
    [...darkSet].every(id => !lightSet.has(id)));

  const training_yard = S.game.buildings.find(b => b.type === 'training_yard');
  ok('без Логова: миньон закрыт, уровень 0', S.canTrain('bes', 1) === false && S.training_yardLevelFor('bes') === 0);
  ok('без Логова: понятная ошибка', S.train('bes', 1).error === 'Нужно Логово 1', S.train('bes', 1));

  const darkBar = S.place('lair', 0, 0, true);
  ok('Логово 1: поставлено, миньон доступен, хог закрыт',
    darkBar.ok && S.darkBarracksLevel() === 1 &&
    S.canTrain('bes', 1) === true && S.canTrain('kavaleriya', 1) === false);
  ok('Логово 1: хог требует Логово 2', S.train('kavaleriya', 1).error === 'Нужно Логово 2', S.train('kavaleriya', 1));

  const dark0 = S.amount('dark');
  const beforeQ = S.game.training.length;
  const tr = S.train('bes', 1);
  const besCost = S.unitStats('bes').cost;
  ok('найм миньона: списан мрак и добавлена очередь',
    tr.ok && S.game.training.length === beforeQ + 1 && S.amount('dark') === dark0 - besCost,
    { tr, before: dark0, after: S.amount('dark'), cost: besCost, q: S.game.training });
  const cancel = S.cancelTrain(S.game.training.length - 1);
  ok('отмена найма: мрак возвращён, очередь пуста',
    cancel.ok && S.game.training.length === beforeQ && S.amount('dark') === dark0,
    { cancel, q: S.game.training, dark: S.amount('dark') });

  // высокий Тренировочный двор не открывает тёмных, высокое Логово — светлых
  const darkBarRec = S.game.buildings.find(b => b.type === 'lair');
  darkBarRec.level = 0;
  training_yard.level = 12;
  ok('казарма 12 не открывает миньона', S.canTrain('bes', 1) === false);
  training_yard.level = 1;
  darkBarRec.level = 7;
  ok('Логово 7: светлый арчер всё ещё закрыт',
    S.canTrain('arbalest', 1) === false && S.train('arbalest', 1).error === 'Нужен Тренировочный двор 2',
    { can: S.canTrain('arbalest', 1), err: S.train('arbalest', 1) });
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
  const spellFac = S.place('spell_cauldron', 0, 0, true);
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

  // тёмная фабрика и яд: первое тёмное заклинание открывается уже на TH8
  S.game.spellQueue = [];
  S.game.spells = {};
  raiseTH(8);
  const darkFac8 = S.place('dark_cauldron', 6, 0, true);
  const poisonThs = Sky.Data.spells.poison.levels.map(l => l.th);
  ok('заклинания: на TH8 тёмная фабрика уже не пустая — яд 1 ур.',
    darkFac8.ok && Sky.Data.spells.poison.unlockTH === 8 &&
    S.darkSpellFactoryLevel() === 1 && S.darkSpellCap() === 1 &&
    S.spellLevel('poison') === 1 && poisonThs.join(',') === '8,9,9,10',
    { fac: S.darkSpellFactoryLevel(), cap: S.darkSpellCap(), lvl: S.spellLevel('poison'), poisonThs });

  raiseTH(9);
  const darkFac = darkFac8;
  darkFac.building.level = 1; // helper поднял здание до максимума TH; проверяем 1-й уровень
  S.game.resources.dark = 10000;
  ok('заклинания: тёмная фабрика и яд', darkFac.ok && S.darkSpellFactoryLevel() === 1 && S.darkSpellCap() === 1 && S.spellLevel('poison') === 1, { fac: S.darkSpellFactoryLevel(), cap: S.darkSpellCap(), lvl: S.spellLevel('poison') });
  const darkBefore = S.amount('dark');
  const poisonCost = S.spellLevelDef('poison').cost;
  const poisonBrew = S.brew('poison', 1);
  ok('заклинания: яд варится за мрак', poisonBrew.ok && S.amount('dark') === darkBefore - poisonCost, { poisonBrew, before: darkBefore, after: S.amount('dark'), cost: poisonCost });

  // уровень заклинания не растёт сам от фабрики: нужен свиток исследования
  spellFac.building.level = 2;
  ok('заклинания: фабрика 2 без исследования не поднимает уровень',
    S.spellLevel('lightning') === 1, S.spellLevel('lightning'));

  // поздняя фабрика даёт ёмкость из данных, но уровень — только из исследований
  raiseTH(10);
  spellFac.building.level = 5;
  ok('заклинания: TH10 — 10 мест, молния остаётся 1 ур. без свитка',
    S.spellCap() === 10 && S.spellLevel('lightning') === 1,
    { cap: S.spellCap(), lvl: S.spellLevel('lightning') });

  // бригады: 5-й открывается на TH9
  S.game.builders = 4;
  ok('бригады: максимум 5, пятый на TH9 за 1000', S.maxBuilders() === 5 && S.builderGateTH() === 9 && S.builderPrice() === 1000, { max: S.maxBuilders(), gate: S.builderGateTH(), price: S.builderPrice() });

  // миграция старого сейва без spellQueue
  const oldSpellSave = JSON.parse(JSON.stringify(S.game));
  delete oldSpellSave.spellQueue;
  store[Sky.Config.SAVE_KEY] = JSON.stringify(oldSpellSave);
  S.game = null;
  S.load();
  ok('заклинания: spellQueue мигрирует в пустой массив', Array.isArray(S.game.spellQueue) && S.game.spellQueue.length === 0, S.game.spellQueue);
}

// ускорение варки заклинаний за алмазы
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(5);
  S.game.resources.elixir = 1e6;
  S.game.resources.gems = 50;
  S.place('spell_cauldron', 0, 0, true);
  S.game.spellQueue = [];
  S.game.spells = {};

  const b1 = S.brew('lightning', 1);
  const b2 = S.brew('lightning', 1);
  ok('ускорение варки: две записи в очереди', b1.ok && b2.ok && S.game.spellQueue.length === 2,
    { b1, b2, queue: S.game.spellQueue });

  const gems0 = S.amount('gems');
  const brewed0 = S.game.spells.lightning || 0;
  const cost = S.brewBoostCost(0);
  const t0 = Date.now();
  const boost = S.boostBrew(0);
  ok('ускорение варки: заклинание в запасе, алмазы списаны',
    boost.ok && boost.cost === cost && S.game.spellQueue.length === 1 &&
    (S.game.spells.lightning || 0) === brewed0 + 1 && S.amount('gems') === gems0 - cost,
    { boost, cost, gems0, gems: S.amount('gems'), spells: S.game.spells, queue: S.game.spellQueue });

  const rest = S.game.spellQueue[0];
  S.game.resources.gems = 0;
  const poor = S.boostBrew(0);
  ok('ускорение варки: следующая стартует сразу, без алмазов отказ',
    !!rest && rest.startAt >= t0 && rest.startAt - t0 < 1000 &&
    !poor.ok && poor.error === 'Не хватает алмазов' && S.game.spellQueue.length === 1,
    { rest, poor });
}

/* ================= исследования заклинаний ================= */
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(8);
  S.game.resources.elixir = 1e9;
  S.game.resources.dark = 1e9;
  S.game.resources.gems = 10000;

  const lab = S.place('troop_workshop', 0, 0, true);
  const fac = S.place('spell_cauldron', 4, 0, true);
  const dfac = S.place('dark_cauldron', 8, 0, true);
  lab.building.level = 1;
  fac.building.level = 2;
  dfac.building.level = 2;

  ok('исследование заклинаний: новая ветка в g.research.spells',
    !!S.game.research.spells && typeof S.game.research.spells.levels === 'object' &&
    S.spellLevel('lightning') === 1 && S.spellLevel('quake') === 1,
    S.game.research);

  ok('исследование заклинаний: табличные цена/время/лаборатория',
    S.spellResearchCost('lightning') > 0 &&
    S.spellResearchSeconds('lightning') > 0 &&
    S.spellResearchLab('lightning') >= 1 &&
    Sky.Data.spells.lightning.levels[1].researchCost > 0 &&
    Sky.Data.spells.lightning.levels[1].researchTime > 0,
    { cost: S.spellResearchCost('lightning'), sec: S.spellResearchSeconds('lightning'),
      lab: S.spellResearchLab('lightning') });

  const elixir0 = S.amount('elixir');
  const cost2 = S.spellResearchCost('lightning');
  const rs = S.spellResearchStart('lightning');
  const job = S.game.research.job;
  ok('исследование заклинаний: старт списывает эфир и ставит kind=spell',
    rs.ok && !!job && job.kind === 'spell' && job.spellId === 'lightning' && job.to === 2 &&
    elixir0 - S.amount('elixir') === cost2 && S.spellResearchTimeLeft() > 0,
    { rs, job, spent: elixir0 - S.amount('elixir'), cost: cost2 });

  const unitBusy = S.researchStart('knight');
  ok('исследование заклинаний: общая очередь не пускает войско',
    !unitBusy.ok && unitBusy.error === 'Мастерская занята', unitBusy);

  let spellEvent = null;
  const offSpell = Sky.Bus.on('research:done', p => { if (p && p.kind === 'spell') spellEvent = p; });
  job.endAt = Date.now() - 1;
  S.tick(true);
  offSpell();
  ok('исследование заклинаний: тик завершает и шлёт kind=spell',
    S.spellLevel('lightning') === 2 && !S.game.research.job &&
    !!spellEvent && spellEvent.id === 'lightning' && spellEvent.level === 2 &&
    S.spellStats('lightning').damage === 180,
    { lvl: S.spellLevel('lightning'), event: spellEvent, stats: S.spellStats('lightning') });

  // фабрика ограничивает следующий уровень
  fac.building.level = 2;
  const noFac = S.spellResearchError('lightning');
  fac.building.level = 3;
  lab.building.level = 1;
  const noLab = S.spellResearchError('lightning');
  lab.building.level = 2;
  const ready = S.spellResearchError('lightning');
  ok('исследование заклинаний: гейты фабрики и Мастерской',
    noFac === 'Нужна фабрика выше' && noLab === 'Нужна Мастерская 2' && ready === '',
    { noFac, noLab, ready, lab: S.labLevel(), fac: S.spellFactoryFor('lightning') });

  // тёмное заклинание платит мраком и использует общую очередь
  raiseTH(9);
  lab.building.level = 7;
  dfac.building.level = 2;
  const dark0 = S.amount('dark');
  const bonesCost = S.spellResearchCost('bones');
  const bs = S.spellResearchStart('bones');
  ok('исследование заклинаний: тёмное платит мраком',
    bs.ok && bonesCost > 0 && dark0 - S.amount('dark') === bonesCost,
    { bs, bonesCost, dark0, dark: S.amount('dark') });

  const gems0 = S.amount('gems');
  const boost = S.spellResearchBoostCost();
  const expectedBoost = S.boostCost(S.spellResearchTimeLeft());
  const fin = S.spellResearchFinishNow();
  ok('исследование заклинаний: ускорение по общей формуле',
    fin.ok && fin.cost === boost && boost === expectedBoost &&
    gems0 - S.amount('gems') === boost && S.spellLevel('bones') === 2,
    { fin, boost, expectedBoost, gems0, gems: S.amount('gems'), lvl: S.spellLevel('bones') });
}

/* ================= пять новых заклинаний ================= */
{
  const D = Sky.Data.spells;
  const ids = ['quake', 'tailwind', 'bones', 'double', 'bats'];
  ok('новые заклинания: все пять в данных', ids.every(id => !!D[id]), ids.map(id => !!D[id]));

  const q = D.quake;
  ok('Обвал: TH8, 4 уровня, урон и множитель стен',
    q && q.name === 'Обвал' && q.effect === 'quake' && q.projectile === 'quake' &&
    q.unlockTH === 8 && q.housing === 1 && q.radius === 4 && q.wallFactor === 3 &&
    q.levels.length === 4 && q.levels.map(l => l.damage).join(',') === '420,560,700,840' &&
    q.levels.map(l => l.th).join(',') === '8,8,9,10',
    q && { name: q.name, dmg: q.levels.map(l => l.damage), th: q.levels.map(l => l.th) });

  const t = D.tailwind;
  ok('Попутный ветер: скорость и длительность по уровням',
    t && t.name === 'Попутный ветер' && t.effect === 'haste' && t.projectile === 'tailwind' &&
    t.unlockTH === 8 && t.levels.length === 4 &&
    t.levels.map(l => l.speedFactor).join(',') === '1.5,1.7,1.9,2.1' &&
    t.levels.map(l => l.duration).join(',') === '8,10,12,14',
    t && t.levels.map(l => [l.speedFactor, l.duration]));

  const b = D.bones;
  ok('Костяной отряд: призыв 8/11/14 скелетов на 20/24/28 с',
    b && b.name === 'Костяной отряд' && b.effect === 'summon' && b.unit === 'skeleton' &&
    b.levels.length === 3 && b.levels.map(l => l.count).join(',') === '8,11,14' &&
    b.levels.map(l => l.duration).join(',') === '20,24,28' && b.levels[0].currency === 'dark',
    b && b.levels.map(l => [l.count, l.duration]));

  const d = D.double;
  ok('Двойники: клоны 10/15/20 на 20/25/30 с, TH9',
    d && d.name === 'Двойники' && d.effect === 'clone' && d.unlockTH === 9 &&
    d.housing === 2 && d.levels.length === 3 &&
    d.levels.map(l => l.count).join(',') === '10,15,20' &&
    d.levels.map(l => l.duration).join(',') === '20,25,30',
    d && d.levels.map(l => [l.count, l.duration]));

  const bat = D.bats;
  ok('Ночные крылья: призыв 8/11/14 мышей, TH10',
    bat && bat.name === 'Ночные крылья' && bat.effect === 'summon' && bat.unit === 'bat' &&
    bat.unlockTH === 10 && bat.levels.length === 3 &&
    bat.levels.map(l => l.count).join(',') === '8,11,14' &&
    bat.levels.map(l => l.duration).join(',') === '20,24,28',
    bat && bat.levels.map(l => [l.count, l.duration]));

  const unlocks = Sky.Data.townHall.levels;
  ok('новые заклинания: открываются в данных Цитадели',
    unlocks[7].unlocks.includes('quake') && unlocks[7].unlocks.includes('tailwind') &&
    unlocks[7].unlocks.includes('bones') && unlocks[8].unlocks.includes('double') &&
    unlocks[9].unlocks.includes('bats'),
    { th8: unlocks[7].unlocks.filter(id => ids.includes(id)),
      th9: unlocks[8].unlocks.filter(id => ids.includes(id)),
      th10: unlocks[9].unlocks.filter(id => ids.includes(id)) });

  ok('новые заклинания: research-поля со 2-го уровня',
    ids.every(id => D[id].levels.every((l, i) => i === 0
      ? l.researchCost == null
      : (l.researchCost > 0 && l.researchTime > 0 && l.researchLab > 0))),
    ids.map(id => [id, D[id].levels.map(l => l.researchLab)]));
}

/* ================= единая формула ускорения ================= */
{
  ok('баланс: 1 алмаз за минуту, минимум 1',
    S.boostCost(0) === 1 && S.boostCost(1) === 1 && S.boostCost(60) === 1 &&
    S.boostCost(61) === 2 && S.boostCost(1800) === 30,
    [0, 1, 60, 61, 1800].map(s => S.boostCost(s)));
  ok('баланс: 3 дня улучшения = 4320 алмазов', S.boostCost(3 * 86400) === 4320,
    S.boostCost(3 * 86400));
}

/* ================= ловушки ================= */
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  const trapIds = ['trap_mushroom', 'trap_spring', 'trap_icicle', 'trap_tar', 'trap_geyser', 'trap_web'];

  ok('ловушки: 6 типов, 1×1, 5 уровней, золото и мгновенная установка', trapIds.every(function (id) {
    const d = Sky.Data.buildings[id];
    return d && d.category === 'trap' && d.size[0] === 1 && d.size[1] === 1 &&
      d.levels.length === 5 && d.levels.every(function (l) {
        return l.lvl >= 1 && l.th >= 1 && l.cost > 0 && l.currency === 'gold' && l.time === 0 && l.hp > 0;
      });
  }), trapIds.map(function (id) { return Sky.Data.buildings[id] && Sky.Data.buildings[id].levels.length; }));

  ok('ловушки: на TH1 лимит 0 и поставить нельзя', S.trapLimit() === 0 && S.trapCount() === 0 && !S.place('trap_mushroom', 0, 0).ok, { limit: S.trapLimit(), count: S.trapCount() });

  raiseTH(3);
  ok('ловушки: на TH3 общий лимит 2', S.trapLimit() === 2 && S.limitOf('trap_mushroom') === 2 && S.limitOf('trap_tar') === 2, { limit: S.trapLimit(), mus: S.limitOf('trap_mushroom'), tar: S.limitOf('trap_tar') });

  S.game.resources.gold = 100000;
  const yadrostrelT = placeCannon().building;
  const mineT = S.game.buildings.find(function (b) { return b.type === 'gold_vein'; });
  const freeBeforeTraps = S.freeBuilders();
  const trap1 = S.place('trap_mushroom', 0, 0);
  const trap2 = S.place('trap_tar', 3, 0);
  ok('ловушки: ставятся без бригады и мгновенно', S.freeBuilders() === freeBeforeTraps &&
    trap1.ok && trap2.ok && trap1.building.level === 1 && trap1.building.upEnd == null &&
    trap2.building.level === 1 && trap2.building.upEnd == null,
    { free: S.freeBuilders(), freeBefore: freeBeforeTraps, t1: trap1, t2: trap2 });

  const trap3 = S.place('trap_spring', 6, 0);
  ok('ловушки: общий пул 2/2, третий тип не влезает', S.trapCount() === 2 && S.trapLimit() === 2 && !trap3.ok && trap3.error === 'Достигнут лимит ловушек', { count: S.trapCount(), limit: S.trapLimit(), trap3: trap3 });

  // 2-й уровень гриба открывается на TH5 — завершаем работы и поднимаем Цитадель.
  yadrostrelT.upEnd = Date.now() - 1;
  mineT.upEnd = Date.now() - 1;
  S.tick(true);
  raiseTH(5);
  const goldBeforeTrapUp = S.amount('gold');
  const trapUpCost = S.levelDef('trap_mushroom', 2).cost;
  const trapUp = S.upgrade(trap1.building.uid);
  ok('ловушки: апгрейд мгновенный, без бригады, за золото', trapUp.ok && trap1.building.level === 2 &&
    trap1.building.upEnd == null && S.amount('gold') === goldBeforeTrapUp - trapUpCost,
    { up: trapUp, lvl: trap1.building.level, gold: S.amount('gold'), before: goldBeforeTrapUp, cost: trapUpCost });

  const trapMove = S.move(trap1.building.uid, 6, 6);
  ok('ловушки: переносятся как здания', trapMove.ok && trap1.building.x === 6 && trap1.building.y === 6, { move: trapMove, x: trap1.building.x, y: trap1.building.y });

  const goldBeforeTrapSell = S.amount('gold');
  const trapSellCost = S.levelDef('trap_tar', 1).cost;
  const trapSell = S.sell(trap2.building.uid);
  ok('ловушки: продажа возвращает половину и освобождает пул', trapSell.ok && S.trapCount() === 1 &&
    S.amount('gold') === goldBeforeTrapSell + Math.floor(trapSellCost * 0.5),
    { sell: trapSell, count: S.trapCount(), gold: S.amount('gold'), before: goldBeforeTrapSell });

  S.save();
  const trapRaw = JSON.parse(store[Sky.Config.SAVE_KEY]);
  ok('ловушки: сейв с ловушками валиден', S.validateSave(trapRaw) &&
    trapRaw.buildings.filter(function (b) { return Sky.Data.buildings[b.type].category === 'trap'; }).length === 1,
    { count: trapRaw.buildings.length });
  S.game = null;
  S.load();
  ok('ловушки: переживают загрузку сейва', !!S.game && S.trapCount() === 1 && S.validateSave(S.game), { count: S.trapCount() });

  const oldNoTrap = JSON.parse(JSON.stringify(S.game));
  oldNoTrap.buildings = oldNoTrap.buildings.filter(function (b) {
    const d = Sky.Data.buildings[b.type];
    return !(d && d.category === 'trap');
  });
  oldNoTrap.obstacles = [];
  oldNoTrap.lastObstacle = Date.now();
  store[Sky.Config.SAVE_KEY] = JSON.stringify(oldNoTrap);
  S.game = null;
  S.load();
  ok('ловушки: старый сейв без ловушек валиден', !!S.game && S.trapCount() === 0 && S.validateSave(S.game), { count: S.trapCount() });

  // Лимит на один тип: на TH5 общий пул 8, но больше 2 грибов не поставить.
  S.game.resources.gold = 100000;
  const mushA = S.place('trap_mushroom', 0, 6);
  const mushB = S.place('trap_mushroom', 1, 6);
  const mushC = S.place('trap_mushroom', 2, 6);
  ok('ловушки: на TH5 не больше 2 одного типа, третий запрещён',
    mushA.ok && mushB.ok && !mushC.ok && mushC.error === 'Достигнут лимит таких ловушек' &&
    S.trapLimitOf('trap_mushroom') === 2 && S.trapLimit() === 8,
    { a: mushA.ok, b: mushB.ok, c: mushC, perType: S.trapLimitOf('trap_mushroom'), total: S.trapLimit() });

  function trapOverlaps(t, b) {
    const bw = b.w || 1, bh = b.h || 1;
    return t.x >= b.x && t.x < b.x + bw && t.y >= b.y && t.y < b.y + bh;
  }
  const eb5 = Sky.EnemyBase.generate(5, 777);
  const eb5Ok = eb5.traps.length >= 2 && eb5.traps.length <= 6 && eb5.traps.every(function (t) {
    const d = Sky.Data.buildings[t.type];
    return !!d && d.category === 'trap' && t.level >= 1 && t.x >= 3 && t.y >= 3 &&
      t.x < Sky.Config.GRID - 3 && t.y < Sky.Config.GRID - 3 &&
      !eb5.buildings.some(function (b) { return trapOverlaps(t, b); });
  });
  ok('генератор: на TH5 2–6 ловушек отдельно от зданий и вне зоны высадки', eb5Ok,
    { n: eb5.traps.length, traps: eb5.traps });

  const eb10 = Sky.EnemyBase.generate(10, 1234);
  const eb10Ok = eb10.traps.length >= 2 && eb10.traps.length <= 6 && eb10.traps.every(function (t) {
    const d = Sky.Data.buildings[t.type];
    return d && d.category === 'trap' && !eb10.walls.some(function (w) { return trapOverlaps(t, w); });
  });
  ok('генератор: на TH10 2–6 ловушек, стены не заняты', eb10Ok, { n: eb10.traps.length, traps: eb10.traps });

  /* --- новые ловушки: данные, лимиты и эффекты в бою --- */
  const geyser = Sky.Data.buildings.trap_geyser;
  const web = Sky.Data.buildings.trap_web;
  ok('ловушки: Гейзер — воздушный, почти без урона, с отбросом', !!geyser &&
    geyser.unlockTH === 5 && geyser.targets === 'air' && geyser.size[0] === 1 &&
    geyser.levels.length === 5 && geyser.levels.every(function (l) {
      return l.effect === 'geyser' && l.currency === 'gold' && l.damage < 30 && l.pushDistance >= 2;
    }), geyser && geyser.levels.map(function (l) { return [l.damage, l.pushDistance]; }));

  ok('ловушки: Паутина — наземная, без урона, замедляет и ослабляет', !!web &&
    web.unlockTH === 6 && web.targets === 'ground' && web.size[0] === 1 &&
    web.levels.length === 5 && web.levels.every(function (l) {
      return l.effect === 'web' && l.currency === 'gold' && l.damage === 0 &&
        l.slowFactor > 0 && l.slowFactor < 1 && l.damageFactor > 0 && l.damageFactor < 1 && l.duration >= 3;
    }), web && web.levels.map(function (l) { return [l.slowFactor, l.damageFactor, l.duration]; }));

  S.newGame();
  raiseTH(10);
  ok('ловушки: на TH10 открыты все 6 типов и у каждого свой лимит', trapIds.every(function (id) {
    return S.unlocked(id) && S.limitOf(id) > 0 && S.limitOf(id) <= S.trapLimit();
  }) && S.trapLimit() >= 6, { total: S.trapLimit(), limits: trapIds.map(function (id) { return S.limitOf(id); }) });

  const B = Sky.Battle.state;
  const BT = Sky.Battle._test;
  const NN = Sky.Config.GRID;
  const airUnit = { id: 'dirizhablik', flying: true, x: 10.5, y: 10.5, hp: 100, maxHp: 100, dead: false, atkCd: 0, hitT: 0 };
  const groundUnit = { id: 'knight', flying: false, x: 10.5, y: 10.5, hp: 100, maxHp: 100, dead: false, atkCd: 0, hitT: 0 };
  function resetBattleState() {
    B.clock = 10;
    B.units = [airUnit, groundUnit];
    B.defenses = [];
    B.activeSpells = [];
    B.effects = [];
    B.projectiles = [];
    B.lightningFx = [];
    B.grid = { blocked: new Uint8Array(NN * NN) };
  }
  resetBattleState();
  const geyserTrap = {
    x: 10, y: 10, used: false, fxLife: 0.8,
    meta: { targets: 'air', effect: 'geyser', splashRadius: 2, damage: 5, pushDistance: 2.2, maxTargets: 3, triggerRadius: 1.2 }
  };
  BT.triggerTrap(geyserTrap, airUnit);
  const airMoved = Math.hypot(airUnit.x - 10.5, airUnit.y - 10.5);
  ok('бой: гейзер подбрасывает только воздух и почти не ранит', geyserTrap.used &&
    airMoved > 0.5 && airUnit.jumpT > 0 && airUnit.hp <= 100 && airUnit.hp >= 90 &&
    groundUnit.hp === 100 && groundUnit.x === 10.5 && groundUnit.y === 10.5,
    { moved: airMoved, jumpT: airUnit.jumpT, airHp: airUnit.hp, groundHp: groundUnit.hp });

  resetBattleState();
  groundUnit.x = 10.5; groundUnit.y = 10.5;
  const webTrap = {
    x: 10, y: 10, used: false, fxLife: 0.8,
    meta: { targets: 'ground', effect: 'web', splashRadius: 2, damage: 0, slowFactor: 0.5, damageFactor: 0.8, duration: 4, triggerRadius: 1.2 }
  };
  BT.triggerTrap(webTrap, groundUnit);
  ok('бой: паутина замедляет и снижает урон без урона', webTrap.used && groundUnit.hp === 100 &&
    groundUnit.slowUntil === 14 && groundUnit.weakUntil === 14 &&
    Math.abs(BT.slowMult(groundUnit) - 0.5) < 1e-9 &&
    Math.abs(BT.unitDamageMult(groundUnit) - 0.8) < 1e-9,
    { hp: groundUnit.hp, slowUntil: groundUnit.slowUntil, weakUntil: groundUnit.weakUntil,
      slow: BT.slowMult(groundUnit), dmg: BT.unitDamageMult(groundUnit) });

  const curse = Sky.Data.spells.curse;
  ok('заклинания: Проклятие есть, тёмное, открывается на TH8', !!curse &&
    curse.unlockTH === 8 && curse.radius >= 4 && curse.levels.length >= 2 &&
    curse.levels.every(function (l) { return l.currency === 'dark' && l.radius >= 4 && l.radius <= 5; }),
    curse && { unlock: curse.unlockTH, levels: curse.levels.length });

  ok('заклинания: Проклятие 8–12 с, −30% скорости стрельбы и −20% урона', curse.levels.every(function (l) {
    return l.duration >= 8 && l.duration <= 12 && l.attackSlow === 0.7 && l.damageFactor === 0.8;
  }), curse.levels.map(function (l) { return [l.duration, l.attackSlow, l.damageFactor]; }));

  resetBattleState();
  const cursedDef = { uid: 1, cx: 10.5, cy: 10.5, w: 2, h: 2, destroyed: false };
  B.defenses = [cursedDef];
  B.activeSpells = [{
    id: 'curse', x: 10, y: 10, r: 4, dur: 10, until: 20, instant: false,
    stats: { attackSlow: 0.7, damageFactor: 0.8 }
  }];
  BT.updateSpells(0.1);
  ok('бой: проклятие вешает замедление стрельбы и снижение урона на оборону', cursedDef.curseUntil === 20 &&
    cursedDef.curseAttackSlow === 0.7 && cursedDef.curseDamage === 0.8,
    { until: cursedDef.curseUntil, rate: cursedDef.curseAttackSlow, dmg: cursedDef.curseDamage });

  const ebTypes = {};
  for (let seed = 1; seed <= 24; seed++) {
    const base = Sky.EnemyBase.generate(10, seed);
    for (let i = 0; i < base.traps.length; i++) ebTypes[base.traps[i].type] = 1;
  }
  ok('генератор: новые ловушки ставятся в ПвП наравне со старыми', !!ebTypes.trap_geyser && !!ebTypes.trap_web && trapIds.every(function (id) { return !!ebTypes[id]; }), ebTypes);

  let webAtTh5 = false;
  for (let seed = 50; seed < 70; seed++) {
    const base = Sky.EnemyBase.generate(5, seed);
    if (base.traps.some(function (t) { return t.type === 'trap_web'; })) webAtTh5 = true;
  }
  ok('генератор: Паутина не появляется раньше TH6', !webAtTh5, { seen: webAtTh5 });

  const pveTh10 = (Sky.PveData.list || []).filter(function (lv) { return lv.th === 10; });
  const pveTypes = {};
  let pveBadLevel = 0;
  for (let i = 0; i < pveTh10.length; i++) {
    const lay = Sky.PveLayouts.build(pveTh10[i]);
    if (!lay) continue;
    for (let k = 0; k < lay.traps.length; k++) {
      const tr = lay.traps[k];
      pveTypes[tr.type] = 1;
      if (tr.level < 1) pveBadLevel++;
    }
  }
  ok('генератор: новые ловушки ставятся в ПвЕ на TH10', !!pveTypes.trap_geyser && !!pveTypes.trap_web && pveBadLevel === 0,
    { types: pveTypes, badLevel: pveBadLevel, layouts: pveTh10.length });
}

/* ================= исследования и «Испытание Цитадели» ================= */
{
  // 1. новая игра: исследований нет, войска 1 уровня, без Мастерской потолок 1
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  ok('исследования: новая игра без свитков',
    !!S.game.research && typeof S.game.research.levels === 'object' &&
    !S.game.research.job && S.unitLevel('knight') === 1 &&
    S.maxResearchLevel('knight') === 1 && S.researchTimeLeft() === 0,
    S.game.research);

  // 2. Мастерская даёт потолок 2, данные ограничивают 7, сама лаборатория войска не качает
  raiseTH(3);
  S.game.resources.elixir = 1e6;
  const labRes = S.place('troop_workshop', 0, 0, true);
  const labB = labRes.building;
  const capLow = S.maxResearchLevel('knight');
  labB.level = 8;
  const capHigh = S.maxResearchLevel('knight');
  const stillOne = S.unitLevel('knight');
  labB.level = 1;
  ok('исследования: Мастерская 1 → потолок 2, данные → 7, уровень не растёт сам',
    labRes.ok && capLow === 2 && capHigh === 7 && stillOne === 1,
    { capLow, capHigh, stillOne });

  // 3. цена и время от следующего уровня: исследование заметно дороже обучения
  const knightCost = S.researchCost('knight');
  const knightSec = S.researchSeconds('knight');
  const sky_serpentCost = S.researchCost('sky_serpent');
  ok('исследования: рыцарь 2 ур. стоит 9 600 и пишется 30 мин (таблица), дракон дороже в разы',
    knightCost === 9600 && knightSec === 30 * 60 && sky_serpentCost >= knightCost * 20 &&
    sky_serpentCost >= 100000,
    { cost: knightCost, sec: knightSec, sky_serpent: sky_serpentCost });

  // 3б. поздние уровни дороже и дольше по таблице
  S.game.research.levels.knight = 6;
  const lateCost = S.researchCost('knight');
  const lateSec = S.researchSeconds('knight');
  delete S.game.research.levels.knight;
  ok('исследования: поздний уровень дороже и идёт 12 часов (таблица)',
    lateCost > knightCost * 3 && lateSec === 12 * 3600,
    { lateCost, hours: lateSec / 3600 });

  // 4. старт списывает эфир и ставит один свиток в работу
  const elixir0 = S.amount('elixir');
  const rs = S.researchStart('knight');
  const job = S.game.research.job;
  ok('исследования: старт списывает цену и ставит очередь',
    rs.ok && elixir0 - S.amount('elixir') === knightCost && !!job &&
    job.unitId === 'knight' && job.to === 2 && job.endAt > Date.now(),
    { rs, job, spent: elixir0 - S.amount('elixir'), cost: knightCost });

  // 5. второй свиток не встаёт, пока занято
  const rsBusy = S.researchStart('arbalest');
  ok('исследования: один слот — «Мастерская занята»',
    !rsBusy.ok && rsBusy.error === 'Мастерская занята', rsBusy);

  // 6. тик завершает исследование и шлёт событие
  let researchEvent = null;
  const offResearch = Sky.Bus.on('research:done', p => { researchEvent = p; });
  job.endAt = Date.now() - 1;
  S.tick(true);
  offResearch();
  ok('исследования: тик завершает и шлёт research:done',
    S.researchLevel('knight') === 2 && S.unitLevel('knight') === 2 &&
    !S.game.research.job && !!researchEvent && researchEvent.level === 2,
    { lvl: S.researchLevel('knight'), researchEvent });

  // 7. потолок Мастерской не даёт прыгнуть выше
  const elixirCap = S.amount('elixir');
  const rsCap = S.researchStart('knight');
  ok('исследования: потолок Мастерской 2 не пускает на 3',
    !rsCap.ok && rsCap.error === 'Нужна Мастерская 2' && S.amount('elixir') === elixirCap,
    { rsCap, elixir: S.amount('elixir') });

  // 8. ускорение: 1 кристалл за минуту; исследованный уровень работает в армии
  raiseTH(5);
  S.game.resources.elixir = 1e6;
  S.game.resources.gems = 1000;
  const rs3 = S.researchStart('knight');
  const boost = S.researchBoostCost();
  const gems0 = S.amount('gems');
  const fin = S.researchFinishNow();
  const stats3 = S.unitStats('knight');
  const train3 = S.train('knight', 1);
  if (S.game.training[0]) S.game.training[0].endAt = Date.now() - 1;
  S.tick(true);
  ok('исследования: ускорение по формуле 1 алмаз/10 мин, армия видит 3 ур.',
    rs3.ok && fin.ok && fin.cost === boost && gems0 - S.amount('gems') === boost &&
    S.unitLevel('knight') === 3 && stats3 && stats3.dps === 16 &&
    train3.ok && (S.game.army.knight || 0) === 1,
    { rs3, fin, boost, gems: S.amount('gems'), dps: stats3 && stats3.dps, army: S.game.army });

  // 9. прогресс и активный свиток сохраняются
  S.game.resources.elixir = 1e6;
  const savedJob = S.researchStart('arbalest');
  S.save();
  S.game = null;
  S.load();
  ok('исследования: уровни и активная очередь сохраняются',
    savedJob.ok && !!S.game.research && S.researchLevel('knight') === 3 &&
    S.unitLevel('knight') === 3 && !!S.game.research.job &&
    S.game.research.job.unitId === 'arbalest' && S.unitLevel('arbalest') === 1,
    S.game.research);

  // 10. миграция старого сейва без research: уровень из лаборатории не теряется
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(4);
  const oldLab = S.place('troop_workshop', 0, 0, true);
  oldLab.building.level = 2;
  const legacyKnight = S._legacyUnitLevel('knight');
  const oldSave = JSON.parse(JSON.stringify(S.game));
  delete oldSave.research;
  store[Sky.Config.SAVE_KEY] = JSON.stringify(oldSave);
  S.game = null;
  S.load();
  ok('исследования: миграция старого сейва сохраняет уровень',
    legacyKnight === 2 && S.researchLevel('knight') === 2 && S.unitLevel('knight') === 2 &&
    !!S.game.research && !S.game.research.job,
    { legacyKnight, lvl: S.researchLevel('knight') });

  // 10b. миграция старого сейва без research.spells: уровень заклинаний
  // раньше рос от фабрики, поэтому он не должен откатиться к 1-му.
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(5);
  const oldSpellFac = S.place('spell_cauldron', 0, 0, true);
  oldSpellFac.building.level = 3;
  const legacyLightning = S._legacySpellLevel('lightning');
  const oldSpellSave = JSON.parse(JSON.stringify(S.game));
  delete oldSpellSave.research;
  store[Sky.Config.SAVE_KEY] = JSON.stringify(oldSpellSave);
  S.game = null;
  S.load();
  ok('исследования: миграция сохраняет уровни заклинаний от фабрики',
    legacyLightning === 3 && S.spellLevel('lightning') === 3 &&
    S.spellLevel('heal') === 1 && !!S.game.research.spells &&
    !S.game.research.job,
    { legacyLightning, lightning: S.spellLevel('lightning'), heal: S.spellLevel('heal') });

  // 11. Испытание Цитадели: с TH5 без 3★ на боссе региона апгрейд запрещён
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(4);
  S.game.resources.gold = 1e6;
  S.game.pve = { stars: {} };
  const earlyGate = S.citadelGate(2);
  const gateNoBoss = S.citadelGate(5);
  const upNoBoss = S.upgrade(S.th().uid);
  ok('Цитадель: до TH5 без испытания, с TH5 без босса нельзя, пороги 3/4/5',
    earlyGate.ok && earlyGate.enforced === false &&
    !upNoBoss.ok && gateNoBoss.stars === 0 && /Босс региона/.test(upNoBoss.error) &&
    S.citadelNeed(4) === 3 && S.citadelNeed(5) === 4 && S.citadelNeed(8) === 5 &&
    S.citadelBossId(5) === 20 && S.thLevel() === 4 && S.amount('gold') === 1e6,
    { earlyGate, upNoBoss, gateNoBoss, gold: S.amount('gold') });
  ok('Цитадель: босс = (Цитадель−1)×5, для TH5 это 20',
    S.citadelBossId(2) === 5 && S.citadelBossId(5) === 20 &&
    S.citadelBossId(10) === 45 && S.citadelBossId(1) === 5,
    [2, 5, 10].map(th => S.citadelBossId(th)));

  // 12. без нужного числа зданий на максимуме нельзя
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(4);
  S.game.resources.gold = 1e6;
  S.game.pve = { stars: { 20: 3 } };
  S.game.buildings = S.game.buildings.filter(b => b.type === 'citadel');
  const gateNoBuild = S.citadelGate(5);
  const upNoBuild = S.upgrade(S.th().uid);
  ok('Цитадель: без зданий на максимуме нельзя',
    !upNoBuild.ok && gateNoBuild.maxed < gateNoBuild.maxedNeed &&
    /Здания на максимуме/.test(upNoBuild.error) && S.thLevel() === 4,
    { upNoBuild, gateNoBuild });

  // 13. когда условия выполнены — апгрейд проходит
  for (const [type, x] of [['yadrostrel', 0], ['gold_vein', 4], ['cloud_catcher', 8], ['training_yard', 12]]) {
    const p = S.place(type, x, 0, true);
    if (p.ok) p.building.level = S.maxLevelFor(type);
  }
  const gateOk = S.citadelGate(5);
  const upOk = S.upgrade(S.th().uid);
  ok('Цитадель: с 3★ и зданиями апгрейд разрешён',
    gateOk.ok && gateOk.stars === 3 && gateOk.maxed >= gateOk.maxedNeed && upOk.ok,
    { gateOk, upOk });

  // 14. остальные здания гейт не блокирует
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  S.game.resources.gold = 1e6;
  const yadrostrelFree = placeCannon().building;
  const upCannon = S.upgrade(yadrostrelFree.uid);
  ok('Цитадель: обычные здания не заблокированы',
    upCannon.ok && S.isUpgrading(yadrostrelFree), upCannon);
}

// ================= журнал бурь =================
{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  g.lastObstacle = Date.now();
  ok('бури: новый сейв — пустой журнал и нулевые счётчики',
    Array.isArray(g.defenseLog) && g.defenseLog.length === 0 &&
    g.lastRaid > 0 && g.defenseStars === 0 && g.raidsRepelled === 0 && g.raidPending === false,
    { log: g.defenseLog.length, lastRaid: g.lastRaid, stars: g.defenseStars });

  ok('бури: до Цитадели 2 закрыты', S.defenseUnlocked() === false &&
    S.unseenRaids() === 0, { unlocked: S.defenseUnlocked() });

  const early = S.checkRaids({ now: g.lastRaid + 7 * 3600 * 1000, seed: 11 });
  ok('бури: раньше 8 часов тихо', early.generated === 0 && g.defenseLog.length === 0, early);

  const auto = S.checkRaids({ now: g.lastRaid + 8 * 3600 * 1000 + 1, seed: 11 });
  ok('бури: авто-бурь нет — по таймеру отчёты не создаются',
    auto.generated === 0 && g.defenseLog.length === 0, { auto, log: g.defenseLog.length });

  const th1 = S.checkRaids({ force: true, count: 2, seed: 11 });
  ok('бури: на TH1 нет бурь даже с force',
    th1.generated === 0 && th1.locked === true && th1.needTH === 2 &&
    g.defenseLog.length === 0, th1);

  raiseTH(2);
  const onTime = S.checkRaids({ force: true, count: 2, seed: 11 });
  ok('бури: TH2 + force создаёт реальные отчёты', onTime.generated === 2 &&
    g.defenseLog.length === 2 && onTime.reports.every(r =>
      r.real === true && r.stars >= 0 && r.stars <= 3 &&
      r.loss && typeof r.loss.gold === 'number'), onTime.reports);
}

{
  // force больше не зависит от таймера: авто-бурь в игре нет
  Sky.Config.DEFENSE_INTERVAL_MS = 2 * 3600 * 1000;
  S.newGame();
  const g = S.game;
  raiseTH(2);
  const early = S.checkRaids({ now: g.lastRaid + 1 * 3600 * 1000, seed: 5 });
  const due = S.checkRaids({ now: g.lastRaid + 2 * 3600 * 1000 + 1, seed: 5 });
  const forced = S.checkRaids({ force: true, count: 1, seed: 5 });
  delete Sky.Config.DEFENSE_INTERVAL_MS;
  ok('бури: тестовый интервал не включает авто-бури, force работает всегда',
    early.generated === 0 && due.generated === 0 && forced.generated === 1,
    { early: early.generated, due: due.generated, forced: forced.generated });
}

{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  raiseTH(2);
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
  raiseTH(2);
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
  raiseTH(2);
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
  // реальные и фейковые записи: журнал и счётчики видят только real:true
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  raiseTH(2);
  g.defenseLog.unshift({
    id: 99, at: Date.now(), stars: 3, repelled: false,
    lossPct: 0.05, loss: { gold: 0, elixir: 0, dark: 0 }, seen: false
  });
  ok('бури: фейковая запись без real не считается',
    g.defenseLog.length === 1 && S.unseenRaids() === 0, S.unseenRaids());

  store[Sky.Config.SAVE_KEY] = JSON.stringify(g);
  S.game = null;
  S.load();
  ok('бури: при загрузке фейковые записи удаляются',
    Array.isArray(S.game.defenseLog) && S.game.defenseLog.length === 0,
    S.game.defenseLog && S.game.defenseLog.length);

  const beforeGold = S.amount('gold');
  const real = S.recordDefense({
    stars: 2, rating: 20, power: 60,
    loss: { gold: 100, elixir: 50, dark: 0 }, lossPct: 0.02, seed: 7
  });
  ok('бури: recordDefense пишет реальный отчёт (real:true) и списывает потери',
    !!real && real.real === true && S.game.defenseLog.length === 1 &&
    S.amount('gold') === beforeGold - real.loss.gold && S.unseenRaids() === 1,
    { real, log: S.game.defenseLog.length, gold: S.amount('gold'), beforeGold });

  S.game.defenseLog.unshift({ id: 100, at: Date.now(), stars: 1, seen: false });
  ok('бури: фейковая запись не попадает в счётчик новых',
    S.game.defenseLog.length === 2 && S.unseenRaids() === 1, S.unseenRaids());
  S.game.defenseLog = S.game.defenseLog.filter(e => e.real === true);
}

{
  // рейтинг обороны зависит от пушек/стен
  S.newGame();
  const g = S.game;
  const r0 = S.defenseRating();
  const yadrostrelTest = {
    uid: g.nextUid++, type: 'yadrostrel', x: 0, y: 0, level: 3,
    upTo: null, upEnd: null, lastCollect: Date.now(), stored: 0
  };
  g.buildings.push(yadrostrelTest);
  const r1 = S.defenseRating();
  g.buildings.push({
    uid: g.nextUid++, type: 'wall', x: 2, y: 0, level: 3,
    upTo: null, upEnd: null, lastCollect: Date.now(), stored: 0
  });
  const r2 = S.defenseRating();
  ok('бури: рейтинг растёт от обороны и стен', r0 > 0 && r1 > r0 && r2 > r1, { r0, r1, r2 });

  // улучшающаяся пушка временно не приносит старой силы
  yadrostrelTest.upTo = 4;
  yadrostrelTest.upEnd = Date.now() + 60000;
  yadrostrelTest.upTime = 120000;
  const rUp = S.defenseRating();
  ok('бури: улучшающееся здание не даёт старый рейтинг обороны',
    S.isUpgrading(yadrostrelTest) && rUp < r1 && rUp >= r0,
    { rUp, r1, r2, r0 });
  yadrostrelTest.upTo = null;
  yadrostrelTest.upEnd = null;
}

/* ================= здания на улучшении не работают ================= */
{
  // золотая жила
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  g.resources.gold = 100000;
  const mine = g.buildings.find(b => b.type === 'gold_vein');
  mine.lastCollect = Date.now() - 3600 * 1000;
  mine.stored = 0;
  const beforeUpgrade = S.pendingLoot(mine);
  const up = S.upgrade(mine.uid);
  ok('улучшение жилы: накопленное сброшено, добыча остановлена',
    up.ok && S.isUpgrading(mine) && beforeUpgrade > 0 && mine.stored === 0 &&
    S.pendingLoot(mine) === 0 && S.collectorInfo(mine) === null,
    { up, before: beforeUpgrade, pending: S.pendingLoot(mine), info: S.collectorInfo(mine) });

  const goldBeforeCollect = S.amount('gold');
  ok('улучшение жилы: collect ничего не начисляет',
    S.collect(mine.uid) === 0 && S.amount('gold') === goldBeforeCollect,
    { got: S.collect(mine.uid), gold: S.amount('gold'), before: goldBeforeCollect });

  const tDone = Date.now();
  mine.upEnd = Date.now() - 1;
  S.tick(true);
  ok('после улучшения жила работает с нового уровня и не копит за время работ',
    !S.isUpgrading(mine) && mine.level === 2 && mine.lastCollect >= tDone &&
    S.pendingLoot(mine) <= 1 && S.collectorInfo(mine).perHour > 0,
    { lvl: mine.level, lastCollect: mine.lastCollect, pending: S.pendingLoot(mine) });

  mine.lastCollect = Date.now() - 3600 * 1000;
  ok('после улучшения добыча снова идёт', S.pendingLoot(mine) > 0,
    S.pendingLoot(mine));
}

{
  // лагерь армии
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  g.resources.gold = 1e6;
  raiseTH(2);
  g.resources.gold = 1e6;
  g.resources.elixir = 1e5;
  const camp = g.buildings.find(b => b.type === 'airship');
  const capBefore = S.armyCap();
  const up = S.upgrade(camp.uid);
  ok('улучшение лагеря: вместимость 0, тренировка блокируется',
    up.ok && capBefore === 20 && S.armyCap() === 0 &&
    !S.canTrain('knight', 1), { up, capBefore, cap: S.armyCap() });

  camp.upEnd = Date.now() - 1;
  S.tick(true);
  ok('после улучшения лагерь снова вмещает войска',
    S.armyCap() === 30 && camp.level === 2, { cap: S.armyCap(), lvl: camp.level });
}

{
  // казарма и очередь тренировки
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  g.resources.gold = 100000;
  g.resources.elixir = 100000;
  const bar = g.buildings.find(b => b.type === 'training_yard');
  const tr = S.train('knight', 1);
  ok('казарма: тренировка поставлена до улучшения',
    tr.ok && g.training.length === 1, { tr, q: g.training });

  const job = g.training[0];
  job.endAt = Date.now() - 1000; // партия уже «готова», но казарма уходит на работы
  const up = S.upgrade(bar.uid);
  ok('казарма: улучшение блокирует тренировку',
    up.ok && S.training_yardLevel() === 0 && S.isBarracksUpgradingFor('knight') &&
    !S.canTrain('knight', 1), { up, lvl: S.training_yardLevel() });

  S.tick(true);
  ok('во время улучшения очередь стоит и войска не начисляются',
    !g.army.knight && g.training.length === 1 && job.endAt > Date.now(),
    { army: g.army, q: g.training.length, endAt: job.endAt, now: Date.now() });

  const blocked = S.train('knight', 1);
  ok('во время улучшения новая тренировка запрещена с понятной причиной',
    !blocked.ok && blocked.error === 'Тренировочный двор улучшается', blocked);

  bar.upEnd = Date.now() - 1;
  S.tick(true);
  ok('после улучшения казарма снова тренирует',
    S.training_yardLevel() === 2 && S.canTrain('knight', 1),
    { lvl: S.training_yardLevel(), can: S.canTrain('knight', 1) });

  job.endAt = Date.now() - 1;
  S.tick(true);
  ok('обученные до улучшения войска не потеряны',
    (g.army.knight || 0) === 1 && g.training.length === 0,
    { army: g.army, q: g.training.length });
}

{
  // Мастерская: исследование заблокировано, пока идёт улучшение
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  raiseTH(4);
  g.resources.gold = 1e6;
  g.resources.elixir = 1e6;
  const lab = S.place('troop_workshop', 0, 0, true).building;
  const up = S.upgrade(lab.uid);
  ok('Мастерская: улучшение блокирует исследование',
    up.ok && S.isBuildingUpgrading('troop_workshop') &&
    S.researchError('knight') === 'Мастерская улучшается' &&
    !S.canResearch('knight'), { up, err: S.researchError('knight') });

  lab.upEnd = Date.now() - 1;
  S.tick(true);
  ok('после улучшения Мастерская снова исследует',
    S.labLevel() === 2 && S.researchError('knight') === '',
    { lvl: S.labLevel(), err: S.researchError('knight') });
}

{
  // Котёл чар: варка и исследование заклинаний заблокированы
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  raiseTH(6);
  g.resources.gold = 1e6;
  g.resources.elixir = 1e6;
  g.resources.gems = 1000;
  const fac = S.place('spell_cauldron', 0, 0, true).building;
  const up = S.upgrade(fac.uid);
  ok('Котёл чар: улучшение блокирует варку',
    up.ok && S.isBuildingUpgrading('spell_cauldron') &&
    S.brewError('lightning') === 'Котёл чар улучшается' &&
    !S.canBrew('lightning', 1), { up, err: S.brewError('lightning') });

  fac.upEnd = Date.now() - 1;
  S.tick(true);
  ok('после улучшения Котёл чар снова варит',
    S.spellFactoryLevel() === 2 && S.canBrew('lightning', 1),
    { lvl: S.spellFactoryLevel(), can: S.canBrew('lightning', 1) });
}

{
  // Зал героев строго одноуровневый: не улучшается, но прокачка героев работает.
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  raiseTH(8);
  g.resources.gold = 1e9;
  g.resources.elixir = 1e9;
  g.resources.dark = 1e6;
  const altar = S.place('heroes_hall', 0, 0, true).building;
  const up = S.upgrade(altar.uid);
  const hire = S.upgradeHero('strazh');
  ok('Зал героев: строго 1 уровень, улучшение запрещено, герой прокачивается',
    up && up.ok === false && up.error === 'Максимальный уровень' &&
    S.maxLevelFor('heroes_hall') === 1 && S.heroAltarLevel() === 1 && hire.ok &&
    Sky.Data.buildings.heroes_hall.levels.length === 1 &&
    Sky.Data.buildings.heroes_hall.maxLevel === 1,
    { up, hire, altar: S.heroAltarLevel() });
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

/* ================= этап 4: рецепты армии ================= */
{
  S.newGame();
  const gg = S.game;
  gg.obstacles = [];
  gg.lastObstacle = Date.now();

  ok('рецепты: 3 слота и пусто', Array.isArray(gg.presets) && gg.presets.length === 3 &&
    gg.presets.every(p => p === null), gg.presets);

  gg.army = { knight: 3 };
  gg.resources.elixir = 1e6;
  const saved = S.savePreset(0);
  ok('рецепты: сохраняют текущий отряд', saved.ok && saved.preset &&
    saved.preset.army.knight === 3, saved);

  gg.army = {};
  const applied = S.applyPreset(0);
  ok('рецепты: «Набрать» ставит войска в очередь', applied.ok && applied.total === 3 &&
    gg.army.knight == null && gg.training.length === 1 &&
    gg.training[0].unitId === 'knight' && gg.training[0].count === 3,
  { applied, army: gg.army, training: gg.training });

  const again = S.applyPreset(0);
  ok('рецепты: повторное нажатие не дублирует очередь', again.ok && again.total === 0 &&
    gg.training.reduce((n, t) => n + t.count, 0) === 3, { again, training: gg.training });

  ok('рецепты: четвёртый слот запрещён', !S.savePreset(3).ok);

  gg.training = [];
  gg.army = { knight: 2 };
  const partial = S.applyPreset(0);
  ok('рецепты: не ломают уже имеющуюся армию', partial.ok && partial.total === 1 &&
    gg.army.knight === 2 && gg.training[0].count === 1,
  { partial, army: gg.army, training: gg.training });

  gg.training = [];
  gg.army = {};
  gg.resources.elixir = 1e6;
  S.presets()[1] = { name: 'Рецепт 2', army: { knight: 100 } };
  const capped = S.applyPreset(1);
  ok('рецепты: учитывают место в лагере', capped.ok && S.trainingUsed() > 0 &&
    S.trainingUsed() <= S.armyCap(),
  { capped, used: S.trainingUsed(), cap: S.armyCap() });
}

/* ================= этап 4: совет острова ================= */
{
  S.newGame();
  const gg = S.game;
  gg.stats.collected = 0;
  gg.stats.troopsTrained = 0;
  gg.stats.wins = 0;
  S.ensureDaily(true);

  const daily = S.dailyTasks(false);
  const weekly = S.dailyTasks(true);
  ok('совет: 3 дневных дела и одно недельное', daily.length === 3 && weekly.length === 1 &&
    daily.every(t => t.progress === 0 && !t.claimed), { daily, weekly });

  gg.daily.day = '2000-01-01';
  gg.daily.tasks.collect = { progress: 999, claimed: true, base: 0 };
  S.ensureDaily(true);
  const reset = S.dailyTasks(false).find(t => t.id === 'collect');
  ok('совет: новый день сбрасывает прогресс и награды',
    !!reset && reset.progress === 0 && !reset.claimed, reset);

  gg.daily.tasks.collect.base = gg.stats.collected;
  gg.stats.collected += 300;
  S.dailyRefresh();
  const collectTask = S.dailyTasks(false).find(t => t.id === 'collect');
  ok('совет: прогресс считается по дельте счётчика',
    collectTask.progress === 300 && collectTask.ready, collectTask);

  const gems0 = S.amount('gems');
  const claim1 = S.dailyClaim('collect', false);
  const gems1 = S.amount('gems');
  const claim2 = S.dailyClaim('collect', false);
  ok('совет: награду нельзя забрать дважды',
    claim1.ok && !claim2.ok && gems1 === gems0 + 1 && S.amount('gems') === gems1,
  { claim1, claim2, gems0, gems1, gems2: S.amount('gems') });
}

/* ================= этап 4: профиль без состояния ================= */
{
  Sky.UI = Sky.UI || {};
  Sky.UI._style = function () {};
  Sky.UI._iconHref = function () { return ''; };
  Sky.UI._icon = function () { return ''; };
  ctx.document.createElement = function () {
    return {
      innerHTML: '', style: {},
      classList: { add() {}, remove() {}, toggle() {} },
      appendChild() {}, addEventListener() {}, setAttribute() {},
      querySelector() { return null; }, querySelectorAll() { return []; }
    };
  };
  ctx.document.head = { appendChild() {} };
  ctx.document.body = {
    appendChild() {},
    classList: { add() {}, remove() {}, toggle() {} }
  };
  vm.runInContext(
    fs.readFileSync(path.join(root, 'js/ui/profile.js'), 'utf8'),
    ctx, { filename: 'js/ui/profile.js' }
  );
  const prevGame = S.game;
  S.game = null;
  let threw = false;
  try { Sky.UI.openProfile(); } catch (e) { threw = true; }
  ok('профиль: панель открывается без состояния', !threw &&
    typeof Sky.UI.openProfile === 'function' && Sky.UI._profileModel() === null);
  S.game = prevGame;
}

/* ================= кавалерия (kavaleriya) и прыжки через стены ================= */
{
  const kavaleriya = Sky.Data.units.kavaleriya;
  const BT = Sky.Battle && Sky.Battle._test;
  ok('кавалерия: переименована из Кабанщика', !!kavaleriya && kavaleriya.name === 'Кавалерия',
    kavaleriya && kavaleriya.name);
  ok('кавалерия: флаг jumpWalls', !!kavaleriya && kavaleriya.jumpWalls === true, kavaleriya && kavaleriya.jumpWalls);
  ok('кавалерия: описание про прыжок через стены',
    !!kavaleriya && /прыг|перепрыг/i.test(kavaleriya.desc) && /стен|частокол/i.test(kavaleriya.desc),
    kavaleriya && kavaleriya.desc);
  ok('кавалерия: не всадник-танк, скорость и урон сохранены',
    !!kavaleriya && kavaleriya.role === 'melee' && kavaleriya.speed === 24 && kavaleriya.levels[0].dps === 66,
    kavaleriya && { role: kavaleriya.role, speed: kavaleriya.speed, dps: kavaleriya.levels[0].dps });

  const N = Sky.Config.GRID;
  const makeGrid = () => ({
    blocked: new Uint8Array(N * N),
    wallRef: new Array(N * N).fill(null)
  });
  const wallAt = (grid, x, y) => {
    const wall = { x, y, w: 1, h: 1, wall: true, destroyed: false, jumpedUntil: 0 };
    grid.wallRef[y * N + x] = wall;
    return wall;
  };
  const crosses = (path, x, y) => !!path && path.some(p => p.x === x && p.y === y);

  // A*: обычный юнит обходит стену по открытой земле (штраф +30).
  const gNormal = makeGrid();
  wallAt(gNormal, 22, 20);
  const pNormal = BT.findPath(20, 20, 25, 20, gNormal, { jumpWalls: false });
  ok('A*: обычный юнит обходит стену, а не идёт сквозь неё',
    !!pNormal && !crosses(pNormal, 22, 20), pNormal && pNormal.length);

  // A*: кавалерия считает стену обычной клеткой и идёт напрямик.
  const gJump = makeGrid();
  const wall = wallAt(gJump, 22, 20);
  const pJump = BT.findPath(20, 20, 25, 20, gJump, { jumpWalls: true });
  ok('A*: кавалерия проходит сквозь клетку стены',
    crosses(pJump, 22, 20), pJump && pJump.map(p => p.x + ',' + p.y).join(' '));

  // Поведение у стены: обычный юнит останавливается бить, кавалерия — прыгает.
  const rider = { id: 'kavaleriya', def: kavaleriya, jumpWalls: true };
  const knight = { id: 'knight', def: Sky.Data.units.knight, jumpWalls: false };
  ok('стена: обычный юнит останавливается и ломает её', BT.shouldStopAtWall(knight, wall) === true);
  ok('стена: кавалерия не бьёт стену, а перепрыгивает',
    BT.jumpOverWalls(rider) === true && BT.shouldStopAtWall(rider, wall) === false);
}

/* ================= ёмкость складов: Цитадель задаёт общий потолок ================= */
{
  // --- старт: по складу 1 ур., 1000/1000 помещаются ---
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();

  ok('старт: по одному складу золота и эфира 1 ур.',
    S.countOf('gold_barn') === 1 && S.countOf('ether_storage') === 1 &&
    S.game.buildings.filter(b => b.type === 'gold_barn' || b.type === 'ether_storage')
      .every(b => b.level === 1),
    S.game.buildings.filter(b => /storage/.test(b.type)).map(b => [b.type, b.level]));

  ok('склады: TH1 — ровно по складу 1 ур.: 1 500 золота/эфира, мрака нет',
    S.capacity('gold') === 1500 && S.capacity('elixir') === 1500 &&
    S.capacity('dark') === 0 && S.amount('gold') === 1000 &&
    S.amount('elixir') === 1000,
    { gold: S.capacity('gold'), elixir: S.capacity('elixir'),
      dark: S.capacity('dark'), amount: S.amount('gold') });

  ok('склады: gain добирает до потолка и не переполняет',
    S.gain('gold', 5000) === 500 && S.amount('gold') === 1500 &&
    S.gain('gold', 5000) === 0 && S.amount('gold') === 1500,
    { gold: S.amount('gold'), cap: S.capacity('gold') });

  S.game.buildings = S.game.buildings.filter(b => b.type !== 'gold_barn');
  ok('склады: Цитадель без склада не хранит золото (0)',
    S.capacity('gold') === 0 && S.gain('gold', 100) === 0,
    { cap: S.capacity('gold') });

  // --- TH2: ёмкость равна складу (без скрытой базы Цитадели) ---
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(2);
  setStorages('gold_barn', 1, 2);
  const goldStack2 = S.game.buildings.find(b => b.type === 'gold_barn');
  ok('склады: TH2 — склад 2 ур. хранит 3 000',
    S.storageEffective(goldStack2) === 3000 && S.capacity('gold') === 3000,
    { eff: S.storageEffective(goldStack2), cap: S.capacity('gold') });
  setStorages('gold_barn', 1, 3);
  const goldStack3 = S.game.buildings.find(b => b.type === 'gold_barn');
  ok('склады: TH2 — склад 3 ур. хранит 6 000 (без базы 2 500)',
    S.storageEffective(goldStack3) === 6000 && S.capacity('gold') === 6000,
    { eff: S.storageEffective(goldStack3), cap: S.capacity('gold') });
  // Сценарий из багрепорта: амбары 3 ур. (6 000) + 1 ур. (1 500) = 7 500.
  S.game.buildings.push({
    uid: S.game.nextUid++, type: 'gold_barn', x: 4, y: 40, level: 1,
    upTo: null, upEnd: null, lastCollect: Date.now(), stored: 0
  });
  ok('склады: TH4 — амбары 3 ур. + 1 ур. дают ровно 7 500 (не 57 500)',
    S.capacity('gold') === 7500, S.capacity('gold'));

  // --- TH3: 2×45К = 90К ---
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(3);
  setStorages('gold_barn', 2, 6);
  setStorages('ether_storage', 2, 6);
  ok('склады: TH3 — максимум складов 2×45К даёт 90 000',
    S.capacity('gold') === 90000 && S.capacity('elixir') === 90000 &&
    S.storageMaxForTH('gold') === 90000 && S.capacity('dark') === 0,
    { gold: S.capacity('gold'), max: S.storageMaxForTH('gold') });

  setStorages('gold_barn', 1, 6);
  ok('склады: TH3 — один склад 6 ур. даёт 45 000',
    S.capacity('gold') === 45000, S.capacity('gold'));

  setStorages('gold_barn', 1, 4);
  const weakTH3 = S.capacity('gold');
  setStorages('gold_barn', 1, 6);
  ok('склады: TH3 — апгрейд склада 12К → 45К увеличивает ёмкость 12 000 → 45 000',
    weakTH3 === 12000 && S.capacity('gold') === 45000,
    { weak: weakTH3, strong: S.capacity('gold') });

  setStorages('gold_barn', 0);
  const noStoreGain = S.gain('gold', 1000);
  ok('склады: TH3 без складов ёмкость 0, gain молчит, запас не удаляется',
    S.capacity('gold') === 0 && noStoreGain === 0 && S.amount('gold') > 0,
    { cap: S.capacity('gold'), gold: S.amount('gold') });

  // --- TH4: 2×225К = 450К ---
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(4);
  setStorages('gold_barn', 2, 8);
  setStorages('ether_storage', 2, 8);
  ok('склады: TH4 — максимум складов 2×225К даёт 450 000',
    S.capacity('gold') === 450000 && S.capacity('elixir') === 450000,
    { gold: S.capacity('gold') });
  setStorages('gold_barn', 1, 8);
  ok('склады: TH4 — один склад 8 ур. даёт 225 000',
    S.capacity('gold') === 225000, S.capacity('gold'));

  // --- TH5/TH8: промежуточные Цитадели ---
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(5);
  setStorages('gold_barn', 2, 9);
  setStorages('ether_storage', 2, 9);
  ok('склады: TH5 — 2×450К даёт 900 000',
    S.capacity('gold') === 900000 && S.capacity('elixir') === 900000,
    { gold: S.capacity('gold') });

  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(8);
  setStorages('gold_barn', 3, 11);
  setStorages('ether_storage', 3, 11);
  setStorages('mrak_storage', 1, 4);
  ok('склады: TH8 — 3×1,75М даёт 5 250 000, тёмный склад 75 000',
    S.capacity('gold') === 5250000 && S.capacity('elixir') === 5250000 &&
    S.capacity('dark') === 75000,
    { gold: S.capacity('gold'), dark: S.capacity('dark') });

  // --- TH7: золото 2×1,75М → 3,5М, мрак 17,5К ---
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(7);
  setStorages('gold_barn', 2, 11);
  setStorages('ether_storage', 2, 11);
  setStorages('mrak_storage', 1, 2);
  ok('склады: TH7 — 2×1,75М даёт 3 500 000, тёмный 17 500',
    S.capacity('gold') === 3500000 && S.capacity('elixir') === 3500000 &&
    S.capacity('dark') === 17500,
    { gold: S.capacity('gold'), dark: S.capacity('dark') });
  const darkStack2 = S.game.buildings.find(b => b.type === 'mrak_storage');
  ok('склады: TH7 — 2 ур. тёмного склада без масштабирования 17 500',
    S.storageEffective(darkStack2) === 17500 && S.capacity('dark') === 17500,
    { eff: S.storageEffective(darkStack2), cap: S.capacity('dark') });
  setStorages('gold_barn', 1, 11);
  setStorages('mrak_storage', 1, 1);
  const darkStack1 = S.game.buildings.find(b => b.type === 'mrak_storage');
  ok('склады: TH7 — половина золотых складов 1 750 000, мрак 1 ур. 10 000',
    S.capacity('gold') === 1750000 && S.capacity('dark') === 10000 &&
    S.storageEffective(darkStack1) === 10000,
    { gold: S.capacity('gold'), dark: S.capacity('dark'), eff: S.storageEffective(darkStack1) });
  setStorages('mrak_storage', 0);
  ok('склады: TH7 без тёмного склада мрак не хранится',
    S.capacity('dark') === 0, S.capacity('dark'));

  // --- TH10: 4×1,75М = 7М → коэффициент 8,5/7 ---
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(10);
  setStorages('gold_barn', 4, 11, 0);
  setStorages('ether_storage', 4, 11, 16);
  setStorages('mrak_storage', 1, 6, 32);
  ok('склады: TH10 — 4×1,75М даёт ровно 7 000 000, мрак 180 000',
    S.capacity('gold') === 7000000 && S.capacity('elixir') === 7000000 &&
    S.capacity('dark') === 180000 &&
    S.storageMaxForTH('gold') === 7000000 &&
    S.townHallDef().storageCap.gold === 8500000,
    { gold: S.capacity('gold'), dark: S.capacity('dark'),
      max: S.storageMaxForTH('gold') });

  setStorages('gold_barn', 2, 11, 0);
  ok('склады: TH10 — половина комплекта даёт 3 500 000',
    S.capacity('gold') === 3500000, S.capacity('gold'));
  setStorages('gold_barn', 0);
  ok('склады: TH10 без складов — 0, хотя у Цитадели storageCap 8,5М',
    S.capacity('gold') === 0, S.capacity('gold'));

  setStorages('gold_barn', 4, 11, 0);
  S.game.resources.gold = 0;
  const addedToFull = S.gain('gold', 20000000);
  ok('склады: gain на TH10 заполняет ровно до 7 000 000 и остаток не добавляет',
    addedToFull === 7000000 && S.amount('gold') === 7000000,
    { added: addedToFull, gold: S.amount('gold') });

  ok('ловушки: на TH10 общий лимит 30, но на один тип только 8',
    S.trapLimit() === 30 && S.trapLimitOf('trap_mushroom') === 8 &&
    S.trapLimitOf('trap_spring') === 8 && S.limitOf('trap_tar') === 8,
    { total: S.trapLimit(), perType: S.trapLimitOf('trap_mushroom') });
}

/* ================= покупка ресурсов за алмазы ================= */
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();

  ok('ресурсы за алмазы: курс 100 золота/эфира и 10 мрака за 1 алмаз',
    S.resourceGemRate('gold') === 100 && S.resourceGemRate('elixir') === 100 &&
    S.resourceGemRate('dark') === 10 &&
    S.resourceGemCost('gold', 100) === 1 && S.resourceGemCost('gold', 101) === 2 &&
    S.resourceGemCost('dark', 10) === 1 && S.resourceGemCost('dark', 11) === 2,
    { gold: S.resourceGemRate('gold'), dark: S.resourceGemRate('dark'),
      c101: S.resourceGemCost('gold', 101), d11: S.resourceGemCost('dark', 11) });

  const gems0 = S.amount('gems');
  const buy = S.buyResource('gold', 500);
  ok('покупка ресурсов: золото куплено по курсу, алмазы списаны',
    buy.ok && buy.cur === 'gold' && buy.added === 500 && buy.cost === 5 &&
    S.amount('gold') === 1500 && S.amount('gems') === gems0 - 5,
    { buy, gold: S.amount('gold'), gems: S.amount('gems'), gems0 });

  S.game.resources.gold = S.capacity('gold');
  const gemsFull = S.amount('gems');
  const full = S.buyResource('gold', 100);
  ok('покупка ресурсов: полный склад не покупает и не списывает алмазы',
    !full.ok && full.error === 'Склады полны' && S.amount('gems') === gemsFull &&
    S.amount('gold') === S.capacity('gold'),
    { full, gems: S.amount('gems'), gemsFull });

  S.game.resources.gold = 0;
  S.game.resources.gems = 1;
  const poor = S.buyResource('gold', 500);
  ok('покупка ресурсов: нехватка алмазов — отказ с ценой и объёмом',
    !poor.ok && poor.error === 'Не хватает алмазов' && poor.cost === 5 &&
    poor.added === 500 && S.amount('gold') === 0 && S.amount('gems') === 1,
    { poor, gold: S.amount('gold'), gems: S.amount('gems') });

  // тёмный ресурс: отдельный курс и отдельный склад
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(7);
  setStorages('mrak_storage', 1, 1);
  S.game.resources.dark = 0;
  S.game.resources.gems = 100;
  const darkBuy = S.buyResource('dark', 100);
  ok('покупка ресурсов: мрак по курсу 10 за алмаз',
    darkBuy.ok && darkBuy.cur === 'dark' && darkBuy.added === 100 &&
    darkBuy.cost === 10 && S.amount('dark') === 100 && S.amount('gems') === 90,
    { darkBuy, dark: S.amount('dark'), gems: S.amount('gems') });
}

/* ================= докупка недостающего до улучшения ================= */
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  const yadrostrel = placeCannon().building;
  S.game.resources.gems = 100;
  S.game.resources.gold = 0;

  const top = S.topUpForUpgrade(yadrostrel.uid);
  ok('докупка на апгрейд: недостающие 400 золота за 4 алмаза',
    top.ok && top.cur === 'gold' && top.missing === 400 && top.gems === 4 &&
    top.added === 400 && S.amount('gold') === 400 && S.amount('gems') === 96,
    { top, gold: S.amount('gold'), gems: S.amount('gems') });

  const enough = S.topUpForUpgrade(yadrostrel.uid);
  ok('докупка на апгрейд: если хватает — отказ без списания',
    !enough.ok && enough.error === 'Уже хватает' && enough.needed === false &&
    S.amount('gold') === 400 && S.amount('gems') === 96,
    { enough, gold: S.amount('gold'), gems: S.amount('gems') });

  S.game.resources.gold = 0;
  S.game.resources.gems = 1;
  const poor = S.topUpForUpgrade(yadrostrel.uid);
  ok('докупка на апгрейд: нехватка алмазов — отказ с ценой и недостачей',
    !poor.ok && poor.error === 'Не хватает алмазов' && poor.gems === 4 &&
    poor.missing === 400 && poor.cur === 'gold' &&
    S.amount('gold') === 0 && S.amount('gems') === 1,
    { poor, gold: S.amount('gold'), gems: S.amount('gems') });

  // следующий уровень Пушки 4 требует 6 000 — больше склада TH1 (2 500)
  yadrostrel.level = 3;
  S.game.resources.gold = 0;
  S.game.resources.gems = 100;
  const full = S.topUpForUpgrade(yadrostrel.uid);
  ok('докупка на апгрейд: цена выше склада — «Склады полны»',
    !full.ok && full.error === 'Склады полны' && S.amount('gold') === 0 &&
    S.amount('gems') === 100,
    { full, cap: S.capacity('gold'), gold: S.amount('gold'), gems: S.amount('gems') });

  yadrostrel.level = 13;
  const maxed = S.topUpForUpgrade(yadrostrel.uid);
  ok('докупка на апгрейд: максимальный уровень — отказ',
    !maxed.ok && maxed.error === 'Максимальный уровень', maxed);
}

/* ================= миграция старых сейвов: переполненные склады и ловушки ================= */
{
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  raiseTH(10);
  setStorages('gold_barn', 4, 11, 0);
  setStorages('ether_storage', 4, 11, 16);
  setStorages('mrak_storage', 1, 6, 32);
  // «Старый» сейв с багом: ресурсов больше нового потолка, 30 одинаковых грибов.
  S.game.resources.gold = 15500000;
  S.game.resources.elixir = 15500000;
  S.game.resources.dark = 380000;
  for (let i = 0; i < 30; i++) {
    S.game.buildings.push({
      uid: S.game.nextUid++, type: 'trap_mushroom', x: i, y: 0,
      level: 1, upTo: null, upEnd: null, lastCollect: Date.now(), stored: 0
    });
  }
  store[Sky.Config.SAVE_KEY] = JSON.stringify(S.game);
  S.game = null;
  S.load();
  ok('миграция: сейв с переполненными складами и 30 одинаковыми ловушками загружается',
    !!S.game && S.validateSave(S.game) && S.capacity('gold') === 7000000 &&
    S.capacity('dark') === 180000 && S.amount('gold') === 15500000 &&
    S.trapCount() === 30 && S.trapCountOf('trap_mushroom') === 30,
    { cap: S.game && S.capacity('gold'), darkCap: S.game && S.capacity('dark'),
      gold: S.game && S.amount('gold'), traps: S.game && S.trapCount() });
  S.game.obstacles = [];
  S.tick(true);
  S.tick(true);
  ok('миграция: запасы сверх лимита не удаляются ни загрузкой, ни тиками',
    S.amount('gold') === 15500000 && S.amount('elixir') === 15500000 &&
    S.amount('dark') === 380000 && S.gain('gold', 1) === 0 &&
    S.amount('gold') === 15500000,
    { gold: S.amount('gold'), elixir: S.amount('elixir'), dark: S.amount('dark') });

  // Старый сейв мог вообще не иметь стартовых складов: не падаем, запасы целы.
  const oldNoStorage = JSON.parse(JSON.stringify(S.game));
  oldNoStorage.buildings = oldNoStorage.buildings.filter(b => {
    const d = Sky.Data.buildings[b.type];
    return !(d && d.category === 'storage');
  });
  store[Sky.Config.SAVE_KEY] = JSON.stringify(oldNoStorage);
  S.game = null;
  S.load();
  ok('миграция: старый сейв без складов грузится, ёмкость 0, ресурсы целы',
    !!S.game && S.capacity('gold') === 0 && S.capacity('dark') === 0 &&
    S.amount('gold') === 15500000 && S.amount('dark') === 380000,
    { cap: S.game && S.capacity('gold'), gold: S.game && S.amount('gold') });

  const trapsBefore = S.trapCount();
  S.game.obstacles = [];
  S.game.resources.gold = 1000000;
  const extraTrap = S.place('trap_mushroom', 40, 40);
  ok('миграция: старые ловушки не удаляются, новую сверх лимита поставить нельзя',
    !extraTrap.ok && S.trapCount() === trapsBefore &&
    S.trapCountOf('trap_mushroom') === trapsBefore,
    { extraTrap, before: trapsBefore, after: S.trapCount() });
}

/* ================= оборона TH9–10: X-Bow, Инферно, Бомбомёт ================= */
{
  const BT = Sky.Battle && Sky.Battle._test;
  const st = Sky.Battle.state;
  const unit = (x, y, flying, hp) => ({
    uid: Math.random(), x, y, flying: !!flying, dead: false,
    hp: hp || 5000, maxHp: hp || 5000
  });
  const makeEnemy = () => ({
    th: 10, seed: 7, size: Sky.Config.GRID,
    buildings: [
      { type: 'citadel', level: 1, x: 10, y: 10 },
      { type: 'ballista', level: 4, x: 20, y: 20 },
      { type: 'sun_lighthouse', level: 3, x: 24, y: 20 },
      { type: 'bomb_thrower', level: 4, x: 28, y: 20 },
      { type: 'rock_thrower', level: 8, x: 32, y: 20 }
    ],
    walls: [], traps: [],
    loot: { gold: 0, elixir: 0, dark: 0 }
  });
  const defOf = type => st.defenses.filter(d => d.type === type)[0];

  // --- X-Bow / Баллиста ---
  BT.resetCombat(makeEnemy());
  const ballista = defOf('ballista');
  const rock_thrower = defOf('rock_thrower');
  ok('X-Bow: в данных и в бою целится и по земле, и по воздуху',
    Sky.Data.buildings.ballista.targets === 'both' &&
    !!ballista && ballista.meta.targets === 'both',
    ballista && ballista.meta.targets);
  ok('X-Bow: canHit пропускает воздушные войска',
    !!ballista && BT.canHit(ballista, { flying: true }) === true &&
    BT.canHit(ballista, { flying: false }) === true);
  ok('Камнеброс остаётся только по земле',
    BT.canHit(rock_thrower, { flying: true }) === false &&
    BT.canHit(rock_thrower, { flying: false }) === true);

  // --- Бомбовая башня: взрыв при разрушении войсками ---
  const bomb = defOf('bomb_thrower');
  const blastDmg = BT.deathBombDamage(bomb.ld.dps);
  const blastR = BT.deathBombRadius(bomb.def.splashRadius);
  const near = unit(bomb.cx + 0.4, bomb.cy + 0.4, false);
  const air = unit(bomb.cx, bomb.cy, true);
  const far = unit(bomb.cx + 8, bomb.cy, false);
  const nearDist0 = Math.hypot(near.x - bomb.cx, near.y - bomb.cy);
  st.units = [near, air, far];
  BT.destroyBuilding(bomb, 'combat');
  ok('Бомбомёт: урон/радиус взрыва считаются от DPS и splashRadius',
    blastDmg === 352 && blastR > 2 && blastR <= BT.BOMB_DEATH.maxRadius,
    { blastDmg, blastR });
  ok('Бомбомёт: взрыв бьёт и отбрасывает наземных в радиусе',
    near.hp === 5000 - blastDmg &&
    Math.hypot(near.x - bomb.cx, near.y - bomb.cy) > nearDist0,
    { hp: near.hp, d0: nearDist0, d1: Math.hypot(near.x - bomb.cx, near.y - bomb.cy) });
  ok('Бомбомёт: воздушные и дальние войска не задеты',
    air.hp === 5000 && far.hp === 5000 && bomb.deathBlastDone === true,
    { air: air.hp, far: far.hp });

  // --- Бомбовая башня, снесённая заклинанием: взрыва нет ---
  BT.resetCombat(makeEnemy());
  const bomb2 = defOf('bomb_thrower');
  const near2 = unit(bomb2.cx, bomb2.cy, false);
  st.units = [near2];
  BT.destroyBuilding(bomb2, 'spell');
  ok('Бомбомёт: заклинание гасит запал, войска не задеты',
    near2.hp === 5000 && bomb2.deathBlastDone === false,
    { hp: near2.hp, blast: bomb2.deathBlastDone });

  // --- Инферно: одиночный луч → перегрев в мультицель ---
  BT.resetCombat(makeEnemy());
  const inf = defOf('sun_lighthouse');
  st.clock = 0;
  const u1 = unit(inf.cx + 1, inf.cy, false);
  const u2 = unit(inf.cx - 1, inf.cy + 0.5, false);
  const u3 = unit(inf.cx, inf.cy + 1.2, false);
  st.units = [u1, u2, u3];
  for (let i = 0; i < 10; i++) BT.updateDefenses(0.1);
  ok('Инферно: первые секунды — обычный одиночный луч',
    inf.multi === false && u1.hp < 5000 && u2.hp === 5000 && u3.hp === 5000,
    { multi: inf.multi, a: u1.hp, b: u2.hp, c: u3.hp });
  for (let i = 0; i < 45; i++) BT.updateDefenses(0.1);
  ok('Инферно: после 4 с непрерывного огня бьёт 2–3 цели',
    inf.multi === true && inf.beamTargets && inf.beamTargets.length >= 2 &&
    u1.hp < 5000 && u2.hp < 5000 && u3.hp < 5000,
    { multi: inf.multi, n: inf.beamTargets && inf.beamTargets.length,
      a: u1.hp, b: u2.hp, c: u3.hp });
  const hps = [u1.hp, u2.hp, u3.hp];
  inf.frozenUntil = 1000;
  for (let i = 0; i < 10; i++) BT.updateDefenses(0.1);
  ok('Инферно: заморозка сбрасывает перегрев и останавливает урон',
    inf.multi === false && inf.charge === 0 &&
    u1.hp === hps[0] && u2.hp === hps[1] && u3.hp === hps[2],
    { multi: inf.multi, charge: inf.charge });

  // --- pickDefenseTargets: только подходящие цели, не больше лимита ---
  BT.resetCombat(makeEnemy());
  const mortar2 = defOf('rock_thrower');
  const flyNear = unit(mortar2.cx + 0.5, mortar2.cy, true);
  const gr1 = unit(mortar2.cx + 5, mortar2.cy, false);
  const gr2 = unit(mortar2.cx + 6, mortar2.cy, false);
  st.units = [flyNear, gr1, gr2];
  const picked = BT.pickDefenseTargets(mortar2, 3);
  ok('Оборона: выбор целей фильтрует воздух и соблюдает лимит',
    picked.length === 2 && picked.every(u => !u.flying) &&
    BT.pickDefenseTargets(mortar2, 1).length === 1,
    picked.map(u => u.flying));
}

/* ================= новые герои: данные, открытие, стоимость, откат ================= */
const HERO_IDS5 = ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets'];
{
  ok('герои: порядок ids', S.heroIds().join(',') === HERO_IDS5.join(','), S.heroIds());
  const U = Sky.Data.units;
  ok('герои: старых king/queen/prince нет в данных',
    !U.king && !U.queen && !U.prince);
  const spec = {
    strazh: { unlock: 1, dps: 45, hp: 650, sp: 15, as: 1.3, rg: 1.0, pr: 'none', tg: 'ground' },
    ohotnica: { unlock: 3, dps: 75, hp: 260, sp: 23, as: 0.85, rg: 6.0, pr: 'arrow', tg: 'ground' },
    iskrozhrets: { unlock: 5, dps: 52, hp: 420, sp: 17, as: 1.1, rg: 3.5, pr: 'fire', tg: 'ground' },
    klinok: { unlock: 7, dps: 70, hp: 520, sp: 25, as: 0.75, rg: 1.0, pr: 'none', tg: 'ground' },
    grozoderzhets: { unlock: 9, dps: 85, hp: 480, sp: 21, as: 0.95, rg: 5.5, pr: 'lightning', tg: 'both' }
  };
  for (const id of HERO_IDS5) {
    const h = U[id];
    const sp = spec[id];
    ok('герой ' + id + ': база и параметры',
      !!h && h.kind === 'hero' && h.unlockTH === sp.unlock &&
      h.levels[0].dps === sp.dps && h.levels[0].hp === sp.hp &&
      h.speed === sp.sp && h.attackSpeed === sp.as && h.range === sp.rg &&
      h.projectile === sp.pr && h.targets === sp.tg &&
      !!h.ability && !!h.passive,
      h && { l1: h.levels[0], unlock: h.unlockTH, speed: h.speed });
  }
  ok('герой grozoderzhets: летающий', U.grozoderzhets.flying === true);
  ok('герои: lvl10 DPS/HP по формулам',
    U.strazh.levels[9].dps === 86 && U.strazh.levels[9].hp === 1352 &&
    U.ohotnica.levels[9].dps === 136 && U.ohotnica.levels[9].hp === 424 &&
    U.iskrozhrets.levels[9].dps === 99 && U.iskrozhrets.levels[9].hp === 760 &&
    U.klinok.levels[9].dps === 139 && U.klinok.levels[9].hp === 894 &&
    U.grozoderzhets.levels[9].dps === 162 && U.grozoderzhets.levels[9].hp === 869,
    HERO_IDS5.map(id => [id, U[id].levels[9].dps, U[id].levels[9].hp]));

  // автооткрытие по Цитадели 1/3/5/7/9
  S.newGame();
  const g0 = S.game;
  const expectOpen = (th, n) => {
    S.th().level = th;
    S.syncHeroUnlocks();
    return HERO_IDS5.filter(id => S.heroLevel(id) === 1).length === n &&
      HERO_IDS5.every((id, i) => i < n ? S.heroLevel(id) === 1 : S.heroLevel(id) === 0);
  };
  ok('открытие героев: Цитадель 1 → только Страж',
    expectOpen(1, 1) && S.heroLevel('strazh') === 1 && S.heroLevel('ohotnica') === 0);
  ok('открытие героев: Цитадель 3 → +Эфирная охотница', expectOpen(3, 2));
  ok('открытие героев: Цитадель 5 → +Искрожрец', expectOpen(5, 3));
  ok('открытие героев: Цитадель 7 → +Клинок Зари', expectOpen(7, 4));
  ok('открытие героев: Цитадель 9 → +Грозодержец', expectOpen(9, 5));
  ok('открытие героев: на Цитадели 9 у Грозодержца 1 ур., у всех 5 открыто',
    S.heroIds().every(id => S.heroLevel(id) === 1));
  S.th().level = 10;
  S.syncHeroUnlocks();
  ok('макс. уровень героя = уровень Цитадели (th в данных)',
    HERO_IDS5.every(id => Sky.Data.units[id].levels.every((lv, i) =>
      lv.th === Math.max(Sky.Data.units[id].unlockTH, i + 1))));

  // стоимость (80% макс. эликсира целевой Цитадели, половина золотом и эфиром) и время ×2
  const EXPECT_COST = [0, 6800, 80000, 400000, 800000, 1600000, 3200000, 4800000, 6400000, 6800000];
  const EXPECT_TIME = [0, 900, 1800, 3600, 7200, 14400, 28800, 57600, 115200, 230400];
  let costOk = true, timeOk = true, dataOk = true, partsOk = true;
  for (const id of HERO_IDS5) {
    const h = Sky.Data.units[id];
    for (let lvl = 1; lvl <= 10; lvl++) {
      const half = Math.floor(EXPECT_COST[lvl - 1] / 2);
      if (S.heroUpgradeCost(lvl) !== EXPECT_COST[lvl - 1]) costOk = false;
      if (S.heroUpgradeTime(lvl) !== EXPECT_TIME[lvl - 1]) timeOk = false;
      const p = S.heroUpgradeCostParts(lvl);
      if (!p || p.total !== EXPECT_COST[lvl - 1] || p.gold !== half || p.elixir !== EXPECT_COST[lvl - 1] - half) partsOk = false;
      const ld = h.levels[lvl - 1];
      if (ld.cost !== EXPECT_COST[lvl - 1] || ld.time !== EXPECT_TIME[lvl - 1] ||
          ld.costGold !== half || ld.costElixir !== EXPECT_COST[lvl - 1] - half ||
          ld.currency !== 'gold+elixir' || ld.th !== Math.max(h.unlockTH, lvl)) dataOk = false;
    }
  }
  ok('стоимость героя: 80% макс. эликсира целевой Цитадели (2..10)', costOk);
  ok('стоимость героя: половина золотом и половина эфиром (1→2 = 3400 + 3400)', partsOk);
  ok('время героя: 15 мин × 2^(N−2), 9→10 = 230400 с', timeOk);
  ok('данные уровней героев: цена/время/gold+elixir/th совпадают', dataOk);

  // откат по уровням и шагам 0.10 / 0.12 / 0.15
  S.newGame();
  S.th().level = 10;
  S.syncHeroUnlocks();
  const CD_EXPECT = {
    strazh: [1800, 1980, 2160, 2340, 2520, 2700, 2880, 3060, 3240, 3420],
    ohotnica: [1800, 2016, 2232, 2448, 2664, 2880, 3096, 3312, 3528, 3744],
    iskrozhrets: [1800, 2070, 2340, 2610, 2880, 3150, 3420, 3690, 3960, 4230],
    klinok: [1800, 2016, 2232, 2448, 2664, 2880, 3096, 3312, 3528, 3744],
    grozoderzhets: [1800, 2070, 2340, 2610, 2880, 3150, 3420, 3690, 3960, 4230]
  };
  let cdOk = true;
  for (const id of HERO_IDS5) {
    for (let lvl = 1; lvl <= 10; lvl++) {
      S.game.heroes[id].level = lvl;
      if (S.heroAbilityCooldown(id) !== CD_EXPECT[id][lvl - 1]) cdOk = false;
    }
  }
  ok('откат способностей: 1800×(1+step×(L−1)) по шагам 10/12/15%', cdOk,
    HERO_IDS5.map(id => S.heroAbilityCooldown(id)));

  // TH1: Зал героев доступен и по средствам; апгрейд героя требует TH цели
  S.newGame();
  const g1 = S.game;
  ok('Зал героев: доступен на TH1, лимит 1, цена <= 2500 эфира',
    Sky.Data.buildings.heroes_hall.unlockTH === 1 &&
    S.limitOf('heroes_hall') === 1 &&
    S.unlocked('heroes_hall') === true &&
    S.buildCost('heroes_hall').cost <= S.capacity('elixir') &&
    S.buildCost('heroes_hall').cost === 1000,
    { limit: S.limitOf('heroes_hall'), cost: S.buildCost('heroes_hall'), cap: S.capacity('elixir') });
  const placeHall1 = S.place('heroes_hall', 0, 0, true);
  ok('Зал героев строится на TH1', placeHall1.ok, placeHall1);
  g1.resources.elixir = 1e7;
  const noTH = S.upgradeHero('strazh');
  ok('герой: переход 1→2 требует Цитадель 2', !noTH.ok && /Цитадель/.test(noTH.error || ''), noTH);
  ok('герой: helper стоимости 1→2 = 6800 (3400 золота + 3400 эфира) даже на TH1',
    S.heroUpgradeCost(2) === 6800 &&
    S.heroUpgradeCostParts(2).gold === 3400 && S.heroUpgradeCostParts(2).elixir === 3400);
}

{
  // особый тест: grozoderzhets на Цитадели 9, 1→2 стоит 3400 золота + 3400 эфира
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  S.th().level = 9;
  S.syncHeroUnlocks();
  g.resources.gold = 1e7;
  g.resources.elixir = 1e7;
  const hall = S.place('heroes_hall', 0, 0, true);
  ok('Зал героев на TH9 поставлен', hall.ok, hall);
  const beforeGold = S.amount('gold');
  const beforeElixir = S.amount('elixir');
  const up = S.upgradeHero('grozoderzhets');
  ok('grozoderzhets TH9: 1→2 стоит 3400 золота + 3400 эфира и 900 с',
    up.ok && beforeGold - S.amount('gold') === 3400 &&
    beforeElixir - S.amount('elixir') === 3400 &&
    S.amount('gold') === 1e7 - 3400 && S.amount('elixir') === 1e7 - 3400 &&
    up.job.seconds === 900 && g.heroes.grozoderzhets.upTo === 2 &&
    g.heroes.grozoderzhets.upTime === 900 * 1000,
    { up, spentGold: beforeGold - S.amount('gold'), spentElixir: beforeElixir - S.amount('elixir'),
      gold: S.amount('gold'), elixir: S.amount('elixir') });
  g.heroes.grozoderzhets.upgrading = false;
  g.heroes.grozoderzhets.upTo = 0;
  g.heroes.grozoderzhets.upEnd = 0;
  g.heroes.grozoderzhets.level = 9;
  const blockedMax = S.upgradeHero('grozoderzhets');
  ok('grozoderzhets: 9→10 на TH9 запрещено (макс = TH)',
    !blockedMax.ok && /Цитадель/.test(blockedMax.error || ''), blockedMax);
}

{
  // рейтинг обороны и сводка с 5 новыми героями
  S.newGame();
  const g = S.game;
  S.th().level = 9;
  S.syncHeroUnlocks();
  const bonus = S.heroDefenseBonus();
  ok('защита: 5 героев 1 ур. дают бонус 5×(4+1)=25',
    bonus === 25 && S.heroDefenseBonus() === bonus, bonus);
  ok('защита: рейтинг и сводка учитывают 5 героев',
    S.defenseSummary().heroes === 5 && S.defenseSummary().heroBonus === bonus &&
    S.defenseRating() >= bonus, S.defenseSummary());
  g.heroes.strazh.level = 5;
  ok('защита: бонус растёт с уровнем (4+уровень)',
    S.heroDefenseBonus() === (4 + 5) + 4 * 5, S.heroDefenseBonus());
}

{
  // постоянный откат способности + восстановление погибших вместе с откатом
  S.newGame();
  const g = S.game;
  S.th().level = 5;
  S.syncHeroUnlocks();
  const cdStrazh = S.heroAbilityCooldown('strazh');
  const used = S.markHeroAbilityUsed('strazh');
  ok('откат: markHeroAbilityUsed ставит abilityReadyAt и блокирует способность',
    used.ok && S.heroAbilityReadyAt('strazh') > Date.now() &&
    S.heroAbilityCooldownLeft('strazh') > cdStrazh - 5 &&
    S.heroAbilityCooldownLeft('strazh') <= cdStrazh &&
    !S.heroCanUseAbility('strazh'), { used, cd: S.heroAbilityCooldownLeft('strazh') });
  ok('выживший герой доступен в бою даже при откате способности',
    S.canBattleHero('strazh') === true);

  const readyBefore = g.heroes.strazh.abilityReadyAt;
  S.restHeroes(['strazh']);
  ok('гибель при уже идущем откате: восстановление = конец отката',
    g.heroes.strazh.recoverUntil === readyBefore &&
    !S.canBattleHero('strazh') && S.heroIsResting('strazh') &&
    S.heroRestLeft('strazh') > 0, g.heroes.strazh);

  const died = S.heroDied('ohotnica');
  const hO = g.heroes.ohotnica;
  ok('гибель без отката: запускает откат с now и recoverUntil = abilityReadyAt',
    !!died && hO.abilityReadyAt > Date.now() &&
    hO.recoverUntil === hO.abilityReadyAt &&
    Math.abs(S.heroAbilityCooldownLeft('ohotnica') - S.heroRestLeft('ohotnica')) < 0.01 &&
    !S.canBattleHero('ohotnica'),
    { died, h: hO, cd: S.heroAbilityCooldownLeft('ohotnica'), rest: S.heroRestLeft('ohotnica') });

  // когда таймер вышел — герой восстановлен и способность готова одновременно
  hO.abilityReadyAt = Date.now() - 1;
  hO.recoverUntil = Date.now() - 1;
  ok('после таймера герой восстановлен и способность готова',
    S.canBattleHero('ohotnica') && S.heroCanUseAbility('ohotnica') &&
    S.heroRestLeft('ohotnica') === 0 && S.heroAbilityCooldownLeft('ohotnica') === 0);
}

{
  // миграция старых сейвов: king/queen/prince удаляются, новые по TH
  S.newGame();
  S.game.buildings.find(b => b.type === 'citadel').level = 5;
  S.game.heroes = { king: { level: 2 }, queen: { level: 1 }, prince: { level: 3 } };
  store[Sky.Config.SAVE_KEY] = JSON.stringify(S.game);
  S.game = null;
  S.load();
  const h = S.game.heroes;
  ok('миграция: старые герои удалены, новые открыты по Цитадели 5',
    !h.king && !h.queen && !h.prince &&
    h.strazh.level === 1 && h.ohotnica.level === 1 && h.iskrozhrets.level === 1 &&
    h.klinok.level === 0 && h.grozoderzhets.level === 0,
    Object.keys(h));
  ok('миграция: поля отката/восстановления нормализованы',
    HERO_IDS5.every(id => typeof h[id].abilityReadyAt === 'number' &&
      typeof h[id].recoverUntil === 'number' && h[id].abilityReadyAt >= 0 && h[id].recoverUntil >= 0));
  // идемпотентность: уровень, прокачанный после миграции, не сбрасывается
  h.strazh.level = 2;
  store[Sky.Config.SAVE_KEY] = JSON.stringify(S.game);
  S.game = null;
  S.load();
  ok('миграция идемпотентна: прокачанный уровень сохраняется',
    S.game.heroes.strazh.level === 2 && S.game.heroes.ohotnica.level === 1 &&
    !S.game.heroes.king);
}

{
  // способности и пассивки в бою
  const BT = Sky.Battle && Sky.Battle._test;
  const st = Sky.Battle.state;
  const makeEnemy = () => ({
    th: 9, seed: 11, size: Sky.Config.GRID,
    buildings: [
      { type: 'citadel', level: 1, x: 18, y: 18 },
      { type: 'yadrostrel', level: 5, x: 12, y: 12 },
      { type: 'arbalest_tower', level: 5, x: 15, y: 12 },
      { type: 'rock_thrower', level: 5, x: 12, y: 15 },
      { type: 'charodey_tower', level: 5, x: 15, y: 15 }
    ],
    walls: [], traps: [], loot: { gold: 0, elixir: 0, dark: 0 }
  });
  const mkHero = (id, x, y, extra) => Object.assign({
    id, x, y, dead: false, hp: 1000, maxHp: 1000, dps: 150,
    attackSpeed: 1, range: 1, speed: 1, flying: false, target: null,
    def: Sky.Data.units[id] || { id, kind: 'troop', housing: 1 }
  }, extra || {});
  const prep = () => {
    if (!S.game) S.newGame();
    S.th().level = 10;
    S.syncHeroUnlocks();
    for (const id of HERO_IDS5) {
      const h = S.game.heroes[id];
      h.level = Math.max(1, h.level || 1);
      h.abilityReadyAt = 0;
      h.recoverUntil = 0;
      h.restUntil = 0;
      h.upgrading = false;
    }
    BT.resetCombat(makeEnemy());
    st.clock = 0;
    st.heroSet = {};
    st.heroUsed = {};
    for (const id of HERO_IDS5) { st.heroSet[id] = true; st.heroUsed[id] = true; }
  };

  // Страж: Каменная плоть и Несокрушимый бастион
  prep();
  {
    const tank = mkHero('strazh', 10, 10, { hp: 1000, maxHp: 1000 });
    BT.damageUnit(tank, 100, 'defense');
    ok('Страж: Каменная плоть −20% от башен/пушек',
      tank.hp === 920 && tank.maxHp === 1000, tank.hp);
    BT.damageUnit(tank, 100, 'trap');
    ok('Страж: ловушки наносят полный урон', tank.hp === 820, tank.hp);
    BT.damageUnit(tank, 100, 'unit');
    ok('Страж: прочий урон не режется', tank.hp === 720, tank.hp);
  }
  prep();
  {
    const hero = mkHero('strazh', 13.5, 13.5, { maxHp: 1000, hp: 1000 });
    const ally = mkHero('knight', 14, 13.5);
    const far = mkHero('knight', 35, 35);
    st.units = [hero, ally, far];
    // одна оборона рядом, одна далеко
    st.defenses.forEach((d, i) => {
      if (i === 0) { d.cx = 13.5; d.cy = 13.5; }
      else { d.cx = 35; d.cy = 35; }
    });
    const bast = BT.activateHeroAbility('strazh');
    BT.updateHeroAbilities(0.1);
    ok('Страж: бастион даёт щит 35% макс. HP',
      bast.ok && Math.abs(hero.shield - 350) < 0.01, { ok: bast.ok, shield: hero.shield });
    ok('Страж: союзники в радиусе 6 получают +20% урона',
      BT.bastionMult(ally) === 1.2 && BT.bastionMult(far) === 1,
      { ally: ally.bastionFactor, far: far.bastionFactor });
    ok('Страж: наземные башни в радиусе 6 переключаются на героя',
      BT.forcedHeroTarget(st.defenses[0]) === hero &&
      BT.forcedHeroTarget(st.defenses[1]) === null,
      { near: !!BT.forcedHeroTarget(st.defenses[0]), far: !!BT.forcedHeroTarget(st.defenses[1]) });
    BT.damageUnit(hero, 100, 'defense');
    ok('Страж: щит поглощает урон (с учётом −20%)',
      hero.hp === 1000 && Math.abs(hero.shield - 270) < 0.01, { hp: hero.hp, shield: hero.shield });
    const again = BT.activateHeroAbility('strazh');
    ok('Страж: одна активация за бой + постоянный откат',
      again.ok === false && /использована|перезаряжается/.test(again.error || '') &&
      S.heroAbilityCooldownLeft('strazh') > 1700, { again, cd: S.heroAbilityCooldownLeft('strazh') });
  }

  // Охотница: Точный выстрел и Соколиный залп
  prep();
  {
    const hero = mkHero('ohotnica', 5, 5, { dps: 100, attackSpeed: 1, range: 0.5 });
    const b = st.buildings[0];
    b.hp = 1e9; b.maxHp = 1e9; b.destroyed = false;
    hero.target = b;
    const dmgs = [];
    for (let i = 0; i < 4; i++) {
      st.projectiles = [];
      hero.atkCd = 0;
      BT.unitAttack(hero, b);
      const p = st.projectiles[st.projectiles.length - 1];
      dmgs.push(p ? p.dmg : 0);
    }
    ok('Охотница: каждый 4-й выстрел — гарантированный крит ×2.2',
      Math.abs(dmgs[0] - 100) < 0.01 && Math.abs(dmgs[3] - 220) < 0.01 &&
      Math.abs(dmgs[1] - 100) < 0.01, dmgs);
  }
  prep();
  {
    const hero = mkHero('ohotnica', 13.5, 13.5, { dps: 150 });
    st.units = [hero];
    const list = st.defenses.slice(0, 4);
    list.forEach((d, i) => {
      d.cx = 13.5 + i * 0.5; d.cy = 13.5;
      d.hp = d.maxHp = 100000 - i * 1000;
    });
    const main = list[0];
    const volley = BT.activateHeroAbility('ohotnica');
    ok('Охотница: Соколиный залп бьёт до 5 целей по 200% DPS',
      volley.ok && Math.abs((main.maxHp - main.hp) - 600) < 0.01 &&
      list.slice(1).every(d => Math.abs((d.maxHp - d.hp) - 300) < 0.01),
      { ok: volley.ok, main: main.maxHp - main.hp, others: list.slice(1).map(d => d.maxHp - d.hp) });
  }

  // Искрожрец: Жар и Пламенное дыхание
  prep();
  {
    const hero = mkHero('iskrozhrets', 13.5, 13.5, { dps: 100, attackSpeed: 1, range: 0.5 });
    const d = st.defenses[0];
    d.hp = 100000; d.maxHp = 100000; d.destroyed = false;
    hero.target = d;
    hero.atkCd = 0;
    BT.unitAttack(hero, d);
    ok('Искрожрец: Жар поджигает цель на 3 с на 35% DPS/сек',
      d.heroBurnUntil > st.clock && Math.abs(d.heroBurnDps - 35) < 0.01,
      { until: d.heroBurnUntil, dps: d.heroBurnDps });
    const hp0 = d.hp;
    BT.updateHeroBurns(1);
    ok('Искрожрец: поджог наносит 35% DPS в секунду',
      Math.abs((hp0 - d.hp) - 35) < 0.2, hp0 - d.hp);
    st.clock = 0.5;
    hero.atkCd = 0;
    const burnBefore = d.heroBurnDps;
    BT.unitAttack(hero, d);
    ok('Искрожрец: поджог обновляется и не стакается',
      d.heroBurnDps === burnBefore && d.heroBurnUntil === st.clock + 3,
      { dps: d.heroBurnDps, until: d.heroBurnUntil });
  }
  prep();
  {
    const hero = mkHero('iskrozhrets', 13.5, 13.5, { dps: 150 });
    st.units = [hero];
    const list = st.defenses.slice(0, 3);
    list.forEach((d, i) => {
      d.cx = 13.5 + i * 0.4; d.cy = 13.5;
      d.hp = 100000; d.maxHp = 100000;
    });
    const breath = BT.activateHeroAbility('iskrozhrets');
    BT.updateHeroAbilities(1);
    ok('Искрожрец: Пламенное дыхание — 260% DPS/сек зоне и поджог',
      breath.ok && list.every(d => Math.abs((100000 - d.hp) - (390 + 52.5)) < 0.01 &&
        d.heroBurnUntil > st.clock && Math.abs(d.heroBurnDps - 52.5) < 0.01),
      { ok: breath.ok, hp: list.map(d => 100000 - d.hp), burn: list.map(d => d.heroBurnDps) });
  }

  // Клинок Зари: Жажда боя и Солнечный разрез
  prep();
  {
    const u = mkHero('klinok', 10, 10, { maxHp: 1000, hp: 1000 });
    const cdAt = (hp) => { u.hp = hp; return BT.attackCooldownFor(u, 1); };
    const full = cdAt(1000), p75 = cdAt(750), p50 = cdAt(500), p25 = cdAt(250), p10 = cdAt(100);
    ok('Клинок: Жажда боя +6% скорости атаки за 25% потерянного HP (макс +18%)',
      Math.abs(full - 1) < 1e-6 && Math.abs(p75 - 1 / 1.06) < 1e-6 &&
      Math.abs(p50 - 1 / 1.12) < 1e-6 && Math.abs(p25 - 1 / 1.18) < 1e-6 &&
      Math.abs(p10 - 1 / 1.18) < 1e-6, { full, p75, p50, p25, p10 });
  }
  prep();
  {
    const hero = mkHero('klinok', 13.5, 13.5, { dps: 150, hp: 500, maxHp: 1000 });
    st.units = [hero];
    const d = st.defenses[0];
    d.cx = 13.5; d.cy = 13.5; d.hp = 100000; d.maxHp = 100000;
    st.defenses.slice(1).forEach(x => { x.cx = 40; x.cy = 40; });
    const slash = BT.activateHeroAbility('klinok');
    BT.updateHeroAbilities(1);
    const fx = st.heroFx.find(f => f.kind === 'sun_slash');
    ok('Клинок: Солнечный разрез — 240% DPS/сек по обороне вокруг',
      slash.ok && Math.abs((100000 - d.hp) - 360) < 0.01,
      { ok: slash.ok, dmg: 100000 - d.hp });
    ok('Клинок: лечение 25% нанесённого урона',
      Math.abs(hero.hp - 590) < 0.01, hero.hp);
    ok('Клинок: потолок лечения 30% макс. HP за активацию',
      !!fx && Math.abs(fx.healCap - 300) < 0.01, fx && fx.healCap);
    if (fx) {
      fx.healed = 299;
      hero.hp = 100;
      BT.updateHeroAbilities(1);
      ok('Клинок: лечение не превышает оставшийся потолок',
        Math.abs(hero.hp - 101) < 0.01, { hp: hero.hp, healed: fx.healed });
    }
  }

  // Грозодержец: Цепная молния и Гроза
  prep();
  {
    const hero = mkHero('grozoderzhets', 10, 10, { dps: 100, attackSpeed: 1, range: 0.5, flying: true });
    st.units = [hero];
    const d0 = st.defenses[0], d1 = st.defenses[1], d2 = st.defenses[2];
    d0.cx = 10; d0.cy = 10; d0.hp = 100000; d0.maxHp = 100000;
    d1.cx = 11; d1.cy = 10; d1.hp = 100000; d1.maxHp = 100000;
    d2.cx = 12; d2.cy = 10; d2.hp = 100000; d2.maxHp = 100000;
    hero.target = d0;
    hero.atkCd = 0;
    BT.unitAttack(hero, d0);
    ok('Грозодержец: Цепная молния перескакивает на 2 обороны (45% и 25%)',
      Math.abs((100000 - d1.hp) - 45) < 0.01 &&
      Math.abs((100000 - d2.hp) - 25) < 0.01,
      { d1: 100000 - d1.hp, d2: 100000 - d2.hp });
  }
  prep();
  {
    const hero = mkHero('grozoderzhets', 13.5, 13.5, { dps: 150, flying: true });
    st.units = [hero];
    const list = st.defenses.slice(0, 2);
    const main = list[0], near = list[1];
    main.cx = 13.5; main.cy = 13.5; main.hp = 100000; main.maxHp = 100000;
    near.cx = 14.5; near.cy = 13.5; near.hp = 100000; near.maxHp = 100000;
    st.defenses.slice(2).forEach(d => { d.cx = 40; d.cy = 40; });
    const storm = BT.activateHeroAbility('grozoderzhets');
    const fx = st.heroFx.find(f => f.kind === 'storm');
    BT.updateHeroAbilities(0);
    ok('Грозодержец: Гроза — первый разряд 90% DPS основной, 45% соседям',
      storm.ok && Math.abs((100000 - main.hp) - 135) < 0.01 &&
      Math.abs((100000 - near.hp) - 67.5) < 0.01,
      { ok: storm.ok, main: 100000 - main.hp, near: 100000 - near.hp });
    for (let i = 0; i < 7; i++) {
      st.clock += 0.75;
      BT.updateHeroAbilities(0);
    }
    const mainLoss = 100000 - main.hp, nearLoss = 100000 - near.hp;
    ok('Грозодержец: Гроза — 8 разрядов с интервалом 0.75 с',
      !!fx && fx.strikesLeft === 0 && fx.strikesDone === 8 &&
      Math.abs((mainLoss + nearLoss) - (135 + 67.5) * 8) < 0.05 &&
      mainLoss >= 67.5 * 8 - 0.05 && nearLoss >= 67.5 * 8 - 0.05,
      fx && { left: fx.strikesLeft, done: fx.strikesDone, main: mainLoss, near: nearLoss });
  }

  // Откат в бою, выжившие без отдыха, погибшие восстанавливаются с откатом
  prep();
  {
    const strazh = mkHero('strazh', 13.5, 13.5, { maxHp: 1000, hp: 1000 });
    const ohot = mkHero('ohotnica', 12.5, 13.5);
    const klin = mkHero('klinok', 12, 13.5);
    st.units = [strazh, ohot, klin];
    BT.activateHeroAbility('strazh');
    S.markHeroAbilityUsed('ohotnica');
    BT.killUnit(klin);
    BT.killUnit(strazh);
    BT.finish('win');
    const hs = S.game.heroes.strazh, hk = S.game.heroes.klinok, ho = S.game.heroes.ohotnica;
    ok('смерть в бою: использованный откат сохраняется, восстановление = откату',
      hs.recoverUntil > 0 && hs.recoverUntil === hs.abilityReadyAt &&
      !S.canBattleHero('strazh'), { h: hs });
    ok('смерть в бою: без отката он запускается с now, восстановление = ему',
      hk.recoverUntil > 0 && hk.recoverUntil === hk.abilityReadyAt &&
      Math.abs(S.heroAbilityCooldownLeft('klinok') - 1800) < 10 &&
      !S.canBattleHero('klinok'), { h: hk, cd: S.heroAbilityCooldownLeft('klinok') });
    ok('выживший герой не уходит на отдых даже при откате способности',
      ho.recoverUntil === 0 && S.canBattleHero('ohotnica') === true &&
      S.heroAbilityCooldownLeft('ohotnica') > 1700, { h: ho, cd: S.heroAbilityCooldownLeft('ohotnica') });
  }
  prep();
  {
    // новый бой: способность на откате недоступна, но герой воюет
    S.markHeroAbilityUsed('strazh');
    BT.resetCombat(makeEnemy());
    st.heroSet = { strazh: true };
    st.heroUsed = { strazh: true };
    const hero = mkHero('strazh', 13.5, 13.5, { maxHp: 1000, hp: 1000 });
    st.units = [hero];
    const blocked = BT.activateHeroAbility('strazh');
    ok('постоянный откат: в новом бою способность недоступна с таймером',
      blocked.ok === false && /перезаряжается/.test(blocked.error || '') &&
      blocked.cooldownLeft > 1700, blocked);
    const d = st.defenses[0];
    d.cx = 13.5; d.cy = 13.5; d.hp = 100000; d.maxHp = 100000;
    hero.target = d; hero.atkCd = 0;
    BT.unitAttack(hero, d);
    ok('постоянный откат: герой продолжает воевать обычными атаками',
      d.hp < 100000, d.hp);
    S.game.heroes.strazh.abilityReadyAt = 0;
    BT.resetCombat(makeEnemy());
    st.heroSet = { strazh: true };
    st.heroUsed = { strazh: true };
    st.units = [mkHero('strazh', 13.5, 13.5, { maxHp: 1000, hp: 1000 })];
    const ready = BT.activateHeroAbility('strazh');
    ok('после окончания отката способность снова доступна', ready.ok === true, ready);
  }
}

{
  // тёмные исследования платятся мраком, обычные — эфиром
  S.newGame();
  const g = S.game;
  S.th().level = 10;
  g.resources.dark = 1e6;
  g.resources.elixir = 1e6;
  g.buildings.push({
    uid: g.nextUid++, type: 'troop_workshop', x: 2, y: 2, level: 5,
    upTo: null, upEnd: null, lastCollect: Date.now(), stored: 0
  });
  g.research.levels.bes = 1;
  g.research.levels.knight = 1;
  const darkIds = ['bes', 'kavaleriya', 'stone_guard', 'zaklinatelnitsa', 'flame_hound', 'frost_guard'];
  ok('тёмная валюта: тёмные войска качаются за мрак, обычные — за эфир',
    darkIds.every(id => S.researchCurrency(id) === 'dark') &&
    S.researchCurrency('knight') === 'elixir' &&
    S.researchCurrency('sky_serpent') === 'elixir',
    darkIds.map(id => [id, S.researchCurrency(id)]));

  const darkBefore = S.amount('dark');
  const elixirBefore = S.amount('elixir');
  const darkStart = S.researchStart('bes');
  const darkAfter = S.amount('dark');
  const elixirAfterDark = S.amount('elixir');

  g.research.job = null;
  const elixir2 = S.amount('elixir');
  const normalStart = S.researchStart('knight');
  ok('тёмное исследование списывает мрак, а обычное остаётся на эфире',
    darkStart.ok && darkAfter < darkBefore && elixirAfterDark === elixirBefore &&
    normalStart.ok && S.amount('elixir') < elixir2,
    { darkStart, dark: darkAfter, normalStart, elixir: S.amount('elixir') });
}

/* ================= ПвП: лиги по кубкам ================= */
{
  const L = Sky.Leagues;
  ok('лиги: пять уровней с нашими названиями',
    L.list.length === 5 && L.current(0).name === 'Лига Бриза' &&
    L.current(400).name === 'Лига Ветров' && L.current(1000).name === 'Лига Гроз' &&
    L.current(1800).name === 'Небесная лига' && L.current(3000).name === 'Легенды небес',
    L.list.map(l => l.name + ':' + l.min));

  ok('лиги: границы кубков не съезжают',
    L.current(399).id === 'meadows' && L.current(400).id === 'cliffs' &&
    L.current(999).id === 'cliffs' && L.current(1000).id === 'storms' &&
    L.current(1799).id === 'storms' && L.current(1800).id === 'sky' &&
    L.current(2999).id === 'sky' && L.current(3000).id === 'legend' &&
    L.current(100000).id === 'legend',
    { a: L.current(399).id, b: L.current(400).id, c: L.current(2999).id, d: L.current(3000).id });

  const p = L.progress(200);
  ok('лиги: прогресс до следующей лиги', p.league.id === 'meadows' && p.next.id === 'cliffs' &&
    p.left === 200 && p.pct === 50 && p.max === false, p);
  const pmax = L.progress(3500);
  ok('лиги: у высшей лиги прогресс 100 %', pmax.max === true && pmax.pct === 100 &&
    pmax.next === null, pmax);
  ok('лиги: отрицательные и NaN считаются нулём',
    L.current(-50).id === 'meadows' && L.current(NaN).id === 'meadows' &&
    L.index(undefined) === 0);
}

/* ================= щит после неудачной атаки ================= */
{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  raiseTH(2);
  const now = 2000000000000;
  ok('щит: новый сейв без щита',
    g.shieldUntil === 0 && S.shieldLeft(now) === 0 && S.hasShield(now) === false,
    { until: g.shieldUntil });

  const until = S.grantShield(4, now);
  ok('щит: выдан ровно на 4 часа',
    until === now + 4 * 3600 * 1000 && S.shieldLeft(now) === 4 * 3600 * 1000 &&
    S.hasShield(now) === true, { until, left: S.shieldLeft(now) });

  const trophiesBefore = g.trophies;
  const blocked = S.checkRaids({ now: now + 1000, force: true, count: 3, seed: 5 });
  ok('щит: блокирует новые бури даже при force',
    blocked.generated === 0 && blocked.blocked === true &&
    blocked.shieldLeft > 0 && g.defenseLog.length === 0,
    { res: blocked, log: g.defenseLog.length });
  ok('щит: кубки за бури не отбираются', g.trophies === trophiesBefore, g.trophies);

  const extended = S.grantShield(1, now + 1000);
  ok('щит: повторная выдача не сокращает срок', extended === until, { extended, until });

  const after = S.checkRaids({ now: until + 1, force: true, count: 1, seed: 5 });
  ok('щит: после истечения бури снова приходят',
    S.shieldLeft(until + 1) === 0 && after.generated === 1 && after.blocked !== true,
    { res: after, left: S.shieldLeft(until + 1) });
}

{
  // Реальный разгром базы (3★) даёт щит — атаки не идут стеной.
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  const thB = g.buildings.find(b => b.type === 'citadel');
  thB.level = 10;
  g.buildings = [thB];
  g.lastRaid = 1000000;
  g.defenseLog = [];
  g.raidSeq = 0;
  g.shieldUntil = 0;
  const now = 1000000 + 8 * 3600 * 1000 + 1;
  const raid = S.recordDefense({
    at: now, stars: 3, rating: 20, power: 90,
    lossPct: 0.05, loss: { gold: 0, elixir: 0, dark: 0 }, seed: 123
  });
  ok('щит: реальный разгром базы на 3★ даёт 4 часа щита',
    !!raid && raid.real === true && raid.stars === 3 && raid.shield === 4 &&
    S.shieldLeft(now) > 0 && g.defenseLog.length === 1,
    { raid, left: S.shieldLeft(now) });
}

{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  g.trophies = 100;
  const fail = { stars: 0, percent: 21, trophies: -8, th: 5, loot: { gold: 40, elixir: 0, dark: 0 } };
  S.applyBattleResult(fail);
  const left = S.shieldLeft();
  // L7: щит атакующему не выдаётся — только защитнику за 3★ (recordDefense).
  ok('щит: ПвП с 0 звёзд НЕ выдаёт щит атакующему',
    left === 0 && !fail.shieldUntil, { left, until: fail.shieldUntil });
  const entry = g.attackLog[0];
  const windGold = Math.round(40 * S.windLootMult());
  ok('журнал: запись ПвП хранит звёзды, %, лут, кубки, дату',
    !!entry && entry.type === 'pvp' && entry.stars === 0 && entry.percent === 21 &&
    entry.trophies === -8 && entry.loot.gold === windGold && typeof entry.at === 'number',
    entry);

  g.shieldUntil = 0;
  S.applyBattleResult({ stars: 2, percent: 70, trophies: 25, th: 5, loot: { gold: 10, elixir: 10, dark: 0 } });
  ok('щит: победа щит не выдаёт', S.shieldLeft() === 0, g.shieldUntil);

  g.shieldUntil = 0;
  S.applyBattleResult({ stars: 0, percent: 9, trophies: 0, th: 3, loot: { gold: 0, elixir: 0, dark: 0 } });
  ok('щит: ПвЕ с 0 звёзд щит не выдаёт', S.shieldLeft() === 0, g.shieldUntil);
  ok('журнал: ПвЕ помечается отдельно', g.attackLog[0].type === 'pve', g.attackLog[0]);
}

/* ================= «Следующая база»: seed, TH, лимит ================= */
{
  Sky.Pvp.resetRotation(1000000);
  const seeds = {};
  let thOk = true;
  let liveOk = true;
  let allOk = true;
  for (let i = 0; i < 5; i++) {
    const r = Sky.Pvp.next({ th: 5, trophies: 120, seed: 12345, now: 1000000 + i });
    if (!r.ok) { allOk = false; break; }
    seeds[r.entry.seed] = (seeds[r.entry.seed] || 0) + 1;
    if (r.entry.th < 4 || r.entry.th > 6) thOk = false;
    if (!(r.entry.defenses >= 1 && r.entry.buildings >= 5 &&
      r.entry.loot && typeof r.entry.loot.gold === 'number')) liveOk = false;
  }
  ok('следующая: каждый раз новый seed', allOk && Object.keys(seeds).length === 5, seeds);
  ok('следующая: TH остаётся в полосе ±1 и база живая', thOk && liveOk);

  Sky.Pvp.resetRotation(2000000);
  let last = null;
  for (let i = 0; i < Sky.Pvp.ROTATE_LIMIT + 3; i++) {
    last = Sky.Pvp.next({ th: 5, trophies: 120, now: 2000000 + i });
  }
  ok('следующая: лимит прокруток 10–20 и тост «Позже»',
    Sky.Pvp.ROTATE_LIMIT >= 10 && Sky.Pvp.ROTATE_LIMIT <= 20 &&
    last.ok === false && last.reason === 'limit' && last.left === 0,
    { limit: Sky.Pvp.ROTATE_LIMIT, last });

  const sameWindow = Sky.Pvp.next({ th: 5, trophies: 120, now: 2000000 + 100 });
  ok('следующая: после лимита прокрутка не выдаётся', sameWindow.ok === false, sameWindow);
  Sky.Pvp.resetRotation(2000100);
  const fresh = Sky.Pvp.next({ th: 5, trophies: 120, now: 2000200 });
  ok('следующая: сброс открывает новую серию', fresh.ok === true && fresh.left === 19, fresh && fresh.left);
}

{
  // разведка использует тот же генератор, что и бой: сводка совпадает
  const entry = Sky.Pvp.candidate({ th: 6, trophies: 500, seed: 777 });
  const raw = Sky.EnemyBase.generate(entry.th, entry.seed);
  const sum = Sky.EnemyBase.summary(raw);
  ok('разведка: сводка берётся из генератора базы',
    entry.defenses === sum.defenses && entry.walls === sum.walls &&
    entry.traps === sum.traps && entry.buildings === sum.buildings,
    { candidate: { d: entry.defenses, w: entry.walls, t: entry.traps },
      summary: { d: sum.defenses, w: sum.walls, t: sum.traps } });
  ok('разведка: лига соперника по его кубкам',
    entry.league && entry.league.id === Sky.Leagues.current(entry.oppTrophies).id,
    { opp: entry.oppTrophies, league: entry.league && entry.league.id });
}

/* ================= журнал боёв: лимит записей ================= */
{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  for (let i = 0; i < 35; i++) {
    S.applyBattleResult({
      stars: i % 2 ? 2 : 0, percent: 40 + i, trophies: i % 2 ? 20 : -6,
      th: 5, loot: { gold: 100, elixir: 50, dark: 0 }
    });
  }
  ok('журнал: хранит максимум 30 боёв', g.attackLog.length === 30, g.attackLog.length);
  ok('журнал: сверху самые свежие', g.attackLog[0].at >= g.attackLog[29].at,
    { first: g.attackLog[0].at, last: g.attackLog[29].at });
  ok('журнал: итоги, без записи юнитов',
    g.attackLog.every(e => e.type && e.loot && typeof e.percent === 'number' &&
      !e.units && !e.replay), g.attackLog[0]);
}

{
  // миграция: старый сейв без shieldUntil и без типа в журнале
  S.newGame();
  const old = JSON.parse(JSON.stringify(S.game));
  delete old.shieldUntil;
  old.attackLog = [{ at: 1, stars: 2, percent: 50, trophies: 12, th: 4 }];
  store[Sky.Config.SAVE_KEY] = JSON.stringify(old);
  S.game = null;
  S.load();
  const g = S.game;
  ok('миграция: щит и старый журнал боёв обновляются',
    g.shieldUntil === 0 && g.attackLog.length === 1 &&
    g.attackLog[0].type === 'pvp' && g.attackLog[0].loot &&
    g.attackLog[0].loot.gold === 0,
    { shieldUntil: g.shieldUntil, entry: g.attackLog[0] });
}

/* ================= зависимости Тренировочного двора, Логова и Котлов ================= */
{
  const B = Sky.Data.buildings;
  const thData = Sky.Data.townHall.levels;
  function maxAt(type, th) {
    const d = B[type];
    if (!d) return 0;
    let best = 0;
    for (const l of d.levels || []) {
      if ((l.th || 1) <= th && (l.lvl || 0) > best) best = l.lvl;
    }
    return best;
  }

  const expectedLevels = {
    training_yard: [2, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    lair: [0, 0, 0, 0, 0, 0, 2, 4, 6, 7],
    spell_cauldron: [0, 0, 0, 0, 1, 2, 3, 3, 4, 5],
    dark_cauldron: [0, 0, 0, 0, 0, 0, 0, 2, 4, 5]
  };
  const badLevels = [];
  for (const type in expectedLevels) {
    for (let th = 1; th <= 10; th++) {
      const got = maxAt(type, th);
      if (got !== expectedLevels[type][th - 1]) {
        badLevels.push(type + ' TH' + th + ': ' + got + '≠' + expectedLevels[type][th - 1]);
      }
    }
  }
  ok('Зависимости: максимум дворов/котлов/логова совпадает с таблицей TH1-10',
    !badLevels.length, badLevels);

  const expectedCounts = {
    training_yard: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    lair: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1],
    spell_cauldron: [0, 0, 0, 0, 1, 1, 1, 1, 1, 1],
    dark_cauldron: [0, 0, 0, 0, 0, 0, 0, 1, 1, 1]
  };
  const badCounts = [];
  for (const type in expectedCounts) {
    for (let th = 1; th <= 10; th++) {
      const lim = (thData[th - 1].limits && thData[th - 1].limits[type]) || 0;
      if (lim !== expectedCounts[type][th - 1]) {
        badCounts.push(type + ' TH' + th + ': ' + lim + '≠' + expectedCounts[type][th - 1]);
      }
    }
  }
  ok('Зависимости: количество дворов/котлов/логова совпадает с таблицей',
    !badCounts.length, badCounts);

  const expectedUnlock = {
    knight: 1, arbalest: 2, velikan: 3, skripun: 4, gromoboy: 5, dirizhablik: 6,
    charoplet: 7, tselitel: 8, sky_serpent: 9, lancer: 10, young_serpent: 11, zemlekop: 12,
    bes: 1, kavaleriya: 2, vihrevaya: 3, stone_guard: 4, zaklinatelnitsa: 5, flame_hound: 6,
    valunshchik: 7, frost_guard: 8
  };
  const badUnlock = [];
  const badReach = [];
  for (const id in expectedUnlock) {
    const u = Sky.Data.units[id];
    if (!u) { badUnlock.push(id + ': нет данных'); continue; }
    if (u.unlockBarracks !== expectedUnlock[id]) {
      badUnlock.push(id + ': ' + u.unlockBarracks + '≠' + expectedUnlock[id]);
    }
    const dark = !!(u.levels && u.levels[0] && u.levels[0].currency === 'dark');
    const type = dark ? 'lair' : 'training_yard';
    const need = S.training_yardNeedFor(id);
    const max = maxAt(type, u.unlockTH || 1);
    if (need > max) {
      badReach.push(id + ': нужен ' + type + ' ' + need + ', максимум на TH' + u.unlockTH + ' = ' + max);
    }
  }
  ok('Зависимости: каждое войско открывается на своём уровне двора/логова',
    !badUnlock.length, badUnlock);
  ok('Зависимости: все войска достижимы на своём TH', !badReach.length, badReach);

  // Апгрейд двора должен реально открывать новый вид войск.
  S.newGame();
  S.game.resources.elixir = 1e6;
  const bar2 = S.game.buildings.find(b => b.type === 'training_yard');
  bar2.level = 1;
  bar2.upTo = null; bar2.upEnd = null; bar2.upTime = 0;
  const arbalestBefore = S.canTrain('arbalest', 1);
  const bar2Up = S.upgrade(bar2.uid);
  if (bar2Up.ok) {
    bar2.upEnd = Date.now() - 1;
    S.tick(true);
  }
  const arbalestAfter = S.canTrain('arbalest', 1);
  ok('Зависимости: апгрейд двора открывает Арбалетчика',
    !arbalestBefore && bar2Up.ok && S.training_yardLevel() === 2 && arbalestAfter,
    { arbalestBefore, bar2Up, level: S.training_yardLevel(), arbalestAfter });

  // Апгрейд на максимуме текущей Цитадели должен прямо говорить, какая
  // Цитадель нужна, а не показывать «максимум».
  S.newGame();
  const bar = S.game.buildings.find(b => b.type === 'training_yard');
  bar.level = 3; bar.upTo = null; bar.upEnd = null; bar.upTime = 0;
  const barUp = S.upgrade(bar.uid);
  ok('Зависимости: двор 3 на TH1 требует Цитадель 2',
    !barUp.ok && /Цитадель 2/.test(barUp.error || ''), barUp);

  S.newGame();
  raiseTH(7);
  const dbSpot = S.nearestFreeSpot('lair', 20, 20);
  const db = S.place('lair', dbSpot.x, dbSpot.y, true);
  if (db && db.building) db.building.level = 2;
  const dbUp = S.upgrade(db.building.uid);
  ok('Зависимости: Логово 2 на TH7 требует Цитадель 8',
    !dbUp.ok && /Цитадель 8/.test(dbUp.error || ''), dbUp);

  S.newGame();
  raiseTH(5);
  const sfSpot = S.nearestFreeSpot('spell_cauldron', 20, 20);
  const sf = S.place('spell_cauldron', sfSpot.x, sfSpot.y, true);
  if (sf && sf.building) sf.building.level = 1;
  const sfUp = S.upgrade(sf.building.uid);
  ok('Зависимости: Котёл чар 1 на TH5 требует Цитадель 6',
    !sfUp.ok && /Цитадель 6/.test(sfUp.error || ''), sfUp);

  S.newGame();
  raiseTH(8);
  const dsfSpot = S.nearestFreeSpot('dark_cauldron', 20, 20);
  const dsf = S.place('dark_cauldron', dsfSpot.x, dsfSpot.y, true);
  if (dsf && dsf.building) dsf.building.level = 2;
  const dsfUp = S.upgrade(dsf.building.uid);
  ok('Зависимости: Котёл Мрака 2 на TH8 требует Цитадель 9',
    !dsfUp.ok && /Цитадель 9/.test(dsfUp.error || ''), dsfUp);
}

/* ================= первый запуск: звук и лимиты камеры ================= */
{
  S.newGame();
  const st = S.game.settings || {};
  ok('Первый запуск: эффекты 55%, музыка 30%, амбиент 15%',
    st.sfxVolume === 0.55 && st.musicVolume === 0.30 && st.ambientVolume === 0.15,
    { sfx: st.sfxVolume, music: st.musicVolume, ambient: st.ambientVolume });

  Sky.Iso.cam.x = -999;
  Sky.Iso.cam.y = 999;
  Sky.Iso.clamp();
  ok('Камера: не уходит в пустой фон',
    Sky.Iso.cam.x >= -2.5 && Sky.Iso.cam.x <= Sky.Config.GRID + 2.5 &&
    Sky.Iso.cam.y >= -2.5 && Sky.Iso.cam.y <= Sky.Config.GRID + 2.5,
    { x: Sky.Iso.cam.x, y: Sky.Iso.cam.y });
}

/* ================= имя и аватар игрока ================= */
{
  S.newGame();
  const generatedName = S.game.name;
  ok('имя: новая игра — «Игрок» + 10 цифр, смен 0, аватар пуст, предложение после туториала',
    /^Игрок[1-9]\d{9}$/.test(generatedName) && S.game.nameSet === true && S.game.nameEdits === 0 &&
    S.game.namePromptDone === false && S.game.avatar === '' && S.canChangeName() === true,
    { name: S.game.name, set: S.game.nameSet, edits: S.game.nameEdits, prompt: S.game.namePromptDone, avatar: S.game.avatar });

  ok('имя: пустое и слишком короткое отклоняется',
    !S.setName('').ok && !S.setName(' А ').ok);
  ok('имя: HTML и эмодзи запрещены',
    !S.setName('<b>Вождь</b>').ok && !S.setName('Вождь 😀').ok);
  ok('имя: длиннее 16 символов отклоняется', !S.setName('А'.repeat(17)).ok);
  const badWord = S.setName('х у й');
  const badWord2 = S.setName('f@ck');
  ok('имя: запрещённые слова (в т.ч. с пробелами/символами) отклоняются',
    !badWord.ok && badWord.code === 'name_forbidden' &&
    !badWord2.ok && (badWord2.code === 'name_forbidden' || badWord2.code === 'name_chars'), { badWord, badWord2 });
  ok('имя: неудачные попытки не тратят смену и не меняют имя',
    S.game.nameSet === true && S.game.nameEdits === 0 && S.game.name === generatedName &&
    S.game.namePromptDone === false, { name: S.game.name, edits: S.game.nameEdits });

  const firstName = S.setName('  Атлант  ');
  ok('имя: первая смена обрезает пробелы, тратит единственное изменение и закрывает предложение',
    firstName.ok && firstName.changed === true && S.game.name === 'Атлант' &&
    S.game.nameSet === true && S.game.nameEdits === 1 && S.canChangeName() === false &&
    S.game.namePromptDone === true,
    { r: firstName, name: S.game.name, set: S.game.nameSet, edits: S.game.nameEdits });

  const same = S.setName('Атлант');
  ok('имя: повтор текущего имени не тратит попытку',
    !same.ok && same.error === 'Это уже твоё имя' && S.game.nameEdits === 1, same);

  const thirdName = S.setName('Третье');
  ok('имя: вторая смена отклоняется и ничего не меняет',
    !thirdName.ok && thirdName.error === 'Имя можно изменить только один раз' &&
    S.game.name === 'Атлант' && S.game.nameEdits === 1, thirdName);

  // миграция: старый сейв без полей имени/аватара
  const withName = JSON.parse(JSON.stringify(S.game));
  delete withName.nameSet;
  delete withName.nameEdits;
  delete withName.namePromptDone;
  delete withName.avatar;
  withName.name = 'Атлант-2';
  store[Sky.Config.SAVE_KEY] = JSON.stringify(withName);
  S.game = null;
  S.load();
  ok('имя: старый сейв с именем получает nameSet=true, смены 0 и пустой аватар',
    S.game.name === 'Атлант-2' && S.game.nameSet === true && S.game.nameEdits === 0 &&
    S.game.avatar === '' && S.canChangeName() === true && typeof S.game.namePromptDone === 'boolean',
    { name: S.game.name, set: S.game.nameSet, edits: S.game.nameEdits, prompt: S.game.namePromptDone });

  const noName = JSON.parse(JSON.stringify(S.game));
  delete noName.name;
  delete noName.nameSet;
  delete noName.nameEdits;
  delete noName.namePromptDone;
  delete noName.avatar;
  store[Sky.Config.SAVE_KEY] = JSON.stringify(noName);
  S.game = null;
  S.load();
  ok('имя: старый сейв без имени получает «ИгрокXXXXXXXXXX» и предложение сменить имя',
    /^Игрок[1-9]\d{9}$/.test(S.game.name) && S.game.nameSet === true && S.game.nameEdits === 0 &&
    S.game.namePromptDone === false && S.game.avatar === '' &&
    S.canChangeName() === true, { name: S.game.name, set: S.game.nameSet, edits: S.game.nameEdits, prompt: S.game.namePromptDone });

  const legacyDefault = JSON.parse(JSON.stringify(S.game));
  legacyDefault.name = 'Вождь';
  legacyDefault.nameSet = false;
  legacyDefault.nameEdits = 0;
  legacyDefault.namePromptDone = false;
  store[Sky.Config.SAVE_KEY] = JSON.stringify(legacyDefault);
  S.game = null;
  S.load();
  ok('имя: старый дефолтный «Вождь» мигрирует в «ИгрокXXXXXXXXXX»',
    /^Игрок[1-9]\d{9}$/.test(S.game.name) && S.game.name !== 'Вождь' &&
    S.game.nameSet === true && S.game.namePromptDone === false,
    { name: S.game.name, set: S.game.nameSet, prompt: S.game.namePromptDone });

  const aKnight = S.setAvatar('unit:knight');
  ok('аватар: unit:knight сохраняется', aKnight.ok && S.game.avatar === 'unit:knight', aKnight);

  const aUnknown = S.setAvatar('unit:unknown');
  ok('аватар: unit:unknown отклоняется и не затирает текущий',
    !aUnknown.ok && S.game.avatar === 'unit:knight', { aUnknown, avatar: S.game.avatar });

  const aData = S.setAvatar('data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==');
  ok('аватар: dataURL jpeg сохраняется',
    aData.ok && /^data:image\/jpeg;base64,/.test(S.game.avatar), aData);

  const aSvg = S.setAvatar('data:image/svg+xml;base64,PHN2Zy8+');
  const aEmptyData = S.setAvatar('data:image/png;base64,');
  ok('аватар: svg и пустой dataURL отклоняются',
    !aSvg.ok && !aEmptyData.ok && /^data:image\/jpeg;base64,/.test(S.game.avatar),
    { aSvg, aEmptyData });

  const aRemoved = S.setAvatar('');
  ok('аватар: пустая строка сбрасывает аватар', aRemoved.ok && S.game.avatar === '', aRemoved);
}

/* ================= обучение: старт и бесплатная пушка ================= */
{
  S.newGame();
  const tg = S.game;
  ok('обучение: старт без пушки', !tg.buildings.some(b => b.type === 'yadrostrel'));
  const tm = tg.buildings.find(b => b.type === 'gold_vein');
  ok('обучение: в золотой жиле лежит 50 золота',
    tm.stored === 50 && S.pendingLoot(tm) >= 50, { stored: tm.stored, pending: S.pendingLoot(tm) });
  const gold0 = S.amount('gold');
  const elixir0 = S.amount('elixir');
  const free = S.place('yadrostrel', 0, 0, true);
  ok('обучение: пушка на шаге 4 ставится бесплатно и сразу',
    free.ok && free.building.level === 1 && S.amount('gold') === gold0 &&
    S.amount('elixir') === elixir0,
    { free, gold: S.amount('gold'), elixir: S.amount('elixir') });
}

/* ================= H1: ПвЕ-алмазы только за новые звёзды ================= */
{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  g.resources.gems = 0;
  g.pve = { stars: {}, best: {}, current: 3 };

  const r1 = S.applyBattleResult({ stars: 3, percent: 100, pvp: false, pveId: 3, loot: {} });
  // Первый 3★: 1 алмаз за звёзды (halfReward(3)) + 1 за первое прохождение.
  ok('H1: первый 3★ ПвЕ даёт 1 за звёзды + 1 за первое прохождение',
    r1.gems === 2 && r1.gemsStars === 1 && r1.gemsFirst === 1 && S.amount('gems') === 2,
    { gems: r1.gems, stars: r1.gemsStars, first: r1.gemsFirst, bal: S.amount('gems') });

  // Кампания фиксирует звёзды после applyBattleResult — повторяем её шаг.
  g.pve.stars[3] = 3;
  const r2 = S.applyBattleResult({ stars: 3, percent: 100, pvp: false, pveId: 3, loot: {} });
  ok('H1: повтор 3★ не увеличивает алмазы',
    r2.gems === 0 && S.amount('gems') === 2, { gems: r2.gems, bal: S.amount('gems') });

  // 1★ → 2★: за звёзды на этом уровне уже получен максимум halfReward(3)=1;
  // на этом бою набрался 2-й уровень (+2 алмаза награды за уровень, один раз).
  g.pve.stars[4] = 1;
  g.pve.current = 4;
  const r3 = S.applyBattleResult({ stars: 2, percent: 80, pvp: false, loot: {} });
  ok('H1: 2★ после 1★ даёт 0 за звёзды + награду за 2-й уровень (+2)',
    r3.gems === 0 && S.amount('gems') === 4 &&
    S.game.rewardLedger['level:2'] && S.game.rewardLedger['level:2'].reward.gems === 2,
    { gems: r3.gems, bal: S.amount('gems'), ledger: S.game.rewardLedger['level:2'] });

  // Кампания снова фиксирует звёзды после боя.
  g.pve.stars[4] = 2;
  // Без pveId уровень берётся из кампании; 3★ после 2★ — тоже 0 (лимит 1 за уровень).
  const r4 = S.applyBattleResult({ stars: 3, percent: 100, pvp: false, loot: {} });
  ok('H1: 3★ после 2★ не превышает лимит 1 алмаз за звёзды уровня', r4.gems === 0, r4.gems);
  g.pve.stars[4] = 3;
  const r4b = S.applyBattleResult({ stars: 3, percent: 100, pvp: false, loot: {} });
  ok('H1: повторный 3★ через game.pve.current не даёт алмазов', r4b.gems === 0, r4b.gems);

  // ПвП: половина звёзд, минимум 1 — 1★/2★/3★ дают по 1 алмазу за бой.
  const r5 = S.applyBattleResult({ stars: 2, percent: 50, trophies: 20, loot: {} });
  ok('H1: ПвП даёт 1 алмаз за бой (halfReward(2))', r5.gems === 1, r5.gems);
}

/* ================= M1: шаг 1 обучения и «Собрать всё» ================= */
{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  const mine = g.buildings.find(b => b.type === 'gold_vein');
  const elix = g.buildings.find(b => b.type === 'cloud_catcher');
  ok('M1: новый сейв начинает обучение с шага 1', g.tutorial === 1, g.tutorial);

  elix.lastCollect = Date.now() - 3600 * 1000;
  S.collect(elix.uid);
  ok('M1: сбор эфира не двигает шаг 1→2',
    g.tutorial === 1 && (g.tutorialGold || 0) === 0, { t: g.tutorial, tg: g.tutorialGold });

  mine.stored = 20;
  mine.lastCollect = Date.now();
  S.collect(mine.uid);
  ok('M1: меньше 50 золота не закрывает шаг',
    g.tutorial === 1 && g.tutorialGold >= 20 && g.tutorialGold < 50,
    { t: g.tutorial, tg: g.tutorialGold });

  mine.stored = 50;
  mine.lastCollect = Date.now();
  const got = S.collectAll();
  ok('M1: «Собрать всё» закрывает шаг 1 при ≥50 золота',
    (got.gold || 0) >= 50 && g.tutorial === 2 && g.tutorialGold >= 50,
    { got, t: g.tutorial, tg: g.tutorialGold });
}

/* ================= M2: старые сейвы и обучение ================= */
{
  const roundTrip = (mutate) => {
    S.newGame();
    const save = JSON.parse(JSON.stringify(S.game));
    mutate(save);
    store[Sky.Config.SAVE_KEY] = JSON.stringify(save);
    S.game = null;
    S.load();
    return S.game;
  };

  let sg = roundTrip(s => {
    delete s.tutorial;
    delete s.tutorialGold;
    s.stats.attacks = 3;
  });
  ok('M2: сейв без tutorial, но с боями получает tutorial=6', sg.tutorial === 6, sg.tutorial);

  sg = roundTrip(s => {
    delete s.tutorial;
    s.buildings.find(b => b.type === 'citadel').level = 2;
  });
  ok('M2: сейв без tutorial с Цитаделью 2 получает tutorial=6', sg.tutorial === 6, sg.tutorial);

  sg = roundTrip(s => { s.tutorial = 3; });
  ok('M2: явный шаг 3 не сбрасывается', sg.tutorial === 3, sg.tutorial);

  sg = roundTrip(s => { s.tutorial = 6; });
  ok('M2: пройденное обучение (6) остаётся пройденным', sg.tutorial === 6, sg.tutorial);

  sg = roundTrip(s => {
    delete s.tutorial;
    delete s.tutorialGold;
    s.stats.attacks = 0;
    s.attackLog = [];
    s.trophies = 0;
    s.xp = 0;
  });
  ok('M2: чистый сейв без tutorial начинает с шага 1', sg.tutorial === 1, sg.tutorial);
}

/* ================= M3: пауза тренировки в офлайне ================= */
{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  g.resources.gold = 1e6;
  g.resources.elixir = 1e6;
  const realNow = S.now;
  let t = 5000000;
  S.now = () => t;

  g.training = [];
  const tr = S.train('knight', 5);
  ok('M3: очередь тренировки поставлена', tr.ok && g.training.length === 1, tr);
  const batch = g.training[0];
  batch.startAt = t;
  batch.endAt = t + 60000; // минута на партию

  const bar = g.buildings.find(b => b.type === 'training_yard');
  const up = S.upgrade(bar.uid);
  const pause = g.trainingPause;
  ok('M3: улучшение казармы открывает окно паузы',
    up.ok && !!pause && pause.since === t && pause.until === bar.upEnd,
    { up, pause, upEnd: bar.upEnd });

  const upEnd = bar.upEnd;
  const pauseMs = upEnd - t;
  const endBefore = batch.endAt;

  // «Офлайн»: игра закрыта, улучшение давно закончилось.
  t = upEnd + 30000;
  S.tick(true);
  ok('M3: офлайн-пауза не «догоняет» войска',
    g.training.length === 1 && !g.army.knight,
    { q: g.training.length, army: g.army });
  ok('M3: расписание сдвинуто ровно на время паузы',
    batch.endAt === endBefore + pauseMs,
    { endAt: batch.endAt, want: endBefore + pauseMs, pauseMs });
  ok('M3: запись паузы снимается после улучшения', g.trainingPause === null, g.trainingPause);

  t = batch.endAt + 1;
  S.tick(true);
  t = batch.endAt + 2000;
  S.tick(true);
  ok('M3: после паузы партия завершается ровно один раз',
    (g.army.knight || 0) === 5 && g.training.length === 0,
    { army: g.army, q: g.training.length });

  S.now = realNow;
}

/* ================= L1: «Собрать всё» и свободное место складов ================= */
{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  const cap = S.capacity('gold');
  g.resources.gold = cap - 10;
  const mine = g.buildings.find(b => b.type === 'gold_vein');
  mine.stored = 100;
  mine.lastCollect = Date.now();

  const preview = S.collectAllPreview();
  ok('L1: сумма на кнопке не превышает свободное место',
    preview.total === 10 && preview.gold.add === 10 &&
    preview.gold.pending >= 100 && preview.overflow === true, preview);

  let full = 0;
  const off = Sky.Bus.on('loot:full', () => { full++; });
  const got = S.collectAll();
  off();
  ok('L1: переполнение не молчит (событие «Склады полны»)',
    (got.gold || 0) === 10 && full > 0, { got, full });
  ok('L1: остаток остаётся в жиле', S.pendingLoot(mine) >= 85, S.pendingLoot(mine));
}

/* ================= L7: щит атакующему не выдаётся ================= */
{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  g.trophies = 100;
  g.shieldUntil = 0;
  S.applyBattleResult({ stars: 0, percent: 10, trophies: -8, th: 3, loot: {} });
  ok('L7: 0★-атака не даёт щит атакующему',
    S.shieldLeft() === 0 && !g.attackLog[0].shield, { until: g.shieldUntil, entry: g.attackLog[0] });

  S.applyBattleResult({ stars: 3, percent: 100, trophies: 30, th: 3, loot: {} });
  ok('L7: даже 3★-атака не даёт щит атакующему', S.shieldLeft() === 0, g.shieldUntil);

  // Защитник получает щит за разгром своей базы на 3★ (журнал бурь
  // открывается со 2-й Цитадели).
  g.buildings.find(b => b.type === 'citadel').level = 2;
  const raid = S.recordDefense({ at: Date.now(), stars: 3, rating: 10, power: 99 });
  ok('L7: щит за 3★ остаётся у защитника',
    !!raid && S.shieldLeft() > 0 && g.shieldUntil > Date.now(), { raid, until: g.shieldUntil });
}

/* ================= L2: версия сейва числом и строкой ================= */
{
  S.newGame();
  const save = JSON.parse(JSON.stringify(S.game));
  save.v = String(Sky.Config.VERSION);
  save.trophies = 77;
  store[Sky.Config.SAVE_KEY] = JSON.stringify(save);
  S.game = null;
  S.load();
  ok('L2: v строкой принимается и не создаёт новую игру',
    S.game.trophies === 77 && S.game.v === Sky.Config.VERSION &&
    S.versionOk('1') && S.versionOk(1) && !S.versionOk(2),
    { v: S.game && S.game.v, tr: S.game && S.game.trophies });

  const noV = JSON.parse(JSON.stringify(save));
  delete noV.v;
  store[Sky.Config.SAVE_KEY] = JSON.stringify(noV);
  S.game = null;
  S.load();
  ok('L2: сейв без версии всё ещё считается битым', S.game.trophies === 0, S.game.trophies);
}

/* ================= L8: тёмный лут без склада ================= */
{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  ok('L8: на старте тёмного склада нет', S.capacity('dark') === 0, S.capacity('dark'));
  const events = [];
  const off = Sky.Bus.on('loot:no-storage', e => events.push(e));
  const res = S.applyBattleResult({
    stars: 2, percent: 60, trophies: 20, th: 4,
    loot: { gold: 0, elixir: 0, dark: 50 }
  });
  off();
  const darkExp = Math.round(50 * S.windLootMult());
  ok('L8: тёмный лут без склада не начисляется и не теряется молча',
    S.amount('dark') === 0 && events.some(e => e.cur === 'dark' && e.amount === darkExp) &&
    !!res.lootBlocked && res.lootBlocked.dark === darkExp &&
    !!g.lootNotice && g.lootNotice.cur === 'dark',
    { dark: S.amount('dark'), events: events, blocked: res.lootBlocked, notice: g.lootNotice });
}

/* ================= M4-клиент: отложенный лут до подтверждения ================= */
{
  S.newGame();
  const g = S.game;
  g.obstacles = [];
  g.resources.gold = 0;
  const res = S.applyBattleResult({
    stars: 2, percent: 50, trophies: 20, th: 3,
    loot: { gold: 100, elixir: 50, dark: 0 }
  }, { deferLoot: true });
  const goldExp = Math.round(100 * S.windLootMult());
  ok('M4: отложенный лут не начисляется до подтверждения',
    S.amount('gold') === 0 && S.amount('elixir') === 1000 &&
    res.lootDeferred === true && S.pendingBattleLoot().gold === goldExp,
    { gold: S.amount('gold'), pending: S.pendingBattleLoot(), res: res });

  const claim = S.claimBattleLoot();
  ok('M4: подтверждение начисляет отложенный лут',
    claim.ok && S.amount('gold') === goldExp && S.pendingBattleLoot().gold === 0,
    { claim: claim, gold: S.amount('gold') });
}

/* ================= Приказ дня ================= */
{
  S.newGame();
  let o = S.dailyOrder();
  ok('приказ: до выбора три варианта', !o.picked && o.choices.length === 3, o);

  const picked = S.pickDailyOrder('harvest');
  ok('приказ: выбор сохраняется', picked.ok && S.dailyOrder().picked &&
    S.dailyOrder().def.id === 'harvest', picked);

  const again = S.pickDailyOrder('raid');
  ok('приказ: второй выбор запрещён', !again.ok && again.error === 'Приказ уже выбран', again);

  S.game.stats.collected = (S.game.stats.collected || 0) + 1500;
  ok('приказ: прогресс готов к награде', S.dailyOrder().ready, S.dailyOrder());

  const gemsBefore = S.amount('gems');
  const claimed = S.claimDailyOrder();
  ok('приказ: награда начислена один раз', claimed.ok &&
    S.amount('gems') === gemsBefore + 4 && S.dailyOrder().claimed, claimed);

  const repeat = S.claimDailyOrder();
  ok('приказ: повторно не выдаётся', !repeat.ok, repeat);

  S.game.dailyOrder.day = '2000-01-01';
  S.ensureDailyOrder(true);
  ok('приказ: новый день сбрасывает выбор', !S.dailyOrder().picked, S.dailyOrder());
}

/* ================= Приказ дня: стройка ================= */
{
  S.newGame();
  S.pickDailyOrder('build');
  const base = S.buildingLevels();
  S.game.buildings[0].level += 1;
  const o = S.dailyOrder();
  ok('приказ: стройка считает уровни зданий', o.progress === 1 &&
    S.buildingLevels() === base + 1 && !o.ready, o);
}

/* ================= Тихий час, ветер, «Пока тебя не было» ================= */
{
  S.newGame();
  const g = S.game;
  const night = new Date(2026, 0, 15, 23, 30, 0, 0).getTime();
  g.quietUntil = 0;
  g.quietSkipDay = '';
  const changed = S.ensureQuietHour(night);
  const q = S.quietStatus(night);
  ok('тихий час: включается ночью до 07:00', changed && q.active &&
    q.left > 7 * 3600 * 1000 && q.left <= 8 * 3600 * 1000, q);

  ok('тихий час: своя атака снимает тишину', S.breakQuiet(night) === true &&
    S.quietStatus(night).active === false, S.quietStatus(night));

  const morning = new Date(2026, 0, 16, 9, 0, 0, 0).getTime();
  g.quietUntil = 0;
  S.ensureQuietHour(morning);
  ok('тихий час: днём выключен', S.quietStatus(morning).active === false, S.quietStatus(morning));

  const w1 = S.wind();
  const w2 = S.wind();
  ok('ветер: один и тот же за день', w1.id === w2.id && w1.air >= 1 && w1.loot >= 1, w1);

  const prev = Date.now() - 6 * 3600 * 1000;
  ok('возврат: новый игрок не видит «Пока тебя не было»',
    S._buildOfflineSummary(g, prev, Date.now()) === null, g.tutorial);
  g.tutorial = 6;
  g.defenseLog = [{ id: 1, real: true, at: Date.now() - 3600 * 1000 }];
  const sum = S._buildOfflineSummary(g, prev, Date.now());
  ok('возврат: сводка считает накопленное в жилах и бури',
    !!sum && sum.ms >= 5 * 3600 * 1000 &&
      (sum.gold + sum.elixir + sum.dark) > 0 && sum.raids === 1, sum);

  /* Жила копит и офлайн, но на склад попадает только после сбора игроком. */
  S.newGame();
  const mine = S.game.buildings.find(b => b.type === 'gold_vein');
  const goldBefore = S.amount('gold');
  mine.lastCollect = Date.now() - 3 * 3600 * 1000;
  const pending = S.pendingLoot(mine);
  ok('офлайн: жила копится, но склад сам не пополняется',
    pending > 50 && S.amount('gold') === goldBefore,
    { pending, goldBefore, gold: S.amount('gold') });
  const got = S.collect(mine.uid);
  ok('сбор: только игрок отправляет добычу на склад',
    got > 0 && S.amount('gold') === goldBefore + got,
    { got, gold: S.amount('gold') });
}

console.log('\n' + (fail === 0 ? 'ВСЁ ОК' : 'ЕСТЬ ОШИБКИ') + ': ' + pass + ' ок, ' + fail + ' ошибок');
process.exit(fail ? 1 : 0);
