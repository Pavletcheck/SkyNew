/* SkyNew — процедурный арт ловушек. Подключать после js/art/buildings.js. */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  const Art = (Sky.Art = Sky.Art || {});
  const TAU = Math.PI * 2;

  function rrect(ctx, x, y, w, h, r) {
    if (ctx.roundRect) {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function shadow(ctx) {
    ctx.save();
    ctx.globalAlpha *= 0.26;
    ctx.fillStyle = '#172018';
    ctx.beginPath();
    ctx.ellipse(0, 0, 25, 10, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function diamond(ctx, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(32, 0);
    ctx.lineTo(0, 16);
    ctx.lineTo(-32, 0);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
  }

  function spark(ctx, x, y, r, color) {
    ctx.save();
    ctx.strokeStyle = color || '#fff7be';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + (i - 1) * 0.85;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * 0.25, y + Math.sin(a) * r * 0.25);
      ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMushroom(ctx, lv, t) {
    const bob = Math.sin(t * 0.004) * 1.2;
    // травяная кочка
    ctx.fillStyle = '#5f9a45';
    ctx.strokeStyle = '#2f5228';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, -2, 22, 9, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();

    // ножка
    ctx.fillStyle = '#f6e6c8';
    ctx.strokeStyle = '#6e4e32';
    ctx.lineWidth = 2;
    rrect(ctx, -6, -22 + bob, 12, 20, 5);
    ctx.fill();
    ctx.stroke();

    // шляпка
    const cap = ctx.createLinearGradient(0, -42 + bob, 0, -19 + bob);
    cap.addColorStop(0, '#ff8d68');
    cap.addColorStop(1, '#d94b36');
    ctx.fillStyle = cap;
    ctx.strokeStyle = '#70251e';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-23, -20 + bob);
    ctx.quadraticCurveTo(-20, -46 + bob, 0, -48 + bob);
    ctx.quadraticCurveTo(20, -46 + bob, 23, -20 + bob);
    ctx.quadraticCurveTo(0, -12 + bob, -23, -20 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // пятнышки
    ctx.fillStyle = '#fff3d6';
    const spots = [[-11, -31, 4], [6, -38, 3.4], [13, -26, 3], [-2, -24, 2.6]];
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      ctx.beginPath();
      ctx.ellipse(s[0], s[1] + bob, s[2], s[2] * 0.75, 0.2, 0, TAU);
      ctx.fill();
    }

    // глазки
    ctx.fillStyle = '#3a2418';
    ctx.beginPath();
    ctx.arc(-6, -30 + bob, 1.7, 0, TAU);
    ctx.arc(5, -30 + bob, 1.7, 0, TAU);
    ctx.fill();

    if (lv >= 4) spark(ctx, 18, -38 + bob, 8, '#ffd46a');
  }

  function drawSpring(ctx, lv, t) {
    // тёмная ямка
    diamond(ctx, 'rgba(38,52,30,0.42)', null);
    ctx.fillStyle = '#3b2b20';
    ctx.strokeStyle = '#241913';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, -3, 17, 8, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();

    // шипы
    const sway = Math.sin(t * 0.005) * 0.05;
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.translate((i - 1) * 9, -5);
      ctx.rotate((i - 1) * 0.18 + sway);
      ctx.fillStyle = i === 1 ? '#f2e6c9' : '#d8c69f';
      ctx.strokeStyle = '#5f4a2c';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-4, 2);
      ctx.lineTo(0, -18 - (i === 1 ? 5 : 0));
      ctx.lineTo(4, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // листики по краю
    ctx.fillStyle = '#76b858';
    ctx.strokeStyle = '#35602a';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 2; i++) {
      const sx = i === 0 ? -19 : 17;
      ctx.beginPath();
      ctx.ellipse(sx, -3, 6, 3, i === 0 ? 0.5 : -0.5, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    if (lv >= 4) spark(ctx, 0, -28, 8, '#ffe28a');
  }

  function drawIcicle(ctx, lv, t) {
    const bob = Math.sin(t * 0.0035) * 1.5;
    // морозная подложка
    ctx.fillStyle = 'rgba(157,226,255,0.24)';
    ctx.strokeStyle = 'rgba(120,200,240,0.55)';
    ctx.lineWidth = 1.5;
    diamond(ctx, 'rgba(157,226,255,0.2)', 'rgba(120,200,240,0.5)');

    // облачко
    ctx.fillStyle = '#e8f7ff';
    ctx.strokeStyle = '#6ea9c9';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-9, -21 + bob, 8, 0, TAU);
    ctx.arc(2, -27 + bob, 10, 0, TAU);
    ctx.arc(12, -19 + bob, 7, 0, TAU);
    ctx.arc(1, -16 + bob, 8, 0, TAU);
    ctx.fill();
    ctx.stroke();

    // сосулька
    const grad = ctx.createLinearGradient(0, -24 + bob, 0, 2 + bob);
    grad.addColorStop(0, '#e8fbff');
    grad.addColorStop(0.55, '#8fe4ff');
    grad.addColorStop(1, '#3d9fd4');
    ctx.fillStyle = grad;
    ctx.strokeStyle = '#2f6f95';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-7, -20 + bob);
    ctx.lineTo(7, -20 + bob);
    ctx.lineTo(2, 2 + bob);
    ctx.lineTo(-2, 2 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // разряд
    ctx.strokeStyle = 'rgba(255,250,170,0.9)';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(12, -24 + bob);
    ctx.lineTo(17, -17 + bob);
    ctx.lineTo(12, -14 + bob);
    ctx.lineTo(18, -7 + bob);
    ctx.stroke();
    if (lv >= 4) spark(ctx, -16, -30 + bob, 9, '#c9f4ff');
  }

  function drawTar(ctx, lv, t) {
    // лужа
    const puddle = ctx.createRadialGradient(-6, -4, 3, 0, 0, 26);
    puddle.addColorStop(0, '#6b5578');
    puddle.addColorStop(0.55, '#3d2e47');
    puddle.addColorStop(1, '#241c2c');
    ctx.fillStyle = puddle;
    ctx.strokeStyle = '#1a1420';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, -1, 26, 12, -0.08, 0, TAU);
    ctx.fill();
    ctx.stroke();

    // блик
    ctx.save();
    ctx.globalAlpha *= 0.55;
    ctx.strokeStyle = '#b39cc9';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(-5, -3, 12, 4.5, -0.15, Math.PI * 1.05, Math.PI * 1.7);
    ctx.stroke();
    ctx.restore();

    // пузыри
    const phases = [0, 1.7, 3.2, 4.6];
    for (let i = 0; i < phases.length; i++) {
      const ph = (t * 0.0011 + phases[i]) % 3;
      const x = (i - 1.5) * 10;
      const y = -3 - (i % 2) * 3;
      const r = 2.5 + ph * 1.2;
      ctx.save();
      ctx.globalAlpha *= Math.max(0, 0.85 - ph * 0.25);
      ctx.fillStyle = '#7d628f';
      ctx.strokeStyle = '#241c2c';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(x + Math.sin(ph + i) * 1.4, y - ph * 3.2, r, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // маленькие капли вокруг
    ctx.fillStyle = '#33253d';
    ctx.beginPath();
    ctx.ellipse(-27, 4, 4, 2, -0.2, 0, TAU);
    ctx.ellipse(25, 3, 3.4, 1.8, 0.2, 0, TAU);
    ctx.fill();
  }

  function drawGeyser(ctx, lv, t) {
    // каменная воронка / жерло
    diamond(ctx, 'rgba(102,217,232,0.16)', 'rgba(96,210,225,0.5)');
    ctx.fillStyle = '#5c6f6e';
    ctx.strokeStyle = '#2c3b3c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, -3, 20, 8.5, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#223133';
    ctx.beginPath();
    ctx.ellipse(0, -4, 12, 5.2, 0, 0, TAU);
    ctx.fill();

    // струя воды: высота плавно пульсирует
    const pulse = 0.72 + 0.28 * Math.sin(t * 0.0045);
    const h = 30 + lv * 2.5;
    const jet = ctx.createLinearGradient(0, -4, 0, -h * pulse);
    jet.addColorStop(0, '#eaffff');
    jet.addColorStop(0.45, '#8be9f4');
    jet.addColorStop(1, 'rgba(102,217,232,0.15)');
    ctx.fillStyle = jet;
    ctx.strokeStyle = 'rgba(220,255,255,0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-7, -4);
    ctx.quadraticCurveTo(-10, -h * pulse * 0.55, -4, -h * pulse);
    ctx.quadraticCurveTo(0, -h * pulse - 5, 4, -h * pulse);
    ctx.quadraticCurveTo(10, -h * pulse * 0.55, 7, -4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // брызги и пар
    for (let i = 0; i < 4; i++) {
      const ph = ((t * 0.0013 + i * 0.27) % 1 + 1) % 1;
      const a = -1.1 + i * 0.72;
      const bx = Math.cos(a) * (8 + ph * 13);
      const by = -h * pulse + Math.sin(a) * 8 - ph * 14;
      ctx.globalAlpha *= 0.9 - ph * 0.55;
      ctx.fillStyle = i % 2 ? '#d8fbff' : '#a8eef6';
      ctx.beginPath();
      ctx.arc(bx, by, 3.2 - ph * 1.4, 0, TAU);
      ctx.fill();
      ctx.globalAlpha /= 0.9 - ph * 0.55;
    }

    // каменные глыбы по краю
    ctx.fillStyle = '#829593';
    ctx.strokeStyle = '#354544';
    ctx.lineWidth = 1.5;
    const rocks = [[-18, 2, 5, 3.4], [17, 1, 4.6, 3], [-11, 5, 3.6, 2.6], [11, 5, 4, 2.8]];
    for (let i = 0; i < rocks.length; i++) {
      const r = rocks[i];
      ctx.beginPath();
      ctx.ellipse(r[0], r[1], r[2], r[3], i * 0.4, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    if (lv >= 4) spark(ctx, 15, -h * pulse, 9, '#c9fbff');
  }

  function drawWeb(ctx, lv, t) {
    // светлая подложка-паутина
    diamond(ctx, 'rgba(185,165,232,0.2)', 'rgba(150,125,205,0.55)');
    const cx = 0, cy = -5;
    const R = 22 + lv * 1.2;
    const spokes = 8;
    ctx.save();
    ctx.strokeStyle = 'rgba(236,230,255,0.9)';
    ctx.lineWidth = 1.3;
    ctx.lineCap = 'round';

    // радиальные нити
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * TAU + Math.PI / spokes;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R * 0.62);
      ctx.stroke();
    }

    // кольца сети
    ctx.strokeStyle = 'rgba(220,210,248,0.72)';
    for (let ring = 1; ring <= 3; ring++) {
      const rr = R * (ring / 3.4);
      ctx.beginPath();
      for (let i = 0; i <= spokes; i++) {
        const a = (i / spokes) * TAU + Math.PI / spokes;
        const sag = 1 - 0.09 * Math.sin(i * 2.1 + t * 0.0012);
        const x = cx + Math.cos(a) * rr * sag;
        const y = cy + Math.sin(a) * rr * 0.62 * sag;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // росинки
    ctx.fillStyle = 'rgba(240,250,255,0.9)';
    const dew = [[-12, -9], [9, -15], [15, 1], [-7, 4], [2, -4]];
    for (let i = 0; i < dew.length; i++) {
      ctx.beginPath();
      ctx.arc(dew[i][0], dew[i][1] + Math.sin(t * 0.003 + i) * 0.7, 1.7, 0, TAU);
      ctx.fill();
    }

    // паучок на нижней нити
    if (lv >= 2) {
      const sx = Math.sin(t * 0.0018) * 9;
      const sy = 7 + Math.cos(t * 0.0018) * 1.4;
      ctx.strokeStyle = '#312643';
      ctx.fillStyle = '#4a3763';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 4; i++) {
        const a = 0.5 + i * 0.55;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + Math.cos(a) * 6, sy + Math.sin(a) * 4);
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - Math.cos(a) * 6, sy + Math.sin(a) * 4);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(sx, sy, 3, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    if (lv >= 4) spark(ctx, -17, -22, 8, '#e9ddff');
  }

  const DRAW = {
    trap_mushroom: drawMushroom,
    trap_spring: drawSpring,
    trap_icicle: drawIcicle,
    trap_tar: drawTar,
    trap_geyser: drawGeyser,
    trap_web: drawWeb
  };

  /* Отрисовка ловушки в локальных координатах клетки (центр клетки = 0,0). */
  Art.drawTrap = function (ctx, type, level, opts) {
    opts = opts || {};
    if (!ctx) return;
    const fn = DRAW[type] || DRAW.trap_mushroom;
    const lv = Math.max(1, Math.min(5, level || 1));
    const t = opts.time == null ? 0 : opts.time;
    const fade = opts.fade == null ? 1 : Math.max(0, Math.min(1, opts.fade));

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.globalAlpha *= fade;

    if (opts.selected) {
      const pulse = 0.55 + 0.35 * Math.sin(t * 0.005);
      ctx.save();
      ctx.globalAlpha *= pulse;
      diamond(ctx, 'rgba(255,224,120,0.22)', 'rgba(255,240,170,0.9)');
      ctx.restore();
    }

    shadow(ctx);

    if (opts.scale && opts.scale !== 1) {
      ctx.save();
      ctx.scale(opts.scale, opts.scale);
      fn(ctx, lv, t);
      ctx.restore();
    } else {
      fn(ctx, lv, t);
    }

    if (opts.used) {
      // короткая вспышка после срабатывания
      ctx.save();
      ctx.globalAlpha *= Math.max(0, fade) * 0.85;
      const r = 18 + (1 - fade) * 26;
      ctx.strokeStyle = type === 'trap_icicle' ? '#bff0ff' : type === 'trap_tar' ? '#b79acb' : type === 'trap_geyser' ? '#aef7ff' : type === 'trap_web' ? '#e4d6ff' : '#ffd977';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, -2, r, r * 0.5, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  };

  /* Иконка-превью для магазина и карточки. */
  Art.trapThumb = function (canvas, type, level) {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = canvas.clientWidth || canvas.parentElement && canvas.parentElement.clientWidth || 128;
    const ch = canvas.clientHeight || canvas.parentElement && canvas.parentElement.clientHeight || 128;
    if (!cw || !ch) return;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const cx = cw / 2, cy = ch / 2;
    const R = Math.min(cw, ch) * 0.47;
    const g = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.4, R * 0.2, cx, cy, R);
    g.addColorStop(0, '#f4f9ff');
    g.addColorStop(0.7, '#dbe9fb');
    g.addColorStop(1, '#c3d8f2');
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.strokeStyle = 'rgba(80,110,150,0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy + ch * 0.12);
    ctx.scale(Math.min(cw, ch) / 150, Math.min(cw, ch) / 150);
    Art.drawTrap(ctx, type, level || 1, { time: 1800 });
    ctx.restore();
  };
})();
