#!/usr/bin/env node
/* SkyNew — тесты модуля качества (js/core/quality.js) и его внедрения.
 *
 * Проверяет:
 *  - выбор профиля auto/low/high (deviceMemory/saveData), нормализацию;
 *  - DPR-лимиты (high до 2, low 1, auto адаптивно) и Iso.resize;
 *  - EMA времени кадра + гистерезис (degrade/recover без частых скачков);
 *  - prefers-reduced-motion (отключает декор/частицы, не ломая essential);
 *  - document.hidden (пауза, sampleFrame не деградирует);
 *  - API allows/level/dpr/targetFps/onChange + событие quality:changed;
 *  - сохранение settings.quality в State и мгновенное применение;
 *  - статическую интеграцию в index.html, village/battle/campaign, main, panels.
 *
 * Запуск: node tools/test_quality.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
let pass = 0;
let fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
  return false;
}

function makeEnv(opts) {
  const o = opts || {};
  let hidden = !!o.hidden;
  const docListeners = {};
  const mqListeners = [];
  const mq = {
    matches: !!o.reducedMotion,
    addEventListener(type, fn) { if (type === 'change') mqListeners.push(fn); },
    removeEventListener(type, fn) {
      const i = mqListeners.indexOf(fn);
      if (i >= 0) mqListeners.splice(i, 1);
    },
    trigger(v) {
      this.matches = !!v;
      mqListeners.slice().forEach((fn) => { try { fn({ matches: this.matches }); } catch (e) { /* ignore */ } });
    }
  };
  const store = Object.create(null);
  const nav = Object.assign({
    deviceMemory: 8,
    hardwareConcurrency: 8,
    onLine: true
  }, o.nav || {});
  const ctx = {
    console,
    Date,
    setTimeout,
    clearTimeout,
    setInterval() { return 0; },
    clearInterval() {},
    performance: { now: () => Date.now() },
    navigator: nav,
    devicePixelRatio: o.dpr == null ? 2 : o.dpr,
    innerWidth: o.width || 800,
    innerHeight: o.height || 600,
    matchMedia(query) {
      if (/prefers-reduced-motion/.test(String(query))) return mq;
      return { matches: false, addEventListener() {}, removeEventListener() {} };
    },
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem(k, v) { store[k] = String(v); },
      removeItem(k) { delete store[k]; }
    },
    document: {
      get hidden() { return hidden; },
      visibilityState: hidden ? 'hidden' : 'visible',
      addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
      removeEventListener(type, fn) {
        const arr = docListeners[type];
        if (!arr) return;
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      },
      getElementById() { return null; }
    },
    addEventListener() {},
    removeEventListener() {}
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  function run(rel) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }
  for (const f of (o.files || ['js/config.js', 'js/core/bus.js', 'js/core/quality.js'])) run(f);
  return {
    ctx, Sky: ctx.Sky, Q: ctx.Sky.Quality, mq, nav,
    setHidden(v) {
      hidden = !!v;
      (docListeners.visibilitychange || []).slice().forEach((fn) => {
        try { fn({}); } catch (e) { /* ignore */ }
      });
    }
  };
}

const ACTIVE_FILES = [
  'js/config.js', 'js/core/bus.js', 'js/core/quality.js',
  'js/core/save_schema.js',
  'js/data/buildings.js', 'js/data/traps.js', 'js/data/units.js', 'js/data/citadel.js',
  'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
  'js/pve/levels.js', 'js/core/state.js'
];

