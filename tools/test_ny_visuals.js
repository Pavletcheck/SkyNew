#!/usr/bin/env node
/* SkyNew — тесты зимних canvas-эффектов события «Зимний караван / Снежные маяки»
 * (js/core/holiday_fx.js, интеграция в сцены, лоадер/дирижабль, зимний звон).
 *
 * Проверяет:
 *  - гейтинг: event disabled/kill switch, quality low/auto/high, reduced-motion,
 *    document.hidden (пауза), отсутствие таймеров;
 *  - снег: количество частиц по профилям, пул, один drawImage на частицу,
 *    очистка при смене сцены/качества/события;
 *  - расписание салютов по МСК на границах (31.12 20:00, 01.01, 14.01 20:00),
 *    один раз в МСК-день, пул 60–80 частиц, только village/campaign;
 *  - ёлка/гирлянда/шапки: decorAllowed, отсутствие изменений buildings/state;
 *  - onVisual (doorOpen/trackClaim/snowflake/snowComplete/yearbook) без начисления
 *    наград и без окон поверх модалок;
 *  - статический конфиг: index.html, build_release, CSS лоадера/дирижабля, звук.
 *
 * Запуск: node tools/test_ny_visuals.js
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

const MSK = 3 * 3600 * 1000;
const ms = (iso) => Date.parse(iso);
const DAY_ACTIVE = ms('2026-12-31T21:00:00+03:00');
const FEAST_ACTIVE = ms('2026-12-26T12:00:00+03:00');

function make2d(rec) {
  const noop = function () {};
  const grad = { addColorStop: noop };
  return {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: '', lineJoin: '',
    font: '', textAlign: '', textBaseline: '',
    createRadialGradient() { return grad; },
    createLinearGradient() { return grad; },
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, quadraticCurveTo: noop,
    arc: noop, ellipse: noop, rect: noop, fill: noop, stroke: noop, save: noop, restore: noop,
    translate: noop, rotate: noop, scale: noop, setTransform: noop,
    fillRect: noop, clearRect: noop, measureText() { return { width: 10 }; },
    drawImage(img, x, y, w, h) {
      if (rec) rec.drawImage.push({ img: img, x: x, y: y, w: w, h: h });
    }
  };
}

function makeEnv(opts) {
  opts = opts || {};
  let hidden = !!opts.hidden;
  let reduced = !!opts.reducedMotion;
  const docListeners = {};
  const mqListeners = [];
  const mq = {
    matches: reduced,
    addEventListener(type, fn) { if (type === 'change') mqListeners.push(fn); },
    removeEventListener(type, fn) {
      const i = mqListeners.indexOf(fn);
      if (i >= 0) mqListeners.splice(i, 1);
    }
  };
  const store = Object.create(null);
  const registry = Object.create(null);
  const createdCanvases = [];
  const timers = { timeout: 0, interval: 0 };

  function makeEl(tag) {
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      id: '', className: '', style: {}, attrs: {}, children: [], parentNode: null, _html: '',
      appendChild(c) {
        if (c.parentNode) { try { c.parentNode.removeChild(c); } catch (e) { /* ignore */ } }
        c.parentNode = el; el.children.push(c);
        if (c.id) registry[c.id] = c;
        return c;
      },
      removeChild(c) {
        const i = el.children.indexOf(c);
        if (i >= 0) el.children.splice(i, 1);
        if (c.id && registry[c.id] === c) delete registry[c.id];
        c.parentNode = null;
        return c;
      },
      setAttribute(k, v) {
        el.attrs[k] = String(v);
        if (k === 'id') { el.id = String(v); registry[el.id] = el; }
      },
      getAttribute(k) { return el.attrs[k] == null ? null : el.attrs[k]; },
      querySelector(sel) {
        if (sel && sel[0] === '.') {
          const cls = sel.slice(1);
          for (const c of el.children) {
            if ((' ' + (c.className || '') + ' ').indexOf(' ' + cls + ' ') >= 0) return c;
          }
        }
        return null;
      }
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return el._html; },
      set(v) { el._html = String(v); }
    });
    return el;
  }

  function fakeCanvas() {
    const cv = {
      tagName: 'CANVAS', width: 0, height: 0, _ctx: null,
      getContext() { if (!cv._ctx) cv._ctx = make2d(null); return cv._ctx; }
    };
    createdCanvases.push(cv);
    return cv;
  }

  if (opts.withLoader) {
    const loader = makeEl('div');
    loader.setAttribute('id', 'loader');
  }

  const doc = {
    get hidden() { return hidden; },
    visibilityState: hidden ? 'hidden' : 'visible',
    readyState: 'complete',
    body: {
      classList: {
        _s: new Set(),
        add(c) { this._s.add(c); },
        remove(c) { this._s.delete(c); },
        contains(c) { return this._s.has(c); },
        toggle(c, f) { if (f) this._s.add(c); else this._s.delete(c); return !!f; }
      }
    },
    addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
    removeEventListener(type, fn) {
      const arr = docListeners[type]; if (!arr) return;
      const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1);
    },
    createElement(tag) {
      if (String(tag).toLowerCase() === 'canvas') return fakeCanvas();
      return makeEl(tag);
    },
    getElementById(id) { return registry[id] || null; },
    querySelector() { return null; }
  };

  const nav = Object.assign({ deviceMemory: 8, hardwareConcurrency: 8, saveData: false }, opts.nav || {});
  const clock = { perf: 1000 };
  const ctx = {
    console: console,
    Date: Date,
    Math: Math,
    JSON: JSON,
    setTimeout(fn, msDelay) { timers.timeout++; return setTimeout(fn, msDelay); },
    clearTimeout: clearTimeout,
    setInterval(fn, msDelay) { timers.interval++; return setInterval(fn, msDelay); },
    clearInterval: clearInterval,
    performance: { now: () => clock.perf },
    navigator: nav,
    devicePixelRatio: 2,
    innerWidth: 390,
    innerHeight: 844,
    matchMedia(query) {
      if (/prefers-reduced-motion/.test(String(query))) return mq;
      return { matches: false, addEventListener() {}, removeEventListener() {} };
    },
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem(k, v) { store[k] = String(v); },
      removeItem(k) { delete store[k]; }
    },
    document: doc,
    addEventListener() {},
    removeEventListener() {}
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const run = function (rel) {
    vm.runInContext(read(rel), ctx, { filename: rel });
  };
  const files = opts.files || [
    'js/config.js', 'js/core/bus.js', 'js/core/quality.js', 'js/core/events.js',
    'js/core/holiday_fx.js'
  ];
  for (const f of files) run(f);

  const env = {
    ctx: ctx,
    Sky: ctx.Sky,
    Q: ctx.Sky.Quality,
    E: ctx.Sky.Events,
    FX: ctx.Sky.HolidayFX,
    mq: mq,
    store: store,
    timers: timers,
    createdCanvases: createdCanvases,
    registry: registry,
    clock: clock,
    setHidden(v) {
      hidden = !!v;
      (docListeners.visibilitychange || []).slice().forEach((fn) => {
        try { fn({}); } catch (e) { /* ignore */ }
      });
    },
    setReduced(v) {
      reduced = !!v;
      mq.matches = reduced;
      mqListeners.slice().forEach((fn) => { try { fn({ matches: reduced }); } catch (e) { /* ignore */ } });
      try { ctx.Sky.Quality.refresh(); } catch (e) { /* ignore */ }
    },
    setActive(calendarMs) {
      const at = Date.now();
      ctx.Sky.Events._setStateForTests({
        id: 'ny2026', enabled: true, phase: 'active', now: calendarMs == null ? at : calendarMs
      }, at);
    },
    kill() {
      const at = Date.now();
      ctx.Sky.Events._setStateForTests({ id: 'ny2026', enabled: false, phase: 'disabled', now: at }, at);
    },
    emitBus(name, payload) {
      try { ctx.Sky.Bus.emit(name, payload); } catch (e) { /* ignore */ }
    },
    makeDrawCtx() {
      const rec = { drawImage: [] };
      return { rec: rec, ctx2d: make2d(rec) };
    }
  };
  return env;
}

