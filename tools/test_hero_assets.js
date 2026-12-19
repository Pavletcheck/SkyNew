/* Герои на 3D-спрайтах: манифест, стартовая предзагрузка только открытых
   героев (idle/walk), метаданные анимаций и fallback при ошибке кадра. */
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

const HEROES = ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets'];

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
  ok('assets.js загружает Sky.Assets', !!A);

  A.manifest = manifest;
  A._units = A._buildUnits(manifest);
  A._types = Object.create(null);

  const allHero = Object.keys(A._units).filter(k => HEROES.indexOf(k) >= 0);
  ok('манифест: 5 новых героев в units, старых king/queen/prince нет',
    allHero.length === 5 && HEROES.every(id => !!A._units[id]) &&
    !A._units.king && !A._units.queen && !A._units.prince, allHero);

  const frameCount = HEROES.reduce((n, id) => n + A._collectUnitTierPaths(id, 1).length, 0);
  ok('манифест: 704 кадра героев (144/144/144/144/128), все файлы существуют и < 96 КБ',
    frameCount === 704, frameCount);
  let existsOk = true, sizeOk = true, maxSize = 0;
  for (const id of HEROES) {
    for (const p of A._collectUnitTierPaths(id, 1)) {
      const f = path.join(ROOT, p);
      if (!fs.existsSync(f)) { existsOk = false; continue; }
      const st = fs.statSync(f).size;
      if (st > maxSize) maxSize = st;
      if (st <= 0 || st > 96 * 1024) sizeOk = false;
    }
  }
  ok('ассеты героев: все 704 WebP на месте, размер в пределах runtime-кэша SW',
    existsOk && sizeOk, { existsOk, sizeOk, maxSize });

  const heroesNew = manifest.heroes_new && manifest.heroes_new.heroes;
  ok('манифест heroes_new: 5 героев по 2 WebP (иконка + портрет)',
    !!heroesNew && HEROES.every(id => {
      const h = heroesNew[id];
      return h && h.icon && h.portrait &&
        fs.existsSync(path.join(ROOT, h.icon)) && fs.existsSync(path.join(ROOT, h.portrait));
    }));

  // Стартовая предзагрузка: только открытые герои и только idle/walk.
  const closed = A._collectArmyPaths({ heroes: { strazh: { level: 0 }, klinok: { level: 0 } } });
  ok('_collectArmyPaths: закрытые герои не предзагружаются на старте', closed.length === 0,
    closed.length);

  const open = A._collectArmyPaths({ heroes: { strazh: { level: 2 }, ohotnica: { level: 0 } } });
  const openStr = open.join('\n');
  ok('_collectArmyPaths: открытый герой — только idle/walk (64 кадра), без attack/death',
    open.length === 64 &&
    open.every(p => p.indexOf('assets3d/units/strazh/t01/') === 0) &&
    !/ohotnica/.test(openStr) && !/\/attack\//.test(openStr) && !/\/death\//.test(openStr),
    { n: open.length, sample: open.slice(0, 2) });

  const groz = A._collectArmyPaths({ heroes: { grozoderzhets: { level: 1 } } });
  ok('_collectArmyPaths: у Грозодержца walk=4 (48 кадров idle+walk)',
    groz.length === 48 && groz.filter(p => /\/walk\//.test(p)).length === 32, groz.length);

  const metaIdle = A.unitAnimMeta('grozoderzhets', 1, 'idle');
  const metaWalk = A.unitAnimMeta('grozoderzhets', 1, 'walk');
  const metaAtk = A.unitAnimMeta('strazh', 1, 'attack');
  ok('unitAnimMeta: count/fps/loop берутся из манифеста (walk 4 @10, idle 2 @5, attack 5 @12)',
    metaIdle && metaIdle.count === 2 && metaIdle.fps === 5 && metaIdle.loop === true &&
    metaWalk && metaWalk.count === 4 && metaWalk.fps === 10 && metaWalk.loop === true &&
    metaAtk && metaAtk.count === 5 && metaAtk.fps === 12 && metaAtk.loop === false,
    { metaIdle, metaWalk, metaAtk });

  const wp = A._units.strazh.tiers['1'].anims.idle.frames[0];
  A._failed[wp] = 1;
  ok('unitFrameFailed: помеченный failed кадр откатывает на процедурный арт',
    A.unitFrameFailed('strazh', 1, 'idle', 0, 0) === true &&
    A.unitFrameFailed('strazh', 1, 'idle', 1, 0) === false);
}

{
  const src = read('js/core/assets.js');
  const panels = read('js/ui/panels.js');
  const battle = read('js/battle/battle.js');
  const village = read('js/village/village.js');
  ok('предзагрузка героев: в _collectArmyPaths только idle/walk и level > 0',
    /const h = g\.heroes\[id\];[\s\S]{0,120}Number\(h\.level\) > 0[\s\S]{0,80}\['idle', 'walk'\]/.test(src));
  ok('бой/патруль: fps/count из unitAnimMeta, а не жёсткие %6/%2',
    /unitAnimMeta/.test(src) && /unitAnimMeta/.test(battle) && /unitAnimMeta/.test(village) &&
    /unitFrameFailed/.test(battle));
  ok('иконки героев: без loading="lazy" и без display:none (иначе не грузятся)',
    !/loading="lazy"/.test(panels) &&
    /uc-hero-img\{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;'[\s\S]{0,160}opacity:0;visibility:hidden/.test(panels) &&
    /\.uc-art\.has-img \.uc-hero-img\{opacity:1;visibility:visible;\}/.test(panels) &&
    /heroes_new\/' \+ esc\(id\) \+ '\/portrait\.webp/.test(panels));
  ok('Зал героев: таймер обновляет aria-label кнопки ускорения',
    /setAttribute\('aria-label', 'Ускорить улучшение за ' \+ boost \+ ' алмазов'\)/.test(panels));
  ok('старые аватары unit:king/queen/prince мигрируют на новых героев',
    /unit:king': 'unit:strazh'/.test(read('js/core/save_schema.js')) &&
    /id === 'king'[\s\S]{0,80}id = 'strazh'/.test(read('js/ui/profile.js')));
  ok('Зал героев строго одноуровневый: maxLevel 1, уровни 2–4 удалены, старые сейвы откатываются',
    manifest && (function () {
      const b = JSON.parse(read('js/data/buildings.js').replace(/^[\s\S]*?Sky\.Data\.buildings\s*=\s*/, '').replace(/;\s*\}\)\(\);\s*$/, ''));
      return b.heroes_hall && b.heroes_hall.maxLevel === 1 &&
        Array.isArray(b.heroes_hall.levels) && b.heroes_hall.levels.length === 1 &&
        b.heroes_hall.levels[0].lvl === 1 && b.heroes_hall.levels[0].time === 60 &&
        b.heroes_hall.levels[0].hp === 800;
    })() &&
    /b\.type === 'heroes_hall' \|\| b\.type === 'hero_hall'[\s\S]{0,200}b\.level = 1;/.test(read('js/core/save_schema.js')));
  ok('патруль не показывает восстанавливающихся/улучшающихся героев',
    /heroIsRecovering\(id\)\) continue/.test(village) && /heroIsUpgrading\(id\)\) continue/.test(village));
}

if (fail) {
  console.log('test_hero_assets: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_hero_assets: ' + pass + ' passed, 0 failed');
