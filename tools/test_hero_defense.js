/* Проверка защитных героев базы (PvE/PvP + бой): node tools/test_hero_defense.js
   - EnemyBase.generate: герои по Цитадели/Залу героев, уровни, позиции;
   - бой: спавн у heroes_hall, атака/урон/смерть, выбор целей атакующими;
   - пассивки и автоматические способности всех 5 защитников не падают
     и бьют только атакующих юнитов, не здания. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const ctx = {
  console,
  setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  performance: { now: () => Date.now() },
  document: {
    addEventListener() {},
    getElementById: () => null,
    createElement: () => ({ getContext: () => null })
  },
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
function near(a, b, eps) { return Math.abs(a - b) <= (eps == null ? 1e-6 : eps); }

if (!T) {
  console.log('FATAL: Sky.Battle._test не загрузился');
  process.exit(1);
}

const HERO_ORDER = ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets'];

function expectedHeroesForTH(th) {
  const out = [];
  for (const id of HERO_ORDER) {
    const d = Sky.Data.units[id];
    if (!d || d.kind !== 'hero') continue;
    const unlock = d.unlockTH || 1;
    if (unlock > th) continue;
    out.push({ id: id, level: Math.max(1, th - unlock + 1) });
  }
  return out;
}

function makeEnemy(opts) {
  opts = opts || {};
  const th = opts.th || 2;
  const buildings = [
    { type: 'citadel', level: th, x: 20, y: 20 }
  ];
  if (opts.hall !== false) buildings.push({ type: 'heroes_hall', level: 1, x: 10, y: 10 });
  return {
    th: th,
    seed: 1,
    buildings: buildings,
    walls: [],
    traps: [],
    heroes: opts.heroes || [],
    loot: { gold: 0, elixir: 0, dark: 0 }
  };
}

function fresh(opts) {
  const enemy = makeEnemy(opts);
  T.resetCombat(enemy);
  const S = Sky.Battle.state;
  S.clock = 0;
  return S;
}

function defenderOf(S, id) {
  for (const u of S.units) {
    if (T.isDefenderUnit(u) && u.id === id) return u;
  }
  return null;
}

function addAttacker(S, id, x, y, over) {
  const u = T.spawnUnit(id, Math.floor(x), Math.floor(y));
  if (!u) return null;
  u.x = x; u.y = y;
  u.team = 'attacker';
  Object.assign(u, over || {});
  if (u.atkCd == null || u.atkCd < 0) u.atkCd = 0;
  return u;
}

function stepBattle(S, dt, frames) {
  for (let i = 0; i < frames; i++) {
    S.clock += dt;
    T.updateHeroAbilities(0);
    T.updateDefenderFx(dt);
    T.updateUnits(dt);
  }
}

/* ================= 1. EnemyBase.generate: защитники по TH ================= */
{
  let bad = [];
  for (let th = 1; th <= 10; th++) {
    const eb = Sky.EnemyBase.generate(th, 20261219 + th * 101);
    const exp = expectedHeroesForTH(th);
    const got = eb.heroes || [];
    if (got.length !== exp.length ||
        !exp.every(e => got.some(h => h.id === e.id && h.level === e.level))) {
      bad.push({ th: th, got: got.map(h => h.id + ':' + h.level), exp: exp.map(h => h.id + ':' + h.level) });
    }
    const hall = eb.buildings.find(b => !b.wall && b.type === 'heroes_hall');
    if (!hall) { bad.push({ th: th, noHall: true }); continue; }
    const hcx = hall.x + (hall.w || 3) / 2, hcy = hall.y + (hall.h || 3) / 2;
    const occ = new Set();
    for (const b of eb.buildings) {
      for (let y = b.y; y < b.y + (b.h || 1); y++) {
        for (let x = b.x; x < b.x + (b.w || 1); x++) occ.add(x + ',' + y);
      }
    }
    for (const t of eb.traps || []) occ.add(t.x + ',' + t.y);
    for (const h of got) {
      if (!Number.isInteger(h.x) || !Number.isInteger(h.y) ||
          h.x < 2 || h.y < 2 || h.x >= eb.size - 2 || h.y >= eb.size - 2) {
        bad.push({ th: th, pos: h }); continue;
      }
      if (occ.has(h.x + ',' + h.y)) bad.push({ th: th, overlap: h });
      const dx = Math.max(hall.x - (h.x + 0.5), 0, (h.x + 0.5) - (hall.x + (hall.w || 3)));
      const dy = Math.max(hall.y - (h.y + 0.5), 0, (h.y + 0.5) - (hall.y + (hall.h || 3)));
      if (Math.hypot(dx, dy) > 2.6 || Math.hypot(h.x + 0.5 - hcx, h.y + 0.5 - hcy) > 3.2) {
        bad.push({ th: th, far: h });
      }
    }
  }
  ok('EnemyBase.generate TH1..TH10: защитники с верными id/уровнями и позициями',
    bad.length === 0, bad.slice(0, 6));
  const eb2 = Sky.EnemyBase.generate(2, 777);
  ok('EnemyBase.generate TH2: ровно strazh 2 ур.',
    eb2.heroes.length === 1 && eb2.heroes[0].id === 'strazh' && eb2.heroes[0].level === 2,
    eb2.heroes);
  const eb9 = Sky.EnemyBase.generate(9, 999);
  ok('EnemyBase.generate TH9: 5 героев 9/7/5/3/1',
    eb9.heroes.map(h => h.id + ':' + h.level).join(',') ===
      'strazh:9,ohotnica:7,iskrozhrets:5,klinok:3,grozoderzhets:1',
    eb9.heroes);
  ok('EnemyBase.summary считает защитников', Sky.EnemyBase.summary(eb9).heroes === 5,
    Sky.EnemyBase.summary(eb9).heroes);

  // Бой по сгенерированной TH2-базе: один защитник возле Зала героев.
  T.resetCombat(eb2);
  const S2 = Sky.Battle.state;
  const defs = S2.units.filter(u => T.isDefenderUnit(u));
  const hall2 = S2.buildings.find(b => b.type === 'heroes_hall');
  ok('бой EnemyBase TH2: заспавнен strazh 2 ур. у heroes_hall',
    defs.length === 1 && defs[0].id === 'strazh' && defs[0].level === 2 &&
      defs[0].team === 'defender' && defs[0].maxHp === 728 && defs[0].dps === 50 &&
      !!hall2 && Math.hypot(defs[0].homeX - hall2.cx, defs[0].homeY - hall2.cy) < 0.01,
    defs.map(u => ({ id: u.id, lvl: u.level, hp: u.maxHp, dps: u.dps })));
  ok('защитники не входят в S.buildings и S.total',
    defs.every(d => S2.buildings.indexOf(d) < 0) &&
      S2.total === S2.buildings.length,
    { total: S2.total, buildings: S2.buildings.length });
}

