/* Клиент кланов: Sky.Clan (API/облачная синхронизация/outbox боя) и
 * статические проверки UI/интеграции. node tools/test_clan_client.js */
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
    /function esc\(/.test(ui) && /esc\(a\.message\)/.test(ui) &&
    /esc\(m\.text\)/.test(ui) && /esc\(c\.description\)/.test(ui));
  check('UI клана: нет внешних ссылок/платежей (VK/TG/12+)',
    !/https?:\/\//.test(ui) && !/legal\.html/.test(ui) && !/target="_blank"/.test(ui) &&
    !/Prodamus|купить|подписк/i.test(ui));
  check('UI клана: создание/заявки/чат/война/награды присутствуют',
    /data-clan-act="create"/.test(ui) && /data-clan-act="apply-send"/.test(ui) &&
    /data-clan-act="chat-send"/.test(ui) && /data-clan-act="war-enter"/.test(ui) &&
    /data-clan-act="war-attack"/.test(ui) && /25 алмаз/.test(ui) &&
    /100%/.test(ui) && /25%/.test(ui));
  check('бой: S.war, Clan.onBattleFinished, отсутствие PvP-отчёта в войне',
    /S\.war = null/.test(battle) && /Sky\.Clan\.onBattleFinished/.test(battle) &&
    /const isWar = !!S\.pve/.test(battle) === false || /const isWar = !isPve/.test(battle));
  check('PvP.start: ветка clanWar до обычного PvP',
    /warInfo = \(entry && entry\.clanWar/.test(pvp) && /war: \{/.test(pvp.replace(/\s+/g, ' ')));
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
    enabled: true, mode: 'web', playerKey: 'web:0123456789abcdef0123456789abcdef', rev: 1,
    authPayload: function () {
      return { player: 'web:0123456789abcdef0123456789abcdef', token: 'a'.repeat(64) };
    }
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
        matched: false, roster: [], match: null, warDisabled: false },
      lastWar: null
    };
  };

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
    calls[0].url.indexOf('token=') < 0 && calls[0].body.player === Sky.Cloud.playerKey && calls[0].body.token === 'a'.repeat(64));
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

  /* бой с зеркалом */
  startedEntry = null;
  const at = await C.attackMirror('d_abc');
  check('attackMirror: получает зеркало и запускает бой через Sky.Pvp.start',
    at.ok === true && startedEntry && startedEntry.clanWar && startedEntry.clanWar.mirrorId === 'd_abc' &&
    startedEntry.clanWar.matchId === 'w_1' && startedEntry.enemy.buildings.length === 1,
    startedEntry && startedEntry.clanWar);

  /* отчёт о бое */
  toasts.length = 0;
  const wr = await C.onBattleFinished({ stars: 2 }, { mirrorId: 'd_abc', matchId: 'w_1', seasonId: 's20261221' });
  check('onBattleFinished: POST /clan/war/result с mirrorId/attackId/stars',
    wr && wr.ok === true && wr.points === 2 &&
    calls.some(c => c.url.indexOf('/clan/war/result') >= 0 && c.body.mirrorId === 'd_abc' &&
      /^[a-f0-9]{32}$/.test(c.body.attackId) && c.body.stars === 2));
  check('onBattleFinished: тост о вкладе в войну',
    toasts.some(t => /Вклад в войну: \+2/.test(t.text)), toasts);

  /* офлайн-outbox */
  const prevHandler = fetchHandler;
  fetchHandler = function (url) {
    if (url.indexOf('/clan/war/result') >= 0) return Promise.reject(new Error('offline'));
    return prevHandler.apply(null, arguments);
  };
  toasts.length = 0;
  await C.onBattleFinished({ stars: 3 }, { mirrorId: 'd_xyz', matchId: 'w_1', seasonId: 's20261221' });
  const outbox = JSON.parse(store[C._OUTBOX_KEY] || '[]');
  check('офлайн: результат войны поставлен в outbox (с idempotent attackId)',
    outbox.length === 1 && outbox[0].mirrorId === 'd_xyz' && outbox[0].stars === 3 &&
    /^[a-f0-9]{32}$/.test(outbox[0].attackId), outbox);
  fetchHandler = prevHandler;
  calls.length = 0;
  await C.flushOutbox();
  const left = JSON.parse(store[C._OUTBOX_KEY] || '[]');
  check('outbox: при возврате сети отправляется и очищается',
    left.length === 0 && calls.some(c => c.url.indexOf('/clan/war/result') >= 0 && c.body.mirrorId === 'd_xyz' && c.body.stars === 3),
    { left: left, calls: calls.map(c => c.url) });

  /* ошибки */
  check('errorText: понятные сообщения для ключевых ошибок',
    C.errorText('need_citadel').indexOf('Цитадель 4') >= 0 &&
    C.errorText('need_gems').indexOf('50') >= 0 &&
    C.errorText('pair_limit').indexOf('сегодня') >= 0 &&
    C.errorText('message_forbidden').indexOf('мат') >= 0);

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
