/* SkyNew — ПвЕ-кампания: API прогресса + сцена карты небесных островов */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  const TAU = Math.PI * 2;

  /* ================================================================
     Геометрия карты (мировые координаты, не изометрия деревни)
     ================================================================ */
  const REGION_GAP = 1180;
  const WORLD_TOP = 500;
  const WORLD_CX = 800;
  const ISLE_RX = 240;
  const ISLE_RY = 132;
  const CONE = 250;
  const WORLD = { minX: -160, maxX: 1760, minY: -320, maxY: 12000 };

  /* Габариты острова для фита камеры: плашка региона → конус. */
  const ISLAND_FIT_W = ISLE_RX * 2 + 60;
  const ISLAND_TOP = ISLE_RY + 96;
  const ISLAND_TIP = CONE + ISLE_RY * 0.55;
  const ISLAND_FIT_H = ISLAND_TOP + ISLAND_TIP + 20;
  const ISLAND_FOCUS_Y = (ISLAND_TIP - ISLAND_TOP) / 2;
  const UI_BOTTOM_PAD = 110; // нижняя кнопка «Уровень N»
  // Сверху резервируем место под панель и стек тостов (до двух подряд).
  function uiTopPad() { return viewW() < 520 ? 240 : 176; }

  /* 5 точек на острове: по одной на уровень Цитадели, дугой слева направо */
  const SLOTS = [
    [-176, -38], [-88, -64], [0, -72], [88, -64], [176, -38]
  ];

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function mod(n, m) { return ((n % m) + m) % m; }

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function icon(id) {
    if (Sky.UI && Sky.UI._icon) return Sky.UI._icon(id);
    return '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
  }

  function toast(text, kind, ic) {
    if (Sky.UI && Sky.UI.toast) Sky.UI.toast(text, kind, ic);
  }

  /* Есть ли боевые войска (герои одни не считаются). */
  function armyReady() {
    try {
      if (Sky.State && Sky.State.armyUsed() > 0) return true;
      const army = (Sky.State && Sky.State.game && Sky.State.game.army) || {};
      for (const id in army) {
        if ((army[id] | 0) <= 0) continue;
        const u = Sky.Data && Sky.Data.units && Sky.Data.units[id];
        if (u && u.kind === 'hero') continue;
        if (u) return true;
      }
    } catch (e) { /* ниже — «нет армии» */ }
    return false;
  }

  function showNoArmy() {
    if (Sky.Audio) Sky.Audio.play('error');
    if (Sky.UI && Sky.UI.confirm) {
      Sky.UI.confirm({
        title: 'Нет войск',
        icon: 'i-shield',
        text: 'Сначала обучи войска в Тренировочном дворе.',
        yesLabel: 'В армию',
        noLabel: 'Позже',
        onYes: function () {
          if (Sky.Scenes) Sky.Scenes.go('village');
          try { if (Sky.Village && Sky.Village.openArmy) Sky.Village.openArmy(); } catch (e) { /* ignore */ }
        }
      });
      return;
    }
    toast('Сначала обучи войска', 'bad');
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function starPath(ctx, cx, cy, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const rad = i % 2 ? r * 0.46 : r;
      const px = cx + Math.cos(a) * rad;
      const py = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  /* ================================================================
     Sky.Pve — публичный API кампании
     ================================================================ */
  const Pve = {
    regions: (Sky.PveData && Sky.PveData.regions) || [],
    levels: (Sky.PveData && Sky.PveData.levels) || {},
    list: (Sky.PveData && Sky.PveData.list) || [],

    /* Цитадель уровня: 1–5 → 1, 6–10 → 2, … 46–50 → 10. */
    requiredTH(id) {
      id = Math.max(1, id | 0);
      return Math.max(1, Math.floor((id - 1) / 5) + 1);
    },

    /* Ленивая инициализация прогресса: state.js не трогаем. */
    state() {
      const g = Sky.State && Sky.State.game;
      if (!g) return { stars: {} };
      if (!g.pve || typeof g.pve !== 'object') g.pve = {};
      const p = g.pve;
      if (!p.stars || typeof p.stars !== 'object') p.stars = {};
      // после сокращения ПвЕ до 50 уровней чистим звёзды старых сейвов
      for (const k in p.stars) {
        const n = k | 0;
        if (n < 1 || n > 50) delete p.stars[k];
      }
      if (!p.best || typeof p.best !== 'object') p.best = {};
      return p;
    },

    stars(id) {
      const p = this.state();
      return Math.max(0, Math.min(3, p.stars[id] | 0));
    },

    best(id) {
      const p = this.state();
      return {
        stars: this.stars(id),
        percent: Math.max(0, Math.min(100, p.best[id] | 0))
      };
    },

    totalStars() {
      const p = this.state();
      let n = 0;
      for (const k in p.stars) n += clamp(p.stars[k] | 0, 0, 3);
      return n;
    },

    /* Прогресс Цитадели: 5 уровней, максимум 15 звёзд.
       region — номер региона/Цитадели (1..10). */
    regionProgress(region) {
      const r = clamp(Math.round(region) || 1, 1, this.regions.length || 10);
      let stars = 0, cleared = 0;
      for (let k = 0; k < 5; k++) {
        const id = (r - 1) * 5 + k + 1;
        if (!this.levels[id]) continue;
        const s = this.stars(id);
        stars += s;
        if (s > 0) cleared++;
      }
      return {
        region: r,
        th: r,
        levels: 5,
        stars: stars,
        max: 15,
        cleared: cleared,
        percent: Math.round(stars / 15 * 100)
      };
    },

    /* Остаток первой награды, который не влез в склады. */
    _pending() {
      const p = this.state();
      const src = p.pendingReward;
      if (!src || typeof src !== 'object') return null;
      const out = {
        gold: Math.max(0, Math.floor(src.gold || 0)),
        elixir: Math.max(0, Math.floor(src.elixir || 0)),
        gems: Math.max(0, Math.floor(src.gems || 0))
      };
      if (!out.gold && !out.elixir && !out.gems) return null;
      return out;
    },

    /* Публичный снимок отложенной награды (для UI/отладки). */
    pending() {
      const p = this._pending();
      return p ? Object.assign({}, p) : { gold: 0, elixir: 0, gems: 0 };
    },

    /* Пытается зачислить отложенную награду, когда в складах появилось место.
       Вызывается по game:changed, поэтому в цикле ничего не ломает. */
    claimPending() {
      const empty = { gold: 0, elixir: 0, gems: 0 };
      const game = Sky.State && Sky.State.game;
      // Не создаём game.pve ради чтения: если кампанию ещё не открывали — нечего зачислять.
      if (!game || !game.pve || typeof game.pve !== 'object') {
        return { ok: false, claimed: empty, left: empty };
      }
      if (this._claiming || this._resolving) {
        return { ok: false, claimed: empty, left: this.pending(), skipped: true };
      }
      const p = this.state();
      const pend = this._pending();
      if (!pend) return { ok: false, claimed: empty, left: empty };

      const claimed = { gold: 0, elixir: 0, gems: 0 };
      this._claiming = true;
      try {
        if (pend.gold > 0) {
          try { claimed.gold = Sky.State.gain('gold', pend.gold); } catch (e) { /* останется в pending */ }
        }
        if (pend.elixir > 0) {
          try { claimed.elixir = Sky.State.gain('elixir', pend.elixir); } catch (e) { /* останется в pending */ }
        }
        if (pend.gems > 0) {
          try {
            const g = Sky.State.game;
            g.resources = g.resources || {};
            g.resources.gems = (g.resources.gems || 0) + pend.gems;
            claimed.gems = pend.gems;
          } catch (e) { /* останется в pending */ }
        }
      } finally {
        this._claiming = false;
      }

      const left = {
        gold: Math.max(0, pend.gold - claimed.gold),
        elixir: Math.max(0, pend.elixir - claimed.elixir),
        gems: Math.max(0, pend.gems - claimed.gems)
      };
      if (left.gold > 0 || left.elixir > 0 || left.gems > 0) p.pendingReward = left;
      else delete p.pendingReward;

      const got = claimed.gold + claimed.elixir + claimed.gems;
      if (got > 0) {
        const now = Date.now();
        if (!this._lastClaimToast || now - this._lastClaimToast > 1400) {
          this._lastClaimToast = now;
          toast('Награда зачислена', 'good', 'i-gold');
          if (Sky.State && Sky.State.changed) Sky.State.changed();
        } else if (Sky.State && Sky.State.changed) {
          Sky.State.changed();
        }
      }
      return {
        ok: got > 0,
        claimed,
        left: (left.gold > 0 || left.elixir > 0 || left.gems > 0) ? left : null
      };
    },

    /* canPlay(id) = stars[id-1] >= 1 && playerTH >= requiredTH(id) */
    canPlay(id) {
      id = Math.round(id);
      if (!this.levels[id]) return { ok: false, reason: 'Нет такого уровня', code: 'none' };
      const needTH = this.requiredTH(id);
      let th = 1;
      try { th = Sky.State.thLevel(); } catch (e) { th = 1; }

      // Первый уровень региона — витрина требования Цитадели (1, 6, 11, …).
      if ((id - 1) % 5 === 0 && th < needTH) {
        return { ok: false, reason: 'Нужна Цитадель ' + needTH, code: 'th' };
      }
      if (id > 1 && this.stars(id - 1) < 1) {
        return { ok: false, reason: 'Пройди уровень ' + (id - 1), code: 'prev' };
      }
      if (th < needTH) {
        return { ok: false, reason: 'Нужна Цитадель ' + needTH, code: 'th' };
      }
      return { ok: true, reason: '' };
    },

    /* Подробный статус следующего шага кампании.
       Возвращает {id, ok, allDone, reason, code}. Если следующий уровень
       закрыт Цитаделью — ok:false и reason «Нужна Цитадель N». */
    nextStatus() {
      const total = this.list.length || 0;
      let incomplete = 0;
      for (let id = 1; id <= total; id++) {
        if (this.stars(id) > 0) continue;
        incomplete = id;
        break;
      }
      if (!incomplete) {
        return { id: null, ok: false, allDone: true, reason: 'Все уровни пройдены', code: 'done' };
      }
      const can = this.canPlay(incomplete);
      return {
        id: incomplete,
        ok: !!can.ok,
        allDone: false,
        reason: can.ok ? '' : (can.reason || 'Закрыто'),
        code: can.ok ? '' : (can.code || 'locked')
      };
    },

    /* Числовой id следующего доступного уровня (null — сейчас играть нечего).
       Оставляем для совместимости с боевой сценой. */
    nextLevel() {
      const st = this.nextStatus();
      return st.ok ? st.id : null;
    },

    /* База для боя: архетип из layouts.js, фолбэк — обычный EnemyBase. */
    generate(level) {
      const lv = typeof level === 'number' ? this.levels[level] : level;
      if (!lv) {
        if (Sky.EnemyBase && Sky.EnemyBase.generate) return Sky.EnemyBase.generate(1, 1);
        return null;
      }
      let base = null;
      try {
        if (Sky.PveLayouts && typeof Sky.PveLayouts.build === 'function') {
          base = Sky.PveLayouts.build(lv);
        }
      } catch (e) {
        console.warn('[pve] раскладка недоступна, обычная база', e);
      }
      if (base && Array.isArray(base.buildings) && base.buildings.length) {
        base.seed = base.seed || lv.seed;
        if (!base.loot) base.loot = Object.assign({}, lv.loot);
        return base;
      }
      if (Sky.EnemyBase && Sky.EnemyBase.generate) {
        return Sky.EnemyBase.generate(lv.th, lv.seed);
      }
      return null;
    },

    /* Запуск уровня. Возвращает {ok, level} либо {ok:false, error}. */
    start(id) {
      id = Math.round(id);
      const lv = this.levels[id];
      if (!lv) return { ok: false, error: 'Нет такого уровня' };
      const can = this.canPlay(id);
      if (!can.ok) {
        if (Sky.Audio) Sky.Audio.play('error');
        toast(can.reason, 'bad', 'i-lock');
        return { ok: false, error: can.reason, code: can.code };
      }
      if (!armyReady()) {
        showNoArmy();
        return { ok: false, error: 'Сначала обучи войска', code: 'army' };
      }
      const p = this.state();
      p.current = id;
      p.fromMap = true;
      if (Sky.State && Sky.State.scheduleSave) Sky.State.scheduleSave();
      try {
        Sky.Scenes.go('battle', { th: lv.th, pve: lv, seed: lv.seed });
      } catch (e) {
        console.error('[pve] не удалось начать бой', e);
        return { ok: false, error: 'Ошибка запуска боя' };
      }
      return { ok: true, level: lv };
    },

    /* Вызывается сценой боя после результата.
       res = { stars, percent }.
       Возвращает {first, reward, pending, firstReward, ...}:
       reward  — сколько реально зачислено в склады/гемы;
       pending — сколько отложено до появления места (game.pve.pendingReward). */
    onBattleResult(id, res) {
      if (id == null && res && res.id != null) id = res.id;
      if (id == null) id = this.state().current;
      id = Math.round(id);
      const lv = this.levels[id];
      if (!lv) return null;
      res = res || {};
      const stars = clamp(Math.round(res.stars || 0), 0, 3);
      const percent = clamp(Math.round(res.percent || 0), 0, 100);
      const p = this.state();
      const prev = this.stars(id);
      const out = {
        id,
        stars,
        percent,
        bestStars: Math.max(prev, stars),
        first: false,
        firstReward: null,
        reward: { gold: 0, elixir: 0, gems: 0 },
        pending: { gold: 0, elixir: 0, gems: 0 }
      };

      if (stars > prev) p.stars[id] = stars;
      if (percent > (p.best[id] | 0)) p.best[id] = percent;

      /* Бонус только один раз и только за успешное прохождение. */
      if (stars > 0 && prev === 0 && !(p.rewarded && p.rewarded[id])) {
        const r = lv.firstReward || {};
        const want = {
          gold: Math.max(0, Math.round(r.gold || 0)),
          elixir: Math.max(0, Math.round(r.elixir || 0)),
          gems: Math.max(0, Math.round(r.gems || 0))
        };

        let gAdd = 0, eAdd = 0, gemsAdd = 0;
        try { gAdd = Sky.State.gain('gold', want.gold); } catch (e) { /* без склада */ }
        try { eAdd = Sky.State.gain('elixir', want.elixir); } catch (e) { /* без склада */ }

        // Кристаллы начисляются всегда — у них нет лимита.
        if (want.gems) {
          try {
            const g = Sky.State.game;
            g.resources = g.resources || {};
            g.resources.gems = (g.resources.gems || 0) + want.gems;
            gemsAdd = want.gems;
          } catch (e) { /* ignore */ }
        }

        // Остаток не теряем: он ждёт в game.pve.pendingReward.
        const left = {
          gold: Math.max(0, want.gold - gAdd),
          elixir: Math.max(0, want.elixir - eAdd),
          gems: 0
        };
        if (left.gold > 0 || left.elixir > 0) {
          const old = this._pending() || { gold: 0, elixir: 0, gems: 0 };
          p.pendingReward = {
            gold: old.gold + left.gold,
            elixir: old.elixir + left.elixir,
            gems: old.gems
          };
        }

        // Награда обработана полностью (зачислена или отложена) — второй раз не даём.
        if (!p.rewarded) p.rewarded = {};
        p.rewarded[id] = 1;

        out.first = true;
        out.firstReward = want;
        out.reward = { gold: gAdd, elixir: eAdd, gems: gemsAdd };
        out.pending = { gold: left.gold, elixir: left.elixir, gems: 0 };
        if (Sky.Bus) Sky.Bus.emit('pve:reward', out);
      }

      p.last = id;
      this._resolving = true;
      try {
        if (Sky.State && Sky.State.changed) Sky.State.changed();
      } finally {
        this._resolving = false;
      }
      return out;
    },

    /* Возврат из боя на карту (боевая сцена зовёт это на «Дальше»). */
    returnToMap() {
      const p = this.state();
      p.fromMap = false;
      if (Sky.State && Sky.State.scheduleSave) Sky.State.scheduleSave();
      if (Sky.Scenes) Sky.Scenes.go('campaign');
    },

    /* Для дебага/других сцен: перерисовать DOM карты, если она открыта. */
    refresh() {
      if (Sky.Scenes && Sky.Scenes.currentName === 'campaign') {
        try { scene.syncDom(); } catch (e) { /* ignore */ }
      }
    }
  };

  Sky.Pve = Pve;

  /* Как только в складах появляется место (сбор, апгрейд, продажа),
     автоматически дозаливаем отложенную награду. Один раз на событие. */
  if (Sky.Bus && typeof Sky.Bus.on === 'function') {
    Sky.Bus.on('game:changed', function () {
      try { Pve.claimPending(); } catch (e) { /* сцену не ломаем */ }
    });
  }

  /* ================================================================
     Сцена карты
     ================================================================ */
  const M = {
    blockPan: true,
    cam: { x: WORLD_CX, y: WORLD_TOP, z: 0.9 },
    t: 0,
    drag: null,
    markers: [],
    clouds: [],
    decor: [],
    map: null,
    hudDisplay: '',
    offChanged: null,
    offWheel: null,
    lastW: 0,
    lastH: 0,
    cloudSprite: null,
    skyGrad: null,
    skyGradH: 0,
    entered: false,
    focusId: 0
  };

  /* ---------- карта: острова и точки ---------- */
  function regionCenter(i) {
    return {
      x: WORLD_CX + Math.sin(i * 1.13 + 0.55) * 300,
      y: WORLD_TOP + i * REGION_GAP
    };
  }

  function mapData() {
    if (M.map) return M.map;
    const isles = [];
    for (let i = 0; i < 10; i++) {
      const c = regionCenter(i);
      const region = Pve.regions[i] || { th: i + 1, name: 'Регион ' + (i + 1), accent: '#7ddf6a' };
      const levels = [];
      for (let k = 0; k < 5; k++) {
        levels.push({
          id: i * 5 + k + 1,
          x: c.x + SLOTS[k][0],
          y: c.y + SLOTS[k][1]
        });
      }
      isles.push({ i, cx: c.x, cy: c.y, region, levels });
    }
    M.map = { isles, dots: isles.reduce((a, z) => a.concat(z.levels), []) };
    return M.map;
  }

  /* ---------- декор ---------- */
  function initDecor() {
    if (M.decor.length) return;
    const r = mulberry32(4242);
    const span = REGION_GAP * 9;
    for (let i = 0; i < 30; i++) {
      M.decor.push({
        x: 60 + r() * 1480,
        y: WORLD_TOP - 380 + r() * (span + 900),
        s: 0.22 + r() * 0.42,
        a: 0.16 + r() * 0.3,
        seed: (r() * 1e9) | 0
      });
    }
    for (let i = 0; i < 13; i++) {
      M.clouds.push({
        x: r(), y: r(),
        s: 0.55 + r() * 1.5,
        sp: 5 + r() * 14,
        p: 0.3 + r() * 0.9,
        a: 0.45 + r() * 0.45
      });
    }
    M.cloudSprite = makeCloudSprite();
  }

  function makeCloudSprite() {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 132;
    const c = cv.getContext('2d');
    const puffs = [[74, 84, 42], [126, 68, 52], [180, 82, 40], [212, 96, 25], [44, 100, 24], [152, 104, 32]];
    c.fillStyle = '#ffffff';
    for (const p of puffs) {
      c.beginPath();
      c.arc(p[0], p[1], p[2], 0, TAU);
      c.fill();
    }
    c.globalCompositeOperation = 'source-atop';
    const g = c.createLinearGradient(0, 46, 0, 132);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(168,208,240,0.72)');
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 132);
    return cv;
  }

  /* ---------- камера ---------- */
  function viewW() { return Sky.Iso.W || window.innerWidth || 390; }
  function viewH() { return Sky.Iso.H || window.innerHeight || 844; }

  function maxZoom() {
    const W = viewW();
    if (W >= 1024) return 1.0;  // десктоп: остров целиком, без обрезки конуса
    if (W >= 700) return 1.1;   // планшет
    return 1.35;                // телефон: можно приблизить
  }

  /* Фитим остров целиком между верхней панелью/тостами и нижней кнопкой. */
  function defaultZoom() {
    const availW = Math.max(220, viewW() - 32);
    const availH = Math.max(260, viewH() - uiTopPad() - UI_BOTTOM_PAD);
    const fit = Math.min(availW / ISLAND_FIT_W, availH / ISLAND_FIT_H);
    return clamp(fit, 0.62, maxZoom());
  }

  function clampCam() {
    const z = M.cam.z;
    const halfW = viewW() / (2 * z);
    const halfH = viewH() / (2 * z);
    const minX = WORLD.minX, maxX = WORLD.maxX;
    const minY = WORLD.minY, maxY = WORLD.maxY;

    if (halfW * 2 >= maxX - minX) M.cam.x = (minX + maxX) / 2;
    else M.cam.x = clamp(M.cam.x, minX + halfW, maxX - halfW);

    if (halfH * 2 >= maxY - minY) M.cam.y = (minY + maxY) / 2;
    else M.cam.y = clamp(M.cam.y, minY + halfH, maxY - halfH);
  }

  function project(wx, wy) {
    const z = M.cam.z;
    return {
      x: (wx - M.cam.x) * z + viewW() / 2,
      y: (wy - M.cam.y) * z + viewH() / 2
    };
  }

  function zoomAt(factor, sx, sy) {
    const z0 = M.cam.z;
    const z1 = clamp(z0 * factor, 0.62, maxZoom());
    if (Math.abs(z1 - z0) < 0.0001) return;
    const cx = viewW() / 2, cy = viewH() / 2;
    const wx = (sx - cx) / z0 + M.cam.x;
    const wy = (sy - cy) / z0 + M.cam.y;
    M.cam.z = z1;
    M.cam.x = wx - (sx - cx) / z1;
    M.cam.y = wy - (sy - cy) / z1;
    clampCam();
  }

  /* Колесо мыши/трекпада — зум карты (кнопки +/− тоже работают). */
  function attachWheel() {
    const cv = Sky.Iso && Sky.Iso.canvas;
    if (!cv) return null;
    const onWheel = function (e) {
      if (!M.entered) return;
      e.preventDefault();
      const rect = cv.getBoundingClientRect();
      zoomAt(Math.pow(0.9985, e.deltaY), e.clientX - rect.left, e.clientY - rect.top);
    };
    cv.addEventListener('wheel', onWheel, { passive: false });
    return function () { cv.removeEventListener('wheel', onWheel); };
  }

  function focusOnLevel(id) {
    const dots = mapData().dots;
    const isle = mapData().isles[clamp(Math.floor((id - 1) / 5), 0, 9)];
    if (!dots.length || !isle) return;
    M.focusId = id;
    M.cam.x = isle.cx;
    // Центр визуального bbox острова (плашка + конус) — в свободной полосе
    // между стеком тостов сверху и кнопкой «Уровень N» снизу.
    const H = viewH();
    const bandCenter = uiTopPad() + (H - uiTopPad() - UI_BOTTOM_PAD) / 2;
    M.cam.y = isle.cy + ISLAND_FOCUS_Y - (bandCenter - H / 2) / (M.cam.z || 1);
    clampCam();
  }

  /* ---------- DOM ---------- */
  function buildDom() {
    const root = document.getElementById('scene-ui');
    if (!root) return;

    const top = document.createElement('div');
    top.className = 'pve-top';
    top.innerHTML =
      '<button type="button" class="pve-home" data-act="home" aria-label="Домой">' + icon('i-home') + '</button>' +
      '<div class="pve-title panel"><b>Кампания</b><span>Небесные острова</span></div>' +
      '<div class="pve-stars panel" title="Собрано звёзд">' + icon('i-star') +
        '<b id="pve-stars-num">0</b><span id="pve-stars-max">/ ' +
        ((Sky.PveData && Sky.PveData.totalStars) || 150) + '</span></div>';
    root.appendChild(top);

    const zoom = document.createElement('div');
    zoom.className = 'pve-zoom';
    zoom.innerHTML =
      '<button type="button" class="pve-zbtn" data-act="in" aria-label="Приблизить">' + icon('i-plus') + '</button>' +
      '<button type="button" class="pve-zbtn" data-act="out" aria-label="Отдалить">' + icon('i-minus') + '</button>';
    root.appendChild(zoom);

    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'pve-play btn btn-primary';
    play.innerHTML = icon('i-swords') + '<span class="pve-play-lbl">Уровень 1</span>';
    root.appendChild(play);

    /* Обработчик вешаем на свои элементы — они удаляются вместе со сценой. */
    const onChromeClick = function (ev) {
      const t = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
      if (t) {
        const act = t.getAttribute('data-act');
        if (Sky.Audio) Sky.Audio.play('click');
        if (act === 'home') { Sky.Scenes.go('village'); return; }
        if (act === 'in') { zoomAt(1.28, viewW() / 2, viewH() / 2); return; }
        if (act === 'out') { zoomAt(1 / 1.28, viewW() / 2, viewH() / 2); return; }
        return;
      }
      if (ev.currentTarget === play) {
        if (Sky.Audio) Sky.Audio.play('click');
        const st = Pve.nextStatus();
        if (st.allDone) {
          toast('Все уровни пройдены!', 'good', 'i-star');
        } else if (st.ok) {
          openLevel(st.id);
        } else {
          if (Sky.Audio) Sky.Audio.play('error');
          toast(st.reason, 'bad', 'i-lock');
        }
      }
    };
    top.addEventListener('click', onChromeClick);
    zoom.addEventListener('click', onChromeClick);
    play.addEventListener('click', onChromeClick);
  }

  function syncDom() {
    const totalEl = document.getElementById('pve-stars-num');
    if (totalEl) totalEl.textContent = String(Pve.totalStars());
    const maxEl = document.getElementById('pve-stars-max');
    const totalMax = (Sky.PveData && Sky.PveData.totalStars) || 150;
    if (maxEl) maxEl.textContent = '/ ' + totalMax;

    const st = Pve.nextStatus();
    const lbl = document.querySelector('.pve-play-lbl');
    if (lbl) {
      if (st.allDone) lbl.textContent = 'Кампания пройдена';
      else if (st.ok) lbl.textContent = 'Уровень ' + st.id;
      else lbl.textContent = st.reason || 'Закрыто';
    }
    const play = document.querySelector('.pve-play');
    if (play) {
      play.classList.toggle('done', !!st.allDone);
      play.setAttribute('title', st.ok ? ('Уровень ' + st.id) : (st.reason || ''));
    }
  }

  function hideChrome() {
    const hud = document.getElementById('hud');
    if (hud) {
      M.hudDisplay = hud.style.display;
      hud.style.display = 'none';
    }
    if (Sky.UI && Sky.UI.setDockVisible) Sky.UI.setDockVisible(false);
  }

  function restoreChrome() {
    const hud = document.getElementById('hud');
    if (hud) hud.style.display = M.hudDisplay || '';
    if (Sky.UI && Sky.UI.setDockVisible) Sky.UI.setDockVisible(true);
  }

  /* ---------- окно уровня ---------- */
  function openLevel(id) {
    const lv = Pve.levels[id];
    if (!lv) return;
    const can = Pve.canPlay(id);
    const stars = Pve.stars(id);
    const best = Pve.best(id);

    let starHtml = '';
    for (let i = 0; i < 3; i++) {
      starHtml += '<span class="pve-mstar' + (i < stars ? ' on' : '') + '">' + icon('i-star') + '</span>';
    }

    const rp = Pve.regionProgress(lv.region);
    const progressHtml =
      '<div class="pve-best">Регион: <b>' + rp.stars + ' / ' + rp.max + '</b>' +
      ' · пройдено ' + rp.cleared + ' из ' + rp.levels + '</div>';

    const reward = lv.firstReward || {};
    let rewardHtml = '';
    if (stars > 0) {
      rewardHtml =
        '<div class="pve-note">' + icon('i-check') + '<span>Награда за первое прохождение уже получена</span></div>' +
        '<div class="pve-best">Лучший результат: <b>' + best.percent + '%</b></div>';
    } else {
      rewardHtml =
        '<div class="pve-reward">' +
          '<div class="pve-reward-title">Награда за первое прохождение</div>' +
          '<div class="pve-reward-row">' +
            '<span class="pve-rw gold">' + icon('i-gold') + '<b>' + fmtNum(reward.gold) + '</b></span>' +
            '<span class="pve-rw elixir">' + icon('i-elixir') + '<b>' + fmtNum(reward.elixir) + '</b></span>' +
            '<span class="pve-rw gem">' + icon('i-gem') + '<b>' + reward.gems + '</b></span>' +
          '</div>' +
        '</div>';
    }

    const body = [
      '<div class="pve-lv">',
      '  <div class="pve-lv-head">',
      '    <span class="pve-lv-th">Цитадель ' + lv.th + '</span>',
      '    <span class="pve-lv-region">' + lv.regionName + '</span>',
      '  </div>',
      '  <div class="pve-lv-name">' + lv.name + '</div>',
      '  <div class="pve-lv-stars">' + starHtml + '</div>',
      progressHtml,
      rewardHtml,
      can.ok ? '' : '<div class="pve-lock">' + icon('i-lock') + '<span>' + can.reason + '</span></div>',
      '</div>'
    ].join('');

    const actions = can.ok
      ? [
          { label: 'Назад', kind: 'dark' },
          { label: 'В бой!', kind: 'primary', icon: 'i-swords', onClick: function () { Pve.start(id); } }
        ]
      : [{ label: 'Понятно', kind: 'primary' }];

    if (Sky.UI && Sky.UI.modal) {
      Sky.UI.modal({ title: 'Уровень ' + id, icon: 'i-swords', bodyHTML: body, actions });
    }
  }

  function fmtNum(n) {
    if (Sky.State && Sky.State.formatNumber) return Sky.State.formatNumber(n || 0);
    return String(Math.round(n || 0));
  }

  /* ---------- отрисовка ---------- */
  function drawSky(ctx, t) {
    const W = viewW(), H = viewH();
    if (!M.skyGrad || M.skyGradH !== H) {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#2f6fbf');
      g.addColorStop(0.42, '#69b0e8');
      g.addColorStop(1, '#c9e9ff');
      M.skyGrad = g;
      M.skyGradH = H;
    }
    ctx.fillStyle = M.skyGrad;
    ctx.fillRect(0, 0, W, H);

    const sunX = W * 0.82, sunY = H * 0.11;
    const sun = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 180);
    sun.addColorStop(0, 'rgba(255,250,205,.95)');
    sun.addColorStop(0.26, 'rgba(255,242,175,.5)');
    sun.addColorStop(1, 'rgba(255,242,175,0)');
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 180, 0, TAU);
    ctx.fill();

    if (!M.cloudSprite) return;
    const span = W + 400;
    for (const cl of M.clouds) {
      const x = mod(cl.x * span + t * cl.sp - (M.cam.x - WORLD_CX) * 0.07 * cl.p, span) - 200;
      const y = cl.y * H + 60;
      const w = 256 * cl.s, h = 132 * cl.s;
      ctx.globalAlpha = cl.a;
      ctx.drawImage(M.cloudSprite, x, y - h / 2, w, h);
    }
    ctx.globalAlpha = 1;
  }

  function drawDecor(ctx, t) {
    for (const d of M.decor) {
      const x = d.x;
      const y = d.y + Math.sin(t * 0.5 + d.seed) * 7;
      const s = d.s;
      ctx.save();
      ctx.globalAlpha = d.a;
      ctx.beginPath();
      ctx.moveTo(x - 72 * s, y);
      ctx.bezierCurveTo(x - 40 * s, y + 36 * s, x - 18 * s, y + 70 * s, x, y + 92 * s);
      ctx.bezierCurveTo(x + 20 * s, y + 70 * s, x + 46 * s, y + 36 * s, x + 72 * s, y);
      ctx.closePath();
      ctx.fillStyle = '#6b5138';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(x, y, 78 * s, 27 * s, 0, 0, TAU);
      ctx.fillStyle = '#6aa84b';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(x - 6 * s, y - 6 * s, 62 * s, 18 * s, 0, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,.14)';
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPaths(ctx) {
    const isles = mapData().isles;
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < isles.length - 1; i++) {
      const a = isles[i], b = isles[i + 1];
      const ax = a.cx, ay = a.cy + ISLE_RY + 18;
      const bx = b.cx, by = b.cy - ISLE_RY - 30;
      const sway = i % 2 ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.bezierCurveTo(ax + 160 * sway, ay + 230, bx - 140 * sway, by - 230, bx, by);

      ctx.strokeStyle = 'rgba(74,54,34,.55)';
      ctx.lineWidth = 26;
      ctx.stroke();
      ctx.strokeStyle = '#e8cfa0';
      ctx.lineWidth = 16;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,248,220,.75)';
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 16]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    /* маленькие облачка-поплавки вдоль тропы */
    for (let i = 0; i < isles.length - 1; i++) {
      const a = isles[i], b = isles[i + 1];
      const cx = (a.cx + b.cx) / 2 + (i % 2 ? 70 : -70);
      const cy = (a.cy + b.cy) / 2;
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 34, 13, 0, 0, TAU);
      ctx.ellipse(cx - 22, cy + 4, 20, 9, 0, 0, TAU);
      ctx.ellipse(cx + 24, cy + 3, 22, 10, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPine(ctx, x, y, s) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = 'rgba(0,0,0,.16)';
    ctx.beginPath();
    ctx.ellipse(0, 2, 20, 7, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#7a4f2c';
    ctx.strokeStyle = '#3d2612';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.lineTo(-3, -22);
    ctx.lineTo(3, -22);
    ctx.lineTo(4, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#3f8f3a';
    for (let i = 0; i < 3; i++) {
      const yy = -26 - i * 12;
      const w = 20 - i * 4;
      ctx.beginPath();
      ctx.moveTo(0, yy - 22);
      ctx.lineTo(w, yy + 4);
      ctx.lineTo(-w, yy + 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawRock(ctx, x, y, s) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = 'rgba(0,0,0,.16)';
    ctx.beginPath();
    ctx.ellipse(0, 2, 17, 6, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#b0b3ba';
    ctx.strokeStyle = '#4a4f58';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-15, 0);
    ctx.lineTo(-8, -16);
    ctx.lineTo(6, -19);
    ctx.lineTo(16, -4);
    ctx.lineTo(8, 1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawIsland(ctx, is, t) {
    const bob = Math.sin(t * 0.75 + is.i * 1.3) * 4;
    const cx = is.cx;
    const cy = is.cy + bob;

    /* тень под островом */
    ctx.save();
    ctx.globalAlpha = 0.13;
    ctx.fillStyle = '#1b3150';
    ctx.beginPath();
    ctx.ellipse(cx, cy + CONE + 60, ISLE_RX * 0.46, 24, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    /* скальный конус */
    const tipY = cy + CONE + ISLE_RY * 0.55;
    ctx.beginPath();
    ctx.moveTo(cx - ISLE_RX + 8, cy + 26);
    ctx.bezierCurveTo(cx - ISLE_RX * 0.92, cy + 130, cx - 92, cy + 250, cx - 24, tipY);
    ctx.quadraticCurveTo(cx, tipY + 18, cx + 24, tipY);
    ctx.bezierCurveTo(cx + 92, cy + 250, cx + ISLE_RX * 0.92, cy + 130, cx + ISLE_RX - 8, cy + 26);
    ctx.closePath();
    const rock = ctx.createLinearGradient(cx, cy + 20, cx, tipY);
    rock.addColorStop(0, '#96704e');
    rock.addColorStop(0.35, '#78553a');
    rock.addColorStop(0.75, '#543a27');
    rock.addColorStop(1, '#332219');
    ctx.fillStyle = rock;
    ctx.fill();

    ctx.save();
    ctx.clip();
    for (let i = 1; i <= 7; i++) {
      const yy = cy + 70 + i * 34;
      ctx.beginPath();
      ctx.moveTo(cx - ISLE_RX, yy - 30);
      ctx.quadraticCurveTo(cx, yy + 26, cx + ISLE_RX, yy - 30);
      ctx.strokeStyle = i % 2 ? 'rgba(38,23,12,.26)' : 'rgba(255,222,175,.10)';
      ctx.lineWidth = 8 + (i % 3) * 4;
      ctx.stroke();
    }
    const rr = mulberry32(is.i * 77 + 5);
    for (let i = 0; i < 8; i++) {
      const x = cx + (rr() - 0.5) * ISLE_RX * 1.5;
      const y = cy + 90 + rr() * 240;
      ctx.beginPath();
      ctx.ellipse(x, y, 9 + rr() * 20, 5 + rr() * 10, rr() * 0.8, 0, TAU);
      ctx.fillStyle = rr() < 0.5 ? 'rgba(32,18,10,.28)' : 'rgba(222,190,150,.12)';
      ctx.fill();
    }
    ctx.restore();

    /* трава */
    const grass = ctx.createLinearGradient(cx, cy - ISLE_RY, cx, cy + ISLE_RY);
    grass.addColorStop(0, '#8bc968');
    grass.addColorStop(0.55, '#79b957');
    grass.addColorStop(1, '#5c9a40');
    ctx.beginPath();
    ctx.ellipse(cx, cy, ISLE_RX, ISLE_RY, 0, 0, TAU);
    ctx.fillStyle = grass;
    ctx.fill();

    /* кромка */
    ctx.beginPath();
    ctx.ellipse(cx, cy + 3, ISLE_RX - 2, ISLE_RY - 2, 0, 0.18, Math.PI - 0.18);
    ctx.strokeStyle = '#4b8034';
    ctx.lineWidth = 9;
    ctx.stroke();

    /* светлое пятно сверху */
    ctx.beginPath();
    ctx.ellipse(cx - 6, cy - 18, ISLE_RX * 0.82, ISLE_RY * 0.7, 0, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,.11)';
    ctx.fill();

    /* травяные пятнышки */
    const rp = mulberry32(is.i * 191 + 7);
    for (let i = 0; i < 16; i++) {
      const ang = rp() * TAU;
      const rad = Math.sqrt(rp()) * 0.78;
      const x = cx + Math.cos(ang) * ISLE_RX * rad;
      const y = cy + Math.sin(ang) * ISLE_RY * rad;
      ctx.beginPath();
      ctx.ellipse(x, y, 10 + rp() * 16, 3 + rp() * 5, 0, 0, TAU);
      ctx.fillStyle = rp() < 0.5 ? 'rgba(72,138,52,.35)' : 'rgba(255,255,255,.10)';
      ctx.fill();
    }

    /* декор по краям */
    drawPine(ctx, cx - ISLE_RX * 0.86, cy + 34, 0.78);
    drawPine(ctx, cx + ISLE_RX * 0.88, cy + 18, 0.7);
    drawPine(ctx, cx + ISLE_RX * 0.62, cy + 84, 0.52);
    drawRock(ctx, cx - ISLE_RX * 0.62, cy + 86, 0.8);
    drawRock(ctx, cx + ISLE_RX * 0.28, cy - 96, 0.55);
  }

  function drawRegionBadges(ctx) {
    const W = viewW(), H = viewH();
    const th = Sky.State.thLevel();
    const topSafe = W < 520 ? 184 : 148; // ниже зоны тостов (~108 + две строки)
    const playTop = H - 100;             // не залезаем под кнопку «Уровень N»
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const is of mapData().isles) {
      const p = project(is.cx, is.cy - ISLE_RY - 64);
      if (p.x < -160 || p.x > W + 160) continue;

      // Если остров целиком за кадром — плашку не рисуем.
      const grassTop = project(is.cx, is.cy - ISLE_RY).y;
      if (grassTop < -24 || grassTop > H - 6) continue;

      const accent = is.region.accent || '#ffcf57';
      const locked = is.region.th > th;

      const title = 'ЦИТАДЕЛЬ ' + is.region.th;
      const sub = is.region.name;
      ctx.font = '900 11px -apple-system, Segoe UI, Roboto, sans-serif';
      const w1 = ctx.measureText(title).width;
      ctx.font = '800 14px -apple-system, Segoe UI, Roboto, sans-serif';
      const w2 = ctx.measureText(sub).width;
      const w = Math.max(w1, w2) + 30;
      const h = 44;

      // Держим плашку в safe-area и над нижней кнопкой.
      if (playTop - h / 2 <= topSafe + h / 2) continue;
      const bx = clamp(p.x, w / 2 + 8, W - w / 2 - 8);
      const by = clamp(p.y, topSafe + h / 2, playTop - h / 2);
      // Плашка должна висеть над своим островом, а не поверх травы.
      if (by + h / 2 + 8 > grassTop) continue;

      ctx.globalAlpha = locked ? 0.72 : 1;
      roundRect(ctx, bx - w / 2, by - h / 2, w, h, 15);
      ctx.fillStyle = 'rgba(19,28,47,.92)';
      ctx.fill();
      ctx.strokeStyle = locked ? '#5b6c8c' : accent;
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = locked ? '#9fb0ce' : accent;
      ctx.font = '900 11px -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.fillText(title, bx, by - 9);

      ctx.fillStyle = locked ? '#b9c6dd' : '#f3f6ff';
      ctx.font = '800 14px -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.fillText(sub, bx, by + 10);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawMarker(ctx, id, sx, sy, r, state, stars, isNext, t) {
    if (isNext) {
      const k = (Math.sin(t * 3.1) + 1) / 2;
      ctx.beginPath();
      ctx.arc(sx, sy, r + 8 + k * 7, 0, TAU);
      ctx.strokeStyle = 'rgba(255,216,110,' + (0.6 - 0.3 * k).toFixed(2) + ')';
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    /* тень */
    ctx.beginPath();
    ctx.ellipse(sx, sy + r * 0.92, r * 0.92, r * 0.36, 0, 0, TAU);
    ctx.fillStyle = 'rgba(12,20,36,.24)';
    ctx.fill();

    let top, bottom, border, ink;
    if (state === 'done') {
      top = '#8bea9c'; bottom = '#3cae56'; border = '#0e3a1b'; ink = '#0b2f14';
    } else if (state === 'open') {
      top = '#ffe9a1'; bottom = '#ffc12e'; border = '#7a4d00'; ink = '#3a2a00';
    } else {
      top = '#4b5c80'; bottom = '#283450'; border = '#0f1729'; ink = '#9fb0ce';
    }

    const g = ctx.createLinearGradient(sx, sy - r, sx, sy + r);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, TAU);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = Math.max(2.5, r * 0.12);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(sx, sy - r * 0.4, r * 0.6, r * 0.3, 0, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,.3)';
    ctx.fill();

    ctx.fillStyle = ink;
    ctx.font = '900 ' + Math.round(r * (id > 99 ? 0.68 : 0.84)) + 'px -apple-system, Segoe UI, Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(id), sx, sy + 0.5);

    /* звёзды */
    const sr = Math.max(5, r * 0.26);
    const gap = sr * 2.4;
    for (let i = 0; i < 3; i++) {
      starPath(ctx, sx + (i - 1) * gap, sy + r + sr + 4, sr);
      ctx.fillStyle = i < stars ? '#ffd257' : 'rgba(11,20,36,.62)';
      ctx.fill();
      ctx.strokeStyle = i < stars ? '#8a6512' : 'rgba(0,0,0,.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    if (state === 'locked') {
      const bx = sx + r * 0.72, by = sy - r * 0.72, br = Math.max(10, r * 0.42);
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, TAU);
      ctx.fillStyle = '#1a2338';
      ctx.fill();
      ctx.strokeStyle = '#8fa0c0';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = '#cfe0ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, by - br * 0.22, br * 0.38, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = '#cfe0ff';
      roundRect(ctx, bx - br * 0.46, by - br * 0.1, br * 0.92, br * 0.66, 2);
      ctx.fill();
    }
  }

  function drawMarkers(ctx, t) {
    const W = viewW(), H = viewH();
    const rBase = clamp(W / 28, 20, 24);
    const nextId = Pve.nextLevel();
    const marks = [];

    for (const is of mapData().isles) {
      const bob = Math.sin(t * 0.75 + is.i * 1.3) * 4;
      for (const d of is.levels) {
        const p = project(d.x, d.y + bob);
        if (p.x < -rBase - 20 || p.x > W + rBase + 20 || p.y < -rBase - 24 || p.y > H + rBase + 24) continue;
        const stars = Pve.stars(d.id);
        const can = Pve.canPlay(d.id);
        const state = stars > 0 ? 'done' : (can.ok ? 'open' : 'locked');
        const isNext = d.id === nextId;
        drawMarker(ctx, d.id, p.x, p.y, rBase, state, stars, isNext, t);
        marks.push({ id: d.id, x: p.x, y: p.y, r: rBase });
      }
    }
    M.markers = marks;
  }

  function draw(ctx, now) {
    const t = M.t;
    drawSky(ctx, t);

    ctx.save();
    ctx.translate(viewW() / 2, viewH() / 2);
    ctx.scale(M.cam.z, M.cam.z);
    ctx.translate(-M.cam.x, -M.cam.y);
    drawDecor(ctx, t);
    drawPaths(ctx);
    for (const is of mapData().isles) drawIsland(ctx, is, t);
    ctx.restore();

    drawRegionBadges(ctx);
    drawMarkers(ctx, t);
    void now;
  }

  /* ---------- ввод ---------- */
  function hitTest(x, y) {
    let best = null;
    let bestD = 1e9;
    for (const m of M.markers) {
      const d = Math.hypot(x - m.x, y - m.y);
      const rr = Math.max(30, m.r + 12);
      if (d <= rr && d < bestD) { bestD = d; best = m; }
    }
    return best;
  }

  function onPointer(ev) {
    if (!M.entered) return;
    if (ev.type === 'down') {
      M.drag = { x: ev.x, y: ev.y, moved: false };
      return;
    }
    if (ev.type === 'dragstart') {
      if (!M.drag) M.drag = { x: ev.x, y: ev.y, moved: false };
      M.drag.moved = true;
      return;
    }
    if (ev.type === 'drag') {
      if (!M.drag) M.drag = { x: ev.x, y: ev.y, moved: false };
      const dx = ev.x - M.drag.x;
      const dy = ev.y - M.drag.y;
      M.drag.x = ev.x;
      M.drag.y = ev.y;
      M.drag.moved = true;
      M.cam.x -= dx / M.cam.z;
      M.cam.y -= dy / M.cam.z;
      clampCam();
      return;
    }
    if (ev.type === 'tap') {
      const wasDrag = M.drag && M.drag.moved;
      M.drag = null;
      if (wasDrag) return;
      const m = hitTest(ev.x, ev.y);
      if (m) {
        if (Sky.Audio) Sky.Audio.play('click');
        openLevel(m.id);
      }
      return;
    }
    if (ev.type === 'up') {
      M.drag = null;
    }
  }

  /* ---------- сцена ---------- */
  const scene = {
    blockPan: true,

    enter(params) {
      params = params || {};
      M.entered = true;
      M.t = 0;
      M.drag = null;
      initDecor();
      mapData();

      const p = Pve.state();
      const focusId = params.level || p.current || Pve.nextLevel() || 1;

      M.cam.z = defaultZoom();
      focusOnLevel(focusId);
      M.lastW = viewW();
      M.lastH = viewH();

      hideChrome();
      buildDom();
      this.syncDom();

      if (M.offChanged) M.offChanged();
      M.offChanged = Sky.Bus.on('game:changed', function () { scene.syncDom(); });

      if (M.offWheel) M.offWheel();
      M.offWheel = attachWheel();

      if (!p.seenMap) {
        p.seenMap = 1;
        if (Sky.State && Sky.State.scheduleSave) Sky.State.scheduleSave();
        setTimeout(function () {
          if (Sky.Scenes.currentName !== 'campaign') return;
          toast('Проведи по карте — ищи новые уровни', 'good', 'i-move');
        }, 650);
      }
    },

    exit() {
      M.entered = false;
      M.drag = null;
      if (M.offChanged) { M.offChanged(); M.offChanged = null; }
      if (M.offWheel) { M.offWheel(); M.offWheel = null; }
      restoreChrome();
    },

    syncDom: syncDom,

    /* Для отладки/автотестов: экранные координаты точек. */
    markers() { return M.markers.slice(); },

    update(dt) {
      M.t += dt || 0;
      const W = viewW(), H = viewH();
      if (W !== M.lastW || H !== M.lastH) {
        M.lastW = W;
        M.lastH = H;
        // после поворота/ресайза не оставляем карту «слишком близко» или слишком мелкой
        const dflt = defaultZoom();
        if (M.cam.z > dflt * 1.12 || M.cam.z < dflt * 0.88) M.cam.z = dflt;
        M.cam.z = clamp(M.cam.z, 0.62, maxZoom());
        if (M.focusId) focusOnLevel(M.focusId);
        else clampCam();
      }
    },

    draw(ctx, now) { draw(ctx, now); },
    onPointer(ev) { onPointer(ev); }
  };

  Sky.CampaignScene = scene;
  Sky.Pve.openLevel = openLevel;
  Sky.Scenes.register('campaign', scene);
})();
