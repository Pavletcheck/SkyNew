/* SkyNew — «Снежные сугробы» в деревне: лёгкий процедурный canvas-визуал
 * и тап-расчистка без бригады. Сугробы не здания: хранятся в
 * save.eventNy26.drifts, не входят в buildings и не блокируют стройку
 * (при стройке на клетке сугроб убирается через State.place/move hook).
 */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  const NV = Sky.NyVillage = Sky.NyVillage || {};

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
  function toast(text, kind, ic) {
    try { if (Sky.UI && typeof Sky.UI.toast === 'function') Sky.UI.toast(text, kind, ic); } catch (e) { /* ignore */ }
  }
  function sfx(name) {
    try { if (Sky.Audio && typeof Sky.Audio.play === 'function') Sky.Audio.play(name); } catch (e) { /* ignore */ }
  }

  NV.onEnter = function () {
    try {
      const E = Sky.Events;
      if (E && typeof E.syncDrifts === 'function') E.syncDrifts();
    } catch (e) { /* ignore */ }
  };

  /* Актуальные (нерасчищенные) сугробы для отрисовки/хит-теста.
     В catchup/ended новые не спавнятся и старые не показываются. */
  NV.driftsForVillage = function () {
    const E = Sky.Events;
    if (!E || typeof E.drifts !== 'function') return [];
    let info = E.drifts();
    if (info && info.phase === 'active' && info.day !== info.todayKey && typeof E.syncDrifts === 'function') {
      try { E.syncDrifts(); info = E.drifts(); } catch (e) { /* ignore */ }
    }
    if (!info || info.phase !== 'active' || !info.active) return [];
    const out = [];
    for (let i = 0; i < info.cells.length; i++) {
      const c = info.cells[i];
      if (!c || c.cleared) continue;
      out.push({ index: c.index, x: c.x, y: c.y, cleared: false });
    }
    return out;
  };

  NV.drawDrift = function (ctx, d, now) {
    const Iso = Sky.Iso;
    if (!Iso || !ctx || !d) return;
    const p = Iso.project(d.x + 0.5, d.y + 0.5);
    const decorative = qAllows('decor');
    const motion = !qReduced() && qAllows('motion');
    const pulse = motion ? (0.86 + 0.14 * Math.sin((now || 0) * 0.0035 + (d.x + d.y) * 0.7)) : 1;
    ctx.save();
    ctx.translate(p.x, p.y);

    // мягкая тень
    ctx.fillStyle = 'rgba(24, 48, 78, 0.16)';
    ctx.beginPath();
    ctx.ellipse(0, 1, 19, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // сугроб: три округлых «шапки»
    ctx.fillStyle = '#e9f5ff';
    ctx.strokeStyle = '#8fbfe2';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-19, 0);
    ctx.quadraticCurveTo(-17, -12, -6, -14);
    ctx.quadraticCurveTo(1, -21, 9, -13);
    ctx.quadraticCurveTo(19, -11, 19, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // блик снега
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.beginPath();
    ctx.ellipse(-3, -10, 8, 3.6, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(164, 207, 236, 0.55)';
    ctx.beginPath();
    ctx.ellipse(7, -6, 7, 3.2, 0.1, 0, Math.PI * 2);
    ctx.fill();

    if (decorative) {
      // маленькие искры у основания
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.arc(-14, -2, 1.6, 0, Math.PI * 2);
      ctx.arc(15, -3, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // бейдж-снежинка: подсказка, что сугроб можно расчистить тапом
    const by = -30;
    ctx.globalAlpha = pulse;
    ctx.fillStyle = '#2f6fb5';
    ctx.strokeStyle = '#eef8ff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, by, 8.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      const a = k * Math.PI / 3 + Math.PI / 6;
      const dx = Math.cos(a) * 4.6, dy = Math.sin(a) * 4.6;
      ctx.beginPath();
      ctx.moveTo(-dx, by - dy);
      ctx.lineTo(dx, by + dy);
      ctx.stroke();
    }
    ctx.restore();
  };

  NV.tryClearAt = function (x, y) {
    const E = Sky.Events;
    const S = Sky.State;
    if (!E || !S || !S.game) return false;
    // Не перехватываем тап по зданию/препятствию: они важнее.
    if (S.at && S.at(x, y)) return false;
    if (S.obstacleAt && S.obstacleAt(x, y)) return false;
    const list = NV.driftsForVillage();
    let found = null;
    for (let i = 0; i < list.length; i++) {
      if (list[i].x === x && list[i].y === y) { found = list[i]; break; }
    }
    if (!found || typeof E.clearDrift !== 'function') return false;
    const r = E.clearDrift(found.index);
    if (!r || !r.ok) {
      if (r && r.error === 'already_cleared') return false;
      if (r && (r.error === 'event_catchup' || r.error === 'event_not_active')) {
        toast('Сугробы доступны во время события', 'bad', '#i-lock');
      }
      return r ? r.error !== 'no_drift' : false;
    }
    sfx(r.milestone ? 'gem' : 'coin');
    let msg = 'Сугроб расчищен: +' + r.points + ' к очкам Маяков, +' + r.xp + ' опыта';
    if (r.milestone) msg += ' · ' + r.milestone + '-й сугроб: +1 алмаз!';
    toast(msg, r.milestone ? 'gem' : 'good', r.milestone ? '#i-gem' : '#i-compass');
    try {
      if (Sky.Art && Sky.Art.FX && Sky.Iso && typeof Sky.Iso.project === 'function') {
        const p = Sky.Iso.project(found.x + 0.5, found.y + 0.5);
        if (typeof Sky.Art.FX.text === 'function') {
          Sky.Art.FX.text(p.x, p.y - 22, '+' + r.points + ' очк.', '#bfeaff');
        }
      }
    } catch (e) { /* ignore */ }
    return true;
  };
})();
