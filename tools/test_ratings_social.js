#!/usr/bin/env node
/* SkyNew — тесты рейтинга и «Снежков»:
 *   node tools/test_ratings_social.js
 *
 * Покрывает:
 *  - недельный счётчик кубков (МСК ISO-неделя, границы, старые записи = 0,
 *    отсутствие полного скана, инвалидация кэша);
 *  - фильтр по Цитадели, scope=all|week, limit/пагинацию, публичные поля;
 *  - POST /leaderboard/me (web token / VK sign, без query, без утечек);
 *  - недельную косметическую награду rating:week:<weekKey> (claim/повтор,
 *    топ-3/топ-10, окно недели, allowlist, ноль алмазов/силы);
 *  - «Снежки»: только недавнему сопернику, 3/день, 1 сопернику/день,
 *    10 входящих/день, TTL, без текста/ссылок, без утечек id/токенов,
 *    +1 алмаз/день через серверный ledger, kill switch события,
 *    идемпотентность, rate limit;
 *  - аналитику и UI-разметку рейтинга/снежков без браузера.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const cloudModule = require('../server/cloud.js');
const {
  CloudStore, parseThFilter, parseLeaderboardScope, normalizeSnowballState,
  cleanSnowballName, SNOWBALL_LIMITS, SNOWBALL_KINDS, sha256, launchSignature
} = cloudModule;
const { createPaymentsServer } = require('../server/payments.js');
const economy = require('../server/economy.js');
const events = require('../server/events.js');
const time = require('../server/time.js');
const pvp = require('../server/pvp.js');
const snowball = require('../server/snowball.js');
const analytics = require('../server/analytics.js');
const serverCosmetics = require('../server/cosmetics.js');

const APP_ID = '51234567';
const SECRET = 'ratings-social-test-secret';

let ok = 0;
let fail = 0;
function check(name, cond, info) {
  if (cond) { ok += 1; return true; }
  fail += 1;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
  return false;
}
function hex(n) { return crypto.randomBytes(n).toString('hex'); }
function clone(v) { return JSON.parse(JSON.stringify(v)); }
function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-rs-')); }
function close(server) { return new Promise((resolve) => { try { server.close(() => resolve()); } catch (e) { resolve(); } }); }
function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}
function request(port, method, pathname, body, headers) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null
      : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
    const req = http.request({
      host: '127.0.0.1', port, method, path: pathname,
      headers: Object.assign(data ? {
        'Content-Type': 'application/json', 'Content-Length': data.length
      } : {}, headers || {})
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = raw ? JSON.parse(raw) : null; } catch (e) { json = null; }
        resolve({ status: res.statusCode, json, raw, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function makeSave(opts) {
  const o = opts || {};
  return {
    v: 1,
    name: o.name || ('Игрок' + Math.floor(Math.random() * 1e9)),
    nameSet: true,
    nextUid: 2,
    buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: o.th || 2, upTo: null, upEnd: null }],
    resources: { gold: 1000, elixir: 500, dark: 100, gems: o.gems == null ? 10 : o.gems },
    trophies: o.trophies == null ? 0 : o.trophies,
    xp: o.xp == null ? 0 : o.xp,
    shieldUntil: o.shieldUntil || 0,
    quietUntil: o.quietUntil || 0,
    defenseLog: Array.isArray(o.defenseLog) ? o.defenseLog : [],
    attackLog: Array.isArray(o.attackLog) ? o.attackLog : [],
    rewardLedger: o.rewardLedger || {}
  };
}
function makeDefenseProof(opponentKey, now, id) {
  return {
    id: id || 1,
    at: now - 1000,
    stars: 0,
    repelled: true,
    loss: { gold: 0, elixir: 0, dark: 0 },
    lossPct: 0,
    seen: true,
    real: true,
    attacker: 'Соперник',
    attackerToken: pvp.makeOpponentToken(opponentKey, SECRET),
    attackId: 'atk-' + hex(6)
  };
}
async function registerPlayer(port, player, token) {
  return request(port, 'POST', '/save/register', { player, token });
}
function webPlayer(name, opts) {
  return { player: 'web:' + hex(16), token: hex(32), name, opts: opts || {} };
}

const origServerNow = time.serverNow;
let fakeNow = Date.parse('2026-12-20T12:00:00+03:00');

function setClock(ms) {
  fakeNow = ms;
  time.serverNow = function () { return fakeNow; };
  events._setNow(fakeNow);
  snowball._setNow(fakeNow);
}

/* ================================================================== */
/* 1. Чистые помощники: неделя МСК, фильтры, снежки, TTL              */
/* ================================================================== */

function helperTests() {
  /* Границы недели по Москве (ISO, понедельник — первый день). */
  const sunEnd = Date.parse('2026-12-20T23:59:59.999+03:00');
  const monStart = Date.parse('2026-12-21T00:00:00.000+03:00');
  check('неделя МСК: воскресенье 23:59:59.999 = 2026-W51',
    time.serverWeekKey(sunEnd) === '2026-W51', time.serverWeekKey(sunEnd));
  check('неделя МСК: понедельник 00:00 = 2026-W52',
    time.serverWeekKey(monStart) === '2026-W52', time.serverWeekKey(monStart));
  const utcSun = Date.parse('2026-12-20T21:30:00.000Z'); // 00:30 МСК понедельника
  check('неделя МСК: 00:30 МСК понедельника уже новая неделя (не UTC)',
    time.serverWeekKey(utcSun) === '2026-W52', time.serverWeekKey(utcSun));

  check('parseThFilter: пусто/all/0 = без фильтра',
    parseThFilter('').active === false && parseThFilter('all').active === false &&
    parseThFilter('0').active === false);
  check('parseThFilter: 5 и диапазоны 1-3 / 1..3',
    parseThFilter('5').ok && parseThFilter('5').min === 5 && parseThFilter('5').max === 5 &&
    parseThFilter('1-3').label === '1-3' && parseThFilter('1..3').min === 1 &&
    parseThFilter('1..3').max === 3);
  check('parseThFilter: мусор отклоняется',
    !parseThFilter('abc').ok && !parseThFilter('3-1').ok &&
    !parseThFilter('0-5').ok && !parseThFilter('101').ok);
  check('scope: all/week + мусор', parseLeaderboardScope('') === 'all' &&
    parseLeaderboardScope('week') === 'week' && parseLeaderboardScope('month') === null);

  /* Недельный счётчик: чистое изменение, сброс на границе недели. */
  const rec = {};
  cloudModule.applyTrophyUpdate(rec, 100, 130, sunEnd);
  check('applyTrophyUpdate: первая неделя +30', rec.ratingWeek.week === '2026-W51' &&
    rec.ratingWeek.gained === 30 && rec.ratingWeek.base === 100, rec.ratingWeek);
  cloudModule.applyTrophyUpdate(rec, 130, 120, sunEnd);
  check('applyTrophyUpdate: чистое изменение (минус) сохраняется', rec.ratingWeek.gained === 20, rec.ratingWeek);
  cloudModule.applyTrophyUpdate(rec, 120, 145, monStart);
  check('applyTrophyUpdate: смена недели сбрасывает счётчик, кубки не трогает',
    rec.ratingWeek.week === '2026-W52' && rec.ratingWeek.gained === 25 &&
    rec.ratingWeek.base === 120, rec.ratingWeek);

  /* Снежки: TTL, лимиты, компактность, безопасное имя. */
  const now = Date.parse('2026-12-21T12:00:00+03:00');
  check('cleanSnowballName: управляющие символы/длина/пустое имя',
    cleanSnowballName('  \u0000  Ва\u0007ся  ') === 'Ва ся' &&
    cleanSnowballName('x'.repeat(100)).length === 32 &&
    cleanSnowballName('') === 'Игрок', cleanSnowballName('  \u0000  Ва\u0007ся  '));
  const rawInbox = [];
  for (let i = 1; i <= 11; i++) {
    rawInbox.push({ i: 's' + i, f: 'Друг' + i, k: 'snow', t: now - 1000 - i, o: false });
  }
  rawInbox.push({ i: 's90', f: 'Старый', k: 'star', t: now - 100 * 3600 * 1000, o: false });
  rawInbox.push({ i: 's91', f: 'ОткрытыйСтарый', k: 'snow', t: now - 30 * 3600 * 1000, o: true });
  rawInbox.push({ i: 'bad-id', f: 'Плохой', k: 'snow', t: now, o: false });
  rawInbox.push({ i: 's92', f: 'ЗлойТекст<script>', k: 'hack', t: now, o: false });
  const sb = normalizeSnowballState({
    sentDay: time.serverDayKey(now), sent: 99, to: ['0123456789abcdef', 'bad'],
    openedDay: '2026-12-20', seq: 3, inbox: rawInbox
  }, now);
  check('normalizeSnowballState: 10/день, TTL 48ч, открытые старше 24ч удалены',
    sb.inbox.filter(function (x) { return time.serverDayKey(x.t) === time.serverDayKey(now); })
      .length <= SNOWBALL_LIMITS.inboxPerDay &&
    !sb.inbox.some(function (x) { return x.i === 's90' || x.i === 's91' || x.i === 'bad-id'; }) &&
    sb.inbox.length <= SNOWBALL_LIMITS.inboxTotal, sb.view);
  check('normalizeSnowballState: лимит отправок и вид по умолчанию',
    sb.sent <= SNOWBALL_LIMITS.sendPerDay && sb.to.length === 1 &&
    sb.inbox.every(function (x) {
      return SNOWBALL_KINDS.indexOf(x.k) >= 0 &&
        Object.keys(x).sort().join(',') === 'f,i,k,o,t';
    }), sb);
}

/* ================================================================== */
/* 2. CloudStore: индекс, кэш, фильтры, «моё место», границы недели    */
/* ================================================================== */

