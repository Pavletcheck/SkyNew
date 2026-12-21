/* SkyNew — сцена клана: вкладки «Клан», «Чат», «Война», «Рейтинг».
 * Полноэкранная сцена Scenes('clan'); сервер — источник истины (Sky.Clan).
 * Публичный API: Sky.UI.openClan(view, opts) / closeClan() / _clanIsOpen(). */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  function icon(id) { return UI._icon ? UI._icon(id) : ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function escAttr(s) {
    return String(s == null ? '' : s).replace(/[\\"]/g, '\\$&');
  }
  function num(v, dflt) {
    const n = Number(v);
    return Number.isFinite(n) ? n : (dflt == null ? 0 : dflt);
  }
  function safeInt(v, dflt) {
    return Math.max(0, Math.floor(num(v, dflt == null ? 0 : dflt)));
  }
  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber)
      ? Sky.State.formatNumber(n || 0) : String(Math.floor(Number(n) || 0));
  }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* ignore */ }
  }
  function toast(text, kind, ic) {
    if (UI.toast) UI.toast(text, kind || 'bad', ic || '#i-x');
  }
  function clan() { return Sky.Clan || null; }
  function state() {
    const C = clan();
    return (C && typeof C.state === 'function' && C.state()) || null;
  }
  function roleLabel(r) {
    const C = clan();
    return C && C.roleLabel ? C.roleLabel(r) : r;
  }
  function errorText(code) {
    const C = clan();
    return C && C.errorText ? C.errorText(code) : 'Не удалось выполнить действие';
  }
  function dateTime(ms) {
    if (!ms) return '';
    try {
      return new Date(num(ms) + 3 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
    } catch (e) { return ''; }
  }
  function starString(v) {
    const n = Math.max(0, Math.min(3, Math.floor(num(v, 0))));
    let out = '';
    for (let i = 0; i < n; i++) out += '★';
    return out;
  }

  const TABS = [
    { id: 'home', label: 'Клан', icon: '#i-shield' },
    { id: 'chat', label: 'Чат', icon: '#i-people' },
    { id: 'war', label: 'Война', icon: '#i-swords' },
    { id: 'rating', label: 'Рейтинг', icon: '#i-cup' }
  ];
  const TAB_ORDER = ['home', 'chat', 'war', 'rating'];

  let sceneEl = null;
  let headEl = null;
  let bodyEl = null;
  let activeTab = 'home';
  let returnFrom = '';
  let refreshQueued = false;
  let pollTimer = null;
  let tickTimer = null;
  let busBound = false;
  let actionBusy = false;
  let lastBodyHTML = '';
  let lastHeadHTML = '';
  let lastChatSig = '';
  let ratingSeq = 0;
  let ratingPromise = null;
  let pendingConfirmFocus = false;
  let seasonEndedKey = '';
  let uiServerOffset = null;
  let lastStateRef = null;
  let warPrevWaiting = false;
  let warPrevMatched = false;
  let warNotifiedKey = '';
  let hudPrevDisplay = null;
  let chromeHidden = false;
  let historyPushed = false;
  let reopenPending = false;
  let docKeyBound = false;
  let swipeBound = false;
  let popBound = false;
  let touchStart = null;
  let resetScrollOnRender = false;
  const tabScroll = {};
  const ui = {
    createName: '', createTag: '', createDesc: '', createError: '',
    searchQ: '', searchLoading: false, searchError: '',
    applyClan: null, applyMsg: '', applyError: '', applied: {},
    chatText: '',
    editProfile: false,
    editName: '', editTag: '', editDesc: '',
    inviteName: '',
    memberQ: '',
    confirm: null,
    roster: null, rosterAuto: false,
    ratingLoading: false,
    ratingError: '',
    ratingStale: false,
    warError: '',
    actionError: '',
    donate: null, donateError: '',
    requestNotice: '',
    busyAct: '', focusDonate: false
  };

  function resetUi(preserveDrafts) {
    if (!preserveDrafts) {
      ui.createName = ''; ui.createTag = ''; ui.createDesc = '';
      ui.searchQ = '';
      ui.chatText = '';
      ui.applyMsg = '';
      ui.inviteName = '';
      ui.memberQ = '';
    }
    ui.createError = '';
    ui.searchLoading = false; ui.searchError = '';
    ui.applyClan = null; ui.applyError = ''; ui.applied = {};
    ui.editProfile = false;
    ui.editName = ''; ui.editTag = ''; ui.editDesc = '';
    ui.confirm = null;
    ui.roster = null; ui.rosterAuto = false;
    ui.ratingLoading = false;
    ui.ratingError = '';
    ui.ratingStale = false;
    ui.warError = '';
    ui.actionError = '';
    ui.donate = null; ui.donateError = '';
    ui.requestNotice = '';
    ui.busyAct = ''; ui.focusDonate = false;
    pendingConfirmFocus = false;
    warPrevWaiting = false; warPrevMatched = false; warNotifiedKey = '';
    seasonEndedKey = '';
  }

  function normalizeTab(view) {
    if (view === 'rating' || view === 'war' || view === 'chat') return view;
    return 'home';
  }

  /* ---------- статус загрузки/авторизации/ошибки клана ---------- */
  function authAvailable() {
    const C = clan();
    if (!C || typeof C.authAvailable !== 'function') return true;
    try { return !!C.authAvailable(); } catch (e) { return true; }
  }
  function clanLoading() {
    const C = clan();
    if (!C || typeof C.loading !== 'function') return false;
    try { return !!C.loading(); } catch (e) { return false; }
  }
  function clanError() {
    const C = clan();
    if (!C || typeof C.error !== 'function') return '';
    try { return String(C.error() || ''); } catch (e) { return ''; }
  }
  function clanLoaded() {
    const C = clan();
    if (!C || typeof C.loaded !== 'function') return !!state();
    try { return !!C.loaded(); } catch (e) { return !!state(); }
  }
  function syncOffset(st) {
    const C = clan();
    if (C && typeof C.serverOffset === 'function') {
      const o = Number(C.serverOffset());
      if (Number.isFinite(o)) { uiServerOffset = o; return; }
    }
    if (st && st !== lastStateRef) {
      lastStateRef = st;
      const n = Number(st.now);
      uiServerOffset = Number.isFinite(n) && n > 0 ? (Date.now() - n) : 0;
    }
  }
  function serverNow(st) {
    const C = clan();
    if (C && typeof C.now === 'function') {
      const n = Number(C.now());
      if (Number.isFinite(n)) return n;
    }
    if (uiServerOffset == null) syncOffset(st || state());
    return Date.now() - (uiServerOffset || 0);
  }

  /* ---------- стили ---------- */
  if (typeof UI._style === 'function') {
    UI._style('clan', [
      '/* Сцена клана */',
      '.clan-scene{position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden;',
      '  background:radial-gradient(900px 420px at 50% -10%,rgba(95,214,255,.18),transparent 62%),',
      '    radial-gradient(700px 420px at 100% 112%,rgba(255,207,87,.11),transparent 60%),',
      '    linear-gradient(180deg,#1b2946 0%,#14203a 48%,#0f1729 100%);',
      '  color:var(--text);isolation:isolate;touch-action:manipulation;}',
      '.clan-bg{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:0;}',
      '.clan-bg i{position:absolute;border-radius:50%;pointer-events:none;',
      '  background:radial-gradient(circle at 40% 35%,rgba(120,170,255,.20),rgba(120,170,255,0) 70%);',
      '  animation:cl-float 16s ease-in-out infinite alternate;}',
      '.clan-bg i:nth-child(1){width:240px;height:240px;left:-70px;top:10%;}',
      '.clan-bg i:nth-child(2){width:190px;height:190px;right:-50px;top:38%;animation-duration:21s;}',
      '.clan-bg i:nth-child(3){width:280px;height:280px;left:30%;bottom:-150px;animation-duration:26s;}',
      '@keyframes cl-float{from{transform:translate3d(0,0,0);}to{transform:translate3d(18px,-14px,0);}}',
      '.clan-head{position:relative;z-index:3;flex:none;width:100%;max-width:780px;margin:0 auto;display:flex;align-items:center;gap:8px;',
      '  padding:calc(8px + var(--safe-t)) calc(10px + env(safe-area-inset-right,0px)) 6px calc(10px + env(safe-area-inset-left,0px));}',
      '.clan-back{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:46px;min-width:46px;padding:0 10px;',
      '  border-radius:15px;border:2px solid var(--line);background:linear-gradient(180deg,#46588a,#2b3a5b);color:#f3f6ff;',
      '  font:inherit;font-size:13px;cursor:pointer;box-shadow:0 4px 0 rgba(0,0,0,.32);}',
      '.clan-back:active{transform:translateY(3px);box-shadow:0 1px 0 rgba(0,0,0,.32);}',
      '.clan-back-ic{font-size:26px;line-height:1;margin-top:-4px;font-weight:900;color:#ffe9a8;}',
      '.clan-back-lbl{white-space:nowrap;}',
      '.clan-head-txt{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px;padding:6px 12px;border-radius:16px;',
      '  border:1px solid rgba(255,255,255,.08);background:linear-gradient(180deg,rgba(48,66,104,.94),rgba(27,40,68,.94));',
      '  box-shadow:0 4px 0 rgba(0,0,0,.22),inset 0 1px 0 rgba(255,255,255,.06);}',
      '.clan-head-txt b{font-size:17px;line-height:1.15;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.clan-head-txt span{font-size:11px;font-weight:700;color:#b9c7e2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.clan-icon-btn{flex:none;width:46px;height:46px;min-width:46px;padding:0;border-radius:15px;border:2px solid var(--line);',
      '  background:linear-gradient(180deg,#46588a,#2b3a5b);display:flex;align-items:center;justify-content:center;cursor:pointer;',
      '  box-shadow:0 4px 0 rgba(0,0,0,.32);}',
      '.clan-icon-btn:active{transform:translateY(3px);box-shadow:0 1px 0 rgba(0,0,0,.32);}',
      '.clan-icon-btn svg{width:23px;height:23px;}',
      '.clan-body{position:relative;z-index:2;flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;',
      '  overscroll-behavior:contain;touch-action:pan-y;outline:none;scrollbar-width:thin;scrollbar-color:#4a5f8f transparent;',
      '  padding:0 calc(10px + env(safe-area-inset-right,0px)) calc(20px + var(--safe-b)) calc(10px + env(safe-area-inset-left,0px));}',
      '.clan-tabs{position:sticky;top:0;z-index:6;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;',
      '  max-width:760px;margin:0 auto;padding:8px 0 10px;',
      '  background:linear-gradient(180deg,rgba(20,31,54,.98) 72%,rgba(20,31,54,0));}',
      '.cl-tab{position:relative;min-height:52px;min-width:0;padding:4px 2px;border-radius:15px;border:2px solid rgba(15,23,41,.9);',
      '  background:linear-gradient(180deg,#2d3d61,#22304d);color:#b9c7e2;font:inherit;font-size:13px;font-weight:900;',
      '  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;cursor:pointer;',
      '  box-shadow:0 3px 0 rgba(0,0,0,.28);transition:transform .08s ease,background .15s ease,color .15s ease;}',
      '.cl-tab svg{width:20px;height:20px;flex:none;}',
      '.cl-tab > span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.cl-tab:active{transform:translateY(2px);}',
      '.cl-tab.on{background:linear-gradient(180deg,#ffe28a,var(--accent-2));color:#3a2a00;border-color:#ffe9a8;',
      '  box-shadow:0 4px 0 rgba(0,0,0,.3),0 0 18px rgba(255,207,87,.22);}',
      '.cl-tab-badge{position:absolute;top:3px;right:5px;display:inline-flex;align-items:center;justify-content:center;',
      '  min-width:18px;height:18px;padding:0 4px;border-radius:999px;background:#e5533d;color:#fff;font-size:11px;font-weight:900;',
      '  line-height:1;border:2px solid #1b2946;box-shadow:0 1px 3px rgba(0,0,0,.35);}',
      '.cl-tab-badge-dot{background:linear-gradient(180deg,#ffe28a,#ffb01f);color:#3a2a00;}',
      '.cl-panel{max-width:760px;margin:0 auto;animation:cl-panel-in .18s ease-out both;}',
      '@keyframes cl-panel-in{from{opacity:0;transform:translateY(6px);}to{opacity:1;transform:none;}}',
      '.cl-card{position:relative;border-radius:18px;border:1px solid rgba(255,255,255,.09);',
      '  background:linear-gradient(180deg,rgba(47,64,102,.88),rgba(28,41,69,.92));padding:12px;margin:0 0 10px;',
      '  overflow-wrap:anywhere;box-shadow:0 4px 0 rgba(0,0,0,.18),inset 0 1px 0 rgba(255,255,255,.05);}',
      '.cl-hero{background:linear-gradient(135deg,rgba(60,84,132,.94),rgba(28,43,76,.95) 62%);border-color:rgba(255,207,87,.26);}',
      '.cl-hero-desc{font-size:13px;line-height:1.35;color:#d7e2f7;margin:0 0 8px;white-space:pre-line;overflow-wrap:anywhere;}',
      '.cl-card h4{margin:0 0 8px;font-size:15px;color:#ffe9a8;display:flex;align-items:center;gap:7px;line-height:1.2;}',
      '.cl-card h4 svg{width:21px;height:21px;flex:none;}',
      '.cl-note{font-size:12.5px;color:#b9c7e2;line-height:1.4;margin:4px 0 7px;overflow-wrap:anywhere;}',
      '.cl-note b{color:#fff;}',
      '.cl-field{display:flex;flex-direction:column;gap:4px;margin:0 0 8px;}',
      '.cl-field label{font-size:12px;color:#b9c7e2;font-weight:800;line-height:1.25;}',
      '.cl-input,.cl-ta,.cl-sel{width:100%;box-sizing:border-box;border-radius:13px;border:2px solid rgba(15,23,41,.9);',
      '  background:rgba(8,14,27,.5);color:var(--text);font:inherit;font-size:16px;padding:9px 11px;min-height:46px;',
      '  box-shadow:inset 0 2px 5px rgba(0,0,0,.25);}',
      '.cl-ta{min-height:70px;resize:vertical;line-height:1.3;}',
      '.cl-input::placeholder,.cl-ta::placeholder{color:#7f90b0;}',
      '.cl-input:focus,.cl-ta:focus,.cl-sel:focus{outline:2px solid var(--accent);outline-offset:0;border-color:#ffe9a8;}',
      '.cl-row{display:flex;gap:7px;flex-wrap:wrap;align-items:center;}',
      '.cl-row .btn{min-height:46px;padding:6px 12px;font-size:14px;line-height:1.15;flex:1 1 auto;white-space:normal;',
      '  border-radius:14px;border-width:2px;box-shadow:0 3px 0 rgba(0,0,0,.28);}',
      '.cl-row .btn:active{transform:translateY(2px);box-shadow:0 1px 0 rgba(0,0,0,.28);}',
      '.cl-quick{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin-top:8px;}',
      '.cl-quick .btn{min-height:48px;padding:6px 8px;font-size:13.5px;}',
      '.cl-quick .btn svg{width:21px;height:21px;}',
      '.cl-intro{border-color:rgba(255,207,87,.28);background:linear-gradient(180deg,rgba(66,86,128,.9),rgba(30,45,78,.94));}',
      '.cl-create-check{display:flex;flex-direction:column;gap:4px;margin:0 0 8px;}',
      '.cl-check{display:flex;align-items:center;gap:6px;font-size:12.5px;color:#b9c7e2;margin:2px 0 7px;line-height:1.3;}',
      '.cl-create-check .cl-check{margin:0;padding:6px 9px;border-radius:11px;background:rgba(0,0,0,.2);}',
      '.cl-check.ok{color:#b8f7c4;} .cl-check.bad{color:#ffb3a8;}',
      '.cl-member{display:flex;gap:7px;align-items:center;padding:7px 8px;border-radius:13px;background:rgba(8,14,27,.28);',
      '  border:1px solid rgba(255,255,255,.05);margin:0 0 6px;flex-wrap:wrap;}',
      '.cl-member-main{flex:1 1 140px;min-width:0;line-height:1.2;overflow-wrap:anywhere;}',
      '.cl-member-main b{display:block;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.cl-member-main span{font-size:11px;color:#b9c7e2;overflow-wrap:anywhere;}',
      '.cl-member .btn{min-height:44px;padding:4px 9px;font-size:12.5px;flex:0 1 auto;}',
      '.cl-member-acts{display:flex;flex-wrap:wrap;gap:5px;flex:1 1 100%;}',
      '.cl-member-acts .btn{flex:1 1 auto;min-height:44px;}',
      '.cl-role{font-size:11px;font-weight:900;padding:2px 7px;border-radius:999px;background:rgba(255,207,87,.18);color:#ffe9a8;white-space:nowrap;}',
      '.cl-role.officer{background:rgba(127,183,255,.2);color:#cfe6ff;}',
      '.cl-role.leader{background:rgba(184,247,196,.18);color:#b8f7c4;}',
      '.cl-chip{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:999px;background:rgba(8,14,27,.36);',
      '  border:1px solid rgba(255,255,255,.07);color:#cfe0ff;font-size:12px;font-weight:800;line-height:1.2;}',
      '.cl-chat{min-height:120px;max-height:min(42vh,280px);overflow-y:auto;display:flex;flex-direction:column;gap:6px;margin:0 0 8px;padding:6px;',
      '  border-radius:14px;background:rgba(8,14,27,.36);border:1px solid rgba(255,255,255,.05);overscroll-behavior:contain;}',
      '.cl-msg{font-size:13px;line-height:1.3;overflow-wrap:anywhere;padding:5px 7px;border-radius:10px;background:rgba(47,64,102,.45);}',
      '.cl-msg b{color:#ffe9a8;font-size:12.5px;}',
      '.cl-msg small{color:#93a5c6;font-size:11px;margin-left:4px;}',
      '.cl-msg.cl-req{border-radius:12px;background:rgba(255,207,87,.1);border:1px solid rgba(255,207,87,.28);padding:6px 7px;}',
      '.cl-msg.cl-req .btn{min-height:44px;padding:4px 9px;font-size:12.5px;margin-top:5px;}',
      '.cl-req-pin{display:flex;flex-direction:column;gap:6px;margin:0 0 8px;padding:8px;border-radius:14px;',
      '  background:linear-gradient(180deg,rgba(255,207,87,.13),rgba(255,207,87,.06));border:2px solid rgba(255,207,87,.38);}',
      '.cl-req-pin-title{font-size:13px;font-weight:900;color:#ffe9a8;line-height:1.2;}',
      '.cl-req-pin-item .cl-note{margin:2px 0 4px;}',
      '.cl-empty{font-size:13px;color:#b9c7e2;text-align:center;padding:14px 8px;line-height:1.35;overflow-wrap:anywhere;}',
      '.cl-empty svg{width:22px;height:22px;vertical-align:middle;margin-right:4px;}',
      '.cl-card > .cl-empty:first-child{display:flex;flex-direction:column;align-items:center;gap:6px;}',
      '.cl-list-row{display:flex;gap:7px;align-items:center;padding:8px 9px;border-radius:13px;background:rgba(8,14,27,.28);',
      '  border:1px solid rgba(255,255,255,.05);margin:0 0 6px;flex-wrap:wrap;}',
      '.cl-list-row.me{border:2px solid rgba(255,207,87,.48);background:rgba(255,207,87,.08);}',
      '.cl-list-row .btn{min-height:44px;padding:4px 9px;font-size:12.5px;flex:0 1 auto;white-space:normal;}',
      '.cl-rank{width:32px;text-align:center;font-weight:900;color:#ffe9a8;flex:none;font-size:14px;}',
      '.cl-list-main{flex:1 1 130px;min-width:0;line-height:1.25;overflow-wrap:anywhere;}',
      '.cl-list-main b{font-size:14px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.cl-list-main span{font-size:11.5px;color:#b9c7e2;overflow-wrap:anywhere;line-height:1.3;}',
      '.cl-score{font-size:20px;font-weight:900;color:#fff;text-align:center;margin:4px 0 8px;overflow-wrap:anywhere;line-height:1.2;}',
      '.cl-score small{display:block;font-size:11px;color:#b9c7e2;font-weight:700;margin-top:3px;}',
      '.cl-defender{display:flex;gap:8px;align-items:center;padding:8px 9px;border-radius:13px;background:rgba(8,14,27,.28);',
      '  border:1px solid rgba(255,255,255,.05);margin:0 0 6px;flex-wrap:wrap;}',
      '.cl-defender .cl-def-main{flex:1 1 130px;min-width:0;line-height:1.25;overflow-wrap:anywhere;}',
      '.cl-defender b{display:block;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.cl-defender small{font-size:11px;color:#b9c7e2;overflow-wrap:anywhere;}',
      '.cl-defender .btn{min-height:44px;padding:4px 11px;font-size:13px;flex:0 1 auto;white-space:normal;}',
      '.cl-ok{color:#b8f7c4;font-size:13px;line-height:1.35;overflow-wrap:anywhere;}',
      '.cl-bad{color:#ffb3a8;font-size:13px;line-height:1.35;overflow-wrap:anywhere;}',
      '.cl-confirm{border-radius:15px;border:2px solid rgba(255,154,136,.55);background:linear-gradient(180deg,rgba(229,83,61,.22),rgba(229,83,61,.12));',
      '  padding:10px;margin:0 0 10px;scroll-margin-top:76px;box-shadow:0 4px 0 rgba(0,0,0,.18);}',
      '.cl-confirm p{margin:0 0 8px;font-size:13.5px;line-height:1.35;overflow-wrap:anywhere;}',
      '.cl-roster{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px;max-height:230px;overflow-y:auto;margin:0 0 8px;',
      '  padding:2px;overscroll-behavior:contain;}',
      '.cl-roster label{display:flex;align-items:center;gap:6px;padding:7px 8px;border-radius:11px;background:rgba(8,14,27,.3);',
      '  border:1px solid rgba(255,255,255,.05);font-size:12.5px;line-height:1.15;min-width:0;min-height:44px;cursor:pointer;}',
      '.cl-roster input{flex:none;width:22px;height:22px;accent-color:#ffcf57;}',
      '.cl-roster span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.cl-log{max-height:150px;overflow-y:auto;font-size:12px;color:#cdd8ee;line-height:1.45;overflow-wrap:anywhere;overscroll-behavior:contain;}',
      '.cl-group-title{font-size:11.5px;font-weight:900;letter-spacing:.2px;color:#ffe9a8;margin:8px 0 5px;text-transform:none;}',
      '.cl-group-title:first-child{margin-top:0;}',
      '.cl-offline{border-color:rgba(255,179,168,.35);background:linear-gradient(180deg,rgba(90,50,60,.55),rgba(40,34,58,.9));}',
      '.cl-war-lock{border-radius:11px;background:rgba(229,83,61,.14);border:1px solid rgba(255,154,136,.35);padding:7px 9px;}',
      '.cl-attack-banner{border-radius:11px;background:rgba(255,207,87,.1);border:1px solid rgba(255,207,87,.25);padding:7px 9px;}',
      '.cl-why{display:flex;flex-direction:column;gap:4px;}',
      '.cl-why-row{display:flex;gap:8px;align-items:flex-start;font-size:12.5px;line-height:1.4;color:#cfdcf5;}',
      '.cl-why-row b{flex:none;min-width:22px;text-align:center;color:#ffe9a8;}',
      '.cl-tag{display:inline-flex;align-items:center;justify-content:center;padding:2px 6px;border-radius:7px;background:rgba(255,207,87,.16);color:#ffe9a8;font-size:11px;font-weight:900;}',
      '.cl-player-card{display:flex;gap:8px;align-items:center;padding:8px;border-radius:12px;background:rgba(8,14,27,.28);margin:0 0 6px;}',
      '.cl-player-card.me{border:2px solid rgba(255,207,87,.45);}',
      '.cl-rating-help{line-height:1.45;}',
      '.cl-my-rating{padding:7px 9px;border-radius:11px;background:rgba(255,207,87,.1);border:1px solid rgba(255,207,87,.28);color:#ffe9a8;}',
      '/* Карточка клана в «Прогрессе» */',
      '.pg-clan-card{border-radius:16px;border:2px solid rgba(255,255,255,.1);background:rgba(0,0,0,.22);padding:10px;margin:0 0 10px;}',
      '.pg-clan-head{display:flex;align-items:center;gap:8px;margin-bottom:8px;min-width:0;}',
      '.pg-clan-head > svg{width:28px;height:28px;flex:none;}',
      '.pg-clan-txt{flex:1;min-width:0;line-height:1.2;}',
      '.pg-clan-txt b{display:block;font-size:15px;color:#ffe9a8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.pg-clan-txt span{display:block;font-size:12px;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.pg-clan-badges{display:flex;flex-direction:column;gap:4px;align-items:flex-end;flex:none;}',
      '.pg-clan-badge{flex:none;font-size:11px;font-weight:900;padding:3px 7px;border-radius:999px;background:rgba(255,207,87,.18);color:#ffe9a8;}',
      '.pg-clan-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;}',
      '.pg-clan-actions .btn{min-height:46px;padding:4px 8px;font-size:13px;line-height:1.1;gap:5px;}',
      '.pg-clan-actions svg{width:20px;height:20px;flex:none;}',
      '/* Анимации: уважаем системную настройку «уменьшить движение» */',
      '@media (prefers-reduced-motion: reduce){',
      '  .clan-scene *,.clan-scene *::before,.clan-scene *::after{animation:none !important;transition:none !important;}',
      '}',
      '@media (max-width:380px){',
      '  .clan-head{gap:6px;}',
      '  .clan-back{padding:0 8px;font-size:12px;}',
      '  .clan-back-lbl{display:none;}',
      '  .clan-head-txt{padding:5px 9px;} .clan-head-txt b{font-size:15px;} .clan-head-txt span{font-size:10px;}',
      '  .cl-tabs{gap:4px;} .cl-tab{min-height:50px;font-size:11px;padding:4px 1px;border-radius:13px;}',
      '  .cl-tab svg{width:18px;height:18px;}',
      '  .cl-row .btn{font-size:12.5px;padding:5px 9px;}',
      '  .cl-list-row .btn,.cl-member .btn{font-size:12px;padding:4px 8px;}',
      '  .cl-list-main{flex-basis:100%;}',
      '  .cl-quick{grid-template-columns:1fr;}',
      '  .cl-card{padding:10px;}',
      '}',
      '@media (min-width:760px){',
      '  .clan-head{padding-top:calc(12px + var(--safe-t));}',
      '  .cl-card{padding:14px;}',
      '  .cl-tab{font-size:14px;min-height:56px;}',
      '}'
    ].join('\n'));
  }

  /* ---------- запросы к серверу ---------- */
  function requestRefresh(force) {
    const C = clan();
    if (!C || typeof C.refresh !== 'function') return Promise.resolve(null);
    return Promise.resolve(C.refresh({ force: !!force })).then(function (res) {
      scheduleRender();
      return res;
    }, function () { scheduleRender(); return null; });
  }
  function requestRating(force) {
    const C = clan();
    if (!C || typeof C.rating !== 'function') return Promise.resolve(null);
    if (ratingPromise && !force) return ratingPromise;
    const seq = ++ratingSeq;
    ui.ratingLoading = true;
    scheduleRender();
    let p;
    try {
      p = Promise.resolve(C.rating(!!force));
    } catch (e) {
      p = Promise.resolve({ ok: false, error: 'error' });
    }
    const done = function (res) {
      if (seq !== ratingSeq) return res;
      ui.ratingLoading = false;
      ratingPromise = null;
      if (!res || res.ok !== true) {
        ui.ratingError = errorText((res && res.error) || 'error');
        ui.ratingStale = !!(res && res.stale) || !!(res && (res.offline || res.error === 'offline'));
      } else {
        ui.ratingError = '';
        ui.ratingStale = !!res.stale;
      }
      scheduleRender();
      return res;
    };
    p = p.then(done, function () {
      if (seq !== ratingSeq) return null;
      ui.ratingLoading = false;
      ratingPromise = null;
      ui.ratingError = errorText('offline');
      ui.ratingStale = true;
      scheduleRender();
      return null;
    });
    ratingPromise = p;
    return p;
  }

  function scheduleRender() {
    if (refreshQueued) return;
    if (!sceneEl || sceneEl.isConnected === false || !bodyEl) return;
    refreshQueued = true;
    const run = function () {
      refreshQueued = false;
      if (!sceneEl || sceneEl.isConnected === false || !bodyEl) return;
      renderBody();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 30);
  }

  /* ---------- шапка и вкладки ---------- */
  function headerHTML() {
    const st = state();
    let title = 'Клан';
    let sub = 'Небесные кланы';
    if (st && st.clan) {
      const c = st.clan;
      title = '[' + esc(c.tag) + '] ' + esc(c.name);
      const members = Array.isArray(c.members) ? c.members.length : safeInt(c.members, 0);
      sub = esc(roleLabel(st.role)) + ' · ' + fmt(members) + '/' + fmt(safeInt(c.maxMembers, 100)) +
        ' · Рейтинг ' + fmt(c.rating);
      const ratingInfo = st.rating && typeof st.rating === 'object' ? st.rating : null;
      if (ratingInfo) sub += ' · #' + fmt(safeInt(ratingInfo.rank, 0));
    } else if (!authAvailable()) {
      sub = 'Войди в облако, чтобы открыть клан';
    } else if (clanLoading() || (!clanLoaded() && !clanError())) {
      sub = 'Загружаем данные клана…';
    } else if (st && Array.isArray(st.invites) && st.invites.length) {
      sub = 'Приглашения в кланы: ' + fmt(st.invites.length);
    } else if (st) {
      sub = 'Найди клан или создай свой';
    }
    return '<button type="button" class="clan-back" data-clan-act="back" data-focus-key="clan-back" aria-label="Назад" title="Назад">' +
      '<span class="clan-back-ic" aria-hidden="true">‹</span><span class="clan-back-lbl">Назад</span></button>' +
      '<div class="clan-head-txt"><b>' + title + '</b><span>' + sub + '</span></div>' +
      '<button type="button" class="clan-icon-btn" data-clan-act="refresh-all" data-focus-key="clan-head-refresh" aria-label="Обновить" title="Обновить">' +
      '<span aria-hidden="true" style="font-size:25px;line-height:1;font-weight:900;color:#ffe9a8;">↻</span></button>';
  }

  function tabBadges(st) {
    const out = { home: null, chat: null, war: null, rating: null };
    try {
      if (st && st.clan && st.can && st.can.manage && Array.isArray(st.applications) && st.applications.length) {
        out.home = { n: st.applications.length, label: 'Заявки: ' + st.applications.length };
      } else if (st && !st.clan && Array.isArray(st.invites) && st.invites.length) {
        out.home = { n: st.invites.length, label: 'Приглашения: ' + st.invites.length };
      }
      if (st && st.clan && Array.isArray(st.chat)) {
        let incoming = 0;
        for (let i = 0; i < st.chat.length; i++) {
          const m = st.chat[i];
          if (m && m.kind === 'request' && m.open && !m.mine) incoming++;
        }
        if (incoming > 0) out.chat = { n: incoming, label: 'Запросы подкрепления: ' + incoming };
      }
      if (st && st.clan && st.war) {
        const w = st.war;
        if (w.matched && w.match && !w.match.finalized) out.war = { dot: true, label: 'Война идёт' };
        else if (w.waiting && !w.matched) out.war = { dot: true, label: 'Ждём соперника' };
        else if (st.lastWar && !st.lastWarSeen) out.war = { dot: true, label: 'Новый итог войны' };
      }
    } catch (e) { /* ignore */ }
    return out;
  }

  function tabsHTML() {
    const st = state();
    const badges = tabBadges(st);
    return '<div class="clan-tabs" role="tablist" aria-label="Разделы клана">' + TABS.map(function (t) {
      const on = activeTab === t.id;
      const b = badges[t.id];
      let aria = t.id === 'war' ? 'Война кланов' : t.label;
      let badge = '';
      if (b) {
        if (b.n > 0) {
          aria += ', ' + b.label;
          badge = '<span class="cl-tab-badge" aria-label="' + escAttr(b.label) + '">' + fmt(b.n) + '</span>';
        } else if (b.dot) {
          aria += ', ' + b.label;
          badge = '<span class="cl-tab-badge cl-tab-badge-dot" aria-label="' + escAttr(b.label) + '">!</span>';
        }
      }
      return '<button type="button" class="cl-tab' + (on ? ' on' : '') + '" role="tab" id="cl-tab-' + t.id + '"' +
        ' aria-label="' + escAttr(aria) + '" aria-selected="' + (on ? 'true' : 'false') + '" aria-controls="cl-panel" tabindex="' + (on ? '0' : '-1') + '"' +
        ' data-clan-tab="' + t.id + '" data-focus-key="cl-tab-' + t.id + '">' +
        icon(t.icon) + '<span>' + t.label + '</span>' + badge + '</button>';
    }).join('') + '</div>';
  }

  function loadingHTML() {
    return '<div class="cl-card"><div class="cl-empty">' + icon('clock') +
      '<div>Загружаем клан…</div></div></div>';
  }

  function retryButtonHTML(label) {
    return '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="refresh-all" data-focus-key="clan-retry">' +
      esc(label || 'Повторить') + '</button></div>';
  }

  function createRequirements() {
    let th = 0;
    let gems = 0;
    let known = false;
    try {
      const S = Sky.State || {};
      const g = S.game || {};
      if (typeof S.thLevel === 'function') {
        th = safeInt(S.thLevel(), 0);
        known = true;
      } else if (Array.isArray(g.buildings)) {
        const cit = g.buildings.find(function (b) { return b && b.type === 'citadel'; });
        th = cit ? safeInt(cit.level, 0) : 0;
        known = true;
      }
      if (typeof S.amount === 'function') {
        gems = safeInt(S.amount('gems'), 0);
        known = true;
      } else if (g.resources) {
        gems = safeInt(g.resources.gems, 0);
        known = true;
      }
    } catch (e) { /* ignore */ }
    const thOk = th >= 4;
    const gemsOk = gems >= 50;
    return {
      known: known, th: th, gems: gems, thOk: thOk, gemsOk: gemsOk,
      ok: thOk && gemsOk
    };
  }
  function createChecklistHTML() {
    const req = createRequirements();
    if (!req.known) return '';
    return '<div class="cl-create-check">' +
      '<div class="cl-check ' + (req.thOk ? 'ok' : 'bad') + '">' + (req.thOk
        ? 'Цитадель 4 — готово'
        : 'Цитадель 4 — у тебя Цитадель ' + fmt(req.th)) + '</div>' +
      '<div class="cl-check ' + (req.gemsOk ? 'ok' : 'bad') + '">' + (req.gemsOk
        ? '50 алмазов — хватает'
        : '50 алмазов — у тебя ' + fmt(req.gems) + ', не хватает ' + fmt(50 - req.gems)) + '</div>' +
      '</div>';
  }
  function createMissingText(req) {
    const parts = [];
    if (!req.thOk) parts.push('Цитадель 4');
    if (!req.gemsOk) parts.push(fmt(50 - req.gems) + ' алмазов');
    return parts.join(' и ');
  }

  function chatTime(ms, nowMs) {
    const s = dateTime(ms);
    if (!s) return '';
    const now = dateTime(nowMs || Date.now());
    if (now && s.slice(0, 10) === now.slice(0, 10)) return s.slice(11);
    return s.slice(8, 10) + '.' + s.slice(5, 7) + ' ' + s.slice(11);
  }

  function statusCardHTML(kind) {
    if (!authAvailable()) {
      const homeBtn = kind === 'war' || kind === 'chat'
        ? '<div class="cl-row"><button type="button" class="btn btn-dark" data-clan-tab="home" data-focus-key="clan-auth-home">Найти клан или создать</button></div>'
        : '';
      return '<div class="cl-card"><div class="cl-empty">' + icon('lock') +
        '<div>Кланы и войны сохраняются в облаке. Войди в облако в игре, затем нажми «Проверить снова».</div></div>' +
        retryButtonHTML('Проверить снова') + homeBtn + '</div>';
    }
    const errCode = clanError();
    if (!errCode && clanLoading()) return loadingHTML();
    if (!errCode && !clanLoaded()) return loadingHTML();
    if (!errCode) return loadingHTML();
    return '<div class="cl-card">' +
      '<div class="cl-bad">' + esc(errorText(errCode)) + '</div>' +
      '<div class="cl-note">Не удалось загрузить данные клана.</div>' +
      retryButtonHTML('Повторить') + '</div>';
  }

  function invitesHTML(st) {
    const list = Array.isArray(st.invites) ? st.invites : [];
    if (!list.length) return '';
    return '<div class="cl-card cl-invites"><h4>' + icon('gift') + 'Приглашения в кланы (' + list.length + ')</h4>' +
      list.map(function (inv) {
        const c = inv.clan || {};
        return '<div class="cl-list-row"><div class="cl-list-main"><b>[' + esc(c.tag) + '] ' + esc(c.name) + '</b>' +
          '<span>' + safeInt(c.members, 0) + '/' + safeInt(c.maxMembers, 100) + ' · рейтинг ' + fmt(c.rating) +
          (c.description ? ' · ' + esc(c.description) : '') + '</span></div>' +
          '<button type="button" class="btn btn-green" data-clan-act="invite-accept" data-invite="' + esc(inv.id) + '" data-focus-key="cl-invite-accept-' + esc(inv.id) + '">Вступить</button>' +
          '<button type="button" class="btn btn-dark" data-clan-act="invite-decline" data-invite="' + esc(inv.id) + '" data-focus-key="cl-invite-decline-' + esc(inv.id) + '">Отклонить</button>' +
          '</div>';
      }).join('') + '</div>';
  }

  function noClanHTML(st) {
    const searching = ui.searchLoading;
    const C = clan();
    const last = C && C.lastSearch ? C.lastSearch() : null;
    const results = last && last.clans ? last.clans : [];
    let resultsHTML = '';
    if (ui.searchError) {
      resultsHTML = '<div class="cl-bad">' + esc(ui.searchError) + '</div>';
    } else if (searching) {
      resultsHTML = '<div class="cl-empty">Ищем кланы…</div>';
    } else if (last) {
      const qLabel = last.q != null && String(last.q) !== '' ? String(last.q) : String(ui.searchQ || '').trim();
      if (qLabel) {
        resultsHTML += '<div class="cl-note">Результаты по запросу «' + esc(qLabel) + '»</div>';
      }
      if (!results.length) {
        resultsHTML += '<div class="cl-empty">Кланы не найдены. Попробуй другой запрос или создай свой клан.</div>';
      } else {
        let selectedClan = null;
        resultsHTML += results.map(function (c) {
          const applying = ui.applyClan === c.id;
          const full = safeInt(c.members, 0) >= safeInt(c.maxMembers, 100);
          const sent = !!ui.applied[c.id];
          let label = 'Вступить';
          let disabled = false;
          if (full) { disabled = true; label = 'Мест нет'; }
          else if (sent) { disabled = true; label = 'Заявка отправлена'; }
          else if (applying) { disabled = true; label = 'Выбрано'; }
          if (applying && !full && !sent) selectedClan = c;
          return '<div class="cl-list-row">' +
            '<div class="cl-list-main"><b>[' + esc(c.tag) + '] ' + esc(c.name) + '</b>' +
            '<span>' + safeInt(c.members, 0) + '/' + safeInt(c.maxMembers, 100) + ' участников · рейтинг ' + fmt(c.rating) +
            ' · очки сезона ' + fmt(c.seasonPoints || 0) + '</span>' +
            (c.description ? '<span> ' + esc(c.description) + '</span>' : '') + '</div>' +
            '<button type="button" class="btn btn-green" data-clan-act="pick-apply" data-clan-id="' + esc(c.id) + '"' +
            ' data-focus-key="cl-pick-apply-' + esc(c.id) + '"' +
            (disabled ? ' disabled' : '') + '>' + esc(label) + '</button>' +
            '</div>';
        }).join('');
        if (selectedClan) {
          const sending = ui.busyAct === 'apply-send';
          resultsHTML += '<div class="cl-card cl-apply-form">' +
            '<h4>' + icon('people') + 'Заявка в [' + esc(selectedClan.tag) + '] ' + esc(selectedClan.name) + '</h4>' +
            '<div class="cl-field"><label for="cl-apply-msg">Сообщение лидеру (необязательно)</label>' +
            '<textarea id="cl-apply-msg" class="cl-ta" maxlength="140" data-clan-input="applyMsg" data-focus-key="cl-apply-msg" placeholder="Например: играю каждый день, готов воевать">' +
            esc(ui.applyMsg) + '</textarea></div>' +
            (ui.applyError ? '<div class="cl-bad">' + esc(ui.applyError) + '</div>' : '') +
            '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="apply-send" data-clan-id="' + esc(selectedClan.id) + '" data-focus-key="cl-apply-send"' +
            (sending || actionBusy ? ' disabled' : '') + '>' + (sending ? 'Отправляем…' : 'Отправить заявку') + '</button>' +
            '<button type="button" class="btn btn-dark" data-clan-act="apply-cancel" data-focus-key="cl-apply-cancel">Отмена</button></div></div>';
        }
      }
    }
    const now = C && typeof C.now === 'function' ? C.now() : Date.now();
    const cooldownUntil = safeInt(st && st.cooldownUntil, 0);
    const cooldownLeft = cooldownUntil - now;
    const cooldownHTML = cooldownLeft > 0
      ? '<div class="cl-note cl-bad">После выхода из клана вступить или создать клан можно будет через ' +
        esc(C && C.formatLeft ? C.formatLeft(cooldownLeft) : '') + '.</div>'
      : '';
    const createBusy = ui.busyAct === 'create';
    return invitesHTML(st) +
      '<div class="cl-card cl-intro">' +
      '  <h4>' + icon('shield') + 'Как вступить в клан:</h4>' +
      '  <div class="cl-note">• Найти клан — доступно сразу.<br>• Создать свой клан — нужна Цитадель 4 и 50 алмазов.<br>' +
      '    Чат, подкрепления и Казна войны находятся в Небесной крепости. Построй её: «Строить» → «Армия» → «Небесная крепость» (Цитадель 2).</div>' +
      cooldownHTML +
      '</div>' +
      '<div class="cl-card cl-search-card">' +
      '  <h4>' + icon('people') + 'Найти клан</h4>' +
      '  <div class="cl-note">Вступление — по заявке. Лидер или офицер рассмотрит её и примет решение. Можно отправить заявки в несколько кланов — до 3 одновременно.</div>' +
      '  <div class="cl-field"><label for="cl-search">Название или тег</label>' +
      '    <div class="cl-row"><input id="cl-search" class="cl-input" maxlength="40" data-clan-input="searchQ" data-focus-key="cl-search" value="' + esc(ui.searchQ) + '" placeholder="Например, WOLF" style="flex:1 1 160px">' +
      '    <button type="button" class="btn" data-clan-act="search" data-focus-key="cl-search-btn"' + (searching ? ' disabled' : '') + '>' + (searching ? 'Ищем…' : 'Найти') + '</button></div></div>' +
      resultsHTML +
      '</div>' +
      confirmHTML() +
      '<div class="cl-card cl-create-card">' +
      '  <h4>' + icon('plus') + 'Создать клан</h4>' +
      '  <div class="cl-note">Нужна Цитадель 4 и 50 алмазов. Ты станешь лидером и сможешь принимать заявки, назначать офицеров и вести клан в сезонные войны.</div>' +
      createChecklistHTML() +
      '  <div class="cl-field"><label for="cl-name">Название (3–24): буквы, цифры, пробел, дефис</label>' +
      '    <input id="cl-name" class="cl-input" maxlength="24" data-clan-input="createName" data-focus-key="cl-name" value="' + esc(ui.createName) + '" placeholder="Небесные Волки"></div>' +
      '  <div class="cl-field"><label for="cl-tag">Тег (2–5): буквы или цифры</label>' +
      '    <input id="cl-tag" class="cl-input" maxlength="5" data-clan-input="createTag" data-focus-key="cl-tag" value="' + esc(ui.createTag) + '" placeholder="WOLF" autocapitalize="characters" spellcheck="false"></div>' +
      '  <div class="cl-field"><label for="cl-desc">Описание для игроков (до 160, необязательно)</label>' +
      '    <textarea id="cl-desc" class="cl-ta" maxlength="160" data-clan-input="createDesc" data-focus-key="cl-desc" placeholder="О клане, правила, планы на войны">' + esc(ui.createDesc) + '</textarea></div>' +
      (ui.createError ? '<div class="cl-bad cl-create-error">' + esc(ui.createError) + '</div>' : '') +
      '  <div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="create" data-focus-key="cl-create"' +
      (createBusy || actionBusy ? ' disabled' : '') + '>' + (createBusy ? 'Создаём…' : 'Создать клан') + '</button></div>' +
      '</div>';
  }

  function applicationsHTML(st) {
    if (!st.can || !st.can.manage) return '';
    const apps = Array.isArray(st.applications) ? st.applications : [];
    if (!apps.length) return '';
    return '<div class="cl-card cl-apps"><h4>' + icon('people') + 'Заявки (' + apps.length + ')</h4>' +
      apps.map(function (a) {
        return '<div class="cl-member"><div class="cl-member-main"><b>' + esc(a.name) + '</b>' +
          (a.message ? '<span>' + esc(a.message) + '</span>' : '<span>без сообщения</span>') + '</div>' +
          '<div class="cl-member-acts">' +
          '<button type="button" class="btn btn-green" data-clan-act="accept" data-app="' + esc(a.id) + '" data-focus-key="cl-app-accept-' + esc(a.id) + '">Принять</button>' +
          '<button type="button" class="btn btn-red" data-clan-act="reject" data-app="' + esc(a.id) + '" data-focus-key="cl-app-reject-' + esc(a.id) + '">Отклонить</button>' +
          '</div></div>';
      }).join('') + '</div>';
  }

  function chatRequestById(st, id) {
    const msgs = st && Array.isArray(st.chat) ? st.chat : [];
    const key = String(id == null ? '' : id);
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (m && m.kind === 'request' && String(m.id == null ? '' : m.id) === key) return m;
    }
    return null;
  }
  function openRequestById(st, id) {
    const m = chatRequestById(st, id);
    if (!m || !m.open || m.mine) return null;
    return m;
  }
  function myOpenRequest(st) {
    const msgs = st && Array.isArray(st.chat) ? st.chat : [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (m && m.kind === 'request' && m.mine && m.open) return m;
    }
    return null;
  }
  function availableDonateUnits() {
    const units = (Sky.Data && Sky.Data.units) || {};
    const army = (Sky.State && Sky.State.game && Sky.State.game.army) || {};
    const out = [];
    Object.keys(army).forEach(function (id) {
      const count = safeInt(army[id], 0);
      const def = units[id];
      if (count <= 0 || !def) return;
      if (def.kind && def.kind !== 'troop') return;
      out.push({
        id: id,
        name: def.name || id,
        count: count,
        housing: Math.max(1, safeInt(def.housing, 1) || 1)
      });
    });
    return out;
  }
  function requestRoleHTML(m) {
    return (m.role === 'leader' || m.role === 'officer')
      ? ' <span class="cl-role ' + esc(m.role) + '">' + esc(roleLabel(m.role)) + '</span>' : '';
  }
  function requestMessageHTML(m, now) {
    const role = requestRoleHTML(m);
    const id = String(m.id == null ? '' : m.id);
    let actions = '';
    if (m.open) {
      const remaining = safeInt(m.remaining, 0);
      actions = '<div class="cl-note">Свободно мест: ' + fmt(remaining) + '</div>';
      if (m.mine) {
        actions += '<button type="button" class="btn btn-dark" data-clan-act="reinforce-cancel" data-request="' + esc(id) +
          '" data-focus-key="cl-reinforce-cancel-' + esc(id) + '"' + (actionBusy ? ' disabled' : '') + '>' +
          (ui.busyAct === 'reinforce-cancel' ? 'Отправляем…' : 'Отменить запрос') + '</button>';
      } else {
        actions += '<button type="button" class="btn btn-green" data-clan-act="reinforce-donate" data-request="' + esc(id) +
          '" data-focus-key="cl-reinforce-donate-' + esc(id) + '"' + (remaining <= 0 || actionBusy ? ' disabled' : '') +
          '>Отправить войска</button>';
      }
    } else {
      actions = '<div class="cl-note">Запрос закрыт</div>';
    }
    return '<div class="cl-msg cl-req"><b>' + esc(m.name) + '</b>' + role + (m.text ? ': ' + esc(m.text) : '') +
      '<small>' + esc(chatTime(m.at, now)) + '</small>' + actions + '</div>';
  }
  function pinnedRequestHTML(m, now, isMine) {
    const role = requestRoleHTML(m);
    const id = String(m.id == null ? '' : m.id);
    const remaining = safeInt(m.remaining, 0);
    if (isMine) {
      return '<div class="cl-req-pin-item"><div class="cl-msg cl-req"><b>Твой запрос открыт</b>' + role +
        (m.text ? ': ' + esc(m.text) : '') + '<small>' + esc(chatTime(m.at, now)) + '</small>' +
        '<div class="cl-note">Свободно мест: ' + fmt(remaining) + '</div>' +
        '<button type="button" class="btn btn-dark" data-clan-act="reinforce-cancel" data-request="' + esc(id) +
        '" data-focus-key="cl-reinforce-cancel-' + esc(id) + '"' + (actionBusy ? ' disabled' : '') + '>' +
        (ui.busyAct === 'reinforce-cancel' ? 'Отправляем…' : 'Отменить запрос') + '</button></div></div>';
    }
    return '<div class="cl-req-pin-item"><div class="cl-msg cl-req"><b>' + esc(m.name) + '</b>' + role +
      (m.text ? ': ' + esc(m.text) : '') + '<small>' + esc(chatTime(m.at, now)) + '</small>' +
      '<div class="cl-note">Свободно мест: ' + fmt(remaining) + '</div>' +
      '<button type="button" class="btn btn-green" data-clan-act="reinforce-donate" data-request="' + esc(id) +
      '" data-focus-key="cl-reinforce-donate-' + esc(id) + '"' + (remaining <= 0 || actionBusy ? ' disabled' : '') +
      '>Отправить войска</button></div></div>';
  }

  function donateContext(st) {
    const d = ui.donate;
    if (!d || !d.requestId) return null;
    const req = openRequestById(st, d.requestId);
    if (!req) return null;
    const remaining = safeInt(req.remaining, 0);
    const avail = availableDonateUnits();
    if (!avail.length) return { req: req, remaining: remaining, avail: avail, unit: null, maxCount: 0, count: 0 };
    let selected = d.unitId && avail.some(function (u) { return u.id === d.unitId; }) ? d.unitId : avail[0].id;
    d.unitId = selected;
    const unit = avail.find(function (u) { return u.id === selected; }) || avail[0];
    const maxCount = Math.max(0, Math.min(unit.count, Math.floor(remaining / unit.housing)));
    let raw = d.count == null || d.count === '' ? 1 : safeInt(d.count, 0);
    if (raw < 1) raw = 1;
    const count = maxCount < 1 ? 0 : Math.max(1, Math.min(raw, maxCount));
    if (maxCount >= 1 && d.count != null && d.count !== '' && safeInt(d.count, 0) !== count) {
      d.count = String(count);
    } else if ((d.count == null || d.count === '') && maxCount >= 1) {
      d.count = String(count);
    }
    return { req: req, remaining: remaining, avail: avail, unit: unit, maxCount: maxCount, count: count };
  }
  function donateNoteText(ctx) {
    if (!ctx || !ctx.unit) return '';
    const need = ctx.count * ctx.unit.housing;
    const left = Math.max(0, ctx.unit.count - ctx.count);
    return 'У ' + ctx.req.name + ' свободно ' + fmt(ctx.remaining) + ' мест. Выбрано: ' + ctx.unit.name +
      ' ×' + fmt(ctx.count) + ' · нужно ' + fmt(need) + ' мест. Максимум: ' + fmt(ctx.maxCount) +
      '. После отправки в твоей армии останется ' + fmt(left) + '.';
  }
  function donateButtonText(ctx) {
    if (ui.busyAct === 'donate-send') return 'Отправляем…';
    if (!ctx || !ctx.unit) return 'Отправить';
    return 'Отправить: ' + ctx.unit.name + ' ×' + fmt(ctx.count);
  }
  function syncDonateFormDom() {
    if (!bodyEl || !bodyEl.querySelector) return;
    try {
      const st = state();
      const ctx = donateContext(st);
      if (!ctx) return;
      const btn = bodyEl.querySelector('[data-clan-act="donate-send"]');
      if (btn) {
        if ('textContent' in btn) btn.textContent = donateButtonText(ctx);
        if ('disabled' in btn) btn.disabled = ctx.maxCount < 1 || actionBusy;
      }
      const note = bodyEl.querySelector('[data-clan-donate-note]');
      if (note && 'textContent' in note) note.textContent = donateNoteText(ctx);
    } catch (e) { /* ignore */ }
  }

  function donateFormHTML(st) {
    const ctx = donateContext(st);
    if (!ctx) return '';
    const d = ui.donate;
    const req = ctx.req;
    const remaining = ctx.remaining;
    const avail = ctx.avail;
    let html = '<div class="cl-card cl-donate"><h4>' + icon('gift') + 'Подкрепление для ' + esc(req.name) + '</h4>' +
      '<div class="cl-note">Войска спишутся из твоей армии и перейдут в гарнизон Небесной крепости игрока ' + esc(req.name) + '.</div>';
    if (!avail.length) {
      return html + '<div class="cl-empty">В армии нет войск для подкрепления</div>' +
        (ui.donateError ? '<div class="cl-bad cl-donate-error">' + esc(ui.donateError) + '</div>' : '') +
        '<div class="cl-row"><button type="button" class="btn btn-dark" data-clan-act="donate-cancel" data-focus-key="cl-donate-cancel">Отмена</button></div></div>';
    }
    const unit = ctx.unit;
    const maxCount = ctx.maxCount;
    const count = ctx.count;
    html += '<div class="cl-field"><label for="cl-donate-unit">Войско</label>' +
      '<select id="cl-donate-unit" class="cl-sel" data-clan-donate-unit data-focus-key="cl-donate-unit">' +
      avail.map(function (u) {
        return '<option value="' + esc(u.id) + '"' + (u.id === unit.id ? ' selected' : '') + '>' +
          esc(u.name) + ' — в армии ' + fmt(u.count) + ', занимает ' + u.housing + ' мест</option>';
      }).join('') + '</select></div>' +
      '<div class="cl-field"><label for="cl-donate-count">Количество</label>' +
      '<input id="cl-donate-count" class="cl-input" type="number" min="1" max="' + maxCount +
      '" inputmode="numeric" data-clan-input="donateCount" data-focus-key="cl-donate-count" value="' + esc(String(d.count == null ? '' : d.count)) + '"></div>' +
      '<div class="cl-note" data-clan-donate-note>' + esc(donateNoteText(ctx)) + '</div>' +
      (ui.donateError ? '<div class="cl-bad cl-donate-error">' + esc(ui.donateError) + '</div>' : '') +
      '<div class="cl-row">' +
      '<button type="button" class="btn btn-green" data-clan-act="donate-send" data-request="' + esc(String(d.requestId)) +
      '" data-focus-key="cl-donate-send"' + (maxCount < 1 || actionBusy ? ' disabled' : '') + '>' +
      esc(donateButtonText(ctx)) + '</button>' +
      '<button type="button" class="btn btn-dark" data-clan-act="donate-cancel" data-focus-key="cl-donate-cancel">Отмена</button></div></div>';
    return html;
  }

  function chatHTML(st) {
    const msgs = Array.isArray(st.chat) ? st.chat : [];
    const now = serverNow(st);
    const openIncoming = msgs.filter(function (m) {
      return m && m.kind === 'request' && m.open && !m.mine;
    });
    const myOpen = myOpenRequest(st);
    const feed = msgs.filter(function (m) {
      return !(m && m.kind === 'request' && m.open);
    }).slice(-50);
    const list = feed.map(function (m) {
      if (m && m.kind === 'request') return requestMessageHTML(m, now);
      return '<div class="cl-msg"><b>' + esc(m.name) + '</b>' +
        requestRoleHTML(m) + ': ' + esc(m.text) + '<small>' + esc(chatTime(m.at, now)) + '</small></div>';
    }).join('');
    const f = st.fortress && typeof st.fortress === 'object' ? st.fortress : null;
    const cap = f ? Math.max(1, safeInt(f.capacity, 20) || 20) : 20;
    const used = f ? safeInt(f.used, 0) : 0;
    const free = f && f.free != null ? safeInt(f.free, 0) : Math.max(0, cap - used);
    const hasFortress = !f || f.hasFortress !== false;
    const full = !!(f && (used >= cap || free <= 0));
    let reqBtn = '';
    if (!myOpen) {
      const disabled = !hasFortress || full || actionBusy;
      const label = ui.busyAct === 'reinforce-request' ? 'Отправляем…'
        : (!hasFortress ? 'Нужна Небесная крепость' : (full ? 'Крепость полна' : 'Запросить подкрепление'));
      reqBtn = '<button type="button" class="btn btn-green" data-clan-act="reinforce-request" data-focus-key="cl-reinforce-request"' +
        (disabled ? ' disabled' : '') + '>' + esc(label) + '</button>';
    }
    let pathNote = '';
    if (!hasFortress) {
      pathNote = '<div class="cl-note">Подкрепления принимаются в Небесной крепости. Построй её: «Строить» → «Армия» → «Небесная крепость» (Цитадель 2).</div>';
    } else if (full) {
      pathNote = '<div class="cl-note">Свободных мест нет: ' + fmt(used) + ' из ' + fmt(cap) + ' занято. Новые подкрепления не поместятся.</div>';
    }
    let pin = '';
    if (openIncoming.length || myOpen) {
      pin = '<div class="cl-req-pin">' +
        (openIncoming.length ? '<div class="cl-req-pin-title">Просят подкрепление: ' + fmt(openIncoming.length) + '</div>' +
          openIncoming.map(function (m) { return pinnedRequestHTML(m, now, false); }).join('') : '') +
        (myOpen ? pinnedRequestHTML(myOpen, now, true) : '') +
        '</div>';
    }
    const notice = ui.requestNotice ? '<div class="cl-bad cl-req-notice">' + esc(ui.requestNotice) + '</div>' : '';
    const chatTextEmpty = !String(ui.chatText || '').trim();
    const sendBusy = ui.busyAct === 'chat-send';
    return '<div class="cl-card cl-chat-card"><h4>' + icon('people') + 'Чат клана</h4>' +
      '<div class="cl-row" style="margin-bottom:6px">' +
      (f ? '<span class="cl-chip">Подкрепления: ' + fmt(used) + '/' + fmt(cap) + '</span>' : '') +
      reqBtn + '</div>' +
      pathNote +
      '<div class="cl-note">Подкрепления хранятся в Небесной крепости: «Строить» → «Армия» → «Небесная крепость».</div>' +
      notice + pin +
      donateFormHTML(st) +
      '<div class="cl-chat" data-clan-chat>' + (list || '<div class="cl-empty">Пока тихо. Напиши первым!</div>') + '</div>' +
      '<div class="cl-field"><label for="cl-chat-text">Сообщение (до 200 символов). Ссылки, контакты и нецензурные слова запрещены.</label>' +
      '<div class="cl-row"><input id="cl-chat-text" class="cl-input" maxlength="200" data-clan-input="chatText" data-focus-key="cl-chat-text" value="' + esc(ui.chatText) + '" placeholder="Привет, клан!" style="flex:1 1 180px">' +
      '<button type="button" class="btn btn-green" data-clan-act="chat-send" data-focus-key="cl-chat-send"' +
      (chatTextEmpty || actionBusy ? ' disabled' : '') + '>' + (sendBusy ? 'Отправляем…' : 'Отправить') + '</button></div></div></div>';
  }

  function confirmHTML() {
    const c = ui.confirm;
    if (!c) return '';
    const st = state();
    const clanObj = st && st.clan ? st.clan : {};
    let text = '';
    let yesLabel = 'Подтвердить';
    let yesClass = 'btn-red';
    if (c.type === 'create') {
      text = 'Создать клан «' + (c.name || '') + '» ([' + (c.tag || '') + '])? Ты станешь лидером. Создание сразу спишет 50 алмазов.';
      yesLabel = 'Создать за 50 алмазов';
      yesClass = 'btn-green';
    } else if (c.type === 'kick') {
      text = 'Исключить игрока ' + (c.name || '') + '? Он сможет вступить в клан снова только через 24 часа.';
    } else if (c.type === 'transfer') {
      text = 'Передать лидерство игроку ' + (c.name || '') + '? Ты потеряешь права лидера.';
    } else if (c.type === 'disband') {
      const tag = c.tag || clanObj.tag || '';
      const name = c.name || clanObj.name || '';
      text = 'Распустить клан «' + (tag ? '[' + tag + '] ' : '') + name + '»? Все участники останутся без клана, чат и история клана будут недоступны. Действие нельзя отменить.';
    } else if (c.type === 'leave') {
      text = 'Выйти из клана? Повторное вступление будет доступно через 24 часа.';
    } else if (c.type === 'reject-app') {
      text = 'Отклонить заявку игрока ' + (c.name || '') + '?';
      yesLabel = 'Отклонить';
    } else if (c.type === 'war-enter') {
      text = 'Вступить в войну с составом ' + safeInt(c.count, 0) + ' игроков? После подбора соперника изменить состав и отменить участие будет нельзя.';
      yesLabel = 'Вступить в войну';
      yesClass = 'btn-green';
    }
    if (actionBusy || ui.busyAct) {
      if (c.type === 'create') yesLabel = 'Создаём…';
      else if (c.type === 'war-enter') yesLabel = 'Отправляем…';
      else yesLabel = 'Отправляем…';
    }
    return '<div class="cl-confirm"><p>' + esc(text) + '</p><div class="cl-row">' +
      '<button type="button" class="btn ' + yesClass + '" data-clan-act="confirm-yes" data-focus-key="cl-confirm-yes"' +
      (actionBusy || ui.busyAct ? ' disabled' : '') + '>' + esc(yesLabel) + '</button>' +
      '<button type="button" class="btn btn-dark" data-clan-act="confirm-no" data-focus-key="cl-confirm-no">Отмена</button></div></div>';
  }

  function roleHelpText(role) {
    if (role === 'leader') return 'Ты лидер: приглашаешь игроков, принимаешь заявки, назначаешь офицеров и запускаешь войну.';
    if (role === 'officer') return 'Ты офицер: приглашаешь игроков, принимаешь заявки, исключаешь участников и запускаешь войну. Название и тег меняет только лидер.';
    return 'Ты участник: общаешься в чате, просишь подкрепления и воюешь, если лидер или офицер включит тебя в состав.';
  }

  function memberRowHTML(m, st, activeWar) {
    const meId = st.memberId;
    const isLeader = st.role === 'leader';
    const isOfficer = st.role === 'officer';
    const isSelf = m.id === meId;
    const role = m.role || 'member';
    const targetLeader = role === 'leader';
    const canPromote = isLeader && !targetLeader;
    const canKick = !isSelf && !targetLeader && (isLeader || (isOfficer && role === 'member'));
    const canTransfer = isLeader && !isSelf && !targetLeader;
    let acts = '';
    if (canPromote) {
      acts += '<button type="button" class="btn btn-dark" data-clan-act="set-role" data-member="' + esc(m.id) + '" data-role="' +
        (role === 'officer' ? 'member' : 'officer') + '" data-focus-key="cl-role-' + esc(m.id) + '">' + (role === 'officer' ? 'Снять офицера' : 'Назначить офицером') + '</button>';
    }
    if (canTransfer) {
      acts += '<button type="button" class="btn btn-dark" data-clan-act="ask-confirm" data-confirm="transfer" data-member="' + esc(m.id) + '" data-name="' + esc(m.name) + '" data-focus-key="cl-transfer-' + esc(m.id) + '">Передать лидерство</button>';
    }
    if (canKick) {
      acts += '<button type="button" class="btn btn-red" data-clan-act="ask-confirm" data-confirm="kick" data-member="' + esc(m.id) + '" data-name="' + esc(m.name) + '" data-focus-key="cl-kick-' + esc(m.id) + '"' +
        (activeWar ? ' disabled' : '') + '>Исключить</button>';
    }
    return '<div class="cl-member"><div class="cl-member-main"><b>' + esc(m.name) + (isSelf ? ' <small>(ты)</small>' : '') + '</b>' +
      '<span>в клане с ' + esc(dateTime(m.joinedAt).slice(0, 10)) + '</span></div>' +
      '<span class="cl-role ' + esc(role) + '">' + esc(roleLabel(role)) + '</span>' +
      (acts ? '<div class="cl-member-acts">' + acts + '</div>' : '') + '</div>';
  }

  function clanHomeHTML(st) {
    const c = st.clan;
    if (!c) return noClanHTML(st);
    const can = st.can || {};
    const members = Array.isArray(c.members) ? c.members : [];
    const isLeader = st.role === 'leader';
    const activeWar = !!(st.war && st.war.matched && st.war.match && !st.war.match.finalized);
    const editOpen = ui.editProfile && can.editProfile;
    const editHTML = editOpen ? '<div class="cl-card cl-edit-card"><h4>' + icon('gear') + 'Профиль клана</h4>' +
      (can.editName ? '<div class="cl-field"><label for="cl-edit-name">Название</label>' +
        '<input id="cl-edit-name" class="cl-input" maxlength="24" data-clan-input="editName" data-focus-key="cl-edit-name" value="' + esc(ui.editName) + '"></div>' +
        '<div class="cl-field"><label for="cl-edit-tag">Тег</label>' +
        '<input id="cl-edit-tag" class="cl-input" maxlength="5" data-clan-input="editTag" data-focus-key="cl-edit-tag" value="' + esc(ui.editTag) + '" autocapitalize="characters" spellcheck="false"></div>' : '') +
      '<div class="cl-field"><label for="cl-edit-desc">Описание</label>' +
      '<textarea id="cl-edit-desc" class="cl-ta" maxlength="160" data-clan-input="editDesc" data-focus-key="cl-edit-desc">' + esc(ui.editDesc) + '</textarea></div>' +
      (can.editName ? '<div class="cl-note">Название и тег можно менять не чаще раза в 7 дней.</div>'
        : '<div class="cl-note">Название и тег может менять только лидер.</div>') +
      '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="save-settings" data-focus-key="cl-save-settings">Сохранить</button>' +
      '<button type="button" class="btn btn-dark" data-clan-act="cancel-edit" data-focus-key="cl-cancel-edit">Отмена</button></div></div>' : '';

    const q = String(ui.memberQ || '').trim().toLowerCase();
    const filtered = members.filter(function (m) {
      return !q || String(m.name || '').toLowerCase().indexOf(q) >= 0;
    });
    const groups = [
      { key: 'leader', title: 'Лидер' },
      { key: 'officer', title: 'Офицеры' },
      { key: 'member', title: 'Участники' }
    ];
    let membersHTML = '';
    groups.forEach(function (g) {
      const list = filtered.filter(function (m) {
        const r = m.role || 'member';
        if (g.key === 'member') return r !== 'leader' && r !== 'officer';
        return r === g.key;
      });
      if (!list.length) return;
      membersHTML += '<div class="cl-group-title">' + esc(g.title) + ' · ' + list.length + '</div>' +
        list.map(function (m) { return memberRowHTML(m, st, activeWar); }).join('');
    });
    if (members.length && !filtered.length) {
      membersHTML = '<div class="cl-empty">Никого не найдено. Попробуй другой запрос.</div>';
    }
    if (!members.length) membersHTML = '<div class="cl-empty">В клане пока никого нет.</div>';

    const ratingInfo = st.rating && typeof st.rating === 'object' ? st.rating : null;
    const inviteHTML = can.manage ? '<div class="cl-card">' +
      '<h4>' + icon('gift') + 'Пригласить игрока</h4>' +
      '<div class="cl-field"><label for="cl-invite-name">Точное имя игрока</label>' +
      '<div class="cl-row"><input id="cl-invite-name" class="cl-input" maxlength="16" data-clan-input="inviteName" data-focus-key="cl-invite-name" value="' + esc(ui.inviteName) + '" placeholder="Имя игрока" style="flex:1 1 160px">' +
      '<button type="button" class="btn btn-green" data-clan-act="invite-send" data-focus-key="cl-invite-send"' +
      (ui.busyAct === 'invite-send' || actionBusy ? ' disabled' : '') + '>' + (ui.busyAct === 'invite-send' ? 'Отправляем…' : 'Пригласить') + '</button></div></div>' +
      '<div class="cl-note">Игрок увидит приглашение в разделе «Клан» и сможет вступить сразу, без заявки.</div>' +
      '</div>' : '';

    const warLockNote = activeWar
      ? '<div class="cl-note cl-war-lock">Во время активной войны состав менять нельзя: исключение, выход и роспуск недоступны до её окончания.</div>'
      : '';
    let footerHTML = '';
    if (isLeader) {
      footerHTML = '<div class="cl-note">Лидер не может выйти из клана. Передай лидерство или распусти клан.</div>' +
        '<div class="cl-row" style="margin-top:7px"><button type="button" class="btn btn-red" data-clan-act="ask-confirm" data-confirm="disband" data-focus-key="cl-disband"' +
        (activeWar ? ' disabled' : '') + '>Распустить клан</button></div>';
    } else {
      footerHTML = '<div class="cl-row" style="margin-top:7px"><button type="button" class="btn btn-red" data-clan-act="ask-confirm" data-confirm="leave" data-focus-key="cl-leave"' +
        (activeWar ? ' disabled' : '') + '>Выйти из клана</button></div>';
    }
    const openIncoming = Array.isArray(st.chat) ? st.chat.filter(function (m) {
      return m && m.kind === 'request' && m.open && !m.mine;
    }).length : 0;
    const chatBtnLabel = openIncoming > 0 ? 'Чат и подкрепления (' + fmt(openIncoming) + ')' : 'Чат и подкрепления';
    const warBtnLabel = activeWar ? 'Война идёт' : (st.war && st.war.waiting && !st.war.matched ? 'Ждём соперника' : 'Война кланов');
    return '' +
      '<div class="cl-card cl-hero">' +
      '  <h4>' + icon('shield') + '[' + esc(c.tag) + '] ' + esc(c.name) + '</h4>' +
      '  <div class="cl-hero-desc">' + (c.description ? esc(c.description) : 'Описание пока не заполнено.') + '</div>' +
      '  <div class="cl-row" style="margin-bottom:6px">' +
      '    <span class="cl-chip">' + esc(roleLabel(st.role)) + '</span>' +
      '    <span class="cl-chip">' + members.length + '/' + safeInt(c.maxMembers, 100) + ' участников</span>' +
      '    <span class="cl-chip">Рейтинг: ' + fmt(c.rating) + '</span>' +
      (ratingInfo ? '<span class="cl-chip">#' + safeInt(ratingInfo.rank, 0) + ' из ' + safeInt(ratingInfo.total, 0) + '</span>' : '') +
      '  </div>' +
      '  <div class="cl-note cl-role-help">' + esc(roleHelpText(st.role)) + '</div>' +
      '  <div class="cl-note">Награды войн и подкрепления — в Небесной крепости (здание на базе).</div>' +
      (can.editProfile ? '<div class="cl-row"><button type="button" class="btn btn-dark" data-clan-act="toggle-edit" data-focus-key="cl-toggle-edit">' +
        icon('gear') + '<span>Настроить профиль</span></button></div>' : '') +
      '  <div class="cl-quick">' +
      '    <button type="button" class="btn btn-green" data-clan-tab="chat" data-focus-key="clan-home-chat">' + icon('people') + '<span>' + esc(chatBtnLabel) + '</span></button>' +
      '    <button type="button" class="btn btn-dark" data-clan-tab="war" data-focus-key="clan-home-war">' + icon('swords') + '<span>' + esc(warBtnLabel) + '</span></button>' +
      '  </div>' +
      '</div>' +
      confirmHTML() +
      editHTML +
      applicationsHTML(st) +
      inviteHTML +
      '<div class="cl-card cl-members-card"><h4>' + icon('people') + 'Состав (' + members.length + ')</h4>' +
      '<div class="cl-field cl-member-search"><label for="cl-member-q">Поиск по составу</label>' +
      '<input id="cl-member-q" class="cl-input" maxlength="24" data-clan-input="memberQ" data-focus-key="cl-member-search" value="' + esc(ui.memberQ) + '" placeholder="Имя участника"></div>' +
      warLockNote +
      membersHTML +
      footerHTML +
      '</div>';
  }

  function ratingRefreshButtonHTML(cls, idleLabel) {
    const loading = !!ui.ratingLoading;
    return '<div class="cl-row' + (cls ? ' ' + cls : '') + '"><button type="button" class="btn ' +
      (cls === 'top' ? 'btn-green' : 'btn-dark') + '" data-clan-act="rating-refresh" data-focus-key="cl-rating-refresh"' +
      (loading ? ' disabled' : '') + '>' + (loading ? 'Обновляем…' : esc(idleLabel || 'Обновить')) + '</button></div>';
  }

  function ratingHTML() {
    const C = clan();
    const last = C && C.lastRating ? C.lastRating() : null;
    const st = state();
    const myClanId = st && st.clan ? st.clan.id : '';
    const rows = last && Array.isArray(last.clans) ? last.clans : [];
    const stale = !!(ui.ratingStale || (last && last.stale));
    const errText = ui.ratingError || (last && last.ok !== true ? errorText(last.error) : '');
    if (ui.ratingLoading && !last) {
      return '<div class="cl-card"><div class="cl-empty">Загружаем рейтинг кланов…</div>' +
        ratingRefreshButtonHTML('', 'Обновить') + '</div>';
    }
    if (!last) {
      if (errText) {
        return '<div class="cl-card"><div class="cl-bad">' + esc(errText) + '</div>' +
          ratingRefreshButtonHTML('top', 'Повторить') + '</div>';
      }
      return '<div class="cl-card"><div class="cl-empty">Рейтинг кланов ещё не загружен.</div>' +
        ratingRefreshButtonHTML('top', 'Обновить') + '</div>';
    }
    let html = '';
    if (errText) {
      html += '<div class="cl-card"><div class="cl-bad">' + esc(errText) + '</div>' +
        (rows.length ? '<div class="cl-note">Нет связи — показаны последние загруженные данные.</div>' : '') +
        ratingRefreshButtonHTML('top', 'Повторить') + '</div>';
    } else if (last.ok !== true) {
      html += '<div class="cl-card"><div class="cl-bad">' + esc(errorText(last.error)) + '</div>' +
        ratingRefreshButtonHTML('top', 'Повторить') + '</div>';
      return html;
    }
    if (last.ok !== true && !rows.length) return html;
    if (!rows.length) {
      return html + '<div class="cl-card">' +
        (stale ? '<div class="cl-note">Нет связи — рейтинг показан по последним загруженным данным.</div>' : '') +
        '<div class="cl-empty">Кланов пока нет — создай первый!</div>' +
        ratingRefreshButtonHTML('top', 'Обновить') + '</div>';
    }
    const ratingInfo = st && st.rating && typeof st.rating === 'object' ? st.rating : null;
    const myLine = (st && st.clan && ratingInfo)
      ? '<div class="cl-note cl-my-rating">Твой клан: #' + safeInt(ratingInfo.rank, 0) + ' из ' + safeInt(ratingInfo.total, 0) +
        ' · рейтинг ' + fmt(ratingInfo.rating) + ' · очки сезона ' + fmt(ratingInfo.seasonPoints || 0) + '</div>'
      : '';
    return html + '<div class="cl-card">' +
      '<h4>' + icon('cup') + 'Рейтинг кланов</h4>' +
      '<div class="cl-note cl-rating-help"><b>Как читать рейтинг</b><br>' +
      '• Рейтинг клана — постоянные очки за итоги войн: победа повышает его, поражение понижает.<br>' +
      '• Очки сезона — очки клана за бои текущего 10-дневного сезона. В новом сезоне они начинаются с нуля; при равном рейтинге выше стоит клан с большим числом очков сезона.<br>' +
      '• # — место клана в общем рейтинге.</div>' +
      (stale ? '<div class="cl-note">Нет связи — рейтинг показан по последним загруженным данным.</div>' : '') +
      myLine +
      '<div class="cl-rating-list">' +
      rows.map(function (c) {
        const me = c.id && c.id === myClanId;
        return '<div class="cl-list-row' + (me ? ' me' : '') + '">' +
          '<div class="cl-rank">#' + safeInt(c.rank, 0) + '</div>' +
          '<div class="cl-list-main"><b>[' + esc(c.tag) + '] ' + esc(c.name) + '</b>' +
          '<span>' + safeInt(c.members, 0) + '/' + safeInt(c.maxMembers, 100) + ' · рейтинг ' + fmt(c.rating) +
          ' · очки сезона ' + fmt(c.points || 0) + (c.inWar ? ' · в войне' : '') + '</span></div>' +
          '</div>';
      }).join('') + '</div>' +
      ratingRefreshButtonHTML('', 'Обновить') + '</div>';
  }

  function rosterEditorHTML(st, war) {
    if (!st.can || !st.can.war) return '';
    const members = Array.isArray(st.clan.members) ? st.clan.members : [];
    const maxRoster = Math.max(1, safeInt(war.maxRoster, 20));
    const ids = {};
    members.forEach(function (m) { ids[m.id] = 1; });
    if (!ui.roster || !(ui.roster instanceof Set)) {
      const fromWar = (Array.isArray(war.roster) ? war.roster : []).filter(function (id) { return !!ids[id]; });
      if (fromWar.length) {
        ui.roster = new Set(fromWar.slice(0, maxRoster));
        ui.rosterAuto = false;
      } else {
        const auto = members.slice(0, maxRoster).map(function (m) { return m.id; });
        ui.roster = new Set(auto);
        ui.rosterAuto = auto.length >= maxRoster;
      }
    } else {
      for (const id of Array.from(ui.roster)) {
        if (!ids[id]) ui.roster.delete(id);
      }
      if (ui.roster.size > maxRoster) {
        ui.roster = new Set(Array.from(ui.roster).slice(0, maxRoster));
      }
    }
    const autoNote = ui.rosterAuto && ui.roster.size >= maxRoster
      ? '<div class="cl-note">Выбраны первые ' + maxRoster + ' участников — можно изменить состав</div>'
      : '';
    return '<div class="cl-field"><label>Кто участвует в войне (до ' + maxRoster + ' из ' + members.length + ')</label>' +
      '<div class="cl-row" style="margin-bottom:5px">' +
      '<button type="button" class="btn btn-dark" data-clan-act="roster-all" data-focus-key="cl-roster-all">Выбрать всех</button>' +
      '<button type="button" class="btn btn-dark" data-clan-act="roster-none" data-focus-key="cl-roster-none">Снять всех</button>' +
      '</div>' +
      '<div class="cl-roster">' + members.map(function (m) {
        const checked = ui.roster.has(m.id);
        return '<label><input type="checkbox" data-clan-roster data-focus-key="cl-roster-' + esc(m.id) + '" value="' + esc(m.id) + '"' + (checked ? ' checked' : '') + '>' +
          '<span>' + esc(m.name) + (m.role === 'leader' ? ' (лидер)' : (m.role === 'officer' ? ' (офицер)' : '')) + '</span></label>';
      }).join('') + '</div>' +
      '<div class="cl-note">Выбрано: <b data-clan-roster-count>' + ui.roster.size + '</b>/' + maxRoster + '. Война создаст замороженные зеркала баз выбранных игроков.</div>' +
      autoNote + '</div>';
  }

  function hasRewardAmounts(r) {
    return !!(r && (Number(r.gems) || Number(r.gold) || Number(r.elixir) || Number(r.dark)));
  }
  function rewardInFortress(r) {
    return !!(r && r.toFortress !== false && hasRewardAmounts(r));
  }

  function rewardText(r) {
    if (!r) return '';
    if (r.skipped) {
      const skipped = String(r.skipped);
      if (skipped === 'flagged') return 'Награда не начислена за эту войну.';
      return 'Награда пока не начислена — зайди сюда позже.';
    }
    const parts = [];
    if (r.gems) parts.push('+' + fmt(r.gems) + ' алмазов');
    if (r.gold) parts.push('+' + fmt(r.gold) + ' золота');
    if (r.elixir) parts.push('+' + fmt(r.elixir) + ' эфира');
    if (r.dark) parts.push('+' + fmt(r.dark) + ' мрака');
    if (r.toFortress) {
      const body = parts.join(' · ');
      return body ? ('Награда в Казне войны Небесной крепости: ' + body) : 'Награда в Казне войны Небесной крепости';
    }
    if (r.outcome === 'win') parts.unshift('Склады заполнены на 100%');
    return parts.length ? parts.join(' · ') : 'Без материальной награды';
  }

  function rewardNoteText(reward) {
    if (rewardInFortress(reward)) {
      return 'Награда уже в Казне войны Небесной крепости. Забери её: Небесная крепость → «Казна войны» → «Забрать награды».';
    }
    return 'Награда начислена автоматически.';
  }

  function warLastHTML(st) {
    if (!st || !st.clan) return '';
    const lw = st.lastWar;
    if (!lw) return '';
    const title = lw.outcome === 'win' ? 'Победа в прошлом сезоне!'
      : lw.outcome === 'draw' ? 'Ничья в прошлом сезоне' : 'Поражение в прошлом сезоне';
    const reward = lw.reward;
    const skipped = !!(reward && reward.skipped);
    const note = rewardInFortress(reward)
      ? rewardNoteText(reward) + ' Рейтинг клана обновлён.'
      : 'Награда начислена автоматически один раз. Рейтинг клана обновлён.';
    return '<div class="cl-card"><h4>' + icon('medal') + esc(title) + '</h4>' +
      '<div class="cl-note">Счёт ' + fmt(lw.points) + ' : ' + fmt(lw.oppPoints) +
      (lw.opponent ? ' против [' + esc(lw.opponent.tag) + '] ' + esc(lw.opponent.name) : '') + ' · сезон завершён.</div>' +
      (reward ? '<div class="' + (skipped ? 'cl-bad' : 'cl-ok') + '">' + esc(rewardText(reward)) + '</div>' : '') +
      (reward && !skipped ? '<div class="cl-note">' + esc(note) + '</div>' : '') +
      '</div>';
  }

  function warHTML(st) {
    const C = clan();
    if (!st || !st.clan) {
      if (!state() || !clanLoaded()) return statusCardHTML('war');
      return '<div class="cl-card"><div class="cl-empty">Войны кланов доступны участникам клана. Сначала вступи в клан или создай свой.</div>' +
        '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-tab="home" data-focus-key="clan-war-home">Найти клан или создать</button></div></div>';
    }
    const war = st.war;
    if (!war) {
      return '<div class="cl-card">' + retryButtonHTML() +
        '<div class="cl-empty">Данные войны ещё загружаются…</div></div>';
    }
    syncOffset(st);
    const now = serverNow(st);
    const endsAt = safeInt(war.endsAt, 0);
    const remain = Math.max(0, endsAt - now);
    const phaseEnded = war.phase === 'ended' || !!(st.season && st.season.phase === 'ended') || (endsAt > 0 && now >= endsAt);
    const leftText = phaseEnded || remain <= 0 ? 'сезон завершён'
      : (C && C.formatLeft ? C.formatLeft(remain) : '');
    const maxAtt = Math.max(1, safeInt(war.maxAttacksPerDay, 5));
    const defaultMirrorLimit = Math.max(1, safeInt(war.mirrorLimitPerDay, 10));
    let html = '<div class="cl-card cl-war-head">' +
      '<h4>' + icon('swords') + 'Сезонная война кланов</h4>' +
      '<div class="cl-note">Сезон длится ' + safeInt(war.days, 10) + ' дней · до конца: <b data-clan-left>' + esc(leftText) + '</b></div>' +
      '<div class="cl-note">Зеркало — замороженная копия базы соперника. Атакуй зеркала и приноси очки клану.</div>';
    if (war.warDisabled) html += '<div class="cl-bad">Кланы временно недоступны.</div>';
    html += '</div>';
    if (ui.warError) html += '<div class="cl-bad cl-war-error">' + esc(ui.warError) + '</div>';
    html += confirmHTML();
    html += '<div class="cl-card"><h4>' + icon('swords') + 'Как идут очки</h4>' +
      '<div class="cl-note">• 1★ = 1 очко, 2★ = 2 очка, 3★ = 3 очка.<br>' +
      '• ' + fmt(maxAtt) + ' атак в день.<br>' +
      '• Одно зеркало лично 1 раз в день.<br>' +
      '• Одно зеркало до ' + fmt(defaultMirrorLimit) + ' атак в день всем кланом.<br>' +
      '• Лимиты обновляются в 00:00 по Москве.</div></div>';
    html += '<div class="cl-card"><h4>' + icon('medal') + 'Награда за войну</h4>' +
      '<div class="cl-note">• Победа: 100% вместимости складов + 25 алмазов каждому участнику.<br>' +
      '• Поражение: 25% вместимости складов.<br>' +
      '• С крепостью награда копится в Казне войны Небесной крепости, без крепости — сразу на склады.</div></div>';
    html += warLastHTML(st);
    if (war.warDisabled) return html;

    if (!war.entered && !war.matched) {
      if (phaseEnded) {
        html += '<div class="cl-card"><h4>' + icon('clock') + 'Сезон завершён</h4>' +
          '<div class="cl-note">Сезон войны завершён. Участие в новом сезоне откроется после его старта.</div></div>';
        return html;
      }
      html += '<div class="cl-card"><h4>' + icon('shield') + 'Участие в сезоне</h4>' +
        '<div class="cl-note">Лидер или офицер выбирает до ' + safeInt(war.maxRoster, 20) + ' участников. Когда клан вступает в войну, сервер подбирает соперника и создаёт зеркала баз участников. Награда за войну копится в Казне войны Небесной крепости.</div>';
      if (st.can && st.can.war) {
        const enterBusy = ui.busyAct === 'war-enter';
        html += rosterEditorHTML(st, war) +
          '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="war-enter" data-focus-key="cl-war-enter"' +
          (actionBusy || enterBusy ? ' disabled' : '') + '>' + (enterBusy ? 'Отправляем…' : 'Вступить в войну') + '</button></div>';
      } else {
        html += '<div class="cl-empty">Лидер или офицер ещё не отправил клан в войну этого сезона.</div>';
      }
      html += '</div>';
      return html;
    }
    if (war.waiting && !war.matched) {
      const members = st.clan.members || [];
      const names = (Array.isArray(war.roster) ? war.roster : []).map(function (id) {
        const m = members.find(function (x) { return x.id === id; });
        return m ? m.name : '';
      }).filter(Boolean);
      if (phaseEnded) {
        html += '<div class="cl-card"><h4>' + icon('clock') + 'Сезон завершён</h4>' +
          '<div class="cl-note">Соперник так и не нашёлся до конца сезона. Жди новый сезон.</div>' +
          (names.length ? '<div class="cl-note">Состав: ' + esc(names.join(', ')) + '</div>' : '') + '</div>';
        return html;
      }
      html += '<div class="cl-card"><h4>' + icon('clock') + 'Ждём соперника</h4>' +
        '<div class="cl-note">Клан уже в очереди на сезон. Как только подберётся другой клан, будут созданы зеркала баз участников.</div>' +
        '<div class="cl-note">Состав: ' + esc(names.join(', ') || '—') + '</div>';
      if (st.can && st.can.war) {
        const enterBusy = ui.busyAct === 'war-enter';
        const cancelBusy = ui.busyAct === 'war-cancel';
        html += rosterEditorHTML(st, war) +
          '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="war-enter" data-focus-key="cl-war-enter"' +
          (actionBusy || enterBusy ? ' disabled' : '') + '>' + (enterBusy ? 'Отправляем…' : 'Обновить состав') + '</button>' +
          '<button type="button" class="btn btn-red" data-clan-act="war-cancel" data-focus-key="cl-war-cancel"' +
          (actionBusy || cancelBusy ? ' disabled' : '') + '>' + (cancelBusy ? 'Отправляем…' : 'Отменить участие') + '</button></div>';
      }
      html += '</div>';
      return html;
    }
    if (phaseEnded && (!war.matched || !war.match)) {
      html += '<div class="cl-card"><h4>' + icon('clock') + 'Сезон завершён</h4>' +
        '<div class="cl-note">' + (war.entered ? 'Соперник не найден до конца сезона.' : 'Клан не участвовал в этом сезоне.') +
        ' Жди новый сезон.</div></div>';
      return html;
    }
    const m = war.match;
    if (!m) {
      html += '<div class="cl-card"><div class="cl-empty">В этом сезоне клан не участвует в войне.</div></div>';
      return html;
    }
    const finalized = !!m.finalized;
    const finished = finalized || phaseEnded;
    const outcome = m.outcome;
    const statusTitle = finalized
      ? (outcome === 'win' ? 'Победа клана!' : outcome === 'draw' ? 'Ничья' : 'Поражение')
      : (phaseEnded ? 'Сезон завершён' : 'Война идёт');
    let inRoster = true;
    if (m && typeof m.inRoster === 'boolean') inRoster = m.inRoster;
    else if (typeof war.inRoster === 'boolean') inRoster = war.inRoster;
    const attacksToday = safeInt(m.attacksToday, 0);
    const attacksLeftRaw = m.attacksLeftToday != null ? safeInt(m.attacksLeftToday, 0) : Math.max(0, maxAtt - attacksToday);
    const attacksExhausted = attacksLeftRaw <= 0 || attacksToday >= maxAtt;
    const opponent = m.opponent && typeof m.opponent === 'object' ? m.opponent : { tag: '???', name: 'Соперник' };
    const myStats = m.myStats && typeof m.myStats === 'object' ? m.myStats : {};
    const mainReward = m.reward && typeof m.reward === 'object' ? m.reward : null;
    const rewardSkipped = !!(mainReward && mainReward.skipped);
    const members = Array.isArray(st.clan.members) ? st.clan.members : [];
    const rosterIds = Array.isArray(war.roster) ? war.roster : (Array.isArray(m.roster) ? m.roster : []);
    const rosterNames = rosterIds.map(function (id) {
      const mm = members.find(function (x) { return x.id === id; });
      return mm ? mm.name + (mm.id === st.memberId ? ' (ты)' : '') : '';
    }).filter(Boolean);
    const rosterLine = rosterNames.length
      ? '<div class="cl-note cl-war-roster"><b>Состав войны (' + rosterNames.length + '):</b> ' + esc(rosterNames.join(', ')) + '</div>'
      : '';
    html += '<div class="cl-card cl-match">' +
      '<h4>' + icon('swords') + esc(statusTitle) + '</h4>' +
      '<div class="cl-score">' + esc(st.clan.tag) + ' ' + fmt(m.pointsSelf) + ' : ' + fmt(m.pointsOpponent) + ' ' + esc(opponent.tag) +
      '<small>' + esc(st.clan.name) + ' против [' + esc(opponent.tag) + '] ' + esc(opponent.name) + '</small></div>' +
      '<div class="cl-row" style="margin-bottom:6px">' +
      '  <span class="cl-chip">Мои очки: ' + fmt(myStats.points) + '</span>' +
      '  <span class="cl-chip">Боёв сегодня: ' + fmt(attacksToday) + '/' + fmt(maxAtt) + '</span>' +
      (myStats.attacks ? '  <span class="cl-chip">Всего боёв: ' + fmt(myStats.attacks) + '</span>' : '') +
      '</div>' +
      (inRoster ? '' : '<div class="cl-bad">Ты не в составе этой войны. Попроси лидера или офицера включить тебя в следующий состав.</div>') +
      rosterLine +
      (finished && mainReward ? '<div class="' + (!rewardSkipped ? 'cl-ok' : 'cl-bad') + '">' + esc(rewardText(mainReward)) + '</div>' +
        (!rewardSkipped ? '<div class="cl-note">' + esc(rewardNoteText(mainReward)) + '</div>' : '') : '') +
      '</div>';

    let attackBanner = '';
    if (!finished) {
      if (attacksExhausted) {
        attackBanner = '<div class="cl-bad cl-attack-banner">Лимит атак на сегодня исчерпан. Новые атаки — после 00:00 по Москве.</div>';
      } else if (m.canAttack === false) {
        attackBanner = '<div class="cl-bad cl-attack-banner">Сейчас атаки недоступны.</div>';
      } else {
        attackBanner = '<div class="cl-note cl-attack-banner">Осталось атак сегодня: ' + fmt(Math.max(0, attacksLeftRaw)) + ' из ' + fmt(maxAtt) + '</div>';
      }
    }
    html += '<div class="cl-card"><h4>' + icon('shield') + 'Зеркала соперника</h4>' + attackBanner +
      (m.defenders && m.defenders.length ? m.defenders.map(function (d) {
        const mirrorLimit = Math.max(1, safeInt(d.mirrorLimitPerDay, defaultMirrorLimit));
        const attackedToday = safeInt(d.attacksToday, 0);
        const mirrorFull = attackedToday >= mirrorLimit;
        let blocked = false;
        let label = 'Атаковать';
        if (finished) { blocked = true; label = 'Сезон завершён'; }
        else if (!inRoster) { blocked = true; label = 'Не в составе'; }
        else if (d.attackedByMeToday) { blocked = true; label = 'Ты атаковал сегодня'; }
        else if (mirrorFull) { blocked = true; label = 'Лимит зеркала (' + fmt(mirrorLimit) + '/' + fmt(mirrorLimit) + ')'; }
        else if (attacksExhausted) { blocked = true; label = 'Лимит атак на сегодня'; }
        else if (m.canAttack === false) { blocked = true; label = 'Атаки недоступны'; }
        else if (ui.busyAct === 'war-attack' || actionBusy) { blocked = true; label = 'Загрузка боя…'; }
        return '<div class="cl-defender"><div class="cl-def-main"><b>' + esc(d.name) + '</b>' +
          '<small>Цитадель ' + fmt(d.th) + ' · кубки ' + fmt(d.trophies) + ' · отдано очков: ' + fmt(d.lostPoints) +
          ' · атак по зеркалу сегодня: ' + fmt(attackedToday) + '/' + fmt(mirrorLimit) + '</small></div>' +
          '<button type="button" class="btn btn-green" data-clan-act="war-attack" data-mirror="' + esc(d.mirrorId) + '" data-focus-key="cl-war-attack-' + esc(d.mirrorId) + '"' +
          (blocked ? ' disabled' : '') + '>' + esc(label) + '</button></div>';
      }).join('') : '<div class="cl-empty">Зеркал нет.</div>') + '</div>';

    if (m.log && m.log.length) {
      html += '<div class="cl-card"><h4>' + icon('clock') + 'Последние бои</h4><div class="cl-log">' +
        m.log.slice().reverse().map(function (e) {
          return esc(chatTime(e.at, now)) + ' · ' + esc(e.attackerName) + ' → ' + esc(e.defenderName) +
            ' · ' + starString(e.stars) + ' · +' + fmt(e.points) + ' очков';
        }).join('<br>') + '</div></div>';
    }
    return html;
  }

  function syncDonateDraft(st) {
    if (!ui.donate) return;
    if (!st) return;
    if (!st.clan) { ui.donate = null; ui.donateError = ''; return; }
    if (!openRequestById(st, ui.donate.requestId)) {
      ui.donate = null;
      ui.donateError = '';
      ui.requestNotice = 'Запрос уже закрыт — возможно, крепость заполнена или запрос отменён. Войска не отправлены.';
    }
  }

  function chatSignature(st) {
    const msgs = st && Array.isArray(st.chat) ? st.chat : [];
    const last = msgs[msgs.length - 1];
    return msgs.length + '|' + (last
      ? String(last.id || last.at || '') + '|' + String(last.at || '') + '|' + String(last.text || '').length +
        '|' + String(last.kind || '') + '|' + (last.open ? '1' : '0') + '|' + String(last.remaining || '')
      : '');
  }

  function checkWarTransition(st) {
    const war = st && st.clan && st.war ? st.war : null;
    const matched = !!(war && war.matched && war.match && !war.match.finalized);
    const waiting = !!(war && war.waiting && !matched);
    const key = st && st.clan ? String(st.clan.id || '') + ':' + String((war && war.seasonId) || '') : '';
    if (warPrevWaiting && matched && !warPrevMatched && key && warNotifiedKey !== key) {
      warNotifiedKey = key;
      toast('Соперник найден — война началась!', 'good', '#i-swords');
    }
    warPrevWaiting = waiting;
    warPrevMatched = matched;
  }

  function offlineBannerHTML() {
    return '<div class="cl-card cl-offline"><div class="cl-note">Нет связи — показаны последние данные.</div>' +
      '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="refresh-all" data-focus-key="clan-offline-refresh">Обновить</button></div></div>';
  }

  function chatTabHTML(st) {
    if (!st) return statusCardHTML('chat');
    if (!st.clan) {
      return '<div class="cl-card"><div class="cl-empty">' + icon('people') +
        '<div>Чат клана доступен после вступления в клан или создания своего клана.</div></div>' +
        '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-tab="home" data-focus-key="clan-chat-home">Найти клан или создать</button></div></div>';
    }
    const offline = clanError() ? offlineBannerHTML() : '';
    const err = ui.actionError ? '<div class="cl-card"><div class="cl-bad">' + esc(ui.actionError) + '</div></div>' : '';
    return offline + err + chatHTML(st);
  }

  function renderBody() {
    if (!bodyEl) return;
    const st = state();
    syncDonateDraft(st);
    syncOffset(st);
    checkWarTransition(st);
    const headNext = headerHTML();
    if (headEl && headNext !== lastHeadHTML) {
      lastHeadHTML = headNext;
      headEl.innerHTML = headNext;
    }
    let content;
    if (activeTab === 'rating') content = ratingHTML();
    else if (activeTab === 'chat') content = chatTabHTML(st);
    else if (activeTab === 'war') {
      const offline = st && clanError() ? offlineBannerHTML() : '';
      content = offline + warHTML(st || {});
    } else if (!st) content = statusCardHTML('home');
    else {
      const offline = clanError() ? offlineBannerHTML() : '';
      content = offline + (ui.actionError ? '<div class="cl-card"><div class="cl-bad">' + esc(ui.actionError) + '</div></div>' : '') + clanHomeHTML(st);
    }
    const nextHTML = tabsHTML() +
      '<div class="cl-panel" id="cl-panel" role="tabpanel" aria-labelledby="cl-tab-' + activeTab + '">' +
      content + '</div>';
    if (nextHTML === lastBodyHTML) {
      updateTimerText();
      return;
    }

    let focusInfo = null;
    try {
      const ae = document.activeElement;
      if (ae && bodyEl.contains && bodyEl.contains(ae)) {
        let key = ae.getAttribute ? ae.getAttribute('data-focus-key') : '';
        if (!key && ae.getAttribute) {
          const dk = ae.getAttribute('data-clan-input');
          if (dk) key = 'clan-input:' + dk;
        }
        if (!key && ae.id) key = 'id:' + ae.id;
        focusInfo = {
          key: key || '',
          start: typeof ae.selectionStart === 'number' ? ae.selectionStart : null,
          end: typeof ae.selectionEnd === 'number' ? ae.selectionEnd : null
        };
      }
    } catch (e) { focusInfo = null; }

    const prevScroll = bodyEl.scrollTop || 0;
    let prevChatScroll = null;
    try {
      const prevChat = bodyEl.querySelector('[data-clan-chat]');
      if (prevChat) prevChatScroll = prevChat.scrollTop || 0;
    } catch (e) { prevChatScroll = null; }
    const newChat = chatSignature(st) !== lastChatSig;
    lastChatSig = chatSignature(st);
    lastBodyHTML = nextHTML;
    bodyEl.innerHTML = nextHTML;
    if (resetScrollOnRender) {
      resetScrollOnRender = false;
      bodyEl.scrollTop = typeof tabScroll[activeTab] === 'number' ? tabScroll[activeTab] : 0;
    } else {
      bodyEl.scrollTop = prevScroll;
    }

    if (focusInfo && focusInfo.key) {
      try {
        let target = null;
        if (focusInfo.key.indexOf('clan-input:') === 0) {
          const dk = focusInfo.key.slice('clan-input:'.length);
          target = bodyEl.querySelector('[data-clan-input="' + escAttr(dk) + '"]');
        } else if (focusInfo.key.indexOf('id:') === 0) {
          const idv = focusInfo.key.slice(3);
          target = bodyEl.querySelector('[id="' + escAttr(idv) + '"]');
        } else {
          target = bodyEl.querySelector('[data-focus-key="' + escAttr(focusInfo.key) + '"]');
        }
        if (target && typeof target.focus === 'function') {
          try { target.focus({ preventScroll: true }); } catch (e) { try { target.focus(); } catch (e2) { /* ignore */ } }
          if (focusInfo.start != null && typeof target.setSelectionRange === 'function') {
            try {
              target.setSelectionRange(focusInfo.start, focusInfo.end != null ? focusInfo.end : focusInfo.start);
            } catch (e) { /* ignore */ }
          }
        }
      } catch (e) { /* ignore */ }
    }

    let chat = null;
    try { chat = bodyEl.querySelector('[data-clan-chat]'); } catch (e) { chat = null; }
    if (chat) {
      if (newChat) {
        try { chat.scrollTop = chat.scrollHeight; } catch (e) { /* ignore */ }
      } else if (prevChatScroll != null) {
        try { chat.scrollTop = prevChatScroll; } catch (e) { /* ignore */ }
      }
    }

    if (ui.confirm && pendingConfirmFocus) {
      pendingConfirmFocus = false;
      try {
        const box = bodyEl.querySelector('.cl-confirm');
        if (box && typeof box.scrollIntoView === 'function') {
          box.scrollIntoView({ block: 'center', behavior: 'auto' });
        }
        const yes = bodyEl.querySelector('[data-clan-act="confirm-yes"]');
        if (yes && typeof yes.focus === 'function') {
          try { yes.focus({ preventScroll: true }); } catch (e) { try { yes.focus(); } catch (e2) { /* ignore */ } }
        }
      } catch (e) { /* ignore */ }
    }
    if (ui.focusDonate) {
      ui.focusDonate = false;
      try {
        const form = bodyEl.querySelector('.cl-donate');
        if (form && typeof form.scrollIntoView === 'function') {
          form.scrollIntoView({ block: 'center', behavior: 'auto' });
        }
        const sel = bodyEl.querySelector('[data-clan-donate-unit]') || form;
        if (sel && typeof sel.focus === 'function') {
          try { sel.focus({ preventScroll: true }); } catch (e) { try { sel.focus(); } catch (e2) { /* ignore */ } }
        }
      } catch (e) { /* ignore */ }
    }

    updateTimerText();
    if (activeTab === 'war' && st && st.clan && st.lastWar) {
      const CC = clan();
      if (CC && typeof CC.markLastWarSeen === 'function') {
        try { CC.markLastWarSeen(st.lastWar); } catch (e) { /* ignore */ }
      }
    }
  }

  function updateTimerText() {
    if (!bodyEl) return;
    const el = bodyEl.querySelector('[data-clan-left]');
    if (!el) return;
    const st = state();
    const war = st && st.war;
    if (!war || !war.endsAt) return;
    const C = clan();
    const now = serverNow(st);
    const remain = Math.max(0, safeInt(war.endsAt, 0) - now);
    if (remain <= 0) {
      el.textContent = 'сезон завершён';
      const key = String(war.seasonId || '') + ':' + String(war.endsAt || '');
      if (seasonEndedKey !== key) {
        seasonEndedKey = key;
        requestRefresh(true);
      }
      return;
    }
    seasonEndedKey = '';
    if (C && C.formatLeft) el.textContent = C.formatLeft(remain);
  }

  function switchTab(next, focus) {
    next = normalizeTab(next);
    if (next === activeTab) return;
    sfx('click');
    tabScroll[activeTab] = bodyEl ? (bodyEl.scrollTop || 0) : 0;
    activeTab = next;
    ui.editProfile = false;
    ui.confirm = null;
    ui.applyClan = null;
    ui.actionError = '';
    ui.requestNotice = '';
    ui.donateError = '';
    pendingConfirmFocus = false;
    resetScrollOnRender = true;
    renderBody();
    if (next === 'rating') {
      const C = clan();
      const last = C && C.lastRating ? C.lastRating() : null;
      if (!last) requestRating(false);
    }
    if (next === 'war') {
      ui.warError = '';
      requestRefresh(true);
      const CC = clan();
      if (CC && typeof CC.flushOutbox === 'function') { try { CC.flushOutbox(); } catch (e) { /* ignore */ } }
    }
    if (next === 'chat') {
      try {
        const chat = bodyEl && bodyEl.querySelector('[data-clan-chat]');
        if (chat) chat.scrollTop = chat.scrollHeight;
      } catch (e) { /* ignore */ }
    }
    if (focus && bodyEl) {
      try {
        const t = bodyEl.querySelector('[data-clan-tab="' + next + '"]');
        if (t && typeof t.focus === 'function') t.focus({ preventScroll: true });
      } catch (e) { /* ignore */ }
    }
  }

  /* ---------- действия ---------- */
  function finishAction(res, okText, onSuccess, onError) {
    if (res && res.ok === true) {
      const text = typeof okText === 'function' ? okText(res) : okText;
      if (typeof onSuccess === 'function') {
        try { onSuccess(res); } catch (e) { /* ignore */ }
      }
      ui.actionError = '';
      if (activeTab === 'war') ui.warError = '';
      if (text) toast(text, 'good', '#i-check');
      scheduleRender();
      return true;
    }
    const code = (res && res.error) || 'error';
    const msg = errorText(code);
    ui.actionError = msg;
    if (activeTab === 'war') ui.warError = msg;
    if (typeof onError === 'function') {
      try { onError(res, msg, code); } catch (e) { /* ignore */ }
    }
    toast(msg, 'bad', '#i-x');
    scheduleRender();
    return false;
  }

  function runAction(fn, okText, onSuccess, act, onError) {
    if (actionBusy) return Promise.resolve({ ok: false, busy: true });
    actionBusy = true;
    ui.busyAct = act || '';
    ui.actionError = '';
    if (activeTab === 'war') ui.warError = '';
    scheduleRender();
    return Promise.resolve().then(fn).then(function (res) {
      actionBusy = false;
      ui.busyAct = '';
      finishAction(res, okText, onSuccess, onError);
      return res;
    }, function () {
      actionBusy = false;
      ui.busyAct = '';
      const errRes = { ok: false, error: 'offline', offline: true };
      finishAction(errRes, okText, onSuccess, onError);
      return errRes;
    });
  }

  function pickMirror(mirrorId) {
    const C = clan();
    if (!C || !mirrorId) return;
    if (actionBusy) return;
    actionBusy = true;
    ui.busyAct = 'war-attack';
    ui.warError = '';
    sfx('click');
    scheduleRender();
    Promise.resolve(C.attackMirror(mirrorId)).then(function (res) {
      actionBusy = false;
      ui.busyAct = '';
      if (res && res.ok === true) {
        if (isOpen()) closeClan(true);
        return;
      }
      ui.warError = errorText(res && res.error);
      toast(ui.warError, 'bad', '#i-x');
      scheduleRender();
      requestRefresh(true);
    }, function () {
      actionBusy = false;
      ui.busyAct = '';
      ui.warError = errorText('offline');
      toast(ui.warError, 'bad', '#i-x');
      scheduleRender();
    });
  }

  function donateErrorText(res, req) {
    const code = (res && res.error) || 'error';
    let msg = errorText(code);
    if (code === 'fortress_full') {
      const rem = res && res.remaining != null ? safeInt(res.remaining, 0) : (req ? safeInt(req.remaining, 0) : null);
      if (rem != null && rem <= 0) msg = 'В крепости нет свободных мест.';
      else if (rem != null) msg = 'В крепости осталось ' + fmt(rem) + ' свободных мест — уменьши количество.';
    }
    return msg;
  }

  function doSearch() {
    const C = clan();
    if (!C || ui.searchLoading) return;
    ui.searchLoading = true; ui.searchError = '';
    scheduleRender();
    Promise.resolve(C.search(ui.searchQ)).then(function (res) {
      ui.searchLoading = false;
      if (!res || res.ok !== true) ui.searchError = errorText(res && res.error);
      scheduleRender();
    }, function () { ui.searchLoading = false; ui.searchError = errorText('offline'); scheduleRender(); });
  }

  function doChatSend() {
    const C = clan();
    if (!C) return;
    const text = String(ui.chatText || '').trim();
    if (!text) return;
    runAction(function () { return C.sendChat(text); }, null, function () {
      if (String(ui.chatText || '').trim() === text) ui.chatText = '';
    }, 'chat-send');
  }

  function onBodyClick(ev) {
    const target = ev.target && ev.target.closest ? ev.target.closest('[data-clan-tab],[data-clan-act]') : null;
    if (!target) return;
    ev.preventDefault();
    ev.stopPropagation();
    const tab = target.getAttribute('data-clan-tab');
    if (tab != null) { switchTab(tab, true); return; }
    const act = target.getAttribute('data-clan-act');
    if (!act) return;
    if (act === 'back') {
      sfx('click');
      closeClan();
      return;
    }
    const C = clan();
    if (!C) return;
    const st = state();
    if (target.disabled || target.getAttribute('aria-disabled') === 'true') return;
    ui.requestNotice = '';

    if (act === 'refresh-all') {
      ui.actionError = '';
      if (activeTab === 'rating') requestRating(true);
      else requestRefresh(true);
      return;
    }
    if (act === 'create') {
      const req = createRequirements();
      ui.createError = '';
      if (req.known && !req.ok) {
        ui.createError = 'Пока не хватает: ' + createMissingText(req) + '.';
        scheduleRender();
        return;
      }
      const name = String(ui.createName || '').trim();
      const tag = String(ui.createTag || '').trim();
      if (!name || !tag) {
        ui.createError = !name ? 'Введи название клана.' : 'Введи тег клана.';
        scheduleRender();
        return;
      }
      ui.confirm = { type: 'create', name: name, tag: tag, description: ui.createDesc };
      pendingConfirmFocus = true;
      scheduleRender();
      return;
    }
    if (act === 'search') {
      doSearch();
      return;
    }
    if (act === 'pick-apply') {
      const id = target.getAttribute('data-clan-id') || null;
      if (!id || ui.applied[id]) return;
      if (ui.applyClan !== id) ui.applyMsg = '';
      ui.applyClan = id;
      ui.applyError = '';
      scheduleRender();
      return;
    }
    if (act === 'apply-cancel') {
      ui.applyClan = null; ui.applyMsg = ''; ui.applyError = '';
      scheduleRender();
      return;
    }
    if (act === 'apply-send') {
      const cid = target.getAttribute('data-clan-id') || ui.applyClan;
      if (!cid) { toast(errorText('bad_target'), 'bad', '#i-x'); return; }
      const msg = ui.applyMsg;
      const last = C && C.lastSearch ? C.lastSearch() : null;
      const found = last && Array.isArray(last.clans)
        ? last.clans.find(function (x) { return x.id === cid; }) : null;
      runAction(function () { return C.apply(cid, msg); }, function () {
        return found ? ('Заявка в [' + found.tag + '] ' + found.name + ' отправлена') : 'Заявка отправлена';
      }, function () {
        ui.applied[cid] = true;
        ui.applyError = '';
        if (ui.applyClan === cid) { ui.applyClan = null; ui.applyMsg = ''; }
      }, 'apply-send', function (res, errMsg, code) {
        ui.applyError = errMsg;
        if (code === 'already_applied') {
          ui.applied[cid] = true;
          if (ui.applyClan === cid) { ui.applyClan = null; ui.applyMsg = ''; }
        }
      });
      return;
    }
    if (act === 'accept') { runAction(function () { return C.accept(target.getAttribute('data-app')); }, 'Игрок принят в клан'); return; }
    if (act === 'reject') {
      const appId = target.getAttribute('data-app') || '';
      const apps = st && Array.isArray(st.applications) ? st.applications : [];
      const app = apps.find(function (a) { return String(a.id) === String(appId); });
      ui.confirm = { type: 'reject-app', appId: appId, name: app ? app.name : '' };
      pendingConfirmFocus = true;
      scheduleRender();
      return;
    }
    if (act === 'invite-send') {
      const name = String(ui.inviteName || '').trim();
      if (!name) { toast('Введи имя игрока', 'bad', '#i-people'); return; }
      runAction(function () { return C.invite(name); }, 'Приглашение отправлено', function () {
        if (String(ui.inviteName || '').trim() === name) ui.inviteName = '';
      }, 'invite-send');
      return;
    }
    if (act === 'invite-accept') {
      runAction(function () { return C.acceptInvite(target.getAttribute('data-invite')); }, 'Добро пожаловать в клан!');
      return;
    }
    if (act === 'invite-decline') {
      runAction(function () { return C.declineInvite(target.getAttribute('data-invite')); }, 'Приглашение отклонено');
      return;
    }
    if (act === 'chat-send') {
      doChatSend();
      return;
    }
    if (act === 'reinforce-request') {
      runAction(function () { return C.requestReinforce(); }, 'Запрос подкрепления отправлен в чат', null, 'reinforce-request');
      return;
    }
    if (act === 'reinforce-cancel') {
      let reqId = target.getAttribute('data-request') || '';
      if (!reqId) {
        const mine = myOpenRequest(st);
        reqId = mine && mine.id != null ? String(mine.id) : '';
      }
      runAction(function () { return C.cancelReinforce(reqId || undefined); }, 'Запрос отменён', function () {
        ui.donate = null; ui.donateError = '';
      }, 'reinforce-cancel');
      return;
    }
    if (act === 'reinforce-donate') {
      const reqId = target.getAttribute('data-request') || '';
      if (!reqId) return;
      ui.donate = { requestId: String(reqId), unitId: '', count: '1' };
      ui.donateError = '';
      ui.focusDonate = true;
      scheduleRender();
      return;
    }
    if (act === 'donate-cancel') {
      ui.donate = null; ui.donateError = '';
      scheduleRender();
      return;
    }
    if (act === 'donate-send') {
      const d = ui.donate;
      if (!d || !d.requestId) return;
      const ctx = donateContext(st);
      if (!ctx || !ctx.req) {
        toast(errorText('request_not_found'), 'bad', '#i-x');
        ui.donate = null;
        scheduleRender();
        return;
      }
      const req = ctx.req;
      if (!ctx.unit) {
        toast('В армии нет войск для подкрепления', 'bad', '#i-x');
        return;
      }
      if (ctx.maxCount < 1) {
        const maxByFort = Math.floor(ctx.remaining / ctx.unit.housing);
        toast(maxByFort < 1 ? errorText('fortress_full') : errorText('not_enough_troops'), 'bad', '#i-x');
        return;
      }
      const count = Math.max(1, Math.min(ctx.count, ctx.maxCount));
      const reqId = String(d.requestId);
      const unit = ctx.unit;
      runAction(function () { return C.donate(reqId, unit.id, count); }, function () {
        return 'Войска отправлены: ' + unit.name + ' ×' + fmt(count) + ' → ' + req.name;
      }, function () {
        ui.donate = null; ui.donateError = '';
      }, 'donate-send', function (res, errMsg, code) {
        ui.donateError = donateErrorText(res, req);
        void errMsg; void code;
      });
      return;
    }
    if (act === 'toggle-edit') {
      if (!ui.editProfile && st && st.clan) {
        ui.editName = st.clan.name || '';
        ui.editTag = st.clan.tag || '';
        ui.editDesc = st.clan.description || '';
      }
      ui.editProfile = !ui.editProfile;
      scheduleRender();
      return;
    }
    if (act === 'cancel-edit') { ui.editProfile = false; scheduleRender(); return; }
    if (act === 'save-settings') {
      const payload = { description: ui.editDesc };
      if (st && st.can && st.can.editName) { payload.name = ui.editName; payload.tag = ui.editTag; }
      runAction(function () { return C.settings(payload); }, 'Профиль клана сохранён', function () {
        ui.editProfile = false;
      });
      return;
    }
    if (act === 'set-role') {
      runAction(function () {
        return C.setRole(target.getAttribute('data-member'), target.getAttribute('data-role'));
      }, 'Роли обновлены');
      return;
    }
    if (act === 'roster-all' || act === 'roster-none') {
      const members = st && st.clan && Array.isArray(st.clan.members) ? st.clan.members : [];
      const maxRoster = Math.max(1, safeInt(st && st.war && st.war.maxRoster, 20));
      if (act === 'roster-all') {
        ui.roster = new Set(members.slice(0, maxRoster).map(function (m) { return m.id; }));
      } else {
        ui.roster = new Set();
      }
      ui.rosterAuto = false;
      scheduleRender();
      return;
    }
    if (act === 'ask-confirm') {
      const ctype = target.getAttribute('data-confirm') || 'leave';
      ui.confirm = {
        type: ctype,
        memberId: target.getAttribute('data-member') || '',
        name: target.getAttribute('data-name') || ''
      };
      if (ctype === 'disband' && st && st.clan) {
        ui.confirm.tag = st.clan.tag || '';
        ui.confirm.name = st.clan.name || '';
      }
      pendingConfirmFocus = true;
      scheduleRender();
      return;
    }
    if (act === 'confirm-no') { ui.confirm = null; pendingConfirmFocus = false; scheduleRender(); return; }
    if (act === 'confirm-yes') {
      const c = ui.confirm;
      if (!c) return;
      if (c.type === 'create') {
        runAction(function () { return C.create(c.name, c.tag, c.description); }, function () {
          return 'Клан создан! Теперь пригласи игроков или напиши в чат.';
        }, function () {
          ui.createName = ''; ui.createTag = ''; ui.createDesc = '';
          ui.createError = '';
          ui.confirm = null; pendingConfirmFocus = false;
        }, 'create', function (res, errMsg) {
          ui.confirm = null; pendingConfirmFocus = false;
          ui.createError = errMsg;
        });
      } else if (c.type === 'reject-app') {
        runAction(function () { return C.reject(c.appId); }, 'Заявка отклонена', function () {
          ui.confirm = null; pendingConfirmFocus = false;
        }, 'confirm-yes', function () {
          ui.confirm = null; pendingConfirmFocus = false;
        });
      } else if (c.type === 'war-enter') {
        const roster = Array.isArray(c.roster) ? c.roster : [];
        runAction(function () { return C.enterWar(roster); }, function (res) {
          return res && res.matched ? 'Соперник найден — война началась!' : 'Клан ждёт соперника';
        }, function () {
          ui.confirm = null; pendingConfirmFocus = false; ui.warError = '';
        }, 'war-enter', function (res, errMsg) {
          ui.confirm = null; pendingConfirmFocus = false;
          if (activeTab === 'war') ui.warError = errMsg;
        });
      } else if (c.type === 'kick') {
        runAction(function () { return C.kick(c.memberId); }, 'Игрок исключён', function () {
          ui.confirm = null; pendingConfirmFocus = false;
        }, 'confirm-yes');
      } else if (c.type === 'transfer') {
        runAction(function () { return C.transfer(c.memberId); }, 'Лидерство передано', function () {
          ui.confirm = null; pendingConfirmFocus = false;
        }, 'confirm-yes');
      } else if (c.type === 'disband') {
        runAction(function () { return C.disband(); }, 'Клан распущен', function () {
          ui.confirm = null; pendingConfirmFocus = false;
          ui.editProfile = false;
          activeTab = 'home';
        }, 'confirm-yes');
      } else if (c.type === 'leave') {
        runAction(function () { return C.leave(); }, 'Ты вышел из клана', function () {
          ui.confirm = null; pendingConfirmFocus = false;
          ui.editProfile = false;
          activeTab = 'home';
        }, 'confirm-yes');
      }
      return;
    }
    if (act === 'rating-refresh') { requestRating(true); return; }
    if (act === 'war-enter') {
      const roster = ui.roster && ui.roster instanceof Set ? Array.from(ui.roster) : [];
      if (!roster.length) { toast('Выбери хотя бы одного участника', 'bad', '#i-people'); return; }
      if (roster.length > 20) { toast('В войне участвует до 20 игроков', 'bad', '#i-people'); return; }
      const waiting = !!(st && st.war && st.war.waiting && !st.war.matched);
      if (waiting) {
        ui.warError = '';
        runAction(function () { return C.enterWar(roster); }, function (res) {
          return res && res.matched ? 'Соперник найден — война началась!' : 'Клан ждёт соперника';
        }, function () { ui.warError = ''; }, 'war-enter');
      } else {
        ui.confirm = { type: 'war-enter', count: roster.length, roster: roster };
        pendingConfirmFocus = true;
        scheduleRender();
      }
      return;
    }
    if (act === 'war-cancel') {
      runAction(function () { return C.cancelWar(); }, 'Участие в войне отменено', function () { ui.warError = ''; }, 'war-cancel');
      return;
    }
    if (act === 'war-attack') {
      pickMirror(target.getAttribute('data-mirror'));
      return;
    }
  }

  function syncChatSendDom() {
    if (!bodyEl || !bodyEl.querySelector) return;
    try {
      const btn = bodyEl.querySelector('[data-clan-act="chat-send"]');
      if (!btn) return;
      const empty = !String(ui.chatText || '').trim();
      if ('disabled' in btn) btn.disabled = empty || actionBusy;
    } catch (e) { /* ignore */ }
  }

  function onBodyInput(ev) {
    const target = ev.target;
    if (!target || !target.getAttribute) return;
    const key = target.getAttribute('data-clan-input');
    if (key === 'donateCount') {
      if (ui.donate) {
        ui.donate.count = target.value || '';
        const ctx = donateContext(state());
        if (ctx && ctx.maxCount >= 1) {
          const raw = safeInt(target.value, 0);
          if (raw > ctx.maxCount) {
            ui.donate.count = String(ctx.maxCount);
            if ('value' in target) target.value = String(ctx.maxCount);
          } else if (raw < 1 && String(target.value || '').trim() !== '') {
            ui.donate.count = '1';
          }
        }
        syncDonateFormDom();
      }
      return;
    }
    if (key === 'chatText') {
      ui.chatText = target.value || '';
      syncChatSendDom();
      return;
    }
    if (key === 'memberQ') {
      ui.memberQ = target.value || '';
      scheduleRender();
      return;
    }
    if (key && Object.prototype.hasOwnProperty.call(ui, key)) {
      ui[key] = target.value || '';
    }
  }

  function onBodyChange(ev) {
    const target = ev.target;
    if (!target || !target.getAttribute) return;
    const isDonateUnit = target.hasAttribute
      ? target.hasAttribute('data-clan-donate-unit')
      : (target.getAttribute('data-clan-donate-unit') != null);
    if (isDonateUnit) {
      if (ui.donate) {
        ui.donate.unitId = target.value || '';
        donateContext(state());
        scheduleRender();
      }
      return;
    }
    if (target.hasAttribute && target.hasAttribute('data-clan-roster')) {
      if (!ui.roster || !(ui.roster instanceof Set)) ui.roster = new Set();
      const id = target.getAttribute('data-clan-roster') || target.value;
      if (target.checked) {
        if (ui.roster.size >= 20 && !ui.roster.has(id)) {
          target.checked = false;
          toast('В войне участвует до 20 игроков', 'bad', '#i-people');
          return;
        }
        ui.roster.add(id);
      } else {
        ui.roster.delete(id);
      }
      ui.rosterAuto = false;
      const cnt = bodyEl && bodyEl.querySelector('[data-clan-roster-count]');
      if (cnt) cnt.textContent = String(ui.roster.size);
    }
  }

  function onBodyKeydown(ev) {
    if (!ev || !ev.target) return;
    const key = ev.key;
    const inputKey = ev.target.getAttribute ? ev.target.getAttribute('data-clan-input') : '';
    if (key === 'Enter' && inputKey === 'searchQ') {
      ev.preventDefault(); if (ev.stopPropagation) ev.stopPropagation();
      doSearch();
      return;
    }
    if (key === 'Enter' && inputKey === 'chatText') {
      ev.preventDefault(); if (ev.stopPropagation) ev.stopPropagation();
      if (!actionBusy && String(ui.chatText || '').trim()) doChatSend();
      return;
    }
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
    const tabEl = ev.target.closest ? ev.target.closest('[data-clan-tab]') : null;
    if (!tabEl) return;
    ev.preventDefault(); ev.stopPropagation();
    let i = TAB_ORDER.indexOf(activeTab);
    if (key === 'ArrowRight') i = (i + 1) % TAB_ORDER.length;
    else if (key === 'ArrowLeft') i = (i - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    else if (key === 'Home') i = 0;
    else i = TAB_ORDER.length - 1;
    switchTab(TAB_ORDER[i], true);
  }

  /* ---------- жизненный цикл сцены ---------- */
  function isOpen() {
    return !!(sceneEl && sceneEl.isConnected !== false && bodyEl);
  }

  function hideChrome() {
    if (chromeHidden) return;
    chromeHidden = true;
    try {
      const hud = document.getElementById('hud');
      if (hud) {
        hudPrevDisplay = hud.style ? hud.style.display : null;
        if (hud.style) hud.style.display = 'none';
      }
      if (Sky.UI && Sky.UI.setDockVisible) Sky.UI.setDockVisible(false);
    } catch (e) { /* ignore */ }
  }
  function restoreChrome() {
    if (!chromeHidden) return;
    chromeHidden = false;
    try {
      const hud = document.getElementById('hud');
      if (hud && hud.style) hud.style.display = hudPrevDisplay || '';
      hudPrevDisplay = null;
      if (Sky.UI && Sky.UI.setDockVisible) Sky.UI.setDockVisible(true);
    } catch (e) { /* ignore */ }
  }

  function pushHistory() {
    if (historyPushed) return;
    try {
      if (typeof window !== 'undefined' && window.history && typeof window.history.pushState === 'function') {
        window.history.pushState({ skyScene: 'clan' }, '');
        historyPushed = true;
      }
    } catch (e) { /* ignore */ }
  }
  function consumeHistory() {
    if (!historyPushed) return;
    historyPushed = false;
    try {
      if (typeof window !== 'undefined' && window.history && window.history.state &&
          window.history.state.skyScene === 'clan' && typeof window.history.back === 'function') {
        window.history.back();
      }
    } catch (e) { /* ignore */ }
  }
  function onPopState() {
    historyPushed = false;
    if (isOpen()) closeClan(true);
  }

  function onDocKeydown(ev) {
    if (!isOpen() || !ev) return;
    if (ev.key !== 'Escape' && ev.key !== 'Esc') return;
    if (ev.defaultPrevented) return;
    let modalOpen = false;
    try { modalOpen = !!(document.querySelector && document.querySelector('#modal-root .modal-bg')); } catch (e) { modalOpen = false; }
    if (modalOpen) return;
    if (ev.preventDefault) ev.preventDefault();
    if (ev.stopPropagation) ev.stopPropagation();
    if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
    handleBackAction();
  }
  function bindDocKeys() {
    if (docKeyBound) return;
    try {
      if (typeof document.addEventListener === 'function') {
        document.addEventListener('keydown', onDocKeydown, true);
        docKeyBound = true;
      }
    } catch (e) { /* ignore */ }
  }
  function unbindDocKeys() {
    if (!docKeyBound) return;
    docKeyBound = false;
    try { if (typeof document.removeEventListener === 'function') document.removeEventListener('keydown', onDocKeydown, true); } catch (e) { /* ignore */ }
  }
  function bindPopState() {
    if (popBound) return;
    try {
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('popstate', onPopState);
        popBound = true;
      }
    } catch (e) { /* ignore */ }
  }
  function unbindPopState() {
    if (!popBound) return;
    popBound = false;
    try { if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('popstate', onPopState); } catch (e) { /* ignore */ }
  }

  function onTouchStart(ev) {
    try {
      const t = ev && ev.touches && ev.touches[0];
      if (!t) { touchStart = null; return; }
      touchStart = { x: Number(t.clientX) || 0, y: Number(t.clientY) || 0, at: Date.now() };
    } catch (e) { touchStart = null; }
  }
  function onTouchEnd(ev) {
    const s = touchStart;
    touchStart = null;
    if (!s || !isOpen()) return;
    try {
      const t = ev && ev.changedTouches && ev.changedTouches[0];
      if (!t) return;
      const dx = (Number(t.clientX) || 0) - s.x;
      const dy = (Number(t.clientY) || 0) - s.y;
      if (s.x <= 48 && dx >= 70 && Math.abs(dy) <= 60 && Date.now() - s.at <= 800) {
        handleBackAction();
      }
    } catch (e) { /* ignore */ }
  }
  function bindSwipe() {
    if (swipeBound || !sceneEl || typeof sceneEl.addEventListener !== 'function') return;
    swipeBound = true;
    try {
      sceneEl.addEventListener('touchstart', onTouchStart, { passive: true });
      sceneEl.addEventListener('touchend', onTouchEnd, { passive: true });
    } catch (e) { /* ignore */ }
  }
  function unbindSwipe() {
    if (!swipeBound) return;
    swipeBound = false;
    if (!sceneEl || typeof sceneEl.removeEventListener !== 'function') return;
    try {
      sceneEl.removeEventListener('touchstart', onTouchStart);
      sceneEl.removeEventListener('touchend', onTouchEnd);
    } catch (e) { /* ignore */ }
  }

  function handleBackAction() {
    if (!isOpen()) return false;
    if (ui.confirm) { ui.confirm = null; pendingConfirmFocus = false; scheduleRender(); return true; }
    if (ui.editProfile) { ui.editProfile = false; scheduleRender(); return true; }
    if (ui.donate) { ui.donate = null; ui.donateError = ''; scheduleRender(); return true; }
    closeClan(false);
    return true;
  }

  function bindBus() {
    if (busBound || !Sky.Bus || typeof Sky.Bus.on !== 'function') return;
    busBound = true;
    Sky.Bus.on('clan:changed', function () {
      if (isOpen()) scheduleRender();
      else if (sceneEl) cleanupSceneState(true, true);
    });
    Sky.Bus.on('scene:changed', function (name) {
      if (name === 'clan') return;
      if (isOpen()) cleanupSceneState(true, true);
    });
    Sky.Bus.on('game:reset', function () {
      if (isOpen()) closeClan(true);
      cleanupSceneState(true, false);
    });
  }

  function cleanupSceneState(clearUi, preserveDrafts) {
    stopTimers();
    unbindDocKeys();
    unbindPopState();
    unbindSwipe();
    if (sceneEl && typeof sceneEl.removeEventListener === 'function') {
      try {
        sceneEl.removeEventListener('click', onBodyClick);
        sceneEl.removeEventListener('input', onBodyInput);
        sceneEl.removeEventListener('change', onBodyChange);
        sceneEl.removeEventListener('keydown', onBodyKeydown);
      } catch (e) { /* ignore */ }
    }
    sceneEl = null;
    headEl = null;
    bodyEl = null;
    lastBodyHTML = '';
    lastHeadHTML = '';
    lastChatSig = '';
    pendingConfirmFocus = false;
    resetScrollOnRender = false;
    restoreChrome();
    if (clearUi) resetUi(!!preserveDrafts);
  }

  function startTimers() {
    stopTimers();
    if (typeof setInterval !== 'function') return;
    tickTimer = setInterval(function () {
      if (!isOpen()) { cleanupSceneState(true, true); return; }
      updateTimerText();
    }, 1000);
    pollTimer = setInterval(function () {
      if (!isOpen()) { cleanupSceneState(true, true); return; }
      if (actionBusy) return;
      if (!authAvailable()) return;
      if (activeTab === 'rating') { requestRating(false); return; }
      requestRefresh(false);
    }, 6000);
  }
  function stopTimers() {
    if (pollTimer) { try { clearInterval(pollTimer); } catch (e) { /* ignore */ } pollTimer = null; }
    if (tickTimer) { try { clearInterval(tickTimer); } catch (e) { /* ignore */ } tickTimer = null; }
  }

  function enterScene(params) {
    params = params || {};
    const root = document.getElementById('scene-ui');
    if (!root) throw new Error('нет #scene-ui');
    if (!Sky.Clan) { toast('Кланы загружаются…', 'bad', '#i-clock'); throw new Error('Sky.Clan не загружен'); }
    activeTab = normalizeTab(params.view || activeTab);
    returnFrom = params.from ? String(params.from) : '';
    resetUi(true);
    sfx('open');
    root.innerHTML = '<div class="clan-scene" data-clan-scene>' +
      '<div class="clan-bg" aria-hidden="true"><i></i><i></i><i></i></div>' +
      '<header class="clan-head" data-clan-head></header>' +
      '<div class="clan-body" data-clan-body tabindex="-1"></div>' +
      '</div>';
    sceneEl = root.querySelector('.clan-scene');
    headEl = root.querySelector('[data-clan-head]');
    bodyEl = root.querySelector('[data-clan-body]');
    if (!sceneEl || !bodyEl) throw new Error('не удалось построить сцену клана');
    try { bodyEl.setAttribute('role', 'region'); bodyEl.setAttribute('aria-label', 'Разделы клана'); } catch (e) { /* ignore */ }
    if (typeof sceneEl.addEventListener === 'function') {
      sceneEl.addEventListener('click', onBodyClick);
      sceneEl.addEventListener('input', onBodyInput);
      sceneEl.addEventListener('change', onBodyChange);
      sceneEl.addEventListener('keydown', onBodyKeydown);
    }
    hideChrome();
    bindBus();
    bindDocKeys();
    bindPopState();
    bindSwipe();
    pushHistory();
    lastBodyHTML = '';
    lastHeadHTML = '';
    lastChatSig = '';
    resetScrollOnRender = true;
    tabScroll[activeTab] = 0;
    startTimers();
    renderBody();
    requestRefresh(true);
    if (activeTab === 'rating') requestRating(false);
    if (activeTab === 'chat') {
      try {
        const chat = bodyEl.querySelector('[data-clan-chat]');
        if (chat) chat.scrollTop = chat.scrollHeight;
      } catch (e) { /* ignore */ }
    }
    const C = clan();
    if (C && typeof C.flushOutbox === 'function') { try { C.flushOutbox(); } catch (e) { /* ignore */ } }
    return true;
  }

  function exitScene() {
    const reopen = reopenPending;
    reopenPending = false;
    const hadHistory = historyPushed;
    cleanupSceneState(true, true);
    /* Ушли в другую сцену (например, в бой) не через «Назад»: убираем
       свою запись истории, чтобы системная кнопка «Назад» не застряла. */
    if (hadHistory && !reopen) {
      historyPushed = false;
      try {
        if (typeof window !== 'undefined' && window.history && window.history.state &&
            window.history.state.skyScene === 'clan' && typeof window.history.back === 'function') {
          window.history.back();
        }
      } catch (e) { /* ignore */ }
    }
  }

  function closeClan(silent) {
    if (!isOpen()) { cleanupSceneState(true, true); return; }
    const from = returnFrom;
    consumeHistory();
    const Scenes = Sky.Scenes;
    let moved = false;
    if (Scenes && typeof Scenes.go === 'function') {
      try {
        const res = Scenes.go('village');
        moved = !(res && res.ok === false);
      } catch (e) { moved = false; }
    }
    if (!moved) cleanupSceneState(true, true);
    if (from === 'progress' && UI && typeof UI.openProgress === 'function') {
      try { UI.openProgress('now'); } catch (e) { /* ignore */ }
    }
    void silent;
  }

  function openClan(view, opts) {
    opts = opts || {};
    const C = clan();
    if (!C) { toast('Кланы загружаются…', 'bad', '#i-clock'); return false; }
    const nextTab = normalizeTab(view);
    const Scenes = Sky.Scenes;
    if (!Scenes || typeof Scenes.go !== 'function' || !Scenes.map || !Scenes.map.clan) return false;
    activeTab = nextTab;
    if (!opts.keepDrafts) resetUi(true);
    reopenPending = Scenes.currentName === 'clan';
    const res = Scenes.go('clan', { view: nextTab, from: opts.from || '' });
    reopenPending = false;
    return !(res && res.ok === false);
  }

  const scene = {
    blockPan: true,
    enter: enterScene,
    exit: exitScene,
    tab: function () { return activeTab; },
    isOpen: isOpen
  };
  if (Sky.Scenes && typeof Sky.Scenes.register === 'function') {
    try { Sky.Scenes.register('clan', scene); } catch (e) { /* ignore */ }
  }

  UI.openClan = openClan;
  UI.closeClan = closeClan;
  UI._clanIsOpen = function () { return isOpen(); };
  UI._clanRefresh = scheduleRender;
  UI._clanReset = function () { closeClan(true); cleanupSceneState(true, false); };
  UI._clanScene = scene;
  UI._clanBack = handleBackAction;

  {
    const prevPlatformBack = UI._onPlatformBack;
    UI._onPlatformBack = function () {
      if (isOpen()) return handleBackAction();
      return typeof prevPlatformBack === 'function' ? prevPlatformBack() : false;
    };
  }
})();