/* 1. Профили и DPR */
{
  const env = makeEnv({ dpr: 3 });
  const Q = env.Q;
  ok('API: level/dpr/allows/reducedMotion/targetFps/onChange есть',
    typeof Q.level === 'function' && typeof Q.dpr === 'function' &&
    typeof Q.allows === 'function' && typeof Q.reducedMotion === 'function' &&
    typeof Q.targetFps === 'function' && typeof Q.onChange === 'function');

  ok('auto на мощном устройстве: high/60/dpr2',
    Q.level() === 'high' && Q.targetFps() === 60 && Q.dpr() === 2 &&
    Q.allows('decor') && Q.allows('particles') && Q.allows('snow') && Q.allows('glow'),
    Q.state());

  Q.setSetting('high');
  ok('high: dpr до 2, 60 fps, эффекты включены',
    Q.level() === 'high' && Q.dpr() === 2 && Q.targetFps() === 60 &&
    Q.allows('decor') && Q.allows('snow') && Q.allows('glow'), Q.state());

  Q.setSetting('low');
  ok('low: dpr 1, 30 fps, эффекты выключены',
    Q.level() === 'low' && Q.dpr() === 1 && Q.targetFps() === 30 &&
    !Q.allows('decor') && !Q.allows('particles') && !Q.allows('snow') && !Q.allows('glow') &&
    Q.allows('essential'), Q.state());

  Q.setSetting('bogus');
  ok('неизвестное значение нормализуется в auto', Q.setting() === 'auto', Q.setting());

  const lowMem = makeEnv({ nav: { deviceMemory: 1, hardwareConcurrency: 8 }, dpr: 3 });
  ok('auto + deviceMemory<=2: low профиль (dpr1, 30 fps)',
    lowMem.Q.setting() === 'auto' && lowMem.Q.level() === 'low' &&
    lowMem.Q.dpr() === 1 && lowMem.Q.targetFps() === 30 &&
    lowMem.Q.state().hardwareLow === true, lowMem.Q.state());

  const saveData = makeEnv({ nav: { saveData: true, deviceMemory: 8, hardwareConcurrency: 8 }, dpr: 2 });
  ok('auto + saveData: low профиль', saveData.Q.level() === 'low' && saveData.Q.dpr() === 1, saveData.Q.state());

  saveData.Q.setSetting('high');
  ok('явный high перекрывает saveData/слабый профиль',
    saveData.Q.level() === 'high' && saveData.Q.dpr() === 2 && saveData.Q.targetFps() === 60,
    saveData.Q.state());

  const slowCores = makeEnv({ nav: { deviceMemory: 8, hardwareConcurrency: 2 } });
  ok('auto + <=2 ядра: low профиль', slowCores.Q.level() === 'low' && slowCores.Q.targetFps() === 30);
}

/* 2. Адаптация по EMA с гистерезисом */
{
  const env = makeEnv({ dpr: 2 });
  const Q = env.Q;
  const changes = [];
  const off = Q.onChange((s) => changes.push(s.reason));
  let busEvents = 0;
  env.Sky.Bus.on('quality:changed', () => { busEvents++; });

  // Ровные быстрые кадры — остаёмся high.
  for (let i = 0; i < 200; i++) Q.sampleFrame(10);
  ok('EMA: быстрые кадры не ухудшают профиль', Q.level() === 'high' && changes.length === 0, Q.state());

  // Одиночный провал / пауза не считаются деградацией.
  Q.sampleFrame(400);
  for (let i = 0; i < 10; i++) Q.sampleFrame(10);
  ok('EMA: одиночный пик/пауза игнорируется', Q.level() === 'high', Q.state());

  // Долгие медленные кадры: high -> low.
  let degradedAt = -1;
  for (let i = 0; i < 400 && degradedAt < 0; i++) {
    Q.sampleFrame(45);
    if (Q.level() === 'low') degradedAt = i;
  }
  ok('EMA: устойчиво медленные кадры переводят auto в low',
    degradedAt > 20 && Q.level() === 'low' && Q.targetFps() === 30 && Q.dpr() === 1 &&
    Q.state().autoDegraded === true, { degradedAt, st: Q.state() });

  // Сразу после деградации быстрые кадры не возвращают high (cooldown + hysteresis).
  const beforeRecover = changes.length;
  for (let i = 0; i < 500; i++) Q.sampleFrame(8); // 4 c < 12 c
  ok('EMA: гистерезис не даёт частых скачков',
    Q.level() === 'low' && changes.length === beforeRecover, { changes, st: Q.state() });

  // Долгие быстрые кадры: low -> high.
  let recovered = false;
  for (let i = 0; i < 5000; i++) {
    Q.sampleFrame(8);
    if (Q.level() === 'high') { recovered = true; break; }
  }
  ok('EMA: восстановление после устойчиво быстрых кадров',
    recovered && Q.level() === 'high' && Q.targetFps() === 60 && Q.dpr() === 2,
    { changes, st: Q.state() });
  ok('подписка и Bus получили события качества', changes.length >= 2 && busEvents >= 2,
    { changes, busEvents });
  off();
  const count = changes.length;
  Q.setSetting('low');
  ok('отписка onChange работает', changes.length === count);

  // Явный low/high не адаптируется сам.
  Q.setSetting('high');
  for (let i = 0; i < 300; i++) Q.sampleFrame(60);
  ok('явный high не деградирует автоматически', Q.level() === 'high', Q.state());
  Q.setSetting('low');
  for (let i = 0; i < 1000; i++) Q.sampleFrame(8);
  ok('явный low не поднимается автоматически', Q.level() === 'low', Q.state());
}

