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
  function thName() {
    const d = Sky.Data && Sky.Data.buildings && Sky.Data.buildings.townhall;
    return (d && d.name) || 'Цитадель';
  }

  let root = null;
  let refs = {};
  let inited = false;

  UI._style('hud', [
    '#hud{row-gap:6px;}',
    '.sky-res{display:flex;flex-wrap:wrap;gap:6px;flex:1 1 auto;min-width:0;max-width:none;}',
    '.sky-res .pill{min-height:48px;padding:4px 12px 4px 6px;font-size:17px;font-variant-numeric:tabular-nums;}',
    '.sky-res .pill svg{width:26px;height:26px;flex:none;}',
    '.sky-res .pill .val{line-height:1;}',
    '.res-pill{position:relative;gap:4px !important;}',
    '.sky-res .pill.res-pill{padding:4px 9px 10px 5px;font-size:17px;}',
    '.res-pill .val{font-size:17px;white-space:nowrap;}',
    '.res-pill .cap{font-size:12px;color:var(--dim);margin-left:0;white-space:nowrap;}',
    '.res-pill .res-bar{position:absolute;left:6px;right:6px;bottom:4px;height:3px;border-radius:99px;',
    '  background:rgba(0,0,0,.5);overflow:hidden;pointer-events:none;}',
    '.res-pill .res-bar i{display:block;height:100%;width:0;border-radius:99px;transition:width .25s ease;}',
    '.res-pill.gold .res-bar i{background:linear-gradient(90deg,#ffdc72,#e9a51b);}',
    '.res-pill.elixir .res-bar i{background:linear-gradient(90deg,#9FE6FF,#3FB8FF);}',
    '.res-pill.dark .res-bar i{background:linear-gradient(90deg,#b79cff,#7a52c7);}',
    '.res-pill.full{box-shadow:0 0 0 2px rgba(229,83,61,.5),0 3px 0 rgba(0,0,0,.25);}',
    '.res-pill.full .cap{color:#ffb3a8;}',
    '.res-pill.full .res-bar i{background:linear-gradient(90deg,#ffd257,#e5533d);animation:res-pulse 1.1s ease-in-out infinite;}',
    '@keyframes res-pulse{0%,100%{filter:brightness(1);}50%{filter:brightness(1.45);}}',
    '.pill.trophy{margin-left:auto;}',
    '.pill.builder .cap{font-size:13px;margin-left:-6px;}',
    '.hud-break{display:none;}',
    '.hud-break.hide{display:none !important;}',
    '.hud-right{flex:none;display:flex;gap:6px;align-items:center;margin-left:auto;}',
    '.hud-right .pill{min-height:42px;padding:4px 11px 4px 6px;font-size:16px;font-variant-numeric:tabular-nums;}',
    '.hud-right .pill svg{width:25px;height:25px;}',
    '.hud-right .pill .cap{font-size:13px;margin-left:-2px;}',
    '.sky-pill-btn{appearance:none;font:inherit;color:inherit;cursor:pointer;text-align:left;}',
    '.sky-pill-btn:active{transform:translateY(2px);}',
    '.sky-plus{width:20px;height:20px;margin-left:1px;border-radius:50%;background:#43b45b;border:2px solid #1d6b30;color:#fff;font-size:15px;line-height:1;display:flex;align-items:center;justify-content:center;font-weight:900;}',
    '.pill.builder .free{color:#b8f7c4;}',
    '.pill.builder.none{color:#ffb3a8;}',
    '.pill.builder.none .free{color:#ffb3a8;}',
    '@media (max-width:520px){',
    '  #hud{gap:5px;top:calc(6px + var(--safe-t));}',
    '  .sky-res{gap:5px;}',
    '  .sky-res .pill{min-height:48px;padding:3px 10px 3px 5px;font-size:15px;}',
    '  .sky-res .pill svg{width:24px;height:24px;}',
    '  .sky-res .pill.res-pill{padding:3px 7px 9px 4px;gap:4px !important;font-size:15px;}',
    '  .sky-res .pill.res-pill svg{width:23px;height:23px;}',
    '  .res-pill .val{font-size:15px;}',
    '  .res-pill .cap{font-size:10px;}',
    '  .res-pill .res-bar{left:5px;right:5px;bottom:3px;height:3px;}',
    '  .hud-break{display:block;flex-basis:100%;height:0;width:0;}',
    '  .pill.trophy{margin-left:0;}',
    '  .sky-plus{width:18px;height:18px;font-size:13px;}',
    '}',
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
    '.sky-gem-big{display:flex;align-items:center;justify-content:center;gap:12px;font-size:38px;margin:6px 0 14px;}',
    '.sky-gem-big svg{width:52px;height:52px;}',
    '.sky-trophy-big{display:flex;align-items:center;justify-content:center;gap:12px;font-size:40px;margin:2px 0 12px;}',
    '.sky-trophy-big svg{width:54px;height:54px;}',
    '.sky-trophy-big b{color:#ffe9a8;}'
  ].join('\n'));

  function resPillHTML(cur) {
    const d = RES[cur];
    return '<button type="button" class="pill ' + cur + ' res-pill sky-pill-btn" data-pill="' + cur + '">' +
      ICON(d.icon) +
      '<span class="val" data-val="' + cur + '">0</span>' +
      '<span class="cap" data-cap="' + cur + '">/ 0</span>' +
      '<span class="res-bar" aria-hidden="true"><i data-bar="' + cur + '"></i></span>' +
      '</button>';
  }

  function build() {
    root = document.getElementById('hud');
    if (!root) return;
    root.innerHTML = [
      '<div class="res-row sky-res">',
      '  ' + resPillHTML('gold'),
      '  ' + resPillHTML('elixir'),
      '  ' + resPillHTML('dark'),
      '  <span class="hud-break" data-break="dark"></span>',
      '  <button type="button" class="pill gem sky-pill-btn" data-pill="gems" title="Кристаллы" aria-label="Кристаллы">' +
        ICON('gem') + '<span class="val" data-val="gems">0</span><span class="sky-plus">+</span></button>',
      '  <span class="hud-break" data-break="gems"></span>',
      '  <button type="button" class="pill trophy sky-pill-btn" data-pill="trophies" aria-label="Кубки">' +
        ICON('star') + '<span class="val" data-val="trophies">0</span></button>',
      '  <div class="pill builder" data-pill="builders" title="Свободные строители">' +
        ICON('hammer') + '<span class="val free" data-val="free">0</span><span class="cap" data-val="builders">/0</span></div>',
      '</div>'
    ].join('');

    refs = {};
    refs.caps = {};
    refs.bars = {};
    refs.resPills = {};
    root.querySelectorAll('[data-val]').forEach(function (n) {
      refs[n.getAttribute('data-val')] = n;
    });
    refs.darkPill = root.querySelector('[data-pill="dark"]');
    refs.builderPill = root.querySelector('[data-pill="builders"]');
    refs.breakDark = root.querySelector('[data-break="dark"]');
    refs.breakGems = root.querySelector('[data-break="gems"]');

    ['gold', 'elixir', 'dark'].forEach(function (cur) {
      const pill = root.querySelector('[data-pill="' + cur + '"]');
      refs.resPills[cur] = pill;
      refs.caps[cur] = root.querySelector('[data-cap="' + cur + '"]');
      refs.bars[cur] = root.querySelector('[data-bar="' + cur + '"]');
      if (pill) pill.addEventListener('click', function () { openResource(cur); });
    });

    const gems = root.querySelector('[data-pill="gems"]');
    if (gems) gems.addEventListener('click', function () {
      if (typeof UI.openGems === 'function') UI.openGems();
      else openGems();
    });
    const trophies = root.querySelector('[data-pill="trophies"]');
    if (trophies) trophies.addEventListener('click', openTrophies);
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

      setText(cur, fmtCompact(amount));
      if (refs.caps[cur]) refs.caps[cur].textContent = '/ ' + fmtCompact(cap);
      if (refs.bars[cur]) refs.bars[cur].style.width = pct + '%';

      const pill = refs.resPills[cur];
      if (pill) {
        pill.classList.toggle('full', full);
        pill.title = RES[cur].name + ': ' + fmtFull(amount) + ' из ' + fmtFull(cap) +
          (full ? ' · склад полон' : '');
        pill.setAttribute('aria-label', RES[cur].name + ': ' + fmtFull(amount) + ' из ' + fmtFull(cap) +
          (full ? ', склад полон' : ''));
      }
    });

    setText('gems', fmt(r.gems));
    setText('trophies', fmt(g.trophies || 0));

    if (refs.darkPill) refs.darkPill.style.display = th >= 7 ? '' : 'none';
    if (refs.breakDark) refs.breakDark.classList.toggle('hide', th < 7);
    if (refs.breakGems) refs.breakGems.classList.toggle('hide', th >= 7);

    const total = g.builders || 0;
    let free = total;
    if (Sky.State && typeof Sky.State.freeBuilders === 'function') {
      const v = Sky.State.freeBuilders();
      if (typeof v === 'number' && isFinite(v)) free = Math.max(0, Math.min(total, v));
    }
    setText('free', String(free));
    setText('builders', '/' + total);
    if (refs.builderPill) {
      refs.builderPill.classList.toggle('none', free <= 0);
      refs.builderPill.title = 'Свободно ' + free + ' из ' + total;
      refs.builderPill.setAttribute('aria-label', 'Свободно строителей: ' + free + ' из ' + total);
    }
  }

  /* ---------- модалки HUD ---------- */
  function resourceSources(cur) {
    const S = Sky.State;
    const g = S && S.game;
    const out = { collectors: [], storages: [], thCap: 0 };
    if (!g) return out;

    const thDef = S.townHallDef ? S.townHallDef() : null;
    if (thDef && thDef.storageCap) out.thCap = thDef.storageCap[cur] || 0;

    for (const b of g.buildings) {
      if (!b || b.level <= 0) continue;
      const d = S.def(b.type);
      if (!d) continue;
      if (S.resourceOf && S.resourceOf(b.type) !== cur) continue;

      if (d.category === 'storage') {
        const ld = S.levelDef(b.type, b.level);
        if (ld && ld.capacity) out.storages.push({ name: d.name, cap: ld.capacity });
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

    if (src.thCap > 0 || src.storages.length) {
      parts.push('<div class="res-sec">Хранят</div>');
      if (src.thCap > 0) parts.push(row(thName(), 'вместимость', '+' + fmtCompact(src.thCap)));
      src.storages.forEach(function (s) {
        parts.push(row(s.name, 'вместимость', '+' + fmtCompact(s.cap)));
      });
    }

    if (src.collectors.length) {
      parts.push('<div class="res-sec">Добывают</div>');
      src.collectors.forEach(function (c) {
        parts.push(row(c.name, c.pending > 0 ? 'сейчас +' + fmtCompact(c.pending) : 'пока пусто',
          '+' + fmtCompact(c.perHour) + '/ч'));
      });
    }

    if (!src.collectors.length && !src.storages.length && !src.thCap) {
      parts.push('<div class="res-empty">Пока нет построек для этого ресурса</div>');
    }

    parts.push('<div class="res-hint">' + ICON('hammer') +
      '<span>Построй склад или улучши ' + esc(thName()) + ', чтобы хранить больше.</span></div>');

    UI.modal({
      title: R.name,
      icon: R.icon,
      bodyHTML: parts.join(''),
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }]
    });
  }

  function openGems() {
    // если подключён полноценный магазин кристаллов (js/ui/gems.js) — открываем его
    if (UI.openGems && UI.openGems !== openGems) {
      try { UI.openGems(); return; } catch (e) { /* показываем заглушку */ }
    }
    if (!UI.modal) return;
    const g = Sky.State && Sky.State.game;
    const gems = (g && g.resources && g.resources.gems) || 0;
    UI.modal({
      title: 'Гемы',
      icon: '#i-gem',
      bodyHTML: '<div class="sky-gem-big">' + ICON('gem') + '<b>' + fmt(gems) + '</b></div>' +
        '<div class="modal-text" style="margin:0 0 14px">Скоро можно будет купить</div>',
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }]
    });
  }

  function openTrophies() {
    if (!UI.modal) return;
    const g = Sky.State && Sky.State.game;
    if (!g) return;
    const st = g.stats || {};
    const body = [
      '<div class="sky-trophy-big">' + ICON('star') + '<b>' + fmt(g.trophies || 0) + '</b></div>',
      '<div class="stat-row">',
      '  <div class="stat">Атаки<b>' + fmt(st.attacks || 0) + '</b></div>',
      '  <div class="stat">Победы<b>' + fmt(st.wins || 0) + '</b></div>',
      '  <div class="stat">Звёзды<b>' + fmt(st.stars || 0) + '</b></div>',
      '</div>',
      '<div class="stat-row">',
      '  <div class="stat">Лут золота<b>' + fmt(st.lootGold || 0) + '</b></div>',
      '  <div class="stat">Лут эфира<b>' + fmt(st.lootElixir || 0) + '</b></div>',
      '</div>'
    ].join('');
    UI.modal({
      title: 'Кубки',
      icon: '#i-star',
      bodyHTML: body,
      actions: [{ label: 'Понятно', kind: 'primary' }]
    });
  }

  function openBuilders() {
    if (!UI.modal) return;
    const total = (Sky.State.game && Sky.State.game.builders) || 0;
    const free = Sky.State.freeBuilders ? Sky.State.freeBuilders() : total;
    UI.modal({
      title: 'Строители',
      icon: '#i-hammer',
      bodyHTML: '<div class="sky-gem-big">' + ICON('hammer') + '<b>' + free + ' / ' + total + '</b></div>' +
        '<div class="modal-text" style="margin:0 0 14px">' +
        (free > 0 ? 'Можно начинать стройку!' : 'Все строители заняты. Скоро освободятся!') +
        '</div>',
      actions: [{ label: 'Понятно', kind: 'primary' }]
    });
  }

  /* ---------- публичный init ---------- */
  UI.init = function () {
    build();
    if (UI.refresh) UI.refresh();
    if (inited) {
      refresh();
      if (UI._initPanels) UI._initPanels();
      return;
    }
    inited = true;

    if (Sky.Bus) {
      Sky.Bus.on('game:changed', refresh);
      Sky.Bus.on('tick', refresh);
      Sky.Bus.on('loot:full', function () {
        UI.toast('Склады полны', 'bad', '#i-gold');
      });
      Sky.Bus.on('game:reset', function () {
        build();
        refresh();
      });
    }

    if (UI._initPanels) UI._initPanels();
  };

  UI.refresh = refresh;
})();
