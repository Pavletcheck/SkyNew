/* Проверка новых заклинаний боя без браузера: node tools/test_battle_spells.js
   Тест не зависит от данных js/data/spells.js: все эффекты вызываются
   напрямую с числами, как будто данные уже пришли. */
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
for (const f of files) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}

const Sky = ctx.window.Sky;
const T = Sky.Battle && Sky.Battle._test;
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('  FAIL:', name, extra === undefined ? '' : JSON.stringify(extra));
  return false;
}
function near(a, b, eps) { return Math.abs(a - b) <= (eps == null ? 1e-9 : eps); }

if (!T) {
  console.log('FATAL: Sky.Battle._test не загрузился');
  process.exit(1);
}

function baseUnit(id, opts) {
  const def = (Sky.Data.units && Sky.Data.units[id]) || { id, kind: 'troop', housing: 1 };
  return Object.assign({
    id,
    def,
    level: 1,
    x: 10.5,
    y: 10.5,
    hp: 100,
    maxHp: 100,
    dps: 10,
    heal: 0,
    attackSpeed: 1,
    range: 0.4,
    speed: 1,
    flying: false,
    jumpWalls: false,
    jumpT: 0,
    jumpDur: 0,
    jumpCell: -1,
    role: 'any',
    housing: 1,
    target: null,
    path: null,
    pathT: 0,
    retargetT: 0,
    atkCd: 0,
    anim: 0,
    animTime: 0,
    hitT: 0,
    bob: 0,
    dead: false,
    face: 1,
    moveDir: 0,
    attackDir: 0,
    deathT: null,
    deathDir: 0
  }, opts || {});
}

function freshBattle() {
  const enemy = {
    th: 1,
    buildings: [{ type: 'citadel', level: 1, x: 10, y: 10 }],
    walls: [],
    loot: { gold: 0, elixir: 0, dark: 0 }
  };
  T.resetCombat(enemy);
  Sky.Battle.state = Sky.Battle.state || {};
}

/* ================= Обвал ================= */
{
  freshBattle();
  const S = Sky.Battle.state;
  const b = {
    x: 10, y: 10, w: 1, h: 1, cx: 10.5, cy: 10.5,
    hp: 1000, maxHp: 1000, destroyed: false, hitT: 0, wall: false,
    def: { category: 'other' }, ld: {}
  };
  const w = {
    x: 11, y: 10, w: 1, h: 1, cx: 11.5, cy: 10.5,
    hp: 1000, maxHp: 1000, destroyed: false, hitT: 0, wall: true,
    def: { category: 'other' }, ld: {}
  };
  const friendly = baseUnit('knight', { hp: 100, maxHp: 100, x: 10.5, y: 10.5 });
  S.buildings = [b];
  S.walls = [w];
  S.units = [friendly];
  S.total = 1;
  S.destroyed = 0;
  S.clock = 0;

  const res = T.applyQuake(
    { x: 10.5, y: 10.5, r: 2 },
    { damage: 100, wallFactor: 3 }
  );
  ok('обвал: задел 1 здание и 1 стену', res.buildings === 1 && res.walls === 1, res);
  ok('обвал: здание получило обычный урон', b.hp === 900, b.hp);
  ok('обвал: стена получила x3 урон', w.hp === 700, w.hp);
  ok('обвал: свои войска не задеты', friendly.hp === 100, friendly.hp);
  ok('обвал: тряска доски запущена', !!S.shake && S.shake.mag > 0, S.shake && S.shake.mag);
}

