#!/usr/bin/env node
/* Тесты реальных ПвП-нападений (server/pvp.js + /pvp/* в payments.js).
 *
 * Запуск: node tools/test_pvp.js
 *
 * Поднимает сервер платежей на свободном порту с временным DATA_DIR и
 * проверяет подбор соперника, списание лута, отчёт в defenseLog,
 * щит за 3★, идемпотентность attackId и отказы авторизации.
 */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const { createPaymentsServer } = require('../server/payments.js');
const { decodeOpponentToken, makeOpponentToken, isShielded, MAX_ATTACKS_PER_DAY, publicOpponent } = require('../server/pvp.js');
const { serverDayKey } = require('../server/time.js');

const APP_ID = '51234567';
const SECRET = 'pvp-test-secret';

let ok = 0;
let fail = 0;

function check(name, cond, info) {
  if (cond) {
    ok += 1;
    return;
  }
  fail += 1;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}

function hex(bytes) {
  return crypto.randomBytes(bytes).toString('hex');
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'skyname-pvp-'));
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function request(port, method, pathname, body, headers) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null
      : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
    const req = require('node:http').request({
      host: '127.0.0.1',
      port: port,
      method: method,
      path: pathname,
      headers: Object.assign(data ? {
        'Content-Type': 'application/json',
        'Content-Length': data.length
      } : {}, headers || {})
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = raw ? JSON.parse(raw) : null; } catch (e) { json = null; }
        resolve({ status: res.statusCode, json: json, raw: raw });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function makeSave(opts) {
  const o = opts || {};
  const now = Date.now();
  const buildings = [
    { uid: 1, type: 'citadel', x: 20, y: 20, level: o.th || 2, upTo: null, upEnd: null },
    { uid: 2, type: 'gold_barn', x: 16, y: 16, level: 1, upTo: null, upEnd: null },
    { uid: 3, type: 'wall', x: 14, y: 14, level: 1, upTo: null, upEnd: null }
  ];
  return {
    v: 1,
    name: o.name || ('Тест' + Math.floor(Math.random() * 1e9)),
    avatar: 'data:image/png;base64,AAAA',
    buildings: buildings,
    nextUid: 4,
    resources: {
      gold: o.gold == null ? 1000 : o.gold,
      elixir: o.elixir == null ? 500 : o.elixir,
      dark: o.dark == null ? 100 : o.dark,
      gems: 10
    },
    trophies: o.trophies == null ? 100 : o.trophies,
    shieldUntil: o.shieldUntil || 0,
    defenseLog: [],
    defenseStars: 0,
    raidsRepelled: 0,
    raidSeq: 0,
    gemOrders: { secret_order: now },
    lastSeen: now
  };
}

async function register(port, player, token) {
  return request(port, 'POST', '/save/register', { player: player, token: token });
}

async function putSave(port, creds, save, rev) {
  return request(port, 'POST', '/save/put', {
    player: creds.player, token: creds.token, rev: rev, save: save
  });
}

async function getSave(port, creds) {
  return request(port, 'GET', '/save/get?player=' + encodeURIComponent(creds.player) +
    '&token=' + creds.token);
}

async function opponent(port, creds, headers) {
  return request(port, 'POST', '/pvp/opponent',
    { player: creds.player, token: creds.token }, headers);
}

/* VK-авторизация через тело POST: {vk:{...}} (без query и утечек). */
async function opponentVk(port, vk) {
  return request(port, 'POST', '/pvp/opponent', { vk: vk });
}

function opponentKey(op) {
  return op && op.token ? decodeOpponentToken(op.token, SECRET) : null;
}

async function addShield(port, creds, hours) {
  const got = await getSave(port, creds);
  const save = got.json.save;
  save.shieldUntil = Date.now() + hours * 3600 * 1000;
  return putSave(port, creds, save, got.json.rev);
}

/* Клиентские инварианты pvp.js без браузера: лиги, формула кубков,
   разведка (offer/формула/остаток прокруток), журнал. */
async function clientChecks() {
  const code = fs.readFileSync(path.join(__dirname, '../js/ui/pvp.js'), 'utf8');
  const ctx = {
    console,
    setTimeout,
    clearTimeout,
    setInterval: function () { return 0; },
    clearInterval: function () {},
    document: {
      getElementById: function () { return null; },
      querySelector: function () { return null; }
    },
    window: null
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(code, ctx, { filename: 'js/ui/pvp.js' });
  const Sky = ctx.window.Sky;
  const L = Sky.Leagues;
  check('клиент: лиги переименованы (не регионы кампании)',
    L && L.current(0).name === 'Лига Бриза' &&
      L.current(400).name === 'Лига Ветров' &&
      L.current(1000).name === 'Лига Гроз' &&
      L.current(1800).name === 'Небесная лига' &&
      L.current(3000).name === 'Легенды небес',
    L && L.list.map(function (l) { return l.name; }));
  const d = Sky.Pvp.trophyDelta;
  check('клиент: формула кубков 2–3★ / 1★ / поражение',
    d(3, 24) === 24 && d(2, 24) === 24 && d(1, 24) === 12 && d(0, 24) === -8,
    { w3: d(3, 24), w2: d(2, 24), w1: d(1, 24), l: d(0, 24) });
  const entry = Sky.Pvp.candidate({ th: 2, trophies: 100, seed: 7 });
  const offer = entry.trophyOffer;
  const html = Sky.Pvp._reconOverlayBody(entry, { left: 19, limit: false, resetIn: 0 });
  check('клиент: разведка показывает +N, формулу и остаток прокруток',
    html.indexOf('+' + offer) >= 0 && html.indexOf('2–3★') >= 0 &&
      html.indexOf('1★') >= 0 && html.indexOf('−8') >= 0 &&
      html.indexOf('не ниже 0') >= 0 &&
      html.indexOf('осталось 19/20') >= 0 &&
      html.indexOf('Следующая: осталось 19/20') >= 0, { offer: offer });
  const realRecon = Sky.Pvp._reconOverlayBody({
    opponent: { name: 'Вася' }, th: 2, oppTrophies: 120, defenses: 2, walls: 3, traps: 1,
    loot: { gold: 10, elixir: 5, dark: 0 }, match: {}, trophyOffer: 20
  }, { left: 5, limit: false, resetIn: 0 });
  check('клиент: разведка — «База игрока» и «Соперник из лиги»',
    html.indexOf('Соперник из лиги') >= 0 && html.indexOf('Лига соперника') < 0 &&
      realRecon.indexOf('База игрока') >= 0 && realRecon.indexOf('Реальная база') < 0 &&
      html.indexOf('Можно захватить') >= 0, { ai: html.slice(0, 450), real: realRecon.slice(0, 450) });

  const empty = Sky.Pvp._journalHTML();
  check('клиент: пустой журнал — понятный призыв',
    empty.indexOf('Сыграй бой — итоги появятся здесь') >= 0, empty);
  const pveRow = Sky.Pvp._battleRowHTML({
    type: 'pve', levelName: 'Холмик', stars: 3, percent: 100,
    loot: { gold: 10 }, trophies: 0, at: Date.now()
  });
  check('клиент: запись похода — флаг и название уровня, не «домой»',
    pveRow.indexOf('Холмик') >= 0 && pveRow.indexOf('<svg') >= 0 &&
      pveRow.indexOf('i-home') < 0, pveRow);
  check('клиент: запись похода подписана «Поход», а не ПвЕ',
    pveRow.indexOf('Поход') >= 0 && pveRow.indexOf('ПвЕ') < 0, pveRow);
  const pvpRow = Sky.Pvp._battleRowHTML({
    type: 'pvp', opponentName: 'Вася', stars: 0, percent: 12,
    loot: {}, trophies: 0, at: Date.now()
  });
  check('клиент: запись арены показывает имя соперника и не рисует −8 при нуле кубков',
    pvpRow.indexOf('Вася') >= 0 && pvpRow.indexOf('-8') < 0 &&
      pvpRow.indexOf('−8') < 0, pvpRow);
  check('клиент: запись арены подписана «Арена», а не ПвП',
    pvpRow.indexOf('Арена') >= 0 && pvpRow.indexOf('ПвП') < 0, pvpRow);
  const pvpRowNoName = Sky.Pvp._battleRowHTML({
    type: 'pvp', stars: 2, percent: 80, loot: {}, trophies: 20, at: Date.now()
  });
  check('клиент: запись арены без имени — «Бой на арене»',
    pvpRowNoName.indexOf('Бой на арене') >= 0 && pvpRowNoName.indexOf('ПвП-набег') < 0,
    pvpRowNoName);

  /* ---------- защитные герои базы соперника в enemyFromOpponent ---------- */
  {
    const unitsCtx = ctx;
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/data/units.js'), 'utf8'), unitsCtx,
      { filename: 'js/data/units.js' });
    Sky.Data.buildings = {
      citadel: { id: 'citadel', category: 'citadel', size: [4, 4], levels: [{ hp: 1000 }] },
      heroes_hall: { id: 'heroes_hall', category: 'army', size: [3, 3], levels: [{ hp: 800 }] },
      wall: { id: 'wall', category: 'wall', size: [1, 1], levels: [{ hp: 200 }] }
    };
    const op = {
      name: 'Защитник', th: 4, token: 'tok-h', trophies: 100,
      resources: { gold: 100, elixir: 100, dark: 0 },
      buildings: [
        { type: 'citadel', x: 20, y: 20, level: 4 },
        { type: 'heroes_hall', x: 10, y: 10, level: 1 },
        { type: 'wall', x: 9, y: 11, level: 1 }
      ],
      heroes: [
        { id: 'strazh', level: 4 },
        { id: 'ohotnica', level: 2 },
        { id: 'klinok', level: 0 },
        { id: 'unknown', level: 5 }
      ]
    };
    const enemy = Sky.Pvp._enemyFromOpponent(op);
    const heroes = enemy && enemy.heroes;
    check('клиент: enemyFromOpponent переносит открытых героев с реальными уровнями',
      Array.isArray(heroes) && heroes.length === 2 &&
        heroes.some(h => h.id === 'strazh' && h.level === 4) &&
        heroes.some(h => h.id === 'ohotnica' && h.level === 2) &&
        !heroes.some(h => h.id === 'klinok'),
      heroes);
    const nearHall = heroes && heroes.every(h => {
      const dx = Math.max(10 - (h.x + 0.5), 0, (h.x + 0.5) - 13);
      const dy = Math.max(10 - (h.y + 0.5), 0, (h.y + 0.5) - 13);
      const hallCell = h.x >= 10 && h.x < 13 && h.y >= 10 && h.y < 13;
      const wallCell = h.x === 9 && h.y === 11;
      return !hallCell && !wallCell && Math.hypot(dx, dy) <= 2.6;
    });
    check('клиент: защитники привязаны к heroes_hall и не стоят в стенах/здании',
      !!nearHall && heroes.every(h => Number.isInteger(h.x) && Number.isInteger(h.y)),
      heroes);

    // Объект-карта уровней и фильтрация по порогу открытия (искрожрец — с Цит.5).
    const mapEnemy = Sky.Pvp._enemyFromOpponent({
      th: 4, buildings: op.buildings,
      heroes: { strazh: { level: 3 }, ohotnica: 1, iskrozhrets: 1 }
    });
    check('клиент: enemyFromOpponent принимает карту героев save.heroes и режет закрытых',
      !!mapEnemy && mapEnemy.heroes.length === 2 &&
        mapEnemy.heroes.some(h => h.id === 'strazh' && h.level === 3) &&
        mapEnemy.heroes.some(h => h.id === 'ohotnica' && h.level === 1) &&
        !mapEnemy.heroes.some(h => h.id === 'iskrozhrets'),
      mapEnemy && mapEnemy.heroes);
    // Уровень выше текущей Цитадели зажимается, а не прокидывается как есть.
    const cappedEnemy = Sky.Pvp._enemyFromOpponent({
      th: 2, buildings: op.buildings,
      heroes: { strazh: 2, klinok: 7, grozoderzhets: 10 }
    });
    check('клиент: состав защитников ограничен порогом открытия Цитадели соперника',
      !!cappedEnemy && cappedEnemy.heroes.length === 1 &&
        cappedEnemy.heroes[0].id === 'strazh' && cappedEnemy.heroes[0].level === 2,
      cappedEnemy && cappedEnemy.heroes);
    const cheatedEnemy = Sky.Pvp._enemyFromOpponent({
      th: 2, buildings: op.buildings,
      heroes: { strazh: 9 }
    });
    check('клиент: завышенный уровень защитника (выше Цитадели) отбрасывается',
      !!cheatedEnemy && cheatedEnemy.heroes.length === 0,
      cheatedEnemy && cheatedEnemy.heroes);
    const noHall = Sky.Pvp._enemyFromOpponent({
      th: 4, heroes: op.heroes,
      buildings: [{ type: 'citadel', x: 20, y: 20, level: 4 }]
    });
    check('клиент: без Зала героев защитников нет',
      !!noHall && Array.isArray(noHall.heroes) && noHall.heroes.length === 0,
      noHall && noHall.heroes);
  }

  /* ---------- ответная буря: startRevenge ---------- */
  {
    const toasts = [];
    const battleStarts = [];
    Sky.UI.toast = function (text, kind) { toasts.push({ text: String(text), kind: kind }); };
    Sky.UI.closeModal = function () {};
    Sky.Data = {
      buildings: {
        citadel: { id: 'citadel', category: 'citadel', size: [4, 4], levels: [{ hp: 1000 }] },
        wall: { id: 'wall', category: 'wall', size: [1, 1], levels: [{ hp: 200 }] }
      }
    };
    Sky.State = {
      changed: function () {},
      breakQuiet: function () { return false; }
    };
    Sky.Battle = { start: function (params) { battleStarts.push(params); } };
    Sky.Scenes = { currentName: 'village' };
    const opp = {
      name: 'Обидчик', th: 3, token: 'tok-opp-1', trophies: 120,
      resources: { gold: 1000, elixir: 500, dark: 100 },
      buildings: [
        { type: 'citadel', x: 10, y: 10, level: 2 },
        { type: 'wall', x: 12, y: 10, level: 1 },
        { type: 'wall', x: 13, y: 10, level: 1 }
      ]
    };
    let targetReply = { ok: true, opponent: opp, opponentToken: 'tok-opp-1', revengeId: 7 };
    let targetToken = null;
    Sky.Platform = {
      pvpTarget: async function (t) { targetToken = t; return targetReply; }
    };

    const rec = { id: 7, attackerToken: 'rev-token-1', revengeUsed: false };
    const params = await Sky.Pvp.startRevenge(rec);
    check('клиент: startRevenge с валидным ответом запускает бой без тоста ошибки',
      !!params && battleStarts.length === 1 && toasts.length === 0 &&
      targetToken === 'rev-token-1',
      { started: !!params, battles: battleStarts.length, toasts: toasts });
    check('клиент: startRevenge передаёт в бой real-базу с токеном и revengeId',
      !!params && params.enemy && params.enemy.real === true &&
      params.enemy.owner && params.enemy.owner.token === 'tok-opp-1' &&
      params.pvp && params.pvp.opponentToken === 'tok-opp-1' &&
      rec.revengeUsed === true,
      { pvp: params && params.pvp, rec: rec });
    const ab = Sky.Pvp._activeBattle();
    check('клиент: startRevenge сохраняет revengeId и токен в activeBattle',
      !!ab && ab.real === true && ab.revengeId === 7 && ab.opponentToken === 'tok-opp-1', ab);
    check('клиент: startRevenge режет лут вдвое',
      !!params && params.enemy && params.enemy.loot &&
      params.enemy.loot.gold === 100 && params.enemy.loot.elixir === 50 &&
      params.enemy.loot.dark === 10, params && params.enemy && params.enemy.loot);

    /* Токен только на верхнем уровне ответа (старый формат). */
    const oppNoToken = Object.assign({}, opp);
    delete oppNoToken.token;
    targetReply = { ok: true, opponent: oppNoToken, opponentToken: 'tok-top-2', revengeId: 3 };
    battleStarts.length = 0;
    toasts.length = 0;
    const rec2 = { id: 3, attackerToken: 'rev-token-2', revengeUsed: false };
    const params2 = await Sky.Pvp.startRevenge(rec2);
    check('клиент: startRevenge берёт opponentToken с верхнего уровня, если его нет в opponent',
      !!params2 && params2.pvp && params2.pvp.opponentToken === 'tok-top-2' &&
      toasts.length === 0 && rec2.revengeUsed === true,
      { pvp: params2 && params2.pvp, toasts: toasts, rec: rec2 });

    /* Битый ответ: opponent без buildings/Цитадели → тост ошибки, бой не стартует. */
    targetReply = { ok: true, opponent: { th: 2 }, opponentToken: 'tok-bad', revengeId: 9 };
    battleStarts.length = 0;
    toasts.length = 0;
    const rec3 = { id: 9, attackerToken: 'rev-token-3', revengeUsed: false };
    const params3 = await Sky.Pvp.startRevenge(rec3);
    check('клиент: startRevenge на битом opponent сообщает ошибку и не начинает бой',
      params3 === null && battleStarts.length === 0 && toasts.length === 1 &&
      /Не удалось загрузить базу/.test(toasts[0].text) && rec3.revengeUsed === false,
      { result: params3, battles: battleStarts.length, toasts: toasts, rec: rec3 });

    /* Пустой ответ сервера → понятный тост, бой не стартует. */
    targetReply = null;
    battleStarts.length = 0;
    toasts.length = 0;
    const rec4 = { id: 10, attackerToken: 'rev-token-4', revengeUsed: false };
    const params4 = await Sky.Pvp.startRevenge(rec4);
    check('клиент: startRevenge на пустом ответе сообщает ошибку и не начинает бой',
      params4 === null && battleStarts.length === 0 && toasts.length === 1 &&
      /Ответная буря недоступна/.test(toasts[0].text) && rec4.revengeUsed === false,
      { result: params4, battles: battleStarts.length, toasts: toasts, rec: rec4 });

    /* Сбой запуска боя не должен помечать ответную бурю использованной. */
    targetReply = { ok: true, opponent: opp, opponentToken: 'tok-opp-1', revengeId: 12 };
    battleStarts.length = 0;
    toasts.length = 0;
    const rec5b = { id: 12, attackerToken: 'rev-token-5b', revengeUsed: false };
    const origStart = Sky.Battle.start;
    Sky.Battle.start = function () { throw new Error('boom-start'); };
    let startThrew = false;
    try { await Sky.Pvp.startRevenge(rec5b); }
    catch (e) { startThrew = true; }
    Sky.Battle.start = origStart;
    check('клиент: startRevenge при сбое старта не сжигает попытку',
      startThrew && rec5b.revengeUsed === false,
      { threw: startThrew, rec: rec5b });

    /* Запись без attackerToken → отказ до сетевого запроса. */
    battleStarts.length = 0;
    toasts.length = 0;
    const params5 = await Sky.Pvp.startRevenge({ id: 11 });
    check('клиент: startRevenge без attackerToken сообщает ошибку',
      params5 === null && battleStarts.length === 0 && toasts.length === 1 &&
      /нет ответного адреса/.test(toasts[0].text), { result: params5, toasts: toasts });
  }

  /* ---------- outbox: отчёт об атаке не теряется при офлайне ---------- */
  {
    /* Даём отработать стартовому setTimeout(flushOutbox) из pvp.js. */
    await new Promise(function (resolve) { setTimeout(resolve, 0); });
    const mem = {};
    ctx.localStorage = {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
      setItem: function (k, v) { mem[k] = String(v); },
      removeItem: function (k) { delete mem[k]; }
    };
    Sky.Cloud = {
      authPayload: function () { return { player: 'web:' + 'a'.repeat(32), token: 't' }; }
    };
    Sky.State.game = {
      name: 'Атакующий', trophies: 100,
      resources: { gold: 0, elixir: 0, dark: 0 }, attackLog: []
    };
    Sky.State.windLootMult = function () { return 1.05; };
    let networkOnline = false;
    let sends = 0;
    Sky.Platform.reportPvpResult = function (p) {
      sends++;
      if (!networkOnline) return Promise.resolve(null);
      return Promise.resolve({ ok: true, duplicate: false, loss: p.loot });
    };
    Sky.Battle.start = function () {};
    Sky.Pvp.resetRotation();
    Sky.Pvp.start({
      th: 2, seed: 1, real: true, trophyOffer: 20,
      opponent: { token: 'tok-outbox', name: 'Цель' },
      enemy: {
        th: 2, seed: 1, buildings: [{ type: 'citadel', x: 0, y: 0, level: 1 }],
        walls: [], traps: [], loot: { gold: 0, elixir: 0, dark: 0 }
      },
      loot: { gold: 0, elixir: 0, dark: 0 }
    });
    Sky.Pvp.onBattleFinished({ stars: 2, percent: 40, loot: { gold: 10, elixir: 5, dark: 1 } });
    await new Promise(function (resolve) { setTimeout(resolve, 0); });
    const queued = Sky.Pvp._outboxRead();
    check('клиент: офлайн-отчёт арены сохранён в outbox с wind-бонусом',
      queued.length === 1 && queued[0].opponentToken === 'tok-outbox' &&
        !!queued[0].attackId && queued[0].lootBonus === 1.05 &&
        sends === 1, { queued: queued, sends: sends });
    networkOnline = true;
    Sky.Pvp._outboxFlush();
    await new Promise(function (resolve) { setTimeout(resolve, 0); });
    check('клиент: outbox отправляется при появлении сети и очищается',
      sends === 2 && Sky.Pvp._outboxRead().length === 0,
      { sends: sends, left: Sky.Pvp._outboxRead() });
    Sky.Battle.start = function (params) { battleStarts.push(params); };
  }

  /* ---------- outbox: поля, лимит, busy, сеть ---------- */
  {
    Sky.Pvp._outboxWrite([]);
    for (let i = 0; i < 12; i++) {
      Sky.Pvp._outboxPush({
        opponentToken: 'tok-' + i,
        attackId: 'atk-' + String(i).padStart(8, '0'),
        stars: i % 4,
        loot: { gold: i, elixir: i * 2, dark: i * 3 },
        attackerName: 'Имя' + i,
        revengeId: i ? 7 : 0,
        lootBonus: i ? 1.05 : 1
      });
    }
    const q = Sky.Pvp._outboxRead();
    const last = q[q.length - 1];
    check('клиент: outbox хранит все поля и ограничен 10',
      q.length === 10 && Sky.Pvp._outboxMax === 10 &&
        last.opponentToken === 'tok-11' && last.stars === 3 &&
        last.loot.gold === 11 && last.loot.elixir === 22 && last.loot.dark === 33 &&
        last.attackerName === 'Имя11' && last.revengeId === 7 && last.lootBonus === 1.05,
      last);
    Sky.Pvp._outboxWrite([]);

    const savedReport = Sky.Platform.reportPvpResult;
    let reportCalls = 0;
    let release = null;
    Sky.Platform.reportPvpResult = function (p) {
      reportCalls++;
      return new Promise(function (resolve) {
        release = function () { resolve({ ok: true, duplicate: false, loss: p.loot }); };
      });
    };
    Sky.Pvp._outboxPush({
      opponentToken: 'tok-busy', attackId: 'busy-attack-1', stars: 1,
      loot: { gold: 1, elixir: 0, dark: 0 }, attackerName: 'Занято'
    });
    Sky.Pvp._outboxFlush();
    Sky.Pvp._outboxFlush();
    check('клиент: outbox не отправляет одновременно (busy)',
      reportCalls === 1 && Sky.Pvp._outboxBusy() === true,
      { calls: reportCalls, busy: Sky.Pvp._outboxBusy() });
    release();
    await new Promise(function (resolve) { setTimeout(resolve, 0); });
    check('клиент: после успешного ответа запись удалена',
      reportCalls === 1 && Sky.Pvp._outboxRead().length === 0 &&
        Sky.Pvp._outboxBusy() === false,
      { calls: reportCalls, left: Sky.Pvp._outboxRead() });

    let failCalls = 0;
    Sky.Platform.reportPvpResult = function () {
      failCalls++;
      return Promise.resolve(null);
    };
    Sky.Pvp._outboxPush({
      opponentToken: 'tok-net', attackId: 'net-attack-1', stars: 2,
      loot: { gold: 2, elixir: 1, dark: 0 }, attackerName: 'Сеть'
    });
    Sky.Pvp._outboxFlush();
    await new Promise(function (resolve) { setTimeout(resolve, 0); });
    check('клиент: при сетевой ошибке (null) отчёт остаётся в очереди',
      failCalls >= 1 && Sky.Pvp._outboxRead().length === 1 &&
        Sky.Pvp._outboxRead()[0].attackId === 'net-attack-1' &&
        Sky.Pvp._outboxBusy() === false,
      { calls: failCalls, left: Sky.Pvp._outboxRead() });
    Sky.Pvp._outboxWrite([]);
    Sky.Platform.reportPvpResult = savedReport;
  }

  /* ---------- сверка кубков/лута с сервером ---------- */
  {
    const g = {
      name: 'Атакующий', trophies: 124,
      resources: { gold: 110, elixir: 0, dark: 0 },
      attackLog: [{ loot: { gold: 10, elixir: 0, dark: 0 }, trophies: 24 }]
    };
    Sky.State.game = g;
    const entry = g.attackLog[0];
    const battle = { trophiesBefore: 100, actualTrophies: 24, logEntry: entry };
    Sky.Pvp._reconcileLoot(
      { loot: { gold: 10, elixir: 0, dark: 0 } },
      { ok: true, duplicate: false, loss: { gold: 5, elixir: 0, dark: 0 }, trophies: 30 },
      battle
    );
    check('клиент: успешный ответ сверяет кубки (before + trophies) и лут',
      g.trophies === 130 && entry.trophies === 30 &&
        battle.actualTrophies === 30 && battle.serverTrophies === 30 &&
        g.resources.gold === 105 && entry.loot.gold === 5,
      { trophies: g.trophies, entry: entry, battle: battle, gold: g.resources.gold });

    const g2 = {
      name: 'Атакующий', trophies: 92,
      resources: { gold: 110, elixir: 0, dark: 0 },
      attackLog: [{ loot: { gold: 10, elixir: 0, dark: 0 }, trophies: -8 }]
    };
    Sky.State.game = g2;
    const entry2 = g2.attackLog[0];
    const battle2 = { trophiesBefore: 100, actualTrophies: -8, logEntry: entry2 };
    Sky.Pvp._reconcileLoot(
      { loot: { gold: 10, elixir: 0, dark: 0 } },
      { ok: false, error: 'shielded' },
      battle2
    );
    check('клиент: отказ сервера откатывает кубки и лут',
      g2.trophies === 100 && entry2.trophies === 0 && entry2.reverted === true &&
        entry2.serverError === 'shielded' && g2.resources.gold === 100 &&
        entry2.loot.gold === 0 && battle2.actualTrophies === 0,
      { trophies: g2.trophies, entry: entry2, gold: g2.resources.gold, battle: battle2 });
  }

  /* ---------- сервер: publicOpponent отдаёт только валидных героев ---------- */
  {
    const pub = publicOpponent({
      player: 'web:' + 'b'.repeat(32),
      save: {
        th: 2,
        name: 'Защитник',
        resources: { gold: 10, elixir: 20, dark: 0 },
        buildings: [
          { type: 'citadel', x: 20, y: 20, level: 2 },
          { type: 'heroes_hall', x: 10, y: 10, level: 1 }
        ],
        heroes: {
          strazh: { level: 2 },
          ohotnica: { level: 1 },
          klinok: { level: 7 },
          grozoderzhets: { level: 999 },
          hacker: { level: 5 }
        }
      }
    }, Date.now(), { pvpTokenSecret: 'test-secret' });
    check('сервер: publicOpponent.heroes — только открытые по TH герои с валидными уровнями',
      !!pub && Array.isArray(pub.heroes) && pub.heroes.length === 1 &&
        JSON.stringify(pub.heroes) === JSON.stringify([{ id: 'strazh', level: 2 }]),
      pub && pub.heroes);
    const pub9 = publicOpponent({
      player: 'web:' + 'c'.repeat(32),
      save: {
        th: 9,
        name: 'Защитник9',
        resources: { gold: 10, elixir: 20, dark: 0 },
        buildings: [
          { type: 'citadel', x: 20, y: 20, level: 9 },
          { type: 'heroes_hall', x: 10, y: 10, level: 1 }
        ],
        heroes: {
          strazh: { level: 9 }, ohotnica: { level: 7 }, iskrozhrets: { level: 5 },
          klinok: { level: 3 }, grozoderzhets: { level: 1 }
        }
      }
    }, Date.now(), { pvpTokenSecret: 'test-secret' });
    check('сервер: publicOpponent.heroes на TH9 — все пятеро с уровнями 9/7/5/3/1',
      !!pub9 && JSON.stringify(pub9.heroes) === JSON.stringify([
        { id: 'strazh', level: 9 }, { id: 'ohotnica', level: 7 },
        { id: 'iskrozhrets', level: 5 }, { id: 'klinok', level: 3 },
        { id: 'grozoderzhets', level: 1 }
      ]), pub9 && pub9.heroes);
    const pubNoHall = publicOpponent({
      player: 'web:' + 'd'.repeat(32),
      save: {
        th: 5,
        name: 'БезЗала',
        resources: { gold: 10, elixir: 20, dark: 0 },
        buildings: [{ type: 'citadel', x: 20, y: 20, level: 5 }],
        heroes: { strazh: { level: 1 }, ohotnica: { level: 1 } }
      }
    }, Date.now(), { pvpTokenSecret: 'test-secret' });
    check('сервер: publicOpponent.heroes без Зала героев — пусто',
      !!pubNoHall && Array.isArray(pubNoHall.heroes) && pubNoHall.heroes.length === 0,
      pubNoHall && pubNoHall.heroes);
    const nowBusy = Date.now();
    const pubBusy = publicOpponent({
      player: 'web:' + 'e'.repeat(32),
      save: {
        th: 5,
        name: 'Занятые',
        resources: { gold: 10, elixir: 20, dark: 0 },
        buildings: [
          { type: 'citadel', x: 20, y: 20, level: 5 },
          { type: 'heroes_hall', x: 10, y: 10, level: 1 }
        ],
        heroes: {
          strazh: { level: 3, recoverUntil: nowBusy + 60000 },
          ohotnica: { level: 2, upgrading: true, upTo: 3 },
          iskrozhrets: { level: 1, recoverUntil: 0 }
        }
      }
    }, nowBusy, { pvpTokenSecret: 'test-secret' });
    check('сервер: publicOpponent не отдаёт восстанавливающихся/улучшающихся героев',
      !!pubBusy && JSON.stringify(pubBusy.heroes) === JSON.stringify([{ id: 'iskrozhrets', level: 1 }]),
      pubBusy && pubBusy.heroes);
  }
}

/* Ответная буря: record.pvp.used/lastTs переживает рестарт сервера. */
async function revengePersistenceChecks() {
  const dir = tmpDir();
  const cfg = {
    PORT: '0', HOST: '127.0.0.1', DATA_DIR: dir,
    ALLOWED_ORIGINS: '*', VK_APP_ID: APP_ID, VK_APP_SECRET: SECRET
  };
  let srv = createPaymentsServer(cfg);
  await listen(srv);
  let port = srv.address().port;
  const R1 = { player: 'web:' + hex(16), token: hex(32) };
  const R2 = { player: 'web:' + hex(16), token: hex(32) };
  for (const c of [R1, R2]) {
    await register(port, c.player, c.token);
    await putSave(port, c, makeSave({ th: 2, gold: 1000 }), 0);
  }
  const atk = await request(port, 'POST', '/pvp/result', {
    player: R1.player, token: R1.token,
    opponentToken: makeOpponentToken(R2.player, SECRET),
    attackId: hex(16), stars: 2, loot: { gold: 1000, elixir: 0, dark: 0 }
  }, { 'X-Real-IP': '10.50.0.1' });
  check('pers.: R1 атакует R2', atk.status === 200 && atk.json.ok === true, atk.json);
  const r2 = await getSave(port, R2);
  const entry = r2.json.save.defenseLog[0];
  const target = await request(port, 'POST', '/pvp/target', {
    player: R2.player, token: R2.token, revengeToken: entry.attackerToken
  }, { 'X-Real-IP': '10.50.0.2' });
  check('pers.: /pvp/target выдаёт базу R1', target.status === 200 &&
    target.json.ok === true && target.json.revengeId === entry.id, target.json);
  const revenge = await request(port, 'POST', '/pvp/result', {
    player: R2.player, token: R2.token,
    opponentToken: target.json.opponentToken,
    revengeId: target.json.revengeId,
    attackId: hex(16), stars: 1, loot: { gold: 5000, elixir: 0, dark: 0 }
  }, { 'X-Real-IP': '10.50.0.3' });
  check('pers.: ответная буря R2 принята и записана в record.pvp',
    revenge.status === 200 && revenge.json.ok === true && revenge.json.revenge === true,
    revenge.json);
  const r2rec = srv.cloud._read(R2.player);
  check('pers.: record.pvp.used/lastTs на диске',
    !!r2rec && !!r2rec.pvp && r2rec.pvp.used &&
      r2rec.pvp.used[String(entry.id)] > 0 && r2rec.pvp.lastTs > 0,
    r2rec && r2rec.pvp);

  await close(srv);
  srv = createPaymentsServer(cfg);
  await listen(srv);
  port = srv.address().port;
  const repeat = await request(port, 'POST', '/pvp/target', {
    player: R2.player, token: R2.token, revengeToken: entry.attackerToken
  }, { 'X-Real-IP': '10.50.0.4' });
  check('pers.: после рестарта повтор ответной бури запрещён (record.pvp)',
    repeat.status === 409 && repeat.json.ok === false &&
      repeat.json.error === 'revenge_used', repeat.json);
  await close(srv);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

async function main() {
  const dataDir = tmpDir();
  const server = createPaymentsServer({
    PORT: '0',
    HOST: '127.0.0.1',
    DATA_DIR: dataDir,
    ALLOWED_ORIGINS: '*',
    VK_APP_ID: APP_ID,
    VK_APP_SECRET: SECRET
  });
  await listen(server);
  const port = server.address().port;

  const A = { player: 'web:' + hex(16), token: hex(32) };
  const B = { player: 'web:' + hex(16), token: hex(32) };
  const C = { player: 'web:' + hex(16), token: hex(32) };
  const D = { player: 'web:' + hex(16), token: hex(32) };
  const E = { player: 'web:' + hex(16), token: hex(32) };

  for (const creds of [A, B, C, D, E]) {
    const reg = await register(port, creds.player, creds.token);
    check('регистрация ' + creds.player.slice(0, 10), reg.status === 200 && reg.json.ok === true, reg.json);
  }

  check('A: сейв TH2', (await putSave(port, A, makeSave({ th: 2 }), 0)).json.ok === true);
  check('B: сейв TH2', (await putSave(port, B, makeSave({ th: 2, name: 'Защитник', gold: 1000 }), 0)).json.ok === true);
  check('C: сейв TH1', (await putSave(port, C, makeSave({ th: 1 }), 0)).json.ok === true);
  check('D: сейв TH2 со щитом', (await putSave(port, D, makeSave({
    th: 2, shieldUntil: Date.now() + 3600 * 1000
  }), 0)).json.ok === true);
  check('E: сейв TH5', (await putSave(port, E, makeSave({ th: 5 }), 0)).json.ok === true);

  /* ---------- подбор: чужой, TH±1, без щита ---------- */
  let picked = null;
  let leak = false;
  for (let i = 0; i < 8; i++) {
    const res = await opponent(port, A);
    if (res.status !== 200 || !res.json || res.json.ok !== true) {
      check('opponent HTTP 200', false, res);
      break;
    }
    const op = res.json.opponent;
    if (!op) {
      check('opponent найден', false, res.json);
      break;
    }
    if (!picked) picked = op;
    const key = opponentKey(op);
    if (!key) leak = true;
    if (key === A.player) leak = true;
    if (key === C.player || key === D.player || key === E.player) leak = true;
    if (op.th < 2) leak = true;
  }
  check('opponent: сам, TH1, щит и дальний TH исключены', !!picked && !leak, picked);
  check('opponent: это B (TH2, ±1)', !!picked && opponentKey(picked) === B.player,
    picked && opponentKey(picked));
  check('opponent: th и имя', !!picked && picked.th === 2 && picked.name === 'Защитник', picked);
  check('opponent: только публичные поля',
    !!picked && Object.keys(picked).sort().join(',') ===
      'buildings,clanTroops,cosmetics,heroes,name,resources,shieldUntil,th,token,trophies,trophyOffer', picked && Object.keys(picked));
  check('opponent: heroes — публичный список защитников (без сейва)',
    !!picked && Array.isArray(picked.heroes), picked && picked.heroes);
  check('opponent: trophyOffer 20..35 и детерминирован на сутки',
    !!picked && Number.isInteger(picked.trophyOffer) &&
      picked.trophyOffer >= 20 && picked.trophyOffer <= 35,
    picked && picked.trophyOffer);
  const pickedAgain = await opponent(port, A, { 'X-Real-IP': '10.10.0.99' });
  check('opponent: тот же соперник — тот же trophyOffer',
    !!pickedAgain.json && !!pickedAgain.json.opponent &&
      pickedAgain.json.opponent.trophyOffer === picked.trophyOffer,
    pickedAgain.json && pickedAgain.json.opponent && pickedAgain.json.opponent.trophyOffer);
  check('opponent: нет playerId/токена/аватара/gemOrders',
    !!picked && String(picked.token).indexOf('web:') < 0 &&
      String(picked.token).indexOf('vk:') < 0 &&
      picked.key === undefined &&
      picked.resources.gems === undefined &&
      JSON.stringify(picked).indexOf('secret_order') < 0 &&
      JSON.stringify(picked).indexOf('base64') < 0);
  check('opponent: opaque token проверяется GCM (подделка/обрезка/старый формат)',
    !!picked && decodeOpponentToken(picked.token + 'x', SECRET) === null &&
      decodeOpponentToken(picked.token.slice(0, -2), SECRET) === null &&
      decodeOpponentToken(picked.token, SECRET) === B.player &&
      decodeOpponentToken(picked.token, 'wrong-secret') === null);
  {
    const sampleKeys = [A.player, 'vk:123456'];
    let opaque = true;
    for (const key of sampleKeys) {
      const t1 = makeOpponentToken(key, SECRET);
      const t2 = makeOpponentToken(key, SECRET);
      const b64 = Buffer.from(key, 'utf8').toString('base64')
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      if (!t1 || !/^[A-Za-z0-9_-]+$/.test(t1)) opaque = false;
      if (t1 === t2) opaque = false; // случайный IV
      if (t1.indexOf('web:') >= 0 || t1.indexOf('vk:') >= 0) opaque = false;
      if (t1.indexOf(b64) >= 0 || t1.indexOf(b64.slice(0, 8)) >= 0) opaque = false;
      if (decodeOpponentToken(t1, SECRET) !== key) opaque = false;
      if (decodeOpponentToken(t1, SECRET + 'x') !== null) opaque = false;
      /* Старый формат base64url(player)+.HMAC больше не декодируется. */
      const legacy = b64 + '.' + crypto.createHmac('sha256', SECRET).update(b64).digest('hex');
      if (decodeOpponentToken(legacy, SECRET) !== null) opaque = false;
    }
    opaque = opaque && makeOpponentToken('', SECRET) === '' &&
      makeOpponentToken('web:not-hex', SECRET) === '' &&
      makeOpponentToken('bad', SECRET) === '';
    check('токен: шифрованный, случайный, без base64(playerKey) и старого формата', opaque);
  }
  check('opponent: здания с x/y/level',
    !!picked && picked.buildings.length >= 3 &&
      picked.buildings.every(function (b) { return b && b.type && b.x != null && b.y != null && b.level >= 1; }),
    picked && picked.buildings);

  /* ---------- фолбэк: если в ±1 никого, берём любого без щита ---------- */
  await addShield(port, B, 1);
  const fallback = await opponent(port, A);
  check('opponent: фолбэк на любой TH, если рядом никого',
    fallback.status === 200 && fallback.json.opponent &&
      opponentKey(fallback.json.opponent) === E.player,
    fallback.json);

  await addShield(port, E, 1);
  const none = await opponent(port, A);
  check('opponent: все под щитом/TH1 → null',
    none.status === 200 && none.json.ok === true && none.json.opponent === null, none.json);

  /* ---------- результат: списание лута и запись ---------- */
  /* Снимаем щит, который добавили для проверки подбора. */
  const gotShield = await getSave(port, B);
  const unshielded = gotShield.json.save;
  unshielded.shieldUntil = 0;
  await putSave(port, B, unshielded, gotShield.json.rev);

  const gotBefore = await getSave(port, B);
  check('B: сейв до атаки', gotBefore.status === 200 && gotBefore.json.save.resources.gold === 1000);
  const shield = gotBefore.json.save.shieldUntil;
  check('B: щит снят для атаки', !(shield > Date.now()));

  const attackId = hex(16);
  const bToken = picked.token;
  const attack = await request(port, 'POST', '/pvp/result', {
    player: A.player,
    token: A.token,
    opponentToken: bToken,
    attackId: attackId,
    stars: 2,
    loot: { gold: 5000, elixir: 10000, dark: 1000000 },
    attackerName: 'Атакующий'
  });
  check('result: 200 ok', attack.status === 200 && attack.json.ok === true, attack.json);
  check('result: лут урезан до 20%',
    attack.json.loss && attack.json.loss.gold === 200 &&
      attack.json.loss.elixir === 100 && attack.json.loss.dark === 20, attack.json.loss);
  check('result: серверная дельта кубков совпадает с формулой (2★ = +offer)',
    attack.json.trophies === picked.trophyOffer &&
      attack.json.trophyOffer === picked.trophyOffer,
    { trophies: attack.json.trophies, offer: picked.trophyOffer });

  const gotAfter = await getSave(port, B);
  const saveAfter = gotAfter.json.save;
  check('B: ресурсы списаны',
    saveAfter.resources.gold === 800 && saveAfter.resources.elixir === 400 &&
      saveAfter.resources.dark === 80, saveAfter.resources);
  const log = Array.isArray(saveAfter.defenseLog) ? saveAfter.defenseLog : [];
  check('B: одна real-запись', log.length === 1 && log[0].real === true && log[0].seen === false, log);
  check('B: поля записи',
    log[0] && log[0].stars === 2 && log[0].repelled === false &&
      log[0].attacker === 'Атакующий' && log[0].attackId === attackId &&
      log[0].loss.gold === 200 && log[0].lossPct === 0.2 &&
      log[0].id === saveAfter.raidSeq, log[0]);
  check('B: defenseStars, без щита и без отбитых',
    saveAfter.defenseStars === 2 && saveAfter.raidsRepelled === 0 &&
      !(saveAfter.shieldUntil > Date.now()), {
      stars: saveAfter.defenseStars, repelled: saveAfter.raidsRepelled,
      shieldUntil: saveAfter.shieldUntil
    });

  /* ---------- идемпотентность ---------- */
  const repeat = await request(port, 'POST', '/pvp/result', {
    player: A.player,
    token: A.token,
    opponentToken: bToken,
    attackId: attackId,
    stars: 2,
    loot: { gold: 200, elixir: 100, dark: 20 },
    attackerName: 'Атакующий'
  });
  check('repeat: duplicate', repeat.status === 200 && repeat.json.ok === true &&
    repeat.json.duplicate === true, repeat.json);
  const gotRepeat = await getSave(port, B);
  check('repeat: лут не списан второй раз',
    gotRepeat.json.save.resources.gold === 800 &&
      gotRepeat.json.save.defenseLog.length === 1, gotRepeat.json.save.resources);

  /* ---------- 3★ даёт щит на 4 часа ---------- */
  const before3 = Date.now();
  const attack3 = await request(port, 'POST', '/pvp/result', {
    player: A.player,
    token: A.token,
    opponentToken: bToken,
    attackId: hex(16),
    stars: 3,
    loot: { gold: 0, elixir: 0, dark: 0 },
    attackerName: 'Атакующий'
  });
  check('3★: 200 ok', attack3.status === 200 && attack3.json.ok === true, attack3.json);
  check('3★: trophies = +offer', attack3.json.trophies === picked.trophyOffer,
    { got: attack3.json.trophies, offer: picked.trophyOffer });
  const got3 = await getSave(port, B);
  check('3★: defenseLog 2 записи',
    got3.json.save.defenseLog.length === 2 && got3.json.save.defenseLog[0].stars === 3,
    got3.json.save.defenseLog);
  check('3★: defenseStars 5, щит >= 4ч',
    got3.json.save.defenseStars === 5 &&
      got3.json.save.shieldUntil >= before3 + 4 * 3600 * 1000 - 5000,
    { stars: got3.json.save.defenseStars, shieldUntil: got3.json.save.shieldUntil });

  /* ---------- отбитая буря (0–1★) ---------- */
  const gotB = await getSave(port, B);
  const bSave = gotB.json.save;
  bSave.shieldUntil = 0;
  await putSave(port, B, bSave, gotB.json.rev);
  const attack0 = await request(port, 'POST', '/pvp/result', {
    player: A.player, token: A.token, opponentToken: bToken,
    attackId: hex(16), stars: 0, loot: {}, attackerName: 'Слабый'
  });
  check('0★: ok', attack0.status === 200 && attack0.json.ok === true, attack0.json);
  check('0★: серверная дельта кубков = -8', attack0.json.trophies === -8, attack0.json);
  const gotRepelled = await getSave(port, B);
  check('0★: запись отбита и raidsRepelled=1',
    gotRepelled.json.save.defenseLog[0].repelled === true &&
      gotRepelled.json.save.raidsRepelled === 1, {
      entry: gotRepelled.json.save.defenseLog[0],
      repelled: gotRepelled.json.save.raidsRepelled
    });

  /* ---------- авторизация ---------- */
  const badToken = await request(port, 'GET',
    '/pvp/opponent?player=' + encodeURIComponent(A.player) + '&token=' + hex(32));
  check('чужой токен: 403', badToken.status === 403 && badToken.json.ok === false, badToken.json);

  const badTokenFormat = await request(port, 'GET',
    '/pvp/opponent?player=' + encodeURIComponent(A.player) + '&token=zzz');
  check('невалидный токен: 403',
    badTokenFormat.status === 403 && badTokenFormat.json.error === 'bad_token', badTokenFormat.json);

  const badResult = await request(port, 'POST', '/pvp/result', {
    player: A.player, token: hex(32), opponentToken: bToken,
    attackId: hex(16), stars: 3, loot: {}
  });
  check('result с чужим токеном: 403', badResult.status === 403, badResult.json);

  const selfAttack = await request(port, 'POST', '/pvp/result', {
    player: A.player, token: A.token,
    opponentToken: makeOpponentToken(A.player, SECRET),
    attackId: hex(16), stars: 3, loot: {}
  });
  check('нельзя атаковать себя: 400', selfAttack.status === 400 &&
    selfAttack.json.error === 'self_attack', selfAttack.json);

  const forged = await request(port, 'POST', '/pvp/result', {
    player: A.player, token: A.token,
    opponentToken: bToken.slice(0, -2) + 'xx',
    attackId: hex(16), stars: 3, loot: {}
  });
  check('поддельный opponentToken: 400', forged.status === 400 &&
    forged.json.error === 'bad_opponent_token', forged.json);

  const badOpponent = await request(port, 'POST', '/pvp/result', {
    player: A.player, token: A.token, opponent: 'web:nope',
    attackId: hex(16), stars: 3, loot: {}
  });
  check('legacy opponent без токена: 400 bad_opponent_token', badOpponent.status === 400 &&
    badOpponent.json.error === 'bad_opponent_token', badOpponent.json);
  const beforeLegacyB = await getSave(port, B);
  for (const [idx, legacyKey] of [B.player, 'vk:555001'].entries()) {
    const legacyAttack = await request(port, 'POST', '/pvp/result', {
      player: A.player, token: A.token, opponent: legacyKey,
      attackId: hex(16), stars: 3, loot: { gold: 500, elixir: 500, dark: 0 }
    }, { 'X-Real-IP': '10.77.0.' + (idx + 1) });
    check('legacy opponent ' + legacyKey.slice(0, 6) + '… без opponentToken: 400',
      legacyAttack.status === 400 && legacyAttack.json.error === 'bad_opponent_token' &&
      legacyAttack.json.ok === false, legacyAttack.json);
  }
  const afterLegacyB = await getSave(port, B);
  check('legacy opponent не изменил чужой сейв',
    afterLegacyB.json.rev === beforeLegacyB.json.rev &&
    afterLegacyB.json.save.resources.gold === beforeLegacyB.json.save.resources.gold &&
    afterLegacyB.json.save.resources.elixir === beforeLegacyB.json.save.resources.elixir,
    { revBefore: beforeLegacyB.json.rev, revAfter: afterLegacyB.json.rev });

  /* ---------- attackId живёт дольше defenseLog (cap 20) ---------- */
  /* defenseLog хранит 20 записей, поэтому старый id после 21 атаки
     должен находиться в save.attackIds: повтор не списывает лут. */
  const beforeLong = await getSave(port, B);
  const longSave = beforeLong.json.save;
  longSave.shieldUntil = 0;
  await putSave(port, B, longSave, beforeLong.json.rev);

  const firstLongId = 'long-' + hex(8);
  const firstLong = await request(port, 'POST', '/pvp/result', {
    player: A.player, token: A.token, opponentToken: bToken,
    attackId: firstLongId, stars: 1, loot: { gold: 100, elixir: 0, dark: 0 }
  });
  check('долгая серия: первая атака принята',
    firstLong.status === 200 && firstLong.json.ok === true, firstLong.json);

  for (let i = 0; i < 20; i++) {
    /* Свой X-Real-IP на запрос: не упираемся в 30/мин лимит PvP-маршрутов
       (Caddy в проде всё равно перезаписывает этот заголовок). */
    await request(port, 'POST', '/pvp/result', {
      player: A.player, token: A.token, opponentToken: bToken,
      attackId: 'long-' + i + '-' + hex(8), stars: 1,
      loot: { gold: 10, elixir: 0, dark: 0 }
    }, { 'X-Real-IP': '10.9.0.' + (i + 1) });
  }

  const repeatLong = await request(port, 'POST', '/pvp/result', {
    player: A.player, token: A.token, opponentToken: bToken,
    attackId: firstLongId, stars: 1, loot: { gold: 100, elixir: 0, dark: 0 }
  });
  check('после 20+ атак повтор всё ещё duplicate',
    repeatLong.status === 200 && repeatLong.json.ok === true &&
      repeatLong.json.duplicate === true, repeatLong.json);

  const afterLong = await getSave(port, B);
  check('attackIds копится и не превышает cap',
    Array.isArray(afterLong.json.save.attackIds) &&
      afterLong.json.save.attackIds.indexOf(firstLongId) >= 0 &&
      afterLong.json.save.attackIds.length <= 200,
    afterLong.json.save.attackIds && afterLong.json.save.attackIds.length);
  check('defenseLog по-прежнему ограничен 20',
    afterLong.json.save.defenseLog.length <= 20,
    afterLong.json.save.defenseLog.length);

  /* ---------- тихий час и ответная буря ---------- */
  const qnow = Date.now();
  check('тихий час: quietUntil работает как щит',
    isShielded({ quietUntil: qnow + 60000 }, qnow) === true &&
    isShielded({ quietUntil: qnow - 1 }, qnow) === false);

  const revengeEntry = afterLong.json.save.defenseLog[0];
  check('ответная буря: в записи есть attackerToken',
    !!(revengeEntry && revengeEntry.attackerToken), revengeEntry);
  check('ответная буря: токен указывает на A',
    decodeOpponentToken(revengeEntry && revengeEntry.attackerToken, SECRET) === A.player,
    { token: revengeEntry && revengeEntry.attackerToken, decoded: decodeOpponentToken(revengeEntry && revengeEntry.attackerToken, SECRET) });

  const target = await request(port, 'POST', '/pvp/target', {
    player: B.player, token: B.token,
    revengeToken: revengeEntry.attackerToken
  });
  check('ответная буря: target возвращает базу A',
    target.status === 200 && target.json.ok === true &&
      decodeOpponentToken(target.json.opponentToken, SECRET) === A.player &&
      target.json.revengeId === revengeEntry.id, target.json);

  const beforeA = await getSave(port, A);
  const revenge = await request(port, 'POST', '/pvp/result', {
    player: B.player, token: B.token,
    opponentToken: target.json.opponentToken,
    revengeId: target.json.revengeId,
    attackId: hex(16), stars: 1,
    loot: { gold: 5000, elixir: 0, dark: 0 },
    lootBonus: 1.05,
    attackerName: 'Мститель'
  });
  const capA = Math.floor(beforeA.json.save.resources.gold * 0.105);
  check('ответная буря: лут не больше 10% + ветер',
    revenge.status === 200 && revenge.json.ok === true &&
      revenge.json.revenge === true && capA > 0 &&
      revenge.json.loss.gold <= capA && revenge.json.loss.gold === capA,
    { loss: revenge.json.loss, cap: capA });

  const repeatRevenge = await request(port, 'POST', '/pvp/target', {
    player: B.player, token: B.token,
    revengeToken: revengeEntry.attackerToken
  });
  check('ответная буря: повтор запрещён',
    repeatRevenge.status === 409 &&
      (repeatRevenge.json.error === 'revenge_used' ||
        repeatRevenge.json.error === 'revenge_cooldown'), repeatRevenge.json);

  /* ---------- /pvp/target: удалённая цель (сейв исчез) ---------- */
  const F = { player: 'web:' + hex(16), token: hex(32) };
  const H = { player: 'web:' + hex(16), token: hex(32) };
  check('F: регистрация', (await register(port, F.player, F.token)).json.ok === true);
  check('H: регистрация', (await register(port, H.player, H.token)).json.ok === true);
  check('F: сейв TH2', (await putSave(port, F, makeSave({ th: 2 }), 0)).json.ok === true);
  const ghostToken = makeOpponentToken(F.player, SECRET);
  const hSave = makeSave({ th: 2, name: 'Мститель' });
  hSave.defenseLog = [{
    id: 1, at: Date.now(), stars: 2, repelled: false,
    loss: { gold: 0, elixir: 0, dark: 0 }, seen: false, real: true,
    attacker: 'Призрак', attackerToken: ghostToken, attackId: hex(16)
  }];
  check('H: сейв с записью об атаке F', (await putSave(port, H, hSave, 0)).json.ok === true);
  const delF = await request(port, 'POST', '/save/delete', { player: F.player, token: F.token });
  check('F: сейв удалён', delF.status === 200 && delF.json.ok === true, delF.json);
  const ghostTarget = await request(port, 'POST', '/pvp/target', {
    player: H.player, token: H.token, revengeToken: ghostToken
  });
  check('удалённая цель /pvp/target: один 404 not_found',
    ghostTarget.status === 404 && ghostTarget.json && ghostTarget.json.ok === false &&
      ghostTarget.json.error === 'not_found', ghostTarget);

  /* ---------- ветер в PvP: доля лута 20% × lootBonus (до 21%) ---------- */
  {
    const W1 = { player: 'web:' + hex(16), token: hex(32) };
    const W2 = { player: 'web:' + hex(16), token: hex(32) };
    const W3 = { player: 'web:' + hex(16), token: hex(32) };
    for (const creds of [W1, W2, W3]) {
      check('ветер: регистрация', (await register(port, creds.player, creds.token)).json.ok === true);
    }
    check('ветер: атакующий TH2',
      (await putSave(port, W1, makeSave({ th: 2 }), 0)).json.ok === true);
    check('ветер: защитник W2 TH2',
      (await putSave(port, W2, makeSave({ th: 2, gold: 1000, elixir: 500, dark: 100 }), 0)).json.ok === true);
    check('ветер: защитник W3 TH2',
      (await putSave(port, W3, makeSave({ th: 2, gold: 1000, elixir: 500, dark: 100 }), 0)).json.ok === true);

    const windToken2 = makeOpponentToken(W2.player, SECRET);
    const windAttack = await request(port, 'POST', '/pvp/result', {
      player: W1.player, token: W1.token,
      opponentToken: windToken2, attackId: hex(16), stars: 2,
      loot: { gold: 100000, elixir: 100000, dark: 100000 },
      lootBonus: 1.05, attackerName: 'Ветреный'
    }, { 'X-Real-IP': '10.30.0.1' });
    check('ветер: +5% не срезается — списано 21% каждого ресурса',
      windAttack.status === 200 && windAttack.json.ok === true &&
        windAttack.json.loss.gold === 210 && windAttack.json.loss.elixir === 105 &&
        windAttack.json.loss.dark === 21,
      { status: windAttack.status, json: windAttack.json });
    const windGot = await getSave(port, W2);
    const windSave = windGot.json.save;
    check('ветер: ресурсы защитника уменьшились на 21%, lossPct 0.21',
      windSave.resources.gold === 790 && windSave.resources.elixir === 395 &&
        windSave.resources.dark === 79 &&
        windSave.defenseLog[0].loss.gold === 210 &&
        windSave.defenseLog[0].lossPct === 0.21,
      { res: windSave.resources, entry: windSave.defenseLog[0] });

    const windToken3 = makeOpponentToken(W3.player, SECRET);
    const windClamp = await request(port, 'POST', '/pvp/result', {
      player: W1.player, token: W1.token,
      opponentToken: windToken3, attackId: hex(16), stars: 2,
      loot: { gold: 100000, elixir: 100000, dark: 100000 },
      lootBonus: 9, attackerName: 'Шторм'
    }, { 'X-Real-IP': '10.30.0.2' });
    check('ветер: lootBonus выше 1.05 ограничен 21%',
      windClamp.status === 200 && windClamp.json.ok === true &&
        windClamp.json.loss.gold === 210 && windClamp.json.loss.elixir === 105 &&
        windClamp.json.loss.dark === 21,
      windClamp.json);
  }

  /* Сервер уже закрыт выше? Нет: блок VK ниже использует отдельный сервер,
     а основной закрывается здесь; поэтому персистентность проверяем до
     закрытия основного сервера в отдельной функции после его stop. */
  /* ---------- PvP: тихий час / истёкший щит / 1★ ---------- */
  {
    const Q1 = { player: 'web:' + hex(16), token: hex(32) };
    const Q2 = { player: 'web:' + hex(16), token: hex(32) };
    check('тихий час: регистрация Q1/Q2',
      (await register(port, Q1.player, Q1.token)).json.ok === true &&
      (await register(port, Q2.player, Q2.token)).json.ok === true);
    check('тихий час: сейвы Q1/Q2',
      (await putSave(port, Q1, makeSave({ th: 2 }), 0)).json.ok === true &&
      (await putSave(port, Q2, makeSave({ th: 2, gold: 1000 }), 0)).json.ok === true);
    const q2Token = makeOpponentToken(Q2.player, SECRET);

    let q2Got = await getSave(port, Q2);
    const q2Quiet = q2Got.json.save;
    q2Quiet.quietUntil = Date.now() + 60000;
    await putSave(port, Q2, q2Quiet, q2Got.json.rev);
    const quietAttack = await request(port, 'POST', '/pvp/result', {
      player: Q1.player, token: Q1.token, opponentToken: q2Token,
      attackId: hex(16), stars: 2, loot: { gold: 10000, elixir: 0, dark: 0 }
    }, { 'X-Real-IP': '10.40.0.1' });
    check('quietUntil: атака 409 shielded, лут не списан',
      quietAttack.status === 409 && quietAttack.json.error === 'shielded' &&
        quietAttack.json.loss.gold === 0,
      quietAttack.json);

    q2Got = await getSave(port, Q2);
    const q2Free = q2Got.json.save;
    q2Free.quietUntil = Date.now() - 1000;
    q2Free.shieldUntil = Date.now() - 1000;
    await putSave(port, Q2, q2Free, q2Got.json.rev);
    const expiredAttack = await request(port, 'POST', '/pvp/result', {
      player: Q1.player, token: Q1.token, opponentToken: q2Token,
      attackId: hex(16), stars: 1, loot: { gold: 5000, elixir: 0, dark: 0 }
    }, { 'X-Real-IP': '10.40.0.2' });
    const halfOffer = expiredAttack.json.trophyOffer;
    check('истёкшие quietUntil/щит не блокируют; 1★ = max(1, floor(offer/2))',
      expiredAttack.status === 200 && expiredAttack.json.ok === true &&
        halfOffer >= 20 && halfOffer <= 35 &&
        expiredAttack.json.trophies === Math.max(1, Math.floor(halfOffer / 2)),
      expiredAttack.json);
  }

  /* ---------- PvP: дневной лимит атак (40) и record.pvp ---------- */
  {
    const LMT = { player: 'web:' + hex(16), token: hex(32) };
    const TGT = { player: 'web:' + hex(16), token: hex(32) };
    await register(port, LMT.player, LMT.token);
    await register(port, TGT.player, TGT.token);
    await putSave(port, LMT, makeSave({ th: 2 }), 0);
    await putSave(port, TGT, makeSave({ th: 2 }), 0);
    const tgtToken = makeOpponentToken(TGT.player, SECRET);
    let allOk = true;
    for (let i = 0; i < MAX_ATTACKS_PER_DAY; i++) {
      /* Уникальный X-Real-IP, чтобы не упереться в 30/мин на маршрут. */
      const ip = '10.41.' + Math.floor(i / 250) + '.' + ((i % 250) + 1);
      const res = await request(port, 'POST', '/pvp/result', {
        player: LMT.player, token: LMT.token, opponentToken: tgtToken,
        attackId: 'lim-' + i + '-' + hex(8), stars: 2, loot: { gold: 1, elixir: 0, dark: 0 }
      }, { 'X-Real-IP': ip });
      if (res.status !== 200 || !res.json || res.json.ok !== true) {
        allOk = false;
        break;
      }
    }
    check('дневной лимит: первые ' + MAX_ATTACKS_PER_DAY + ' атак проходят', allOk);
    const over = await request(port, 'POST', '/pvp/result', {
      player: LMT.player, token: LMT.token, opponentToken: tgtToken,
      attackId: 'lim-over-' + hex(8), stars: 2, loot: { gold: 1, elixir: 0, dark: 0 }
    }, { 'X-Real-IP': '10.41.9.9' });
    check('дневной лимит: 41-я атака -> 429 attack_limit с day',
      over.status === 429 && over.json.ok === false &&
        over.json.error === 'attack_limit' && over.json.day === serverDayKey(Date.now()),
      over.json);
    const rec = server.cloud._read(LMT.player);
    check('дневной лимит сохранён в record.pvp (day/dayCount)',
      !!rec && rec.pvp && rec.pvp.day === serverDayKey(Date.now()) &&
        rec.pvp.dayCount === MAX_ATTACKS_PER_DAY,
      rec && rec.pvp);
  }

  await close(server);
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }

  await revengePersistenceChecks();

  /* ---------- VK-авторизация и пустой сервер ---------- */
  const emptyDir = tmpDir();
  const emptyServer = createPaymentsServer({
    PORT: '0', HOST: '127.0.0.1', DATA_DIR: emptyDir,
    ALLOWED_ORIGINS: '*', VK_APP_ID: APP_ID, VK_APP_SECRET: SECRET
  });
  await listen(emptyServer);
  const emptyPort = emptyServer.address().port;

  const VK = { player: 'web:' + hex(16), token: hex(32) };
  await register(emptyPort, VK.player, VK.token);
  const noPlayers = await request(emptyPort, 'GET',
    '/pvp/opponent?player=' + encodeURIComponent(VK.player) + '&token=' + VK.token);
  check('нет игроков → opponent:null',
    noPlayers.status === 200 && noPlayers.json.ok === true && noPlayers.json.opponent === null,
    noPlayers.json);

  /* VK: подписанный запрос без player/token. */
  const { launchSignature } = require('../server/cloud.js');
  const vkParams = { vk_app_id: APP_ID, vk_user_id: '777', vk_platform: 'web' };
  const vkQuery = new URLSearchParams(vkParams);
  vkQuery.set('sign', launchSignature(vkParams, SECRET));
  const vkOpponent = await request(emptyPort, 'GET', '/pvp/opponent?' + vkQuery.toString());
  check('VK: подпись принята', vkOpponent.status === 200 &&
    vkOpponent.json.ok === true, vkOpponent.json);

  const vkBad = await request(emptyPort, 'GET',
    '/pvp/opponent?vk_app_id=' + APP_ID + '&vk_user_id=777&sign=bad');
  check('VK: плохая подпись → 403', vkBad.status === 403, vkBad.json);

  await close(emptyServer);
  try { fs.rmSync(emptyDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }

  /* ---------- матчмейкинг новичков и низких кубков ---------- */
  const matchDir = tmpDir();
  const matchServer = createPaymentsServer({
    PORT: '0', HOST: '127.0.0.1', DATA_DIR: matchDir,
    ALLOWED_ORIGINS: '*', VK_APP_ID: APP_ID, VK_APP_SECRET: SECRET
  });
  await listen(matchServer);
  const matchPort = matchServer.address().port;
  const L1 = { player: 'web:' + hex(16), token: hex(32) };
  const P1 = { player: 'web:' + hex(16), token: hex(32) };
  const L2 = { player: 'web:' + hex(16), token: hex(32) };
  const T2 = { player: 'web:' + hex(16), token: hex(32) };
  const H5 = { player: 'web:' + hex(16), token: hex(32) };
  for (const creds of [L1, P1, L2, T2, H5]) {
    check('матч: регистрация', (await register(matchPort, creds.player, creds.token)).json.ok === true);
  }
  check('матч: L1 TH1', (await putSave(matchPort, L1, makeSave({ th: 1, trophies: 0 }), 0)).json.ok === true);
  check('матч: P1 TH1', (await putSave(matchPort, P1, makeSave({ th: 1, trophies: 0 }), 0)).json.ok === true);
  check('матч: L2 TH2 низкие кубки', (await putSave(matchPort, L2, makeSave({ th: 2, trophies: 10 }), 0)).json.ok === true);
  check('матч: T2 TH2', (await putSave(matchPort, T2, makeSave({ th: 2, trophies: 10 }), 0)).json.ok === true);
  check('матч: H5 TH5', (await putSave(matchPort, H5, makeSave({ th: 5, trophies: 10 }), 0)).json.ok === true);

  const lowL1 = await opponent(matchPort, L1, { 'X-Real-IP': '10.20.0.1' });
  check('матч: TH1 видит только TH1, не выше своей Цитадели',
    lowL1.status === 200 && lowL1.json.opponent &&
      opponentKey(lowL1.json.opponent) === P1.player,
    { picked: lowL1.json && lowL1.json.opponent && opponentKey(lowL1.json.opponent) });

  await addShield(matchPort, P1, 1);
  const lowL1b = await opponent(matchPort, L1, { 'X-Real-IP': '10.20.0.2' });
  check('матч: TH1 без ровесников не получает TH5 (null)',
    lowL1b.status === 200 && lowL1b.json.ok === true && lowL1b.json.opponent === null,
    lowL1b.json);

  /* L2 (TH2, 10 кубков): T2 — своя Цитадель, H5 — выше и не должен попасться. */
  const lowL2 = await opponent(matchPort, L2, { 'X-Real-IP': '10.20.0.3' });
  check('матч: низкие кубки TH2 — только своя Цитадель/ниже, не TH5',
    lowL2.status === 200 && lowL2.json.opponent &&
      opponentKey(lowL2.json.opponent) === T2.player,
    { picked: lowL2.json && lowL2.json.opponent && opponentKey(lowL2.json.opponent) });
  await addShield(matchPort, T2, 1);
  const lowL2b = await opponent(matchPort, L2, { 'X-Real-IP': '10.20.0.4' });
  check('матч: низкие кубки TH2 без своей Цитадели не падают в TH5',
    lowL2b.status === 200 && lowL2b.json.ok === true && lowL2b.json.opponent === null,
    lowL2b.json);

  await close(matchServer);
  try { fs.rmSync(matchDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }

  await clientChecks();

  console.log('итого: ' + ok + ' ok, ' + fail + ' fail');
  if (fail > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