/* ================= 2. Спавн/статы/фолбэк позиции ================= */
{
  const S = fresh({
    th: 4,
    heroes: [
      { id: 'strazh', level: 2, x: 11, y: 9 },
      { id: 'ohotnica', level: 1, x: 14, y: 11 }
    ]
  });
  const strazh = defenderOf(S, 'strazh');
  const oh = defenderOf(S, 'ohotnica');
  ok('спавн: оба защитника в S.units с командой defender',
    !!strazh && !!oh && strazh.level === 2 && oh.level === 1 &&
      strazh.range === 1 && oh.range === 6 && oh.flying === false &&
      strazh.leash >= 3.5 && strazh.leash <= 4.5 && oh.leash <= 4.5,
    { strazh: strazh && strazh.leash, oh: oh && oh.leash });
  ok('спавн: позиции — центры клеток x,y рядом с Залом',
    near(strazh.x, 11.5, 0.01) && near(strazh.y, 9.5, 0.01) &&
      near(oh.x, 14.5, 0.01) && near(oh.y, 11.5, 0.01),
    { strazh: [strazh.x, strazh.y], oh: [oh.x, oh.y] });

  // Без координат — герой всё равно встаёт в свободную клетку у Зала.
  const S2 = fresh({ th: 3, heroes: [{ id: 'ohotnica', level: 1 }] });
  const oh2 = defenderOf(S2, 'ohotnica');
  const hall2 = S2.buildings.find(b => b.type === 'heroes_hall');
  ok('спавн без x/y: герой найден рядом с Залом героев',
    !!oh2 && Math.hypot(oh2.x - hall2.cx, oh2.y - hall2.cy) <= 4.6,
    oh2 && [oh2.x, oh2.y]);

  // Нет Зала героев (старая PvP-база) — защитников не спавним.
  const S3 = fresh({
    th: 3, hall: false,
    heroes: [{ id: 'strazh', level: 2, x: 5, y: 5 }]
  });
  ok('без heroes_hall защитники не спавнятся',
    S3.units.filter(u => T.isDefenderUnit(u)).length === 0,
    S3.units.length);

  // Грозодержец летает.
  const S4 = fresh({ th: 9, heroes: [{ id: 'grozoderzhets', level: 1, x: 11, y: 9 }] });
  const groz = defenderOf(S4, 'grozoderzhets');
  ok('грозодержец-защитник летающий', !!groz && groz.flying === true, groz && groz.flying);
}

