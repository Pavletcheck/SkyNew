#!/usr/bin/env node
/* Античит/правдоподобность облачных сейвов:
 *  - server/plausibility_data.js сверяется с js/data (реальные лимиты);
 *  - честные сейвы (старт, средний, максимальный легальный, легаси без
 *    новых полей, покупка/реклама/офлайн) НЕ помечаются;
 *  - явные читы помечаются trust.suspicious, но сейв НЕ отклоняется и не
 *    теряется; исключаются из /leaderboard, PvP-пула, /economy/claim;
 *  - флаг не утекает в публичные поля; снимается при исправленном put;
 *  - индексы/reconcile/delete/name-check учитывают флаг. */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const PL = require('../server/plausibility.js');
const DATA = PL.DATA;
const { CloudStore, sha256 } = require('../server/cloud.js');
const eventsModule = require('../server/events.js');
const { createPaymentsServer } = require('../server/payments.js');

let ok = 0;
let fail = 0;
function check(name, cond, info) {
  if (cond) { ok += 1; return; }
  fail += 1;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}
function hex(bytes) { return crypto.randomBytes(bytes).toString('hex'); }
function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-anticheat-')); }
function clone(v) { return JSON.parse(JSON.stringify(v)); }
function close(server) { return new Promise(function (resolve) { try { server.close(function () { resolve(); }); } catch (e) { resolve(); } }); }
function request(port, method, pathname, body) {
  return new Promise(function (resolve, reject) {
    const data = body == null ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const req = http.request({
      host: '127.0.0.1', port: port, method: method, path: pathname,
      headers: data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}
    }, function (res) {
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        const raw = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = raw ? JSON.parse(raw) : null; } catch (e) { json = null; }
        resolve({ status: res.statusCode, json: json, raw: raw });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

/* ---------- эталонные сейвы ---------- */
function startBuildings() {
  const rows = [
    ['citadel', 20, 20, 1],
    ['gold_vein', 17, 17, 1],
    ['cloud_catcher', 24, 24, 1],
    ['training_yard', 17, 24, 1],
    ['airship', 20, 24, 1],
    ['masters_house', 24, 21, 1],
    ['masters_house', 17, 21, 1],
    ['gold_barn', 17, 27, 1],
    ['ether_storage', 24, 27, 1]
  ];
  return rows.map(function (r, i) {
    return {
      uid: i + 1, type: r[0], x: r[1], y: r[2], level: r[3],
      upTo: null, upEnd: null, upTime: 0, lastCollect: 0, stored: 0
    };
  });
}
function baseSave(over) {
  const now = Date.now();
  return Object.assign({
    v: 1,
    name: 'Игрок' + Math.floor(Math.random() * 1e9),
    playerId: hex(16),
    avatar: '',
    nameSet: true,
    createdAt: now,
    lastSeen: now,
    nextUid: 10,
    buildings: startBuildings(),
    obstacles: [],
    resources: { gold: 1000, elixir: 1000, dark: 0, gems: 100 },
    xp: 0,
    xpAwards: {},
    builders: 2,
    trophies: 0,
    heroes: {
      strazh: { level: 1, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 },
      ohotnica: { level: 0, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 },
      iskrozhrets: { level: 0, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 },
      klinok: { level: 0, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 },
      grozoderzhets: { level: 0, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 }
    },
    army: {},
    training: [],
    research: { levels: {}, spells: { levels: {}, migrated: true }, job: null },
    pve: { stars: {}, best: {}, gemStars: {}, rewarded: {}, firstGems: {} },
    stats: { attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0, collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0, defenses: 0, buildersBought: 0 },
    achievements: {},
    gemOrders: {},
    rewardLedger: {},
    shieldUntil: 0,
    quietUntil: 0,
    attackLog: [],
    defenseLog: [],
    raidSeq: 0,
    defenseStars: 0,
    raidsRepelled: 0
  }, over || {});
}
function makeMidSave() {
  const b = startBuildings();
  b[0].level = 5; // Цитадель TH5
  const add = function (type, x, y, level, upTo) {
    b.push({ uid: b.length + 1, type: type, x: x, y: y, level: level, upTo: upTo || null, upEnd: null, upTime: 0 });
  };
  // TH5 дом: в пределах лимитов Цитадели 5.
  add('yadrostrel', 0, 0, 5);
  add('yadrostrel', 4, 0, 4);
  add('arbalest_tower', 8, 0, 4);
  add('rock_thrower', 12, 0, 3);
  add('charodey_tower', 0, 6, 2);
  add('gold_vein', 4, 6, 6);
  add('gold_vein', 8, 6, 5);
  add('cloud_catcher', 12, 6, 6);
  add('cloud_catcher', 16, 6, 5);
  add('gold_barn', 0, 12, 6);
  add('ether_storage', 4, 12, 6);
  add('airship', 8, 12, 3);
  add('airship', 13, 12, 2);
  add('spell_cauldron', 0, 18, 1);
  add('troop_workshop', 4, 18, 1);
  add('sky_fortress', 8, 18, 1);
  add('masters_house', 13, 18, 1);
  add('wall', 0, 24, 5);
  add('wall', 1, 24, 5);
  add('trap_mushroom', 20, 0, 2);
  add('trap_spring', 21, 0, 2);
  return baseSave({
    name: 'СреднийЧестный',
    nextUid: b.length + 1,
    buildings: b,
    resources: { gold: 850000, elixir: 720000, dark: 12000, gems: 2400 },
    xp: 25000,
    trophies: 1450,
    heroes: {
      strazh: { level: 1, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 },
      ohotnica: { level: 1, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 },
      iskrozhrets: { level: 1, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 },
      klinok: { level: 0, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 },
      grozoderzhets: { level: 0, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 }
    },
    army: { knight: 30, velikan: 5, arbalest: 20 },
    research: { levels: { knight: 3, arbalest: 3, velikan: 2 }, spells: { levels: { lightning: 3, heal: 1 }, migrated: true }, job: null },
    pve: {
      stars: { 1: 3, 2: 2, 3: 3, 4: 1, 5: 3, 6: 2, 10: 3 },
      best: { 1: 100, 2: 95 },
      gemStars: { 1: 3, 2: 0, 3: 3 },
      rewarded: { 1: true }, firstGems: { 1: true }
    },
    stats: { attacks: 80, wins: 55, stars: 21, lootGold: 250000, lootElixir: 180000, collected: 90000, spellsUsed: 120, troopsTrained: 900, obstacles: 35, defenses: 12, buildersBought: 1 },
    achievements: { th5: 1, battles10: 1 },
    gemOrders: { 'vk-1': Date.now() }
  });
}
function makeMaxLegalSave() {
  const thDef = DATA.th[DATA.th.length - 1];
  const b = [];
  let uid = 1;
  let y = 0;
  let x = 0;
  const place = function (type, level) {
    const def = DATA.buildings[type];
    const size = def.size;
    if (x + size[0] > DATA.GRID) { x = 0; y += 4; }
    if (y + size[1] > DATA.GRID) { x = 0; y = 0; }
    b.push({ uid: uid++, type: type, x: x, y: y, level: level, upTo: null, upEnd: null, upTime: 0 });
    x += size[0] + 1;
  };
  for (const type of Object.keys(thDef.limits)) {
    if (type === 'wall') continue;
    const def = DATA.buildings[type];
    if (!def) continue;
    if (def.category === 'trap') continue;
    const limit = thDef.limits[type] || 0;
    for (let i = 0; i < limit; i++) place(type, type === 'citadel' ? 10 : def.maxLevel);
  }
  for (let i = 0; i < thDef.maxWalls; i++) place('wall', 10);
  const trapTypes = Object.keys(DATA.buildings).filter(function (t) { return DATA.buildings[t].category === 'trap'; });
  for (let i = 0; i < thDef.maxTraps; i++) {
    const t = trapTypes[i % trapTypes.length];
    place(t, DATA.buildings[t].maxLevel);
  }
  const research = { levels: {}, spells: { levels: {}, migrated: true }, job: null };
  for (const id of Object.keys(DATA.units)) {
    if (DATA.units[id].kind === 'troop') research.levels[id] = DATA.units[id].maxLevel;
  }
  for (const id of Object.keys(DATA.spells)) research.spells.levels[id] = DATA.spells[id].maxLevel;
  const stars = {};
  for (let i = 1; i <= DATA.pve.maxId; i++) stars[i] = 3;
  // Армия ровно на вместимость 4 лагерей 8 уровня = 240.
  const army = { stone_guard: 8 }; // 8 * 30 = 240
  return baseSave({
    name: 'МаксЛегальный',
    nextUid: uid,
    buildings: b,
    obstacles: [],
    resources: { gold: thDef.storageCap.gold, elixir: thDef.storageCap.elixir, dark: thDef.storageCap.dark, gems: 100000 },
    xp: 1000000,
    trophies: 100000,
    heroes: {
      strazh: { level: 10, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 },
      ohotnica: { level: 10, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 },
      iskrozhrets: { level: 10, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 },
      klinok: { level: 10, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 },
      grozoderzhets: { level: 10, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 }
    },
    army: army,
    research: research,
    pve: { stars: stars, best: {}, gemStars: {}, rewarded: {}, firstGems: {} },
    stats: { attacks: 5000, wins: 3000, stars: 150, lootGold: 100000000, lootElixir: 90000000, collected: 50000000, spellsUsed: 10000, troopsTrained: 50000, obstacles: 500, defenses: 1000, buildersBought: 3 },
    achievements: { th10: 1 },
    gemOrders: { 'vk-1': Date.now() }
  });
}
function makeLegacySave() {
  return {
    v: 1,
    name: 'СтарыйЛегаси',
    nextUid: 3,
    buildings: [
      { uid: 1, type: 'townhall', x: 20, y: 20, level: 2 },
      { uid: 2, type: 'gold_mine', x: 17, y: 17, level: 2 }
    ],
    resources: { gold: 1000, elixir: 500, dark: 0, gems: 10 },
    gemOrders: { old: 1 }
  };
}

/* ================= 1. Сверка данных с js/data ================= */
function checkDataSync() {
  const ctx = { window: { Sky: {} } };
  ctx.window.window = ctx.window;
  ctx.window.Sky.Data = {};
  ctx.Sky = ctx.window.Sky;
  vm.createContext(ctx);
  for (const f of ['js/data/buildings.js', 'js/data/traps.js', 'js/data/citadel.js', 'js/data/units.js', 'js/data/spells.js', 'js/pve/levels.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  const D = ctx.window.Sky.Data;
  const P = ctx.window.Sky.PveData;
  let mismatch = [];
  for (const id of Object.keys(D.buildings)) {
    const src = D.buildings[id];
    const dst = DATA.buildings[id];
    if (!dst || dst.maxLevel !== src.maxLevel || dst.category !== src.category ||
        dst.unlockTH !== src.unlockTH || dst.size[0] !== src.size[0] || dst.size[1] !== src.size[1] ||
        dst.th.join(',') !== src.levels.map(function (l) { return l.th || 1; }).join(',')) {
      mismatch.push('building:' + id);
    }
  }
  if (Object.keys(DATA.buildings).length !== Object.keys(D.buildings).length) mismatch.push('building_count');
  for (let i = 0; i < D.townHall.levels.length; i++) {
    const src = D.townHall.levels[i];
    const dst = DATA.th[i];
    if (!dst || dst.maxWalls !== src.maxWalls || dst.maxTraps !== src.maxTraps ||
        dst.maxBuildings !== src.maxBuildings || JSON.stringify(dst.limits) !== JSON.stringify(src.limits)) {
      mismatch.push('th:' + src.lvl);
    }
  }
  for (const id of Object.keys(D.units)) {
    const src = D.units[id];
    const dst = DATA.units[id];
    if (!dst || dst.kind !== src.kind || dst.maxLevel !== src.levels.length ||
        dst.housing !== (src.housing || 0) ||
        dst.th.join(',') !== src.levels.map(function (l) { return l.th || 1; }).join(',')) {
      mismatch.push('unit:' + id);
    }
  }
  for (const id of Object.keys(D.spells)) {
    const src = D.spells[id];
    const dst = DATA.spells[id];
    if (!dst || dst.maxLevel !== src.levels.length ||
        dst.th.join(',') !== src.levels.map(function (l) { return l.th || 1; }).join(',')) {
      mismatch.push('spell:' + id);
    }
  }
  if (DATA.pve.maxId !== P.list.length || DATA.pve.totalStars !== P.totalStars) mismatch.push('pve');
  if (DATA.GRID !== 44) mismatch.push('grid');
  check('данные plausibility_data.js совпадают с js/data (лимиты/уровни/юниты/Поход)', mismatch.length === 0, mismatch);
}

/* ================= 2. Честные сейвы не помечаются ================= */
function checkHonestSaves() {
  const cases = [
    ['стартовый сейв TH1', baseSave()],
    ['средний сейв TH5 (здания/герои/исследования/армия/Поход)', makeMidSave()],
    ['максимальный легальный сейв TH10', makeMaxLegalSave()],
    ['легаси-сейв без новых полей и со старыми id', makeLegacySave()]
  ];
  for (const [name, save] of cases) {
    const res = PL.evaluateSave(save, {});
    check('честный ' + name + ': не помечен', res.suspicious === false && res.flags.length === 0, res);
  }
  /* Покупка алмазов (paidGems), реклама и офлайн-добыча — не флаг. */
  const old = makeMidSave();
  const offline = clone(old);
  offline.resources = {
    gold: old.resources.gold + 150000,
    elixir: old.resources.elixir + 120000,
    dark: old.resources.dark + 4000,
    gems: old.resources.gems + 20
  };
  offline.xp = old.xp + 2500;
  offline.trophies = old.trophies + 300;
  const resOff = PL.evaluateSave(offline, {
    prevSave: old,
    prevUpdatedAt: new Date(Date.now() - 8 * 3600 * 1000).toISOString()
  });
  check('честный офлайн 8ч + реклама: не помечен', resOff.suspicious === false, resOff);
  const bought = clone(baseSave());
  bought.resources.gems = 1600;
  const resPaid = PL.evaluateSave(bought, {
    prevSave: baseSave(),
    prevUpdatedAt: new Date().toISOString(),
    paidGems: 1500
  });
  check('честная покупка 1500 алмазов (paidGems): не помечена', resPaid.suspicious === false, resPaid);
  /* Апгрейд Цитадели 5->6 на TH5 (upTo=6) и апгрейд здания — легальны. */
  const up = makeMidSave();
  const cit = up.buildings.find(function (b) { return b.type === 'citadel'; });
  cit.upTo = 6;
  cit.upEnd = Date.now() + 1000;
  const resUp = PL.evaluateSave(up, {});
  check('честный апгрейд Цитадели (level 5, upTo 6): не помечен', resUp.suspicious === false, resUp);
}

/* ================= 3. Читы помечаются (без отклонения) ================= */
function checkCheats() {
  const byFlag = function (save, flag, opts) {
    const res = PL.evaluateSave(save, opts || {});
    return res.suspicious && res.flags.indexOf(flag) >= 0;
  };
  {
    const s = baseSave();
    s.buildings.find(function (b) { return b.type === 'citadel'; }).level = 11;
    check('чит: Цитадель 11 > maxLevel', byFlag(s, 'building_level'));
  }
  {
    const s = baseSave();
    s.buildings.push({ uid: 50, type: 'yadrostrel', x: 0, y: 0, level: 13, upTo: null, upEnd: null });
    s.nextUid = 51;
    check('чит: башня 13 уровня на TH1 (лимит/требование Цитадели)', byFlag(s, 'building_level'));
  }
  {
    const s = baseSave({ nextUid: 101 });
    for (let i = 0; i < 100; i++) {
      s.buildings.push({ uid: 20 + i, type: 'yadrostrel', x: 0, y: 0, level: 1, upTo: null, upEnd: null });
    }
    check('чит: 100 зданий сверх лимита Цитадели', byFlag(s, 'building_limit'));
  }
  {
    const s = baseSave();
    s.buildings[0].x = 100;
    check('чит: координаты вне карты 44×44', byFlag(s, 'coords'));
  }
  {
    const s = baseSave();
    s.buildings[1].uid = s.buildings[0].uid;
    check('чит: дубли uid', byFlag(s, 'duplicate_uid'));
  }
  {
    const s = makeMaxLegalSave();
    s.resources.gold = 1e12;
    check('чит: огромное золото 1e12', byFlag(s, 'resources_implausible'));
    const s2 = makeMaxLegalSave();
    s2.resources.gems = 1e9;
    check('чит: огромные алмазы 1e9', byFlag(s2, 'resources_implausible'));
    const s3 = makeMaxLegalSave();
    s3.resources.dark = 1e9;
    check('чит: огромный мрак 1e9', byFlag(s3, 'resources_implausible'));
    const s4 = baseSave();
    s4.resources.gold = -5;
    check('чит: отрицательные ресурсы тоже ловятся валидатором', byFlag(s4, 'resources_implausible'));
  }
  {
    const s = baseSave({ xp: 999999999, trophies: 9999999 });
    check('чит: опыт 1e9 / кубки 1e7 (структурные максимумы)',
      byFlag(s, 'xp_implausible') && byFlag(s, 'trophies_implausible'));
  }
  {
    const prev = makeMidSave();
    const next = clone(prev);
    next.trophies = prev.trophies + 80000;
    const res = PL.evaluateSave(next, { prevSave: prev, prevUpdatedAt: new Date().toISOString() });
    check('чит: скачок кубков за ревизию', res.flags.indexOf('trophies_spike') >= 0, res);
    const nextXp = clone(prev);
    nextXp.xp = prev.xp + 900000;
    const resXp = PL.evaluateSave(nextXp, { prevSave: prev, prevUpdatedAt: new Date().toISOString() });
    check('чит: скачок опыта за ревизию', resXp.flags.indexOf('xp_spike') >= 0, resXp);
    const nextGems = clone(prev);
    nextGems.resources.gems = prev.resources.gems + 500000;
    const resGems = PL.evaluateSave(nextGems, { prevSave: prev, prevUpdatedAt: new Date().toISOString() });
    check('чит: скачок алмазов за ревизию', resGems.flags.indexOf('gems_spike') >= 0, resGems);
    const nextRes = clone(prev);
    nextRes.resources.gold = prev.resources.gold + 20000000;
    const resGold = PL.evaluateSave(nextRes, { prevSave: prev, prevUpdatedAt: new Date().toISOString() });
    check('чит: скачок ресурсов за ревизию', resGold.flags.indexOf('resource_spike') >= 0, resGold);
    const nextStars = clone(prev);
    nextStars.pve = { stars: {}, best: {}, gemStars: {} };
    for (let i = 1; i <= 50; i++) nextStars.pve.stars[i] = 3;
    const resStars = PL.evaluateSave(nextStars, { prevSave: prev, prevUpdatedAt: new Date().toISOString() });
    check('чит: скачок звёзд Похода за ревизию (0/17 -> 150)', resStars.flags.indexOf('stars_spike') >= 0, resStars);
  }
  {
    const s = makeMidSave();
    s.pve.stars[999] = 3;
    check('чит: звёзды Похода вне каталога', byFlag(s, 'pve_stars'));
    const s2 = makeMidSave();
    s2.heroes.strazh.level = 99;
    check('чит: уровень героя выше максимума', byFlag(s2, 'hero_level'));
    const s2b = makeMidSave();
    s2b.heroes.strazh.level = 6; // TH5, максимум = 5
    check('чит: уровень героя выше текущей Цитадели', byFlag(s2b, 'hero_level'));
    const s2c = makeMidSave();
    s2c.heroes.klinok = { level: 1, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: false, upTo: 0, upEnd: 0, upTime: 0 };
    check('чит: герой открыт раньше порога Цитадели (klinok на TH5)', byFlag(s2c, 'hero_level'));
    const s2d = makeMidSave();
    s2d.heroes.strazh.level = 4; // уровень выше 1 без Зала героев
    check('чит: прокачанный герой без Зала героев', byFlag(s2d, 'hero_level'));
    const s2e = makeMidSave();
    s2e.heroes.strazh = { level: 2, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0, upgrading: true, upTo: 5, upEnd: Date.now() + 60000, upTime: 60000 };
    check('чит: улучшение героя скачет через уровень (upTo != level+1)', byFlag(s2e, 'hero_level'));
    const s3 = makeMidSave();
    s3.research.levels.knight = 99;
    check('чит: уровень исследования выше максимума', byFlag(s3, 'research_level'));
    const s4 = makeMidSave();
    s4.army.knight = 10000;
    check('чит: армия сверх вместимости лагерей', byFlag(s4, 'army_overflow'));
    const s5 = baseSave({ nextUid: 100 });
    s5.buildings.push({ uid: 99, type: 'eagle', x: 0, y: 0, level: 1, upTo: null, upEnd: null });
    check('чит: неизвестный тип здания', byFlag(s5, 'unknown_building'));
  }
}

/* ================= 4. Интеграция CloudStore / индексы / HTTP ================= */
async function checkCloudIntegration() {
  eventsModule._setNow(Date.parse('2026-12-17T12:00:00+03:00'));
  const dir = tmpDir();
  const orders = [];
  const pending = { list: function (player) { return player === globalThis.__buyer ? orders : []; } };
  const cloud = new CloudStore({ dir: dir, pending: pending, reconcileMs: 0 });
  const honest = { player: 'web:' + hex(16), token: hex(32), name: 'ЧестныйИгрок' };
  const cheater = { player: 'web:' + hex(16), token: hex(32), name: 'ЧитерИгрок' };
  const attacker = { player: 'web:' + hex(16), token: hex(32), name: 'Атакующий' };
  for (const p of [honest, cheater, attacker]) {
    cloud.register(p.player, p.token);
  }

  /* Честный старт: виден в рейтинге/PvP, флага нет. */
  const hs = baseSave({ name: honest.name, xp: 100 });
  const hput = cloud.put(honest.player, 0, hs);
  check('cloud: честный put ok', hput.ok && hput.rev === 1, hput);
  const hrec = cloud._read(honest.player);
  check('cloud: честный без trust', !hrec.trust && !cloud.isFlagged(honest.player));
  check('cloud: честный в public/economy leaderboard',
    cloud.getLeaderboard('public', 50).players.some(function (p) { return p.name === honest.name; }) &&
    cloud.getLeaderboard('economy', 50).players.some(function (p) { return p.name === honest.name; }));
  check('cloud: честный в PvP-пуле', cloud.pvpCandidates().some(function (c) { return c.player === honest.player; }));

  /* Чит: 100 башен + кубки 9999999; сейв НЕ отклоняется. */
  const cheatSave = makeMidSave();
  cheatSave.name = cheater.name;
  cheatSave.nextUid = 200;
  for (let i = 0; i < 100; i++) {
    cheatSave.buildings.push({ uid: 100 + i, type: 'yadrostrel', x: 0, y: 0, level: 13, upTo: null, upEnd: null });
  }
  cheatSave.trophies = 9999999;
  cheatSave.resources.gold = 1e12;
  const cput = cloud.put(cheater.player, 0, cheatSave);
  check('cloud: читерский put НЕ отклонён (ok, rev=1)', cput.ok === true && cput.rev === 1, cput);
  const crec = cloud._read(cheater.player);
  check('cloud: запись помечена trust.suspicious + flags (additive)',
    crec.trust && crec.trust.suspicious === true && Array.isArray(crec.trust.flags) &&
    crec.trust.flags.indexOf('building_limit') >= 0 && crec.trust.flags.indexOf('trophies_implausible') >= 0,
    crec.trust);
  check('cloud: сейв не потерян, get возвращает его как есть',
    cloud.get(cheater.player).save.buildings.length === cheatSave.buildings.length);
  check('cloud: читер исключён из public/economy leaderboard',
    !cloud.getLeaderboard('public', 50).players.some(function (p) { return p.name === cheater.name; }) &&
    !cloud.getLeaderboard('economy', 50).players.some(function (p) { return p.name === cheater.name; }));
  check('cloud: читер исключён из PvP-пула', !cloud.pvpCandidates().some(function (c) { return c.player === cheater.player; }));
  check('cloud: peekMeta/isFlagged отражают флаг',
    cloud.peekMeta(cheater.player).suspicious === true && cloud.isFlagged(cheater.player) === true);
  check('cloud: рейтинг/публичные поля не содержат trust/suspicious/flags',
    !/trust|suspicious|"flags"|flagged/.test(JSON.stringify(cloud.getLeaderboard('public', 50))) &&
    !/trust|suspicious|"flags"|flagged/.test(JSON.stringify(cloud.getLeaderboard('economy', 50))));
  check('cloud: /get-ответ не утекает trust/flags',
    !/trust|suspicious|"flags"/.test(JSON.stringify(cloud.get(cheater.player))));

  /* Исправленный сейв снимает флаг (пересчёт доверия). */
  const fixed = baseSave({ name: cheater.name, xp: 100 });
  const fput = cloud.put(cheater.player, 1, fixed);
  check('cloud: исправленный put ok, флаг снят', fput.ok && fput.rev === 2 && !cloud._read(cheater.player).trust &&
    cloud.isFlagged(cheater.player) === false, cloud._read(cheater.player).trust);
  check('cloud: после снятия флага снова в рейтинге/PvP',
    cloud.getLeaderboard('public', 50).players.some(function (p) { return p.name === cheater.name; }) &&
    cloud.pvpCandidates().some(function (c) { return c.player === cheater.player; }));

  /* Реконсиляция с диска: внешняя запись с trust.suspicious исключается,
     name-check продолжает видеть имя; после очистки trust возвращается. */
  const extPlayer = 'web:' + hex(16);
  const extFile = path.join(dir, sha256(extPlayer) + '.json');
  const extSave = baseSave({ name: 'ВнешнийФлаг' });
  const extRecord = {
    version: 1, player: extPlayer, rev: 1, updated_at: new Date().toISOString(),
    delivered: {}, revoked: {}, save: extSave,
    trust: { suspicious: true, flags: ['building_limit'], at: new Date().toISOString(), rev: 1 }
  };
  fs.writeFileSync(extFile, JSON.stringify(extRecord));
  cloud.refreshIndex();
  check('reconcile: запись с trust.suspicious не попадает в лидерборд/PvP',
    !cloud.getLeaderboard('public', 50).players.some(function (p) { return p.name === 'ВнешнийФлаг'; }) &&
    !cloud.pvpCandidates().some(function (c) { return c.player === extPlayer; }));
  check('name-check: имя помеченного игрока всё ещё занято (индекс учитывает флаг)',
    cloud.nameTakenByOther(honest.player, 'ВнешнийФлаг') === true);
  delete extRecord.trust;
  extRecord.rev = 2;
  fs.writeFileSync(extFile, JSON.stringify(extRecord));
  cloud.refreshIndex();
  check('reconcile: после снятия trust запись вернулась в рейтинг',
    cloud.getLeaderboard('public', 50).players.some(function (p) { return p.name === 'ВнешнийФлаг'; }));

  /* Оплаченные алмазы через put (pending -> _inject) не помечаются. */
  const buyer = { player: 'web:' + hex(16), token: hex(32) };
  globalThis.__buyer = buyer.player;
  cloud.register(buyer.player, buyer.token);
  orders.push({ order_id: 'paid-1', gems: 1500, status: 'chargeable' });
  const bsave = baseSave({ name: 'Покупатель', resources: { gold: 1000, elixir: 1000, dark: 0, gems: 100 } });
  const bput = cloud.put(buyer.player, 0, bsave);
  const bget = cloud.get(buyer.player);
  check('cloud: покупка 1500 алмазов через _inject не помечает сейв',
    bput.ok && bput.credited === 1500 && bget.save.resources.gems === 1600 && !cloud.isFlagged(buyer.player),
    { bput: bput, gems: bget.save.resources.gems });

  /* deleteAll удаляет и флаг вместе с записью. */
  const del = cloud.deleteAll(cheater.player);
  check('cloud: deleteAll удаляет помеченную запись и индекс', del.ok && !cloud.isFlagged(cheater.player) &&
    !cloud.getLeaderboard('public', 50).players.some(function (p) { return p.name === cheater.name; }));

  /* HTTP: /leaderboard, PvP-подбор, /economy/claim для помеченного игрока. */
  const httpDir = tmpDir();
  const server = createPaymentsServer({
    PORT: '0', HOST: '127.0.0.1', DATA_DIR: httpDir,
    ALLOWED_ORIGINS: '*', VK_APP_ID: '1', VK_APP_SECRET: 'secret-anticheat'
  });
  await new Promise(function (resolve, reject) {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  const good = { player: 'web:' + hex(16), token: hex(32) };
  const bad = { player: 'web:' + hex(16), token: hex(32) };
  await request(port, 'POST', '/save/register', good);
  await request(port, 'POST', '/save/register', bad);
  const goodSave = baseSave({ name: 'Хороший', xp: 100 });
  const badSave = baseSave({ name: 'Плохой', xp: 100 });
  badSave.buildings[0].x = 500;
  badSave.resources.gold = 1e10;
  const goodPut = await request(port, 'POST', '/save/put', Object.assign({ rev: 0, save: goodSave }, good));
  const badPut = await request(port, 'POST', '/save/put', Object.assign({ rev: 0, save: badSave }, bad));
  check('HTTP /save/put: читерский сейв принят (200) и сохранён', goodPut.status === 200 && badPut.status === 200 && badPut.json.ok === true, badPut);
  const lb = await request(port, 'GET', '/leaderboard');
  check('HTTP /leaderboard: только честный, без флагов в полях',
    lb.status === 200 && lb.json.players.some(function (p) { return p.name === 'Хороший'; }) &&
    !lb.json.players.some(function (p) { return p.name === 'Плохой'; }) &&
    !/trust|suspicious|flags/.test(lb.raw), lb.json);
  const opp = await request(port, 'POST', '/pvp/opponent', { player: good.player, token: good.token });
  const oppName = opp.json && opp.json.opponent && opp.json.opponent.name;
  check('HTTP /pvp/opponent: помеченный не попадает в подбор', opp.status === 200 && oppName !== 'Плохой', opp.json);
  const claimGood = await request(port, 'POST', '/economy/claim', {
    player: good.player, token: good.token, key: 'level:2'
  });
  check('HTTP /economy/claim: честный получает награду уровня 2', claimGood.status === 200 && claimGood.json.ok === true &&
    claimGood.json.reward && claimGood.json.reward.gems === 2, claimGood.json);
  const claimBad = await request(port, 'POST', '/economy/claim', {
    player: bad.player, token: bad.token, key: 'level:2'
  });
  check('HTTP /economy/claim: помеченному 403 flagged', claimBad.status === 403 && claimBad.json &&
    claimBad.json.error === 'flagged', claimBad.json);
  const syncBad = await request(port, 'POST', '/economy/sync', {
    player: bad.player, token: bad.token, claims: [{ key: 'level:2' }]
  });
  check('HTTP /economy/sync: помеченному 403 flagged', syncBad.status === 403 && syncBad.json &&
    syncBad.json.error === 'flagged', syncBad.json);
  const getBad = await request(port, 'GET', '/save/get?player=' + encodeURIComponent(bad.player) + '&token=' + bad.token);
  check('HTTP /save/get: сейв помеченного читается клиентом, trust не в ответе',
    getBad.status === 200 && getBad.json.save && getBad.json.save.buildings[0].x === 500 &&
    !('trust' in getBad.json) && !/suspicious/.test(getBad.raw), getBad.json);
  await close(server);

  /* Перезапуск с диска: индекс снова строится, флаговые записи исключены. */
  const flaggedDir = tmpDir();
  const flaggedPlayer = 'web:' + hex(16);
  const flaggedFile = path.join(flaggedDir, sha256(flaggedPlayer) + '.json');
  fs.writeFileSync(flaggedFile, JSON.stringify({
    version: 1, player: flaggedPlayer, rev: 1, updated_at: new Date().toISOString(),
    delivered: {}, revoked: {}, save: baseSave({ name: 'ФлагНаДиске' }),
    trust: { suspicious: true, flags: ['coords'], at: new Date().toISOString(), rev: 1 }
  }));
  const restarted = new CloudStore({ dir: flaggedDir, reconcileMs: 0 });
  check('cloud: после перезапуска помеченная запись не попадает в рейтинг/PvP',
    restarted.isFlagged(flaggedPlayer) === true &&
    restarted.getLeaderboard('public', 50).players.length === 0 &&
    restarted.pvpCandidates().length === 0);
  try { fs.rmSync(flaggedDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  try { fs.rmSync(httpDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

(async function main() {
  try {
    checkDataSync();
    checkHonestSaves();
    checkCheats();
    await checkCloudIntegration();
  } catch (e) {
    fail++;
    console.log('  FAIL: исключение в тестах античита: ' + (e && e.stack ? e.stack : e));
  }
  if (fail) {
    console.log('\ntest_anticheat_saves: ' + ok + ' passed, ' + fail + ' failed');
    process.exit(1);
  }
  console.log('test_anticheat_saves: ' + ok + ' passed, 0 failed');
})();