/* 3. Reduced motion и hidden */
{
  const env = makeEnv({ dpr: 2, reducedMotion: true });
  const Q = env.Q;
  Q.setSetting('high');
  ok('reduced-motion: API сообщает и отключает декор/частицы',
    Q.reducedMotion() === true &&
    !Q.allows('decor') && !Q.allows('particles') && !Q.allows('snow') && !Q.allows('glow') &&
    Q.allows('essential') && Q.level() === 'high', Q.state());

  let events = 0;
  Q.onChange(() => { events++; });
  env.mq.trigger(false);
  ok('reduced-motion: смена системной настройки применяется сразу',
    Q.reducedMotion() === false && Q.allows('decor') === true && events >= 1, Q.state());
  env.mq.trigger(true);
  ok('reduced-motion: повторное включение снова выключает декор',
    Q.reducedMotion() === true && Q.allows('snow') === false);

  const envH = makeEnv({ dpr: 2, hidden: false });
  const H = envH.Q;
  ok('hidden: изначально не скрыто', H.hidden() === false && H.paused() === false);
  envH.setHidden(true);
  ok('hidden: visibilitychange ставит на паузу', H.hidden() === true && H.paused() === true);
  for (let i = 0; i < 300; i++) H.sampleFrame(80);
  ok('hidden: sampleFrame не деградирует на скрытой вкладке', H.level() === 'high', H.state());
  envH.setHidden(false);
  ok('hidden: возврат снимает паузу', H.hidden() === false && H.paused() === false);

  // Auto не деградирует у устройств с saveData (уже low).
  const envLow = makeEnv({ nav: { saveData: true } });
  for (let i = 0; i < 500; i++) envLow.Q.sampleFrame(5);
  ok('auto hardware-low остаётся low', envLow.Q.level() === 'low' && envLow.Q.state().autoDegraded === false);
}

/* 4. Интеграция с Iso: DPR пересчитывается при смене качества */
{
  const canvas = {
    width: 0, height: 0, style: {},
    getContext() { return { setTransform() {}, clearRect() {} }; }
  };
  const env = makeEnv({
    dpr: 3, width: 800, height: 600,
    files: ['js/config.js', 'js/core/bus.js', 'js/core/quality.js', 'js/core/iso.js']
  });
  env.Sky.Iso.init(canvas);
  ok('Iso: high DPR ограничен 2 (canvas 1600×1200)',
    env.Sky.Iso.dpr === 2 && canvas.width === 1600 && canvas.height === 1200,
    { dpr: env.Sky.Iso.dpr, w: canvas.width, h: canvas.height });
  env.Q.setSetting('low');
  ok('Iso: переключение на low сразу уменьшает DPR до 1',
    env.Sky.Iso.dpr === 1 && canvas.width === 800 && canvas.height === 600,
    { dpr: env.Sky.Iso.dpr, w: canvas.width, h: canvas.height });
  env.Q.setSetting('high');
  ok('Iso: возврат на high снова даёт DPR 2',
    env.Sky.Iso.dpr === 2 && canvas.width === 1600, { dpr: env.Sky.Iso.dpr, w: canvas.width });
}

