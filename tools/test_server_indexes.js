#!/usr/bin/env node
/* SkyNew — тесты индексов/кэша CloudStore для горячих путей:
 * лидерборд (public/economy), уникальность имён, PvP-пул, инвалидация,
 * внешние изменения файлов, перезапуск и отсутствие полного скана saves().
 *
 * Запуск: node tools/test_server_indexes.js
 */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { CloudStore, sha256 } = require('../server/cloud.js');
const { createPaymentsServer } = require('../server/payments.js');
const { decodeOpponentToken } = require('../server/pvp.js');
const economy = require('../server/economy.js');

const APP_ID = '51234567';
const SECRET = 'indexes-test-secret';

let ok = 0;
let fail = 0;
function check(name, cond, info) {
  if (cond) { ok += 1; return; }
  fail += 1;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}
function hex(bytes) { return crypto.randomBytes(bytes).toString('hex'); }
function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-indexes-')); }
function close(server) { return new Promise((resolve) => { try { server.close(() => resolve()); } catch (e) { resolve(); } }); }
function request(port, method, pathname, body, headers) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
    const req = http.request({
      host: '127.0.0.1', port, method, path: pathname,
      headers: Object.assign(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}, headers || {})
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = raw ? JSON.parse(raw) : null; } catch (e) { json = null; }
        resolve({ status: res.statusCode, json, raw });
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
    name: o.name,
    nextUid: 2,
    buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: o.th || 2, upTo: null, upEnd: null }],
    resources: { gold: 1000, elixir: 500, dark: 100, gems: 10 },
    trophies: o.trophies == null ? 0 : o.trophies,
    xp: o.xp == null ? 0 : o.xp,
    shieldUntil: o.shieldUntil || 0,
    quietUntil: o.quietUntil || 0
  };
}
function makeRecord(player, save, rev) {
  return {
    version: 1, player: player, rev: rev || 1, updated_at: new Date().toISOString(),
    delivered: {}, revoked: {}, save: save
  };
}
async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server.address().port;
}

