/* Клиент кланов: Sky.Clan (API/облачная синхронизация/билеты/outbox боя) и
 * статические/поведенческие проверки UI/интеграции. node tools/test_clan_client.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
let ok = 0, fail = 0;
function check(name, cond, info) {
  if (cond) { ok++; return; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}
function flushTicks(n) {
  let p = Promise.resolve();
  for (let i = 0; i < (n || 4); i++) p = p.then(() => new Promise((r) => setImmediate(r)));
  return p;
}

/* ---------- 1. Статические проверки интеграции ---------- */
{
  const index = read('index.html');
  const sw = read('sw.js');
  const caddy = read('server/deploy/Caddyfile');
  const dev = read('tools/dev_server.js');
  const pay = read('server/payments.js');
  const profile = read('js/ui/profile.js');
  const panels = read('js/ui/panels.js');
  const econ = read('js/data/econ.js');
  const progress = read('js/ui/progress_panel.js');
  const ui = read('js/ui/clan.js');
  const core = read('js/core/clan.js');
  const cloudSrc = read('js/core/cloud.js');
  const battle = read('js/battle/battle.js');
  const pvp = read('js/ui/pvp.js');
  check('index.html подключает js/core/clan.js и js/ui/clan.js',
    /js\/core\/clan\.js\?v=/.test(index) && /js\/ui\/clan\.js\?v=/.test(index));
  check('Caddyfile проксирует /clan/* и dev_server знает /clan/',
    caddy.indexOf('/clan/*') >= 0 && dev.indexOf("'/clan/'") >= 0);
  check('SW: /clan/ в NETWORK_ONLY_PREFIXES, payments: /clan/* в метриках',
    sw.indexOf("'/clan/'") >= 0 && pay.indexOf("'/clan/*'") >= 0 &&
    /url\.pathname\.indexOf\('\/clan\/'\) === 0/.test(pay));
  check('профиль: нет отдельной кнопки Клан/вызова openClan (вход в крепости)',
    !/data-act="clan"/.test(profile) && !/UI\.openClan/.test(profile) &&
    !/Sky\.Clan\.summary/.test(profile));
  check('крепость: вход в клан, чат и войну в карточке здания (panels.js)',
    /data-act="clan-open"/.test(panels) && /data-act="clan-chat"/.test(panels) &&
    /data-act="clan-war"/.test(panels) && /UI\.openClan\(/.test(panels) &&
    /'home'/.test(panels) && /'chat'/.test(panels) && /'war'/.test(panels) &&
    /sky_fortress/.test(panels) && /fortress-collect/.test(panels) &&
    /reinforce-request/.test(panels) && /requestReinforce/.test(panels));
  check('econ: sky_fortress больше не скрыта', !/sky_fortress\.hidden\s*=\s*true/.test(econ));
  check('хаб Прогресс: карточка клана и действия open-clan/open-clan-war',
    /data-pg-action="open-clan"/.test(progress) &&
    /data-pg-action="open-clan-war"/.test(progress) &&
    /Sky\.Clan\.refreshIfStale/.test(progress));
  check('UI клана: четыре вкладки Клан/Чат/Война/Рейтинг и экранирование',
    /data-clan-tab/.test(ui) && /'home', label: 'Клан'/.test(ui) &&
    /'chat', label: 'Чат'/.test(ui) &&
    /'rating', label: 'Рейтинг'/.test(ui) && /'war', label: 'Война'/.test(ui) &&
    /function esc\(/.test(ui) && /\[&<>"\]/.test(ui) &&
    /esc\(a\.message\)/.test(ui) && /esc\(m\.text\)/.test(ui) &&
    /esc\(c\.description\)/.test(ui) && /esc\(c\.name\)/.test(ui));
  check('UI клана: отдельная сцена clan (не модалка), back/Escape/платформенная кнопка',
    /Scenes\.register\('clan'/.test(ui) && /clan-scene/.test(ui) &&
    /data-clan-act="back"/.test(ui) && /Escape/.test(ui) &&
    /_onPlatformBack/.test(ui) && /popstate/.test(ui) &&
    !/UI\.modal\(/.test(ui));
  check('UI клана: safe-area и prefers-reduced-motion в CSS сцены',
    /var\(--safe-t\)/.test(ui) && /var\(--safe-b\)/.test(ui) &&
    /env\(safe-area-inset-left,0px\)/.test(ui) &&
    /env\(safe-area-inset-right,0px\)/.test(ui) &&
    /prefers-reduced-motion:\s*reduce/.test(ui));
  check('UI клана: нет внешних ссылок/платежей (VK/TG/12+)',
    !/https?:\/\//.test(ui) && !/legal\.html/.test(ui) && !/target="_blank"/.test(ui) &&
    !/Prodamus|купить|подписк/i.test(ui));
  check('UI клана: создание/заявки/чат/война/награды присутствуют',
    /data-clan-act="create"/.test(ui) && /data-clan-act="apply-send"/.test(ui) &&
    /data-clan-act="chat-send"/.test(ui) && /data-clan-act="war-enter"/.test(ui) &&
    /data-clan-act="war-attack"/.test(ui) && /25 алмаз/.test(ui) &&
    /100%/.test(ui) && /25%/.test(ui));
  check('UI клана: подкрепления/крепость/награды в Казне войны Небесной крепости',
    /data-clan-act="reinforce-request"/.test(ui) && /data-clan-act="reinforce-cancel"/.test(ui) &&
    /data-clan-act="reinforce-donate"/.test(ui) && /data-clan-act="donate-send"/.test(ui) &&
    /data-clan-act="donate-cancel"/.test(ui) && /data-clan-donate-unit/.test(ui) &&
    /data-clan-input="donateCount"/.test(ui) && /toFortress/.test(ui) &&
    /Награда в Казне войны Небесной крепости/.test(ui) &&
    /Награда уже в Казне войны Небесной крепости/.test(ui) && /Небесной крепости/.test(ui));
  check('UI клана: P0/P1 UX-тексты и структура (поиск выше создания, закреплённые запросы, рейтинг, война)',
    ui.indexOf('Найти клан') >= 0 && ui.indexOf('Найти клан') < ui.indexOf('Создать клан') &&
    /Как вступить в клан/.test(ui) && /Пока не хватает:/.test(ui) &&
    /cl-req-pin/.test(ui) && /Просят подкрепление:/.test(ui) &&
    /Подкрепление для /.test(ui) && /ui\.requestNotice/.test(ui) &&
    /Как читать рейтинг/.test(ui) && /Твой клан: #/.test(ui) &&
    /Осталось атак сегодня:/.test(ui) && /00:00 по Москве/.test(ui) &&
    /Лимит зеркала \(/.test(ui) && /Зеркало — замороженная копия базы соперника/.test(ui) &&
    /Нет связи — показаны последние данные\./.test(ui) &&
    /Проверить снова/.test(ui) && /busyAct/.test(ui) &&
    /data-clan-act="roster-all"/.test(ui) && /data-clan-act="roster-none"/.test(ui));
  check('панели/прогресс: текстовые бейджи крепости, fortBusy, входящие запросы, состояния карточки клана',
    /fort-badge/.test(panels) && !/<i class="fort-dot"/.test(panels) &&
    /Война идёт/.test(panels) && /Ждём соперника/.test(panels) &&
    /Заявки: /.test(panels) && /Приглашения: /.test(panels) && /Новый итог войны/.test(panels) &&
    /fortBusy/.test(panels) && /if \(fortBusy\) return;/.test(panels) &&
    /Соклановцы просят подкрепление: /.test(panels) &&
    /Открыть чат \(/.test(panels) &&
    /Твой запрос активен · свободно /.test(panels) &&
    /Запросить подкрепление/.test(panels) && !/Запросить в чате/.test(panels) &&
    /Свободных мест нет: /.test(panels) && /Подкрепления принимаются в Небесной крепости/.test(panels) &&
    /Склады заполнены — награда осталась в Казне войны/.test(panels) &&
    /В Казне осталось:/.test(panels) && /В Казне войны пока нечего забирать\./.test(panels) &&
    /Получено:/.test(panels) && /markLastWarSeen/.test(panels) &&
    /Пока пусто — награда появится после окончания войны\./.test(panels) &&
    /Создай клан \(Цитадель 4 и 50 алмазов\) или вступи в существующий\. Чат, подкрепления и войны клана — внутри\./.test(panels) &&
    /Войди в облако, чтобы открыть клан/.test(progress) &&
    /Загружаем данные клана…/.test(progress) &&
    /Найди клан или создай свой \(Цитадель 4 и 50 алмазов\)/.test(progress) &&
    /pg-clan-badges/.test(progress));
  check('UI клана CSS: мобильные размеры, фокус select, закреплённые запросы',
    /\.cl-msg\.cl-req \.btn\{min-height:44px/.test(ui) &&
    /\.cl-member \.btn\{min-height:44px/.test(ui) &&
    /\.cl-list-row \.btn\{min-height:44px/.test(ui) &&
    /\.cl-defender \.btn\{min-height:44px/.test(ui) &&
    /\.cl-roster label\{[^}]*padding:7px 8px[^}]*min-height:44px/.test(ui) &&
    /\.cl-roster input\{[^}]*width:22px;height:22px/.test(ui) &&
    /\.cl-msg small\{[^}]*font-size:11px/.test(ui) &&
    /\.cl-chat\{[^}]*max-height:min\(42vh,280px\)/.test(ui) &&
    /\.cl-tab\{[^}]*min-height:52px/.test(ui) &&
    /\.cl-input:focus,\.cl-ta:focus,\.cl-sel:focus/.test(ui));
  check('бой: экран итогов войны — кнопка «Война кланов» вместо «В клан»',
    /addBtn\('Война кланов'/.test(battle) && !/addBtn\('В клан'/.test(battle));
  check('бой: кнопка «Война кланов» открывает сцену клана на вкладке war',
    /openClan\('war', \{ from: 'battle' \}\)/.test(battle) &&
    /Scenes\.go\('clan', \{ view: 'war', from: 'battle' \}\)/.test(battle));
  check('UI клана: нет .valueOf в runAction/обработчиках',
    !/\.valueOf\b/.test(ui), (ui.match(/.{0,30}\.valueOf.{0,30}/) || [])[0]);
  check('UI клана: состояния загрузки/ошибки/рейтинга/войны присутствуют',
    /clanLoading|statusCardHTML|loadingHTML/.test(ui) &&
    /clanError/.test(ui) && /cl-bad/.test(ui) &&
    /ratingHTML|ratingLoading|rating-refresh/.test(ui) &&
    /warHTML|war-attack|warError/.test(ui) &&
    /inRoster/.test(ui) && /canAttack/.test(ui));
  check('UI клана: polling/таймеры/фокус (setInterval/clearInterval/stopTimers/focus/стрелки)',
    /setInterval\s*\(/.test(ui) && /clearInterval\s*\(/.test(ui) &&
    /stopTimers\s*\(/.test(ui) && /data-clan-tab/.test(ui) &&
    /\.focus\s*\(/.test(ui) && /ArrowLeft/.test(ui) && /ArrowRight/.test(ui) &&
    /Home/.test(ui) && /End/.test(ui));
  check('core клана: ticketId в attackMirror/onBattleFinished/outbox, playerKey в outbox',
    /ticketId/.test(core) && /playerKey/.test(core) &&
    /readOutbox\s*\(me\)/.test(core) && /hasUnsynced/.test(core));
  check('core клана: API подкреплений/крепости и errorText новых кодов',
    /Clan\.requestReinforce\s*=/.test(core) && /Clan\.cancelReinforce\s*=/.test(core) &&
    /Clan\.donate\s*=/.test(core) && /Clan\.fortressInfo\s*=/.test(core) &&
    /no_fortress/.test(core) && /self_donate/.test(core) &&
    /reinforce_cooldown/.test(core) && /request_not_found/.test(core));
  check('cloud: applyServerSync безопасно применяет spoils/garrison крепости',
    /fortressBuildingsPlan/.test(cloudSrc) && /sky_fortress/.test(cloudSrc) &&
    /spoils/.test(cloudSrc) && /garrison/.test(cloudSrc) &&
    /applyServerSync\s*=/.test(cloudSrc));
  check('бой: S.war, Clan.onBattleFinished, ticketId в S.war, отсутствие PvP-отчёта в войне',
    /S\.war = null/.test(battle) && /Sky\.Clan\.onBattleFinished/.test(battle) &&
    /ticketId: String\(params\.war\.ticketId/.test(battle.replace(/\s+/g, ' ')) &&
    (/const isWar = !!S\.pve/.test(battle) === false || /const isWar = !isPve/.test(battle)));
  check('PvP.start: ветка clanWar до обычного PvP и ticketId',
    /warInfo = \(entry && entry\.clanWar/.test(pvp) && /war: \{/.test(pvp.replace(/\s+/g, ' ')) &&
    /ticketId: String\(warInfo\.ticketId/.test(pvp));
}

/* ---------- 2. Поведение Sky.Clan в vm ---------- */
(async function () {
  const store = {};
  const calls = [];
  let fetchHandler = null;
  const emitted = [];
  const toasts = [];
  let changed = 0;
  let startedEntry = null;
  const cloudA = { key: 'web:0123456789abcdef0123456789abcdef', token: 'a'.repeat(64) };
  const cloudB = { key: 'web:fedcba9876543210fedcba9876543210', token: 'b'.repeat(64) };
  let curCloud = cloudA;
  const ctx = {
    console,
    setTimeout: function () { return 0; },
    clearTimeout: function () {},
    setInterval: function () { return 0; },
    clearInterval: function () {},
    AbortController: global.AbortController,
    fetch: function (url, init) {
      const method = (init && init.method) || 'GET';
      let body = null;
      try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) { body = null; }
      calls.push({ url: url, method: method, body: body });
      if (!fetchHandler) return Promise.resolve({ status: 200, json: () => Promise.resolve({ ok: true }) });
      return fetchHandler(url, init, method, body);
    },
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; }
    },
    location: { origin: 'https://skynew.space' }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('js/core/clan.js'), ctx, { filename: 'js/core/clan.js' });
  const Sky = ctx.Sky;
  Sky.Config = { PAYMENTS: {} };
  Sky.Cloud = {
    enabled: true, mode: 'web',
    playerKey: curCloud.key, rev: 1,
    authPayload: function () { return { player: curCloud.key, token: curCloud.token }; }
  };
  Sky.State = {
    game: { resources: { gold: 1, elixir: 2, dark: 0, gems: 3 } },
    changed: function () { changed++; }
  };
  Sky.Bus = {
    on: function () { return function () {}; },
    emit: function (name, payload) { emitted.push({ name: name, payload: payload }); }
  };
  Sky.Pvp = {
    opponentEntry: function (op) {
      return { enemy: { th: op.th, buildings: op.buildings || [] }, th: op.th, seed: 1,
        opponent: { name: op.name, token: op.token || '' }, real: true };
    },
    start: function (entry) { startedEntry = entry; return { ok: true }; }
  };
  Sky.UI = { toast: function (text, kind) { toasts.push({ text: text, kind: kind }); } };
  const C = Sky.Clan;
  C._resetForTests();

  function getOutboxEntries() {
    const out = [];
    for (const k of Object.keys(store)) {
      if (!/outbox/i.test(k)) continue;
      try {
        const arr = JSON.parse(store[k]);
        if (Array.isArray(arr)) for (const e of arr) out.push(e);
      } catch (e) { /* ignore */ }
    }
    return out;
  }
  function setCloud(who) {
    curCloud = who;
    Sky.Cloud.playerKey = who.key;
  }

  const baseState = function () {
    return {
      ok: true, now: 1797840000000, cloudRev: 5,
      resources: { gold: 100, elixir: 50, dark: 0, gems: 75 },
      fortress: { hasFortress: true, capacity: 20, used: 3, free: 17,
        garrison: [{ unitId: 'knight', count: 3, housing: 1 }] },
      season: { seasonId: 's20261221', startsAt: 1, endsAt: 2, days: 10, phase: 'active' },
      clan: {
        id: 'c_1', name: 'Волки', tag: 'WOLF', description: 'Клан', rating: 1000,
        maxMembers: 100, members: [{ id: 'm_1', name: 'Я', role: 'leader', joinedAt: 1 }]
      },
      role: 'leader', memberId: 'm_1',
      can: { manage: true, editProfile: true, editName: true, officers: true, war: true, chat: true },
      applications: [], chat: [], rating: { rank: 1, total: 2, rating: 1000, seasonPoints: 0 },
      war: { seasonId: 's20261221', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', maxRoster: 20, maxAttacksPerDay: 5, entered: false, waiting: false,
        inRoster: false, matched: false, roster: [], match: null, warDisabled: false },
      lastWar: null
    };
  };

  const TICKET = 't_testticket001';
  fetchHandler = function (url, init, method, body) {
    if (url.indexOf('/clan/state') >= 0) {
      return Promise.resolve({ status: 200, json: () => Promise.resolve(baseState()) });
    }
    if (url.indexOf('/clan/list') >= 0) {
      return Promise.resolve({ status: 200, json: () => Promise.resolve({ ok: true, clans: [{ id: 'c_1', tag: 'WOLF', name: 'Волки' }] }) });
    }
    if (url.indexOf('/clan/rating') >= 0) {
      return Promise.resolve({ status: 200, json: () => Promise.resolve({ ok: true, clans: [{ rank: 1, id: 'c_1', tag: 'WOLF', name: 'Волки', rating: 1000, points: 9 }] }) });
    }
    if (url.indexOf('/clan/war/target') >= 0) {
      return Promise.resolve({ status: 200, json: () => Promise.resolve({ ok: true,
        ticketId: TICKET,
        opponent: { token: body.mirrorId, name: 'Враг', th: 4, buildings: [{ type: 'citadel', x: 20, y: 20, level: 4 }], resources: { gold: 0, elixir: 0, dark: 0 }, heroes: [] },
        mirror: { mirrorId: body.mirrorId, name: 'Враг', th: 4, matchId: 'w_1', seasonId: 's20261221' } }) });
    }
    if (url.indexOf('/clan/war/result') >= 0) {
      return Promise.resolve({ status: 200, json: () => Promise.resolve({ ok: true, duplicate: false, points: body.stars, stars: body.stars, pointsSelf: body.stars }) });
    }
    return Promise.resolve({ status: 200, json: () => Promise.resolve({ ok: true }) });
  };

  /* refresh: auth в теле, синхронизация ресурсов/ревизии, событие */
  calls.length = 0; emitted.length = 0; changed = 0;
  const r1 = await C.refresh({ force: true });
  check('refresh: успех и состояние загружено', r1 && r1.ok === true && C.loaded() === true && C.state().clan.tag === 'WOLF');
  check('refresh: auth в теле POST /clan/state, без query-секретов',
    calls.length >= 1 && calls[0].url.indexOf('/clan/state') >= 0 && calls[0].method === 'POST' &&
    calls[0].url.indexOf('token=') < 0 && calls[0].body.player === cloudA.key && calls[0].body.token === cloudA.token);
  check('refresh: ревизия облака и ресурсы синхронизированы',
    Sky.Cloud.rev === 5 && Sky.State.game.resources.gold === 100 &&
    Sky.State.game.resources.gems === 75 && changed > 0, { rev: Sky.Cloud.rev, res: Sky.State.game.resources });
  check('refresh: событие clan:changed отправлено',
    emitted.some(e => e.name === 'clan:changed' && e.payload.inClan === true));
  check('summary: сводка клана для профиля', C.summary().inClan === true && C.summary().tag === 'WOLF' && C.roleLabel('leader') === 'Лидер');
  check('fortressInfo: нормализация крепости из состояния',
    C.fortressInfo().hasFortress === true && C.fortressInfo().capacity === 20 &&
    C.fortressInfo().used === 3 && C.fortressInfo().free === 17 &&
    C.fortressInfo().garrison.length === 1 && C.fortressInfo().garrison[0].unitId === 'knight' &&
    C.summary().fortress && C.summary().fortress.used === 3 &&
    C.summary().fortress.capacity === 20 && C.summary().openRequest === false);

  /* API подкреплений: маршруты и тела запросов */
  {
    const prevH = fetchHandler;
    const seen = [];
    fetchHandler = function (url, init, method, body) {
      if (/\/clan\/reinforce\/(request|cancel|donate)$/.test(url)) {
        seen.push({ url: url, method: method, body: body });
        const st = baseState();
        st.fortress = { hasFortress: true, capacity: 20, used: 4, free: 16, garrison: [] };
        return Promise.resolve({ status: 200, json: () => Promise.resolve({
          ok: true, requestId: 'r_1', closed: 1,
          donated: { unitId: body && body.unitId, count: body && body.count, housing: 1 },
          remaining: 5, requestOpen: true, state: st
        }) });
      }
      return prevH.apply(null, arguments);
    };
    const rq = await C.requestReinforce();
    const cn = await C.cancelReinforce('r_1');
    const cn2 = await C.cancelReinforce();
    const dn = await C.donate('r_1', 'knight', 2.9);
    const dn0 = await C.donate('r_1', 'knight', 0);
    fetchHandler = prevH;
    check('API подкреплений: маршруты reinforce/request|cancel|donate и тела запросов',
      rq.ok === true && rq.requestId === 'r_1' && cn.ok === true && cn2.ok === true && dn.ok === true && dn0.ok === true &&
      seen[0] && /\/clan\/reinforce\/request$/.test(seen[0].url) && seen[0].method === 'POST' &&
      seen[0].body.player === cloudA.key && seen[0].body.token === cloudA.token &&
      seen[1] && /\/clan\/reinforce\/cancel$/.test(seen[1].url) && seen[1].body.requestId === 'r_1' &&
      seen[2] && /\/clan\/reinforce\/cancel$/.test(seen[2].url) && seen[2].body.requestId === undefined &&
      seen[3] && /\/clan\/reinforce\/donate$/.test(seen[3].url) && seen[3].body.requestId === 'r_1' &&
      seen[3].body.unitId === 'knight' && seen[3].body.count === 2 &&
      seen[4] && seen[4].body.count === 1,
      seen);
  }
  /* fortressInfo по умолчанию и openRequest в summary */
  {
    const prevH = fetchHandler;
    fetchHandler = function (url) {
      if (url.indexOf('/clan/state') >= 0) {
        const st = baseState();
        delete st.fortress;
        st.chat = [{ id: 'r0', kind: 'request', name: 'Я', role: 'leader', text: 'Нужны войска', at: 1, mine: true, open: true, remaining: 4 }];
        return Promise.resolve({ status: 200, json: () => Promise.resolve(st) });
      }
      return prevH.apply(null, arguments);
    };
    await C.refresh({ force: true });
    const def = C.fortressInfo();
    check('fortressInfo: значение по умолчанию без fortress',
      def.hasFortress === false && def.capacity === 20 && def.used === 0 &&
      def.free === 20 && Array.isArray(def.garrison) && def.garrison.length === 0,
      def);
    check('summary: openRequest=true при своём открытом запросе',
      C.summary().openRequest === true, C.summary());
    fetchHandler = prevH;
    await C.refresh({ force: true });
  }

  /* поиск/рейтинг */
  const sr = await C.search('Волк');
  check('search: GET /clan/list с закодированным запросом',
    sr.ok === true && sr.clans.length === 1 && calls.some(c => c.url.indexOf('/clan/list?q=' + encodeURIComponent('Волк')) >= 0 && c.method === 'GET'));
  const rt = await C.rating();
  check('rating: GET /clan/rating и кэш', rt.ok === true && rt.clans[0].points === 9 && C.lastRating().clans.length === 1);

  /* бой с зеркалом: ticketId сохраняется в clanWar и возвращается */
  startedEntry = null;
  const at = await C.attackMirror('d_abc');
  check('attackMirror: получает зеркало и ticketId, запускает бой через Sky.Pvp.start',
    at.ok === true && at.ticketId === TICKET && startedEntry && startedEntry.clanWar &&
    startedEntry.clanWar.mirrorId === 'd_abc' && startedEntry.clanWar.matchId === 'w_1' &&
    startedEntry.clanWar.ticketId === TICKET && startedEntry.enemy.buildings.length === 1,
    { at: at, clanWar: startedEntry && startedEntry.clanWar });

  /* отчёт о бое: ticketId уходит в /clan/war/result */
  toasts.length = 0;
  calls.length = 0;
  const warMeta = startedEntry.clanWar;
  const wr = await C.onBattleFinished({ stars: 2 }, warMeta);
  check('onBattleFinished: POST /clan/war/result с mirrorId/attackId/stars/ticketId',
    wr && wr.ok === true && wr.points === 2 &&
    calls.some(c => c.url.indexOf('/clan/war/result') >= 0 && c.body.mirrorId === 'd_abc' &&
      /^[a-f0-9]{32}$/.test(c.body.attackId) && c.body.stars === 2 &&
      c.body.ticketId === TICKET && c.body.matchId === 'w_1' && c.body.seasonId === 's20261221'),
    calls.filter(c => c.url.indexOf('/clan/war/result') >= 0));
  check('onBattleFinished: тост о вкладе в войну',
    toasts.some(t => /Вклад в войну: \+2/.test(t.text)), toasts);
  calls.length = 0;
  const noTicket = await C.onBattleFinished({ stars: 3 }, { mirrorId: 'd_no', matchId: 'w_1', seasonId: 's20261221' });
  check('onBattleFinished без ticketId: bad_ticket и запрос не отправляется',
    noTicket && noTicket.ok === false && noTicket.error === 'bad_ticket' &&
    !calls.some(c => c.url.indexOf('/clan/war/result') >= 0), { res: noTicket, calls: calls.length });

  /* офлайн-outbox: хранит ticketId, attackId, playerKey; flush отправляет ticketId */
  const prevHandler = fetchHandler;
  fetchHandler = function (url) {
    if (url.indexOf('/clan/war/result') >= 0) return Promise.reject(new Error('offline'));
    return prevHandler.apply(null, arguments);
  };
  toasts.length = 0;
  await C.onBattleFinished({ stars: 3 }, { mirrorId: 'd_xyz', matchId: 'w_1', seasonId: 's20261221', ticketId: 't_offline001' });
  const outbox = getOutboxEntries();
  check('офлайн: результат войны в outbox (ticketId, attackId, playerKey)',
    outbox.length === 1 && outbox[0].mirrorId === 'd_xyz' && outbox[0].stars === 3 &&
    /^[a-f0-9]{32}$/.test(outbox[0].attackId) &&
    outbox[0].ticketId === 't_offline001' && outbox[0].playerKey === cloudA.key &&
    outbox[0].matchId === 'w_1', outbox);

  /* outbox по playerKey: чужой игрок не отправляет и не подписывает наши записи */
  setCloud(cloudB);
  calls.length = 0;
  fetchHandler = prevHandler;
  await C.flushOutbox();
  check('outbox по playerKey: чужой игрок не отправляет наши результаты',
    !calls.some(c => c.url.indexOf('/clan/war/result') >= 0 && c.body &&
      (c.body.mirrorId === 'd_xyz' || c.body.ticketId === 't_offline001')),
    calls.filter(c => c.url.indexOf('/clan/war/result') >= 0));
  fetchHandler = function (url) {
    if (url.indexOf('/clan/war/result') >= 0) return Promise.reject(new Error('offline'));
    return prevHandler.apply(null, arguments);
  };
  await C.onBattleFinished({ stars: 2 }, { mirrorId: 'd_bplayer', matchId: 'w_1', seasonId: 's20261221', ticketId: 't_offlineB02' });
  const outboxB = getOutboxEntries();
  check('outbox: результат игрока B сохраняется со своим playerKey',
    outboxB.some(e => e.mirrorId === 'd_bplayer' && e.playerKey === cloudB.key && e.ticketId === 't_offlineB02'),
    outboxB);
  fetchHandler = prevHandler;
  calls.length = 0;
  await C.flushOutbox();
  const leftB = getOutboxEntries();
  check('outbox: при возврате сети отправляется с ticketId и очищается (B)',
    leftB.length === 0 && calls.some(c => c.url.indexOf('/clan/war/result') >= 0 &&
      c.body.mirrorId === 'd_bplayer' && c.body.stars === 2 && c.body.ticketId === 't_offlineB02' &&
      c.body.player === cloudB.key),
    { left: leftB, calls: calls.filter(c => c.url.indexOf('/clan/war/result') >= 0) });
  check('outbox: чужой результат A не был отправлен под B',
    !calls.some(c => c.url.indexOf('/clan/war/result') >= 0 && c.body &&
      (c.body.mirrorId === 'd_xyz' || c.body.ticketId === 't_offline001')));

  /* A возвращается: его офлайн-результат (если сохранился) не уходит под B и отправляется под A */
  setCloud(cloudA);
  fetchHandler = function (url) {
    if (url.indexOf('/clan/war/result') >= 0) return Promise.reject(new Error('offline'));
    return prevHandler.apply(null, arguments);
  };
  await C.onBattleFinished({ stars: 1 }, { mirrorId: 'd_aplayer', matchId: 'w_1', seasonId: 's20261221', ticketId: 't_offlineA02' });
  fetchHandler = prevHandler;
  calls.length = 0;
  await C.flushOutbox();
  check('outbox: результат игрока A отправляется под A с ticketId',
    calls.some(c => c.url.indexOf('/clan/war/result') >= 0 && c.body.mirrorId === 'd_aplayer' &&
      c.body.ticketId === 't_offlineA02' && c.body.player === cloudA.key),
    calls.filter(c => c.url.indexOf('/clan/war/result') >= 0));
  check('outbox: после успешной отправки пуст', getOutboxEntries().length === 0, getOutboxEntries());

  /* ошибки: карта сообщений (включая новые коды) */
  check('errorText: понятные сообщения для ключевых ошибок',
    C.errorText('need_citadel').indexOf('Цитадель 4') >= 0 &&
    C.errorText('need_gems').indexOf('50') >= 0 &&
    C.errorText('pair_limit').indexOf('сегодня') >= 0 &&
    C.errorText('message_forbidden').indexOf('мат') >= 0);
  const fallback = C.errorText('__unknown_code__');
  const mapCodes = ['bad_ticket', 'ticket_expired', 'not_in_war', 'not_in_roster', 'war_active',
    'leader_cannot_leave', 'profile_cooldown', 'bad_role', 'bad_target', 'officers_full',
    'clans_disabled', 'war_disabled', 'invite_cooldown', 'ambiguous_name', 'timeout', 'too_large'];
  const missingErr = mapCodes.filter(code => !C.errorText(code) || C.errorText(code) === fallback);
  check('errorText: карта покрывает новые коды (ticket/war/roles/cooldowns)',
    missingErr.length === 0, missingErr);
  check('errorText: сообщения для подкреплений и крепости',
    C.errorText('no_fortress').indexOf('Небесную крепость') >= 0 &&
    C.errorText('fortress_full').indexOf('свободных мест') >= 0 &&
    C.errorText('already_requested').indexOf('уже отправлен') >= 0 &&
    C.errorText('reinforce_cooldown').indexOf('минуту') >= 0 &&
    C.errorText('request_not_found').indexOf('неактуален') >= 0 &&
    C.errorText('not_enough_troops').indexOf('недостаточно') >= 0 &&
    C.errorText('bad_unit').indexOf('Неизвестное войско') >= 0 &&
    C.errorText('bad_count').indexOf('Некорректное количество') >= 0 &&
    C.errorText('self_donate').indexOf('самому себе') >= 0);
  check('errorText: смягчённые пользовательские формулировки P1-2',
    C.errorText('not_configured') === 'Кланы временно недоступны.' &&
    C.errorText('clans_disabled') === 'Кланы временно недоступны.' &&
    C.errorText('war_disabled') === 'Кланы временно недоступны.' &&
    C.errorText('offline') === 'Нет связи с сервером.' &&
    C.errorText('timeout').indexOf('проверь интернет') >= 0 &&
    C.errorText('bad_ticket').indexOf('обнови вкладку «Война»') >= 0 &&
    C.errorText('ticket_expired').indexOf('обнови вкладку «Война»') >= 0 &&
    C.errorText('flagged') === 'Сейчас это действие недоступно.' &&
    C.errorText('chat_cooldown') === 'Не так быстро — подожди пару секунд.' &&
    C.errorText('bad_json') === 'Не удалось выполнить действие — попробуй ещё раз.' &&
    C.errorText('too_large') === 'Не удалось выполнить действие — попробуй ещё раз.' &&
    C.errorText('method_not_allowed') === 'Не удалось выполнить действие — попробуй ещё раз.' &&
    C.errorText('http_404').indexOf('обнови состояние') < 0,
    { offline: C.errorText('offline'), bad: C.errorText('bad_ticket') });

  /* состояния загрузки/ошибки/рейтинга/войны в core */
  setCloud(cloudA);
  {
    let resolveState = null;
    fetchHandler = function () {
      return new Promise((resolve) => {
        resolveState = () => resolve({ status: 200, json: () => Promise.resolve(baseState()) });
      });
    };
    const p = C.refresh({ force: true });
    check('core loading: во время запроса loading()=true', C.loading() === true);
    resolveState();
    const res = await p;
    check('core loading/error: после успеха loading()=false, error()=""',
      res && res.ok === true && C.loading() === false && C.error() === '');
    emitted.length = 0;
    fetchHandler = function () { return Promise.reject(new Error('offline')); };
    const failed = await C.refresh({ force: true });
    check('core error: ошибка refresh сохраняется в error() и событии clan:changed',
      failed && failed.ok === false && !!C.error() &&
      emitted.some(e => e.name === 'clan:changed' && e.payload && e.payload.error === C.error()),
      { failed: failed, error: C.error(), emitted: emitted });
    fetchHandler = prevHandler;
    const recovered = await C.refresh({ force: true });
    check('core error: успешный refresh очищает error()', recovered && recovered.ok === true && C.error() === '');
    check('core state: рейтинг и война присутствуют в состоянии',
      C.state() && C.state().rating && C.state().war && typeof C.state().war.endsAt === 'number');
  }

  /* безопасный syncCloud: не затирает rev/resources при unsynced и чужом сейве */
  {
    C._resetForTests();
    Sky.Cloud.rev = 2;
    Sky.Cloud.offline = false;
    Sky.Cloud._lastError = '';
    Sky.State.game.resources.gold = 777;
    Sky.State.game.resources.elixir = 2;
    Sky.State.game.resources.gems = 3;
    let unsynced = true;
    Sky.Cloud.hasUnsynced = function () { return unsynced; };
    Sky.Cloud.localRaw = JSON.stringify({
      v: 1, name: 'Локальный', buildings: [{ uid: 1, type: 'citadel', x: 1, y: 1, level: 4 }],
      resources: { gold: 777, elixir: 2, dark: 0, gems: 3 }
    });
    fetchHandler = function (url) {
      if (url.indexOf('/clan/state') >= 0) {
        return Promise.resolve({ status: 200, json: () => Promise.resolve(Object.assign(baseState(), {
          cloudRev: 10, resources: { gold: 10, elixir: 20, dark: 30, gems: 40 }
        })) });
      }
      if (url.indexOf('/save/get') >= 0) {
        return Promise.resolve({ status: 200, json: () => Promise.resolve({
          ok: true, rev: 10, updated_at: '2026-12-21T10:00:00.000Z',
          save: { v: 1, name: 'Серверный', buildings: [{ uid: 2, type: 'gold_barn', x: 2, y: 2, level: 2 }],
            resources: { gold: 50, elixir: 60, dark: 0, gems: 70 } }
        }) });
      }
      return Promise.resolve({ status: 200, json: () => Promise.resolve({ ok: true }) });
    };
    await C.refresh({ force: true });
    await flushTicks(3);
    check('syncCloud: при unsynced не затирает rev и локальные ресурсы',
      Sky.Cloud.rev === 2 && Sky.State.game.resources.gold === 777 &&
      Sky.State.game.resources.gems === 3,
      { rev: Sky.Cloud.rev, res: Sky.State.game.resources });

    unsynced = false;
    calls.length = 0;
    await C.refresh({ force: true });
    await flushTicks(4);
    check('syncCloud: при другом сейве (конфликт) не затирает rev и ресурсы',
      Sky.Cloud.rev === 2 && Sky.State.game.resources.gold === 777 &&
      Sky.State.game.resources.gems === 3,
      { rev: Sky.Cloud.rev, res: Sky.State.game.resources,
        saveGet: calls.filter(c => c.url.indexOf('/save/get') >= 0).length, localRaw: Sky.Cloud.localRaw });
    delete Sky.Cloud.hasUnsynced;
    delete Sky.Cloud.localRaw;
    fetchHandler = prevHandler;
  }

  /* syncCloud/applyServerSaveSafe: серверный сейв отличается spoils/garrison крепости и resources */
  {
    C._resetForTests();
    Sky.Cloud.rev = 2;
    Sky.Cloud.offline = false;
    Sky.Cloud._lastError = '';
    Sky.Cloud.hasUnsynced = function () { return false; };
    const localSave = {
      v: 1, name: 'Локальный', extra: { keep: true },
      buildings: [
        { uid: 1, type: 'citadel', x: 1, y: 1, level: 4 },
        { uid: 9, type: 'sky_fortress', x: 5, y: 5, level: 1,
          spoils: { gold: 1, elixir: 2, dark: 0, gems: 0 }, garrison: { knight: 2 } },
        { uid: 10, type: 'gold_mine', x: 2, y: 2, level: 3 }
      ],
      resources: { gold: 777, elixir: 2, dark: 0, gems: 3 }
    };
    const serverSave = {
      v: 1, name: 'Локальный', extra: { keep: true },
      buildings: [
        { uid: 1, type: 'citadel', x: 1, y: 1, level: 4 },
        { uid: 9, type: 'sky_fortress', x: 5, y: 5, level: 1,
          spoils: { gold: 25, elixir: 40, dark: 5, gems: 25 }, garrison: { knight: 5, arbalest: 3 } },
        { uid: 10, type: 'gold_mine', x: 2, y: 2, level: 3 }
      ],
      resources: { gold: 50, elixir: 60, dark: 0, gems: 70 }
    };
    Sky.Cloud.localRaw = JSON.stringify(localSave);
    Sky.Cloud.save = null;
    Sky.Cloud._lastPushed = '';
    Sky.State.game = {
      resources: { gold: 777, elixir: 2, dark: 0, gems: 3 },
      buildings: JSON.parse(JSON.stringify(localSave.buildings))
    };
    const beforeChanged = changed;
    fetchHandler = function (url) {
      if (url.indexOf('/clan/state') >= 0) {
        return Promise.resolve({ status: 200, json: () => Promise.resolve(Object.assign(baseState(), {
          cloudRev: 10, resources: serverSave.resources
        })) });
      }
      if (url.indexOf('/save/get') >= 0) {
        return Promise.resolve({ status: 200, json: () => Promise.resolve({
          ok: true, rev: 10, updated_at: '2026-12-21T11:00:00.000Z', save: serverSave
        }) });
      }
      return Promise.resolve({ status: 200, json: () => Promise.resolve({ ok: true }) });
    };
    await C.refresh({ force: true });
    await flushTicks(4);
    const merged = JSON.parse(Sky.Cloud.localRaw || '{}');
    const fb = (merged.buildings || []).find(b => b.type === 'sky_fortress');
    const gb = (Sky.State.game.buildings || []).find(b => b.type === 'sky_fortress');
    check('syncCloud/applyServerSaveSafe: применяет spoils/garrison крепости и resources без потерь',
      Sky.Cloud.rev === 10 &&
      Sky.State.game.resources.gold === 50 && Sky.State.game.resources.gems === 70 &&
      gb && gb.spoils && gb.spoils.gold === 25 && gb.garrison.knight === 5 && gb.garrison.arbalest === 3 &&
      fb && fb.spoils.gems === 25 && fb.garrison.arbalest === 3 && fb.x === 5 && fb.level === 1 &&
      merged.extra && merged.extra.keep === true &&
      merged.resources.gold === 50 && changed > beforeChanged,
      { rev: Sky.Cloud.rev, fb: fb, gb: gb, res: Sky.State.game.resources, changed: changed - beforeChanged });

    /* конфликт: сервер изменил не только spoils/garrison */
    const conflictLocal = JSON.parse(JSON.stringify(serverSave));
    Sky.Cloud.rev = 10;
    Sky.Cloud.localRaw = JSON.stringify(conflictLocal);
    Sky.Cloud._lastPushed = Sky.Cloud.localRaw;
    Sky.State.game.resources = JSON.parse(JSON.stringify(conflictLocal.resources));
    Sky.State.game.buildings = JSON.parse(JSON.stringify(conflictLocal.buildings));
    const badServer = JSON.parse(JSON.stringify(serverSave));
    badServer.buildings[1].x = 99;
    badServer.resources = { gold: 51, elixir: 60, dark: 0, gems: 70 };
    fetchHandler = function (url) {
      if (url.indexOf('/clan/state') >= 0) {
        return Promise.resolve({ status: 200, json: () => Promise.resolve(Object.assign(baseState(), {
          cloudRev: 11, resources: badServer.resources
        })) });
      }
      if (url.indexOf('/save/get') >= 0) {
        return Promise.resolve({ status: 200, json: () => Promise.resolve({
          ok: true, rev: 11, updated_at: '2026-12-21T12:00:00.000Z', save: badServer
        }) });
      }
      return Promise.resolve({ status: 200, json: () => Promise.resolve({ ok: true }) });
    };
    await C.refresh({ force: true });
    await flushTicks(4);
    check('syncCloud/applyServerSaveSafe: при изменении других полей buildings — конфликт без затирания',
      Sky.Cloud.rev === 10 && Sky.State.game.resources.gold === 50 &&
      Sky.State.game.buildings.find(b => b.type === 'sky_fortress').spoils.gold === 25,
      { rev: Sky.Cloud.rev, res: Sky.State.game.resources });
    delete Sky.Cloud.hasUnsynced;
    delete Sky.Cloud.localRaw;
    delete Sky.Cloud._lastPushed;
    Sky.State.game = { resources: { gold: 1, elixir: 2, dark: 0, gems: 3 } };
    fetchHandler = prevHandler;
  }

  /* Cloud.applyServerSync напрямую (js/core/cloud.js) */
  {
    const cstore = {};
    const cchanged = [];
    const lSave = {
      v: 1, name: 'Локальный', extra: { keep: true },
      buildings: [
        { uid: 1, type: 'citadel', x: 1, y: 1, level: 4 },
        { uid: 9, type: 'sky_fortress', x: 5, y: 5, level: 1,
          spoils: { gold: 1, elixir: 2, dark: 0, gems: 0 }, garrison: { knight: 2 } },
        { uid: 10, type: 'gold_mine', x: 2, y: 2, level: 3 }
      ],
      resources: { gold: 777, elixir: 2, dark: 0, gems: 3 }
    };
    const sSave = {
      v: 1, name: 'Локальный', extra: { keep: true },
      buildings: [
        { uid: 1, type: 'citadel', x: 1, y: 1, level: 4 },
        { uid: 9, type: 'sky_fortress', x: 5, y: 5, level: 1,
          spoils: { gold: 25, elixir: 40, dark: 5, gems: 25 }, garrison: { knight: 5, arbalest: 3 } },
        { uid: 10, type: 'gold_mine', x: 2, y: 2, level: 3 }
      ],
      resources: { gold: 50, elixir: 60, dark: 0, gems: 70 }
    };
    const cctx = {
      console, Promise, Date, JSON, Math, Number, Object, Array, String,
      setTimeout: function () { return 0; },
      clearTimeout: function () {},
      setInterval: function () { return 0; },
      clearInterval: function () {},
      navigator: { onLine: true },
      localStorage: {
        getItem: k => (k in cstore ? cstore[k] : null),
        setItem: (k, v) => { cstore[k] = String(v); },
        removeItem: k => { delete cstore[k]; }
      },
      location: { origin: 'https://skynew.space' },
      addEventListener: function () {},
      document: { addEventListener: function () {}, hidden: false }
    };
    cctx.window = cctx;
    cctx.Sky = {
      Bus: { on: function () {}, emit: function (name, payload) { cchanged.push({ name: name, payload: payload }); } },
      Config: { SAVE_KEY: 'skyname_save_v1' },
      State: {
        game: { resources: { gold: 777, elixir: 2, dark: 0, gems: 3 }, buildings: [] },
        changed: function () { cchanged.push({ name: 'state:changed' }); }
      }
    };
    vm.createContext(cctx);
    vm.runInContext(read('js/core/cloud.js'), cctx, { filename: 'js/core/cloud.js' });
    const Cloud = cctx.Sky.Cloud;
    Cloud.enabled = true;
    Cloud.mode = 'web';
    Cloud.playerKey = 'web:0123456789abcdef0123456789abcdef';
    Cloud.rev = 1;
    Cloud.localRaw = JSON.stringify(lSave);
    Cloud._lastPushed = Cloud.localRaw;
    Cloud.save = null;
    Cloud._dirty = null;
    Cloud._saving = 0;
    cctx.Sky.State.game.buildings = JSON.parse(JSON.stringify(lSave.buildings));
    const res = Cloud.applyServerSync({ save: sSave, rev: 5, updated_at: '2026-12-21T13:00:00.000Z' });
    const merged = JSON.parse(Cloud.localRaw || '{}');
    const fb = merged.buildings.find(b => b.type === 'sky_fortress');
    const gb = cctx.Sky.State.game.buildings.find(b => b.type === 'sky_fortress');
    check('Cloud.applyServerSync: применяет spoils/garrison крепости и resources, сохраняет остальные поля',
      res && res.ok === true && res.applied === true &&
      Cloud.rev === 5 && cctx.Sky.State.game.resources.gold === 50 &&
      gb.spoils.gold === 25 && gb.garrison.arbalest === 3 &&
      fb.spoils.gems === 25 && fb.x === 5 && merged.extra && merged.extra.keep === true &&
      merged.resources.gems === 70 && cchanged.length > 0 &&
      !!cstore.skyname_save_v1,
      { res: res, rev: Cloud.rev, fb: fb, gb: gb });

    const bad = JSON.parse(JSON.stringify(sSave));
    bad.buildings[1].level = 2;
    Cloud.localRaw = JSON.stringify(sSave);
    Cloud._lastPushed = Cloud.localRaw;
    Cloud.save = null;
    cctx.Sky.State.game.buildings = JSON.parse(JSON.stringify(sSave.buildings));
    cctx.Sky.State.game.resources = JSON.parse(JSON.stringify(sSave.resources));
    const revBefore = Cloud.rev;
    const conflict = Cloud.applyServerSync({ save: bad, rev: 6, updated_at: '2026-12-21T14:00:00.000Z' });
    check('Cloud.applyServerSync: конфликт при изменении не-крепостных полей buildings',
      conflict && conflict.ok === false && conflict.conflict === true &&
      Array.isArray(conflict.diff) && conflict.diff.indexOf('buildings') >= 0 &&
      Cloud.rev === revBefore &&
      cctx.Sky.State.game.buildings.find(b => b.type === 'sky_fortress').spoils.gold === 25,
      conflict);

    Cloud._dirty = '{}';
    const uns = Cloud.applyServerSync({ save: sSave, rev: 7, updated_at: null });
    check('Cloud.applyServerSync: unsynced не применяется',
      uns && uns.ok === false && uns.reason === 'unsynced', uns);
    Cloud._dirty = null;
  }

  /* ---------- 3. UI клана: поведенческие проверки в vm ---------- */
  await runUiTests();

  /* итог */
  if (fail) {
    console.log('test_clan_client: ' + ok + ' passed, ' + fail + ' failed');
    process.exit(1);
  }
  console.log('test_clan_client: ' + ok + ' passed, 0 failed');
})().catch(function (e) {
  console.error(e);
  process.exit(1);
});

/* Мини-стенд UI клана (без DOM): проверяем экранирование, applyMsg,
 * состояние загрузки/ошибки, таймеры и фокус. */
async function runUiTests() {
  const uiSource = read('js/ui/clan.js');

  function makeHarness(cfg) {
    const handlers = {};
    const docHandlers = {};
    const winHandlers = {};
    const intervals = new Map();
    const cleared = [];
    const focusCalls = [];
    let nextTimer = 1;
    let mounted = false;
    let dockVisible = true;
    let histState = null;
    let histDepth = 0;

    function makeFocusEl(name) {
      return {
        disabled: false,
        textContent: '',
        value: '',
        focus(opts) { focusCalls.push({ name: name, opts: opts }); },
        setSelectionRange() {},
        scrollIntoView(opts) { focusCalls.push({ name: 'scroll:' + name, opts: opts }); },
        getAttribute() { return null; }
      };
    }
    const chatEl = { scrollTop: 0, scrollHeight: 10 };
    const bodyEl = {
      innerHTML: '',
      scrollTop: 0,
      scrollHeight: 10,
      isConnected: true,
      setAttribute() {},
      contains() { return false; },
      querySelector(sel) {
        if (sel === '[data-clan-chat]') return chatEl;
        if (sel.indexOf('[data-clan-tab=') === 0) {
          const m = /data-clan-tab="([^"]+)"/.exec(sel);
          const name = 'tab-' + (m ? m[1] : '');
          return makeFocusEl(name);
        }
        if (sel.indexOf('[data-focus-key=') === 0 || sel.indexOf('[data-clan-act=') === 0 ||
            sel.indexOf('[data-clan-donate-unit]') === 0 || sel === '.cl-donate' || sel === '.cl-confirm' ||
            sel.indexOf('[data-clan-donate-note]') === 0 || sel === '[data-clan-left]' ||
            sel === '[data-clan-roster-count]' || sel.indexOf('[id="') === 0) {
          return makeFocusEl(sel);
        }
        return null;
      }
    };
    const headEl = { innerHTML: '' };
    const sceneEl = {
      isConnected: true,
      addEventListener(type, fn) { handlers[type] = fn; },
      removeEventListener(type, fn) { if (handlers[type] === fn) handlers[type] = null; },
      contains() { return false; },
      setAttribute() {}
    };
    let rootInner = '';
    const sceneRoot = {
      get innerHTML() { return rootInner; },
      set innerHTML(v) { rootInner = String(v || ''); },
      querySelector(sel) {
        if (!rootInner) return null;
        if (sel === '.clan-scene') return sceneEl;
        if (sel === '[data-clan-head]') return headEl;
        if (sel === '[data-clan-body]') return bodyEl;
        return null;
      }
    };
    const hudEl = { style: { display: '' } };
    const doc = {
      hidden: false,
      activeElement: null,
      addEventListener(type, fn) { docHandlers[type] = fn; },
      removeEventListener(type, fn) { if (docHandlers[type] === fn) docHandlers[type] = null; },
      getElementById(id) {
        if (id === 'scene-ui') return sceneRoot;
        if (id === 'hud') return hudEl;
        return null;
      },
      querySelector() { return null; }
    };
    const historyObj = {
      get state() { return histState; },
      pushState(st) { histState = st; histDepth++; },
      back() {
        if (histDepth > 0) { histDepth--; histState = null; }
        Promise.resolve().then(function () {
          if (typeof winHandlers.popstate === 'function') winHandlers.popstate({});
        });
      }
    };
    const ctx = {
      console,
      Promise,
      Date,
      setInterval(fn, ms) { const id = nextTimer++; intervals.set(id, { fn: fn, ms: ms }); return id; },
      clearInterval(id) { if (intervals.has(id)) { intervals.delete(id); } cleared.push(id); },
      setTimeout(fn) { return 0; },
      clearTimeout() {},
      requestAnimationFrame(fn) { fn(); return 0; },
      localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
      document: doc,
      history: historyObj,
      navigator: { onLine: true },
      addEventListener(type, fn) { winHandlers[type] = fn; },
      removeEventListener(type, fn) { if (winHandlers[type] === fn) winHandlers[type] = null; }
    };
    ctx.window = ctx;
    const fakeStateRef = { value: cfg.state === undefined ? null : cfg.state };
    const fake = Object.assign({
      loading: false, error: '', lastSearch: null, lastRating: null,
      applied: null, refreshed: 0
    }, cfg);
    Object.defineProperty(fake, 'state', {
      get() { return fakeStateRef.value; },
      set(v) { fakeStateRef.value = v; },
      enumerable: true
    });
    const toasts = [];
    const stateApi = { formatNumber: (n) => String(Math.floor(Number(n) || 0)) };
    if (cfg.game) stateApi.game = cfg.game;
    if (cfg.th != null) stateApi.thLevel = () => cfg.th;
    if (cfg.gems != null) stateApi.amount = (cur) => (cur === 'gems' ? cfg.gems : 0);
    const busHandlers = {};
    ctx.Sky = {
      State: stateApi,
      Data: { units: cfg.units || {} },
      Audio: { play() {} },
      Bus: {
        on(name, fn) { (busHandlers[name] = busHandlers[name] || []).push(fn); return function () {}; },
        emit(name, payload) { (busHandlers[name] || []).slice().forEach(function (fn) { try { fn(payload); } catch (e) { /* ignore */ } }); }
      },
      UI: {
        toast(text, kind) { toasts.push({ text: text, kind: kind }); }, _style() {}, _icon() { return ''; },
        closeModal() {}, closeSheet() {}, closeShop() {},
        setDockVisible(v) { dockVisible = !!v; },
        openProgress() { fake.progressOpened = (fake.progressOpened || 0) + 1; return true; }
      },
      Clan: {
        state() { return fake.state; },
        loaded() { return !!fake.state; },
        loading() { return !!fake.loading; },
        error() { return String(fake.error || ''); },
        authAvailable() { return cfg.authAvailable !== undefined ? !!cfg.authAvailable : true; },
        roleLabel(r) { return r === 'leader' ? 'Лидер' : r === 'officer' ? 'Офицер' : 'Участник'; },
        errorText(code) {
          const m = { need_citadel: 'Нужна Цитадель 4', offline: 'Нет связи с сервером', bad_target: 'Нельзя выбрать игрока' };
          return m[code] || ('Ошибка: ' + code);
        },
        formatLeft(ms) { return String(ms) + 'мс'; },
        lastSearch() { return fake.lastSearch; },
        lastRating() { return fake.lastRating; },
        search(q) { fake.searchCalls = (fake.searchCalls || 0) + 1; return Promise.resolve(fake.searchRes || { ok: true, clans: [] }); },
        rating() { fake.ratingCalls = (fake.ratingCalls || 0) + 1; return Promise.resolve(fake.lastRating || { ok: true, clans: [] }); },
        refresh() { fake.refreshed++; return Promise.resolve({ ok: true }); },
        apply(cid, msg) { fake.applied = [cid, msg]; return Promise.resolve(fake.applyRes || { ok: true }); },
        create(name, tag, desc) {
          if (!fake.createCalls) fake.createCalls = [];
          fake.createCalls.push([name, tag, desc]);
          return Promise.resolve(fake.createRes || { ok: true });
        },
        invite() { return Promise.resolve({ ok: true }); },
        acceptInvite() { return Promise.resolve({ ok: true }); },
        declineInvite() { return Promise.resolve({ ok: true }); },
        accept() { return Promise.resolve({ ok: true }); },
        reject(id) {
          if (!fake.rejectCalls) fake.rejectCalls = [];
          fake.rejectCalls.push(id);
          return Promise.resolve({ ok: true });
        },
        kick() { return Promise.resolve({ ok: true }); },
        transfer() { return Promise.resolve({ ok: true }); },
        leave() { return Promise.resolve({ ok: true }); },
        disband() { return Promise.resolve({ ok: true }); },
        setRole() { return Promise.resolve({ ok: true }); },
        settings() { return Promise.resolve({ ok: true }); },
        sendChat(text) {
          if (!fake.sendChatCalls) fake.sendChatCalls = [];
          fake.sendChatCalls.push(text);
          return Promise.resolve({ ok: true });
        },
        enterWar(roster) {
          if (!fake.enterWarCalls) fake.enterWarCalls = [];
          fake.enterWarCalls.push(roster);
          return Promise.resolve(fake.enterWarRes || { ok: true });
        },
        cancelWar() {
          fake.cancelWarCalls = (fake.cancelWarCalls || 0) + 1;
          return Promise.resolve({ ok: true });
        },
        attackMirror(id) {
          if (!fake.attackMirrorCalls) fake.attackMirrorCalls = [];
          fake.attackMirrorCalls.push(id);
          return Promise.resolve(fake.attackMirrorRes || { ok: true });
        },
        requestReinforce() {
          fake.reinforceCalls = (fake.reinforceCalls || 0) + 1;
          return Promise.resolve(fake.reinforceRes || { ok: true });
        },
        cancelReinforce(id) {
          if (!fake.cancelCalls) fake.cancelCalls = [];
          fake.cancelCalls.push(id);
          return Promise.resolve(fake.cancelRes || { ok: true });
        },
        donate(req, unit, count) {
          if (!fake.donateCalls) fake.donateCalls = [];
          fake.donateCalls.push([req, unit, count]);
          return Promise.resolve(fake.donateRes || { ok: true });
        },
        fortressInfo() {
          return (fake.state && fake.state.fortress) ||
            { hasFortress: false, capacity: 20, used: 0, free: 20, garrison: [] };
        },
        flushOutbox() { return Promise.resolve(); }
      }
    };
    vm.createContext(ctx);
    vm.runInContext(read('js/core/scenes.js'), ctx, { filename: 'js/core/scenes.js' });
    ctx.Sky.Scenes.register('village', {
      enter() { sceneRoot.innerHTML = '<div class="village-stub">Деревня</div>'; },
      exit() {}
    });
    vm.runInContext(uiSource, ctx, { filename: 'js/ui/clan.js' });
    const h = {
      ctx, UI: ctx.Sky.UI, Clan: ctx.Sky.Clan, bodyEl, headEl, sceneEl, sceneRoot, hudEl, handlers, docHandlers, winHandlers,
      intervals, cleared, focusCalls, fake, toasts, history: historyObj,
      get dockVisible() { return dockVisible; },
      scene() { return ctx.Sky.Scenes.currentName; }
    };
    return h;
  }
  function target(attrs) {
    return {
      disabled: !!attrs.disabled,
      checked: !!attrs.checked,
      value: attrs.value,
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? String(attrs[k]) : null; },
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
      closest(sel) { return sel.indexOf('data-clan') >= 0 ? this : null; }
    };
  }
  function click(h, attrs) {
    h.handlers.click({
      target: target(attrs),
      preventDefault() {}, stopPropagation() {}
    });
  }
  function input(h, attrs) {
    h.handlers.input({ target: target(attrs) });
  }
  function change(h, attrs) {
    h.handlers.change({ target: target(attrs) });
  }
  function buttonTag(html, act) {
    const i = html.indexOf('data-clan-act="' + act + '"');
    if (i < 0) return '';
    const start = html.lastIndexOf('<button', i);
    const end = html.indexOf('>', i);
    return start >= 0 && end >= 0 ? html.slice(start, end + 1) : '';
  }
  function clanStateWith(extra) {
    const st = {
      ok: true, now: 1797840000000, memberId: 'm_1', role: 'leader',
      clan: { id: 'c_1', name: 'Волки', tag: 'WOLF', description: 'Клан', rating: 1000, maxMembers: 100,
        members: [{ id: 'm_1', name: 'Я', role: 'leader', joinedAt: 1 }] },
      can: { manage: true, editProfile: true, editName: true, officers: true, war: true, chat: true },
      applications: [], invites: [], chat: [], rating: { rank: 1, total: 1, rating: 1000, seasonPoints: 0 },
      war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', maxAttacksPerDay: 5, mirrorLimitPerDay: 10, entered: false, waiting: false,
        inRoster: true, matched: false, roster: [], match: null, warDisabled: false },
      lastWar: null
    };
    return Object.assign(st, extra || {});
  }

  /* XSS-экранирование + applyMsg не очищается до вызова */
  {
    const bad = '<img src=x onerror=alert(1)>';
    const clanState = {
      ok: true, now: 1797840000000, memberId: 'm_1', role: 'leader',
      clan: {
        id: 'c_1', name: bad, tag: '<svg>', description: bad, rating: 1000, maxMembers: 100,
        members: [{ id: 'm_1', name: bad, role: 'leader', joinedAt: 1 }]
      },
      can: { manage: true, editProfile: true, editName: true, officers: true, war: true, chat: true },
      applications: [{ id: 'a_1', name: bad, message: bad, at: 1 }],
      invites: [],
      chat: [{ id: 'msg_1', name: bad, role: 'member', text: bad, at: 1 }],
      rating: { rank: 1, total: 1, rating: 1000, seasonPoints: 0 },
      war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', maxRoster: 20, maxAttacksPerDay: 5, mirrorLimitPerDay: 10,
        entered: false, waiting: false, inRoster: true, matched: false, roster: [], match: null, warDisabled: false },
      lastWar: null
    };
    const h = makeHarness({ state: clanState });
    h.UI.openClan('home');
    const html = h.bodyEl.innerHTML;
    check('UI экранирует XSS-строки (имя/тег/описание/заявка/чат)',
      html.indexOf('<img') < 0 && html.indexOf('<svg') < 0 &&
      html.indexOf('&lt;img src=x onerror=alert(1)&gt;') >= 0 &&
      html.indexOf('&lt;svg&gt;') >= 0,
      { rawImg: html.indexOf('<img'), rawSvg: html.indexOf('<svg'), escaped: html.indexOf('&lt;img') });

    const h2 = makeHarness({
      state: {
        ok: true, now: 1797840000000, clan: null, role: null, memberId: null,
        can: { manage: false, editProfile: false, editName: false, officers: false, war: false, chat: false },
        applications: [], invites: [], chat: [], rating: null, lastWar: null,
        war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
          phase: 'active', entered: false, waiting: false, matched: false, roster: [], match: null, warDisabled: false }
      }
    });
    h2.UI.openClan('home');
    click(h2, { 'data-clan-act': 'pick-apply', 'data-clan-id': 'c_1' });
    input(h2, { 'data-clan-input': 'applyMsg', value: 'Хочу в клан!' });
    click(h2, { 'data-clan-act': 'apply-send', 'data-clan-id': 'c_1' });
    await flushTicks(2);
    check('UI: сообщение заявки передаётся в C.apply до очистки',
      !!h2.fake.applied && h2.fake.applied[0] === 'c_1' && h2.fake.applied[1] === 'Хочу в клан!',
      h2.fake.applied);
  }

  /* состояния загрузки/ошибки */
  {
    const loadingCfg = { state: null, loading: true, error: '' };
    const h = makeHarness(loadingCfg);
    h.UI.openClan('home');
    check('UI: состояние загрузки отображается',
      /Загружа|Загруз|загруж/i.test(h.bodyEl.innerHTML), h.bodyEl.innerHTML.slice(0, 200));
    h.fake.loading = false;
    h.fake.error = 'need_citadel';
    h.UI._clanRefresh();
    check('UI: состояние ошибки отображается с понятным текстом и повтором',
      h.bodyEl.innerHTML.indexOf('Цитадель 4') >= 0 &&
      h.bodyEl.innerHTML.indexOf('cl-bad') >= 0 &&
      h.bodyEl.innerHTML.indexOf('data-clan-act="refresh-all"') >= 0,
      h.bodyEl.innerHTML.slice(0, 300));
  }

  /* таймеры/polling/фокус */
  {
    const st = {
      ok: true, now: 1797840000000, memberId: 'm_1', role: 'leader',
      clan: { id: 'c_1', name: 'Волки', tag: 'WOLF', description: 'Клан', rating: 1000, maxMembers: 100,
        members: [{ id: 'm_1', name: 'Я', role: 'leader', joinedAt: 1 }] },
      can: { manage: true, editProfile: true, editName: true, officers: true, war: true, chat: true },
      applications: [], invites: [], chat: [], rating: { rank: 1, total: 1, rating: 1000, seasonPoints: 0 },
      war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', maxAttacksPerDay: 5, mirrorLimitPerDay: 10, entered: false, waiting: false,
        inRoster: true, matched: false, roster: [], match: null, warDisabled: false },
      lastWar: null
    };
    const h = makeHarness({ state: st, lastRating: { ok: true, clans: [] } });
    h.UI.openClan('home');
    check('UI: таймеры тика/поллинга запускаются при открытии (2 интервала)',
      h.intervals.size >= 2, Array.from(h.intervals.values()).map(x => x.ms));
    click(h, { 'data-clan-tab': 'rating' });
    check('UI: фокус на вкладке после переключения',
      h.focusCalls.some(f => f.name === 'tab-rating' && f.opts && f.opts.preventScroll === true),
      h.focusCalls);
    h.UI.closeClan(true);
    check('UI: закрытие останавливает таймеры (clearInterval)',
      h.intervals.size === 0 && h.cleared.length >= 2,
      { intervals: h.intervals.size, cleared: h.cleared });
  }

  /* подкрепления: чат, запросы, форма отправки войск */
  {
    const baseChat = [
      { id: 'r1', kind: 'request', name: 'Друг', role: 'officer', text: 'Помогите <b>', at: 1797840000000, mine: false, open: true, remaining: 5 },
      { id: 'r3', kind: 'request', name: 'Старый', role: 'member', text: 'Уже всё', at: 1797840000000, mine: false, open: false, remaining: 0 }
    ];
    const st = clanStateWith({
      fortress: { hasFortress: true, capacity: 20, used: 4, free: 16, garrison: [] },
      chat: baseChat
    });
    const h = makeHarness({ state: st });
    h.UI.openClan('chat');
    const html = h.bodyEl.innerHTML;
    check('UI подкрепления: вместимость, кнопка запроса, карточка request, donate/cancel, закрытый запрос',
      html.indexOf('Подкрепления: 4/20') >= 0 &&
      /data-clan-act="reinforce-request"/.test(html) &&
      html.indexOf('Запросить подкрепление') >= 0 &&
      /data-clan-act="reinforce-donate"[^>]*data-request="r1"/.test(html) &&
      html.indexOf('Отправить войска') >= 0 &&
      html.indexOf('Свободно мест: 5') >= 0 &&
      html.indexOf('Запрос закрыт') >= 0 &&
      html.indexOf('Помогите &lt;b&gt;') >= 0 && html.indexOf('<b>Помогите') < 0,
      html.slice(0, 500));

    const stMine = clanStateWith({
      fortress: { hasFortress: true, capacity: 20, used: 4, free: 16, garrison: [] },
      chat: [{ id: 'r2', kind: 'request', name: 'Я', role: 'leader', text: 'Нужны войска', at: 1797840000000, mine: true, open: true, remaining: 16 }]
    });
    const hm = makeHarness({ state: stMine });
    hm.UI.openClan('chat');
    check('UI подкрепления: свой открытый запрос — кнопка отмены в чате и заголовке',
      /data-clan-act="reinforce-cancel"/.test(hm.bodyEl.innerHTML) &&
      /data-request="r2"/.test(hm.bodyEl.innerHTML) &&
      hm.bodyEl.innerHTML.indexOf('Отменить запрос') >= 0);
    click(hm, { 'data-clan-act': 'reinforce-cancel', 'data-request': 'r2' });
    await flushTicks(2);
    check('UI подкрепления: reinforce-cancel вызывает C.cancelReinforce',
      hm.fake.cancelCalls && hm.fake.cancelCalls.length === 1 && hm.fake.cancelCalls[0] === 'r2',
      hm.fake.cancelCalls);

    const stNoF = clanStateWith({ fortress: { hasFortress: false, capacity: 20, used: 0, free: 20, garrison: [] } });
    const hnf = makeHarness({ state: stNoF });
    hnf.UI.openClan('chat');
    check('UI подкрепления: без крепости кнопка запроса disabled с подписью',
      hnf.bodyEl.innerHTML.indexOf('Нужна Небесная крепость') >= 0 &&
      /disabled/.test(buttonTag(hnf.bodyEl.innerHTML, 'reinforce-request')),
      buttonTag(hnf.bodyEl.innerHTML, 'reinforce-request'));

    const stFull = clanStateWith({ fortress: { hasFortress: true, capacity: 20, used: 20, free: 0, garrison: [] } });
    const hf = makeHarness({ state: stFull });
    hf.UI.openClan('chat');
    check('UI подкрепления: полная крепость — кнопка disabled «Крепость полна»',
      hf.bodyEl.innerHTML.indexOf('Крепость полна') >= 0 &&
      /disabled/.test(buttonTag(hf.bodyEl.innerHTML, 'reinforce-request')),
      buttonTag(hf.bodyEl.innerHTML, 'reinforce-request'));

    const hr = makeHarness({ state: clanStateWith({ fortress: { hasFortress: true, capacity: 20, used: 4, free: 16, garrison: [] } }) });
    hr.UI.openClan('chat');
    click(hr, { 'data-clan-act': 'reinforce-request' });
    await flushTicks(2);
    check('UI подкрепления: reinforce-request вызывает C.requestReinforce',
      hr.fake.reinforceCalls === 1, hr.fake.reinforceCalls);
  }

  /* форма отправки подкрепления */
  {
    const units = {
      knight: { id: 'knight', name: 'Рыцарь', kind: 'troop', housing: 1 },
      archer: { id: 'archer', name: 'Лучница', kind: 'troop', housing: 1 },
      giant: { id: 'giant', name: 'Великан', kind: 'troop', housing: 5 },
      hero: { id: 'hero', name: 'Герой', kind: 'hero', housing: 1 }
    };
    const st = clanStateWith({
      fortress: { hasFortress: true, capacity: 20, used: 15, free: 5, garrison: [] },
      chat: [{ id: 'r1', kind: 'request', name: 'Друг', role: 'officer', text: 'Нужны войска', at: 1797840000000, mine: false, open: true, remaining: 5 }]
    });
    const h = makeHarness({
      state: st,
      units: units,
      game: { resources: { gold: 0, elixir: 0, dark: 0, gems: 0 }, army: { knight: 10, archer: 0, giant: 2, hero: 1 } }
    });
    h.UI.openClan('chat');
    click(h, { 'data-clan-act': 'reinforce-donate', 'data-request': 'r1' });
    let html = h.bodyEl.innerHTML;
    check('UI подкрепление: форма с именем получателя, селектом войск, max и подсказкой',
      html.indexOf('Подкрепление для Друг') >= 0 &&
      html.indexOf('Войска спишутся из твоей армии и перейдут в гарнизон Небесной крепости игрока Друг.') >= 0 &&
      /data-clan-donate-unit/.test(html) &&
      /<option value="knight" selected>/.test(html) &&
      /Рыцарь — в армии 10, занимает 1 мест/.test(html) &&
      /data-clan-input="donateCount"/.test(html) &&
      /max="5"/.test(html) &&
      html.indexOf('У Друг свободно 5 мест. Выбрано: Рыцарь ×1 · нужно 1 мест. Максимум: 5. После отправки в твоей армии останется 9.') >= 0 &&
      html.indexOf('Отправить: Рыцарь ×1') >= 0 &&
      !/value="hero"/.test(html) && !/value="archer"/.test(html),
      html.slice(html.indexOf('Подкрепление для Друг'), html.indexOf('Подкрепление для Друг') + 900));

    change(h, { 'data-clan-donate-unit': '', value: 'giant' });
    html = h.bodyEl.innerHTML;
    check('UI подкрепление: смена войска пересчитывает max по housing',
      /max="1"/.test(html) && /Великан — в армии 2, занимает 5 мест/.test(html) && /value="giant" selected/.test(html) &&
      html.indexOf('Выбрано: Великан ×1 · нужно 5 мест. Максимум: 1.') >= 0,
      html.slice(html.indexOf('Подкрепление для Друг'), html.indexOf('Подкрепление для Друг') + 900));

    input(h, { 'data-clan-input': 'donateCount', value: '10' });
    click(h, { 'data-clan-act': 'donate-send', 'data-request': 'r1' });
    await flushTicks(2);
    check('UI подкрепление: donate-send вызывает C.donate с ограничением count',
      h.fake.donateCalls && h.fake.donateCalls.length === 1 &&
      h.fake.donateCalls[0][0] === 'r1' && h.fake.donateCalls[0][1] === 'giant' && h.fake.donateCalls[0][2] === 1,
      h.fake.donateCalls);
    check('UI подкрепление: после успеха форма закрывается и тост с именем/количеством',
      h.bodyEl.innerHTML.indexOf('Подкрепление для Друг') < 0 &&
      h.toasts.some(t => /Войска отправлены: Великан ×1 → Друг/.test(t.text)),
      h.toasts);

    const h2 = makeHarness({
      state: JSON.parse(JSON.stringify(st)),
      units: units,
      game: { resources: { gold: 0, elixir: 0, dark: 0, gems: 0 }, army: { knight: 10, giant: 2 } }
    });
    h2.fake.donateRes = { ok: false, error: 'fortress_full', remaining: 2 };
    h2.UI.openClan('chat');
    click(h2, { 'data-clan-act': 'reinforce-donate', 'data-request': 'r1' });
    click(h2, { 'data-clan-act': 'donate-send', 'data-request': 'r1' });
    await flushTicks(2);
    check('UI подкрепление: при ошибке форма и черновик остаются, ошибка рядом с формой',
      h2.fake.donateCalls && h2.fake.donateCalls.length === 1 &&
      h2.bodyEl.innerHTML.indexOf('Подкрепление для Друг') >= 0 &&
      h2.bodyEl.innerHTML.indexOf('В крепости осталось 2 свободных мест — уменьши количество.') >= 0,
      { calls: h2.fake.donateCalls, hasForm: h2.bodyEl.innerHTML.indexOf('Подкрепление для Друг') });

    const h3 = makeHarness({ state: JSON.parse(JSON.stringify(st)), units: units, game: { resources: {}, army: {} } });
    h3.UI.openClan('chat');
    click(h3, { 'data-clan-act': 'reinforce-donate', 'data-request': 'r1' });
    check('UI подкрепление: без войск — сообщение и кнопка отмены',
      h3.bodyEl.innerHTML.indexOf('В армии нет войск для подкрепления') >= 0 &&
      /data-clan-act="donate-cancel"/.test(h3.bodyEl.innerHTML));

    const h5 = makeHarness({ state: JSON.parse(JSON.stringify(st)), units: units, game: { resources: {}, army: { knight: 10 } } });
    h5.UI.openClan('chat');
    click(h5, { 'data-clan-act': 'reinforce-donate', 'data-request': 'r1' });
    click(h5, { 'data-clan-act': 'donate-cancel' });
    check('UI подкрепление: donate-cancel закрывает форму',
      h5.bodyEl.innerHTML.indexOf('Подкрепление для Друг') < 0);

    const h4 = makeHarness({
      state: JSON.parse(JSON.stringify(st)),
      units: units,
      game: { resources: {}, army: { knight: 10 } }
    });
    h4.UI.openClan('chat');
    click(h4, { 'data-clan-act': 'reinforce-donate', 'data-request': 'r1' });
    check('UI подкрепление: клик по «Отправить войска» фокусирует форму и скроллит к ней',
      h4.focusCalls.some(f => f.name === '[data-clan-donate-unit]') &&
      h4.focusCalls.some(f => f.name === 'scroll:.cl-donate'),
      h4.focusCalls);
    h4.UI._clanRefresh();
    check('UI подкрепление: polling с открытым запросом не закрывает форму',
      h4.bodyEl.innerHTML.indexOf('Подкрепление для Друг') >= 0 &&
      h4.bodyEl.innerHTML.indexOf('Запрос уже закрыт') < 0);
    h4.fake.state.chat[0].open = false;
    h4.UI._clanRefresh();
    check('UI подкрепление: закрытый запрос сбрасывает форму и показывает уведомление',
      h4.bodyEl.innerHTML.indexOf('Подкрепление для Друг') < 0 &&
      h4.bodyEl.innerHTML.indexOf('Запрос уже закрыт — возможно, крепость заполнена или запрос отменён. Войска не отправлены.') >= 0);
  }

  /* награды войны: тексты toFortress / skipped / описание */
  {
    const lastWarFort = {
      outcome: 'win', points: 12, oppPoints: 7, seasonId: 's1', at: 1,
      opponent: { tag: 'ENEMY', name: 'Враги' },
      reward: { outcome: 'win', toFortress: true, gems: 25, gold: 100, elixir: 50, dark: 10 }
    };
    const h = makeHarness({ state: clanStateWith({ lastWar: lastWarFort }) });
    h.UI.openClan('war');
    const html = h.bodyEl.innerHTML;
    check('UI война: награда в Казне войны Небесной крепости (toFortress) и описание 100%/25%/25 алмаз',
      html.indexOf('Награда в Казне войны Небесной крепости: +25 алмазов · +100 золота · +50 эфира · +10 мрака') >= 0 &&
      html.indexOf('Награда уже в Казне войны Небесной крепости. Забери её: Небесная крепость → «Казна войны» → «Забрать награды».') >= 0 &&
      html.indexOf('Начислена автоматически') < 0 &&
      html.indexOf('100%') >= 0 && html.indexOf('25%') >= 0 && html.indexOf('25 алмаз') >= 0 &&
      html.indexOf('Как идут очки') >= 0 && html.indexOf('Награда за войну') >= 0 &&
      html.indexOf('5 атак в день') >= 0 && html.indexOf('00:00 по Москве') >= 0,
      html.slice(0, 700));

    const ho = makeHarness({ state: clanStateWith({ lastWar: Object.assign({}, lastWarFort, {
      reward: { outcome: 'win', toFortress: false, gems: 25, gold: 100 }
    }) }) });
    ho.UI.openClan('war');
    check('UI война: toFortress=false — старый текст начисления и «Склады заполнены на 100%»',
      ho.bodyEl.innerHTML.indexOf('Склады заполнены на 100%') >= 0 &&
      ho.bodyEl.innerHTML.indexOf('Награда начислена автоматически') >= 0 &&
      ho.bodyEl.innerHTML.indexOf('Награда в Казне войны Небесной крепости:') < 0,
      ho.bodyEl.innerHTML.slice(0, 500));

    const hs = makeHarness({ state: clanStateWith({ lastWar: Object.assign({}, lastWarFort, {
      reward: { outcome: 'win', toFortress: true, skipped: 'flagged' }
    }) }) });
    hs.UI.openClan('war');
    check('UI война: skipped-награда не пишет «Начислена автоматически»',
      hs.bodyEl.innerHTML.indexOf('Награда не начислена') >= 0 &&
      hs.bodyEl.innerHTML.indexOf('Начислена автоматически') < 0,
      hs.bodyEl.innerHTML.slice(0, 500));

    const matchReward = { outcome: 'win', toFortress: true, gems: 25, gold: 200, elixir: 100, dark: 20 };
    const stMatch = clanStateWith({
      war: {
        seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', maxAttacksPerDay: 5, mirrorLimitPerDay: 10, entered: true, waiting: false,
        inRoster: true, matched: true, roster: [], warDisabled: false,
        match: {
          finalized: true, outcome: 'win', pointsSelf: 30, pointsOpponent: 10,
          inRoster: true, canAttack: false, attacksToday: 5, attacksLeftToday: 0,
          myStats: { points: 15, attacks: 5 },
          opponent: { tag: 'ENEMY', name: 'Враги' },
          reward: matchReward, defenders: [], log: []
        }
      }
    });
    const hmatch = makeHarness({ state: stMatch });
    hmatch.UI.openClan('war');
    check('UI война: матч завершён — награда в Казне войны Небесной крепости и новый маршрут',
      hmatch.bodyEl.innerHTML.indexOf('Награда в Казне войны Небесной крепости: +25 алмазов · +200 золота') >= 0 &&
      hmatch.bodyEl.innerHTML.indexOf('Награда уже в Казне войны Небесной крепости. Забери её: Небесная крепость → «Казна войны» → «Забрать награды».') >= 0 &&
      hmatch.bodyEl.innerHTML.indexOf('Начислена автоматически') < 0,
      hmatch.bodyEl.innerHTML.slice(0, 700));
  }

  /* P0-1: без клана — порядок блоков, вводный блок, чек-лист, кулдаун */
  {
    const baseNoClan = {
      ok: true, now: 1797840000000, clan: null, role: null, memberId: null,
      can: { manage: false, editProfile: false, editName: false, officers: false, war: false, chat: false },
      applications: [], invites: [], chat: [], rating: null, lastWar: null,
      war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', entered: false, waiting: false, matched: false, roster: [], match: null, warDisabled: false }
    };
    const st = Object.assign({}, baseNoClan, { cooldownUntil: Date.now() + 3600000 });
    const h = makeHarness({ state: st, th: 3, gems: 20 });
    h.UI.openClan('home');
    let html = h.bodyEl.innerHTML;
    check('UI без клана: поиск выше создания, вводный блок и чек-лист требований',
      html.indexOf('Как вступить в клан') >= 0 &&
      html.indexOf('Найти клан') >= 0 && html.indexOf('Найти клан') < html.indexOf('Создать клан') &&
      html.indexOf('Найти клан — доступно сразу') >= 0 &&
      html.indexOf('Создать свой клан — нужна Цитадель 4 и 50 алмазов') >= 0 &&
      html.indexOf('Построй её: «Строить» → «Армия» → «Небесная крепость» (Цитадель 4)') >= 0 &&
      html.indexOf('Цитадель 4 — у тебя Цитадель 3') >= 0 &&
      html.indexOf('50 алмазов — у тебя 20, не хватает 30') >= 0 &&
      html.indexOf('Вступление — по заявке. Лидер или офицер рассмотрит её и примет решение. Можно отправить заявки в несколько кланов — до 3 одновременно.') >= 0,
      html.slice(0, 900));
    check('UI без клана: кулдаун после выхода показывается',
      html.indexOf('После выхода из клана вступить или создать клан можно будет через') >= 0);

    input(h, { 'data-clan-input': 'createName', value: 'Волки' });
    input(h, { 'data-clan-input': 'createTag', value: 'WOLF' });
    click(h, { 'data-clan-act': 'create' });
    await flushTicks(1);
    html = h.bodyEl.innerHTML;
    check('UI создание: при нехватке требований C.create не вызывается и ошибка у формы',
      !h.fake.createCalls && html.indexOf('Пока не хватает: Цитадель 4 и 30 алмазов.') >= 0 &&
      html.indexOf('data-clan-act="confirm-yes"') < 0,
      { calls: h.fake.createCalls, err: html.slice(html.indexOf('cl-create-card'), html.indexOf('cl-create-card') + 900) });

    const hReady = makeHarness({ state: Object.assign({}, baseNoClan), th: 4, gems: 50 });
    hReady.UI.openClan('home');
    check('UI создание: чек-лист готовности',
      hReady.bodyEl.innerHTML.indexOf('Цитадель 4 — готово') >= 0 &&
      hReady.bodyEl.innerHTML.indexOf('50 алмазов — хватает') >= 0);
  }

  /* P0-4: подтверждение создания клана, busy и защита от двойного клика */
  {
    const noClanSt = {
      ok: true, now: 1797840000000, clan: null, role: null, memberId: null,
      can: { manage: false, editProfile: false, editName: false, officers: false, war: false, chat: false },
      applications: [], invites: [], chat: [], rating: null, lastWar: null,
      war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', entered: false, waiting: false, matched: false, roster: [], match: null, warDisabled: false }
    };
    const h = makeHarness({ state: Object.assign({}, noClanSt), th: 4, gems: 50 });
    h.UI.openClan('home');
    input(h, { 'data-clan-input': 'createName', value: 'Волки' });
    input(h, { 'data-clan-input': 'createTag', value: 'WOLF' });
    input(h, { 'data-clan-input': 'createDesc', value: 'Описание' });
    click(h, { 'data-clan-act': 'create' });
    let html = h.bodyEl.innerHTML;
    check('UI создание: inline-подтверждение с текстом и кнопкой «Создать за 50 алмазов»',
      html.indexOf('Создать клан «Волки» ([WOLF])? Ты станешь лидером. Создание сразу спишет 50 алмазов.') >= 0 &&
      html.indexOf('Создать за 50 алмазов') >= 0 &&
      !h.fake.createCalls,
      html.slice(html.indexOf('cl-confirm'), html.indexOf('cl-confirm') + 500));
    click(h, { 'data-clan-act': 'confirm-no' });
    await flushTicks(1);
    check('UI создание: confirm-no не вызывает C.create',
      !h.fake.createCalls && h.bodyEl.innerHTML.indexOf('data-clan-act="confirm-yes"') < 0);
    click(h, { 'data-clan-act': 'create' });
    click(h, { 'data-clan-act': 'confirm-yes' });
    check('UI создание: во время запроса кнопка подтверждения disabled и «Создаём…»',
      h.bodyEl.innerHTML.indexOf('Создаём…') >= 0 &&
      /disabled[^>]*>Создаём…|Создаём…[^<]*/.test(h.bodyEl.innerHTML) &&
      /data-clan-act="confirm-yes"[^>]*disabled/.test(h.bodyEl.innerHTML),
      buttonTag(h.bodyEl.innerHTML, 'confirm-yes'));
    click(h, { 'data-clan-act': 'confirm-yes' });
    await flushTicks(2);
    check('UI создание: confirm-yes вызывает C.create один раз и тост успеха',
      h.fake.createCalls && h.fake.createCalls.length === 1 &&
      h.fake.createCalls[0][0] === 'Волки' && h.fake.createCalls[0][1] === 'WOLF' && h.fake.createCalls[0][2] === 'Описание' &&
      h.toasts.some(t => t.text === 'Клан создан! Теперь пригласи игроков или напиши в чат.'),
      { calls: h.fake.createCalls, toasts: h.toasts });

    const hErr = makeHarness({ state: Object.assign({}, noClanSt), th: 4, gems: 50 });
    hErr.fake.createRes = { ok: false, error: 'name_taken' };
    hErr.UI.openClan('home');
    input(hErr, { 'data-clan-input': 'createName', value: 'Волки' });
    input(hErr, { 'data-clan-input': 'createTag', value: 'WOLF' });
    click(hErr, { 'data-clan-act': 'create' });
    click(hErr, { 'data-clan-act': 'confirm-yes' });
    await flushTicks(2);
    check('UI создание: ошибка оставляет поля, закрывает confirm и показывает ошибку у формы',
      hErr.bodyEl.innerHTML.indexOf('Ошибка: name_taken') >= 0 &&
      hErr.bodyEl.innerHTML.indexOf('value="Волки"') >= 0 &&
      hErr.bodyEl.innerHTML.indexOf('data-clan-act="confirm-yes"') < 0,
      hErr.bodyEl.innerHTML.slice(0, 400));
  }

  /* P0-3: состояния заявок в поиске и already_applied */
  {
    const noClanSt = {
      ok: true, now: 1797840000000, clan: null, role: null, memberId: null,
      can: { manage: false, editProfile: false, editName: false, officers: false, war: false, chat: false },
      applications: [], invites: [], chat: [], rating: null, lastWar: null,
      war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', entered: false, waiting: false, matched: false, roster: [], match: null, warDisabled: false }
    };
    const lastSearch = { q: 'Волк', clans: [
      { id: 'c_full', tag: 'FULL', name: 'Полный', members: 100, maxMembers: 100, rating: 1 },
      { id: 'c_ok', tag: 'OK', name: 'Открытый', members: 5, maxMembers: 100, rating: 10, seasonPoints: 3 },
      { id: 'c_sent', tag: 'SENT', name: 'Отправленный', members: 5, maxMembers: 100, rating: 5 }
    ] };
    const h = makeHarness({ state: Object.assign({}, noClanSt), lastSearch: lastSearch });
    h.UI.openClan('home');
    let html = h.bodyEl.innerHTML;
    const fullTag = buttonTag(html.slice(html.indexOf('data-clan-id="c_full"') - 200), 'pick-apply');
    check('UI заявки: подпись прошлого поиска, «Мест нет» disabled',
      html.indexOf('Результаты по запросу «Волк»') >= 0 &&
      html.indexOf('Мест нет') >= 0 && /disabled/.test(fullTag),
      fullTag);
    click(h, { 'data-clan-act': 'pick-apply', 'data-clan-id': 'c_ok' });
    html = h.bodyEl.innerHTML;
    check('UI заявки: выбранный клан — «Выбрано» disabled и отдельная форма с заголовком',
      html.indexOf('Заявка в [OK] Открытый') >= 0 &&
      html.indexOf('Выбрано') >= 0 &&
      /data-clan-id="c_ok"[^>]*disabled/.test(html) &&
      /data-clan-act="apply-send"[^>]*data-clan-id="c_ok"/.test(html),
      html.slice(html.indexOf('cl-apply-form'), html.indexOf('cl-apply-form') + 500));
    input(h, { 'data-clan-input': 'applyMsg', value: 'Хочу в клан!' });
    click(h, { 'data-clan-act': 'apply-send', 'data-clan-id': 'c_ok' });
    await flushTicks(2);
    html = h.bodyEl.innerHTML;
    check('UI заявки: после отправки кнопка «Заявка отправлена» disabled и тост с названием',
      h.fake.applied && h.fake.applied[0] === 'c_ok' && h.fake.applied[1] === 'Хочу в клан!' &&
      html.indexOf('Заявка отправлена') >= 0 &&
      /data-clan-id="c_ok"[^>]*disabled/.test(html) &&
      h.toasts.some(t => t.text === 'Заявка в [OK] Открытый отправлена'),
      { applied: h.fake.applied, toasts: h.toasts });

    h.fake.applyRes = { ok: false, error: 'already_applied' };
    click(h, { 'data-clan-act': 'pick-apply', 'data-clan-id': 'c_sent' });
    click(h, { 'data-clan-act': 'apply-send', 'data-clan-id': 'c_sent' });
    await flushTicks(2);
    html = h.bodyEl.innerHTML;
    check('UI заявки: already_applied тоже помечает «Заявка отправлена»',
      /data-clan-id="c_sent"[^>]*disabled/.test(html) &&
      html.indexOf('data-clan-act="apply-send"') < 0,
      html.slice(html.indexOf('c_sent') - 100, html.indexOf('c_sent') + 300));
  }

  /* P0-2 / P1-9: закреплённые запросы, 50 сообщений, время, кнопка чата */
  {
    const msgs = [];
    for (let i = 0; i < 60; i++) {
      msgs.push({ id: 'm' + i, name: 'Игрок', role: 'member', text: 'm' + i, at: 1797840000000 - i * 1000 });
    }
    msgs.push({ id: 'r1', kind: 'request', name: 'Друг', role: 'officer', text: 'Нужны войска', at: 1797840000000, mine: false, open: true, remaining: 5 });
    msgs.push({ id: 'r2', kind: 'request', name: 'Я', role: 'leader', text: 'Мой запрос', at: 1797840000000, mine: true, open: true, remaining: 10 });
    msgs.push({ id: 'r3', kind: 'request', name: 'Старый', role: 'member', text: 'Закрытый', at: 1797840000000 - 86400000, mine: false, open: false, remaining: 0 });
    const st = clanStateWith({
      fortress: { hasFortress: true, capacity: 20, used: 4, free: 16, garrison: [] },
      chat: msgs
    });
    const h = makeHarness({ state: st });
    h.UI.openClan('chat');
    const html = h.bodyEl.innerHTML;
    const pinIdx = html.indexOf('class="cl-req-pin"');
    const chatIdx = html.indexOf('data-clan-chat');
    const cancelCount = (html.match(/data-clan-act="reinforce-cancel"/g) || []).length;
    check('UI чат: закреплённый блок над лентой, входящие и свой запрос, без дубля отмены',
      pinIdx >= 0 && chatIdx > pinIdx &&
      html.indexOf('Просят подкрепление: 1') >= 0 &&
      html.indexOf('Твой запрос открыт') >= 0 &&
      html.indexOf('Свободно мест: 5') >= 0 &&
      html.indexOf('Свободно мест: 10') >= 0 &&
      cancelCount === 1 &&
      html.indexOf('data-clan-act="reinforce-request"') < 0,
      { pinIdx: pinIdx, chatIdx: chatIdx, cancelCount: cancelCount });
    const chatStart = html.indexOf('data-clan-chat');
    const chatEnd = html.indexOf('data-clan-input="chatText"');
    const feed = html.slice(chatStart, chatEnd);
    check('UI чат: до 50 сообщений, открытые запросы не дублируются в ленте, закрытый остаётся в истории',
      feed.indexOf('m59') >= 0 && feed.indexOf('>m0<') < 0 &&
      feed.indexOf('Нужны войска') < 0 && feed.indexOf('Мой запрос') < 0 &&
      feed.indexOf('Закрытый') >= 0 && feed.indexOf('Запрос закрыт') >= 0 &&
      html.indexOf('Нужны войска') >= 0 && html.indexOf('Мой запрос') >= 0,
      feed.slice(0, 300));
    check('UI чат: время сегодня ЧЧ:ММ и другой день ДД.ММ ЧЧ:ММ, пустая кнопка отправки disabled',
      /<small>\d{2}:\d{2}<\/small>/.test(feed) &&
      /<small>\d{2}\.\d{2} \d{2}:\d{2}<\/small>/.test(feed) &&
      /disabled/.test(buttonTag(html, 'chat-send')),
      buttonTag(html, 'chat-send'));
    input(h, { 'data-clan-input': 'chatText', value: 'Привет' });
    h.UI._clanRefresh();
    check('UI чат: при вводе текста кнопка отправки становится активной',
      !/disabled/.test(buttonTag(h.bodyEl.innerHTML, 'chat-send')));
  }

  /* P0-2: форма доната выше чата */
  {
    const units = { knight: { id: 'knight', name: 'Рыцарь', kind: 'troop', housing: 1 } };
    const st = clanStateWith({
      fortress: { hasFortress: true, capacity: 20, used: 4, free: 16, garrison: [] },
      chat: [{ id: 'r1', kind: 'request', name: 'Друг', role: 'officer', text: 'Нужны войска', at: 1797840000000, mine: false, open: true, remaining: 5 }]
    });
    const h = makeHarness({ state: st, units: units, game: { resources: {}, army: { knight: 10 } } });
    h.UI.openClan('chat');
    click(h, { 'data-clan-act': 'reinforce-donate', 'data-request': 'r1' });
    const html = h.bodyEl.innerHTML;
    check('UI донат: форма выше ленты чата, заголовок с именем получателя',
      html.indexOf('class="cl-card cl-donate"') >= 0 &&
      html.indexOf('Подкрепление для Друг') >= 0 &&
      html.indexOf('class="cl-card cl-donate"') < html.indexOf('data-clan-chat'),
      { form: html.indexOf('cl-donate'), chat: html.indexOf('data-clan-chat') });
  }

  /* P0-5: правила войны, баннер атак, подписи кнопок, ошибка не пропадает при refresh */
  {
    const matchState = function (matchExtra, warExtra) {
      const war = Object.assign({
        seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', maxAttacksPerDay: 5, mirrorLimitPerDay: 10, entered: true, waiting: false,
        inRoster: true, matched: true, roster: ['m_1'], warDisabled: false
      }, warExtra || {});
      war.match = Object.assign({
        finalized: false, outcome: null, pointsSelf: 5, pointsOpponent: 3,
        inRoster: true, canAttack: true, attacksToday: 1, attacksLeftToday: 4,
        myStats: { points: 3, attacks: 1 },
        opponent: { tag: 'ENEMY', name: 'Враги' },
        defenders: [
          { mirrorId: 'd1', name: 'Цель 1', th: 4, trophies: 100, lostPoints: 2, attacksToday: 2, attackedByMeToday: false, mirrorLimitPerDay: 10 },
          { mirrorId: 'd2', name: 'Цель 2', th: 4, trophies: 100, lostPoints: 2, attacksToday: 10, attackedByMeToday: false, mirrorLimitPerDay: 10 },
          { mirrorId: 'd3', name: 'Цель 3', th: 4, trophies: 100, lostPoints: 2, attacksToday: 1, attackedByMeToday: true, mirrorLimitPerDay: 10 }
        ],
        log: []
      }, matchExtra || {});
      return clanStateWith({ war: war });
    };
    const h = makeHarness({ state: matchState() });
    h.UI.openClan('war');
    let html = h.bodyEl.innerHTML;
    check('UI война: правила (5/день, 10/зеркало, 00:00 Москвы, 100%/25%/25 алмазов) и шапка про зеркало',
      html.indexOf('Зеркало — замороженная копия базы соперника. Атакуй зеркала и приноси очки клану.') >= 0 &&
      html.indexOf('Как идут очки') >= 0 && html.indexOf('Награда за войну') >= 0 &&
      html.indexOf('5 атак в день') >= 0 &&
      html.indexOf('Одно зеркало до 10 атак в день всем кланом') >= 0 &&
      html.indexOf('00:00 по Москве') >= 0 &&
      html.indexOf('100%') >= 0 && html.indexOf('25%') >= 0 && html.indexOf('25 алмаз') >= 0,
      html.slice(0, 900));
    check('UI война: баннер атак, подписи кнопок и «атак по зеркалу сегодня» в каждой строке',
      html.indexOf('Осталось атак сегодня: 4 из 5') >= 0 &&
      html.indexOf('атак по зеркалу сегодня: 2/10') >= 0 &&
      html.indexOf('атак по зеркалу сегодня: 10/10') >= 0 &&
      html.indexOf('атак по зеркалу сегодня: 1/10') >= 0 &&
      html.indexOf('Лимит зеркала (10/10)') >= 0 &&
      html.indexOf('Ты атаковал сегодня') >= 0 &&
      html.indexOf('Состав войны (1)') >= 0 && html.indexOf('Я (ты)') >= 0,
      html.slice(html.indexOf('Зеркала соперника'), html.indexOf('Зеркала соперника') + 900));

    const hEx = makeHarness({ state: matchState({ attacksToday: 5, attacksLeftToday: 0 }) });
    hEx.UI.openClan('war');
    check('UI война: исчерпан лимит атак — баннер и подпись кнопки',
      hEx.bodyEl.innerHTML.indexOf('Лимит атак на сегодня исчерпан. Новые атаки — после 00:00 по Москве.') >= 0 &&
      hEx.bodyEl.innerHTML.indexOf('Лимит атак на сегодня') >= 0,
      hEx.bodyEl.innerHTML.slice(hEx.bodyEl.innerHTML.indexOf('Зеркала соперника'), hEx.bodyEl.innerHTML.indexOf('Зеркала соперника') + 600));

    const hNo = makeHarness({ state: matchState({ attacksToday: 1, attacksLeftToday: 4, canAttack: false }) });
    hNo.UI.openClan('war');
    check('UI война: canAttack=false — «Сейчас атаки недоступны.» и подпись кнопки',
      hNo.bodyEl.innerHTML.indexOf('Сейчас атаки недоступны.') >= 0 &&
      hNo.bodyEl.innerHTML.indexOf('Атаки недоступны') >= 0);

    const hOut = makeHarness({ state: matchState({ inRoster: false }, { inRoster: false }) });
    hOut.UI.openClan('war');
    check('UI война: не в составе — понятный текст и кнопка «Не в составе»',
      hOut.bodyEl.innerHTML.indexOf('Ты не в составе этой войны. Попроси лидера или офицера включить тебя в следующий состав.') >= 0 &&
      hOut.bodyEl.innerHTML.indexOf('Не в составе') >= 0);

    const hLoss = makeHarness({ state: matchState({
      finalized: true, outcome: 'lose',
      reward: { outcome: 'lose', toFortress: true, gems: 25, gold: 100 }
    }) });
    hLoss.UI.openClan('war');
    check('UI война: завершённая начисленная награда — cl-ok независимо от поражения',
      /class="cl-ok">Награда в Казне войны Небесной крепости: \+25 алмазов · \+100 золота/.test(hLoss.bodyEl.innerHTML),
      hLoss.bodyEl.innerHTML.slice(hLoss.bodyEl.innerHTML.indexOf('cl-score'), hLoss.bodyEl.innerHTML.indexOf('cl-score') + 700));

    const hErr = makeHarness({ state: matchState() });
    hErr.fake.attackMirrorRes = { ok: false, error: 'mirror_limit' };
    hErr.UI.openClan('war');
    click(hErr, { 'data-clan-act': 'war-attack', 'data-mirror': 'd1' });
    await flushTicks(2);
    check('UI война: ошибка показывается над зеркалами',
      hErr.bodyEl.innerHTML.indexOf('cl-war-error') >= 0 &&
      hErr.bodyEl.innerHTML.indexOf('Ошибка: mirror_limit') >= 0);
    click(hErr, { 'data-clan-act': 'refresh-all' });
    await flushTicks(2);
    check('UI война: ошибка не исчезает после успешного refresh',
      hErr.bodyEl.innerHTML.indexOf('Ошибка: mirror_limit') >= 0 &&
      hErr.bodyEl.innerHTML.indexOf('cl-war-error') >= 0,
      hErr.bodyEl.innerHTML.slice(0, 500));
  }

  /* P1-8: подтверждение war-enter, обновление состава без подтверждения, roster all/none */
  {
    const members = [];
    for (let i = 0; i < 25; i++) members.push({ id: 'm' + i, name: 'Игрок ' + i, role: i === 0 ? 'leader' : 'member', joinedAt: 1 });
    const st = clanStateWith({
      memberId: 'm0', role: 'leader',
      clan: { id: 'c_1', name: 'Волки', tag: 'WOLF', description: 'Клан', rating: 1000, maxMembers: 100, members: members },
      can: { manage: true, editProfile: true, editName: true, officers: true, war: true, chat: true },
      war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', maxRoster: 20, maxAttacksPerDay: 5, mirrorLimitPerDay: 10,
        entered: false, waiting: false, inRoster: true, matched: false, roster: [], match: null, warDisabled: false }
    });
    const h = makeHarness({ state: st });
    h.UI.openClan('war');
    let html = h.bodyEl.innerHTML;
    check('UI война: автовыбор первых 20, примечание и кнопки Выбрать/Снять всех',
      html.indexOf('Выбраны первые 20 участников — можно изменить состав') >= 0 &&
      /data-clan-act="roster-all"/.test(html) && /data-clan-act="roster-none"/.test(html) &&
      html.indexOf('Выбрано: <b data-clan-roster-count>20</b>/20') >= 0,
      html.slice(html.indexOf('Кто участвует'), html.indexOf('Кто участвует') + 500));
    click(h, { 'data-clan-act': 'roster-none' });
    check('UI война: «Снять всех» очищает состав',
      h.bodyEl.innerHTML.indexOf('Выбрано: <b data-clan-roster-count>0</b>/20') >= 0);
    click(h, { 'data-clan-act': 'roster-all' });
    check('UI война: «Выбрать всех» выбирает до 20',
      h.bodyEl.innerHTML.indexOf('Выбрано: <b data-clan-roster-count>20</b>/20') >= 0);

    click(h, { 'data-clan-act': 'war-enter' });
    html = h.bodyEl.innerHTML;
    check('UI война: вход через inline-подтверждение, без немедленного C.enterWar',
      html.indexOf('Вступить в войну с составом 20 игроков? После подбора соперника изменить состав и отменить участие будет нельзя.') >= 0 &&
      html.indexOf('Вступить в войну') >= 0 && html.indexOf('Отмена') >= 0 &&
      !h.fake.enterWarCalls,
      html.slice(html.indexOf('cl-confirm'), html.indexOf('cl-confirm') + 400));
    click(h, { 'data-clan-act': 'confirm-no' });
    await flushTicks(1);
    check('UI война: отмена подтверждения не вызывает C.enterWar', !h.fake.enterWarCalls);
    click(h, { 'data-clan-act': 'war-enter' });
    click(h, { 'data-clan-act': 'confirm-yes' });
    await flushTicks(2);
    check('UI война: confirm-yes вызывает C.enterWar с составом',
      h.fake.enterWarCalls && h.fake.enterWarCalls.length === 1 && h.fake.enterWarCalls[0].length === 20,
      h.fake.enterWarCalls);

    const stWait = clanStateWith({
      memberId: 'm0', role: 'leader',
      war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', maxRoster: 20, maxAttacksPerDay: 5, mirrorLimitPerDay: 10,
        entered: true, waiting: true, inRoster: true, matched: false, roster: ['m_1'], match: null, warDisabled: false }
    });
    const hw = makeHarness({ state: stWait });
    hw.UI.openClan('war');
    click(hw, { 'data-clan-act': 'war-enter' });
    await flushTicks(2);
    check('UI война: «Обновить состав» при ожидании соперника без подтверждения',
      hw.bodyEl.innerHTML.indexOf('data-clan-act="confirm-yes"') < 0 &&
      hw.fake.enterWarCalls && hw.fake.enterWarCalls.length === 1,
      hw.fake.enterWarCalls);
  }

  /* P1-6: рейтинг — пояснение, строка своего клана, офлайн-тексты */
  {
    const st = clanStateWith({ rating: { rank: 7, total: 120, rating: 950, seasonPoints: 42 } });
    const h = makeHarness({ state: st, lastRating: { ok: true, clans: [
      { rank: 1, id: 'c_x', tag: 'X', name: 'Икс', members: 2, maxMembers: 100, rating: 1200, points: 5 }
    ] } });
    h.UI.openClan('rating');
    const html = h.bodyEl.innerHTML;
    check('UI рейтинг: «Как читать рейтинг» и строка своего клана даже вне топ-50',
      html.indexOf('Как читать рейтинг') >= 0 &&
      html.indexOf('Рейтинг клана — постоянные очки за итоги войн: победа повышает его, поражение понижает.') >= 0 &&
      html.indexOf('Очки сезона — очки клана за бои текущего 10-дневного сезона.') >= 0 &&
      html.indexOf('• # — место клана в общем рейтинге.') >= 0 &&
      html.indexOf('Твой клан: #7 из 120 · рейтинг 950 · очки сезона 42') >= 0,
      html.slice(0, 1000));
    const hs = makeHarness({ state: st, lastRating: { ok: true, stale: true, clans: [
      { rank: 1, id: 'c_x', tag: 'X', name: 'Икс', members: 2, maxMembers: 100, rating: 1200, points: 5 }
    ] } });
    hs.UI.openClan('rating');
    check('UI рейтинг: офлайн-подпись без слова «кэш»',
      hs.bodyEl.innerHTML.indexOf('Нет связи — рейтинг показан по последним загруженным данным.') >= 0 &&
      hs.bodyEl.innerHTML.indexOf('кэш') < 0);
  }

  /* P1-2: офлайн/авторизация, офлайн-баннер */
  {
    const hAuth = makeHarness({ state: null, authAvailable: false });
    hAuth.UI.openClan('home');
    check('UI авторизация: понятный текст и кнопка «Проверить снова»',
      hAuth.bodyEl.innerHTML.indexOf('Кланы и войны сохраняются в облаке. Войди в облако в игре, затем нажми «Проверить снова».') >= 0 &&
      hAuth.bodyEl.innerHTML.indexOf('Проверить снова') >= 0 &&
      /data-clan-act="refresh-all"/.test(hAuth.bodyEl.innerHTML));
    const st = clanStateWith({});
    const hOff = makeHarness({ state: st, error: 'offline' });
    hOff.UI.openClan('home');
    check('UI офлайн: баннер «Нет связи — показаны последние данные.» и «Обновить» на главной',
      hOff.bodyEl.innerHTML.indexOf('Нет связи — показаны последние данные.') >= 0 &&
      /data-clan-act="refresh-all"[^>]*>Обновить/.test(hOff.bodyEl.innerHTML) &&
      hOff.bodyEl.innerHTML.indexOf('Ты лидер:') >= 0);
    hOff.UI.openClan('war');
    check('UI офлайн: баннер и на вкладке «Война»',
      hOff.bodyEl.innerHTML.indexOf('Нет связи — показаны последние данные.') >= 0 &&
      /data-clan-act="refresh-all"[^>]*>Обновить/.test(hOff.bodyEl.innerHTML));
  }

  /* P1-4: роли, подтверждения reject/kick/transfer/disband, блокировка при войне, бейдж вкладки */
  {
    const st = clanStateWith({
      role: 'leader', memberId: 'm_1',
      clan: { id: 'c_1', name: 'Волки', tag: 'WOLF', description: 'Клан', rating: 1000, maxMembers: 100,
        members: [
          { id: 'm_1', name: 'Я', role: 'leader', joinedAt: 1 },
          { id: 'm_2', name: 'Друг', role: 'member', joinedAt: 1 }
        ] },
      applications: [{ id: 'a1', name: 'Новичок', message: 'msg', at: 1 }],
      war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', maxRoster: 20, maxAttacksPerDay: 5, mirrorLimitPerDay: 10,
        entered: true, waiting: false, inRoster: true, matched: true, roster: ['m_1'],
        match: { finalized: false, pointsSelf: 1, pointsOpponent: 0, inRoster: true, canAttack: true,
          attacksToday: 0, attacksLeftToday: 5, defenders: [], log: [] },
        warDisabled: false }
    });
    const h = makeHarness({ state: st });
    h.UI.openClan('home');
    let html = h.bodyEl.innerHTML;
    check('UI роли: строка прав лидера, примечание выхода и блокировка при активной войне',
      html.indexOf('Ты лидер: приглашаешь игроков, принимаешь заявки, назначаешь офицеров и запускаешь войну.') >= 0 &&
      html.indexOf('Лидер не может выйти из клана. Передай лидерство или распусти клан.') >= 0 &&
      html.indexOf('Во время активной войны состав менять нельзя: исключение, выход и роспуск недоступны до её окончания.') >= 0 &&
      /data-confirm="disband"[^>]*disabled/.test(html) &&
      /data-confirm="kick"[^>]*disabled/.test(html) &&
      !/data-confirm="transfer"[^>]*disabled/.test(html),
      html.slice(0, 900));
    check('UI заявки: бейдж на вкладке «Клан» и aria-label',
      /class="cl-tab-badge"/.test(html) &&
      /aria-label="Клан, Заявки: 1"/.test(html));
    click(h, { 'data-clan-act': 'reject', 'data-app': 'a1' });
    html = h.bodyEl.innerHTML;
    check('UI заявки: отклонение через подтверждение',
      html.indexOf('Отклонить заявку игрока Новичок?') >= 0 &&
      html.indexOf('Отклонить') >= 0 && html.indexOf('Отмена') >= 0 &&
      !h.fake.rejectCalls);
    click(h, { 'data-clan-act': 'confirm-yes' });
    await flushTicks(2);
    check('UI заявки: confirm-yes вызывает C.reject',
      h.fake.rejectCalls && h.fake.rejectCalls.length === 1 && h.fake.rejectCalls[0] === 'a1');

    const stOff = clanStateWith({
      role: 'officer', memberId: 'm_2',
      clan: { id: 'c_1', name: 'Волки', tag: 'WOLF', description: 'Клан', rating: 1000, maxMembers: 100,
        members: [{ id: 'm_1', name: 'Лидер', role: 'leader', joinedAt: 1 }, { id: 'm_2', name: 'Я', role: 'officer', joinedAt: 1 }] },
      can: { manage: true, editProfile: true, editName: false, officers: true, war: true, chat: true }
    });
    const ho = makeHarness({ state: stOff });
    ho.UI.openClan('home');
    click(ho, { 'data-clan-act': 'toggle-edit' });
    check('UI роли: офицер видит свою строку прав и примечание про название/тег',
      ho.bodyEl.innerHTML.indexOf('Ты офицер: приглашаешь игроков, принимаешь заявки, исключаешь участников и запускаешь войну. Название и тег меняет только лидер.') >= 0 &&
      ho.bodyEl.innerHTML.indexOf('Название и тег может менять только лидер.') >= 0);

    const stMem = clanStateWith({
      role: 'member', memberId: 'm_2',
      clan: { id: 'c_1', name: 'Волки', tag: 'WOLF', description: 'Клан', rating: 1000, maxMembers: 100,
        members: [{ id: 'm_1', name: 'Лидер', role: 'leader', joinedAt: 1 }, { id: 'm_2', name: 'Я', role: 'member', joinedAt: 1 }] },
      can: { manage: false, editProfile: false, editName: false, officers: false, war: false, chat: true }
    });
    const hm = makeHarness({ state: stMem });
    hm.UI.openClan('home');
    check('UI роли: строка прав участника',
      hm.bodyEl.innerHTML.indexOf('Ты участник: общаешься в чате, просишь подкрепления и воюешь, если лидер или офицер включит тебя в состав.') >= 0);

    const stInv = {
      ok: true, now: 1797840000000, clan: null, role: null, memberId: null,
      can: { manage: false, editProfile: false, editName: false, officers: false, war: false, chat: false },
      applications: [], invites: [{ id: 'i1', clan: { id: 'c_2', tag: 'INV', name: 'Зовущие', members: 3, maxMembers: 100, rating: 10 } }],
      chat: [], rating: null, lastWar: null,
      war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', entered: false, waiting: false, matched: false, roster: [], match: null, warDisabled: false }
    };
    const hi = makeHarness({ state: stInv });
    hi.UI.openClan('home');
    check('UI без клана: бейдж приглашений на вкладке «Клан»',
      /aria-label="Клан, Приглашения: 1"/.test(hi.bodyEl.innerHTML) &&
      /class="cl-tab-badge"/.test(hi.bodyEl.innerHTML));
  }

  /* P2: черновики сохраняются при закрытии */
  {
    const noClanSt = {
      ok: true, now: 1797840000000, clan: null, role: null, memberId: null,
      can: { manage: false, editProfile: false, editName: false, officers: false, war: false, chat: false },
      applications: [], invites: [], chat: [], rating: null, lastWar: null,
      war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', entered: false, waiting: false, matched: false, roster: [], match: null, warDisabled: false }
    };
    const h = makeHarness({ state: noClanSt });
    h.UI.openClan('home');
    input(h, { 'data-clan-input': 'createName', value: 'Черновик' });
    input(h, { 'data-clan-input': 'searchQ', value: 'Волк' });
    h.UI.closeClan(true);
    h.UI.openClan('home');
    check('UI черновики: createName/searchQ сохраняются после закрытия',
      h.bodyEl.innerHTML.indexOf('value="Черновик"') >= 0 &&
      h.bodyEl.innerHTML.indexOf('value="Волк"') >= 0);
  }

  /* P1-8: уведомление о переходе warWaiting -> warMatched */
  {
    const stWait = clanStateWith({
      war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', maxAttacksPerDay: 5, mirrorLimitPerDay: 10, entered: true, waiting: true,
        inRoster: true, matched: false, roster: [], match: null, warDisabled: false }
    });
    const h = makeHarness({ state: stWait });
    h.UI.openClan('war');
    h.toasts.length = 0;
    h.fake.state.war.waiting = false;
    h.fake.state.war.matched = true;
    h.fake.state.war.match = {
      finalized: false, pointsSelf: 0, pointsOpponent: 0, inRoster: true, canAttack: true,
      attacksToday: 0, attacksLeftToday: 5, myStats: { points: 0, attacks: 0 },
      opponent: { tag: 'ENEMY', name: 'Враги' }, defenders: [], log: []
    };
    h.UI._clanRefresh();
    check('UI война: при переходе «ждём соперника» → матч одноразовый тост',
      h.toasts.filter(t => t.text === 'Соперник найден — война началась!').length === 1,
      h.toasts);
    h.UI._clanRefresh();
    check('UI война: тост о начале войны не повторяется',
      h.toasts.filter(t => t.text === 'Соперник найден — война началась!').length === 1,
      h.toasts);
  }

  /* Сцена clan: регистрация, вкладки, входы, back/Escape/платформа/история, HUD */
  function keydown(h, attrs, key) {
    const t = target(attrs || {});
    t.closest = function (sel) { return sel.indexOf('data-clan-tab') >= 0 && Object.prototype.hasOwnProperty.call(attrs, 'data-clan-tab') ? this : null; };
    h.handlers.keydown({ key: key, target: t, preventDefault() {}, stopPropagation() {} });
  }
  {
    const matchState = {
      finalized: false, outcome: null, pointsSelf: 2, pointsOpponent: 1,
      inRoster: true, canAttack: true, attacksToday: 0, attacksLeftToday: 5,
      myStats: { points: 2, attacks: 1 },
      opponent: { tag: 'ENEMY', name: 'Враги' },
      defenders: [{ mirrorId: 'd1', name: 'Цель', th: 4, trophies: 10, lostPoints: 0, attacksToday: 0, attackedByMeToday: false, mirrorLimitPerDay: 10 }],
      log: []
    };
    const st = clanStateWith({
      applications: [{ id: 'a1', name: 'Новичок', message: 'msg', at: 1 }],
      chat: [
        { id: 'r1', kind: 'request', name: 'Друг', role: 'officer', text: 'Нужны войска', at: 1797840000000, mine: false, open: true, remaining: 5 },
        { id: 'm1', name: 'Я', role: 'leader', text: 'Привет', at: 1797840000000 }
      ],
      fortress: { hasFortress: true, capacity: 20, used: 2, free: 18, garrison: [] },
      war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', maxRoster: 20, maxAttacksPerDay: 5, mirrorLimitPerDay: 10,
        entered: true, waiting: false, inRoster: true, matched: true, roster: ['m_1'], match: matchState, warDisabled: false }
    });
    const h = makeHarness({ state: st, lastRating: { ok: true, clans: [
      { rank: 1, id: 'c_1', tag: 'WOLF', name: 'Волки', members: 1, maxMembers: 100, rating: 1000, points: 3 }
    ] } });
    check('сцена clan зарегистрирована в Sky.Scenes', !!h.ctx.Sky.Scenes.map.clan && typeof h.ctx.Sky.Scenes.map.clan.enter === 'function');
    const opened = h.UI.openClan('home');
    check('openClan(home) открывает сцену clan, а не модалку',
      opened === true && h.scene() === 'clan' && h.ctx.Sky.Scenes.currentName === 'clan' &&
      h.UI._clanIsOpen() === true);
    check('сцена скрывает HUD и док, показывает шапку с названием, ролью и кнопкой Назад',
      h.hudEl.style.display === 'none' && h.dockVisible === false &&
      h.headEl.innerHTML.indexOf('Назад') >= 0 &&
      h.headEl.innerHTML.indexOf('[WOLF] Волки') >= 0 &&
      h.headEl.innerHTML.indexOf('Лидер') >= 0 && h.headEl.innerHTML.indexOf('Рейтинг 1000') >= 0);
    const html = h.bodyEl.innerHTML;
    check('4 вкладки и бейджи (заявки, запросы подкрепления, война)',
      /data-clan-tab="home"/.test(html) && /data-clan-tab="chat"/.test(html) &&
      /data-clan-tab="war"/.test(html) && /data-clan-tab="rating"/.test(html) &&
      /aria-label="Клан, Заявки: 1"/.test(html) &&
      /aria-label="Чат, Запросы подкрепления: 1"/.test(html) &&
      /aria-label="Война кланов, Война идёт"/.test(html) &&
      /cl-tab-badge-dot/.test(html));
    check('на главной есть быстрый переход в чат и войну и поиск по составу',
      /data-clan-tab="chat"[^>]*data-focus-key="clan-home-chat"/.test(html) &&
      /data-clan-tab="war"[^>]*data-focus-key="clan-home-war"/.test(html) &&
      /data-clan-input="memberQ"/.test(html));
    click(h, { 'data-clan-tab': 'chat' });
    check('переключение на вкладку Чат рендерит чат и подкрепления, фокус на вкладке',
      h.ctx.Sky.Scenes.map.clan.tab() === 'chat' &&
      h.bodyEl.innerHTML.indexOf('Чат клана') >= 0 &&
      h.bodyEl.innerHTML.indexOf('Подкрепления: 2/20') >= 0 &&
      h.bodyEl.innerHTML.indexOf('Просят подкрепление: 1') >= 0 &&
      h.focusCalls.some(f => f.name === 'tab-chat' && f.opts && f.opts.preventScroll === true));
    click(h, { 'data-clan-tab': 'war' });
    check('вкладка Война показывает матч и зеркала',
      h.ctx.Sky.Scenes.map.clan.tab() === 'war' &&
      h.bodyEl.innerHTML.indexOf('Зеркала соперника') >= 0 &&
      h.bodyEl.innerHTML.indexOf('Осталось атак сегодня: 5 из 5') >= 0);
    click(h, { 'data-clan-tab': 'rating' });
    check('вкладка Рейтинг загружает рейтинг и показывает свой клан',
      h.ctx.Sky.Scenes.map.clan.tab() === 'rating' &&
      h.bodyEl.innerHTML.indexOf('Твой клан: #1 из 1') >= 0 &&
      h.bodyEl.innerHTML.indexOf('[WOLF] Волки') >= 0);
    keydown(h, { 'data-clan-tab': 'rating' }, 'Home');
    check('клавиатура Home переключает на первую вкладку', h.ctx.Sky.Scenes.map.clan.tab() === 'home');
    keydown(h, { 'data-clan-tab': 'home' }, 'End');
    check('клавиатура End переключает на последнюю вкладку', h.ctx.Sky.Scenes.map.clan.tab() === 'rating');
    keydown(h, { 'data-clan-tab': 'rating' }, 'ArrowLeft');
    check('клавиатура ArrowLeft переключает на предыдущую вкладку', h.ctx.Sky.Scenes.map.clan.tab() === 'war');
    keydown(h, { 'data-clan-tab': 'war' }, 'ArrowRight');
    check('клавиатура ArrowRight переключает на следующую вкладку', h.ctx.Sky.Scenes.map.clan.tab() === 'rating');

    bodyScrollTest(h);

    click(h, { 'data-clan-act': 'back' });
    check('кнопка Назад закрывает сцену и возвращает в деревню',
      h.scene() === 'village' && h.UI._clanIsOpen() === false &&
      h.hudEl.style.display === '' && h.dockVisible === true &&
      h.intervals.size === 0 && h.cleared.length >= 2 &&
      h.handlers.click == null && h.docHandlers.keydown == null);
  }
  function bodyScrollTest(h) {
    click(h, { 'data-clan-tab': 'home' });
    h.bodyEl.scrollTop = 120;
    h.UI._clanRefresh();
    check('скролл сохраняется при перерисовке', h.bodyEl.scrollTop === 120, h.bodyEl.scrollTop);
    click(h, { 'data-clan-tab': 'chat' });
    check('при смене вкладки скролл сбрасывается на верх', h.bodyEl.scrollTop === 0, h.bodyEl.scrollTop);
    click(h, { 'data-clan-tab': 'home' });
    check('при возврате на вкладку скролл восстанавливается', h.bodyEl.scrollTop === 120, h.bodyEl.scrollTop);
  }

  /* Входы из крепости/Прогресса, возврат по opts.from */
  {
    const st = clanStateWith({});
    const h = makeHarness({ state: st });
    h.UI.openClan('war', { from: 'progress' });
    check('openClan(war, {from:progress}) открывает сцену на вкладке Война',
      h.scene() === 'clan' && h.ctx.Sky.Scenes.map.clan.tab() === 'war');
    h.UI.closeClan(true);
    check('возврат из сцены, открытой из Прогресса: деревня + открыт Прогресс',
      h.scene() === 'village' && h.fake.progressOpened === 1 && h.UI._clanIsOpen() === false);

    const h2 = makeHarness({ state: st });
    h2.UI.openClan('chat', { from: 'fortress' });
    check('вход из крепости в чат открывает вкладку Чат',
      h2.ctx.Sky.Scenes.map.clan.tab() === 'chat' &&
      h2.bodyEl.innerHTML.indexOf('Чат клана') >= 0);
    h2.UI.closeClan(true);
    check('возврат из крепости ведёт в деревню без открытия Прогресса',
      h2.scene() === 'village' && !h2.fake.progressOpened);

    const h3 = makeHarness({ state: st });
    h3.UI.openClan('unknown-view');
    check('неизвестный view маппится на общую вкладку Клан',
      h3.ctx.Sky.Scenes.map.clan.tab() === 'home');
    h3.UI.openClan('rating');
    check('повторный openClan переключает вкладку без дубля таймеров',
      h3.ctx.Sky.Scenes.map.clan.tab() === 'rating' && h3.intervals.size === 2);
    h3.UI.closeClan(true);
    check('после повторного открытия таймеры остановлены', h3.intervals.size === 0);
  }

  /* Платформенная кнопка «Назад», Escape, свайп, история браузера */
  {
    const st = clanStateWith({ applications: [{ id: 'a1', name: 'Новичок', message: 'msg', at: 1 }] });
    const h = makeHarness({ state: st });
    h.UI.openClan('home');
    check('история: при входе в сцену добавлена запись pushState',
      h.history.state && h.history.state.skyScene === 'clan');
    h.history.back();
    await flushTicks(2);
    check('системная кнопка «Назад» браузера (popstate) закрывает сцену в деревню',
      h.scene() === 'village' && h.UI._clanIsOpen() === false);

    const h2 = makeHarness({ state: st });
    h2.UI.openClan('home');
    const backRes = h2.UI._onPlatformBack();
    check('платформенная кнопка «Назад» (VK/TG) закрывает сцену',
      backRes === true && h2.scene() === 'village' && h2.UI._clanIsOpen() === false);
    check('после закрытия платформенный back не перехватывается сценой',
      !h2.UI._onPlatformBack());

    const h3 = makeHarness({ state: st });
    h3.UI.openClan('home');
    click(h3, { 'data-clan-act': 'reject', 'data-app': 'a1' });
    check('до подтверждения отклонения открыт inline-confirm',
      h3.bodyEl.innerHTML.indexOf('class="cl-confirm"') >= 0);
    h3.docHandlers.keydown({ key: 'Escape', defaultPrevented: false, preventDefault() {}, stopPropagation() {} });
    check('Escape сначала отменяет inline-подтверждение, не закрывая сцену',
      h3.scene() === 'clan' && h3.UI._clanIsOpen() === true &&
      h3.bodyEl.innerHTML.indexOf('class="cl-confirm"') < 0);
    h3.docHandlers.keydown({ key: 'Escape', defaultPrevented: false, preventDefault() {}, stopPropagation() {} });
    check('повторный Escape закрывает сцену в деревню',
      h3.scene() === 'village' && h3.UI._clanIsOpen() === false);

    const h4 = makeHarness({ state: st });
    h4.UI.openClan('home');
    h4.handlers.touchstart({ touches: [{ clientX: 12, clientY: 240 }] });
    h4.handlers.touchend({ changedTouches: [{ clientX: 120, clientY: 250 }] });
    check('свайп от левого края вправо закрывает сцену',
      h4.scene() === 'village' && h4.UI._clanIsOpen() === false);

    const h5 = makeHarness({ state: st });
    h5.UI.openClan('home');
    h5.handlers.touchstart({ touches: [{ clientX: 200, clientY: 240 }] });
    h5.handlers.touchend({ changedTouches: [{ clientX: 320, clientY: 250 }] });
    check('свайп не от левого края не закрывает сцену', h5.scene() === 'clan');
  }

  /* Чат без клана, поиск/чат по Enter, клавиатура, polling по активной вкладке */
  {
    const noClanSt = {
      ok: true, now: 1797840000000, clan: null, role: null, memberId: null,
      can: { manage: false, editProfile: false, editName: false, officers: false, war: false, chat: false },
      applications: [], invites: [], chat: [], rating: null, lastWar: null,
      war: { seasonId: 's1', startsAt: 1, endsAt: 9999999999999, days: 10, now: 1797840000000,
        phase: 'active', entered: false, waiting: false, matched: false, roster: [], match: null, warDisabled: false }
    };
    const h = makeHarness({ state: noClanSt });
    h.UI.openClan('chat');
    check('вкладка Чат без клана показывает объяснение и переход к поиску/созданию',
      h.bodyEl.innerHTML.indexOf('Чат клана доступен после вступления в клан или создания своего клана.') >= 0 &&
      /data-clan-tab="home"[^>]*data-focus-key="clan-chat-home"/.test(h.bodyEl.innerHTML));
    click(h, { 'data-clan-tab': 'home' });
    input(h, { 'data-clan-input': 'searchQ', value: 'Волк' });
    keydown(h, { 'data-clan-input': 'searchQ' }, 'Enter');
    await flushTicks(2);
    check('Enter в поле поиска запускает C.search', h.fake.searchCalls === 1, h.fake.searchCalls);

    const st = clanStateWith({});
    const h2 = makeHarness({ state: st, lastRating: { ok: true, clans: [] } });
    h2.UI.openClan('chat');
    h2.fake.refreshed = 0;
    const pollChat = Array.from(h2.intervals.values()).find(x => x.ms === 6000);
    pollChat.fn();
    await flushTicks(2);
    check('polling на вкладке Чат обновляет состояние клана', h2.fake.refreshed >= 1);
    input(h2, { 'data-clan-input': 'chatText', value: 'Привет' });
    keydown(h2, { 'data-clan-input': 'chatText' }, 'Enter');
    await flushTicks(2);
    check('Enter в поле сообщения отправляет его в чат',
      h2.fake.sendChatCalls && h2.fake.sendChatCalls[0] === 'Привет', h2.fake.sendChatCalls);

    h2.UI.openClan('rating');
    await flushTicks(2);
    h2.fake.ratingCalls = 0; h2.fake.refreshed = 0;
    const pollRating = Array.from(h2.intervals.values()).find(x => x.ms === 6000);
    pollRating.fn();
    await flushTicks(2);
    check('polling на вкладке Рейтинг обновляет рейтинг, а не состояние клана',
      h2.fake.ratingCalls >= 1 && h2.fake.refreshed === 0,
      { rating: h2.fake.ratingCalls, refreshed: h2.fake.refreshed });
    h2.UI.closeClan(true);
    check('после выхода со сцены интервалы очищены', h2.intervals.size === 0);
  }

  /* Состав: поиск и группировка по ролям, XSS в шапке */
  {
    const bad = '<img src=x onerror=alert(1)>';
    const st = clanStateWith({
      clan: { id: 'c_1', name: bad, tag: '<svg>', description: 'Клан', rating: 1000, maxMembers: 100,
        members: [
          { id: 'm_1', name: 'ЛидерОдин', role: 'leader', joinedAt: 1 },
          { id: 'm_2', name: 'ОфицерДва', role: 'officer', joinedAt: 1 },
          { id: 'm_3', name: 'БоецТри', role: 'member', joinedAt: 1 }
        ] }
    });
    const h = makeHarness({ state: st });
    h.UI.openClan('home');
    let html = h.bodyEl.innerHTML;
    check('состав сгруппирован по ролям (лидер/офицеры/участники)',
      html.indexOf('Лидер · 1') >= 0 && html.indexOf('Офицеры · 1') >= 0 &&
      html.indexOf('Участники · 1') >= 0 &&
      html.indexOf('ЛидерОдин') >= 0 && html.indexOf('ОфицерДва') >= 0 && html.indexOf('БоецТри') >= 0);
    check('шапка экранирует название и тег клана',
      h.headEl.innerHTML.indexOf('<img') < 0 && h.headEl.innerHTML.indexOf('<svg>') < 0 &&
      h.headEl.innerHTML.indexOf('&lt;img src=x onerror=alert(1)&gt;') >= 0 &&
      h.headEl.innerHTML.indexOf('&lt;svg&gt;') >= 0);
    input(h, { 'data-clan-input': 'memberQ', value: 'Офицер' });
    html = h.bodyEl.innerHTML;
    check('поиск по составу фильтрует участников',
      html.indexOf('ОфицерДва') >= 0 && html.indexOf('БоецТри') < 0 && html.indexOf('ЛидерОдин') < 0);
    input(h, { 'data-clan-input': 'memberQ', value: 'НетТакого' });
    check('пустой результат поиска по составу показывает подсказку',
      h.bodyEl.innerHTML.indexOf('Никого не найдено. Попробуй другой запрос.') >= 0);
  }
}
