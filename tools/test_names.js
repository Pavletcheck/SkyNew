#!/usr/bin/env node
/* SkyNew — тесты имён игроков: генерация «ИгрокXXXXXXXXXX», запрещённые слова,
 * уникальность (сервер /save/name-check и проверка смены в /save/put),
 * паритет клиентских и серверных правил.
 * Запуск: node tools/test_names.js
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');

const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL:', name, info === undefined ? '' : JSON.stringify(info));
}

const ctx = { console, Math, Date, Number, Object, Array, JSON, String, RegExp, Map, Set, Promise, AbortController, setTimeout, clearTimeout };
ctx.window = ctx;
ctx.crypto = globalThis.crypto;
vm.createContext(ctx);
for (const f of ['js/config.js', 'js/core/names.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const Client = ctx.window.Sky.Names;
const Server = require('../server/names.js');

/* ================= 1. Генерация имени ================= */
{
  const seen = new Set();
  let formatOk = true;
  for (let i = 0; i < 200; i++) {
    const n = Client.randomPlayerName();
    if (!/^Игрок[1-9]\d{9}$/.test(n)) formatOk = false;
    if (n.length < 2 || n.length > 16) formatOk = false;
    seen.add(n);
  }
  ok('генератор: «Игрок» + 10 цифр, первая не 0, длина <= 16', formatOk);
  ok('генератор: значения различаются', seen.size >= 190, { unique: seen.size });
  const fixed = Client.randomPlayerName((function () { let i = 0; return function () { return ((i++ % 10) + 0.05) / 10; }; })());
  ok('генератор: детерминированный rand даёт ожидаемый формат', /^Игрок[1-9]\d{9}$/.test(fixed), fixed);
  ok('серверный генератор: тот же формат', /^Игрок[1-9]\d{9}$/.test(Server.randomPlayerName()));
  ok('сгенерированное имя проходит проверку', Client.validateName(Client.randomPlayerName()).ok);
}

/* ================= 2. Валидация и запрещённые слова ================= */
{
  const good = ['Атлант', 'Атлант-2', 'Игрок8492181203', 'Иван Петров', 'Sky 7', 'Ёжик'];
  ok('допустимые имена принимаются', good.every(n => Client.validateName(n).ok && Server.validateName(n).ok),
    good.map(n => [n, Client.validateName(n), Server.validateName(n)]));
  const badLen = ['', ' А ', 'А'.repeat(17)];
  ok('длина: <2 и >16 отклоняются',
    badLen.every(n => !Client.validateName(n).ok && !Server.validateName(n).ok));
  const badChars = ['<b>Вождь</b>', 'Вождь 😀', 'имя!', 'a_b', 'a@b'];
  ok('символы: HTML/эмодзи/пунктуация отклоняются',
    badChars.every(n => !Client.validateName(n).ok && !Server.validateName(n).ok));
  const bad = ['хуй', 'Х У Й', 'xyй', 'пизда', 'блядь', 'fuck', 'f@ck', 'f u c k', 'шлюха', 'нацист', 'hitler', 'дебил'];
  ok('запрещённые слова отклоняются (клиент и сервер)',
    bad.every(n => {
      const a = Client.validateName(n), b = Server.validateName(n);
      const codes = ['name_forbidden', 'name_chars'];
      return !a.ok && codes.indexOf(a.code) >= 0 && !b.ok && codes.indexOf(b.code) >= 0;
    }), bad.map(n => [n, Client.validateName(n), Server.validateName(n)]));
  ok('нормализация: пробелы обрезаются и схлопываются',
    Client.normalizeName('  Иван   Петров  ') === 'Иван Петров' &&
    Server.normalizeName('  Иван   Петров  ') === 'Иван Петров');
  ok('ключ уникальности: регистр и пробелы не важны',
    Client.nameKey('  Атлант  ') === Client.nameKey('атлант') &&
    Server.nameKey('Ёлка') === Server.nameKey('елка'));
  // паритет списков запрещённых слов
  ok('паритет: списки запрещённых слов совпадают',
    JSON.stringify(Client.FORBIDDEN) === JSON.stringify(Server.FORBIDDEN),
    { client: Client.FORBIDDEN.length, server: Server.FORBIDDEN.length });
}

