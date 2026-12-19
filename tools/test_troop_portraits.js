/* 3D-портреты обычных войск (не героев): манифест, файлы 512×640/256×256,
   лимит runtime-кэша SW и подключение в карточках/очереди/шаблонах/аватарах. */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const manifest = JSON.parse(read('assets3d/manifest.json'));

let pass = 0, fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}

function webpSize(buf) {
  if (!buf || buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' ||
      buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const fourcc = buf.toString('ascii', 12, 16);
  if (fourcc === 'VP8X') {
    const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { w, h };
  }
  if (fourcc === 'VP8L') {
    const b = buf[21] | (buf[22] << 8) | (buf[23] << 16) | (buf[24] << 24);
    return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 };
  }
  if (fourcc === 'VP8 ') {
    return { w: (buf[26] | (buf[27] << 8)) & 0x3fff, h: (buf[28] | (buf[29] << 8)) & 0x3fff };
  }
  return null;
}

const TROOPS = [
  'knight', 'arbalest', 'skripun', 'velikan', 'gromoboy', 'dirizhablik', 'charoplet',
  'tselitel', 'lancer', 'zemlekop', 'vihrevaya', 'stone_guard', 'frost_guard',
  'valunshchik', 'sky_serpent', 'young_serpent', 'bes', 'flame_hound', 'kavaleriya',
  'zaklinatelnitsa'
];

{
  const block = manifest.troop_portraits;
  const units = block && block.units;
  ok('манифест: troop_portraits содержит всех 20 обычных войск',
    !!units && TROOPS.every(id => !!units[id]) &&
    Object.keys(units).length === TROOPS.length,
    units ? Object.keys(units) : null);
  ok('манифест: портреты войск ссылаются только на assets3d/troop_portraits/*.webp (не _raw)',
    !!units && TROOPS.every(id => {
      const u = units[id];
      return u && /^assets3d\/troop_portraits\/[a-z_]+\/portrait\.webp$/.test(u.portrait || '') &&
        /^assets3d\/troop_portraits\/[a-z_]+\/icon\.webp$/.test(u.icon || '');
    }));

  let filesOk = true, dimsOk = true, sizeOk = true, total = 0;
  let maxFile = 0;
  const bad = [];
  for (const id of TROOPS) {
    const u = units && units[id];
    if (!u) { filesOk = false; continue; }
    for (const kind of ['portrait', 'icon']) {
      const rel = u[kind];
      const abs = path.join(ROOT, rel);
      if (!fs.existsSync(abs)) { filesOk = false; bad.push({ id, kind, missing: true }); continue; }
      const buf = fs.readFileSync(abs);
      total += buf.length;
      if (buf.length > maxFile) maxFile = buf.length;
      if (buf.length <= 0 || buf.length > 96 * 1024) { sizeOk = false; bad.push({ id, kind, size: buf.length }); }
      const sz = webpSize(buf);
      const wantW = kind === 'portrait' ? 512 : 256;
      const wantH = kind === 'portrait' ? 640 : 256;
      if (!sz || sz.w !== wantW || sz.h !== wantH) {
        dimsOk = false; bad.push({ id, kind, got: sz, want: [wantW, wantH] });
      }
    }
  }
  ok('портреты войск: все 40 WebP существуют', filesOk, bad.slice(0, 4));
  ok('портреты войск: portrait 512×640, icon 256×256', dimsOk, bad.slice(0, 4));
  ok('портреты войск: каждый файл <=96 КБ (runtime-кэш SW), суммарно разумно (~1–2 МБ)',
    sizeOk && total >= 250 * 1024 && total <= 3 * 1024 * 1024,
    { total, maxFile, bad: bad.slice(0, 4) });
}

{
  const panels = read('js/ui/panels.js');
  const profile = read('js/ui/profile.js');
  const assets = read('js/core/assets.js');
  ok('UI войск: карточки/очередь/шаблоны используют 3D-иконки troop_portraits с canvas-fallback',
    /assets3d\/troop_portraits\//.test(panels) &&
    /uc-unit-img/.test(panels) && /function bindUnitImage/.test(panels) &&
    /troopIconPath/.test(panels) &&
    /uc-unit-img/.test(panels.slice(panels.indexOf('function troopCardHTML'), panels.indexOf('function heroAltarLvl'))) &&
    /uc-unit-img/.test(panels.slice(panels.indexOf('function renderQueue'), panels.indexOf('function renderArmy'))) &&
    /uc-unit-img/.test(panels.slice(panels.indexOf('function presetChipsHTML'), panels.indexOf('function presetCardHTML'))));
  ok('UI войск: иконки без loading="lazy" и без display:none (грузятся и видны)',
    !/loading="lazy"/.test(panels) &&
    /\.uc-unit-img\{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;'[\s\S]{0,160}opacity:0;visibility:hidden/.test(panels) &&
    /\.uc-art\.has-img \.uc-unit-img\{opacity:1;visibility:visible;\}/.test(panels) &&
    /\.q-art\.has-img \.uc-unit-img\{opacity:1;visibility:visible;\}/.test(panels) &&
    /\.preset-ico\.has-img \.uc-unit-img\{opacity:1;visibility:visible;\}/.test(panels));
  ok('UI войск: при ошибке загрузки портрета картинка убирается, canvas-fallback остаётся',
    /function bindUnitImage[\s\S]{0,900}art\.classList\.remove\('has-img'\)[\s\S]{0,120}removeChild\(img\)/.test(panels));
  ok('мастерская и лента боя: используют те же 3D-портреты (uc-unit-img) с canvas-fallback',
    /uc-unit-img/.test(read('js/ui/lab.js')) &&
    /troop_portraits/.test(read('js/ui/lab.js')) &&
    /function bindUnitImage/.test(read('js/ui/lab.js')) &&
    /uc-unit-img/.test(read('js/battle/battle.js')) &&
    /troop_portraits/.test(read('js/battle/battle.js')) &&
    /heroes_new\/' \+ id \+ '\/icon\.webp/.test(read('js/battle/battle.js')) &&
    /\.troop-card \.uc-unit-img\s*\{/.test(read('css/style.css')) &&
    /\.troop-card\.has-img \.uc-unit-img\s*\{\s*opacity:\s*1;\s*visibility:\s*visible;\s*\}/.test(read('css/style.css')) &&
    /\.lab-art\.has-img \.uc-unit-img,\.lab-job-art\.has-img \.uc-unit-img\{opacity:1;visibility:visible;\}/.test(read('js/ui/lab.js')));
  ok('UI войск: аватары профиля для войск используют новый portrait.webp',
    /troop_portraits\/' \+ id \+ '\/portrait\.webp/.test(profile) &&
    /avatarSrc\('unit:' \+ id\)/.test(profile));
  ok('ассеты: unitPortraitPath берёт пути из манифеста troop_portraits',
    /unitPortraitPath\(id, kind\)/.test(assets) && /manifest\.troop_portraits/.test(assets));
}

if (fail) {
  console.log('test_troop_portraits: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_troop_portraits: ' + pass + ' passed, 0 failed');
