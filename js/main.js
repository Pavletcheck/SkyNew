/* Точка входа: сцены, ввод, цикл отрисовки, загрузка */
(function () {
  window.Sky = window.Sky || {};
  const C = Sky.Config;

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

  /* ================= звуковые события ================= */
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name); } catch (e) { /* mute */ }
  }

  Sky.Bus.on('level:up', () => {
    sfx('levelup');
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
      canvas.addEventListener('pointercancel', e => this.up(e), { passive: false });
      canvas.addEventListener('wheel', e => this.wheel(e), { passive: false });
      canvas.addEventListener('contextmenu', e => e.preventDefault());
      window.addEventListener('blur', () => { this.pointers.clear(); });
    },

    scene() { return Scenes.current; },

    info(e, type) {
      const rect = e.target.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const world = Sky.Iso.screenToWorld(x, y);
      return {
        type, x, y,
        wx: world.x, wy: world.y,
        tile: { x: Math.floor(world.x), y: Math.floor(world.y) },
        dragged: this.dragMoved,
        shift: e.shiftKey,
        button: e.button
      };
    },

    down(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      Sky.Audio.ensure();
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { e.target.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }

      if (this.pointers.size === 1) {
        this.dragMoved = false;
        this.tapCandidate = true;
        this.startX = this.lastX = e.clientX;
        this.startY = this.lastY = e.clientY;
      } else if (this.pointers.size === 2) {
        this.tapCandidate = false;
        this.pinch = this.pinchDist();
        this.pinchZoom = Sky.Iso.cam.zoom;
      }

      const sc = this.scene();
      if (sc && sc.onPointer) sc.onPointer(this.info(e, 'down'));
    },

    move(e) {
      const sc = this.scene();
      if (this.pointers.size === 1 && this.tapCandidate) {
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        if (!this.dragMoved && Math.hypot(e.clientX - this.startX, e.clientY - this.startY) > 8) {
          this.dragMoved = true;
          if (sc && sc.onPointer) sc.onPointer(this.info(e, 'dragstart'));
        }
        if (this.dragMoved && !(sc && sc.blockPan)) {
          Sky.Iso.panByScreen(dx, dy);
        }
      } else if (this.pointers.size === 2) {
        const d = this.pinchDist();
        if (this.pinch > 0) {
          // no array allocation per move: read the first two pointers directly
          const it = this.pointers.values();
          const p0 = it.next().value;
          const p1 = it.next().value;
          const cx = (p0.x + p1.x) / 2;
          const cy = (p0.y + p1.y) / 2;
          const rect = e.target.getBoundingClientRect();
          const ax = cx - rect.left, ay = cy - rect.top;
          const minZ = this.villageMinZoom();
          const z = Math.max(minZ, this.pinchZoom * (d / this.pinch));
          Sky.Iso.setZoom(z, ax, ay);
        }
        this.dragMoved = true;
      }

      if (this.pointers.size === 1) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      else if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (sc && sc.onPointer) sc.onPointer(this.info(e, this.dragMoved ? 'drag' : 'hover'));
    },

    up(e) {
      const wasTap = this.tapCandidate && !this.dragMoved;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = 0;
      if (this.pointers.size === 0) {
        const sc = this.scene();
        if (sc && sc.onPointer) {
          sc.onPointer(this.info(e, wasTap ? 'tap' : 'up'));
        }
        this.tapCandidate = false;
        this.dragMoved = false;
      }
    },

    wheel(e) {
      e.preventDefault();
      const rect = e.target.getBoundingClientRect();
      const f = Math.pow(0.9985, e.deltaY);
      const ax = e.clientX - rect.left, ay = e.clientY - rect.top;
      const minZ = this.villageMinZoom();
      Sky.Iso.setZoom(Math.max(minZ, Sky.Iso.cam.zoom * f), ax, ay);
      const sc = this.scene();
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
  let frameCount = 0;
  let fpsTime = 0;

  function frame(ts) {
    requestAnimationFrame(frame);
    // реальное время кадра — для метра FPS (без потолка 0.05)
    let rawDt = last ? (ts - last) / 1000 : 0.016;
    if (!(rawDt > 0)) rawDt = 0.016;
    // физика/анимации по-прежнему с клампом, чтобы не «прыгать» после фриза
    const dt = Math.min(0.05, rawDt);
    last = ts;

    const sc = Scenes.current;
    const iso = Sky.Iso;
    if (!iso.ctx) return;

    if (sc && sc.update) {
      try { sc.update(dt, ts); } catch (e) { console.error('[update]', e); }
    }

    const ctx = iso.ctx;
    ctx.setTransform(iso.dpr, 0, 0, iso.dpr, 0, 0);
    ctx.clearRect(0, 0, iso.W, iso.H);
    if (sc && sc.draw) {
      try { sc.draw(ctx, ts); } catch (e) { console.error('[draw]', e); }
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

  /* Стартовый предзагруз: только текущая деревня (+следующий уровень),
     текущая армия, герои и превью UI. ~5–20 МБ вместо 247 МБ. */
  async function preloadStartArt() {
    const A = Sky.Assets;
    if (!A || typeof A.preloadEssential !== 'function') return;
    await A.whenReady(8000);
    if (!A.ready || !A.manifest || A.error) return;

    const game = Sky.State && Sky.State.game;
    let lastPaint = 0;
    const job = A.preloadEssential(game, {
      onProgress(done, total) {
        const p = total > 0 ? done / total : 1;
        const now = (window.performance && performance.now) ? performance.now() : Date.now();
        // не дёргаем DOM чаще ~10 раз в секунду
        if (done >= total || now - lastPaint > 90) {
          lastPaint = now;
          setProgress(0.02 + 0.96 * p, statusText(Math.round(p * 100)));
        }
      }
    });
    // Ни один битый файл не должен держать ребёнка на экране загрузки.
    const timeout = new Promise((resolve) => setTimeout(() => resolve('timeout'), 20000));
    try {
      await Promise.race([job, timeout]);
    } catch (e) {
      console.warn('[assets] предзагрузка', e);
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

  async function startGame() {
    const play = document.getElementById('btn-play');
    if (play) {
      play.disabled = true;
      play.classList.add('hidden');
    }
    setProgress(0, statusText(0));
    try { await preloadStartArt(); } catch (e) { console.warn('[assets] старт без 3D', e); }
    setProgress(1, 'Готово');

    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
    const ui = document.getElementById('ui');
    if (ui) ui.classList.remove('hidden');
    Scenes.go('village');
    Sky.Platform.gameReady();
    startBackgroundPreload();
  }

  async function boot() {
    const canvas = document.getElementById('cv');
    Sky.Iso.init(canvas);
    Input.attach(canvas);

    setProgress(0.15, 'Загрузка ресурсов…');
    await new Promise(r => setTimeout(r, 120));

    Sky.State.init();

    setProgress(0.4, 'Подключение…');
    try { await Sky.Platform.init(); } catch (e) { console.warn(e); }

    setProgress(0.6, 'Строим деревню…');
    if (Sky.UI && Sky.UI.init) {
      try { Sky.UI.init(); } catch (e) { console.error(e); }
    }
    if (Sky.Audio) {
      Sky.Audio.enabled = Sky.State.game.settings.sound !== false;
    }

    setProgress(0.8, 'Почти готово…');
    await new Promise(r => setTimeout(r, 150));

    // подтянуть облачное сохранение (Яндекс)
    try {
      const cloud = await Sky.Platform.load();
      if (cloud) {
        const localExists = !!localStorage.getItem(C.SAVE_KEY);
        if (!localExists) {
          const parsed = JSON.parse(cloud);
          if (parsed && parsed.v === C.VERSION) {
            Sky.State.game = parsed;
            Sky.State.save();
          }
        }
      }
    } catch (e) { /* ignore */ }

    setProgress(1, '');
    const play = document.getElementById('btn-play');
    if (play) {
      play.classList.remove('hidden');
      let starting = false;
      play.addEventListener('click', () => {
        if (starting) return;
        starting = true;
        Sky.Audio.play('click');
        startGame();
      });
    }

    requestAnimationFrame(frame);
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
