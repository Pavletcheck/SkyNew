/* SkyNew вЂ” РїР°РЅРµР»Рё: РјР°РіР°Р·РёРЅ, Р°СЂРјРёСЏ, РєР°СЂС‚РѕС‡РєР° Р·РґР°РЅРёСЏ, РЅР°СЃС‚СЂРѕР№РєРё, РјРѕРґР°Р»РєРё, РґРѕРє */
(function () {
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;
  const C = Sky.Config || {};

  /* ================================================================
     РЈС‚РёР»РёС‚С‹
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
    if (sec < 60) return sec + 'СЃ';
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (d > 0) return d + 'Рґ' + (h > 0 ? ' ' + h + 'С‡' : '');
    if (h > 0) return h + 'С‡' + (m > 0 ? ' ' + m + 'Рј' : '');
    return m + 'Рј' + (s > 0 ? ' ' + s + 'СЃ' : '');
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
    const map = { gold: 'Р·РѕР»РѕС‚Рѕ', elixir: 'СЌС„РёСЂ', dark: 'РјСЂР°Рє', gems: 'Р°Р»РјР°Р·С‹' };
    if (map[cur]) return map[cur];
    return (Sky.State && Sky.State.currencyName) ? Sky.State.currencyName(cur) : 'СЂРµСЃСѓСЂСЃС‹';
  }
  function curNameGen(cur) {
    const map = { gold: 'Р·РѕР»РѕС‚Р°', elixir: 'СЌС„РёСЂР°', dark: 'РјСЂР°РєР°', gems: 'Р°Р»РјР°Р·РѕРІ' };
    return map[cur] || 'СЂРµСЃСѓСЂСЃРѕРІ';
  }
  function defOf(type) {
    return (Sky.Data && Sky.Data.buildings && Sky.Data.buildings[type]) || null;
  }
  function buildingName(type, d) {
    // В«РњР°СЃС‚РµСЂСЃРєР°СЏ РІРѕР№СЃРєВ» вЂ” СЃРІРѕС‘ РЅР°Р·РІР°РЅРёРµ РІРјРµСЃС‚Рѕ CoC-Р»Р°Р±РѕСЂР°С‚РѕСЂРёРё.
    if (type === 'laboratory') return 'РњР°СЃС‚РµСЂСЃРєР°СЏ РІРѕР№СЃРє';
    return (d && d.name) || type;
  }
  function thName() {
    const d = defOf('townhall');
    return (d && d.name) || 'Р Р°С‚СѓС€Р°';
  }
  function thWhere() {
    const n = thName();
    if (n === 'Р¦РёС‚Р°РґРµР»СЊ') return 'Р¦РёС‚Р°РґРµР»Рё';
    if (/[Р°СЏ]$/i.test(n)) return n.slice(0, -1) + 'Рµ';
    if (/[Р±РІРіРґР¶Р·РєР»РјРЅРїСЂСЃС‚С„С…С†С‡С€С‰]$/i.test(n)) return n + 'Рµ';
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
  }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* Р±РµР· Р·РІСѓРєР° */ }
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
     РЎС‚РёР»Рё
     ================================================================ */
  UI._style('panels', [
    /* --- РѕР±С‰Р°СЏ РєСЂСѓРіР»Р°СЏ РєРЅРѕРїРєР° Р·Р°РєСЂС‹С‚РёСЏ --- */
    '.sky-close{flex:none;width:56px;height:56px;min-width:56px;padding:0;border-radius:50%;',
    '  border:3px solid var(--line,#0f1729);background:linear-gradient(180deg,#ff9a88,#d8442f);',
    '  color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;',
    '  box-shadow:0 4px 0 rgba(0,0,0,.32);}',
    '.sky-close:active{transform:translateY(3px);box-shadow:0 1px 0 rgba(0,0,0,.32);}',
    '.sky-close svg{width:26px;height:26px;}',
    '.sky-modal-x{position:sticky;top:0;margin-left:auto;margin-bottom:-56px;z-index:4;}',
    '.modal{position:relative;}',
    '.modal-title{padding:0 46px;}',
    '.modal-actions{flex-wrap:wrap;}',
    '.modal-actions .btn{flex:1 1 128px;}',
    '.modal-body{line-height:1.35;}',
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

    /* --- РјР°РіР°Р·РёРЅ --- */
    '.shop{z-index:34;padding:10px;}',
    '@media (max-width:520px){.shop{top:calc(158px + var(--safe-t));}}',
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
    '  .shop::after{content:"Р›РёСЃС‚Р°Р№ в–ј";position:absolute;left:0;right:0;bottom:0;height:36px;',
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
    '.card-cost.gems{color:#b8f7c4;}',
    '.card.locked{filter:none;}',
    '.card.locked .card-cost{opacity:.7;}',
    '@media (max-width:430px){',
    '  .shop-title{font-size:21px;}',
    '  .shop-head .sky-close{width:52px;height:52px;min-width:52px;}',
    '  .shop-head .sky-close svg{width:24px;height:24px;}',
    '  .sky-tabs .tab{min-height:58px;font-size:14px;}',
    '  .sky-tabs .tab svg{width:23px;height:23px;}',
    '}',

    /* --- Р°СЂРјРёСЏ --- */
    '.sky-army{position:absolute;left:0;right:0;bottom:0;top:calc(64px + var(--safe-t));',
    '  z-index:35;display:flex;flex-direction:column;padding:10px 10px calc(8px + var(--safe-b));',
    '  border-radius:24px 24px 0 0;}',
    '@media (max-width:520px){.sky-army{top:calc(158px + var(--safe-t));}}',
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
    '.q-row{display:flex;gap:6px;align-items:center;}',
    '.q-art{width:44px;height:44px;flex:none;}',
    '.q-art canvas{width:100%;height:100%;display:block;}',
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
    '.unit-card.locked-barracks .uc-art canvas{filter:grayscale(.85) brightness(.72);}',
    '.unit-card.locked-barracks .uc-cost{opacity:.55;}',
    '.unit-card.locked-barracks .uc-btns .btn{filter:grayscale(.8) brightness(.85);opacity:.7;}',
    '.uc-lock{position:absolute;inset:0;z-index:2;display:flex;flex-direction:column;align-items:center;',
    '  justify-content:center;gap:2px;padding:2px;border-radius:10px;background:rgba(12,18,32,.5);',
    '  color:#fff;font-size:12px;font-weight:800;text-align:center;line-height:1.1;}',
    '.uc-lock svg{width:26px;height:26px;filter:brightness(1.45) drop-shadow(0 2px 2px rgba(0,0,0,.45));}',
    '.uc-lock b{font-size:13px;}',
    '.uc-count{position:absolute;right:0;top:0;background:rgba(0,0,0,.62);border-radius:999px;',
    '  font-size:12px;padding:1px 8px;color:#b8f7c4;}',
    '.uc-name{font-size:15px;line-height:1.1;text-align:center;}',
    '.uc-lvl{font-size:14px;color:#c3cee4;}',
    '.uc-lvl .uc-next{color:#b8f7c4;font-weight:800;}',
    '.uc-cost{display:flex;align-items:center;gap:3px;font-size:14px;color:var(--elixir-light,#9FE6FF);line-height:1;}',
    '.uc-cost.gold{color:#ffe9a8;} .uc-cost.dark{color:#cbb6ff;} .uc-cost.gems{color:#b8f7c4;}',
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
    '.heroes-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:10px;margin:8px 0 2px;}',
    '.heroes-grid .unit-card{margin:0;}',
    '.heroes-grid .hero-card .uc-art{height:92px;}',
    '.hero-card .uc-btns .btn{font-size:16px;white-space:normal;line-height:1.05;padding:0 4px;}',
    '.heroes-note{display:flex;align-items:center;gap:8px;background:rgba(0,0,0,.2);border-radius:14px;',
    '  padding:8px 10px;margin:0 0 4px;font-size:14px;line-height:1.25;color:#c9d6ee;text-align:left;}',
    '.heroes-note svg{width:24px;height:24px;flex:none;}',
    '.heroes-note b{color:#fff;}',
    '.uc-hero-note{display:flex;align-items:center;justify-content:center;gap:4px;',
    '  font-size:11.5px;line-height:1.1;color:#ffcf9a;text-align:center;}',
    '.uc-hero-note svg{width:14px;height:14px;flex:none;}',
    '.uc-ability{font-size:11px;line-height:1.15;color:#ffe28a;text-align:center;margin-top:2px;}',
    '@media (max-width:370px){.heroes-grid{gap:6px;}.heroes-grid .hero-card .uc-art{height:78px;}}',

    /* --- С€Р°Р±Р»РѕРЅС‹ Р°СЂРјРёРё --- */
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
    '.preset-chip canvas{width:28px;height:28px;display:block;}',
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

    /* --- РєР°СЂС‚РѕС‡РєР° Р·РґР°РЅРёСЏ --- */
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
    '.btn-cost.gems{color:#b8f7c4;}',
    '.btn-cost svg{width:20px;height:20px;}',
    '.citadel-gate{display:flex;flex-direction:column;gap:5px;margin-top:9px;padding:8px 10px;',
    '  border-radius:16px;background:rgba(0,0,0,.24);border:3px solid rgba(255,207,87,.55);}',
    '.citadel-gate.done{border-color:rgba(84,201,107,.75);background:rgba(84,201,107,.12);}',
    '.cg-title{display:flex;align-items:center;gap:6px;font-size:16px;font-weight:900;color:#ffe28a;}',
    '.citadel-gate.done .cg-title{color:#b8f7c4;}',
    '.cg-title svg{width:24px;height:24px;flex:none;}',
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
    '.sky-sheet .sheet-actions{margin-top:10px;align-items:flex-start;}',
    '.sky-sheet .sheet-actions .btn-icon{height:56px;min-height:56px;align-self:flex-start;}',
    '@media (max-width:380px){',
    '  .sky-sheet .sheet-title{font-size:18px;}',
    '  .sheet-main .btn{font-size:15px;gap:4px;padding:0 4px;}',
    '  .sheet-main .btn svg{width:20px;height:20px;}',
    '  .sheet-main .btn-cost{font-size:14px;}',
    '  .sheet-main .sheet-timer{font-size:14px;}',
    '}',

    /* --- РЅР°СЃС‚СЂРѕР№РєРё --- */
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
    '.set-wide{width:100%;margin-top:8px;}',
    '.set-meta{text-align:center;color:var(--dim);font-size:14px;margin-top:12px;}',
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

    /* --- РґРѕРє --- */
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
    '.set-sep{height:2px;background:rgba(255,255,255,.1);border-radius:2px;margin:14px 0 2px;}',
    '.set-reset{background:rgba(229,83,61,.16);color:#ffb3a8;border-color:rgba(0,0,0,.5);box-shadow:none;}',
    '.how-row.hero-how{background:rgba(255,207,87,.12);}'
  ].join('\n'));

  /* ================================================================
     РњРѕРґР°Р»РєРё
     ================================================================ */
  let modalBG = null;
  let modalPanel = null;

  function modalRoot() {
    let r = document.getElementById('modal-root');
    if (!r) {
      r = document.createElement('div');
      r.id = 'modal-root';
      document.body.appendChild(r);
    }
    return r;
  }

  const KIND_CLASS = { primary: 'btn-primary', green: 'btn-green', red: 'btn-red', dark: 'btn-dark', plain: '' };

  UI.modal = function (opts) {
    opts = opts || {};
    const root = modalRoot();
    UI.closeModal();

    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    const panel = document.createElement('div');
    panel.className = 'modal panel';

    let actions = Array.isArray(opts.actions) ? opts.actions.slice() : [];
    if (!actions.length) actions = [{ label: 'РџРѕРЅСЏС‚РЅРѕ', kind: 'primary' }];

    panel.innerHTML = [
      '<button type="button" class="sky-close sky-modal-x" data-close aria-label="Р—Р°РєСЂС‹С‚СЊ">' + icon('x') + '</button>',
      opts.icon ? '<div class="modal-icon">' + icon(opts.icon) + '</div>' : '',
      opts.title ? '<div class="modal-title">' + esc(opts.title) + '</div>' : '',
      opts.text ? '<div class="modal-text">' + esc(opts.text) + '</div>' : '',
      opts.bodyHTML ? '<div class="modal-body">' + opts.bodyHTML + '</div>' : '',
      '<div class="modal-actions"></div>'
    ].join('');

    const row = panel.querySelector('.modal-actions');
    actions.forEach(function (act) {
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
    syncPanelOpen();
    return panel;
  };

  UI.closeModal = function () {
    if (modalBG && modalBG.parentNode) modalBG.parentNode.removeChild(modalBG);
    modalBG = null;
    modalPanel = null;
    syncPanelOpen();
  };

  UI.confirm = function (o) {
    o = o || {};
    UI.modal({
      title: o.title || 'РўРѕС‡РЅРѕ?',
      icon: o.icon || '#i-check',
      text: o.text || '',
      dismissible: o.dismissible !== false,
      actions: [
        {
          label: o.noLabel || 'РћС‚РјРµРЅР°',
          kind: 'dark',
          onClick: function () { if (typeof o.onNo === 'function') o.onNo(); }
        },
        {
          label: o.yesLabel || 'Р”Р°',
          kind: o.kind || 'primary',
          onClick: function () { if (typeof o.onYes === 'function') o.onYes(); }
        }
      ]
    });
  };

  /* ================================================================
     Р РёСЃРѕРІР°Р»РєРё-РїСЂРµРІСЊСЋ (СЃ Р·Р°РїР°СЃРЅС‹Рј РІР°СЂРёР°РЅС‚РѕРј, РµСЃР»Рё Sky.Art РЅРµ РіРѕС‚РѕРІ)
     ================================================================ */
  function prep(canvas, w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    const ctx = canvas.getContext('2d');
    // Р°СЂС‚ СЂРёСЃСѓРµС‚ РІ РєРѕРѕСЂРґРёРЅР°С‚Р°С… СЃР°РјРѕРіРѕ РєР°РЅРІР°СЃР° (canvas.width / canvas.height)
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
    // Р·РµРјР»СЏ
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

    // Р»РµРІР°СЏ РіСЂР°РЅСЊ
    ctx.beginPath();
    ctx.moveTo(baseL.x, baseL.y);
    ctx.lineTo(baseB.x, baseB.y);
    ctx.lineTo(bottom.x, bottom.y);
    ctx.lineTo(left.x, left.y);
    ctx.closePath();
    ctx.fillStyle = tint(col, -46);
    ctx.fill();
    ctx.stroke();

    // РїСЂР°РІР°СЏ РіСЂР°РЅСЊ
    ctx.beginPath();
    ctx.moveTo(baseR.x, baseR.y);
    ctx.lineTo(baseB.x, baseB.y);
    ctx.lineTo(bottom.x, bottom.y);
    ctx.lineTo(right.x, right.y);
    ctx.closePath();
    ctx.fillStyle = tint(col, -22);
    ctx.fill();
    ctx.stroke();

    // РІРµСЂС…
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(right.x, right.y);
    ctx.lineTo(bottom.x, bottom.y);
    ctx.lineTo(left.x, left.y);
    ctx.closePath();
    ctx.fillStyle = tint(col, 30);
    ctx.fill();
    ctx.stroke();

    // РґРІРµСЂСЊ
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

    // С‚РµР»Рѕ
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.55, r * 0.85, r * 1.15, 0, 0, Math.PI * 2);
    ctx.fillStyle = tint(col, -20);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(0,0,0,.4)';
    ctx.stroke();

    // РіРѕР»РѕРІР°
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.65, r * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd9a8';
    ctx.fill();
    ctx.stroke();

    // С€Р»РµРј
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.72, r * 0.78, Math.PI * 1.02, Math.PI * 1.98);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    ctx.stroke();

    // РіР»Р°Р·Р°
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
      } catch (e) { /* СЂРёСЃСѓРµРј Р·Р°РїР°СЃРЅРѕР№ РІР°СЂРёР°РЅС‚ */ }
      prep(canvas, w, h);
    }

    if (Sky.Art && typeof Sky.Art.buildingThumb === 'function') {
      try {
        Sky.Art.buildingThumb(canvas, type, level || 1);
        if (hasInk(canvas)) return;
      } catch (e) { /* СЂРёСЃСѓРµРј Р·Р°РїР°СЃРЅРѕР№ РІР°СЂРёР°РЅС‚ */ }
      prep(canvas, w, h);
    }
    const ctx = canvas.getContext('2d');
    fallbackBuilding(ctx, canvas.width, canvas.height, defOf(type));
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
      } catch (e) { /* Р·Р°РїР°СЃРЅРѕР№ РІР°СЂРёР°РЅС‚ */ }
      prep(canvas, w, h);
    }
    const ctx = canvas.getContext('2d');
    fallbackUnit(ctx, canvas.width, canvas.height, unitOf(id));
  }

  // 3D-СЃРїСЂР°Р№С‚С‹ РіСЂСѓР·СЏС‚СЃСЏ Р»РµРЅРёРІРѕ: РєРѕРіРґР° РєР°РґСЂ РїРѕСЏРІРёР»СЃСЏ, РїРµСЂРµСЂРёСЃРѕРІС‹РІР°РµРј РѕС‚РєСЂС‹С‚С‹Рµ
  // РїСЂРµРІСЊСЋ, РёРЅР°С‡Рµ РјР°РіР°Р·РёРЅ/Р°СЂРјРёСЏ/РєР°СЂС‚РѕС‡РєР° РѕСЃС‚Р°СЋС‚СЃСЏ СЃ РїСѓСЃС‚С‹РјРё РєСЂСѓР¶РєР°РјРё РґРѕ РїРµСЂРµРѕС‚РєСЂС‹С‚РёСЏ.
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
        drawUnit(card.querySelector('canvas'), card.getAttribute('data-unit'));
      });
      document.querySelectorAll('.unit-card[data-hero]').forEach(function (card) {
        drawUnit(card.querySelector('canvas'), card.getAttribute('data-hero'));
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
    bush: 'РљСѓСЃС‚',
    rock: 'РљР°РјРµРЅСЊ',
    stump: 'РџРµРЅСЊ',
    mushroom: 'Р“СЂРёР±С‹',
    flower: 'Р¦РІРµС‚С‹'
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
      // РєСѓСЃС‚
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
     Р”РѕРє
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
     РњР°РіР°Р·РёРЅ
     ================================================================ */
  const SHOP_CATS = [
    { id: 'defense', label: 'РћР±РѕСЂРѕРЅР°', icon: '#i-shield', match: ['defense'] },
    { id: 'resource', label: 'Р РµСЃСѓСЂСЃС‹', icon: '#i-gold', match: ['resource', 'storage'] },
    { id: 'army', label: 'РђСЂРјРёСЏ', icon: '#i-people', match: ['army'] },
    { id: 'trap', label: 'Р›РѕРІСѓС€РєРё', icon: '#i-bomb', match: ['trap'] },
    { id: 'other', label: 'РџСЂРѕС‡РµРµ', icon: '#i-gear', match: ['other', 'wall'] }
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
      if (!d || d.hidden || type === 'townhall' || type === 'builder_hut') return;
      const c = d.category || 'other';
      // РЅРµРёР·РІРµСЃС‚РЅСѓСЋ РєР°С‚РµРіРѕСЂРёСЋ РїРѕРєР°Р·С‹РІР°РµРј РІ В«РџСЂРѕС‡РµРµВ»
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

  function shopCardHTML(type) {
    const d = defOf(type) || {};
    const ld = (Sky.State.levelDef && Sky.State.levelDef(type, 1)) || {};
    const cost = ld.cost || 0;
    const cur = ld.currency || d.currency || 'gold';
    const unlockTH = d.unlockTH || 1;
    const locked = unlockTH > thLevel();
    const isTrap = d.category === 'trap';
    // РЈ Р»РѕРІСѓС€РµРє РѕРґРёРЅ РѕР±С‰РёР№ РїСѓР» РЅР° РІСЃСЋ Р±Р°Р·Сѓ вЂ” СЃС‡С‘С‚С‡РёРє РѕР±С‰РёР№, РЅРµ РїРѕ С‚РёРїСѓ.
    const limit = isTrap ? trapLimit() : limitOf(type);
    const have = isTrap ? trapCount() : countOf(type);
    const maxed = limit > 0 && have >= limit;
    const myLvl = ownedLevel(type);
    const cls = 'card' + (locked ? ' locked' : '') + (maxed ? ' maxed' : '');

    let status = '';
    if (locked) {
      status = '<div class="status-badge">' + icon('lock') + '<span>' + esc(thName()) + ' ' + unlockTH + '</span></div>';
    } else if (maxed) {
      status = '<div class="status-badge maxed"><span>Р’СЃРµ РїРѕСЃС‚СЂРѕРµРЅС‹</span></div>';
    }

    return [
      '<div class="' + cls + '" data-type="' + esc(type) + '" role="button" tabindex="0">',
      '  <div class="card-name">' + esc(buildingName(type, d)) + '</div>',
      '  <div class="card-art"><canvas></canvas>' +
        (limit > 0 ? '<span class="cnt-badge">' + have + '/' + limit + '</span>' : '') +
        (myLvl > 0 ? '<span class="lvl-badge" title="РўРІРѕР№ РјР°РєСЃРёРјР°Р»СЊРЅС‹Р№ СѓСЂРѕРІРµРЅСЊ">РЈСЂ. ' + myLvl + '</span>' : '') +
        status +
        '</div>',
      maxed ? '' : '<div class="card-cost ' + curClass(cur) + '">' + icon(curIcon(cur)) + '<span>' + fmt(cost) + '</span></div>',
      '</div>'
    ].join('');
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
      grid.innerHTML = '<div class="sky-empty">' + icon('lock') + '<div>РџРѕРєР° РїСѓСЃС‚Рѕ</div></div>';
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
      const maxed = limit > 0 && (isTrap ? trapCount() : countOf(type)) >= limit;
      card.addEventListener('click', function () {
        if (unlockTH > thLevel()) {
          UI.toast('РќСѓР¶РЅР° ' + thName() + ' ' + unlockTH, 'bad', '#i-lock');
          return;
        }
        if (maxed) {
          UI.toast('Р’СЃРµ РїРѕСЃС‚СЂРѕРµРЅС‹', 'bad', '#i-lock');
          return;
        }
        sfx('click');
        if (typeof shopOpts.onPick === 'function') {
          try { shopOpts.onPick(type); } catch (e) { console.error('[shop]', e); }
        }
        UI.closeShop();
      });
    });
  }

  UI.openShop = function (opts) {
    shopOpts = opts || {};
    if (UI.closeProfile) { try { UI.closeProfile(true); } catch (e) { /* ignore */ } }
    if (sheetEl) UI.closeSheet();
    if (armyEl) UI.closeArmy();
    if (!shopEl) {
      shopEl = document.createElement('div');
      shopEl.className = 'shop panel';
      shopEl.innerHTML = [
        '<div class="shop-head">',
        '  <div class="shop-title">РњР°РіР°Р·РёРЅ</div>',
        '  <button type="button" class="sky-close" data-close aria-label="Р—Р°РєСЂС‹С‚СЊ">' + icon('x') + '</button>',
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
     РђСЂРјРёСЏ
     ================================================================ */
  let armyEl = null;
  let armyTimer = null;
  let armyDockWasHidden = false;
  let armyHadDock = false;

  function armyUnits() {
    const all = (Sky.Data && Sky.Data.units) || {};
    const th = thLevel();
    const out = [];
    Object.keys(all).forEach(function (id) {
      const u = all[id];
      if (!u || u.kind !== 'troop') return;
      if ((u.unlockTH || 1) > th) return;
      out.push(u);
    });
    out.sort(function (a, b) {
      const ua = a.unlockTH || 1;
      const ub = b.unlockTH || 1;
      if (ua !== ub) return ua - ub;
      const ha = a.housing || 1;
      const hb = b.housing || 1;
      if (ha !== hb) return ha - hb;
      const sa = (Sky.State.unitStats && Sky.State.unitStats(a.id)) || {};
      const sb = (Sky.State.unitStats && Sky.State.unitStats(b.id)) || {};
      if ((sa.cost || 0) !== (sb.cost || 0)) return (sa.cost || 0) - (sb.cost || 0);
      return String(a.name || a.id).localeCompare(String(b.name || b.id), 'ru');
    });
    return out;
  }

  function barracksNeed(u) {
    if (!u) return 1;
    return u.unlockBarracks != null ? u.unlockBarracks : (u.unlockTH || 1);
  }

  function troopCardHTML(u) {
    const stats = (Sky.State.unitStats && Sky.State.unitStats(u.id)) || u.levels[0] || {};
    const cur = stats.currency || 'elixir';
    const have = (Sky.State.game.army && Sky.State.game.army[u.id]) || 0;
    const lvl = (Sky.State.unitLevel && Sky.State.unitLevel(u.id)) || 1;
    const maxResearch = (Sky.State.maxResearchLevel && Sky.State.maxResearchLevel(u.id)) || lvl;
    const nextDef = lvl < maxResearch && Sky.State.nextResearchDef ? Sky.State.nextResearchDef(u.id) : null;
    const nextLvl = nextDef ? nextDef.lvl : 0;
    const need = barracksNeed(u);
    const bLvl = (Sky.State.barracksLevel && Sky.State.barracksLevel()) || 0;
    const locked = bLvl < need;
    return [
      '<div class="unit-card' + (locked ? ' locked-barracks' : '') + '" data-unit="' + esc(u.id) + '">',
      '  <div class="uc-art"><canvas></canvas>' +
        (have > 0 ? '<span class="uc-count">Г—' + have + '</span>' : '') +
        (locked ? '<div class="uc-lock">' + icon('lock') + '<b>РљР°Р·Р°СЂРјР° ' + need + '</b></div>' : '') +
        '</div>',
      '  <div class="uc-name">' + esc(u.name || u.id) + '</div>',
      '  <div class="uc-lvl">РЈСЂ. ' + lvl + (nextLvl ? ' <span class="uc-next">в†’ ' + nextLvl + '</span>' : '') + '</div>',
      '  <div class="uc-cost ' + curClass(cur) + '">' + icon(curIcon(cur)) + '<span>' + fmt(stats.cost || 0) + '</span></div>',
      '  <div class="uc-btns">',
      '    <button type="button" class="btn btn-green uc-add"' + (locked ? ' disabled' : '') + '>+1</button>',
      '    <button type="button" class="btn uc-x5"' + (locked ? ' disabled' : '') + '>Г—5</button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function heroAltarLvl() {
    try {
      return (Sky.State && Sky.State.heroAltarLevel && Sky.State.heroAltarLevel()) || 0;
    } catch (e) {
      return 0;
    }
  }

  function heroCardHTML(u, opts) {
    opts = opts || {};
    const lvl = (Sky.State.heroLevel && Sky.State.heroLevel(u.id)) || 0;
    const next = (u.levels && u.levels[lvl]) || null;
    const altar = opts.altar != null ? opts.altar : heroAltarLvl();
    const th = opts.th != null ? opts.th : thLevel();
    const thNeed = Math.max((u.unlockTH || 1), next ? (next.th || 1) : 0);
    const altarLocked = altar <= 0;
    const thLocked = thNeed > th;
    const restLeft = (Sky.State.heroRestLeft && Sky.State.heroRestLeft(u.id)) || 0;
    let label = 'РњР°РєСЃРёРјСѓРј';
    let costHTML = '';
    let note = '';
    let cls = 'btn btn-primary uc-add';
    let dis = '';
    if (!next) {
      dis = ' disabled';
    } else {
      costHTML = '<div class="uc-cost dark">' + icon('#i-dark') + '<span>' + fmt(next.cost || 0) + '</span></div>';
      if (altarLocked) {
        label = 'РќСѓР¶РµРЅ Р—Р°Р»';
        dis = ' disabled';
        cls += ' poor';
        note = 'РџРѕСЃС‚СЂРѕР№ Р—Р°Р» РіРµСЂРѕРµРІ';
      } else if (thLocked) {
        label = 'РќСѓР¶РЅР° ' + thName() + ' ' + thNeed;
        dis = ' disabled';
        cls += ' poor';
      } else {
        label = lvl > 0 ? 'РЈР»СѓС‡С€РёС‚СЊ' : 'РќР°РЅСЏС‚СЊ';
        const afford = !!(Sky.State.canAfford && Sky.State.canAfford(next.cost || 0, next.currency || 'dark'));
        if (!afford) cls += ' poor';
      }
    }
    const restHTML = restLeft > 0
      ? '<div class="uc-hero-note uc-rest" data-rest="' + esc(u.id) + '">' + icon('clock') +
        '<span>' + esc(restLabel(restLeft)) + '</span></div>'
      : '';
    const abHTML = u.ability
      ? '<div class="uc-ability" title="' + esc(u.ability.desc || '') + '">вљЎ ' +
        esc(u.ability.name || 'РЎРїРѕСЃРѕР±РЅРѕСЃС‚СЊ') + '</div>'
      : '';
    return [
      '<div class="unit-card hero-card' + (lvl > 0 ? ' owned' : '') + (restLeft > 0 ? ' resting' : '') + '" data-hero="' + esc(u.id) + '">',
      '  <div class="uc-art"><canvas></canvas></div>',
      '  <div class="uc-name">' + esc(u.name || u.id) + '</div>',
      '  <div class="uc-lvl">' + (lvl > 0 ? 'РЈСЂРѕРІРµРЅСЊ ' + lvl : 'РќРµ РЅР°РЅСЏС‚') + '</div>',
      abHTML,
      restHTML,
      costHTML,
      note ? '  <div class="uc-hero-note">' + icon('lock') + '<span>' + esc(note) + '</span></div>' : '',
      '  <div class="uc-btns">',
      '    <button type="button" class="' + cls + '"' + dis + '>' + label + '</button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function restLabel(sec) {
    const t = (Sky.State && Sky.State.formatTime) ? Sky.State.formatTime(sec) : (Math.ceil(sec) + 'СЃ');
    return 'РћС‚РґС‹С… ' + t;
  }

  function train(id, n) {
    if (!Sky.State || !Sky.State.train) return;
    const u = unitOf(id);
    const need = barracksNeed(u);
    const bLvl = (Sky.State.barracksLevel && Sky.State.barracksLevel()) || 0;
    if (bLvl < need) {
      UI.toast('РќСѓР¶РЅР° РєР°Р·Р°СЂРјР° ' + need, 'bad', '#i-lock');
      return;
    }
    const r = Sky.State.train(id, n);
    if (!r || !r.ok) {
      UI.toast((r && r.error) || 'РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ', 'bad', '#i-x');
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
      if (!r || !r.ok) UI.toast((r && r.error) || 'РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ', 'bad', '#i-x');
      else {
        sfx('build');
        UI.toast('Р“РµСЂРѕР№ СЃС‚Р°Р» СЃРёР»СЊРЅРµРµ!', 'good', '#i-up');
        if (typeof onDone === 'function') onDone();
      }
    });
  }

  function renderTroops() {
    const grid = armyEl.querySelector('.army-grid');
    const list = armyUnits();
    if (!list.length) {
      const th = thLevel();
      const all = (Sky.Data && Sky.Data.units) || {};
      let gate = null;
      Object.keys(all).forEach(function (id) {
        const u = all[id];
        if (!u || u.kind !== 'troop') return;
        const need = u.unlockTH || 1;
        if (need > th && (gate == null || need < gate)) gate = need;
      });
      grid.innerHTML = '<div class="army-empty">' + icon('shield') +
        '<div class="empty-title">' + (gate
          ? 'Р’РѕР№СЃРєР° РѕС‚РєСЂРѕСЋС‚СЃСЏ РЅР° ' + esc(thWhere()) + ' ' + gate
          : 'РљР°Р·Р°СЂРјР° РїРѕРєР° РїСѓСЃС‚Р°') + '</div></div>';
      return;
    }
    grid.innerHTML = list.map(troopCardHTML).join('');
    const bLvl = (Sky.State.barracksLevel && Sky.State.barracksLevel()) || 0;
    list.forEach(function (u) {
      const card = grid.querySelector('[data-unit="' + u.id + '"]');
      if (!card) return;
      drawUnit(card.querySelector('canvas'), u.id);
      if (bLvl < barracksNeed(u)) {
        card.addEventListener('click', function (ev) {
          if (ev.target.closest('button')) return;
          UI.toast('РќСѓР¶РЅР° РєР°Р·Р°СЂРјР° ' + barracksNeed(u), 'bad', '#i-lock');
        });
        return;
      }
      bindTroopCard(card);
    });
  }

  function renderQueue() {
    if (!armyEl) return;
    const box = armyEl.querySelector('.army-queue');
    const q = (Sky.State.game && Sky.State.game.training) || [];
    if (!q.length) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    box.classList.remove('hidden');
    const gems = (Sky.State.amount && Sky.State.amount('gems')) || 0;
    box.innerHTML = q.map(function (t, i) {
      const u = unitOf(t.unitId) || {};
      const lvl = (Sky.State.unitLevel && Sky.State.unitLevel(t.unitId)) || 1;
      const boost = (Sky.State.trainBoostCost && Sky.State.trainBoostCost(i)) || 1;
      const poor = gems < boost;
      return [
        '<div class="q-card" data-i="' + i + '">',
        '  <div class="q-row">',
        '    <div class="q-art"><canvas></canvas></div>',
        '    <div class="q-mid">',
        '      <div class="q-name">' + esc(u.name || t.unitId) + ' Г—' + (t.count || 1) + '</div>',
        '      <div class="q-sub"><span class="q-lvl">РЈСЂ. ' + lvl + '</span><span class="q-time">вЂ¦</span></div>',
        '      <div class="bar slim q-bar"><i></i></div>',
        '    </div>',
        '    <button type="button" class="q-cancel" aria-label="РћС‚РјРµРЅРёС‚СЊ">' + icon('x') + '</button>',
        '  </div>',
        '  <button type="button" class="q-boost' + (poor ? ' poor' : '') + '" data-boost="' + i + '"' +
          ' aria-label="РЈСЃРєРѕСЂРёС‚СЊ Р·Р° ' + boost + ' Р°Р»РјР°Р·РѕРІ">' +
          icon('gem') + '<span>РЈСЃРєРѕСЂРёС‚СЊ В· ' + fmt(boost) + '</span></button>',
        '</div>'
      ].join('');
    }).join('');

    q.forEach(function (t, i) {
      const card = box.querySelector('[data-i="' + i + '"]');
      if (!card) return;
      drawUnit(card.querySelector('canvas'), t.unitId);
      card.querySelector('.q-cancel').addEventListener('click', function (ev) {
        ev.stopPropagation();
        const r = Sky.State.cancelTrain(i);
        if (!r || !r.ok) UI.toast('РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ РѕС‚РјРµРЅРёС‚СЊ', 'bad', '#i-x');
      });
      const boostBtn = card.querySelector('.q-boost');
      if (boostBtn) boostBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const r = Sky.State.boostTrain(i);
        if (!r || !r.ok) {
          sfx('error');
          UI.toast((r && r.error) || 'РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ СѓСЃРєРѕСЂРёС‚СЊ', 'bad', '#i-gem');
          return;
        }
        sfx('gem');
        UI.toast('Р“РѕС‚РѕРІРѕ!', 'good', '#i-check');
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
      if (bar) bar.style.width = Math.round(p * 100) + '%';
      if (label) {
        if (start > now + 60) label.textContent = 'Р–РґС‘С‚';
        else label.textContent = timeStr(Math.max(0, (t.endAt - now) / 1000));
      }
      card.classList.toggle('active', start <= now && t.endAt > now);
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
      const ships = (Sky.State.countOf && Sky.State.countOf('army_camp')) || 0;
      const shipsEl = capEl.querySelector('.cap-ships');
      if (shipsEl) shipsEl.textContent = String(ships);
      const warn = capEl.querySelector('.cap-warn');
      if (warn) warn.classList.toggle('hidden', !overflow);
      capEl.classList.toggle('overflow', overflow);
      capEl.setAttribute('aria-label', 'Р—Р°РЅСЏС‚Рѕ ' + used + ' РёР· ' + cap + ' РјРµСЃС‚; РґРёСЂРёР¶Р°Р±Р»РµР№: ' + ships);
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
        '<canvas data-preset-unit="' + esc(id) + '"></canvas><b>' + have + '/' + want + '</b></span>';
    }).join('') + (ids.length > 3 ? '<span class="preset-more">+' + (ids.length - 3) + '</span>' : '');
  }

  function presetCardHTML(p, i, queued) {
    if (!p) {
      return [
        '<div class="preset-card empty" data-slot="' + i + '">',
        '  <div class="preset-empty-txt">РЁР°Р±Р»РѕРЅ ' + (i + 1) + ' В· РїСѓСЃС‚Рѕ</div>',
        '  <button type="button" class="btn btn-green" data-preset-save="' + i + '">' +
          icon('plus') + '<span>РЎРѕС…СЂР°РЅРёС‚СЊ</span></button>',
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
      ? (queuedN > 0 ? 'Р“РѕС‚РѕРІРёС‚СЃСЏ' : 'Р“РѕС‚РѕРІРѕ')
      : 'РќСѓР¶РЅРѕ: ' + missing;
    return [
      '<div class="preset-card" data-slot="' + i + '">',
      '  <div class="preset-top"><span class="preset-name">' + esc(p.name) + '</span>' +
        '<button type="button" class="preset-tool" data-preset-save="' + i + '" aria-label="Р—Р°РїРёСЃР°С‚СЊ С‚РµРєСѓС‰РёР№ РѕС‚СЂСЏРґ">' +
        icon('plus') + '</button>' +
        '<button type="button" class="preset-tool" data-preset-rename="' + i + '" aria-label="РџРµСЂРµРёРјРµРЅРѕРІР°С‚СЊ">РРјСЏ</button>' +
        '<button type="button" class="preset-tool del" data-preset-del="' + i + '" aria-label="РЈРґР°Р»РёС‚СЊ С€Р°Р±Р»РѕРЅ">' +
        icon('trash') + '</button></div>',
      '  <div class="preset-units">' + presetChipsHTML(p.army, queued) + '</div>',
      '  <div class="preset-foot">',
      '    <span class="preset-status' + (missing <= 0 ? ' ok' : '') + '">' + status + '</span>',
      '    <button type="button" class="btn btn-green preset-apply" data-preset-apply="' + i + '"' +
        (missing <= 0 ? ' disabled' : '') + '>' +
        (missing <= 0 ? (queuedN > 0 ? 'Р–РґС‘Рј' : 'Р“РѕС‚РѕРІРѕ') : 'РќР°Р±СЂР°С‚СЊ') + '</button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function renderPresets() {
    if (!armyEl) return;
    const wrap = armyEl.querySelector('.army-presets-wrap');
    if (!wrap) return;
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
      '  <div class="preset-head">' + icon('star') + '<span>РЁР°Р±Р»РѕРЅС‹</span>',
      '    <span class="preset-hint">СЃРѕС…СЂР°РЅРё РѕС‚СЂСЏРґ</span></div>',
      '  <div class="preset-row">' + list.map(function (p, i) {
        return presetCardHTML(p, i, queued);
      }).join('') + '</div>',
      '</div>'
    ].join('');

    wrap.querySelectorAll('canvas[data-preset-unit]').forEach(function (cv) {
      drawUnit(cv, cv.getAttribute('data-preset-unit'));
    });

    wrap.querySelectorAll('[data-preset-save]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const i = Number(btn.getAttribute('data-preset-save'));
        const existing = Sky.State.presets()[i];
        const doSave = function (overwrite) {
          const r = Sky.State.savePreset(i, { overwrite: overwrite });
          if (!r.ok) {
            UI.toast(r.error || 'РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ', 'bad', '#i-x');
            return;
          }
          sfx('build');
          UI.toast('РЁР°Р±Р»РѕРЅ СЃРѕС…СЂР°РЅС‘РЅ', 'good', '#i-check');
          renderPresets();
        };
        if (existing) {
          UI.confirm({
            title: 'Р—Р°РїРёСЃР°С‚СЊ РѕС‚СЂСЏРґ?',
            text: 'Р’ С€Р°Р±Р»РѕРЅРµ СѓР¶Рµ РµСЃС‚СЊ СЃРѕСЃС‚Р°РІ. Р—Р°РјРµРЅРёРј РµРіРѕ?',
            icon: '#i-star',
            yesLabel: 'Р—Р°РїРёСЃР°С‚СЊ',
            noLabel: 'РћС‚РјРµРЅР°',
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
          UI.toast((r && r.error) || 'РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ', 'bad', '#i-x');
          return;
        }
        if (r.total > 0) {
          sfx('click');
          UI.toast('Р’ РѕС‡РµСЂРµРґСЊ: ' + r.total, 'good', '#i-shield');
        }
        const skipIds = Object.keys(r.skipped || {});
        if (skipIds.length) {
          UI.toast(r.skipped[skipIds[0]].reason || 'Р§Р°СЃС‚СЊ РЅРµ РІР»РµР·Р»Р°', 'bad', '#i-lock');
        }
        if (!r.total && !skipIds.length) UI.toast('РћС‚СЂСЏРґ СѓР¶Рµ РіРѕС‚РѕРІ', 'good', '#i-check');
        renderPresets();
      });
    });

    wrap.querySelectorAll('[data-preset-rename]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const i = Number(btn.getAttribute('data-preset-rename'));
        const r = Sky.State.renamePreset(i);
        if (!r.ok) UI.toast(r.error || 'РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ', 'bad', '#i-x');
        else { sfx('click'); renderPresets(); }
      });
    });

    wrap.querySelectorAll('[data-preset-del]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const i = Number(btn.getAttribute('data-preset-del'));
        UI.confirm({
          title: 'РЈРґР°Р»РёС‚СЊ С€Р°Р±Р»РѕРЅ?',
          text: 'РЎРѕСЃС‚Р°РІ РјРѕР¶РЅРѕ Р±СѓРґРµС‚ СЃРѕС…СЂР°РЅРёС‚СЊ Р·Р°РЅРѕРІРѕ.',
          icon: '#i-trash',
          yesLabel: 'РЈРґР°Р»РёС‚СЊ',
          noLabel: 'РћС‚РјРµРЅР°',
          kind: 'red',
          onYes: function () {
            const r = Sky.State.deletePreset(i);
            if (!r.ok) UI.toast(r.error || 'РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ', 'bad', '#i-x');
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
    const armyTitle = (opts && opts.title) || 'РђСЂРјРёСЏ';
    if (armyEl) {
      if (document.body.contains(armyEl)) {
        const t = armyEl.querySelector('.army-h-title span');
        if (t) t.textContent = armyTitle;
        renderArmy();
        return;
      }
      // РїР°РЅРµР»СЊ РѕСЃС‚Р°Р»Р°СЃСЊ РѕС‚ РїСЂРѕС€Р»РѕР№ СЃС†РµРЅС‹ Рё СѓР¶Рµ detached вЂ” РїРµСЂРµСЃРѕР·РґР°С‘Рј
      clearInterval(armyTimer);
      armyTimer = null;
      armyEl = null;
      armyHadDock = false;
    }
    if (sheetEl) UI.closeSheet();
    if (shopEl) UI.closeShop();

    // РїСЂСЏС‡РµРј РґРѕРє, С‡С‚РѕР±С‹ РєРЅРѕРїРєРё РїР°РЅРµР»Рё Р°СЂРјРёРё Р±С‹Р»Рё РґРѕСЃС‚СѓРїРЅС‹
    const dock = document.getElementById('dock');
    armyHadDock = !!dock;
    armyDockWasHidden = dock ? dock.classList.contains('hidden') : true;
    UI.setDockVisible(false);

    armyEl = document.createElement('div');
    armyEl.className = 'sky-army panel';
    armyEl.innerHTML = [
      '<div class="army-head">',
      '  <div class="army-h-title">' + icon('shield') + '<span>' + esc(armyTitle) + '</span></div>',
      '  <div class="army-cap" role="status" aria-label="Р—Р°РЅСЏС‚Рѕ 0 РёР· 0 РјРµСЃС‚">',
      '    <div class="army-ships">' + airshipIcon() + '<span>Р”РёСЂРёР¶Р°Р±Р»Рё: <b class="cap-ships">0</b></span></div>',
      '    <div class="army-troops">Р’РѕР№СЃРєР°: <b>0</b><span class="cap-all">/0</span> <span class="cap-warn hidden">РџРµСЂРµРїРѕР»РЅРµРЅРѕ</span></div>',
      '  </div>',
      '  <button type="button" class="sky-close" data-close aria-label="Р—Р°РєСЂС‹С‚СЊ">' + icon('x') + '</button>',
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
        // РїР°РЅРµР»СЊ РѕСЃС‚Р°Р»Р°СЃСЊ РѕС‚ РїСЂРѕС€Р»РѕР№ СЃС†РµРЅС‹ вЂ” Р±РѕР»СЊС€Рµ РЅРµ С‚РёРєР°РµРј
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
    syncPanelOpen();
  };

  /* ================================================================
     Р—Р°Р» РіРµСЂРѕРµРІ
     ================================================================ */
  function heroPanelBodyHTML() {
    const altar = heroAltarLvl();
    const th = thLevel();
    const king = unitOf('king') || { id: 'king', name: 'РљРѕСЂРѕР»СЊ', unlockTH: 7 };
    const queen = unitOf('queen') || { id: 'queen', name: 'РљРѕСЂРѕР»РµРІР°', unlockTH: 9 };
    const prince = unitOf('prince') || { id: 'prince', name: 'Р’РµС‚СЂСЏРЅРѕР№ РїСЂРёРЅС†', unlockTH: 9 };
    const note = !altar
      ? '<div class="heroes-note">' + icon('lock') +
        '<span>РЎРЅР°С‡Р°Р»Р° РїРѕСЃС‚СЂРѕР№ <b>Р—Р°Р» РіРµСЂРѕРµРІ</b>.</span></div>'
      : '';
    return [
      '<div class="heroes-panel">',
      note,
      '  <div class="heroes-grid">' + [king, queen, prince].map(function (u) {
        return heroCardHTML(u, { altar: altar, th: th });
      }).join('') + '</div>',
      '</div>'
    ].join('');
  }

  // РўР°Р№РјРµСЂ РѕС‚РґС‹С…Р° РѕР±РЅРѕРІР»СЏРµС‚СЃСЏ СЂР°Р· РІ СЃРµРєСѓРЅРґСѓ, РїРѕРєР° Р·Р°Р» РѕС‚РєСЂС‹С‚.
  function startRestTimer(panel) {
    if (!panel) return;
    if (panel._restTimer) clearInterval(panel._restTimer);
    panel._restTimer = setInterval(function () {
      if (!panel.isConnected && !document.body.contains(panel)) {
        clearInterval(panel._restTimer);
        panel._restTimer = null;
        return;
      }
      let expired = false;
      panel.querySelectorAll('[data-rest]').forEach(function (el) {
        const id = el.getAttribute('data-rest');
        const left = (Sky.State.heroRestLeft && Sky.State.heroRestLeft(id)) || 0;
        if (left <= 0) { expired = true; return; }
        const span = el.querySelector('span');
        if (span) span.textContent = restLabel(left);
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

  function bindHeroesPanel(panel) {
    if (!panel) return;
    panel.querySelectorAll('[data-hero]').forEach(function (card) {
      const id = card.getAttribute('data-hero');
      drawUnit(card.querySelector('canvas'), id);
      bindHeroCard(card, function () { refreshHeroesPanel(panel); });
    });
    startRestTimer(panel);
  }

  UI.openHeroes = function () {
    if (shopEl) UI.closeShop();
    if (armyEl) UI.closeArmy();
    if (sheetEl) UI.closeSheet();

    const panel = UI.modal({
      title: 'Р—Р°Р» РіРµСЂРѕРµРІ',
      icon: '#i-people',
      bodyHTML: heroPanelBodyHTML(),
      actions: [{ label: 'Р—Р°РєСЂС‹С‚СЊ', kind: 'dark' }]
    });
    bindHeroesPanel(panel);
    sfx('click');
    return panel;
  };

  /* ================================================================
     РљР°СЂС‚РѕС‡РєР° Р·РґР°РЅРёСЏ
     ================================================================ */
  let sheetEl = null;
  let sheetB = null;
  let sheetOpts = {};
  let sheetSig = '';
  let sheetMode = 'building';
  let sheetOb = null;

  function pendingOf(b) {
    if (!Sky.State || !Sky.State.pendingLoot) return 0;
    try { return Sky.State.pendingLoot(b) || 0; } catch (e) { return 0; }
  }

  function sheetStatsHTML(b) {
    const d = defOf(b.type) || {};
    const ld = (Sky.State.levelDef && Sky.State.levelDef(b.type, b.level)) || {};
    const next = byLvl(b.type, (b.level || 0) + 1);
    const showNext = !!(next && (next.th || 1) <= thLevel());
    const items = [];

    function pair(cur, nxt) {
      cur = cur == null ? 0 : cur;
      if (showNext && nxt != null && nxt > cur) {
        return fmt(cur) + ' <span class="up">в†’ ' + fmt(nxt) + '</span>';
      }
      return fmt(cur);
    }

    if (ld.hp) items.push(['Р—РґРѕСЂРѕРІСЊРµ', pair(ld.hp, next && next.hp)]);
    if (ld.dps) items.push([ld.splashRadius ? 'РЈСЂРѕРЅ РїРѕ РїР»РѕС‰Р°РґРё' : 'РЈСЂРѕРЅ', pair(ld.dps, next && next.dps)]);
    if (d.category === 'trap' && ld.damage) {
      items.push([ld.splashRadius ? 'РЈСЂРѕРЅ РїРѕ РїР»РѕС‰Р°РґРё' : 'РЈСЂРѕРЅ', pair(ld.damage, next && next.damage)]);
    }
    if (d.category === 'trap' && ld.splashRadius && !ld.slowFactor) {
      items.push(['Р Р°РґРёСѓСЃ', pair(ld.splashRadius, next && next.splashRadius)]);
    }
    if (d.category === 'trap' && ld.slowFactor) {
      const pct = Math.round((1 - ld.slowFactor) * 100);
      const nextPct = next && next.slowFactor ? Math.round((1 - next.slowFactor) * 100) : null;
      const cur = pct + '% В· ' + (ld.duration || 3) + 'СЃ';
      const nxt = showNext && nextPct != null && nextPct > pct
        ? pct + '% В· ' + (ld.duration || 3) + 'СЃ <span class="up">в†’ ' + nextPct + '% В· ' + (next.duration || 3) + 'СЃ</span>'
        : cur;
      items.push(['Р—Р°РјРµРґР»РµРЅРёРµ', nxt]);
    }
    if (d.category === 'trap' && d.targets === 'air') items.push(['Р¦РµР»СЊ', 'Р’РѕР·РґСѓС…']);
    if (ld.production) {
      const mult = C.PRODUCTION_MULT || 1;
      const perHour = Math.round(ld.production * mult);
      const nextHour = next && next.production ? Math.round(next.production * mult) : null;
      items.push(['Р”РѕР±С‹С‡Р°/С‡', '+' + pair(perHour, nextHour)]);
    }
    if (ld.capacity) {
      items.push([d.category === 'army' ? 'РњРµСЃС‚Р°' : 'Р’РјРµСЃС‚РёРјРѕСЃС‚СЊ', pair(ld.capacity, next && next.capacity)]);
    }
    if (ld.healPerSec) items.push(['Р›РµС‡РµРЅРёРµ/СЃ', pair(ld.healPerSec, next && next.healPerSec)]);

    return '<div class="stat-row">' + items.slice(0, 3).map(function (it) {
      return '<div class="stat">' + it[0] + '<b>' + it[1] + '</b></div>';
    }).join('') + '</div>';
  }

  function citadelGateHTML(b) {
    if (!b || b.type !== 'townhall' || !Sky.State || !Sky.State.citadelGate) return '';
    if (!byLvl(b.type, (b.level || 0) + 1)) return '';
    const gate = Sky.State.citadelGate((b.level || 0) + 1);
    if (!gate || gate.enforced === false) return '';
    const starRow = [
      '<div class="cg-row' + (gate.stars >= gate.starsNeed ? ' ok' : '') + '">',
      '  <span class="cg-check">' + icon(gate.stars >= gate.starsNeed ? 'check' : 'lock') + '</span>',
      '  <span class="cg-txt">Р‘РѕСЃСЃ СЂРµРіРёРѕРЅР°: <b>' + gate.stars + '/' + gate.starsNeed + 'в…</b></span>',
      '</div>'
    ].join('');
    const buildRow = [
      '<div class="cg-row' + (gate.maxed >= gate.maxedNeed ? ' ok' : '') + '">',
      '  <span class="cg-check">' + icon(gate.maxed >= gate.maxedNeed ? 'check' : 'lock') + '</span>',
      '  <span class="cg-txt">Р—РґР°РЅРёСЏ РЅР° РјР°РєСЃРёРјСѓРјРµ: <b>' + gate.maxed + '/' + gate.maxedNeed + '</b></span>',
      '</div>'
    ].join('');
    return [
      '<div class="citadel-gate' + (gate.ok ? ' done' : '') + '">',
      '  <div class="cg-title">' + icon('star') + '<span>РСЃРїС‹С‚Р°РЅРёРµ Р¦РёС‚Р°РґРµР»Рё</span></div>',
      starRow,
      buildRow,
      '</div>'
    ].join('');
  }

  function sheetMainHTML(b, out) {
    const d = defOf(b.type) || {};
    const ld = (Sky.State.levelDef && Sky.State.levelDef(b.type, b.level)) || {};

    if (out.upgrading) {
      const gems = (Sky.State.amount && Sky.State.amount('gems')) || 0;
      const boost = Math.max(1, Math.ceil(out.left / 60));
      const canBoost = gems >= boost;
      return [
        '<button type="button" class="btn btn-primary sheet-timer" disabled>',
        '  <span class="sheet-timer-row">' + icon('clock') +
        '<span class="js-left">Р“РѕС‚РѕРІРѕ С‡РµСЂРµР· ' + timeStr(out.left) + '</span></span>',
        '  <span class="bar sheet-bar js-bar"><i style="width:' + Math.round(out.progress * 100) + '%"></i></span>',
        '</button>',
        '<button type="button" class="btn btn-green sheet-boost' + (canBoost ? '' : ' poor') + '"' +
        ' data-act="boost" data-poor="' + (canBoost ? '0' : '1') + '"' +
        ' aria-label="РЈСЃРєРѕСЂРёС‚СЊ Р·Р° ' + boost + ' Р°Р»РјР°Р·РѕРІ">' +
        icon('gem') + '<span>РЈСЃРєРѕСЂРёС‚СЊ В· <span data-js-boost>' + fmt(boost) + '</span></span></button>'
      ].join('');
    }

    const parts = [];
    if (!out.upgrading && typeof sheetOpts.onBrew === 'function') {
      parts.push('<button type="button" class="btn btn-green sheet-brew" data-act="brew">' +
        icon('star') + '<span>Р’Р°СЂРёС‚СЊ</span></button>');
    }
    if (!out.upgrading && typeof sheetOpts.onLab === 'function') {
      parts.push('<button type="button" class="btn btn-green sheet-train" data-act="lab">' +
        icon('hammer') + '<span>РСЃСЃР»РµРґРѕРІР°С‚СЊ</span></button>');
    }
    if (!out.upgrading && typeof sheetOpts.onTrain === 'function') {
      parts.push('<button type="button" class="btn btn-green sheet-train" data-act="train">' +
        icon('swords') + '<span>РўСЂРµРЅРёСЂРѕРІР°С‚СЊ</span></button>');
    }
    if (!out.upgrading && b.type === 'hero_altar' && (b.level || 0) > 0) {
      parts.push('<button type="button" class="btn btn-green sheet-train" data-act="heroes">' +
        icon('people') + '<span>Р“РµСЂРѕРё</span></button>');
    }
    const isCollector = !!(ld.production && ld.capacity);
    const pending = pendingOf(b);
    if (isCollector && pending > 0) {
      const resCur = (Sky.State.resourceOf && Sky.State.resourceOf(b.type)) || ld.currency || d.currency || 'gold';
      parts.push('<button type="button" class="btn btn-green" data-act="collect">' +
        icon(curIcon(resCur)) +
        '<span>РЎРѕР±СЂР°С‚СЊ +<span data-js-collect>' + fmt(pending) + '</span></span></button>');
    }

    const lvl = b.level || 0;
    const maxLvl = maxLvlOf(b.type);
    const next = byLvl(b.type, lvl + 1);

    if (!next || lvl >= maxLvl) {
      parts.push('<button type="button" class="btn" disabled>' + icon('up') + '<span>РњР°РєСЃРёРјСѓРј</span></button>');
    } else if (b.type !== 'townhall' && (next.th || 1) > thLevel()) {
      parts.push('<button type="button" class="btn" disabled>' + icon('lock') +
        '<span>' + esc(thName()) + ' ' + (next.th || 1) + '</span></button>');
    } else if (b.type === 'townhall' && Sky.State.citadelGate && (function () {
      const gate = Sky.State.citadelGate(lvl + 1);
      return gate.enforced !== false && !gate.ok;
    })()) {
      parts.push('<button type="button" class="btn btn-primary poor" data-act="gate" data-gate="1">' +
        icon('lock') + '<span>РСЃРїС‹С‚Р°РЅРёРµ Р¦РёС‚Р°РґРµР»Рё</span></button>');
    } else {
      const cur = next.currency || 'gold';
      const afford = !!(Sky.State.canAfford && Sky.State.canAfford(next.cost || 0, cur));
      parts.push('<button type="button" class="btn btn-primary' + (afford ? '' : ' poor') + '" data-act="upgrade" data-poor="' +
        (afford ? '0' : '1') + '">' + icon('up') + '<span>РЈР»СѓС‡С€РёС‚СЊ</span>' +
        '<span class="btn-cost ' + curClass(cur) + '">' + icon(curIcon(cur)) + '<span>' + fmt(next.cost || 0) + '</span></span></button>');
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
    if (b.type === 'townhall' && Sky.State.citadelGate) {
      const gate = Sky.State.citadelGate((b.level || 0) + 1);
      gateSig = gate ? (gate.ok ? 'g' : 'x') + gate.stars + ':' + gate.maxed : '';
    }
    return [b.uid, b.level, b.upTo || 0, upgrading ? 1 : 0, pending, afford, ld.production ? 1 : 0, gateSig].join('|');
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
        ' aria-label="РћС‚РјРµРЅРёС‚СЊ" title="РћС‚РјРµРЅРёС‚СЊ">' + icon('x') + '</button>');
    }
    if (typeof sheetOpts.onMove === 'function') {
      tools.push('<button type="button" class="btn btn-icon" data-act="move" aria-label="РџРµСЂРµРЅРµСЃС‚Рё" title="РџРµСЂРµРЅРµСЃС‚Рё">' +
        icon('move') + '</button>');
    }
    if (!upgrading && typeof sheetOpts.onSell === 'function' && b.type !== 'townhall') {
      tools.push('<button type="button" class="btn btn-icon" data-act="sell" aria-label="РџСЂРѕРґР°С‚СЊ" title="РџСЂРѕРґР°С‚СЊ">' +
        icon('trash') + '</button>');
    }

    sheetEl.innerHTML = [
      '<div class="sheet-head">',
      '  <div class="sheet-art"><canvas></canvas></div>',
      '  <div class="sheet-title-wrap">',
      '    <div class="sheet-title">' + esc(buildingName(b.type, d)) + (building ? ' В· РЎС‚СЂРѕРёС‚СЃСЏ' : '') + '</div>',
      '    <div class="sheet-sub">' + (building ? 'РќРѕРІРѕРµ Р·РґР°РЅРёРµ' : 'РЈСЂРѕРІРµРЅСЊ ' + b.level) + '</div>',
      '  </div>',
      '  <button type="button" class="sky-close" data-close aria-label="Р—Р°РєСЂС‹С‚СЊ">' + icon('x') + '</button>',
      '</div>',
      sheetStatsHTML(b),
      citadelGateHTML(b),
      '<div class="sheet-actions">' + tools.join('') + '<div class="sheet-main">' + sheetMainHTML(b, out) + '</div></div>'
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
            title: isNew ? 'РћС‚РјРµРЅРёС‚СЊ СЃС‚СЂРѕР№РєСѓ?' : 'РћС‚РјРµРЅРёС‚СЊ СѓР»СѓС‡С€РµРЅРёРµ?',
            text: isNew ? 'Р’РµСЂРЅС‘Рј РІСЃСЋ С†РµРЅСѓ' : 'Р’РµСЂРЅС‘Рј РїРѕР»РѕРІРёРЅСѓ С†РµРЅС‹',
            icon: '#i-clock',
            yesLabel: 'РћС‚РјРµРЅРёС‚СЊ',
            noLabel: 'РћСЃС‚Р°РІРёС‚СЊ',
            kind: 'red',
            onYes: function () {
              const r = Sky.State.cancelUpgrade(b.uid);
              if (!r || !r.ok) {
                UI.toast('РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ РѕС‚РјРµРЅРёС‚СЊ', 'bad', '#i-x');
                return;
              }
              sfx('click');
              UI.toast(isNew ? 'РЎС‚СЂРѕР№РєР° РѕС‚РјРµРЅРµРЅР°' : 'РЈР»СѓС‡С€РµРЅРёРµ РѕС‚РјРµРЅРµРЅРѕ', 'good', '#i-check');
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
            title: 'РџСЂРѕРґР°С‚СЊ?',
            text: 'Р’РµСЂРЅС‘Рј РїРѕР»РѕРІРёРЅСѓ С†РµРЅС‹',
            icon: '#i-trash',
            yesLabel: 'РџСЂРѕРґР°С‚СЊ',
            noLabel: 'РћС‚РјРµРЅР°',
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
        if (act === 'boost') {
          if (actEl.getAttribute('data-poor') === '1') {
            UI.toast('РќРµ С…РІР°С‚Р°РµС‚ Р°Р»РјР°Р·РѕРІ', 'bad', '#i-gem');
            return;
          }
          const r = Sky.State.finishNow(b.uid);
          if (!r || !r.ok) {
            // СЃС‚СЂРѕР№РєР° РјРѕРіР»Р° Р·Р°РєРѕРЅС‡РёС‚СЊСЃСЏ СЃР°РјР° РІ СЌС‚Сѓ Р¶Рµ СЃРµРєСѓРЅРґСѓ
            if (!b.upEnd) { renderSheet(); return; }
            UI.toast('РќРµ С…РІР°С‚Р°РµС‚ Р°Р»РјР°Р·РѕРІ', 'bad', '#i-gem');
            return;
          }
          sfx('upgrade');
          UI.toast('Р“РѕС‚РѕРІРѕ!', 'good', '#i-check');
          Sky.Bus.emit('fx:build', b);
          if (UI.refresh) UI.refresh();
          return;
        }
        if (act === 'gate') {
          const gate = Sky.State.citadelGate((b.level || 0) + 1);
          sfx('error');
          UI.toast(gate ? gate.error : 'РСЃРїС‹С‚Р°РЅРёРµ РЅРµ РїСЂРѕР№РґРµРЅРѕ', 'bad', '#i-lock');
          return;
        }
        if (act === 'upgrade') {
          if (actEl.getAttribute('data-poor') === '1') {
            const next = byLvl(b.type, (b.level || 0) + 1) || {};
            UI.toast('РќРµ С…РІР°С‚Р°РµС‚ ' + curNameGen(next.currency || 'gold'), 'bad', curIcon(next.currency || 'gold'));
            return;
          }
          const r = Sky.State.upgrade(b.uid);
          if (!r || !r.ok) {
            UI.toast((r && r.error) || 'РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ', 'bad', '#i-x');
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
    if (lbl) lbl.textContent = 'Р“РѕС‚РѕРІРѕ С‡РµСЂРµР· ' + timeStr(left);

    // С†РµРЅР° СѓСЃРєРѕСЂРµРЅРёСЏ РїРµСЂРµСЃС‡РёС‚С‹РІР°РµС‚СЃСЏ РєР°Р¶РґСѓСЋ СЃРµРєСѓРЅРґСѓ
    const boost = Math.max(1, Math.ceil(left / 60));
    const boostVal = sheetEl.querySelector('[data-js-boost]');
    if (boostVal) boostVal.textContent = fmt(boost);
    const boostBtn = sheetEl.querySelector('[data-act="boost"]');
    if (boostBtn) {
      const gems = (Sky.State.amount && Sky.State.amount('gems')) || 0;
      const poor = gems < boost;
      boostBtn.classList.toggle('poor', poor);
      boostBtn.setAttribute('data-poor', poor ? '1' : '0');
      boostBtn.setAttribute('aria-label', 'РЈСЃРєРѕСЂРёС‚СЊ Р·Р° ' + boost + ' Р°Р»РјР°Р·РѕРІ');
    }
  }

  function renderObstacleSheet() {
    if (!sheetEl || !sheetOb) return;
    const o = sheetOb;
    const now = Date.now();
    const secs = (Sky.State.obstacleSeconds && Sky.State.obstacleSeconds(o.kind)) || 6;
    const free = (Sky.State.freeBuilders && Sky.State.freeBuilders()) || 0;
    const removing = !!(o.end && o.end > now);
    const name = OBSTACLE_NAMES[o.kind] || 'РџСЂРµРїСЏС‚СЃС‚РІРёРµ';

    let button;
    if (removing) {
      button = '<button type="button" class="btn" disabled>' + icon('clock') +
        '<span>РЈР±РёСЂР°РµС‚СЃСЏвЂ¦</span></button>';
    } else if (free <= 0) {
      button = '<button type="button" class="btn btn-green poor" data-act="remove" data-poor="1">' +
        icon('hammer') + '<span>Р’СЃРµ Р±СЂРёРіР°РґС‹ Р·Р°РЅСЏС‚С‹</span></button>';
    } else {
      button = '<button type="button" class="btn btn-green" data-act="remove">' +
        icon('trash') + '<span>РЈР±СЂР°С‚СЊ В· ' + secs + 'СЃ</span></button>';
    }

    sheetEl.innerHTML = [
      '<div class="sheet-head">',
      '  <div class="sheet-art"><canvas></canvas></div>',
      '  <div class="sheet-title-wrap">',
      '    <div class="sheet-title">' + esc(name) + '</div>',
      '    <div class="sheet-sub">РџСЂРµРїСЏС‚СЃС‚РІРёРµ</div>',
      '  </div>',
      '  <button type="button" class="sky-close" data-close aria-label="Р—Р°РєСЂС‹С‚СЊ">' + icon('x') + '</button>',
      '</div>',
      '<div class="stat-row">',
      '  <div class="stat">РќР°РіСЂР°РґР°<b>+1 Р°Р»РјР°Р·</b></div>',
      '  <div class="stat">Р’СЂРµРјСЏ<b>' + secs + 'СЃ</b></div>',
      '</div>',
      '<div class="sheet-actions"><div class="sheet-main">' + button + '</div></div>'
    ].join('');

    drawObstacle(sheetEl.querySelector('canvas'), o.kind);

    sheetEl.querySelector('[data-close]').addEventListener('click', function () {
      UI.closeSheet();
    });

    const btn = sheetEl.querySelector('[data-act="remove"]');
    if (btn) {
      btn.addEventListener('click', function () {
        if (btn.getAttribute('data-poor') === '1') {
          UI.toast('Р’СЃРµ Р±СЂРёРіР°РґС‹ Р·Р°РЅСЏС‚С‹', 'bad', '#i-hammer');
          return;
        }
        const r = Sky.State.removeObstacle(o.uid);
        if (!r || !r.ok) {
          UI.toast((r && r.error) || 'РќРµ РїРѕР»СѓС‡РёР»РѕСЃСЊ', 'bad', '#i-x');
          return;
        }
        sfx('click');
        UI.toast('РЈР±РёСЂР°РµРјвЂ¦', 'good', '#i-clock');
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
      sceneUI().appendChild(sheetEl);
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
      sceneUI().appendChild(sheetEl);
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
     РќР°СЃС‚СЂРѕР№РєРё
     ================================================================ */
  const PLATFORM_NAME = { yandex: 'РЇРЅРґРµРєСЃ РРіСЂС‹', vk: 'Р’РљРѕРЅС‚Р°РєС‚Рµ', local: 'Р›РѕРєР°Р»СЊРЅРѕ' };

  function toggleRowHTML(key, label, ico) {
    const g = (Sky.State && Sky.State.game) || {};
    const on = !!(g.settings && g.settings[key]);
    return [
      '<div class="set-row">',
      '  <div class="set-ico">' + icon(ico) + '</div>',
      '  <div class="set-label">' + label + '</div>',
      '  <button type="button" class="sky-toggle' + (on ? ' on' : '') + '" data-set="' + key + '">' +
        icon(on ? 'check' : 'x') + '<span>' + (on ? 'Р’РєР»' : 'Р’С‹РєР»') + '</span></button>',
      '</div>'
    ].join('');
  }

  const VOL_ROWS = [
    { key: 'sfxVolume', bus: 'sfx', flag: 'sound', label: 'Р­С„С„РµРєС‚С‹', ico: '#i-hammer', def: 0.8 },
    { key: 'musicVolume', bus: 'music', flag: 'music', label: 'РњСѓР·С‹РєР°', ico: '#i-star', def: 0.6 },
    { key: 'ambientVolume', bus: 'ambient', flag: null, label: 'РђРјР±РёРµРЅС‚', ico: '#i-elixir', def: 0.7 }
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
          (s.pct > 0 ? 'Р’РєР»' : 'Р’С‹РєР»') + '</button>',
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
      mute.textContent = s.pct > 0 ? 'Р’РєР»' : 'Р’С‹РєР»';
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

  function comingSoonHTML() {
    const meta = (Sky.Data && Sky.Data.meta) || {};
    const raw = meta.comingSoon;
    if (!raw || !raw.length) return '';
    const MAP = {
      'TH11+': 'Р¦РёС‚Р°РґРµР»СЊ 11+',
      'РЎРєР°С‚С‚РµСЂС€РѕС‚': 'РљР°РјРµРЅРЅР°СЏ РєР°С‚Р°РїСѓР»СЊС‚Р°',
      'РћСЂС‘Р»-Р°СЂС‚РёР»Р»РµСЂРёСЏ': 'РќРµР±РµСЃРЅР°СЏ Р°СЂС‚РёР»Р»РµСЂРёСЏ',
      'РњСѓР»СЊС‚Рё-Р±Р°С€РЅСЏ Р»СѓС‡РЅРёРєРѕРІ': 'РњСѓР»СЊС‚Рё-Р±Р°С€РЅСЏ Р°СЂР±Р°Р»РµС‚С‡РёРєРѕРІ',
      'РњСѓР»СЊС‚Рё-РіРёСЂ-Р±Р°С€РЅСЏ': 'РњСѓР»СЊС‚Рё-С€РµСЃС‚РµСЂС‘РЅРЅР°СЏ Р±Р°С€РЅСЏ',
      'Р РёРєРѕС€РµС‚-РїСѓС€РєР°': 'Р РёРєРѕС€РµС‚РЅР°СЏ РїСѓС€РєР°',
      'РЎСѓРїРµСЂ-Р±Р°С€РЅСЏ РјР°РіРѕРІ': 'Р‘РѕР»СЊС€Р°СЏ Р±Р°С€РЅСЏ РјР°РіРѕРІ',
      'Р“РµСЂРѕРё TH11+': 'Р“РµСЂРѕРё Р¦РёС‚Р°РґРµР»Рё 11+'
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
      '<div class="set-section">' + icon('star') + '<span>Р§С‚Рѕ РґР°Р»СЊС€Рµ?</span></div>',
      '<div class="soon-list">',
      first.map(function (n) {
        return '<div class="soon-item"><span class="dot"></span><span>' + esc(n) + '</span></div>';
      }).join(''),
      names.length > 6 ? '<div class="soon-more">Рё РґСЂСѓРіРѕРµ</div>' : '',
      '</div>'
    ].join('');
  }

  UI.openHowTo = function () {
    if (!UI.modal) return;
    UI.modal({
      title: 'РљР°Рє РёРіСЂР°С‚СЊ',
      icon: '#i-star',
      bodyHTML: [
        '<div class="how-list">',
        '<div class="how-row">' + icon('gold') + '<span>РЎРѕР±РµСЂРё Р·РѕР»РѕС‚Рѕ СЃ С€Р°С…С‚С‹</span></div>',
        '<div class="how-row">' + icon('hammer') + '<span>РџРѕСЃС‚СЂРѕР№ Рё СѓР»СѓС‡С€Р°Р№ ' + esc(thName()) + '</span></div>',
        '<div class="how-row">' + icon('shield') + '<span>РўСЂРµРЅРёСЂСѓР№ РІРѕР№СЃРєР° РІ РєР°Р·Р°СЂРјРµ</span></div>',
        '<div class="how-row">' + airshipIcon() + '<span>РЎС‚СЂРѕР№ РґРёСЂРёР¶Р°Р±Р»Рё Рё Р·Р°С‰РёС‰Р°Р№ Р±Р°Р·Сѓ</span></div>',
        '<div class="how-row">' + icon('swords') + '<span>Р’С‹Р±РµСЂРё Р±РѕР№: РџРІРџ РёР»Рё РџРІР•</span></div>',
        '<div class="how-row hero-how">' + icon('star') + '<span>РџРѕР»СѓС‡Р°Р№ Р·РІС‘Р·РґС‹ Рё РєСѓР±РєРё</span></div>',
        '</div>'
      ].join(''),
      actions: [{ label: 'РџРѕРЅСЏС‚РЅРѕ', kind: 'primary', icon: '#i-check' }],
      dismissible: true
    });
  };

  UI.openSettings = function () {
    if (shopEl) UI.closeShop();
    if (sheetEl) UI.closeSheet();
    if (armyEl) UI.closeArmy();

    const g = (Sky.State && Sky.State.game) || {};
    const ver = (C.VERSION != null ? C.VERSION : 1);
    const pid = (Sky.Platform && Sky.Platform.id) || 'local';
    const pname = PLATFORM_NAME[pid] || pid;

    const body = [
      '<div class="set-vols">' + VOL_ROWS.map(volumeRowHTML).join('') + '</div>',
      '<button type="button" class="btn btn-dark set-wide" data-act="how">' + icon('star') + '<span>РљР°Рє РёРіСЂР°С‚СЊ</span></button>',
      comingSoonHTML(),
      '<div class="set-sep"></div>',
      '<button type="button" class="btn btn-dark set-wide set-reset" data-act="reset">' + icon('trash') + '<span>РЎР±СЂРѕСЃРёС‚СЊ РїСЂРѕРіСЂРµСЃСЃ</span></button>',
      '<div class="set-meta">Р’РµСЂСЃРёСЏ ' + ver + ' В· ' + esc(pname) + '</div>'
    ].join('');

    const m = UI.modal({
      title: 'РќР°СЃС‚СЂРѕР№РєРё',
      icon: '#i-gear',
      bodyHTML: body,
      actions: [{ label: 'Р“РѕС‚РѕРІРѕ', kind: 'primary', icon: '#i-check' }]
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

    m.querySelectorAll('[data-set]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const key = btn.getAttribute('data-set');
        const cur = !!(Sky.State.game.settings[key]);
        const val = !cur;
        Sky.State.setSetting(key, val);
        btn.classList.toggle('on', val);
        btn.innerHTML = icon(val ? 'check' : 'x') + '<span>' + (val ? 'Р’РєР»' : 'Р’С‹РєР»') + '</span>';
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

    const reset = m.querySelector('[data-act="reset"]');
    if (reset) reset.addEventListener('click', function () {
      UI.confirm({
        title: 'РќР°С‡Р°С‚СЊ Р·Р°РЅРѕРІРѕ?',
        text: 'Р’РµСЃСЊ РїСЂРѕРіСЂРµСЃСЃ РїСЂРѕРїР°РґС‘С‚. Р­С‚Рѕ РЅРµР»СЊР·СЏ РѕС‚РјРµРЅРёС‚СЊ.',
        icon: '#i-trash',
        yesLabel: 'РЎР±СЂРѕСЃРёС‚СЊ',
        noLabel: 'РћС‚РјРµРЅР°',
        kind: 'red',
        onYes: function () {
          Sky.State.reset();
          UI.toast('РќРѕРІР°СЏ РёРіСЂР°!', 'good', '#i-star');
        }
      });
    });
  };

  /* ================================================================
     РљР»Р°РІРёР°С‚СѓСЂР°, РїРѕРґРїРёСЃРєРё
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

  UI._initPanels = function () {
    if (panelsInited) return;
    panelsInited = true;

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' || ev.key === 'Esc') {
        if (closeTop()) ev.preventDefault();
      }
    });

    // РєР»РёРє РїРѕ С„РѕРЅСѓ РІРѕРєСЂСѓРі РєР°СЂС‚РѕС‡РєРё Р·РґР°РЅРёСЏ РЅРµ РјРµС€Р°РµС‚ РєР°РЅРІР°СЃСѓ вЂ” РїР°РЅРµР»СЊ Р·Р°РєСЂС‹С‚Р° = РµС‘ РЅРµС‚

    if (!Sky.Bus) return;

    Sky.Bus.on('scene:changed', function () {
      // РїСЂРёРјРµРЅСЏРµРј СЃРѕС…СЂР°РЅС‘РЅРЅС‹Рµ РіСЂРѕРјРєРѕСЃС‚Рё РїРѕСЃР»Рµ Р·Р°РіСЂСѓР·РєРё СЃС†РµРЅС‹/СЃРµР№РІР°
      applyAudioVolumes();
      // РїР°РЅРµР»СЊ Р°СЂРјРёРё РјРѕРіР»Р° РѕСЃС‚Р°С‚СЊСЃСЏ detached РїРѕСЃР»Рµ РѕС‡РёСЃС‚РєРё #scene-ui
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
      UI.toast('+' + n + ' Р°Р»РјР°Р·' + (n === 1 ? '' : (n < 5 ? 'Р°' : 'РѕРІ')), 'gem', '#i-gem');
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

