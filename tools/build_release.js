#!/usr/bin/env node
/* SkyNew — сборка чистого релиза.
 *
 * Копирует в dist/ только то, что нужно игре в браузере:
 *   index.html, legal.html (оферта/политика/оплата), version.json,
 *   css/, js/, assets/audio/, assets3d/manifest.json и все WebP, на которые
 *   он ссылается.
 *
 * version.json — маркер версии для js/core/update.js: клиент сравнивает
 * свой ?v= из index.html с version.json и сам перезагружается на новую
 * версию. Поэтому сборка падает, если версия в version.json и токен ?v=
 * в index.html не совпадают. legal.html обязателен: на него ссылается
 * лоадер, а без него на сайте нет юридических документов и условий оплаты.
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
const VERSION_REL = 'version.json';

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

/* Файлы, которые никогда не попадают в релиз. js/debug.js — локальная
   отладочная панель с читами; в прод она не должна доехать. */
const RELEASE_EXCLUDES = new Set(['js/debug.js']);

function copyDir(rel, outDir, stats) {
  const abs = path.join(ROOT, rel);
  const files = [];
  walkFiles(abs, rel, files);
  for (const f of files) {
    if (RELEASE_EXCLUDES.has(f.replace(/\\/g, '/').toLowerCase())) continue;
    copyRel(f, outDir, stats);
  }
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

/* Версия релиза из version.json. */
function readVersionFile(rel, base) {
  const file = path.join(base || ROOT, rel);
  if (!fs.existsSync(file)) {
    throw new Error('нет ' + rel + ' — создайте файл с {"version":"..."}');
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(rel + ': битый JSON (' + (e && e.message ? e.message : e) + ')');
  }
  const version = data && typeof data.version === 'string' ? data.version.trim() : '';
  if (!version) throw new Error(rel + ': пустое поле version');
  return version;
}

/* Токены ?v=... из index.html (скрипты и стили). */
function collectIndexVersions(html) {
  const found = new Set();
  const re = /[?&]v=([^"'&\s>]+)/g;
  let m;
  while ((m = re.exec(html))) {
    try { found.add(decodeURIComponent(m[1])); } catch (e) { found.add(m[1]); }
  }
  return Array.from(found);
}

/* Сверяем version.json с ?v= в index.html — иначе готовая сборка
   будет бесконечно предлагать игроку обновление (или не предложит его). */
function checkVersionMatch(html, version, where) {
  const tokens = collectIndexVersions(html);
  if (!tokens.length) {
    throw new Error('в ' + where + ' нет ни одного ?v=… — нечего сверять с version.json');
  }
  const foreign = tokens.filter(function (v) { return v !== version; });
  if (foreign.length) {
    throw new Error(
      'version.json говорит "' + version + '", а в ' + where + ' другие версии: ' +
      foreign.slice(0, 5).join(', ') +
      (tokens.length > 5 ? ' …' : '') +
      '. Обновите ?v= во всех тегах (script/link).'
    );
  }
  return tokens;
}

function checkDist(outDir, stats, opts, version) {
  const errors = [];
  const indexPath = path.join(outDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    errors.push('в dist нет index.html');
    return errors;
  }

  // Релизная защита от debug-бэкдора: панель с читами не должна попадать
  // в прод, а старый публичный пароль и ?debug=1 не должны упоминаться
  // в конфиге релиза и в README.
  const OLD_DEBUG_PASSWORD = 'SkyNew-Dev-2026';
  const OLD_DEBUG_HASH = 'b0786d4feb813253ba2f4ec4ff3e7471f1ef498cf496490897db2a4ff2d4b414';
  const debugFiles = [];
  walkFiles(outDir, '', debugFiles);
  for (const rel of debugFiles) {
    if (/(^|\/)debug\.js$/i.test(rel.replace(/\\/g, '/'))) {
      errors.push('в релизе запрещён debug-бэкдор: ' + rel);
    }
  }
  const distConfigPath = path.join(outDir, 'js', 'config.js');
  if (fs.existsSync(distConfigPath)) {
    const configText = fs.readFileSync(distConfigPath, 'utf8');
    if (configText.includes(OLD_DEBUG_PASSWORD) || configText.includes(OLD_DEBUG_HASH)) {
      errors.push('в dist/js/config.js остался старый debug-пароль/хеш');
    }
    if (configText.includes('?debug=1')) {
      errors.push('в dist/js/config.js осталась строка ?debug=1');
    }
  }
  const distIndexText = fs.readFileSync(indexPath, 'utf8');
  if (distIndexText.includes('debug.js') || distIndexText.includes('?debug=1')) {
    errors.push('dist/index.html ссылается на debug-панель или ?debug=1');
  }
  for (const rel of debugFiles) {
    if (!/\.(?:js|html)$/i.test(rel)) continue;
    let text = '';
    try { text = fs.readFileSync(path.join(outDir, rel), 'utf8'); }
    catch (e) { continue; }
    if (text.includes(OLD_DEBUG_PASSWORD) || text.includes(OLD_DEBUG_HASH)) {
      errors.push('в релизе найден старый debug-пароль/хеш: ' + rel);
    }
  }
  const readmePath = path.join(ROOT, 'README.md');
  if (fs.existsSync(readmePath)) {
    const readmeText = fs.readFileSync(readmePath, 'utf8');
    if (readmeText.includes(OLD_DEBUG_PASSWORD) || readmeText.includes(OLD_DEBUG_HASH)) {
      errors.push('в README.md остался старый debug-пароль/хеш');
    }
    if (readmeText.includes('?debug=1')) {
      errors.push('в README.md осталась инструкция ?debug=1');
    }
  }
  for (const ref of collectHtmlRefs(fs.readFileSync(indexPath, 'utf8'))) {
    const rel = ref.replace(/^\.?\//, '');
    if (!fs.existsSync(path.join(outDir, rel))) errors.push('index.html ссылается на отсутствующий ' + ref);
  }
  // Юридические документы: лоадер ссылается на legal.html, без него
  // релиз неполный (нет оферты, политики и условий оплаты).
  const legalPath = path.join(outDir, 'legal.html');
  if (!fs.existsSync(legalPath)) {
    errors.push('в dist нет legal.html (оферта, политика, оплата и контакты)');
  } else {
    for (const ref of collectHtmlRefs(fs.readFileSync(legalPath, 'utf8'))) {
      const rel = ref.replace(/^\.?\//, '');
      if (!rel) continue; // ссылка «./» — на корень сайта
      if (!fs.existsSync(path.join(outDir, rel))) errors.push('legal.html ссылается на отсутствующий ' + ref);
    }
  }
  if (!fs.existsSync(path.join(outDir, MANIFEST_REL))) {
    errors.push('в dist нет ' + MANIFEST_REL);
  }
  // version.json обязан доехать до релиза и совпасть с index.html:
  // по нему js/core/update.js решает, обновлять ли игру.
  const distVersionPath = path.join(outDir, VERSION_REL);
  if (!fs.existsSync(distVersionPath)) {
    errors.push('в dist нет ' + VERSION_REL);
  } else {
    try {
      const distVersion = readVersionFile(VERSION_REL, outDir);
      if (distVersion !== version) {
        errors.push('в dist ' + VERSION_REL + ' "' + distVersion + '" не совпадает со сборкой "' + version + '"');
      }
    } catch (e) {
      errors.push('dist/' + VERSION_REL + ': ' + (e && e.message ? e.message : e));
    }
  }
  try {
    checkVersionMatch(fs.readFileSync(indexPath, 'utf8'), version, 'dist/index.html');
  } catch (e) {
    errors.push(e && e.message ? e.message : String(e));
  }

  // Защита от двойной перекодировки: если UTF-8 прочитали как cp1251 и
  // записали обратно, в тексте появляются «Рџ», «СЂ» и т. п. Такой релиз
  // внешне выглядит как «сбитый шрифт», поэтому сборка должна падать.
  const mojibakeRe = /(?:Р[џѕµЎ]|С[ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏ‘’“”•–—™љ›њќћџ])/;
  const textFiles = [];
  walkFiles(outDir, '', textFiles);
  for (const rel of textFiles) {
    if (!/\.(?:js|css|html|json)$/i.test(rel)) continue;
    let text = '';
    try { text = fs.readFileSync(path.join(outDir, rel), 'utf8'); }
    catch (e) { errors.push('не читается как UTF-8: ' + rel); continue; }
    if (mojibakeRe.test(text)) errors.push('битая кодировка (mojibake): ' + rel);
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

  // Версия релиза: version.json — то, что читает клиент, ?v= в index.html —
  // то, с чем клиент себя сравнивает. Расхождение = бесконечные/незаметные
  // обновления у игроков, поэтому валидируем до копирования.
  const version = readVersionFile(VERSION_REL);
  checkVersionMatch(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), version, 'index.html');

  // legal.html — обязательная часть релиза: лоадер и магазин ссылаются на неё.
  if (!fs.existsSync(path.join(ROOT, 'legal.html'))) {
    throw new Error('нет legal.html — добавьте оферту, политику и условия оплаты');
  }

  copyRel('index.html', outDir, stats);
  copyRel('legal.html', outDir, stats);
  copyRel(VERSION_REL, outDir, stats);
  copyRel(MANIFEST_REL, outDir, stats);
  copyDir('css', outDir, stats);
  copyDir('js', outDir, stats);
  copyDir('assets/audio', outDir, stats);

  const images = collectManifestImages(manifest, opts);
  for (const rel of Array.from(images).sort()) copyRel(rel, outDir, stats);

  const errors = checkDist(outDir, stats, opts, version);
  const MB = stats.bytes / 1024 / 1024;

  console.log('Релиз SkyNew: ' + outDir + ' (v=' + version + ')');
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
  console.log('  проверки: index.html, version.json (' + version + '), манифест и запрещённые файлы — ОК');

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
