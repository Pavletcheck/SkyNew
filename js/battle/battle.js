/* SkyNew — сцена боя: высадка, ИИ атаки/защиты, звёзды, лут */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  const C = Sky.Config;
  const Iso = Sky.Iso;
  const N = C.GRID;
  const MID = N / 2;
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

  /* лут: цвета/иконки ресурсов (как в результатах боя и HUD деревни) */
  const LOOT_CURS = ['gold', 'elixir', 'dark'];
  const LOOT_COLOR = { gold: '#f6c945', elixir: '#3FB8FF', dark: '#8c3fc0' };
  const LOOT_ICON = { gold: 'i-gold', elixir: 'i-elixir', dark: 'i-dark' };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  // Число из данных с запасным значением (0 и мусор считаем отсутствием).
  function numOr(v, fallback) {
    return typeof v === 'number' && isFinite(v) && v > 0 ? v : fallback;
  }

  /* --- Инферно: разгон одиночного луча и «перегрев» в мультицель ---
     Одиночный режим как раньше: 1× → 3× DPS за 3 с.
     После 4 с непрерывного огня (или с 5 уровня) башня греется и бьёт
     до 3 целей сразу, но каждой — меньше, чем усиленный одиночный луч. */
  const INFERNO = {
    rampTime: 3,        // сек до максимального одиночного урона
    multiAfter: 4,      // сек непрерывного огня до мультирежима
    multiTargets: 3,    // сколько целей берёт перегретая башня
    multiShare: 0.7     // доля базового DPS на каждую цель (0.7 → 1.0 с разогревом)
  };

  /* --- Бомбовая башня: «пушистый» взрыв при разрушении ---
     Урон масштабируется от DPS башни, радиус — от splashRadius из данных.
     Наносит урон только наземным войскам (башня сама бьёт только по земле),
     здания и стены не задевает, чтобы не было цепных разрушений. */
  const BOMB_DEATH = {
    dpsFactor: 8,       // урон = DPS × 8 (26→208 … 44→352)
    minDamage: 120,
    radiusScale: 1.8,   // радиус = splashRadius × 1.8 (1.5 → 2.7 клетки)
    minRadius: 2.2,
    maxRadius: 3.4,
    push: 0.9           // насколько «подбрасывает» выживших, клетки
  };

  // Разрушена ли башня заклинанием: магия гасит запал, взрыва нет.
  const BOMB_DEATH_ON_SPELL = false;

  /* --- Заклинания-призывы и клоны ---
     Временные войска живут в общем S.units (бьются, умирают, выбирают цели),
     но не входят в S.army и не влияют на звёзды. Жёсткие лимиты не дают
     заклинаниям раздувать сцену на слабых устройствах. */
  const TEMP_CAPS = {
    maxUnits: 40,        // максимум одновременно призванных/клонов
    maxClones: 20,       // максимум клонов за одно применение
    maxCloneHousing: 32  // максимум «домов» клонов за одно применение
  };
  // Эти заклинания срабатывают мгновенно, даже если у них есть duration
  // (duration задаёт время жизни призванных войск, а не ауру на земле).
  const INSTANT_SPELLS = { quake: 1, bones: 1, bats: 1, double: 1 };

  /* ================= состояние ================= */
  const S = {
    enemy: null,
    root: null,
    ui: null,
    buildings: [],
    walls: [],
    traps: [],
    defenses: [],
    units: [],
    projectiles: [],
    effects: [],
    total: 0,
    destroyed: 0,
    percent: 0,
    stars: 0,
    thDown: false,
    timeLeft: C.BATTLE_TIME,
    started: false,
    over: false,
    finished: false,
    deployed: 0,
    loot: null,
    lootTotal: null,
    lootPops: [],
    pve: null,
    pveResult: null,
    bossResult: null,
    pveNextId: null,
    pveNextOk: false,
    pvp: null,
    match: null,
    selected: null,
    selectedCard: null,
    deploy: null,
    deployPath: null,
    hover: null,
    invalid: null,
    grid: null,
    drawList: [],
    cards: {},
    order: [],
    army: {},
    heroSet: {},
    heroUsed: {},
    idle: 0,
    winDelay: -1,
    timerAcc: 0,
    uid: 1,
    timers: [],
    ground: null,
    active: false,
    hud: null,
    hudPrev: '',
    starShown: 0,
    /* --- заклинания --- */
    spells: {},
    spellCards: {},
    spellOrder: [],
    spellTray: 'troops',
    selectedSpell: null,
    spellHintSeen: false,
    activeSpells: [],
    lightningFx: [],
    shake: null,
    /* --- способности героев --- */
    heroAbility: {},
    heroFx: [],
    heroDead: {},
    defenderFx: [],
    clock: 0
  };

  const spriteCache = new Map();
  let GROUND = null;
  let ATMO = null;
  let ATMO_KEY = '';
  let ENV_DECOR = null;

  // Спрайты догружаются после старта боя — пересоберём закэшированный арт.
  if (Sky.Bus && typeof Sky.Bus.on === 'function') {
    Sky.Bus.on('assets:ready', () => { spriteCache.clear(); });
    Sky.Bus.on('assets:item', () => { spriteCache.clear(); });
  }

  /* ================= утилиты ================= */
  function sfx(name) {
    try { if (Sky.Audio && typeof Sky.Audio.play === 'function') Sky.Audio.play(name); } catch (e) { /* ignore */ }
  }

  // Звуки войск: у каждого юнита свои u_<id>_attack / _spawn / _death.
  // Звуков шагов нет; старые общие звуки — только фолбэк для временных юнитов.
  const UNIT_SFX = {
    knight: 'sword', lancer: 'sword', vihrevaya: 'sword', strazh: 'sword', klinok: 'sword',
    arbalest: 'bow', ohotnica: 'bow', skripun: 'spirit', bes: 'spirit',
    charoplet: 'staff', zaklinatelnitsa: 'staff', iskrozhrets: 'staff', grozoderzhets: 'staff',
    tselitel: 'heal', velikan: 'giant', gromoboy: 'boom', dirizhablik: 'horn',
    zemlekop: 'pick', kavaleriya: 'cavalry', flame_hound: 'beast',
    sky_serpent: 'dragon', young_serpent: 'dragon',
    stone_guard: 'golem', frost_guard: 'frost', valunshchik: 'golem',
    spell_skeleton: 'sword', spell_bat: 'spirit'
  };
  function unitSfxName(u, part) {
    part = part || 'attack';
    const id = u && u.id;
    if (id) {
      const key = 'u_' + id + '_' + part;
      if (Sky.Audio && typeof Sky.Audio.has === 'function' && Sky.Audio.has(key)) return key;
    }
    if (part === 'spawn') return 'deploy';
    if (part === 'death') return 'hit';
    return (u && UNIT_SFX[u.id]) || 'hit';
  }

  function toast(text, kind, icon) {
    try {
      if (Sky.UI && typeof Sky.UI.toast === 'function') Sky.UI.toast(text, kind, icon);
    } catch (e) { /* ignore */ }
  }

  function fxModule() {
    return (Sky.Art && Sky.Art.FX) || null;
  }

  /* Взрыв в экранных координатах — через арт, если он готов */
  function fxExplosion(x, y, radius, color) {
    const f = fxModule();
    if (!f || typeof f.explosion !== 'function' || !Sky.Iso) return false;
    try {
      const p = Sky.Iso.worldToScreen(x, y);
      const z = Sky.Iso.cam.zoom || 1;
      f.explosion(p.x, p.y - 8, Math.max(14, radius * z), color || '#ffb347');
      return true;
    } catch (e) { return false; }
  }

  function fxProjectile(kind, from, to) {
    const f = fxModule();
    if (!f || typeof f.projectile !== 'function' || !Sky.Iso) return false;
    try {
      const a = Sky.Iso.worldToScreen(from.x, from.y);
      const b = Sky.Iso.worldToScreen(to.x, to.y);
      const map = {
        arrow: 'arrow', cannonball: 'cannonball', stone: 'stone', bomb: 'stone',
        boulder: 'stone', fire: 'fireball', magic: 'fireball', dark_bolt: 'bolt',
        bolt: 'bolt', rocket: 'rocket', ice: 'ice', heal: 'spark',
        quake: 'stone', bones: 'bones', bats: 'bats', double: 'double', tailwind: 'tailwind'
      };
      f.projectile(map[kind] || 'stone', { x: a.x, y: a.y - 16 }, { x: b.x, y: b.y - 12 }, 520, {});
      return true;
    } catch (e) { return false; }
  }

  function later(fn, ms) {
    const id = setTimeout(() => {
      if (!S.active) return;
      try { fn(); } catch (e) { console.error('[battle]', e); }
    }, ms);
    S.timers.push(id);
    return id;
  }

  function clearTimers() {
    for (let i = 0; i < S.timers.length; i++) clearTimeout(S.timers[i]);
    S.timers.length = 0;
  }

  function hideDock() {
    try {
      if (Sky.UI) {
        if (Sky.UI.setDock) Sky.UI.setDock([]);
        if (Sky.UI.setDockVisible) Sky.UI.setDockVisible(false);
      }
    } catch (e) { /* ignore */ }
  }

  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  function starSvg() {
    return '<svg aria-hidden="true"><use href="#i-star"></use></svg>';
  }

  function iconSvg(id) {
    return '<svg aria-hidden="true"><use href="#' + id + '"></use></svg>';
  }

  function fmtNum(n) {
    try {
      if (Sky.State && Sky.State.formatNumber) return Sky.State.formatNumber(n);
    } catch (e) { /* ignore */ }
    return String(Math.round(n || 0));
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.ceil(sec));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function shade(hex, amt) {
    if (typeof hex !== 'string' || hex.charAt(0) !== '#' || hex.length < 7) return hex || '#c9a06a';
    const n = parseInt(hex.slice(1, 7), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = clamp(Math.round(r + amt), 0, 255);
    g = clamp(Math.round(g + amt), 0, 255);
    b = clamp(Math.round(b + amt), 0, 255);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  /* Локальная изометрия: Iso.corners ошибается для квадратных зданий */
  function isoCorners(w, h) {
    const TW = Iso.TW, TH = Iso.TH;
    return {
      top: { x: (h - w) * TW / 4, y: -(w + h) * TH / 4 },
      right: { x: (w + h) * TW / 4, y: (w - h) * TH / 4 },
      bottom: { x: (w - h) * TW / 4, y: (w + h) * TH / 4 },
      left: { x: -(w + h) * TW / 4, y: (h - w) * TH / 4 }
    };
  }

  function isoFlat(ctx, w, h, elev, color) {
    const c = isoCorners(w, h);
    ctx.beginPath();
    ctx.moveTo(c.top.x, c.top.y - elev);
    ctx.lineTo(c.right.x, c.right.y - elev);
    ctx.lineTo(c.bottom.x, c.bottom.y - elev);
    ctx.lineTo(c.left.x, c.left.y - elev);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function isoShadow(ctx, w, h, alpha) {
    const c = isoCorners(w, h);
    ctx.save();
    ctx.globalAlpha = alpha == null ? 0.22 : alpha;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.moveTo(c.top.x, c.top.y);
    ctx.lineTo(c.right.x, c.right.y);
    ctx.lineTo(c.bottom.x, c.bottom.y);
    ctx.lineTo(c.left.x, c.left.y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function isoBox(ctx, w, h, height, pal) {
    const p = pal || {};
    const c = isoCorners(w, h);
    const hh = height;
    const top = { x: c.top.x, y: c.top.y - hh };
    const right = { x: c.right.x, y: c.right.y - hh };
    const bottom = { x: c.bottom.x, y: c.bottom.y - hh };
    const left = { x: c.left.x, y: c.left.y - hh };

    ctx.beginPath();
    ctx.moveTo(c.left.x, c.left.y);
    ctx.lineTo(c.bottom.x, c.bottom.y);
    ctx.lineTo(bottom.x, bottom.y);
    ctx.lineTo(left.x, left.y);
    ctx.closePath();
    ctx.fillStyle = p.left || '#9a9a9a';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(c.bottom.x, c.bottom.y);
    ctx.lineTo(c.right.x, c.right.y);
    ctx.lineTo(right.x, right.y);
    ctx.lineTo(bottom.x, bottom.y);
    ctx.closePath();
    ctx.fillStyle = p.right || '#7d7d7d';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(right.x, right.y);
    ctx.lineTo(bottom.x, bottom.y);
    ctx.lineTo(left.x, left.y);
    ctx.closePath();
    ctx.fillStyle = p.top || '#bcbcbc';
    ctx.fill();
    if (p.stroke) {
      ctx.strokeStyle = p.stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // Хитбокс зданий/стен для боя: 85% от клеточного футпринта (по центру).
  // Визуально стрела/ближник теперь достают до стены/дома, а не бьют
  // «по воздуху» за 0.1–0.2 клетки до края силуэта.
  const BUILDING_HITBOX_SCALE = 0.85;

  function buildingHitbox(b) {
    const bw = Number(b && b.w) || 0;
    const bh = Number(b && b.h) || 0;
    if (bw <= 0 || bh <= 0) {
      // Защитники-герои и прочие точечные цели (w/h = 0) — центр без сжатия.
      return { x: b.x, y: b.y, w: bw, h: bh };
    }
    const w = bw * BUILDING_HITBOX_SCALE;
    const h = bh * BUILDING_HITBOX_SCALE;
    return { x: b.x + (bw - w) / 2, y: b.y + (bh - h) / 2, w: w, h: h };
  }

  function rectDist(px, py, b) {
    const hb = buildingHitbox(b);
    const dx = Math.max(hb.x - px, 0, px - (hb.x + hb.w));
    const dy = Math.max(hb.y - py, 0, py - (hb.y + hb.h));
    return Math.hypot(dx, dy);
  }

  function targetPoint(u, b) {
    const hb = buildingHitbox(b);
    return {
      x: clamp(u.x, hb.x, hb.x + hb.w),
      y: clamp(u.y, hb.y, hb.y + hb.h)
    };
  }

  function isFlying(id, def) {
    if (def && (def.flying || def.isAir)) return true;
    if (def && def.role === 'air') return true;
    return /sky_serpent|dirizhablik|bes|lava|hound|tselitel|bat|edrag/.test(id);
  }

  function roleOf(id, def) {
    const s = (id + ' ' + ((def && def.role) || '')).toLowerCase();
    if (/gromoboy|wallbreaker|bomber/.test(s)) return 'wallbreaker';
    if (/tselitel|support/.test(s)) return 'tselitel';
    if (/skripun/.test(s)) return 'skripun';
    if ((def && def.role === 'tank') || /velikan|stone_guard|kavaleriya|dirizhablik|sky_serpent|lava|hound|lancer|pekka|titan|yeti/.test(s)) return 'defense';
    return 'any';
  }

  /* ================= спрайты зданий ================= */
  const ROTATING_DEFENSE = /^(yadrostrel|rock_thrower|arbalest_tower|ballista|inferno|sky_shield)/;

  function wallShapeFromMask(mask) {
    const n = (mask & 1) ? 1 : 0;
    const e = (mask & 2) ? 1 : 0;
    const s = (mask & 4) ? 1 : 0;
    const w = (mask & 8) ? 1 : 0;
    const c = n + e + s + w;
    if (c === 0) return 'single';
    if (c === 1) return 'end';
    if (c === 2) return (n && s) || (e && w) ? 'straight' : 'corner';
    if (c === 3) return 'tee';
    return 'cross';
  }

  function wallMask(b) {
    const grid = S.grid;
    if (!grid || !grid.wallRef) return 0;
    const has = (x, y) => x >= 0 && y >= 0 && x < N && y < N && !!grid.wallRef[y * N + x];
    return (
      (has(b.x, b.y - 1) ? 1 : 0) |
      (has(b.x + 1, b.y) ? 2 : 0) |
      (has(b.x, b.y + 1) ? 4 : 0) |
      (has(b.x - 1, b.y) ? 8 : 0)
    );
  }

  function wallShape(b) {
    return wallShapeFromMask(wallMask(b));
  }

  // Угол вращающейся обороны к текущей цели (0, если цели нет).
  function defenseAngle(b) {
    if (!ROTATING_DEFENSE.test(b.type)) return 0;
    const t = b.tgt;
    if (!t || t.dead || t.destroyed) return 0;
    const a = Math.atan2(t.y - b.cy, t.x - b.cx) * 180 / Math.PI;
    return (a + 360) % 360;
  }

  function spriteFor(b, angle, spinFrame, state) {
    const mask = b.wall ? wallMask(b) : null;
    const shape = mask != null ? wallShapeFromMask(mask) : null;
    const hasSprites = !!(Sky.Assets && Sky.Assets.has && Sky.Assets.has(b.type));
    const angleBucket = hasSprites && angle != null
      ? Math.round((((angle % 360) + 360) % 360) / 22.5) % 16
      : 0;
    const key = b.type + '|' + b.level + '|' + b.w + '|' + b.h + '|' + angleBucket + '|' +
      (mask != null ? mask : '') + '|' + (spinFrame == null ? '' : spinFrame) + '|' + (state || 'main');
    if (spriteCache.has(key)) return spriteCache.get(key);

    const W = Math.round((b.w + b.h) * Iso.TW / 2 + 128);
    const H = Math.round((b.w + b.h) * Iso.TH / 2 + 220);
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const c = cv.getContext('2d');
    const ax = W / 2;
    const ay = H - 64;

    let ok = false;
    if (Sky.Art && typeof Sky.Art.drawBuilding === 'function') {
      try {
        c.save();
        c.translate(ax, ay);
        Sky.Art.drawBuilding(c, {
          type: b.type, level: b.level || 1, w: b.w, h: b.h, time: 0,
          angle: angle || 0, shape, mask, spinFrame, state
        });
        c.restore();
        ok = true;
      } catch (e) {
        try { c.restore(); } catch (e2) { /* ignore */ }
        ok = false;
      }
    }
    if (!ok) {
      c.clearRect(0, 0, W, H);
      if (!(Sky.Assets && Sky.Assets.has && Sky.Assets.has(b.type))) {
        c.save();
        c.translate(ax, ay);
        paintFallback(c, b);
        c.restore();
      }
    }

    const sp = { cv, W, H, ax, ay };
    spriteCache.set(key, sp);
    return sp;
  }

  function rubbleSprite(w, h) {
    const key = 'rubble|' + w + '|' + h;
    if (spriteCache.has(key)) return spriteCache.get(key);
    const W = Math.round((w + h) * Iso.TW / 2 + 96);
    const H = Math.round((w + h) * Iso.TH / 2 + 120);
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const c = cv.getContext('2d');
    const ax = W / 2, ay = H - 42;
    c.save();
    c.translate(ax, ay);

    const rx = (w + h) * 14 + 8;
    const ry = (w + h) * 6.5 + 4;
    c.save();
    c.globalAlpha = 0.2;
    c.fillStyle = '#000';
    c.beginPath();
    c.ellipse(0, -2, rx * 1.02, ry * 1.02, 0, 0, TAU);
    c.fill();
    c.restore();

    if (w <= 1 && h <= 1) {
      // обломки стены — маленькая кучка камней
      for (let i = 0; i < 5; i++) {
        const ang = i * 1.7 + 0.4;
        const px = Math.cos(ang) * 11 * (0.4 + (i % 2) * 0.5);
        const py = Math.sin(ang) * 6 - 4;
        c.beginPath();
        c.ellipse(px, py, 6 + (i % 3) * 2, 4 + (i % 2) * 1.5, ang, 0, TAU);
        c.fillStyle = i % 2 ? '#9d9aa4' : '#7e7b86';
        c.fill();
        c.strokeStyle = 'rgba(40,40,50,.3)';
        c.lineWidth = 1;
        c.stroke();
      }
    } else {
      c.beginPath();
      c.ellipse(0, -6, rx, ry, 0, 0, TAU);
      c.fillStyle = '#6e6252';
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = 'rgba(40,40,50,.3)';
      c.stroke();

      c.beginPath();
      c.ellipse(-rx * 0.1, -8, rx * 0.68, ry * 0.58, 0, 0, TAU);
      c.fillStyle = '#857660';
      c.fill();

      const n = Math.max(4, w + h + 3);
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * TAU + 0.5;
        const r = 0.45 + (i % 3) * 0.22;
        const px = Math.cos(ang) * rx * r;
        const py = Math.sin(ang) * ry * r - 6;
        c.beginPath();
        c.ellipse(px, py, 6 + (i % 3) * 4, 4 + (i % 3) * 2.5, ang, 0, TAU);
        c.fillStyle = i % 3 === 0 ? '#6f6c76' : i % 3 === 1 ? '#a7a4ad' : '#918e98';
        c.fill();
        c.strokeStyle = 'rgba(40,40,50,.28)';
        c.lineWidth = 1;
        c.stroke();
      }
      // трещинки / гарь
      c.strokeStyle = 'rgba(40,36,30,.4)';
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(-rx * 0.45, -5);
      c.lineTo(-rx * 0.15, -12);
      c.lineTo(rx * 0.08, -5);
      c.stroke();
    }
    c.restore();

    const sp = { cv, W, H, ax, ay };
    spriteCache.set(key, sp);
    return sp;
  }

  /* Низкая куча обломков разрушенного здания. Рисуется отдельным
     ground-pass — до depth-sorted зданий и юнитов, поэтому мусор всегда
     под ногами. Если 3D-кадр ещё грузится (или `destroyed` нет в
     манифесте) — процедурный rubbleSprite как fallback. */
  function drawDestroyedGround(ctx, b) {
    if (!b || !b.destroyed) return;
    const p = Sky.Iso.project(b.x + b.w / 2, b.y + b.h / 2);
    let sp = null;
    if (Sky.Assets && typeof Sky.Assets.destroyed === 'function') {
      sp = Sky.Assets.destroyed(b.type, b.level || 1, 0);
    }
    if (sp && sp.img) {
      ctx.drawImage(sp.img, p.x - sp.ax, p.y - sp.ay, sp.w, sp.h);
      return;
    }
    const r = rubbleSprite(b.w, b.h);
    ctx.drawImage(r.cv, p.x - r.ax, p.y - r.ay, r.W, r.H);
  }

  function paintFallback(c, b) {
    const w = b.w, h = b.h;
    const def = b.def || {};
    const cat = def.category || 'other';
    const base = def.color || '#c9a06a';
    const big = cat === 'other' && b.type === 'citadel';
    const height = big ? 30 : cat === 'defense' ? 22 : cat === 'storage' ? 19 : cat === 'army' ? 18 : 14;

    isoShadow(c, w * 0.82, h * 0.82, 0.2);
    const pal = {
      top: shade(base, 18),
      left: shade(base, -38),
      right: shade(base, -18),
      stroke: 'rgba(0,0,0,.28)'
    };
    const box = isoBox(c, w * 0.8, h * 0.8, height, pal);
    isoFlat(c, w * 0.62, h * 0.62, height + 2, shade(base, 32));

    if (cat === 'defense') {
      // зубцы
      c.fillStyle = shade(base, 6);
      const cx = 0, cy = -height - 2;
      for (let i = -2; i <= 2; i++) {
        c.fillRect(cx + i * 9 - 3, cy - 6, 6, 7);
      }
      // ствол/дуло
      c.strokeStyle = '#3a3f4c';
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(0, -height - 12);
      c.lineTo(14, -height - 20);
      c.stroke();
      c.strokeStyle = '#8b93a1';
      c.lineWidth = 2.5;
      c.stroke();
    } else if (cat === 'storage' || cat === 'resource') {
      const currency = b.type.indexOf('gold') === 0 ? 'gold'
        : b.type.indexOf('dark') === 0 ? 'dark' : 'elixir';
      const col = currency === 'gold' ? '#f6c945' : currency === 'dark' ? '#7a52c7' : C.COLORS.elixir;
      c.beginPath();
      c.arc(0, -height - 12, 9, 0, TAU);
      c.fillStyle = col;
      c.fill();
      c.strokeStyle = 'rgba(0,0,0,.35)';
      c.lineWidth = 2;
      c.stroke();
      c.beginPath();
      c.arc(-3, -height - 15, 2.5, 0, TAU);
      c.fillStyle = 'rgba(255,255,255,.55)';
      c.fill();
    } else if (cat === 'army') {
      c.beginPath();
      c.moveTo(-13, -height - 2);
      c.lineTo(0, -height - 26);
      c.lineTo(13, -height - 2);
      c.closePath();
      c.fillStyle = '#e8d3a8';
      c.fill();
      c.strokeStyle = 'rgba(0,0,0,.35)';
      c.lineWidth = 2;
      c.stroke();
      c.beginPath();
      c.moveTo(0, -height - 26);
      c.lineTo(0, -height - 2);
      c.stroke();
    } else {
      // флажок / труба
      c.strokeStyle = '#6b4a2a';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(0, -height - 4);
      c.lineTo(0, -height - 22);
      c.stroke();
      c.fillStyle = big ? '#ffcf57' : '#7fb7ff';
      c.beginPath();
      c.moveTo(0, -height - 22);
      c.lineTo(13, -height - 18);
      c.lineTo(0, -height - 14);
      c.closePath();
      c.fill();
    }

    if (b.level > 1) {
      c.fillStyle = 'rgba(24,32,50,.72)';
      c.beginPath();
      c.arc(w * 0.28, -height - 4, 7, 0, TAU);
      c.fill();
      c.fillStyle = '#ffe28a';
      c.font = 'bold 9px sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(String(b.level), w * 0.28, -height - 4);
    }
  }

  /* ================= сетка, поиск пути ================= */
  const GSIZE = N * N;
  const pfG = new Float32Array(GSIZE);
  const pfCame = new Int32Array(GSIZE);
  const pfStamp = new Int32Array(GSIZE);
  const pfClosed = new Uint8Array(GSIZE);
  let pfGen = 0;
  const heapI = new Int32Array(GSIZE * 8);
  const heapF = new Float32Array(GSIZE * 8);
  let heapN = 0;

  function heapPush(idx, f) {
    let i = heapN++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapF[p] <= f) break;
      heapI[i] = heapI[p];
      heapF[i] = heapF[p];
      i = p;
    }
    heapI[i] = idx;
    heapF[i] = f;
  }

  function heapPop() {
    const top = heapI[0];
    const lastI = heapI[--heapN];
    const lastF = heapF[heapN];
    let i = 0;
    while (true) {
      let l = i * 2 + 1;
      if (l >= heapN) break;
      let r = l + 1;
      let m = r < heapN && heapF[r] < heapF[l] ? r : l;
      if (heapF[m] >= lastF) break;
      heapI[i] = heapI[m];
      heapF[i] = heapF[m];
      i = m;
    }
    heapI[i] = lastI;
    heapF[i] = lastF;
    return top;
  }

  function blockedIdx(grid, i) { return grid.blocked[i] === 1; }

  // Всадники с jumpWalls перепрыгивают частокол, не ломая его.
  function jumpOverWalls(u) {
    return !!(u && (u.jumpWalls || (u.def && u.def.jumpWalls)));
  }

  // Обычный юнит останавливается у стены и ломает её; кавалерия — нет.
  function shouldStopAtWall(u, wall) {
    return !!wall && !wall.destroyed && !(wall.jumpedUntil > S.clock) && !jumpOverWalls(u);
  }

  // Активная стена в клетке (цель для обхода/разрушения).
  function activeWallAt(x, y) {
    const w = S.grid && S.grid.wallRef ? S.grid.wallRef[y * N + x] : null;
    return w && !w.destroyed && !(w.jumpedUntil > S.clock) ? w : null;
  }

  // Штраф A* за проход сквозь стену. Должен быть заведомо больше любого
  // разумного обхода: сначала юниты ищут путь через ворота/просветы и только
  // если стена реально замыкает цель — ломают ближайшую стену.
  const WALL_CROSS_PENALTY = 10000;

  function findPath(sx, sy, gx, gy, grid, opts) {
    const jumpWalls = !!(opts && opts.jumpWalls);
    sx = clamp(sx | 0, 0, N - 1); sy = clamp(sy | 0, 0, N - 1);
    gx = clamp(gx | 0, 0, N - 1); gy = clamp(gy | 0, 0, N - 1);
    const start = sy * N + sx;
    const goal = gy * N + gx;
    if (blockedIdx(grid, goal)) return null;
    if (start === goal) return [];

    pfGen++;
    pfClosed.fill(0);
    heapN = 0;

    pfStamp[start] = pfGen;
    pfG[start] = 0;
    pfCame[start] = -1;
    heapPush(start, Math.max(Math.abs(gx - sx), Math.abs(gy - sy)));

    while (heapN > 0) {
      const cur = heapPop();
      if (pfClosed[cur]) continue;
      pfClosed[cur] = 1;
      if (cur === goal) break;

      const cx = cur % N;
      const cy = (cur / N) | 0;

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
          const ni = ny * N + nx;
          if (blockedIdx(grid, ni) || pfClosed[ni]) continue;
          if (dx && dy) {
            if (blockedIdx(grid, cy * N + nx) || blockedIdx(grid, ny * N + cx)) continue;
          }
          let step = dx && dy ? 1.4142 : 1;
          const wall = grid.wallRef[ni];
          // Кавалерия считает стену обычной клеткой и летит напрямик.
          if (wall && !wall.destroyed && !(wall.jumpedUntil > S.clock) && !jumpWalls) step += WALL_CROSS_PENALTY;
          const ng = pfG[cur] + step;
          if (pfStamp[ni] !== pfGen || ng < pfG[ni]) {
            pfStamp[ni] = pfGen;
            pfG[ni] = ng;
            pfCame[ni] = cur;
            const h = Math.max(Math.abs(gx - nx), Math.abs(gy - ny)) +
              0.4142 * Math.min(Math.abs(gx - nx), Math.abs(gy - ny));
            if (heapN < heapI.length) heapPush(ni, ng + h);
          }
        }
      }
    }

    if (pfClosed[goal] !== 1) return null;
    const out = [];
    let cur = goal;
    let guard = 0;
    while (cur !== start && cur !== -1 && guard++ < GSIZE) {
      out.push({ x: cur % N, y: (cur / N) | 0 });
      cur = pfCame[cur];
    }
    out.reverse();
    return out;
  }

  /* ================= лут по зданиям ================= */
  /* Какое ресурсное здание какой ресурс отдаёт. Оборона/стены/прочее — null. */
  function lootCurrencyOf(b) {
    const def = b && b.def;
    if (!def) return null;
    if (def.category !== 'resource' && def.category !== 'storage') return null;
    if (def.resource && LOOT_COLOR[def.resource]) return def.resource;
    const t = b.type;
    if (t === 'gold_vein' || t === 'gold_barn') return 'gold';
    if (t === 'cloud_catcher' || t === 'ether_storage') return 'elixir';
    if (t === 'deep_drill' || t === 'mrak_storage') return 'dark';
    return null;
  }

  /* Раскладывает пул enemy.loot по ресурсным зданиям при старте боя.
     Нет зданий нужного типа — остаток уходит в ратушу (как «хранилище»
     базы), чтобы лут не пропадал на старых/упрощённых базах. */
  function distributeLoot(enemy) {
    const total = { gold: 0, elixir: 0, dark: 0 };
    const src = enemy && enemy.loot;
    if (src) {
      for (let i = 0; i < LOOT_CURS.length; i++) {
        const cur = LOOT_CURS[i];
        total[cur] = Math.max(0, Math.round(src[cur] || 0));
      }
    } else {
      // enemy.loot отсутствует — оцениваем пул по ёмкостям ресурсных зданий.
      for (let i = 0; i < S.buildings.length; i++) {
        const b = S.buildings[i];
        const cur = lootCurrencyOf(b);
        if (!cur) continue;
        const cap = (b.ld && b.ld.capacity) || 0;
        total[cur] += Math.round(cap * 0.2);
      }
      if (enemy) enemy.loot = { gold: total.gold, elixir: total.elixir, dark: total.dark };
    }

    S.loot = { gold: 0, elixir: 0, dark: 0 };
    S.lootTotal = { gold: 0, elixir: 0, dark: 0 };

    for (let i = 0; i < S.buildings.length; i++) {
      const b = S.buildings[i];
      b.lootPool = null;
      b.lootGiven = null;
      b.lootPending = null;
      b.lootFxAt = -999;
    }

    for (let ci = 0; ci < LOOT_CURS.length; ci++) {
      const cur = LOOT_CURS[ci];
      const pool = total[cur];
      if (!(pool > 0)) continue;

      let list = [];
      for (let i = 0; i < S.buildings.length; i++) {
        if (lootCurrencyOf(S.buildings[i]) === cur) list.push(S.buildings[i]);
      }
      // Fallback: ратуша держит остаток, если профильных зданий нет.
      if (!list.length) {
        for (let i = 0; i < S.buildings.length; i++) {
          if (S.buildings[i].type === 'citadel') { list.push(S.buildings[i]); break; }
        }
      }
      if (!list.length) continue;

      // Пропорционально ёмкости; при равных/нулевых — поровну.
      const weights = [];
      let wsum = 0;
      for (let i = 0; i < list.length; i++) {
        const cap = (list[i].ld && list[i].ld.capacity) || 0;
        const w = cap > 0 ? cap : 1;
        weights.push(w);
        wsum += w;
      }

      let assigned = 0;
      for (let i = 0; i < list.length; i++) {
        const amt = i === list.length - 1
          ? pool - assigned
          : Math.floor(pool * weights[i] / wsum);
        if (amt <= 0) continue;
        assigned += amt;
        const b = list[i];
        if (!b.lootPool) b.lootPool = { gold: 0, elixir: 0, dark: 0 };
        b.lootPool[cur] += amt;
        S.lootTotal[cur] += amt;
      }
    }
  }

  /* Выдаёт часть лута пропорционально снятому HP. При разрушении — остаток. */
  function lootFromDamage(b, destroyed) {
    if (!b || !b.lootPool) return 0;
    if (!S.loot) S.loot = { gold: 0, elixir: 0, dark: 0 };
    let gained = 0;
    // Доля снятого HP от полного запаса. Считаем от исходного пула и уже
    // выданного, поэтому мелкий урон не «съедает» лут округлением.
    const progress = destroyed
      ? 1
      : (b.maxHp > 0 ? Math.max(0, Math.min(1, (b.maxHp - Math.max(0, b.hp)) / b.maxHp)) : 0);
    for (let i = 0; i < LOOT_CURS.length; i++) {
      const cur = LOOT_CURS[i];
      const total = b.lootPool[cur] || 0;
      if (!(total > 0)) continue;
      if (!b.lootGiven) b.lootGiven = { gold: 0, elixir: 0, dark: 0 };
      const given = b.lootGiven[cur] || 0;
      const target = destroyed ? total : Math.floor(total * progress);
      let give = target - given;
      if (give <= 0) continue;
      if (give > total - given) give = total - given;
      b.lootGiven[cur] = given + give;
      S.loot[cur] = (S.loot[cur] || 0) + give;
      if (!b.lootPending) b.lootPending = { gold: 0, elixir: 0, dark: 0 };
      b.lootPending[cur] += give;
      gained += give;
    }
    if (gained > 0) {
      syncLootHud();
      if (destroyed || S.clock - (b.lootFxAt == null ? -999 : b.lootFxAt) >= 0.25) {
        flushLootPopup(b, destroyed);
      }
    }
    return gained;
  }

  /* Показывает накопленный за 0.25с лут одним/несколькими «+N». */
  function flushLootPopup(b, destroyed) {
    if (!b || !b.lootPending) return;
    let shown = 0;
    for (let i = 0; i < LOOT_CURS.length; i++) {
      const cur = LOOT_CURS[i];
      const amt = Math.floor(b.lootPending[cur] || 0);
      b.lootPending[cur] = 0;
      if (amt <= 0) continue;
      const off = shown ? (shown % 2 ? 1 : -1) * 0.3 * Math.ceil(shown / 2) : 0;
      lootPopup(b.cx + off, b.cy - 0.15, cur, amt, destroyed ? 1.4 : 1.1);
      shown++;
    }
    if (shown > 0) b.lootFxAt = S.clock;
  }

  function lootPopup(x, y, cur, amount, dur) {
    if (!(amount > 0)) return;
    if (S.lootPops.length >= 24) S.lootPops.shift();
    S.lootPops.push({
      x, y, cur,
      amount: Math.round(amount),
      t: 0,
      dur: dur || 1.1,
      wob: (Math.random() - 0.5) * 10
    });
  }

  function updateLootPops(dt) {
    for (let i = S.lootPops.length - 1; i >= 0; i--) {
      const p = S.lootPops[i];
      p.t += dt;
      if (p.t >= p.dur) S.lootPops.splice(i, 1);
    }
  }

  /* ================= создание боя ================= */
  function resetCombat(enemy) {
    S.enemy = enemy;
    S.buildings = [];
    S.walls = [];
    S.traps = [];
    S.defenses = [];
    S.units = [];
    S.projectiles = [];
    S.effects = [];
    S.total = 0;
    S.destroyed = 0;
    S.percent = 0;
    S.stars = 0;
    S.thDown = false;
    S.timeLeft = C.BATTLE_TIME;
    S.started = false;
    S.over = false;
    S.finished = false;
    S.deployed = 0;
    S.loot = null;
    S.lootTotal = null;
    S.lootPops.length = 0;
    S.result = null;
    S.pveResult = null;
    S.bossResult = null;
    S.pveNextId = null;
    S.pveNextOk = false;
    S.pvp = null;
    S.war = null;
    S.selected = null;
    S.selectedCard = null;
    S.invalid = null;
    S.hover = null;
    S.deployHold = null;
    S.idle = 0;
    S.winDelay = -1;
    S.uid = 1;
    S.starShown = 0;
    S.drawList = [];
    S.army = {};
    S.heroSet = {};
    S.heroUsed = {};
    S.cards = {};
    S.order = [];
    S.spells = {};
    S.spellCards = {};
    S.spellOrder = [];
    S.spellTray = 'troops';
    S.selectedSpell = null;
    S.spellHintSeen = false;
    S.activeSpells = [];
    S.lightningFx = [];
    S.shake = null;
    S.heroAbility = {};
    S.heroFx = [];
    S.heroDead = {};
    S.defenderFx = [];
    S.clock = 0;
    S._flashText = null;
    S._flashUntil = 0;
    spriteCache.clear();
    ENV_DECOR = null;

    const grid = {
      blocked: new Uint8Array(GSIZE),
      wallRef: new Array(GSIZE).fill(null)
    };

    const list = [];
    const seen = new Set();
    const addSrc = (src) => {
      if (!src || seen.has(src)) return;
      seen.add(src);
      list.push(src);
    };
    const enemyBuildings = (enemy && enemy.buildings) || [];
    for (let i = 0; i < enemyBuildings.length; i++) addSrc(enemyBuildings[i]);
    // PvE-раскладки держат стены отдельным массивом.
    const enemyWalls = (enemy && enemy.walls) || [];
    for (let i = 0; i < enemyWalls.length; i++) addSrc(enemyWalls[i]);

    const wallDef = (Sky.Data && Sky.Data.buildings && Sky.Data.buildings.wall) || null;
    const thData = (Sky.Data && Sky.Data.townHall && Sky.Data.townHall.levels)
      ? Sky.Data.townHall.levels[Math.max(0, Math.min(Sky.Data.townHall.levels.length - 1, (enemy.th | 0) - 1))]
      : null;

    for (let i = 0; i < list.length; i++) {
      const src = list[i];
      if (!src) continue;
      const isWall = !!src.wall || src.type === 'wall' ||
        (!src.type && !src.def && src.x != null && src.level != null);
      let def = src.def || (Sky.Data && Sky.Data.buildings && Sky.Data.buildings[src.type]) || (isWall ? wallDef : null);
      if (!def) continue;
      const level = src.level || 1;
      let ld = src.ld || null;
      if (!ld && def.levels && def.levels.length) {
        ld = def.levels[Math.max(0, Math.min(def.levels.length - 1, level - 1))] || {};
      }
      ld = ld || {};
      let hp = src.maxHp || src.hp || ld.hp;
      if (!hp && isWall && thData && thData.wallHp) hp = thData.wallHp;
      if (!hp) hp = 200;
      const b = {
        uid: S.uid++,
        type: isWall ? 'wall' : (src.type || def.id || 'building'),
        level,
        x: src.x,
        y: src.y,
        w: isWall ? 1 : (src.w || (def.size && def.size[0]) || 1),
        h: isWall ? 1 : (src.h || (def.size && def.size[1]) || 1),
        hp: Math.round(hp),
        maxHp: Math.round(hp),
        def,
        ld,
        wall: isWall,
        destroyed: false,
        hitT: 0,
        smokeT: 0
      };
      if (b.x == null || b.y == null) continue;
      b.cx = b.x + b.w / 2;
      b.cy = b.y + b.h / 2;
      if (b.wall) S.walls.push(b);
      else {
        S.buildings.push(b);
        for (let yy = b.y; yy < b.y + b.h; yy++) {
          for (let xx = b.x; xx < b.x + b.w; xx++) {
            if (xx >= 0 && yy >= 0 && xx < N && yy < N) grid.blocked[yy * N + xx] = 1;
          }
        }
      }
    }

    for (let i = 0; i < S.walls.length; i++) {
      const w = S.walls[i];
      if (w.x >= 0 && w.y >= 0 && w.x < N && w.y < N) grid.wallRef[w.y * N + w.x] = w;
    }

    // Ловушки — отдельный список: они не входят в S.buildings, чтобы войска
    // не выбирали их целью и не ломали, как обычные постройки.
    const trapSrc = (enemy && enemy.traps) || [];
    for (let i = 0; i < trapSrc.length; i++) {
      const src = trapSrc[i];
      if (!src || src.x == null || src.y == null) continue;
      if (src.x < 0 || src.y < 0 || src.x >= N || src.y >= N) continue;
      const def = src.def || (Sky.Data && Sky.Data.buildings && Sky.Data.buildings[src.type]) || null;
      if (!def || def.category !== 'trap') continue;
      const level = clamp(src.level || 1, 1, (def.levels && def.levels.length) || 1);
      const ld = (src.ld) || (def.levels && def.levels[level - 1]) || {};
      const hp = Math.max(1, Math.round(src.hp || ld.hp || 100));
      const meta = {
        targets: ld.targets || def.targets || 'ground',
        effect: ld.effect || def.effect || def.damageType || 'splash',
        damage: ld.damage != null ? ld.damage : (ld.dps || 0),
        splashRadius: ld.splashRadius != null ? ld.splashRadius : (def.splashRadius || 0),
        triggerRadius: ld.triggerRadius != null ? ld.triggerRadius : (def.triggerRadius || 1),
        slowFactor: ld.slowFactor != null ? ld.slowFactor : 1,
        duration: ld.duration || 0,
        pushDistance: ld.pushDistance || 2,
        maxTargets: ld.maxTargets || 3,
        damageFactor: ld.damageFactor != null ? ld.damageFactor : 1
      };
      S.traps.push({
        uid: S.uid++,
        type: src.type,
        x: src.x + 0.5,
        y: src.y + 0.5,
        gx: src.x,
        gy: src.y,
        level: level,
        def: def,
        ld: ld,
        meta: meta,
        used: false,
        hp: hp,
        maxHp: hp,
        triggerRadius: meta.triggerRadius,
        splashRadius: meta.splashRadius,
        damage: meta.damage,
        effect: meta.effect,
        fxT: 0,
        fxLife: 0.8
      });
    }

    S.grid = grid;
    S.total = S.buildings.length;
    S.percent = 0;

    // Раскладываем лут противника по ресурсным зданиям до старта боя.
    distributeLoot(enemy);

    // оборона
    for (let i = 0; i < S.buildings.length; i++) {
      const b = S.buildings[i];
      const def = b.def;
      if (!def || def.category !== 'defense') continue;
      const ld = b.ld || {};
      const meta = {
        dps: ld.dps || 0,
        range: def.range != null ? def.range : 7,
        attackSpeed: def.attackSpeed > 0 ? def.attackSpeed : 1,
        minRange: def.minRange || 0,
        splash: ld.splashRadius != null ? ld.splashRadius : (def.splashRadius || 0),
        // X-Bow («Баллиста») в данных бьёт и по земле, и по воздуху — не урезаем.
        targets: def.targets || 'both',
        damageType: def.damageType || 'single',
        projectile: def.projectile || 'cannonball'
      };
      b.meta = meta;
      b.cd = 0.2 + Math.random() * 0.5;
      b.retargetT = 0;
      b.tgt = null;
      b.flash = 0;
      b.charge = 0;
      b.beam = 0;
      b.multi = false;      // Инферно: перегрет до мультицели
      b.multiT = 0;         // Инферно: сек непрерывного огня
      b.beamTargets = null; // Инферно: цели мультилучей (для отрисовки)
      b.deathBlastDone = false;
      b.emerge = /lightning_rod/.test(b.type) ? 0 : 1;
      b.isTesla = /lightning_rod/.test(b.type);
      b.isSweeper = meta.damageType === 'push' || /sweeper/.test(b.type);
      b.isInferno = meta.damageType === 'beam' || /inferno/.test(b.type);
      b.aim = 0;
      b.fireT = 0;
      b.fireLife = 0.16;
      b.fireAngle = 0;
      S.defenses.push(b);
    }

    // Защитные герои базы — после зданий/сетки, чтобы встать в свободные
    // клетки рядом с Залом героев и не попасть в S.buildings/S.total.
    spawnDefenderHeroes(enemy);
    // Подкрепления Небесной крепости — тоже защитники, не входят в S.buildings/S.total.
    spawnDefenderTroops(enemy);
  }

  let deployOverlay = null;

  function buildDeployOverlay(dep, ringOut) {
    if (typeof Path2D === 'undefined') { deployOverlay = null; return; }
    const scale = 0.6;
    const W = N * Iso.TW;
    const H = N * Iso.TH;
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(W * scale);
    cv.height = Math.ceil(H * scale);
    const c = cv.getContext('2d');
    c.scale(scale, scale);
    c.translate(W / 2, 0);

    const at = (x, y) => x >= 0 && y >= 0 && x < N && y < N && dep[y * N + x] === 1;
    const inside = (x, y) => ringOut > 0 &&
      Math.max(Math.abs(x + 0.5 - MID), Math.abs(y + 0.5 - MID)) < ringOut - 0.01;
    const p = (x, y) => Sky.Iso.project(x, y);
    const all = new Path2D();
    const gaps = new Path2D();

    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (!at(x, y)) continue;
        const a = p(x, y), b = p(x + 1, y), d = p(x + 1, y + 1), e = p(x, y + 1);
        const path = inside(x, y) ? gaps : all;
        path.moveTo(a.x, a.y);
        path.lineTo(b.x, b.y);
        path.lineTo(d.x, d.y);
        path.lineTo(e.x, e.y);
        path.closePath();
      }
    }

    // Всё поле — очень лёгкая подсветка, а просветы внутри стен — заметнее.
    c.fillStyle = 'rgba(175,255,170,.26)';
    c.fill(all);
    if (ringOut > 0) {
      c.fillStyle = 'rgba(140,255,150,.55)';
      c.fill(gaps);
    }

    deployOverlay = { cv, W, H };
  }

  function buildDeployGrid() {
    const dep = new Uint8Array(GSIZE);
    const all = S.buildings.concat(S.walls);
    const solid = new Uint8Array(GSIZE);

    for (let i = 0; i < all.length; i++) {
      const b = all[i];
      for (let yy = b.y; yy < b.y + b.h; yy++) {
        for (let xx = b.x; xx < b.x + b.w; xx++) {
          if (xx >= 0 && yy >= 0 && xx < N && yy < N) solid[yy * N + xx] = 1;
        }
      }
    }

    const solidAt = (x, y) => x >= 0 && y >= 0 && x < N && y < N && solid[y * N + x] === 1;

    // Свободная клетка, не зажатая между двумя зданиями/стенами с противоположных
    // сторон. Просвет шириной 2+ клетки — можно, щель в 1 клетку — нельзя.
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (solidAt(x, y)) continue;
        const squeezed =
          (solidAt(x - 1, y) && solidAt(x + 1, y)) ||
          (solidAt(x, y - 1) && solidAt(x, y + 1));
        if (squeezed) continue;
        dep[y * N + x] = 1;
      }
    }

    // Оставляем только клетки, откуда есть выход на край поля (здания непроходимы,
    // стены — проходимы: их можно сломать). Так высадка в «карман» не запирает войска.
    if (S.grid && S.grid.blocked) {
      const blocked = S.grid.blocked;
      const reach = new Uint8Array(GSIZE);
      const queue = new Int32Array(GSIZE);
      let head = 0, tail = 0;
      const push = (i) => {
        if (reach[i] || blocked[i]) return;
        reach[i] = 1;
        queue[tail++] = i;
      };
      for (let x = 0; x < N; x++) { push(x); push((N - 1) * N + x); }
      for (let y = 1; y < N - 1; y++) { push(y * N); push(y * N + N - 1); }
      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % N, cy = (cur / N) | 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
            if (dx && dy && (blocked[cy * N + nx] || blocked[ny * N + cx])) continue;
            push(ny * N + nx);
          }
        }
      }
      for (let i = 0; i < GSIZE; i++) if (!reach[i]) dep[i] = 0;
    }

    S.deploy = dep;
    const rings = (S.enemy && S.enemy.rings) || [];
    let ringOut = 0;
    if (S.walls.length) {
      for (let i = 0; i < rings.length; i++) ringOut = Math.max(ringOut, rings[i]);
    }
    buildDeployOverlay(dep, ringOut);
  }

  /* ================= юниты ================= */
  function unitStats(id) {
    let st = null;
    try { if (Sky.State && Sky.State.unitStats) st = Sky.State.unitStats(id); } catch (e) { st = null; }
    if (!st) {
      const def = Sky.Data && Sky.Data.units && Sky.Data.units[id];
      if (def) {
        const ld = def.levels && def.levels[0] ? def.levels[0] : {};
        st = Object.assign({}, def, ld, { lvl: 1 });
      }
    }
    return st;
  }

  function unitLevelOf(id) {
    const def = Sky.Data && Sky.Data.units && Sky.Data.units[id];
    if (def && def.kind === 'hero') return heroLevelOf(id);
    try {
      if (Sky.State && typeof Sky.State.unitLevel === 'function') {
        const l = Sky.State.unitLevel(id);
        if (l > 0) return l;
      }
    } catch (e) { /* ignore */ }
    return 1;
  }

  function heroLevelOf(id) {
    try {
      if (Sky.State && typeof Sky.State.heroLevel === 'function') {
        const l = Sky.State.heroLevel(id) | 0;
        if (l > 0) return l;
      }
    } catch (e) { /* ignore */ }
    return 0;
  }

  function heroStats(id) {
    const def = Sky.Data && Sky.Data.units && Sky.Data.units[id];
    if (!def) return null;
    let base = null;
    try { if (Sky.State && Sky.State.unitStats) base = Sky.State.unitStats(id); } catch (e) { base = null; }
    if (!base) base = Object.assign({}, def, (def.levels && def.levels[0]) || {});
    const levels = def.levels || [];
    const lvl = clamp(heroLevelOf(id) || 1, 1, Math.max(1, levels.length));
    const ld = levels[lvl - 1] || {};
    return Object.assign({}, base, ld, { lvl });
  }

  /* ================= способности и пассивки героев ================= */
  // Одна активация на героя за бой + постоянный откат способности в сейве.
  // Кнопка живёт в ленте войск на карточке героя.
  function heroAbilityOf(id) {
    const def = Sky.Data && Sky.Data.units && Sky.Data.units[id];
    return (def && def.ability) || null;
  }

  function heroPassiveOf(id) {
    const def = Sky.Data && Sky.Data.units && Sky.Data.units[id];
    return (def && def.passive) || null;
  }

  function isDefenderUnit(u) {
    return !!(u && u.team === 'defender');
  }

  function targetLost(t) {
    if (!t) return true;
    if (isDefenderUnit(t) || t.team === 'attacker' || t.team === 'defender') return !!t.dead;
    return !!(t.destroyed || t.hidden);
  }

  // Наземные/воздушные ограничения целей: защитники-герои и атакующие
  // юниты уважают targets ('ground' | 'air' | 'both').
  function canDefenderHitUnit(u, a) {
    if (!a || a.dead) return false;
    const tr = (u && u.def && u.def.targets) || 'ground';
    if (tr === 'ground' && a.flying) return false;
    if (tr === 'air' && !a.flying) return false;
    return true;
  }

  function unitCanHitDefender(u, a) {
    if (!a || a.dead) return false;
    const tr = (u && u.def && u.def.targets) || 'both';
    if (tr === 'ground' && a.flying) return false;
    if (tr === 'air' && !a.flying) return false;
    return true;
  }

  function attackerUnitCount() {
    let n = 0;
    for (let i = 0; i < S.units.length; i++) {
      if (S.units[i] && !isDefenderUnit(S.units[i])) n++;
    }
    return n;
  }

  function heroUnitOf(id) {
    for (let i = 0; i < S.units.length; i++) {
      const u = S.units[i];
      if (!u.dead && !isDefenderUnit(u) && u.id === id) return u;
    }
    return null;
  }

  function cryMult(u) {
    return u && u.cryFactor > 1 ? u.cryFactor : 1;
  }

  function bastionMult(u) {
    return u && u.bastionFactor > 1 ? u.bastionFactor : 1;
  }

  function heroAbilityUsed(id) {
    return !!(S.heroAbility[id] && S.heroAbility[id].used);
  }

  function heroAbilityCooldownLeft(id) {
    try {
      if (Sky.State && typeof Sky.State.heroAbilityCooldownLeft === 'function') {
        return Math.max(0, Number(Sky.State.heroAbilityCooldownLeft(id)) || 0);
      }
    } catch (e) { /* ignore */ }
    return 0;
  }

  function heroCanUseAbilityState(id) {
    try {
      if (Sky.State && typeof Sky.State.heroCanUseAbility === 'function') {
        if (Sky.State.heroCanUseAbility(id)) return true;
        // Ручные боевые тесты без прокачанного сейва: блокируем только
        // реальный откат, а не отсутствие записи героя в State.
        const lvl = typeof Sky.State.heroLevel === 'function' ? (Sky.State.heroLevel(id) | 0) : 1;
        const left = typeof Sky.State.heroAbilityCooldownLeft === 'function'
          ? Number(Sky.State.heroAbilityCooldownLeft(id)) || 0 : 0;
        if (lvl <= 0 && left <= 0) return true;
        return false;
      }
    } catch (e) { /* ignore */ }
    return true;
  }

  function markHeroAbilityUsedState(id) {
    try {
      if (Sky.State && typeof Sky.State.markHeroAbilityUsed === 'function') {
        return Sky.State.markHeroAbilityUsed(id);
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function heroDead(id) {
    return !!(S.heroDead && S.heroDead[id]);
  }

  // Жажда боя Клинка: +6% скорости атаки за каждые потерянные 25% HP.
  function battleLustMult(u) {
    const p = u && u.def && u.def.passive;
    if (!p || p.id !== 'battle_lust') return 1;
    const maxHp = u.maxHp > 0 ? u.maxHp : 0;
    const hp = Math.max(0, u.hp || 0);
    if (maxHp <= 0) return 1;
    const lost = 1 - hp / maxHp;
    const hpStep = p.hpStep > 0 ? p.hpStep : 0.25;
    const maxStacks = Math.max(0, p.maxStacks != null ? p.maxStacks : 3);
    let stacks = Math.floor(lost / hpStep + 1e-6);
    if (hp <= maxHp * 0.25) stacks = Math.max(stacks, maxStacks);
    stacks = clamp(stacks, 0, maxStacks);
    return 1 + (p.perStep > 0 ? p.perStep : 0.06) * stacks;
  }

  // Центр зоны: текущая цель героя (если рядом), иначе самое плотное
  // скопление обороны в радиусе maxDist от героя.
  function bestDefenseCenter(hero, radius, maxDist) {
    const hx = hero ? hero.x : N / 2;
    const hy = hero ? hero.y : N / 2;
    const maxD = maxDist > 0 ? maxDist : Infinity;
    if (hero && hero.target && !hero.target.destroyed && hero.target.cx != null &&
        Math.hypot(hero.target.cx - hx, hero.target.cy - hy) <= maxD) {
      return { x: hero.target.cx, y: hero.target.cy };
    }
    let best = { x: hx, y: hy };
    let bestScore = -Infinity;
    let any = false;
    for (let i = 0; i < S.defenses.length; i++) {
      const d = S.defenses[i];
      if (d.destroyed) continue;
      const dist = Math.hypot(d.cx - hx, d.cy - hy);
      if (dist > maxD) continue;
      let n = 0;
      for (let k = 0; k < S.defenses.length; k++) {
        const e = S.defenses[k];
        if (e.destroyed) continue;
        if (Math.hypot(e.cx - d.cx, e.cy - d.cy) <= radius) n++;
      }
      const score = n * 100 - dist;
      if (score > bestScore) { bestScore = score; best = { x: d.cx, y: d.cy }; any = true; }
    }
    return any ? best : { x: hx, y: hy };
  }

  // Поджог Искрожреца: обновляется и не складывается (здания и юниты).
  function applyHeroBurn(b, dps, until) {
    if (!b || b.destroyed || (isDefenderUnit(b) && b.dead) || (b.team && b.maxHp != null && b.dead)) return;
    if (!(dps > 0)) return;
    if ((b.heroBurnUntil || 0) > S.clock) {
      b.heroBurnDps = Math.max(b.heroBurnDps || 0, dps);
      b.heroBurnUntil = Math.max(b.heroBurnUntil, until);
    } else {
      b.heroBurnDps = dps;
      b.heroBurnUntil = until;
    }
  }

  function updateHeroBurns(dt) {
    const lists = [S.buildings, S.walls];
    for (let li = 0; li < lists.length; li++) {
      const arr = lists[li] || [];
      for (let i = 0; i < arr.length; i++) {
        const b = arr[i];
        if (!b || !(b.heroBurnUntil > 0)) continue;
        if (b.destroyed || S.clock >= b.heroBurnUntil) {
          b.heroBurnUntil = 0;
          b.heroBurnDps = 0;
          continue;
        }
        if (dt > 0) {
          damageBuilding(b, (b.heroBurnDps || 0) * dt, 'hero');
          if (Math.random() < dt * 2.5) addEffect('spark', b.cx, b.cy, 0.35, 14);
        }
      }
    }
    // Горят и юниты (защитники от атакующих героев и наоборот).
    for (let i = 0; i < S.units.length; i++) {
      const u = S.units[i];
      if (!u || !(u.heroBurnUntil > 0)) continue;
      if (u.dead || S.clock >= u.heroBurnUntil) {
        u.heroBurnUntil = 0;
        u.heroBurnDps = 0;
        continue;
      }
      if (dt > 0) {
        damageUnit(u, (u.heroBurnDps || 0) * dt, 'hero');
        if (Math.random() < dt * 2.5) addEffect('spark', u.x, u.y, 0.35, 14);
      }
    }
  }

  // Пассивки при атаке: Жар (поджог) и Цепная молния Грозодержца.
  // Работают и по зданиям, и по защитным героям (и наоборот — для защитников).
  function applyHeroAttackPassives(u, b, dmg, crit) {
    if (!u || !u.def || !b) return;
    const p = u.def.passive || {};
    const isUnit = isDefenderUnit(b) || b.team === 'attacker';
    const bx = isUnit ? b.x : (b.cx != null ? b.cx : (b.x + (b.w || 1) / 2));
    const by = isUnit ? b.y : (b.cy != null ? b.cy : (b.y + (b.h || 1) / 2));
    if (crit) addEffect('spark', bx, by, 0.35, 22);
    if (p.id === 'heat') {
      const dps = (u.dps || 0) * (p.burnFactor > 0 ? p.burnFactor : 0.35);
      if (!targetLost(b)) applyHeroBurn(b, dps, S.clock + (p.burnDuration > 0 ? p.burnDuration : 3));
    } else if (p.id === 'chain_lightning') {
      const jumpR = p.jumpRadius > 0 ? p.jumpRadius : 3;
      const factors = Array.isArray(p.jumps) && p.jumps.length ? p.jumps : [0.45, 0.25];
      const near = [];
      if (isDefenderUnit(b)) {
        // Игрок-герой бьёт защитника: молния перескакивает на других защитников.
        for (let i = 0; i < S.units.length; i++) {
          const d = S.units[i];
          if (!isDefenderUnit(d) || d.dead || d === b) continue;
          if (!unitCanHitDefender(u, d)) continue;
          const dist = Math.hypot(d.x - bx, d.y - by);
          if (dist <= jumpR + 0.25) near.push({ u: d, dist });
        }
        near.sort((a, c) => a.dist - c.dist);
        for (let i = 0; i < near.length && i < factors.length; i++) {
          const d = near[i].u;
          const jdmg = Math.max(1, dmg * factors[i]);
          damageUnit(d, jdmg, 'hero');
          S.lightningFx.push({ x: d.x, y: d.y, t: 0, dur: 0.32, seed: Math.random() * 1000 });
          addEffect('spark', d.x, d.y, 0.3, 16);
        }
      } else {
        for (let i = 0; i < S.defenses.length; i++) {
          const d = S.defenses[i];
          if (d.destroyed || d === b) continue;
          const dist = Math.hypot(d.cx - bx, d.cy - by);
          if (dist <= jumpR + 0.25) near.push({ d, dist });
        }
        near.sort((a, c) => a.dist - c.dist);
        for (let i = 0; i < near.length && i < factors.length; i++) {
          const d = near[i].d;
          const jdmg = Math.max(1, dmg * factors[i]);
          damageBuilding(d, jdmg, 'hero');
          S.lightningFx.push({ x: d.cx, y: d.cy, t: 0, dur: 0.32, seed: Math.random() * 1000 });
          addEffect('spark', d.cx, d.cy, 0.3, 16);
        }
      }
    }
  }

  function activateHeroAbility(id) {
    if (!id || S.over) return { ok: false, error: 'Бой окончен' };
    const ab = heroAbilityOf(id);
    if (!ab) return { ok: false, error: 'Нет способности' };
    if (!S.heroSet[id] || !S.heroUsed[id]) {
      flashHint('Сначала высади героя');
      return { ok: false, error: 'Герой не в бою' };
    }
    if (heroAbilityUsed(id)) {
      flashHint('Способность уже использована');
      return { ok: false, error: 'Способность уже использована' };
    }
    if (!heroCanUseAbilityState(id)) {
      const left = heroAbilityCooldownLeft(id);
      flashHint('Способность перезаряжается');
      return {
        ok: false,
        error: left > 0 ? 'Способность перезаряжается' : 'Способность недоступна',
        cooldownLeft: left
      };
    }
    const hero = heroUnitOf(id);
    if (!hero) {
      flashHint('Герой пал');
      return { ok: false, error: 'Герой пал' };
    }
    const radius = Math.max(1, ab.radius || 5);
    const duration = Math.max(0.5, ab.duration || 6);
    let center = { x: hero.x, y: hero.y };
    if (ab.id === 'flame_breath') {
      center = bestDefenseCenter(hero, radius, ab.centerRange > 0 ? ab.centerRange : 5);
    } else if (ab.id === 'storm') {
      center = bestDefenseCenter(hero, ab.splashRadius > 0 ? ab.splashRadius : 2, radius);
    } else if (ab.id === 'falcon_volley') {
      center = { x: hero.x, y: hero.y };
    }
    const fx = {
      kind: ab.id,
      heroId: id,
      name: ab.name || id,
      color: ab.color || '#ffcf57',
      x: center.x,
      y: center.y,
      r: radius,
      dur: duration,
      until: S.clock + duration,
      seed: Math.random() * 1000
    };

    if (ab.id === 'bastion') {
      fx.follow = true;
      fx.bonus = 1 + (ab.allyDamageBonus > 0 ? ab.allyDamageBonus : 0.2);
      fx.shieldApplied = (hero.maxHp || 1) * (ab.shieldPct > 0 ? ab.shieldPct : 0.35);
      hero.shield = Math.max(hero.shield || 0, fx.shieldApplied);
      hero.bastionFx = fx;
    } else if (ab.id === 'falcon_volley') {
      const maxTargets = Math.max(1, ab.maxTargets | 0 || 5);
      const dmgPer = Math.max(1, (hero.dps || 100) * (ab.factor > 0 ? ab.factor : 2));
      const list = [];
      for (let i = 0; i < S.defenses.length; i++) {
        const d = S.defenses[i];
        if (d.destroyed) continue;
        if (Math.hypot(d.cx - hero.x, d.cy - hero.y) > radius + 0.3) continue;
        list.push(d);
      }
      list.sort((a, b) => (b.hp || 0) - (a.hp || 0));
      const picked = list.slice(0, maxTargets);
      if (!picked.length) {
        flashHint('Нет целей для залпа');
        return { ok: false, error: 'Нет целей' };
      }
      for (let i = 0; i < picked.length; i++) {
        const d = picked[i];
        damageBuilding(d, dmgPer, 'hero');
        addEffect('slash', d.cx, d.cy, 0.25, 16);
        addEffect('spark', d.cx, d.cy, 0.3, 18);
      }
      const extra = Math.max(0, maxTargets - picked.length);
      if (extra > 0) {
        let main = picked[0];
        for (let i = 0; i < picked.length; i++) {
          if (!picked[i].destroyed) { main = picked[i]; break; }
        }
        if (main && !main.destroyed) {
          damageBuilding(main, dmgPer * extra, 'hero');
          for (let i = 0; i < extra; i++) {
            addEffect('slash', main.cx + (Math.random() - 0.5) * 0.5,
              main.cy + (Math.random() - 0.5) * 0.5, 0.25, 14);
          }
        }
      }
      fx.visualOnly = true;
      fx.targets = picked.length;
      fx.extra = extra;
    } else if (ab.id === 'flame_breath') {
      fx.factor = ab.factor > 0 ? ab.factor : 2.6;
      fx.burnFactor = 0.35;
      fx.centerRange = ab.centerRange > 0 ? ab.centerRange : 5;
    } else if (ab.id === 'sun_slash') {
      fx.follow = true;
      fx.factor = ab.factor > 0 ? ab.factor : 2.4;
      fx.healPct = ab.healPct > 0 ? ab.healPct : 0.25;
      fx.healCap = (hero.maxHp || 1) * (ab.healCapPct > 0 ? ab.healCapPct : 0.3);
      fx.healed = 0;
    } else if (ab.id === 'storm') {
      fx.strikesLeft = Math.max(1, ab.strikes | 0 || 8);
      fx.interval = ab.interval > 0 ? ab.interval : 0.75;
      fx.nextStrikeAt = S.clock;
      fx.mainFactor = ab.mainFactor > 0 ? ab.mainFactor : 0.9;
      fx.splashFactor = ab.splashFactor > 0 ? ab.splashFactor : 0.45;
      fx.splashRadius = ab.splashRadius > 0 ? ab.splashRadius : 2;
      fx.strikesDone = 0;
    }

    S.heroAbility[id] = { used: true, at: S.clock, abilityId: ab.id };
    markHeroAbilityUsedState(id);
    S.heroFx.push(fx);
    updateHeroAbilities(0);
    addEffect('puff', fx.x, fx.y, 0.8, 34);
    addEffect('spark', fx.x, fx.y, 0.5, 24);
    sfx('magic');
    flashHint((ab.name || 'Способность') + '!');
    updateTray();
    return { ok: true, ability: ab, effect: fx };
  }

  function stormStrike(fx) {
    const owner = heroUnitOf(fx.heroId);
    if (!owner) return;
    const dps = owner.dps || 0;
    const list = [];
    for (let i = 0; i < S.defenses.length; i++) {
      const d = S.defenses[i];
      if (d.destroyed) continue;
      if (Math.hypot(d.cx - fx.x, d.cy - fx.y) > fx.r + 0.3) continue;
      list.push(d);
    }
    if (!list.length) return;
    let main = list[0], bestScore = -Infinity;
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      let n = 0;
      for (let k = 0; k < list.length; k++) {
        if (Math.hypot(list[k].cx - d.cx, list[k].cy - d.cy) <= fx.splashRadius + 0.2) n++;
      }
      const score = n * 100000 + (d.hp || 0);
      if (score > bestScore) { bestScore = score; main = d; }
    }
    const mainDmg = Math.max(1, dps * fx.mainFactor);
    damageBuilding(main, mainDmg, 'hero');
    S.lightningFx.push({ x: main.cx, y: main.cy, t: 0, dur: 0.45, seed: Math.random() * 1000 });
    addEffect('spark', main.cx, main.cy, 0.35, 22);
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (d === main || d.destroyed) continue;
      if (Math.hypot(d.cx - main.cx, d.cy - main.cy) > fx.splashRadius + 0.25) continue;
      damageBuilding(d, Math.max(1, dps * fx.splashFactor), 'hero');
      addEffect('spark', d.cx, d.cy, 0.3, 16);
    }
  }

  function updateHeroAbilities(dt) {
    for (let i = 0; i < S.units.length; i++) {
      S.units[i].cryFactor = 0;
      S.units[i].bastionFactor = 0;
    }
    updateHeroBurns(dt);
    if (!S.heroFx.length) return;
    const keep = [];
    for (let i = 0; i < S.heroFx.length; i++) {
      const fx = S.heroFx[i];
      if (S.clock >= fx.until) {
        if (fx.kind === 'bastion') {
          const h = heroUnitOf(fx.heroId);
          if (h && h.bastionFx === fx) { h.shield = 0; h.bastionFx = null; }
        }
        continue;
      }
      const owner = heroUnitOf(fx.heroId);
      if ((fx.kind === 'bastion' || fx.kind === 'sun_slash') && !owner) {
        if (fx.kind === 'bastion') {
          const h = S.units.find(u => u.id === fx.heroId && !u.dead && !isDefenderUnit(u));
          if (h && h.bastionFx === fx) { h.shield = 0; h.bastionFx = null; }
        }
        continue;
      }
      keep.push(fx);
      if (fx.kind === 'bastion') {
        fx.x = owner.x; fx.y = owner.y;
        for (let k = 0; k < S.units.length; k++) {
          const u = S.units[k];
          if (u.dead || isDefenderUnit(u)) continue;
          if (Math.hypot(u.x - fx.x, u.y - fx.y) > fx.r + 0.2) continue;
          u.bastionFactor = Math.max(u.bastionFactor || 0, fx.bonus || 1.2);
        }
      } else if (fx.kind === 'falcon_volley') {
        if (dt > 0 && Math.random() < dt * 5) {
          const a = Math.random() * TAU;
          const rr = Math.random() * fx.r;
          addEffect('slash', fx.x + Math.cos(a) * rr, fx.y + Math.sin(a) * rr, 0.22, 12);
        }
      } else if (fx.kind === 'flame_breath') {
        const dps = owner ? (owner.dps || 0) : 0;
        const burnDps = dps * fx.burnFactor;
        const lists = [S.buildings, S.walls];
        for (let li = 0; li < lists.length; li++) {
          const arr = lists[li] || [];
          for (let k = 0; k < arr.length; k++) {
            const b = arr[k];
            if (!b || b.destroyed) continue;
            if (rectDist(fx.x, fx.y, b) > fx.r + 0.2) continue;
            damageBuilding(b, dps * fx.factor * dt, 'hero');
            if (!b.destroyed) applyHeroBurn(b, burnDps, S.clock + 3);
          }
        }
        if (dt > 0 && Math.random() < dt * 12) {
          const a = Math.random() * TAU;
          const rr = Math.sqrt(Math.random()) * fx.r;
          addEffect('puff', fx.x + Math.cos(a) * rr, fx.y + Math.sin(a) * rr, 0.55, 14);
          addEffect('spark', fx.x + Math.cos(a) * rr, fx.y + Math.sin(a) * rr, 0.3, 10);
        }
      } else if (fx.kind === 'sun_slash') {
        fx.x = owner.x; fx.y = owner.y;
        const dps = owner.dps || 0;
        let dealt = 0;
        for (let k = 0; k < S.defenses.length; k++) {
          const d = S.defenses[k];
          if (d.destroyed) continue;
          if (Math.hypot(d.cx - fx.x, d.cy - fx.y) > fx.r + 0.25) continue;
          dealt += damageBuilding(d, dps * fx.factor * dt, 'hero') || 0;
        }
        if (dealt > 0 && owner.hp < owner.maxHp && fx.healed < fx.healCap) {
          const heal = Math.min(dealt * fx.healPct, Math.max(0, fx.healCap - fx.healed));
          if (heal > 0) {
            owner.hp = Math.min(owner.maxHp, owner.hp + heal);
            fx.healed += heal;
          }
        }
        if (dt > 0 && Math.random() < dt * 8) {
          const a = Math.random() * TAU;
          const rr = fx.r * (0.35 + Math.random() * 0.65);
          addEffect('slash', fx.x + Math.cos(a) * rr, fx.y + Math.sin(a) * rr, 0.22, 14);
        }
      } else if (fx.kind === 'storm') {
        while (fx.strikesLeft > 0 && S.clock >= fx.nextStrikeAt) {
          stormStrike(fx);
          fx.strikesLeft--;
          fx.strikesDone = (fx.strikesDone || 0) + 1;
          fx.nextStrikeAt += fx.interval;
        }
      }
    }
    S.heroFx = keep;
  }

  /* ================= заклинания: данные ================= */
  function thNow() {
    try {
      if (Sky.State && typeof Sky.State.thLevel === 'function') return Sky.State.thLevel() | 0;
    } catch (e) { /* ignore */ }
    return 1;
  }

  function spellDefOf(id) {
    return (Sky.Data && Sky.Data.spells && Sky.Data.spells[id]) || null;
  }

  // Заклинание доступно в бою, если открыто по цитадели (фабрика нужна для варки).
  function spellUnlocked(id) {
    const d = spellDefOf(id);
    if (!d) return false;
    if ((d.unlockTH || 1) > thNow()) return false;
    try {
      if (Sky.State && typeof Sky.State.spellLevel === 'function' && Sky.State.spellLevel(id) > 0) return true;
    } catch (e) { /* ignore */ }
    // фабрику могли продать — купленное заклинание всё равно можно применять
    return true;
  }

  function spellStatsOf(id) {
    let st = null;
    try {
      if (Sky.State && typeof Sky.State.spellStats === 'function') st = Sky.State.spellStats(id);
    } catch (e) { st = null; }
    if (st) return st;
    const d = spellDefOf(id);
    if (!d || !d.levels || !d.levels.length) return null;
    // запасной вариант (фабрику продали): базовый уровень, без бонусов
    const ld = d.levels[0];
    return Object.assign({}, d, ld, { lvl: ld.lvl || 1 });
  }

  function spellLabel(id) {
    const d = spellDefOf(id);
    return (d && d.name) || id;
  }

  function spellColorOf(id) {
    const d = spellDefOf(id);
    return (d && d.color) || '#ffcf57';
  }

  function inSpellRadius(sp, x, y, extra) {
    const r = (sp.r || 2) + (extra || 0);
    return Math.hypot(x - sp.x, y - sp.y) <= r;
  }

  function spawnUnit(id, tx, ty) {
    const def = Sky.Data && Sky.Data.units && Sky.Data.units[id];
    if (!def) return null;
    const isHero = def.kind === 'hero';
    const st = isHero ? heroStats(id) : unitStats(id);
    if (!st) return null;
    const hp = Math.max(1, st.hp || 40);
    const wind = (Sky.State && Sky.State.wind) ? Sky.State.wind() : null;
    const flying = isFlying(id, def);
    const u = {
      id,
      def,
      level: st.lvl || 1,
      x: tx + 0.5 + (Math.random() - 0.5) * 0.5,
      y: ty + 0.5 + (Math.random() - 0.5) * 0.5,
      hp,
      maxHp: hp,
      dps: st.dps || 0,
      heal: st.healPerSec || 0,
      attackSpeed: st.attackSpeed > 0 ? st.attackSpeed : 1,
      range: Math.max(0.8, st.range || 0.5),
      speed: Math.max(0.35, (st.speed || 16) / 16),
      flying: flying,
      windFactor: flying && wind ? wind.air : 1,
      jumpWalls: !!(def && def.jumpWalls),
      jumpT: 0,
      jumpDur: 0,
      jumpCell: -1,
      role: roleOf(id, def),
      team: 'attacker',
      housing: isHero ? 0 : (def.housing || 1),
      target: null,
      path: null,
      pathT: 0,
      retargetT: 0,
      atkCd: 0.25,
      anim: 0,
      animTime: 0,
      hitT: 0,
      bob: Math.random() * 6,
      dead: false,
      face: 1,
      moveDir: 0,
      attackDir: 0,
      deathT: null,
      deathDir: 0
    };
    S.units.push(u);
    for (let i = 0; i < 3; i++) {
      addEffect('puff', u.x + (Math.random() - 0.5) * 0.5, u.y + (Math.random() - 0.5) * 0.5, 0.5, 12);
    }
    return u;
  }

  /* ================= защитные герои базы =================
     Отдельная команда 'defender' в общем S.units: держат зону у Зала
     героев, автоматически бьют подошедших атакующих и применяют
     способности по юнитам. В S.buildings/процент разрушения не входят. */
  const DEF_ABILITY_CD = {
    // Защитники применяют способности автоматически; кулдаун подобран так,
    // чтобы за 3-минутный бой способность срабатывала несколько раз, а не
    // каждые 15 секунд (иначе ТХ9-защита была бы непроходимой).
    bastion: 40,
    falcon_volley: 32,
    flame_breath: 36,
    sun_slash: 34,
    storm: 36
  };

  function defenderCellBlocked(x, y) {
    if (!S.grid) return false;
    const ix = clamp(Math.floor(x), 0, N - 1);
    const iy = clamp(Math.floor(y), 0, N - 1);
    if (S.grid.blocked && S.grid.blocked[iy * N + ix]) return true;
    if (S.grid.wallRef) {
      const w = S.grid.wallRef[iy * N + ix];
      if (w && !w.destroyed) return true;
    }
    return false;
  }

  function findDefenderSpawnCell(homeX, homeY, preferX, preferY) {
    function okCell(x, y) {
      if (x < 2 || y < 2 || x >= N - 2 || y >= N - 2) return false;
      return !defenderCellBlocked(x + 0.5, y + 0.5);
    }
    if (isFinite(preferX) && isFinite(preferY)) {
      const px = Math.round(preferX), py = Math.round(preferY);
      if (okCell(px, py)) return { x: px, y: py };
    }
    const cx = clamp(Math.floor(homeX), 2, N - 3);
    const cy = clamp(Math.floor(homeY), 2, N - 3);
    for (let r = 1; r <= 8; r++) {
      for (let y = cy - r; y <= cy + r; y++) {
        for (let x = cx - r; x <= cx + r; x++) {
          if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== r) continue;
          if (okCell(x, y)) return { x: x, y: y };
        }
      }
    }
    return { x: cx, y: cy };
  }

  function spawnDefenderHero(entry, home, index) {
    if (!entry || typeof entry.id !== 'string') return null;
    const def = Sky.Data && Sky.Data.units && Sky.Data.units[entry.id];
    if (!def || def.kind !== 'hero') return null;
    const levels = def.levels || [];
    const lvl = clamp(Math.round(Number(entry.level) || 1), 1, Math.max(1, levels.length));
    const ld = levels[lvl - 1] || levels[0] || {};
    const hp = Math.max(1, Math.round(ld.hp || def.hp || 200));
    const cell = findDefenderSpawnCell(home.x, home.y, Number(entry.x), Number(entry.y));
    const x = cell.x + 0.5, y = cell.y + 0.5;
    const flying = isFlying(entry.id, def);
    const range = Math.max(0.8, def.range || 0.5);
    const leash = range >= 4 ? 4.5 : range >= 2.5 ? 4.2 : 3.9;
    const u = {
      id: entry.id,
      def: def,
      level: lvl,
      team: 'defender',
      isDefender: true,
      x: x,
      y: y,
      w: 0,
      h: 0,
      cx: x,
      cy: y,
      homeX: home.x,
      homeY: home.y,
      leash: leash,
      hp: hp,
      maxHp: hp,
      dps: ld.dps || def.dps || 0,
      heal: 0,
      attackSpeed: def.attackSpeed > 0 ? def.attackSpeed : 1,
      range: range,
      speed: Math.max(0.35, (def.speed || 16) / 16),
      flying: flying,
      windFactor: 1,
      jumpWalls: false,
      jumpT: 0,
      jumpDur: 0,
      jumpCell: -1,
      role: roleOf(entry.id, def),
      housing: 0,
      target: null,
      path: null,
      pathT: 0,
      retargetT: 0.2,
      atkCd: 0.35 + (index || 0) * 0.08,
      anim: 0,
      animTime: 0,
      hitT: 0,
      bob: Math.random() * 6,
      dead: false,
      face: 1,
      moveDir: 0,
      attackDir: 0,
      deathT: null,
      deathDir: 0,
      shield: 0,
      shieldUntil: 0,
      abilityReadyAt: 0.7 + (index || 0) * 0.15,
      abilityUses: 0,
      shotCount: 0
    };
    S.units.push(u);
    return u;
  }

  function spawnDefenderHeroes(enemy) {
    const list = (enemy && Array.isArray(enemy.heroes)) ? enemy.heroes : [];
    if (!list.length) return 0;
    let hall = null;
    for (let i = 0; i < S.buildings.length; i++) {
      const b = S.buildings[i];
      if (!b.destroyed && b.type === 'heroes_hall') { hall = b; break; }
    }
    if (!hall) return 0;
    const home = { x: hall.cx, y: hall.cy };
    const seen = Object.create(null);
    let made = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || typeof e.id !== 'string' || seen[e.id]) continue;
      const def = Sky.Data && Sky.Data.units && Sky.Data.units[e.id];
      if (!def || def.kind !== 'hero') continue;
      seen[e.id] = 1;
      const u = spawnDefenderHero(e, home, made);
      if (u) made++;
    }
    return made;
  }

  /* Подкрепления из Небесной крепости/замка клана: обычные troop-юниты,
     защищают базу рядом с крепостью наравне с героями. */
  function spawnDefenderTroops(enemy) {
    const list = (enemy && Array.isArray(enemy.clanTroops)) ? enemy.clanTroops : [];
    if (!list.length) return 0;
    let castle = null;
    for (let i = 0; i < S.buildings.length; i++) {
      const b = S.buildings[i];
      if (b && !b.destroyed &&
          (b.type === 'sky_fortress' || b.type === 'clan_castle')) {
        castle = b;
        break;
      }
    }
    if (!castle) return 0;
    const home = {
      x: isFinite(castle.cx) ? castle.cx : castle.x + (castle.w || 1) / 2,
      y: isFinite(castle.cy) ? castle.cy : castle.y + (castle.h || 1) / 2
    };
    const unitTable = (Sky.Data && Sky.Data.units) || {};
    const MAX_TROOPS = 40;
    const taken = Object.create(null);
    let made = 0;
    for (let i = 0; i < list.length && made < MAX_TROOPS; i++) {
      const entry = list[i];
      if (!entry || typeof entry.id !== 'string') continue;
      const def = unitTable[entry.id];
      if (!def || def.kind !== 'troop') continue;
      const rawCount = Math.floor(Number(entry.count));
      if (!isFinite(rawCount) || rawCount < 1) continue;
      const count = Math.min(clamp(rawCount, 1, 40), MAX_TROOPS - made);
      if (count <= 0) continue;
      const levels = Array.isArray(def.levels) ? def.levels : [];
      const lvl = clamp(Math.round(Number(entry.level) || 1), 1, Math.max(1, levels.length));
      const ld = levels[lvl - 1] || levels[0] || {};
      const hp = Math.max(1, Math.round(Number(ld.hp || def.hp) || 100));
      const dps = ld.dps || def.dps || 10;
      const heal = ld.healPerSec || def.heal || 0;
      const attackSpeed = def.attackSpeed > 0 ? def.attackSpeed : 1;
      const range = Math.max(0.8, def.range || 0.5);
      const speed = Math.max(0.35, (def.speed || 16) / 16);
      const flying = isFlying(entry.id, def);
      const role = roleOf(entry.id, def);
      for (let k = 0; k < count && made < MAX_TROOPS; k++) {
        const idx = made;
        let cell = null;
        const base = (idx * 2.399963229728653) % TAU;
        for (let attempt = 0; attempt < 24; attempt++) {
          const ang = base + attempt * (Math.PI / 12);
          const rad = 2.5 + (attempt % 4) * 0.5;
          const cand = findDefenderSpawnCell(
            home.x, home.y,
            home.x + Math.cos(ang) * rad,
            home.y + Math.sin(ang) * rad
          );
          const key = cand.x + ',' + cand.y;
          if (taken[key]) continue;
          taken[key] = 1;
          cell = cand;
          break;
        }
        if (!cell) {
          cell = findDefenderSpawnCell(home.x, home.y);
          taken[cell.x + ',' + cell.y] = 1;
        }
        const x = cell.x + 0.5, y = cell.y + 0.5;
        const u = {
          id: entry.id,
          def: def,
          level: lvl,
          team: 'defender',
          isDefender: true,
          x: x,
          y: y,
          w: 0,
          h: 0,
          cx: x,
          cy: y,
          homeX: home.x,
          homeY: home.y,
          leash: 4.8,
          hp: hp,
          maxHp: hp,
          dps: dps,
          heal: heal,
          attackSpeed: attackSpeed,
          range: range,
          speed: speed,
          flying: flying,
          windFactor: 1,
          jumpWalls: def.jumpWalls === true,
          jumpT: 0,
          jumpDur: 0,
          jumpCell: -1,
          role: role,
          housing: 0,
          target: null,
          path: null,
          pathT: 0,
          retargetT: 0.2,
          atkCd: 0.35 + idx * 0.08,
          anim: 0,
          animTime: 0,
          hitT: 0,
          bob: Math.random() * 6,
          dead: false,
          face: 1,
          moveDir: 0,
          attackDir: 0,
          deathT: null,
          deathDir: 0,
          shield: 0,
          shieldUntil: 0,
          abilityReadyAt: 0,
          abilityUses: 0,
          shotCount: 0
        };
        S.units.push(u);
        made++;
      }
    }
    return made;
  }

  function countAttackersWithin(x, y, r, source) {
    let n = 0;
    for (let i = 0; i < S.units.length; i++) {
      const a = S.units[i];
      if (!a || a.dead || isDefenderUnit(a)) continue;
      if (source && !canDefenderHitUnit(source, a)) continue;
      if (Math.hypot(a.x - x, a.y - y) <= r + 0.2) n++;
    }
    return n;
  }

  function bestAttackerClusterCenter(hero, radius, maxDist) {
    const hx = hero ? hero.x : N / 2;
    const hy = hero ? hero.y : N / 2;
    const maxD = maxDist > 0 ? maxDist : Infinity;
    let best = null, bestScore = -Infinity;
    for (let i = 0; i < S.units.length; i++) {
      const a = S.units[i];
      if (!a || a.dead || isDefenderUnit(a)) continue;
      if (hero && !canDefenderHitUnit(hero, a)) continue;
      const dist = Math.hypot(a.x - hx, a.y - hy);
      if (dist > maxD) continue;
      let n = 0;
      for (let k = 0; k < S.units.length; k++) {
        const e = S.units[k];
        if (!e || e.dead || isDefenderUnit(e)) continue;
        if (hero && !canDefenderHitUnit(hero, e)) continue;
        if (Math.hypot(e.x - a.x, e.y - a.y) <= radius + 0.1) n++;
      }
      const score = n * 100 - dist;
      if (score > bestScore) { bestScore = score; best = { x: a.x, y: a.y }; }
    }
    return best;
  }

  function defenderStormStrike(fx) {
    const src = fx.owner || null;
    if (fx.owner && fx.owner.dead) return;
    const list = [];
    for (let i = 0; i < S.units.length; i++) {
      const a = S.units[i];
      if (!a || a.dead || isDefenderUnit(a)) continue;
      if (src && !canDefenderHitUnit(src, a)) continue;
      if (Math.hypot(a.x - fx.x, a.y - fx.y) > fx.r + 0.3) continue;
      list.push(a);
    }
    if (!list.length) return;
    let main = list[0], bestScore = -Infinity;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      let n = 0;
      for (let k = 0; k < list.length; k++) {
        if (Math.hypot(list[k].x - a.x, list[k].y - a.y) <= fx.splashRadius + 0.2) n++;
      }
      const score = n * 100000 + (a.hp || 0);
      if (score > bestScore) { bestScore = score; main = a; }
    }
    const dps = fx.dps || 0;
    damageUnit(main, Math.max(1, dps * fx.mainFactor), 'hero');
    S.lightningFx.push({ x: main.x, y: main.y, t: 0, dur: 0.45, seed: Math.random() * 1000 });
    addEffect('spark', main.x, main.y, 0.35, 22);
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a === main || a.dead) continue;
      if (Math.hypot(a.x - main.x, a.y - main.y) > fx.splashRadius + 0.25) continue;
      damageUnit(a, Math.max(1, dps * fx.splashFactor), 'hero');
      addEffect('spark', a.x, a.y, 0.3, 16);
    }
    sfx('lightning_rod');
  }

  function activateDefenderAbility(u, ab) {
    if (!u || u.dead || !ab) return false;
    const id = ab.id;
    const radius = Math.max(1, ab.radius || 5);
    const duration = Math.max(0.5, ab.duration || 6);
    const seed = Math.random() * 1000;
    if (id === 'bastion') {
      const fx = {
        kind: 'bastion', owner: u, heroId: u.id, x: u.x, y: u.y,
        r: radius, color: ab.color || '#e0a030', dur: duration,
        until: S.clock + duration, seed: seed,
        bonus: 1 + (ab.allyDamageBonus > 0 ? ab.allyDamageBonus : 0.2)
      };
      const sh = (u.maxHp || 1) * (ab.shieldPct > 0 ? ab.shieldPct : 0.35);
      u.shield = Math.max(u.shield || 0, sh);
      u.shieldUntil = fx.until;
      u.bastionFx = fx;
      S.defenderFx.push(fx);
      addEffect('puff', u.x, u.y, 0.8, 34);
      addEffect('spark', u.x, u.y, 0.5, 24);
      sfx('magic');
    } else if (id === 'falcon_volley') {
      const maxTargets = Math.max(1, ab.maxTargets | 0 || 5);
      const dmgPer = Math.max(1, (u.dps || 0) * (ab.factor > 0 ? ab.factor : 2));
      const list = [];
      for (let i = 0; i < S.units.length; i++) {
        const a = S.units[i];
        if (!a || a.dead || isDefenderUnit(a) || !canDefenderHitUnit(u, a)) continue;
        if (Math.hypot(a.x - u.x, a.y - u.y) > radius + 0.3) continue;
        list.push(a);
      }
      list.sort((a, b) => (b.hp || 0) - (a.hp || 0));
      const picked = list.slice(0, maxTargets);
      if (!picked.length) return false;
      for (let i = 0; i < picked.length; i++) {
        const a = picked[i];
        damageUnit(a, dmgPer, 'hero');
        addEffect('slash', a.x, a.y, 0.25, 16);
        addEffect('spark', a.x, a.y, 0.3, 18);
      }
      const extra = Math.max(0, maxTargets - picked.length);
      if (extra > 0) {
        let main = null;
        for (let i = 0; i < picked.length; i++) {
          if (!picked[i].dead) { main = picked[i]; break; }
        }
        if (main) {
          damageUnit(main, dmgPer * extra, 'hero');
          for (let i = 0; i < extra; i++) {
            addEffect('slash', main.x + (Math.random() - 0.5) * 0.5,
              main.y + (Math.random() - 0.5) * 0.5, 0.25, 14);
          }
        }
      }
      S.defenderFx.push({
        kind: 'falcon_volley', owner: u, x: u.x, y: u.y, r: radius,
        color: ab.color || '#7fd6c2', dur: 0.6, until: S.clock + 0.6, seed: seed
      });
      addEffect('spark', u.x, u.y, 0.4, 20);
      sfx('bow');
    } else if (id === 'flame_breath') {
      const centerRange = ab.centerRange > 0 ? ab.centerRange : 5;
      const center = bestAttackerClusterCenter(u, radius, centerRange);
      if (!center) return false;
      S.defenderFx.push({
        kind: 'flame_breath', owner: u, x: center.x, y: center.y,
        r: radius, color: ab.color || '#ff7a3c', dur: duration,
        until: S.clock + duration, seed: seed,
        factor: ab.factor > 0 ? ab.factor : 2.6,
        burnFactor: 0.35,
        dps: u.dps || 0
      });
      addEffect('puff', center.x, center.y, 0.8, 34);
      addEffect('spark', center.x, center.y, 0.5, 24);
      sfx('magic');
    } else if (id === 'sun_slash') {
      S.defenderFx.push({
        kind: 'sun_slash', owner: u, x: u.x, y: u.y, r: radius,
        color: ab.color || '#ffcf57', dur: duration, until: S.clock + duration,
        seed: seed, factor: ab.factor > 0 ? ab.factor : 2.4,
        dps: u.dps || 0,
        healPct: ab.healPct > 0 ? ab.healPct : 0.25,
        healCap: (u.maxHp || 1) * (ab.healCapPct > 0 ? ab.healCapPct : 0.3),
        healed: 0, follow: true
      });
      addEffect('puff', u.x, u.y, 0.8, 34);
      addEffect('spark', u.x, u.y, 0.5, 24);
      sfx('magic');
    } else if (id === 'storm') {
      const fx = {
        kind: 'storm', owner: u, x: u.x, y: u.y, r: radius,
        color: ab.color || '#9a7cff', dur: duration, until: S.clock + duration,
        seed: seed,
        strikesLeft: Math.max(1, ab.strikes | 0 || 8),
        interval: ab.interval > 0 ? ab.interval : 0.75,
        nextStrikeAt: S.clock,
        mainFactor: ab.mainFactor > 0 ? ab.mainFactor : 0.9,
        splashFactor: ab.splashFactor > 0 ? ab.splashFactor : 0.45,
        splashRadius: ab.splashRadius > 0 ? ab.splashRadius : 2,
        strikesDone: 0,
        dps: u.dps || 0
      };
      S.defenderFx.push(fx);
      defenderStormStrike(fx);
      fx.strikesLeft--;
      fx.strikesDone++;
      fx.nextStrikeAt = S.clock + fx.interval;
      addEffect('spark', u.x, u.y, 0.5, 22);
    } else {
      return false;
    }
    u.abilityReadyAt = S.clock + (DEF_ABILITY_CD[id] || 15);
    u.abilityUses = (u.abilityUses || 0) + 1;
    return true;
  }

  function maybeUseDefenderAbility(u) {
    if (!u || u.dead || S.clock < u.abilityReadyAt) return false;
    const ab = u.def && u.def.ability;
    if (!ab) return false;
    const r = Math.max(1, ab.radius || 5);
    if (ab.id === 'bastion') {
      if (!countAttackersWithin(u.x, u.y, r, u) &&
          !(u.hp < u.maxHp * 0.55 && countAttackersWithin(u.x, u.y, r + 2, u) > 0)) return false;
    } else if (ab.id === 'falcon_volley' || ab.id === 'storm') {
      if (!countAttackersWithin(u.x, u.y, r, u)) return false;
    } else if (ab.id === 'flame_breath') {
      const centerRange = ab.centerRange > 0 ? ab.centerRange : 5;
      if (!bestAttackerClusterCenter(u, r, centerRange)) return false;
    } else if (ab.id === 'sun_slash') {
      if (!countAttackersWithin(u.x, u.y, r, u)) return false;
    } else {
      return false;
    }
    return activateDefenderAbility(u, ab);
  }

  function updateDefenderFx(dt) {
    if (!S.defenderFx.length) return;
    const keep = [];
    for (let i = 0; i < S.defenderFx.length; i++) {
      const fx = S.defenderFx[i];
      const owner = fx.owner;
      if (S.clock >= fx.until) {
        if (fx.kind === 'bastion' && owner && owner.bastionFx === fx) {
          owner.shield = 0;
          owner.bastionFx = null;
        }
        continue;
      }
      if (fx.kind === 'bastion') {
        if (!owner || owner.dead) {
          if (owner && owner.bastionFx === fx) { owner.shield = 0; owner.bastionFx = null; }
          continue;
        }
        fx.x = owner.x; fx.y = owner.y;
      } else if (fx.kind === 'flame_breath') {
        if (!owner || owner.dead) continue;
        const dps = fx.dps || 0;
        const burnDps = dps * (fx.burnFactor || 0.35);
        for (let k = 0; k < S.units.length; k++) {
          const a = S.units[k];
          if (!a || a.dead || isDefenderUnit(a)) continue;
          if (owner && !canDefenderHitUnit(owner, a)) continue;
          if (Math.hypot(a.x - fx.x, a.y - fx.y) > fx.r + 0.2) continue;
          if (dt > 0) damageUnit(a, dps * fx.factor * dt, 'hero');
          if (!a.dead) applyHeroBurn(a, burnDps, S.clock + 3);
        }
        if (dt > 0 && Math.random() < dt * 10) {
          const ang = Math.random() * TAU;
          const rr = Math.sqrt(Math.random()) * fx.r;
          addEffect('puff', fx.x + Math.cos(ang) * rr, fx.y + Math.sin(ang) * rr, 0.55, 14);
          addEffect('spark', fx.x + Math.cos(ang) * rr, fx.y + Math.sin(ang) * rr, 0.3, 10);
        }
      } else if (fx.kind === 'sun_slash') {
        if (!owner || owner.dead) continue;
        fx.x = owner.x; fx.y = owner.y;
        const dps = owner.dps || fx.dps || 0;
        let dealt = 0;
        for (let k = 0; k < S.units.length; k++) {
          const a = S.units[k];
          if (!a || a.dead || isDefenderUnit(a)) continue;
          if (!canDefenderHitUnit(owner, a)) continue;
          if (Math.hypot(a.x - fx.x, a.y - fx.y) > fx.r + 0.25) continue;
          if (dt > 0) dealt += damageUnit(a, dps * fx.factor * dt, 'hero') || 0;
        }
        if (dealt > 0 && owner.hp < owner.maxHp && fx.healed < fx.healCap) {
          const heal = Math.min(dealt * fx.healPct, Math.max(0, fx.healCap - fx.healed));
          if (heal > 0) {
            owner.hp = Math.min(owner.maxHp, owner.hp + heal);
            fx.healed += heal;
          }
        }
        if (dt > 0 && Math.random() < dt * 8) {
          const ang = Math.random() * TAU;
          const rr = fx.r * (0.35 + Math.random() * 0.65);
          addEffect('slash', fx.x + Math.cos(ang) * rr, fx.y + Math.sin(ang) * rr, 0.22, 14);
        }
      } else if (fx.kind === 'storm') {
        if (!owner || owner.dead) continue;
        while (fx.strikesLeft > 0 && S.clock >= fx.nextStrikeAt) {
          defenderStormStrike(fx);
          fx.strikesLeft--;
          fx.strikesDone = (fx.strikesDone || 0) + 1;
          fx.nextStrikeAt += fx.interval;
        }
      }
      keep.push(fx);
    }
    S.defenderFx = keep;
  }

  function applyDefenderAttackPassives(u, t, dmg, crit) {
    if (!u || !u.def || !t || t.dead) return;
    const p = u.def.passive || {};
    if (crit) addEffect('spark', t.x, t.y, 0.35, 22);
    if (p.id === 'heat') {
      const dps = (u.dps || 0) * (p.burnFactor > 0 ? p.burnFactor : 0.35);
      applyHeroBurn(t, dps, S.clock + (p.burnDuration > 0 ? p.burnDuration : 3));
    } else if (p.id === 'chain_lightning') {
      const jumpR = p.jumpRadius > 0 ? p.jumpRadius : 3;
      const factors = Array.isArray(p.jumps) && p.jumps.length ? p.jumps : [0.45, 0.25];
      const near = [];
      for (let i = 0; i < S.units.length; i++) {
        const d = S.units[i];
        if (!d || d === t || d.dead || isDefenderUnit(d)) continue;
        if (!canDefenderHitUnit(u, d)) continue;
        const dist = Math.hypot(d.x - t.x, d.y - t.y);
        if (dist <= jumpR + 0.25) near.push({ u: d, dist });
      }
      near.sort((a, c) => a.dist - c.dist);
      for (let i = 0; i < near.length && i < factors.length; i++) {
        const d = near[i].u;
        const jdmg = Math.max(1, dmg * factors[i]);
        damageUnit(d, jdmg, 'hero');
        S.lightningFx.push({ x: d.x, y: d.y, t: 0, dur: 0.32, seed: Math.random() * 1000 });
        addEffect('spark', d.x, d.y, 0.3, 16);
      }
    }
  }

  function defenderAttack(u, t) {
    if (!u || u.dead || u.atkCd > 0 || !t || t.dead || !canDefenderHitUnit(u, t)) return;
    u.atkCd = attackCooldownFor(u, u.attackSpeed);
    u.anim = 0.42;
    u.attackDir = Math.atan2(t.y - u.y, t.x - u.x);
    u.moveDir = u.attackDir;
    u.face = Math.cos(u.attackDir) >= 0 ? 1 : -1;
    let dmg = Math.max(1, u.dps * u.attackSpeed * unitDamageMult(u) * cryMult(u) * bastionMult(u));
    let crit = false;
    const passive = u.def && u.def.passive;
    if (passive && passive.id === 'deadeye') {
      u.shotCount = (u.shotCount || 0) + 1;
      const every = passive.every > 0 ? passive.every : 4;
      if (u.shotCount % every === 0) {
        dmg *= passive.critMult > 0 ? passive.critMult : 2.2;
        crit = true;
      }
    }
    const ranged = u.range > 1.1 || (u.def.projectile && u.def.projectile !== 'none');
    if (ranged) {
      const kind = (u.def && u.def.projectile) || 'stone';
      spawnProjectile(kind, { x: u.x, y: u.y }, { x: t.x, y: t.y }, {
        dmg: dmg,
        target: t,
        targetType: 'unit',
        splash: 0,
        fromDefense: false,
        fromDefender: true
      });
    } else {
      damageUnit(t, dmg, 'unit');
      addEffect('slash', t.x, t.y, 0.16, 10);
    }
    applyDefenderAttackPassives(u, t, dmg, crit);
    sfx(unitSfxName(u, 'attack'));
  }

  function defenderPickTarget(u, acquireR) {
    let best = null, bd = Infinity;
    for (let i = 0; i < S.units.length; i++) {
      const a = S.units[i];
      if (!a || a.dead || isDefenderUnit(a)) continue;
      if (!canDefenderHitUnit(u, a)) continue;
      const dh = Math.hypot(a.x - u.homeX, a.y - u.homeY);
      if (dh > acquireR + 0.4) continue;
      const dd = Math.hypot(a.x - u.x, a.y - u.y);
      if (dd < bd) { bd = dd; best = a; }
    }
    return best;
  }

  function defenderMoveToward(u, tx, ty, dt) {
    if (!(dt > 0)) return false;
    const dx = tx - u.x, dy = ty - u.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-4) return false;
    const step = Math.min(d, u.speed * moveMult(u) * dt);
    let nx = u.x + dx / d * step;
    let ny = u.y + dy / d * step;
    const hdx = nx - u.homeX, hdy = ny - u.homeY;
    const hd = Math.hypot(hdx, hdy);
    if (u.leash > 0 && hd > u.leash) {
      nx = u.homeX + hdx / hd * u.leash;
      ny = u.homeY + hdy / hd * u.leash;
    }
    if (!u.flying && defenderCellBlocked(nx, ny)) {
      if (!defenderCellBlocked(u.x, ny)) nx = u.x;
      else if (!defenderCellBlocked(nx, u.y)) ny = u.y;
      else { nx = u.x; ny = u.y; }
    }
    nx = clamp(nx, 0.3, N - 0.3);
    ny = clamp(ny, 0.3, N - 0.3);
    const moved = Math.hypot(nx - u.x, ny - u.y) > 1e-4;
    u.x = nx; u.y = ny; u.cx = u.x; u.cy = u.y;
    if (moved) {
      u.face = dx >= 0 ? 1 : -1;
      u.moveDir = Math.atan2(dy, dx);
      u.wasMoving = true;
    }
    return moved;
  }

  function updateDefenderHero(u, dt) {
    u.cx = u.x; u.cy = u.y;
    if (u.shieldUntil > 0 && S.clock >= u.shieldUntil) {
      u.shield = 0;
      u.shieldUntil = 0;
    }
    let bf = 0;
    for (let i = 0; i < S.defenderFx.length; i++) {
      const fx = S.defenderFx[i];
      if (fx.kind !== 'bastion' || S.clock >= fx.until) continue;
      if (!fx.owner || fx.owner.dead) continue;
      if (Math.hypot(u.x - fx.x, u.y - fx.y) > fx.r + 0.2) continue;
      if ((fx.bonus || 1.2) > bf) bf = fx.bonus || 1.2;
    }
    u.bastionFactor = bf;
    const acquireR = u.leash + Math.min(u.range, 3.0);
    if (u.retargetT <= 0 || targetLost(u.target)) {
      u.retargetT = 0.4;
      if (u.target && !targetLost(u.target)) {
        const dh = Math.hypot(u.target.x - u.homeX, u.target.y - u.homeY);
        if (dh > acquireR + 1.4) u.target = null;
      }
      if (!u.target || targetLost(u.target)) u.target = defenderPickTarget(u, acquireR);
    }
    maybeUseDefenderAbility(u);
    if (u.target && targetLost(u.target)) u.target = null;
    const t = u.target;
    if (t) {
      const d = Math.hypot(t.x - u.x, t.y - u.y);
      if (d <= u.range + 0.15) defenderAttack(u, t);
      else defenderMoveToward(u, t.x, t.y, dt);
    } else {
      const dh = Math.hypot(u.homeX - u.x, u.homeY - u.y);
      if (dh > 0.9) defenderMoveToward(u, u.homeX, u.homeY, dt);
      else {
        u.wasMoving = false;
        u.moveDir = u.face < 0 ? Math.PI : 0;
      }
    }
  }

  /* ================= временные войска (призывы и клоны) ================= */
  function tempUnitCount() {
    let n = 0;
    for (let i = 0; i < S.units.length; i++) {
      if (S.units[i].temporary) n++;
    }
    return n;
  }

  function tempUnitDef(kind) {
    if (kind === 'skeleton') {
      return {
        id: 'spell_skeleton', name: 'Скелет', kind: 'troop', role: 'melee',
        housing: 0, targets: 'ground', speed: 22, attackSpeed: 1.1, range: 0.45,
        projectile: 'none', color: '#e8e4d4', flying: false, temporary: true
      };
    }
    return {
      id: 'spell_bat', name: 'Нетопырь', kind: 'troop', role: 'melee',
      housing: 0, targets: 'ground', speed: 34, attackSpeed: 1.0, range: 0.5,
      projectile: 'none', color: '#5a4a72', flying: true, temporary: true
    };
  }

  function tempUnitStats(kind, st) {
    st = st || {};
    const lvl = Math.max(1, (st.lvl | 0) || 1);
    const scale = 1 + (lvl - 1) * 0.16;
    const common = {
      attackSpeed: numOr(st.attackSpeed, kind === 'skeleton' ? 1.1 : 1.0),
      speed: numOr(st.speed, kind === 'skeleton' ? 22 : 34),
      range: numOr(st.range, kind === 'skeleton' ? 0.45 : 0.5),
      healPerSec: 0
    };
    if (kind === 'skeleton') {
      common.hp = numOr(st.summonHp, numOr(st.unitHp, numOr(st.hp, Math.round(58 * scale))));
      common.dps = numOr(st.summonDps, numOr(st.unitDps, numOr(st.dps, Math.round(15 * scale))));
    } else {
      common.hp = numOr(st.summonHp, numOr(st.unitHp, numOr(st.hp, Math.round(38 * scale))));
      common.dps = numOr(st.summonDps, numOr(st.unitDps, numOr(st.dps, Math.round(13 * scale))));
    }
    return common;
  }

  function tempSpreadPoint(cx, cy, radius) {
    const a = Math.random() * TAU;
    const rr = Math.random() * radius;
    return {
      x: clamp(cx + Math.cos(a) * rr, 0.3, N - 0.3),
      y: clamp(cy + Math.sin(a) * rr, 0.3, N - 0.3)
    };
  }

  function spawnTempUnit(kind, cx, cy, st, expiresAt, spread) {
    if (tempUnitCount() >= TEMP_CAPS.maxUnits) return null;
    const def = tempUnitDef(kind);
    const stats = tempUnitStats(kind, st);
    const pos = tempSpreadPoint(cx, cy, spread == null ? 1.1 : spread);
    const hp = Math.max(1, Math.round(stats.hp));
    const u = {
      id: def.id,
      def,
      level: Math.max(1, (st && st.lvl | 0) || 1),
      x: pos.x,
      y: pos.y,
      hp,
      maxHp: hp,
      dps: stats.dps,
      heal: 0,
      attackSpeed: stats.attackSpeed > 0 ? stats.attackSpeed : 1,
      range: Math.max(0.8, stats.range || 0.5),
      speed: Math.max(0.35, (stats.speed || 20) / 16),
      flying: kind === 'bat',
      jumpWalls: false,
      jumpT: 0,
      jumpDur: 0,
      jumpCell: -1,
      role: roleOf(def.id, def),
      team: 'attacker',
      housing: 0,
      target: null,
      path: null,
      pathT: 0,
      retargetT: 0,
      atkCd: 0.2 + Math.random() * 0.3,
      anim: 0,
      animTime: 0,
      hitT: 0,
      bob: Math.random() * 6,
      dead: false,
      face: 1,
      moveDir: 0,
      attackDir: 0,
      deathT: null,
      deathDir: 0,
      temporary: true,
      tempKind: kind,
      expiresAt: expiresAt
    };
    S.units.push(u);
    addEffect('puff', u.x, u.y, 0.55, 13);
    addEffect('spark', u.x, u.y, 0.45, 9);
    return u;
  }

  function summonBones(x, y, st) {
    st = st || {};
    const duration = Math.max(2, numOr(st.duration, 20));
    const want = Math.max(1, (st.count | 0) || 5);
    const room = Math.max(0, TEMP_CAPS.maxUnits - tempUnitCount());
    const count = Math.min(want, room);
    const expiresAt = S.clock + duration;
    const made = [];
    for (let i = 0; i < count; i++) {
      const u = spawnTempUnit('skeleton', x, y, st, expiresAt, 1.25);
      if (u) made.push(u);
    }
    if (made.length) sfx('magic');
    return made;
  }

  function summonBats(x, y, st) {
    st = st || {};
    const duration = Math.max(2, numOr(st.duration, 20));
    const want = Math.max(1, (st.count | 0) || 6);
    const room = Math.max(0, TEMP_CAPS.maxUnits - tempUnitCount());
    const count = Math.min(want, room);
    const expiresAt = S.clock + duration;
    const made = [];
    for (let i = 0; i < count; i++) {
      const u = spawnTempUnit('bat', x, y, st, expiresAt, 1.7);
      if (u) made.push(u);
    }
    if (made.length) sfx('magic');
    return made;
  }

  function cloneableUnit(u) {
    if (!u || u.dead || u.temporary || u.clone || isDefenderUnit(u)) return false;
    if (u.role === 'tselitel') return false;
    if (S.heroSet && S.heroSet[u.id]) return false;
    if (u.def && (u.def.kind === 'hero' || u.def.kind === 'support')) return false;
    return true;
  }

  function cloneUnitFrom(src, st, expiresAt) {
    if (!src || src.dead) return null;
    if (tempUnitCount() >= TEMP_CAPS.maxUnits) return null;
    // Клонируем текущую долю HP — раненый отряд даёт раненых двойников.
    const maxHp = src.maxHp > 0 ? src.maxHp : Math.max(1, src.hp || 1);
    const ratio = maxHp > 0 ? clamp((src.hp || 0) / maxHp, 0.15, 1) : 1;
    const hp = Math.max(1, Math.round(maxHp * ratio));
    const u = {
      id: src.id,
      def: src.def,
      level: src.level || 1,
      x: clamp(src.x + (Math.random() - 0.5) * 0.7, 0.3, N - 0.3),
      y: clamp(src.y + (Math.random() - 0.5) * 0.7, 0.3, N - 0.3),
      hp,
      maxHp,
      dps: src.dps || 0,
      heal: src.heal || 0,
      attackSpeed: src.attackSpeed > 0 ? src.attackSpeed : 1,
      range: Math.max(0.8, src.range || 0.5),
      speed: Math.max(0.35, src.speed || 1),
      flying: !!src.flying,
      jumpWalls: !!src.jumpWalls,
      jumpT: 0,
      jumpDur: 0,
      jumpCell: -1,
      role: src.role,
      team: 'attacker',
      housing: 0,
      target: null,
      path: null,
      pathT: 0,
      retargetT: 0,
      atkCd: 0.2 + Math.random() * 0.35,
      anim: 0,
      animTime: 0,
      hitT: 0,
      bob: Math.random() * 6,
      dead: false,
      face: src.face || 1,
      moveDir: 0,
      attackDir: 0,
      deathT: null,
      deathDir: 0,
      temporary: true,
      clone: true,
      sourceId: src.id,
      expiresAt: expiresAt,
      stats: st || null
    };
    S.units.push(u);
    addEffect('puff', u.x, u.y, 0.6, 14);
    addEffect('spark', u.x, u.y, 0.5, 11);
    return u;
  }

  function cloneFriendlyTroops(x, y, st) {
    st = st || {};
    const radius = numOr(st.radius, 3);
    const budget = Math.min(TEMP_CAPS.maxCloneHousing,
      Math.max(1, (st.count | 0) || 6));
    const duration = Math.max(2, numOr(st.duration, 20));
    const expiresAt = S.clock + duration;
    const list = [];
    for (let i = 0; i < S.units.length; i++) {
      const u = S.units[i];
      if (!cloneableUnit(u)) continue;
      if (!inSpellRadius({ x, y, r: radius }, u.x, u.y, 0.1)) continue;
      list.push({ u, d: Math.hypot(u.x - x, u.y - y) });
    }
    list.sort((a, b) => a.d - b.d);

    let spentHousing = 0;
    let made = 0;
    for (let i = 0; i < list.length; i++) {
      if (made >= TEMP_CAPS.maxClones) break;
      if (tempUnitCount() >= TEMP_CAPS.maxUnits) break;
      const src = list[i].u;
      const house = Math.max(1, src.housing || (src.def && src.def.housing) || 1);
      if (spentHousing + house > budget) continue;
      const c = cloneUnitFrom(src, st, expiresAt);
      if (!c) break;
      spentHousing += house;
      made++;
    }
    if (made) sfx('magic');
    return made;
  }

  // Временные войска исчезают без death-анимации и без влияния на счёт.
  function expireTemporaryUnits() {
    let n = 0;
    for (let i = S.units.length - 1; i >= 0; i--) {
      const u = S.units[i];
      if (!u.temporary || u.dead) continue;
      if (u.expiresAt == null || S.clock < u.expiresAt) continue;
      addEffect('puff', u.x, u.y, 0.5, 12);
      if (u.tempKind === 'bat' || u.flying) addEffect('wind', u.x, u.y, 0.45, 22);
      else addEffect('spark', u.x, u.y, 0.4, 8);
      S.units.splice(i, 1);
      n++;
    }
    return n;
  }

  function armyLeft() {
    let n = 0;
    for (const k in S.army) n += S.army[k] || 0;
    return n;
  }

  function heroesLeft() {
    let n = 0;
    for (const id in S.heroSet) if (!S.heroUsed[id]) n++;
    return n;
  }

  function availableLeft() {
    return armyLeft() + heroesLeft();
  }

  function allUnitCount() {
    let n = 0;
    for (const k in S.army) n += S.army[k] || 0;
    return n + attackerUnitCount();
  }

  function nearestDefenderTo(u, maxR) {
    let best = null, bd = Infinity;
    for (let i = 0; i < S.units.length; i++) {
      const a = S.units[i];
      if (!a || a.dead || !isDefenderUnit(a)) continue;
      if (!unitCanHitDefender(u, a)) continue;
      const d = Math.hypot(a.x - u.x, a.y - u.y);
      if (d <= maxR && d < bd) { bd = d; best = a; }
    }
    return best;
  }

  function pickTarget(u) {
    let pools;
    if (u.role === 'defense') {
      pools = [S.defenses, S.buildings];
    } else if (u.role === 'skripun') {
      pools = [S.buildings.filter(b => b.def && (b.def.category === 'resource' || b.def.category === 'storage')), S.buildings];
    } else {
      pools = [S.buildings];
    }
    let best = null, bd = Infinity;
    for (let p = 0; p < pools.length; p++) {
      const arr = pools[p];
      for (let i = 0; i < arr.length; i++) {
        const b = arr[i];
        if (b.destroyed || b.hidden) continue;
        const d = rectDist(u.x, u.y, b);
        if (d < bd) { bd = d; best = b; }
      }
      if (best) break;
    }
    // Защитные герои рядом: отвечаем им, не ломая приоритет обороны/стен.
    if (u.role !== 'wallbreaker' && u.role !== 'tselitel') {
      let hero = null, hd = Infinity;
      for (let i = 0; i < S.units.length; i++) {
        const a = S.units[i];
        if (!a || a.dead || !isDefenderUnit(a)) continue;
        if (!unitCanHitDefender(u, a)) continue;
        const d = Math.hypot(a.x - u.x, a.y - u.y);
        if (d < hd) { hd = d; hero = a; }
      }
      if (hero) {
        const nearR = Math.max(u.range + 0.5, 1.6);
        if ((!best && hd <= nearR) ||
            (best && hd <= nearR && hd <= bd + 1.3)) {
          best = hero;
          bd = hd;
        }
      }
    }
    if (!best) {
      // стены — последняя цель, чтобы бой не застревал
      let wd = Infinity;
      for (let i = 0; i < S.walls.length; i++) {
        const w = S.walls[i];
        if (w.destroyed || w.jumpedUntil > S.clock) continue;
        const d = rectDist(u.x, u.y, w);
        if (d < wd) { wd = d; best = w; }
      }
    }
    u.target = best;
    u.path = null;
    return best;
  }

  function pickWallBreakerTarget(u) {
    let best = null, bd = Infinity;
    for (let i = 0; i < S.walls.length; i++) {
      const w = S.walls[i];
      if (w.destroyed || w.jumpedUntil > S.clock) continue;
      const d = rectDist(u.x, u.y, w);
      if (d < bd) { bd = d; best = w; }
    }
    if (!best) {
      for (let i = 0; i < S.buildings.length; i++) {
        const b = S.buildings[i];
        if (b.destroyed) continue;
        const d = rectDist(u.x, u.y, b);
        if (d < bd) { bd = d; best = b; }
      }
    }
    u.target = best;
    u.path = null;
    return best;
  }

  function goalFor(u, t) {
    if (isDefenderUnit(t)) {
      const tx = clamp(Math.floor(t.x), 0, N - 1);
      const ty = clamp(Math.floor(t.y), 0, N - 1);
      if (!S.grid || !S.grid.blocked || !S.grid.blocked[ty * N + tx]) return { x: tx, y: ty };
      let best = null, bd = Infinity;
      for (let y = ty - 1; y <= ty + 1; y++) {
        for (let x = tx - 1; x <= tx + 1; x++) {
          if (x < 0 || y < 0 || x >= N || y >= N) continue;
          if (S.grid.blocked[y * N + x]) continue;
          const d = Math.abs(x + 0.5 - u.x) + Math.abs(y + 0.5 - u.y);
          if (d < bd) { bd = d; best = { x: x, y: y }; }
        }
      }
      return best;
    }
    let best = null, bd = Infinity;
    const x0 = t.x - 1, x1 = t.x + t.w, y0 = t.y - 1, y1 = t.y + t.h;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (x !== x0 && x !== x1 && y !== y0 && y !== y1) continue;
        if (x < 0 || y < 0 || x >= N || y >= N) continue;
        if (S.grid.blocked[y * N + x]) continue;
        // Не выбираем клетку стены как точку подхода к зданию: иначе путь
        // заканчивается на стене и юнит «застревает», ломая её вместо цели.
        if (activeWallAt(x, y)) continue;
        const d = Math.abs(x + 0.5 - u.x) + Math.abs(y + 0.5 - u.y);
        if (d < bd) { bd = d; best = { x, y }; }
      }
    }
    return best;
  }

  function ensurePath(u, t) {
    const goal = goalFor(u, t);
    if (!goal) { u.path = null; return false; }
    const sx = clamp(Math.floor(u.x), 0, N - 1);
    const sy = clamp(Math.floor(u.y), 0, N - 1);
    u.path = findPath(sx, sy, goal.x, goal.y, S.grid, { jumpWalls: jumpOverWalls(u) });
    u.pathT = 0.7;
    return !!u.path;
  }

  function rageMult(u) {
    return u && u.rageFactor > 1 ? u.rageFactor : 1;
  }

  // Попутный ветер: отдельный множитель скорости движения и темпа атак.
  // Не трогает урон — чтобы не складываться с яростью в двойной бонус урона.
  function windMult(u) {
    return u && u.windFactor > 0 ? u.windFactor : 1;
  }

  // Кулдаун атаки с учётом ветра и пассивки «Жажда боя» Клинка Зари.
  function attackCooldownFor(u, base) {
    const cd = base > 0 ? base : 1;
    return cd / (windMult(u) * battleLustMult(u));
  }

  // Замедление от смоляной лужи и паутины: множитель скорости, пока идёт slowUntil.
  function slowMult(u) {
    if (!u) return 1;
    if (!(u.slowUntil > S.clock)) return 1;
    return u.slowFactor > 0 && u.slowFactor < 1 ? u.slowFactor : 1;
  }

  // Паутина дополнительно ослабляет удар войск, пока идёт weakUntil.
  function unitDamageMult(u) {
    if (!u) return 1;
    if (!(u.weakUntil > S.clock)) return 1;
    return u.weakFactor > 0 && u.weakFactor < 1 ? u.weakFactor : 1;
  }

  function moveMult(u) {
    return rageMult(u) * windMult(u) * slowMult(u) * cryMult(u);
  }

  // Длительность дуги прыжка подбираем по скорости, чтобы всадник
  // успевал перелететь клетку частокола, а не «зависал» на ней.
  function jumpAnimDur(u) {
    return clamp(1.15 / Math.max(0.45, u.speed || 1), 0.45, 0.95);
  }

  function startJump(u) {
    u.jumpDur = jumpAnimDur(u);
    u.jumpT = u.jumpDur;
    addEffect('puff', u.x, u.y, 0.5, 9);
  }

  // Вертикальный подъём спрайта над землёй (в пикселях экрана).
  function jumpLiftPx(u) {
    if (!(u.jumpT > 0) || !(u.jumpDur > 0)) return 0;
    const k = clamp(1 - u.jumpT / u.jumpDur, 0, 1);
    return Math.sin(k * Math.PI) * 30;
  }

  function moveUnit(u, dt, t) {
    const tp = targetPoint(u, t);
    const dist = Math.hypot(u.x - tp.x, u.y - tp.y);
    if (dist <= u.range + 0.15) return false;

    if (u.flying) {
      const dx = tp.x - u.x, dy = tp.y - u.y;
      const d = Math.hypot(dx, dy) || 1;
      const step = u.speed * moveMult(u) * dt;
      u.x += dx / d * step;
      u.y += dy / d * step;
      u.face = dx >= 0 ? 1 : -1;
      u.moveDir = Math.atan2(dy, dx);
      u.wasMoving = true;
      return true;
    }

    u.pathT -= dt;
    if (!u.path || u.pathT <= 0) ensurePath(u, t);
    if (u.path && u.path.length) {
      const wp = u.path[0];
      const wall = S.grid.wallRef[wp.y * N + wp.x];
      if (wall && !wall.destroyed && !(wall.jumpedUntil > S.clock)) {
        if (shouldStopAtWall(u, wall)) {
          const wd = rectDist(u.x, u.y, wall);
          if (wd <= u.range + 0.45) {
            u.target = wall;
            u.path = null;
            return false;
          }
        } else {
          // Кавалерия не бьёт стену, а перелетает её: путь не сбрасываем.
          const cell = wp.y * N + wp.x;
          if (u.jumpCell !== cell) {
            u.jumpCell = cell;
            startJump(u);
          }
        }
      } else if (u.jumpCell !== -1) {
        u.jumpCell = -1;
      }
      const tx = wp.x + 0.5, ty = wp.y + 0.5;
      const dx = tx - u.x, dy = ty - u.y;
      const d = Math.hypot(dx, dy);
      const step = u.speed * moveMult(u) * dt;
      if (d <= step) {
        u.x = tx; u.y = ty;
        u.path.shift();
        if (!u.path.length) u.path = null;
      } else {
        u.x += dx / d * step;
        u.y += dy / d * step;
        u.face = dx >= 0 ? 1 : -1;
        u.moveDir = Math.atan2(dy, dx);
      }
      u.wasMoving = true;
      return true;
    }

    if (u.path) {
      // Путь пустой: старт уже в клетке подхода к цели. Идём напрямую к
      // targetPoint (раньше здесь срабатывал fallback «сломать ближайшую
      // стену» и юнит замирал на месте, не доставая до цели).
      const dx = tp.x - u.x, dy = tp.y - u.y;
      const d = Math.hypot(dx, dy) || 1;
      const step = u.speed * moveMult(u) * dt;
      u.x += dx / d * step;
      u.y += dy / d * step;
      u.face = dx >= 0 ? 1 : -1;
      u.moveDir = Math.atan2(dy, dx);
      u.wasMoving = true;
      return true;
    }

    // путь не найден — идём напрямую, ломая ближайшую стену
    let nw = null, nd = 2.5;
    if (!jumpOverWalls(u)) {
      for (let i = 0; i < S.walls.length; i++) {
        const w = S.walls[i];
        if (w.destroyed || w.jumpedUntil > S.clock) continue;
        const d = rectDist(u.x, u.y, w);
        if (d < nd) { nd = d; nw = w; }
      }
    }
    if (nw) { u.target = nw; return false; }

    const dx = tp.x - u.x, dy = tp.y - u.y;
    const d = Math.hypot(dx, dy) || 1;
    const step = u.speed * moveMult(u) * dt * 0.6;
    u.x += dx / d * step;
    u.y += dy / d * step;
    u.face = dx >= 0 ? 1 : -1;
    u.moveDir = Math.atan2(dy, dx);
    u.wasMoving = true;
    return true;
  }

  /* ================= бомбовая башня: взрыв при разрушении ================= */
  function deathBombDamage(dps) {
    return Math.round(Math.max(BOMB_DEATH.minDamage, (dps || 0) * BOMB_DEATH.dpsFactor));
  }

  function deathBombRadius(splashRadius) {
    const sr = splashRadius > 0 ? splashRadius : 1.5;
    return clamp(sr * BOMB_DEATH.radiusScale, BOMB_DEATH.minRadius, BOMB_DEATH.maxRadius);
  }

  // Пушистый взрыв: урон и лёгкий подскок наземных войск в радиусе.
  function bombTowerBlast(b) {
    if (b.deathBlastDone) return;
    b.deathBlastDone = true;
    const dps = (b.ld && b.ld.dps) || (b.meta && b.meta.dps) || 0;
    const radius = deathBombRadius((b.meta && b.meta.splash) ||
      (b.def && b.def.splashRadius) || 0);
    const dmg = deathBombDamage(dps);
    addEffect('explosion', b.cx, b.cy, 0.8, Math.min(64, 30 + radius * 10));
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * TAU;
      const rr = Math.random() * radius * 0.7;
      addEffect('puff', b.cx + Math.cos(a) * rr, b.cy + Math.sin(a) * rr,
        0.9 + Math.random() * 0.4, 16 + Math.random() * 12);
    }
    sfx('boom');
    for (let i = 0; i < S.units.length; i++) {
      const u = S.units[i];
      if (u.dead || u.flying || isDefenderUnit(u)) continue; // башня бьёт только по земле и не по своим
      const dx = u.x - b.cx, dy = u.y - b.cy;
      const dist = Math.hypot(dx, dy);
      if (dist > radius + 0.3) continue;
      damageUnit(u, dmg, 'defense');
      if (u.dead) continue;
      // «подбрасывание»: отбрасываем выживших от башни
      const k = 1 - Math.min(1, dist / Math.max(0.3, radius));
      const push = BOMB_DEATH.push * (0.35 + 0.65 * k);
      const nx = dist > 0.05 ? dx / dist : Math.cos(Math.random() * TAU);
      const ny = dist > 0.05 ? dy / dist : Math.sin(Math.random() * TAU);
      u.x = clamp(u.x + nx * push, 0.3, N - 0.3);
      u.y = clamp(u.y + ny * push, 0.3, N - 0.3);
      addEffect('puff', u.x, u.y, 0.6, 12);
    }
  }

  function damageBuilding(b, dmg, cause) {
    if (!b || b.destroyed) return 0;
    const before = Math.max(0, b.hp || 0);
    b.hp -= dmg;
    b.hitT = Math.max(b.hitT, 0.14);
    const dead = b.hp <= 0;
    const dealt = Math.max(0, before - Math.max(0, b.hp));
    // Лут пропорционально снятому HP; при разрушении — весь остаток.
    lootFromDamage(b, dead);
    if (dead) destroyBuilding(b, cause);
    return dealt;
  }

  function destroyBuilding(b, cause) {
    if (b.destroyed) return;
    // Страховка: если здание снесли напрямую, лут всё равно забирается целиком.
    if (b.lootPool) lootFromDamage(b, true);
    b.destroyed = true;
    b.hp = 0;
    b.hidden = false;
    if (S.grid && !b.wall) {
      for (let yy = b.y; yy < b.y + b.h; yy++) {
        for (let xx = b.x; xx < b.x + b.w; xx++) {
          if (xx >= 0 && yy >= 0 && xx < N && yy < N) S.grid.blocked[yy * N + xx] = 0;
        }
      }
    }
    if (b.type === 'citadel') S.thDown = true;
    if (!b.wall) S.destroyed++;
    addEffect('explosion', b.cx, b.cy, 0.55, b.w >= 4 ? 46 : 30);
    for (let i = 0; i < 4; i++) {
      addEffect('puff', b.cx + (Math.random() - 0.5) * b.w, b.cy + (Math.random() - 0.5) * b.h, 0.9, 16 + Math.random() * 14);
    }
    sfx('boom');
    if (b.def && b.def.category === 'defense' && b.type !== 'citadel') {
      // небольшая «пушистая» волна от разрушенной обороны
      addEffect('explosion', b.cx, b.cy, 0.75, 22);
    }
    // Бомбовая башня взрывается при разрушении войсками.
    // Если её снесло заклинанием — запал гаснет (BOMB_DEATH_ON_SPELL = false),
    // чтобы молния/яд не наносили неожиданный урон своим же войскам.
    if (b.type === 'bomb_thrower' && (cause !== 'spell' || BOMB_DEATH_ON_SPELL)) {
      bombTowerBlast(b);
    }
    updateScore();
    if (S.percent >= 100) S.winDelay = 1.3;
  }

  function killUnit(u) {
    if (u.dead) return;
    u.dead = true;
    sfx(unitSfxName(u, 'death'));
    if (!isDefenderUnit(u) && u.def && u.def.kind === 'hero' && S.heroSet && S.heroSet[u.id]) {
      if (!S.heroDead) S.heroDead = {};
      S.heroDead[u.id] = true;
      // Гибель сразу запускает восстановление/откат в State: перезагрузка
      // или закрытие вкладки до finish() не отменит штраф (идемпотентно).
      try {
        if (Sky.State && typeof Sky.State.heroDied === 'function') Sky.State.heroDied(u.id);
      } catch (e) { /* ignore */ }
      try {
        if (typeof updateTray === 'function') updateTray();
      } catch (e) { /* ignore */ }
    }
    u.deathDir = u.moveDir || (u.face < 0 ? Math.PI : 0);
    u.deathT = (Sky.Assets && Sky.Assets.hasUnit && Sky.Assets.hasUnit(u.id)) ? 0 : null;
    for (let i = 0; i < 3; i++) {
      addEffect('puff', u.x + (Math.random() - 0.5) * 0.5, u.y + (Math.random() - 0.5) * 0.5, 0.7, 10 + Math.random() * 8);
    }
  }

  // cause: 'defense' | 'trap' | 'unit' | undefined.
  // Страж Цитадели получает −20% только от башен/пушек; щит гасит урон.
  function damageUnit(u, dmg, cause) {
    if (!u || u.dead) return 0;
    let amount = Math.max(0, Number(dmg) || 0);
    const p = u.def && u.def.passive;
    if (p && p.id === 'stone_skin' &&
        (cause === 'defense' || (isDefenderUnit(u) && (cause === 'unit' || cause === 'hero')))) {
      amount *= 1 - clamp(p.defenseReduction != null ? p.defenseReduction : 0.2, 0, 0.9);
    }
    if (amount <= 0) return 0;
    if (u.shield > 0) {
      const absorbed = Math.min(u.shield, amount);
      u.shield -= absorbed;
      amount -= absorbed;
      if (u.shield <= 1e-6) {
        u.shield = 0;
        if (u.bastionFx && u.bastionFx.shieldApplied) u.bastionFx.shieldApplied = 0;
      }
      u.hitT = Math.max(u.hitT, 0.12);
      if (amount <= 0) return absorbed;
    }
    u.hp -= amount;
    u.hitT = Math.max(u.hitT, 0.12);
    if (u.hp <= 0) killUnit(u);
    return amount;
  }

  function updateScore() {
    const old = S.stars;
    S.percent = S.total ? (S.destroyed >= S.total ? 100 : Math.floor(S.destroyed / S.total * 100)) : 0;
    let st = 0;
    if (S.percent >= 50) st++;
    if (S.thDown) st++;
    if (S.percent >= 100) st++;
    S.stars = st;
    if (st > old) {
      sfx('star');
      syncStars();
    }
    syncPercent();
  }

  /* ================= атака юнитов ================= */
  function unitAttack(u, b) {
    if (u.atkCd > 0 || !b || (isDefenderUnit(b) ? (b.dead || !unitCanHitDefender(u, b)) : b.destroyed)) return;
    const targetIsDefender = isDefenderUnit(b);
    u.atkCd = attackCooldownFor(u, u.attackSpeed);
    u.anim = 0.42;
    const tp = targetPoint(u, b);
    u.attackDir = Math.atan2(tp.y - u.y, tp.x - u.x);
    // После анимации атаки юнит должен оставаться лицом к цели, а не
    // разворачиваться туда, куда он шёл до этого. moveDir обновит moveUnit,
    // как только юнит снова пойдёт в другую сторону.
    u.moveDir = u.attackDir;
    u.face = Math.cos(u.attackDir) >= 0 ? 1 : -1;
    let dmg = Math.max(1, u.dps * u.attackSpeed * rageMult(u) * unitDamageMult(u) *
      cryMult(u) * bastionMult(u));
    let crit = false;
    const passive = (u.def && u.def.passive) || null;
    if (passive && passive.id === 'deadeye') {
      u.shotCount = (u.shotCount || 0) + 1;
      const every = passive.every > 0 ? passive.every : 4;
      if (u.shotCount % every === 0) {
        dmg *= passive.critMult > 0 ? passive.critMult : 2.2;
        crit = true;
      }
    }
    const dist = Math.hypot(u.x - tp.x, u.y - tp.y);
    const ranged = u.range > 1.1 || (u.def && u.def.projectile && u.def.projectile !== 'none');
    if (ranged) {
      const kind = (u.def && u.def.projectile) || 'stone';
      spawnProjectile(kind, { x: u.x, y: u.y }, tp, {
        dmg,
        target: b,
        targetType: targetIsDefender ? 'unit' : 'building',
        splash: 0,
        fromDefense: false
      });
    } else if (targetIsDefender) {
      damageUnit(b, dmg, 'unit');
      addEffect('slash', tp.x, tp.y, 0.16, 10);
    } else {
      damageBuilding(b, dmg);
      addEffect('slash', tp.x, tp.y, 0.16, 10);
    }
    applyHeroAttackPassives(u, b, dmg, crit);
    if (u.role !== 'tselitel') {
      sfx(unitSfxName(u, 'attack'));
    }
    if (dist < 0.2) {
      u.x -= 0.06 * u.face;
      u.y += 0.06;
    }
  }

  function explodeWallBreaker(u) {
    const x = u.x, y = u.y;
    const level = u.level || 1;
    const dmg = Math.max(160, (u.dps || 0) * 9 + level * 40) * rageMult(u) * unitDamageMult(u);
    const r = 2.4;
    addEffect('explosion', x, y, 0.7, 48);
    for (let i = 0; i < 5; i++) {
      addEffect('puff', x + (Math.random() - 0.5) * 1.5, y + (Math.random() - 0.5) * 1.5, 0.9, 16);
    }
    sfx('boom');
    for (let i = 0; i < S.buildings.length; i++) {
      const b = S.buildings[i];
      if (b.destroyed) continue;
      if (rectDist(x, y, b) <= r) damageBuilding(b, dmg);
    }
    for (let i = 0; i < S.walls.length; i++) {
      const w = S.walls[i];
      if (w.destroyed) continue;
      if (rectDist(x, y, w) <= r) damageBuilding(w, dmg * 2.2);
    }
    for (let i = 0; i < S.units.length; i++) {
      const a = S.units[i];
      if (!a || a.dead || !isDefenderUnit(a)) continue;
      if (!unitCanHitDefender(u, a)) continue;
      if (Math.hypot(a.x - x, a.y - y) <= r) damageUnit(a, dmg, 'unit');
    }
    killUnit(u);
  }

  function updateHealer(u, dt) {
    u.retargetT -= dt;
    let friend = null, fd = Infinity;
    for (let i = 0; i < S.units.length; i++) {
      const a = S.units[i];
      if (a === u || a.dead || isDefenderUnit(a)) continue;
      if (a.hp >= a.maxHp * 0.92) continue;
      const d = Math.hypot(a.x - u.x, a.y - u.y);
      if (d < fd) { fd = d; friend = a; }
    }
    if (!friend) {
      for (let i = 0; i < S.units.length; i++) {
        const a = S.units[i];
        if (a === u || a.dead || isDefenderUnit(a)) continue;
        const d = Math.hypot(a.x - u.x, a.y - u.y);
        if (d < fd) { fd = d; friend = a; }
      }
    }
    if (friend && fd > 2.6) {
      const dx = friend.x - u.x, dy = friend.y - u.y;
      const d = Math.hypot(dx, dy) || 1;
      const step = u.speed * moveMult(u) * dt;
      u.x += dx / d * step;
      u.y += dy / d * step;
      u.face = dx >= 0 ? 1 : -1;
      u.wasMoving = true;
    }
    if (u.atkCd <= 0) {
      u.atkCd = attackCooldownFor(u, 0.5);
      const heal = (u.heal || 30) * 0.5;
      let did = false;
      for (let i = 0; i < S.units.length; i++) {
        const a = S.units[i];
        if (a.dead || a === u || isDefenderUnit(a)) continue;
        if (Math.hypot(a.x - u.x, a.y - u.y) <= 3.2 && a.hp < a.maxHp) {
          a.hp = Math.min(a.maxHp, a.hp + heal);
          did = true;
        }
      }
      if (did) {
        addEffect('heal', u.x, u.y, 0.6, 26);
        sfx(unitSfxName(u, 'attack'));
      }
    }
  }

  function updateUnits(dt) {
    for (let i = S.units.length - 1; i >= 0; i--) {
      const u = S.units[i];
      if (u.dead) {
        if (u.deathT != null) {
          u.deathT += dt;
          if (u.deathT > 0.55) S.units.splice(i, 1);
        } else {
          S.units.splice(i, 1);
        }
        continue;
      }
      u.animTime += dt;
      u.wasMoving = false;
      u.hitT = Math.max(0, u.hitT - dt);
      u.jumpT = Math.max(0, (u.jumpT || 0) - dt);
      u.anim = Math.max(0, u.anim - dt);
      u.atkCd -= dt;
      u.retargetT -= dt;
      if (u.x < 0) u.x = 0; else if (u.x > N) u.x = N;
      if (u.y < 0) u.y = 0; else if (u.y > N) u.y = N;

      if (isDefenderUnit(u)) { updateDefenderHero(u, dt); continue; }
      if (u.role === 'tselitel') { updateHealer(u, dt); continue; }

      if (!u.target || targetLost(u.target)) {
        if (u.role === 'wallbreaker') pickWallBreakerTarget(u);
        else pickTarget(u);
      }
      if (u.retargetT <= 0) {
        u.retargetT = 0.55;
        if (!u.target || targetLost(u.target)) {
          if (u.role === 'wallbreaker') pickWallBreakerTarget(u);
          else pickTarget(u);
        } else if (u.role !== 'wallbreaker' && u.role !== 'tselitel' && !isDefenderUnit(u.target)) {
          // Защитник в радиусе атаки/рядом: переключаемся на него, но
          // приоритет дальней обороны/стен не ломаем.
          const nearR = Math.max(u.range + 0.6, 1.6);
          const hero = nearestDefenderTo(u, nearR);
          if (hero) {
            const hd = Math.hypot(hero.x - u.x, hero.y - u.y);
            const cur = rectDist(u.x, u.y, u.target);
            if (hd <= cur + 1.2) { u.target = hero; u.path = null; }
          }
        }
      }
      const t = u.target;
      if (!t) continue;
      const tp = targetPoint(u, t);
      const dist = Math.hypot(u.x - tp.x, u.y - tp.y);

      if (u.role === 'wallbreaker' && dist <= 1.25) {
        explodeWallBreaker(u);
        continue;
      }
      if (dist <= u.range + 0.15) {
        unitAttack(u, t);
      } else {
        moveUnit(u, dt, t);
      }
    }
  }

  /* ================= ловушки ================= */
  function trapAir(t) {
    return t.meta.targets === 'air';
  }

  function trapMatches(t, u) {
    if (!u || u.dead || isDefenderUnit(u)) return false;
    return !!u.flying === trapAir(t);
  }

  function trapNearest(t) {
    let best = null, bd = Infinity;
    const r = t.meta.triggerRadius || t.triggerRadius || 1;
    for (let i = 0; i < S.units.length; i++) {
      const u = S.units[i];
      if (!trapMatches(t, u)) continue;
      const d = Math.hypot(u.x - t.x, u.y - t.y);
      if (d <= r && d < bd) { bd = d; best = u; }
    }
    return best;
  }

  function pushUnitAway(t, u, dist) {
    const a = Math.atan2(u.y - t.y, u.x - t.x) + (Math.random() - 0.5) * 0.2;
    const steps = [dist, dist * 0.65, dist * 0.35];
    for (let i = 0; i < steps.length; i++) {
      const nx = clamp(u.x + Math.cos(a) * steps[i], 0.15, N - 0.15);
      const ny = clamp(u.y + Math.sin(a) * steps[i], 0.15, N - 0.15);
      const ix = clamp(Math.floor(nx), 0, N - 1);
      const iy = clamp(Math.floor(ny), 0, N - 1);
      if (S.grid && S.grid.blocked[iy * N + ix]) continue;
      u.x = nx;
      u.y = ny;
      break;
    }
    u.path = null;
    u.target = null;
    u.pathT = 0;
    u.retargetT = 0;
    u.atkCd = Math.max(u.atkCd || 0, 0.35);
    u.hitT = Math.max(u.hitT || 0, 0.2);
  }

  // Гейзер: отбрасывает и подкидывает воздушную цель (визуально — дуга прыжка).
  function liftUnit(t, u, dist) {
    pushUnitAway(t, u, dist);
    const dur = 0.55;
    u.jumpDur = Math.max(u.jumpDur || 0, dur);
    u.jumpT = u.jumpDur;
    u.hitT = Math.max(u.hitT || 0, 0.25);
  }

  function triggerTrap(t, first) {
    if (!t || t.used) return;
    t.used = true;
    t.fxT = t.fxLife;
    const effect = t.meta.effect || t.effect || 'splash';
    const radius = t.meta.splashRadius || t.splashRadius || 1.4;
    const dmg = t.meta.damage || t.damage || 0;

    if (effect === 'push') {
      const hits = [];
      for (let i = 0; i < S.units.length; i++) {
        const u = S.units[i];
        if (!trapMatches(t, u)) continue;
        const d = Math.hypot(u.x - t.x, u.y - t.y);
        if (d <= radius + 0.2) hits.push({ u: u, d: d });
      }
      hits.sort((a, b) => a.d - b.d);
      const maxN = Math.max(1, t.meta.maxTargets || 3);
      for (let i = 0; i < hits.length && i < maxN; i++) {
        const u = hits[i].u;
        if (dmg > 0) damageUnit(u, dmg, 'trap');
        if (!u.dead) pushUnitAway(t, u, t.meta.pushDistance || 2);
        addEffect('puff', u.x, u.y, 0.65, 14);
      }
      addEffect('spark', t.x, t.y, 0.3, 18);
      sfx('lightning_rod');
      return;
    }

    if (effect === 'geyser') {
      const hits = [];
      for (let i = 0; i < S.units.length; i++) {
        const u = S.units[i];
        if (!trapMatches(t, u)) continue;
        const d = Math.hypot(u.x - t.x, u.y - t.y);
        if (d <= radius + 0.2) hits.push({ u: u, d: d });
      }
      hits.sort((a, b) => a.d - b.d);
      const maxN = Math.max(1, t.meta.maxTargets || 3);
      for (let i = 0; i < hits.length && i < maxN; i++) {
        const u = hits[i].u;
        if (dmg > 0) damageUnit(u, dmg, 'trap');
        if (!u.dead) liftUnit(t, u, t.meta.pushDistance || 2.4);
        addEffect('puff', u.x, u.y - 0.4, 0.75, 16);
      }
      addEffect('spark', t.x, t.y, 0.4, 22);
      for (let i = 0; i < 4; i++) {
        addEffect('puff', t.x + (Math.random() - 0.5) * radius, t.y + (Math.random() - 0.5) * radius, 0.8, 12);
      }
      sfx('lightning_rod');
      return;
    }

    if (effect === 'web') {
      let any = false;
      const until = S.clock + (t.meta.duration || 4);
      const df = t.meta.damageFactor > 0 && t.meta.damageFactor < 1 ? t.meta.damageFactor : 0.8;
      for (let i = 0; i < S.units.length; i++) {
        const u = S.units[i];
        if (!trapMatches(t, u)) continue;
        if (Math.hypot(u.x - t.x, u.y - t.y) > radius + 0.2) continue;
        const hadSlow = u.slowUntil > S.clock;
        const hadWeak = u.weakUntil > S.clock;
        if (!(u.slowUntil > until)) u.slowUntil = until;
        const sf = t.meta.slowFactor > 0 ? t.meta.slowFactor : 0.55;
        if (!hadSlow || !(u.slowFactor > 0) || sf < u.slowFactor) u.slowFactor = sf;
        if (!hadWeak || !(u.weakFactor > 0) || df < u.weakFactor) u.weakFactor = df;
        if (!(u.weakUntil > until)) u.weakUntil = until;
        addEffect('puff', u.x, u.y, 0.6, 12);
        any = true;
      }
      addEffect('puff', t.x, t.y, 0.95, any ? 24 : 15);
      addEffect('spark', t.x, t.y, 0.4, 18);
      sfx('magic');
      return;
    }

    if (effect === 'single') {
      const target = trapMatches(t, first) ? first : trapNearest(t);
      if (target) {
        damageUnit(target, dmg, 'trap');
        addEffect('spark', target.x, target.y, 0.32, 20);
        for (let i = 0; i < 3; i++) addEffect('puff', target.x, target.y, 0.45, 10);
      }
      addEffect('spark', t.x, t.y, 0.3, 22);
      sfx('lightning_rod');
      return;
    }

    if (effect === 'slow') {
      let any = false;
      for (let i = 0; i < S.units.length; i++) {
        const u = S.units[i];
        if (!trapMatches(t, u)) continue;
        if (Math.hypot(u.x - t.x, u.y - t.y) > radius + 0.2) continue;
        const until = S.clock + (t.meta.duration || 3);
        if (!(u.slowUntil > until)) u.slowUntil = until;
        const sf = t.meta.slowFactor > 0 ? t.meta.slowFactor : 0.5;
        u.slowFactor = Math.min(u.slowFactor || 1, sf);
        any = true;
      }
      addEffect('puff', t.x, t.y, 0.9, any ? 22 : 14);
      sfx('magic');
      return;
    }

    // splash: урон всем подходящим войскам в радиусе
    for (let i = 0; i < S.units.length; i++) {
      const u = S.units[i];
      if (!trapMatches(t, u)) continue;
      if (Math.hypot(u.x - t.x, u.y - t.y) <= radius + 0.2) damageUnit(u, dmg, 'trap');
    }
    addEffect('explosion', t.x, t.y, 0.55, Math.max(18, radius * 26));
    for (let i = 0; i < 4; i++) {
      addEffect('puff', t.x + (Math.random() - 0.5) * radius, t.y + (Math.random() - 0.5) * radius, 0.7, 12);
    }
    sfx('boom');
  }

  function updateTraps(dt) {
    for (let i = 0; i < S.traps.length; i++) {
      const t = S.traps[i];
      if (t.used) {
        if (t.fxT > 0) t.fxT = Math.max(0, t.fxT - dt);
        continue;
      }
      const u = trapNearest(t);
      if (u) triggerTrap(t, u);
    }
  }

  /* ================= оборона ================= */
  function canHit(d, u) {
    const tr = d.meta.targets;
    if (tr === 'ground' && u.flying) return false;
    if (tr === 'air' && !u.flying) return false;
    return true;
  }

  function defenseRange(d) { return d.meta.range; }

  // «Несокрушимый бастион»: наземные башни/пушки в радиусе действия
  // переключаются на Стражa Цитадели.
  function forcedHeroTarget(d) {
    // Только «Бастион» героя игрока перенацеливает вражескую оборону на него.
    // Защитный Страж принадлежит той же базе, что и башни: свои башни по нему
    // не стреляют (его бастион даёт только щит и +20% союзным защитникам).
    if (!d || !S.heroFx || !S.heroFx.length) return null;
    for (let i = 0; i < S.heroFx.length; i++) {
      const fx = S.heroFx[i];
      if (fx.kind !== 'bastion' || S.clock >= fx.until) continue;
      const h = heroUnitOf(fx.heroId);
      if (!h || h.dead) continue;
      if (!canHit(d, h)) continue;
      const dist = Math.hypot(h.x - d.cx, h.y - d.cy);
      if (dist > fx.r + 0.25) continue;
      if (dist > defenseRange(d) || dist < d.meta.minRange) continue;
      return h;
    }
    return null;
  }

  function pickDefenseTarget(d) {
    const forced = forcedHeroTarget(d);
    if (forced) return forced;
    const range = defenseRange(d);
    const minR = d.meta.minRange;
    let best = null, bd = Infinity;
    for (let i = 0; i < S.units.length; i++) {
      const u = S.units[i];
      if (u.dead || isDefenderUnit(u) || !canHit(d, u)) continue;
      const dist = Math.hypot(u.x - d.cx, u.y - d.cy);
      if (dist > range || dist < minR) continue;
      if (dist < bd) { bd = dist; best = u; }
    }
    return best;
  }

  // Ближайшие N целей в радиусе — для перегретого Инферно.
  function pickDefenseTargets(d, count) {
    const range = defenseRange(d);
    const minR = d.meta.minRange;
    const found = [];
    for (let i = 0; i < S.units.length; i++) {
      const u = S.units[i];
      if (u.dead || isDefenderUnit(u) || !canHit(d, u)) continue;
      const dist = Math.hypot(u.x - d.cx, u.y - d.cy);
      if (dist > range || dist < minR) continue;
      found.push({ u, dist });
    }
    found.sort((a, b) => a.dist - b.dist);
    return found.slice(0, Math.max(1, count | 0)).map(o => o.u);
  }

  function spawnProjectile(kind, from, to, opts) {
    if (S.projectiles.length > 120) return;
    const dx = to.x - from.x, dy = to.y - from.y;
    const dist = Math.hypot(dx, dy);
    let dur = clamp(dist / 12, 0.09, 0.5);
    if (kind === 'bomb' || kind === 'boulder' || kind === 'rock_thrower') dur = clamp(dist / 7, 0.35, 0.9);
    const arc = dur > 0.35 ? Math.min(40, dist * 9) : 0;
    S.projectiles.push({
      kind,
      x0: from.x, y0: from.y,
      x1: to.x, y1: to.y,
      t: 0,
      dur,
      arc,
      // Эффект снаряда рисуем в мировых координатах (drawProjectiles),
      // иначе при движении камеры экранный трейл летит в старую точку.
      fx: false,
      dmg: opts.dmg || 0,
      splash: opts.splash || 0,
      target: opts.target || null,
      targetType: opts.targetType || 'unit',
      fromDefense: !!opts.fromDefense,
      fromDefender: !!opts.fromDefender,
      spin: Math.random() * TAU
    });
  }

  function impactProjectile(p) {
    const x = p.x1, y = p.y1;
    if (p.targetType === 'unit') {
      // Башни и защитники бьют только атакующих; снаряды атакующих —
      // только защитных героев (без дружественного огня).
      const hitsDefenders = !p.fromDefense && !p.fromDefender;
      if (p.splash > 0) {
        for (let i = 0; i < S.units.length; i++) {
          const u = S.units[i];
          if (!u || u.dead) continue;
          if (isDefenderUnit(u) !== hitsDefenders) continue;
          if (Math.hypot(u.x - x, u.y - y) <= p.splash + 0.35) {
            damageUnit(u, p.dmg, p.fromDefense ? 'defense' : 'unit');
          }
        }
        addEffect('explosion', x, y, 0.4, p.splash * 30);
        sfx('boom');
      } else {
        const tgt = p.target;
        if (tgt && !tgt.dead && isDefenderUnit(tgt) === hitsDefenders) {
          damageUnit(tgt, p.dmg, p.fromDefense ? 'defense' : 'unit');
        }
        addEffect('spark', x, y, 0.18, 8);
        if (Math.random() < 0.15) sfx('shoot');
      }
    } else {
      if (p.target && !p.target.destroyed) damageBuilding(p.target, p.dmg);
      addEffect('spark', x, y, 0.18, 8);
    }
  }

  function updateProjectiles(dt) {
    for (let i = S.projectiles.length - 1; i >= 0; i--) {
      const p = S.projectiles[i];
      p.t += dt;
      if (p.t >= p.dur) {
        impactProjectile(p);
        S.projectiles.splice(i, 1);
      }
    }
  }

  function shootDefense(d) {
    const t = d.tgt;
    if (!t || t.dead) return;
    if (d.frozenUntil > S.clock) return;
    // яд замедляет стрельбу
    const poisonSlow = d.poisonUntil > S.clock ? 1.5 : 1;
    // проклятие: −30 % к скорости стрельбы (кулдаун делится на 0.7)
    const curseRate = d.curseUntil > S.clock ? clamp(d.curseAttackSlow || 0.7, 0.2, 1) : 1;
    // вихрь Принца замедляет перезарядку
    const whirlSlow = (d.heroSlowUntil > S.clock && d.heroSlowFactor > 1) ? d.heroSlowFactor : 1;
    const cd = d.meta.attackSpeed * poisonSlow * whirlSlow / curseRate;
    d.cd = cd;
    d.flash = 0.14;
    d.aim = Math.atan2(t.y - d.cy, t.x - d.cx);
    d.fireAngle = (d.aim * 180 / Math.PI + 360) % 360;
    d.fireLife = 0.16;
    d.fireT = d.fireLife;
    // вихрь Принца сбивает прицел: часть выстрелов уходит в молоко
    if (d.heroMissUntil > S.clock && Math.random() < (d.heroMissChance || 0)) {
      d.cd = cd * 0.55;
      addEffect('puff', t.x, t.y, 0.4, 12);
      return;
    }
    // проклятие: −20 % к урону каждого выстрела
    const curseDmg = d.curseUntil > S.clock ? clamp(d.curseDamage || 0.8, 0.1, 1) : 1;
    const dmg = Math.max(1, d.meta.dps * d.meta.attackSpeed * poisonSlow * curseDmg);
    const from = { x: d.cx, y: d.cy };
    const to = { x: t.x, y: t.y };
    spawnProjectile(d.meta.projectile, from, to, {
      dmg,
      target: t,
      targetType: 'unit',
      splash: d.meta.splash,
      fromDefense: true
    });
    if (d.meta.splash > 0) sfx('boom');
    else if (Math.random() < 0.3) sfx('shoot');
  }

  function updateDefenses(dt) {
    for (let i = 0; i < S.defenses.length; i++) {
      const d = S.defenses[i];
      if (d.destroyed) continue;
      d.hitT = Math.max(0, d.hitT - dt);
      d.flash = Math.max(0, d.flash - dt);
      d.beam = Math.max(0, d.beam - dt);
      if (d.fireT > 0) d.fireT = Math.max(0, d.fireT - dt);
      d.cd -= dt;
      d.retargetT -= dt;

      // Заморозка: оборона не стреляет и не поворачивается.
      if (d.frozenUntil > S.clock) {
        d.flash = 0;
        d.beam = 0;
        d.fireT = 0;
        // луч остывает: после льда Инферно снова начинает с одиночного режима
        d.charge = 0;
        d.multi = false;
        d.multiT = 0;
        d.beamTargets = null;
        continue;
      }

      if (d.isTesla) {
        if (d.emerge < 1) {
          let near = false;
          for (let k = 0; k < S.units.length; k++) {
            const u = S.units[k];
            if (u.dead || isDefenderUnit(u)) continue;
            if (Math.hypot(u.x - d.cx, u.y - d.cy) < 3.6) { near = true; break; }
          }
          if (near) d.emerge = Math.min(1, d.emerge + dt / 0.8);
          if (d.emerge < 0.45) { d.hidden = true; continue; }
          d.hidden = false;
        }
      }

      if (d.isSweeper) {
        // воздуходув: отталкивает воздушных (вихрь Принца ослабляет поток)
        const whirl = (d.heroSlowUntil > S.clock && d.heroSlowFactor > 1) ? d.heroSlowFactor : 1;
        const range = defenseRange(d);
        let pushed = false;
        for (let k = 0; k < S.units.length; k++) {
          const u = S.units[k];
          if (u.dead || !u.flying || isDefenderUnit(u)) continue;
          const dx = u.x - d.cx, dy = u.y - d.cy;
          const dist = Math.hypot(dx, dy);
          if (dist > range || dist < 0.8) continue;
          u.x += dx / dist * dt * 2.1 / whirl;
          u.y += dy / dist * dt * 2.1 / whirl;
          u.x = clamp(u.x, 0.3, N - 0.3);
          u.y = clamp(u.y, 0.3, N - 0.3);
          pushed = true;
        }
        if (pushed && Math.random() < dt * 6) addEffect('wind', d.cx, d.cy, 0.5, 40);
        continue;
      }

      if (d.isInferno) {
        const inRange = (u) => {
          if (!u || u.dead || !canHit(d, u)) return false;
          const dd = Math.hypot(u.x - d.cx, u.y - d.cy);
          return dd <= defenseRange(d) && dd >= d.meta.minRange;
        };
        const forcedInf = forcedHeroTarget(d);
        if (forcedInf) d.tgt = forcedInf;
        if (!inRange(d.tgt)) {
          d.tgt = pickDefenseTarget(d);
          d.charge = 0;
          d.multi = false;
          d.multiT = 0;
          d.beamTargets = null;
        }
        if (!d.tgt) continue;

        d.charge = Math.min(1, d.charge + dt / INFERNO.rampTime);
        d.multiT += dt;
        const mult = 1 + 2 * d.charge; // одиночный луч: 1× → 3×
        const whirlCut = (d.heroSlowUntil > S.clock && d.heroSlowFactor > 1) ? 1 / d.heroSlowFactor : 1;

        // Перегрев: непрерывный огонь дольше multiAfter секунд или 5+ уровень.
        if (!d.multi && (d.level >= 5 || d.multiT >= INFERNO.multiAfter)) {
          d.multi = true;
        }

        if (d.multi) {
          const list = pickDefenseTargets(d, INFERNO.multiTargets);
          if (!list.length) {
            d.tgt = null;
            d.charge = 0;
            d.multi = false;
            d.multiT = 0;
            d.beamTargets = null;
            continue;
          }
          d.tgt = list[0];
          d.beamTargets = list;
          // Каждая цель получает долю DPS: 0.7 базового на старте, до 1.0 с разогревом.
          const share = INFERNO.multiShare + (1 - INFERNO.multiShare) * d.charge;
          const dmg = Math.max(1, d.meta.dps) * share * dt * whirlCut;
          for (let k = 0; k < list.length; k++) damageUnit(list[k], dmg, 'defense');
          d.beam = 0.1;
          d.aim = Math.atan2(list[0].y - d.cy, list[0].x - d.cx);
          if (Math.random() < dt * 1.5) sfx('shoot');
          continue;
        }

        d.beamTargets = null;
        damageUnit(d.tgt, Math.max(1, d.meta.dps) * mult * dt * whirlCut, 'defense');
        d.beam = 0.1;
        d.aim = Math.atan2(d.tgt.y - d.cy, d.tgt.x - d.cx);
        if (Math.random() < dt * 1.5) sfx('shoot');
        continue;
      }

      const forced = forcedHeroTarget(d);
      if (forced) d.tgt = forced;
      if (d.retargetT <= 0 || !d.tgt || d.tgt.dead) {
        d.retargetT = 0.4;
        if (!d.tgt || d.tgt.dead) d.tgt = pickDefenseTarget(d);
        else {
          const dist = Math.hypot(d.tgt.x - d.cx, d.tgt.y - d.cy);
          if (dist > defenseRange(d) || dist < d.meta.minRange) d.tgt = pickDefenseTarget(d);
        }
      }
      if (d.tgt && d.cd <= 0) shootDefense(d);
    }
  }

  /* ================= эффекты ================= */
  function addEffect(kind, x, y, dur, size) {
    if (!qAllows('particles')) return;
    if (kind === 'explosion' && fxExplosion(x, y, size || 30)) return;
    const cap = (Sky.Quality && Sky.Quality.level && Sky.Quality.level() === 'low') ? 30 : 90;
    if (S.effects.length > cap) return;
    S.effects.push({
      kind, x, y,
      t: 0,
      dur: dur || 0.5,
      size: size || 16,
      rot: Math.random() * TAU,
      vx: (kind === 'puff' || kind === 'dust') ? (Math.random() - 0.5) * 0.45 : 0,
      vy: (kind === 'puff' || kind === 'dust') ? -0.25 - Math.random() * 0.5 : 0
    });
  }

  function updateEffects(dt) {
    for (let i = S.effects.length - 1; i >= 0; i--) {
      const e = S.effects[i];
      e.t += dt;
      if (e.kind === 'puff' || e.kind === 'dust') { e.x += e.vx * dt; e.y += e.vy * dt; }
      if (e.t >= e.dur) S.effects.splice(i, 1);
    }
    // дым разрушенных зданий
    if (!qAllows('particles')) return;
    for (let i = 0; i < S.buildings.length; i++) {
      const b = S.buildings[i];
      if (!b.destroyed) continue;
      b.smokeT -= dt;
      if (b.smokeT <= 0 && S.effects.length < 70) {
        b.smokeT = 1.1 + Math.random() * 1.2;
        addEffect('puff', b.cx + (Math.random() - 0.5) * b.w * 0.6, b.cy, 1.2, 14 + Math.random() * 8);
      }
    }
  }

  /* ================= заклинания в бою ================= */
  function spellsAvailable() {
    return S.spellOrder.length > 0;
  }

  function spellTotalCount() {
    let n = 0;
    for (const id in S.spells) n += S.spells[id] || 0;
    return n;
  }

  function selectSpell(id) {
    if (!S.spells[id] || S.spells[id] <= 0) {
      flashHint('Эти закончились');
      return;
    }
    S.selectedSpell = id;
    S.selected = null;
    S.selectedCard = null;
    for (const k in S.cards) {
      S.cards[k].card.classList.remove('sel');
      S.cards[k].card.setAttribute('aria-pressed', 'false');
    }
    for (const k in S.spellCards) {
      const on = k === id;
      S.spellCards[k].card.classList.toggle('sel', on);
      S.spellCards[k].card.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    updateHint();
    sfx('click');
  }

  function clearSpellSelection() {
    S.selectedSpell = null;
    for (const k in S.spellCards) {
      S.spellCards[k].card.classList.remove('sel');
      S.spellCards[k].card.setAttribute('aria-pressed', 'false');
    }
  }

  function setSpellTrayMode(mode) {
    if (!S.ui || !S.ui.spellTray) return;
    const spellsMode = mode === 'spells';
    S.spellTray = spellsMode ? 'spells' : 'troops';
    if (S.ui.tray) S.ui.tray.style.display = spellsMode ? 'none' : 'flex';
    S.ui.spellTray.style.display = spellsMode ? 'flex' : 'none';
    if (S.ui.spellBtn) S.ui.spellBtn.classList.toggle('active', spellsMode);
    if (!spellsMode) {
      clearSpellSelection();
      updateHint();
    } else {
      S.selected = null;
      S.selectedCard = null;
      for (const k in S.cards) {
        S.cards[k].card.classList.remove('sel');
        S.cards[k].card.setAttribute('aria-pressed', 'false');
      }
      updateHint();
      if (!S.spellHintSeen && spellsAvailable()) {
        S.spellHintSeen = true;
        flashHint('Тапни по полю — заклинание сработает');
      }
    }
    syncHudSpells();
    sfx('toggle');
  }

  function syncHudSpells() {
    if (!S.ui || !S.ui.spellBtn) return;
    const on = S.spellTray === 'spells';
    S.ui.spellBtn.classList.toggle('active', on);
    S.ui.spellBtn.style.boxShadow = on
      ? '0 0 0 3px #ffcf57, 0 4px 0 rgba(0,0,0,.3)'
      : '0 4px 0 rgba(0,0,0,.3)';
    const use = S.ui.spellBtn.querySelector('use');
    if (use) use.setAttribute('href', on ? '#i-swords' : '#i-star');
    const lbl = S.ui.spellBtn.querySelector('.spell-label');
    if (lbl) lbl.textContent = on ? 'Войска' : 'Заклинания';
  }

  function toggleSpellTray() {
    if (!spellsAvailable()) {
      flashHint('Сначала свари заклинания');
      return;
    }
    setSpellTrayMode(S.spellTray === 'spells' ? 'troops' : 'spells');
  }

  function updateSpellTray() {
    let total = 0;
    for (const id in S.spellCards) {
      const c = S.spellCards[id];
      const n = S.spells[id] || 0;
      total += n;
      if (c.cnt) c.cnt.textContent = String(n);
      c.card.classList.toggle('empty', n <= 0);
      const isSel = S.selectedSpell === id && n > 0;
      c.card.classList.toggle('sel', isSel);
      c.card.setAttribute('aria-pressed', isSel ? 'true' : 'false');
      c.card.setAttribute('aria-label', c.name + ', уровень ' + (c.level || 1) +
        ', осталось ' + n);
    }
    if (S.ui && S.ui.spellBtn) {
      const badge = S.ui.spellBtn.querySelector('.spell-count');
      if (badge) badge.textContent = String(total);
      S.ui.spellBtn.classList.toggle('empty', total <= 0);
      S.ui.spellBtn.style.display = S.spellOrder.length ? 'flex' : 'none';
    }
  }

  function jumpApply(sp) {
    for (let i = 0; i < S.walls.length; i++) {
      const w = S.walls[i];
      if (w.destroyed) continue;
      if (rectDist(sp.x, sp.y, w) <= (sp.r || 3) + 0.4) {
        w.jumpedUntil = Math.max(w.jumpedUntil || 0, sp.until);
      }
    }
    // пересчитываем пути: теперь к цели можно пройти через стены
    for (let i = 0; i < S.units.length; i++) {
      const u = S.units[i];
      if (u.dead || u.role === 'tselitel' || isDefenderUnit(u)) continue;
      if (u.target && u.target.wall && (u.target.jumpedUntil > S.clock)) u.target = null;
      u.path = null;
      u.pathT = 0;
    }
  }

  function triggerShake(mag, dur) {
    if (qReduced() || !qAllows('motion')) return;
    S.shake = {
      t: 0,
      dur: Math.max(0.15, dur || 0.45),
      mag: Math.max(2, mag || 8),
      seed: Math.random() * 10
    };
  }

  function updateShake(dt) {
    if (!S.shake) return;
    S.shake.t += dt;
    if (S.shake.t >= S.shake.dur) S.shake = null;
  }

  // Тряска доски: сдвигаем уже открытую изометрическую камеру.
  function applyShake(ctx) {
    if (!S.shake) return;
    if (qReduced() || !qAllows('motion')) return;
    const k = 1 - clamp(S.shake.t / S.shake.dur, 0, 1);
    const z = Math.max(0.35, (Sky.Iso && Sky.Iso.cam && Sky.Iso.cam.zoom) || 1);
    const mag = S.shake.mag * k * k / z;
    const t = S.shake.t;
    const s = S.shake.seed;
    ctx.translate(Math.sin(t * 47 + s) * mag, Math.cos(t * 61 + s) * mag * 0.6);
  }

  // «Обвал»: рвёт здания и стены в радиусе. Свои войска не задевает.
  function applyQuake(sp, st) {
    st = st || {};
    const x = sp.x, y = sp.y;
    const r = numOr(sp.r, numOr(st.radius, 3));
    const dmg = Math.max(20, numOr(st.damage, 240));
    const wallFactor = Math.max(1, numOr(st.wallFactor, 3));
    let buildings = 0, walls = 0;

    for (let i = 0; i < S.buildings.length; i++) {
      const b = S.buildings[i];
      if (b.destroyed) continue;
      if (rectDist(x, y, b) > r) continue;
      damageBuilding(b, dmg, 'spell');
      buildings++;
    }
    for (let i = 0; i < S.walls.length; i++) {
      const w = S.walls[i];
      if (w.destroyed) continue;
      if (rectDist(x, y, w) > r) continue;
      damageBuilding(w, dmg * wallFactor, 'spell');
      walls++;
    }

    addEffect('explosion', x, y, 0.75, Math.max(34, r * 13));
    const dust = Math.min(18, 8 + Math.round(r * 2));
    for (let i = 0; i < dust; i++) {
      const a = Math.random() * TAU;
      const rr = Math.sqrt(Math.random()) * r;
      addEffect('dust', x + Math.cos(a) * rr, y + Math.sin(a) * rr,
        0.75 + Math.random() * 0.5, 12 + Math.random() * 14);
    }
    triggerShake(7 + r * 1.6, 0.5);
    sfx('boom');
    return { buildings, walls, damage: dmg, wallFactor, radius: r };
  }

  function castSpellAt(tx, ty) {
    if (!S.selectedSpell || S.over) return;
    if (tx < 0 || ty < 0 || tx >= N || ty >= N) return;
    const id = S.selectedSpell;
    if (!S.spells[id] || S.spells[id] <= 0) {
      flashHint('Заклинания закончились');
      clearSpellSelection();
      updateSpellTray();
      updateHint();
      return;
    }
    const st = spellStatsOf(id);
    if (!st) return;

    // списываем из запаса (и из сохранения)
    let consumed = false;
    try {
      if (Sky.State && typeof Sky.State.consumeSpell === 'function') consumed = Sky.State.consumeSpell(id);
    } catch (e) { consumed = false; }
    if (!consumed) {
      flashHint('Заклинания закончились');
      clearSpellSelection();
      updateSpellTray();
      updateHint();
      return;
    }
    S.spells[id] = Math.max(0, (S.spells[id] | 0) - 1);
    try { if (Sky.State && Sky.State.addStat) Sky.State.addStat('spellsUsed'); } catch (e) { /* ignore */ }

    if (!S.started) {
      S.started = true;
      S.timeLeft = C.BATTLE_TIME;
      hideDock();
    }

    const r = st.radius || 3;
    const dur = st.duration || 0;
    const x = tx + 0.5, y = ty + 0.5;
    const instant = dur <= 0 || !!INSTANT_SPELLS[id];
    const sp = {
      id, x, y, r,
      color: st.color || '#ffcf57',
      dur,
      until: S.clock + (instant ? 0.55 : Math.max(dur, 0.55)),
      instant,
      stats: st,
      seed: Math.random() * 1000
    };
    let castNote = '';

    if (id === 'lightning') {
      const dmg = Math.max(20, st.damage || 200);
      const hits = S.buildings.concat(S.walls);
      for (let i = 0; i < hits.length; i++) {
        const b = hits[i];
        if (b.destroyed) continue;
        if (rectDist(x, y, b) <= r) damageBuilding(b, dmg, 'spell');
      }
      S.lightningFx.push({ x, y, t: 0, dur: 0.55, seed: Math.random() * 1000 });
      addEffect('explosion', x, y, 0.5, 30 + r * 8);
      sfx('lightning_rod');
    } else if (id === 'quake') {
      applyQuake(sp, st);
    } else if (id === 'bones') {
      summonBones(x, y, st);
    } else if (id === 'bats') {
      summonBats(x, y, st);
    } else if (id === 'double') {
      const n = cloneFriendlyTroops(x, y, st);
      if (!n) castNote = 'Нет войск в зоне';
    } else {
      if (id === 'jump') jumpApply(sp);
      sfx('magic');
    }

    S.activeSpells.push(sp);
    updateSpellTray();
    if (!S.spells[id]) {
      clearSpellSelection();
      flashHint('Заклинания закончились');
    } else {
      flashHint(castNote || (spellLabel(id) + '!'));
    }
    updateHint();
  }

  function updateSpells(dt) {
    const now = S.clock;
    // ярость и ветер действуют только пока юнит стоит в зоне
    for (let i = 0; i < S.units.length; i++) {
      S.units[i].rageFactor = 0;
      S.units[i].windFactor = 0;
    }

    const keep = [];
    for (let i = 0; i < S.activeSpells.length; i++) {
      const sp = S.activeSpells[i];
      if (now >= sp.until) continue;
      keep.push(sp);
      if (sp.instant) continue;

      if (sp.id === 'heal') {
        const total = Math.max(1, (sp.stats && sp.stats.heal) || 400);
        let n = 0;
        for (let k = 0; k < S.units.length; k++) {
          const u = S.units[k];
          if (u.dead || isDefenderUnit(u) || u.hp >= u.maxHp) continue;
          if (!inSpellRadius(sp, u.x, u.y, 0.15)) continue;
          n++;
        }
        if (n > 0) {
          const rate = total / Math.max(0.1, sp.dur || 1) / n;
          for (let k = 0; k < S.units.length; k++) {
            const u = S.units[k];
            if (u.dead || isDefenderUnit(u) || u.hp >= u.maxHp) continue;
            if (!inSpellRadius(sp, u.x, u.y, 0.15)) continue;
            u.hp = Math.min(u.maxHp, u.hp + rate * dt);
          }
        }
      } else if (sp.id === 'rage') {
        const factor = Math.max(1.05, (sp.stats && sp.stats.factor) || 1.3);
        for (let k = 0; k < S.units.length; k++) {
          const u = S.units[k];
          if (u.dead || isDefenderUnit(u) || !inSpellRadius(sp, u.x, u.y, 0.2)) continue;
          u.rageFactor = Math.max(u.rageFactor || 0, factor);
        }
      } else if (sp.id === 'tailwind') {
        const st = sp.stats || {};
        const factor = Math.max(1.05, numOr(st.speedFactor, numOr(st.factor, 1.6)));
        for (let k = 0; k < S.units.length; k++) {
          const u = S.units[k];
          if (u.dead || isDefenderUnit(u) || !inSpellRadius(sp, u.x, u.y, 0.2)) continue;
          u.windFactor = Math.max(u.windFactor || 0, factor);
        }
        if (dt > 0 && Math.random() < dt * 3.5) {
          const a = Math.random() * TAU;
          const rr = Math.sqrt(Math.random()) * (sp.r || 3);
          addEffect('wind', sp.x + Math.cos(a) * rr, sp.y + Math.sin(a) * rr,
            0.65, 24 + Math.random() * 18);
        }
      } else if (sp.id === 'jump') {
        jumpApply(sp);
      } else if (sp.id === 'freeze') {
        for (let k = 0; k < S.defenses.length; k++) {
          const d = S.defenses[k];
          if (d.destroyed) continue;
          if (!inSpellRadius(sp, d.cx, d.cy, 0.3)) continue;
          d.frozenUntil = Math.max(d.frozenUntil || 0, sp.until);
        }
      } else if (sp.id === 'curse') {
        const st = sp.stats || {};
        const rate = st.attackSlow > 0 && st.attackSlow <= 1 ? st.attackSlow : 0.7;
        const dmgF = st.damageFactor > 0 && st.damageFactor < 1 ? st.damageFactor : 0.8;
        for (let k = 0; k < S.defenses.length; k++) {
          const d = S.defenses[k];
          if (d.destroyed) continue;
          if (!inSpellRadius(sp, d.cx, d.cy, 0.3)) continue;
          d.curseUntil = Math.max(d.curseUntil || 0, sp.until);
          d.curseAttackSlow = rate;
          d.curseDamage = dmgF;
        }
      } else if (sp.id === 'poison') {
        const dps = Math.max(1, (sp.stats && sp.stats.dps) || 60);
        for (let k = 0; k < S.defenses.length; k++) {
          const d = S.defenses[k];
          if (d.destroyed) continue;
          if (!inSpellRadius(sp, d.cx, d.cy, 0.3)) continue;
          d.poisonUntil = Math.max(d.poisonUntil || 0, sp.until);
          damageBuilding(d, dps * dt, 'spell');
        }
      }
    }
    S.activeSpells = keep;

    // Призывы и клоны живут ограниченное время и тихо исчезают.
    expireTemporaryUnits();

    for (let i = S.lightningFx.length - 1; i >= 0; i--) {
      const f = S.lightningFx[i];
      f.t += dt;
      if (f.t >= f.dur) S.lightningFx.splice(i, 1);
    }
  }

  function drawSpellIcon(canvas, id) {
    if (Sky.SpellArt && typeof Sky.SpellArt.drawIcon === 'function') {
      try { Sky.SpellArt.drawIcon(canvas, id); return; } catch (e) { /* fallback */ }
    }
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const col = spellColorOf(id);
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.42, 0, TAU);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = '#26324a';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold ' + Math.round(w * 0.4) + 'px -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spellLabel(id).charAt(0).toUpperCase(), w / 2, h / 2 + 2);
  }

  /* ================= завершение ================= */
  function armyTotal() {
    let n = 0;
    for (const k in S.army) n += S.army[k] || 0;
    return n;
  }

  function finish(reason) {
    if (S.over) return;
    S.over = true;
    S.winDelay = -1;
    const stars = S.stars;
    const percent = S.percent;
    const isPve = !!S.pve;
    const isWar = !isPve && !!S.war && !!S.war.mirrorId;
    // Лут уже собран по ходу боя (прогрессивно с ресурсных зданий).
    // В конце ничего не начисляем повторно — только отдаём собранное.
    const got = isWar ? { gold: 0, elixir: 0, dark: 0 } : (S.loot || { gold: 0, elixir: 0, dark: 0 });
    const res = {
      stars,
      percent,
      trophies: (isPve || isWar) ? 0 : (stars >= 2 ? 25 : stars === 1 ? 12 : -8),
      th: S.enemy ? S.enemy.th : 1,
      pvp: !isPve && !isWar,
      clanWar: isWar,
      thDown: !!S.thDown,
      loot: {
        gold: Math.max(0, Math.round(got.gold || 0)),
        elixir: Math.max(0, Math.round(got.elixir || 0)),
        dark: Math.max(0, Math.round(got.dark || 0))
      }
    };
    if (isWar) res.loot = { gold: 0, elixir: 0, dark: 0 };
    if (isPve && S.pve) {
      res.pveId = S.pve.id;
      res.levelName = S.pve.name || '';
      res.regionName = S.pve.regionName || '';
      if (S.pve.eventBoss) res.bossEvent = S.pve.eventBoss;
    } else if (!isPve && !isWar && S.pvp && S.pvp.name) {
      res.opponentName = String(S.pvp.name);
    } else if (isWar) {
      res.opponentName = S.war.defenderName || 'Игрок';
      res.ticketId = String(S.war.ticketId || '');
    }
    if (!isWar) {
      try {
        if (Sky.State && Sky.State.applyBattleResult) Sky.State.applyBattleResult(res);
      } catch (e) { console.warn('[battle] результат', e); }
    }
    if (isPve && S.pve && S.pve.eventBoss === 'ny2026' &&
        Sky.Events && typeof Sky.Events.onBossBattleResult === 'function') {
      try {
        S.bossResult = Sky.Events.onBossBattleResult(res);
      } catch (e) { console.warn('[battle] событие-босс', e); }
    } else if (isPve && Sky.Pve && typeof Sky.Pve.onBattleResult === 'function') {
      try {
        // В res уже лежат реально начисленные алмазы (applyBattleResult).
        S.pveResult = Sky.Pve.onBattleResult(S.pve.id, res);
      } catch (e) { console.warn('[battle] PvE-результат', e); }
    }
    /* Реальный бой на арене (облачная база): отчёт защитнику. Sky.Pvp
       отправит его только если бой шёл по базе игрока. Для AI — no-op. */
    if (!isPve && !isWar && Sky.Pvp && typeof Sky.Pvp.onBattleFinished === 'function') {
      try { Sky.Pvp.onBattleFinished(res); } catch (e) { console.warn('[battle] PvP-отчёт', e); }
    }
    if (isWar && Sky.Clan && typeof Sky.Clan.onBattleFinished === 'function') {
      try { Sky.Clan.onBattleFinished(res, S.war); } catch (e) { console.warn('[battle] отчёт войны кланов', e); }
    }
    /* Война кланов не проходит через State.applyBattleResult, поэтому
       battle_end для неё отправляем отдельно — как режим clanwar. */
    if (isWar && Sky.Track) {
      try {
        const warTrack = {
          mode: 'clanwar',
          stars: Math.max(0, Math.min(3, Math.floor(Number(stars) || 0))),
          pct: Math.max(0, Math.min(100, Math.round(Number(percent) || 0))),
          win: stars > 0,
          th: Math.max(0, Math.min(99, Number(res.th) || 0)),
          loot: 0
        };
        if (typeof Sky.Track.battleEnd === 'function') Sky.Track.battleEnd(warTrack);
        else if (typeof Sky.Track.event === 'function') Sky.Track.event('battle_end', warTrack);
      } catch (e) { /* аналитика не должна влиять на бой */ }
    }
    hideDock();
    S.activeSpells.length = 0;
    S.lightningFx.length = 0;
    S.heroFx.length = 0;
    S.defenderFx.length = 0;
    S.shake = null;
    for (let i = 0; i < S.units.length; i++) {
      S.units[i].rageFactor = 0;
      S.units[i].windFactor = 0;
    }
    // Выжившие герои доступны сразу (даже если способность на откате).
    // Погибшие восстанавливаются вместе с откатом способности.
    const deadHeroes = [];
    const addDead = (id) => { if (id && S.heroSet[id] && deadHeroes.indexOf(id) < 0) deadHeroes.push(id); };
    for (const id in S.heroDead) if (S.heroDead[id]) addDead(id);
    for (let i = 0; i < S.units.length; i++) {
      const u = S.units[i];
      if (u && !isDefenderUnit(u) && S.heroSet[u.id] && (u.dead || u.hp <= 0)) addDead(u.id);
    }
    if (deadHeroes.length) {
      try {
        if (Sky.State && typeof Sky.State.restHeroes === 'function') Sky.State.restHeroes(deadHeroes);
      } catch (e) { console.warn('[battle] восстановление героев', e); }
    }
    S.result = res;
    S.loot = res.loot;
    S.finished = true;
    sfx(stars > 0 ? 'win' : 'lose');
    if (stars > 0) {
      try { if (Sky.Audio && typeof Sky.Audio.winterChime === 'function') Sky.Audio.winterChime(); } catch (e) { /* ignore */ }
    }
    if (S.ui && S.ui.spellBtn) S.ui.spellBtn.classList.add('hidden');
    if (S.ui && S.ui.spellTray) S.ui.spellTray.classList.add('hidden');
    syncHud();
    later(showResult, 750);
    if (Sky.UI && Sky.UI.closeModal) { try { Sky.UI.closeModal(); } catch (e) { /* ignore */ } }
    void reason;
  }

  function computeScoreNow() {
    S.destroyed = 0;
    for (let i = 0; i < S.buildings.length; i++) if (S.buildings[i].destroyed) S.destroyed++;
    updateScore();
  }

  /* ================= DOM ================= */
  function setupTrayFade(tray) {
    if (!tray || !S.root) return null;
    const fade = el('div', 'tray-fade');
    fade.innerHTML = '<span>›</span>';
    fade.style.position = 'absolute';
    fade.style.width = '38px';
    fade.style.zIndex = '31';
    fade.style.display = 'none';
    fade.style.alignItems = 'center';
    fade.style.justifyContent = 'flex-end';
    fade.style.paddingRight = '5px';
    fade.style.boxSizing = 'border-box';
    fade.style.pointerEvents = 'none';
    fade.style.color = '#f3f6ff';
    fade.style.fontSize = '24px';
    fade.style.fontWeight = '800';
    fade.style.textShadow = '0 2px 0 rgba(0,0,0,.45)';
    fade.style.background = 'linear-gradient(90deg, rgba(30,41,66,0) 0%, rgba(30,41,66,.92) 55%)';
    fade.style.borderRadius = '0 20px 20px 0';
    S.root.appendChild(fade);

    const update = () => {
      if (!tray.isConnected) return;
      const r = tray.getBoundingClientRect();
      fade.style.left = Math.max(0, r.right - 38) + 'px';
      fade.style.top = r.top + 'px';
      fade.style.height = r.height + 'px';
      if (S.result) { fade.style.display = 'none'; return; }
      const scrollable = tray.scrollWidth > tray.clientWidth + 2;
      const atEnd = tray.scrollLeft + tray.clientWidth >= tray.scrollWidth - 2;
      fade.style.display = scrollable && !atEnd ? 'flex' : 'none';
    };
    tray.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    S._trayCleanup = () => {
      tray.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
    update();
    return fade;
  }

  function buildUI() {
    const root = document.getElementById('scene-ui');
    S.root = root;
    if (!root) return;
    root.innerHTML = '';

    const army = (Sky.State && Sky.State.game && Sky.State.game.army) || {};
    S.army = {};
    for (const id in army) {
      const n = army[id] | 0;
      const def = Sky.Data && Sky.Data.units && Sky.Data.units[id];
      if (n > 0 && !(def && def.kind === 'hero')) S.army[id] = n;
    }
    S.spells = {};
    S.spellCards = {};
    S.spellOrder = [];
    const allSpells = (Sky.Data && Sky.Data.spells) || {};
    const ownedSpells = (Sky.State && Sky.State.game && Sky.State.game.spells) || {};
    for (const id in ownedSpells) {
      const n = ownedSpells[id] | 0;
      if (n <= 0) continue;
      if (!spellUnlocked(id)) continue;
      S.spells[id] = n;
      S.spellOrder.push(id);
    }
    S.spellOrder.sort(function (a, b) {
      const da = allSpells[a] || {};
      const db = allSpells[b] || {};
      const ua = da.unlockTH || 1;
      const ub = db.unlockTH || 1;
      if (ua !== ub) return ua - ub;
      return String(da.name || a).localeCompare(String(db.name || b), 'ru');
    });

    S.heroSet = {};
    S.heroUsed = {};
    S.order = [];
    const HERO_ORDER = (Sky.State && typeof Sky.State.heroIds === 'function')
      ? Sky.State.heroIds()
      : ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets'];
    for (let i = 0; i < HERO_ORDER.length; i++) {
      const id = HERO_ORDER[i];
      const def = Sky.Data && Sky.Data.units && Sky.Data.units[id];
      if (!def) continue;
      const lvl = heroLevelOf(id);
      if (lvl <= 0) continue;
      // Погибший/восстанавливающийся или улучшающийся герой не берётся в бой
      // (выжившие доступны сразу, даже если способность на откате).
      let unavailable = false;
      try {
        if (Sky.State && typeof Sky.State.canBattleHero === 'function') {
          unavailable = !Sky.State.canBattleHero(id);
        } else {
          if (Sky.State && typeof Sky.State.heroIsRecovering === 'function') unavailable = !!Sky.State.heroIsRecovering(id);
          else if (Sky.State && typeof Sky.State.heroIsResting === 'function') unavailable = !!Sky.State.heroIsResting(id);
          if (Sky.State && typeof Sky.State.heroIsUpgrading === 'function' && Sky.State.heroIsUpgrading(id)) unavailable = true;
        }
      } catch (e) { unavailable = false; }
      if (unavailable) continue;
      S.heroSet[id] = true;
      S.heroUsed[id] = false;
      S.order.push(id);
    }
    for (const id in S.army) S.order.push(id);
    // Заранее подтягиваем боевые кадры (attack/death) героев, которые
    // участвуют в бою: свои выбранные + защитники базы. Не блокирует старт.
    try {
      const AA = Sky.Assets;
      if (AA && typeof AA.preloadUnitAnims === 'function') {
        for (const hid in S.heroSet) {
          AA.preloadUnitAnims(hid, heroLevelOf(hid), ['attack', 'death']);
        }
        const dh = (S.enemy && Array.isArray(S.enemy.heroes)) ? S.enemy.heroes : [];
        for (let di = 0; di < dh.length; di++) {
          if (dh[di] && dh[di].id) {
            AA.preloadUnitAnims(dh[di].id, dh[di].level, ['idle', 'walk', 'attack', 'death']);
          }
        }
      }
    } catch (e) { /* ignore */ }

    // верхняя панель (слева; кнопки — отдельным правым столбиком)
    const top = el('div', 'battle-top');
    top.innerHTML =
      '<div class="stars-mini" id="b-stars">' + starSvg() + starSvg() + starSvg() + '</div>' +
      '<span class="battle-pct" id="b-pct">0%</span>' +
      '<span class="battle-timer" id="b-timer">' + fmtTime(S.timeLeft) + '</span>';
    root.appendChild(top);

    // счётчики собранного лута (появляются, если на базе есть что грабить)
    let lootBox = null;
    let lootRefs = null;
    const lootTotals = S.lootTotal || {};
    for (let i = 0; i < LOOT_CURS.length; i++) {
      const cur = LOOT_CURS[i];
      if (!((lootTotals[cur] || 0) > 0)) continue;
      if (!lootBox) {
        lootBox = el('div', 'battle-loot');
      }
      const item = el('span');
      item.innerHTML = '<svg aria-hidden="true" style="width:17px;height:17px;display:block">' +
        '<use href="#' + LOOT_ICON[cur] + '"></use></svg>';
      const num = el('span', '', '0');
      num.style.fontVariantNumeric = 'tabular-nums';
      item.appendChild(num);
      lootBox.appendChild(item);
      if (!lootRefs) lootRefs = {};
      lootRefs[cur] = { item, num };
    }
    if (lootBox) root.appendChild(lootBox);

    // правый столбик: «Сдаться» и «Вся база» (тап-зона >= 44px)
    const side = el('div', 'battle-side');
    const sur = el('button', 'btn btn-sm btn-dark battle-btn', 'Сдаться');
    sur.type = 'button';
    sur.addEventListener('click', confirmSurrender);
    side.appendChild(sur);

    // «Вся база» — быстрый fit на телефоне
    const fitBtn = el('button', 'btn btn-sm btn-dark battle-btn', 'Вся база');
    fitBtn.type = 'button';
    fitBtn.addEventListener('click', function () {
      fitCamera(true);
      sfx('click');
    });
    side.appendChild(fitBtn);
    root.appendChild(side);

    // подсказка
    const hint = el('div', 'battle-hint', 'Выбери войско');
    hint.id = 'b-hint';
    hint.style.bottom = 'calc(136px + var(--safe-b))';
    root.appendChild(hint);

    // лента войск
    let trayFade = null;
    if (S.order.length) {
      const tray = el('div', 'troop-tray panel');
      tray.id = 'b-tray';
      const compact = S.order.length > 4;
      if (compact) {
        tray.style.gap = '4px';
        tray.style.padding = '6px';
      }
      for (let i = 0; i < S.order.length; i++) {
        const id = S.order[i];
        const def = Sky.Data && Sky.Data.units && Sky.Data.units[id];
        if (!def) continue;
        const isHero = def.kind === 'hero';
        const card = el('div', 'troop-card' + (isHero ? ' hero-card' : ''));
        card.setAttribute('data-id', id);
        card.setAttribute('role', 'button');
        card.setAttribute('tabindex', '0');
        card.setAttribute('aria-pressed', 'false');
        if (compact) {
          card.style.width = isHero ? '84px' : '64px';
          card.style.minWidth = isHero ? '84px' : '64px';
          card.style.height = '94px';
        } else if (isHero) {
          card.style.width = '92px';
          card.style.minWidth = '92px';
          card.style.height = '108px';
        }
        const artSize = compact ? '58px' : '68px';
        const artTop = compact ? '10px' : '14px';
        if (isHero) {
          card.style.borderColor = '#ffcf57';
          card.style.boxShadow = '0 0 0 2px rgba(255,207,87,.25), 0 4px 0 rgba(0,0,0,.3)';
        }
        const cv = document.createElement('canvas');
        cv.width = 132;
        cv.height = 132;
        cv.style.width = artSize;
        cv.style.height = artSize;
        cv.style.top = artTop;
        card.appendChild(cv);
        // 3D-портрет (иконка) поверх canvas-fallback: войска — из troop_portraits,
        // герои — из heroes_new. Если картинка не загрузилась, canvas остаётся.
        const portrait = document.createElement('img');
        portrait.className = 'uc-unit-img';
        portrait.alt = '';
        portrait.decoding = 'async';
        portrait.draggable = false;
        portrait.style.width = artSize;
        portrait.style.height = artSize;
        portrait.style.top = artTop;
        portrait.onload = function () {
          if (portrait.naturalWidth > 0) card.classList.add('has-img');
        };
        portrait.onerror = function () {
          card.classList.remove('has-img');
          if (portrait.parentNode) portrait.parentNode.removeChild(portrait);
        };
        portrait.src = trayPortraitSrc(id, def, isHero);
        card.appendChild(portrait);
        const nm = el('span', '', def.name || id);
        nm.style.position = 'relative';
        nm.style.fontSize = compact ? '11px' : '12px';
        nm.style.fontWeight = '900';
        nm.style.maxWidth = isHero ? (compact ? '44px' : '52px') : (compact ? '52px' : '64px');
        nm.style.overflow = 'hidden';
        nm.style.textOverflow = 'ellipsis';
        nm.style.whiteSpace = 'nowrap';
        nm.style.zIndex = '2';
        if (isHero) {
          nm.style.alignSelf = 'flex-start';
          nm.style.marginLeft = '4px';
          nm.style.textAlign = 'left';
        }
        card.appendChild(nm);
        const cnt = el('span', 'cnt', isHero ? '♛' : String(S.army[id] || 0));
        if (compact) cnt.style.fontSize = '12px';
        card.appendChild(cnt);
        const lvl = unitLevelOf(id);
        const lv = el('span', '', 'Ур. ' + lvl);
        lv.style.position = 'absolute';
        lv.style.left = compact ? '2px' : '3px';
        lv.style.top = compact ? '2px' : '3px';
        lv.style.zIndex = '3';
        lv.style.fontSize = compact ? '10px' : '10.5px';
        lv.style.fontWeight = '900';
        lv.style.lineHeight = '1.3';
        lv.style.padding = compact ? '0 4px' : '1px 5px';
        lv.style.borderRadius = '999px';
        lv.style.background = 'rgba(20,29,47,.82)';
        lv.style.border = '1px solid rgba(255,255,255,.22)';
        lv.style.color = '#ffe28a';
        lv.style.pointerEvents = 'none';
        card.appendChild(lv);
        let heroLabel = null;
        if (isHero) {
          heroLabel = el('span', '', 'ГЕРОЙ');
          heroLabel.style.position = 'absolute';
          heroLabel.style.left = '4px';
          heroLabel.style.bottom = compact ? '20px' : '24px';
          heroLabel.style.zIndex = '3';
          heroLabel.style.fontSize = compact ? '9px' : '9.5px';
          heroLabel.style.fontWeight = '900';
          heroLabel.style.lineHeight = '1.35';
          heroLabel.style.padding = compact ? '0 3px' : '0 4px';
          heroLabel.style.borderRadius = '5px';
          heroLabel.style.background = '#ffcf57';
          heroLabel.style.color = '#3a2a00';
          heroLabel.style.whiteSpace = 'nowrap';
          heroLabel.style.pointerEvents = 'none';
          card.appendChild(heroLabel);
        }
        let abBtn = null;
        let abIco = null;
        const ab = isHero ? heroAbilityOf(id) : null;
        if (ab) {
          abBtn = el('button', 'hero-ab');
          abBtn.type = 'button';
          abBtn.title = (ab.name || 'Способность') + ': ' + (ab.desc || '');
          abBtn.setAttribute('aria-label', ab.name || 'Способность героя');
          abBtn.style.position = 'absolute';
          abBtn.style.right = '-4px';
          abBtn.style.bottom = '-4px';
          /* Тап-зона 44×44, визуально — компактный круг 28px. */
          abBtn.style.width = '44px';
          abBtn.style.height = '44px';
          abBtn.style.minWidth = '44px';
          abBtn.style.minHeight = '44px';
          abBtn.style.padding = '0';
          abBtn.style.borderRadius = '50%';
          abBtn.style.border = '0';
          abBtn.style.background = 'transparent';
          abBtn.style.zIndex = '5';
          abBtn.style.lineHeight = '1';
          abBtn.style.display = 'flex';
          abBtn.style.alignItems = 'flex-end';
          abBtn.style.justifyContent = 'flex-end';
          abBtn.style.boxShadow = 'none';
          abBtn.style.cursor = 'pointer';
          abIco = el('span', 'hero-ab-ico', '⚡');
          abIco.style.width = '28px';
          abIco.style.height = '28px';
          abIco.style.margin = '0 3px 3px 0';
          abIco.style.borderRadius = '50%';
          abIco.style.border = '2px solid rgba(0,0,0,.35)';
          abIco.style.background = '#ffcf57';
          abIco.style.color = '#3a2a00';
          abIco.style.fontSize = compact ? '13px' : '14px';
          abIco.style.fontWeight = '900';
          abIco.style.display = 'flex';
          abIco.style.alignItems = 'center';
          abIco.style.justifyContent = 'center';
          abIco.style.boxSizing = 'border-box';
          abIco.style.pointerEvents = 'none';
          abBtn.appendChild(abIco);
          abBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            activateHeroAbility(id);
          });
          card.appendChild(abBtn);
        }
        const cardLabel = function () {
          const n = isHero ? (S.heroUsed[id] ? 0 : 1) : (S.army[id] || 0);
          const state = isHero
            ? (S.heroUsed[id] ? ', высажен' : ', герой')
            : ', осталось ' + n;
          return (def.name || id) + ', уровень ' + lvl + state;
        };
        card.setAttribute('aria-label', cardLabel());
        card.addEventListener('click', () => selectUnit(id));
        card.addEventListener('keydown', function (ev) {
          if (ev.target && ev.target.closest && ev.target.closest('.hero-ab')) return;
          if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
            ev.preventDefault();
            selectUnit(id);
          }
        });
        tray.appendChild(card);
        S.cards[id] = {
          card, cnt, name: def.name || id, level: lvl,
          hero: isHero, heroLabel, abBtn, abIco, ability: ab, cardLabel
        };
        drawThumb(cv, id);
      }
      root.appendChild(tray);
      trayFade = setupTrayFade(tray);
    }

    // ---- заклинания: кнопка-переключатель и лента карточек ----
    let spellBtn = null;
    let spellTray = null;
    if (S.spellOrder.length) {
      spellBtn = el('button', 'btn');
      spellBtn.id = 'b-spell-btn';
      spellBtn.type = 'button';
      spellBtn.setAttribute('aria-label', 'Заклинания');
      spellBtn.innerHTML =
        '<svg aria-hidden="true" style="width:24px;height:24px;display:block"><use href="#i-star"></use></svg>' +
        '<span class="spell-label" style="font-size:11px;font-weight:900;line-height:1.1;position:relative;z-index:2">Заклинания</span>' +
        '<span class="spell-count" style="position:absolute;right:1px;top:1px;min-width:21px;height:21px;' +
        'padding:0 5px;border-radius:999px;background:#ffcf57;color:#3a2a00;font-size:12px;font-weight:800;' +
        'display:flex;align-items:center;justify-content:center;line-height:1;box-shadow:0 2px 0 rgba(0,0,0,.3)">' +
        spellTotalCount() + '</span>';
      spellBtn.style.position = 'absolute';
      spellBtn.style.left = '8px';
      spellBtn.style.bottom = 'calc(168px + var(--safe-b))';
      spellBtn.style.width = '84px';
      spellBtn.style.height = '64px';
      spellBtn.style.minHeight = '64px';
      spellBtn.style.padding = '2px 0';
      spellBtn.style.borderRadius = '18px';
      spellBtn.style.zIndex = '31';
      spellBtn.style.display = 'flex';
      spellBtn.style.flexDirection = 'column';
      spellBtn.style.gap = '0';
      spellBtn.style.alignItems = 'center';
      spellBtn.style.justifyContent = 'center';
      spellBtn.style.background = 'linear-gradient(180deg,#7a5cc7,#4b338f)';
      spellBtn.style.borderColor = '#2a1a56';
      spellBtn.style.color = '#ffe28a';
      spellBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        toggleSpellTray();
      });
      root.appendChild(spellBtn);

      spellTray = el('div', 'troop-tray panel');
      spellTray.id = 'b-spell-tray';
      spellTray.style.display = 'none';
      for (let i = 0; i < S.spellOrder.length; i++) {
        const id = S.spellOrder[i];
        const def = allSpells[id] || {};
        const card = el('div', 'troop-card');
        card.setAttribute('data-spell', id);
        card.setAttribute('role', 'button');
        card.setAttribute('tabindex', '0');
        card.setAttribute('aria-pressed', 'false');
        card.style.width = '70px';
        card.style.minWidth = '70px';
        card.style.height = '86px';
        card.style.borderColor = def.color || '#8a6ad0';
        const cv = document.createElement('canvas');
        cv.width = 132;
        cv.height = 132;
        cv.style.width = '58px';
        cv.style.height = '58px';
        card.appendChild(cv);
        const nm = el('span', '', def.name || id);
        nm.style.position = 'relative';
        nm.style.fontSize = '11px';
        nm.style.fontWeight = '900';
        nm.style.maxWidth = '62px';
        nm.style.overflow = 'hidden';
        nm.style.textOverflow = 'ellipsis';
        nm.style.whiteSpace = 'nowrap';
        nm.style.zIndex = '2';
        card.appendChild(nm);
        const cnt = el('span', 'cnt', String(S.spells[id] || 0));
        cnt.style.fontSize = '13px';
        card.appendChild(cnt);
        const spellLvl = ((spellStatsOf(id) || {}).lvl || 1);
        const lv = el('span', '', 'Ур. ' + spellLvl);
        lv.style.position = 'absolute';
        lv.style.left = '3px';
        lv.style.top = '3px';
        lv.style.zIndex = '3';
        lv.style.fontSize = '10px';
        lv.style.fontWeight = '900';
        lv.style.lineHeight = '1.3';
        lv.style.padding = '0 4px';
        lv.style.borderRadius = '999px';
        lv.style.background = 'rgba(20,29,47,.82)';
        lv.style.border = '1px solid rgba(255,255,255,.22)';
        lv.style.color = '#ffe28a';
        lv.style.pointerEvents = 'none';
        card.appendChild(lv);
        card.addEventListener('click', function () { selectSpell(id); });
        card.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
            ev.preventDefault();
            selectSpell(id);
          }
        });
        spellTray.appendChild(card);
        S.spellCards[id] = { card, cnt, name: def.name || id, level: spellLvl };
        card.setAttribute('aria-label', (def.name || id) + ', уровень ' + spellLvl +
          ', осталось ' + (S.spells[id] || 0));
        drawSpellIcon(cv, id);
      }
      root.appendChild(spellTray);
    }

    // пустая армия
    S.ui = {
      top,
      stars: top.querySelector('#b-stars'),
      pct: top.querySelector('#b-pct'),
      timer: top.querySelector('#b-timer'),
      loot: lootBox,
      lootRefs,
      hint,
      tray: root.querySelector('#b-tray'),
      trayFade,
      spellBtn,
      spellTray,
      surrender: sur,
      fit: fitBtn
    };
    updateSpellTray();
    syncHudSpells();
    if (!S.order.length) {
      showEmptyArmy();
    } else {
      syncHud();
      updateHint();
    }
  }

  function trayPortraitSrc(id, def, isHero) {
    if (isHero) return 'assets3d/heroes_new/' + id + '/icon.webp';
    try {
      if (Sky.Assets && typeof Sky.Assets.unitPortraitPath === 'function') {
        const p = Sky.Assets.unitPortraitPath(id, 'icon');
        if (p) return p;
      }
    } catch (e) { /* ignore */ }
    return 'assets3d/troop_portraits/' + id + '/icon.webp';
  }

  function drawThumb(canvas, id) {
    if (Sky.Art && typeof Sky.Art.unitThumb === 'function') {
      try {
        Sky.Art.unitThumb(canvas, id);
        return;
      } catch (e) { /* fallback */ }
    }
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const def = (Sky.Data && Sky.Data.units && Sky.Data.units[id]) || {};
    drawUnitFace(ctx, w / 2, h / 2 + 8, 30, def.color || '#e0b060', def);
  }

  function drawUnitFace(ctx, cx, cy, r, col, def) {
    ctx.save();
    // тело
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.5, r * 0.78, r * 0.9, 0, 0, TAU);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#26324a';
    ctx.stroke();
    // голова
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.55, r * 0.66, 0, TAU);
    ctx.fillStyle = '#ffd9a8';
    ctx.fill();
    ctx.stroke();
    // шлем/волосы
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.62, r * 0.72, Math.PI * 1.05, Math.PI * 1.95);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    ctx.stroke();
    // глаза
    ctx.fillStyle = '#26324a';
    ctx.beginPath();
    ctx.arc(cx - r * 0.24, cy - r * 0.45, r * 0.09, 0, TAU);
    ctx.arc(cx + r * 0.24, cy - r * 0.45, r * 0.09, 0, TAU);
    ctx.fill();
    // улыбка
    ctx.strokeStyle = '#26324a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.24, r * 0.22, 0.2, Math.PI - 0.2);
    ctx.stroke();
    ctx.restore();
  }

  function selectUnit(id) {
    const isHero = !!S.heroSet[id];
    if (isHero) {
      if (S.heroUsed[id]) {
        flashHint('Герой уже высажен');
        return;
      }
    } else if (!S.army[id] || S.army[id] <= 0) {
      flashHint('Эти закончились');
      return;
    }
    clearSpellSelection();
    S.selected = id;
    for (const k in S.cards) {
      const on = k === id && !S.heroUsed[k];
      S.cards[k].card.classList.toggle('sel', on);
      S.cards[k].card.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    S.selectedCard = S.cards[id] ? S.cards[id].card : null;
    updateHint();
    sfx('click');
  }

  function selectNext() {
    for (let i = 0; i < S.order.length; i++) {
      const id = S.order[i];
      if (S.heroSet[id] ? !S.heroUsed[id] : (S.army[id] || 0) > 0) {
        selectUnit(id);
        return true;
      }
    }
    S.selected = null;
    S.selectedCard = null;
    for (const k in S.cards) {
      S.cards[k].card.classList.remove('sel');
      S.cards[k].card.setAttribute('aria-pressed', 'false');
    }
    updateHint();
    return false;
  }

  function cooldownShort(sec) {
    sec = Math.max(0, Math.ceil(sec));
    if (sec >= 3600) {
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      return h + 'ч' + (m > 0 ? ' ' + m + 'м' : '');
    }
    if (sec >= 60) return Math.ceil(sec / 60) + 'м';
    return sec + 'с';
  }

  function cooldownLong(sec) {
    sec = Math.max(0, Math.ceil(sec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return h + 'ч' + (m > 0 ? ' ' + m + 'м' : '');
    if (m > 0) return m + 'м' + (s > 0 ? ' ' + s + 'с' : '');
    return s + 'с';
  }

  function syncHeroAbilityButtons() {
    for (const id in S.cards) {
      const c = S.cards[id];
      if (!c.hero || !c.abBtn) continue;
      const used = !!S.heroUsed[id];
      const inBattleUsed = heroAbilityUsed(id);
      const cdLeft = heroAbilityCooldownLeft(id);
      const cooling = cdLeft > 0.001;
      const hero = heroUnitOf(id);
      const alive = !!hero && !hero.dead;
      const forceUsed = heroDead(id);
      const canUse = used && alive && !forceUsed && !inBattleUsed && !cooling;
      const active = S.heroFx.some(f => f.heroId === id && S.clock < f.until);
      const abName = c.ability && c.ability.name ? c.ability.name : 'Способность';
      c.abBtn.disabled = !canUse;
      c.abBtn.style.opacity = used ? '1' : '.55';
      c.abBtn.style.cursor = canUse ? 'pointer' : 'default';
      let label;
      if (inBattleUsed) label = abName + ': использована';
      else if (forceUsed || (used && !alive)) label = abName + ': герой пал';
      else if (cooling) label = abName + ': перезарядка ' + cooldownLong(cdLeft);
      else if (!used) label = abName + ': сначала высади героя';
      else label = abName + (c.ability && c.ability.desc ? ': ' + c.ability.desc : '');
      c.abBtn.title = label;
      c.abBtn.setAttribute('aria-label', label);
      if (c.abIco) {
        if (inBattleUsed) c.abIco.textContent = '✓';
        else if (forceUsed || (used && !alive)) c.abIco.textContent = '✕';
        else if (cooling) c.abIco.textContent = cooldownShort(cdLeft);
        else c.abIco.textContent = '⚡';
        const dim = inBattleUsed || forceUsed || (used && !alive) || cooling;
        c.abIco.style.background = dim ? 'rgba(20,29,47,.88)' : '#ffcf57';
        c.abIco.style.color = dim ? '#a9b6cf' : '#3a2a00';
        c.abIco.style.fontSize = cooling ? (cdLeft >= 3600 ? '8px' : '9px') : (S.order.length > 4 ? '13px' : '14px');
        c.abIco.style.boxShadow = active ? '0 0 0 3px rgba(255,207,87,.55)' : 'none';
      }
    }
  }

  function updateTray() {
    for (const id in S.cards) {
      const c = S.cards[id];
      const isHero = !!S.heroSet[id];
      const used = isHero && !!S.heroUsed[id];
      const n = isHero ? (used ? 0 : 1) : (S.army[id] || 0);
      c.cnt.textContent = isHero ? (used ? '✓' : '♛') : String(n);
      c.card.classList.toggle('empty', used || (!isHero && n <= 0));
      const isSel = S.selected === id && !used;
      c.card.classList.toggle('sel', isSel);
      c.card.setAttribute('aria-pressed', isSel ? 'true' : 'false');
      if (c.cardLabel) c.card.setAttribute('aria-label', c.cardLabel());
      if (c.heroLabel) {
        const fallen = isHero && heroDead(id);
        c.heroLabel.textContent = used ? (fallen ? 'ПАЛ' : 'ВЫСАЖЕН') : 'ГЕРОЙ';
        c.heroLabel.style.background = used ? 'rgba(20,29,47,.85)' : '#ffcf57';
        c.heroLabel.style.color = used ? '#a9b6cf' : '#3a2a00';
      }
    }
    syncHeroAbilityButtons();
    if (S.selected) {
      const isHero = !!S.heroSet[S.selected];
      const gone = isHero ? S.heroUsed[S.selected] : (S.army[S.selected] || 0) <= 0;
      if (gone) selectNext();
    }
    updateSpellTray();
    updateHint();
  }

  function deployHint() {
    let txt = 'Тапни по зелёной зоне';
    if (S.selected && S.heroSet[S.selected]) {
      const ab = heroAbilityOf(S.selected);
      if (ab && S.heroUsed[S.selected] && !heroAbilityUsed(S.selected) &&
          heroAbilityCooldownLeft(S.selected) <= 0.001) {
        txt += ' · ⚡ ' + ab.name;
      }
    }
    return txt;
  }

  function updateHint() {
    if (!S.ui) return;
    // короткая подсказка после действия не должна пропадать в тот же кадр
    if (S._flashText && S._flashUntil > Date.now() && !S.finished) {
      if (S.ui.hint.textContent !== S._flashText) S.ui.hint.textContent = S._flashText;
      S.ui.hint.classList.remove('hide');
      return;
    }
    let txt;
    if (S.finished || (S.over && !S.result)) txt = '';
    else if (S.selectedSpell) txt = 'Тапни по полю — заклинание сработает';
    else if (S.spellTray === 'spells') txt = spellTotalCount() > 0 ? 'Выбери заклинание' : 'Заклинания кончились';
    else if (!S.started) txt = S.selected ? deployHint() : 'Выбери войско';
    else txt = S.selected ? deployHint() : (availableLeft() > 0 ? 'Выбери войско' : 'Войска кончились');
    if (!S.selected && !S.selectedSpell && S.started && availableLeft() === 0 && attackerUnitCount() === 0) txt = 'Бой окончен';
    if (S.ui.hint.textContent !== txt) S.ui.hint.textContent = txt;
    S.ui.hint.classList.toggle('hide', !txt || S.finished);
  }

  function flashHint(text) {
    if (!S.ui) return;
    S._flashText = text;
    S._flashUntil = Date.now() + 1300;
    S.ui.hint.textContent = text;
    S.ui.hint.classList.remove('hide');
    clearTimeout(S._hintT);
    S._hintT = setTimeout(() => {
      if (!S.active) return;
      S._flashText = null;
      S._flashUntil = 0;
      updateHint();
      S._hintT = null;
    }, 1300);
  }

  function syncStars() {
    if (!S.ui || !S.ui.stars) return;
    const list = S.ui.stars.querySelectorAll('svg');
    for (let i = 0; i < list.length; i++) list[i].classList.toggle('on', i < S.stars);
  }

  function syncPercent() {
    if (!S.ui || !S.ui.pct) return;
    const t = S.percent + '%';
    if (S.ui.pct.textContent !== t) S.ui.pct.textContent = t;
  }

  function syncLootHud() {
    if (!S.ui || !S.ui.lootRefs || !S.loot) return;
    const refs = S.ui.lootRefs;
    for (const cur in refs) {
      const ref = refs[cur];
      const v = Math.max(0, Math.round(S.loot[cur] || 0));
      const t = fmtNum(v);
      if (ref.num.textContent === t) continue;
      ref.num.textContent = t;
      try {
        if (ref.item.animate) {
          ref.item.animate(
            [{ transform: 'scale(1)' }, { transform: 'scale(1.22)' }, { transform: 'scale(1)' }],
            { duration: 260, easing: 'ease-out' }
          );
        }
      } catch (e) { /* ignore */ }
    }
  }

  function syncHud() {
    if (!S.ui) return;
    syncStars();
    syncPercent();
    syncLootHud();
    const sec = Math.ceil(S.timeLeft);
    const t = fmtTime(sec);
    if (S.ui.timer && S.ui.timer.textContent !== t) S.ui.timer.textContent = t;
    if (S.ui.timer) S.ui.timer.classList.toggle('low', S.started && S.timeLeft <= 30);
    syncHeroAbilityButtons();
    updateHint();
  }

  function showEmptyArmy() {
    if (!S.root) return;
    const wrap = el('div', 'result-wrap');
    const panel = el('div', 'result panel');
    panel.innerHTML =
      '<div class="modal-icon">' + iconSvg('i-shield') + '</div>' +
      '<h2>Нужна армия</h2>' +
      '<p class="dim" style="margin:6px 0 16px">Сначала обучи войска</p>';
    const home = el('button', 'btn btn-primary btn-xl', 'Домой');
    home.addEventListener('click', goHome);
    panel.appendChild(home);
    wrap.appendChild(panel);
    S.root.appendChild(wrap);
    if (S.ui && S.ui.hint) S.ui.hint.classList.add('hide');
    if (S.ui && S.ui.tray) S.ui.tray.classList.add('hidden');
    if (S.ui && S.ui.spellBtn) S.ui.spellBtn.classList.add('hidden');
    if (S.ui && S.ui.spellTray) S.ui.spellTray.classList.add('hidden');
    if (S.ui && S.ui.surrender) S.ui.surrender.classList.add('hidden');
    S.over = true;
  }

  function escRes(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }

  function pendingTextRes(p) {
    const parts = [];
    if (!p) return parts;
    if ((p.gold | 0) > 0) parts.push('+' + fmtNum(p.gold) + ' золота');
    if ((p.elixir | 0) > 0) parts.push('+' + fmtNum(p.elixir) + ' эфира');
    if ((p.gems | 0) > 0) parts.push('+' + (p.gems | 0) + ' алм.');
    return parts;
  }

  function hasBattleArmy() {
    try {
      if (Sky.Pve && typeof Sky.Pve.armyReady === 'function') return !!Sky.Pve.armyReady();
    } catch (e) { /* fallback */ }
    try {
      const army = (Sky.State && Sky.State.game && Sky.State.game.army) || {};
      const units = (Sky.Data && Sky.Data.units) || {};
      for (const id in army) {
        if ((army[id] | 0) <= 0) continue;
        const u = units[id];
        if (!u || u.kind === 'hero') continue;
        return true;
      }
    } catch (e) { /* ignore */ }
    return false;
  }

  function pveNextStarHint(r) {
    const st = r.stars | 0;
    const pct = Math.max(0, Math.min(100, Math.round(Number(r.percent) || 0)));
    if (st >= 3) return '3★ — максимум: все звёзды собраны!';
    if (st === 2) return 'До 3★: разрушь все здания (сейчас ' + pct + '%)';
    if (st === 1) return 'До 2★: разрушь Цитадель';
    return 'До 1★: разрушь 50% зданий (сейчас ' + pct + '%)';
  }

  function pveStarLegendResult() {
    return '<div class="pve-legend pve-legend-res" aria-label="Условия звёзд">' +
      '<span><b>1★</b> — 50% зданий</span>' +
      '<span><b>2★</b> — Цитадель</span>' +
      '<span><b>3★</b> — 100%</span></div>';
  }

  function showResult() {
    if (!S.root || !S.result) return;
    dismissPanHint();
    const r = S.result;
    const isPve = !!S.pve;
    const isWar = !isPve && !!((S.war && S.war.mirrorId) || r.clanWar);
    const wrap = el('div', 'result-wrap');
    const panel = el('div', 'result panel' + (isPve ? ' pve-result' : '') + (isWar ? ' war-result' : ''));

    const starsHtml = '<div class="big-stars">' + starSvg() + starSvg() + starSvg() + '</div>';
    const isEventBoss = !!(isPve && S.pve && S.pve.eventBoss === 'ny2026');

    let title, sub, statusLine = '';
    if (isEventBoss && S.pve) {
      title = 'Остров Метели';
      const parts = [];
      if (S.pve.th) parts.push('Цитадель ' + S.pve.th);
      parts.push(r.percent + '%');
      sub = parts.join(' · ');
      statusLine = r.stars >= 3 ? 'Остров Метели покорён!'
        : r.stars >= 1 ? 'Метель отступает — но не сдалась' : 'Метель не отступила — попробуй ещё';
    } else if (isPve && S.pve) {
      title = S.pve.name || ('Уровень ' + S.pve.id);
      const parts = [];
      if (S.pve.regionName) parts.push(S.pve.regionName);
      if (S.pve.th) parts.push('Цитадель ' + S.pve.th);
      parts.push(r.percent + '%');
      sub = parts.join(' · ');
      statusLine = r.stars >= 1 ? ('Уровень ' + S.pve.id + ' пройден!') : 'Уровень не пройден — попробуй ещё';
    } else if (isWar) {
      const defName = String((S.war && S.war.defenderName) || r.opponentName || 'Игрок');
      title = r.stars >= 2 ? 'Победа в бою за клан!' : r.stars === 1 ? 'Хороший бой за клан!' : 'Бой за клан';
      sub = 'Защитник: ' + defName + ' · Разрушено ' + r.percent + '%';
    } else {
      title = r.stars >= 2 ? 'Победа!' : r.stars === 1 ? 'Хороший бой!' : 'Попробуй ещё';
      sub = 'Разрушено ' + r.percent + '%';
    }

    let pveHtml = '';
    if (isPve && isEventBoss) {
      const br = S.bossResult;
      pveHtml += '<div class="pve-res-block pve-boss-block">';
      if (br && br.first) {
        pveHtml += '<div class="pve-boss-first">' + iconSvg('i-gem') +
          '<b>Первое покорение на 3★!</b>' +
          '<span>+' + ((br.firstReward && br.firstReward.gems) || 5) + ' алмазов · +' + ((br.firstReward && br.firstReward.xp) || 30) + ' опыта · метка «Покоритель Метели»</span></div>';
      } else if (r.stars >= 3) {
        pveHtml += '<div class="pve-res-title">Награда за первое 3★</div>' +
          '<div class="pve-res-empty">Уже получена ранее — повторы приносят только опыт.</div>';
      } else {
        pveHtml += '<div class="pve-res-title">Награда за первое 3★</div>' +
          '<div class="pve-res-empty">Покори Остров Метели на 3★: 5 алмазов, опыт и метка «Покоритель Метели».</div>';
      }
      pveHtml += '<div class="pve-res-hint">' + escRes(pveNextStarHint(r)) + '</div>' +
        pveStarLegendResult() + '</div>';
    } else if (isPve) {
      const loot = r.loot || { gold: 0, elixir: 0, dark: 0 };
      let lootRows = '';
      if ((loot.gold | 0) > 0) lootRows += '<span class="pve-rw gold">' + iconSvg('i-gold') + '<b>' + fmtNum(loot.gold) + '</b><small>золота</small></span>';
      if ((loot.elixir | 0) > 0) lootRows += '<span class="pve-rw elixir">' + iconSvg('i-elixir') + '<b>' + fmtNum(loot.elixir) + '</b><small>эфира</small></span>';
      if ((loot.dark | 0) > 0) lootRows += '<span class="pve-rw dark">' + iconSvg('i-dark') + '<b>' + fmtNum(loot.dark) + '</b><small>мрака</small></span>';
      pveHtml += '<div class="pve-res-block"><div class="pve-res-title">Добыча из боя</div>' +
        (lootRows ? '<div class="pve-res-row">' + lootRows + '</div>' : '<div class="pve-res-empty">Добычи нет</div>') +
        '</div>';

      const pr = S.pveResult;
      if (pr && pr.first) {
        const rw = pr.firstReward || {};
        let firstRows = '';
        if ((rw.gold | 0) > 0) firstRows += '<span class="pve-rw gold">' + iconSvg('i-gold') + '<b>' + fmtNum(rw.gold) + '</b><small>золота</small></span>';
        if ((rw.elixir | 0) > 0) firstRows += '<span class="pve-rw elixir">' + iconSvg('i-elixir') + '<b>' + fmtNum(rw.elixir) + '</b><small>эфира</small></span>';
        pveHtml += '<div class="pve-res-block"><div class="pve-res-title">Награда за первое прохождение</div>' +
          '<div class="pve-res-row">' + firstRows + '</div>';
        const pend = pr.pending || {};
        if ((pend.gold | 0) > 0 || (pend.elixir | 0) > 0) {
          const parts = [];
          if ((pend.gold | 0) > 0) parts.push('+' + fmtNum(pend.gold) + ' золота');
          if ((pend.elixir | 0) > 0) parts.push('+' + fmtNum(pend.elixir) + ' эфира');
          const totalParts = pendingTextRes(pr.pendingTotal);
          pveHtml += '<div class="pve-res-pending">' + iconSvg('i-clock') +
            '<span>Не влезло в склады: ' + parts.join(', ') +
            (totalParts.length ? ' · Ждёт на складе: ' + totalParts.join(', ') : '') + '</span></div>';
        }
        pveHtml += '</div>';
      } else if (pr && r.stars >= 1) {
        pveHtml += '<div class="pve-res-block"><div class="pve-res-title">Награда за первое прохождение</div>' +
          '<div class="pve-res-empty">Уже получена ранее — повторный бой приносит только добычу из боя.</div></div>';
      }

      if (pr && pr.gems) {
        const gs = pr.gems.stars | 0, gf = pr.gems.first | 0, gt = pr.gems.total | 0;
        if (gt > 0) {
          const bits = [];
          if (gs > 0) bits.push('за новые звёзды +' + gs);
          if (gf > 0) bits.push('за первое прохождение +' + gf);
          pveHtml += '<div class="pve-res-crystals">' + iconSvg('i-gem') +
            '<b>+' + gt + ' ' + (gt === 1 ? 'алмаз' : (gt >= 2 && gt <= 4 ? 'алмаза' : 'алмазов')) + '</b>' +
            (bits.length ? '<small>' + bits.join(' · ') + '</small>' : '') + '</div>';
        } else if (r.stars >= 1) {
          pveHtml += '<div class="pve-res-crystals zero">' + iconSvg('i-gem') +
            '<b>+0 алмазов</b><small>новых звёзд нет</small></div>';
        }
      }
      if (pr && !pr.first) {
        const totalParts = pendingTextRes(pr.pendingTotal);
        if (totalParts.length) {
          pveHtml += '<div class="pve-res-pending">' + iconSvg('i-clock') +
            '<span>Ждёт на складе: ' + totalParts.join(', ') + '</span></div>';
        }
      }
      pveHtml += '<div class="pve-res-hint">' + escRes(pveNextStarHint(r)) + '</div>' +
        pveStarLegendResult();
    }

    let lootHtml = '';
    const rows = [];
    if (!isPve && !isWar) {
      if (r.loot.gold > 0) rows.push(['i-gold', fmtNum(r.loot.gold), '#ffe9a8']);
      if (r.loot.elixir > 0) rows.push(['i-elixir', fmtNum(r.loot.elixir), '#9FE6FF']);
      if (r.loot.dark > 0) rows.push(['i-dark', fmtNum(r.loot.dark), '#cbb6ff']);
      if (rows.length) {
        lootHtml = '<div class="loot">';
        for (let i = 0; i < rows.length; i++) {
          lootHtml += '<div style="color:' + rows[i][2] + '">' + iconSvg(rows[i][0]) + '<span>' + rows[i][1] + '</span></div>';
        }
        lootHtml += '</div>';
      }
    }
    const trophyHtml = (isPve || isWar) ? '' :
      '<div class="trophy">Кубки: <b style="color:' + (r.trophies >= 0 ? '#54c96b' : '#ff9a88') + '">' +
      (r.trophies >= 0 ? '+' : '') + r.trophies + '</b></div>';

    let warHtml = '';
    if (isWar) {
      const warStars = Math.max(0, Math.min(3, Math.floor(Number(r.stars) || 0)));
      const defName = String((S.war && S.war.defenderName) || r.opponentName || 'Игрок');
      warHtml =
        '<div class="trophy war-contrib">Вклад в войну: <b style="color:' +
        (warStars > 0 ? '#54c96b' : '#ff9a88') + '">+' + warStars + '</b></div>' +
        '<div class="dim small war-defender">Защитник: ' + escRes(defName) + '</div>' +
        '<div class="dim small">Лута и кубков в клановой войне нет</div>';
    }

    if (isPve) {
      if (isEventBoss) panel.classList.add('boss-result');
      panel.innerHTML =
        starsHtml +
        '<h2>' + escRes(title) + '</h2>' +
        '<div class="pve-res-status ' + (r.stars >= 1 ? 'good' : 'bad') + '">' + escRes(statusLine) + '</div>' +
        '<div class="dim small pve-res-sub">' + escRes(sub) + '</div>' +
        pveHtml;
    } else if (isWar) {
      panel.innerHTML =
        starsHtml +
        '<h2>' + escRes(title) + '</h2>' +
        '<div class="dim small">' + escRes(sub) + '</div>' +
        warHtml;
    } else {
      panel.innerHTML =
        starsHtml +
        '<h2>' + title + '</h2>' +
        '<div class="dim small">' + sub + '</div>' +
        lootHtml +
        trophyHtml;
    }

    /* Кандидат «Дальше»: id+1, если следующий уровень открыт и есть войска. */
    let nextId = null;
    let nextName = '';
    if (isPve && !isEventBoss && r.stars > 0 && S.pve) {
      try {
        const totalLevels = (Sky.PveData && Sky.PveData.list && Sky.PveData.list.length) || 50;
        const cand = Math.round(Number(S.pve.id)) + 1;
        if (cand >= 2 && cand <= totalLevels && Sky.Pve && typeof Sky.Pve.canPlay === 'function') {
          const can = Sky.Pve.canPlay(cand);
          if (can && can.ok) {
            nextId = cand;
            const lv2 = Sky.Pve.levels && Sky.Pve.levels[cand];
            nextName = lv2 && lv2.name ? lv2.name : ('Уровень ' + cand);
          }
        }
      } catch (e) { nextId = null; }
    }
    const hasArmy = hasBattleArmy();
    S.pveNextId = nextId;
    S.pveNextOk = !!(nextId != null && hasArmy);

    const actionRow = el('div', 'pve-res-actions');
    actionRow.style.display = 'flex';
    actionRow.style.gap = '10px';
    actionRow.style.justifyContent = 'center';
    actionRow.style.flexWrap = 'wrap';
    actionRow.style.marginTop = '8px';

    const addBtn = function (label, cls, onClick, primary) {
      const b = el('button', 'btn ' + cls + ' pve-res-btn' + (primary ? ' primary' : ''), escRes(label));
      b.addEventListener('click', onClick);
      actionRow.appendChild(b);
      return b;
    };

    if (isPve) {
      const tut3 = Sky.State && Sky.State.game && Number(Sky.State.game.tutorial) === 3;
      if (isEventBoss) {
        if (hasArmy) addBtn('Повторить', 'btn-primary', goRepeat, true);
        else addBtn('Обучить войска', 'btn-primary', goTrain, true);
        addBtn('В событие', 'btn-green', goEventBoss);
        addBtn('Домой', 'btn-dark', goVillage);
      } else if (tut3) {
        addBtn('Продолжить обучение', 'btn-green', goVillage, true);
        addBtn('К карте', 'btn-dark', goMap);
      } else if (r.stars >= 1) {
        if (nextId != null && hasArmy) {
          addBtn('Дальше: Уровень ' + nextId + ' · ' + nextName, 'btn-green', goNextLevel, true);
          addBtn('К карте', 'btn-dark', goMap);
          addBtn('В деревню', 'btn-dark', goVillage);
        } else if (nextId != null && !hasArmy) {
          addBtn('Обучить войска', 'btn-green', goTrain, true);
          addBtn('К карте', 'btn-dark', goMap);
          addBtn('В деревню', 'btn-dark', goVillage);
        } else {
          addBtn('К карте', 'btn-primary', goMap, true);
          addBtn('В деревню', 'btn-dark', goVillage);
        }
      } else {
        if (hasArmy) addBtn('Повторить', 'btn-primary', goRepeat, true);
        else addBtn('Обучить войска', 'btn-primary', goTrain, true);
        addBtn('К карте', 'btn-dark', goMap);
        addBtn('В деревню', 'btn-dark', goVillage);
      }
    } else if (isWar) {
      addBtn('Домой', 'btn-primary', goVillage, true);
      addBtn('Война кланов', 'btn-dark', goClanWar, false);
    } else {
      addBtn('Домой', 'btn-primary', goVillage, true);
      if (S.pvp && S.pvp.opponentToken && Sky.Snowball &&
          typeof Sky.Snowball.send === 'function') {
        const snowBtn = addBtn('Снежок сопернику', 'btn-dark', function () {
          if (snowBtn.disabled) return;
          snowBtn.disabled = true;
          Promise.resolve(Sky.Snowball.send(String(S.pvp.opponentToken), 'snow',
            { source: 'result' })).then(function (res) {
            if (res && res.ok) {
              snowBtn.textContent = res.duplicate ? 'Снежок уже отправлен' : 'Снежок отправлен';
              if (Sky.UI && Sky.UI.toast) {
                Sky.UI.toast(res.duplicate ? 'Снежок этому сопернику уже отправлен сегодня'
                  : 'Снежок отправлен!', 'good', '#i-gift');
              }
            } else {
              snowBtn.disabled = false;
              if (Sky.UI && Sky.UI.toast) {
                const msg = (Sky.Snowball.errorText && Sky.Snowball.errorText(res && res.error)) ||
                  'Не удалось отправить снежок';
                Sky.UI.toast(msg, 'bad', '#i-x');
              }
            }
          }, function () {
            snowBtn.disabled = false;
            if (Sky.UI && Sky.UI.toast) Sky.UI.toast('Нет связи — снежок не отправлен', 'bad', '#i-x');
          });
        }, false);
      }
    }

    panel.appendChild(actionRow);
    wrap.appendChild(panel);
    S.root.appendChild(wrap);

    const starEls = panel.querySelectorAll('.big-stars svg');
    for (let i = 0; i < starEls.length; i++) {
      if (i >= r.stars) continue;
      later(() => {
        starEls[i].classList.add('on');
        sfx('star');
      }, 260 + i * 380);
    }
    if (S.ui) {
      if (S.ui.hint) S.ui.hint.classList.add('hide');
      if (S.ui.tray) S.ui.tray.classList.add('hidden');
      if (S.ui.trayFade) S.ui.trayFade.style.display = 'none';
      if (S.ui.surrender) S.ui.surrender.classList.add('hidden');
      if (S.ui.fit) S.ui.fit.classList.add('hidden');
      if (S.ui.top) S.ui.top.classList.add('hidden');
    }
  }

  function confirmSurrender() {
    if (S.over) return;
    const doIt = () => finish('surrender');
    if (Sky.UI && typeof Sky.UI.confirm === 'function') {
      try {
        Sky.UI.confirm({
          title: 'Сдаться?',
          icon: 'i-x',
          text: 'Бой закончится.',
          yesLabel: 'Да',
          noLabel: 'Нет',
          kind: 'red',
          onYes: doIt
        });
        return;
      } catch (e) { /* fallback */ }
    }
    ownConfirm(doIt);
  }

  function ownConfirm(doIt) {
    const root = document.getElementById('modal-root');
    if (!root) { doIt(); return; }
    const bg = el('div', 'modal-bg');
    const panel = el('div', 'modal panel');
    panel.innerHTML = '<div class="modal-title">Сдаться?</div><div class="modal-text">Бой закончится.</div>' +
      '<div class="modal-actions"><button class="btn btn-dark" data-no>Нет</button><button class="btn btn-red" data-yes>Да</button></div>';
    bg.appendChild(panel);
    root.appendChild(bg);
    const close = () => { if (bg.parentNode) bg.parentNode.removeChild(bg); };
    panel.querySelector('[data-no]').addEventListener('click', close);
    panel.querySelector('[data-yes]').addEventListener('click', () => { close(); doIt(); });
    bg.addEventListener('click', e => { if (e.target === bg) close(); });
  }

  function goVillage() {
    if (Sky.Scenes && Sky.Scenes.go) {
      try { Sky.Scenes.go('village'); return; } catch (e) { console.warn('[battle] village', e); }
    }
    goHome();
  }

  function goClanWar() {
    try {
      if (Sky.UI && typeof Sky.UI.openClan === 'function') {
        if (Sky.UI.openClan('war', { from: 'battle' }) !== false) return;
      }
    } catch (e) { /* ignore */ }
    if (Sky.Scenes && Sky.Scenes.go) {
      try {
        const res = Sky.Scenes.go('clan', { view: 'war', from: 'battle' });
        if (!res || res.ok !== false) return;
      } catch (e) { console.warn('[battle] clan', e); }
      try { Sky.Scenes.go('village'); return; } catch (e) { /* ignore */ }
    }
    goVillage();
  }

  function goMap() {
    if (S.pve && Sky.Pve && typeof Sky.Pve.returnToMap === 'function') {
      try { Sky.Pve.returnToMap(); return; } catch (e) { console.warn('[battle] PvE map', e); }
    }
    if (Sky.Scenes && Sky.Scenes.go) {
      try { Sky.Scenes.go('campaign'); return; } catch (e) { /* fallback */ }
    }
    goVillage();
  }

  function goTrain() {
    const openArmy = function () {
      try {
        if (Sky.Village && typeof Sky.Village.openArmy === 'function') {
          Sky.Village.openArmy({ title: 'Тренировочный двор', dark: false });
        }
      } catch (e) { /* ignore */ }
    };
    if (Sky.Scenes && Sky.Scenes.currentName === 'village') { openArmy(); return; }
    if (Sky.Scenes && Sky.Scenes.go) {
      try { Sky.Scenes.go('village'); } catch (e) { /* ignore */ }
      setTimeout(openArmy, 70);
      return;
    }
    goVillage();
  }

  function goRepeat() {
    if (S.pve && S.pve.eventBoss && Sky.Events && typeof Sky.Events.startBoss === 'function') {
      try {
        const r = Sky.Events.startBoss();
        if (r && r.ok) return;
        if (r && r.error === 'army') { goTrain(); return; }
      } catch (e) { console.warn('[battle] событие-босс repeat', e); }
    }
    if (S.pve && Sky.Pve && typeof Sky.Pve.start === 'function') {
      try {
        const r = Sky.Pve.start(S.pve.id);
        if (r && r.ok) return;
      } catch (e) { console.warn('[battle] PvE repeat', e); }
    }
    goMap();
  }

  function goEventBoss() {
    if (Sky.Scenes && Sky.Scenes.go) {
      try { Sky.Scenes.go('village'); } catch (e) { /* ignore */ }
    }
    setTimeout(function () {
      try {
        if (Sky.UI && typeof Sky.UI.openEvent === 'function') {
          Sky.UI.openEvent('activities', { from: 'boss' });
        }
      } catch (e) { /* ignore */ }
    }, 60);
  }

  function goHome() {
    // Обучение: после первого боя в походе «Домой» ведёт прямо в деревню,
    // чтобы сразу показать шаг «Построй Ядрострел».
    if (S.pve && Sky.State && Sky.State.game && Sky.State.game.tutorial === 3) {
      if (Sky.Scenes) Sky.Scenes.go('village');
      return;
    }
    if (S.pve && Sky.Pve && typeof Sky.Pve.returnToMap === 'function') {
      try { Sky.Pve.returnToMap(); return; } catch (e) { console.warn('[battle] PvE map', e); }
    }
    if (Sky.Scenes) {
      Sky.Scenes.go('village');
    }
  }

  function goNextLevel() {
    if (S.pve && S.pveNextId != null && S.pveNextOk && Sky.Pve && typeof Sky.Pve.start === 'function') {
      try {
        const r = Sky.Pve.start(S.pveNextId);
        if (r && r.ok) return;
      } catch (e) { console.warn('[battle] PvE next', e); }
    }
    goMap();
  }

  /* ================= высадка ================= */
  // Зажатие по зелёной зоне: первая высадка через 0.3 с, далее каждые 0.3 с,
  // пока палец/кнопка удерживается; при движении по зоне высадка идёт по
  // текущей клетке под пальцем.
  const DEPLOY_HOLD_DELAY = 0.3;

  function clearDeployHold() {
    if (!S.deployHold) return;
    S.deployHold = null;
    try { scene.blockPan = false; } catch (e) { /* ignore */ }
  }

  function deployHoldTick() {
    const h = S.deployHold;
    if (!h) return;
    if (!S.active || S.over || S.recon || !S.selected || S.selectedSpell) {
      clearDeployHold();
      return;
    }
    if (S.clock < h.nextAt) return;
    const tx = h.x, ty = h.y;
    if (tx >= 0 && ty >= 0 && tx < N && ty < N && S.deploy && S.deploy[ty * N + tx]) {
      deployAt(tx, ty);
      h.fired = true;
      if (!S.deployHold) return; // deployAt мог завершить бой/выбор
    }
    h.nextAt = S.clock + DEPLOY_HOLD_DELAY;
    if (!S.selected) clearDeployHold();
  }

  function deployAt(tx, ty) {
    if (S.over || !S.selected) return;
    if (tx < 0 || ty < 0 || tx >= N || ty >= N) return;
    if (!S.deploy || !S.deploy[ty * N + tx]) {
      S.invalid = { x: tx, y: ty, t: 0.55 };
      flashHint('Здесь нельзя');
      sfx('error');
      return;
    }
    const id = S.selected;
    const isHero = !!S.heroSet[id];
    if (isHero) {
      if (S.heroUsed[id]) { selectNext(); return; }
    } else if (!S.army[id]) {
      selectNext();
      return;
    }
    const u = spawnUnit(id, tx, ty);
    if (!u) return;
    if (isHero) {
      S.heroUsed[id] = true;
    } else {
      S.army[id]--;
      try {
        if (Sky.State && Sky.State.game) {
          if (!Sky.State.game.army) Sky.State.game.army = {};
          Sky.State.game.army[id] = S.army[id];
          if (Sky.State.changed) Sky.State.changed();
        }
      } catch (e) { /* ignore */ }
    }
    const firstDrop = !S.started;
    S.deployed++;
    hideDock();
    if (!S.started) {
      S.started = true;
      S.timeLeft = C.BATTLE_TIME;
      flashHint('Вперёд!');
    } else {
      flashHint('В бой!');
    }
    sfx(unitSfxName(u, 'spawn'));
    if (firstDrop) sfx('horn');
    updateTray();
    S.invalid = null;
  }

  /* ================= отрисовка ================= */
  function ensureGround() {
    if (GROUND) return GROUND;
    const scale = 0.7;
    const W = N * Iso.TW;
    const H = N * Iso.TH + 520;
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(W * scale);
    cv.height = Math.ceil(H * scale);
    const c = cv.getContext('2d');
    c.scale(scale, scale);
    c.translate(W / 2, 0);

    // скальное основание — база тоже парит в небе
    const Lb = Sky.Iso.project(0, N);
    const Bb = Sky.Iso.project(N, N);
    const Rb = Sky.Iso.project(N, 0);
    const tipY = Bb.y + 430;
    const tipW = 190;
    c.beginPath();
    c.moveTo(Lb.x, Lb.y);
    c.lineTo(Bb.x, Bb.y);
    c.lineTo(Rb.x, Rb.y);
    c.quadraticCurveTo(Rb.x * 0.62, Rb.y + 250, tipW, tipY - 52);
    c.quadraticCurveTo(tipW * 0.5, tipY, 0, tipY + 14);
    c.quadraticCurveTo(-tipW * 0.5, tipY, -tipW, tipY - 52);
    c.quadraticCurveTo(Lb.x * 0.62, Lb.y + 250, Lb.x, Lb.y);
    c.closePath();
    const rockG = c.createLinearGradient(0, Bb.y - 40, 0, tipY);
    rockG.addColorStop(0, '#8a6547');
    rockG.addColorStop(0.35, '#6d4c35');
    rockG.addColorStop(0.75, '#4b3223');
    rockG.addColorStop(1, '#2f1f14');
    c.fillStyle = rockG;
    c.fill();
    c.save();
    c.clip();
    let sd = 17;
    const rr = () => (sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < 11; i++) {
      const y = Bb.y + 6 + i * 30;
      c.beginPath();
      c.moveTo(Lb.x, y - 60);
      c.quadraticCurveTo(0, y + 50, Rb.x, y - 60);
      c.strokeStyle = i % 2 ? 'rgba(40,24,14,.3)' : 'rgba(255,226,180,.09)';
      c.lineWidth = 8 + (i % 3) * 4;
      c.stroke();
    }
    for (let i = 0; i < 14; i++) {
      const x = (rr() - 0.5) * 2200;
      const y = Bb.y + 40 + rr() * 330;
      const r = 9 + rr() * 20;
      c.beginPath();
      c.ellipse(x, y, r, r * 0.6, rr() * 0.7, 0, Math.PI * 2);
      c.fillStyle = rr() < 0.5 ? 'rgba(35,20,12,.24)' : 'rgba(210,180,140,.11)';
      c.fill();
    }

    // Слоистые скальные полки.
    for (let i = 0; i < 5; i++) {
      const y = Bb.y + 58 + i * 66;
      const w = 560 - i * 66;
      const shelf = [
        [-w, y + 8], [-w * 0.55, y - 12], [-w * 0.2, y + 2],
        [w * 0.24, y - 14], [w * 0.6, y - 2], [w, y + 10],
        [w * 0.72, y + 36], [w * 0.18, y + 26], [-w * 0.3, y + 40]
      ];
      c.beginPath();
      c.moveTo(shelf[0][0], shelf[0][1]);
      for (let k = 1; k < shelf.length; k++) c.lineTo(shelf[k][0], shelf[k][1]);
      c.closePath();
      c.fillStyle = i % 2 ? 'rgba(28,16,9,0.17)' : 'rgba(58,36,21,0.20)';
      c.fill();
      c.beginPath();
      c.moveTo(-w * 0.55, y - 12);
      c.quadraticCurveTo(0, y - 22, w * 0.6, y - 2);
      c.strokeStyle = 'rgba(255,222,174,0.13)';
      c.lineWidth = 7;
      c.stroke();
    }
    // Водопад.
    const bwf = 0.26;
    const wx = Bb.x + (Rb.x - Bb.x) * bwf;
    const wy = Bb.y + (Rb.y - Bb.y) * bwf + 4;
    c.beginPath();
    c.moveTo(wx - 15, wy);
    c.quadraticCurveTo(wx - 21, wy + 100, wx - 25, wy + 210);
    c.lineTo(wx + 21, wy + 210);
    c.quadraticCurveTo(wx + 18, wy + 100, wx + 15, wy);
    c.closePath();
    const bwfg = c.createLinearGradient(0, wy, 0, wy + 220);
    bwfg.addColorStop(0, 'rgba(190,238,250,0.92)');
    bwfg.addColorStop(0.35, 'rgba(116,196,232,0.78)');
    bwfg.addColorStop(0.82, 'rgba(74,148,198,0.55)');
    bwfg.addColorStop(1, 'rgba(120,190,225,0.10)');
    c.fillStyle = bwfg;
    c.fill();
    for (let i = 0; i < 5; i++) {
      const ox = wx - 10 + i * 5;
      c.beginPath();
      c.moveTo(ox, wy + 8);
      c.quadraticCurveTo(ox - 3, wy + 105, ox - 7 + i, wy + 186);
      c.strokeStyle = 'rgba(255,255,255,' + (0.34 - i * 0.04).toFixed(2) + ')';
      c.lineWidth = 1.5 + (i % 2);
      c.stroke();
    }
    c.beginPath();
    c.ellipse(wx, wy + 1, 16, 5, 0, 0, Math.PI * 2);
    c.fillStyle = 'rgba(240,252,255,0.9)';
    c.fill();
    const bmist = c.createRadialGradient(wx, wy + 205, 4, wx, wy + 205, 78);
    bmist.addColorStop(0, 'rgba(255,255,255,0.42)');
    bmist.addColorStop(0.5, 'rgba(235,248,255,0.2)');
    bmist.addColorStop(1, 'rgba(235,248,255,0)');
    c.fillStyle = bmist;
    c.fillRect(wx - 85, wy + 125, 170, 125);
    c.restore();

    // Рваные валуны по силуэту — скала массивная, не ровный конус.
    for (let i = 0; i < 10; i++) {
      const side = i % 2 ? 1 : -1;
      const t = 0.1 + (i / 10) * 0.72;
      const u = 1 - t;
      const ex = side > 0
        ? u * u * Rb.x + 2 * u * t * (Rb.x * 0.62) + t * t * tipW
        : u * u * Lb.x + 2 * u * t * (Lb.x * 0.62) - t * t * tipW;
      const ey = side > 0
        ? u * u * Rb.y + 2 * u * t * (Rb.y + 250) + t * t * (tipY - 52)
        : u * u * Lb.y + 2 * u * t * (Lb.y + 250) + t * t * (tipY - 52);
      const rw = 16 + rr() * 26;
      const rh = 12 + rr() * 20;
      c.beginPath();
      c.moveTo(ex - rw, ey + rh * 0.4);
      c.lineTo(ex - rw * 0.4, ey - rh);
      c.lineTo(ex + rw * 0.5, ey - rh * 0.7);
      c.lineTo(ex + rw, ey + rh * 0.2);
      c.lineTo(ex + rw * 0.2, ey + rh * 0.8);
      c.closePath();
      c.fillStyle = i % 3 ? '#5a3d27' : '#4a3120';
      c.fill();
      c.strokeStyle = 'rgba(28,16,9,0.55)';
      c.lineWidth = 2;
      c.stroke();
      c.beginPath();
      c.moveTo(ex - rw * 0.4, ey - rh);
      c.lineTo(ex + rw * 0.5, ey - rh * 0.7);
      c.strokeStyle = 'rgba(255,222,174,0.20)';
      c.lineWidth = 3;
      c.stroke();
      if (i % 3 === 0) {
        c.beginPath();
        c.moveTo(ex + rw * 0.3, ey);
        c.quadraticCurveTo(ex + rw * 0.7, ey + 14, ex + rw * 0.4, ey + 24);
        c.strokeStyle = '#4f8f3c';
        c.lineWidth = 2.6;
        c.stroke();
      }
    }

    const pts = [
      Sky.Iso.project(0, 0),
      Sky.Iso.project(N, 0),
      Sky.Iso.project(N, N),
      Sky.Iso.project(0, N)
    ];
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < 4; i++) c.lineTo(pts[i].x, pts[i].y);
    c.closePath();
    const grad = c.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#74b455');
    grad.addColorStop(1, '#619e47');
    c.fillStyle = grad;
    c.fill();

    // земляная кромка
    const edgeH = Iso.TH / 2;
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y + edgeH);
    c.lineTo(pts[1].x, pts[1].y + edgeH);
    c.lineTo(pts[2].x, pts[2].y + edgeH);
    c.lineTo(pts[3].x, pts[3].y + edgeH);
    c.closePath();
    c.fillStyle = '#6b4a2e';
    c.fill();
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    c.lineTo(pts[1].x, pts[1].y);
    c.lineTo(pts[2].x, pts[2].y);
    c.lineTo(pts[3].x, pts[3].y);
    c.closePath();
    c.fillStyle = grad;
    c.fill();

    // Газон: пятна травы, стриженые полосы, травинки — как в деревне.
    let gseed = 4242;
    const grnd = () => (gseed = (gseed * 1664525 + 1013904223) >>> 0) / 4294967296;
    c.save();
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    c.lineTo(pts[1].x, pts[1].y);
    c.lineTo(pts[2].x, pts[2].y);
    c.lineTo(pts[3].x, pts[3].y);
    c.closePath();
    c.clip();
    c.globalAlpha = 0.55;
    for (let i = 0; i < N; i += 4) {
      const a = Sky.Iso.project(0, i);
      const b = Sky.Iso.project(N, i);
      const d = Sky.Iso.project(N, i + 2);
      const e = Sky.Iso.project(0, i + 2);
      c.beginPath();
      c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.lineTo(d.x, d.y); c.lineTo(e.x, e.y);
      c.closePath();
      c.fillStyle = ((i / 4) | 0) % 2 === 0 ? 'rgba(212,238,160,0.05)' : 'rgba(38,86,30,0.04)';
      c.fill();
    }
    c.globalAlpha = 1;
    const bpatch = [
      [178, 222, 126, 0.13], [104, 172, 74, 0.12],
      [52, 112, 42, 0.12], [196, 205, 124, 0.08]
    ];
    for (let i = 0; i < 26; i++) {
      const x = grnd() * N, y = grnd() * N;
      const p = Sky.Iso.project(x, y);
      const r = 70 + grnd() * 190;
      const col = bpatch[i % bpatch.length];
      c.save();
      c.translate(p.x, p.y);
      c.rotate(grnd() * Math.PI * 2);
      c.scale(1 + grnd() * 0.6, 0.55 + grnd() * 0.3);
      const g2 = c.createRadialGradient(0, 0, 0, 0, 0, r);
      g2.addColorStop(0, 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',' + col[3] + ')');
      g2.addColorStop(0.55, 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',' + (col[3] * 0.4).toFixed(3) + ')');
      g2.addColorStop(1, 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',0)');
      c.fillStyle = g2;
      c.fillRect(-r, -r, r * 2, r * 2);
      c.restore();
    }
    // травинки
    const bshades = ['#4c8634', '#58963b', '#67a846', '#7ab954'];
    for (let i = 0; i < 900; i++) {
      const p = Sky.Iso.project(grnd() * N, grnd() * N);
      const len = 1.4 + grnd() * 2.6;
      c.strokeStyle = bshades[(grnd() * bshades.length) | 0];
      c.globalAlpha = 0.14 + grnd() * 0.14;
      c.lineWidth = 1.1;
      c.beginPath();
      c.moveTo(p.x, p.y);
      c.lineTo(p.x + (grnd() - 0.5) * 2, p.y - len);
      c.stroke();
    }
    c.globalAlpha = 1;
    // камни и цветы
    for (let i = 0; i < 55; i++) {
      const p = Sky.Iso.project(grnd() * N, grnd() * N);
      const r = 1.4 + grnd() * 3;
      c.fillStyle = i % 3 ? 'rgba(178,182,172,0.55)' : 'rgba(150,158,166,0.55)';
      c.beginPath(); c.ellipse(p.x, p.y, r, r * 0.55, 0, 0, Math.PI * 2); c.fill();
    }
    const bcols = ['#ffd257', '#ffffff', '#ff8f8f', '#9fb9ff'];
    for (let i = 0; i < 34; i++) {
      const p = Sky.Iso.project(grnd() * N, grnd() * N);
      c.fillStyle = bcols[i % bcols.length];
      for (let k = 0; k < 4; k++) {
        c.beginPath();
        c.ellipse(p.x + (k - 1.5) * 2.2, p.y, 1.4, 1, 0, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.restore();

    // Лианы по передним рёбрам острова.
    const vineN = 13;
    for (let i = 0; i < vineN; i++) {
      const t = (i + 0.5) / vineN;
      let x, y;
      if (t < 0.5) {
        const k = t / 0.5;
        x = pts[1].x + (pts[2].x - pts[1].x) * k;
        y = pts[1].y + (pts[2].y - pts[1].y) * k;
      } else {
        const k = (t - 0.5) / 0.5;
        x = pts[2].x + (pts[3].x - pts[2].x) * k;
        y = pts[2].y + (pts[3].y - pts[2].y) * k;
      }
      const len = 26 + ((i * 37) % 50);
      const ex = x - 2 + Math.sin(i * 1.7) * 7;
      c.beginPath();
      c.moveTo(x, y + 5);
      c.quadraticCurveTo(x + 7, y + len * 0.6, ex, y + len);
      c.strokeStyle = 'rgba(30,60,24,0.45)';
      c.lineWidth = 5.5;
      c.stroke();
      c.strokeStyle = i % 3 ? '#4f8f3c' : '#5da346';
      c.lineWidth = 3.4;
      c.stroke();
      for (let k = 0; k < 3; k++) {
        const lt = 0.25 + 0.6 * (k / 3);
        const u = 1 - lt;
        const lx = u * u * x + 2 * u * lt * (x + 7) + lt * lt * ex;
        const ly = u * u * (y + 5) + 2 * u * lt * (y + len * 0.6) + lt * lt * (y + len);
        c.fillStyle = k % 2 ? '#68b34d' : '#4c8f3a';
        c.beginPath();
        c.ellipse(lx + (k % 2 ? 4 : -4), ly, 4.6, 2.4, (k % 2 ? 0.5 : -0.5), 0, Math.PI * 2);
        c.fill();
      }
    }

    // Облака снизу.
    for (let i = 0; i < 6; i++) {
      const px = (rr() - 0.5) * 1300;
      const py = Bb.y + 70 + rr() * 230;
      const r = 46 + rr() * 84;
      const cg = c.createRadialGradient(px, py, 0, px, py, r);
      cg.addColorStop(0, 'rgba(255,255,255,0.50)');
      cg.addColorStop(0.55, 'rgba(236,247,255,0.30)');
      cg.addColorStop(1, 'rgba(222,240,255,0)');
      c.fillStyle = cg;
      c.beginPath();
      c.ellipse(px, py, r * 1.5, r * 0.55, 0, 0, Math.PI * 2);
      c.fill();
    }

    for (let y = 0; y < N; y += 2) {
      for (let x = 0; x < N; x += 2) {
        if (((x + y) / 2) % 2) continue;
        c.beginPath();
        const a = Sky.Iso.project(x, y);
        const b = Sky.Iso.project(x + 2, y);
        const d = Sky.Iso.project(x + 2, y + 2);
        const e = Sky.Iso.project(x, y + 2);
        c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.lineTo(d.x, d.y); c.lineTo(e.x, e.y);
        c.closePath();
        c.fillStyle = 'rgba(255,255,255,.035)';
        c.fill();
      }
    }

    // сетка
    c.strokeStyle = 'rgba(30,70,25,.20)';
    c.lineWidth = 1;
    for (let i = 1; i < N; i++) {
      const a = Sky.Iso.project(i, 0);
      const b = Sky.Iso.project(i, N);
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
      const a2 = Sky.Iso.project(0, i);
      const b2 = Sky.Iso.project(N, i);
      c.beginPath(); c.moveTo(a2.x, a2.y); c.lineTo(b2.x, b2.y); c.stroke();
    }

    // рамка
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < 4; i++) c.lineTo(pts[i].x, pts[i].y);
    c.closePath();
    c.strokeStyle = 'rgba(40,80,35,.55)';
    c.lineWidth = 6;
    c.stroke();

    GROUND = { cv, W, H };
    return GROUND;
  }

  function drawTerrain(ctx, now) {
    const g = ensureGround();
    ctx.drawImage(g.cv, -g.W / 2, 0, g.W, g.H);
    drawEnvDecor(ctx, now || performance.now());
  }

  function buildEnvDecor() {
    ENV_DECOR = [];
    if (!Sky.Art || !Sky.Art.drawDecor) return;
    const blocked = (x, y) => {
      for (let i = 0; i < S.walls.length; i++) {
        const b = S.walls[i];
        if (Math.abs(b.x + 0.5 - x) < 1.2 && Math.abs(b.y + 0.5 - y) < 1.2) return true;
      }
      for (let i = 0; i < S.buildings.length; i++) {
        const b = S.buildings[i];
        if (x > b.x - 0.9 && x < b.x + b.w + 0.9 && y > b.y - 0.9 && y < b.y + b.h + 0.9) return true;
      }
      return false;
    };
    let seed = 3113;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    let made = 0;
    for (let tries = 0; tries < 140 && made < 18; tries++) {
      const x = 0.5 + rnd() * (N - 1);
      const y = 0.5 + rnd() * (N - 1);
      const edge = x < 2.5 || x > N - 3.5 || y < 2.5 || y > N - 3.5;
      if (!edge || blocked(x, y)) continue;
      const r = rnd();
      const kind = r < 0.3 ? 'tree' : r < 0.62 ? 'bush' : r < 0.82 ? 'flowers' : r < 0.94 ? 'rock' : 'ruin';
      ENV_DECOR.push({
        kind, x, y,
        variant: (rnd() * 3) | 0,
        s: kind === 'tree' ? 0.85 + rnd() * 0.3 : 0.78 + rnd() * 0.3,
        phase: rnd() * Math.PI * 2,
        seed: (rnd() * 9973) | 0
      });
      made++;
    }
  }

  function drawEnvDecor(ctx, now) {
    if (!Sky.Art || !Sky.Art.drawDecor) return;
    if (!qAllows('decor')) return;
    if (!ENV_DECOR) buildEnvDecor();
    const list = ENV_DECOR;
    if (!list || !list.length) return;
    const swayOn = qAllows('motion') && !qReduced();
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      const p = Sky.Iso.project(d.x, d.y);
      const sway = swayOn ? Math.sin(now * 0.0013 + d.phase) * (d.kind === 'tree' ? 0.02 : 0.03) : 0;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(sway);
      Sky.Art.drawDecor(ctx, {
        kind: d.kind, variant: d.variant, s: d.s, t: now, seed: d.seed, phase: d.phase
      });
      ctx.restore();
    }
  }

  function drawDeployZone(ctx, now) {
    if (!S.selected || !deployOverlay || S.over) return;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.004);
    ctx.save();
    ctx.globalAlpha = 0.9 + pulse * 0.1;
    ctx.drawImage(deployOverlay.cv, -deployOverlay.W / 2, 0, deployOverlay.W, deployOverlay.H);
    ctx.restore();
  }

  function hexRgba(hex, a) {
    if (typeof hex !== 'string' || hex.charAt(0) !== '#' || hex.length < 7) return 'rgba(255,207,87,' + a + ')';
    const n = parseInt(hex.slice(1, 7), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function spellScreenRadius(sp) {
    return {
      rx: (sp.r || 3) * Iso.TW / Math.SQRT2,
      ry: (sp.r || 3) * Iso.TH / Math.SQRT2
    };
  }

  // Зоны заклинаний рисуются под юнитами и зданиями.
  function drawSpellZones(ctx, now) {
    for (let i = 0; i < S.activeSpells.length; i++) {
      const sp = S.activeSpells[i];
      if (sp.instant) continue;
      const p = Sky.Iso.project(sp.x, sp.y);
      const rr = spellScreenRadius(sp);
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.005 + sp.seed);
      const left = Math.max(0, sp.until - S.clock);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.beginPath();
      ctx.ellipse(0, 0, rr.rx, rr.ry, 0, 0, TAU);
      ctx.globalAlpha = 0.16 + pulse * 0.08;
      ctx.fillStyle = sp.color;
      ctx.fill();
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = hexRgba(sp.color, 0.9);
      ctx.lineWidth = sp.id === 'jump' ? 4 : 3;
      if (sp.id === 'jump') ctx.setLineDash([9, 8]);
      ctx.beginPath();
      ctx.ellipse(0, 0, rr.rx, rr.ry, 0, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      if (sp.id === 'heal' || sp.id === 'poison' || sp.id === 'curse') {
        ctx.globalAlpha = 0.12 + pulse * 0.1;
        ctx.beginPath();
        ctx.ellipse(0, 0, rr.rx * 0.62, rr.ry * 0.62, 0, 0, TAU);
        ctx.fillStyle = sp.color;
        ctx.fill();
      }
      if (sp.id === 'curse') {
        ctx.globalAlpha = 0.55 + pulse * 0.25;
        ctx.strokeStyle = '#d9c4ff';
        ctx.lineWidth = 1.6;
        for (let k = 0; k < 6; k++) {
          const a = now * 0.0007 + k * TAU / 6;
          const rx = Math.cos(a) * rr.rx * 0.7;
          const ry = Math.sin(a) * rr.ry * 0.7;
          ctx.save();
          ctx.translate(rx, ry);
          ctx.rotate(a);
          ctx.beginPath();
          ctx.moveTo(0, -5);
          ctx.lineTo(3.2, 0);
          ctx.lineTo(0, 5);
          ctx.lineTo(-3.2, 0);
          ctx.closePath();
          ctx.stroke();
          ctx.restore();
        }
      }
      if (sp.id === 'tailwind') {
        // Попутный ветер: светлые дуги-потоки, бегущие по зоне.
        ctx.globalAlpha = 0.35 + pulse * 0.2;
        ctx.strokeStyle = '#e8fbff';
        ctx.lineWidth = 2.2;
        for (let k = 0; k < 4; k++) {
          const a0 = now * 0.0018 + k * TAU / 4 + sp.seed;
          const rx = rr.rx * (0.45 + (k % 2) * 0.24);
          const ry = rr.ry * (0.45 + (k % 2) * 0.24);
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, a0, a0 + 1.35);
          ctx.stroke();
        }
      }
      // таймер-дуга по краю зоны
      if (left > 0 && sp.dur > 0.4) {
        const k = Math.min(1, left / sp.dur);
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, rr.rx * 0.92, rr.ry * 0.92, 0, -Math.PI / 2, -Math.PI / 2 + TAU * k);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Зоны способностей героев: живут поверх зон заклинаний.
  function drawHeroAbilityZones(ctx, now) {
    if (!S.heroFx.length) return;
    for (let i = 0; i < S.heroFx.length; i++) {
      const fx = S.heroFx[i];
      if (S.clock >= fx.until) continue;
      const p = Sky.Iso.project(fx.x, fx.y);
      const rx = fx.r * Iso.TW / Math.SQRT2;
      const ry = fx.r * Iso.TH / Math.SQRT2;
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.006 + fx.seed);
      const left = Math.max(0, fx.until - S.clock);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
      ctx.globalAlpha = 0.12 + pulse * 0.08;
      ctx.fillStyle = fx.color || '#ffcf57';
      ctx.fill();
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = hexRgba(fx.color || '#ffcf57', 0.9);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
      ctx.stroke();
      if (fx.kind === 'bastion') {
        ctx.globalAlpha = 0.55 + pulse * 0.25;
        ctx.strokeStyle = '#ffe7a0';
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 7]);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx * 0.88, ry * 0.88, 0, now * 0.001 + fx.seed, now * 0.001 + fx.seed + TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        // золотые щиты-сегменты вокруг Стражa
        for (let k = 0; k < 3; k++) {
          const a = now * 0.002 + k * TAU / 3 + fx.seed;
          ctx.globalAlpha = 0.75;
          ctx.strokeStyle = '#ffd86b';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx * 0.55, ry * 0.55, 0, a, a + 0.7);
          ctx.stroke();
        }
      } else if (fx.kind === 'flame_breath') {
        ctx.globalAlpha = 0.18 + pulse * 0.12;
        ctx.fillStyle = '#ff6a2a';
        ctx.beginPath();
        ctx.ellipse(0, 0, rx * 0.92, ry * 0.92, 0, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 0.75;
        ctx.strokeStyle = '#ffb347';
        ctx.lineWidth = 2.4;
        for (let k = 0; k < 3; k++) {
          const a0 = now * 0.0027 + k * TAU / 3 + fx.seed;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx * (0.55 + k * 0.14), ry * (0.55 + k * 0.14), 0, a0, a0 + Math.PI * 0.85);
          ctx.stroke();
        }
        ctx.globalAlpha = 0.6;
        for (let k = 0; k < 4; k++) {
          const ph = ((now * 0.0012 + k * 0.25 + fx.seed) % 1 + 1) % 1;
          const a = k * 1.57 + fx.seed;
          ctx.fillStyle = '#ffe28a';
          ctx.beginPath();
          ctx.arc(Math.cos(a) * rx * 0.45, Math.sin(a) * ry * 0.45 - ph * 18,
            3 + (1 - ph) * 2.4, 0, TAU);
          ctx.fill();
        }
      } else if (fx.kind === 'sun_slash') {
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = '#fff2b0';
        ctx.lineWidth = 3;
        for (let k = 0; k < 3; k++) {
          const a0 = now * 0.009 + k * TAU / 3 + fx.seed;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx * 0.78, ry * 0.78, 0, a0, a0 + 1.15);
          ctx.stroke();
        }
      } else if (fx.kind === 'falcon_volley') {
        ctx.globalAlpha = 0.75;
        ctx.strokeStyle = '#e8fff8';
        ctx.lineWidth = 1.8;
        for (let k = 0; k < 6; k++) {
          const a = now * 0.004 + k * 1.05 + fx.seed;
          const rr = 0.28 + (k % 3) * 0.23;
          const ax = Math.cos(a) * rx * rr;
          const ay = Math.sin(a) * ry * rr;
          ctx.beginPath();
          ctx.moveTo(ax, ay - 16);
          ctx.lineTo(ax, ay + 4);
          ctx.stroke();
        }
      } else if (fx.kind === 'storm') {
        ctx.globalAlpha = 0.55 + pulse * 0.25;
        ctx.strokeStyle = '#c9b6ff';
        ctx.lineWidth = 2.4;
        for (let k = 0; k < 3; k++) {
          const a0 = now * 0.0022 + k * TAU / 3 + fx.seed;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx * (0.35 + k * 0.22), ry * (0.35 + k * 0.22), 0, a0, a0 + Math.PI * 1.2);
          ctx.stroke();
        }
        if (fx.strikesLeft > 0) {
          ctx.globalAlpha = 0.85;
          ctx.fillStyle = '#fff7b0';
          for (let k = 0; k < fx.strikesLeft; k++) {
            const a = -Math.PI / 2 + (k - (fx.strikesLeft - 1) / 2) * 0.22;
            ctx.beginPath();
            ctx.arc(Math.cos(a) * rx * 0.86, Math.sin(a) * ry * 0.86, 2.6, 0, TAU);
            ctx.fill();
          }
        }
      }
      if (left > 0 && fx.dur > 0.4) {
        const k = Math.min(1, left / fx.dur);
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx * 0.9, ry * 0.9, 0, -Math.PI / 2, -Math.PI / 2 + TAU * k);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Зоны способностей защитных героев (лёгкий вариант без лишних слоёв).
  function drawDefenderAbilityZones(ctx, now) {
    if (!S.defenderFx.length) return;
    for (let i = 0; i < S.defenderFx.length; i++) {
      const fx = S.defenderFx[i];
      if (S.clock >= fx.until) continue;
      const p = Sky.Iso.project(fx.x, fx.y);
      const rx = fx.r * Iso.TW / Math.SQRT2;
      const ry = fx.r * Iso.TH / Math.SQRT2;
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.006 + fx.seed);
      const col = fx.color || '#ffcf57';
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
      ctx.globalAlpha = 0.10 + pulse * 0.06;
      ctx.fillStyle = col;
      ctx.fill();
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = hexRgba(col, 0.85);
      ctx.lineWidth = fx.kind === 'falcon_volley' ? 2 : 2.6;
      if (fx.kind === 'bastion') ctx.setLineDash([9, 6]);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * (fx.kind === 'falcon_volley' ? 0.8 : 1), ry * (fx.kind === 'falcon_volley' ? 0.8 : 1), 0, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      if (fx.kind === 'storm' && fx.strikesLeft > 0) {
        ctx.globalAlpha = 0.8;
        ctx.fillStyle = '#fff7b0';
        for (let k = 0; k < Math.min(fx.strikesLeft, 8); k++) {
          const a = -Math.PI / 2 + (k - (Math.min(fx.strikesLeft, 8) - 1) / 2) * 0.24;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * rx * 0.86, Math.sin(a) * ry * 0.86, 2.4, 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  // Круг-прицел под пальцем/курсором, пока выбрано заклинание.
  function drawSpellTarget(ctx, now) {
    if (!S.selectedSpell || S.over || !S.hover) return;
    const st = spellStatsOf(S.selectedSpell);
    if (!st) return;
    const h = S.hover;
    if (h.x < 0 || h.y < 0 || h.x >= N || h.y >= N) return;
    const sp = { r: st.radius || 3 };
    const rr = spellScreenRadius(sp);
    const p = Sky.Iso.project(h.x + 0.5, h.y + 0.5);
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.globalAlpha = 0.2 + pulse * 0.16;
    ctx.fillStyle = st.color || '#ffcf57';
    ctx.beginPath();
    ctx.ellipse(0, 0, rr.rx, rr.ry, 0, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 0.75 + pulse * 0.2;
    ctx.strokeStyle = st.color || '#ffcf57';
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.ellipse(0, 0, rr.rx, rr.ry, 0, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-8, 0); ctx.lineTo(8, 0);
    ctx.moveTo(0, -8); ctx.lineTo(0, 8);
    ctx.stroke();
    ctx.restore();
  }

  function drawHoverTile(ctx, now) {
    if (!S.selected || S.over || !S.hover) return;
    const x = S.hover.x, y = S.hover.y;
    if (x < 0 || y < 0 || x >= N || y >= N) return;
    const ok = !!(S.deploy && S.deploy[y * N + x]);
    const a = Sky.Iso.project(x, y);
    const b = Sky.Iso.project(x + 1, y);
    const c = Sky.Iso.project(x + 1, y + 1);
    const d = Sky.Iso.project(x, y + 1);
    ctx.save();
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.006);
    ctx.globalAlpha = 0.5 + pulse * 0.25;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fillStyle = ok ? 'rgba(120,255,150,.38)' : 'rgba(229,83,61,.40)';
    ctx.fill();
    ctx.strokeStyle = ok ? 'rgba(235,255,235,.95)' : '#ffb3a8';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function drawItem(ctx, it, now) {
    if (it.k === 3) {
      const t = it.t;
      if (!t || !t.used || t.fxT <= 0) return;
      if (!(Sky.Art && typeof Sky.Art.drawTrap === 'function')) return;
      const p = Sky.Iso.project(t.x, t.y);
      const fade = Math.max(0, Math.min(1, t.fxT / (t.fxLife || 0.8)));
      ctx.save();
      ctx.translate(p.x, p.y);
      Sky.Art.drawTrap(ctx, t.type, t.level, {
        time: now,
        fade: fade,
        used: true,
        scale: 1 + (1 - fade) * 0.15
      });
      ctx.restore();
      return;
    }
    if (it.k === 1) {
      const b = it.b;
      const p = Sky.Iso.project(b.x + b.w / 2, b.y + b.h / 2);
      if (b.destroyed) {
        // Мусор рисуется ground-pass'ом (drawDestroyedGround) до юнитов,
        // чтобы не перекрывать их и не попадать в depth-sort.
        return;
      } else {
        const lightning_rodHidden = !!(b.isTesla && b.emerge < 0.45);
        const state = lightning_rodHidden ? 'hidden' : 'main';
        const spin = !!(Sky.Assets && Sky.Assets.hasSpin && Sky.Assets.hasSpin(b.type));
        const spinFrame = spin ? Math.floor(now / 1000 * 2) : null;
        const sp = spriteFor(b, defenseAngle(b), spinFrame, state);
        let sc = 1, dy = 0;
        if (b.isTesla && !lightning_rodHidden && b.emerge < 1) {
          const k = Math.max(0, Math.min(1, (b.emerge - 0.45) / 0.55));
          sc = 0.82 + 0.18 * k;
          dy = (1 - k) * 8;
        }
        if (sc !== 1 || dy !== 0) {
          ctx.save();
          ctx.translate(p.x, p.y + dy);
          ctx.scale(sc, sc);
          ctx.drawImage(sp.cv, -sp.ax, -sp.ay, sp.W, sp.H);
          ctx.restore();
        } else {
          ctx.drawImage(sp.cv, p.x - sp.ax, p.y - sp.ay, sp.W, sp.H);
        }
      }
      if (b.hitT > 0) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.globalAlpha = Math.min(0.6, b.hitT * 3);
        ctx.fillStyle = '#fff';
        const c = isoCorners(b.w * 0.72, b.h * 0.72);
        ctx.beginPath();
        ctx.moveTo(c.top.x, c.top.y);
        ctx.lineTo(c.right.x, c.right.y);
        ctx.lineTo(c.bottom.x, c.bottom.y);
        ctx.lineTo(c.left.x, c.left.y);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } else {
      drawUnit(ctx, it.u, now);
    }
  }

  // Костяной отряд: маленький скелет с мечом, в стиле остальных войск.
  function drawSkeletonUnit(ctx, u, now, p, jumpLift) {
    const bob = Math.sin(now * 0.007 + u.bob) * 1.4;
    const moving = u.wasMoving ? 1 : 0;
    const step = moving ? Math.sin(now * 0.013 + u.bob) * 2.2 : 0;
    const r = 9;
    const y = p.y - r * 1.1 - jumpLift + bob;

    ctx.save();
    ctx.globalAlpha = u.dead ? 0.25 : 0.2;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r * 0.8, r * 0.35, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    if (u.hitT > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.6, u.hitT * 3);
      ctx.beginPath();
      ctx.arc(p.x, y, r * 1.15, 0, TAU);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(p.x + (u.face < 0 ? -1 : 1) * step * 0.25, y);
    ctx.scale(u.face < 0 ? -1 : 1, 1);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Ноги-кости
    ctx.strokeStyle = '#d9d4c3';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-3, r * 0.5);
    ctx.lineTo(-5 + step, r * 1.25);
    ctx.moveTo(3, r * 0.5);
    ctx.lineTo(5 - step, r * 1.25);
    ctx.stroke();

    // Рёбра и позвоночник
    ctx.strokeStyle = '#efeadb';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.45);
    ctx.lineTo(0, r * 0.55);
    ctx.stroke();
    ctx.lineWidth = 1.7;
    for (let i = 0; i < 3; i++) {
      const yy = -r * 0.1 + i * r * 0.22;
      ctx.beginPath();
      ctx.moveTo(-r * 0.42, yy);
      ctx.quadraticCurveTo(0, yy + 3, r * 0.42, yy);
      ctx.stroke();
    }

    // Череп
    ctx.beginPath();
    ctx.arc(0, -r * 0.72, r * 0.52, 0, TAU);
    ctx.fillStyle = '#f2edde';
    ctx.fill();
    ctx.strokeStyle = '#4a4438';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#2b303b';
    ctx.beginPath();
    ctx.arc(-r * 0.2, -r * 0.78, r * 0.13, 0, TAU);
    ctx.arc(r * 0.2, -r * 0.78, r * 0.13, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#4a4438';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.18, -r * 0.48);
    ctx.lineTo(r * 0.18, -r * 0.48);
    ctx.stroke();

    // Ржавый меч
    ctx.strokeStyle = '#c7c2b4';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(r * 0.72, -r * 0.6);
    ctx.lineTo(r * 1.12, -r * 0.95);
    ctx.stroke();
    ctx.strokeStyle = '#8a6a3a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(r * 0.58, -r * 0.42);
    ctx.lineTo(r * 0.86, -r * 0.7);
    ctx.stroke();
    ctx.restore();

    if (u.atkCd > 0.5) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = '#f2edde';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(p.x, y, r * 1.7, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Ночные крылья: летучая мышь с машущими крыльями.
  function drawBatUnit(ctx, u, now, p, jumpLift) {
    const bob = Math.sin(now * 0.008 + u.bob) * 2;
    const lift = 24 + jumpLift;
    const y = p.y - lift + bob;
    const flap = Math.sin(now * 0.022 + u.bob) * 0.65;
    const r = 8;

    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r * 1.1, r * 0.4, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    if (u.hitT > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.6, u.hitT * 3);
      ctx.beginPath();
      ctx.arc(p.x, y, r * 1.2, 0, TAU);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(p.x, y);
    ctx.scale(u.face < 0 ? -1 : 1, 1);

    // Крылья: два зубчатых силуэта
    ctx.fillStyle = '#3b2f52';
    ctx.strokeStyle = '#1f1830';
    ctx.lineWidth = 1.4;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 2, -1);
      ctx.quadraticCurveTo(side * (10 + flap * 5), -9 - flap * 4, side * (15 + flap * 4), -3);
      ctx.lineTo(side * (12 + flap * 3), 2);
      ctx.lineTo(side * (9 + flap * 2), -1);
      ctx.lineTo(side * (6 + flap), 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Тело и уши
    ctx.beginPath();
    ctx.ellipse(0, 1.5, r * 0.5, r * 0.68, 0, 0, TAU);
    ctx.fillStyle = '#5a4a72';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#3b2f52';
    ctx.beginPath();
    ctx.moveTo(-4, -4); ctx.lineTo(-1.5, -8.5); ctx.lineTo(0, -4.5);
    ctx.moveTo(1.5, -4); ctx.lineTo(3.5, -8.5); ctx.lineTo(5, -4);
    ctx.fill();
    ctx.fillStyle = '#ff6b6b';
    ctx.beginPath();
    ctx.arc(-2, -1, 1.2, 0, TAU);
    ctx.arc(2.4, -1, 1.2, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawUnit(ctx, u, now) {
    const p = Sky.Iso.project(u.x, u.y);
    const jumpLift = jumpLiftPx(u);
    // Герои визуально на 50% крупнее обычных войск (только рендер, не баланс).
    const heroScale = (u.def && u.def.kind === 'hero') ? 1.5 : 1;

    // Временные призывы рисуем сами: у них нет спрайтов/SPEC в units.js.
    if (u.tempKind === 'skeleton') { drawSkeletonUnit(ctx, u, now, p, jumpLift); return; }
    if (u.tempKind === 'bat') { drawBatUnit(ctx, u, now, p, jumpLift); return; }

    if (Sky.Assets && Sky.Assets.unitFrame && Sky.Assets.hasUnit && Sky.Assets.hasUnit(u.id)) {
      let anim = 'idle';
      let dir = u.moveDir || (u.face < 0 ? Math.PI : 0);
      if (u.dead && u.deathT != null) {
        anim = 'death';
        dir = u.deathDir || dir;
      } else if (u.anim > 0) {
        anim = 'attack';
        dir = u.attackDir || dir;
      } else if (u.wasMoving) {
        anim = 'walk';
        dir = u.moveDir || dir;
      }
      const meta = Sky.Assets.unitAnimMeta
        ? Sky.Assets.unitAnimMeta(u.id, u.level, anim)
        : null;
      const fps = (meta && meta.fps) || 10;
      const count = (meta && meta.count) || (anim === 'walk' ? 6 : (anim === 'idle' ? 2 : 5));
      let frame;
      if (anim === 'death') {
        frame = Math.min(count - 1, Math.floor(u.deathT * fps));
      } else if (anim === 'attack') {
        frame = Math.min(count - 1, Math.floor(Math.max(0, 0.42 - u.anim) * fps));
      } else if (anim === 'walk') {
        frame = Math.floor(now / 1000 * fps + u.bob) % count;
      } else {
        frame = Math.floor(now / 1000 * fps + u.bob) % count;
      }
      const deg = (dir * 180 / Math.PI + 360) % 360;
      const di = Sky.Assets.unitDirIndex(u.id, deg);
      const rec = Sky.Assets.unitFrame(u.id, u.level, anim, di, frame);
      if (rec) {
        const sh = rec.w * 0.17 * heroScale;
        ctx.save();
        ctx.globalAlpha = u.dead ? 0.1 : (jumpLift > 0 ? 0.13 : 0.2);
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, sh, sh * 0.42, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
        let alpha = 1;
        if (u.dead && u.deathT != null && u.deathT > 0.4) {
          alpha = Math.max(0, 1 - (u.deathT - 0.4) / 0.15);
        }
        if (alpha > 0.01) {
          ctx.save();
          ctx.translate(p.x, p.y - jumpLift);
          if (heroScale !== 1) ctx.scale(heroScale, heroScale);
          ctx.globalAlpha *= alpha;
          ctx.drawImage(rec.img, -rec.ax, -rec.ay, rec.w, rec.h);
          ctx.restore();
        }
        if (u.hitT > 0) {
          ctx.save();
          ctx.globalAlpha = Math.min(0.55, u.hitT * 3);
          ctx.beginPath();
          ctx.arc(p.x, p.y - jumpLift - 34 * heroScale, 18 * heroScale, 0, TAU);
          ctx.fillStyle = '#fff';
          ctx.fill();
          ctx.restore();
        }
        return;
      }
      // Кадр не загрузился окончательно — откатываемся на процедурный арт.
      // Пока кадр ещё грузится: только тень, без 2D-дубля.
      if (!(Sky.Assets.unitFrameFailed &&
          Sky.Assets.unitFrameFailed(u.id, u.level, anim, di, frame))) {
        const sh = 14 * heroScale;
        ctx.save();
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, sh, sh * 0.42, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
        return;
      }
    }

    if (Sky.Art && typeof Sky.Art.drawUnit === 'function') {
      const anim = u.anim > 0 ? 'attack' : (u.wasMoving ? 'walk' : (u.hitT > 0 ? 'hurt' : 'idle'));
      let ok = false;
      try {
        ctx.save();
        ctx.translate(p.x, p.y - jumpLift);
        Sky.Art.drawUnit(ctx, {
          type: u.id,
          time: now,
          anim,
          flip: u.face < 0,
          scale: heroScale,
          team: 'none'
        });
        ctx.restore();
        ok = true;
      } catch (e) {
        try { ctx.restore(); } catch (e2) { /* ignore */ }
        ok = false;
      }
      if (ok) {
        if (u.hitT > 0) {
          ctx.save();
          ctx.globalAlpha = Math.min(0.55, u.hitT * 3);
          ctx.beginPath();
          ctx.arc(p.x, p.y - jumpLift - 34, 18, 0, TAU);
          ctx.fillStyle = '#fff';
          ctx.fill();
          ctx.restore();
        }
        if (u.role === 'tselitel' && u.atkCd > 0.35) {
          ctx.save();
          ctx.globalAlpha = 0.5;
          ctx.strokeStyle = '#8ef0a4';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(p.x, p.y - 8, 42, 0, TAU);
          ctx.stroke();
          ctx.restore();
        }
        return;
      }
    }

    const big = u.housing >= 20 ? 1.7 : u.housing >= 10 ? 1.45 : u.housing >= 5 ? 1.22 : 1;
    const r = 10 * big;
    const bob = Math.sin(now * 0.006 + u.bob) * (u.role === 'tselitel' ? 2.5 : 1.2);
    const lift = (u.flying ? 24 : 0) + jumpLift;
    const y = p.y - r * 1.1 - lift + bob;

    // тень
    ctx.save();
    ctx.globalAlpha = u.flying ? 0.14 : 0.22;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r * 0.85, r * 0.4, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    // вспышка урона
    if (u.hitT > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.6, u.hitT * 3);
      ctx.beginPath();
      ctx.arc(p.x, y, r * 1.15, 0, TAU);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.restore();
    }

    const col = (u.def && u.def.color) || '#e0b060';
    const lunge = u.anim > 0 ? 3 : 0;

    if (u.flying) {
      // крылышки
      const wf = Math.sin(now * 0.02 + u.bob) * 0.5;
      ctx.save();
      ctx.translate(p.x, y);
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(side * r * 0.9, -r * 0.2, r * 0.55, r * 0.3, side * (0.5 + wf), 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(30,40,60,.35)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();
    }

    // тело
    ctx.save();
    ctx.translate(p.x + u.face * lunge, y);
    ctx.beginPath();
    ctx.ellipse(0, r * 0.55, r * 0.75, r * 0.82, 0, 0, TAU);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = '#26324a';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // голова
    ctx.beginPath();
    ctx.arc(0, -r * 0.3, r * 0.66, 0, TAU);
    ctx.fillStyle = '#ffd9a8';
    ctx.fill();
    ctx.stroke();

    // шлем
    ctx.beginPath();
    ctx.arc(0, -r * 0.38, r * 0.72, Math.PI * 1.03, Math.PI * 1.97);
    ctx.closePath();
    ctx.fillStyle = u.role === 'tselitel' ? '#ffffff' : shade(col, -8);
    ctx.fill();
    ctx.stroke();

    // глаза
    ctx.fillStyle = '#26324a';
    ctx.beginPath();
    ctx.arc(-r * 0.22, -r * 0.2, r * 0.09, 0, TAU);
    ctx.arc(r * 0.22, -r * 0.2, r * 0.09, 0, TAU);
    ctx.fill();

    // улыбка
    ctx.strokeStyle = '#26324a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, -r * 0.02, r * 0.2, 0.2, Math.PI - 0.2);
    ctx.stroke();

    // оружие / посох
    if (u.role === 'tselitel') {
      ctx.strokeStyle = '#f3f6ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(r * 0.85, -r * 1.2);
      ctx.lineTo(r * 0.85, r * 0.5);
      ctx.stroke();
      ctx.strokeStyle = '#54c96b';
      ctx.beginPath();
      ctx.moveTo(r * 0.85 - 4, -r * 1.0);
      ctx.lineTo(r * 0.85 + 4, -r * 1.0);
      ctx.moveTo(r * 0.85, -r * 1.0 - 4);
      ctx.lineTo(r * 0.85, -r * 1.0 + 4);
      ctx.stroke();
    } else if (u.role === 'wallbreaker') {
      ctx.beginPath();
      ctx.arc(r * 0.75, r * 0.15, r * 0.36, 0, TAU);
      ctx.fillStyle = '#2b303b';
      ctx.fill();
      ctx.strokeStyle = '#26324a';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.strokeStyle = '#8a6a3a';
      ctx.beginPath();
      ctx.moveTo(r * 0.9, -r * 0.22);
      ctx.lineTo(r * 1.12, -r * 0.45);
      ctx.stroke();
    } else if (u.range > 1.5) {
      ctx.strokeStyle = '#8a5a2b';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(r * 0.75, -r * 0.9);
      ctx.lineTo(r * 0.75, r * 0.55);
      ctx.stroke();
      ctx.strokeStyle = '#e8e4d8';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(r * 0.75, -r * 0.15, r * 0.38, -1.2, 1.2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#dfe7f5';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(r * 0.7, -r * 0.7);
      ctx.lineTo(r * 1.05, -r * 1.05);
      ctx.stroke();
    }
    ctx.restore();

    // индикатор лечения
    if (u.role === 'tselitel' && u.atkCd > 0.35) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = '#8ef0a4';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, y, r * 2.4, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  function projectEffectPos(e) {
    return Sky.Iso.project(e.x, e.y);
  }

  function drawEffects(ctx) {
    for (let i = 0; i < S.effects.length; i++) {
      const e = S.effects[i];
      const p = projectEffectPos(e);
      const k = e.t / e.dur;
      ctx.save();
      if (e.kind === 'explosion') {
        const r = e.size * (0.4 + k * 0.9);
        ctx.globalAlpha = (1 - k) * 0.75;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.fillStyle = 'rgba(255,200,90,.7)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 0.6, 0, TAU);
        ctx.fillStyle = 'rgba(255,255,220,.75)';
        ctx.fill();
      } else if (e.kind === 'puff') {
        ctx.globalAlpha = (1 - k) * 0.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, e.size * (0.4 + k * 0.6), 0, TAU);
        ctx.fillStyle = '#f2f2f2';
        ctx.fill();
      } else if (e.kind === 'dust') {
        ctx.globalAlpha = (1 - k) * 0.55;
        ctx.beginPath();
        ctx.arc(p.x, p.y, e.size * (0.35 + k * 0.95), 0, TAU);
        ctx.fillStyle = '#b39068';
        ctx.fill();
        ctx.globalAlpha = (1 - k) * 0.25;
        ctx.beginPath();
        ctx.arc(p.x - e.size * 0.18, p.y - e.size * 0.15, e.size * (0.2 + k * 0.5), 0, TAU);
        ctx.fillStyle = '#e3c9a4';
        ctx.fill();
      } else if (e.kind === 'slash') {
        ctx.globalAlpha = (1 - k) * 0.9;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y - 8, e.size * (0.6 + k * 0.6), -1.2, 1.2);
        ctx.stroke();
      } else if (e.kind === 'spark') {
        ctx.globalAlpha = (1 - k) * 0.9;
        ctx.fillStyle = '#ffe28a';
        for (let a = 0; a < 4; a++) {
          const ang = e.rot + a * TAU / 4;
          ctx.beginPath();
          ctx.arc(p.x + Math.cos(ang) * e.size * k, p.y - 6 + Math.sin(ang) * e.size * k * 0.5, 2.2, 0, TAU);
          ctx.fill();
        }
      } else if (e.kind === 'heal') {
        ctx.globalAlpha = (1 - k) * 0.65;
        ctx.strokeStyle = '#8ef0a4';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y - 12, e.size * (0.4 + k * 0.8), 0, TAU);
        ctx.stroke();
      } else if (e.kind === 'wind') {
        ctx.globalAlpha = (1 - k) * 0.45;
        ctx.strokeStyle = '#dff2ff';
        ctx.lineWidth = 2;
        for (let a = 0; a < 2; a++) {
          ctx.beginPath();
          ctx.arc(p.x, p.y - 10, e.size * (0.4 + k + a * 0.15), e.rot + a * 2, e.rot + a * 2 + 1.4);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  function drawLootIcon(ctx, cur, x, y, r) {
    ctx.save();
    ctx.translate(x, y);
    const col = LOOT_COLOR[cur] || '#fff';
    if (cur === 'elixir') {
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.15);
      ctx.bezierCurveTo(r * 0.95, -r * 0.25, r * 0.9, r * 0.55, 0, r * 0.95);
      ctx.bezierCurveTo(-r * 0.9, r * 0.55, -r * 0.95, -r * 0.25, 0, -r * 1.15);
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
      ctx.lineWidth = Math.max(1.4, r * 0.22);
      ctx.strokeStyle = '#165f8a';
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(-r * 0.28, -r * 0.1, r * 0.2, r * 0.34, -0.5, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,.65)';
      ctx.fill();
    } else if (cur === 'dark') {
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.1);
      ctx.lineTo(r * 0.92, 0);
      ctx.lineTo(0, r * 1.1);
      ctx.lineTo(-r * 0.92, 0);
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
      ctx.lineWidth = Math.max(1.4, r * 0.22);
      ctx.strokeStyle = '#42155f';
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.55);
      ctx.lineTo(r * 0.42, 0);
      ctx.lineTo(0, r * 0.55);
      ctx.lineTo(-r * 0.42, 0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,.22)';
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.lineWidth = Math.max(1.4, r * 0.22);
      ctx.strokeStyle = '#8a6512';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.52, 0, TAU);
      ctx.fillStyle = '#ffdc72';
      ctx.fill();
      ctx.strokeStyle = '#b98a1c';
      ctx.lineWidth = Math.max(1, r * 0.14);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* Всплывающие «+N» в мировых координатах — поверх атмосферы, в экранных px. */
  function drawLootPops(ctx) {
    if (!S.lootPops.length || !Sky.Iso || !Sky.Iso.worldToScreen) return;
    const zoom = Sky.Iso.cam.zoom || 1;
    const size = Math.round(clamp(24 * Math.max(0.72, Math.min(zoom, 1.35)), 17, 30));
    for (let i = 0; i < S.lootPops.length; i++) {
      const p = S.lootPops[i];
      const k = clamp(p.t / p.dur, 0, 1);
      const scr = Sky.Iso.worldToScreen(p.x, p.y);
      if (scr.x < -90 || scr.x > Sky.Iso.W + 90 || scr.y < -80 || scr.y > Sky.Iso.H + 140) continue;
      const rise = 42 * (1 - Math.pow(1 - k, 2));
      const x = scr.x + p.wob * (1 - k);
      const y = scr.y - 48 - rise;
      const fade = k < 0.12 ? k / 0.12 : 1 - Math.max(0, (k - 0.55) / 0.45);
      const txt = '+' + fmtNum(p.amount);
      ctx.save();
      ctx.globalAlpha = clamp(fade, 0, 1);
      ctx.font = 'bold ' + size + 'px -apple-system, Segoe UI, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      const tw = ctx.measureText(txt).width;
      const r = Math.max(7, size * 0.32);
      const gap = r * 0.85;
      const left = x - (r * 2 + gap + tw) / 2;
      drawLootIcon(ctx, p.cur, left + r, y, r);
      const tx = left + r * 2 + gap;
      ctx.lineWidth = Math.max(3, size * 0.2);
      ctx.strokeStyle = 'rgba(10,16,28,.9)';
      ctx.strokeText(txt, tx, y + 1);
      ctx.fillStyle = LOOT_COLOR[p.cur] || '#fff';
      ctx.fillText(txt, tx, y + 1);
      ctx.restore();
    }
  }

  function drawSpellOverlay(ctx, now) {
    if (!S.activeSpells.length && !S.lightningFx.length) {
      let needsUnits = false;
      for (let i = 0; i < S.units.length; i++) {
        const u = S.units[i];
        if (!u.dead && (u.windFactor > 1 || u.clone)) { needsUnits = true; break; }
      }
      if (!needsUnits) return;
    }
    // ярость: аура вокруг юнитов в зоне
    for (let i = 0; i < S.units.length; i++) {
      const u = S.units[i];
      if (u.dead || !(u.rageFactor > 1)) continue;
      const p = Sky.Iso.project(u.x, u.y);
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.012 + u.bob);
      ctx.save();
      ctx.globalAlpha = 0.45 + pulse * 0.3;
      ctx.strokeStyle = '#ff8a3c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - 6, 16 + pulse * 4, 8 + pulse * 2, 0, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#ffcf57';
      ctx.beginPath();
      ctx.arc(p.x + (pulse - 0.5) * 24, p.y - 24 - pulse * 8, 2.5, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // Попутный ветер: белые штрихи-потоки за спиной юнита.
    for (let i = 0; i < S.units.length; i++) {
      const u = S.units[i];
      if (u.dead || !(u.windFactor > 1)) continue;
      const p = Sky.Iso.project(u.x, u.y);
      const dir = u.wasMoving ? (u.moveDir || 0) : (u.face < 0 ? Math.PI : 0);
      const dx = Math.cos(dir), dy = Math.sin(dir);
      const lift = (u.flying ? 24 : 0) + 14;
      const speed = (u.windFactor - 1);
      ctx.save();
      ctx.strokeStyle = '#e8fbff';
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      for (let k = 0; k < 3; k++) {
        const ph = ((now * 0.012 + k * 0.31 + u.bob) % 1 + 1) % 1;
        const back = 12 + ph * (22 + speed * 10);
        const x = p.x - dx * back + (k - 1) * 5;
        const y = p.y - lift - dy * back + (k - 1) * 2;
        ctx.globalAlpha = 0.55 * (1 - ph);
        ctx.beginPath();
        ctx.moveTo(x - dx * 8, y - dy * 8);
        ctx.quadraticCurveTo(x + 6, y - 4, x + 16, y - 1);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Клоны: лёгкое фиолетовое кольцо, чтобы их отличать от настоящих войск.
    for (let i = 0; i < S.units.length; i++) {
      const u = S.units[i];
      if (u.dead || !u.clone) continue;
      const p = Sky.Iso.project(u.x, u.y);
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.009 + u.bob);
      ctx.save();
      ctx.globalAlpha = 0.35 + pulse * 0.25;
      ctx.strokeStyle = '#c9a6ff';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 12 + pulse * 2, 6 + pulse, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    // лёд и яд на зданиях обороны
    for (let i = 0; i < S.defenses.length; i++) {
      const d = S.defenses[i];
      if (d.destroyed) continue;
      const p = Sky.Iso.project(d.cx, d.cy);
      if (d.frozenUntil > S.clock) {
        const c = isoCorners(d.w * 0.82, d.h * 0.82);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.globalAlpha = 0.32 + 0.08 * Math.sin(now * 0.007 + d.uid);
        ctx.beginPath();
        ctx.moveTo(c.top.x, c.top.y);
        ctx.lineTo(c.right.x, c.right.y);
        ctx.lineTo(c.bottom.x, c.bottom.y);
        ctx.lineTo(c.left.x, c.left.y);
        ctx.closePath();
        ctx.fillStyle = '#bfefff';
        ctx.fill();
        ctx.strokeStyle = '#eaffff';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.globalAlpha = 0.8;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(c.left.x * 0.5, c.left.y * 0.5);
        ctx.lineTo(c.top.x * 0.4, c.top.y * 0.4);
        ctx.moveTo(c.right.x * 0.4, c.right.y * 0.4);
        ctx.lineTo(c.bottom.x * 0.45, c.bottom.y * 0.45);
        ctx.stroke();
        ctx.restore();
      }
      if (d.poisonUntil > S.clock) {
        ctx.save();
        for (let k = 0; k < 3; k++) {
          const ph = ((now * 0.0009 + k * 0.33 + (d.uid % 7) * 0.13) % 1 + 1) % 1;
          const bx = p.x + Math.sin(now * 0.002 + k * 2 + d.uid) * 13 + (k - 1) * 9;
          const by = p.y - 6 - ph * 32;
          const br = 3 + Math.sin(now * 0.005 + k) * 1.2;
          ctx.globalAlpha = 0.45 * (1 - ph);
          ctx.fillStyle = '#9fdc55';
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      }
      if (d.curseUntil > S.clock) {
        // проклятие: фиолетовое руническое кольцо и тёмные искры над обороной
        ctx.save();
        const pulse = 0.5 + 0.5 * Math.sin(now * 0.006 + d.uid);
        ctx.translate(p.x, p.y - 16 - pulse * 3);
        ctx.globalAlpha = 0.5 + pulse * 0.3;
        ctx.strokeStyle = '#c9a6ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, 15 + pulse * 3, 7 + pulse * 1.5, 0, 0, TAU);
        ctx.stroke();
        ctx.rotate(now * 0.0012 + d.uid * 0.7);
        ctx.strokeStyle = '#e4d6ff';
        ctx.lineWidth = 1.6;
        for (let k = 0; k < 3; k++) {
          const a = k * TAU / 3;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * 12, Math.sin(a) * 5.2);
          ctx.lineTo(Math.cos(a + 1.9) * 12, Math.sin(a + 1.9) * 5.2);
          ctx.stroke();
        }
        ctx.rotate(-(now * 0.0012 + d.uid * 0.7));
        for (let k = 0; k < 2; k++) {
          const ph = ((now * 0.001 + k * 0.5 + (d.uid % 5) * 0.17) % 1 + 1) % 1;
          ctx.globalAlpha = 0.4 * (1 - ph);
          ctx.fillStyle = '#8d5cf0';
          ctx.beginPath();
          ctx.arc((k - 0.5) * 16 + Math.sin(now * 0.003 + k) * 4, -ph * 24, 2.5 + (1 - ph) * 1.5, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // проклятие: фиолетовые облака и руны над зоной
    for (let s = 0; s < S.activeSpells.length; s++) {
      const sp = S.activeSpells[s];
      if (sp.id !== 'curse' || sp.instant) continue;
      const p = Sky.Iso.project(sp.x, sp.y);
      const rr = spellScreenRadius(sp);
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.004 + sp.seed);
      ctx.save();
      ctx.globalAlpha = 0.16 + pulse * 0.1;
      ctx.fillStyle = '#8d5cf0';
      for (let k = 0; k < 4; k++) {
        const bx = Math.cos(now * 0.0004 + k * TAU / 4 + sp.seed) * rr.rx * 0.55;
        const by = Math.sin(now * 0.0005 + k * TAU / 4 + sp.seed) * rr.ry * 0.5 - 10 - pulse * 4;
        ctx.beginPath();
        ctx.ellipse(p.x + bx, p.y + by, 12 + k * 1.5, 6 + k, 0, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 0.5 + pulse * 0.3;
      ctx.strokeStyle = '#e4d6ff';
      ctx.lineWidth = 1.8;
      for (let k = 0; k < 5; k++) {
        const a = now * 0.0009 + k * TAU / 5;
        const bx = p.x + Math.cos(a) * rr.rx * 0.42;
        const by = p.y + Math.sin(a) * rr.ry * 0.42 - 14 - pulse * 4;
        ctx.beginPath();
        ctx.moveTo(bx, by - 4);
        ctx.lineTo(bx + 3, by);
        ctx.lineTo(bx, by + 4);
        ctx.lineTo(bx - 3, by);
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }

    // зелёные искры лечения над ранеными
    for (let s = 0; s < S.activeSpells.length; s++) {
      const sp = S.activeSpells[s];
      if (sp.id !== 'heal' || sp.instant) continue;
      for (let i = 0; i < S.units.length; i++) {
        const u = S.units[i];
        if (u.dead || u.hp >= u.maxHp || isDefenderUnit(u)) continue;
        if (!inSpellRadius(sp, u.x, u.y, 0.15)) continue;
        const p = Sky.Iso.project(u.x, u.y);
        for (let k = 0; k < 2; k++) {
          const ph = ((now * 0.0012 + k * 0.5 + (i % 5) * 0.2) % 1 + 1) % 1;
          const bx = p.x + (k ? 7 : -6);
          const by = p.y - 26 - ph * 22;
          ctx.save();
          ctx.globalAlpha = 0.75 * (1 - ph);
          ctx.strokeStyle = '#8ef0a4';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(bx - 3, by); ctx.lineTo(bx + 3, by);
          ctx.moveTo(bx, by - 3); ctx.lineTo(bx, by + 3);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // молнии
    for (let i = 0; i < S.lightningFx.length; i++) {
      const f = S.lightningFx[i];
      const k = clamp(f.t / f.dur, 0, 1);
      const p = Sky.Iso.project(f.x, f.y);
      let seed = (f.seed | 0) || 1;
      const rnd = function () {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      ctx.save();
      ctx.globalAlpha = (1 - k) * 0.9;
      // зарево
      const glow = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, 52 + k * 40);
      glow.addColorStop(0, 'rgba(255,250,190,.85)');
      glow.addColorStop(0.5, 'rgba(255,226,120,.35)');
      glow.addColorStop(1, 'rgba(255,226,120,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 52 + k * 40, 0, TAU);
      ctx.fill();
      for (let b = 0; b < 2; b++) {
        ctx.beginPath();
        ctx.moveTo(p.x + (rnd() - 0.5) * 70, p.y - 430);
        for (let s = 1; s <= 8; s++) {
          const t = s / 8;
          const x = p.x + (rnd() - 0.5) * 46 * (1 - t * 0.5) + (b ? 6 : -6) * (1 - t);
          const y = p.y - 430 + 430 * t;
          ctx.lineTo(x, y);
        }
        ctx.strokeStyle = b ? '#fff7b0' : '#ffffff';
        ctx.lineWidth = b ? 6 : 2.5;
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
      // пара веток у молнии
      ctx.strokeStyle = '#fff7b0';
      ctx.lineWidth = 2;
      for (let br = 0; br < 2; br++) {
        const by = p.y - 300 + br * 120;
        const bx = p.x + (br ? 12 : -10);
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + (br ? 22 : -20), by + 26);
        ctx.lineTo(bx + (br ? 34 : -32), by + 20);
        ctx.stroke();
      }
      ctx.restore();
    }

    // фиолетовые искры на стенах, которые можно перепрыгнуть
    for (let i = 0; i < S.walls.length; i++) {
      const w = S.walls[i];
      if (w.destroyed || !(w.jumpedUntil > S.clock)) continue;
      const p = Sky.Iso.project(w.x + w.w / 2, w.y + w.h / 2);
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.009 + (w.uid || 0));
      ctx.save();
      ctx.globalAlpha = 0.4 + pulse * 0.3;
      ctx.strokeStyle = '#c07ad0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y - 8, 9 + pulse * 3, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawProjectiles(ctx) {
    for (let i = 0; i < S.projectiles.length; i++) {
      const p = S.projectiles[i];
      if (p.fx) continue;
      const k = clamp(p.t / p.dur, 0, 1);
      const wx = lerp(p.x0, p.x1, k);
      const wy = lerp(p.y0, p.y1, k);
      const a = Sky.Iso.project(wx, wy);
      const arc = Math.sin(k * Math.PI) * p.arc;
      const x = a.x, y = a.y - 12 - arc;
      ctx.save();
      if (p.kind === 'arrow' || p.kind === 'dark_bolt' || p.kind === 'bolt') {
        const b = Sky.Iso.project(lerp(p.x0, p.x1, Math.min(1, k + 0.04)), lerp(p.y0, p.y1, Math.min(1, k + 0.04)));
        ctx.strokeStyle = p.kind === 'arrow' ? '#f3e2b8' : '#c69cff';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (b.x - a.x) * 0.7, y + (b.y - a.y) * 0.7);
        ctx.stroke();
      } else if (p.kind === 'bomb' || p.kind === 'boulder') {
        ctx.fillStyle = p.kind === 'bomb' ? '#2b303b' : '#8b8b8b';
        ctx.beginPath();
        ctx.arc(x, y, p.kind === 'bomb' ? 6 : 5, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else if (p.kind === 'fire') {
        ctx.fillStyle = '#ff9a3c';
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#ffd25a';
        ctx.beginPath();
        ctx.arc(x, y, 2.5, 0, TAU);
        ctx.fill();
      } else if (p.kind === 'lightning') {
        ctx.strokeStyle = '#e9e0ff';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(x - 6, y - 4);
        ctx.lineTo(x - 1, y + 1);
        ctx.lineTo(x + 4, y - 5);
        ctx.lineTo(x + 7, y + 2);
        ctx.stroke();
        ctx.fillStyle = '#fff7b0';
        ctx.beginPath();
        ctx.arc(x, y, 2.6, 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = '#3f4658';
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawFireFx(ctx) {
    const A = Sky.Assets;
    if (!A || typeof A.getFire !== 'function') return;
    for (let i = 0; i < S.defenses.length; i++) {
      const d = S.defenses[i];
      if (d.destroyed || !(d.fireT > 0)) continue;
      const life = d.fireLife || 0.16;
      const t = 1 - Math.max(0, Math.min(1, d.fireT / life));
      const angle = d.fireAngle || 0;
      const rec = typeof A.get === 'function' ? A.get(d.type, d.level || 1, angle) : null;
      const mx = rec && rec.muzzle ? rec.muzzle.x : 0;
      const my = rec && rec.muzzle ? rec.muzzle.y : -30;
      const f0 = A.getFire(rec ? rec.level : (d.level || 1), rec ? rec.angle : angle, 0);
      if (!f0) continue;
      const count = f0.count || 3;
      let idx = Math.floor(t * count);
      if (idx < 0) idx = 0;
      if (idx >= count) idx = count - 1;
      const fire = A.getFire(f0.level, f0.angle, idx) || f0;
      const p = Sky.Iso.project(d.cx, d.cy);
      ctx.save();
      ctx.globalAlpha = 0.95;
      ctx.drawImage(fire.img, p.x + mx - fire.ax, p.y + my - fire.ay, fire.w, fire.h);
      ctx.restore();
    }
  }

  function drawBeams(ctx) {
    for (let i = 0; i < S.defenses.length; i++) {
      const d = S.defenses[i];
      if (d.destroyed) continue;
      if (d.flash > 0) {
        const p = Sky.Iso.project(d.cx, d.cy);
        ctx.save();
        ctx.globalAlpha = d.flash * 4;
        ctx.fillStyle = '#ffe28a';
        ctx.beginPath();
        ctx.arc(p.x, p.y - 18, 7, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      if (d.isInferno && d.beam > 0) {
        const targets = (d.multi && d.beamTargets && d.beamTargets.length)
          ? d.beamTargets
          : (d.tgt && !d.tgt.dead ? [d.tgt] : []);
        if (!targets.length) continue;
        const a = Sky.Iso.project(d.cx, d.cy);
        let sx = a.x, sy = a.y - 34;
        try {
          const deg = (d.aim * 180 / Math.PI + 360) % 360;
          const rec = Sky.Assets && Sky.Assets.get && Sky.Assets.get(d.type, d.level || 1, deg);
          if (rec && rec.beam) {
            sx += rec.beam.x;
            sy += rec.beam.y;
          }
        } catch (e) { /* ignore */ }
        for (let k = 0; k < targets.length; k++) {
          const tgt = targets[k];
          if (!tgt || tgt.dead) continue;
          const b = Sky.Iso.project(tgt.x, tgt.y);
          ctx.save();
          ctx.globalAlpha = d.multi ? 0.68 : 0.8;
          ctx.strokeStyle = '#ff8a3c';
          ctx.lineWidth = (d.multi ? 2.4 : 3) + d.charge * 3;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(b.x, b.y - 14);
          ctx.stroke();
          ctx.strokeStyle = '#ffe28a';
          ctx.lineWidth = (d.multi ? 1.2 : 1.6) + d.charge * 1.5;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(b.x, b.y - 14);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  function drawBars(ctx) {
    const artUnits = !!(Sky.Art && typeof Sky.Art.drawUnit === 'function');
    for (let i = 0; i < S.units.length; i++) {
      const u = S.units[i];
      if (u.dead) continue;
      const p = Sky.Iso.project(u.x, u.y);
      const big = u.housing >= 10 ? 1.25 : u.housing >= 5 ? 1.1 : 1;
      const lift = artUnits ? (u.flying ? 78 : 60) : (u.flying ? 52 : 31);
      const y = p.y - lift * big + Math.sin(performance.now() * 0.006 + u.bob) * 1.2;
      drawBar(ctx, p.x, y, 18 * big, 4, u.hp / u.maxHp);
      if (u.shield > 0) {
        drawBar(ctx, p.x, y - 6, 18 * big, 3, u.shield / Math.max(1, u.maxHp), '#8fd8ff');
      }
      if (isDefenderUnit(u) && u.def && u.def.name) {
        ctx.save();
        ctx.font = 'bold 10px -apple-system, Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineJoin = 'round';
        const label = u.def.name + ' ' + (u.level || 1);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(10,16,28,.85)';
        ctx.strokeText(label, p.x, y - 5);
        ctx.fillStyle = '#ffe28a';
        ctx.fillText(label, p.x, y - 5);
        ctx.restore();
      }
    }
    for (let i = 0; i < S.buildings.length; i++) {
      const b = S.buildings[i];
      if (b.destroyed || b.hp >= b.maxHp) continue;
      if (b.hidden) continue;
      const p = Sky.Iso.project(b.cx, b.cy);
      const w = Math.max(26, Math.min(58, (b.w + b.h) * 7));
      const top = 42 + (b.w + b.h) * 9;
      drawBar(ctx, p.x, p.y - top, w, 5, b.hp / b.maxHp);
    }
  }

  function drawBar(ctx, cx, y, w, h, ratio, color) {
    ratio = clamp(ratio, 0, 1);
    const x = cx - w / 2;
    ctx.save();
    ctx.fillStyle = 'rgba(10,16,28,.72)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x - 1, y - 1, w + 2, h + 2, 3) : ctx.rect(x - 1, y - 1, w + 2, h + 2);
    ctx.fill();
    const col = color || (ratio > 0.55 ? '#54c96b' : ratio > 0.25 ? '#ffcf57' : '#e5533d');
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, Math.max(1, w * ratio), h, 2.5) : ctx.rect(x, y, Math.max(1, w * ratio), h);
    ctx.fill();
    ctx.restore();
  }

  function drawBuildingLevels(ctx) {
    if (Sky.Iso && Sky.Iso.cam.zoom < 0.42) return;
    for (let i = 0; i < S.buildings.length; i++) {
      const b = S.buildings[i];
      if (!b.level || b.destroyed) continue;
      const scr = Sky.Iso.worldToScreen(b.x + b.w * 0.18, b.y + b.h * 0.88);
      if (scr.x < -30 || scr.x > Sky.Iso.W + 30 || scr.y < -30 || scr.y > Sky.Iso.H + 30) continue;
      drawLevelChip(ctx, scr.x, scr.y, b.level);
    }
  }

  function drawLevelChip(ctx, x, y, lvl) {
    // Уровни 1 и 2 в Iso.levelColor одного цвета — разводим их, чтобы
    // башню 2-го уровня было видно сразу.
    let col = '#9aa6bd';
    if (lvl === 2) col = '#7fc9ff';
    else if (lvl >= 3 && Sky.Iso && typeof Sky.Iso.levelColor === 'function') col = Sky.Iso.levelColor(lvl);
    const r = 9;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(18,26,44,.92)';
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(lvl), 0, 0.6);
    ctx.restore();
  }

  function drawSky(ctx, now) {
    const g = ctx.createLinearGradient(0, 0, 0, Sky.Iso.H);
    g.addColorStop(0, '#3d86cd');
    g.addColorStop(0.45, '#79bceb');
    g.addColorStop(1, '#cfeaff');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, Sky.Iso.W, Sky.Iso.H);

    const sunX = Sky.Iso.W * 0.82, sunY = Sky.Iso.H * 0.12;
    const sun = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 190);
    sun.addColorStop(0, 'rgba(255,248,198,.95)');
    sun.addColorStop(0.25, 'rgba(255,240,170,.5)');
    sun.addColorStop(1, 'rgba(255,240,170,0)');
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 190, 0, Math.PI * 2);
    ctx.fill();

    if (qAllows('decor') && Sky.Village && Sky.Village.cloudSprite && Sky.Village.drawClouds) {
      try { Sky.Village.drawClouds(ctx, now); } catch (e) { /* ignore */ }
    }

    // Пара дальних птиц — небо живое, но без нагрузки.
    if (qAllows('decor') && Sky.Art && Sky.Art.drawBird) {
      const t = (now || 0) * 0.001;
      for (let i = 0; i < 2; i++) {
        const f = ((t * (0.012 + i * 0.006) + i * 0.55) % 1 + 1) % 1;
        Sky.Art.drawBird(ctx, f * (Sky.Iso.W + 240) - 120,
          Sky.Iso.H * (0.12 + i * 0.09) + Math.sin(t * 1.4 + i * 2) * 12,
          0.8 - i * 0.15, t * 6 + i * 2);
      }
    }
  }

  function drawAtmosphere(ctx, now) {
    if (!qAllows('glow')) return;
    const W = Sky.Iso.W, H = Sky.Iso.H;
    const key = W + 'x' + H;
    if (!ATMO || ATMO_KEY !== key) {
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(W));
      cv.height = Math.max(1, Math.round(H));
      const a = cv.getContext('2d');
      const warm = a.createRadialGradient(W * 0.2, H * 0.06, 20, W * 0.2, H * 0.06, Math.max(W, H) * 0.9);
      warm.addColorStop(0, 'rgba(255,236,176,0.12)');
      warm.addColorStop(0.45, 'rgba(255,228,160,0.04)');
      warm.addColorStop(1, 'rgba(255,228,160,0)');
      a.fillStyle = warm;
      a.fillRect(0, 0, W, H);

      const cool = a.createLinearGradient(W, H, W * 0.35, H * 0.25);
      cool.addColorStop(0, 'rgba(36,74,112,0.10)');
      cool.addColorStop(0.6, 'rgba(36,74,112,0.02)');
      cool.addColorStop(1, 'rgba(36,74,112,0)');
      a.fillStyle = cool;
      a.fillRect(0, 0, W, H);

      const haze = a.createLinearGradient(0, H * 0.72, 0, H);
      haze.addColorStop(0, 'rgba(226,244,255,0)');
      haze.addColorStop(1, 'rgba(226,244,255,0.09)');
      a.fillStyle = haze;
      a.fillRect(0, H * 0.72, W, H * 0.28);

      const vig = a.createRadialGradient(W / 2, H * 0.46, Math.min(W, H) * 0.36,
        W / 2, H * 0.46, Math.max(W, H) * 0.78);
      vig.addColorStop(0, 'rgba(16,34,22,0)');
      vig.addColorStop(0.7, 'rgba(16,34,22,0.035)');
      vig.addColorStop(1, 'rgba(12,28,18,0.17)');
      a.fillStyle = vig;
      a.fillRect(0, 0, W, H);
      ATMO = cv;
      ATMO_KEY = key;
    }
    ctx.drawImage(ATMO, 0, 0, W, H);
  }

  function draw(ctx, nowMs) {
    if (!S.active) return;
    const now = nowMs || performance.now();
    try {
      drawSky(ctx, now);
      Sky.Iso.begin(ctx);
      applyShake(ctx);
      drawTerrain(ctx, now);
      drawDeployZone(ctx, now);
      drawSpellZones(ctx, now);
      drawHeroAbilityZones(ctx, now);
      drawDefenderAbilityZones(ctx, now);
      drawSpellTarget(ctx, now);

      // травяной след под 3D-зданиями противника
      if (Sky.Art && Sky.Art.drawGrassTrail && Sky.Assets && Sky.Assets.has) {
        const trail = (b) => {
          if (b.destroyed || b.hidden) return;
          if (!Sky.Assets.has(b.type)) return;
          const p = Sky.Iso.project(b.x + b.w / 2, b.y + b.h / 2);
          ctx.save();
          ctx.translate(p.x, p.y);
          Sky.Art.drawGrassTrail(ctx, b.w, b.h, {
            wall: b.type === 'wall',
            seed: b.x * 37 + b.y * 61 + (b.uid || 0) * 13
          });
          ctx.restore();
        };
        for (let i = 0; i < S.walls.length; i++) trail(S.walls[i]);
        for (let i = 0; i < S.buildings.length; i++) trail(S.buildings[i]);
      }

      // Разрушенные здания — плоский мусор всегда под ногами юнитов:
      // ground-pass после травы/декора, но до сортированных зданий и войск.
      for (let i = 0; i < S.walls.length; i++) drawDestroyedGround(ctx, S.walls[i]);
      for (let i = 0; i < S.buildings.length; i++) drawDestroyedGround(ctx, S.buildings[i]);

      const list = S.drawList;
      list.length = 0;
      for (let i = 0; i < S.walls.length; i++) {
        const b = S.walls[i];
        list.push({ k: 1, b, d: b.x + b.y + 1 });
      }
      for (let i = 0; i < S.buildings.length; i++) {
        const b = S.buildings[i];
        const d = b.cx + b.cy;
        list.push({ k: 1, b, d });
      }
      for (let i = 0; i < S.units.length; i++) {
        const u = S.units[i];
        if (!u.dead || u.deathT != null) list.push({ k: 2, u, d: u.x + u.y + (u.jumpT > 0 ? 0.75 : 0) });
      }
      // Ловушка видна только в момент срабатывания — короткая вспышка.
      for (let i = 0; i < S.traps.length; i++) {
        const t = S.traps[i];
        if (!t.used || t.fxT <= 0) continue;
        list.push({ k: 3, t, d: t.x + t.y - 0.1 });
      }
      list.sort((a, b) => a.d - b.d);
      for (let i = 0; i < list.length; i++) drawItem(ctx, list[i], now);

      drawHoverTile(ctx, now);
      drawProjectiles(ctx);
      drawFireFx(ctx);
      drawBeams(ctx);
      if (qAllows('particles')) drawEffects(ctx);
      drawSpellOverlay(ctx, now);
      if (S.invalid) {
        const p = Sky.Iso.project(S.invalid.x + 0.5, S.invalid.y + 0.5);
        ctx.save();
        ctx.globalAlpha = Math.min(1, S.invalid.t * 2.5);
        ctx.fillStyle = 'rgba(229,83,61,.55)';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, 28, 14, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      drawBars(ctx);
      Sky.Iso.end(ctx);
      drawAtmosphere(ctx, now);
      if (Sky.HolidayFX && typeof Sky.HolidayFX.drawSnow === 'function') {
        // В бою снег минимальный (Quality/событие), поле не перекрывает.
        try { Sky.HolidayFX.drawSnow(ctx, 'battle', now, Sky.Iso.W, Sky.Iso.H); } catch (e) { /* ignore */ }
      }
      drawLootPops(ctx);
      drawBuildingLevels(ctx);
      const fx = fxModule();
      if (fx && qAllows('particles')) {
        if (typeof fx.draw === 'function') {
          try { fx.draw(ctx); } catch (e) { /* ignore */ }
        }
      } else if (fx && typeof fx.clear === 'function') {
        try { fx.clear(); } catch (e) { /* ignore */ }
      }
      if (Sky.HolidayFX && typeof Sky.HolidayFX.drawFx === 'function') {
        try { Sky.HolidayFX.drawFx(ctx, 'battle', now, Sky.Iso.W, Sky.Iso.H); } catch (e) { /* ignore */ }
      }
    } catch (e) {
      console.error('[battle draw]', e);
    }
  }

  /* ================= update ================= */
  function update(dt) {
    if (!S.active) return;
    S.clock += dt;
    if (Sky.HolidayFX && typeof Sky.HolidayFX.update === 'function') {
      try { Sky.HolidayFX.update('battle', dt, S.clock * 1000, Iso.W, Iso.H); } catch (e) { /* ignore */ }
    }
    updateShake(dt);
    if (S.recon) {
      clearDeployHold();
      updateEffects(dt);
      updateLootPops(dt);
      return;
    }
    if (S.over) clearDeployHold();
    if (!S.over) {
      if (S.started) {
        S.timeLeft = Math.max(0, S.timeLeft - dt);
        if (S.timeLeft <= 0) finish('time');
      }
      if (!S.over) {
        updateSpells(dt);
        updateHeroAbilities(dt);
        updateDefenderFx(dt);
        updateUnits(dt);
        updateTraps(dt);
        updateDefenses(dt);
        updateProjectiles(dt);
        deployHoldTick();

        if (S.winDelay >= 0) {
          S.winDelay -= dt;
          if (S.winDelay < 0) finish('win');
        }
        if (!S.over && S.started && attackerUnitCount() === 0 && availableLeft() === 0) {
          S.idle += dt;
          if (S.idle > 2.4) finish('empty');
        } else {
          S.idle = 0;
        }
      }
    }
    updateEffects(dt);
    updateLootPops(dt);
    if (S.invalid) {
      S.invalid.t -= dt;
      if (S.invalid.t <= 0) S.invalid = null;
    }
    const fx = fxModule();
    if (fx && qAllows('particles')) {
      if (typeof fx.update === 'function') {
        try { fx.update(dt); } catch (e) { /* ignore */ }
      }
    } else if (fx && typeof fx.clear === 'function') {
      try { fx.clear(); } catch (e) { /* ignore */ }
    }
    S.timerAcc += dt;
    if (S.timerAcc > 0.1) {
      S.timerAcc = 0;
      syncHud();
    }
  }

  /* ================= ввод ================= */
  function onPointer(ev) {
    if (!S.active) return;
    if (S.recon) return; // разведка: только просмотр базы, без высадки
    if (ev.type === 'drag' || ev.type === 'dragstart' || ev.type === 'wheel') dismissPanHint();

    if (ev.type === 'down') {
      clearDeployHold();
      const t0 = ev.tile;
      const onePointer = !ev.pointers || ev.pointers <= 1;
      if (S.selected && !S.selectedSpell && !S.over && onePointer && t0 &&
          t0.x >= 0 && t0.y >= 0 && t0.x < N && t0.y < N &&
          S.deploy && S.deploy[t0.y * N + t0.x]) {
        S.deployHold = {
          x: t0.x, y: t0.y,
          pointerId: ev.pointerId,
          nextAt: S.clock + DEPLOY_HOLD_DELAY,
          fired: false
        };
        try { scene.blockPan = true; } catch (e) { /* ignore */ }
      }
    } else if (ev.type === 'dragstart' || ev.type === 'drag') {
      const h = S.deployHold;
      if (h) {
        if (ev.pointers && ev.pointers > 1) {
          clearDeployHold();
        } else if (ev.pointerId == null || h.pointerId == null || ev.pointerId === h.pointerId) {
          if (ev.tile) { h.x = ev.tile.x; h.y = ev.tile.y; }
        }
      }
    } else if (ev.type === 'up' || ev.type === 'cancel' || ev.type === 'wheel') {
      clearDeployHold();
    }

    if (ev.type === 'hover') {
      if (ev.tile) S.hover = ev.tile;
      return;
    }
    if (ev.tile && (ev.type === 'down' || ev.type === 'drag' || ev.type === 'dragstart')) {
      S.hover = ev.tile;
    }
    if (ev.type !== 'tap') return;
    if (S.over) { clearDeployHold(); return; }
    const hold = S.deployHold;
    if (hold) {
      const fired = !!hold.fired;
      const hx = hold.x, hy = hold.y;
      clearDeployHold();
      if (fired) return; // уже высаживали по удержанию — на отпускании не дублируем
      const t = ev.tile || { x: hx, y: hy };
      S.hover = t;
      if (S.selectedSpell) { castSpellAt(t.x, t.y); return; }
      if (!S.selected) {
        flashHint(S.spellTray === 'spells' ? 'Выбери заклинание' : 'Выбери войско');
        return;
      }
      deployAt(t.x, t.y);
      return;
    }
    const t = ev.tile;
    if (!t) return;
    S.hover = t;
    if (S.selectedSpell) {
      castSpellAt(t.x, t.y);
      return;
    }
    if (!S.selected) {
      flashHint(S.spellTray === 'spells' ? 'Выбери заклинание' : 'Выбери войско');
      return;
    }
    deployAt(t.x, t.y);
  }

  function fitCamera(full) {
    const iso = Sky.Iso;
    if (!iso || !S.active) return;
    const list = S.buildings.concat(S.walls);
    if (!list.length) {
      try { iso.centerOn(MID, MID, iso.W < 520 ? 0.62 : 0.8); } catch (e) { /* ignore */ }
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let th = null;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.w > maxX) maxX = b.x + b.w;
      if (b.y + b.h > maxY) maxY = b.y + b.h;
      if (b.type === 'citadel' && !th) th = b;
    }
    // Небольшой запас по краям базы.
    minX -= 1; minY -= 1; maxX += 1; maxY += 1;

    const TW = iso.TW, TH = iso.TH;
    const spanX = maxX - minX, spanY = maxY - minY;
    const projW = Math.max(1, (spanX + spanY) * TW / 2);
    const projH = Math.max(1, (spanX + spanY) * TH / 2);
    const padX = iso.W < 520 ? 40 : Math.min(60, Math.max(44, iso.W * 0.04));
    const topPad = iso.W < 520 ? 74 : 84;
    const botPad = Math.min(150, Math.max(96, iso.H * 0.21));
    const availW = Math.max(120, iso.W - padX * 2);
    const availH = Math.max(120, iso.H - topPad - botPad);
    const maxZoom = iso.W < 520 ? 0.62 : 1.0;
    const minZoom = iso.W < 520 ? 0.31 : 0.28;
    let zFit = Math.min(availW / projW, availH / projH);
    zFit = Math.min(maxZoom, Math.max(0.1, zFit));
    // Обычный вход: на телефоне не мельче 0.31, на планшете/десктопе 0.28.
    // Кнопка «Вся база» (full=true) показывает базу целиком.
    const z = full ? zFit : Math.min(maxZoom, Math.max(minZoom, zFit));

    let pxC, pyC;
    if (!full && th) {
      pxC = ((th.x + th.w / 2) - (th.y + th.h / 2)) * TW / 2;
      pyC = ((th.x + th.w / 2) + (th.y + th.h / 2)) * TH / 2;
    } else {
      pxC = ((minX - maxY) + (maxX - minY)) * TW / 4;
      pyC = ((minX + minY) + (maxX + maxY)) * TH / 4;
    }
    const desiredY = topPad + (iso.H - topPad - botPad) / 2;
    const ox = pxC;
    const oy = pyC + (iso.H / 2 - desiredY) / z;

    iso.cam.zoom = z;
    iso.cam.x = ox / TW + oy / TH;
    iso.cam.y = -ox / TW + oy / TH;
    iso.clamp();
  }

  let panHintMemory = false;
  const PAN_HINT_KEY = 'skyname_battle_pan_hint';

  function panHintSeen() {
    if (panHintMemory) return true;
    try { return localStorage.getItem(PAN_HINT_KEY) === '1'; } catch (e) { return false; }
  }

  function markPanHintSeen() {
    panHintMemory = true;
    try { localStorage.setItem(PAN_HINT_KEY, '1'); } catch (e) { /* ignore */ }
  }

  function dismissPanHint() {
    if (S._panHintT) { clearTimeout(S._panHintT); S._panHintT = null; }
    const h = S._panHintEl;
    if (!h) return;
    S._panHintEl = null;
    h.style.opacity = '0';
    setTimeout(() => { if (h.parentNode) h.parentNode.removeChild(h); }, 320);
  }

  function showPanHint() {
    const iso = Sky.Iso;
    if (!iso || iso.W >= 520) return;
    if (S.order.length === 0) return;
    if (S._panHintEl || panHintSeen()) return;
    const root = document.getElementById('scene-ui');
    if (!root) return;
    markPanHintSeen();
    const h = el('div', 'battle-pan-hint', 'Двигай карту двумя пальцами');
    h.style.position = 'absolute';
    h.style.left = '50%';
    h.style.top = 'calc(116px + var(--safe-t))';
    h.style.transform = 'translateX(-50%)';
    h.style.zIndex = '27';
    h.style.maxWidth = '90vw';
    h.style.whiteSpace = 'nowrap';
    h.style.padding = '8px 16px';
    h.style.borderRadius = '999px';
    h.style.background = 'rgba(20,29,47,.88)';
    h.style.border = '2px solid rgba(0,0,0,.38)';
    h.style.color = '#f3f6ff';
    h.style.fontSize = '14px';
    h.style.fontWeight = '700';
    h.style.textAlign = 'center';
    h.style.pointerEvents = 'none';
    h.style.opacity = '0';
    h.style.transition = 'opacity .25s';
    h.style.boxShadow = '0 4px 14px rgba(0,0,0,.35)';
    root.appendChild(h);
    void h.offsetWidth;
    h.style.opacity = '1';
    S._panHintEl = h;
    S._panHintT = setTimeout(dismissPanHint, 3600);
  }

  function preloadVisibleAssets() {
    const A = Sky.Assets;
    if (!A || !A.get || !A.has) return;
    const list = S.buildings.concat(S.walls);
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.destroyed || b.hidden) continue;
      if (!A.has(b.type)) continue;
      const mask = b.wall ? wallMask(b) : null;
      const shape = mask != null ? wallShapeFromMask(mask) : null;
      A.get(b.type, b.level || 1, 0, shape, mask, null);
      // Заранее тянем обломки, чтобы после разрушения не было процедурного fallback.
      if (A.destroyed) A.destroyed(b.type, b.level || 1, 0);
      if (A.hasSpin && A.hasSpin(b.type)) A.getSpin(b.type, b.level || 1, null, 0, 0);
      if (b.type === 'lightning_rod') A.get(b.type, b.level || 1, 0, null, null, null, 'hidden');
    }
  }

  /* ================= сцена ================= */
  const scene = {
    blockPan: false,

    fitCamera: fitCamera,

    enter(params) {
      params = params || {};
      S.active = true;
      S.recon = !!params.recon;
      clearTimers();
      S.pve = params.pve || null;
      S.pveResult = null;
      S.bossResult = null;
      S.pvp = (!S.pve && params.pvp) ? params.pvp : null;
      S.match = (!S.pve && params.match) ? params.match : null;

      let th = params.th || (S.pve && S.pve.th);
      if (!th && Sky.State && Sky.State.thLevel) {
        try { th = Sky.State.thLevel(); } catch (e) { th = 1; }
      }
      th = clamp(Math.round(th || 1), 1, C.MAX_TH || 10);

      let enemy = null;
      /* Война кланов: зеркало защитника заморожено сервером — не мутируем
         исходный объект и не применяем к нему матчмейкинг. */
      const isWarParams = !S.pve && !!(params.war && typeof params.war === 'object' &&
        (params.war.mirrorId || params.clanWar));
      /* База игрока из облака (Арена): параметры уже содержат готовый enemy
         (buildings/walls/traps/loot). Ничего не генерируем и не масштабируем. */
      if (!S.pve && params.enemy && Array.isArray(params.enemy.buildings) &&
          params.enemy.buildings.length > 0) {
        if (isWarParams) {
          const srcLoot = params.enemy.loot && typeof params.enemy.loot === 'object'
            ? Object.assign({}, params.enemy.loot)
            : { gold: 0, elixir: 0, dark: 0 };
          const srcClanTroops = Array.isArray(params.enemy.clanTroops)
            ? params.enemy.clanTroops.map(t => (t && typeof t === 'object')
              ? Object.assign({}, t) : t)
            : [];
          enemy = Object.assign({}, params.enemy, {
            loot: srcLoot,
            clanTroops: srcClanTroops
          });
        } else {
          enemy = params.enemy;
        }
        if (!enemy.th) enemy.th = th;
      }
      if (!enemy && S.pve && Sky.Pve && typeof Sky.Pve.generate === 'function') {
        try { enemy = Sky.Pve.generate(S.pve); } catch (e) { console.warn('[battle] PvE-база', e); }
      }
      if (!enemy) {
        try {
          if (Sky.EnemyBase && Sky.EnemyBase.generate) enemy = Sky.EnemyBase.generate(th, params.seed);
        } catch (e) {
          console.error('[battle] генерация базы', e);
        }
      }
      if (!enemy) enemy = fallbackEnemy(th);
      if (!enemy.th) enemy.th = th;
      // Минимальный хук матчмейкинга арены: лут/сложность под кубки. Поход и война не затрагиваются.
      if (S.match && !isWarParams && !S.match.clanWar && Sky.Match && typeof Sky.Match.apply === 'function') {
        try { Sky.Match.apply(enemy, S.match); } catch (e) { console.warn('[battle] матчмейкинг', e); }
      }
      S.enemy = enemy;

      // В бою разрешаем отдаляться до полного вида базы (кнопка/пинч), в деревне — как было.
      if (S._savedMinZoom == null) S._savedMinZoom = C.MIN_ZOOM;
      if (C.MIN_ZOOM > 0.1) C.MIN_ZOOM = 0.1;

      resetCombat(enemy);
      S.war = (!S.pve && params.war && typeof params.war === 'object') ? {
        mirrorId: String(params.war.mirrorId || ''),
        matchId: String(params.war.matchId || ''),
        seasonId: String(params.war.seasonId || ''),
        ticketId: String(params.war.ticketId || ''),
        defenderName: String(params.war.defenderName || 'Игрок')
      } : null;
      if (!S.recon) buildDeployGrid();
      preloadVisibleAssets();
      const fx = fxModule();
      if (fx && typeof fx.clear === 'function') {
        try { fx.clear(); } catch (e) { /* ignore */ }
      }
      try {
        fitCamera();
        // main.js на scene:changed может выставить свою камеру — возвращаем fit после него.
        later(() => {
          if (!S.active) return;
          fitCamera();
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => { if (S.active) fitCamera(); });
          }
        }, 60);
        if (S._onResize) window.removeEventListener('resize', S._onResize);
        S._onResize = () => { if (S.active) fitCamera(); };
        window.addEventListener('resize', S._onResize);
      } catch (e) { /* ignore */ }

      // спрятать HUD и док деревни
      S.hud = document.getElementById('hud');
      if (S.hud) {
        S.hudPrev = S.hud.style.display;
        S.hud.style.display = 'none';
      }
      try {
        if (Sky.UI && Sky.UI.closeModal) Sky.UI.closeModal();
      } catch (e) { /* ignore */ }
      hideDock();
      if (Sky.Bus && Sky.Bus.on) {
        if (S._offDock) S._offDock();
        S._offDock = Sky.Bus.on('game:changed', hideDock);
      }

      if (S.recon) {
        /* Режим разведки: показываем полную базу, но бой не идёт —
           HUD и панель войск не создаём, таймер стоит. */
        if (Sky.Bus && Sky.Bus.emit) Sky.Bus.emit('recon:ready', { enemy: enemy });
      } else {
        computeScoreNow();
        buildUI();
        showPanHint();
      }

      Sky.Battle.state = S;
      Sky.Battle.enemy = enemy;
    },

    exit() {
      S.active = false;
      S.recon = false;
      clearDeployHold();
      clearTimers();
      if (S._offDock) { try { S._offDock(); } catch (e) { /* ignore */ } S._offDock = null; }
      if (S._trayCleanup) { try { S._trayCleanup(); } catch (e) { /* ignore */ } S._trayCleanup = null; }
      if (S._onResize) { window.removeEventListener('resize', S._onResize); S._onResize = null; }
      if (S._savedMinZoom != null) { C.MIN_ZOOM = S._savedMinZoom; S._savedMinZoom = null; }
      if (S._hintT) { clearTimeout(S._hintT); S._hintT = null; }
      if (S._panHintT) { clearTimeout(S._panHintT); S._panHintT = null; }
      if (S._panHintEl && S._panHintEl.parentNode) S._panHintEl.parentNode.removeChild(S._panHintEl);
      S._panHintEl = null;
      if (S.hud) {
        S.hud.style.display = S.hudPrev || '';
        S.hud = null;
      }
      try {
        if (Sky.UI && Sky.UI.setDockVisible) Sky.UI.setDockVisible(true);
        if (Sky.UI && Sky.UI.closeModal) Sky.UI.closeModal();
      } catch (e) { /* ignore */ }
      S.units.length = 0;
      S.projectiles.length = 0;
      S.effects.length = 0;
      S.lootPops.length = 0;
      S.traps.length = 0;
      S.activeSpells.length = 0;
      S.lightningFx.length = 0;
      S.shake = null;
      S.heroFx.length = 0;
      S.defenderFx.length = 0;
      S.heroAbility = {};
      S.heroDead = {};
      const fx = fxModule();
      if (fx && typeof fx.clear === 'function') {
        try { fx.clear(); } catch (e) { /* ignore */ }
      }
      S.root = null;
      S.ui = null;
      S.enemy = null;
      S.pve = null;
      S.pveResult = null;
      S.pvp = null;
      S.match = null;
    },

    update(dt) { update(dt || 0.016); },
    draw(ctx, now) { draw(ctx, now); },
    onPointer(ev) { onPointer(ev); }
  };

  /* ================= запасная база ================= */
  function fallbackEnemy(th) {
    const buildings = [];
    const def = (Sky.Data && Sky.Data.buildings && Sky.Data.buildings.citadel) || null;
    const w = def && def.size ? def.size[0] : 4;
    const h = def && def.size ? def.size[1] : 4;
    buildings.push({
      type: 'citadel', level: th, x: Math.floor((N - w) / 2), y: Math.floor((N - h) / 2),
      w, h, hp: 1000, maxHp: 1000, def: def || { id: 'citadel', category: 'other', size: [4, 4], color: '#e8c06a' },
      ld: {}
    });
    return {
      th, seed: 0, size: N, buildings, walls: [],
      loot: { gold: 500, elixir: 500, dark: 0 }, trophyOffer: 20
    };
  }

  /* ================= экспорт ================= */
  function register() {
    if (!Sky.Scenes) return false;
    try { Sky.Scenes.register('battle', scene); return true; } catch (e) { return false; }
  }

  Sky.Battle = Sky.Battle || {};
  Sky.Battle.state = S;
  Sky.Battle.scene = scene;
  Sky.Battle.fitCamera = fitCamera;
  // Небольшие хуки для node-тестов (движок грузится в vm без canvas).
  Sky.Battle._test = {
    BUILDING_HITBOX_SCALE: BUILDING_HITBOX_SCALE,
    buildingHitbox: buildingHitbox,
    rectDist: rectDist,
    targetPoint: targetPoint,
    DEPLOY_HOLD_DELAY: DEPLOY_HOLD_DELAY,
    deployHoldTick: deployHoldTick,
    clearDeployHold: clearDeployHold,
    pointer: onPointer,
    findPath: findPath,
    jumpOverWalls: jumpOverWalls,
    shouldStopAtWall: shouldStopAtWall,
    canHit: canHit,
    pickDefenseTarget: pickDefenseTarget,
    pickDefenseTargets: pickDefenseTargets,
    updateDefenses: updateDefenses,
    updateSpells: updateSpells,
    unitAttack: unitAttack,
    moveUnit: moveUnit,
    triggerTrap: triggerTrap,
    trapMatches: trapMatches,
    inSpellRadius: inSpellRadius,
    slowMult: slowMult,
    windMult: windMult,
    moveMult: moveMult,
    attackCooldownFor: attackCooldownFor,
    unitDamageMult: unitDamageMult,
    applyQuake: applyQuake,
    castSpellAt: castSpellAt,
    summonBones: summonBones,
    summonBats: summonBats,
    cloneFriendlyTroops: cloneFriendlyTroops,
    expireTemporaryUnits: expireTemporaryUnits,
    tempUnitCount: tempUnitCount,
    TEMP_CAPS: TEMP_CAPS,
    INSTANT_SPELLS: INSTANT_SPELLS,
    deathBombDamage: deathBombDamage,
    deathBombRadius: deathBombRadius,
    bombTowerBlast: bombTowerBlast,
    damageBuilding: damageBuilding,
    destroyBuilding: destroyBuilding,
    resetCombat: resetCombat,
    INFERNO: INFERNO,
    BOMB_DEATH: BOMB_DEATH,
    finish: finish,
    BOMB_DEATH_ON_SPELL: BOMB_DEATH_ON_SPELL,
    heroAbilityOf: heroAbilityOf,
    heroPassiveOf: heroPassiveOf,
    activateHeroAbility: activateHeroAbility,
    updateHeroAbilities: updateHeroAbilities,
    updateHeroBurns: updateHeroBurns,
    applyHeroBurn: applyHeroBurn,
    heroAbilityUsed: heroAbilityUsed,
    heroUnitOf: heroUnitOf,
    heroDead: heroDead,
    cryMult: cryMult,
    bastionMult: bastionMult,
    battleLustMult: battleLustMult,
    bestDefenseCenter: bestDefenseCenter,
    forcedHeroTarget: forcedHeroTarget,
    damageUnit: damageUnit,
    killUnit: killUnit,
    spawnUnit: spawnUnit,
    unitAttack: unitAttack,
    impactProjectile: impactProjectile,
    addEffect: addEffect,
    isDefenderUnit: isDefenderUnit,
    attackerUnitCount: attackerUnitCount,
    spawnDefenderHero: spawnDefenderHero,
    spawnDefenderHeroes: spawnDefenderHeroes,
    spawnDefenderTroops: spawnDefenderTroops,
    updateDefenderHero: updateDefenderHero,
    updateDefenderFx: updateDefenderFx,
    updateUnits: updateUnits,
    pickTarget: pickTarget,
    defenderAttack: defenderAttack,
    activateDefenderAbility: activateDefenderAbility,
    maybeUseDefenderAbility: maybeUseDefenderAbility,
    defenderPickTarget: defenderPickTarget
  };
  Sky.Battle.start = function (params) {
    register();
    if (Sky.Scenes) Sky.Scenes.go('battle', params || {});
  };

  if (!register()) {
    let tries = 0;
    const t = setInterval(() => {
      tries++;
      if (register() || tries > 200) clearInterval(t);
    }, 10);
  }
})();
