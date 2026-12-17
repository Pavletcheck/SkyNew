#!/usr/bin/env node
/* Очередь уведомлений SkyNew без браузера: node tools/test_notice_queue.js
 * Проверяет реальные js/ui/panels.js + welcome.js/profile.js в vm:
 * FIFO/дедупликацию, ожидание модалок/профиля/#tut-root, when:false,
 * задержку после закрытия, цепочку «действие → новая модалка». */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = function (rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); };

let pass = 0;
let fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}

/* ================= лёгкий DOM-мок для panels.js ================= */
function makeClassList(initial) {
  const set = new Set(Array.from(initial || []).map(String));
  return {
    add: function (c) { set.add(c); },
    remove: function (c) { set.delete(c); },
    contains: function (c) { return set.has(c); },
    toggle: function (c, force) {
      const on = force === undefined ? !set.has(c) : !!force;
      if (on) set.add(c); else set.delete(c);
      return on;
    }
  };
}

class FakeEl {
  constructor(doc, tag) {
    this.doc = doc;
    this.tagName = String(tag || 'div').toUpperCase();
    this._id = '';
    this._classes = new Set();
    this._children = [];
    this._listeners = {};
    this.attrs = {};
    this.style = { setProperty: function () {} };
    this.hidden = false;
    this.disabled = false;
    this.focused = false;
    this.parentNode = null;
    this.innerHTML = '';
    this.textContent = '';
    const self = this;
    this.classList = {
      add: function (c) { self._classes.add(c); },
      remove: function (c) { self._classes.delete(c); },
      contains: function (c) { return self._classes.has(c); },
      toggle: function (c, force) {
        const on = force === undefined ? !self._classes.has(c) : !!force;
        if (on) self._classes.add(c); else self._classes.delete(c);
        return on;
      }
    };
  }
  get id() { return this._id; }
  set id(v) { this._id = String(v); }
  get className() { return Array.from(this._classes).join(' '); }
  set className(v) { this._classes = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
  get children() { return this._children; }
  get parentElement() { return this.parentNode; }
  appendChild(el) {
    if (!el) return el;
    if (el.parentNode && el.parentNode.removeChild) el.parentNode.removeChild(el);
    el.parentNode = this;
    this._children.push(el);
    return el;
  }
  removeChild(el) {
    const i = this._children.indexOf(el);
    if (i >= 0) this._children.splice(i, 1);
    if (el) el.parentNode = null;
    return el;
  }
  contains(el) {
    if (el === this) return true;
    for (const c of this._children) if (c.contains && c.contains(el)) return true;
    return false;
  }
  addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
  removeEventListener(type, fn) {
    const a = this._listeners[type] || [];
    const i = a.indexOf(fn);
    if (i >= 0) a.splice(i, 1);
  }
  dispatch(type, ev) {
    ev = ev || {};
    if (!ev.target) ev.target = this;
    if (!ev.preventDefault) ev.preventDefault = function () {};
    if (!ev.stopPropagation) ev.stopPropagation = function () {};
    (this._listeners[type] || []).slice().forEach(function (fn) { fn(ev); });
    return ev;
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); }
  removeAttribute(k) { delete this.attrs[k]; }
  focus() { this.focused = true; }
  querySelector(sel) {
    if (sel === '.modal-actions') {
      if (!this._actionsRow) {
        this._actionsRow = new FakeEl(this.doc, 'div');
        this._actionsRow.className = 'modal-actions';
        this.appendChild(this._actionsRow);
      }
      return this._actionsRow;
    }
    if (sel === '[data-close]') {
      if (!this._closeBtn) {
        this._closeBtn = new FakeEl(this.doc, 'button');
        this._closeBtn.className = 'sky-close sky-modal-x';
        this._closeBtn.setAttribute('data-close', '');
        this.appendChild(this._closeBtn);
      }
      return this._closeBtn;
    }
    return null;
  }
  querySelectorAll() { return []; }
}

