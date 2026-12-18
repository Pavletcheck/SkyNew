/* SkyNew — «Пока тебя не было»: короткая сводка офлайн-прогресса.
 * Показывается один раз после возврата в деревню, не блокирует игру. */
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
      ? Sky.State.formatNumber(n || 0) : String(Math.floor(n || 0));
  }
  function dur(ms) {
    const m = Math.max(1, Math.round(ms / 60000));
    if (m < 60) return m + ' мин';
    const h = Math.floor(m / 60);
    if (h < 24) return h + ' ч ' + (m % 60) + ' мин';
    return Math.floor(h / 24) + ' дн ' + (h % 24) + ' ч';
  }

  let shown = false;
  let lastSummary = null;

  function retentionInfo() {
    try {
      if (Sky.Retention && typeof Sky.Retention.returnInfo === 'function') {
        const info = Sky.Retention.returnInfo();
        if (info && typeof info === 'object') return info;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function track(name, props) {
    try {
      if (Sky.Track && typeof Sky.Track.event === 'function') Sky.Track.event(name, props || {});
    } catch (e) { /* ignore */ }
  }

  function row(ic, title, text) {
    return '<div class="welcome-row">' + icon(ic) +
      '<div><b>' + esc(title) + '</b><span>' + esc(text) + '</span></div></div>';
  }

  function welcomeReady() {
    if (shown) return false;
    if (!(Sky.Scenes && Sky.Scenes.currentName === 'village')) return false;
    const S = Sky.State;
    const g = S && S.game;
    if (!g || !S.takeOfflineSummary) return false;
    if ((Number(g.tutorial) || 0) < 6) return false;
    if (g.offlineSummary) return true;
    const ret = retentionInfo();
    return !!(ret && ret.visible);
  }

  function returnBlockHTML(ret) {
    if (!ret || !ret.visible) return '';
    const gift = ret.gift || {};
    const cos = (gift.cosmetic && gift.cosmetic.title) || 'Возвращенец';
    const days = Math.max(0, Math.floor(Number(ret.absentDays) || 0));
    const parts = [];
    if (ret.canClaim) {
      parts.push(
        '<div class="welcome-row welcome-ret-gift">' + icon('gift') +
        '<div><b>Подарок возвращения</b><span>+' + (Number(gift.gems) || 3) + ' алмаза · +' +
          (Number(gift.xp) || 30) + ' опыта · метка «' + esc(cos) + '» · щит на ' +
          (Number(ret.shieldHours) || 4) + ' ч' +
          (days > 0 ? ' · отсутствие ' + days + ' дн.' : '') + '</span></div>' +
        '<button type="button" class="btn btn-green welcome-ret-btn" data-welcome-claim="gift">' +
          icon('gem') + '<span>Забрать</span></button></div>'
      );
    } else if (ret.giftClaimedToday) {
      parts.push(
        '<div class="welcome-row welcome-ret-gift">' + icon('check') +
        '<div><b>Подарок возвращения</b><span>Уже получен сегодня. Возвратные дела ниже.</span></div></div>'
      );
    }
    const quests = Array.isArray(ret.quests) ? ret.quests : [];
    if (quests.length) {
      const qRows = quests.map(function (q) {
        let side;
        if (q.claimed) {
          side = '<span class="welcome-quest-state got">' + icon('check') + 'Готово</span>';
        } else if (q.ready) {
          side = '<button type="button" class="btn btn-green welcome-ret-btn" data-welcome-claim="quest" data-quest-id="' +
            esc(q.id) + '">' + icon('gem') + '<span>Забрать</span></button>';
        } else {
          side = '<span class="welcome-quest-state wait">' + icon('clock') + 'В процессе</span>';
        }
        const pct = q.goal > 0 ? Math.max(0, Math.min(100, Math.round(q.progress / q.goal * 100))) : 0;
        return '<div class="welcome-quest' + (q.claimed ? ' got' : '') + (q.ready ? ' ready' : '') + '">' +
          '<div class="welcome-quest-main"><b>' + esc(q.title || '') + '</b>' +
            '<span>' + fmt(q.progress) + ' / ' + fmt(q.goal) + ' · +' +
              (Number(q.reward && q.reward.gems) || 1) + ' алм., +' +
              (Number(q.reward && q.reward.xp) || 0) + ' опыта</span>' +
            '<div class="pg-bar"><i style="width:' + pct + '%"></i></div>' +
          '</div>' + side + '</div>';
      }).join('');
      parts.push(
        '<div class="welcome-ret-quests"><div class="welcome-ret-sub">' +
          icon('quest') + '<span>Возвратные дела</span></div>' + qRows + '</div>'
      );
    }
    if (!parts.length) return '';
    return '<div class="welcome-ret">' + parts.join('') + '</div>';
  }

  function openWelcomeModal(sum, ret, trackOpen) {
    const S = Sky.State;
    const res = [];
    if (sum) {
      if (sum.gold > 0) res.push('+' + fmt(sum.gold) + ' золота');
      if (sum.elixir > 0) res.push('+' + fmt(sum.elixir) + ' эфира');
      if (sum.dark > 0) res.push('+' + fmt(sum.dark) + ' мрака');
    }
    const absenceMs = (sum && Number(sum.ms)) || (ret && Number(ret.absentMs)) || 0;
    const longAbsence = absenceMs >= 3 * 24 * 3600 * 1000;
    const eventHtml = longAbsence
      ? '<div class="welcome-event"><b>С возвращением!</b>' +
        '<span>Событие возврата: жилы и коллекторы копили ресурсы всё это время. ' +
        'Забери накопленное кнопкой «Собрать всё» — оно уже ждёт на острове.</span></div>'
      : '';
    let evInfo = null;
    try {
      if (Sky.Events && typeof Sky.Events.readySummary === 'function') {
        const ev = Sky.Events.readySummary();
        if (ev && ev.active) evInfo = ev;
      }
    } catch (e) { evInfo = null; }
    const nyRow = evInfo
      ? '<div class="welcome-ny26">' + icon('gift') +
        '<div><b>Зимний караван · Снежные маяки</b><span>' +
          'Доступно дверей: ' + (Number(evInfo.doorsAvailable) || 0) +
          ' · очки: ' + (Number(evInfo.points) || 0) +
          ' · тиры: ' + (Number(evInfo.tier) || 0) + '/' + (Number(evInfo.tiersTotal) || 9) +
          (evInfo.ready > 0 ? ' · готово наград: ' + evInfo.ready : '') +
        '</span></div></div>'
      : '';
    const retHtml = returnBlockHTML(ret);
    const rows = [
      sum ? row('clock', 'Тебя не было ' + dur(sum.ms), 'С возвращением на остров.') : '',
      eventHtml,
      retHtml,
      nyRow,
      res.length ? row('gold', 'В жилах и коллекторах', res.join(' · ')) : '',
      sum && sum.buildings > 0 ? row('hammer', 'Достроено зданий: ' + sum.buildings, 'Мастера закончили работу.') : '',
      sum && sum.troops > 0 ? row('shield', 'Обучилось войск: ' + sum.troops, 'Очередь тренировки продвинулась.') : '',
      sum && sum.raids > 0 ? row('x', 'Новых бурь: ' + sum.raids, 'Проверь журнал защиты.') : ''
    ].filter(Boolean).join('');

    let preview = null;
    try {
      preview = (S && S.collectAllPreview) ? S.collectAllPreview() : null;
    } catch (e) { preview = null; }
    const canCollect = !!(preview && Number(preview.total) > 0);

    const actions = [];
    if (canCollect) {
      actions.push({
        label: 'Собрать всё', kind: 'green', icon: '#i-gold',
        onClick: function () {
          let got = null;
          try { got = S.collectAll ? S.collectAll() : null; } catch (e) { got = null; }
          got = got || {};
          const parts = [];
          if (got.gold > 0) parts.push(fmt(got.gold) + ' золота');
          if (got.elixir > 0) parts.push(fmt(got.elixir) + ' эфира');
          if (got.dark > 0) parts.push(fmt(got.dark) + ' мрака');
          if (parts.length && UI.toast) {
            UI.toast('Собрано: ' + parts.join(' · '), 'good', '#i-gold');
          } else if (UI.toast) {
            UI.toast('Склады полны — нечего собрать', 'bad', '#i-lock');
          }
          if (UI.refresh) { try { UI.refresh(); } catch (e) { /* ignore */ } }
        }
      });
    }
    if (sum && sum.raids > 0 && UI.openDefense) {
      actions.push({
        label: 'Журнал бурь', kind: 'primary', icon: '#i-shield',
        onClick: function () { UI.openDefense(); }
      });
    }
    if (evInfo && typeof UI.openEvent === 'function') {
      actions.push({
        label: 'В событие', kind: (sum && sum.raids > 0) ? 'primary' : 'green', icon: '#i-gift',
        onClick: function () { try { UI.openEvent('doors', { from: 'welcome' }); } catch (e) { /* ignore */ } }
      });
    }
    actions.push({
      label: 'В деревню', kind: (sum && sum.raids > 0) ? 'dark' : 'primary', icon: '#i-check'
    });

    const panel = UI.modal({
      title: 'Пока тебя не было',
      icon: '#i-clock',
      bodyHTML: '<div class="welcome-list">' + rows + '</div>',
      actions: actions,
      dismissible: true
    });
    if (trackOpen) {
      track('welcome_back_open', {
        long_absence: longAbsence ? 1 : 0,
        return_block: (ret && ret.visible) ? 1 : 0,
        absent_days: Math.max(0, Math.floor(Number(ret && ret.absentDays) || 0))
      });
    }
    bindReturnActions(panel, sum);
    return true;
  }

  function bindReturnActions(panel, sum) {
    if (!panel || typeof panel.querySelector !== 'function') return;
    const root = panel.querySelector('.welcome-list');
    if (!root || typeof root.addEventListener !== 'function') return;
    root.addEventListener('click', function (ev) {
      const t = ev && ev.target && ev.target.closest
        ? ev.target.closest('[data-welcome-claim]') : null;
      if (!t || t.disabled) return;
      if (ev.preventDefault) ev.preventDefault();
      if (ev.stopPropagation) ev.stopPropagation();
      const act = t.getAttribute('data-welcome-claim');
      const questId = t.getAttribute('data-quest-id') || '';
      let p = null;
      const R = Sky.Retention;
      try {
        if (act === 'gift' && R && typeof R.claimReturnGift === 'function') p = R.claimReturnGift();
        else if (act === 'quest' && R && typeof R.claimReturnQuest === 'function') p = R.claimReturnQuest(questId);
      } catch (e) { p = null; }
      const finish = function (res) {
        if (!res || !res.ok) {
          if (UI.toast) UI.toast((res && res.error) || 'Не сейчас', 'bad', '#i-clock');
          return;
        }
        if (!res.already) {
          const gems = Math.max(0, Number(res.reward && res.reward.gems) || Number(res.gems) || 0);
          if (UI.toast) {
            UI.toast(act === 'gift'
              ? 'Подарок возвращения: +' + (gems || 3) + ' алмаза и щит на 4 ч!'
              : 'Возвратное дело выполнено: +' + (gems || 1) + ' алмаз!',
              'gem', '#i-gift');
          }
          if (UI.refresh) { try { UI.refresh(); } catch (e) { /* ignore */ } }
        }
        const next = retentionInfo();
        if (next && next.visible) openWelcomeModal(lastSummary, next, false);
        else if (lastSummary) openWelcomeModal(lastSummary, null, false);
        else if (UI.closeModal) UI.closeModal();
      };
      if (p && typeof p.then === 'function') {
        t.disabled = true; /* блокируем повторный клик */
        p.then(finish, function () {
          if (UI.toast) UI.toast('Не сейчас', 'bad', '#i-x');
        });
      } else {
        finish(p);
      }
    });
  }

  function showWelcome() {
    if (!UI.modal) return false;
    const S = Sky.State;
    if (!S || typeof S.takeOfflineSummary !== 'function') return false;
    const sum = S.takeOfflineSummary();
    const ret = retentionInfo();
    if (!sum && !(ret && ret.visible)) return false;
    shown = true;
    lastSummary = sum || null;
    return openWelcomeModal(sum || null, ret, true);
  }

  function maybeShow() {
    if (!(Sky.Scenes && Sky.Scenes.currentName === 'village')) return false;
    const S = Sky.State;
    const g = S && S.game;
    if (!g || !S.takeOfflineSummary) return false;
    if ((Number(g.tutorial) || 0) < 6) {
      if (g.offlineSummary) g.offlineSummary = null;
      return false;
    }
    const ret = retentionInfo();
    if (!g.offlineSummary && !(ret && ret.visible)) return false;
    if (!UI.enqueueNotice) return false;
    return UI.enqueueNotice({
      id: 'welcome-back',
      when: welcomeReady,
      show: showWelcome
    });
  }

  UI._style('welcome', [
    '.welcome-list{display:flex;flex-direction:column;gap:8px;margin:2px 0 4px;}',
    '.welcome-row{display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:14px;',
    '  background:rgba(0,0,0,.22);border:2px solid rgba(255,255,255,.06);}',
    '.welcome-row svg{width:30px;height:30px;flex:none;}',
    '.welcome-row b{display:block;font-size:15px;line-height:1.15;}',
    '.welcome-row span{display:block;font-size:13px;color:var(--dim);line-height:1.25;margin-top:2px;}',
    '.welcome-event{padding:10px 12px;border-radius:14px;text-align:left;',
    '  background:linear-gradient(135deg,rgba(255,207,87,.2),rgba(95,214,255,.12));',
    '  border:2px solid rgba(255,207,87,.55);box-shadow:inset 0 1px 0 rgba(255,255,255,.08);}',
    '.welcome-event b{display:block;font-size:16px;line-height:1.15;color:#ffe9a8;}',
    '.welcome-event span{display:block;font-size:13px;line-height:1.3;color:#e6eeff;margin-top:3px;}',
    '.welcome-ret{display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:16px;',
    '  background:linear-gradient(135deg,rgba(95,214,255,.16),rgba(255,207,87,.12));',
    '  border:2px solid rgba(127,224,255,.4);box-shadow:inset 0 1px 0 rgba(255,255,255,.07);}',
    '.welcome-ret-gift{align-items:center;}',
    '.welcome-ret-gift > div{flex:1;min-width:0;}',
    '.welcome-ret-btn{flex:none;min-height:44px;padding:0 10px;border-radius:12px;font-size:13px;gap:4px;}',
    '.welcome-ret-btn svg{width:18px;height:18px;}',
    '.welcome-ret-sub{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:900;color:#dff7ff;}',
    '.welcome-ret-sub svg{width:20px;height:20px;}',
    '.welcome-ret-quests{display:flex;flex-direction:column;gap:6px;}',
    '.welcome-quest{display:flex;align-items:center;gap:8px;padding:7px 8px;border-radius:12px;',
    '  background:rgba(0,0,0,.24);border:1.5px solid rgba(255,255,255,.07);}',
    '.welcome-quest.got{opacity:.72;}',
    '.welcome-quest-main{flex:1;min-width:0;}',
    '.welcome-quest-main b{display:block;font-size:13px;line-height:1.15;}',
    '.welcome-quest-main span{display:block;font-size:11px;color:var(--dim);margin:1px 0 3px;line-height:1.2;}',
    '.welcome-quest .pg-bar{height:8px;margin:0;}',
    '.welcome-quest-state{display:inline-flex;align-items:center;gap:3px;flex:none;font-size:11.5px;font-weight:800;color:var(--dim);}',
    '.welcome-quest-state svg{width:16px;height:16px;}',
    '.welcome-quest-state.got{color:#b8f7c4;}',
    '@media (max-width:390px){.welcome-ret-btn{min-height:42px;padding:0 8px;font-size:12px;}',
    '  .welcome-quest-main b{font-size:12.5px;}}',
    '@media (max-width:360px){',
    '  .welcome-ret-gift{flex-wrap:wrap;align-items:flex-start;}',
    '  .welcome-ret-gift > div{flex:1 1 calc(100% - 42px);}',
    '  .welcome-ret-gift .welcome-ret-btn{width:100%;flex:1 1 100%;}',
    '  .welcome-quest{flex-wrap:wrap;}',
    '  .welcome-quest .welcome-ret-btn{width:100%;}',
    '}'
  ].join('\n'));

  if (Sky.Bus && Sky.Bus.on) {
    Sky.Bus.on('scene:changed', function (name) {
      if (name === 'village') setTimeout(maybeShow, 850);
    });
    Sky.Bus.on('game:reset', function () { shown = false; });
  }
  /* Если деревня уже открыта до загрузки модуля. */
  setTimeout(function () {
    if (Sky.Scenes && Sky.Scenes.currentName === 'village') maybeShow();
  }, 1600);

  Sky.Welcome = { maybeShow: maybeShow };
})();