async function main() {
  /* ================= 1. CloudStore: рейтинг/имена/PvP ================= */
  const dir = tmpDir();
  const cloud = new CloudStore({ dir, reconcileMs: 0 });
  const players = {
    a: { player: 'web:' + hex(16), token: hex(32), name: 'Атлант', th: 5, trophies: 500, xp: 100000 },
    b: { player: 'web:' + hex(16), token: hex(32), name: 'Борей', th: 3, trophies: 300, xp: 200 },
    c: { player: 'web:' + hex(16), token: hex(32), name: 'Вихрь', th: 2, trophies: 100, xp: 0 },
    d: { player: 'vk:777001', name: 'Гроза', th: 4, trophies: 800, xp: 5000 }
  };
  for (const key of ['a', 'b', 'c']) {
    const p = players[key];
    check('register ' + key, cloud.register(p.player, p.token).ok);
    const put = cloud.put(p.player, 0, makeSave(p));
    check('put ' + key, put.ok && put.rev === 1, put);
  }
  check('put vk d', cloud.put(players.d.player, 0, makeSave(players.d)).ok);

  const pubBoard = cloud.getLeaderboard('public', 50);
  check('public leaderboard: сортировка и поля без level',
    pubBoard.players.length === 4 &&
      pubBoard.players.map((p) => p.name).join(',') === 'Гроза,Атлант,Борей,Вихрь' &&
      pubBoard.players.every((p) => !('level' in p) && p.rank >= 1 && p.league) &&
      pubBoard.players[1].trophies === 500 && pubBoard.players[1].xp === 100000,
    pubBoard.players);

  const ecoBoard = cloud.getLeaderboard('economy', 50);
  const ecoLegacy = economy.buildLeaderboard(cloud, 50);
  check('economy leaderboard: level и те же поля/порядок',
    ecoBoard.players.length === 4 &&
      ecoBoard.players[0].name === 'Гроза' &&
      ecoBoard.players[1].name === 'Атлант' &&
      typeof ecoBoard.players[1].level === 'number' &&
      ecoBoard.players[1].level === economy.playerLevel(100000) &&
      ecoLegacy.players.map((p) => p.name + ':' + p.level).join(',') ===
        ecoBoard.players.map((p) => p.name + ':' + p.level).join(','),
    { eco: ecoBoard.players, legacy: ecoLegacy.players });

  check('имя занято другим (регистр/пробелы), своё — свободно',
    cloud.nameTakenByOther(players.c.player, '  атлант ') === true &&
      cloud.nameTakenByOther(players.a.player, 'АТЛАНТ') === false &&
      cloud.nameTakenByOther(players.c.player, 'Свободное') === false);

  const cands = cloud.pvpCandidates();
  check('PvP-пул: лёгкие кандидаты без save',
    cands.length === 4 && cands.every((c) => c.__indexCandidate && !('save' in c)) &&
      cands.find((c) => c.player === players.a.player).th === 5);

  /* Инвалидация после PUT: имя и рейтинг обновляются сразу. */
  const rename = cloud.put(players.a.player, 1, makeSave(Object.assign({}, players.a, { name: 'Сокол', trophies: 900 })));
  check('put rename/trophies ok', rename.ok && rename.rev === 2, rename);
  check('после PUT старое имя свободно, новое занято',
    cloud.nameTakenByOther(players.c.player, 'Атлант') === false &&
      cloud.nameTakenByOther(players.c.player, 'Сокол') === true);
  const afterRename = cloud.getLeaderboard('public', 50);
  check('после PUT рейтинг свежий (кэш инвалидирован)',
    afterRename.players[0].name === 'Сокол' && afterRename.players[0].trophies === 900,
    afterRename.players[0]);

  /* update(): кубки/щит меняются и видны в индексах. */
  const futureShield = Date.now() + 3600 * 1000;
  const upd = cloud.update(players.b.player, function (save) {
    save.trophies = 1200;
    save.shieldUntil = futureShield;
    return { ok: true };
  });
  check('update B trophies/shield', upd.ok, upd);
  check('update отражается в рейтинге и PvP-пуле',
    cloud.getLeaderboard('public', 50).players[0].name === 'Борей' &&
      cloud.pvpCandidates().find((c) => c.player === players.b.player).shieldUntil === futureShield);

  /* Fallback имени: public «Игрок», economy «Вождь» — как раньше. */
  const unnamed = 'web:' + hex(16);
  cloud.put(unnamed, 0, makeSave({ th: 2, trophies: 10, xp: 0 }));
  check('fallback имени public=Игрок, economy=Вождь',
    cloud.getLeaderboard('public', 50).players.some((p) => p.name === 'Игрок') &&
      cloud.getLeaderboard('economy', 50).players.some((p) => p.name === 'Вождь'));

  /* Удаление. */
  const del = cloud.deleteAll(players.a.player);
  check('deleteAll ok', del.ok);
  check('после удаления имени/сейва нет в индексах',
    cloud.nameTakenByOther(players.c.player, 'Сокол') === false &&
      !cloud.getLeaderboard('public', 50).players.some((p) => p.name === 'Сокол') &&
      !cloud.pvpCandidates().some((c) => c.player === players.a.player));

  /* Внешние изменения файлов. */
  const extPlayer = 'web:' + hex(16);
  const extFile = path.join(dir, sha256(extPlayer) + '.json');
  fs.writeFileSync(extFile, JSON.stringify(makeRecord(extPlayer, makeSave({
    name: 'Внешний', th: 2, trophies: 2000, xp: 50
  }), 1)));
  const afterExtAdd = cloud.getLeaderboard('public', 50);
  check('внешний новый файл подхватывается (mtime каталога)',
    afterExtAdd.players[0].name === 'Внешний' && afterExtAdd.players[0].trophies === 2000,
    afterExtAdd.players[0]);
  fs.writeFileSync(extFile, JSON.stringify(makeRecord(extPlayer, makeSave({
    name: 'Внешний2', th: 2, trophies: 2000, xp: 50
  }), 2)));
  check('name-check видит внешнее in-place изменение имени',
    cloud.nameTakenByOther(players.c.player, 'Внешний2') === true &&
      cloud.nameTakenByOther(players.c.player, 'Внешний') === false);
  cloud.refreshIndex();
  check('refreshIndex видит новое имя в рейтинге',
    cloud.getLeaderboard('public', 50).players.some((p) => p.name === 'Внешний2'));

  /* Рестарт. */
  const restarted = new CloudStore({ dir });
  check('после рестарта рейтинг/имена/PvP те же',
    restarted.getLeaderboard('public', 50).players.length === 5 &&
      restarted.nameTakenByOther(players.c.player, 'Внешний2') === true &&
      restarted.nameTakenByOther(players.c.player, 'Сокол') === false &&
      restarted.pvpCandidates().length === 5);

  /* ================= 2. HTTP: лидерборд/economy/name-check/PvP ================= */
  const httpDir = tmpDir();
  const server = createPaymentsServer({
    PORT: '0', HOST: '127.0.0.1', DATA_DIR: httpDir,
    ALLOWED_ORIGINS: '*', VK_APP_ID: APP_ID, VK_APP_SECRET: SECRET
  });
  const port = await listen(server);
  const creds = [];
  for (let i = 0; i < 3; i++) {
    const cred = { player: 'web:' + hex(16), token: hex(32) };
    creds.push(cred);
    await request(port, 'POST', '/save/register', cred);
  }
  const saveA = makeSave({ name: 'Альфа', th: 2, trophies: 400, xp: 1000 });
  const saveB = makeSave({ name: 'Бета', th: 2, trophies: 300, xp: 500 });
  const saveC = makeSave({ name: 'Гамма', th: 3, trophies: 200, xp: 0 });
  await request(port, 'POST', '/save/put', Object.assign({ rev: 0, save: saveA }, creds[0]));
  await request(port, 'POST', '/save/put', Object.assign({ rev: 0, save: saveB }, creds[1]));
  await request(port, 'POST', '/save/put', Object.assign({ rev: 0, save: saveC }, creds[2]));

  /* Прогреваем индекс, затем считаем вызовы saves(). */
  await request(port, 'GET', '/leaderboard');
  const origSaves = server.cloud.saves.bind(server.cloud);
  let savesCalls = 0;
  server.cloud.saves = function () { savesCalls += 1; return origSaves(); };

  const lb1 = await request(port, 'GET', '/leaderboard');
  const lb2 = await request(port, 'GET', '/leaderboard');
  check('HTTP /leaderboard: top-3, порядок, без level',
    lb1.status === 200 && lb1.json.ok &&
      lb1.json.players.map((p) => p.name).join(',') === 'Альфа,Бета,Гамма' &&
      lb1.json.players.every((p) => !('level' in p)) &&
      latDate(lb1.json.updatedAt),
    lb1.json);
  check('HTTP /leaderboard: кэш TTL возвращает тот же updatedAt',
    lb1.json.updatedAt === lb2.json.updatedAt);

  const eco = await request(port, 'GET', '/economy/leaderboard?limit=10');
  check('HTTP /economy/leaderboard: level и порядок',
    eco.status === 200 && eco.json.ok && eco.json.players[0].name === 'Альфа' &&
      eco.json.players[0].level === economy.playerLevel(1000));

  const chk = await request(port, 'POST', '/save/name-check',
    Object.assign({ name: 'бета' }, creds[2]));
  check('HTTP name-check занятого имени', chk.status === 200 && chk.json.available === false &&
    chk.json.reason === 'name_taken');

  const opp = await request(port, 'POST', '/pvp/opponent', creds[0]);
  const oppKey = opp.json && opp.json.opponentToken ? decodeOpponentToken(opp.json.opponentToken, SECRET) : '';
  check('HTTP /pvp/opponent: соперник выбран, не self',
    opp.status === 200 && opp.json.ok && opp.json.opponent &&
      oppKey && oppKey !== creds[0].player &&
      (oppKey === creds[1].player || oppKey === creds[2].player),
    { status: opp.status, oppKey });

  const putRename = await request(port, 'POST', '/save/put', Object.assign({
    rev: 1, save: makeSave({ name: 'Альфа-2', th: 2, trophies: 100, xp: 1000 })
  }, creds[0]));
  check('HTTP PUT меняет имя/кубки', putRename.status === 200 && putRename.json.ok);
  const lb3 = await request(port, 'GET', '/leaderboard');
  check('HTTP /leaderboard сразу после PUT свежий',
    lb3.json.players.some((p) => p.name === 'Альфа-2' && p.trophies === 100) &&
      !lb3.json.players.some((p) => p.name === 'Альфа'));

  /* Щит: исключаем единственного доступного соперника обновлением сейва. */
  const shieldAll = Date.now() + 3600 * 1000;
  await request(port, 'POST', '/save/put', Object.assign({
    rev: 1, save: makeSave({ name: 'Бета', th: 2, trophies: 300, xp: 500, shieldUntil: shieldAll })
  }, creds[1]));
  await request(port, 'POST', '/save/put', Object.assign({
    rev: 1, save: makeSave({ name: 'Гамма', th: 3, trophies: 200, xp: 0, shieldUntil: shieldAll })
  }, creds[2]));
  const oppShielded = await request(port, 'POST', '/pvp/opponent', creds[0]);
  check('HTTP /pvp/opponent: щит исключает соперников после PUT',
    oppShielded.status === 200 && oppShielded.json.ok && oppShielded.json.opponent === null,
    oppShielded.json);

  const delHttp = await request(port, 'POST', '/save/delete', creds[1]);
  check('HTTP delete', delHttp.status === 200 && delHttp.json.ok);
  const lb4 = await request(port, 'GET', '/leaderboard');
  check('HTTP /leaderboard после delete не содержит удалённого',
    !lb4.json.players.some((p) => p.name === 'Бета'));

  check('горячие запросы не вызывают полный скан saves()',
    savesCalls === 0, { savesCalls });

  await close(server);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  try { fs.rmSync(httpDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }

  console.log('test_server_indexes: ' + ok + ' ok, ' + fail + ' fail');
  if (fail > 0) process.exit(1);
}

function latDate(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