/* ================= 3. Клиентский checkAvailable (mock fetch) ================= */
(async () => {
  const sent = [];
  ctx.Sky.Cloud = { authPayload: () => ({ player: 'web:' + 'a'.repeat(32), token: 'b'.repeat(64) }) };
  ctx.location = { origin: 'https://skynew.space' };
  ctx.Sky.Config.PAYMENTS = { url: 'https://skynew.space' };
  let reply = { status: 200, json: { ok: true, available: true, name: 'Атлант' } };
  ctx.fetch = async function (url, init) {
    sent.push({ url, body: JSON.parse(init.body) });
    return { status: reply.status, json: async () => reply.json };
  };
  let r = await Client.checkAvailable('  Атлант  ');
  ok('client.checkAvailable: свободное имя → available', r.ok && r.available &&
    sent[0].url === 'https://skynew.space/save/name-check' &&
    sent[0].body.name === 'Атлант' && sent[0].body.player.startsWith('web:'), { r, sent });
  reply = { status: 200, json: { ok: true, available: false, reason: 'name_taken', error: 'Это имя уже занято' } };
  r = await Client.checkAvailable('Атлант');
  ok('client.checkAvailable: занятое имя → ошибка', !r.ok && !r.available && r.code === 'name_taken' && r.error === 'Это имя уже занято', r);
  reply = { status: 200, json: { ok: true, available: false, reason: 'name_forbidden', error: 'Это имя запрещено' } };
  r = await Client.checkAvailable('fuck');
  ok('client.checkAvailable: запрещённое имя отклоняется локально без запроса', !r.ok && r.code === 'name_forbidden', r);
  const before = sent.length;
  ctx.fetch = async function () { throw new Error('offline'); };
  r = await Client.checkAvailable('Атлант');
  ok('client.checkAvailable: сеть недоступна → ошибка, имя не меняем', !r.ok && r.offline && sent.length === before, r);

  /* ================= 4. Сервер: /save/name-check и /save/put ================= */
  const { createPaymentsServer } = require('../server/payments.js');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-names-'));
  const port = await new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
    srv.on('error', reject);
  });
  const server = createPaymentsServer({
    PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir,
    PUBLIC_URL: 'http://127.0.0.1:' + port, ALLOWED_ORIGINS: '*',
    VK_APP_ID: '1', VK_APP_SECRET: 'test-secret'
  });
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  function req(method, urlPath, body) {
    return new Promise((resolve, reject) => {
      const payload = body == null ? null : JSON.stringify(body);
      const r = http.request({
        host: '127.0.0.1', port, method, path: urlPath,
        headers: payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}
      }, (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', c => { raw += c; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(raw); } catch (e) { json = null; }
          resolve({ status: res.statusCode, json, raw });
        });
      });
      r.on('error', reject);
      if (payload) r.write(payload);
      r.end();
    });
  }
  const hex = (n) => crypto.randomBytes(n).toString('hex');
  const crypto = require('node:crypto');
  const a = { player: 'web:' + hex(16), token: hex(32) };
  const b = { player: 'web:' + hex(16), token: hex(32) };
  const c = { player: 'web:' + hex(16), token: hex(32) };
  for (const p of [a, b, c]) {
    const reg = await req('POST', '/save/register', p);
    ok('server: регистрация ' + p.player.slice(0, 12), reg.status === 200 && reg.json.ok === true, reg.json);
  }
  function saveWith(name, rev) {
    return {
      v: 1, name: name, playerId: hex(16), nextUid: 2,
      buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 1 }],
      resources: { gold: 100, elixir: 100, dark: 0, gems: 10 },
      stats: {}, obstacles: [], lastObstacle: 1
    };
  }
  const putA = await req('POST', '/save/put', Object.assign({ rev: 0, save: saveWith('Атлант', 0) }, a));
  ok('server: put с уникальным именем принимается', putA.status === 200 && putA.json.ok === true, putA.json);
  const putB = await req('POST', '/save/put', Object.assign({ rev: 0, save: saveWith('  атлант  ', 0) }, b));
  ok('server: put с занятым именем (регистр/пробелы) отклоняется',
    putB.status === 400 && putB.json && putB.json.error === 'name_taken', { status: putB.status, json: putB.json });
  const putBok = await req('POST', '/save/put', Object.assign({ rev: 0, save: saveWith('Борей', 0) }, b));
  ok('server: put с другим уникальным именем принимается', putBok.status === 200 && putBok.json.ok === true, putBok.json);

  const chkFree = await req('POST', '/save/name-check', Object.assign({ name: 'Новый' }, c));
  ok('server: name-check свободного имени → available', chkFree.status === 200 && chkFree.json.ok &&
    chkFree.json.available === true, chkFree.json);
  const chkTaken = await req('POST', '/save/name-check', Object.assign({ name: 'атлант' }, c));
  ok('server: name-check занятого имени → available:false name_taken',
    chkTaken.status === 200 && chkTaken.json.ok && chkTaken.json.available === false &&
    chkTaken.json.reason === 'name_taken' && chkTaken.json.error === 'Это имя уже занято', chkTaken.json);
  const chkSelf = await req('POST', '/save/name-check', Object.assign({ name: 'АТЛАНТ' }, a));
  ok('server: своё имя не считается занятым', chkSelf.json && chkSelf.json.available === true, chkSelf.json);
  const chkBad = await req('POST', '/save/name-check', Object.assign({ name: 'х у й' }, c));
  ok('server: name-check запрещённого имени → available:false name_forbidden',
    chkBad.status === 200 && chkBad.json.ok && chkBad.json.available === false &&
    chkBad.json.reason === 'name_forbidden', chkBad.json);
  const chkBadLen = await req('POST', '/save/name-check', Object.assign({ name: 'А' }, c));
  ok('server: name-check короткого имени → available:false name_length',
    chkBadLen.json && chkBadLen.json.available === false && chkBadLen.json.reason === 'name_length', chkBadLen.json);
  const chkNoAuth = await req('POST', '/save/name-check', { name: 'Свободно', player: c.player, token: hex(32) });
  ok('server: name-check без верного токена → 403', chkNoAuth.status === 403 && chkNoAuth.json.ok === false, chkNoAuth.json);

  // смена имени в /save/put
  const putDup = await req('POST', '/save/put', Object.assign({ rev: 1, save: saveWith('Борей', 1) }, a));
  ok('server: смена на занятое имя в put отклоняется', putDup.status === 400 &&
    putDup.json && putDup.json.error === 'name_taken', putDup.json);
  const putForbid = await req('POST', '/save/put', Object.assign({ rev: 1, save: saveWith('fuck', 1) }, a));
  ok('server: смена на запрещённое имя в put отклоняется', putForbid.status === 400 &&
    putForbid.json && putForbid.json.error === 'name_forbidden', putForbid.json);
  const putUnique = await req('POST', '/save/put', Object.assign({ rev: 1, save: saveWith('Атлант-2', 1) }, a));
  ok('server: смена на свободное имя в put принимается', putUnique.status === 200 && putUnique.json.ok === true, putUnique.json);
  const getA = await req('POST', '/save/get', a);
  ok('server: имя сохранилось после смены', getA.json && getA.json.ok && getA.json.save.name === 'Атлант-2' && getA.json.rev === 2, getA.json && { name: getA.json.save && getA.json.save.name, rev: getA.json.rev });

  // неизменное легаси-имя с дублем не блокирует синхронизацию
  const cloudDir = path.join(dataDir, 'cloud');
  const store = server.cloud;
  for (const p of [a, b]) {
    const rec = store.peek(p.player);
    const file = path.join(cloudDir, crypto.createHash('sha256').update(p.player).digest('hex') + '.json');
    const full = JSON.parse(fs.readFileSync(file, 'utf8'));
    full.save = saveWith('Вождь', full.rev);
    fs.writeFileSync(file, JSON.stringify(full, null, 2));
  }
  const legA = await req('POST', '/save/put', Object.assign({ rev: 2, save: saveWith('Вождь', 2) }, a));
  ok('server: неизменное легаси-имя (даже с дублем) не блокирует put', legA.status === 200 && legA.json.ok === true, legA.json);

  server.close();
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  console.log('test_names: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(err => {
  console.error(err);
  process.exit(1);
});