/* ================= 3. Атакующие бьют защитников, и наоборот ================= */
{
  const S = fresh({
    th: 2,
    heroes: [{ id: 'strazh', level: 2, x: 11, y: 9 }]
  });
  const def = defenderOf(S, 'strazh');
  const att = addAttacker(S, 'knight', 11.5, 8.5, { hp: 5000, maxHp: 5000, dps: 20, atkCd: 0 });
  ok('пехотинец рядом выбирает защитника целью',
    T.pickTarget(att) === def && att.target === def,
    att.target && (att.target.id || att.target.type));

  // Ближний удар атакующего по Стражу: Каменная плоть −20%.
  const hpBefore = def.hp;
  T.unitAttack(att, def);
  const loss = hpBefore - def.hp;
  ok('атакующий юнит наносит урон защитнику (с −20% Каменной плоти)',
    loss > 0 && near(loss, 16, 0.05), { loss: loss, hp: def.hp });

  // Защитник бьёт атакующего в ближнем бою.
  def.target = att;
  def.atkCd = 0;
  const attHpBefore = att.hp;
  S.clock = 5; // способность уже готова
  T.updateDefenderHero(def, 0.05);
  const attLoss = attHpBefore - att.hp;
  ok('защитник-Страж бьёт подошедшего атакующего',
    attLoss > 0 && att.hp < attHpBefore, { loss: attLoss, hp: att.hp });

  // Лучница-атакующая бьёт защитника снарядом.
  const S2 = fresh({ th: 2, heroes: [{ id: 'strazh', level: 2, x: 11, y: 9 }] });
  const def2 = defenderOf(S2, 'strazh');
  const arch = addAttacker(S2, 'arbalest', 11.5, 8.5, { atkCd: 0 });
  const hpB2 = def2.hp;
  T.unitAttack(arch, def2);
  const proj = S2.projectiles[S2.projectiles.length - 1];
  ok('дальний атакующий стреляет по защитнику unit-снарядом',
    !!proj && proj.targetType === 'unit' && proj.target === def2 && !proj.fromDefender,
    proj && { tt: proj.targetType, fd: proj.fromDefender });
  if (proj) T.impactProjectile(proj);
  ok('снаряд атакующего ранит защитника', def2.hp < hpB2, { hp: def2.hp, was: hpB2 });

  // Атакующий, уже занятый зданием, переключается на защитника рядом.
  {
    const S4 = fresh({ th: 2, heroes: [{ id: 'strazh', level: 2, x: 12, y: 9 }] });
    const d4 = defenderOf(S4, 'strazh');
    const a4 = addAttacker(S4, 'knight', 11.5, 9.5, { hp: 5000, maxHp: 5000, atkCd: 0 });
    const hall4 = S4.buildings.find(b => b.type === 'heroes_hall');
    a4.target = hall4;
    a4.retargetT = 0;
    a4.atkCd = 99;
    T.updateUnits(0.05);
    ok('атакующий переключается на защитника рядом, не ломая приоритет стен/обороны',
      a4.target === d4, a4.target && (a4.target.id || a4.target.type));
  }

  // Снаряд обороны не бьёт своего защитника.
  const hpB3 = def2.hp;
  T.impactProjectile({
    x1: def2.x, y1: def2.y, dmg: 100, target: def2, targetType: 'unit',
    splash: 0, fromDefense: true, fromDefender: false
  });
  ok('снаряд башни не наносит урон своему защитнику', def2.hp === hpB3, def2.hp);

  // Защитник-Охотница стреляет по атакующему, не задевая других.
  const S3 = fresh({ th: 3, heroes: [{ id: 'ohotnica', level: 1, x: 11, y: 9 }] });
  const oh = defenderOf(S3, 'ohotnica');
  const target = addAttacker(S3, 'knight', 11.5, 8.5, { hp: 1000, maxHp: 1000 });
  const other = addAttacker(S3, 'knight', 12.5, 8.5, { hp: 1000, maxHp: 1000 });
  oh.atkCd = 0;
  target.x = 11.5; target.y = 8.5; other.x = 12.5; other.y = 8.5;
  T.defenderAttack(oh, target);
  const dproj = S3.projectiles[S3.projectiles.length - 1];
  ok('защитник-Охотница стреляет снарядом по атакующему',
    !!dproj && dproj.fromDefender === true && dproj.targetType === 'unit' &&
      dproj.target === target, dproj && { fd: dproj.fromDefender, tt: dproj.targetType });
  if (dproj) T.impactProjectile(dproj);
  ok('снаряд защитника ранит цель и не задевает соседа',
    target.hp < 1000 && other.hp === 1000, { target: target.hp, other: other.hp });
}

