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
  const progress = read('js/ui/progress_panel.js');
  const ui = read('js/ui/clan.js');
  const core = read('js/core/clan.js');
  const battle = read('js/battle/battle.js');
  const pvp = read('js/ui/pvp.js');
  check('index.html подключает js/core/clan.js и js/ui/clan.js',
    /js\/core\/clan\.js\?v=/.test(index) && /js\/ui\/clan\.js\?v=/.test(index));
  check('Caddyfile проксирует /clan/* и dev_server знает /clan/',
    caddy.indexOf('/clan/*') >= 0 && dev.indexOf("'/clan/'") >= 0);
  check('SW: /clan/ в NETWORK_ONLY_PREFIXES, payments: /clan/* в метриках',
    sw.indexOf("'/clan/'") >= 0 && pay.indexOf("'/clan/*'") >= 0 &&
    /url\.pathname\.indexOf\('\/clan\/'\) === 0/.test(pay));
  check('профиль: кнопка Клан и вызов UI.openClan',
    /data-act="clan"/.test(profile) && /UI\.openClan\('home'/.test(profile) &&
    /Sky\.Clan\.summary/.test(profile));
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
    /100%/.test(ui) && /25%/.test(ui) && /до 25%/.test(ui));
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
    ctx.Sky = {
      State: { formatNumber: (n) => String(Math.floor(Number(n) || 0)) },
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
        flushOutbox() { return Promise.resolve(); }
      }
    };
    vm.createContext(ctx);
    vm.runInContext(uiSource, ctx, { filename: 'js/ui/clan.js' });
    return { ctx, UI: ctx.Sky.UI, Clan: ctx.Sky.Clan, bodyEl, handlers, intervals, cleared, focusCalls, fake };
  }
  function target(attrs) {
    return {
      disabled: false,
      value: attrs.value,
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? String(attrs[k]) : null; },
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
}
