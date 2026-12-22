#!/usr/bin/env node
/*
 * validate_data.js — проверка сгенерированных данных SkyNew (без зависимостей).
 *
 *   node tools/validate_data.js
 *
 * Загружает js/data/*.js в поддельный browser-подобный `window` (window === globalThis)
 * и проверяет структуру, уровни, лимиты и балансные инварианты.
 * Код выхода: 0 — ошибок нет, 1 — есть ошибки.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DATA_DIR = path.join(__dirname, '..', 'js', 'data');
const FILES = ['buildings', 'units', 'citadel', 'spells', 'index'];
const MAX_TH = 10;

const BUILDING_IDS = [
    'citadel', 'wall', 'yadrostrel', 'arbalest_tower', 'rock_thrower', 'sky_shield',
    'charodey_tower', 'windmill', 'lightning_rod', 'bomb_thrower', 'ballista',
    'sun_lighthouse', 'gold_vein', 'cloud_catcher', 'deep_drill',
    'gold_barn', 'ether_storage', 'mrak_storage', 'airship', 'training_yard',
    'lair', 'spell_cauldron', 'dark_cauldron', 'troop_workshop',
    'sky_fortress', 'masters_house', 'heroes_hall',
];
const UNIT_IDS = [
    'knight', 'arbalest', 'velikan', 'skripun', 'gromoboy', 'dirizhablik', 'charoplet',
    'tselitel', 'sky_serpent', 'lancer', 'young_serpent', 'zemlekop', 'bes', 'kavaleriya',
    'vihrevaya', 'stone_guard', 'zaklinatelnitsa', 'flame_hound', 'valunshchik', 'frost_guard',
];
const HERO_IDS = ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets'];
const SPELL_IDS = ['lightning', 'heal', 'rage', 'jump', 'freeze', 'poison', 'curse', 'quake', 'tailwind', 'bones', 'double', 'bats'];

const SIZES = {
    citadel: [4, 4], sky_fortress: [4, 4], airship: [4, 4], heroes_hall: [3, 3],
    training_yard: [3, 3], lair: [3, 3], spell_cauldron: [3, 3],
    dark_cauldron: [3, 3], troop_workshop: [3, 3], masters_house: [2, 2],
    lightning_rod: [2, 2], sun_lighthouse: [2, 2], ballista: [3, 3],
    yadrostrel: [3, 3], arbalest_tower: [3, 3], rock_thrower: [3, 3], sky_shield: [3, 3],
    charodey_tower: [3, 3], windmill: [3, 3], bomb_thrower: [3, 3],
    gold_vein: [3, 3], cloud_catcher: [3, 3], deep_drill: [3, 3],
    gold_barn: [3, 3], ether_storage: [3, 3], mrak_storage: [3, 3],
    wall: [1, 1],
};

const CATEGORIES = ['defense', 'resource', 'storage', 'army', 'wall', 'other'];
const TARGETS = ['ground', 'air', 'both'];
const DAMAGE_TYPES = ['single', 'splash', 'push', 'beam', 'none'];
const CURRENCIES = ['gold', 'elixir', 'dark', 'gems'];

const errors = [];
const warnings = [];
let checks = 0;

function ok(condition, message) {
    checks += 1;
    if (!condition) errors.push(message);
}

function warn(condition, message) {
    if (!condition) warnings.push(message);
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => typeof v === 'number' && Number.isInteger(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// --- загрузка ---------------------------------------------------------------

const sandbox = {};
sandbox.window = sandbox; // window === globalThis, как в браузере
vm.createContext(sandbox);

for (const name of FILES) {
    const file = path.join(DATA_DIR, `${name}.js`);
    ok(fs.existsSync(file), `нет файла js/data/${name}.js`);
    if (!fs.existsSync(file)) continue;
    try {
        vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
    } catch (err) {
        errors.push(`js/data/${name}.js не выполняется: ${err.message}`);
    }
}

const Sky = sandbox.Sky;
ok(isObj(Sky) && isObj(Sky.Data), 'window.Sky.Data не создан');
const Data = (Sky && Sky.Data) || {};
const buildings = Data.buildings || {};
const units = Data.units || {};
const spells = Data.spells || {};
const townHall = Data.townHall || {};
const meta = Data.meta || {};

// --- meta -------------------------------------------------------------------

ok(meta.maxTH === MAX_TH, `meta.maxTH должен быть ${MAX_TH}, получено ${meta.maxTH}`);
ok(meta.version === 1, 'meta.version должен быть 1');
ok(Array.isArray(meta.comingSoon) && meta.comingSoon.length > 0, 'meta.comingSoon пуст');
ok(meta.comingSoon && meta.comingSoon.some((s) => /TH11/.test(String(s))), 'meta.comingSoon должен содержать TH11+');

// --- здания -----------------------------------------------------------------

const buildingIds = Object.keys(buildings);
for (const id of BUILDING_IDS) {
    ok(Object.prototype.hasOwnProperty.call(buildings, id), `здание "${id}" отсутствует`);
}
for (const id of buildingIds) {
    ok(BUILDING_IDS.includes(id), `лишнее здание "${id}"`);
}

let buildingLevelCount = 0;

for (const [key, b] of Object.entries(buildings)) {
    const tag = `buildings.${key}`;
    ok(isObj(b), `${tag}: не объект`);
    if (!isObj(b)) continue;

    ok(b.id === key, `${tag}: id "${b.id}" не совпадает с ключом`);
    ok(typeof b.name === 'string' && b.name.length > 0, `${tag}: пустое имя`);
    ok(CATEGORIES.includes(b.category), `${tag}: неверная category "${b.category}"`);
    ok(Array.isArray(b.size) && b.size.length === 2 && b.size.every((n) => isInt(n) && n > 0),
        `${tag}: size должен быть [x, y] из целых > 0`);
    if (SIZES[key]) {
        ok(Array.isArray(b.size) && b.size[0] === SIZES[key][0] && b.size[1] === SIZES[key][1],
            `${tag}: size ${JSON.stringify(b.size)} != ожидаемого ${JSON.stringify(SIZES[key])}`);
    }
    ok(isInt(b.unlockTH) && b.unlockTH >= 1 && b.unlockTH <= MAX_TH,
        `${tag}: unlockTH должен быть 1..${MAX_TH}, получено ${b.unlockTH}`);
    ok(Array.isArray(b.levels) && b.levels.length > 0, `${tag}: нет levels`);
    if (!Array.isArray(b.levels) || b.levels.length === 0) continue;

    ok(b.maxLevel === b.levels.length,
        `${tag}: maxLevel ${b.maxLevel} != количеству уровней ${b.levels.length}`);
    ok(b.levels[0].th === b.unlockTH,
        `${tag}: уровень 1 требует TH${b.levels[0].th}, а unlockTH=${b.unlockTH}`);

    let prevTh = 0;
    b.levels.forEach((lv, index) => {
        const ltag = `${tag}.levels[${index}]`;
        buildingLevelCount += 1;
        ok(isObj(lv), `${ltag}: не объект`);
        if (!isObj(lv)) return;
        ok(lv.lvl === index + 1, `${ltag}: lvl ${lv.lvl} != ${index + 1} (уровни должны идти подряд с 1)`);
        ok(isInt(lv.th) && lv.th >= 1 && lv.th <= MAX_TH, `${ltag}: th ${lv.th} вне 1..${MAX_TH}`);
        ok(lv.th >= prevTh, `${ltag}: th ${lv.th} меньше предыдущего ${prevTh} (уровни должны расти)`);
        prevTh = lv.th;
        ok(isNum(lv.hp) && lv.hp > 0, `${ltag}: hp должно быть > 0`);
        ok(isNum(lv.cost) && lv.cost >= 0, `${ltag}: cost должен быть >= 0`);
        ok(CURRENCIES.includes(lv.currency), `${ltag}: неизвестная валюта "${lv.currency}"`);
        ok(isNum(lv.time) && lv.time >= 0, `${ltag}: time должен быть >= 0`);
        if (key !== 'wall' && key !== 'masters_house') {
            ok(lv.time <= 30 * 86400, `${ltag}: time ${lv.time}с больше 30 дней`);
        }

        if (b.category === 'defense') {
            ok(isNum(lv.dps) && lv.dps >= 0, `${ltag}: dps должен быть числом >= 0`);
            if (b.damageType !== 'push') {
                ok(lv.dps > 0, `${ltag}: у обороны dps должен быть > 0`);
            }
        }
        if (b.category === 'resource') {
            ok(isNum(lv.production) && lv.production > 0, `${ltag}: production должна быть > 0`);
            ok(isNum(lv.capacity) && lv.capacity > 0, `${ltag}: capacity должна быть > 0`);
        }
        if (b.category === 'storage') {
            ok(isNum(lv.capacity) && lv.capacity > 0, `${ltag}: capacity должна быть > 0`);
        }
        if (b.category === 'army') {
            ok((isNum(lv.capacity) && lv.capacity > 0) || (isNum(lv.trainTime) && lv.trainTime > 0),
                `${ltag}: армейскому зданию нужна capacity или trainTime`);
        }
    });

    if (b.category === 'defense') {
        ok(TARGETS.includes(b.targets), `${tag}: targets "${b.targets}" не из ${TARGETS.join('/')}`);
        ok(DAMAGE_TYPES.includes(b.damageType), `${tag}: damageType "${b.damageType}" неизвестен`);
        ok(isNum(b.range) && b.range > 0, `${tag}: range должен быть > 0`);
        ok(isNum(b.minRange) && b.minRange >= 0 && b.minRange < b.range,
            `${tag}: minRange должен быть 0..range`);
        ok(isNum(b.attackSpeed) && b.attackSpeed >= 0, `${tag}: attackSpeed должен быть >= 0`);
        ok(isNum(b.splashRadius) && b.splashRadius >= 0, `${tag}: splashRadius должен быть >= 0`);
        if (b.damageType === 'splash') {
            ok(b.splashRadius > 0, `${tag}: для splash нужен splashRadius > 0`);
        }
        ok(typeof b.projectile === 'string' && b.projectile.length > 0, `${tag}: пустой projectile`);
    }

    ok(typeof b.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(b.color), `${tag}: color не hex`);
    ok(typeof b.desc === 'string' && b.desc.trim().length >= 10, `${tag}: слишком короткий desc`);

    if (key === 'wall') {
        ok(b.category === 'wall', 'buildings.wall: category должна быть "wall"');
        ok(b.size[0] === 1 && b.size[1] === 1, 'buildings.wall: size должен быть [1,1]');
        ok(b.maxLevel === 10, `buildings.wall: maxLevel должен быть 10, получено ${b.maxLevel}`);
        ok(b.levels.length === 10, `buildings.wall: ожидалось 10 уровней, получено ${b.levels.length}`);
        b.levels.forEach((lv, i) => {
            ok(lv.lvl === i + 1, `buildings.wall.levels[${i}]: lvl ${lv.lvl} != ${i + 1}`);
            ok(lv.cost > 0, `buildings.wall.levels[${i}]: cost должен быть > 0`);
            ok(lv.th >= 2 && lv.th <= MAX_TH, `buildings.wall.levels[${i}]: th ${lv.th} вне 2..${MAX_TH}`);
            ok(lv.time === 0, `buildings.wall.levels[${i}]: стены должны строиться мгновенно (time 0)`);
        });
        ok(b.levels[0].hp === 200 && b.levels[0].cost === 1000,
            'buildings.wall: 1 уровень должен быть 200 HP / 1000 (бывший 2 уровень)');
        ok(b.levels[9].hp === 5000 && b.levels[9].cost === 500000,
            'buildings.wall: 10 уровень должен быть 5000 HP / 500000');
    }
    if (key === 'citadel') {
        ok(b.levels.length === MAX_TH, `buildings.citadel: ожидалось ${MAX_TH} уровней`);
    }
}

// --- войска -----------------------------------------------------------------

const unitIds = Object.keys(units);
for (const id of [...UNIT_IDS, ...HERO_IDS]) {
    ok(Object.prototype.hasOwnProperty.call(units, id), `юнит "${id}" отсутствует`);
}
for (const id of unitIds) {
    ok(UNIT_IDS.includes(id) || HERO_IDS.includes(id), `лишний юнит "${id}"`);
}

let unitLevelCount = 0;

for (const [key, u] of Object.entries(units)) {
    const tag = `units.${key}`;
    ok(isObj(u), `${tag}: не объект`);
    if (!isObj(u)) continue;

    ok(u.id === key, `${tag}: id "${u.id}" не совпадает с ключом`);
    ok(u.kind === 'troop' || u.kind === 'hero', `${tag}: kind должен быть troop|hero`);
    ok(typeof u.name === 'string' && u.name.length > 0, `${tag}: пустое имя`);
    ok(TARGETS.includes(u.targets), `${tag}: targets "${u.targets}" неизвестен`);
    ok(isNum(u.speed) && u.speed > 0, `${tag}: speed должен быть > 0`);
    ok(isNum(u.range) && u.range >= 0, `${tag}: range должен быть >= 0`);
    ok(isNum(u.attackSpeed) && u.attackSpeed > 0, `${tag}: attackSpeed должен быть > 0`);
    ok(isInt(u.unlockTH) && u.unlockTH >= 1 && u.unlockTH <= MAX_TH,
        `${tag}: unlockTH должен быть 1..${MAX_TH}`);
    ok(typeof u.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(u.color), `${tag}: color не hex`);
    ok(typeof u.desc === 'string' && u.desc.trim().length >= 10, `${tag}: слишком короткий desc`);
    ok(Array.isArray(u.levels) && u.levels.length > 0, `${tag}: нет levels`);
    if (!Array.isArray(u.levels) || u.levels.length === 0) continue;

    if (u.kind === 'troop') {
        ok(isInt(u.housing) && u.housing > 0, `${tag}: housing должен быть > 0`);
        ok(isInt(u.unlockBarracks) && u.unlockBarracks >= 1, `${tag}: unlockBarracks должен быть >= 1`);
    } else {
        ok(u.housing === 0, `${tag}: у героя housing должен быть 0`);
    }

    ok(u.unlockTH === Math.min(...u.levels.map((l) => l.th)),
        `${tag}: unlockTH ${u.unlockTH} != минимальному th уровней`);

    let prevTh = 0;
    u.levels.forEach((lv, index) => {
        const ltag = `${tag}.levels[${index}]`;
        unitLevelCount += 1;
        ok(isObj(lv), `${ltag}: не объект`);
        if (!isObj(lv)) return;
        ok(lv.lvl === index + 1, `${ltag}: lvl ${lv.lvl} != ${index + 1}`);
        ok(isInt(lv.th) && lv.th >= u.unlockTH && lv.th <= MAX_TH,
            `${ltag}: th ${lv.th} вне ${u.unlockTH}..${MAX_TH}`);
        ok(lv.th >= prevTh, `${ltag}: th ${lv.th} меньше предыдущего ${prevTh}`);
        prevTh = lv.th;
        ok(isNum(lv.hp) && lv.hp > 0, `${ltag}: hp должно быть > 0`);
        ok(isNum(lv.cost) && lv.cost >= 0, `${ltag}: cost должен быть >= 0`);
        if (u.kind === 'hero') {
            ok(isInt(lv.costGold) && lv.costGold >= 0, `${ltag}: costGold должен быть целым >= 0`);
            ok(isInt(lv.costElixir) && lv.costElixir >= 0, `${ltag}: costElixir должен быть целым >= 0`);
            ok(lv.costGold === lv.costElixir, `${ltag}: стоимость героя делится поровну золотом и эфиром`);
            ok(lv.cost === lv.costGold + lv.costElixir, `${ltag}: cost != costGold + costElixir`);
            ok(lv.currency === 'gold+elixir', `${ltag}: у героя валюта gold+elixir`);
        } else {
            ok(CURRENCIES.includes(lv.currency), `${ltag}: неизвестная валюта "${lv.currency}"`);
        }
        ok(isNum(lv.trainTime) && lv.trainTime >= 0, `${ltag}: trainTime должен быть >= 0`);
        ok(isInt(lv.labLevel) && lv.labLevel >= 0, `${ltag}: labLevel должен быть >= 0`);

        if (key === 'tselitel') {
            ok(isNum(lv.healPerSec) && lv.healPerSec > 0, `${ltag}: healPerSec должен быть > 0`);
        } else {
            ok(isNum(lv.dps) && lv.dps > 0, `${ltag}: dps должен быть > 0`);
        }
        if (u.kind === 'troop') {
            ok(lv.trainTime === 3 + u.housing * 2,
                `${ltag}: trainTime ${lv.trainTime} != 3 + housing*2 = ${3 + u.housing * 2}`);
            ok(isInt(lv.researchTime) && lv.researchTime >= 0,
                `${ltag}: researchTime должен быть целым >= 0`);
        }
        if (u.kind === 'hero') {
            ok(lv.currency === 'gold+elixir', `${ltag}: герой должен качаться за золото и эфир (currency "gold+elixir")`);
            ok(isNum(lv.time) && lv.time >= 0, `${ltag}: time героя должен быть >= 0`);
        }
    });

    if (u.kind === 'troop') {
        const lv1 = u.levels[0];
        ok(lv1.cost > 0, `${tag}: стоимость обучения 1 уровня должна быть > 0`);
    }
}

// --- заклинания -------------------------------------------------------------

const spellIds = Object.keys(spells);
for (const id of SPELL_IDS) {
    ok(Object.prototype.hasOwnProperty.call(spells, id), `заклинание "${id}" отсутствует`);
}
for (const id of spellIds) {
    ok(SPELL_IDS.includes(id), `лишнее заклинание "${id}"`);
}

let spellLevelCount = 0;

for (const [key, s] of Object.entries(spells)) {
    const tag = `spells.${key}`;
    ok(isObj(s), `${tag}: не объект`);
    if (!isObj(s)) continue;
    ok(s.id === key, `${tag}: id не совпадает с ключом`);
    ok(typeof s.name === 'string' && s.name.length > 0, `${tag}: пустое имя`);
    ok(isInt(s.unlockTH) && s.unlockTH >= 1 && s.unlockTH <= MAX_TH, `${tag}: unlockTH вне 1..${MAX_TH}`);
    ok(s.housing === 1 || s.housing === 2, `${tag}: housing должен быть 1 или 2`);
    ok(isNum(s.radius) && s.radius > 0, `${tag}: radius должен быть > 0`);
    ok(Array.isArray(s.levels) && s.levels.length > 0, `${tag}: нет levels`);
    if (!Array.isArray(s.levels)) continue;

    s.levels.forEach((lv, index) => {
        const ltag = `${tag}.levels[${index}]`;
        spellLevelCount += 1;
        ok(lv.lvl === index + 1, `${ltag}: lvl ${lv.lvl} != ${index + 1}`);
        ok(isInt(lv.th) && lv.th >= s.unlockTH && lv.th <= MAX_TH, `${ltag}: th вне допустимого`);
        ok(isNum(lv.cost) && lv.cost > 0, `${ltag}: cost должен быть > 0`);
        ok(CURRENCIES.includes(lv.currency), `${ltag}: неизвестная валюта`);
        ok(isNum(lv.time) && lv.time > 0, `${ltag}: time должен быть > 0`);
        ok(isNum(lv.duration) && lv.duration >= 0, `${ltag}: duration должен быть >= 0`);
        const hasEffect = isNum(lv.damage) || isNum(lv.heal) || isNum(lv.factor) ||
            isNum(lv.dps) || isNum(lv.speedFactor) || isNum(lv.count) || lv.duration > 0;
        ok(hasEffect, `${ltag}: нет эффекта (damage|heal|factor|dps|speedFactor|count|duration)`);
        if (index > 0) {
            ok(isNum(lv.researchCost) && lv.researchCost > 0, `${ltag}: researchCost должен быть > 0`);
            ok(isNum(lv.researchTime) && lv.researchTime > 0, `${ltag}: researchTime должен быть > 0`);
            ok(isInt(lv.researchLab) && lv.researchLab > 0, `${ltag}: researchLab должен быть > 0`);
            const lab = buildings.troop_workshop;
            if (lab && isInt(lv.researchLab)) {
                const labMax = Math.max(0, ...lab.levels.filter((l) => l.th <= lv.th).map((l) => l.lvl));
                ok(lv.researchLab <= labMax,
                    `${ltag}: researchLab ${lv.researchLab} > доступной Мастерской ${labMax} на TH${lv.th}`);
            }
        } else {
            ok(lv.researchCost == null && lv.researchTime == null && lv.researchLab == null,
                `${ltag}: 1-й уровень не должен требовать исследования`);
        }
    });
}

// --- ратуша -----------------------------------------------------------------

ok(Array.isArray(townHall.levels), 'townHall.levels должен быть массивом');
ok(townHall.maxTH === MAX_TH, `townHall.maxTH должен быть ${MAX_TH}`);

if (Array.isArray(townHall.levels)) {
    ok(townHall.levels.length === MAX_TH, `townHall.levels: ожидалось ${MAX_TH} записей`);

    townHall.levels.forEach((th, index) => {
        const tag = `townHall.levels[${index}]`;
        const expectedLvl = index + 1;
        ok(th.lvl === expectedLvl, `${tag}: lvl ${th.lvl} != ${expectedLvl}`);
        ok(isNum(th.hp) && th.hp > 0, `${tag}: hp должно быть > 0`);
        ok(isNum(th.cost) && th.cost >= 0, `${tag}: cost должен быть >= 0`);
        ok(isNum(th.time) && th.time >= 0, `${tag}: time должен быть >= 0`);
        if (expectedLvl > 1) {
            ok(th.time > 0, `${tag}: время постройки должно быть > 0`);
            ok(th.time <= 30 * 86400, `${tag}: время ${th.time}с больше 30 дней`);
            ok(th.cost > 0, `${tag}: цена постройки должна быть > 0`);
            ok(th.wallHp > 0, `${tag}: wallHp должен быть > 0`);
            ok(th.wallCost > 0, `${tag}: wallCost должен быть > 0`);
        }
        ok(isInt(th.maxBuildings) && th.maxBuildings > 0, `${tag}: maxBuildings должен быть > 0`);
        ok(isInt(th.maxTraps) && th.maxTraps >= 0, `${tag}: maxTraps должен быть >= 0`);
        ok(isInt(th.maxWalls) && th.maxWalls >= 0, `${tag}: maxWalls должен быть >= 0`);
        ok(isObj(th.storageCap), `${tag}: storageCap должен быть объектом`);
        if (isObj(th.storageCap)) {
            ok(isNum(th.storageCap.gold) && th.storageCap.gold > 0, `${tag}: storageCap.gold > 0`);
            ok(isNum(th.storageCap.elixir) && th.storageCap.elixir > 0, `${tag}: storageCap.elixir > 0`);
        }
        ok(isInt(th.armyCap) && th.armyCap > 0, `${tag}: armyCap должен быть > 0`);
        ok(isObj(th.limits), `${tag}: limits должен быть объектом`);

        if (!isObj(th.limits)) return;

        const limitKeys = Object.keys(th.limits);
        for (const id of BUILDING_IDS) {
            ok(limitKeys.includes(id), `${tag}: limits не покрывает здание "${id}"`);
        }
        ok(limitKeys.length === BUILDING_IDS.length,
            `${tag}: в limits лишние ключи: ${limitKeys.filter((k) => !BUILDING_IDS.includes(k)).join(', ')}`);

        let total = 0;
        for (const [id, count] of Object.entries(th.limits)) {
            ok(isInt(count) && count >= 0, `${tag}: limits.${id}=${count} должен быть целым >= 0`);
            if (!isInt(count) || count < 0) continue;
            if (id === 'wall') continue; // стены считаются отдельно (maxWalls)
            total += count;
            const b = buildings[id];
            if (!b) continue;
            if (count > 0) {
                ok(b.unlockTH <= expectedLvl,
                    `${tag}: limits.${id}>0, но здание открывается на TH${b.unlockTH}`);
                const maxLvl = Math.max(0, ...b.levels.filter((l) => l.th <= expectedLvl).map((l) => l.lvl));
                ok(maxLvl > 0, `${tag}: limits.${id}>0, но на TH${expectedLvl} нет доступных уровней`);
            }
        }
        ok(total <= th.maxBuildings,
            `${tag}: сумма лимитов ${total} больше maxBuildings ${th.maxBuildings}`);
        ok(th.limits.wall === th.maxWalls,
            `${tag}: limits.wall ${th.limits.wall} != maxWalls ${th.maxWalls}`);

        // уровень лаборатории должен совпадать с доступным уровнем лаборатории
        const lab = buildings.troop_workshop;
        if (lab) {
            const labMax = Math.max(0, ...lab.levels.filter((l) => l.th <= expectedLvl).map((l) => l.lvl));
            ok(th.labLevel === labMax, `${tag}: labLevel ${th.labLevel} != доступному уровню лаборатории ${labMax}`);
        }

        // стены: HP/цена должны совпадать со стеной максимального доступного уровня
        const wall = buildings.wall;
        if (wall) {
            const available = wall.levels.filter((l) => l.th <= expectedLvl);
            if (available.length && expectedLvl > 1) {
                const best = available[available.length - 1];
                ok(th.wallHp === best.hp, `${tag}: wallHp ${th.wallHp} != HP стены ур.${best.lvl} (${best.hp})`);
                ok(th.wallCost === best.cost, `${tag}: wallCost ${th.wallCost} != цене стены ур.${best.lvl} (${best.cost})`);
            }
        }

        ok(Array.isArray(th.unlocks), `${tag}: unlocks должен быть массивом`);
        if (Array.isArray(th.unlocks)) {
            const seen = new Set();
            for (const id of th.unlocks) {
                ok(!seen.has(id), `${tag}: дубль в unlocks "${id}"`);
                seen.add(id);
                const item = buildings[id] || units[id] || spells[id];
                ok(Boolean(item), `${tag}: unlocks ссылается на неизвестный id "${id}"`);
                if (item) {
                    ok(item.unlockTH === expectedLvl,
                        `${tag}: "${id}" в unlocks, но открывается на TH${item.unlockTH}`);
                }
            }
        }
    });
}

// --- сводные проверки -------------------------------------------------------

// Единый набор валют: только gold / elixir / dark / gems.
const usedCurrencies = new Set();
for (const b of Object.values(buildings)) {
    if (b.resource) usedCurrencies.add(b.resource);
    for (const lv of b.levels || []) if (lv.currency) usedCurrencies.add(lv.currency);
}
for (const u of Object.values(units)) {
    if (u.kind === 'hero') continue; // у героев отдельная двухвалютная цена gold+elixir
    for (const lv of u.levels || []) if (lv.currency) usedCurrencies.add(lv.currency);
}
for (const s of Object.values(spells)) {
    for (const lv of s.levels || []) if (lv.currency) usedCurrencies.add(lv.currency);
}
for (const c of usedCurrencies) {
    ok(CURRENCIES.includes(c), `неизвестная валюта/ресурс "${c}"; допустимы ${CURRENCIES.join(', ')}`);
}

// Зал героев открывается с Цитадели 1 и стоит по средствам на TH1.
ok(buildings.heroes_hall && buildings.heroes_hall.unlockTH === 1,
    `buildings.heroes_hall: unlockTH должен быть 1, получено ${buildings.heroes_hall && buildings.heroes_hall.unlockTH}`);
ok(buildings.heroes_hall && buildings.heroes_hall.levels[0].th === 1,
    'buildings.heroes_hall: первый уровень должен требовать TH1');
ok(buildings.heroes_hall && buildings.heroes_hall.levels[0].cost <= 2500 &&
    buildings.heroes_hall.levels[0].time === 60 && buildings.heroes_hall.levels[0].hp === 800,
    'buildings.heroes_hall: первый уровень (цена <= 2500 эфира, 60с, 800 HP)');

// Герои: 5 новых, уровни подряд с 1, TH = max(unlockTH, lvl), эликсир.
const HERO_COUNTS = { strazh: 1, ohotnica: 3, iskrozhrets: 5, klinok: 7, grozoderzhets: 9 };
const HERO_DPS10 = { strazh: 86, ohotnica: 136, iskrozhrets: 99, klinok: 139, grozoderzhets: 162 };
const HERO_HP10 = { strazh: 1352, ohotnica: 424, iskrozhrets: 760, klinok: 894, grozoderzhets: 869 };
for (const id of HERO_IDS) {
    const hero = units[id];
    ok(Boolean(hero), `units.${id}: герой отсутствует`);
    if (!hero) continue;
    ok(hero.kind === 'hero', `units.${id}: kind должен быть "hero"`);
    ok(hero.unlockTH === HERO_COUNTS[id], `units.${id}: unlockTH ${hero.unlockTH} != ${HERO_COUNTS[id]}`);
    ok(Array.isArray(hero.levels) && hero.levels.length === 10, `units.${id}: должно быть 10 уровней`);
    hero.levels.forEach((lv, i) => {
        ok(lv.lvl === i + 1, `units.${id}.levels[${i}]: lvl ${lv.lvl} != ${i + 1}`);
        ok(lv.currency === 'gold+elixir', `units.${id}.levels[${i}]: currency должна быть "gold+elixir"`);
        ok(lv.th === Math.max(hero.unlockTH, lv.lvl), `units.${id}.levels[${i}]: th ${lv.th} != max(${hero.unlockTH}, ${lv.lvl})`);
        const expectedCost = lv.lvl <= 1 ? 0 : Math.round(townHall.levels[lv.lvl - 1].storageCap.elixir * 0.8);
        const expectedHalf = Math.floor(expectedCost / 2);
        const expectedTime = lv.lvl <= 1 ? 0 : 900 * Math.pow(2, lv.lvl - 2);
        ok(lv.cost === expectedCost, `units.${id}.levels[${i}]: cost ${lv.cost} != ${expectedCost}`);
        ok(lv.costGold === expectedHalf && lv.costElixir === expectedCost - expectedHalf,
            `units.${id}.levels[${i}]: costGold/costElixir ${lv.costGold}/${lv.costElixir} != ${expectedHalf}/${expectedCost - expectedHalf}`);
        ok(lv.time === expectedTime, `units.${id}.levels[${i}]: time ${lv.time} != ${expectedTime}`);
    });
    ok(hero.levels[0].cost === 0 && hero.levels[0].costGold === 0 && hero.levels[0].costElixir === 0,
        `units.${id}: 1 уровень должен открываться бесплатно (cost 0)`);
    ok(hero.levels[9].dps === HERO_DPS10[id] && hero.levels[9].hp === HERO_HP10[id],
        `units.${id}: lvl10 DPS/HP ${hero.levels[9].dps}/${hero.levels[9].hp} != ${HERO_DPS10[id]}/${HERO_HP10[id]}`);
    ok(hero.ability && hero.ability.name && hero.passive && hero.passive.name,
        `units.${id}: должны быть описаны пассивка и способность`);
    ok(hero.levels[1] && hero.levels[1].cost === 6800 &&
        hero.levels[1].costGold === 3400 && hero.levels[1].costElixir === 3400,
        `units.${id}: переход 1→2 должен стоить 3400 золота и 3400 эфира`);
}

// Небесная крепость открывается с Цитадели 4; Тренировочный двор 3 ур. — со 2-й.
ok(buildings.sky_fortress && buildings.sky_fortress.unlockTH === 4 &&
    buildings.sky_fortress.levels[0] && buildings.sky_fortress.levels[0].th === 4,
    'buildings.sky_fortress: должен открываться на Цитадели 4');
const yardL3 = buildings.training_yard && buildings.training_yard.levels.find((l) => l.lvl === 3);
ok(yardL3 && yardL3.th >= 2, 'buildings.training_yard: 3 уровень требует Цитадель 2');

for (const id of ['yadrostrel', 'arbalest_tower', 'rock_thrower', 'sky_shield', 'charodey_tower',
    'lightning_rod', 'bomb_thrower', 'ballista', 'sun_lighthouse', 'windmill']) {
    ok(buildings[id] && buildings[id].category === 'defense', `buildings.${id}: ожидалась оборона`);
}
for (const id of ['gold_vein', 'cloud_catcher', 'deep_drill']) {
    ok(buildings[id] && buildings[id].category === 'resource', `buildings.${id}: ожидался добытчик`);
}
for (const id of ['gold_barn', 'ether_storage', 'mrak_storage']) {
    ok(buildings[id] && buildings[id].category === 'storage', `buildings.${id}: ожидался склад`);
}

// «Рыцарь»: заказчик просил ровно 10 DPS на 1 ур. и 13 на 2 ур.
const knight = units.knight;
if (knight && Array.isArray(knight.levels)) {
    ok(knight.levels[0].dps === 10, `knight: DPS 1 ур. должен быть 10, получено ${knight.levels[0].dps}`);
    ok(knight.levels[1] && knight.levels[1].dps === 13,
        `knight: DPS 2 ур. должен быть 13, получено ${knight.levels[1] && knight.levels[1].dps}`);
}

// TH10 должен качаться 3 дня, как в таблице (без сжатия ×0.12)
const th10 = townHall.levels && townHall.levels[9];
if (th10) {
    ok(th10.time === 259200, `TH10: время ${th10.time}с должно быть 259200 (3 дня)`);
}

// --- реальные времена из таблицы (TH1–10, без сжатия) -----------------------
const TH_TIME_EXPECTED = [0, 10, 1800, 10800, 21600, 43200, 64800, 86400, 172800, 259200];
townHall.levels.forEach((th, i) => {
    ok(th.time === TH_TIME_EXPECTED[i],
        `townHall.levels[${i}]: time ${th.time} != ${TH_TIME_EXPECTED[i]} (таблица)`);
});

const TIME_SAMPLES = {
    yadrostrel: [5, 30, 120, 1200, 1800, 3600, 7200, 10800, 12600, 14400, 16200, 18000, 21600],
    arbalest_tower: [15, 120, 1200, 3600, 5400, 7200, 10800, 14400, 18000, 21600, 25200, 28800, 36000],
    rock_thrower: [1800, 3600, 7200, 10800, 21600, 28800, 43200, 64800],
    gold_vein: [5, 15, 60, 120, 300, 900, 1800, 3600, 5400, 7200, 10800, 14400, 18000],
    gold_barn: [10, 120, 300, 900, 1800, 3600, 7200, 10800, 14400, 18000, 21600],
    airship: [60, 300, 1800, 7200, 21600, 43200, 172800, 259200],
    training_yard: [10, 15, 120, 1800, 7200, 14400, 21600, 43200, 86400, 129600, 172800, 345600],
    troop_workshop: [60, 1800, 7200, 14400, 28800, 57600, 86400, 151200],
};
for (const [id, expected] of Object.entries(TIME_SAMPLES)) {
    const b = buildings[id];
    if (!b) continue;
    b.levels.slice(0, expected.length).forEach((lv, i) => {
        ok(lv.time === expected[i],
            `buildings.${id}.levels[${i}]: time ${lv.time} != ${expected[i]} (таблица)`);
    });
}

// Стены остаются мгновенными: в CSV времени улучшения стен нет.
buildings.wall.levels.forEach((lv, i) => {
    ok(lv.time === 0, `buildings.wall.levels[${i}]: стена должна быть мгновенной`);
});

// Герои: время улучшения ×2 за уровень (15 мин × 2^(N−2)).
for (const id of HERO_IDS) {
    const hero = units[id];
    if (!hero) continue;
    ok(hero.levels[0].time === 0, `units.${id}.levels[0]: открытие героя мгновенное`);
    ok(hero.levels[1] && hero.levels[1].time === 900,
        `units.${id}.levels[1]: время ${hero.levels[1] && hero.levels[1].time} != 900`);
    ok(hero.levels[9] && hero.levels[9].time === 230400,
        `units.${id}.levels[9]: время ${hero.levels[9] && hero.levels[9].time} != 230400 (64ч)`);
}

// Исследования: время из «Research Time» таблицы.
const knightUnit = units.knight;
if (knightUnit) {
    ok(knightUnit.levels[1] && knightUnit.levels[1].researchTime === 1800,
        `units.knight.levels[1]: researchTime ${knightUnit.levels[1] && knightUnit.levels[1].researchTime} != 1800`);
    ok(knightUnit.levels[6] && knightUnit.levels[6].researchTime === 43200,
        `units.knight.levels[6]: researchTime != 43200 (12ч)`);
}
const sky_serpentUnit = units.sky_serpent;
if (sky_serpentUnit) {
    ok(sky_serpentUnit.levels[4] && sky_serpentUnit.levels[4].researchTime === 259200,
        `units.sky_serpent.levels[4]: researchTime != 259200 (3д)`);
}

// ничего из TH11+ не просочилось
for (const [id, b] of Object.entries(buildings)) {
    ok(b.unlockTH <= MAX_TH, `${id}: открывается на TH${b.unlockTH} > ${MAX_TH}`);
}
for (const [id, u] of Object.entries(units)) {
    ok(u.unlockTH <= MAX_TH, `${id}: открывается на TH${u.unlockTH} > ${MAX_TH}`);
    for (const lv of u.levels) {
        ok(lv.th <= MAX_TH, `${id}: уровень ${lv.lvl} требует TH${lv.th}`);
    }
}

// --- отчёт ------------------------------------------------------------------

const unitCount = Object.keys(units).length;
const spellCount = Object.keys(spells).length;
const buildingCount = Object.keys(buildings).length;

console.log('SkyNew data validation');
console.log('  файлы: js/data/{' + FILES.join(',') + '}.js');
console.log(`  зданий: ${buildingCount} (${buildingLevelCount} уровней)`);
console.log(`  юнитов: ${unitCount} (${unitLevelCount} уровней, вкл. героев ${HERO_IDS.length})`);
console.log(`  заклинаний: ${spellCount} (${spellLevelCount} уровней)`);
console.log(`  TH: ${Array.isArray(townHall.levels) ? townHall.levels.length : 0}`);
console.log(`  проверок: ${checks}`);

if (warnings.length) {
    console.log(`\nПРЕДУПРЕЖДЕНИЯ (${warnings.length}):`);
    for (const w of warnings) console.log('  ~ ' + w);
}

if (errors.length) {
    console.log(`\nОШИБКИ (${errors.length}):`);
    for (const e of errors) console.log('  x ' + e);
    console.log('\nРЕЗУЛЬТАТ: FAIL');
    process.exit(1);
} else {
    console.log('\nРЕЗУЛЬТАТ: OK, 0 ошибок');
}