/* ================= Попутный ветер ================= */
{
  freshBattle();
  const S = Sky.Battle.state;
  const u = baseUnit('knight', { x: 10.5, y: 10.5, windFactor: 0 });
  S.units = [u];
  S.clock = 0;
  S.activeSpells = [{
    id: 'tailwind', x: 10.5, y: 10.5, r: 6, dur: 20, until: 20,
    instant: false, stats: { speedFactor: 1.8 }, seed: 1
  }];
  T.updateSpells(0.016);
  ok('ветер: юнит в зоне получил windFactor', u.windFactor === 1.8, u.windFactor);
  ok('ветер: множитель движения учитывает ветер', near(T.moveMult(u), 1.8), T.moveMult(u));
  ok('ветер: кулдаун атаки делится на factor', near(T.attackCooldownFor(u, 1.1), 1.1 / 1.8), T.attackCooldownFor(u, 1.1));

  u.x = 30;
  u.y = 30;
  T.updateSpells(0.016);
  ok('ветер: вне зоны бафф сбрасывается', !(u.windFactor > 1), u.windFactor);

  // Ветер не должен добавлять урон: unitDamageMult не связан с windFactor.
  u.weakUntil = 0;
  ok('ветер: урон не усиливается', T.unitDamageMult(u) === 1, T.unitDamageMult(u));
}

/* ================= Костяной отряд ================= */
{
  freshBattle();
  const S = Sky.Battle.state;
  S.units = [];
  S.clock = 0;
  const armyBefore = JSON.stringify(S.army);
  const made = T.summonBones(10, 10, { count: 3, duration: 5, lvl: 1 });
  ok('кости: призвано 3 скелета', made.length === 3, made.length);
  ok('кости: это наземные временные войска', made.every(u =>
    u.temporary && u.tempKind === 'skeleton' && !u.flying && u.expiresAt === 5), made.map(u => ({
    temp: u.temporary, kind: u.tempKind, fly: u.flying, exp: u.expiresAt
  })));
  ok('кости: армия не изменилась', JSON.stringify(S.army) === armyBefore);

  const regular = baseUnit('knight');
  S.units.push(regular);
  S.clock = 6;
  const expired = T.expireTemporaryUnits();
  ok('кости: по истечении исчезли все скелеты', expired === 3 && S.units.length === 1 && S.units[0] === regular,
    { expired, left: S.units.length });

  // Без данных (пустой stats) работают разумные значения по умолчанию.
  S.units = [];
  S.clock = 0;
  const fallback = T.summonBones(12, 12, {});
  ok('кости: без count/duration работают дефолты', fallback.length === 5 &&
    fallback.every(u => u.expiresAt === 20), { n: fallback.length, exp: fallback[0] && fallback[0].expiresAt });
}

/* ================= Ночные крылья ================= */
{
  freshBattle();
  const S = Sky.Battle.state;
  S.units = [];
  S.clock = 0;
  const bats = T.summonBats(10, 10, { count: 4, duration: 6 });
  ok('крылья: призвано 4 летучие мыши', bats.length === 4, bats.length);
  ok('крылья: все воздушные и временные', bats.every(u =>
    u.temporary && u.tempKind === 'bat' && u.flying && u.expiresAt === 6));
  ok('крылья: роль целится в здания (не в оборону)', bats.every(u => u.role !== 'defense'), bats.map(u => u.role));
  const bat = bats[0];
  ok('крылья: ПВО может бить воздух', T.canHit({ meta: { targets: 'air' } }, bat) === true);
  ok('крылья: ПВО «both» может бить воздух', T.canHit({ meta: { targets: 'both' } }, bat) === true);
  ok('крылья: наземная оборона не бьёт воздух', T.canHit({ meta: { targets: 'ground' } }, bat) === false);
}

