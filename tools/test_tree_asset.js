#!/usr/bin/env node
/* SkyNew — тесты 3D-ассета новогодней ёлки (assets3d/holiday_tree) и его интеграции
 * в js/core/holiday_fx.js: манифест/файлы/размеры, ленивая загрузка, fallback на
 * процедурный спрайт, кроссфейд фаз гирлянды, статичный кадр при reduced-motion,
 * гейтинг low/hidden, сброс кэша в _resetForTests, сохранение якоря/зоны тапа.
 *
 * Запуск: node tools/test_tree_asset.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
let pass = 0;
let fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
  return false;
}
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

const FEAST_ACTIVE = Date.parse('2026-12-26T12:00:00+03:00');
const BASE_URL = 'https://game.example.test/index.html';
const ASSET_URL = 'https://game.example.test/assets3d/holiday_tree/';

/* ================= 1. Манифест и файлы ассета ================= */
{
  const manifest = JSON.parse(read('assets3d/manifest.json'));
  const ht = manifest.holiday_tree;
  ok('manifest: ключ holiday_tree есть и не выглядит типом здания (нет levels/files)',
    !!ht && typeof ht === 'object' && ht.levels === undefined && ht.files === undefined);
  ok('manifest: canvas 560x744, якорь 280,680, draw 140x186 @ 70,170 (совпадает с TREE_W/H/BASE)',
    ht && eq(ht.canvas, [560, 744]) && eq(ht.anchor, [280, 680]) &&
    eq(ht.draw, { w: 140, h: 186, ax: 70, ay: 170 }));
  ok('manifest: frames=8, период 1.5–3 с (плавное мигание)',
    ht.frames === 8 && ht.period_ms >= 1500 && ht.period_ms <= 3000 && Array.isArray(ht.glow) &&
    ht.glow.length === 8);
  ok('manifest: период совпадает с TREE_PERIOD_MS/TREE_GLOW_COUNT в holiday_fx.js',
    read('js/core/holiday_fx.js').includes('TREE_PERIOD_MS = ' + ht.period_ms) &&
    read('js/core/holiday_fx.js').includes('TREE_GLOW_COUNT = ' + ht.frames));

  const paths = [ht.base, ht.calm].concat(ht.glow);
  ok('assets: все пути в assets3d/holiday_tree/*.webp (подхватываются build_release)',
    paths.every((p) => /^assets3d\/holiday_tree\/[a-z0-9_]+\.webp$/.test(p)) &&
    new Set(paths).size === 10);

  const SW_LIMIT = 96 * 1024;
  let total = 0;
  let dimsOk = true;
  let sizeOk = true;
  let aOk = true;
  for (const rel of paths) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) { sizeOk = false; aOk = false; dimsOk = false; continue; }
    const buf = fs.readFileSync(abs);
    const size = buf.length;
    total += size;
    if (size > SW_LIMIT || size < 400) sizeOk = false;
    if (!/^RIFF....WEBP/.test(buf.toString('latin1', 0, 12))) { dimsOk = false; continue; }
    const vp8x = buf.indexOf('VP8X', 12, 'latin1');
    if (vp8x < 0) { dimsOk = false; continue; }
    const cw = 1 + buf.readUIntLE(vp8x + 12, 3);
    const ch = 1 + buf.readUIntLE(vp8x + 15, 3);
    if (cw !== 560 || ch !== 744) dimsOk = false;
  }
  ok('assets: все 10 WebP существуют, каждый < 96 КБ (лимит runtime-кэша SW)', sizeOk, { total });
  ok('assets: суммарный вес набора в разумных пределах (~150–300 КБ)', total >= 120 * 1024 && total <= 300 * 1024,
    Math.round(total / 1024) + ' KB');
  ok('assets: все WebP имеют одинаковый холст 560x744 (overlay без сдвига камеры)', dimsOk);

  const meta = JSON.parse(read('assets3d/_raw/holiday_tree/meta.json'));
  ok('meta: основание в (280,680), видны лампочки гирлянды и звезда',
    eq(meta.anchor, [280, 680]) && meta.bulbs.length >= 12 && meta.star && meta.star.r > 30);
  ok('источник: tree_model.py, encode_tree.py и tree_scene.blend сохранены',
    fs.existsSync(path.join(ROOT, 'assets3d/tree_model.py')) &&
    fs.existsSync(path.join(ROOT, 'assets3d/tools/encode_tree.py')) &&
    fs.existsSync(path.join(ROOT, 'assets3d/holiday_tree/tree_scene.blend')));
  ok('sw.js: ёлка не в precache; лимит runtime-записи 96 КБ покрывает каждый файл',
    !/holiday_tree/.test(read('sw.js')) && /RUNTIME_MAX_ENTRY_BYTES\s*=\s*96\s*\*\s*1024/.test(read('sw.js')));
  ok('encode.py: полная перекодировка сохраняет ключ holiday_tree',
    /for k in \("destroyed", "holiday_tree"\)/.test(read('assets3d/tools/encode.py')));
}

