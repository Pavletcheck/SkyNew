/* SkyNew — UI клана: вкладки «Клан», «Рейтинг», «Война».
 * Одна модалка .clan-modal; сервер — источник истины (Sky.Clan). */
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

  let modalEl = null;
  let bodyEl = null;
  let activeTab = 'home';
  let refreshQueued = false;
  let pollTimer = null;
  let tickTimer = null;
  let busBound = false;
  let actionBusy = false;
  let lastBodyHTML = '';
  let lastChatSig = '';
  let ratingSeq = 0;
  let ratingPromise = null;
  let pendingConfirmFocus = false;
  let seasonEndedKey = '';
  let uiServerOffset = null;
  let lastStateRef = null;
  const ui = {
    createName: '', createTag: '', createDesc: '',
    searchQ: '', searchLoading: false, searchError: '',
    applyClan: null, applyMsg: '',
    chatText: '',
    editProfile: false,
    editName: '', editTag: '', editDesc: '',
    inviteName: '',
    confirm: null,
    roster: null,
    ratingLoading: false,
    ratingError: '',
    ratingStale: false,
    warError: '',
    actionError: '',
    donate: null
  };

  function resetUi() {
    ui.createName = ''; ui.createTag = ''; ui.createDesc = '';
    ui.searchQ = ''; ui.searchLoading = false; ui.searchError = '';
    ui.applyClan = null; ui.applyMsg = '';
    ui.chatText = '';
    ui.editProfile = false;
    ui.editName = ''; ui.editTag = ''; ui.editDesc = '';
    ui.inviteName = '';
    ui.confirm = null;
    ui.roster = null;
    ui.ratingLoading = false;
    ui.ratingError = '';
    ui.ratingStale = false;
    ui.warError = '';
    ui.actionError = '';
    ui.donate = null;
    pendingConfirmFocus = false;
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
      '.clan-modal .modal-body{padding-bottom:14px;}',
      '.cl-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:0 0 10px;}',
      '.cl-tab{min-height:48px;border-radius:14px;border:3px solid var(--line);background:#22304d;color:var(--dim);',
      '  font:inherit;font-size:14px;font-weight:900;display:flex;align-items:center;justify-content:center;gap:5px;cursor:pointer;min-width:0;}',
      '.cl-tab svg{width:20px;height:20px;flex:none;}',
      '.cl-tab.on{background:linear-gradient(180deg,#ffe28a,var(--accent-2));color:#3a2a00;border-color:#ffe9a8;}',
      '.cl-card{border-radius:16px;border:2px solid rgba(255,255,255,.1);background:rgba(0,0,0,.22);padding:10px;margin:0 0 9px;overflow-wrap:anywhere;}',
      '.cl-card h4{margin:0 0 7px;font-size:15px;color:#ffe9a8;display:flex;align-items:center;gap:6px;}',
      '.cl-card h4 svg{width:20px;height:20px;flex:none;}',
      '.cl-note{font-size:12px;color:var(--dim);line-height:1.3;margin:4px 0 7px;overflow-wrap:anywhere;}',
      '.cl-field{display:flex;flex-direction:column;gap:4px;margin:0 0 7px;}',
      '.cl-field label{font-size:12px;color:var(--dim);font-weight:800;}',
      '.cl-input,.cl-ta,.cl-sel{width:100%;box-sizing:border-box;border-radius:12px;border:2px solid var(--line);',
      '  background:rgba(0,0,0,.3);color:var(--text);font:inherit;font-size:16px;padding:8px 10px;min-height:44px;}',
      '.cl-ta{min-height:64px;resize:vertical;line-height:1.3;}',
      '.cl-input:focus,.cl-ta:focus{outline:2px solid var(--accent);outline-offset:0;}',
      '.cl-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center;}',
      '.cl-row .btn{min-height:44px;padding:4px 10px;font-size:13px;line-height:1.1;flex:1 1 auto;white-space:normal;}',
      '.cl-member{display:flex;gap:7px;align-items:center;padding:6px 7px;border-radius:12px;background:rgba(0,0,0,.2);margin:0 0 5px;flex-wrap:wrap;}',
      '.cl-member-main{flex:1 1 140px;min-width:0;line-height:1.2;overflow-wrap:anywhere;}',
      '.cl-member-main b{display:block;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.cl-member-main span{font-size:11px;color:var(--dim);overflow-wrap:anywhere;}',
      '.cl-member .btn{min-height:40px;padding:3px 8px;font-size:12.5px;flex:0 1 auto;}',
      '.cl-role{font-size:11px;font-weight:900;padding:2px 6px;border-radius:999px;background:rgba(255,207,87,.18);color:#ffe9a8;}',
      '.cl-role.officer{background:rgba(127,183,255,.2);color:#cfe6ff;}',
      '.cl-role.leader{background:rgba(184,247,196,.18);color:#b8f7c4;}',
      '.cl-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;background:rgba(0,0,0,.25);',
      '  color:#cfe0ff;font-size:12px;font-weight:800;}',
      '.cl-chat{max-height:190px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;margin:0 0 7px;padding:4px;',
      '  border-radius:12px;background:rgba(0,0,0,.22);}',
      '.cl-msg{font-size:13px;line-height:1.25;overflow-wrap:anywhere;}',
      '.cl-msg b{color:#ffe9a8;font-size:12px;}',
      '.cl-msg small{color:var(--dim);font-size:10px;margin-left:4px;}',
      '.cl-msg.cl-req{border-radius:10px;background:rgba(255,207,87,.1);border:1px solid rgba(255,207,87,.25);padding:5px 6px;}',
      '.cl-msg.cl-req .btn{min-height:36px;padding:3px 8px;font-size:12px;margin-top:4px;}',
      '.cl-empty{font-size:13px;color:var(--dim);text-align:center;padding:12px 6px;line-height:1.3;overflow-wrap:anywhere;}',
      '.cl-empty svg{width:22px;height:22px;vertical-align:middle;}',
      '.cl-list-row{display:flex;gap:7px;align-items:center;padding:7px 8px;border-radius:12px;background:rgba(0,0,0,.2);margin:0 0 6px;flex-wrap:wrap;}',
      '.cl-list-row.me{border:2px solid rgba(255,207,87,.45);}',
      '.cl-list-row .btn{min-height:40px;padding:3px 8px;font-size:12.5px;flex:0 1 auto;white-space:normal;}',
      '.cl-rank{width:28px;text-align:center;font-weight:900;color:#ffe9a8;flex:none;}',
      '.cl-list-main{flex:1 1 130px;min-width:0;line-height:1.2;overflow-wrap:anywhere;}',
      '.cl-list-main b{font-size:14px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.cl-list-main span{font-size:11px;color:var(--dim);overflow-wrap:anywhere;line-height:1.25;}',
      '.cl-score{font-size:18px;font-weight:900;color:#fff;text-align:center;margin:4px 0 7px;overflow-wrap:anywhere;}',
      '.cl-score small{display:block;font-size:11px;color:var(--dim);font-weight:700;margin-top:2px;}',
      '.cl-defender{display:flex;gap:7px;align-items:center;padding:7px 8px;border-radius:12px;background:rgba(0,0,0,.2);margin:0 0 6px;flex-wrap:wrap;}',
      '.cl-defender .cl-def-main{flex:1 1 120px;min-width:0;line-height:1.2;overflow-wrap:anywhere;}',
      '.cl-defender b{display:block;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.cl-defender small{font-size:11px;color:var(--dim);overflow-wrap:anywhere;}',
      '.cl-defender .btn{min-height:40px;padding:3px 10px;font-size:13px;flex:0 1 auto;white-space:normal;}',
      '.cl-ok{color:#b8f7c4;font-size:13px;line-height:1.3;overflow-wrap:anywhere;}',
      '.cl-bad{color:#ffb3a8;font-size:13px;line-height:1.3;overflow-wrap:anywhere;}',
      '.cl-confirm{border-radius:14px;border:2px solid rgba(255,154,136,.55);background:rgba(229,83,61,.16);padding:9px;margin:0 0 8px;scroll-margin-top:70px;}',
      '.cl-confirm p{margin:0 0 7px;font-size:13px;line-height:1.3;overflow-wrap:anywhere;}',
      '.cl-roster{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:5px;max-height:230px;overflow-y:auto;margin:0 0 8px;}',
      '.cl-roster label{display:flex;align-items:center;gap:6px;padding:6px 7px;border-radius:10px;background:rgba(0,0,0,.2);font-size:12.5px;line-height:1.15;min-width:0;}',
      '.cl-roster input{flex:none;width:18px;height:18px;}',
      '.cl-roster span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.cl-check{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dim);margin:2px 0 7px;}',
      '.cl-log{max-height:130px;overflow-y:auto;font-size:11.5px;color:#cdd8ee;line-height:1.35;overflow-wrap:anywhere;}',
      '.pg-clan-card{border-radius:16px;border:2px solid rgba(255,255,255,.1);background:rgba(0,0,0,.22);padding:10px;margin:0 0 10px;}',
      '.pg-clan-head{display:flex;align-items:center;gap:8px;margin-bottom:8px;min-width:0;}',
      '.pg-clan-head > svg{width:28px;height:28px;flex:none;}',
      '.pg-clan-txt{flex:1;min-width:0;line-height:1.2;}',
      '.pg-clan-txt b{display:block;font-size:15px;color:#ffe9a8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.pg-clan-txt span{display:block;font-size:12px;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.pg-clan-badge{flex:none;font-size:11px;font-weight:900;padding:3px 7px;border-radius:999px;background:rgba(255,207,87,.18);color:#ffe9a8;}',
      '.pg-clan-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;}',
      '.pg-clan-actions .btn{min-height:46px;padding:4px 8px;font-size:13px;line-height:1.1;gap:5px;}',
      '.pg-clan-actions svg{width:20px;height:20px;flex:none;}',
      '@media (max-width:380px){.cl-tab{font-size:12px;padding:0 3px;}.cl-tab svg{width:17px;height:17px;}',
      '  .cl-list-row .btn,.cl-member .btn{font-size:12px;padding:3px 7px;}.cl-list-main{flex-basis:100%;}}'
    ].join('\n'));
  }

  /* ---------- запросы к серверу ---------- */
  function requestRefresh(force) {
    const C = clan();
    if (!C || typeof C.refresh !== 'function') return Promise.resolve(null);
    return Promise.resolve(C.refresh({ force: !!force })).then(function (res) {
      if (res && res.ok === true) { ui.warError = ''; }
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
    if (!modalEl || modalEl.isConnected === false || !bodyEl) return;
    refreshQueued = true;
    const run = function () {
      refreshQueued = false;
      if (!modalEl || modalEl.isConnected === false || !bodyEl) return;
      renderBody();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 30);
  }

  /* ---------- разметка ---------- */
  function tabsHTML() {
    const tabs = [
      { id: 'home', label: 'Клан', icon: '#i-shield' },
      { id: 'rating', label: 'Рейтинг', icon: '#i-cup' },
      { id: 'war', label: 'Война', icon: '#i-swords' }
    ];
    return '<div class="cl-tabs" role="tablist" aria-label="Разделы клана">' + tabs.map(function (t) {
      const on = activeTab === t.id;
      return '<button type="button" class="cl-tab' + (on ? ' on' : '') + '" role="tab" id="cl-tab-' + t.id + '"' +
        ' aria-selected="' + (on ? 'true' : 'false') + '" aria-controls="cl-panel" tabindex="' + (on ? '0' : '-1') + '"' +
        ' data-clan-tab="' + t.id + '" data-focus-key="cl-tab-' + t.id + '">' +
        icon(t.icon) + '<span>' + t.label + '</span></button>';
    }).join('') + '</div>';
  }

  function loadingHTML() {
    return '<div class="cl-card"><div class="cl-empty">' + icon('clock') +
      '<div>Загружаем клан…</div></div></div>';
  }

  function retryButtonHTML() {
    return '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="refresh-all" data-focus-key="clan-retry">Повторить</button></div>';
  }

  function statusCardHTML(kind) {
    if (!authAvailable()) {
      return '<div class="cl-card"><div class="cl-empty">' + icon('lock') +
        '<div>' + (kind === 'war'
          ? 'Войны кланов доступны после входа в облако.'
          : 'Войди в облако, чтобы открыть клан.') + '</div></div>' +
        retryButtonHTML() + '</div>';
    }
    const errCode = clanError();
    if (!errCode && clanLoading()) return loadingHTML();
    if (!errCode && !clanLoaded()) return loadingHTML();
    if (!errCode) return loadingHTML();
    return '<div class="cl-card">' +
      '<div class="cl-bad">' + esc(errorText(errCode)) + '</div>' +
      '<div class="cl-note">Не удалось загрузить данные клана.</div>' +
      retryButtonHTML() + '</div>';
  }

  function invitesHTML(st) {
    const list = Array.isArray(st.invites) ? st.invites : [];
    if (!list.length) return '';
    return '<div class="cl-card"><h4>' + icon('gift') + 'Приглашения в кланы (' + list.length + ')</h4>' +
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
    const last = clan() && clan().lastSearch ? clan().lastSearch() : null;
    const results = last && last.clans ? last.clans : [];
    let resultsHTML = '';
    if (ui.searchError) {
      resultsHTML = '<div class="cl-bad">' + esc(ui.searchError) + '</div>';
    } else if (searching) {
      resultsHTML = '<div class="cl-empty">Ищем кланы…</div>';
    } else if (last) {
      if (!results.length) {
        resultsHTML = '<div class="cl-empty">Кланы не найдены. Попробуй другой запрос или создай свой клан.</div>';
      } else {
        resultsHTML = results.map(function (c) {
          const applying = ui.applyClan === c.id;
          const full = safeInt(c.members, 0) >= safeInt(c.maxMembers, 100);
          return '<div class="cl-list-row">' +
            '<div class="cl-list-main"><b>[' + esc(c.tag) + '] ' + esc(c.name) + '</b>' +
            '<span>' + safeInt(c.members, 0) + '/' + safeInt(c.maxMembers, 100) + ' участников · рейтинг ' + fmt(c.rating) +
            ' · очки сезона ' + fmt(c.seasonPoints || 0) + '</span>' +
            (c.description ? '<span> ' + esc(c.description) + '</span>' : '') + '</div>' +
            '<button type="button" class="btn btn-green" data-clan-act="pick-apply" data-clan-id="' + esc(c.id) + '"' +
            ' data-focus-key="cl-pick-apply-' + esc(c.id) + '"' +
            (full || applying ? ' disabled' : '') + '>' + (applying ? 'Заявка' : 'Вступить') + '</button>' +
            '</div>' +
            (applying ? '<div class="cl-card" style="background:rgba(0,0,0,.3)">' +
              '<div class="cl-field"><label for="cl-apply-msg">Сообщение лидеру (необязательно)</label>' +
              '<textarea id="cl-apply-msg" class="cl-ta" maxlength="140" data-clan-input="applyMsg" data-focus-key="cl-apply-msg" placeholder="Например: играю каждый день, готов воевать">' +
              esc(ui.applyMsg) + '</textarea></div>' +
              '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="apply-send" data-clan-id="' + esc(c.id) + '" data-focus-key="cl-apply-send">Отправить заявку</button>' +
              '<button type="button" class="btn btn-dark" data-clan-act="apply-cancel" data-focus-key="cl-apply-cancel">Отмена</button></div></div>' : '');
        }).join('');
      }
    }
    return invitesHTML(st) +
      '<div class="cl-card">' +
      '  <h4>' + icon('plus') + 'Создать клан</h4>' +
      '  <div class="cl-note">Нужна Цитадель 4 и 50 алмазов. Ты станешь лидером и сможешь принимать заявки, назначать офицеров и вести клан в сезонные войны.</div>' +
      '  <div class="cl-field"><label for="cl-name">Название (3–24)</label>' +
      '    <input id="cl-name" class="cl-input" maxlength="24" data-clan-input="createName" data-focus-key="cl-name" value="' + esc(ui.createName) + '" placeholder="Небесные Волки"></div>' +
      '  <div class="cl-field"><label for="cl-tag">Тег (2–5, буквы/цифры)</label>' +
      '    <input id="cl-tag" class="cl-input" maxlength="5" data-clan-input="createTag" data-focus-key="cl-tag" value="' + esc(ui.createTag) + '" placeholder="WOLF" autocapitalize="characters" spellcheck="false"></div>' +
      '  <div class="cl-field"><label for="cl-desc">Описание для игроков (до 160)</label>' +
      '    <textarea id="cl-desc" class="cl-ta" maxlength="160" data-clan-input="createDesc" data-focus-key="cl-desc" placeholder="О клане, правила, планы на войны">' + esc(ui.createDesc) + '</textarea></div>' +
      '  <div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="create" data-focus-key="cl-create">Создать клан</button></div>' +
      '</div>' +
      '<div class="cl-card">' +
      '  <h4>' + icon('people') + 'Найти клан</h4>' +
      '  <div class="cl-note">Вступление — по заявке. Лидер или офицер рассмотрит её и примет решение.</div>' +
      '  <div class="cl-field"><label for="cl-search">Название или тег</label>' +
      '    <div class="cl-row"><input id="cl-search" class="cl-input" maxlength="40" data-clan-input="searchQ" data-focus-key="cl-search" value="' + esc(ui.searchQ) + '" placeholder="Например, WOLF" style="flex:1 1 160px">' +
      '    <button type="button" class="btn" data-clan-act="search" data-focus-key="cl-search-btn"' + (searching ? ' disabled' : '') + '>Найти</button></div></div>' +
      resultsHTML +
      '</div>';
  }

  function applicationsHTML(st) {
    if (!st.can || !st.can.manage) return '';
    const apps = Array.isArray(st.applications) ? st.applications : [];
    if (!apps.length) return '';
    return '<div class="cl-card"><h4>' + icon('people') + 'Заявки (' + apps.length + ')</h4>' +
      apps.map(function (a) {
        return '<div class="cl-member"><div class="cl-member-main"><b>' + esc(a.name) + '</b>' +
          (a.message ? '<span>' + esc(a.message) + '</span>' : '<span>без сообщения</span>') + '</div>' +
          '<button type="button" class="btn btn-green" data-clan-act="accept" data-app="' + esc(a.id) + '" data-focus-key="cl-app-accept-' + esc(a.id) + '">Принять</button>' +
          '<button type="button" class="btn btn-red" data-clan-act="reject" data-app="' + esc(a.id) + '" data-focus-key="cl-app-reject-' + esc(a.id) + '">Отклонить</button>' +
          '</div>';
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
  function requestMessageHTML(m) {
    const role = (m.role === 'leader' || m.role === 'officer')
      ? ' <span class="cl-role ' + esc(m.role) + '">' + esc(roleLabel(m.role)) + '</span>' : '';
    const id = String(m.id == null ? '' : m.id);
    let actions = '';
    if (m.open) {
      const remaining = safeInt(m.remaining, 0);
      actions = '<div class="cl-note">Свободно мест: ' + fmt(remaining) + '</div>';
      if (m.mine) {
        actions += '<button type="button" class="btn btn-dark" data-clan-act="reinforce-cancel" data-request="' + esc(id) +
          '" data-focus-key="cl-reinforce-cancel-' + esc(id) + '">Отменить запрос</button>';
      } else {
        actions += '<button type="button" class="btn btn-green" data-clan-act="reinforce-donate" data-request="' + esc(id) +
          '" data-focus-key="cl-reinforce-donate-' + esc(id) + '"' + (remaining <= 0 ? ' disabled' : '') +
          '>Отправить войска</button>';
      }
    } else {
      actions = '<div class="cl-note">Запрос закрыт</div>';
    }
    return '<div class="cl-msg cl-req"><b>' + esc(m.name) + '</b>' + role + ': ' + esc(m.text) +
      '<small>' + esc(dateTime(m.at).slice(11)) + '</small>' + actions + '</div>';
  }

  function donateFormHTML(st) {
    const d = ui.donate;
    if (!d || !d.requestId) return '';
    const req = openRequestById(st, d.requestId);
    if (!req) return '';
    const remaining = safeInt(req.remaining, 0);
    const avail = availableDonateUnits();
    let html = '<div class="cl-card cl-donate"><h4>' + icon('gift') + 'Отправить подкрепление</h4>';
    if (!avail.length) {
      return html + '<div class="cl-empty">В армии нет войск для подкрепления</div>' +
        '<div class="cl-row"><button type="button" class="btn btn-dark" data-clan-act="donate-cancel" data-focus-key="cl-donate-cancel">Отмена</button></div></div>';
    }
    let selected = d.unitId && avail.some(function (u) { return u.id === d.unitId; }) ? d.unitId : avail[0].id;
    d.unitId = selected;
    const unit = avail.find(function (u) { return u.id === selected; }) || avail[0];
    const maxCount = Math.max(0, Math.min(unit.count, Math.floor(remaining / unit.housing)));
    const countVal = d.count == null || d.count === '' ? '1' : String(d.count);
    html += '<div class="cl-field"><label for="cl-donate-unit">Войско</label>' +
      '<select id="cl-donate-unit" class="cl-sel" data-clan-donate-unit data-focus-key="cl-donate-unit">' +
      avail.map(function (u) {
        return '<option value="' + esc(u.id) + '"' + (u.id === selected ? ' selected' : '') + '>' +
          esc(u.name) + ' · есть ' + fmt(u.count) + ' · ' + u.housing + ' мест</option>';
      }).join('') + '</select></div>' +
      '<div class="cl-field"><label for="cl-donate-count">Количество</label>' +
      '<input id="cl-donate-count" class="cl-input" type="number" min="1" max="' + maxCount +
      '" inputmode="numeric" data-clan-input="donateCount" data-focus-key="cl-donate-count" value="' + esc(countVal) + '"></div>' +
      '<div class="cl-note">Свободно мест у крепости: ' + fmt(remaining) + ' · войско занимает ' + unit.housing +
      ' мест. Максимум: ' + fmt(maxCount) + '.</div>' +
      '<div class="cl-row">' +
      '<button type="button" class="btn btn-green" data-clan-act="donate-send" data-request="' + esc(String(d.requestId)) +
      '" data-focus-key="cl-donate-send"' + (maxCount < 1 ? ' disabled' : '') + '>Отправить</button>' +
      '<button type="button" class="btn btn-dark" data-clan-act="donate-cancel" data-focus-key="cl-donate-cancel">Отмена</button></div></div>';
    return html;
  }

  function chatHTML(st) {
    const msgs = Array.isArray(st.chat) ? st.chat : [];
    const list = msgs.slice(-30).map(function (m) {
      if (m && m.kind === 'request') return requestMessageHTML(m);
      return '<div class="cl-msg"><b>' + esc(m.name) + '</b>' +
        (m.role === 'leader' || m.role === 'officer' ? ' <span class="cl-role ' + esc(m.role) + '">' + esc(roleLabel(m.role)) + '</span>' : '') +
        ': ' + esc(m.text) + '<small>' + esc(dateTime(m.at).slice(11)) + '</small></div>';
    }).join('');
    const f = st.fortress && typeof st.fortress === 'object' ? st.fortress : null;
    const cap = f ? Math.max(1, safeInt(f.capacity, 20) || 20) : 20;
    const used = f ? safeInt(f.used, 0) : 0;
    const free = f && f.free != null ? safeInt(f.free, 0) : Math.max(0, cap - used);
    const hasFortress = !f || f.hasFortress !== false;
    const full = !!(f && (used >= cap || free <= 0));
    const myOpen = myOpenRequest(st);
    let reqBtn = '';
    if (myOpen) {
      reqBtn = '<button type="button" class="btn btn-dark" data-clan-act="reinforce-cancel" data-request="' +
        esc(String(myOpen.id == null ? '' : myOpen.id)) + '" data-focus-key="cl-reinforce-cancel">Отменить запрос</button>';
    } else {
      const disabled = !hasFortress || full;
      const label = !hasFortress ? 'Нужна Небесная крепость' : (full ? 'Крепость полна' : 'Запросить подкрепление');
      reqBtn = '<button type="button" class="btn btn-green" data-clan-act="reinforce-request" data-focus-key="cl-reinforce-request"' +
        (disabled ? ' disabled' : '') + '>' + label + '</button>';
    }
    return '<div class="cl-card"><h4>' + icon('people') + 'Чат клана</h4>' +
      '<div class="cl-row" style="margin-bottom:6px">' +
      (f ? '<span class="cl-chip">Подкрепления: ' + fmt(used) + '/' + fmt(cap) + '</span>' : '') +
      reqBtn + '</div>' +
      '<div class="cl-chat" data-clan-chat>' + (list || '<div class="cl-empty">Пока тихо. Напиши первым!</div>') + '</div>' +
      '<div class="cl-field"><label for="cl-chat-text">Сообщение (до 200 символов, без ссылок и мата)</label>' +
      '<div class="cl-row"><input id="cl-chat-text" class="cl-input" maxlength="200" data-clan-input="chatText" data-focus-key="cl-chat-text" value="' + esc(ui.chatText) + '" placeholder="Привет, клан!" style="flex:1 1 180px">' +
      '<button type="button" class="btn btn-green" data-clan-act="chat-send" data-focus-key="cl-chat-send">Отправить</button></div></div></div>' +
      donateFormHTML(st);
  }

  function confirmHTML() {
    const c = ui.confirm;
    if (!c) return '';
    let text = '';
    if (c.type === 'kick') text = 'Исключить игрока ' + (c.name || '') + ' из клана?';
    else if (c.type === 'transfer') text = 'Передать лидерство игроку ' + (c.name || '') + '?';
    else if (c.type === 'disband') text = 'Распустить клан? Это действие нельзя отменить.';
    else if (c.type === 'leave') text = 'Выйти из клана? Повторное вступление будет доступно через 24 часа.';
    return '<div class="cl-confirm"><p>' + esc(text) + '</p><div class="cl-row">' +
      '<button type="button" class="btn btn-red" data-clan-act="confirm-yes" data-focus-key="cl-confirm-yes">Подтвердить</button>' +
      '<button type="button" class="btn btn-dark" data-clan-act="confirm-no" data-focus-key="cl-confirm-no">Отмена</button></div></div>';
  }

  function clanHomeHTML(st) {
    const c = st.clan;
    if (!c) return noClanHTML(st);
    const meId = st.memberId;
    const can = st.can || {};
    const members = Array.isArray(c.members) ? c.members : [];
    const isLeader = st.role === 'leader';
    const isOfficer = st.role === 'officer';
    const editOpen = ui.editProfile && can.editProfile;
    const editHTML = editOpen ? '<div class="cl-card" style="background:rgba(0,0,0,.3)">' +
      '<h4>' + icon('gear') + 'Профиль клана</h4>' +
      (can.editName ? '<div class="cl-field"><label for="cl-edit-name">Название</label>' +
        '<input id="cl-edit-name" class="cl-input" maxlength="24" data-clan-input="editName" data-focus-key="cl-edit-name" value="' + esc(ui.editName) + '"></div>' +
        '<div class="cl-field"><label for="cl-edit-tag">Тег</label>' +
        '<input id="cl-edit-tag" class="cl-input" maxlength="5" data-clan-input="editTag" data-focus-key="cl-edit-tag" value="' + esc(ui.editTag) + '" autocapitalize="characters" spellcheck="false"></div>' : '') +
      '<div class="cl-field"><label for="cl-edit-desc">Описание</label>' +
      '<textarea id="cl-edit-desc" class="cl-ta" maxlength="160" data-clan-input="editDesc" data-focus-key="cl-edit-desc">' + esc(ui.editDesc) + '</textarea></div>' +
      (can.editName ? '<div class="cl-note">Название и тег можно менять не чаще раза в 7 дней.</div>' : '') +
      '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="save-settings" data-focus-key="cl-save-settings">Сохранить</button>' +
      '<button type="button" class="btn btn-dark" data-clan-act="cancel-edit" data-focus-key="cl-cancel-edit">Отмена</button></div></div>' : '';

    let membersHTML = members.map(function (m) {
      const isSelf = m.id === meId;
      const targetLeader = m.role === 'leader';
      const canPromote = isLeader && !targetLeader;
      const canKick = !isSelf && !targetLeader && (isLeader || (isOfficer && m.role === 'member'));
      const canTransfer = isLeader && !isSelf && !targetLeader;
      let acts = '';
      if (canPromote) {
        acts += '<button type="button" class="btn btn-dark" data-clan-act="set-role" data-member="' + esc(m.id) + '" data-role="' +
          (m.role === 'officer' ? 'member' : 'officer') + '" data-focus-key="cl-role-' + esc(m.id) + '">' + (m.role === 'officer' ? 'Снять офицера' : 'Назначить офицером') + '</button>';
      }
      if (canTransfer) {
        acts += '<button type="button" class="btn btn-dark" data-clan-act="ask-confirm" data-confirm="transfer" data-member="' + esc(m.id) + '" data-name="' + esc(m.name) + '" data-focus-key="cl-transfer-' + esc(m.id) + '">Передать лидерство</button>';
      }
      if (canKick) {
        acts += '<button type="button" class="btn btn-red" data-clan-act="ask-confirm" data-confirm="kick" data-member="' + esc(m.id) + '" data-name="' + esc(m.name) + '" data-focus-key="cl-kick-' + esc(m.id) + '">Исключить</button>';
      }
      return '<div class="cl-member"><div class="cl-member-main"><b>' + esc(m.name) + (isSelf ? ' <small>(ты)</small>' : '') + '</b>' +
        '<span>в клане с ' + esc(dateTime(m.joinedAt).slice(0, 10)) + '</span></div>' +
        '<span class="cl-role ' + esc(m.role) + '">' + esc(roleLabel(m.role)) + '</span>' + acts + '</div>';
    }).join('');

    const ratingInfo = st.rating && typeof st.rating === 'object' ? st.rating : null;
    return '' +
      '<div class="cl-card">' +
      '  <h4>' + icon('shield') + '[' + esc(c.tag) + '] ' + esc(c.name) + '</h4>' +
      '  <div class="cl-note">' + (c.description ? esc(c.description) : 'Описание пока не заполнено.') + '</div>' +
      '  <div class="cl-note">Награды войн и подкрепления — в Небесной крепости (здание на базе).</div>' +
      '  <div class="cl-row" style="margin-bottom:6px">' +
      '    <span class="cl-chip">' + esc(roleLabel(st.role)) + '</span>' +
      '    <span class="cl-chip">' + members.length + '/' + safeInt(c.maxMembers, 100) + ' участников</span>' +
      '    <span class="cl-chip">Рейтинг: ' + fmt(c.rating) + '</span>' +
      (ratingInfo ? '<span class="cl-chip">#' + safeInt(ratingInfo.rank, 0) + ' из ' + safeInt(ratingInfo.total, 0) + '</span>' : '') +
      '  </div>' +
      (can.editProfile ? '<div class="cl-row"><button type="button" class="btn btn-dark" data-clan-act="toggle-edit" data-focus-key="cl-toggle-edit">' +
        icon('gear') + '<span>Настроить профиль</span></button></div>' : '') +
      '</div>' +
      editHTML +
      (can.manage ? '<div class="cl-card">' +
        '<h4>' + icon('gift') + 'Пригласить игрока</h4>' +
        '<div class="cl-field"><label for="cl-invite-name">Точное имя игрока</label>' +
        '<div class="cl-row"><input id="cl-invite-name" class="cl-input" maxlength="16" data-clan-input="inviteName" data-focus-key="cl-invite-name" value="' + esc(ui.inviteName) + '" placeholder="Имя игрока" style="flex:1 1 160px">' +
        '<button type="button" class="btn btn-green" data-clan-act="invite-send" data-focus-key="cl-invite-send">Пригласить</button></div></div>' +
        '<div class="cl-note">Игрок увидит приглашение в разделе «Клан» и сможет вступить сразу, без заявки.</div>' +
        '</div>' : '') +
      chatHTML(st) +
      applicationsHTML(st) +
      '<div class="cl-card"><h4>' + icon('people') + 'Состав (' + members.length + ')</h4>' +
      confirmHTML() +
      (membersHTML || '<div class="cl-empty">В клане пока никого нет.</div>') +
      (isLeader
        ? '<div class="cl-row" style="margin-top:7px"><button type="button" class="btn btn-red" data-clan-act="ask-confirm" data-confirm="disband" data-focus-key="cl-disband">Распустить клан</button></div>'
        : '<div class="cl-row" style="margin-top:7px"><button type="button" class="btn btn-red" data-clan-act="ask-confirm" data-confirm="leave" data-focus-key="cl-leave">Выйти из клана</button></div>') +
      '</div>';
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
      return '<div class="cl-card"><div class="cl-empty">Загружаем рейтинг кланов…</div></div>';
    }
    if (!last) {
      if (errText) {
        return '<div class="cl-card"><div class="cl-bad">' + esc(errText) + '</div>' +
          '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="rating-refresh" data-focus-key="cl-rating-refresh">Повторить</button></div></div>';
      }
      return '<div class="cl-card"><div class="cl-empty">Рейтинг кланов ещё не загружен.</div>' +
        '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="rating-refresh" data-focus-key="cl-rating-refresh">Обновить</button></div></div>';
    }
    let html = '';
    if (errText) {
      html += '<div class="cl-card"><div class="cl-bad">' + esc(errText) + '</div>' +
        (rows.length ? '<div class="cl-note">Показан устаревший сохранённый рейтинг.</div>' : '') +
        '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="rating-refresh" data-focus-key="cl-rating-refresh"'
        + (ui.ratingLoading ? ' disabled' : '') + '>Повторить</button></div></div>';
    } else if (last.ok !== true) {
      html += '<div class="cl-card"><div class="cl-bad">' + esc(errorText(last.error)) + '</div>' +
        '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="rating-refresh" data-focus-key="cl-rating-refresh">Повторить</button></div></div>';
      return html;
    }
    if (last.ok !== true && !rows.length) return html;
    if (!rows.length) {
      return html + '<div class="cl-card">' +
        (stale ? '<div class="cl-note">Нет связи — рейтинг из кэша устарел.</div>' : '') +
        '<div class="cl-empty">Кланов пока нет — создай первый!</div>' +
        '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="rating-refresh" data-focus-key="cl-rating-refresh"' +
        (ui.ratingLoading ? ' disabled' : '') + '>Обновить</button></div></div>';
    }
    return html + '<div class="cl-card">' +
      '<h4>' + icon('cup') + 'Рейтинг кланов</h4>' +
      '<div class="cl-note">Сезон войн: 10 дней · очки сезона и общий рейтинг. Победа в войне повышает рейтинг, поражение — понижает.</div>' +
      (stale ? '<div class="cl-note">Нет связи — показан устаревший кэш рейтинга.</div>' : '') +
      rows.map(function (c) {
        const me = c.id && c.id === myClanId;
        return '<div class="cl-list-row' + (me ? ' me' : '') + '">' +
          '<div class="cl-rank">#' + safeInt(c.rank, 0) + '</div>' +
          '<div class="cl-list-main"><b>[' + esc(c.tag) + '] ' + esc(c.name) + '</b>' +
          '<span>' + safeInt(c.members, 0) + '/' + safeInt(c.maxMembers, 100) + ' · рейтинг ' + fmt(c.rating) +
          ' · очки сезона ' + fmt(c.points || 0) + (c.inWar ? ' · в войне' : '') + '</span></div>' +
          '</div>';
      }).join('') +
      '<div class="cl-row" style="margin-top:7px"><button type="button" class="btn btn-dark" data-clan-act="rating-refresh" data-focus-key="cl-rating-refresh"' +
      (ui.ratingLoading ? ' disabled' : '') + '>Обновить</button></div></div>';
  }

  function rosterEditorHTML(st, war) {
    if (!st.can || !st.can.war) return '';
    const members = Array.isArray(st.clan.members) ? st.clan.members : [];
    if (!ui.roster || !(ui.roster instanceof Set)) {
      const fromWar = Array.isArray(war.roster) ? war.roster : [];
      ui.roster = new Set(fromWar.length ? fromWar : members.slice(0, 20).map(function (m) { return m.id; }));
      if (ui.roster.size > 20) ui.roster = new Set(Array.from(ui.roster).slice(0, 20));
    }
    const maxRoster = Math.max(1, safeInt(war.maxRoster, 20));
    return '<div class="cl-field"><label>Кто участвует в войне (до ' + maxRoster + ' из ' + members.length + ')</label>' +
      '<div class="cl-roster">' + members.map(function (m) {
        const checked = ui.roster.has(m.id);
        return '<label><input type="checkbox" data-clan-roster data-focus-key="cl-roster-' + esc(m.id) + '" value="' + esc(m.id) + '"' + (checked ? ' checked' : '') + '>' +
          '<span>' + esc(m.name) + (m.role === 'leader' ? ' (лидер)' : (m.role === 'officer' ? ' (офицер)' : '')) + '</span></label>';
      }).join('') + '</div>' +
      '<div class="cl-note">Выбрано: <b data-clan-roster-count>' + ui.roster.size + '</b>/' + maxRoster + '. Война создаст замороженные зеркала баз выбранных игроков.</div></div>';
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
      if (skipped === 'flagged') return 'Награда не начислена (аккаунт исключён из наград).';
      if (skipped === 'no_cloud' || skipped === 'missing' || skipped === 'reward_error' || skipped === 'retryable') {
        return 'Награда пока не начислена — попробуй зайти позже.';
      }
      return 'Награда не начислена (' + skipped.slice(0, 40) + ').';
    }
    const parts = [];
    if (r.gems) parts.push('+' + fmt(r.gems) + ' алмазов');
    if (r.gold) parts.push('+' + fmt(r.gold) + ' золота');
    if (r.elixir) parts.push('+' + fmt(r.elixir) + ' эфира');
    if (r.dark) parts.push('+' + fmt(r.dark) + ' мрака');
    if (r.toFortress) {
      const body = parts.join(' · ');
      return body ? ('Награда в Небесной крепости: ' + body) : 'Награда лежит в Небесной крепости';
    }
    if (r.outcome === 'win') parts.unshift('Склады заполнены на 100%');
    return parts.length ? parts.join(' · ') : 'Без материальной награды';
  }

  function rewardNoteText(reward) {
    if (rewardInFortress(reward)) {
      return 'Награда лежит в Небесной крепости — забери её в здании.';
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
      ? 'Награда лежит в Небесной крепости — забери её в здании. Рейтинг клана обновлён.'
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
      return '<div class="cl-card"><div class="cl-empty">Войны кланов доступны участникам клана. Сначала вступи в клан или создай свой.</div></div>';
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
    let html = '<div class="cl-card">' +
      '<h4>' + icon('swords') + 'Сезонная война кланов</h4>' +
      '<div class="cl-note">Сезон длится ' + safeInt(war.days, 10) + ' дней · до конца: <b data-clan-left>' + esc(leftText) + '</b>' +
      ' · зеркала баз фиксируются в начале войны и не меняются при прокачке.</div>';
    if (war.warDisabled) html += '<div class="cl-bad">Войны кланов временно отключены.</div>';
    html += '</div>';
    html += warLastHTML(st);
    if (war.warDisabled) return html;

    if (!war.entered && !war.matched) {
      if (phaseEnded) {
        html += '<div class="cl-card"><h4>' + icon('clock') + 'Сезон завершён</h4>' +
          '<div class="cl-note">Сезон войны завершён. Участие в новом сезоне откроется после его старта.</div></div>';
        return html;
      }
      html += '<div class="cl-card"><h4>' + icon('shield') + 'Участие в сезоне</h4>' +
        '<div class="cl-note">Лидер или офицер выбирает до ' + safeInt(war.maxRoster, 20) + ' участников. Когда клан вступает в войну, сервер подбирает соперника и создаёт зеркала баз участников. Победа: склады на 100% и +25 алмазов каждому участнику. Поражение: 25% от максимальной вместимости складов. Награда копится в Небесной крепости и забирается в здании.</div>';
      if (st.can && st.can.war) {
        html += rosterEditorHTML(st, war) +
          '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="war-enter" data-focus-key="cl-war-enter">Вступить в войну</button></div>';
      } else {
        html += '<div class="cl-empty">Лидер или офицер ещё не отправил клан в войну этого сезона.</div>';
      }
      if (ui.warError) html += '<div class="cl-bad" style="margin-top:6px">' + esc(ui.warError) + '</div>';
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
        html += rosterEditorHTML(st, war) +
          '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="war-enter" data-focus-key="cl-war-enter">Обновить состав</button>' +
          '<button type="button" class="btn btn-red" data-clan-act="war-cancel" data-focus-key="cl-war-cancel">Отменить участие</button></div>';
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
    const maxAtt = Math.max(1, safeInt(war.maxAttacksPerDay, 5));
    const attacksToday = safeInt(m.attacksToday, 0);
    const attacksLeftRaw = m.attacksLeftToday != null ? safeInt(m.attacksLeftToday, 0) : Math.max(0, maxAtt - attacksToday);
    const attacksExhausted = attacksLeftRaw <= 0 || attacksToday >= maxAtt;
    const defaultMirrorLimit = Math.max(1, safeInt(war.mirrorLimitPerDay, 10));
    const opponent = m.opponent && typeof m.opponent === 'object' ? m.opponent : { tag: '???', name: 'Соперник' };
    const myStats = m.myStats && typeof m.myStats === 'object' ? m.myStats : {};
    const mainReward = m.reward && typeof m.reward === 'object' ? m.reward : null;
    const rewardSkipped = !!(mainReward && mainReward.skipped);
    html += '<div class="cl-card">' +
      '<h4>' + icon('swords') + esc(statusTitle) + '</h4>' +
      '<div class="cl-score">' + esc(st.clan.tag) + ' ' + fmt(m.pointsSelf) + ' : ' + fmt(m.pointsOpponent) + ' ' + esc(opponent.tag) +
      '<small>' + esc(st.clan.name) + ' против [' + esc(opponent.tag) + '] ' + esc(opponent.name) + '</small></div>' +
      '<div class="cl-row" style="margin-bottom:6px">' +
      '  <span class="cl-chip">Мои очки: ' + fmt(myStats.points) + '</span>' +
      '  <span class="cl-chip">Боёв сегодня: ' + fmt(attacksToday) + '/' + fmt(maxAtt) + '</span>' +
      (myStats.attacks ? '  <span class="cl-chip">Всего боёв: ' + fmt(myStats.attacks) + '</span>' : '') +
      '</div>' +
      (inRoster ? '' : '<div class="cl-bad">Ты не в составе участников этой войны.</div>') +
      '<div class="cl-note">Очки за бой: 1★ = 1, 2★ = 2, 3★ = 3. Одно зеркало можно атаковать один раз в день. ' +
      'За победу в сезоне участники получают 100% складов и +25 алмазов, за поражение — 25% от максимальной вместимости складов. Всё копится в Небесной крепости и забирается в здании.</div>' +
      (finished && mainReward ? '<div class="' + (outcome === 'win' && !rewardSkipped ? 'cl-ok' : 'cl-bad') + '">' + esc(rewardText(mainReward)) + '</div>' +
        (!rewardSkipped ? '<div class="cl-note">' + esc(rewardNoteText(mainReward)) + '</div>' : '') : '') +
      '</div>';

    html += '<div class="cl-card"><h4>' + icon('shield') + 'Зеркала соперника</h4>' +
      (m.defenders && m.defenders.length ? m.defenders.map(function (d) {
        const mirrorLimit = Math.max(1, safeInt(d.mirrorLimitPerDay, defaultMirrorLimit));
        const attackedToday = safeInt(d.attacksToday, 0);
        const mirrorFull = attackedToday >= mirrorLimit;
        let blocked = false;
        let label = 'Атаковать';
        if (finished) { blocked = true; label = 'Сезон завершён'; }
        else if (!inRoster) { blocked = true; label = 'Не в составе'; }
        else if (d.attackedByMeToday) { blocked = true; label = 'Атаковано сегодня'; }
        else if (mirrorFull) { blocked = true; label = 'Лимит атак на зеркало'; }
        else if (attacksExhausted) { blocked = true; label = 'Лимит атак на сегодня'; }
        else if (m.canAttack === false) { blocked = true; label = 'Недоступно'; }
        return '<div class="cl-defender"><div class="cl-def-main"><b>' + esc(d.name) + '</b>' +
          '<small>Цитадель ' + fmt(d.th) + ' · кубки ' + fmt(d.trophies) + ' · отдано очков: ' + fmt(d.lostPoints) +
          (mirrorFull ? ' · атак сегодня: ' + attackedToday + '/' + mirrorLimit : '') + '</small></div>' +
          '<button type="button" class="btn btn-green" data-clan-act="war-attack" data-mirror="' + esc(d.mirrorId) + '" data-focus-key="cl-war-attack-' + esc(d.mirrorId) + '"' +
          (blocked ? ' disabled' : '') + '>' + esc(label) + '</button></div>';
      }).join('') : '<div class="cl-empty">Зеркал нет.</div>') + '</div>';

    if (m.log && m.log.length) {
      html += '<div class="cl-card"><h4>' + icon('clock') + 'Последние бои</h4><div class="cl-log">' +
        m.log.slice().reverse().map(function (e) {
          return esc(dateTime(e.at).slice(11)) + ' · ' + esc(e.attackerName) + ' → ' + esc(e.defenderName) +
            ' · ' + starString(e.stars) + ' · +' + fmt(e.points) + ' очков';
        }).join('<br>') + '</div></div>';
    }
    if (ui.warError) html += '<div class="cl-bad">' + esc(ui.warError) + '</div>';
    return html;
  }

  function syncDonateDraft(st) {
    if (!ui.donate) return;
    if (!st) return;
    if (!st.clan) { ui.donate = null; return; }
    if (!openRequestById(st, ui.donate.requestId)) ui.donate = null;
  }

  function chatSignature(st) {
    const msgs = st && Array.isArray(st.chat) ? st.chat : [];
    const last = msgs[msgs.length - 1];
    return msgs.length + '|' + (last
      ? String(last.id || last.at || '') + '|' + String(last.at || '') + '|' + String(last.text || '').length +
        '|' + String(last.kind || '') + '|' + (last.open ? '1' : '0') + '|' + String(last.remaining || '')
      : '');
  }

  function renderBody() {
    if (!bodyEl) return;
    const st = state();
    syncDonateDraft(st);
    syncOffset(st);
    let content;
    if (activeTab === 'rating') content = ratingHTML();
    else if (activeTab === 'war') content = warHTML(st || {});
    else if (!st) content = statusCardHTML('home');
    else content = (ui.actionError ? '<div class="cl-card"><div class="cl-bad">' + esc(ui.actionError) + '</div></div>' : '') + clanHomeHTML(st);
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
    bodyEl.scrollTop = prevScroll;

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
    next = next === 'rating' || next === 'war' ? next : 'home';
    if (next === activeTab) return;
    sfx('click');
    activeTab = next;
    ui.editProfile = false;
    ui.confirm = null;
    ui.applyClan = null;
    ui.applyMsg = '';
    ui.actionError = '';
    pendingConfirmFocus = false;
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
    if (focus && bodyEl) {
      try {
        const t = bodyEl.querySelector('[data-clan-tab="' + next + '"]');
        if (t && typeof t.focus === 'function') t.focus({ preventScroll: true });
      } catch (e) { /* ignore */ }
    }
  }

  /* ---------- действия ---------- */
  function finishAction(res, okText, onSuccess) {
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
    toast(msg, 'bad', '#i-x');
    scheduleRender();
    return false;
  }

  function runAction(fn, okText, onSuccess) {
    if (actionBusy) return Promise.resolve({ ok: false, busy: true });
    actionBusy = true;
    ui.actionError = '';
    if (activeTab === 'war') ui.warError = '';
    return Promise.resolve().then(fn).then(function (res) {
      actionBusy = false;
      finishAction(res, okText, onSuccess);
      return res;
    }, function () {
      actionBusy = false;
      const errRes = { ok: false, error: 'offline', offline: true };
      finishAction(errRes, okText, onSuccess);
      return errRes;
    });
  }

  function pickMirror(mirrorId) {
    const C = clan();
    if (!C || !mirrorId) return;
    if (actionBusy) return;
    actionBusy = true;
    ui.warError = '';
    sfx('click');
    Promise.resolve(C.attackMirror(mirrorId)).then(function (res) {
      actionBusy = false;
      if (res && res.ok === true) {
        closeClan(true);
        return;
      }
      ui.warError = errorText(res && res.error);
      toast(ui.warError, 'bad', '#i-x');
      scheduleRender();
      requestRefresh(true);
    }, function () {
      actionBusy = false;
      ui.warError = errorText('offline');
      toast(ui.warError, 'bad', '#i-x');
      scheduleRender();
    });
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
    const C = clan();
    if (!C) return;
    const st = state();
    if (target.disabled || target.getAttribute('aria-disabled') === 'true') return;

    if (act === 'refresh-all') {
      ui.actionError = '';
      if (activeTab === 'rating') requestRating(true);
      else requestRefresh(true);
      return;
    }
    if (act === 'create') {
      runAction(function () { return C.create(ui.createName, ui.createTag, ui.createDesc); }, function () {
        return 'Клан создан!';
      }, function () {
        ui.createName = ''; ui.createTag = ''; ui.createDesc = '';
      });
      return;
    }
    if (act === 'search') {
      if (ui.searchLoading) return;
      ui.searchLoading = true; ui.searchError = '';
      scheduleRender();
      Promise.resolve(C.search(ui.searchQ)).then(function (res) {
        ui.searchLoading = false;
        if (!res || res.ok !== true) ui.searchError = errorText(res && res.error);
        scheduleRender();
      }, function () { ui.searchLoading = false; ui.searchError = errorText('offline'); scheduleRender(); });
      return;
    }
    if (act === 'pick-apply') {
      const id = target.getAttribute('data-clan-id') || null;
      if (ui.applyClan !== id) ui.applyMsg = '';
      ui.applyClan = id;
      scheduleRender();
      return;
    }
    if (act === 'apply-cancel') {
      ui.applyClan = null; ui.applyMsg = '';
      scheduleRender();
      return;
    }
    if (act === 'apply-send') {
      const cid = target.getAttribute('data-clan-id') || ui.applyClan;
      if (!cid) { toast(errorText('bad_target'), 'bad', '#i-x'); return; }
      const msg = ui.applyMsg;
      runAction(function () { return C.apply(cid, msg); }, 'Заявка отправлена', function () {
        if (ui.applyClan === cid) { ui.applyClan = null; ui.applyMsg = ''; }
      });
      return;
    }
    if (act === 'accept') { runAction(function () { return C.accept(target.getAttribute('data-app')); }, 'Игрок принят в клан'); return; }
    if (act === 'reject') { runAction(function () { return C.reject(target.getAttribute('data-app')); }, 'Заявка отклонена'); return; }
    if (act === 'invite-send') {
      const name = String(ui.inviteName || '').trim();
      if (!name) { toast('Введи имя игрока', 'bad', '#i-people'); return; }
      runAction(function () { return C.invite(name); }, 'Приглашение отправлено', function () {
        if (String(ui.inviteName || '').trim() === name) ui.inviteName = '';
      });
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
      const text = String(ui.chatText || '').trim();
      if (!text) return;
      runAction(function () { return C.sendChat(text); }, null, function () {
        if (String(ui.chatText || '').trim() === text) ui.chatText = '';
      });
      return;
    }
    if (act === 'reinforce-request') {
      runAction(function () { return C.requestReinforce(); }, 'Запрос подкрепления отправлен в чат');
      return;
    }
    if (act === 'reinforce-cancel') {
      let reqId = target.getAttribute('data-request') || '';
      if (!reqId) {
        const mine = myOpenRequest(st);
        reqId = mine && mine.id != null ? String(mine.id) : '';
      }
      runAction(function () { return C.cancelReinforce(reqId || undefined); }, 'Запрос отменён', function () {
        ui.donate = null;
      });
      return;
    }
    if (act === 'reinforce-donate') {
      const reqId = target.getAttribute('data-request') || '';
      if (!reqId) return;
      ui.donate = { requestId: String(reqId), unitId: '', count: '1' };
      scheduleRender();
      return;
    }
    if (act === 'donate-cancel') {
      ui.donate = null;
      scheduleRender();
      return;
    }
    if (act === 'donate-send') {
      const d = ui.donate;
      if (!d || !d.requestId) return;
      const req = openRequestById(st, d.requestId);
      if (!req) {
        toast(errorText('request_not_found'), 'bad', '#i-x');
        ui.donate = null;
        scheduleRender();
        return;
      }
      const remaining = safeInt(req.remaining, 0);
      const avail = availableDonateUnits();
      const unitId = d.unitId || (avail[0] ? avail[0].id : '');
      const unit = avail.find(function (u) { return u.id === unitId; });
      if (!unit) {
        toast('В армии нет войск для подкрепления', 'bad', '#i-x');
        return;
      }
      const maxByFort = Math.floor(remaining / unit.housing);
      const maxCount = Math.min(unit.count, maxByFort);
      if (maxCount < 1) {
        toast(maxByFort < 1 ? errorText('fortress_full') : errorText('not_enough_troops'), 'bad', '#i-x');
        return;
      }
      let count = safeInt(d.count, 0);
      if (count < 1) count = 1;
      if (count > maxCount) count = maxCount;
      const reqId = String(d.requestId);
      runAction(function () { return C.donate(reqId, unit.id, count); }, 'Войска отправлены в крепость', function () {
        ui.donate = null;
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
    if (act === 'ask-confirm') {
      ui.confirm = {
        type: target.getAttribute('data-confirm') || 'leave',
        memberId: target.getAttribute('data-member') || '',
        name: target.getAttribute('data-name') || ''
      };
      pendingConfirmFocus = true;
      scheduleRender();
      return;
    }
    if (act === 'confirm-no') { ui.confirm = null; pendingConfirmFocus = false; scheduleRender(); return; }
    if (act === 'confirm-yes') {
      const c = ui.confirm;
      if (!c) return;
      if (c.type === 'kick') {
        runAction(function () { return C.kick(c.memberId); }, 'Игрок исключён', function () {
          ui.confirm = null; pendingConfirmFocus = false;
        });
      } else if (c.type === 'transfer') {
        runAction(function () { return C.transfer(c.memberId); }, 'Лидерство передано', function () {
          ui.confirm = null; pendingConfirmFocus = false;
        });
      } else if (c.type === 'disband') {
        runAction(function () { return C.disband(); }, 'Клан распущен', function () {
          ui.confirm = null; pendingConfirmFocus = false;
          ui.editProfile = false;
          activeTab = 'home';
        });
      } else if (c.type === 'leave') {
        runAction(function () { return C.leave(); }, 'Ты вышел из клана', function () {
          ui.confirm = null; pendingConfirmFocus = false;
          ui.editProfile = false;
          activeTab = 'home';
        });
      }
      return;
    }
    if (act === 'rating-refresh') { requestRating(true); return; }
    if (act === 'war-enter') {
      const roster = ui.roster && ui.roster instanceof Set ? Array.from(ui.roster) : [];
      if (!roster.length) { toast('Выбери хотя бы одного участника', 'bad', '#i-people'); return; }
      if (roster.length > 20) { toast('В войне участвует до 20 игроков', 'bad', '#i-people'); return; }
      ui.warError = '';
      runAction(function () { return C.enterWar(roster); }, function (res) {
        return res && res.matched ? 'Соперник найден — война началась!' : 'Клан ждёт соперника';
      }, function () { ui.warError = ''; });
      return;
    }
    if (act === 'war-cancel') {
      runAction(function () { return C.cancelWar(); }, 'Участие в войне отменено', function () { ui.warError = ''; });
      return;
    }
    if (act === 'war-attack') {
      pickMirror(target.getAttribute('data-mirror'));
      return;
    }
  }

  function onBodyInput(ev) {
    const target = ev.target;
    if (!target || !target.getAttribute) return;
    const key = target.getAttribute('data-clan-input');
    if (key === 'donateCount') {
      if (ui.donate) ui.donate.count = target.value || '';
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
      const cnt = bodyEl && bodyEl.querySelector('[data-clan-roster-count]');
      if (cnt) cnt.textContent = String(ui.roster.size);
    }
  }

  function onBodyKeydown(ev) {
    if (!ev || !ev.target) return;
    const key = ev.key;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
    const tabEl = ev.target.closest ? ev.target.closest('[data-clan-tab]') : null;
    if (!tabEl) return;
    ev.preventDefault(); ev.stopPropagation();
    const order = ['home', 'rating', 'war'];
    let i = order.indexOf(activeTab);
    if (key === 'ArrowRight') i = (i + 1) % order.length;
    else if (key === 'ArrowLeft') i = (i - 1 + order.length) % order.length;
    else if (key === 'Home') i = 0;
    else i = order.length - 1;
    switchTab(order[i], true);
  }

  function isOpen() {
    return !!(modalEl && modalEl.isConnected !== false && bodyEl);
  }

  function bindBus() {
    if (busBound || !Sky.Bus || typeof Sky.Bus.on !== 'function') return;
    busBound = true;
    Sky.Bus.on('clan:changed', function () {
      if (isOpen()) scheduleRender();
      else if (modalEl) cleanupModalState(true);
    });
    Sky.Bus.on('scene:changed', function () {
      if (isOpen()) closeClan(true);
      else if (modalEl) cleanupModalState(true);
    });
    Sky.Bus.on('game:reset', function () {
      if (isOpen()) closeClan(true);
      cleanupModalState(true);
    });
  }

  function cleanupModalState(clearUi) {
    stopTimers();
    modalEl = null;
    bodyEl = null;
    lastBodyHTML = '';
    lastChatSig = '';
    pendingConfirmFocus = false;
    seasonEndedKey = '';
    if (clearUi) resetUi();
  }

  function startTimers() {
    stopTimers();
    if (typeof setInterval !== 'function') return;
    tickTimer = setInterval(function () {
      if (!isOpen()) { cleanupModalState(true); return; }
      updateTimerText();
    }, 1000);
    pollTimer = setInterval(function () {
      if (!isOpen()) { cleanupModalState(true); return; }
      if (actionBusy) return;
      if (activeTab === 'rating') { requestRating(false); return; }
      if (activeTab === 'home' || activeTab === 'war') requestRefresh(false);
    }, 6000);
  }
  function stopTimers() {
    if (pollTimer) { try { clearInterval(pollTimer); } catch (e) { /* ignore */ } pollTimer = null; }
    if (tickTimer) { try { clearInterval(tickTimer); } catch (e) { /* ignore */ } tickTimer = null; }
  }

  function closeClan(silent) {
    stopTimers();
    const own = modalEl;
    if (own && own.isConnected !== false && typeof UI.closeModal === 'function') {
      try { UI.closeModal(); } catch (e) { /* ignore */ }
    }
    cleanupModalState(true);
    void silent;
  }

  function openClan(view, opts) {
    if (!UI.modal) return false;
    opts = opts || {};
    const C = clan();
    if (!C) { toast('Кланы загружаются…', 'bad', '#i-clock'); return false; }
    const nextTab = view === 'rating' || view === 'war' ? view : 'home';
    const prevTab = activeTab;
    activeTab = nextTab;
    if (!opts.keepDrafts) resetUi();
    if (modalEl && modalEl.isConnected !== false && bodyEl) {
      if (nextTab !== prevTab) {
        ui.editProfile = false;
        ui.confirm = null;
        ui.applyClan = null;
        ui.applyMsg = '';
        ui.actionError = '';
        pendingConfirmFocus = false;
      }
      renderBody();
      if (activeTab === 'rating') requestRating(false);
      requestRefresh(true);
      if (typeof C.flushOutbox === 'function') { try { C.flushOutbox(); } catch (e) { /* ignore */ } }
      return true;
    }
    sfx('open');
    const st = state();
    lastBodyHTML = '';
    lastChatSig = '';
    let initialContent;
    if (activeTab === 'rating') initialContent = ratingHTML();
    else if (activeTab === 'war') initialContent = warHTML(st || {});
    else if (!st) initialContent = statusCardHTML('home');
    else initialContent = clanHomeHTML(st);
    const panel = UI.modal({
      title: 'Клан',
      icon: '#i-shield',
      bodyHTML: tabsHTML() + '<div class="cl-panel" id="cl-panel" role="tabpanel" aria-labelledby="cl-tab-' + activeTab + '">' +
        initialContent + '</div>',
      actions: [],
      dismissible: true,
      onClose: function () { cleanupModalState(true); }
    });
    if (!panel) return false;
    modalEl = panel;
    try { panel.classList.add('clan-modal'); } catch (e) { /* ignore */ }
    try { panel.setAttribute('aria-label', 'Клан'); } catch (e) { /* ignore */ }
    bodyEl = panel.querySelector('.modal-body');
    if (bodyEl) {
      bodyEl.addEventListener('click', onBodyClick);
      bodyEl.addEventListener('input', onBodyInput);
      bodyEl.addEventListener('change', onBodyChange);
      bodyEl.addEventListener('keydown', onBodyKeydown);
    }
    bindBus();
    startTimers();
    renderBody();
    requestRefresh(true);
    if (activeTab === 'rating') requestRating(false);
    if (typeof C.flushOutbox === 'function') { try { C.flushOutbox(); } catch (e) { /* ignore */ } }
    return true;
  }

  UI.openClan = openClan;
  UI.closeClan = closeClan;
  UI._clanIsOpen = function () { return isOpen(); };
  UI._clanRefresh = scheduleRender;
  UI._clanReset = function () { closeClan(true); cleanupModalState(true); };

  /* Закрытие клана по X/фону/Escape/Back/scene:changed/game:reset очищается
     через onClose модалки (panels.js) и проверку isConnected в таймерах. */
})();
