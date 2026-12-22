/* SkyNew — Небесная крепость: видимость, вместимость 20, казна войны и гарнизон.
 * node tools/test_fortress.js */
'use strict';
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
  'js/core/state.js'
];
for (const f of files) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });

const Sky = ctx.window.Sky;
const S = Sky.State;
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) pass++;
  else { fail++; console.log('  FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); }
}

const def = Sky.Data.buildings.sky_fortress;
ok('крепость: не скрыта из магазина', !!def && def.hidden !== true, def && def.hidden);
ok('крепость: своё название и описание с 20 местами',
  !!def && def.name === 'Небесная крепость' && /20 мест/.test(def.desc || ''),
  def && { name: def.name, desc: def.desc });
ok('крепость: вместимость 20 на всех уровнях',
  !!def && def.levels.every(l => l.capacity === 20),
  def && def.levels.map(l => l.capacity));

S.newGame();
S.game.obstacles = [];
const th = S.game.buildings.find(b => b.type === 'citadel');
th.level = 2;
ok('крепость: на 2-й Цитадели ещё закрыта', S.unlocked('sky_fortress') === false);
ok('крепость: лимит 0 на TH2', S.limitOf('sky_fortress') === 0, S.limitOf('sky_fortress'));
th.level = 3;
ok('крепость: на 3-й Цитадели ещё закрыта', S.unlocked('sky_fortress') === false && S.limitOf('sky_fortress') === 0);
th.level = 4;
ok('крепость: открывается с 4-й Цитадели', S.unlocked('sky_fortress') === true && def.unlockTH === 4 && def.levels[0].th === 4);
ok('крепость: лимит 1 на TH4', S.limitOf('sky_fortress') === 1, S.limitOf('sky_fortress'));
const placed = S.place('sky_fortress', 2, 2, true);
ok('крепость: ставится на базу', placed.ok && placed.building && placed.building.level === 1, placed);
const fort = placed.building;
ok('крепость: capacity() = 20', S.fortressCapacity(fort) === 20);

/* Гарнизон: только известные войска, сумма housing */
fort.garrison = { knight: 3, arbalest: 2, unknown_unit: 9 };
ok('крепость: garrison фильтрует неизвестные войска',
  JSON.stringify(S.fortressGarrison(fort)) === JSON.stringify({ knight: 3, arbalest: 2 }),
  S.fortressGarrison(fort));
ok('крепость: занятые места считаются по housing', S.fortressUsed(fort) === 5, S.fortressUsed(fort));

/* Казна войны: полный сбор */
S.game.resources.gold = 0;
S.game.resources.elixir = 0;
S.game.resources.dark = 0;
S.game.resources.gems = 100;
fort.spoils = { gold: 500, elixir: 200, dark: 0, gems: 25 };
const collectedBefore = (S.game.stats && S.game.stats.collected) || 0;
const r1 = S.collectFortress(fort.uid);
ok('казна: забирает все ресурсы и алмазы', r1.ok === true &&
  r1.got.gold === 500 && r1.got.elixir === 200 && r1.got.gems === 25,
  r1);
ok('казна: ресурсы и алмазы начислены игроку',
  S.amount('gold') === 500 && S.amount('elixir') === 200 && S.amount('gems') === 125,
  { gold: S.amount('gold'), elixir: S.amount('elixir'), gems: S.amount('gems') });
ok('казна: spoils очищены после сбора', !fort.spoils || Object.keys(fort.spoils).length === 0, fort.spoils);
ok('казна: собранное учтено в статистике', ((S.game.stats && S.game.stats.collected) || 0) > collectedBefore);
const r2 = S.collectFortress(fort.uid);
ok('казна: повторный сбор пустой казны', r2.ok === false && /Казна пуста/.test(r2.error || ''), r2);

/* Частичный сбор: склады полны, остаток остаётся в крепости */
const capGold = S.capacity('gold');
S.game.resources.gold = capGold - 100;
S.game.resources.elixir = 0;
S.game.resources.dark = 0;
S.game.resources.gems = 0;
fort.spoils = { gold: 500, elixir: 100, dark: 0, gems: 5 };
const r3 = S.collectFortress(fort.uid);
ok('казна: частичный сбор из-за лимита склада',
  r3.ok === true && r3.got.gold === 100 && r3.left.gold === 400 &&
  r3.got.elixir === 100 && r3.got.gems === 5,
  r3);
ok('казна: остаток золота сохранён в крепости',
  fort.spoils && fort.spoils.gold === 400 && !fort.spoils.elixir && !fort.spoils.gems,
  fort.spoils);
S.game.resources.gold = 0;
const r4 = S.collectFortress(fort.uid);
ok('казна: остаток забирается, когда появляется место',
  r4.ok === true && r4.got.gold === 400 && S.amount('gold') === 400 &&
  (!fort.spoils || Object.keys(fort.spoils).length === 0),
  { r4, gold: S.amount('gold'), spoils: fort.spoils });

/* Полные склады: награда не пропадает */
S.game.resources.gold = S.capacity('gold');
fort.spoils = { gold: 123 };
const r5 = S.collectFortress(fort.uid);
ok('казна: при полных складах остаётся в крепости',
  r5.ok === false && /Склады полны/.test(r5.error || '') &&
  fort.spoils && fort.spoils.gold === 123, { r5, spoils: fort.spoils });

/* Недоступный ресурс (мрак на TH2) тоже не теряется */
S.game.resources.gold = 0;
fort.spoils = { gold: 100, dark: 40 };
const r6 = S.collectFortress(fort.uid);
ok('казна: недоступный склад не теряет награду',
  r6.ok === true && r6.got.gold === 100 && r6.left.dark === 40 &&
  fort.spoils && fort.spoils.dark === 40 && !fort.spoils.gold,
  { r6, spoils: fort.spoils });

/* Продажа крепости запрещена */
const sold = S.sell(fort.uid);
ok('крепость: продать нельзя', sold.ok === false && S.byUid(fort.uid) === fort, sold);

/* Тренировочный двор 3 ур. недоступен на Цитадели 1 */
{
  const ty = Sky.Data.buildings.training_yard.levels.find(l => l.lvl === 3);
  ok('двор: 3 уровень требует Цитадель 2', ty && ty.th === 2, ty);
  S.newGame();
  const tyb = S.game.buildings.find(b => b.type === 'training_yard');
  tyb.level = 2; tyb.upTo = null; tyb.upEnd = null; tyb.upTime = 0;
  S.game.resources.elixir = 10000;
  const up = S.upgrade(tyb.uid);
  ok('двор: на Цитадели 1 улучшение до 3 ур. запрещено',
    up.ok === false && /Цитадель 2/.test(up.error || ''), up);
}

console.log('test_fortress: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
