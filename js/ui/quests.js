/* SkyNew — обучающие задания (5 стартовых шагов).
 * Плавающей кнопки больше нет: задания и награды открываются в едином хабе
 * «Прогресс» (js/ui/progress_panel.js). */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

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
      done: function () { return !!(Sky.State && Sky.State.thLevel && Sky.State.thLevel() >= 2); }
    }
  ];

  let lastSig = '';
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

  function tutorialDone() {
    const g = game();
    if (!g) return false;
    ensureState(g);
    return QUESTS.every(function (q) { return isDone(q, g); });
  }

  function titleOf(q) {
    return typeof q.title === 'function' ? q.title() : q.title;
  }

  function signature(g) {
    return QUESTS.map(function (q) {
      return g.quests.claimed[q.id] ? 'c' : (q.done(g) ? 'd' : '-');
    }).join('');
  }

  /* ---------- список для хаба «Прогресс» ---------- */
  function list() {
    const g = game();
    if (!g) return [];
    ensureState(g);
    let currentSet = false;
    return QUESTS.map(function (q) {
      const claimed = !!g.quests.claimed[q.id];
      const done = claimed || !!q.done(g);
      const current = !done && !currentSet;
      if (current) currentSet = true;
      return {
        id: q.id,
        title: titleOf(q),
        icon: q.icon,
        reward: q.reward,
        claimed: claimed,
        done: done,
        current: current
      };
    });
  }

  /* ---------- проверка и начисление ---------- */
  function check() {
    if (busy) return;
    const g = game();
    if (!g) return;
    ensureState(g);
    if (Sky.State && Sky.State.dailyRefresh) Sky.State.dailyRefresh();
    busy = true;
    try {
      const newly = [];
      QUESTS.forEach(function (q) {
        if (g.quests.claimed[q.id]) return;
        if (!q.done(g)) return;
        let granted = false;
        if (Sky.Rewards && typeof Sky.Rewards.grantOnce === 'function') {
          try {
            const r = Sky.Rewards.grantOnce('quest:' + q.id, { gems: q.reward }, { silent: true, kind: 'quest', id: q.id });
            if (r && r.ok) granted = true;
          } catch (e) { granted = false; }
        }
        if (!granted) {
          g.resources = g.resources || {};
          g.resources.gems = (g.resources.gems || 0) + q.reward;
        }
        g.quests.claimed[q.id] = true;
        newly.push(q);
      });
      if (newly.length) {
        if (Sky.State && Sky.State.changed) Sky.State.changed();
        try {
          if (Sky.Audio && Sky.Audio.play) Sky.Audio.play('quest');
          if (Sky.Audio && Sky.Audio.duck) Sky.Audio.duck(1200, 0.7);
        } catch (e) { /* без звука */ }
        newly.forEach(function (q) {
          if (UI.toast) UI.toast('Задание выполнено! +' + q.reward + ' алмазов', 'gem', '#i-check');
        });
      }
    } finally {
      busy = false;
    }
    const sig = signature(g);
    if (sig !== lastSig) {
      lastSig = sig;
      if (UI._progressRefresh) {
        try { UI._progressRefresh(); } catch (e) { /* ignore */ }
      }
    }
  }

  /* ---------- подписки ---------- */
  function init() {
    if (Sky.Bus && Sky.Bus.on) {
      Sky.Bus.on('game:changed', check);
      Sky.Bus.on('tick', check);
      Sky.Bus.on('game:reset', function () {
        lastSig = '';
        check();
      });
    }
    check();
    setTimeout(check, 500);
  }

  /* ---------- публичный API ---------- */
  Sky.Quests = Sky.Quests || {};
  Sky.Quests.list = list;
  Sky.Quests.items = list;
  Sky.Quests.tutorialDone = tutorialDone;
  Sky.Quests.doneCount = function () {
    const g = game();
    if (!g) return 0;
    ensureState(g);
    return QUESTS.filter(function (q) { return isDone(q, g); }).length;
  };
  Sky.Quests.total = QUESTS.length;

  /* open('quests'|'council'|'ach'|'now'|'battles'). Всё ведёт в единый хаб. */
  Sky.Quests.open = function (v) {
    const g = game();
    if (!g) return false;
    if (typeof UI.openProgress === 'function') {
      if (v === 'ach' || v === 'rewards') UI.openProgress('rewards');
      else if (v === 'council') UI.openProgress('council');
      else if (v === 'now') UI.openProgress('now');
      else if (v === 'battles') UI.openProgress('battles');
      else UI.openProgress('quests');
      return true;
    }
    if (v === 'ach' && typeof UI.openAchievements === 'function') {
      try { UI.openAchievements(); return true; } catch (e) { /* ignore */ }
    }
    if (UI.toast) UI.toast('Прогресс загружается…', 'bad', '#i-star');
    return false;
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