function makeDom() {
  const docListeners = {};
  const modalRoot = new FakeEl(null, 'div');
  modalRoot.id = 'modal-root';
  const toastRoot = new FakeEl(null, 'div');
  toastRoot.id = 'toast-root';
  const tutRoot = new FakeEl(null, 'div');
  tutRoot.id = 'tut-root';
  tutRoot.className = 'hidden';
  const gate = new FakeEl(null, 'div');
  gate.id = 'consent-gate';
  gate.className = 'hidden';
  const sceneUI = new FakeEl(null, 'div');
  sceneUI.id = 'scene-ui';
  const body = new FakeEl(null, 'body');
  const html = new FakeEl(null, 'html');
  html.appendChild(body);
  body.appendChild(sceneUI);
  body.appendChild(modalRoot);
  body.appendChild(toastRoot);
  body.appendChild(tutRoot);
  body.appendChild(gate);

  const doc = {
    readyState: 'complete',
    hidden: false,
    body: body,
    documentElement: html,
    createElement: function (tag) { return new FakeEl(doc, tag); },
    createElementNS: function (ns, tag) { return new FakeEl(doc, tag); },
    getElementById: function (id) {
      if (id === 'modal-root') return modalRoot;
      if (id === 'toast-root') return toastRoot;
      if (id === 'tut-root') return tutRoot;
      if (id === 'consent-gate') return gate;
      if (id === 'scene-ui') return sceneUI;
      return null;
    },
    querySelector: function (sel) {
      if (sel === '#modal-root .modal-bg') {
        return modalRoot.children.some(function (c) {
          return c.classList.contains('modal-bg');
        }) ? modalRoot.children[0] : null;
      }
      if (sel === '#scene-ui .shop, #scene-ui .sky-army, #scene-ui .sheet' ||
          sel === '#tut-root') {
        if (sel === '#tut-root') return tutRoot.classList.contains('hidden') ? null : tutRoot;
        return null;
      }
      return null;
    },
    addEventListener: function (type, fn, capture) {
      (docListeners[type] = docListeners[type] || []).push({ fn: fn, capture: !!capture });
    },
    removeEventListener: function (type, fn) {
      docListeners[type] = (docListeners[type] || []).filter(function (r) { return r.fn !== fn; });
    },
    dispatch: function (type, ev) {
      ev = ev || {};
      if (!ev.preventDefault) ev.preventDefault = function () {};
      if (!ev.stopPropagation) ev.stopPropagation = function () {};
      (docListeners[type] || []).slice().forEach(function (r) { r.fn(ev); });
    }
  };
  modalRoot.doc = doc;
  toastRoot.doc = doc;
  tutRoot.doc = doc;
  gate.doc = doc;
  sceneUI.doc = doc;
  body.doc = doc;
  html.doc = doc;

  const modalBGs = function () {
    return modalRoot.children.filter(function (c) { return c.classList.contains('modal-bg'); });
  };
  const modalPanel = function () {
    const bg = modalBGs()[0];
    return bg ? bg.children[0] : null;
  };
  return {
    doc: doc,
    body: body,
    modalRoot: modalRoot,
    tutRoot: tutRoot,
    gate: gate,
    modalBGs: modalBGs,
    modalPanel: modalPanel,
    modalTitle: function () {
      const p = modalPanel();
      if (!p) return null;
      const m = /class="modal-title"[^>]*>([^<]*)</.exec(String(p.innerHTML || ''));
      return m ? m[1] : null;
    },
    clickAction: function (label) {
      const p = modalPanel();
      if (!p || !p._actionsRow) return false;
      const btn = p._actionsRow.children.filter(function (b) {
        return String(b.innerHTML || '').indexOf(label) >= 0;
      })[0];
      if (!btn) return false;
      btn.dispatch('click', {});
      return true;
    },
    clickClose: function () {
      const p = modalPanel();
      if (!p || !p._closeBtn) return false;
      p._closeBtn.dispatch('click', {});
      return true;
    }
  };
}

function makeTimers() {
  let now = 0;
  let seq = 0;
  const map = new Map();
  const intervals = new Map();
  function setTimeoutFake(fn, ms) {
    const id = ++seq;
    map.set(id, { id: id, fn: fn, at: now + Math.max(0, Number(ms) || 0) });
    return id;
  }
  function clearTimeoutFake(id) { map.delete(id); }
  return {
    setTimeout: setTimeoutFake,
    clearTimeout: clearTimeoutFake,
    setInterval: function (fn, ms) {
      const id = ++seq;
      intervals.set(id, { fn: fn, ms: ms });
      return id;
    },
    clearInterval: function (id) { intervals.delete(id); },
    tick: function (ms) {
      now += Math.max(0, Number(ms) || 0);
      let guard = 0;
      while (guard++ < 1000) {
        const due = Array.from(map.values())
          .filter(function (t) { return t.at <= now; })
          .sort(function (a, b) { return (a.at - b.at) || (a.id - b.id); })[0];
        if (!due) break;
        map.delete(due.id);
        try { due.fn(); } catch (e) { /* тест увидит состояние */ }
      }
    },
    clearAll: function () { map.clear(); },
    pendingCount: function () { return map.size; },
    now: function () { return now; }
  };
}