function cloudTests() {
  const dir = tmpDir();
  let now = Date.parse('2026-12-20T12:00:00+03:00'); // воскресенье W51
  const cloud = new CloudStore({ dir, reconcileMs: 0, leaderboardTtlMs: 60000, now: () => now });
  const P = {
    a: { player: 'web:' + hex(16), token: hex(32), name: 'Альфа', th: 5, trophies: 100, xp: 100 },
    b: { player: 'web:' + hex(16), token: hex(32), name: 'Бета', th: 3, trophies: 200, xp: 50 },
    c: { player: 'web:' + hex(16), token: hex(32), name: 'Гамма', th: 5, trophies: 250, xp: 10 },
    d: { player: 'web:' + hex(16), token: hex(32), name: 'Дельта', th: 2, trophies: 50, xp: 500 }
  };
  for (const k of ['a', 'b', 'c', 'd']) {
    const p = P[k];
    cloud.register(p.player, p.token);
    cloud.put(p.player, 0, makeSave(p));
  }
  const all0 = cloud.getLeaderboard('public', 50);
  check('рейтинг all: сортировка по кубкам, старые записи weekGain 0',
    all0.players.map(p => p.name).join(',') === 'Гамма,Бета,Альфа,Дельта' &&
    all0.scope === 'all' && !!all0.weekKey &&
    all0.players.every(p => !('player' in p) && !('token' in p) && !('level' in p) &&
      !('weekGain' in p)), all0.players);

  /* A: 100 -> 160 за ту же неделю. */
  cloud.put(P.a.player, 1, makeSave(Object.assign({}, P.a, { trophies: 160 })));
  /* B: 200 -> 140 -> 230: чистое +30, а не +90. */
  cloud.put(P.b.player, 1, makeSave(Object.assign({}, P.b, { trophies: 140 })));
  const recBmid = cloud.peekMeta(P.b.player);
  check('B после минуса: недельный счётчик отрицательный, в рейтинге 0',
    recBmid.ratingWeek.gained === -60 &&
    cloud.getLeaderboard('public', 50, { scope: 'week' })
      .players.find(p => p.name === 'Бета').weekGain === 0, recBmid.ratingWeek);
  cloud.put(P.b.player, 2, makeSave(Object.assign({}, P.b, { trophies: 230 })));

  const week1 = cloud.getLeaderboard('public', 50, { scope: 'week' });
  check('недельный рейтинг: A +60, B +30, остальные 0',
    week1.players[0].name === 'Альфа' && week1.players[0].weekGain === 60 &&
    week1.players[1].name === 'Бета' && week1.players[1].weekGain === 30 &&
    week1.players[2].weekGain === 0 && week1.scope === 'week', week1.players);

  /* Старая запись без ratingWeek не ломает рейтинг. */
  const oldP = 'web:' + hex(16);
  const oldFile = path.join(dir, sha256(oldP) + '.json');
  fs.writeFileSync(oldFile, JSON.stringify({
    version: 1, player: oldP, rev: 1, updated_at: new Date(now).toISOString(),
    delivered: {}, revoked: {},
    save: makeSave({ name: 'Старый', th: 4, trophies: 500, xp: 5 })
  }));
  cloud.refreshIndex();
  const allOld = cloud.getLeaderboard('public', 50);
  const weekOld = cloud.getLeaderboard('public', 50, { scope: 'week' });
  check('старая запись без счётчика: all видит, week = 0',
    allOld.players[0].name === 'Старый' && allOld.players[0].trophies === 500 &&
    weekOld.players.find(p => p.name === 'Старый').weekGain === 0, weekOld.players);

  /* Фильтр по Цитадели: ранг внутри фильтра, без полного скана. */
  const th5 = cloud.getLeaderboard('public', 50, { th: '5' });
  check('фильтр th=5: только Цитадель 5, ранги с 1',
    th5.players.length === 2 && th5.players[0].name === 'Гамма' &&
    th5.players[0].rank === 1 && th5.players[1].name === 'Альфа' &&
    th5.players[1].rank === 2 && th5.players.every(p => p.th === 5) &&
    th5.th === '5', th5.players);
  const thRange = cloud.getLeaderboard('public', 50, { th: '2..3' });
  check('фильтр th=2..3: Дельта и Бета, отсев остальных',
    thRange.players.length === 2 &&
    thRange.players.every(p => p.th >= 2 && p.th <= 3) &&
    thRange.th === '2-3', thRange.players);
  const ecoTh = cloud.getLeaderboard('economy', 50, { scope: 'week', th: '5' });
  check('economy + week + th: level есть, weekGain есть, порядок по приросту',
    ecoTh.players[0].name === 'Альфа' && ecoTh.players[0].weekGain === 60 &&
    typeof ecoTh.players[0].level === 'number' && ecoTh.players[0].rank === 1,
    ecoTh.players);

  const lim = cloud.getLeaderboard('public', 2, { scope: 'week' });
  check('limit=2: ровно 2 строки, ранги 1..2',
    lim.players.length === 2 && lim.players[1].rank === 2, lim.players);

  /* «Моё место» по кэшу, без внутренних ключей. */
  const meA = cloud.getPlayerRank(P.a.player, { scope: 'week' });
  check('getPlayerRank: ранг 1, total 5, без _player/player',
    meA.ok && meA.rank === 1 && meA.totalPlayers === 5 &&
    meA.entry.name === 'Альфа' && meA.entry.weekGain === 60 &&
    meA.entry.rank === 1 && meA.neighbors.length === 1 &&
    !('player' in meA.entry) && !('_player' in meA.entry) &&
    JSON.stringify(meA).indexOf('web:') < 0, meA);
  const meFilteredOut = cloud.getPlayerRank(P.a.player, { scope: 'all', th: '2' });
  check('getPlayerRank: вне фильтра rank=null, total по фильтру',
    meFilteredOut.ok && meFilteredOut.rank === null && meFilteredOut.entry === null &&
    meFilteredOut.totalPlayers === 1, meFilteredOut);
  const meAbsent = cloud.getPlayerRank('web:' + hex(16), { scope: 'all' });
  check('getPlayerRank: неизвестный игрок → rank null', meAbsent.rank === null && meAbsent.entry === null);

  /* Горячие запросы не вызывают полный скан saves(). */
  const origSaves = cloud.saves.bind(cloud);
  let savesCalls = 0;
  cloud.saves = function () { savesCalls += 1; return origSaves(); };
  const before = cloud.getLeaderboard('public', 50, { scope: 'week', th: '5' });
  cloud.getPlayerRank(P.a.player, { scope: 'week' });
  cloud.getPlayerRank(P.d.player, { scope: 'all', th: '5' });
  check('кэш/фильтры/ранги не вызывают saves()', savesCalls === 0, { savesCalls });
  const cachedAt = before.updatedAt;
  const again = cloud.getLeaderboard('public', 50, { scope: 'week', th: '5' });
  check('TTL: тот же updatedAt в пределах окна', again.updatedAt === cachedAt);

  /* Инвалидация при записи: изменения видны сразу. */
  cloud.put(P.c.player, 1, makeSave(Object.assign({}, P.c, { trophies: 300 })));
  const afterPut = cloud.getLeaderboard('public', 50, { scope: 'week' });
  const rowGamma = afterPut.players.find(p => p.name === 'Гамма');
  check('после PUT недельный рейтинг сразу свежий',
    afterPut.players[0].name === 'Альфа' && rowGamma && rowGamma.weekGain === 50 &&
    rowGamma.trophies === 300, afterPut.players.slice(0, 3));
  check('инвалидация не включила saves()', savesCalls === 0);

  /* update() тоже обновляет недельный счётчик (серверное подтверждение). */
  const monday = Date.parse('2026-12-21T00:00:01+03:00');
  now = monday;
  const weekReset = cloud.getLeaderboard('public', 50, { scope: 'week' });
  check('новая неделя: все недельные приросты сброшены в 0 без записи',
    weekReset.players.every(p => p.weekGain === 0) &&
    weekReset.players[0].name === 'Старый' && weekReset.weekKey === '2026-W52',
    weekReset.players.slice(0, 3));
  const allAfterReset = cloud.getLeaderboard('public', 50);
  check('общие кубки/лиги после смены недели не сброшены',
    allAfterReset.players.find(p => p.name === 'Гамма').trophies === 300 &&
    allAfterReset.players.find(p => p.name === 'Гамма').league === 'Лига Бриза');
  cloud.put(P.a.player, 2, makeSave(Object.assign({}, P.a, { trophies: 175 })));
  const recA = cloud.peekMeta(P.a.player);
  check('первая запись новой недели: прирост только +15, кубки 175',
    recA.ratingWeek.week === '2026-W52' && recA.ratingWeek.gained === 15 &&
    cloud._read(P.a.player).save.trophies === 175, recA.ratingWeek);
  const updB = cloud.update(P.b.player, function (save) {
    save.trophies = 250;
    return { ok: true };
  });
  check('update() серверно подтверждает +20 к недельному счётчику',
    updB.ok && cloud.peekMeta(P.b.player).ratingWeek.gained === 20 &&
    cloud.getLeaderboard('public', 50, { scope: 'week' }).players[0].name === 'Бета' &&
    cloud.getLeaderboard('public', 50, { scope: 'week' }).players[0].weekGain === 20,
    cloud.peekMeta(P.b.player).ratingWeek);

  /* mutateMeta не меняет rev сейва (снежки/инбокс). */
  const revBefore = cloud._read(P.c.player).rev;
  const metaRes = cloud.mutateMeta(P.c.player, function (record) {
    record.snowball = normalizeSnowballState(record.snowball, now);
    record.snowball.openedDay = '2026-12-21';
    return { ok: true };
  });
  check('mutateMeta: пишет метаданные, rev сейва не растёт',
    metaRes.ok && cloud._read(P.c.player).rev === revBefore &&
    cloud.peekMeta(P.c.player).snowball.openedDay === '2026-12-21');

  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

/* ================================================================== */
/* 3. HTTP: /leaderboard, /economy/leaderboard, /leaderboard/me, claim */
/* ================================================================== */

async function httpRatingsTests() {
  const dir = tmpDir();
  setClock(Date.parse('2026-12-20T12:00:00+03:00')); // воскресенье W51
  const server = createPaymentsServer({
    PORT: '0', HOST: '127.0.0.1', DATA_DIR: dir,
    ALLOWED_ORIGINS: '*', VK_APP_ID: APP_ID, VK_APP_SECRET: SECRET
  });
  server.cloud._now = function () { return fakeNow; };
  const port = await listen(server);
  try {
    const creds = [];
    const names = [];
    const gains = [120, 110, 100, 90, 80, 70, 60, 50, 40, 30, 20, 10];
    for (let i = 0; i < 12; i++) {
      const name = 'Игрок' + String(7000000000 + i);
      const p = webPlayer(name);
      creds.push(p);
      names.push(name);
      await registerPlayer(port, p.player, p.token);
      const th = (i % 5) + 1;
      const base = makeSave({ name, th, trophies: 100, xp: 50 + i * 10 });
      check('cloud.put base ' + i, server.cloud.put(p.player, 0, base).ok);
      const grown = makeSave({ name, th, trophies: 100 + gains[i], xp: 50 + i * 10 });
      check('cloud.put gain ' + i, server.cloud.put(p.player, 1, grown).ok);
    }
    const weekKey = time.serverWeekKey(fakeNow);
    check('тестовая неделя W51', weekKey === '2026-W51', weekKey);

    const lbWeek = await request(port, 'GET', '/leaderboard?scope=week&limit=5');
    check('GET /leaderboard?scope=week: топ-5 и weekGain, без секретов',
      lbWeek.status === 200 && lbWeek.json.ok && lbWeek.json.scope === 'week' &&
      lbWeek.json.weekKey === '2026-W51' && lbWeek.json.players.length === 5 &&
      lbWeek.json.players[0].name === names[0] && lbWeek.json.players[0].weekGain === 120 &&
      lbWeek.json.players[0].rank === 1 &&
      lbWeek.raw.indexOf('web:') < 0 && lbWeek.raw.indexOf('"player"') < 0 &&
      lbWeek.raw.indexOf('"token"') < 0 && lbWeek.raw.indexOf(creds[0].token) < 0,
      lbWeek.json.players && lbWeek.json.players[0]);

    const lbTh = await request(port, 'GET', '/leaderboard?th=2&limit=50');
    check('GET /leaderboard?th=2: только Цитадель 2, ранги с 1',
      lbTh.status === 200 && lbTh.json.players.length > 0 &&
      lbTh.json.players.every(p => p.th === 2) &&
      lbTh.json.players[0].rank === 1 && lbTh.json.th === '2', lbTh.json.players);

    const lbRange = await request(port, 'GET', '/leaderboard?scope=week&th=1-2&limit=50');
    check('GET /leaderboard?scope=week&th=1-2: фильтр+неделя',
      lbRange.status === 200 && lbRange.json.scope === 'week' &&
      lbRange.json.th === '1-2' &&
      lbRange.json.players.every(p => p.th >= 1 && p.th <= 2) &&
      lbRange.json.players.every((p, idx) => p.rank === idx + 1), lbRange.json.players);

    const ecoWeek = await request(port, 'GET', '/economy/leaderboard?scope=week&th=5&limit=3');
    check('GET /economy/leaderboard: scope/th/weekGain/level/top',
      ecoWeek.status === 200 && ecoWeek.json.ok && ecoWeek.json.scope === 'week' &&
      ecoWeek.json.th === '5' && ecoWeek.json.players.length === 2 &&
      ecoWeek.json.top.length === 2 && ecoWeek.json.players[0].name === names[4] &&
      typeof ecoWeek.json.players[0].level === 'number' &&
      ecoWeek.json.players[0].weekGain === 80 &&
      ecoWeek.raw.indexOf('web:') < 0, ecoWeek.json.players && ecoWeek.json.players[0]);

    check('GET /leaderboard: плохой scope → 400 bad_scope',
      (await request(port, 'GET', '/leaderboard?scope=month')).status === 400);
    check('GET /leaderboard: плохой th → 400 bad_th',
      (await request(port, 'GET', '/leaderboard?th=abc')).status === 400 &&
      (await request(port, 'GET', '/economy/leaderboard?th=9-2')).status === 400);

    /* «Моё место»: web token в теле POST, без query. */
    const meAll = await request(port, 'POST', '/leaderboard/me', {
      player: creds[0].player, token: creds[0].token
    });
    const meAllList = await request(port, 'GET', '/leaderboard?limit=50');
    const expectedAllRank = meAllList.json.players.find(p => p.name === names[0]).rank;
    check('POST /leaderboard/me (all): ранг/процент/я/соседи, без утечек',
      meAll.status === 200 && meAll.json.ok && meAll.json.scope === 'all' &&
      meAll.json.rank === expectedAllRank && meAll.json.totalPlayers === 12 &&
      meAll.json.me && meAll.json.me.name === names[0] &&
      meAll.json.me.rank === expectedAllRank &&
      meAll.json.neighbors.length >= 1 &&
      meAll.json.topPercent > 0 &&
      meAll.json.weeklyReward && meAll.json.weeklyReward.eligible === true &&
      meAll.json.weeklyReward.tier === 'top3' &&
      meAll.json.weeklyReward.cosmetic &&
      meAll.json.weeklyReward.cosmetic.id === 'title_rating_week_storm' &&
      meAll.json.weeklyReward.cosmetic.title === 'Герой недели' &&
      meAll.raw.indexOf('web:') < 0 && meAll.raw.indexOf(creds[0].token) < 0 &&
      meAll.raw.indexOf('"player"') < 0 && meAll.raw.indexOf('"token"') < 0,
      meAll.json);

    const meWeek = await request(port, 'POST', '/leaderboard/me', {
      player: creds[0].player, token: creds[0].token, scope: 'week'
    });
    check('POST /leaderboard/me (week): #1 из 12, топ 8.3%, топ-3 титул',
      meWeek.status === 200 && meWeek.json.scope === 'week' &&
      meWeek.json.rank === 1 && meWeek.json.totalPlayers === 12 &&
      meWeek.json.topPercent === 8.3 &&
      meWeek.json.me.weekGain === 120 &&
      meWeek.json.weeklyReward.tier === 'top3', meWeek.json);

    const meBadge = await request(port, 'POST', '/leaderboard/me', {
      player: creds[3].player, token: creds[3].token, scope: 'week'
    });
    check('POST /leaderboard/me: #4 получает метку «Знамя недели»',
      meBadge.status === 200 && meBadge.json.rank === 4 &&
      meBadge.json.weeklyReward.tier === 'top10' &&
      meBadge.json.weeklyReward.cosmetic.id === 'badge_rating_week_wind' &&
      meBadge.json.weeklyReward.cosmetic.title === 'Знамя недели',
      meBadge.json.weeklyReward);

    const meOut = await request(port, 'POST', '/leaderboard/me', {
      player: creds[10].player, token: creds[10].token, scope: 'week'
    });
    check('POST /leaderboard/me: #11 без награды недели',
      meOut.status === 200 && meOut.json.rank === 11 &&
      meOut.json.weeklyReward.eligible === false &&
      meOut.json.weeklyReward.cosmetic === null, meOut.json.weeklyReward);

    const meFiltered = await request(port, 'POST', '/leaderboard/me', {
      player: creds[0].player, token: creds[0].token, scope: 'all', th: '2'
    });
    // creds[0] имеет Цитадель 1 → вне фильтра th=2, но недельная награда всё ещё по общему топу
    check('POST /leaderboard/me: вне фильтра rank=null, награда считается глобально',
      meFiltered.status === 200 && meFiltered.json.rank === null &&
      meFiltered.json.me === null && meFiltered.json.totalPlayers > 0 &&
      meFiltered.json.weeklyReward.eligible === true, meFiltered.json);

    check('POST /leaderboard/me: плохая авторизация → 403',
      (await request(port, 'POST', '/leaderboard/me', {
        player: creds[0].player, token: 'f'.repeat(64)
      })).status === 403 &&
      (await request(port, 'POST', '/leaderboard/me', {})).status === 403);
    check('GET /leaderboard/me → 405 (токен не в query)',
      (await request(port, 'GET', '/leaderboard/me?player=' + encodeURIComponent(creds[0].player))).status === 405);
    check('POST /leaderboard/me: плохой scope/th → 400',
      (await request(port, 'POST', '/leaderboard/me', {
        player: creds[0].player, token: creds[0].token, scope: 'bad'
      })).status === 400 &&
      (await request(port, 'POST', '/leaderboard/me', {
        player: creds[0].player, token: creds[0].token, th: 'xx'
      })).status === 400);

    /* VK-авторизация через подпись launch-параметров в теле. */
    const vkId = '777123';
    const vkPlayerKey = 'vk:' + vkId;
    const vkSave = makeSave({ name: 'ВКИгрок', th: 3, trophies: 180, xp: 20 });
    server.cloud.put(vkPlayerKey, 0, vkSave);
    server.cloud.put(vkPlayerKey, 1, makeSave({ name: 'ВКИгрок', th: 3, trophies: 200, xp: 20 }));
    const vkParams = { vk_user_id: vkId, vk_app_id: APP_ID, vk_ts: '1700000000' };
    vkParams.sign = launchSignature(vkParams, SECRET);
    const meVk = await request(port, 'POST', '/leaderboard/me', { vk: vkParams, scope: 'week' });
    check('POST /leaderboard/me VK sign: 200 и безопасный ответ',
      meVk.status === 200 && meVk.json.ok && meVk.json.me &&
      meVk.json.me.name === 'ВКИгрок' && meVk.json.rank >= 1 &&
      meVk.raw.indexOf('vk:') < 0 && meVk.raw.indexOf(vkId) < 0, meVk.json);

    /* ---------- Недельная награда: rating:week:<weekKey> ---------- */
    const gems0 = server.cloud._read(creds[0].player).save.resources.gems;
    const xp0 = server.cloud._read(creds[0].player).save.xp;
    const claimKey = 'rating:week:2026-W51';
    const cl1 = await request(port, 'POST', '/economy/claim', {
      player: creds[0].player, token: creds[0].token, key: claimKey
    });
    const saveAfterClaim = cl1.json && cl1.json.save;
    check('claim награды недели: топ-3 титул, 0 алмазов/опыта',
      cl1.status === 200 && cl1.json.ok && cl1.json.already === false &&
      cl1.json.reward.gems === 0 && cl1.json.reward.xp === 0 &&
      saveAfterClaim && saveAfterClaim.resources.gems === gems0 &&
      saveAfterClaim.xp === xp0 &&
      saveAfterClaim.rewardLedger[claimKey] &&
      saveAfterClaim.rewardLedger[claimKey].meta.cosmetic === 'title_rating_week_storm' &&
      saveAfterClaim.rewardLedger[claimKey].meta.rank === 1,
      cl1.json && { reward: cl1.json.reward, meta: saveAfterClaim && saveAfterClaim.rewardLedger[claimKey] });
    const rec0 = server.cloud._read(creds[0].player);
    check('серверный ledger хранит rating:week ключ', !!(rec0.economy &&
      rec0.economy.ledger && rec0.economy.ledger[claimKey]));
    const clDup = await request(port, 'POST', '/economy/claim', {
      player: creds[0].player, token: creds[0].token, key: claimKey
    });
    check('повторный claim награды недели → already, без изменений, с save/meta',
      clDup.status === 200 && clDup.json.ok && clDup.json.already === true &&
      server.cloud._read(creds[0].player).save.resources.gems === gems0 &&
      clDup.json.save && clDup.json.save.rewardLedger &&
      clDup.json.save.rewardLedger[claimKey] &&
      clDup.json.save.rewardLedger[claimKey].meta.cosmetic === 'title_rating_week_storm' &&
      clDup.json.meta && clDup.json.meta.cosmetic === 'title_rating_week_storm' &&
      clDup.json.cosmetic && clDup.json.cosmetic.kind === 'title' &&
      clDup.json.cosmetic.id === 'title_rating_week_storm' &&
      clDup.json.cosmetic.title === 'Герой недели',
      clDup.json && { meta: clDup.json.meta, cosmetic: clDup.json.cosmetic });
    const meAfterClaim = await request(port, 'POST', '/leaderboard/me', {
      player: creds[0].player, token: creds[0].token, scope: 'week'
    });
    check('/leaderboard/me показывает claimed=true',
      meAfterClaim.json.weeklyReward.claimed === true);
    check('косметика недели в allowlist (сервер)',
      serverCosmetics.isAllowed('title_rating_week_storm', 'title') &&
      serverCosmetics.isAllowed('badge_rating_week_wind', 'badge'));

    const clBadge = await request(port, 'POST', '/economy/claim', {
      player: creds[3].player, token: creds[3].token, key: claimKey
    });
    check('топ-4..10 получает метку badge_rating_week_wind «Знамя недели»',
      clBadge.status === 200 && clBadge.json.ok &&
      clBadge.json.save.rewardLedger[claimKey].meta.cosmetic === 'badge_rating_week_wind' &&
      clBadge.json.save.rewardLedger[claimKey].meta.rank === 4 &&
      clBadge.json.cosmetic && clBadge.json.cosmetic.kind === 'badge' &&
      clBadge.json.cosmetic.title === 'Знамя недели');
    const clBadgeDup = await request(port, 'POST', '/economy/claim', {
      player: creds[3].player, token: creds[3].token, key: claimKey
    });
    check('already для метки недели возвращает save и meta.cosmetic',
      clBadgeDup.status === 200 && clBadgeDup.json.ok && clBadgeDup.json.already === true &&
      clBadgeDup.json.save && clBadgeDup.json.save.rewardLedger[claimKey] &&
      clBadgeDup.json.save.rewardLedger[claimKey].meta.cosmetic === 'badge_rating_week_wind' &&
      clBadgeDup.json.meta && clBadgeDup.json.meta.cosmetic === 'badge_rating_week_wind' &&
      clBadgeDup.json.cosmetic && clBadgeDup.json.cosmetic.id === 'badge_rating_week_wind',
      clBadgeDup.json && clBadgeDup.json.meta);

    const clOut = await request(port, 'POST', '/economy/claim', {
      player: creds[10].player, token: creds[10].token, key: claimKey
    });
    check('вне топ-10 claim отклонён (not_eligible/rank), алмазы не выданы',
      clOut.status === 403 && clOut.json.error === 'not_eligible' &&
      clOut.json.reason === 'rank' &&
      server.cloud._read(creds[10].player).save.resources.gems === 10, clOut.json);
    check('чужое окно недели и битый ключ отклоняются',
      (await request(port, 'POST', '/economy/claim', {
        player: creds[1].player, token: creds[1].token, key: 'rating:week:2026-W50'
      })).status === 403 &&
      (await request(port, 'POST', '/economy/claim', {
        player: creds[1].player, token: creds[1].token, key: 'rating:week:bad'
      })).status === 400);

    /* Клиентская косметика открывается по rewardLedger после claim. */
    const cctx = { window: null, console: console };
    cctx.window = cctx;
    vm.createContext(cctx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/cosmetics.js'), 'utf8'), cctx,
      { filename: 'js/core/cosmetics.js' });
    const C = cctx.Sky.Cosmetics;
    check('клиент: Cosmetics.unlocked открывает титул недели из rewardLedger',
      C.unlocked(saveAfterClaim).indexOf('title_rating_week_storm') >= 0 &&
      C.select(saveAfterClaim, 'title', 'title_rating_week_storm').ok === true,
      C.unlocked(saveAfterClaim));
    check('клиент: allowlist косметики совпадает с сервером',
      C.ALLOWLIST.length === serverCosmetics.ALLOWLIST.length &&
      serverCosmetics.ALLOWLIST.every(id => C.ALLOWLIST.indexOf(id) >= 0) &&
      JSON.stringify(C.items().map(it => [it.id, it.kind, it.title, it.source])) ===
      JSON.stringify(serverCosmetics.ITEMS.map(it => [it.id, it.kind, it.title, it.source])));
    check('клиент: рейтинговые названия не пересекаются с сезонными',
      C.label('title_rating_week_storm') === 'Герой недели' &&
      C.label('badge_rating_week_wind') === 'Знамя недели' &&
      C.label('title_wind') === 'Ветер перемен' &&
      C.label('title_storm') === 'Гроза морей');

    /* Второе устройство / сброс локального ledger: получаем already-ответ
       через настоящий клиентский Sky.Economy.claim и применяем его. */
    const secondSave = clone(saveAfterClaim);
    secondSave.rewardLedger = {};
    delete secondSave.cosmetics;
    const secondUnlockedBefore = C.unlocked(secondSave);
    check('второе устройство: до ответа сервера рейтинговый титул закрыт',
      secondUnlockedBefore.indexOf('title_rating_week_storm') < 0 &&
      serverCosmetics.publicProjection(Object.assign({}, secondSave, {
        cosmetics: { title: 'title_rating_week_storm' }
      })).title === undefined);
    const alreadyRes = {
      ok: true, already: true, key: claimKey,
      reward: clDup.json.reward, kind: clDup.json.kind, id: clDup.json.id,
      meta: clDup.json.meta, cosmetic: clDup.json.cosmetic, save: clDup.json.save,
      rev: clDup.json.rev
    };
    const cctx2 = {
      window: null, console: console,
      location: { origin: 'http://test.local' },
      setTimeout: function () { return 0; }, clearTimeout: function () {},
      fetch: async function () {
        return { status: 200, json: async () => clone(alreadyRes) };
      }
    };
    cctx2.window = cctx2;
    vm.createContext(cctx2);
    const state2 = {
      game: secondSave,
      changed: function () {},
      save: function () { return true; },
      scheduleSave: function () { return true; }
    };
    cctx2.Sky = {
      State: state2,
      Bus: { emit: function () {}, on: function () {} },
      Cloud: {
        enabled: true, offline: false, conflict: false,
        authPayload: function () { return { player: creds[0].player, token: creds[0].token }; },
        flush: function () { return Promise.resolve(null); }
      }
    };
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/economy.js'), 'utf8'), cctx2,
      { filename: 'js/core/economy.js' });
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/cosmetics.js'), 'utf8'), cctx2,
      { filename: 'js/core/cosmetics.js' });
    const ecoClaimRes = await cctx2.Sky.Economy.claim('rating', '2026-W51', { key: claimKey });
    const C2 = cctx2.Sky.Cosmetics;
    check('второе устройство: already-ответ применяет save/meta.cosmetic',
      ecoClaimRes && ecoClaimRes.ok === true && ecoClaimRes.already === true &&
      secondSave.rewardLedger && secondSave.rewardLedger[claimKey] &&
      secondSave.rewardLedger[claimKey].meta &&
      secondSave.rewardLedger[claimKey].meta.cosmetic === 'title_rating_week_storm',
      secondSave.rewardLedger);
    check('второе устройство: Cosmetics.unlocked содержит рейтинговый титул',
      C2.unlocked(secondSave).indexOf('title_rating_week_storm') >= 0,
      C2.unlocked(secondSave));
    check('второе устройство: титул выбирается и показывается в профиле',
      C2.select(secondSave, 'title', 'title_rating_week_storm').ok === true &&
      C2.selected(secondSave).title === 'title_rating_week_storm');
    const alreadyPubProj = serverCosmetics.publicProjection(secondSave);
    check('публичная проекция показывает реально полученный рейтинговый титул',
      alreadyPubProj.title && alreadyPubProj.title.id === 'title_rating_week_storm' &&
      alreadyPubProj.title.title === 'Герой недели', alreadyPubProj);

    /* Выбор косметики виден в публичном рейтинге (allowlist+владение). */
    const chosen = clone(saveAfterClaim);
    chosen.cosmetics = { title: 'title_rating_week_storm' };
    server.cloud.put(creds[0].player, cl1.json.rev, chosen);
    const lbCos = await request(port, 'GET', '/leaderboard?limit=50');
    const rowA = lbCos.json.players.find(p => p.name === names[0]);
    check('публичный рейтинг показывает выбранный титул недели',
      rowA && rowA.cosmetics && rowA.cosmetics.title &&
      rowA.cosmetics.title.id === 'title_rating_week_storm' &&
      rowA.cosmetics.title.title === 'Герой недели', rowA && rowA.cosmetics);

    /* Смена недели: старый ключ больше не принимается. */
    setClock(Date.parse('2026-12-21T12:00:00+03:00')); // W52
    const clOldWeek = await request(port, 'POST', '/economy/claim', {
      player: creds[1].player, token: creds[1].token, key: 'rating:week:2026-W51'
    });
    check('после смены недели старый rating:week ключ → not_eligible/week',
      clOldWeek.status === 403 && clOldWeek.json.reason === 'week', clOldWeek.json);
  } finally {
    await close(server);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }

  /* Пустой рейтинг и «моё место» без сейва. */
  const emptyDir = tmpDir();
  const emptyServer = createPaymentsServer({
    PORT: '0', HOST: '127.0.0.1', DATA_DIR: emptyDir,
    ALLOWED_ORIGINS: '*', VK_APP_ID: APP_ID, VK_APP_SECRET: SECRET
  });
  const emptyPort = await listen(emptyServer);
  try {
    const cred = webPlayer('Пустой');
    await registerPlayer(emptyPort, cred.player, cred.token);
    const list = await request(emptyPort, 'GET', '/leaderboard?scope=week');
    check('пустой рейтинг: 200, players=[]', list.status === 200 &&
      Array.isArray(list.json.players) && list.json.players.length === 0);
    const me = await request(emptyPort, 'POST', '/leaderboard/me', {
      player: cred.player, token: cred.token, scope: 'week'
    });
    check('пустой рейтинг: /leaderboard/me rank=null, total=0, me=null',
      me.status === 200 && me.json.ok && me.json.rank === null &&
      me.json.totalPlayers === 0 && me.json.me === null &&
      me.json.neighbors.length === 0 && me.json.weeklyReward.eligible === false,
      me.json);
  } finally {
    await close(emptyServer);
    try { fs.rmSync(emptyDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

/* ================================================================== */
/* 4. HTTP: «Снежки»                                                  */
/* ================================================================== */

async function httpSnowballTests() {
  const dir = tmpDir();
  setClock(Date.parse('2026-12-21T12:00:00+03:00')); // понедельник W52, событие активно
  const server = createPaymentsServer({
    PORT: '0', HOST: '127.0.0.1', DATA_DIR: dir,
    ALLOWED_ORIGINS: '*', VK_APP_ID: APP_ID, VK_APP_SECRET: SECRET
  });
  server.cloud._now = function () { return fakeNow; };
  const port = await listen(server);
  const dayKey = time.serverDayKey(fakeNow);
  let ipSeq = 1;
  const ipHeaders = function () {
    ipSeq += 1;
    return { 'x-real-ip': '10.77.' + Math.floor(ipSeq / 200) + '.' + (ipSeq % 200) };
  };
  const sPost = function (pathname, body) {
    return request(port, 'POST', pathname, body, ipHeaders());
  };
  const addPlayer = async function (name, opts) {
    const p = webPlayer(name, opts);
    await registerPlayer(port, p.player, p.token);
    const save = makeSave(Object.assign({ name, th: 2, trophies: 100 }, opts || {}));
    const put = server.cloud.put(p.player, 0, save);
    check('snowball setup ' + name, put.ok, put);
    return p;
  };
  const addProofToken = function (player, opponentKey, entryId) {
    const rec = server.cloud._read(player.player);
    const save = clone(rec.save);
    if (!Array.isArray(save.defenseLog)) save.defenseLog = [];
    save.defenseLog.unshift(makeDefenseProof(opponentKey, fakeNow, entryId || 1));
    const res = server.cloud.put(player.player, rec.rev, save);
    check('snowball proof ' + player.name, res.ok, res);
  };
  try {
    const S = await addPlayer('Отпр1');
    const T = await addPlayer('Получ1');

    /* Недавний соперник из разведки Арены (/pvp/opponent). */
    const opp = await request(port, 'POST', '/pvp/opponent',
      { player: S.player, token: S.token }, ipHeaders());
    const oppToken = opp.json && opp.json.opponentToken;
    check('снежки: /pvp/opponent выдал непрозрачный токен',
      opp.status === 200 && !!oppToken &&
      pvp.decodeOpponentToken(oppToken, SECRET) === T.player);

    /* Запрет текста/ссылок/произвольных видов. */
    const withText = await sPost('/pvp/snowball/send', {
      player: S.player, token: S.token, opponentToken: oppToken, kind: 'snow', text: 'привет'
    });
    const withLink = await sPost('/pvp/snowball/send', {
      player: S.player, token: S.token, opponentToken: oppToken, kind: 'snow', url: 'https://evil.test'
    });
    const badKind = await sPost('/pvp/snowball/send', {
      player: S.player, token: S.token, opponentToken: oppToken, kind: 'mega'
    });
    const badTok = await sPost('/pvp/snowball/send', {
      player: S.player, token: S.token, opponentToken: 'not-a-token'
    });
    const selfTok = pvp.makeOpponentToken(S.player, SECRET);
    const selfRes = await sPost('/pvp/snowball/send', {
      player: S.player, token: S.token, opponentToken: selfTok
    });
    check('снежки: текст/ссылки/вид/токен/себе отклоняются',
      withText.status === 400 && withText.json.error === 'text_not_allowed' &&
      withLink.status === 400 && withLink.json.error === 'text_not_allowed' &&
      badKind.status === 400 && badKind.json.error === 'bad_kind' &&
      badTok.status === 400 && badTok.json.error === 'bad_opponent_token' &&
      selfRes.status === 400 && selfRes.json.error === 'self_snowball',
      { withText: withText.json, withLink: withLink.json, badKind: badKind.json,
        badTok: badTok.json, self: selfRes.json });

    /* Не недавний соперник: валидный токен чужого игрока не принимается. */
    const O = await addPlayer('Незнакомец');
    const tokO = pvp.makeOpponentToken(O.player, SECRET);
    const notRecent = await sPost('/pvp/snowball/send', {
      player: S.player, token: S.token, opponentToken: tokO
    });
    check('снежки: не недавнему сопернику нельзя (403 not_recent_opponent)',
      notRecent.status === 403 && notRecent.json.error === 'not_recent_opponent' &&
      server.cloud.peekMeta(O.player).snowball === null, notRecent.json);

    /* Успешная отправка + идемпотентный повтор. */
    const sent1 = await sPost('/pvp/snowball/send', {
      player: S.player, token: S.token, opponentToken: oppToken, kind: 'snow'
    });
    check('снежки: отправка недавнему сопернику ok, без id/токенов в ответе',
      sent1.status === 200 && sent1.json.ok && sent1.json.duplicate === false &&
      sent1.json.kind === 'snow' && sent1.json.sent.count === 1 &&
      sent1.raw.indexOf('web:') < 0 && sent1.raw.indexOf(T.player) < 0 &&
      sent1.raw.indexOf(S.token) < 0 && sent1.raw.indexOf(T.token) < 0,
      sent1.json);
    const sentDup = await sPost('/pvp/snowball/send', {
      player: S.player, token: S.token, opponentToken: oppToken, kind: 'star'
    });
    check('снежки: повтор тому же сопернику в день — duplicate, счёт не растёт',
      sentDup.status === 200 && sentDup.json.ok && sentDup.json.duplicate === true &&
      sentDup.json.sent.count === 1, sentDup.json);

    const inboxT = await sPost('/pvp/snowball/inbox', { player: T.player, token: T.token });
    const itemT = inboxT.json && inboxT.json.items && inboxT.json.items[0];
    check('инбокс: 1 снежок, только безопасные поля, без id/токенов/текста',
      inboxT.status === 200 && inboxT.json.ok && inboxT.json.count === 1 &&
      inboxT.json.items.length === 1 &&
      Object.keys(itemT).sort().join(',') === 'at,from,id,kind' &&
      itemT.from === S.name && itemT.kind === 'snow' &&
      inboxT.raw.indexOf('web:') < 0 && inboxT.raw.indexOf(S.player) < 0 &&
      inboxT.raw.indexOf(T.player) < 0 && inboxT.raw.indexOf(S.token) < 0 &&
      inboxT.raw.indexOf(T.token) < 0 && inboxT.raw.indexOf('https://') < 0 &&
      inboxT.raw.indexOf('"text"') < 0, inboxT.json);
    check('инбокс: до открытия алмаз не начислен', inboxT.json.gem.claimable === false &&
      inboxT.json.gem.openedToday === false && inboxT.json.sent.count === 0);

    /* Открытие первого снежка дня + +1 алмаз через серверный ledger. */
    const gemsT0 = server.cloud._read(T.player).save.resources.gems;
    const xpT0 = server.cloud._read(T.player).save.xp;
    const openT = await sPost('/pvp/snowball/open', {
      player: T.player, token: T.token, id: itemT.id
    });
    check('open: первый за день, gem.claimable, ключ event:ny26:snowball:<день>',
      openT.status === 200 && openT.json.ok && openT.json.already === false &&
      openT.json.firstToday === true && openT.json.kind === 'snow' &&
      openT.json.gem.dayKey === dayKey &&
      openT.json.gem.key === 'event:ny26:snowball:' + dayKey &&
      openT.json.gem.claimable === true && openT.json.gem.eventActive === true &&
      openT.json.gem.claimed === false, openT.json);
    const openAgain = await sPost('/pvp/snowball/open', {
      player: T.player, token: T.token, id: itemT.id
    });
    check('open повторно: already, без дублей', openAgain.status === 200 &&
      openAgain.json.ok && openAgain.json.already === true);

    const claimGem = await request(port, 'POST', '/economy/claim', {
      player: T.player, token: T.token, key: openT.json.gem.key
    }, ipHeaders());
    const saveT1 = claimGem.json && claimGem.json.save;
    check('claim +1 алмаз за снежок: ровно 1, опыт не меняется',
      claimGem.status === 200 && claimGem.json.ok && claimGem.json.already === false &&
      claimGem.json.reward.gems === 1 && saveT1 &&
      saveT1.resources.gems === gemsT0 + 1 && saveT1.xp === xpT0 &&
      !!saveT1.rewardLedger[openT.json.gem.key] &&
      !!server.cloud._read(T.player).economy.ledger[openT.json.gem.key],
      claimGem.json && { reward: claimGem.json.reward, gems: saveT1 && saveT1.resources.gems });
    const claimDup = await request(port, 'POST', '/economy/claim', {
      player: T.player, token: T.token, key: openT.json.gem.key
    }, ipHeaders());
    check('повторный claim снежка → already, алмазы не дублируются',
      claimDup.status === 200 && claimDup.json.ok && claimDup.json.already === true &&
      server.cloud._read(T.player).save.resources.gems === gemsT0 + 1);

    /* Даже если клиентский сейв потерял rewardLedger — серверный ledger держит. */
    const recT1 = server.cloud._read(T.player);
    const stripped = clone(recT1.save);
    delete stripped.rewardLedger[openT.json.gem.key];
    server.cloud.put(T.player, recT1.rev, stripped);
    const claimStripped = await request(port, 'POST', '/economy/claim', {
      player: T.player, token: T.token, key: openT.json.gem.key
    }, ipHeaders());
    check('офлайн/потерянный rewardLedger: сервер не начисляет второй раз',
      claimStripped.status === 200 && claimStripped.json.already === true &&
      server.cloud._read(T.player).save.resources.gems === gemsT0 + 1);

    /* Второй снежок в тот же день не даёт второго алмаза. */
    const S2 = await addPlayer('Отпр2');
    addProofToken(S2, T.player, 2);
    const sent2 = await sPost('/pvp/snowball/send', {
      player: S2.player, token: S2.token, opponentToken: pvp.makeOpponentToken(T.player, SECRET),
      kind: 'frost'
    });
    // токен в defenseLog мог отличаться (новый IV) — decode сверяет ключ, поэтому ok
    check('второй отправитель: snow-токен из журнала бурь принимается',
      sent2.status === 200 && sent2.json.ok, sent2.json);
    const inboxT2 = await sPost('/pvp/snowball/inbox', { player: T.player, token: T.token });
    const itemT2 = inboxT2.json.items[0];
    check('инбокс: второй снежок виден, вид сохранён',
      inboxT2.json.count === 1 && itemT2 && itemT2.from === S2.name &&
      itemT2.kind === 'frost', inboxT2.json);
    const openT2 = await sPost('/pvp/snowball/open', {
      player: T.player, token: T.token, id: itemT2.id
    });
    check('второй open в день: firstToday=false, gem.claimable=false',
      openT2.status === 200 && openT2.json.firstToday === false &&
      openT2.json.gem.claimable === false && openT2.json.gem.claimed === true,
      openT2.json);
    const claimAgain2 = await request(port, 'POST', '/economy/claim', {
      player: T.player, token: T.token, key: openT2.json.gem.key
    }, ipHeaders());
    check('второй снежок: алмаз не начисляется повторно',
      claimAgain2.status === 200 && claimAgain2.json.already === true &&
      server.cloud._read(T.player).save.resources.gems === gemsT0 + 1);

    /* 3 отправки в день; 4-я отклоняется; 1 сопернику/день. */
    const S3 = await addPlayer('Лимит');
    const targets = [];
    for (let i = 0; i < 4; i++) {
      const tp = await addPlayer('Цель' + i);
      targets.push(tp);
      addProofToken(S3, tp.player, 10 + i);
    }
    const tTok = targets.map(function (tp) { return pvp.makeOpponentToken(tp.player, SECRET); });
    const s3a = await sPost('/pvp/snowball/send', { player: S3.player, token: S3.token, opponentToken: tTok[0] });
    const s3b = await sPost('/pvp/snowball/send', { player: S3.player, token: S3.token, opponentToken: tTok[1] });
    const s3c = await sPost('/pvp/snowball/send', { player: S3.player, token: S3.token, opponentToken: tTok[2] });
    const s3d = await sPost('/pvp/snowball/send', { player: S3.player, token: S3.token, opponentToken: tTok[3] });
    check('лимит 3 отправки/день: первые три ok, четвёртая 429',
      s3a.status === 200 && s3a.json.sent.count === 1 &&
      s3b.status === 200 && s3b.json.sent.count === 2 &&
      s3c.status === 200 && s3c.json.sent.count === 3 &&
      s3d.status === 429 && s3d.json.error === 'snowball_limit' &&
      s3d.json.limit === 3, { d: s3d.json });
    const inbox4 = await sPost('/pvp/snowball/inbox', {
      player: targets[3].player, token: targets[3].token
    });
    check('четвёртый соперник ничего не получил', inbox4.json.count === 0);

    /* 10 входящих в день: 11-й отправитель получает inbox_full. */
    const R = await addPlayer('Полный');
    const tokenR = pvp.makeOpponentToken(R.player, SECRET);
    let delivered = 0;
    let overflowStatus = 0;
    let overflowError = '';
    for (let i = 0; i < 11; i++) {
      const snd = await addPlayer('ОтпрС' + i);
      addProofToken(snd, R.player, 20 + i);
      const r = await sPost('/pvp/snowball/send', {
        player: snd.player, token: snd.token,
        opponentToken: pvp.makeOpponentToken(R.player, SECRET),
        kind: i % 3 === 0 ? 'star' : (i % 3 === 1 ? 'frost' : 'snow')
      });
      if (r.status === 200 && r.json.ok) delivered += 1;
      else { overflowStatus = r.status; overflowError = r.json && r.json.error; }
    }
    const inboxR = await sPost('/pvp/snowball/inbox', { player: R.player, token: R.token });
    check('10 входящих/день: 10 доставлено, 11-й → 429 inbox_full, ровно 10 в инбоксе',
      delivered === 10 && overflowStatus === 429 && overflowError === 'inbox_full' &&
      inboxR.json.count === 10 && inboxR.json.items.length === 10 &&
      inboxR.raw.indexOf('web:') < 0 && inboxR.raw.indexOf(tokenR) < 0,
      { delivered, overflowStatus, overflowError, count: inboxR.json && inboxR.json.count });

    /* TTL/очистка старых снежков и компактность записи. */
    server.cloud.mutateMeta(R.player, function (record) {
      const sb = normalizeSnowballState(record.snowball, fakeNow);
      sb.inbox.push({ i: 's800', f: 'Старый', k: 'snow', t: fakeNow - 72 * 3600 * 1000, o: false });
      sb.inbox.push({ i: 's801', f: 'Открытый', k: 'star', t: fakeNow - 30 * 3600 * 1000, o: true });
      sb.inbox.push({ i: 's802', f: 'Лишний', k: 'snow', t: fakeNow, o: false });
      record.snowball = sb;
      return { ok: true };
    });
    const inboxR2 = await sPost('/pvp/snowball/inbox', { player: R.player, token: R.token });
    const recR = server.cloud._read(R.player);
    const recRraw = JSON.stringify(recR);
    check('TTL: старые/открытые/сверх лимита снежки вычищены, запись компактна',
      inboxR2.json.count === 10 &&
      !inboxR2.json.items.some(it => it.id === 's800' || it.id === 's801' || it.id === 's802') &&
      recR.snowball.inbox.length <= SNOWBALL_LIMITS.inboxTotal &&
      recRraw.indexOf('Старый') < 0 &&
      recRraw.length < 6000, { inbox: recR.snowball.inbox.length, bytes: recRraw.length });

    /* Kill switch события: снежок открыть можно, но +1 алмаз не выдаётся. */
    process.env.NY_EVENT_DISABLED = '1';
    try {
      const K = await addPlayer('КиллПол');
      const SK = await addPlayer('КиллОтпр');
      addProofToken(SK, K.player, 30);
      const sK = await sPost('/pvp/snowball/send', {
        player: SK.player, token: SK.token, opponentToken: pvp.makeOpponentToken(K.player, SECRET)
      });
      const inboxK = await sPost('/pvp/snowball/inbox', { player: K.player, token: K.token });
      const openK = await sPost('/pvp/snowball/open', {
        player: K.player, token: K.token, id: inboxK.json.items[0].id
      });
      const gemsK = server.cloud._read(K.player).save.resources.gems;
      const claimK = await request(port, 'POST', '/economy/claim', {
        player: K.player, token: K.token, key: 'event:ny26:snowball:' + dayKey
      }, ipHeaders());
      check('kill switch: снежок отправляется/открывается, но eventActive=false и алмаза нет',
        sK.status === 200 && openK.status === 200 &&
        openK.json.gem.eventActive === false && openK.json.gem.claimable === false &&
        claimK.status === 400 && claimK.json.error === 'event_disabled' &&
        server.cloud._read(K.player).save.resources.gems === gemsK &&
        !(server.cloud._read(K.player).economy &&
          server.cloud._read(K.player).economy.ledger &&
          server.cloud._read(K.player).economy.ledger['event:ny26:snowball:' + dayKey]),
        { open: openK.json, claim: claimK.json });
    } finally {
      delete process.env.NY_EVENT_DISABLED;
    }

    /* Авторизация и ошибки. */
    check('снежки: без авторизации / чужой токен → 403',
      (await sPost('/pvp/snowball/inbox', {})).status === 403 &&
      (await sPost('/pvp/snowball/inbox', { player: S.player, token: '0'.repeat(64) })).status === 403 &&
      (await sPost('/pvp/snowball/send', { player: S.player, token: '0'.repeat(64), opponentToken: oppToken })).status === 403);
    check('снежки: битый id / неизвестный снежок понятно отклоняются',
      (await sPost('/pvp/snowball/open', { player: T.player, token: T.token, id: 'bad' })).status === 400 &&
      (await sPost('/pvp/snowball/open', { player: T.player, token: T.token, id: 's999999' })).status === 404);
    check('снежки: GET → 405', (await request(port, 'GET', '/pvp/snowball/inbox')).status === 405);

    /* Лимит по IP: отдельный ведро snowball:ip. */
    let got429 = false;
    for (let i = 0; i < 45; i++) {
      const r = await request(port, 'POST', '/pvp/snowball/inbox', {}, { 'x-real-ip': '10.9.9.9' });
      if (r.status === 429) { got429 = true; break; }
    }
    check('снежки: rate limit по IP срабатывает (429)', got429);
  } finally {
    await close(server);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

/* ================================================================== */
/* 5. Клиент: Snowball + аналитика + UI-разметка                       */
/* ================================================================== */

async function clientTests() {
  const NEW_EVENTS = [
    'leaderboard_filter', 'leaderboard_my_rank',
    'snowball_sent', 'snowball_opened', 'snowball_blocked'
  ];
  check('аналитика: серверный словарь содержит новые события',
    NEW_EVENTS.every(n => analytics.EVENT_NAMES.has(n)));
  check('аналитика: сервер принимает новые события без PII',
    NEW_EVENTS.every(n => !!analytics.sanitizeEvent({
      name: n, props: { scope: 'week', bucket: '1-3', kind: 'snow', reason: 'limit', source: 'journal' }
    }, Date.now())));
  const clientAnalytics = fs.readFileSync(path.join(ROOT, 'js/core/analytics.js'), 'utf8');
  check('аналитика: клиентский словарь содержит новые события',
    NEW_EVENTS.every(n => new RegExp('\\b' + n + '\\s*:\\s*1').test(clientAnalytics)));
  const banned = ['name', 'player', 'token', 'sign', 'vk_user_id'];
  check('аналитика: запрещённые PII-ключи по-прежнему отбрасываются',
    banned.every(k => Object.keys(analytics.sanitizeEvent(
      { name: 'snowball_sent', props: { [k]: 'secret', kind: 'snow' } }, Date.now()).props || {}
    ).indexOf(k) < 0));

  /* Клиентский модуль снежков: авторизация в теле, аналитика, алмаз. */
  const tracked = [];
  const fetchCalls = [];
  let fetchImpl = async function () { return { status: 500, json: async () => ({}) }; };
  const ctx = {
    console: console,
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    navigator: { language: 'ru-RU', onLine: true },
    document: { readyState: 'complete', addEventListener() {}, querySelector() { return null; }, getElementById() { return null; } },
    location: { origin: 'http://localhost' },
    setTimeout, clearTimeout, setInterval() { return 0; }, clearInterval() {},
    requestAnimationFrame() { return 0; }
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.fetch = function (url, init) {
    let body = null;
    try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) { body = null; }
    fetchCalls.push({ url: String(url), method: init && init.method, body });
    return fetchImpl(String(url), init);
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/snowball.js'), 'utf8'), ctx,
    { filename: 'js/core/snowball.js' });
  const SB = ctx.Sky.Snowball;
  const cred = { player: 'web:' + 'a'.repeat(32), token: 'b'.repeat(64) };
  const ecocalls = [];
  ctx.Sky.Cloud = { enabled: true, authPayload() { return cred; } };
  ctx.Sky.Config = { PAYMENTS: { url: 'http://api.test' } };
  ctx.Sky.Track = { event(name, props) { tracked.push({ name, props }); } };
  ctx.Sky.Bus = { emitted: [], on() {}, emit(n, p) { this.emitted.push({ n, p }); } };
  ctx.Sky.Economy = {
    claim(kind, id, extra) {
      ecocalls.push({ kind, id, extra });
      return Promise.resolve({ ok: true, already: false, reward: { gems: 1 } });
    }
  };

  const inboxJson = {
    ok: true, dayKey: '2026-12-21',
    items: [{ id: 's1', from: 'Друг', kind: 'star', at: Date.now() }],
    count: 1, limit: 10, totalLimit: 20,
    sent: { day: '2026-12-21', count: 0, limit: 3 },
    gem: { dayKey: '2026-12-21', key: 'event:ny26:snowball:2026-12-21', openedToday: false,
      claimed: false, eventActive: true, claimable: false }
  };
  fetchImpl = async function (url) {
    if (url.indexOf('/pvp/snowball/inbox') >= 0) return { status: 200, json: async () => inboxJson };
    if (url.indexOf('/pvp/snowball/send') >= 0) {
      return { status: 200, json: async () => ({ ok: true, duplicate: false, kind: 'snow', sent: { count: 1, limit: 3 } }) };
    }
    if (url.indexOf('/pvp/snowball/open') >= 0) {
      return { status: 200, json: async () => ({
        ok: true, already: false, firstToday: true, kind: 'star', from: 'Друг',
        gem: { dayKey: '2026-12-21', key: 'event:ny26:snowball:2026-12-21',
          openedToday: true, claimed: false, eventActive: true, claimable: true }
      }) };
    }
    return { status: 404, json: async () => ({ ok: false }) };
  };
  const st = await SB.inbox({ force: true });
  check('клиент: inbox POST в теле, токен не в URL, состояние обновлено',
    st.ok && SB.unread() === 1 && fetchCalls[0].url === 'http://api.test/pvp/snowball/inbox' &&
    fetchCalls[0].body.player === cred.player && fetchCalls[0].body.token === cred.token &&
    fetchCalls[0].url.indexOf('token') < 0 && st.items[0].from === 'Друг', fetchCalls[0]);
  const sent = await SB.send('opaque-token', 'snow', { source: 'journal' });
  const sendCall = fetchCalls.find(c => c.url.indexOf('/send') >= 0);
  check('клиент: send шлёт только вид/токен соперника, без текста; snowball_sent без PII',
    sent.ok && sendCall.body.opponentToken === 'opaque-token' &&
    sendCall.body.kind === 'snow' && !('text' in sendCall.body) &&
    tracked.some(t => t.name === 'snowball_sent' && t.props.kind === 'snow' &&
      t.props.source === 'journal' &&
      Object.keys(t.props).every(k => ['kind', 'source', 'duplicate'].indexOf(k) >= 0)),
    { sent, props: tracked.map(t => t.name) });

  fetchImpl = async function () { return { status: 429, json: async () => ({ ok: false, error: 'snowball_limit' }) }; };
  const blocked = await SB.send('opaque-token', 'snow', { source: 'recon' });
  check('клиент: отказ сервера → snowball_blocked с кодом и без PII',
    blocked.ok === false && blocked.error === 'snowball_limit' &&
    tracked.some(t => t.name === 'snowball_blocked' &&
      t.props.reason === 'snowball_limit' && t.props.kind === 'snow') &&
    SB.errorText('snowball_limit').length > 10);

  fetchImpl = async function (url) {
    if (url.indexOf('/pvp/snowball/open') >= 0) {
      return { status: 200, json: async () => ({
        ok: true, already: false, firstToday: true, kind: 'star', from: 'Друг',
        gem: { dayKey: '2026-12-21', key: 'event:ny26:snowball:2026-12-21',
          openedToday: true, claimed: false, eventActive: true, claimable: true }
      }) };
    }
    return { status: 404, json: async () => ({}) };
  };
  const opened = await SB.open('s1');
  check('клиент: open → snowball_opened, claim +1 алмаза по серверному ключу',
    opened.ok && opened.gemReward && opened.gemReward.gems === 1 &&
    ecocalls.length === 1 &&
    ecocalls[0].kind === 'event' &&
    ecocalls[0].extra && ecocalls[0].extra.key === 'event:ny26:snowball:2026-12-21' &&
    tracked.some(t => t.name === 'snowball_opened' && t.props.kind === 'star' &&
      !Object.keys(t.props).some(k => /player|token|name/i.test(k))),
    { opened, ecocalls, tracked: tracked.map(t => t.name) });

  /* UI: рейтинг в «Прогрессе» — переключатель, фильтр, «Моё место», claim. */
  const modalState = { html: '', clicks: [], changes: [], body: null };
  class FakeEl {
    constructor(tag) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.style = {}; this.dataset = {}; this.attrs = {}; this.hidden = false;
      this.disabled = false; this.textContent = ''; this.scrollTop = 0;
      this._children = []; this._classes = new Set(); this._listeners = {};
      this.isConnected = true; this._inner = '';
      const self = this;
      this.classList = {
        add(c) { self._classes.add(c); }, remove(c) { self._classes.delete(c); },
        contains(c) { return self._classes.has(c); },
        toggle(c, f) { const on = f === undefined ? !self._classes.has(c) : !!f; if (on) self._classes.add(c); else self._classes.delete(c); return on; }
      };
    }
    get innerHTML() { return this._inner; }
    set innerHTML(v) { this._inner = String(v || ''); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); }
    focus() {}
    querySelector(sel) {
      if (sel === '.modal-body') return this._body || null;
      return null;
    }
    querySelectorAll() { return []; }
  }
  const uctx = {
    console: console,
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    document: {
      readyState: 'complete', head: { appendChild() {} }, documentElement: { appendChild() {} },
      body: new FakeEl('body'), activeElement: null, addEventListener() {},
      getElementById() { return null; }, querySelector() { return null; },
      createElement(t) { return new FakeEl(t); }
    },
    setTimeout(fn) { return 0; }, clearTimeout() {},
    requestAnimationFrame(fn) { try { fn(); } catch (e) {} return 0; },
    addEventListener() {}
  };
  uctx.window = uctx;
  const busHandlers = {};
  const toasts = [];
  const game = {
    name: 'Тест', avatar: '', trophies: 500, xp: 250, builders: 2,
    resources: { gold: 0, elixir: 0, dark: 0, gems: 0 },
    buildings: [{ uid: 1, type: 'citadel', level: 4 }],
    stats: {}, pve: { stars: {} }, quests: { claimed: {} }, achievements: {},
    rewardLedger: {}, xpAwards: {}, attackLog: [], defenseLog: [], cosmetics: {}
  };
  const UI = {
    _icon(id) { return '<svg><use href="#i-' + id + '"/></svg>'; },
    _style() {}, toast(text, kind) { toasts.push({ text, kind }); },
    refresh() {}, _progressRefresh() {}, closeModal() {},
    modal(opts) {
      const panel = new FakeEl('div');
      panel.className = 'modal panel';
      const body = new FakeEl('div');
      body.className = 'modal-body';
      body._inner = String(opts.bodyHTML || '');
      panel._body = body;
      modalState.body = body;
      return panel;
    }
  };
  const state = {
    game,
    formatNumber(n) { return String(Math.round(Number(n) || 0)); },
    xpInfo() { return { level: 4, xp: 250, into: 0, need: 100, pct: 0, max: false }; },
    thLevel() { return 4; },
    dailyClaimableCount() { return 0; },
    dailyTasks() { return []; },
    unseenRaids() { return 0; },
    defenseUnlocked() { return true; },
    shieldLeft() { return 0; },
    quietStatus() { return { active: false, left: 0 }; },
    defenseSummary() { return { rating: 0, defenses: 0, walls: 0 }; }
  };
  uctx.Sky = {
    Config: { MAX_TH: 10 },
    UI,
    State: state,
    Pvp: {}, Pve: {},
    Cosmetics: { fromPublic(x) { return x || {}; } },
    Bus: {
      on(name, fn) { (busHandlers[name] = busHandlers[name] || []).push(fn); },
      emit(name, ev) { (busHandlers[name] || []).forEach(fn => fn(ev)); }
    },
    Track: { event(name, props) { tracked.push({ name, props }); } },
    Economy: null
  };
  vm.createContext(uctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/ui/progress_panel.js'), 'utf8'), uctx,
    { filename: 'js/ui/progress_panel.js' });
  const boardCalls = [];
  const meCalls = [];
  const claimCalls = [];
  uctx.Sky.Economy = {
    _meClaimed: false,
    ready() { return true; },
    authPayload() { return cred; },
    leaderboard(limit, opts) {
      boardCalls.push({ limit, opts });
      const scope = opts && opts.scope === 'week' ? 'week' : 'all';
      return Promise.resolve({
        ok: true, scope, th: opts && opts.th ? String(opts.th) : null,
        weekKey: '2026-W51',
        players: [
          { rank: 1, name: 'Альфа', th: 5, trophies: 900, xp: 100, weekGain: 120 },
          { rank: 2, name: 'Бета', th: 4, trophies: 500, xp: 50, weekGain: 60 }
        ]
      });
    },
    leaderboardMe(opts) {
      meCalls.push(opts);
      const rank = opts && opts.th === '5' ? 2 : 1;
      return Promise.resolve({
        ok: true, scope: opts && opts.scope === 'week' ? 'week' : 'all',
        th: opts && opts.th ? String(opts.th) : null, weekKey: '2026-W51',
        rank, totalPlayers: 20, topPercent: rank === 1 ? 5 : 10,
        me: { rank, name: 'Тест', th: 4, trophies: 500, xp: 250, weekGain: 120, cosmetics: {} },
        neighbors: [{ rank: rank + 1, name: 'Сосед', th: 2, trophies: 400, xp: 10, weekGain: 10, cosmetics: {} }],
        weeklyReward: {
          weekKey: '2026-W51', key: 'rating:week:2026-W51', rank: 1, gain: 120,
          eligible: true, claimed: this._meClaimed, tier: 'top3',
          cosmetic: { kind: 'title', id: 'title_rating_week_storm', title: 'Герой недели' }
        }
      });
    },
    claim(kind, id, extra) {
      claimCalls.push({ kind, id, extra });
      this._meClaimed = true;
      return Promise.resolve({ ok: true, already: false, reward: { gems: 0 } });
    }
  };
  check('UI: openProgress(now) открывает хаб', UI.openProgress('now') === true);
  let html = modalState.body.innerHTML;
  check('UI рейтинг: переключатель периода и фильтр Цитадели в разметке',
    html.indexOf('data-pg-action="lb-scope"') >= 0 &&
    html.indexOf('data-scope="week"') >= 0 &&
    html.indexOf('За всё время') >= 0 && html.indexOf('Неделя') >= 0 &&
    html.indexOf('data-pg-control="lb-th"') >= 0 &&
    html.indexOf('Все Цитадели') >= 0 && html.indexOf('Цитадель 4 · моя') >= 0,
    html.slice(-1200));
  const tgt = function (attrs) {
    const t = {
      disabled: false, value: attrs && attrs.value,
      closest() { return t; },
      getAttribute(k) { return attrs && k in attrs ? attrs[k] : null; },
      setAttribute(k, v) { if (attrs) attrs[k] = String(v); }
    };
    return t;
  };
  modalState.body._listeners.click[0]({
    target: tgt({ 'data-pg-action': 'lb-refresh' }), preventDefault() {}, stopPropagation() {}
  });
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  html = modalState.body.innerHTML;
  check('UI рейтинг: показывает «Моё место», соседей и награду недели',
    html.indexOf('Моё место:') >= 0 && html.indexOf('#1') >= 0 &&
    html.indexOf('топ 5%') >= 0 && html.indexOf('Герой недели') >= 0 &&
    html.indexOf('Забрать: титул «Герой недели»') >= 0 &&
    boardCalls[0] && boardCalls[0].limit === 50 && boardCalls[0].opts.scope === 'all' &&
    meCalls.length >= 1 && meCalls[0].scope === 'all',
    html.slice(-1500));

  // Переключение на «Неделю» → запрос scope=week + аналитика leaderboard_filter
  modalState.body._listeners.click[0]({
    target: tgt({ 'data-pg-action': 'lb-scope', 'data-scope': 'week' }),
    preventDefault() {}, stopPropagation() {}
  });
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  html = modalState.body.innerHTML;
  check('UI рейтинг: «Неделя» грузит scope=week, показывает weekGain и фильтрует',
    boardCalls[boardCalls.length - 1].opts.scope === 'week' &&
    html.indexOf('+120 за неделю') >= 0 &&
    tracked.some(t => t.name === 'leaderboard_filter' && t.props.scope === 'week') &&
    tracked.some(t => t.name === 'leaderboard_my_rank' &&
      t.props.bucket === '1-3' && !('player' in t.props) && !('name' in t.props)),
    { calls: boardCalls.map(c => c.opts), tracked: tracked.map(t => t.name) });

  // Фильтр по Цитадели через select change → th=5
  modalState.body._listeners.change[0]({
    target: Object.assign(tgt({ value: '5' }), {
      getAttribute(k) { return k === 'data-pg-control' ? 'lb-th' : null; }
    }),
    preventDefault() {}, stopPropagation() {}
  });
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  check('UI рейтинг: select Цитадели грузит th=5 и обновляет «Моё место»',
    boardCalls[boardCalls.length - 1].opts.th === '5' &&
    meCalls[meCalls.length - 1].th === '5' &&
    modalState.body.innerHTML.indexOf('#2') >= 0,
    { lastBoard: boardCalls[boardCalls.length - 1], lastMe: meCalls[meCalls.length - 1] });
  check('UI рейтинг: leaderboard_filter с th без PII',
    tracked.some(t => t.name === 'leaderboard_filter' && t.props.th === 5 &&
      t.props.filtered === 1 && !('name' in t.props) && !('player' in t.props)));

  // Claim недельной награды
  modalState.body._listeners.click[0]({
    target: tgt({ 'data-pg-action': 'lb-claim-week' }), preventDefault() {}, stopPropagation() {}
  });
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  check('UI рейтинг: кнопка награды вызывает серверный claim rating:week',
    claimCalls.length === 1 && claimCalls[0].kind === 'rating' &&
    claimCalls[0].id === '2026-W51' &&
    claimCalls[0].extra && claimCalls[0].extra.key === 'rating:week:2026-W51' &&
    toasts.some(t => /Получено: титул «Герой недели»/.test(t.text)),
    { claimCalls, toasts });

  // Пустое состояние рейтинга
  uctx.Sky.Economy.leaderboard = function (limit, opts) {
    return Promise.resolve({ ok: true, scope: 'week', th: '9', weekKey: '2026-W51', players: [] });
  };
  UI.openProgress('now');
  modalState.body._listeners.click[0]({
    target: tgt({ 'data-pg-action': 'lb-refresh' }), preventDefault() {}, stopPropagation() {}
  });
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  check('UI рейтинг: пустое состояние для выбранной Цитадели',
    modalState.body.innerHTML.indexOf('В этой Цитадели пока никого нет') >= 0,
    modalState.body.innerHTML.slice(-500));

  /* Статическая проверка UI/маршрутов/прокси. */
  const evUi = fs.readFileSync(path.join(ROOT, 'js/ui/events.js'), 'utf8');
  const defUi = fs.readFileSync(path.join(ROOT, 'js/ui/defense.js'), 'utf8');
  const pvpUi = fs.readFileSync(path.join(ROOT, 'js/ui/pvp.js'), 'utf8');
  const battleUi = fs.readFileSync(path.join(ROOT, 'js/battle/battle.js'), 'utf8');
  check('UI снежки: кнопка «Снежок» в журнале бурь/разведке/результате PvP',
    /data-snow="/.test(defUi) && /data-recon-act="snow"/.test(pvpUi) &&
    /data-pvp-snow="/.test(pvpUi) && /Снежок сопернику/.test(battleUi));
  check('UI снежки: входящие в окне события и журналах, без нового модального окна',
    /snowballInboxHTML/.test(evUi) && /data-ev-action="snowball-open"/.test(evUi) &&
    /data-snow-open/.test(defUi) && /data-pvp-snow-open/.test(pvpUi) &&
    !/title:\s*'[^']*Снежк/.test(evUi));
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  check('index.html подключает js/core/snowball.js и не менял версию',
    indexHtml.indexOf('js/core/snowball.js?v=20261218-11') >= 0 &&
    (indexHtml.match(/\?v=20261218-11/g) || []).length > 20);
  const caddy = fs.readFileSync(path.join(ROOT, 'server/deploy/Caddyfile'), 'utf8');
  check('Caddyfile проксирует /leaderboard/* и /pvp/* (снежки)',
    caddy.indexOf('/leaderboard/*') >= 0 && caddy.indexOf('/pvp/*') >= 0);
  const known = require('../server/payments.js');
  check('метрики знают новые пути',
    known.normalizeMetricsPath('/leaderboard/me') === '/leaderboard/me' &&
    known.normalizeMetricsPath('/pvp/snowball/send') === '/pvp/snowball/send' &&
    known.normalizeMetricsPath('/pvp/snowball/inbox') === '/pvp/snowball/inbox' &&
    known.normalizeMetricsPath('/pvp/snowball/open') === '/pvp/snowball/open');

  /* Схема сейва: additive opponentToken валидируется/чистится. */
  const sctx = { window: null, console: console };
  sctx.window = sctx;
  vm.createContext(sctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/save_schema.js'), 'utf8'), sctx,
    { filename: 'js/core/save_schema.js' });
  const Schema = sctx.Sky.SaveSchema;
  const saveOk = makeSave({ name: 'СхемаСнежок', th: 2, trophies: 10 });
  saveOk.attackLog = [{ at: Date.now(), stars: 2, type: 'pvp', opponentToken: 'a'.repeat(40), loot: {} }];
  const saveBad = clone(saveOk);
  saveBad.attackLog[0].opponentToken = 123;
  check('save_schema: attackLog.opponentToken (добавочное поле) валидируется и чистится',
    Schema.validate(saveOk) === true &&
    Schema.normalize(saveOk).attackLog[0].opponentToken.length === 40 &&
    Schema.validate(saveBad) === false &&
    cloudModule.saveProblem(saveBad) === 'save_bad_attack_log' &&
    cloudModule.saveProblem(saveOk) === '');
}

async function main() {
  helperTests();
  cloudTests();
  await httpRatingsTests();
  await httpSnowballTests();
  await clientTests();
  time.serverNow = origServerNow;
  events._resetForTests();
  snowball._resetForTests();
  pvp.resetRecentEncountersForTests();
  pvp.resetFallbackPvp();

  console.log('test_ratings_social: ' + ok + ' ok, ' + fail + ' fail');
  if (fail > 0) process.exit(1);
}

main().catch((err) => {
  time.serverNow = origServerNow;
  events._resetForTests();
  snowball._resetForTests();
  console.error(err);
  process.exit(1);
});
