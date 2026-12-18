#!/usr/bin/env node
/* SkyNew — тесты чистой схемы сейва (js/core/save_schema.js) и серверной
 * валидации saveProblem (server/cloud.js).
 *
 * Запуск: node tools/test_save_schema.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL:', name, info === undefined ? '' : JSON.stringify(info));
}

const ctx = { console, Math, Date, Number, Object, Array, JSON, String, Number, Map, Set };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['js/config.js', 'js/core/save_schema.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const Sky = ctx.window.Sky;
const Schema = Sky.SaveSchema;
ok('схема загружена', !!Schema && typeof Schema.normalize === 'function' &&
  typeof Schema.migrate === 'function' && typeof Schema.validate === 'function');

function validSave() {
  return {
    v: 1,
    name: 'Атлант',
    playerId: 'a'.repeat(32),
    nextUid: 3,
    buildings: [
      { uid: 1, type: 'citadel', x: 20, y: 20, level: 1, upTo: null, upEnd: null },
      { uid: 2, type: 'gold_vein', x: 17, y: 17, level: 1, upTo: null, upEnd: null }
    ],
    resources: { gold: 1000, elixir: 1000, dark: 0, gems: 100 },
    stats: {},
    obstacles: [],
    lastObstacle: Date.now()
  };
}

/* ================= normalize: дефолты и клэмпы ================= */
{
  const raw = {
    v: '1',
    playerId: 'bad',
    name: '  ',
    trophies: 'NaN',
    xp: '123.9',
    builders: 99,
    shieldUntil: -100,
    quietUntil: 1e20,
    resources: { gold: '-5', elixir: 'abc', dark: NaN, gems: Infinity },
    stats: { attacks: -4, wins: '7', stars: 2.8, collected: NaN, custom: 5, bad: 'x' },
    xpAwards: { a: 1, b: 0, '': 1 },
    buildings: [
      { uid: 1, type: 'citadel', x: 20, y: 20, level: 1 },
      { uid: 1, type: 'gold_vein', x: '3', y: 4, level: 1 },
      { uid: 0, type: 'bush_hut', x: 1, y: 1, level: '2' },
      { type: 'no_uid', x: 0, y: 0, level: 1 },
      { uid: 9, type: '', x: 0, y: 0, level: 1 },
      'junk'
    ],
    obstacles: [
      { uid: 1, kind: 'bush', x: 2, y: 2, end: 'soon' },
      { uid: 5, kind: 'rock', x: 3, y: 3 },
      { uid: 6, kind: '', x: 0, y: 0 },
      42
    ],
    nextUid: 2,
    quests: { claimed: { build: 1, x: 0, __proto__: 1 } },
    achievements: { a: 1699999999999, b: true, c: 0 },
    daily: {
      day: '2026-12-17', week: '2026-12-14',
      tasks: { collect: { progress: -5, claimed: 1, base: '50' }, junk: 'x' },
      weekly: { battles: { progress: 1e20, claimed: 0, base: NaN } }
    },
    dailyOrder: { day: '2026-12-17', id: 'harvest', base: '10', claimed: 1 },
    gemShop: { adAt: { small: -1, big: '123' } },
    gemOrders: { o1: '1699999999999', o2: 0, o3: 'x' },
    rewardLedger: {
      'level:2': { at: '123', reward: { gems: '5', gold: -1, xp: 1e12 }, meta: { level: 2, silent: true } },
      'league:cliffs': 12345,
      bad: false
    },
    presets: [
      { name: ' A ', army: { knight: '5', bad: -1 } },
      { name: 'B', army: { knight: 0 } },
      { name: 'C', army: 'x' }
    ],
    pve: {
      stars: { 1: '2', 2: 9, 51: 3, bad: 2 },
      best: { 1: 150, 2: -5 },
      gemStars: { 1: 5 },
      rewarded: { 1: 1, 100: true },
      firstGems: { 2: 1 },
      current: 51,
      last: '2',
      pendingReward: { gold: -5, elixir: '100', gems: 2 },
      customField: 'keep'
    },
    offlineSummary: { at: 1, ms: 2, gold: -3, elixir: 4, dark: 0, buildings: 1, troops: 2, raids: 1 },
    settings: { sound: 'yes', music: false, sfxVolume: 4, custom: 'x' },
    trainingPause: { since: -1, until: 5, type: 7 },
    lastSeen: NaN,
    extraFutureField: { keep: true }
  };
  const before = JSON.stringify(raw);
  const g = Schema.normalize(raw);
  ok('normalize не мутирует вход', JSON.stringify(raw) === before);
  ok('normalize возвращает новый объект', g !== raw && g.resources !== raw.resources);
  ok('v → текущая версия', g.v === Sky.Config.VERSION);
  ok('playerId сгенерирован валидным', /^[0-9a-f]{32}$/.test(g.playerId));
  ok('trophies NaN → 0', g.trophies === 0, g.trophies);
  ok('xp числом и пол', g.xp === 123, g.xp);
  ok('builders clamp 1..5', g.builders === 5, g.builders);
  ok('shieldUntil отрицательный → 0', g.shieldUntil === 0);
  ok('quietUntil огромный → MAX_TIMESTAMP', g.quietUntil === 4102444800000, g.quietUntil);
  ok('resources числа неотрицательные',
    g.resources.gold === 0 && g.resources.elixir === 0 &&
    g.resources.dark === 0 && g.resources.gems === 0, g.resources);
  ok('stats санитизированы',
    g.stats.attacks === 0 && g.stats.wins === 7 && g.stats.stars === 2 &&
    g.stats.collected === 0 && g.stats.custom === 5 && g.stats.bad === undefined,
    g.stats);
  ok('xpAwards только truthy', g.xpAwards.a === 1 && g.xpAwards.b === undefined,
    g.xpAwards);
  ok('buildings: мусор отброшен, uid уникальны, nextUid > max',
    g.buildings.length === 4 && g.buildings.every(b => b.uid > 0) &&
    new Set(g.buildings.map(b => b.uid)).size === g.buildings.length &&
    g.nextUid > Math.max(...g.buildings.map(b => b.uid)), { n: g.buildings.length, nextUid: g.nextUid, b: g.buildings.map(b => b.uid) });
  ok('obstacles: битые kind отброшены, end нормализован',
    g.obstacles.length === 2 && g.obstacles.every(o => o.kind && Number.isFinite(o.x)) &&
    g.nextUid > Math.max(...g.buildings.map(b => b.uid), ...g.obstacles.map(o => o.uid)),
    g.obstacles);
  ok('quests.claimed санитизирован', g.quests.claimed.build === true &&
    g.quests.claimed.x === undefined, g.quests);
  ok('achievements санитизированы', g.achievements.a === 1699999999999 &&
    g.achievements.b === 1 && g.achievements.c === undefined, g.achievements);
  ok('daily слоты клэмпятся', g.daily.tasks.collect.progress === 0 &&
    g.daily.tasks.collect.claimed === true && g.daily.tasks.collect.base === 50 &&
    g.daily.weekly.battles.progress === 1e9 && g.daily.weekly.battles.base === 0,
    g.daily);
  ok('dailyOrder нормализован', g.dailyOrder.id === 'harvest' &&
    g.dailyOrder.base === 10 && g.dailyOrder.claimed === true, g.dailyOrder);
  ok('gemShop.adAt числа', g.gemShop.adAt.small === 0 && g.gemShop.adAt.big === 123,
    g.gemShop);
  ok('gemOrders только числовые', g.gemOrders.o1 === 1699999999999 &&
    g.gemOrders.o2 === 0 && g.gemOrders.o3 === undefined, g.gemOrders);
  ok('rewardLedger нормализован и meta.silent не сохранён',
    g.rewardLedger['level:2'] && g.rewardLedger['level:2'].at === 123 &&
    g.rewardLedger['level:2'].reward.gems === 5 &&
    g.rewardLedger['level:2'].reward.gold === 0 &&
    g.rewardLedger['level:2'].reward.xp === 1e9 &&
    g.rewardLedger['level:2'].meta.level === 2 &&
    g.rewardLedger['level:2'].meta.silent === undefined &&
    g.rewardLedger['league:cliffs'].at === 12345 &&
    g.rewardLedger.bad === undefined, g.rewardLedger);
  ok('presets нормализованы', g.presets[0] && g.presets[0].name === 'A' &&
    g.presets[0].army.knight === 5 && g.presets[0].army.bad === undefined &&
    g.presets[1] === null && g.presets[2] === null, g.presets);
  ok('pve нормализован (1..50) и лишние поля сохранены',
    g.pve.stars[1] === 2 && g.pve.stars[2] === 3 && g.pve.stars[51] === undefined &&
    g.pve.best[1] === 100 && g.pve.best[2] === undefined &&
    g.pve.gemStars[1] === 3 && g.pve.rewarded[1] === true && g.pve.rewarded[100] === undefined &&
    g.pve.firstGems[2] === true && g.pve.current === undefined && g.pve.last === 2 &&
    g.pve.pendingReward.elixir === 100 && g.pve.pendingReward.gold === 0 &&
    g.pve.customField === 'keep', g.pve);
  ok('offlineSummary санитизирован', g.offlineSummary &&
    g.offlineSummary.gold === 0 && g.offlineSummary.elixir === 4 &&
    g.offlineSummary.raids === 1, g.offlineSummary);
  ok('settings типы и объёмы', g.settings.sound === true && g.settings.music === false &&
    g.settings.sfxVolume === 1 && g.settings.custom === 'x', g.settings);
  ok('trainingPause нормализован', g.trainingPause &&
    g.trainingPause.since === 0 && g.trainingPause.until === 5 &&
    g.trainingPause.type === 'any', g.trainingPause);
  ok('lastSeen конечный', Number.isFinite(g.lastSeen) && g.lastSeen > 0);
  ok('будущие поля сохранены', g.extraFutureField && g.extraFutureField.keep === true);
}

