/* SkyNew — окно выбора режима боя: «ПвП» или «ПвЕ» */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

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

  // ПвП: подбор по Цитадели и кубкам (Sky.Match), с запасным вариантом.
  function startPvp() {
    if (Sky.Match && typeof Sky.Match.start === 'function') {
      Sky.Match.start();
      return;
    }
    Sky.Scenes.go('battle', { th: stats().th });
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
        '<div class="atk-hint">' + icon('i-swords') + '<span>Выбери, куда отправишь войска</span></div>',
        '<div class="atk-modes">',
        '  <button type="button" class="atk-card pvp" data-mode="pvp">',
        '    <span class="atk-art">' + icon('i-swords') + '</span>',
        '    <span class="atk-name">ПвП</span>',
        '    <span class="atk-sub">Случайная база</span>',
        '    <span class="atk-pill">' + icon('i-star') + fmt(st.trophies) + ' кубков</span>',
        '  </button>',
        '  <button type="button" class="atk-card pve" data-mode="pve">',
        '    <span class="atk-art">' + flagSvg() + '</span>',
        '    <span class="atk-name">ПвЕ</span>',
        '    <span class="atk-sub">' + pveSub + '</span>',
        '    <span class="atk-pill">' + icon('i-star') + st.stars + ' / ' + st.total + '</span>',
        '  </button>',
        '</div>'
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
    }
  };

  Sky.AttackUI = AttackUI;
})();
