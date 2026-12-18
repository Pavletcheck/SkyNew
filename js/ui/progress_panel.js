/* SkyNew — единый хаб «Прогресс»: Сейчас / Задания / Награды / Бои.
 * Один UI для всех наград: дела Совета, приказ дня, достижения, обучение,
 * испытание Цитадели, арена, поход и оборона. */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  const MAX_TH = (Sky.Config && Sky.Config.MAX_TH) || 10;

  function icon(id) { return UI._icon ? UI._icon(id) : ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber)
      ? Sky.State.formatNumber(n || 0) : String(Math.floor(Number(n) || 0));
  }
  function num(v, dflt) {
    const n = Number(v);
    return isFinite(n) ? n : (dflt == null ? 0 : dflt);
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function game() { return Sky.State && Sky.State.game; }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* без звука */ }
  }
  function toast(text, kind, ic) {
    if (UI.toast) UI.toast(text, kind, ic);
  }
  function safe(fn, dflt) {
    try { const r = fn(); return r == null ? dflt : r; } catch (e) { return dflt; }
  }
  function cosmeticSourceLabel(source) {
    if (source === 'season') return 'сезон';
    if (source === 'event') return 'событие';
    if (source === 'rating') return 'рейтинг';
    if (source === 'retention') return 'удержание';
    return '';
  }
  function fmtLeft(ms) {
    ms = Math.max(0, Number(ms) || 0);
    if (Sky.Pvp && typeof Sky.Pvp.formatLeft === 'function') {
      try { return Sky.Pvp.formatLeft(ms); } catch (e) { /* ниже */ }
    }
    const sec = Math.ceil(ms / 1000);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (h > 0) return h + 'ч ' + m + 'м';
    if (m > 0) return m + 'м';
    return sec + 'с';
  }
  function avatarSrc(a) {
    a = String(a || '');
    if (a.indexOf('unit:') === 0) {
      const id = a.slice(5);
      if (!Sky.Data || !Sky.Data.units || !Sky.Data.units[id]) return '';
      return 'assets3d/units/' + id + '/t01/idle/ang000_0.webp';
    }
    if (/^data:image\/(png|jpeg|webp);base64,/.test(a)) return a;
    return '';
  }

  /* ================================================================
     Общие данные: сводка уровня и счётчики наград (общие с HUD)
     ================================================================ */
  function rewardTextOf(r) {
    if (r == null) return '';
    if (typeof r === 'string') return r;
    if (typeof r === 'number') return r > 0 ? '+' + r + ' алмазов' : '';
    if (typeof r === 'object') {
      if (typeof r.text === 'string' && r.text) return r.text;
      if (typeof r.label === 'string' && r.label) return r.label;
      if (typeof r.title === 'string' && r.title) {
        const add = (r.gems ? ' +' + r.gems + ' алмазов' : (r.amount ? ' +' + r.amount : ''));
        return r.title + add;
      }
      if (r.gems) return '+' + r.gems + ' алмазов';
      if (r.amount) return '+' + r.amount;
      if (r.level) return 'Уровень ' + r.level;
    }
    return '';
  }

  function progressSummary() {
    const S = Sky.State;
    const xi = safe(function () { return S && S.xpInfo ? S.xpInfo() : null; }, null) ||
      { level: 1, xp: 0, into: 0, need: 100, pct: 0, max: false };
    const p = safe(function () {
      return (Sky.Progress && typeof Sky.Progress.summary === 'function')
        ? Sky.Progress.summary() : null;
    }, null);
    const lvSrc = (p && p.level && typeof p.level === 'object') ? p.level : (p || {});
    const level = Math.max(1, Math.floor(num(lvSrc.level, num(lvSrc.lvl, num(xi.level, 1)))));
    const xp = Math.max(0, Math.floor(num(lvSrc.xp, num(xi.xp, 0))));
    const into = Math.max(0, Math.floor(num(lvSrc.into, num(xi.into, 0))));
    const need = Math.max(1, Math.floor(num(lvSrc.need, num(xi.need, 1))));
    const max = lvSrc.max != null ? !!lvSrc.max
      : (lvSrc.isMax != null ? !!lvSrc.isMax : !!xi.max);
    let pct = lvSrc.pct != null ? num(lvSrc.pct, xi.pct || 0)
      : (lvSrc.percent != null ? num(lvSrc.percent, xi.pct || 0) : num(xi.pct, 0));
    pct = Math.max(0, Math.min(100, max ? 100 : Math.round(pct)));

    let nextReward = lvSrc.nextReward;
    if (nextReward == null) nextReward = lvSrc.reward;
    if (nextReward == null && p && p.nextReward != null) nextReward = p.nextReward;
    let nextRewardText = rewardTextOf(nextReward);
    if (!nextRewardText && !max && Sky.Rewards && typeof Sky.Rewards.nextLevelReward === 'function') {
      const nr = safe(function () { return Sky.Rewards.nextLevelReward(level); }, null);
      if (nr && nr.level) nextRewardText = 'Ур. ' + nr.level + ' · +' + nr.gems + ' алмазов';
    }
    if (!nextRewardText) {
      nextRewardText = max ? 'Максимальный уровень'
        : 'Ур. ' + (level + 1) + ' · ещё ' + fmt(Math.max(0, need - into)) + ' опыта';
    }
    return {
      level: level, xp: xp, into: into, need: need, pct: pct,
      max: max, nextReward: nextReward, nextRewardText: nextRewardText
    };
  }

  function localBadges() {
    const S = Sky.State;
    let council = 0;
    try {
      if (S && typeof S.dailyClaimableCount === 'function') {
        council = Math.max(0, Math.floor(num(S.dailyClaimableCount(), 0)));
      }
    } catch (e) { council = 0; }
    let achievements = 0;
    try {
      if (Sky.Achievements && typeof Sky.Achievements.claimableCount === 'function') {
        achievements = Math.max(0, Math.floor(num(Sky.Achievements.claimableCount(), 0)));
      }
    } catch (e) { achievements = 0; }
    let orderReady = 0;
    let orderUnpicked = false;
    let orderPicked = false;
    let hasOrder = false;
    try {
      if (S && typeof S.dailyOrder === 'function') {
        hasOrder = true;
        const o = S.dailyOrder();
        if (o && o.picked) {
          orderPicked = true;
          orderReady = (o.ready && !o.claimed) ? 1 : 0;
        } else {
          orderUnpicked = true;
        }
      }
    } catch (e) { /* тихо */ }
    return {
      council: council,
      achievements: achievements,
      orderReady: orderReady,
      orderUnpicked: orderUnpicked,
      orderPicked: orderPicked,
      hasOrder: hasOrder,
      total: council + achievements + orderReady,
      source: 'local'
    };
  }

  function readProgressBadges(local) {
    const p = safe(function () {
      return (Sky.Progress && typeof Sky.Progress.badges === 'function')
        ? Sky.Progress.badges() : null;
    }, null);
    if (!p || typeof p !== 'object') return null;
    const roots = [p];
    ['rewards', 'badges', 'counts', 'parts'].forEach(function (k) {
      if (p[k] && typeof p[k] === 'object' && !Array.isArray(p[k])) roots.push(p[k]);
    });
    function findNum(keys) {
      for (let i = 0; i < roots.length; i++) {
        const r = roots[i];
        for (let j = 0; j < keys.length; j++) {
          const v = r[keys[j]];
          if (v == null || typeof v === 'object' || typeof v === 'boolean') continue;
          const n = Number(v);
          if (isFinite(n)) return Math.max(0, Math.floor(n));
        }
      }
      return null;
    }
    function findBool(keys) {
      for (let i = 0; i < roots.length; i++) {
        const r = roots[i];
        for (let j = 0; j < keys.length; j++) {
          const k = keys[j];
          const v = r[k];
          if (typeof v === 'boolean') return v;
          if (v && typeof v === 'object') {
            if (typeof v.unpicked === 'boolean') return v.unpicked;
            if (typeof v.picked === 'boolean') return !v.picked;
          }
        }
      }
      return null;
    }
    const council = findNum(['council', 'councilReady', 'daily', 'dailyReady', 'tasks', 'councilCount', 'councilCount']);
    const ach = findNum(['achievements', 'ach', 'achievementsReady', 'achReady', 'achCount', 'achievement']);
    let orderReady = findNum(['orderReady', 'dailyOrderReady', 'orderCount']);
    if (orderReady == null && typeof p.orderReady === 'boolean') orderReady = p.orderReady ? 1 : 0;
    const orderNode = p.order || p.dailyOrder;
    if (orderReady == null && orderNode && typeof orderNode === 'object' &&
        typeof orderNode.ready === 'boolean') {
      orderReady = orderNode.ready && !orderNode.claimed ? 1 : 0;
    } else if (orderReady == null && typeof orderNode === 'boolean') {
      orderReady = orderNode ? 1 : 0;
    }
    const unpicked = findBool(['orderUnpicked', 'orderNotPicked', 'needOrder', 'order']);
    const total = findNum(['total', 'count', 'rewardsTotal', 'available', 'all']);
    if (council == null && ach == null && orderReady == null && unpicked == null && total == null) {
      return null;
    }
    if (typeof p.total === 'number' && isFinite(p.total)) {
      // total мог быть передан на верхнем уровне — уже учтён в findNum
    }
    const oR = orderReady != null ? orderReady : local.orderReady;
    let c = council != null ? council : local.council;
    // Sky.Progress.badges().councilCount включает готовый приказ — приводим к виду «дела + приказ отдельно».
    if (council != null && p.councilCount != null) c = Math.max(0, c - oR);
    const a = ach != null ? ach : local.achievements;
    const unp = unpicked != null ? unpicked : local.orderUnpicked;
    return {
      council: c,
      achievements: a,
      orderReady: oR,
      orderUnpicked: unp,
      orderPicked: !unp,
      hasOrder: local.hasOrder || p.hasOrder !== false,
      total: total != null ? total : (c + a + oR),
      source: 'progress'
    };
  }

  function computeBadges() {
    const local = localBadges();
    const p = readProgressBadges(local);
    return p || local;
  }

  /* ================================================================
     Приказ дня, дела Совета, обучение, достижения
     ================================================================ */
  function orderInfo() {
    const S = Sky.State;
    const o = safe(function () {
      return (S && typeof S.dailyOrder === 'function') ? S.dailyOrder() : null;
    }, null);
    if (o && typeof o === 'object') {
      if (o.picked && o.def) {
        return {
          picked: true, def: o.def,
          progress: num(o.progress, 0), goal: Math.max(1, num(o.goal, num(o.def.goal, 1))),
          ready: !!o.ready && !o.claimed, claimed: !!o.claimed,
          choices: Array.isArray(o.choices) ? o.choices : []
        };
      }
      return {
        picked: false,
        choices: Array.isArray(o.choices) ? o.choices : []
      };
    }
    return { picked: false, choices: [] };
  }

  function councilTasks(weekly) {
    const S = Sky.State;
    const list = safe(function () {
      return (S && typeof S.dailyTasks === 'function') ? S.dailyTasks(!!weekly) : [];
    }, []);
    return Array.isArray(list) ? list : [];
  }

  function orderRewardHTML(def) {
    if (!def) return '';
    const cur = def.bonus && def.bonus.currency ? def.bonus.currency : '';
    const amount = def.bonus && def.bonus.amount ? def.bonus.amount : 0;
    const bonus = cur && amount > 0
      ? '<span class="pg-bonus">' + icon(cur === 'elixir' ? 'elixir' : (cur === 'dark' ? 'dark' : 'gold')) +
        '+' + fmt(amount) + '</span>'
      : '';
    return '<span class="pg-reward">' + icon('gem') + '+' + num(def.reward, 0) + '</span>' + bonus;
  }

  function orderCardHTML() {
    const o = orderInfo();
    const head = '<div class="pg-card-head">' +
      '<span class="pg-card-ic">' + icon('star') + '</span>' +
      '<div class="pg-card-ttl"><b>Приказ дня</b><span>' +
        (o.picked ? 'Выбран на сегодня' : 'Выбери одно из трёх поручений') +
      '</span></div>' +
      (!o.picked ? '<span class="pg-pill warn">Выбор</span>'
        : (o.claimed ? '<span class="pg-pill got">Готово</span>'
          : (o.ready ? '<span class="pg-pill ready">Можно забрать</span>' : '<span class="pg-pill">В процессе</span>'))) +
      '</div>';
    if (!o.picked) {
      const choices = (o.choices || []).map(function (def) {
        return '<button type="button" class="pg-order-choice" data-pg-action="order-pick" data-id="' +
          esc(def.id) + '" data-focus-key="order-pick-' + esc(def.id) + '">' +
          '<span class="pg-order-ico">' + icon(def.icon || 'star') + '</span>' +
          '<span class="pg-order-txt"><b>' + esc(def.title || '') + '</b>' +
          '<i>' + esc(def.desc || '') + '</i></span>' +
          '<span class="pg-order-rw">' + orderRewardHTML(def) + '</span>' +
          '</button>';
      }).join('');
      return '<section class="pg-card pg-order" data-pg-sec="order">' + head +
        '<div class="pg-order-choices">' + choices + '</div></section>';
    }
    const def = o.def || {};
    const pct = clamp(Math.round(o.progress / o.goal * 100), 0, 100);
    let side;
    if (o.claimed) {
      side = '<span class="pg-state got">' + icon('check') + 'Получено ✓</span>';
    } else if (o.ready) {
      side = '<button type="button" class="btn btn-green pg-claim-btn" data-pg-action="order-claim"' +
        ' data-focus-key="order-claim">' + icon('gem') + '<span>Забрать +' + num(def.reward, 0) + '</span></button>';
    } else {
      side = '<span class="pg-state wait">' + icon('clock') + 'В процессе</span>';
    }
    return '<section class="pg-card pg-order" data-pg-sec="order">' + head +
      '<div class="pg-order-active">' +
        '<span class="pg-order-ico">' + icon(def.icon || 'star') + '</span>' +
        '<div class="pg-order-main">' +
          '<div class="pg-order-name">' + esc(def.title || '') + '</div>' +
          '<div class="pg-order-desc">' + esc(def.desc || '') + '</div>' +
          '<div class="pg-bar"><i style="width:' + pct + '%"></i></div>' +
          '<div class="pg-meta"><span>' + fmt(o.progress) + ' / ' + fmt(o.goal) + '</span>' +
            '<span class="pg-order-rw">' + orderRewardHTML(def) + '</span></div>' +
        '</div>' +
        '<div class="pg-task-side">' + side + '</div>' +
      '</div></section>';
  }

  function councilTaskCardHTML(t, weekly) {
    const goal = Math.max(1, num(t.goal, 1));
    const progress = clamp(num(t.progress, 0), 0, goal);
    const pct = clamp(Math.round(progress / goal * 100), 0, 100);
    const reward = Math.max(0, num(t.reward, 0));
    const cur = t.currency || 'gems';
    const rewIcon = cur === 'gold' ? 'gold' : (cur === 'elixir' ? 'elixir' : (cur === 'dark' ? 'dark' : 'gem'));
    let side;
    if (t.claimed) {
      side = '<span class="pg-state got">' + icon('check') + 'Готово</span>';
    } else if (t.ready) {
      side = '<button type="button" class="btn btn-green pg-claim-btn" data-pg-action="claim-task"' +
        ' data-id="' + esc(t.id) + '" data-weekly="' + (weekly ? '1' : '0') + '"' +
        ' data-focus-key="task-' + (weekly ? 'w' : 'd') + '-' + esc(t.id) + '">' +
        icon(rewIcon) + '<span>Забрать +' + reward + '</span></button>';
    } else {
      side = '<span class="pg-state wait">' + icon('clock') + 'В процессе</span>';
    }
    return '<div class="pg-task' + (t.claimed ? ' got' : '') + (t.ready && !t.claimed ? ' ready' : '') + '">' +
      '<span class="pg-task-ico">' + icon(t.icon || 'star') + '</span>' +
      '<div class="pg-task-main">' +
        '<div class="pg-task-name">' + esc(t.title || '') + '</div>' +
        '<div class="pg-bar"><i style="width:' + pct + '%"></i></div>' +
        '<div class="pg-meta"><span>' + fmt(progress) + ' / ' + fmt(goal) + '</span>' +
          '<span class="pg-reward">' + icon(rewIcon) + '+' + reward + '</span></div>' +
      '</div>' +
      '<div class="pg-task-side">' + side + '</div>' +
      '</div>';
  }

  function councilHTML() {
    const daily = councilTasks(false);
    const weekly = councilTasks(true);
    const all = daily.concat(weekly);
    const done = all.filter(function (t) { return t && t.claimed; }).length;
    const ready = all.filter(function (t) { return t && t.ready && !t.claimed; }).length;
    return '<section class="pg-sec" data-pg-sec="council">' +
      '<div class="pg-sec-head">' + icon('shield') + '<b>Дела Совета</b>' +
        '<span>' + done + ' / ' + all.length + (ready > 0 ? ' · готово ' + ready : '') + '</span></div>' +
      '<div class="pg-list">' + daily.map(function (t) { return councilTaskCardHTML(t, false); }).join('') + '</div>' +
      '<div class="pg-subhead">' + icon('clock') + '<span>На неделю</span></div>' +
      '<div class="pg-list">' + weekly.map(function (t) { return councilTaskCardHTML(t, true); }).join('') + '</div>' +
      '</section>';
  }

  function tutorialItems() {
    const Q = Sky.Quests;
    if (!Q) return [];
    if (typeof Q.list === 'function') {
      const list = safe(function () { return Q.list(); }, []);
      if (Array.isArray(list)) return list;
    }
    return [];
  }

  let tutorialOpen = false;

  function tutorialHTML() {
    const items = tutorialItems();
    if (!items.length) return '';
    const done = items.filter(function (q) { return q.done || q.claimed; }).length;
    const all = done >= items.length;
    if (all && !tutorialOpen) {
      return '<section class="pg-sec" data-pg-sec="tutorial">' +
        '<button type="button" class="pg-tut-collapsed" data-pg-action="tut-toggle" data-focus-key="tut-toggle"' +
        ' aria-expanded="false">' + icon('check') +
        '<span>Обучение пройдено · ' + done + ' из ' + items.length + '</span><b>Показать</b></button></section>';
    }
    const rows = items.map(function (q, idx) {
      const got = !!(q.claimed || q.done);
      const current = !got && items.slice(0, idx).every(function (x) { return x.claimed || x.done; });
      let side;
      if (got) side = '<span class="pg-state got">' + icon('check') + 'Получено ✓</span>';
      else if (current) side = '<span class="pg-state wait">' + icon('clock') + 'В процессе</span>';
      else side = '<span class="pg-state lock">' + icon('lock') + 'Дальше</span>';
      return '<div class="pg-task pg-tut' + (got ? ' got' : '') + (current ? ' ready' : '') + '">' +
        '<span class="pg-task-ico">' + icon(q.icon || 'star') + '</span>' +
        '<div class="pg-task-main">' +
          '<div class="pg-task-name">' + esc(q.title || '') + '</div>' +
          '<div class="pg-meta"><span>Шаг ' + (idx + 1) + ' из ' + items.length + '</span>' +
            '<span class="pg-reward">' + icon('gem') + '+' + num(q.reward, 0) + '</span></div>' +
        '</div>' +
        '<div class="pg-task-side">' + side + '</div>' +
        '</div>';
    }).join('');
    return '<section class="pg-sec" data-pg-sec="tutorial">' +
      '<div class="pg-sec-head">' + icon('quest') + '<b>Обучение</b><span>' + done + ' из ' + items.length + '</span>' +
        (all ? '<button type="button" class="pg-link-btn" data-pg-action="tut-toggle" data-focus-key="tut-toggle">Свернуть</button>' : '') +
      '</div>' +
      '<div class="pg-list">' + rows + '</div></section>';
  }

  /* ================================================================
     «Первая неделя» для новичков после обучения
     ================================================================ */
  function onboardInfoSafe() {
    const S = Sky.State;
    let info = null;
    try {
      const R = Sky.Retention;
      if (R && typeof R.onboardInfo === 'function') info = R.onboardInfo();
      else if (S && typeof S.onboardInfo === 'function') info = S.onboardInfo();
    } catch (e) { info = null; }
    return info && typeof info === 'object' ? info : null;
  }

  function onboardCardHTML() {
    const info = onboardInfoSafe();
    if (!info || !info.active || info.completed) return '';
    const total = Math.max(1, num(info.total, 7));
    const step = Math.max(1, Math.min(total, num(info.step, 1)));
    const done = Math.max(0, Math.min(total, num(info.completedSteps, step - 1)));
    const goal = Math.max(1, num(info.goal, 1));
    const progress = clamp(Math.floor(num(info.progress, 0)), 0, goal);
    const pct = clamp(Math.round(progress / goal * 100), 0, 100);
    const ready = !!info.ready;
    const reward = info.reward && typeof info.reward === 'object' ? info.reward : {};
    const gems = Math.max(0, num(reward.gems, 0));
    const xp = Math.max(0, num(reward.xp, 0));
    const pips = [];
    for (let i = 1; i <= total; i++) {
      pips.push('<i class="' + (i <= done ? 'done' : (i === step ? 'now' : '')) + '"></i>');
    }
    const side = ready
      ? '<button type="button" class="btn btn-green pg-claim-btn" data-pg-action="onboard-claim"' +
        ' data-focus-key="onboard-claim">' + icon('gem') +
        '<span>Забрать +' + gems + '</span></button>'
      : '<span class="pg-state wait">' + icon('clock') + 'В процессе</span>';
    const pill = ready
      ? '<span class="pg-pill ready">Можно забрать</span>'
      : '<span class="pg-pill">Шаг ' + step + ' из ' + total + '</span>';
    return '<section class="pg-card pg-onboard" data-pg-sec="onboard">' +
      '<div class="pg-card-head"><span class="pg-card-ic">' + icon('quest') + '</span>' +
        '<div class="pg-card-ttl"><b>Первая неделя</b><span>Простые цели после обучения · ' +
          done + ' из ' + total + '</span></div>' + pill + '</div>' +
      '<div class="pg-order-active">' +
        '<span class="pg-order-ico">' + icon(info.icon || 'star') + '</span>' +
        '<div class="pg-order-main">' +
          '<div class="pg-order-name">' + esc(info.title || '') + '</div>' +
          '<div class="pg-order-desc">' + esc(info.desc || '') + '</div>' +
          '<div class="pg-bar"><i style="width:' + pct + '%"></i></div>' +
          '<div class="pg-meta"><span>' + fmt(progress) + ' / ' + fmt(goal) + '</span>' +
            '<span class="pg-reward">' + icon('gem') + '+' + gems +
              (xp > 0 ? ' · +' + xp + ' опыта' : '') + '</span></div>' +
        '</div>' +
        '<div class="pg-task-side">' + side + '</div>' +
      '</div>' +
      '<div class="pg-onboard-pips" aria-hidden="true">' + pips.join('') + '</div>' +
      '</section>';
  }

  /* ================================================================
     «Сейчас»
     ================================================================ */
  function profileHeroHTML() {
    const g = game() || {};
    const sm = progressSummary();
    const av = avatarSrc(g.avatar || '');
    const name = g.name || 'Вождь';
    const selCos = (Sky.Cosmetics && typeof Sky.Cosmetics.selected === 'function')
      ? safe(function () { return Sky.Cosmetics.selected(g); }, null) : null;
    let cosHTML = '';
    let titleHTML = '';
    if (selCos) {
      /* Выбранный титул показываем один раз (в шапке), остальные типы —
         компактными чипами. Титул может быть сезонным или рейтинговым. */
      const titleIt = selCos.title && Sky.Cosmetics.item ? Sky.Cosmetics.item(selCos.title) : null;
      if (titleIt) {
        const titleSrc = cosmeticSourceLabel(titleIt.source);
        titleHTML = '<span class="pg-hero-title" title="' + esc('Титул' + (titleSrc ? ' · ' + titleSrc : '')) + '">' +
          icon('star') + esc(titleIt.title) + '</span>';
      }
      const kinds = [selCos.badge, selCos.frame].filter(Boolean);
      cosHTML = kinds.map(function (id) {
        const it = Sky.Cosmetics.item ? Sky.Cosmetics.item(id) : null;
        if (!it) return '';
        const kind = it.kind === 'frame' ? 'Рамка' : 'Метка';
        const src = cosmeticSourceLabel(it.source);
        return '<span class="pg-cos-mini" title="' + esc(kind + (src ? ' · ' + src : '')) + '">' +
          icon('medal') + esc(it.title) + '</span>';
      }).join('');
    }
    const xpLine = sm.max ? 'Максимальный уровень'
      : fmt(sm.into) + ' / ' + fmt(sm.need) + ' опыта';
    return '<section class="pg-hero">' +
      '<div class="pg-avatar">' +
        (av ? '<img src="' + esc(av) + '" alt="Аватар">' : icon('people')) +
        '<span class="pg-lvl-badge">Ур. ' + sm.level + '</span>' +
      '</div>' +
      '<div class="pg-hero-main">' +
        '<div class="pg-hero-top"><b class="pg-hero-name">' + esc(name) + '</b>' + titleHTML +
          '<span class="pg-hero-xp">' + fmt(sm.xp) + ' опыта</span></div>' +
        (cosHTML ? '<div class="pg-hero-cosmetics">' + cosHTML + '</div>' : '') +
        '<div class="pg-bar xp"><i style="width:' + sm.pct + '%"></i></div>' +
        '<div class="pg-hero-line"><span>' + xpLine + '</span></div>' +
        '<div class="pg-next">' + icon('gift') +
          '<span>Следующая награда: <b>' + esc(sm.nextRewardText) + '</b></span></div>' +
      '</div>' +
      '</section>';
  }

  function claimableSummary() {
    const b = computeBadges();
    let gems = 0;
    const S = Sky.State;
    const readyTasks = [];
    try {
      [false, true].forEach(function (weekly) {
        councilTasks(weekly).forEach(function (t) {
          if (!t || t.claimed || !t.ready) return;
          readyTasks.push({ id: t.id, weekly: weekly, reward: t.reward, currency: t.currency || 'gems' });
          if (!t.currency || t.currency === 'gems') gems += Math.max(0, num(t.reward, 0));
        });
      });
    } catch (e) { /* ignore */ }
    let achReady = [];
    try {
      if (Sky.Achievements && typeof Sky.Achievements.claimable === 'function') {
        const list = Sky.Achievements.claimable();
        if (Array.isArray(list)) {
          achReady = list;
          achReady.forEach(function (a) { gems += Math.max(0, num(a && a.reward, 0)); });
        }
      }
    } catch (e) { achReady = []; }
    let order = null;
    try {
      const o = orderInfo();
      if (o && o.picked && o.ready && !o.claimed) {
        order = o;
        gems += Math.max(0, num(o.def && o.def.reward, 0));
      }
    } catch (e) { order = null; }
    /* Если Sky.Progress уже загружен — берём его итоговые числа,
       чтобы хаб и HUD всегда показывали одно и то же. */
    let total = b.total;
    let sm = null;
    try {
      if (Sky.Progress && typeof Sky.Progress.summary === 'function') sm = Sky.Progress.summary();
    } catch (e) { sm = null; }
    const sr = sm && sm.rewards && typeof sm.rewards === 'object' ? sm.rewards : null;
    if (sr) {
      if (isFinite(Number(sr.total))) total = Math.max(0, Math.floor(Number(sr.total)));
      if (isFinite(Number(sr.gems))) gems = Math.max(0, Math.floor(Number(sr.gems)));
    }
    return {
      total: total,
      gems: gems,
      council: b.council,
      achievements: b.achievements,
      orderReady: b.orderReady,
      orderUnpicked: b.orderUnpicked,
      order: order,
      tasks: readyTasks,
      achReady: achReady
    };
  }

  /* ================================================================
     Карточка события «Зимний караван / Снежные маяки»
     ================================================================ */
  function eventCardHTML() {
    const Ev = Sky.Events;
    if (!Ev || typeof Ev.readySummary !== 'function') return '';
    const info = safe(function () { return Ev.readySummary(); }, null);
    if (!info || !info.enabled || !info.active && info.phase !== 'upcoming') return '';
    const state = safe(function () { return Ev.state(); }, null) || {};
    const phase = state.phase || info.phase || 'active';
    const pill = phase === 'upcoming'
      ? '<span class="pg-pill">Скоро</span>'
      : (info.ready > 0 ? '<span class="pg-pill ready">Награды: ' + info.ready + '</span>'
        : (phase === 'catchup' ? '<span class="pg-pill warn">Догон</span>'
          : '<span class="pg-pill">Идёт</span>'));
    const yb = info.yearbookClaimed ? 'Получено' : (info.shared ? 'Можно забрать' : 'Доступна');
    const driftsVal = fmt(num(info.driftsToday, 0)) + '/' + fmt(num(info.driftsPerDay, 3)) +
      ' · всего ' + fmt(num(info.driftsTotal, 0));
    const bossVal = info.bossClaimed ? 'Покорён'
      : (fmt(num(info.bossStars, 0)) + '/3★' + (info.bossAvailable ? ' · доступен' : ''));
    let snowLine = '';
    try {
      const unread = (Sky.Snowball && typeof Sky.Snowball.unread === 'function')
        ? Math.max(0, Number(Sky.Snowball.unread()) || 0) : 0;
      if (unread > 0) {
        snowLine = '<div class="pg-event-stat"><span>Снежки от соперников</span><b>' +
          fmt(unread) + '</b></div>';
      }
    } catch (e) { snowLine = ''; }
    return '<section class="pg-event" data-pg-sec="event">' +
      '<div class="pg-event-head"><span class="pg-card-ic">' + icon('gift') + '</span>' +
        '<div class="pg-event-ttl"><b>Зимний караван</b><span>Снежные маяки · 20.12 — 14.01, догон до 18.01</span></div>' +
        pill + '</div>' +
      '<div class="pg-event-stats">' +
        '<div class="pg-event-stat"><span>Снежные двери</span><b>' + fmt(num(info.doorsClaimed, 0)) + ' / ' + fmt(num(info.doorsTotal, 25)) + '</b></div>' +
        '<div class="pg-event-stat"><span>Снежные маяки</span><b>' + fmt(num(info.points, 0)) + ' очков · ' + fmt(num(info.tier, 0)) + '/' + fmt(num(info.tiersTotal, 9)) + '</b></div>' +
        '<div class="pg-event-stat"><span>Снежинки</span><b>' + fmt(num(info.snowClaimed, 0)) + ' / ' + fmt(num(info.snowTotal, 6)) + '</b></div>' +
        '<div class="pg-event-stat"><span>Летопись 2026</span><b>' + esc(yb) + '</b></div>' +
        '<div class="pg-event-stat"><span>Сугробы</span><b>' + esc(driftsVal) + '</b></div>' +
        '<div class="pg-event-stat"><span>Остров Метели</span><b>' + esc(bossVal) + '</b></div>' +
        snowLine +
      '</div>' +
      '<button type="button" class="btn btn-primary pg-event-btn" data-pg-action="event-open"' +
        ' data-focus-key="event-open">' + icon('gift') +
        '<span>' + (info.ready > 0 ? 'Открыть событие · наград: ' + info.ready : 'Открыть событие') + '</span></button>' +
      '</section>';
  }

  function readyBlockHTML() {
    const info = claimableSummary();
    const has = info.total > 0;
    return '<section class="pg-ready' + (has ? ' has' : '') + '">' +
      '<div class="pg-ready-info">' +
        '<span class="pg-ready-ic">' + icon('gift') + '</span>' +
        '<div><b>Готово к получению</b><span>' +
          (has
            ? ('Наград: ' + info.total + ' · <em>+' + info.gems + ' алмазов</em>')
            : 'Пока всё получено') +
        '</span></div>' +
      '</div>' +
      '<button type="button" class="btn btn-green pg-claim-all" data-pg-action="claim-all"' +
        ' data-focus-key="claim-all"' + (has ? '' : ' disabled aria-disabled="true"') + '>' +
        icon('gem') + '<span>Забрать всё</span></button>' +
      '</section>' +
      ((!has && info.orderUnpicked)
        ? '<div class="pg-hint">' + icon('star') + '<span>Выбери приказ дня — за него тоже дают алмазы.</span></div>'
        : '');
  }

  function citadelGateInfo() {
    const S = Sky.State;
    const th = safe(function () { return S && S.thLevel ? S.thLevel() : 1; }, 1);
    if (th >= MAX_TH) {
      return { max: true, th: th, targetTH: th };
    }
    const target = th + 1;
    const g = safe(function () {
      return (S && typeof S.citadelGate === 'function') ? S.citadelGate(target) : null;
    }, null) || {};
    const bossId = num(g.bossId, (Math.max(2, target) - 1) * 5);
    const need = Math.max(1, num(g.need, 3));
    const starsNeed = Math.max(1, num(g.starsNeed, 3));
    const maxedNeed = Math.max(1, num(g.maxedNeed, need));
    let bossName = '';
    try {
      const lv = (Sky.Pve && Sky.Pve.levels && Sky.Pve.levels[bossId]) ||
        (Sky.PveData && Sky.PveData.levels && Sky.PveData.levels[bossId]);
      if (lv) bossName = lv.name || '';
    } catch (e) { bossName = ''; }
    let regionName = '';
    try {
      const lv = (Sky.Pve && Sky.Pve.levels && Sky.Pve.levels[bossId]) ||
        (Sky.PveData && Sky.PveData.levels && Sky.PveData.levels[bossId]);
      if (lv) regionName = lv.regionName || '';
    } catch (e) { regionName = ''; }
    return {
      max: false,
      th: th,
      targetTH: num(g.targetTH, target),
      bossId: bossId,
      bossName: bossName,
      regionName: regionName,
      stars: clamp(num(g.stars, 0), 0, starsNeed),
      starsNeed: starsNeed,
      need: need,
      maxed: Math.min(maxedNeed, Math.max(0, num(g.maxed, 0))),
      maxedNeed: maxedNeed,
      enforced: g.enforced !== false,
      ok: !!g.ok
    };
  }

  function citadelCardHTML() {
    const cg = citadelGateInfo();
    if (cg.max) {
      return '<section class="pg-card pg-citadel">' +
        '<div class="pg-card-head"><span class="pg-card-ic">' + icon('home') + '</span>' +
        '<div class="pg-card-ttl"><b>Испытание Цитадели</b><span>Цитадель ' + cg.th + '</span></div>' +
        '<span class="pg-pill got">Максимум</span></div>' +
        '<div class="pg-note good">' + icon('star') +
        '<span>Цитадель максимального уровня — ты прошёл все испытания!</span></div></section>';
    }
    const starsPct = clamp(Math.round(cg.stars / cg.starsNeed * 100), 0, 100);
    const maxedPct = clamp(Math.round(cg.maxed / cg.maxedNeed * 100), 0, 100);
    let status;
    if (!cg.enforced) status = '<span class="pg-pill">Свободно</span>';
    else if (cg.ok) status = '<span class="pg-pill ready">Готово</span>';
    else status = '<span class="pg-pill">Испытание</span>';
    const bossLabel = 'Босс' + (cg.bossName ? ' «' + esc(cg.bossName) + '»' : '') + ' · ур. ' + cg.bossId;
    return '<section class="pg-card pg-citadel" data-pg-sec="citadel">' +
      '<div class="pg-card-head"><span class="pg-card-ic">' + icon('home') + '</span>' +
      '<div class="pg-card-ttl"><b>Испытание Цитадели</b><span>Переход на Цитадель ' + cg.targetTH + '</span></div>' +
      status + '</div>' +
      (!cg.enforced
        ? '<div class="pg-note">' + icon('lock') +
          '<span>Испытание включится с перехода на Цитадель 5. Пока путь свободен.</span></div>'
        : (cg.ok
          ? '<div class="pg-note good">' + icon('check') +
            '<span>Испытание пройдено — можно улучшать Цитадель!</span></div>'
          : '')) +
      '<div class="pg-gate-row">' +
        '<span class="pg-gate-ic">' + icon('swords') + '</span>' +
        '<div class="pg-gate-main"><b>' + bossLabel + '</b>' +
          '<div class="pg-bar"><i style="width:' + starsPct + '%"></i></div></div>' +
        '<span class="pg-gate-val">' + cg.stars + ' / ' + cg.starsNeed + '★</span>' +
      '</div>' +
      '<div class="pg-gate-row">' +
        '<span class="pg-gate-ic">' + icon('hammer') + '</span>' +
        '<div class="pg-gate-main"><b>Здания на максимуме</b>' +
          '<div class="pg-bar"><i style="width:' + maxedPct + '%"></i></div></div>' +
        '<span class="pg-gate-val">' + cg.maxed + ' / ' + cg.maxedNeed + '</span>' +
      '</div>' +
      '<div class="pg-btn-row">' +
        '<button type="button" class="btn btn-primary pg-btn" data-pg-action="go-boss" data-level="' + cg.bossId + '">' +
          icon('swords') + '<span>К боссу</span></button>' +
        '<button type="button" class="btn btn-dark pg-btn" data-pg-action="go-citadel">' +
          icon('home') + '<span>К Цитадели</span></button>' +
      '</div>' +
      '</section>';
  }

  /* ================================================================
     «Задания» и «Награды»
     ================================================================ */
  let activeFilter = 'all';

  function achievementsAPI() { return Sky.Achievements || null; }

  function achProgress(A, a) {
    if (!A) return 0;
    const p = safe(function () {
      if (typeof A.progress === 'function') return A.progress(a);
      return 0;
    }, 0);
    return clamp(Math.floor(num(p, 0)), 0, Math.max(1, num(a && a.goal, 1)));
  }
  function achEarned(A, a) {
    if (!A) return false;
    if (typeof A.earned === 'function') {
      try {
        const r = A.earned(a);
        if (typeof r === 'boolean') return r;
      } catch (e) { /* пробуем earnedList */ }
    }
    if (typeof A.isEarned === 'function') {
      try { return !!A.isEarned(a); } catch (e) { return false; }
    }
    const g = game();
    return !!(g && g.achievements && a && g.achievements[a.id]);
  }

  function achHint(A, a, p) {
    if (A && typeof A.hint === 'function') {
      const h = safe(function () { return A.hint(a, p); }, '');
      if (h) return String(h);
    }
    const goal = Math.max(1, num(a.goal, 1));
    if (a && a.id && /^th\d+$/.test(a.id)) return 'Нужна Цитадель ' + goal;
    const rem = Math.max(0, goal - p);
    if (!rem) return '';
    return 'Ещё ' + fmt(rem) + (a.unit ? ' ' + a.unit : '');
  }

  function achCardHTML(A, a) {
    const p = achProgress(A, a);
    const goal = Math.max(1, num(a.goal, 1));
    const pct = clamp(Math.round(p / goal * 100), 0, 100);
    const earned = achEarned(A, a);
    const ready = !earned && p >= goal;
    const reward = Math.max(0, num(a.reward, 0));
    let side;
    let focusKey = '';
    if (earned) {
      side = '<span class="pg-state got">' + icon('check') + 'Получено ✓</span>';
    } else if (ready) {
      focusKey = ' data-focus-key="ach-' + esc(a.id) + '"';
      side = '<button type="button" class="btn btn-green pg-claim-btn" data-pg-action="claim-ach"' +
        ' data-id="' + esc(a.id) + '"' + focusKey + '>' +
        icon('gem') + '<span>Забрать +' + reward + '</span></button>';
    } else {
      side = '<span class="pg-state lock">' + icon('lock') + '<span>' +
        esc(achHint(A, a, p) || 'В процессе') + '</span></span>';
    }
    return '<div class="pg-ach' + (earned ? ' got' : '') + (ready ? ' ready' : '') + ' g-' + esc(a.group || 'village') + '">' +
      '<span class="pg-ach-ico">' + icon(a.icon || 'star') + '</span>' +
      '<div class="pg-ach-main">' +
        '<div class="pg-ach-ttl"><b>' + esc(a.title || '') + '</b>' +
          '<span class="pg-reward">' + icon('gem') + '+' + reward + '</span></div>' +
        '<div class="pg-ach-desc">' + esc(a.desc || '') + '</div>' +
        '<div class="pg-bar"><i style="width:' + pct + '%"></i></div>' +
        '<div class="pg-meta"><span>' + fmt(p) + ' / ' + fmt(goal) + '</span>' +
          '<span>' + (earned ? 'Получено' : (ready ? 'Можно забрать' : 'В процессе')) + '</span></div>' +
      '</div>' +
      '<div class="pg-ach-side">' + side + '</div>' +
      '</div>';
  }

  function rewardsHTML() {
    const A = achievementsAPI();
    const g = game();
    if (!A || !Array.isArray(A.list) || !A.list.length) {
      return '<div class="pg-empty">' + icon('medal') + '<span>Достижения загружаются…</span></div>';
    }
    const list = A.list;
    const groups = Array.isArray(A.groups) && A.groups.length ? A.groups : [
      { id: 'all', name: 'Все', icon: 'star' },
      { id: 'citadel', name: 'Цитадель', icon: 'home' },
      { id: 'battles', name: 'Бои', icon: 'swords' },
      { id: 'wealth', name: 'Богатство', icon: 'gold' },
      { id: 'army', name: 'Армия', icon: 'shield' },
      { id: 'village', name: 'Деревня', icon: 'hammer' }
    ];
    let earned = 0;
    let readyCount = 0;
    let readyGems = 0;
    list.forEach(function (a) {
      if (achEarned(A, a)) earned++;
      else if (achProgress(A, a) >= Math.max(1, num(a.goal, 1))) {
        readyCount++;
        readyGems += Math.max(0, num(a.reward, 0));
      }
    });
    const total = list.length;
    const pct = total ? Math.round(earned / total * 100) : 0;
    const filters = groups.map(function (gr) {
      let badge = 0;
      if (gr.id !== 'all') {
        list.forEach(function (a) {
          if (a.group === gr.id && !achEarned(A, a) &&
              achProgress(A, a) >= Math.max(1, num(a.goal, 1))) badge++;
        });
      } else badge = readyCount;
      return '<button type="button" class="pg-filter' + (activeFilter === gr.id ? ' on' : '') + '"' +
        ' data-pg-action="ach-filter" data-filter="' + esc(gr.id) + '"' +
        ' data-focus-key="filter-' + esc(gr.id) + '" aria-pressed="' + (activeFilter === gr.id ? 'true' : 'false') + '">' +
        icon(gr.icon || 'star') + '<span>' + esc(gr.name || gr.id) + '</span>' +
        (badge > 0 ? '<em class="pg-filter-badge">' + badge + '</em>' : '') +
        '</button>';
    }).join('');

    const rank = function (a) {
      if (achEarned(A, a)) return 3;
      const p = achProgress(A, a);
      if (p >= Math.max(1, num(a.goal, 1))) return 0;
      if (p > 0) return 1;
      return 2;
    };
    const items = list.filter(function (a) {
      return activeFilter === 'all' || a.group === activeFilter;
    }).slice().sort(function (a, b) {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      const pa = achProgress(A, a) / Math.max(1, num(a.goal, 1));
      const pb = achProgress(A, b) / Math.max(1, num(b.goal, 1));
      if (rb === 1 && pa !== pb) return pb - pa;
      return 0;
    });
    const cards = items.length
      ? items.map(function (a) { return achCardHTML(A, a); }).join('')
      : '<div class="pg-empty">' + icon('search') + '<span>В этой группе пока нет достижений</span></div>';

    return '<section class="pg-sec pg-rewards" data-pg-sec="rewards">' +
      '<div class="pg-rewards-head">' +
        '<div class="pg-rewards-count">' + icon('medal') +
          '<div><b>Собрано ' + earned + '/' + total + '</b>' +
          '<span>' + (readyCount > 0
            ? ('Готово ' + readyCount + ' · +' + readyGems + ' алмазов')
            : (earned >= total ? 'Все достижения собраны!' : 'Выполняй дела — получай алмазы')) + '</span></div>' +
        '</div>' +
        '<button type="button" class="btn btn-green pg-claim-all' + (readyCount > 0 ? '' : '') + '"' +
          ' data-pg-action="claim-ach-all" data-focus-key="claim-ach-all"' +
          (readyCount > 0 ? '' : ' disabled aria-disabled="true"') + '>' + icon('gem') +
          '<span>Забрать всё' + (readyGems > 0 ? ' +' + readyGems : '') + '</span></button>' +
      '</div>' +
      '<div class="pg-bar big"><i style="width:' + pct + '%"></i></div>' +
      '<div class="pg-filters" role="group" aria-label="Фильтр достижений">' + filters + '</div>' +
      '<div class="pg-ach-list">' + cards + '</div>' +
      '</section>' + seasonCardHTML();
  }

  /* ================================================================
     «Бои»: Арена / Поход / Испытание Цитадели / Защита
     ================================================================ */
  function fallbackLeagues() {
    return [
      { id: 'meadows', name: 'Лига Бриза', min: 0, color: '#7bd389', reward: 0 },
      { id: 'cliffs', name: 'Лига Ветров', min: 400, color: '#8fc7e8', reward: 10 },
      { id: 'storms', name: 'Лига Гроз', min: 1000, color: '#a78bfa', reward: 15 },
      { id: 'sky', name: 'Небесная лига', min: 1800, color: '#ffd257', reward: 20 },
      { id: 'legend', name: 'Легенды небес', min: 3000, color: '#ff9a88', reward: 30 }
    ];
  }

  function leagueInfo(trophies) {
    if (Sky.Leagues && typeof Sky.Leagues.progress === 'function') {
      const p = safe(function () { return Sky.Leagues.progress(trophies); }, null);
      if (p && p.league) return p;
    }
    const list = fallbackLeagues();
    let idx = 0;
    list.forEach(function (l, i) { if (trophies >= l.min) idx = i; });
    const cur = list[idx];
    const nxt = list[idx + 1] || null;
    if (!nxt) {
      return { index: idx, league: cur, next: null, trophies: trophies, min: cur.min,
        nextAt: null, into: trophies - cur.min, need: 0, left: 0, pct: 100, max: true };
    }
    const span = Math.max(1, nxt.min - cur.min);
    const into = Math.max(0, Math.min(span, trophies - cur.min));
    return { index: idx, league: cur, next: nxt, trophies: trophies, min: cur.min,
      nextAt: nxt.min, into: into, need: span, left: Math.max(0, nxt.min - trophies),
      pct: clamp(Math.round(into / span * 100), 0, 100), max: false };
  }

  function leagueRewardHTML(l, idx) {
    let rw = 0;
    if (l && l.reward != null) rw = num(l.reward, 0);
    if (!(rw > 0) && Sky.Rewards && typeof Sky.Rewards.leagueReward === 'function') {
      rw = num(safe(function () { return Sky.Rewards.leagueReward(l); }, 0), 0);
    }
    if (rw > 0) return '<span class="pg-lg-rw">' + icon('gem') + '+' + rw + '</span>';
    return '<span class="pg-lg-rw start">' + (idx === 0 ? 'Старт' : 'Звание') + '</span>';
  }

  function arenaHTML() {
    const g = game() || {};
    const trophies = Math.max(0, Math.round(num(g.trophies, 0)));
    const L = Sky.Leagues;
    const prog = leagueInfo(trophies);
    const leagues = (L && Array.isArray(L.list) && L.list.length) ? L.list : fallbackLeagues();
    const curIdx = num(prog.index, 0);
    const nodes = leagues.map(function (l, i) {
      const reached = trophies >= num(l.min, 0);
      const current = i === curIdx;
      return '<div class="pg-lg-node' + (reached ? ' reached' : '') + (current ? ' current' : '') + '"' +
        ' style="--lg:' + esc(l.color || '#7bd389') + '">' +
        '<span class="pg-lg-dot" aria-hidden="true"></span>' +
        '<b>' + esc(l.name || '') + '</b>' +
        '<span class="pg-lg-min">' + fmt(num(l.min, 0)) + '</span>' +
        leagueRewardHTML(l, i) +
        '</div>';
    }).join('');
    const nextLine = prog.max
      ? 'Высшая лига — выше только звёзды'
      : ('До «' + esc(prog.next.name) + '» — ещё ' + fmt(prog.left) + ' кубков');
    const ourReward = num(safe(function () {
      return (Sky.Rewards && typeof Sky.Rewards.leagueReward === 'function')
        ? Sky.Rewards.leagueReward(prog.league) : 0;
    }, 0), 0) || num(prog.league.reward, 0);
    return '<section class="pg-card pg-arena" data-pg-sec="arena">' +
      '<div class="pg-card-head"><span class="pg-card-ic">' + icon('cup') + '</span>' +
        '<div class="pg-card-ttl"><b>Арена</b><span>Бои за кубки и лигу</span></div>' +
        '<span class="pg-pill" style="--lg:' + esc(prog.league.color || '#7bd389') +
          ';color:var(--lg)">' + esc(prog.league.name || '') + '</span></div>' +
      '<div class="pg-arena-top">' +
        '<div class="pg-arena-cups">' + icon('cup') + '<b>' + fmt(trophies) + '</b><span>кубков</span></div>' +
        (ourReward > 0 ? '<div class="pg-arena-rw">' + icon('gem') + '<span>Награда лиги: +' + ourReward + '</span></div>' : '') +
      '</div>' +
      '<div class="pg-bar lg"><i style="width:' + clamp(num(prog.pct, 0), 0, 100) + '%;background:linear-gradient(90deg,' +
        esc(prog.league.color || '#7bd389') + ',#ffe28a)"></i></div>' +
      '<div class="pg-sub">' + nextLine + '</div>' +
      '<div class="pg-lg-title">Лиги и награды</div>' +
      '<div class="pg-lg-track">' + nodes + '</div>' +
      '<div class="pg-formula">' +
        '<div class="pg-formula-row"><span>' + icon('swords') + '2–3★</span><b>+' + icon('cup') + 'N</b></div>' +
        '<div class="pg-formula-row"><span>' + icon('star') + '1★</span><b>+' + icon('cup') + 'N / 2</b></div>' +
        '<div class="pg-formula-row bad"><span>' + icon('x') + 'Поражение</span><b>−8 кубков</b></div>' +
      '</div>' +
      '<div class="pg-sub">2–3 звезды — полная ставка кубков, 1 звезда — половина, поражение — минус 8 (не ниже нуля).</div>' +
      '<div class="pg-btn-row">' +
        '<button type="button" class="btn btn-primary pg-btn" data-pg-action="arena" data-focus-key="arena">' +
          icon('swords') + '<span>На арену</span></button>' +
        '<button type="button" class="btn btn-dark pg-btn" data-pg-action="battle-journal" data-focus-key="battle-journal">' +
          icon('clock') + '<span>Журнал боёв</span></button>' +
      '</div></section>';
  }

  function pveStats() {
    let stars = 0;
    let total = 150;
    let status = { id: null, ok: false, allDone: false, reason: '', code: '', levelName: '', regionName: '' };
    const P = Sky.Pve;
    if (P) {
      if (typeof P.totalStars === 'function') {
        stars = Math.max(0, Math.round(num(safe(function () { return P.totalStars(); }, 0), 0)));
      } else {
        const map = safe(function () { return P.state && P.state().stars; }, {}) || {};
        for (const k in map) stars += clamp(Math.round(num(map[k], 0)), 0, 3);
      }
      if (typeof P.nextStatus === 'function') {
        status = safe(function () { return P.nextStatus(); }, status) || status;
      }
    } else {
      const g = game();
      const map = (g && g.pve && g.pve.stars) || {};
      for (const k in map) stars += clamp(Math.round(num(map[k], 0)), 0, 3);
    }
    const list = (P && Array.isArray(P.list) && P.list.length) ? P.list : (Sky.PveData && Array.isArray(Sky.PveData.list) ? Sky.PveData.list : []);
    if (list.length) total = list.length * 3;
    else if (Sky.PveData && Number(Sky.PveData.totalStars) > 0) total = Math.round(num(Sky.PveData.totalStars, 150));
    if (!(total > 0)) total = 150;
    if (stars > total) total = stars;
    return { stars: stars, total: total, status: status };
  }

  function campaignHTML() {
    const ps = pveStats();
    const st = ps.status || {};
    const pct = ps.total ? clamp(Math.round(ps.stars / ps.total * 100), 0, 100) : 0;
    let line;
    if (st.allDone) line = 'Все уровни пройдены!';
    else if (st.id != null) {
      const parts = [];
      if (st.regionName) parts.push(st.regionName);
      parts.push('Уровень ' + st.id);
      if (st.levelName) parts.push('«' + st.levelName + '»');
      line = 'Следующий: ' + parts.join(' · ');
    } else line = 'Небесные острова ждут похода';
    const locked = st.id != null && !st.ok && st.reason;
    return '<section class="pg-card pg-campaign" data-pg-sec="campaign">' +
      '<div class="pg-card-head"><span class="pg-card-ic">' + icon('compass') + '</span>' +
        '<div class="pg-card-ttl"><b>Поход</b><span>Звёзды и уровни Небесных островов</span></div>' +
        '<span class="pg-pill">' + ps.stars + ' / ' + ps.total + '★</span></div>' +
      '<div class="pg-big-stars">' + icon('star') + '<b>' + fmt(ps.stars) + ' / ' + fmt(ps.total) + '</b><span>звёзд</span></div>' +
      '<div class="pg-bar gold"><i style="width:' + pct + '%"></i></div>' +
      '<div class="pg-sub">' + esc(line) + '</div>' +
      (locked
        ? '<div class="pg-note">' + icon('lock') + '<span>' + esc(st.reason) + '</span></div>'
        : '') +
      '<div class="pg-btn-row">' +
        '<button type="button" class="btn btn-primary pg-btn" data-pg-action="map" data-focus-key="map">' +
          icon('compass') + '<span>На карту</span></button>' +
      '</div></section>';
  }

  function defenseHTML() {
    const S = Sky.State;
    const unlocked = S && typeof S.defenseUnlocked === 'function'
      ? !!safe(function () { return S.defenseUnlocked(); }, false) : true;
    const unseen = Math.max(0, Math.round(num(safe(function () {
      return (S && S.unseenRaids) ? S.unseenRaids() : 0;
    }, 0), 0)));
    const shieldMs = Math.max(0, num(safe(function () {
      return (S && S.shieldLeft) ? S.shieldLeft() : 0;
    }, 0), 0));
    const quiet = safe(function () {
      return (S && S.quietStatus) ? S.quietStatus() : { active: false, left: 0 };
    }, { active: false, left: 0 }) || { active: false, left: 0 };
    const sum = safe(function () {
      return (S && S.defenseSummary) ? S.defenseSummary() : { rating: 0, defenses: 0, walls: 0 };
    }, { rating: 0, defenses: 0, walls: 0 }) || { rating: 0, defenses: 0, walls: 0 };
    const g = game() || {};

    const lines = [];
    if (!unlocked) {
      lines.push('<div class="pg-note">' + icon('lock') +
        '<span>Бури откроются на Цитадели 2. Пока журнал пуст.</span></div>');
    } else {
      if (shieldMs > 0) {
        lines.push('<div class="pg-note good">' + icon('shield') +
          '<span>Щит предков: бури не придут ещё <b>' + esc(fmtLeft(shieldMs)) + '</b></span></div>');
      }
      if (quiet && quiet.active) {
        lines.push('<div class="pg-note calm">' + icon('clock') +
          '<span>Тихий час: входящих бурь нет ещё <b>' + esc(fmtLeft(quiet.left)) + '</b></span></div>');
      }
      if (unseen > 0) {
        lines.push('<div class="pg-note warn">' + icon('shield') +
          '<span>Новых бурь: <b>' + unseen + '</b> — загляни в журнал</span></div>');
      }
    }
    return '<section class="pg-card pg-defense" data-pg-sec="defense">' +
      '<div class="pg-card-head"><span class="pg-card-ic">' + icon('shield') + '</span>' +
        '<div class="pg-card-ttl"><b>Защита</b><span>Оборона острова и журнал бурь</span></div>' +
        (unseen > 0 ? '<span class="pg-pill warn">Новых: ' + unseen + '</span>'
          : '<span class="pg-pill">' + (unlocked ? 'Тихо' : 'Закрыто') + '</span>') + '</div>' +
      '<div class="pg-defense-stats">' +
        '<div><span>Оборона</span><b>' + fmt(num(sum.rating, 0)) + '</b></div>' +
        '<div><span>Пушки</span><b>' + fmt(num(sum.defenses, 0)) + '</b></div>' +
        '<div><span>Стены</span><b>' + fmt(num(sum.walls, 0)) + '</b></div>' +
        '<div><span>Звёзды</span><b>' + fmt(num(g.defenseStars, 0)) + '</b></div>' +
      '</div>' +
      lines.join('') +
      '<div class="pg-btn-row">' +
        '<button type="button" class="btn btn-primary pg-btn" data-pg-action="defense-journal"' +
          ' data-focus-key="defense-journal">' + icon('shield') + '<span>Журнал бурь</span></button>' +
      '</div></section>';
  }

  function battlesHTML() {
    return arenaHTML() + campaignHTML() +
      '<div class="pg-battles-grid">' + citadelCardHTML() + defenseHTML() + '</div>';
  }

  /* ================================================================
     P2: Рейтинг (GET /leaderboard через Sky.Economy) и Сезон
     ================================================================ */
  let leaderboardState = {
    loading: false, data: null, error: '',
    scope: 'all', th: '', weekKey: null,
    meLoading: false, me: null, meError: '', meTried: false,
    claiming: false
  };
  let lbSeq = 0;
  let lbMeSeq = 0;

  function trackEvent(name, props) {
    try {
      if (Sky.Track && typeof Sky.Track.event === 'function') {
        Sky.Track.event(name, props || {});
      }
    } catch (e) { /* ignore */ }
  }

  function leaderboardRowHTML(p, idx, scope, extraClass) {
    const rank = Math.max(1, Math.floor(num(p && p.rank, idx + 1)));
    const name = String((p && p.name) || 'Вождь').slice(0, 32);
    const th = Math.max(1, Math.floor(num(p && (p.th != null ? p.th : p.citadel), 1)));
    const cups = Math.max(0, Math.floor(num(p && p.trophies, 0)));
    const gain = Math.max(0, Math.floor(num(p && p.weekGain, 0)));
    const top = rank <= 3 ? ' top' : '';
    let cos = '';
    try {
      const clean = (Sky.Cosmetics && typeof Sky.Cosmetics.fromPublic === 'function')
        ? Sky.Cosmetics.fromPublic(p && p.cosmetics) : {};
      const parts = [];
      for (const k of ['title', 'badge', 'frame']) {
        if (clean[k] && clean[k].title) parts.push('<span>' + esc(clean[k].title) + '</span>');
      }
      if (parts.length) cos = '<span class="pg-lb-cos">' + parts.join('') + '</span>';
    } catch (e) { cos = ''; }
    const gainHtml = scope === 'week'
      ? '<small class="pg-lb-gain">+' + fmt(gain) + ' за неделю</small>' : '';
    return '<div class="pg-lb-row' + top + (extraClass ? ' ' + extraClass : '') +
      '" data-rank="' + rank + '">' +
      '<span class="pg-lb-rank">' + rank + '</span>' +
      '<span class="pg-lb-name"><span class="pg-lb-nm">' + esc(name) + '</span>' + cos + gainHtml + '</span>' +
      '<span class="pg-lb-th">' + icon('home') + 'Цитадель ' + th + '</span>' +
      '<span class="pg-lb-cups">' + icon('cup') + fmt(cups) + '</span>' +
      '</div>';
  }

  function leaderboardRowsHTML(players, scope) {
    const list = (Array.isArray(players) ? players : []).slice(0, 50);
    if (!list.length) {
      const st = leaderboardState;
      let msg = 'Пока никто не попал в рейтинг.';
      if (st && st.th) msg = 'В этой Цитадели пока никого нет в рейтинге.';
      else if (st && st.scope === 'week') msg = 'На этой неделе ещё никто не поднялся в кубках.';
      return '<div class="pg-note"><span>' + esc(msg) + '</span></div>';
    }
    const rows = list.map(function (p, idx) {
      return leaderboardRowHTML(p, idx, scope || 'all');
    }).join('');
    return '<div class="pg-lb-list">' + rows + '</div>';
  }

  function leaderboardThOptionsHTML() {
    const st = leaderboardState;
    const own = Math.max(1, Math.min(MAX_TH, Math.round(num(
      safe(function () { return (Sky.State && Sky.State.thLevel) ? Sky.State.thLevel() : 1; }, 1), 1))));
    const opts = ['<option value="">Все Цитадели</option>'];
    for (let t = 1; t <= MAX_TH; t++) {
      opts.push('<option value="' + t + '"' + (String(t) === String(st.th) ? ' selected' : '') + '>' +
        'Цитадель ' + t + (t === own ? ' · моя' : '') + '</option>');
    }
    return opts.join('');
  }

  function weeklyRewardHTML(res) {
    const wr = res && res.weeklyReward;
    if (!wr || !wr.weekKey) return '';
    const cosmeticKind = wr.cosmetic && wr.cosmetic.kind === 'title' ? 'титул'
      : (wr.cosmetic && wr.cosmetic.kind === 'badge' ? 'метка' : 'оформление');
    let status;
    if (wr.claimed) {
      status = '<span class="pg-state got">' + icon('check') + 'Награда недели получена ✓</span>';
    } else if (wr.eligible && wr.cosmetic) {
      status = '<button type="button" class="btn btn-green pg-claim-btn pg-lb-claim" data-pg-action="lb-claim-week"' +
        ' data-focus-key="lb-claim-week"' + (leaderboardState.claiming ? ' disabled aria-disabled="true"' : '') + '>' +
        icon('medal') + '<span>Забрать: ' + cosmeticKind + ' «' + esc(wr.cosmetic.title) + '»</span></button>';
    } else if (wr.rank && wr.gain > 0) {
      status = '<span class="pg-state wait">' + icon('clock') + 'Топ-10 недели: сейчас #' + wr.rank + '</span>';
    } else {
      status = '<span class="pg-state lock">' + icon('lock') + 'Нужно попасть в топ-10 недели</span>';
    }
    return '<div class="pg-lb-weekly">' +
      '<div class="pg-lb-weekly-info"><b>' + icon('medal') + 'Награда недели</b>' +
        '<span>Топ-3 — титул, топ-10 — метка. Только косметика, без бонусов к силе.</span></div>' +
      status + '</div>';
  }

  function leaderboardMeHTML() {
    const st = leaderboardState;
    const E = Sky.Economy;
    if (!st || !E || typeof E.leaderboardMe !== 'function') return '';
    if (st.meLoading && !st.me) {
      return '<div class="pg-lb-me pg-lb-me-loading"><span>Ищем твоё место…</span></div>';
    }
    if (st.meError) {
      return '<div class="pg-lb-me"><div class="pg-lb-me-note">' + esc(st.meError) + '</div></div>';
    }
    const res = st.me;
    if (!res) return '';
    let inner;
    if (!res.rank || !res.me) {
      inner = '<div class="pg-lb-me-note">' +
        (st.th ? 'В выбранной Цитадели тебя пока нет в рейтинге.'
          : 'Тебя пока нет в рейтинге — сыграй бой на Арене, чтобы попасть в список.') +
        '</div>';
    } else {
      const rank = Math.max(1, Math.floor(num(res.rank, 1)));
      const total = Math.max(rank, Math.floor(num(res.totalPlayers, rank)));
      const pct = res.topPercent != null ? num(res.topPercent, 0)
        : Math.round(rank / Math.max(1, total) * 1000) / 10;
      const near = (Array.isArray(res.neighbors) ? res.neighbors : []).map(function (p, idx) {
        return leaderboardRowHTML(p, idx, st.scope, 'near');
      }).join('');
      inner = '<div class="pg-lb-me-line">' + icon('cup') +
        '<span>Моё место: <b>#' + rank + '</b> из ' + fmt(total) +
        ' · топ ' + esc(String(pct).replace('.', ',')) + '%</span></div>' +
        leaderboardRowHTML(res.me, 0, st.scope, 'me') +
        (near ? '<div class="pg-lb-near"><div class="pg-lb-near-ttl">Рядом в рейтинге</div>' +
          '<div class="pg-lb-list">' + near + '</div></div>' : '');
    }
    return '<div class="pg-lb-me">' + inner + weeklyRewardHTML(res) + '</div>';
  }

  function leaderboardHTML() {
    const st = leaderboardState;
    let body;
    if (st && st.loading) {
      body = '<div class="pg-note pg-lb-loading"><span>Загружаем рейтинг…</span></div>';
    } else if (st && st.error) {
      body = '<div class="pg-note"><span>' + esc(st.error) + '</span></div>';
    } else if (st && Array.isArray(st.data)) {
      body = leaderboardRowsHTML(st.data, st.scope);
    } else {
      const can = !!(Sky.Economy && typeof Sky.Economy.leaderboard === 'function');
      body = '<div class="pg-note"><span>' +
        (can ? 'Нажми «Показать рейтинг», чтобы загрузить лучших игроков.'
          : 'Рейтинг недоступен офлайн') + '</span></div>';
    }
    const btnLabel = (st && Array.isArray(st.data)) ? 'Обновить' : 'Показать рейтинг';
    const controls = '<div class="pg-lb-controls">' +
      '<div class="pg-lb-scope" role="group" aria-label="Период рейтинга">' +
        '<button type="button" class="pg-lb-chip' + (st.scope !== 'week' ? ' on' : '') + '"' +
          ' data-pg-action="lb-scope" data-scope="all" data-focus-key="lb-scope-all"' +
          ' aria-pressed="' + (st.scope !== 'week' ? 'true' : 'false') + '">За всё время</button>' +
        '<button type="button" class="pg-lb-chip' + (st.scope === 'week' ? ' on' : '') + '"' +
          ' data-pg-action="lb-scope" data-scope="week" data-focus-key="lb-scope-week"' +
          ' aria-pressed="' + (st.scope === 'week' ? 'true' : 'false') + '">Неделя</button>' +
      '</div>' +
      '<label class="pg-lb-thwrap"><span class="pg-lb-thlabel">Цитадель</span>' +
        '<select class="pg-lb-thsel" data-pg-control="lb-th" aria-label="Фильтр по Цитадели"' +
          ' data-focus-key="lb-th">' + leaderboardThOptionsHTML() + '</select></label>' +
      '</div>';
    return '<section class="pg-card pg-leaderboard" data-pg-sec="leaderboard">' +
      '<div class="pg-card-head"><span class="pg-card-ic">' + icon('cup') + '</span>' +
        '<div class="pg-card-ttl"><b>Рейтинг</b><span>Лучшие игроки по кубкам</span></div>' +
        '<button type="button" class="btn btn-dark pg-btn pg-lb-btn" data-pg-action="lb-refresh"' +
          ' data-focus-key="lb-refresh">' + icon('cup') + '<span>' + btnLabel + '</span></button>' +
      '</div>' + controls + leaderboardMeHTML() + body + '</section>';
  }

  function lbRankBucket(rank) {
    if (!rank) return 'none';
    if (rank <= 3) return '1-3';
    if (rank <= 10) return '4-10';
    if (rank <= 50) return '11-50';
    if (rank <= 100) return '51-100';
    return '100+';
  }

  function handleLeaderboardResult(res, seq) {
    if (seq != null && seq !== lbSeq) return;
    const prev = leaderboardState;
    if (res && res.ok && Array.isArray(res.players)) {
      leaderboardState = Object.assign({}, prev, {
        loading: false, data: res.players.slice(0, 50), error: '',
        weekKey: res.weekKey || prev.weekKey || null,
        scope: res.scope === 'week' ? 'week' : prev.scope,
        th: res.th != null ? String(res.th) : prev.th
      });
    } else {
      const offline = !res || res.offline || res.error === 'offline' || res.error === 'server_error';
      leaderboardState = Object.assign({}, prev, {
        loading: false, data: null,
        error: offline ? 'Рейтинг недоступен офлайн' : 'Не удалось загрузить рейтинг'
      });
    }
    if (modalEl && modalEl.isConnected && bodyEl) refreshBody({ live: true, animate: false });
  }

  function handleLeaderboardMeResult(res, seq) {
    if (seq != null && seq !== lbMeSeq) return;
    const prev = leaderboardState;
    if (res && res.ok) {
      leaderboardState = Object.assign({}, prev, {
        meLoading: false, me: res, meError: '', meTried: true
      });
      trackEvent('leaderboard_my_rank', {
        scope: res.scope === 'week' ? 'week' : 'all',
        found: !!(res.rank && res.me),
        bucket: lbRankBucket(res.rank),
        filtered: res.th ? 1 : 0
      });
    } else {
      const code = res && res.error;
      const offline = !res || res.offline || code === 'offline' || code === 'server_error';
      let msg = 'Не удалось узнать твоё место';
      if (code === 'unauthorized') msg = 'Войди в облако, чтобы увидеть своё место';
      else if (offline) msg = 'Нет связи — место в рейтинге не загружено';
      leaderboardState = Object.assign({}, prev, {
        meLoading: false, me: null, meError: msg, meTried: true
      });
    }
    if (modalEl && modalEl.isConnected && bodyEl) refreshBody({ live: true, animate: false });
  }

  function loadLeaderboardMe(seq) {
    const E = Sky.Economy;
    const st = leaderboardState;
    if (!E || typeof E.leaderboardMe !== 'function') {
      leaderboardState = Object.assign({}, st, { meLoading: false, me: null, meError: '', meTried: false });
      return;
    }
    let unavailable = '';
    try {
      if (typeof E.ready === 'function' && !E.ready()) unavailable = 'offline';
      else if (typeof E.authPayload === 'function' && !E.authPayload()) unavailable = 'unauthorized';
    } catch (e) { unavailable = ''; }
    if (unavailable) {
      const msg = unavailable === 'unauthorized'
        ? 'Войди в облако, чтобы увидеть своё место'
        : 'Нет связи — место в рейтинге не загружено';
      leaderboardState = Object.assign({}, leaderboardState, {
        meLoading: false, me: null, meError: msg, meTried: true
      });
      return;
    }
    leaderboardState = Object.assign({}, leaderboardState, {
      meLoading: true, meError: ''
    });
    let p;
    try {
      p = E.leaderboardMe({
        scope: leaderboardState.scope,
        th: leaderboardState.th || ''
      });
    } catch (e) { p = null; }
    if (!p || typeof p.then !== 'function') {
      handleLeaderboardMeResult(p || { ok: false, offline: true, error: 'offline' }, seq);
      return;
    }
    p.then(function (res) { handleLeaderboardMeResult(res, seq); },
      function () { handleLeaderboardMeResult({ ok: false, offline: true, error: 'offline' }, seq); });
  }

  function loadLeaderboard() {
    const E = Sky.Economy;
    const st = leaderboardState;
    if (!E || typeof E.leaderboard !== 'function') {
      leaderboardState = Object.assign({}, st, {
        loading: false, data: null, error: 'Рейтинг недоступен офлайн', me: null, meError: ''
      });
      if (modalEl && modalEl.isConnected && bodyEl) refreshBody({ live: true, animate: false });
      return;
    }
    const seq = ++lbSeq;
    leaderboardState = Object.assign({}, st, { loading: true, error: '' });
    if (modalEl && modalEl.isConnected && bodyEl) refreshBody({ live: true, animate: false });
    let p;
    try {
      p = E.leaderboard(50, {
        scope: st.scope,
        th: st.th || '',
        explicitScope: true
      });
    } catch (e) { p = null; }
    if (!p || typeof p.then !== 'function') {
      handleLeaderboardResult(p, seq);
    } else {
      p.then(function (res) { handleLeaderboardResult(res, seq); },
        function () { handleLeaderboardResult({ ok: false, offline: true, error: 'offline' }, seq); });
    }
    const meSeq = ++lbMeSeq;
    loadLeaderboardMe(meSeq);
    if (leaderboardState.meLoading || leaderboardState.meError) {
      if (modalEl && modalEl.isConnected && bodyEl) refreshBody({ live: true, animate: false });
    }
  }

  function setLeaderboardFilter(patch) {
    const st = leaderboardState;
    const next = Object.assign({}, st);
    if (patch && patch.scope != null) next.scope = patch.scope === 'week' ? 'week' : 'all';
    if (patch && patch.th != null) next.th = String(patch.th || '').trim();
    if (next.scope === st.scope && next.th === st.th) return;
    const ownTH = Math.max(1, Math.min(MAX_TH, Math.round(num(
      safe(function () { return (Sky.State && Sky.State.thLevel) ? Sky.State.thLevel() : 1; }, 1), 1))));
    trackEvent('leaderboard_filter', {
      scope: next.scope,
      th: next.th ? Math.max(0, Math.floor(Number(next.th) || 0)) : 0,
      filtered: next.th ? 1 : 0,
      own: next.th === String(ownTH) ? 1 : 0
    });
    leaderboardState = Object.assign({}, next, { me: null, meError: '', meTried: false });
    sfx('click');
    loadLeaderboard();
  }

  function claimWeeklyReward() {
    const st = leaderboardState;
    const res = st && st.me;
    const wr = res && res.weeklyReward;
    if (!wr || !wr.eligible || wr.claimed || st.claiming) return;
    const E = Sky.Economy;
    if (!E || typeof E.claim !== 'function' || (typeof E.ready === 'function' && !E.ready())) {
      toast('Нет связи с сервером — награда недели не получена', 'bad', '#i-x');
      return;
    }
    st.claiming = true;
    if (modalEl && modalEl.isConnected && bodyEl) refreshBody({ live: true, animate: false });
    let p;
    try {
      p = E.claim('rating', wr.weekKey, { key: wr.key || ('rating:week:' + wr.weekKey) });
    } catch (e) { p = null; }
    const done = function (r) {
      leaderboardState.claiming = false;
      if (r && r.ok) {
        sfx('gem');
        const it = wr.cosmetic;
        const kind = it && it.kind === 'title' ? 'титул' : (it && it.kind === 'badge' ? 'метка' : 'оформление');
        toast(r.already ? 'Награда недели уже получена'
          : ('Получено: ' + kind + (it ? ' «' + it.title + '»' : '')), 'gem', '#i-medal');
        loadLeaderboard();
        return;
      }
      toast(actionErrorText(r, 'Награда недели пока недоступна'), 'bad', '#i-x');
      if (modalEl && modalEl.isConnected && bodyEl) refreshBody({ live: true, animate: false });
    };
    if (!p || typeof p.then !== 'function') { done(p); return; }
    p.then(done, function () {
      leaderboardState.claiming = false;
      toast('Нет связи — награда недели не получена', 'bad', '#i-x');
      if (modalEl && modalEl.isConnected && bodyEl) refreshBody({ live: true, animate: false });
    });
  }

  function seasonNumber(Sn, g) {
    let v = Sn.number != null ? Sn.number
      : (Sn.season != null ? Sn.season
        : (Sn.currentSeason != null ? Sn.currentSeason
          : (Sn.current != null ? Sn.current : 1)));
    if (typeof v === 'function') v = safe(function () { return v.call(Sn, g); }, 1);
    if (typeof v === 'function') v = safe(function () { return v(g); }, 1);
    if (v && typeof v === 'object') v = v.number != null ? v.number : (v.id != null ? v.id : 1);
    return v == null ? 1 : v;
  }

  function seasonItems(Sn, meta) {
    if (!Sn) return [];
    let arr = null;
    if (meta && Array.isArray(meta.items)) arr = meta.items;
    else if (meta && Array.isArray(meta.track)) arr = meta.track;
    if (!arr) {
      arr = Sn.items;
      if (typeof arr === 'function') arr = safe(function () { return Sn.items(); }, []);
      if (!Array.isArray(arr) && Array.isArray(Sn.list)) arr = Sn.list;
    }
    if (!Array.isArray(arr)) return [];
    const out = [];
    arr.forEach(function (x) {
      if (!x || x.id == null) return;
      const id = String(x.id);
      const points = x.points != null ? x.points
        : (x.threshold != null ? x.threshold : (x.need != null ? x.need : x.goal));
      out.push({
        id: id,
        kind: x.kind ? String(x.kind) : 'title',
        title: String(x.title || x.name || id),
        desc: String(x.desc || x.description || ''),
        icon: x.icon ? String(x.icon) : 'star',
        need: points != null ? num(points, 0) : null,
        points: points != null ? num(points, 0) : null
      });
    });
    return out;
  }

  function seasonInfo() {
    const Sn = Sky.Season;
    if (!Sn || typeof Sn !== 'object') return null;
    const g = game() || {};
    const meta = (typeof Sn.seasonInfo === 'function')
      ? safe(function () { return Sn.seasonInfo(); }, null) : null;
    const items = seasonItems(Sn, meta);
    const unlocked = new Set();
    const addUnlocked = function (v) {
      if (v == null) return;
      if (typeof v === 'string' || typeof v === 'number') { unlocked.add(String(v)); return; }
      if (Array.isArray(v)) {
        v.forEach(function (x) {
          if (x == null) return;
          if (typeof x === 'object') { if (x.id != null) unlocked.add(String(x.id)); }
          else unlocked.add(String(x));
        });
        return;
      }
      if (typeof v === 'object') {
        if (typeof v.has === 'function') {
          items.forEach(function (it) {
            try { if (v.has(it.id)) unlocked.add(it.id); } catch (e) { /* ignore */ }
          });
          return;
        }
        for (const k in v) {
          if (!Object.prototype.hasOwnProperty.call(v, k) || !v[k]) continue;
          unlocked.add(typeof v[k] === 'string' ? v[k] : k);
        }
      }
    };
    if (typeof Sn.unlocked === 'function') {
      addUnlocked(safe(function () { return Sn.unlocked(g); }, null));
    }
    if (typeof Sn.isUnlocked === 'function') {
      items.forEach(function (it) {
        if (unlocked.has(it.id)) return;
        const ok = safe(function () { return Sn.isUnlocked(it.id, g); }, false) ||
          safe(function () { return Sn.isUnlocked(it, g); }, false);
        if (ok) unlocked.add(it.id);
      });
    }

    let value = 0, goal = 0, pct = 0, hasTrack = false;
    let track = null;
    if (typeof Sn.progressFor === 'function') {
      value = Math.max(0, num(safe(function () { return Sn.progressFor(g); }, 0), 0));
      hasTrack = true;
    } else if (typeof Sn.trackFor === 'function') {
      track = safe(function () { return Sn.trackFor(g); }, null);
      hasTrack = track != null;
      if (typeof track === 'number') {
        value = Math.max(0, num(track, 0));
      } else if (track && typeof track === 'object') {
        value = Math.max(0, num(
          track.value != null ? track.value
            : (track.score != null ? track.score
              : (track.progress != null ? track.progress
                : (track.points != null ? track.points : track.count))), 0));
        goal = Math.max(0, num(
          track.goal != null ? track.goal
            : (track.max != null ? track.max
              : (track.target != null ? track.target : track.next)), 0));
        pct = track.pct != null ? clamp(num(track.pct, 0), 0, 100)
          : (goal > 0 ? clamp(Math.round(value / goal * 100), 0, 100)
            : (track.maxed ? 100 : 0));
      }
      let trackUnlocked = null;
      if (track && typeof track === 'object' && track.unlocked != null) trackUnlocked = track.unlocked;
      if (trackUnlocked != null) addUnlocked(trackUnlocked);
    }
    if (hasTrack && goal <= 0) {
      const thresholds = items.map(function (it) { return it.points; })
        .filter(function (n) { return n != null && n > 0; })
        .sort(function (a, b) { return a - b; });
      const maxPts = thresholds.length ? thresholds[thresholds.length - 1] : 0;
      const nextPts = thresholds.find(function (n) { return n > value; });
      goal = nextPts != null ? nextPts : maxPts;
      pct = goal > 0 ? clamp(Math.round(value / goal * 100), 0, 100)
        : (maxPts > 0 && value >= maxPts ? 100 : 0);
    }
    /* Выбранный титул — общий для сезона/рейтинга: берём из
       Sky.Cosmetics.selected, чтобы сезонный блок и профиль не расходились
       с реальным выбранным титулом (включая рейтинговый). */
    let sel = '';
    const Cos = Sky.Cosmetics;
    if (Cos && typeof Cos.selected === 'function') {
      const csel = safe(function () { return Cos.selected(g); }, null);
      if (csel && typeof csel.title === 'string') sel = csel.title;
    }
    if (!sel && typeof Sn.selectedTitle === 'function') {
      const t = safe(function () { return Sn.selectedTitle(g); }, null);
      if (typeof t === 'string') sel = t;
    } else if (!sel && g && g.cosmetics && typeof g.cosmetics === 'object' &&
               typeof g.cosmetics.title === 'string') {
      const it = items.find(function (x) { return x.id === g.cosmetics.title; });
      sel = (it && (!it.kind || it.kind === 'title')) ? g.cosmetics.title : '';
    }
    const seasonNum = (meta && meta.number != null && Sn.number == null && Sn.season == null)
      ? meta.number : seasonNumber(Sn, g);
    return {
      number: seasonNum,
      title: meta && meta.title ? String(meta.title) : '',
      items: items,
      unlocked: unlocked,
      track: track,
      value: value,
      goal: goal,
      pct: pct,
      selected: sel,
      hasTrack: hasTrack
    };
  }

  function seasonCardHTML() {
    const info = seasonInfo();
    if (!info) return '';
    const g = game() || {};
    const selCos = (Sky.Cosmetics && typeof Sky.Cosmetics.selected === 'function')
      ? safe(function () { return Sky.Cosmetics.selected(g); }, null) : null;
    const list = info.items.length
      ? info.items.map(function (it) {
        const open = info.unlocked.has(it.id);
        const kind = it.kind || 'title';
        const active = selCos ? selCos[kind] === it.id : info.selected === it.id;
        const kindLabel = kind === 'badge' ? 'Метка' : (kind === 'frame' ? 'Рамка' : 'Титул');
        let side;
        if (active) {
          side = '<button type="button" class="btn btn-dark pg-claim-btn pg-season-btn" data-pg-action="season-select"' +
            ' data-id="' + esc(it.id) + '" data-kind="' + esc(kind) + '" data-focus-key="season-' + esc(it.id) + '"' +
            ' aria-pressed="true" aria-label="' + esc('Снять: ' + it.title) + '">' +
            icon('check') + '<span>Снять</span></button>';
        } else if (open) {
          side = '<button type="button" class="btn btn-green pg-claim-btn pg-season-btn" data-pg-action="season-select"' +
            ' data-id="' + esc(it.id) + '" data-kind="' + esc(kind) + '" data-focus-key="season-' + esc(it.id) + '"' +
            ' aria-pressed="false">' +
            icon('star') + '<span>' + kindLabel + '</span></button>';
        } else {
          side = '<span class="pg-state lock">' + icon('lock') + '<span>Закрыто</span></span>';
        }
        return '<div class="pg-task pg-season-item' + (open ? ' ready' : '') + (active ? ' got' : '') + '">' +
          '<span class="pg-task-ico">' + icon(it.icon || 'star') + '</span>' +
          '<div class="pg-task-main">' +
            '<div class="pg-task-name">' + esc(it.title) + '</div>' +
            (it.desc ? '<div class="pg-meta"><span>' + esc(it.desc) + '</span></div>' : '') +
          '</div>' +
          '<div class="pg-task-side">' + side + '</div>' +
          '</div>';
      }).join('')
      : '<div class="pg-note"><span>Косметические награды сезона появятся позже.</span></div>';
    /* Выбранный титул может быть рейтинговым (не из сезонного списка):
       показываем его отдельной строкой с рабочей кнопкой «Снять». */
    let extraSelHTML = '';
    const Cos = Sky.Cosmetics;
    if (info.selected && !info.items.some(function (it) { return it.id === info.selected; }) &&
        Cos && typeof Cos.item === 'function') {
      const sit = safe(function () { return Cos.item(info.selected); }, null);
      if (sit && sit.kind === 'title') {
        const src = cosmeticSourceLabel(sit.source);
        extraSelHTML = '<div class="pg-task pg-season-item got" data-pg-season-extra="1">' +
          '<span class="pg-task-ico">' + icon('star') + '</span>' +
          '<div class="pg-task-main">' +
            '<div class="pg-task-name">' + esc(sit.title) + '</div>' +
            '<div class="pg-meta"><span>Выбранный титул' + (src ? ' · ' + esc(src) : '') + '</span></div>' +
          '</div>' +
          '<div class="pg-task-side">' +
            '<button type="button" class="btn btn-dark pg-claim-btn pg-season-btn" data-pg-action="season-select"' +
            ' data-id="' + esc(sit.id) + '" data-kind="title" data-focus-key="season-' + esc(sit.id) + '"' +
            ' aria-pressed="true" aria-label="' + esc('Снять: ' + sit.title) + '">' +
            icon('check') + '<span>Снять</span></button>' +
          '</div></div>';
      }
    }
    const trackLine = info.hasTrack
      ? '<div class="pg-meta"><span>Активность: ' + fmt(info.value) +
          (info.goal > 0 ? ' / ' + fmt(info.goal) : '') + '</span>' +
          '<span>' + info.unlocked.size + ' / ' + info.items.length + ' открыто</span></div>' +
        '<div class="pg-bar"><i style="width:' + clamp(info.pct, 0, 100) + '%"></i></div>'
      : '<div class="pg-meta"><span>Открыто: ' + info.unlocked.size + ' / ' + info.items.length + '</span></div>';
    let activeItem = info.selected
      ? info.items.find(function (it) { return it.id === info.selected; }) : null;
    if (!activeItem && info.selected && Cos && typeof Cos.item === 'function') {
      activeItem = safe(function () { return Cos.item(info.selected); }, null);
    }
    return '<section class="pg-sec pg-season" data-pg-sec="season">' +
      '<div class="pg-sec-head">' + icon('star') + '<b>Сезон ' + esc(String(info.number)) + '</b>' +
        '<span>' + (info.title ? esc(info.title) : 'Бесплатная косметика') + '</span></div>' +
      '<div class="pg-note good">' + icon('star') +
        '<span>Титул — только украшение, он не даёт преимуществ в бою.' +
        (activeItem ? ' Сейчас выбран: <b>' + esc(activeItem.title) + '</b>.' : '') + '</span></div>' +
      trackLine +
      '<div class="pg-list">' + extraSelHTML + list + '</div>' +
      '</section>';
  }

  function selectSeasonTitle(id, kindHint) {
    const info = seasonInfo();
    const g = game();
    if (!info || !g) { toast('Сезон пока недоступен', 'bad', '#i-star'); return; }
    const Sn = Sky.Season;
    const Cos = Sky.Cosmetics;
    let it = info.items.find(function (x) { return x.id === id; }) || null;
    if (!it && id && Cos && typeof Cos.item === 'function') {
      it = safe(function () { return Cos.item(id); }, null);
    }
    const kind = (it && it.kind) || kindHint || 'title';
    const kindLabel = kind === 'badge' ? 'Метка' : (kind === 'frame' ? 'Рамка' : 'Титул');
    const curSel = (Cos && typeof Cos.selected === 'function')
      ? safe(function () { return Cos.selected(g); }, { title: null, badge: null, frame: null })
      : { title: info.selected, badge: null, frame: null };
    const clear = !id || curSel[kind] === id;
    if (id && !clear) {
      let unlocked = info.unlocked.has(id);
      if (Cos && typeof Cos.unlocked === 'function') {
        const all = safe(function () { return Cos.unlocked(g); }, null);
        if (Array.isArray(all)) unlocked = all.indexOf(id) >= 0;
      }
      if (!unlocked) {
        toast('Этот предмет ещё не открыт', 'bad', '#i-lock');
        return;
      }
    }
    if (Cos && typeof Cos.select === 'function') {
      const r = safe(function () { return Sky.Cosmetics.select(g, kind, clear ? null : id); }, null);
      if (!r || r.ok === false) {
        const err = r && r.error;
        toast(err === 'locked' ? 'Этот предмет ещё не открыт'
          : (err === 'unknown' || err === 'bad_id' ? 'Такого предмета нет' : 'Не удалось выбрать предмет'),
          'bad', '#i-star');
        return;
      }
      try {
        if (Sky.Track && typeof Sky.Track.event === 'function') {
          Sky.Track.event('cosmetic_select', { kind: kind, id: clear ? '' : String(id || '').slice(0, 40), active: clear ? 0 : 1 });
        }
      } catch (e) { /* ignore */ }
      toast(clear ? (kindLabel + ' снят' ) : (kindLabel + ' выбран: ' + (it ? it.title : id)), 'good', '#i-star');
    } else if (kind === 'title' && Sn && typeof Sn.setTitle === 'function') {
      const r = safe(function () { return Sn.setTitle(g, clear ? null : id); }, null);
      if (!r || r.ok === false) {
        const err = r && r.error;
        toast(err === 'locked' ? 'Этот титул ещё не открыт'
          : (err === 'unknown' || err === 'bad_id' ? 'Такого титула нет' : 'Не удалось выбрать титул'),
          'bad', '#i-star');
        return;
      }
      toast(clear ? 'Титул снят' : ('Титул выбран: ' + (it ? it.title : id)), 'good', '#i-star');
    } else {
      if (!g.cosmetics || typeof g.cosmetics !== 'object' || Array.isArray(g.cosmetics)) {
        g.cosmetics = {};
      }
      if (clear) {
        if (g.cosmetics[kind]) {
          delete g.cosmetics[kind];
          toast(kindLabel + ' снят', 'good', '#i-star');
        }
      } else {
        g.cosmetics[kind] = id;
        toast(kindLabel + ' выбран: ' + (it ? it.title : id), 'good', '#i-star');
      }
    }
    sfx('click');
    try { if (Sky.State && typeof Sky.State.changed === 'function') Sky.State.changed(); } catch (e) { /* ignore */ }
    afterClaim();
  }

  /* ================================================================
     Каркас модалки и вкладки
     ================================================================ */
  const TABS = [
    { id: 'now', label: 'Сейчас', icon: 'compass' },
    { id: 'quests', label: 'Задания', icon: 'quest' },
    { id: 'rewards', label: 'Награды', icon: 'medal' },
    { id: 'battles', label: 'Бои', icon: 'swords' }
  ];

  let activeView = 'now';
  let modalEl = null;
  let bodyEl = null;
  let refreshQueued = false;
  let busBound = false;
  let focusedSection = null;

  function normalizeView(v) {
    v = String(v == null ? '' : v);
    if (v === 'ach' || v === 'achievements' || v === 'rewards') return 'rewards';
    if (v === 'quests' || v === 'council' || v === 'tasks') return 'quests';
    if (v === 'battles' || v === 'battle' || v === 'arena' || v === 'campaign' ||
      v === 'pve' || v === 'citadel' || v === 'defense') return 'battles';
    if (v === 'now' || v === 'progress' || v === '') return 'now';
    return 'now';
  }

  function tabBadge(id, b) {
    const g = game() || {};
    if (id === 'quests') {
      const n = Math.max(0, num(b.council, 0) + num(b.orderReady, 0));
      if (n > 0) return { text: String(n), cls: ' has' };
      if (b.orderUnpicked) return { text: '!', cls: ' remind' };
      return { text: '', cls: '' };
    }
    if (id === 'rewards') {
      const n = Math.max(0, num(b.achievements, 0));
      return n > 0 ? { text: String(n), cls: ' has' } : { text: '', cls: '' };
    }
    if (id === 'battles') {
      const n = Math.max(0, Math.round(num(safe(function () {
        return (Sky.State && Sky.State.unseenRaids) ? Sky.State.unseenRaids() : 0;
      }, 0), 0)));
      return n > 0 ? { text: String(n), cls: ' warn' } : { text: '', cls: '' };
    }
    const n = Math.max(0, num(b.total, 0));
    return n > 0 ? { text: String(n), cls: ' has' } : { text: '', cls: '' };
  }

  function tabAriaLabel(t, bd) {
    if (bd.cls.indexOf('remind') >= 0) return t.label + ', выбери приказ дня';
    if (bd.text && bd.text !== '!') {
      if (t.id === 'battles') return t.label + ', новых бурь: ' + bd.text;
      return t.label + ', доступно ' + bd.text;
    }
    return t.label;
  }

  function tabsHTML(b) {
    const btn = TABS.map(function (t) {
      const on = activeView === t.id;
      const bd = tabBadge(t.id, b);
      return '<button type="button" class="pg-tab' + (on ? ' on' : '') + '"' +
        ' id="pg-tab-' + t.id + '" role="tab"' +
        ' aria-selected="' + (on ? 'true' : 'false') + '"' +
        ' aria-controls="pg-panel"' +
        ' aria-label="' + esc(tabAriaLabel(t, bd)) + '"' +
        ' tabindex="' + (on ? '0' : '-1') + '"' +
        ' data-pg-tab="' + t.id + '" data-focus-key="tab-' + t.id + '">' +
        icon(t.icon) + '<span>' + t.label + '</span>' +
        '<em class="pg-tab-badge' + bd.cls + '" aria-hidden="true"' + (bd.text ? '' : ' hidden') + '>' +
          (bd.text || '0') + '</em>' +
        '</button>';
    }).join('');
    return '<div class="pg-tabs" role="tablist" aria-label="Разделы прогресса">' + btn + '</div>';
  }

  function panelHTML() {
    if (activeView === 'quests') {
      return orderCardHTML() + councilHTML() + tutorialHTML();
    }
    if (activeView === 'rewards') return rewardsHTML();
    if (activeView === 'battles') return battlesHTML();
    /* Приказ дня живёт в «Заданиях» — в «Сейчас» не дублируем его. */
    return profileHeroHTML() + readyBlockHTML() + eventCardHTML() +
      '<div class="pg-now-grid">' + citadelCardHTML() + '</div>' +
      leaderboardHTML();
  }

  function renderBodyHTML(animate) {
    const b = computeBadges();
    const panelId = 'pg-panel';
    const labelled = activeView;
    /* «Первая неделя» живёт в «Заданиях» отдельной карточкой и не
       дублирует Приказ дня; после 7 шагов карточка исчезает. */
    const onboardHtml = activeView === 'quests' ? onboardCardHTML() : '';
    return tabsHTML(b) +
      '<div class="pg-panel' + (animate === false ? ' pg-no-anim' : '') + '" role="tabpanel" id="' + panelId + '"' +
      ' aria-labelledby="pg-tab-' + labelled + '" tabindex="0">' +
      onboardHtml + panelHTML() + '</div>';
  }

  function focusActiveTab() {
    if (!bodyEl) return;
    try {
      const el = bodyEl.querySelector('[data-focus-key="tab-' + activeView + '"]');
      if (el && typeof el.focus === 'function') el.focus({ preventScroll: true });
    } catch (e) { /* ignore */ }
  }

  function applySectionFocus() {
    if (!focusedSection || !bodyEl) return;
    const sec = focusedSection;
    focusedSection = null;
    try {
      const el = bodyEl.querySelector('[data-pg-sec="' + sec + '"]');
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'start', behavior: 'auto' });
      }
    } catch (e) { /* ignore */ }
  }

  let lastBodyHTML = '';

  function refreshBody(opts) {
    if (!modalEl || !modalEl.isConnected || !bodyEl) return;
    opts = opts || {};
    /* Живые обновления (game:changed/tick) не перезапускают анимации
       появления и не трогают DOM, если разметка не изменилась. */
    const animate = opts.animate !== false;
    const nextHTML = renderBodyHTML(animate);
    if (opts.live && nextHTML === lastBodyHTML) return;
    const prevScroll = opts.resetScroll ? 0 : (bodyEl.scrollTop || 0);
    let focusKey = null;
    try {
      const ae = document.activeElement;
      if (ae && modalEl.contains && modalEl.contains(ae) && ae.getAttribute) {
        focusKey = ae.getAttribute('data-focus-key');
      }
    } catch (e) { focusKey = null; }
    lastBodyHTML = nextHTML;
    bodyEl.innerHTML = nextHTML;
    bodyEl.scrollTop = prevScroll;
    if (opts.focusTab) focusActiveTab();
    else if (focusKey) {
      try {
        const target = bodyEl.querySelector('[data-focus-key="' + focusKey + '"]');
        if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
        else focusActiveTab();
      } catch (e) { focusActiveTab(); }
    }
    if (opts.section) { focusedSection = opts.section; applySectionFocus(); }
  }

  function scheduleRefresh() {
    if (refreshQueued) return;
    if (!modalEl || !modalEl.isConnected) return;
    refreshQueued = true;
    const run = function () {
      refreshQueued = false;
      if (modalEl && modalEl.isConnected && bodyEl) refreshBody({ live: true, animate: false });
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 30);
  }

  function onBodyKeydown(ev) {
    if (!ev || !ev.key) return;
    const key = ev.key;
    if (key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'Home' && key !== 'End') return;
    let target = null;
    try {
      target = ev.target && ev.target.closest ? ev.target.closest('[role="tab"],[data-pg-tab]') : null;
    } catch (e) { target = null; }
    if (!target || !target.getAttribute) return;
    const cur = normalizeView(target.getAttribute('data-pg-tab'));
    let idx = 0;
    for (let i = 0; i < TABS.length; i++) { if (TABS[i].id === cur) { idx = i; break; } }
    let nextIdx = idx;
    if (key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
    else if (key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (key === 'Home') nextIdx = 0;
    else if (key === 'End') nextIdx = TABS.length - 1;
    if (ev.preventDefault) ev.preventDefault();
    if (ev.stopPropagation) ev.stopPropagation();
    const next = TABS[nextIdx].id;
    if (next === activeView) { focusActiveTab(); return; }
    sfx('click');
    activeView = next;
    refreshBody({ resetScroll: true, focusTab: true, animate: true });
  }

  function bindBus() {
    if (busBound || !Sky.Bus || typeof Sky.Bus.on !== 'function') return;
    busBound = true;
    const onChange = function () {
      if (modalEl && modalEl.isConnected) scheduleRefresh();
    };
    ['game:changed', 'daily:order', 'level:up', 'pve:reward', 'defense:raid', 'event:changed', 'snowball:changed'].forEach(function (ev) {
      try { Sky.Bus.on(ev, onChange); } catch (e) { /* ignore */ }
    });
    try {
      Sky.Bus.on('scene:changed', function () {
        if (modalEl && modalEl.isConnected && UI.closeModal) UI.closeModal();
      });
    } catch (e) { /* ignore */ }
    try {
      Sky.Bus.on('game:reset', function () {
        if (modalEl && modalEl.isConnected && UI.closeModal) UI.closeModal();
      });
    } catch (e) { /* ignore */ }
  }

  /* ================================================================
     Действия (начисления только через идемпотентные API)
     ================================================================ */
  function pickOrder(id) {
    if (!id) return { ok: false, error: 'Нет приказа' };
    if (Sky.Progress && typeof Sky.Progress.pickOrder === 'function') {
      const r = safe(function () { return Sky.Progress.pickOrder(id); }, null);
      if (r) return r;
    }
    if (Sky.Progress && typeof Sky.Progress.pickDailyOrder === 'function') {
      const r = safe(function () { return Sky.Progress.pickDailyOrder(id); }, null);
      if (r) return r;
    }
    const S = Sky.State;
    if (S && typeof S.pickDailyOrder === 'function') return S.pickDailyOrder(id);
    return { ok: false, error: 'Приказ пока недоступен' };
  }

  function claimOrder() {
    if (Sky.Progress && typeof Sky.Progress.claimOrder === 'function') {
      const r = safe(function () { return Sky.Progress.claimOrder(); }, null);
      if (r) return r;
    }
    if (Sky.Progress && typeof Sky.Progress.claimDailyOrder === 'function') {
      const r = safe(function () { return Sky.Progress.claimDailyOrder(); }, null);
      if (r) return r;
    }
    const S = Sky.State;
    if (S && typeof S.claimDailyOrder === 'function') return S.claimDailyOrder();
    return { ok: false, error: 'Приказ пока недоступен' };
  }

  function claimTask(id, weekly) {
    if (Sky.Progress && typeof Sky.Progress.claimTask === 'function') {
      const r = safe(function () { return Sky.Progress.claimTask(id, !!weekly); }, null);
      if (r) return r;
    }
    if (Sky.Progress && typeof Sky.Progress.claimDaily === 'function') {
      const r = safe(function () { return Sky.Progress.claimDaily(id, !!weekly); }, null);
      if (r) return r;
    }
    const S = Sky.State;
    if (S && typeof S.dailyClaim === 'function') return S.dailyClaim(id, !!weekly);
    return { ok: false, error: 'Дело пока недоступно' };
  }

  function claimAch(id) {
    if (Sky.Progress && typeof Sky.Progress.claimAchievement === 'function') {
      const r = safe(function () { return Sky.Progress.claimAchievement(id); }, null);
      if (r != null && !(r && r.ok === false)) return r;
    }
    const A = Sky.Achievements;
    if (A && typeof A.claim === 'function') return A.claim(id, { silent: true });
    return 0;
  }

  function afterClaim() {
    if (UI.refresh) { try { UI.refresh(); } catch (e) { /* ignore */ } }
    if (modalEl && modalEl.isConnected && bodyEl) refreshBody({ live: true, animate: false });
  }

  function isThenable(v) { return !!(v && typeof v.then === 'function'); }

  function actionErrorText(r, dflt) {
    const code = r && (r.code || r.error);
    if (r && typeof r.error === 'string' && r.error && /[А-Яа-яЁё]/.test(r.error)) {
      return r.error;
    }
    try {
      if (Sky.Economy && typeof Sky.Economy.errorText === 'function' && code) {
        const t = Sky.Economy.errorText(code);
        if (t) return t;
      }
    } catch (e) { /* ignore */ }
    if (r && typeof r.error === 'string' && r.error &&
        !/^(not_eligible|offline|server_error|bad_key|unknown_reward|not_found|not_configured)$/.test(r.error)) {
      return r.error;
    }
    return dflt;
  }

  function applyClaimAllResult(r, before) {
    const beforeInfo = before || { total: 0, gems: 0 };
    if (r && r.ok === false) {
      toast(actionErrorText(r, r.error || 'Не получилось забрать награды'), 'bad', '#i-x');
      afterClaim();
      return;
    }
    if (r && r._fallback && typeof r.result === 'number') r = r.result;
    if (r != null && typeof r === 'number' && isFinite(r)) {
      const count = Math.max(0, Math.floor(r));
      if (count > 0 || beforeInfo.total > 0) {
        sfx('gem');
        toast('Получено наград: ' + (count || beforeInfo.total) + (beforeInfo.gems > 0 ? ' · +' + beforeInfo.gems + ' алмазов' : ''), 'gem', '#i-gem');
      }
    } else if (beforeInfo.total > 0) {
      const count = (r && (Number(r.count) || Number(r.claimed))) || beforeInfo.total;
      const gems = (r && r.gems != null ? Number(r.gems) : NaN);
      const gemsShown = Number.isFinite(gems) && gems > 0 ? gems : beforeInfo.gems;
      sfx('gem');
      toast('Получено наград: ' + count + (gemsShown > 0 ? ' · +' + gemsShown + ' алмазов' : ''), 'gem', '#i-gem');
    } else {
      sfx('click');
    }
    afterClaim();
  }

  function handleClaimAll() {
    const before = claimableSummary();
    if (Sky.Progress && typeof Sky.Progress.claimAllRewards === 'function') {
      let r = null;
      try { r = Sky.Progress.claimAllRewards(); } catch (e) { r = null; }
      if (isThenable(r)) {
        r.then(function (res) { applyClaimAllResult(res, before); },
          function () { toast('Не удалось забрать награды', 'bad', '#i-x'); afterClaim(); });
        return;
      }
      applyClaimAllResult(r, before);
      return;
    }
    let gems = 0;
    let count = 0;
    try {
      const A = Sky.Achievements;
      if (A && typeof A.claimable === 'function' && typeof A.claimAll === 'function') {
        const ready = A.claimable() || [];
        const sum = ready.reduce(function (s, a) { return s + Math.max(0, num(a && a.reward, 0)); }, 0);
        const got = A.claimAll({ silent: true }) || 0;
        if (got > 0) { count += got; gems += sum; }
      }
    } catch (e) { /* ignore */ }
    const S = Sky.State;
    if (S && typeof S.dailyTasks === 'function' && typeof S.dailyClaim === 'function') {
      [false, true].forEach(function (weekly) {
        const list = safe(function () { return S.dailyTasks(weekly); }, []) || [];
        list.forEach(function (t) {
          if (!t || t.claimed || !t.ready) return;
          const r = safe(function () { return S.dailyClaim(t.id, weekly); }, null);
          if (r && r.ok) {
            count++;
            if (!t.currency || t.currency === 'gems') {
              gems += Math.max(0, num(r.reward != null ? r.reward : t.reward, 0));
            }
          }
        });
      });
    }
    try {
      const o = orderInfo();
      if (o && o.picked && o.ready && !o.claimed && S && typeof S.claimDailyOrder === 'function') {
        const r = S.claimDailyOrder();
        if (r && r.ok) {
          count++;
          gems += Math.max(0, num(r.reward != null ? r.reward : (o.def && o.def.reward), 0));
        }
      }
    } catch (e) { /* ignore */ }
    if (count > 0) {
      sfx('gem');
      toast('Получено наград: ' + count + (gems > 0 ? ' · +' + gems + ' алмазов' : ''), 'gem', '#i-gem');
    } else {
      sfx('click');
      toast('Пока нечего забирать', 'bad', '#i-gift');
    }
    afterClaim();
  }

  /* ---------- переходы ---------- */
  function closeHub() {
    if (UI.closeModal) { try { UI.closeModal(); } catch (e) { /* ignore */ } }
  }
  function goArena() {
    closeHub();
    if (Sky.Pvp && typeof Sky.Pvp.openRecon === 'function') {
      try { Sky.Pvp.openRecon(); return; } catch (e) { /* ниже */ }
    }
    if (Sky.Match && typeof Sky.Match.start === 'function') {
      try { Sky.Match.start(); return; } catch (e) { /* ниже */ }
    }
    toast('Арена загружается…', 'bad', '#i-swords');
  }
  function goBattleJournal() {
    closeHub();
    if (Sky.Pvp && typeof Sky.Pvp.openJournal === 'function') {
      try { Sky.Pvp.openJournal(); return; } catch (e) { /* ниже */ }
    }
    toast('Журнал боёв загружается…', 'bad', '#i-swords');
  }
  function goMap() {
    closeHub();
    if (Sky.Pve && typeof Sky.Pve.returnToMap === 'function') {
      try { Sky.Pve.returnToMap(); return; } catch (e) { /* ниже */ }
    }
    if (Sky.Scenes && typeof Sky.Scenes.go === 'function') {
      try { Sky.Scenes.go('campaign'); return; } catch (e) { /* ниже */ }
    }
    toast('Поход загружается…', 'bad', '#i-compass');
  }
  function goBoss(levelId) {
    const id = Math.max(1, Math.round(num(levelId, 1)));
    closeHub();
    const openLevel = function () {
      if (Sky.Pve && typeof Sky.Pve.openLevel === 'function') {
        try { Sky.Pve.openLevel(id); return true; } catch (e) { /* ignore */ }
      }
      return false;
    };
    if (Sky.Scenes && Sky.Scenes.currentName === 'campaign') {
      if (openLevel()) return;
      return;
    }
    if (Sky.Scenes && typeof Sky.Scenes.go === 'function') {
      try { Sky.Scenes.go('campaign', { level: id }); } catch (e) { /* ignore */ }
      setTimeout(function () {
        if (!openLevel()) toast('Босс откроется на карте Похода', 'good', '#i-swords');
      }, 140);
      return;
    }
    if (!openLevel()) toast('Поход загружается…', 'bad', '#i-compass');
  }
  function goCitadel() {
    closeHub();
    if (Sky.Citadel && typeof Sky.Citadel.open === 'function') {
      try { Sky.Citadel.open(); return; } catch (e) { /* ниже */ }
    }
    if (Sky.Scenes && typeof Sky.Scenes.go === 'function') {
      try { Sky.Scenes.go('village'); } catch (e) { /* ignore */ }
    }
    toast('Цитадель находится в деревне', 'good', '#i-home');
  }
  function goDefenseJournal() {
    closeHub();
    if (typeof UI.openDefense === 'function') {
      try { UI.openDefense(); return; } catch (e) { /* ниже */ }
    }
    if (Sky.Defense && typeof Sky.Defense.open === 'function') {
      try { Sky.Defense.open(); return; } catch (e) { /* ниже */ }
    }
    toast('Журнал бурь загружается…', 'bad', '#i-shield');
  }

  function onBodyChange(ev) {
    const target = ev && ev.target;
    if (!target || !target.getAttribute) return;
    if (target.getAttribute('data-pg-control') === 'lb-th') {
      const val = target.value != null ? String(target.value)
        : (target.getAttribute('value') || '');
      setLeaderboardFilter({ th: val });
    }
  }

  function onBodyClick(ev) {
    const target = ev.target && ev.target.closest
      ? ev.target.closest('[data-pg-tab],[data-pg-action]') : null;
    if (!target) return;
    ev.preventDefault();
    ev.stopPropagation();

    const tab = target.getAttribute('data-pg-tab');
    if (tab != null) {
      const next = normalizeView(tab);
      if (next === activeView) return;
      sfx('click');
      activeView = next;
      refreshBody({ resetScroll: true, focusTab: true });
      return;
    }

    const action = target.getAttribute('data-pg-action');
    if (!action) return;

    if (action === 'claim-all') {
      if (target.disabled || target.getAttribute('aria-disabled') === 'true') return;
      sfx('click');
      handleClaimAll();
      return;
    }
    if (action === 'claim-ach-all') {
      if (target.disabled || target.getAttribute('aria-disabled') === 'true') return;
      sfx('click');
      let sum = 0;
      let got = 0;
      let r = null;
      try {
        const A = Sky.Achievements;
        const ready = (A && typeof A.claimable === 'function') ? (A.claimable() || []) : [];
        sum = ready.reduce(function (s, a) { return s + Math.max(0, num(a && a.reward, 0)); }, 0);
        if (A && typeof A.claimAll === 'function') r = A.claimAll({ silent: true });
      } catch (e) { r = null; got = 0; }
      if (isThenable(r)) {
        r.then(function (res) {
          if (res && res.ok === false) {
            toast(actionErrorText(res, 'Не удалось получить награды'), 'bad', '#i-x');
            afterClaim();
            return;
          }
          const n = res && typeof res === 'object' ? num(res.got, 0) : num(res, 0);
          const g = res && typeof res === 'object' ? num(res.gems, sum) : sum;
          if (n > 0) {
            sfx('gem');
            toast('+' + (g || sum) + ' алмазов!', 'gem', '#i-gem');
          }
          afterClaim();
        }, function () {
          toast('Не удалось получить награды', 'bad', '#i-x');
          afterClaim();
        });
        return;
      }
      if (r && typeof r === 'object') {
        if (r.ok === false) {
          toast(actionErrorText(r, 'Не удалось получить награды'), 'bad', '#i-x');
          afterClaim();
          return;
        }
        got = num(r.got, 0);
        if (r.gems != null) sum = num(r.gems, sum);
      } else {
        got = r || 0;
      }
      if (got > 0) {
        sfx('gem');
        toast('+' + sum + ' алмазов!', 'gem', '#i-gem');
      }
      afterClaim();
      return;
    }
    if (action === 'onboard-claim') {
      sfx('click');
      let r = null;
      try {
        if (Sky.Retention && typeof Sky.Retention.claimOnboardStep === 'function') {
          r = Sky.Retention.claimOnboardStep();
        } else if (Sky.State && typeof Sky.State.claimOnboardStep === 'function') {
          r = Sky.State.claimOnboardStep();
        }
      } catch (e) { r = null; }
      const finish = function (res) {
        if (!res || !res.ok) {
          toast((res && res.error) || 'Не сейчас', 'bad', '#i-clock');
          afterClaim();
          return;
        }
        const rw = res.reward && typeof res.reward === 'object' ? res.reward : {};
        const gems = Math.max(0, num(rw.gems, 0));
        const xp = Math.max(0, num(rw.xp, 0));
        if (!res.already) {
          sfx('gem');
          toast('Первая неделя: +' + gems + ' алмазов' + (xp > 0 ? ' и +' + xp + ' опыта' : '') + '!',
            'gem', '#i-gem');
        }
        afterClaim();
      };
      if (isThenable(r)) {
        r.then(finish, function () { toast('Не сейчас', 'bad', '#i-x'); afterClaim(); });
      } else {
        finish(r);
      }
      return;
    }
    if (action === 'order-pick') {
      const id = target.getAttribute('data-id');
      const r = pickOrder(id);
      if (!r || !r.ok) {
        toast((r && r.error) || 'Не получилось выбрать приказ', 'bad', '#i-x');
        return;
      }
      sfx('click');
      const title = (r.def && r.def.title) || (r.already ? '' : '');
      toast('Приказ выбран' + (title ? ': ' + title : ''), 'good', '#i-star');
      afterClaim();
      return;
    }
    if (action === 'order-claim') {
      const r = claimOrder();
      if (isThenable(r)) {
        r.then(function (res) {
          if (!res || !res.ok) {
            toast(actionErrorText(res, (res && res.error) || 'Не сейчас'), 'bad', '#i-x');
          } else {
            sfx('gem');
            toast('Приказ выполнен: +' + num(res.reward, 0) + ' алмазов!', 'gem', '#i-gem');
          }
          afterClaim();
        }, function () {
          toast('Не сейчас', 'bad', '#i-x');
          afterClaim();
        });
        return;
      }
      if (!r || !r.ok) {
        toast((r && r.error) || 'Не сейчас', 'bad', '#i-x');
        return;
      }
      sfx('gem');
      toast('Приказ выполнен: +' + num(r.reward, 0) + ' алмазов!', 'gem', '#i-gem');
      afterClaim();
      return;
    }
    if (action === 'claim-task') {
      const id = target.getAttribute('data-id');
      const weekly = target.getAttribute('data-weekly') === '1';
      const r = claimTask(id, weekly);
      if (isThenable(r)) {
        r.then(function (res) {
          if (!res || !res.ok) {
            toast(actionErrorText(res, (res && res.error) || 'Не сейчас'), 'bad', '#i-x');
          } else {
            sfx('gem');
            toast('+' + num(res.reward, 0) + ' алмазов!', 'gem', '#i-gem');
          }
          afterClaim();
        }, function () {
          toast('Не сейчас', 'bad', '#i-x');
          afterClaim();
        });
        return;
      }
      if (!r || !r.ok) {
        toast((r && r.error) || 'Не сейчас', 'bad', '#i-x');
        return;
      }
      sfx('gem');
      toast('+' + num(r.reward, 0) + ' алмазов!', 'gem', '#i-gem');
      afterClaim();
      return;
    }
    if (action === 'claim-ach') {
      const id = target.getAttribute('data-id');
      const got = claimAch(id);
      if (isThenable(got)) {
        got.then(function (res) {
          if (res && res._fallback) {
            res = (typeof res.result === 'number') ? res.result : res;
          }
          if (res && res.ok === false) {
            toast(actionErrorText(res, 'Не удалось получить достижение'), 'bad', '#i-x');
            afterClaim();
            return;
          }
          let count = 0;
          let reward = 0;
          let xp = 10;
          if (typeof res === 'number') {
            count = res;
          } else if (res && typeof res === 'object') {
            count = num(res.got != null ? res.got : (res.already ? 0 : 1), 0);
            if (res.reward && typeof res.reward === 'object') {
              reward = num(res.reward.gems, 0);
              if (res.reward.xp != null) xp = num(res.reward.xp, 10);
            } else {
              reward = num(res.gems, 0);
              if (res.xp != null) xp = num(res.xp, 10);
            }
          }
          if (count <= 0) { afterClaim(); return; }
          if (!reward) {
            try {
              const A = Sky.Achievements;
              const a = A && Array.isArray(A.list) ? A.list.find(function (x) { return x.id === id; }) : null;
              if (a) reward = num(a.reward, 0);
            } catch (e) { reward = 0; }
          }
          sfx('gem');
          toast('+' + reward + ' алмазов!' + (xp ? ' +' + xp + ' опыта' : ''), 'gem', '#i-gem');
          afterClaim();
        }, function () {
          toast('Не удалось получить достижение', 'bad', '#i-x');
          afterClaim();
        });
        return;
      }
      if (got && typeof got === 'object') {
        if (got.ok === false) {
          toast(actionErrorText(got, 'Не удалось получить достижение'), 'bad', '#i-x');
          afterClaim();
          return;
        }
        const count = num(got.got != null ? got.got : (got.already ? 0 : 1), 0);
        if (count <= 0) return;
        let reward = num(got.gems, 0);
        if (!reward) {
          try {
            const A = Sky.Achievements;
            const a = A && Array.isArray(A.list) ? A.list.find(function (x) { return x.id === id; }) : null;
            if (a) reward = num(a.reward, 0);
          } catch (e) { reward = 0; }
        }
        sfx('gem');
        toast('+' + reward + ' алмазов!' + (num(got.xp, 10) ? ' +' + num(got.xp, 10) + ' опыта' : ''), 'gem', '#i-gem');
        afterClaim();
        return;
      }
      if (got === 0) return;
      sfx('gem');
      let reward = 0;
      try {
        const A = Sky.Achievements;
        const a = A && Array.isArray(A.list) ? A.list.find(function (x) { return x.id === id; }) : null;
        if (a) reward = num(a.reward, 0);
      } catch (e) { reward = 0; }
      toast('+' + reward + ' алмазов! +10 опыта', 'gem', '#i-gem');
      afterClaim();
      return;
    }
    if (action === 'lb-refresh') {
      sfx('click');
      loadLeaderboard();
      return;
    }
    if (action === 'lb-scope') {
      setLeaderboardFilter({ scope: target.getAttribute('data-scope') || 'all' });
      return;
    }
    if (action === 'lb-claim-week') {
      sfx('click');
      claimWeeklyReward();
      return;
    }
    if (action === 'season-select') {
      selectSeasonTitle(target.getAttribute('data-id') || '', target.getAttribute('data-kind') || '');
      return;
    }
    if (action === 'event-open') {
      sfx('click');
      closeHub();
      if (typeof UI.openEvent === 'function') {
        try { UI.openEvent('doors', { from: 'hub' }); return; } catch (e) { /* ниже */ }
      }
      toast('Событие загружается…', 'bad', '#i-gift');
      return;
    }
    if (action === 'ach-filter') {
      const f = target.getAttribute('data-filter') || 'all';
      if (f === activeFilter) return;
      sfx('click');
      activeFilter = f;
      refreshBody({ resetScroll: false, preserveFocus: true, animate: true });
      return;
    }
    if (action === 'tut-toggle') {
      sfx('click');
      tutorialOpen = !tutorialOpen;
      refreshBody({ animate: true });
      return;
    }
    if (action === 'arena') { sfx('click'); goArena(); return; }
    if (action === 'battle-journal') { sfx('click'); goBattleJournal(); return; }
    if (action === 'map') { sfx('click'); goMap(); return; }
    if (action === 'go-boss') {
      sfx('click');
      goBoss(target.getAttribute('data-level'));
      return;
    }
    if (action === 'go-citadel') { sfx('click'); goCitadel(); return; }
    if (action === 'defense-journal') { sfx('click'); goDefenseJournal(); return; }
  }

  /* ================================================================
     Публичный API
     ================================================================ */
  function openProgress(view, opts) {
    const g = game();
    if (!g || !UI.modal) return false;
    opts = opts || {};
    const next = normalizeView(view);
    if (modalEl && modalEl.isConnected && bodyEl) {
      activeView = next;
      focusedSection = opts.section || null;
      refreshBody({ resetScroll: true, focusTab: true, section: focusedSection, animate: true });
      return true;
    }
    if (Sky.State && typeof Sky.State.dailyRefresh === 'function') {
      try { Sky.State.dailyRefresh(); } catch (e) { /* ignore */ }
    }
    try {
      if (Sky.Economy && typeof Sky.Economy.init === 'function') Sky.Economy.init();
    } catch (e) { /* economy необязательна */ }
    try {
      if (Sky.Snowball && typeof Sky.Snowball.refresh === 'function') Sky.Snowball.refresh();
    } catch (e) { /* снежки необязательны */ }
    activeView = next;
    focusedSection = opts.section || (String(view) === 'council' ? 'council' : null);
    sfx('open');
    const initialHTML = renderBodyHTML(true);
    const panel = UI.modal({
      title: 'Прогресс',
      bodyHTML: initialHTML,
      /* Крестик и Escape уже закрывают окно — лишняя нижняя «Понятно» не нужна. */
      actions: [],
      dismissible: true
    });
    if (!panel) return false;
    modalEl = panel;
    try { panel.classList.add('progress-modal'); } catch (e) { /* ignore */ }
    try { panel.setAttribute('aria-label', 'Прогресс'); } catch (e) { /* ignore */ }
    bodyEl = panel.querySelector('.modal-body');
    lastBodyHTML = initialHTML;
    if (bodyEl) {
      bodyEl.addEventListener('click', onBodyClick);
      bodyEl.addEventListener('change', onBodyChange);
      bodyEl.addEventListener('keydown', onBodyKeydown);
      if (focusedSection) applySectionFocus();
    }
    bindBus();
    focusActiveTab();
    return true;
  }

  UI.openProgress = openProgress;
  UI._progressIsOpen = function () { return !!(modalEl && modalEl.isConnected); };
  UI._progressRefresh = scheduleRefresh;
  UI._progressBadges = computeBadges;
  UI._progressSummary = progressSummary;

  Sky.ProgressUI = {
    open: openProgress,
    badges: computeBadges,
    summary: progressSummary,
    views: TABS.map(function (t) { return t.id; }),
    normalizeView: normalizeView,
    refresh: scheduleRefresh
  };

  if (Sky.Bus && typeof Sky.Bus.on === 'function') {
    Sky.Bus.on('game:reset', function () {
      activeFilter = 'all';
      tutorialOpen = false;
      activeView = 'now';
      modalEl = null;
      bodyEl = null;
      lastBodyHTML = '';
      refreshQueued = false;
    });
  }
})();