/* ================= 2. Статическая интеграция ================= */
{
  const fx = read('js/core/holiday_fx.js');
  const v = read('js/village/village.js');
  ok('holiday_fx: анимация фаз только при animAllowed() && qAllows(\'glow\')',
    /const animate = animAllowed\(\) && qAllows\('glow'\)/.test(fx));
  ok('holiday_fx: ассет грузится из assets3d/holiday_tree и сбрасывается в _resetForTests',
    /assets3d\/holiday_tree\//.test(fx) && /resetTreeAsset\(\)/.test(fx));
  ok('holiday_fx: процедурный fallback (drawTreeSprite/TREE_TWINKLES) сохранён',
    /function drawTreeSprite\(\)/.test(fx) && /ensureTreeSprite\(\)/.test(fx) && /TREE_TWINKLES/.test(fx));
  ok('village: вызов drawTree(p.x,p.y,now) и зона тапа не изменились',
    /Sky\.HolidayFX\.drawTree\(ctx, p\.x, p\.y, now\)/.test(v) &&
    /x: sp\.x - 54 \* z, y: sp\.y - 160 \* z,\s*w: 108 \* z, h: 174 \* z/.test(v));
}

/* ================= 3. VM-окружение с поддельным Image/canvas ================= */
function makeEnv() {
  let hidden = false;
  let reduced = false;
  const mqListeners = [];
  const mq = {
    matches: false,
    addEventListener(type, fn) { if (type === 'change') mqListeners.push(fn); },
    removeEventListener(type, fn) { const i = mqListeners.indexOf(fn); if (i >= 0) mqListeners.splice(i, 1); }
  };
  const images = [];
  function FakeImage() {
    this.onload = null; this.onerror = null; this._src = '';
    this._failed = false;
    images.push(this);
  }
  Object.defineProperty(FakeImage.prototype, 'src', {
    get() { return this._src; },
    set(v) {
      this._src = String(v);
      if (env.failImages) {
        this._failed = true;
        if (typeof this.onerror === 'function') this.onerror();
      }
    }
  });

  function makeCtx(rec) {
    const stack = [];
    const c = {
      globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
      save() { stack.push({ a: this.globalAlpha }); },
      restore() { const s = stack.pop(); if (s) this.globalAlpha = s.a; },
      setTransform() {}, translate() {}, rotate() {}, scale() {},
      beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
      arc() {}, ellipse() {}, fill() {}, stroke() {}, fillRect() {}, clearRect() {},
      createRadialGradient() { return { addColorStop() {} }; },
      drawImage(img, x, y, w, h) {
        rec.draws.push({ img, x, y, w, h, alpha: this.globalAlpha });
      }
    };
    return c;
  }
  function makeCanvas() {
    const cv = { tagName: 'CANVAS', width: 0, height: 0, _ctx: null };
    cv.getContext = function () { if (!cv._ctx) cv._ctx = makeCtx({ draws: [] }); return cv._ctx; };
    return cv;
  }
  const store = Object.create(null);
  const doc = {
    get hidden() { return hidden; },
    visibilityState: 'visible',
    readyState: 'complete',
    baseURI: BASE_URL,
    addEventListener() {}, removeEventListener() {},
    getElementById() { return null; }, querySelector() { return null; },
    createElement(tag) { return String(tag).toLowerCase() === 'canvas' ? makeCanvas() : null; }
  };
  const ctx = {
    console, Date, Math, JSON, URL,
    performance: { now: () => 5000 },
    navigator: { deviceMemory: 8, hardwareConcurrency: 8, saveData: false },
    devicePixelRatio: 2, innerWidth: 390, innerHeight: 844,
    matchMedia(query) {
      if (/prefers-reduced-motion/.test(String(query))) return mq;
      return { matches: false, addEventListener() {}, removeEventListener() {} };
    },
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem(k, v) { store[k] = String(v); },
      removeItem(k) { delete store[k]; }
    },
    document: doc, Image: FakeImage,
    addEventListener() {}, removeEventListener() {}
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const rel of ['js/config.js', 'js/core/bus.js', 'js/core/quality.js', 'js/core/events.js', 'js/core/holiday_fx.js']) {
    vm.runInContext(read(rel), ctx, { filename: rel });
  }
  const rec = { draws: [] };
  const env = {
    ctx, Sky: ctx.Sky, Q: ctx.Sky.Quality, E: ctx.Sky.Events, FX: ctx.Sky.HolidayFX,
    images, rec, drawCtx: makeCtx(rec), failImages: false,
    setActive() {
      const at = Date.now();
      ctx.Sky.Events._setStateForTests({ id: 'ny2026', enabled: true, phase: 'active', now: FEAST_ACTIVE }, at);
    },
    setReduced(v) {
      reduced = !!v; mq.matches = reduced;
      mqListeners.slice().forEach((fn) => { try { fn({ matches: reduced }); } catch (e) {} });
      try { ctx.Sky.Quality.refresh(); } catch (e) {}
    },
    setHidden(v) { hidden = !!v; },
    pending() { return images.filter((im) => !im._done && !im._failed); },
    resolve(urlPart) {
      for (const im of env.pending()) {
        if (urlPart && im._src.indexOf(urlPart) < 0) continue;
        im._done = true;
        if (typeof im.onload === 'function') im.onload();
      }
    },
    srcs() { return images.map((im) => im._src.replace(ASSET_URL, '')); }
  };
  return env;
}

