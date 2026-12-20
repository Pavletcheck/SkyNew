#!/usr/bin/env node
/* Ввод камеры деревни: pinch-зум и панорама одним пальцем после пинча.
 * Проверяем реальный объект Input из js/main.js в vm-песочнице:
 *  - один палец панорамирует, тап остаётся тапом;
 *  - после пинча оставшийся палец панорамирует, а не зумит;
 *  - «зависшие» pointer'ы (пропущенный up/cancel) не превращают один палец в pinch;
 *  - pointermove от неизвестного id игнорируется;
 *  - lostpointercapture / pointercancel чистят только свой pointer. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'js/main.js'), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}

const start = src.indexOf('  const Input = {');
const endMark = '  Sky.Input = Input;';
const end = src.indexOf(endMark);
if (start < 0 || end < 0 || end < start) {
  console.log('  FAIL: не найден объект Input в js/main.js');
  process.exit(1);
}
const code = src.slice(start, end + endMark.length);

const pans = [];
const zooms = [];
const pointerEvents = [];
const pinchEvents = [];
const scene = {
  blockPan: false,
  usesIso: true,
  onPointer(ev) { pointerEvents.push(ev); },
  onPinch(ev) { pinchEvents.push(ev); }
};
const Iso = {
  cam: { zoom: 1 },
  screenToWorld(x, y) { return { x, y }; },
  panByScreen(dx, dy) { pans.push([dx, dy]); },
  setZoom(z, ax, ay) { zooms.push([z, ax, ay]); this.cam.zoom = z; }
};
const ctx = {
  window: null,
  Sky: {
    Audio: { ensure() {} },
    Iso,
    Village: { minZoom: 0.45 },
    Input: null
  },
  Scenes: { current: scene, currentName: 'village' },
  console, Math
};
ctx.window = ctx;
ctx.window.addEventListener = function () {};
vm.createContext(ctx);
vm.runInContext(code, ctx, { filename: 'js/main.js#Input' });
const Input = ctx.Sky.Input;
ok('Input извлечён из main.js', !!Input && typeof Input.down === 'function' && typeof Input.move === 'function');

function makeCanvas() {
  const ls = {};
  return {
    ls,
    addEventListener(type, fn) { (ls[type] = ls[type] || []).push(fn); },
    getBoundingClientRect() { return { left: 0, top: 0 }; },
    setPointerCapture() {},
    fire(type, ev) {
      for (const fn of (ls[type] || [])) fn(ev);
    }
  };
}
function ev(id, x, y, primary, type) {
  return {
    pointerId: id, pointerType: 'touch', isPrimary: !!primary,
    clientX: x, clientY: y, button: 0, shiftKey: false,
    target: canvas, preventDefault() {}, type: type || 'pointermove'
  };
}
const canvas = makeCanvas();
Input.attach(canvas);
function reset() {
  Input.resetPointers();
  pans.length = 0;
  zooms.length = 0;
  pointerEvents.length = 0;
  pinchEvents.length = 0;
  Iso.cam.zoom = 1;
  scene.blockPan = false;
}

/* 1. один палец: панорама и тап */
reset();
canvas.fire('pointerdown', ev(1, 100, 100, true, 'pointerdown'));
canvas.fire('pointermove', ev(1, 160, 120, true));
ok('один палец: панорама на дельту, без зума',
  pans.length === 1 && pans[0][0] === 60 && pans[0][1] === 20 && zooms.length === 0,
  { pans, zooms });
canvas.fire('pointerup', ev(1, 160, 120, true, 'pointerup'));
const upEv = pointerEvents[pointerEvents.length - 1];
ok('один палец: после панорамы pointerup помечен dragged и карта пуста',
  Input.pointers.size === 0 && upEv && upEv.type === 'up' && upEv.dragged === true && !Input.dragMoved,
  { upEv, size: Input.pointers.size, dragMoved: Input.dragMoved });
reset();
canvas.fire('pointerdown', ev(2, 120, 120, true, 'pointerdown'));
canvas.fire('pointerup', ev(2, 120, 120, true, 'pointerup'));
const tapEv = pointerEvents[pointerEvents.length - 1];
ok('один палец: короткий тап остаётся tap', tapEv && tapEv.type === 'tap' && tapEv.dragged === false, tapEv);

/* 2. pinch → один палец: панорама, а не зум */
reset();
canvas.fire('pointerdown', ev(10, 100, 100, true, 'pointerdown'));
canvas.fire('pointerdown', ev(11, 200, 100, false, 'pointerdown'));
ok('пинч: два пальца включают pinch-режим',
  Input.pointers.size === 2 && Input.pinch > 0 && Input.pinchZoom === 1, { size: Input.pointers.size, pinch: Input.pinch });
