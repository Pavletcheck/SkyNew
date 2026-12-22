/* SkyNew — панели: магазин, армия, карточка здания, настройки, модалки, док */
(function () {
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;
  const C = Sky.Config || {};

  /* ================================================================
     Утилиты
     ================================================================ */
  const icon = function (id, cls) { return UI._icon ? UI._icon(id, cls) : ''; };

  function airshipIcon() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      '<ellipse cx="12" cy="9.5" rx="9" ry="5" fill="#dfe7f5" stroke="#2b3a5b" stroke-width="2"/>' +
      '<path d="M7 14.5h10l-2 3.2h-6z" fill="#ffcf57" stroke="#2b3a5b" stroke-width="1.6"/>' +
      '<path d="M3 7.5v4M21 7.5v4" stroke="#2b3a5b" stroke-width="2" stroke-linecap="round"/>' +
      '</svg>';
  }

  function fmt(n) {
    return Sky.State && Sky.State.formatNumber ? Sky.State.formatNumber(n) : String(Math.floor(n || 0));
  }
  function timeStr(sec) {
    sec = Math.max(0, Math.ceil(sec));
    if (sec < 60) return sec + 'с';
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (d > 0) return d + 'д' + (h > 0 ? ' ' + h + 'ч' : '');
    if (h > 0) return h + 'ч' + (m > 0 ? ' ' + m + 'м' : '');
    return m + 'м' + (s > 0 ? ' ' + s + 'с' : '');
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function curIcon(cur) {
    if (cur === 'elixir') return '#i-elixir';
    if (cur === 'dark') return '#i-dark';
    if (cur === 'gems') return '#i-gem';
    return '#i-gold';
  }
  function curClass(cur) {
    if (cur === 'elixir' || cur === 'dark' || cur === 'gems') return cur;
    return 'gold';
  }
  function curName(cur) {
    const map = { gold: 'золото', elixir: 'эфир', dark: 'мрак', gems: 'алмазы' };
    if (map[cur]) return map[cur];
    return (Sky.State && Sky.State.currencyName) ? Sky.State.currencyName(cur) : 'ресурсы';
  }
  function curNameGen(cur) {
    const map = { gold: 'золота', elixir: 'эфира', dark: 'мрака', gems: 'алмазов' };
    return map[cur] || 'ресурсов';
  }
  function defOf(type) {
    return (Sky.Data && Sky.Data.buildings && Sky.Data.buildings[type]) || null;
  }
  function buildingName(type, d) {
    // «Мастерская войск» — своё название вместо лаборатории из классики.
    if (type === 'troop_workshop') return 'Мастерская войск';
    return (d && d.name) || type;
  }
  function thName() {
    const d = defOf('citadel');
    return (d && d.name) || 'Цитадель';
  }
  function thWhere() {
    const n = thName();
    if (n === 'Цитадель') return 'Цитадели';
    if (/[ая]$/i.test(n)) return n.slice(0, -1) + 'е';
    if (/[бвгджзклмнпрстфхцчшщ]$/i.test(n)) return n + 'е';
    return n;
  }
  function unitOf(id) {
    return (Sky.Data && Sky.Data.units && Sky.Data.units[id]) || null;
  }
  function sceneUI() {
    return document.getElementById('scene-ui') || document.getElementById('ui') || document.body;
  }

  function syncPanelOpen() {
    const any = !!(shopEl || sheetEl || armyEl || (modalBG && modalBG.parentNode));
    document.body.classList.toggle('sky-panel-open', any);
    /* Док под открытой панелью/модалкой не должен ловить тапы и фокус. */
    const dock = document.getElementById('dock');
    if (dock) {
      try {
        if (any) {
          dock.setAttribute('inert', '');
          dock.setAttribute('aria-hidden', 'true');
          if ('inert' in dock) dock.inert = true;
        } else {
          dock.removeAttribute('inert');
          dock.removeAttribute('aria-hidden');
          if ('inert' in dock) dock.inert = false;
        }
      } catch (e) { /* ignore */ }
    }
    /* Панели стартуют от реальной высоты HUD; пересчитываем перед показом. */
    if (typeof UI.syncHudBottom === 'function') {
      try { UI.syncHudBottom(); } catch (e) { /* ignore */ }
    }
    if (!any && typeof scheduleNoticePump === 'function') scheduleNoticePump(0, false);
  }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* без звука */ }
  }
  function byLvl(type, lvl) {
    const d = defOf(type);
    if (!d || !d.levels) return null;
    for (let i = 0; i < d.levels.length; i++) {
      if (d.levels[i].lvl === lvl) return d.levels[i];
    }
    return null;
  }
  function maxLvlOf(type) {
    const d = defOf(type);
    if (!d || !d.levels || !d.levels.length) return 1;
    return d.levels[d.levels.length - 1].lvl;
  }
  function countOf(type) {
    return Sky.State && Sky.State.countOf ? Sky.State.countOf(type) : 0;
  }
  function limitOf(type) {
    return Sky.State && Sky.State.limitOf ? Sky.State.limitOf(type) : 0;
  }
  function trapCount() {
    return Sky.State && Sky.State.trapCount ? Sky.State.trapCount() : 0;
  }
  function trapLimit() {
    return Sky.State && Sky.State.trapLimit ? Sky.State.trapLimit() : 0;
  }
  function thLevel() {
    return Sky.State && Sky.State.thLevel ? Sky.State.thLevel() : 1;
  }

  /* ================================================================
     Стили
     ================================================================ */
  UI._style('panels', [
    /* --- общая круглая кнопка закрытия --- */
    '.sky-close{flex:none;width:56px;height:56px;min-width:56px;padding:0;border-radius:50%;',
    '  border:3px solid var(--line,#0f1729);background:linear-gradient(180deg,#ff9a88,#d8442f);',
    '  color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;',
    '  box-shadow:0 4px 0 rgba(0,0,0,.32);}',
    '.sky-close:active{transform:translateY(3px);box-shadow:0 1px 0 rgba(0,0,0,.32);}',
    '.sky-close svg{width:26px;height:26px;}',
    '.sky-modal-x{position:absolute;top:8px;right:8px;width:48px;height:48px;min-width:48px;margin:0;z-index:6;}',
    '.sky-modal-x svg{width:24px;height:24px;}',
    '.modal{position:relative;}',
    '.modal-title{padding:0 56px;}',
    '.modal-actions{flex-wrap:wrap;}',
    '.modal-actions:empty{display:none;}',
    '.modal-actions .btn{flex:1 1 128px;}',
    '.modal-body{line-height:1.35;}',
    /* Поля в модалках — не меньше 16px, чтобы iOS Safari не зумил. */
    '.modal input[type="text"]:not(.name-input),.modal input[type="search"],.modal input[type="email"],',
    '.modal input[type="number"],.modal input:not([type]):not(.name-input),.modal textarea{font-size:16px;}',
    '.gem-hint{display:flex;align-items:center;gap:8px;background:rgba(0,0,0,.2);border-radius:14px;',
    '  padding:8px 10px;margin:0 0 12px;font-size:14px;line-height:1.25;color:#c9d6ee;text-align:left;}',
    '.gem-hint svg{width:26px;height:26px;flex:none;}',
    '.builder-info{display:block;background:rgba(0,0,0,.2);border-radius:14px;padding:8px 10px;',
    '  margin:0 0 10px;font-size:14px;color:var(--dim);text-align:center;line-height:1.3;}',
    '.builder-info b{color:var(--text);}',
    '.btn-block{width:100%;}',
    '.btn.poor{filter:grayscale(.55) brightness(.9);opacity:.85;}',
    '.sky-empty{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;gap:10px;',
    '  padding:30px 12px;color:var(--dim);font-size:16px;text-align:center;}',
    '.sky-empty svg{width:48px;height:48px;opacity:.8;}',

    /* --- магазин --- */
    '.shop{z-index:34;padding:10px calc(10px + env(safe-area-inset-right,0px)) 10px calc(10px + env(safe-area-inset-left,0px));}',
    '.shop{top:calc(var(--hud-b, calc(152px + var(--safe-t))) + 8px);}',
    '@media (max-width:520px){.shop{top:calc(var(--hud-b, calc(152px + var(--safe-t))) + 8px);}}',
    '.shop-head{display:flex;align-items:center;gap:8px;margin-bottom:8px;flex:none;}',
    '.shop-title{font-size:24px;flex:1;white-space:nowrap;}',
    '.sky-tabs{display:flex;gap:6px;margin-bottom:8px;flex:none;}',
    '.sky-tabs .tab{flex:1 1 0;min-width:0;min-height:64px;padding:4px 2px;border-radius:14px;',
    '  flex-direction:column;gap:2px;font-size:14px;line-height:1.05;}',
    '.sky-tabs .tab svg{width:26px;height:26px;}',
    '@media (min-width:700px){.sky-tabs .tab{flex-direction:row;gap:7px;min-height:58px;font-size:16px;}}',
    '.shop-grid{grid-template-columns:repeat(auto-fill,minmax(142px,1fr));padding-bottom:30px;align-content:start;}',
    '@media (max-width:430px){.shop-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}}',
    '@media (max-width:520px){',
    '  .shop-grid{padding-bottom:40px;}',
    '  .shop.can-scroll::after{content:"Листай ▼";position:absolute;left:0;right:0;bottom:0;height:36px;',
    '    display:flex;align-items:flex-end;justify-content:center;padding-bottom:2px;',
    '    background:linear-gradient(180deg,rgba(30,41,66,0),rgba(30,41,66,.96));',
    '    font-size:12px;color:var(--dim);opacity:.95;pointer-events:none;z-index:2;',
    '    border-radius:0 0 22px 22px;}',
    '}',
    '.card{min-height:150px;justify-content:flex-start;gap:5px;}',
    '.card .card-name{width:100%;font-size:15px;font-weight:800;line-height:1.1;text-align:center;',
    '  min-height:18px;display:flex;align-items:center;justify-content:center;}',
    '.card .card-art{position:relative;width:100%;height:84px;}',
    '.card .card-art canvas{width:100%;height:100%;display:block;}',
    '.card .cnt-badge{position:absolute;top:2px;left:2px;z-index:3;padding:2px 8px;border-radius:999px;',
    '  background:rgba(0,0,0,.58);color:#fff;font-size:12px;font-weight:800;line-height:1.25;}',
    '.card .lvl-badge{position:absolute;top:2px;right:2px;z-index:3;padding:2px 7px;border-radius:999px;',
    '  background:rgba(255,207,87,.94);color:#3a2a00;font-size:14px;font-weight:800;line-height:1.25;',
    '  box-shadow:0 2px 0 rgba(0,0,0,.25);}',
    '.card .status-badge{position:absolute;left:2px;bottom:2px;z-index:3;display:flex;align-items:center;',
    '  gap:3px;max-width:calc(100% - 4px);padding:2px 6px;border-radius:999px;background:rgba(10,16,30,.7);',
    '  color:#dbe4f7;font-size:11px;font-weight:800;line-height:1.2;white-space:nowrap;}',
    '.card .status-badge svg{width:14px;height:14px;filter:brightness(1.5);flex:none;}',
    '.card .status-badge.maxed{background:rgba(84,201,107,.92);color:#0d3a18;}',
    '.card .card-cost{font-size:16px;}',
    '.card-cost.elixir{color:var(--elixir-light,#9FE6FF);}',
    '.card-cost.dark{color:#cbb6ff;}',
    '.card-cost.gems{color:#bff2ff;}',
    '.card.locked{filter:none;}',
    '.card.locked .card-cost{opacity:.7;}',
    '@media (max-width:430px){',
    '  .shop-title{font-size:21px;}',
    '  .shop-head .sky-close{width:52px;height:52px;min-width:52px;}',
    '  .shop-head .sky-close svg{width:24px;height:24px;}',
    '  .sky-tabs .tab{min-height:58px;font-size:14px;}',
    '  .sky-tabs .tab svg{width:23px;height:23px;}',
    '}',
    '@media (max-width:360px){',
    '  .shop{padding:8px calc(8px + env(safe-area-inset-right,0px)) 8px calc(8px + env(safe-area-inset-left,0px));}',
    '  .shop-head{gap:6px;margin-bottom:6px;}',
    '  .shop-title{font-size:19px;}',
    '  .shop-head .sky-close{width:48px;height:48px;min-width:48px;}',
    '  .sky-tabs{gap:4px;margin-bottom:6px;}',
    '  .sky-tabs .tab{min-height:54px;padding:3px 1px;font-size:11.5px;letter-spacing:-.2px;border-radius:12px;}',
    '  .sky-tabs .tab svg{width:20px;height:20px;}',
    '  .shop-grid{gap:6px;padding:2px 1px 30px;}',
    '  .card{padding:6px;gap:4px;}',
    '  .card .card-art{height:76px;}',
    '}',

    /* --- армия --- */
    '.sky-army{position:absolute;left:0;right:0;bottom:0;top:calc(var(--hud-b, calc(152px + var(--safe-t))) + 8px);',
    '  z-index:35;display:flex;flex-direction:column;padding:10px calc(10px + env(safe-area-inset-right,0px)) calc(8px + var(--safe-b)) calc(10px + env(safe-area-inset-left,0px));',
    '  border-radius:24px 24px 0 0;}',
    '@media (max-width:520px){.sky-army{top:calc(var(--hud-b, calc(152px + var(--safe-t))) + 8px);}}',
    '.sky-army > *{width:100%;max-width:980px;margin-left:auto;margin-right:auto;}',
    '.army-head{display:flex;align-items:center;gap:8px;flex:none;}',
    '.army-h-title{display:flex;align-items:center;gap:6px;font-size:21px;white-space:nowrap;min-width:0;}',
    '.army-h-title span{overflow:hidden;text-overflow:ellipsis;}',
    '.army-h-title svg{width:30px;height:30px;}',
    '.army-cap{margin-left:auto;display:flex;flex-direction:column;align-items:flex-end;gap:1px;',
    '  font-size:15px;color:var(--dim);white-space:nowrap;line-height:1.15;}',
    '.army-cap b{color:var(--text);font-size:19px;}',
    '.army-spell-btn{display:flex;align-items:center;gap:4px;flex:none;min-height:52px;padding:0 10px;',
    '  border-radius:14px;border:3px solid #2a1a56;background:linear-gradient(180deg,#7a5cc7,#4b338f);',
    '  color:#ffe28a;font:inherit;font-size:13px;font-weight:800;cursor:pointer;white-space:nowrap;',
    '  box-shadow:0 3px 0 rgba(0,0,0,.28);}',
    '.army-spell-btn:active{transform:translateY(2px);box-shadow:0 1px 0 rgba(0,0,0,.28);}',
    '.army-spell-btn svg{width:20px;height:20px;flex:none;}',
    '@media (max-width:430px){.army-spell-btn{width:52px;min-height:52px;padding:0;justify-content:center;}',
    '  .army-spell-btn span{display:none;}}',
    '.army-ships{display:flex;align-items:center;gap:4px;font-size:14px;}',
    '.army-ships svg{width:20px;height:20px;flex:none;}',
    '.army-cap.overflow .army-troops b, .army-cap.overflow .cap-all{color:#ffb3a8;}',
    '.cap-warn{color:#ffb3a8;font-weight:800;}',
    '@media (max-width:520px){',
    '  .army-h-title{font-size:15px;gap:3px;flex:1 1 auto;min-width:0;}',
    '  .army-h-title svg{width:22px;height:22px;flex:none;}',
    '  .army-cap{font-size:11px;flex:none;gap:0;}',
    '  .army-cap b{font-size:15px;}',
    '  .army-ships{font-size:11px;}',
    '  .army-ships svg{width:16px;height:16px;}',
    '}',
    '@media (max-width:420px){',
    '  .army-h-title svg{display:none;}',
    '}',
    '@media (max-width:380px){',
    '  .army-h-title{font-size:14px;}',
    '}',
    '.army-bar{margin:8px auto 6px;flex:none;}',
    '.army-bar.overflow > i{background:linear-gradient(90deg,#ff9a88,#d8442f);}',
    '.army-queue{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 8px;flex:none;scrollbar-width:none;}',
    '.army-queue::-webkit-scrollbar{display:none;}',
    '.q-card{position:relative;flex:none;width:224px;display:flex;flex-direction:column;gap:6px;padding:6px;',
    '  border-radius:14px;background:rgba(0,0,0,.24);border:2px solid rgba(255,255,255,.08);}',
    '.q-card.active{border-color:var(--accent);}',
    '.q-card.paused{border-color:rgba(255,210,87,.45);opacity:.85;}',
    '.q-row{display:flex;gap:6px;align-items:center;}',
    '.q-art{position:relative;width:44px;height:44px;flex:none;}',
    '.q-art canvas{width:100%;height:100%;display:block;}',
    '.q-art .uc-unit-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;',
    '  opacity:0;visibility:hidden;pointer-events:none;z-index:1;filter:drop-shadow(0 1px 1px rgba(0,0,0,.28));}',
    '.q-art.has-img canvas{visibility:hidden;}',
    '.q-art.has-img .uc-unit-img{opacity:1;visibility:visible;}',
    '.q-mid{flex:1;min-width:0;}',
    '.q-name{font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.q-sub{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:2px;}',
    '.q-lvl{font-size:14px;color:#ffd257;font-weight:800;line-height:1;}',
    '.q-time{font-size:12px;color:var(--dim);margin-top:0;line-height:1;font-variant-numeric:tabular-nums;}',
    '.q-bar{height:10px;margin-top:4px;}',
    '.q-cancel{width:38px;height:38px;min-width:38px;padding:0;border-radius:50%;border:2px solid var(--line);',
    '  background:linear-gradient(180deg,#ff9a88,#d8442f);display:flex;align-items:center;justify-content:center;cursor:pointer;}',
    '.q-cancel svg{width:18px;height:18px;}',
    '.q-boost{width:100%;min-height:36px;display:flex;align-items:center;justify-content:center;gap:5px;',
    '  padding:0 8px;border-radius:10px;border:2px solid rgba(0,0,0,.4);cursor:pointer;',
    '  background:linear-gradient(180deg,#67d97e,#2f9b4a);color:#08240f;font-family:inherit;',
    '  font-size:14px;font-weight:900;line-height:1;box-shadow:0 2px 0 rgba(0,0,0,.3);white-space:nowrap;}',
    '.q-boost svg{width:18px;height:18px;flex:none;}',
    '.q-boost.poor{filter:grayscale(.65) brightness(.88);opacity:.85;}',
    '.q-boost:active{transform:translateY(1px);box-shadow:0 1px 0 rgba(0,0,0,.3);}',
    '.army-body{flex:1;overflow-y:auto;min-height:0;padding:2px;margin:0 auto 6px;-webkit-overflow-scrolling:touch;}',
    '.army-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}',
    '@media (min-width:460px) and (max-width:699px){.army-grid{grid-template-columns:repeat(3,minmax(0,1fr));}}',
    '@media (min-width:700px){.army-grid{grid-template-columns:repeat(auto-fill,175px);justify-content:center;gap:10px;}}',
    '.unit-card{background:linear-gradient(180deg,#3a4c73,#28365a);border:3px solid var(--line);border-radius:16px;',
    '  padding:6px;display:flex;flex-direction:column;align-items:center;gap:3px;box-shadow:0 4px 0 rgba(0,0,0,.3);}',
    '.uc-art{position:relative;width:100%;height:74px;}',
    '.uc-art canvas{width:100%;height:100%;display:block;}',
    '.uc-hero-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;',
    '  opacity:0;visibility:hidden;pointer-events:none;z-index:1;filter:drop-shadow(0 2px 2px rgba(0,0,0,.28));}',
    '.uc-unit-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;',
    '  opacity:0;visibility:hidden;pointer-events:none;z-index:1;filter:drop-shadow(0 2px 2px rgba(0,0,0,.28));}',
    '.uc-art.has-img canvas{visibility:hidden;}',
    '.uc-art.has-img .uc-hero-img{opacity:1;visibility:visible;}',
    '.uc-art.has-img .uc-unit-img{opacity:1;visibility:visible;}',
    '.unit-card.locked-training_yard .uc-art .uc-unit-img{filter:grayscale(.85) brightness(.72);}',
    '.hero-card.resting .uc-hero-img{filter:grayscale(.55) brightness(.82) drop-shadow(0 2px 2px rgba(0,0,0,.28));}',
    '.hero-card:not(.owned) .uc-hero-img{filter:grayscale(.7) brightness(.72);}',
    '.unit-card.locked-training_yard .uc-art canvas{filter:grayscale(.85) brightness(.72);}',
    '.unit-card.locked-training_yard .uc-cost{opacity:.55;}',
    '.unit-card.locked-training_yard .uc-btns .btn{filter:grayscale(.8) brightness(.85);opacity:.7;}',
    '.uc-lock{position:absolute;inset:0;z-index:2;display:flex;flex-direction:column;align-items:center;',
    '  justify-content:center;gap:2px;padding:2px;border-radius:10px;background:rgba(12,18,32,.5);',
    '  color:#fff;font-size:12px;font-weight:800;text-align:center;line-height:1.1;}',
    '.uc-lock svg{width:26px;height:26px;filter:brightness(1.45) drop-shadow(0 2px 2px rgba(0,0,0,.45));}',
    '.uc-lock b{font-size:13px;}',
    '.uc-count{position:absolute;right:0;top:0;z-index:3;background:rgba(0,0,0,.62);border-radius:999px;',
    '  font-size:12px;padding:1px 8px;color:#b8f7c4;}',
    '.uc-name{font-size:15px;line-height:1.1;text-align:center;}',
    '.uc-lvl{font-size:14px;color:#c3cee4;}',
    '.uc-lvl .uc-next{color:#b8f7c4;font-weight:800;}',
    '.uc-cost{display:flex;align-items:center;gap:3px;font-size:14px;color:var(--elixir-light,#9FE6FF);line-height:1;}',
    '.uc-cost.gold{color:#ffe9a8;} .uc-cost.dark{color:#cbb6ff;} .uc-cost.gems{color:#bff2ff;}',
    '.uc-cost svg{width:18px;height:18px;}',
    '.uc-btns{display:flex;gap:5px;width:100%;margin-top:2px;}',
    '.uc-btns .btn{height:56px;min-height:56px;padding:0 6px;font-size:19px;border-radius:14px;}',
    '.uc-btns .uc-add{flex:1;min-width:0;}',
    '.uc-btns .uc-x5{width:56px;min-width:56px;font-size:16px;}',
    '.army-tabs{display:flex;gap:8px;flex:none;padding-top:6px;border-top:2px solid rgba(0,0,0,.25);',
    '  max-width:520px;margin-left:auto;margin-right:auto;}',
    '.atab{flex:1;min-height:58px;border-radius:14px;border:3px solid var(--line);background:#22304d;',
    '  color:var(--dim);font:inherit;font-size:15px;display:flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;}',
    '.atab svg{width:24px;height:24px;}',
    '@media (max-width:430px){.army-tabs{gap:5px;}.atab{font-size:12px;gap:3px;min-height:56px;}.atab svg{width:20px;height:20px;}}',
    '.atab.active{background:linear-gradient(180deg,#ffe28a,var(--accent-2));color:#3a2a00;}',
    '.army-hint{font-size:14px;color:var(--dim);text-align:center;padding:8px;}',
    '.army-empty{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;gap:12px;',
    '  padding:24px 10px;text-align:center;color:var(--dim);}',
    '.army-empty .empty-title{font-size:16px;color:var(--text);line-height:1.25;}',
    '.army-empty > svg{width:54px;height:54px;opacity:.6;}',
    '.hero-row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;}',
    '.hero-locked{width:124px;padding:8px;border-radius:16px;background:rgba(0,0,0,.22);',
    '  border:2px dashed rgba(255,255,255,.2);display:flex;flex-direction:column;align-items:center;gap:3px;}',
    '.hero-locked .uc-art{height:66px;width:100%;}',
    '.hero-locked canvas{width:100%;height:100%;display:block;filter:brightness(0) opacity(.34);}',
    '.hero-locked b{font-size:14px;}',
    '.hero-locked span{font-size:12px;color:var(--dim);}',
    '.heroes-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:6px 0 2px;}',
    '.heroes-grid .unit-card{margin:0;}',
    '.heroes-grid .hero-card{padding:5px;gap:3px;border-radius:14px;min-width:0;}',
    '.heroes-grid .hero-card .uc-art{height:74px;}',
    '.hero-card .uc-name{font-size:13px;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.hero-card .uc-lvl{font-size:12px;line-height:1.1;}',
    '.hero-card .uc-btns .btn{height:38px;min-height:38px;font-size:14px;white-space:nowrap;line-height:1;',
    '  padding:0 4px;border-radius:11px;}',
    '.heroes-note{display:flex;align-items:center;gap:8px;background:rgba(0,0,0,.2);border-radius:14px;',
    '  padding:8px 10px;margin:0 0 4px;font-size:14px;line-height:1.25;color:#c9d6ee;text-align:left;}',
    '.heroes-hint{font-size:12px;line-height:1.25;color:#b9c8e2;text-align:center;margin:0 0 4px;}',
    '.heroes-note svg{width:24px;height:24px;flex:none;}',
    '.heroes-note b{color:#fff;}',
    '.uc-hero-role{display:block;max-width:100%;font-size:10px;line-height:1.15;font-weight:800;',
    '  color:#cfe0ff;padding:2px 6px;border-radius:999px;background:rgba(0,0,0,.24);',
    '  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.uc-hero-ab{display:flex;align-items:center;justify-content:center;gap:2px;max-width:100%;',
    '  font-size:10.5px;line-height:1.15;font-weight:800;color:#ffe28a;min-width:0;}',
    '.uc-hero-ab span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.uc-hero-more{display:flex;align-items:center;justify-content:center;gap:3px;width:100%;',
    '  min-height:26px;padding:2px 4px;border:0;border-radius:9px;background:rgba(0,0,0,.16);',
    '  color:#a9c8ff;font:inherit;font-size:11px;font-weight:800;line-height:1.1;cursor:pointer;}',
    '.uc-hero-more svg{width:14px;height:14px;flex:none;}',
    '.uc-hero-more:active{transform:translateY(1px);background:rgba(0,0,0,.28);}',
    '.uc-hero-note{display:flex;align-items:center;justify-content:center;gap:4px;min-width:0;',
    '  font-size:10.5px;line-height:1.15;color:#ffcf9a;text-align:center;}',
    '.uc-hero-note span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.uc-hero-note svg{width:13px;height:13px;flex:none;}',
    '.uc-hero-meta{display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;line-height:1;}',
    '.uc-hero-meta .uc-cost{font-size:13px;}',
    '.uc-hero-meta .uc-cost svg{width:16px;height:16px;}',
    '.uc-hero-time{display:flex;align-items:center;justify-content:center;gap:3px;font-size:11px;',
    '  line-height:1.1;color:#cfe0ff;white-space:nowrap;}',
    '.uc-hero-time svg{width:13px;height:13px;flex:none;}',
    '.uc-hero-up{width:100%;display:flex;flex-direction:column;gap:2px;margin-top:1px;}',
    '.uc-hero-up-line{display:flex;align-items:center;justify-content:space-between;gap:4px;',
    '  font-size:10.5px;line-height:1.1;color:#b8f7c4;font-weight:800;min-width:0;}',
    '.uc-hero-up-line span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.uc-hero-up-time{flex:none;color:#ffe28a;font-variant-numeric:tabular-nums;}',
    '.uc-hero-up-bar{height:8px;margin:0;}',
    '.uc-hero-boost{display:flex;align-items:center;justify-content:center;gap:4px;width:100%;',
    '  min-height:32px;padding:2px 4px;border-radius:10px;border:2px solid #1f6b31;',
    '  background:linear-gradient(180deg,#8aea9e,#43b45b);color:#0d3a18;font:inherit;',
    '  font-size:12px;font-weight:900;line-height:1;cursor:pointer;box-shadow:0 2px 0 rgba(0,0,0,.28);}',
    '.uc-hero-boost svg{width:15px;height:15px;flex:none;}',
    '.uc-hero-boost.poor{filter:grayscale(.5) brightness(.9);opacity:.85;}',
    '.uc-hero-boost:active{transform:translateY(1px);box-shadow:0 1px 0 rgba(0,0,0,.28);}',
    /* Подробности героя в отдельной модалке */
    '.hero-det{display:flex;flex-direction:column;gap:8px;}',
    '.hero-det-head{display:flex;align-items:center;gap:10px;min-width:0;}',
    '.hero-det-art{width:86px;height:104px;flex:none;}',
    '.hero-det-info{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:3px;}',
    '.hero-det-name{font-size:18px;font-weight:900;line-height:1.15;color:#fff;}',
    '.hero-det-lvl{font-size:13px;color:#c3cee4;}',
    '.hero-det-sec{background:rgba(0,0,0,.2);border-radius:12px;padding:7px 9px;}',
    '.hero-det-h{font-size:12.5px;font-weight:900;color:#ffe28a;line-height:1.2;margin-bottom:3px;}',
    '.hero-det-text{font-size:12.5px;line-height:1.35;color:#dbe4f7;}',
    '.hero-det-sub{font-size:11.5px;line-height:1.3;color:#9fb2d4;margin-top:3px;}',
    '.hero-det-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;}',
    '.hero-det-stat{display:flex;flex-direction:column;gap:1px;font-size:11px;color:#9fb2d4;}',
    '.hero-det-stat b{font-size:13px;color:#fff;}',
    '.hero-det-stat .up{color:#b8f7c4;}',
    '.hero-det-row{display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;font-size:13px;font-weight:800;}',
    '.hero-det-row .uc-cost{font-size:13px;}',
    '.hero-det-row .uc-cost svg{width:16px;height:16px;}',
    '.hero-det-row .uc-hero-time{font-size:12px;}',
    '.hero-det-row .uc-hero-time svg{width:14px;height:14px;}',
    '@media (min-width:760px){.heroes-grid{grid-template-columns:repeat(5,minmax(0,1fr));gap:9px;}',
    '  .heroes-grid .hero-card{padding:6px;gap:4px;}',
    '  .heroes-grid .hero-card .uc-art{height:92px;}',
    '  .hero-card .uc-name{font-size:14px;}',
    '  .hero-card .uc-lvl{font-size:12.5px;}',
    '  .uc-hero-role{font-size:10.5px;}',
    '  .uc-hero-ab{font-size:11px;}',
    '  .hero-card .uc-btns .btn{height:40px;min-height:40px;font-size:15px;}',
    '}',
    '@media (max-width:699px){',
    '  .hero-card .uc-btns .btn{height:36px;min-height:36px;font-size:13px;}',
    '  .uc-hero-boost{min-height:30px;font-size:11.5px;}',
    '  .hero-card .uc-lvl{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '  .uc-hero-note{width:100%;max-width:100%;}',
    '}',
    '@media (max-width:370px){.heroes-grid{gap:6px;}.heroes-grid .hero-card{padding:4px;}',
    '  .hero-card .uc-btns .btn{font-size:12px;padding:0 4px;overflow:hidden;text-overflow:ellipsis;}',
    '  .heroes-grid .hero-card .uc-art{height:68px;}',
    '  .hero-card .uc-name{font-size:12px;}.uc-hero-role{font-size:9.5px;}.uc-hero-ab{font-size:10px;}',
    '  .hero-det-art{width:72px;height:88px;}}',

    /* --- шаблоны армии --- */
    '.army-presets-wrap{flex:none;margin:0 auto 7px;width:100%;max-width:980px;}',
    '.army-presets{background:rgba(0,0,0,.18);border:2px solid rgba(255,255,255,.07);',
    '  border-radius:16px;padding:6px 8px 7px;}',
    '.preset-head{display:flex;align-items:center;gap:6px;margin:0 0 5px;',
    '  font-size:14px;font-weight:900;color:#cdd8ee;line-height:1;}',
    '.preset-head svg{width:20px;height:20px;flex:none;}',
    '.preset-head .preset-hint{margin-left:auto;font-size:11.5px;color:var(--dim);font-weight:800;}',
    '.preset-row{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 3px;scrollbar-width:none;}',
    '.preset-row::-webkit-scrollbar{display:none;}',
    '.preset-card{flex:0 0 226px;min-height:96px;display:flex;flex-direction:column;gap:4px;',
    '  background:linear-gradient(180deg,rgba(70,88,138,.55),rgba(34,48,77,.7));',
    '  border:2px solid rgba(0,0,0,.35);border-radius:14px;padding:6px 7px;}',
    '.preset-card.empty{border-style:dashed;background:rgba(0,0,0,.18);',
    '  align-items:stretch;justify-content:center;}',
    '@media (min-width:700px){.preset-card{flex:1 1 0;min-width:0;}}',
    '.preset-top{display:flex;align-items:center;gap:5px;min-width:0;}',
    '.preset-name{flex:1;min-width:0;font-size:14px;font-weight:900;line-height:1.1;',
    '  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.preset-units{display:flex;align-items:center;gap:4px;min-height:32px;overflow:hidden;}',
    '.preset-chip{display:flex;align-items:center;gap:2px;background:rgba(0,0,0,.3);',
    '  border-radius:999px;padding:1px 5px 1px 1px;flex:none;}',
    '.preset-chip .preset-ico{position:relative;width:28px;height:28px;flex:none;}',
    '.preset-chip canvas{width:28px;height:28px;display:block;}',
    '.preset-chip .uc-unit-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;',
    '  opacity:0;visibility:hidden;pointer-events:none;z-index:1;}',
    '.preset-ico.has-img canvas{visibility:hidden;}',
    '.preset-ico.has-img .uc-unit-img{opacity:1;visibility:visible;}',
    '.preset-chip b{font-size:11.5px;line-height:1;color:#dbe4f7;white-space:nowrap;}',
    '.preset-more{font-size:12px;font-weight:900;color:var(--dim);flex:none;}',
    '.preset-empty-txt{font-size:13px;color:var(--dim);text-align:center;margin-bottom:4px;}',
    '.preset-empty .btn{min-height:56px;font-size:15px;border-radius:12px;}',
    '.preset-foot{display:flex;align-items:center;gap:5px;margin-top:auto;}',
    '.preset-status{flex:1;min-width:0;font-size:11.5px;font-weight:800;color:var(--dim);',
    '  line-height:1.1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.preset-status.ok{color:#b8f7c4;}',
    '.preset-status.warn{color:#ffcf9a;}',
    '.preset-apply{min-height:56px;font-size:15px;padding:0 12px;border-radius:12px;flex:none;}',
    '.preset-apply:disabled{filter:grayscale(.6) brightness(.9);opacity:.75;box-shadow:none;}',
    '.preset-tool{flex:none;min-height:32px;padding:0 5px;border-radius:9px;border:2px solid rgba(0,0,0,.35);',
    '  background:rgba(0,0,0,.24);color:#cdd8ee;font:inherit;font-size:10.5px;font-weight:800;',
    '  display:flex;align-items:center;justify-content:center;gap:2px;cursor:pointer;line-height:1;}',
    '.preset-tool svg{width:15px;height:15px;}',
    '.preset-tool:active{transform:translateY(1px);}',
    '.preset-tool.del{color:#ffb3a8;}',
    '@media (max-width:430px){',
    '  .preset-card{flex:1 1 0;min-width:0;padding:7px 5px;}',
    '  .preset-empty-txt{font-size:12px;}',
    '  .preset-name{font-size:12px;}',
    '  .preset-empty .btn{font-size:13px;padding:0 4px;}',
    '  .preset-apply{font-size:13px;padding:0 7px;}',
    '  .preset-row{gap:6px;}',
    '  .preset-head{font-size:13px;}',
    '  .preset-hint{display:none;}',
    '}',

    /* --- карточка здания --- */
    '.sky-sheet{z-index:36;padding:12px 12px 14px;}',
    '.sky-sheet .sheet-head{gap:10px;align-items:flex-start;}',
    '.sky-sheet .sheet-art{width:64px;height:64px;}',
    '.sky-sheet .sheet-art canvas{width:100%;height:100%;display:block;}',
    '.sheet-title-wrap{flex:1;min-width:0;padding-top:1px;}',
    '.sky-sheet .sheet-title{font-size:20px;}',
    '.sky-sheet .sheet-sub{font-size:14px;}',
    '.sky-sheet .stat-row{margin-top:8px;}',
    '.sky-sheet .stat{padding:5px 9px;font-size:14px;}',
    '.sky-sheet .stat b{font-size:17px;}',
    '.sky-sheet .stat .up{font-size:14px;margin-left:2px;}',
    '.sheet-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;}',
    '.sheet-train{min-height:58px;font-size:19px;gap:8px;}',
    '.sheet-train svg{width:28px;height:28px;}',
    '.sheet-main .btn{width:100%;padding:0 6px;font-size:16px;gap:5px;}',
    '.sheet-main .btn svg{width:22px;height:22px;}',
    '.sheet-main .btn-cost{font-size:15px;margin-left:2px;}',
    '.sheet-main .btn-icon{width:auto;}',
    '.sheet-main .sheet-boost{font-size:17px;}',
    '.sheet-boost .btn-cost{font-size:16px;}',
    '.sheet-timer{flex-direction:column;gap:4px;padding:6px 8px;align-items:stretch;}',
    '.sheet-timer-row{display:flex;align-items:center;justify-content:center;gap:5px;line-height:1.1;}',
    '.sheet-timer .sheet-bar{display:block;height:8px;margin-top:1px;}',
    '.sheet-bar{height:12px;flex:none;}',
    '.btn-cost{display:inline-flex;align-items:center;gap:3px;margin-left:4px;font-size:17px;}',
    '.btn-cost.elixir{color:var(--elixir-light,#9FE6FF);}',
    '.btn-cost.dark{color:#cbb6ff;}',
    '.btn-cost.gems{color:#bff2ff;}',
    '.btn-cost svg{width:20px;height:20px;}',
    '.citadel-gate{display:flex;flex-direction:column;gap:5px;margin-top:9px;padding:8px 10px;',
    '  border-radius:16px;background:rgba(0,0,0,.24);border:3px solid rgba(255,207,87,.55);}',
    '.citadel-gate.done{border-color:rgba(84,201,107,.75);background:rgba(84,201,107,.12);}',
    '.cg-title{display:flex;align-items:center;gap:6px;font-size:16px;font-weight:900;color:#ffe28a;}',
    '.citadel-gate.done .cg-title{color:#b8f7c4;}',
    '.cg-title svg{width:24px;height:24px;flex:none;}',
    '.dep-note{display:flex;align-items:flex-start;gap:6px;background:rgba(127,183,255,.12);',
    '  border:2px solid rgba(127,183,255,.28);border-radius:12px;padding:7px 9px;',
    '  font-size:13px;line-height:1.25;color:#cfe4ff;}',
    '.dep-note svg{width:20px;height:20px;flex:none;margin-top:1px;}',
    '.cg-row{display:flex;align-items:center;gap:8px;font-size:16px;line-height:1.15;',
    '  padding:5px 7px;border-radius:12px;background:rgba(0,0,0,.18);}',
    '.cg-row.ok{background:rgba(84,201,107,.18);}',
    '.cg-check{width:28px;height:28px;flex:none;display:flex;align-items:center;justify-content:center;',
    '  border-radius:50%;background:rgba(255,255,255,.12);}',
    '.cg-row.ok .cg-check{background:#43b45b;}',
    '.cg-check svg{width:18px;height:18px;filter:brightness(0) invert(1);}',
    '.cg-txt{flex:1;min-width:0;}',
    '.cg-txt b{color:#fff;font-size:17px;}',
    '.cg-row.ok .cg-txt b{color:#b8f7c4;}',
    '@media (max-width:380px){.cg-row{font-size:15px;}.cg-txt b{font-size:16px;}}',

    /* --- Небесная крепость (клан, казна, подкрепления) --- */
    '.fort-wrap{display:flex;flex-direction:column;gap:8px;margin-top:9px;}',
    '.fort-card{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-radius:16px;',
    '  background:rgba(0,0,0,.24);border:2px solid rgba(255,255,255,.1);min-width:0;}',
    '.fort-card.clan{border-color:rgba(127,183,255,.35);}',
    '.fort-card.spoils{border-color:rgba(255,207,87,.45);}',
    '.fort-card.garrison{border-color:rgba(84,201,107,.35);}',
    '.fort-title{display:flex;align-items:center;gap:6px;font-size:15px;font-weight:900;color:#ffe28a;',
    '  line-height:1.15;min-width:0;}',
    '.fort-title svg{width:22px;height:22px;flex:none;}',
    '.fort-title span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.fort-clan-line{display:flex;align-items:center;gap:6px;font-size:14px;line-height:1.2;',
    '  color:#e7efff;min-width:0;word-break:break-word;}',
    '.fort-clan-line b{color:#fff;}',
    '.fort-badges{display:flex;flex-wrap:wrap;gap:4px;margin-top:2px;}',
    '.fort-badge{display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;background:rgba(255,207,87,.18);',
    '  color:#ffe9a8;font-size:11px;font-weight:900;line-height:1.2;white-space:nowrap;}',
    '.fort-badge.war{background:rgba(229,83,61,.2);color:#ffb3a8;}',
    '.fort-badge.wait{background:rgba(127,183,255,.2);color:#cfe6ff;}',
    '.fort-note{font-size:13px;line-height:1.25;color:#c9d6ee;margin:0;word-break:break-word;}',
    '.fort-empty{font-size:13px;line-height:1.25;color:var(--dim);}',
    '.fort-res{display:flex;flex-wrap:wrap;gap:5px;}',
    '.fort-chip{display:inline-flex;align-items:center;gap:4px;padding:3px 7px;border-radius:999px;',
    '  background:rgba(0,0,0,.28);font-size:13px;font-weight:800;line-height:1.15;color:#e7efff;white-space:nowrap;}',
    '.fort-chip svg{width:17px;height:17px;flex:none;}',
    '.fort-chip.gold b{color:#ffe28a;} .fort-chip.elixir b{color:#9FE6FF;}',
    '.fort-chip.dark b{color:#cbb6ff;} .fort-chip.gems b{color:#bff2ff;}',
    '.fort-list{display:flex;flex-direction:column;gap:4px;}',
    '.fort-unit{display:flex;align-items:center;gap:6px;padding:4px 7px;border-radius:10px;',
    '  background:rgba(0,0,0,.2);font-size:13px;line-height:1.2;min-width:0;}',
    '.fort-unit-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#e7efff;}',
    '.fort-unit-count{flex:none;font-weight:900;color:#fff;}',
    '.fort-unit-seats{flex:none;font-size:12px;color:#c9d6ee;white-space:nowrap;}',
    '.fort-garr-sum{font-size:13px;color:#c9d6ee;line-height:1.2;}',
    '.fort-garr-sum b{color:#fff;}',
    '.fort-btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:2px;}',
    '.fort-btn{flex:1 1 130px;min-width:0;min-height:46px;padding:6px 8px;font-size:14px;line-height:1.15;',
    '  gap:5px;white-space:normal;text-align:center;}',
    '.fort-btn svg{width:20px;height:20px;flex:none;}',
    '.fort-btn:disabled{filter:grayscale(.6) brightness(.9);opacity:.75;box-shadow:none;}',
    '@media (max-width:360px){',
    '  .fort-card{padding:7px 8px;gap:5px;}',
    '  .fort-title{font-size:14px;}',
    '  .fort-clan-line,.fort-note{font-size:12.5px;}',
    '  .fort-btn{flex:1 1 100%;min-height:44px;font-size:13px;}',
    '}',
    '.sky-sheet .sheet-actions{margin-top:10px;align-items:flex-start;}',
    '.sky-sheet .sheet-actions .btn-icon{height:56px;min-height:56px;align-self:flex-start;}',
    '@media (max-width:380px){',
    '  .sky-sheet .sheet-title{font-size:18px;}',
    '  .sheet-main .btn{font-size:15px;gap:4px;padding:0 4px;}',
    '  .sheet-main .btn svg{width:20px;height:20px;}',
    '  .sheet-main .btn-cost{font-size:14px;}',
    '  .sheet-main .sheet-timer{font-size:14px;}',
    '}',

    /* --- настройки --- */
    '.set-row{display:flex;align-items:center;gap:10px;background:rgba(0,0,0,.2);border-radius:16px;padding:8px 10px;margin-bottom:8px;}',
    '.set-ico{width:38px;height:38px;flex:none;display:flex;align-items:center;justify-content:center;}',
    '.set-ico svg{width:32px;height:32px;}',
    '.set-label{flex:1;font-size:17px;}',
    '.sky-toggle{min-width:116px;min-height:56px;padding:0 12px;border-radius:16px;border:3px solid var(--line);',
    '  font:inherit;font-size:16px;display:flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;',
    '  background:linear-gradient(180deg,#46588a,#2b3a5b);color:#dbe4f7;box-shadow:0 4px 0 rgba(0,0,0,.3);}',
    '.sky-toggle svg{width:22px;height:22px;}',
    '.sky-toggle.on{background:linear-gradient(180deg,#8aea9e,#43b45b);color:#0d3a18;}',
    '.set-vols{display:flex;flex-direction:column;gap:8px;margin-bottom:8px;}',
    '.set-vol{background:rgba(0,0,0,.2);border-radius:16px;padding:8px 10px 6px;}',
    '.set-vol-head{display:flex;align-items:center;gap:8px;}',
    '.set-vol-ico{width:34px;height:34px;flex:none;display:flex;align-items:center;justify-content:center;}',
    '.set-vol-ico svg{width:30px;height:30px;}',
    '.set-vol-label{flex:1;font-size:17px;font-weight:800;}',
    '.set-vol-val{font-size:18px;font-weight:900;color:#ffe28a;min-width:52px;text-align:right;',
    '  font-variant-numeric:tabular-nums;}',
    '.set-vol.muted .set-vol-val{color:var(--dim);}',
    '.set-vol-mute{min-width:62px;min-height:44px;padding:0 10px;border-radius:12px;border:3px solid var(--line);',
    '  font:inherit;font-size:14px;font-weight:900;background:linear-gradient(180deg,#46588a,#2b3a5b);color:#dbe4f7;',
    '  box-shadow:0 3px 0 rgba(0,0,0,.3);cursor:pointer;}',
    '.set-vol.muted .set-vol-mute{background:linear-gradient(180deg,#6a4450,#3d2a33);color:#ffb3a8;}',
    '.vol-range{-webkit-appearance:none;appearance:none;display:block;width:100%;height:44px;margin:0;',
    '  background:transparent;touch-action:pan-y;cursor:pointer;--v:50%;}',
    '.vol-range::-webkit-slider-runnable-track{height:16px;border-radius:9px;border:2px solid var(--line);',
    '  background:linear-gradient(90deg,#8aea9e 0 var(--v),#22304d var(--v) 100%);}',
    '.vol-range::-webkit-slider-thumb{-webkit-appearance:none;width:32px;height:32px;margin-top:-10px;border-radius:50%;',
    '  background:radial-gradient(circle at 35% 30%,#fff,#ffd257 60%,#d99a1b);border:3px solid #2b3a5b;',
    '  box-shadow:0 3px 0 rgba(0,0,0,.35);}',
    '.vol-range::-moz-range-track{height:16px;border-radius:9px;border:2px solid var(--line);background:#22304d;}',
    '.vol-range::-moz-range-progress{height:16px;border-radius:9px;background:#8aea9e;}',
    '.vol-range::-moz-range-thumb{width:32px;height:32px;border-radius:50%;border:3px solid #2b3a5b;',
    '  background:radial-gradient(circle at 35% 30%,#fff,#ffd257 60%,#d99a1b);box-shadow:0 3px 0 rgba(0,0,0,.35);}',
    '.vol-range:focus-visible{outline:3px solid var(--accent);outline-offset:2px;border-radius:12px;}',
    '.set-quality{margin:2px 0 8px;}',
    '.set-quality .set-section{margin-top:8px;}',
    '.set-q-row{display:flex;gap:6px;align-items:stretch;}',
    '.set-q-btn{flex:1 1 0;min-width:0;min-height:52px;padding:6px 4px;border-radius:14px;',
    '  border:3px solid var(--line);background:linear-gradient(180deg,#46588a,#2b3a5b);color:#dbe4f7;',
    '  font:inherit;font-size:14px;font-weight:800;line-height:1.1;cursor:pointer;',
    '  display:flex;align-items:center;justify-content:center;text-align:center;',
    '  box-shadow:0 4px 0 rgba(0,0,0,.3);}',
    '.set-q-btn.active{background:linear-gradient(180deg,#ffe28a,#ffb01f);color:#3a2a00;',
    '  box-shadow:0 4px 0 rgba(110,70,0,.35);}',
    '.set-q-btn:focus-visible{outline:3px solid var(--accent);outline-offset:2px;}',
    '.set-q-hint{margin-top:6px;font-size:14px;line-height:1.25;color:var(--dim);font-weight:700;text-align:center;}',
    '.set-wide{width:100%;margin-top:8px;}',
    '.how-list{display:flex;flex-direction:column;gap:10px;margin:4px 0 8px;}',
    '.how-row{display:flex;align-items:center;gap:10px;background:rgba(0,0,0,.2);border-radius:14px;padding:8px 10px;font-size:16px;}',
    '.how-row svg{width:34px;height:34px;flex:none;}',
    '.set-section{display:flex;align-items:center;gap:8px;margin:14px 0 6px;font-size:17px;color:var(--dim);}',
    '.set-section svg{width:24px;height:24px;}',
    '.soon-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;}',
    '.soon-item{display:flex;align-items:center;gap:7px;background:rgba(0,0,0,.2);border-radius:12px;',
    '  padding:8px 10px;font-size:15px;color:#dbe4f7;line-height:1.15;}',
    '.soon-item .dot{width:9px;height:9px;border-radius:50%;background:var(--accent);flex:none;}',
    '.soon-more{grid-column:1/-1;text-align:center;color:var(--dim);font-size:15px;padding:4px 0 0;}',

    /* --- док --- */
    '.dock-btn .lbl{font-size:14px;line-height:1;letter-spacing:-.4px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.dock-btn.big .lbl{font-size:15px;}',
    '@media (max-width:520px){',
    '  #dock{gap:6px;}',
    '  .dock-btn{width:80px;}',
    '  .dock-btn.big{width:96px;}',
    '  .dock-btn .lbl{font-size:14px;letter-spacing:-.5px;}',
    '}',
    '@media (max-width:370px){.dock-btn{width:78px;}.dock-btn.big{width:92px;}}',
    '@media (min-width:521px) and (max-width:899px){',
    '  #dock{gap:8px;}',
    '  .dock-btn{width:82px;height:82px;}',
    '  .dock-btn.big{width:96px;height:96px;}',
    '}',
    'body.sky-panel-open #collect-all{visibility:hidden !important;pointer-events:none !important;}',
    '.how-row.hero-how{background:rgba(255,207,87,.12);}',
    /* Смартфон в горизонтали: панели занимают весь экран, крестик сверху виден;
       док компактный и ровно выровнен с правым столбиком «В бой» 84×84
       (перебивает размеры из (min-width:521px) and (max-width:899px)). */
    '@media (orientation: landscape) and (max-height: 560px) and (max-width: 1024px){',
    '  .shop, .sky-army{top:calc(8px + var(--safe-t));border-radius:18px 18px 0 0;}',
    '  #dock{align-items:flex-end;gap:8px;}',
    '  .dock-btn{width:64px;height:64px;border-radius:18px;gap:1px;padding:0;}',
    '  .dock-btn svg{width:28px;height:28px;}',
    '  .dock-btn.big{width:84px;height:84px;border-radius:22px;margin-bottom:0;}',
    '  .dock-btn.big svg{width:38px;height:38px;}',
    '  .dock-btn .lbl{font-size:12px;letter-spacing:-.3px;}',
    '  .dock-btn.big .lbl{font-size:13px;}',
    '}'
  ].join('\n'));

  /* ================================================================
     Модалки
     ================================================================ */
  let modalBG = null;
  let modalPanel = null;
  let modalReturnFocus = null;
  let modalKeyHandler = null;
  let modalOnClose = null;
  let modalInert = [];
  let modalSeq = 0;
  let modalDismissible = true;

  /* ================================================================
     Очередь всплывающих уведомлений/подсказок
     ----------------------------------------------------------------
     Показывает строго одно уведомление за раз. Уведомление ждёт, пока
     закрыты чужие модалки, профиль, панели, consent-gate и оверлей
     обучения; после закрытия текущей модалки следующая запускается
     с небольшой задержкой. Повторный enqueue с тем же id игнорируется.
     ================================================================ */
  const NOTICE_DELAY_MS = 200;
  const NOTICE_RETRY_MS = 400;
  let noticeQueue = [];
  let noticeActive = null;
  let noticeSeq = 0;
  let noticePumpTimer = null;

  function noticeUnref(timer) {
    try { if (timer && typeof timer.unref === 'function') timer.unref(); } catch (e) { /* ignore */ }
    return timer;
  }

  function bodyHasClass(cls) {
    try {
      const b = document && document.body;
      return !!(b && b.classList && typeof b.classList.contains === 'function' &&
        b.classList.contains(cls));
    } catch (e) { return false; }
  }

  function noticeElementVisible(id) {
    try {
      const el = document && typeof document.getElementById === 'function'
        ? document.getElementById(id) : null;
      if (!el) return false;
      if (el.hidden) return false;
      if (el.classList && typeof el.classList.contains === 'function' &&
          el.classList.contains('hidden')) return false;
      return true;
    } catch (e) { return false; }
  }

  function noticeBlocked() {
    if (modalBG) return true;
    if (UI._profileIsOpen) {
      try { if (UI._profileIsOpen()) return true; } catch (e) { /* ignore */ }
    }
    if (bodyHasClass('sky-consent-open') || bodyHasClass('sky-profile-open') ||
        bodyHasClass('sky-panel-open')) return true;
    if (noticeElementVisible('consent-gate')) return true;
    if (noticeElementVisible('tut-root')) return true;
    try {
      if (document && typeof document.querySelector === 'function' &&
          document.querySelector('#scene-ui .shop, #scene-ui .sky-army, #scene-ui .sheet')) {
        return true;
      }
    } catch (e) { /* ignore */ }
    return false;
  }

  function scheduleNoticePump(delay, force) {
    if (!noticeQueue.length) return;
    const ms = Math.max(0, Number(delay) || 0);
    if (noticePumpTimer) {
      if (!force) return;
      try { clearTimeout(noticePumpTimer); } catch (e) { /* ignore */ }
      noticePumpTimer = null;
    }
    noticePumpTimer = noticeUnref(setTimeout(function () {
      noticePumpTimer = null;
      pumpNotices();
    }, ms));
  }

  function pumpNotices() {
    if (noticeActive) return false;
    if (!noticeQueue.length) return false;
    if (noticeBlocked()) {
      scheduleNoticePump(NOTICE_RETRY_MS, false);
      return false;
    }
    let safety = 0;
    while (noticeQueue.length && !noticeActive && safety++ < 100) {
      if (noticeBlocked()) {
        scheduleNoticePump(NOTICE_RETRY_MS, false);
        return false;
      }
      const item = noticeQueue.shift();
      let ready = true;
      if (typeof item.when === 'function') {
        try { ready = !!item.when(); } catch (e) { ready = false; }
      }
      if (!ready) {
        /* Условие больше не актуально — не держим очередь навсегда;
           вызывающий код при необходимости поставит уведомление снова. */
        if (typeof item.onSkip === 'function') {
          try { item.onSkip('when'); } catch (e) { /* ignore */ }
        }
        continue;
      }
      noticeActive = item;
      let shown = undefined;
      try { shown = item.show(); }
      catch (e) { shown = false; }
      if (!modalBG) {
        /* show() не создал модалку (отказался/ошибка) — освобождаем слот
           и пробуем следующее уведомление. */
        if (noticeActive === item) noticeActive = null;
        if (typeof item.onSkip === 'function') {
          try { item.onSkip(shown === false ? 'show-false' : 'no-modal'); } catch (e) { /* ignore */ }
        }
        continue;
      }
      return true;
    }
    return !!noticeActive;
  }

  UI.enqueueNotice = function (opts) {
    opts = opts || {};
    const id = opts.id == null ? '' : String(opts.id);
    if (!id || typeof opts.show !== 'function') return false;
    if (noticeActive && noticeActive.id === id) return false;
    for (let i = 0; i < noticeQueue.length; i++) {
      if (noticeQueue[i] && noticeQueue[i].id === id) return false;
    }
    const item = {
      id: id,
      priority: Number(opts.priority) || 0,
      when: typeof opts.when === 'function' ? opts.when : null,
      show: opts.show,
      onClose: typeof opts.onClose === 'function' ? opts.onClose : null,
      onSkip: typeof opts.onSkip === 'function' ? opts.onSkip : null,
      seq: ++noticeSeq
    };
    noticeQueue.push(item);
    noticeQueue.sort(function (a, b) {
      return (b.priority - a.priority) || (a.seq - b.seq);
    });
    pumpNotices();
    return true;
  };

  UI._pumpNotices = function () { return pumpNotices(); };
  UI._scheduleNoticePump = function (ms) { scheduleNoticePump(ms == null ? 0 : ms, true); };
  UI._noticeQueueState = function () {
    const ids = noticeQueue.map(function (it) { return it && it.id; });
    return {
      active: noticeActive ? noticeActive.id : null,
      activeId: noticeActive ? noticeActive.id : null,
      queued: ids.slice(),
      ids: ids.slice(),
      size: ids.length,
      length: ids.length,
      blocked: noticeBlocked(),
      timer: !!noticePumpTimer
    };
  };

  function modalRoot() {
    let r = document.getElementById('modal-root');
    if (!r) {
      r = document.createElement('div');
      r.id = 'modal-root';
      document.body.appendChild(r);
    }
    return r;
  }

  function modalFocusables(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return [];
    let nodes;
    try {
      nodes = root.querySelectorAll('a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])');
    } catch (e) { return []; }
    const out = [];
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (!el || el.hidden) continue;
      if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') continue;
      if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0 &&
          el.offsetParent === null) continue;
      out.push(el);
    }
    return out;
  }

  function setModalBackgroundInert(hidden) {
    function mark(el) {
      if (!el) return;
      const tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' ||
          tag === 'TEMPLATE' || tag === 'NOSCRIPT') return;
      /* Тосты и live-region оставляем доступными для скринридера. */
      if (el.id === 'toast-root') return;
      let wasInert = false;
      try { wasInert = el.hasAttribute('inert'); } catch (e) { wasInert = false; }
      modalInert.push({
        el: el,
        inert: wasInert,
        ariaHidden: el.getAttribute ? el.getAttribute('aria-hidden') : null
      });
      try { el.setAttribute('aria-hidden', 'true'); } catch (e) { /* ignore */ }
      try { el.setAttribute('inert', ''); } catch (e) { /* ignore */ }
      try { if ('inert' in el) el.inert = true; } catch (e) { /* ignore */ }
    }

    if (hidden) {
      modalInert = [];
      const body = document.body;
      if (!body || !body.children) return;
      const root = modalRoot();
      /* #modal-root может лежать внутри #app. Нельзя делать inert весь #app:
         это заблокирует и само окно. Затемняем только соседей modal-root
         на каждом уровне вложенности до body. */
      let node = root;
      let guard = 0;
      while (node && node !== body && guard++ < 20) {
        const parent = node.parentElement;
        if (!parent) break;
        for (let i = 0; i < parent.children.length; i++) {
          const el = parent.children[i];
          if (!el || el === node || el === root) continue;
          mark(el);
        }
        node = parent;
      }
      if (node !== body) {
        for (let i = 0; i < body.children.length; i++) {
          const el = body.children[i];
          if (!el || el === root) continue;
          mark(el);
        }
      }
    } else {
      for (let i = 0; i < modalInert.length; i++) {
        const rec = modalInert[i];
        const el = rec && rec.el;
        if (!el) continue;
        if (rec.ariaHidden == null) {
          try { el.removeAttribute('aria-hidden'); } catch (e) { /* ignore */ }
        } else {
          try { el.setAttribute('aria-hidden', rec.ariaHidden); } catch (e) { /* ignore */ }
        }
        if (!rec.inert) {
          try { el.removeAttribute('inert'); } catch (e) { /* ignore */ }
          try { if ('inert' in el) el.inert = false; } catch (e) { /* ignore */ }
        }
      }
      modalInert = [];
    }
  }

  function closeModalInternal(restoreFocus) {
    const hadModal = !!modalBG;
    const onCloseCb = modalOnClose;
    modalOnClose = null;
    if (modalKeyHandler) {
      try { document.removeEventListener('keydown', modalKeyHandler, true); } catch (e) { /* ignore */ }
      modalKeyHandler = null;
    }
    if (modalBG && modalBG.parentNode) modalBG.parentNode.removeChild(modalBG);
    modalBG = null;
    modalPanel = null;
    setModalBackgroundInert(false);
    syncPanelOpen();
    if (hadModal && typeof onCloseCb === 'function') {
      try { onCloseCb(); } catch (e) { /* ignore */ }
    }
    if (hadModal) {
      const finished = noticeActive;
      noticeActive = null;
      if (finished && typeof finished.onClose === 'function') {
        try { finished.onClose(); } catch (e) { /* ignore */ }
      }
      /* Закрыта любая модалка (и из очереди, и чужая) — с задержкой
         запускаем следующее уведомление, если модалка не открылась заново. */
      if (noticeQueue.length) scheduleNoticePump(NOTICE_DELAY_MS, true);
    } else if (noticeActive && !modalBG) {
      noticeActive = null;
    }
    const target = modalReturnFocus;
    modalReturnFocus = null;
    if (restoreFocus && target && target !== document.body &&
        typeof target.focus === 'function') {
      let connected = true;
      try {
        if (document.body && typeof document.body.contains === 'function') {
          connected = document.body.contains(target);
        } else if (typeof document.contains === 'function') {
          connected = document.contains(target);
        }
      } catch (e) { connected = false; }
      if (connected) {
        try { target.focus({ preventScroll: true }); }
        catch (e) { try { target.focus(); } catch (e2) { /* ignore */ } }
      }
    }
  }

  const KIND_CLASS = { primary: 'btn-primary', green: 'btn-green', red: 'btn-red', dark: 'btn-dark', plain: '' };

  UI.modal = function (opts) {
    opts = opts || {};
    const root = modalRoot();
    const hadModal = !!modalBG;
    const returnFocus = hadModal ? modalReturnFocus : (document.activeElement || null);
    if (hadModal) closeModalInternal(false);
    else {
      modalBG = null;
      modalPanel = null;
    }
    modalReturnFocus = returnFocus;
    modalDismissible = opts.dismissible !== false;

    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    const panel = document.createElement('div');
    panel.className = 'modal panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('tabindex', '-1');
    modalSeq += 1;
    const titleId = opts.title ? 'sky-modal-title-' + modalSeq : '';
    if (titleId) panel.setAttribute('aria-labelledby', titleId);
    else panel.setAttribute('aria-label', opts.ariaLabel || 'Окно');

    /* Явный пустой массив actions: [] означает «без нижней кнопки»
       (например, у хаба «Прогресс» есть крестик и Escape). Если actions
       не передан вовсе — оставляем привычную кнопку «Понятно». */
    let actions = Array.isArray(opts.actions) ? opts.actions.slice() : null;
    if (actions === null) actions = [{ label: 'Понятно', kind: 'primary' }];

    panel.innerHTML = [
      '<button type="button" class="sky-close sky-modal-x" data-close aria-label="Закрыть">' + icon('x') + '</button>',
      opts.icon ? '<div class="modal-icon">' + icon(opts.icon) + '</div>' : '',
      opts.title ? '<div class="modal-title"' + (titleId ? ' id="' + titleId + '"' : '') + '>' + esc(opts.title) + '</div>' : '',
      opts.text ? '<div class="modal-text">' + esc(opts.text) + '</div>' : '',
      opts.bodyHTML ? '<div class="modal-body">' + opts.bodyHTML + '</div>' : '',
      '<div class="modal-actions"></div>'
    ].join('');

    const row = panel.querySelector('.modal-actions');
    if (row) actions.forEach(function (act) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ' + (KIND_CLASS[act.kind] || '');
      if (act.disabled) b.disabled = true;
      b.innerHTML = (act.icon ? icon(act.icon) : '') + '<span>' + esc(act.label || '') + '</span>';
      b.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (act.disabled) return;
        UI.closeModal();
        if (typeof act.onClick === 'function') act.onClick(ev);
      });
      row.appendChild(b);
    });

    panel.querySelector('[data-close]').addEventListener('click', function () {
      UI.closeModal();
    });

    if (opts.dismissible !== false) {
      bg.addEventListener('click', function (ev) {
        if (ev.target === bg) UI.closeModal();
      });
    }

    bg.appendChild(panel);
    root.appendChild(bg);
    modalBG = bg;
    modalPanel = panel;
    modalOnClose = typeof opts.onClose === 'function' ? opts.onClose : null;
    syncPanelOpen();
    setModalBackgroundInert(true);

    modalKeyHandler = function (ev) {
      if (!modalBG || !modalPanel) return;
      if (ev.key === 'Escape' || ev.key === 'Esc') {
        ev.preventDefault();
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        if (modalDismissible) UI.closeModal();
        return;
      }
      if (ev.key !== 'Tab') return;
      const items = modalFocusables(modalPanel);
      if (!items.length) {
        ev.preventDefault();
        try { modalPanel.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        return;
      }
      const active = document.activeElement;
      const idx = items.indexOf(active);
      if (ev.shiftKey) {
        if (idx <= 0) {
          ev.preventDefault();
          try { items[items.length - 1].focus(); } catch (e) { /* ignore */ }
        }
      } else if (idx === -1 || idx === items.length - 1) {
        ev.preventDefault();
        try { items[0].focus(); } catch (e) { /* ignore */ }
      }
    };
    try { document.addEventListener('keydown', modalKeyHandler, true); } catch (e) { /* ignore */ }

    /* Фокус внутрь диалога: контейнер получает доступное имя через
       aria-labelledby/aria-label, а Tab ведёт по элементам внутри. */
    try { panel.focus({ preventScroll: true }); }
    catch (e) { try { panel.focus(); } catch (e2) { /* ignore */ } }
    return panel;
  };

  UI.closeModal = function () {
    closeModalInternal(true);
  };
  UI._onPlatformBack = function () {
    if (modalBG && modalBG.parentNode) { UI.closeModal(); return true; }
    return false;
  };

  UI.confirm = function (o) {
    o = o || {};
    UI.modal({
      title: o.title || 'Точно?',
      icon: o.icon || '#i-check',
      text: o.text || '',
      dismissible: o.dismissible !== false,
      actions: [
        {
          label: o.noLabel || 'Отмена',
          kind: 'dark',
          onClick: function () { if (typeof o.onNo === 'function') o.onNo(); }
        },
        {
          label: o.yesLabel || 'Да',
          kind: o.kind || 'primary',
          onClick: function () { if (typeof o.onYes === 'function') o.onYes(); }
        }
      ]
    });
  };

  /* ================================================================
     Рисовалки-превью (с запасным вариантом, если Sky.Art не готов)
     ================================================================ */
  function prep(canvas, w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    const ctx = canvas.getContext('2d');
    // арт рисует в координатах самого канваса (canvas.width / canvas.height)
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return ctx;
  }

  function hasInk(canvas) {
    try {
      const ctx = canvas.getContext('2d');
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 3; i < data.length; i += 32) {
        if (data[i] > 8) return true;
      }
    } catch (e) { return true; }
    return false;
  }

  function tint(hex, amt) {
    if (typeof hex !== 'string' || hex.charAt(0) !== '#' || hex.length < 7) return hex || '#8fb3e0';
    const n = parseInt(hex.slice(1, 7), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.max(0, Math.min(255, Math.round(r + amt)));
    g = Math.max(0, Math.min(255, Math.round(g + amt)));
    b = Math.max(0, Math.min(255, Math.round(b + amt)));
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  function fallbackBuilding(ctx, w, h, def) {
    const col = (def && def.color) || '#8fb3e0';
    const cx = w / 2;
    const cy = h * 0.72;
    const bw = Math.min(w * 0.66, 118);
    const bh = bw * 0.46;
    const ht = bw * 0.36;

    ctx.save();
    // земля
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(cx, cy + bh * 0.2, bw * 0.52, bh * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    const top = { x: cx, y: cy - bh / 2 - ht };
    const right = { x: cx + bw / 2, y: cy - ht };
    const bottom = { x: cx, y: cy + bh / 2 - ht };
    const left = { x: cx - bw / 2, y: cy - ht };
    const baseR = { x: cx + bw / 2, y: cy };
    const baseB = { x: cx, y: cy + bh / 2 };
    const baseL = { x: cx - bw / 2, y: cy };

    ctx.strokeStyle = 'rgba(0,0,0,.4)';
    ctx.lineWidth = 2;

    // левая грань
    ctx.beginPath();
    ctx.moveTo(baseL.x, baseL.y);
    ctx.lineTo(baseB.x, baseB.y);
    ctx.lineTo(bottom.x, bottom.y);
    ctx.lineTo(left.x, left.y);
    ctx.closePath();
    ctx.fillStyle = tint(col, -46);
    ctx.fill();
    ctx.stroke();

    // правая грань
    ctx.beginPath();
    ctx.moveTo(baseR.x, baseR.y);
    ctx.lineTo(baseB.x, baseB.y);
    ctx.lineTo(bottom.x, bottom.y);
    ctx.lineTo(right.x, right.y);
    ctx.closePath();
    ctx.fillStyle = tint(col, -22);
    ctx.fill();
    ctx.stroke();

    // верх
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(right.x, right.y);
    ctx.lineTo(bottom.x, bottom.y);
    ctx.lineTo(left.x, left.y);
    ctx.closePath();
    ctx.fillStyle = tint(col, 30);
    ctx.fill();
    ctx.stroke();

    // дверь
    ctx.fillStyle = 'rgba(40,25,10,.55)';
    ctx.beginPath();
    ctx.ellipse(cx - bw * 0.13, cy + bh * 0.06, bw * 0.075, bh * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function fallbackUnit(ctx, w, h, u) {
    const col = (u && u.color) || '#ffcf57';
    const cx = w / 2;
    const cy = h * 0.58;
    const r = Math.min(w, h) * 0.24;

    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(cx, h * 0.9, r * 1.1, r * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // тело
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.55, r * 0.85, r * 1.15, 0, 0, Math.PI * 2);
    ctx.fillStyle = tint(col, -20);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(0,0,0,.4)';
    ctx.stroke();

    // голова
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.65, r * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd9a8';
    ctx.fill();
    ctx.stroke();

    // шлем
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.72, r * 0.78, Math.PI * 1.02, Math.PI * 1.98);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    ctx.stroke();

    // глаза
    ctx.fillStyle = '#26324a';
    ctx.beginPath();
    ctx.arc(cx - r * 0.26, cy - r * 0.55, r * 0.1, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.26, cy - r * 0.55, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawBuilding(canvas, type, level) {
    if (!canvas) return;
    const d = defOf(type);
    const w = canvas.clientWidth || canvas.parentElement && canvas.parentElement.clientWidth || 130;
    const h = canvas.clientHeight || canvas.parentElement && canvas.parentElement.clientHeight || 84;
    prep(canvas, w, h);

    if (d && d.category === 'trap' && Sky.Art && typeof Sky.Art.trapThumb === 'function') {
      try {
        Sky.Art.trapThumb(canvas, type, level || 1);
        if (hasInk(canvas)) return;
      } catch (e) { /* рисуем запасной вариант */ }
      prep(canvas, w, h);
    }

    if (Sky.Art && typeof Sky.Art.buildingThumb === 'function') {
      try {
        Sky.Art.buildingThumb(canvas, type, level || 1);
        if (hasInk(canvas)) return;
      } catch (e) { /* рисуем запасной вариант */ }
      prep(canvas, w, h);
    }
    const ctx = canvas.getContext('2d');
    fallbackBuilding(ctx, canvas.width, canvas.height, defOf(type));
  }

  function troopIconPath(id) {
    try {
      if (Sky.Assets && typeof Sky.Assets.unitPortraitPath === 'function') {
        const p = Sky.Assets.unitPortraitPath(id, 'icon');
        if (p) return p;
      }
    } catch (e) { /* ignore */ }
    return 'assets3d/troop_portraits/' + id + '/icon.webp';
  }
  function troopPortraitPath(id) {
    try {
      if (Sky.Assets && typeof Sky.Assets.unitPortraitPath === 'function') {
        const p = Sky.Assets.unitPortraitPath(id, 'portrait');
        if (p) return p;
      }
    } catch (e) { /* ignore */ }
    return 'assets3d/troop_portraits/' + id + '/portrait.webp';
  }

  // Уже загруженные 3D-иконки войск: при пересборке разметки (очередь,
  // шаблоны) сразу показываем картинку, чтобы не мелькал старый canvas-портрет.
  const loadedUnitIcons = new Set();
  function unitIconReady(id) {
    try { return loadedUnitIcons.has(troopIconPath(id)); } catch (e) { return false; }
  }

  function drawUnit(canvas, id) {
    if (!canvas) return;
    const w = canvas.clientWidth || canvas.parentElement && canvas.parentElement.clientWidth || 72;
    const h = canvas.clientHeight || canvas.parentElement && canvas.parentElement.clientHeight || 72;
    prep(canvas, w, h);

    if (Sky.Art && typeof Sky.Art.unitThumb === 'function') {
      try {
        Sky.Art.unitThumb(canvas, id);
        if (hasInk(canvas)) return;
      } catch (e) { /* запасной вариант */ }
      prep(canvas, w, h);
    }
    const ctx = canvas.getContext('2d');
    fallbackUnit(ctx, canvas.width, canvas.height, unitOf(id));
  }

  // 3D-спрайты грузятся лениво: когда кадр появился, перерисовываем открытые
  // превью, иначе магазин/армия/карточка остаются с пустыми кружками до переоткрытия.
  let artRefreshTimer = 0;
  function refreshArtPreviews() {
    clearTimeout(artRefreshTimer);
    artRefreshTimer = setTimeout(function () {
      if (shopEl) {
        shopEl.querySelectorAll('.card[data-type]').forEach(function (card) {
          drawBuilding(card.querySelector('canvas'), card.getAttribute('data-type'), 1);
        });
      }
      document.querySelectorAll('.unit-card[data-unit]').forEach(function (card) {
        bindUnitImage(card);
        drawUnit(card.querySelector('canvas'), card.getAttribute('data-unit'));
      });
      document.querySelectorAll('.unit-card[data-hero]').forEach(function (card) {
        bindHeroImage(card);
        drawUnit(card.querySelector('canvas'), card.getAttribute('data-hero'));
      });
      document.querySelectorAll('.q-card, .preset-chip').forEach(function (el) {
        bindUnitImage(el);
      });
      if (sheetEl && sheetB && sheetEl.querySelector('canvas')) {
        drawBuilding(sheetEl.querySelector('canvas'), sheetB.type, sheetB.level || 1);
      }
    }, 80);
  }
  if (Sky.Bus && Sky.Bus.on) {
    Sky.Bus.on('assets:item', refreshArtPreviews);
    Sky.Bus.on('assets:ready', refreshArtPreviews);
  }

  const OBSTACLE_NAMES = {
    bush: 'Куст',
    rock: 'Камень',
    stump: 'Пень',
    mushroom: 'Грибы',
    flower: 'Цветы'
  };

  function drawObstacle(canvas, kind) {
    if (!canvas) return;
    const w = canvas.clientWidth || 64;
    const h = canvas.clientHeight || 64;
    prep(canvas, w, h);
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const s = Math.min(W, H);
    const cx = W / 2;
    const cy = H * 0.76;
    const lw = Math.max(1.5, s / 28);

    ctx.fillStyle = 'rgba(0,0,0,.22)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + s * 0.02, s * 0.3, s * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.4)';
    ctx.lineWidth = lw;

    if (kind === 'rock') {
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.26, cy);
      ctx.lineTo(cx - s * 0.18, cy - s * 0.28);
      ctx.lineTo(cx + s * 0.02, cy - s * 0.4);
      ctx.lineTo(cx + s * 0.26, cy - s * 0.2);
      ctx.lineTo(cx + s * 0.22, cy);
      ctx.closePath();
      ctx.fillStyle = '#98a2b5';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.28)';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.12, cy - s * 0.24);
      ctx.lineTo(cx + s * 0.02, cy - s * 0.34);
      ctx.lineTo(cx + s * 0.08, cy - s * 0.24);
      ctx.closePath();
      ctx.fill();
    } else if (kind === 'stump') {
      ctx.fillStyle = '#8a5a2b';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(cx - s * 0.17, cy - s * 0.3, s * 0.34, s * 0.3, s * 0.05)
        : ctx.rect(cx - s * 0.17, cy - s * 0.3, s * 0.34, s * 0.3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#c89a5b';
      ctx.beginPath();
      ctx.ellipse(cx, cy - s * 0.3, s * 0.17, s * 0.06, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(90,55,20,.6)';
      ctx.beginPath();
      ctx.ellipse(cx, cy - s * 0.3, s * 0.09, s * 0.03, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (kind === 'mushroom') {
      ctx.fillStyle = '#f0e6d2';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(cx - s * 0.06, cy - s * 0.22, s * 0.12, s * 0.22, s * 0.04)
        : ctx.rect(cx - s * 0.06, cy - s * 0.22, s * 0.12, s * 0.22);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx, cy - s * 0.24, s * 0.24, s * 0.14, 0, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fillStyle = '#d9534f';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      [[-0.1, -0.29], [0.08, -0.33], [0.16, -0.24]].forEach(function (p) {
        ctx.beginPath();
        ctx.arc(cx + s * p[0], cy + s * p[1], s * 0.035, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (kind === 'flower') {
      ctx.strokeStyle = '#4f8a3b';
      ctx.lineWidth = lw * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy - s * 0.26);
      ctx.stroke();
      ctx.fillStyle = '#5f9440';
      ctx.beginPath();
      ctx.ellipse(cx - s * 0.1, cy - s * 0.12, s * 0.1, s * 0.045, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff9ec4';
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + i * Math.PI * 2 / 5;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * s * 0.1, cy - s * 0.28 + Math.sin(a) * s * 0.1, s * 0.075, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffd257';
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.28, s * 0.055, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // куст
      ctx.fillStyle = '#4f8a3b';
      [[-0.15, 0.02, 0.15], [0.12, 0.02, 0.14], [0, -0.12, 0.18]].forEach(function (p) {
        ctx.beginPath();
        ctx.arc(cx + s * p[0], cy - s * p[1], s * p[2], 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
      ctx.fillStyle = '#68a84c';
      ctx.beginPath();
      ctx.arc(cx - s * 0.1, cy - s * 0.18, s * 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e5533d';
      ctx.beginPath();
      ctx.arc(cx + s * 0.1, cy - s * 0.18, s * 0.035, 0, Math.PI * 2);
      ctx.arc(cx - s * 0.03, cy - s * 0.02, s * 0.035, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /* ================================================================
     Док
     ================================================================ */
  let dockItems = [];

  UI.setDock = function (items) {
    const dock = document.getElementById('dock');
    if (!dock) return;
    dockItems = Array.isArray(items) ? items.slice() : [];
    dock.innerHTML = '';
    dockItems.forEach(function (it) {
      if (!it) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dock-btn' + (it.big ? ' big' : '') + (it.active ? ' active' : '');
      if (it.id != null) b.setAttribute('data-id', String(it.id));
      const href = UI._iconHref(it.icon);
      let badge = '';
      const n = parseInt(it.badge, 10);
      if (n > 0) badge = '<span class="dot">' + (n > 99 ? '99+' : n) + '</span>';
      b.innerHTML = (href ? '<svg aria-hidden="true"><use href="' + href + '"/></svg>' : '') +
        '<span class="lbl">' + esc(it.label || '') + '</span>' + badge;
      b.addEventListener('click', function () {
        sfx('click');
        if (typeof it.onClick === 'function') it.onClick();
      });
      dock.appendChild(b);
    });
  };

  UI.setDockVisible = function (v) {
    const dock = document.getElementById('dock');
    if (dock) dock.classList.toggle('hidden', !v);
  };

  /* ================================================================
     Магазин
     ================================================================ */
  const SHOP_CATS = [
    { id: 'defense', label: 'Оборона', icon: '#i-shield', match: ['defense'] },
    { id: 'resource', label: 'Ресурсы', icon: '#i-gold', match: ['resource', 'storage'] },
    { id: 'army', label: 'Армия', icon: '#i-people', match: ['army'] },
    { id: 'trap', label: 'Ловушки', icon: '#i-bomb', match: ['trap'] },
    { id: 'other', label: 'Прочее', icon: '#i-gear', match: ['other', 'wall'] }
  ];

  let shopEl = null;
  let shopOpts = {};
  let shopCat = 'defense';

  function shopList(catId) {
    const all = (Sky.Data && Sky.Data.buildings) || {};
    const cat = SHOP_CATS.filter(function (c) { return c.id === catId; })[0] || SHOP_CATS[SHOP_CATS.length - 1];
    const list = [];
    Object.keys(all).forEach(function (type) {
      const d = all[type];
      if (!d || d.hidden || type === 'citadel' || type === 'masters_house') return;
      const c = d.category || 'other';
      // неизвестную категорию показываем в «Прочее»
      const known = SHOP_CATS.some(function (x) { return x.match.indexOf(c) >= 0; });
      const inCat = cat.match.indexOf(c) >= 0 || (cat.id === 'other' && !known);
      if (!inCat) return;
      list.push(type);
    });
    list.sort(function (a, b) {
      const da = defOf(a) || {}, db = defOf(b) || {};
      const ua = (da.unlockTH || 1) <= thLevel() ? 0 : 1;
      const ub = (db.unlockTH || 1) <= thLevel() ? 0 : 1;
      if (ua !== ub) return ua - ub;
      if ((da.unlockTH || 1) !== (db.unlockTH || 1)) return (da.unlockTH || 1) - (db.unlockTH || 1);
      return String(da.name || a).localeCompare(String(db.name || b), 'ru');
    });
    return list;
  }

  function ownedLevel(type) {
    const g = Sky.State && Sky.State.game;
    if (!g || !g.buildings) return 0;
    let best = 0;
    for (let i = 0; i < g.buildings.length; i++) {
      const b = g.buildings[i];
      if (b.type === type && (b.level || 0) > best) best = b.level | 0;
    }
    return best;
  }

  function tutorialFreeCannon(type) {
    const g = Sky.State && Sky.State.game;
    return type === 'yadrostrel' && !!g && (Number(g.tutorial) || 0) === 4;
  }

  function shopCardHTML(type) {
    const d = defOf(type) || {};
    const ld = (Sky.State.levelDef && Sky.State.levelDef(type, 1)) || {};
    const cost = ld.cost || 0;
    const cur = ld.currency || d.currency || 'gold';
    const unlockTH = d.unlockTH || 1;
    const locked = unlockTH > thLevel();
    const isTrap = d.category === 'trap';
    const freeCannon = !locked && tutorialFreeCannon(type);
    // У ловушек один общий пул на всю базу — счётчик общий, не по типу.
    const limit = isTrap ? trapLimit() : limitOf(type);
    const have = isTrap ? trapCount() : countOf(type);
    const maxed = limit > 0 && have >= limit && !freeCannon;
    const myLvl = ownedLevel(type);
    const cls = 'card' + (locked ? ' locked' : '') + (maxed ? ' maxed' : '') +
      (freeCannon ? ' tutorial-free' : '');

    let status = '';
    if (locked) {
      status = '<div class="status-badge">' + icon('lock') + '<span>' + esc(thName()) + ' ' + unlockTH + '</span></div>';
    } else if (maxed) {
      status = '<div class="status-badge maxed"><span>Все построены</span></div>';
    }

    const costHtml = maxed
      ? ''
      : (freeCannon
        ? '<div class="card-cost free">' + icon('check') + '<span>Бесплатно</span></div>'
        : '<div class="card-cost ' + curClass(cur) + '">' + icon(curIcon(cur)) + '<span>' + fmt(cost) + '</span></div>');
    const aria = buildingName(type, d) +
      (locked ? ', нужно ' + thName() + ' ' + unlockTH
        : (maxed ? ', все построены'
          : (freeCannon ? ', бесплатно по обучению' : ', цена ' + fmt(cost))));

    return [
      '<div class="' + cls + '" data-type="' + esc(type) + '" role="button" tabindex="0" aria-label="' + esc(aria) + '">',
      '  <div class="card-name">' + esc(buildingName(type, d)) + '</div>',
      '  <div class="card-art"><canvas></canvas>' +
        (limit > 0 ? '<span class="cnt-badge">' + have + '/' + limit + '</span>' : '') +
        (myLvl > 0 ? '<span class="lvl-badge" title="Твой максимальный уровень">Ур. ' + myLvl + '</span>' : '') +
        status +
        '</div>',
      costHtml,
      '</div>'
    ].join('');
  }

  function updateShopScrollHint() {
    if (!shopEl) return;
    const grid = shopEl.querySelector('.shop-grid');
    if (!grid) return;
    const canScroll = grid.scrollHeight > grid.clientHeight + 2;
    const atEnd = grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 4;
    shopEl.classList.toggle('can-scroll', canScroll && !atEnd);
    shopEl.classList.toggle('at-end', atEnd);
  }

  function renderShop() {
    if (!shopEl) return;
    const grid = shopEl.querySelector('.shop-grid');
    if (!grid) return;
    grid.scrollTop = 0;

    shopEl.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-cat') === shopCat);
    });

    const list = shopList(shopCat);
    if (!list.length) {
      grid.innerHTML = '<div class="sky-empty">' + icon('lock') + '<div>Пока пусто</div></div>';
      updateShopScrollHint();
      return;
    }
    grid.innerHTML = list.map(shopCardHTML).join('');

    list.forEach(function (type) {
      const card = grid.querySelector('[data-type="' + type + '"]');
      if (!card) return;
      drawBuilding(card.querySelector('canvas'), type, 1);

      const d = defOf(type) || {};
      const unlockTH = d.unlockTH || 1;
      const isTrap = d.category === 'trap';
      const limit = isTrap ? trapLimit() : limitOf(type);
      const freeCannon = tutorialFreeCannon(type);
      const maxed = limit > 0 && (isTrap ? trapCount() : countOf(type)) >= limit && !freeCannon;
      card.addEventListener('click', function () {
        if (unlockTH > thLevel()) {
          UI.toast('Нужна ' + thName() + ' ' + unlockTH, 'bad', '#i-lock');
          return;
        }
        if (maxed) {
          UI.toast('Все построены', 'bad', '#i-lock');
          return;
        }
        sfx('click');
        if (typeof shopOpts.onPick === 'function') {
          try { shopOpts.onPick(type); } catch (e) { console.error('[shop]', e); }
        }
        UI.closeShop();
      });
      card.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
          ev.preventDefault();
          card.click();
        }
      });
    });
    updateShopScrollHint();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(updateShopScrollHint);
    }
  }

  UI.openShop = function (opts) {
    shopOpts = opts || {};
    if (UI.closeProfile) { try { UI.closeProfile(true); } catch (e) { /* ignore */ } }
    if (sheetEl) UI.closeSheet();
    if (armyEl) UI.closeArmy();
    if (!shopEl) {
      shopEl = document.createElement('div');
      shopEl.className = 'shop panel';
      shopEl.setAttribute('role', 'dialog');
      shopEl.setAttribute('aria-label', 'Магазин');
      shopEl.innerHTML = [
        '<div class="shop-head">',
        '  <div class="shop-title">Магазин</div>',
        '  <button type="button" class="sky-close" data-close aria-label="Закрыть">' + icon('x') + '</button>',
        '</div>',
        '<div class="tabs sky-tabs">' + SHOP_CATS.map(function (c) {
          return '<button type="button" class="tab" data-cat="' + c.id + '">' + icon(c.icon) + '<span>' + c.label + '</span></button>';
        }).join('') + '</div>',
        '<div class="shop-grid"></div>'
      ].join('');
      sceneUI().appendChild(shopEl);

      shopEl.querySelector('[data-close]').addEventListener('click', function () {
        UI.closeShop();
      });
      shopEl.querySelectorAll('.tab').forEach(function (tab) {
        tab.addEventListener('click', function () {
          sfx('click');
          shopCat = tab.getAttribute('data-cat') || 'defense';
          renderShop();
        });
      });
      const grid = shopEl.querySelector('.shop-grid');
      if (grid && grid.addEventListener) {
        grid.addEventListener('scroll', updateShopScrollHint, { passive: true });
      }
    }
    renderShop();
    syncPanelOpen();
  };

  UI.closeShop = function (silent) {
    if (!shopEl) return;
    if (shopEl.parentNode) shopEl.parentNode.removeChild(shopEl);
    shopEl = null;
    syncPanelOpen();
    const cb = shopOpts && shopOpts.onClose;
    shopOpts = {};
    if (!silent && typeof cb === 'function') {
      try { cb(); } catch (e) { console.error('[shop] onClose', e); }
    }
  };

  /* ================================================================
     Армия
     ================================================================ */
  let armyEl = null;
  let armyTimer = null;
  let armyDockWasHidden = false;
  let armyHadDock = false;
  let armyFilter = null; // true — только тёмные, false — только светлые, null — все

  function armyUnits(dark) {
    if (Sky.State && Sky.State.unitsForBarracks) return Sky.State.unitsForBarracks(dark);
    const all = (Sky.Data && Sky.Data.units) || {};
    const th = thLevel();
    const out = [];
    Object.keys(all).forEach(function (id) {
      const u = all[id];
      if (!u || u.kind !== 'troop') return;
      if ((u.unlockTH || 1) > th) return;
      out.push(u);
    });
    return out;
  }

  function training_yardNeed(u) {
    if (!u) return 1;
    if (Sky.State && Sky.State.training_yardNeedFor) return Sky.State.training_yardNeedFor(u.id);
    return u.unlockBarracks != null ? u.unlockBarracks : (u.unlockTH || 1);
  }

  function troopCardModel(u) {
    const stats = (Sky.State.unitStats && Sky.State.unitStats(u.id)) || u.levels[0] || {};
    const cur = stats.currency || 'elixir';
    const have = (Sky.State.game && Sky.State.game.army && Sky.State.game.army[u.id]) || 0;
    const lvl = (Sky.State.unitLevel && Sky.State.unitLevel(u.id)) || 1;
    const maxResearch = (Sky.State.maxResearchLevel && Sky.State.maxResearchLevel(u.id)) || lvl;
    const nextDef = lvl < maxResearch && Sky.State.nextResearchDef ? Sky.State.nextResearchDef(u.id) : null;
    const nextLvl = nextDef ? nextDef.lvl : 0;
    const need = training_yardNeed(u);
    const dark = !!(Sky.State.unitIsDark && Sky.State.unitIsDark(u.id));
    const bLvl = (Sky.State.training_yardLevelFor && Sky.State.training_yardLevelFor(u.id)) || 0;
    const barrUp = !!(Sky.State.isBarracksUpgradingFor && Sky.State.isBarracksUpgradingFor(u.id));
    const locked = bLvl < need;
    const lockName = dark ? 'Логово ' : 'Тренировочный двор ';
    const lockText = barrUp ? 'Улучшается' : (lockName + need);
    return { stats, cur, have, lvl, nextLvl, locked, lockName, lockText };
  }

  function troopCardHTML(u) {
    const m = troopCardModel(u);
    return [
      '<div class="unit-card' + (m.locked ? ' locked-training_yard' : '') + '" data-unit="' + esc(u.id) + '">',
      '  <div class="uc-art' + (unitIconReady(u.id) ? ' has-img' : '') + '"><canvas></canvas>' +
        '<img class="uc-unit-img" src="' + esc(troopIconPath(u.id)) + '" alt="" decoding="async" draggable="false">' +
        (m.have > 0 ? '<span class="uc-count">×' + m.have + '</span>' : '') +
        (m.locked ? '<div class="uc-lock">' + icon('lock') + '<b>' + m.lockText + '</b></div>' : '') +
        '</div>',
      '  <div class="uc-name">' + esc(u.name || u.id) + '</div>',
      '  <div class="uc-lvl">Ур. ' + m.lvl + (m.nextLvl ? ' <span class="uc-next">→ ' + m.nextLvl + '</span>' : '') + '</div>',
      '  <div class="uc-cost ' + curClass(m.cur) + '">' + icon(curIcon(m.cur)) + '<span>' + fmt(m.stats.cost || 0) + '</span></div>',
      '  <div class="uc-btns">',
      '    <button type="button" class="btn btn-green uc-add"' + (m.locked ? ' disabled' : '') + '>+1</button>',
      '    <button type="button" class="btn uc-x5"' + (m.locked ? ' disabled' : '') + '>×5</button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  // Обновляем карточку войск на месте (счётчик, уровень, цена, замок),
  // не пересоздавая DOM и не перезагружая 3D-портрет.
  function refreshTroopCard(card, u) {
    if (!card) return;
    const m = troopCardModel(u);
    card.classList.toggle('locked-training_yard', m.locked);
    const art = card.querySelector('.uc-art');
    if (art) {
      let cnt = art.querySelector('.uc-count');
      if (m.have > 0) {
        if (!cnt) {
          cnt = document.createElement('span');
          cnt.className = 'uc-count';
          art.appendChild(cnt);
        }
        cnt.textContent = '×' + m.have;
      } else if (cnt && cnt.parentNode) {
        cnt.parentNode.removeChild(cnt);
      }
      let lock = art.querySelector('.uc-lock');
      if (m.locked) {
        if (!lock) {
          lock = document.createElement('div');
          lock.className = 'uc-lock';
          art.appendChild(lock);
        }
        lock.innerHTML = icon('lock') + '<b>' + esc(m.lockText) + '</b>';
      } else if (lock && lock.parentNode) {
        lock.parentNode.removeChild(lock);
      }
    }
    const lvlEl = card.querySelector('.uc-lvl');
    if (lvlEl) lvlEl.innerHTML = 'Ур. ' + m.lvl + (m.nextLvl ? ' <span class="uc-next">→ ' + m.nextLvl + '</span>' : '');
    const cost = card.querySelector('.uc-cost');
    if (cost) {
      cost.className = 'uc-cost ' + curClass(m.cur);
      cost.innerHTML = icon(curIcon(m.cur)) + '<span>' + fmt(m.stats.cost || 0) + '</span>';
    }
    const add = card.querySelector('.uc-add');
    const x5 = card.querySelector('.uc-x5');
    if (add) add.disabled = m.locked;
    if (x5) x5.disabled = m.locked;
  }

  function heroAltarLvl() {
    try {
      return (Sky.State && Sky.State.heroAltarLevel && Sky.State.heroAltarLevel()) || 0;
    } catch (e) {
      return 0;
    }
  }

  const HERO_ROLE_BY_ID = {
    strazh: ['Танк', 'ближний бой'],
    ohotnica: ['Стрелок', 'дальний'],
    iskrozhrets: ['Маг', 'огонь'],
    klinok: ['Ассасин', 'ближний'],
    grozoderzhets: ['Маг', 'воздух']
  };

  // Короткая роль для карточки: «Танк · ближний бой», «Маг · огонь» и т.п.
  function heroRole(u) {
    const pair = u && HERO_ROLE_BY_ID[u.id];
    if (pair) return { name: pair[0], kind: pair[1], label: pair[0] + ' · ' + pair[1] };
    const name = (u && (u.shortRole || u.roleName)) || 'Герой';
    const kind = (u && u.shortType) || '';
    return { name: name, kind: kind, label: kind ? name + ' · ' + kind : name };
  }

  /* Стоимость улучшения героя: половина золотом, половина эфиром. */
  function heroUpgradeParts(next, targetLvl) {
    let parts = null;
    try {
      if (Sky.State && typeof Sky.State.heroUpgradeCostParts === 'function') {
        parts = Sky.State.heroUpgradeCostParts(targetLvl);
      }
    } catch (e) { parts = null; }
    if (!parts || typeof parts !== 'object') {
      let total = 0;
      try {
        if (Sky.State && typeof Sky.State.heroUpgradeCost === 'function') {
          total = Number(Sky.State.heroUpgradeCost(targetLvl)) || 0;
        }
      } catch (e) { total = 0; }
      if (!total && next) total = Number(next.cost) || 0;
      let gold = next && next.costGold != null ? Number(next.costGold) || 0 : Math.floor(total / 2);
      let elixir = next && next.costElixir != null ? Number(next.costElixir) || 0 : Math.max(0, total - gold);
      parts = { total: gold + elixir, gold: gold, elixir: elixir };
    }
    const gold = Math.max(0, Number(parts.gold) || 0);
    const elixir = Math.max(0, Number(parts.elixir) || 0);
    const total = parts.total != null ? Math.max(0, Number(parts.total) || 0) : gold + elixir;
    return { total: total, gold: gold, elixir: elixir };
  }

  function heroCostHTML(parts) {
    if (!parts) return '';
    return '<div class="uc-cost gold">' + icon(curIcon('gold')) +
      '<span>' + fmt(parts.gold) + '</span></div>' +
      '<div class="uc-cost elixir">' + icon(curIcon('elixir')) +
      '<span>' + fmt(parts.elixir) + '</span></div>';
  }

  function heroCardHTML(u, opts) {
    opts = opts || {};
    const lvl = (Sky.State.heroLevel && Sky.State.heroLevel(u.id)) || 0;
    const th = opts.th != null ? opts.th : thLevel();
    const unlock = Math.max(1, u.unlockTH || 1);
    const unlocked = lvl > 0;
    const altar = opts.altar != null ? opts.altar : heroAltarLvl();
    const altarUp = !!(Sky.State.isBuildingUpgrading && Sky.State.isBuildingUpgrading('heroes_hall'));
    const levelsLen = (u.levels && u.levels.length) || 10;
    const maxLvl = Math.min(levelsLen, Math.max(1, Math.min(10, th)));
    const next = unlocked && u.levels && lvl < u.levels.length ? (u.levels[lvl] || null) : null;
    const thNeed = !unlocked ? unlock : Math.max(unlock, next ? (next.th || 1) : 0);
    const altarLocked = altar <= 0;
    const thLocked = !unlocked ? unlock > th : (!!next && thNeed > th);
    const recoverLeft = (Sky.State.heroRecoverLeft && Sky.State.heroRecoverLeft(u.id)) ||
      (Sky.State.heroRestLeft && Sky.State.heroRestLeft(u.id)) || 0;
    const cdLeft = (Sky.State.heroAbilityCooldownLeft && Sky.State.heroAbilityCooldownLeft(u.id)) || 0;
    const heroState = (Sky.State.game && Sky.State.game.heroes && Sky.State.game.heroes[u.id]) || null;
    const upgrading = !!(heroState && heroState.upgrading && heroState.upTo);
    const upLeft = upgrading ? ((Sky.State.heroUpgradeLeft && Sky.State.heroUpgradeLeft(u.id)) || 0) : 0;
    const upTotal = upgrading && heroState.upTime ? heroState.upTime / 1000 : 0;
    const upPct = upTotal > 0 ? Math.max(0, Math.min(100, (1 - upLeft / upTotal) * 100)) : 0;
    const boost = upgrading ? ((Sky.State.heroBoostCost && Sky.State.heroBoostCost(u.id)) || 0) : 0;
    const gems = (Sky.State.amount && Sky.State.amount('gems')) || 0;
    const nextParts = next ? heroUpgradeParts(next, next.lvl || (lvl + 1)) : null;
    const nextTime = next
      ? (next.time || ((Sky.State.heroUpgradeTime && Sky.State.heroUpgradeTime(next.lvl || (lvl + 1))) || 0))
      : 0;
    const role = heroRole(u);
    let label = 'Максимум';
    let costHTML = '';
    let note = '';
    let cls = 'btn btn-primary uc-add';
    let dis = '';
    if (!unlocked) {
      label = thName() + ' ' + unlock;
      dis = ' disabled';
      cls += ' poor';
    } else if (!next) {
      dis = ' disabled';
    } else {
      if (!upgrading) {
        costHTML = '<div class="uc-hero-meta">' +
          heroCostHTML(nextParts) +
          '<div class="uc-hero-time">' + icon('clock') + '<span>' + timeStr(nextTime) + '</span></div>' +
          '</div>';
      }
      if (recoverLeft > 0 && !upgrading) {
        label = 'Восстановление';
        dis = ' disabled';
        cls += ' poor';
      } else if (altarLocked) {
        label = altarUp ? 'Зал улучшается' : 'Нужен Зал';
        dis = ' disabled';
        cls += ' poor';
        note = altarUp ? 'Идёт улучшение Зала героев' : 'Построй Зал героев';
      } else if (thLocked) {
        label = thName() + ' ' + thNeed;
        dis = ' disabled';
        cls += ' poor';
      } else {
        label = 'Улучшить';
        const afford = !!(Sky.State.canAfford &&
          Sky.State.canAfford(nextParts.gold, 'gold') &&
          Sky.State.canAfford(nextParts.elixir, 'elixir'));
        if (!afford) cls += ' poor';
      }
    }
    const restHTML = recoverLeft > 0 && !upgrading
      ? '<div class="uc-hero-note uc-rest" data-rest="' + esc(u.id) + '">' + icon('clock') +
        '<span>' + esc(restLabel(recoverLeft)) + '</span></div>'
      : '';
    const cdHTML = cdLeft > 0
      ? '<div class="uc-hero-note uc-cd" data-cd="' + esc(u.id) + '">' + icon('clock') +
        '<span>' + esc(cdLabel(cdLeft)) + '</span></div>'
      : '';
    const upHTML = upgrading
      ? '<div class="uc-hero-up" data-hup="' + esc(u.id) + '">' +
        '<div class="uc-hero-up-line"><span>До ур. ' + (heroState.upTo | 0) + '</span>' +
        '<span class="uc-hero-up-time" data-hup-time>' + timeStr(upLeft) + '</span></div>' +
        '<div class="bar uc-hero-up-bar"><i data-hup-bar style="width:' + upPct.toFixed(1) + '%"></i></div>' +
        '<button type="button" class="uc-hero-boost' + (gems < boost ? ' poor' : '') + '"' +
        ' data-hup-boost="' + esc(u.id) + '" data-hup-poor="' + (gems < boost ? '1' : '0') + '"' +
        ' aria-label="Ускорить улучшение за ' + boost + ' алмазов">' + icon('gem') +
        '<span data-hup-cost>' + boost + '</span></button>' +
        '</div>'
      : '';
    const abShortHTML = u.ability && u.ability.name
      ? '<div class="uc-hero-ab">⚡<span>' + esc(u.ability.name) + '</span></div>'
      : '';
    const btnsHTML = upgrading ? '' : ('  <div class="uc-btns">' +
      '<button type="button" class="' + cls + '"' + dis + '>' + label + '</button>' +
      '</div>');
    return [
      '<div class="unit-card hero-card' + (lvl > 0 ? ' owned' : '') +
        (recoverLeft > 0 && !upgrading ? ' resting' : '') + (upgrading ? ' upgrading' : '') +
        '" data-hero="' + esc(u.id) + '">',
      '  <div class="uc-art"><canvas></canvas>' +
        '<img class="uc-hero-img" src="assets3d/heroes_new/' + esc(u.id) + '/icon.webp" alt="" decoding="async" draggable="false">' +
        (!unlocked ? '<div class="uc-lock">' + icon('lock') + '<b>' + esc(thName() + ' ' + unlock) + '</b></div>' : '') +
        '</div>',
      '  <div class="uc-name" title="' + esc(u.name || u.id) + '">' + esc(u.name || u.id) + '</div>',
      '  <div class="uc-lvl"' + (!unlocked
        ? ' title="Откроется на ' + esc(thWhere() + ' ' + unlock) + '"'
        : '') + '>' + (unlocked ? 'Уровень ' + lvl + ' / ' + maxLvl : 'Закрыт · ' + thName() + ' ' + unlock) +
        (upgrading ? ' <span class="uc-next">→ ' + (heroState.upTo | 0) + '</span>' : '') + '</div>',
      '  <div class="uc-hero-role">' + esc(role.label) + '</div>',
      abShortHTML,
      restHTML,
      cdHTML,
      costHTML,
      note ? '  <div class="uc-hero-note">' + icon('lock') + '<span>' + esc(note) + '</span></div>' : '',
      upHTML,
      btnsHTML,
      '  <button type="button" class="uc-hero-more" data-hero-more="' + esc(u.id) + '"' +
        ' aria-label="Подробнее о герое: ' + esc(u.name || u.id) + '">' +
        icon('quest') + '<span>Подробнее</span></button>',
      '</div>'
    ].join('');
  }

  function heroDetailsHTML(u) {
    if (!u) return '';
    const id = u.id;
    const lvl = (Sky.State.heroLevel && Sky.State.heroLevel(id)) || 0;
    const th = thLevel();
    const unlock = Math.max(1, u.unlockTH || 1);
    const unlocked = lvl > 0;
    const altar = heroAltarLvl();
    const altarUp = !!(Sky.State.isBuildingUpgrading && Sky.State.isBuildingUpgrading('heroes_hall'));
    const levelsLen = (u.levels && u.levels.length) || 10;
    const maxLvl = Math.min(levelsLen, Math.max(1, Math.min(10, th)));
    const next = unlocked && u.levels && lvl < u.levels.length ? (u.levels[lvl] || null) : null;
    const thNeed = !unlocked ? unlock : Math.max(unlock, next ? (next.th || 1) : 0);
    const baseDef = u.levels && u.levels[0] ? u.levels[0] : null;
    const curDef = lvl > 0 ? ((u.levels && u.levels[lvl - 1]) || null) : baseDef;
    const recoverLeft = (Sky.State.heroRecoverLeft && Sky.State.heroRecoverLeft(id)) ||
      (Sky.State.heroRestLeft && Sky.State.heroRestLeft(id)) || 0;
    const cdLeft = (Sky.State.heroAbilityCooldownLeft && Sky.State.heroAbilityCooldownLeft(id)) || 0;
    const cdTotal = (Sky.State.heroAbilityCooldown && Sky.State.heroAbilityCooldown(id)) || 0;
    const heroState = (Sky.State.game && Sky.State.game.heroes && Sky.State.game.heroes[id]) || null;
    const upgrading = !!(heroState && heroState.upgrading && heroState.upTo);
    const upLeft = upgrading ? ((Sky.State.heroUpgradeLeft && Sky.State.heroUpgradeLeft(id)) || 0) : 0;
    const nextParts = next ? heroUpgradeParts(next, next.lvl || (lvl + 1)) : null;
    const nextTime = next
      ? (next.time || ((Sky.State.heroUpgradeTime && Sky.State.heroUpgradeTime(next.lvl || (lvl + 1))) || 0))
      : 0;
    const role = heroRole(u);
    const statHTML = function (label, key) {
      const a = curDef && curDef[key] != null ? curDef[key] : null;
      const b = next && next[key] != null ? next[key] : null;
      return '<div class="hero-det-stat"><span>' + label + '</span><b>' +
        (a != null ? fmt(a) : '—') +
        (b != null && (a == null || b !== a) ? ' <span class="up">→ ' + fmt(b) + '</span>' : '') +
        '</b></div>';
    };
    let status = '';
    if (!unlocked) {
      status = 'Закрыт · откроется на ' + thWhere() + ' ' + unlock;
    } else if (upgrading) {
      status = 'Идёт улучшение до ур. ' + (heroState.upTo | 0) + ' · осталось ' + timeStr(upLeft);
    } else {
      const bits = [];
      if (recoverLeft > 0) bits.push(restLabel(recoverLeft));
      if (cdLeft > 0) bits.push(cdLabel(cdLeft));
      if (bits.length) status = bits.join(' · ');
    }
    const passiveSec = u.passive
      ? '<div class="hero-det-sec"><div class="hero-det-h">Пассивка · ' + esc(u.passive.name || '') + '</div>' +
        '<div class="hero-det-text">' + esc(u.passive.desc || '') + '</div></div>'
      : '';
    const abilitySec = u.ability
      ? '<div class="hero-det-sec"><div class="hero-det-h">⚡ Способность · ' +
        esc(u.ability.name || 'Способность') + '</div>' +
        '<div class="hero-det-text">' + esc(u.ability.desc || '') + '</div>' +
        (cdTotal > 0 ? '<div class="hero-det-sub">Откат: ' + timeStr(cdTotal) +
          (cdLeft > 0 ? ' · осталось ' + timeStr(cdLeft) : '') + '</div>' : '') + '</div>'
      : '';
    let upgradeSec = '';
    if (!unlocked) {
      upgradeSec = '<div class="hero-det-sec"><div class="hero-det-h">Открытие</div>' +
        '<div class="hero-det-text">Откроется на ' + esc(thWhere() + ' ' + unlock) + '.</div></div>';
    } else if (next) {
      const warn = !altar
        ? (altarUp ? 'Идёт улучшение Зала героев' : 'Построй Зал героев')
        : (thNeed > th ? 'Нужна ' + thName() + ' ' + thNeed : '');
      upgradeSec = '<div class="hero-det-sec"><div class="hero-det-h">Уровень ' + (next.lvl || (lvl + 1)) + '</div>' +
        (upgrading
          ? '<div class="hero-det-text">Идёт улучшение · осталось ' + timeStr(upLeft) + '</div>'
          : '<div class="hero-det-row">' +
            heroCostHTML(nextParts) +
            '<div class="uc-hero-time">' + icon('clock') + '<span>' + timeStr(nextTime) + '</span></div>' +
            '</div>') +
        (warn ? '<div class="hero-det-sub">' + esc(warn) + '</div>' : '') + '</div>';
    } else if (unlocked) {
      upgradeSec = '<div class="hero-det-sec"><div class="hero-det-h">Максимальный уровень</div>' +
        '<div class="hero-det-text">Герой достиг максимума.</div></div>';
    }
    return [
      '<div class="hero-det" data-hero-det="' + esc(id) + '">',
      '  <div class="hero-det-head">',
      '    <div class="uc-art hero-det-art"><canvas></canvas>' +
        '<img class="uc-hero-img" src="assets3d/heroes_new/' + esc(id) + '/portrait.webp" alt="" decoding="async" draggable="false"></div>',
      '    <div class="hero-det-info">',
      '      <div class="hero-det-name">' + esc(u.name || id) + '</div>',
      '      <div class="uc-hero-role">' + esc(role.label) + '</div>',
      '      <div class="hero-det-lvl">' + (unlocked ? 'Уровень ' + lvl + ' / ' + maxLvl : 'Закрыт') + '</div>',
      status ? '      <div class="hero-det-sub hero-det-status">' + esc(status) + '</div>' : '',
      '    </div>',
      '  </div>',
      '  <div class="hero-det-sec"><div class="hero-det-h">Характеристики</div>' +
        '<div class="hero-det-stats">' + statHTML('DPS', 'dps') + statHTML('HP', 'hp') + '</div></div>',
      passiveSec,
      abilitySec,
      upgradeSec,
      '</div>'
    ].join('');
  }

  function restLabel(sec) {
    const t = (Sky.State && Sky.State.formatTime) ? Sky.State.formatTime(sec) : (Math.ceil(sec) + 'с');
    return 'Восстановление ' + t;
  }
  function cdLabel(sec) {
    const t = (Sky.State && Sky.State.formatTime) ? Sky.State.formatTime(sec) : (Math.ceil(sec) + 'с');
    return 'Откат способности ' + t;
  }

  // Завершение улучшения видно и с закрытым Залом героев.
  if (Sky.Bus && Sky.Bus.on) {
    Sky.Bus.on('hero:upgraded', function (p) {
      if (!p) return;
      if (document.querySelector('#modal-root .modal .heroes-panel')) return;
      const u = unitOf(p.id) || {};
      try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play('build_done'); } catch (e) { /* ignore */ }
      UI.toast('Герой улучшен: ' + (u.name || p.id) + ' · ур. ' + p.level, 'good', '#i-up');
    });
  }

  function train(id, n) {
    if (!Sky.State || !Sky.State.train) return;
    const u = unitOf(id);
    const need = training_yardNeed(u);
    const bLvl = (Sky.State.training_yardLevelFor && Sky.State.training_yardLevelFor(id)) || 0;
    if (bLvl < need) {
      const dark = !!(Sky.State.unitIsDark && Sky.State.unitIsDark(id));
      UI.toast((dark ? 'Нужно Логово ' : 'Нужен Тренировочный двор ') + need, 'bad', '#i-lock');
      return;
    }
    const r = Sky.State.train(id, n);
    if (!r || !r.ok) {
      UI.toast((r && r.error) || 'Не получилось', 'bad', '#i-x');
    }
  }

  function bindTroopCard(card) {
    const id = card.getAttribute('data-unit');
    const add = card.querySelector('.uc-add');
    const x5 = card.querySelector('.uc-x5');

    if (add) add.addEventListener('click', function (ev) {
      ev.stopPropagation();
      train(id, 1);
    });
    if (x5) x5.addEventListener('click', function (ev) {
      ev.stopPropagation();
      train(id, 5);
    });

    let pressTimer = null;
    let longPressed = false;

    card.addEventListener('pointerdown', function (ev) {
      if (ev.target.closest('button')) return;
      longPressed = false;
      clearTimeout(pressTimer);
      pressTimer = setTimeout(function () {
        longPressed = true;
        if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* ignore */ } }
        train(id, 5);
      }, 550);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (t) {
      card.addEventListener(t, function () { clearTimeout(pressTimer); });
    });
    card.addEventListener('click', function (ev) {
      if (ev.target.closest('button')) return;
      if (longPressed) { longPressed = false; return; }
      train(id, 1);
    });
  }

  function bindHeroCard(card, onDone) {
    const id = card.getAttribute('data-hero');
    const btn = card.querySelector('.uc-add');
    if (!btn || btn.disabled) return;
    btn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      const r = Sky.State.upgradeHero(id);
      if (!r || !r.ok) UI.toast((r && r.error) || 'Не получилось', 'bad', '#i-x');
      else {
        sfx('build');
        const instant = !!(r.job && r.job.instant);
        UI.toast(instant ? 'Герой присоединился!' : 'Герой отправился на улучшение', 'good', '#i-up');
        if (typeof onDone === 'function') onDone();
      }
    });
  }

  function renderTroops() {
    const grid = armyEl.querySelector('.army-grid');
    const list = armyUnits(armyFilter);
    if (!list.length) {
      const th = thLevel();
      const all = (Sky.Data && Sky.Data.units) || {};
      let gate = null;
      Object.keys(all).forEach(function (id) {
        const u = all[id];
        if (!u || u.kind !== 'troop') return;
        if (armyFilter !== null && !!Sky.State.unitIsDark(id) !== armyFilter) return;
        const need = u.unlockTH || 1;
        if (need > th && (gate == null || need < gate)) gate = need;
      });
      const emptyName = armyFilter === true ? 'Логово' : 'Тренировочный двор';
      grid.innerHTML = '<div class="army-empty">' + icon('shield') +
        '<div class="empty-title">' + (gate
          ? (armyFilter === true ? 'Тёмные войска' : 'Войска') + ' откроются на ' + esc(thWhere()) + ' ' + gate
          : emptyName + ' пока пуст' + (armyFilter === true ? 'о' : 'а')) + '</div></div>';
      return;
    }
    // Если список войск не изменился (например, просто наняли юнита или
    // обновился счётчик) — обновляем карточки на месте: портреты не мигают
    // старым canvas-артом.
    const cards = grid.querySelectorAll('.unit-card');
    let sameCards = cards.length === list.length;
    if (sameCards) {
      for (let i = 0; i < list.length; i++) {
        const card = cards[i];
        if (!card || card.getAttribute('data-unit') !== list[i].id) { sameCards = false; break; }
        if (card.classList.contains('locked-training_yard') !== troopCardModel(list[i]).locked) {
          sameCards = false; break;
        }
      }
    }
    if (sameCards) {
      list.forEach(function (u, i) { refreshTroopCard(cards[i], u); });
      return;
    }
    grid.innerHTML = list.map(troopCardHTML).join('');
    list.forEach(function (u) {
      const card = grid.querySelector('[data-unit="' + u.id + '"]');
      if (!card) return;
      bindUnitImage(card);
      drawUnit(card.querySelector('canvas'), u.id);
      const bLvl = (Sky.State.training_yardLevelFor && Sky.State.training_yardLevelFor(u.id)) || 0;
      if (bLvl < training_yardNeed(u)) {
        card.addEventListener('click', function (ev) {
          if (ev.target.closest('button')) return;
          const dark = !!(Sky.State.unitIsDark && Sky.State.unitIsDark(u.id));
          UI.toast((dark ? 'Нужно Логово ' : 'Нужен Тренировочный двор ') + training_yardNeed(u), 'bad', '#i-lock');
        });
        return;
      }
      bindTroopCard(card);
    });
  }

  function renderQueue() {
    if (!armyEl) return;
    const box = armyEl.querySelector('.army-queue');
    const all = (Sky.State.game && Sky.State.game.training) || [];
    const q = all.map(function (t, i) { return { t: t, i: i }; })
      .filter(function (e) {
        if (armyFilter === null) return true;
        return !!(Sky.State.unitIsDark && Sky.State.unitIsDark(e.t.unitId)) === armyFilter;
      });
    if (!q.length) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    box.classList.remove('hidden');
    const gems = (Sky.State.amount && Sky.State.amount('gems')) || 0;
    box.innerHTML = q.map(function (e) {
      const t = e.t;
      const i = e.i;
      const u = unitOf(t.unitId) || {};
      const lvl = (Sky.State.unitLevel && Sky.State.unitLevel(t.unitId)) || 1;
      const boost = (Sky.State.trainBoostCost && Sky.State.trainBoostCost(i)) || 1;
      const poor = gems < boost;
      return [
        '<div class="q-card" data-i="' + i + '">',
        '  <div class="q-row">',
        '    <div class="q-art' + (unitIconReady(t.unitId) ? ' has-img' : '') + '"><canvas></canvas>' +
          '<img class="uc-unit-img" src="' + esc(troopIconPath(t.unitId)) + '" alt="" decoding="async" draggable="false"></div>',
        '    <div class="q-mid">',
        '      <div class="q-name">' + esc(u.name || t.unitId) + ' ×' + (t.count || 1) + '</div>',
        '      <div class="q-sub"><span class="q-lvl">Ур. ' + lvl + '</span><span class="q-time">…</span></div>',
        '      <div class="bar slim q-bar"><i></i></div>',
        '    </div>',
        '    <button type="button" class="q-cancel" aria-label="Отменить">' + icon('x') + '</button>',
        '  </div>',
        '  <button type="button" class="q-boost' + (poor ? ' poor' : '') + '" data-boost="' + i + '"' +
          ' aria-label="Ускорить за ' + boost + ' алмазов">' +
          icon('gem') + '<span>Ускорить · ' + fmt(boost) + '</span></button>',
        '</div>'
      ].join('');
    }).join('');

    q.forEach(function (e) {
      const t = e.t;
      const i = e.i;
      const card = box.querySelector('[data-i="' + i + '"]');
      if (!card) return;
      bindUnitImage(card);
      drawUnit(card.querySelector('canvas'), t.unitId);
      card.querySelector('.q-cancel').addEventListener('click', function (ev) {
        ev.stopPropagation();
        const r = Sky.State.cancelTrain(i);
        if (!r || !r.ok) UI.toast('Не получилось отменить', 'bad', '#i-x');
      });
      const boostBtn = card.querySelector('.q-boost');
      if (boostBtn) boostBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const r = Sky.State.boostTrain(i);
        if (!r || !r.ok) {
          sfx('error');
          UI.toast((r && r.error) || 'Не получилось ускорить', 'bad', '#i-gem');
          return;
        }
        sfx('gem');
        UI.toast('Готово!', 'good', '#i-check');
      });
    });
    updateQueueTimers();
  }

  function updateQueueTimers() {
    if (!armyEl) return;
    const box = armyEl.querySelector('.army-queue');
    if (!box) return;
    const q = (Sky.State.game && Sky.State.game.training) || [];
    const now = Date.now();
    q.forEach(function (t, i) {
      const card = box.querySelector('[data-i="' + i + '"]');
      if (!card) return;
      const bar = card.querySelector('.q-bar i');
      const label = card.querySelector('.q-time');
      const start = t.startAt != null ? t.startAt : t.endAt - 1000;
      const total = Math.max(1, t.endAt - start);
      const p = Math.max(0, Math.min(1, (now - start) / total));
      const paused = !!(Sky.State.isBarracksUpgradingFor && Sky.State.isBarracksUpgradingFor(t.unitId));
      if (bar) bar.style.width = Math.round(p * 100) + '%';
      if (label) {
        // M3: пока казарма/Логово улучшается, очередь стоит — так и пишем.
        if (paused) label.textContent = 'Пауза';
        else if (start > now + 60000) label.textContent = 'Ждёт';
        else label.textContent = timeStr(Math.max(0, (t.endAt - now) / 1000));
      }
      card.classList.toggle('active', start <= now && t.endAt > now && !paused);
      card.classList.toggle('paused', paused);
    });
  }

  function updateArmyCapacity() {
    if (!armyEl) return;
    const cap = (Sky.State.armyCap && Sky.State.armyCap()) || 0;
    const used = ((Sky.State.armyUsed && Sky.State.armyUsed()) || 0) +
      ((Sky.State.trainingUsed && Sky.State.trainingUsed()) || 0);
    const usedEl = armyEl.querySelector('.army-troops b');
    const allEl = armyEl.querySelector('.army-cap .cap-all');
    const fill = armyEl.querySelector('.army-bar i');
    if (usedEl) usedEl.textContent = String(used);
    if (allEl) allEl.textContent = '/' + cap;
    const capEl = armyEl.querySelector('.army-cap');
    const overflow = used > cap;
    if (capEl) {
      const ships = (Sky.State.countOf && Sky.State.countOf('airship')) || 0;
      const shipsEl = capEl.querySelector('.cap-ships');
      if (shipsEl) shipsEl.textContent = String(ships);
      const warn = capEl.querySelector('.cap-warn');
      if (warn) warn.classList.toggle('hidden', !overflow);
      capEl.classList.toggle('overflow', overflow);
      capEl.setAttribute('aria-label', 'Занято ' + used + ' из ' + cap + ' мест; дирижаблей: ' + ships);
    }
    if (fill) fill.style.width = (cap > 0 ? Math.min(100, Math.round(used / cap * 100)) : 0) + '%';
    const bar = armyEl.querySelector('.army-bar');
    if (bar) bar.classList.toggle('overflow', overflow);
  }

  function presetQueued() {
    const out = {};
    const q = (Sky.State && Sky.State.game && Sky.State.game.training) || [];
    q.forEach(function (t) {
      out[t.unitId] = (out[t.unitId] || 0) + (t.count || 0);
    });
    return out;
  }

  function presetChipsHTML(army, queued) {
    const g = (Sky.State && Sky.State.game) || {};
    const current = g.army || {};
    const ids = Object.keys(army || {});
    const shown = ids.slice(0, 3);
    return shown.map(function (id) {
      const have = (current[id] || 0) + (queued[id] || 0);
      const want = army[id] || 0;
      return '<span class="preset-chip" title="' + esc((unitOf(id) || {}).name || id) + '">' +
        '<span class="preset-ico' + (unitIconReady(id) ? ' has-img' : '') + '"><canvas data-preset-unit="' + esc(id) + '"></canvas>' +
        '<img class="uc-unit-img" src="' + esc(troopIconPath(id)) + '" alt="" decoding="async" draggable="false"></span>' +
        '<b>' + have + '/' + want + '</b></span>';
    }).join('') + (ids.length > 3 ? '<span class="preset-more">+' + (ids.length - 3) + '</span>' : '');
  }

  function presetCardHTML(p, i, queued) {
    if (!p) {
      return [
        '<div class="preset-card empty" data-slot="' + i + '">',
        '  <div class="preset-empty-txt">Шаблон ' + (i + 1) + ' · пусто</div>',
        '  <button type="button" class="btn btn-green" data-preset-save="' + i + '">' +
          icon('plus') + '<span>Сохранить</span></button>',
        '</div>'
      ].join('');
    }
    const g = (Sky.State && Sky.State.game) || {};
    const current = g.army || {};
    let missing = 0;
    let queuedN = 0;
    Object.keys(p.army).forEach(function (id) {
      const have = (current[id] || 0) + (queued[id] || 0);
      if (have < p.army[id]) missing += p.army[id] - have;
      queuedN += queued[id] || 0;
    });
    const status = missing <= 0
      ? (queuedN > 0 ? 'Готовится' : 'Готово')
      : 'Нужно: ' + missing;
    return [
      '<div class="preset-card" data-slot="' + i + '">',
      '  <div class="preset-top"><span class="preset-name">' + esc(p.name) + '</span>' +
        '<button type="button" class="preset-tool" data-preset-save="' + i + '" aria-label="Записать текущий отряд">' +
        icon('plus') + '</button>' +
        '<button type="button" class="preset-tool" data-preset-rename="' + i + '" aria-label="Переименовать">Имя</button>' +
        '<button type="button" class="preset-tool del" data-preset-del="' + i + '" aria-label="Удалить шаблон">' +
        icon('trash') + '</button></div>',
      '  <div class="preset-units">' + presetChipsHTML(p.army, queued) + '</div>',
      '  <div class="preset-foot">',
      '    <span class="preset-status' + (missing <= 0 ? ' ok' : '') + '">' + status + '</span>',
      '    <button type="button" class="btn btn-green preset-apply" data-preset-apply="' + i + '"' +
        (missing <= 0 ? ' disabled' : '') + '>' +
        (missing <= 0 ? (queuedN > 0 ? 'Ждём' : 'Готово') : 'Набрать') + '</button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function renderPresets() {
    if (!armyEl) return;
    const wrap = armyEl.querySelector('.army-presets-wrap');
    if (!wrap) return;
    // Шаблоны нужны и в Тренировочном дворе, и в общем списке армии.
    // В Логове их скрываем: там только тёмные войска.
    if (armyFilter === true) {
      wrap.classList.add('hidden');
      wrap.innerHTML = '';
      return;
    }
    if (!Sky.State || !Sky.State.presets) {
      wrap.classList.add('hidden');
      wrap.innerHTML = '';
      return;
    }
    wrap.classList.remove('hidden');
    const list = Sky.State.presets();
    const queued = presetQueued();
    wrap.innerHTML = [
      '<div class="army-presets">',
      '  <div class="preset-head">' + icon('star') + '<span>Шаблоны</span>',
      '    <span class="preset-hint">сохрани отряд</span></div>',
      '  <div class="preset-row">' + list.map(function (p, i) {
        return presetCardHTML(p, i, queued);
      }).join('') + '</div>',
      '</div>'
    ].join('');

    wrap.querySelectorAll('canvas[data-preset-unit]').forEach(function (cv) {
      drawUnit(cv, cv.getAttribute('data-preset-unit'));
    });
    wrap.querySelectorAll('.preset-chip').forEach(function (chip) {
      bindUnitImage(chip);
    });

    wrap.querySelectorAll('[data-preset-save]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const i = Number(btn.getAttribute('data-preset-save'));
        const existing = Sky.State.presets()[i];
        const doSave = function (overwrite) {
          const r = Sky.State.savePreset(i, { overwrite: overwrite });
          if (!r.ok) {
            UI.toast(r.error || 'Не получилось', 'bad', '#i-x');
            return;
          }
          sfx('build');
          UI.toast('Шаблон сохранён', 'good', '#i-check');
          renderPresets();
        };
        if (existing) {
          UI.confirm({
            title: 'Записать отряд?',
            text: 'В шаблоне уже есть состав. Заменим его?',
            icon: '#i-star',
            yesLabel: 'Записать',
            noLabel: 'Отмена',
            onYes: function () { doSave(true); }
          });
        } else {
          doSave(false);
        }
      });
    });

    wrap.querySelectorAll('[data-preset-apply]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const i = Number(btn.getAttribute('data-preset-apply'));
        const r = Sky.State.applyPreset(i);
        if (!r || !r.ok) {
          UI.toast((r && r.error) || 'Не получилось', 'bad', '#i-x');
          return;
        }
        if (r.total > 0) {
          sfx('click');
          UI.toast('В очередь: ' + r.total, 'good', '#i-shield');
        }
        const skipIds = Object.keys(r.skipped || {});
        if (skipIds.length) {
          UI.toast(r.skipped[skipIds[0]].reason || 'Часть не влезла', 'bad', '#i-lock');
        }
        if (!r.total && !skipIds.length) UI.toast('Отряд уже готов', 'good', '#i-check');
        renderPresets();
      });
    });

    wrap.querySelectorAll('[data-preset-rename]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const i = Number(btn.getAttribute('data-preset-rename'));
        const r = Sky.State.renamePreset(i);
        if (!r.ok) UI.toast(r.error || 'Не получилось', 'bad', '#i-x');
        else { sfx('click'); renderPresets(); }
      });
    });

    wrap.querySelectorAll('[data-preset-del]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const i = Number(btn.getAttribute('data-preset-del'));
        UI.confirm({
          title: 'Удалить шаблон?',
          text: 'Состав можно будет сохранить заново.',
          icon: '#i-trash',
          yesLabel: 'Удалить',
          noLabel: 'Отмена',
          kind: 'red',
          onYes: function () {
            const r = Sky.State.deletePreset(i);
            if (!r.ok) UI.toast(r.error || 'Не получилось', 'bad', '#i-x');
            else { sfx('click'); renderPresets(); }
          }
        });
      });
    });
  }

  function renderArmy() {
    if (!armyEl) return;
    updateArmyCapacity();
    renderQueue();
    renderPresets();
    renderTroops();
  }

  UI.openArmy = function (opts) {
    const armyTitle = (opts && opts.title) || 'Армия';
    // dark: true — только тёмные войска (Логово), false — только светлые
    // (Тренировочный двор), null/undefined — вся армия.
    armyFilter = (opts && typeof opts.dark === 'boolean') ? opts.dark : null;
    if (armyEl) {
      if (document.body.contains(armyEl)) {
        const t = armyEl.querySelector('.army-h-title span');
        if (t) t.textContent = armyTitle;
        armyEl.setAttribute('aria-label', armyTitle);
        renderArmy();
        return;
      }
      // панель осталась от прошлой сцены и уже detached — пересоздаём
      clearInterval(armyTimer);
      armyTimer = null;
      armyEl = null;
      armyHadDock = false;
    }
    if (sheetEl) UI.closeSheet();
    if (shopEl) UI.closeShop();

    // прячем док, чтобы кнопки панели армии были доступны
    const dock = document.getElementById('dock');
    armyHadDock = !!dock;
    armyDockWasHidden = dock ? dock.classList.contains('hidden') : true;
    UI.setDockVisible(false);

    armyEl = document.createElement('div');
    armyEl.className = 'sky-army panel';
    armyEl.setAttribute('role', 'dialog');
    armyEl.setAttribute('aria-label', armyTitle);
    armyEl.innerHTML = [
      '<div class="army-head">',
      '  <div class="army-h-title">' + icon('shield') + '<span>' + esc(armyTitle) + '</span></div>',
      '  <div class="army-cap" role="status" aria-label="Занято 0 из 0 мест">',
      '    <div class="army-ships">' + airshipIcon() + '<span>Дирижабли: <b class="cap-ships">0</b></span></div>',
      '    <div class="army-troops">Войска: <b>0</b><span class="cap-all">/0</span> <span class="cap-warn hidden">Переполнено</span></div>',
      '  </div>',
      '  <button type="button" class="sky-close" data-close aria-label="Закрыть">' + icon('x') + '</button>',
      '</div>',
      '<div class="bar army-bar"><i style="width:0%"></i></div>',
      '<div class="army-queue hidden"></div>',
      '<div class="army-presets-wrap"></div>',
      '<div class="army-body"><div class="army-grid"></div></div>'
    ].join('');
    sceneUI().appendChild(armyEl);

    armyEl.querySelector('[data-close]').addEventListener('click', function () {
      UI.closeArmy();
    });

    clearInterval(armyTimer);
    armyTimer = setInterval(function () {
      if (!armyEl) { clearInterval(armyTimer); armyTimer = null; return; }
      if (!document.body.contains(armyEl)) {
        // панель осталась от прошлой сцены — больше не тикаем
        clearInterval(armyTimer);
        armyTimer = null;
        armyEl = null;
        armyHadDock = false;
        return;
      }
      updateQueueTimers();
      updateArmyCapacity();
    }, 1000);

    renderArmy();
    syncPanelOpen();
  };

  UI.closeArmy = function () {
    clearInterval(armyTimer);
    armyTimer = null;
    const wasOpen = !!armyEl;
    const wasAttached = !!(armyEl && document.body.contains(armyEl));
    if (armyEl && armyEl.parentNode) armyEl.parentNode.removeChild(armyEl);
    armyEl = null;
    if (wasOpen && wasAttached && armyHadDock) UI.setDockVisible(!armyDockWasHidden);
    armyHadDock = false;
    armyFilter = null;
    syncPanelOpen();
  };

  /* ================================================================
     Зал героев
     ================================================================ */
  function heroPanelBodyHTML() {
    const altar = heroAltarLvl();
    const th = thLevel();
    const ids = (Sky.State && typeof Sky.State.heroIds === 'function')
      ? Sky.State.heroIds()
      : ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets'];
    try {
      if (Sky.State && typeof Sky.State.syncHeroUnlocks === 'function') Sky.State.syncHeroUnlocks();
    } catch (e) { /* ignore */ }
    const list = ids.map(unitOf).filter(Boolean);
    const hallUp = !!(Sky.State.isBuildingUpgrading && Sky.State.isBuildingUpgrading('heroes_hall'));
    const note = !altar
      ? (hallUp
        ? '<div class="heroes-note">' + icon('clock') + '<span>Идёт улучшение <b>Зала героев</b>.</span></div>'
        : '<div class="heroes-note">' + icon('lock') + '<span>Сначала построй <b>Зал героев</b>.</span></div>')
      : '';
    return [
      '<div class="heroes-panel">',
      note,
      '  <div class="heroes-hint">Макс. уровень = уровень Цитадели. Открытие героев: Цитадели 1/3/5/7/9.</div>',
      '  <div class="heroes-grid">' + list.map(function (u) {
        return heroCardHTML(u, { altar: altar, th: th });
      }).join('') + '</div>',
      '</div>'
    ].join('');
  }

  // Таймеры отдыха и улучшения обновляются раз в секунду, пока зал открыт.
  function startRestTimer(panel) {
    if (!panel) return;
    if (panel._restTimer) clearInterval(panel._restTimer);
    panel._restTimer = setInterval(function () {
      if (!panel.isConnected && !document.body.contains(panel)) {
        clearInterval(panel._restTimer);
        panel._restTimer = null;
        if (panel._heroUpOff) { try { panel._heroUpOff(); } catch (e) { /* ignore */ } panel._heroUpOff = null; }
        return;
      }
      let expired = false;
      panel.querySelectorAll('[data-rest]').forEach(function (el) {
        const id = el.getAttribute('data-rest');
        const left = (Sky.State.heroRecoverLeft && Sky.State.heroRecoverLeft(id)) ||
          (Sky.State.heroRestLeft && Sky.State.heroRestLeft(id)) || 0;
        if (left <= 0) { expired = true; return; }
        const span = el.querySelector('span');
        if (span) span.textContent = restLabel(left);
      });
      panel.querySelectorAll('[data-cd]').forEach(function (el) {
        const id = el.getAttribute('data-cd');
        const left = (Sky.State.heroAbilityCooldownLeft && Sky.State.heroAbilityCooldownLeft(id)) || 0;
        if (left <= 0) { expired = true; return; }
        const span = el.querySelector('span');
        if (span) span.textContent = cdLabel(left);
      });
      panel.querySelectorAll('[data-hup]').forEach(function (el) {
        const id = el.getAttribute('data-hup');
        const h = (Sky.State.game && Sky.State.game.heroes && Sky.State.game.heroes[id]) || null;
        const left = (Sky.State.heroUpgradeLeft && Sky.State.heroUpgradeLeft(id)) || 0;
        if (!h || !h.upgrading || left <= 0) { expired = true; return; }
        const timeEl = el.querySelector('[data-hup-time]');
        if (timeEl) timeEl.textContent = timeStr(left);
        const bar = el.querySelector('[data-hup-bar]');
        if (bar) {
          const total = Math.max(1, (h.upTime || 0) / 1000);
          const pct = Math.max(0, Math.min(100, (1 - left / total) * 100));
          bar.style.width = pct.toFixed(1) + '%';
        }
        const boost = (Sky.State.heroBoostCost && Sky.State.heroBoostCost(id)) || 0;
        const costEl = el.querySelector('[data-hup-cost]');
        if (costEl) costEl.textContent = String(boost);
        const btn = el.querySelector('[data-hup-boost]');
        if (btn) {
          const poor = ((Sky.State.amount && Sky.State.amount('gems')) || 0) < boost;
          btn.classList.toggle('poor', poor);
          btn.setAttribute('data-hup-poor', poor ? '1' : '0');
          btn.setAttribute('aria-label', 'Ускорить улучшение за ' + boost + ' алмазов');
        }
      });
      if (expired) refreshHeroesPanel(panel);
    }, 1000);
  }

  function refreshHeroesPanel(panel) {
    if (!panel) return;
    const body = panel.querySelector('.modal-body');
    if (!body) return;
    body.innerHTML = heroPanelBodyHTML();
    bindHeroesPanel(panel);
  }

  function bindHeroBoostButtons(panel) {
    panel.querySelectorAll('[data-hup-boost]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (btn.getAttribute('data-hup-poor') === '1') {
          sfx('error');
          UI.toast('Не хватает алмазов', 'bad', '#i-gem');
          return;
        }
        const id = btn.getAttribute('data-hup-boost');
        const r = Sky.State.heroBoost(id);
        if (!r || !r.ok) {
          sfx('error');
          UI.toast((r && r.error) || 'Не получилось', 'bad', '#i-x');
          return;
        }
        sfx('build_done');
        refreshHeroesPanel(panel);
      });
    });
  }

  /* Blender-иконка героя ложится поверх процедурного canvas; если файл не
     загрузился — картинка убирается, остаётся canvas-fallback. */
  function bindHeroImage(card) {
    if (!card) return;
    const img = card.querySelector('.uc-hero-img');
    if (!img) return;
    const art = img.parentNode;
    const show = function () {
      if (img.naturalWidth > 0) art.classList.add('has-img');
    };
    const fail = function () {
      art.classList.remove('has-img');
      if (img.parentNode) img.parentNode.removeChild(img);
    };
    if (img.complete) {
      if (img.naturalWidth > 0) show(); else fail();
      return;
    }
    img.addEventListener('load', show);
    img.addEventListener('error', fail);
  }

  /* 3D-портрет войска ложится поверх canvas; если файл не загрузился —
     картинка убирается, остаётся canvas-fallback (3D-спрайт или процедурный). */
  function bindUnitImage(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('.uc-unit-img').forEach(function (img) {
      if (img.__unitBound) return;
      img.__unitBound = true;
      const art = img.parentNode;
      const show = function () {
        if (img.naturalWidth > 0) {
          art.classList.add('has-img');
          loadedUnitIcons.add(img.getAttribute('src'));
        }
      };
      const fail = function () {
        loadedUnitIcons.delete(img.getAttribute('src'));
        art.classList.remove('has-img');
        if (img.parentNode) img.parentNode.removeChild(img);
      };
      if (img.complete) {
        if (img.naturalWidth > 0) show(); else fail();
        return;
      }
      img.addEventListener('load', show);
      img.addEventListener('error', fail);
    });
  }

  function bindHeroMoreButtons(panel) {
    panel.querySelectorAll('[data-hero-more]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const id = btn.getAttribute('data-hero-more');
        if (id) UI.openHeroDetails(id);
      });
    });
  }

  function bindHeroesPanel(panel) {
    if (!panel) return;
    panel.querySelectorAll('[data-hero]').forEach(function (card) {
      const id = card.getAttribute('data-hero');
      bindHeroImage(card);
      drawUnit(card.querySelector('canvas'), id);
      bindHeroCard(card, function () { refreshHeroesPanel(panel); });
    });
    bindHeroMoreButtons(panel);
    bindHeroBoostButtons(panel);
    startRestTimer(panel);
  }

  UI.openHeroDetails = function (id) {
    const u = unitOf(id);
    if (!u) return null;
    if (shopEl) UI.closeShop();
    if (armyEl) UI.closeArmy();
    if (sheetEl) UI.closeSheet();
    const panel = UI.modal({
      title: u.name || id,
      icon: '#i-people',
      bodyHTML: heroDetailsHTML(u),
      actions: [
        { label: 'Назад', kind: 'dark', onClick: function () { UI.openHeroes(); } },
        { label: 'Закрыть', kind: 'primary' }
      ]
    });
    if (panel) {
      panel.querySelectorAll('.hero-det').forEach(function (root) {
        bindHeroImage(root);
        drawUnit(root.querySelector('canvas'), id);
      });
    }
    sfx('click');
    return panel;
  };

  UI.openHeroes = function () {
    if (shopEl) UI.closeShop();
    if (armyEl) UI.closeArmy();
    if (sheetEl) UI.closeSheet();

    const panel = UI.modal({
      title: 'Зал героев',
      icon: '#i-people',
      bodyHTML: heroPanelBodyHTML(),
      actions: [{ label: 'Закрыть', kind: 'dark' }]
    });
    bindHeroesPanel(panel);
    // Тост о завершении приходит из tick(), даже если карточка уже обновилась.
    if (Sky.Bus && Sky.Bus.on) {
      panel._heroUpOff = Sky.Bus.on('hero:upgraded', function (p) {
        if (!p || !panel || !document.body.contains(panel)) return;
        const u = unitOf(p.id) || {};
        sfx('build_done');
        UI.toast('Герой улучшен: ' + (u.name || p.id) + ' · ур. ' + p.level, 'good', '#i-up');
        refreshHeroesPanel(panel);
      });
    }
    sfx('click');
    return panel;
  };

  /* ================================================================
     Карточка здания
     ================================================================ */
  let sheetEl = null;
  let sheetB = null;
  let sheetOpts = {};
  let sheetSig = '';
  let sheetMode = 'building';
  let sheetOb = null;
  let fortBusy = false;

  function pendingOf(b) {
    if (!Sky.State || !Sky.State.pendingLoot) return 0;
    try { return Sky.State.pendingLoot(b) || 0; } catch (e) { return 0; }
  }

  function isFortressType(type) {
    return type === 'sky_fortress' || type === 'clan_castle';
  }

  function fortressSpoilsSafe(b) {
    try {
      if (Sky.State && typeof Sky.State.fortressSpoils === 'function') {
        const s = Sky.State.fortressSpoils(b) || {};
        return {
          gold: Math.max(0, Math.floor(Number(s.gold) || 0)),
          elixir: Math.max(0, Math.floor(Number(s.elixir) || 0)),
          dark: Math.max(0, Math.floor(Number(s.dark) || 0)),
          gems: Math.max(0, Math.floor(Number(s.gems) || 0))
        };
      }
    } catch (e) { /* fallback ниже */ }
    const src = (b && b.spoils && typeof b.spoils === 'object') ? b.spoils : {};
    return {
      gold: Math.max(0, Math.floor(Number(src.gold) || 0)),
      elixir: Math.max(0, Math.floor(Number(src.elixir) || 0)),
      dark: Math.max(0, Math.floor(Number(src.dark) || 0)),
      gems: Math.max(0, Math.floor(Number(src.gems) || 0))
    };
  }

  function fortressGarrisonSafe(b) {
    try {
      if (Sky.State && typeof Sky.State.fortressGarrison === 'function') {
        const g = Sky.State.fortressGarrison(b) || {};
        const out = {};
        for (const id in g) {
          if (!Object.prototype.hasOwnProperty.call(g, id)) continue;
          const n = Math.floor(Number(g[id]) || 0);
          if (n > 0) out[id] = n;
        }
        return out;
      }
    } catch (e) { /* fallback ниже */ }
    const src = (b && b.garrison && typeof b.garrison === 'object' && !Array.isArray(b.garrison))
      ? b.garrison : {};
    const out = {};
    for (const id in src) {
      if (!Object.prototype.hasOwnProperty.call(src, id)) continue;
      const u = unitOf(id);
      if (!u || u.kind !== 'troop') continue;
      const n = Math.floor(Number(src[id]) || 0);
      if (n > 0) out[id] = n;
    }
    return out;
  }

  function fortressUsedSafe(b) {
    try {
      if (Sky.State && typeof Sky.State.fortressUsed === 'function') {
        return Math.max(0, Math.floor(Number(Sky.State.fortressUsed(b)) || 0));
      }
    } catch (e) { /* fallback ниже */ }
    const g = fortressGarrisonSafe(b);
    let used = 0;
    for (const id in g) {
      const u = unitOf(id) || {};
      used += g[id] * ((u && u.housing) || 1);
    }
    return used;
  }

  function fortressCapacitySafe(b) {
    try {
      if (Sky.State && typeof Sky.State.fortressCapacity === 'function') {
        const n = Math.floor(Number(Sky.State.fortressCapacity(b)) || 0);
        if (n > 0) return n;
      }
    } catch (e) { /* fallback ниже */ }
    return 20;
  }

  function clanSummarySafe() {
    try {
      if (Sky.Clan && typeof Sky.Clan.summary === 'function') {
        const s = Sky.Clan.summary();
        if (s && typeof s === 'object') return s;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function clanStateSafe() {
    try {
      if (Sky.Clan && typeof Sky.Clan.state === 'function') {
        const s = Sky.Clan.state();
        if (s && typeof s === 'object') return s;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function sheetStatsHTML(b) {
    const d = defOf(b.type) || {};
    const ld = (Sky.State.levelDef && Sky.State.levelDef(b.type, b.level)) || {};
    const next = byLvl(b.type, (b.level || 0) + 1);
    const showNext = !!(next && (next.th || 1) <= thLevel());
    const items = [];
    const isFort = isFortressType(b.type);

    function pair(cur, nxt) {
      cur = cur == null ? 0 : cur;
      if (showNext && nxt != null && nxt > cur) {
        return fmt(cur) + ' <span class="up">→ ' + fmt(nxt) + '</span>';
      }
      return fmt(cur);
    }

    if (ld.hp) items.push(['Здоровье', pair(ld.hp, next && next.hp)]);
    if (isFort) {
      const cap = fortressCapacitySafe(b);
      const used = fortressUsedSafe(b);
      items.push(['Вместимость подкреплений', fmt(cap)]);
      items.push(['Занято', fmt(used) + ' / ' + fmt(cap)]);
    }
    if (ld.dps) items.push([ld.splashRadius ? 'Урон по площади' : 'Урон', pair(ld.dps, next && next.dps)]);
    if (d.category === 'trap' && ld.damage) {
      items.push([ld.splashRadius ? 'Урон по площади' : 'Урон', pair(ld.damage, next && next.damage)]);
    }
    if (d.category === 'trap' && ld.splashRadius && !ld.slowFactor) {
      items.push(['Радиус', pair(ld.splashRadius, next && next.splashRadius)]);
    }
    if (d.category === 'trap' && ld.slowFactor) {
      const pct = Math.round((1 - ld.slowFactor) * 100);
      const nextPct = next && next.slowFactor ? Math.round((1 - next.slowFactor) * 100) : null;
      const cur = pct + '% · ' + (ld.duration || 3) + 'с';
      const nxt = showNext && nextPct != null && nextPct > pct
        ? pct + '% · ' + (ld.duration || 3) + 'с <span class="up">→ ' + nextPct + '% · ' + (next.duration || 3) + 'с</span>'
        : cur;
      items.push(['Замедление', nxt]);
    }
    if (d.category === 'trap' && d.targets === 'air') items.push(['Цель', 'Воздух']);
    if (ld.production) {
      const mult = C.PRODUCTION_MULT || 1;
      const perHour = Math.round(ld.production * mult);
      const nextHour = next && next.production ? Math.round(next.production * mult) : null;
      items.push(['Добыча/ч', '+' + pair(perHour, nextHour)]);
    }
    if (ld.capacity && !isFort) {
      if (d.category === 'storage' && Sky.State.storageEffective) {
        const eff = Sky.State.storageEffective(b);
        const cur = Sky.State.resourceOf ? Sky.State.resourceOf(b.type) : null;
        const total = cur && Sky.State.capacity ? Sky.State.capacity(cur) : 0;
        items.push(['Вместимость', '<span style="font-size:14px">' + fmt(eff) + (total > 0 ? ' / ' + fmt(total) : '') + '</span>']);
      } else {
        items.push([d.category === 'army' ? 'Места' : 'Вместимость', pair(ld.capacity, next && next.capacity)]);
      }
    }
    if (ld.healPerSec) items.push(['Лечение/с', pair(ld.healPerSec, next && next.healPerSec)]);

    return '<div class="stat-row">' + items.slice(0, 3).map(function (it) {
      return '<div class="stat">' + it[0] + '<b>' + it[1] + '</b></div>';
    }).join('') + '</div>';
  }

  function citadelGateHTML(b) {
    if (!b || b.type !== 'citadel' || !Sky.State || !Sky.State.citadelGate) return '';
    if (!byLvl(b.type, (b.level || 0) + 1)) return '';
    const gate = Sky.State.citadelGate((b.level || 0) + 1);
    if (!gate || gate.enforced === false) return '';
    const starRow = [
      '<div class="cg-row' + (gate.stars >= gate.starsNeed ? ' ok' : '') + '">',
      '  <span class="cg-check">' + icon(gate.stars >= gate.starsNeed ? 'check' : 'lock') + '</span>',
      '  <span class="cg-txt">Босс острова: <b>' + gate.stars + '/' + gate.starsNeed + '★</b></span>',
      '</div>'
    ].join('');
    const buildRow = [
      '<div class="cg-row' + (gate.maxed >= gate.maxedNeed ? ' ok' : '') + '">',
      '  <span class="cg-check">' + icon(gate.maxed >= gate.maxedNeed ? 'check' : 'lock') + '</span>',
      '  <span class="cg-txt">Здания на максимуме: <b>' + gate.maxed + '/' + gate.maxedNeed + '</b></span>',
      '</div>'
    ].join('');
    return [
      '<div class="citadel-gate' + (gate.ok ? ' done' : '') + '">',
      '  <div class="cg-title">' + icon('star') + '<span>Испытание Цитадели</span></div>',
      starRow,
      buildRow,
      '</div>'
    ].join('');
  }

  // Короткая строка зависимостей: что открывает следующий уровень двора/котла
  // и какая Цитадель нужна для апгрейда.
  function buildingDepsHTML(b) {
    const type = b.type;
    /* У Цитадели своя карточка «Испытание Цитадели» (citadelGateHTML);
       не показываем самоссылку «Нужна Цитадель N» в её же окне. */
    if (type === 'citadel') return '';
    const lvl = b.level || 0;
    const next = byLvl(type, lvl + 1);
    const th = thLevel();
    const parts = [];
    const isBarracks = type === 'training_yard' || type === 'lair';
    const isSpellFactory = type === 'spell_cauldron' || type === 'dark_cauldron';

    if (isBarracks) {
      const dark = type === 'lair';
      const all = (Sky.Data && Sky.Data.units) || {};
      const current = [];
      const upcoming = [];
      for (const id in all) {
        const u = all[id];
        if (!u || u.kind !== 'troop') continue;
        const uDark = !!(u.levels && u.levels[0] && u.levels[0].currency === 'dark');
        if (uDark !== dark || u.unlockBarracks == null) continue;
        // Для Ледяного голема источник требует Логово 8, но в SkyNew он
        // бонусный TH10-боец и training_yardNeedFor ограничивает требование до 7.
        const need = (Sky.State.training_yardNeedFor ? Sky.State.training_yardNeedFor(id) : u.unlockBarracks);
        if (need === lvl) current.push(u.name || id);
        if (next && need === next.lvl && (u.unlockTH || 1) <= th) {
          upcoming.push(u.name || id);
        }
      }
      if (current.length) parts.push('Сейчас: ' + current.join(', '));
      if (upcoming.length) parts.push('Двор ' + next.lvl + ': ' + upcoming.join(', '));
    }

    if (isSpellFactory && next) {
      const curLd = (Sky.State.levelDef && Sky.State.levelDef(type, lvl)) || {};
      const nextLd = (Sky.State.levelDef && Sky.State.levelDef(type, next.lvl)) || {};
      if (nextLd.capacity && nextLd.capacity !== curLd.capacity) {
        parts.push('Слотов заклинаний: ' + (curLd.capacity || 0) + ' → ' + nextLd.capacity);
      }
    }

    if (next && (next.th || 1) > th) {
      parts.push('Нужна ' + thName() + ' ' + (next.th || 1));
    }
    if (!parts.length) return '';
    return '<div class="dep-note">' + icon('up') + '<span>' + esc(parts.join(' · ')) + '</span></div>';
  }

  function fortressHTML(b) {
    if (!b || !isFortressType(b.type)) return '';
    const cs = clanSummarySafe();
    const loaded = !!(cs && cs.loaded !== false);
    const inClan = !!(loaded && cs.inClan);
    const spoils = fortressSpoilsSafe(b);
    const garrison = fortressGarrisonSafe(b);
    const used = fortressUsedSafe(b);
    const cap = fortressCapacitySafe(b);
    const lvl = b.level || 0;
    const st = clanStateSafe();
    const fortState = (st && st.fortress && typeof st.fortress === 'object') ? st.fortress : null;
    const chat = (st && Array.isArray(st.chat)) ? st.chat : [];
    let openReq = false;
    let openReqRemaining = 0;
    let openIncoming = 0;
    for (let i = 0; i < chat.length; i++) {
      const m = chat[i];
      if (!m || m.kind !== 'request' || !m.open) continue;
      if (m.mine) {
        openReq = true;
        openReqRemaining = Math.max(0, Math.floor(Number(m.remaining) || 0));
      } else {
        openIncoming++;
      }
    }
    const html = [];

    /* Клан */
    html.push('<div class="fort-card clan">');
    html.push('<div class="fort-title">' + icon('shield') + '<span>Клан</span></div>');
    if (!loaded) {
      html.push('<div class="fort-note">Клан: загрузка…</div>');
      html.push('<div class="fort-btns"><button type="button" class="btn btn-dark fort-btn" data-act="clan-open">' +
        icon('shield') + '<span>Открыть клан</span></button></div>');
    } else if (!inClan) {
      const inv = Math.max(0, Math.floor(Number(cs.invites) || 0));
      html.push('<div class="fort-note">Создай клан (Цитадель 4 и 50 алмазов) или вступи в существующий. Чат, подкрепления и войны клана — внутри.</div>');
      if (inv > 0) {
        html.push('<div class="fort-badges"><span class="fort-badge">Приглашения: ' + fmt(inv) + '</span></div>');
      }
      html.push('<div class="fort-btns"><button type="button" class="btn btn-dark fort-btn" data-act="clan-open">' +
        icon('shield') + '<span>Клан: найти или создать</span></button></div>');
    } else {
      const tag = cs.tag || '';
      const name = cs.name || '';
      let role = cs.role || '';
      try {
        if (Sky.Clan && typeof Sky.Clan.roleLabel === 'function') role = Sky.Clan.roleLabel(role);
      } catch (e) { /* ignore */ }
      const rating = Math.max(0, Math.floor(Number(cs.rating) || 0));
      const badges = [];
      if (cs.warMatched) badges.push('<span class="fort-badge war">Война идёт</span>');
      if (cs.warWaiting) badges.push('<span class="fort-badge wait">Ждём соперника</span>');
      if (Number(cs.applications) > 0) badges.push('<span class="fort-badge">Заявки: ' + fmt(cs.applications) + '</span>');
      if (Number(cs.invites) > 0) badges.push('<span class="fort-badge">Приглашения: ' + fmt(cs.invites) + '</span>');
      if (cs.lastWar && !cs.lastWarSeen) badges.push('<span class="fort-badge">Новый итог войны</span>');
      const line = (tag ? '[' + tag + '] ' : '') + name + ' · ' + role + ' · Рейтинг ' + fmt(rating);
      html.push('<div class="fort-clan-line"><span>' + esc(line) + '</span></div>');
      if (badges.length) html.push('<div class="fort-badges">' + badges.join('') + '</div>');
      html.push('<div class="fort-btns">' +
        '<button type="button" class="btn btn-green fort-btn" data-act="clan-open">' +
        icon('shield') + '<span>Клан и чат</span></button>' +
        '<button type="button" class="btn btn-dark fort-btn" data-act="clan-war">' +
        icon('swords') + '<span>Война кланов</span></button>' +
        '</div>');
    }
    html.push('</div>');

    /* Казна войны */
    const spoilsTotal = spoils.gold + spoils.elixir + spoils.dark + spoils.gems;
    html.push('<div class="fort-card spoils">');
    html.push('<div class="fort-title">' + icon('gold') + '<span>Казна войны</span></div>');
    if (spoilsTotal > 0) {
      const rows = [['gold', 'золото'], ['elixir', 'эфир'], ['dark', 'мрак'], ['gems', 'алмазы']];
      const chips = rows.filter(function (r) { return spoils[r[0]] > 0; }).map(function (r) {
        return '<span class="fort-chip ' + r[0] + '">' + icon(curIcon(r[0])) +
          '<b>+' + fmt(spoils[r[0]]) + '</b><span>' + r[1] + '</span></span>';
      }).join('');
      html.push('<div class="fort-res">' + chips + '</div>');
      html.push('<div class="fort-btns"><button type="button" class="btn btn-green fort-btn" data-act="fortress-collect"' +
        (fortBusy ? ' disabled aria-disabled="true"' : '') + '>' +
        icon('check') + '<span>' + (fortBusy ? 'Забираем…' : 'Забрать награды') + '</span></button></div>');
    } else {
      html.push('<div class="fort-empty">Пока пусто — награда появится после окончания войны.</div>');
    }
    html.push('<div class="fort-note">Награды за победы и поражения в войнах клана копятся здесь и не пропадают. ' +
      'Забирай, когда удобно — склады имеют лимит.</div>');
    html.push('</div>');

    /* Подкрепления */
    html.push('<div class="fort-card garrison">');
    html.push('<div class="fort-title">' + icon('people') +
      '<span>Подкрепления (' + fmt(used) + '/' + fmt(cap) + ')</span></div>');
    if (lvl < 1) {
      html.push('<div class="fort-note">Дострой крепость, чтобы принимать подкрепления.</div>');
    } else {
      const ids = Object.keys(garrison);
      if (ids.length) {
        const list = ids.map(function (id) {
          const u = unitOf(id) || {};
          const housing = (u && u.housing) || 1;
          const seats = garrison[id] * housing;
          return '<div class="fort-unit">' +
            '<span class="fort-unit-name">' + esc(u.name || id) + '</span>' +
            '<span class="fort-unit-count">×' + fmt(garrison[id]) + '</span>' +
            '<span class="fort-unit-seats">' + fmt(seats) + ' мест</span></div>';
        }).join('');
        html.push('<div class="fort-list">' + list + '</div>');
        html.push('<div class="fort-garr-sum">Занято: <b>' + fmt(used) + ' / ' + fmt(cap) + '</b></div>');
      } else {
        html.push('<div class="fort-empty">Пока никого. Запроси подкрепление в чате клана — ' +
          'соклановцы отправят свои войска, всего до 20 мест.</div>');
      }
      if (!inClan) {
        html.push('<div class="fort-note">Вступи в клан, чтобы запрашивать подкрепления у соклановцев.</div>');
      } else {
        const full = used >= cap ||
          !!(fortState && Number(fortState.free) === 0) ||
          !!(fortState && Number(fortState.capacity) > 0 &&
             Number(fortState.used) >= Number(fortState.capacity));
        const noFort = !!(fortState && fortState.hasFortress === false);
        const canReq = !openReq && !full && !noFort && !fortBusy;
        const reqLabel = fortBusy ? 'Отправляем…' : 'Запросить подкрепление';
        const reqBtn = '<button type="button" class="btn btn-green fort-btn" data-act="reinforce-request"' +
          (canReq ? '' : ' disabled aria-disabled="true"') + '>' + icon('people') +
          '<span>' + esc(reqLabel) + '</span></button>';
        const chatLabel = openIncoming > 0 ? 'Открыть чат (' + fmt(openIncoming) + ')'
          : (openReq ? 'Открыть чат' : 'Чат клана');
        const chatBtn = '<button type="button" class="btn btn-dark fort-btn" data-act="clan-chat">' +
          icon('shield') + '<span>' + esc(chatLabel) + '</span></button>';
        html.push('<div class="fort-btns">' + reqBtn + chatBtn + '</div>');
        if (openReq) {
          html.push('<div class="fort-note">Твой запрос активен · свободно ' + fmt(openReqRemaining) + ' мест</div>');
        }
        if (openIncoming > 0) {
          html.push('<div class="fort-note">Соклановцы просят подкрепление: ' + fmt(openIncoming) + '</div>');
        }
        if (noFort) {
          html.push('<div class="fort-note">Подкрепления принимаются в Небесной крепости. Построй её: «Строить» → «Армия» → «Небесная крепость» (Цитадель 4).</div>');
        } else if (full) {
          html.push('<div class="fort-note">Свободных мест нет: ' + fmt(used) + ' из ' + fmt(cap) + ' занято.</div>');
        }
      }
    }
    html.push('</div>');

    return '<div class="fort-wrap">' + html.join('') + '</div>';
  }

  function sheetMainHTML(b, out) {
    const d = defOf(b.type) || {};
    const ld = (Sky.State.levelDef && Sky.State.levelDef(b.type, b.level)) || {};

    if (out.upgrading) {
      const gems = (Sky.State.amount && Sky.State.amount('gems')) || 0;
      const boost = (Sky.State.boostCost && Sky.State.boostCost(out.left)) || 1;
      const canBoost = gems >= boost;
      return [
        '<div class="dep-note">' + icon('hammer') +
        '<span>Улучшается — здание не работает до конца работ</span></div>',
        '<button type="button" class="btn btn-primary sheet-timer" disabled>',
        '  <span class="sheet-timer-row">' + icon('clock') +
        '<span class="js-left">Готово через ' + timeStr(out.left) + '</span></span>',
        '  <span class="bar sheet-bar js-bar"><i style="width:' + Math.round(out.progress * 100) + '%"></i></span>',
        '</button>',
        '<button type="button" class="btn btn-green sheet-boost' + (canBoost ? '' : ' poor') + '"' +
        ' data-act="boost" data-poor="' + (canBoost ? '0' : '1') + '"' +
        ' aria-label="Ускорить за ' + boost + ' алмазов">' +
        icon('gem') + '<span>Ускорить · <span data-js-boost>' + fmt(boost) + '</span></span></button>'
      ].join('');
    }

    const parts = [];
    if (!out.upgrading && typeof sheetOpts.onBrew === 'function') {
      parts.push('<button type="button" class="btn btn-green sheet-brew" data-act="brew">' +
        icon('star') + '<span>Варить</span></button>');
    }
    if (!out.upgrading && typeof sheetOpts.onLab === 'function') {
      parts.push('<button type="button" class="btn btn-green sheet-train" data-act="lab">' +
        icon('hammer') + '<span>Исследовать</span></button>');
    }
    if (!out.upgrading && typeof sheetOpts.onTrain === 'function') {
      parts.push('<button type="button" class="btn btn-green sheet-train" data-act="train">' +
        icon('swords') + '<span>Тренировать</span></button>');
    }
    if (!out.upgrading && b.type === 'heroes_hall' && (b.level || 0) > 0) {
      parts.push('<button type="button" class="btn btn-green sheet-train" data-act="heroes">' +
        icon('people') + '<span>Герои</span></button>');
    }
    const isCollector = !!(ld.production && ld.capacity);
    const pending = pendingOf(b);
    if (isCollector && pending > 0) {
      const resCur = (Sky.State.resourceOf && Sky.State.resourceOf(b.type)) || ld.currency || d.currency || 'gold';
      parts.push('<button type="button" class="btn btn-green" data-act="collect">' +
        icon(curIcon(resCur)) +
        '<span>Собрать +<span data-js-collect>' + fmt(pending) + '</span></span></button>');
    }

    const lvl = b.level || 0;
    const maxLvl = maxLvlOf(b.type);
    const next = byLvl(b.type, lvl + 1);

    if (!next || lvl >= maxLvl) {
      parts.push('<button type="button" class="btn" disabled>' + icon('up') + '<span>Максимум</span></button>');
    } else if (b.type !== 'citadel' && (next.th || 1) > thLevel()) {
      parts.push('<button type="button" class="btn" disabled>' + icon('lock') +
        '<span>' + esc(thName()) + ' ' + (next.th || 1) + '</span></button>');
    } else if (b.type === 'citadel' && Sky.State.citadelGate && (function () {
      const gate = Sky.State.citadelGate(lvl + 1);
      return gate.enforced !== false && !gate.ok;
    })()) {
      parts.push('<button type="button" class="btn btn-primary poor" data-act="gate" data-gate="1">' +
        icon('lock') + '<span>Испытание Цитадели</span></button>');
    } else {
      const cur = next.currency || 'gold';
      const afford = !!(Sky.State.canAfford && Sky.State.canAfford(next.cost || 0, cur));
      parts.push('<button type="button" class="btn btn-primary' + (afford ? '' : ' poor') + '" data-act="upgrade" data-poor="' +
        (afford ? '0' : '1') + '">' + icon('up') + '<span>Улучшить</span>' +
        '<span class="btn-cost ' + curClass(cur) + '">' + icon(curIcon(cur)) + '<span>' + fmt(next.cost || 0) + '</span></span></button>');

      // Докупить недостающее до улучшения за алмазы (не для алмазных цен).
      if (!afford && cur !== 'gems' && Sky.State.topUpForUpgrade && Sky.State.resourceGemCost) {
        const have = (Sky.State.amount && Sky.State.amount(cur)) || 0;
        const cap = (Sky.State.capacity && Sky.State.capacity(cur)) || 0;
        const missing = Math.max(0, (next.cost || 0) - have);
        const free = Math.max(0, cap - have);
        if (free < missing) {
          parts.push('<button type="button" class="btn" disabled>' + icon('lock') +
            '<span>Склады полны</span></button>');
        } else {
          const gems = Sky.State.resourceGemCost(cur, missing);
          const gemsHave = (Sky.State.amount && Sky.State.amount('gems')) || 0;
          const canPay = gemsHave >= gems;
          parts.push('<button type="button" class="btn btn-green sheet-topup' + (canPay ? '' : ' poor') + '"' +
            ' data-act="topup" data-poor="' + (canPay ? '0' : '1') + '">' +
            icon('gem') + '<span>Использовать алмазы · ' + fmt(gems) + '</span></button>');
        }
      }
    }

    return parts.join('');
  }

  function sheetSigFor(b) {
    const upgrading = !!(b.upEnd && b.upEnd > Date.now());
    const pending = pendingOf(b) > 0 ? 1 : 0;
    const ld = (Sky.State.levelDef && Sky.State.levelDef(b.type, b.level)) || {};
    const next = byLvl(b.type, (b.level || 0) + 1);
    const afford = next && Sky.State.canAfford
      ? (Sky.State.canAfford(next.cost || 0, next.currency || 'gold') ? 1 : 0)
      : 0;
    let gateSig = '';
    if (b.type === 'citadel' && Sky.State.citadelGate) {
      const gate = Sky.State.citadelGate((b.level || 0) + 1);
      gateSig = gate ? (gate.ok ? 'g' : 'x') + gate.stars + ':' + gate.maxed : '';
    }
    // Доступность докупки за алмазы, чтобы кнопка обновлялась при изменении ресурсов.
    let topupSig = '';
    if (next && !afford) {
      const cur = next.currency || 'gold';
      if (cur !== 'gems') {
        const have = (Sky.State.amount && Sky.State.amount(cur)) || 0;
        const cap = (Sky.State.capacity && Sky.State.capacity(cur)) || 0;
        const missing = Math.max(0, (next.cost || 0) - have);
        const free = Math.max(0, cap - have);
        if (free < missing) {
          topupSig = 'full';
        } else {
          const gems = (Sky.State.resourceGemCost && Sky.State.resourceGemCost(cur, missing)) || 0;
          const gemsHave = (Sky.State.amount && Sky.State.amount('gems')) || 0;
          topupSig = gemsHave >= gems ? 'pay' : 'poor';
        }
      }
    }
    let fortSig = '';
    if (isFortressType(b.type)) {
      const sp = fortressSpoilsSafe(b);
      const ga = fortressGarrisonSafe(b);
      const gSig = Object.keys(ga).sort().map(function (k) { return k + ':' + ga[k]; }).join(',');
      const cs = clanSummarySafe();
      const csSig = cs ? [
        cs.loaded === false ? 0 : 1,
        cs.inClan ? 1 : 0,
        cs.tag || '',
        cs.name || '',
        cs.role || '',
        Math.floor(Number(cs.rating) || 0),
        Math.floor(Number(cs.invites) || 0),
        Math.floor(Number(cs.applications) || 0),
        cs.warMatched ? 1 : 0,
        cs.warWaiting ? 1 : 0,
        (cs.lastWar && !cs.lastWarSeen) ? 1 : 0
      ].join(':') : 'none';
      const st = clanStateSafe();
      const f = (st && st.fortress && typeof st.fortress === 'object') ? st.fortress : null;
      const fSig = f ? [
        f.hasFortress === false ? 0 : 1,
        Math.floor(Number(f.capacity) || 0),
        Math.floor(Number(f.used) || 0),
        Math.floor(Number(f.free) || 0)
      ].join(':') : 'none';
      const chat = (st && Array.isArray(st.chat)) ? st.chat : [];
      let openReq = 0;
      let openIncoming = 0;
      let openReqRemaining = 0;
      for (let i = 0; i < chat.length; i++) {
        const m = chat[i];
        if (!m || m.kind !== 'request' || !m.open) continue;
        if (m.mine) { openReq = 1; openReqRemaining = Math.floor(Number(m.remaining) || 0); }
        else openIncoming++;
      }
      fortSig = [sp.gold, sp.elixir, sp.dark, sp.gems, gSig, csSig, fSig, openReq, openIncoming, openReqRemaining, fortBusy ? 1 : 0].join('~');
    }
    return [b.uid, b.level, b.upTo || 0, upgrading ? 1 : 0, pending, afford, topupSig, ld.production ? 1 : 0, gateSig, fortSig].join('|');
  }

  function renderSheet() {
    if (!sheetEl || !sheetB) return;
    const b = sheetB;
    const d = defOf(b.type) || {};
    const now = Date.now();
    const left = b.upEnd ? Math.max(0, (b.upEnd - now) / 1000) : 0;
    const getTotal = b.upTime || (left > 0 ? left * 1000 : 1);
    const progress = b.upEnd ? Math.max(0, Math.min(1, 1 - (b.upEnd - now) / getTotal)) : 0;
    const upgrading = !!(b.upEnd && b.upEnd > now);
    const building = !b.level || b.level <= 0;
    const out = { upgrading: upgrading, left: left, progress: progress };

    const tools = [];
    if (upgrading) {
      tools.push('<button type="button" class="btn btn-icon btn-red sheet-cancel" data-act="cancel"' +
        ' aria-label="Отменить" title="Отменить">' + icon('x') + '</button>');
    }
    if (typeof sheetOpts.onMove === 'function') {
      tools.push('<button type="button" class="btn btn-icon" data-act="move" aria-label="Перенести" title="Перенести">' +
        icon('move') + '</button>');
    }
    if (!upgrading && typeof sheetOpts.onSell === 'function' && b.type !== 'citadel' &&
        b.type !== 'heroes_hall' && b.type !== 'hero_hall' && !isFortressType(b.type)) {
      tools.push('<button type="button" class="btn btn-icon" data-act="sell" aria-label="Продать" title="Продать">' +
        icon('trash') + '</button>');
    }

    sheetEl.innerHTML = [
      '<div class="sheet-head">',
      '  <div class="sheet-art"><canvas></canvas></div>',
      '  <div class="sheet-title-wrap">',
      '    <div class="sheet-title">' + esc(buildingName(b.type, d)) + (building ? ' · Строится' : '') + '</div>',
      '    <div class="sheet-sub">' + (building ? 'Новое здание' : 'Уровень ' + b.level) + '</div>',
      '  </div>',
      '  <button type="button" class="sky-close" data-close aria-label="Закрыть">' + icon('x') + '</button>',
      '</div>',
      '<div class="sheet-body">',
      sheetStatsHTML(b),
      citadelGateHTML(b),
      buildingDepsHTML(b),
      fortressHTML(b),
      '<div class="sheet-actions">' + tools.join('') + '<div class="sheet-main">' + sheetMainHTML(b, out) + '</div></div>',
      '</div>'
    ].join('');

    drawBuilding(sheetEl.querySelector('canvas'), b.type, b.level || 1);

    sheetEl.querySelector('[data-close]').addEventListener('click', function () {
      UI.closeSheet();
    });

    sheetEl.querySelectorAll('[data-act]').forEach(function (actEl) {
      actEl.addEventListener('click', function () {
        const act = actEl.getAttribute('data-act');
        if (act === 'cancel') {
          const isNew = !b.level || b.level <= 0;
          UI.confirm({
            title: isNew ? 'Отменить стройку?' : 'Отменить улучшение?',
            text: isNew ? 'Вернём всю цену' : 'Вернём половину цены',
            icon: '#i-clock',
            yesLabel: 'Отменить',
            noLabel: 'Оставить',
            kind: 'red',
            onYes: function () {
              const r = Sky.State.cancelUpgrade(b.uid);
              if (!r || !r.ok) {
                UI.toast('Не получилось отменить', 'bad', '#i-x');
                return;
              }
              sfx('click');
              UI.toast(isNew ? 'Стройка отменена' : 'Улучшение отменено', 'good', '#i-check');
              if (UI.refresh) UI.refresh();
              if (isNew) UI.closeSheet(true);
            }
          });
          return;
        }
        if (act === 'brew') {
          if (typeof sheetOpts.onBrew !== 'function') return;
          const cb = sheetOpts.onBrew;
          UI.closeSheet(true);
          try { cb(b); } catch (e) { console.error('[sheet] onBrew', e); }
          return;
        }
        if (act === 'lab') {
          if (typeof sheetOpts.onLab !== 'function') return;
          const cb = sheetOpts.onLab;
          UI.closeSheet(true);
          try { cb(b); } catch (e) { console.error('[sheet] onLab', e); }
          return;
        }
        if (act === 'train') {
          if (typeof sheetOpts.onTrain !== 'function') return;
          const cb = sheetOpts.onTrain;
          UI.closeSheet(true);
          try { cb(b); } catch (e) { console.error('[sheet] onTrain', e); }
          return;
        }
        if (act === 'heroes') {
          UI.closeSheet();
          try { UI.openHeroes(); } catch (e) { console.error('[sheet] onHeroes', e); }
          return;
        }
        if (act === 'move') {
          if (typeof sheetOpts.onMove !== 'function') return;
          const cb = sheetOpts.onMove;
          UI.closeSheet(true);
          try { cb(b); } catch (e) { console.error('[sheet] onMove', e); }
          return;
        }
        if (act === 'sell') {
          if (typeof sheetOpts.onSell !== 'function') return;
          const cb = sheetOpts.onSell;
          UI.confirm({
            title: 'Продать?',
            text: 'Вернём половину цены',
            icon: '#i-trash',
            yesLabel: 'Продать',
            noLabel: 'Отмена',
            kind: 'red',
            onYes: function () {
              UI.closeSheet(true);
              try { cb(b); } catch (e) { console.error('[sheet] onSell', e); }
            }
          });
          return;
        }
        if (act === 'collect') {
          const got = Sky.State.collect(b.uid);
          if (got > 0) {
            const ld = Sky.State.levelDef(b.type, b.level) || {};
            const cur = ld.currency || d.currency || 'gold';
            UI.toast('+' + fmt(got), cur, curIcon(cur));
            sfx('coin');
          }
          return;
        }
        if (act === 'clan-open' || act === 'clan-war' || act === 'clan-chat') {
          sfx('click');
          UI.closeSheet(true);
          const view = act === 'clan-war' ? 'war' : (act === 'clan-chat' ? 'chat' : 'home');
          if (typeof UI.openClan === 'function') {
            try { UI.openClan(view, { from: 'fortress' }); return; } catch (e) { /* fallback ниже */ }
          }
          UI.toast('Кланы загружаются…', 'bad', '#i-shield');
          return;
        }
        if (act === 'fortress-collect') {
          if (fortBusy) return;
          if (actEl.disabled || actEl.getAttribute('aria-disabled') === 'true') return;
          fortBusy = true;
          renderSheet();
          const r = (Sky.State && typeof Sky.State.collectFortress === 'function')
            ? Sky.State.collectFortress(b.uid) : null;
          fortBusy = false;
          const keys = ['gold', 'elixir', 'dark', 'gems'];
          const gotParts = [];
          const leftParts = [];
          let gotTotal = 0;
          let leftTotal = 0;
          for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            const gotN = r && r.got && Number(r.got[k]) || 0;
            const leftN = r && r.left && Number(r.left[k]) || 0;
            if (gotN > 0) { gotParts.push('+' + fmt(gotN) + ' ' + curNameGen(k)); gotTotal += gotN; }
            if (leftN > 0) { leftParts.push('+' + fmt(leftN) + ' ' + curNameGen(k)); leftTotal += leftN; }
          }
          if (r && r.ok) {
            if (leftTotal > 0) {
              const msg = 'Получено: ' + (gotParts.join(' · ') || '—') +
                ' · В Казне осталось: ' + (leftParts.join(' · ') || '—') + ' — склады имеют лимит.';
              UI.toast(msg, 'good', '#i-gold');
            } else {
              const msg = gotParts.length ? ('Получено: ' + gotParts.join(' · ')) : 'Награды получены';
              UI.toast(msg, 'good', '#i-gold');
            }
            sfx('coin');
            if (leftTotal === 0) {
              try {
                const stC = clanStateSafe();
                const csC = clanSummarySafe();
                const lw = stC && stC.lastWar ? stC.lastWar : (csC && csC.lastWar ? csC.lastWar : null);
                if (lw && Sky.Clan && typeof Sky.Clan.markLastWarSeen === 'function') {
                  Sky.Clan.markLastWarSeen(lw);
                }
              } catch (e) { /* ignore */ }
            }
          } else {
            const errText = String((r && r.error) || '');
            const storesFull = leftTotal > 0 || /склад|полн/i.test(errText);
            if (storesFull) {
              UI.toast('Склады заполнены — награда осталась в Казне войны. Освободи место на складах и забери её позже.', 'bad', '#i-x');
            } else {
              UI.toast('В Казне войны пока нечего забирать.', 'bad', '#i-x');
            }
          }
          if (UI.refresh) UI.refresh();
          renderSheet();
          return;
        }
        if (act === 'reinforce-request') {
          if (fortBusy) return;
          if (actEl.disabled || actEl.getAttribute('aria-disabled') === 'true') return;
          const C = Sky.Clan;
          if (!C || typeof C.requestReinforce !== 'function') {
            UI.toast('Кланы загружаются…', 'bad', '#i-shield');
            return;
          }
          sfx('click');
          fortBusy = true;
          renderSheet();
          let req;
          try { req = Promise.resolve(C.requestReinforce()); }
          catch (err) { req = Promise.reject(err); }
          req.then(function (res) {
            fortBusy = false;
            if (res && res.ok) {
              UI.toast('Запрос отправлен в чат клана', 'good', '#i-check');
              sfx('click');
            } else {
              const code = res && res.error;
              let text = code || 'Не удалось отправить запрос';
              try {
                if (code && typeof C.errorText === 'function') text = C.errorText(code);
              } catch (e) { /* ignore */ }
              UI.toast(text, 'bad', '#i-x');
            }
            renderSheet();
          }, function (err) {
            fortBusy = false;
            const code = err && err.error;
            let text = 'Не удалось отправить запрос';
            try {
              if (typeof C.errorText === 'function') text = C.errorText(code || 'offline');
              else if (code) text = code;
            } catch (e) { /* ignore */ }
            UI.toast(text, 'bad', '#i-x');
            renderSheet();
          });
          return;
        }
        if (act === 'boost') {
          if (actEl.getAttribute('data-poor') === '1') {
            UI.toast('Не хватает алмазов', 'bad', '#i-gem');
            return;
          }
          const r = Sky.State.finishNow(b.uid);
          if (!r || !r.ok) {
            // стройка могла закончиться сама в эту же секунду
            if (!b.upEnd) { renderSheet(); return; }
            UI.toast('Не хватает алмазов', 'bad', '#i-gem');
            return;
          }
          sfx('upgrade');
          UI.toast('Готово!', 'good', '#i-check');
          Sky.Bus.emit('fx:build', b);
          if (UI.refresh) UI.refresh();
          return;
        }
        if (act === 'gate') {
          const gate = Sky.State.citadelGate((b.level || 0) + 1);
          if (!gate || gate.ok || gate.enforced === false) {
            renderSheet();
            return;
          }
          /* Не хватает звёзд босса — ведём на карту похода к его острову.
             Если звёзды есть, а зданий мало — остаёмся и объясняем тостом. */
          if (gate.stars < gate.starsNeed && gate.bossId &&
              Sky.Scenes && typeof Sky.Scenes.go === 'function') {
            sfx('click');
            try { UI.closeSheet(true); } catch (e) { /* ignore */ }
            let res = null;
            try { res = Sky.Scenes.go('campaign', { level: gate.bossId }); }
            catch (e) { res = { ok: false }; }
            if (!(res && res.ok === false)) {
              UI.toast('Испытание Цитадели: победи босса острова на 3★', 'good', '#i-swords');
              return;
            }
          }
          sfx('error');
          UI.toast(gate.error || 'Испытание Цитадели не пройдено', 'bad', '#i-lock');
          return;
        }
        if (act === 'topup') {
          if (actEl.getAttribute('data-poor') === '1') {
            UI.toast('Не хватает алмазов', 'bad', '#i-gem');
            return;
          }
          const t = Sky.State.topUpForUpgrade(b.uid);
          if (!t || !t.ok) {
            UI.toast((t && t.error) || 'Не получилось', 'bad', '#i-x');
            return;
          }
          const r = Sky.State.upgrade(b.uid);
          if (!r || !r.ok) {
            // Ресурсы уже куплены — показываем причину (например, нет бригады).
            UI.toast((r && r.error) || 'Не получилось', 'bad', '#i-x');
            if (UI.refresh) UI.refresh();
            renderSheet();
            return;
          }
          sfx('upgrade');
          UI.toast('Улучшение начато · −' + fmt(t.gems) + ' алмазов', 'good', '#i-up');
          Sky.Bus.emit('fx:build', b);
          if (UI.refresh) UI.refresh();
          renderSheet();
          return;
        }
        if (act === 'upgrade') {
          if (actEl.getAttribute('data-poor') === '1') {
            const next = byLvl(b.type, (b.level || 0) + 1) || {};
            UI.toast('Не хватает ' + curNameGen(next.currency || 'gold'), 'bad', curIcon(next.currency || 'gold'));
            return;
          }
          const r = Sky.State.upgrade(b.uid);
          if (!r || !r.ok) {
            UI.toast((r && r.error) || 'Не получилось', 'bad', '#i-x');
          } else {
            sfx('build');
            Sky.Bus.emit('fx:build', b);
            if (UI.refresh) UI.refresh();
          }
        }
      });
    });

    sheetSig = sheetSigFor(b);
  }

  function tickSheet() {
    if (!sheetEl || sheetMode !== 'building' || !sheetB) return;
    const b = sheetB;
    const now = Date.now();
    if (sheetSig !== sheetSigFor(b)) {
      renderSheet();
      return;
    }
    const col = sheetEl.querySelector('[data-js-collect]');
    if (col) col.textContent = fmt(pendingOf(b));
    if (!b.upEnd) return;
    const left = Math.max(0, (b.upEnd - now) / 1000);
    const total = b.upTime || 1;
    const p = Math.max(0, Math.min(1, 1 - (b.upEnd - now) / total));
    const bar = sheetEl.querySelector('.js-bar i');
    const lbl = sheetEl.querySelector('.js-left');
    if (bar) bar.style.width = Math.round(p * 100) + '%';
    if (lbl) lbl.textContent = 'Готово через ' + timeStr(left);

    // цена ускорения пересчитывается каждую секунду
    const boost = (Sky.State.boostCost && Sky.State.boostCost(left)) || 1;
    const boostVal = sheetEl.querySelector('[data-js-boost]');
    if (boostVal) boostVal.textContent = fmt(boost);
    const boostBtn = sheetEl.querySelector('[data-act="boost"]');
    if (boostBtn) {
      const gems = (Sky.State.amount && Sky.State.amount('gems')) || 0;
      const poor = gems < boost;
      boostBtn.classList.toggle('poor', poor);
      boostBtn.setAttribute('data-poor', poor ? '1' : '0');
      boostBtn.setAttribute('aria-label', 'Ускорить за ' + boost + ' алмазов');
    }
  }

  function renderObstacleSheet() {
    if (!sheetEl || !sheetOb) return;
    const o = sheetOb;
    const now = Date.now();
    const secs = (Sky.State.obstacleSeconds && Sky.State.obstacleSeconds(o.kind)) || 6;
    const free = (Sky.State.freeBuilders && Sky.State.freeBuilders()) || 0;
    const removing = !!(o.end && o.end > now);
    const name = OBSTACLE_NAMES[o.kind] || 'Препятствие';

    let button;
    if (removing) {
      button = '<button type="button" class="btn" disabled>' + icon('clock') +
        '<span>Убирается…</span></button>';
    } else if (free <= 0) {
      button = '<button type="button" class="btn btn-green poor" data-act="remove" data-poor="1">' +
        icon('hammer') + '<span>Все бригады заняты</span></button>';
    } else {
      button = '<button type="button" class="btn btn-green" data-act="remove">' +
        icon('trash') + '<span>Убрать · ' + secs + 'с</span></button>';
    }

    sheetEl.innerHTML = [
      '<div class="sheet-head">',
      '  <div class="sheet-art"><canvas></canvas></div>',
      '  <div class="sheet-title-wrap">',
      '    <div class="sheet-title">' + esc(name) + '</div>',
      '    <div class="sheet-sub">Препятствие</div>',
      '  </div>',
      '  <button type="button" class="sky-close" data-close aria-label="Закрыть">' + icon('x') + '</button>',
      '</div>',
      '<div class="sheet-body">',
      '<div class="stat-row">',
      '  <div class="stat">Награда<b>+1 алмаз</b></div>',
      '  <div class="stat">Время<b>' + secs + 'с</b></div>',
      '</div>',
      '<div class="sheet-actions"><div class="sheet-main">' + button + '</div></div>',
      '</div>'
    ].join('');

    drawObstacle(sheetEl.querySelector('canvas'), o.kind);

    sheetEl.querySelector('[data-close]').addEventListener('click', function () {
      UI.closeSheet();
    });

    const btn = sheetEl.querySelector('[data-act="remove"]');
    if (btn) {
      btn.addEventListener('click', function () {
        if (btn.getAttribute('data-poor') === '1') {
          UI.toast('Все бригады заняты', 'bad', '#i-hammer');
          return;
        }
        const r = Sky.State.removeObstacle(o.uid);
        if (!r || !r.ok) {
          UI.toast((r && r.error) || 'Не получилось', 'bad', '#i-x');
          return;
        }
        sfx('click');
        UI.toast('Убираем…', 'good', '#i-clock');
        UI.closeSheet(true);
      });
    }
  }

  UI.obstacleSheet = function (obstacle, opts) {
    if (!obstacle) return;
    if (shopEl) UI.closeShop();
    if (armyEl) UI.closeArmy();
    sheetMode = 'obstacle';
    sheetOb = obstacle;
    sheetB = null;
    sheetOpts = opts || {};
    if (!sheetEl) {
      sheetEl = document.createElement('div');
      sheetEl.className = 'sheet panel sky-sheet';
      sheetEl.setAttribute('role', 'dialog');
      sheetEl.setAttribute('aria-label', 'Препятствие');
      sceneUI().appendChild(sheetEl);
    } else {
      sheetEl.setAttribute('aria-label', 'Препятствие');
    }
    renderObstacleSheet();
    syncPanelOpen();
  };

  UI.buildingSheet = function (b, opts) {
    if (!b) return;
    if (shopEl) UI.closeShop();
    if (armyEl) UI.closeArmy();
    sheetMode = 'building';
    sheetOb = null;
    sheetB = b;
    sheetOpts = opts || {};
    if (!sheetEl) {
      sheetEl = document.createElement('div');
      sheetEl.className = 'sheet panel sky-sheet';
      sheetEl.setAttribute('role', 'dialog');
      sheetEl.setAttribute('aria-label', 'Карточка здания');
      sceneUI().appendChild(sheetEl);
    } else {
      sheetEl.setAttribute('aria-label', 'Карточка здания');
    }
    if (isFortressType(b.type)) {
      try {
        if (Sky.Clan && typeof Sky.Clan.refreshIfStale === 'function') Sky.Clan.refreshIfStale(15000);
      } catch (e) { /* кланы необязательны */ }
    }
    renderSheet();
    syncPanelOpen();
  };

  UI.closeSheet = function (silent) {
    if (!sheetEl) return;
    if (sheetEl.parentNode) sheetEl.parentNode.removeChild(sheetEl);
    sheetEl = null;
    sheetB = null;
    sheetOb = null;
    sheetMode = 'building';
    sheetSig = '';
    syncPanelOpen();
    const cb = sheetOpts && sheetOpts.onClose;
    sheetOpts = {};
    if (!silent && typeof cb === 'function') {
      try { cb(); } catch (e) { console.error('[sheet] onClose', e); }
    }
  };

  /* ================================================================
     Настройки
     ================================================================ */

  function toggleRowHTML(key, label, ico) {
    const g = (Sky.State && Sky.State.game) || {};
    const on = !!(g.settings && g.settings[key]);
    return [
      '<div class="set-row">',
      '  <div class="set-ico">' + icon(ico) + '</div>',
      '  <div class="set-label">' + label + '</div>',
      '  <button type="button" class="sky-toggle' + (on ? ' on' : '') + '" data-set="' + key + '">' +
        icon(on ? 'check' : 'x') + '<span>' + (on ? 'Вкл' : 'Выкл') + '</span></button>',
      '</div>'
    ].join('');
  }

  const VOL_ROWS = [
    { key: 'sfxVolume', bus: 'sfx', flag: 'sound', label: 'Эффекты', ico: '#i-hammer', def: 0.55 },
    { key: 'musicVolume', bus: 'music', flag: 'music', label: 'Музыка', ico: '#i-star', def: 0.30 },
    { key: 'ambientVolume', bus: 'ambient', flag: null, label: 'Амбиент', ico: '#i-elixir', def: 0.15 }
  ];

  function volGet(row) {
    const st = (Sky.State && Sky.State.game && Sky.State.game.settings) || {};
    let v = Number(st[row.key]);
    if (!isFinite(v)) v = row.def;
    v = Math.max(0, Math.min(1, v));
    let on = v > 0.0001;
    if (row.flag && st[row.flag] === false) on = false;
    if (row.key === 'ambientVolume' && st.sound === false) on = false;
    return { v: v, on: on, pct: on ? Math.round(v * 100) : 0 };
  }

  function applyBusVolume(bus, v) {
    try {
      if (Sky.Audio && typeof Sky.Audio.setBusVolume === 'function') {
        Sky.Audio.setBusVolume(bus, Math.max(0, Math.min(1, Number(v) || 0)));
      }
    } catch (e) { /* audio is optional */ }
  }

  function applyAudioVolumes() {
    if (!Sky.State || !Sky.State.game) return;
    VOL_ROWS.forEach(function (row) {
      applyBusVolume(row.bus, volGet(row).pct / 100);
    });
  }

  function volumeRowHTML(row) {
    const s = volGet(row);
    return [
      '<div class="set-vol' + (s.pct <= 0 ? ' muted' : '') + '" data-vol-row="' + row.key + '">',
      '  <div class="set-vol-head">',
      '    <span class="set-vol-ico">' + icon(row.ico) + '</span>',
      '    <span class="set-vol-label">' + row.label + '</span>',
      '    <span class="set-vol-val" data-vol-val>' + s.pct + '%</span>',
      '    <button type="button" class="set-vol-mute" data-vol-mute aria-pressed="' + (s.pct > 0) + '">' +
          (s.pct > 0 ? 'Вкл' : 'Выкл') + '</button>',
      '  </div>',
      '  <input type="range" class="vol-range" min="0" max="100" step="1" value="' + s.pct + '"' +
        ' data-vol="' + row.key + '" aria-label="' + row.label + '" style="--v:' + s.pct + '%">',
      '</div>'
    ].join('');
  }

  function volPaint(row, rowEl) {
    if (!rowEl) return;
    const s = volGet(row);
    const input = rowEl.querySelector('[data-vol]');
    const val = rowEl.querySelector('[data-vol-val]');
    const mute = rowEl.querySelector('[data-vol-mute]');
    if (input) {
      input.value = String(s.pct);
      input.style.setProperty('--v', s.pct + '%');
    }
    if (val) val.textContent = s.pct + '%';
    rowEl.classList.toggle('muted', s.pct <= 0);
    if (mute) {
      mute.textContent = s.pct > 0 ? 'Вкл' : 'Выкл';
      mute.setAttribute('aria-pressed', s.pct > 0 ? 'true' : 'false');
    }
  }

  function volSet(row, pct, silent) {
    pct = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    const st = Sky.State.game.settings;
    st[row.key] = pct / 100;
    let reenabled = false;
    if (pct > 0) {
      if (row.flag && st[row.flag] === false) {
        st[row.flag] = true;
        reenabled = true;
        try {
          if (row.flag === 'music') Sky.Audio.setMusic(true);
          else Sky.Audio.setEnabled(true);
        } catch (e) { /* ignore */ }
      }
      if (row.key === 'ambientVolume' && st.sound === false) {
        st.sound = true;
        reenabled = true;
        try { Sky.Audio.setEnabled(true); } catch (e) { /* ignore */ }
      }
    }
    applyBusVolume(row.bus, pct / 100);
    if (reenabled) applyAudioVolumes();
    if (silent && Sky.State.scheduleSave) Sky.State.scheduleSave();
    else Sky.State.changed();
  }

  const QUALITY_OPTIONS = [
    { v: 'auto', label: 'Авто', hint: 'Подбирается по устройству и плавности кадров' },
    { v: 'low', label: 'Экономия батареи', hint: 'Проще графика, меньше эффектов, 30 кадров/с' },
    { v: 'high', label: 'Высокое', hint: 'Полные эффекты и чёткая картинка' }
  ];

  function qualityGet() {
    const st = (Sky.State && Sky.State.game && Sky.State.game.settings) || {};
    const q = st.quality;
    return (q === 'low' || q === 'high' || q === 'auto') ? q : 'auto';
  }

  function qualityHintOf(v) {
    const opt = QUALITY_OPTIONS.filter(function (o) { return o.v === v; })[0];
    return opt ? opt.hint : QUALITY_OPTIONS[0].hint;
  }

  function qualitySectionHTML() {
    const cur = qualityGet();
    return [
      '<div class="set-quality">',
      '<div class="set-section">' + icon('star') + '<span>Качество и эффекты</span></div>',
      '<div class="set-q-row" role="group" aria-label="Качество и эффекты">',
      QUALITY_OPTIONS.map(function (o) {
        const on = o.v === cur;
        return '<button type="button" class="set-q-btn' + (on ? ' active' : '') +
          '" data-quality="' + o.v + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
          esc(o.label) + '</button>';
      }).join(''),
      '</div>',
      '<div class="set-q-hint" data-quality-hint>' + esc(qualityHintOf(cur)) + '</div>',
      '</div>'
    ].join('');
  }

  function comingSoonHTML() {
    const meta = (Sky.Data && Sky.Data.meta) || {};
    const raw = meta.comingSoon;
    if (!raw || !raw.length) return '';
    const MAP = {
      'TH11+': 'Цитадель 11+',
      'Скаттершот': 'Каменная катапульта',
      'Орёл-артиллерия': 'Небесная артиллерия',
      'Мульти-башня лучников': 'Мульти-башня арбалетчиков',
      'Мульти-гир-башня': 'Мульти-шестерённая башня',
      'Рикошет-пушка': 'Рикошетный узел',
      'Супер-башня магов': 'Большая башня магов',
      'Герои TH11+': 'Герои Цитадели 11+'
    };
    const names = [];
    for (let i = 0; i < raw.length; i++) {
      const it = raw[i];
      let name = typeof it === 'string' ? it : (it && (it.name || it.title));
      if (!name) continue;
      name = String(name);
      names.push(MAP[name] || name);
    }
    if (!names.length) return '';
    const first = names.slice(0, 6);
    return [
      '<div class="set-section">' + icon('star') + '<span>Что дальше?</span></div>',
      '<div class="soon-list">',
      first.map(function (n) {
        return '<div class="soon-item"><span class="dot"></span><span>' + esc(n) + '</span></div>';
      }).join(''),
      names.length > 6 ? '<div class="soon-more">и другое</div>' : '',
      '</div>'
    ].join('');
  }

  UI.openHowTo = function () {
    if (!UI.modal) return;
    UI.modal({
      title: 'Как играть',
      icon: '#i-star',
      bodyHTML: [
        '<div class="how-list">',
        '<div class="how-row">' + icon('gold') + '<span>Собери золото с шахты</span></div>',
        '<div class="how-row">' + icon('hammer') + '<span>Построй и улучшай ' + esc(thName()) + '</span></div>',
        '<div class="how-row">' + icon('shield') + '<span>Тренируй войска в Тренировочном дворе</span></div>',
        '<div class="how-row">' + airshipIcon() + '<span>Строй дирижабли и защищай базу</span></div>',
        '<div class="how-row">' + icon('swords') + '<span>Выбери бой: Арена или Поход</span></div>',
        '<div class="how-row hero-how">' + icon('star') + '<span>Получай звёзды и кубки</span></div>',
        '</div>'
      ].join(''),
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }],
      dismissible: true
    });
  };

  UI.openSettings = function () {
    if (shopEl) UI.closeShop();
    if (sheetEl) UI.closeSheet();
    if (armyEl) UI.closeArmy();

    const body = [
      '<div class="set-vols">' + VOL_ROWS.map(volumeRowHTML).join('') + '</div>',
      qualitySectionHTML(),
      '<button type="button" class="btn btn-dark set-wide" data-act="how">' + icon('star') + '<span>Как играть</span></button>',
      comingSoonHTML()
    ].join('');

    const m = UI.modal({
      title: 'Настройки',
      icon: '#i-gear',
      bodyHTML: body,
      actions: [{ label: 'Готово', kind: 'primary', icon: '#i-check' }]
    });
    m.classList.add('settings-modal');

    m.querySelectorAll('.set-vol').forEach(function (rowEl) {
      const key = rowEl.getAttribute('data-vol-row');
      const row = VOL_ROWS.filter(function (r) { return r.key === key; })[0];
      if (!row) return;
      const input = rowEl.querySelector('[data-vol]');
      const mute = rowEl.querySelector('[data-vol-mute]');
      let last = volGet(row).pct || Math.round(row.def * 100);

      if (input) {
        input.addEventListener('input', function () {
          const pct = Number(input.value) || 0;
          if (pct > 0) last = pct;
          volSet(row, pct, true);
          volPaint(row, rowEl);
        });
        input.addEventListener('change', function () {
          volSet(row, Number(input.value) || 0);
          volPaint(row, rowEl);
          sfx('click');
        });
      }

      if (mute) {
        mute.addEventListener('click', function () {
          const cur = volGet(row).pct;
          if (cur > 0) {
            last = cur;
            volSet(row, 0);
          } else {
            volSet(row, last || Math.round(row.def * 100));
          }
          volPaint(row, rowEl);
          sfx('click');
        });
      }
    });

    m.querySelectorAll('[data-quality]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const raw = btn.getAttribute('data-quality');
        const val = (raw === 'low' || raw === 'high' || raw === 'auto') ? raw : 'auto';
        if (Sky.State && typeof Sky.State.setSetting === 'function') {
          Sky.State.setSetting('quality', val);
        } else if (Sky.State && Sky.State.game) {
          Sky.State.game.settings.quality = val;
        }
        m.querySelectorAll('[data-quality]').forEach(function (b) {
          const on = b.getAttribute('data-quality') === val;
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        const hint = m.querySelector('[data-quality-hint]');
        if (hint) hint.textContent = qualityHintOf(val);
        sfx('click');
      });
    });

    m.querySelectorAll('[data-set]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const key = btn.getAttribute('data-set');
        const cur = !!(Sky.State.game.settings[key]);
        const val = !cur;
        Sky.State.setSetting(key, val);
        btn.classList.toggle('on', val);
        btn.innerHTML = icon(val ? 'check' : 'x') + '<span>' + (val ? 'Вкл' : 'Выкл') + '</span>';
        sfx(val ? 'click' : 'click');
        try {
          if (Sky.Audio) {
            if (key === 'sound' && Sky.Audio.setEnabled) Sky.Audio.setEnabled(val);
            if (key === 'music' && Sky.Audio.setMusic) Sky.Audio.setMusic(val);
          }
        } catch (e) { /* ignore */ }
      });
    });

    const how = m.querySelector('[data-act="how"]');
    if (how) how.addEventListener('click', function () {
      UI.openHowTo();
    });
  };

  /* ================================================================
     Клавиатура, подписки
     ================================================================ */
  function closeTop() {
    if (modalBG) { UI.closeModal(); return true; }
    if (sheetEl) { UI.closeSheet(); return true; }
    if (shopEl) { UI.closeShop(); return true; }
    if (armyEl) { UI.closeArmy(); return true; }
    if (UI._profileIsOpen && UI._profileIsOpen()) { UI.closeProfile(); return true; }
    return false;
  }

  let panelsInited = false;
  let fortressClanBound = false;

  function bindFortressClanBus() {
    if (fortressClanBound) return;
    if (!Sky.Bus || typeof Sky.Bus.on !== 'function') return;
    fortressClanBound = true;
    Sky.Bus.on('clan:changed', function () {
      if (sheetEl && sheetMode === 'building' && sheetB && isFortressType(sheetB.type)) {
        renderSheet();
      }
    });
  }
  bindFortressClanBus();

  UI._initPanels = function () {
    if (panelsInited) return;
    panelsInited = true;
    bindFortressClanBus();

    if (window && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', updateShopScrollHint);
      window.addEventListener('orientationchange', function () {
        updateShopScrollHint();
        setTimeout(updateShopScrollHint, 200);
      });
    }

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' || ev.key === 'Esc') {
        if (closeTop()) ev.preventDefault();
      }
    });

    // клик по фону вокруг карточки здания не мешает канвасу — панель закрыта = её нет

    if (!Sky.Bus) return;

    Sky.Bus.on('scene:changed', function () {
      // применяем сохранённые громкости после загрузки сцены/сейва
      applyAudioVolumes();
      // панель армии могла остаться detached после очистки #scene-ui
      if (armyEl && !document.body.contains(armyEl)) {
        clearInterval(armyTimer);
        armyTimer = null;
        armyEl = null;
        armyHadDock = false;
      }
      syncPanelOpen();
    });

    Sky.Bus.on('game:changed', function () {
      if (sheetEl) {
        if (sheetMode === 'obstacle') renderObstacleSheet();
        else renderSheet();
      }
      if (armyEl) renderArmy();
    });

    Sky.Bus.on('tick', function () {
      if (sheetEl && sheetMode === 'building') tickSheet();
      if (armyEl) { updateQueueTimers(); updateArmyCapacity(); }
    });

    Sky.Bus.on('obstacle:done', function (e) {
      const n = (e && e.gems) || 1;
      UI.toast('+' + n + ' алмаз' + (n === 1 ? '' : (n < 5 ? 'а' : 'ов')), 'gem', '#i-gem');
    });

    Sky.Bus.on('game:reset', function () {
      UI.closeModal();
      UI.closeSheet(true);
      UI.closeShop();
      UI.closeArmy();
      applyAudioVolumes();
    });

    applyAudioVolumes();
  };

  UI._closeAll = function () {
    UI.closeModal();
    UI.closeSheet(true);
    UI.closeShop();
    UI.closeArmy();
    if (UI.closeProfile) UI.closeProfile(true);
  };
})();

