/* Обучение: постоянный оверлей с подсказкой и подсветкой цели.
   Оверлей не блокирует игру: у корня и кольца pointer-events:none,
   кликабельна только кнопка «Пропустить». */
(function () {
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  // Шаг 2: 5 рыцарей = 125 эфира (старт: 1000 эфира, Дирижабль 1 ур. вмещает 20)
  // — новичок закрывает шаг за пару минут, не дожидаясь 20 бойцов.
  const TUTORIAL_KNIGHTS = 5;

  const STEPS = {
    1: {
      icon: 'gold',
      title: 'Собери 50 золота из золотой жилы',
      text: 'Нажми на золотую жилу — 50 золота уже внутри.'
    },
    2: {
      icon: 'shield',
      title: 'Натренируй ' + TUTORIAL_KNIGHTS + ' рыцарей',
      text: 'Нажми на Тренировочный двор на острове и выбери «Тренировать» — нужно ' +
        TUTORIAL_KNIGHTS + ' рыцарей.'
    },
    3: {
      icon: 'swords',
      title: 'Начни бой',
      text: 'Нажми «В бой» — начнётся первый бой на острове.'
    },
    4: {
      icon: 'hammer',
      title: 'Построй Ядрострел',
      text: 'Открой «Строить» и выбери Ядрострел — он бесплатен.'
    },
    5: {
      icon: 'home',
      title: 'Улучши Цитадель до 2 уровня',
      text: 'Открой Цитадель и нажми «Улучшить». Ждём 10 секунд.'
    }
  };

  const DONE_TEXT = 'Ты научился собирать золото, тренировать войска, ' +
    'воевать, строить и улучшать Цитадель.';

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
    '#tut-card .tut-skip:active{transform:translateY(1px);}',
    '@media (prefers-reduced-motion:reduce){',
    '  #tut-ring{animation:none;}',
    '  #tut-card .tut-skip:active{transform:none;}',
    '}'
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

  function visibleRect(el, pad) {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return null;
    const p = pad == null ? 6 : pad;
    return {
      left: r.left - p,
      top: r.top - p,
      width: r.width + p * 2,
      height: r.height + p * 2,
      ellipse: false
    };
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
    _contentKey: '',
    _done: false,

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

    metaFor(step) {
      const base = STEPS[step];
      if (!base) return null;
      const g = Sky.State && Sky.State.game;
      if (step === 1) {
        const n = Math.min(50, Math.floor(Number(g && g.tutorialGold) || 0));
        // Показываем прогресс только после первого сбора.
        if (n > 0) return { icon: base.icon, title: base.title, text: 'Собрано: ' + n + '/50 золота.' };
      }
      if (step === 2) {
        const n = Math.min(TUTORIAL_KNIGHTS, (g && g.army && g.army.knight) || 0);
        return {
          icon: base.icon,
          title: base.title,
          text: 'Готово: ' + n + '/' + TUTORIAL_KNIGHTS +
            '. Нажми на Тренировочный двор и выбери «Тренировать».'
        };
      }
      if (step === 4) {
        const placing = Sky.Village && Sky.Village.placing;
        const shop = document.querySelector('#scene-ui .shop');
        const yadrostrelCard = document.querySelector('#scene-ui .shop [data-type="yadrostrel"]');
        let text = base.text;
        if (placing) text = 'Поставь Ядрострел и нажми «Готово».';
        else if (shop && yadrostrelCard) text = 'Выбери Ядрострел в магазине — он бесплатен.';
        return { icon: base.icon, title: base.title, text };
      }
      return base;
    },

    // Шаги, которые завершаются сами по состоянию игры.
    checkProgress() {
      const S = Sky.State;
      const g = S && S.game;
      if (!g) return;
      const t = g.tutorial || 0;
      // M1: шаг 1 закрывается по собранному золоту (≥50), а не по факту
      // любого сбора. Счётчик ведёт state (collect/collectAll).
      if (t === 1 && (Number(g.tutorialGold) || 0) >= 50) {
        this.advanceTo(2);
        return;
      }
      if (t === 2 && ((g.army && g.army.knight) || 0) >= TUTORIAL_KNIGHTS) {
        this.advanceTo(3);
        return;
      }
      // M2: шаг 4 не зависает, если Ядрострел уже стоит/лимит выбран —
      // считаем шаг выполненным по факту наличия Ядрострела.
      if (t === 4 && S.countOf && S.countOf('yadrostrel') > 0) {
        this.advanceTo(5);
        return;
      }
      if (t === 5 && S.thLevel && S.thLevel() >= 2) {
        g.tutorial = 6;
        if (S.scheduleSave) S.scheduleSave();
        Sky.Bus.emit('tutorial:step', 6);
        this.hide();
        this.showDone();
      }
    },

    advanceTo(step) {
      const S = Sky.State;
      const g = S && S.game;
      if (!g || (g.tutorial || 0) >= step) return;
      g.tutorial = step;
      if (S.scheduleSave) S.scheduleSave();
      Sky.Bus.emit('tutorial:step', step);
    },

    showDone() {
      if (this._done) return;
      this._done = true;
      const body = '<div class="modal-text" style="margin:0 0 4px">' + DONE_TEXT + '</div>';
      if (UI.modal) {
        UI.modal({
          title: 'Обучение пройдено!',
          icon: '#i-star',
          bodyHTML: body,
          actions: [{ label: 'Отлично', kind: 'primary', icon: '#i-check' }]
        });
      } else if (UI.toast) {
        UI.toast('Обучение пройдено! ' + DONE_TEXT, 'good', '#i-star');
      }
    },

    refreshContent(step) {
      const meta = this.metaFor(step);
      if (!meta) return;
      const key = step + '|' + meta.title + '|' + meta.text;
      if (this._contentKey === key) return;
      this._contentKey = key;
      this.iconEl.innerHTML = UI._icon ? UI._icon(meta.icon) : '';
      this.titleEl.textContent = meta.title;
      this.textEl.textContent = meta.text;
    },

    apply() {
      this.ensure();
      this.checkProgress();
      const scene = Sky.Scenes && Sky.Scenes.currentName;
      const step = this.stepNow();
      if (scene !== 'village' || step < 1 || step >= 6) {
        this.hide();
        return;
      }
      if (!this.metaFor(step)) {
        this.hide();
        return;
      }
      this.refreshContent(step);
      this.step = step;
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
      this._contentKey = '';
      this.root.classList.add('hidden');
      if (this.ring) this.ring.classList.add('hidden');
      if (this._timer) {
        clearInterval(this._timer);
        this._timer = 0;
      }
      if (UI && typeof UI._scheduleNoticePump === 'function') {
        try { UI._scheduleNoticePump(250); } catch (e) { /* ignore */ }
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
        S.game.tutorial = 6;
        this._done = true;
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
      if (step === 1) return this.buildingTarget('gold_vein');
      if (step === 2) {
        // Открыта панель армии — ведём на карточку Рыцаря.
        const knight = document.querySelector('#scene-ui .sky-army .unit-card[data-unit="knight"]') ||
          document.querySelector('.sky-army .unit-card[data-unit="knight"]');
        const knightT = visibleRect(knight, 6);
        if (knightT) return knightT;
        // Открыта карточка казармы — на «Тренировать».
        const train = document.querySelector('#scene-ui .sky-sheet [data-act="train"]');
        const trainT = visibleRect(train, 6);
        if (trainT) return trainT;
        return this.buildingTarget('training_yard');
      }
      if (step === 3) return this.dockTarget('attack');
      if (step === 4) {
        const yadrostrelCard = document.querySelector('#scene-ui .shop [data-type="yadrostrel"]');
        const cardT = visibleRect(yadrostrelCard, 6);
        if (cardT) return cardT;
        const ok = document.getElementById('pb-ok');
        if (ok && Sky.Village && Sky.Village.placing) {
          const okT = visibleRect(ok, 6);
          if (okT) return okT;
        }
        return this.dockTarget('shop');
      }
      if (step === 5) {
        const up = document.querySelector('#scene-ui .sky-sheet [data-act="upgrade"]');
        const upT = visibleRect(up, 6);
        if (upT) return upT;
        return this.buildingTarget('citadel');
      }
      return null;
    },

    place() {
      if (!this._visible || !this.root) return;
      if (this.step) this.refreshContent(this.step);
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
      const hudBox = hud ? hud.getBoundingClientRect() : null;
      const safeTop = Math.max(8, hudBox && hudBox.height > 0 ? hudBox.bottom + 8 : 8);

      let safeBottom = vh - 8;
      const dock = document.getElementById('dock');
      if (dock && !dock.classList.contains('hidden')) {
        const dr = dock.getBoundingClientRect();
        if (dr.height > 4) safeBottom = Math.min(safeBottom, dr.top - 8);
      }
      const panel = document.querySelector('#scene-ui .sky-sheet, #scene-ui .sky-army, #scene-ui .shop');
      let panelRect = null;
      if (panel) {
        const pr = panel.getBoundingClientRect();
        if (pr.height > 4) {
          panelRect = { left: pr.left, top: pr.top, width: pr.width, height: pr.height,
            right: pr.right, bottom: pr.bottom };
        }
      }

      const clampX = function (x) { return clamp(x, 8, Math.max(8, vw - cw - 8)); };
      const clampY = function (y) {
        const maxTop = Math.max(safeTop, safeBottom - ch);
        return clamp(y, safeTop, maxTop);
      };
      const overlaps = function (left, top, rect, gap) {
        if (!rect) return false;
        const g = gap || 0;
        return left < rect.left + rect.width + g && left + cw > rect.left - g &&
          top < rect.top + rect.height + g && top + ch > rect.top - g;
      };
      const overlapArea = function (left, top, rect) {
        if (!rect) return 0;
        const ox = Math.max(0, Math.min(left + cw, rect.left + rect.width) - Math.max(left, rect.left));
        const oy = Math.max(0, Math.min(top + ch, rect.top + rect.height) - Math.max(top, rect.top));
        return ox * oy;
      };

      if (!target) {
        card.style.left = Math.round(clampX(vw / 2 - cw / 2)) + 'px';
        card.style.top = Math.round(clampY(safeTop + 8)) + 'px';
        return;
      }

      const targetCx = target.left + target.width / 2;
      const targetCy = target.top + target.height / 2;
      const left = clampX(targetCx - cw / 2);
      const targetInPanel = !!(panelRect &&
        targetCx >= panelRect.left && targetCx <= panelRect.right &&
        targetCy >= panelRect.top && targetCy <= panelRect.bottom);

      const rawTops = [];
      // Цель внутри открытой панели — сначала пробуем встать над панелью,
      // чтобы не заслонять её заголовок и соседние карточки.
      if (targetInPanel) rawTops.push(panelRect.top - ch - 10);
      rawTops.push(target.top - ch - 12);              // над целью
      rawTops.push(target.top + target.height + 12);   // под целью
      if (panelRect) rawTops.push(panelRect.top - ch - 10);
      rawTops.push(safeBottom - ch - 8);               // низ доступной зоны
      rawTops.push(safeTop + 8);                       // верх доступной зоны

      let best = null;
      for (let i = 0; i < rawTops.length; i++) {
        const top = clampY(rawTops[i]);
        // Карточка не должна перекрывать цель, которой учит шаг.
        if (overlaps(left, top, target, 6)) continue;
        let score = i;
        if (panelRect && overlaps(left, top, panelRect, 0)) {
          score += 50 + overlapArea(left, top, panelRect) / 50;
        }
        if (!best || score < best.score) best = { left: left, top: top, score: score };
      }
      if (!best) {
        // Очень низкий экран: ставим под целью как можно ближе.
        best = { left: left, top: clampY(target.top + target.height + 12) };
      }
      card.style.left = Math.round(best.left) + 'px';
      card.style.top = Math.round(best.top) + 'px';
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
