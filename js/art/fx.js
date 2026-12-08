/* SkyNew — снаряды, взрывы, всплывающий текст, частицы */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  const Art = (Sky.Art = Sky.Art || {});
  const U = Art.util;
  const poly = U.poly, ell = U.ell, line = U.line, rrect = U.rrect;

  const MAX = 300;
  const items = [];

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function push(it) {
    if (items.length >= MAX) items.splice(0, items.length - MAX + 1);
    items.push(it);
  }
  function rnd() { return Math.random(); }

  /* ============================ добавление ============================ */
  function add(kind, x, y, opts) {
    opts = opts || {};
    const life = opts.life || 0.5;
    if (kind === 'puff' || kind === 'smoke' || kind === 'dust' || kind === 'fire' || kind === 'spark' ||
        kind === 'star' || kind === 'coin' || kind === 'heal' || kind === 'debris' || kind === 'ring') {
      const sp = opts.speed == null ? 30 : opts.speed;
      const ang = opts.angle == null ? Math.random() * Math.PI * 2 : opts.angle;
      push({
        kind: 'part', p: kind, x, y, t: 0, life,
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - (opts.rise || 0),
        grav: opts.grav == null ? 0 : opts.grav,
        size: opts.size || 6,
        color: opts.color || null,
        rot: Math.random() * 6.28,
        vr: (Math.random() - 0.5) * 6
      });
      return;
    }
    // неизвестный вид — маленькая искра
    add('spark', x, y, opts);
  }

  function projectile(kind, from, to, speed, opts) {
    opts = opts || {};
    const sx = from.x, sy = from.y, ex = to.x, ey = to.y;
    const dx = ex - sx, dy = ey - sy;
    const dist = Math.hypot(dx, dy) || 1;
    const sp = Math.max(40, speed || 520);
    const arc = opts.arc == null
      ? (kind === 'stone' ? Math.min(70, dist * 0.22)
        : kind === 'cannonball' ? Math.min(26, dist * 0.1)
          : kind === 'fireball' ? 8 : 0)
      : opts.arc;
    push({
      kind: 'proj', p: kind, sx, sy, ex, ey, x: sx, y: sy,
      t: 0, life: dist / sp, dist, arc,
      ang: Math.atan2(dy, dx),
      spin: 0,
      scale: opts.scale || 1
    });
  }

  function explosion(x, y, radius, color) {
    const r = Math.max(10, radius || 40);
    const base = color || '#ffb347';
    const puffs = [];
    const n = 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd() * 0.5;
      puffs.push({
        a,
        d: 0.25 + rnd() * 0.72,
        r: 0.26 + rnd() * 0.24,
        c: i % 3,
        bob: rnd() * 6.28
      });
    }
    const sparks = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rnd() * 0.4;
      sparks.push({ a, d: 0.55 + rnd() * 0.85, s: 0.07 + rnd() * 0.05 });
    }
    push({ kind: 'boom', x, y, r, color: base, t: 0, life: 0.45, puffs, sparks });
  }

  function text(x, y, str, color) {
    if (str == null) return;
    push({ kind: 'text', x, y, str: String(str), color: color || '#ffe08a', t: 0, life: 0.9 });
  }

  /* ============================ обновление ============================ */
  function update(dt) {
    dt = clamp(dt || 0, 0, 0.1);
    let n = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      it.t += dt;
      let dead = false;
      if (it.kind === 'proj') {
        const f = clamp(it.t / it.life, 0, 1);
        it.x = it.sx + (it.ex - it.sx) * f;
        it.y = it.sy + (it.ey - it.sy) * f;
        it.spin += dt * 10;
        if (it.arc) it.y -= Math.sin(f * Math.PI) * it.arc;
        if (f >= 1) dead = true;
      } else if (it.kind === 'part') {
        it.vy += it.grav * dt;
        it.x += it.vx * dt;
        it.y += it.vy * dt;
        it.rot += it.vr * dt;
        if (it.t >= it.life) dead = true;
      } else {
        if (it.t >= it.life) dead = true;
      }
      if (!dead) items[n++] = it;
    }
    items.length = n;
  }

  /* ============================ рисование ============================ */
  function drawProjectile(ctx, it) {
    const f = clamp(it.t / it.life, 0, 1);
    const x = it.x, y = it.y;
    const s = it.scale;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(it.ang);
    ctx.scale(s, s);
    if (it.p === 'cannonball') {
      // хвост
      ctx.globalAlpha = 0.2;
      line(ctx, -20, 0, -8, 0, '#4a4458', 3);
      ell(ctx, -13, 0, 5, 5, '#4a4458', false);
      ctx.globalAlpha = 1;
      ell(ctx, 0, 0, 6.2, 6.2, '#2d3440', '#151a22', 1.8);
      ell(ctx, -1.6, -1.8, 1.9, 1.7, 'rgba(255,255,255,0.5)', false);
    } else if (it.p === 'arrow') {
      line(ctx, -22, 0, 9, 0, '#b98a52', 2.8);
      poly(ctx, [[15, 0], [7, -4], [7, 4]], '#dfe7f5', '#2b2338', 1.3);
      poly(ctx, [[-23, 0], [-17, -4.6], [-13, 0], [-17, 4.6]], '#e5533d', false);
    } else if (it.p === 'rocket') {
      rrect(ctx, -10, -5, 20, 10, 5, '#e8ecf5', '#2b2338', 1.8);
      poly(ctx, [[10, -5], [17, 0], [10, 5]], '#e5533d', '#2b2338', 1.4);
      // пламя
      const fl = 9 + Math.sin(it.spin * 4) * 3;
      poly(ctx, [[-10, -3.4], [-10 - fl, 0], [-10, 3.4]], '#ffb04a', false);
      poly(ctx, [[-10, -1.8], [-10 - fl * 0.6, 0], [-10, 1.8]], '#ffe08a', false);
    } else if (it.p === 'fireball') {
      ctx.globalAlpha = 0.2;
      ell(ctx, -16, 0, 11, 7, '#ff6a2a', false);
      ctx.globalAlpha = 0.35;
      ell(ctx, -10, 0, 9, 6, '#ff9a3c', false);
      ctx.globalAlpha = 1;
      ell(ctx, 0, 0, 10, 10, '#ff8a2b', false);
      ell(ctx, 1, -1, 6.5, 6.5, '#ffd25a', false);
      ell(ctx, 1.5, -1.5, 3.2, 3.2, '#fff8d0', false);
    } else if (it.p === 'stone') {
      ctx.rotate(it.spin);
      poly(ctx, [[-8, -6], [0, -9], [8, -5], [9, 3], [2, 8], [-7, 6], [-9, 0]], '#8e97a8', '#2b2338', 1.8);
      poly(ctx, [[-3, -3], [2, -4], [3, 1], [-2, 2]], '#aab2c4', false);
    } else if (it.p === 'ice') {
      poly(ctx, [[-9, 0], [0, -7], [8, 0], [0, 7]], '#bfeaff', '#2b2338', 1.5);
      poly(ctx, [[0, -7], [0, 7], [-9, 0]], '#8fd8f5', false);
      ctx.globalAlpha = 0.3;
      ell(ctx, -12, 0, 8, 5, '#bfeaff', false);
    } else if (it.p === 'bolt') {
      // молния: зигзаг от старта к текущей точке
      const back = -Math.min(80, Math.sqrt((it.x - it.sx) * (it.x - it.sx) + (it.y - it.sy) * (it.y - it.sy)) + 18);
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.moveTo(back, 0);
      for (let i = 1; i <= 5; i++) {
        const px = back + (-back) * (i / 5);
        const py = (i === 5 ? 0 : Math.sin(it.spin * 6 + i * 2.3) * 5);
        ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#9fe8ff';
      ctx.lineWidth = 9;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(back, 0);
      for (let i = 1; i <= 5; i++) {
        const px = back + (-back) * (i / 5);
        const py = (i === 5 ? 0 : Math.sin(it.spin * 6 + i * 2.3) * 5);
        ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#9fe8ff';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ell(ctx, 0, 0, 4.5, 4.5, '#e8fbff', false);
    } else if (it.p === 'bones') {
      // Костяной снаряд: маленький череп.
      ctx.rotate(Math.sin(it.spin) * 0.25);
      ell(ctx, 0, 0, 7, 6.5, '#f2edde', '#3c3428', 1.5);
      ell(ctx, -2.4, -1, 1.5, 1.5, '#2b303b', false);
      ell(ctx, 2.4, -1, 1.5, 1.5, '#2b303b', false);
      poly(ctx, [[-2, 3], [0, 5], [2, 3]], '#2b303b', false);
    } else if (it.p === 'bats') {
      // Ночные крылья: тёмный силуэт с машущими крыльями.
      const flap = Math.sin(it.spin * 3) * 3;
      poly(ctx, [[0, 0], [-13, -5 - flap], [-9, 2], [-15, 4], [-3, 4]], '#3b2f52', '#1f1830', 1.2);
      poly(ctx, [[0, 0], [13, -5 - flap], [9, 2], [15, 4], [3, 4]], '#3b2f52', '#1f1830', 1.2);
      ell(ctx, 0, 1, 3.2, 4.2, '#5a4a72', '#1f1830', 1);
      ell(ctx, -1, -0.5, 0.8, 0.8, '#ff6b6b', false);
      ell(ctx, 1, -0.5, 0.8, 0.8, '#ff6b6b', false);
    } else if (it.p === 'double') {
      // Двойник: полупрозрачный силуэт-искра.
      ctx.globalAlpha *= 0.72;
      ell(ctx, 0, 0, 8, 8, '#d9c4ff', '#5b3f8a', 1.6);
      ell(ctx, 0, -7, 4, 4, '#f2eaff', '#5b3f8a', 1.2);
      ctx.globalAlpha *= 0.5;
      ell(ctx, -6, 2, 5, 7, '#c9a6ff', false);
    } else if (it.p === 'tailwind') {
      // Попутный ветер: белый серп-поток.
      ctx.strokeStyle = '#e8fbff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(-2, 0, 10, -1.1, 1.1);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(2, 0, 13, -0.8, 0.8);
      ctx.stroke();
    } else {
      ell(ctx, 0, 0, 5, 5, '#f6c945', false);
    }
    ctx.restore();
  }

  function drawBoom(ctx, it) {
    const p = clamp(it.t / it.life, 0, 1);
    const alpha = 1 - p;
    const r = it.r;
    ctx.save();
    // вспышка
    if (p < 0.45) {
      ctx.globalAlpha = (1 - p / 0.45) * 0.65;
      ctx.fillStyle = it.color;
      ctx.beginPath();
      ctx.arc(it.x, it.y, r * (0.34 + p * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = (1 - p / 0.45) * 0.75;
      ctx.fillStyle = '#fff1b8';
      ctx.beginPath();
      ctx.arc(it.x, it.y, r * (0.2 + p * 0.28), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = (1 - p / 0.45) * 0.85;
      ctx.fillStyle = '#fffdf0';
      ctx.beginPath();
      ctx.arc(it.x, it.y, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
    }
    // пушистые клубы
    for (let i = 0; i < it.puffs.length; i++) {
      const pf = it.puffs[i];
      const dist = r * pf.d * (0.35 + p * 0.85);
      const px = it.x + Math.cos(pf.a) * dist;
      const py = it.y + Math.sin(pf.a) * dist * 0.7 - p * r * 0.12;
      const pr = r * pf.r * (0.5 + p * 0.95);
      ctx.globalAlpha = alpha * (0.9 - pf.c * 0.08);
      ctx.fillStyle = pf.c === 0 ? it.color : (pf.c === 1 ? '#ffb347' : '#ffd25a');
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    // искры
    for (let i = 0; i < it.sparks.length; i++) {
      const sp = it.sparks[i];
      const dist = r * sp.d * (0.4 + p * 1.5);
      const px = it.x + Math.cos(sp.a) * dist;
      const py = it.y + Math.sin(sp.a) * dist * 0.75;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = i % 3 === 0 ? '#fff8d0' : it.color;
      ctx.beginPath();
      ctx.arc(px, py, r * sp.s * (1 - p * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
    // кольцо
    if (p < 0.55) {
      ctx.globalAlpha = (1 - p / 0.55) * 0.5;
      ctx.strokeStyle = '#fff4d6';
      ctx.lineWidth = 3 * (1 - p);
      ctx.beginPath();
      ctx.ellipse(it.x, it.y, r * (0.5 + p * 1.1), r * (0.3 + p * 0.65), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawPart(ctx, it) {
    const p = clamp(it.t / it.life, 0, 1);
    const alpha = 1 - p;
    const sz = it.size;
    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.rotate(it.rot);
    if (it.p === 'spark') {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = it.color || '#ffe08a';
      const s = sz * (1 - p * 0.5);
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.3, 0);
      ctx.lineTo(0, s);
      ctx.lineTo(-s * 0.3, 0);
      ctx.closePath();
      ctx.fill();
    } else if (it.p === 'star') {
      ctx.globalAlpha = alpha;
      const s = sz;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        const rr = i % 2 ? s * 0.38 : s;
        const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = it.color || '#ffd25a';
      ctx.fill();
    } else if (it.p === 'coin') {
      ctx.globalAlpha = alpha;
      const w = Math.abs(Math.cos(it.rot * 1.6)) * sz + sz * 0.25;
      ctx.beginPath();
      ctx.ellipse(0, 0, w, sz, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#f6c945';
      ctx.fill();
      ctx.strokeStyle = '#c48f1c';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      if (w > sz * 0.5) {
        ctx.beginPath();
        ctx.arc(0, 0, sz * 0.45, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffe48f';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    } else if (it.p === 'heal') {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = it.color || '#8fe6a0';
      ctx.lineWidth = Math.max(2, sz * 0.45);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -sz); ctx.lineTo(0, sz);
      ctx.moveTo(-sz, 0); ctx.lineTo(sz, 0);
      ctx.stroke();
    } else if (it.p === 'fire') {
      ctx.globalAlpha = alpha * 0.95;
      const s = sz * (1 - p * 0.6);
      ctx.beginPath();
      ctx.moveTo(0, s);
      ctx.quadraticCurveTo(-s * 0.8, 0, 0, -s);
      ctx.quadraticCurveTo(s * 0.8, 0, 0, s);
      ctx.fillStyle = it.color || '#ff9a3c';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, s * 0.2, s * 0.35, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd25a';
      ctx.fill();
    } else if (it.p === 'puff' || it.p === 'smoke' || it.p === 'dust') {
      const grow = it.p === 'puff' ? (0.6 + p * 1.1) : (0.7 + p * 1.4);
      ctx.globalAlpha = alpha * (it.p === 'smoke' ? 0.35 : it.p === 'dust' ? 0.5 : 0.55);
      ctx.fillStyle = it.color || (it.p === 'dust' ? '#b39068' : '#e8e2d8');
      ctx.beginPath();
      ctx.arc(0, 0, sz * grow, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = alpha * 0.25;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-sz * 0.2, -sz * 0.25, sz * grow * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (it.p === 'ring') {
      ctx.globalAlpha = alpha * 0.6;
      ctx.strokeStyle = it.color || '#ffe08a';
      ctx.lineWidth = 3 * (1 - p);
      ctx.beginPath();
      ctx.ellipse(0, 0, sz * (0.4 + p * 2), sz * (0.25 + p * 1.2), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // debris
      ctx.globalAlpha = alpha;
      ctx.fillStyle = it.color || '#9aa6bb';
      ctx.fillRect(-sz * 0.5, -sz * 0.5, sz, sz);
    }
    ctx.restore();
  }

  function drawText(ctx, it) {
    const p = clamp(it.t / it.life, 0, 1);
    const rise = 42 * (p < 0.25 ? p * 2 : 0.5 + (p - 0.25) * 0.66);
    let sc = 1;
    if (p < 0.16) sc = 0.55 + (p / 0.16) * 0.55;
    else if (p < 0.3) sc = 1.1 - ((p - 0.16) / 0.14) * 0.1;
    const alpha = p > 0.6 ? 1 - (p - 0.6) / 0.4 : 1;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(it.x, it.y - rise);
    ctx.scale(sc, sc);
    ctx.font = 'bold 22px "Segoe UI", Roboto, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#2b2338';
    ctx.strokeText(it.str, 0, 0);
    ctx.fillStyle = it.color;
    ctx.fillText(it.str, 0, 0);
    ctx.restore();
  }

  function draw(ctx) {
    if (!ctx) return;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.kind === 'proj') drawProjectile(ctx, it);
      else if (it.kind === 'boom') drawBoom(ctx, it);
      else if (it.kind === 'text') drawText(ctx, it);
      else drawPart(ctx, it);
    }
    ctx.restore();
  }

  function clear() {
    items.length = 0;
  }

  Art.FX = {
    add,
    projectile,
    explosion,
    text,
    update,
    draw,
    clear,
    get count() { return items.length; },
    debug() {
      const out = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        out.push({ k: it.kind, p: it.p, x: Math.round(it.x), y: Math.round(it.y), t: +it.t.toFixed(2), life: it.life });
      }
      return out;
    }
  };
})();
