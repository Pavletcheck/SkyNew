/* SkyNew — PWA/standalone, подсказка установки, Fullscreen API.
 *
 * Возможности:
 *   isStandalone(), isIOS(), isVK(), installMode();
 *   canInstall(), promptInstall(), initInstallPrompt() — Android/Chrome установка;
 *   canFullscreen(), isFullscreen(), toggleFullscreen() — кнопка «Во весь экран»;
 *   регистрация минимального /sw.js (ничего не кэширует);
 *   одноразовая подсказка для iOS Safari «На экран „Домой“».
 *
 * Модуль безопасно работает при отсутствии API и в окружении без DOM
 * (всё в try/catch), чтобы никогда не мешать запуску игры.
 */
(function () {
  'use strict';
  const win = typeof window !== 'undefined' ? window : null;
  win.Sky = win.Sky || {};
  const Sky = win.Sky;

  const HINT_KEY = 'skyname_pwa_install_hint_v1';
  const HINT_TEXT = 'Добавь SkyNew на экран „Домой“ — игра откроется без адресной строки ' +
    'и панелей Safari: Поделиться → На экран „Домой“ → Добавить.';

  let deferredPrompt = null;
  let promptBound = false;
  let fsBound = false;
  let inited = false;
  let lastFs = false;
  let hintWatchStarted = false;
  let hintTimer = null;
  let hintTimeout = null;
  let hintShowing = false;
  let hintMemoryShown = false;

  function getDoc() {
    try {
      if (typeof document !== 'undefined' && document) return document;
      if (win && win.document) return win.document;
    } catch (e) { /* ignore */ }
    return null;
  }

  function getNav() {
    try {
      if (typeof navigator !== 'undefined' && navigator) return navigator;
      if (win && win.navigator) return win.navigator;
    } catch (e) { /* ignore */ }
    return null;
  }

  function getLoc() {
    try {
      if (win && win.location) return win.location;
      if (typeof location !== 'undefined' && location) return location;
    } catch (e) { /* ignore */ }
    return null;
  }

  function emit(name, payload) {
    try {
      const B = Sky.Bus;
      if (B && typeof B.emit === 'function') B.emit(name, payload);
    } catch (e) { /* ignore */ }
  }

  function onBus(name, fn) {
    try {
      const B = Sky.Bus;
      if (B && typeof B.on === 'function') B.on(name, fn);
    } catch (e) { /* ignore */ }
  }

  /* ---------- окружение ---------- */
  function isStandalone() {
    try {
      if (win && typeof win.matchMedia === 'function') {
        const mq = win.matchMedia('(display-mode: standalone)');
        if (mq && mq.matches) return true;
      }
      if (win && win.matchMedia === undefined && typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function') {
        const mq2 = window.matchMedia('(display-mode: standalone)');
        if (mq2 && mq2.matches) return true;
      }
    } catch (e) { /* ignore */ }
    try {
      const nav = getNav();
      if (nav && (nav.standalone === true || nav.standalone === 1)) return true;
    } catch (e) { /* ignore */ }
    return false;
  }

  function isIOS() {
    try {
      const nav = getNav();
      if (!nav) return false;
      const ua = String(nav.userAgent || '');
      const plat = String(nav.platform || '');
      if (/iPad|iPhone|iPod/i.test(ua) || /iPad|iPhone|iPod/i.test(plat)) return true;
      // iPadOS 13+ в десктопном режиме: MacIntel + тач-экран.
      if (/Macintosh/i.test(ua) && (Number(nav.maxTouchPoints) || 0) > 1) return true;
    } catch (e) { /* ignore */ }
    return false;
  }

  function isVK() {
    try {
      const P = Sky.Platform;
      if (P && typeof P.isVkContext === 'function' && P.isVkContext()) return true;
    } catch (e) { /* ignore */ }
    try {
      const loc = getLoc();
      const host = (loc && loc.hostname) || '';
      if (/(^|\.)vk\.(com|ru)$/i.test(host)) return true;
      const q = new URLSearchParams((loc && loc.search) || '');
      if (q.has('vk_app_id') || q.has('vk_user_id') || q.has('vk_platform')) return true;
    } catch (e) { /* ignore */ }
    try {
      if (win && win.vkBridge) return true;
    } catch (e) { /* ignore */ }
    try {
      const doc = getDoc();
      const body = doc && doc.body;
      if (body && body.classList && typeof body.classList.contains === 'function' &&
          body.classList.contains('vk-mode')) return true;
    } catch (e) { /* ignore */ }
    return false;
  }

  /* Режим установки: 'standalone' — уже открыто как приложение;
     'ios' — Safari/iOS (установка вручную через «Поделиться»);
     'android' — есть отложенный beforeinstallprompt (Chrome/Android/десктоп);
     'none' — установка недоступна или контекст ВК. */
  function installMode() {
    if (isStandalone()) return 'standalone';
    if (isVK()) return 'none';
    if (isIOS()) return 'ios';
    if (deferredPrompt) return 'android';
    return 'none';
  }

  /* ---------- установка (beforeinstallprompt) ---------- */
  function canInstall() {
    return !!deferredPrompt;
  }

  function initInstallPrompt() {
    if (promptBound) return;
    if (!win || typeof win.addEventListener !== 'function') return;
    promptBound = true;
    win.addEventListener('beforeinstallprompt', function (ev) {
      try { if (ev && typeof ev.preventDefault === 'function') ev.preventDefault(); } catch (e) { /* ignore */ }
      deferredPrompt = ev;
      emit('pwa:installprompt', { available: true });
    });
    win.addEventListener('appinstalled', function () {
      deferredPrompt = null;
      emit('pwa:install', { installed: true });
    });
  }

  function promptInstall() {
    const ev = deferredPrompt;
    if (!ev) {
      return Promise.resolve({ ok: false, reason: isIOS() ? 'ios_manual' : 'unavailable' });
    }
    // Событие beforeinstallprompt одноразовое: после prompt() его нужно забыть.
    deferredPrompt = null;
    try {
      const promptRes = (typeof ev.prompt === 'function') ? ev.prompt() : null;
      const choice = (ev.userChoice && typeof ev.userChoice.then === 'function')
        ? Promise.resolve(ev.userChoice).catch(function () { return null; })
        : Promise.resolve(null);
      return Promise.all([Promise.resolve(promptRes).catch(function () { return null; }), choice])
        .then(function (res) {
          const ch = res[1];
          const outcome = (ch && ch.outcome) || 'dismissed';
          if (outcome === 'accepted') return { ok: true, outcome: outcome, reason: '' };
          return { ok: false, outcome: outcome, reason: 'cancelled' };
        }, function () {
          return { ok: false, reason: 'failed' };
        });
    } catch (e) {
      return Promise.resolve({ ok: false, reason: 'failed' });
    }
  }

  /* ---------- Fullscreen API ---------- */
  function fsElement() {
    try {
      const doc = getDoc();
      if (!doc) return null;
      return doc.fullscreenElement || doc.webkitFullscreenElement || null;
    } catch (e) { return null; }
  }

  function isFullscreen() {
    return !!fsElement();
  }

  function canFullscreen() {
    try {
      const doc = getDoc();
      if (!doc || !doc.documentElement) return false;
      const root = doc.documentElement;
      const req = root.requestFullscreen || root.webkitRequestFullscreen;
      if (typeof req !== 'function') return false;
      if (doc.fullscreenEnabled === false) return false;
      // На iPhone/iOS Safari элементный fullscreen недоступен; на iPad с
      // поддержкой стандартного API кнопка продолжает работать.
      if (isIOS() && typeof root.requestFullscreen !== 'function') return false;
      return true;
    } catch (e) { return false; }
  }

  function emitFullscreenState(state) {
    lastFs = !!state;
    emit('pwa:fullscreen', { fullscreen: lastFs });
  }

  function emitFullscreenChange() {
    const state = isFullscreen();
    if (state === lastFs) return;
    emitFullscreenState(state);
  }

  function bindFullscreenEvents() {
    if (fsBound) return;
    const doc = getDoc();
    if (!doc || typeof doc.addEventListener !== 'function') return;
    fsBound = true;
    lastFs = isFullscreen();
    doc.addEventListener('fullscreenchange', emitFullscreenChange);
    doc.addEventListener('webkitfullscreenchange', emitFullscreenChange);
  }

  function toggleFullscreen() {
    const doc = getDoc();
    if (!doc) return Promise.resolve(false);
    const wasFs = isFullscreen();
    if (!wasFs && !canFullscreen()) return Promise.resolve(false);

    function finish() {
      const state = isFullscreen();
      if (state !== lastFs) emitFullscreenState(state);
      return state;
    }

    try {
      if (wasFs) {
        let res;
        if (typeof doc.exitFullscreen === 'function') res = doc.exitFullscreen();
        else if (typeof doc.webkitExitFullscreen === 'function') res = doc.webkitExitFullscreen();
        try {
          if (typeof screen !== 'undefined' && screen && screen.orientation &&
              typeof screen.orientation.unlock === 'function') {
            screen.orientation.unlock();
          }
        } catch (e) { /* ignore */ }
        return Promise.resolve(res).then(finish, finish);
      }
      const root = doc.documentElement;
      let res;
      if (typeof root.requestFullscreen === 'function') res = root.requestFullscreen();
      else if (typeof root.webkitRequestFullscreen === 'function') res = root.webkitRequestFullscreen();
      return Promise.resolve(res).then(finish, finish);
    } catch (e) {
      return Promise.resolve(isFullscreen());
    }
  }

  /* ---------- одноразовая подсказка iOS Safari ---------- */
  function hintShown() {
    if (hintMemoryShown) return true;
    try {
      if (win && win.localStorage && win.localStorage.getItem(HINT_KEY) === '1') return true;
      if (typeof localStorage !== 'undefined' && localStorage &&
          localStorage.getItem(HINT_KEY) === '1') return true;
    } catch (e) { /* приватный режим */ }
    return false;
  }

  function markHintShown() {
    hintMemoryShown = true;
    try { if (win && win.localStorage) win.localStorage.setItem(HINT_KEY, '1'); } catch (e) { /* ignore */ }
    try { if (typeof localStorage !== 'undefined' && localStorage) localStorage.setItem(HINT_KEY, '1'); } catch (e) { /* ignore */ }
  }

  function canShowInstallHintNow() {
    if (hintShowing) return false;
    if (!isIOS() || isVK() || isStandalone()) return false;
    if (hintShown()) return false;
    const doc = getDoc();
    if (!doc) return false;
    const scenes = Sky.Scenes;
    if (!scenes || scenes.currentName !== 'village') return false;
    try {
      if (doc.body && doc.body.classList && typeof doc.body.classList.contains === 'function') {
        if (doc.body.classList.contains('sky-consent-open')) return false;
        if (doc.body.classList.contains('sky-panel-open')) return false;
        if (doc.body.classList.contains('sky-profile-open')) return false;
      }
      if (typeof doc.getElementById === 'function') {
        const gate = doc.getElementById('consent-gate');
        if (gate && gate.classList && typeof gate.classList.contains === 'function' &&
            !gate.classList.contains('hidden')) return false;
        const tut = doc.getElementById('tut-root');
        if (tut && tut.classList && typeof tut.classList.contains === 'function' &&
            !tut.classList.contains('hidden')) return false;
      }
      if (typeof doc.querySelector === 'function' &&
          doc.querySelector('#modal-root .modal-bg')) return false;
    } catch (e) { /* ignore */ }
    const UI = Sky.UI;
    if (!UI || typeof UI.modal !== 'function') return false;
    if (typeof UI._profileIsOpen === 'function') {
      try { if (UI._profileIsOpen()) return false; } catch (e) { /* ignore */ }
    }
    return true;
  }

  function maybeShowInstallHint() {
    if (!canShowInstallHintNow()) return false;
    const UI = Sky.UI;
    hintShowing = true;
    let panel = null;
    try {
      panel = UI.modal({
        title: 'SkyNew на экране „Домой“',
        icon: '#i-home',
        dismissible: true,
        bodyHTML: '<div class="prof-note">' +
          '<svg aria-hidden="true"><use href="#i-home"/></svg>' +
          '<span>' + HINT_TEXT + '</span></div>',
        actions: [{
          label: 'Понятно',
          kind: 'primary',
          icon: '#i-check',
          onClick: function () { markHintShown(); }
        }]
      });
    } catch (e) {
      panel = null;
    }
    hintShowing = false;
    if (!panel) return false;
    markHintShown();
    stopHintWatch();
    return true;
  }

  function stopHintWatch() {
    if (hintTimer) {
      try { clearInterval(hintTimer); } catch (e) { /* ignore */ }
      hintTimer = null;
    }
    if (hintTimeout) {
      try { clearTimeout(hintTimeout); } catch (e) { /* ignore */ }
      hintTimeout = null;
    }
  }

  function startInstallHintWatch() {
    if (hintWatchStarted) return;
    hintWatchStarted = true;
    if (!isIOS() || isVK() || isStandalone() || hintShown()) return;
    if (typeof setInterval === 'function') {
      hintTimer = setInterval(function () {
        try {
          if (!isIOS() || isVK() || isStandalone() || hintShown()) { stopHintWatch(); return; }
          maybeShowInstallHint();
        } catch (e) { /* ignore */ }
      }, 2500);
      if (hintTimer && typeof hintTimer.unref === 'function') hintTimer.unref();
    }
    if (typeof setTimeout === 'function') {
      hintTimeout = setTimeout(function () {
        try { maybeShowInstallHint(); } catch (e) { /* ignore */ }
      }, 4000);
      if (hintTimeout && typeof hintTimeout.unref === 'function') hintTimeout.unref();
    }
    onBus('scene:changed', function (name) {
      if (name !== 'village') return;
      if (typeof setTimeout !== 'function') return;
      setTimeout(function () {
        try { maybeShowInstallHint(); } catch (e) { /* ignore */ }
      }, 3000);
    });
  }

  /* ---------- service worker ---------- */
  function registerServiceWorker() {
    try {
      if (isVK()) return null;
      const nav = getNav();
      if (!nav || !nav.serviceWorker || typeof nav.serviceWorker.register !== 'function') return null;
      const loc = getLoc();
      const proto = (loc && loc.protocol) || '';
      const host = (loc && loc.hostname) || '';
      const localHost = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
      if (proto !== 'https:' && !(proto === 'http:' && localHost)) return null;
      if (win && win.isSecureContext === false) return null;
      const p = nav.serviceWorker.register('/sw.js');
      if (p && typeof p.catch === 'function') p.catch(function () { /* не критично */ });
      return p;
    } catch (e) { return null; }
  }

  function init() {
    if (inited) return;
    inited = true;
    try {
      const doc = getDoc();
      if (isStandalone() && doc && doc.documentElement && doc.documentElement.classList) {
        doc.documentElement.classList.add('pwa-standalone');
      }
    } catch (e) { /* ignore */ }
    initInstallPrompt();
    bindFullscreenEvents();
    try { startInstallHintWatch(); } catch (e) { /* ignore */ }
    try { registerServiceWorker(); } catch (e) { /* ignore */ }
  }

  Sky.PWA = {
    HINT_KEY: HINT_KEY,
    HINT_TEXT: HINT_TEXT,
    isStandalone: isStandalone,
    isIOS: isIOS,
    isVK: isVK,
    installMode: installMode,
    canInstall: canInstall,
    promptInstall: promptInstall,
    initInstallPrompt: initInstallPrompt,
    canFullscreen: canFullscreen,
    isFullscreen: isFullscreen,
    toggleFullscreen: toggleFullscreen,
    maybeShowInstallHint: maybeShowInstallHint,
    registerServiceWorker: registerServiceWorker,
    init: init
  };

  const doc = getDoc();
  if (doc && typeof doc.addEventListener === 'function' && doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