function makeEnv(opts) {
  opts = opts || {};
  const timers = makeTimers();
  const dom = makeDom();
  const state = {
    profileOpen: !!opts.profileOpen,
    sceneName: opts.sceneName || 'village',
    tutorial: opts.tutorial == null ? 6 : opts.tutorial,
    namePromptDone: !!opts.namePromptDone,
    nameEdits: opts.nameEdits == null ? 0 : opts.nameEdits,
    offlineSummary: opts.offlineSummary || null,
    saves: 0,
    changes: 0,
    emitted: []
  };
  const sky = {
    Config: {},
    Data: { buildings: {}, units: {} },
    State: {
      game: {
        name: 'ИгрокABCDEFGHIJ',
        tutorial: state.tutorial,
        namePromptDone: state.namePromptDone,
        nameEdits: state.nameEdits,
        offlineSummary: state.offlineSummary
      },
      takeOfflineSummary: function () {
        const g = sky.State.game;
        if (!g || !g.offlineSummary) return null;
        const out = g.offlineSummary;
        g.offlineSummary = null;
        return out;
      },
      collectAllPreview: function () { return { total: 0 }; },
      collectAll: function () { return {}; },
      formatNumber: function (n) { return String(Math.round(Number(n) || 0)); },
      scheduleSave: function () { state.saves++; },
      changed: function () { state.changes++; }
    },
    Scenes: { currentName: state.sceneName },
    Bus: {
      handlers: {},
      on: function (name, fn) { (this.handlers[name] = this.handlers[name] || []).push(fn); },
      emit: function (name, payload) {
        state.emitted.push({ name: name, payload: payload });
        (this.handlers[name] || []).slice().forEach(function (fn) { fn(payload); });
      }
    },
    UI: {
      _style: function () {},
      _icon: function () { return ''; },
      _profileIsOpen: function () { return state.profileOpen; }
    }
  };
  const localStorage = {
    mem: {},
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(this.mem, k) ? this.mem[k] : null; },
    setItem: function (k, v) { this.mem[k] = String(v); },
    removeItem: function (k) { delete this.mem[k]; }
  };
  const navigatorMock = opts.ios
    ? {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        platform: 'iPhone',
        maxTouchPoints: 5
      }
    : { userAgent: 'node-test', platform: 'Win32', maxTouchPoints: 0 };
  const ctx = {
    console: console,
    document: dom.doc,
    localStorage: localStorage,
    navigator: navigatorMock,
    location: { protocol: 'https:', hostname: 'skynew.space', search: '' },
    URLSearchParams: URLSearchParams,
    matchMedia: function () { return { matches: false }; },
    screen: { orientation: {} },
    addEventListener: function () {},
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
    requestAnimationFrame: function () { return 0; },
    innerWidth: 390,
    innerHeight: 844,
    Sky: sky
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  function load(rel, filename) {
    vm.runInContext(read(rel), ctx, { filename: filename || rel });
  }
  load('js/ui/panels.js');
  return {
    ctx: ctx,
    sky: sky,
    UI: sky.UI,
    dom: dom,
    timers: timers,
    state: state,
    load: load,
    localStorage: localStorage
  };
}

/* ================= 1. Базовая очередь panels.js ================= */
{
  const env = makeEnv();
  const UI = env.UI;
  const state = function () { return UI._noticeQueueState(); };
  ok('queue: API enqueueNotice / _noticeQueueState доступны',
    typeof UI.enqueueNotice === 'function' && typeof UI._noticeQueueState === 'function');

  const shownOrder = [];
  const acceptedA = UI.enqueueNotice({
    id: 'A',
    show: function () {
      shownOrder.push('A');
      UI.modal({ title: 'A', bodyHTML: 'a', actions: [{ label: 'Ок', kind: 'primary' }] });
    }
  });
  ok('queue: первое уведомление показывается сразу, одно окно',
    acceptedA === true && shownOrder.join(',') === 'A' &&
    env.dom.modalBGs().length === 1 && env.dom.modalTitle() === 'A' &&
    state().active === 'A', state());

  const acceptedB = UI.enqueueNotice({
    id: 'B',
    show: function () { shownOrder.push('B'); UI.modal({ title: 'B' }); }
  });
  ok('queue: второе ждёт в очереди, не перекрывая первое',
    acceptedB === true && shownOrder.join(',') === 'A' &&
    env.dom.modalBGs().length === 1 && state().active === 'A' &&
    state().queued.join(',') === 'B', state());

  ok('queue: дубликат id в очереди/показанном игнорируется',
    UI.enqueueNotice({ id: 'A', show: function () { shownOrder.push('A2'); } }) === false &&
    UI.enqueueNotice({ id: 'B', show: function () { shownOrder.push('B2'); } }) === false &&
    state().size === 1 && shownOrder.join(',') === 'A', state());

  UI.closeModal();
  ok('queue: после закрытия первого активного нет, B ещё не показан до задержки',
    state().active === null && state().queued.join(',') === 'B' &&
    env.dom.modalBGs().length === 0, state());
  env.timers.tick(150);
  ok('queue: через 150мс следующее ещё не открылось',
    state().active === null && env.dom.modalBGs().length === 0, state());
  env.timers.tick(70);
  ok('queue: через ~200мс открывается второе (одно окно)',
    shownOrder.join(',') === 'A,B' && state().active === 'B' &&
    env.dom.modalBGs().length === 1 && env.dom.modalTitle() === 'B', state());
  UI.closeModal();
  env.timers.tick(250);
  ok('queue: после закрытия последнего очередь пуста и окон нет',
    state().active === null && state().size === 0 && env.dom.modalBGs().length === 0, state());
}