/* ================= нормализация границ ================= */
{
  const g = Schema.normalize({
    trophies: 1e9, xp: -5, builders: -3, shieldUntil: 1e15, quietUntil: 'abc',
    resources: { gold: 1e20, elixir: 5, dark: 0, gems: -1 },
    nextUid: 0,
    buildings: [{ uid: 10, type: 'citadel', x: 1, y: 2, level: 1 }],
    pve: []
  });
  ok('trophies max 1e7', g.trophies === 1e7, g.trophies);
  ok('xp отрицательный → 0', g.xp === 0);
  ok('builders min 1', g.builders === 1);
  ok('shieldUntil clamp MAX_TIMESTAMP', g.shieldUntil === 4102444800000, g.shieldUntil);
  ok('quietUntil мусор → 0', g.quietUntil === 0);
  ok('resources max 1e12/0', g.resources.gold === 1e12 && g.resources.gems === 0,
    g.resources);
  ok('nextUid поднят выше uid зданий', g.nextUid === 11, g.nextUid);
  ok('pve массив → объект со stars', g.pve && typeof g.pve === 'object' &&
    !Array.isArray(g.pve) && g.pve.stars && typeof g.pve.stars === 'object', g.pve);
  ok('предел pve из PveData при наличии',
    (function () {
      const c2 = { console, Math, Date, Number, Object, Array, JSON, String, Map, Set };
      c2.window = c2;
      c2.Sky = { Config: { VERSION: 1 }, PveData: { list: new Array(60) } };
      vm.createContext(c2);
      vm.runInContext(fs.readFileSync(path.join(root, 'js/core/save_schema.js'), 'utf8'), c2, { filename: 'save_schema' });
      const out = c2.window.Sky.SaveSchema.normalize({
        buildings: [{ uid: 1, type: 'citadel', x: 0, y: 0, level: 1 }],
        nextUid: 2,
        resources: { gold: 0, elixir: 0, dark: 0, gems: 0 },
        pve: { stars: { 55: 2, 61: 2 } }
      });
      return out.pve.stars[55] === 2 && out.pve.stars[61] === undefined;
    })());
}

