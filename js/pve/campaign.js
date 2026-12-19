/* SkyNew — ПвЕ-кампания: API прогресса + сцена карты небесных островов */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  const TAU = Math.PI * 2;

  function qAllows(kind) {
    try {
      if (Sky.Quality && typeof Sky.Quality.allows === 'function') return Sky.Quality.allows(kind);
    } catch (e) { /* ignore */ }
    return true;
  }
  function qReduced() {
    try {
      if (Sky.Quality && typeof Sky.Quality.reducedMotion === 'function') return Sky.Quality.reducedMotion();
    } catch (e) { /* ignore */ }
    return false;
  }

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
  function emptyPve() {
    return { stars: {}, best: {}, gemStars: {}, rewarded: {}, firstGems: {} };
  }
  function num0(v) {
    const n = Number(v);
    return isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  function toInt(v, dflt) {
    const n = Number(v);
    return isFinite(n) ? Math.round(n) : dflt;
  }
  function validId(id) {
    const n = toInt(id, 0);
    return n >= 1 && n <= 50 ? n : 0;
  }
  function normLoot(src, fallback) {
    const s = (src && typeof src === 'object') ? src : {};
    const f = (fallback && typeof fallback === 'object') ? fallback : {};
    const pick = function (k) {
      const v = Number(s[k]);
      if (isFinite(v)) return Math.max(0, Math.round(v));
      const b = Number(f[k]);
      return isFinite(b) ? Math.max(0, Math.round(b)) : 0;
    };
    return { gold: pick('gold'), elixir: pick('elixir'), dark: pick('dark') };
  }
  function cloneBase(base) {
    if (!base) return null;
    const out = Object.assign({}, base);
    /* В раскладках стены лежат и в buildings, и в walls одними и теми же
       объектами. Клонируем каждый объект один раз и переиспользуем клон в
       walls — иначе resetCombat() (дедуп по ссылке) добавит стены дважды. */
    const cloned = new Map();
    const cloneOnce = function (src) {
      if (!src || typeof src !== 'object') return src;
      if (cloned.has(src)) return cloned.get(src);
      const copy = Object.assign({}, src);
      cloned.set(src, copy);
      return copy;
    };
    out.buildings = (base.buildings || []).map(cloneOnce);
    out.walls = (base.walls || []).map(cloneOnce);
    out.traps = (base.traps || []).map(function (t) { return Object.assign({}, t); });
    out.heroes = Array.isArray(base.heroes)
      ? base.heroes.map(function (h) { return Object.assign({}, h); })
      : [];
    out.loot = Object.assign({ gold: 0, elixir: 0, dark: 0 }, base.loot || {});
    out.rings = Array.isArray(base.rings) ? base.rings.slice() : [];
    out.gates = Array.isArray(base.gates) ? base.gates.map(function (g) { return Object.assign({}, g); }) : [];
    if (base.meta && typeof base.meta === 'object') {
      out.meta = Object.assign({}, base.meta);
      out.meta.gateCells = Array.isArray(base.meta.gateCells)
        ? base.meta.gateCells.map(function (c) { return { x: c.x, y: c.y }; })
        : [];
    }
    return out;
  }

  let splashBusy = false;
  let splashSeq = 0;

  const Pve = {
    regions: (Sky.PveData && Sky.PveData.regions) || [],
    levels: (Sky.PveData && Sky.PveData.levels) || {},
    list: (Sky.PveData && Sky.PveData.list) || [],
    _baseCache: new Map(),
    _pregenTimer: 0,

    /* Цитадель уровня: 1–5 → 1, 6–10 → 2, … 46–50 → 10. */
    requiredTH(id) {
      id = Math.max(1, id | 0);
      return Math.max(1, Math.floor((id - 1) / 5) + 1);
    },

    /* Публичное чтение прогресса без побочных эффектов: не создаём и не
       переписываем game.pve. Нормализацию делает State при загрузке, а
       изменяющие методы кампании вызывают _ensure(). */
    state() {
      const g = Sky.State && Sky.State.game;
      const p = g && g.pve;
      if (!p || typeof p !== 'object' || Array.isArray(p)) return emptyPve();
      return p;
    },

    _ensure() {
      const g = Sky.State && Sky.State.game;
      if (!g) return null;
      if (!g.pve || typeof g.pve !== 'object' || Array.isArray(g.pve)) g.pve = {};
      if (Sky.State && typeof Sky.State.normalizePve === 'function') {
        g.pve = Sky.State.normalizePve(g.pve);
      } else {
        if (!g.pve.stars || typeof g.pve.stars !== 'object' || Array.isArray(g.pve.stars)) g.pve.stars = {};
        if (!g.pve.best || typeof g.pve.best !== 'object' || Array.isArray(g.pve.best)) g.pve.best = {};
      }
      return g.pve;
    },

    _starsMap(p) {
      const s = p && p.stars;
      return (s && typeof s === 'object' && !Array.isArray(s)) ? s : {};
    },

    stars(id) {
      const p = this.state();
      return Math.max(0, Math.min(3, toInt(this._starsMap(p)[id], 0)));
    },

    best(id) {
      const p = this.state();
      const bm = (p && p.best && typeof p.best === 'object' && !Array.isArray(p.best)) ? p.best : {};
      return {
        stars: this.stars(id),
        percent: Math.max(0, Math.min(100, toInt(bm[id], 0)))
      };
    },

    totalStars() {
      const p = this.state();
      const map = this._starsMap(p);
      let n = 0;
      for (const k in map) {
        const id = toInt(k, 0);
        if (id < 1 || id > 50) continue;
        n += clamp(toInt(map[k], 0), 0, 3);
      }
      return n;
    },

    clearedCount() {
      const map = this._starsMap(this.state());
      let n = 0;
      for (let id = 1; id <= 50; id++) if (toInt(map[id], 0) > 0) n++;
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
      const src = p && p.pendingReward;
      if (!src || typeof src !== 'object' || Array.isArray(src)) return null;
      const out = {
        gold: num0(src.gold),
        elixir: num0(src.elixir),
        gems: num0(src.gems)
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
      if (!game || !game.pve || typeof game.pve !== 'object' || Array.isArray(game.pve)) {
        return { ok: false, claimed: empty, left: empty };
      }
      if (this._claiming || this._resolving) {
        return { ok: false, claimed: empty, left: this.pending(), skipped: true };
      }
      const p = this._ensure();
      if (!p) return { ok: false, claimed: empty, left: empty };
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
      id = Math.round(Number(id));
      if (!this.levels[id]) return { ok: false, reason: 'Нет такого уровня', code: 'none' };
      const needTH = this.requiredTH(id);
      let th = 1;
      try { th = Sky.State.thLevel(); } catch (e) { th = 1; }

      // Первый уровень региона — витрина требования Цитадели (1, 6, 11, …).
      if ((id - 1) % 5 === 0 && th < needTH) {
        return { ok: false, reason: 'Нужна Цитадель ' + needTH, code: 'th', needTH };
      }
      if (id > 1 && this.stars(id - 1) < 1) {
        return { ok: false, reason: 'Пройди уровень ' + (id - 1), code: 'prev', needTH };
      }
      if (th < needTH) {
        return { ok: false, reason: 'Нужна Цитадель ' + needTH, code: 'th', needTH };
      }
      return { ok: true, reason: '' };
    },

    /* Подробный статус следующего шага кампании.
       Возвращает {id, levelName, regionName, needTH, ok, allDone, reason, code}. */
    nextStatus() {
      const total = this.list.length || 0;
      let incomplete = 0;
      for (let id = 1; id <= total; id++) {
        if (this.stars(id) > 0) continue;
        incomplete = id;
        break;
      }
      if (!incomplete) {
        return {
          id: null, levelName: '', regionName: '', needTH: 0,
          ok: false, allDone: true, reason: 'Все уровни пройдены', code: 'done'
        };
      }
      const lv = this.levels[incomplete] || {};
      const can = this.canPlay(incomplete);
      return {
        id: incomplete,
        levelName: lv.name || ('Уровень ' + incomplete),
        regionName: lv.regionName || '',
        needTH: this.requiredTH(incomplete),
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

    isBoss(id) {
      const n = validId(id);
      return n > 0 && (n % 5 === 0);
    },

    /* Единый источник ориентира лута: levels.js, фолбэк — loot из layouts. */
    lootFor(lv, fallback) {
      if (typeof lv === 'number') lv = this.levels[lv];
      if (!lv) return normLoot(fallback || {});
      const own = lv.loot;
      if (own && typeof own === 'object' &&
          (Number(own.gold) > 0 || Number(own.elixir) > 0 || Number(own.dark) > 0)) {
        return normLoot(own, fallback);
      }
      return normLoot(fallback || own || {});
    },

    _cachePut(key, base) {
      if (this._baseCache.has(key)) this._baseCache.delete(key);
      this._baseCache.set(key, base);
      while (this._baseCache.size > 2) {
        const first = this._baseCache.keys().next().value;
        this._baseCache.delete(first);
      }
    },

    /* База для боя: архетип из layouts.js, фолбэк — обычный EnemyBase.
       Кэш LRU на 2 уровня; наружу отдаём клон, чтобы бой не мутировал кэш. */
    generate(level) {
      const lv = typeof level === 'number' ? this.levels[level] : level;
      if (!lv) {
        if (Sky.EnemyBase && Sky.EnemyBase.generate) return Sky.EnemyBase.generate(1, 1);
        return null;
      }
      const key = lv.id != null ? ('id:' + lv.id) : ('seed:' + lv.seed + ':' + lv.th);
      if (this._baseCache.has(key)) {
        const cached = this._baseCache.get(key);
        this._cachePut(key, cached); // LRU touch
        return cloneBase(cached);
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
        // Один источник истины для лута — levels.js; layouts.loot только фолбэк.
        base.loot = this.lootFor(lv, base.loot);
        // Событийный босс «Остров Метели» не даёт ресурсный лут на повторе:
        // награда фиксированная через ledger, без фарма.
        if (lv && lv.eventBoss) base.loot = { gold: 0, elixir: 0, dark: 0 };
        this._cachePut(key, base);
        return cloneBase(base);
      }
      if (Sky.EnemyBase && Sky.EnemyBase.generate) {
        const fb = Sky.EnemyBase.generate(lv.th, lv.seed);
        if (fb) {
          fb.loot = this.lootFor(lv, fb.loot);
        }
        return fb;
      }
      return null;
    },

    /* Фоновая предгенерация следующего уровня (не блокирует кадр). */
    pregen(id) {
      const nid = validId(id);
      if (!nid || !this.levels[nid] || !this.levels[nid].archetypeId) return;
      if (this._pregenTimer) return;
      const self = this;
      this._pregenTimer = setTimeout(function () {
        self._pregenTimer = 0;
        try { self.generate(self.levels[nid]); } catch (e) { /* ignore */ }
      }, 40);
      if (this._pregenTimer && typeof this._pregenTimer.unref === 'function') this._pregenTimer.unref();
    },

    /* Запуск уровня. Возвращает {ok, level} либо {ok:false, error}. */
    start(id) {
      id = Math.round(Number(id));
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
      const p = this._ensure();
      if (p) {
        p.current = id;
        p.fromMap = true;
      }
      if (Sky.State && Sky.State.scheduleSave) Sky.State.scheduleSave();
      if (splashBusy) return { ok: false, error: 'Загрузка уже идёт', code: 'busy' };
      const seq = ++splashSeq;
      const launch = () => {
        if (seq !== splashSeq) return;
        try {
          Sky.Scenes.go('battle', { th: lv.th, pve: lv, seed: lv.seed });
        } catch (e) {
          console.error('[pve] не удалось начать бой', e);
          return;
        }
        this.pregen(id + 1);
      };

      /* Заставка загрузки как в PvP: пока дирижабль летит к острову,
         предзагружаем спрайты зданий/стен базы (и защитников), чтобы база
         открылась уже полностью с 3D-ассетами, а не с процедурными заглушками. */
      const A = Sky.Assets;
      const canSplash = !!(Sky.Airship && typeof Sky.Airship.show === 'function' &&
        A && A.ready && typeof A.preloadBattleBase === 'function' &&
        typeof Promise === 'function');
      if (!canSplash) {
        launch();
        return { ok: true, level: lv };
      }
      let base = null;
      try { base = this.generate(lv); } catch (e) { base = null; }
      if (!base) {
        launch();
        return { ok: true, level: lv };
      }
      splashBusy = true;
      let splash = null;
      try { splash = Sky.Airship.show('Дирижабль летит к острову…'); } catch (e) { splash = null; }
      if (!splash) { splashBusy = false; launch(); return { ok: true, level: lv }; }
      const startedAt = Date.now();
      const MIN_SPLASH_MS = 700;
      const MAX_PRELOAD_MS = 7000;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        const left = MIN_SPLASH_MS - (Date.now() - startedAt);
        const wait = left > 0 ? new Promise((res) => setTimeout(res, left)) : Promise.resolve();
        wait.then(() => {
          try { splash.hide(); } catch (e) { /* ignore */ }
          if (seq === splashSeq) splashBusy = false;
          if (seq !== splashSeq) return;
          launch();
        });
      };
      let job = null;
      try {
        job = A.preloadBattleBase(base, {
          onProgress: (done, total) => {
            if (finished || !total) return;
            try {
              splash.update('Дирижабль летит к острову… ' +
                Math.min(100, Math.round(done / total * 100)) + '%');
            } catch (e) { /* ignore */ }
          }
        });
      } catch (e) { job = null; }
      if (!job || typeof job.then !== 'function') {
        finish();
      } else {
        const cap = new Promise((res) => setTimeout(res, MAX_PRELOAD_MS));
        Promise.race([job.then(() => {}, () => {}), cap]).then(finish, finish);
      }
      return { ok: true, level: lv, loading: true };
    },

    /* Вызывается сценой боя после результата.
       res = { stars, percent, gems, gemsStars, gemsFirst }.
       Алмазы уже начислены State.applyBattleResult (единственный источник)
       — здесь только фиксируем прогресс, золото/эфир первого прохождения,
       pendingReward и возвращаем фактически начисленное. */
    onBattleResult(id, res) {
      if (id == null && res && res.id != null) id = res.id;
      const cur = this.state();
      if (id == null) id = cur && cur.current;
      id = Math.round(Number(id));
      const lv = this.levels[id];
      if (!lv) return null;
      res = res || {};
      const stars = clamp(Math.round(Number(res.stars) || 0), 0, 3);
      const percent = clamp(Math.round(Number(res.percent) || 0), 0, 100);
      const p = this._ensure();
      if (!p) return null;
      const prev = this.stars(id);
      let credited = Math.max(0, Math.round(Number(res.gems) || 0));
      let gemStars = Math.max(0, Math.round(Number(res.gemsStars) || 0));
      let gemFirst = Math.max(0, Math.round(Number(res.gemsFirst) || 0));
      // Фолбэк: если сцена боя передала только {stars, percent}, берём
      // фактически начисленное из последнего applyBattleResult этого боя.
      const lastGems = Sky.State && Sky.State._lastPveGems;
      if (res.gems == null && lastGems && lastGems.id === id && lastGems.stars === stars) {
        credited = Math.max(0, lastGems.gems | 0);
        gemStars = Math.max(0, lastGems.gemsStars | 0);
        gemFirst = Math.max(0, lastGems.gemsFirst | 0);
      }
      if (lastGems && lastGems.id === id && lastGems.stars === stars) {
        Sky.State._lastPveGems = null;
      }
      const out = {
        id,
        levelName: lv.name || ('Уровень ' + id),
        regionName: lv.regionName || '',
        stars,
        percent,
        bestStars: Math.max(prev, stars),
        first: false,
        firstReward: null,
        reward: { gold: 0, elixir: 0, gems: credited },
        pending: { gold: 0, elixir: 0, gems: 0 },
        pendingTotal: { gold: 0, elixir: 0, gems: 0 },
        gems: { stars: gemStars, first: gemFirst, total: credited },
        gemsStars: gemStars,
        gemsFirst: gemFirst
      };

      if (stars > prev) p.stars[id] = stars;
      if (percent > (p.best[id] | 0)) p.best[id] = percent;

      /* Бонус только один раз и только за успешное прохождение.
         Алмазы в firstReward уже начислены/учтены в applyBattleResult. */
      if (stars > 0 && prev === 0 && !(p.rewarded && p.rewarded[id])) {
        const r = lv.firstReward || {};
        const want = {
          gold: Math.max(0, Math.round(r.gold || 0)),
          elixir: Math.max(0, Math.round(r.elixir || 0)),
          gems: Math.max(0, Math.round(r.gems || 0))
        };

        let gAdd = 0, eAdd = 0;
        try { gAdd = Sky.State.gain('gold', want.gold); } catch (e) { /* без склада */ }
        try { eAdd = Sky.State.gain('elixir', want.elixir); } catch (e) { /* без склада */ }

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
        p.rewarded[id] = true;

        out.first = true;
        out.firstReward = want;
        out.reward = { gold: gAdd, elixir: eAdd, gems: credited };
        out.pending = { gold: left.gold, elixir: left.elixir, gems: 0 };
        if (Sky.Bus) Sky.Bus.emit('pve:reward', out);
      }

      const pt = this._pending();
      out.pendingTotal = pt ? Object.assign({}, pt) : { gold: 0, elixir: 0, gems: 0 };
      p.last = id;
      this._resolving = true;
      try {
        if (Sky.State && Sky.State.changed) Sky.State.changed();
      } finally {
        this._resolving = false;
      }
      // Прогресс и награды ПвЕ не должны теряться при закрытии вкладки/сбое.
      try { if (Sky.State && typeof Sky.State.save === 'function') Sky.State.save(); } catch (e) { /* ignore */ }
      return out;
    },

    /* Возврат из боя на карту (боевая сцена зовёт это на «Дальше»). */
    returnToMap() {
      const p = this._ensure();
      if (p) p.fromMap = false;
      if (Sky.State && Sky.State.scheduleSave) Sky.State.scheduleSave();
      if (Sky.Scenes) Sky.Scenes.go('campaign');
    },

    /* Для дебага/других сцен: перерисовать DOM карты, если она открыта. */
    refresh() {
      if (Sky.Scenes && Sky.Scenes.currentName === 'campaign') {
        try { scene.syncDom(); } catch (e) { /* ignore */ }
      }
    },

    armyReady: armyReady
  };

  Sky.Pve = Pve;

  /* Как только в складах появляется место (сбор, апгрейд, продажа),
     автоматически дозаливаем отложенную награду. Один раз на событие. */
  if (Sky.Bus && typeof Sky.Bus.on === 'function') {
    let claimQueued = false;
    Sky.Bus.on('game:changed', function () {
      /* Не вызываем claimPending синхронно внутри game:changed: State.tick()
         во время загрузки может эмитить это событие, и начисление повторно
         дёргало бы State.changed()/сохранение посреди load(). */
      if (claimQueued) return;
      claimQueued = true;
      const run = function () {
        claimQueued = false;
        try { Pve.claimPending(); } catch (e) { /* сцену не ломаем */ }
      };
      if (typeof Promise === 'function') Promise.resolve().then(run);
      else setTimeout(run, 0);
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
    markerSlots: [],
    progress: null,
    clouds: [],
    decor: [],
    map: null,
    hudDisplay: '',
    offChanged: null,
    offWheel: null,
    offPinch: null,
    pinchPointers: new Map(),
    pinch: null,
    lastW: 0,
    lastH: 0,
    cloudSprite: null,
    sunSprite: null,
    skyGrad: null,
    skyGradW: 0,
    skyGradH: 0,
    isleSprites: new Map(),
    markerSprites: new Map(),
    frameCanvas: null,
    frameCtx: null,
    frameW: 0,
    frameH: 0,
    frameDpr: 0,
    lastRenderTs: 0,
    entered: false,
    focusId: 0,
    userMoved: false,
    toastTimer: 0
  };

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }

  function crownSvg() {
    return '<svg class="pve-crown" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M3 8l4.5 4L12 4l4.5 8L21 8l-2 11H5z" fill="#ffd257" stroke="#7a4d00" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M6 19h12" stroke="#7a4d00" stroke-width="2" stroke-linecap="round"/></svg>';
  }

  function starLegendHtml() {
    return '<div class="pve-legend" aria-label="Условия звёзд">' +
      '<span><b>1★</b> — 50% зданий</span>' +
      '<span><b>2★</b> — Цитадель</span>' +
      '<span><b>3★</b> — 100%</span></div>';
  }

  function unitsWord(n, one, few, many) {
    n = Math.abs(Math.round(Number(n) || 0)) % 100;
    const l = n % 10;
    if (n > 10 && n < 20) return many;
    if (l === 1) return one;
    if (l >= 2 && l <= 4) return few;
    return many;
  }

  function pendingParts(p) {
    const parts = [];
    if (!p) return parts;
    if ((p.gold | 0) > 0) parts.push(fmtNum(p.gold) + ' золота');
    if ((p.elixir | 0) > 0) parts.push(fmtNum(p.elixir) + ' эфира');
    if ((p.gems | 0) > 0) parts.push(p.gems + ' ' + unitsWord(p.gems, 'алмаз', 'алмаза', 'алмазов'));
    return parts;
  }

  function pendingTotalOf(p) {
    return p ? ((p.gold | 0) + (p.elixir | 0) + (p.gems | 0)) : 0;
  }

  /* ---------- армия / переходы ---------- */
  function armyInfo() {
    const g = Sky.State && Sky.State.game;
    const army = (g && g.army) || {};
    const units = (Sky.Data && Sky.Data.units) || {};
    const items = [];
    let troops = 0, housing = 0;
    for (const id in army) {
      const count = Math.max(0, Math.floor(Number(army[id]) || 0));
      if (!count) continue;
      const def = units[id];
      const isHero = !!(def && def.kind === 'hero');
      if (!isHero) troops += count;
      const size = def && def.housing ? def.housing : 1;
      if (!isHero) housing += count * size;
      items.push({ id: id, name: (def && def.name) || id, count: count, hero: isHero });
    }
    items.sort(function (a, b) { return b.count - a.count; });
    return { items: items, troops: troops, housing: housing, ready: troops > 0 };
  }

  function armyCompositionHtml() {
    const info = armyInfo();
    if (!info.ready) {
      return '<div class="pve-army-warn">' + icon('i-shield') +
        '<div><b>Войск нет</b><span>Герои без войск не помогут — обучи отряд в Тренировочном дворе.</span></div>' +
        '<button type="button" class="btn btn-green pve-inline-btn" data-go-train>В Тренировочный двор</button></div>';
    }
    const list = info.items.slice(0, 8).map(function (it) {
      return '<span class="pve-army-chip' + (it.hero ? ' hero' : '') + '">' +
        escHtml(it.name) + ' <b>×' + it.count + '</b></span>';
    }).join('');
    const more = info.items.length > 8 ? '<span class="pve-army-more">+' + (info.items.length - 8) + '</span>' : '';
    return '<div class="pve-army-list">' + list + more + '</div>' +
      '<div class="pve-best">Войск: <b>' + info.troops + '</b> · вместимость армии: <b>' + info.housing + '</b></div>';
  }

  function runInVillage(fn) {
    const run = function () {
      try { fn(); } catch (e) { console.warn('[pve] village action', e); }
    };
    if (Sky.Scenes && Sky.Scenes.currentName === 'village') {
      run();
      return;
    }
    if (Sky.Scenes) {
      try { Sky.Scenes.go('village'); } catch (e) { /* ignore */ }
    }
    setTimeout(run, 60);
  }

  function goCitadel() {
    if (Sky.Citadel && typeof Sky.Citadel.open === 'function') {
      try { Sky.Citadel.open(); return; } catch (e) { /* fallback */ }
    }
    runInVillage(function () {
      const S = Sky.State;
      const th = S && S.th ? S.th() : null;
      if (th && Sky.Village && typeof Sky.Village.openBuilding === 'function') {
        if (Sky.Village.selected !== undefined) Sky.Village.selected = th.uid;
        Sky.Village.openBuilding(th);
      }
    });
  }

  function goTrainArmy() {
    runInVillage(function () {
      if (Sky.Village && typeof Sky.Village.openArmy === 'function') {
        Sky.Village.openArmy({ title: 'Тренировочный двор', dark: false });
      }
    });
  }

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
      const region = Pve.regions[i] || { th: i + 1, name: 'Остров ' + (i + 1), accent: '#7ddf6a' };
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
    const dots = isles.reduce(function (a, z) { return a.concat(z.levels); }, []);
    M.map = { isles: isles, dots: dots };
    M.markerSlots = dots.map(function (d) {
      return { id: d.id, x: 0, y: 0, r: 0, visible: false };
    });
    M.markers = M.markerSlots;
    return M.map;
  }

  function clearMarkers() {
    for (let i = 0; i < M.markerSlots.length; i++) M.markerSlots[i].visible = false;
  }

  /* Кэш прогресса: звёзды/статусы/next считаются не каждый кадр, а при
     входе и по game:changed. */
  function refreshProgress() {
    const map = mapData();
    const st = Pve.nextStatus();
    const stars = {};
    const canMap = {};
    let total = 0;
    for (let i = 0; i < map.dots.length; i++) {
      const id = map.dots[i].id;
      const s = Pve.stars(id);
      stars[id] = s;
      total += s;
      const c = (st.id === id && !st.allDone)
        ? { ok: !!st.ok, reason: st.reason || '', code: st.code || '' }
        : Pve.canPlay(id);
      canMap[id] = c || { ok: false, reason: 'Закрыто', code: 'locked' };
    }
    let th = 1;
    try { th = Sky.State.thLevel(); } catch (e) { th = 1; }
    M.progress = {
      stars: stars,
      can: canMap,
      totalStars: total,
      th: th,
      next: st,
      nextId: st.ok ? st.id : null,
      focusNextId: st.id || 0
    };
    return M.progress;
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
    M.sunSprite = makeSunSprite();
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

  function makeSunSprite() {
    try {
      const cv = document.createElement('canvas');
      cv.width = 360; cv.height = 360;
      const c = cv.getContext('2d');
      if (!c) return null;
      const g = c.createRadialGradient(180, 180, 8, 180, 180, 180);
      g.addColorStop(0, 'rgba(255,250,205,.95)');
      g.addColorStop(0.26, 'rgba(255,242,175,.5)');
      g.addColorStop(1, 'rgba(255,242,175,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(180, 180, 180, 0, TAU);
      c.fill();
      return cv;
    } catch (e) { return null; }
  }

  /* ---------- камера ---------- */
  function viewW() { return Sky.Iso.W || window.innerWidth || 390; }
  function viewH() { return Sky.Iso.H || window.innerHeight || 844; }

  function maxZoom() {
    const W = viewW();
    if (W >= 1024) return 1.0;
    if (W >= 700) return 1.1;
    return 1.35;
  }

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

  function viewBounds(pad) {
    const z = M.cam.z || 1;
    const p = pad || 0;
    const hw = viewW() / (2 * z) + p;
    const hh = viewH() / (2 * z) + p;
    return {
      minX: M.cam.x - hw,
      maxX: M.cam.x + hw,
      minY: M.cam.y - hh,
      maxY: M.cam.y + hh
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
    M.userMoved = true;
    clampCam();
  }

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

  /* Два пальца на карте: расстояние → зум (0.62..maxZoom), середина между
     пальцами — якорь. Жест живёт на канвасе параллельно с одиночным
     drag/тапом из main.js Input; onPointer игнорирует события, пока активны
     два указателя, поэтому панорамирование не удваивается и не прыгает. */
  function pinchPointersClear() {
    M.pinchPointers.clear();
    M.pinch = null;
  }

  function pinchStart(cv) {
    const pts = Array.from(M.pinchPointers.values());
    if (pts.length < 2) return null;
    const a = pts[0], b = pts[1];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (!(dist > 0)) return null;
    const rect = cv.getBoundingClientRect();
    const cx = (a.x + b.x) / 2 - rect.left;
    const cy = (a.y + b.y) / 2 - rect.top;
    const z0 = M.cam.z;
    M.pinch = {
      dist0: dist,
      z0: z0,
      // Мировая точка под серединой пальцев в начале жеста.
      wx: (cx - viewW() / 2) / z0 + M.cam.x,
      wy: (cy - viewH() / 2) / z0 + M.cam.y
    };
    return M.pinch;
  }

  function attachPinch() {
    const cv = Sky.Iso && Sky.Iso.canvas;
    if (!cv || typeof cv.addEventListener !== 'function') return null;
    pinchPointersClear();
    M.drag = null;
    const prevTouchAction = cv.style ? cv.style.touchAction : '';
    if (cv.style) cv.style.touchAction = 'none';

    const onDown = function (e) {
      if (!M.entered) return;
      if (e.pointerId == null) return;
      M.pinchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (M.pinchPointers.size === 2) {
        pinchStart(cv);
        M.drag = null;
        try { if (e.cancelable !== false && e.preventDefault) e.preventDefault(); } catch (err) { /* ignore */ }
      }
    };

    const onMove = function (e) {
      if (!M.entered) return;
      if (!M.pinchPointers.has(e.pointerId)) return;
      M.pinchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (M.pinchPointers.size < 2) return;
      const p = M.pinch || pinchStart(cv);
      if (!p) return;
      try { if (e.cancelable !== false && e.preventDefault) e.preventDefault(); } catch (err) { /* ignore */ }
      const pts = Array.from(M.pinchPointers.values());
      const a = pts[0], b = pts[1];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (!(dist > 0)) return;
      const rect = cv.getBoundingClientRect();
      const cx = (a.x + b.x) / 2 - rect.left;
      const cy = (a.y + b.y) / 2 - rect.top;
      const z = clamp(p.z0 * (dist / p.dist0), 0.62, maxZoom());
      M.cam.z = z;
      M.cam.x = p.wx - (cx - viewW() / 2) / z;
      M.cam.y = p.wy - (cy - viewH() / 2) / z;
      M.userMoved = true;
      M.lastRenderTs = 0;
      clampCam();
    };

    const onUp = function (e) {
      if (!M.pinchPointers.has(e.pointerId)) return;
      M.pinchPointers.delete(e.pointerId);
      if (M.pinchPointers.size < 2) M.pinch = null;
      // Сбрасываем одиночный drag: оставшийся палец начнёт панорамирование
      // с текущей точки без скачка.
      M.drag = null;
    };

    const onBlur = function () {
      pinchPointersClear();
      M.drag = null;
    };

    cv.addEventListener('pointerdown', onDown, { passive: false });
    cv.addEventListener('pointermove', onMove, { passive: false });
    cv.addEventListener('pointerup', onUp, { passive: true });
    cv.addEventListener('pointercancel', onUp, { passive: true });
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('blur', onBlur);
    }
    return function () {
      cv.removeEventListener('pointerdown', onDown);
      cv.removeEventListener('pointermove', onMove);
      cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointercancel', onUp);
      if (typeof window !== 'undefined' && window.removeEventListener) {
        window.removeEventListener('blur', onBlur);
      }
      pinchPointersClear();
      if (cv.style) cv.style.touchAction = prevTouchAction || '';
    };
  }

  function focusOnLevel(id) {
    const map = mapData();
    const dots = map.dots;
    const isle = map.isles[clamp(Math.floor((id - 1) / 5), 0, 9)];
    if (!dots.length || !isle) return;
    M.focusId = id;
    M.userMoved = false;
    M.cam.x = isle.cx;
    const H = viewH();
    const bandCenter = uiTopPad() + (H - uiTopPad() - UI_BOTTOM_PAD) / 2;
    M.cam.y = isle.cy + ISLAND_FOCUS_Y - (bandCenter - H / 2) / (M.cam.z || 1);
    clampCam();
    M.lastRenderTs = 0;
  }

  /* ---------- DOM ---------- */
  function buildDom() {
    const root = document.getElementById('scene-ui');
    if (!root) return;

    const top = document.createElement('div');
    top.className = 'pve-top';
    top.innerHTML =
      '<button type="button" class="pve-home" data-act="home" aria-label="В деревню" title="В деревню">' + icon('i-home') + '</button>' +
      '<div class="pve-title panel"><b>Поход</b><span>Небесные острова</span></div>' +
      '<button type="button" class="pve-menu-btn panel" data-act="regions" aria-label="Острова и уровни" title="Острова и уровни"><span aria-hidden="true">☰</span></button>' +
      '<div class="pve-stars panel" title="Собрано звёзд" aria-label="Собрано звёзд">' + icon('i-star') +
        '<b id="pve-stars-num">0</b><span id="pve-stars-max">/ ' +
        ((Sky.PveData && Sky.PveData.totalStars) || 150) + '</span></div>';
    root.appendChild(top);

    const pendingBtn = document.createElement('button');
    pendingBtn.type = 'button';
    pendingBtn.className = 'pve-pending hidden';
    pendingBtn.setAttribute('data-act', 'claim');
    pendingBtn.setAttribute('aria-live', 'polite');
    root.appendChild(pendingBtn);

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

    const evBoss = document.createElement('button');
    evBoss.type = 'button';
    evBoss.className = 'pve-event-boss hidden';
    evBoss.setAttribute('data-act', 'event-boss');
    evBoss.innerHTML = crownSvg() + '<span class="pve-event-boss-lbl">Остров Метели</span>';
    root.appendChild(evBoss);

    const onChromeClick = function (ev) {
      const t = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
      if (t) {
        const act = t.getAttribute('data-act');
        if (Sky.Audio) Sky.Audio.play('click');
        if (act === 'home') { if (Sky.Scenes) Sky.Scenes.go('village'); return; }
        if (act === 'regions') { openRegionsModal(); return; }
        if (act === 'event-boss') {
          if (Sky.EventsUI && typeof Sky.EventsUI.openBossModal === 'function') {
            Sky.EventsUI.openBossModal();
          } else if (Sky.Events && typeof Sky.Events.startBoss === 'function') {
            const r = Sky.Events.startBoss();
            if (!r || !r.ok) toast((r && r.error === 'army') ? 'Сначала обучи войска' : 'Остров Метели недоступен', 'bad', 'i-lock');
          }
          return;
        }
        if (act === 'claim') {
          const r = Pve.claimPending();
          if (!r.ok) toast('Склады полны — награда ждёт', 'bad', 'i-gold');
          syncDom();
          return;
        }
        if (act === 'in') { zoomAt(1.28, viewW() / 2, viewH() / 2); return; }
        if (act === 'out') { zoomAt(1 / 1.28, viewW() / 2, viewH() / 2); return; }
        return;
      }
      if (ev.currentTarget === play) {
        if (Sky.Audio) Sky.Audio.play('click');
        const st = Pve.nextStatus();
        if (st.allDone) {
          openCampaignSummary();
        } else if (st.ok) {
          openLevel(st.id);
        } else if (st.code === 'th') {
          goCitadel();
        } else if (st.code === 'prev' && st.id > 1) {
          focusOnLevel(st.id - 1);
          openLevel(st.id - 1);
        } else {
          if (Sky.Audio) Sky.Audio.play('error');
          toast(st.reason || 'Закрыто', 'bad', 'i-lock');
        }
      }
    };
    top.addEventListener('click', onChromeClick);
    pendingBtn.addEventListener('click', onChromeClick);
    zoom.addEventListener('click', onChromeClick);
    play.addEventListener('click', onChromeClick);
    evBoss.addEventListener('click', onChromeClick);
  }

  function syncDom() {
    refreshProgress();
    const prog = M.progress || refreshProgress();
    const totalEl = document.getElementById('pve-stars-num');
    if (totalEl) totalEl.textContent = String(prog.totalStars);
    const maxEl = document.getElementById('pve-stars-max');
    const totalMax = (Sky.PveData && Sky.PveData.totalStars) || 150;
    if (maxEl) maxEl.textContent = '/ ' + totalMax;

    const st = prog.next || Pve.nextStatus();
    const lbl = document.querySelector('.pve-play-lbl');
    const play = document.querySelector('.pve-play');
    let label = '';
    if (st.allDone) label = 'Итоги похода';
    else if (st.ok) label = 'Уровень ' + st.id + (st.levelName ? ' · ' + st.levelName : '');
    else if (st.code === 'th') label = 'Улучшить Цитадель';
    else if (st.code === 'prev' && st.id > 1) label = 'К уровню ' + (st.id - 1);
    else label = st.reason || 'Закрыто';
    if (lbl) lbl.textContent = label;
    if (play) {
      play.classList.toggle('done', !!st.allDone);
      play.classList.toggle('locked-next', !st.ok && !st.allDone);
      play.setAttribute('title', st.ok ? ('Уровень ' + st.id + (st.levelName ? ' · ' + st.levelName : '')) : (st.reason || ''));
      play.setAttribute('aria-label', label);
    }

    const eb = document.querySelector('.pve-event-boss');
    if (eb) {
      let show = false;
      let label = 'Остров Метели';
      try {
        const Ev = Sky.Events;
        if (Ev && typeof Ev.boss === 'function') {
          const b = Ev.boss();
          show = !!(b && b.mapVisible);
          if (b && b.available) label = 'Остров Метели · в бой';
          else if (b && b.ready) label = 'Остров Метели · награда';
          else if (b && b.windowState === 'catchup') label = 'Остров Метели · награда';
        }
      } catch (e) { show = false; }
      eb.classList.toggle('hidden', !show);
      const lbl = eb.querySelector('.pve-event-boss-lbl');
      if (lbl) lbl.textContent = label;
      eb.setAttribute('aria-label', label);
    }

    const pend = Pve.pending();
    const pBtn = document.querySelector('.pve-pending');
    if (pBtn) {
      const parts = pendingParts(pend);
      if (parts.length) {
        pBtn.classList.remove('hidden');
        pBtn.innerHTML = icon('i-clock') + '<span>Ждёт на складе: ' + parts.join(', ') + '</span>';
        pBtn.setAttribute('aria-label', 'Ждёт на складе: ' + parts.join(', ') + '. Нажми, чтобы забрать.');
      } else {
        pBtn.classList.add('hidden');
        pBtn.innerHTML = '';
      }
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
  function fmtNum(n) {
    if (Sky.State && Sky.State.formatNumber) return Sky.State.formatNumber(n || 0);
    return String(Math.round(n || 0));
  }

  function rewardCell(ic, cls, value, label) {
    return '<span class="pve-rw ' + cls + '">' + icon(ic) +
      '<b>' + fmtNum(value) + '</b><small>' + label + '</small></span>';
  }

  function openLevel(id) {
    const lv = Pve.levels[id];
    if (!lv) return;
    const can = Pve.canPlay(id);
    const stars = Pve.stars(id);
    const best = Pve.best(id);
    const isBoss = Pve.isBoss(id);
    const rp = Pve.regionProgress(lv.region);
    const army = armyInfo();
    const pending = Pve.pending();
    const pendingSum = pendingTotalOf(pending);

    let starHtml = '';
    for (let i = 0; i < 3; i++) {
      starHtml += '<span class="pve-mstar' + (i < stars ? ' on' : '') + '">' + icon('i-star') + '</span>';
    }

    const headBadges =
      '<div class="pve-lv-head">' +
        '<span class="pve-lv-th">Цитадель ' + lv.th + '</span>' +
        '<span class="pve-lv-region">' + escHtml(lv.regionName) + '</span>' +
        (isBoss ? '<span class="pve-boss-badge">' + crownSvg() + 'Босс острова</span>' : '') +
      '</div>';

    const progressHtml =
      '<div class="pve-best">Звёзды острова: <b>' + rp.stars + ' / ' + rp.max + '</b>' +
      ' · Пройдено <b>' + rp.cleared + '</b> из ' + rp.levels + '</div>' +
      '<div class="pve-best">Лучший результат: <b>' + best.percent + '%</b></div>';

    /* Разведка: те же данные, что уйдут в бой. */
    let recon = null;
    try { recon = Pve.generate(lv); } catch (e) { recon = null; }
    let bCount = 0, dCount = 0, wCount = 0, tCount = 0;
    if (recon) {
      const allB = recon.buildings || [];
      for (let i = 0; i < allB.length; i++) {
        const b = allB[i];
        if (!b) continue;
        if (b.wall || b.type === 'wall') wCount++;
        else {
          bCount++;
          if (b.def && b.def.category === 'defense') dCount++;
        }
      }
      if (!wCount && Array.isArray(recon.walls)) wCount = recon.walls.length;
      tCount = Array.isArray(recon.traps) ? recon.traps.length : 0;
    }
    const loot = Pve.lootFor(lv, recon && recon.loot);
    const reconHtml =
      '<div class="pve-recon">' +
        '<div class="pve-sec-title">Разведка</div>' +
        '<div class="pve-recon-grid">' +
          '<span>Цитадель <b>' + lv.th + '</b></span>' +
          '<span>Построек <b>' + bCount + '</b></span>' +
          '<span>Оборона <b>' + dCount + '</b></span>' +
          '<span>Стены <b>' + wCount + '</b></span>' +
          '<span>Ловушки <b>' + tCount + '</b></span>' +
        '</div>' +
        '<div class="pve-recon-loot">Ориентир лута: ' +
          '<span class="pve-rw gold">' + icon('i-gold') + '<b>' + fmtNum(loot.gold) + '</b><small>золота</small></span>' +
          '<span class="pve-rw elixir">' + icon('i-elixir') + '<b>' + fmtNum(loot.elixir) + '</b><small>эфира</small></span>' +
          (loot.dark > 0 ? '<span class="pve-rw dark">' + icon('i-dark') + '<b>' + fmtNum(loot.dark) + '</b><small>мрака</small></span>' : '') +
        '</div>' +
      '</div>';

    const reward = lv.firstReward || {};
    let rewardHtml = '';
    if (stars > 0) {
      rewardHtml =
        '<div class="pve-note">' + icon('i-check') + '<span>Награда за первое прохождение уже получена</span></div>' +
        '<div class="pve-repeat-note">Повторный бой приносит только добычу из боя. ' +
          'Новые звёзды дают алмазы: до <b>+1</b> за уровень Похода' +
          (isBoss ? (', босс острова: <b>+' + (reward.gems || 1) + '</b> за первое прохождение') : '') + '.</div>';
    } else {
      rewardHtml =
        '<div class="pve-reward">' +
          '<div class="pve-reward-title">Награда за первое прохождение</div>' +
          '<div class="pve-reward-row">' +
            rewardCell('i-gold', 'gold', reward.gold, 'золота') +
            rewardCell('i-elixir', 'elixir', reward.elixir, 'эфира') +
            rewardCell('i-gem', 'gem', reward.gems, 'алм.') +
          '</div>' +
          (isBoss ? '<div class="pve-reward-sub">Босс острова: ' + (reward.gems || 1) + ' алмаз за первое прохождение</div>' : '') +
        '</div>';
    }

    const pendingHtml = pendingSum > 0
      ? '<div class="pve-pending-box">' + icon('i-clock') +
        '<div><b>Ждёт на складе</b><span>' + pendingParts(pending).join(', ') + '</span></div></div>'
      : '';

    const body = [
      '<div class="pve-lv">',
      headBadges,
      '  <div class="pve-lv-name">' + escHtml(lv.name) + '</div>',
      '  <div class="pve-lv-stars" aria-label="Звёзд ' + stars + ' из 3">' + starHtml + '</div>',
      progressHtml,
      starLegendHtml(),
      rewardHtml,
      pendingHtml,
      '<div class="pve-army-box"><div class="pve-sec-title">Армия</div>' + armyCompositionHtml() + '</div>',
      reconHtml,
      can.ok ? '' : '<div class="pve-lock">' + icon('i-lock') + '<span>' + escHtml(can.reason) + '</span></div>',
      '</div>'
    ].join('');

    let actions;
    if (can.ok) {
      if (army.ready) {
        actions = [
          { label: 'Назад', kind: 'dark' },
          { label: 'В бой!', kind: 'primary', icon: 'i-swords', onClick: function () { Pve.start(id); } }
        ];
      } else {
        actions = [
          { label: 'Назад', kind: 'dark' },
          { label: 'В Тренировочный двор', kind: 'primary', icon: 'i-people', onClick: goTrainArmy }
        ];
      }
    } else if (can.code === 'th') {
      actions = [{ label: 'Улучшить Цитадель', kind: 'primary', icon: 'i-up', onClick: goCitadel }];
      if (id > 1) {
        actions.push({
          label: 'К уровню ' + (id - 1), kind: 'dark',
          onClick: function () { focusOnLevel(id - 1); openLevel(id - 1); }
        });
      } else {
        actions.push({ label: 'Закрыть', kind: 'dark' });
      }
    } else if (can.code === 'prev' && id > 1) {
      actions = [
        {
          label: 'К уровню ' + (id - 1), kind: 'primary', icon: 'i-swords',
          onClick: function () { focusOnLevel(id - 1); openLevel(id - 1); }
        },
        { label: 'Закрыть', kind: 'dark' }
      ];
    } else {
      actions = [{ label: 'Закрыть', kind: 'dark' }];
    }

    if (Sky.UI && Sky.UI.modal) {
      const panel = Sky.UI.modal({
        title: 'Уровень ' + id + (isBoss ? ' · Босс острова' : ''),
        icon: 'i-swords',
        bodyHTML: body,
        actions: actions
      });
      if (panel) {
        const trainBtn = panel.querySelector('[data-go-train]');
        if (trainBtn) {
          trainBtn.addEventListener('click', function () {
            if (Sky.UI.closeModal) Sky.UI.closeModal();
            goTrainArmy();
          });
        }
      }
    }
  }

  function openRegionsModal() {
    if (!Sky.UI || !Sky.UI.modal) return;
    const thNow = M.progress ? M.progress.th : 1;
    let html = '<div class="pve-regions">' +
      '<div class="pve-regions-note">10 островов · 50 уровней · нажми на остров, чтобы перелететь к нему</div>';
    for (let r = 1; r <= 10; r++) {
      const reg = Pve.regions[r - 1] || { name: 'Остров ' + r };
      const rp = Pve.regionProgress(r);
      const locked = r > thNow;
      const status = rp.stars >= 15 ? 'Пройдено' : locked ? ('Нужна Цитадель ' + r) : (rp.cleared > 0 ? 'В процессе' : 'Доступно');
      const bossId = r * 5;
      const bossLv = Pve.levels[bossId];
      const bossStars = Pve.stars(bossId);
      const firstId = (r - 1) * 5 + 1;
      html += '<div class="pve-region-card' + (locked ? ' locked' : '') + (rp.stars >= 15 ? ' done' : '') + '">' +
        '<button type="button" class="pve-region-head" data-region="' + r + '" data-focus="' + firstId + '" ' +
          'aria-label="Остров ' + r + ', ' + escHtml(reg.name) + ', звёзд ' + rp.stars + ' из 15, ' + escHtml(status) + '. Перейти к острову">' +
          '<span class="pve-region-th">Остров ' + r + '</span>' +
          '<span class="pve-region-name">' + escHtml(reg.name) + '</span>' +
          '<span class="pve-region-stars">' + icon('i-star') + rp.stars + ' / 15</span>' +
          '<span class="pve-region-status">' + escHtml(status) + '</span>' +
          '<span class="pve-region-boss">' + crownSvg() + 'Босс острова: ' + escHtml(bossLv ? bossLv.name : '—') + ' · ' + bossStars + '/3★</span>' +
        '</button>' +
        '<div class="pve-region-levels">';
      for (let k = 0; k < 5; k++) {
        const id = (r - 1) * 5 + k + 1;
        const lv = Pve.levels[id];
        if (!lv) continue;
        const s = Pve.stars(id);
        const can = Pve.canPlay(id);
        const boss = Pve.isBoss(id);
        const stTxt = s > 0 ? (s + '★') : (can.ok ? 'Открыт' : (can.reason || 'Закрыт'));
        const aria = 'Уровень ' + id + ', ' + lv.name + ', ' + stTxt + (boss ? ', босс острова' : '') +
          (s > 0 ? ', пройден' : can.ok ? ', открыт' : ', закрыт: ' + (can.reason || ''));
        html += '<button type="button" class="pve-region-lv' +
          (s > 0 ? ' done' : (can.ok ? ' open' : ' locked')) + (boss ? ' boss' : '') + '" data-level="' + id + '" ' +
          'aria-label="' + escHtml(aria) + '">' +
          '<b>' + id + '</b><span>' + escHtml(lv.name) + '</span><small>' +
          (s > 0 ? '★'.repeat(s) : (boss ? 'Босс острова' : (can.ok ? 'Открыт' : (can.code === 'th' ? 'Цит. ' + can.needTH : 'Закрыт')))) +
          '</small></button>';
      }
      html += '</div></div>';
    }
    html += '</div>';
    const panel = Sky.UI.modal({
      title: 'Острова и уровни',
      icon: 'i-star',
      bodyHTML: html,
      actions: [{ label: 'Закрыть', kind: 'dark' }]
    });
    if (!panel) return;
    const regionBtns = panel.querySelectorAll('[data-region]');
    for (let i = 0; i < regionBtns.length; i++) {
      regionBtns[i].addEventListener('click', function (ev) {
        ev.preventDefault();
        const fid = Number(this.getAttribute('data-focus')) || 1;
        if (Sky.Audio) Sky.Audio.play('click');
        if (Sky.UI && Sky.UI.closeModal) Sky.UI.closeModal();
        focusOnLevel(fid);
        syncDom();
      });
    }
    const levelBtns = panel.querySelectorAll('[data-level]');
    for (let i = 0; i < levelBtns.length; i++) {
      levelBtns[i].addEventListener('click', function (ev) {
        ev.preventDefault();
        const id = Number(this.getAttribute('data-level')) || 1;
        if (Sky.Audio) Sky.Audio.play('click');
        if (Sky.UI && Sky.UI.closeModal) Sky.UI.closeModal();
        focusOnLevel(id);
        openLevel(id);
      });
    }
  }

  function openCampaignSummary() {
    if (!Sky.UI || !Sky.UI.modal) return;
    const totalStars = Pve.totalStars();
    const maxStars = (Sky.PveData && Sky.PveData.totalStars) || 150;
    const totalLevels = (Pve.list && Pve.list.length) || 50;
    const cleared = Pve.clearedCount();
    let perfect = 0, fullRegions = 0;
    for (let id = 1; id <= totalLevels; id++) if (Pve.stars(id) >= 3) perfect++;
    for (let r = 1; r <= 10; r++) if (Pve.regionProgress(r).stars >= 15) fullRegions++;
    const trophies = (Sky.State && Sky.State.game && Sky.State.game.trophies) || 0;
    const pend = Pve.pending();
    const sum = pendingTotalOf(pend);
    const body =
      '<div class="pve-summary">' +
        '<div class="pve-summary-hero">' + icon('i-star') +
          '<b>Поход пройден!</b><span>Все ' + totalLevels + ' уровней покорены</span></div>' +
        '<div class="pve-summary-grid">' +
          '<div class="pve-sum-card"><span>Уровни</span><b>' + cleared + ' / ' + totalLevels + '</b></div>' +
          '<div class="pve-sum-card"><span>Звёзды</span><b>' + totalStars + ' / ' + maxStars + '</b></div>' +
          '<div class="pve-sum-card"><span>На 3★</span><b>' + perfect + ' / ' + totalLevels + '</b></div>' +
          '<div class="pve-sum-card"><span>Острова 15/15</span><b>' + fullRegions + ' / 10</b></div>' +
          '<div class="pve-sum-card"><span>Кубки</span><b>' + fmtNum(trophies) + '</b></div>' +
          '<div class="pve-sum-card"><span>Ждёт на складе</span><b>' + (sum > 0 ? pendingParts(pend).join(', ') : '—') + '</b></div>' +
        '</div>' +
        '<div class="pve-summary-note">Можно возвращаться на пройденные уровни за новыми звёздами и добычей из боя.</div>' +
      '</div>';
    Sky.UI.modal({
      title: 'Итоги похода',
      icon: 'i-star',
      bodyHTML: body,
      actions: [
        { label: 'К карте', kind: 'primary', icon: 'i-check' },
        {
          label: 'Острова', kind: 'dark',
          onClick: function () { setTimeout(openRegionsModal, 0); }
        }
      ]
    });
  }

  /* ---------- отрисовка ---------- */
  function drawSky(ctx, t) {
    const W = viewW(), H = viewH();
    if (!M.skyGrad || M.skyGradW !== W || M.skyGradH !== H) {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#2f6fbf');
      g.addColorStop(0.42, '#69b0e8');
      g.addColorStop(1, '#c9e9ff');
      M.skyGrad = g;
      M.skyGradW = W;
      M.skyGradH = H;
    }
    ctx.fillStyle = M.skyGrad;
    ctx.fillRect(0, 0, W, H);

    const sunX = W * 0.82, sunY = H * 0.11;
    if (M.sunSprite) {
      ctx.drawImage(M.sunSprite, sunX - 180, sunY - 180, 360, 360);
    } else {
      ctx.save();
      ctx.fillStyle = 'rgba(255,244,190,.35)';
      ctx.beginPath();
      ctx.arc(sunX, sunY, 100, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    if (!M.cloudSprite) return;
    if (!qAllows('decor')) return;
    const span = W + 400;
    const drift = qAllows('motion') && !qReduced() ? t : 0;
    for (const cl of M.clouds) {
      const x = mod(cl.x * span + drift * cl.sp - (M.cam.x - WORLD_CX) * 0.07 * cl.p, span) - 200;
      const y = cl.y * H + 60;
      const w = 256 * cl.s, h = 132 * cl.s;
      ctx.globalAlpha = cl.a;
      ctx.drawImage(M.cloudSprite, x, y - h / 2, w, h);
    }
    ctx.globalAlpha = 1;
  }

  function drawDecor(ctx, t, bounds) {
    const b = bounds || viewBounds(160);
    const motion = qAllows('motion') && !qReduced();
    for (const d of M.decor) {
      if (d.x < b.minX - 40 || d.x > b.maxX + 40) continue;
      if (d.y < b.minY - 120 || d.y > b.maxY + 120) continue;
      const x = d.x;
      const y = d.y + (motion ? Math.sin(t * 0.5 + d.seed) * 7 : 0);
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

  function drawPaths(ctx, bounds) {
    const isles = mapData().isles;
    const b = bounds || viewBounds(320);
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < isles.length - 1; i++) {
      const a = isles[i], b2 = isles[i + 1];
      const ay = a.cy - 120, by2 = b2.cy + CONE + 220;
      if (by2 < b.minY || ay > b.maxY) continue;
      const ax = a.cx, ay0 = a.cy + ISLE_RY + 18;
      const bx = b2.cx, by0 = b2.cy - ISLE_RY - 30;
      const sway = i % 2 ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(ax, ay0);
      ctx.bezierCurveTo(ax + 160 * sway, ay0 + 230, bx - 140 * sway, by0 - 230, bx, by0);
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

      const cx = (a.cx + b2.cx) / 2 + (i % 2 ? 70 : -70);
      const cy = (a.cy + b2.cy) / 2;
      if (cy >= b.minY - 60 && cy <= b.maxY + 60) {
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
    ctx.restore();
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

  function drawIslandAt(ctx, is, cx, cy) {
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

  function islandSprite(is) {
    if (M.isleSprites.has(is.i)) return M.isleSprites.get(is.i);
    if (typeof document === 'undefined' || !document.createElement) return null;
    try {
      const sc = 1.25;
      const minX = -ISLE_RX - 70;
      const minY = -ISLE_RY - 110;
      const maxX = ISLE_RX + 70;
      const maxY = CONE + ISLE_RY * 0.55 + 120;
      const w = Math.ceil((maxX - minX) * sc);
      const h = Math.ceil((maxY - minY) * sc);
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const c = cv.getContext('2d');
      if (!c) return null;
      c.setTransform(sc, 0, 0, sc, 0, 0);
      c.translate(-minX, -minY);
      drawIslandAt(c, is, 0, 0);
      const sp = { cv: cv, w: w, h: h, minX: minX, minY: minY, sc: sc };
      if (M.isleSprites.size >= 4) {
        const first = M.isleSprites.keys().next().value;
        M.isleSprites.delete(first);
      }
      M.isleSprites.set(is.i, sp);
      return sp;
    } catch (e) {
      return null;
    }
  }

  function drawIslandSprite(ctx, is, t, bounds) {
    const bob = Math.sin(t * 0.75 + is.i * 1.3) * 4;
    const sp = islandSprite(is);
    if (sp) {
      const x = is.cx - sp.minX;
      const y = is.cy + bob - sp.minY;
      ctx.drawImage(sp.cv, x, y, sp.w / sp.sc, sp.h / sp.sc);
    } else {
      drawIslandAt(ctx, is, is.cx, is.cy + bob);
    }
    if (Sky.HolidayFX && typeof Sky.HolidayFX.drawCampaignPines === 'function') {
      try { Sky.HolidayFX.drawCampaignPines(ctx, is.cx, is.cy + bob, t, ISLE_RX); } catch (e) { /* ignore */ }
    }
    void bounds;
  }

  function drawRegionBadges(ctx) {
    const W = viewW(), H = viewH();
    const prog = M.progress || refreshProgress();
    const th = prog.th;
    const topSafe = W < 520 ? 184 : 148;
    const playTop = H - 100;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const is of mapData().isles) {
      const p = project(is.cx, is.cy - ISLE_RY - 64);
      if (p.x < -160 || p.x > W + 160) continue;
      const grassTop = project(is.cx, is.cy - ISLE_RY).y;
      if (grassTop < -24 || grassTop > H - 6) continue;

      const accent = is.region.accent || '#ffcf57';
      const locked = is.region.th > th;

      const title = 'ОСТРОВ ' + is.region.th;
      const sub = is.region.name;
      ctx.font = '900 12px -apple-system, Segoe UI, Roboto, sans-serif';
      const w1 = ctx.measureText(title).width;
      ctx.font = '800 14px -apple-system, Segoe UI, Roboto, sans-serif';
      const w2 = ctx.measureText(sub).width;
      const w = Math.max(w1, w2) + 32;
      const h = 46;

      if (playTop - h / 2 <= topSafe + h / 2) continue;
      const bx = clamp(p.x, w / 2 + 8, W - w / 2 - 8);
      const by = clamp(p.y, topSafe + h / 2, playTop - h / 2);
      if (by + h / 2 + 8 > grassTop) continue;

      ctx.globalAlpha = locked ? 0.9 : 1;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.45)';
      ctx.shadowBlur = 7;
      ctx.shadowOffsetY = 2;
      roundRect(ctx, bx - w / 2, by - h / 2, w, h, 15);
      ctx.fillStyle = 'rgba(12,20,36,.96)';
      ctx.fill();
      ctx.restore();
      roundRect(ctx, bx - w / 2, by - h / 2, w, h, 15);
      ctx.strokeStyle = locked ? '#8fa4c8' : accent;
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = locked ? '#cdd9ef' : accent;
      ctx.font = '900 12px -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.fillText(title, bx, by - 9);

      ctx.fillStyle = locked ? '#e8effb' : '#f7faff';
      ctx.font = '800 14px -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.fillText(sub, bx, by + 10);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawCrown(ctx, x, y, s) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.beginPath();
    ctx.moveTo(-11, 5);
    ctx.lineTo(-13, -5);
    ctx.lineTo(-6, -1);
    ctx.lineTo(0, -9);
    ctx.lineTo(6, -1);
    ctx.lineTo(13, -5);
    ctx.lineTo(11, 5);
    ctx.closePath();
    ctx.fillStyle = '#ffd257';
    ctx.fill();
    ctx.strokeStyle = '#7a4d00';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function markerPalette(state) {
    if (state === 'done') {
      return { top: '#8bea9c', bottom: '#3cae56', border: '#0e3a1b', ink: '#0b2f14' };
    }
    if (state === 'open') {
      return { top: '#ffe9a1', bottom: '#ffc12e', border: '#7a4d00', ink: '#3a2a00' };
    }
    return { top: '#4b5c80', bottom: '#283450', border: '#0f1729', ink: '#9fb0ce' };
  }

  /* Круг-основа маркера рисуется один раз в спрайт (без градиентов каждый кадр). */
  function markerBaseSprite(state, r) {
    const key = state + '|' + r;
    if (M.markerSprites.has(key)) return M.markerSprites.get(key);
    if (typeof document === 'undefined' || !document.createElement) return null;
    try {
      const pal = markerPalette(state);
      const pad = 8, sc = 2;
      const size = Math.ceil((r * 2 + pad * 2) * sc);
      const cv = document.createElement('canvas');
      cv.width = size;
      cv.height = size;
      const c = cv.getContext('2d');
      if (!c) return null;
      c.setTransform(sc, 0, 0, sc, 0, 0);
      c.translate(pad + r, pad + r);

      c.beginPath();
      c.ellipse(0, r * 0.92, r * 0.92, r * 0.36, 0, 0, TAU);
      c.fillStyle = 'rgba(12,20,36,.24)';
      c.fill();

      const g = c.createLinearGradient(0, -r, 0, r);
      g.addColorStop(0, pal.top);
      g.addColorStop(1, pal.bottom);
      c.beginPath();
      c.arc(0, 0, r, 0, TAU);
      c.fillStyle = g;
      c.fill();
      c.strokeStyle = pal.border;
      c.lineWidth = Math.max(2.5, r * 0.12);
      c.stroke();

      c.beginPath();
      c.ellipse(0, -r * 0.4, r * 0.6, r * 0.3, 0, 0, TAU);
      c.fillStyle = 'rgba(255,255,255,.3)';
      c.fill();

      const sp = { cv: cv, size: size, sc: sc, pad: pad };
      M.markerSprites.set(key, sp);
      return sp;
    } catch (e) {
      return null;
    }
  }

  function drawMarker(ctx, id, sx, sy, r, state, stars, isNext, t, opts) {
    opts = opts || {};
    if (isNext) {
      const k = (Math.sin(t * 3.1) + 1) / 2;
      ctx.beginPath();
      ctx.arc(sx, sy, r + 8 + k * 7, 0, TAU);
      ctx.strokeStyle = 'rgba(255,216,110,' + (0.6 - 0.3 * k).toFixed(2) + ')';
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    if (opts.isBoss) {
      ctx.beginPath();
      ctx.arc(sx, sy, r + 4, 0, TAU);
      ctx.strokeStyle = 'rgba(255,209,87,.85)';
      ctx.lineWidth = 3;
      ctx.stroke();
      drawCrown(ctx, sx, sy - r - 13, 0.9);
    }

    const pal = markerPalette(state);
    const base = markerBaseSprite(state, r);
    if (base && typeof ctx.drawImage === 'function') {
      ctx.drawImage(base.cv, sx - r - base.pad, sy - r - base.pad,
        base.size / base.sc, base.size / base.sc);
    } else {
      /* Fallback без canvas-спрайта (тесты/урезанное окружение). */
      ctx.beginPath();
      ctx.ellipse(sx, sy + r * 0.92, r * 0.92, r * 0.36, 0, 0, TAU);
      ctx.fillStyle = 'rgba(12,20,36,.24)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, TAU);
      ctx.fillStyle = pal.bottom;
      ctx.fill();
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = Math.max(2.5, r * 0.12);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(sx, sy - r * 0.4, r * 0.6, r * 0.3, 0, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,.3)';
      ctx.fill();
    }
    const ink = pal.ink;

    ctx.fillStyle = ink;
    ctx.font = '900 ' + Math.round(r * (id > 99 ? 0.68 : 0.84)) + 'px -apple-system, Segoe UI, Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(id), sx, sy + 0.5);

    /* звёзды — крупнее и контрастнее */
    const sr = Math.max(7, r * 0.34);
    const gap = sr * 2.35;
    for (let i = 0; i < 3; i++) {
      starPath(ctx, sx + (i - 1) * gap, sy + r + sr + 5, sr);
      ctx.fillStyle = i < stars ? '#ffd257' : 'rgba(11,20,36,.72)';
      ctx.fill();
      ctx.strokeStyle = i < stars ? '#8a6512' : 'rgba(0,0,0,.55)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    if (state === 'locked') {
      /* Замок вынесен за окружность, чтобы не наезжать на цифру. */
      const bx = sx + r * 0.98, by = sy - r * 0.98, br = Math.max(8, r * 0.36);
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

      if (opts.lockShort) {
        const ty = sy + r + sr * 2 + 14;
        ctx.font = '900 11px -apple-system, Segoe UI, Roboto, sans-serif';
        const tw = ctx.measureText(opts.lockShort).width;
        roundRect(ctx, sx - tw / 2 - 7, ty - 10, tw + 14, 20, 10);
        ctx.fillStyle = 'rgba(12,19,35,.95)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(190,206,235,.8)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#f3f8ff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(opts.lockShort, sx, ty + 0.5);
      }
    }
  }

  function drawMarkers(ctx, t) {
    const W = viewW(), H = viewH();
    const prog = M.progress || refreshProgress();
    const rBase = clamp(W / 25, 22, 28);
    const nextId = prog.nextId;
    const slots = M.markerSlots;
    for (let i = 0; i < slots.length; i++) slots[i].visible = false;

    for (const is of mapData().isles) {
      const bob = Math.sin(t * 0.75 + is.i * 1.3) * 4;
      for (const d of is.levels) {
        const p = project(d.x, d.y + bob);
        if (p.x < -rBase - 30 || p.x > W + rBase + 30 || p.y < -rBase - 44 || p.y > H + rBase + 46) continue;
        const slot = slots[d.id - 1];
        if (!slot) continue;
        const stars = prog.stars[d.id] | 0;
        const can = prog.can[d.id] || { ok: false };
        const state = stars > 0 ? 'done' : (can.ok ? 'open' : 'locked');
        const isNext = d.id === nextId;
        let lockShort = '';
        if (state === 'locked') {
          if (can.code === 'th') lockShort = 'Цит. ' + Pve.requiredTH(d.id);
          else if (can.code === 'prev') lockShort = 'Ур. ' + (d.id - 1);
          else lockShort = 'Закрыт';
        }
        slot.x = p.x;
        slot.y = p.y;
        slot.r = rBase;
        slot.visible = true;
        drawMarker(ctx, d.id, p.x, p.y, rBase, state, stars, isNext, t, {
          isBoss: Pve.isBoss(d.id),
          lockShort: lockShort
        });
      }
    }
  }

  function renderMap(ctx, t) {
    drawSky(ctx, t);

    ctx.save();
    ctx.translate(viewW() / 2, viewH() / 2);
    ctx.scale(M.cam.z, M.cam.z);
    ctx.translate(-M.cam.x, -M.cam.y);
    const bounds = viewBounds(40);
    drawDecor(ctx, t, bounds);
    drawPaths(ctx, bounds);
    const isles = mapData().isles;
    for (let i = 0; i < isles.length; i++) {
      const is = isles[i];
      if (is.cx + ISLE_RX + 30 < bounds.minX || is.cx - ISLE_RX - 30 > bounds.maxX) continue;
      if (is.cy + CONE + 160 < bounds.minY || is.cy - ISLE_RY - 160 > bounds.maxY) continue;
      drawIslandSprite(ctx, is, t, bounds);
    }
    ctx.restore();

    drawRegionBadges(ctx);
    drawMarkers(ctx, t);
  }

  function ensureFrameBuffer(W, H, dpr) {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const pw = Math.max(1, Math.round(W * dpr));
    const ph = Math.max(1, Math.round(H * dpr));
    if (!M.frameCanvas) {
      M.frameCanvas = document.createElement('canvas');
      M.frameCtx = M.frameCanvas.getContext('2d');
    }
    if (!M.frameCtx) return null;
    if (M.frameW !== pw || M.frameH !== ph || M.frameDpr !== dpr) {
      M.frameCanvas.width = pw;
      M.frameCanvas.height = ph;
      M.frameW = pw;
      M.frameH = ph;
      M.frameDpr = dpr;
      M.lastRenderTs = 0;
    }
    return M.frameCtx;
  }

  /* Карта идёт максимум на 30 fps: полный рендер в offscreen-буфер,
     между кадрами — быстрый блит готового кадра. */
  function drawOverlays(ctx, ts, W, H) {
    if (!Sky.HolidayFX) return;
    const nowMs = ts || M.t * 1000;
    if (typeof Sky.HolidayFX.drawSnow === 'function') {
      try { Sky.HolidayFX.drawSnow(ctx, 'campaign', nowMs, W, H); } catch (e) { /* ignore */ }
    }
    if (typeof Sky.HolidayFX.drawFx === 'function') {
      try { Sky.HolidayFX.drawFx(ctx, 'campaign', nowMs, W, H); } catch (e) { /* ignore */ }
    }
  }

  function draw(ctx, now) {
    const W = viewW(), H = viewH();
    const ts = typeof now === 'number' ? now : 0;
    const dpr = Math.max(1, Math.min(2, (Sky.Iso && Sky.Iso.dpr) || (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
    if (ts && M.lastRenderTs && (ts - M.lastRenderTs) < 30 && M.frameCtx) {
      try { ctx.drawImage(M.frameCanvas, 0, 0, W, H); drawOverlays(ctx, ts, W, H); return; } catch (e) { /* fallback ниже */ }
    }
    try {
      const off = ensureFrameBuffer(W, H, dpr);
      if (off && typeof ctx.drawImage === 'function') {
        off.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderMap(off, M.t);
        M.lastRenderTs = ts;
        ctx.drawImage(M.frameCanvas, 0, 0, W, H);
        drawOverlays(ctx, ts, W, H);
        return;
      }
    } catch (e) {
      M.frameCtx = null;
      M.skyGrad = null;
    }
    renderMap(ctx, M.t);
    M.lastRenderTs = ts;
    drawOverlays(ctx, ts, W, H);
  }

  /* ---------- ввод ---------- */
  function hitTest(x, y) {
    let best = null;
    let bestD = 1e9;
    for (let i = 0; i < M.markerSlots.length; i++) {
      const m = M.markerSlots[i];
      if (!m.visible) continue;
      const d = Math.hypot(x - m.x, y - m.y);
      const rr = Math.max(30, m.r + 12);
      if (d <= rr && d < bestD) { bestD = d; best = m; }
    }
    return best;
  }

  function onPointer(ev) {
    if (!M.entered) return;
    // Пока на карте два пальца, камерой управляет pinch-жест.
    if (M.pinchPointers && M.pinchPointers.size >= 2) return;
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
      M.userMoved = true;
      M.cam.x -= dx / M.cam.z;
      M.cam.y -= dy / M.cam.z;
      M.lastRenderTs = 0;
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
      M.userMoved = false;
      M.lastRenderTs = 0;
      M.skyGrad = null;
      initDecor();
      mapData();
      clearMarkers();
      refreshProgress();

      const p = Pve.state();
      const st = Pve.nextStatus();
      let focusId = params.level || st.id || p.current || Pve.nextLevel() || 1;
      if (params.region) focusId = (clamp(Math.round(params.region) || 1, 1, 10) - 1) * 5 + 1;

      M.cam.z = defaultZoom();
      focusOnLevel(focusId);
      M.lastW = viewW();
      M.lastH = viewH();

      hideChrome();
      buildDom();
      this.syncDom();

      if (M.offChanged) M.offChanged();
      M.offChanged = Sky.Bus.on('game:changed', function () {
        scene.syncDom();
      });

      if (M.offWheel) M.offWheel();
      M.offWheel = attachWheel();
      if (M.offPinch) M.offPinch();
      M.offPinch = attachPinch();

      const preId = (st.id || p.current || 1) + 1;
      if (preId >= 1 && preId <= 50) Pve.pregen(preId);

      if (!p.seenMap) {
        const pp = Pve._ensure();
        if (pp) pp.seenMap = true;
        if (Sky.State && Sky.State.scheduleSave) Sky.State.scheduleSave();
        if (M.toastTimer) clearTimeout(M.toastTimer);
        M.toastTimer = setTimeout(function () {
          M.toastTimer = 0;
          if (Sky.Scenes.currentName !== 'campaign') return;
          toast('Проведи по карте — ищи новые уровни', 'good', 'i-move');
        }, 650);
      }
    },

    exit() {
      M.entered = false;
      M.drag = null;
      clearMarkers();
      if (M.toastTimer) { clearTimeout(M.toastTimer); M.toastTimer = 0; }
      if (M.offChanged) { M.offChanged(); M.offChanged = null; }
      if (M.offWheel) { M.offWheel(); M.offWheel = null; }
      if (M.offPinch) { M.offPinch(); M.offPinch = null; }
      pinchPointersClear();
      M.lastRenderTs = 0;
      restoreChrome();
    },

    syncDom: syncDom,

    /* Для отладки/автотестов: экранные координаты видимых точек. */
    markers() {
      const out = [];
      for (let i = 0; i < M.markerSlots.length; i++) {
        const m = M.markerSlots[i];
        if (m && m.visible) out.push({ id: m.id, x: m.x, y: m.y, r: m.r });
      }
      return out;
    },

    update(dt) {
      M.t += dt || 0;
      const W = viewW(), H = viewH();
      if (Sky.HolidayFX && typeof Sky.HolidayFX.update === 'function') {
        try { Sky.HolidayFX.update('campaign', dt || 0, M.t * 1000, W, H); } catch (e) { /* ignore */ }
      }
      if (W !== M.lastW || H !== M.lastH) {
        M.lastW = W;
        M.lastH = H;
        // после ручного панорамирования камеру не сбрасываем на focus
        if (!M.userMoved) {
          const dflt = defaultZoom();
          if (M.cam.z > dflt * 1.12 || M.cam.z < dflt * 0.88) M.cam.z = dflt;
          M.cam.z = clamp(M.cam.z, 0.62, maxZoom());
          if (M.focusId) focusOnLevel(M.focusId);
          else clampCam();
        } else {
          M.cam.z = clamp(M.cam.z, 0.62, maxZoom());
          clampCam();
        }
        M.lastRenderTs = 0;
      }
    },

    draw(ctx, now) { draw(ctx, now); },
    onPointer(ev) { onPointer(ev); },

    focusLevel(id) {
      const n = validId(id) || 1;
      focusOnLevel(n);
      return n;
    },

    openRegions: openRegionsModal,
    openSummary: openCampaignSummary
  };

  Sky.CampaignScene = scene;
  Sky.Pve.openLevel = openLevel;
  Sky.Pve.openRegions = openRegionsModal;
  Sky.Pve.openSummary = openCampaignSummary;
  Sky.Scenes.register('campaign', scene);
})();
