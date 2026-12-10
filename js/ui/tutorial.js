/* Обучение: постоянный оверлей с подсказкой и подсветкой цели.
   Оверлей не блокирует игру: у корня и кольца pointer-events:none,
   кликабельна только кнопка «Пропустить». */
(function () {
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  const STEPS = {
    1: {
      icon: 'gold',
      title: 'Собери золото из золотой жилы',
      text: 'Нажми на золотую жилу, чтобы собрать золото.'
    },
    2: {
      icon: 'hammer',
      title: 'Построй новое здание',
      text: 'Нажми «Строить» внизу и поставь здание.'
    },
    3: {
      icon: 'shield',
      title: 'Обучи войска в казарме',
      text: 'Открой казарму и нажми «Тренировать».'
    },
    4: {
      icon: 'swords',
      title: 'Начни бой',
      text: 'Нажми «В бой», когда армия готова.'
    }
  };

  UI._style('tutorial', [
    '#tut-root{position:fixed;inset:0;z-index:45;pointer-events:none;overflow:hidden;}',
    '#tut-root.hidden{display:none;}',
    '#tut-ring{position:fixed;box-sizing:border-box;pointer-events:none;',
    '  border:3px solid #ffd257;border-radius:50%;transform-origin:50% 50%;',
    '  box-shadow:0 0 0 4px rgba(255,210,87,.22),0 0 26px 8px rgba(255,210,87,.40);',
    '  animation:tut-pulse 1.25s ease-in-out infinite;will-change:transform,opacity;}',
    '#tut-ring.square{border-radius:18px;}',
    '#tut-ring.hidden{display:none;}',
    '@keyframes tut-pulse{0%,100%{transform:scale(1);opacity:.95;}50%{transform:scale(1.07);opacity:.55;}}',
    '#tut-card{position:fixed;box-sizing:border-box;display:flex;align-items:center;gap:10px;',
    '  width:max-content;max-width:min(360px,calc(100vw - 20px));padding:10px 12px;',
    '  border-radius:18px;border:2px solid rgba(255,255,255,.14);',
    '  background:linear-gradient(180deg,rgba(43,61,96,.97),rgba(17,26,45,.97));',
    '  box-shadow:0 8px 22px rgba(0,0,0,.42),inset 0 1px 0 rgba(255,255,255,.08);',
    '  color:#f3f6ff;pointer-events:none;}',
    '#tut-card .tut-ic{width:38px;height:38px;flex:none;border-radius:50%;display:flex;',
    '  align-items:center;justify-content:center;background:rgba(255,210,87,.16);',
    '  border:2px solid rgba(255,210,87,.45);}',
    '#tut-card .tut-ic svg{width:24px;height:24px;}',
    '#tut-card .tut-body{flex:1;min-width:0;}',
    '#tut-card .tut-title{font-size:15px;font-weight:900;line-height:1.15;}',
    '#tut-card .tut-text{font-size:13px;line-height:1.25;color:#c9d6ee;margin-top:2px;}',
    '#tut-card .tut-skip{pointer-events:auto;flex:none;appearance:none;-webkit-appearance:none;',
    '  font:inherit;font-size:12px;font-weight:800;color:#dfe7f5;cursor:pointer;',
    '  padding:8px 10px;min-height:40px;border-radius:12px;border:2px solid rgba(255,255,255,.16);',
    '  background:linear-gradient(180deg,#3b4f74,#1b2540);}',
    '#tut-card .tut-skip:active{transform:translateY(1px);}'
  ].join('\n'));

  // Экранные координаты мировой точки: камеру применяет worldToScreen,
  // остаётся только сместить на позицию канваса.
  function screenOf(wx, wy) {
    const iso = Sky.Iso;
    const cv = (iso && iso.canvas) || document.getElementById('cv');
    const rect = cv
      ? cv.getBoundingClientRect()
      : { left: 0, top: 0 };
    const p = iso.worldToScreen(wx, wy);
    return { x: rect.left + p.x, y: rect.top + p.y };
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  const T = {
    root: null,
    ring: null,
    card: null,
    iconEl: null,
    titleEl: null,
    textEl: null,
    step: 0,
    _visible: false,
    _timer: 0,
    _rafPending: false,

    ensure() {
      if (this.root && this.root.isConnected) return;
      const root = document.createElement('div');
      root.id = 'tut-root';
      root.className = 'hidden';
      root.setAttribute('aria-live', 'polite');
      root.innerHTML = [
        '<div id="tut-ring" class="hidden" aria-hidden="true"></div>',
        '<div id="tut-card">',
        '  <span class="tut-ic"></span>',
        '  <div class="tut-body">',
        '    <div class="tut-title"></div>',
        '    <div class="tut-text"></div>',
        '  </div>',
        '  <button type="button" class="tut-skip">Пропустить</button>',
        '</div>'
      ].join('');
      document.body.appendChild(root);
      this.root = root;
      this.ring = root.querySelector('#tut-ring');
      this.card = root.querySelector('#tut-card');
      this.iconEl = root.querySelector('.tut-ic');
      this.titleEl = root.querySelector('.tut-title');
      this.textEl = root.querySelector('.tut-text');
      const skip = root.querySelector('.tut-skip');
      skip.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.skip();
      });
    },

    stepNow() {
      const g = Sky.State && Sky.State.game;
      return g ? (g.tutorial || 0) : 0;
    },

    apply() {
      this.ensure();
      const scene = Sky.Scenes && Sky.Scenes.currentName;
      const step = this.stepNow();
      if (scene !== 'village' || step < 1 || step >= 5) {
        this.hide();
        return;
      }
      const meta = STEPS[step];
      if (!meta) {
        this.hide();
        return;
      }
      if (this.step !== step) {
        this.step = step;
        this.iconEl.innerHTML = UI._icon ? UI._icon(meta.icon) : '';
        this.titleEl.textContent = meta.title;
        this.textEl.textContent = meta.text;
      }
      if (!this._visible) {
        this._visible = true;
        this.root.classList.remove('hidden');
        this.startTimer();
      }
      this.place();
      // после смены текста карточка могла изменить высоту — уточняем позицию
      if (!this._rafPending) {
        this._rafPending = true;
        requestAnimationFrame(() => {
          this._rafPending = false;
          if (this._visible) this.place();
        });
      }
    },

    hide() {
      if (!this.root) return;
      this._visible = false;
      this.step = 0;
      this.root.classList.add('hidden');
      if (this.ring) this.ring.classList.add('hidden');
      if (this._timer) {
        clearInterval(this._timer);
        this._timer = 0;
      }
    },

    startTimer() {
      if (this._timer) clearInterval(this._timer);
      // Камера двигается плавно — 120 мс достаточно, без нагрузки на кадр.
      this._timer = setInterval(() => {
        if (this._visible) this.place();
      }, 120);
    },

    skip() {
      const S = Sky.State;
      if (S && S.game) {
        S.game.tutorial = 5;
        if (S.changed) S.changed();
        else if (S.scheduleSave) S.scheduleSave();
      }
      this.hide();
    },

    rectTarget(r, ellipse, pad) {
      if (!r || r.width < 4 || r.height < 4) return null;
      return {
        left: r.left - pad,
        top: r.top - pad,
        width: r.width + pad * 2,
        height: r.height + pad * 2,
        ellipse: !!ellipse
      };
    },

    dockTarget(id) {
      const el = document.querySelector('#dock [data-id="' + id + '"]');
      if (!el) return null;
      return this.rectTarget(el.getBoundingClientRect(), false, 7);
    },

    buildingTarget(type) {
      const S = Sky.State;
      const list = (S && S.game && S.game.buildings) || [];
      let b = null;
      for (let i = 0; i < list.length; i++) {
        if (list[i] && list[i].type === type && (list[i].level || 0) > 0) { b = list[i]; break; }
      }
      if (!b) {
        for (let i = 0; i < list.length; i++) {
          if (list[i] && list[i].type === type) { b = list[i]; break; }
        }
      }
      if (!b || !Sky.Iso) return null;
      const def = S.def(b.type);
      const size = (def && def.size) || [1, 1];
      const w = size[0], h = size[1];
      const pts = [
        screenOf(b.x, b.y),
        screenOf(b.x + w, b.y),
        screenOf(b.x + w, b.y + h),
        screenOf(b.x, b.y + h)
      ];
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const z = (Sky.Iso.cam.zoom || 1);
      const pad = Math.max(10, 14 * z);
      return {
        left: minX - pad,
        top: minY - pad,
        width: maxX - minX + pad * 2,
        height: maxY - minY + pad * 2,
        ellipse: true
      };
    },

    resolveTarget(step) {
      if (step === 1) return this.buildingTarget('gold_mine');
      if (step === 2) return this.dockTarget('shop');
      if (step === 3) {
        // Открыта карточка с обучением — ведём прямо на «Тренировать».
        const train = document.querySelector('#scene-ui .sky-sheet [data-act="train"]');
        if (train) {
          const t = this.rectTarget(train.getBoundingClientRect(), false, 6);
          if (t) return t;
        }
        return this.buildingTarget('barracks');
      }
      if (step === 4) return this.dockTarget('attack');
      return null;
    },

    place() {
      if (!this._visible || !this.root) return;
      const t = this.resolveTarget(this.step);
      if (!t) {
        this.ring.classList.add('hidden');
        this.placeCard(null);
        return;
      }
      this.ring.classList.remove('hidden');
      this.ring.classList.toggle('square', !t.ellipse);
      this.ring.style.left = Math.round(t.left) + 'px';
      this.ring.style.top = Math.round(t.top) + 'px';
      this.ring.style.width = Math.round(t.width) + 'px';
      this.ring.style.height = Math.round(t.height) + 'px';
      this.placeCard(t);
    },

    placeCard(target) {
      const card = this.card;
      if (!card) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const cw = card.offsetWidth || 320;
      const ch = card.offsetHeight || 84;

      const hud = document.getElementById('hud');
      const hudBottom = hud ? hud.getBoundingClientRect().bottom : 0;
      const safeTop = Math.max(8, hudBottom + 8);

      let safeBottom = vh - 8;
      const dock = document.getElementById('dock');
      if (dock && !dock.classList.contains('hidden')) {
        const dr = dock.getBoundingClientRect();
        if (dr.height > 4) safeBottom = Math.min(safeBottom, dr.top - 8);
      }
      // Открытая карточка здания — тоже не перекрываем.
      const sheet = document.querySelector('#scene-ui .sky-sheet');
      if (sheet) {
        const sr = sheet.getBoundingClientRect();
        if (sr.height > 4) safeBottom = Math.min(safeBottom, sr.top - 8);
      }

      let left, top;
      if (target) {
        const cx = target.left + target.width / 2;
        left = cx - cw / 2;
        top = target.top - ch - 14;
        if (top < safeTop) top = target.top + target.height + 14;
      } else {
        left = vw / 2 - cw / 2;
        top = safeTop + 8;
      }
      left = clamp(left, 8, Math.max(8, vw - cw - 8));
      const maxTop = Math.max(safeTop, safeBottom - ch);
      top = clamp(top, safeTop, maxTop);
      card.style.left = Math.round(left) + 'px';
      card.style.top = Math.round(top) + 'px';
    }
  };

  Sky.Tutorial = T;

  if (Sky.Bus && Sky.Bus.on) {
    Sky.Bus.on('tutorial:step', function () { T.apply(); });
    Sky.Bus.on('scene:changed', function () { T.apply(); });
    Sky.Bus.on('game:changed', function () { T.apply(); });
    Sky.Bus.on('game:reset', function () { T.apply(); });
  }

  window.addEventListener('resize', function () {
    if (T._visible) T.place();
  });
  window.addEventListener('orientationchange', function () {
    if (T._visible) setTimeout(function () { T.place(); }, 120);
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && T._visible) T.apply();
  });
})();
