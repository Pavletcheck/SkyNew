/* SkyNew — процедурные здания (яркий мультяшный изометр) */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  const Art = (Sky.Art = Sky.Art || {});

  const TW = (window.Sky && Sky.Iso && Sky.Iso.TW) || 64;
  const TH = (window.Sky && Sky.Iso && Sky.Iso.TH) || 32;
  const OL = '#2b2338';

  // Визуальный масштаб 3D-спрайта по типу (футпринт при этом не меняется).
  // Хижина бригады в арте крупнее своей площадки 2×2 — уменьшаем её.
  // Индивидуальный масштаб 3D-арта относительно футпринта.
  // Цитадель на 4×4 сидит чуть меньше своих клеток, чтобы не «расползалась».
  const SPRITE_SCALE = { masters_house: 0.82, citadel: 0.87 };

  const P = {
    ol: OL,
    gold: '#f6c945', goldL: '#ffe48f', goldD: '#c48f1c',
    wood: '#c9874a', woodL: '#e6b273', woodD: '#8b5628',
    stone: '#c9cedb', stoneL: '#e4e7f0', stoneM: '#adb4c6', stoneD: '#868ea4',
    plaster: '#f4e7c9', plasterL: '#fff5dd', plasterD: '#d7c39c',
    roof: '#e4674e', roofL: '#f58a70', roofD: '#b54836',
    blue: '#5b8fe8', blueL: '#9dc0ff', blueD: '#3a64b4',
    elixir: '#c96ff0', elixirL: '#eab8ff', elixirD: '#8c3fc0',
    dark: '#6f4bb0', darkL: '#a887e0', darkD: '#3a2566',
    grass: '#7cc45c', grassD: '#4f8a3a',
    fire: '#ff8a2b', fireL: '#ffd25a', fireD: '#e5533d',
    ice: '#9fdcf7', iceD: '#4f9fc4',
    glass: '#8fd4ff',
    dirt: { top: '#cdb27a', left: '#a68a56', right: '#ba9e66', stroke: '#6b5636' },
    stonePad: { top: '#d8d2c4', left: '#a79e8d', right: '#c1b8a6', stroke: '#4f4753' },
    woodPad: { top: '#d8c096', left: '#a58a5d', right: '#bda475', stroke: '#6d5330' },
    darkPad: { top: '#6b5c86', left: '#42345e', right: '#554572', stroke: '#2a2038' }
  };

  /* ============================ утилиты ============================ */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function lp(p, q, t) { return { x: lerp(p.x, q.x, t), y: lerp(p.y, q.y, t) }; }
  function rnd(seed) {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
  function edgeDir(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 1;
    return { x: dx / d, y: dy / d };
  }

  function poly(ctx, pts, fill, stroke, lw) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke !== false) {
      ctx.strokeStyle = stroke || OL;
      ctx.lineWidth = lw == null ? 2.3 : lw;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  }

  function ell(ctx, x, y, rx, ry, fill, stroke, lw, rot) {
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(0.3, rx), Math.max(0.3, ry), rot || 0, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke !== false) {
      ctx.strokeStyle = stroke || OL;
      ctx.lineWidth = lw == null ? 2.2 : lw;
      ctx.stroke();
    }
  }

  function rrect(ctx, x, y, w, h, r, fill, stroke, lw) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke !== false) {
      ctx.strokeStyle = stroke || OL;
      ctx.lineWidth = lw == null ? 2.3 : lw;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  }

  function capsule(ctx, x1, y1, x2, y2, w, fill, stroke, lw) {
    const a = Math.atan2(y2 - y1, x2 - x1);
    const len = Math.hypot(x2 - x1, y2 - y1);
    ctx.save();
    ctx.translate((x1 + x2) / 2, (y1 + y2) / 2);
    ctx.rotate(a);
    rrect(ctx, -len / 2, -w / 2, len, w, w / 2, fill, stroke, lw);
    ctx.restore();
  }

  function line(ctx, x1, y1, x2, y2, color, lw) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  function star(ctx, x, y, r, color, stroke) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 4;
      const rr = i % 2 ? r * 0.4 : r;
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (stroke !== false) { ctx.strokeStyle = stroke || P.goldD; ctx.lineWidth = 1.6; ctx.stroke(); }
  }

  function glow(ctx, x, y, r, c1, c2) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, c1);
    g.addColorStop(1, c2 || 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  /* ===================== изометрия (своя, корректная) ===================== */
  function isoPts(fw, fh, cx, cy, elev) {
    cx = cx || 0; cy = cy || 0; elev = elev || 0;
    const hx = (fw + fh) * 16;
    const hy = (fw + fh) * 8;
    return {
      T: { x: cx + (fh - fw) * 16, y: cy - elev - hy },
      R: { x: cx + hx, y: cy - elev + (fw - fh) * 8 },
      B: { x: cx + (fw - fh) * 16, y: cy - elev + hy },
      L: { x: cx - hx, y: cy - elev + (fh - fw) * 8 }
    };
  }

  function diamond(ctx, fw, fh, cx, cy, elev, fill, stroke, lw, alpha) {
    const p = isoPts(fw, fh, cx, cy, elev);
    if (alpha != null) { ctx.save(); ctx.globalAlpha *= alpha; }
    poly(ctx, [[p.T.x, p.T.y], [p.R.x, p.R.y], [p.B.x, p.B.y], [p.L.x, p.L.y]], fill, stroke, lw);
    if (alpha != null) ctx.restore();
    return p;
  }

  /* Мягкий травяной след под 3D-зданием: ровный ромб по footprint,
     край слегка дрожит (±3.5%), центр заметнее края. */
  const GRASS_TRAIL_DARK = '62,107,44';    // #3E6B2C
  const GRASS_TRAIL_LIGHT = '143,191,99';  // #8FBF63

  function wobblyDiamond(ctx, fw, fh, seed, amp) {
    const p = isoPts(fw, fh, 0, 0, 0);
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const pts = [p.T, mid(p.T, p.R), p.R, mid(p.R, p.B), p.B, mid(p.B, p.L), p.L, mid(p.L, p.T)];
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const j = 1 + (rnd(seed + i * 13.7) - 0.5) * 2 * amp;
      const x = pts[i].x * j;
      const y = pts[i].y * j;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.closePath();
  }

  function grassTrail(ctx, w, h, opts) {
    opts = opts || {};
    const wall = !!opts.wall;
    const a = (opts.alpha == null ? 1 : opts.alpha) * (wall ? 0.35 : 1);
    if (a <= 0) return;
    const seed = opts.seed == null ? 1 : opts.seed;

    // Ровно footprint: без случайного сдвига центра и без запаса.
    // Дрожит только край, в пределах ±3.5%.
    wobblyDiamond(ctx, w, h, seed, 0.035);
    ctx.fillStyle = 'rgba(' + GRASS_TRAIL_DARK + ',' + (0.16 * a).toFixed(3) + ')';
    ctx.fill();

    diamond(ctx, w * 0.78, h * 0.78, 0, 0, 0,
      'rgba(' + GRASS_TRAIL_DARK + ',' + (0.09 * a).toFixed(3) + ')', false);
    diamond(ctx, w * 0.52, h * 0.52, 0, 0, 0,
      'rgba(' + GRASS_TRAIL_LIGHT + ',' + (0.07 * a).toFixed(3) + ')', false);

    if (wall) return;

    // «Стриженая» текстура: 3 пятна и 2 травинки, локальная альфа ~0.35.
    const hw = (w + h) * TW / 4;
    const hh = (w + h) * TH / 4;
    const marks = [
      [-0.52, 0.30, 0.36, GRASS_TRAIL_LIGHT, 5.6, 2.4],
      [0.40, -0.36, 0.34, GRASS_TRAIL_DARK, 6.4, 2.6],
      [0.18, 0.50, 0.33, GRASS_TRAIL_LIGHT, 4.8, 2.0]
    ];
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i];
      const rot = (rnd(seed + i * 13.3) - 0.5) * 0.7;
      ell(ctx, hw * m[0], hh * m[1], m[4], m[5],
        'rgba(' + m[3] + ',' + (m[2] * a).toFixed(3) + ')', false, 0, rot);
    }
    // Пара травинок у переднего края.
    for (let i = 0; i < 2; i++) {
      const px = hw * (i ? 0.44 : -0.30);
      const py = hh * (i ? 0.36 : 0.44);
      const lean = (rnd(seed + i * 17.9) - 0.5) * 3;
      const hgt = 4 + rnd(seed + i * 21.1) * 3;
      line(ctx, px, py, px + lean, py - hgt,
        'rgba(' + GRASS_TRAIL_DARK + ',' + (0.35 * a).toFixed(3) + ')', 1.1);
    }
  }

  /* Единая мягкая тень под зданием: слоями, со сдвигом вниз-вправо. */
  function buildingShadow(ctx, w, h, opts) {
    opts = opts || {};
    const wall = !!opts.wall;
    const threeD = !!opts.threeD;
    const ox = wall ? 3 : 5;
    const oy = wall ? 3 : 6;
    const mul = wall ? 0.50 : (threeD ? 0.65 : 1);
    const layers = [
      [1.10, 0.030],
      [1.00, 0.060],
      [0.90, 0.050],
      [0.76, 0.045],
      [0.58, 0.035]
    ];
    for (let i = 0; i < layers.length; i++) {
      const k = layers[i][0];
      const al = layers[i][1] * mul;
      diamond(ctx, w * k, h * k, ox, oy, 0,
        'rgba(20,32,18,' + al.toFixed(3) + ')', false);
    }
  }

  function groundShadow(ctx, w, h, alpha) {
    const a = alpha == null ? 0.2 : alpha;
    diamond(ctx, w * 1.04, h * 1.04, 0, 0, 0, 'rgba(20,30,20,0.07)', false);
    ctx.save();
    ctx.globalAlpha *= a;
    diamond(ctx, w * 0.96, h * 0.96, 0, 0, 0, '#1b2418', false);
    ctx.restore();
  }

  function prism(ctx, cx, cy, fw, fh, hgt, cols, elev) {
    cols = cols || {};
    elev = elev || 0;
    const b = isoPts(fw, fh, cx, cy, elev);
    const t = isoPts(fw, fh, cx, cy, elev + hgt);
    const lw = cols.lw || 2.3;
    poly(ctx, [[b.L.x, b.L.y], [b.B.x, b.B.y], [t.B.x, t.B.y], [t.L.x, t.L.y]], cols.left || P.stoneM, cols.stroke || OL, lw);
    poly(ctx, [[b.B.x, b.B.y], [b.R.x, b.R.y], [t.R.x, t.R.y], [t.B.x, t.B.y]], cols.right || P.stoneD, cols.stroke || OL, lw);
    poly(ctx, [[t.T.x, t.T.y], [t.R.x, t.R.y], [t.B.x, t.B.y], [t.L.x, t.L.y]], cols.top || P.stoneL, cols.stroke || OL, lw);
    if (cols.edge) {
      line(ctx, t.T.x, t.T.y, t.L.x, t.L.y, cols.edge, 1.4);
      line(ctx, t.L.x, t.L.y, t.B.x, t.B.y, cols.edge, 1.4);
    }
    return { b, t, top: { x: cx, y: cy - elev - hgt } };
  }

  function cylinder(ctx, cx, cy, rx, ry, hgt, cols) {
    cols = cols || {};
    // боковина
    ctx.beginPath();
    ctx.moveTo(cx - rx, cy - hgt);
    ctx.lineTo(cx - rx, cy);
    ctx.ellipse(cx, cy, rx, ry, 0, Math.PI, 0, true);
    ctx.lineTo(cx + rx, cy - hgt);
    ctx.closePath();
    ctx.fillStyle = cols.side || P.stoneM;
    ctx.fill();
    ctx.strokeStyle = cols.stroke || OL;
    ctx.lineWidth = cols.lw || 2.3;
    ctx.stroke();
    // дно-блик
    if (cols.dark) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.98, ry * 0.86, 0, 0.15, Math.PI - 0.15);
      ctx.strokeStyle = cols.dark;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    // верх
    ell(ctx, cx, cy - hgt, rx, ry, cols.top || P.stoneL, cols.stroke || OL, cols.lw || 2.3);
    return { x: cx, y: cy - hgt };
  }

  function hipRoof(ctx, cx, cy, fw, fh, elev, rh, cols, over) {
    cols = cols || {};
    const ov = over == null ? 0.3 : over;
    const e = isoPts(fw + ov, fh + ov, cx, cy, elev);
    const apex = { x: cx, y: cy - elev - rh };
    // свес
    poly(ctx, [[e.T.x, e.T.y], [e.R.x, e.R.y], [e.B.x, e.B.y], [e.L.x, e.L.y]], cols.edge || cols.dark || P.roofD, OL, 2.4);
    // левая и правая видимые скаты
    poly(ctx, [[e.L.x, e.L.y], [e.B.x, e.B.y], [apex.x, apex.y]], cols.left || cols.dark || P.roofD, OL, 2.4);
    poly(ctx, [[e.B.x, e.B.y], [e.R.x, e.R.y], [apex.x, apex.y]], cols.right || cols.light || P.roofL, OL, 2.4);
    // конёк
    line(ctx, e.L.x, e.L.y, apex.x, apex.y, cols.edge || 'rgba(0,0,0,0.22)', 1.6);
    if (cols.trim) {
      line(ctx, e.L.x, e.L.y, e.B.x, e.B.y, cols.trim, 2.2);
      line(ctx, e.B.x, e.B.y, e.R.x, e.R.y, cols.trim, 2.2);
    }
    return apex;
  }

  function coneRoof(ctx, cx, cy, elev, r, rh, cols) {
    cols = cols || {};
    const ay = cy - elev - rh;
    ell(ctx, cx, cy - elev + 1, r, r * 0.5, cols.edge || P.roofD, OL, 2.3);
    // конус: вершина + передняя дуга основания
    ctx.beginPath();
    ctx.moveTo(cx, ay);
    ctx.lineTo(cx + r, cy - elev);
    ctx.ellipse(cx, cy - elev, r, r * 0.5, 0, 0, Math.PI, false);
    ctx.closePath();
    ctx.fillStyle = cols.right || P.roof;
    ctx.fill();
    ctx.strokeStyle = OL;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.stroke();
    // блик слева
    ctx.beginPath();
    ctx.moveTo(cx, ay + 2);
    ctx.lineTo(cx - r * 0.55, cy - elev + 3);
    ctx.strokeStyle = cols.left || P.roofD;
    ctx.lineWidth = 4;
    ctx.stroke();
    return { x: cx, y: ay };
  }

  /* Полосы кладки на грани-четырёхугольнике (a,b — низ, c,d — верх). */
  function quadLines(ctx, a, b, c, d, n, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    for (let i = 1; i <= n; i++) {
      const f = i / (n + 1);
      const l = lp(a, d, f), r = lp(b, c, f);
      ctx.beginPath();
      ctx.moveTo(l.x, l.y);
      ctx.lineTo(r.x, r.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ======================= мелкие детали ======================= */
  function doorIso(ctx, x, y, ux, uy, w, h, fill, dark) {
    const ex = ux * w, ey = uy * w;
    poly(ctx, [[x, y], [x + ex, y + ey], [x + ex, y + ey - h], [x, y - h]], fill || P.woodD, OL, 2.2);
    // поперечные доски
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x + ex, y + ey); ctx.lineTo(x + ex, y + ey - h); ctx.lineTo(x, y - h); ctx.closePath();
    ctx.clip();
    for (let i = 1; i < 3; i++) {
      ctx.strokeStyle = dark || 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x + ex * (i / 3), y + ey * (i / 3));
      ctx.lineTo(x + ex * (i / 3), y + ey * (i / 3) - h);
      ctx.stroke();
    }
    ctx.restore();
    // ручка
    ell(ctx, x + ex * 0.78, y + ey * 0.78 - h * 0.45, 1.8, 1.8, P.gold, P.goldD, 1);
    // ступенька
    diamond(ctx, w / 26, w / 26, x + ex * 0.5, y + ey * 0.5, 0, P.stoneM, OL, 1.6);
  }

  function windowIso(ctx, x, y, ux, uy, w, h, glass, frame) {
    const ex = ux * w, ey = uy * w;
    poly(ctx, [[x, y], [x + ex, y + ey], [x + ex, y + ey - h], [x, y - h]], frame || P.gold, OL, 2.1);
    poly(ctx, [[x + 2, y - 2], [x + ex - 2, y + ey - 2], [x + ex - 2, y + ey - h + 2], [x + 2, y - h + 2]], glass || P.glass, false);
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x + ex * 0.25, y + ey * 0.25 - h + 4);
    ctx.lineTo(x + ex * 0.55, y + ey * 0.55 - h + 4);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(30,40,60,0.35)';
    ctx.beginPath();
    ctx.moveTo(x + ex * 0.5, y + ey * 0.5);
    ctx.lineTo(x + ex * 0.5, y + ey * 0.5 - h);
    ctx.stroke();
  }

  function roundWindow(ctx, x, y, r, glass) {
    ell(ctx, x, y, r, r, glass || P.glass, P.goldD, 2.4);
    ell(ctx, x, y, r * 0.82, r * 0.82, false, 'rgba(255,255,255,0.55)', 1.6);
    ell(ctx, x - r * 0.3, y - r * 0.3, r * 0.22, r * 0.22, 'rgba(255,255,255,0.85)', false);
  }

  function flag(ctx, x, y, t, color, hgt, dir) {
    hgt = hgt || 32; dir = dir == null ? 1 : dir;
    line(ctx, x, y + 1, x, y - hgt, OL, 3.4);
    line(ctx, x, y, x, y - hgt, '#b98a52', 1.8);
    ell(ctx, x, y - hgt - 1, 3, 3, P.gold, P.goldD, 1.4);
    const w = 19, h = 13;
    const wv = Math.sin(t * 0.0055) * 2.4;
    const wv2 = Math.sin(t * 0.0055 + 1.5) * 1.8;
    ctx.beginPath();
    ctx.moveTo(x, y - hgt + 2);
    ctx.quadraticCurveTo(x + dir * w * 0.5, y - hgt + 1 + wv * 0.5, x + dir * w, y - hgt + 3 + wv);
    ctx.lineTo(x + dir * w, y - hgt + 3 + wv + h);
    ctx.quadraticCurveTo(x + dir * w * 0.5, y - hgt + 2 + wv2 * 0.5 + h, x, y - hgt + 2 + h);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = OL;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(x + dir * w * 0.45, y - hgt + 8, 3.5, 2.2, dir * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  function flame(ctx, x, y, h, t, seed, bright) {
    const w = h * 0.42;
    const f = Math.sin(t * 0.014 + seed) * h * 0.09;
    const f2 = Math.sin(t * 0.021 + seed * 2.3) * h * 0.05;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x - w, y - h * 0.32, x - w * 0.55, y - h * 0.7, x + f2, y - h - f);
    ctx.bezierCurveTo(x + w * 0.65, y - h * 0.62, x + w, y - h * 0.28, x, y);
    ctx.closePath();
    ctx.fillStyle = bright || P.fire;
    ctx.fill();
    ctx.strokeStyle = 'rgba(80,35,10,0.75)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y - 1);
    ctx.bezierCurveTo(x - w * 0.45, y - h * 0.3, x - w * 0.2, y - h * 0.55, x + f * 0.3, y - h * 0.72 - f * 0.3);
    ctx.bezierCurveTo(x + w * 0.3, y - h * 0.45, x + w * 0.45, y - h * 0.22, x, y - 1);
    ctx.closePath();
    ctx.fillStyle = P.fireL;
    ctx.fill();
    ctx.restore();
  }

  function coin(ctx, x, y, r) {
    ell(ctx, x, y, r, r * 0.72, P.gold, P.goldD, 1.6);
    ell(ctx, x, y, r * 0.62, r * 0.42, P.goldL, false);
    ctx.strokeStyle = P.goldD;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y - r * 0.05, r * 0.35, 0.4, 2.8);
    ctx.stroke();
  }

  function nugget(ctx, x, y, r, color, dark) {
    poly(ctx, [
      [x - r, y + r * 0.2], [x - r * 0.55, y - r * 0.8], [x + r * 0.25, y - r],
      [x + r, y - r * 0.1], [x + r * 0.55, y + r * 0.8], [x - r * 0.35, y + r * 0.9]
    ], color || P.gold, OL, 1.6);
    line(ctx, x - r * 0.4, y - r * 0.2, x + r * 0.05, y + r * 0.35, dark || P.goldD, 1.2);
  }

  function tuft(ctx, x, y, s, col) {
    ctx.save();
    ctx.strokeStyle = col || P.grassD;
    ctx.lineWidth = 1.7 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.quadraticCurveTo(x - 2 * s, y - 6 * s, x - 4 * s, y - 8 * s);
    ctx.moveTo(x, y); ctx.quadraticCurveTo(x, y - 7 * s, x + 1 * s, y - 10 * s);
    ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 3 * s, y - 5 * s, x + 5 * s, y - 7 * s);
    ctx.stroke();
    ctx.restore();
  }

  function pebbles(ctx, x, y, n, seed) {
    for (let i = 0; i < n; i++) {
      const a = rnd(seed + i * 3.1) * Math.PI * 2;
      const d = 6 + rnd(seed + i * 7.7) * 26;
      ell(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5, 2 + rnd(seed + i) * 2, 1.2 + rnd(seed + i * 2) * 1.2, 'rgba(90,80,70,0.25)', false);
    }
  }

  function cracks(ctx, seed, scale, alpha) {
    ctx.save();
    ctx.globalAlpha *= alpha == null ? 0.7 : alpha;
    ctx.strokeStyle = '#3a3040';
    ctx.lineWidth = 1.9 * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let k = 0; k < 2; k++) {
      let x = (rnd(seed + k) - 0.5) * 40 * scale;
      let y = -18 * scale - rnd(seed + k + 9) * 34 * scale;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let i = 0; i < 4; i++) {
        x += (rnd(seed + k * 5 + i) - 0.5) * 14 * scale;
        y += (6 + rnd(seed + i) * 8) * scale * (k ? -0.5 : 1);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function smoke(ctx, x, y, t, seed, scale) {
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const ph = ((t * 0.00035 + i * 0.33 + seed * 0.17) % 1);
      const r = (5 + ph * 13) * scale;
      const yy = y - ph * 46 * scale;
      const xx = x + Math.sin(ph * 5 + seed) * 9 * scale;
      ctx.globalAlpha = 0.34 * (1 - ph);
      ell(ctx, xx, yy, r, r * 0.9, '#6e6a72', false);
      ctx.globalAlpha = 0.2 * (1 - ph);
      ell(ctx, xx - r * 0.25, yy - r * 0.2, r * 0.6, r * 0.55, '#c9c4cc', false);
    }
    ctx.restore();
  }

  function groundPad(b, kind, inset) {
    if (b.noPad) return;
    const ctx = b.ctx;
    const w = b.w, h = b.h;
    const cols = kind === 'dirt' ? P.dirt : kind === 'wood' ? P.woodPad : kind === 'dark' ? P.darkPad : P.stonePad;
    const s = inset == null ? 0.92 : inset;
    const p = prism(ctx, 0, 0, w * s, h * s, 6, cols, 1);
    // травка по краям
    if (kind !== 'dark' && kind !== 'wood') {
      tuft(ctx, -w * 11, 6, 1, 'rgba(60,110,40,0.55)');
      tuft(ctx, w * 13 + 4, 9, 0.9, 'rgba(60,110,40,0.5)');
    }
    pebbles(ctx, 0, 0, 3, b.w * 11 + b.h * 3);
    return p;
  }

  function cottage(b, cfg) {
    cfg = cfg || {};
    const ctx = b.ctx, E = 7;
    const fw = cfg.fw || Math.min(b.w * 0.72, 2.25);
    const fh = cfg.fh || Math.min(b.h * 0.72, 2.25);
    const bh = (cfg.h || 30) * b.hm;
    const walls = cfg.walls || { top: P.plasterL, left: P.plasterD, right: P.plaster };
    const top = prism(ctx, 0, 0, fw, fh, bh, walls, E);
    quadLines(ctx, top.b.L, top.b.B, top.t.B, top.t.L, 2, 'rgba(0,0,0,0.07)');
    quadLines(ctx, top.b.B, top.b.R, top.t.R, top.t.B, 2, 'rgba(0,0,0,0.09)');
    const roof = hipRoof(ctx, 0, 0, fw + 0.12, fh + 0.12, E + bh, (cfg.roofH || 17) * b.hm, cfg.roof || {
      edge: P.roofD, left: P.roofD, right: P.roof
    }, 0.32);
    // дверь на правой грани
    const bB = top.b.B, bR = top.b.R;
    const dr = edgeDir(bB, bR);
    doorIso(ctx, lerp(bB.x, bR.x, 0.16), lerp(bB.y, bR.y, 0.16), dr.x, dr.y, 15, 21, cfg.door || P.woodD);
    // окно на левой грани
    const bL = top.b.L;
    const dl = edgeDir(bB, bL);
    windowIso(ctx, lerp(bB.x, bL.x, 0.26), lerp(bB.y, bL.y, 0.26), dl.x, dl.y, 12, 11, cfg.glass || '#9fdcff');
    if (cfg.chimney) {
      prism(ctx, fw * 12, -fh * 8, 0.22, 0.22, 18 * b.hm, { top: P.stoneM, left: P.stoneD, right: P.stoneM }, E + bh + (cfg.roofH || 17) * b.hm * 0.55);
      if (b.lv >= 3) {
        const cy = -E - bh - (cfg.roofH || 17) * b.hm - 14;
        smoke(ctx, fw * 12, cy, b.t, b.lv, 0.6);
      }
    }
    return { roof, top, E, fw, fh, bh };
  }

  /* ======================= ранг/уровень здания ======================= */
  function levelTier(lv) {
    if (lv >= 8) return 4;
    if (lv >= 6) return 3;
    if (lv >= 4) return 2;
    if (lv >= 2) return 1;
    return 0;
  }

  function rankColor(lv) {
    if (lv >= 8) return '#ffcf57';
    if (lv >= 6) return '#b18cff';
    if (lv >= 4) return '#5aa9e6';
    if (lv >= 2) return '#54c96b';
    return '#9aa6bd';
  }

  /* Флажок-вымпел ранга. side = -1 влево, +1 вправо. */
  function rankPennant(ctx, x, y, hgt, col, t, side, elite) {
    ctx.save();
    // мягкая тень под древком
    ell(ctx, x, y + 1, 4.5, 2, 'rgba(20,25,25,0.2)', false);
    if (elite) {
      ctx.save();
      ctx.globalAlpha *= 0.18;
      ell(ctx, x, y - hgt, 13, 13, '#ffe08a', false);
      ctx.globalAlpha *= 0.6;
      ell(ctx, x, y - hgt, 7, 7, '#fff2b8', false);
      ctx.restore();
    }
    line(ctx, x, y, x, y - hgt, OL, 3.4);
    line(ctx, x, y, x, y - hgt, elite ? '#d8b25a' : '#a8753e', 1.8);
    ell(ctx, x, y - hgt - 1, elite ? 3 : 2.4, elite ? 3 : 2.4, elite ? P.goldL : P.gold, P.goldD, 1.2);
    const wv = Math.sin(t * 0.0045 + x * 0.07) * 1.6;
    const w = 15, hh = 9;
    poly(ctx, [
      [x, y - hgt + 2],
      [x + side * w, y - hgt + 4 + wv],
      [x + side * (w - 3), y - hgt + 4 + wv + hh * 0.5],
      [x + side * w, y - hgt + 3 + wv + hh],
      [x, y - hgt + 2 + hh]
    ], col, OL, 1.6);
    if (elite) star(ctx, x + side * 7, y - hgt + 7 + wv * 0.4, 2, 'rgba(255,250,210,0.95)', false);
    ctx.restore();
  }

  /* Общие метки уровня: окантовка площадки + флажки. */
  /* Окантовка площадки — рисуется ПОД зданием, чтобы не резать арт. */
  function drawLevelRing(b) {
    const ctx = b.ctx, tier = b.tier;
    if (b.type === 'wall' || tier < 1) return;

    // окантовка: дерево -> камень -> золото
    let ring, lw;
    if (tier >= 3) { ring = P.gold; lw = 2.8; }
    else if (tier >= 2) { ring = '#e2d7c2'; lw = 2.6; }
    else { ring = '#b07a3c'; lw = 2.2; }
    diamond(ctx, b.w * 0.995, b.h * 0.995, 0, 0, 0.65, false, ring, lw);

    // заклёпки/уголки на окантовке
    if (tier >= 2) {
      const p = isoPts(b.w * 0.995, b.h * 0.995, 0, 0, 0.65);
      for (const k of ['T', 'R', 'B', 'L']) {
        ell(ctx, p[k].x, p[k].y, 2.5, 1.9, tier >= 3 ? P.goldL : '#f2ece0', OL, 1);
      }
    }

    // элитное золотое сияние по контуру
    if (tier >= 4) {
      ctx.save();
      ctx.globalAlpha *= 0.45;
      diamond(ctx, b.w * 1.06, b.h * 1.06, 0, 0, 0.45, false, 'rgba(255,215,110,0.85)', 2.2);
      ctx.restore();
    }
  }

  function drawLevelMarks(b) {
    const ctx = b.ctx, tier = b.tier;
    if (b.type === 'wall' || tier < 1) return;
    const col = rankColor(b.lv);
    const halfW = (b.w + b.h) * 16 - 12;
    const ph = 24 + (b.w + b.h) * 2.2;

    // у этих зданий уже есть свои флаги — не дублируем
    if (b.type === 'arbalest_tower' || b.type === 'citadel' || b.type === 'sky_fortress' ||
        b.type === 'training_yard' || b.type === 'lair') return;

    rankPennant(ctx, -halfW, 8, ph, col, b.t, -1, tier >= 3);
    if (tier >= 3) rankPennant(ctx, halfW, 7, ph * 0.94, col, b.t + 500, 1, true);
    if (tier >= 4) {
      star(ctx, -halfW, 8 - ph - 3, 2.8, 'rgba(255,245,180,0.9)', false);
      star(ctx, halfW, 7 - ph * 0.94 - 3, 2.8, 'rgba(255,245,180,0.9)', false);
    }
  }

  /* ======================= леса при стройке ======================= */
  function drawScaffold(ctx, o) {
    o = o || {};
    const w = Math.max(1, o.w || 3), h = Math.max(1, o.h || 3);
    const progress = clamp(o.progress == null ? 0.5 : o.progress, 0, 1);
    const t = o.time || 0;
    const c = isoPts(w * 0.96, h * 0.96, 0, 0, 0.6);
    const H = 42 + Math.min(w, h) * 9 + progress * 5;
    const ink = OL;
    const wood = '#c58a4a';
    const light = '#e8b273';
    const dark = '#7a4a22';

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // стойки: левая, передняя, правая (заднюю не рисуем — она за зданием)
    const posts = [c.L, c.B, c.R];
    for (const p of posts) {
      ell(ctx, p.x, p.y + 1, 5.2, 2.4, 'rgba(20,25,25,0.17)', false);
      line(ctx, p.x, p.y, p.x, p.y - H, ink, 5.4);
      line(ctx, p.x, p.y, p.x, p.y - H, wood, 3);
      line(ctx, p.x - 1.2, p.y - 3, p.x - 1.2, p.y - H + 2, 'rgba(255,255,255,0.18)', 1);
    }

    // настилы на двух передних гранях
    const levels = [0.36, 0.7];
    if (progress > 0.55) levels.push(0.98);
    for (const f of levels) {
      for (const seg of [[c.L, c.B], [c.B, c.R]]) {
        const a = seg[0], bb = seg[1];
        const ay = a.y - H * f, by = bb.y - H * f;
        line(ctx, a.x, ay, bb.x, by, ink, 4.4);
        line(ctx, a.x, ay, bb.x, by, light, 2.2);
        const n = Math.max(3, Math.round(Math.hypot(bb.x - a.x, bb.y - a.y) / 14));
        for (let i = 1; i < n; i++) {
          const px = a.x + (bb.x - a.x) * i / n;
          const py = ay + (by - ay) * i / n;
          line(ctx, px, py - 2.6, px, py + 2.6, dark, 1.4);
        }
      }
    }

    // верхняя балка перед зданием
    const beamY = -H;
    line(ctx, c.L.x, c.L.y + beamY, c.R.x, c.R.y + beamY, ink, 4.6);
    line(ctx, c.L.x, c.L.y + beamY, c.R.x, c.R.y + beamY, wood, 2.4);

    // диагональные раскосы на передних гранях
    for (const seg of [[c.L, c.B], [c.B, c.R]]) {
      const a = seg[0], bb = seg[1];
      line(ctx, a.x, a.y - H * 0.16, bb.x, bb.y - H * 0.62, ink, 3.2);
      line(ctx, a.x, a.y - H * 0.16, bb.x, bb.y - H * 0.62, dark, 1.6);
    }

    // лестница на правой грани
    const lx1 = c.R.x - 4, ly1 = c.R.y + 24;
    const lx2 = c.R.x - 22, ly2 = c.L.y - H * 0.85;
    line(ctx, lx1, ly1, lx2, ly2, ink, 4.2);
    line(ctx, lx1, ly1, lx2, ly2, light, 2.2);
    line(ctx, lx1 - 10, ly1, lx2 - 10, ly2, ink, 4.2);
    line(ctx, lx1 - 10, ly1, lx2 - 10, ly2, light, 2.2);
    for (let i = 1; i < 7; i++) {
      const f = i / 7;
      const ax = lx1 + (lx2 - lx1) * f, ay = ly1 + (ly2 - ly1) * f;
      line(ctx, ax, ay, ax - 10, ay, dark, 1.8);
    }

    // ведёрко на верёвке (поднимается с прогрессом)
    const bx = c.L.x + 20;
    const anchorY = c.L.y - H * 0.7;
    const rope = 12 + (1 - progress) * 9 + Math.sin(t * 0.0032) * 1.6;
    const by = anchorY + rope;
    line(ctx, bx, anchorY, bx, by - 3, 'rgba(70,45,20,0.9)', 1.5);
    ctx.beginPath();
    ctx.arc(bx, by - 3, 4.5, Math.PI, Math.PI * 2);
    ctx.strokeStyle = '#6b5a44';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    poly(ctx, [[bx - 6, by - 1], [bx + 6, by - 1], [bx + 4.4, by + 7], [bx - 4.4, by + 7]], '#a9b0bd', OL, 1.6);
    line(ctx, bx - 4, by + 2, bx + 4, by + 2, '#e2e7ef', 1.1);
    // капля краски/извести
    ell(ctx, bx + 1, by + 6.5, 3.2, 1.6, 'rgba(255,255,255,0.45)', false);

    // доски у левой стойки
    for (let i = 0; i < 3; i++) {
      const px = c.L.x - 13 + i * 2, py = c.L.y + 12 - i * 3.2;
      line(ctx, px - 10, py, px + 10, py, ink, 4);
      line(ctx, px - 10, py, px + 10, py, i === 1 ? '#d9a05c' : wood, 2.1);
    }

    ctx.restore();
  }

  /* ======================= мелкие препятствия ======================= */
  function drawObstacle(ctx, kind, time) {
    const t = time || 0;
    const k = kind || 'bush';
    const sway = Math.sin(t * 0.003) * 1.4;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ell(ctx, 0, 0, 17, 6.5, 'rgba(25,40,22,0.2)', false);

    if (k === 'bush') {
      ell(ctx, -10, -9, 11, 9, '#5fae4a', OL, 2.4);
      ell(ctx, 9, -8, 10, 8, '#69bb50', OL, 2.4);
      ell(ctx, 0 + sway, -18, 12, 11, '#7cc45c', OL, 2.5);
      ell(ctx, -4 + sway, -21, 5, 4, '#a8e684', false);
      ell(ctx, 5 + sway, -16, 4, 3.5, '#a8e684', false);
      ell(ctx, -7, -14, 2.2, 2.2, '#e5533d', false);
      ell(ctx, 8, -13, 2, 2, '#f6c945', false);
      ell(ctx, 2 + sway, -22, 1.8, 1.8, '#e5533d', false);
    } else if (k === 'flower') {
      const flowers = [[-10, -18, '#ff6b6b'], [0, -26, '#ffd257'], [10, -16, '#7fb7ff']];
      for (let i = 0; i < flowers.length; i++) {
        const fx = flowers[i][0] + sway * (0.4 + i * 0.25);
        const fy = flowers[i][1];
        line(ctx, 0, 0, fx, fy, '#4f8a3a', 2.2);
        ctx.save();
        ctx.translate(fx, fy);
        ctx.rotate((i - 1) * 0.15);
        for (let p = 0; p < 5; p++) {
          const a = p * Math.PI * 2 / 5 - Math.PI / 2;
          ell(ctx, Math.cos(a) * 4.2, Math.sin(a) * 4.2, 3.4, 2.6, flowers[i][2], OL, 1.2);
        }
        ell(ctx, 0, 0, 2.4, 2.4, '#f6c945', OL, 1.1);
        ctx.restore();
      }
      // листики
      ell(ctx, -6, -6, 4.5, 2.2, '#69bb50', OL, 1.2);
      ell(ctx, 7, -4, 4, 2, '#5fae4a', OL, 1.2);
    } else if (k === 'mushroom') {
      // маленький гриб
      rrect(ctx, 8, -10, 7, 10, 3, '#f4e7c9', OL, 1.8);
      ell(ctx, 11.5, -12, 10, 7, '#e5533d', OL, 2.2);
      ell(ctx, 8, -14, 1.8, 1.3, '#fff4e0', false);
      ell(ctx, 14, -11, 1.4, 1, '#fff4e0', false);
      ell(ctx, 12, -8, 1.2, 0.9, '#fff4e0', false);
      // большой гриб
      rrect(ctx, -9, -17, 9, 17, 4, '#f4e7c9', OL, 2);
      ell(ctx, -4.5, -20, 13, 9, '#e5533d', OL, 2.4);
      ell(ctx, -9, -22, 2.4, 1.7, '#fff4e0', false);
      ell(ctx, -1, -19, 1.8, 1.3, '#fff4e0', false);
      ell(ctx, -5, -15, 1.5, 1.1, '#fff4e0', false);
      // травка
      line(ctx, -17, 0, -15, -7, '#4f8a3a', 1.6);
      line(ctx, -14, 0, -12, -5, '#4f8a3a', 1.6);
    } else if (k === 'rock') {
      poly(ctx, [[-18, 0], [-16, -12], [-7, -20], [5, -22], [16, -13], [18, 0], [7, 4], [-6, 4]], '#9aa0a8', OL, 2.4);
      poly(ctx, [[-16, -12], [-7, -20], [5, -22], [3, -10], [-7, -6]], '#b8bec6', false);
      line(ctx, 3, -10, 9, -3, '#7f8692', 1.8);
      line(ctx, -7, -6, -2, 1, '#7f8692', 1.5);
      ell(ctx, -9, -3, 6, 2.5, '#7cc45c', false);
      ell(ctx, 8, -5, 3, 1.6, '#5fae4a', false);
      ell(ctx, -3, -18, 2.2, 1.2, 'rgba(255,255,255,0.5)', false);
    } else {
      // stump
      rrect(ctx, -12, -14, 24, 14, 5, '#a8703a', OL, 2.4);
      poly(ctx, [[-12, -10], [-17, -5], [-13, 0], [-8, -4]], '#8a5a2b', OL, 1.8);
      poly(ctx, [[12, -10], [17, -5], [12, 0], [8, -4]], '#8a5a2b', OL, 1.8);
      ell(ctx, 0, -14, 12, 6, '#e8b273', OL, 2.2);
      ell(ctx, 0, -14, 7, 3.2, false, '#c9874a', 1.5);
      ell(ctx, 0, -14, 3.2, 1.5, false, '#a8703a', 1.3);
      // росток
      line(ctx, 4, -15, 7, -25, '#4f8a3a', 2);
      ell(ctx, 8, -26, 4, 2.4, '#7cc45c', OL, 1.2);
      ell(ctx, 5, -22, 3.6, 2.2, '#69bb50', OL, 1.2);
      ell(ctx, 10, -20, 2.2, 1.2, '#f6c945', false);
    }
    ctx.restore();
  }

  /* ==================== ЖИВОЙ ДЕКОР ОСТРОВА ==================== */
  const D = {
    leafDark: '#3f7a34', leaf: '#54a043', leafL: '#77c45a', leafXL: '#9ad977',
    trunk: '#8a5a33', trunkL: '#b57b49', trunkD: '#5c3a1f',
    stone: '#9aa3ad', stoneL: '#c3cad2', stoneD: '#6d7681',
    moss: '#6fae4f', gold: '#f6c945', goldD: '#c48f1c'
  };

  function decorShadow(ctx, rx, ry, a) {
    ctx.fillStyle = 'rgba(24,44,22,' + (a == null ? 0.20 : a) + ')';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Деревья: 3 вида, лёгкое покачивание от ветра.
  function decorTree(ctx, variant, s, t, phase) {
    const sway = Math.sin(t * 0.0013 + phase) * 0.024 + Math.sin(t * 0.0027 + phase * 1.9) * 0.01;
    ctx.save();
    ctx.scale(s, s);
    decorShadow(ctx, 22, 9, 0.19);
    ctx.rotate(sway);
    if (variant === 1) {
      // хвойное: три яруса
      poly(ctx, [[-4, 0], [-3, -30], [3, -30], [4, 0]], D.trunk, OL, 2);
      const tiers = [[-15, -26, 27], [-12, -48, 22], [-8, -66, 17]];
      for (let i = 0; i < tiers.length; i++) {
        const [w, y, h] = tiers[i];
        poly(ctx, [[-w, y], [0, y - h], [w, y], [0, y + 5]], i ? '#4c8f3c' : D.leafDark, OL, 2.2);
        poly(ctx, [[-w * 0.7, y - 2], [0, y - h * 0.78], [1, y - h * 0.2]], 'rgba(160,220,120,0.35)', false);
      }
    } else if (variant === 2) {
      // пальма: изогнутый ствол и листья
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.quadraticCurveTo(2, -34, 12, -62);
      ctx.lineTo(18, -60);
      ctx.quadraticCurveTo(8, -32, 5, 0);
      ctx.closePath();
      ctx.fillStyle = D.trunk;
      ctx.fill();
      ctx.strokeStyle = OL;
      ctx.lineWidth = 2;
      ctx.stroke();
      const topX = 14, topY = -62;
      const fr = [-2.5, -1.8, -1.1, -0.3, 0.4, 1.1, 1.9];
      for (let i = 0; i < fr.length; i++) {
        const a = fr[i] + Math.sin(t * 0.0015 + phase + i) * 0.04;
        const len = 27 + (i % 3) * 6;
        ctx.beginPath();
        ctx.moveTo(topX, topY);
        ctx.quadraticCurveTo(topX + Math.cos(a) * len * 0.6, topY + Math.sin(a) * len * 0.6 - 8,
          topX + Math.cos(a) * len, topY + Math.sin(a) * len + 4);
        ctx.quadraticCurveTo(topX + Math.cos(a) * len * 0.55, topY + Math.sin(a) * len * 0.5 + 4, topX, topY + 2);
        ctx.closePath();
        ctx.fillStyle = i % 2 ? '#5cb04a' : '#4a963c';
        ctx.fill();
        ctx.strokeStyle = OL;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      ell(ctx, topX - 1, topY + 2, 5, 4, '#c9874a', OL, 1.4);
      ell(ctx, topX + 5, topY + 5, 3.4, 3, '#f6c945', OL, 1.1);
    } else {
      // широколиственное: ствол + 3 кроны
      poly(ctx, [[-5, 0], [-4, -30], [-1, -38], [4, -30], [5, 0]], D.trunk, OL, 2);
      line(ctx, 0, -24, -12, -34, OL, 2);
      line(ctx, 1, -27, 13, -38, OL, 2);
      ell(ctx, -14, -44, 17, 14, D.leafDark, OL, 2.2);
      ell(ctx, 14, -46, 16, 13, D.leaf, OL, 2.2);
      ell(ctx, 0, -58, 21, 17, D.leaf, OL, 2.3);
      ell(ctx, -7, -64, 12, 9, D.leafL, false);
      ell(ctx, 8, -58, 7, 5, D.leafXL, false);
      ell(ctx, -17, -47, 6, 4, 'rgba(190,240,140,0.55)', false);
      // плоды
      ell(ctx, 15, -54, 2.2, 2.2, '#e5533d', false);
      ell(ctx, -3, -68, 2, 2, '#f6c945', false);
    }
    ctx.restore();
  }

  function decorBush(ctx, variant, s, t, phase) {
    const sway = Math.sin(t * 0.0017 + phase) * 0.02;
    ctx.save();
    ctx.scale(s, s);
    decorShadow(ctx, 15, 6, 0.16);
    ctx.rotate(sway);
    ell(ctx, -9, -8, 11, 9, D.leafDark, OL, 2.2);
    ell(ctx, 9, -7, 10, 8, D.leaf, OL, 2.2);
    ell(ctx, 0, -16, 12, 10, D.leafL, OL, 2.3);
    ell(ctx, -4, -20, 5, 3.6, 'rgba(200,245,160,0.65)', false);
    if (variant === 1) {
      ell(ctx, -8, -13, 2.2, 2.2, '#f6c945', false);
      ell(ctx, 7, -11, 2, 2, '#ffffff', false);
      ell(ctx, 2, -22, 1.8, 1.8, '#ff8a8a', false);
    } else if (variant === 2) {
      // ягоды
      ell(ctx, -5, -12, 2, 2, '#8f5bd8', false);
      ell(ctx, 7, -14, 2, 2, '#8f5bd8', false);
      ell(ctx, 1, -9, 1.8, 1.8, '#8f5bd8', false);
    }
    ctx.restore();
  }

  function decorRock(ctx, variant, s) {
    ctx.save();
    ctx.scale(s, s);
    decorShadow(ctx, 16, 6, 0.15);
    if (variant === 1) {
      poly(ctx, [[-15, 0], [-12, -12], [-2, -18], [10, -13], [15, -3], [8, 2]], D.stone, OL, 2.2);
      poly(ctx, [[-12, -12], [-2, -18], [1, -9], [-8, -4]], D.stoneL, false);
      ell(ctx, -5, -4, 6, 2.4, D.moss, false);
      line(ctx, 3, -10, 8, -2, D.stoneD, 1.6);
    } else {
      poly(ctx, [[-17, 0], [-14, -11], [-6, -17], [4, -16], [13, -8], [16, 0], [6, 4], [-6, 4]], '#a8b0b9', OL, 2.3);
      poly(ctx, [[-14, -11], [-6, -17], [4, -16], [2, -7], [-7, -3]], '#c6ccd3', false);
      poly(ctx, [[4, -16], [13, -8], [16, 0], [7, 2], [2, -7]], '#8b949e', false);
      ell(ctx, -8, -8, 5, 2.2, 'rgba(111,174,79,0.55)', false);
      line(ctx, -1, -12, 2, -3, '#717a85', 1.5);
      ell(ctx, 8, 1, 5, 2, 'rgba(111,174,79,0.45)', false);
    }
    ctx.restore();
  }

  function decorRuin(ctx, variant, s) {
    ctx.save();
    ctx.scale(s, s);
    decorShadow(ctx, 22, 8, 0.18);
    // основание
    poly(ctx, [[-20, 0], [-16, -7], [16, -7], [20, 0], [8, 4], [-8, 4]], '#9aa3ad', OL, 2.2);
    if (variant === 1) {
      // статуя: постамент и фигура
      poly(ctx, [[-12, -7], [-9, -20], [9, -20], [12, -7]], '#b6bdc5', OL, 2);
      poly(ctx, [[-9, -20], [9, -20], [7, -23], [-7, -23]], '#d3d8de', false);
      ell(ctx, 0, -30, 6, 7, '#c9ced6', OL, 2);
      poly(ctx, [[-6, -28], [6, -28], [5, -22], [-5, -22]], '#b0b7bf', OL, 1.8);
      ell(ctx, 0, -42, 7, 7, D.gold, OL, 2);
      ell(ctx, -2, -44, 2.4, 2, 'rgba(255,255,255,0.75)', false);
      line(ctx, -3, -36, -3, -31, '#8a9199', 1.6);
      line(ctx, 3, -36, 3, -31, '#8a9199', 1.6);
      ell(ctx, 10, -1, 5, 2, D.moss, false);
    } else {
      // руина: сломанная колонна + блок
      poly(ctx, [[-12, -7], [-10, -40], [-4, -42], [-2, -7]], '#c1c7ce', OL, 2);
      poly(ctx, [[-12, -7], [-10, -40], [-7, -41], [-8, -7]], '#8f98a2', false);
      line(ctx, -10, -24, -3, -22, '#8a929c', 1.5);
      line(ctx, -9, -32, -4, -30, '#8a929c', 1.5);
      poly(ctx, [[-20, -1], [-14, -13], [-1, -13], [4, -1], [-6, 2]], '#aeb5bd', OL, 2);
      poly(ctx, [[-14, -13], [-1, -13], [0, -9], [-12, -9]], '#cdd2d8', false);
      ell(ctx, -18, -2, 5, 2, D.moss, false);
      ell(ctx, 1, -1, 4, 1.8, D.moss, false);
      // трава у основания
      line(ctx, 13, 0, 15, -8, D.leafL, 1.6);
      line(ctx, 17, 0, 18, -6, D.leaf, 1.6);
    }
    ctx.restore();
  }

  function decorFlowers(ctx, variant, s, t, phase) {
    const sway = Math.sin(t * 0.002 + phase) * 0.035;
    const cols = variant === 1 ? ['#ffd257', '#ffe89a', '#ffb84d']
      : variant === 2 ? ['#b78cff', '#ff9ec7', '#ffffff']
        : ['#ff6b6b', '#ffffff', '#ffd257'];
    ctx.save();
    ctx.scale(s, s);
    ctx.rotate(sway);
    for (let i = 0; i < 6; i++) {
      const a = rnd(phase * 11 + i * 3.7) * Math.PI * 2;
      const d = 4 + rnd(phase * 7 + i) * 13;
      const x = Math.cos(a) * d, y = Math.sin(a) * d * 0.55;
      const h = 10 + rnd(phase * 5 + i * 2.3) * 10;
      line(ctx, x, y, x, y - h, '#4f8a3a', 1.5);
      const c = cols[i % cols.length];
      for (let p = 0; p < 5; p++) {
        const pa = p * Math.PI * 2 / 5 - Math.PI / 2;
        ell(ctx, x + Math.cos(pa) * 3, y - h + Math.sin(pa) * 3, 2.3, 1.8, c, OL, 0.9);
      }
      ell(ctx, x, y - h, 1.6, 1.6, '#f6c945', false);
    }
    ell(ctx, -3, -2, 5, 2, D.leafL, false);
    ell(ctx, 4, -3, 4, 1.8, D.leaf, false);
    ctx.restore();
  }

  function decorGrassTuft(ctx, s, t, phase) {
    ctx.save();
    ctx.scale(s, s);
    ctx.strokeStyle = D.leafDark;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const a = (i - 3) * 0.22 + Math.sin(t * 0.002 + phase + i) * 0.1;
      const h = 8 + rnd(phase + i * 2.1) * 9;
      ctx.beginPath();
      ctx.moveTo((i - 3) * 2, 0);
      ctx.quadraticCurveTo(Math.sin(a) * h * 0.3, -h * 0.6, Math.sin(a) * h, -h);
      ctx.stroke();
    }
    ctx.restore();
  }

  Art.drawDecor = function (ctx, o) {
    if (!ctx || !o) return;
    const t = o.t || 0;
    const s = o.s == null ? 1 : o.s;
    const phase = o.phase == null ? (o.seed || 1) * 0.37 : o.phase;
    const variant = (o.variant || 0) % 3;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    switch (o.kind) {
      case 'tree': decorTree(ctx, variant, s, t, phase); break;
      case 'bush': decorBush(ctx, variant, s, t, phase); break;
      case 'rock': decorRock(ctx, (o.variant || 0) % 2, s); break;
      case 'ruin': decorRuin(ctx, (o.variant || 0) % 2, s); break;
      case 'flowers': decorFlowers(ctx, variant, s, t, phase); break;
      default: decorGrassTuft(ctx, s, t, phase);
    }
    ctx.restore();
  };

  /* ==================== ПРОПСЫ У ЗДАНИЙ ==================== */
  function propBarrel(ctx, s, seed) {
    ctx.save();
    ctx.scale(s, s);
    decorShadow(ctx, 11, 4.5, 0.18);
    rrect(ctx, -8, -20, 16, 20, 4, '#b97b43', OL, 2);
    ell(ctx, 0, -20, 8, 3.4, '#d9a05c', OL, 1.6);
    line(ctx, -8, -15, 8, -15, '#6b4a2e', 2.2);
    line(ctx, -8.4, -8, 8.4, -8, '#6b4a2e', 2.2);
    line(ctx, -6, -18, -6, -2, 'rgba(255,220,160,0.35)', 1.4);
    if (seed % 2 === 0) {
      rrect(ctx, 4, -28, 10, 12, 3, '#c98a4f', OL, 1.8);
      ell(ctx, 9, -28, 5, 2.2, '#e6b273', OL, 1.3);
    }
    ctx.restore();
  }

  function propCrate(ctx, s, seed) {
    ctx.save();
    ctx.scale(s, s);
    decorShadow(ctx, 11, 4.5, 0.18);
    poly(ctx, [[-8, -17], [2, -21], [10, -16], [0, -12]], '#d9a05c', OL, 1.8);
    poly(ctx, [[-8, -17], [0, -12], [0, 1], [-8, -4]], '#b97b43', OL, 2);
    poly(ctx, [[0, -12], [10, -16], [10, -3], [0, 1]], '#a86c39', OL, 2);
    line(ctx, -8, -6, 0, -1, 'rgba(70,40,15,0.5)', 1.4);
    line(ctx, 2, 0, 9, -4, 'rgba(70,40,15,0.5)', 1.4);
    if (seed % 3 === 0) {
      ell(ctx, 12, -2, 4, 2.4, '#d9a05c', OL, 1.4);
      ell(ctx, 15, -4, 3, 1.8, '#c98a4f', OL, 1.2);
    }
    ctx.restore();
  }

  function propTorch(ctx, s, t, seed) {
    ctx.save();
    ctx.scale(s, s);
    decorShadow(ctx, 6, 2.5, 0.2);
    line(ctx, 0, 0, 0, -26, '#6b4a2e', 3.4);
    line(ctx, 0, 0, 0, -26, '#a8703a', 1.8);
    poly(ctx, [[-5, -26], [5, -26], [3.4, -31], [-3.4, -31]], '#5d5448', OL, 1.6);
    glow(ctx, 0, -36, 16, 'rgba(255,190,90,0.32)');
    flame(ctx, 0, -30, 12 + Math.sin(t * 0.008 + seed) * 1.6, t, seed);
    ctx.restore();
  }

  function propFlag(ctx, s, t, seed) {
    ctx.save();
    ctx.scale(s, s);
    decorShadow(ctx, 5, 2, 0.18);
    flag(ctx, 0, 0, t + seed * 900, seed % 2 ? '#e5533d' : '#5b8fe8', 30, 1);
    ctx.restore();
  }

  function propSacks(ctx, s, seed) {
    ctx.save();
    ctx.scale(s, s);
    decorShadow(ctx, 12, 4.5, 0.18);
    ell(ctx, -6, -7, 8, 7.5, '#e2c186', OL, 2);
    ell(ctx, 6, -6, 7, 6.5, '#d4b276', OL, 2);
    ell(ctx, 0, -15, 7.5, 7, '#ecd29c', OL, 2);
    ell(ctx, -5, -8, 4, 3, 'rgba(255,240,200,0.5)', false);
    line(ctx, -10, -13, -6, -14, '#8a6a3a', 1.4);
    line(ctx, 2, -22, 4, -20, '#8a6a3a', 1.4);
    ell(ctx, 10, -1.5, 3, 1.6, '#f6c945', false);
    ell(ctx, 12, -2, 2.4, 1.3, '#f6c945', false);
    ctx.restore();
  }

  function propPlatform(ctx, s, seed) {
    ctx.save();
    ctx.scale(s, s);
    decorShadow(ctx, 20, 7, 0.18);
    diamond(ctx, 1.2, 1.2, 0, 0, 0, '#b98a55', OL, 2);
    diamond(ctx, 1.05, 1.05, 0, 0, 3, '#d9a05c', false);
    for (let i = -1; i <= 1; i++) line(ctx, i * 9, -4, i * 9, 4, 'rgba(90,55,25,0.4)', 1.2);
    if (seed % 2 === 0) {
      rrect(ctx, -12, -20, 12, 12, 2, '#c98a4f', OL, 1.6);
      ell(ctx, -6, -20, 6, 2, '#e6b273', OL, 1.2);
    } else {
      ell(ctx, 0, -6, 7, 6, '#d4b276', OL, 1.8);
    }
    ctx.restore();
  }

  Art.drawProp = function (ctx, o) {
    if (!ctx || !o) return;
    const s = o.s == null ? 1 : o.s;
    const t = o.t || 0;
    const seed = o.seed || 0;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    switch (o.kind) {
      case 'crate': propCrate(ctx, s, seed); break;
      case 'torch': propTorch(ctx, s, t, seed); break;
      case 'flag': propFlag(ctx, s, t, seed); break;
      case 'sacks': propSacks(ctx, s, seed); break;
      case 'platform': propPlatform(ctx, s, seed); break;
      default: propBarrel(ctx, s, seed);
    }
    ctx.restore();
  };

  /* ==================== ПТИЦЫ И БАБОЧКИ ==================== */
  Art.drawBird = function (ctx, x, y, s, flap) {
    const f = Math.sin(flap);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.strokeStyle = 'rgba(48,56,66,0.85)';
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-10, -f * 3);
    ctx.quadraticCurveTo(-5, -4 - f * 4, 0, 0);
    ctx.quadraticCurveTo(5, -4 - f * 4, 10, -f * 3);
    ctx.stroke();
    ctx.restore();
  };

  Art.drawButterfly = function (ctx, x, y, s, t, seed, color) {
    const flap = Math.abs(Math.sin(t * 0.009 + seed));
    const bob = Math.sin(t * 0.003 + seed) * 2;
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.scale(s, s);
    ctx.fillStyle = color || '#ffd257';
    ctx.strokeStyle = 'rgba(60,45,25,0.8)';
    ctx.lineWidth = 0.9;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(dir * 3.4 * (0.4 + flap * 0.6), -2, 3.6 * (0.4 + flap * 0.6), 2.8, dir * 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  };

  /* ============================ ЗДАНИЯ ============================ */
  const B = {};

  B.citadel = function (b) {
    const ctx = b.ctx, E = 7;
    groundPad(b);
    const fw = Math.min(b.w * 0.68, 3.05), fh = Math.min(b.h * 0.68, 3.05);
    const bh = 40 * b.hm;
    // каменный цоколь
    prism(ctx, 0, 0, fw + 0.1, fh + 0.1, 11, { top: P.stoneM, left: P.stoneD, right: P.stoneM, edge: 'rgba(255,255,255,0.16)' }, E);
    const body = prism(ctx, 0, 0, fw, fh, bh, { top: P.plasterL, left: P.plasterD, right: P.plaster, edge: 'rgba(255,255,255,0.2)' }, E + 11);
    quadLines(ctx, body.b.L, body.b.B, body.t.B, body.t.L, 4, 'rgba(120,90,50,0.10)');
    quadLines(ctx, body.b.B, body.b.R, body.t.R, body.t.B, 4, 'rgba(120,90,50,0.12)');
    // окна и дверь
    const bB = body.b.B, bR = body.b.R, bL = body.b.L;
    const dr = edgeDir(bB, bR);
    doorIso(ctx, lerp(bB.x, bR.x, 0.15), lerp(bB.y, bR.y, 0.15), dr.x, dr.y, 20, 27, '#8a5a2b');
    const dl = edgeDir(bB, bL);
    windowIso(ctx, lerp(bB.x, bL.x, 0.22), lerp(bB.y, bL.y, 0.22), dl.x, dl.y, 15, 14, '#a7e0ff');
    windowIso(ctx, lerp(bB.x, bL.x, 0.58), lerp(bB.y, bL.y, 0.58), dl.x, dl.y, 13, 12, '#a7e0ff');
    windowIso(ctx, lerp(bB.x, bR.x, 0.72), lerp(bB.y, bR.y, 0.72), dr.x, dr.y, 13, 16, '#a7e0ff');
    // золотая крыша
    const roof = hipRoof(ctx, 0, 0, fw, fh, E + 11 + bh, 24 * b.hm, {
      edge: P.goldD, left: '#e0a92a', right: P.gold, trim: P.goldL
    }, 0.34);
    // башня
    const tw = 1.18, th = 1.18;
    const towerH = 32 * b.hm;
    const towerBase = E + 11 + bh + 12 * b.hm;
    const tower = prism(ctx, 0, 0, tw, th, towerH, { top: P.plasterL, left: P.plasterD, right: P.plaster }, towerBase);
    // часы на башне
    const tB = tower.b.B, tR = tower.b.R;
    const tDr = edgeDir(tB, tR);
    const cx0 = lerp(tB.x, tR.x, 0.2), cy0 = lerp(tB.y, tR.y, 0.2) - 14;
    if (b.lv >= 4) {
      ell(ctx, cx0, cy0, 8, 8, '#fff4cf', OL, 2);
      line(ctx, cx0, cy0, cx0 + 4, cy0 - 4, '#4a3a30', 2);
      line(ctx, cx0, cy0, cx0, cy0 - 5, '#4a3a30', 2.4);
    } else {
      windowIso(ctx, lerp(tB.x, tR.x, 0.15), lerp(tB.y, tR.y, 0.15), tDr.x, tDr.y, 10, 12, '#a7e0ff');
    }
    // крыша башни
    const tr = hipRoof(ctx, 0, 0, tw, th, towerBase + towerH, 17 * b.hm, {
      edge: P.goldD, left: '#e0a92a', right: P.gold, trim: P.goldL
    }, 0.26);
    // флаг
    const topY = towerBase + towerH + 17 * b.hm;
    flag(ctx, 0, -topY + 2, b.t, b.lv >= 7 ? P.roof : '#e5533d', 30, 1);
    // золотые шарики на крыше
    if (b.lv >= 6) {
      ell(ctx, tr.x - 32, tr.y + 26, 5, 5, P.goldL, P.goldD, 1.6);
      ell(ctx, tr.x + 32, tr.y + 26, 5, 5, P.goldL, P.goldD, 1.6);
    }
    // флажки/знамёна по бокам
    if (b.lv >= 2) {
      const sx = (fw + fh) * 13, sy = 6;
      const fc = rankColor(b.lv);
      flag(ctx, -sx, sy, b.t + 700, fc, 26, -1);
      flag(ctx, sx, sy, b.t + 1400, fc, 26, 1);
    }
    if (b.lv >= 8) {
      // боковые башенки
      for (const s of [-1, 1]) {
        const px = s * fw * 15, py = -E - 11 - bh * 0.35;
        prism(ctx, px, py, 0.55, 0.55, 20, { top: P.stoneM, left: P.stoneD, right: P.stoneM }, E + 11);
        coneRoof(ctx, px, py, E + 31, 17, 13, { edge: P.goldD, right: P.gold, left: P.goldD });
      }
    }
    b.topY = -(topY + 40);
  };

  B.wall = function (b) {
    const ctx = b.ctx;
    // Стена всегда 1×1 — независимо от ошибочных w/h от вызывающей стороны.
    const fw = 1, fh = 1;
    const lv = b.lv;
    const step = lv <= 2 ? 0 : lv <= 4 ? 1 : lv <= 6 ? 2 : lv <= 8 ? 3 : 4;
    const wallH = [46, 48, 50, 52, 54][step];
    const E = 1;
    const wood = step === 0;
    const bodyH = wood ? 18 : wallH - 8;

    const tones = wood
      ? { top: '#d9a05c', left: '#8a5a2b', right: '#b07a3c' }
      : step === 1
        ? { top: '#e4e7f0', left: '#868ea4', right: '#adb4c6' }
        : step === 2
          ? { top: '#c9c3d8', left: '#7f7a92', right: '#a8a2bb' }
          : step === 3
            ? { top: '#f2ead0', left: '#b3a37e', right: '#d8cba8' }
            : { top: '#f7f3e2', left: '#c9b98e', right: '#e8dfc0' };

    const base = prism(ctx, 0, 0, fw, fh, bodyH, tones, E);
    if (wood) {
      // низкий сруб-основа, сверху — частокол
      for (const seg of [[base.b.L, base.t.L, base.b.B, base.t.B], [base.b.B, base.t.B, base.b.R, base.t.R]]) {
        for (let i = 1; i < 3; i++) {
          const f = i / 3;
          const a = lp(seg[0], seg[2], f);
          const c = lp(seg[1], seg[3], f);
          line(ctx, a.x, a.y, c.x, c.y, 'rgba(65,38,14,0.24)', 1.3);
        }
      }
    } else {
      quadLines(ctx, base.b.L, base.b.B, base.t.B, base.t.L, 5, 'rgba(30,25,40,0.12)');
      quadLines(ctx, base.b.B, base.b.R, base.t.R, base.t.B, 5, 'rgba(30,25,40,0.14)');
      if (step === 1) {
        wallBand(0.52, '#e2d7c2', 2.2);
        if (lv >= 4) wallBand(0.8, '#efe8d8', 1.6);
      } else if (step === 2) {
        wallBand(0.38, '#8e97a8', 2.6);
        wallBand(0.72, '#aab2c4', 1.8);
      } else if (step >= 3) {
        wallBand(0.5, P.goldD, 2.8);
        wallBand(0.56, P.gold, 1.8);
        wallBand(0.84, P.goldD, 2);
      }
    }

    function wallBand(f, col, lw) {
      const lf = lp(base.b.L, base.t.L, f);
      const bf = lp(base.b.B, base.t.B, f);
      const rf = lp(base.b.R, base.t.R, f);
      line(ctx, lf.x, lf.y, bf.x, bf.y, OL, lw + 1.2);
      line(ctx, bf.x, bf.y, rf.x, rf.y, OL, lw + 1.2);
      line(ctx, lf.x, lf.y, bf.x, bf.y, col, lw);
      line(ctx, bf.x, bf.y, rf.x, rf.y, col, lw);
    }

    const spots = [[-0.19, -0.19], [0.19, 0.19], [0.19, -0.19], [-0.19, 0.19]];
    if (wood) {
      // частокол: ряд высоких брёвен с острыми верхушками
      const postXs = [-24, -12, 0, 12, 24];
      for (let i = 0; i < postXs.length; i++) {
        const px = postXs[i];
        const py = i === 0 || i === 4 ? 3 : (i === 1 || i === 3 ? 6 : 8);
        const hgt = 44 + (i % 2) * 2;
        rrect(ctx, px - 3.6, py - hgt, 7.2, hgt, 3.2, i % 2 ? '#c9874a' : '#b07a3c', OL, 2.2);
        line(ctx, px - 1, py - hgt + 4, px - 1, py - 5, 'rgba(255,240,200,0.22)', 1.2);
        poly(ctx, [[px - 4.2, py - hgt + 1], [px, py - hgt - 6], [px + 4.2, py - hgt + 1]], '#e8b273', OL, 1.6);
      }
      // верёвочная обвязка (на 2 уровне — заметнее)
      const ropeY = -24;
      ctx.save();
      ctx.strokeStyle = lv >= 2 ? '#e8d5a8' : 'rgba(90,60,30,0.55)';
      ctx.lineWidth = lv >= 2 ? 2.4 : 1.8;
      ctx.beginPath();
      ctx.moveTo(-26, ropeY + 1);
      ctx.quadraticCurveTo(0, ropeY + 6, 26, ropeY + 1);
      ctx.stroke();
      if (lv >= 2) {
        ctx.strokeStyle = 'rgba(90,60,30,0.7)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-26, ropeY + 3);
        ctx.quadraticCurveTo(0, ropeY + 8, 26, ropeY + 3);
        ctx.stroke();
      }
      ctx.restore();
    } else if (step === 1) {
      // 3–4: ровный каменный блок со светлой крышкой
      diamond(ctx, 0.9, 0.9, 0, 0, E + bodyH + 0.7, '#f2eee2', OL, 1.6);
    } else {
      const merlonCols = step >= 3
        ? { top: P.goldL, left: P.goldD, right: P.gold }
        : step === 2
          ? { top: '#e8e3f2', left: '#a9a3b8', right: '#c8c2d8' }
          : tones;
      for (const s of spots) {
        const sx = (s[0] - s[1]) * TW / 2;
        const sy = (s[0] + s[1]) * TH / 2;
        prism(ctx, sx, sy, 0.2, 0.2, 8, merlonCols, E + bodyH);
      }
    }

    // заклёпки на передней грани
    if (step >= 2) {
      const rivetTop = step >= 3 ? P.goldL : '#e8e3f2';
      const rivetEdge = step >= 3 ? P.goldD : '#8f9bb0';
      ell(ctx, -10, -(E + bodyH * 0.7), 1.8, 1.8, rivetTop, rivetEdge, 0.8);
      ell(ctx, 10, -(E + bodyH * 0.7), 1.8, 1.8, rivetTop, rivetEdge, 0.8);
    }

    // флажок на заднем левом углу (7+)
    if (step >= 3) {
      const flagY = -(E + bodyH) - (TH / 2) * (1 - 24 / (TW / 2));
      flag(ctx, -24, flagY, b.t, rankColor(lv), 16, 1);
    }

    // элитный кристалл в центре (9–10)
    if (step >= 4) {
      const topY = -(E + bodyH);
      const bob = Math.sin(b.t * 0.0025) * 1.2;
      ell(ctx, 0, topY - 2, 7, 3.2, P.goldD, OL, 1.4);
      if (lv >= 9) {
        ctx.save();
        ctx.globalAlpha *= 0.22;
        ell(ctx, 0, topY - 11 + bob, 10, 10, '#ffe08a', false);
        ctx.restore();
      }
      poly(ctx, [[0, topY - 22 + bob], [5, topY - 13 + bob], [0, topY - 5 + bob], [-5, topY - 13 + bob]], lv >= 10 ? '#8fe6ff' : P.gold, OL, 1.4);
      poly(ctx, [[0, topY - 22 + bob], [0, topY - 5 + bob], [-5, topY - 13 + bob]], lv >= 10 ? '#d8fbff' : P.goldL, false);
    }

    b.topY = -(wallH + 22) - (fw + fh) * TH / 4;
  };

  /* Единый силуэт на всех уровнях: плита → лафет на двух колёсах → чугунный ствол.
     Меняются только материалы (дерево → сталь → золото → элита) и мелкие детали. */
  B.yadrostrel = function (b) {
    const ctx = b.ctx, E = 7, G = -6;
    groundPad(b);
    const cs = Math.min(1, 0.6 + (b.w + b.h) * 0.065);
    const tier = b.tier;
    const wooden = tier <= 1;
    const gold = tier >= 3;
    const elite = tier >= 4;

    // палитра: 2–3 основных цвета на ступень
    const iron = ['#5a6274', '#5a6274', '#566076', '#495470', '#38435e'][tier];
    const ironL = ['#7d8698', '#7d8698', '#8e97a8', '#9aa9c9', '#7484ab'][tier];
    const ironD = ['#3b4352', '#3b4352', '#38404f', '#313a50', '#242c40'][tier];
    const band = wooden ? '#a8703a' : gold ? P.gold : '#9aa6bd';
    const bandD = wooden ? '#6b4522' : gold ? P.goldD : '#6d7889';
    const wood = tier >= 3 ? '#b5834a' : '#a8703a';

    ctx.save();
    ctx.scale(cs, cs);

    // тень под колёсами и хоботом лафета
    ell(ctx, -22, G + 3, 21, 6.5, 'rgba(25,30,25,0.18)', false);
    ell(ctx, 22, G + 3, 21, 6.5, 'rgba(25,30,25,0.18)', false);

    function wheel(x, y, r) {
      ell(ctx, x, y + 2, r + 1.5, r * 0.55, 'rgba(25,28,25,0.16)', false);
      ell(ctx, x, y, r, r, woodD2(), OL, 2.6);
      ell(ctx, x, y, r - 4, r - 4, wooden ? '#b07a3c' : wood, OL, 1.8);
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3 + 0.26;
        line(ctx, x, y, x + Math.cos(a) * (r - 6), y + Math.sin(a) * (r - 6), wooden ? '#6b4522' : ironD, 2.4);
      }
      ell(ctx, x, y, r * 0.31, r * 0.31, gold ? P.gold : ironL, OL, 1.6);
      ell(ctx, x - 1.3, y - 1.5, 1.5, 1.2, 'rgba(255,255,255,0.65)', false);
      if (!wooden) ell(ctx, x, y, r - 1.4, r - 1.4, false, ironL, 1.8);
      if (gold) {
        for (let i = 0; i < 5; i++) {
          const a = i * Math.PI * 2 / 5;
          ell(ctx, x + Math.cos(a) * (r * 0.27), y + Math.sin(a) * (r * 0.27), 1.3, 1.3, P.goldL, false);
        }
      }
    }
    function woodD2() { return wooden ? '#6b4522' : bandD; }

    // хобот лафета уходит назад-влево, как у низких пушек
    capsule(ctx, -50, G + 4, -8, G - 22, 12, wood, OL, 2.6);
    capsule(ctx, -46, G + 1, -12, G - 20, 4, 'rgba(255,255,255,0.16)', false);
    rrect(ctx, -56, G - 1, 11, 12, 3, iron, OL, 2);
    ell(ctx, -51, G + 5, 4, 3, gold ? P.gold : ironL, OL, 1.4);

    wheel(-24, G - 15, 15);

    // станина-люлька под стволом
    poly(ctx, [
      [-18, G - 10], [-12, G - 33], [10, G - 38], [32, G - 32],
      [36, G - 18], [30, G - 6], [-10, G - 4]
    ], wood, OL, 2.6);
    rrect(ctx, -8, G - 36, 40, 14, 5, wooden ? '#9a6632' : iron, OL, 2.4);
    rrect(ctx, -4, G - 33, 32, 5, 2, 'rgba(255,255,255,0.18)', false);
    // цапфы
    ell(ctx, 8, G - 24, 6.5, 6.5, ironL, OL, 1.8);
    ell(ctx, 8, G - 24, 2.4, 2.4, gold ? P.gold : ironD, false);
    if (tier >= 2) {
      // железные накладки на станине
      rrect(ctx, 20, G - 32, 6, 24, 2, band, OL, 1.4);
      rrect(ctx, -14, G - 20, 5, 14, 1.6, band, OL, 1.2);
    }
    if (tier >= 2) {
      for (let i = 0; i < 4; i++) ell(ctx, -4 + i * 9, G - 12, 1.4, 1.4, ironL, false);
    }

    wheel(22, G - 15, 16);

    // ствол: один и тот же силуэт, меняется металл
    ctx.save();
    ctx.translate(6, G - 38);
    ctx.rotate(-0.30);
    // тень ствола на станине
    ell(ctx, 6, 12, 34, 5, 'rgba(20,24,20,0.16)', false);
    // тело
    poly(ctx, [[-36, -13], [24, -11], [30, -9], [30, 9], [24, 11], [-36, 13]], iron, OL, 2.8);
    ell(ctx, -36, 0, 7.5, 13, iron, OL, 2.6);
    // верхний блик и низ
    rrect(ctx, -33, -10, 58, 5, 2.4, 'rgba(255,255,255,0.22)', false);
    rrect(ctx, -30, 6, 52, 4, 2, 'rgba(0,0,0,0.14)', false);
    // дуло
    rrect(ctx, 28, -12.5, 14, 25, 5, ironD, OL, 2.4);
    ell(ctx, 41, 0, 3.6, 9.5, '#12161d', OL, 1.8);
    ell(ctx, 40.4, -3, 2.2, 3.4, '#2a323e', false);
    // казённик
    ell(ctx, -42, 0, 5, 9, ironD, OL, 2);
    ell(ctx, -47, 0, 3.2, 5, band, OL, 1.6);
    // обручи
    for (const bx of [-20, 2]) {
      rrect(ctx, bx, -14, 5.5, 28, 1.8, band, OL, 1.3);
    }
    // заклёпки по обручам
    for (const bx of [-20, 2]) {
      for (let i = 0; i < 3; i++) ell(ctx, bx + 2.7, -8 + i * 8, 1.1, 1.1, gold ? P.goldL : ironL, false);
    }
    // запальное отверстие
    line(ctx, -26, -13, -26, -18, ironD, 2.2);
    ell(ctx, -26, -19, 2, 1.5, '#1a1e26', false);
    if (gold) {
      rrect(ctx, 30, -13, 5, 26, 2, P.gold, OL, 1.3);
      rrect(ctx, -15, -13.5, 4, 27, 1.5, P.gold, OL, 1.1);
    }
    if (elite) {
      // рунная полоса и кристалл на казённике
      rrect(ctx, -8, -14.5, 4, 29, 1.6, '#8fe6ff', OL, 1.1);
      glow(ctx, -8, 0, 16, 'rgba(120,230,255,0.35)');
      poly(ctx, [[-44, -10], [-38, -18], [-32, -10], [-38, -2]], '#bff3ff', OL, 1.4);
      star(ctx, -38, -10, 2.2, '#ffffff', false);
    }
    ctx.restore();

    // ядра в лотке: 5 ступеней заполнения
    const st = b.fillStep;
    const bx = -32, by = G + 8;
    rrect(ctx, bx - 14, by - 5, 30, 12, 3, wooden ? '#7a4a24' : ironD, OL, 2);
    rrect(ctx, bx - 11, by - 4, 24, 4, 1.4, wooden ? '#a8703a' : ironL, false);
    const layout = [
      [],
      [[-8, -8]],
      [[-9, -8], [0, -8], [-5, -15]],
      [[-9, -8], [0, -8], [-5, -15], [6, -8], [1, -15]],
      [[-10, -8], [-1, -8], [8, -8], [-6, -15], [3, -15], [-2, -22]]
    ][st];
    for (let i = 0; i < layout.length; i++) {
      const px = bx + layout[i][0], py = by + layout[i][1];
      ell(ctx, px, py + 1, 4.8, 2, 'rgba(20,24,20,0.18)', false);
      ell(ctx, px, py, 4.7, 4.7, '#2b3340', OL, 1.5);
      ell(ctx, px - 1.4, py - 1.5, 1.6, 1.3, 'rgba(255,255,255,0.5)', false);
      if (st >= 4) ell(ctx, px + 2, py + 1.5, 1, 0.9, 'rgba(140,200,255,0.6)', false);
    }
    if (elite) {
      // знак элиты на станине
      ell(ctx, -2, G - 14, 5, 5, P.gold, OL, 1.4);
      star(ctx, -2, G - 14, 2.6, P.goldL, false);
    }
    ctx.restore();
    b.topY = -74;
  };

  /* Стационарный арбалет на площадке башни. */
  function towerBolt(ctx, x, y, len, head, fletch) {
    line(ctx, x, y, x + len, y, '#7a4a24', 3.4);
    line(ctx, x, y, x + len, y, '#c9a06a', 2);
    poly(ctx, [[x + len + 7, y], [x + len - 1, y - 4.4], [x + len - 1, y + 4.4]], head || '#dfe7f5', OL, 1.3);
    poly(ctx, [[x, y], [x + 5, y - 3], [x + 5, y + 3]], fletch || '#e5533d', OL, 1.1);
  }

  function towerLimbs(ctx, x, span, col, lw, tips) {
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x - 4, 0);
      ctx.quadraticCurveTo(x + 23, s * span * 0.32, x + 12, s * span);
      ctx.strokeStyle = OL;
      ctx.lineWidth = lw + 3;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.stroke();
      poly(ctx, [[x + 12, s * span], [x + 20, s * (span + 4)], [x + 21, s * (span - 2)]], col, OL, 1.5);
      if (tips) ell(ctx, x + 16, s * (span + 1), 2.3, 2.3, P.goldL, P.goldD, 1);
    }
  }

  function drawTowerCrossbow(ctx, platE, b) {
    const tier = b.tier, t = b.t;
    const col = rankColor(b.lv);
    const gold = tier >= 3;
    const steel = tier >= 2 ? '#dfe7f5' : '#c2cbd9';
    const sc = 0.92 + tier * 0.025;
    const aim = Math.sin(t * 0.00055) * 0.05 - 0.02;

    // флаги на площадке — за арбалетом
    if (tier >= 1) rankPennant(ctx, -41, -platE + 2, 29 + tier * 2, col, t, -1, gold);
    if (tier >= 3) rankPennant(ctx, 41, -platE + 2, 26, col, t + 300, 1, true);

    // поворотная тумба
    ell(ctx, 0, -platE + 1, 18, 7, '#5b6577', OL, 2);
    rrect(ctx, -9, -platE - 19, 18, 20, 4, '#7d8698', OL, 2.2);
    rrect(ctx, -6, -platE - 16, 12, 7, 2, '#b9c3d4', false);
    if (tier >= 2) rrect(ctx, -10, -platE - 13, 20, 4, 1.5, P.gold, OL, 1.2);
    ell(ctx, 0, -platE - 22, 10, 4, '#c9d3e6', OL, 1.8);

    ctx.save();
    ctx.translate(0, -platE - 27);
    ctx.rotate(aim);
    ctx.scale(sc, sc);

    // вторая пара дуг (уровни 6+)
    if (tier >= 3) towerLimbs(ctx, 10, 27, gold ? '#e8c46a' : '#93a0b5', 4.6, false);

    // дуги
    towerLimbs(ctx, 20, 34, steel, 6.4, tier >= 3);

    // ложе
    rrect(ctx, -34, -5, 68, 10, 4, '#b07a3c', OL, 2.4);
    rrect(ctx, -36, -7, 7, 14, 2, '#5b6577', OL, 1.6);
    rrect(ctx, 29, -7, 9, 14, 2, '#8e97a8', OL, 1.7);
    line(ctx, -26, -1.2, 27, -1.2, '#7a4a22', 1.4);
    if (tier >= 3) {
      rrect(ctx, -20, -7.5, 5, 15, 1.4, P.gold, OL, 1.1);
      rrect(ctx, 7, -7.5, 5, 15, 1.4, P.gold, OL, 1.1);
      ell(ctx, -29, 4, 4.2, 4.2, P.gold, OL, 1.3);
      line(ctx, -29, 4, -24, 7, P.goldD, 1.3);
    } else {
      ell(ctx, -29, 4, 3, 3, '#8e97a8', OL, 1.1);
    }

    // тетива
    const nut = -9;
    ctx.beginPath();
    ctx.moveTo(32, -34);
    ctx.lineTo(nut, 0);
    ctx.lineTo(32, 34);
    ctx.strokeStyle = OL;
    ctx.lineWidth = 3.4;
    ctx.stroke();
    ctx.strokeStyle = '#f2eee2';
    ctx.lineWidth = 1.7;
    ctx.stroke();
    ell(ctx, nut, 0, 3.2, 3.2, '#5b6577', OL, 1.3);

    // болт
    line(ctx, nut + 2, -1.8, 37, -1.8, '#c9a06a', 3);
    poly(ctx, [[46, -1.8], [37, -6.4], [37, 2.8]], '#eef3ff', OL, 1.4);
    poly(ctx, [[nut + 2, -1.8], [nut + 9, -4.8], [nut + 9, 1.2]], '#e5533d', false);
    if (tier >= 3) {
      // второй болт в боковом лотке
      line(ctx, -30, 10, -12, 10, '#7a4a24', 2.6);
      line(ctx, -30, 10, -12, 10, '#c9a06a', 1.4);
      poly(ctx, [[-12, 10], [-19, 6.8], [-19, 13.2]], '#dfe7f5', OL, 1.1);
      line(ctx, -30, 10, -30, 15, '#a8703a', 1.8);
    }

    // прицел
    if (tier >= 4) {
      glow(ctx, 0, -13, 13, 'rgba(150,240,255,0.55)');
      poly(ctx, [[0, -19], [4, -13], [0, -7], [-4, -13]], '#8fe6ff', OL, 1.4);
      star(ctx, 0, -13, 2.6, '#fff8d0', false);
    } else if (tier >= 2) {
      ell(ctx, 0, -11, 3, 3, P.gold, OL, 1.2);
    }

    ctx.restore();
    if (tier >= 4) glow(ctx, 0, -platE - 50, 36, 'rgba(255,215,110,0.16)');
  }

  B.arbalest_tower = function (b) {
    const ctx = b.ctx, E = 7;
    groundPad(b);
    const fw = Math.min(b.w * 0.35, 1.04), fh = Math.min(b.h * 0.35, 1.04);
    const bh = 82 * b.hm;
    const tower = prism(ctx, 0, 0, fw, fh, bh, {
      top: P.stoneL, left: '#9aa0b4', right: P.stoneM, edge: 'rgba(255,255,255,0.16)'
    }, E);
    quadLines(ctx, tower.b.L, tower.b.B, tower.t.B, tower.t.L, 7, 'rgba(40,50,70,0.10)');
    quadLines(ctx, tower.b.B, tower.b.R, tower.t.R, tower.t.B, 7, 'rgba(40,50,70,0.12)');

    // бойницы
    const bB = tower.b.B, bR = tower.b.R, bL = tower.b.L;
    const dr = edgeDir(bB, bR), dl = edgeDir(bB, bL);
    windowIso(ctx, lerp(bB.x, bR.x, 0.3), lerp(bB.y, bR.y, 0.3) - 18, dr.x, dr.y, 5, 15, '#3d4658');
    windowIso(ctx, lerp(bB.x, bL.x, 0.3), lerp(bB.y, bL.y, 0.3) - 30, dl.x, dl.y, 5, 13, '#3d4658');
    if (b.tier >= 2) {
      windowIso(ctx, lerp(bB.x, bR.x, 0.3), lerp(bB.y, bR.y, 0.3) - 44, dr.x, dr.y, 5, 11, '#5ea8d8');
    }

    // площадка
    const platE = E + bh;
    diamond(ctx, fw + 0.38, fh + 0.38, 0, 0, platE, P.woodD, OL, 2.4);
    diamond(ctx, fw + 0.3, fh + 0.3, 0, 0, platE + 3, P.woodL, OL, 2);
    const pf = isoPts(fw + 0.34, fh + 0.34, 0, 0, platE + 3);
    // задние перила, перед открыт для арбалета
    for (const k of ['L', 'T', 'R']) {
      line(ctx, pf[k].x, pf[k].y, pf[k].x, pf[k].y - 10, P.woodD, 3);
      ell(ctx, pf[k].x, pf[k].y - 10, 2.2, 2.2, P.woodL, OL, 1.2);
    }
    line(ctx, pf.L.x, pf.L.y - 8, pf.T.x, pf.T.y - 8, P.woodD, 3);
    line(ctx, pf.T.x, pf.T.y - 8, pf.R.x, pf.R.y - 8, P.woodD, 3);
    // золотая окантовка площадки на высоких уровнях
    if (b.tier >= 3) {
      diamond(ctx, fw + 0.4, fh + 0.4, 0, 0, platE + 1, false, P.gold, 2);
    }

    drawTowerCrossbow(ctx, platE, b);
    b.topY = -platE - 86;
  };

  B.rock_thrower = function (b) {
    const ctx = b.ctx, E = 7;
    groundPad(b);
    prism(ctx, 0, 0, Math.min(b.w * 0.62, 2.1), Math.min(b.h * 0.62, 2.1), 15, {
      top: P.stoneM, left: P.stoneD, right: P.stoneM
    }, E);
    ctx.save();
    ctx.rotate(0.07);
    // чаша
    const rimY = -52 * b.hm;
    ctx.beginPath();
    ctx.moveTo(-24, -20);
    ctx.quadraticCurveTo(-27, rimY + 10, -22, rimY);
    ctx.quadraticCurveTo(0, rimY - 10, 22, rimY);
    ctx.quadraticCurveTo(27, rimY + 10, 24, -20);
    ctx.ellipse(0, -20, 24, 10, 0, 0, Math.PI, false);
    ctx.closePath();
    ctx.fillStyle = '#47505f';
    ctx.fill();
    ctx.strokeStyle = OL;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    // обод
    ell(ctx, 0, rimY, 22, 9, '#5b6577', OL, 2.6);
    ell(ctx, 0, rimY, 15, 6, '#151b25', false);
    // золотое кольцо
    if (b.lv >= 4) {
      ell(ctx, 0, rimY + 14, 21, 8.5, false, P.gold, 3);
    }
    // блик
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-16, -30);
    ctx.quadraticCurveTo(-18, rimY + 12, -13, rimY + 2);
    ctx.stroke();
    ctx.restore();
    // ядро
    ell(ctx, 26, -3, 7, 5.5, '#2d3440', OL, 1.8);
    ell(ctx, 24, -5, 2, 1.6, 'rgba(255,255,255,0.4)', false);
    b.topY = -66;
  };

  B.sky_shield = function (b) {
    const ctx = b.ctx, E = 7;
    groundPad(b);
    const base = prism(ctx, 0, 0, Math.min(b.w * 0.6, 2), Math.min(b.h * 0.6, 2), 12, {
      top: P.stoneM, left: P.stoneD, right: P.stoneM
    }, E);
    // тёмная шахта
    diamond(ctx, 1.15, 1.15, 0, 0, E + 13, '#2f3543', OL, 2);
    // пусковая рама
    const rack = E + 13;
    line(ctx, -16, -rack + 4, -6, -rack - 14, '#5b6577', 4);
    line(ctx, 16, -rack + 4, 6, -rack - 14, '#5b6577', 4);
    // ракеты
    function rocket(x, y, ang, sc, col) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.scale(sc, sc);
      // корпус
      rrect(ctx, -5, -20, 10, 30, 5, col, OL, 2.2);
      // нос
      ctx.beginPath();
      ctx.moveTo(-5, -18);
      ctx.quadraticCurveTo(0, -31, 5, -18);
      ctx.closePath();
      ctx.fillStyle = P.fireD;
      ctx.fill();
      ctx.strokeStyle = OL;
      ctx.lineWidth = 2;
      ctx.stroke();
      // иллюминатор
      ell(ctx, 0, -4, 2.6, 2.6, '#a7e0ff', OL, 1.2);
      // плавники
      poly(ctx, [[-5, 4], [-11, 14], [-5, 12]], P.goldD, OL, 1.5);
      poly(ctx, [[5, 4], [11, 14], [5, 12]], P.goldD, OL, 1.5);
      ctx.restore();
    }
    rocket(-8, -rack - 2, -0.24, 1, '#e8ecf5');
    rocket(8, -rack - 2, 0.24, 1, '#e8ecf5');
    if (b.lv >= 5) rocket(0, -rack - 12, 0, 1.05, '#f7e6b8');
    // огонёк наведения
    const blink = 0.55 + Math.sin(b.t * 0.006) * 0.45;
    ctx.save();
    ctx.globalAlpha *= blink;
    ell(ctx, 0, -rack - 32, 4, 4, '#ff6a4a', false);
    ell(ctx, 0, -rack - 32, 2, 2, '#ffe0a0', false);
    ctx.restore();
    b.topY = -rack - 60;
  };

  B.charodey_tower = function (b) {
    const ctx = b.ctx, E = 7;
    groundPad(b);
    const fw = Math.min(b.w * 0.4, 1.3), fh = Math.min(b.h * 0.4, 1.3);
    const bh = 56 * b.hm;
    const tower = prism(ctx, 0, 0, fw, fh, bh, {
      top: '#c9c4e0', left: '#7b7499', right: '#a49dc0', edge: 'rgba(255,255,255,0.14)'
    }, E);
    quadLines(ctx, tower.b.L, tower.b.B, tower.t.B, tower.t.L, 5, 'rgba(40,30,70,0.12)');
    quadLines(ctx, tower.b.B, tower.b.R, tower.t.R, tower.t.B, 5, 'rgba(40,30,70,0.14)');
    // полосы
    prism(ctx, 0, 0, fw + 0.08, fh + 0.08, 5, { top: '#d9d2ee', left: '#867da6', right: '#afa6c9' }, E + bh * 0.45);
    // окна-руны
    const tB = tower.b.B, tR = tower.b.R, tL = tower.b.L;
    const dr = edgeDir(tB, tR), dl = edgeDir(tB, tL);
    const winY = -E - bh * 0.6;
    windowIso(ctx, lerp(tB.x, tR.x, 0.22), lerp(tB.y, tR.y, 0.22) + winY, dr.x, dr.y, 7, 12, '#d9aaff');
    windowIso(ctx, lerp(tB.x, tL.x, 0.3), lerp(tB.y, tL.y, 0.3) + winY, dl.x, dl.y, 7, 11, '#d9aaff');
    // площадка
    const topE = E + bh;
    diamond(ctx, fw + 0.34, fh + 0.34, 0, 0, topE, '#8f86ac', OL, 2.3);
    diamond(ctx, fw + 0.26, fh + 0.26, 0, 0, topE + 3, '#b3a9cc', OL, 1.8);
    // зубцы
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      prism(ctx, Math.cos(a) * 20, Math.sin(a) * 10, 0.18, 0.18, 7, { top: '#d9d2ee', left: '#867da6', right: '#afa6c9' }, topE + 3);
    }
    // кристалл
    const bob = Math.sin(b.t * 0.0022) * 3;
    const cx0 = 0, cy0 = -topE - 26 + bob;
    glow(ctx, cx0, cy0, 40 + Math.sin(b.t * 0.003) * 6, 'rgba(120,220,255,0.42)');
    const sz = 15 + (b.lv >= 6 ? 3 : 0);
    const cr = b.lv >= 8 ? '#ff9ee0' : '#7ee8ff';
    const crD = b.lv >= 8 ? '#c24fa0' : '#2f8fc4';
    const crL = b.lv >= 8 ? '#ffd0f2' : '#d8fbff';
    poly(ctx, [[cx0, cy0 - sz], [cx0 + sz * 0.62, cy0 - sz * 0.15], [cx0, cy0 + sz], [cx0 - sz * 0.62, cy0 - sz * 0.15]], cr, OL, 2.3);
    poly(ctx, [[cx0, cy0 - sz], [cx0, cy0 + sz], [cx0 - sz * 0.62, cy0 - sz * 0.15]], crD, false);
    poly(ctx, [[cx0, cy0 - sz + 3], [cx0 + sz * 0.25, cy0 - sz * 0.2], [cx0, cy0 + 2]], crL, false);
    // искры
    for (let i = 0; i < 3; i++) {
      const a = b.t * 0.001 + i * 2.1;
      const px = cx0 + Math.cos(a) * 27, py = cy0 + Math.sin(a) * 16;
      star(ctx, px, py, 2.6, 'rgba(210,250,255,0.9)', false);
    }
    b.topY = cy0 - 40;
  };

  B.windmill = function (b) {
    const ctx = b.ctx, E = 7;
    groundPad(b);
    cylinder(ctx, 0, -8, 24, 12, 14, { side: P.stoneM, top: P.stoneL, dark: 'rgba(0,0,0,0.12)' });
    // стойка
    prism(ctx, -2, 4, 0.3, 0.3, 28, { top: '#8e97a8', left: '#616a7b', right: '#7d8698' }, E);
    // корпус вентилятора
    const fy = -58;
    ell(ctx, 4, fy, 34, 32, '#5b6577', OL, 2.8);
    ell(ctx, 4, fy, 28, 26, '#3b4454', OL, 2);
    // лопасти
    const spin = b.t * 0.006;
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.translate(4, fy);
      ctx.rotate(spin + i * Math.PI * 2 / 3);
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.quadraticCurveTo(20, -18, 26, -4);
      ctx.quadraticCurveTo(16, 10, 0, 5);
      ctx.closePath();
      ctx.fillStyle = i === 0 ? '#cfe8ff' : '#a9d4f2';
      ctx.fill();
      ctx.strokeStyle = OL;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
    ell(ctx, 4, fy, 8, 8, P.gold, P.goldD, 2.2);
    ell(ctx, 2, fy - 2, 3, 3, P.goldL, false);
    // обод-крепления
    line(ctx, -28, fy + 4, -6, -8, '#616a7b', 4);
    line(ctx, 34, fy + 2, 20, -8, '#616a7b', 4);
    // ветер
    ctx.save();
    const wa = 0.35 + Math.sin(b.t * 0.004) * 0.15;
    ctx.globalAlpha *= wa;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(4, fy, 40 + i * 7, -0.7 + i * 0.1, 0.2 + i * 0.1);
      ctx.stroke();
    }
    ctx.restore();
    b.topY = fy - 50;
  };

  B.lightning_rod = function (b) {
    const ctx = b.ctx, E = 7;
    groundPad(b, 'dark');
    cylinder(ctx, 0, -8, 28, 13, 15, { side: '#3f4657', top: '#5a6377', dark: 'rgba(0,0,0,0.25)' });
    // катушка
    const coilTop = -74;
    rrect(ctx, -11, coilTop, 22, 56, 8, '#2f3543', OL, 2.4);
    // медные кольца
    for (let i = 0; i < 5; i++) {
      const y = coilTop + 8 + i * 9;
      const wob = Math.sin(b.t * 0.004 + i) * 0.8;
      ell(ctx, wob, y, 15, 5.5, '#cf8a45', '#7a4a20', 1.8);
      ell(ctx, wob, y - 1, 8, 2.5, '#f0b878', false);
    }
    // шар
    const orbY = coilTop - 8;
    ell(ctx, 0, orbY, 15, 14, '#8d98ab', OL, 2.4);
    ell(ctx, -4, orbY - 4, 5, 4, 'rgba(255,255,255,0.45)', false);
    if (b.lv >= 5) {
      ell(ctx, 0, orbY - 1, 17, 16, false, P.gold, 2.6);
    }
    // электричество
    glow(ctx, 0, orbY, 30, 'rgba(140,230,255,0.28)');
    const flick = 0.68 + Math.abs(Math.sin(b.t * 0.009)) * 0.32;
    ctx.save();
    ctx.globalAlpha *= flick;
    for (let k = 0; k < 3; k++) {
      const a = b.t * 0.002 + k * 2.1;
      const ex = Math.cos(a) * (24 + k * 6), ey = orbY - 8 + Math.sin(a * 1.3) * 15;
      ctx.beginPath();
      ctx.moveTo(0, orbY - 5);
      let px = 0, py = orbY - 5;
      for (let i = 1; i <= 4; i++) {
        px = lerp(0, ex, i / 4) + (i < 4 ? Math.sin(k * 7 + i * 2.3 + b.t * 0.02) * 5 : 0);
        py = lerp(orbY - 5, ey, i / 4) + (i < 4 ? Math.cos(k * 3 + i * 1.7 + b.t * 0.017) * 3 : 0);
        ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#9fe8ff';
      ctx.lineWidth = 3.4;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    star(ctx, 17, orbY - 16, 3.2, 'rgba(210,250,255,0.9)', false);
    star(ctx, -14, orbY - 20, 2.4, 'rgba(210,250,255,0.8)', false);
    ctx.restore();
    b.topY = orbY - 30;
  };

  B.bomb_thrower = function (b) {
    const ctx = b.ctx, E = 7;
    groundPad(b);
    const fw = Math.min(b.w * 0.44, 1.5), fh = Math.min(b.h * 0.44, 1.5);
    const bh = 44 * b.hm;
    const tower = prism(ctx, 0, 0, fw, fh, bh, { top: P.stoneM, left: '#8a8298', right: '#a89fb5' }, E);
    quadLines(ctx, tower.b.L, tower.b.B, tower.t.B, tower.t.L, 4, 'rgba(30,20,40,0.12)');
    quadLines(ctx, tower.b.B, tower.b.R, tower.t.R, tower.t.B, 4, 'rgba(30,20,40,0.14)');
    // деревянные балки
    const bB = tower.b.B, bR = tower.b.R;
    line(ctx, bB.x + 2, bB.y - 4, bR.x - 4, bR.y + 10, '#6b4522', 3.2);
    line(ctx, bR.x - 3, bR.y - 4, bB.x + 4, bB.y + 10, '#6b4522', 3.2);
    // табличка с бомбой
    const dr = edgeDir(bB, bR);
    const px = lerp(bB.x, bR.x, 0.3), py = lerp(bB.y, bR.y, 0.3) - 20;
    ell(ctx, px, py, 9, 9, '#f2c94c', OL, 2);
    ell(ctx, px, py + 1, 4.5, 4.8, '#2d3440', false);
    line(ctx, px + 2, py - 4, px + 5, py - 8, '#5a4020', 1.6);
    // площадка
    const topE = E + bh;
    diamond(ctx, fw + 0.38, fh + 0.38, 0, 0, topE, P.woodD, OL, 2.3);
    // бомба
    const bombY = -topE - 23;
    ell(ctx, 0, bombY, 20, 19, '#2b303b', OL, 2.6);
    ell(ctx, -6, bombY - 6, 6, 4.5, 'rgba(255,255,255,0.25)', false);
    // золотой обруч
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, bombY, 20, 19, 0, 0.15, Math.PI - 0.15);
    ctx.strokeStyle = P.goldD;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
    // запал
    ctx.beginPath();
    ctx.moveTo(4, bombY - 17);
    ctx.quadraticCurveTo(10, bombY - 28, 3, bombY - 34);
    ctx.strokeStyle = '#8a6a3a';
    ctx.lineWidth = 2.6;
    ctx.stroke();
    const sp = 0.6 + Math.abs(Math.sin(b.t * 0.012)) * 0.4;
    ctx.save();
    ctx.globalAlpha *= sp;
    star(ctx, 3, bombY - 36, 5, '#ffd25a', false);
    star(ctx, 3, bombY - 36, 2.2, '#fff8d0', false);
    ctx.restore();
    if (b.lv >= 6) {
      ell(ctx, 25, bombY + 12, 8, 8, '#2b303b', OL, 2);
      line(ctx, 27, bombY + 5, 31, bombY - 1, '#8a6a3a', 1.8);
      star(ctx, 31, bombY - 3, 3, '#ffd25a', false);
    }
    b.topY = bombY - 45;
  };

  B.ballista = function (b) {
    const ctx = b.ctx, E = 7;
    groundPad(b, 'wood');
    // основание
    prism(ctx, 0, 0, 1.15, 1.15, 9, { top: P.woodD, left: '#5f3a1c', right: P.woodD }, E);
    // тренога
    const hub = { x: 0, y: -40 };
    const feet = [[-28, -18], [28, -18], [2, -15]];
    for (let i = 0; i < feet.length; i++) {
      line(ctx, hub.x, hub.y, feet[i][0], feet[i][1], OL, 6);
      line(ctx, hub.x, hub.y, feet[i][0], feet[i][1], i === 2 ? P.wood : P.woodD, 3.6);
      ell(ctx, feet[i][0], feet[i][1], 4, 2.6, P.woodD, OL, 1.4);
    }
    ell(ctx, hub.x, hub.y, 5, 5, P.stoneM, OL, 1.8);
    // арбалет (чуть поворачивается)
    const aim = -0.03 + Math.sin(b.t * 0.0007) * 0.05;
    ctx.save();
    ctx.translate(0, hub.y - 4);
    ctx.rotate(aim);
    // ложа
    rrect(ctx, -26, -7, 54, 14, 6, P.wood, OL, 2.5);
    rrect(ctx, 12, -9, 6, 18, 2, P.goldD, OL, 1.6);
    // дуги
    ctx.beginPath();
    ctx.moveTo(6, -30);
    ctx.quadraticCurveTo(20, -12, 9, 0);
    ctx.quadraticCurveTo(20, 12, 6, 30);
    ctx.strokeStyle = '#3f4658';
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.strokeStyle = '#8e97a8';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    // тетива
    ctx.strokeStyle = '#e8e4d8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(6, -28);
    ctx.lineTo(-2, 0);
    ctx.lineTo(6, 28);
    ctx.stroke();
    // болт
    line(ctx, -4, 0, 30, 0, '#6b4a2a', 4);
    poly(ctx, [[30, 0], [22, -5], [22, 5]], P.stoneL, OL, 1.6);
    ctx.restore();
    if (b.lv >= 5) {
      ell(ctx, -20, -40, 5, 5, P.gold, P.goldD, 1.6);
    }
    b.topY = -80;
  };

  B.sun_lighthouse = function (b) {
    const ctx = b.ctx, E = 7;
    groundPad(b, 'dark');
    const fw = Math.min(b.w * 0.36, 1.15), fh = Math.min(b.h * 0.36, 1.15);
    const bh = 64 * b.hm;
    const tower = prism(ctx, 0, 0, fw, fh, bh, {
      top: '#4b4459', left: '#2f2a3c', right: '#3d3749', edge: 'rgba(255,140,80,0.18)'
    }, E);
    // раскалённые полосы
    for (let i = 0; i < 3; i++) {
      const yy = E + bh * (0.22 + i * 0.22);
      diamond(ctx, fw + 0.05, fh + 0.05, 0, 0, yy, '#7a3b33', OL, 1.4);
      diamond(ctx, fw + 0.02, fh + 0.02, 0, 0, yy + 2, '#ff8a4a', false);
    }
    // решётка
    const tB = tower.b.B, tR = tower.b.R;
    const dr = edgeDir(tB, tR);
    const gx = lerp(tB.x, tR.x, 0.28), gy = lerp(tB.y, tR.y, 0.28) - 14;
    ctx.save();
    ctx.rotate(-0.45);
    for (let i = -1; i <= 1; i++) {
      line(ctx, gx + i * 5, gy - 7, gx + i * 5, gy + 7, '#1a1620', 2);
    }
    ctx.restore();
    ell(ctx, gx, gy, 8, 6, 'rgba(255,120,50,0.75)', false);
    // жерло
    const topE = E + bh;
    diamond(ctx, fw + 0.22, fh + 0.22, 0, 0, topE, '#3a3446', OL, 2);
    cylinder(ctx, 0, -topE, 14, 7, 8, { side: '#3c3548', top: '#2a2533', dark: '#ff6a30' });
    ell(ctx, 0, -topE - 8, 8, 4, '#ffb04a', false);
    // пламя
    const fh2 = 30 * b.hm + Math.sin(b.t * 0.01) * 3;
    flame(ctx, 0, -topE - 12, fh2, b.t, 1, '#ff7a2a');
    flame(ctx, 3, -topE - 12, fh2 * 0.6, b.t + 300, 2, '#ffd25a');
    if (b.lv >= 6) {
      flame(ctx, -7, -topE - 10, fh2 * 0.5, b.t + 700, 3, '#ff9a3c');
    }
    b.topY = -topE - fh2 - 20;
  };

  /* ------------------------- ресурсы ------------------------- */

  /* Куча руды/золота: пять читаемых ступеней 0/25/50/75/100%. */
  function oreHeap(ctx, x, y, st, seed, cols) {
    cols = cols || {};
    const main = cols.main || P.gold;
    const light = cols.light || P.goldL;
    const dark = cols.dark || P.goldD;
    const rock = cols.rock || '#8e7d56';
    const sx = cols.sx || 1;
    if (st <= 0) {
      ell(ctx, x, y, 14 * sx, 5, 'rgba(40,32,18,0.16)', false);
      ell(ctx, x, y - 1, 10 * sx, 3.4, rock, false);
      for (let i = 0; i < 3; i++) {
        nugget(ctx, x - 7 + i * 7, y - 2, 2.1, '#9c9182', '#6d6455');
      }
      return;
    }
    const h = 2 + st * 2.4;
    // тень + порода под рудой
    ell(ctx, x, y + 1.5, (14 + st * 1.8) * sx, 5.4, 'rgba(40,32,18,0.16)', false);
    ell(ctx, x, y - 0.5, (12 + st * 2.2) * sx, 4.6 + st * 0.5, '#7d6f58', false);
    // сама руда
    ell(ctx, x, y - 2 - h * 0.2, (11 + st * 2.2) * sx, 4.2 + st * 1.1, dark, false);
    ell(ctx, x, y - 3.5 - h * 0.5, (9.5 + st * 1.9) * sx, 3.4 + st * 1.0, main, false);
    ell(ctx, x - 2, y - 5.5 - h * 0.75, (5.5 + st * 1.1) * sx, 2 + st * 0.55, light, false);
    // крупные самородки
    const n = 2 + st * 2;
    for (let i = 0; i < n; i++) {
      const a = rnd(seed + i * 5.3) * Math.PI * 2;
      const rr = 3 + rnd(seed + i * 2.9) * (4.5 + st * 2.2);
      nugget(ctx,
        x + Math.cos(a) * rr * sx,
        y - 4 - h * 0.55 + Math.sin(a) * rr * 0.42,
        2 + rnd(seed + i) * 1.7, i % 2 ? light : main, dark);
    }
    if (st >= 3) coin(ctx, x - 9 * sx, y - 8 - st, 3);
    if (st >= 4) {
      star(ctx, x + 12 * sx, y - 15, 3, 'rgba(255,248,200,0.92)', false);
      star(ctx, x - 13 * sx, y - 11, 2.4, 'rgba(255,248,200,0.72)', false);
    }
  }

  /* ШАХТА: скала со входом + крепь + рельсы + вагонетка.
     Силуэт один на всех уровнях; меняются порода, металл крепи и блеск руды. */
  B.gold_vein = function (b) {
    const ctx = b.ctx, E = 7, G = -6;
    groundPad(b, 'dirt');
    const ms = Math.min(1, 0.55 + (b.w + b.h) * 0.075);
    const st = b.fillStep;
    const tier = b.tier;
    const steel = tier >= 2 ? '#8e97a8' : '#6b5a48';
    const goldTrim = tier >= 3;
    const elite = tier >= 4;
    const rockL = tier >= 3 ? '#8a7f80' : '#8d7c67';
    const rockR = tier >= 3 ? '#a1969a' : '#a8947a';
    const rockT = tier >= 3 ? '#c6bcc0' : '#c6b195';

    ctx.save();
    ctx.scale(ms, ms);
    ctx.translate(0, G);

    // --- скала: три грани, толстая обводка
    poly(ctx, [
      [-52, 4], [-50, -18], [-36, -40], [-14, -52], [10, -50],
      [30, -38], [42, -18], [38, 2], [10, 12], [-20, 14]
    ], rockR, OL, 2.8);
    poly(ctx, [[-50, -18], [-36, -40], [-14, -52], [-9, -16], [-16, 10], [-40, 4]], rockL, false);
    poly(ctx, [[-14, -52], [10, -50], [30, -38], [4, -20], [-9, -16]], rockT, false);
    poly(ctx, [[30, -38], [42, -18], [38, 2], [10, 12], [4, -20]], rockR, false);
    line(ctx, -9, -16, -14, -52, 'rgba(43,35,56,0.5)', 1.6);
    line(ctx, 4, -20, 30, -38, 'rgba(43,35,56,0.45)', 1.6);
    // мох и трещины
    ell(ctx, -34, -30, 9, 3.4, 'rgba(110,175,80,0.6)', false);
    ell(ctx, 14, -36, 11, 3.6, 'rgba(110,175,80,0.5)', false);
    line(ctx, 24, -26, 30, -14, 'rgba(70,60,48,0.5)', 1.6);
    line(ctx, -30, -20, -35, -8, 'rgba(70,60,48,0.45)', 1.5);

    // --- вход-арка
    ctx.beginPath();
    ctx.moveTo(-26, 12);
    ctx.lineTo(-26, -12);
    ctx.quadraticCurveTo(-24, -30, -8, -30);
    ctx.quadraticCurveTo(8, -30, 10, -12);
    ctx.lineTo(10, 12);
    ctx.closePath();
    ctx.fillStyle = '#231b1e';
    ctx.fill();
    ctx.strokeStyle = OL;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    // глубина + блеск золота в забое (растёт с заполнением)
    ctx.save();
    ctx.clip();
    ell(ctx, -8, -6, 20, 16, '#160f14', false);
    for (let i = 0; i < st; i++) {
      const gx = -18 + (i % 3) * 8 + rnd(b.seed + i) * 3;
      const gy = 2 - Math.floor(i / 3) * 7;
      ell(ctx, gx, gy, 2.4, 1.8, i % 2 ? P.goldL : P.gold, false);
      if (i % 2) star(ctx, gx, gy, 1.8, 'rgba(255,246,190,0.8)', false);
    }
    if (st >= 3) glow(ctx, -8, -2, 16, 'rgba(255,215,110,0.28)');
    ctx.restore();

    // крепь: стойки, перекладина, раскосы
    rrect(ctx, -32, -16, 8, 30, 2, '#8a5a2b', OL, 2);
    rrect(ctx, 8, -16, 8, 30, 2, '#8a5a2b', OL, 2);
    rrect(ctx, -36, -24, 50, 9, 2.5, '#a8703a', OL, 2.2);
    rrect(ctx, -32, -22, 42, 3, 1.4, 'rgba(255,255,255,0.18)', false);
    poly(ctx, [[-32, -16], [-24, -16], [-32, -2], [-38, -2]], '#7a4a24', OL, 1.6);
    poly(ctx, [[16, -16], [8, -16], [16, -2], [22, -2]], '#7a4a24', OL, 1.6);
    if (tier >= 1) {
      rrect(ctx, -32, -12, 8, 5, 1.5, steel, OL, 1.3);
      rrect(ctx, 8, -12, 8, 5, 1.5, steel, OL, 1.3);
    }
    if (goldTrim) {
      rrect(ctx, -36, -24, 50, 3.5, 1.6, P.gold, OL, 1.1);
      for (let i = 0; i < 4; i++) ell(ctx, -30 + i * 13, -19, 1.5, 1.5, P.goldL, false);
    }

    // --- копёр: две ноги, перекладина, блок и трос
    const hx = 36, hy = -66;
    line(ctx, 4, -42, hx, hy, OL, 6.4);
    line(ctx, 4, -42, hx, hy, '#7a4a24', 3.8);
    line(ctx, 30, -30, hx, hy, OL, 6.4);
    line(ctx, 30, -30, hx, hy, '#8a5a2b', 3.8);
    line(ctx, 16, -46, 30, -44, '#a8703a', 3.6);
    line(ctx, 24, -54, 34, -52, '#a8703a', 3.2);
    ell(ctx, hx, hy, 7, 7, steel, OL, 2.2);
    ell(ctx, hx, hy, 2.2, 2.2, goldTrim ? P.gold : '#5b6577', false);
    ell(ctx, hx, hy, 4.4, 4.4, false, '#5b6577', 1.4);
    line(ctx, hx, hy, -6, -26, '#d8cbb0', 1.7);
    if (elite) {
      poly(ctx, [[hx, hy - 16], [hx + 5, hy - 8], [hx, hy - 2], [hx - 5, hy - 8]], '#8fe6ff', OL, 1.4);
      glow(ctx, hx, hy - 8, 14, 'rgba(130,235,255,0.4)');
    }

    // --- рельсы: от забоя к переднему краю площадки
    const r0 = { x: -12, y: 9 }, r1 = { x: 28, y: 29 };
    const rd = edgeDir(r0, r1);
    const nx = -rd.y * 5.5, ny = rd.x * 5.5;
    for (let i = 0; i < 7; i++) {
      const p = lp(r0, r1, i / 6);
      line(ctx, p.x - nx * 1.5, p.y - ny * 1.5 - 1, p.x + nx * 1.7, p.y + ny * 1.7 - 1, '#5a4a38', 2.8);
    }
    for (const s of [-1, 1]) {
      line(ctx, r0.x + nx * s, r0.y + ny * s, r1.x + nx * s, r1.y + ny * s, OL, 5);
      line(ctx, r0.x + nx * s, r0.y + ny * s, r1.x + nx * s, r1.y + ny * s, steel, 2.6);
    }
    if (goldTrim) {
      for (let i = 0; i < 3; i++) {
        const p = lp(r0, r1, 0.2 + i * 0.3);
        ell(ctx, p.x, p.y - 2, 2.2, 1.4, P.goldL, false);
      }
    }

    // --- вагонетка (стоит на рельсах, выезжает из забоя)
    const cp = { x: 6, y: 17 };
    ctx.save();
    ctx.translate(cp.x, cp.y);
    ctx.scale(1.22, 1.22);
    ell(ctx, 0, 1, 18, 4.4, 'rgba(20,20,15,0.25)', false);
    // колёса
    ell(ctx, -9, -2, 5, 5, '#3b3030', OL, 1.8);
    ell(ctx, 9, -2, 5, 5, '#3b3030', OL, 1.8);
    ell(ctx, -9, -2, 1.8, 1.8, '#8e8478', false);
    ell(ctx, 9, -2, 1.8, 1.8, '#8e8478', false);
    // кузов
    poly(ctx, [[-15, -6], [-13, -20], [13, -20], [16, -6], [10, -1], [-10, -1]], '#8d7861', OL, 2.6);
    poly(ctx, [[-13, -20], [13, -20], [10, -12], [-10, -12]], '#6b584a', false);
    rrect(ctx, -14, -22, 28, 4, 1.4, '#b6a795', OL, 1.4);
    line(ctx, -12, -19, -10, -4, '#6a5b4f', 1.6);
    line(ctx, 12, -19, 10, -4, '#6a5b4f', 1.6);
    if (tier >= 2) rrect(ctx, -15, -11, 31, 3, 1.2, steel, OL, 1);
    if (goldTrim) rrect(ctx, -14, -21, 29, 2.6, 1.2, P.gold, OL, 1);
    // руда в вагонетке
    oreHeap(ctx, 0, -14, st, b.seed + 11, { sx: 0.9 });
    ctx.restore();

    // --- куча руды на площадке слева
    oreHeap(ctx, -31, 5, st, b.seed + 40, { sx: 0.72 });

    // фонарь на стойке крепи
    const lx = 40, ly = -20;
    line(ctx, lx, ly + 4, lx, ly + 14, '#5b3a20', 2.2);
    glow(ctx, lx, ly, 16, 'rgba(255,215,120,0.26)');
    rrect(ctx, lx - 4.5, ly - 6, 9, 11, 3, '#ffe9a8', OL, 1.8);
    ell(ctx, lx, ly - 1, 2.2, 3.2, '#fff8d0', false);
    if (goldTrim) ell(ctx, lx, ly - 8, 2.6, 1.8, P.goldL, P.goldD, 1);

    ctx.restore();
    b.topY = -84;
  };

  /* КОЛЛЕКТОР: металлическая станина + стеклянный бак с 5 ступенями эликсира. */
  B.cloud_catcher = function (b) {
    const ctx = b.ctx, E = 7, G = -7;
    groundPad(b);
    const tier = b.tier;
    const st = b.fillStep;
    const fl = st / 4;
    const elite = tier >= 4;
    const metal = tier >= 2 ? '#9aa6bd' : '#b07a3c';
    const metalD = tier >= 2 ? '#6d7889' : '#7a4a24';
    const metalL = tier >= 2 ? '#c3ccdd' : '#c98d52';
    const band = tier >= 3 ? P.gold : metal;
    const bandD = tier >= 3 ? P.goldD : metalD;

    ctx.save();
    ctx.translate(0, G);
    const bx = 8, by = -2, rx = 24, ry = 12, bh = 46;
    const top = by - bh;

    // --- станина
    prism(ctx, 0, 0, 0.98, 0.98, 9, { top: metal, left: metalD, right: metal }, 0);
    // --- насос за баком
    const wheel = { x: -34, y: -34, r: 12 };
    line(ctx, -34, -6, -34, wheel.y, OL, 6);
    line(ctx, -34, -6, -34, wheel.y, metal, 3.4);
    ctx.save();
    ctx.translate(wheel.x, wheel.y);
    ctx.rotate(b.t * 0.002);
    ell(ctx, 0, 0, wheel.r, wheel.r, metalD, OL, 2.2);
    ell(ctx, 0, 0, wheel.r - 4, wheel.r - 4, '#3f4757', OL, 1.4);
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3;
      line(ctx, 0, 0, Math.cos(a) * (wheel.r - 4), Math.sin(a) * (wheel.r - 4), metalL, 2.4);
    }
    ell(ctx, 0, 0, 3, 3, band, OL, 1.2);
    ctx.restore();
    // поршень
    const bob = Math.sin(b.t * 0.004) * 3;
    capsule(ctx, -34, wheel.y - 8 + bob, -16, by - 30 + bob, 7, metalL, OL, 1.8);
    rrect(ctx, -36, wheel.y - 12 + bob, 12, 9, 3, metal, OL, 1.6);
    // труба в бак
    capsule(ctx, -18, by - 22, bx - rx + 2, by - 22, 6, metal, OL, 1.8);

    // --- бак
    cylinder(ctx, bx, by, rx, ry, bh, { side: 'rgba(238,225,255,0.92)', top: '#fff6ff', dark: 'rgba(110,50,140,0.22)' });
    // жидкость (5 ступеней) внутри стекла
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(bx - rx, top);
    ctx.lineTo(bx - rx, by);
    ctx.ellipse(bx, by, rx, ry, 0, Math.PI, 0, true);
    ctx.lineTo(bx + rx, top);
    ctx.closePath();
    ctx.clip();
    // «пустая» часть бака чуть темнее — читается как воздух за стеклом
    ctx.fillStyle = 'rgba(84,50,116,0.13)';
    ctx.fillRect(bx - rx, top - 2, rx * 2, bh + ry + 6);
    if (st > 0) {
      const lvl = by + ry - (ry + bh) * fl + 1;
      const wave = Math.sin(b.t * 0.003) * 1.2;
      ctx.fillStyle = '#b34fdc';
      ctx.beginPath();
      ctx.moveTo(bx - rx - 2, lvl + wave);
      ctx.quadraticCurveTo(bx, lvl - 3 + wave, bx + rx + 2, lvl + wave);
      ctx.lineTo(bx + rx + 2, by + ry + 2);
      ctx.lineTo(bx - rx - 2, by + ry + 2);
      ctx.closePath();
      ctx.fill();
      // светлая полоса и поверхность
      ctx.fillStyle = 'rgba(255,180,255,0.22)';
      ctx.fillRect(bx - rx, lvl - 2, rx * 0.42, by + ry - lvl + 4);
      ctx.beginPath();
      ctx.moveTo(bx - rx, lvl + wave);
      ctx.quadraticCurveTo(bx, lvl - 3 + wave, bx + rx, lvl + wave);
      ctx.strokeStyle = 'rgba(255,225,255,0.85)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      // пузырьки
      for (let i = 0; i < 1 + st; i++) {
        const ph = ((b.t * 0.00042 + i * 0.31) % 1);
        const yy = by + ry - 3 - ph * Math.max(4, (by + ry - lvl) * 0.85);
        const xx = bx - 13 + i * 6 + Math.sin(ph * 6 + i) * 2.5;
        ell(ctx, xx, yy, 1.7 + (i % 2) * 0.6, 1.7 + (i % 2) * 0.6, 'rgba(255,228,255,0.85)', false);
      }
    }
    // блик стекла
    line(ctx, bx - rx + 5, by - 8, bx - rx + 3, top + 8, 'rgba(255,255,255,0.6)', 3);
    ctx.restore();

    // горло и обручи
    ell(ctx, bx, top, rx, ry, tier >= 3 ? '#e6dcc0' : '#e2dcee', OL, 2.4);
    ell(ctx, bx, top, rx - 6, ry - 3.5, '#fff8ff', false);
    if (st >= 4) {
      const w = Math.sin(b.t * 0.004) * 1.5;
      ell(ctx, bx, top - 1 + w, rx - 9, ry - 5, '#c962e8', false);
      ell(ctx, bx - 3, top - 2 + w, 5, 2, 'rgba(255,230,255,0.85)', false);
    }
    ell(ctx, bx, by, rx, ry, false, metalD, 2.4);
    // металлические обручи
    ell(ctx, bx, by - bh * 0.28, rx, ry, false, OL, 6);
    ell(ctx, bx, by - bh * 0.28, rx, ry, false, band, 3.4);
    ell(ctx, bx, top + 3, rx, ry, false, OL, 5);
    ell(ctx, bx, top + 3, rx, ry, false, band, 2.6);
    // вертикальные рёбра
    for (const s of [-1, 1]) {
      line(ctx, bx + s * (rx - 1.5), top + 4, bx + s * (rx - 1.5), by - 1, OL, 4.4);
      line(ctx, bx + s * (rx - 1.5), top + 4, bx + s * (rx - 1.5), by - 1, band, 2.2);
    }
    // шкала 5 ступеней
    for (let i = 1; i <= 5; i++) {
      const yy = by + ry - (ry + bh) * (i / 5);
      const on = i <= st;
      line(ctx, bx + rx - 9, yy, bx + rx - 3, yy, on ? '#fff2ff' : 'rgba(150,120,170,0.5)', 1.8);
    }
    // сливной патрубок
    capsule(ctx, bx + rx - 4, by - 12, bx + rx + 14, by - 2, 7, metal, OL, 1.8);
    ell(ctx, bx + rx + 13, by - 4, 7, 7, bandD, OL, 1.8);
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI / 3;
      line(ctx, bx + rx + 13 - Math.cos(a) * 7, by - 4 - Math.sin(a) * 7,
        bx + rx + 13 + Math.cos(a) * 7, by - 4 + Math.sin(a) * 7, metalL, 2);
    }
    ell(ctx, bx + rx + 13, by - 4, 2, 2, band, OL, 1.2);
    // элита: кристалл на крышке
    if (tier >= 3) {
      rrect(ctx, bx - 9, top - 8, 18, 7, 3, band, OL, 1.6);
    }
    if (elite) {
      poly(ctx, [[bx, top - 24], [bx + 6, top - 14], [bx, top - 6], [bx - 6, top - 14]], '#8fe6ff', OL, 1.4);
      glow(ctx, bx, top - 14, 18, 'rgba(130,235,255,0.4)');
    }
    ctx.restore();
    b.topY = -66;
  };

  /* БУР: вышка с блоком, вращающийся бур и бак тёмного эликсира с окном-шкалой. */
  B.deep_drill = function (b) {
    const ctx = b.ctx, E = 7, G = -7;
    groundPad(b, 'dark');
    const tier = b.tier;
    const st = b.fillStep;
    const fl = st / 4;
    const elite = tier >= 4;
    const gold = tier >= 3;
    const steel = '#b9c0cf';
    const beam = tier >= 2 ? '#6f6680' : '#7a5a3c';
    const beamD = tier >= 2 ? '#423a52' : '#553a22';

    ctx.save();
    ctx.translate(0, G);
    const topX = 0, topY = -86;

    // --- бак (рисуем до вышки, он позади)
    const tx = 30, ty = -10, trx = 17, trh = 34;
    cylinder(ctx, tx, ty, trx, 9, trh, { side: '#5a3f8f', top: '#7a58b8', dark: 'rgba(20,10,40,0.4)' });
    ell(ctx, tx, ty - trh, trx, 9, '#8a68c8', OL, 2.2);
    ell(ctx, tx, ty - trh, trx - 6, 5, '#4a3070', false);
    ell(ctx, tx, ty, trx, 9, false, '#3a2559', 2.2);
    // окно-шкала
    const winW = 24, winH = 28, winX = tx - 12, winY = ty - trh + 5;
    rrect(ctx, winX, winY, winW, winH, 7, '#211430', OL, 1.8);
    if (st > 0) {
      ctx.save();
      ctx.beginPath();
      rrect(ctx, winX + 1, winY + 1, winW - 2, winH - 2, 6, null, false);
      ctx.clip();
      const fh2 = (winH - 2) * fl;
      const wl = winY + winH - 1 - fh2;
      ctx.fillStyle = '#a66ce0';
      ctx.beginPath();
      ctx.moveTo(winX, wl);
      ctx.quadraticCurveTo(tx, wl - 2, winX + winW, wl);
      ctx.lineTo(winX + winW, winY + winH);
      ctx.lineTo(winX, winY + winH);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(230,190,255,0.25)';
      ctx.fillRect(winX + 3, wl, 5, winH);
      for (let i = 0; i < 1 + st; i++) {
        const ph = ((b.t * 0.0006 + i * 0.3) % 1);
        ell(ctx, tx - 6 + i * 5, winY + winH - 4 - ph * Math.max(3, fh2 - 4), 1.6, 1.6, 'rgba(230,180,255,0.85)', false);
      }
      ctx.restore();
    }
    rrect(ctx, winX, winY, winW, winH, 7, false, gold ? '#d8b45a' : '#b18cff', 1.8);
    for (let i = 1; i <= 5; i++) {
      const y = winY + winH - (winH * i / 5);
      line(ctx, winX + 2, y, winX + 6, y, i <= st ? '#e2b8ff' : '#6d5a88', 1.3);
    }
    // обручи бака
    ell(ctx, tx, ty - trh * 0.5, trx, 9, false, gold ? P.gold : '#3a2559', 2.4);
    if (gold) ell(ctx, tx, ty - trh + 1, trx + 1, 9, false, P.gold, 2);

    // --- вышка: четыре ноги и раскосы
    const legs = [[-24, 2], [18, 2]];
    for (const L of legs) {
      line(ctx, L[0], L[1], topX, topY, OL, 7);
      line(ctx, L[0], L[1], topX, topY, beam, 4);
      line(ctx, L[0] - 1, L[1], topX - 1, topY, 'rgba(255,255,255,0.14)', 1.2);
    }
    // задняя нога
    line(ctx, 6, 4, topX, topY - 2, OL, 6);
    line(ctx, 6, 4, topX, topY - 2, beamD, 3.2);
    for (const f of [0.3, 0.58, 0.82]) {
      const a = lp({ x: -24, y: 2 }, { x: topX, y: topY }, f);
      const c = lp({ x: 18, y: 2 }, { x: topX, y: topY }, f);
      line(ctx, a.x, a.y, c.x, c.y, OL, 4.4);
      line(ctx, a.x, a.y, c.x, c.y, beamD, 2.2);
      // раскос
      const a2 = lp({ x: -24, y: 2 }, { x: topX, y: topY }, Math.min(1, f + 0.28));
      line(ctx, a.x, a.y, c.x, a2.y, beamD, 1.8);
    }
    // площадка и блок
    rrect(ctx, topX - 13, topY - 2, 26, 6, 2, beam, OL, 1.8);
    ell(ctx, topX, topY - 8, 7.5, 7.5, '#8e97a8', OL, 2.2);
    ell(ctx, topX, topY - 8, 2.4, 2.4, gold ? P.gold : '#5b6577', false);
    if (elite) {
      poly(ctx, [[topX, topY - 26], [topX + 5, topY - 18], [topX, topY - 10], [topX - 5, topY - 18]], '#b98cff', OL, 1.4);
      glow(ctx, topX, topY - 18, 16, 'rgba(180,120,255,0.4)');
    }
    // трос + бур
    line(ctx, topX, topY - 2, topX, -34, '#c9b89a', 1.8);
    ell(ctx, 0, -18, 12, 6, '#4b4358', OL, 2);
    ctx.save();
    ctx.translate(0, -16);
    ctx.rotate(b.t * 0.01);
    for (let i = 0; i < 3; i++) {
      ctx.rotate(Math.PI * 2 / 3);
      poly(ctx, [[0, 0], [13, -5], [15, 5]], steel, OL, 1.8);
    }
    ell(ctx, 0, 0, 4, 4, '#6d7889', OL, 1.4);
    ctx.restore();
    // корпус бура
    rrect(ctx, -6, -36, 12, 12, 3, '#6d7889', OL, 1.8);
    // труба к баку
    capsule(ctx, 5, -26, tx - trx + 3, -30, 6, '#5b4a78', OL, 1.8);

    // тёмный эликсир сочится из бура
    if (st > 0) {
      ctx.save();
      ctx.globalAlpha *= 0.55;
      ell(ctx, 2, -8, 5, 2.6, '#a66ce0', false);
      if (st >= 3) ell(ctx, -6, -4, 4, 2.2, '#8d5ac8', false);
      ctx.restore();
    }
    ctx.restore();
    b.topY = -104;
  };

  /* ------------------------- склады ------------------------- */
  function coinsPile(ctx, x, y, n, seed, s) {
    s = s || 1;
    for (let i = 0; i < n; i++) {
      const a = rnd(seed + i * 3.7) * Math.PI * 2;
      const d = rnd(seed + i * 8.1) * 22 * s;
      coin(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5 - rnd(seed + i) * 5 * s, (3 + rnd(seed + i * 2) * 2.6) * s);
    }
  }

  /* СКЛАД ЗОЛОТА: сундук-хранилище с полосами, замком и открытой крышкой. */
  B.gold_barn = function (b) {
    const ctx = b.ctx, E = 7, G = -7;
    groundPad(b);
    const fs = Math.min(1, 0.58 + (b.w + b.h) * 0.07);
    const st = b.fillStep;
    const tier = b.tier;
    const wooden = tier <= 1;
    const gold = tier >= 3;
    const elite = tier >= 4;
    const woodA = wooden ? '#b5793d' : '#a06a34';
    const woodB = wooden ? '#8d5a2b' : '#7a4a24';
    const band = wooden ? '#8e97a8' : gold ? P.gold : '#9aa6bd';
    const bandD = wooden ? '#5f6879' : gold ? P.goldD : '#6d7889';
    const fw = Math.min(b.w * 0.68, 2.05), fh = Math.min(b.h * 0.68, 2.05);
    const lidW = (fw + fh) * 27;

    ctx.save();
    ctx.scale(fs, fs);
    ctx.translate(0, G);

    // цоколь
    prism(ctx, 0, 0, fw + 0.14, fh + 0.14, 8, { top: P.stoneM, left: P.stoneD, right: P.stoneM }, 0);

    // открытая крышка за сундуком
    ctx.save();
    ctx.translate(0, -52);
    ctx.rotate(-0.07);
    rrect(ctx, -lidW / 2, -20, lidW, 22, 5, woodB, OL, 2.6);
    rrect(ctx, -lidW / 2 + 5, -17, lidW - 10, 6, 2.4, woodA, false);
    rrect(ctx, -lidW / 2 + 5, -17, lidW - 10, 2.4, 1.2, 'rgba(255,255,255,0.22)', false);
    for (const bx of [-lidW * 0.29, lidW * 0.29]) {
      rrect(ctx, bx - 3, -20, 6, 22, 1.4, band, OL, 1.2);
    }
    rrect(ctx, -8, -21, 16, 8, 2.4, band, OL, 1.4);
    if (elite) star(ctx, 0, -17, 4.6, P.goldL, P.goldD);
    ctx.restore();
    // петли
    line(ctx, -lidW * 0.26, -50, -lidW * 0.26, -42, bandD, 3.2);
    line(ctx, lidW * 0.26, -50, lidW * 0.26, -42, bandD, 3.2);

    // корпус
    const bodyH = 34;
    const body = prism(ctx, 0, 0, fw, fh, bodyH, {
      top: wooden ? P.woodL : '#b98a52',
      left: woodB, right: woodA
    }, 8);
    const bB = body.b.B, bR = body.b.R, bL = body.b.L;
    // гориз. доски
    quadLines(ctx, body.b.L, body.b.B, body.t.B, body.t.L, 3, 'rgba(60,35,10,0.16)');
    quadLines(ctx, body.b.B, body.b.R, body.t.R, body.t.B, 3, 'rgba(60,35,10,0.18)');
    // вертикальные полосы
    for (const t of [0.2, 0.8]) {
      const p0 = lp(bB, bR, t), p1 = lp(body.t.B, body.t.R, t);
      line(ctx, p0.x, p0.y, p1.x, p1.y, OL, 6.4);
      line(ctx, p0.x, p0.y, p1.x, p1.y, band, 3.6);
      for (let i = 0; i < 2; i++) {
        const q = lp(p0, p1, 0.22 + i * 0.5);
        ell(ctx, q.x, q.y, 1.5, 1.5, gold ? P.goldL : '#c9d3e6', false);
      }
    }
    const q0 = lp(bB, bL, 0.28), q1 = lp(body.t.B, body.t.L, 0.28);
    line(ctx, q0.x, q0.y, q1.x, q1.y, OL, 5.6);
    line(ctx, q0.x, q0.y, q1.x, q1.y, band, 3);
    // обод по верху и низу
    line(ctx, bB.x, bB.y - 32, bR.x, bR.y - 32, OL, 5);
    line(ctx, bB.x, bB.y - 32, bR.x, bR.y - 32, band, 2.6);
    line(ctx, bB.x, bB.y - 32, bL.x, bL.y - 32, OL, 5);
    line(ctx, bB.x, bB.y - 32, bL.x, bL.y - 32, band, 2.6);
    // уголки
    for (const c of [bB, bR, bL]) {
      rrect(ctx, c.x - 3.5, c.y - 36, 7, 8, 2, band, OL, 1.3);
    }

    // нутро + гора золота (5 ступеней)
    diamond(ctx, fw * 0.8, fh * 0.8, 0, 0, 42.6, '#2a201e', OL, 2);
    oreHeap(ctx, 0, -42, st, b.seed + st * 9, { sx: 1.35 });
    if (st >= 2) coinsPile(ctx, 0, -44 - st * 2, 2 + st * 2, b.seed + 3, 0.9);
    if (st >= 4) {
      star(ctx, 16, -62, 3.2, 'rgba(255,248,200,0.95)', false);
      star(ctx, -14, -56, 2.4, 'rgba(255,248,200,0.8)', false);
      glow(ctx, 0, -52, 26, 'rgba(255,215,110,0.18)');
    }

    // замок на передней грани
    const lx = lerp(bB.x, bR.x, 0.5), ly = lerp(bB.y, bR.y, 0.5);
    ctx.beginPath();
    ctx.arc(lx, ly - 15, 5, Math.PI, 0);
    ctx.strokeStyle = OL;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = band;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    rrect(ctx, lx - 7, ly - 15, 14, 12, 2.6, band, OL, 1.8);
    ell(ctx, lx, ly - 10, 2.1, 2.1, '#5a3a10', false);
    line(ctx, lx, ly - 9, lx, ly - 6, '#5a3a10', 1.8);
    // рассыпанные монеты у подножия
    if (st >= 3) {
      coin(ctx, fw * 22, 10, 4.4);
      coin(ctx, -fw * 20, 8, 3.6);
      if (st >= 4) { coin(ctx, fw * 14, 16, 3.2); coin(ctx, -fw * 12, 15, 3); }
    }
    if (elite) {
      glow(ctx, 0, -50, 34, 'rgba(255,215,110,0.16)');
      star(ctx, fw * 12, -34, 3.4, 'rgba(255,248,200,0.9)', false);
    }
    ctx.restore();
    b.topY = -78;
  };

  /* СКЛАД ЭЛИКСИРА: пузатый бак на цоколе; 5 ступеней жидкости видны через стекло. */
  B.ether_storage = function (b) {
    const ctx = b.ctx, E = 7, G = -7;
    groundPad(b);
    const tier = b.tier, st = b.fillStep, fl = st / 4;
    const elite = tier >= 4;
    const gold = tier >= 3;
    const metal = tier >= 2 ? '#9aa6bd' : '#b07a3c';
    const metalD = tier >= 2 ? '#6d7889' : '#7a4a24';
    const metalL = tier >= 2 ? '#c3ccdd' : '#c98d52';
    const band = gold ? P.gold : metal;
    const bandD = gold ? P.goldD : metalD;

    ctx.save();
    ctx.translate(0, G);
    // 3×3 крупнее 2×2: масштаб от размера следа
    const hs = Math.min(1.2, 0.72 + (b.w + b.h) * 0.075);
    ctx.scale(hs, hs);
    const rx = 29, ry = 14, bh = 46;    const tx = 0, ty = -2;
    const top = ty - bh, bottom = ty + ry;

    // цоколь и ножки
    prism(ctx, 0, 0, 1.02, 1.02, 7, { top: P.stoneM, left: P.stoneD, right: P.stoneM }, 0);
    for (const s of [-1, 1]) {
      capsule(ctx, s * 18, -4, s * 15, -12, 7, metalD, OL, 1.8);
    }

    // бак
    cylinder(ctx, tx, ty, rx, ry, bh, { side: 'rgba(240,228,255,0.92)', top: '#fff6ff', dark: 'rgba(110,50,140,0.2)' });
    // жидкость за стеклом
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(tx - rx, top);
    ctx.lineTo(tx - rx, ty);
    ctx.ellipse(tx, ty, rx, ry, 0, Math.PI, 0, true);
    ctx.lineTo(tx + rx, top);
    ctx.closePath();
    ctx.clip();
    if (st > 0) {
      const lvl = bottom - (bottom - top) * fl;
      ctx.fillStyle = '#b34fdc';
      ctx.beginPath();
      ctx.moveTo(tx - rx - 2, lvl + 1);
      ctx.quadraticCurveTo(tx, lvl - 3, tx + rx + 2, lvl + 1);
      ctx.lineTo(tx + rx + 2, bottom + 6);
      ctx.lineTo(tx - rx - 2, bottom + 6);
      ctx.closePath();
      ctx.fill();
      // поверхность жидкости (эллипс на её уровне)
      ell(ctx, tx, lvl, rx * 0.94, ry * 0.9, '#d777f2', false);
      ell(ctx, tx, lvl, rx * 0.72, ry * 0.62, '#e9a6ff', false);
      // блики и пузыри
      ctx.fillStyle = 'rgba(255,190,255,0.28)';
      ctx.fillRect(tx - rx + 4, lvl, 8, bottom - lvl);
      for (let i = 0; i < 1 + st; i++) {
        const ph = ((b.t * 0.0004 + i * 0.27) % 1);
        const yy = bottom - 4 - ph * Math.max(6, (bottom - lvl) * 0.85);
        ell(ctx, tx - 13 + i * 6, yy, 1.8, 1.8, 'rgba(255,228,255,0.8)', false);
      }
    } else {
      ell(ctx, tx, bottom - 3, rx * 0.8, ry * 0.6, 'rgba(90,60,110,0.25)', false);
    }
    ctx.restore();

    // обручи и горло
    ell(ctx, tx, top, rx, ry, gold ? '#e8dcbc' : '#e2dcee', OL, 2.6);
    ell(ctx, tx, top, rx - 7, ry - 4, '#3a2050', false);
    if (st >= 4) ell(ctx, tx, top - 1, rx - 9, ry - 5, '#d777f2', false);
    ell(ctx, tx, ty, rx, ry, false, metalD, 2.6);
    for (const f of [0.34, 0.72]) {
      ell(ctx, tx, top + bh * f, rx, ry, false, OL, 6);
      ell(ctx, tx, top + bh * f, rx, ry, false, band, 3.2);
    }
    // вертикальные рёбра
    for (const s of [-1, 1]) {
      line(ctx, tx + s * (rx - 2), top + 5, tx + s * (rx - 2), ty - 2, OL, 4.6);
      line(ctx, tx + s * (rx - 2), top + 5, tx + s * (rx - 2), ty - 2, band, 2.4);
    }
    // шкала слева от трубы
    for (let i = 1; i <= 5; i++) {
      const yy = bottom - (bottom - top) * (i / 5);
      line(ctx, tx + rx - 9, yy, tx + rx - 3, yy, i <= st ? '#fff2ff' : 'rgba(150,120,170,0.5)', 1.8);
    }
    // слив с вентилем
    capsule(ctx, tx + rx - 6, ty - 14, tx + rx + 15, ty - 4, 8, metal, OL, 1.9);
    ell(ctx, tx + rx - 6, ty - 14, 4.5, 4.5, bandD, OL, 1.4);
    ell(ctx, tx + rx + 15, ty - 4, 6.5, 6.5, bandD, OL, 1.8);
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI / 3;
      line(ctx, tx + rx + 15 - Math.cos(a) * 7, ty - 4 - Math.sin(a) * 7,
        tx + rx + 15 + Math.cos(a) * 7, ty - 4 + Math.sin(a) * 7, metalL, 2);
    }
    // блик стекла
    line(ctx, tx - rx + 6, ty - 6, tx - rx + 4, top + 10, 'rgba(255,255,255,0.55)', 3.2);
    glow(ctx, tx, ty - 18, 34, 'rgba(200,110,255,0.14)');
    if (gold) {
      ell(ctx, tx, top + 4, rx + 1, ry, false, P.gold, 2.6);
      rrect(ctx, tx - 10, top - 8, 20, 7, 3, band, OL, 1.6);
    }
    if (elite) {
      poly(ctx, [[tx, top - 24], [tx + 7, top - 14], [tx, top - 5], [tx - 7, top - 14]], '#ffd6ff', OL, 1.4);
      glow(ctx, tx, top - 14, 20, 'rgba(255,150,255,0.4)');
    }
    ctx.restore();
    b.topY = -72;
  };

  /* СКЛАД ТЁМНОГО ЭЛИКСИРА: тот же силуэт-бак, но тёмный металл, шипы и окно-шкала. */
  B.mrak_storage = function (b) {
    const ctx = b.ctx, E = 7, G = -7;
    groundPad(b, 'dark');
    const tier = b.tier, st = b.fillStep, fl = st / 4;
    const elite = tier >= 4;
    const gold = tier >= 3;
    const shell = tier >= 2 ? '#4b3770' : '#523a66';
    const shellL = tier >= 2 ? '#6b5099' : '#6b4a80';
    const shellD = '#2c1d43';
    const band = gold ? P.gold : tier >= 2 ? '#9aa6bd' : '#7a6a8a';
    const bandD = gold ? P.goldD : '#4a3a5e';
    const glowC = '#b18cff';

    ctx.save();
    ctx.translate(0, G);
    const hs = Math.min(1.2, 0.72 + (b.w + b.h) * 0.075);
    ctx.scale(hs, hs);
    const rx = 27, ry = 13, bh = 42;
    const ty = -2, top = ty - bh;

    // цоколь
    prism(ctx, 0, 0, 1.0, 1.0, 7, { top: '#5b4a78', left: '#392c52', right: '#4a3a64' }, 0);
    // бак
    cylinder(ctx, 0, ty, rx, ry, bh, { side: shell, top: shellL, dark: 'rgba(15,8,30,0.5)' });
    ell(ctx, 0, top, rx, ry, shellL, OL, 2.4);
    ell(ctx, 0, top, rx - 8, ry - 4.5, '#241537', false);
    ell(ctx, 0, ty, rx, ry, false, shellD, 2.4);
    // обручи
    for (const f of [0.34, 0.7]) {
      ell(ctx, 0, top + bh * f, rx, ry, false, OL, 6);
      ell(ctx, 0, top + bh * f, rx, ry, false, band, 3);
    }
    ell(ctx, 0, top + 3, rx, ry, false, OL, 4.6);
    ell(ctx, 0, top + 3, rx, ry, false, band, 2.4);

    // окно-шкала на передней грани
    const winW = 24, winH = 26, winX = -12, winY = top + 9;
    rrect(ctx, winX, winY, winW, winH, 8, '#150d22', OL, 2);
    if (st > 0) {
      ctx.save();
      ctx.beginPath();
      rrect(ctx, winX + 1.5, winY + 1.5, winW - 3, winH - 3, 7, null, false);
      ctx.clip();
      const fh2 = (winH - 3) * fl;
      const wl = winY + winH - 1.5 - fh2;
      ctx.fillStyle = '#6b46a8';
      ctx.beginPath();
      ctx.moveTo(winX, wl);
      ctx.quadraticCurveTo(0, wl - 2.5, winX + winW, wl);
      ctx.lineTo(winX + winW, winY + winH);
      ctx.lineTo(winX, winY + winH);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(210,160,255,0.35)';
      ctx.fillRect(winX + 3, wl, 6, winH);
      ell(ctx, 0, wl, 9, 2.6, 'rgba(220,170,255,0.75)', false);
      for (let i = 0; i < 1 + st; i++) {
        const ph = ((b.t * 0.0006 + i * 0.3) % 1);
        ell(ctx, -7 + i * 5, winY + winH - 4 - ph * Math.max(3, fh2 - 4), 1.7, 1.7, 'rgba(225,180,255,0.85)', false);
      }
      ctx.restore();
    }
    rrect(ctx, winX, winY, winW, winH, 8, false, gold ? '#d8b45a' : glowC, 2);
    for (let i = 1; i <= 5; i++) {
      const y = winY + winH - ((winH - 3) * i / 5);
      line(ctx, winX + 2, y, winX + 7, y, i <= st ? '#e2b8ff' : '#57466b', 1.4);
    }
    // шипы на крышке
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI * 0.9 + i * Math.PI * 0.36;
      const px = Math.cos(a) * (rx - 8), py = top + Math.sin(a) * (ry - 4);
      poly(ctx, [[px - 4, py], [px, py - 13], [px + 4, py]], tier >= 2 ? '#b9a6d8' : '#9a86b8', OL, 1.5);
    }
    // элитный кристалл
    const pulse = 0.6 + Math.sin(b.t * 0.004) * 0.25;
    if (elite) {
      ctx.save();
      ctx.globalAlpha *= pulse;
      glow(ctx, 0, top - 8, 22, 'rgba(190,130,255,0.5)');
      ctx.restore();
      poly(ctx, [[0, top - 34], [7, top - 22], [0, top - 12], [-7, top - 22]], '#d9b8ff', OL, 1.5);
      poly(ctx, [[0, top - 34], [0, top - 12], [-7, top - 22]], '#f0e0ff', false);
    }
    // труба с вентилем
    capsule(ctx, rx - 8, ty - 12, rx + 13, ty - 2, 8, shell, OL, 1.9);
    ell(ctx, rx + 13, ty - 3, 6.5, 6.5, bandD, OL, 1.8);
    line(ctx, rx + 7, ty - 3, rx + 19, ty - 3, band, 2);
    line(ctx, rx + 13, ty - 9, rx + 13, ty + 3, band, 2);
    // свечение жидкости
    ctx.save();
    ctx.globalAlpha *= 0.5;
    glow(ctx, 0, winY + winH - 4 - fl * 18, 20, 'rgba(170,100,255,0.4)');
    ctx.restore();
    ctx.restore();
    b.topY = -76;
  };

  /* ------------------------- армия ------------------------- */
  B.airship = function (b) {
    const ctx = b.ctx;
    const t = b.t || 0;
    groundPad(b, 'wood', 0.95);

    // Дирижабль компактный: ~0.55 от прежнего размера, плоские заливки.
    const K = 0.55;
    ctx.save();
    ctx.scale(K, K);
    const bob = Math.sin(t * 0.0011) * 5;
    const sway = Math.sin(t * 0.0007 + 1) * 3;

    // причальная мачта
    ell(ctx, 0, 6, 20, 9, '#6b4a2e', OL, 2);
    line(ctx, 0, 6, 0, -52, '#8a5a2b', 8);
    line(ctx, 0, 6, 0, -52, '#b07a3c', 4);
    line(ctx, -15, -47, 15, -47, '#8a5a2b', 5);
    poly(ctx, [[2, -56], [18, -52], [2, -48]], '#f6c945', OL, 1.5);

    // трос к гондоле
    ctx.save();
    ctx.strokeStyle = 'rgba(55,38,20,.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -52);
    ctx.quadraticCurveTo(sway * 0.6, -64, sway, -72 + bob);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(sway, bob);

    // гондола
    const gy = -50;
    poly(ctx, [[-24, gy + 10], [-28, gy - 8], [28, gy - 8], [24, gy + 10]], '#b07a3c', OL, 4.4);
    poly(ctx, [[-24, gy + 10], [24, gy + 10], [20, gy + 16], [-20, gy + 16]], '#8a5a2b', OL, 3.8);
    for (let i = 0; i < 3; i++) {
      const wx = -15 + i * 15;
      poly(ctx, [[wx - 4, gy - 3], [wx - 4, gy + 5], [wx + 4, gy + 5], [wx + 4, gy - 3]], '#ffe9a8', OL, 2.4);
    }

    // стропы
    line(ctx, -20, gy - 8, -26, -74, 'rgba(55,38,20,.8)', 1.6);
    line(ctx, 20, gy - 8, 26, -74, 'rgba(55,38,20,.8)', 1.6);

    // баллон
    const by = -100;
    ctx.beginPath();
    ctx.ellipse(0, by, 74, 40, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#f7e6c4';
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, by, 74, 40, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#e4674e';
    ctx.beginPath(); ctx.ellipse(0, by, 26, 40, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-52, by, 11, 40, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(52, by, 11, 40, 0, 0, Math.PI * 2); ctx.fill();
    if (b.lv >= 6) {
      ctx.fillStyle = 'rgba(246,201,69,.9)';
      ctx.beginPath(); ctx.ellipse(0, by + 28, 74, 8, 0, 0, Math.PI * 2); ctx.fill();
    }
    // блик
    ctx.fillStyle = 'rgba(255,255,255,.10)';
    ctx.beginPath(); ctx.ellipse(-18, by - 18, 40, 10, -0.12, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.ellipse(0, by, 74, 40, 0, 0, Math.PI * 2);
    ctx.strokeStyle = OL;
    ctx.lineWidth = 5.2;
    ctx.stroke();

    // нос и хвост
    ell(ctx, -72, by + 2, 13, 18, '#e4674e', OL, 4.4);
    poly(ctx, [[70, by - 12], [92, by - 22], [86, by], [92, by + 22], [70, by + 12]], '#d4553f', OL, 4.4);

    // пропеллер
    const ang = t * 0.02;
    ctx.save();
    ctx.translate(-86, by);
    ctx.rotate(ang);
    ctx.fillStyle = '#c9d3e6';
    ctx.strokeStyle = OL;
    ctx.lineWidth = 2.9;
    for (let i = 0; i < 2; i++) {
      ctx.beginPath();
      ctx.ellipse(0, 0, 5, 20, i ? Math.PI / 2 : 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#8a5a2b';
    ctx.fill();
    ctx.restore();

    ctx.restore();
    ctx.restore();
    // груз и фонарь у причала
    prism(ctx, -46, 34, 0.32, 0.32, 12, { top: P.woodL, left: P.woodD, right: P.wood }, 6);
    prism(ctx, -30, 38, 0.24, 0.24, 9, { top: P.woodL, left: P.woodD, right: P.wood }, 5);
    line(ctx, 34, 10, 34, -4, P.woodD, 2.6);
    ell(ctx, 34, -7, 5, 6, '#ffe9a8', OL, 1.4);
    ell(ctx, 34, -7, 2.4, 3, '#fff6cd', false);
    b.topY = -110;
  };

  function training_yard(b, dark) {
    const ctx = b.ctx, E = 7;
    groundPad(b, dark ? 'dark' : 'wood');
    cottage(b, {
      fw: Math.min(b.w * 0.68, 2.1),
      fh: Math.min(b.h * 0.68, 2.1),
      h: 28,
      walls: dark
        ? { top: '#6a5a80', left: '#3f3355', right: '#54456b' }
        : { top: '#f0dfc0', left: '#c9b28c', right: '#e2cda8' },
      roof: dark
        ? { edge: '#2c1d45', left: '#4a2f72', right: '#6a46a0' }
        : { edge: '#8a3628', left: '#b54836', right: '#e4674e' },
      roofH: 18,
      door: dark ? '#3b2a55' : '#7a4a24',
      chimney: true
    });
    // флаг с мечом
    const px = -Math.min(b.w * 0.62, 2) * 17;
    flag(ctx, px, -10, b.t, b.lv >= 2 ? rankColor(b.lv) : (dark ? '#8c5fd0' : '#e5533d'), 40, 1);
    // стойка с оружием у стены
    const rx = Math.min(b.w * 0.58, 1.9) * 21, ry = 14;
    line(ctx, rx - 11, ry, rx - 11, ry - 36, OL, 5);
    line(ctx, rx - 11, ry, rx - 11, ry - 36, P.woodD, 3);
    line(ctx, rx + 11, ry, rx + 11, ry - 36, OL, 5);
    line(ctx, rx + 11, ry, rx + 11, ry - 36, P.woodD, 3);
    line(ctx, rx - 13, ry - 30, rx + 13, ry - 30, OL, 4);
    line(ctx, rx - 13, ry - 30, rx + 13, ry - 30, P.wood, 2.4);
    // меч на стойке
    line(ctx, rx - 3, ry - 28, rx + 4, ry - 4, OL, 4.6);
    line(ctx, rx - 3, ry - 28, rx + 4, ry - 4, '#dfe7f5', 2.8);
    line(ctx, rx - 7, ry - 12, rx + 1, ry - 16, P.goldD, 2.8);
    // щит
    ell(ctx, rx + 18, ry - 18, 8, 10, dark ? '#6a46a0' : '#5b8fe8', OL, 2);
    ell(ctx, rx + 18, ry - 18, 3, 4, P.goldL, false);
    // тренировочный манекен
    if (b.lv >= 4) {
      const dx = Math.min(b.w * 0.58, 1.9) * 21;
      ell(ctx, dx, 8, 7, 3, 'rgba(0,0,0,0.18)', false);
      line(ctx, dx, 6, dx, -24, P.woodD, 4);
      line(ctx, dx - 9, -14, dx + 9, -14, P.woodD, 4);
      ell(ctx, dx, -30, 7, 7, '#e8cf9a', OL, 1.8);
      ell(ctx, dx - 2, -31, 1.4, 1.4, '#4a3a30', false);
      ell(ctx, dx + 2, -31, 1.4, 1.4, '#4a3a30', false);
      ell(ctx, dx, -8, 5, 5, '#5b8fe8', OL, 1.6);
    }
    b.topY = -100;
  }
  B.training_yard = function (b) { training_yard(b, false); };
  B.lair = function (b) { training_yard(b, true); };

  B.sky_fortress = function (b) {
    const ctx = b.ctx, E = 7;
    groundPad(b);
    const fw = Math.min(b.w * 0.5, 2.2), fh = Math.min(b.h * 0.5, 2.2);
    // главный замок
    const keep = prism(ctx, 0, 0, fw, fh, 42 * b.hm, {
      top: P.stoneL, left: '#8e95aa', right: P.stoneM, edge: 'rgba(255,255,255,0.15)'
    }, E);
    quadLines(ctx, keep.b.L, keep.b.B, keep.t.B, keep.t.L, 4, 'rgba(40,50,70,0.10)');
    quadLines(ctx, keep.b.B, keep.b.R, keep.t.R, keep.t.B, 4, 'rgba(40,50,70,0.12)');
    const topE = E + 42 * b.hm;
    diamond(ctx, fw + 0.1, fh + 0.1, 0, 0, topE, '#c8cfdd', OL, 2.2);
    // зубцы
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      prism(ctx, Math.cos(a) * 24, Math.sin(a) * 12, 0.24, 0.24, 9, { top: P.stoneL, left: '#8e95aa', right: P.stoneM }, topE);
    }
    // ворота
    const k = keep.b.B, kr = keep.b.R;
    const dr = edgeDir(k, kr);
    const gx = lerp(k.x, kr.x, 0.2), gy = lerp(k.y, kr.y, 0.2);
    doorIso(ctx, gx, gy, dr.x, dr.y, 24, 27, '#3c3348');
    // решётка
    for (let i = 0; i < 3; i++) {
      line(ctx, gx + dr.x * (8 + i * 6), gy + dr.y * (8 + i * 6), gx + dr.x * (8 + i * 6), gy + dr.y * (8 + i * 6) - 25, '#1e1926', 1.8);
    }
    // башни
    for (const s of [-1, 1]) {
      const bx = s * 52, by = 12;
      const tower = prism(ctx, bx, by, 0.8, 0.8, 54 * b.hm, {
        top: P.stoneL, left: '#8e95aa', right: P.stoneM
      }, E);
      // окно
      const tw = tower.b.B, tr = tower.b.R;
      const td = edgeDir(tw, tr);
      windowIso(ctx, lerp(tw.x, tr.x, 0.3), lerp(tw.y, tr.y, 0.3) - 10, td.x, td.y, 6, 13, '#3d4658');
      // крыша
      coneRoof(ctx, bx, by, E + 54 * b.hm, 27, 22 * b.hm, {
        edge: P.blueD, right: P.blue, left: P.blueD
      });
      flag(ctx, bx, -E - 54 * b.hm - 22 * b.hm, b.t + s * 600, P.blue, 16, s);
    }
    // балкон-флаг над воротами
    flag(ctx, 0, -topE - 6, b.t, b.lv >= 2 ? rankColor(b.lv) : P.blue, 24, 1);
    // знамёна
    if (b.lv >= 5) {
      poly(ctx, [[-30, -topE + 6], [-30, -topE + 30], [-18, -topE + 26], [-30, -topE + 22]], P.blue, OL, 1.6);
      poly(ctx, [[30, -topE + 6], [30, -topE + 30], [18, -topE + 26], [30, -topE + 22]], P.blue, OL, 1.6);
    }
    b.topY = -topE - 100;
  };

  /* ------------------------- прочее ------------------------- */
  B.spell_cauldron = function (b) { spellFactory(b, false); };
  B.dark_cauldron = function (b) { spellFactory(b, true); };

  function spellFactory(b, dark) {
    const ctx = b.ctx, E = 7;
    groundPad(b, dark ? 'dark' : 'stone');
    ctx.save();
    ctx.translate(-16, 0);
    cottage(b, {
      fw: Math.min(b.w * 0.5, 1.6),
      fh: Math.min(b.h * 0.5, 1.6),
      h: 24,
      walls: dark
        ? { top: '#5e4d78', left: '#372b4d', right: '#4b3b63' }
        : { top: '#f4e7c9', left: '#d7c39c', right: '#ead8b3' },
      roof: dark
        ? { edge: '#241738', left: '#3c245e', right: '#5a3a8a' }
        : { edge: '#7a4a8f', left: '#8f5aa8', right: '#b072c9' },
      roofH: 16,
      door: dark ? '#3b2a55' : '#7a4a24',
      chimney: true
    });
    ctx.restore();
    // труба
    ctx.save();
    ctx.translate(-16, 0);
    prism(ctx, 22, -16, 0.2, 0.2, 22, { top: '#7d8698', left: '#4f5869', right: '#667082' }, E + 34);
    ctx.restore();
    // котёл
    const cx0 = 36, cy0 = 4;
    ell(ctx, cx0, cy0 + 1, 26, 9, 'rgba(0,0,0,0.18)', false);
    const lc = dark ? '#6a3f9a' : '#4b9b3a';
    const lcl = dark ? '#a66ce0' : '#8ee06a';
    // огонь под котлом
    flame(ctx, cx0, cy0 - 1, 12, b.t, 6, '#ff8a2b');
    capsule(ctx, cx0 - 14, cy0 + 1, cx0 + 12, cy0 - 2, 5, '#7a4a24', OL, 1.5);
    // тренога
    line(ctx, cx0 - 18, cy0 + 4, cx0 - 10, cy0 - 12, '#39323c', 3);
    line(ctx, cx0 + 18, cy0 + 4, cx0 + 10, cy0 - 12, '#39323c', 3);
    // котёл
    ctx.beginPath();
    ctx.ellipse(cx0, cy0 - 22, 24, 20, 0, 0, Math.PI, false);
    ctx.lineTo(cx0 + 24, cy0 - 22);
    ctx.closePath();
    ctx.fillStyle = '#3a3440';
    ctx.fill();
    ctx.strokeStyle = OL;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ell(ctx, cx0, cy0 - 22, 24, 9, '#4b4453', OL, 2.4);
    ell(ctx, cx0, cy0 - 22, 19, 6.5, lc, false);
    // пузыри
    for (let i = 0; i < 4; i++) {
      const ph = ((b.t * 0.0007 + i * 0.25) % 1);
      ell(ctx, cx0 - 12 + i * 8, cy0 - 22 - ph * 6, 2.2 + ph * 1.5, 2.2 + ph * 1.5, lcl, false);
    }
    // пар
    for (let i = 0; i < 3; i++) {
      const ph = ((b.t * 0.0004 + i * 0.33) % 1);
      ctx.save();
      ctx.globalAlpha = 0.45 * (1 - ph);
      ell(ctx, cx0 + Math.sin(ph * 5 + i) * 10, cy0 - 34 - ph * 40, 5 + ph * 7, 5 + ph * 7, '#e8e2ee', false);
      ctx.restore();
    }
    // звёздочки
    for (let i = 0; i < 3; i++) {
      const a = b.t * 0.0012 + i * 2.2;
      star(ctx, cx0 + Math.cos(a) * 24, cy0 - 38 + Math.sin(a) * 12, 3 + Math.sin(b.t * 0.004 + i) * 1, i === 0 ? P.goldL : '#c9a6ff', false);
    }
    if (b.lv >= 4) ell(ctx, cx0, cy0 - 22, 20, 7, false, P.gold, 2);
    b.topY = -110;
  }

  B.troop_workshop = function (b) {
    const ctx = b.ctx, E = 7;
    groundPad(b);
    cottage(b, {
      fw: Math.min(b.w * 0.56, 1.8),
      fh: Math.min(b.h * 0.56, 1.8),
      h: 27,
      roof: { edge: '#2f6f78', left: '#3f8f95', right: '#65b8b8' },
      roofH: 16,
      chimney: true
    });
    // круглая дверь-окно
    const side = Math.min(b.w * 0.58, 1.9);
    roundWindow(ctx, -side * 19, -26, 8, '#8fd4ff');
    // колба
    const fx = 38, fy = 4;
    ell(ctx, fx, fy + 2, 22, 6, 'rgba(0,0,0,0.15)', false);
    polygonFlask(ctx, fx, fy, 1.1, b.t, b.lv);
    // склянки
    if (b.lv >= 3) {
      rrect(ctx, fx - 34, fy - 14, 9, 15, 3, '#bfeaff', OL, 1.6);
      rrect(ctx, fx - 33, fy - 9, 7, 8, 2, '#57d36b', false);
      rrect(ctx, fx - 22, fy - 10, 7, 11, 3, '#ffd9f0', OL, 1.5);
    }
    b.topY = -90;
  };

  function polygonFlask(ctx, x, y, s, t, lv) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    // колба
    ctx.beginPath();
    ctx.moveTo(-5, -30);
    ctx.lineTo(-5, -20);
    ctx.quadraticCurveTo(-18, -12, -13, 1);
    ctx.quadraticCurveTo(-8, 9, 0, 9);
    ctx.quadraticCurveTo(8, 9, 13, 1);
    ctx.quadraticCurveTo(18, -12, 5, -20);
    ctx.lineTo(5, -30);
    ctx.closePath();
    ctx.fillStyle = 'rgba(200,245,255,0.6)';
    ctx.fill();
    ctx.strokeStyle = OL;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    // жидкость
    ctx.beginPath();
    ctx.moveTo(-14, -4);
    ctx.quadraticCurveTo(0, -8, 14, -4);
    ctx.quadraticCurveTo(12, 8, 0, 8);
    ctx.quadraticCurveTo(-12, 8, -14, -4);
    ctx.closePath();
    ctx.fillStyle = lv >= 6 ? '#a6ff7a' : '#57d36b';
    ctx.fill();
    // пузыри
    for (let i = 0; i < 3; i++) {
      const ph = ((t * 0.0006 + i * 0.32) % 1);
      ell(ctx, -5 + i * 5, 3 - ph * 8, 1.4, 1.4, 'rgba(255,255,255,0.8)', false);
    }
    // горлышко
    rrect(ctx, -6, -35, 12, 6, 2, '#d8cfe8', OL, 1.8);
    rrect(ctx, -4, -38, 8, 4, 1.5, '#e8cf9a', OL, 1.5);
    // блик
    line(ctx, -10, -12, -7, -1, 'rgba(255,255,255,0.65)', 2);
    ctx.restore();
  }

  B.masters_house = function (b) {
    const ctx = b.ctx, E = 7;
    groundPad(b, 'wood', 0.88);
    cottage(b, {
      fw: Math.min(b.w * 0.58, 1.55),
      fh: Math.min(b.h * 0.58, 1.55),
      h: 23,
      roof: { edge: '#2f4f8f', left: '#3f6bb0', right: '#6b9ae8' },
      roofH: 15,
      chimney: true
    });
    // вывеска с молотком
    const px = 34, py = 6;
    ell(ctx, px, py, 9, 3.5, 'rgba(0,0,0,0.16)', false);
    line(ctx, px, py, px, -34, P.woodD, 4);
    ell(ctx, px, -40, 12, 12, '#f0dfc0', OL, 2.4);
    // молоток
    ctx.save();
    ctx.translate(px, -40);
    ctx.rotate(-0.5);
    rrect(ctx, -2, -3, 4, 14, 1.5, '#8a5a2b', OL, 1.4);
    rrect(ctx, -7, -9, 14, 7, 2, '#9aa6bb', OL, 1.6);
    ctx.restore();
    // ящик с инструментами
    prism(ctx, -30, 14, 0.32, 0.32, 10, { top: P.woodL, left: P.woodD, right: P.wood }, E);
    line(ctx, -34, 11, -26, 11, '#9aa6bb', 2);
    b.topY = -70;
  };

  B.heroes_hall = function (b) {
    const ctx = b.ctx, E = 7;
    groundPad(b);
    // ступени
    cylinder(ctx, 0, -4, 46, 23, 8, { side: P.stoneM, top: P.stoneL, dark: 'rgba(0,0,0,0.12)' });
    cylinder(ctx, 0, -12, 36, 18, 8, { side: P.stoneM, top: '#e8e4d6', dark: 'rgba(0,0,0,0.12)' });
    // пьедестал
    const ped = prism(ctx, 0, 0, 0.75, 0.75, 16, { top: P.stoneL, left: P.stoneD, right: P.stoneM }, E + 13);
    const pTop = E + 29;
    // статуя
    const gold = b.lv >= 5;
    const bodyCol = gold ? P.gold : '#cfd4e2';
    const bodyD = gold ? P.goldD : '#8e95aa';
    const bodyL = gold ? P.goldL : '#e8ebf4';
    ctx.save();
    ctx.translate(0, -pTop);
    // плащ
    poly(ctx, [[-10, -3], [8, -3], [14, 18], [-14, 18]], gold ? '#e08a2a' : '#7d8fc4', OL, 2);
    // ноги
    rrect(ctx, -8, 8, 7, 12, 3, bodyD, OL, 1.8);
    rrect(ctx, 1, 8, 7, 12, 3, bodyCol, OL, 1.8);
    // торс
    rrect(ctx, -10, -14, 20, 24, 7, bodyCol, OL, 2.4);
    line(ctx, -9, -5, 9, -5, bodyD, 2);
    // голова
    ell(ctx, 0, -22, 9, 9, gold ? '#ffe6a8' : '#efdfc4', OL, 2.2);
    // шлем
    ctx.beginPath();
    ctx.arc(0, -22, 9, Math.PI, 0);
    ctx.lineTo(9, -22);
    ctx.fillStyle = bodyCol;
    ctx.fill();
    ctx.strokeStyle = OL;
    ctx.lineWidth = 2;
    ctx.stroke();
    // рога шлема
    poly(ctx, [[-8, -27], [-16, -33], [-9, -24]], P.gold, OL, 1.6);
    poly(ctx, [[8, -27], [16, -33], [9, -24]], P.gold, OL, 1.6);
    // меч поднят
    line(ctx, 13, -8, 24, -30, '#dfe7f5', 5);
    line(ctx, 13, -8, 24, -30, '#ffffff', 2);
    rrect(ctx, 10, -10, 7, 4, 1.5, P.goldD, OL, 1.2);
    // щит
    ell(ctx, -13, 0, 7, 9, gold ? P.gold : '#5b8fe8', OL, 2);
    ell(ctx, -13, 0, 3, 4, P.goldL, false);
    ctx.restore();
    // свет
    const pulse = 0.3 + Math.sin(b.t * 0.003) * 0.1;
    ctx.save();
    ctx.globalAlpha *= pulse;
    ell(ctx, 0, -pTop - 18, 34, 26, 'rgba(255,230,120,0.35)', false);
    ctx.restore();
    // жаровни
    for (const s of [-1, 1]) {
      const bx = s * 52, by = 6;
      prism(ctx, bx, by, 0.18, 0.18, 20, { top: P.stoneD, left: '#5b5568', right: '#77707f' }, E);
      ell(ctx, bx, -E - 21, 8, 4, '#3a3440', OL, 1.8);
      flame(ctx, bx, -E - 22, 13, b.t, s + 3, '#ff9a3c');
    }
    b.topY = -pTop - 60;
  };

  B.unknown = function (b) {
    const ctx = b.ctx;
    groundPad(b, 'wood');
    cottage(b, {
      roof: { edge: '#3f5fa8', left: '#3f6bb0', right: '#6b9ae8' },
      roofH: 16,
      chimney: true
    });
    b.topY = -90;
  };

  /* ============================ повреждения ============================ */
  function drawDamage(b) {
    const d = b.damaged;
    if (d > 0.14) {
      cracks(b.ctx, b.seed, 1 + d, 0.45 + d * 0.4);
      if (d > 0.4) cracks(b.ctx, b.seed + 37, 0.8 + d, 0.4 + d * 0.35);
    }
    if (d > 0.3) {
      smoke(b.ctx, -18, -34, b.t, b.seed, 0.8 + d * 0.5);
      if (d > 0.65) smoke(b.ctx, 20, -22, b.t + 900, b.seed + 3, 0.7);
    }
    if (d > 0.55) {
      // гарь на площадке
      b.ctx.save();
      b.ctx.globalAlpha *= 0.16 + d * 0.14;
      ell(b.ctx, -6, 6, 26, 13, '#221b22', false);
      ell(b.ctx, 16, 2, 15, 8, '#221b22', false);
      b.ctx.restore();
    }
  }

  /* ============================ API ============================ */
  /* 3D-спрайт из assets3d, если для этого типа/уровня есть кадр.
     Возвращает запись кадра или null (тогда нужен процедурный арт). */
  function tryDrawSprite(ctx, type, level, o) {
    const A = window.Sky && Sky.Assets;
    if (!A || typeof A.get !== 'function') return null;
    let rec = null;
    if (o.spinFrame != null && typeof A.getSpin === 'function') {
      rec = A.getSpin(type, level, o.fill, o.spinFrame, o.angle);
    }
    if (!rec) rec = A.get(type, level, o.angle, o.shape, o.mask, o.fill, o.state);
    if (!rec || !rec.img) return null;
    const w = rec.w || rec.img.naturalWidth || rec.img.width;
    const h = rec.h || rec.img.naturalHeight || rec.img.height;
    if (!w || !h) return null;
    // Индивидуальный масштаб арта: якорь (основание) остаётся на месте,
    // поэтому футпринт и тень не меняются.
    const k = SPRITE_SCALE[type] || 1;
    try {
      if (k === 1) ctx.drawImage(rec.img, -rec.ax, -rec.ay, w, h);
      else ctx.drawImage(rec.img, -rec.ax * k, -rec.ay * k, w * k, h * k);
      return rec;
    } catch (e) {
      return null;
    }
  }

  /* 3D-спрайт из assets3d, если кадр уже загружен. Иначе — процедурный арт. */

  /* Заполнение складов, когда в спрайтах нет кадров с fill: небольшой
     процедурный индикатор у переднего края основания. */
  const STORAGE_FILL_COLOR = {
    gold_barn: '#f6c945',
    ether_storage: '#c96ff0',
    mrak_storage: '#7a52c7'
  };

  function drawStorageFill(ctx, type, w, h, fill) {
    const color = STORAGE_FILL_COLOR[type];
    if (!color) return;
    const bw = Math.max(30, (w + h) * 9);
    const bh = 5;
    const x = -bw / 2;
    const y = (w + h) * TH / 4 - 6;
    const f = Math.max(0.04, Math.min(1, fill));
    ctx.save();
    ctx.globalAlpha *= 0.92;
    rrect(ctx, x, y, bw, bh, 2.5, 'rgba(20,16,28,.68)', 'rgba(0,0,0,.4)', 1);
    rrect(ctx, x + 1, y + 1, (bw - 2) * f, bh - 2, 1.6, color, false);
    ctx.restore();
  }

  function drawBuilding(ctx, o) {
    o = o || {};
    const type = o.type || 'unknown';
    const def = (window.Sky.Data && Sky.Data.buildings && Sky.Data.buildings[type]) || null;
    const isWall = type === 'wall';
    const w = isWall ? 1 : Math.max(1, o.w || (def && def.size && def.size[0]) || 3);
    const h = isWall ? 1 : Math.max(1, o.h || (def && def.size && def.size[1]) || 3);
    const lv = Math.max(1, Math.min(12, o.level || 1));
    const t = o.time || 0;
    const alpha = o.alpha == null ? 1 : o.alpha;
    const ghost = !!o.ghost;
    const dmg = Math.max(0, Math.min(1, o.damaged || 0));
    const fill = Math.max(0, Math.min(1, o.fill == null ? 0.5 : o.fill));
    const fillStep = Math.round(fill * 4);
    const tier = levelTier(lv);

    ctx.save();
    ctx.globalAlpha *= alpha * (ghost ? 0.45 : 1);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (o.selected) {
      const pulse = 0.6 + Math.sin(t * 0.005) * 0.2;
      diamond(ctx, w + 0.34, h + 0.34, 0, 0, 0.3, 'rgba(255,224,120,0.10)', false);
      diamond(ctx, w + 0.1, h + 0.1, 0, 0, 0.5, 'rgba(255,214,90,0.22)', 'rgba(255,232,140,' + pulse.toFixed(2) + ')', 5.5);
      // уголки-искры
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + t * 0.0015;
        const px = Math.cos(a) * (w + h) * 8, py = Math.sin(a) * (w + h) * 4;
        star(ctx, px, py, 3.4, 'rgba(255,240,180,0.95)', false);
      }
    }

    // Единая мягкая тень под любым зданием, поверх травяного следа.
    const has3D = !!(window.Sky && Sky.Assets && Sky.Assets.has && Sky.Assets.has(type));
    buildingShadow(ctx, w, h, { wall: type === 'wall', threeD: has3D });

    // Спрайт Blender: рисуем сразу и выходим, если кадр найден.
    const sprite = tryDrawSprite(ctx, type, lv, {
      angle: o.angle, shape: o.shape, mask: o.mask, fill: o.fill, state: o.state,
      spinFrame: o.spinFrame
    });
    if (sprite) {
      if (o.fill != null && sprite.fill == null) drawStorageFill(ctx, type, w, h, o.fill);
      if (dmg > 0.14) {
        let spriteSeed = 0;
        for (let i = 0; i < type.length; i++) spriteSeed += type.charCodeAt(i) * (i + 3);
        drawDamage({ ctx, damaged: dmg, t, seed: spriteSeed });
      }
      if (ghost) {
        ctx.save();
        ctx.globalAlpha *= 0.35;
        diamond(ctx, w, h, 0, 0, 0.2, false, '#9fd8ff', 3);
        ctx.restore();
      }
      ctx.restore();
      return true;
    }

    // У типа есть 3D-ассеты, но кадр ещё не загрузился: не рисуем старый
    // процедурный арт, чтобы не было «двойников». Остаётся мягкая тень.
    if (window.Sky && Sky.Assets && Sky.Assets.has && Sky.Assets.has(type)) {
      if (ghost) {
        ctx.save();
        ctx.globalAlpha *= 0.35;
        diamond(ctx, w, h, 0, 0, 0.2, false, '#9fd8ff', 3);
        ctx.restore();
      }
      ctx.restore();
      return false;
    }

    const b = {
      ctx, type, w, h, lv, t, damaged: dmg, ghost, selected: !!o.selected,
      tier, fill, fillStep, fillLevel: fillStep / 4,
      hm: [1, 1.06, 1.13, 1.2, 1.28][tier],
      seed: 0,
      // У типов с 3D-спрайтами бежевая подложка не нужна даже в фолбэке.
      noPad: !!(window.Sky && Sky.Assets && Sky.Assets.has && Sky.Assets.has(type))
    };
    for (let i = 0; i < type.length; i++) b.seed += type.charCodeAt(i) * (i + 3);
    drawLevelRing(b);
    (B[type] || B.unknown)(b);
    drawLevelMarks(b);
    drawDamage(b);

    if (ghost) {
      // мягкий голубой контур для призрака
      ctx.save();
      ctx.globalAlpha *= 0.35;
      diamond(ctx, w, h, 0, 0, 0.2, false, '#9fd8ff', 3);
      ctx.restore();
    }
    ctx.restore();
    return false;
  }

  /* ======================== превью для магазина ======================== */
  const thumbCache = new Map();

  function buildThumb(type, level, w, h) {
    const OS = 560;
    const off = document.createElement('canvas');
    off.width = OS; off.height = OS;
    const octx = off.getContext('2d');
    octx.translate(OS / 2, OS * 0.74);
    drawBuilding(octx, { type, level, w, h, time: 1800 });
    let minX = OS, minY = OS, maxX = 0, maxY = 0;
    try {
      const data = octx.getImageData(0, 0, OS, OS).data;
      for (let y = 0; y < OS; y += 2) {
        for (let x = 0; x < OS; x += 2) {
          if (data[(y * OS + x) * 4 + 3] > 8) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
    } catch (e) {
      minX = 0; minY = 0; maxX = OS - 1; maxY = OS - 1;
    }
    if (maxX <= minX || maxY <= minY) { minX = 0; minY = 0; maxX = OS - 1; maxY = OS - 1; }
    minX = Math.max(0, minX - 6); minY = Math.max(0, minY - 6);
    maxX = Math.min(OS - 1, maxX + 6); maxY = Math.min(OS - 1, maxY + 6);
    return { canvas: off, x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  Art.buildingThumb = function (canvas, type, level) {
    if (!canvas) return;
    type = type || 'unknown';
    const def = (window.Sky.Data && Sky.Data.buildings && Sky.Data.buildings[type]) || null;
    const size = (def && def.size) || [3, 3];
    const w = Math.max(1, size[0] || 3), h = Math.max(1, size[1] || 3);
    const lv = Math.max(1, level || 1);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = canvas.clientWidth || canvas.width || 128;
    const ch = canvas.clientHeight || canvas.height || 128;
    if (!cw || !ch) return;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    // круглая подложка
    const R = Math.min(cw, ch) * 0.47;
    const cxp = cw / 2, cyp = ch / 2;
    const g = ctx.createRadialGradient(cxp - R * 0.3, cyp - R * 0.4, R * 0.2, cxp, cyp, R);
    g.addColorStop(0, '#f4f9ff');
    g.addColorStop(0.7, '#dbe9fb');
    g.addColorStop(1, '#c3d8f2');
    ctx.beginPath();
    ctx.arc(cxp, cyp, R, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cxp, cyp, R, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(80,110,150,0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // облачка-точки
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ell(ctx, cxp - R * 0.45, cyp - R * 0.45, R * 0.12, R * 0.06, 'rgba(255,255,255,0.75)', false);
    ell(ctx, cxp + R * 0.4, cyp - R * 0.55, R * 0.08, R * 0.045, 'rgba(255,255,255,0.6)', false);

    const key = type + '|' + lv + '|' + w + '|' + h;
    let rec = thumbCache.get(key);
    if (!rec) {
      rec = buildThumb(type, lv, w, h);
      if (thumbCache.size > 80) thumbCache.delete(thumbCache.keys().next().value);
      thumbCache.set(key, rec);
    }
    const scale = Math.min((cw * 0.84) / rec.w, (ch * 0.84) / rec.h);
    const dw = rec.w * scale, dh = rec.h * scale;
    ctx.drawImage(rec.canvas, rec.x, rec.y, rec.w, rec.h, cxp - dw / 2, cyp - dh / 2 + ch * 0.015, dw, dh);
  };

  Art._drawBuilding = drawBuilding;
  Art.drawGrassTrail = grassTrail;
  Art.drawScaffold = drawScaffold;
  Art.drawObstacle = drawObstacle;
  Art.util = {
    clamp, lerp, lp, poly, ell, rrect, capsule, line, star, glow,
    flame, coin, nugget, isoPts, diamond, prism, cylinder, hipRoof, coneRoof,
    quadLines, edgeDir, doorIso, windowIso, roundWindow, flag
  };
  Art.drawBuilding = drawBuilding;
  if (window.Sky && Sky.Bus) {
    Sky.Bus.on('assets:item', () => { thumbCache.clear(); });
  }
})();
