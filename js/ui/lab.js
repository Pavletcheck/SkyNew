/* SkyNew — Мастерская: свитки исследований войск */
(function () {
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;
  const TAU = Math.PI * 2;

  function icon(id) { return UI._icon ? UI._icon(id) : ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function fmt(n) {
    return Sky.State && Sky.State.formatNumber ? Sky.State.formatNumber(n) : String(Math.floor(n || 0));
  }
  function timeStr(sec) {
    sec = Math.max(0, Math.ceil(sec));
    if (sec < 60) return sec + 'с';
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (d > 0) return d + 'д' + (h > 0 ? ' ' + h + 'ч' : '');
    if (h > 0) return h + 'ч ' + m + 'м';
    return m + 'м' + (s > 0 ? ' ' + s + 'с' : '');
  }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* без звука */ }
  }
  function defOf(id) {
    return (Sky.Data && Sky.Data.units && Sky.Data.units[id]) || null;
  }
  function spellDefOf(id) {
    return (Sky.Data && Sky.Data.spells && Sky.Data.spells[id]) || null;
  }
  function researchJob() {
    return (Sky.State && Sky.State.game && Sky.State.game.research && Sky.State.game.research.job) || null;
  }
  function researchName(p) {
    if (!p) return '';
    const isSpell = p.kind === 'spell';
    const d = isSpell ? spellDefOf(p.id) : defOf(p.id);
    return (d && d.name) || p.id || '';
  }
  function researchableUnits() {
    const all = (Sky.Data && Sky.Data.units) || {};
    const th = Sky.State ? Sky.State.thLevel() : 1;
    const out = [];
    for (const id in all) {
      const u = all[id];
      if (!u || u.kind !== 'troop' || !u.levels || u.levels.length < 2) continue;
      if ((u.unlockTH || 1) > th) continue;
      out.push(u);
    }
    out.sort(function (a, b) {
      const ua = a.unlockTH || 1;
      const ub = b.unlockTH || 1;
      if (ua !== ub) return ua - ub;
      return (a.name || a.id).localeCompare(b.name || b.id, 'ru');
    });
    return out;
  }
  function researchableSpells() {
    const all = (Sky.Data && Sky.Data.spells) || {};
    const th = Sky.State ? Sky.State.thLevel() : 1;
    const out = [];
    for (const id in all) {
      const d = all[id];
      if (!d || !d.levels || !d.levels.length) continue;
      if ((d.unlockTH || 1) > th) continue;
      out.push(d);
    }
    out.sort(function (a, b) {
      const ua = a.unlockTH || 1;
      const ub = b.unlockTH || 1;
      if (ua !== ub) return ua - ub;
      return (a.name || a.id).localeCompare(b.name || b.id, 'ru');
    });
    return out;
  }

  /* ================= стили ================= */
  UI._style('lab', [
    '.sky-lab{position:absolute;left:0;right:0;bottom:0;top:calc(64px + var(--safe-t));',
    '  z-index:37;display:flex;flex-direction:column;padding:10px 10px calc(8px + var(--safe-b));',
    '  border-radius:24px 24px 0 0;}',
    '@media (max-width:520px){.sky-lab{top:calc(166px + var(--safe-t));}}',
    '.sky-lab > *{width:100%;max-width:980px;margin-left:auto;margin-right:auto;}',
    '.lab-head{display:flex;align-items:center;gap:8px;flex:none;}',
    '.lab-title{display:flex;align-items:center;gap:6px;font-size:21px;white-space:nowrap;min-width:0;}',
    '.lab-title span{overflow:hidden;text-overflow:ellipsis;}',
    '.lab-title svg{width:30px;height:30px;}',
    '.lab-cap{margin-left:auto;display:flex;align-items:center;gap:5px;padding:5px 10px;border-radius:999px;',
    '  background:rgba(0,0,0,.26);border:2px solid rgba(255,255,255,.08);font-size:14px;',
    '  font-weight:800;color:var(--dim);white-space:nowrap;line-height:1;}',
    '.lab-cap b{font-size:17px;color:#ffe28a;}',
    '.lab-cap svg{width:19px;height:19px;flex:none;}',
    '.lab-info{display:flex;align-items:center;gap:6px;background:rgba(0,0,0,.2);border-radius:14px;',
    '  padding:7px 10px;margin-top:6px;margin-bottom:4px;font-size:13px;color:var(--dim);line-height:1.25;flex:none;}',
    '.lab-info svg{width:22px;height:22px;flex:none;}',
    '.lab-tabs{display:flex;gap:8px;flex:none;margin-top:6px;margin-bottom:2px;max-width:520px;}',
    '.lab-tab{flex:1;min-height:52px;border-radius:14px;border:3px solid var(--line);background:#22304d;',
    '  color:var(--dim);font:inherit;font-size:15px;font-weight:800;display:flex;align-items:center;',
    '  justify-content:center;gap:6px;cursor:pointer;}',
    '.lab-tab svg{width:22px;height:22px;}',
    '.lab-tab.active{background:linear-gradient(180deg,#ffe28a,var(--accent-2));color:#3a2a00;}',
    '@media (max-width:430px){.lab-tab{font-size:13px;min-height:50px;gap:4px;}.lab-tab svg{width:19px;height:19px;}}',
    '.lab-effect{font-size:12.5px;color:#c3cee4;line-height:1.2;}',
    '.lab-job{flex:none;}',
    '.lab-job:empty{display:none;}',
    '.lab-job-card{display:flex;align-items:center;gap:9px;padding:8px;margin:2px 0 8px;',
    '  border-radius:16px;background:rgba(255,207,87,.1);border:3px solid var(--accent,#ffcf57);}',
    '.lab-job-art{position:relative;width:58px;height:58px;flex:none;}',
    '.lab-job-art canvas{width:100%;height:100%;display:block;}',
    '.lab-art .uc-unit-img,.lab-job-art .uc-unit-img{position:absolute;inset:0;width:100%;height:100%;',
    '  object-fit:contain;opacity:0;visibility:hidden;pointer-events:none;z-index:1;',
    '  filter:drop-shadow(0 2px 2px rgba(0,0,0,.28));}',
    '.lab-art.has-img canvas,.lab-job-art.has-img canvas{visibility:hidden;}',
    '.lab-art.has-img .uc-unit-img,.lab-job-art.has-img .uc-unit-img{opacity:1;visibility:visible;}',
    '.lab-job-mid{flex:1;min-width:0;}',
    '.lab-job-name{font-size:15px;font-weight:800;line-height:1.15;white-space:nowrap;',
    '  overflow:hidden;text-overflow:ellipsis;}',
    '.lab-job-sub{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:2px;',
    '  font-size:13px;color:var(--dim);font-variant-numeric:tabular-nums;}',
    '.lab-job-bar{height:12px;margin-top:5px;}',
    '.lab-boost{display:flex;flex-direction:column;align-items:center;gap:2px;min-width:78px;min-height:58px;',
    '  padding:4px 8px;border-radius:14px;border:3px solid #1f6b31;',
    '  background:linear-gradient(180deg,#8aea9e,#43b45b);color:#0d3a18;font:inherit;',
    '  font-size:13px;font-weight:900;line-height:1.05;cursor:pointer;box-shadow:0 3px 0 rgba(0,0,0,.28);}',
    '.lab-boost svg{width:22px;height:22px;}',
    '.lab-boost:active{transform:translateY(2px);box-shadow:0 1px 0 rgba(0,0,0,.28);}',
    '.lab-boost.poor{filter:grayscale(.5) brightness(.9);opacity:.85;}',
    '.lab-body{flex:1;overflow-y:auto;min-height:0;padding:2px;margin:0 auto;-webkit-overflow-scrolling:touch;}',
    '.lab-grid{display:grid;grid-template-columns:1fr;gap:10px;align-content:start;padding-bottom:34px;}',
    '@media (min-width:560px){.lab-grid{grid-template-columns:repeat(2,minmax(0,1fr));}}',
    '@media (min-width:900px){.lab-grid{grid-template-columns:repeat(3,minmax(0,1fr));}}',
    '.lab-card{display:flex;flex-direction:column;gap:7px;padding:9px;border-radius:18px;',
    '  background:linear-gradient(180deg,#3a4c73,#28365a);border:3px solid var(--line,#0f1729);',
    '  box-shadow:0 4px 0 rgba(0,0,0,.3);}',
    '.lab-card.maxed{border-color:rgba(84,201,107,.7);}',
    '.lab-card.busy{opacity:.78;}',
    '.lab-top{display:flex;align-items:center;gap:10px;min-width:0;}',
    '.lab-art{position:relative;width:86px;height:86px;flex:none;}',
    '.lab-art canvas{width:100%;height:100%;display:block;}',
    '.lab-lvl-badge{position:absolute;right:-2px;top:-2px;min-width:26px;height:26px;padding:0 7px;',
    '  border-radius:999px;background:#ffcf57;color:#3a2a00;font-size:14px;font-weight:900;',
    '  display:flex;align-items:center;justify-content:center;box-shadow:0 2px 0 rgba(0,0,0,.3);}',
    '.lab-mid{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;}',
    '.lab-name{font-size:18px;font-weight:900;line-height:1.1;}',
    '.lab-level{font-size:15px;color:#ffd257;font-weight:900;line-height:1.1;}',
    '.lab-level .next{color:#b8f7c4;}',
    '.lab-stats{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:13px;color:#c3cee4;line-height:1.15;}',
    '.lab-stats b{color:#fff;}',
    '.lab-stats .up{color:#b8f7c4;}',
    '.lab-cost{display:flex;align-items:center;gap:4px;font-size:14px;font-weight:800;',
    '  color:var(--elixir-light,#9FE6FF);line-height:1.1;}',
    '.lab-cost svg{width:18px;height:18px;}',
    '.lab-cost.dark{color:#d3b6ff;}',
    '.lab-cost .sep{color:var(--dim);font-weight:600;margin:0 2px;}',
    '.lab-btn{width:100%;min-height:54px;font-size:16px;gap:6px;padding:4px 8px;}',
    '.lab-btn svg{width:22px;height:22px;}',
    '.lab-why{font-size:12px;line-height:1.15;min-height:14px;text-align:center;color:#ffb3a8;}',
    '.lab-why:empty{display:none;}',
    '.lab-empty{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;gap:10px;',
    '  padding:30px 12px;color:var(--dim);font-size:16px;text-align:center;}',
    '.lab-empty svg{width:48px;height:48px;opacity:.8;}',
    '@media (max-width:430px){',
    '  .lab-title{font-size:18px;}',
    '  .lab-title svg{width:26px;height:26px;}',
    '  .lab-cap{font-size:12px;padding:4px 8px;}',
    '  .lab-cap b{font-size:15px;}',
    '  .lab-art{width:74px;height:74px;}',
    '  .lab-name{font-size:16px;}',
    '}'
  ].join('\n'));

  /* ================= рисование войск ================= */
  function prep(canvas, w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return ctx;
  }

  function hasInk(canvas) {
    try {
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 3; i < data.length; i += 32) if (data[i] > 8) return true;
    } catch (e) { return true; }
    return false;
  }

  function fallbackUnit(ctx, w, h, u) {
    const col = (u && u.color) || '#ffcf57';
    const cx = w / 2, cy = h * 0.56, r = Math.min(w, h) * 0.24;
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(cx, h * 0.9, r * 1.1, r * 0.34, 0, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.55, r * 0.85, r * 1.15, 0, 0, TAU);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(0,0,0,.4)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.65, r * 0.72, 0, TAU);
    ctx.fillStyle = '#ffd9a8';
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.72, r * 0.78, Math.PI * 1.02, Math.PI * 1.98);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function unitIconPath(id) {
    try {
      if (Sky.Assets && typeof Sky.Assets.unitPortraitPath === 'function') {
        const p = Sky.Assets.unitPortraitPath(id, 'icon');
        if (p) return p;
      }
    } catch (e) { /* ignore */ }
    return 'assets3d/troop_portraits/' + id + '/icon.webp';
  }

  function bindUnitImage(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('.uc-unit-img').forEach(function (img) {
      if (img.__unitBound) return;
      img.__unitBound = true;
      const art = img.parentNode;
      const show = function () {
        if (img.naturalWidth > 0) art.classList.add('has-img');
      };
      const fail = function () {
        art.classList.remove('has-img');
        if (img.parentNode) img.parentNode.removeChild(img);
      };
      if (img.complete) {
        if (img.naturalWidth > 0) show(); else fail();
        return;
      }
      img.addEventListener('load', show);
      img.addEventListener('error', fail);
    });
  }

  function drawUnit(canvas, id) {
    if (!canvas) return;
    const w = canvas.clientWidth || (canvas.parentElement && canvas.parentElement.clientWidth) || 86;
    const h = canvas.clientHeight || (canvas.parentElement && canvas.parentElement.clientHeight) || 86;
    prep(canvas, w, h);
    if (Sky.Art && typeof Sky.Art.unitThumb === 'function') {
      try {
        Sky.Art.unitThumb(canvas, id);
        if (hasInk(canvas)) return;
      } catch (e) { /* запасной вариант */ }
      prep(canvas, w, h);
    }
    fallbackUnit(canvas.getContext('2d'), canvas.width, canvas.height, defOf(id));
  }

  function drawSpell(canvas, id) {
    if (!canvas) return;
    const w = canvas.clientWidth || (canvas.parentElement && canvas.parentElement.clientWidth) || 86;
    const h = canvas.clientHeight || (canvas.parentElement && canvas.parentElement.clientHeight) || 86;
    prep(canvas, w, h);
    if (Sky.SpellArt && typeof Sky.SpellArt.drawIcon === 'function') {
      try {
        Sky.SpellArt.drawIcon(canvas, id);
        if (hasInk(canvas)) return;
      } catch (e) { /* запасной вариант */ }
      prep(canvas, w, h);
    }
    // Простая цветная сфера, если арт заклинаний ещё не загрузился.
    const ctx = canvas.getContext('2d');
    const d = spellDefOf(id) || {};
    const col = d.color || '#ffcf57';
    const cx = canvas.width / 2, cy = canvas.height / 2, rad = Math.min(canvas.width, canvas.height) * 0.3;
    ctx.save();
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(cx, cy + rad, rad, rad * 0.35, 0, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    const grad = ctx.createRadialGradient(cx - rad * 0.3, cy - rad * 0.35, rad * 0.15, cx, cy, rad);
    grad.addColorStop(0, '#fff');
    grad.addColorStop(0.45, col);
    grad.addColorStop(1, 'rgba(0,0,0,.45)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, TAU);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(0,0,0,.4)';
    ctx.stroke();
    ctx.restore();
  }

  /* ================= панель ================= */
  let labEl = null;
  let gridEl = null;
  let jobEl = null;
  let labTimer = null;
  let labTab = 'units';
  let busOff = [];
  let dockWasHidden = true;
  let hadDock = false;

  function levelLine(cur, next) {
    if (next) return 'Ур. ' + cur + ' <span class="next">→ ' + next.lvl + '</span>';
    return 'Ур. ' + cur + ' · Максимум';
  }

  function statsHTML(curDef, next) {
    const parts = [];
    function pair(label, a, b) {
      if (a == null) return '';
      if (b != null && b > a) return label + ' <b>' + fmt(a) + '</b> <span class="up">→ ' + fmt(b) + '</span>';
      return label + ' <b>' + fmt(a) + '</b>';
    }
    parts.push(pair('Урон', curDef && curDef.dps, next && next.dps));
    parts.push(pair('HP', curDef && curDef.hp, next && next.hp));
    return '<div class="lab-stats">' + parts.filter(Boolean).map(function (p) {
      return '<span>' + p + '</span>';
    }).join('') + '</div>';
  }

  function cardState(id) {
    const S = Sky.State;
    const cur = S.unitLevel(id);
    const u = defOf(id);
    const next = S.nextResearchDef(id);
    const max = S.maxResearchLevel(id);
    const job = (S.game.research && S.game.research.job) || null;
    const err = S.researchError(id);
    return { cur: cur, u: u, next: next, max: max, job: job, err: err };
  }

  function cardHTML(u) {
    const S = Sky.State;
    const st = cardState(u.id);
    const curDef = u.levels[Math.min(u.levels.length, st.cur) - 1] || u.levels[0];
    const isMax = st.cur >= u.levels.length || st.cur >= st.max;
    const cost = st.next ? S.researchCost(u.id) : 0;
    const secs = st.next ? S.researchSeconds(u.id) : 0;
    const cur = S.researchCurrency ? S.researchCurrency(u.id) : 'elixir';

    let btn;
    if (!st.next) {
      btn = '<button type="button" class="btn lab-btn" disabled>' + icon('check') + '<span>Максимум</span></button>';
    } else if (st.job) {
      const mine = st.job.kind !== 'spell' && st.job.unitId === u.id;
      btn = '<button type="button" class="btn lab-btn" disabled>' + icon('clock') +
        '<span>' + (mine ? 'Идёт исследование' : 'Мастерская занята') + '</span></button>';
    } else if (st.err) {
      btn = '<button type="button" class="btn lab-btn poor" disabled>' + icon('lock') +
        '<span>' + esc(st.err) + '</span></button>';
    } else {
      btn = '<button type="button" class="btn btn-green lab-btn" data-research="' + esc(u.id) + '">' +
        icon('up') + '<span>Исследовать</span></button>';
    }

    const costHTML = st.next
      ? '<div class="lab-cost' + (cur === 'dark' ? ' dark' : '') + '">' + icon(cur) + '<span>' + fmt(cost) + '</span>' +
        '<span class="sep">·</span>' + icon('clock') + '<span>' + timeStr(secs) + '</span></div>'
      : '';

    const why = st.err && st.job == null && st.next ? st.err : '';
    const cls = 'lab-card' + (isMax && !st.next ? ' maxed' : '') +
      (st.job && !(st.job.kind !== 'spell' && st.job.unitId === u.id) ? ' busy' : '');

    return [
      '<div class="' + cls + '" data-unit="' + esc(u.id) + '">',
      '  <div class="lab-top">',
      '    <div class="lab-art"><canvas></canvas>' +
        '<img class="uc-unit-img" src="' + esc(unitIconPath(u.id)) + '" alt="" decoding="async" draggable="false">' +
        '<span class="lab-lvl-badge">' + st.cur + '</span></div>',
      '    <div class="lab-mid">',
      '      <div class="lab-name">' + esc(u.name || u.id) + '</div>',
      '      <div class="lab-level">' + levelLine(st.cur, st.next) + '</div>',
      statsHTML(curDef, st.next),
      costHTML,
      '    </div>',
      '  </div>',
      btn,
      '  <div class="lab-why">' + esc(why) + '</div>',
      '</div>'
    ].join('');
  }

  function spellEffectText(d, ld) {
    if (!ld) return '';
    const parts = [];
    if (ld.damage != null) parts.push('Урон ' + fmt(ld.damage));
    if (ld.heal != null) parts.push('Лечение ' + fmt(ld.heal));
    if (ld.factor != null) parts.push('Усиление ×' + ld.factor);
    if (ld.dps != null) parts.push('Урон ' + fmt(ld.dps) + '/с');
    if (ld.speedFactor != null) parts.push('Скорость ×' + ld.speedFactor);
    if (ld.count != null) parts.push((d && d.effect === 'clone' ? 'Копии ' : 'Призыв ') + ld.count);
    if (ld.attackSlow != null) parts.push('Стрельба ×' + ld.attackSlow);
    if (ld.duration > 0) parts.push(ld.duration + ' с');
    if (ld.radius) parts.push('R ' + ld.radius);
    if (d && d.effect === 'quake' && d.wallFactor) parts.push('Стены ×' + d.wallFactor);
    return parts.join(' · ');
  }

  function spellCardHTML(d) {
    const S = Sky.State;
    const cur = S.spellLevel(d.id);
    const next = S.spellResearchNextDef(d.id);
    const err = S.spellResearchError(d.id);
    const job = researchJob();
    const mine = !!(job && job.kind === 'spell' && job.spellId === d.id);
    const isMax = cur > 0 && !next;
    const curDef = cur > 0 ? S.spellLevelDef(d.id) : d.levels[0];
    const cost = next ? S.spellResearchCost(d.id) : 0;
    const secs = next ? S.spellResearchSeconds(d.id) : 0;
    const curCur = S.spellResearchCurrency ? S.spellResearchCurrency(d.id) : 'elixir';

    let btn;
    if (isMax) {
      btn = '<button type="button" class="btn lab-btn" disabled>' + icon('check') + '<span>Максимум</span></button>';
    } else if (job) {
      btn = '<button type="button" class="btn lab-btn" disabled>' + icon('clock') +
        '<span>' + (mine ? 'Идёт исследование' : 'Мастерская занята') + '</span></button>';
    } else if (cur <= 0) {
      btn = '<button type="button" class="btn lab-btn poor" disabled>' + icon('lock') +
        '<span>' + esc(err || ('Цитадель ' + (d.unlockTH || 1))) + '</span></button>';
    } else if (err) {
      btn = '<button type="button" class="btn lab-btn poor" disabled>' + icon('lock') +
        '<span>' + esc(err) + '</span></button>';
    } else {
      btn = '<button type="button" class="btn btn-green lab-btn" data-spell-research="' + esc(d.id) + '">' +
        icon('up') + '<span>Исследовать</span></button>';
    }

    const costHTML = next
      ? '<div class="lab-cost' + (curCur === 'dark' ? ' dark' : '') + '">' + icon(curCur) +
        '<span>' + fmt(cost) + '</span><span class="sep">·</span>' + icon('clock') +
        '<span>' + timeStr(secs) + '</span></div>'
      : '';

    const why = (err && !job && next) ? err : '';
    const cls = 'lab-card spell-card' + (isMax ? ' maxed' : '') + (job && !mine ? ' busy' : '');

    return [
      '<div class="' + cls + '" data-spell="' + esc(d.id) + '">',
      '  <div class="lab-top">',
      '    <div class="lab-art"><canvas></canvas><span class="lab-lvl-badge">' + cur + '</span></div>',
      '    <div class="lab-mid">',
      '      <div class="lab-name">' + esc(d.name || d.id) + '</div>',
      '      <div class="lab-level">' + (cur > 0 ? levelLine(cur, next) : 'Закрыто') + '</div>',
      '      <div class="lab-effect">' + esc(spellEffectText(d, curDef || (next || d.levels[0]))) + '</div>',
      costHTML,
      '    </div>',
      '  </div>',
      btn,
      '  <div class="lab-why">' + esc(why) + '</div>',
      '</div>'
    ].join('');
  }

  function renderGrid() {
    if (!gridEl || !Sky.State) return;
    if (labTab === 'spells') { renderSpellGrid(); return; }
    const list = researchableUnits();
    if (!list.length) {
      gridEl.innerHTML = '<div class="lab-empty">' + icon('shield') +
        '<div>Войска появятся с новой Цитаделью</div></div>';
      return;
    }
    gridEl.innerHTML = list.map(cardHTML).join('');
    gridEl.querySelectorAll('.lab-card[data-unit]').forEach(function (card) {
      const id = card.getAttribute('data-unit');
      bindUnitImage(card);
      drawUnit(card.querySelector('canvas'), id);
    });
    gridEl.querySelectorAll('[data-research]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        startResearch(btn.getAttribute('data-research'));
      });
    });
  }

  function renderSpellGrid() {
    if (!gridEl || !Sky.State) return;
    const list = researchableSpells();
    if (!list.length) {
      gridEl.innerHTML = '<div class="lab-empty">' + icon('star') +
        '<div>Заклинания откроются с новой Цитаделью и фабрикой</div></div>';
      return;
    }
    gridEl.innerHTML = list.map(spellCardHTML).join('');
    gridEl.querySelectorAll('.lab-card[data-spell]').forEach(function (card) {
      drawSpell(card.querySelector('canvas'), card.getAttribute('data-spell'));
    });
    gridEl.querySelectorAll('[data-spell-research]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        startSpellResearch(btn.getAttribute('data-spell-research'));
      });
    });
  }

  function renderJob() {
    if (!jobEl || !Sky.State) return;
    const S = Sky.State;
    const job = researchJob();
    if (!job) { jobEl.innerHTML = ''; return; }
    const isSpell = job.kind === 'spell';
    const id = isSpell ? job.spellId : job.unitId;
    const d = isSpell ? spellDefOf(id) : defOf(id);
    const boost = S.researchBoostCost();
    const poor = S.amount('gems') < boost;
    jobEl.innerHTML = [
      '<div class="lab-job-card">',
      '  <div class="lab-job-art"><canvas></canvas>' +
        (isSpell ? '' : '<img class="uc-unit-img" src="' + esc(unitIconPath(id)) + '" alt="" decoding="async" draggable="false">') +
        '</div>',
      '  <div class="lab-job-mid">',
      '    <div class="lab-job-name">' + esc((d && d.name) || id) + ' · Ур. ' + (job.to - 1) + ' → ' + job.to + '</div>',
      '    <div class="lab-job-sub"><span>' + (isSpell ? 'Заклинание изучается…' : 'Свиток пишется…') +
        '</span><span data-lab-time>' + timeStr(S.researchTimeLeft()) + '</span></div>',
      '    <div class="bar lab-job-bar"><i data-lab-bar style="width:0%"></i></div>',
      '  </div>',
      '  <button type="button" class="lab-boost' + (poor ? ' poor' : '') + '" data-boost="' + (poor ? '1' : '0') + '"' +
        ' aria-label="Ускорить за ' + boost + ' алмазов">' + icon('gem') +
        '<span data-lab-boost>' + boost + '</span></button>',
      '</div>'
    ].join('');
    if (isSpell) drawSpell(jobEl.querySelector('canvas'), id);
    else {
      bindUnitImage(jobEl);
      drawUnit(jobEl.querySelector('canvas'), job.unitId);
    }
    const btn = jobEl.querySelector('[data-boost]');
    if (btn) btn.addEventListener('click', function () {
      if (btn.getAttribute('data-boost') === '1') {
        sfx('error');
        UI.toast('Не хватает алмазов', 'bad', '#i-gem');
        return;
      }
      const r = S.researchFinishNow();
      if (!r || !r.ok) {
        sfx('error');
        UI.toast((r && r.error) || 'Не получилось', 'bad', '#i-x');
        return;
      }
      sfx('build_done');
      const done = r.done || {};
      UI.toast((done.kind === 'spell' ? 'Заклинание изучено: ' : 'Свиток готов: ') +
        ((done.level || '?') + ' ур.'), 'good', '#i-check');
    });
    updateJobTimers();
  }

  function updateJobTimers() {
    if (!jobEl || !Sky.State) return;
    const S = Sky.State;
    const job = S.game.research && S.game.research.job;
    if (!job) return;
    const left = Math.max(0, (job.endAt - Date.now()) / 1000);
    const total = Math.max(1, job.endAt - job.startAt);
    const pct = Math.max(0, Math.min(100, (1 - (job.endAt - Date.now()) / total) * 100));
    const tEl = jobEl.querySelector('[data-lab-time]');
    if (tEl) tEl.textContent = timeStr(left);
    const bar = jobEl.querySelector('[data-lab-bar]');
    if (bar) bar.style.width = pct.toFixed(1) + '%';
    const boost = S.researchBoostCost();
    const val = jobEl.querySelector('[data-lab-boost]');
    if (val) val.textContent = String(boost);
    const btn = jobEl.querySelector('[data-boost]');
    if (btn) {
      const poor = S.amount('gems') < boost;
      btn.classList.toggle('poor', poor);
      btn.setAttribute('data-boost', poor ? '1' : '0');
    }
  }

  function renderCap() {
    if (!labEl || !Sky.State) return;
    const S = Sky.State;
    const th = S.thLevel();
    let done = 0, total = 0;
    if (labTab === 'spells') {
      const all = (Sky.Data && Sky.Data.spells) || {};
      for (const id in all) {
        const d = all[id];
        if (!d || !d.levels || d.levels.length < 2) continue;
        if ((d.unlockTH || 1) > th) continue;
        total++;
        if (S.spellLevel(id) > 1) done++;
      }
    } else {
      const all = (Sky.Data && Sky.Data.units) || {};
      for (const id in all) {
        const u = all[id];
        if (!u || u.kind !== 'troop' || !u.levels || u.levels.length < 2) continue;
        if ((u.unlockTH || 1) > th) continue;
        total++;
        if (S.unitLevel(id) > 1) done++;
      }
    }
    const el = labEl.querySelector('[data-lab-progress]');
    if (el) el.textContent = done + '/' + total;
    const lab = labEl.querySelector('[data-lab-level]');
    if (lab) lab.textContent = String(S.labLevel());
  }

  function updateTabs() {
    if (!labEl) return;
    labEl.querySelectorAll('[data-lab-tab]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-lab-tab') === labTab);
    });
    const info = labEl.querySelector('[data-lab-info] span');
    if (info) {
      info.textContent = labTab === 'spells'
        ? 'Заклинания изучаются свитками в Мастерской. Одна работа за раз: либо войско, либо заклинание.'
        : 'Свитки Мастерской делают войска сильнее. Один свиток пишется за раз, готовый уровень остаётся навсегда.';
    }
  }

  function renderAll() {
    if (!labEl) return;
    updateTabs();
    renderCap();
    renderJob();
    renderGrid();
  }

  function startResearch(id) {
    const S = Sky.State;
    if (!S) return;
    const r = S.researchStart(id);
    if (!r || !r.ok) {
      sfx('error');
      UI.toast((r && r.error) || 'Не получилось', 'bad', '#i-x');
      return;
    }
    sfx('build_start');
    const u = defOf(id) || {};
    UI.toast('Свиток: ' + (u.name || id), 'good', '#i-check');
  }

  function startSpellResearch(id) {
    const S = Sky.State;
    if (!S || !S.spellResearchStart) return;
    const r = S.spellResearchStart(id);
    if (!r || !r.ok) {
      sfx('error');
      UI.toast((r && r.error) || 'Не получилось', 'bad', '#i-x');
      return;
    }
    sfx('build_start');
    const d = spellDefOf(id) || {};
    UI.toast('Изучаем: ' + (d.name || id), 'good', '#i-check');
  }

  // Готовый свиток видно и с закрытой Мастерской (в том числе после оффлайна).
  if (Sky.Bus && Sky.Bus.on) {
    Sky.Bus.on('research:done', function (p) {
      if (!p || (labEl && document.body.contains(labEl))) return;
      if (Sky.Audio && Sky.Audio.play) { try { Sky.Audio.play('build_done'); } catch (e) { /* ignore */ } }
      UI.toast((p.kind === 'spell' ? 'Заклинание изучено: ' : 'Свиток готов: ') +
        researchName(p) + ' · ур. ' + p.level, 'good', '#i-check');
    });
  }

  /* ================= открыть / закрыть ================= */
  UI.openLab = function () {
    if (labEl && document.body.contains(labEl)) {
      renderAll();
      return;
    }
    if (labEl) UI.closeLab();

    if (UI.closeArmy) { try { UI.closeArmy(); } catch (e) { /* ignore */ } }
    if (UI.closeSheet) { try { UI.closeSheet(true); } catch (e) { /* ignore */ } }
    if (UI.closeShop) { try { UI.closeShop(); } catch (e) { /* ignore */ } }
    if (UI.closeSpells) { try { UI.closeSpells(); } catch (e) { /* ignore */ } }

    const host = document.getElementById('scene-ui') || document.body;
    const dock = document.getElementById('dock');
    hadDock = !!dock;
    dockWasHidden = dock ? dock.classList.contains('hidden') : true;
    if (UI.setDockVisible) UI.setDockVisible(false);

    labEl = document.createElement('div');
    labEl.className = 'sky-lab panel';
    labEl.innerHTML = [
      '<div class="lab-head">',
      '  <div class="lab-title">' + icon('hammer') + '<span>Мастерская</span></div>',
      '  <div class="lab-cap" title="Уровень Мастерской и открытые свитки">' + icon('hammer') +
        '<b data-lab-level>0</b><span>·</span>' + icon('star') + '<b data-lab-progress>0/0</b></div>',
      '  <button type="button" class="sky-close" data-close aria-label="Закрыть">' + icon('x') + '</button>',
      '</div>',
      '<div class="lab-info" data-lab-info>' + icon('up') +
        '<span>Свитки Мастерской делают войска сильнее. Один свиток пишется за раз, готовый уровень остаётся навсегда.</span></div>',
      '<div class="lab-tabs">',
      '  <button type="button" class="lab-tab" data-lab-tab="units">' + icon('shield') + '<span>Войска</span></button>',
      '  <button type="button" class="lab-tab" data-lab-tab="spells">' + icon('star') + '<span>Заклинания</span></button>',
      '</div>',
      '<div class="lab-job"></div>',
      '<div class="lab-body"><div class="lab-grid"></div></div>'
    ].join('');
    host.appendChild(labEl);
    gridEl = labEl.querySelector('.lab-grid');
    jobEl = labEl.querySelector('.lab-job');

    labEl.querySelector('[data-close]').addEventListener('click', function () {
      UI.closeLab();
    });

    labEl.querySelectorAll('[data-lab-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const tab = btn.getAttribute('data-lab-tab');
        if (!tab || tab === labTab) return;
        labTab = tab;
        sfx('click');
        renderAll();
      });
    });

    document.body.classList.add('sky-panel-open');
    renderAll();
    sfx('open');

    clearInterval(labTimer);
    labTimer = setInterval(function () {
      if (!labEl || !document.body.contains(labEl)) {
        clearInterval(labTimer);
        labTimer = null;
        return;
      }
      updateJobTimers();
    }, 500);

    if (Sky.Bus && Sky.Bus.on) {
      busOff.push(Sky.Bus.on('game:changed', function () {
        if (!labEl || !document.body.contains(labEl)) return;
        if (UI.setDockVisible) UI.setDockVisible(false);
        renderAll();
      }));
      busOff.push(Sky.Bus.on('research:done', function (p) {
        if (!labEl || !document.body.contains(labEl)) return;
        sfx('build_done');
        UI.toast((p.kind === 'spell' ? 'Заклинание изучено: ' : 'Готово: ') +
          researchName(p) + ' · ур. ' + p.level, 'good', '#i-check');
        renderAll();
      }));
      const redraw = function () {
        if (!labEl || !document.body.contains(labEl)) return;
        labEl.querySelectorAll('.lab-card[data-unit]').forEach(function (card) {
          bindUnitImage(card);
          drawUnit(card.querySelector('canvas'), card.getAttribute('data-unit'));
        });
        labEl.querySelectorAll('.lab-card[data-spell]').forEach(function (card) {
          drawSpell(card.querySelector('canvas'), card.getAttribute('data-spell'));
        });
        const job = researchJob();
        if (job && jobEl) {
          if (job.kind === 'spell') drawSpell(jobEl.querySelector('canvas'), job.spellId);
          else {
            bindUnitImage(jobEl);
            drawUnit(jobEl.querySelector('canvas'), job.unitId);
          }
        }
      };
      busOff.push(Sky.Bus.on('assets:item', redraw));
      busOff.push(Sky.Bus.on('assets:ready', redraw));
      busOff.push(Sky.Bus.on('game:reset', function () { UI.closeLab(); }));
    }
  };

  UI.closeLab = function () {
    clearInterval(labTimer);
    labTimer = null;
    for (const off of busOff) { try { off(); } catch (e) { /* ignore */ } }
    busOff = [];
    const wasAttached = !!(labEl && document.body.contains(labEl));
    if (labEl && labEl.parentNode) labEl.parentNode.removeChild(labEl);
    labEl = null;
    gridEl = null;
    jobEl = null;
    if (wasAttached && hadDock && UI.setDockVisible) UI.setDockVisible(!dockWasHidden);
    hadDock = false;
    if (!document.querySelector('#scene-ui .shop, #scene-ui .sky-army, #scene-ui .sheet, #scene-ui .sky-spells, #modal-root .modal-bg')) {
      document.body.classList.remove('sky-panel-open');
    }
  };
})();