/* ================= validate ================= */
{
  const base = validSave();
  ok('validate валидного сейва', Schema.validate(base));
  ok('validate принимает v строкой', Schema.validate(Object.assign({}, base, { v: '1' })));
  const badVersion = Object.assign({}, base, { v: '2' });
  ok('validate отвергает чужую версию', !Schema.validate(badVersion));
  const noV = Object.assign({}, base); delete noV.v;
  ok('validate отвергает сейв без версии', !Schema.validate(noV));
  const bad = [
    ['не объект', null],
    ['массив', []],
    ['пустые здания', Object.assign({}, base, { buildings: [] })],
    ['ресурсы строкой', Object.assign({}, base, { resources: { gold: '5', elixir: 0, dark: 0, gems: 0 } })],
    ['ресурсы NaN', Object.assign({}, base, { resources: { gold: NaN, elixir: 0, dark: 0, gems: 0 } })],
    ['uid строкой', Object.assign({}, base, { buildings: [{ uid: '1', type: 'citadel', x: 0, y: 0, level: 1 }] })],
    ['нет x/y', Object.assign({}, base, { buildings: [{ uid: 1, type: 'citadel', level: 1 }] })],
    ['level NaN', Object.assign({}, base, { buildings: [{ uid: 1, type: 'citadel', x: 0, y: 0, level: NaN }] })],
    ['nextUid <= max', Object.assign({}, base, { nextUid: 2 })],
    ['nextUid NaN', Object.assign({}, base, { nextUid: NaN })],
    ['нет Цитадели', Object.assign({}, base, { buildings: [{ uid: 1, type: 'gold_vein', x: 0, y: 0, level: 1 }] })],
    ['Цитадель 0 ур.', Object.assign({}, base, { buildings: [{ uid: 1, type: 'citadel', x: 0, y: 0, level: 0 }] })],
    ['obstacles не массив', Object.assign({}, base, { obstacles: {} })],
    ['obstacle без kind', Object.assign({}, base, { obstacles: [{ uid: 1, x: 0, y: 0 }] })],
    ['lastObstacle NaN', Object.assign({}, base, { lastObstacle: NaN })]
  ];
  for (const [name, save] of bad) {
    ok('validate отвергает: ' + name, !Schema.validate(save), save);
  }
}

