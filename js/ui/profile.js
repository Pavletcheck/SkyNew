/* SkyNew — профиль игрока: имя, аватар, уровень и награды */
(function () {
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  function icon(id) { return UI._icon ? UI._icon(id) : ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  // Карандаш рисуем сами: в спрайте иконки нет.
  function pencilSVG(cls) {
    return '<svg class="' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M4 20l1-4L16 5l3 3L8 19z" fill="#ffd257" stroke="#2b3a5b" stroke-width="1.8" stroke-linejoin="round"/>' +
      '<path d="M14 7l3 3" stroke="#2b3a5b" stroke-width="1.8"/></svg>';
  }
  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber)
      ? Sky.State.formatNumber(n) : String(Math.floor(n || 0));
  }

  function versionLabel() {
    const v = (Sky.Update && typeof Sky.Update.version === 'function') ? Sky.Update.version() : '';
    return v ? 'Версия ' + v : '';
  }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* без звука */ }
  }
  function isVkContext() {
    try {
      return !!(Sky.Platform && Sky.Platform.isVkContext && Sky.Platform.isVkContext());
    } catch (e) { return false; }
  }
  function isTelegramContext() {
    try {
      return !!(Sky.Platform && Sky.Platform.isTelegramContext && Sky.Platform.isTelegramContext());
    } catch (e) { return false; }
  }
  function isLinkedPlatform() {
    return isVkContext() || isTelegramContext();
  }

  /* ---------- PWA: установка и полноэкранный режим ---------- */
  function pwaIsVk() {
    try {
      if (Sky.PWA && typeof Sky.PWA.isVK === 'function') return !!Sky.PWA.isVK();
    } catch (e) { /* ignore */ }
    return isVkContext();
  }

  /* Кнопки профиля для установки PWA и Fullscreen API. В ВК и в standalone
     они не нужны; на iOS Safari кнопка установки открывает инструкцию
     «Поделиться → На экран „Домой“», а на Android/Chrome вызывает
     отложенный beforeinstallprompt. */
  function pwaButtons() {
    const out = { install: null, fullscreen: null };
    const P = Sky.PWA;
    if (!P || pwaIsVk() || isTelegramContext()) return out;
    try {
      if (typeof P.isStandalone === 'function' && P.isStandalone()) return out;
    } catch (e) { /* ignore */ }
    try {
      if (typeof P.canInstall === 'function' && P.canInstall()) {
        out.install = { label: 'Установить игру', icon: 'plus' };
      } else if (typeof P.isIOS === 'function' && P.isIOS()) {
        out.install = { label: 'На экран „Домой“', icon: 'home' };
      }
    } catch (e) { /* ignore */ }
    try {
      if (typeof P.canFullscreen === 'function' && P.canFullscreen()) {
        const fs = !!(typeof P.isFullscreen === 'function' && P.isFullscreen());
        out.fullscreen = {
          label: fs ? 'Выйти из полного экрана' : 'Во весь экран',
          icon: 'move'
        };
      }
    } catch (e) { /* ignore */ }
    return out;
  }

  function openInstallHelp() {
    if (!UI.modal) return;
    const text = (Sky.PWA && Sky.PWA.HINT_TEXT) ||
      'Добавь SkyNew на экран „Домой“ — игра откроется без адресной строки и панелей Safari: ' +
      'Поделиться → На экран „Домой“ → Добавить.';
    UI.modal({
      title: 'SkyNew на экране „Домой“',
      icon: '#i-home',
      dismissible: true,
      bodyHTML: '<div class="prof-note"><svg aria-hidden="true"><use href="#i-home"/></svg>' +
        '<span>' + esc(text) + '</span></div>',
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }]
    });
  }
  function thName() {
    const d = Sky.Data && Sky.Data.buildings && Sky.Data.buildings.citadel;
    return (d && d.name) || 'Цитадель';
  }

  /* ---------- статус облака и код восстановления ---------- */
  function cloudStatusInfo(st) {
    const vk = isVkContext() || !!(st && st.mode === 'vk');
    const tg = isTelegramContext() || !!(st && st.mode === 'tg');
    const state = (st && st.state) ? st.state : 'local';
    if (st && st.localState === 'failed') {
      const cloudSaved = state === 'saved';
      return {
        state: 'error', icon: 'x',
        label: 'Локальная копия не сохранена',
        hint: cloudSaved
          ? 'Прогресс сохранён в облаке'
          : (st.localMessage || 'Прогресс в облаке или сохраните код восстановления')
      };
    }
    if (state === 'saved') {
      return {
        state: state, icon: 'shield',
        label: vk ? 'Сохранено в облаке ВК' : (tg ? 'Сохранено в облаке Telegram' : 'Сохранено в облаке'),
        hint: 'Прогресс в безопасности'
      };
    }
    if (state === 'saving') {
      return { state: state, icon: 'clock', label: 'Сохранение…', hint: 'Отправляем прогресс в облако' };
    }
    if (state === 'dirty') {
      return { state: state, icon: 'clock', label: 'Ожидает сохранения…', hint: 'Изменения скоро уйдут в облако' };
    }
    if (state === 'offline') {
      return {
        state: state, icon: 'x', label: 'Не отправлено — офлайн',
        hint: 'Прогресс сохранён на устройстве и отправится при связи'
      };
    }
    if (state === 'error') {
      const err = (st && st.lastError) || '';
      let hint = 'Попробуем отправить прогресс позже';
      if (err === 'token_mismatch' || err === 'unauthorized') {
        hint = 'Код восстановления устарел — войдите с новым кодом';
      } else if (err === 'too_large') {
        hint = 'Сейв слишком большой для облака';
      } else if (err === 'name_taken') {
        hint = 'Это имя уже занято — выберите другое в профиле';
      } else if (err === 'name_bad_chars' || err === 'name_bad_length' || err === 'name_forbidden') {
        hint = 'Имя не подходит — выберите другое в профиле';
      } else if (err === 'conflict') {
        hint = 'Прогресс обновлён с другого устройства';
      }
      return { state: state, icon: 'x', label: 'Ошибка синхронизации', hint: hint };
    }
    return {
      state: 'local', icon: 'lock',
      label: vk ? 'Сохранение в облаке ВК' : (tg ? 'Сохранение в облаке Telegram' : 'Локальное сохранение'),
      hint: vk ? 'Подключение к облаку ВК…'
        : (tg ? 'Подключение к облаку Telegram — прогресс привязан к вашему Telegram ID' : 'Облако пока недоступно')
    };
  }

  function cloudStatusInner(info) {
    return icon(info.icon) + '<div class="prof-cloud-txt"><b data-cloud-label>' +
      esc(info.label) + '</b>' +
      (info.hint ? '<span data-cloud-hint>' + esc(info.hint) + '</span>' : '') +
      '</div>';
  }

  function cloudRecoveryAvailable() {
    const C = Sky.Cloud;
    if (!C || isVkContext() || C.mode !== 'web') return false;
    if (typeof C.exportRecovery !== 'function') return false;
    const exp = C.exportRecovery();
    return !!(exp && exp.ok && exp.code);
  }

  function shouldShowRecoveryReminder() {
    const C = Sky.Cloud;
    if (!C || isVkContext() || C.mode !== 'web') return false;
    if (typeof C.recoveryAcknowledged === 'function' && C.recoveryAcknowledged()) return false;
    return cloudRecoveryAvailable();
  }

  function recoveryReminderHTML() {
    return [
      '<div class="prof-recovery-warn" role="note">',
      '  <div class="prof-recovery-warn-head">' + icon('shield') +
        '<b>Сохраните код восстановления</b></div>',
      '  <p>Без него при очистке кэша браузера прогресс не восстановить.</p>',
      '  <div class="prof-recovery-warn-actions">',
      '    <button type="button" class="btn btn-primary" data-recovery-show>' +
        icon('shield') + '<span>Показать код</span></button>',
      '    <button type="button" class="btn btn-dark" data-recovery-ack>' +
        icon('check') + '<span>Я сохранил код</span></button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function bindRecoverySlot(root) {
    if (!root || !root.querySelector) return;
    const show = root.querySelector('[data-recovery-show]');
    if (show) {
      show.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        sfx('click');
        openRecovery();
      });
    }
    const ack = root.querySelector('[data-recovery-ack]');
    if (ack) {
      ack.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        sfx('click');
        const C = Sky.Cloud;
        if (C && typeof C.ackRecovery === 'function') {
          try { C.ackRecovery(); } catch (e) { /* ignore */ }
        }
        fillRecoverySlot(true);
        UI.toast('Код сохранён — напоминание скрыто', 'good', '#i-check');
      });
    }
  }

  function fillRecoverySlot(force) {
    if (!el || !el.querySelector) return;
    const slot = el.querySelector('[data-recovery-slot]');
    if (!slot) return;
    const show = shouldShowRecoveryReminder();
    const C = Sky.Cloud;
    const key = show ? ('on:' + (C && C.webId ? C.webId : '')) : 'off';
    if (!force && slot.getAttribute && slot.getAttribute('data-key') === key) return;
    if (slot.setAttribute) slot.setAttribute('data-key', key);
    slot.innerHTML = show ? recoveryReminderHTML() : '';
    if (show) bindRecoverySlot(slot);
  }

  function applyCloudStatusUI(st) {
    if (!el || !el.querySelector) return;
    const chip = el.querySelector('[data-cloud-status]');
    const info = cloudStatusInfo(st);
    if (chip) {
      if (chip.setAttribute) chip.setAttribute('data-state', info.state);
      chip.innerHTML = cloudStatusInner(info);
    }
    fillRecoverySlot(false);
  }

  function cloudBlockHTML() {
    const st = (Sky.Cloud && typeof Sky.Cloud.status === 'function')
      ? Sky.Cloud.status() : null;
    const info = cloudStatusInfo(st);
    const codeBtn = isLinkedPlatform() ? '' :
      '<button type="button" class="btn btn-dark prof-cloud-code" data-act="recovery">' +
      icon('shield') + '<span>Код восстановления</span></button>';
    return [
      '<div class="prof-cloud-row">',
      '  <div class="prof-cloud" data-cloud-status data-state="' + esc(info.state) +
        '" role="status" aria-live="polite">' + cloudStatusInner(info) + '</div>',
      codeBtn,
      '</div>'
    ].join('');
  }

  function recoverySlotHTML() {
    if (isLinkedPlatform()) return '';
    const show = shouldShowRecoveryReminder();
    const C = Sky.Cloud;
    const key = show ? ('on:' + (C && C.webId ? C.webId : '')) : 'off';
    return '<div data-recovery-slot data-key="' + esc(key) + '">' +
      (show ? recoveryReminderHTML() : '') + '</div>';
  }

  function setHidden(node, hide) {
    if (!node) return;
    try { node.hidden = !!hide; } catch (e) { /* ignore */ }
    try {
      if (hide) node.setAttribute('hidden', '');
      else node.removeAttribute('hidden');
    } catch (e) { /* ignore */ }
  }

  function copyCodeToClipboard(text, ta) {
    if (!text) return;
    const done = function () {
      try { UI.toast('Код скопирован', 'good', '#i-check'); } catch (e) { /* ignore */ }
    };
    const fallback = function () {
      if (ta && typeof ta.select === 'function') {
        try { ta.focus(); ta.select(); document.execCommand('copy'); done(); return; }
        catch (e) { /* ignore */ }
      }
      try { UI.toast('Выделите код и скопируйте вручную', 'bad', '#i-x'); } catch (e) { /* ignore */ }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, fallback);
        return;
      }
    } catch (e) { /* fallback ниже */ }
    fallback();
  }

  /* ---------- уведомления ВК (P2) ---------- */
  function vkNotificationsAvailable() {
    try {
      if (window.vkBridge && typeof window.vkBridge.send === 'function') return true;
      if (Sky.Platform && typeof Sky.Platform.allowNotifications === 'function') return true;
    } catch (e) { /* ignore */ }
    return false;
  }

  function allowVkNotifications() {
    let send = null;
    try {
      if (window.vkBridge && typeof window.vkBridge.send === 'function') {
        send = function () { return window.vkBridge.send('VKWebAppAllowNotifications', {}); };
      } else if (Sky.Platform && typeof Sky.Platform.allowNotifications === 'function') {
        send = function () { return Sky.Platform.allowNotifications(); };
      }
    } catch (e) { send = null; }
    if (!send) {
      UI.toast('Уведомления ВК недоступны в этом окне', 'bad', '#i-x');
      return;
    }
    let pending;
    try { pending = send(); }
    catch (e) { UI.toast('Не удалось запросить уведомления ВК', 'bad', '#i-x'); return; }
    Promise.resolve(pending).then(function (res) {
      const val = (res && typeof res === 'object' && 'result' in res) ? res.result : res;
      if (val === true || val === 1 || val === 'true') {
        UI.toast('Уведомления ВК включены', 'good', '#i-check');
      } else if (val === false || val === 0 || val === 'false') {
        UI.toast('Уведомления ВК выключены. Включить можно в настройках ВКонтакте', 'bad', '#i-x');
      } else {
        UI.toast('Уведомления ВК недоступны', 'bad', '#i-x');
      }
    }, function (err) {
      let denied = false;
      try {
        const d = (err && err.error_data) || err || {};
        const reason = String(err && (err.error_msg || err.message) ||
          d.error_reason || d.error_msg || '').toLowerCase();
        if (d.error_code === 6 || /denied|deny|отказ|отклон|запрещ/.test(reason)) denied = true;
      } catch (e) { /* ignore */ }
      UI.toast(denied ? 'Вы отклонили уведомления ВК' : 'Не удалось включить уведомления ВК', 'bad', '#i-x');
    });
  }

  function leagueInfo(trophies) {
    if (Sky.Leagues) return Sky.Leagues.progress(trophies);
    return {
      league: { name: 'Зелёные луга', color: '#7bd389' },
      next: { name: 'Ветряные скалы', min: 400 },
      trophies: trophies || 0, left: Math.max(0, 400 - (trophies || 0)),
      pct: 0, max: false
    };
  }

  function shieldText(ms) {
    if (Sky.Pvp && typeof Sky.Pvp.formatLeft === 'function') return Sky.Pvp.formatLeft(ms);
    const sec = Math.max(0, Math.ceil((ms || 0) / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return h > 0 ? h + 'ч ' + m + 'м' : m + 'м';
  }

  function shieldLeft() {
    return (Sky.State && Sky.State.shieldLeft) ? Sky.State.shieldLeft() : 0;
  }

  function leagueBlock(trophies) {
    const prog = leagueInfo(trophies);
    const sub = prog.max
      ? 'Высшая лига — выше только звёзды'
      : 'До «' + prog.next.name + '»: ' + fmt(prog.left) + ' кубков';
    return [
      '<div class="prof-league" style="--lg:' + (prog.league.color || '#7bd389') + '">',
      '  <div class="prof-league-top"><span class="prof-league-dot"></span>',
      '    <b>' + esc(prog.league.name) + '</b><span>' + fmt(prog.trophies) + ' ★</span></div>',
      '  <span class="prof-league-bar"><i style="width:' + prog.pct + '%"></i></span>',
      '  <div class="prof-league-sub">' + esc(sub) + '</div>',
      '</div>'
    ].join('');
  }

  function shieldBlock(ms) {
    if (!(ms > 0)) return '';
    return [
      '<div class="prof-shield">' + icon('shield'),
      '<div><b>Щит предков</b><br>Бури не придут ещё ',
      '<span data-shield-left>' + shieldText(ms) + '</span></div></div>'
    ].join('');
  }
  UI._style('profile', [
    '.sky-profile{position:absolute;left:0;right:0;bottom:0;top:calc(var(--hud-b, calc(152px + var(--safe-t))) + 8px);',
    '  z-index:37;display:flex;flex-direction:column;padding:0;border-radius:24px 24px 0 0;overflow:hidden;}',
    '@media (max-width:520px){.sky-profile{top:calc(var(--hud-b, calc(152px + var(--safe-t))) + 8px);}}',
    '.prof-head{flex:none;display:flex;align-items:center;gap:8px;padding:10px 12px 8px;',
    '  border-bottom:2px solid rgba(0,0,0,.25);}',
    '.prof-title{flex:1;min-width:0;font-size:23px;font-weight:900;white-space:nowrap;overflow:hidden;',
    '  text-overflow:ellipsis;}',
    '.prof-head .sky-close{width:56px;height:56px;min-width:56px;}',
    '.prof-body{flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;',
    '  padding:12px 12px calc(18px + var(--safe-b));}',
    '.prof-body > *{max-width:760px;margin-left:auto;margin-right:auto;}',

    '.prof-hero{display:grid;grid-template-columns:88px minmax(0,1fr);gap:12px;align-items:center;',
    '  background:linear-gradient(180deg,rgba(255,207,87,.13),rgba(0,0,0,.2));',
    '  border:2px solid rgba(255,255,255,.08);border-radius:20px;padding:12px;margin-bottom:10px;}',
    '.prof-avatar{position:relative;width:88px;height:88px;border-radius:50%;flex:none;',
    '  display:flex;align-items:center;justify-content:center;',
    '  background:radial-gradient(circle at 35% 28%,#7fb7ff,#3f5f9e 62%,#2b3a5b);',
    '  border:3px solid #0f1729;box-shadow:0 4px 0 rgba(0,0,0,.3);cursor:pointer;}',
    '.prof-avatar > svg{width:56px;height:56px;}',
    '.prof-avatar > img{width:100%;height:100%;object-fit:contain;display:block;border-radius:50%;}',
    '.prof-avatar-badge{position:absolute;left:-2px;top:-2px;width:30px;height:30px;border-radius:50%;',
    '  display:flex;align-items:center;justify-content:center;background:#2b3a5b;',
    '  border:2px solid #0f1729;box-shadow:0 2px 0 rgba(0,0,0,.3);pointer-events:none;}',
    '.prof-avatar-badge svg{width:18px;height:18px;}',
    '.prof-lvl{position:absolute;right:-4px;bottom:-4px;min-width:34px;height:28px;padding:0 7px;',
    '  border-radius:999px;background:linear-gradient(180deg,#ffe28a,#e9a51b);color:#3a2a00;',
    '  border:2px solid #0f1729;font-size:13px;font-weight:900;display:flex;align-items:center;',
    '  justify-content:center;white-space:nowrap;pointer-events:none;}',
    '.prof-id{min-width:0;}',
    '.prof-name-row{display:flex;align-items:center;gap:7px;min-width:0;}',
    '.prof-name{font-size:25px;font-weight:900;line-height:1.1;overflow:hidden;text-overflow:ellipsis;',
    '  white-space:nowrap;min-width:0;}',
    '.prof-name-btn{width:44px;height:44px;min-width:44px;padding:0;border-radius:50%;',
    '  border:2px solid #0f1729;background:linear-gradient(180deg,#46588a,#2b3a5b);',
    '  display:flex;align-items:center;justify-content:center;cursor:pointer;',
    '  box-shadow:0 3px 0 rgba(0,0,0,.3);}',
    '.prof-name-btn svg{width:22px;height:22px;}',
    '.prof-name-btn.is-disabled{opacity:.4;cursor:not-allowed;}',
    '.prof-xp-line{display:flex;align-items:center;justify-content:space-between;gap:8px;',
    '  font-size:13px;color:var(--dim);font-weight:800;margin-top:6px;line-height:1.1;}',
    '.prof-xp-line b{color:var(--text);font-size:14px;flex:none;}',
    '.prof-xp-line span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.prof-xp-bar{display:block;height:14px;border-radius:999px;background:rgba(0,0,0,.4);',
    '  border:2px solid rgba(0,0,0,.35);overflow:hidden;margin-top:5px;}',
    '.prof-xp-bar i{display:block;height:100%;border-radius:999px;',
    '  background:linear-gradient(90deg,#ffe28a,#e9a51b);transition:width .25s ease;}',

    '.prof-league{background:rgba(0,0,0,.2);border:2px solid rgba(255,255,255,.08);',
    '  border-left:5px solid var(--lg,#7bd389);border-radius:16px;padding:9px 11px;margin-bottom:10px;}',
    '.prof-league-top{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:900;line-height:1.1;}',
    '.prof-league-dot{width:12px;height:12px;border-radius:50%;flex:none;background:var(--lg,#7bd389);',
    '  box-shadow:0 0 0 3px rgba(255,255,255,.07);}',
    '.prof-league-top b{flex:1;min-width:0;color:var(--lg,#7bd389);white-space:nowrap;overflow:hidden;',
    '  text-overflow:ellipsis;}',
    '.prof-league-top span{font-size:14px;color:#ffe9a8;flex:none;}',
    '.prof-league-bar{display:block;height:11px;border-radius:999px;background:rgba(0,0,0,.42);',
    '  border:2px solid rgba(0,0,0,.35);overflow:hidden;margin:6px 0 4px;}',
    '.prof-league-bar i{display:block;height:100%;border-radius:999px;',
    '  background:linear-gradient(90deg,#9ef0aa,#54c96b);}',
    '.prof-league-sub{font-size:12px;color:var(--dim);line-height:1.2;}',
    '.prof-shield{display:flex;align-items:center;gap:9px;background:rgba(127,183,255,.14);',
    '  border:2px solid rgba(127,183,255,.4);border-radius:14px;padding:8px 10px;margin-bottom:10px;',
    '  font-size:14px;line-height:1.2;color:#dcecff;}',
    '.prof-shield svg{width:30px;height:30px;flex:none;}',
    '.prof-shield b{color:#bfe0ff;}',

    /* облачный статус и код восстановления (компактный блок «сохранено») */
    '.prof-cloud-row{display:flex;align-items:center;gap:6px;margin:0 auto 10px;flex-wrap:wrap;}',
    '.prof-cloud{flex:1;min-width:170px;display:flex;align-items:center;gap:7px;background:rgba(0,0,0,.22);',
    '  border:2px solid rgba(255,255,255,.08);border-radius:14px;padding:6px 9px;line-height:1.15;}',
    '.prof-cloud svg{width:22px;height:22px;flex:none;}',
    '.prof-cloud-txt{min-width:0;display:flex;flex-direction:column;gap:1px;}',
    '.prof-cloud-txt b{font-size:13px;font-weight:900;color:#dcecff;overflow-wrap:anywhere;}',
    '.prof-cloud-txt span{font-size:11.5px;color:var(--dim);line-height:1.15;overflow-wrap:anywhere;}',
    '.prof-cloud[data-state="saved"]{border-color:rgba(84,201,107,.5);background:rgba(84,201,107,.12);}',
    '.prof-cloud[data-state="saved"] b{color:#b8f5c5;}',
    '.prof-cloud[data-state="saving"]{border-color:rgba(127,183,255,.45);background:rgba(127,183,255,.1);}',
    '.prof-cloud[data-state="saving"] b{color:#cfe4ff;}',
    '.prof-cloud[data-state="dirty"]{border-color:rgba(255,207,87,.45);background:rgba(255,207,87,.1);}',
    '.prof-cloud[data-state="dirty"] b{color:#ffe9a8;}',
    '.prof-cloud[data-state="offline"]{border-color:rgba(255,154,136,.5);background:rgba(255,154,136,.12);}',
    '.prof-cloud[data-state="offline"] b{color:#ffd0c7;}',
    '.prof-cloud[data-state="error"]{border-color:rgba(229,83,61,.55);background:rgba(229,83,61,.14);}',
    '.prof-cloud[data-state="error"] b{color:#ffc2b8;}',
    '.prof-cloud-code{min-height:44px;padding:4px 10px;font-size:13px;line-height:1.1;gap:6px;flex:none;}',
    '.prof-cloud-code svg{width:20px;height:20px;flex:none;}',
    '.prof-recovery-warn{background:linear-gradient(180deg,rgba(255,207,87,.16),rgba(0,0,0,.22));',
    '  border:2px solid rgba(255,207,87,.55);border-radius:16px;padding:10px 12px;margin:0 auto 10px;}',
    '.prof-recovery-warn-head{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:900;color:#ffe9a8;}',
    '.prof-recovery-warn-head svg{width:26px;height:26px;flex:none;}',
    '.prof-recovery-warn p{margin:4px 0 8px;font-size:13px;line-height:1.3;color:#f2e6c4;}',
    '.prof-recovery-warn-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}',
    '.prof-recovery-warn-actions .btn{min-height:46px;padding:4px 8px;font-size:14px;line-height:1.1;gap:6px;white-space:normal;}',
    '.prof-recovery-warn-actions svg{width:22px;height:22px;flex:none;}',
    '.prof-recovery-code{width:100%;box-sizing:border-box;margin:0 0 10px;padding:10px 12px;border-radius:14px;',
    '  border:2px solid rgba(255,255,255,.12);background:rgba(0,0,0,.35);color:#dbe6ff;font:inherit;font-size:16px;',
    '  line-height:1.3;resize:vertical;word-break:break-all;}',
    '.prof-recovery-input{font-size:16px;}',
    '.modal .name-input{font-size:20px;}',
    '.prof-recovery-confirm[hidden]{display:none!important;}',
    '.prof-recovery-confirm .avatar-actions{margin-top:8px;}',

    '.prof-progress-btn{display:flex;box-sizing:border-box;width:100%;min-height:64px;margin:0 auto 10px;font-size:20px;border-radius:18px;}',
    '.prof-progress-btn svg{width:30px;height:30px;flex:none;}',
    '.prof-clan-btn{display:flex;align-items:center;gap:9px;box-sizing:border-box;width:100%;min-height:54px;margin:0 auto 10px;',
    '  padding:5px 12px;border-radius:16px;font-size:15px;line-height:1.15;text-align:left;justify-content:flex-start;}',
    '.prof-clan-btn svg{width:26px;height:26px;flex:none;}',
    '.prof-clan-btn .prof-clan-txt{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.prof-clan-btn .prof-clan-badge{flex:none;width:11px;height:11px;border-radius:50%;background:#ffd257;box-shadow:0 0 0 2px rgba(0,0,0,.35);}',
    '.prof-chips{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:10px;}',
    '.prof-chip{display:flex;align-items:center;gap:7px;min-width:0;background:rgba(0,0,0,.22);',
    '  border-radius:14px;padding:8px 10px;font-size:13px;color:var(--dim);line-height:1.1;}',
    '.prof-chip svg{width:26px;height:26px;flex:none;}',
    '.prof-chip span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.prof-chip b{font-size:19px;color:#ffe9a8;flex:none;}',

    '.prof-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:12px;}',
    '.prof-stat{display:flex;align-items:center;gap:8px;min-width:0;background:rgba(0,0,0,.22);',
    '  border-radius:14px;padding:9px 10px;}',
    '.prof-stat svg{width:28px;height:28px;flex:none;}',
    '.prof-stat-txt{min-width:0;line-height:1.1;}',
    '.prof-stat-txt span{display:block;font-size:12px;color:var(--dim);font-weight:800;}',
    '.prof-stat-txt b{display:block;font-size:19px;margin-top:2px;white-space:nowrap;',
    '  overflow:hidden;text-overflow:ellipsis;}',

    '.prof-sec{display:flex;align-items:center;gap:7px;margin-top:10px;margin-bottom:7px;font-size:14px;',
    '  font-weight:900;color:#cdd8ee;letter-spacing:.3px;}',
    '.prof-sec svg{width:20px;height:20px;}',
    /* Второстепенные действия — компактный список, чтобы главные кнопки
       («Прогресс», аватар, имя) оставались визуальными акцентами. */
    '.prof-actions{display:grid;grid-template-columns:1fr;gap:6px;}',
    '@media (min-width:640px){.prof-actions{grid-template-columns:repeat(2,minmax(0,1fr));}}',
    '.prof-actions .prof-action:last-child:nth-child(odd){grid-column:1/-1;}',
    '.prof-action{min-height:48px;padding:4px 12px;font-size:14px;line-height:1.1;gap:8px;white-space:normal;',
    '  justify-content:flex-start;box-shadow:0 3px 0 rgba(0,0,0,.28);}',
    '.prof-action svg{width:22px;height:22px;flex:none;}',
    '.prof-action span{min-width:0;overflow-wrap:anywhere;text-align:left;}',
    '.prof-danger{max-width:760px;margin:12px auto 0;padding-top:10px;border-top:2px solid rgba(255,255,255,.1);text-align:center;}',
    '.prof-delete-link{appearance:none;-webkit-appearance:none;border:0;background:none;cursor:pointer;',
    '  font:inherit;font-size:13px;font-weight:800;color:#d9a6a6;opacity:.85;min-height:44px;padding:0 14px;',
    '  display:inline-flex;align-items:center;justify-content:center;gap:5px;text-decoration:underline;text-underline-offset:3px;}',
    '.prof-delete-link:hover{opacity:1;}',
    '.prof-delete-link svg{width:16px;height:16px;flex:none;opacity:.85;}',
    '.prof-note{display:flex;align-items:center;gap:9px;background:rgba(0,0,0,.2);',
    '  border-radius:14px;padding:9px 10px;margin:0 0 10px;font-size:14px;line-height:1.3;color:#c9d6ee;}',
    '.prof-note svg{width:28px;height:28px;flex:none;}',
    '.prof-doc{background:rgba(0,0,0,.2);border-radius:14px;padding:10px 12px;margin:0 0 10px;',
    '  font-size:14px;line-height:1.4;color:#dbe6ff;}',
    '.prof-doc b{display:block;color:#fff;font-size:15px;margin-bottom:4px;}',
    '.prof-doc p{margin:0;}',

    /* редактор имени */
    '.name-edit{display:flex;flex-direction:column;gap:8px;}',
    '.name-input{width:100%;height:56px;padding:0 14px;border-radius:14px;border:3px solid var(--line);',
    '  background:rgba(0,0,0,.3);color:var(--text);font:inherit;font-size:20px;font-weight:900;}',
    '.name-input:focus{outline:3px solid var(--accent);outline-offset:0;}',
    '.name-hint{font-size:13px;color:var(--dim);line-height:1.25;}',

    /* выбор аватара */
    '.avatar-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;}',
    '.avatar-cell{display:flex;flex-direction:column;align-items:center;gap:3px;padding:6px 4px;',
    '  border-radius:14px;border:2px solid rgba(255,255,255,.1);background:rgba(0,0,0,.22);',
    '  cursor:pointer;font:inherit;color:var(--text);}',
    '.avatar-cell img{width:100%;height:56px;object-fit:contain;display:block;}',
    '.avatar-cell span{font-size:11px;font-weight:800;color:var(--dim);line-height:1.1;',
    '  max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.avatar-cell.on{border-color:#ffd257;background:rgba(255,207,87,.14);}',
    '.avatar-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px;}',
    '.avatar-actions .btn{min-height:56px;font-size:15px;}',

    '@media (max-width:390px){',
    '  .prof-title{font-size:20px;}',
    '  .prof-hero{grid-template-columns:76px minmax(0,1fr);gap:10px;padding:10px;}',
    '  .prof-avatar{width:76px;height:76px;}',
    '  .prof-avatar > svg{width:48px;height:48px;}',
    '  .prof-name{font-size:21px;}',
    '  .prof-action{font-size:14px;min-height:48px;}',
    '  .prof-action svg{width:22px;height:22px;}',
    '  .avatar-cell img{height:48px;}',
    '}',
    '@media (max-width:340px){',
    '  .prof-actions{grid-template-columns:1fr;}',
    '  .avatar-grid{grid-template-columns:repeat(3,minmax(0,1fr));}',
    '}',

    /* Профиль, открытый с экрана загрузки: окно поверх лоадера,
       сам лоадер остаётся видимым за полупрозрачным фоном. */
    'body.sky-profile-loading .sky-profile{position:fixed;left:50%;right:auto;bottom:auto;top:50%;',
    '  transform:translate(-50%,-50%);width:min(600px,calc(100vw - 24px));',
    '  max-height:calc(100vh - 24px - var(--safe-t) - var(--safe-b));',
    '  max-height:calc(var(--vvh, 100dvh) - 24px - var(--safe-t) - var(--safe-b));',
    '  border-radius:22px;z-index:130;',
    '  background:linear-gradient(180deg,rgba(58,76,115,.9),rgba(30,41,66,.84));}',
    'body.sky-profile-loading #modal-root{z-index:140;}',
    'body.sky-profile-loading #toast-root{z-index:150;}',
    '@media (max-width:520px){',
    '  body.sky-profile-loading .sky-profile{left:0;right:0;bottom:0;top:auto;transform:none;',
    '    width:100%;max-height:min(calc(86vh - var(--safe-b)), calc(var(--vvh, 100dvh) - 70px - var(--safe-b)));border-radius:24px 24px 0 0;}',
    '}',
    /* Безопасные зоны по бокам (вырез/скругления в горизонтали). */
    '.prof-head{padding-left:calc(12px + env(safe-area-inset-left,0px));padding-right:calc(12px + env(safe-area-inset-right,0px));}',
    '.prof-body{padding-left:calc(12px + env(safe-area-inset-left,0px));padding-right:calc(12px + env(safe-area-inset-right,0px));}',
    /* Смартфон в горизонтали: профиль занимает почти весь экран, крестик всегда виден. */
    '@media (orientation: landscape) and (max-height: 560px) and (max-width: 1024px){',
    '  .sky-profile{top:calc(8px + var(--safe-t));border-radius:18px 18px 0 0;}',
    '}'
  ].join('\n'));

  function model() {
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return null;
    const xi = (S.xpInfo && S.xpInfo()) || { level: 1, pct: 0, into: 0, need: 100, max: false, xp: 0 };
    const st = g.stats || {};
    const cosSelected = (Sky.Cosmetics && typeof Sky.Cosmetics.selected === 'function')
      ? (function () { try { return Sky.Cosmetics.selected(g); } catch (e) { return { title: null, badge: null, frame: null }; } })()
      : { title: (g.cosmetics && g.cosmetics.title) || null, badge: null, frame: null };
    const clanSummary = (Sky.Clan && typeof Sky.Clan.summary === 'function') ? Sky.Clan.summary() : null;
    return {
      name: g.name || 'Игрок',
      avatar: g.avatar || '',
      cosmetics: cosSelected,
      clan: clanSummary,
      canName: S.canChangeName ? S.canChangeName() : true,
      nameSet: !!g.nameSet,
      nameEdits: g.nameEdits | 0,
      level: xi.level,
      xp: xi,
      citadel: S.thLevel ? S.thLevel() : 1,
      citadelName: thName(),
      trophies: g.trophies || 0,
      league: leagueInfo(g.trophies || 0),
      shield: shieldLeft(),
      pwa: pwaButtons(),
      stats: {
        attacks: st.attacks || 0,
        wins: st.wins || 0,
        stars: st.stars || 0,
        loot: (st.lootGold || 0) + (st.lootElixir || 0)
      }
    };
  }

  function statHTML(ic, label, value) {
    return '<div class="prof-stat">' + icon(ic) +
      '<div class="prof-stat-txt"><span>' + label + '</span><b>' + value + '</b></div></div>';
  }

  function cosmeticLabelOf(kind) {
    if (kind === 'badge') return 'Метка';
    if (kind === 'frame') return 'Рамка';
    return 'Титул';
  }

  function cosmeticSourceLabel(source) {
    if (source === 'season') return 'сезон';
    if (source === 'event') return 'событие';
    if (source === 'rating') return 'рейтинг';
    if (source === 'retention') return 'удержание';
    return '';
  }

  function cosmeticTitleWithSource(it) {
    if (!it) return '';
    const src = cosmeticSourceLabel(it.source);
    return String(it.title || '') + (src ? ' · ' + src : '');
  }

  function cosmeticsBlockHTML(g, selected) {
    const Cos = Sky.Cosmetics;
    if (!Cos || typeof Cos.unlockedByKind !== 'function') return '';
    const kinds = ['title', 'badge', 'frame'];
    const unlockedAny = kinds.some(function (k) {
      try { return Cos.unlockedByKind(g, k).length > 0; } catch (e) { return false; }
    });
    const rows = kinds.map(function (kind) {
      let list = [];
      try { list = Cos.unlockedByKind(g, kind) || []; } catch (e) { list = []; }
      const cur = (selected && selected[kind]) || '';
      const opts = ['<option value="">' + (list.length ? 'Нет' : 'Пока нет') + '</option>'].concat(
        list.map(function (it) {
          return '<option value="' + esc(it.id) + '"' + (cur === it.id ? ' selected' : '') + '>' +
            esc(cosmeticTitleWithSource(it)) + '</option>';
        })
      ).join('');
      return '<div class="prof-cos-row"><label for="prof-cos-' + kind + '">' +
        cosmeticLabelOf(kind) + '</label>' +
        '<select id="prof-cos-' + kind + '" data-cosmetic="' + kind + '"' +
        (list.length ? '' : ' disabled aria-disabled="true"') + '>' + opts + '</select></div>';
    }).join('');
    const chips = kinds.map(function (kind) {
      const id = selected && selected[kind];
      if (!id) return '';
      const it = Cos.item ? Cos.item(id) : null;
      if (!it) return '';
      return '<span class="prof-cos-chip">' + icon('medal') + '<span>' + esc(cosmeticLabelOf(kind)) +
        ': ' + esc(cosmeticTitleWithSource(it)) + '</span></span>';
    }).filter(Boolean).join('');
    const ev = Sky.Events && typeof Sky.Events.state === 'function'
      ? (function () { try { return Sky.Events.state(); } catch (e) { return null; } })() : null;
    const evBtn = ev && ev.enabled && (ev.phase === 'active' || ev.phase === 'catchup' || ev.phase === 'upcoming')
      ? '<button type="button" class="prof-cos-open" data-act="event">' + icon('gift') +
        '<span>Зимний караван · открыть событие</span></button>'
      : '';
    return '<div class="prof-cosmetics" data-prof-cosmetics>' +
      '<div class="prof-cosmetics-title">' + icon('medal') + '<span>Оформление профиля</span></div>' +
      (chips ? '<div class="prof-cos-active">' + chips + '</div>' : '') +
      rows +
      (!unlockedAny ? '<div class="prof-cos-note">Косметика открывается в сезоне и событии «Зимний караван». Она не даёт преимуществ в бою.</div>' : '') +
      evBtn +
      '</div>';
  }

  const AVATAR_PRESETS = [
    'strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets',
    'knight', 'arbalest', 'charoplet', 'sky_serpent', 'skripun',
    'velikan', 'vihrevaya', 'zaklinatelnitsa', 'young_serpent'
  ];

  function avatarSrc(a) {
    a = String(a || '');
    if (a.indexOf('unit:') === 0) {
      let id = a.slice(5);
      if (id === 'king') id = 'strazh';
      else if (id === 'queen') id = 'ohotnica';
      else if (id === 'prince') id = 'klinok';
      if (!Sky.Data || !Sky.Data.units || !Sky.Data.units[id]) return '';
      const def = Sky.Data.units[id];
      if (def.kind === 'troop') {
        if (Sky.Assets && typeof Sky.Assets.unitPortraitPath === 'function') {
          const p = Sky.Assets.unitPortraitPath(id, 'portrait');
          if (p) return p;
        }
        return 'assets3d/troop_portraits/' + id + '/portrait.webp';
      }
      return 'assets3d/units/' + id + '/t01/idle/ang000_0.webp';
    }
    if (/^data:image\/(png|jpeg|webp);base64,/.test(a)) return a;
    return '';
  }

  function openNameEditor(prefill) {
    if (!UI.modal) return;
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return;
    const initial = !g.nameSet;
    const value = prefill == null ? (g.name || '') : prefill;
    const bodyHTML = [
      '<div class="name-edit">',
      '  <input type="text" class="name-input" maxlength="16" autocomplete="off" spellcheck="false"',
      '    data-name-input value="' + esc(value) + '" aria-label="Имя игрока">',
      '  <div class="name-hint">' + (initial
        ? 'Задай имя — потом его можно будет изменить ровно один раз.'
        : 'Имя можно изменить один раз. Запрещённые слова и уже занятые имена не принимаются.') + '</div>',
      '</div>'
    ].join('');
    const panel = UI.modal({
      title: initial ? 'Как тебя зовут?' : 'Изменить имя',
      icon: '#i-people',
      bodyHTML: bodyHTML,
      actions: [
        { label: 'Отмена', kind: 'dark' },
        {
          label: 'Сохранить', kind: 'green', icon: '#i-check',
          onClick: function () { submitName(panel); }
        }
      ]
    });
    const input = panel.querySelector('[data-name-input]');
    if (!input) return;
    setTimeout(function () { try { input.focus(); input.select(); } catch (e) { /* ignore */ } }, 40);
    input.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      const btns = panel.querySelectorAll('.modal-actions .btn');
      const save = btns[btns.length - 1];
      if (save) save.click();
    });
  }

  function submitName(panel) {
    const input = panel && panel.querySelector('[data-name-input]');
    const raw = input ? input.value : '';
    const S = Sky.State;
    const N = Sky.Names;
    if (N && typeof N.validateName === 'function') {
      const v = N.validateName(raw);
      if (!v.ok) {
        UI.toast(v.error || 'Не получилось', 'bad', '#i-x');
        openNameEditor(raw);
        return;
      }
      if (!N || typeof N.checkAvailable !== 'function') {
        commitName(raw);
        return;
      }
      UI.toast('Проверяем имя…', 'good', '#i-people');
      N.checkAvailable(v.name).then(function (chk) {
        if (!chk || !chk.ok || !chk.available) {
          UI.toast((chk && chk.error) || 'Это имя недоступно', 'bad', '#i-x');
          openNameEditor(raw);
          return;
        }
        commitName(chk.name || v.name);
      }, function () {
        UI.toast('Не удалось проверить имя — попробуйте позже', 'bad', '#i-x');
        openNameEditor(raw);
      });
      return;
    }
    commitName(raw);
  }

  function commitName(raw) {
    const r = Sky.State.setName(raw);
    if (!r.ok) {
      UI.toast(r.error || 'Не получилось', 'bad', '#i-x');
      openNameEditor(raw);
      return;
    }
    sfx('click');
    UI.toast(r.initial ? 'Имя сохранено!' : 'Имя изменено!', 'good', '#i-people');
  }

  /* После обучения один раз предлагаем сменить автоматическое имя
     «ИгрокXXXXXXXXXX» на своё. Флаг namePromptDone сохраняется в сейве. */
  function markNamePromptDone() {
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return;
    if (!g.namePromptDone) {
      g.namePromptDone = true;
      if (typeof S.scheduleSave === 'function') S.scheduleSave();
      if (typeof S.changed === 'function') S.changed();
    }
  }

  function nameOfferReady() {
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return false;
    if (Sky.Scenes && Sky.Scenes.currentName && Sky.Scenes.currentName !== 'village') return false;
    if ((Number(g.tutorial) || 0) < 6) return false;
    if (g.namePromptDone) return false;
    if ((g.nameEdits | 0) >= 1) { markNamePromptDone(); return false; }
    return true;
  }

  function showNameOffer() {
    if (!UI.modal) return false;
    if (!nameOfferReady()) return false;
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return false;
    markNamePromptDone();
    UI.modal({
      title: 'Сменить имя?',
      icon: '#i-people',
      bodyHTML: [
        '<div class="name-edit">',
        '  <div class="name-hint">Сейчас ты <b>' + esc(g.name || 'Игрок') + '</b>. ' +
          'Обучение пройдено — можно один раз выбрать своё имя, его увидят другие игроки.</div>',
        '</div>'
      ].join(''),
      actions: [
        { label: 'Оставить', kind: 'dark' },
        {
          label: 'Сменить имя', kind: 'green', icon: '#i-check',
          onClick: function () { openNameEditor(); }
        }
      ]
    });
    return true;
  }

  function maybeOfferNameChange() {
    if (!UI.modal || !UI.enqueueNotice) return false;
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return false;
    if (Sky.Scenes && Sky.Scenes.currentName && Sky.Scenes.currentName !== 'village') return false;
    if ((Number(g.tutorial) || 0) < 6) return false;
    if (g.namePromptDone) return false;
    if ((g.nameEdits | 0) >= 1) { markNamePromptDone(); return false; }
    /* Показ (и ожидание чужих модалок/профиля/обучения) — через общую
       очередь уведомлений; повторные вызовы дедуплицируются по id. */
    return UI.enqueueNotice({
      id: 'name-offer',
      when: nameOfferReady,
      show: showNameOffer
    });
  }
  UI.maybeOfferNameChange = maybeOfferNameChange;

  // 128×128 cover-обрезка и JPEG 0.82: файл с телефона весит немного.
  function resizePhoto(dataUrl, cb) {
    const img = new Image();
    img.onload = function () {
      const size = 128;
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const ctx = c.getContext('2d');
      if (!ctx || !img.width || !img.height) {
        UI.toast('Не удалось обработать фото', 'bad', '#i-x');
        return;
      }
      ctx.fillStyle = '#0f1729';
      ctx.fillRect(0, 0, size, size);
      const scale = Math.max(size / img.width, size / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      cb(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = function () { UI.toast('Не удалось открыть фото', 'bad', '#i-x'); };
    img.src = dataUrl;
  }

  function openAvatarPicker() {
    if (!UI.modal) return;
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return;
    const cur = g.avatar || '';
    const grid = AVATAR_PRESETS.map(function (id) {
      const u = (Sky.Data && Sky.Data.units && Sky.Data.units[id]) || {};
      const src = avatarSrc('unit:' + id);
      return '<button type="button" class="avatar-cell' + (cur === 'unit:' + id ? ' on' : '') +
        '" data-avatar="' + esc(id) + '">' +
        '<img src="' + esc(src) + '" alt="" loading="lazy">' +
        '<span>' + esc(u.name || id) + '</span></button>';
    }).join('');
    const canUpload = !(Sky.Platform && typeof Sky.Platform.isVkContext === 'function' &&
      Sky.Platform.isVkContext());
    const bodyHTML = [
      '<div class="avatar-grid">' + grid + '</div>',
      '<div class="avatar-actions">',
      canUpload ? '  <button type="button" class="btn btn-green" data-avatar-upload>' + icon('plus') + '<span>Загрузить фото</span></button>' : '',
      '  <button type="button" class="btn btn-dark" data-avatar-remove>' + icon('trash') + '<span>Убрать</span></button>',
      '</div>',
      canUpload ? '<input type="file" class="avatar-file" accept="image/png,image/jpeg,image/webp" data-avatar-file hidden>' : ''
    ].join('');
    const panel = UI.modal({
      title: 'Аватар',
      icon: '#i-people',
      bodyHTML: bodyHTML,
      actions: [{ label: 'Готово', kind: 'primary', icon: '#i-check' }]
    });

    panel.querySelectorAll('[data-avatar]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-avatar');
        const r = S.setAvatar('unit:' + id);
        if (!r.ok) { UI.toast(r.error || 'Не получилось', 'bad', '#i-x'); return; }
        sfx('click');
        UI.closeModal();
        UI.toast('Аватар обновлён', 'good', '#i-people');
      });
    });

    const fileInput = panel.querySelector('[data-avatar-file]');
    const upload = panel.querySelector('[data-avatar-upload]');
    if (upload && fileInput) {
      upload.addEventListener('click', function () { fileInput.click(); });
      fileInput.addEventListener('change', function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
          UI.toast('Нужен файл PNG, JPEG или WebP', 'bad', '#i-x');
          return;
        }
        const reader = new FileReader();
        reader.onload = function () {
          resizePhoto(String(reader.result || ''), function (dataUrl) {
            const r = S.setAvatar(dataUrl);
            if (!r.ok) { UI.toast(r.error || 'Не получилось', 'bad', '#i-x'); return; }
            sfx('click');
            UI.closeModal();
            UI.toast('Фото установлено', 'good', '#i-people');
          });
        };
        reader.onerror = function () { UI.toast('Не удалось прочитать файл', 'bad', '#i-x'); };
        reader.readAsDataURL(file);
      });
    }

    const remove = panel.querySelector('[data-avatar-remove]');
    if (remove) {
      remove.addEventListener('click', function () {
        const r = S.setAvatar('');
        if (!r.ok) { UI.toast(r.error || 'Не получилось', 'bad', '#i-x'); return; }
        sfx('click');
        UI.closeModal();
        UI.toast('Аватар убран', 'good', '#i-people');
      });
    }
  }

  function openDocuments() {
    if (isVkContext()) { openDocumentsModal(); return; }
    // Сайт: полные документы на отдельной странице.
    let w = null;
    try { w = window.open('legal.html#offer', '_blank', 'noopener'); } catch (e) { w = null; }
    if (!w) {
      try { window.location.href = 'legal.html#offer'; } catch (e) { /* ignore */ }
    }
  }

  function openDocumentsModal() {
    if (!UI.modal) return;
    UI.modal({
      title: 'Документы',
      icon: '#i-check',
      bodyHTML: [
        '<div class="prof-doc"><b>Оферта (кратко)</b><p>SkyNew — браузерная игра. ' +
          'Добровольные покупки дают виртуальные алмазы и подписку. Цены и состав ' +
          'покупки показываются до оплаты.</p></div>',
        '<div class="prof-doc"><b>Оплата и возврат</b><p>Покупки идут за голоса ' +
          'ВКонтакте. Если покупка не зачислилась, напишите в поддержку из профиля — ' +
          'разберёмся и вернём по закону и правилам платформы. Алмазы — виртуальная ' +
          'ценность.</p></div>',
        '<div class="prof-doc"><b>Подписка</b><p>«Небесный пропуск» оформляется ' +
          'только на сайте: 249 ₽/мес, автопродление. Отменить можно в магазине ' +
          'или через поддержку до даты списания.</p></div>',
        '<div class="prof-doc"><b>Политика (кратко)</b><p>Храним имя, аватар, ' +
          'playerId и игровой прогресс. Данные не продаём и не используем для ' +
          'рекламы. Карты обрабатывает платёжный сервис. Удалить данные можно ' +
          'в профиле.</p></div>',
        '<div class="prof-doc"><b>Возраст 12+</b><p>Игра для игроков 12+. Если ' +
          'тебе меньше 18 лет, играть и покупать можно только с согласия ' +
          'родителей или законных представителей.</p></div>'
      ].join(''),
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }],
      dismissible: true
    });
  }

  /* Перенос аккаунта: код восстановления (player + token) для сайта.
     В ВК прогресс привязан к аккаунту ВКонтакте, код не нужен. */
  function openRecovery() {
    if (!UI.modal) return;
    const C = Sky.Cloud;
    if (isVkContext()) {
      UI.toast('В ВК прогресс привязан к аккаунту ВКонтакте', 'good', '#i-check');
      return;
    }
    if (!C || C.mode !== 'web' || typeof C.exportRecovery !== 'function') {
      UI.toast(isTelegramContext()
        ? 'В Telegram прогресс привязан к аккаунту Telegram'
        : 'Перенос доступен после входа в облако', 'bad', '#i-cloud');
      return;
    }

    const exp = C.exportRecovery();
    let currentCode = (exp && exp.ok && exp.code) ? exp.code : '';
    const code = currentCode;
    const bodyHTML = [
      '<div class="prof-note">' + icon('shield') +
        '<span>Код восстановления открывает доступ к прогрессу и покупкам. ' +
        'Передавайте его только себе: любой, кто получил код, сможет войти в аккаунт.</span></div>',
      code
        ? '<textarea class="prof-recovery-code" readonly rows="3" spellcheck="false" data-recovery-code>' + esc(code) + '</textarea>'
        : '<div class="prof-note">' + icon('x') + '<span>Код пока недоступен — облако ещё не подключилось. Попробуйте через минуту.</span></div>',
      code
        ? '<div class="avatar-actions"><button type="button" class="btn btn-green" data-recovery-copy>' +
          icon('check') + '<span>Скопировать код</span></button>' +
          '<button type="button" class="btn btn-dark" data-recovery-rotate>' +
          icon('shield') + '<span>Обновить код</span></button></div>' +
          '<div class="prof-recovery-confirm" data-rotate-confirm hidden>' +
          '<div class="prof-note">' + icon('shield') +
          '<span>Старый код сразу перестанет работать. Если вы сохранили его на другом устройстве, ' +
          'там нужно будет войти по новому коду.</span></div>' +
          '<div class="avatar-actions">' +
          '<button type="button" class="btn btn-dark" data-rotate-cancel><span>Отмена</span></button>' +
          '<button type="button" class="btn btn-red" data-rotate-yes>' + icon('shield') +
          '<span>Да, обновить код</span></button></div></div>'
        : '',
      '<div class="prof-note">' + icon('people') +
        '<span>Восстановление на другом устройстве: вставьте код и нажмите «Восстановить». ' +
        'Текущий локальный прогресс на этом устройстве будет заменён облачным ' +
        '(копия сохранится в резерве).</span></div>',
      '<input class="prof-recovery-input" type="text" inputmode="text" autocomplete="off" ' +
        'spellcheck="false" placeholder="SKYNEW1.…" data-recovery-input>',
      '<div class="avatar-actions"><button type="button" class="btn btn-primary" data-recovery-import>' +
        icon('cloud') + '<span>Восстановить</span></button></div>',
      (C.hasImportBackup && C.hasImportBackup())
        ? '<div class="prof-note">' + icon('shield') +
          '<span>Есть резервная копия прогресса, сохранённая перед прошлым переносом.</span></div>' +
          '<div class="avatar-actions"><button type="button" class="btn btn-dark" data-recovery-restore-backup>' +
          icon('clock') + '<span>Вернуть прогресс до переноса</span></button></div>'
        : ''
    ].join('');

    const panel = UI.modal({
      title: 'Перенос аккаунта',
      icon: '#i-shield',
      bodyHTML: bodyHTML,
      actions: [{ label: 'Закрыть', kind: 'dark', icon: '#i-x' }],
      dismissible: true
    });
    if (!panel) return;

    const ta = panel.querySelector('.prof-recovery-code');
    const copyBtn = panel.querySelector('[data-recovery-copy]');
    if (copyBtn && code) {
      copyBtn.addEventListener('click', function () {
        copyCodeToClipboard(currentCode, ta);
      });
    }

    /* Обновление кода восстановления: с подтверждением, старый код
       сразу перестаёт действовать на сервере. */
    const rotateBtn = panel.querySelector('[data-recovery-rotate]');
    const confirmBox = panel.querySelector('[data-rotate-confirm]');
    const rotateCancel = panel.querySelector('[data-rotate-cancel]');
    const rotateYes = panel.querySelector('[data-rotate-yes]');
    let rotating = false;
    if (rotateBtn && confirmBox) {
      rotateBtn.addEventListener('click', function () {
        sfx('click');
        setHidden(confirmBox, false);
        try { rotateBtn.disabled = true; } catch (e) { /* ignore */ }
        if (rotateYes && typeof rotateYes.focus === 'function') {
          try { rotateYes.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        }
      });
    }
    if (rotateCancel) {
      rotateCancel.addEventListener('click', function () {
        sfx('click');
        setHidden(confirmBox, true);
        try { rotateBtn.disabled = false; } catch (e) { /* ignore */ }
      });
    }
    if (rotateYes) {
      rotateYes.addEventListener('click', function () {
        if (rotating) return;
        const CC = Sky.Cloud;
        if (!CC || typeof CC.rotateRecovery !== 'function') {
          UI.toast('Обновление кода недоступно', 'bad', '#i-x');
          return;
        }
        rotating = true;
        try { rotateYes.disabled = true; } catch (e) { /* ignore */ }
        if (rotateCancel) { try { rotateCancel.disabled = true; } catch (e) { /* ignore */ } }
        const unlock = function () {
          rotating = false;
          try { rotateYes.disabled = false; } catch (e) { /* ignore */ }
          if (rotateCancel) { try { rotateCancel.disabled = false; } catch (e) { /* ignore */ } }
        };
        Promise.resolve()
          .then(function () { return CC.rotateRecovery(); })
          .then(function (r) {
            unlock();
            if (!r || !r.ok) {
              const err = r && r.error;
              let text = 'Не удалось обновить код. Попробуйте позже';
              if (err === 'offline' || (r && r.offline)) {
                text = 'Нет связи с сервером. Код не изменён — проверьте интернет и попробуйте снова';
              } else if (err === 'token_mismatch' || err === 'unauthorized') {
                text = 'Этот код уже устарел. Войдите по новому коду на устройстве, где он был обновлён';
              } else if (err === 'web_only') {
                text = 'Обновление кода доступно только на сайте';
              } else if (err === 'not_supported') {
                text = 'Сервер пока не поддерживает обновление кода. Попробуйте позже';
              } else if (err === 'no_credentials') {
                text = 'Код пока недоступен — облако ещё не подключилось';
              } else if (err === 'server') {
                text = 'Сервер недоступен. Код не изменён, попробуйте позже';
              }
              UI.toast(text, 'bad', '#i-x');
              return;
            }
            currentCode = String(r.recovery || r.code || '');
            if (!currentCode && typeof CC.exportRecovery === 'function') {
              const fresh = CC.exportRecovery();
              if (fresh && fresh.ok) currentCode = fresh.code || '';
            }
            if (ta && currentCode) ta.value = currentCode;
            setHidden(confirmBox, true);
            if (rotateBtn) { try { rotateBtn.disabled = false; } catch (e) { /* ignore */ } }
            fillRecoverySlot(true);
            UI.toast('Код обновлён. Старый код больше не действует', 'good', '#i-check');
          }, function () {
            unlock();
            UI.toast('Нет связи с сервером. Код не изменён — проверьте интернет и попробуйте снова', 'bad', '#i-x');
          });
      });
    }

    const importBtn = panel.querySelector('[data-recovery-import]');
    const input = panel.querySelector('[data-recovery-input]');
    if (importBtn && input) {
      let busy = false;
      importBtn.addEventListener('click', function () {
        if (busy) return;
        const value = String(input.value || '').trim();
        if (!value) { UI.toast('Вставьте код восстановления', 'bad', '#i-x'); return; }
        busy = true;
        try { importBtn.disabled = true; } catch (e) { /* ignore */ }
        const fail = function (r) {
          const err = r && r.error;
          let text = 'Не удалось восстановить аккаунт';
          if (err === 'bad_format' || err === 'bad_code') {
            text = 'Код не подошёл — проверьте, что скопировали его целиком';
          } else if (err === 'unauthorized') {
            text = 'Код не подошёл — аккаунт не найден или токен неверный';
          } else if (err === 'offline') {
            text = 'Нет связи с сервером. Проверьте интернет и попробуйте снова';
          } else if (err === 'server') {
            text = 'Сервер недоступен. Попробуйте чуть позже';
          }
          UI.toast(text, 'bad', '#i-x');
        };
        Promise.resolve()
          .then(function () { return C.importRecovery(value); })
          .then(function (r) {
            busy = false;
            try { importBtn.disabled = false; } catch (e) { /* ignore */ }
            if (!r || !r.ok) { fail(r); return; }
            try { UI.closeModal(); } catch (e) { /* ignore */ }
            UI.toast('Аккаунт восстановлен, загружаем прогресс…', 'good', '#i-check');
          }, function () {
            busy = false;
            try { importBtn.disabled = false; } catch (e) { /* ignore */ }
            fail({ error: 'offline' });
          });
      });
    }

    const restoreBtn = panel.querySelector('[data-recovery-restore-backup]');
    if (restoreBtn && C.restoreImportBackup) {
      restoreBtn.addEventListener('click', function () {
        const r = C.restoreImportBackup();
        if (!r || !r.ok) {
          UI.toast('Резервная копия не найдена', 'bad', '#i-x');
          return;
        }
        try { UI.closeModal(); } catch (e) { /* ignore */ }
        UI.toast('Возвращаем прогресс до переноса…', 'good', '#i-check');
      });
    }
  }

  let recoveryPromptShown = false;
  function maybeShowRecoveryPrompt() {
    if (recoveryPromptShown || !el) return;
    if (!shouldShowRecoveryReminder()) return;
    if (!UI.modal) return;
    if (typeof UI._noticeQueueState === 'function') {
      try {
        const qs = UI._noticeQueueState();
        if (qs && qs.active) return;
      } catch (e) { /* ignore */ }
    }
    const C = Sky.Cloud;
    const exp = (C && typeof C.exportRecovery === 'function') ? C.exportRecovery() : null;
    if (!exp || !exp.ok || !exp.code) return;
    let modalOpen = false;
    try {
      modalOpen = !!(document.querySelector && document.querySelector('#modal-root .modal-bg'));
    } catch (e) { modalOpen = false; }
    if (modalOpen) return;
    recoveryPromptShown = true;
    const code = exp.code;
    const bodyHTML = [
      '<div class="prof-recovery-warn">',
      '  <div class="prof-recovery-warn-head">' + icon('shield') +
        '<b>Сохраните код восстановления</b></div>',
      '  <p>Без него при очистке кэша браузера или на другом устройстве прогресс не восстановить.</p>',
      '</div>',
      '<textarea class="prof-recovery-code" readonly rows="3" spellcheck="false" data-prompt-code>' +
        esc(code) + '</textarea>',
      '<div class="avatar-actions"><button type="button" class="btn btn-green" data-prompt-copy>' +
        icon('check') + '<span>Скопировать код</span></button></div>',
      '<div class="prof-note">' + icon('shield') +
        '<span>Передавайте код только себе: любой, кто его получил, сможет войти в аккаунт. ' +
        'В любой момент можно открыть новый код в профиле.</span></div>'
    ].join('');
    const panel = UI.modal({
      title: 'Сохраните код восстановления',
      icon: '#i-shield',
      bodyHTML: bodyHTML,
      dismissible: true,
      actions: [
        { label: 'Позже', kind: 'dark', icon: '#i-x' },
        {
          label: 'Я сохранил код', kind: 'green', icon: '#i-check',
          onClick: function () {
            try { if (C && C.ackRecovery) C.ackRecovery(); } catch (e) { /* ignore */ }
            fillRecoverySlot(true);
            UI.toast('Код сохранён — напоминание скрыто', 'good', '#i-check');
          }
        }
      ]
    });
    if (!panel) return;
    const copy = panel.querySelector('[data-prompt-copy]');
    if (copy) {
      copy.addEventListener('click', function () {
        copyCodeToClipboard(code, panel.querySelector('.prof-recovery-code'));
      });
    }
  }

  UI.openDocuments = openDocuments;

  function render() {
    if (!el) return;
    const m = model();
    if (!m) { closeProfile(true); return; }
    let activeAct = null;
    try {
      const ae = document.activeElement;
      if (ae && el.contains && el.contains(ae) && ae.getAttribute) {
        activeAct = ae.getAttribute('data-act');
      }
    } catch (e) { activeAct = null; }
    const xi = m.xp;
    const xpLine = xi.max
      ? 'Максимальный уровень'
      : 'До ур. ' + (m.level + 1) + ': ' + fmt(Math.max(0, xi.need - xi.into)) + ' опыта';
    const avSrc = avatarSrc(m.avatar);
    const cosTitle = m.cosmetics && m.cosmetics.title && Sky.Cosmetics && Sky.Cosmetics.item
      ? Sky.Cosmetics.item(m.cosmetics.title) : null;
    const cosBadge = m.cosmetics && m.cosmetics.badge && Sky.Cosmetics && Sky.Cosmetics.item
      ? Sky.Cosmetics.item(m.cosmetics.badge) : null;
    const cosFrameId = (m.cosmetics && m.cosmetics.frame && Sky.Cosmetics && Sky.Cosmetics.isAllowed &&
      Sky.Cosmetics.isAllowed(m.cosmetics.frame, 'frame')) ? m.cosmetics.frame : '';
    const pwa = m.pwa || { install: null, fullscreen: null };
    const installBtn = pwa.install
      ? '    <button type="button" class="btn btn-green prof-action" data-act="install" aria-label="' +
        esc(pwa.install.label) + '">' + icon(pwa.install.icon) +
        '<span>' + esc(pwa.install.label) + '</span></button>'
      : '';
    const fullscreenBtn = pwa.fullscreen
      ? '    <button type="button" class="btn btn-dark prof-action" data-act="fullscreen" aria-label="' +
        esc(pwa.fullscreen.label) + '">' + icon(pwa.fullscreen.icon) +
        '<span>' + esc(pwa.fullscreen.label) + '</span></button>'
      : '';

    el.innerHTML = [
      '<div class="prof-head">',
      '  <div class="prof-title" id="sky-prof-title">Профиль</div>',
      '  <button type="button" class="sky-close" data-close aria-label="Закрыть">' + icon('x') + '</button>',
      '</div>',
      '<div class="prof-body">',
      '  <div class="prof-hero">',
      '    <div class="prof-avatar prof-avatar-frame" data-frame="' + esc(cosFrameId) +
        '" role="button" tabindex="0" data-act="avatar" aria-label="Сменить аватар">' +
        (avSrc ? '<img src="' + esc(avSrc) + '" alt="Аватар">' : icon('people')) +
        '<span class="prof-avatar-badge">' + pencilSVG('') + '</span>' +
        '<span class="prof-lvl">Ур. ' + m.level + '</span></div>',
      '    <div class="prof-id">',
      '      <div class="prof-name-row"><span class="prof-name">' + esc(m.name) + '</span>' +
        '<button type="button" class="prof-name-btn' + (m.canName ? '' : ' is-disabled') +
        '" data-act="name" aria-label="Изменить имя"' + (m.canName ? '' : ' aria-disabled="true"') +
        '>' + pencilSVG('') + '</button></div>',
      ((cosTitle || cosBadge) ? '      <div class="prof-cos-active">' +
        (cosTitle ? '<span class="prof-cos-chip">' + icon('star') + '<span>Титул: ' + esc(cosmeticTitleWithSource(cosTitle)) + '</span></span>' : '') +
        (cosBadge ? '<span class="prof-cos-chip">' + icon('medal') + '<span>Метка: ' + esc(cosmeticTitleWithSource(cosBadge)) + '</span></span>' : '') +
        '</div>' : ''),
      '      <div class="prof-xp-line"><b>' + fmt(xi.xp || 0) + ' опыта</b><span>' + xpLine + '</span></div>',
      '      <span class="prof-xp-bar"><i style="width:' + (xi.pct || 0) + '%"></i></span>',
      '    </div>',
      '  </div>',
      leagueBlock(m.trophies),
      shieldBlock(m.shield),
      cloudBlockHTML(),
      recoverySlotHTML(),
      '  <div class="prof-chips">',
      '    <div class="prof-chip">' + icon('home') + '<span>' + esc(m.citadelName) + '</span><b>' + m.citadel + '</b></div>',
      '    <div class="prof-chip">' + icon('star') + '<span>Кубки</span><b>' + fmt(m.trophies) + '</b></div>',
      '  </div>',
      '  <div class="prof-stats">',
      statHTML('swords', 'Бои', fmt(m.stats.attacks)),
      statHTML('shield', 'Победы', fmt(m.stats.wins)),
      statHTML('star', 'Звёзды', fmt(m.stats.stars)),
      statHTML('gold', 'Лут', fmt(m.stats.loot)),
      '  </div>',
      cosmeticsBlockHTML(Sky.State && Sky.State.game, m.cosmetics),
      (function () {
        const cs = m.clan;
        let label = 'Клан: найти или создать';
        let hasBadge = false;
        if (cs && cs.invites > 0 && !cs.inClan) {
          label = 'Клан: приглашения (' + cs.invites + ')';
          hasBadge = true;
        }
        if (cs && cs.inClan) {
          label = '[' + cs.tag + '] ' + cs.name + ' · ' + (Sky.Clan.roleLabel ? Sky.Clan.roleLabel(cs.role) : cs.role);
          hasBadge = !!(cs.applications > 0 || cs.invites > 0 || cs.warMatched || cs.warWaiting ||
            (cs.lastWar && !cs.lastWarSeen));
        }
        return '  <button type="button" class="btn btn-dark prof-clan-btn" data-act="clan">' +
          icon('shield') + '<span class="prof-clan-txt">' + esc(label) + '</span>' +
          (hasBadge ? '<i class="prof-clan-badge" aria-hidden="true"></i>' : '') + '</button>';
      })(),
      '  <button type="button" class="btn btn-primary prof-progress-btn" data-act="progress">' + icon('compass') + '<span>Прогресс</span></button>',
      '  <div class="prof-sec">' + icon('gear') + '<span>Настройки и помощь</span></div>',
      '  <div class="prof-actions">',
      '    <button type="button" class="btn btn-dark prof-action" data-act="settings">' + icon('gear') + '<span>Настройки</span></button>',
      '    <button type="button" class="btn btn-dark prof-action" data-act="how">' + icon('check') + '<span>Как играть</span></button>',
      '    <button type="button" class="btn btn-dark prof-action" data-act="support">' + icon('people') + '<span>Поддержка</span></button>',
      isLinkedPlatform() ? '' : '    <button type="button" class="btn btn-dark prof-action" data-act="docs">' + icon('shield') + '<span>Документы</span></button>',
      isLinkedPlatform() ? '' : '    <button type="button" class="btn btn-dark prof-action" data-act="recovery">' + icon('shield') + '<span>Перенос аккаунта</span></button>',
      (isVkContext() && vkNotificationsAvailable())
        ? '    <button type="button" class="btn btn-dark prof-action" data-act="vk-notify">' + icon('people') + '<span>Уведомления ВК</span></button>'
        : '',
      installBtn,
      fullscreenBtn,
      '  </div>',
      versionLabel() ? '  <div class="prof-version">' + esc(versionLabel()) + '</div>' : '',
      '  <div class="prof-danger">',
      '    <button type="button" class="prof-delete-link" data-act="delete">' +
        icon('trash') + '<span>Удалить данные</span></button>',
      '  </div>',
      '</div>'
    ].join('');

    const closeBtn = el.querySelector('[data-close]');
    if (closeBtn) closeBtn.addEventListener('click', function () { closeProfile(); });
    startShieldTimer();
    bindRecoverySlot(el.querySelector('[data-recovery-slot]'));

    /* Выбор косметики: только открытые предметы (allowlist в Sky.Cosmetics). */
    el.querySelectorAll('select[data-cosmetic]').forEach(function (sel) {
      sel.addEventListener('change', function (ev) {
        ev.stopPropagation();
        const kind = sel.getAttribute('data-cosmetic');
        const g = Sky.State && Sky.State.game;
        const Cos = Sky.Cosmetics;
        if (!g || !Cos || typeof Cos.select !== 'function') return;
        const val = sel.value || '';
        const r = Cos.select(g, kind, val || null);
        if (!r || !r.ok) {
          const err = r && r.error;
          UI.toast(err === 'locked' ? 'Этот предмет ещё не открыт'
            : (err === 'unknown' || err === 'bad_kind' ? 'Такого предмета нет' : 'Не удалось выбрать предмет'),
            'bad', '#i-lock');
          render();
          return;
        }
        sfx('click');
        try {
          if (Sky.Track && typeof Sky.Track.event === 'function') {
            Sky.Track.event('cosmetic_select', {
              kind: kind,
              id: val ? String(val).slice(0, 40) : '',
              active: val ? 1 : 0
            });
          }
        } catch (e) { /* ignore */ }
        UI.toast(val ? (cosmeticLabelOf(kind) + ' выбран') : (cosmeticLabelOf(kind) + ' снят'), 'good', '#i-star');
        try { if (Sky.State && typeof Sky.State.changed === 'function') Sky.State.changed(); } catch (e) { /* ignore */ }
        render();
      });
    });

    const av = el.querySelector('[data-act="avatar"]');
    if (av) {
      av.addEventListener('keydown', function (ev) {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        ev.preventDefault();
        sfx('click');
        openAvatarPicker();
      });
    }

    el.querySelectorAll('[data-act]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const act = btn.getAttribute('data-act');
        if (act === 'event') {
          sfx('click');
          if (typeof UI.openEvent === 'function') {
            try { closeProfile(true); UI.openEvent('doors', { from: 'profile' }); return; } catch (e) { /* fallback ниже */ }
          }
          UI.toast('Событие загружается…', 'bad', '#i-gift');
          return;
        }
        if (act === 'clan') {
          sfx('click');
          if (typeof closeProfile === 'function') closeProfile(true);
          if (typeof UI.openClan === 'function') {
            try { UI.openClan('home', { from: 'profile' }); return; } catch (e) { /* fallback ниже */ }
          }
          UI.toast('Кланы загружаются…', 'bad', '#i-shield');
          return;
        }
        if (act === 'progress') {
          sfx('click');
          if (typeof UI.openProgress === 'function') {
            try { UI.openProgress('now'); return; } catch (e) { /* fallback ниже */ }
          }
          if (Sky.Quests && typeof Sky.Quests.open === 'function') {
            try { Sky.Quests.open('quests'); return; } catch (e) { /* fallback ниже */ }
          }
          UI.toast('Прогресс загружается…', 'bad', '#i-compass');
          return;
        }
        if (act === 'settings') {
          sfx('click');
          if (UI.openSettings) UI.openSettings();
          else UI.toast('Настройки загружаются…', 'bad', '#i-gear');
          return;
        }
        if (act === 'how') {
          sfx('click');
          if (UI.openHowTo) UI.openHowTo();
          else UI.toast('Подсказки загружаются…', 'bad', '#i-star');
          return;
        }
        if (act === 'support') {
          sfx('click');
          const url = (Sky.Config && Sky.Config.SUPPORT_URL) || 'mailto:support@skynew.space';
          try {
            if (/^https?:/i.test(url)) window.open(url, '_blank', 'noopener');
            else window.location.href = url;
          } catch (e) { UI.toast('Поддержка: ' + url, 'bad', '#i-people'); }
          return;
        }
        if (act === 'docs') {
          sfx('click');
          openDocuments();
          return;
        }
        if (act === 'recovery') {
          sfx('click');
          openRecovery();
          return;
        }
        if (act === 'vk-notify') {
          sfx('click');
          allowVkNotifications();
          return;
        }
        if (act === 'install') {
          sfx('click');
          const P = Sky.PWA;
          if (!P) return;
          if (typeof P.canInstall === 'function' && P.canInstall()) {
            Promise.resolve(P.promptInstall()).then(function (r) {
              if (r && r.ok) {
                UI.toast('SkyNew устанавливается на устройство', 'good', '#i-check');
              } else if (r && r.reason === 'cancelled') {
                UI.toast('Установка отменена', 'bad', '#i-x');
              } else {
                UI.toast('Установка недоступна в этом браузере', 'bad', '#i-x');
              }
            }, function () {
              UI.toast('Не удалось установить игру', 'bad', '#i-x');
            });
          } else {
            openInstallHelp();
          }
          return;
        }
        if (act === 'fullscreen') {
          sfx('click');
          const P = Sky.PWA;
          if (P && typeof P.toggleFullscreen === 'function') {
            Promise.resolve(P.toggleFullscreen()).then(function (on) {
              if (on) closeProfile(true);
            }, function () { /* не критично */ });
          }
          return;
        }
        if (act === 'delete') {
          sfx('click');
          UI.modal({
            title: 'Удалить мои данные?',
            icon: '#i-trash',
            bodyHTML: '<div class="prof-note">' + icon('trash') +
              '<span>Будут удалены облачный сейв, покупки и настройки на сервере. Локальный прогресс тоже очистится. Отменить это нельзя.</span></div>',
            actions: [
              { label: 'Отмена', kind: 'dark', icon: '#i-x' },
              {
                label: 'Удалить', kind: 'red', icon: '#i-trash',
                onClick: function () {
                  const done = function () {
                    let clear = Promise.resolve();
                    try {
                      if (Sky.SaveStore && typeof Sky.SaveStore.removeFallback === 'function') {
                        clear = Promise.resolve(Sky.SaveStore.removeFallback(
                          (Sky.Config && Sky.Config.SAVE_KEY) || 'skyname_save_v1'
                        )).catch(function () {});
                      }
                    } catch (e) { /* ignore */ }
                    clear.then(function () {
                      try { localStorage.clear(); } catch (e) { /* ignore */ }
                      window.location.reload();
                    });
                  };
                  if (Sky.Cloud && typeof Sky.Cloud.deleteAll === 'function') {
                    Promise.resolve(Sky.Cloud.deleteAll()).then(function (r) {
                      if (r && r.ok) done();
                      else UI.toast('Не удалось удалить данные. Попробуйте позже.', 'bad', '#i-x');
                    }).catch(function () {
                      UI.toast('Не удалось удалить данные. Попробуйте позже.', 'bad', '#i-x');
                    });
                  } else {
                    done();
                  }
                }
              }
            ],
            dismissible: true
          });
          return;
        }
        if (act === 'avatar') {
          sfx('click');
          openAvatarPicker();
          return;
        }
        if (act === 'name') {
          const cur = model();
          if (!cur || !cur.canName) {
            UI.toast('Имя можно изменить только один раз', 'bad', '#i-x');
            return;
          }
          sfx('click');
          openNameEditor();
        }
      });
    });
    if (activeAct) {
      try {
        const restore = el.querySelector('[data-act="' + activeAct + '"]');
        if (restore && typeof restore.focus === 'function') restore.focus({ preventScroll: true });
      } catch (e) { /* ignore */ }
    }
  }

  let el = null;
  let shieldTimer = null;
  let hadDock = false;
  let dockWasHidden = false;
  let fromLoaderMode = false;
  let openerEl = null;
  let inertSaved = [];
  let fsExitBtn = null;

  /* Полноэкранный режим: после входа профиль закрывается, поэтому нужна
     заметная плавающая кнопка выхода, не привязанная к открытому профилю. */
  function syncFullscreenExit(on) {
    try {
      if (!on || isVkContext()) {
        if (fsExitBtn && fsExitBtn.parentNode) fsExitBtn.parentNode.removeChild(fsExitBtn);
        fsExitBtn = null;
        return;
      }
      if (!fsExitBtn) {
        fsExitBtn = document.createElement('button');
        fsExitBtn.type = 'button';
        fsExitBtn.id = 'fs-exit';
        fsExitBtn.className = 'fs-exit btn btn-sm btn-dark';
        fsExitBtn.setAttribute('aria-label', 'Выйти из полного экрана');
        fsExitBtn.title = 'Выйти из полного экрана';
        fsExitBtn.innerHTML = icon('x') + '<span>Выйти</span>';
        fsExitBtn.addEventListener('click', function (ev) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const P = Sky.PWA;
          if (P && typeof P.toggleFullscreen === 'function') {
            Promise.resolve(P.toggleFullscreen()).then(function (state) {
              syncFullscreenExit(!!state);
            }, function () { /* не критично */ });
          }
        });
        const host = document.getElementById('app') || document.body;
        if (host && host.appendChild) host.appendChild(fsExitBtn);
      }
      fsExitBtn.hidden = false;
    } catch (e) { /* ignore */ }
  }
  UI._syncFullscreenExit = syncFullscreenExit;

  const INERT_SKIP_IDS = { 'modal-root': 1, 'toast-root': 1 };

  function profileFocusables() {
    if (!el || typeof el.querySelectorAll !== 'function') return [];
    let nodes;
    try {
      nodes = el.querySelectorAll('a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])');
    } catch (e) { return []; }
    const out = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n || n.hidden) continue;
      if (n.getAttribute && n.getAttribute('aria-hidden') === 'true') continue;
      if (typeof n.getClientRects === 'function' && n.getClientRects().length === 0 &&
          n.offsetParent === null) continue;
      out.push(n);
    }
    return out;
  }

  function setProfileBackgroundInert(on) {
    if (on) {
      inertSaved = [];
      let node = el;
      while (node && node !== document.body && node.parentNode) {
        const parent = node.parentNode;
        const kids = parent.children || [];
        for (let i = 0; i < kids.length; i++) {
          const sib = kids[i];
          if (!sib || sib === node) continue;
          if (sib.id && INERT_SKIP_IDS[sib.id]) continue;
          const tag = sib.tagName;
          if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' ||
              tag === 'TEMPLATE' || tag === 'NOSCRIPT') continue;
          let wasInert = false;
          let oldAria = null;
          try { wasInert = !!(sib.hasAttribute && sib.hasAttribute('inert')); } catch (e) { wasInert = false; }
          try { oldAria = sib.getAttribute ? sib.getAttribute('aria-hidden') : null; } catch (e) { oldAria = null; }
          inertSaved.push({ el: sib, inert: wasInert, aria: oldAria });
          try { sib.setAttribute('aria-hidden', 'true'); } catch (e) { /* ignore */ }
          try { sib.setAttribute('inert', ''); } catch (e) { /* ignore */ }
          try { if ('inert' in sib) sib.inert = true; } catch (e) { /* ignore */ }
        }
        node = parent;
      }
    } else {
      for (let i = 0; i < inertSaved.length; i++) {
        const rec = inertSaved[i];
        if (!rec || !rec.el) continue;
        if (rec.aria == null) {
          try { rec.el.removeAttribute('aria-hidden'); } catch (e) { /* ignore */ }
        } else {
          try { rec.el.setAttribute('aria-hidden', rec.aria); } catch (e) { /* ignore */ }
        }
        if (!rec.inert) {
          try { rec.el.removeAttribute('inert'); } catch (e) { /* ignore */ }
          try { if ('inert' in rec.el) rec.el.inert = false; } catch (e) { /* ignore */ }
        }
      }
      inertSaved = [];
    }
  }

  function startShieldTimer() {
    if (shieldTimer) { clearInterval(shieldTimer); shieldTimer = null; }
    if (!el || !el.querySelector('[data-shield-left]')) return;
    shieldTimer = setInterval(function () {
      if (!el || !el.parentNode) {
        clearInterval(shieldTimer);
        shieldTimer = null;
        return;
      }
      const node = el.querySelector('[data-shield-left]');
      if (!node) {
        clearInterval(shieldTimer);
        shieldTimer = null;
        return;
      }
      const left = shieldLeft();
      if (left <= 0) {
        node.textContent = 'истёк';
        clearInterval(shieldTimer);
        shieldTimer = null;
        return;
      }
      node.textContent = shieldText(left);
    }, 1000);
  }

  function sceneUI() {
    return document.getElementById('scene-ui') || document.getElementById('ui') || document.body;
  }

  function openProfile(opts) {
    const fromLoader = !!(opts && opts.fromLoader);
    const S = Sky.State;
    if (!S || !S.game) {
      if (UI.toast) UI.toast('Профиль загружается…', 'bad', '#i-people');
      return;
    }
    try {
      if (Sky.Clan && typeof Sky.Clan.refreshIfStale === 'function') Sky.Clan.refreshIfStale(30000);
    } catch (e) { /* кланы необязательны */ }
    if (el && el.parentNode) {
      render();
      return;
    }
    if (UI.closeShop) UI.closeShop(true);
    if (UI.closeSheet) UI.closeSheet(true);
    if (UI.closeArmy) UI.closeArmy();
    if (typeof UI.syncHudBottom === 'function') {
      try { UI.syncHudBottom(); } catch (e) { /* ignore */ }
    }

    fromLoaderMode = fromLoader;
    openerEl = document.activeElement || null;
    if (fromLoader) {
      // Лоадер ещё видим: док/сцена не трогаем, профиль вешаем на #app,
      // чтобы он не оказался внутри скрытого #ui.
      hadDock = false;
      dockWasHidden = true;
    } else {
      hadDock = !!document.getElementById('dock');
      dockWasHidden = hadDock ? document.getElementById('dock').classList.contains('hidden') : true;
      if (UI.setDockVisible) UI.setDockVisible(false);
    }

    el = document.createElement('div');
    el.className = 'sky-profile panel' + (fromLoader ? ' sky-profile--loader' : '');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'sky-prof-title');
    el.setAttribute('tabindex', '-1');
    const host = fromLoader
      ? (document.getElementById('app') || document.body)
      : sceneUI();
    host.appendChild(el);
    document.body.classList.add('sky-profile-open');
    if (fromLoader) document.body.classList.add('sky-profile-loading');
    render();
    setProfileBackgroundInert(true);
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) { /* ignore */ } }
    sfx('open');
    setTimeout(function () {
      if (!el) return;
      try { maybeShowRecoveryPrompt(); } catch (e) { /* ignore */ }
    }, 700);
  }

  function closeProfile(silent) {
    if (!el) return;
    const wasFromLoader = fromLoaderMode;
    if (shieldTimer) { clearInterval(shieldTimer); shieldTimer = null; }
    setProfileBackgroundInert(false);
    if (el.parentNode) el.parentNode.removeChild(el);
    el = null;
    fromLoaderMode = false;
    document.body.classList.remove('sky-profile-open');
    document.body.classList.remove('sky-profile-loading');
    const sc = Sky.Scenes && Sky.Scenes.currentName;
    if (!wasFromLoader && hadDock && UI.setDockVisible && (!sc || sc === 'village')) {
      UI.setDockVisible(!dockWasHidden);
    }
    hadDock = false;
    const target = openerEl;
    openerEl = null;
    if (target && typeof target.focus === 'function') {
      let connected = false;
      try { connected = document.body && document.body.contains ? document.body.contains(target) : true; } catch (e) { connected = false; }
      if (connected) {
        try { target.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      }
    }
    if (!silent) sfx('click');
    /* Профиль закрыт — будим отложенные уведомления, если они ждали. */
    if (typeof UI._scheduleNoticePump === 'function') {
      try { UI._scheduleNoticePump(200); } catch (e) { /* ignore */ }
    } else if (typeof UI._pumpNotices === 'function') {
      try { UI._pumpNotices(); } catch (e) { /* ignore */ }
    }
  }

  UI.openProfile = openProfile;
  UI.closeProfile = closeProfile;
  {
    const prevPlatformBack = UI._onPlatformBack;
    UI._onPlatformBack = function () {
      if (el) { closeProfile(); return true; }
      return typeof prevPlatformBack === 'function' ? prevPlatformBack() : false;
    };
  }
  UI._profileIsOpen = function () { return !!el; };
  UI._profileModel = model;

  if (Sky.Bus && Sky.Bus.on) {
    Sky.Bus.on('game:changed', function () { if (el) render(); });
    Sky.Bus.on('clan:changed', function () { if (el) render(); });
    Sky.Bus.on('scene:changed', function () { closeProfile(true); });
    Sky.Bus.on('game:reset', function () { closeProfile(true); });
    Sky.Bus.on('cloud:status', function (st) { applyCloudStatusUI(st); });
    const refreshLocalSaveStatus = function () {
      if (!el) return;
      const st = (Sky.Cloud && typeof Sky.Cloud.status === 'function')
        ? Sky.Cloud.status() : null;
      applyCloudStatusUI(st);
    };
    Sky.Bus.on('save:status', refreshLocalSaveStatus);
    Sky.Bus.on('save:error', refreshLocalSaveStatus);
    Sky.Bus.on('pwa:fullscreen', function (ev) {
      const fsOn = !!(ev && ev.fullscreen);
      syncFullscreenExit(fsOn);
      if (!el) return;
      const label = fsOn ? 'Выйти из полного экрана' : 'Во весь экран';
      const btn = el.querySelector('[data-act="fullscreen"]');
      if (!btn) return;
      const sp = btn.querySelector('span');
      if (sp) sp.textContent = label;
      if (btn.setAttribute) btn.setAttribute('aria-label', label);
    });
    Sky.Bus.on('pwa:installprompt', function () { if (el) render(); });
    Sky.Bus.on('pwa:install', function () { if (el) render(); });
    Sky.Bus.on('tutorial:step', function (step) {
      if ((Number(step) || 0) >= 6) {
        setTimeout(function () { try { maybeOfferNameChange(); } catch (e) { /* ignore */ } }, 700);
      }
    });
    Sky.Bus.on('scene:changed', function (name) {
      if (name === 'village') {
        setTimeout(function () { try { maybeOfferNameChange(); } catch (e) { /* ignore */ } }, 2200);
      }
    });
  }
  /* Если страница уже в полноэкранном режиме — показываем кнопку выхода. */
  setTimeout(function () {
    try {
      if (Sky.PWA && typeof Sky.PWA.isFullscreen === 'function' && Sky.PWA.isFullscreen()) {
        syncFullscreenExit(true);
      }
    } catch (e) { /* ignore */ }
  }, 0);

  /* Страховка для уже пройденного обучения (например, после перезагрузки):
     ждём закрытия других модалок и показываем предложение один раз.
     Таймер ограничен по времени и очищается, как только предложение
     поставлено в очередь/уже не требуется (не оставляем вечный интервал). */
  if (typeof setInterval === 'function') {
    let nameOfferTimer = null;
    let nameOfferTicks = 0;
    const stopNameOfferTimer = function () {
      if (!nameOfferTimer) return;
      try { clearInterval(nameOfferTimer); } catch (e) { /* ignore */ }
      nameOfferTimer = null;
    };
    nameOfferTimer = setInterval(function () {
      nameOfferTicks += 1;
      const S = Sky.State;
      const g = S && S.game;
      if (g && (g.namePromptDone || (g.nameEdits | 0) >= 1)) {
        stopNameOfferTimer();
        return;
      }
      let queued = false;
      try { queued = !!maybeOfferNameChange(); } catch (e) { queued = false; }
      if (queued || nameOfferTicks >= 80) stopNameOfferTimer();
    }, 1500);
    if (nameOfferTimer && typeof nameOfferTimer.unref === 'function') nameOfferTimer.unref();
  }

  document.addEventListener('keydown', function (ev) {
    if (!el) return;
    // если сверху открыта модалка — клавиши обрабатывает panels.js
    if (document.querySelector('#modal-root .modal-bg')) return;
    if (ev.key === 'Escape' || ev.key === 'Esc') {
      ev.preventDefault();
      closeProfile();
      return;
    }
    if (ev.key !== 'Tab') return;
    const items = profileFocusables();
    if (!items.length) {
      ev.preventDefault();
      try { el.focus(); } catch (e) { /* ignore */ }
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
  });
})();
