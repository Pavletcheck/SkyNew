/* SkyNew — окно выбора режима боя: «ПвП» или «ПвЕ» */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  if (typeof UI._style === 'function') {
    UI._style('attack', [
      '.atk-league{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:14px;',
      '  background:rgba(0,0,0,.32);border:2px solid rgba(255,255,255,.12);',
      '  border-left:5px solid var(--lg,#7bd389);margin-bottom:4px;box-shadow:0 3px 0 rgba(0,0,0,.25);}',
      '.atk-league-dot{width:14px;height:14px;border-radius:50%;flex:none;background:var(--lg,#7bd389);',
      '  box-shadow:0 0 0 3px rgba(255,255,255,.08);}',
      '.atk-league-main{flex:1;min-width:0;line-height:1.15;}',
      '.atk-league-main b{display:flex;align-items:center;gap:5px;font-size:16px;color:var(--lg,#7bd389);',
      '  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.atk-league-main b svg{width:18px;height:18px;flex:none;}',
      '.atk-league-main span{font-size:13px;color:#dbe6f7;white-space:nowrap;overflow:hidden;',
      '  text-overflow:ellipsis;display:block;margin-top:1px;}',
      '.atk-league-cups{flex:none;display:inline-flex;align-items:center;gap:4px;font-size:17px;',
      '  font-weight:900;color:#ffe9a8;white-space:nowrap;}',
      '.atk-league-cups svg{width:20px;height:20px;flex:none;}',
      '.atk-league-bar{display:block;height:10px;border-radius:999px;background:rgba(0,0,0,.42);',
      '  border:2px solid rgba(0,0,0,.35);overflow:hidden;margin:0 2px 10px;}',
      '.atk-league-bar i{display:block;height:100%;border-radius:999px;',
      '  background:linear-gradient(90deg,#9ef0aa,#54c96b);}',

      '.atk-nowar{display:flex;align-items:center;gap:8px;padding:9px 11px;margin:0 0 9px;',
      '  border-radius:14px;background:rgba(229,83,61,.22);border:2px solid rgba(255,154,136,.6);',
      '  color:#ffe6e0;font-size:14px;font-weight:800;line-height:1.25;}',
      '.atk-nowar svg{width:26px;height:26px;flex:none;}',

      '.atk-card{box-shadow:0 6px 0 rgba(0,0,0,.42),0 10px 22px rgba(0,0,0,.28);}',
      '.atk-card.pvp{background:linear-gradient(160deg,#b94b28 0%,#7d2114 100%);}',
      '.atk-card.pve{background:linear-gradient(160deg,#2e6fa8 0%,#183b6e 100%);}',
      '.atk-card.pvp.lite{background:linear-gradient(160deg,#b94b28 0%,#7d2114 100%);}',
      '.atk-card:focus-visible,.pvp-journal-link:focus-visible{outline:3px solid #ffe9a8;outline-offset:3px;}',
      '.atk-card:disabled{opacity:.52;filter:grayscale(.35);cursor:default;}',
      '.atk-card:disabled:active{transform:none;box-shadow:0 6px 0 rgba(0,0,0,.42),0 10px 22px rgba(0,0,0,.28);}',
      '.atk-sub{font-size:13.5px;line-height:1.18;font-weight:700;color:#f4f8ff;',
      '  text-shadow:0 1px 2px rgba(0,0,0,.45);white-space:normal;overflow-wrap:anywhere;}',
      '.atk-reward{display:block;font-size:13px;line-height:1.15;font-weight:700;color:#fff1c2;',
      '  text-shadow:0 1px 2px rgba(0,0,0,.45);overflow-wrap:anywhere;}',
      '.atk-pill{font-size:13px;background:rgba(0,0,0,.38);white-space:nowrap;}',
      '.atk-pill svg{width:17px;height:17px;}',
      '.pvp-journal-link{min-height:52px;font-size:15px;}',
      '.pvp-journal-link:focus-visible{outline:3px solid #ffe9a8;outline-offset:3px;}',
      '@media (max-width:430px){',
      '  .atk-card{min-height:196px;padding:12px 7px;}',
      '  .atk-name{font-size:24px;}',
      '  .atk-sub,.atk-reward,.atk-pill{font-size:13px;}',
      '  .atk-league-main b{font-size:15px;}',
      '  .atk-league-main span{font-size:13px;}',
      '  .pvp-journal-link{font-size:15px;}',
      '}'
    ].join('\n'));
  }

  function icon(id) {
    return UI._icon ? UI._icon(id) : '';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }

  function fmt(n) {
    if (Sky.State && Sky.State.formatNumber) return Sky.State.formatNumber(n || 0);
    return String(Math.round(n || 0));
  }

  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* без звука */ }
  }

  function cupsWord(n) {
    const v = Math.abs(Math.round(Number(n) || 0));
    if (v % 10 === 1 && v % 100 !== 11) return 'кубок';
    if (v % 10 >= 2 && v % 10 <= 4 && (v % 100 < 10 || v % 100 >= 20)) return 'кубка';
    return 'кубков';
  }

  function gemsWord(n) {
    const v = Math.abs(Math.round(Number(n) || 0));
    if (v % 10 === 1 && v % 100 !== 11) return 'алмаз';
    if (v % 10 >= 2 && v % 10 <= 4 && (v % 100 < 10 || v % 100 >= 20)) return 'алмаза';
    return 'алмазов';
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

  function normalizeStatus(st) {
    if (!st || typeof st !== 'object') {
      return { id: null, ok: false, allDone: false, reason: '', code: '' };
    }
    const id = st.id == null ? null : st.id;
    return {
      id: id,
      ok: !!st.ok,
      allDone: !!st.allDone,
      reason: st.reason ? String(st.reason) : '',
      code: st.code ? String(st.code) : ''
    };
  }

  function pveStatus() {
    if (Sky.Pve) {
      if (typeof Sky.Pve.nextStatus === 'function') {
        try {
          const st = Sky.Pve.nextStatus();
          if (st && typeof st === 'object') return normalizeStatus(st);
        } catch (e) { /* пробуем старый nextLevel ниже */ }
      }
      if (typeof Sky.Pve.nextLevel === 'function') {
        try {
          const id = Sky.Pve.nextLevel();
          if (id == null) {
            const info = totalStars();
            return normalizeStatus({
              id: null, ok: false, allDone: info.stars >= info.total,
              reason: info.stars >= info.total ? 'Все уровни пройдены' : ''
            });
          }
          let ok = true;
          let reason = '';
          if (typeof Sky.Pve.canPlay === 'function') {
            try {
              const can = Sky.Pve.canPlay(id);
              ok = !!(can && can.ok);
              reason = (can && can.reason) || '';
            } catch (e) { ok = true; }
          }
          return normalizeStatus({ id: id, ok: ok, allDone: false, reason: reason });
        } catch (e) { /* безопасный фолбэк ниже */ }
      }
    }
    return { id: null, ok: false, allDone: false, reason: '', code: '' };
  }

  function pveLevel(id) {
    if (id == null) return null;
    try {
      if (Sky.Pve && Sky.Pve.levels && Sky.Pve.levels[id]) return Sky.Pve.levels[id];
      if (Sky.PveData && Sky.PveData.levels && Sky.PveData.levels[id]) return Sky.PveData.levels[id];
      if (Sky.PveData && Array.isArray(Sky.PveData.list)) {
        for (let i = 0; i < Sky.PveData.list.length; i++) {
          if (Sky.PveData.list[i] && Sky.PveData.list[i].id === id) return Sky.PveData.list[i];
        }
        return Sky.PveData.list[id - 1] || null;
      }
    } catch (e) { /* ниже */ }
    return null;
  }

  function totalStars() {
    let stars = 0;
    let total = 150;
    if (Sky.Pve) {
      try {
        if (typeof Sky.Pve.totalStars === 'function') {
          const n = Number(Sky.Pve.totalStars());
          if (isFinite(n) && n >= 0) stars = Math.round(n);
        }
      } catch (e) { stars = 0; }
    }
    try {
      if (Sky.PveData && Number(Sky.PveData.totalStars) > 0) {
        total = Math.round(Number(Sky.PveData.totalStars));
      } else if (Sky.PveData && Array.isArray(Sky.PveData.list) && Sky.PveData.list.length) {
        total = Sky.PveData.list.length * 3;
      }
    } catch (e) { total = 150; }
    if (!(total > 0)) total = 150;
    if (stars > total) total = stars;
    return { stars: stars, total: total };
  }

  function rewardText(rw) {
    if (!rw || typeof rw !== 'object') return '';
    const parts = [];
    if (Number(rw.gold) > 0) parts.push('+' + fmt(rw.gold) + ' зол.');
    if (Number(rw.elixir) > 0) parts.push('+' + fmt(rw.elixir) + ' эфира');
    if (Number(rw.gems) > 0) parts.push('+' + Math.round(Number(rw.gems)) + ' ' + gemsWord(rw.gems));
    return parts.length ? 'Награда: ' + parts.join(' · ') : '';
  }

  function stats() {
    let starsInfo = { stars: 0, total: 150 };
    let status = { id: null, ok: false, allDone: false, reason: '', code: '' };
    let level = null;
    if (Sky.Pve || Sky.PveData) {
      starsInfo = totalStars();
      status = pveStatus();
      if (status.id != null) level = pveLevel(status.id);
    }
    const g = Sky.State && Sky.State.game;
    const trophies = (g && g.trophies) || 0;
    let th = 1;
    try { th = Sky.State && Sky.State.thLevel ? Sky.State.thLevel() : 1; } catch (e) { th = 1; }
    let armyUsed = null;
    try {
      if (Sky.State && typeof Sky.State.armyUsed === 'function') {
        const n = Number(Sky.State.armyUsed());
        if (isFinite(n)) armyUsed = n;
      }
    } catch (e) { armyUsed = null; }
    return {
      stars: starsInfo.stars,
      next: status.id,
      status: status,
      level: level,
      total: starsInfo.total,
      trophies: trophies,
      th: th,
      noTroops: armyUsed != null && armyUsed <= 0
    };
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
      ? 'Высшая лига — выше только звёзды'
      : 'До лиги «' + esc(prog.next.name) + '» — ещё ' + fmt(prog.left) + ' ' + cupsWord(prog.left);
    return [
      '<div class="atk-league" style="--lg:' + prog.league.color + '">',
      '  <span class="atk-league-dot"></span>',
      '  <span class="atk-league-main"><b>' + icon('cup') + esc(prog.league.name) + '</b>',
      '    <span>' + next + '</span></span>',
      '  <span class="atk-league-cups" aria-label="' + fmt(trophies) + ' ' + cupsWord(trophies) + '">' +
        icon('cup') + fmt(trophies) + '</span>',
      '</div>',
      '<div class="atk-league-bar"><i style="width:' + prog.pct + '%"></i></div>'
    ].join('');
  }

  function pveCardText(st) {
    if (st.status.allDone) return { sub: 'Все уровни пройдены', reward: '' };
    if (st.next == null) return { sub: 'Кампания', reward: '' };
    if (!st.status.ok) {
      return { sub: st.status.reason || ('Уровень ' + st.next + ' закрыт'), reward: '' };
    }
    const lv = st.level;
    if (!lv) return { sub: 'Уровень ' + st.next, reward: '' };
    const parts = [];
    if (lv.regionName) parts.push(lv.regionName);
    parts.push('Ур. ' + st.next);
    if (lv.name) parts.push(lv.name);
    return { sub: parts.join(' · '), reward: rewardText(lv.firstReward) };
  }

  function noTroopsBanner() {
    return [
      '<div class="atk-nowar" role="status">' + icon('i-shield') +
        '<span>Нет войск — сначала обучи войска в Тренировочном дворе.</span></div>'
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
      const pve = pveCardText(st);
      const noTroops = st.noTroops;
      const disabledAttr = noTroops ? ' disabled aria-disabled="true"' : '';
      const pvpSub = 'Разведка и бой за кубки';
      const pveSub = pve.sub;
      const pveReward = pve.reward;

      const bodyHTML = [
        leagueStrip(),
        noTroops ? noTroopsBanner() : '',
        '<div class="atk-hint">' + icon('i-swords') + '<span>Выбери, куда отправишь войска</span></div>',
        '<div class="atk-modes">',
        '  <button type="button" class="atk-card pvp" data-mode="pvp"' + disabledAttr + '>',
        '    <span class="atk-art">' + icon('i-swords') + '</span>',
        '    <span class="atk-name">ПвП</span>',
        '    <span class="atk-sub">' + esc(pvpSub) + '</span>',
        '    <span class="atk-pill">' + icon('cup') + ' ' + fmt(st.trophies) + ' кубков</span>',
        '  </button>',
        '  <button type="button" class="atk-card pve" data-mode="pve"' + disabledAttr + '>',
        '    <span class="atk-art">' + flagSvg() + '</span>',
        '    <span class="atk-name">ПвЕ</span>',
        '    <span class="atk-sub">' + esc(pveSub) + '</span>',
        pveReward ? '    <span class="atk-reward">' + esc(pveReward) + '</span>' : '',
        '    <span class="atk-pill">' + icon('i-star') + ' ' + st.stars + ' / ' + st.total + ' звёзд</span>',
        '  </button>',
        '</div>',
        '<button type="button" class="pvp-journal-link" data-open-journal>' +
          icon('i-swords') + '<span>Журнал боёв</span></button>'
      ].join('');

      const panel = UI.modal({
        title: 'В бой!',
        icon: 'i-shield',
        bodyHTML,
        actions: [{ label: 'Отмена', kind: 'dark' }]
      });

      const pick = (mode, ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (noTroops) {
          sfx('error');
          return;
        }
        sfx('click');
        UI.closeModal();
        if (mode === 'pvp') {
          startPvp();
        } else {
          Sky.Scenes.go('campaign');
        }
      };

      const pvp = panel.querySelector('[data-mode="pvp"]');
      const pveBtn = panel.querySelector('[data-mode="pve"]');
      if (pvp) pvp.addEventListener('click', (ev) => pick('pvp', ev));
      if (pveBtn) pveBtn.addEventListener('click', (ev) => pick('pve', ev));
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