/* ================= 3b. Полёт и наземные/воздушные цели ================= */
{
  // Наземный Страж не бьёт воздушного атакующего; Грозодержец (both) — бьёт.
  const S = fresh({
    th: 9,
    heroes: [
      { id: 'strazh', level: 2, x: 11, y: 9 },
      { id: 'grozoderzhets', level: 1, x: 14, y: 11 }
    ]
  });
  const strazh = defenderOf(S, 'strazh');
  const groz = defenderOf(S, 'grozoderzhets');
  const flyer = addAttacker(S, 'arbalest', 11.5, 8.5, { flying: true, hp: 1000, maxHp: 1000 });
  ok('воздушный атакующий: наземный защитник его не выбирает целью',
    T.defenderPickTarget(strazh, 6) === null, T.defenderPickTarget(strazh, 6));
  ok('воздушный атакующий: Грозодержец (both) выбирает целью',
    T.defenderPickTarget(groz, 8) === flyer, T.defenderPickTarget(groz, 8));

  // Наземный Рыцарь не бьёт летающего защитника, лучница (both) — может.
  const S2 = fresh({ th: 9, heroes: [{ id: 'grozoderzhets', level: 1, x: 11, y: 9 }] });
  const grozDef = defenderOf(S2, 'grozoderzhets');
  const knight = addAttacker(S2, 'knight', 11.5, 8.5, { hp: 1000, maxHp: 1000, atkCd: 0 });
  const archer = addAttacker(S2, 'arbalest', 12.5, 8.5, { hp: 1000, maxHp: 1000, atkCd: 0 });
  ok('летающий защитник: наземный Рыцарь не может его выбрать целью',
    T.pickTarget(knight) !== grozDef, knight.target && knight.target.id);
  ok('летающий защитник: Лучница (both) может его выбрать целью',
    T.pickTarget(archer) === grozDef, archer.target && archer.target.id);
  const hpBefore = grozDef.hp;
  T.unitAttack(knight, grozDef);
  ok('наземный Рыцарь не наносит урон летающему Грозодержцу', grozDef.hp === hpBefore, grozDef.hp);
  T.unitAttack(archer, grozDef);
  const p = S2.projectiles[S2.projectiles.length - 1];
  if (p) T.impactProjectile(p);
  ok('Лучница наносит урон летающему защитнику', grozDef.hp < hpBefore,
    { hp: grozDef.hp, was: hpBefore });
}

/* ================= 4. Смерть защитника и условия победы ================= */
{
  const S = fresh({ th: 2, heroes: [{ id: 'strazh', level: 2, x: 11, y: 9 }] });
  const def = defenderOf(S, 'strazh');
  S.heroSet = { strazh: true }; // у атакующего тоже есть Страж — id совпадает
  S.heroUsed = { strazh: true };
  const totalBefore = S.total;
  const buildingsBefore = S.buildings.length;
  T.damageUnit(def, def.maxHp * 2, 'unit');
  ok('защитник может быть убит', def.dead === true && def.hp <= 0, { hp: def.hp });
  ok('смерть защитника не помечает героя игрока мёртвым',
    !S.heroDead.strazh, S.heroDead);
  ok('смерть защитника не меняет S.total/процент/здания',
    S.total === totalBefore && S.buildings.length === buildingsBefore &&
      S.destroyed === 0 && S.percent === 0 && S.buildings.indexOf(def) < 0,
    { total: S.total, destroyed: S.destroyed, pct: S.percent });
  ok('счётчик атакующих юнитов не считает защитников',
    T.attackerUnitCount() === 0 && S.units.length >= 1,
    { attackers: T.attackerUnitCount(), units: S.units.length });
}

/* ================= 5. Пассивки защитников ================= */
{
  // Каменная плоть: защитник −20% от юнитов/героев, игрок-Страж — от обороны.
  const S = fresh({ th: 2, heroes: [{ id: 'strazh', level: 2, x: 11, y: 9 }] });
  const def = defenderOf(S, 'strazh');
  def.hp = 1000; def.maxHp = 1000;
  T.damageUnit(def, 100, 'unit');
  ok('пассивка Стража-защитника: −20% урона от атакующего юнита',
    near(def.hp, 920, 0.01), def.hp);
  T.damageUnit(def, 100, 'hero');
  ok('пассивка Стража-защитника: −20% урона от героя-атакующего',
    near(def.hp, 840, 0.01), def.hp);
  T.damageUnit(def, 100, 'spell');
  ok('пассивка Стража-защитника: заклинания не режутся',
    near(def.hp, 740, 0.01), def.hp);
}