/* ================= Двойники ================= */
{
  freshBattle();
  const S = Sky.Battle.state;
  S.army = { knight: 5 };
  S.heroSet = { strazh: true };
  S.clock = 0;
  const knight = baseUnit('knight', { x: 10.5, y: 10.5, hp: 50, maxHp: 100, housing: 1 });
  const tselitel = baseUnit('tselitel', { role: 'tselitel', x: 10.6, y: 10.5 });
  const hero = baseUnit('strazh', { def: { id: 'strazh', kind: 'hero', housing: 0 }, x: 10.4, y: 10.5, housing: 0 });
  S.units = [knight, tselitel, hero];

  const made = T.cloneFriendlyTroops(10.5, 10.5, { count: 5, duration: 4, radius: 3, lvl: 1 });
  ok('двойники: склонирован только обычный воин', made === 1, made);
  const clone = S.units.find(u => u.clone);
  ok('двойники: клон помечен временным', !!clone && clone.temporary && clone.clone === true);
  ok('двойники: скопирована доля HP 50%', !!clone && clone.hp === 50 && clone.maxHp === 100,
    clone && { hp: clone.hp, maxHp: clone.maxHp });
  ok('двойники: клон не занимает армию', S.army.knight === 5, S.army.knight);
  ok('двойники: срок жизни из duration', !!clone && clone.expiresAt === 4, clone && clone.expiresAt);

  // Бюджет «count» — это housing: два рыцаря при count=2.
  S.units = [
    baseUnit('knight', { x: 10.5, y: 10.5, housing: 1 }),
    baseUnit('knight', { x: 11.0, y: 10.5, housing: 1 }),
    baseUnit('knight', { x: 11.5, y: 10.5, housing: 1 })
  ];
  const two = T.cloneFriendlyTroops(10.5, 10.5, { count: 2, duration: 4, radius: 3 });
  ok('двойники: бюджет count ограничивает число клонов', two === 2, two);

  // Гигант (housing 5) не влезает рядом с рыцарем в бюджет 5.
  S.units = [
    baseUnit('knight', { x: 10.5, y: 10.5, housing: 1 }),
    baseUnit('velikan', { def: { id: 'velikan', kind: 'troop', housing: 5 }, x: 11.5, y: 10.5, housing: 5 })
  ];
  const mixed = T.cloneFriendlyTroops(10.5, 10.5, { count: 5, duration: 4, radius: 3 });
  ok('двойники: housing-бюджет не превышен', mixed === 1, mixed);

  S.clock = 5;
  const expired = T.expireTemporaryUnits();
  ok('двойники: клоны исчезают по сроку', expired >= 1 && S.units.every(u => !u.clone), expired);
}

/* ================= интеграция castSpellAt ================= */
{
  freshBattle();
  const S = Sky.Battle.state;
  const origStats = Sky.State.spellStats;
  const origConsume = Sky.State.consumeSpell;
  const origAddStat = Sky.State.addStat;
  Sky.State.spellStats = function () {
    return {
      lvl: 1, radius: 3, duration: 20, count: 4, damage: 100,
      wallFactor: 3, speedFactor: 1.6, color: '#ffffff'
    };
  };
  Sky.State.consumeSpell = function () { return true; };
  Sky.State.addStat = function () {};

  S.spells = { bones: 1 };
  S.selectedSpell = 'bones';
  S.started = false;
  S.units = [];
  T.castSpellAt(10, 10);
  ok('каст: bones запускает бой и призывает отряд',
    S.started === true && S.units.filter(u => u.tempKind === 'skeleton').length === 4 && S.spells.bones === 0,
    { started: S.started, units: S.units.length, left: S.spells.bones });

  const b = {
    x: 10, y: 10, w: 1, h: 1, cx: 10.5, cy: 10.5,
    hp: 1000, maxHp: 1000, destroyed: false, hitT: 0, wall: false,
    def: { category: 'other' }, ld: {}
  };
  const w = {
    x: 11, y: 10, w: 1, h: 1, cx: 11.5, cy: 10.5,
    hp: 1000, maxHp: 1000, destroyed: false, hitT: 0, wall: true,
    def: { category: 'other' }, ld: {}
  };
  S.buildings = [b];
  S.walls = [w];
  S.units = [];
  S.clock = 0;
  S.spells = { quake: 1 };
  S.selectedSpell = 'quake';
  T.castSpellAt(10, 10);
  ok('каст: quake подключён к общему пути заклинаний',
    b.hp === 900 && w.hp === 700 && S.spells.quake === 0,
    { b: b.hp, w: w.hp, left: S.spells.quake });

  Sky.State.spellStats = origStats;
  Sky.State.consumeSpell = origConsume;
  Sky.State.addStat = origAddStat;
}

