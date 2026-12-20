/* Точка входа: сцены, ввод, цикл отрисовки, загрузка */
(function () {
  window.Sky = window.Sky || {};
  const C = Sky.Config;

  /* Реальная видимая высота окна (без адресной строки/панелей мобильного
     браузера) — используется в CSS через var(--vvh) для модалок/панелей,
     чтобы на смартфонах в портрете и ландшафте низ не обрезался, а крестик
     закрытия оставался на экране. */
  function syncViewportHeight() {
    try {
      const vv = window.visualViewport;
      const h = (vv && vv.height > 0) ? vv.height : window.innerHeight;
      if (h > 0) {
        document.documentElement.style.setProperty('--vvh', Math.round(h) + 'px');
      }
    } catch (e) { /* ignore */ }
  }
  syncViewportHeight();
  try {
    window.addEventListener('resize', syncViewportHeight);
    window.addEventListener('orientationchange', function () {
      setTimeout(syncViewportHeight, 80);
      setTimeout(syncViewportHeight, 300);
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncViewportHeight);
      window.visualViewport.addEventListener('scroll', syncViewportHeight);
    }
  } catch (e) { /* ignore */ }

  /* ================= возрастной гейт 12+ =================
     Первый запуск: пока игрок не подтвердит «мне 12+ / есть согласие
     родителей», игра не стартует. Принятие хранится в localStorage;
     уже принявших не блокируем. В ВК внешних ссылок не показываем —
     только короткий текст и «Принимаю». */
  const CONSENT_KEY = 'skyname_consent_age12_v1';
  let consentSession = false; // запасной флаг, если localStorage недоступен

  function track(name, props) {
    try {
      if (Sky.Track && typeof Sky.Track.event === 'function') {
        Sky.Track.event(name, props || {});
      }
    } catch (e) { /* аналитика не должна ломать игру */ }
  }

  function readConsent() {
    try {
      const raw = localStorage.getItem(CONSENT_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      return (data && data.ok === true) ? data : null;
    } catch (e) { return null; }
  }

  function consentAccepted() {
    // В ВК возрастной гейт и документы не показываем: там действуют
    // правила и документы ВКонтакте, а вход уже подтверждён аккаунтом.
    if (isVkContext()) return true;
    return consentSession || !!readConsent();
  }

  function isVkContext() {
    try {
      return !!(Sky.Platform && Sky.Platform.isVkContext && Sky.Platform.isVkContext());
    } catch (e) { return false; }
  }

  function consentGate() { return document.getElementById('consent-gate'); }

  let consentKeyHandler = null;
  let consentLastFocus = null;
  let consentInertPrev = null;
  let consentOpen = false;

  function consentFocusables(gate) {
    if (!gate || typeof gate.querySelectorAll !== 'function') return [];
    let nodes;
    try {
      nodes = gate.querySelectorAll(
        'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),' +
        'textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
      );
    } catch (e) { return []; }
    const out = [];
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (!el) continue;
      if (el.hidden) continue;
      if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') continue;
      if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0 &&
          el.offsetParent === null) continue;
      out.push(el);
    }
    return out;
  }

  function setConsentBackgroundInert(on) {
    const app = document.getElementById('app');
    if (!app) return;
    if (on) {
      if (consentInertPrev) return;
      let wasInert = false;
      try { wasInert = app.hasAttribute('inert'); } catch (e) { wasInert = false; }
      consentInertPrev = {
        el: app,
        inert: wasInert,
        ariaHidden: app.getAttribute ? app.getAttribute('aria-hidden') : null
      };
      try { app.setAttribute('aria-hidden', 'true'); } catch (e) { /* ignore */ }
      try { app.setAttribute('inert', ''); } catch (e) { /* ignore */ }
      try { if ('inert' in app) app.inert = true; } catch (e) { /* ignore */ }
    } else {
      const prev = consentInertPrev;
      consentInertPrev = null;
      if (!prev || !prev.el) return;
      if (prev.ariaHidden == null) {
        try { prev.el.removeAttribute('aria-hidden'); } catch (e) { /* ignore */ }
      } else {
        try { prev.el.setAttribute('aria-hidden', prev.ariaHidden); } catch (e) { /* ignore */ }
      }
      if (!prev.inert) {
        try { prev.el.removeAttribute('inert'); } catch (e) { /* ignore */ }
        try { if ('inert' in prev.el) prev.el.inert = false; } catch (e) { /* ignore */ }
      }
    }
  }

  function focusConsentEntry(gate) {
    const cb = document.getElementById('consent-check');
    const btn = document.getElementById('consent-accept');
    const target = cb || (btn && !btn.disabled ? btn : null) ||
      (gate && (gate.querySelector('.consent-card') || gate));
    if (!target || typeof target.focus !== 'function') return;
    try { target.focus({ preventScroll: true }); }
    catch (e) { try { target.focus(); } catch (e2) { /* ignore */ } }
  }

  function hideConsentGate() {
    const gate = consentGate();
    const wasOpen = consentOpen;
    consentOpen = false;
    if (consentKeyHandler) {
      try { document.removeEventListener('keydown', consentKeyHandler, true); } catch (e) { /* ignore */ }
      consentKeyHandler = null;
    }
    if (gate) gate.classList.add('hidden');
    setConsentBackgroundInert(false);
    try { document.body.classList.remove('sky-consent-open'); } catch (e) { /* ignore */ }
    if (!wasOpen) return;
    try {
      if (Sky.UI && typeof Sky.UI._scheduleNoticePump === 'function') Sky.UI._scheduleNoticePump(200);
    } catch (e) { /* ignore */ }
    // Возвращаем фокус на элемент, с которого открыли гейт, иначе на «Играть».
    const prev = consentLastFocus;
    consentLastFocus = null;
    const fallback = document.getElementById('btn-play');
    let target = prev && prev !== document.body && typeof prev.focus === 'function' ? prev : null;
    if (target && gate && typeof gate.contains === 'function' && gate.contains(target)) target = null;
    let connected = true;
    if (target) {
      try {
        connected = typeof document.body.contains === 'function'
          ? document.body.contains(target) : !!target.isConnected;
      } catch (e) { connected = false; }
    }
    const isHidden = function (el) {
      return !!(el && el.classList && el.classList.contains('hidden'));
    };
    if (!target || !connected) target = fallback;
    if (!target || isHidden(target)) {
      const gear = document.getElementById('btn-settings');
      target = (fallback && !isHidden(fallback)) ? fallback : (gear && !isHidden(gear) ? gear : null);
    }
    if (target && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }); }
      catch (e) { try { target.focus(); } catch (e2) { /* ignore */ } }
    }
  }

  function showConsentGate() {
    // В ВК гейт не показываем вообще.
    if (isVkContext()) { hideConsentGate(); return; }
    const gate = consentGate();
    if (!gate) return;
    const btn = document.getElementById('consent-accept');
    const cb = document.getElementById('consent-check');
    if (btn) btn.textContent = 'Продолжить';
    if (cb && btn) { cb.checked = false; btn.disabled = true; }
    if (!consentOpen) {
      consentLastFocus = (document.activeElement && document.activeElement !== document.body)
        ? document.activeElement : document.getElementById('btn-play');
    }
    consentOpen = true;
    gate.classList.remove('hidden');
    setConsentBackgroundInert(true);
    try { document.body.classList.add('sky-consent-open'); } catch (e) { /* ignore */ }

    if (!consentKeyHandler) {
      consentKeyHandler = function (ev) {
        if (!consentOpen || !gate || gate.classList.contains('hidden')) return;
        if (ev.key === 'Escape' || ev.key === 'Esc') {
          // Без согласия гейт не закрывается — гасим событие, чтобы не
          // дёргать нижележащие модалки.
          ev.preventDefault();
          if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
          return;
        }
        if (ev.key !== 'Tab') return;
        const items = consentFocusables(gate);
        if (!items.length) {
          ev.preventDefault();
          const card = gate.querySelector('.consent-card') || gate;
          try { card.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
          return;
        }
        const active = document.activeElement;
        const idx = items.indexOf(active);
        if (ev.shiftKey) {
          if (idx <= 0) {
            ev.preventDefault();
            try { items[items.length - 1].focus(); } catch (e) { /* ignore */ }
          }
        } else if (idx === -1 || idx === items.length - 1) {
          ev.preventDefault();
          try { items[0].focus(); } catch (e) { /* ignore */ }
        }
      };
      try { document.addEventListener('keydown', consentKeyHandler, true); } catch (e) { /* ignore */ }
    }
    focusConsentEntry(gate);
  }

  function initConsent() {
    // Класс vk-mode прячет юридические ссылки и всё, что относится к
    // документам сайта: в ВК остаются только правила ВКонтакте.
    if (isVkContext()) {
      try { document.body.classList.add('vk-mode'); } catch (e) { /* ignore */ }
    }
    const gate = consentGate();
    if (!gate) return;
    if (consentAccepted()) { hideConsentGate(); return; }

    showConsentGate();
    const cb = document.getElementById('consent-check');
    const btn = document.getElementById('consent-accept');
    if (!cb || !btn) return;

    cb.addEventListener('change', function () { btn.disabled = !cb.checked; });
    btn.addEventListener('click', function () {
      if (!cb.checked) return;
      consentSession = true;
      try {
        localStorage.setItem(CONSENT_KEY, JSON.stringify({
          ok: true, v: 1, at: Date.now(), ctx: isVkContext() ? 'vk' : 'web'
        }));
      } catch (e) { /* приватный режим — согласие живёт до перезагрузки */ }
      hideConsentGate();
      track('consent_accept', { ctx: isVkContext() ? 'vk' : 'web' });
      try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play('click'); } catch (e) { /* mute */ }
    });
  }

  /* ================= сцены ================= */
  const Scenes = Sky.Scenes || { map: {}, current: null, currentName: null, register() {}, go() {} };

  // Общая камера для боя: показываем остров целиком
  Sky.Bus.on('scene:changed', (name) => {
    if (name !== 'battle') return;
    const iso = Sky.Iso;
    const hPx = C.GRID * iso.TH + 430;
    const zx = (iso.W - 24) / (C.GRID * iso.TW);
    const zy = (iso.H - 24) / hPx;
    const z = Math.max(C.MIN_ZOOM, Math.min(1, Math.min(zx, zy)));
    iso.cam.zoom = z;
    const midY = hPx / 2;
    iso.cam.x = midY / iso.TH;
    iso.cam.y = midY / iso.TH;
    iso.clamp();
  });

  /* ================= динамический theme-color по сценам ================= */
  const THEME_COLORS = {
    village: '#1e2942',
    battle: '#3a2230',
    campaign: '#17365c',
    holiday: '#3d1f55'
  };
  function isHolidayNow(now) {
    const d = now ? new Date(now) : new Date();
    const m = d.getMonth() + 1;
    const day = d.getDate();
    return (m === 12 && day >= 20) || (m === 1 && day <= 10);
  }
  function applySceneTheme(sceneName) {
    const scene = String(sceneName || Scenes.currentName || 'village');
    const key = (scene === 'village' && isHolidayNow()) ? 'holiday'
      : (THEME_COLORS[scene] ? scene : 'village');
    const color = THEME_COLORS[key] || THEME_COLORS.village;
    try {
      let meta = document.querySelector ? document.querySelector('meta[name="theme-color"]') : null;
      if (!meta && document.createElement && document.head) {
        meta = document.createElement('meta');
        meta.setAttribute('name', 'theme-color');
        document.head.appendChild(meta);
      }
      if (meta) meta.setAttribute('content', color);
      if (document.documentElement && document.documentElement.setAttribute) {
        document.documentElement.setAttribute('data-theme', key);
      }
    } catch (e) { /* ignore */ }
    return color;
  }
  Sky._themeColors = THEME_COLORS;
  Sky._isHolidayNow = isHolidayNow;
  Sky._applySceneTheme = applySceneTheme;
  Sky.Bus.on('scene:changed', (name) => { applySceneTheme(name); });
  applySceneTheme(Scenes.currentName || 'village');

  /* ================= звуковые события ================= */
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name); } catch (e) { /* mute */ }
  }

  Sky.Bus.on('level:up', () => {
    sfx('levelup');
    try { if (Sky.Audio && Sky.Audio.winterChime) Sky.Audio.winterChime(); } catch (e) { /* mute */ }
    try { if (Sky.Audio && Sky.Audio.duck) Sky.Audio.duck(1300, 0.6); } catch (e) { /* mute */ }
  });
  // collectAll() signals that storage could not take everything.
  Sky.Bus.on('loot:full', () => sfx('full'));
  Sky.Bus.on('build:complete', () => sfx('build_done'));

  /* ================= ввод ================= */  const Input = {
    pointers: new Map(),
    dragMoved: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    pinch: 0,
    pinchZoom: 1,
    tapCandidate: false,

    attach(canvas) {
      canvas.addEventListener('pointerdown', e => this.down(e), { passive: false });
      canvas.addEventListener('pointermove', e => this.move(e), { passive: false });
      canvas.addEventListener('pointerup', e => this.up(e), { passive: false });
      canvas.addEventListener('pointercancel', e => this.cancel(e), { passive: false });
      canvas.addEventListener('lostpointercapture', e => this.lost(e), { passive: true });
      canvas.addEventListener('wheel', e => this.wheel(e), { passive: false });
      canvas.addEventListener('contextmenu', e => e.preventDefault());
      window.addEventListener('blur', () => { this.resetPointers(); });
    },

    scene() { return Scenes.current; },

    /* Изометрическая камера есть только у деревни и боя. У кампании своя
       камера и свои wheel/pinch-обработчики — её Iso-камеру не трогаем. */
    usesIso() {
      const name = Scenes.currentName;
      if (name === 'village' || name === 'battle') return true;
      const sc = this.scene();
      return !!(sc && sc.usesIso === true);
    },

    resetPointers() {
      this.pointers.clear();
      this.pinch = 0;
      this.pinchZoom = 1;
      this.tapCandidate = false;
      this.dragMoved = false;
    },

    pinchPayload(e, phase, scale) {
      const it = this.pointers.values();
      const p0 = it.next().value;
      const p1 = it.next().value;
      if (!p0 || !p1) return null;
      const rect = e.target.getBoundingClientRect();
      return {
        phase,
        scale,
        distance: Math.hypot(p0.x - p1.x, p0.y - p1.y),
        x: (p0.x + p1.x) / 2 - rect.left,
        y: (p0.y + p1.y) / 2 - rect.top
      };
    },

    info(e, type) {
      const rect = e.target.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const ev = {
        type, x, y,
        dragged: this.dragMoved,
        shift: e.shiftKey,
        button: e.button,
        pointerId: e.pointerId,
        pointers: this.pointers ? this.pointers.size : 1
      };
      if (this.usesIso()) {
        const world = Sky.Iso.screenToWorld(x, y);
        ev.wx = world.x;
        ev.wy = world.y;
        ev.tile = { x: Math.floor(world.x), y: Math.floor(world.y) };
      }
      return ev;
    },

    down(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      Sky.Audio.ensure();
      const sc = this.scene();
      // Новый primary-палец = старт нового жеста. Если в карте остались
      // «зависшие» пальцы (пропущен pointerup/потерян capture), чистим их,
      // иначе один палец начнёт работать как pinch: зум вместо панорамы.
      if (e.isPrimary && this.pointers.size > 0) this.resetPointers();
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { e.target.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }

      if (this.pointers.size === 1) {
        this.dragMoved = false;
        this.tapCandidate = true;
        this.pinch = 0;
        this.startX = this.lastX = e.clientX;
        this.startY = this.lastY = e.clientY;
      } else if (this.pointers.size === 2) {
        this.tapCandidate = false;
        this.dragMoved = true;
        this.pinch = this.pinchDist();
        this.pinchZoom = this.usesIso() ? Sky.Iso.cam.zoom : 1;
        if (sc && typeof sc.onPinch === 'function') {
          const ev = this.pinchPayload(e, 'start', 1);
          if (ev) {
            try { sc.onPinch(ev); } catch (err) { console.error('[pinch]', err); }
          }
        }
      } else {
        this.tapCandidate = false;
        this.dragMoved = true;
      }

      if (sc && sc.onPointer) sc.onPointer(this.info(e, 'down'));
    },

    move(e) {
      const sc = this.scene();
      // Двигаем только реально зажатый pointer; события от «фантомных»
      // id (после cancel/lost capture) не должны создавать второй палец.
      if (!this.pointers.has(e.pointerId)) return;
      const prev = this.pointers.get(e.pointerId);
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const count = this.pointers.size;

      if (count === 1) {
        if (this.tapCandidate) {
          if (!this.dragMoved && Math.hypot(e.clientX - this.startX, e.clientY - this.startY) > 8) {
            this.dragMoved = true;
            if (sc && sc.onPointer) sc.onPointer(this.info(e, 'dragstart'));
          }
          if (this.dragMoved && !(sc && sc.blockPan) && this.usesIso()) {
            Sky.Iso.panByScreen(dx, dy);
          }
        } else if (this.dragMoved && !(sc && sc.blockPan) && this.usesIso()) {
          // После пинча остался один палец — продолжаем панорамировать им,
          // но больше не зумим (пинч-режим полностью выключен).
          Sky.Iso.panByScreen(dx, dy);
        }
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      } else if (count === 2) {
        const d = this.pinchDist();
        const ratio = this.pinch > 0 ? d / this.pinch : 1;
        if (sc && typeof sc.onPinch === 'function') {
          const pev = this.pinchPayload(e, 'move', ratio);
          if (pev) {
            try { sc.onPinch(pev); } catch (err) { console.error('[pinch]', err); }
          }
        }
        if (this.usesIso() && !(sc && sc.ownsPinch) && this.pinch > 0) {
          const it = this.pointers.values();
          const p0 = it.next().value;
          const p1 = it.next().value;
          const cx = (p0.x + p1.x) / 2;
          const cy = (p0.y + p1.y) / 2;
          const rect = e.target.getBoundingClientRect();
          const ax = cx - rect.left, ay = cy - rect.top;
          const minZ = this.villageMinZoom();
          const z = Math.max(minZ, this.pinchZoom * ratio);
          Sky.Iso.setZoom(z, ax, ay);
        }
        this.dragMoved = true;
        this.tapCandidate = false;
      } else {
        this.dragMoved = true;
        this.tapCandidate = false;
      }

      if (sc && sc.onPointer) sc.onPointer(this.info(e, this.dragMoved ? 'drag' : 'hover'));
    },

    _afterPointerGone() {
      if (this.pointers.size < 2) this.pinch = 0;
      if (this.pointers.size === 1) {
        // Остался один палец: разрешаем им панораму, но это уже не тап.
        this.tapCandidate = false;
        this.dragMoved = true;
        const p = this.pointers.values().next().value;
        if (p) { this.lastX = p.x; this.lastY = p.y; }
      } else if (this.pointers.size === 0) {
        this.tapCandidate = false;
        this.dragMoved = false;
        this.pinchZoom = 1;
      }
    },

    up(e) {
      const sc = this.scene();
      if (!this.pointers.has(e.pointerId)) return;
      const wasPinching = this.pinch > 0 || this.pointers.size >= 2;
      const wasTap = this.pointers.size === 1 && this.tapCandidate && !this.dragMoved;
      this.pointers.delete(e.pointerId);
      const left = this.pointers.size;
      if (left < 2) this.pinch = 0;
      if (wasPinching && left < 2 && sc && typeof sc.onPinch === 'function') {
        try { sc.onPinch({ phase: 'end', scale: 1 }); } catch (err) { console.error('[pinch]', err); }
      }
      if (left === 0) {
        if (sc && sc.onPointer) sc.onPointer(this.info(e, wasTap ? 'tap' : 'up'));
        this.tapCandidate = false;
        this.dragMoved = false;
        this.pinchZoom = 1;
      } else if (left === 1) {
        this.tapCandidate = false;
        this.dragMoved = true;
        const p = this.pointers.values().next().value;
        if (p) { this.lastX = p.x; this.lastY = p.y; }
      }
    },

    cancel(e) {
      const sc = this.scene();
      if (!this.pointers.has(e.pointerId)) return;
      const wasPinching = this.pinch > 0 || this.pointers.size >= 2;
      let ev = null;
      try { ev = this.info(e, 'cancel'); }
      catch (err) { ev = { type: 'cancel' }; }
      this.pointers.delete(e.pointerId);
      const left = this.pointers.size;
      this._afterPointerGone();
      if (wasPinching && left < 2 && sc && typeof sc.onPinch === 'function') {
        try { sc.onPinch({ phase: 'end', scale: 1, cancelled: true }); } catch (err) { console.error('[pinch]', err); }
      }
      if (left === 0 && sc && sc.onPointer) {
        try { sc.onPointer(ev); } catch (err) { console.error('[pointercancel]', err); }
      }
    },

    lost(e) {
      // Пропущенный pointerup/потерянный capture: убираем только этот pointer,
      // чтобы оставшийся палец не превратился в «залипший» pinch.
      if (!this.pointers.has(e.pointerId)) return;
      const sc = this.scene();
      const wasPinching = this.pinch > 0 || this.pointers.size >= 2;
      this.pointers.delete(e.pointerId);
      const left = this.pointers.size;
      this._afterPointerGone();
      if (wasPinching && left < 2 && sc && typeof sc.onPinch === 'function') {
        try { sc.onPinch({ phase: 'end', scale: 1, cancelled: true }); } catch (err) { console.error('[pinch]', err); }
      }
    },

    wheel(e) {
      const sc = this.scene();
      if (!this.usesIso() || (sc && sc.ownsWheel)) {
        // Сцены со своей камерой (кампания) обрабатывают колесо сами:
        // не меняем Iso.cam и не блокируем событие preventDefault'ом.
        return;
      }
      e.preventDefault();
      const rect = e.target.getBoundingClientRect();
      const f = Math.pow(0.9985, e.deltaY);
      const ax = e.clientX - rect.left, ay = e.clientY - rect.top;
      const minZ = this.villageMinZoom();
      Sky.Iso.setZoom(Math.max(minZ, Sky.Iso.cam.zoom * f), ax, ay);
      if (sc && sc.onPointer) sc.onPointer({ type: 'wheel', x: ax, y: ay });
    },

    villageMinZoom() {
      if (Scenes.currentName !== 'village') return 0;
      return (Sky.Village && Sky.Village.minZoom) || 0.45;
    },

    pinchDist() {
      const it = this.pointers.values();
      const a = it.next();
      if (a.done) return 0;
      const b = it.next();
      if (b.done) return 0;
      return Math.hypot(a.value.x - b.value.x, a.value.y - b.value.y);
    }
  };
  Sky.Input = Input;

  /* ================= цикл ================= */
  let last = 0;
  let lastDraw = 0;
  let frameCount = 0;
  let fpsTime = 0;
  let loopStarted = false;

  function startLoop() {
    if (loopStarted) return;
    loopStarted = true;
    lastDraw = 0;
    requestAnimationFrame(frame);
  }

  function frame(ts) {
    requestAnimationFrame(frame);
    const Q = Sky.Quality;
    // Вкладка/окно скрыто — не тратим батарею и не греем устройство.
    if (document.hidden) {
      lastDraw = 0; last = ts;
      if (Q && typeof Q.setHidden === 'function') Q.setHidden(true);
      return;
    }
    if (Q && typeof Q.setHidden === 'function') Q.setHidden(false);
    // Сцена ещё не открыта (лоадер/гейт 12+): рисовать нечего.
    if (!Scenes.current) { last = ts; return; }
    /* Целевая частота зависит от качества: high/auto — до 60 fps,
       low/auto-degraded — 30 fps. 120-герцовые экраны ограничиваем. */
    const capFps = (Q && typeof Q.targetFps === 'function') ? Q.targetFps() : 60;
    if (lastDraw && ts - lastDraw < (1000 / capFps) - 2) return;
    lastDraw = ts;
    // реальное время кадра — для метра FPS (без потолка 0.05)
    let rawDt = last ? (ts - last) / 1000 : 0.016;
    if (!(rawDt > 0)) rawDt = 0.016;
    // физика/анимации по-прежнему с клампом, чтобы не «прыгать» после фриза
    const dt = Math.min(0.05, rawDt);
    last = ts;

    const sc = Scenes.current;
    const iso = Sky.Iso;
    if (!iso.ctx) return;
    const perf = (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
      ? performance : null;
    const workStart = perf ? perf.now() : ts;

    if (sc && sc.update) {
      try { sc.update(dt, ts); } catch (e) { console.error('[update]', e); }
    }

    const ctx = iso.ctx;
    ctx.setTransform(iso.dpr, 0, 0, iso.dpr, 0, 0);
    ctx.clearRect(0, 0, iso.W, iso.H);
    if (sc && sc.draw) {
      try { sc.draw(ctx, ts); } catch (e) { console.error('[draw]', e); }
    }

    if (Q && typeof Q.sampleFrame === 'function') {
      try {
        const workMs = (perf ? perf.now() : ts) - workStart;
        // Если кадры явно проваливаются (ниже ~20 fps), учитываем и интервал.
        const sample = (rawDt > 0.05) ? Math.max(workMs, rawDt * 1000) : workMs;
        Q.sampleFrame(sample);
      } catch (e) { /* ignore */ }
    }

    frameCount++;
    fpsTime += rawDt;
    if (fpsTime > 1) {
      Sky.fps = Math.round(frameCount / fpsTime);
      frameCount = 0;
      fpsTime = 0;
    }
  }

  /* ================= загрузка ================= */
  const loaderFill = () => document.getElementById('loader-fill');
  const loaderStatus = () => document.getElementById('loader-status');

  function setProgress(p, text) {
    const f = loaderFill();
    if (f) f.style.width = Math.round(Math.max(0, Math.min(1, p)) * 100) + '%';
    if (text) {
      const s = loaderStatus();
      if (s) s.textContent = text;
    }
  }

  function statusText(pct) {
    return 'Загружаем графику… ' + pct + '%';
  }

  /* Одна загрузка на весь старт: манифест уже тянется сам (assets.js),
     здесь догружаем только текущую деревню (+следующий уровень), армию,
     героев и превью UI. Один бар — от 8% до 98%. */
  const PRELOAD_TIMEOUT = 18000;  // дольше не держим игрока на экране загрузки
  const STALL_TIMEOUT = 8000;     // если ни один кадр не пришёл за это время — стартуем
  const MANIFEST_TIMEOUT = 7000;  // столько ждём индекс ассетов

  async function preloadStartArt() {
    const A = Sky.Assets;
    if (!A || typeof A.preloadEssential !== 'function') return;
    setProgress(0.08, statusText(0));

    try { await A.whenReady(MANIFEST_TIMEOUT); } catch (e) { /* ignore */ }
    // Нет манифеста (file://, 404, офлайн) — сразу играем на процедурном арте.
    if (!A.ready || !A.manifest || A.error) {
      setProgress(0.08, 'Играем на процедурной графике');
      return;
    }

    const game = Sky.State && Sky.State.game;
    let lastPaint = 0;
    let lastTick = Date.now();
    // После таймаута/срыва прогресс из фоновой догрузки не должен
    // откатывать уже показанное «Готово» обратно в «Загружаем…».
    let uiLive = true;
    const job = A.preloadEssential(game, {
      onProgress(done, total) {
        if (!uiLive) return;
        const p = total > 0 ? done / total : 1;
        const now = (window.performance && performance.now) ? performance.now() : Date.now();
        lastTick = Date.now();
        // не дёргаем DOM чаще ~10 раз в секунду
        if (done >= total || now - lastPaint > 90) {
          lastPaint = now;
          setProgress(0.08 + 0.9 * p, statusText(Math.round(p * 100)));
        }
      }
    });
    // Ни один битый файл или зависшая сеть не должны держать игрока
    // на экране загрузки: по таймауту (или если прогресс встал) просто
    // идём дальше, догрузка продолжится лениво/в фоне.
    let timeoutTimer = 0;
    const timeout = new Promise((resolve) => {
      timeoutTimer = setTimeout(() => resolve('timeout'), PRELOAD_TIMEOUT);
    });
    let stallTimer = 0;
    const stall = new Promise((resolve) => {
      stallTimer = setInterval(() => {
        if (Date.now() - lastTick > STALL_TIMEOUT) resolve('stall');
      }, 500);
    });
    try {
      await Promise.race([job, timeout, stall]);
    } catch (e) {
      console.warn('[assets] предзагрузка', e);
    } finally {
      uiLive = false;
      if (stallTimer) clearInterval(stallTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
    }
  }

  /* Фоновая догрузка в простое: чанками, с паузой на скрытой вкладке.
     На медленной сети/экономии трафика Assets.preloadAll сам откажется. */
  function startBackgroundPreload() {
    const A = Sky.Assets;
    if (!A || typeof A.preloadAll !== 'function' || A._bgStarted) return;
    A._bgStarted = true;
    setTimeout(async () => {
      try {
        await A.whenReady(15000);
        if (!A.ready || A.error) return;
        const p = A.preloadAll({ state: Sky.State && Sky.State.game });
        if (p && p.then) {
          p.then((s) => {
            if (s && s.reason && s.reason !== 'done' && s.reason !== 'nothing-left') {
              console.info('[assets] фоновая догрузка:', s.reason, s.loaded + '/' + s.total);
            }
          }).catch((e) => console.warn('[assets] фоновая догрузка', e));
        }
      } catch (e) {
        console.warn('[assets] фоновая догрузка', e);
      }
    }, 2200);
  }

  /* Клик по «Играть»: никакой повторной загрузки — сразу деревня.
     Недостающие кадры подтянутся лениво, остальное — в фоне. */
  function startGame() {
    const play = document.getElementById('btn-play');
    if (play) {
      play.disabled = true;
      play.classList.add('hidden');
    }

    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
    const ui = document.getElementById('ui');
    if (ui) ui.classList.remove('hidden');
    Scenes.go('village');
    startLoop();
    Sky.Platform.gameReady();
    startBackgroundPreload();
  }

  async function boot() {
    // Обновление проверяем до инициализации: если вышла новая версия —
    // уходим на перезагрузку и дальше не стартуем (без Ctrl+F5 у игрока).
    if (Sky.Update && Sky.Update.check) {
      try { if (await Sky.Update.check()) return; } catch (e) { /* играем как есть */ }
    }

    // Возрастной гейт: до принятия 12+/согласия родителей игра не стартует.
    initConsent();

    const canvas = document.getElementById('cv');
    Sky.Iso.init(canvas);
    Input.attach(canvas);

    setProgress(0.03, 'Загрузка ресурсов…');
    await new Promise(r => setTimeout(r, 80));

    setProgress(0.05, 'Подключение…');
    try { await Sky.Platform.init(); } catch (e) { console.warn(e); }

    /* Сообщаем аналитике, что платформа определена: session_start должен
       уйти уже с реальной платформой (vk/yandex/local), а не с 'local'. */
    try {
      const pid = (Sky.Platform && Sky.Platform.id) || 'local';
      const T = Sky.Track;
      if (T && typeof T.ready === 'function') T.ready(pid);
      else if (T && typeof T.start === 'function') T.start(pid);
      if (Sky.Bus && typeof Sky.Bus.emit === 'function') {
        Sky.Bus.emit('platform:ready', { id: pid });
      }
    } catch (e) { /* аналитика не должна ломать запуск */ }

    /* Облачный сейв — до State.init: сервер является источником истины.
       Если сервер недоступен, играем на локальном кэше. */
    let cloud = null;
    let localRaw = null;
    try { localRaw = localStorage.getItem(C.SAVE_KEY); } catch (e) { /* ignore */ }

    /* Если в прошлый раз localStorage не вместил сейв, он лежит в IndexedDB.
       Поднимаем его до Cloud.init/State.init; не блокируем запуск дольше 1.6 с. */
    if (Sky.State && typeof Sky.State.recoverLocalRaw === 'function') {
      let fbTimer = 0;
      try {
        const rec = Sky.State.recoverLocalRaw(localRaw);
        const picked = await Promise.race([
          Promise.resolve(rec).catch(function () { return localRaw; }),
          new Promise(function (resolve) {
            fbTimer = setTimeout(function () { resolve(localRaw); }, 1600);
          })
        ]);
        if (typeof picked === 'string' && picked) localRaw = picked;
      } catch (e) { /* работаем с тем, что есть */ }
      if (fbTimer) clearTimeout(fbTimer);
    }

    if (Sky.Cloud && Sky.Cloud.init) {
      const initPromise = Sky.Cloud.init(localRaw);
      initPromise.catch(function () { /* ошибка уже отражена в offlineResult */ });
      let cloudTimer = 0;
      try {
        cloud = await Promise.race([
          initPromise,
          new Promise(resolve => {
            cloudTimer = setTimeout(() => resolve(null), 5000);
          })
        ]);
      } catch (e) {
        console.warn('[cloud] старт без облака', e);
      }
      if (cloudTimer) clearTimeout(cloudTimer);
      if (!cloud && Sky.Cloud) {
        /* Не оставляем облако навсегда выключенным: отменяем текущую
           generation/abort и откладываем подключение до следующего
           flush / visibility / online (см. Cloud.reconnect). */
        try {
          if (typeof Sky.Cloud.cancelInit === 'function') Sky.Cloud.cancelInit();
          else Sky.Cloud.enabled = false;
        } catch (e) { /* ignore */ }
      }
    }

    Sky.State.init(cloud && cloud.save ? JSON.stringify(cloud.save) : localRaw);

    try {
      if (Sky.Quality && typeof Sky.Quality.refresh === 'function') Sky.Quality.refresh();
    } catch (e) { /* ignore */ }

    /* Событие «Зимний караван / Снежные маяки»: кэш конфига, снимок
       базовой статистики и фоновая синхронизация /time. */
    try { if (Sky.Events && typeof Sky.Events.init === 'function') Sky.Events.init(); } catch (e) { /* ignore */ }
    try {
      if (Sky.HolidayFX && typeof Sky.HolidayFX.syncLoaderDeco === 'function') Sky.HolidayFX.syncLoaderDeco();
    } catch (e) { /* ignore */ }
    /* Удержание: первая неделя, серия подарка дня и возврат (аналитика/анонс). */
    try { if (Sky.Retention && typeof Sky.Retention.init === 'function') Sky.Retention.init(); } catch (e) { /* ignore */ }

    /* Идентификатор для платежей должен совпадать с облачным. */
    if (cloud && cloud.mode === 'web' && Sky.Cloud.webId && Sky.State.game) {
      Sky.State.game.playerId = Sky.Cloud.webId;
    }

    /* Первый запуск: сервер пуст — переносим локальный прогресс. */
    if (cloud && cloud.pushLocal) {
      const raw = cloud.localRaw || localRaw;
      if (raw) {
        try { Sky.Cloud.push(raw, { rev: cloud.rev }); } catch (e) { /* ignore */ }
      }
    } else if (cloud && !cloud.save) {
      /* Новая игра без локального сейва — отправим после init. */
      if (Sky.State.game) Sky.State.save();
    }

    // Резервный канал Яндекс/ВК, если облачный API недоступен.
    if ((!cloud || !cloud.save) && Sky.Platform && Sky.Platform.load) {
      try {
        const fallback = await Promise.race([
          Sky.Platform.load(),
          new Promise(resolve => setTimeout(() => resolve(null), 3000))
        ]);
        if (fallback && !localRaw) {
          /* Импорт только через State.importSave: проверка версии/схемы,
             нормализация и миграции те же, что в load(). */
          try { Sky.State.importSave(fallback); } catch (e) { /* ignore */ }
        }
      } catch (e) { /* ignore */ }
    }

    // Синхронизация покупок: сервер — единственный источник начисления.
    // Не ждём ответ (оффлайн/без сервера не должны тормозить запуск).
    if (Sky.Platform && Sky.Platform.syncPurchases && Sky.State.applyGemOrders) {
      Promise.resolve(Sky.Platform.syncPurchases()).then(function (res) {
        if (res && res.ok && res.orders) {
          const added = Sky.State.applyGemOrders(res.orders);
          if (added > 0 && Sky.UI && Sky.UI.toast) {
            Sky.UI.toast('+' + added + ' алмазов зачислено', 'gem', '#i-gem');
          }
        }
      }).catch(function () { /* оффлайн — тихо пропускаем */ });
    }

    setProgress(0.07, 'Строим деревню…');
    if (Sky.UI && Sky.UI.init) {
      try { Sky.UI.init(); } catch (e) { console.error(e); }
    }
    if (cloud && cloud.credited > 0 && Sky.UI && Sky.UI.toast) {
      Sky.UI.toast('+' + cloud.credited + ' алмазов зачислено', 'gem', '#i-gem');
    }
    if (Sky.Audio) {
      Sky.Audio.enabled = Sky.State.game.settings.sound !== false;
    }

    // Единственная полоса: прогресс деревни/армии. По таймауту или ошибке
    // всё равно идём дальше — игра стартует с процедурным fallback.
    try { await preloadStartArt(); } catch (e) { console.warn('[assets] старт без части графики', e); }

    setProgress(1, 'Готово');
    /* Фоновая проверка Telegram-запуска: ждём недолго, чтобы быстрый ответ
       403/missing_init успел включить блокировку, но не тормозим старт из-за
       зависшей сети. */
    if (Sky.Platform && Sky.Platform.tgVerifyPromise) {
      try {
        await Promise.race([
          Promise.resolve(Sky.Platform.tgVerifyPromise).catch(function () { return null; }),
          new Promise(function (resolve) { setTimeout(resolve, 800); })
        ]);
      } catch (e) { /* ignore */ }
    }
    const authBlockedVk = !!(Sky.Platform && (
      Sky.Platform.authError === 'invalid_sign' ||
      Sky.Platform.authError === 'bad_app' ||
      Sky.Platform.authError === 'missing_sign'
    ));
    const authBlockedTg = !!(Sky.Platform && (
      Sky.Platform.authError === 'invalid_init' ||
      Sky.Platform.authError === 'missing_init'
    ));
    const authBlocked = authBlockedVk || authBlockedTg;
    if (authBlocked) {
      const st = document.getElementById('loader-status');
      if (st) st.textContent = authBlockedTg
        ? 'Откройте игру через Telegram'
        : 'Откройте игру через ВКонтакте';
    }
    const showAuthBlock = function () {
      if (!Sky.UI || !Sky.UI.modal) return;
      const tg = authBlockedTg && !authBlockedVk;
      Sky.UI.modal({
        title: tg ? 'Запуск не из Telegram' : 'Запуск не из ВКонтакте',
        icon: '#i-lock',
        bodyHTML: '<div class="modal-text" style="margin:0 0 4px">' +
          (tg
            ? 'Не удалось проверить данные запуска Telegram. Откройте игру заново через кнопку «Играть» в Telegram.'
            : 'Не удалось проверить параметры запуска. Откройте игру заново из каталога ВКонтакте.') +
          '</div>',
        actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }],
        dismissible: true
      });
    };

    const verEl = document.getElementById('loader-version');
    if (verEl) {
      const v = (Sky.Update && typeof Sky.Update.version === 'function') ? Sky.Update.version() : '';
      verEl.textContent = v ? 'Версия ' + v : '';
    }

    const play = document.getElementById('btn-play');
    if (play) {
      play.classList.remove('hidden');
      let starting = false;
      play.addEventListener('click', () => {
        if (authBlocked) { showAuthBlock(); return; }
        if (!consentAccepted()) { showConsentGate(); return; }
        if (starting) return;
        starting = true;
        track('play_click', { from: 'loader' });
        try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play('click'); } catch (e) { /* mute */ }
        startGame();
      });
    }

    /* Шестерёнка на экране загрузки: только профиль, игра не стартует.
       Профиль открывается поверх лоадера (fromLoader), крестик возвращает
       к экрану загрузки с «Играть». */
    const gear = document.getElementById('btn-settings');
    if (gear) {
      gear.classList.remove('hidden');
      gear.addEventListener('click', function () {
        if (authBlocked) { showAuthBlock(); return; }
        if (!consentAccepted()) { showConsentGate(); return; }
        try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play('click'); } catch (e) { /* mute */ }
        if (Sky.UI && Sky.UI.openProfile) Sky.UI.openProfile({ fromLoader: true });
      });
    }

    /* После служебной перезагрузки облака (подтянули серверный сейв или
       разрешили конфликт) сразу возвращаем игрока в деревню, не заставляя
       заново нажимать «Играть». */
    try {
      if (typeof sessionStorage !== 'undefined' &&
          sessionStorage.getItem('skyname_cloud_autoplay_v1') === '1') {
        sessionStorage.removeItem('skyname_cloud_autoplay_v1');
        if (!authBlocked && consentAccepted()) {
          setTimeout(function () { try { startGame(); } catch (e) { /* ignore */ } }, 80);
        }
      }
    } catch (e) { /* ignore */ }

    // Фоновая проверка обновлений при возврате на вкладку (раз в 5 минут).
    if (Sky.Update && Sky.Update.watch) {
      try { Sky.Update.watch(); } catch (e) { /* ignore */ }
    }
  }

  Sky.boot = boot;

  // первый жест снимает блокировку WebAudio
  window.addEventListener('pointerdown', () => { if (Sky.Audio) Sky.Audio.ensure(); }, { once: true });

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(boot, 0);
  } else {
    window.addEventListener('DOMContentLoaded', boot);
  }
})();
