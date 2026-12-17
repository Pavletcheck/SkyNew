/* SkyNew — качество графики и эффектов.
 *
 * Настройка settings.quality: 'auto' | 'low' | 'high'.
 *  - high: полные эффекты, DPR до 2, 60 fps;
 *  - low:  DPR 1, 30 fps, без необязательного декора/частиц;
 *  - auto: старт по железу (deviceMemory/saveData) + адаптация по EMA
 *          времени кадра с гистерезисом (редкие переключения).
 *
 * prefers-reduced-motion отключает декоративные canvas-анимации, не ломая
 * геймплей. document.hidden ставит рендер на паузу (main.js не рисует).
 *
 * API для будущих эффектов (снег, фейерверки):
 *   Sky.Quality.level()            -> 'low' | 'high' (фактический уровень)
 *   Sky.Quality.dpr()              -> ограниченный devicePixelRatio
 *   Sky.Quality.allows(kind)       -> 'decor' | 'particles' | 'snow' | 'glow' | ...
 *   Sky.Quality.reducedMotion()    -> boolean
 *   Sky.Quality.targetFps()        -> 30 | 60
 *   Sky.Quality.onChange(fn)       -> unsubscribe
 *   Sky.Quality.setSetting(value)  -> применить auto/low/high
 *   Sky.Quality.state()/refresh()/hidden()/paused()
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const Sky = root.Sky;

  const SETTINGS = ['auto', 'low', 'high'];
  const EMA_ALPHA = 0.08;
  const DEGRADE_EMA = 27;        // мс на кадр (~37 fps и ниже)
  const RECOVER_EMA = 14;        // мс на кадр (~70 fps, запас)
  const DEGRADE_SUSTAIN = 2500;  // мс подряд медленных кадров
  const RECOVER_SUSTAIN = 12000; // мс подряд быстрых кадров
  const COOLDOWN = 6000;         // мс между переключениями auto

  const listeners = new Set();
  let lastEmitKey = '';
  let bound = false;
  let mqObj = null;
  let mqHandler = null;

  const st = {
    setting: 'auto',
    resolved: 'high',
    autoDegraded: false,
    hardwareLow: false,
    reducedMotion: false,
    hidden: false,
    emaMs: 16.7,
    slowAccum: 0,
    fastAccum: 0,
    sinceSwitchMs: Infinity
  };

  function normSetting(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    return SETTINGS.indexOf(s) >= 0 ? s : 'auto';
  }

  function getDoc() {
    try {
      if (typeof document !== 'undefined' && document) return document;
      if (root.document) return root.document;
    } catch (e) { /* ignore */ }
    return null;
  }

  function getNav() {
    try {
      if (root.navigator) return root.navigator;
      if (typeof navigator !== 'undefined' && navigator) return navigator;
    } catch (e) { /* ignore */ }
    return null;
  }

  function readReducedMotion() {
    try {
      if (typeof root.matchMedia === 'function') {
        const mq = root.matchMedia('(prefers-reduced-motion: reduce)');
        return !!(mq && mq.matches);
      }
      if (typeof matchMedia === 'function') {
        const mq = matchMedia('(prefers-reduced-motion: reduce)');
        return !!(mq && mq.matches);
      }
    } catch (e) { /* ignore */ }
    return false;
  }

  function readHidden() {
    try {
      const doc = getDoc();
      if (doc && typeof doc.hidden === 'boolean') return doc.hidden;
      if (doc && doc.visibilityState === 'hidden') return true;
    } catch (e) { /* ignore */ }
    return false;
  }

  function calcHardwareLow() {
    const nav = getNav();
    if (!nav) return false;
    try { if (nav.saveData === true) return true; } catch (e) { /* ignore */ }
    try {
      const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
      if (conn && conn.saveData === true) return true;
    } catch (e) { /* ignore */ }
    try {
      const dm = Number(nav.deviceMemory);
      if (Number.isFinite(dm) && dm > 0 && dm <= 2) return true;
    } catch (e) { /* ignore */ }
    try {
      const cores = Number(nav.hardwareConcurrency);
      if (Number.isFinite(cores) && cores > 0 && cores <= 2) return true;
    } catch (e) { /* ignore */ }
    return false;
  }

  function resolveLevel() {
    st.hardwareLow = calcHardwareLow();
    if (st.setting === 'low') return 'low';
    if (st.setting === 'high') return 'high';
    return (st.hardwareLow || st.autoDegraded) ? 'low' : 'high';
  }

  function currentDpr() {
    let raw = 1;
    try { raw = Number(root.devicePixelRatio) || 1; } catch (e) { raw = 1; }
    const cap = resolveLevel() === 'high' ? 2 : 1;
    return Math.max(1, Math.min(cap, raw));
  }

  function currentFps() {
    return resolveLevel() === 'low' ? 30 : 60;
  }

  function allowsKind(kind) {
    const k = String(kind == null ? '' : kind).toLowerCase();
    if (!k) return false;
    if (k === 'essential' || k === 'gameplay' || k === 'ui') return true;
    if (st.reducedMotion) return false;
    return resolveLevel() === 'high';
  }

  function snapshot(reason) {
    const lvl = resolveLevel();
    return {
      setting: st.setting,
      level: lvl,
      resolved: lvl,
      autoDegraded: !!st.autoDegraded,
      hardwareLow: !!st.hardwareLow,
      reducedMotion: !!st.reducedMotion,
      hidden: !!st.hidden,
      dpr: currentDpr(),
      targetFps: currentFps(),
      emaMs: Math.round(st.emaMs * 10) / 10,
      reason: reason || ''
    };
  }

  function emit(reason, force) {
    const s = snapshot(reason);
    st.resolved = s.level;
    const key = [s.setting, s.level, s.autoDegraded ? 1 : 0, s.hardwareLow ? 1 : 0,
      s.reducedMotion ? 1 : 0, s.hidden ? 1 : 0, s.dpr, s.targetFps].join('|');
    if (!force && key === lastEmitKey) return;
    lastEmitKey = key;
    try {
      listeners.forEach(function (fn) {
        try { fn(s); } catch (e) { console.error('[quality] listener', e); }
      });
    } catch (e) { /* ignore */ }
    try {
      if (Sky.Bus && typeof Sky.Bus.emit === 'function') {
        Sky.Bus.emit('quality:changed', s);
      }
    } catch (e) { /* ignore */ }
  }

  function resetAdaptive() {
    st.emaMs = 16.7;
    st.slowAccum = 0;
    st.fastAccum = 0;
    st.sinceSwitchMs = Infinity;
  }

  function refresh() {
    const rm = readReducedMotion();
    const hid = readHidden();
    let changed = false;
    if (rm !== st.reducedMotion) { st.reducedMotion = rm; changed = true; }
    if (hid !== st.hidden) { st.hidden = hid; changed = true; }
    const hw = calcHardwareLow();
    if (hw !== st.hardwareLow) { st.hardwareLow = hw; changed = true; }
    if (changed) emit('refresh');
    return snapshot('refresh');
  }

  function init() {
    if (bound) return;
    bound = true;
    st.reducedMotion = readReducedMotion();
    st.hidden = readHidden();
    st.hardwareLow = calcHardwareLow();
    try {
      const doc = getDoc();
      if (doc && typeof doc.addEventListener === 'function') {
        doc.addEventListener('visibilitychange', function () {
          const hid = readHidden();
          if (st.hidden === hid) return;
          st.hidden = hid;
          if (!hid) {
            // после возврата на вкладку не штрафуем за «медленный» кадр
            st.slowAccum = 0;
            st.fastAccum = 0;
          }
          emit('visibility');
        });
      }
    } catch (e) { /* ignore */ }
    try {
      if (typeof root.matchMedia === 'function') {
        mqObj = root.matchMedia('(prefers-reduced-motion: reduce)');
        mqHandler = function () {
          const rm = !!(mqObj && mqObj.matches);
          if (rm === st.reducedMotion) return;
          st.reducedMotion = rm;
          emit('reduced-motion');
        };
        if (mqObj) {
          if (typeof mqObj.addEventListener === 'function') mqObj.addEventListener('change', mqHandler);
          else if (typeof mqObj.addListener === 'function') mqObj.addListener(mqHandler);
        }
      }
    } catch (e) { /* ignore */ }
  }

  const Quality = {
    SETTINGS: SETTINGS,
    LEVELS: ['low', 'high'],
    init: init,
    refresh: refresh,

    setting: function () { return st.setting; },
    level: function () { return resolveLevel(); },
    resolved: function () { return resolveLevel(); },
    dpr: currentDpr,
    targetFps: currentFps,
    reducedMotion: function () { return !!st.reducedMotion; },
    hidden: function () { return !!st.hidden; },
    paused: function () { return !!st.hidden; },
    allows: allowsKind,

    setSetting: function (value) {
      const v = normSetting(value);
      const changed = v !== st.setting;
      st.setting = v;
      st.autoDegraded = false;
      resetAdaptive();
      emit('setting', true);
      return { ok: true, setting: v, changed: changed, level: resolveLevel() };
    },

    /* Отметить видимость вкладки (main/visibilitychange может вызывать сам). */
    setHidden: function (hidden) {
      const hid = !!hidden;
      if (st.hidden === hid) return;
      st.hidden = hid;
      if (!hid) { st.slowAccum = 0; st.fastAccum = 0; }
      emit('visibility');
    },

    /* EMA времени кадра (мс) с гистерезисом. Вызывается из главного цикла. */
    sampleFrame: function (ms) {
      ms = Number(ms);
      if (!Number.isFinite(ms) || ms <= 0) return snapshot('sample');
      if (ms > 250) return snapshot('sample'); // пауза/переключение вкладки
      if (st.hidden) return snapshot('sample');
      st.emaMs = st.emaMs * (1 - EMA_ALPHA) + ms * EMA_ALPHA;
      if (st.sinceSwitchMs !== Infinity) st.sinceSwitchMs += ms;
      if (st.setting !== 'auto') {
        st.slowAccum = 0;
        st.fastAccum = 0;
        return snapshot('sample');
      }
      const hw = calcHardwareLow();
      st.hardwareLow = hw;
      if (hw) {
        st.slowAccum = 0;
        st.fastAccum = 0;
        return snapshot('sample');
      }
      if (!st.autoDegraded) {
        if (st.emaMs > DEGRADE_EMA) st.slowAccum += ms;
        else st.slowAccum = Math.max(0, st.slowAccum - ms * 0.5);
        if (st.slowAccum >= DEGRADE_SUSTAIN && st.sinceSwitchMs >= COOLDOWN) {
          st.autoDegraded = true;
          st.slowAccum = 0;
          st.fastAccum = 0;
          st.sinceSwitchMs = 0;
          emit('degrade');
        }
      } else {
        if (st.emaMs < RECOVER_EMA) st.fastAccum += ms;
        else st.fastAccum = Math.max(0, st.fastAccum - ms * 0.5);
        if (st.fastAccum >= RECOVER_SUSTAIN && st.sinceSwitchMs >= COOLDOWN) {
          st.autoDegraded = false;
          st.slowAccum = 0;
          st.fastAccum = 0;
          st.sinceSwitchMs = 0;
          emit('recover');
        }
      }
      return snapshot('sample');
    },

    onChange: function (fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.add(fn);
      return function () { listeners.delete(fn); };
    },
    subscribe: function (fn) { return Quality.onChange(fn); },

    state: function () { return snapshot('state'); }
  };

  Sky.Quality = Quality;
  try { init(); } catch (e) { /* ignore */ }
})();