canvas.fire('pointermove', ev(10, 80, 100, true));
ok('пинч: движение двух пальцев меняет зум', zooms.length === 1 && Math.abs(zooms[0][0] - 1.2) < 1e-6, zooms);
const panBeforeLift = pans.length;
const zoomBeforeLift = zooms.length;
canvas.fire('pointerup', ev(11, 200, 100, false, 'pointerup'));
ok('пинч завершён: остался один палец, pinch сброшен, onPinch(end) отправлен',
  Input.pointers.size === 1 && Input.pinch === 0 && pinchEvents.some(e => e && e.phase === 'end'),
  { size: Input.pointers.size, pinch: Input.pinch, pinchEvents });
canvas.fire('pointermove', ev(10, 110, 100, true));
ok('после пинча один палец панорамирует, а НЕ зумит',
  pans.length === panBeforeLift + 1 && pans[pans.length - 1][0] === 30 && pans[pans.length - 1][1] === 0 &&
  zooms.length === zoomBeforeLift,
  { pans, zooms, pinch: Input.pinch });
canvas.fire('pointermove', ev(10, 140, 110, true));
ok('после пинча повторное движение одним пальцем — снова панорама без зума',
  pans.length === panBeforeLift + 2 && pans[pans.length - 1][0] === 30 && pans[pans.length - 1][1] === 10 &&
  zooms.length === zoomBeforeLift, { pans, zooms });
canvas.fire('pointerup', ev(10, 140, 110, true, 'pointerup'));
ok('после пинча поднятие последнего пальца очищает состояние',
  Input.pointers.size === 0 && !Input.dragMoved && !Input.tapCandidate, { size: Input.pointers.size, dragMoved: Input.dragMoved });

/* 3. «зависшие» pointer'ы от пропущенного up: новый primary-палец чистит карту */
reset();
canvas.fire('pointerdown', ev(20, 50, 50, true, 'pointerdown'));
canvas.fire('pointerdown', ev(21, 150, 50, false, 'pointerdown'));
// оба up потерялись (например, WebView не доставил pointerup)
canvas.fire('pointerdown', ev(22, 300, 300, true, 'pointerdown'));
ok('зависшие пальцы: новый primary-палец сбрасывает старую карту (размер 1)',
  Input.pointers.size === 1 && Input.pointers.has(22) && !Input.pointers.has(20) && !Input.pointers.has(21),
  { size: Input.pointers.size, keys: Array.from(Input.pointers.keys()) });
canvas.fire('pointermove', ev(22, 360, 330, true));
ok('после сброса зависших один палец панорамирует, не зумит',
  pans.length === 1 && pans[0][0] === 60 && pans[0][1] === 30 && zooms.length === 0, { pans, zooms });
canvas.fire('pointerup', ev(22, 360, 330, true, 'pointerup'));

/* 4. pointermove от неизвестного id игнорируется */
reset();
canvas.fire('pointermove', ev(99, 500, 500, true));
ok('move от неизвестного pointerId не создаёт фантомный палец',
  Input.pointers.size === 0 && pans.length === 0 && zooms.length === 0, { size: Input.pointers.size, pans, zooms });

/* 5. lostpointercapture чистит только свой pointer */
reset();
canvas.fire('pointerdown', ev(30, 100, 100, true, 'pointerdown'));
canvas.fire('pointerdown', ev(31, 200, 100, false, 'pointerdown'));
canvas.fire('pointermove', ev(31, 220, 100, false));
const z1 = zooms.length;
Input.lost(ev(30, 100, 100, true, 'lostpointercapture'));
ok('lostpointercapture: убирает только свой pointer, остаётся 1',
  Input.pointers.size === 1 && Input.pointers.has(31), { size: Input.pointers.size, keys: Array.from(Input.pointers.keys()) });
canvas.fire('pointermove', ev(31, 250, 100, false));
ok('после lost pointer оставшийся палец панорамирует, не зумит',
  zooms.length === z1 && pans.length === 1 && pans[0][0] === 30, { pans, zooms, z1 });
canvas.fire('pointerup', ev(31, 250, 100, false, 'pointerup'));

/* 6. pointercancel одного из двух пальцев не ломает оставшийся */
reset();
canvas.fire('pointerdown', ev(40, 100, 100, true, 'pointerdown'));
canvas.fire('pointerdown', ev(41, 200, 100, false, 'pointerdown'));
canvas.fire('pointercancel', ev(40, 100, 100, true, 'pointercancel'));
ok('pointercancel: остаётся один палец, pinch сброшен',
  Input.pointers.size === 1 && Input.pointers.has(41) && Input.pinch === 0,
  { size: Input.pointers.size, pinch: Input.pinch });
canvas.fire('pointermove', ev(41, 230, 110, false));
ok('после cancel оставшийся палец панорамирует, не зумит',
  zooms.length === 0 && pans.length === 1 && pans[0][0] === 30 && pans[0][1] === 10, { pans, zooms });

if (fail) {
  console.log('test_input_pinch: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_input_pinch: ' + pass + ' passed, 0 failed');