/* 5. State: settings.quality сохраняется и применяется сразу */
{
  const env = makeEnv({ dpr: 2, files: ACTIVE_FILES });
  const Q = env.Q;
  const S = env.Sky.State;
  S.newGame();
  S.game.obstacles = [];
  ok('State: новый игрок получает quality=auto', S.game.settings.quality === 'auto');
  ok('State: auto на сильном устройстве -> high', Q.level() === 'high');
  S.setSetting('quality', 'low');
  ok('State.setSetting(quality=low) сохраняет и сразу применяет',
    S.game.settings.quality === 'low' && Q.level() === 'low' && Q.dpr() === 1,
    { q: S.game.settings.quality, st: Q.state() });
  S.save();
  const saved = JSON.parse(env.ctx.localStorage.getItem('skyname_save_v1'));
  ok('State: quality попадает в сейв', saved && saved.settings && saved.settings.quality === 'low');
  S.setSetting('quality', 'high');
  ok('State.setSetting(quality=high) сразу меняет DPR/эффекты',
    Q.level() === 'high' && Q.dpr() === 2 && Q.allows('snow') === true);
  S.save();
  S.game = null;
  S.load();
  ok('State: quality восстанавливается из сейва при загрузке',
    S.game.settings.quality === 'high' && Q.level() === 'high', Q.state());
}

/* 6. Статическая интеграция в рендер, настройки и сборку */
{
  const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const index = read('index.html');
  const posQ = index.indexOf('js/core/quality.js');
  const posIso = index.indexOf('js/core/iso.js');
  const posMain = index.indexOf('js/main.js');
  ok('index: quality.js подключён до iso.js/main.js с той же версией',
    posQ > 0 && posIso > posQ && posMain > posQ &&
    /src="js\/core\/quality\.js\?v=20261218-18"/.test(index), { posQ, posIso });

  const main = read('js/main.js');
  ok('main: цикл использует Quality.targetFps и sampleFrame, пауза hidden',
    /Sky\.Quality/.test(main) && /Q\.targetFps\(\)/.test(main) &&
    /Q\.sampleFrame\(/.test(main) && /document\.hidden/.test(main) &&
    /recoverLocalRaw/.test(main));
  const iso = read('js/core/iso.js');
  ok('iso: DPR берётся из Sky.Quality.dpr и resize на изменение',
    /Sky\.Quality\.dpr/.test(iso) && /onChange/.test(iso));
  const village = read('js/village/village.js');
  ok('village: декор/частицы/дым/бабочки/качание уважают Quality',
    /qAllows\('decor'\)/.test(village) && /qAllows\('particles'\)/.test(village) &&
    /qAllows\('motion'\)/.test(village));
  const battle = read('js/battle/battle.js');
  ok('battle: эффекты/декор/тряска уважают Quality',
    /qAllows\('particles'\)/.test(battle) && /qAllows\('decor'\)/.test(battle) &&
    /qAllows\('motion'\)/.test(battle) && /reducedMotion/.test(battle));
  const campaign = read('js/pve/campaign.js');
  ok('campaign: облака/качание уважают Quality',
    /qAllows\('decor'\)/.test(campaign) && /qAllows\('motion'\)/.test(campaign));
  const panels = read('js/ui/panels.js');
  ok('panels: «Качество и эффекты» — Авто / Экономия батареи / Высокое',
    /Качество и эффекты/.test(panels) && /v: 'auto'/.test(panels) &&
    /v: 'low'/.test(panels) && /v: 'high'/.test(panels) &&
    /data-quality="/.test(panels) &&
    /Экономия батареи/.test(panels) && /Высокое/.test(panels) &&
    /setSetting\('quality'/.test(panels));
}

console.log('');
console.log('ВСЁ ОК: ' + pass + ' ок, ' + fail + ' ошибок');
if (fail) process.exitCode = 1;
