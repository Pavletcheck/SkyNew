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
    return !!g.offlineSummary;
  }

  function showWelcome() {
    if (!UI.modal) return false;
    const S = Sky.State;
    if (!S || typeof S.takeOfflineSummary !== 'function') return false;
    const sum = S.takeOfflineSummary();
    if (!sum) return false;
    shown = true;

    const res = [];
    if (sum.gold > 0) res.push('+' + fmt(sum.gold) + ' золота');
    if (sum.elixir > 0) res.push('+' + fmt(sum.elixir) + ' эфира');
    if (sum.dark > 0) res.push('+' + fmt(sum.dark) + ' мрака');
    const longAbsence = (Number(sum.ms) || 0) >= 3 * 24 * 3600 * 1000;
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
    const rows = [
      row('clock', 'Тебя не было ' + dur(sum.ms), 'С возвращением на остров.'),
      eventHtml,
      nyRow,
      res.length ? row('gold', 'В жилах и коллекторах', res.join(' · ')) : '',
      sum.buildings > 0 ? row('hammer', 'Достроено зданий: ' + sum.buildings, 'Мастера закончили работу.') : '',
      sum.troops > 0 ? row('shield', 'Обучилось войск: ' + sum.troops, 'Очередь тренировки продвинулась.') : '',
      sum.raids > 0 ? row('x', 'Новых бурь: ' + sum.raids, 'Проверь журнал защиты.') : ''
    ].filter(Boolean).join('');

    let preview = null;
    try {
      preview = S.collectAllPreview ? S.collectAllPreview() : null;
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
    if (sum.raids > 0 && UI.openDefense) {
      actions.push({
        label: 'Журнал бурь', kind: 'primary', icon: '#i-shield',
        onClick: function () { UI.openDefense(); }
      });
    }
    if (evInfo && typeof UI.openEvent === 'function') {
      actions.push({
        label: 'В событие', kind: sum.raids > 0 ? 'primary' : 'green', icon: '#i-gift',
        onClick: function () { try { UI.openEvent('doors', { from: 'welcome' }); } catch (e) { /* ignore */ } }
      });
    }
    actions.push({ label: 'В деревню', kind: sum.raids > 0 ? 'dark' : 'primary', icon: '#i-check' });

    UI.modal({
      title: 'Пока тебя не было',
      icon: '#i-clock',
      bodyHTML: '<div class="welcome-list">' + rows + '</div>',
      actions: actions,
      dismissible: true
    });
    return true;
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
    if (!g.offlineSummary) return false;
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
    '.welcome-event span{display:block;font-size:13px;line-height:1.3;color:#e6eeff;margin-top:3px;}'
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
