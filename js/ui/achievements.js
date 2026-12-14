/* SkyNew — достижения: 5 групп, награды алмазами */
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
  function game() { return Sky.State && Sky.State.game; }
  function num(v) {
    v = Number(v);
    return isFinite(v) && v > 0 ? v : 0;
  }
  function stats(g) { return (g && g.stats) || {}; }
  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber)
      ? Sky.State.formatNumber(n) : String(Math.floor(n || 0));
  }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* без звука */ }
  }
  function toast(text, kind, ic) {
    if (UI.toast) UI.toast(text, kind, ic);
  }

  /* ---------- вспомогательные подсчёты (только безопасные поля) ---------- */
  function builtCount(g) {
    let n = 0;
    const list = (g && g.buildings) || [];
    for (let i = 0; i < list.length; i++) if ((list[i].level || 0) > 0) n++;
    return n;
  }
  function bestStars(g) {
    let best = 0;
    const log = (g && g.attackLog) || [];
    for (let i = 0; i < log.length; i++) {
      const s = Math.max(0, Math.min(3, Math.floor(Number(log[i] && log[i].stars) || 0)));
      if (s > best) best = s;
    }
    return best;
  }
  function armyFull(g) {
    try {
      const cap = Sky.State.armyCap ? Sky.State.armyCap() : 0;
      const used = Sky.State.armyUsed ? Sky.State.armyUsed() : 0;
      return cap > 0 && used >= cap ? 1 : 0;
    } catch (e) { return 0; }
  }
  function heroLevelOf(id) {
    try {
      return Sky.State && Sky.State.heroLevel ? num(Sky.State.heroLevel(id)) : 0;
    } catch (e) { return 0; }
  }
  function heroBest() {
    return Math.max(heroLevelOf('king'), heroLevelOf('queen'), heroLevelOf('prince'));
  }
  function thOf(g) {
    try { return Sky.State.thLevel ? Sky.State.thLevel() : 1; } catch (e) { return 1; }
  }

  /* ---------- группы ---------- */
  const GROUPS = [
    { id: 'all', name: 'Все', icon: 'star' },
    { id: 'citadel', name: 'Цитадель', icon: 'home' },
    { id: 'battles', name: 'Бои', icon: 'swords' },
    { id: 'wealth', name: 'Богатство', icon: 'gold' },
    { id: 'army', name: 'Армия', icon: 'shield' },
    { id: 'village', name: 'Деревня', icon: 'hammer' }
  ];
  /* ---------- награды ---------- */
  // Нерф экономики: все награды достижений урезаны примерно втрое.
  function gemReward(n) { return Math.max(1, Math.round(n / 3)); }

  /* ---------- список достижений (27, всего 122 алмаза) ---------- */
  const LIST = [
    /* Цитадель */
    {
      id: 'th2', group: 'citadel', title: 'Цитадель 2', icon: 'star',
      desc: 'Улучши цитадель до 2 уровня', goal: 2, reward: gemReward(10),
      progress: function (g) { return thOf(g); }
    },
    {
      id: 'th5', group: 'citadel', title: 'Цитадель 5', icon: 'home',
      desc: 'Улучши цитадель до 5 уровня', goal: 5, reward: gemReward(20),
      progress: function (g) { return thOf(g); }
    },
    {
      id: 'th8', group: 'citadel', title: 'Цитадель 8', icon: 'up',
      desc: 'Улучши цитадель до 8 уровня', goal: 8, reward: gemReward(30),
      progress: function (g) { return thOf(g); }
    },
    {
      id: 'th10', group: 'citadel', title: 'Цитадель 10', icon: 'star',
      desc: 'Прокачай цитадель до максимума', goal: 10, reward: gemReward(40),
      progress: function (g) { return thOf(g); }
    },

    /* Бои */
    {
      id: 'first_battle', group: 'battles', title: 'Первый бой', icon: 'swords',
      desc: 'Проведи первый бой', goal: 1, reward: gemReward(5),
      progress: function (g) { return num(stats(g).attacks); }
    },
    {
      id: 'battles10', group: 'battles', title: '10 боёв', icon: 'swords',
      desc: 'Проведи 10 боёв', goal: 10, reward: gemReward(10),
      progress: function (g) { return num(stats(g).attacks); }
    },
    {
      id: 'wins10', group: 'battles', title: '10 побед', icon: 'star',
      desc: 'Победи в 10 боях', goal: 10, reward: gemReward(10),
      progress: function (g) { return num(stats(g).wins); }
    },
    {
      id: 'wins30', group: 'battles', title: '30 побед', icon: 'shield',
      desc: 'Победи в 30 боях', goal: 30, reward: gemReward(20),
      progress: function (g) { return num(stats(g).wins); }
    },
    {
      id: 'stars100', group: 'battles', title: '100 звёзд', icon: 'star',
      desc: 'Собери 100 звёзд в боях', goal: 100, reward: gemReward(20),
      progress: function (g) { return num(stats(g).stars); }
    },
    {
      id: 'perfect', group: 'battles', title: 'Три звезды', icon: 'star',
      desc: 'Собери 3 звезды за один бой', goal: 3, reward: gemReward(10),
      progress: function (g) { return bestStars(g); }
    },
    {
      id: 'repel1', group: 'battles', title: 'Первая буря', icon: 'shield',
      desc: 'Отбей первую бурю', goal: 1, reward: gemReward(5),
      progress: function (g) { return num(g && g.raidsRepelled); }
    },
    {
      id: 'repel10', group: 'battles', title: '10 бурь', icon: 'shield',
      desc: 'Отбей 10 бурь', goal: 10, reward: gemReward(15),
      progress: function (g) { return num(g && g.raidsRepelled); }
    },
    {
      id: 'repel50', group: 'battles', title: '50 бурь', icon: 'home',
      desc: 'Отбей 50 бурь', goal: 50, reward: gemReward(25),
      progress: function (g) { return num(g && g.raidsRepelled); }
    },
    {
      id: 'cups100', group: 'battles', title: '100 кубков', icon: 'star',
      desc: 'Набери 100 кубков', goal: 100, reward: gemReward(15),
      progress: function (g) { return num(g && g.trophies); }
    },

    /* Богатство */
    {
      id: 'gold10k', group: 'wealth', title: '10К золота', icon: 'gold',
      desc: 'Собери 10 000 золота в боях', goal: 10000, reward: gemReward(5),
      progress: function (g) { return num(stats(g).lootGold); }
    },
    {
      id: 'gold100k', group: 'wealth', title: '100К золота', icon: 'gold',
      desc: 'Собери 100 000 золота в боях', goal: 100000, reward: gemReward(10),
      progress: function (g) { return num(stats(g).lootGold); }
    },
    {
      id: 'gold1m', group: 'wealth', title: 'Миллион золота', icon: 'gold',
      desc: 'Собери 1 000 000 золота в боях', goal: 1000000, reward: gemReward(20),
      progress: function (g) { return num(stats(g).lootGold); }
    },
    {
      id: 'elix100k', group: 'wealth', title: '100К эфира', icon: 'elixir',
      desc: 'Собери 100 000 эфира в боях', goal: 100000, reward: gemReward(10),
      progress: function (g) { return num(stats(g).lootElixir); }
    },

    /* Армия */
    {
      id: 'troops50', group: 'army', title: '50 воинов', icon: 'shield',
      desc: 'Обучи 50 воинов', goal: 50, reward: gemReward(5),
      progress: function (g) { return num(stats(g).troopsTrained); }
    },
    {
      id: 'troops250', group: 'army', title: '250 воинов', icon: 'people',
      desc: 'Обучи 250 воинов', goal: 250, reward: gemReward(10),
      progress: function (g) { return num(stats(g).troopsTrained); }
    },
    {
      id: 'army_full', group: 'army', title: 'Полная армия', icon: 'people',
      desc: 'Заполни все места в лагере', goal: 1, reward: gemReward(15),
      progress: armyFull
    },
    {
      id: 'spell_factory', group: 'army', title: 'Фабрика чар', icon: 'elixir',
      desc: 'Построй фабрику заклинаний', goal: 1, reward: gemReward(10),
      progress: function (g) {
        try { return Sky.State.spellFactoryLevel ? Sky.State.spellFactoryLevel() : 0; }
        catch (e) { return 0; }
      }
    },
    {
      id: 'hero1', group: 'army', title: 'Первый герой', icon: 'star',
      desc: 'Прокачай героя в Зале героев', goal: 1, reward: gemReward(10),
      progress: heroBest
    },

    /* Деревня */
    {
      id: 'obst10', group: 'village', title: '10 зарослей', icon: 'trash',
      desc: 'Убери 10 препятствий', goal: 10, reward: gemReward(5),
      progress: function (g) { return num(stats(g).obstacles); }
    },
    {
      id: 'obst50', group: 'village', title: '50 зарослей', icon: 'trash',
      desc: 'Убери 50 препятствий', goal: 50, reward: gemReward(10),
      progress: function (g) { return num(stats(g).obstacles); }
    },
    {
      id: 'build25', group: 'village', title: '25 построек', icon: 'hammer',
      desc: 'Построй 25 зданий', goal: 25, reward: gemReward(10),
      progress: builtCount
    },
    {
      id: 'builder1', group: 'village', title: 'Новая бригада', icon: 'people',
      desc: 'Найми третью бригаду', goal: 1, reward: gemReward(15),
      progress: function (g) { return Math.max(0, (num(g && g.builders) - 2)); }
    }
  ];

  const TOTAL = LIST.length;
  const TOTAL_REWARD = LIST.reduce(function (s, a) { return s + a.reward; }, 0);

  function bag(g) {
    if (!g) return {};
    if (!g.achievements || typeof g.achievements !== 'object') g.achievements = {};
    return g.achievements;
  }
  function safeProgress(a, g) {
    try {
      const v = a.progress ? a.progress(g) : 0;
      return Math.max(0, Math.min(a.goal, Math.floor(num(v))));
    } catch (e) { return 0; }
  }
  function isEarned(g, a) { return !!(g && g.achievements && g.achievements[a.id]); }
  function isReady(g, a) { return !isEarned(g, a) && safeProgress(a, g) >= a.goal; }

  function claimableList(g) {
    g = g || game();
    if (!g) return [];
    bag(g);
    return LIST.filter(function (a) { return isReady(g, a); });
  }
  function earnedCount(g) {
    g = g || game();
    if (!g || !g.achievements) return 0;
    let n = 0;
    LIST.forEach(function (a) { if (g.achievements[a.id]) n++; });
    return n;
  }
  function claimableCount() {
    const g = game();
    return g ? claimableList(g).length : 0;
  }

  /* ---------- начисление ---------- */
  function grant(list) {
    const g = game();
    if (!g || !list || !list.length) return 0;
    bag(g);
    let sum = 0;
    let got = 0;
    list.forEach(function (a) {
      if (g.achievements[a.id]) return;
      if (safeProgress(a, g) < a.goal) return;
      g.resources = g.resources || {};
      g.resources.gems = (g.resources.gems || 0) + a.reward;
      g.achievements[a.id] = Date.now();
      sum += a.reward;
      got++;
    });
    if (!got) return 0;
    if (Sky.State.changed) Sky.State.changed();
    sfx(got > 1 ? 'levelup' : 'gem');
    toast('+' + sum + ' алмазов!', 'gem', '#i-gem');
    if (UI.refresh) { try { UI.refresh(); } catch (e) { /* ignore */ } }
    const all = earnedCount(g) >= TOTAL;
    if (all) {
      setTimeout(function () {
        sfx('levelup');
        toast('Все достижения собраны!', 'gem', '#i-star');
      }, 350);
    }
    return got;
  }

  /* ---------- стили ---------- */
  UI._style('achievements', [
    '.ach-body{display:block;}',
    '.ach-top{display:flex;align-items:center;justify-content:space-between;gap:10px;',
    '  background:rgba(0,0,0,.22);border-radius:16px;padding:10px 12px;margin:0 0 8px;}',
    '.ach-count{display:flex;align-items:baseline;gap:6px;line-height:1;}',
    '.ach-count b{font-size:28px;color:#ffd257;}',
    '.ach-count span{font-size:14px;color:var(--dim);font-weight:800;}',
    '.ach-gems{display:flex;align-items:center;gap:5px;font-size:18px;font-weight:800;color:#bff2ff;}',
    '.ach-gems svg{width:22px;height:22px;}',
    '.ach-bar{height:16px;border-radius:999px;background:rgba(0,0,0,.35);overflow:hidden;',
    '  border:2px solid rgba(0,0,0,.28);}',
    '.ach-bar i{display:block;height:100%;border-radius:999px;',
    '  background:linear-gradient(90deg,#8aea9e,#43b45b);transition:width .2s ease;}',
    '.ach-bar.big{height:20px;margin:0 0 8px;}',
    '.ach-note{text-align:center;font-size:14px;color:var(--dim);margin:0 0 10px;}',
    '.ach-note b{color:#b8f7c4;}',

    '.ach-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px;}',
    '.ach-tab{appearance:none;border:2px solid rgba(0,0,0,.35);border-radius:999px;',
    '  background:rgba(0,0,0,.22);color:#cdd8ee;font:inherit;font-size:14px;font-weight:800;',
    '  padding:8px 11px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;gap:5px;}',
    '.ach-tab svg{width:17px;height:17px;}',
    '.ach-tab.on{background:linear-gradient(180deg,#ffe28a,#ffcf57);color:#3a2a00;border-color:#0f1729;}',
    '.ach-tab-badge{min-width:19px;height:19px;padding:0 5px;border-radius:999px;',
    '  background:#43b45b;color:#fff;font-size:11px;display:inline-flex;align-items:center;justify-content:center;}',
    '.ach-tab.on .ach-tab-badge{background:#1d6b30;}',
    '.ach-tab-badge[hidden]{display:none;}',

    '.ach-group{margin:0 0 12px;}',
    '.ach-group-head{display:flex;align-items:center;gap:7px;margin:0 0 6px;',
    '  font-size:15px;font-weight:900;color:#cdd8ee;}',
    '.ach-group-head svg{width:20px;height:20px;}',
    '.ach-group-head span{margin-left:auto;font-size:13px;color:var(--dim);font-weight:800;}',

    '.ach-list{display:flex;flex-direction:column;gap:8px;}',
    '.ach-card{display:grid;grid-template-columns:46px minmax(0,1fr) auto;gap:10px;align-items:center;',
    '  padding:9px 10px;border-radius:16px;background:rgba(0,0,0,.22);',
    '  border:2px solid transparent;}',
    '.ach-card.claim{border-color:#54c96b;background:rgba(84,201,107,.13);}',
    '.ach-card.got{background:rgba(84,201,107,.1);}',
    '.ach-ico{width:46px;height:46px;border-radius:13px;display:flex;align-items:center;justify-content:center;',
    '  background:rgba(0,0,0,.25);flex:none;}',
    '.ach-ico svg{width:30px;height:30px;}',
    '.ach-card.g-citadel .ach-ico{background:rgba(255,207,87,.18);}',
    '.ach-card.g-battles .ach-ico{background:rgba(127,183,255,.18);}',
    '.ach-card.g-wealth .ach-ico{background:rgba(246,201,69,.16);}',
    '.ach-card.g-army .ach-ico{background:rgba(201,111,240,.18);}',
    '.ach-card.g-village .ach-ico{background:rgba(84,201,107,.16);}',
    '.ach-main{min-width:0;}',
    '.ach-title{font-size:16px;font-weight:900;line-height:1.15;}',
    '.ach-desc{font-size:12.5px;color:var(--dim);line-height:1.2;margin-top:2px;}',
    '.ach-bar.small{height:10px;margin-top:6px;}',
    '.ach-meta{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:3px;',
    '  font-size:12px;font-weight:800;color:var(--dim);}',
    '.ach-reward{display:inline-flex;align-items:center;gap:3px;color:#bff2ff;}',
    '.ach-reward svg{width:15px;height:15px;}',
    '.ach-side{flex:none;display:flex;align-items:center;justify-content:center;}',
    '.ach-btn{min-height:56px;font-size:15px;padding:0 14px;border-radius:14px;}',
    '.ach-done{display:flex;align-items:center;gap:5px;color:#b8f7c4;font-size:13px;font-weight:800;}',
    '.ach-done svg{width:24px;height:24px;}',
    '.ach-lock{display:flex;align-items:center;justify-content:center;color:#7c8aa8;}',
    '.ach-lock svg{width:24px;height:24px;opacity:.7;}',
    '.ach-all-btn{width:100%;margin:0 0 12px;}',
    '.ach-all{display:flex;align-items:center;gap:10px;padding:12px;border-radius:16px;margin:0 0 12px;',
    '  background:linear-gradient(180deg,#fff1b8,#ffcf57);color:#3a2a00;border:3px solid #0f1729;}',
    '.ach-all svg{width:40px;height:40px;flex:none;}',
    '.ach-all b{display:block;font-size:18px;line-height:1.1;}',
    '.ach-all span{display:block;font-size:13px;line-height:1.2;margin-top:2px;}',

    '@media (max-width:430px){',
    '  .ach-card{grid-template-columns:46px minmax(0,1fr);}',
    '  .ach-side{grid-column:1 / -1;}',
    '  .ach-side .ach-btn{width:100%;}',
    '  .ach-done{width:100%;justify-content:center;padding:6px 0 2px;}',
    '  .ach-lock{width:100%;padding:4px 0 0;}',
    '  .ach-tab{font-size:13px;padding:8px 10px;}',
    '  .ach-count b{font-size:24px;}',
    '}'
  ].join('\n'));

  /* ---------- отрисовка ---------- */
  let modalEl = null;
  let filter = 'all';
  let scrollMem = 0;

  function tabHTML(gr, g) {
    const ready = gr.id === 'all'
      ? claimableList(g).length
      : claimableList(g).filter(function (a) { return a.group === gr.id; }).length;
    return '<button type="button" class="ach-tab' + (filter === gr.id ? ' on' : '') + '"' +
      ' data-tab="' + gr.id + '" aria-pressed="' + (filter === gr.id ? 'true' : 'false') + '">' +
      icon(gr.icon) + '<span>' + esc(gr.name) + '</span>' +
      '<span class="ach-tab-badge"' + (ready > 0 ? '' : ' hidden') + '>' + ready + '</span>' +
      '</button>';
  }

  function cardHTML(a, g) {
    const p = safeProgress(a, g);
    const pct = Math.max(0, Math.min(100, Math.round(p / a.goal * 100)));
    const earned = isEarned(g, a);
    const ready = !earned && p >= a.goal;
    let side;
    if (earned) {
      side = '<div class="ach-done">' + icon('check') + '<span>Получено</span></div>';
    } else if (ready) {
      side = '<button type="button" class="btn btn-green ach-btn" data-claim="' + a.id + '">' +
        icon('gem') + '<span>Забрать +' + a.reward + '</span></button>';
    } else {
      side = '<div class="ach-lock" aria-hidden="true">' + icon('lock') + '</div>';
    }
    return [
      '<div class="ach-card g-' + a.group + (earned ? ' got' : '') + (ready ? ' claim' : '') + '">',
      '  <div class="ach-ico">' + icon(a.icon) + '</div>',
      '  <div class="ach-main">',
      '    <div class="ach-title">' + esc(a.title) + '</div>',
      '    <div class="ach-desc">' + esc(a.desc) + '</div>',
      '    <div class="ach-bar small"><i style="width:' + pct + '%"></i></div>',
      '    <div class="ach-meta"><span>' + fmt(p) + ' / ' + fmt(a.goal) + '</span>',
      '      <span class="ach-reward">' + icon('gem') + '+' + a.reward + '</span></div>',
      '  </div>',
      '  <div class="ach-side">' + side + '</div>',
      '</div>'
    ].join('');
  }

  function groupHTML(gr, g) {
    const items = LIST.filter(function (a) { return a.group === gr.id; });
    if (!items.length) return '';
    let earned = 0;
    items.forEach(function (a) { if (isEarned(g, a)) earned++; });
    return [
      '<div class="ach-group">',
      '  <div class="ach-group-head">' + icon(gr.icon) + '<span style="margin:0">' + esc(gr.name) + '</span>',
      '    <span>' + earned + '/' + items.length + '</span></div>',
      '  <div class="ach-list">' + items.map(function (a) { return cardHTML(a, g); }).join('') + '</div>',
      '</div>'
    ].join('');
  }

  function render(resetScroll) {
    const g = game();
    if (!g || !UI.modal) return;
    bag(g);
    if (modalEl && modalEl.isConnected) scrollMem = modalEl.scrollTop || 0;
    if (resetScroll) scrollMem = 0;

    const earned = earnedCount(g);
    const ready = claimableList(g);
    const pct = Math.round(earned / TOTAL * 100);
    const gems = Sky.State.amount ? Sky.State.amount('gems') : 0;

    const shown = filter === 'all'
      ? GROUPS.filter(function (gr) { return gr.id !== 'all'; })
      : GROUPS.filter(function (gr) { return gr.id === filter; });
    const listHTML = shown.map(function (gr) { return groupHTML(gr, g); }).join('');

    const body = [
      '<div class="ach-body">',
      '  <div class="ach-top">',
      '    <div class="ach-count"><b>' + earned + '</b><span>из ' + TOTAL + '</span></div>',
      '    <div class="ach-gems">' + icon('gem') + '<b>' + fmt(gems) + '</b></div>',
      '  </div>',
      '  <div class="ach-bar big"><i style="width:' + pct + '%"></i></div>',
      earned >= TOTAL
        ? '<div class="ach-all">' + icon('star') + '<div><b>Все достижения!</b><span>Ты собрал все награды. Вот это да!</span></div></div>'
        : (ready.length
          ? '<div class="ach-note"><b>' + ready.length + '</b> наград ждут тебя!</div>'
          : '<div class="ach-note">Выполняй дела — и получай алмазы</div>'),
      ready.length
        ? '<button type="button" class="btn btn-green ach-all-btn" data-all="1">' +
          icon('gem') + '<span>Забрать всё +' + ready.reduce(function (s, a) { return s + a.reward; }, 0) + '</span></button>'
        : '',
      '  <div class="ach-tabs">' + GROUPS.map(function (gr) { return tabHTML(gr, g); }).join('') + '</div>',
      '  <div class="ach-list-wrap">' + listHTML + '</div>',
      '</div>'
    ].join('');

    modalEl = UI.modal({
      title: 'Достижения',
      icon: '#i-star',
      bodyHTML: body,
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }],
      dismissible: true
    });

    if (modalEl) {
      modalEl.scrollTop = scrollMem;
      const root = modalEl.querySelector('.ach-body');
      if (root) root.addEventListener('click', onClick);
    }
  }

  function onClick(ev) {
    const target = ev.target && ev.target.closest ? ev.target.closest('[data-tab],[data-claim],[data-all]') : null;
    if (!target) return;
    ev.preventDefault();
    ev.stopPropagation();

    const tab = target.getAttribute('data-tab');
    if (tab != null) {
      filter = tab;
      render(true);
      return;
    }

    const all = target.getAttribute('data-all');
    if (all != null) {
      grant(claimableList());
      render(false);
      return;
    }

    const id = target.getAttribute('data-claim');
    if (!id) return;
    const a = LIST.find(function (x) { return x.id === id; });
    if (!a) return;
    grant([a]);
    render(false);
  }

  function openAchievements() {
    const g = game();
    if (!g || !UI.modal) return;
    render(true);
  }

  /* ---------- публичный API ---------- */
  Sky.Achievements = {
    list: LIST,
    groups: GROUPS,
    total: TOTAL,
    totalReward: TOTAL_REWARD,
    progress: function (a, g) { return safeProgress(a, g || game()); },
    earned: isEarned,
    earnedCount: earnedCount,
    claimable: function (g) { return claimableList(g || game()); },
    claimableCount: claimableCount,
    claim: function (a) { return grant(a ? [a] : []); },
    claimAll: function () { return grant(claimableList()); },
    open: openAchievements
  };

  Sky.openAchievements = openAchievements;
  UI.openAchievements = openAchievements;

  if (Sky.Bus && Sky.Bus.on) {
    Sky.Bus.on('game:reset', function () {
      filter = 'all';
      scrollMem = 0;
      modalEl = null;
    });
  }
})();