/* ================= 2. Блокировки: модалка/профиль/#tut-root ================= */
{
  const env = makeEnv();
  const UI = env.UI;
  const shown = [];
  const enq = function (id) {
    return UI.enqueueNotice({
      id: id,
      show: function () { shown.push(id); UI.modal({ title: id }); }
    });
  };

  /* чужая (не из очереди) модалка */
  UI.modal({ title: 'Чужая' });
  ok('queue: чужая модалка открыта напрямую', env.dom.modalTitle() === 'Чужая');
  ok('queue: enqueue при открытой чужой модалке принят, но не показан',
    enq('N1') === true && UI._noticeQueueState().active === null &&
    UI._noticeQueueState().queued.join(',') === 'N1' &&
    env.dom.modalTitle() === 'Чужая' && shown.length === 0, UI._noticeQueueState());
  env.timers.tick(500);
  ok('queue: не перебивает чужую модалку даже по таймеру',
    UI._noticeQueueState().active === null && env.dom.modalTitle() === 'Чужая', UI._noticeQueueState());
  UI.closeModal();
  env.timers.tick(199);
  ok('queue: после закрытия чужой модалки ждёт ~200мс', shown.length === 0 && env.dom.modalBGs().length === 0);
  env.timers.tick(2);
  ok('queue: после закрытия чужой модалки показывает своё',
    shown.join(',') === 'N1' && env.dom.modalTitle() === 'N1' && UI._noticeQueueState().active === 'N1');
  UI.closeModal();
  env.timers.tick(250);

  /* профиль */
  env.state.profileOpen = true;
  enq('N2');
  env.timers.tick(500);
  ok('queue: не показывает поверх открытого профиля',
    shown.join(',') === 'N1' && UI._noticeQueueState().active === null &&
    UI._noticeQueueState().queued.join(',') === 'N2' && env.dom.modalBGs().length === 0,
    UI._noticeQueueState());
  env.state.profileOpen = false;
  UI._pumpNotices();
  ok('queue: после закрытия профиля продолжает',
    shown.join(',') === 'N1,N2' && env.dom.modalTitle() === 'N2', UI._noticeQueueState());
  UI.closeModal();
  env.timers.tick(250);

  /* оверлей обучения #tut-root */
  env.dom.tutRoot.classList.remove('hidden');
  enq('N3');
  env.timers.tick(500);
  ok('queue: не показывает при видимом #tut-root',
    UI._noticeQueueState().active === null &&
    env.dom.modalBGs().length === 0 &&
    !shown.includes('N3'), UI._noticeQueueState());
  env.dom.tutRoot.classList.add('hidden');
  UI._pumpNotices();
  ok('queue: после скрытия #tut-root показывает',
    offered(shown, 'N3') && env.dom.modalTitle() === 'N3', UI._noticeQueueState());
  UI.closeModal();
  env.timers.tick(250);

  /* body-классы гейта/профиля */
  env.dom.body.classList.add('sky-consent-open');
  enq('N4');
  env.timers.tick(500);
  ok('queue: не показывает при sky-consent-open',
    UI._noticeQueueState().active === null && env.dom.modalBGs().length === 0);
  env.dom.body.classList.remove('sky-consent-open');
  UI._pumpNotices();
  ok('queue: после снятия гейта показывает',
    env.dom.modalTitle() === 'N4', UI._noticeQueueState());
  UI.closeModal();
  env.timers.tick(250);

  function offered(arr, id) { return arr.indexOf(id) >= 0; }
}

