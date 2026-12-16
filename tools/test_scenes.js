#!/usr/bin/env node
/* VM-тесты жизненного цикла сцен (js/core/scenes.js).
 *
 * Запуск: node tools/test_scenes.js
 *
 * Проверяет: успешный переход и возврат {ok:true}, ошибку enter
 * ({ok:false, без scene:changed, восстановление прежней сцены}),
 * безопасное закрытие модалок/оверлеев, удаление #recon-ui при смене
 * сцены (кроме battle) и однократную эмиссию scene:changed.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

let pass = 0;
let fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}

const logs = [];
const mockConsole = {
  log: function () { logs.push(['log'].concat(Array.from(arguments))); },
  info: function () { logs.push(['info'].concat(Array.from(arguments))); },
  warn: function () { logs.push(['warn'].concat(Array.from(arguments))); },
  error: function () { logs.push(['error'].concat(Array.from(arguments))); }
};

const sceneRoot = { innerHTML: '' };
let reconPresent = false;
let reconRemoved = 0;
const reconEl = {
  id: 'recon-ui',
  parentNode: {
    removeChild(el) {
      if (el === reconEl) { reconPresent = false; reconRemoved++; }
    }
  }
};

const ctx = {
  console: mockConsole,
  setTimeout,
  clearTimeout,
  document: {
    getElementById(id) {
      if (id === 'scene-ui') return sceneRoot;
      if (id === 'recon-ui') return reconPresent ? reconEl : null;
      return null;
    }
  }
};
ctx.window = ctx;
vm.createContext(ctx);

for (const f of ['js/core/bus.js', 'js/core/scenes.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}

const Sky = ctx.Sky;
const Scenes = Sky.Scenes;
const events = [];
Sky.Bus.on('scene:changed', function (name) { events.push(name); });

// --- успешный переход ---
let entersA = 0;
let exitsA = 0;
const sceneA = {
  enter(params) {
    entersA++;
    sceneRoot.innerHTML = '<div>A ' + (params && params.level || '') + '</div>';
  },
  exit() { exitsA++; }
};
let entersB = 0;
let exitsB = 0;
const sceneB = {
  enter() {
    entersB++;
    sceneRoot.innerHTML = '<div>partial B</div>';
    throw new Error('boom-enter');
  },
  exit() { exitsB++; }
};
let entersC = 0;
const sceneC = {
  enter() { entersC++; sceneRoot.innerHTML = '<div>C</div>'; }
};
let entersVillage = 0;
const sceneVillage = {
  enter() { entersVillage++; sceneRoot.innerHTML = '<div>village</div>'; }
};
let entersBattle = 0;
const sceneBattle = {
  enter() { entersBattle++; sceneRoot.innerHTML = '<div>battle</div>'; }
};

Scenes.register('a', sceneA);
Scenes.register('b', sceneB);
Scenes.register('c', sceneC);
Scenes.register('village', sceneVillage);
Scenes.register('battle', sceneBattle);

const r1 = Scenes.go('a', { level: 7 });
ok('go(a) возвращает {ok:true}', r1 && r1.ok === true && Object.keys(r1).length === 1, r1);
ok('после go(a) активна сцена a', Scenes.current === sceneA && Scenes.currentName === 'a');
ok('root заполнен сценой a', sceneRoot.innerHTML.indexOf('A 7') >= 0, sceneRoot.innerHTML);
ok('scene:changed(a) эмитирован один раз', events.length === 1 && events[0] === 'a', events);

// --- отсутствующая сцена ---
const rMissing = Scenes.go('nope');
ok('go(нет сцены) возвращает {ok:false,error}',
  rMissing && rMissing.ok === false && typeof rMissing.error === 'string' && rMissing.error.length > 0,
  rMissing);
ok('после ошибки активна прежняя сцена', Scenes.currentName === 'a');
ok('после ошибки scene:changed не эмитился', events.length === 1, events);

// --- централизованное закрытие модалок/шитов/магазина ---
const uiCalls = [];
Sky.UI = {
  closeModal() { uiCalls.push('modal'); },
  closeSheet() { uiCalls.push('sheet'); },
  closeShop() { uiCalls.push('shop'); }
};
const rC = Scenes.go('c');
ok('go(c) успешен', rC && rC.ok === true, rC);
ok('closeModal/closeSheet/closeShop вызваны',
  uiCalls.join(',') === 'modal,sheet,shop', uiCalls);
ok('scene:changed(c) эмитирован один раз',
  events.length === 2 && events[1] === 'c', events);
ok('enter(c) вызван', entersC === 1, entersC);

// --- ошибка enter: возврат {ok:false}, без scene:changed, откат на прежнюю ---
Scenes.go('a');
const eventsBeforeFail = events.length;
const entersABeforeFail = entersA;
const errorsBefore = logs.filter(l => l[0] === 'error').length;
const rB = Scenes.go('b', { q: 1 });
const errorsAfter = logs.filter(l => l[0] === 'error').length;
ok('go(b) с падающим enter возвращает {ok:false,error}',
  rB && rB.ok === false && /boom-enter/.test(rB.error || ''), rB);
ok('enter(b) был вызван и упал', entersB === 1, entersB);
ok('exit(b) вызван при откате', exitsB === 1, exitsB);
ok('при ошибке enter scene:changed НЕ эмитился', events.length === eventsBeforeFail, events);
ok('ошибка enter залогирована', errorsAfter > errorsBefore);
ok('прежняя сцена a восстановлена', Scenes.current === sceneA && Scenes.currentName === 'a');
ok('enter(a) вызван повторно при откате', entersA === entersABeforeFail + 1,
  { before: entersABeforeFail, after: entersA });
ok('экран не пустой (root заполнен сценой a)',
  sceneRoot.innerHTML.indexOf('<div>A') === 0, sceneRoot.innerHTML);

// --- исключение в UI.closeModal не ломает переход ---
Sky.UI = {
  closeModal() { uiCalls.push('modal-throw'); throw new Error('ui-boom'); },
  closeSheet() { uiCalls.push('sheet2'); },
  closeShop() { uiCalls.push('shop2'); }
};
const rSafe = Scenes.go('c');
ok('переход продолжается, если closeModal бросил исключение',
  rSafe && rSafe.ok === true && Scenes.currentName === 'c', rSafe);
ok('после исключения closeSheet/closeShop всё равно вызваны',
  uiCalls.indexOf('sheet2') >= 0 && uiCalls.indexOf('shop2') >= 0, uiCalls);
ok('предупреждение о падении UI залогировано',
  logs.some(l => l[0] === 'warn' && /UI\.closeModal/.test(String(l[1]))));

// --- удаление #recon-ui: при battle остаётся, при уходе удаляется ---
reconPresent = true;
const rBattle = Scenes.go('battle');
ok('go(battle) успешен', rBattle && rBattle.ok === true, rBattle);
ok('при переходе в battle #recon-ui не удаляется', reconPresent && reconRemoved === 0,
  { present: reconPresent, removed: reconRemoved });
reconPresent = true;
const rVillage = Scenes.go('village');
ok('go(village) успешен', rVillage && rVillage.ok === true, rVillage);
ok('при переходе не в battle #recon-ui удаляется', !reconPresent && reconRemoved === 1,
  { present: reconPresent, removed: reconRemoved });
ok('scene:changed(village) эмитирован', events[events.length - 1] === 'village', events);

// --- fallback на деревню, если прежней сцены нет ---
Scenes.current = null;
Scenes.currentName = null;
events.length = 0;
const rFallback = Scenes.go('b');
ok('go(b) без прежней сцены возвращает {ok:false,error}',
  rFallback && rFallback.ok === false && /boom-enter/.test(rFallback.error || ''), rFallback);
ok('сработал fallback на village', Scenes.currentName === 'village' && Scenes.current === sceneVillage,
  { currentName: Scenes.currentName, current: Scenes.current === sceneVillage });
ok('экран заполнен fallback-сценой', sceneRoot.innerHTML.indexOf('village') >= 0, sceneRoot.innerHTML);
ok('при ошибке fallback scene:changed не эмитился', events.length === 0, events);

// --- успешный переход после ошибок снова эмитит ровно один раз ---
const rA2 = Scenes.go('a');
ok('повторный go(a) успешен', rA2 && rA2.ok === true, rA2);
ok('scene:changed(a) эмитирован один раз', events.length === 1 && events[0] === 'a', events);

console.log('test_scenes: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