/* ================= migrate ================= */
{
  const old = { v: '1', buildings: [{ uid: 1, type: 'citadel', x: 1, y: 1, level: 1 }],
    nextUid: 2, resources: { gold: 5, elixir: 5, dark: 0, gems: 5 } };
  const before = JSON.stringify(old);
  const migrated = Schema.migrate(old);
  ok('migrate возвращает нормализованный новый объект',
    migrated && migrated !== old && migrated.v === 1 &&
    migrated.rewardLedger && typeof migrated.rewardLedger === 'object' &&
    migrated.daily && migrated.daily.tasks && migrated.dailyOrder &&
    migrated.dailyOrder.id === null && migrated.dailyOrder.base === 0 &&
    JSON.stringify(old) === before);
  ok('migrate(null) → null', Schema.migrate(null) === null);
}

/* ================= server saveProblem: не принимать невалидное ================= */
{
  const { saveProblem } = require('../server/cloud.js');
  const good = validSave();
  ok('сервер принимает валидный сейв', saveProblem(good, 512 * 1024) === '', saveProblem(good, 512 * 1024));
  ok('сервер принимает v строкой', saveProblem(Object.assign({}, good, { v: '1' }), 512 * 1024) === '');

  // [название, сейв, клиент принимает (нормализует/клэмпит) ли?]
  const cases = [
    ['не объект', []],
    ['нет версии', (() => { const x = Object.assign({}, good); delete x.v; return x; })()],
    ['чужая версия', Object.assign({}, good, { v: 2 })],
    ['версия мусор', Object.assign({}, good, { v: 'x' })],
    ['ресурсы строкой', Object.assign({}, good, { resources: { gold: '5', elixir: 0, dark: 0, gems: 0 } })],
    ['ресурсы NaN', Object.assign({}, good, { resources: { gold: NaN, elixir: 0, dark: 0, gems: 0 } })],
    ['отрицательные ресурсы', Object.assign({}, good, { resources: { gold: -1, elixir: 0, dark: 0, gems: 0 } }), true],
    ['нет ресурса', Object.assign({}, good, { resources: { gold: 1 } })],
    ['нет зданий', Object.assign({}, good, { buildings: [] })],
    ['нет Цитадели', Object.assign({}, good, { buildings: [{ uid: 1, type: 'gold_vein', x: 0, y: 0, level: 1 }] })],
    ['здание без uid', Object.assign({}, good, { buildings: [{ type: 'citadel', x: 0, y: 0, level: 1 }] })],
    ['здание без x', Object.assign({}, good, { buildings: [{ uid: 1, type: 'citadel', y: 0, level: 1 }] })],
    ['здание level строкой', Object.assign({}, good, { buildings: [{ uid: 1, type: 'citadel', x: 0, y: 0, level: '1' }] })],
    ['nextUid <= max uid', Object.assign({}, good, { nextUid: 2 })],
    ['nextUid строкой', Object.assign({}, good, { nextUid: '3' })],
    ['nextUid NaN', Object.assign({}, good, { nextUid: NaN })],
    ['trophies строкой', Object.assign({}, good, { trophies: '100' })],
    ['trophies NaN', Object.assign({}, good, { trophies: NaN })],
    ['trophies > 1e7', Object.assign({}, good, { trophies: 10000001 }), true],
    ['xp строкой', Object.assign({}, good, { xp: '100' })],
    ['xp NaN', Object.assign({}, good, { xp: NaN })],
    ['xp > 1e9', Object.assign({}, good, { xp: 1000000001 }), true],
    ['shieldUntil NaN', Object.assign({}, good, { shieldUntil: NaN })],
    ['shieldUntil строкой', Object.assign({}, good, { shieldUntil: '123' })],
    ['shieldUntil далеко', Object.assign({}, good, { shieldUntil: Date.now() + 40 * 24 * 3600 * 1000 }), true],
    ['quietUntil отрицательный', Object.assign({}, good, { quietUntil: -1 }), true],
    ['quietUntil далеко', Object.assign({}, good, { quietUntil: 9e15 }), true],
    ['obstacles не массив', Object.assign({}, good, { obstacles: 'x' })],
    ['obstacle без uid', Object.assign({}, good, { obstacles: [{ kind: 'bush', x: 0, y: 0 }] })],
    ['lastObstacle строкой', Object.assign({}, good, { lastObstacle: '123' })],
    ['lastSeen строкой', Object.assign({}, good, { lastSeen: '123' }), true]
  ];
  for (const [name, save, clientAccepts] of cases) {
    const prob = saveProblem(save, 512 * 1024);
    ok('сервер отвергает: ' + name, !!prob, { prob, save });
    if (clientAccepts) {
      ok('клиент нормализует/клэмпит: ' + name, Schema.validate(save), { name, save });
    } else {
      ok('клиент тоже не грузит: ' + name, !Schema.validate(save), { name, save });
    }
  }
}

