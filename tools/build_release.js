#!/usr/bin/env node
/* SkyNew — сборка чистого релиза.
 *
 * Копирует в dist/ только то, что нужно игре в браузере:
 *   index.html, .nojekyll, css/, js/, assets/audio/,
 *   assets3d/manifest.json и все WebP, на которые он ссылается.
 *
 * Не попадают: исходники Blender (*.py), assets3d/_raw, atlas (по умолчанию),
 * превью, tools/, внутренние таблицы и документы, дизайн-доки.
 *
 * Запуск:
 *   node tools/build_release.js                 # dist/
 *   node tools/build_release.js --out build    # другая папка
 *   node tools/build_release.js --with-atlas   # добавить контактные листы
 *   node tools/build_release.js --allow-large  # не падать на лимите 100 МБ
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MANIFEST_REL = 'assets3d/manifest.json';

function readArgs(argv) {
  const out = { out: 'dist', withAtlas: false, allowLarge: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--with-atlas') out.withAtlas = true;
    else if (a === '--allow-large') out.allowLarge = true;
    else if (a === '--out') out.out = argv[++i] || out.out;
    else if (a.startsWith('--out=')) out.out = a.slice(6) || out.out;
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error('Неизвестный аргумент: ' + a);
  }
  return out;
}

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function human(bytes) {
  if (bytes >= 1024 * 1024 * 1024) return (bytes / 1024 / 1024 / 1024).toFixed(2) + ' ГБ';
  if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' МБ';
  if (bytes >= 1024) return (bytes / 1024).toFixed(1) + ' КБ';
  return bytes + ' Б';
}

function walkFiles(dir, base, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const rel = base ? base + '/' + entry.name : entry.name;
    if (entry.isDirectory()) walkFiles(abs, rel, out);
    else if (entry.isFile()) out.push(rel);
  }
}

function normalizeAssetPath(p) {
  if (typeof p !== 'string') return null;
  let s = p.trim().replace(/\\/g, '/');
  if (!s || /^(https?:|data:|blob:|\/\/)/i.test(s)) return null;
  s = s.replace(/^\.?\//, '');
  if (s.startsWith('../') || s.includes('/../')) return null;
  if (!s.startsWith('assets3d/')) return null;
  if (!/\.(webp)$/i.test(s)) return null;
  return s;
}

function collectManifestImages(manifest, opts) {
  const paths = new Set();
  function walk(node) {
    if (node == null) return;
    if (typeof node === 'string') {
      const p = normalizeAssetPath(node);
      if (!p) return;
      if (!opts.withAtlas && p.startsWith('assets3d/atlas/')) return;
      paths.add(p);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (typeof node === 'object') {
      for (const key of Object.keys(node)) walk(node[key]);
    }
  }
  walk(manifest);
  return paths;
}

function copyRel(rel, outDir, stats) {
  const src = path.join(ROOT, rel);
  const dst = path.join(outDir, rel);
  let st;
  try {
    st = fs.statSync(src);
  } catch (e) {
    throw new Error('Нет файла из манифеста: ' + rel);
  }
  if (!st.isFile()) throw new Error('Не файл: ' + rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  stats.count++;
  stats.bytes += st.size;
  const top = rel.split('/').slice(0, 2).join('/');
  stats.groups[top] = stats.groups[top] || { count: 0, bytes: 0 };
  stats.groups[top].count++;
  stats.groups[top].bytes += st.size;
}

function copyDir(rel, outDir, stats) {
  const abs = path.join(ROOT, rel);
  const files = [];
  walkFiles(abs, rel, files);
  for (const f of files) copyRel(f, outDir, stats);
}

function collectHtmlRefs(html) {
  const refs = [];
  const re = /\b(?:src|href)\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html))) {
    const url = m[1].trim();
    if (!url || /^(https?:|data:|blob:|\/\/|#|mailto:)/i.test(url)) continue;
    refs.push(url.split('?')[0].split('#')[0]);
  }
  return refs;
}

function checkDist(outDir, stats, opts) {
  const errors = [];
  const indexPath = path.join(outDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    errors.push('в dist нет index.html');
    return errors;
  }
  for (const ref of collectHtmlRefs(fs.readFileSync(indexPath, 'utf8'))) {
    const rel = ref.replace(/^\.?\//, '');
    if (!fs.existsSync(path.join(outDir, rel))) errors.push('index.html ссылается на отсутствующий ' + ref);
  }
  if (!fs.existsSync(path.join(outDir, MANIFEST_REL))) {
    errors.push('в dist нет ' + MANIFEST_REL);
  }
  const forbidden = [
    ['_raw', /(^|\/)_raw(\/|$)/i],
    ['Blender-скрипт', /\.py$/i],
    ['превью', /preview.*\.html$/i],
    ['внутренний документ', /(^|\/)(README|DESIGN|UI_GUIDE|AUDIO|YanVK|BALANCE|BUG_AUDIT|VISUAL_AUDIT|PVE_RESEARCH)\.(md|html)$/i],
    ['внутренние таблицы', /(^|\/)(data-tables|coc-th-tables)(\/|$)/i],
    ['reference', /(^|\/)reference(\/|$)/i],
    ['tools', /(^|\/)tools(\/|$)/i]
  ];
  if (!opts.withAtlas) forbidden.push(['atlas', /(^|\/)atlas(\/|$)/i]);
  const all = [];
  walkFiles(outDir, '', all);
  for (const rel of all) {
    for (const [label, re] of forbidden) {
      if (re.test(rel)) {
        errors.push('в релизе лишнее (' + label + '): ' + rel);
        break;
      }
    }
  }
  return errors;
}

function main() {
  const opts = readArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('node tools/build_release.js [--out dist] [--with-atlas] [--allow-large]');
    return;
  }

  const outDir = path.resolve(ROOT, opts.out);
  if (!isInside(ROOT, outDir)) {
    throw new Error('Папка релиза должна быть внутри проекта: ' + outDir);
  }
  if (fs.existsSync(outDir)) fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const stats = { count: 0, bytes: 0, groups: {} };
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST_REL), 'utf8'));

  copyRel('index.html', outDir, stats);
  copyRel('.nojekyll', outDir, stats);
  copyRel(MANIFEST_REL, outDir, stats);
  copyDir('css', outDir, stats);
  copyDir('js', outDir, stats);
  copyDir('assets/audio', outDir, stats);

  const images = collectManifestImages(manifest, opts);
  for (const rel of Array.from(images).sort()) copyRel(rel, outDir, stats);

  const errors = checkDist(outDir, stats, opts);
  const MB = stats.bytes / 1024 / 1024;

  console.log('Релиз SkyNew: ' + outDir);
  console.log('  файлов: ' + stats.count + ', размер: ' + human(stats.bytes));
  console.log('  WebP из манифеста: ' + images.size + (opts.withAtlas ? ' (с atlas)' : ' (без atlas)'));
  for (const key of Object.keys(stats.groups).sort()) {
    const g = stats.groups[key];
    console.log('    ' + key.padEnd(24) + String(g.count).padStart(6) + ' файлов  ' + human(g.bytes));
  }

  if (errors.length) {
    console.error('\nОШИБКИ СБОРКИ:');
    for (const e of errors.slice(0, 30)) console.error('  x ' + e);
    if (errors.length > 30) console.error('  … ещё ' + (errors.length - 30));
    process.exit(1);
  }
  console.log('  проверки: index.html, манифест и запрещённые файлы — ОК');

  if (MB > 100 && !opts.allowLarge) {
    console.error('\nВНИМАНИЕ: ' + MB.toFixed(1) + ' МБ — больше лимита Яндекс Игр (100 МБ).');
    console.error('Нужна оптимизация арта. Осознанно: --allow-large.');
    process.exit(2);
  }
  if (MB > 100) console.warn('\nВНИМАНИЕ: ' + MB.toFixed(1) + ' МБ > 100 МБ (лимит Яндекс Игр).');
  console.log('  готово.');
}

try {
  main();
} catch (e) {
  console.error('Сборка не удалась: ' + (e && e.message ? e.message : e));
  process.exit(1);
}
