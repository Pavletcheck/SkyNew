#!/usr/bin/env node
/* SkyNew — сборка чистого релиза.
 *
 * Копирует в dist/ только то, что нужно игре в браузере:
 *   index.html, legal.html (оферта/политика/оплата), version.json,
 *   manifest.webmanifest, sw.js, assets/pwa/*.png (иконки PWA),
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
const PWA_MANIFEST_REL = 'manifest.webmanifest';
const SW_REL = 'sw.js';
const PWA_ICONS_DIR = 'assets/pwa';
const PWA_REQUIRED_ICONS = [
  'assets/pwa/apple-touch-icon-180.png',
  'assets/pwa/icon-192.png',
  'assets/pwa/icon-512.png',
  'assets/pwa/icon-maskable-512.png'
];
const PWA_REQUIRED_SPLASH = [
  'assets/pwa/splash-750x1334.png',
  'assets/pwa/splash-1334x750.png',
  'assets/pwa/splash-1170x2532.png',
  'assets/pwa/splash-2532x1170.png',
  'assets/pwa/splash-1290x2796.png',
  'assets/pwa/splash-2796x1290.png',
  'assets/pwa/splash-1536x2048.png',
  'assets/pwa/splash-2048x1536.png',
  'assets/pwa/splash-1620x2160.png',
  'assets/pwa/splash-2160x1620.png',
  'assets/pwa/splash-1640x2360.png',
  'assets/pwa/splash-2360x1640.png',
  'assets/pwa/splash-2048x2732.png',
  'assets/pwa/splash-2732x2048.png'
];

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

/* Размеры и тип PNG из IHDR (без сторонних библиотек). */
function readPngInfo(file) {
  let buf;
  try { buf = fs.readFileSync(file); } catch (e) { return null; }
  if (!buf || buf.length < 26) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i++) if (buf[i] !== sig[i]) return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return {
    w: buf.readUInt32BE(16),
    h: buf.readUInt32BE(20),
    colorType: buf[25] // 2 = RGB без альфы, 6 = RGBA
  };
}

