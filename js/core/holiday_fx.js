/* SkyNew — зимняя атмосфера события «Зимний караван / Снежные маяки» (ny2026).
 *
 * Только Canvas 2D/CSS, без внешних ассетов, библиотек и таймеров:
 *  - снег на канвасе сцены (пул частиц, одна предрендеренная снежинка);
 *  - ёлка/гирлянда/снежные шапки на процедурном декоре (не здания и не
 *    клетки сетки, состояние игры не меняется);
 *  - короткие салюты 31.12 после 20:00 МСК / 1 января и 14.01 после 20:00 МСК
 *    (один раз в МСК-день, пул частиц, заранее заданные цвета);
 *  - отклик на Sky.Events.onVisual(...) — конфетти/искра на канвасе текущей
 *    сцены (под DOM-модалками, награды не начисляет);
 *  - лёгкий зимний акцент на лоадере (CSS-only, элементы создаются здесь).
 *
 * Всё анимированное гейтится Sky.Events.isVisualActive() (fail-closed:
 * killed/disabled/ended -> 0), Sky.Quality.allows('snow'/'particles'/'decor'),
 * reducedMotion() и document.hidden. Сцена сама зовёт update/draw, поэтому
 * при скрытой вкладке или смене сцены анимация останавливается без таймеров.
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const Sky = root.Sky;

  const MSK_OFFSET_MS = 3 * 3600 * 1000;
  const SNOW_MAX = 60;
  const FW_MAX = 80;
  const FW_PER_SHELL = 24;
  const FW_DURATION = 2.5;
  const CONFETTI_MAX = 48;
  const LS_FW_PREFIX = 'skyname_event_ny26_fw_v1:';
  const LOADER_ID = 'sky-ny-loader-deco';
  const TAU = Math.PI * 2;

  const WINTER_START = Date.parse('2026-12-18T00:00:00+03:00');
  const WINTER_END = Date.parse('2027-01-14T23:59:59.999+03:00');

  const FW_COLORS = ['#ffd257', '#ff6b8a', '#7fd8ff', '#b48cff', '#8dff9e', '#ffb347'];
  const FW_HIGHLIGHT = '#fff6d0';
  const GARLAND_COLORS = ['#ffd257', '#ff6b8a', '#7fd8ff', '#8dff9e', '#b48cff'];
  const CONFETTI_DEFAULT = ['#ffd257', '#7fd8ff', '#ff8fa3', '#b48cff', '#8dff9e', '#ffffff'];

  /* ================= утилиты ================= */

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function nowMs() {
    try {
      if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
        return performance.now();
      }
    } catch (e) { /* ignore */ }
    return Date.now();
  }

  /* ================= календарь (МСК = UTC+3, без перевода часов) ================= */

  function mskParts(ms) {
    const d = new Date(Number(ms) + MSK_OFFSET_MS);
    return {
      y: d.getUTCFullYear(),
      mo: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      h: d.getUTCHours(),
      mi: d.getUTCMinutes(),
      s: d.getUTCSeconds(),
      ms: d.getUTCMilliseconds()
    };
  }
  function mskDayKey(ms) {
    const n = Number(ms);
    if (!isFinite(n)) return '';
    try { return new Date(n + MSK_OFFSET_MS).toISOString().slice(0, 10); } catch (e) { return ''; }
  }

  /* Салют: 31.12.2026 20:00 МСК — до конца 01.01.2027 МСК ('ny'),
   * 14.01.2027 20:00–23:59:59.999 МСК ('farewell'). Вне этих окон — null. */
  function fireworksKindAt(ms) {
    const n = Number(ms);
    if (!isFinite(n)) return null;
    const p = mskParts(n);
    const tod = ((p.h * 60 + p.mi) * 60 + p.s) * 1000 + p.ms;
    if (p.y === 2026 && p.mo === 12 && p.day === 31 && tod >= 20 * 3600 * 1000) return 'ny';
    if (p.y === 2027 && p.mo === 1 && p.day === 1) return 'ny';
    if (p.y === 2027 && p.mo === 1 && p.day === 14 && tod >= 20 * 3600 * 1000) return 'farewell';
    return null;
  }
  function isWinterWindow(ms) {
    const n = Number(ms);
    return isFinite(n) && n >= WINTER_START && n <= WINTER_END;
  }
  /* Приветствие «С Новым годом!» — только 31.12 и 01.01 по МСК. */
  function isNewYearGreeting(ms) {
    const n = Number(ms);
    if (!isFinite(n)) return false;
    const p = mskParts(n);
    return (p.y === 2026 && p.mo === 12 && p.day === 31) ||
      (p.y === 2027 && p.mo === 1 && p.day === 1);
  }

  /* ================= гейтинг ================= */

  function eventActive() {
    try {
      const E = Sky.Events;
      return !!(E && typeof E.isVisualActive === 'function' && E.isVisualActive());
    } catch (e) { return false; }
  }
  function reducedNow() {
    try {
      if (Sky.Quality && typeof Sky.Quality.reducedMotion === 'function') {
        return !!Sky.Quality.reducedMotion();
      }
    } catch (e) { /* ignore */ }
    return false;
  }
  function hiddenNow() {
    try {
      if (Sky.Quality && typeof Sky.Quality.hidden === 'function' && Sky.Quality.hidden()) return true;
    } catch (e) { /* ignore */ }
    try {
      if (typeof document !== 'undefined' && document && document.hidden) return true;
    } catch (e) { /* ignore */ }
    return false;
  }
  function qAllows(kind) {
    try {
      if (Sky.Quality && typeof Sky.Quality.allows === 'function') return !!Sky.Quality.allows(kind);
    } catch (e) { /* ignore */ }
    return true;
  }
  function qLevel() {
    try {
      if (Sky.Quality && typeof Sky.Quality.level === 'function') return Sky.Quality.level();
    } catch (e) { /* ignore */ }
    return 'high';
  }
  function qSetting() {
    try {
      if (Sky.Quality && typeof Sky.Quality.setting === 'function') return Sky.Quality.setting();
    } catch (e) { /* ignore */ }
    return 'auto';
  }

  function animAllowed() {
    if (!eventActive() || hiddenNow() || reducedNow()) return false;
    if (!qAllows('snow') || !qAllows('particles')) return false;
    if (qLevel() === 'low') return false;
    return true;
  }
  /* Декор: в reduced-motion показываем статичные ёлку/гирлянду/шапки (без
     мерцания), в low — ничего. При обычном режиме — по Quality.allows('decor'). */
  function decorAllowed() {
    if (!eventActive() || hiddenNow()) return false;
    if (qLevel() === 'low') return false;
    if (reducedNow()) return true;
    return qAllows('decor');
  }

  function skyNow() {
    try {
      const E = Sky.Events;
      if (E && typeof E.state === 'function') {
        const st = E.state();
        if (st && typeof st.now === 'number' && isFinite(st.now)) return st.now;
      }
    } catch (e) { /* ignore */ }
    return Date.now();
  }

  /* ================= пулы ================= */

  const state = {
    rng: 20261220,
    scene: null,
    snow: [],
    snowScene: null,
    snowActive: 0,
    fw: {
      active: false, t: 0, dur: FW_DURATION, kind: '', shells: [], parts: []
    },
    confetti: {
      parts: [], rings: [], pending: []
    },
    fired: Object.create(null),
    clockMs: 0
  };
  for (let i = 0; i < SNOW_MAX; i++) {
    state.snow.push({
      active: false, x: 0, y: 0, r: 2, vy: 40, vx: 10, amp: 12,
      phase: 0, speed: 1, alpha: 0.65
    });
  }
  for (let i = 0; i < FW_MAX; i++) {
    state.fw.parts.push({
      active: false, x: 0, y: 0, vx: 0, vy: 0, t: 0, life: 1,
      size: 2, color: FW_COLORS[0], grav: 60, drag: 0.985
    });
  }
  for (let i = 0; i < CONFETTI_MAX; i++) {
    state.confetti.parts.push({
      active: false, x: 0, y: 0, vx: 0, vy: 0, rot: 0, vr: 0,
      size: 4, color: '#ffffff', shape: 'rect', t: 0, life: 1, grav: 0, drag: 0.99
    });
  }
  for (let i = 0; i < 2; i++) {
    state.confetti.rings.push({ active: false, t: 0, life: 0.45, x: 0, y: 0, color: '#ffd257' });
  }

  function nextRand() {
    state.rng = (state.rng * 1664525 + 1013904223) >>> 0;
    return state.rng / 4294967296;
  }
  function seedRng(v) { state.rng = ((v >>> 0) || 1) >>> 0; }

  /* ================= спрайты (один раз, без градиентов в кадре) ================= */

  let sprites = null;
  const sparkCache = Object.create(null);

  function makeCanvas(w, h) {
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
    try {
      const cv = document.createElement('canvas');
      if (!cv) return null;
      cv.width = w; cv.height = h;
      return cv;
    } catch (e) { return null; }
  }

  function sparkSprite(color) {
    const cv = makeCanvas(24, 24);
    if (!cv) return null;
    try {
      const c = cv.getContext('2d');
      if (!c) return null;
      const g = c.createRadialGradient(12, 12, 0.5, 12, 12, 11);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.28, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(12, 12, 11, 0, TAU);
      c.fill();
    } catch (e) { return null; }
    return cv;
  }

  function ensureSprites() {
    if (sprites) return sprites;
    sprites = { snow: null };
    const cv = makeCanvas(32, 32);
    if (cv) {
      try {
        const c = cv.getContext('2d');
        if (c) {
          const g = c.createRadialGradient(16, 16, 1, 16, 16, 15);
          g.addColorStop(0, 'rgba(255,255,255,0.98)');
          g.addColorStop(0.42, 'rgba(240,248,255,0.78)');
          g.addColorStop(1, 'rgba(230,245,255,0)');
          c.fillStyle = g;
          c.beginPath();
          c.arc(16, 16, 15, 0, TAU);
          c.fill();
          c.strokeStyle = 'rgba(255,255,255,0.85)';
          c.lineWidth = 1.4;
          c.lineCap = 'round';
          for (let i = 0; i < 3; i++) {
            const a = (i / 3) * Math.PI;
            c.beginPath();
            c.moveTo(16 - Math.cos(a) * 10, 16 - Math.sin(a) * 10);
            c.lineTo(16 + Math.cos(a) * 10, 16 + Math.sin(a) * 10);
            c.stroke();
          }
          sprites.snow = cv;
        }
      } catch (e) { sprites.snow = null; }
    }
    return sprites;
  }

  function getSparkSprite(color) {
    if (Object.prototype.hasOwnProperty.call(sparkCache, color)) return sparkCache[color];
    const cv = sparkSprite(color);
    sparkCache[color] = cv;
    return cv;
  }

  /* ================= снег ================= */

  function snowCount(scene) {
    if (!animAllowed()) return 0;
    const setting = qSetting();
    const battle = scene === 'battle';
    if (setting === 'high') return battle ? 8 : 48;
    if (setting === 'low') return 0;
    return battle ? 6 : 30; // auto на сильном устройстве
  }

  function initSnowParticle(p, W, H, spread) {
    p.active = true;
    p.x = nextRand() * W;
    p.y = spread ? nextRand() * H : (-10 - nextRand() * 30);
    p.r = 1.2 + nextRand() * 2.1;
    p.vy = 28 + nextRand() * 46;
    p.vx = 6 + nextRand() * 14;
    p.amp = 8 + nextRand() * 18;
    p.phase = nextRand() * TAU;
    p.speed = 0.8 + nextRand() * 1.4;
    p.alpha = 0.35 + nextRand() * 0.5;
  }

  function deactivateSnow() {
    for (let i = 0; i < SNOW_MAX; i++) state.snow[i].active = false;
    state.snowActive = 0;
    state.snowScene = null;
  }

  function updateSnow(scene, dt, W, H) {
    const want = snowCount(scene);
    if (!want) { deactivateSnow(); return; }
    if (state.snowScene !== scene) {
      deactivateSnow();
      state.snowScene = scene;
      seedRng(scene === 'battle' ? 4242 : (scene === 'campaign' ? 2424 : 777));
    }
    const step = clamp(dt || 0, 0, 0.05);
    let changed = false;
    for (let i = 0; i < want; i++) {
      const p = state.snow[i];
      if (!p.active) { initSnowParticle(p, W, H, true); changed = true; }
      if (step > 0) {
        p.phase += step * p.speed;
        p.x += (p.vx + Math.sin(p.phase) * p.amp) * step;
        p.y += p.vy * step;
        if (p.y > H + 10) {
          p.y = -10 - nextRand() * 24;
          p.x = nextRand() * (W + 40) - 20;
        }
        if (p.x < -28) p.x += W + 56;
        else if (p.x > W + 28) p.x -= W + 56;
      }
    }
    for (let i = want; i < SNOW_MAX; i++) {
      if (state.snow[i].active) { state.snow[i].active = false; changed = true; }
    }
    state.snowActive = want;
    void changed;
  }

  function drawSnow(ctx, scene, now, W, H) {
    if (!ctx || !animAllowed()) return;
    if (state.snowScene !== scene || state.snowActive <= 0) return;
    if (state.scene && state.scene !== scene) return;
    const sp = ensureSprites();
    const hasSprite = !!(sp && sp.snow && typeof ctx.drawImage === 'function');
    ctx.save();
    for (let i = 0; i < state.snowActive; i++) {
      const p = state.snow[i];
      if (!p.active) continue;
      if (p.x < -12 || p.x > (Number(W) || 800) + 12 || p.y < -12 || p.y > (Number(H) || 600) + 12) continue;
      ctx.globalAlpha = p.alpha;
      const d = p.r * 2;
      if (hasSprite) {
        ctx.drawImage(sp.snow, p.x - p.r, p.y - p.r, d, d);
      } else if (typeof ctx.beginPath === 'function') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /* ================= салюты ================= */

  function lsGet(key) {
    try {
      const ls = root.localStorage;
      return ls && typeof ls.getItem === 'function' ? ls.getItem(key) : null;
    } catch (e) { return null; }
  }
  function lsSet(key, val) {
    try {
      const ls = root.localStorage;
      if (ls && typeof ls.setItem === 'function') ls.setItem(key, val);
    } catch (e) { /* ignore */ }
  }

  function firedKey(kind, ms) { return kind + ':' + mskDayKey(ms); }
  function hasFired(kind, ms) {
    const id = firedKey(kind, ms);
    if (state.fired[id]) return true;
    return lsGet(LS_FW_PREFIX + id) === '1';
  }
  function markFired(kind, ms) {
    const id = firedKey(kind, ms);
    state.fired[id] = true;
    lsSet(LS_FW_PREFIX + id, '1');
  }

  function modalBlocking() {
    try {
      if (typeof document === 'undefined' || !document) return false;
      if (document.body && document.body.classList &&
          typeof document.body.classList.contains === 'function' &&
          document.body.classList.contains('sky-panel-open')) return true;
      if (typeof document.querySelector === 'function' && document.querySelector('#modal-root .modal-bg')) return true;
    } catch (e) { /* ignore */ }
    return false;
  }

  function startFireworks(kind) {
    const fw = state.fw;
    if (fw.active) return false;
    const shells = kind === 'farewell'
      ? [
        { nx: 0.22, ny: 0.30, delay: 0.00, color: '#b48cff' },
        { nx: 0.78, ny: 0.28, delay: 0.45, color: '#ffd257' },
        { nx: 0.50, ny: 0.20, delay: 0.90, color: '#8dff9e' }
      ]
      : [
        { nx: 0.26, ny: 0.30, delay: 0.00, color: '#ffd257' },
        { nx: 0.74, ny: 0.26, delay: 0.45, color: '#7fd8ff' },
        { nx: 0.50, ny: 0.22, delay: 0.90, color: '#ff6b8a' }
      ];
    seedRng(kind === 'farewell' ? 20270114 : 20261231);
    fw.active = true;
    fw.t = 0;
    fw.dur = FW_DURATION;
    fw.kind = kind;
    fw.shells = shells.map(function (s) {
      return {
        nx: s.nx, ny: s.ny, delay: s.delay, color: s.color,
        spawned: false, seed: (nextRand() * 0x7fffffff) | 0
      };
    });
    for (let i = 0; i < FW_MAX; i++) fw.parts[i].active = false;
    return true;
  }

  function spawnFwShell(sh, W, H) {
    let s = (sh.seed >>> 0) || 1;
    const rnd = function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const cx = W * sh.nx;
    const cy = H * sh.ny;
    const baseAng = rnd() * TAU;
    let made = 0;
    for (let i = 0; i < FW_MAX && made < FW_PER_SHELL; i++) {
      const p = state.fw.parts[i];
      if (p.active) continue;
      const ang = baseAng + (made / FW_PER_SHELL) * TAU + (rnd() - 0.5) * 0.14;
      const sp = 80 + rnd() * 130;
      p.active = true;
      p.x = cx; p.y = cy;
      p.vx = Math.cos(ang) * sp;
      p.vy = Math.sin(ang) * sp - 12;
      p.t = 0;
      p.life = 1.05 + rnd() * 0.45;
      p.size = 2.4 + rnd() * 1.9;
      p.color = made % 5 === 4 ? FW_HIGHLIGHT : sh.color;
      p.grav = 52 + rnd() * 22;
      p.drag = 0.985;
      made++;
    }
  }

  function anyFwActive() {
    const parts = state.fw.parts;
    for (let i = 0; i < FW_MAX; i++) if (parts[i].active) return true;
    return false;
  }

  function updateFireworks(dt, W, H) {
    const fw = state.fw;
    if (!fw.active) return;
    fw.t += dt;
    for (let i = 0; i < fw.shells.length; i++) {
      const sh = fw.shells[i];
      if (!sh.spawned && fw.t >= sh.delay) {
        sh.spawned = true;
        spawnFwShell(sh, W, H);
      }
    }
    for (let i = 0; i < FW_MAX; i++) {
      const p = fw.parts[i];
      if (!p.active) continue;
      p.t += dt;
      if (p.t >= p.life) { p.active = false; continue; }
      const damp = Math.pow(p.drag, dt * 60);
      p.vx *= damp;
      p.vy = p.vy * damp + p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    if (fw.t >= fw.dur && (fw.t >= 1.6 || !anyFwActive())) {
      for (let i = 0; i < FW_MAX; i++) fw.parts[i].active = false;
      fw.active = false;
    }
  }

  function drawFireworks(ctx) {
    const fw = state.fw;
    if (!fw.active) return;
    ctx.save();
    for (let i = 0; i < FW_MAX; i++) {
      const p = fw.parts[i];
      if (!p.active) continue;
      const k = clamp(1 - p.t / p.life, 0, 1);
      ctx.globalAlpha = k * (0.55 + 0.45 * k);
      const sz = p.size * 2.6 * (0.55 + 0.65 * k);
      const spr = getSparkSprite(p.color);
      if (spr && typeof ctx.drawImage === 'function') {
        ctx.drawImage(spr, p.x - sz / 2, p.y - sz / 2, sz, sz);
      } else if (typeof ctx.beginPath === 'function') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * k + 0.4, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function maybeTriggerFireworks(scene, now, W, H) {
    if (scene !== 'village' && scene !== 'campaign') return;
    if (state.fw.active) return;
    const cal = skyNow();
    const kind = fireworksKindAt(cal);
    if (!kind) return;
    if (hasFired(kind, cal)) return;
    if (modalBlocking()) return;
    if (startFireworks(kind)) markFired(kind, cal);
    void W; void H; void now;
  }

  /* ================= отклик на onVisual ================= */

  const VISUAL_SPECS = {
    doorOpen: { count: 28, palette: ['#ffd257', '#7fd8ff', '#ff6b8a', '#ffffff'], shape: 'mix' },
    trackClaim: { count: 32, palette: ['#ffd257', '#ffb347', '#7fd8ff', '#ffffff'], shape: 'mix' },
    snowflake: { count: 18, palette: ['#bfeaff', '#ffffff', '#7fd8ff', '#e8fbff'], shape: 'dot' },
    snowComplete: { count: 42, palette: ['#ffd257', '#7fd8ff', '#ffffff', '#b48cff'], shape: 'mix' },
    yearbook: { count: 32, palette: ['#ffd257', '#ffffff', '#ffb347', '#b48cff'], shape: 'mix' }
  };

  function spawnBurst(spec, W, H) {
    const parts = state.confetti.parts;
    seedRng((W * 31 + H * 17 + spec.count * 7 + state.clockMs) | 0);
    const nx = 0.5;
    const ny = spec.shape === 'dot' ? 0.34 : 0.32;
    const cx = W * nx;
    const cy = H * ny;
    let made = 0;
    for (let i = 0; i < CONFETTI_MAX && made < spec.count; i++) {
      const p = parts[i];
      if (p.active) continue;
      const ang = nextRand() * TAU;
      const sp = (spec.shape === 'dot' ? 40 : 90) + nextRand() * (spec.shape === 'dot' ? 110 : 260);
      const scale = clamp(Math.min(W, H) / 600, 0.65, 1.35);
      p.active = true;
      p.x = cx + (nextRand() - 0.5) * 18;
      p.y = cy + (nextRand() - 0.5) * 12;
      p.vx = Math.cos(ang) * sp * scale;
      p.vy = Math.sin(ang) * sp * scale - (spec.shape === 'dot' ? 30 : 70) * scale;
      p.rot = nextRand() * TAU;
      p.vr = (nextRand() - 0.5) * 10;
      p.size = 3.2 + nextRand() * 3.4;
      p.color = spec.palette[made % spec.palette.length] || CONFETTI_DEFAULT[0];
      p.shape = spec.shape === 'dot' ? 'dot' : (made % 3 === 0 ? 'dot' : 'rect');
      p.t = 0;
      p.life = 0.85 + nextRand() * 0.45;
      p.grav = (spec.shape === 'dot' ? 80 : 520) * scale;
      p.drag = spec.shape === 'dot' ? 0.95 : 0.975;
      made++;
    }
    for (let i = 0; i < state.confetti.rings.length; i++) {
      const r = state.confetti.rings[i];
      if (r.active) continue;
      r.active = true;
      r.t = 0;
      r.life = 0.42;
      r.x = cx;
      r.y = cy;
      r.color = spec.palette[0] || '#ffd257';
      break;
    }
  }

  function updateConfetti(dt, W, H) {
    const c = state.confetti;
    while (c.pending.length) {
      const spec = c.pending.shift();
      spawnBurst(spec, W, H);
    }
    const parts = c.parts;
    for (let i = 0; i < CONFETTI_MAX; i++) {
      const p = parts[i];
      if (!p.active) continue;
      p.t += dt;
      if (p.t >= p.life) { p.active = false; continue; }
      const damp = Math.pow(p.drag, dt * 60);
      p.vx *= damp;
      p.vy = p.vy * damp + p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (p.y > H + 60) p.active = false;
    }
    const rings = c.rings;
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      if (!r.active) continue;
      r.t += dt;
      if (r.t >= r.life) r.active = false;
    }
  }

  function drawConfetti(ctx) {
    const c = state.confetti;
    let any = false;
    for (let i = 0; i < c.rings.length; i++) if (c.rings[i].active) { any = true; break; }
    if (!any) {
      for (let i = 0; i < CONFETTI_MAX; i++) if (c.parts[i].active) { any = true; break; }
    }
    if (!any) return;
    ctx.save();
    for (let i = 0; i < c.rings.length; i++) {
      const r = c.rings[i];
      if (!r.active) continue;
      const k = clamp(r.t / r.life, 0, 1);
      ctx.globalAlpha = (1 - k) * 0.55;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(0.6, 3 * (1 - k));
      if (typeof ctx.arc === 'function') {
        ctx.beginPath();
        ctx.arc(r.x, r.y, 12 + k * 70, 0, TAU);
        ctx.stroke();
      }
    }
    const parts = c.parts;
    for (let i = 0; i < CONFETTI_MAX; i++) {
      const p = parts[i];
      if (!p.active) continue;
      const k = clamp(p.t / p.life, 0, 1);
      const a = 1 - k * k;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 'dot' || typeof ctx.fillRect !== 'function') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.55 * (0.6 + a * 0.4), 0, TAU);
        ctx.fill();
      } else {
        const squash = 0.45 + 0.55 * Math.abs(Math.cos(p.rot * 0.7));
        ctx.fillRect(-p.size * 0.5, -p.size * 0.75, p.size, p.size * 1.5 * squash);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  let visualBound = false;
  function bindVisual() {
    if (visualBound) return;
    const E = Sky.Events;
    if (!E || typeof E.onVisual !== 'function') return;
    visualBound = true;
    Object.keys(VISUAL_SPECS).forEach(function (name) {
      const spec = VISUAL_SPECS[name];
      try {
        E.onVisual(name, function () {
          if (name === 'doorOpen') {
            try {
              if (Sky.Audio && typeof Sky.Audio.winterChime === 'function') Sky.Audio.winterChime();
            } catch (e) { /* звук не должен ломать визуал */ }
          }
          if (!animAllowed()) return;
          if (state.confetti.pending.length >= 6) state.confetti.pending.shift();
          state.confetti.pending.push(spec);
        });
      } catch (e) { /* ignore */ }
    });
  }

  /* ================= ёлка / гирлянда / снежные шапки ================= */

  let treeSprite = null;
  let treeSpriteTried = false;

  const TREE_W = 140;
  const TREE_H = 186;
  const TREE_BASE_X = 70;
  const TREE_BASE_Y = 170;
  const TREE_TWINKLES = [
    { x: -26, y: -30, color: '#ffd257', phase: 0.0 },
    { x: 24, y: -66, color: '#7fd8ff', phase: 1.3 },
    { x: -16, y: -88, color: '#ff6b8a', phase: 2.4 },
    { x: 9, y: -122, color: '#ffd257', phase: 3.1 },
    { x: 0, y: -106, color: '#b48cff', phase: 4.2 },
    { x: 0, y: -136, color: '#8dff9e', phase: 5.0 }
  ];

  function drawTreeSprite() {
    const cv = makeCanvas(Math.ceil(TREE_W * 2), Math.ceil(TREE_H * 2));
    if (!cv) return null;
    try {
      const c = cv.getContext('2d');
      if (!c) return null;
      c.setTransform(2, 0, 0, 2, 0, 0);
      const bx = TREE_BASE_X, by = TREE_BASE_Y;
      // тень
      c.fillStyle = 'rgba(0,0,0,0.18)';
      c.beginPath();
      c.ellipse(bx, by, 34, 11, 0, 0, TAU);
      c.fill();
      // ствол
      c.fillStyle = '#6b4a2e';
      c.strokeStyle = '#3d2612';
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(bx - 7, by);
      c.lineTo(bx - 5, by - 36);
      c.lineTo(bx + 5, by - 36);
      c.lineTo(bx + 7, by);
      c.closePath();
      c.fill();
      c.stroke();
      // ярусы (снизу вверх), координаты относительно основания
      const tiers = [
        { apex: -68, bottom: -18, hw: 48 },
        { apex: -94, bottom: -44, hw: 38 },
        { apex: -120, bottom: -70, hw: 29 },
        { apex: -144, bottom: -94, hw: 19 }
      ];
      for (let i = 0; i < tiers.length; i++) {
        const t = tiers[i];
        c.beginPath();
        c.moveTo(bx, by + t.apex);
        c.lineTo(bx + t.hw, by + t.bottom);
        c.lineTo(bx - t.hw, by + t.bottom);
        c.closePath();
        c.fillStyle = i % 2 ? '#2f7d4f' : '#358a58';
        c.fill();
        c.strokeStyle = '#1e5136';
        c.lineWidth = 2.2;
        c.stroke();
        // блик справа
        c.beginPath();
        c.moveTo(bx, by + t.apex);
        c.lineTo(bx + t.hw * 0.72, by + t.bottom);
        c.lineTo(bx + 2, by + t.bottom);
        c.closePath();
        c.fillStyle = 'rgba(126,205,142,0.28)';
        c.fill();
        // снежная шапка по нижнему краю яруса
        c.fillStyle = '#eef7ff';
        c.beginPath();
        c.ellipse(bx - t.hw * 0.55, by + t.bottom - 4, t.hw * 0.3, 3.6, 0, 0, TAU);
        c.ellipse(bx + t.hw * 0.55, by + t.bottom - 4, t.hw * 0.3, 3.6, 0, 0, TAU);
        c.fill();
      }
      // игрушки
      const orn = [
        [-26, -30, '#ff6b8a'], [20, -34, '#7fd8ff'], [-6, -44, '#ffd257'],
        [-22, -62, '#8dff9e'], [24, -66, '#b48cff'], [2, -76, '#ff6b8a'],
        [-16, -88, '#7fd8ff'], [16, -96, '#ffd257'], [0, -106, '#b48cff'],
        [-8, -116, '#ffd257'], [9, -122, '#7fd8ff'], [0, -136, '#ff6b8a']
      ];
      for (let i = 0; i < orn.length; i++) {
        const o = orn[i];
        c.fillStyle = o[2];
        c.beginPath();
        c.arc(bx + o[0], by + o[1], 3.6, 0, TAU);
        c.fill();
        c.fillStyle = 'rgba(255,255,255,0.55)';
        c.beginPath();
        c.arc(bx + o[0] - 1.1, by + o[1] - 1.1, 1.1, 0, TAU);
        c.fill();
      }
      // звезда
      const sx = bx, sy = by - 157;
      c.fillStyle = '#ffd257';
      c.strokeStyle = '#8a6512';
      c.lineWidth = 1.8;
      c.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5;
        const rr = i % 2 ? 4.6 : 10;
        const px = sx + Math.cos(a) * rr;
        const py = sy + Math.sin(a) * rr;
        if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.closePath();
      c.fill();
      c.stroke();
      c.fillStyle = '#fff6d0';
      c.beginPath();
      c.arc(sx - 2, sy - 2, 2.2, 0, TAU);
      c.fill();
      return cv;
    } catch (e) { return null; }
  }

  function ensureTreeSprite() {
    if (treeSpriteTried) return treeSprite;
    treeSpriteTried = true;
    treeSprite = drawTreeSprite();
    return treeSprite;
  }

  /* --- 3D-ассет ёлки (assets3d/holiday_tree, ключ holiday_tree в assets3d/manifest.json):
     база 560×744 (4× от 140×186, якорь основания 280,680), статичное «спокойное»
     свечение и 8 фаз гирлянды (петля 2.4 с). Грузится лениво при первом рисовании;
     пока картинка не готова или при ошибке — процедурный спрайт выше. Анимация фаз
     только при animAllowed() && qAllows('glow'); в reduced-motion/энергосбережении —
     статичная база + calm-кадр. --- */
  const TREE_GLOW_COUNT = 8;
  const TREE_PERIOD_MS = 2400;
  const TREE_ASSET_FILES = (function () {
    const out = ['tree_base.webp', 'tree_calm.webp'];
    for (let i = 0; i < TREE_GLOW_COUNT; i++) out.push('tree_glow_' + i + '.webp');
    return out;
  })();
  const treeAsset = {
    gen: 0, started: false, failed: false,
    base: null, calm: null, glow: [], glowReady: 0
  };

  function resetTreeAsset() {
    treeAsset.gen++;
    treeAsset.started = false;
    treeAsset.failed = false;
    treeAsset.base = null;
    treeAsset.calm = null;
    treeAsset.glow = [];
    treeAsset.glowReady = 0;
  }

  function treeAssetUrl(file) {
    const rel = 'assets3d/holiday_tree/' + file;
    try {
      if (typeof document !== 'undefined' && document && document.baseURI) {
        return new URL(rel, document.baseURI).href;
      }
    } catch (e) { /* ignore */ }
    return rel;
  }

  function loadTreeImage(file, gen, done) {
    try {
      if (typeof Image !== 'function') { done(null); return; }
      const img = new Image();
      if ('decoding' in img) img.decoding = 'async';
      img.onload = function () { if (gen === treeAsset.gen) done(img); };
      img.onerror = function () { if (gen === treeAsset.gen) done(null); };
      img.src = treeAssetUrl(file);
    } catch (e) { done(null); }
  }

  function ensureTreeAsset() {
    if (treeAsset.started || treeAsset.failed) return;
    treeAsset.started = true;
    const gen = treeAsset.gen;
    treeAsset.glow = [];
    treeAsset.glowReady = 0;
    loadTreeImage(TREE_ASSET_FILES[0], gen, function (img) {
      if (!img) { treeAsset.failed = true; return; }   // остаёмся на процедурном спрайте
      treeAsset.base = img;
    });
    loadTreeImage(TREE_ASSET_FILES[1], gen, function (img) {
      if (img) treeAsset.calm = img;
    });
    for (let i = 0; i < TREE_GLOW_COUNT; i++) {
      (function (idx) {
        loadTreeImage(TREE_ASSET_FILES[2 + idx], gen, function (img) {
          if (!img) return;
          treeAsset.glow[idx] = img;
          let n = 0;
          for (let j = 0; j < TREE_GLOW_COUNT; j++) if (treeAsset.glow[j]) n++;
          treeAsset.glowReady = n;
        });
      })(i);
    }
  }

  /* Рисует ёлку в мировых координатах изометрической сцены (вызывать внутри
     Iso.begin/end, ctx уже в мировых px). Не объект игры: только картинка. */
  function drawTree(ctx, px, py, now) {
    if (!ctx || !decorAllowed()) return;
    if (!treeAsset.started && !treeAsset.failed) ensureTreeAsset();
    if (treeAsset.base && typeof ctx.drawImage === 'function') {
      const dx = px - TREE_BASE_X;
      const dy = py - TREE_BASE_Y;
      const baseAlpha = typeof ctx.globalAlpha === 'number' ? ctx.globalAlpha : 1;
      ctx.drawImage(treeAsset.base, dx, dy, TREE_W, TREE_H);
      const animate = animAllowed() && qAllows('glow');
      if (!animate || treeAsset.glowReady < TREE_GLOW_COUNT) {
        // статичный кадр: спокойное свечение без мерцания (reduced-motion / энергосбережение)
        if (treeAsset.calm) ctx.drawImage(treeAsset.calm, dx, dy, TREE_W, TREE_H);
        return;
      }
      const tRaw = Number(now);
      const tMs = isFinite(tRaw) ? ((tRaw % TREE_PERIOD_MS) + TREE_PERIOD_MS) % TREE_PERIOD_MS : 0;
      const pos = tMs / TREE_PERIOD_MS * TREE_GLOW_COUNT;
      const i0 = Math.floor(pos) % TREE_GLOW_COUNT;
      const frac = pos - Math.floor(pos);
      const a = treeAsset.glow[i0];
      const b = treeAsset.glow[(i0 + 1) % TREE_GLOW_COUNT];
      if (!a || !b) {
        if (treeAsset.calm) ctx.drawImage(treeAsset.calm, dx, dy, TREE_W, TREE_H);
        return;
      }
      // плавный кроссфейд соседних фаз; alpha родителя (призрак при переносе) сохраняем
      ctx.save();
      if (frac < 0.999) {
        ctx.globalAlpha = baseAlpha * (1 - frac);
        ctx.drawImage(a, dx, dy, TREE_W, TREE_H);
      }
      if (frac > 0.001) {
        ctx.globalAlpha = baseAlpha * frac;
        ctx.drawImage(b, dx, dy, TREE_W, TREE_H);
      }
      ctx.restore();
      return;
    }
    const spr = ensureTreeSprite();
    if (!spr || typeof ctx.drawImage !== 'function') return;
    ctx.drawImage(spr, px - TREE_BASE_X, py - TREE_BASE_Y, TREE_W, TREE_H);
    if (!animAllowed() || !qAllows('glow')) return;
    const t = (Number(now) || 0) * 0.001;
    ctx.save();
    ctx.translate(px, py);
    for (let i = 0; i < TREE_TWINKLES.length; i++) {
      const tw = TREE_TWINKLES[i];
      const a = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * 3.2 + tw.phase));
      ctx.globalAlpha = a;
      ctx.fillStyle = tw.color;
      ctx.beginPath();
      ctx.arc(tw.x, tw.y, 2.2 + a * 1.8, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  /* Гирлянда по передним рёбрам Цитадели: ctx уже переведён в центр основания
     (project(cx, cy)); corners = Iso.corners(w, h). */
  function drawGarland(ctx, corners, now) {
    if (!ctx || !decorAllowed() || !corners || !corners.left || !corners.right) return;
    const l = corners.left;
    const r = corners.right;
    const btm = corners.bottom || { x: 0, y: Math.max(l.y, r.y) + 20 };
    const x0 = l.x * 0.98, y0 = l.y - 4;
    const x2 = r.x * 0.98, y2 = r.y - 4;
    const cx = btm.x, cy = btm.y + 12;
    ctx.save();
    ctx.strokeStyle = 'rgba(42,28,18,0.8)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    if (typeof ctx.moveTo === 'function' && typeof ctx.quadraticCurveTo === 'function') {
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x2, y2);
      ctx.stroke();
    }
    const tw = animAllowed() && qAllows('glow');
    const t = (Number(now) || 0) * 0.001;
    const N = 10;
    for (let i = 1; i <= N; i++) {
      const k = i / (N + 1);
      const ik = 1 - k;
      const bx = ik * ik * x0 + 2 * ik * k * cx + k * k * x2;
      const by = ik * ik * y0 + 2 * ik * k * cy + k * k * y2;
      const color = GARLAND_COLORS[i % GARLAND_COLORS.length];
      ctx.globalAlpha = tw ? (0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 4 + i * 1.7))) : 0.92;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(bx, by, 3.3, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  /* Снежные шапки на процедурных деревьях деревни. Вызывать после drawImage
     спрайта дерева: ctx уже переведён в основание и повёрнут на sway. */
  function snowCapTree(ctx, kind, variant, s) {
    if (!ctx || !decorAllowed() || kind !== 'tree') return;
    if (variant === 2) return; // пальма остаётся без снега
    const sc = Number(s) || 1;
    ctx.save();
    ctx.scale(sc, sc);
    ctx.fillStyle = '#eef7ff';
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    if (variant === 1) {
      // хвойное: три яруса
      ctx.ellipse(0, -80, 5.5, 3.2, 0, 0, TAU);
      ctx.ellipse(-7, -66, 7.5, 2.8, 0, 0, TAU);
      ctx.ellipse(7, -66, 7.5, 2.8, 0, 0, TAU);
      ctx.ellipse(-11, -46, 8.5, 3, 0, 0, TAU);
      ctx.ellipse(10, -46, 8.5, 3, 0, 0, TAU);
      ctx.ellipse(-14, -24, 8.5, 3, 0, 0, TAU);
      ctx.ellipse(13, -24, 8.5, 3, 0, 0, TAU);
    } else {
      // широколиственное: шапки на кронах
      ctx.ellipse(0, -70, 14, 5.2, -0.08, 0, TAU);
      ctx.ellipse(-14, -55, 9, 3.6, 0.1, 0, TAU);
      ctx.ellipse(13, -56, 8, 3.4, -0.1, 0, TAU);
    }
    ctx.fill();
    ctx.restore();
  }

  /* Снег и огоньки на процедурных елях карты Похода (мировые координаты). */
  function drawCampaignPines(ctx, cx, cy, t, rx) {
    if (!ctx || !decorAllowed()) return;
    const R = Number(rx) || 240;
    const pines = [
      [cx - R * 0.86, cy + 34, 0.78],
      [cx + R * 0.88, cy + 18, 0.7],
      [cx + R * 0.62, cy + 84, 0.52]
    ];
    const lightsOn = animAllowed() && qAllows('glow');
    const tt = Number(t) || 0;
    ctx.save();
    ctx.fillStyle = '#eef7ff';
    ctx.globalAlpha = 0.88;
    for (let i = 0; i < pines.length; i++) {
      const p = pines[i];
      ctx.save();
      ctx.translate(p[0], p[1]);
      ctx.scale(p[2], p[2]);
      ctx.beginPath();
      ctx.ellipse(0, -77, 6, 3.2, 0, 0, TAU);
      ctx.ellipse(-7, -55, 8, 3, 0, 0, TAU);
      ctx.ellipse(7, -55, 8, 3, 0, 0, TAU);
      ctx.ellipse(-12, -31, 8.5, 3, 0, 0, TAU);
      ctx.ellipse(12, -31, 8.5, 3, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < pines.length; i++) {
      const p = pines[i];
      const c1 = GARLAND_COLORS[i % GARLAND_COLORS.length];
      const c2 = GARLAND_COLORS[(i + 2) % GARLAND_COLORS.length];
      const a1 = lightsOn ? 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(tt * 2.6 + i * 1.9)) : 0.9;
      const a2 = lightsOn ? 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(tt * 2.6 + i * 1.9 + 2.1)) : 0.9;
      ctx.globalAlpha = a1;
      ctx.fillStyle = c1;
      ctx.beginPath();
      ctx.arc(p[0] - 5 * p[2], p[1] - 40 * p[2], 2.6 * p[2], 0, TAU);
      ctx.fill();
      ctx.globalAlpha = a2;
      ctx.fillStyle = c2;
      ctx.beginPath();
      ctx.arc(p[0] + 6 * p[2], p[1] - 22 * p[2], 2.6 * p[2], 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  /* ================= обновление и отрисовка кадра ================= */

  function clearAnimated() {
    deactivateSnow();
    const fw = state.fw;
    fw.active = false;
    fw.t = 0;
    fw.shells = [];
    for (let i = 0; i < FW_MAX; i++) fw.parts[i].active = false;
    const c = state.confetti;
    for (let i = 0; i < CONFETTI_MAX; i++) c.parts[i].active = false;
    for (let i = 0; i < c.rings.length; i++) c.rings[i].active = false;
    c.pending.length = 0;
  }

  function clearScene() {
    clearAnimated();
    state.scene = null;
  }

  function update(scene, dt, now, W, H) {
    state.scene = scene || state.scene;
    state.clockMs = nowMs();
    if (hiddenNow()) return; // пауза: вкладка/сцена скрыта, dt не применяем
    if (!eventActive() || reducedNow() || qLevel() === 'low' ||
        !qAllows('snow') || !qAllows('particles')) {
      clearAnimated();
      return;
    }
    const w = Number(W) > 0 ? Number(W) : 800;
    const h = Number(H) > 0 ? Number(H) : 600;
    const step = clamp(Number(dt) || 0, 0, 0.05);
    updateSnow(scene, step, w, h);
    maybeTriggerFireworks(scene, now, w, h);
    updateFireworks(step, w, h);
    updateConfetti(step, w, h);
  }

  function drawFx(ctx, scene, now, W, H) {
    if (!ctx || !animAllowed()) return;
    if (state.scene && scene && state.scene !== scene) return;
    drawFireworks(ctx);
    drawConfetti(ctx);
    void now; void W; void H;
  }

  /* ================= лоадер: зимний акцент (CSS-only) ================= */

  const FLAKES = [
    [6, '7s', '-0.2s', 18], [17, '9s', '-3.1s', -14], [28, '8s', '-5.2s', 22],
    [41, '10s', '-1.4s', -18], [56, '8.5s', '-6.2s', 12], [68, '9.5s', '-2.5s', -22],
    [79, '7.6s', '-4.1s', 16], [91, '10.5s', '-0.8s', -10]
  ];

  function loaderKilled() {
    try {
      const E = Sky.Events;
      // Fail-closed до первого /time: без конфига события зимний акцент
      // не показываем (kill switch/нет сети/ещё не загрузились).
      if (!E || typeof E.state !== 'function' || typeof E.hasConfig !== 'function') return true;
      if (!E.hasConfig()) return true;
      const st = E.state();
      if (!st || st.enabled === false || st.phase === 'disabled' ||
          st.phase === 'ended' || st.phase === 'upcoming') return true;
    } catch (e) { return true; }
    return false;
  }

  function syncLoaderDeco() {
    if (typeof document === 'undefined' || !document || typeof document.getElementById !== 'function') return;
    let loader = null;
    try { loader = document.getElementById('loader'); } catch (e) { loader = null; }
    if (!loader) return;
    const now = skyNow();
    // В экономии батареи/quality low снежинки и гирлянда не анимируем.
    const effectsOn = qAllows('decor') && qAllows('snow') && qLevel() !== 'low';
    const show = isWinterWindow(now) && !loaderKilled() && effectsOn;
    let el = null;
    try { el = document.getElementById(LOADER_ID); } catch (e) { el = null; }
    if (!show) {
      if (el && el.parentNode) { try { el.parentNode.removeChild(el); } catch (e) { /* ignore */ } }
      return;
    }
    const greet = isNewYearGreeting(now);
    if (!el) {
      try {
        el = document.createElement('div');
        el.id = LOADER_ID;
        el.className = 'ny-loader-deco';
        if (typeof el.setAttribute === 'function') el.setAttribute('aria-hidden', 'true');
        loader.appendChild(el);
      } catch (e) { return; }
    }
    const sig = greet ? 'g1' : 'g0';
    if (el.getAttribute && el.getAttribute('data-ny-sig') === sig) return;
    if (el.setAttribute) el.setAttribute('data-ny-sig', sig);
    let html = '<div class="ny-loader-garland"></div>';
    for (let i = 0; i < FLAKES.length; i++) {
      const f = FLAKES[i];
      html += '<i class="ny-flake" style="left:' + f[0] + '%;animation-duration:' + f[1] +
        ';animation-delay:' + f[2] + ';--ny-drift:' + f[3] + 'px"></i>';
    }
    if (greet) html += '<div class="ny-greeting">С Новым годом!</div>';
    el.innerHTML = html;
  }

  /* ================= подписки и инициализация ================= */

  let initialized = false;
  let qualityBound = false;

  function onEventOrVisibility() {
    if (!eventActive()) clearAnimated();
    syncLoaderDeco();
  }

  function init() {
    if (initialized) return FX;
    initialized = true;
    bindVisual();
    if (!qualityBound) {
      qualityBound = true;
      try {
        if (Sky.Quality && typeof Sky.Quality.onChange === 'function') {
          Sky.Quality.onChange(function () {
            if (reducedNow() || qLevel() === 'low' || !qAllows('snow') || !qAllows('particles')) {
              clearAnimated();
            }
            syncLoaderDeco();
          });
        }
      } catch (e) { /* ignore */ }
      try {
        if (Sky.Bus && typeof Sky.Bus.on === 'function') {
          Sky.Bus.on('scene:changed', clearScene);
          Sky.Bus.on('event:changed', onEventOrVisibility);
          Sky.Bus.on('game:reset', clearScene);
          Sky.Bus.on('quality:changed', function () {
            if (reducedNow() || qLevel() === 'low') clearAnimated();
          });
        }
      } catch (e) { /* ignore */ }
      try {
        if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
          if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', function () {
              bindVisual();
              syncLoaderDeco();
            });
          }
        }
      } catch (e) { /* ignore */ }
    }
    syncLoaderDeco();
    return FX;
  }

  /* ================= публичный API ================= */

  const FX = {
    init: init,
    update: update,
    drawSnow: drawSnow,
    drawFx: drawFx,
    drawTree: drawTree,
    drawGarland: drawGarland,
    snowCapTree: snowCapTree,
    drawCampaignPines: drawCampaignPines,
    snowCount: snowCount,
    animAllowed: animAllowed,
    decorAllowed: decorAllowed,
    eventActive: eventActive,
    isWinterWindow: isWinterWindow,
    isNewYearGreeting: isNewYearGreeting,
    fireworksKindAt: fireworksKindAt,
    mskDayKey: mskDayKey,
    syncLoaderDeco: syncLoaderDeco,
    clear: clearScene,
    state: function () {
      let fwParts = 0, confettiParts = 0;
      for (let i = 0; i < FW_MAX; i++) if (state.fw.parts[i].active) fwParts++;
      for (let i = 0; i < CONFETTI_MAX; i++) if (state.confetti.parts[i].active) confettiParts++;
      return {
        scene: state.scene,
        snowScene: state.snowScene,
        snowActive: state.snowActive,
        fwActive: !!state.fw.active,
        fwKind: state.fw.kind,
        fwT: state.fw.t,
        fwParts: fwParts,
        confettiParts: confettiParts,
        pending: state.confetti.pending.length,
        fired: Object.keys(state.fired)
      };
    },
    _resetForTests: function () {
      clearScene();
      state.fired = Object.create(null);
      state.clockMs = 0;
      sprites = null;
      for (const k in sparkCache) delete sparkCache[k];
      treeSprite = null;
      treeSpriteTried = false;
      resetTreeAsset();
      visualBound = false;
      initialized = false;
      qualityBound = false;
      state.rng = 20261220;
    }
  };

  Sky.HolidayFX = FX;

  /* Автозапуск при загрузке в браузере: подписки и акцент лоадера. В
     тестовом VM без DOM/событий это безопасно (всё под guard'ами). */
  try { init(); } catch (e) { /* ignore */ }

  FX.FW_COLORS = FW_COLORS;
})();
