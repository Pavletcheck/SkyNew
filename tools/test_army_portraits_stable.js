/* Карточки войск в панели армии: при найме войска/изменении счётчиков
 * карточки обновляются на месте, не пересоздавая <img> портретов (иначе на
 * секунду мелькал старый canvas-портрет). Плюс кэш уже загруженных иконок
 * для очереди/шаблонов. node tools/test_army_portraits_stable.js */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const panels = fs.readFileSync(path.join(ROOT, 'js', 'ui', 'panels.js'), 'utf8');
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL: ' + name + (extra === undefined ? '' : ' ' + JSON.stringify(extra)));
}

ok('есть кэш загруженных 3D-иконок войск (loadedUnitIcons/unitIconReady)',
  /const loadedUnitIcons = new Set\(\)/.test(panels) &&
  /function unitIconReady\(id\)/.test(panels) &&
  /loadedUnitIcons\.add\(img\.getAttribute\('src'\)\)/.test(panels) &&
  /loadedUnitIcons\.delete\(img\.getAttribute\('src'\)\)/.test(panels));

ok('renderTroops обновляет карточки на месте при том же списке войск',
  /function refreshTroopCard\(card, u\)/.test(panels) &&
  /const cards = grid\.querySelectorAll\('\.unit-card'\)/.test(panels) &&
  /if \(sameCards\) \{[\s\S]{0,120}refreshTroopCard\(cards\[i\], u\)/.test(panels));

{
  const start = panels.indexOf('function renderTroops()');
  const end = panels.indexOf('function renderQueue()');
  const src = panels.slice(start, end);
  const sameIdx = src.indexOf('if (sameCards)');
  const rebuildIdx = src.indexOf('grid.innerHTML = list.map(troopCardHTML)');
  ok('renderTroops: ветка refreshTroopCard стоит до полной пересборки HTML',
    start > 0 && sameIdx > 0 && rebuildIdx > 0 && sameIdx < rebuildIdx,
    { sameIdx, rebuildIdx });
  ok('renderTroops: список/замок меняются — пересборка остаётся',
    /sameCards = false/.test(src) && /troopCardModel\(list\[i\]\)\.locked/.test(src));
}

ok('карточка войск сразу помечает has-img для уже загруженной иконки',
  /class="uc-art' \+ \(unitIconReady\(u\.id\) \? ' has-img' : ''\)/.test(panels));
ok('очередь и шаблоны тоже используют has-img для загруженных иконок',
  /class="q-art' \+ \(unitIconReady\(t\.unitId\) \? ' has-img' : ''\)/.test(panels) &&
  /class="preset-ico' \+ \(unitIconReady\(id\) \? ' has-img' : ''\)/.test(panels));

ok('refreshTroopCard обновляет счётчик, уровень, цену, замок и кнопки без img',
  /function refreshTroopCard[\s\S]{0,1600}\.uc-count[\s\S]{0,1400}\.uc-lvl[\s\S]{0,1400}\.uc-cost[\s\S]{0,1400}\.uc-add/.test(panels) &&
  !/refreshTroopCard[\s\S]{0,1600}uc-unit-img/.test(panels.slice(
    panels.indexOf('function refreshTroopCard'), panels.indexOf('function armyUnits')) || ''));

console.log('test_army_portraits_stable: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
