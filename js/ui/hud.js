/* SkyNew — верхняя панель ресурсов (HUD) */
(function () {
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  const ICON = UI._icon || function () { return ''; };
  const fmt = function (n) {
    return Sky.State && Sky.State.formatNumber ? Sky.State.formatNumber(n) : String(Math.floor(n || 0));
  };

  const RES = {
    gold: { name: 'Золото', icon: '#i-gold' },
    elixir: { name: 'Эфир', icon: '#i-elixir' },
    dark: { name: 'Мрак', icon: '#i-dark' }
  };

  function fmtCompact(n) {
    n = Math.floor(n || 0);
    if (n < 1000) return String(n);
    if (n < 1e6) {
      if (n >= 999500) return '1М';
      const v = n / 1000;
      return (v < 10 ? v.toFixed(1).replace(/\.0$/, '') : String(Math.round(v))) + 'К';
    }
    if (n < 1e9) {
      const v = n / 1e6;
      return (v < 10 ? v.toFixed(1).replace(/\.0$/, '') : String(Math.round(v))) + 'М';
    }
    const v = n / 1e9;
    return (v < 10 ? v.toFixed(1).replace(/\.0$/, '') : String(Math.round(v))) + 'Б';
  }
  function fmtFull(n) {
    try { return Math.floor(n || 0).toLocaleString('ru-RU'); }
    catch (e) { return String(Math.floor(n || 0)); }
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }

  let root = null;
  let refs = {};
  let inited = false;
  let buildersPanel = null;
  let buildersTimer = null;
  let darkShown = null;

  /* Реальная нижняя кромка HUD в пикселях (уже с safe-area внутри rect).
     Пишем в CSS-переменную --hud-b, от которой стартуют магазин, армия,
     профиль и другие панели — без пустой полосы, когда бар мрака скрыт. */
  function syncHudBottom() {
    const el = document.getElementById ? document.getElementById('hud') : null;
    if (!el || typeof el.getBoundingClientRect !== 'function') return 0;
    let r = null;
    try { r = el.getBoundingClientRect(); } catch (e) { r = null; }
    if (!r || !(r.height > 0) || !(r.bottom > 0)) return 0;
    const bottom = Math.max(40, Math.round(r.bottom));
    try {
      const de = document.documentElement;
      if (de && de.style && typeof de.style.setProperty === 'function') {
        de.style.setProperty('--hud-b', bottom + 'px');
      }
    } catch (e) { /* ignore */ }
    return bottom;
  }
  UI.syncHudBottom = syncHudBottom;

  function bindHudMetrics() {
    if (window && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', syncHudBottom);
      window.addEventListener('orientationchange', function () {
        syncHudBottom();
        setTimeout(syncHudBottom, 200);
      });
    }
  }

  UI._style('hud', [
    /* Стили верхней панели ресурсов живут в css/style.css.
       Здесь остаются только модальные окна, которые открывает HUD. */
    '.bar.elixir > i{background:linear-gradient(90deg,#9FE6FF,#3FB8FF);}',
    '.bar.dark > i{background:linear-gradient(90deg,#b79cff,#7a52c7);}',
    '.res-big{text-align:center;font-size:36px;line-height:1.05;margin:4px 0 10px;font-variant-numeric:tabular-nums;}',
    '.res-big span{font-size:18px;color:var(--dim);font-weight:800;}',
    '.res-big.gold{color:#ffe9a8;}',
    '.res-big.elixir{color:#9FE6FF;}',
    '.res-big.dark{color:#cbb6ff;}',
    '.res-big.full{color:#ffb3a8;}',
    '.res-modal-bar{height:16px;margin:6px 0 2px;}',
    '.res-modal-bar.full > i{background:linear-gradient(90deg,#ffd257,#e5533d);}',
    '.res-free{text-align:center;font-size:14px;color:var(--dim);margin:8px 0 4px;}',
    '.res-free.full{color:#ffb3a8;font-weight:800;}',
    '.res-sec{font-size:13px;color:var(--dim);font-weight:800;letter-spacing:.3px;margin:14px 0 6px;}',
    '.res-cap{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:2px 10px;',
    '  background:rgba(0,0,0,.2);border-radius:12px;padding:8px 10px;margin-bottom:6px;',
    '  font-size:13px;font-weight:700;color:var(--dim);}',
    '.res-cap span{white-space:nowrap;}',
    '.res-cap b{font-size:15px;color:var(--text);font-variant-numeric:tabular-nums;margin-left:2px;}',
    '.res-src{display:flex;align-items:center;gap:9px;background:rgba(0,0,0,.2);border-radius:12px;',
    '  padding:8px 10px;margin-bottom:6px;}',
    '.res-src svg{width:24px;height:24px;flex:none;}',
    '.src-txt{flex:1;min-width:0;}',
    '.res-src .nm{font-size:15px;line-height:1.1;}',
    '.res-src .sub{font-size:12px;color:var(--dim);margin-top:2px;}',
    '.res-src .amt{font-size:14px;font-weight:800;white-space:nowrap;color:var(--text);}',
    '.res-src.gold .amt{color:#ffe9a8;}',
    '.res-src.elixir .amt{color:#9FE6FF;}',
    '.res-src.dark .amt{color:#cbb6ff;}',
    '.res-hint{display:flex;align-items:center;gap:9px;background:rgba(0,0,0,.2);border-radius:14px;',
    '  padding:9px 10px;margin:12px 0 2px;font-size:14px;line-height:1.25;color:#c9d6ee;text-align:left;}',
    '.res-hint svg{width:28px;height:28px;flex:none;}',
    '.res-empty{text-align:center;color:var(--dim);font-size:14px;padding:8px 0;}',
    '.builders-top{text-align:center;font-size:15px;color:var(--dim);margin:0 0 10px;}',
    '.builders-top b{color:var(--text);font-size:18px;}',
    '.builders-free{text-align:center;color:#b8f7c4;font-size:16px;padding:18px 8px 12px;}',
    '.builder-job{display:flex;gap:10px;padding:8px;border-radius:14px;background:rgba(0,0,0,.2);margin-bottom:8px;}',
    '.job-art{width:52px;height:52px;flex:none;border-radius:12px;background:rgba(0,0,0,.22);display:block;}',
    '.job-main{flex:1;min-width:0;}',
    '.job-title{font-size:15px;line-height:1.1;}',
    '.job-sub{font-size:13px;color:var(--dim);margin-top:2px;}',
    '.job-bar{height:10px;margin:5px 0;}',
    '.job-bottom{display:flex;align-items:center;gap:6px;}',
    '.job-left{font-size:13px;color:var(--dim);white-space:nowrap;font-variant-numeric:tabular-nums;}',
    '.job-boost{margin-left:auto;min-height:44px;padding:0 9px;font-size:13px;border-radius:12px;white-space:nowrap;}',
    '.job-boost svg{width:19px;height:19px;}',
    '.job-boost.poor{filter:grayscale(.55) brightness(.9);opacity:.85;}',
    '.sky-gem-big{display:flex;align-items:center;justify-content:center;gap:12px;font-size:38px;margin:6px 0 14px;}',
    '.sky-gem-big svg{width:52px;height:52px;}'
  ].join('\n'));

  function resBarHTML(cur) {
    const d = RES[cur];
    return '<button type="button" class="hud-bar hud-res ' + cur + ' sky-pill-btn" data-pill="' + cur + '">' +
      '<span class="hbar-ic" aria-hidden="true">' + ICON(d.icon) + '</span>' +
      '<span class="hbar-txt">' +
        '<span class="hbar-val" data-val="' + cur + '">0</span>' +
      '</span>' +
      '<span class="hbar-bar" aria-hidden="true"><i data-bar="' + cur + '"></i></span>' +
      '</button>';
  }

  function leftHTML() {
    return [
      '<div class="hud-col hud-left">',
      '  <div class="hud-res-col">',
      '    ' + resBarHTML('gold'),
      '    ' + resBarHTML('elixir'),
      '    ' + resBarHTML('dark'),
      '  </div>',
      '  <div class="hud-bonus-col">',
      '    <button type="button" class="hud-bar hud-gem sky-pill-btn" data-pill="gems" title="Алмазы" aria-label="Алмазы">',
      '      <span class="hbar-ic" aria-hidden="true">' + ICON('gem') + '</span>',
      '      <span class="hbar-txt"><span class="hbar-val" data-val="gems">0</span></span>',
      '      <span class="hbar-bar" aria-hidden="true"><i data-bar="gems"></i></span>',
      '    </button>',
      '    <button type="button" class="hud-bar hud-builder sky-pill-btn" data-pill="builders" title="Свободные бригады" aria-label="Свободные бригады">',
      '      <span class="hbar-ic" aria-hidden="true">' + ICON('hammer') + '</span>',
      '      <span class="hbar-txt"><span class="hbar-val" data-val="free">0</span><span class="hbar-cap" data-val="builders">/0</span></span>',
      '      <span class="hbar-bar" aria-hidden="true"><i data-bar="builders"></i></span>',
      '    </button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function medalHTML() {
    return [
      '<button type="button" class="hud-medal sky-pill-btn" data-level-btn title="Уровень" aria-label="Уровень">',
      '  <span class="lvl-top">Ур. <b data-level>1</b></span>',
      '</button>'
    ].join('');
  }

  function rightHTML() {
    return [
      '<div class="hud-col hud-right">',
      '  <div class="hud-right-card">',
      '    <div class="hud-r-top">',
      '      ' + medalHTML(),
      '      <button type="button" class="hud-r-cup sky-pill-btn" data-pill="trophies" title="Кубки" aria-label="Кубки">' +
        ICON('cup') + '<span class="val" data-val="trophies">0</span></button>',
      '    </div>',
      '    <button type="button" class="hud-r-rewards sky-pill-btn" data-hud-rewards title="Награды" aria-label="Награды">' +
        ICON('gift') + '<span class="hud-r-lbl">Награды</span>' +
        '<em class="hud-r-badge" data-reward-badge hidden>0</em></button>',
      '    <button type="button" class="hud-r-season sky-pill-btn" data-hud-season title="Сезон" aria-label="Сезон">' +
        ICON('tree') + '<span class="hud-r-lbl">Сезон</span>' +
        '<em class="hud-r-badge" data-season-badge hidden>0</em></button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function openProgressHub(view) {
    if (typeof UI.openProgress === 'function') {
      try { UI.openProgress(view || 'now'); return true; } catch (e) { /* ниже */ }
    }
    if (Sky.Quests && typeof Sky.Quests.open === 'function') {
      try {
        if (view === 'battles' && Sky.Pvp && typeof Sky.Pvp.openRecon === 'function') {
          Sky.Pvp.openRecon();
          return true;
        }
        const r = Sky.Quests.open(view === 'battles' ? 'quests' : (view || 'quests'));
        if (r) return r;
      } catch (e) { /* ниже */ }
    }
    if (UI.toast) UI.toast('Прогресс загружается…', 'bad', '#i-compass');
    return false;
  }

  function badgesInfo() {
    try {
      if (Sky.Progress && typeof Sky.Progress.badges === 'function') {
        const pb = Sky.Progress.badges();
        if (pb && typeof pb === 'object') {
          const n = function (v) {
            const x = Number(v);
            return isFinite(x) && x > 0 ? Math.floor(x) : 0;
          };
          const orderReady = pb.orderReady ? 1 : 0;
          let council = pb.councilCount != null ? n(pb.councilCount) : n(pb.council);
          if (pb.councilCount != null) council = Math.max(0, council - orderReady);
          const achievements = pb.achCount != null ? n(pb.achCount) : n(pb.achievements);
          const orderUnpicked = !!pb.orderUnpicked;
          const total = pb.rewardsTotal != null ? n(pb.rewardsTotal)
            : (pb.total != null ? n(pb.total) : council + achievements + orderReady);
          if (pb.rewardsTotal != null || pb.councilCount != null || pb.achCount != null ||
              pb.orderUnpicked != null) {
            return {
              council: council,
              achievements: achievements,
              orderReady: orderReady,
              orderUnpicked: orderUnpicked,
              total: total
            };
          }
        }
      }
    } catch (e) { /* ниже — общий helper хаба / локальный fallback */ }
    if (typeof UI._progressBadges === 'function') {
      try {
        const b = UI._progressBadges();
        if (b) return b;
      } catch (e) { /* ниже */ }
    }
    const S = Sky.State;
    let council = 0;
    try {
      if (S && typeof S.dailyClaimableCount === 'function') {
        council = Math.max(0, parseInt(S.dailyClaimableCount(), 10) || 0);
      }
    } catch (e) { council = 0; }
    let achievements = 0;
    try {
      if (Sky.Achievements && typeof Sky.Achievements.claimableCount === 'function') {
        achievements = Math.max(0, parseInt(Sky.Achievements.claimableCount(), 10) || 0);
      }
    } catch (e) { achievements = 0; }
    let orderReady = 0;
    let orderUnpicked = false;
    try {
      if (S && typeof S.dailyOrder === 'function') {
        const o = S.dailyOrder();
        if (o && o.picked) orderReady = (o.ready && !o.claimed) ? 1 : 0;
        else orderUnpicked = true;
      }
    } catch (e) { /* тихо */ }
    return {
      council: council,
      achievements: achievements,
      orderReady: orderReady,
      orderUnpicked: orderUnpicked,
      total: council + achievements + orderReady
    };
  }

  function seasonStatus() {
    const out = {
      hasEvent: false,
      enabled: false,
      phase: 'disabled',
      ready: 0
    };
    try {
      if (Sky.Events && typeof Sky.Events.readySummary === 'function') {
        const es = Sky.Events.readySummary();
        if (es && typeof es === 'object') {
          out.hasEvent = true;
          out.enabled = !!es.enabled;
          out.phase = es.phase || 'disabled';
          out.ready = Math.max(0, Math.floor(Number(es.ready) || 0));
        }
      }
    } catch (e) { /* тихо */ }
    return out;
  }

  function nextRewardLabel(level, max, need, into) {
    let text = '';
    if (!max && Sky.Rewards && typeof Sky.Rewards.nextLevelReward === 'function') {
      try {
        const nr = Sky.Rewards.nextLevelReward(level);
        if (nr && nr.level) text = 'Ур. ' + nr.level + ' · +' + nr.gems + ' алмазов';
      } catch (e) { text = ''; }
    }
    if (!text) {
      text = max ? 'Максимальный уровень'
        : 'Ур. ' + (level + 1) + ' · ещё ' + fmtFull(Math.max(0, need - into)) + ' опыта';
    }
    return text;
  }

  function summaryInfo() {
    try {
      if (Sky.Progress && typeof Sky.Progress.summary === 'function') {
        const p = Sky.Progress.summary();
        const lv = p && p.level && typeof p.level === 'object' ? p.level : null;
        if (lv) {
          const level = Math.max(1, Math.floor(Number(lv.level) || 1));
          const xp = Math.max(0, Math.floor(Number(lv.xp) || 0));
          const into = Math.max(0, Math.floor(Number(lv.into) || 0));
          const need = Math.max(1, Math.floor(Number(lv.need) || 1));
          const max = !!lv.max;
          const pct = Math.max(0, Math.min(100, Math.round(Number(lv.pct) || 0)));
          const nr = lv.nextReward;
          let nextText = '';
          if (typeof nr === 'string') nextText = nr;
          else if (nr && typeof nr === 'object' && nr.level) {
            nextText = 'Ур. ' + nr.level + (nr.gems ? ' · +' + nr.gems + ' алмазов' : '');
          } else if (typeof nr === 'number' && nr > 0) nextText = '+' + nr + ' алмазов';
          if (!nextText) nextText = nextRewardLabel(level, max, need, into);
          return {
            level: level, xp: xp, into: into, need: need,
            pct: pct, max: max, nextRewardText: nextText
          };
        }
      }
    } catch (e) { /* ниже — общий helper хаба / локальный fallback */ }
    if (typeof UI._progressSummary === 'function') {
      try {
        const s = UI._progressSummary();
        if (s) return s;
      } catch (e) { /* ниже */ }
    }
    const S = Sky.State;
    const xi = (S && S.xpInfo) ? S.xpInfo() : { level: 1, xp: 0, into: 0, need: 100, pct: 0, max: false };
    return {
      level: xi.level, xp: xi.xp, into: xi.into, need: xi.need,
      pct: xi.pct, max: xi.max,
      nextRewardText: nextRewardLabel(xi.level, xi.max, xi.need, xi.into)
    };
  }

  function build() {
    root = document.getElementById('hud');
    if (!root) return;
    ['1', '2', '3', '4', '5'].forEach(function (n) { root.classList.remove('hud-v' + n); });
    root.removeAttribute('data-hud-variant');
    root.innerHTML = leftHTML() + rightHTML();

    refs = {};
    refs.caps = {};
    refs.bars = { builders: root.querySelector('[data-bar="builders"]') };
    refs.resPills = {};
    root.querySelectorAll('[data-val]').forEach(function (n) {
      refs[n.getAttribute('data-val')] = n;
    });
    refs.darkPill = root.querySelector('[data-pill="dark"]');
    refs.gemsPill = root.querySelector('[data-pill="gems"]');
    refs.trophyPill = root.querySelector('[data-pill="trophies"]');
    refs.builderPill = root.querySelector('[data-pill="builders"]');
    refs.levelBtn = root.querySelector('[data-level-btn]');
    refs.levelText = root.querySelector('[data-level]');
    refs.rewardsBtn = root.querySelector('[data-hud-rewards]');
    refs.rewardBadge = root.querySelector('[data-reward-badge]');
    refs.seasonBtn = root.querySelector('[data-hud-season]');
    refs.seasonBadge = root.querySelector('[data-season-badge]');

    const uiRoot = document.getElementById('ui');
    if (uiRoot) uiRoot.classList.add('hud-d-active');

    ['gold', 'elixir', 'dark'].forEach(function (cur) {
      const pill = root.querySelector('[data-pill="' + cur + '"]');
      refs.resPills[cur] = pill;
      refs.caps[cur] = root.querySelector('[data-cap="' + cur + '"]');
      refs.bars[cur] = root.querySelector('[data-bar="' + cur + '"]');
      if (pill) pill.addEventListener('click', function () { openResource(cur); });
    });

    if (refs.levelBtn) refs.levelBtn.addEventListener('click', function () { openProgressHub('now'); });

    const gems = root.querySelector('[data-pill="gems"]');
    if (gems) gems.addEventListener('click', function () {
      if (typeof UI.openGems === 'function') UI.openGems();
      else openGems();
    });
    if (refs.trophyPill) refs.trophyPill.addEventListener('click', function () { openProgressHub('battles'); });
    refs.rewardsTarget = 'rewards';
    if (refs.rewardsBtn) refs.rewardsBtn.addEventListener('click', function () {
      /* Кнопка «Награды» ведёт туда, где есть что забрать: дела Совета/приказ —
         в «Задания», достижения — в «Награды». Сезон открывается ёлочкой. */
      if (refs.rewardsTarget === 'quests') openProgressHub('quests');
      else openProgressHub('rewards');
    });
    if (refs.seasonBtn) refs.seasonBtn.addEventListener('click', function () {
      if (typeof UI.openEvent === 'function') {
        try { UI.openEvent('doors', { from: 'hud-tree' }); return; } catch (e) { /* ниже */ }
      }
      if (UI.toast) UI.toast('Сезон сейчас недоступен', 'bad', '#i-tree');
    });
    const builders = root.querySelector('[data-pill="builders"]');
    if (builders) builders.addEventListener('click', openBuilders);
  }

  function setText(key, value) {
    if (refs[key]) refs[key].textContent = value;
  }

  function refresh() {
    const g = Sky.State && Sky.State.game;
    if (!g || !root) return;
    const r = g.resources || {};
    const th = Sky.State.thLevel ? Sky.State.thLevel() : 1;
    const S = Sky.State;

    ['gold', 'elixir', 'dark'].forEach(function (cur) {
      const amount = r[cur] || 0;
      let cap = 0;
      try { cap = S.capacity ? S.capacity(cur) : 0; } catch (e) { cap = 0; }
      if (!isFinite(cap) || cap < 0) cap = 0;
      const full = cap > 0 && amount >= cap;
      const pct = cap > 0 ? Math.max(0, Math.min(100, Math.round(amount / cap * 100))) : 0;

      const shown = fmtFull(amount);
      setText(cur, shown);
      if (refs[cur]) refs[cur].classList.toggle('tight', shown.length >= 6);
      if (refs.caps[cur]) refs.caps[cur].textContent = '';
      if (refs.bars[cur]) refs.bars[cur].style.width = pct + '%';

      const pill = refs.resPills[cur];
      if (pill) {
        pill.classList.toggle('full', full);
        pill.style.setProperty('--p', pct + '%');
        pill.title = RES[cur].name + ': ' + fmtFull(amount) + ' из ' + fmtFull(cap) +
          (full ? ' · склад полон' : '');
        pill.setAttribute('aria-label', RES[cur].name + ': ' + fmtFull(amount) + ' из ' + fmtFull(cap) +
          (full ? ', склад полон' : ''));
      }
    });

    setText('gems', fmtCompact(r.gems));
    const trophies = g.trophies || 0;
    setText('trophies', fmtCompact(trophies));

    /* Единый бейдж наград: дела Совета + достижения + готовый приказ.
       Числа берутся из Sky.Progress.badges() (через общий helper хаба),
       без чтения DOM плавающих кнопок. */
    const b = badgesInfo();
    const total = Math.max(0, parseInt(b.total, 10) || 0);
    const orderUnpicked = !!b.orderUnpicked;
    if (refs.rewardsBtn) {
      const has = total > 0;
      refs.rewardsBtn.classList.toggle('has-reward', has);
      refs.rewardsBtn.classList.toggle('remind', orderUnpicked && !has);
      if (refs.rewardBadge) {
        refs.rewardBadge.hidden = !(has || orderUnpicked);
        refs.rewardBadge.textContent = has ? (total > 99 ? '99+' : String(total)) : (orderUnpicked ? '!' : '0');
      }
      const councilN = Math.max(0, parseInt(b.council, 10) || 0);
      const achN = Math.max(0, parseInt(b.achievements, 10) || 0);
      const orderN = Math.max(0, parseInt(b.orderReady, 10) || 0);
      const parts = ['дела Совета: ' + councilN, 'достижения: ' + achN];
      if (orderN > 0) parts.push('приказ дня готов');
      else if (orderUnpicked) parts.push('приказ дня не выбран');
      /* Сезон и событие живут в отдельном окне ёлочки; «Награды» ведут
         только к делам Совета/приказу и достижениям. */
      let target = 'rewards';
      if (councilN > 0 || orderN > 0) target = 'quests';
      else if (orderUnpicked && achN <= 0) target = 'quests';
      refs.rewardsTarget = target;
      const dest = target === 'quests' ? 'Открыть раздел «Задания»' : 'Открыть вкладку «Награды»';
      const title = (has
        ? ('Награды: доступно ' + total + ' (' + parts.join(', ') + ')')
        : (orderUnpicked ? 'Награды: выбери приказ дня (' + parts.join(', ') + ')' : 'Награды: всё получено')) +
        '. ' + dest;
      refs.rewardsBtn.title = title;
      refs.rewardsBtn.setAttribute('aria-label', title);
      refs.rewardsBtn.setAttribute('aria-haspopup', 'dialog');
    }

    /* Отдельная кнопка ёлочки: сезон, зимнее событие и сезонная косметика. */
    const season = seasonStatus();
    if (refs.seasonBtn) {
      const ready = season.ready;
      const has = ready > 0;
      refs.seasonBtn.classList.toggle('has-reward', has);
      if (refs.seasonBadge) {
        refs.seasonBadge.hidden = !has;
        refs.seasonBadge.textContent = has ? (ready > 99 ? '99+' : String(ready)) : '0';
      }
      let status = '';
      if (season.hasEvent && season.enabled) {
        if (season.phase === 'upcoming') status = ' · скоро';
        else if (season.phase === 'active') status = ' · идёт';
        else if (season.phase === 'catchup') status = ' · догон';
        else if (season.phase === 'ended') status = ' · завершено';
      }
      const title = 'Сезон' + status +
        (has ? ' · доступно наград: ' + ready : '') + '. Открыть окно сезона';
      refs.seasonBtn.title = title;
      refs.seasonBtn.setAttribute('aria-label', title);
      refs.seasonBtn.setAttribute('aria-haspopup', 'dialog');
    }

    /* Медальон уровня: кольцо опыта и aria с опытом и следующей наградой. */
    const sm = summaryInfo();
    if (refs.levelText) refs.levelText.textContent = String(sm.level);
    if (refs.levelBtn) {
      refs.levelBtn.style.setProperty('--xp', Math.max(0, Math.min(100, sm.pct || 0)) + '%');
      const xpText = sm.max
        ? (fmtFull(sm.xp) + ' опыта, максимальный уровень')
        : (fmtFull(sm.xp) + ' опыта, ' + fmtFull(sm.into) + ' из ' + fmtFull(sm.need) + ' до уровня ' + (sm.level + 1));
      const label = 'Уровень ' + sm.level + ', опыт ' + xpText +
        '. Следующая награда: ' + sm.nextRewardText + '. Открыть раздел «Сейчас»';
      refs.levelBtn.title = label;
      refs.levelBtn.setAttribute('aria-label', label);
    }

    if (refs.gemsPill) {
      refs.gemsPill.title = 'Алмазы: ' + fmtFull(r.gems || 0) + ' · магазин';
      refs.gemsPill.setAttribute('aria-label', 'Алмазы: ' + fmtFull(r.gems || 0) + '. Открыть магазин');
    }

    /* Чип кубков: число + цвет лиги. */
    let leagueColor = '#7bd389';
    let leagueName = '';
    try {
      if (Sky.Leagues && typeof Sky.Leagues.progress === 'function') {
        const prog = Sky.Leagues.progress(trophies);
        if (prog && prog.league) {
          leagueColor = prog.league.color || leagueColor;
          leagueName = prog.league.name || '';
        }
      } else if (Sky.Rewards && typeof Sky.Rewards.leagueForTrophies === 'function') {
        const lg = Sky.Rewards.leagueForTrophies(trophies);
        if (lg) { leagueColor = lg.color || leagueColor; leagueName = lg.name || ''; }
      }
    } catch (e) { /* дефолтный цвет */ }
    if (refs.trophyPill) {
      refs.trophyPill.style.setProperty('--lg', leagueColor);
      const tTitle = 'Кубки: ' + fmtFull(trophies) + (leagueName ? ' · ' + leagueName : '') + '. Открыть раздел «Бои»';
      refs.trophyPill.title = tTitle;
      refs.trophyPill.setAttribute('aria-label', tTitle);
    }

    if (refs.darkPill) refs.darkPill.style.display = th >= 7 ? '' : 'none';
    const showDark = th >= 7;
    if (darkShown !== showDark) {
      darkShown = showDark;
      /* Видимость бара мрака меняет высоту HUD — обновляем --hud-b. */
      syncHudBottom();
    }

    const totalBuilders = g.builders || 0;
    let free = totalBuilders;
    if (Sky.State && typeof Sky.State.freeBuilders === 'function') {
      const v = Sky.State.freeBuilders();
      if (typeof v === 'number' && isFinite(v)) free = Math.max(0, Math.min(totalBuilders, v));
    }
    setText('free', String(free));
    setText('builders', '/' + totalBuilders);
    if (refs.bars.builders) {
      refs.bars.builders.style.width = (totalBuilders > 0 ? Math.round(free / totalBuilders * 100) : 0) + '%';
    }
    if (refs.builderPill) {
      refs.builderPill.classList.toggle('none', free <= 0);
      refs.builderPill.title = 'Свободно ' + free + ' из ' + totalBuilders;
      refs.builderPill.setAttribute('aria-label', 'Свободно бригад: ' + free + ' из ' + totalBuilders);
    }
  }

  function openMarket() {
    const sc = Sky.Scenes && Sky.Scenes.current;
    if (sc && typeof sc.openShop === 'function') {
      try { sc.openShop(); return; } catch (e) { /* подсказка ниже */ }
    }
    const dock = document.getElementById('dock');
    if (dock) {
      const btn = Array.prototype.find.call(dock.querySelectorAll('.dock-btn'), function (b) {
        return /Строить|Магазин/.test(b.innerText);
      });
      if (btn) { btn.click(); return; }
    }
    if (UI.modal) {
      UI.modal({
        title: 'Магазин',
        icon: '#i-hammer',
        text: 'Магазин доступен в деревне — кнопка «Строить».',
        actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }]
      });
    }
  }

  function resourceSources(cur) {
    const S = Sky.State;
    const g = S && S.game;
    const out = { collectors: [], storages: [], thMax: 0 };
    if (!g) return out;

    const thDef = S.townHallDef ? S.townHallDef() : null;
    if (thDef && thDef.storageCap) out.thMax = thDef.storageCap[cur] || 0;

    for (const b of g.buildings) {
      if (!b || b.level <= 0) continue;
      const d = S.def(b.type);
      if (!d) continue;
      if (S.resourceOf && S.resourceOf(b.type) !== cur) continue;

      if (d.category === 'storage') {
        const eff = S.storageEffective ? S.storageEffective(b) : 0;
        out.storages.push({ name: d.name, level: b.level, cap: eff });
      }
      const info = S.collectorInfo ? S.collectorInfo(b) : null;
      if (info && info.currency === cur && info.perHour > 0) {
        out.collectors.push({
          name: d.name,
          perHour: info.perHour,
          pending: info.amount || 0
        });
      }
    }
    return out;
  }

  function openResource(cur) {
    if (!UI.modal) return;
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return;

    const R = RES[cur];
    const amount = S.amount ? S.amount(cur) : 0;
    const cap = S.capacity ? S.capacity(cur) : 0;
    const full = cap > 0 && amount >= cap;
    const pct = cap > 0 ? Math.max(0, Math.min(100, Math.round(amount / cap * 100))) : 0;
    const src = resourceSources(cur);

    const row = function (name, sub, amt) {
      return '<div class="res-src ' + cur + '">' + ICON(R.icon) +
        '<div class="src-txt"><div class="nm">' + esc(name) + '</div><div class="sub">' + esc(sub) + '</div></div>' +
        '<div class="amt">' + amt + '</div></div>';
    };

    const parts = [
      '<div class="res-big ' + cur + (full ? ' full' : '') + '">' + fmtFull(amount) +
        ' <span>из ' + fmtFull(cap) + '</span></div>',
      '<div class="bar res-modal-bar ' + cur + (full ? ' full' : '') + '"><i style="width:' + pct + '%"></i></div>',
      '<div class="res-free' + (full ? ' full' : '') + '">' +
        (full ? 'Склад полон' : 'Свободно: ' + fmtFull(Math.max(0, cap - amount))) + '</div>'
    ];

    parts.push('<div class="res-sec">Хранение</div>');
    parts.push('<div class="res-cap"><span>Ёмкость <b>' + fmtFull(cap) + '</b></span></div>');
    if (src.storages.length) {
      src.storages.forEach(function (s) {
        parts.push(row(s.name, 'ур. ' + s.level + ' · вклад в потолок', '+' + fmtFull(s.cap)));
      });
    } else {
      parts.push('<div class="res-empty">Построй склад — без него ресурсы не хранятся</div>');
    }

    if (src.collectors.length) {
      parts.push('<div class="res-sec">Добывают</div>');
      src.collectors.forEach(function (c) {
        parts.push(row(c.name, c.pending > 0 ? 'сейчас +' + fmtCompact(c.pending) : 'пока пусто',
          '+' + fmtCompact(c.perHour) + '/ч'));
      });
    }

    if (!src.collectors.length) {
      parts.push('<div class="res-empty">Пока нет построек, которые добывают этот ресурс</div>');
    }

    parts.push('<div class="res-hint">' + ICON('hammer') +
      '<span>Построй или улучши склад, чтобы хранить больше.</span></div>');

    UI.modal({
      title: R.name,
      icon: R.icon,
      bodyHTML: parts.join(''),
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }]
    });
  }

  function openGems() {
    // если подключён полноценный магазин алмазов (js/ui/gems.js) — открываем его
    if (UI.openGems && UI.openGems !== openGems) {
      try { UI.openGems(); return; } catch (e) { /* показываем заглушку */ }
    }
    if (!UI.modal) return;
    const g = Sky.State && Sky.State.game;
    const gems = (g && g.resources && g.resources.gems) || 0;
    UI.modal({
      title: 'Алмазы',
      icon: '#i-gem',
      bodyHTML: '<div class="sky-gem-big">' + ICON('gem') + '<b>' + fmt(gems) + '</b></div>' +
        '<div class="modal-text" style="margin:0 0 14px">Скоро можно будет купить</div>',
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }]
    });
  }

  function timeLeft(sec) {
    sec = Math.max(0, Math.ceil(sec));
    if (sec < 60) return sec + 'с';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return h + 'ч' + (m > 0 ? ' ' + m + 'м' : '');
    return m + 'м' + (s > 0 ? ' ' + s + 'с' : '');
  }

  function buildersWord(n) {
    n = Math.abs(n) % 100;
    if (n >= 11 && n <= 14) return 'бригад';
    const d = n % 10;
    if (d === 1) return 'бригада';
    if (d >= 2 && d <= 4) return 'бригады';
    return 'бригад';
  }

  function activeBuilds() {
    const g = Sky.State && Sky.State.game;
    if (!g) return [];
    const now = Date.now();
    return g.buildings.filter(function (b) { return b.upEnd && b.upEnd > now; })
      .sort(function (a, b) { return a.upEnd - b.upEnd; });
  }

  function drawJobArt(canvas, type, level) {
    if (!canvas) return;
    if (Sky.Art && typeof Sky.Art.buildingThumb === 'function') {
      try { Sky.Art.buildingThumb(canvas, type, level || 1); return; } catch (e) { /* fallback */ }
    }
    const d = Sky.State.def(type) || {};
    const w = canvas.clientWidth || 52;
    const h = canvas.clientHeight || 52;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = d.color || '#8fb3e0';
    ctx.fillRect(0, 0, w, h);
    const real = canvas.getContext('2d');
    canvas.width = w;
    canvas.height = h;
    real.drawImage(cv, 0, 0);
  }

  function buildersBody() {
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return '';
    const jobs = activeBuilds();
    const total = g.builders || 0;
    const free = S.freeBuilders ? S.freeBuilders() : total;
    const gems = S.amount ? S.amount('gems') : 0;

    const parts = [
      '<div class="builders-top">Свободно <b>' + free + '</b> из <b>' + total + '</b></div>'
    ];

    if (!jobs.length) {
      parts.push('<div class="builders-free">' + (free > 0
        ? 'Свободно ' + free + ' ' + buildersWord(free)
        : 'Все бригады заняты') + '</div>');
      return parts.join('');
    }

    jobs.forEach(function (b) {
      const d = S.def(b.type) || {};
      const left = Math.max(0, (b.upEnd - Date.now()) / 1000);
      const totalTime = b.upTime || (left * 1000) || 1;
      const pct = Math.max(0, Math.min(100, Math.round(100 - (b.upEnd - Date.now()) / totalTime * 100)));
      const cost = Math.max(1, Math.ceil(left / 60));
      const poor = gems < cost;
      const isNew = !b.level || b.level <= 0;
      const target = b.upTo || (b.level || 0) + 1;
      parts.push([
        '<div class="builder-job" data-uid="' + b.uid + '">',
        '  <canvas class="job-art" width="52" height="52"></canvas>',
        '  <div class="job-main">',
        '    <div class="job-title">' + esc(d.name || b.type) + '</div>',
        '    <div class="job-sub">' + (isNew ? 'Строится' : 'Улучшается до ур. ' + target) + '</div>',
        '    <div class="bar slim job-bar"><i style="width:' + pct + '%"></i></div>',
        '    <div class="job-bottom">',
        '      <span class="job-left">' + timeLeft(left) + '</span>',
        '      <button type="button" class="btn btn-green job-boost' + (poor ? ' poor' : '') + '"' +
          ' data-boost="' + b.uid + '" data-poor="' + (poor ? '1' : '0') + '">' +
          ICON('gem') + '<span>Ускорить · <span class="job-cost">' + cost + '</span></span></button>',
        '    </div>',
        '  </div>',
        '</div>'
      ].join(''));
    });
    return parts.join('');
  }

  function bindBuilders() {
    if (!buildersPanel) return;
    buildersPanel.querySelectorAll('.builder-job').forEach(function (row) {
      const uid = Number(row.getAttribute('data-uid'));
      const b = Sky.State.byUid ? Sky.State.byUid(uid) : null;
      drawJobArt(row.querySelector('canvas'), b ? b.type : '', b ? b.level : 1);
    });
    buildersPanel.querySelectorAll('[data-boost]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (btn.getAttribute('data-poor') === '1') {
          UI.toast('Не хватает алмазов', 'bad', '#i-gem');
          return;
        }
        const uid = Number(btn.getAttribute('data-boost'));
        const r = Sky.State.finishNow(uid);
        if (!r || !r.ok) {
          UI.toast('Не хватает алмазов', 'bad', '#i-gem');
          return;
        }
        try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play('upgrade'); } catch (e) { /* mute */ }
        UI.toast('Готово!', 'good', '#i-check');
        if (UI.refresh) UI.refresh();
        refreshBuilders();
      });
    });
    buildersPanel._jobCount = activeBuilds().length;
  }

  function refreshBuilders() {
    if (!buildersPanel || !buildersPanel.isConnected) {
      clearInterval(buildersTimer);
      buildersTimer = null;
      buildersPanel = null;
      return;
    }
    const body = buildersPanel.querySelector('.modal-body');
    if (!body) return;
    body.innerHTML = buildersBody();
    bindBuilders();
  }

  function tickBuilders() {
    if (!buildersPanel || !buildersPanel.isConnected) {
      clearInterval(buildersTimer);
      buildersTimer = null;
      buildersPanel = null;
      return;
    }
    const jobs = activeBuilds();
    if (jobs.length !== buildersPanel._jobCount) {
      refreshBuilders();
      return;
    }
    const gems = Sky.State.amount ? Sky.State.amount('gems') : 0;
    jobs.forEach(function (b) {
      const row = buildersPanel.querySelector('.builder-job[data-uid="' + b.uid + '"]');
      if (!row) return;
      const left = Math.max(0, (b.upEnd - Date.now()) / 1000);
      const total = b.upTime || 1;
      const pct = Math.max(0, Math.min(100, Math.round(100 - (b.upEnd - Date.now()) / total * 100)));
      const leftEl = row.querySelector('.job-left');
      const bar = row.querySelector('.job-bar i');
      if (leftEl) leftEl.textContent = timeLeft(left);
      if (bar) bar.style.width = pct + '%';
      const btn = row.querySelector('.job-boost');
      if (btn) {
        const cost = Math.max(1, Math.ceil(left / 60));
        const poor = gems < cost;
        btn.classList.toggle('poor', poor);
        btn.setAttribute('data-poor', poor ? '1' : '0');
        const costEl = btn.querySelector('.job-cost');
        if (costEl) costEl.textContent = String(cost);
      }
    });
  }

  function openBuilders() {
    if (!UI.modal) return;
    clearInterval(buildersTimer);
    if (buildersPanel && buildersPanel.isConnected) UI.closeModal();
    buildersPanel = UI.modal({
      title: 'Бригады',
      icon: '#i-hammer',
      bodyHTML: buildersBody(),
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }]
    });
    bindBuilders();
    buildersTimer = setInterval(tickBuilders, 1000);
  }

  /* ---------- публичный init ---------- */
  UI.init = function () {
    build();
    if (UI.refresh) UI.refresh();
    syncHudBottom();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(syncHudBottom);
    }
    if (inited) {
      refresh();
      syncHudBottom();
      if (UI._initPanels) UI._initPanels();
      return;
    }
    inited = true;
    bindHudMetrics();

    if (Sky.Bus) {
      Sky.Bus.on('game:changed', function () { refresh(); syncHudBottom(); });
      Sky.Bus.on('event:changed', refresh);
      Sky.Bus.on('tick', refresh);
      Sky.Bus.on('scene:changed', function () {
        syncHudBottom();
        setTimeout(syncHudBottom, 60);
      });
      Sky.Bus.on('level:up', function (e) {
        const n = (e && e.level) || 0;
        if (n > 0) UI.toast('Новый уровень ' + n + '!', 'good', '#i-star');
      });
      Sky.Bus.on('game:changed', function () {
        if (buildersPanel && buildersPanel.isConnected) refreshBuilders();
      });
      Sky.Bus.on('loot:full', function () {
        UI.toast('Склады полны', 'bad', '#i-gold');
      });
      Sky.Bus.on('game:reset', function () {
        build();
        refresh();
        syncHudBottom();
      });
    }

    if (UI._initPanels) UI._initPanels();
  };

  UI.refresh = refresh;
  UI.openBuilders = openBuilders;
  /* Для reference/hud_variants: отдаём настоящую разметку HUD, чтобы превью
     использовало те же классы/стили, что и живая игра. */
  UI._hudLeftHTML = leftHTML;
  UI._hudRightHTML = rightHTML;
})();
