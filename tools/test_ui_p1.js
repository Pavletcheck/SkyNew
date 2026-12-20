#!/usr/bin/env node
/* P1/P2 UI-проверки без браузера: node tools/test_ui_p1.js
 * viewport/pinch-zoom, доступность consent-gate, toast без innerHTML,
 * обучение (5 рыцарей + бесплатный Ядрострел), «Собрать всё» в welcome,
 * pinch-жест карты Кампании, честный магазин алмазов и kill switch. */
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

class FakeEl {
  constructor(tag) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.style = {};
    this.dataset = {};
    this.attrs = {};
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
    this._children = [];
    this._classes = new Set();
    this._listeners = {};
    this.isConnected = true;
    this.parentNode = null;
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
  get className() { return Array.from(this._classes).join(' '); }
  set className(v) { this._classes = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
  get children() { return this._children; }
  get firstChild() { return this._children[0] || null; }
  get firstElementChild() { return this._children[0] || null; }
  appendChild(el) {
    if (el) { el.parentNode = this; this._children.push(el); }
    return el;
  }
  removeChild(el) {
    const i = this._children.indexOf(el);
    if (i >= 0) this._children.splice(i, 1);
    if (el) el.parentNode = null;
    return el;
  }
  addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  setAttributeNS(ns, k, v) { this.attrs[k] = String(v); this.attrs['ns:' + k] = String(ns); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  focus() { this.focused = true; }
}

/* ================= 1. index.html ================= */
{
  const html = read('index.html');
  const viewport = (html.match(/<meta\s+name="viewport"\s+content="([^"]+)"/) || [])[1] || '';
  ok('index: viewport без user-scalable=no', !/user-scalable\s*=\s*no/i.test(viewport), viewport);
  ok('index: viewport без maximum-scale=1', !/maximum-scale\s*=\s*1/i.test(viewport), viewport);
  ok('index: viewport разрешает pinch-zoom и safe-area',
    /width=device-width/.test(viewport) && /initial-scale=1/.test(viewport) &&
    /viewport-fit=cover/.test(viewport), viewport);

  ok('index: consent-gate — role=dialog/aria-modal/aria-labelledby/aria-describedby',
    /id="consent-gate"[^>]*role="dialog"/.test(html) &&
    /id="consent-gate"[^>]*aria-modal="true"/.test(html) &&
    /id="consent-gate"[^>]*aria-labelledby="consent-title"/.test(html) &&
    /id="consent-gate"[^>]*aria-describedby="consent-desc"/.test(html) &&
    /id="consent-desc"/.test(html));
  ok('index: consent-card имеет tabindex="-1"', /class="consent-card"[^>]*tabindex="-1"/.test(html));
  ok('index: #btn-settings имеет aria-label', /id="btn-settings"[^>]*aria-label="[^"]+"/.test(html));

  const indexVersion = (JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'version.json'), 'utf8')).version || '');
  const escVer = indexVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  ok('index: подключены js/core/economy.js и js/core/season.js нужной версии',
    !!indexVersion &&
    new RegExp('src="js\\/core\\/economy\\.js\\?v=' + escVer + '"').test(html) &&
    new RegExp('src="js\\/core\\/season\\.js\\?v=' + escVer + '"').test(html));
  const posProgress = html.indexOf('js/core/progress.js');
  const posEconomy = html.indexOf('js/core/economy.js');
  const posSeason = html.indexOf('js/core/season.js');
  ok('index: economy.js и season.js подключены после progress.js',
    posProgress > 0 && posEconomy > posProgress && posSeason > posProgress,
    { posProgress, posEconomy, posSeason });
}