function normalizeRefPath(ref) {
  return String(ref || '').trim().replace(/\\/g, '/').replace(/^\.?\//, '').split('?')[0].split('#')[0];
}

/* Проверяем PWA-часть релиза: манифест, иконки (реальные размеры PNG),
   apple-touch-icon и service worker. */
function checkPwaDist(outDir, errors, version) {
  const manifestPath = path.join(outDir, PWA_MANIFEST_REL);
  if (!fs.existsSync(manifestPath)) {
    errors.push('в dist нет ' + PWA_MANIFEST_REL);
  } else {
    let m = null;
    try {
      m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch (e) {
      errors.push('dist/' + PWA_MANIFEST_REL + ': битый JSON (' + (e && e.message ? e.message : e) + ')');
    }
    if (m && typeof m === 'object') {
      if (m.name !== 'SkyNew') errors.push(PWA_MANIFEST_REL + ': name должен быть "SkyNew"');
      if (m.short_name !== 'SkyNew') errors.push(PWA_MANIFEST_REL + ': short_name должен быть "SkyNew"');
      if (m.display !== 'standalone') errors.push(PWA_MANIFEST_REL + ': display должен быть "standalone"');
      if (!m.start_url) errors.push(PWA_MANIFEST_REL + ': нет start_url');
      if (!Array.isArray(m.icons) || !m.icons.length) {
        errors.push(PWA_MANIFEST_REL + ': нет иконок icons');
      } else {
        const has = { any192: false, any512: false, maskable512: false };
        for (const ic of m.icons) {
          if (!ic || typeof ic !== 'object') continue;
          const rel = normalizeRefPath(ic.src);
          if (!rel || rel.startsWith('../') || rel.includes('/../')) {
            errors.push(PWA_MANIFEST_REL + ': недопустимый путь иконки ' + JSON.stringify(ic.src));
            continue;
          }
          const abs = path.join(outDir, rel);
          if (!isInside(outDir, abs)) {
            errors.push(PWA_MANIFEST_REL + ': иконка вне dist: ' + rel);
            continue;
          }
          if (!fs.existsSync(abs)) {
            errors.push(PWA_MANIFEST_REL + ': нет иконки в dist: ' + rel);
            continue;
          }
          const png = readPngInfo(abs);
          if (!png) {
            errors.push(rel + ': не PNG или битый заголовок');
            continue;
          }
          const sm = /^(\d+)x(\d+)$/.exec(String(ic.sizes || ''));
          if (!sm || Number(sm[1]) !== png.w || Number(sm[2]) !== png.h) {
            errors.push(rel + ': размер PNG ' + png.w + 'x' + png.h + ' не совпадает с sizes ' + ic.sizes);
          }
          const purpose = String(ic.purpose || 'any');
          if (png.w === 192 && png.h === 192 && purpose === 'any') has.any192 = true;
          if (png.w === 512 && png.h === 512 && purpose === 'any') has.any512 = true;
          if (png.w === 512 && png.h === 512 && purpose === 'maskable') has.maskable512 = true;
        }
        if (!has.any192) errors.push(PWA_MANIFEST_REL + ': нет иконки 192x192 purpose=any');
        if (!has.any512) errors.push(PWA_MANIFEST_REL + ': нет иконки 512x512 purpose=any');
        if (!has.maskable512) errors.push(PWA_MANIFEST_REL + ': нет иконки 512x512 purpose=maskable');
      }
    }
  }
  const applePath = path.join(outDir, 'assets/pwa/apple-touch-icon-180.png');
  if (!fs.existsSync(applePath)) {
    errors.push('в dist нет assets/pwa/apple-touch-icon-180.png');
  } else {
    const png = readPngInfo(applePath);
    if (!png || png.w !== 180 || png.h !== 180) {
      errors.push('apple-touch-icon-180.png должен быть PNG 180x180');
    } else if (png.colorType !== 2) {
      errors.push('apple-touch-icon-180.png должен быть без прозрачности (RGB)');
    }
  }
  for (const rel of PWA_REQUIRED_ICONS) {
    if (!fs.existsSync(path.join(outDir, rel))) errors.push('в dist нет ' + rel);
  }
  /* Splash-экраны iOS: файлы обязательны, PNG RGB и размер совпадает с именем. */
  for (const rel of PWA_REQUIRED_SPLASH) {
    const abs = path.join(outDir, rel);
    if (!fs.existsSync(abs)) {
      errors.push('в dist нет splash-экрана ' + rel);
      continue;
    }
    const png = readPngInfo(abs);
    const sm = /splash-(\d+)x(\d+)\.png$/.exec(rel);
    if (!png || !sm || png.w !== Number(sm[1]) || png.h !== Number(sm[2])) {
      errors.push(rel + ': размер PNG не совпадает с именем');
    } else if (png.colorType !== 2) {
      errors.push(rel + ': splash должен быть RGB без прозрачности');
    }
  }
  const distIndexPath = path.join(outDir, 'index.html');
  if (fs.existsSync(distIndexPath)) {
    const distHtml = fs.readFileSync(distIndexPath, 'utf8');
    const startupRe = /<link\b[^>]*rel=["']apple-touch-startup-image["'][^>]*>/gi;
    let startupCount = 0;
    let sm;
    while ((sm = startupRe.exec(distHtml))) {
      startupCount++;
      const tag = sm[0];
      const hrefM = /\bhref=["']([^"']+)["']/i.exec(tag);
      const mediaM = /\bmedia=["']([^"']+)["']/i.exec(tag);
      if (!hrefM || !hrefM[1].startsWith('assets/pwa/splash-')) {
        errors.push('index.html: apple-touch-startup-image без assets/pwa/splash-...');
      }
      if (mediaM && !/orientation:\s*(?:portrait|landscape)/i.test(mediaM[1])) {
        errors.push('index.html: apple-touch-startup-image без orientation в media');
      }
    }
    if (startupCount < 2) errors.push('index.html: нет apple-touch-startup-image для iOS');
  }
  const swPath = path.join(outDir, SW_REL);
  if (!fs.existsSync(swPath)) {
    errors.push('в dist нет ' + SW_REL);
  } else {
    const sw = fs.readFileSync(swPath, 'utf8');
    if (!/addEventListener\(\s*['"]install['"]/.test(sw) || !/skipWaiting\s*\(/.test(sw)) {
      errors.push(SW_REL + ': нет install/skipWaiting');
    }
    if (!/addEventListener\(\s*['"]activate['"]/.test(sw) || !/clients\.claim\s*\(/.test(sw)) {
      errors.push(SW_REL + ': нет activate/clients.claim');
    }
    if (!/caches\.open\s*\(/.test(sw) || !/respondWith\s*\(/.test(sw)) {
      errors.push(SW_REL + ': нет офлайн-оболочки (caches/respondWith)');
    }
    const verM = /SHELL_VERSION\s*=\s*['"]([^'"]+)['"]/.exec(sw);
    if (!verM) errors.push(SW_REL + ': нет SHELL_VERSION');
    else if (version && verM[1] !== version) {
      errors.push(SW_REL + ': SHELL_VERSION "' + verM[1] + '" не совпадает с версией "' + version + '"');
    }
  }
}

/* В прод-сборке не должно быть даже хеша отладочного пароля: debug.js в
   релиз не попадает, а config.js очищается от DEBUG_PASSWORD_HASH. */
function stripDebugSecretsFromDist(outDir) {
  const file = path.join(outDir, 'js', 'config.js');
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  if (!/DEBUG_PASSWORD_HASH/.test(text)) return;
  const next = text
    .replace(/^[ \t]*DEBUG_PASSWORD_HASH\s*:\s*'[^']*'\s*,?[ \t]*\r?\n/m, '')
    .replace(/^[ \t]*\/\*[^\n]*хеш[^\n]*\*\/\r?\n/im, '');
  fs.writeFileSync(file, next, 'utf8');
}

function checkDist(outDir, stats, opts, version) {
  const errors = [];
  const indexPath = path.join(outDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    errors.push('в dist нет index.html');
    return errors;
  }
  checkPwaDist(outDir, errors, version);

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
    if (/DEBUG_PASSWORD_HASH\s*:/.test(configText) || /DEBUG_PASSWORD_HASH/.test(configText)) {
      errors.push('в dist/js/config.js остался DEBUG_PASSWORD_HASH');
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
  // PWA: манифест, service worker и иконки обязательны для установки на iPhone/Android.
  if (!fs.existsSync(path.join(ROOT, PWA_MANIFEST_REL))) {
    throw new Error('нет ' + PWA_MANIFEST_REL + ' — добавьте PWA-манифест');
  }
  if (!fs.existsSync(path.join(ROOT, SW_REL))) {
    throw new Error('нет ' + SW_REL + ' — добавьте минимальный service worker');
  }
  if (!fs.existsSync(path.join(ROOT, PWA_ICONS_DIR))) {
    throw new Error('нет папки ' + PWA_ICONS_DIR + ' — добавьте иконки PWA');
  }

  copyRel('index.html', outDir, stats);
  copyRel('legal.html', outDir, stats);
  copyRel(VERSION_REL, outDir, stats);
  copyRel(MANIFEST_REL, outDir, stats);
  copyRel(PWA_MANIFEST_REL, outDir, stats);
  copyRel(SW_REL, outDir, stats);
  copyDir(PWA_ICONS_DIR, outDir, stats);
  copyDir('css', outDir, stats);
  copyDir('js', outDir, stats);
  stripDebugSecretsFromDist(outDir);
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
  console.log('  проверки: index.html, version.json (' + version + '), PWA (manifest/sw/иконки/splash), манифест, debug-секреты и запрещённые файлы — ОК');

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