{
  // Точный выстрел Охотницы: каждый 4-й выстрел — крит ×2.2.
  const S = fresh({ th: 3, heroes: [{ id: 'ohotnica', level: 1, x: 11, y: 9 }] });
  const def = defenderOf(S, 'ohotnica');
  const att = addAttacker(S, 'knight', 11.5, 8.5, { hp: 5000, maxHp: 5000 });
  const losses = [];
  for (let i = 0; i < 4; i++) {
    def.atkCd = 0;
    const before = att.hp;
    T.defenderAttack(def, att);
    const p = S.projectiles[S.projectiles.length - 1];
    if (p) T.impactProjectile(p);
    losses.push(before - att.hp);
  }
  ok('пассивка Охотницы-защитника: 4-й выстрел — крит ×2.2',
    losses[0] > 0 && near(losses[1], losses[0], 0.01) &&
      near(losses[2], losses[0], 0.01) && near(losses[3], losses[0] * 2.2, 0.05),
    losses);
}

{
  // Жар Искрожреца: поджог юнита (обновляется, тикает).
  const S = fresh({ th: 5, heroes: [{ id: 'iskrozhrets', level: 1, x: 11, y: 9 }] });
  const def = defenderOf(S, 'iskrozhrets');
  const att = addAttacker(S, 'knight', 11.5, 8.5, { hp: 5000, maxHp: 5000 });
  S.clock = 1;
  def.atkCd = 0;
  T.defenderAttack(def, att);
  const p = S.projectiles[S.projectiles.length - 1];
  if (p) T.impactProjectile(p);
  ok('пассивка Искрожреца-защитника: цель подожжена',
    att.heroBurnUntil > S.clock && att.heroBurnDps > 0,
    { until: att.heroBurnUntil, dps: att.heroBurnDps });
  const beforeBurn = att.hp;
  T.updateHeroBurns(1);
  ok('поджог защитника наносит урон по времени',
    att.hp < beforeBurn && near(att.heroBurnDps, def.dps * 0.35, 0.01),
    { before: beforeBurn, after: att.hp, burnDps: att.heroBurnDps });
}

{
  // Цепная молния Грозодержца по атакующим юнитам.
  const S = fresh({ th: 9, heroes: [{ id: 'grozoderzhets', level: 1, x: 11, y: 9 }] });
  const def = defenderOf(S, 'grozoderzhets');
  const main = addAttacker(S, 'knight', 11.5, 8.5, { hp: 5000, maxHp: 5000 });
  const near1 = addAttacker(S, 'knight', 12.5, 8.5, { hp: 5000, maxHp: 5000 });
  const near2 = addAttacker(S, 'knight', 13.5, 8.5, { hp: 5000, maxHp: 5000 });
  main.x = 11.5; main.y = 8.5; near1.x = 12.5; near1.y = 8.5; near2.x = 13.5; near2.y = 8.5;
  const b = [main.hp, near1.hp, near2.hp];
  def.atkCd = 0;
  T.defenderAttack(def, main);
  const p = S.projectiles[S.projectiles.length - 1];
  if (p) T.impactProjectile(p);
  const losses = [b[0] - main.hp, b[1] - near1.hp, b[2] - near2.hp];
  ok('пассивка Грозодержца-защитника: цепная молния бьёт соседей 45%/25%',
    losses[0] > 0 && losses[1] > 0 && losses[2] > 0 &&
      near(losses[1] / losses[0], 0.45, 0.03) && near(losses[2] / losses[0], 0.25, 0.03),
    losses);
}

{
  // Жажда боя Клинка: +6% скорости атаки за каждые −25% HP.
  const S = fresh({ th: 7, heroes: [{ id: 'klinok', level: 1, x: 11, y: 9 }] });
  const def = defenderOf(S, 'klinok');
  def.hp = def.maxHp;
  const cdFull = T.attackCooldownFor(def, def.attackSpeed);
  def.hp = def.maxHp * 0.2;
  const mult = T.battleLustMult(def);
  const cdLow = T.attackCooldownFor(def, def.attackSpeed);
  ok('пассивка Клинка-защитника: жажда боя ускоряет атаки при низком HP',
    mult > 1.15 && near(cdLow, cdFull / 1.18, 0.01), { mult: mult, cdFull: cdFull, cdLow: cdLow });
}