/* ================= 3. when:false не блокирует очередь ================= */
{
  const env = makeEnv();
  const UI = env.UI;
  const shown = [];
  const skipped = [];
  env.state.profileOpen = true;
  UI.enqueueNotice({
    id: 'W1',
    when: function () { return false; },
    show: function () { shown.push('W1'); UI.modal({ title: 'W1' }); },
    onSkip: function (reason) { skipped.push('W1:' + reason); }
  });
  UI.enqueueNotice({
    id: 'W2',
    show: function () { shown.push('W2'); UI.modal({ title: 'W2' }); }
  });
  const q1 = UI._noticeQueueState();
  env.state.profileOpen = false;
  UI._pumpNotices();
  const q2 = UI._noticeQueueState();
  ok('queue: when:false пропускается и не держит очередь навсегда',
    q1.queued.join(',') === 'W1,W2' &&
    shown.join(',') === 'W2' && env.dom.modalTitle() === 'W2' &&
    skipped.length === 1 && skipped[0] === 'W1:when' &&
    q2.queued.length === 0, { q1, q2, shown, skipped });
  UI.closeModal();
  env.timers.tick(250);

  /* show(), не создавший модалку, тоже не застревает */
  let skipSecond = null;
  UI.enqueueNotice({
    id: 'EMPTY',
    show: function () { return false; },
    onSkip: function (reason) { skipSecond = 'EMPTY:' + reason; }
  });
  UI.enqueueNotice({
    id: 'AFTER',
    show: function () { shown.push('AFTER'); UI.modal({ title: 'AFTER' }); }
  });
  ok('queue: show без модалки освобождает слот для следующего',
    skipSecond === 'EMPTY:show-false' && shown[shown.length - 1] === 'AFTER' &&
    env.dom.modalTitle() === 'AFTER', { skipSecond, shown });
  UI.closeModal();
  env.timers.tick(250);
}

/* ================= 4. Закрытие всеми способами + цепочка действий ================= */
{
  const env = makeEnv();
  const UI = env.UI;
  const closed = [];
  UI.enqueueNotice({
    id: 'X',
    show: function () { UI.modal({ title: 'X', dismissible: true }); },
    onClose: function () { closed.push('X'); }
  });
  env.dom.clickClose();
  ok('queue: закрытие крестиком освобождает очередь и вызывает onClose',
    closed.join(',') === 'X' && env.dom.modalBGs().length === 0 &&
    UI._noticeQueueState().active === null, { closed, q: UI._noticeQueueState() });
  env.timers.tick(250);

  UI.enqueueNotice({
    id: 'Y',
    show: function () { UI.modal({ title: 'Y', dismissible: true }); },
    onClose: function () { closed.push('Y'); }
  });
  env.dom.doc.dispatch('keydown', { key: 'Escape' });
  ok('queue: закрытие Escape вызывает onClose и освобождает очередь',
    closed.join(',') === 'X,Y' && env.dom.modalBGs().length === 0);
  env.timers.tick(250);

  UI.enqueueNotice({
    id: 'Z',
    show: function () { UI.modal({ title: 'Z', dismissible: true }); },
    onClose: function () { closed.push('Z'); }
  });
  const bg = env.dom.modalBGs()[0];
  if (bg) bg.dispatch('click', { target: bg });
  ok('queue: клик по фону закрывает и освобождает очередь',
    closed.join(',') === 'X,Y,Z' && env.dom.modalBGs().length === 0);
  env.timers.tick(250);

  /* Действие уведомления открывает следующую (прямую) модалку:
     очередь не должна открывать своё поверх неё, но продолжит после закрытия. */
  const shown = [];
  UI.enqueueNotice({
    id: 'OFFER',
    show: function () {
      shown.push('OFFER');
      UI.modal({
        title: 'Сменить имя?',
        actions: [
          { label: 'Оставить', kind: 'dark' },
          {
            label: 'Сменить имя', kind: 'green',
            onClick: function () { UI.modal({ title: 'Изменить имя' }); }
          }
        ]
      });
    }
  });
  UI.enqueueNotice({
    id: 'NEXT',
    show: function () { shown.push('NEXT'); UI.modal({ title: 'NEXT' }); }
  });
  ok('chain: показано только предложение, NEXT в очереди',
    shown.join(',') === 'OFFER' && env.dom.modalTitle() === 'Сменить имя?' &&
    UI._noticeQueueState().queued.join(',') === 'NEXT', UI._noticeQueueState());
  env.dom.clickAction('Сменить имя');
  ok('chain: действие закрыло предложение и открыло редактор имени',
    env.dom.modalTitle() === 'Изменить имя' && env.dom.modalBGs().length === 1 &&
    shown.join(',') === 'OFFER', { title: env.dom.modalTitle(), shown });
  env.timers.tick(600);
  ok('chain: очередь не вмешивается, пока открыт редактор',
    env.dom.modalTitle() === 'Изменить имя' && shown.join(',') === 'OFFER' &&
    UI._noticeQueueState().queued.join(',') === 'NEXT', UI._noticeQueueState());
  UI.closeModal();
  env.timers.tick(250);
  ok('chain: после закрытия редактора показывается следующее уведомление',
    shown.join(',') === 'OFFER,NEXT' && env.dom.modalTitle() === 'NEXT' &&
    UI._noticeQueueState().active === 'NEXT', { shown, title: env.dom.modalTitle() });
  UI.closeModal();
  env.timers.tick(250);
}