/* ================= 4. Основной сценарий: загрузка, fallback, фазы ================= */
{
  const env = makeEnv();
  env.setActive();
  env.Q.setSetting('high');
  const FX = env.FX;
  ok('env: событие активно, декор/анимация разрешены', FX.eventActive() && FX.decorAllowed() && FX.animAllowed());

  // первый кадр: картинок ещё нет -> процедурный спрайт (offscreen canvas 280x372) + запрос 10 файлов
  FX.drawTree(env.drawCtx, 100, 120, 0);
  ok('load: при первом рисовании лениво запрошены база, calm и 8 фаз',
    eq(env.srcs(), ['tree_base.webp', 'tree_calm.webp'].concat(
      [0, 1, 2, 3, 4, 5, 6, 7].map((i) => 'tree_glow_' + i + '.webp'))), env.srcs());
  ok('load: URL строятся от document.baseURI',
    env.images.every((im) => im._src.indexOf(ASSET_URL) === 0), env.images[0] && env.images[0]._src);
  ok('fallback: пока база не загружена, рисуется процедурный спрайт в том же боксе 140x186',
    env.rec.draws.length === 1 && env.rec.draws[0].img.tagName === 'CANVAS' &&
    env.rec.draws[0].w === 140 && env.rec.draws[0].h === 186 &&
    env.rec.draws[0].x === 100 - 70 && env.rec.draws[0].y === 120 - 170, env.rec.draws.length);

  // грузим только базу и calm -> статичный кадр без мерцания
  env.resolve('tree_base.webp'); env.resolve('tree_calm.webp');
  env.rec.draws.length = 0;
  FX.drawTree(env.drawCtx, 100, 120, 150);
  ok('load: база + calm рисуются в тот же якорь (px-70, py-170, 140x186)',
    env.rec.draws.length === 2 &&
    env.rec.draws[0].img.src.endsWith('tree_base.webp') && env.rec.draws[1].img.src.endsWith('tree_calm.webp') &&
    env.rec.draws[0].x === 30 && env.rec.draws[0].y === -50 &&
    env.rec.draws[0].w === 140 && env.rec.draws[0].h === 186);

  // догружаем 8 фаз -> плавный кроссфейд по now
  env.resolve('tree_glow_');
  env.rec.draws.length = 0;
  FX.drawTree(env.drawCtx, 100, 120, 0);
  ok('anim: now=0 -> база + фаза 0 (alpha 1) + фаза 1 (alpha 0 не рисуется)',
    env.rec.draws.length === 2 && env.rec.draws[0].img.src.endsWith('tree_base.webp') &&
    env.rec.draws[1].img.src.endsWith('tree_glow_0.webp') && env.rec.draws[1].alpha === 1);

  env.rec.draws.length = 0;
  FX.drawTree(env.drawCtx, 100, 120, 150);   // 150/2400*8 = 0.5
  ok('anim: середина периода (now=150) -> кроссфейд фаз 0 и 1 по 50%',
    env.rec.draws.length === 3 &&
    env.rec.draws[1].img.src.endsWith('tree_glow_0.webp') && Math.abs(env.rec.draws[1].alpha - 0.5) < 1e-9 &&
    env.rec.draws[2].img.src.endsWith('tree_glow_1.webp') && Math.abs(env.rec.draws[2].alpha - 0.5) < 1e-9);

  env.rec.draws.length = 0;
  FX.drawTree(env.drawCtx, 100, 120, 2400 + 900);  // 900/2400*8 = 3.0 -> фаза 3
  ok('anim: петля 2.4 с зациклена (now=3300 -> фаза 3)',
    env.rec.draws.length === 2 && env.rec.draws[1].img.src.endsWith('tree_glow_3.webp') &&
    env.rec.draws[1].alpha === 1);

  // призрак переносимой ёлки: globalAlpha=0.72 сохраняется для базы и фаз
  env.rec.draws.length = 0;
  env.drawCtx.globalAlpha = 0.72;
  FX.drawTree(env.drawCtx, 100, 120, 150);
  env.drawCtx.globalAlpha = 1;
  ok('anim: globalAlpha родителя (0.72, призрак переноса) учитывается в кроссфейде',
    env.rec.draws.length === 3 && env.rec.draws[0].alpha === 0.72 &&
    Math.abs(env.rec.draws[1].alpha - 0.36) < 1e-9 && Math.abs(env.rec.draws[2].alpha - 0.36) < 1e-9);

  // reduced-motion: статичная база + calm, без фаз
  env.setReduced(true);
  env.rec.draws.length = 0;
  FX.drawTree(env.drawCtx, 100, 120, 150);
  ok('reduced-motion: только база + calm (без мерцания)',
    env.rec.draws.length === 2 && env.rec.draws[1].img.src.endsWith('tree_calm.webp') &&
    env.rec.draws[1].alpha === 1);
  ok('reduced-motion: animAllowed=false, decorAllowed=true', !FX.animAllowed() && FX.decorAllowed());
  env.setReduced(false);

  // low quality: декор выключен, ничего не рисуется
  env.Q.setSetting('low');
  env.rec.draws.length = 0;
  FX.drawTree(env.drawCtx, 100, 120, 150);
  ok('quality=low: ёлка не рисуется и фазы не крутятся', env.rec.draws.length === 0 && !FX.decorAllowed());
  env.Q.setSetting('high');

  // скрытая вкладка: пауза
  env.setHidden(true);
  env.rec.draws.length = 0;
  FX.drawTree(env.drawCtx, 100, 120, 150);
  ok('document.hidden: ёлка не рисуется (пауза)', env.rec.draws.length === 0 && !FX.decorAllowed());
  env.setHidden(false);

  // сброс в _resetForTests: кэш картинок очищается, старые onload игнорируются
  const oldCount = env.images.length;
  FX._resetForTests();
  env.rec.draws.length = 0;
  FX.drawTree(env.drawCtx, 100, 120, 150);
  ok('reset: _resetForTests сбрасывает загруженные кадры и заново запрашивает 10 файлов',
    env.images.length === oldCount + 10);
  // старые (до сброса) картинки уже загружены, но не должны попасть в новый кэш
  env.rec.draws.length = 0;
  FX.drawTree(env.drawCtx, 100, 120, 150);
  ok('reset: до новых onload используется процедурный fallback (старые кадры не подсунуты)',
    env.rec.draws.length === 1 && env.rec.draws[0].img.tagName === 'CANVAS');
  const fresh = env.images.slice(oldCount);
  for (const im of fresh) { im._done = true; if (typeof im.onload === 'function') im.onload(); }
  env.rec.draws.length = 0;
  FX.drawTree(env.drawCtx, 100, 120, 150);
  ok('reset: после новых onload снова рисуется 3D-ассет (база + 2 фазы)',
    env.rec.draws.length === 3 && env.rec.draws[0].img.src.endsWith('tree_base.webp'));
}

