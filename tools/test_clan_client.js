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
  check('крепость: вход в клан и подкрепления в карточке здания (panels.js)',
    /data-act="clan-open"/.test(panels) && /UI\.openClan\(/.test(panels) &&
    /'home'/.test(panels) &&
    /sky_fortress/.test(panels) && /fortress-collect/.test(panels) &&
    /reinforce-request/.test(panels) && /requestReinforce/.test(panels));
  check('econ: sky_fortress больше не скрыта', !/sky_fortress\.hidden\s*=\s*true/.test(econ));
  check('хаб Прогресс: карточка клана и действия open-clan/open-clan-war',
    /data-pg-action="open-clan"/.test(progress) &&
    /data-pg-action="open-clan-war"/.test(progress) &&
    /Sky\.Clan\.refreshIfStale/.test(progress));
  check('UI клана: три вкладки Клан/Рейтинг/Война и экранирование',
    /data-clan-tab/.test(ui) && /'home', label: 'Клан'/.test(ui) &&
    /'rating', label: 'Рейтинг'/.test(ui) && /'war', label: 'Война'/.test(ui) &&
    /function esc\(/.test(ui) && /\[&<>"\]/.test(ui) &&
    /esc\(a\.message\)/.test(ui) && /esc\(m\.text\)/.test(ui) &&
    /esc\(c\.description\)/.test(ui) && /esc\(c\.name\)/.test(ui));
  check('UI клана: нет внешних ссылок/платежей (VK/TG/12+)',
    !/https?:\/\//.test(ui) && !/legal\.html/.test(ui) && !/target="_blank"/.test(ui) &&
    !/Prodamus|купить|подписк/i.test(ui));
  check('UI клана: создание/заявки/чат/война/награды присутствуют',
    /data-clan-act="create"/.test(ui) && /data-clan-act="apply-send"/.test(ui) &&
    /data-clan-act="chat-send"/.test(ui) && /data-clan-act="war-enter"/.test(ui) &&
    /data-clan-act="war-attack"/.test(ui) && /25 алмаз/.test(ui) &&
    /100%/.test(ui) && /25%/.test(ui));
  check('UI клана: подкрепления/крепость/награды в Небесной крепости',
    /data-clan-act="reinforce-request"/.test(ui) && /data-clan-act="reinforce-cancel"/.test(ui) &&
    /data-clan-act="reinforce-donate"/.test(ui) && /data-clan-act="donate-send"/.test(ui) &&
    /data-clan-act="donate-cancel"/.test(ui) && /data-clan-donate-unit/.test(ui) &&
    /data-clan-input="donateCount"/.test(ui) && /toFortress/.test(ui) &&
    /Награда лежит в Небесной крепости/.test(ui) && /Небесной крепости/.test(ui));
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
    const intervals = new Map();
    const cleared = [];
    const focusCalls = [];
    let nextTimer = 1;
    const bodyEl = {
      innerHTML: '',
      scrollTop: 0,
      scrollHeight: 10,
      isConnected: true,
      addEventListener(type, fn) { handlers[type] = fn; },
      contains() { return false; },
      querySelector(sel) {
        if (sel === '[data-clan-chat]') return { scrollTop: 0, scrollHeight: 10 };
        if (sel.indexOf('[data-clan-tab=') === 0) {
          const m = /data-clan-tab="([^"]+)"/.exec(sel);
          const name = 'tab-' + (m ? m[1] : '');
          return makeFocusEl(name);
        }
        if (sel.indexOf('[data-focus-key=') === 0 || sel.indexOf('[data-clan-act=') === 0) {
          return makeFocusEl(sel);
        }
        return null;
      }
    };
    function makeFocusEl(name) {
      return {
        focus(opts) { focusCalls.push({ name: name, opts: opts }); },
        setSelectionRange() {},
        scrollIntoView() {},
        getAttribute() { return null; }
      };
    }
    let panel = null;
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
      document: { activeElement: null, hidden: false, addEventListener() {} },
      navigator: { onLine: true }
    };
    ctx.window = ctx;
    const fakeState = cfg.state === undefined ? null : cfg.state;
    const fake = Object.assign({
      loading: false, error: '', lastSearch: null, lastRating: null,
      applied: null, refreshed: 0
    }, cfg);
    const stateApi = { formatNumber: (n) => String(Math.floor(Number(n) || 0)) };
    if (cfg.game) stateApi.game = cfg.game;
    ctx.Sky = {
      State: stateApi,
      Data: { units: cfg.units || {} },
      Audio: { play() {} },
      Bus: { on() { return function () {}; }, emit() {} },
      UI: {
        toast() {}, _style() {}, _icon() { return ''; },
        modal(opts) {
          panel = {
            isConnected: true,
            opts: opts,
            classList: { add() {} },
            setAttribute() {},
            querySelector(sel) { return sel === '.modal-body' ? bodyEl : null; }
          };
          return panel;
        },
        closeModal() { if (panel) panel.isConnected = false; }
      },
      Clan: {
        state() { return fake.state; },
        loaded() { return !!fake.state; },
        loading() { return !!fake.loading; },
        error() { return String(fake.error || ''); },
        authAvailable() { return true; },
        roleLabel(r) { return r === 'leader' ? 'Лидер' : r === 'officer' ? 'Офицер' : 'Участник'; },
        errorText(code) {
          const m = { need_citadel: 'Нужна Цитадель 4', offline: 'Нет связи с сервером', bad_target: 'Нельзя выбрать игрока' };
          return m[code] || ('Ошибка: ' + code);
        },
        formatLeft(ms) { return String(ms) + 'мс'; },
        lastSearch() { return fake.lastSearch; },
        lastRating() { return fake.lastRating; },
        search() { return Promise.resolve({ ok: true, clans: [] }); },
        rating() { return Promise.resolve(fake.lastRating || { ok: true, clans: [] }); },
        refresh() { fake.refreshed++; return Promise.resolve({ ok: true }); },
        apply(cid, msg) { fake.applied = [cid, msg]; return Promise.resolve({ ok: true }); },
        create() { return Promise.resolve({ ok: true }); },
        invite() { return Promise.resolve({ ok: true }); },
        acceptInvite() { return Promise.resolve({ ok: true }); },
        declineInvite() { return Promise.resolve({ ok: true }); },
        accept() { return Promise.resolve({ ok: true }); },
        reject() { return Promise.resolve({ ok: true }); },
        kick() { return Promise.resolve({ ok: true }); },
        transfer() { return Promise.resolve({ ok: true }); },
        leave() { return Promise.resolve({ ok: true }); },
        disband() { return Promise.resolve({ ok: true }); },
        setRole() { return Promise.resolve({ ok: true }); },
        settings() { return Promise.resolve({ ok: true }); },
        sendChat() { return Promise.resolve({ ok: true }); },
        enterWar() { return Promise.resolve({ ok: true }); },
        cancelWar() { return Promise.resolve({ ok: true }); },
        attackMirror() { return Promise.resolve({ ok: true }); },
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
    vm.runInContext(uiSource, ctx, { filename: 'js/ui/clan.js' });
    return { ctx, UI: ctx.Sky.UI, Clan: ctx.Sky.Clan, bodyEl, handlers, intervals, cleared, focusCalls, fake };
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
    h.UI.openClan('home');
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
    hm.UI.openClan('home');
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
    hnf.UI.openClan('home');
    check('UI подкрепления: без крепости кнопка запроса disabled с подписью',
      hnf.bodyEl.innerHTML.indexOf('Нужна Небесная крепость') >= 0 &&
      /disabled/.test(buttonTag(hnf.bodyEl.innerHTML, 'reinforce-request')),
      buttonTag(hnf.bodyEl.innerHTML, 'reinforce-request'));

    const stFull = clanStateWith({ fortress: { hasFortress: true, capacity: 20, used: 20, free: 0, garrison: [] } });
    const hf = makeHarness({ state: stFull });
    hf.UI.openClan('home');
    check('UI подкрепления: полная крепость — кнопка disabled «Крепость полна»',
      hf.bodyEl.innerHTML.indexOf('Крепость полна') >= 0 &&
      /disabled/.test(buttonTag(hf.bodyEl.innerHTML, 'reinforce-request')),
      buttonTag(hf.bodyEl.innerHTML, 'reinforce-request'));

    const hr = makeHarness({ state: clanStateWith({ fortress: { hasFortress: true, capacity: 20, used: 4, free: 16, garrison: [] } }) });
    hr.UI.openClan('home');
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
    h.UI.openClan('home');
    click(h, { 'data-clan-act': 'reinforce-donate', 'data-request': 'r1' });
    let html = h.bodyEl.innerHTML;
    check('UI подкрепление: форма с селектом войск, max и подсказкой',
      html.indexOf('Отправить подкрепление') >= 0 &&
      /data-clan-donate-unit/.test(html) &&
      /<option value="knight" selected>/.test(html) &&
      /есть 10/.test(html) &&
      /data-clan-input="donateCount"/.test(html) &&
      /max="5"/.test(html) &&
      html.indexOf('Свободно мест у крепости: 5') >= 0 &&
      html.indexOf('войско занимает 1 мест') >= 0 &&
      !/value="hero"/.test(html) && !/value="archer"/.test(html),
      html.slice(html.indexOf('Отправить подкрепление'), html.indexOf('Отправить подкрепление') + 600));

    change(h, { 'data-clan-donate-unit': '', value: 'giant' });
    html = h.bodyEl.innerHTML;
    check('UI подкрепление: смена войска пересчитывает max по housing',
      /max="1"/.test(html) && /войско занимает 5 мест/.test(html) && /value="giant" selected/.test(html),
      html.slice(html.indexOf('Отправить подкрепление'), html.indexOf('Отправить подкрепление') + 600));

    input(h, { 'data-clan-input': 'donateCount', value: '10' });
    click(h, { 'data-clan-act': 'donate-send', 'data-request': 'r1' });
    await flushTicks(2);
    check('UI подкрепление: donate-send вызывает C.donate с ограничением count',
      h.fake.donateCalls && h.fake.donateCalls.length === 1 &&
      h.fake.donateCalls[0][0] === 'r1' && h.fake.donateCalls[0][1] === 'giant' && h.fake.donateCalls[0][2] === 1,
      h.fake.donateCalls);
    check('UI подкрепление: после успеха форма закрывается',
      h.bodyEl.innerHTML.indexOf('Отправить подкрепление') < 0);

    const h2 = makeHarness({
      state: JSON.parse(JSON.stringify(st)),
      units: units,
      game: { resources: { gold: 0, elixir: 0, dark: 0, gems: 0 }, army: { knight: 10, giant: 2 } }
    });
    h2.fake.donateRes = { ok: false, error: 'fortress_full' };
    h2.UI.openClan('home');
    click(h2, { 'data-clan-act': 'reinforce-donate', 'data-request': 'r1' });
    click(h2, { 'data-clan-act': 'donate-send', 'data-request': 'r1' });
    await flushTicks(2);
    check('UI подкрепление: при ошибке форма и черновик остаются',
      h2.fake.donateCalls && h2.fake.donateCalls.length === 1 &&
      h2.bodyEl.innerHTML.indexOf('Отправить подкрепление') >= 0,
      { calls: h2.fake.donateCalls, hasForm: h2.bodyEl.innerHTML.indexOf('Отправить подкрепление') });

    const h3 = makeHarness({ state: JSON.parse(JSON.stringify(st)), units: units, game: { resources: {}, army: {} } });
    h3.UI.openClan('home');
    click(h3, { 'data-clan-act': 'reinforce-donate', 'data-request': 'r1' });
    check('UI подкрепление: без войск — сообщение и кнопка отмены',
      h3.bodyEl.innerHTML.indexOf('В армии нет войск для подкрепления') >= 0 &&
      /data-clan-act="donate-cancel"/.test(h3.bodyEl.innerHTML));

    const h5 = makeHarness({ state: JSON.parse(JSON.stringify(st)), units: units, game: { resources: {}, army: { knight: 10 } } });
    h5.UI.openClan('home');
    click(h5, { 'data-clan-act': 'reinforce-donate', 'data-request': 'r1' });
    click(h5, { 'data-clan-act': 'donate-cancel' });
    check('UI подкрепление: donate-cancel закрывает форму',
      h5.bodyEl.innerHTML.indexOf('Отправить подкрепление') < 0);

    const h4 = makeHarness({
      state: JSON.parse(JSON.stringify(st)),
      units: units,
      game: { resources: {}, army: { knight: 10 } }
    });
    h4.UI.openClan('home');
    click(h4, { 'data-clan-act': 'reinforce-donate', 'data-request': 'r1' });
    h4.UI._clanRefresh();
    check('UI подкрепление: polling с открытым запросом не закрывает форму',
      h4.bodyEl.innerHTML.indexOf('Отправить подкрепление') >= 0);
    h4.fake.state.chat[0].open = false;
    h4.UI._clanRefresh();
    check('UI подкрепление: закрытый запрос сбрасывает форму',
      h4.bodyEl.innerHTML.indexOf('Отправить подкрепление') < 0);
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
    check('UI война: награда в Небесной крепости (toFortress) и описание 100%/25%/25 алмаз',
      html.indexOf('Награда в Небесной крепости: +25 алмазов · +100 золота · +50 эфира · +10 мрака') >= 0 &&
      html.indexOf('Награда лежит в Небесной крепости — забери её в здании.') >= 0 &&
      html.indexOf('Начислена автоматически') < 0 &&
      html.indexOf('100%') >= 0 && html.indexOf('25%') >= 0 && html.indexOf('25 алмаз') >= 0,
      html.slice(0, 500));

    const ho = makeHarness({ state: clanStateWith({ lastWar: Object.assign({}, lastWarFort, {
      reward: { outcome: 'win', toFortress: false, gems: 25, gold: 100 }
    }) }) });
    ho.UI.openClan('war');
    check('UI война: toFortress=false — старый текст начисления и «Склады заполнены на 100%»',
      ho.bodyEl.innerHTML.indexOf('Склады заполнены на 100%') >= 0 &&
      ho.bodyEl.innerHTML.indexOf('Награда начислена автоматически') >= 0 &&
      ho.bodyEl.innerHTML.indexOf('Награда в Небесной крепости:') < 0,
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
    check('UI война: матч завершён — награда в Небесной крепости и текст «забери в здании»',
      hmatch.bodyEl.innerHTML.indexOf('Награда в Небесной крепости: +25 алмазов · +200 золота') >= 0 &&
      hmatch.bodyEl.innerHTML.indexOf('Награда лежит в Небесной крепости — забери её в здании.') >= 0 &&
      hmatch.bodyEl.innerHTML.indexOf('Начислена автоматически') < 0,
      hmatch.bodyEl.innerHTML.slice(0, 700));
  }
}
