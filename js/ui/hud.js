/* SkyNew — верхняя панель ресурсов (HUD) */
(function () {
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  const ICON = UI._icon || function () { return ''; };
  const fmt = function (n) {
    return Sky.State && Sky.State.formatNumber ? Sky.State.formatNumber(n) : String(Math.floor(n || 0));
  };

  let root = null;
  let refs = {};
  let inited = false;

  UI._style('hud', [
    '#hud{row-gap:6px;}',
    '.sky-res{display:flex;flex-wrap:wrap;gap:6px;flex:1 1 auto;min-width:0;max-width:none;}',
    '.sky-res .pill{min-height:48px;padding:4px 12px 4px 6px;font-size:17px;font-variant-numeric:tabular-nums;}',
    '.sky-res .pill svg{width:26px;height:26px;flex:none;}',
    '.sky-res .pill .val{line-height:1;}',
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
    '  .hud-break{display:block;flex-basis:100%;height:0;width:0;}',
    '  .pill.trophy{margin-left:0;}',
    '  .sky-plus{width:18px;height:18px;font-size:13px;}',
    '}',
    '.sky-gem-big{display:flex;align-items:center;justify-content:center;gap:12px;font-size:38px;margin:6px 0 14px;}',
    '.sky-gem-big svg{width:52px;height:52px;}',
    '.sky-trophy-big{display:flex;align-items:center;justify-content:center;gap:12px;font-size:40px;margin:2px 0 12px;}',
    '.sky-trophy-big svg{width:54px;height:54px;}',
    '.sky-trophy-big b{color:#ffe9a8;}'
  ].join('\n'));

  function build() {
    root = document.getElementById('hud');
    if (!root) return;
    root.innerHTML = [
      '<div class="res-row sky-res">',
      '  <div class="pill gold" data-pill="gold" title="Золото" aria-label="Золото">' + ICON('gold') + '<span class="val" data-val="gold">0</span></div>',
      '  <div class="pill elixir" data-pill="elixir" title="Эфир" aria-label="Эфир">' + ICON('elixir') + '<span class="val" data-val="elixir">0</span></div>',
      '  <div class="pill dark" data-pill="dark" title="Мрак" aria-label="Мрак">' + ICON('dark') + '<span class="val" data-val="dark">0</span></div>',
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
    root.querySelectorAll('[data-val]').forEach(function (n) {
      refs[n.getAttribute('data-val')] = n;
    });
    refs.darkPill = root.querySelector('[data-pill="dark"]');
    refs.builderPill = root.querySelector('[data-pill="builders"]');
    refs.breakDark = root.querySelector('[data-break="dark"]');
    refs.breakGems = root.querySelector('[data-break="gems"]');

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

    setText('gold', fmt(r.gold));
    setText('elixir', fmt(r.elixir));
    setText('dark', fmt(r.dark));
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
