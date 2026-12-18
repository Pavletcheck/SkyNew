#!/usr/bin/env node
/* Генератор server/plausibility_data.js из js/data (клиентские таблицы —
   единственный источник правды по лимитам/уровням). Запуск:
   node tools/gen_plausibility_data.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const ctx = { window: { Sky: {} } };
ctx.window.window = ctx.window;
ctx.window.Sky.Data = {};
ctx.Sky = ctx.window.Sky;
vm.createContext(ctx);
for (const f of [
  'js/data/buildings.js', 'js/data/traps.js', 'js/data/citadel.js',
  'js/data/units.js', 'js/data/spells.js', 'js/pve/levels.js'
]) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
}
const D = ctx.window.Sky.Data;
const buildings = {};
for (const id of Object.keys(D.buildings).sort()) {
  const b = D.buildings[id];
  buildings[id] = {
    maxLevel: b.maxLevel,
    unlockTH: b.unlockTH,
    size: b.size,
    category: b.category,
    resource: b.resource || null,
    th: b.levels.map(function (l) { return l.th || 1; }),
    /* Ёмкость склада по уровням (0 для не-складов) — для серверного
       расчёта награды подарка дня без доверия клиенту. */
    capacity: b.levels.map(function (l) { return l.capacity || 0; })
  };
}
const th = D.townHall.levels.map(function (l) {
  return {
    lvl: l.lvl,
    maxBuildings: l.maxBuildings,
    maxTraps: l.maxTraps,
    maxWalls: l.maxWalls,
    armyCap: l.armyCap,
    storageCap: l.storageCap,
    limits: l.limits
  };
});
const units = {};
for (const id of Object.keys(D.units).sort()) {
  const u = D.units[id];
  units[id] = {
    kind: u.kind,
    maxLevel: u.levels.length,
    unlockTH: u.unlockTH,
    housing: u.housing || 0,
    th: u.levels.map(function (l) { return l.th || 1; })
  };
}
const spells = {};
for (const id of Object.keys(D.spells).sort()) {
  const s = D.spells[id];
  spells[id] = {
    maxLevel: s.levels.length,
    th: s.levels.map(function (l) { return l.th || 1; })
  };
}
const P = ctx.window.Sky.PveData;
const data = {
  GRID: 44,
  buildings: buildings,
  th: th,
  units: units,
  spells: spells,
  pve: { maxId: P.list.length, totalStars: P.totalStars }
};
const out = '/* AUTO-GENERATED из js/data (buildings/traps/citadel/units/spells/pve) для server/plausibility.js.\n' +
  ' * Не редактировать вручную: сверяется tools/test_anticheat_saves.js. */\n' +
  "'use strict';\nmodule.exports = " + JSON.stringify(data, null, 2) + ';\n';
fs.writeFileSync(path.join(ROOT, 'server', 'plausibility_data.js'), out, 'utf8');
console.log('plausibility_data.js: buildings=' + Object.keys(buildings).length +
  ' th=' + th.length + ' units=' + Object.keys(units).length +
  ' spells=' + Object.keys(spells).length + ' pve=' + data.pve.maxId + '/' + data.pve.totalStars);
