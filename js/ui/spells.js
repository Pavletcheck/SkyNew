/* SkyNew — заклинания: варка в деревне и карточки в бою */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;
  const TAU = Math.PI * 2;

  function icon(id, cls) { return UI._icon ? UI._icon(id, cls) : ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* ignore */ }
  }
  function fmt(n) {
    try { if (Sky.State && Sky.State.formatNumber) return Sky.State.formatNumber(n); } catch (e) { /* ignore */ }
    return String(Math.round(n || 0));
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.ceil(sec || 0));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    if (m > 0) return m + 'м ' + s + 'с';
    return s + 'с';
  }
  function store() { return (Sky.State && Sky.State.game) || null; }
  function defs() { return (Sky.Data && Sky.Data.spells) || {}; }
  function thName() {
    const d = Sky.Data && Sky.Data.buildings && Sky.Data.buildings.townhall;
    return (d && d.name) || 'Цитадель';
  }
  function spellList() {
    const all = defs();
    const out = [];
    for (const id in all) {
      const d = all[id];
      if (!d) continue;
      if (spellFilter && d.levels && d.levels[0] && d.levels[0].currency !== spellFilter) continue;
      out.push(d);
    }
    out.sort(function (a, b) {
      const ua = a.unlockTH || 1;
      const ub = b.unlockTH || 1;
      if (ua !== ub) return ua - ub;
      return String(a.name || a.id).localeCompare(String(b.name || b.id), 'ru');
    });
    return out;
  }

  /* ================= рисовалки иконок ================= */
  function mix(hex, amt) {
    if (typeof hex !== 'string' || hex.charAt(0) !== '#' || hex.length < 7) return hex || '#8a6ad0';
    const n = parseInt(hex.slice(1, 7), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.max(0, Math.min(255, r + amt));
    g = Math.max(0, Math.min(255, g + amt));
    b = Math.max(0, Math.min(255, b + amt));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function drawSymbol(ctx, id) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (id === 'lightning') {
      ctx.beginPath();
      ctx.moveTo(59, 12);
      ctx.lineTo(35, 53);
      ctx.lineTo(48, 53);
      ctx.lineTo(39, 89);
      ctx.lineTo(69, 43);
      ctx.lineTo(54, 43);
      ctx.closePath();
      ctx.fillStyle = '#fff6b0';
      ctx.fill();
      ctx.strokeStyle = '#7a5b00';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else if (id === 'heal') {
      ctx.strokeStyle = 'rgba(20,60,35,.65)';
      ctx.lineWidth = 20;
      ctx.beginPath();
      ctx.moveTo(50, 25); ctx.lineTo(50, 75);
      ctx.moveTo(25, 50); ctx.lineTo(75, 50);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(50, 25); ctx.lineTo(50, 75);
      ctx.moveTo(25, 50); ctx.lineTo(75, 50);
      ctx.stroke();
    } else if (id === 'rage') {
      ctx.strokeStyle = 'rgba(80,20,0,.6)';
      ctx.lineWidth = 13;
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        ctx.moveTo(28, 64 - i * 17);
        ctx.quadraticCurveTo(50, 38 - i * 17, 72, 64 - i * 17);
        ctx.stroke();
      }
      ctx.strokeStyle = '#fff2c0';
      ctx.lineWidth = 8;
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        ctx.moveTo(28, 64 - i * 17);
        ctx.quadraticCurveTo(50, 38 - i * 17, 72, 64 - i * 17);
        ctx.stroke();
      }
    } else if (id === 'jump') {
      ctx.strokeStyle = 'rgba(50,10,70,.65)';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(50, 56, 25, Math.PI * 0.85, Math.PI * 2.15);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(50, 56, 25, Math.PI * 0.85, Math.PI * 2.15);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(68, 32);
      ctx.lineTo(79, 42);
      ctx.lineTo(64, 46);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = 'rgba(50,10,70,.65)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else if (id === 'freeze') {
      ctx.strokeStyle = 'rgba(15,60,90,.65)';
      ctx.lineWidth = 10;
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI / 3;
        ctx.beginPath();
        ctx.moveTo(50 - Math.cos(a) * 29, 50 - Math.sin(a) * 29);
        ctx.lineTo(50 + Math.cos(a) * 29, 50 + Math.sin(a) * 29);
        ctx.stroke();
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI / 3;
        ctx.beginPath();
        ctx.moveTo(50 - Math.cos(a) * 29, 50 - Math.sin(a) * 29);
        ctx.lineTo(50 + Math.cos(a) * 29, 50 + Math.sin(a) * 29);
        ctx.stroke();
        for (const side of [-1, 1]) {
          const bx = 50 + Math.cos(a) * 20 * side;
          const by = 50 + Math.sin(a) * 20 * side;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + Math.cos(a + 0.8) * 8, by + Math.sin(a + 0.8) * 8);
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + Math.cos(a - 0.8) * 8, by + Math.sin(a - 0.8) * 8);
          ctx.stroke();
        }
      }
    } else if (id === 'curse') {
      // фиолетовое облако с руной-глазом
      ctx.fillStyle = 'rgba(60,24,110,.78)';
      ctx.strokeStyle = 'rgba(20,8,40,.75)';
      ctx.lineWidth = 2.5;
      const cloud = [[36, 49, 15], [52, 40, 13], [65, 50, 12], [50, 58, 14]];
      for (let i = 0; i < cloud.length; i++) {
        ctx.beginPath();
        ctx.arc(cloud[i][0], cloud[i][1], cloud[i][2], 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
      ctx.strokeStyle = '#e4d6ff';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(29, 51);
      ctx.quadraticCurveTo(50, 32, 71, 51);
      ctx.quadraticCurveTo(50, 69, 29, 51);
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = '#b98cff';
      ctx.beginPath();
      ctx.arc(50, 51, 7, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#2a1247';
      ctx.beginPath();
      ctx.arc(50, 51, 3, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#d9c4ff';
      ctx.lineWidth = 2.2;
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + i * TAU / 3;
        const bx = 50 + Math.cos(a) * 33;
        const by = 50 + Math.sin(a) * 33;
        ctx.beginPath();
        ctx.moveTo(bx, by - 5);
        ctx.lineTo(bx + 4, by);
        ctx.lineTo(bx, by + 5);
        ctx.lineTo(bx - 4, by);
        ctx.closePath();
        ctx.stroke();
      }
    } else if (id === 'poison') {
      ctx.strokeStyle = 'rgba(35,70,10,.7)';
      ctx.fillStyle = '#eaffc8';
      ctx.lineWidth = 3;
      const bubbles = [[38, 42, 12], [60, 36, 8], [58, 60, 10], [40, 65, 6]];
      for (let i = 0; i < bubbles.length; i++) {
        ctx.beginPath();
        ctx.arc(bubbles[i][0], bubbles[i][1], bubbles[i][2], 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(50, 70);
      ctx.quadraticCurveTo(40, 84, 50, 88);
      ctx.quadraticCurveTo(60, 84, 50, 70);
      ctx.closePath();
      ctx.fillStyle = '#c7f59a';
      ctx.fill();
      ctx.stroke();
    } else if (id === 'quake') {
      // Обвал: трещины по земле и каменные обломки.
      ctx.strokeStyle = 'rgba(45,28,14,.72)';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(50, 72);
      ctx.lineTo(45, 61);
      ctx.lineTo(52, 53);
      ctx.lineTo(42, 45);
      ctx.lineTo(46, 38);
      ctx.moveTo(52, 53);
      ctx.lineTo(64, 47);
      ctx.lineTo(71, 51);
      ctx.moveTo(45, 61);
      ctx.lineTo(31, 58);
      ctx.lineTo(24, 62);
      ctx.stroke();
      ctx.strokeStyle = '#f2d7b0';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(50, 72);
      ctx.lineTo(45, 61);
      ctx.lineTo(52, 53);
      ctx.lineTo(42, 45);
      ctx.lineTo(46, 38);
      ctx.moveTo(52, 53);
      ctx.lineTo(64, 47);
      ctx.lineTo(71, 51);
      ctx.moveTo(45, 61);
      ctx.lineTo(31, 58);
      ctx.lineTo(24, 62);
      ctx.stroke();
      ctx.fillStyle = '#9a7350';
      ctx.strokeStyle = 'rgba(45,28,14,.85)';
      ctx.lineWidth = 2.4;
      const rocks = [[62, 65, 9], [37, 73, 7], [70, 37, 6]];
      for (let i = 0; i < rocks.length; i++) {
        const rx = rocks[i][0], ry = rocks[i][1], rs = rocks[i][2];
        ctx.beginPath();
        ctx.moveTo(rx - rs, ry);
        ctx.lineTo(rx - rs * 0.35, ry - rs * 0.8);
        ctx.lineTo(rx + rs * 0.55, ry - rs * 0.45);
        ctx.lineTo(rx + rs, ry + rs * 0.3);
        ctx.lineTo(rx, ry + rs * 0.75);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else if (id === 'tailwind') {
      // Попутный ветер: завихрения и линии потока.
      ctx.strokeStyle = 'rgba(15,50,80,.55)';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const rr = 29 - i * 7;
        const a0 = -0.7 + i * 0.35;
        ctx.beginPath();
        ctx.arc(50, 51, rr, a0, a0 + 2.2);
        ctx.stroke();
      }
      ctx.strokeStyle = '#e8fbff';
      ctx.lineWidth = 5;
      for (let i = 0; i < 3; i++) {
        const rr = 29 - i * 7;
        const a0 = -0.7 + i * 0.35;
        ctx.beginPath();
        ctx.arc(50, 51, rr, a0, a0 + 2.2);
        ctx.stroke();
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(22, 68);
      ctx.quadraticCurveTo(40, 62, 57, 67);
      ctx.quadraticCurveTo(68, 70, 78, 65);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(80, 64, 2.2, 0, TAU);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    } else if (id === 'bones') {
      // Костяной отряд: череп и скрещённые кости.
      ctx.strokeStyle = 'rgba(58,46,28,.7)';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(29, 74);
      ctx.lineTo(71, 34);
      ctx.moveTo(29, 34);
      ctx.lineTo(71, 74);
      ctx.stroke();
      ctx.strokeStyle = '#f4efdf';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(29, 74);
      ctx.lineTo(71, 34);
      ctx.moveTo(29, 34);
      ctx.lineTo(71, 74);
      ctx.stroke();
      // череп
      ctx.beginPath();
      ctx.arc(50, 45, 19, 0, TAU);
      ctx.fillStyle = '#f4efdf';
      ctx.fill();
      ctx.strokeStyle = '#3c3428';
      ctx.lineWidth = 2.8;
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(41, 56, 18, 11, 4) : ctx.rect(41, 56, 18, 11);
      ctx.fillStyle = '#f4efdf';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#2b303b';
      ctx.beginPath();
      ctx.arc(43, 43, 4.3, 0, TAU);
      ctx.arc(57, 43, 4.3, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(50, 48);
      ctx.lineTo(46, 54);
      ctx.lineTo(54, 54);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#3c3428';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        ctx.moveTo(44 + i * 6, 58);
        ctx.lineTo(44 + i * 6, 65);
      }
      ctx.stroke();
    } else if (id === 'double') {
      // Двойники: два силуэта, второй — полупрозрачный.
      for (let s = 0; s < 2; s++) {
        const ox = 40 + s * 15;
        ctx.save();
        ctx.globalAlpha = s ? 0.55 : 0.92;
        ctx.translate(ox, 52);
        ctx.fillStyle = s ? '#e8dcff' : '#ffffff';
        ctx.strokeStyle = 'rgba(45,28,70,.75)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, -15, 8.5, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-10, -3);
        ctx.quadraticCurveTo(-13, 13, -8, 24);
        ctx.lineTo(8, 24);
        ctx.quadraticCurveTo(13, 13, 10, -3);
        ctx.quadraticCurveTo(0, -9, -10, -3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.strokeStyle = '#c9a6ff';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(50, 52, 31, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (id === 'bats') {
      // Ночные крылья: силуэт летучей мыши.
      ctx.fillStyle = '#3b2f52';
      ctx.strokeStyle = '#1f1830';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(50, 52);
      ctx.quadraticCurveTo(38, 33, 23, 39);
      ctx.lineTo(29, 49);
      ctx.lineTo(22, 51);
      ctx.lineTo(33, 57);
      ctx.lineTo(28, 62);
      ctx.quadraticCurveTo(41, 62, 50, 56);
      ctx.quadraticCurveTo(59, 62, 72, 62);
      ctx.lineTo(67, 57);
      ctx.lineTo(78, 51);
      ctx.lineTo(71, 49);
      ctx.lineTo(77, 39);
      ctx.quadraticCurveTo(62, 33, 50, 52);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(50, 55, 6.5, 9, 0, 0, TAU);
      ctx.fillStyle = '#5a4a72';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#3b2f52';
      ctx.beginPath();
      ctx.moveTo(44, 50); ctx.lineTo(46, 41); ctx.lineTo(49, 49);
      ctx.moveTo(56, 50); ctx.lineTo(54, 41); ctx.lineTo(51, 49);
      ctx.fill();
      ctx.fillStyle = '#ff6b6b';
      ctx.beginPath();
      ctx.arc(47, 54, 1.8, 0, TAU);
      ctx.arc(53, 54, 1.8, 0, TAU);
      ctx.fill();
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 48px -apple-system, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('в…', 50, 52);
    }
  }

  Sky.SpellArt = Sky.SpellArt || {};
  Sky.SpellArt.drawIcon = function (canvas, id) {
    if (!canvas || !canvas.getContext) return;
    const w = canvas.width || 96;
    const h = canvas.height || 96;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const scale = Math.min(w, h) / 100;
    ctx.save();
    ctx.scale(scale, scale);
    const def = defs()[id] || {};
    const col = def.color || '#a58ad8';
    const g = ctx.createLinearGradient(0, 8, 0, 92);
    g.addColorStop(0, mix(col, 34));
    g.addColorStop(1, mix(col, -34));
    ctx.beginPath();
    ctx.arc(50, 50, 40, 0, TAU);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#26324a';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(43, 36, 18, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,.22)';
    ctx.fill();
    drawSymbol(ctx, id);
    ctx.restore();
  };

  /* ================= стили ================= */
  UI._style('spells', [
    '.sky-spells{position:absolute;left:0;right:0;bottom:0;top:calc(64px + var(--safe-t));z-index:36;',
    '  display:flex;flex-direction:column;padding:10px 10px calc(8px + var(--safe-b));',
    '  border-radius:24px 24px 0 0;}',
    '@media (max-width:520px){.sky-spells{top:calc(166px + var(--safe-t));}}',
    '.sky-spells > *{width:100%;max-width:980px;margin-left:auto;margin-right:auto;}',
    '.spells-head{display:flex;align-items:center;gap:8px;flex:none;}',
    '.spells-title{display:flex;align-items:center;gap:6px;font-size:21px;white-space:nowrap;min-width:0;}',
    '.spells-title span{overflow:hidden;text-overflow:ellipsis;}',
    '.spells-title svg{width:30px;height:30px;}',
    '.spells-caps{margin-left:auto;display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;}',
    '.sp-cap{display:flex;align-items:center;gap:4px;padding:5px 10px;border-radius:999px;',
    '  background:rgba(0,0,0,.26);border:2px solid rgba(255,255,255,.08);',
    '  font-size:14px;font-weight:800;color:var(--dim);white-space:nowrap;line-height:1;}',
    '.sp-cap b{font-size:17px;color:var(--text);}',
    '.sp-cap svg{width:19px;height:19px;flex:none;}',
    '.sp-cap.dark{color:#cbb6ff;}',
    '.spell-info{display:flex;align-items:center;gap:6px;background:rgba(0,0,0,.2);border-radius:14px;',
    '  padding:7px 10px;margin-top:6px;margin-bottom:4px;font-size:13px;color:var(--dim);line-height:1.25;flex:none;}',
    '.spell-info svg{width:22px;height:22px;flex:none;}',
    '.spells-queue{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 8px;flex:none;scrollbar-width:none;}',
    '.spells-queue::-webkit-scrollbar{display:none;}',
    '.spells-queue:empty{display:none;}',
    '.sp-q-card{position:relative;flex:none;width:236px;display:flex;flex-direction:column;gap:6px;padding:6px;',
    '  border-radius:14px;background:rgba(0,0,0,.24);border:2px solid rgba(255,255,255,.08);}',
    '.sp-q-card.active{border-color:var(--accent);}',
    '.sp-q-row{display:flex;gap:7px;align-items:center;}',
    '.sp-q-art{width:44px;height:44px;flex:none;}',
    '.sp-q-art canvas{width:100%;height:100%;display:block;}',
    '.sp-q-mid{flex:1;min-width:0;}',
    '.sp-q-name{font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.sp-q-sub{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:2px;}',
    '.sp-q-time{font-size:12px;color:var(--dim);font-variant-numeric:tabular-nums;}',
    '.sp-q-bar{height:10px;margin-top:4px;}',
    '.sp-q-cancel{width:40px;height:40px;min-width:40px;padding:0;border-radius:50%;border:2px solid var(--line);',
    '  background:linear-gradient(180deg,#ff9a88,#d8442f);display:flex;align-items:center;',
    '  justify-content:center;cursor:pointer;box-shadow:0 3px 0 rgba(0,0,0,.28);}',
    '.sp-q-cancel svg{width:18px;height:18px;}',
    '.sp-q-boost{width:100%;min-height:36px;display:flex;align-items:center;justify-content:center;gap:5px;',
    '  padding:0 8px;border-radius:10px;border:2px solid rgba(0,0,0,.4);cursor:pointer;',
    '  background:linear-gradient(180deg,#67d97e,#2f9b4a);color:#08240f;font-family:inherit;',
    '  font-size:14px;font-weight:900;line-height:1;box-shadow:0 2px 0 rgba(0,0,0,.3);white-space:nowrap;}',
    '.sp-q-boost svg{width:18px;height:18px;flex:none;}',
    '.sp-q-boost.poor{filter:grayscale(.65) brightness(.88);opacity:.85;}',
    '.sp-q-boost:active{transform:translateY(1px);box-shadow:0 1px 0 rgba(0,0,0,.3);}',
    '.spells-body{flex:1;overflow-y:auto;min-height:0;padding:2px;margin:0 auto;-webkit-overflow-scrolling:touch;}',
    '.spells-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;align-content:start;padding-bottom:30px;}',
    '@media (min-width:560px){.spells-grid{grid-template-columns:repeat(3,minmax(0,1fr));}}',
    '.spell-card{position:relative;display:flex;flex-direction:column;align-items:center;gap:3px;',
    '  min-height:190px;padding:8px 6px;border-radius:16px;background:linear-gradient(180deg,#3a4d7a,#263452);',
    '  border:2px solid rgba(255,255,255,.10);box-shadow:0 4px 0 rgba(0,0,0,.26);}',
    '.spell-card.locked{filter:saturate(.55);}',
    '.spell-card.maxed{border-color:rgba(84,201,107,.7);}',
    '.spell-art{position:relative;width:64px;height:64px;flex:none;}',
    '.spell-art canvas{width:64px;height:64px;display:block;}',
    '.spell-have{position:absolute;right:-3px;bottom:-3px;min-width:24px;height:24px;padding:0 6px;',
    '  border-radius:999px;background:#ffcf57;color:#3a2a00;font-size:13px;font-weight:800;',
    '  display:flex;align-items:center;justify-content:center;box-shadow:0 2px 0 rgba(0,0,0,.3);}',
    '.spell-name{font-size:15px;font-weight:800;text-align:center;line-height:1.1;min-height:18px;}',
    '.spell-sub{font-size:12px;color:var(--dim);line-height:1.15;text-align:center;}',
    '.spell-lvl{font-size:12px;font-weight:800;color:#ffd257;line-height:1.1;}',
    '.spell-cost{display:flex;align-items:center;gap:4px;font-size:13px;font-weight:800;color:var(--text);',
    '  background:rgba(0,0,0,.22);border-radius:999px;padding:2px 8px;}',
    '.spell-cost svg{width:16px;height:16px;}',
    '.spell-cost.dark{color:#cbb6ff;}',
    '.spell-btn{width:100%;min-width:0;min-height:52px;margin-top:auto;font-size:15px;padding:4px 6px;',
    '  white-space:normal;line-height:1.1;text-align:center;}',
    '.spell-btn svg{width:20px;height:20px;}',
    '.spell-why{font-size:11px;line-height:1.1;min-height:12px;text-align:center;color:#ffb3a8;}',
    '.spells-empty{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;gap:10px;',
    '  padding:30px 12px;color:var(--dim);font-size:16px;text-align:center;}',
    '.spells-empty svg{width:48px;height:48px;opacity:.8;}'
  ].join(''));

  /* ================= панель ================= */
  let spellsEl = null;
  let gridEl = null;
  let queueEl = null;
  let capsEl = null;
  let spellFilter = 'elixir'; // elixir — Котёл чар, dark — Котёл Мрака
  let spellsTimer = null;
  let busOff = [];
  let dockWasHidden = true;
  let hadDock = false;

  function spellIdOfCard(card) { return card.getAttribute('data-spell'); }

  function usedText(cur) {
    const S = Sky.State;
    if (!S) return '0/0';
    const used = S.spellUsed(cur);
    const cap = cur === 'dark' ? S.darkSpellCap() : S.spellCap();
    return used + '/' + cap;
  }

  function renderCaps() {
    if (!capsEl || !Sky.State) return;
    const cur = spellFilter === 'dark' ? 'dark' : 'elixir';
    capsEl.innerHTML =
      '<span class="sp-cap' + (cur === 'dark' ? ' dark' : '') + '">' +
      icon(cur) + '<b>' + esc(usedText(cur)) + '</b></span>';
  }

  function whyText(id) {
    const S = Sky.State;
    const d = defs()[id];
    if (!S || !d) return '';
    if (S.spellFactoryFor(id) <= 0) {
      return S.spellCurrency(id) === 'dark' ? 'Нужен Котёл Мрака' : 'Нужен Котёл чар';
    }
    if (S.spellLevel(id) <= 0) {
      const th = (d.levels[0] && d.levels[0].th) || d.unlockTH || 1;
      return thName() + ' ' + th;
    }
    if (S.canBrew(id, 1)) return '';
    return S.brewError(id, 1);
  }

  function cardHTML(d) {
    const S = Sky.State;
    const id = d.id;
    const lvl = S ? S.spellLevel(id) : 0;
    const have = (store() && store().spells && store().spells[id]) || 0;
    const ld = (lvl > 0 && S.spellLevelDef) ? S.spellLevelDef(id) : (d.levels[0] || {});
    const cur = (ld && ld.currency) || d.currency || 'elixir';
    const cost = (ld && ld.cost) || 0;
    const locked = lvl <= 0;
    const can = !locked && S && S.canBrew(id, 1);
    const why = whyText(id);
    let btn;
    if (locked) {
      const noFactory = S && S.spellFactoryFor(id) <= 0;
      btn = '<button type="button" class="btn spell-btn" disabled>' + icon('lock') +
        '<span>' + (noFactory ? (S.spellCurrency(id) === 'dark' ? 'Нужен Котёл Мрака' : 'Нужен Котёл чар') : (thName() + ' ' + ((d.levels[0] && d.levels[0].th) || d.unlockTH || 1))) +
        '</span></button>';
    } else {
      btn = '<button type="button" class="btn btn-green spell-btn' + (can ? '' : ' poor') + '" data-brew="' + esc(id) + '"' +
        (can ? '' : ' disabled') + '>' + icon('plus') + '<span>Варить</span></button>';
    }
    return [
      '<div class="spell-card' + (locked ? ' locked' : '') + '" data-spell="' + esc(id) + '">',
      '  <div class="spell-art"><canvas width="128" height="128"></canvas><span class="spell-have">×' + have + '</span></div>',
      '  <div class="spell-name">' + esc(d.name || id) + '</div>',
      '  <div class="spell-lvl">' + (locked ? 'Закрыто' : 'Ур. ' + lvl) + '</div>',
      '  <div class="spell-sub">' + esc(d.desc || '') + '</div>',
      '  <div class="spell-cost' + (cur === 'dark' ? ' dark' : '') + '">' + icon(cur) +
        '<span>' + (locked ? '—' : fmt(cost)) + '</span></div>',
      btn,
      '  <div class="spell-why">' + esc(why) + '</div>',
      '</div>'
    ].join('');
  }

  function renderGrid() {
    if (!gridEl) return;
    const list = spellList();
    if (!list.length) {
      gridEl.innerHTML = '<div class="spells-empty">' + icon('star') +
        '<div>' + (spellFilter === 'dark' ? 'Тёмные заклинания ещё не открыты' : 'Заклинания ещё не открыты') + '</div></div>';
      return;
    }
    gridEl.innerHTML = list.map(cardHTML).join('');
    gridEl.querySelectorAll('.spell-card').forEach(function (card) {
      const id = spellIdOfCard(card);
      const cv = card.querySelector('canvas');
      Sky.SpellArt.drawIcon(cv, id);
      card.addEventListener('click', function (ev) {
        if (ev.target.closest('button')) return;
        if (!Sky.State || Sky.State.spellLevel(id) <= 0) {
          sfx('error');
          UI.toast(whyText(id) || 'Ещё закрыто', 'bad', '#i-lock');
          return;
        }
        brewery(id);
      });
    });
    gridEl.querySelectorAll('[data-brew]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        brewery(btn.getAttribute('data-brew'));
      });
    });
  }

  function renderQueue() {
    if (!queueEl || !Sky.State) return;
    const all = Sky.State.game.spellQueue || [];
    const queue = all.map(function (q, idx) { return { q: q, idx: idx }; })
      .filter(function (e) { return Sky.State.spellCurrency(e.q.id) === spellFilter; });
    if (!queue.length) { queueEl.innerHTML = ''; return; }
    const gems = (Sky.State.amount && Sky.State.amount('gems')) || 0;
    queueEl.innerHTML = queue.map(function (entry) {
      const q = entry.q;
      const idx = entry.idx;
      const d = defs()[q.id] || {};
      const boost = (Sky.State.brewBoostCost && Sky.State.brewBoostCost(idx)) || 1;
      const poor = gems < boost;
      return [
        '<div class="sp-q-card' + (idx === 0 ? ' active' : '') + '" data-q="' + idx + '">',
        '  <div class="sp-q-row">',
        '    <div class="sp-q-art"><canvas width="88" height="88"></canvas></div>',
        '    <div class="sp-q-mid">',
        '      <div class="sp-q-name">' + esc(d.name || q.id) + ' ×' + (q.count || 1) + '</div>',
        '      <div class="sp-q-sub"><span class="sp-q-time" data-time="' + idx + '">' + fmtTime((q.endAt - Date.now()) / 1000) + '</span></div>',
        '      <div class="bar sp-q-bar"><i data-bar="' + idx + '" style="width:0%"></i></div>',
        '    </div>',
        '    <button type="button" class="sp-q-cancel" data-cancel="' + idx + '" aria-label="Отменить">' + icon('x') + '</button>',
        '  </div>',
        '  <button type="button" class="sp-q-boost' + (poor ? ' poor' : '') + '" data-boost="' + idx + '"' +
          ' aria-label="Ускорить за ' + boost + ' алмазов">' +
          icon('gem') + '<span>Ускорить · ' + fmt(boost) + '</span></button>',
        '</div>'
      ].join('');
    }).join('');
    queueEl.querySelectorAll('.sp-q-art canvas').forEach(function (cv, i) {
      Sky.SpellArt.drawIcon(cv, queue[i].id);
    });
    queueEl.querySelectorAll('[data-cancel]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const idx = parseInt(btn.getAttribute('data-cancel'), 10) || 0;
        const r = Sky.State.cancelBrew(idx);
        if (!r || !r.ok) {
          sfx('error');
          UI.toast('Не получилось отменить', 'bad', '#i-x');
          return;
        }
        sfx('click');
        UI.toast('Ресурсы вернулись', 'good', '#i-check');
        renderAll();
      });
    });
    queueEl.querySelectorAll('[data-boost]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const idx = parseInt(btn.getAttribute('data-boost'), 10) || 0;
        const r = Sky.State.boostBrew(idx);
        if (!r || !r.ok) {
          sfx('error');
          UI.toast((r && r.error) || 'Не получилось ускорить', 'bad', '#i-gem');
          return;
        }
        sfx('upgrade');
        UI.toast('Готово!', 'good', '#i-check');
        renderAll();
      });
    });
    updateQueueTimers();
  }

  function updateQueueTimers() {
    if (!queueEl || !Sky.State) return;
    const queue = Sky.State.game.spellQueue || [];
    for (let i = 0; i < queue.length; i++) {
      const q = queue[i];
      const tEl = queueEl.querySelector('[data-time="' + i + '"]');
      if (tEl) tEl.textContent = fmtTime((q.endAt - Date.now()) / 1000);
      const bar = queueEl.querySelector('[data-bar="' + i + '"]');
      if (bar) {
        const total = Math.max(1, q.endAt - q.startAt);
        const pct = Math.max(0, Math.min(100, (1 - (q.endAt - Date.now()) / total) * 100));
        bar.style.width = pct.toFixed(1) + '%';
      }
    }
  }

  function renderAll() {
    if (!spellsEl) return;
    renderCaps();
    renderQueue();
    renderGrid();
  }

  function brewery(id) {
    if (!Sky.State) return;
    const d = defs()[id];
    const name = (d && d.name) || id;
    const r = Sky.State.brew(id, 1);
    if (!r || !r.ok) {
      sfx('error');
      UI.toast((r && r.error) || whyText(id) || 'Не получилось', 'bad', '#i-x');
      return;
    }
    sfx('build_start');
    UI.toast('Варится: ' + name, 'good', '#i-check');
    renderAll();
  }

  /* ================= открыть / закрыть ================= */
  function spellInfoHTML() {
    const hasFactory = Sky.State && (spellFilter === 'dark'
      ? Sky.State.darkSpellFactoryLevel() > 0
      : Sky.State.spellFactoryLevel() > 0);
    let text;
    if (hasFactory) {
      text = spellFilter === 'dark'
        ? 'Вари тёмные заклинания из мрака. В бою нажми «Заклинания» под лентой войск.'
        : 'Вари заклинания из эфира. В бою нажми «Заклинания» под лентой войск.';
    } else {
      text = spellFilter === 'dark'
        ? 'Сначала построй Котёл Мрака — он откроется на Цитадели 8.'
        : 'Сначала построй Котёл чар — он откроется на Цитадели 5.';
    }
    return icon(spellFilter === 'dark' ? 'dark' : 'elixir') + '<span>' + text + '</span>';
  }

  UI.openSpells = function (opts) {
    spellFilter = (opts && opts.dark) ? 'dark' : 'elixir';
    const title = spellFilter === 'dark' ? 'Котёл Мрака' : 'Котёл чар';
    if (spellsEl && document.body.contains(spellsEl)) {
      const t = spellsEl.querySelector('.spells-title span');
      if (t) t.textContent = title;
      const info = spellsEl.querySelector('.spell-info');
      if (info) info.innerHTML = spellInfoHTML();
      renderAll();
      return;
    }
    if (spellsEl) UI.closeSpells();

    if (UI.closeArmy) { try { UI.closeArmy(); } catch (e) { /* ignore */ } }
    if (UI.closeSheet) { try { UI.closeSheet(true); } catch (e) { /* ignore */ } }
    if (UI.closeShop) { try { UI.closeShop(); } catch (e) { /* ignore */ } }
    if (UI.closeLab) { try { UI.closeLab(); } catch (e) { /* ignore */ } }

    const host = document.getElementById('scene-ui') || document.body;
    const dock = document.getElementById('dock');
    hadDock = !!dock;
    dockWasHidden = dock ? dock.classList.contains('hidden') : true;
    if (UI.setDockVisible) UI.setDockVisible(false);

    spellsEl = document.createElement('div');
    spellsEl.className = 'sky-spells panel';
    spellsEl.innerHTML = [
      '<div class="spells-head">',
      '  <div class="spells-title">' + icon('star') + '<span>' + (spellFilter === 'dark' ? 'Котёл Мрака' : 'Котёл чар') + '</span></div>',
      '  <div class="spells-caps"></div>',
      '  <button type="button" class="sky-close" data-close aria-label="Закрыть">' + icon('x') + '</button>',
      '</div>',
      '<div class="spell-info">' + spellInfoHTML() + '</div>',
      '<div class="spells-queue"></div>',
      '<div class="spells-body"><div class="spells-grid"></div></div>'
    ].join('');
    host.appendChild(spellsEl);
    gridEl = spellsEl.querySelector('.spells-grid');
    queueEl = spellsEl.querySelector('.spells-queue');
    capsEl = spellsEl.querySelector('.spells-caps');

    spellsEl.querySelector('[data-close]').addEventListener('click', function () {
      UI.closeSpells();
    });

    document.body.classList.add('sky-panel-open');
    renderAll();
    sfx('open');

    clearInterval(spellsTimer);
    spellsTimer = setInterval(function () {
      if (!spellsEl || !document.body.contains(spellsEl)) {
        clearInterval(spellsTimer);
        spellsTimer = null;
        return;
      }
      updateQueueTimers();
      renderCaps();
    }, 500);

    if (Sky.Bus && Sky.Bus.on) {
      busOff.push(Sky.Bus.on('game:changed', function () {
        if (!spellsEl || !document.body.contains(spellsEl)) return;
        if (UI.setDockVisible) UI.setDockVisible(false);
        renderAll();
      }));
      busOff.push(Sky.Bus.on('spell:brewed', function (p) {
        if (!spellsEl || !document.body.contains(spellsEl)) return;
        const d = defs()[p.id] || {};
        sfx('build_done');
        UI.toast('Готово: ' + (d.name || p.id) + ' ×' + (p.count || 1), 'good', '#i-check');
        renderAll();
      }));
    }
  };

  UI.closeSpells = function () {
    clearInterval(spellsTimer);
    spellsTimer = null;
    for (const off of busOff) { try { off(); } catch (e) { /* ignore */ } }
    busOff = [];
    const wasAttached = !!(spellsEl && document.body.contains(spellsEl));
    if (spellsEl && spellsEl.parentNode) spellsEl.parentNode.removeChild(spellsEl);
    spellsEl = null;
    gridEl = null;
    queueEl = null;
    capsEl = null;
    if (wasAttached && hadDock && UI.setDockVisible) UI.setDockVisible(!dockWasHidden);
    hadDock = false;
    if (!document.querySelector('#scene-ui .shop, #scene-ui .sky-army, #scene-ui .sheet, #scene-ui .sky-lab, #modal-root .modal-bg')) {
      document.body.classList.remove('sky-panel-open');
    }
  };
})();

