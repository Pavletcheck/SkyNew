/* Реестр сцен (загружается до сцен) */
(function () {
  window.Sky = window.Sky || {};

  function callUI(method) {
    const UI = Sky.UI;
    if (!UI || typeof UI[method] !== 'function') return;
    try { UI[method](); }
    catch (e) { console.warn('[scenes] UI.' + method, e); }
  }

  function removeReconOverlay() {
    try {
      const el = document.getElementById('recon-ui');
      if (!el) return;
      if (el.parentNode && typeof el.parentNode.removeChild === 'function') {
        el.parentNode.removeChild(el);
      } else if (typeof el.remove === 'function') {
        el.remove();
      }
    } catch (e) { /* ignore */ }
  }

  function emitChanged(name) {
    if (Sky.Bus && typeof Sky.Bus.emit === 'function') Sky.Bus.emit('scene:changed', name);
  }

  const Scenes = {
    map: {},
    current: null,
    currentName: null,
    _lastParams: {},
    _fallback: 'village',

    register(name, scene) { this.map[name] = scene; },

    _closeOverlays() {
      callUI('closeModal');
      callUI('closeSheet');
      callUI('closeShop');
    },

    _restore(scene, name, params) {
      if (!scene) return false;
      const root = document.getElementById('scene-ui');
      if (root) root.innerHTML = '';
      this.current = scene;
      this.currentName = name;
      try {
        if (scene.enter) scene.enter(params || {});
        this._lastParams[name] = params || {};
        return true;
      } catch (e) {
        console.error('[scene recover]', name, e);
        return false;
      }
    },

    go(name, params) {
      const next = this.map[name];
      if (!next) {
        const err = 'нет сцены ' + name;
        console.warn('[scenes]', err);
        return { ok: false, error: err };
      }

      const prev = this.current;
      const prevName = this.currentName;
      const prevParams = (prevName && this._lastParams[prevName]) || {};

      if (prev && prev.exit) {
        try { prev.exit(); } catch (e) { console.error('[scene exit]', e); }
      }
      const root = document.getElementById('scene-ui');
      if (root) root.innerHTML = '';
      this._closeOverlays();

      this.current = next;
      this.currentName = name;
      if (next.enter) {
        try {
          next.enter(params || {});
        } catch (e) {
          console.error('[scene enter]', name, e);
          try { if (next.exit) next.exit(); } catch (e2) { console.error('[scene exit]', e2); }
          this.current = null;
          this.currentName = null;
          if (root) root.innerHTML = '';

          if (prev && prevName && this._restore(prev, prevName, prevParams)) {
            // Прежняя сцена восстановлена; scene:changed не эмитим — для
            // подписчиков активная сцена фактически не менялась.
          } else {
            const fbName = this._fallback;
            const fb = this.map[fbName];
            if (fb && fb !== prev && this._restore(fb, fbName, this._lastParams[fbName] || {})) {
              // Аварийный fallback на деревню.
            } else if (prev && prevName) {
              // Последний шанс: оставляем прежнюю сцену активной, даже если
              // её enter не удалось повторить (экран не должен остаться пустым
              // без зарегистрированной сцены).
              this.current = prev;
              this.currentName = prevName;
            }
          }
          const msg = (e && e.message) ? e.message : String(e);
          return { ok: false, error: msg };
        }
      }

      this._lastParams[name] = params || {};
      emitChanged(name);
      return { ok: true };
    }
  };

  /* Разведка ПвП рисует внешний #recon-ui поверх боя и сама управляет им.
     При уходе из боя (или любой смене сцены) убираем возможный хвост;
     в сцене battle оверлей пересоздаётся pvp.js уже после enter. */
  if (Sky.Bus && typeof Sky.Bus.on === 'function') {
    Sky.Bus.on('scene:changed', function (name) {
      if (name !== 'battle') removeReconOverlay();
    });
  }

  Sky.Scenes = Scenes;
})();