/* ================= 5. Ошибка загрузки -> процедурный fallback навсегда ================= */
{
  const env = makeEnv();
  env.failImages = true;
  env.setActive();
  env.Q.setSetting('high');
  const FX = env.FX;
  FX.drawTree(env.drawCtx, 100, 120, 0);
  const firstCount = env.images.length;
  env.rec.draws.length = 0;
  FX.drawTree(env.drawCtx, 100, 120, 300);
  ok('error: при ошибке загрузки остаётся процедурный спрайт, повторов запроса нет',
    firstCount === 10 && env.images.length === 10 &&
    env.rec.draws.length === 1 && env.rec.draws[0].img.tagName === 'CANVAS' &&
    env.rec.draws[0].w === 140 && env.rec.draws[0].h === 186);

  // _resetForTests возвращает возможность повторной загрузки после ошибки
  env.failImages = false;
  FX._resetForTests();
  env.rec.draws.length = 0;
  FX.drawTree(env.drawCtx, 100, 120, 0);
  ok('error: после reset запрос ассета повторяется', env.images.length === 20);
  const fresh = env.images.slice(10);
  for (const im of fresh) { im._done = true; if (typeof im.onload === 'function') im.onload(); }
  env.rec.draws.length = 0;
  FX.drawTree(env.drawCtx, 100, 120, 0);
  ok('error: после успешной повторной загрузки рисуется ассет',
    env.rec.draws.length === 2 && env.rec.draws[0].img.src.endsWith('tree_base.webp'));
}

console.log('test_tree_asset: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