/* ================= 6. Способности защитников ================= */
{
  // Все 5 защитников на TH9 автоматически применяют способности по юнитам.
  const S = fresh({
    th: 9,
    heroes: [
      { id: 'strazh', level: 9, x: 11, y: 9 },
      { id: 'ohotnica', level: 7, x: 12, y: 9 },
      { id: 'iskrozhrets', level: 5, x: 10, y: 9 },
      { id: 'klinok', level: 3, x: 9, y: 11 },
      { id: 'grozoderzhets', level: 1, x: 14, y: 11 }
    ]
  });
  const positions = [
    [11.5, 8.5], [14.5, 11.5], [11.5, 14.5], [8.5, 11.5]
  ];
  const attackers = [];
  for (const p of positions) {
    attackers.push(addAttacker(S, 'knight', p[0], p[1], {
      hp: 1000000, maxHp: 1000000, dps: 0, speed: 0.01, atkCd: 99
    }));
  }
  const defenders = S.units.filter(u => T.isDefenderUnit(u));
  const bldHpBefore = S.buildings.map(b => b.hp);
  S.clock = 5;
  const seenKinds = new Set();
  for (let i = 0; i < 60; i++) {
    S.clock += 0.05;
    T.updateHeroAbilities(0);
    T.updateDefenderFx(0.05);
    for (const fx of S.defenderFx) seenKinds.add(fx.kind);
    T.updateUnits(0.05);
  }
  const uses = defenders.map(d => d.id + ':' + (d.abilityUses || 0));
  ok('все 5 защитников автоматически применили способности',
    defenders.length === 5 && defenders.every(d => (d.abilityUses || 0) >= 1), uses);
  ok('способности защитников запускают свои эффекты (5 видов)',
    ['bastion', 'falcon_volley', 'flame_breath', 'sun_slash', 'storm']
      .every(k => seenKinds.has(k)), Array.from(seenKinds));
  const hpLost = attackers.reduce((n, a) => n + (1000000 - a.hp), 0);
  ok('способности/атаки защитников наносят урон атакующим юнитам',
    hpLost > 0, { hpLost: hpLost });
  const strazh = defenderOf(S, 'strazh');
  ok('Бастион Стража-защитника даёт щит и бафф союзным защитникам',
    strazh.shield > 0 && defenders.some(d => d !== strazh && d.bastionFactor > 1),
    { shield: strazh.shield, factors: defenders.map(d => d.bastionFactor) });
  ok('способности защитников не бьют здания (процент не меняется)',
    S.buildings.map(b => b.hp).join(',') === bldHpBefore.join(',') &&
      S.destroyed === 0 && S.percent === 0,
    { hp: S.buildings.map(b => b.hp), before: bldHpBefore });
}

{
  // Бастион: щит 35% макс. HP и +20% союзникам в радиусе.
  const S = fresh({
    th: 9,
    heroes: [
      { id: 'strazh', level: 5, x: 11, y: 9 },
      { id: 'klinok', level: 3, x: 12, y: 9 }
    ]
  });
  const strazh = defenderOf(S, 'strazh');
  const klinok = defenderOf(S, 'klinok');
  const att = addAttacker(S, 'knight', 11.5, 8.5, { hp: 100000, maxHp: 100000 });
  S.clock = 2;
  const res = T.activateDefenderAbility(strazh, strazh.def.ability);
  ok('Бастион активирован: щит 35% и эффект в defenderFx',
    res === true && near(strazh.shield, strazh.maxHp * 0.35, 0.5) &&
      S.defenderFx.some(f => f.kind === 'bastion'),
    { shield: strazh.shield, maxHp: strazh.maxHp });
  strazh.target = att; strazh.atkCd = 0;
  klinok.bastionFactor = 0;
  T.updateDefenderHero(klinok, 0.05);
  ok('Бастион усиливает союзного защитника (+20% урона)',
    near(klinok.bastionFactor, 1.2, 1e-6), klinok.bastionFactor);
}