/* ================= 5. welcome.js через реальную очередь ================= */
{
  const env = makeEnv({
    tutorial: 6,
    offlineSummary: { ms: 30 * 60 * 1000, gold: 50, elixir: 10, dark: 0, buildings: 0, troops: 0, raids: 0 }
  });
  env.load('js/ui/welcome.js');
  env.timers.clearAll();
  const UI = env.UI;
  const W = env.sky.Welcome;
  ok('welcome: использует UI.enqueueNotice(id=welcome-back)',
    /UI\.enqueueNotice|enqueueNotice/.test(read('js/ui/welcome.js')) &&
    /welcome-back/.test(read('js/ui/welcome.js')));

  /* чужая модалка блокирует, дубликаты события не плодят очередь */
  UI.modal({ title: 'Обучение пройдено!' });
  W.maybeShow();
  W.maybeShow();
  const qBlocked = UI._noticeQueueState();
  const summaryStill = !!env.sky.State.game.offlineSummary;
  ok('welcome: при открытой модалке сводка остаётся, в очереди одна запись',
    qBlocked.active === null && qBlocked.queued.join(',') === 'welcome-back' &&
    summaryStill && env.dom.modalTitle() === 'Обучение пройдено!', qBlocked);
  UI.closeModal();
  env.timers.tick(200);
  ok('welcome: после закрытия обучения показывается «Пока тебя не было»',
    env.dom.modalTitle() === 'Пока тебя не было' &&
    UI._noticeQueueState().active === 'welcome-back' &&
    !env.sky.State.game.offlineSummary, { title: env.dom.modalTitle(), q: UI._noticeQueueState() });
  UI.closeModal();
  env.timers.tick(250);
  W.maybeShow();
  ok('welcome: повторно не показывается и не ставит дубликат',
    env.dom.modalBGs().length === 0 && UI._noticeQueueState().size === 0 &&
    UI._noticeQueueState().active === null, UI._noticeQueueState());
}

