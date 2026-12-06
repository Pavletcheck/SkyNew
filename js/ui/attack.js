/* SkyNew — окно выбора режима боя: «ПвП» или «ПвЕ» */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  if (typeof UI._style === 'function') {
    UI._style('attack', [
      '.atk-league{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:14px;',
      '  background:rgba(0,0,0,.22);border:2px solid rgba(255,255,255,.08);',
      '  border-left:5px solid var(--lg,#7bd389);margin-bottom:4px;}',
      '.atk-league-dot{width:14px;height:14px;border-radius:50%;flex:none;background:var(--lg,#7bd389);',
      '  box-shadow:0 0 0 3px rgba(255,255,255,.08);}',
      '.atk-league-main{flex:1;min-width:0;line-height:1.15;}',
      '.atk-league-main b{display:block;font-size:15px;color:var(--lg,#7bd389);white-space:nowrap;',
      '  overflow:hidden;text-overflow:ellipsis;}',
      '.atk-league-main span{font-size:12px;color:var(--dim);white-space:nowrap;overflow:hidden;',
      '  text-overflow:ellipsis;display:block;}',
      '.atk-league-cups{flex:none;font-size:17px;font-weight:900;color:#ffe9a8;}',
      '.atk-league-bar{display:block;height:10px;border-radius:999px;background:rgba(0,0,0,.42);',
      '  border:2px solid rgba(0,0,0,.35);overflow:hidden;margin:0 2px 10px;}',
      '.atk-league-bar i{display:block;height:100%;border-radius:999px;',
      '  background:linear-gradient(90deg,#9ef0aa,#54c96b);}'
    ].join('\n'));
  }

  function icon(id) {
    return UI._icon ? UI._icon(id) : '';
  }

  function fmt(n) {
    if (Sky.State && Sky.State.formatNumber) return Sky.State.formatNumber(n || 0);
    return String(Math.round(n || 0));
  }

  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* без звука */ }
  }

  function flagSvg() {
    return [
      '<svg class="atk-flag" viewBox="0 0 48 48" aria-hidden="true">',
      '<path d="M13 5v39" stroke="#20304d" stroke-width="7" stroke-linecap="round"/>',
      '<path d="M16 7h24l-6.5 9.5L40 26H16z" fill="#54c96b" stroke="#1d6b30" stroke-width="3" stroke-linejoin="round"/>',
      '<path d="M19 10h15" stroke="#c9ffd5" stroke-width="2.4" stroke-linecap="round" opacity=".85"/>',
      '</svg>'
    ].join('');
  }

  function pveStatus() {
    if (Sky.Pve && typeof Sky.Pve.nextStatus === 'function') return Sky.Pve.nextStatus();
    if (Sky.Pve && typeof Sky.Pve.nextLevel === 'function') {
      const id = Sky.Pve.nextLevel();
      if (id == null) return { id: null, ok: false, allDone: false, reason: '', code: '' };
      return { id, ok: true, allDone: false, reason: '', code: '' };
    }
    return { id: null, ok: false, allDone: false, reason: '', code: '' };
  }

  function stats() {
    let stars = 0;
    let total = 300;
    let status = { id: null, ok: false, allDone: false, reason: '', code: '' };
    if (Sky.Pve) {
      stars = Sky.Pve.totalStars();
      status = pveStatus();
      if (Sky.PveData && Sky.PveData.totalStars) total = Sky.PveData.totalStars;
    }
    const trophies = (Sky.State && Sky.State.game && Sky.State.game.trophies) || 0;
    let th = 1;
    try { th = Sky.State.thLevel(); } catch (e) { th = 1; }
    return { stars, next: status.id, status, total, trophies, th };
  }

  // ПвП: экран разведки (Sky.Pvp) на базе общего генератора; запасной вариант — сразу бой.
  function startPvp() {
    if (Sky.Pvp && typeof Sky.Pvp.openRecon === 'function') {
      try { Sky.Pvp.openRecon(); return; } catch (e) { console.warn('[attack] разведка', e); }
    }
    if (Sky.Match && typeof Sky.Match.start === 'function') {
      Sky.Match.start();
      return;
    }
    Sky.Scenes.go('battle', { th: stats().th });
  }

  function leagueStrip() {
    if (!Sky.Leagues) return '';
    const trophies = (Sky.State && Sky.State.game && Sky.State.game.trophies) || 0;
    const prog = Sky.Leagues.progress(trophies);
    const next = prog.max
      ? 'Высшая лига'
      : 'До «' + prog.next.name + '»: ' + fmt(prog.left) + ' кубков';
    return [
      '<div class="atk-league" style="--lg:' + prog.league.color + '">',
      '  <span class="atk-league-dot"></span>',
      '  <span class="atk-league-main"><b>' + prog.league.name + '</b>',
      '    <span>' + next + '</span></span>',
      '  <span class="atk-league-cups">' + fmt(trophies) + '</span>',
      '</div>',
      '<div class="atk-league-bar"><i style="width:' + prog.pct + '%"></i></div>'
    ].join('');
  }

  const AttackUI = {
    /* Открывает модалку выбора. Армия проверяется в village.attack(). */
    open() {
      if (!UI.modal) {
        // страховка: если UI ещё не загрузился — обычный ПвП
        startPvp();
        return;
      }
      const st = stats();
      let pveSub;
      if (st.status.allDone) pveSub = 'Все уровни пройдены';
      else if (st.status.ok) pveSub = st.next <= 10 ? 'Поход по карте' : 'Уровень ' + st.next;
      else pveSub = st.status.reason || 'Кампания закрыта';

      const bodyHTML = [
        leagueStrip(),
        '<div class="atk-hint">' + icon('i-swords') + '<span>Выбери, куда отправишь войска</span></div>',
        '<div class="atk-modes">',
        '  <button type="button" class="atk-card pvp" data-mode="pvp">',
        '    <span class="atk-art">' + icon('i-swords') + '</span>',
        '    <span class="atk-name">ПвП</span>',
        '    <span class="atk-sub">Разведка перед боем</span>',
        '    <span class="atk-pill">' + icon('i-star') + fmt(st.trophies) + ' кубков</span>',
        '  </button>',
        '  <button type="button" class="atk-card pve" data-mode="pve">',
        '    <span class="atk-art">' + flagSvg() + '</span>',
        '    <span class="atk-name">ПвЕ</span>',
        '    <span class="atk-sub">' + pveSub + '</span>',
        '    <span class="atk-pill">' + icon('i-star') + st.stars + ' / ' + st.total + '</span>',
        '  </button>',
        '</div>',
        '<button type="button" class="pvp-journal-link" data-open-journal>' +
          icon('i-swords') + '<span>Журнал боёв</span></button>'
      ].join('');

      const panel = UI.modal({
        title: 'В бой!',
        icon: 'i-shield',
        bodyHTML,
        actions: [{ label: 'Позже', kind: 'dark' }]
      });

      const pick = (mode, ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        sfx('click');
        UI.closeModal();
        if (mode === 'pvp') {
          startPvp();
        } else {
          Sky.Scenes.go('campaign');
        }
      };

      const pvp = panel.querySelector('[data-mode="pvp"]');
      const pve = panel.querySelector('[data-mode="pve"]');
      if (pvp) pvp.addEventListener('click', (ev) => pick('pvp', ev));
      if (pve) pve.addEventListener('click', (ev) => pick('pve', ev));
      const journal = panel.querySelector('[data-open-journal]');
      if (journal) journal.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        sfx('click');
        UI.closeModal();
        if (Sky.Pvp && typeof Sky.Pvp.openJournal === 'function') Sky.Pvp.openJournal();
      });
    }
  };

  Sky.AttackUI = AttackUI;
})();
