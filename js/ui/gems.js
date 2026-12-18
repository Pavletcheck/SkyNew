/* Алмазы: магазин подарков, сундуков за рекламу и бригады. */
(function () {
  window.Sky = window.Sky || {};
  const UI = (Sky.UI = Sky.UI || {});

  const HOUR = 3600 * 1000;
  const SMALL_COOLDOWN = 1 * HOUR;
  const BIG_COOLDOWN = 4 * HOUR;
  const AD_DAILY_LIMIT = 5;

  /* Наборы: голоса ВКонтакте и рубли для standalone-сайта (Prodamus).
     Цены дублируются на сервере; клиентские значения — только для подписи
     на кнопке и витрины. rub — сумма в рублях для карточного эквайринга.
     ID и количество алмазов должны совпадать с CATALOG/PRODAMUS_CATALOG. */
  const GEM_PACKS = [
    { id: 'gems_80', gems: 80, votes: 15, rub: 99, tone: 'sky', title: 'Горсть алмазов' },
    { id: 'gems_240', gems: 240, votes: 39, rub: 249, tone: 'azure', title: 'Мешочек алмазов', starter: true },
    { id: 'gems_600', gems: 600, votes: 89, rub: 549, tone: 'hit', title: 'Сундук алмазов', hit: true },
    { id: 'gems_1500', gems: 1500, votes: 199, rub: 1199, tone: 'royal', title: 'Сокровищница', best: true }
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
    { cur: 'elixir', amount: 1000, icon: '#i-elixir', tone: 'elixir', name: 'Эфир' },
    { cur: 'dark', amount: 100, icon: '#i-dark', tone: 'dark', name: 'Мрак' }
  ];

  function game() { return Sky.State && Sky.State.game; }
  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber) ? Sky.State.formatNumber(n) : String(Math.floor(n || 0));
  }
  /* Номиналы ресурсов показываем с пробелом: 1 000, 100. */
  function fmtBig(n) {
    return String(Math.floor(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }
  /* Компактная подпись склада: 11 500 → 11,5к. */
  function fmtShort(n) {
    n = Math.max(0, Math.floor(Number(n) || 0));
    if (n >= 100000) return Math.round(n / 1000) + 'к';
    if (n >= 10000) return (n / 1000).toFixed(1).replace('.', ',').replace(',0', '') + 'к';
    return fmtBig(n);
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
  function hasPurchased(g) {
    if (!g) return false;
    if (g.gemOrders && typeof g.gemOrders === 'object' && Object.keys(g.gemOrders).length > 0) {
      return true;
    }
    try {
      const sub = Sky.Platform && Sky.Platform.webSubscription;
      if (sub && sub.active) return true;
    } catch (e) { /* ignore */ }
    return false;
  }

  /* Дневной лимит рекламы: берём из State, если метод есть, иначе считаем
     по полям game.adDay/adCount (лимит 5 в день). */
  function adDayKey(now) {
    const d = new Date(now || Date.now());
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function adRemaining(g) {
    const S = Sky.State;
    try {
      if (S && typeof S.adRemaining === 'function') {
        const n = Number(S.adRemaining());
        if (isFinite(n)) return Math.max(0, Math.floor(n));
      }
    } catch (e) { /* ниже — расчёт по полям */ }
    const today = adDayKey();
    let used = 0;
    if (g && g.adDay != null) {
      const match = typeof g.adDay === 'number'
        ? adDayKey(g.adDay) === today
        : String(g.adDay) === today;
      if (match) used = Math.max(0, Math.floor(Number(g.adCount) || 0));
    }
    return Math.max(0, AD_DAILY_LIMIT - used);
  }

  /* Kill switch платежей: GET {API}/payments/status → {ok, vk, web}.
     Ошибка/оффлайн/нет fetch — поведение как раньше, магазин не блокируем. */
  const payStatus = { data: null, loading: false, checkedAt: 0 };
  function isPayBlocked(state) {
    const d = payStatus.data;
    if (!d || d.ok !== true) return false;
    const s = state || purchaseState();
    if (s === 'web' && d.web === false) return true;
    if ((s === 'ready' || s === 'soon') && d.vk === false) return true;
    return false;
  }
  function checkPaymentsStatus(panel) {
    if (payStatus.loading) return;
    if (payStatus.data && Date.now() - payStatus.checkedAt < 60000) return;
    if (typeof fetch !== 'function') return;
    const base = (Sky.Config && Sky.Config.PAYMENTS && Sky.Config.PAYMENTS.url) || '';
    if (!base) return;
    const url = String(base).replace(/\/+$/, '') + '/payments/status';
    payStatus.loading = true;
    let done = false;
    const finish = function (data) {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      payStatus.loading = false;
      if (!data || typeof data !== 'object' || data.ok !== true) return;
      const wasBlocked = isPayBlocked();
      payStatus.checkedAt = Date.now();
      payStatus.data = {
        ok: true,
        vk: data.vk !== false,
        web: data.web !== false
      };
      const nowBlocked = isPayBlocked();
      if (wasBlocked !== nowBlocked && panel && panel.isConnected && UI.openGems) {
        UI.openGems(true);
      }
    };
    let timer = 0;
    let controller = null;
    try {
      if (typeof AbortController === 'function') controller = new AbortController();
      const opts = { credentials: 'omit', cache: 'no-store' };
      if (controller) opts.signal = controller.signal;
      const timeout = new Promise(function (resolve) {
        timer = setTimeout(function () {
          try { if (controller) controller.abort(); } catch (e) { /* ignore */ }
          resolve(null);
        }, 2500);
      });
      const req = Promise.resolve(fetch(url, opts))
        .then(function (res) { return res && res.ok ? res.json() : null; })
        .catch(function () { return null; });
      Promise.race([req, timeout]).then(finish, function () { finish(null); });
    } catch (e) {
      payStatus.loading = false;
    }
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

  /* ---------- витрина: цена, выгода, сравнение ---------- */
  function priceLabel(p, web) {
    return web ? (p.rub + ' ₽') : (p.votes + ' ' + voteWord(p.votes));
  }
  function comma(n, digits) {
    return Number(n).toFixed(digits).replace('.', ',');
  }
  function rateLabel(p, web) {
    if (web) return comma(p.rub / p.gems, 2) + ' ₽ / алмаз';
    return comma(p.gems / p.votes, 1) + ' алм. / голос';
  }
  function bestValuePackId(web) {
    let id = '', best = -1;
    for (let i = 0; i < GEM_PACKS.length; i++) {
      const p = GEM_PACKS[i];
      const price = web ? p.rub : p.votes;
      const val = price > 0 ? p.gems / price : 0;
      if (val > best) { best = val; id = p.id; }
    }
    return id;
  }
  function packValuePct(p, web) {
    let bestVal = 0;
    for (let i = 0; i < GEM_PACKS.length; i++) {
      const x = GEM_PACKS[i];
      const val = x.gems / (web ? x.rub : x.votes);
      if (val > bestVal) bestVal = val;
    }
    const val = p.gems / (web ? p.rub : p.votes);
    if (!isFinite(val) || !bestVal) return 50;
    return Math.max(30, Math.min(100, Math.round(val / bestVal * 100)));
  }

  /* ---------- стили ---------- */
  UI._style('gems', [
    /* Окно магазина */
    '.modal.gems-modal{width:min(600px,calc(100vw - 20px));padding:16px 16px 14px;',
    '  background:radial-gradient(120% 60% at 50% -10%,rgba(95,214,255,.24),transparent 62%),',
    '    radial-gradient(80% 45% at 100% 0%,rgba(255,207,87,.12),transparent 60%),',
    '    linear-gradient(180deg,#24365e,#16213a 56%,#1a2742);',
    '  border-color:#0b1224;',
    '  box-shadow:0 10px 0 rgba(0,0,0,.3),0 22px 60px rgba(0,0,0,.55),inset 0 2px 0 rgba(255,255,255,.08);',
    '  scrollbar-width:thin;scrollbar-color:#4f6b9a transparent;}',
    '.gems-modal::-webkit-scrollbar{width:8px;}',
    '.gems-modal::-webkit-scrollbar-thumb{background:#4f6b9a;border-radius:99px;}',
    '.gems-modal .modal-icon svg{width:64px;height:64px;',
    '  filter:drop-shadow(0 0 14px rgba(95,214,255,.55));}',
    '.gems-modal .modal-title{font-size:25px;color:#f4fbff;margin-bottom:8px;',
    '  text-shadow:0 2px 0 rgba(0,0,0,.35),0 0 18px rgba(95,214,255,.25);}',
    '.gems-modal .modal-actions{margin-top:2px;}',

    /* Шапка и герой-блок баланса */
    '.gs-body{display:flex;flex-direction:column;}',
    '.gs-hero{position:relative;display:flex;align-items:center;justify-content:center;gap:15px;',
    '  padding:13px 16px 12px;margin:0 0 14px;border-radius:22px;overflow:hidden;',
    '  border:2px solid rgba(127,224,255,.25);',
    '  background:radial-gradient(90% 140% at 50% 0%,rgba(95,214,255,.26),transparent 62%),',
    '    linear-gradient(180deg,rgba(23,46,82,.95),rgba(12,25,47,.95));',
    '  box-shadow:inset 0 1px 0 rgba(255,255,255,.13),0 6px 0 rgba(0,0,0,.24);}',
    '.gs-hero::before{content:"";position:absolute;inset:-45% -10% auto;height:130%;pointer-events:none;',
    '  background:radial-gradient(closest-side,rgba(255,255,255,.1),transparent);}',
    '.gs-hero-gem{position:relative;width:80px;height:80px;flex:none;display:flex;align-items:center;justify-content:center;}',
    '.gs-hero-gem::before{content:"";position:absolute;inset:0;border-radius:50%;',
    '  background:radial-gradient(circle,rgba(95,214,255,.5),rgba(95,214,255,0) 68%);',
    '  animation:gs-pulse 2.8s ease-in-out infinite;}',
    '.gs-hero-gem > svg{position:relative;width:68px;height:68px;',
    '  filter:drop-shadow(0 8px 9px rgba(0,0,0,.4)) drop-shadow(0 0 12px rgba(95,214,255,.55));',
    '  animation:gs-float 3.4s ease-in-out infinite;}',
    '.gs-spark{position:absolute;width:11px;height:11px;border-radius:50%;pointer-events:none;',
    '  background:radial-gradient(circle,#fff 0 28%,rgba(190,245,255,.9) 36%,rgba(190,245,255,0) 72%);',
    '  animation:gs-twinkle 1.9s ease-in-out infinite;}',
    '.gs-spark.s1{left:3px;top:12px;}',
    '.gs-spark.s2{right:1px;top:7px;animation-delay:.55s;}',
    '.gs-spark.s3{right:9px;bottom:9px;width:7px;height:7px;animation-delay:1.05s;}',
    '.gs-hero-info{position:relative;min-width:0;text-align:left;}',
    '.gs-hero-label{font-size:11.5px;letter-spacing:.75px;text-transform:uppercase;color:#8fc5e6;font-weight:900;}',
    '.gs-hero-val{display:flex;align-items:baseline;gap:6px;margin-top:1px;}',
    '.gs-hero-val b{font-size:40px;line-height:1;color:#eafcff;font-variant-numeric:tabular-nums;',
    '  text-shadow:0 3px 0 rgba(0,0,0,.35),0 0 18px rgba(95,214,255,.38);}',
    '.gs-hero-val span{font-size:15px;font-weight:900;color:#a8dff5;}',
    '.gs-hero-hint{margin-top:3px;font-size:12px;color:#93a8c9;font-weight:700;line-height:1.2;}',
    '@keyframes gs-float{0%,100%{transform:translateY(2px) rotate(-2deg);}50%{transform:translateY(-4px) rotate(2deg);}}',
    '@keyframes gs-pulse{0%,100%{transform:scale(.88);opacity:.55;}50%{transform:scale(1.08);opacity:1;}}',
    '@keyframes gs-twinkle{0%,100%{transform:scale(.5);opacity:.25;}50%{transform:scale(1.15);opacity:1;}}',

    /* Заголовки секций */
    '.gs-sec{display:flex;align-items:center;gap:8px;margin:15px 0 8px;font-size:15px;font-weight:900;color:#e7f0ff;letter-spacing:.15px;}',
    '.gs-sec-ico{width:30px;height:30px;flex:none;border-radius:10px;display:flex;align-items:center;justify-content:center;',
    '  background:rgba(0,0,0,.24);border:1px solid rgba(255,255,255,.08);box-shadow:inset 0 1px 0 rgba(255,255,255,.06);}',
    '.gs-sec-ico svg{width:19px;height:19px;}',
    '.gs-sec-txt{min-width:0;}',
    '.gs-sec-txt > span{display:block;line-height:1.15;}',
    '.gs-sec-sub{font-size:11.5px;font-weight:700;color:#90a6c7;margin-top:2px;line-height:1.2;}',

    /* Согласие и документы */
    '.gs-consent{display:flex;align-items:center;gap:10px;margin:0 0 8px;padding:10px 12px;border-radius:16px;',
    '  border:2px solid rgba(120,220,255,.28);',
    '  background:linear-gradient(180deg,rgba(21,45,77,.92),rgba(12,26,48,.92));',
    '  box-shadow:inset 0 1px 0 rgba(255,255,255,.07);',
    '  font-size:13px;line-height:1.3;color:#dcecff;font-weight:800;cursor:pointer;}',
    '.gs-consent input{width:24px;height:24px;min-width:24px;margin:0;accent-color:#ffcf57;cursor:pointer;}',
    '.gs-consent-hint{font-size:12px;line-height:1.25;color:#ffd98a;font-weight:800;margin:-2px 2px 9px;}',
    '.gs-consent-hint[hidden]{display:none;}',
    '.gs-legal{display:flex;flex-wrap:wrap;align-items:center;gap:5px 12px;margin:0 0 11px;font-size:12.5px;font-weight:800;}',
    '.gs-legal a,.gs-legal button{color:#bfe4ff;font:inherit;font-weight:800;background:none;border:0;',
    '  padding:0;text-decoration:underline;text-underline-offset:3px;cursor:pointer;}',

    /* Стартовый баннер */
    '.gs-starter{display:flex;align-items:center;gap:10px;margin:0 0 10px;padding:10px 12px;border-radius:16px;',
    '  border:2px solid rgba(255,214,110,.32);',
    '  background:linear-gradient(135deg,rgba(255,207,87,.17),rgba(95,214,255,.1) 55%,rgba(122,82,199,.17));',
    '  box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 3px 0 rgba(0,0,0,.16);}',
    '.gs-starter-ico{width:42px;height:42px;flex:none;border-radius:14px;display:flex;align-items:center;justify-content:center;',
    '  border:2px solid #6e4a0a;background:radial-gradient(circle at 35% 30%,#fff3b8,#ffcf57 60%,#b87812);',
    '  box-shadow:0 3px 0 rgba(0,0,0,.25);}',
    '.gs-starter-ico svg{width:24px;height:24px;}',
    '.gs-starter b{display:block;font-size:14px;line-height:1.15;color:#ffe9a8;}',
    '.gs-starter span{display:block;font-size:12.5px;line-height:1.28;font-weight:700;color:#d7e5fb;margin-top:2px;}',

    /* Карточки наборов */
    '.gs-pack-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:0 0 12px;}',
    '.gs-pack{position:relative;display:flex;flex-direction:column;gap:5px;padding:11px 11px 12px;',
    '  border-radius:20px;border:2px solid rgba(8,16,32,.85);overflow:hidden;',
    '  background:linear-gradient(180deg,#344a75,#1d2b48);',
    '  box-shadow:0 4px 0 rgba(0,0,0,.28),inset 0 1px 0 rgba(255,255,255,.1);',
    '  transition:transform .14s ease,box-shadow .14s ease,border-color .14s ease;}',
    '.gs-pack::before{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;border-radius:inherit;',
    '  background:radial-gradient(120% 70% at 50% -10%,var(--pk-glow,rgba(95,214,255,.28)),transparent 62%);}',
    '.gs-pack::after{content:"";position:absolute;z-index:2;top:-60%;left:-75%;width:42%;height:220%;',
    '  transform:rotate(24deg);pointer-events:none;opacity:0;',
    '  background:linear-gradient(90deg,transparent,rgba(255,255,255,.16),transparent);',
    '  transition:left .5s ease,opacity .2s ease;}',
    '.gs-pack > *{position:relative;z-index:1;}',
    '.gs-pack:hover{transform:translateY(-3px);border-color:var(--pk-line,rgba(127,224,255,.45));',
    '  box-shadow:0 7px 0 rgba(0,0,0,.28),0 12px 22px rgba(0,0,0,.25),inset 0 1px 0 rgba(255,255,255,.12);}',
    '.gs-pack:hover::after{left:135%;opacity:1;}',
    '.gs-pack:active{transform:translateY(1px);box-shadow:0 2px 0 rgba(0,0,0,.28),inset 0 1px 0 rgba(255,255,255,.08);}',
    '.gs-pack.tone-sky{--pk-glow:rgba(95,214,255,.26);--pk-line:rgba(127,224,255,.5);}',
    '.gs-pack.tone-azure{--pk-glow:rgba(88,196,255,.35);--pk-line:rgba(120,230,255,.56);}',
    '.gs-pack.tone-hit{--pk-glow:rgba(255,176,80,.36);--pk-line:rgba(255,207,87,.68);',
    '  background:linear-gradient(180deg,#4a4166,#252b4c 52%,#1b2440);}',
    '.gs-pack.tone-royal{--pk-glow:rgba(173,127,255,.4);--pk-line:rgba(190,150,255,.68);',
    '  background:linear-gradient(180deg,#3d3f79,#222b55 52%,#1a2345);}',
    '.gs-pack.is-best{border-color:rgba(255,207,87,.5);',
    '  box-shadow:0 4px 0 rgba(0,0,0,.28),0 0 0 2px rgba(255,207,87,.12),inset 0 1px 0 rgba(255,255,255,.12);}',
    '.gs-pack-top{display:flex;align-items:center;justify-content:space-between;gap:4px;min-height:22px;}',
    '.gs-badge{display:inline-flex;align-items:center;gap:3px;padding:3px 7px;border-radius:999px;',
    '  font-size:10.5px;font-weight:900;letter-spacing:.35px;text-transform:uppercase;line-height:1;',
    '  border:1px solid rgba(0,0,0,.35);box-shadow:0 2px 0 rgba(0,0,0,.22);white-space:nowrap;}',
    '.gs-badge.hit{background:linear-gradient(180deg,#ffe28a,#ff9d2e);color:#4a2600;}',
    '.gs-badge.best{background:linear-gradient(180deg,#b8ffc8,#4bc96a);color:#0c3a18;}',
    '.gs-badge.first{background:linear-gradient(180deg,#c9f4ff,#67d5ff 55%,#8ba7ff);color:#062a4c;}',
    '.gs-pack-art{display:flex;justify-content:center;padding-top:1px;}',
    '.gs-gem-orb{position:relative;width:66px;height:66px;border-radius:50%;display:flex;align-items:center;justify-content:center;',
    '  border:2px solid rgba(255,255,255,.12);',
    '  background:radial-gradient(circle at 35% 28%,rgba(255,255,255,.28),rgba(95,214,255,.16) 45%,rgba(10,22,44,.55));',
    '  box-shadow:inset 0 2px 8px rgba(0,0,0,.35),0 0 18px var(--pk-glow,rgba(95,214,255,.25));}',
    '.gs-gem-orb svg{width:48px;height:48px;filter:drop-shadow(0 4px 4px rgba(0,0,0,.35));transition:transform .18s ease;}',
    '.gs-pack:hover .gs-gem-orb svg{transform:scale(1.09) rotate(-3deg);}',
    '.gs-pack.tone-hit .gs-gem-orb svg{filter:drop-shadow(0 0 10px rgba(255,207,87,.55)) drop-shadow(0 4px 4px rgba(0,0,0,.35));}',
    '.gs-pack.tone-royal .gs-gem-orb svg{filter:drop-shadow(0 0 10px rgba(173,127,255,.6)) drop-shadow(0 4px 4px rgba(0,0,0,.35));}',
    '.gs-pack-eyebrow{text-align:center;font-size:10px;letter-spacing:.65px;text-transform:uppercase;color:#9eb2d4;font-weight:900;}',
    '.gs-pack-amt{display:flex;align-items:baseline;justify-content:center;gap:5px;margin-top:-2px;}',
    '.gs-pack-amt b{font-size:29px;line-height:1;font-weight:900;color:#f4fbff;font-variant-numeric:tabular-nums;',
    '  text-shadow:0 2px 0 rgba(0,0,0,.35);}',
    '.gs-pack.tone-hit .gs-pack-amt b{color:#fff2c2;}',
    '.gs-pack.tone-royal .gs-pack-amt b{color:#eee2ff;}',
    '.gs-pack-amt span{font-size:13px;font-weight:900;color:#b6c8e6;}',
    '.gs-rate{display:flex;flex-direction:column;gap:4px;margin-top:1px;}',
    '.gs-rate-top{display:flex;align-items:center;justify-content:space-between;gap:4px;font-size:11px;font-weight:800;color:#b8cae8;white-space:nowrap;}',
    '.gs-rate-top span{overflow:hidden;text-overflow:ellipsis;}',
    '.gs-rate-top em{font-style:normal;color:#8fa7cc;font-size:10px;}',
    '.gs-rate-bar{height:5px;border-radius:99px;background:rgba(0,0,0,.38);overflow:hidden;box-shadow:inset 0 1px 1px rgba(0,0,0,.3);}',
    '.gs-rate-bar i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,rgba(95,214,255,.65),rgba(190,240,255,.95));}',
    '.gs-pack.tone-hit .gs-rate-bar i{background:linear-gradient(90deg,#ffb84d,#ffe58a);}',
    '.gs-pack.tone-royal .gs-rate-bar i{background:linear-gradient(90deg,#a77bff,#e0c8ff);}',
    '.gs-buy{width:100%;min-height:58px;margin-top:3px;padding:7px 8px 6px;border-radius:15px;border-width:3px;',
    '  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;line-height:1.1;',
    '  position:relative;overflow:hidden;',
    '  box-shadow:0 4px 0 rgba(0,0,0,.32),inset 0 1px 0 rgba(255,255,255,.35);}',
    '.gs-buy:hover:not(:disabled){filter:brightness(1.05);}',
    '.gs-buy:active:not(:disabled){transform:translateY(3px);box-shadow:0 1px 0 rgba(0,0,0,.32),inset 0 1px 0 rgba(255,255,255,.25);}',
    '.gs-buy-main{display:inline-flex;align-items:center;gap:4px;font-size:16px;font-weight:900;letter-spacing:.2px;}',
    '.gs-buy-main svg{width:18px;height:18px;}',
    '.gs-buy-sub{font-size:12px;font-weight:900;opacity:.92;}',
    '.gs-buy:disabled{filter:grayscale(.55) brightness(.78);opacity:.72;box-shadow:0 2px 0 rgba(0,0,0,.25);}',
    '.gs-pack.is-hit .gs-buy:not(:disabled),.gs-pack.is-best .gs-buy:not(:disabled),.gs-pack.is-starter .gs-buy:not(:disabled){',
    '  animation:gs-btn-glow 2.8s ease-in-out infinite;}',
    '@keyframes gs-btn-glow{0%,100%{box-shadow:0 4px 0 rgba(0,0,0,.32),inset 0 1px 0 rgba(255,255,255,.35),0 0 0 0 rgba(255,225,130,0);}',
    '  50%{box-shadow:0 4px 0 rgba(0,0,0,.32),inset 0 1px 0 rgba(255,255,255,.35),0 0 14px 2px rgba(255,225,130,.34);}}',

    /* Подписка */
    '.gs-sub{position:relative;margin:2px 0 12px;padding:12px;border-radius:20px;overflow:hidden;',
    '  border:2px solid rgba(178,140,255,.42);',
    '  background:radial-gradient(100% 130% at 100% 0%,rgba(255,207,87,.2),transparent 52%),',
    '    linear-gradient(180deg,#40356b,#24274b 55%,#1b2442);',
    '  box-shadow:0 4px 0 rgba(0,0,0,.28),inset 0 1px 0 rgba(255,255,255,.1);}',
    '.gs-sub.active{border-color:rgba(120,235,160,.42);}',
    '.gs-sub-head{display:flex;align-items:center;gap:10px;}',
    '.gs-sub-ico{width:46px;height:46px;flex:none;border-radius:15px;display:flex;align-items:center;justify-content:center;',
    '  border:2px solid #5c3b12;background:radial-gradient(circle at 35% 28%,#fff3b8,#ffcf57 58%,#8b5a12);',
    '  box-shadow:0 3px 0 rgba(0,0,0,.25),0 0 14px rgba(255,207,87,.32);}',
    '.gs-sub-ico svg{width:27px;height:27px;}',
    '.gs-sub-tag{font-size:10.5px;letter-spacing:.6px;text-transform:uppercase;color:#c4b5ee;font-weight:900;}',
    '.gs-sub-name{font-size:18px;line-height:1.15;font-weight:900;color:#fff2cc;}',
    '.gs-sub-price{margin-left:auto;text-align:right;flex:none;}',
    '.gs-sub-price b{display:block;font-size:22px;line-height:1;color:#ffe9a8;text-shadow:0 2px 0 rgba(0,0,0,.3);}',
    '.gs-sub-price span{display:block;font-size:11px;font-weight:800;color:#cbbdf0;margin-top:2px;}',
    '.gs-sub-perks{display:flex;flex-wrap:wrap;gap:5px;margin:10px 0;}',
    '.gs-sub-perk{display:inline-flex;align-items:center;gap:4px;padding:4px 7px;border-radius:999px;',
    '  background:rgba(0,0,0,.24);border:1px solid rgba(255,255,255,.09);font-size:11.5px;font-weight:800;color:#e6ddff;}',
    '.gs-sub-perk svg{width:13px;height:13px;}',
    '.gs-sub-note{font-size:12px;line-height:1.28;color:#b9c6e2;font-weight:700;margin:0 0 9px;}',
    '.gs-sub-btn{width:100%;min-height:52px;border-radius:14px;font-size:15px;}',

    /* Примечание об оплате */
    '.gs-note{display:flex;align-items:flex-start;gap:8px;margin:0 0 12px;padding:8px 10px;border-radius:14px;',
    '  background:rgba(5,12,24,.28);border:1px solid rgba(255,255,255,.07);',
    '  font-size:12.5px;line-height:1.3;color:#b9c9e4;font-weight:700;}',
    '.gs-note svg{width:22px;height:22px;flex:none;margin-top:1px;}',
    '.gs-note b{color:#dff7ff;}',

    /* Ресурсы за алмазы */
    '.gs-res-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0 0 4px;}',
    '.gs-res-card{position:relative;display:flex;flex-direction:column;gap:5px;padding:9px;border-radius:17px;overflow:hidden;',
    '  border:2px solid rgba(8,16,32,.85);background:linear-gradient(180deg,#30456d,#1c2945);',
    '  box-shadow:0 4px 0 rgba(0,0,0,.26),inset 0 1px 0 rgba(255,255,255,.08);',
    '  transition:transform .14s ease,box-shadow .14s ease;}',
    '.gs-res-card::before{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;',
    '  background:radial-gradient(100% 80% at 50% 0%,var(--rc-glow,rgba(255,255,255,.12)),transparent 68%);}',
    '.gs-res-card > *{position:relative;z-index:1;}',
    '.gs-res-card:hover{transform:translateY(-2px);box-shadow:0 6px 0 rgba(0,0,0,.26),inset 0 1px 0 rgba(255,255,255,.1);}',
    '.gs-res-card.off{filter:saturate(.72);}',
    '.gs-res-card.off .gs-res-amt{opacity:.6;}',
    '.gs-res-card.tone-gold{--rc:#f6c945;--rc-glow:rgba(246,201,69,.24);}',
    '.gs-res-card.tone-elixir{--rc:#4bc8ff;--rc-glow:rgba(75,200,255,.24);}',
    '.gs-res-card.tone-dark{--rc:#a98bff;--rc-glow:rgba(169,139,255,.28);}',
    '.gs-res-top{display:flex;align-items:center;justify-content:space-between;gap:4px;}',
    '.gs-res-ico{width:38px;height:38px;flex:none;border-radius:12px;display:flex;align-items:center;justify-content:center;',
    '  border:1px solid rgba(255,255,255,.1);background:radial-gradient(circle at 35% 30%,rgba(255,255,255,.22),rgba(0,0,0,.25));',
    '  box-shadow:inset 0 2px 6px rgba(0,0,0,.25);}',
    '.gs-res-ico svg{width:25px;height:25px;}',
    '.gs-res-cost{display:inline-flex;align-items:center;gap:2px;padding:3px 5px;border-radius:999px;',
    '  background:rgba(3,10,22,.5);border:1px solid rgba(127,224,255,.2);color:#c9f4ff;font-size:12px;font-weight:900;line-height:1;}',
    '.gs-res-cost svg{width:14px;height:14px;}',
    '.gs-res-amt{margin-top:2px;font-size:18px;line-height:1;font-weight:900;color:var(--rc);text-shadow:0 2px 0 rgba(0,0,0,.3);}',
    '.gs-res-name{margin-top:-2px;font-size:12px;font-weight:900;color:#dbe7fb;line-height:1.1;}',
    '.gs-res-cap{display:flex;align-items:center;justify-content:space-between;gap:3px;font-size:10px;font-weight:800;color:#93a8c9;white-space:nowrap;}',
    '.gs-res-cap b{color:#c9d8ef;font-variant-numeric:tabular-nums;}',
    '.gs-res-bar{height:4px;border-radius:99px;background:rgba(0,0,0,.4);overflow:hidden;}',
    '.gs-res-bar i{display:block;height:100%;border-radius:inherit;background:var(--rc);opacity:.85;}',
    '.gs-res-btn{width:100%;min-height:44px;margin-top:2px;padding:0 4px;border-radius:12px;border-width:2px;',
    '  font-size:12.5px;line-height:1.1;white-space:normal;}',
    '.gs-res-btn svg{width:16px;height:16px;}',

    /* Подарки и бесплатные алмазы */
    '.gs-gift-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin:0 0 4px;}',
    '.gs-gift{position:relative;display:flex;flex-direction:column;gap:6px;padding:10px;border-radius:18px;overflow:hidden;',
    '  border:2px solid rgba(8,16,32,.85);background:linear-gradient(180deg,#2f456f,#1b2844);',
    '  box-shadow:0 4px 0 rgba(0,0,0,.26),inset 0 1px 0 rgba(255,255,255,.08);}',
    '.gs-gift::before{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;',
    '  background:radial-gradient(100% 75% at 50% 0%,var(--gf-glow,rgba(95,214,255,.2)),transparent 68%);}',
    '.gs-gift > *{position:relative;z-index:1;}',
    '.gs-gift[data-tone="green"]{--gf-glow:rgba(84,201,107,.28);}',
    '.gs-gift[data-tone="blue"]{--gf-glow:rgba(127,183,255,.28);}',
    '.gs-gift[data-tone="gold"]{--gf-glow:rgba(246,201,69,.28);}',
    '.gs-gift[data-tone="purple"]{--gf-glow:rgba(122,82,199,.32);}',
    '.gs-gift.off{opacity:.68;filter:saturate(.72);}',
    '.gs-gift.ready{border-color:rgba(140,240,170,.32);}',
    '.gs-gift-head{display:flex;align-items:center;gap:8px;}',
    '.gs-gift-ico{width:42px;height:42px;flex:none;border-radius:13px;display:flex;align-items:center;justify-content:center;',
    '  border:2px solid rgba(0,0,0,.28);box-shadow:0 3px 0 rgba(0,0,0,.2);}',
    '.gs-gift[data-tone="green"] .gs-gift-ico{background:radial-gradient(circle at 35% 28%,#d2ffe0,#48c96c 62%,#1c6a38);}',
    '.gs-gift[data-tone="blue"] .gs-gift-ico{background:radial-gradient(circle at 35% 28%,#e2f1ff,#6aa9f0 62%,#2c5ea6);}',
    '.gs-gift[data-tone="gold"] .gs-gift-ico{background:radial-gradient(circle at 35% 28%,#fff3b8,#f2b83a 62%,#8b5a12);}',
    '.gs-gift[data-tone="purple"] .gs-gift-ico{background:radial-gradient(circle at 35% 28%,#e6d8ff,#8b62d6 62%,#40256f);}',
    '.gs-gift-ico svg{width:27px;height:27px;}',
    '.gs-gift-main{min-width:0;flex:1;}',
    '.gs-gift-name{font-size:15px;line-height:1.1;font-weight:900;color:#edf4ff;}',
    '.gs-gift-sub{margin-top:2px;font-size:11.5px;line-height:1.2;font-weight:700;color:#9fb2d2;}',
    '.gs-gift-reward{display:inline-flex;align-items:center;gap:4px;align-self:flex-start;padding:4px 8px;border-radius:999px;',
    '  background:rgba(3,10,22,.42);border:1px solid rgba(127,224,255,.2);color:#c8f5ff;font-size:15px;font-weight:900;line-height:1;}',
    '.gs-gift-reward svg{width:18px;height:18px;}',
    '.gs-gift-btn{width:100%;min-height:46px;margin-top:auto;padding:0 8px;border-radius:13px;border-width:2px;',
    '  font-size:14px;line-height:1.1;white-space:normal;}',
    '.gs-gift-btn svg{width:18px;height:18px;}',
    '.gs-gift.ready .gs-gift-ico{animation:gs-gift-pulse 2.4s ease-in-out infinite;}',
    /* Ежедневный приз входа: недельный цикл 7 дней */
    '.gs-daily{grid-column:1/-1;}',
    '.gs-dp-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;margin:2px 0 0;}',
    '.gs-dp-cell{min-width:0;padding:4px 1px 3px;border-radius:10px;display:flex;flex-direction:column;',
    '  align-items:center;justify-content:center;gap:1px;background:rgba(3,10,22,.42);',
    '  border:1.5px solid rgba(255,255,255,.08);color:#9fb2d2;line-height:1;overflow:hidden;}',
    '.gs-dp-day{font-size:8.5px;font-weight:900;color:#8fa6c8;letter-spacing:.2px;}',
    '.gs-dp-gems{display:inline-flex;align-items:center;justify-content:center;gap:1px;font-size:11px;font-weight:900;color:#c8f5ff;}',
    '.gs-dp-gems svg{width:10px;height:10px;flex:none;}',
    '.gs-dp-pct{font-style:normal;font-size:8.5px;line-height:1;font-weight:900;color:#ffcf57;white-space:nowrap;}',
    '.gs-dp-cell.done{background:linear-gradient(180deg,rgba(84,201,107,.38),rgba(32,100,52,.34));',
    '  border-color:rgba(140,240,170,.45);color:#d8ffe2;}',
    '.gs-dp-cell.done .gs-dp-day{color:#c8f7d2;}',
    '.gs-dp-cell.done .gs-dp-gems{color:#e9fff0;}',
    '.gs-dp-cell.now{border-color:rgba(255,207,87,.75);color:#fff3c2;',
    '  box-shadow:0 0 0 1px rgba(255,207,87,.25),0 0 10px rgba(255,207,87,.22);}',
    '.gs-dp-cell.now .gs-dp-day{color:#ffe9a8;}',
    '.gs-dp-cell.day7{border-style:dashed;}',
    '.gs-dp-meta{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;',
    '  font-size:10.5px;line-height:1.25;font-weight:800;color:#9fb2d2;}',
    '.gs-dp-reset{color:#ffcf9a;}',
    '.gs-dp-got{padding:5px 8px;border-radius:10px;background:rgba(84,201,107,.14);',
    '  border:1px solid rgba(140,240,170,.32);color:#d8ffe2;font-size:11px;line-height:1.25;font-weight:800;}',
    '.gs-gift-note{display:flex;align-items:center;gap:9px;padding:11px;border-radius:18px;border:2px dashed rgba(127,224,255,.22);',
    '  background:rgba(5,12,24,.24);font-size:12.5px;line-height:1.3;font-weight:700;color:#b9c9e4;}',
    '.gs-gift-note svg{width:28px;height:28px;flex:none;}',
    '@keyframes gs-gift-pulse{0%,100%{transform:scale(1);filter:brightness(1);}50%{transform:scale(1.06);filter:brightness(1.14);}}',

    /* Бригады */
    '.gs-builder-card{position:relative;display:flex;flex-direction:column;gap:0;margin:0 0 8px;padding:12px;border-radius:20px;overflow:hidden;',
    '  border:2px solid rgba(127,183,255,.34);',
    '  background:radial-gradient(100% 120% at 0% 0%,rgba(127,183,255,.22),transparent 56%),',
    '    linear-gradient(180deg,#304a78,#1c2a49);',
    '  box-shadow:0 4px 0 rgba(0,0,0,.28),inset 0 1px 0 rgba(255,255,255,.09);}',
    '.gs-builder-head{display:flex;align-items:center;gap:10px;}',
    '.gs-builder-ico{width:48px;height:48px;flex:none;border-radius:15px;display:flex;align-items:center;justify-content:center;',
    '  border:2px solid #4f2e0b;background:radial-gradient(circle at 35% 28%,#ffe9b8,#d5933c 60%,#7b4915);',
    '  box-shadow:0 3px 0 rgba(0,0,0,.25);}',
    '.gs-builder-ico svg{width:28px;height:28px;}',
    '.gs-builder-main{min-width:0;flex:1;}',
    '.gs-builder-top{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:17px;font-weight:900;color:#f1f7ff;}',
    '.gs-builder-top b{padding:2px 8px;border-radius:999px;background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.1);',
    '  font-size:15px;line-height:1.1;color:#bfe3ff;white-space:nowrap;}',
    '.gs-builder-sub{margin-top:2px;font-size:12px;line-height:1.25;font-weight:700;color:#a8bbd9;}',
    '.gs-builder-pips{display:flex;gap:6px;margin:10px 0 8px;}',
    '.gs-pip{flex:1;height:9px;border-radius:99px;background:rgba(3,10,22,.45);border:1px solid rgba(255,255,255,.08);overflow:hidden;}',
    '.gs-pip.on{background:linear-gradient(180deg,#ffe08a,#f2a72d);border-color:rgba(0,0,0,.3);box-shadow:0 0 8px rgba(255,207,87,.25);}',
    '.gs-pip.on.free{background:linear-gradient(180deg,#a8ffc1,#3fc760);box-shadow:0 0 8px rgba(84,201,107,.35);}',
    '.gs-builder-info{margin-bottom:9px;padding:7px 9px;border-radius:12px;background:rgba(3,10,22,.22);',
    '  font-size:12.5px;line-height:1.28;font-weight:700;color:#c6d6ef;}',
    '.gs-builder-info b{color:#ffe9a8;}',
    '.gs-builder-btn{width:100%;min-height:52px;padding:0 12px;border-radius:14px;font-size:15px;}',

    /* HUD: лёгкое свечение новой иконки алмаза */
    '#hud .hud-gem .hbar-ic svg{filter:drop-shadow(0 0 3px rgba(160,240,255,.65));}',

    /* Мобильная адаптация */
    '@media (max-width:430px){',
    '  .gs-hero{gap:11px;padding:11px 12px 10px;margin-bottom:10px;}',
    '  .gs-hero-gem{width:64px;height:64px;}',
    '  .gs-hero-gem > svg{width:55px;height:55px;}',
    '  .gs-hero-val b{font-size:34px;}',
    '  .gs-hero-hint{font-size:11px;}',
    '  .gs-pack-grid{gap:8px;}',
    '  .gs-pack{padding:9px 8px 10px;border-radius:17px;}',
    '  .gs-pack-eyebrow{font-size:9.5px;}',
    '  .gs-pack-amt b{font-size:24px;}',
    '  .gs-pack-amt span{font-size:11px;}',
    '  .gs-gem-orb{width:56px;height:56px;}',
    '  .gs-gem-orb svg{width:41px;height:41px;}',
    '  .gs-rate-top{font-size:10px;}',
    '  .gs-buy-main{font-size:15px;}',
    '  .gs-buy-sub{font-size:11px;}',
    '  .gs-res-grid{gap:6px;}',
    '  .gs-res-card{padding:7px;border-radius:14px;}',
    '  .gs-res-ico{width:32px;height:32px;border-radius:10px;}',
    '  .gs-res-ico svg{width:21px;height:21px;}',
    '  .gs-res-cost{font-size:10.5px;padding:2px 4px;}',
    '  .gs-res-cost svg{width:12px;height:12px;}',
    '  .gs-res-amt{font-size:15px;}',
    '  .gs-res-name{font-size:11px;}',
    '  .gs-res-cap{font-size:9px;}',
    '  .gs-res-btn{min-height:42px;font-size:11.5px;}',
    '  .gs-gift-grid{gap:7px;}',
    '  .gs-gift{padding:8px;border-radius:15px;}',
    '  .gs-gift-ico{width:36px;height:36px;border-radius:11px;}',
    '  .gs-gift-ico svg{width:23px;height:23px;}',
    '  .gs-gift-name{font-size:13.5px;}',
    '  .gs-gift-sub{font-size:10.5px;}',
    '  .gs-dp-grid{gap:3px;}',
    '  .gs-dp-cell{padding:3px 0 2px;border-radius:8px;}',
    '  .gs-dp-day,.gs-dp-pct{font-size:8px;}',
    '  .gs-dp-gems{font-size:10px;}',
    '  .gs-dp-gems svg{width:9px;height:9px;}',
    '  .gs-dp-meta{font-size:9.5px;gap:4px;}',
    '  .gs-dp-got{font-size:10.5px;padding:4px 6px;}',
    '  .gs-sub-head{flex-wrap:wrap;}',
    '  .gs-sub-price{margin-left:0;text-align:left;}',
    '}',
    '@media (prefers-reduced-motion:reduce){',
    '  .gs-hero-gem > svg,.gs-hero-gem::before,.gs-spark,.gs-gift.ready .gs-gift-ico,',
    '  .gs-pack.is-hit .gs-buy:not(:disabled),.gs-pack.is-best .gs-buy:not(:disabled),.gs-pack.is-starter .gs-buy:not(:disabled){animation:none;}',
    '  .gs-pack,.gs-buy,.gs-res-card{transition:none;}',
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

  function secHTML(iconId, title, sub) {
    return [
      '<div class="gs-sec">',
      '  <span class="gs-sec-ico" aria-hidden="true">' + icon(iconId) + '</span>',
      '  <span class="gs-sec-txt"><span>' + esc(title) + '</span>' +
        (sub ? '<span class="gs-sec-sub">' + esc(sub) + '</span>' : '') + '</span>',
      '</div>'
    ].join('');
  }

  function heroHTML(gems) {
    return [
      '<div class="gs-hero">',
      '  <div class="gs-hero-gem" aria-hidden="true">',
      '    ' + icon('#i-gem'),
      '    <i class="gs-spark s1"></i><i class="gs-spark s2"></i><i class="gs-spark s3"></i>',
      '  </div>',
      '  <div class="gs-hero-info">',
      '    <div class="gs-hero-label">На балансе</div>',
      '    <div class="gs-hero-val"><b>' + fmt(gems) + '</b><span>' + gemWord(gems) + '</span></div>',
      '    <div class="gs-hero-hint">1 алмаз = 1 минута ускорения стройки</div>',
      '  </div>',
      '</div>'
    ].join('');
  }

  /* ---------- покупка за голоса / рубли ---------- */

  function packCards() {
    const state = purchaseState();
    /* В ВК до подключения платежей и на сайте без эквайринга не показываем
       неработающие кнопки (правила ВК 2.3.6, 4.1.3). */
    if (state !== 'ready' && state !== 'web') return '';
    if (isPayBlocked(state)) return '';
    const web = state === 'web';
    const bestId = bestValuePackId(web);

    return GEM_PACKS.map(function (p) {
      const value = packValuePct(p, web);
      /* Честные метки: «Выгодно» — только реально лучший курс алмазов;
         фиктивных скидок и меток «один раз» в каталоге нет. */
      const isBest = p.id === bestId;
      const badge = isBest ? '<span class="gs-badge best">Выгодно</span>' : '';
      const cls = [
        'gs-pack',
        'tone-' + p.tone,
        isBest ? 'is-best' : ''
      ].filter(Boolean).join(' ');
      const label = priceLabel(p, web);
      const title = web
        ? 'Оплатить ' + label + ' картой или СБП'
        : 'Оплатить ' + label + ' ВКонтакте';

      return [
        '<div class="' + cls + '">',
        '  <div class="gs-pack-top">' + badge + '</div>',
        '  <div class="gs-pack-art" aria-hidden="true"><div class="gs-gem-orb">' + icon('#i-gem') + '</div></div>',
        '  <div class="gs-pack-eyebrow">' + esc(p.title) + '</div>',
        '  <div class="gs-pack-amt"><b>' + fmtBig(p.gems) + '</b><span>' + gemWord(p.gems) + '</span></div>',
        '  <div class="gs-rate">',
        '    <div class="gs-rate-top"><span>' + esc(rateLabel(p, web)) + '</span></div>',
        '    <div class="gs-rate-bar"><i style="width:' + value + '%"></i></div>',
        '  </div>',
        '  <button type="button" class="btn gs-buy btn-green" data-act="buy" data-item="' + esc(p.id) + '"' +
          ' data-title-on="' + esc(title) + '" data-title-off="Сначала подтвердите согласие"' +
          (payConsent ? '' : ' disabled') + ' title="' + esc(payConsent ? title : 'Сначала подтвердите согласие') + '">',
        '    <span class="gs-buy-main">' + icon('#i-gem') + '<span>Купить</span></span>',
        '    <span class="gs-buy-sub">' + esc(label) + '</span>',
        '  </button>',
        '</div>'
      ].join('');
    }).join('');
  }

  function starterBannerHTML() {
    const state = purchaseState();
    if (state !== 'ready' && state !== 'web') return '';
    if (isPayBlocked(state)) return '';
    const web = state === 'web';
    const pack = GEM_PACKS.filter(function (p) { return p.starter; })[0] || GEM_PACKS[1];
    if (!pack) return '';
    return [
      '<div class="gs-starter">',
      '  <div class="gs-starter-ico" aria-hidden="true">' + icon('#i-star') + '</div>',
      '  <div>',
      '    <b>Набор для старта</b>',
      '    <span>' + fmtBig(pack.gems) + ' ' + gemWord(pack.gems) + ' за ' + esc(priceLabel(pack, web)) +
        ' — удобно начать: хватит на ускорения, ресурсы и апгрейды.</span>',
      '  </div>',
      '</div>'
    ].join('');
  }

  /* ---------- подписка (только web-оплата) ---------- */
  function subscriptionCard() {
    /* В ВК подписки нет: карточка показывается только на сайте с
       включённой web-оплатой. */
    if (purchaseState() !== 'web') return '';
    if (isPayBlocked('web')) return '';
    let sub = null;
    try { sub = Sky.Platform && Sky.Platform.webSubscription; } catch (e) { sub = null; }
    const active = !!(sub && sub.active);
    const next = active ? fmtDate(sub.next_payment) : '';

    let btn, note;
    if (active) {
      btn = buttonHTML({
        label: 'Отменить подписку', act: 'sub-cancel', enabled: true,
        kind: 'btn-dark', cls: 'gs-sub-btn', icon: '#i-x'
      });
      note = next && next !== '—'
        ? '249 ₽/мес, автопродление включено. Следующее списание: ' + next + '.'
        : '249 ₽/мес, автопродление включено. Дата следующего списания уточняется.';
    } else {
      btn = buttonHTML({
        label: 'Оформить за ' + SUB.rub + ' ₽/мес', act: 'sub', item: SUB.id,
        enabled: payConsent, kind: 'btn-green', cls: 'gs-sub-btn',
        icon: '#i-star'
      });
      note = 'Автопродление: спишем через месяц после оформления. Отменить можно в любой момент.';
    }

    return [
      '<div class="gs-sub' + (active ? ' active' : '') + '">',
      '  <div class="gs-sub-head">',
      '    <div class="gs-sub-ico" aria-hidden="true">' + icon('#i-star') + '</div>',
      '    <div>',
      '      <div class="gs-sub-tag">' + (active ? 'Подписка активна' : 'Подписка') + '</div>',
      '      <div class="gs-sub-name">' + esc(SUB.name) + '</div>',
      '    </div>',
      '    <div class="gs-sub-price"><b>' + SUB.rub + ' ₽</b><span>в месяц</span></div>',
      '  </div>',
      '  <div class="gs-sub-perks">',
      '    <span class="gs-sub-perk">' + icon('#i-gem') + '+' + SUB.gemsNow + ' сразу</span>',
      '    <span class="gs-sub-perk">' + icon('#i-gem') + '+' + SUB.gemsMonth + ' каждый месяц</span>',
      '    <span class="gs-sub-perk">' + icon('#i-check') + 'автопродление</span>',
      '  </div>',
      '  <div class="gs-sub-note">' + esc(note) + '</div>',
      '  ' + btn,
      '</div>'
    ].join('');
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
      const noStore = cap <= 0;
      const full = !noStore && free <= 0;
      const poor = !noStore && !full && gems < cost;
      const havePct = cap > 0 ? Math.max(0, Math.min(100, Math.round(have / cap * 100))) : 0;

      let label, kind, enabled;
      if (noStore) {
        label = 'Нет склада';
        kind = 'btn-dark'; enabled = false;
      } else if (full) {
        label = 'Склады полны';
        kind = 'btn-dark'; enabled = false;
      } else if (poor) {
        label = 'Не хватает ' + fmt(cost - gems);
        kind = 'btn-dark'; enabled = false;
      } else {
        label = 'Купить · ' + fmt(cost);
        kind = 'btn-green'; enabled = true;
      }

      const sub = noStore
        ? 'Построй хранилище'
        : (full
          ? 'Освободи место на складе'
          : (added < o.amount
            ? 'Свободно ' + fmtBig(added)
            : fmt(cost) + ' ' + gemWord(cost)));

      return [
        '<div class="gs-res-card tone-' + o.tone + (noStore || full || poor ? ' off' : '') + '">',
        '  <div class="gs-res-top">',
        '    <div class="gs-res-ico" aria-hidden="true">' + icon(o.icon) + '</div>',
        '    <div class="gs-res-cost" title="Стоимость">' + icon('#i-gem') + '<b>' + fmt(cost) + '</b></div>',
        '  </div>',
        '  <div class="gs-res-amt">+' + fmtBig(added) + '</div>',
        '  <div class="gs-res-name">' + esc(o.name) + '</div>',
        '  <div class="gs-res-cap"><span>Склад</span><b>' + fmtShort(have) + ' / ' + fmtShort(cap) + '</b></div>',
        '  <div class="gs-res-bar" aria-hidden="true"><i style="width:' + havePct + '%"></i></div>',
        '  <div class="gs-res-sub" style="font-size:11px;line-height:1.2;color:#93a8c9;font-weight:700;">' + esc(sub) + '</div>',
        '  ' + buttonHTML({
          label: label, act: 'res', cur: o.cur, amount: o.amount,
          enabled: enabled, kind: kind, cls: 'gs-res-btn',
          icon: (noStore || full) ? '#i-lock' : '#i-gem'
        }),
        '</div>'
      ].join('');
    }).join('');
  }

  /* ---------- подарки и бесплатные алмазы ---------- */
  function giftCardHTML(o) {
    return [
      '<div class="gs-gift' + (o.ready ? ' ready' : '') + (o.off ? ' off' : '') + '"' +
        (o.tone ? ' data-tone="' + o.tone + '"' : '') + '>',
      '  <div class="gs-gift-head">',
      '    <div class="gs-gift-ico" aria-hidden="true">' + icon(o.icon) + '</div>',
      '    <div class="gs-gift-main">',
      '      <div class="gs-gift-name">' + esc(o.name) + '</div>',
      '      <div class="gs-gift-sub">' + esc(o.sub) + '</div>',
      '    </div>',
      '  </div>',
      (o.reward != null
        ? '  <div class="gs-gift-reward">' + icon('#i-gem') + '<b>+' + o.reward + '</b></div>'
        : ''),
      '  ' + o.btn,
      '</div>'
    ].join('');
  }

  const DAILY_PRIZE_DAYS = [
    { day: 1, gems: 1, goldPct: 5, elixirPct: 5 },
    { day: 2, gems: 1, goldPct: 6, elixirPct: 6 },
    { day: 3, gems: 2, goldPct: 8, elixirPct: 8 },
    { day: 4, gems: 3, goldPct: 10, elixirPct: 10 },
    { day: 5, gems: 4, goldPct: 11, elixirPct: 11 },
    { day: 6, gems: 7, goldPct: 13, elixirPct: 13 },
    { day: 7, gems: 10, goldPct: 15, elixirPct: 15 }
  ];

  function economyNowMs() {
    try {
      if (Sky.Economy && typeof Sky.Economy.now === 'function') {
        const n = Number(Sky.Economy.now());
        if (Number.isFinite(n)) return n;
      }
    } catch (e) { /* ignore */ }
    return Date.now();
  }

  function nextMskMidnightMs(nowMs) {
    const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : economyNowMs();
    const dayStart = Math.floor((now + 3 * HOUR) / (24 * HOUR)) * (24 * HOUR) - 3 * HOUR;
    return dayStart + 24 * HOUR;
  }

  /* Дедлайн в шкале локального Date.now() для общего таймера кнопок. */
  function localDeadline(mskDeadline) {
    if (!Number.isFinite(Number(mskDeadline)) || Number(mskDeadline) <= 0) return 0;
    const offset = economyNowMs() - Date.now();
    return Number(mskDeadline) - offset;
  }

  function dailyPrizeInfo() {
    try {
      if (Sky.Retention && typeof Sky.Retention.dailyPrizeInfo === 'function') {
        const info = Sky.Retention.dailyPrizeInfo();
        if (info && typeof info === 'object') return info;
      }
    } catch (e) { /* ignore */ }
    try {
      const S = Sky.State;
      if (S && typeof S.dailyPrizePlan === 'function') return S.dailyPrizePlan();
    } catch (e) { /* ignore */ }
    return {
      claimedToday: false, cycleDay: 1, completedDays: 0, day: 1, nextDay: 1,
      reset: false, goldPct: 5, elixirPct: 5,
      reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 0 },
      nextReward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 0 },
      lastReward: null, nextMidnight: nextMskMidnightMs()
    };
  }

  function dailyCardHTML(info, dailyReady, dailyUntil, dailyBtn) {
    const claimed = !!info.claimedToday;
    const cycleDay = Math.max(1, Math.min(7,
      Math.floor(Number(info.cycleDay) || Number(info.day) || Number(info.nextDay) || 1)));
    const nextDay = Math.max(1, Math.min(7, Math.floor(Number(info.nextDay) || 1)));
    const currentDay = claimed
      ? Math.max(1, Math.min(7, Math.floor(Number(info.day) || cycleDay)))
      : nextDay;
    const completed = claimed ? cycleDay : Math.max(0, nextDay - 1);
    const reward = info.reward || (claimed ? info.lastReward : info.nextReward) ||
      { gems: 1, gold: 0, elixir: 0 };
    const rewardGems = Math.max(0, Number(reward.gems) || 0);
    const curDef = DAILY_PRIZE_DAYS[currentDay - 1] || DAILY_PRIZE_DAYS[0];
    const pct = Number(curDef.goldPct) || 5;

    let cells = '';
    for (let i = 1; i <= 7; i++) {
      const def = DAILY_PRIZE_DAYS[i - 1];
      const done = i <= completed;
      const current = i === currentDay;
      const cls = 'gs-dp-cell' + (done ? ' done' : '') +
        (current ? ' now' : '') + (i === 7 ? ' day7' : '');
      const dayLabel = 'День ' + i + ': +' + def.gems + ' ' + gemWord(def.gems) +
        ', +' + def.goldPct + '% золота и +' + def.elixirPct + '% эфира от склада';
      cells += '<span class="' + cls + '" title="' + esc(dayLabel) +
        '" aria-label="' + esc(dayLabel) + '">' +
        '<b class="gs-dp-day">Д' + i + '</b>' +
        '<span class="gs-dp-gems">' + icon('#i-gem') + '<b>' + def.gems + '</b></span>' +
        '<i class="gs-dp-pct">' + def.goldPct + '%</i></span>';
    }

    const sub = claimed
      ? ('Сегодня уже получено · день ' + cycleDay + ' из 7')
      : (dailyReady
        ? ('День ' + nextDay + ' из 7 · заходи каждый день')
        : ('День ' + cycleDay + ' из 7'));

    let gotHtml = '';
    if (claimed) {
      const got = info.lastReward || info.reward || {};
      const g = Math.max(0, Math.floor(Number(got.gems) || 0));
      const gold = Math.max(0, Math.floor(Number(got.gold) || 0));
      const elixir = Math.max(0, Math.floor(Number(got.elixir) || 0));
      const gotText = 'Получено: +' + g + ' ' + gemWord(g) +
        ' · +' + fmtBig(gold) + ' золота · +' + fmtBig(elixir) + ' эфира';
      gotHtml = '  <div class="gs-dp-got">' + esc(gotText) + '</div>\n';
    }

    const ariaSeries = 'Подарок дня: ' + completed + ' из 7, ' +
      (claimed ? 'сегодня получен день ' + currentDay : 'следующий день ' + nextDay);
    return [
      '<div class="gs-gift gs-daily' + (dailyReady ? ' ready' : ' off') + '" data-tone="green">',
      '  <div class="gs-gift-head">',
      '    <div class="gs-gift-ico" aria-hidden="true">' + icon('#i-star') + '</div>',
      '    <div class="gs-gift-main">',
      '      <div class="gs-gift-name">Подарок дня</div>',
      '      <div class="gs-gift-sub">' + esc(sub) + '</div>',
      '    </div>',
      '    <div class="gs-gift-reward">' + icon('#i-gem') + '<b>+' + rewardGems + '</b></div>',
      '  </div>',
      '  <div class="gs-dp-grid" role="img" aria-label="' + esc(ariaSeries) + '">' + cells + '</div>',
      '  <div class="gs-dp-meta">',
      '    <span>Золото и эфир: ' + pct + '% от склада</span>',
      '    <span class="gs-dp-reset">Пропустил день — неделя начнётся заново</span>',
      '  </div>',
      gotHtml + '  ' + dailyBtn,
      '</div>'
    ].join('');
  }

  let buying = false;
  let dailyBusy = false;

  function finishDailyClaim(res, panel, S) {
    if (!res || !res.ok) {
      if (res && res.already) {
        sfx('click');
      } else {
        toast((res && res.error) || 'Не сейчас', 'bad', '#i-clock');
      }
      rerender(panel);
      return;
    }
    if (!res.already) {
      const rw = (res && res.reward && typeof res.reward === 'object') ? res.reward : {};
      const gems = Math.max(0, Number(res.gems != null ? res.gems : rw.gems) || 0);
      const gold = Math.max(0, Number(res.gold != null ? res.gold : rw.gold) || 0);
      const elixir = Math.max(0, Number(res.elixir != null ? res.elixir : rw.elixir) || 0);
      sfx('coin');
      let msg = '+' + gems + ' ' + gemWord(gems) +
        ' · +' + fmtBig(gold) + ' золота · +' + fmtBig(elixir) + ' эфира';
      if (res.day) msg = 'День ' + res.day + ': ' + msg;
      toast(msg, 'gem', '#i-gem');
      if (UI.refresh) { try { UI.refresh(); } catch (e) { /* ignore */ } }
    } else {
      sfx('click');
    }
    rerender(panel);
  }

  function claimDailyFlow(panel, S) {
    if (dailyBusy) return;
    let r;
    try {
      r = (Sky.Retention && typeof Sky.Retention.claimDailyGift === 'function')
        ? Sky.Retention.claimDailyGift() : S.claimDaily();
    } catch (e) {
      try { r = S.claimDaily(); } catch (e2) { r = { ok: false, error: 'Не сейчас' }; }
    }
    if (r && typeof r.then === 'function') {
      dailyBusy = true;
      r.then(function (res) {
        dailyBusy = false;
        finishDailyClaim(res, panel, S);
      }, function () {
        dailyBusy = false;
        toast('Не сейчас', 'bad', '#i-x');
        rerender(panel);
      });
      return;
    }
    finishDailyClaim(r, panel, S);
  }

  /* Web-оплата: сервер создаёт ссылку Prodamus, браузер уходит на оплату.
     Алмазы начислит сервер после webhook, при возврате на /?paid=1. */
  function buyWeb(item, panel) {
    const P = Sky.Platform;
    if (buying) return;
    if (isPayBlocked('web')) { toast('Покупки временно недоступны', 'bad', '#i-lock'); return; }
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
    if (isPayBlocked()) { toast('Покупки временно недоступны', 'bad', '#i-lock'); return; }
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
    if (kind === 'ad' && adRemaining(game()) <= 0) {
      toast('На сегодня реклама закончилась', 'bad', '#i-clock');
      rerender(panel);
      return;
    }
    busy = true;

    const done = function (ok) {
      busy = false;
      const g = game();
      if (!ok) { toast('Реклама не загрузилась', 'bad'); rerender(panel); return; }
      if (!g) return;
      const S = Sky.State;
      if (kind === 'ad') {
        const r = S.claimAd();
        if (!r.ok) {
          toast(r.error || (adRemaining(g) <= 0 ? 'На сегодня реклама закончилась' : 'Не сейчас'),
            'bad', '#i-clock');
          rerender(panel);
          return;
        }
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
    // В ВК документов сайта нет: действуют стандартные документы ВКонтакте.
    if (isVk()) return;
    if (UI.openDocuments) { UI.openDocuments(); return; }
    try { window.open('legal.html', '_blank', 'noopener'); }
    catch (e) { window.location.href = 'legal.html'; }
  }

  function shopConsentHTML() {
    // В ВК отдельный чекбокс с офертой/политикой не нужен: покупка идёт
    // через окно ВКонтакте, там же игрок принимает правила платформы.
    if (isVk()) return '';
    const legal = '<a href="legal.html#offer" target="_blank" rel="noopener">Оферта</a>' +
        '<a href="legal.html#privacy" target="_blank" rel="noopener">Политика</a>' +
        '<a href="legal.html#payment" target="_blank" rel="noopener">Оплата и возврат</a>';
    return [
      '<label class="gs-consent">',
      '  <input type="checkbox" data-pay-consent' + (payConsent ? ' checked' : '') + '>',
      '  <span>Принимаю оферту и политику, мне 12+ или есть согласие родителей</span>',
      '</label>',
      '<div class="gs-consent-hint"' + (payConsent ? ' hidden' : '') +
        '>Отметьте галочку — после этого кнопки покупки станут активными.</div>',
      '<div class="gs-legal">' + legal + '</div>'
    ].join('');
  }

  /* ---------- экран ---------- */
  UI.openGems = function (keepConsent) {
    if (!UI.modal) return;
    if (!keepConsent) payConsent = isVk();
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
    const thDef = Sky.Data && Sky.Data.buildings && Sky.Data.buildings.citadel;
    const thName = (thDef && thDef.name) || 'Цитадель';

    /* подарок дня: недельный цикл 7 дней, один клейм в московские сутки */
    const dailyInfo = dailyPrizeInfo();
    const dailyReady = (S && typeof S.dailyAvailable === 'function')
      ? !!S.dailyAvailable()
      : !dailyInfo.claimedToday;
    const dailyDeadlineMsk = (dailyInfo && Number(dailyInfo.nextMidnight) > 0)
      ? Number(dailyInfo.nextMidnight) : nextMskMidnightMs();
    const dailyUntil = dailyReady ? 0 : localDeadline(dailyDeadlineMsk);
    const localNow = Date.now();
    const dailyBtn = dailyReady
      ? buttonHTML({ label: 'Забрать', icon: '#i-gem', act: 'daily', enabled: true, kind: 'btn-green', cls: 'gs-gift-btn' })
      : buttonHTML({
        until: dailyUntil > localNow ? dailyUntil : localNow + 1000,
        enabled: false, kind: 'btn-dark', icon: '#i-clock', cls: 'gs-gift-btn'
      });
    const dailyCard = dailyCardHTML(dailyInfo, dailyReady, dailyUntil, dailyBtn);

    /* реклама +1: кулдаун claimAd — час, дневной лимит 5 показов */
    const adLeft = adRemaining(g);
    const adUntil = (g.lastAd || 0) + HOUR;
    const adAvailableNow = ads && (S.adAvailable
      ? !!S.adAvailable()
      : (now - (g.lastAd || 0) >= HOUR));
    const adBlockedDay = ads && (adLeft <= 0 || (!adAvailableNow && adUntil <= now));
    const adReady = ads && !adBlockedDay && adAvailableNow && adLeft > 0;
    let adBtn, adSub, adReward = 1;
    if (adBlockedDay) {
      adSub = 'На сегодня реклама закончилась';
      adReward = null;
      adBtn = buttonHTML({
        label: 'Лимит на сегодня', icon: '#i-clock', enabled: false,
        kind: 'btn-dark', cls: 'gs-gift-btn'
      });
    } else if (adLeft > 0) {
      adSub = 'Короткое видео · осталось ' + adLeft + ' из ' + AD_DAILY_LIMIT;
      if (adReady) {
        adBtn = buttonHTML({
          label: 'Смотреть · ' + adLeft + '/' + AD_DAILY_LIMIT, icon: '#i-gem', act: 'ad',
          enabled: true, kind: 'btn-primary', cls: 'gs-gift-btn'
        });
      } else {
        adBtn = buttonHTML({
          until: adUntil, enabled: false, kind: 'btn-dark', icon: '#i-clock', cls: 'gs-gift-btn'
        });
      }
    } else {
      adSub = 'На сегодня реклама закончилась';
      adReward = null;
      adBtn = buttonHTML({
        label: 'Лимит на сегодня', icon: '#i-clock', enabled: false,
        kind: 'btn-dark', cls: 'gs-gift-btn'
      });
    }
    const adCard = ads ? giftCardHTML({
      icon: '#i-people', tone: 'blue', name: 'Реклама',
      reward: adReward, ready: adReady, off: adBlockedDay,
      sub: adSub,
      btn: adBtn
    }) : '';

    /* сундуки за рекламу */
    const st = shop(g, false);
    const smallUntil = st.adAt.small || 0;
    const bigUntil = st.adAt.big || 0;
    const smallReady = ads && now >= smallUntil;
    const bigReady = ads && now >= bigUntil;

    let smallBtn;
    if (smallReady) smallBtn = buttonHTML({ label: 'Открыть', icon: '#i-gold', act: 'small', enabled: true, kind: 'btn-primary', cls: 'gs-gift-btn' });
    else smallBtn = buttonHTML({ until: smallUntil, enabled: false, kind: 'btn-dark', icon: '#i-clock', cls: 'gs-gift-btn' });

    let bigBtn;
    if (bigReady) bigBtn = buttonHTML({ label: 'Открыть', icon: '#i-dark', act: 'big', enabled: true, kind: 'btn-primary', cls: 'gs-gift-btn' });
    else bigBtn = buttonHTML({ until: bigUntil, enabled: false, kind: 'btn-dark', icon: '#i-clock', cls: 'gs-gift-btn' });

    const smallCard = ads ? giftCardHTML({
      icon: '#i-gold', tone: 'gold', name: 'Сундук',
      reward: 2, ready: smallReady,
      sub: 'Перезарядка 1 час',
      btn: smallBtn
    }) : '';
    const bigCard = ads ? giftCardHTML({
      icon: '#i-dark', tone: 'purple', name: 'Большой сундук',
      reward: 4, ready: bigReady,
      sub: 'Перезарядка 4 часа',
      btn: bigBtn
    }) : '';
    const giftNote = ads ? '' : [
      '<div class="gs-gift-note">' + icon('#i-gem') +
        '<span>Реклама на этом устройстве недоступна. Заходи за подарком дня и выполняй задания — алмазы можно получать бесплатно.</span></div>'
    ].join('');

    /* бригады */
    let builderBtn;
    let builderInfo;
    if (total >= maxB) {
      builderBtn = buttonHTML({ label: 'Все наняты', icon: '#i-check', enabled: false, kind: 'btn-dark', cls: 'gs-builder-btn' });
      builderInfo = 'Все бригады наняты — можно вести больше строек одновременно.';
    } else {
      const gate = S.builderGateTH ? S.builderGateTH() : 5;
      if (th < gate) {
        builderBtn = buttonHTML({ label: thName + ' ' + gate, icon: '#i-lock', enabled: false, kind: 'btn-dark', cls: 'gs-builder-btn' });
        builderInfo = 'Следующая бригада откроется, когда <b>' + esc(thName) + '</b> достигнет <b>ур. ' + gate +
          '</b> (сейчас ур. ' + th + ').';
      } else {
        const price = S.builderPrice ? S.builderPrice() : 0;
        const afford = S.canAfford ? S.canAfford(price, 'gems') : false;
        builderBtn = buttonHTML({
          label: 'Нанять · ' + price + ' ' + gemWord(price), icon: '#i-gem', act: 'builder',
          enabled: afford, kind: afford ? 'btn-green' : 'btn-dark', cls: 'gs-builder-btn'
        });
        builderInfo = 'Следующая бригада — <b>' + price + ' ' + gemWord(price) + '</b>. +1 рабочая сила для строек и апгрейдов.' +
          (afford ? '' : ' Не хватает <b>' + (price - gems) + ' ' + gemWord(price - gems) + '</b>.');
      }
    }
    const pips = [];
    for (let i = 0; i < maxB; i++) {
      const owned = i < total;
      const free = owned && i < freeB;
      pips.push('<i class="gs-pip' + (owned ? ' on' : '') + (free ? ' free' : '') + '"></i>');
    }
    const builderCard = [
      '<div class="gs-builder-card">',
      '  <div class="gs-builder-head">',
      '    <div class="gs-builder-ico" aria-hidden="true">' + icon('#i-hammer') + '</div>',
      '    <div class="gs-builder-main">',
      '      <div class="gs-builder-top"><span>Бригады</span><b>' + total + ' / ' + maxB + '</b></div>',
      '      <div class="gs-builder-sub">Свободно сейчас: ' + freeB + ' из ' + total + '. Больше бригад — быстрее стройка.</div>',
      '    </div>',
      '  </div>',
      '  <div class="gs-builder-pips" aria-hidden="true">' + pips.join('') + '</div>',
      '  <div class="gs-builder-info">' + builderInfo + '</div>',
      '  ' + builderBtn,
      '</div>'
    ].join('');

    const shopCards = packCards();
    const subCard = subscriptionCard();
    const payBlocked = isPayBlocked();
    const payOffNote = payBlocked
      ? '  <div class="gs-note gs-pay-off">' + icon('#i-lock') +
        '<span>Покупки временно недоступны. Заходи позже — бесплатные алмазы, подарок дня и задания остаются доступны.</span></div>'
      : '';
    const shopSection = (shopCards || payOffNote) ? [
      secHTML('#i-gem', 'Пополнить запас',
        payBlocked
          ? 'Покупки временно недоступны'
          : (purchaseState() === 'web'
            ? 'Картой или СБП · алмазы придут после оплаты'
            : 'За голоса ВКонтакте · алмазы придут после подтверждения')),
      payBlocked ? '' : starterBannerHTML(),
      payBlocked ? '' : shopConsentHTML(),
      '  <div class="gs-pack-grid">' + shopCards + '</div>',
      subCard,
      payOffNote,
      shopCards ? ('  <div class="gs-note">' + icon('#i-check') +
        '<span>' + (purchaseState() === 'web'
          ? 'Оплата картой или СБП через Prodamus. Алмазы — виртуальная ценность; возврат денег — по закону и правилам игры. 12+, нужно согласие родителей.'
          : 'Покупка за голоса ВКонтакте. Алмазы — виртуальная ценность; возврат — по закону и правилам игры. Нужно согласие родителей.') +
        '</span></div>') : ''
    ].join('') : '';

    const body = [
      '<div class="gs-body">',
      heroHTML(gems),
      shopSection,
      secHTML('#i-gold', 'Ресурсы за алмазы', '1 алмаз = 100 золота или эфира · 10 мрака'),
      '  <div class="gs-res-grid">' + resourceCards() + '</div>',
      secHTML('#i-star', 'Бесплатные алмазы', 'Подарок дня, сундуки за рекламу и задания'),
      '  <div class="gs-gift-grid">' + dailyCard + adCard + smallCard + bigCard + giftNote + '</div>',
      secHTML('#i-hammer', 'Бригады', 'Больше рабочих рук — быстрее стройка и апгрейды'),
      builderCard,
      '  <div class="gs-note">' + icon('#i-clock') +
        '<span>Ускорять стройку можно в карточке здания — 1 алмаз = 1 минута.</span></div>',
      '</div>'
    ].join('');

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
    panel.classList.add('gems-modal');
    const root = panel.querySelector('.gs-body');
    if (root) {
      root.addEventListener('click', function (ev) {
        const t = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
        if (!t || t.disabled) return;
        ev.preventDefault();
        ev.stopPropagation();
        const act = t.getAttribute('data-act');
        if (act === 'daily') {
          claimDailyFlow(panel, S);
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
          watchAd('ad', 1, panel);
        } else if (act === 'small') {
          watchAd('small', 2, panel);
        } else if (act === 'big') {
          watchAd('big', 4, panel);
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
          if (btn.classList.contains('gs-buy')) {
            btn.setAttribute('title', payConsent
              ? (btn.getAttribute('data-title-on') || 'Оплатить')
              : (btn.getAttribute('data-title-off') || 'Сначала подтвердите согласие'));
          }
        });
        const hint = root.querySelector('.gs-consent-hint');
        if (hint) hint.hidden = payConsent;
      });
    }
    startTimers(panel);
    // Догоняем покупки, оформленные вне игры (или до перезагрузки).
    syncGems(panel);
    // Kill switch платежей: короткий запрос статуса, при ошибке — как раньше.
    checkPaymentsStatus(panel);
  };
})();
