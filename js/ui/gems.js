/* Алмазы: магазин подарков, сундуков за рекламу и бригады. */
(function () {
  window.Sky = window.Sky || {};
  const UI = (Sky.UI = Sky.UI || {});

  const HOUR = 3600 * 1000;
  const DAILY_COOLDOWN = 20 * HOUR;
  const SMALL_COOLDOWN = 1 * HOUR;
  const BIG_COOLDOWN = 4 * HOUR;

  /* Наборы: голоса ВКонтакте и рубли для standalone-сайта (Prodamus).
     Цены дублируются на сервере; клиентские значения — только для подписи
     на кнопке. rub — сумма в рублях для карточного эквайринга. */
  const GEM_PACKS = [
    { id: 'gems_80', gems: 80, votes: 15, rub: 99 },
    { id: 'gems_240', gems: 240, votes: 39, rub: 249 },
    { id: 'gems_600', gems: 600, votes: 89, rub: 549 },
    { id: 'gems_1500', gems: 1500, votes: 199, rub: 1199 }
  ];

  /* Подписка «Небесный пропуск»: 249 ₽/мес, 300 алмазов сразу и по 200
     каждый месяц. Оформляется только на сайте через Prodamus. */
  const SUB = {
    id: 'sub_sky',
    name: 'Небесный пропуск',
    rub: 249,
    gemsNow: 300,
    gemsMonth: 200
  };

  /* Согласие перед оплатой: живёт в пределах открытого магазина, поэтому
     каждая покупка требует явного подтверждения. */
  let payConsent = false;

  function isVk() {
    try {
      return !!(Sky.Platform && Sky.Platform.isVkContext && Sky.Platform.isVkContext());
    } catch (e) { return false; }
  }
  function supportUrl() {
    return (Sky.Config && Sky.Config.SUPPORT_URL) || 'mailto:support@skynew.space';
  }
  function openSupport() {
    const url = supportUrl();
    try {
      if (/^https?:/i.test(url)) window.open(url, '_blank', 'noopener');
      else window.location.href = url;
    } catch (e) { toast('Поддержка: ' + url, 'bad', '#i-people'); }
  }

  /* Ресурсы за алмазы. Курс (100/100/10) живёт в Sky.State.resourceGemCost;
     здесь только номиналы карточек. */
  const RES_OFFERS = [
    { cur: 'gold', amount: 1000, icon: '#i-gold', tone: 'gold', name: 'Золото' },
    { cur: 'elixir', amount: 1000, icon: '#i-elixir', tone: 'green', name: 'Эфир' },
    { cur: 'dark', amount: 100, icon: '#i-dark', tone: 'purple', name: 'Мрак' }
  ];

  function game() { return Sky.State && Sky.State.game; }
  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber) ? Sky.State.formatNumber(n) : String(Math.floor(n || 0));
  }
  /* Номиналы ресурсов показываем с пробелом: 1 000, 100. */
  function fmtBig(n) {
    return String(Math.floor(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }
  /* Склонение: 1 алмаз, 2–4 алмаза, 5+ алмазов. */
  function gemWord(n) {
    n = Math.abs(Math.floor(Number(n) || 0)) % 100;
    if (n >= 11 && n <= 14) return 'алмазов';
    const d = n % 10;
    if (d === 1) return 'алмаз';
    if (d >= 2 && d <= 4) return 'алмаза';
    return 'алмазов';
  }
  function voteWord(n) {
    n = Math.abs(Math.floor(Number(n) || 0)) % 100;
    if (n >= 11 && n <= 14) return 'голосов';
    const d = n % 10;
    if (d === 1) return 'голос';
    if (d >= 2 && d <= 4) return 'голоса';
    return 'голосов';
  }
  function resGen(cur) {
    const map = { gold: 'золота', elixir: 'эфира', dark: 'мрака' };
    return map[cur] || 'ресурсов';
  }
  function resIcon(cur) {
    if (cur === 'elixir') return '#i-elixir';
    if (cur === 'dark') return '#i-dark';
    return '#i-gold';
  }
  function icon(id) {
    id = String(id || '').replace(/^#+/, '');
    return '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function toast(t, k, ic) { if (UI.toast) UI.toast(t, k, ic); }
  function sfx(n) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(n || 'click'); } catch (e) { /* без звука */ }
  }
  function hasAds() {
    try {
      return !!(Sky.Platform && Sky.Platform.canShowAd && Sky.Platform.canShowAd());
    } catch (e) { return false; }
  }
  function purchaseState() {
    try {
      if (Sky.Platform && Sky.Platform.purchaseState) return Sky.Platform.purchaseState();
    } catch (e) { /* ignore */ }
    return 'unavailable';
  }
  function purchaseMode() {
    try {
      if (Sky.Platform && Sky.Platform.purchaseMode) return Sky.Platform.purchaseMode();
    } catch (e) { /* ignore */ }
    return null;
  }
  function shop(g, create) {
    if (!g) return { adAt: { small: 0, big: 0 } };
    let s = g.gemShop;
    if ((!s || typeof s !== 'object') && create) {
      g.gemShop = s = { adAt: { small: 0, big: 0 } };
    }
    if (!s || typeof s !== 'object') return { adAt: { small: 0, big: 0 } };
    if (!s.adAt || typeof s.adAt !== 'object') {
      if (!create) return { adAt: { small: 0, big: 0 } };
      s.adAt = { small: 0, big: 0 };
    }
    return s;
  }

  function short(sec) {
    sec = Math.max(0, Math.ceil(sec));
    if (sec >= 3600) {
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      return h + 'ч' + (m > 0 ? ' ' + m + 'м' : '');
    }
    const m = Math.floor(sec / 60);
    if (m > 0) return m + 'м';
    return sec + 'с';
  }
  function leftLabel(until) {
    return 'через ' + short(Math.max(0, (until - Date.now()) / 1000));
  }
  /* Дата следующего списания подписки: ISO/Unix → «12 января 2027». */
  function fmtDate(value) {
    const t = typeof value === 'number' ? value : Date.parse(String(value || ''));
    if (!isFinite(t)) return '—';
    try {
      return new Date(t).toLocaleDateString('ru-RU', {
        day: 'numeric', month: 'long', year: 'numeric'
      });
    } catch (e) {
      const d = new Date(t);
      return d.getDate() + '.' + (d.getMonth() + 1) + '.' + d.getFullYear();
    }
  }

  /* ---------- стили ---------- */
  UI._style('gems', [
    '.gs-balance{display:flex;align-items:center;justify-content:center;gap:12px;',
    '  padding:12px;margin:2px 0 12px;border-radius:18px;background:rgba(0,0,0,.22);}',
    '.gs-balance svg{width:54px;height:54px;}',
    '.gs-balance b{font-size:42px;line-height:1;color:#bff2ff;}',
    '.gs-balance span{font-size:15px;color:var(--dim);font-weight:800;align-self:flex-end;margin-bottom:4px;}',
    '.gs-sec{font-size:15px;font-weight:900;color:#cdd8ee;margin:0 0 8px;display:flex;align-items:center;gap:6px;}',
    '.gs-sec svg{width:20px;height:20px;}',
    '.gs-cards{display:flex;flex-direction:column;gap:9px;margin:0 0 16px;}',
    '.gs-card{display:grid;grid-template-columns:52px minmax(0,1fr) auto;gap:10px;align-items:center;',
    '  padding:10px;border-radius:18px;background:rgba(0,0,0,.22);border:2px solid rgba(0,0,0,.3);}',
    '.gs-card.off{opacity:.72;}',
    '.gs-ico{width:52px;height:52px;border-radius:15px;display:flex;align-items:center;justify-content:center;',
    '  background:rgba(0,0,0,.25);flex:none;}',
    '.gs-ico svg{width:36px;height:36px;}',
    '.gs-ico.green{background:rgba(84,201,107,.18);}',
    '.gs-ico.gold{background:rgba(246,201,69,.18);}',
    '.gs-ico.purple{background:rgba(122,82,199,.22);}',
    '.gs-ico.blue{background:rgba(127,183,255,.18);}',
    '.gs-main{min-width:0;}',
    '.gs-name{font-size:17px;font-weight:900;line-height:1.15;}',
    '.gs-reward{display:flex;align-items:center;gap:5px;font-size:17px;font-weight:900;color:#bff2ff;margin-top:2px;}',
    '.gs-reward svg{width:19px;height:19px;}',
    '.gs-reward b{font-size:19px;}',
    '.gs-sub{font-size:12.5px;color:var(--dim);line-height:1.2;margin-top:2px;}',
    '.gs-side{flex:none;}',
    '.gs-btn{min-height:56px;font-size:15px;padding:0 12px;border-radius:14px;max-width:150px;}',
    '.gs-btn:disabled{filter:grayscale(.55) brightness(.92);opacity:.7;box-shadow:none;cursor:default;}',
    '.gs-btn.buy-on{font-size:14px;line-height:1.15;white-space:normal;max-width:162px;}',
    '.gs-btn.buy-off{font-size:13px;line-height:1.15;white-space:normal;max-width:158px;}',
    '.gs-note{display:flex;align-items:center;gap:8px;background:rgba(0,0,0,.2);border-radius:14px;',
    '  padding:8px 10px;margin:0 0 14px;font-size:14px;line-height:1.25;color:#c9d6ee;}',
    '.gs-note svg{width:26px;height:26px;flex:none;}',
    '.gs-note b{color:#bff2ff;}',
    '.gs-consent{display:flex;align-items:flex-start;gap:9px;margin:0 0 10px;padding:10px 11px;',
    '  border-radius:14px;background:rgba(0,0,0,.24);border:2px solid rgba(255,255,255,.1);',
    '  font-size:13.5px;line-height:1.3;color:#dbe6ff;font-weight:700;cursor:pointer;}',
    '.gs-consent input{width:24px;height:24px;min-width:24px;margin:0;accent-color:var(--accent);cursor:pointer;}',
    '.gs-legal{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin:0 0 14px;',
    '  font-size:13.5px;font-weight:800;}',
    '.gs-legal a,.gs-legal button{color:#bfe4ff;font:inherit;font-weight:800;background:none;border:0;',
    '  padding:0;text-decoration:underline;text-underline-offset:3px;cursor:pointer;}',
    '@media (max-width:430px){',
    '  .gs-card{grid-template-columns:46px minmax(0,1fr);}',
    '  .gs-ico{width:46px;height:46px;border-radius:13px;}',
    '  .gs-ico svg{width:31px;height:31px;}',
    '  .gs-side{grid-column:1 / -1;}',
    '  .gs-btn{width:100%;max-width:none;}',
    '  .gs-balance b{font-size:36px;}',
    '}'
  ].join('\n'));

  /* ---------- разметка ---------- */
  function buttonHTML(o) {
    const kind = o.kind || 'btn-green';
    let inner;
    if (o.until && o.until > Date.now()) {
      inner = '<span data-until="' + o.until + '">' + esc(leftLabel(o.until)) + '</span>';
    } else {
      inner = esc(o.label || 'Забрать');
    }
    if (o.icon) inner = icon(o.icon) + inner;
    return '<button type="button" class="btn gs-btn ' + kind + (o.cls ? ' ' + o.cls : '') + '"' +
      (o.act ? ' data-act="' + o.act + '"' : '') +
      (o.item ? ' data-item="' + esc(o.item) + '"' : '') +
      (o.cur ? ' data-cur="' + esc(o.cur) + '"' : '') +
      (o.amount != null ? ' data-amount="' + (Number(o.amount) || 0) + '"' : '') +
      (o.enabled ? '' : ' disabled') + '>' + inner + '</button>';
  }

  function cardHTML(o) {
    return [
      '<div class="gs-card' + (o.off ? ' off' : '') + '">',
      '  <div class="gs-ico ' + (o.tone || '') + '">' + icon(o.icon) + '</div>',
      '  <div class="gs-main">',
      '    <div class="gs-name">' + esc(o.name) + '</div>',
      '    <div class="gs-reward">' + o.reward + '</div>',
      (o.sub ? '    <div class="gs-sub">' + esc(o.sub) + '</div>' : ''),
      '  </div>',
      '  <div class="gs-side">' + o.btn + '</div>',
      '</div>'
    ].join('');
  }

  /* ---------- покупка за голоса ---------- */

  function packCards() {
    const state = purchaseState();
    /* В ВК до подключения платежей и на сайте без эквайринга не показываем
       неработающие кнопки (правила ВК 2.3.6, 4.1.3). */
    if (state !== 'ready' && state !== 'web') return '';
    return GEM_PACKS.map(function (p) {
      const ready = state === 'ready';
      const web = state === 'web';
      let label, sub, kind, cls = '';
      if (web) {
        label = 'Купить · ' + p.rub + ' ₽';
        sub = 'Картой или СБП';
        kind = 'btn-green';
        cls = 'buy-on';
      } else if (ready) {
        label = 'Купить · ' + p.votes + ' ' + voteWord(p.votes);
        sub = p.votes + ' ' + voteWord(p.votes) + ' ВКонтакте';
        kind = 'btn-green';
        cls = 'buy-on';
      } else if (state === 'soon') {
        label = 'Скоро';
        sub = p.votes + ' ' + voteWord(p.votes) + ' · платежи подключаются';
        kind = 'btn-dark';
        cls = 'buy-off';
      } else {
        label = 'Только во ВКонтакте';
        sub = p.votes + ' ' + voteWord(p.votes) + ' · покупки за голоса ВК';
        kind = 'btn-dark';
        cls = 'buy-off';
      }
      return cardHTML({
        icon: '#i-gem',
        tone: p.gems >= 600 ? 'gold' : 'blue',
        name: fmt(p.gems) + ' ' + gemWord(p.gems),
        reward: icon('#i-gem') + '<b>+' + fmt(p.gems) + '</b>',
        sub: sub,
        off: !(ready || web),
        btn: buttonHTML({
          label: label, act: 'buy', item: p.id,
          enabled: (ready || web) && payConsent, kind: kind, cls: cls,
          icon: (ready || web) ? '#i-gem' : '#i-lock'
        })
      });
    }).join('');
  }

  /* ---------- подписка (только web-оплата) ---------- */
  function subscriptionCard() {
    /* В ВК подписки нет: карточка показывается только на сайте с
       включённой web-оплатой. */
    if (purchaseState() !== 'web') return '';
    let sub = null;
    try { sub = Sky.Platform && Sky.Platform.webSubscription; } catch (e) { sub = null; }
    const active = !!(sub && sub.active);
    const next = active ? fmtDate(sub.next_payment) : '';

    let btn, note;
    if (active) {
      btn = buttonHTML({
        label: 'Отменить подписку', act: 'sub-cancel', enabled: true,
        kind: 'btn-dark', cls: 'buy-off', icon: '#i-x'
      });
      note = next && next !== '—'
        ? '249 ₽/мес, автопродление. Следующее списание: ' + next
        : '249 ₽/мес, автопродление. Дата следующего списания уточняется.';
    } else {
      btn = buttonHTML({
        label: 'Оформить · ' + SUB.rub + ' ₽/мес', act: 'sub', item: SUB.id,
        enabled: payConsent, kind: 'btn-green', cls: 'buy-on',
        icon: '#i-star'
      });
      note = SUB.rub + ' ₽/мес, автопродление: ' + SUB.gemsNow + ' алмазов сразу ' +
        'и по ' + SUB.gemsMonth + ' каждый месяц. Спишем через месяц после оформления.';
    }

    return cardHTML({
      icon: '#i-star',
      tone: 'purple',
      name: SUB.name,
      reward: '<b>' + SUB.rub + ' ₽/мес</b>',
      sub: note,
      btn: btn
    });
  }

  /* Отмена подписки: подтверждение → серверный метод, если он есть.
     Если метода нет (сервер ещё не готов) — честно отправляем в поддержку. */
  function cancelSubscription(panel) {
    if (!UI.confirm) return;
    UI.confirm({
      title: 'Отменить подписку?',
      icon: '#i-x',
      text: 'Автопродление выключится, следующие списания прекратятся. ' +
        'Оплаченный период останется доступен до конца.',
      yesLabel: 'Отменить подписку',
      noLabel: 'Оставить',
      kind: 'red',
      onYes: function () { doCancelSubscription(panel); }
    });
  }

  function doCancelSubscription() {
    const P = Sky.Platform;
    if (!P || typeof P.cancelSubscription !== 'function') {
      // Метод появится вместе с серверной поддержкой; пока — поддержка.
      toast('Отмена через поддержку', 'bad', '#i-people');
      UI.modal({
        title: 'Отмена через поддержку',
        icon: '#i-people',
        bodyHTML: '<div class="gs-note">' + icon('#i-people') +
          '<span>Автопродление подписки отключает поддержка. Напишите нам — ' +
          'укажите имя игрока и playerId из профиля.</span></div>' +
          '<div class="gs-note">' + icon('#i-clock') +
          '<span>Отмена действует до даты следующего списания. Уже оплаченный ' +
          'период не пересчитывается.</span></div>',
        actions: [
          { label: 'Написать в поддержку', kind: 'primary', icon: '#i-people', onClick: openSupport },
          { label: 'Закрыть', kind: 'dark' }
        ],
        dismissible: true
      });
      return;
    }

    Promise.resolve(P.cancelSubscription()).then(function (r) {
      r = r || {};
      if (r.ok) {
        try { P.webSubscription = Object.assign({}, P.webSubscription || {}, { active: false }); }
        catch (e) { /* ignore */ }
        toast('Подписка отменена, автопродление выключено', 'good', '#i-check');
      } else if (r.reason === 'offline') {
        toast('Нет соединения', 'bad', '#i-x');
      } else {
        toast('Не удалось отменить. Напишите в поддержку', 'bad', '#i-people');
      }
      if (UI.openGems) UI.openGems();
    }).catch(function () {
      toast('Не удалось отменить. Напишите в поддержку', 'bad', '#i-people');
    });
  }

  /* ---------- ресурсы за алмазы ---------- */
  function resourceCards() {
    const S = Sky.State;
    if (!S || typeof S.resourceGemCost !== 'function') return '';
    const gems = (S.amount && S.amount('gems')) || 0;
    return RES_OFFERS.map(function (o) {
      const have = (S.amount && S.amount(o.cur)) || 0;
      const cap = (S.capacity && S.capacity(o.cur)) || 0;
      const free = Math.max(0, cap - have);
      const added = Math.min(o.amount, free);
      const cost = S.resourceGemCost(o.cur, added > 0 ? added : o.amount);
      const full = free <= 0;
      const poor = !full && gems < cost;

      let label, kind, cls, enabled;
      if (full) {
        label = 'Склады полны';
        kind = 'btn-dark'; cls = 'buy-off'; enabled = false;
      } else if (poor) {
        label = 'Мало алмазов';
        kind = 'btn-dark'; cls = 'buy-off'; enabled = false;
      } else {
        label = 'Купить · ' + fmt(cost);
        kind = 'btn-green'; cls = 'buy-on'; enabled = true;
      }

      const sub = full
        ? 'Склады полны'
        : (added < o.amount
          ? 'Свободно ' + fmtBig(added) + ' · ' + fmt(cost) + ' ' + gemWord(cost)
          : fmt(cost) + ' ' + gemWord(cost));

      return cardHTML({
        icon: o.icon,
        tone: o.tone,
        name: o.name + ' ' + fmtBig(o.amount),
        off: full || poor,
        reward: icon(o.icon) + '<b>+' + fmtBig(added) + '</b>',
        sub: sub,
        btn: buttonHTML({
          label: label, act: 'res', cur: o.cur, amount: o.amount,
          enabled: enabled, kind: kind, cls: cls,
          icon: full ? '#i-lock' : '#i-gem'
        })
      });
    }).join('');
  }

  let buying = false;

  /* Web-оплата: сервер создаёт ссылку Prodamus, браузер уходит на оплату.
     Алмазы начислит сервер после webhook, при возврате на /?paid=1. */
  function buyWeb(item, panel) {
    const P = Sky.Platform;
    if (buying) return;
    if (!payConsent) { toast('Сначала подтвердите согласие', 'bad', '#i-lock'); return; }
    if (!item) { toast('Товар не найден', 'bad', '#i-x'); return; }
    if (!P || typeof P.createWebPayment !== 'function') {
      toast('Оплата пока недоступна', 'bad', '#i-x');
      return;
    }

    buying = true;
    sfx('click');
    Promise.resolve(P.createWebPayment(item)).then(function (r) {
      buying = false;
      r = r || {};
      if (r.ok) {
        toast('Переходим к оплате…', 'gem', '#i-gem');
      } else if (r.reason === 'offline') {
        toast('Нет соединения', 'bad', '#i-x');
      } else if (r.reason === 'unavailable') {
        toast('Оплата пока недоступна', 'bad', '#i-x');
      } else {
        toast('Не удалось открыть оплату', 'bad', '#i-x');
      }
    }).catch(function () {
      buying = false;
      toast('Не удалось открыть оплату', 'bad', '#i-x');
    });
  }

  function buy(item, panel) {
    const P = Sky.Platform;
    if (!payConsent) { toast('Сначала подтвердите согласие', 'bad', '#i-lock'); return; }
    // Standalone-сайт: только ссылка Prodamus, без VK-текстов.
    if (purchaseMode() === 'web') {
      buyWeb(item, panel);
      return;
    }
    if (!P || !P.canPurchase || !P.canPurchase()) {
      const state = purchaseState();
      if (state === 'soon') toast('Покупки скоро появятся', 'bad', '#i-lock');
      else toast('Покупки только во ВКонтакте', 'bad', '#i-lock');
      return;
    }
    if (buying) return;
    if (!item) { toast('Товар не найден', 'bad', '#i-x'); return; }
    if (typeof P.buyItem !== 'function') {
      toast('Покупки пока недоступны', 'bad', '#i-x');
      return;
    }

    buying = true;
    sfx('click');
    Promise.resolve(P.buyItem(item)).then(function (r) {
      buying = false;
      r = r || {};
      if (r.ok) {
        /* Алмазы начисляет только сервер после order_status_change (chargeable).
           VK подтверждает заказ не мгновенно: через 1.5 с пробуем синхронизироваться.
           Если подтверждения ещё нет — это не ошибка, оставляем сообщение. */
        toast('Платёж принят. Алмазы придут после подтверждения', 'gem', '#i-gem');
        setTimeout(function () { syncGems(panel); }, 1500);
      } else if (r.reason === 'cancel') {
        toast('Покупка отменена', 'bad', '#i-x');
      } else if (r.reason === 'offline') {
        toast('Нет соединения', 'bad', '#i-x');
      } else {
        toast('Покупки пока недоступны', 'bad', '#i-x');
      }
    }).catch(function () {
      buying = false;
      toast('Покупки пока недоступны', 'bad', '#i-x');
    });
  }

  /* ---------- начисление ---------- */
  let busy = false;

  function rerender(panel) {
    if (panel && panel.isConnected) UI.openGems(true);
  }

  /* Синхронизация покупок с сервером. Не блокирует UI и не показывает ошибок:
     без сервера/оффлайн просто ничего не делает. Возвращает Promise<added>. */
  function syncGems(panel) {
    const P = Sky.Platform;
    const S = Sky.State;
    if (!P || typeof P.syncPurchases !== 'function' || !S || typeof S.applyGemOrders !== 'function') {
      return Promise.resolve(0);
    }
    // Для web-оплаты карточка подписки тоже обновляется после синхронизации.
    const prevSub = P.webSubscription && P.webSubscription.active ? 1 : 0;
    return Promise.resolve(P.syncPurchases()).then(function (res) {
      if (!res || !res.ok || !Array.isArray(res.orders)) return 0;
      const added = S.applyGemOrders(res.orders);
      const nowSub = P.webSubscription && P.webSubscription.active ? 1 : 0;
      if (added > 0) {
        sfx('gem');
        toast('+' + fmt(added) + ' ' + gemWord(added) + '!', 'gem', '#i-gem');
        if (UI.refresh) { try { UI.refresh(); } catch (e) { /* ignore */ } }
        rerender(panel);
      } else if (nowSub !== prevSub) {
        rerender(panel);
      }
      return added;
    }).catch(function () { return 0; });
  }

  function watchAd(kind, reward, panel) {
    if (busy) return;
    if (!hasAds()) { toast('Реклама недоступна', 'bad'); return; }
    busy = true;

    const done = function (ok) {
      busy = false;
      const g = game();
      if (!ok) { toast('Реклама не загрузилась', 'bad'); rerender(panel); return; }
      if (!g) return;
      const S = Sky.State;
      if (kind === 'ad') {
        const r = S.claimAd();
        if (!r.ok) { toast(r.error || 'Не сейчас', 'bad'); rerender(panel); return; }
      } else {
        g.resources = g.resources || {};
        g.resources.gems = (g.resources.gems || 0) + reward;
        const s = shop(g, true);
        s.adAt[kind] = Date.now() + (kind === 'small' ? SMALL_COOLDOWN : BIG_COOLDOWN);
        if (S.changed) S.changed();
      }
      sfx(kind === 'ad' ? 'gem' : 'levelup');
      toast('+' + reward + ' ' + gemWord(reward) + '!', 'gem', '#i-gem');
      if (UI.refresh) { try { UI.refresh(); } catch (e) { /* ignore */ } }
      rerender(panel);
    };

    try {
      const p = (Sky.Platform && Sky.Platform.showAd)
        ? Sky.Platform.showAd('rewarded')
        : Promise.resolve(false);
      Promise.resolve(p).then(done).catch(function () { done(false); });
    } catch (e) { done(false); }
  }

  function startTimers(panel) {
    let deadline = Infinity;
    panel.querySelectorAll('[data-until]').forEach(function (el) {
      const until = Number(el.getAttribute('data-until')) || 0;
      if (until > Date.now()) deadline = Math.min(deadline, until);
    });
    if (!isFinite(deadline)) return;

    const iv = setInterval(function () {
      if (!panel.isConnected) { clearInterval(iv); return; }
      const now = Date.now();
      panel.querySelectorAll('[data-until]').forEach(function (el) {
        const until = Number(el.getAttribute('data-until')) || 0;
        el.textContent = until > now ? 'через ' + short((until - now) / 1000) : 'Готово';
      });
      if (now >= deadline) {
        clearInterval(iv);
        rerender(panel);
      }
    }, 10000);
  }

  /* ---------- согласие и документы перед оплатой ---------- */
  function openDocs() {
    if (UI.openDocuments) { UI.openDocuments(); return; }
    // Запасной путь: на сайте — страница документов. В ВК внешние ссылки
    // не открываем, там документы живут в модалке профиля.
    if (isVk()) { toast('Документы: профиль → «Документы»', 'bad', '#i-check'); return; }
    try { window.open('legal.html', '_blank', 'noopener'); }
    catch (e) { window.location.href = 'legal.html'; }
  }

  function shopConsentHTML() {
    const legal = isVk()
      ? '<button type="button" data-act="docs">Документы</button>'
      : '<a href="legal.html#offer" target="_blank" rel="noopener">Оферта</a>' +
        '<a href="legal.html#privacy" target="_blank" rel="noopener">Политика</a>' +
        '<a href="legal.html#payment" target="_blank" rel="noopener">Оплата и возврат</a>';
    return [
      '<label class="gs-consent">',
      '  <input type="checkbox" data-pay-consent' + (payConsent ? ' checked' : '') + '>',
      '  <span>Принимаю оферту и политику, мне 12+ или есть согласие родителей</span>',
      '</label>',
      '<div class="gs-legal">' + legal + '</div>'
    ].join('');
  }

  /* ---------- экран ---------- */
  UI.openGems = function (keepConsent) {
    if (!UI.modal) return;
    if (!keepConsent) payConsent = false;
    const S = Sky.State;
    const g = game();
    if (!S || !g) return;

    const gems = S.amount ? S.amount('gems') : 0;
    const ads = hasAds();
    const now = Date.now();

    const total = g.builders || 0;
    const maxB = S.maxBuilders ? S.maxBuilders() : 4;
    let freeB = total;
    try { freeB = S.freeBuilders ? S.freeBuilders() : total; } catch (e) { freeB = total; }
    const th = S.thLevel ? S.thLevel() : 1;
    const thDef = Sky.Data && Sky.Data.buildings && Sky.Data.buildings.townhall;
    const thName = (thDef && thDef.name) || 'Цитадель';

    /* подарок дня */
    const dailyReady = S.dailyAvailable ? S.dailyAvailable() : false;
    const dailyUntil = dailyReady ? 0 : (g.lastDaily || 0) + DAILY_COOLDOWN;
    const dailyBtn = dailyReady
      ? buttonHTML({ label: 'Забрать', icon: '#i-gem', act: 'daily', enabled: true, kind: 'btn-green' })
      : buttonHTML({ until: dailyUntil, enabled: false, kind: 'btn-dark', icon: '#i-clock' });
    const dailyCard = cardHTML({
      icon: '#i-star', tone: 'green', name: 'Подарок дня',
      reward: icon('#i-gem') + '<b>+2</b>',
      sub: dailyReady ? 'Заходи каждый день' : 'Уже получен сегодня',
      btn: dailyBtn
    });

    /* реклама +2 (кулдаун claimAd — час) */
    const adReady = ads && (S.adAvailable ? S.adAvailable() : false);
    const adUntil = (g.lastAd || 0) + HOUR;
    let adBtn;
    if (!ads) adBtn = buttonHTML({ label: 'Недоступно', enabled: false, kind: 'btn-dark' });
    else if (adReady) adBtn = buttonHTML({ label: 'Смотреть', icon: '#i-gem', act: 'ad', enabled: true, kind: 'btn-primary' });
    else adBtn = buttonHTML({ until: adUntil, enabled: false, kind: 'btn-dark', icon: '#i-clock' });
    const adCard = cardHTML({
      icon: '#i-people', tone: 'blue', name: 'Реклама', off: !ads,
      reward: icon('#i-gem') + '<b>+2</b>',
      sub: ads ? 'Короткое видео' : 'Нет на этом устройстве',
      btn: adBtn
    });

    /* сундуки за рекламу */
    const st = shop(g, false);
    const smallUntil = st.adAt.small || 0;
    const bigUntil = st.adAt.big || 0;
    const smallReady = ads && now >= smallUntil;
    const bigReady = ads && now >= bigUntil;

    let smallBtn;
    if (!ads) smallBtn = buttonHTML({ label: 'Недоступно', enabled: false, kind: 'btn-dark' });
    else if (smallReady) smallBtn = buttonHTML({ label: 'Открыть', icon: '#i-gold', act: 'small', enabled: true, kind: 'btn-primary' });
    else smallBtn = buttonHTML({ until: smallUntil, enabled: false, kind: 'btn-dark', icon: '#i-clock' });

    let bigBtn;
    if (!ads) bigBtn = buttonHTML({ label: 'Недоступно', enabled: false, kind: 'btn-dark' });
    else if (bigReady) bigBtn = buttonHTML({ label: 'Открыть', icon: '#i-dark', act: 'big', enabled: true, kind: 'btn-primary' });
    else bigBtn = buttonHTML({ until: bigUntil, enabled: false, kind: 'btn-dark', icon: '#i-clock' });

    const smallCard = cardHTML({
      icon: '#i-gold', tone: 'gold', name: 'Сундук', off: !ads,
      reward: icon('#i-gem') + '<b>+4</b>',
      sub: ads ? 'Перезарядка 1 час' : 'Нет на этом устройстве',
      btn: smallBtn
    });
    const bigCard = cardHTML({
      icon: '#i-dark', tone: 'purple', name: 'Большой сундук', off: !ads,
      reward: icon('#i-gem') + '<b>+8</b>',
      sub: ads ? 'Перезарядка 4 часа' : 'Нет на этом устройстве',
      btn: bigBtn
    });

    /* бригады */
    let builderBtn;
    let builderOff = false;
    if (total >= maxB) {
      builderBtn = buttonHTML({ label: 'Все наняты', icon: '#i-check', enabled: false, kind: 'btn-dark' });
      builderOff = true;
    } else {
      const gate = S.builderGateTH ? S.builderGateTH() : 5;
      if (th < gate) {
        builderBtn = buttonHTML({ label: thName + ' ' + gate, icon: '#i-lock', enabled: false, kind: 'btn-dark' });
        builderOff = true;
      } else {
        const price = S.builderPrice ? S.builderPrice() : 0;
        const afford = S.canAfford ? S.canAfford(price, 'gems') : false;
        builderBtn = buttonHTML({
          label: 'Нанять · ' + price, icon: '#i-gem', act: 'builder',
          enabled: afford, kind: afford ? 'btn-green' : 'btn-dark'
        });
      }
    }
    const builderCard = cardHTML({
      icon: '#i-hammer', tone: 'blue', name: 'Бригады', off: builderOff,
      reward: '<b>' + total + ' / ' + maxB + '</b>',
      sub: 'Свободно: ' + freeB,
      btn: builderBtn
    });

    const shopCards = packCards() + subscriptionCard();
    const shopSection = shopCards ? [
      '  <div class="gs-sec">' + icon('#i-gem') + '<span>Пополнить</span></div>',
      shopConsentHTML(),
      '  <div class="gs-cards">' + shopCards + '</div>',
      '  <div class="gs-note">' + icon('#i-check') +
        '<span>' + (purchaseMode() === 'web'
          ? 'Оплата картой или СБП через Prodamus. Алмазы — виртуальная ценность; возврат денег — по закону и правилам игры. 12+, нужно согласие родителей.'
          : 'Покупка за голоса ВКонтакте. Алмазы — виртуальная ценность; возврат — по закону и правилам игры. Нужно согласие родителей.') +
        '</span></div>'
    ] : [];

    const body = [
      '<div class="gs-body">',
      '  <div class="gs-balance">' + icon('#i-gem') + '<b>' + fmt(gems) + '</b><span>' + gemWord(gems) + '</span></div>'
    ].concat(shopSection).concat([
      '  <div class="gs-sec">' + icon('#i-gold') + '<span>Ресурсы</span></div>',
      '  <div class="gs-cards">' + resourceCards() + '</div>',
      '  <div class="gs-sec">' + icon('#i-star') + '<span>Подарки</span></div>',
      '  <div class="gs-cards">' + dailyCard + adCard + smallCard + bigCard + '</div>',
      ads ? '' : '<div class="gs-note">' + icon('#i-gem') +
        '<span>Реклама доступна на этой платформе. Здесь подарки и достижения тоже дают алмазы.</span></div>',
      '  <div class="gs-sec">' + icon('#i-hammer') + '<span>Бригады</span></div>',
      '  <div class="gs-cards">' + builderCard + '</div>',
      '  <div class="gs-note">' + icon('#i-clock') +
        '<span>Ускорять стройку можно в карточке здания — 1 алмаз = 1 минута.</span></div>',
      '</div>'
    ]).join('');

    const panel = UI.modal({
      title: 'Магазин алмазов',
      icon: '#i-gem',
      bodyHTML: body,
      actions: [
        {
          label: 'Достижения', kind: 'dark', icon: '#i-star',
          onClick: function () { if (Sky.openAchievements) Sky.openAchievements(); }
        },
        { label: 'Закрыть', kind: 'primary', icon: '#i-check' }
      ],
      dismissible: true
    });

    if (!panel) return;
    const root = panel.querySelector('.gs-body');
    if (root) {
      root.addEventListener('click', function (ev) {
        const t = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
        if (!t || t.disabled) return;
        ev.preventDefault();
        ev.stopPropagation();
        const act = t.getAttribute('data-act');
        if (act === 'daily') {
          const r = S.claimDaily();
          if (r.ok) { sfx('coin'); toast('+2 ' + gemWord(2) + '!', 'gem', '#i-gem'); }
          else toast(r.error || 'Не сейчас', 'bad');
          rerender(panel);
        } else if (act === 'buy') {
          if (!payConsent) { toast('Сначала подтвердите согласие', 'bad', '#i-lock'); return; }
          buy(t.getAttribute('data-item') || '', panel);
        } else if (act === 'sub') {
          if (!payConsent) { toast('Сначала подтвердите согласие', 'bad', '#i-lock'); return; }
          buy(t.getAttribute('data-item') || 'sub_sky', panel);
        } else if (act === 'sub-cancel') {
          sfx('click');
          cancelSubscription(panel);
        } else if (act === 'docs') {
          sfx('click');
          openDocs();
        } else if (act === 'res') {
          const cur = t.getAttribute('data-cur') || '';
          const amount = Number(t.getAttribute('data-amount')) || 0;
          const r = S.buyResource(cur, amount);
          if (!r || !r.ok) {
            toast((r && r.error) || 'Не получилось', 'bad', '#i-x');
            rerender(panel);
            return;
          }
          sfx('coin');
          toast('+' + fmtBig(r.added) + ' ' + resGen(cur) + ' · −' + fmt(r.cost) + ' ' + gemWord(r.cost),
            'gem', resIcon(cur));
          if (UI.refresh) { try { UI.refresh(); } catch (e) { /* ignore */ } }
          rerender(panel);
        } else if (act === 'ad') {
          watchAd('ad', 2, panel);
        } else if (act === 'small') {
          watchAd('small', 4, panel);
        } else if (act === 'big') {
          watchAd('big', 8, panel);
        } else if (act === 'builder') {
          const r = S.buyBuilder();
          if (r.ok) {
            sfx('upgrade');
            toast('Новая бригада!', 'good', '#i-hammer');
            if (UI.refresh) { try { UI.refresh(); } catch (e) { /* ignore */ } }
          } else {
            toast(r.error || 'Не получилось', 'bad');
          }
          rerender(panel);
        }
      });
      root.addEventListener('change', function (ev) {
        const cb = ev.target && ev.target.closest ? ev.target.closest('[data-pay-consent]') : null;
        if (!cb) return;
        payConsent = !!cb.checked;
        // Кнопки реальной оплаты включаются только после согласия.
        root.querySelectorAll('[data-act="buy"],[data-act="sub"]').forEach(function (btn) {
          btn.disabled = !payConsent;
        });
      });
    }
    startTimers(panel);
    // Догоняем покупки, оформленные вне игры (или до перезагрузки).
    syncGems(panel);
  };
})();