/* ================= 2. consent-gate focus trap (main.js) ================= */
{
  const src = read('js/main.js');
  ok('main: consent focus-trap — обработчик keydown и цикл Tab',
    /consentKeyHandler/.test(src) && /ev\.key !== 'Tab'/.test(src) &&
    /ev\.shiftKey/.test(src) && /items\[items\.length - 1\]\.focus\(\)/.test(src));
  ok('main: consent — Escape не закрывает гейт',
    /ev\.key === 'Escape'/.test(src) && /consentOpen/.test(src));
  ok('main: consent — фон #app получает inert и aria-hidden',
    /setConsentBackgroundInert/.test(src) &&
    /getElementById\('app'\)/.test(src) &&
    /setAttribute\('inert', ''\)/.test(src) &&
    /setAttribute\('aria-hidden', 'true'\)/.test(src));
  ok('main: consent — фокус внутрь при открытии и возврат на #btn-play при закрытии',
    /focusConsentEntry/.test(src) &&
    /const fallback = document\.getElementById\('btn-play'\)/.test(src) &&
    /consentLastFocus/.test(src));
}

/* ================= 3. toast.js без innerHTML ================= */
{
  const src = read('js/ui/toast.js');
  ok('toast.js: нет innerHTML', !/innerHTML/.test(src));
  ok('toast.js: DOM через createElementNS/use href/textContent',
    /createElementNS/.test(src) && /setAttributeNS/.test(src) &&
    /textContent = String\(text\)/.test(src));

  const timers = [];
  const doc = {
    readyState: 'complete',
    head: new FakeEl('head'),
    documentElement: new FakeEl('html'),
    body: new FakeEl('body'),
    createElement(tag) { return new FakeEl(tag); },
    createElementNS(ns, tag) { const el = new FakeEl(tag); el.ns = ns; return el; },
    getElementById(id) {
      if (id === 'toast-root') {
        return doc.body.children.find(function (c) { return c.id === 'toast-root'; }) || null;
      }
      return null;
    },
    querySelector() { return null; },
    addEventListener() {}
  };
  const ctx = {
    console: console,
    document: doc,
    innerWidth: 390,
    setTimeout: function (fn) { timers.push(fn); return timers.length; },
    clearTimeout: function () {},
    addEventListener: function () {},
    MutationObserver: null
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'js/ui/toast.js' });

  const UI = ctx.Sky.UI;
  const el = UI.toast('Привет <b>мир</b>', 'gold', 'gold');
  ok('toast: вернул элемент с иконкой svg/use и span.textContent',
    !!el && el.children.length === 2 &&
    el.children[0].tagName === 'SVG' &&
    el.children[0].children[0].tagName === 'USE' &&
    el.children[0].children[0].attrs.href === '#i-gold' &&
    el.children[1].tagName === 'SPAN' &&
    el.children[1].textContent === 'Привет <b>мир</b>',
    el && el.children.map(function (c) { return c.tagName + ':' + c.textContent; }));
  const rootEl = doc.getElementById('toast-root');
  ok('toast: root имеет aria-live=polite', !!rootEl && rootEl.attrs['aria-live'] === 'polite');
  UI.toast('a'); UI.toast('b'); UI.toast('c');
  ok('toast: держит не больше MAX=3 тостов', rootEl.children.length === 3, rootEl.children.length);
  UI.clearToasts();
  ok('toast: clearToasts очищает контейнер', rootEl.children.length === 0, rootEl.children.length);
}