/* ================= additive-поля: реклама/косметика/сезон ================= */
{
  const raw = Object.assign(validSave(), {
    adDay: '2026-12-17',
    adCount: 3,
    cosmetics: { title: 'Небесный страж', frame: 'gold', junk: 5 },
    seasonSeen: '2026-12'
  });
  const before = JSON.stringify(raw);
  const g = Schema.normalize(raw);
  ok('normalize сохраняет новые поля',
    g.adDay === '2026-12-17' && g.adCount === 3 &&
    g.cosmetics && g.cosmetics.title === 'Небесный страж' &&
    g.cosmetics.frame === 'gold' && g.cosmetics.junk === undefined &&
    g.seasonSeen === '2026-12',
    { adDay: g.adDay, adCount: g.adCount, cosmetics: g.cosmetics, seasonSeen: g.seasonSeen });
  ok('normalize не мутирует raw с новыми полями', JSON.stringify(raw) === before);

  const g2 = Schema.normalize(Object.assign(validSave(), {
    adDay: 'x'.repeat(30),
    adCount: 999,
    cosmetics: { a: 'y'.repeat(300), b: 7 },
    seasonSeen: 'z'.repeat(80)
  }));
  ok('новые поля клэмпятся и санитизируются',
    typeof g2.adDay === 'string' && g2.adDay.length <= 10 &&
    g2.adCount === 50 &&
    g2.cosmetics && g2.cosmetics.a && g2.cosmetics.a.length === 200 &&
    g2.cosmetics.b === undefined &&
    typeof g2.seasonSeen === 'string' && g2.seasonSeen.length <= 32,
    { adDay: g2.adDay, adCount: g2.adCount, cosmetics: g2.cosmetics, seasonSeen: g2.seasonSeen });

  const empty = Schema.normalize(validSave());
  ok('дефолты новых полей безопасны',
    empty.adDay === '' && empty.adCount === 0 &&
    empty.cosmetics && typeof empty.cosmetics === 'object' && !Array.isArray(empty.cosmetics) &&
    empty.seasonSeen === '',
    { adDay: empty.adDay, adCount: empty.adCount, cosmetics: empty.cosmetics, seasonSeen: empty.seasonSeen });

  const migrated = Schema.migrate(Object.assign(validSave(), {
    adDay: '2026-12-17', adCount: 2, cosmetics: { title: 'A' }, seasonSeen: '2026-12'
  }));
  ok('migrate сохраняет новые поля',
    migrated.adDay === '2026-12-17' && migrated.adCount === 2 &&
    migrated.cosmetics.title === 'A' && migrated.seasonSeen === '2026-12', migrated);

  const base = validSave();
  ok('validate принимает новые поля', Schema.validate(Object.assign({}, base, {
    adDay: '2026-12-17', adCount: 5,
    cosmetics: { title: 'x'.repeat(200) }, seasonSeen: '2026-12'
  })));
  const badNew = [
    ['adDay > 10', { adDay: '12345678901' }],
    ['adDay не строка', { adDay: 123 }],
    ['adCount > 50', { adCount: 51 }],
    ['adCount < 0', { adCount: -1 }],
    ['adCount строкой', { adCount: '5' }],
    ['adCount дробный', { adCount: 2.5 }],
    ['cosmetics не объект', { cosmetics: [] }],
    ['cosmetics значение > 200', { cosmetics: { title: 'x'.repeat(201) } }],
    ['cosmetics значение не строка', { cosmetics: { title: 5 } }],
    ['seasonSeen не строка', { seasonSeen: 5 }],
    ['seasonSeen > 32', { seasonSeen: 'z'.repeat(33) }]
  ];
  for (const [name, patch] of badNew) {
    ok('validate отвергает: ' + name, !Schema.validate(Object.assign({}, base, patch)));
  }

  const { saveProblem } = require('../server/cloud.js');
  ok('сервер принимает additive-поля', saveProblem(Object.assign({}, base, {
    adDay: '2026-12-17', adCount: 5,
    cosmetics: { title: 'A' }, seasonSeen: '2026-12'
  }), 512 * 1024) === '');
}

