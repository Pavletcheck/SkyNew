/* Кристаллы: источники и трата. Дополняет HUD. */
(function () {
  window.Sky = window.Sky || {};
  const UI = (Sky.UI = Sky.UI || {});

  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber) ? Sky.State.formatNumber(n) : String(n);
  }
  function icon(id) {
    id = String(id || '').replace(/^#+/, '');
    return '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
  }
  function toast(t, k, ic) { if (UI.toast) UI.toast(t, k, ic); }
  function sfx(n) { if (Sky.Audio) Sky.Audio.play(n || 'click'); }

  UI.openGems = function () {
    if (!UI.modal) return;
    const S = Sky.State;
    const gems = S.amount('gems');
    const total = S.game.builders || 0;
    const maxB = S.maxBuilders();
    const th = S.thLevel();
    const thDef = Sky.Data && Sky.Data.buildings && Sky.Data.buildings.townhall;
    const thName = (thDef && thDef.name) || 'Цитадель';

    const daily = S.dailyAvailable();
    const hasAds = !!(Sky.Platform && Sky.Platform.canShowAd && Sky.Platform.canShowAd());
    const ad = S.adAvailable() && hasAds;
    const freeB = S.freeBuilders ? S.freeBuilders() : total;

    const body = [
      '<div class="sky-gem-big"><b>' + fmt(gems) + '</b></div>',
      '<div class="modal-text" style="margin:0 0 12px">Кристаллы дают за звёзды в бою и за подарки' +
        (hasAds ? ' и за рекламу' : '') + '.</div>',
      '<div class="builder-info">',
      '  <div>Строители: свободно <b>' + freeB + '</b> · всего <b>' + total + '</b></div>',
      '  <div>максимум <b>' + maxB + '</b></div>',
      '</div>',
      '<div class="stat-row">',
      '  <div class="stat">Звёзды в бою<b>+2 за звезду</b></div>',
      '</div>',
      '<div class="gem-hint">' + icon('#i-gem') + '<span>Ускорять стройку можно в карточке здания — 1 кристалл = 1 минута</span></div>'
    ].join('');

    const actions = [];
    actions.push({
      label: daily ? 'Подарок +5' : 'Подарок через ' + fmtTime(S.dailyLeft()),
      kind: 'green',
      icon: '#i-gem',
      disabled: !daily,
      onClick: function () {
        const r = S.claimDaily();
        if (r.ok) {
          sfx('coin');
          toast('+5 кристаллов!', 'gem', '#i-gem');
        } else toast(r.error || 'Не сейчас', 'bad');
        setTimeout(UI.openGems, 30);
      }
    });

    if (ad) {
      actions.push({
        label: 'Реклама +5',
        kind: 'primary',
        icon: '#i-gem',
        onClick: function () {
          Sky.Platform.showAd('rewarded').then(function (ok) {
            if (ok) {
              const r = S.claimAd();
              if (r.ok) { sfx('coin'); toast('+5 кристаллов!', 'gem', '#i-gem'); }
            } else {
              toast('Реклама не загрузилась', 'bad');
            }
            setTimeout(UI.openGems, 30);
          });
        }
      });
    }

    if (total >= maxB) {
      actions.push({ label: 'Все строители наняты', kind: 'dark', icon: '#i-check', disabled: true });
    } else {
      const gate = S.builderGateTH ? S.builderGateTH() : 5;
      if (th < gate) {
        actions.push({ label: thName + ' ' + gate, kind: 'dark', icon: '#i-lock', disabled: true });
      } else {
        const price = S.builderPrice();
        actions.push({
          label: 'Строитель · ' + price,
          kind: 'green',
          icon: '#i-hammer',
          disabled: !S.canAfford(price, 'gems'),
          onClick: function () {
            const r = S.buyBuilder();
            if (r.ok) {
              sfx('upgrade');
              toast('Новый строитель!', 'good', '#i-hammer');
              if (UI.refresh) UI.refresh();
            } else {
              toast(r.error || 'Не получилось', 'bad');
            }
            setTimeout(UI.openGems, 30);
          }
        });
      }
    }

    actions.push({ label: 'Закрыть', kind: 'plain' });

    UI.modal({
      title: 'Кристаллы',
      icon: '#i-gem',
      bodyHTML: body,
      actions: actions,
      dismissible: true
    });
  };

  function fmtTime(sec) {
    sec = Math.max(0, Math.ceil(sec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (h > 0) return h + 'ч ' + m + 'м';
    if (m > 0) return m + 'м';
    return sec + 'с';
  }
})();
