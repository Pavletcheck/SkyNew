/* SkyNew — «Журнал бурь»: асинхронная оборона без реального боя */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  // Тестовый интервал можно переопределить: Sky.Defense.INTERVAL_MS = 60_000
  Sky.Defense = Sky.Defense || {};
  if (!(Sky.Defense.INTERVAL_MS > 0)) {
    Sky.Defense.INTERVAL_MS = (Sky.Config && Sky.Config.DEFENSE_INTERVAL_MS > 0)
      ? Sky.Config.DEFENSE_INTERVAL_MS : 8 * 3600 * 1000;
  }

  function icon(id) { return UI._icon ? UI._icon(id) : ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber) ? Sky.State.formatNumber(n || 0) : String(Math.floor(n || 0));
  }
  function state() { return Sky.State; }
  function game() { return Sky.State && Sky.State.game; }
  function onVillage() {
    return !!(Sky.Scenes && Sky.Scenes.currentName === 'village');
  }
  function panelOpen() {
    return !!document.querySelector('#modal-root .modal-bg') ||
      !!document.querySelector('#scene-ui .shop') ||
      !!document.querySelector('#scene-ui .sky-army') ||
      !!document.querySelector('#scene-ui .sheet');
  }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* без звука */ }
  }
  function toast(text, kind, ic) {
    if (UI.toast) UI.toast(text, kind, ic);
  }

  const RES = {
    gold: { name: 'золота', icon: 'gold' },
    elixir: { name: 'эфира', icon: 'elixir' },
    dark: { name: 'мрака', icon: 'dark' }
  };

  /* ---------- стили ---------- */
  UI._style('defense', [
    '.sky-defense-fab{position:absolute;right:8px;top:calc(168px + var(--safe-t));z-index:14;',
    '  display:flex;align-items:center;gap:6px;min-height:48px;padding:0 11px 0 8px;',
    '  border:3px solid var(--line,#0f1729);border-radius:999px;',
    '  background:linear-gradient(180deg,#7b5bc7,#4b338f);color:#ffe9ff;',
    '  font:inherit;font-size:14px;font-weight:800;line-height:1;cursor:pointer;',
    '  box-shadow:0 4px 0 rgba(0,0,0,.32);white-space:nowrap;}',
    '.sky-defense-fab:active{transform:translateY(3px);box-shadow:0 1px 0 rgba(0,0,0,.32);}',
    '.sky-defense-fab .d-ico{width:25px;height:25px;display:flex;align-items:center;justify-content:center;flex:none;}',
    '.sky-defense-fab .d-ico svg{width:25px;height:25px;}',
    '.sky-defense-fab .d-badge{min-width:22px;height:22px;padding:0 6px;border-radius:999px;',
    '  background:#e5533d;color:#fff;font-size:12px;display:flex;align-items:center;',
    '  justify-content:center;line-height:1;}',
    '.sky-defense-fab .d-badge[hidden]{display:none;}',
    '@media (max-width:520px){.sky-defense-fab{right:6px;font-size:13px;min-height:48px;padding:0 10px 0 7px;}}',

    '.df-top{display:flex;align-items:center;gap:8px;background:rgba(0,0,0,.22);border-radius:16px;',
    '  padding:10px 12px;margin:0 0 10px;font-size:14px;color:#cdd8ee;line-height:1.2;}',
    '.df-top svg{width:30px;height:30px;flex:none;}',
    '.df-top b{color:#ffe9a8;font-size:18px;}',
    '.df-top .df-rating{margin-left:auto;text-align:right;white-space:nowrap;}',
    '.df-shield{display:flex;align-items:center;gap:9px;background:rgba(127,183,255,.14);',
    '  border:2px solid rgba(127,183,255,.4);border-radius:16px;padding:9px 11px;margin:0 0 10px;',
    '  font-size:14px;line-height:1.2;color:#dcecff;}',
    '.df-shield svg{width:32px;height:32px;flex:none;}',
    '.df-shield b{color:#bfe0ff;}',
    '.df-note{text-align:center;font-size:14px;color:var(--dim);margin:0 0 10px;line-height:1.3;}',
    '.df-list{display:flex;flex-direction:column;gap:8px;}',
    '.df-card{display:flex;align-items:center;gap:10px;padding:10px;border-radius:16px;',
    '  background:rgba(0,0,0,.22);border:2px solid transparent;}',
    '.df-card.good{background:rgba(84,201,107,.13);border-color:rgba(84,201,107,.35);}',
    '.df-card.bad{border-color:rgba(229,83,61,.35);}',
    '.df-ico{width:48px;height:48px;flex:none;border-radius:14px;display:flex;align-items:center;',
    '  justify-content:center;background:rgba(0,0,0,.24);}',
    '.df-ico svg{width:30px;height:30px;}',
    '.df-main{flex:1;min-width:0;}',
    '.df-title{font-size:17px;font-weight:900;line-height:1.1;display:flex;align-items:center;gap:7px;flex-wrap:wrap;}',
    '.df-stars{font-size:18px;letter-spacing:1px;color:#ffd257;font-weight:900;line-height:1;}',
    '.df-card.bad .df-stars{color:#ff9a88;}',
    '.df-sub{font-size:13.5px;color:#c9d6ee;margin-top:4px;line-height:1.25;}',
    '.df-sub .df-loss{color:#ffb3a8;font-weight:800;}',
    '.df-sub .df-safe{color:#b8f7c4;font-weight:800;}',
    '.df-empty{text-align:center;padding:22px 10px;color:var(--dim);font-size:15px;line-height:1.35;}',
    '.df-empty svg{width:54px;height:54px;display:block;margin:0 auto 8px;opacity:.8;}',
    '.df-revenge{min-height:40px;margin-top:7px;padding:0 11px;font-size:13px;border-radius:12px;}',
    '.df-revenge svg{width:18px;height:18px;}',
    '.df-quiet{border-color:rgba(203,182,255,.45);background:rgba(122,82,199,.16);color:#e6ddff;}',
    '@media (max-width:430px){.df-title{font-size:16px;}.df-ico{width:44px;height:44px;}}'
  ].join('\n'));

  /* ---------- кнопка «Бури» ---------- */
  let fab = null;
  let badgeEl = null;
  let autoT = null;

  function buildFab() {
    if (fab) return;
    fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'sky-defense-fab';
    fab.innerHTML = '<span class="d-ico">' + icon('shield') + '</span>' +
      '<span>Бури</span><span class="d-badge" hidden>0</span>';
    fab.addEventListener('click', function (ev) {
      ev.stopPropagation();
      sfx('click');
      openJournal();
    });
    (document.getElementById('ui') || document.body).appendChild(fab);
    badgeEl = fab.querySelector('.d-badge');
  }

  function placeFab() {
    if (!fab || fab.style.display === 'none') return;
    const hud = document.getElementById('hud');
    if (!hud) return;
    const quest = document.querySelector('.sky-quests');
    const questVisible = quest && quest.style.display !== 'none';
    const base = questVisible ? quest.getBoundingClientRect().bottom
      : (hud.querySelector('.hud-right') || hud).getBoundingClientRect().bottom;
    const top = Math.max(56, Math.round(base + 8));
    if (fab.dataset.top !== String(top)) {
      fab.dataset.top = String(top);
      fab.style.top = top + 'px';
    }
  }

  function updateFab() {
    const g = game();
    if (!g || !fab) return;
    const locked = !(Sky.State && Sky.State.defenseUnlocked && Sky.State.defenseUnlocked());
    const n = Sky.State.unseenRaids ? Sky.State.unseenRaids() : 0;
    if (badgeEl) {
      badgeEl.textContent = n > 9 ? '9+' : String(n);
      badgeEl.hidden = n <= 0;
    }
    fab.setAttribute('aria-label', locked ? 'Бури откроются на Цитадели 2'
      : ('Журнал бурь' + (n > 0 ? ': новых ' + n : '')));
    fab.style.display = (onVillage() && !panelOpen() && !locked) ? '' : 'none';
    if (fab.style.display !== 'none') requestAnimationFrame(placeFab);
  }

  /* ---------- журнал ---------- */
  function lossText(loss) {
    const parts = [];
    if (!loss) return '';
    for (const cur of ['gold', 'elixir', 'dark']) {
      const v = Math.max(0, Math.floor(loss[cur] || 0));
      if (v > 0) parts.push('−' + fmt(v) + ' ' + RES[cur].name);
    }
    return parts.join(' · ');
  }

  function starsText(n) {
    n = Math.max(0, Math.min(3, Math.floor(n || 0)));
    return '★'.repeat(n) + '☆'.repeat(3 - n);
  }

  function statusText(r) {
    if (r.stars <= 0) return 'Отбита!';
    if (r.stars === 1) return 'Почти отбита';
    if (r.stars === 2) return 'Прорыв';
    return 'Разгром';
  }

  function cardHTML(r) {
    const good = !!r.repelled;
    const loss = lossText(r.loss);
    const sub = loss
      ? '<span class="df-loss">' + esc(loss) + '</span>'
      : '<span class="df-safe">Без потерь</span>';
    const age = Date.now() - Number(r.at || 0);
    const canRevenge = !!(r.attackerToken && r.real && age >= 0 && age < 24 * 3600 * 1000 && !r.revengeUsed);
    return [
      '<div class="df-card ' + (good ? 'good' : 'bad') + '">',
      '  <div class="df-ico">' + icon(good ? 'shield' : 'x') + '</div>',
      '  <div class="df-main">',
      '    <div class="df-title"><span>Буря №' + Math.max(1, r.id || 1) + '</span>',
      '      <span class="df-stars">' + starsText(r.stars) + '</span></div>',
      '    <div class="df-sub">' + esc(statusText(r)) + ' · ' + sub + '</div>',
      canRevenge ? '    <button type="button" class="btn btn-primary df-revenge" data-revenge="' +
        esc(r.id) + '">' + icon('swords') + '<span>Ответить</span></button>' : '',
      '  </div>',
      '</div>'
    ].join('');
  }

  function quietBanner() {
    const q = (Sky.State && Sky.State.quietStatus) ? Sky.State.quietStatus() : { active: false };
    if (!q.active) return '';
    const left = (Sky.Pvp && Sky.Pvp.formatLeft) ? Sky.Pvp.formatLeft(q.left)
      : Math.ceil(q.left / 60000) + 'м';
    return '<div class="df-shield df-quiet">' + icon('clock') +
      '<div><b>Тихий час</b><br>Входящих бурь нет ещё ' + esc(left) + '</div></div>';
  }

  function windLine() {
    const w = (Sky.State && Sky.State.wind) ? Sky.State.wind() : null;
    if (!w) return '';
    return '<div class="df-note">Ветер: <b style="color:#bfe0ff">' + esc(w.name) +
      '</b> · ' + esc(w.text) + '</div>';
  }

  function shieldBanner() {
    const left = (Sky.State && Sky.State.shieldLeft) ? Sky.State.shieldLeft() : 0;
    if (!(left > 0)) return '';
    const text = (Sky.Pvp && Sky.Pvp.formatLeft) ? Sky.Pvp.formatLeft(left)
      : Math.ceil(left / 60000) + 'м';
    return '<div class="df-shield">' + icon('shield') +
      '<div><b>Щит предков</b><br>Бури не придут ещё ' + esc(text) + '</div></div>';
  }

  function journalBody(g) {
    const unlocked = !(Sky.State && Sky.State.defenseUnlocked) || Sky.State.defenseUnlocked();
    // В журнале только реальные бури: старые фейковые записи игнорируем.
    const list = (Array.isArray(g.defenseLog) ? g.defenseLog : [])
      .filter(function (e) { return e && e.real === true; });
    const summary = Sky.State.defenseSummary ? Sky.State.defenseSummary() : { rating: 0, defenses: 0, walls: 0, traps: 0 };
    const top = [
      shieldBanner(),
      quietBanner(),
      '<div class="df-top">' + icon('shield') +
      '<div>Оборона <b>' + fmt(summary.rating) + '</b><br>' +
      'пушки ' + summary.defenses + ' · стены ' + summary.walls +
      (summary.traps > 0 ? ' · ловушки ' + summary.traps : '') + '</div>' +
      '<div class="df-rating">Звёзд<br><b>' + fmt(g.defenseStars || 0) + '</b></div></div>',
      windLine()
    ].join('');

    if (!unlocked) {
      return top + '<div class="df-empty">' + icon('lock') +
        'Бури откроются на Цитадели 2.<br>Пока журнал пуст.</div>';
    }

    if (!list.length) {
      return top + '<div class="df-empty">' + icon('shield') +
        'Пока тихо.<br>Реальных нападений ещё не было.</div>';
    }

    const cards = list.slice(0, 5).map(cardHTML).join('');
    return top +
      '<div class="df-note">Ты отбил <b style="color:#b8f7c4">' + fmt(g.raidsRepelled || 0) + '</b> бурь. Кубки не отнимаются.</div>' +
      '<div class="df-list">' + cards + '</div>' +
      (list.length > 5 ? '<div class="df-note">Показаны 5 последних бурь.</div>' : '');
  }

  function openFortify() {
    if (UI.closeModal) UI.closeModal();
    if (Sky.Village && typeof Sky.Village.openShop === 'function') {
      Sky.Village.openShop();
    } else if (UI.openShop) {
      UI.openShop({});
    } else {
      toast('Магазин загружается…', 'bad');
    }
  }

  function openJournal() {
    const g = game();
    if (!g || !UI.modal) return;
    if (Sky.State.markRaidsSeen) Sky.State.markRaidsSeen();
    sfx('open');
    const panel = UI.modal({
      title: 'Журнал бурь',
      icon: '#i-shield',
      bodyHTML: journalBody(g),
      actions: [
        { label: 'Укрепить', kind: 'primary', icon: '#i-hammer', onClick: openFortify },
        { label: 'Понятно', kind: 'dark', icon: '#i-check' }
      ],
      dismissible: true
    });
    if (panel) {
      const body = panel.querySelector('.modal-body');
      if (body) {
        body.addEventListener('click', function (ev) {
          const btn = ev.target && ev.target.closest ? ev.target.closest('[data-revenge]') : null;
          if (!btn) return;
          ev.preventDefault();
          ev.stopPropagation();
          const id = Math.floor(Number(btn.getAttribute('data-revenge')) || 0);
          const entry = (g.defenseLog || []).find(function (e) { return e && Number(e.id) === id; });
          if (!entry) return;
          if (!Sky.Pvp || typeof Sky.Pvp.startRevenge !== 'function') {
            toast('Ответные бури загружаются…', 'bad', '#i-swords');
            return;
          }
          sfx('click');
          Sky.Pvp.startRevenge(entry);
        });
      }
    }
    updateFab();
  }

  /* ---------- вход в деревню ---------- */
  function onVillageEnter() {
    if (!onVillage() || !game()) return;
    buildFab();
    // Автобурь больше нет: на входе только показываем уже реальные отчёты.
    updateFab();
    const n = (Sky.State && Sky.State.unseenRaids) ? Sky.State.unseenRaids() : 0;
    if (n > 0) {
      // Если поверх деревни уже открыта другая панель — только бейдж.
      if (panelOpen()) return;
      clearTimeout(autoT);
      autoT = setTimeout(function () {
        if (!onVillage() || panelOpen()) return;
        openJournal();
      }, 650);
    }
  }

  function init() {
    buildFab();
    updateFab();
    if (Sky.Bus && Sky.Bus.on) {
      Sky.Bus.on('scene:changed', function () {
        updateFab();
        if (onVillage()) onVillageEnter();
      });
      Sky.Bus.on('game:changed', updateFab);
      Sky.Bus.on('game:reset', function () {
        clearTimeout(autoT);
        updateFab();
        if (onVillage()) onVillageEnter();
      });
    }
    window.addEventListener('resize', function () { requestAnimationFrame(placeFab); });
    const watch = function (id) {
      const el = document.getElementById(id);
      if (!el || !window.MutationObserver) return;
      new MutationObserver(function () { updateFab(); }).observe(el, { childList: true });
    };
    watch('modal-root');
    watch('scene-ui');
    if (onVillage()) onVillageEnter();
  }

  UI.openDefense = openJournal;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  Sky.Defense.open = openJournal;
  // В игре авто-бурь нет: check() только смотрит состояние, если не передан
  // force (ручной вызов для отладки/тестов).
  Sky.Defense.check = function (opts) {
    const o = Object.assign({ now: Date.now() }, opts || {});
    return Sky.State.checkRaids(o);
  };
  Sky.Defense.refresh = updateFab;
})();
