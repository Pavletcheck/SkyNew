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
  let buildersPanel = null;
  let buildersTimer = null;

  UI._style('hud', [
    '#hud{row-gap:6px;}',
    '.hud-level{flex:none;width:66px;height:48px;padding:4px 6px 8px;border:3px solid var(--line,#0f1729);',
    '  border-radius:14px;background:linear-gradient(180deg,#46588a,#2b3a5b);color:var(--text);',
    '  display:flex;flex-direction:column;justify-content:center;gap:3px;cursor:pointer;',
    '  box-shadow:0 3px 0 rgba(0,0,0,.3);position:relative;}',
    '.hud-level:active{transform:translateY(2px);box-shadow:0 1px 0 rgba(0,0,0,.3);}',
    '.hud-level .lvl-top{display:flex;align-items:baseline;justify-content:center;gap:3px;',
    '  font-size:11px;line-height:1;color:var(--dim);white-space:nowrap;}',
    '.hud-level .lvl-top b{font-size:17px;color:#ffe9a8;line-height:1;}',
    '.hud-level .lvl-bar{display:block;height:3px;border-radius:99px;background:rgba(0,0,0,.5);overflow:hidden;}',
    '.hud-level .lvl-bar i{display:block;height:100%;width:0;border-radius:99px;',
    '  background:linear-gradient(90deg,#ffdc72,#e9a51b);transition:width .25s ease;}',
    '.sky-res{display:flex;flex-wrap:wrap;gap:6px;flex:1 1 auto;min-width:0;max-width:none;}',
    '.sky-res .pill{min-height:48px;padding:4px 12px 4px 6px;font-size:17px;font-variant-numeric:tabular-nums;}',
    '.sky-res .pill svg{width:26px;height:26px;flex:none;}',
    '.sky-res .pill .val{line-height:1;}',
    '.res-pill{position:relative;gap:3px !important;}',
    '.sky-res .pill.res-pill{padding:4px 8px 10px 5px;font-size:17px;}',
    '.res-pill .val{font-size:17px;white-space:nowrap;}',
    '.res-pill .cap{font-size:11px;color:var(--dim);margin-left:0;white-space:nowrap;}',
    '.res-pill .res-bar{position:absolute;left:6px;right:6px;bottom:4px;height:3px;border-radius:99px;',
    '  background:rgba(0,0,0,.5);overflow:hidden;pointer-events:none;}',
    '.res-pill .res-bar i{display:block;height:100%;width:0;border-radius:99px;transition:width .25s ease;}',
    '.res-plus{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;flex:none;',
    '  border-radius:50%;background:#43b45b;border:1.5px solid #1d6b30;color:#fff;font-size:12px;',
    '  font-weight:900;line-height:1;margin-left:1px;cursor:pointer;}',
    '.res-plus:active{transform:scale(.9);}',
    '.res-full-tag{display:none;position:absolute;right:5px;bottom:7px;z-index:2;padding:1px 3px;',
    '  border-radius:4px;background:#e5533d;color:#fff;font-size:9px;font-weight:900;line-height:1;}',
    '.res-pill.full .res-full-tag{display:block;}',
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
    '  #hud{gap:5px;top:calc(6px + var(--safe-t));flex-direction:column;align-items:stretch;}',
    '  .hud-level{width:auto;max-width:150px;height:22px;padding:1px 8px 4px;flex-direction:row;',
    '    align-items:center;justify-content:flex-start;gap:7px;align-self:flex-start;}',
    '  .hud-level .lvl-top{font-size:11px;gap:2px;}',
    '  .hud-level .lvl-top b{font-size:14px;}',
    '  .hud-level .lvl-bar{flex:1;min-width:44px;max-width:78px;}',
    '  .sky-res{gap:5px;}',
    '  .sky-res .pill{min-height:48px;padding:3px 10px 3px 5px;font-size:15px;}',
    '  .sky-res .pill svg{width:24px;height:24px;}',
    '  .sky-res .pill.res-pill{padding:3px 3px 9px 3px;gap:2px !important;font-size:14px;}',
    '  .sky-res .pill.res-pill svg{width:22px;height:22px;}',
    '  .res-pill .val{font-size:14px;}',
    '  .res-pill .cap{font-size:9px;}',
    '  .res-pill .res-bar{left:4px;right:4px;bottom:3px;height:3px;}',
    '  .res-plus{width:14px;height:14px;font-size:12px;margin-left:0;}',
    '  .hud-break{display:block;flex-basis:100%;height:0;width:0;}',
    '  .pill.trophy{margin-left:0;}',
    '  .sky-plus{width:18px;height:18px;font-size:13px;}',
    '}',
    '@media (min-width:521px) and (max-width:899px){',
    '  #hud{gap:5px;}',
    '  .hud-level{width:58px;padding:4px 4px 8px;}',
    '  .hud-level .lvl-top{font-size:10px;}',
    '  .hud-level .lvl-top b{font-size:16px;}',
    '  .sky-res .pill.res-pill{padding:4px 6px 10px 4px;}',
    '  .res-pill{gap:2px !important;}',
    '  .res-pill .val{font-size:16px;}',
    '  .res-pill .cap{font-size:10px;}',
    '  .res-plus{width:12px;height:12px;font-size:10px;}',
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
    '.lvl-big{text-align:center;font-size:38px;line-height:1.05;margin:2px 0 4px;color:#ffe9a8;}',
    '.lvl-xp-line{text-align:center;font-size:15px;color:var(--dim);font-variant-numeric:tabular-nums;}',
    '.lvl-xp-line b{color:var(--text);}',
    '.lvl-modal-bar{height:14px;margin:8px 0 4px;}',
    '.lvl-modal-bar > i{background:linear-gradient(90deg,#ffe28a,#e9a51b);}',
    '.lvl-to-next{text-align:center;font-size:13px;color:var(--dim);margin-bottom:10px;}',
    '.lvl-sec{font-size:13px;color:var(--dim);font-weight:800;letter-spacing:.3px;margin:12px 0 6px;}',
    '.lvl-perk{display:flex;align-items:center;gap:9px;background:rgba(0,0,0,.2);border-radius:12px;',
    '  padding:8px 10px;margin-bottom:6px;font-size:15px;}',
    '.lvl-perk svg{width:24px;height:24px;flex:none;}',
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
      '<span class="res-plus" title="В магазин" aria-hidden="true">+</span>' +
      '<span class="res-full-tag">Полно</span>' +
      '<span class="res-bar" aria-hidden="true"><i data-bar="' + cur + '"></i></span>' +
      '</button>';
  }

  function build() {
    root = document.getElementById('hud');
    if (!root) return;
    root.innerHTML = [
      '<button type="button" class="hud-level sky-pill-btn" data-level-btn title="Уровень">',
      '  <span class="lvl-top">Ур. <b data-level>1</b></span>',
      '  <span class="lvl-bar" aria-hidden="true"><i data-xpbar></i></span>',
      '</button>',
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
    refs.levelBtn = root.querySelector('[data-level-btn]');
    refs.levelText = root.querySelector('[data-level]');
    refs.xpBar = root.querySelector('[data-xpbar]');

    ['gold', 'elixir', 'dark'].forEach(function (cur) {
      const pill = root.querySelector('[data-pill="' + cur + '"]');
      refs.resPills[cur] = pill;
      refs.caps[cur] = root.querySelector('[data-cap="' + cur + '"]');
      refs.bars[cur] = root.querySelector('[data-bar="' + cur + '"]');
      if (pill) pill.addEventListener('click', function () { openResource(cur); });
      const plus = pill ? pill.querySelector('.res-plus') : null;
      if (plus) plus.addEventListener('click', function (ev) {
        ev.stopPropagation();
        openMarket();
      });
    });

    if (refs.levelBtn) refs.levelBtn.addEventListener('click', openLevel);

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

    if (S.xpInfo) {
      const xi = S.xpInfo();
      if (refs.levelText) refs.levelText.textContent = String(xi.level);
      if (refs.xpBar) refs.xpBar.style.width = xi.pct + '%';
      if (refs.levelBtn) {
        refs.levelBtn.title = 'Уровень ' + xi.level + ': ' + fmtFull(xi.into) + ' из ' + fmtFull(xi.need) + ' XP';
        refs.levelBtn.setAttribute('aria-label', 'Уровень ' + xi.level + ', опыт ' + fmtFull(xi.xp));
      }
    }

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

  function openLevel() {
    if (!UI.modal || !Sky.State || !Sky.State.xpInfo) return;
    const xi = Sky.State.xpInfo();
    const perks = [
      ['star', 'Бейдж у имени'],
      ['gear', 'Косметика и рамки'],
      ['check', 'Повод гордиться']
    ];
    const body = [
      '<div class="lvl-big">Ур. ' + xi.level + '</div>',
      '<div class="lvl-xp-line"><b>' + fmtFull(xi.xp) + '</b> XP</div>',
      '<div class="bar lvl-modal-bar"><i style="width:' + xi.pct + '%"></i></div>',
      xi.max ? '<div class="lvl-to-next">Достигнут максимальный уровень</div>'
        : '<div class="lvl-to-next">До ур. ' + (xi.level + 1) + ': ' +
          fmtFull(Math.max(0, xi.need - xi.into)) + ' XP</div>',
      '<div class="lvl-sec">Что даёт уровень</div>'
    ].concat(perks.map(function (p) {
      return '<div class="lvl-perk">' + ICON(p[0]) + '<span>' + p[1] + '</span></div>';
    })).join('');

    UI.modal({
      title: 'Уровень',
      icon: '#i-star',
      bodyHTML: body,
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }]
    });
  }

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
    if (n >= 11 && n <= 14) return 'строителей';
    const d = n % 10;
    if (d === 1) return 'строитель';
    if (d >= 2 && d <= 4) return 'строителя';
    return 'строителей';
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
        : 'Все строители заняты') + '</div>');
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
          UI.toast('Не хватает кристаллов', 'bad', '#i-gem');
          return;
        }
        const uid = Number(btn.getAttribute('data-boost'));
        const r = Sky.State.finishNow(uid);
        if (!r || !r.ok) {
          UI.toast('Не хватает кристаллов', 'bad', '#i-gem');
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
      title: 'Строители',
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
    if (inited) {
      refresh();
      if (UI._initPanels) UI._initPanels();
      return;
    }
    inited = true;

    if (Sky.Bus) {
      Sky.Bus.on('game:changed', refresh);
      Sky.Bus.on('tick', refresh);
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
      });
    }

    if (UI._initPanels) UI._initPanels();
  };

  UI.refresh = refresh;
  UI.openBuilders = openBuilders;
})();
