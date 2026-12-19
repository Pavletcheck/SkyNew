/* Проверки: заставка загрузки PvE + предзагрузка ассетов базы, герои +50%,
   увеличенные карточки в ленте боя. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const manifest = JSON.parse(read('assets3d/manifest.json'));

let pass = 0, fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}

{
  const ctx = {
    console, setTimeout, clearTimeout,
    window: null,
    document: {
      createElement: () => ({ getContext: () => null }),
      addEventListener: () => {}
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('js/core/assets.js'), ctx, { filename: 'js/core/assets.js' });
  const A = ctx.window.Sky.Assets;
  A.manifest = manifest;
  A._types = A._buildTypes(manifest);
  A._units = A._buildUnits(manifest);

  let captured = null, optsSeen = null;
  const realPreload = A.preload;
  A.preload = function (paths, opts) {
    captured = paths.slice();
    optsSeen = opts || null;
    return Promise.resolve({ total: paths.length, loaded: paths.length });
  };

  const enemy = {
    buildings: [
      { type: 'citadel', level: 2 },
      { type: 'heroes_hall', level: 1 },
      { type: 'yadrostrel', level: 3 },
      { type: 'gold_vein', level: 1 }
    ],
    walls: [
      { type: 'wall', level: 1, wall: true },
      { type: 'wall', level: 1, wall: true }
    ],
    heroes: [{ id: 'strazh', level: 2 }]
  };
  const p = A.preloadBattleBase(enemy, { onProgress: function () {} });
  ok('preloadBattleBase возвращает Promise и вызывает Assets.preload с onProgress',
    p && typeof p.then === 'function' && Array.isArray(captured) &&
    captured.length > 0 && optsSeen && typeof optsSeen.onProgress === 'function',
    { n: captured && captured.length, opts: optsSeen });

  const cit = manifest.citadel.levels['2'].files.main.path;
  const cannon = manifest.yadrostrel.levels['3'].files.ang000.path;
  const vein = manifest.gold_vein.levels['1'].files.fill050.path;
  const wallPaths = Object.keys(manifest.wall.levels['1'].files)
    .map(k => manifest.wall.levels['1'].files[k].path);
  const heroPaths = A._collectUnitTierPaths('strazh', 2, ['idle', 'walk']);
  const heroAtk = A._collectUnitTierPaths('strazh', 2, ['attack', 'death']);
  ok('preloadBattleBase: здания базы (Цитадель 2, Пушка 3 ang000, жила fill050)',
    captured.includes(cit) && captured.includes(cannon) && captured.includes(vein),
    { cit: captured.includes(cit), cannon: captured.includes(cannon), vein: captured.includes(vein) });
  ok('preloadBattleBase: стены — все формы стыков уровня',
    wallPaths.length > 2 && wallPaths.every(x => captured.includes(x)),
    { wallCount: wallPaths.length, got: captured.filter(x => /\/wall\/lvl01\//.test(x)).length });
  ok('preloadBattleBase: защитники — idle/walk, без attack/death',
    heroPaths.every(x => captured.includes(x)) &&
    heroPaths.length > 0 && !heroAtk.some(x => captured.includes(x)),
    { idleWalk: heroPaths.length, atkIn: heroAtk.filter(x => captured.includes(x)).length });
  ok('preloadBattleBase: все собранные пути существуют и без дублей',
    new Set(captured).size === captured.length &&
    captured.every(x => fs.existsSync(path.join(ROOT, x))),
    { n: captured.length });
  const empty = A.preloadBattleBase({ buildings: [], walls: [], heroes: [] });
  ok('preloadBattleBase: пустая база не зависает', empty && typeof empty.then === 'function');
  A.preload = realPreload;
}

{
  const campaign = read('js/pve/campaign.js');
  ok('PvE-старт: заставка Sky.Airship.show и предзагрузка базы через preloadBattleBase',
    /Sky\.Airship\.show\('Дирижабль летит к острову…'\)/.test(campaign) &&
    /A\.preloadBattleBase\(base/.test(campaign) &&
    /splash\.update\('Дирижабль летит к острову… '/.test(campaign) &&
    /splash\.hide\(\)/.test(campaign) &&
    /Promise\.race\(\[job\.then/.test(campaign) &&
    /MAX_PRELOAD_MS = 7000/.test(campaign) &&
    /MIN_SPLASH_MS = 700/.test(campaign) &&
    /splashBusy/.test(campaign));
  ok('PvE-старт: при отсутствии ассетов/заставки бой запускается без блокировки',
    /if \(!canSplash\) \{\s*launch\(\);\s*return \{ ok: true, level: lv \};/.test(campaign));
}

{
  const battle = read('js/battle/battle.js');
  const village = read('js/village/village.js');
  const css = read('css/style.css');
  ok('герои в бою на 50% крупнее: рендер масштабируется на 1.5 вокруг якоря',
    /const heroScale = \(u\.def && u\.def\.kind === 'hero'\) \? 1\.5 : 1;/.test(battle) &&
    /if \(heroScale !== 1\) ctx\.scale\(heroScale, heroScale\);/.test(battle));
  ok('герои в деревне (патруль) тоже на 50% крупнее',
    /const heroScale = u\.hero \? 1\.5 : 1;/.test(village) &&
    /if \(heroScale !== 1\) ctx\.scale\(heroScale, heroScale\);/.test(village));
  ok('карточки в ленте боя увеличены и арт сдвинут ниже значков',
    /\.troop-card \{\s*position: relative;\s*width: 78px; min-width: 78px; height: 100px;/.test(css) &&
    /\.troop-card canvas \{ position: absolute; top: 14px;/.test(css) &&
    /\.troop-card \.uc-unit-img \{ position: absolute; top: 14px;/.test(css) &&
    /const artSize = compact \? '58px' : '68px';/.test(battle) &&
    /const artTop = compact \? '10px' : '14px';/.test(battle) &&
    /card\.style\.width = isHero \? '84px' : '64px';/.test(battle) &&
    /card\.style\.height = '94px';/.test(battle) &&
    /card\.style\.width = '92px';/.test(battle) &&
    /card\.style\.height = '108px';/.test(battle) &&
    /heroLabel\.style\.bottom = compact \? '20px' : '24px';/.test(battle) &&
    /hint\.style\.bottom = 'calc\(136px \+ var\(--safe-b\)\)';/.test(battle));
}

if (fail) {
  console.log('test_battle_loading: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_battle_loading: ' + pass + ' passed, 0 failed');
