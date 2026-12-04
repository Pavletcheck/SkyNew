/* SkyNew — обучающие задания (квесты) */
(function () {
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  function icon(id) { return UI._icon ? UI._icon(id) : ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function thName() {
    const d = Sky.Data && Sky.Data.buildings && Sky.Data.buildings.townhall;
    return (d && d.name) || 'Цитадель';
  }

  const QUESTS = [
    {
      id: 'build', title: 'Построй здание', icon: '#i-hammer', reward: 10,
      done: function (g) {
        let n = 0;
        for (let i = 0; i < g.buildings.length; i++) if ((g.buildings[i].level || 0) > 0) n++;
        return n > 8;
      }
    },
    {
      id: 'knights', title: 'Обучи 3 рыцарей', icon: '#i-shield', reward: 10,
      done: function (g) { return ((g.army && g.army.knight) || 0) >= 3; }
    },
    {
      id: 'upgrade1', title: 'Улучши любое здание', icon: '#i-up', reward: 10,
      done: function (g) {
        for (let i = 0; i < g.buildings.length; i++) if ((g.buildings[i].level || 0) >= 2) return true;
        return false;
      }
    },
    {
      id: 'battle', title: 'Проведи первый бой', icon: '#i-swords', reward: 15,
      done: function (g) { return ((g.attackLog && g.attackLog.length) || 0) >= 1; }
    },
    {
      id: 'th2', title: function () { return 'Улучши ' + thName() + ' до 2'; }, icon: '#i-star', reward: 25,
      done: function () { return Sky.State.thLevel && Sky.State.thLevel() >= 2; }
    }
  ];

  let fab = null;
  let badgeEl = null;
  let achBadgeEl = null;
  let labelEl = null;
  let iconEl = null;
  let questModal = null;
  let lastSig = '';
  let hidden = false;
  let busy = false;

  function game() { return Sky.State && Sky.State.game; }

  function ensureState(g) {
    if (!g.quests || typeof g.quests !== 'object') g.quests = {};
    if (!g.quests.claimed || typeof g.quests.claimed !== 'object') g.quests.claimed = {};
    return g.quests;
  }

  function isDone(q, g) {
    return !!(g.quests.claimed[q.id] || q.done(g));
  }

  function signature(g) {
    return QUESTS.map(function (q) {
      return g.quests.claimed[q.id] ? 'c' : (q.done(g) ? 'd' : '-');
    }).join('');
  }

  function titleOf(q) {
    return typeof q.title === 'function' ? q.title() : q.title;
  }

  function onVillage() {
    const sc = Sky.Scenes && Sky.Scenes.currentName;
    return !sc || sc === 'village';
  }

  function panelOpen() {
    return !!(document.querySelector('#scene-ui .shop') ||
      document.querySelector('#scene-ui .sky-army') ||
      document.querySelector('#scene-ui .sheet') ||
      document.querySelector('#modal-root .modal-bg'));
  }

  // сколько достижений можно забрать прямо сейчас (0, если модуль ещё не загружен)
  function achReady() {
    try {
      return (Sky.Achievements && Sky.Achievements.claimableCount)
        ? Sky.Achievements.claimableCount() : 0;
    } catch (e) { return 0; }
  }

  /* ---------- стили ---------- */
  UI._style('quests', [
    '.sky-quests{position:absolute;left:8px;top:calc(96px + var(--safe-t));z-index:14;',
    '  display:flex;align-items:center;gap:6px;min-height:48px;padding:0 10px 0 7px;',
    '  border:3px solid var(--line,#0f1729);border-radius:999px;',
    '  background:linear-gradient(180deg,#46588a,#2b3a5b);color:var(--text);',
    '  font:inherit;font-size:14px;font-weight:800;line-height:1;cursor:pointer;',
    '  box-shadow:0 4px 0 rgba(0,0,0,.32);white-space:nowrap;}',
    '.sky-quests:active{transform:translateY(3px);box-shadow:0 1px 0 rgba(0,0,0,.32);}',
    '.sky-quests .q-fab-ico{width:24px;height:24px;display:flex;align-items:center;justify-content:center;flex:none;}',
    '.sky-quests .q-fab-ico svg{width:24px;height:24px;}',
    '.sky-quests .q-badge{min-width:22px;height:22px;padding:0 6px;border-radius:999px;',
    '  background:var(--danger);color:#fff;font-size:12px;display:flex;align-items:center;',
    '  justify-content:center;line-height:1;}',
    '.sky-quests.done{background:linear-gradient(180deg,#8aea9e,#43b45b);color:#0d3a18;}',
    '.sky-quests.done .q-badge{background:#1d6b30;color:#fff;}',
    '.sky-quests .q-gem-badge{min-width:22px;height:22px;padding:0 6px;border-radius:999px;',
    '  background:linear-gradient(180deg,#8aea9e,#43b45b);color:#0d3a18;font-size:12px;font-weight:900;',
    '  display:flex;align-items:center;justify-content:center;gap:2px;line-height:1;}',
    '.sky-quests .q-gem-badge svg{width:14px;height:14px;}',
    '.sky-quests .q-gem-badge[hidden]{display:none;}',

    '.quest-tabs{display:flex;gap:6px;margin:0 0 10px;}',
    '.qtab{flex:1;appearance:none;border:2px solid rgba(0,0,0,.35);border-radius:999px;',
    '  background:rgba(0,0,0,.22);color:#cdd8ee;font:inherit;font-size:15px;font-weight:800;',
    '  padding:9px 8px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;',
    '  justify-content:center;gap:6px;}',
    '.qtab svg{width:19px;height:19px;}',
    '.qtab.on{background:linear-gradient(180deg,#ffe28a,#ffcf57);color:#3a2a00;border-color:#0f1729;}',
    '.qtab-badge{min-width:19px;height:19px;padding:0 5px;border-radius:999px;background:#43b45b;',
    '  color:#fff;font-size:11px;display:inline-flex;align-items:center;justify-content:center;}',
    '.qtab.on .qtab-badge{background:#1d6b30;}',
    '.qtab-badge[hidden]{display:none;}',

    '.quest-progress{text-align:center;color:var(--dim);font-size:15px;margin:0 0 8px;}',
    '.quest-list{display:flex;flex-direction:column;gap:8px;margin:2px 0 6px;}',
    '.quest-row{display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:14px;',
    '  background:rgba(0,0,0,.2);border:2px solid transparent;}',
    '.quest-row.current{border-color:var(--accent,#ffcf57);background:rgba(255,207,87,.1);}',
    '.quest-row.done{background:rgba(84,201,107,.15);}',
    '.quest-row.done .q-title{color:#b8f7c4;}',
    '.quest-ico{width:38px;height:38px;flex:none;display:flex;align-items:center;justify-content:center;',
    '  border-radius:12px;background:rgba(0,0,0,.22);}',
    '.quest-ico svg{width:26px;height:26px;}',
    '.quest-txt{flex:1;min-width:0;}',
    '.q-title{font-size:15px;line-height:1.15;}',
    '.q-reward{display:flex;align-items:center;gap:4px;font-size:13px;color:#b8f7c4;margin-top:3px;}',
    '.q-reward svg{width:16px;height:16px;}',
    '.quest-mark{width:30px;height:30px;flex:none;border-radius:50%;border:2px solid rgba(255,255,255,.22);',
    '  display:flex;align-items:center;justify-content:center;color:#fff;font-size:18px;font-weight:900;line-height:1;}',
    '.quest-row.done .quest-mark{background:#43b45b;border-color:#1d6b30;}',
    '.quest-done-note{text-align:center;color:#b8f7c4;font-size:16px;margin:6px 0 2px;}',

    '@media (max-width:520px){.sky-quests{left:6px;font-size:14px;min-height:48px;padding:0 9px 0 7px;}}',
    '@media (max-width:380px){.sky-quests .q-fab-ico,.sky-quests .q-fab-ico svg{width:22px;height:22px;}}'
  ].join('\n'));

  /* ---------- кнопка-свиток ---------- */
  function buildFab() {
    if (fab) return;
    fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'sky-quests';
    fab.innerHTML = '<span class="q-fab-ico">' + icon('star') + '</span>' +
      '<span class="q-fab-txt">Задания</span>' +
      '<span class="q-badge">0</span>' +
      '<span class="q-gem-badge" hidden>' + icon('gem') + '<b>0</b></span>';
    fab.addEventListener('click', function (ev) {
      ev.stopPropagation();
      openPanel();
    });
    (document.getElementById('ui') || document.body).appendChild(fab);
    badgeEl = fab.querySelector('.q-badge');
    achBadgeEl = fab.querySelector('.q-gem-badge');
    labelEl = fab.querySelector('.q-fab-txt');
    iconEl = fab.querySelector('.q-fab-ico');
  }

  function placeFab() {
    if (!fab || fab.style.display === 'none') return;
    const hud = document.getElementById('hud');
    if (!hud) return;
    const r = hud.getBoundingClientRect();
    const top = Math.max(56, Math.round(r.bottom + 8));
    if (fab.dataset.top !== String(top)) {
      fab.dataset.top = String(top);
      fab.style.top = top + 'px';
    }
  }

  function updateFab(g) {
    if (!fab) return;
    const done = g ? QUESTS.filter(function (q) { return isDone(q, g); }).length : 0;
    const all = done >= QUESTS.length;
    if (badgeEl) badgeEl.textContent = all ? '✓' : String(done);
    if (labelEl) labelEl.textContent = all ? 'Задания выполнены' : 'Задания';
    if (iconEl) iconEl.innerHTML = icon(all ? 'check' : 'star');
    fab.classList.toggle('done', all);
    const achN = achReady();
    if (achBadgeEl) {
      achBadgeEl.hidden = achN <= 0;
      const b = achBadgeEl.querySelector('b');
      if (b) b.textContent = achN;
    }
    fab.setAttribute('aria-label', 'Задания: выполнено ' + done + ' из ' + QUESTS.length +
      (achN > 0 ? '; достижений к получению: ' + achN : ''));
    fab.style.display = (hidden || !onVillage() || panelOpen()) ? 'none' : '';
  }

  // обновляем бейдж на вкладке «Достижения», пока панель открыта
  function updateTabs() {
    if (!questModal || !questModal.isConnected) return;
    const n = achReady();
    const badge = questModal.querySelector('[data-ach-badge]');
    if (badge) {
      badge.textContent = n;
      badge.hidden = n <= 0;
    }
  }

  /* ---------- панель ---------- */
  function rowHTML(q, g, currentId) {
    const done = isDone(q, g);
    return [
      '<div class="quest-row' + (done ? ' done' : '') + (!done && currentId === q.id ? ' current' : '') + '">',
      '  <div class="quest-ico">' + icon(q.icon) + '</div>',
      '  <div class="quest-txt">',
      '    <div class="q-title">' + esc(titleOf(q)) + '</div>',
      '    <div class="q-reward">' + icon('gem') + '<span>+' + q.reward + '</span></div>',
      '  </div>',
      '  <div class="quest-mark">' + (done ? '✓' : '') + '</div>',
      '</div>'
    ].join('');
  }

  function openPanel() {
    const g = game();
    if (!g || !UI.modal) return;
    ensureState(g);
    let done = 0;
    let currentId = null;
    QUESTS.forEach(function (q) {
      if (isDone(q, g)) done++;
      else if (!currentId) currentId = q.id;
    });
    const all = done >= QUESTS.length;

    const achN = achReady();
    const body = [
      '<div class="quest-tabs">',
      '  <button type="button" class="qtab on" aria-pressed="true">' + icon('star') + '<span>Задания</span></button>',
      '  <button type="button" class="qtab" data-ach aria-pressed="false">' + icon('gem') +
        '<span>Достижения</span><span class="qtab-badge" data-ach-badge' +
        (achN > 0 ? '>' + achN : ' hidden>0') + '</span></button>',
      '</div>',
      '<div class="quest-progress">Выполнено ' + done + ' из ' + QUESTS.length + '</div>',
      '<div class="quest-list">' + QUESTS.map(function (q) { return rowHTML(q, g, currentId); }).join('') + '</div>',
      all ? '<div class="quest-done-note">Все задания выполнены!</div>' : ''
    ].join('');

    const actions = [];
    if (all) {
      actions.push({
        label: 'Скрыть', kind: 'dark', icon: '#i-x',
        onClick: function () {
          hidden = true;
          updateFab(g);
        }
      });
    }
    actions.push({ label: 'Понятно', kind: 'primary', icon: '#i-check' });

    questModal = UI.modal({
      title: 'Задания',
      icon: '#i-star',
      bodyHTML: body,
      actions: actions,
      dismissible: true
    });

    if (questModal) {
      const achBtn = questModal.querySelector('[data-ach]');
      if (achBtn) achBtn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        if (UI.closeModal) UI.closeModal();
        questModal = null;
        if (Sky.openAchievements) Sky.openAchievements();
      });
    }
  }

  /* ---------- проверка и начисление ---------- */
  function check() {
    if (busy) return;
    const g = game();
    if (!g) return;
    ensureState(g);

    busy = true;
    try {
      const newly = [];
      QUESTS.forEach(function (q) {
        if (g.quests.claimed[q.id]) return;
        if (!q.done(g)) return;
        g.quests.claimed[q.id] = true;
        g.resources = g.resources || {};
        g.resources.gems = (g.resources.gems || 0) + q.reward;
        newly.push(q);
      });
      if (newly.length) {
        if (Sky.State && Sky.State.changed) Sky.State.changed();
        try {
          if (Sky.Audio && Sky.Audio.play) Sky.Audio.play('quest');
          if (Sky.Audio && Sky.Audio.duck) Sky.Audio.duck(1200, 0.7);
        } catch (e) { /* без звука */ }
        newly.forEach(function (q) {
          UI.toast('Задание выполнено! +' + q.reward + ' 💎', 'gem', '#i-check');
        });
      }
    } finally {
      busy = false;
    }

    buildFab();
    const sig = signature(g);
    if (sig !== lastSig) {
      lastSig = sig;
      if (questModal && questModal.isConnected) openPanel();
    }
    updateFab(g);
    updateTabs();
    requestAnimationFrame(placeFab);
  }

  /* ---------- подписки ---------- */
  function init() {
    if (Sky.Bus) {
      Sky.Bus.on('game:changed', check);
      Sky.Bus.on('tick', check);
      Sky.Bus.on('scene:changed', function () {
        if (questModal && questModal.isConnected) UI.closeModal();
        questModal = null;
        const g = game();
        if (g) updateFab(g);
        requestAnimationFrame(placeFab);
      });
      Sky.Bus.on('game:reset', function () {
        hidden = false;
        lastSig = '';
        questModal = null;
        check();
      });
    }
    // прячем кнопку, когда открыта любая панель/модалка
    const watch = function (id) {
      const el = document.getElementById(id);
      if (!el || !window.MutationObserver) return;
      new MutationObserver(function () {
        const g = game();
        if (g) updateFab(g);
        requestAnimationFrame(placeFab);
      }).observe(el, { childList: true });
    };
    watch('scene-ui');
    watch('modal-root');
    window.addEventListener('resize', function () { requestAnimationFrame(placeFab); });
    check();
    setTimeout(function () { check(); placeFab(); }, 500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
