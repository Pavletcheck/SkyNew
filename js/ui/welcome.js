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

  function maybeShow() {
    if (shown) return;
    if (!(Sky.Scenes && Sky.Scenes.currentName === 'village')) return;
    const S = Sky.State;
    const g = S && S.game;
    if (!g || !S.takeOfflineSummary) return;
    if ((Number(g.tutorial) || 0) < 6) {
      if (g.offlineSummary) g.offlineSummary = null;
      return;
    }
    const sum = S.takeOfflineSummary();
    if (!sum) return;
    shown = true;

    const res = [];
    if (sum.gold > 0) res.push('+' + fmt(sum.gold) + ' золота');
    if (sum.elixir > 0) res.push('+' + fmt(sum.elixir) + ' эфира');
    if (sum.dark > 0) res.push('+' + fmt(sum.dark) + ' мрака');
    const rows = [
      row('clock', 'Тебя не было ' + dur(sum.ms), 'С возвращением на остров.'),
      res.length ? row('gold', 'В жилах и коллекторах', res.join(' · ')) : '',
      sum.buildings > 0 ? row('hammer', 'Достроено зданий: ' + sum.buildings, 'Мастера закончили работу.') : '',
      sum.troops > 0 ? row('shield', 'Обучилось войск: ' + sum.troops, 'Очередь тренировки продвинулась.') : '',
      sum.raids > 0 ? row('x', 'Новых бурь: ' + sum.raids, 'Проверь журнал защиты.') : ''
    ].filter(Boolean).join('');

    const actions = [];
    if (sum.raids > 0 && UI.openDefense) {
      actions.push({
        label: 'Журнал бурь', kind: 'primary', icon: '#i-shield',
        onClick: function () { UI.openDefense(); }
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
  }

  UI._style('welcome', [
    '.welcome-list{display:flex;flex-direction:column;gap:8px;margin:2px 0 4px;}',
    '.welcome-row{display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:14px;',
    '  background:rgba(0,0,0,.22);border:2px solid rgba(255,255,255,.06);}',
    '.welcome-row svg{width:30px;height:30px;flex:none;}',
    '.welcome-row b{display:block;font-size:15px;line-height:1.15;}',
    '.welcome-row span{display:block;font-size:13px;color:var(--dim);line-height:1.25;margin-top:2px;}'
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