{
  // Соколиный залп: до 5 целей, урон 200% DPS, здания не задеты.
  const S = fresh({ th: 3, heroes: [{ id: 'ohotnica', level: 1, x: 11, y: 9 }] });
  const oh = defenderOf(S, 'ohotnica');
  const targets = [];
  for (let i = 0; i < 3; i++) {
    targets.push(addAttacker(S, 'knight', 11.5 + i * 0.5, 8.5, { hp: 10000, maxHp: 10000 }));
  }
  const bldBefore = S.buildings.map(b => b.hp);
  S.clock = 2;
  const res = T.activateDefenderAbility(oh, oh.def.ability);
  const dmgPer = oh.dps * 2;
  // 3 цели из 5: каждая получила 200% DPS, 2 оставшиеся стрелы добивают главную.
  ok('Соколиный залп: 3 цели по 200% DPS + добивание главной, здания целы',
    res === true && near(10000 - targets[0].hp, dmgPer * 3, 0.5) &&
      near(10000 - targets[1].hp, dmgPer, 0.5) &&
      near(10000 - targets[2].hp, dmgPer, 0.5) &&
      S.buildings.map(b => b.hp).join(',') === bldBefore.join(','),
    { res: res, losses: targets.map(t => 10000 - t.hp), expect: dmgPer });
}

{
  // Пламенное дыхание: зона по юнитам + поджог, здания не горят.
  const S = fresh({ th: 5, heroes: [{ id: 'iskrozhrets', level: 1, x: 11, y: 9 }] });
  const isk = defenderOf(S, 'iskrozhrets');
  const att = addAttacker(S, 'knight', 11.5, 8.5, { hp: 10000, maxHp: 10000 });
  const bldBefore = S.buildings.map(b => b.hp);
  S.clock = 2;
  const res = T.activateDefenderAbility(isk, isk.def.ability);
  const before = att.hp;
  T.updateDefenderFx(0.5);
  ok('Пламенное дыхание: жжёт атакующего и поджигает, здания целы',
    res === true && att.hp < before && att.heroBurnUntil > S.clock &&
      S.buildings.map(b => b.hp).join(',') === bldBefore.join(','),
    { res: res, hp: att.hp, before: before });
}

{
  // Солнечный разрез: урон вокруг себя и лечение Клинка.
  const S = fresh({ th: 7, heroes: [{ id: 'klinok', level: 1, x: 11, y: 9 }] });
  const klinok = defenderOf(S, 'klinok');
  const att = addAttacker(S, 'knight', 11.5, 8.5, { hp: 10000, maxHp: 10000 });
  att.x = 11.5; att.y = 9.5;
  klinok.hp = klinok.maxHp * 0.5;
  S.clock = 2;
  const res = T.activateDefenderAbility(klinok, klinok.def.ability);
  const hpBefore = klinok.hp;
  const attBefore = att.hp;
  T.updateDefenderFx(0.5);
  ok('Солнечный разрез: режет атакующего и лечит Клинка',
    res === true && att.hp < attBefore && klinok.hp > hpBefore &&
      klinok.hp <= klinok.maxHp * 0.8 + 0.5,
    { res: res, hp: klinok.hp, hpBefore: hpBefore, att: att.hp });
}

{
  // Гроза: 8 разрядов по скоплению атакующих, здания целы.
  const S = fresh({ th: 9, heroes: [{ id: 'grozoderzhets', level: 1, x: 11, y: 9 }] });
  const groz = defenderOf(S, 'grozoderzhets');
  const a1 = addAttacker(S, 'knight', 11.5, 8.5, { hp: 10000, maxHp: 10000 });
  const a2 = addAttacker(S, 'knight', 12.2, 8.5, { hp: 10000, maxHp: 10000 });
  const bldBefore = S.buildings.map(b => b.hp);
  S.clock = 2;
  const res = T.activateDefenderAbility(groz, groz.def.ability);
  T.updateDefenderFx(0.8);
  ok('Гроза: бьёт атакующих юнитов (основная + splash), здания целы',
    res === true && a1.hp < 10000 && a2.hp < 10000 &&
      S.buildings.map(b => b.hp).join(',') === bldBefore.join(','),
    { res: res, a1: a1.hp, a2: a2.hp });
}

/* ================= 7. Регрессии аудита: смена цели, taunt, смерть FX ================= */
{
  // Защитник не «залипает» на мёртвой цели и выбирает следующего атакующего.
  const S = fresh({ th: 2, heroes: [{ id: 'strazh', level: 2, x: 11, y: 9 }] });
  const def = defenderOf(S, 'strazh');
  def.abilityReadyAt = 9999;
  const a1 = addAttacker(S, 'knight', 11.5, 8.5, { hp: 100, maxHp: 100 });
  const a2 = addAttacker(S, 'knight', 12.5, 8.5, { hp: 100, maxHp: 100 });
  def.target = a1;
  T.damageUnit(a1, 1e6, 'unit');
  T.updateDefenderHero(def, 0.05);
  ok('защитник после смерти цели переключается на следующего атакующего',
    a1.dead === true && def.target === a2, { dead: a1.dead, target: def.target && def.target.id });
}

