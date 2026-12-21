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
      return new Date(ms + 3 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
    } catch (e) { return ''; }
  }
  function shortNum(n) {
    n = Math.max(0, Math.floor(Number(n) || 0));
    return String(n);
  }

  let modalEl = null;
  let bodyEl = null;
  let activeTab = 'home';
  let refreshQueued = false;
  let pollTimer = null;
  let tickTimer = null;
  let busBound = false;
  let actionBusy = false;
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
    warError: ''
  };

  function resetUi() {
    ui.createName = ''; ui.createTag = ''; ui.createDesc = '';
    ui.searchQ = ''; ui.searchLoading = false; ui.searchError = '';
    ui.applyClan = null; ui.applyMsg = '';
    ui.chatText = '';
    ui.editProfile = false;
    ui.inviteName = '';
    ui.confirm = null;
    ui.roster = null;
    ui.ratingLoading = false;
    ui.warError = '';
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
      '.cl-card{border-radius:16px;border:2px solid rgba(255,255,255,.1);background:rgba(0,0,0,.22);padding:10px;margin:0 0 9px;}',
      '.cl-card h4{margin:0 0 7px;font-size:15px;color:#ffe9a8;display:flex;align-items:center;gap:6px;}',
      '.cl-card h4 svg{width:20px;height:20px;flex:none;}',
      '.cl-note{font-size:12px;color:var(--dim);line-height:1.3;margin:4px 0 7px;}',
      '.cl-field{display:flex;flex-direction:column;gap:4px;margin:0 0 7px;}',
      '.cl-field label{font-size:12px;color:var(--dim);font-weight:800;}',
      '.cl-input,.cl-ta,.cl-sel{width:100%;box-sizing:border-box;border-radius:12px;border:2px solid var(--line);',
      '  background:rgba(0,0,0,.3);color:var(--text);font:inherit;font-size:16px;padding:8px 10px;min-height:44px;}',
      '.cl-ta{min-height:64px;resize:vertical;line-height:1.3;}',
      '.cl-input:focus,.cl-ta:focus{outline:2px solid var(--accent);outline-offset:0;}',
      '.cl-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center;}',
      '.cl-row .btn{min-height:44px;padding:4px 10px;font-size:13px;line-height:1.1;flex:1 1 auto;white-space:normal;}',
      '.cl-member{display:flex;gap:7px;align-items:center;padding:6px 7px;border-radius:12px;background:rgba(0,0,0,.2);margin:0 0 5px;flex-wrap:wrap;}',
      '.cl-member-main{flex:1 1 140px;min-width:0;line-height:1.2;}',
      '.cl-member-main b{display:block;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.cl-member-main span{font-size:11px;color:var(--dim);}',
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
      '.cl-empty{font-size:13px;color:var(--dim);text-align:center;padding:12px 6px;line-height:1.3;}',
      '.cl-list-row{display:flex;gap:7px;align-items:center;padding:7px 8px;border-radius:12px;background:rgba(0,0,0,.2);margin:0 0 6px;}',
      '.cl-list-row.me{border:2px solid rgba(255,207,87,.45);}',
      '.cl-rank{width:28px;text-align:center;font-weight:900;color:#ffe9a8;flex:none;}',
      '.cl-list-main{flex:1;min-width:0;line-height:1.2;}',
      '.cl-list-main b{font-size:14px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.cl-list-main span{font-size:11px;color:var(--dim);}',
      '.cl-score{font-size:18px;font-weight:900;color:#fff;text-align:center;margin:4px 0 7px;}',
      '.cl-score small{display:block;font-size:11px;color:var(--dim);font-weight:700;margin-top:2px;}',
      '.cl-defender{display:flex;gap:7px;align-items:center;padding:7px 8px;border-radius:12px;background:rgba(0,0,0,.2);margin:0 0 6px;flex-wrap:wrap;}',
      '.cl-defender .cl-def-main{flex:1 1 120px;min-width:0;line-height:1.2;}',
      '.cl-defender b{display:block;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.cl-defender small{font-size:11px;color:var(--dim);}',
      '.cl-defender .btn{min-height:40px;padding:3px 10px;font-size:13px;flex:none;}',
      '.cl-ok{color:#b8f7c4;font-size:13px;line-height:1.3;}',
      '.cl-bad{color:#ffb3a8;font-size:13px;line-height:1.3;}',
      '.cl-confirm{border-radius:14px;border:2px solid rgba(255,154,136,.55);background:rgba(229,83,61,.16);padding:9px;margin:0 0 8px;}',
      '.cl-confirm p{margin:0 0 7px;font-size:13px;line-height:1.3;}',
      '.cl-roster{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:5px;max-height:230px;overflow-y:auto;margin:0 0 8px;}',
      '.cl-roster label{display:flex;align-items:center;gap:6px;padding:6px 7px;border-radius:10px;background:rgba(0,0,0,.2);font-size:12.5px;line-height:1.15;min-width:0;}',
      '.cl-roster input{flex:none;width:18px;height:18px;}',
      '.cl-roster span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.cl-check{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dim);margin:2px 0 7px;}',
      '.cl-log{max-height:130px;overflow-y:auto;font-size:11.5px;color:#cdd8ee;line-height:1.35;}',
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
      '@media (max-width:380px){.cl-tab{font-size:12px;padding:0 3px;}.cl-tab svg{width:17px;height:17px;}}'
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
    ui.ratingLoading = true;
    scheduleRender();
    return Promise.resolve(C.rating()).then(function (res) {
      ui.ratingLoading = false;
      if (res && res.ok !== true) ui.searchError = '';
      scheduleRender();
      return res;
    }, function () { ui.ratingLoading = false; scheduleRender(); return null; });
  }

  function scheduleRender() {
    if (refreshQueued) return;
    if (!modalEl || !modalEl.isConnected) return;
    refreshQueued = true;
    const run = function () {
      refreshQueued = false;
      if (!modalEl || !modalEl.isConnected || !bodyEl) return;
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

  function invitesHTML(st) {
    const list = Array.isArray(st.invites) ? st.invites : [];
    if (!list.length) return '';
    return '<div class="cl-card"><h4>' + icon('gift') + 'Приглашения в кланы (' + list.length + ')</h4>' +
      list.map(function (inv) {
        const c = inv.clan || {};
        return '<div class="cl-list-row"><div class="cl-list-main"><b>[' + esc(c.tag) + '] ' + esc(c.name) + '</b>' +
          '<span>' + (c.members || 0) + '/' + (c.maxMembers || 100) + ' · рейтинг ' + fmt(c.rating) +
          (c.description ? ' · ' + esc(c.description) : '') + '</span></div>' +
          '<button type="button" class="btn btn-green" data-clan-act="invite-accept" data-invite="' + esc(inv.id) + '">Вступить</button>' +
          '<button type="button" class="btn btn-dark" data-clan-act="invite-decline" data-invite="' + esc(inv.id) + '">Отклонить</button>' +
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
          const full = (c.members || 0) >= (c.maxMembers || 100);
          return '<div class="cl-list-row">' +
            '<div class="cl-list-main"><b>[' + esc(c.tag) + '] ' + esc(c.name) + '</b>' +
            '<span>' + (c.members || 0) + '/' + (c.maxMembers || 100) + ' участников · рейтинг ' + fmt(c.rating) +
            ' · очки сезона ' + fmt(c.seasonPoints || 0) + '</span>' +
            (c.description ? '<span> ' + esc(c.description) + '</span>' : '') + '</div>' +
            '<button type="button" class="btn btn-green" data-clan-act="pick-apply" data-clan-id="' + esc(c.id) + '"' +
            (full || applying ? ' disabled' : '') + '>' + (applying ? 'Заявка' : 'Вступить') + '</button>' +
            '</div>' +
            (applying ? '<div class="cl-card" style="background:rgba(0,0,0,.3)">' +
              '<div class="cl-field"><label for="cl-apply-msg">Сообщение лидеру (необязательно)</label>' +
              '<textarea id="cl-apply-msg" class="cl-ta" maxlength="140" data-clan-input="applyMsg" placeholder="Например: играю каждый день, готов воевать">' +
              esc(ui.applyMsg) + '</textarea></div>' +
              '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="apply-send" data-clan-id="' + esc(c.id) + '">Отправить заявку</button>' +
              '<button type="button" class="btn btn-dark" data-clan-act="apply-cancel">Отмена</button></div></div>' : '');
        }).join('');
      }
    }
    return invitesHTML(st) +
      '<div class="cl-card">' +
      '  <h4>' + icon('plus') + 'Создать клан</h4>' +
      '  <div class="cl-note">Нужна Цитадель 4 и 50 алмазов. Ты станешь лидером и сможешь принимать заявки, назначать офицеров и вести клан в сезонные войны.</div>' +
      '  <div class="cl-field"><label for="cl-name">Название (3–24)</label>' +
      '    <input id="cl-name" class="cl-input" maxlength="24" data-clan-input="createName" value="' + esc(ui.createName) + '" placeholder="Небесные Волки"></div>' +
      '  <div class="cl-field"><label for="cl-tag">Тег (2–5, буквы/цифры)</label>' +
      '    <input id="cl-tag" class="cl-input" maxlength="5" data-clan-input="createTag" value="' + esc(ui.createTag) + '" placeholder="WOLF" autocapitalize="characters" spellcheck="false"></div>' +
      '  <div class="cl-field"><label for="cl-desc">Описание для игроков (до 160)</label>' +
      '    <textarea id="cl-desc" class="cl-ta" maxlength="160" data-clan-input="createDesc" placeholder="О клане, правила, планы на войны">' + esc(ui.createDesc) + '</textarea></div>' +
      '  <div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="create">Создать клан</button></div>' +
      '</div>' +
      '<div class="cl-card">' +
      '  <h4>' + icon('people') + 'Найти клан</h4>' +
      '  <div class="cl-note">Вступление — по заявке. Лидер или офицер рассмотрит её и примет решение.</div>' +
      '  <div class="cl-field"><label for="cl-search">Название или тег</label>' +
      '    <div class="cl-row"><input id="cl-search" class="cl-input" maxlength="40" data-clan-input="searchQ" value="' + esc(ui.searchQ) + '" placeholder="Например, WOLF" style="flex:1 1 160px">' +
      '    <button type="button" class="btn" data-clan-act="search"' + (searching ? ' disabled' : '') + '>Найти</button></div></div>' +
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
          '<button type="button" class="btn btn-green" data-clan-act="accept" data-app="' + esc(a.id) + '">Принять</button>' +
          '<button type="button" class="btn btn-red" data-clan-act="reject" data-app="' + esc(a.id) + '">Отклонить</button>' +
          '</div>';
      }).join('') + '</div>';
  }

  function chatHTML(st) {
    const msgs = Array.isArray(st.chat) ? st.chat : [];
    const list = msgs.slice(-30).map(function (m) {
      return '<div class="cl-msg"><b>' + esc(m.name) + '</b>' +
        (m.role === 'leader' || m.role === 'officer' ? ' <span class="cl-role ' + m.role + '">' + roleLabel(m.role) + '</span>' : '') +
        ': ' + esc(m.text) + '<small>' + esc(dateTime(m.at).slice(11)) + '</small></div>';
    }).join('');
    return '<div class="cl-card"><h4>' + icon('people') + 'Чат клана</h4>' +
      '<div class="cl-chat" data-clan-chat>' + (list || '<div class="cl-empty">Пока тихо. Напиши первым!</div>') + '</div>' +
      '<div class="cl-field"><label for="cl-chat-text">Сообщение (до 200 символов, без ссылок и мата)</label>' +
      '<div class="cl-row"><input id="cl-chat-text" class="cl-input" maxlength="200" data-clan-input="chatText" value="' + esc(ui.chatText) + '" placeholder="Привет, клан!" style="flex:1 1 180px">' +
      '<button type="button" class="btn btn-green" data-clan-act="chat-send">Отправить</button></div></div></div>';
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
      '<button type="button" class="btn btn-red" data-clan-act="confirm-yes">Подтвердить</button>' +
      '<button type="button" class="btn btn-dark" data-clan-act="confirm-no">Отмена</button></div></div>';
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
        '<input id="cl-edit-name" class="cl-input" maxlength="24" data-clan-input="editName" value="' + esc(ui.editName) + '"></div>' +
        '<div class="cl-field"><label for="cl-edit-tag">Тег</label>' +
        '<input id="cl-edit-tag" class="cl-input" maxlength="5" data-clan-input="editTag" value="' + esc(ui.editTag) + '" autocapitalize="characters" spellcheck="false"></div>' : '') +
      '<div class="cl-field"><label for="cl-edit-desc">Описание</label>' +
      '<textarea id="cl-edit-desc" class="cl-ta" maxlength="160" data-clan-input="editDesc">' + esc(ui.editDesc) + '</textarea></div>' +
      (can.editName ? '<div class="cl-note">Название и тег можно менять не чаще раза в 7 дней.</div>' : '') +
      '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="save-settings">Сохранить</button>' +
      '<button type="button" class="btn btn-dark" data-clan-act="cancel-edit">Отмена</button></div></div>' : '';

    let membersHTML = members.map(function (m) {
      const isSelf = m.id === meId;
      const targetLeader = m.role === 'leader';
      const canPromote = isLeader && !targetLeader;
      const canKick = !isSelf && !targetLeader && (isLeader || (isOfficer && m.role === 'member'));
      const canTransfer = isLeader && !isSelf && !targetLeader;
      let acts = '';
      if (canPromote) {
        acts += '<button type="button" class="btn btn-dark" data-clan-act="set-role" data-member="' + esc(m.id) + '" data-role="' +
          (m.role === 'officer' ? 'member' : 'officer') + '">' + (m.role === 'officer' ? 'Снять офицера' : 'Назначить офицером') + '</button>';
      }
      if (canTransfer) {
        acts += '<button type="button" class="btn btn-dark" data-clan-act="ask-confirm" data-confirm="transfer" data-member="' + esc(m.id) + '" data-name="' + esc(m.name) + '">Передать лидерство</button>';
      }
      if (canKick) {
        acts += '<button type="button" class="btn btn-red" data-clan-act="ask-confirm" data-confirm="kick" data-member="' + esc(m.id) + '" data-name="' + esc(m.name) + '">Исключить</button>';
      }
      return '<div class="cl-member"><div class="cl-member-main"><b>' + esc(m.name) + (isSelf ? ' <small>(ты)</small>' : '') + '</b>' +
        '<span>в клане с ' + esc(dateTime(m.joinedAt).slice(0, 10)) + '</span></div>' +
        '<span class="cl-role ' + esc(m.role) + '">' + roleLabel(m.role) + '</span>' + acts + '</div>';
    }).join('');

    return '' +
      '<div class="cl-card">' +
      '  <h4>' + icon('shield') + '[' + esc(c.tag) + '] ' + esc(c.name) + '</h4>' +
      '  <div class="cl-note">' + (c.description ? esc(c.description) : 'Описание пока не заполнено.') + '</div>' +
      '  <div class="cl-row" style="margin-bottom:6px">' +
      '    <span class="cl-chip">' + roleLabel(st.role) + '</span>' +
      '    <span class="cl-chip">' + members.length + '/' + (c.maxMembers || 100) + ' участников</span>' +
      '    <span class="cl-chip">Рейтинг: ' + fmt(c.rating) + '</span>' +
      (st.rating ? '<span class="cl-chip">#' + st.rating.rank + ' из ' + st.rating.total + '</span>' : '') +
      '  </div>' +
      (can.editProfile ? '<div class="cl-row"><button type="button" class="btn btn-dark" data-clan-act="toggle-edit">' +
        icon('gear') + '<span>Настроить профиль</span></button></div>' : '') +
      '</div>' +
      editHTML +
      (can.manage ? '<div class="cl-card">' +
        '<h4>' + icon('gift') + 'Пригласить игрока</h4>' +
        '<div class="cl-field"><label for="cl-invite-name">Точное имя игрока</label>' +
        '<div class="cl-row"><input id="cl-invite-name" class="cl-input" maxlength="16" data-clan-input="inviteName" value="' + esc(ui.inviteName) + '" placeholder="Имя игрока" style="flex:1 1 160px">' +
        '<button type="button" class="btn btn-green" data-clan-act="invite-send">Пригласить</button></div></div>' +
        '<div class="cl-note">Игрок увидит приглашение в разделе «Клан» и сможет вступить сразу, без заявки.</div>' +
        '</div>' : '') +
      chatHTML(st) +
      applicationsHTML(st) +
      '<div class="cl-card"><h4>' + icon('people') + 'Состав (' + members.length + ')</h4>' +
      confirmHTML() +
      (membersHTML || '<div class="cl-empty">В клане пока никого нет.</div>') +
      (isLeader
        ? '<div class="cl-row" style="margin-top:7px"><button type="button" class="btn btn-red" data-clan-act="ask-confirm" data-confirm="disband">Распустить клан</button></div>'
        : '<div class="cl-row" style="margin-top:7px"><button type="button" class="btn btn-red" data-clan-act="ask-confirm" data-confirm="leave">Выйти из клана</button></div>') +
      '</div>';
  }

  function ratingHTML() {
    const last = clan() && clan().lastRating ? clan().lastRating() : null;
    const st = state();
    const myClanId = st && st.clan ? st.clan.id : '';
    if (ui.ratingLoading && !last) return '<div class="cl-card"><div class="cl-empty">Загружаем рейтинг кланов…</div></div>';
    if (!last) {
      return '<div class="cl-card"><div class="cl-empty">Рейтинг кланов ещё не загружен.</div>' +
        '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="rating-refresh">Обновить</button></div></div>';
    }
    if (last.ok !== true) {
      return '<div class="cl-card"><div class="cl-bad">' + esc(errorText(last.error)) + '</div>' +
        '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="rating-refresh">Повторить</button></div></div>';
    }
    const rows = Array.isArray(last.clans) ? last.clans : [];
    if (!rows.length) {
      return '<div class="cl-card"><div class="cl-empty">Кланов пока нет — создай первый!</div>' +
        '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="rating-refresh">Обновить</button></div></div>';
    }
    return '<div class="cl-card">' +
      '<h4>' + icon('cup') + 'Рейтинг кланов</h4>' +
      '<div class="cl-note">Сезон войн: 10 дней · очки сезона и общий рейтинг. Победа в войне повышает рейтинг, поражение — понижает.</div>' +
      rows.map(function (c) {
        const me = c.id && c.id === myClanId;
        return '<div class="cl-list-row' + (me ? ' me' : '') + '">' +
          '<div class="cl-rank">#' + (c.rank || 0) + '</div>' +
          '<div class="cl-list-main"><b>[' + esc(c.tag) + '] ' + esc(c.name) + '</b>' +
          '<span>' + (c.members || 0) + '/' + (c.maxMembers || 100) + ' · рейтинг ' + fmt(c.rating) +
          ' · очки сезона ' + fmt(c.points || 0) + (c.inWar ? ' · в войне' : '') + '</span></div>' +
          '</div>';
      }).join('') +
      '<div class="cl-row" style="margin-top:7px"><button type="button" class="btn btn-dark" data-clan-act="rating-refresh"' +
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
    return '<div class="cl-field"><label>Кто участвует в войне (до 20 из ' + members.length + ')</label>' +
      '<div class="cl-roster">' + members.map(function (m) {
        const checked = ui.roster.has(m.id);
        return '<label><input type="checkbox" data-clan-roster value="' + esc(m.id) + '"' + (checked ? ' checked' : '') + '>' +
          '<span>' + esc(m.name) + (m.role === 'leader' ? ' (лидер)' : (m.role === 'officer' ? ' (офицер)' : '')) + '</span></label>';
      }).join('') + '</div>' +
      '<div class="cl-note">Выбрано: <b data-clan-roster-count>' + ui.roster.size + '</b>/20. Война создаст замороженные зеркала баз выбранных игроков.</div></div>';
  }

  function rewardText(r) {
    if (!r) return '';
    if (r.skipped === 'flagged') return 'Награда не начислена (аккаунт исключён из наград).';
    const parts = [];
    if (r.gems) parts.push('+' + fmt(r.gems) + ' алмазов');
    if (r.gold) parts.push('+' + fmt(r.gold) + ' золота');
    if (r.elixir) parts.push('+' + fmt(r.elixir) + ' эфира');
    if (r.dark) parts.push('+' + fmt(r.dark) + ' мрака');
    if (r.outcome === 'win') parts.unshift('Склады заполнены на 100%');
    return parts.length ? parts.join(' · ') : 'Без материальной награды';
  }

  function warLastHTML(st) {
    const lw = st && st.lastWar;
    if (!lw) return '';
    const title = lw.outcome === 'win' ? 'Победа в прошлом сезоне!' : lw.outcome === 'draw' ? 'Ничья в прошлом сезоне' : 'Поражение в прошлом сезоне';
    return '<div class="cl-card"><h4>' + icon('medal') + esc(title) + '</h4>' +
      '<div class="cl-note">Счёт ' + fmt(lw.points) + ' : ' + fmt(lw.oppPoints) +
      (lw.opponent ? ' против [' + esc(lw.opponent.tag) + '] ' + esc(lw.opponent.name) : '') + ' · сезон завершён.</div>' +
      '<div class="cl-ok">' + esc(rewardText(lw.reward)) + '</div>' +
      '<div class="cl-note">Награда начислена автоматически один раз. Рейтинг клана обновлён.</div></div>';
  }

  function warHTML(st) {
    const C = clan();
    const war = st.war;
    if (!st.clan) {
      return '<div class="cl-card"><div class="cl-empty">Войны кланов доступны участникам клана. Сначала вступи в клан или создай свой.</div>' +
        warLastHTML(st) + '</div>';
    }
    if (!war) return '<div class="cl-card"><div class="cl-empty">Данные войны ещё загружаются…</div></div>';
    const left = Math.max(0, (war.endsAt || 0) - (war.now || Date.now()));
    let html = '<div class="cl-card">' +
      '<h4>' + icon('swords') + 'Сезонная война кланов</h4>' +
      '<div class="cl-note">Сезон длится 10 дней · до конца: <b data-clan-left>' + esc(C && C.formatLeft ? C.formatLeft(left) : '') + '</b>' +
      ' · зеркала баз фиксируются в начале войны и не меняются при прокачке.</div>';
    if (war.warDisabled) html += '<div class="cl-bad">Войны кланов временно отключены.</div>';
    html += '</div>';
    html += warLastHTML(st);
    if (war.warDisabled) return html;

    if (!war.entered && !war.matched) {
      html += '<div class="cl-card"><h4>' + icon('shield') + 'Участие в сезоне</h4>' +
        '<div class="cl-note">Лидер или офицер выбирает до 20 участников. Когда клан вступает в войну, сервер подбирает соперника и создаёт зеркала баз участников. Победа: склады на 100% и +25 алмазов каждому участнику. Поражение: 25% ресурсов от максимальной вместимости складов.</div>';
      if (st.can && st.can.war) {
        html += rosterEditorHTML(st, war) +
          '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="war-enter">Вступить в войну</button></div>';
      } else {
        html += '<div class="cl-empty">Лидер или офицер ещё не отправил клан в войну этого сезона.</div>';
      }
      if (ui.warError) html += '<div class="cl-bad" style="margin-top:6px">' + esc(ui.warError) + '</div>';
      html += '</div>';
      return html;
    }
    if (war.waiting && !war.matched) {
      const members = st.clan.members || [];
      const names = (war.roster || []).map(function (id) {
        const m = members.find(function (x) { return x.id === id; });
        return m ? m.name : '';
      }).filter(Boolean);
      html += '<div class="cl-card"><h4>' + icon('clock') + 'Ждём соперника</h4>' +
        '<div class="cl-note">Клан уже в очереди на сезон. Как только подберётся другой клан, будут созданы зеркала баз участников.</div>' +
        '<div class="cl-note">Состав: ' + esc(names.join(', ') || '—') + '</div>';
      if (st.can && st.can.war) {
        html += rosterEditorHTML(st, war) +
          '<div class="cl-row"><button type="button" class="btn btn-green" data-clan-act="war-enter">Обновить состав</button>' +
          '<button type="button" class="btn btn-red" data-clan-act="war-cancel">Отменить участие</button></div>';
      }
      html += '</div>';
      return html;
    }
    const m = war.match;
    if (!m) {
      html += '<div class="cl-card"><div class="cl-empty">В этом сезоне клан не участвует в войне.</div></div>';
      return html;
    }
    const finished = !!m.finalized;
    const outcome = m.outcome;
    const statusTitle = finished
      ? (outcome === 'win' ? 'Победа клана!' : outcome === 'draw' ? 'Ничья' : 'Поражение')
      : 'Война идёт';
    html += '<div class="cl-card">' +
      '<h4>' + icon('swords') + esc(statusTitle) + '</h4>' +
      '<div class="cl-score">' + esc(st.clan.tag) + ' ' + fmt(m.pointsSelf) + ' : ' + fmt(m.pointsOpponent) + ' ' + esc(m.opponent.tag) +
      '<small>' + esc(st.clan.name) + ' против [' + esc(m.opponent.tag) + '] ' + esc(m.opponent.name) + '</small></div>' +
      '<div class="cl-row" style="margin-bottom:6px">' +
      '  <span class="cl-chip">Мои очки: ' + fmt(m.myStats.points) + '</span>' +
      '  <span class="cl-chip">Боёв сегодня: ' + fmt(m.attacksToday) + '/' + fmt(war.maxAttacksPerDay) + '</span>' +
      (m.myStats.attacks ? '  <span class="cl-chip">Всего боёв: ' + fmt(m.myStats.attacks) + '</span>' : '') +
      '</div>' +
      '<div class="cl-note">Очки за бой: 1★ = 1, 2★ = 2, 3★ = 3. Одно зеркало можно атаковать один раз в день. ' +
      'За победу в сезоне участники получают 100% складов и +25 алмазов, за поражение — 25% ресурсов от вместимости складов.</div>' +
      (finished && m.reward ? '<div class="' + (outcome === 'win' ? 'cl-ok' : 'cl-bad') + '">' + esc(rewardText(m.reward)) + '</div>' +
        '<div class="cl-note">Награда начислена автоматически.</div>' : '') +
      '</div>';

    html += '<div class="cl-card"><h4>' + icon('shield') + 'Зеркала соперника</h4>' +
      (m.defenders && m.defenders.length ? m.defenders.map(function (d) {
        const blocked = d.attackedByMeToday || (war.match.attacksLeftToday != null && war.match.attacksLeftToday <= 0) ||
          finished || !m.canAttack;
        return '<div class="cl-defender"><div class="cl-def-main"><b>' + esc(d.name) + '</b>' +
          '<small>Цитадель ' + fmt(d.th) + ' · кубки ' + fmt(d.trophies) + ' · отдано очков: ' + fmt(d.lostPoints) + '</small></div>' +
          '<button type="button" class="btn btn-green" data-clan-act="war-attack" data-mirror="' + esc(d.mirrorId) + '"' +
          (blocked ? ' disabled' : '') + '>' + (finished ? 'Сезон завершён' : (d.attackedByMeToday ? 'Атаковано сегодня' : 'Атаковать')) + '</button></div>';
      }).join('') : '<div class="cl-empty">Зеркал нет.</div>') + '</div>';

    if (m.log && m.log.length) {
      html += '<div class="cl-card"><h4>' + icon('clock') + 'Последние бои</h4><div class="cl-log">' +
        m.log.slice().reverse().map(function (e) {
          return esc(dateTime(e.at).slice(11)) + ' · ' + esc(e.attackerName) + ' → ' + esc(e.defenderName) +
            ' · ' + '★'.repeat(e.stars) + ' · +' + fmt(e.points) + ' очков';
        }).join('<br>') + '</div></div>';
    }
    if (ui.warError) html += '<div class="cl-bad">' + esc(ui.warError) + '</div>';
    return html;
  }

  function renderBody() {
    if (!bodyEl) return;
    const st = state();
    let content;
    if (activeTab === 'rating') content = ratingHTML();
    else if (activeTab === 'war') content = warHTML(st || {});
    else if (!st) content = loadingHTML();
    else content = clanHomeHTML(st);
    const scroll = bodyEl.scrollTop || 0;
    bodyEl.innerHTML = tabsHTML() +
      '<div class="cl-panel" id="cl-panel" role="tabpanel" aria-labelledby="cl-tab-' + activeTab + '">' +
      content + '</div>';
    bodyEl.scrollTop = scroll;
    if (activeTab === 'home') {
      const chat = bodyEl.querySelector('[data-clan-chat]');
      if (chat) chat.scrollTop = chat.scrollHeight;
    }
    updateTimerText();
  }

  function updateTimerText() {
    if (!bodyEl) return;
    const el = bodyEl.querySelector('[data-clan-left]');
    if (!el) return;
    const st = state();
    const war = st && st.war;
    if (!war || !war.endsAt) return;
    const C = clan();
    const total = Math.max(0, war.endsAt - (war.startsAt || war.endsAt));
    const passed = Math.max(0, (st.now || 0) - (war.startsAt || 0));
    const remain = Math.max(0, (war.endsAt - (st.now || 0)));
    if (C && C.formatLeft) el.textContent = C.formatLeft(remain);
    void total; void passed;
  }

  function switchTab(next, focus) {
    next = next === 'rating' || next === 'war' ? next : 'home';
    if (next === activeTab) return;
    sfx('click');
    activeTab = next;
    renderBody();
    if (next === 'rating') {
      const C = clan();
      const last = C && C.lastRating ? C.lastRating() : null;
      if (!last) requestRating();
    }
    if (next === 'war') requestRefresh(true);
    if (focus && bodyEl) {
      try {
        const t = bodyEl.querySelector('[data-clan-tab="' + next + '"]');
        if (t && typeof t.focus === 'function') t.focus({ preventScroll: true });
      } catch (e) { /* ignore */ }
    }
  }

  /* ---------- действия ---------- */
  function finishAction(res, okText) {
    actionBusy = false;
    if (res && res.ok === true) {
      if (okText) toast(okText, 'good', '#i-check');
      scheduleRender();
      return true;
    }
    const err = res && res.error ? res.error : 'error';
    toast(errorText(err), 'bad', '#i-x');
    if (activeTab === 'war') ui.warError = errorText(err);
    scheduleRender();
    return false;
  }

  function runAction(fn, okText) {
    if (actionBusy) return;
    actionBusy = true;
    Promise.resolve().then(fn).then(function (res) {
      const ok = finishAction(res, typeof okText === 'function' ? okText(res) : okText);
      return ok;
    }, function () { finishAction({ ok: false, error: 'offline' }); });
  }

  function pickMirror(mirrorId) {
    const C = clan();
    if (!C || !mirrorId) return;
    if (actionBusy) return;
    actionBusy = true;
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
      toast(errorText('offline'), 'bad', '#i-x');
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

    if (act === 'create') {
      runAction(function () { return C.create(ui.createName, ui.createTag, ui.createDesc); }, function () {
        ui.createName = ''; ui.createTag = ''; ui.createDesc = '';
        return 'Клан создан!';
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
      ui.applyClan = target.getAttribute('data-clan-id') || null;
      ui.applyMsg = '';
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
      runAction(function () { return C.apply(cid, ui.applyMsg); }, 'Заявка отправлена');
      ui.applyClan = null; ui.applyMsg = '';
      return;
    }
    if (act === 'accept') { runAction(function () { return C.accept(target.getAttribute('data-app')); }, 'Игрок принят в клан'); return; }
    if (act === 'reject') { runAction(function () { return C.reject(target.getAttribute('data-app')); }, 'Заявка отклонена'); return; }
    if (act === 'invite-send') {
      const name = String(ui.inviteName || '').trim();
      if (!name) { toast('Введи имя игрока', 'bad', '#i-people'); return; }
      runAction(function () { return C.invite(name); }, 'Приглашение отправлено');
      ui.inviteName = '';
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
      runAction(function () { return C.sendChat(text); }, null);
      ui.chatText = '';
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
      runAction(function () { return C.settings(payload); }, 'Профиль клана сохранён').valueOf;
      ui.editProfile = false;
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
      scheduleRender();
      return;
    }
    if (act === 'confirm-no') { ui.confirm = null; scheduleRender(); return; }
    if (act === 'confirm-yes') {
      const c = ui.confirm;
      ui.confirm = null;
      if (!c) return;
      if (c.type === 'kick') {
        runAction(function () { return C.kick(c.memberId); }, 'Игрок исключён');
      } else if (c.type === 'transfer') {
        runAction(function () { return C.transfer(c.memberId); }, 'Лидерство передано');
      } else if (c.type === 'disband') {
        runAction(function () { return C.disband(); }, 'Клан распущен').valueOf;
        activeTab = 'home';
      } else if (c.type === 'leave') {
        runAction(function () { return C.leave(); }, 'Ты вышел из клана').valueOf;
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
      });
      return;
    }
    if (act === 'war-cancel') {
      runAction(function () { return C.cancelWar(); }, 'Участие в войне отменено');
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
    if (key && Object.prototype.hasOwnProperty.call(ui, key)) {
      ui[key] = target.value || '';
    }
  }

  function onBodyChange(ev) {
    const target = ev.target;
    if (!target || !target.getAttribute) return;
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

  function bindBus() {
    if (busBound || !Sky.Bus || typeof Sky.Bus.on !== 'function') return;
    busBound = true;
    Sky.Bus.on('clan:changed', function () { if (modalEl && modalEl.isConnected) scheduleRender(); });
    Sky.Bus.on('scene:changed', function () { if (modalEl && modalEl.isConnected) closeClan(true); });
    Sky.Bus.on('game:reset', function () { closeClan(true); resetUi(); });
  }

  function startTimers() {
    stopTimers();
    if (typeof setInterval === 'function') {
      tickTimer = setInterval(updateTimerText, 1000);
      pollTimer = setInterval(function () {
        if (!modalEl || !modalEl.isConnected) {
          stopTimers();
          modalEl = null; bodyEl = null;
          return;
        }
        if (ui.confirm || ui.editProfile || ui.applyClan) return;
        const st = state();
        requestRefresh(false);
        if (activeTab === 'rating') requestRating(false);
        void st;
      }, 6000);
    }
  }
  function stopTimers() {
    if (pollTimer) { try { clearInterval(pollTimer); } catch (e) { /* ignore */ } pollTimer = null; }
    if (tickTimer) { try { clearInterval(tickTimer); } catch (e) { /* ignore */ } tickTimer = null; }
  }

  function closeClan(silent) {
    stopTimers();
    if (modalEl && typeof UI.closeModal === 'function') {
      try { UI.closeModal(); } catch (e) { /* ignore */ }
    }
    modalEl = null; bodyEl = null;
    ui.confirm = null; ui.editProfile = false; ui.applyClan = null;
    void silent;
  }

  function openClan(view, opts) {
    if (!UI.modal) return false;
    opts = opts || {};
    const C = clan();
    if (!C) { toast('Кланы загружаются…', 'bad', '#i-clock'); return false; }
    activeTab = view === 'rating' || view === 'war' ? view : 'home';
    if (!opts.keepDrafts) resetUi();
    if (modalEl && modalEl.isConnected && bodyEl) {
      renderBody();
      if (activeTab === 'rating') requestRating();
      requestRefresh(true);
      return true;
    }
    sfx('open');
    const st = state();
    const panel = UI.modal({
      title: 'Клан',
      icon: '#i-shield',
      bodyHTML: tabsHTML() + '<div class="cl-panel" id="cl-panel" role="tabpanel" aria-labelledby="cl-tab-' + activeTab + '">' +
        (st ? (activeTab === 'home' ? clanHomeHTML(st) : activeTab === 'rating' ? ratingHTML() : warHTML(st)) : loadingHTML()) + '</div>',
      actions: [],
      dismissible: true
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
    if (activeTab === 'rating') requestRating(true);
    return true;
  }

  UI.openClan = openClan;
  UI.closeClan = closeClan;
  UI._clanIsOpen = function () { return !!(modalEl && modalEl.isConnected); };
  UI._clanRefresh = scheduleRender;
  UI._clanReset = function () { resetUi(); closeClan(true); };

  /* Закрытие клана по scene:changed/game:reset уже через общий Bus-модалку. */
})();