/* ================= Направление взгляда после атаки ================= */
{
  freshBattle();
  const S = Sky.Battle.state;
  // Пустая сетка: маршрут не должен зависеть от тестовой ратуши.
  const cells = S.grid.blocked.length;
  S.grid = { blocked: new Uint8Array(cells), wallRef: new Array(cells).fill(null) };

  // Так же, как в drawUnit: без движения направление берётся из moveDir.
  const drawDir = (u) => (u.moveDir || (u.face < 0 ? Math.PI : 0));
  function buildingAt(x, y) {
    return {
      x, y, w: 1, h: 1, cx: x + 0.5, cy: y + 0.5, hp: 1000, maxHp: 1000,
      destroyed: false, hitT: 0, wall: false, def: { category: 'other' }, ld: {}
    };
  }

  const left = buildingAt(8, 10);
  S.buildings = [left];
  S.walls = [];
  S.total = 1;
  S.destroyed = 0;
  S.clock = 0;
  // До атаки юнит «смотрел» вправо — как после движения вправо.
  const u = baseUnit('knight', {
    x: 10.5, y: 10.5, moveDir: 0, face: 1, anim: 0, atkCd: 0, wasMoving: false
  });
  S.units = [u];

  T.unitAttack(u, left);
  ok('взгляд: атака влево не оставляет юнита смотрящим вправо',
    near(u.moveDir, Math.PI, 1e-9) && u.face === -1, { moveDir: u.moveDir, face: u.face });
  ok('взгляд: урон и анимация атаки не изменились',
    left.hp === 990 && u.anim > 0, { hp: left.hp, anim: u.anim });

  u.anim = 0; // анимация закончилась, юнит стоит на месте
  ok('взгляд: после анимации idle смотрит в цель, а не вправо',
    near(drawDir(u), Math.PI, 1e-9), drawDir(u));

  // Пошёл к цели справа: направление снова берётся из движения.
  const right = buildingAt(14, 10);
  S.buildings = [left, right];
  u.atkCd = 0;
  const moved = T.moveUnit(u, 0.05, right);
  ok('взгляд: юнит снова двигается по маршруту', moved === true, moved);
  ok('взгляд: при движении вправо moveDir/face обновились',
    Math.abs(u.moveDir) < 1e-6 && u.face === 1, { moveDir: u.moveDir, face: u.face });

  // Атака строго вверх: вертикальный attackDir не должен ломать dir.
  const up = buildingAt(10, 7);
  u.atkCd = 0;
  const beforeY = u.y;
  T.unitAttack(u, up);
  ok('взгляд: атака вверх оставляет вертикальный dir',
    near(u.moveDir, -Math.PI / 2, 1e-9) && u.face === 1 && u.y - beforeY < 1e-9,
    { moveDir: u.moveDir, face: u.face });

  // Стрелок: у ranged-атаки то же правило направления.
  const shooter = baseUnit('arbalest', {
    x: 10.5, y: 10.5, range: 4, moveDir: 14, face: 1, anim: 0, atkCd: 0
  });
  u.dead = true;
  S.units = [shooter];
  const projBefore = S.projectiles.length;
  T.unitAttack(shooter, left);
  ok('взгляд: стрелок выпустил снаряд', S.projectiles.length === projBefore + 1,
    { before: projBefore, after: S.projectiles.length });
  ok('взгляд: стрелок смотрит в цель', near(shooter.moveDir, Math.PI, 1e-9) && shooter.face === -1,
    { moveDir: shooter.moveDir, face: shooter.face });
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exitCode = 1;