/* ================= 1. Статическая интеграция ================= */
{
  const html = read('index.html');
  const posFx = html.indexOf('js/core/holiday_fx.js');
  const posEvents = html.indexOf('js/ui/events.js');
  const posMain = html.indexOf('js/main.js');
  ok('index: holiday_fx.js подключён с версией 20261218-15 после events.js и до main.js',
    posFx > 0 && posEvents > 0 && posMain > 0 && posFx > posEvents && posFx < posMain &&
    /src="js\/core\/holiday_fx\.js\?v=20261218-15"/.test(html),
    { posEvents, posFx, posMain });
  ok('версия не менялась: version.json=20261218-15, Config.VERSION=1',
    JSON.parse(read('version.json')).version === '20261218-15' &&
    /VERSION:\s*1\b/.test(read('js/config.js')));

  const fxSrc = read('js/core/holiday_fx.js');
  ok('holiday_fx: без таймеров, shadowBlur, WebGL и внешних ассетов',
    !/\bsetTimeout\s*\(/.test(fxSrc) && !/\bsetInterval\s*\(/.test(fxSrc) &&
    !/shadowBlur/.test(fxSrc) && !/webgl|WebGL/.test(fxSrc) &&
    !/https?:\/\//.test(fxSrc) && !/<video|<img/i.test(fxSrc));
  ok('holiday_fx: один предрендеренный спрайт снежинки и drawImage в drawSnow',
    /sprites\.snow/.test(fxSrc) && /ctx\.drawImage\(sp\.snow/.test(fxSrc) &&
    /SNOW_MAX\s*=\s*60/.test(fxSrc) && /FW_MAX\s*=\s*80/.test(fxSrc) &&
    /FW_PER_SHELL\s*=\s*24/.test(fxSrc));
  ok('holiday_fx: не трогает награды/экономику/сохранение',
    !/Rewards|grantOnce|Economy|State\.save|State\.changed|buildings\.push/.test(fxSrc));

  const village = read('js/village/village.js');
  ok('village: подключает HolidayFX (update/drawSnow/drawFx/tree/garland/snow caps)',
    /Sky\.HolidayFX\.update\('village'/.test(village) &&
    /Sky\.HolidayFX\.drawSnow\(ctx, 'village'/.test(village) &&
    /Sky\.HolidayFX\.drawFx\(ctx, 'village'/.test(village) &&
    /Sky\.HolidayFX\.drawTree/.test(village) &&
    /Sky\.HolidayFX\.drawGarland/.test(village) &&
    /Sky\.HolidayFX\.snowCapTree/.test(village));
  ok('village: ёлка — только декоративный слой (не добавляется в buildings/сетку)',
    /nyTreeSpot/.test(village) && !/buildings\.push\([^)]*ny/i.test(village) &&
    /list\.push\(\{ ny: nySpot/.test(village));
  const campaign = read('js/pve/campaign.js');
  ok('campaign: подключает снег/салюты/снежные шапки на елях',
    /Sky\.HolidayFX\.update\('campaign'/.test(campaign) &&
    /drawSnow\(ctx, 'campaign'/.test(campaign) &&
    /drawFx\(ctx, 'campaign'/.test(campaign) &&
    /drawCampaignPines/.test(campaign));
  const battle = read('js/battle/battle.js');
  ok('battle: лёгкий снег и отклик onVisual, плюс зимний звон на победу',
    /Sky\.HolidayFX\.update\('battle'/.test(battle) &&
    /drawSnow\(ctx, 'battle'/.test(battle) &&
    /drawFx\(ctx, 'battle'/.test(battle) &&
    /winterChime/.test(battle));
  const main = read('js/main.js');
  const audioSrc = read('js/audio.js');
  ok('main: winterChime на level:up и синхронизация лоадера после Events.init',
    /Sky\.Audio\.winterChime\(\)/.test(main) && /syncLoaderDeco/.test(main));
  ok('audio: A.winterChime синтезирует 3 ноты, уважает enabled/ctx.state/жест/троттл',
    /A\.winterChime\s*=\s*function/.test(audioSrc) &&
    /if \(!A\.enabled\) return false/.test(audioSrc) &&
    /c\.state !== 'running'/.test(audioSrc) && /_lastChime/.test(audioSrc) &&
    (audioSrc.match(/\{ f: \d+\.\d+, d: \d+\.\d+, dur: \d+\.\d+, g: \d+\.\d+ \}/g) || []).length === 3);

  const airship = read('js/ui/airship.js');
  ok('airship: зимние снежинки/гирлянда/приветствие CSS-only + reduced-motion',
    /skya-ny-snow/.test(airship) && /skya-ny-garland/.test(airship) &&
    /С Новым годом!/.test(airship) &&
    /skya-ny-snow i\{animation:none !important;display:none;\}/.test(airship));
  const evCss = read('css/events.css');
  ok('events.css: стили зимнего акцента лоадера и reduced-motion',
    /\.ny-loader-deco\{/.test(evCss) && /\.ny-greeting\{/.test(evCss) &&
    /\.ny-flake\{/.test(evCss) && /prefers-reduced-motion: reduce/.test(evCss) &&
    /\.ny-flake\{animation:none !important;display:none;\}/.test(evCss));
  const build = read('tools/build_release.js');
  ok('build_release: js/ копируется целиком (holiday_fx попадёт в сборку)',
    /copyDir\('js',\s*outDir/.test(build) && fs.existsSync(path.join(ROOT, 'js/core/holiday_fx.js')));
  const allNewSources = fxSrc + village + campaign + airship + audioSrc;
  ok('нет чужих терминов во внешнем виде/текстах',
    !/clash|supercell|town\s*hall|кристалл|эликсир|\bxp\b/i.test(fxSrc) &&
    /С Новым годом!/.test(allNewSources));
}

/* ================= 2. Гейтинг: событие, quality, reduced-motion, hidden ================= */
{
  const env = makeEnv();
  const FX = env.FX;
  const Q = env.Q;
  ok('API HolidayFX на месте',
    typeof FX.update === 'function' && typeof FX.drawSnow === 'function' &&
    typeof FX.drawFx === 'function' && typeof FX.fireworksKindAt === 'function' &&
    typeof FX.snowCount === 'function');

  // Событие не активно (нет конфига / disabled): fail-closed.
  ok('событие выключено: снег 0, декор/анимация выключены',
    !FX.eventActive() && FX.snowCount('village') === 0 && FX.snowCount('campaign') === 0 &&
    FX.snowCount('battle') === 0 && !FX.animAllowed() && !FX.decorAllowed());
  {
    const d = env.makeDrawCtx();
    FX.update('village', 0.016, 0, 390, 844);
    FX.drawSnow(d.ctx2d, 'village', 0, 390, 844);
    ok('событие выключено: update/drawSnow ничего не рисуют и не создают частиц',
      d.rec.drawImage.length === 0 && FX.state().snowActive === 0);
  }

  // Активное событие, auto на мощном устройстве.
  env.setActive(FEAST_ACTIVE);
  ok('событие активно: auto -> снег 25–35 в деревне/Походе, очень лёгкий в бою',
    FX.eventActive() && FX.animAllowed() && FX.decorAllowed() &&
    FX.snowCount('village') >= 25 && FX.snowCount('village') <= 35 &&
    FX.snowCount('campaign') >= 25 && FX.snowCount('campaign') <= 35 &&
    FX.snowCount('battle') > 0 && FX.snowCount('battle') <= 10,
    { v: FX.snowCount('village'), c: FX.snowCount('campaign'), b: FX.snowCount('battle') });
  Q.setSetting('high');
  ok('quality=high: снег 40–60 в деревне/Походе, лёгкий в бою',
    FX.snowCount('village') >= 40 && FX.snowCount('village') <= 60 &&
    FX.snowCount('campaign') >= 40 && FX.snowCount('campaign') <= 60 &&
    FX.snowCount('battle') >= 1 && FX.snowCount('battle') <= 12,
    { v: FX.snowCount('village'), b: FX.snowCount('battle') });
  Q.setSetting('low');
  ok('quality=low: снег 0, декор/анимация выключены',
    FX.snowCount('village') === 0 && FX.snowCount('campaign') === 0 &&
    !FX.animAllowed() && !FX.decorAllowed());
  Q.setSetting('high');

  // allows('snow')/allows('particles') гейтинг.
  {
    const orig = Q.allows;
    Q.allows = (k) => (k === 'snow' ? false : orig(k));
    ok('allows(snow)=false -> снег 0', FX.snowCount('village') === 0 && !FX.animAllowed());
    Q.allows = (k) => (k === 'particles' ? false : orig(k));
    ok('allows(particles)=false -> снег 0', FX.snowCount('village') === 0 && !FX.animAllowed());
    Q.allows = orig;
  }

  // reduced-motion: 0 анимации, но статичный декор (ёлка/шапки) допустим.
  env.Q.setSetting('high');
  env.setReduced(true);
  ok('reduced-motion: снег 0, анимация/салюты запрещены, декор статичный разрешён',
    FX.snowCount('village') === 0 && FX.snowCount('campaign') === 0 &&
    FX.snowCount('battle') === 0 && !FX.animAllowed() && FX.decorAllowed());
  env.setReduced(false);
  ok('reduced-motion выключен: снег снова разрешён', FX.snowCount('village') > 0 && FX.animAllowed());

  // hidden: update не двигает частицы, drawSnow не рисует.
  {
    const d = env.makeDrawCtx();
    FX.update('village', 0.016, 0, 390, 844);
    ok('снег инициализирован пулом до 60 частиц', FX.state().snowActive === FX.snowCount('village') &&
      FX.state().snowActive <= 60);
    env.setHidden(true);
    const before = FX.state().snowActive;
    FX.update('village', 0.05, 50, 390, 844);
    FX.drawSnow(d.ctx2d, 'village', 50, 390, 844);
    ok('hidden: пауза без отрисовки и без сброса пула', before === FX.state().snowActive &&
      d.rec.drawImage.length === 0);
    env.setHidden(false);
    const draw = env.makeDrawCtx();
    FX.update('village', 0.016, 70, 390, 844);
    FX.drawSnow(draw.ctx2d, 'village', 70, 390, 844);
    ok('после возврата вкладки снег снова рисуется одним drawImage на частицу',
      draw.rec.drawImage.length === FX.state().snowActive &&
      draw.rec.drawImage.every((c) => c.img && c.w > 0 && c.h > 0),
      { calls: draw.rec.drawImage.length, active: FX.state().snowActive });
    // Спрайт снежинки один на всё приложение (кэш).
    const c1 = env.createdCanvases.length;
    FX.drawSnow(draw.ctx2d, 'village', 70, 390, 844);
    ok('снежинка предрендерена один раз (кэш offscreen canvas)', env.createdCanvases.length === c1);
  }

  // kill switch во время анимации — очистка.
  env.setActive(FEAST_ACTIVE);
  FX.update('village', 0.016, 0, 390, 844);
  env.kill();
  env.emitBus('event:changed', { reason: 'kill' });
  ok('kill switch: event:changed очищает снег/салюты/конфетти', FX.state().snowActive === 0 &&
    !FX.state().fwActive && FX.state().confettiParts === 0);

  // Смена сцены — очистка, смена качества на low — очистка.
  env.setActive(FEAST_ACTIVE);
  env.Q.setSetting('high');
  FX.update('village', 0.016, 0, 390, 844);
  ok('смена сцены: scene:changed очищает снег', FX.state().snowActive > 0);
  env.emitBus('scene:changed', 'campaign');
  ok('после scene:changed пул снега пуст до нового кадра', FX.state().snowActive === 0 &&
    FX.state().snowScene === null);
  FX.update('campaign', 0.016, 0, 390, 844);
  ok('новая сцена инициализирует снег заново', FX.state().snowActive === FX.snowCount('campaign') &&
    FX.state().snowScene === 'campaign');
  env.Q.setSetting('low');
  ok('переключение quality=low на лету очищает частицы', FX.state().snowActive === 0 &&
    FX.state().confettiParts === 0);
  env.Q.setSetting('high');
}

/* ================= 3. Расписание салютов по МСК на границах ================= */
{
  const env = makeEnv();
  const FX = env.FX;
  const cases = [
    ['31.12 19:59:59.999', '2026-12-31T19:59:59.999+03:00', null],
    ['31.12 20:00:00.000', '2026-12-31T20:00:00.000+03:00', 'ny'],
    ['31.12 23:59:59.999', '2026-12-31T23:59:59.999+03:00', 'ny'],
    ['01.01 00:00:00.000', '2027-01-01T00:00:00.000+03:00', 'ny'],
    ['01.01 23:59:59.999', '2027-01-01T23:59:59.999+03:00', 'ny'],
    ['02.01 00:00:00.000', '2027-01-02T00:00:00.000+03:00', null],
    ['14.01 19:59:59.999', '2027-01-14T19:59:59.999+03:00', null],
    ['14.01 20:00:00.000', '2027-01-14T20:00:00.000+03:00', 'farewell'],
    ['14.01 23:59:59.999', '2027-01-14T23:59:59.999+03:00', 'farewell'],
    ['15.01 00:00:00.000', '2027-01-15T00:00:00.000+03:00', null]
  ];
  for (const c of cases) {
    ok('салют ' + c[0] + ' МСК -> ' + c[2], FX.fireworksKindAt(ms(c[1])) === c[2],
      FX.fireworksKindAt(ms(c[1])));
  }
  ok('салют: 31.12 17:00 UTC = 20:00 МСК -> ny (часовой пояс не локальный)',
    FX.fireworksKindAt(Date.parse('2026-12-31T17:00:00.000Z')) === 'ny');
  ok('салют: 31.12 16:59 UTC = 19:59 МСК -> null',
    FX.fireworksKindAt(Date.parse('2026-12-31T16:59:59.999Z')) === null);
  ok('салют: вне годов события (31.12.2027) -> null',
    FX.fireworksKindAt(ms('2027-12-31T21:00:00+03:00')) === null);
  ok('окно события/приветствия: границы зимних дат',
    FX.isWinterWindow(ms('2026-12-18T00:00:00+03:00')) === true &&
    FX.isWinterWindow(ms('2026-12-17T23:59:59.999+03:00')) === false &&
    FX.isWinterWindow(ms('2027-01-14T23:59:59.999+03:00')) === true &&
    FX.isWinterWindow(ms('2027-01-15T00:00:00+03:00')) === false &&
    FX.isNewYearGreeting(ms('2026-12-20T00:00:00+03:00')) === false &&
    FX.isNewYearGreeting(ms('2026-12-26T12:00:00+03:00')) === false &&
    FX.isNewYearGreeting(ms('2026-12-30T23:59:59.999+03:00')) === false &&
    FX.isNewYearGreeting(ms('2026-12-31T00:00:00+03:00')) === true &&
    FX.isNewYearGreeting(ms('2027-01-01T23:59:59.999+03:00')) === true &&
    FX.isNewYearGreeting(ms('2027-01-02T00:00:00+03:00')) === false &&
    FX.isNewYearGreeting(ms('2027-01-14T23:59:59.999+03:00')) === false &&
    FX.isNewYearGreeting(ms('2027-01-15T00:00:00+03:00')) === false);
}

/* ================= 4. Салюты: пул, длительность, один раз в день ================= */
{
  const env = makeEnv();
  const FX = env.FX;
  const Q = env.Q;
  Q.setSetting('high');
  env.setActive(ms('2026-12-31T21:00:00+03:00'));

  // В бою салют не запускается.
  FX.update('battle', 0.016, 0, 800, 600);
  ok('салют не запускается в бою', FX.state().fwActive === false && FX.state().fwParts === 0);

  // Открытая панель/модалка — салют ждёт (не спамит под окном).
  env.ctx.document.body.classList.add('sky-panel-open');
  FX.update('village', 0.016, 0, 800, 600);
  ok('салют ждёт закрытия модалки/панели', FX.state().fwActive === false);
  env.ctx.document.body.classList.remove('sky-panel-open');

  FX.update('village', 0.016, 0, 800, 600);
  ok('31.12 после 20:00 МСК: салют запущен один раз', FX.state().fwActive === true &&
    FX.state().fwKind === 'ny' && FX.state().fired.some((k) => k.indexOf('ny:2026-12-31') === 0),
    FX.state());

  let maxParts = 0;
  const seenColors = new Set();
  for (let i = 0; i < 180; i++) { // 180 * 16мс = 2.88 с
    FX.update('village', 0.016, i * 16, 800, 600);
    const st = FX.state();
    if (st.fwParts > maxParts) maxParts = st.fwParts;
  }
  ok('салют: пул 60–80 частиц (72), длительность 1.5–2.5 с, затем останавливается',
    maxParts === 72 && FX.state().fwActive === false && FX.state().fwParts === 0,
    { maxParts, st: FX.state() });

  // Повторный кадр в тот же МСК-день не запускает салют снова.
  FX.update('village', 0.016, 4000, 800, 600);
  ok('салют не повторяется в тот же день (localStorage/сессия)', FX.state().fwActive === false);

  // Отрисовка салютов: drawImage на частицы, без градиентов/теней.
  FX._resetForTests();
  env.setActive(ms('2027-01-14T21:00:00+03:00'));
  FX.update('village', 0.016, 0, 800, 600);
  const d = env.makeDrawCtx();
  FX.drawFx(d.ctx2d, 'village', 0, 800, 600);
  ok('14.01 после 20:00 МСК: прощальный салют рисуется на канвасе',
    FX.state().fwActive && FX.state().fwKind === 'farewell' &&
    FX.state().fwParts === 24 && d.rec.drawImage.length === 24,
    { st: FX.state(), draws: d.rec.drawImage.length });

  // reduced-motion: салют не запускается.
  FX._resetForTests();
  env.setActive(ms('2027-01-14T21:00:00+03:00'));
  env.setReduced(true);
  FX.update('village', 0.016, 0, 800, 600);
  ok('reduced-motion: салют не запускается даже в праздничное окно',
    FX.state().fwActive === false && FX.state().fired.length === 0);
  env.setReduced(false);

  // low: салют не запускается.
  FX._resetForTests();
  env.setActive(ms('2027-01-14T21:00:00+03:00'));
  Q.setSetting('low');
  FX.update('village', 0.016, 0, 800, 600);
  ok('quality=low: салют не запускается', FX.state().fwActive === false && FX.state().fired.length === 0);
  Q.setSetting('high');

  // Выключенное событие: салют не запускается.
  FX._resetForTests();
  env.kill();
  FX.update('village', 0.016, 0, 800, 600);
  ok('событие disabled: салют не запускается', FX.state().fwActive === false);
  void DAY_ACTIVE;
}

/* ================= 5. onVisual: конфетти без наград и без окон ================= */
{
  const env = makeEnv();
  const FX = env.FX;
  const E = env.E;
  const Q = env.Q;
  Q.setSetting('high');
  env.setActive(FEAST_ACTIVE);

  let chimeCalls = 0;
  env.Sky.Audio = { winterChime: function () { chimeCalls++; return true; } };
  env.ctx.Sky.Rewards = {
    grantOnce: function () { throw new Error('visual must not grant rewards'); }
  };

  const names = ['doorOpen', 'trackClaim', 'snowflake', 'snowComplete', 'yearbook'];
  let visualErrors = 0;
  for (const n of names) {
    try { E.emitVisual(n, { n: 1, reward: { gems: 5 } }); } catch (e) { visualErrors++; }
  }
  ok('onVisual: все 5 хуков обработаны без исключений и не вызвали награды',
    visualErrors === 0 && chimeCalls === 1 &&
    FX.state().pending === names.length, { visualErrors, chimeCalls, st: FX.state() });

  FX.update('village', 0.016, 0, 800, 600);
  ok('onVisual: конфетти/искры появляются в пуле (<=48) на канвасе сцены',
    FX.state().pending === 0 && FX.state().confettiParts > 0 &&
    FX.state().confettiParts <= 48 && FX.state().snowActive > 0);
  const d = env.makeDrawCtx();
  FX.drawFx(d.ctx2d, 'village', 0, 800, 600);
  ok('onVisual: drawFx рисует без drawImage-салюта (частицы/кольцо)',
    d.rec.drawImage.length === 0 && FX.state().fwActive === false);
  for (let i = 0; i < 200; i++) FX.update('village', 0.016, i * 16, 800, 600);
  ok('onVisual: конфетти само исчезает (без таймеров, по dt)', FX.state().confettiParts === 0);

  // При reduced-motion / low / выключенном событии хук не копит эффекты.
  env.setReduced(true);
  E.emitVisual('doorOpen', { n: 2 });
  ok('reduced-motion: onVisual не создаёт конфетти (звон не ломает логику)',
    FX.state().pending === 0 && FX.state().confettiParts === 0);
  env.setReduced(false);
  env.kill();
  E.emitVisual('yearbook', {});
  FX.update('village', 0.016, 0, 800, 600);
  ok('событие disabled: onVisual не создаёт эффектов', FX.state().pending === 0 &&
    FX.state().confettiParts === 0 && FX.state().fwActive === false);
}

/* ================= 6. Ёлка/состояние: buildings и save не меняются ================= */
{
  const ACTIVE_FILES = [
    'js/config.js', 'js/core/bus.js', 'js/core/quality.js',
    'js/core/save_schema.js',
    'js/data/buildings.js', 'js/data/traps.js', 'js/data/units.js', 'js/data/citadel.js',
    'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
    'js/pve/levels.js', 'js/core/state.js',
    'js/core/events.js', 'js/core/holiday_fx.js'
  ];
  const env = makeEnv({ files: ACTIVE_FILES });
  const S = env.Sky.State;
  const FX = env.FX;
  S.newGame();
  env.setActive(FEAST_ACTIVE);
  env.Q.setSetting('high');
  const before = JSON.stringify(S.game);
  const bBefore = (S.game.buildings || []).length;
  const d = env.makeDrawCtx();
  FX.update('village', 0.016, 0, 390, 844);
  FX.drawSnow(d.ctx2d, 'village', 0, 390, 844);
  FX.drawTree(d.ctx2d, 100, 120, 0);
  FX.drawGarland(d.ctx2d, { left: { x: -40, y: 0 }, right: { x: 40, y: 0 }, bottom: { x: 0, y: 24 } }, 0);
  FX.snowCapTree(d.ctx2d, 'tree', 1, 1);
  FX.snowCapTree(d.ctx2d, 'tree', 0, 1);
  FX.drawCampaignPines(d.ctx2d, 0, 0, 0, 240);
  FX.drawFx(d.ctx2d, 'village', 0, 390, 844);
  const after = JSON.stringify(S.game);
  ok('ёлка/гирлянда/шапки не меняют buildings/state (ёлки нет в g.buildings)',
    JSON.stringify(S.game) === before && (S.game.buildings || []).length === bBefore &&
    !/nyTree|holidayTree|ny_tree/.test(after));
  ok('декор рисует ёлку/гирлянду/шапки через canvas (offscreen спрайт + drawImage/дуги)',
    d.rec.drawImage.length > 0);
  ok('ёлка есть в отрисовке деревни только как декор (nyTreeSpot читает buildings, не пишет)',
    /nyTreeSpot/.test(read('js/village/village.js')) &&
    /list\.push\(\{ ny: nySpot/.test(read('js/village/village.js')));
}

/* ================= 7. Звук: winterChime гейтинг и громкость ================= */
{
  const ctx = {
    console: console,
    Date: Date,
    performance: { now: () => 5000 },
    addEventListener() {},
    removeEventListener() {}
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('js/audio.js'), ctx, { filename: 'js/audio.js' });
  const A = ctx.Sky.Audio;
  ok('audio: winterChime есть, MANIFEST не расширялся новыми файлами',
    typeof A.winterChime === 'function' && typeof A.play === 'function' &&
    Object.keys(A.buffers).length === 0 && A.sfxNames.indexOf('winterChime') < 0);

  // Без ctx/жеста — молчит.
  ok('звук: без AudioContext/жеста winterChime молчит', A.winterChime() === false);

  const oscStarts = [];
  const peaks = [];
  let nowPhase = ms('2026-12-31T21:00:00+03:00');
  ctx.Sky.Events = {
    hasConfig: () => true,
    state: () => ({ enabled: true, phase: 'active', now: nowPhase })
  };
  function fakeAudioCtx(state) {
    return {
      state: state, currentTime: 0, sampleRate: 44100,
      createOscillator() {
        return {
          type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {}, start(t) { oscStarts.push(t); }, stop() {}
        };
      },
      createGain() {
        return {
          gain: {
            value: 1, setValueAtTime() {},
            exponentialRampToValueAtTime(v) { if (v > 0.001) peaks.push(v); }
          },
          connect() {}, disconnect() {}
        };
      }
    };
  }
  A.enabled = false;
  A.ctx = fakeAudioCtx('running');
  A.buses = { sfx: {} };
  A.revSend = null;
  ok('звук: sound:false (A.enabled=false) -> winterChime молчит', A.winterChime() === false);
  A.enabled = true;
  A.ctx = fakeAudioCtx('suspended');
  ok('звук: suspended AudioContext (нет жеста) -> winterChime молчит', A.winterChime() === false);

  A.ctx = fakeAudioCtx('running');
  const t0 = ctx.performance.now();
  const first = A.winterChime();
  ok('звук: праздничная дата + running ctx -> короткий звон (3 ноты × 2 слоя)',
    first === true && oscStarts.length === 6 && peaks.length === 6,
    { first, oscs: oscStarts.length, peaks: peaks.length });
  const maxPeak = Math.max.apply(null, peaks);
  const effSfx = maxPeak * A.getEffectiveGain('sfx');
  const effMusic = A.getEffectiveGain('music');
  ok('звук: звон тише музыки на той же громкости', effSfx < effMusic,
    { effSfx: +effSfx.toFixed(4), effMusic: +effMusic.toFixed(4) });
  ok('звук: повторный вызов сразу подавляется троттлом (один раз)', A.winterChime() === false);
  ctx.performance.now = () => t0 + 5000;
  nowPhase = ms('2027-01-20T12:00:00+03:00');
  ok('звук: вне праздничных дат не играет', A.winterChime() === false);
  nowPhase = ms('2027-01-14T21:00:00+03:00');
  ctx.Sky.Events.state = () => ({ enabled: false, phase: 'disabled', now: nowPhase });
  ok('звук: kill switch события отключает звон', A.winterChime() === false);
}

/* ================= 8. Лоадер: зимний акцент по датам и kill switch ================= */
{
  const env = makeEnv({ withLoader: true });
  const FX = env.FX;
  const loader = env.registry.loader;
  ok('лоадер: элемент есть в тестовом DOM', !!loader);

  env.setActive(ms('2026-12-26T12:00:00+03:00'));
  FX.syncLoaderDeco();
  const deco = env.registry['sky-ny-loader-deco'];
  ok('лоадер: в даты события появляется зимний слой (гирлянда + снежинки)',
    !!deco && /ny-loader-garland/.test(deco.innerHTML) &&
    /ny-flake/.test(deco.innerHTML), deco && deco.innerHTML.slice(0, 80));
  ok('лоадер: приветствие «С Новым годом!» только 31.12–01.01',
    deco && deco.innerHTML.indexOf('ny-greeting') < 0 &&
    deco.innerHTML.indexOf('С Новым годом!') < 0, deco && deco.innerHTML.slice(0, 120));
  ok('лоадер: элементов-снежинок немного (8 точек, CSS-only)', (deco.innerHTML.match(/ny-flake/g) || []).length === 8);

  env.setActive(ms('2026-12-31T12:00:00+03:00'));
  FX.syncLoaderDeco();
  const decoNy = env.registry['sky-ny-loader-deco'];
  ok('лоадер: 31.12 показывает приветствие', !!decoNy && /ny-greeting/.test(decoNy.innerHTML) &&
    decoNy.innerHTML.indexOf('С Новым годом!') >= 0);

  env.Q.setSetting('low');
  FX.syncLoaderDeco();
  ok('лоадер: quality low (экономия батареи) убирает снежинки/гирлянду',
    !env.registry['sky-ny-loader-deco']);
  env.Q.setSetting('high');

  env.kill();
  FX.syncLoaderDeco();
  ok('лоадер: kill switch убирает зимний акцент', !env.registry['sky-ny-loader-deco']);

  env.E._setStateForTests(null);
  FX.syncLoaderDeco();
  ok('лоадер: fail-closed без конфига события', !env.registry['sky-ny-loader-deco']);

  env.setActive(ms('2027-03-01T12:00:00+03:00'));
  FX.syncLoaderDeco();
  ok('лоадер: вне дат события акцента нет', !env.registry['sky-ny-loader-deco']);
}

console.log('');
console.log('test_ny_visuals: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