{
  // Бастион защитного Стража НЕ перенацеливает свои же башни на защитника:
  // он даёт только щит и +20% союзным защитникам (taunt — только у игрока).
  const S = fresh({ th: 2, heroes: [{ id: 'strazh', level: 2, x: 11, y: 9 }] });
  const def = defenderOf(S, 'strazh');
  addAttacker(S, 'knight', 13.5, 9.5, { hp: 100000, maxHp: 100000 });
  S.clock = 2;
  T.activateDefenderAbility(def, def.def.ability);
  const tower = {
    type: 'yadrostrel', cx: def.x + 1.5, cy: def.y + 0.5,
    meta: { targets: 'both', range: 8, minRange: 0 }
  };
  ok('Бастион защитного Стража не заставляет свои башни стрелять в него',
    T.forcedHeroTarget(tower) === null && T.pickDefenseTarget(tower) !== def &&
      def.shield > 0,
    { forced: T.forcedHeroTarget(tower) && T.forcedHeroTarget(tower).id,
      picked: T.pickDefenseTarget(tower) && T.pickDefenseTarget(tower).id });
}

{
  // Гибель героя игрока сразу вызывает State.heroDied (сохранение штрафа).
  const S = fresh({ th: 2 });
  const hero = addAttacker(S, 'strazh', 14, 14, { hp: 100, maxHp: 100 });
  S.heroSet = { strazh: true };
  S.heroUsed = { strazh: true };
  let died = null;
  const origDied = Sky.State.heroDied;
  Sky.State.heroDied = function (id) { died = id; };
  T.killUnit(hero);
  Sky.State.heroDied = origDied;
  ok('гибель героя сразу запускает восстановление (State.heroDied) и помечает heroDead',
    died === 'strazh' && S.heroDead.strazh === true && hero.dead === true,
    { died: died, dead: hero.dead });
}

{
  // Улучшающийся герой не попадает в ленту боя (canBattleHero).
  const src = fs.readFileSync(path.join(root, 'js/battle/battle.js'), 'utf8');
  ok('лента боя фильтрует героев через State.canBattleHero (не улучшающихся/восстанавливающихся)',
    /typeof Sky\.State\.canBattleHero === 'function'[\s\S]{0,120}unavailable = !Sky\.State\.canBattleHero\(id\)/.test(src) &&
    /heroIsUpgrading\(id\)\) unavailable = true/.test(src));
}

{
  // После смерти Искрожреца/Грозодержца их FX не наносят урон.
  const S = fresh({ th: 5, heroes: [{ id: 'iskrozhrets', level: 1, x: 11, y: 9 }] });
  const def = defenderOf(S, 'iskrozhrets');
  const att = addAttacker(S, 'knight', 11.5, 8.5, { hp: 100000, maxHp: 100000 });
  S.clock = 2;
  T.activateDefenderAbility(def, def.def.ability);
  T.damageUnit(def, 1e9, 'unit');
  const hpBefore = att.hp;
  for (let i = 0; i < 20; i++) { S.clock += 0.2; T.updateDefenderFx(0.2); }
  ok('Пламенное дыхание убитого защитника прекращает урон и снимается',
    att.hp === hpBefore && !S.defenderFx.some(f => f.kind === 'flame_breath'),
    { hp: att.hp, before: hpBefore, fx: S.defenderFx.length });

  const S2 = fresh({ th: 9, heroes: [{ id: 'grozoderzhets', level: 1, x: 11, y: 9 }] });
  const def2 = defenderOf(S2, 'grozoderzhets');
  const att2 = addAttacker(S2, 'knight', 11.5, 8.5, { hp: 100000, maxHp: 100000 });
  S2.clock = 2;
  T.activateDefenderAbility(def2, def2.def.ability);
  T.damageUnit(def2, 1e9, 'unit');
  const hp2 = att2.hp;
  for (let i = 0; i < 20; i++) { S2.clock += 0.2; T.updateDefenderFx(0.2); }
  ok('Гроза убитого защитника прекращает урон и снимается',
    att2.hp === hp2 && !S2.defenderFx.some(f => f.kind === 'storm'),
    { hp: att2.hp, before: hp2, fx: S2.defenderFx.length });
}

if (fail) {
  console.log('test_hero_defense: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_hero_defense: ' + pass + ' passed, 0 failed');