/* ================= 4. tutorial.js: 5 рыцарей + бесплатный Ядрострел ================= */
{
  const src = read('js/ui/tutorial.js');
  ok('tutorial: текст шага 2 про 5 рыцарей', /5 рыцарей/.test(src) && /TUTORIAL_KNIGHTS = 5/.test(src));
  ok('tutorial: нет требования 20 рыцарей', !/Натренируй 20/.test(src) && !/\/20/.test(src) && !/>= 20/.test(src));
  ok('tutorial: прогресс «Готово: n/5» и проверка >= TUTORIAL_KNIGHTS',
    /\/' \+ TUTORIAL_KNIGHTS/.test(src) && />= TUTORIAL_KNIGHTS/.test(src));
  ok('tutorial: карточка не перекрывает цель (проверка overlaps/кандидатов)',
    /overlaps\(left, top, target, 6\)/.test(src) && /targetInPanel/.test(src));

  const handlers = {};
  const game = { tutorial: 2, tutorialGold: 0, army: { knight: 5 }, buildings: [] };
  const state = {
    game: game,
    scheduleSave() {},
    changed() {},
    countOf() { return 0; },
    thLevel() { return 1; },
    def() { return { size: [1, 1] }; }
  };
  const ctx = {
    console: console,
    document: { addEventListener() {}, hidden: false },
    addEventListener() {},
    setTimeout: function () { return 0; },
    clearTimeout: function () {},
    requestAnimationFrame: function () { return 0; },
    Sky: {
      Bus: {
        on(name, fn) { (handlers[name] = handlers[name] || []).push(fn); },
        emit() { /* оверлей в этом тесте не строим */ }
      },
      State: state,
      Scenes: { currentName: 'village' },
      UI: { _style() {}, _icon() { return ''; }, modal() {}, toast() {} }
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'js/ui/tutorial.js' });
  const T = ctx.Sky.Tutorial;
  const meta = T.metaFor(2);
  ok('tutorial: metaFor(2) показывает «5 рыцарей» и «Готово: 5/5»',
    /5 рыцарей/.test(meta.title) && /Готово: 5\/5/.test(meta.text), meta);
  T.checkProgress();
  ok('tutorial: шаг 2 завершается при 5 рыцарях', game.tutorial === 3, game.tutorial);

  const panels = read('js/ui/panels.js');
  ok('panels: бесплатный Ядрострел на шаге 4 (tutorialFreeCannon + «Бесплатно»)',
    /function tutorialFreeCannon/.test(panels) &&
    /\(Number\(g\.tutorial\) \|\| 0\) === 4/.test(panels) &&
    /Бесплатно/.test(panels) && /tutorial-free/.test(panels));
  ok('panels: карточка магазина активируется с клавиатуры (Enter/Space)',
    /ev\.key === 'Enter' \|\| ev\.key === ' ' \|\| ev\.key === 'Spacebar'/.test(panels));
}

/* ================= 5. welcome.js: «Собрать всё» + событие возврата ================= */
{
  const src = read('js/ui/welcome.js');
  ok('welcome: есть кнопка «Собрать всё» и вызовы collectAll/collectAllPreview',
    /Собрать всё/.test(src) && /S\.collectAll\(\)/.test(src) && /S\.collectAllPreview\(\)/.test(src));
  ok('welcome: акцент «Событие возврата» для отсутствия >= 3 дней',
    /3 \* 24 \* 3600 \* 1000/.test(src) && /Событие возврата/.test(src) && /С возвращением!/.test(src));

  function runWelcome(summary, previewTotal) {
    let lastModal = null;
    const toasts = [];
    let collected = false;
    const game = { tutorial: 6, offlineSummary: summary };
    const ctx = {
      console: console,
      setTimeout: function () { return 0; },
      clearTimeout: function () {},
      addEventListener: function () {},
      Sky: {
        Bus: { on() {}, emit() {} },
        Scenes: { currentName: 'village' },
        State: {
          game: game,
          takeOfflineSummary() {
            const s = game.offlineSummary;
            game.offlineSummary = null;
            return s;
          },
          collectAllPreview() { return { total: previewTotal, pendingTotal: previewTotal }; },
          collectAll() { collected = true; return { gold: 120, elixir: 30, dark: 0 }; }
        },
        UI: {
          _style() {},
          modal(opts) { lastModal = opts; return new FakeEl('div'); },
          enqueueNotice(opts) {
            if (!opts || typeof opts.show !== 'function') return false;
            if (typeof opts.when === 'function' && !opts.when()) return false;
            opts.show();
            return true;
          },
          toast(t, k, i) { toasts.push({ t: t, k: k, i: i }); }
        }
      }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(src, ctx, { filename: 'js/ui/welcome.js' });
    ctx.Sky.Welcome.maybeShow();
    return { lastModal, toasts, wasCollected: function () { return collected; } };
  }

  ok('welcome: уведомление ставится в общую очередь (id welcome-back)',
    /enqueueNotice\s*\(/.test(src) && /welcome-back/.test(src));

  const day = 24 * 3600 * 1000;
  const r = runWelcome({
    ms: 4 * day, gold: 500, elixir: 200, dark: 0, buildings: 1, troops: 2, raids: 0
  }, 700);
  ok('welcome: модалка показывает блок события возврата',
    !!r.lastModal && /Событие возврата/.test(r.lastModal.bodyHTML) &&
    /С возвращением!/.test(r.lastModal.bodyHTML), r.lastModal && r.lastModal.bodyHTML);
  const collectAct = r.lastModal && r.lastModal.actions.filter(function (a) { return a.label === 'Собрать всё'; })[0];
  const villageAct = r.lastModal && r.lastModal.actions.filter(function (a) { return a.label === 'В деревню'; })[0];
  ok('welcome: кнопки «Собрать всё» и «В деревню» есть',
    !!collectAct && !!villageAct, r.lastModal && r.lastModal.actions.map(function (a) { return a.label; }));
  if (collectAct) collectAct.onClick({});
  ok('welcome: «Собрать всё» вызывает collectAll и показывает toast с суммой',
    r.wasCollected() && r.toasts.some(function (x) {
      return /Собрано: 120 золота · 30 эфира/.test(x.t);
    }), r.toasts);

  const r2 = runWelcome({
    ms: 30 * 60 * 1000, gold: 10, elixir: 0, dark: 0, buildings: 0, troops: 0, raids: 0
  }, 0);
  ok('welcome: без накопленного кнопки «Собрать всё» нет',
    !!r2.lastModal && !r2.lastModal.actions.some(function (a) { return a.label === 'Собрать всё'; }));
  ok('welcome: при коротком отсутствии нет блока события возврата',
    !!r2.lastModal && !/Событие возврата/.test(r2.lastModal.bodyHTML));
}

/* ================= 6. campaign.js: pinch-zoom карты ================= */
{
  const src = read('js/pve/campaign.js');
  ok('campaign: два пальца — pointerdown/move/up/cancel с pointerId',
    /pointerdown/.test(src) && /pointermove/.test(src) &&
    /pointerup/.test(src) && /pointercancel/.test(src) &&
    /e\.pointerId/.test(src) && /pinchPointers/.test(src));
  ok('campaign: touch-action none на канвасе карты',
    /touchAction = 'none'/.test(src));
  ok('campaign: зум clamp 0.62..maxZoom и якорь середины пальцев',
    /clamp\(p\.z0 \* \(dist \/ p\.dist0\), 0\.62, maxZoom\(\)\)/.test(src) &&
    /wx: \(cx - viewW\(\) \/ 2\) \/ z0 \+ M\.cam\.x/.test(src));
  ok('campaign: onPointer игнорирует drag при двух пальцах (нет двойного панорамирования)',
    /M\.pinchPointers\.size >= 2\) return;/.test(src));
  ok('campaign: pinch-слушатели снимаются при exit и сбрасываются',
    /if \(M\.offPinch\) \{ M\.offPinch\(\); M\.offPinch = null; \}/.test(src) &&
    /pinchPointersClear\(\)/.test(src));
}

/* ================= 7. gems.js: честные метки, лимит рекламы, kill switch ================= */
{
  const src = read('js/ui/gems.js');
  ok('gems: нет фиктивных «−%», «Хит» и «Первый раз» в разметке',
    !/gs-save/.test(src) && !/gs-badge hit/.test(src) && !/Первый раз/.test(src) &&
    !/savePill/.test(src) && !/packSavePct/.test(src));
  ok('gems: «Выгодно» вычисляется по реальному лучшему курсу',
    /function bestValuePackId/.test(src) && /p\.id === bestId/.test(src));
  ok('gems: дневной лимит рекламы 5/день и понятное сообщение об исчерпании',
    /AD_DAILY_LIMIT = 5/.test(src) && /function adRemaining/.test(src) &&
    /g\.adDay/.test(src) && /g\.adCount/.test(src) &&
    /На сегодня реклама закончилась/.test(src));
  ok('gems: kill switch платежей GET /payments/status',
    /\/payments\/status/.test(src) && /function isPayBlocked/.test(src) &&
    /Покупки временно недоступны/.test(src));

  function runGems(opts) {
    opts = opts || {};
    let adRemainingValue = opts.adRemaining == null ? 5 : opts.adRemaining;
    let purchaseStateValue = opts.purchaseState || 'ready';
    let lastModal = null;
    const panel = new FakeEl('div');
    const bodyEl = new FakeEl('div');
    panel.querySelector = function (sel) { return sel === '.gs-body' ? bodyEl : null; };
    const game = {
      tutorial: 6,
      resources: { gems: 100, gold: 0, elixir: 0, dark: 0 },
      builders: 2,
      lastDaily: 0,
      lastAd: 0,
      gemShop: { adAt: { small: 0, big: 0 } },
      buildings: []
    };
    const state = {
      game: game,
      amount(cur) { return game.resources[cur] || 0; },
      formatNumber(n) { return String(Math.round(Number(n) || 0)); },
      maxBuilders() { return 4; },
      freeBuilders() { return 2; },
      thLevel() { return 1; },
      dailyAvailable() { return false; },
      adAvailable() { return adRemainingValue > 0; },
      adRemaining() { return adRemainingValue; },
      resourceGemCost() { return 1; },
      capacity() { return 1000; },
      canAfford() { return false; },
      builderGateTH() { return 5; },
      builderPrice() { return 50; },
      changed() {}
    };
    const ctx = {
      console: console,
      document: { readyState: 'complete', head: new FakeEl('head'), documentElement: new FakeEl('html'),
        body: new FakeEl('body'), addEventListener() {},
        createElement(tag) { return new FakeEl(tag); },
        getElementById() { return null; }, querySelector() { return null; } },
      setTimeout: function () { return 0; },
      clearTimeout: function () {},
      fetch: undefined,
      Sky: {
        Config: { PAYMENTS: { url: 'https://skynew.space', enabled: true, vk: true, web: false }, SUPPORT_URL: 'mailto:s@x' },
        Platform: {
          isVkContext() { return false; },
          purchaseState() { return purchaseStateValue; },
          purchaseMode() { return purchaseStateValue === 'web' ? 'web' : 'vk'; },
          canShowAd() { return true; },
          syncPurchases() { return Promise.resolve({ ok: true, orders: [] }); }
        },
        Data: { buildings: { citadel: { name: 'Цитадель' } } },
        Bus: { on() {}, emit() {} },
        State: state,
        UI: {
          _style() {},
          _icon(id) { return '<svg aria-hidden="true"><use href="#' + id + '"/></svg>'; },
          toast() {},
          modal(o) { lastModal = o; return panel; },
          refresh() {},
          confirm() {}
        }
      }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(src, ctx, { filename: 'js/ui/gems.js' });
    return {
      open() { ctx.Sky.UI.openGems(); return lastModal ? lastModal.bodyHTML : ''; },
      setAd(n) { adRemainingValue = n; },
      setState(s) { purchaseStateValue = s; }
    };
  }

  const g1 = runGems({ adRemaining: 2, purchaseState: 'ready' });
  const body1 = g1.open();
  ok('gems(runtime): карточки наборов без «Хит»/«Первый раз»/«−%»',
    /gs-badge best/.test(body1) && !/Первый раз/.test(body1) && !/Хит/.test(body1) &&
    !/−\d+%/.test(body1) && (body1.match(/gs-badge best/g) || []).length === 1);
  ok('gems(runtime): реклама показывает остаток 2 из 5',
    /осталось 2 из 5/.test(body1) && !/На сегодня реклама закончилась/.test(body1));
  g1.setAd(0);
  const body0 = g1.open();
  ok('gems(runtime): при лимите 0 — «На сегодня реклама закончилась» и без +2 на карточке рекламы',
    /На сегодня реклама закончилась/.test(body0) && /Лимит на сегодня/.test(body0));
  const adCard = (body0.match(/<div class="gs-gift off"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/) || [''])[0];
  ok('gems(runtime): в исчерпанной карточке рекламы нет gs-gift-reward', !/gs-gift-reward/.test(adCard), adCard);
}

/* ================= 8. panels.js: доступность модалок/панелей ================= */
{
  const src = read('js/ui/panels.js');
  ok('panels: UI.modal — role=dialog, aria-modal, focus-trap, Escape только если dismissible',
    /setAttribute\('role', 'dialog'\)/.test(src) &&
    /setAttribute\('aria-modal', 'true'/.test(src) &&
    /modalFocusables/.test(src) && /modalDismissible/.test(src) &&
    /ev\.key !== 'Tab'/.test(src) && /ev\.shiftKey/.test(src));
  ok('panels: фон модалки inert/aria-hidden без inert на весь #app',
    /setModalBackgroundInert/.test(src) && /el\.setAttribute\('inert', ''\)/.test(src) &&
    /#modal-root может лежать внутри #app/.test(src));
  ok('panels: кастомные панели получили role=dialog и aria-label',
    /shopEl\.setAttribute\('role', 'dialog'\)/.test(src) &&
    /shopEl\.setAttribute\('aria-label', 'Магазин'\)/.test(src) &&
    /armyEl\.setAttribute\('role', 'dialog'\)/.test(src) &&
    /sheetEl\.setAttribute\('role', 'dialog'\)/.test(src));
}

/* ================= 9. CSS: prefers-reduced-motion и подсветка ================= */
{
  const css = read('css/style.css');
  ok('style.css: prefers-reduced-motion сохранён и покрывает подсветку обучения',
    /@media \(prefers-reduced-motion: reduce\)/.test(css) &&
    /\.card\.tutorial-free/.test(css));
  const tut = read('js/ui/tutorial.js');
  ok('tutorial.js: prefers-reduced-motion отключает пульсацию кольца',
    /@media \(prefers-reduced-motion:reduce\)/.test(tut) && /#tut-ring\{animation:none;\}/.test(tut));
}

/* ================= 10. Профиль: центрирование блоков на широком экране ================= */
{
  const prof = read('js/ui/profile.js');
  ok('profile: облачный ряд, предупреждение и «Прогресс» центрируются (margin auto, display:flex)',
    /\.prof-cloud-row\{[^}]*margin:0 auto 10px/.test(prof) &&
    /\.prof-recovery-warn\{[^}]*margin:0 auto 10px/.test(prof) &&
    /\.prof-progress-btn\{[^}]*display:flex[^}]*box-sizing:border-box[^}]*margin:0 auto 10px/.test(prof));
}

/* ================= 11. Имена: подключение модуля и предложение после туториала ================= */
{
  const html = read('index.html');
  const prof = read('js/ui/profile.js');
  ok('index: подключён js/core/names.js', /src="js\/core\/names\.js\?v=/.test(html));
  ok('profile: проверка имени через сервер и предложение сменить имя после обучения',
    /checkAvailable\(/.test(prof) && /maybeOfferNameChange/.test(prof) &&
    /tutorial:step/.test(prof) && /namePromptDone/.test(prof));
}

/* ================= 12. Смартфоны: ландшафтный док, скрытие +/−, модалки ================= */
{
  const css = read('css/style.css');
  const panels = read('js/ui/panels.js');
  const prof = read('js/ui/profile.js');
  const main = read('js/main.js');
  const prog = read('css/progress.css');
  ok('landscape: «В бой» справа, «Меню» и «Строить» слева, +/− скрыты',
    /@media \(orientation: landscape\) and \(max-height: 560px\) and \(max-width: 1024px\)/.test(css) &&
    /#dock \.dock-btn\[data-id="shop"\]\s*\{\s*order:\s*1;?\s*\}/.test(css) &&
    /#dock \.dock-btn\[data-id="profile"\]\s*\{\s*order:\s*2;?\s*\}/.test(css) &&
    /#dock \.dock-btn\[data-id="attack"\]\s*\{\s*order:\s*3;\s*margin-left:\s*auto;/.test(css) &&
    /#view-buttons \[data-view="in"\],[\s\S]*?#view-buttons \[data-view="out"\]\s*\{\s*display:\s*none !important;\s*\}/.test(css));
  ok('модалки: крестик absolute (не уезжает при скролле), тело скроллится, --vvh',
    /\.sky-modal-x\{position:absolute;top:8px;right:8px;width:48px;height:48px;min-width:48px;margin:0;z-index:6;\}/.test(panels) &&
    /\.modal\s*\{[\s\S]*?overflow:\s*hidden;/.test(css) && /max-height:\s*min\(calc\(var\(--vvh/.test(css) &&
    /\.modal-body\s*\{[\s\S]*?overflow-y:\s*auto;/.test(css) && /--vvh/.test(main) &&
    /var\(--vvh/.test(prog));
  ok('мобильные панели: safe-area и низкий ландшафт (профиль/магазин/армия/карточка)',
    /\.sky-profile\{top:calc\(8px \+ var\(--safe-t\)\)/.test(prof) &&
    /\.shop, \.sky-army\{top:calc\(8px \+ var\(--safe-t\)\)/.test(panels) &&
    /\.sheet \{[\s\S]*?overflow:\s*hidden;/.test(css) && /sheet-body/.test(panels) &&
    /\.sheet-body \{[\s\S]*?overflow-y:\s*auto;/.test(css) &&
    /orientation: landscape/.test(prof) && /orientation: landscape/.test(panels));
}

/* ================= 13. PWA, компактный ландшафтный HUD и ровный правый столбик ================= */
{
  const html = read('index.html');
  const version = (JSON.parse(read('version.json')).version || '');
  const escVer = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  ok('version: релиз 20261218-33', version === '20261218-33', version);
  ok('index: manifest/apple-touch-icon/мета standalone + pwa.js нужной версии',
    /<link\s+rel="manifest"\s+href="manifest\.webmanifest">/.test(html) &&
    /<link\s+rel="apple-touch-icon"\s+sizes="180x180"\s+href="assets\/pwa\/apple-touch-icon-180\.png">/.test(html) &&
    /name="apple-mobile-web-app-title"\s+content="SkyNew"/.test(html) &&
    /name="apple-mobile-web-app-status-bar-style"\s+content="black-translucent"/.test(html) &&
    new RegExp('src="js/core/pwa\\.js\\?v=' + escVer + '"').test(html));

  const css = read('css/style.css');
  const panels = read('js/ui/panels.js');
  const prof = read('js/ui/profile.js');

  const portraitBlock = (css.match(/@media \(max-width: 520px\) \{[\s\S]*?\n\}/) || [''])[0];
  ok('hud portrait: res min(32vw,132px), bonus уже — min(21.5vw,88px)',
    /#hud \.hud-res-col \{ width: min\(32vw, 132px\); \}/.test(portraitBlock) &&
    /#hud \.hud-bonus-col \{ width: min\(21\.5vw, 88px\); \}/.test(portraitBlock) &&
    !/#hud \.hud-res-col,\s*#hud \.hud-bonus-col \{ width: min\(28vw, 108px\); \}/.test(portraitBlock),
    portraitBlock);
  const p380 = (css.match(/@media \(max-width: 380px\) \{[\s\S]*?\n\}/) || [''])[0];
  const p340 = (css.match(/@media \(max-width: 340px\) \{[\s\S]*?\n\}/) || [''])[0];
  ok('hud portrait <=380/<=340: res 31.5vw/30vw, bonus уже — 21vw/20vw',
    /#hud \.hud-res-col \{ width: 31\.5vw; \}/.test(p380) &&
    /#hud \.hud-bonus-col \{ width: 21vw; \}/.test(p380) &&
    /#hud \.hud-res-col \{ width: 30vw; \}/.test(p340) &&
    /#hud \.hud-bonus-col \{ width: 20vw; \}/.test(p340),
    { p380, p340 });

  const landBlock = (css.match(/@media \(orientation: landscape\) and \(max-height: 560px\) and \(max-width: 1024px\) \{[\s\S]*?\n\}/) || [''])[0];
  ok('hud landscape: res min(16vw,124px), bonus уже — min(11vw,84px), бары 38px, жетон/кубок 38px, правый HUD 104px, награды 30px',
    /#hud \.hud-res-col \{ width: min\(16vw, 124px\);/.test(landBlock) &&
    /#hud \.hud-bonus-col \{ width: min\(11vw, 84px\);/.test(landBlock) &&
    /#hud \.hud-right \{ width: 104px;/.test(landBlock) &&
    /#hud \.hud-bar \{ height: 38px;/.test(landBlock) &&
    /#hud \.hud-medal \{ width: 38px; height: 38px;/.test(landBlock) &&
    /#hud \.hud-r-cup \{ min-width: 38px; height: 38px;/.test(landBlock) &&
    /#hud \.hud-r-rewards \{ height: 30px;/.test(landBlock) &&
    /#hud \.hud-gem, #hud \.hud-builder \{ height: 38px; \}/.test(landBlock) &&
    /#hud \.hud-left \{ gap: 4px; \}/.test(landBlock),
    landBlock.slice(0, 400));

  ok('right stack landscape: «Вся база» 48px, «Собрать» 84×44, bottom 152/100 + safe-b (зазоры 8px)',
    /#view-buttons \{[^}]*right: calc\(28px \+ env\(safe-area-inset-right, 0px\)\);[^}]*bottom: calc\(152px \+ var\(--safe-b\)\);/.test(landBlock) &&
    /#view-buttons \.btn-icon \{ width: 48px; min-width: 48px; height: 48px; min-height: 48px;/.test(landBlock) &&
    /\.collect-all \{[^}]*right: calc\(10px \+ env\(safe-area-inset-right, 0px\)\);[^}]*bottom: calc\(100px \+ var\(--safe-b\)\);[^}]*width: 84px;[^}]*min-width: 84px;[^}]*height: 44px;[^}]*min-height: 44px;/.test(landBlock),
    landBlock.slice(-900));

  const posPanelsOld = panels.indexOf('@media (min-width:521px) and (max-width:899px){');
  const posPanelsLand = panels.lastIndexOf('@media (orientation: landscape) and (max-height: 560px) and (max-width: 1024px){');
  ok('dock landscape (panels.js): переопределения после медиа 521..899 — кнопки 64px, «В бой» 84px, подписи компактные',
    posPanelsOld > 0 && posPanelsLand > posPanelsOld &&
    /\.dock-btn\{width:64px;height:64px;border-radius:18px;gap:1px;padding:0;\}/.test(panels) &&
    /\.dock-btn\.big\{width:84px;height:84px;border-radius:22px;margin-bottom:0;\}/.test(panels) &&
    /\.dock-btn \.lbl\{font-size:12px;letter-spacing:-\.3px;\}/.test(panels) &&
    /#dock\{align-items:flex-end;gap:8px;\}/.test(panels),
    { posPanelsOld, posPanelsLand });

  ok('profile: кнопки data-act="install"/"fullscreen" (type=button, aria-label, скрытие VK/standalone, тосты)',
    /<button type="button" class="btn btn-green prof-action" data-act="install" aria-label="/.test(prof) &&
    /<button type="button" class="btn btn-dark prof-action" data-act="fullscreen" aria-label="/.test(prof) &&
    /function pwaIsVk\(\)/.test(prof) && /Sky\.PWA\.isVK/.test(prof) &&
    /isStandalone\(\)/.test(prof) && /canInstall\(\)/.test(prof) &&
    /promptInstall\(\)/.test(prof) && /toggleFullscreen\(\)/.test(prof) &&
    /pwa:fullscreen/.test(prof) && /Выйти из полного экрана/.test(prof) &&
    /На экран „Домой“/.test(prof) && /Поделиться → На экран „Домой“ → Добавить/.test(prof) &&
    /prof-actions \.prof-action:last-child:nth-child\(odd\)/.test(prof));

  ok('style.css: @media (display-mode: standalone) скрывает кнопки установки/фуллскрина',
    /@media \(display-mode: standalone\) \{[\s\S]*?data-act="install"[\s\S]*?data-act="fullscreen"[\s\S]*?display: none !important;[\s\S]*?\}/.test(css));
}

if (fail) {
  console.log('\ntest_ui_p1: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_ui_p1: ' + pass + ' passed, 0 failed');