/* ================= dailyPrize / старое giftStreak ================= */
{
  const { saveProblem } = require('../server/cloud.js');
  const base = validSave();
  const norm = Schema.normalize(Object.assign({}, base, {
    dailyPrize: { v: 1, lastDay: '2026-12-18', day: '4' },
    giftStreak: { v: 1, lastDay: '2026-12-18', day: 3, freezeAvailable: false }
  }));
  ok('schema: dailyPrize нормализуется, старый giftStreak сохраняется',
    norm.dailyPrize && norm.dailyPrize.v === 1 &&
    norm.dailyPrize.lastDay === '2026-12-18' && norm.dailyPrize.day === 4 &&
    norm.giftStreak && norm.giftStreak.day === 3 &&
    norm.giftStreak.freezeAvailable === false,
    { dp: norm.dailyPrize, gs: norm.giftStreak });
  ok('schema: dailyPrize с битым значением отклоняется',
    Schema.problem(Object.assign({}, base, { dailyPrize: { day: 99 } })) === 'bad_daily_prize' &&
    Schema.problem(Object.assign({}, base, { dailyPrize: { v: 1, lastDay: '2026-02-31', day: 1 } })) === 'bad_daily_prize' &&
    Schema.problem(Object.assign({}, base, { dailyPrize: { v: 1, lastDay: '2026-12-18', day: -1 } })) === 'bad_daily_prize' &&
    Schema.problem(Object.assign({}, base, { dailyPrize: [] })) === 'bad_daily_prize');
  ok('сервер: валидный dailyPrize и старый giftStreak принимаются',
    saveProblem(Object.assign({}, base, {
      dailyPrize: { v: 1, lastDay: '2026-12-18', day: 2 },
      giftStreak: { v: 1, lastDay: '2026-12-18', day: 2, freezeAvailable: true }
    }), 512 * 1024) === '');
  ok('сервер: битый dailyPrize отклоняется с save_bad_daily_prize',
    saveProblem(Object.assign({}, base, { dailyPrize: { day: 99 } }), 512 * 1024) === 'save_bad_daily_prize');
  ok('schema: старый сейв без dailyPrize валиден (поле additive)',
    Schema.validate(base) && !Schema.normalize(base).dailyPrize);
}

console.log('\n' + (fail === 0 ? 'ВСЁ ОК' : 'ЕСТЬ ОШИБКИ') + ': ' + pass + ' ок, ' + fail + ' ошибок');
process.exit(fail ? 1 : 0);
