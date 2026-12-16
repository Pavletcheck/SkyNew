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
  let lastDailySig = '';
  let questsHidden = false;
  let busy = false;
  let view = 'quests';

  function game() { return Sky.State && Sky.State.game; }

  function ensureState(g) {
    if (!g.quests || typeof g.quests !== 'object') g.quests = {};
    if (!g.quests.claimed || typeof g.quests.claimed !== 'object') g.quests.claimed = {};
    return g.quests;
  }

  function isDone(q, g) {
    return !!(g.quests.claimed[q.id] || q.done(g));
  }

  function tutorialDone() {
    const g = game();
    if (!g) return false;
    ensureState(g);
    return QUESTS.every(function (q) { return isDone(q, g); });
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

  function councilReady() {
    try {
      return (Sky.State && Sky.State.dailyClaimableCount)
        ? Sky.State.dailyClaimableCount() : 0;
    } catch (e) { return 0; }
  }

  function councilTasks(weekly) {
    try {
      return (Sky.State && Sky.State.dailyTasks) ? Sky.State.dailyTasks(weekly) : [];
    } catch (e) { return []; }
  }

  function orderState() {
    try {
      return (Sky.State && Sky.State.dailyOrder)
        ? Sky.State.dailyOrder()
        : { picked: false, choices: [] };
    } catch (e) { return { picked: false, choices: [] }; }
  }

  function orderReady() {
    const o = orderState();
    return o.picked && o.ready ? 1 : 0;
  }

  function orderUnpicked() {
    try {
      if (!(Sky.State && Sky.State.dailyOrder)) return false;
      const o = Sky.State.dailyOrder();
      return !o || !o.picked;
    } catch (e) { return false; }
  }

  function councilRewardCount() {
    return councilReady() + orderReady();
  }

  function councilSignature() {
    const o = orderState();
    const orderSig = o.picked
      ? o.def.id + ':' + o.progress + ':' + (o.claimed ? 1 : 0)
      : 'none';
    return councilTasks(false).concat(councilTasks(true)).map(function (t) {
      return t.id + ':' + t.progress + ':' + (t.claimed ? 1 : 0);
    }).join('|') + '|order:' + orderSig;
  }

  /* ---------- стили ---------- */
  UI._style('quests', [
    '.sky-quests{position:absolute;right:8px;left:auto;top:calc(112px + var(--safe-t));z-index:14;',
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
    '  justify-content:center;line-height:1;font-weight:900;}',
    '.sky-quests .q-badge[hidden]{display:none;}',
    '.sky-quests.done{background:linear-gradient(180deg,#8aea9e,#43b45b);color:#0d3a18;}',
    '.sky-quests.done .q-badge{background:#1d6b30;color:#fff;}',
    '.sky-quests.council{background:linear-gradient(180deg,#5b6fa8,#34477a);}',
    '.sky-quests.remind .q-badge{background:linear-gradient(180deg,#ffe28a,#ffcf57);color:#3a2a00;',
    '  border:2px solid #0f1729;}',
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
    '.qtab-badge.remind{background:#ffcf57;color:#3a2a00;border:2px solid #0f1729;}',
    '.qtab.on .qtab-badge.remind{background:#ffcf57;color:#3a2a00;}',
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

    /* --- Совет острова --- */
    '.council-top{display:flex;align-items:center;gap:10px;background:rgba(0,0,0,.22);',
    '  border-radius:16px;padding:10px 12px;margin:0 0 10px;}',
    '.council-top > svg{width:38px;height:38px;flex:none;}',
    '.council-top-txt{flex:1;min-width:0;}',
    '.council-top-txt b{display:block;font-size:17px;line-height:1.1;}',
    '.council-top-txt span{display:block;font-size:12.5px;color:var(--dim);line-height:1.2;margin-top:2px;}',
    '.council-ready{min-width:38px;height:38px;padding:0 8px;border-radius:999px;flex:none;',
    '  display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:900;',
    '  background:linear-gradient(180deg,#ffe28a,#ffcf57);color:#3a2a00;border:2px solid #0f1729;}',
    '.council-list{display:flex;flex-direction:column;gap:8px;margin:0 0 6px;}',
    '.council-week-title{display:flex;align-items:center;gap:6px;margin:12px 0 7px;',
    '  font-size:13px;font-weight:900;color:var(--dim);letter-spacing:.3px;}',
    '.council-week-title svg{width:20px;height:20px;}',
    '.council-card{display:grid;grid-template-columns:44px minmax(0,1fr) auto;gap:9px;',
    '  align-items:center;padding:9px 10px;border-radius:16px;background:rgba(0,0,0,.22);',
    '  border:2px solid transparent;}',
    '.council-card.ready{border-color:#54c96b;background:rgba(84,201,107,.13);}',
    '.council-card.got{background:rgba(84,201,107,.09);}',
    '.council-ico{width:44px;height:44px;border-radius:13px;display:flex;align-items:center;',
    '  justify-content:center;background:rgba(0,0,0,.25);flex:none;}',
    '.council-ico svg{width:29px;height:29px;}',
    '.council-main{min-width:0;}',
    '.council-name{font-size:15px;font-weight:900;line-height:1.15;}',
    '.council-card.ready .council-name{color:#b8f7c4;}',
    '.council-bar{height:10px;margin-top:5px;}',
    '.council-meta{display:flex;align-items:center;justify-content:space-between;gap:6px;',
    '  margin-top:3px;font-size:12.5px;font-weight:800;color:var(--dim);}',
    '.council-reward{display:inline-flex;align-items:center;gap:3px;color:#b8f7c4;}',
    '.council-reward svg{width:15px;height:15px;}',
    '.council-side{flex:none;}',
    '.council-btn{min-height:56px;font-size:14px;padding:0 12px;border-radius:14px;}',
    '.council-done{display:flex;align-items:center;gap:4px;color:#b8f7c4;font-size:13px;font-weight:800;}',
    '.council-done svg{width:22px;height:22px;}',
    '.council-lock{color:#7c8aa8;display:flex;align-items:center;justify-content:center;}',
    '.council-lock svg{width:22px;height:22px;opacity:.7;}',
    '.council-note{display:flex;align-items:center;gap:8px;background:rgba(0,0,0,.2);',
    '  border-radius:14px;padding:8px 10px;margin:10px 0 2px;font-size:13px;line-height:1.25;color:#c9d6ee;}',
    '.council-note svg{width:24px;height:24px;flex:none;}',

    /* --- Приказ дня --- */
    '.order-box{background:linear-gradient(180deg,rgba(91,63,143,.38),rgba(0,0,0,.22));',
    '  border:2px solid rgba(203,182,255,.35);border-radius:18px;padding:10px;margin:0 0 10px;}',
    '.order-head{display:flex;align-items:center;gap:9px;margin:0 0 8px;}',
    '.order-head > svg{width:34px;height:34px;flex:none;}',
    '.order-head-txt{flex:1;min-width:0;}',
    '.order-head-txt b{display:block;font-size:17px;line-height:1.1;color:#e6ddff;}',
    '.order-head-txt span{display:block;font-size:12.5px;color:var(--dim);line-height:1.2;margin-top:2px;}',
    '.order-ready{min-width:34px;height:34px;padding:0 8px;border-radius:999px;flex:none;',
    '  display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:900;',
    '  background:linear-gradient(180deg,#ffe28a,#ffcf57);color:#3a2a00;border:2px solid #0f1729;}',
    '.order-choices{display:flex;flex-direction:column;gap:6px;}',
    '.order-choice{display:grid;grid-template-columns:36px minmax(0,1fr) auto;gap:8px;align-items:center;',
    '  width:100%;padding:8px 9px;border-radius:14px;border:2px solid rgba(0,0,0,.35);',
    '  background:rgba(0,0,0,.24);color:var(--text);font:inherit;text-align:left;cursor:pointer;}',
    '.order-choice:active{transform:translateY(1px);}',
    '.order-ico{width:36px;height:36px;border-radius:11px;display:flex;align-items:center;',
    '  justify-content:center;background:rgba(0,0,0,.26);flex:none;}',
    '.order-ico svg{width:24px;height:24px;}',
    '.order-txt{min-width:0;}',
    '.order-txt b{display:block;font-size:14.5px;line-height:1.15;}',
    '.order-txt i{display:block;font-style:normal;font-size:12px;color:var(--dim);line-height:1.2;margin-top:2px;}',
    '.order-reward{display:flex;flex-direction:column;align-items:flex-end;gap:2px;font-size:12.5px;',
    '  font-weight:900;white-space:nowrap;}',
    '.order-reward .r-gem{display:inline-flex;align-items:center;gap:2px;color:#8ff0ff;}',
    '.order-reward .r-gem svg{width:15px;height:15px;}',
    '.order-reward .r-bonus{display:inline-flex;align-items:center;gap:2px;color:#b8f7c4;font-weight:800;}',
    '.order-reward .r-bonus svg{width:14px;height:14px;}',
    '.order-active{display:grid;grid-template-columns:38px minmax(0,1fr);gap:9px;align-items:center;',
    '  padding:2px;border-radius:14px;}',
    '.order-active .order-ico{width:38px;height:38px;}',
    '.order-active .order-name{font-size:15px;font-weight:900;line-height:1.15;}',
    '.order-active .order-sub{font-size:12px;color:var(--dim);line-height:1.2;margin-top:2px;}',
    '.order-active .bar{height:10px;margin:6px 0 4px;}',
    '.order-meta{display:flex;align-items:center;justify-content:space-between;gap:6px;',
    '  font-size:12.5px;font-weight:800;color:var(--dim);}',
    '.order-claim{grid-column:1 / -1;width:100%;min-height:50px;margin-top:4px;}',
    '.order-wait{grid-column:1 / -1;display:flex;align-items:center;justify-content:center;gap:6px;',
    '  padding:8px 0 2px;font-size:13px;font-weight:800;color:#c9d6ee;}',
    '.order-wait svg{width:20px;height:20px;}',
    '.order-done{grid-column:1 / -1;display:flex;align-items:center;justify-content:center;gap:6px;',
    '  padding:8px 0 2px;font-size:13px;font-weight:800;color:#b8f7c4;}',
    '.order-done svg{width:22px;height:22px;}',

    '@media (max-width:430px){',
    '  .quest-tabs{gap:4px;}',
    '  .qtab{flex-direction:column;gap:2px;min-height:58px;font-size:12.5px;padding:5px 2px;}',
    '  .qtab svg{width:21px;height:21px;}',
    '  .council-card{grid-template-columns:40px minmax(0,1fr);}',
    '  .council-side{grid-column:1 / -1;}',
    '  .council-side .council-btn{width:100%;}',
    '  .council-done,.council-lock{width:100%;justify-content:center;padding:4px 0 1px;}',
    '}',

    '@media (max-width:520px){.sky-quests{left:auto;right:6px;font-size:14px;min-height:48px;padding:0 9px 0 7px;}}',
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
      view = tutorialDone() ? 'council' : 'quests';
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
    const right = hud.querySelector('.hud-right') || hud;
    const r = right.getBoundingClientRect();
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
    const tutorial = tutorialDone();
    const councilN = councilRewardCount();
    const unpicked = orderUnpicked();

    if (badgeEl) {
      if (tutorial) {
        // после туториала: «!» напоминает выбрать приказ дня
        badgeEl.hidden = !unpicked;
        badgeEl.textContent = unpicked ? '!' : '';
      } else {
        badgeEl.hidden = false;
        badgeEl.textContent = all ? '✓' : String(done);
      }
    }
    if (labelEl) labelEl.textContent = tutorial ? 'Дела' : 'Задания';
    if (iconEl) iconEl.innerHTML = icon(tutorial ? 'shield' : (all ? 'check' : 'star'));
    fab.classList.toggle('done', !tutorial && all);
    fab.classList.toggle('council', tutorial);
    fab.classList.toggle('remind', tutorial && unpicked);

    // до туториола показываем и достижения; после — награды Совета/Приказа
    const rewardN = tutorial ? councilN : (achReady() + councilN);
    if (achBadgeEl) {
      achBadgeEl.hidden = rewardN <= 0;
      const b = achBadgeEl.querySelector('b');
      if (b) b.textContent = rewardN;
    }

    let label;
    if (tutorial) {
      label = 'Дела: Совет острова и приказ дня';
      if (councilN > 0) label += '; наград к получению: ' + councilN;
      if (unpicked) label += '; выбери приказ дня';
    } else {
      label = 'Задания: выполнено ' + done + ' из ' + QUESTS.length;
      if (rewardN > 0) label += '; наград к получению: ' + rewardN;
    }
    fab.setAttribute('aria-label', label);
    // «Скрыть» больше не убирает кнопку навсегда — Совет/Приказ остаются доступны.
    fab.style.display = (!onVillage() || panelOpen()) ? 'none' : '';
  }

  // обновляем бейджи вкладок, пока панель открыта
  function updateTabs() {
    if (!questModal || !questModal.isConnected) return;
    const n = achReady();
    const badge = questModal.querySelector('[data-ach-badge]');
    if (badge) {
      badge.textContent = n;
      badge.hidden = n <= 0;
    }
    const cn = councilRewardCount();
    const unpicked = orderUnpicked();
    const cbadge = questModal.querySelector('[data-council-badge]');
    if (cbadge) {
      cbadge.textContent = cn > 0 ? String(cn) : (unpicked ? '!' : '0');
      cbadge.hidden = !(cn > 0 || unpicked);
      cbadge.classList.toggle('remind', unpicked && cn <= 0);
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

  function tabHTML(id, ic, label, badge, badgeText) {
    const on = view === id;
    let text = badgeText != null ? String(badgeText) : '';
    if (badgeText == null && badge > 0) text = String(badge);
    const show = text !== '';
    const remind = text === '!';
    return '<button type="button" class="qtab' + (on ? ' on' : '') + '" data-qtab="' + id + '"' +
      ' aria-pressed="' + (on ? 'true' : 'false') + '">' + icon(ic) + '<span>' + label + '</span>' +
      '<span class="qtab-badge' + (remind ? ' remind' : '') + '"' + (show ? '' : ' hidden') +
      ' data-' + id + '-badge>' + (show ? esc(text) : '0') + '</span></button>';
  }

  function tabsHTML() {
    const cN = councilRewardCount();
    const unpicked = orderUnpicked();
    const councilText = cN > 0 ? String(cN) : (unpicked ? '!' : '');
    const questsTab = questsHidden ? '' : tabHTML('quests', 'star', 'Задания', 0);
    return '<div class="quest-tabs">' +
      questsTab +
      tabHTML('council', 'shield', 'Совет', cN, councilText) +
      tabHTML('ach', 'gem', 'Достижения', achReady()) +
      '</div>';
  }

  function councilCardHTML(t, weekly) {
    const pct = Math.max(0, Math.min(100, Math.round(t.progress / t.goal * 100)));
    let side;
    if (t.claimed) {
      side = '<div class="council-done">' + icon('check') + '<span>Готово</span></div>';
    } else if (t.ready) {
      side = '<button type="button" class="btn btn-green council-btn" data-claim-' +
        (weekly ? 'week' : 'daily') + '="' + esc(t.id) + '">' +
        icon('gem') + '<span>Забрать</span></button>';
    } else {
      side = '<div class="council-lock" aria-hidden="true">' + icon('lock') + '</div>';
    }
    return [
      '<div class="council-card' + (t.claimed ? ' got' : '') + (t.ready ? ' ready' : '') + '">',
      '  <div class="council-ico">' + icon(t.icon) + '</div>',
      '  <div class="council-main">',
      '    <div class="council-name">' + esc(t.title) + '</div>',
      '    <div class="bar slim council-bar"><i style="width:' + pct + '%"></i></div>',
      '    <div class="council-meta"><span>' + t.progress + ' / ' + t.goal + '</span>',
      '      <span class="council-reward">' + icon('gem') + '+' + t.reward + '</span></div>',
      '  </div>',
      '  <div class="council-side">' + side + '</div>',
      '</div>'
    ].join('');
  }

  function orderRewardHTML(def) {
    const cur = def.bonus && def.bonus.currency ? def.bonus.currency : '';
    const amount = def.bonus && def.bonus.amount ? def.bonus.amount : 0;
    const bonus = cur && amount > 0
      ? '<span class="r-bonus">' + icon(cur === 'elixir' ? 'elixir' : 'gold') +
        '+' + amount + '</span>'
      : '';
    return '<div class="order-reward"><span class="r-gem">' + icon('gem') +
      '+' + def.reward + '</span>' + bonus + '</div>';
  }

  function orderHTML() {
    const o = orderState();
    if (!o.picked) {
      const choices = (o.choices || []).map(function (def) {
        return [
          '<button type="button" class="order-choice" data-order-pick="' + esc(def.id) + '">',
          '  <span class="order-ico">' + icon(def.icon) + '</span>',
          '  <span class="order-txt"><b>' + esc(def.title) + '</b><i>' + esc(def.desc) + '</i></span>',
          orderRewardHTML(def),
          '</button>'
        ].join('');
      }).join('');
      return [
        '<div class="order-box">',
        '  <div class="order-head">' + icon('star') +
          '<div class="order-head-txt"><b>Приказ дня</b>' +
          '<span>Выбери поручение — прогресс идёт только после выбора</span></div>' +
          '<div class="order-ready" aria-label="Нужно выбрать приказ">!</div></div>',
        '  <div class="order-choices">' + choices + '</div>',
        '</div>'
      ].join('');
    }

    const def = o.def;
    const pct = Math.max(0, Math.min(100, Math.round(o.progress / def.goal * 100)));
    let side = '';
    if (o.claimed) {
      side = '<div class="order-done">' + icon('check') + '<span>Приказ выполнен</span></div>';
    } else if (o.ready) {
      side = '<button type="button" class="btn btn-green order-claim" data-order-claim="1">' +
        icon('gem') + '<span>Забрать награду</span></button>';
    } else {
      side = '<div class="order-wait">' + icon('clock') + '<span>Выполняй приказ</span></div>';
    }
    return [
      '<div class="order-box">',
      '  <div class="order-head">' + icon('star') +
        '<div class="order-head-txt"><b>Приказ дня</b><span>Выбран на сегодня</span></div>' +
        (o.ready ? '<div class="order-ready">!</div>' : '') + '</div>',
      '  <div class="order-active">',
      '    <span class="order-ico">' + icon(def.icon) + '</span>',
      '    <div><div class="order-name">' + esc(def.title) + '</div>' +
        '<div class="order-sub">' + esc(def.desc) + '</div>' +
        '<div class="bar slim"><i style="width:' + pct + '%"></i></div>' +
        '<div class="order-meta"><span>' + o.progress + ' / ' + def.goal + '</span>' +
        orderRewardHTML(def) + '</div></div>',
      side,
      '  </div>',
      '</div>'
    ].join('');
  }

  function councilHTML() {
    const daily = councilTasks(false);
    const weekly = councilTasks(true);
    const all = daily.concat(weekly);
    const done = all.filter(function (t) { return t.claimed; }).length;
    const ready = all.filter(function (t) { return t.ready; }).length;
    const unpicked = orderUnpicked();
    const note = unpicked
      ? 'Выбери приказ дня — без выбора он не выполняется' + (ready > 0 ? ' · награды Совета ждут!' : '')
      : (ready > 0
        ? 'Награды ждут — забирай!'
        : (done >= all.length ? 'Все дела сделаны!' : 'Новые дела появятся завтра'));
    return [
      orderHTML(),
      '<div class="council-top">' + icon('star') +
        '<div class="council-top-txt"><b>Совет острова</b><span>3 дела на день и одно на неделю</span></div>' +
        '<div class="council-ready">' + done + '/' + all.length + '</div></div>',
      '<div class="council-list">' + daily.map(function (t) { return councilCardHTML(t, false); }).join('') + '</div>',
      '<div class="council-week-title">' + icon('clock') + '<span>На неделю</span></div>',
      '<div class="council-list">' + weekly.map(function (t) { return councilCardHTML(t, true); }).join('') + '</div>',
      '<div class="council-note">' + icon(ready > 0 ? 'gem' : 'star') + '<span>' + note + '</span></div>'
    ].join('');
  }

  function onPanelClick(ev) {
    const target = ev.target && ev.target.closest ? ev.target.closest('[data-qtab],[data-claim-daily],[data-claim-week],[data-order-pick],[data-order-claim]') : null;
    if (!target) return;
    ev.preventDefault();
    ev.stopPropagation();

    const tab = target.getAttribute('data-qtab');
    if (tab != null) {
      if (tab === 'ach') { openAchievementsPanel(); return; }
      view = tab === 'council' ? 'council' : 'quests';
      if (view === 'quests') questsHidden = false;
      openPanel();
      return;
    }

    const pickId = target.getAttribute('data-order-pick');
    if (pickId) {
      if (!Sky.State || !Sky.State.pickDailyOrder) return;
      const picked = Sky.State.pickDailyOrder(pickId);
      if (!picked || !picked.ok) {
        UI.toast((picked && picked.error) || 'Не получилось', 'bad', '#i-x');
        return;
      }
      try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play('click'); } catch (e) { /* mute */ }
      UI.toast('Приказ выбран: ' + picked.def.title, 'good', '#i-star');
      openPanel();
      const gg = game();
      if (gg) updateFab(gg);
      return;
    }

    if (target.getAttribute('data-order-claim') != null) {
      if (!Sky.State || !Sky.State.claimDailyOrder) return;
      const got = Sky.State.claimDailyOrder();
      if (!got || !got.ok) {
        UI.toast((got && got.error) || 'Не сейчас', 'bad', '#i-x');
        return;
      }
      try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play('gem'); } catch (e) { /* mute */ }
      UI.toast('Приказ выполнен: +' + got.reward + ' алмазов!', 'gem', '#i-gem');
      openPanel();
      const gg = game();
      if (gg) updateFab(gg);
      return;
    }

    const dailyId = target.getAttribute('data-claim-daily');
    const weekId = target.getAttribute('data-claim-week');
    const id = dailyId || weekId;
    if (!id || !Sky.State || !Sky.State.dailyClaim) return;
    const r = Sky.State.dailyClaim(id, !!weekId);
    if (!r || !r.ok) {
      UI.toast((r && r.error) || 'Не сейчас', 'bad', '#i-x');
      return;
    }
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play('gem'); } catch (e) { /* без звука */ }
    UI.toast('+' + r.reward + ' алмазов!', 'gem', '#i-gem');
    openPanel();
    const g = game();
    if (g) updateFab(g);
  }

  function openAchievementsPanel() {
    if (UI.closeModal) UI.closeModal();
    questModal = null;
    view = 'quests';
    if (Sky.openAchievements) { Sky.openAchievements(); return true; }
    if (UI.toast) UI.toast('Достижения загружаются…', 'bad', '#i-star');
    return false;
  }

  function openPanel() {
    const g = game();
    if (!g || !UI.modal) return;
    ensureState(g);
    if (view === 'quests' && questsHidden) view = 'council';
    if (Sky.State && Sky.State.dailyRefresh) Sky.State.dailyRefresh();
    let done = 0;
    let currentId = null;
    QUESTS.forEach(function (q) {
      if (isDone(q, g)) done++;
      else if (!currentId) currentId = q.id;
    });
    const all = done >= QUESTS.length;

    const questsBody = [
      '<div class="quest-progress">Выполнено ' + done + ' из ' + QUESTS.length + '</div>',
      '<div class="quest-list">' + QUESTS.map(function (q) { return rowHTML(q, g, currentId); }).join('') + '</div>',
      all ? '<div class="quest-done-note">Все задания выполнены!</div>' : ''
    ].join('');

    const body = tabsHTML() + (view === 'council' ? councilHTML() : questsBody);

    const actions = [];
    if (view === 'quests' && all) {
      actions.push({
        label: 'Скрыть', kind: 'dark', icon: '#i-x',
        onClick: function () {
          // Прячем только вкладку обучающих заданий; кнопка «Дела» с
          // Советом и Приказом дня остаётся на месте.
          questsHidden = true;
          view = 'council';
          updateFab(g);
          if (UI.toast) UI.toast('Задания скрыты — Совет и Приказ дня остались в «Делах»', 'good', '#i-shield');
        }
      });
    }
    actions.push({ label: 'Понятно', kind: 'primary', icon: '#i-check' });

    questModal = UI.modal({
      title: view === 'council' ? 'Совет острова' : 'Задания',
      icon: view === 'council' ? '#i-shield' : '#i-star',
      bodyHTML: body,
      actions: actions,
      dismissible: true
    });

    if (questModal) {
      const bodyEl = questModal.querySelector('.modal-body');
      if (bodyEl) bodyEl.addEventListener('click', onPanelClick);
    }
  }

  /* ---------- проверка и начисление ---------- */
  function check() {
    if (busy) return;
    const g = game();
    if (!g) return;
    ensureState(g);
    if (Sky.State && Sky.State.dailyRefresh) Sky.State.dailyRefresh();
    const dsig = councilSignature();
    const dailyMoved = dsig !== lastDailySig;
    if (dailyMoved) lastDailySig = dsig;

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
    const questMoved = sig !== lastSig;
    lastSig = sig;
    if (questModal && questModal.isConnected &&
      ((questMoved && view === 'quests') || (dailyMoved && view === 'council'))) {
      openPanel();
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
        questsHidden = false;
        lastSig = '';
        lastDailySig = '';
        view = 'quests';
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

  // Публичный API: после первых пяти заданий кнопка остаётся доступной
  // как «Дела»/«Совет», а профиль может открыть нужную вкладку напрямую.
  Sky.Quests = Sky.Quests || {};
  Sky.Quests.tutorialDone = tutorialDone;
  Sky.Quests.doneCount = function () {
    const g = game();
    if (!g) return 0;
    ensureState(g);
    return QUESTS.filter(function (q) { return isDone(q, g); }).length;
  };
  Sky.Quests.total = QUESTS.length;

  /* open('quests' | 'council' | 'ach'). Без аргумента — как раньше:
     открываем вкладку «Задания» (или «Совет», если задания скрыты). */
  Sky.Quests.open = function (v) {
    const g = game();
    if (!g) return false;
    if (v === 'ach') return openAchievementsPanel();
    if (v === 'council') {
      view = 'council';
      openPanel();
      return !!(questModal && questModal.isConnected !== false);
    }
    if (v === 'quests') {
      questsHidden = false;
      view = 'quests';
      openPanel();
      return !!(questModal && questModal.isConnected !== false);
    }
    view = questsHidden ? 'council' : 'quests';
    openPanel();
    return !!(questModal && questModal.isConnected !== false);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