/* ================= 6. profile.js: name-offer через реальную очередь ================= */
{
  const env = makeEnv({ tutorial: 6, namePromptDone: false, nameEdits: 0 });
  env.load('js/ui/profile.js');
  env.timers.clearAll();
  const UI = env.UI;
  const P = env.sky.UI;
  ok('profile: name-offer идёт через очередь (id name-offer)',
    /enqueueNotice\s*\(/.test(read('js/ui/profile.js')) &&
    /name-offer/.test(read('js/ui/profile.js')));

  /* пока открыта чужая модалка — предложение ждёт, повторный вызов дедуплицируется */
  UI.modal({ title: 'Обучение пройдено!' });
  const first = P.maybeOfferNameChange();
  const second = P.maybeOfferNameChange();
  const qBlocked = UI._noticeQueueState();
  ok('name-offer: ждёт закрытия окна обучения и не дублируется',
    first === true && second === false && qBlocked.active === null &&
    qBlocked.queued.join(',') === 'name-offer' &&
    env.sky.State.game.namePromptDone === false &&
    env.dom.modalTitle() === 'Обучение пройдено!', { qBlocked, game: env.sky.State.game });
  UI.closeModal();
  env.timers.tick(200);
  ok('name-offer: после обучения показывает «Сменить имя?» и помечает namePromptDone',
    env.dom.modalTitle() === 'Сменить имя?' &&
    UI._noticeQueueState().active === 'name-offer' &&
    env.sky.State.game.namePromptDone === true &&
    env.state.saves >= 1, { title: env.dom.modalTitle(), q: UI._noticeQueueState(), saves: env.state.saves });
  UI.closeModal();
  env.timers.tick(250);
  ok('name-offer: один раз — повторный вызов ничего не ставит',
    P.maybeOfferNameChange() === false && UI._noticeQueueState().size === 0 &&
    UI._noticeQueueState().active === null, UI._noticeQueueState());

  /* если игрок уже сменил имя (nameEdits >= 1) — помечаем done без модалки */
  const env2 = makeEnv({ tutorial: 6, namePromptDone: false, nameEdits: 1 });
  env2.load('js/ui/profile.js');
  env2.timers.clearAll();
  const r2 = env2.sky.UI.maybeOfferNameChange();
  ok('name-offer: при nameEdits>=1 модалка не ставится, namePromptDone=true',
    r2 === false && env2.sky.State.game.namePromptDone === true &&
    env2.UI._noticeQueueState().size === 0 && env2.dom.modalBGs().length === 0,
    { r2, game: env2.sky.State.game, q: env2.UI._noticeQueueState() });
}

/* ================= 7. Сценарий жалобы: PWA + welcome + обучение + имя ================= */
{
  const env = makeEnv({
    tutorial: 6,
    offlineSummary: { ms: 15 * 60 * 1000, gold: 20, elixir: 0, dark: 0, buildings: 0, troops: 0, raids: 0 }
  });
  env.load('js/ui/welcome.js');
  env.load('js/ui/profile.js');
  env.timers.clearAll();
  const UI = env.UI;
  const order = [];
  /* эмулируем PWA-подсказку через тот же публичный контракт очереди */
  UI.enqueueNotice({
    id: 'pwa-install-hint',
    show: function () { order.push('pwa'); UI.modal({ title: 'SkyNew на экране „Домой“' }); }
  });
  env.sky.Welcome.maybeShow();
  env.sky.UI.maybeOfferNameChange();
  ok('scenario: одновременно открыто только одно уведомление (PWA)',
    env.dom.modalBGs().length === 1 &&
    env.dom.modalTitle() === 'SkyNew на экране „Домой“' &&
    UI._noticeQueueState().active === 'pwa-install-hint' &&
    UI._noticeQueueState().queued.join(',') === 'welcome-back,name-offer',
    UI._noticeQueueState());
  env.dom.clickAction('Понятно');
  env.timers.tick(199);
  ok('scenario: после закрытия PWA до задержки никто не открыт', env.dom.modalBGs().length === 0);
  env.timers.tick(2);
  ok('scenario: вторым открывается «Пока тебя не было»',
    env.dom.modalTitle() === 'Пока тебя не было' &&
    UI._noticeQueueState().active === 'welcome-back' &&
    UI._noticeQueueState().queued.join(',') === 'name-offer', UI._noticeQueueState());
  UI.closeModal();
  env.timers.tick(200);
  ok('scenario: третьим — предложение сменить имя',
    env.dom.modalTitle() === 'Сменить имя?' &&
    UI._noticeQueueState().active === 'name-offer' &&
    UI._noticeQueueState().queued.length === 0, UI._noticeQueueState());
  UI.closeModal();
  env.timers.tick(250);
  ok('scenario: после всех закрытий окон нет', env.dom.modalBGs().length === 0 &&
    UI._noticeQueueState().active === null && UI._noticeQueueState().size === 0);
}

/* ================= 7b. Реальный сценарий: обучение → PWA → welcome → имя ================= */
{
  const env = makeEnv({
    ios: true,
    tutorial: 5,
    offlineSummary: { ms: 20 * 60 * 1000, gold: 30, elixir: 0, dark: 0, buildings: 0, troops: 0, raids: 0 }
  });
  env.load('js/core/pwa.js');
  env.load('js/ui/welcome.js');
  env.load('js/ui/profile.js');
  env.timers.clearAll();
  const UI = env.UI;
  const P = env.sky.PWA;
  ok('real scenario: PWA-модуль загрузился на iOS', !!P && P.isIOS() === true);

  /* Во время обучения (шаг 5) и видимого оверлея ничего не всплывает. */
  env.dom.tutRoot.classList.remove('hidden');
  env.sky.State.game.tutorial = 5;
  P.maybeShowInstallHint();
  env.sky.Welcome.maybeShow();
  env.sky.UI.maybeOfferNameChange();
  env.timers.tick(600);
  ok('real scenario: во время обучения очередь пуста и модалок нет',
    env.dom.modalBGs().length === 0 && UI._noticeQueueState().size === 0 &&
    UI._noticeQueueState().active === null, UI._noticeQueueState());

  /* Шаг 6: сначала показывается «Обучение пройдено!», очередь ждёт его закрытия.
     Сводка «Пока тебя не было» для шага 6 (обучение уже могло завершиться ранее). */
  env.sky.State.game.tutorial = 6;
  env.sky.State.game.offlineSummary = {
    ms: 20 * 60 * 1000, gold: 30, elixir: 0, dark: 0, buildings: 0, troops: 0, raids: 0
  };
  env.sky.Bus.emit('tutorial:step', 6);
  P.maybeShowInstallHint();
  env.sky.Welcome.maybeShow();
  env.sky.UI.maybeOfferNameChange();
  UI.modal({ title: 'Обучение пройдено!', actions: [{ label: 'Отлично', kind: 'primary' }] });
  env.timers.tick(1000);
  ok('real scenario: окно обучения не перекрывается уведомлениями',
    env.dom.modalBGs().length === 1 && env.dom.modalTitle() === 'Обучение пройдено!' &&
    UI._noticeQueueState().active === null &&
    UI._noticeQueueState().queued.join(',') === 'pwa-install-hint,welcome-back,name-offer' &&
    env.localStorage.getItem('skyname_pwa_install_hint_v1') === null,
    UI._noticeQueueState());

  env.dom.tutRoot.classList.add('hidden');
  UI.closeModal();
  env.timers.tick(200);
  ok('real scenario: после обучения первой открывается PWA-подсказка',
    env.dom.modalTitle() === 'SkyNew на экране „Домой“' &&
    UI._noticeQueueState().active === 'pwa-install-hint' &&
    env.localStorage.getItem('skyname_pwa_install_hint_v1') === null,
    { title: env.dom.modalTitle(), q: UI._noticeQueueState() });
  env.dom.clickAction('Понятно');
  env.timers.tick(200);
  ok('real scenario: после «Понятно» PWA ставит флаг и открывается «Пока тебя не было»',
    env.localStorage.getItem('skyname_pwa_install_hint_v1') === '1' &&
    env.dom.modalTitle() === 'Пока тебя не было' &&
    UI._noticeQueueState().active === 'welcome-back',
    { flag: env.localStorage.getItem('skyname_pwa_install_hint_v1'), title: env.dom.modalTitle() });
  env.dom.clickAction('В деревню');
  env.timers.tick(200);
  ok('real scenario: затем предложение сменить имя',
    env.dom.modalTitle() === 'Сменить имя?' &&
    UI._noticeQueueState().active === 'name-offer' &&
    env.sky.State.game.namePromptDone === true,
    { title: env.dom.modalTitle(), q: UI._noticeQueueState() });
  env.dom.clickAction('Оставить');
  env.timers.tick(250);
  ok('real scenario: все окна закрыты, повторный PWA не ставится',
    env.dom.modalBGs().length === 0 && P.maybeShowInstallHint() === false &&
    UI._noticeQueueState().size === 0);
}

/* ================= 8. Статические проверки источников ================= */
{
  const pwa = read('js/core/pwa.js');
  const welcome = read('js/ui/welcome.js');
  const profile = read('js/ui/profile.js');
  const panels = read('js/ui/panels.js');
  ok('sources: очередь в panels.js экспортирует enqueueNotice и _noticeQueueState',
    /UI\.enqueueNotice\s*=/.test(panels) && /UI\._noticeQueueState\s*=/.test(panels) &&
    /UI\._pumpNotices\s*=/.test(panels));
  ok('sources: PWA-подсказка ставится в очередь (id pwa-install-hint), старого setInterval опроса нет',
    /enqueueNotice\s*\(\s*\{[\s\S]*id:\s*'pwa-install-hint'/.test(pwa) &&
    !/setInterval\s*\(/.test(pwa));
  ok('sources: welcome и name-offer используют очередь, id совпадают',
    /enqueueNotice\s*\(\s*\{[\s\S]*id:\s*'welcome-back'/.test(welcome) &&
    /enqueueNotice\s*\(\s*\{[\s\S]*id:\s*'name-offer'/.test(profile));
  ok('sources: окно обучения «Обучение пройдено!» — обычный UI.modal, очередь ждёт его закрытия',
    /UI\.modal\s*\(\s*\{[\s\S]*title:\s*'Обучение пройдено!'/.test(read('js/ui/tutorial.js')));
}

if (fail) {
  console.log('\ntest_notice_queue: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_notice_queue: ' + pass + ' passed, 0 failed');
