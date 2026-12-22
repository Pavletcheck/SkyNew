/* Кланы: создание/заявки/роли/чат/настройки/рейтинг/сезонные войны/награды/билеты/удаление.
 * node tools/test_clans.js */
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createPaymentsServer } = require('../server/payments.js');
const clans = require('../server/clans.js');
const dailyPrize = require('../server/daily_prize.js');
const plausibilityData = require('../server/plausibility_data.js');

let ok = 0, fail = 0;
function check(name, cond, info) {
  if (cond) { ok++; return; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}
function hex(n) { return crypto.randomBytes(n).toString('hex'); }
function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-clans-')); }
const DAY_MS = 24 * 3600 * 1000;
const T0 = Date.parse('2026-12-21T12:00:00+03:00');
const FORTRESS_CAP = 20;
const TEST_UNITS = (plausibilityData && plausibilityData.units) || {};
const LIGHT_UNIT = Object.keys(TEST_UNITS).find(function (id) {
  const u = TEST_UNITS[id];
  return u && u.kind === 'troop' && (Math.max(1, Math.floor(Number(u.housing) || 1)) === 1);
}) || '';
const MEDIUM_UNIT = Object.keys(TEST_UNITS).find(function (id) {
  const u = TEST_UNITS[id];
  if (!u || u.kind !== 'troop') return false;
  const h = Math.max(1, Math.floor(Number(u.housing) || 1));
  return h >= 2 && h <= 5;
}) || LIGHT_UNIT;
const MEDIUM_HOUSING = MEDIUM_UNIT
  ? Math.max(1, Math.floor(Number(TEST_UNITS[MEDIUM_UNIT].housing) || 1)) : 1;
function fortressOfSave(save) {
  if (!save || !Array.isArray(save.buildings)) return null;
  return save.buildings.find(function (b) {
    return b && (b.type === 'sky_fortress' || b.type === 'clan_castle');
  }) || null;
}
function spoilsOfSave(save) {
  const b = fortressOfSave(save);
  const src = b && b.spoils && typeof b.spoils === 'object' ? b.spoils : {};
  return {
    gold: Math.max(0, Math.floor(Number(src.gold) || 0)),
    elixir: Math.max(0, Math.floor(Number(src.elixir) || 0)),
    dark: Math.max(0, Math.floor(Number(src.dark) || 0)),
    gems: Math.max(0, Math.floor(Number(src.gems) || 0))
  };
}
function garrisonOfSave(save) {
  const b = fortressOfSave(save);
  return b && b.garrison && typeof b.garrison === 'object' ? b.garrison : {};
}
function clanwarLedgerOf(w, p) {
  const rec = w.server.cloud._read(p.player);
  const ledger = rec && rec.economy && rec.economy.ledger ? rec.economy.ledger : {};
  for (const k of Object.keys(ledger)) {
    if (k.indexOf('clanwar:') === 0) return ledger[k];
  }
  return null;
}

function request(port, method, pathname, body, extraHeaders) {
  return new Promise((resolve, reject) => {
    let data = null;
    if (body != null) {
      if (Buffer.isBuffer(body)) data = body;
      else if (typeof body === 'string') data = Buffer.from(body, 'utf8');
      else data = Buffer.from(JSON.stringify(body), 'utf8');
    }
    const headers = Object.assign({}, extraHeaders || {});
    if (data) {
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
      headers['Content-Length'] = data.length;
    }
    const req = http.request({
      host: '127.0.0.1', port, method, path: pathname, headers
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

function mkSave(o) {
  o = o || {};
  const now = Date.now();
  const th = o.th || 4;
  const buildings = [
    { uid: 1, type: 'citadel', x: 20, y: 20, level: th, upTo: null, upEnd: null },
    { uid: 2, type: 'gold_barn', x: 16, y: 16, level: 1, upTo: null, upEnd: null },
    { uid: 3, type: 'ether_storage', x: 24, y: 16, level: 1, upTo: null, upEnd: null },
    { uid: 5, type: 'airship', x: 20, y: 26, level: 1, upTo: null, upEnd: null },
    { uid: 6, type: 'training_yard', x: 12, y: 12, level: 1, upTo: null, upEnd: null },
    { uid: 7, type: 'heroes_hall', x: 26, y: 26, level: 1, upTo: null, upEnd: null },
    { uid: 8, type: 'wall', x: 10, y: 10, level: 1, upTo: null, upEnd: null }
  ];
  /* Небесная крепость открывается только с Цитадели 4. */
  const hasFortress = !o.noFortress && th >= 4;
  if (hasFortress) {
    buildings.push({
      uid: 9, type: 'sky_fortress', x: 30, y: 20, level: 1, upTo: null, upEnd: null,
      spoils: Object.assign({ gold: 0, elixir: 0, dark: 0, gems: 0 }, o.spoils || {}),
      garrison: Object.assign({}, o.garrison || {})
    });
  }
  return {
    v: 1, name: o.name || ('Игрок' + Math.floor(Math.random() * 1e9)),
    playerId: 'p' + now + hex(2), avatar: '', nameSet: true, nameEdits: 0, namePromptDone: false,
    createdAt: now, lastSeen: now, nextUid: hasFortress ? 10 : 9,
    resources: { gold: o.gold == null ? 0 : o.gold, elixir: o.elixir == null ? 0 : o.elixir, dark: o.dark == null ? 0 : o.dark, gems: o.gems == null ? 100 : o.gems },
    xp: 0, xpAwards: {}, builders: 2, lastDaily: 0, lastAd: 0, adDay: '', adCount: 0,
    obstacles: [], lastObstacle: now,
    buildings: buildings,
    army: o.army ? JSON.parse(JSON.stringify(o.army)) : {}, training: [], heroes: {}, spells: {}, spellQueue: [],
    research: o.research ? JSON.parse(JSON.stringify(o.research)) : { levels: {}, spells: { levels: {}, migrated: true }, job: null },
    trophies: o.trophies || 100, attackLog: [], shieldUntil: 0, defenseLog: [],
    lastRaid: now, defenseStars: 0, raidsRepelled: 0, raidSeq: 0, raidPending: false,
    stats: { attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0, collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0, defenses: 0, buildersBought: 0 },
    achievements: {}, gemOrders: {}, presets: [null, null, null], daily: null, dailyOrder: null,
    rewardLedger: {}, dailyPrize: { v: 1, lastDay: '', day: 0 },
    giftStreak: { v: 1, lastDay: '', day: 0, freezeAvailable: true },
    returnGift: { v: 1, active: false, day: '', lastClaimAt: 0, serverActiveAt: 0, base: { collected: 0, troopsTrained: 0, wins: 0 } },
    settings: { sound: true, music: true, quality: 'auto', sfxVolume: 0.55, musicVolume: 0.30, ambientVolume: 0.15 },
    tutorial: 6, tutorialGold: 0, trainingPause: null, pendingBattleLoot: null, lootNotice: null
  };
}

const allDirs = [];
function walkJsonText(dir) {
  let out = '';
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    let st;
    try { st = fs.statSync(full); } catch (e) { continue; }
    if (st.isDirectory()) out += walkJsonText(full);
    else if (/\.json$/.test(name)) {
      try { out += fs.readFileSync(full, 'utf8') + '\n'; } catch (e) { /* ignore */ }
    }
  }
  return out;
}
function allJsonFiles(dir) {
  const res = [];
  if (!fs.existsSync(dir)) return res;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    let st;
    try { st = fs.statSync(full); } catch (e) { continue; }
    if (st.isDirectory()) res.push.apply(res, allJsonFiles(full));
    else if (/\.json$/.test(name)) res.push(full);
  }
  return res;
}

async function startWorld(extraEnv, reuseDir) {
  const dir = reuseDir || tmpDir();
  if (!reuseDir) allDirs.push(dir);
  const env = Object.assign({
    PORT: '0', HOST: '127.0.0.1', DATA_DIR: dir,
    VK_APP_ID: '51234567', VK_APP_SECRET: 'clan-test-secret',
    TELEGRAM_BOT_TOKEN: '', ALLOWED_ORIGINS: '*',
    ANALYTICS_DISABLED: '1', MIN_FREE_MB: '0'
  }, extraEnv || {});
  env.DATA_DIR = dir;
  const server = createPaymentsServer(env);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  /* Уникальный IP на запрос, чтобы функциональные сценарии не упирались
     в общий rate-limit /clan/* (120/мин на IP). */
  let ipCounter = (parseInt(hex(3), 16) & 0xFFFFFF) + 1;
  const req = (method, pathname, body, headers) => {
    ipCounter = (ipCounter + 1) & 0xFFFFFF;
    const ip = '10.' + ((ipCounter >> 16) & 255) + '.' + ((ipCounter >> 8) & 255) + '.' + (ipCounter & 255);
    return request(port, method, pathname, body, Object.assign({ 'x-real-ip': ip }, headers || {}));
  };

  const w = {
    dir, server, port, base: 'http://127.0.0.1:' + port, req,
    async close() { await new Promise((resolve) => server.close(resolve)); },
    async restart(extra) {
      await w.close();
      const nw = await startWorld(extra || {}, dir);
      return nw;
    },
    async mkPlayer(name, o) {
      const player = 'web:' + hex(16);
      const token = hex(32);
      let r = await req('POST', '/save/register', { player, token });
      if (r.status !== 200) throw new Error('register ' + r.status + ' ' + r.raw);
      r = await req('POST', '/save/put', { player, token, rev: 0, save: mkSave(Object.assign({ name }, o || {})) });
      if (r.status !== 200) throw new Error('put ' + r.status + ' ' + r.raw);
      return { player, token, name, rev: r.json.rev };
    },
    async saveOf(p) {
      const r = await req('POST', '/save/get', { player: p.player, token: p.token });
      return r.json;
    },
    async setSave(p, save) {
      const g = await w.saveOf(p);
      const r = await req('POST', '/save/put', { player: p.player, token: p.token, rev: g.rev, save });
      if (r.status !== 200) throw new Error('setSave ' + r.status + ' ' + r.raw);
      p.rev = r.json.rev;
      return g;
    },
    auth(p) { return { player: p.player, token: p.token }; },
    async api(p, pathname, body) {
      return req('POST', '/clan/' + pathname, Object.assign(w.auth(p), body || {}));
    },
    async state(p) { return w.api(p, 'state'); },
    async createClan(p, name, tag, description) {
      const r = await w.api(p, 'create', { name, tag, description: description || '' });
      return r;
    },
    async joinByApply(leader, clanId, p, message) {
      const ap = await w.api(p, 'apply', { clanId, message: message || '' });
      if (!ap.json || ap.json.ok !== true) throw new Error('apply failed ' + ap.status + ' ' + ap.raw);
      const ac = await w.api(leader, 'accept', { applicationId: ap.json.applicationId });
      if (!ac.json || ac.json.ok !== true) throw new Error('accept failed ' + ac.status + ' ' + ac.raw);
      return ap.json.applicationId;
    }
  };
  return w;
}

function isErr(r, code, statuses) {
  if (!r || !r.json || r.json.ok !== false || r.json.error !== code) return false;
  if (statuses && statuses.length) return statuses.indexOf(r.status) >= 0;
  return r.status >= 400;
}
function isErrAny(r, codes, statuses) {
  if (!r || !r.json || r.json.ok !== false || codes.indexOf(r.json.error) < 0) return false;
  if (statuses && statuses.length) return statuses.indexOf(r.status) >= 0;
  return r.status >= 400;
}
function isTicketId(v) { return typeof v === 'string' && v.indexOf('t_') === 0 && v.length >= 6; }

/* Обёртка атаки: получает билет через war/target (если сервер ещё не вернул ошибку)
 * и отправляет war/result с ticketId. Возвращает ответ target или result. */
async function attack(w, p, mirrorId, attackId, stars) {
  const target = await w.api(p, 'war/target', { mirrorId });
  if (!target.json || target.json.ok !== true) return target;
  const ticketId = target.json.ticketId ||
    (target.json.mirror && target.json.mirror.ticketId) || '';
  return w.api(p, 'war/result', { mirrorId, attackId, stars, ticketId });
}
async function startClanWithMembers(w, setup, memberNames, leaderName) {
  const leader = await w.mkPlayer(leaderName, { gems: 60, th: 4 });
  const c = await w.createClan(leader, setup.name, setup.tag, setup.desc || '');
  if (!c.json || c.json.ok !== true) throw new Error('create clan failed ' + c.status + ' ' + c.raw);
  const clanId = c.json.clanId;
  const members = [];
  for (const nm of memberNames) {
    const p = await w.mkPlayer(nm, { gems: 100, th: 4 });
    await w.joinByApply(leader, clanId, p);
    members.push(p);
  }
  return { leader, clanId, members };
}

(async function main() {
  try {

  /* ================================================================== */
  /* 1. Авторизация, валидация, создание, HTTP-защита                   */
  /* ================================================================== */
  {
    const w = await startWorld();
    clans._setNow(T0);
    const A = await w.mkPlayer('Альфа', { gems: 60, th: 4 });
    const B = await w.mkPlayer('Браво', { gems: 100, th: 5 });
    const low = await w.mkPlayer('Новичок', { gems: 100, th: 3 });
    const poor = await w.mkPlayer('Бедный', { gems: 20, th: 4 });

    const r0 = await request(w.port, 'POST', '/clan/state', {});
    check('клановый API требует авторизацию', r0.status === 403 && r0.json && r0.json.ok === false, r0.status);
    const vkBad = await request(w.port, 'POST', '/clan/state', {
      vk_app_id: '51234567', vk_user_id: '42', vk_platform: 'web', sign: 'bad-sign'
    });
    check('VK-авторизация клана: неверная подпись -> 403 bad_sign',
      vkBad.status === 403 && vkBad.json && vkBad.json.ok === false && vkBad.json.error === 'bad_sign', vkBad.json);
    const tgNo = await request(w.port, 'POST', '/clan/state', { tg: { initData: 'query_id=1' } });
    check('TG-авторизация клана без токена бота -> 503 not_configured',
      tgNo.status === 503 && tgNo.json && tgNo.json.ok === false && tgNo.json.error === 'not_configured', tgNo.json);

    const getState = await request(w.port, 'GET', '/clan/state');
    check('GET /clan/state -> 405 method_not_allowed',
      getState.status === 405 && getState.json && getState.json.error === 'method_not_allowed', getState.json);
    const postList = await request(w.port, 'POST', '/clan/list', {});
    check('POST /clan/list -> 405 method_not_allowed',
      postList.status === 405 && postList.json && postList.json.error === 'method_not_allowed', postList.json);
    const badJson = await request(w.port, 'POST', '/clan/state', '{"player":');
    check('битый JSON в /clan/state -> 400 bad_json',
      badJson.status === 400 && badJson.json && badJson.json.error === 'bad_json', badJson.json);
    const arrJson = await request(w.port, 'POST', '/clan/state', '[1,2,3]');
    check('массив вместо объекта в /clan/state -> 400 bad_json',
      arrJson.status === 400 && arrJson.json && arrJson.json.error === 'bad_json', arrJson.json);
    let bigRes = null;
    try {
      bigRes = await w.req('POST', '/clan/state',
        JSON.stringify({ player: 'web:' + hex(16), pad: 'x'.repeat(20000) }));
    } catch (e) { bigRes = { status: 0, json: null, error: String(e && e.message || e) }; }
    check('слишком большое тело /clan/state -> 413 too_large (или соединение закрыто)',
      bigRes && ((bigRes.status === 413 && bigRes.json && bigRes.json.error === 'too_large') ||
        (bigRes.status === 0 && /hang up|ECONNRESET|socket/i.test(bigRes.error || ''))),
      bigRes && (bigRes.json || bigRes.error));

    const rLow = await w.api(low, 'create', { name: 'Низкая Цитадель', tag: 'LOW' });
    check('создание клана: нужна Цитадель 4', rLow.status === 400 && rLow.json.error === 'need_citadel', rLow.json);
    const rPoor = await w.api(poor, 'create', { name: 'Без Алмазов', tag: 'P0OR' });
    check('создание клана: нужно 50 алмазов', rPoor.status === 400 && rPoor.json.error === 'need_gems', rPoor.json);
    const rBad = await w.api(B, 'create', { name: 'a', tag: 'X' });
    check('создание: невалидное имя/тег отклоняется', rBad.status === 400, rBad.json);
    const rLink = await w.api(B, 'create', { name: 'Клан http://vk.com', tag: 'SKY2' });
    check('создание: ссылки/запрещённые имена отклоняются', rLink.status === 400, rLink.json);
    const rTag = await w.api(B, 'create', { name: 'Норм Клан', tag: 'ADM' });
    check('создание: зарезервированный тег отклоняется', rTag.status === 400 && rTag.json.error === 'tag_reserved', rTag.json);

    const r = await w.createClan(A, 'Небесные Волки', 'WOLF', 'Дружный клан');
    check('создание клана успешно', r.status === 200 && r.json.ok === true && !!r.json.clanId, r.json);
    const clanAId = r.json.clanId;
    const s = await w.saveOf(A);
    check('за создание списано 50 алмазов (60 -> 10)', s.save.resources.gems === 10, s.save.resources.gems);
    check('лидер созданного клана — создатель, роль leader',
      r.json.state && r.json.state.clan && r.json.state.clan.members.length === 1 &&
      r.json.state.role === 'leader' && r.json.state.clan.members[0].role === 'leader',
      r.json.state && r.json.state.role);
    check('публичный ответ не содержит player-ключей',
      r.raw.indexOf('web:') < 0 && r.raw.indexOf(A.player) < 0 && r.raw.indexOf(A.token) < 0);
    const dup = await w.api(B, 'create', { name: 'Небесные Волки', tag: 'WOLF2' });
    check('дубликат названия клана отклоняется', dup.status === 409 && dup.json.error === 'name_taken', dup.json);
    const dupTag = await w.api(B, 'create', { name: 'Другие Волки', tag: 'WOLF' });
    check('дубликат тега клана отклоняется', dupTag.status === 409 && dupTag.json.error === 'tag_taken', dupTag.json);

    /* rate limit 120/мин на /clan/* */
    let lastRate = null;
    for (let i = 0; i < 125; i++) {
      lastRate = await request(w.port, 'GET', '/clan/list?q=x', null, { 'x-real-ip': '10.250.250.1' });
    }
    check('rate limit /clan/* -> 429 rate_limited',
      lastRate && lastRate.status === 429 && lastRate.json && lastRate.json.error === 'rate_limited',
      lastRate && { status: lastRate.status, json: lastRate.json });
    void clanAId;
    await w.close();
  }

  /* ================================================================== */
  /* 2. Роли, права, лимит офицеров, передача, disband                  */
  /* ================================================================== */
  {
    const w = await startWorld();
    clans._setNow(T0);
    const L = await w.mkPlayer('ЛидерРолей', { gems: 100, th: 4 });
    const r = await w.createClan(L, 'Клан Ролей', 'ROLE', 'Проверка прав');
    check('клан для проверки ролей создан', r.status === 200 && r.json.ok && r.json.clanId, r.json);
    const clanId = r.json.clanId;
    const members = [];
    for (let i = 0; i < 14; i++) {
      const p = await w.mkPlayer('Роль' + i, { gems: 100, th: 4 });
      await w.joinByApply(L, clanId, p);
      members.push(p);
    }
    const st = await w.state(L);
    const idByName = {};
    for (const m of st.json.clan.members) idByName[m.name] = m.id;
    const ids = members.map(p => idByName[p.name]);
    check('лидер и 14 участников в клане', st.json.clan.members.length === 15, st.json.clan.members.length);

    const AppP = await w.mkPlayer('Заявитель', { gems: 100, th: 4 });
    const apRes = await w.api(AppP, 'apply', { clanId, message: 'Хочу в клан' });
    check('заявка от кандидата создана', apRes.status === 200 && apRes.json.ok, apRes.json);
    const appId = apRes.json.applicationId;
    const M0 = members[0], M1 = members[1];

    /* member не может управлять кланом */
    const mInvite = await w.api(M0, 'invite', { name: AppP.name });
    const mAccept = await w.api(M0, 'accept', { applicationId: appId });
    const mReject = await w.api(M0, 'reject', { applicationId: appId });
    const mRole = await w.api(M0, 'role', { memberId: ids[1], role: 'officer' });
    const mKick = await w.api(M0, 'kick', { memberId: ids[1] });
    const mTransfer = await w.api(M0, 'transfer', { memberId: ids[1] });
    const mDisband = await w.api(M0, 'disband', {});
    const mSettings = await w.api(M0, 'settings', { description: 'Взлом' });
    check('member: не может invite', isErr(mInvite, 'not_officer', [403]), mInvite.json);
    check('member: не может accept заявку', isErr(mAccept, 'not_officer', [403]), mAccept.json);
    check('member: не может reject заявку', isErr(mReject, 'not_officer', [403]), mReject.json);
    check('member: не может менять роли', isErr(mRole, 'not_leader', [403]), mRole.json);
    check('member: не может kick', isErr(mKick, 'not_officer', [403]), mKick.json);
    check('member: не может transfer', isErr(mTransfer, 'not_leader', [403]), mTransfer.json);
    check('member: не может disband', isErr(mDisband, 'not_leader', [403]), mDisband.json);
    check('member: не может settings', isErr(mSettings, 'not_officer', [403]), mSettings.json);

    const leaderLeave = await w.api(L, 'leave', {});
    check('лидер не может выйти (leader_cannot_leave)',
      isErr(leaderLeave, 'leader_cannot_leave', [403]), leaderLeave.json);

    /* офицер: может принимать/отклонять/приглашать/кикать member, не может роль/чужого офицера */
    const promote0 = await w.api(L, 'role', { memberId: ids[0], role: 'officer' });
    check('лидер назначает офицера', promote0.status === 200 && promote0.json.ok, promote0.json);
    const offReject = await w.api(M0, 'reject', { applicationId: appId });
    check('офицер может отклонить заявку', offReject.status === 200 && offReject.json.ok, offReject.json);
    const reapply = await w.api(AppP, 'apply', { clanId, message: 'Ещё раз' });
    check('после отклонения можно подать заявку снова', reapply.status === 200 && reapply.json.ok, reapply.json);
    const offAccept = await w.api(M0, 'accept', { applicationId: reapply.json.applicationId });
    check('офицер может принять заявку', offAccept.status === 200 && offAccept.json.ok, offAccept.json);

    const Outsider = await w.mkPlayer('Приглашаемый', { gems: 100, th: 4 });
    const offInvite = await w.api(M0, 'invite', { name: Outsider.name });
    check('офицер может пригласить игрока', offInvite.status === 200 && offInvite.json.ok && !!offInvite.json.inviteId, offInvite.json);

    const promote1 = await w.api(L, 'role', { memberId: ids[1], role: 'officer' });
    check('лидер назначает второго офицера', promote1.status === 200 && promote1.json.ok, promote1.json);
    const offKickOfficer = await w.api(M0, 'kick', { memberId: ids[1] });
    check('офицер не может исключить другого офицера', offKickOfficer.status === 403 && offKickOfficer.json.ok === false, offKickOfficer.json);
    const offKickLeader = await w.api(M0, 'kick', { memberId: st.json.clan.members.find(m => m.role === 'leader').id });
    check('офицер не может исключить лидера', offKickLeader.status === 403, offKickLeader.json);
    const offRole = await w.api(M0, 'role', { memberId: ids[2], role: 'officer' });
    check('офицер не может менять роли', isErr(offRole, 'not_leader', [403]), offRole.json);

    const stApp = await w.state(L);
    const appMember = stApp.json.clan.members.find(m => m.name === AppP.name);
    const offKick = await w.api(M0, 'kick', { memberId: appMember.id });
    check('офицер может исключить обычного участника', offKick.status === 200 && offKick.json.ok, offKick.json);

    const offSettingsName = await w.api(M0, 'settings', { name: 'Нельзя Имя', description: 'Нельзя Описание' });
    const stAfterOff = await w.state(L);
    check('офицер не может менять name/tag (и описание атомарно не меняется)',
      offSettingsName.status === 403 && offSettingsName.json.ok === false &&
      stAfterOff.json.clan.name === 'Клан Ролей' && stAfterOff.json.clan.description === 'Проверка прав',
      { res: offSettingsName.json, clan: stAfterOff.json.clan });
    const offSettingsDesc = await w.api(M0, 'settings', { description: 'Описание офицера' });
    check('офицер может менять только описание', offSettingsDesc.status === 200 && offSettingsDesc.json.ok, offSettingsDesc.json);

    /* понижение офицера */
    const demote0 = await w.api(L, 'role', { memberId: ids[0], role: 'member' });
    check('лидер понижает офицера до member', demote0.status === 200 && demote0.json.ok, demote0.json);
    const stDemoted = await w.state(M0);
    const demotedInvite = await w.api(M0, 'invite', { name: Outsider.name });
    check('пониженный офицер теряет права (not_officer)',
      stDemoted.json.role === 'member' && isErr(demotedInvite, 'not_officer', [403]),
      { role: stDemoted.json.role, res: demotedInvite.json });

    /* лимит офицеров: не больше 12 */
    let promoteFails = 0;
    for (let i = 2; i <= 12; i++) {
      const pr = await w.api(L, 'role', { memberId: ids[i], role: 'officer' });
      if (!(pr.status === 200 && pr.json.ok)) promoteFails++;
    }
    check('лидер может назначить до 12 офицеров', promoteFails === 0, promoteFails);
    const overOfficer = await w.api(L, 'role', { memberId: ids[13], role: 'officer' });
    check('лимит офицеров 12: 13-й получает officers_full',
      isErr(overOfficer, 'officers_full', [409]), overOfficer.json);
    const demote12 = await w.api(L, 'role', { memberId: ids[12], role: 'member' });
    const promote13 = await w.api(L, 'role', { memberId: ids[13], role: 'officer' });
    check('после понижения одного офицера можно назначить другого',
      demote12.status === 200 && demote12.json.ok && promote13.status === 200 && promote13.json.ok,
      { demote12: demote12.json, promote13: promote13.json });

    /* передача лидерства и disband (файл удалён) */
    const transfer = await w.api(L, 'transfer', { memberId: ids[1] });
    check('лидер передаёт лидерство', transfer.status === 200 && transfer.json.ok, transfer.json);
    const stL = await w.state(L);
    const stNewLeader = await w.state(M1);
    check('после передачи: новый лидер leader, бывший — officer',
      stNewLeader.json.role === 'leader' && stL.json.role === 'officer',
      { old: stL.json.role, fresh: stNewLeader.json.role });
    const newLeaderLeave = await w.api(M1, 'leave', {});
    check('новый лидер тоже не может leave', isErr(newLeaderLeave, 'leader_cannot_leave', [403]), newLeaderLeave.json);
    const clanFile = path.join(w.dir, 'clans', 'clans', clanId + '.json');
    check('файл клана существует до disband', fs.existsSync(clanFile));
    const disband = await w.api(M1, 'disband', {});
    check('лидер распускает клан', disband.status === 200 && disband.json.ok, disband.json);
    check('disband удаляет файл клана', !fs.existsSync(clanFile), clanFile);
    const stAfterDisband = await w.state(M1);
    const stAfterDisband2 = await w.state(L);
    check('после disband участники больше не в клане',
      stAfterDisband.json.clan === null && stAfterDisband2.json.clan === null,
      { a: stAfterDisband.json.clan, b: stAfterDisband2.json.clan });
    const list = await request(w.port, 'GET', '/clan/list?q=' + encodeURIComponent('Клан Ролей'));
    check('распущенный клан исчез из поиска', list.status === 200 && list.json.clans.length === 0, list.json);
    await w.close();
  }

  /* ================================================================== */
  /* 3. Заявки, приглашения, лимиты, кулдаун, чистка при вступлении     */
  /* ================================================================== */
  {
    const w = await startWorld();
    clans._setNow(T0);
    const LA = await w.mkPlayer('ЛидА', { gems: 100, th: 4 });
    const LB = await w.mkPlayer('ЛидБ', { gems: 100, th: 4 });
    const LC = await w.mkPlayer('ЛидВ', { gems: 100, th: 4 });
    const LD = await w.mkPlayer('ЛидГ', { gems: 100, th: 4 });
    const cA = (await w.createClan(LA, 'Клан Заявок', 'APP1')).json.clanId;
    const cB = (await w.createClan(LB, 'Клан Приглашений', 'APP2')).json.clanId;
    const cC = (await w.createClan(LC, 'Клан Старый', 'APP3')).json.clanId;
    const cD = (await w.createClan(LD, 'Клан Четвёртый', 'APP4')).json.clanId;
    check('4 клана для проверки заявок созданы', !!(cA && cB && cC && cD));

    const P1 = await w.mkPlayer('Кандидат1', { gems: 100, th: 4 });
    const ap1 = await w.api(P1, 'apply', { clanId: cA, message: 'Хочу в клан' });
    check('заявка с сообщением отправляется', ap1.status === 200 && ap1.json.ok, ap1.json);
    const stA1 = await w.state(LA);
    check('лидер видит заявку с сообщением и именем',
      stA1.json.applications.length === 1 && stA1.json.applications[0].message === 'Хочу в клан' &&
      stA1.json.applications[0].name === P1.name, stA1.json.applications);
    const stP1 = await w.state(P1);
    check('обычный игрок не видит заявки клана (не участник)',
      stP1.json.applications.length === 0 && stP1.json.clan === null, stP1.json);
    const apDup = await w.api(P1, 'apply', { clanId: cA, message: 'ещё раз' });
    check('повторная заявка в тот же клан отклоняется', isErr(apDup, 'already_applied', [409]), apDup.json);
    const rej1 = await w.api(LA, 'reject', { applicationId: ap1.json.applicationId });
    check('лидер отклоняет заявку', rej1.status === 200 && rej1.json.ok, rej1.json);
    const rej1Again = await w.api(LA, 'reject', { applicationId: ap1.json.applicationId });
    check('повторный reject -> application_not_found',
      isErr(rej1Again, 'application_not_found', [404, 409]), rej1Again.json);
    const stAClean = await w.state(LA);
    check('отклонённая заявка исчезла', stAClean.json.applications.length === 0, stAClean.json.applications);

    const P5 = await w.mkPlayer('Кандидат5', { gems: 100, th: 4 });
    const apLong = await w.api(P5, 'apply', { clanId: cA, message: 'Я'.repeat(141) });
    check('слишком длинное сообщение заявки -> bad_application',
      isErr(apLong, 'bad_application', [400]), apLong.json);
    const apLink = await w.api(P5, 'apply', { clanId: cA, message: 'пиши http://vk.com/x' });
    check('ссылка в сообщении заявки -> bad_application',
      isErr(apLink, 'bad_application', [400]), apLink.json);
    const apEmpty = await w.api(P5, 'apply', { clanId: cA });
    check('заявка без сообщения допустима', apEmpty.status === 200 && apEmpty.json.ok, apEmpty.json);
    await w.api(LA, 'reject', { applicationId: apEmpty.json.applicationId });

    /* лимит 3 активных заявок от игрока */
    const P2 = await w.mkPlayer('Кандидат2', { gems: 100, th: 4 });
    const a2A = await w.api(P2, 'apply', { clanId: cA });
    const a2B = await w.api(P2, 'apply', { clanId: cB });
    const a2C = await w.api(P2, 'apply', { clanId: cC });
    check('игрок подаёт 3 заявки в разные кланы', a2A.json.ok && a2B.json.ok && a2C.json.ok,
      { a: a2A.json, b: a2B.json, c: a2C.json });
    const a2D = await w.api(P2, 'apply', { clanId: cD });
    check('4-я заявка -> too_many_applications',
      isErr(a2D, 'too_many_applications', [409]), a2D.json);
    await w.api(LA, 'reject', { applicationId: a2A.json.applicationId });
    const a2D2 = await w.api(P2, 'apply', { clanId: cD });
    check('после отклонения одной заявки лимит освобождается', a2D2.status === 200 && a2D2.json.ok, a2D2.json);

    /* лимит 50 заявок на клан */
    const LE = await w.mkPlayer('ЛидЁ', { gems: 100, th: 4 });
    const cE = (await w.createClan(LE, 'Клан Полный', 'APP5')).json.clanId;
    let applyOk = 0;
    for (let i = 0; i < 50; i++) {
      const px = await w.mkPlayer('Лим' + i, { gems: 100, th: 4 });
      const ar = await w.api(px, 'apply', { clanId: cE });
      if (ar.status === 200 && ar.json.ok) applyOk++;
    }
    const P51 = await w.mkPlayer('Лим51', { gems: 100, th: 4 });
    const a51 = await w.api(P51, 'apply', { clanId: cE });
    check('лимит 50 заявок на клан: 50 приняты, 51-я -> applications_full',
      applyOk === 50 && isErr(a51, 'applications_full', [409]), { applyOk, res: a51.json });

    /* приглашения: decline, повтор, already_invited */
    const P3 = await w.mkPlayer('Кандидат3', { gems: 100, th: 4 });
    const inv1 = await w.api(LA, 'invite', { name: P3.name });
    check('лидер приглашает игрока по имени', inv1.status === 200 && inv1.json.ok && !!inv1.json.inviteId, inv1.json);
    const inv1Dup = await w.api(LA, 'invite', { name: P3.name });
    check('повторное приглашение -> already_invited', isErr(inv1Dup, 'already_invited', [409]), inv1Dup.json);
    const stInvite = await w.state(P3);
    check('приглашённый видит приглашение в клан',
      stInvite.json.clan === null && stInvite.json.invites.length === 1 &&
      stInvite.json.invites[0].clan.tag === 'APP1' && stInvite.raw.indexOf(P3.player) < 0,
      stInvite.json.invites);
    const dec1 = await w.api(P3, 'invite-decline', { inviteId: inv1.json.inviteId });
    check('игрок отклоняет приглашение', dec1.status === 200 && dec1.json.ok, dec1.json);
    const stDeclined = await w.state(P3);
    check('после decline приглашение исчезло', stDeclined.json.invites.length === 0, stDeclined.json.invites);
    const accDeclined = await w.api(P3, 'invite-accept', { inviteId: inv1.json.inviteId });
    check('принятие отклонённого приглашения -> invite_not_found',
      isErr(accDeclined, 'invite_not_found', [404, 409]), accDeclined.json);

    /* чистка заявок и приглашений при вступлении по приглашению */
    const invP3A = await w.api(LA, 'invite', { name: P3.name });
    const invP3B = await w.api(LB, 'invite', { name: P3.name });
    const appP3C = await w.api(P3, 'apply', { clanId: cC, message: 'старая заявка' });
    check('повторное приглашение после decline разрешено', invP3A.json.ok && invP3B.json.ok && appP3C.json.ok,
      { a: invP3A.json, b: invP3B.json, c: appP3C.json });
    const accP3A = await w.api(P3, 'invite-accept', { inviteId: invP3A.json.inviteId });
    check('принятие приглашения вступает в клан', accP3A.status === 200 && accP3A.json.ok, accP3A.json);
    const stP3In = await w.state(P3);
    const stCApps = await w.state(LC);
    check('при вступлении по приглашению чистятся другие приглашения и заявки',
      stP3In.json.clan && stP3In.json.clan.tag === 'APP1' && stP3In.json.invites.length === 0 &&
      !stCApps.json.applications.some(a => a.name === P3.name),
      { invites: stP3In.json.invites, apps: stCApps.json.applications.map(a => a.name) });
    const oldInviteAccept = await w.api(P3, 'invite-accept', { inviteId: invP3B.json.inviteId });
    check('старое приглашение из другого клана больше не принимается',
      oldInviteAccept.status !== 200 && oldInviteAccept.json.ok === false, oldInviteAccept.json);
    const oldAppAccept = await w.api(LC, 'accept', { applicationId: appP3C.json.applicationId });
    check('старая заявка из другого клана больше не принимается',
      oldAppAccept.status !== 200 && oldAppAccept.json.ok === false, oldAppAccept.json);

    /* выход из клана + кулдаун 24ч, обход через invite-accept/старую заявку */
    const leaveP3 = await w.api(P3, 'leave', {});
    check('member может выйти из клана', leaveP3.status === 200 && leaveP3.json.ok, leaveP3.json);
    const stP3Out = await w.state(P3);
    check('после выхода игрок вне клана, кулдаун выставлен',
      stP3Out.json.clan === null && stP3Out.json.cooldownUntil >= T0 + DAY_MS, stP3Out.json.cooldownUntil);
    const applyDuringCd = await w.api(P3, 'apply', { clanId: cB });
    check('заявка во время кулдауна -> cooldown', isErr(applyDuringCd, 'cooldown', [409]), applyDuringCd.json);
    const createDuringCd = await w.createClan(P3, 'Свой Клан', 'OWN1');
    check('создание клана во время кулдауна -> cooldown', isErr(createDuringCd, 'cooldown', [409]), createDuringCd.json);

    const invCd = await w.api(LB, 'invite', { name: P3.name });
    if (invCd.status === 200 && invCd.json.ok) {
      const accCd = await w.api(P3, 'invite-accept', { inviteId: invCd.json.inviteId });
      check('обход кулдауна через invite-accept отклоняется',
        isErr(accCd, 'cooldown', [409]), accCd.json);
    } else {
      check('обход кулдауна через invite-accept отклоняется (приглашение заблокировано)',
        invCd.json && invCd.json.ok === false && invCd.json.error === 'cooldown', invCd.json);
    }
    const stP3AfterBypass = await w.state(P3);
    check('после попытки обхода кулдауна игрок всё ещё вне клана', stP3AfterBypass.json.clan === null, stP3AfterBypass.json.clan);

    const accOldDuringCd = await w.api(LC, 'accept', { applicationId: appP3C.json.applicationId });
    check('обход кулдауна через старую заявку отклоняется',
      accOldDuringCd.status !== 200 && accOldDuringCd.json.ok === false &&
      ['cooldown', 'application_not_found'].indexOf(accOldDuringCd.json.error) >= 0, accOldDuringCd.json);
    const stP3StillOut = await w.state(P3);
    check('старая заявка не вернула игрока в клан в обход кулдауна', stP3StillOut.json.clan === null, stP3StillOut.json.clan);

    clans._setNow(T0 + DAY_MS + 5000);
    const applyAfterCd = await w.api(P3, 'apply', { clanId: cB });
    check('после 24ч кулдаун проходит, заявка снова доступна',
      applyAfterCd.status === 200 && applyAfterCd.json.ok, applyAfterCd.json);
    await w.api(LB, 'reject', { applicationId: applyAfterCd.json.applicationId });

    /* kick + кулдаун + чистка приглашений/заявок при accept */
    const P4 = await w.mkPlayer('Кандидат4', { gems: 100, th: 4 });
    const invP4B = await w.api(LB, 'invite', { name: P4.name });
    const appP4C = await w.api(P4, 'apply', { clanId: cC });
    const appP4A = await w.api(P4, 'apply', { clanId: cA });
    check('приглашение/заявки P4 созданы', invP4B.json.ok && appP4C.json.ok && appP4A.json.ok,
      { inv: invP4B.json, c: appP4C.json, a: appP4A.json });
    const accP4A = await w.api(LA, 'accept', { applicationId: appP4A.json.applicationId });
    check('лидер принимает заявку P4', accP4A.status === 200 && accP4A.json.ok, accP4A.json);
    const stP4In = await w.state(P4);
    const stCApps2 = await w.state(LC);
    check('при вступлении по заявке чистятся приглашения и другие заявки',
      stP4In.json.clan && stP4In.json.clan.tag === 'APP1' && stP4In.json.invites.length === 0 &&
      !stCApps2.json.applications.some(a => a.name === P4.name),
      { invites: stP4In.json.invites });
    const invP4Try = await w.api(P4, 'invite-accept', { inviteId: invP4B.json.inviteId });
    check('приглашение из другого клана удалено при вступлении',
      invP4Try.status !== 200 && invP4Try.json.ok === false, invP4Try.json);
    const stAForKick = await w.state(LA);
    const p4member = stAForKick.json.clan.members.find(m => m.name === P4.name);
    const kickP4 = await w.api(LA, 'kick', { memberId: p4member.id });
    check('лидер исключает участника', kickP4.status === 200 && kickP4.json.ok, kickP4.json);
    const appP4DuringCd = await w.api(P4, 'apply', { clanId: cB });
    check('после kick действует кулдаун', isErr(appP4DuringCd, 'cooldown', [409]), appP4DuringCd.json);
    const accOldP4 = await w.api(LC, 'accept', { applicationId: appP4C.json.applicationId });
    check('старая заявка P4 после kick не принимается',
      accOldP4.status !== 200 && accOldP4.json.ok === false, accOldP4.json);
    await w.close();
  }

  /* ================================================================== */
  /* 4. Чат и настройки клана                                           */
  /* ================================================================== */
  {
    const w = await startWorld();
    let now = T0;
    clans._setNow(now);
    const L = await w.mkPlayer('ЛидерЧата', { gems: 100, th: 4 });
    const O = await w.mkPlayer('ОфицерЧата', { gems: 100, th: 4 });
    const M = await w.mkPlayer('БоецЧата', { gems: 100, th: 4 });
    const OUT = await w.mkPlayer('ЧужойЧат', { gems: 100, th: 4 });
    const cr = await w.createClan(L, 'Клан Чата', 'CHAT', 'Дружный клан');
    const cid = cr.json.clanId;
    await w.joinByApply(L, cid, O);
    await w.joinByApply(L, cid, M);
    const st0 = await w.state(L);
    const oId = st0.json.clan.members.find(m => m.name === O.name).id;
    await w.api(L, 'role', { memberId: oId, role: 'officer' });
    const advance = (ms) => { now += ms; clans._setNow(now); };

    const chat1 = await w.api(M, 'chat', { text: 'Привет всем!' });
    check('участник пишет в общий чат', chat1.status === 200 && chat1.json.ok && chat1.json.message.text === 'Привет всем!', chat1.json);
    advance(1000);
    const chatCd = await w.api(M, 'chat', { text: 'Слишком быстро' });
    check('chat_cooldown (<1.5с) -> 409', isErr(chatCd, 'chat_cooldown', [409]) && chatCd.json.retryIn > 0, chatCd.json);
    advance(700);
    const chat2 = await w.api(M, 'chat', { text: 'Уже можно' });
    check('после 1.5с сообщение снова отправляется', chat2.status === 200 && chat2.json.ok, chat2.json);

    advance(2000);
    const chatEmpty = await w.api(M, 'chat', { text: '   ' });
    check('пустое сообщение -> bad_message', isErr(chatEmpty, 'bad_message', [400]), chatEmpty.json);
    const chatLong = await w.api(M, 'chat', { text: 'а'.repeat(201) });
    check('слишком длинное сообщение (>200) -> bad_message', isErr(chatLong, 'bad_message', [400]), chatLong.json);
    const chatOut = await w.api(OUT, 'chat', { text: 'Я не в клане' });
    check('non-member не может писать в чат -> not_in_clan', isErr(chatOut, 'not_in_clan', [403]), chatOut.json);
    const chatLink = await w.api(M, 'chat', { text: 'заходи на http://vk.com/x' });
    check('ссылка в чате отклоняется', isErr(chatLink, 'message_forbidden', [400]), chatLink.json);
    const chatBad = await w.api(M, 'chat', { text: 'тут мат хуй' });
    check('запрещённые слова в чате отклоняются', isErr(chatBad, 'message_forbidden', [400]), chatBad.json);

    const obfuscated = [
      'заходи vk . com/x',
      'пиши t . me / abc',
      'сайт www . example . ru',
      'http : // vk.com/x'
    ];
    for (const text of obfuscated) {
      advance(2000);
      const rr = await w.api(M, 'chat', { text });
      check('ссылка с разделителями отклоняется: ' + text,
        isErr(rr, 'message_forbidden', [400]), rr.json);
    }
    advance(2000);
    const chatXss = await w.api(M, 'chat', { text: '<script>alert(1)</script>' });
    check('XSS-символы <> в чате отклоняются', isErr(chatXss, 'message_forbidden', [400]), chatXss.json);
    advance(2000);
    const chatXss2 = await w.api(M, 'chat', { text: 'a < b > c' });
    check('угловые скобки в чате отклоняются', isErr(chatXss2, 'message_forbidden', [400]), chatXss2.json);

    /* обрезка истории > 50 */
    let trimFail = 0;
    for (let i = 0; i < 55; i++) {
      advance(2000);
      const rr = await w.api(M, 'chat', { text: 'Сообщение ' + i });
      if (!(rr.status === 200 && rr.json.ok)) trimFail++;
    }
    const stChat = await w.state(L);
    check('история чата обрезается до 50 последних сообщений',
      trimFail === 0 && stChat.json.chat.length === 50 &&
      stChat.json.chat[0].text === 'Сообщение 5' &&
      stChat.json.chat[49].text === 'Сообщение 54',
      { fail: trimFail, len: stChat.json.chat.length, first: stChat.json.chat[0] && stChat.json.chat[0].text, last: stChat.json.chat[49] && stChat.json.chat[49].text });
    check('чат виден участникам без player-ключей',
      stChat.raw.indexOf(L.player) < 0 && stChat.raw.indexOf('"player":') < 0);

    /* настройки: атомарность и 7-дневный кулдаун только при реальной смене name/tag */
    const offName = await w.api(O, 'settings', { name: 'Чужое Имя', description: 'Новое описание' });
    const stOff = await w.state(L);
    check('офицер не может сменить name/tag и атомарно не меняет description',
      offName.status === 403 && offName.json.ok === false &&
      stOff.json.clan.name === 'Клан Чата' && stOff.json.clan.description === 'Дружный клан',
      { res: offName.json, clan: { name: stOff.json.clan.name, desc: stOff.json.clan.description } });
    const offDesc = await w.api(O, 'settings', { description: 'Описание офицера' });
    check('офицер может сменить только description', offDesc.status === 200 && offDesc.json.ok, offDesc.json);
    const memSettings = await w.api(M, 'settings', { description: 'Нельзя' });
    check('member не может менять настройки', isErr(memSettings, 'not_officer', [403]), memSettings.json);

    const badTag = await w.api(L, 'settings', { name: 'Новое Имя Клана', tag: 'X', description: 'Не менять' });
    const stBadTag = await w.state(L);
    check('невалидный tag не меняет name/description (атомарность)',
      isErr(badTag, 'bad_tag', [400]) &&
      stBadTag.json.clan.name === 'Клан Чата' && stBadTag.json.clan.tag === 'CHAT' &&
      stBadTag.json.clan.description === 'Описание офицера',
      { res: badTag.json, clan: stBadTag.json.clan });
    const badDesc = await w.api(L, 'settings', { name: 'Новое Имя Клана', tag: 'NEW1', description: '<script>' });
    const stBadDesc = await w.state(L);
    check('невалидный description не меняет name/tag (атомарность)',
      badDesc.status === 400 && badDesc.json.ok === false &&
      stBadDesc.json.clan.name === 'Клан Чата' && stBadDesc.json.clan.tag === 'CHAT',
      { res: badDesc.json, clan: stBadDesc.json.clan });

    const descOnly = await w.api(L, 'settings', { description: 'Описание 2' });
    check('смена только description проходит', descOnly.status === 200 && descOnly.json.ok, descOnly.json);
    const tagChangeAt = now;
    const tagChange = await w.api(L, 'settings', { tag: 'TAG2' });
    check('смена tag сразу после description проходит (description не ставит cooldown)',
      tagChange.status === 200 && tagChange.json.ok, tagChange.json);

    advance(1000);
    const descAgain = await w.api(L, 'settings', { description: 'Описание 3' });
    check('description можно менять в период 7-дневного cooldown', descAgain.status === 200 && descAgain.json.ok, descAgain.json);
    const sameNameTag = await w.api(L, 'settings', { name: 'Клан Чата', tag: 'TAG2' });
    check('отправка тех же name/tag при cooldown не даёт profile_cooldown',
      sameNameTag.status === 200 && sameNameTag.json.ok, sameNameTag.json);
    const nameDuringCd = await w.api(L, 'settings', { name: 'Другое Имя' });
    check('реальная смена name в течение 7 дней -> profile_cooldown',
      isErr(nameDuringCd, 'profile_cooldown', [409]), nameDuringCd.json);
    const tagDuringCd = await w.api(L, 'settings', { tag: 'TAG3' });
    check('реальная смена tag в течение 7 дней -> profile_cooldown',
      isErr(tagDuringCd, 'profile_cooldown', [409]), tagDuringCd.json);

    now = tagChangeAt + 7 * DAY_MS - 3600 * 1000;
    clans._setNow(now);
    const descNearEnd = await w.api(L, 'settings', { description: 'Описание 4' });
    check('description перед истечением 7 дней меняется', descNearEnd.status === 200 && descNearEnd.json.ok, descNearEnd.json);
    now = tagChangeAt + 7 * DAY_MS + 1000;
    clans._setNow(now);
    const nameAfter7d = await w.api(L, 'settings', { name: 'Другое Имя', tag: 'TAG2' });
    const stAfter7d = await w.state(L);
    check('через 7 дней смена name снова доступна, description не сбрасывал cooldown',
      nameAfter7d.status === 200 && nameAfter7d.json.ok && stAfter7d.json.clan.name === 'Другое Имя',
      { res: nameAfter7d.json, name: stAfter7d.json.clan.name });
    void st0;
    await w.close();
  }

  /* ================================================================== */
  /* 5. Война: билеты, лимиты, ростер, финализация, рестарт             */
  /* ================================================================== */
  {
    const w0 = await startWorld();
    let w = w0;
    clans._setNow(T0);
    const AL = await w.mkPlayer('ВойнаА', { gems: 60, th: 4 });
    const AO = await w.mkPlayer('ВойнаОфицер', { gems: 100, th: 4 });
    const AM = await w.mkPlayer('ВойнаВнеРостера', { gems: 100, th: 4 });
    /* У проигравшего заранее ненулевой запас золота (>25% ёмкости): проверяем,
       что поражение не уменьшает его и доводит пустой эликсир до 25%. */
    const BL = await w.mkPlayer('ВойнаБ', { gems: 60, th: 4, gold: 90000, elixir: 0 });
    const Bs = [];
    for (let i = 0; i < 5; i++) Bs.push(await w.mkPlayer('ВойнаБоец' + i, { gems: 100, th: 4 }));
    const crA = await w.createClan(AL, 'Клан Войны', 'WAR1');
    const crB = await w.createClan(BL, 'Клан Грозы', 'WAR2');
    check('два клана для войны созданы', crA.json.ok && crB.json.ok, { a: crA.json, b: crB.json });
    const cA = crA.json.clanId, cB = crB.json.clanId;
    await w.joinByApply(AL, cA, AO);
    await w.joinByApply(AL, cA, AM);
    for (const b of Bs) await w.joinByApply(BL, cB, b);

    const stA0 = await w.state(AL);
    const stB0 = await w.state(BL);
    const idsA = {};
    for (const m of stA0.json.clan.members) idsA[m.name] = m.id;
    const idsB = {};
    for (const m of stB0.json.clan.members) idsB[m.name] = m.id;
    const rosterA = [idsA[AL.name], idsA[AO.name]];
    const rosterB = stB0.json.clan.members.map(m => m.id);

    /* not_in_war до входа */
    const preTarget = await w.api(AL, 'war/target', { mirrorId: 'd_missing' });
    const preResult = await w.api(AL, 'war/result', { mirrorId: 'd_missing', attackId: 'attack_pre0001', stars: 1 });
    const preCancel = await w.api(AL, 'war/cancel', {});
    check('war/target вне войны -> not_in_war', isErr(preTarget, 'not_in_war'), preTarget.json);
    check('war/result вне войны -> not_in_war', isErr(preResult, 'not_in_war'), preResult.json);
    check('war/cancel вне войны -> not_in_war', isErr(preCancel, 'not_in_war'), preCancel.json);

    const nonRost = await w.state(AM);
    check('state до войны: war не entered', nonRost.json.war.entered === false && nonRost.json.war.phase === 'active', nonRost.json.war);

    const enter1 = await w.api(AL, 'war/enter', { roster: rosterA });
    check('клан A входит в войну и ждёт соперника',
      enter1.status === 200 && enter1.json.ok && enter1.json.waiting === true, enter1.json);
    const enter2 = await w.api(BL, 'war/enter', { roster: rosterB });
    check('кланы подобраны в пару при входе второго',
      enter2.status === 200 && enter2.json.ok && enter2.json.matched === true, enter2.json);

    const stA1 = await w.state(AL);
    const war = stA1.json.war;
    check('матч создан, зеркала соперника доступны',
      war.matched && war.match && war.match.defenders.length === 6 &&
      war.match.opponent.tag === 'WAR2', war.match && { defenders: war.match.defenders.length, opp: war.match.opponent });
    check('зеркала не раскрывают player-ключи', stA1.raw.indexOf('web:') < 0);

    /* зеркало заморожено */
    const mirIds = war.match.defenders.map(d => d.mirrorId);
    const beforeTarget = await w.api(AL, 'war/target', { mirrorId: mirIds[0] });
    check('war/target отдаёт зеркало и ticketId (t_...)',
      beforeTarget.status === 200 && beforeTarget.json.ok && isTicketId(beforeTarget.json.ticketId) &&
      beforeTarget.json.opponent && beforeTarget.json.opponent.buildings.length >= 2, beforeTarget.json);
    check('war/target: opponent.clanTroops — массив (пустой без гарнизона)',
      beforeTarget.status === 200 && beforeTarget.json.opponent &&
      Array.isArray(beforeTarget.json.opponent.clanTroops) &&
      beforeTarget.json.opponent.clanTroops.length === 0,
      beforeTarget.json && beforeTarget.json.opponent && beforeTarget.json.opponent.clanTroops);
    const mirThBefore = beforeTarget.json.opponent.th;
    const gB = await w.saveOf(BL);
    gB.save.buildings.find(b => b.type === 'citadel').level = 6;
    gB.save.name = 'НовоеИмяB';
    await request(w.port, 'POST', '/save/put', { player: BL.player, token: BL.token, rev: gB.rev, save: gB.save });
    const afterTarget = await w.api(AL, 'war/target', { mirrorId: mirIds[0] });
    check('зеркало заморожено: улучшение базы после старта войны не меняет зеркало',
      afterTarget.status === 200 && afterTarget.json.opponent.th === mirThBefore &&
      afterTarget.json.opponent.name !== 'НовоеИмяB',
      { before: mirThBefore, after: afterTarget.json.opponent && afterTarget.json.opponent.th, name: afterTarget.json.opponent && afterTarget.json.opponent.name });

    /* состояние ростера/не-ростера */
    const stateRost = await w.state(AL);
    const stateNon = await w.state(AM);
    check('state ростера: inRoster=true, canAttack=true, attacksLeftToday=5',
      stateRost.json.war.inRoster === true && stateRost.json.war.match.canAttack === true &&
      stateRost.json.war.match.attacksLeftToday === 5,
      { inRoster: stateRost.json.war.inRoster, canAttack: stateRost.json.war.match.canAttack, left: stateRost.json.war.match.attacksLeftToday });
    check('state не-ростера: inRoster=false, canAttack=false, attacksLeftToday=0',
      stateNon.json.war.inRoster === false && stateNon.json.war.match.canAttack === false &&
      stateNon.json.war.match.attacksLeftToday === 0,
      { inRoster: stateNon.json.war.inRoster, canAttack: stateNon.json.war.match.canAttack, left: stateNon.json.war.match.attacksLeftToday });
    const nonTarget = await w.api(AM, 'war/target', { mirrorId: mirIds[0] });
    const nonResult = await w.api(AM, 'war/result', { mirrorId: mirIds[0], attackId: 'attack_non00001', stars: 1, ticketId: 't_bad' });
    check('не-ростерный war/target -> not_in_roster', isErr(nonTarget, 'not_in_roster', [403]), nonTarget.json);
    check('не-ростерный war/result -> not_in_roster', isErr(nonResult, 'not_in_roster', [403]), nonResult.json);

    /* билеты: чужой, без, повторное использование, duplicate */
    const foreignTarget = await w.api(AL, 'war/target', { mirrorId: mirIds[1] });
    check('AL получил билет для mirror1', foreignTarget.json.ok && isTicketId(foreignTarget.json.ticketId), foreignTarget.json);
    const tForeign = foreignTarget.json.ticketId;
    const foreignUse = await w.api(AO, 'war/result', {
      mirrorId: mirIds[1], attackId: 'attack_foreign1', stars: 3, ticketId: tForeign
    });
    check('чужой ticketId -> bad_ticket', isErrAny(foreignUse, ['bad_ticket', 'ticket_expired'], [400, 403, 409]), foreignUse.json);
    const stAfterForeign = await w.state(AL);
    check('чужой билет не изменил очки', stAfterForeign.json.war.match.pointsSelf === 0 && stAfterForeign.json.war.match.attacksToday === 0,
      stAfterForeign.json.war.match);

    const noTicket = await w.api(AL, 'war/result', {
      mirrorId: mirIds[1], attackId: 'attack_noticket', stars: 3
    });
    check('war/result без ticketId -> bad_ticket', isErr(noTicket, 'bad_ticket', [400, 409]), noTicket.json);

    const useOwn = await w.api(AL, 'war/result', {
      mirrorId: mirIds[1], attackId: 'attack_0001', stars: 3, ticketId: tForeign
    });
    check('результат войны с билетом засчитан (3★ = 3 очка)',
      useOwn.status === 200 && useOwn.json.ok && useOwn.json.points === 3 && useOwn.json.pointsSelf === 3, useOwn.json);
    const dupAfterUse = await w.api(AL, 'war/result', {
      mirrorId: mirIds[1], attackId: 'attack_0001', stars: 3, ticketId: tForeign
    });
    check('duplicate по attackId после использования билета -> ok duplicate',
      dupAfterUse.status === 200 && dupAfterUse.json.ok === true && dupAfterUse.json.duplicate === true, dupAfterUse.json);
    const stAfterDup = await w.state(AL);
    check('очки после duplicate не удвоились',
      stAfterDup.json.war.match.pointsSelf === 3 && stAfterDup.json.war.match.myStats.points === 3 &&
      stAfterDup.json.war.match.attacksToday === 1, stAfterDup.json.war.match);

    const reuseTicket = await w.api(AL, 'war/result', {
      mirrorId: mirIds[2], attackId: 'attack_0002', stars: 2, ticketId: tForeign
    });
    check('повторное использование билета -> bad_ticket/ticket_expired',
      isErrAny(reuseTicket, ['bad_ticket', 'ticket_expired'], [400, 409, 410]), reuseTicket.json);
    const stAfterReuse = await w.state(AL);
    check('повторный билет не добавил очки', stAfterReuse.json.war.match.pointsSelf === 3 && stAfterReuse.json.war.match.attacksToday === 1,
      stAfterReuse.json.war.match);

    const pairRes = await attack(w, AL, mirIds[1], 'attack_pair01', 2);
    check('повторная атака того же зеркала в тот же день -> 409 pair_limit',
      isErr(pairRes, 'pair_limit', [409]), pairRes.json);

    /* дневной лимит атак (5) */
    let limitFail = 0;
    for (let i = 0; i < 4; i++) {
      const rr = await attack(w, AL, mirIds[[0, 2, 3, 4][i]], 'attack_limit' + i, 1);
      if (!(rr.status === 200 && rr.json.ok)) limitFail++;
    }
    const stLimit = await w.state(AL);
    check('5 атак в день доступны, attacksLeftToday=0',
      limitFail === 0 && stLimit.json.war.match.attacksToday === 5 &&
      stLimit.json.war.match.attacksLeftToday === 0 && stLimit.json.war.match.pointsSelf === 7,
      { limitFail, match: stLimit.json.war.match });
    const over = await attack(w, AL, mirIds[5], 'attack_over001', 1);
    check('дневной лимит 5 атак: 6-я -> 409 attack_limit', isErr(over, 'attack_limit', [409]), over.json);
    const stAfterOver = await w.state(AL);
    check('очки после attack_limit не изменились',
      stAfterOver.json.war.match.pointsSelf === 7 && stAfterOver.json.war.match.attacksToday === 5,
      stAfterOver.json.war.match);

    /* stars вне диапазона/строки */
    const starBad1 = await attack(w, AO, mirIds[5], 'attack_stars01', 99);
    if (starBad1.json && starBad1.json.ok === true) {
      check('stars=99: сервер не начисляет больше 3 очков',
        Number.isInteger(starBad1.json.points) && starBad1.json.points >= 0 && starBad1.json.points <= 3,
        starBad1.json);
    } else {
      check('stars=99 отклоняется', starBad1.status >= 400 && starBad1.json && starBad1.json.ok === false, starBad1.json);
    }
    const starBad2 = await attack(w, AO, mirIds[0], 'attack_stars02', 'abc');
    if (starBad2.json && starBad2.json.ok === true) {
      check('stars="abc": не NaN и в пределах 0..3',
        Number.isInteger(starBad2.json.points) && starBad2.json.points >= 0 && starBad2.json.points <= 3,
        starBad2.json);
    } else {
      check('stars="abc" отклоняется', starBad2.status >= 400 && starBad2.json && starBad2.json.ok === false, starBad2.json);
    }
    const stStars = await w.state(AL);
    const ptsStars = stStars.json.war.match.pointsSelf;
    check('суммарные очки после невалидных stars корректны (целое 7..13)',
      Number.isInteger(ptsStars) && ptsStars >= 7 && ptsStars <= 13, ptsStars);

    /* просроченный билет */
    const expTarget = await w.api(AO, 'war/target', { mirrorId: mirIds[1] });
    check('AO получил билет для проверки срока', expTarget.json.ok && isTicketId(expTarget.json.ticketId), expTarget.json);
    const tExp = expTarget.json.ticketId;
    clans._setNow(T0 + 2 * DAY_MS + 60000);
    const expRes = await w.api(AO, 'war/result', {
      mirrorId: mirIds[1], attackId: 'attack_expired1', stars: 1, ticketId: tExp
    });
    check('просроченный билет -> bad_ticket/ticket_expired',
      isErrAny(expRes, ['bad_ticket', 'ticket_expired'], [400, 409, 410]), expRes.json);

    /* запрет leave/kick/disband при активной войне */
    const warLeave = await w.api(AM, 'leave', {});
    const warKick = await w.api(AL, 'kick', { memberId: idsA[AM.name] });
    const warDisband = await w.api(AL, 'disband', {});
    check('leave во время активной войны -> war_active', isErr(warLeave, 'war_active', [409]), warLeave.json);
    check('kick во время активной войны -> war_active', isErr(warKick, 'war_active', [409]), warKick.json);
    check('disband во время активной войны -> war_active', isErr(warDisband, 'war_active', [409]), warDisband.json);
    const stWarStill = await w.state(AL);
    check('состав клана не изменился после запрещённых действий',
      stWarStill.json.clan.members.length === 3, stWarStill.json.clan.members.length);

    /* флаг suspicious: не в ростер и без награды */
    const b1 = Bs[0];
    const markFlag = w.server.cloud.mutateMeta(b1.player, function (rec) {
      rec.trust = { suspicious: true, flags: ['test_flag'], at: T0, rev: rec.rev };
      return { ok: true };
    });
    check('флаг suspicious выставлен', markFlag && markFlag.ok === true && w.server.cloud.isFlagged(b1.player) === true, markFlag);

    /* поражение при ненулевом остатке: склады до 25% ёмкости, не выше текущего */
    const bSaveBefore = await w.saveOf(BL);
    const capGold = dailyPrize.storageCapacityOfSave(bSaveBefore.save, 'gold');
    const capElixir = dailyPrize.storageCapacityOfSave(bSaveBefore.save, 'elixir');
    const goldBefore = bSaveBefore.save.resources.gold;
    const b1SaveBefore = await w.saveOf(b1);
    const b1ResBefore = JSON.parse(JSON.stringify(b1SaveBefore.save.resources));

    const winnerBefore = await w.saveOf(AL);
    const aoBefore = await w.saveOf(AO);
    const loserGemsBefore = (await w.saveOf(BL)).save.resources.gems;

    const desc = clans.seasonDescriptor(T0 + 2 * DAY_MS);
    const endTime = desc.endsAt + 60 * 1000;
    clans._setNow(endTime);
    const endState = await request(w.port, 'GET', '/clan/season');
    check('новый сезон начался после окончания 10-дневного',
      endState.status === 200 && endState.json.seasonId !== desc.seasonId &&
      endState.json.startsAt === desc.endsAt, { old: desc, now: endState.json });

    const stWinner = await w.state(AL);
    const stLoser = await w.state(BL);
    const stFlagged = await w.state(b1);
    check('у победителя зафиксирован результат win', stWinner.json.lastWar && stWinner.json.lastWar.outcome === 'win', stWinner.json.lastWar);
    check('у проигравшего зафиксирован результат lose', stLoser.json.lastWar && stLoser.json.lastWar.outcome === 'lose', stLoser.json.lastWar);
    check('flagged-участник получил skipped=flagged в награде',
      stFlagged.json.lastWar && stFlagged.json.lastWar.reward && stFlagged.json.lastWar.reward.skipped === 'flagged',
      stFlagged.json.lastWar);

    const sWinner = await w.saveOf(AL);
    const sAO = await w.saveOf(AO);
    const sLoser = await w.saveOf(BL);
    const sFlagged = await w.saveOf(b1);
    const winCapGold = dailyPrize.storageCapacityOfSave(sWinner.save, 'gold');
    const winCapElixir = dailyPrize.storageCapacityOfSave(sWinner.save, 'elixir');
    const loseCapDark = dailyPrize.storageCapacityOfSave(bSaveBefore.save, 'dark');
    const winSpoils = spoilsOfSave(sWinner.save);
    const aoSpoils = spoilsOfSave(sAO.save);
    const loseSpoils = spoilsOfSave(sLoser.save);
    const flaggedSpoils = spoilsOfSave(sFlagged.save);
    check('победитель получил +25 алмазов в spoils крепости (ресурсы напрямую не тронуты)',
      winSpoils.gems === 25 &&
      sWinner.save.resources.gems === winnerBefore.save.resources.gems,
      { before: winnerBefore.save.resources.gems, after: sWinner.save.resources.gems, spoils: winSpoils });
    check('участник-победитель (офицер) тоже получил +25 алмазов в spoils',
      aoSpoils.gems === 25 && sAO.save.resources.gems === aoBefore.save.resources.gems,
      { before: aoBefore.save.resources.gems, after: sAO.save.resources.gems, spoils: aoSpoils });
    check('победителю в spoils начислено 100% ёмкости складов gold/elixir',
      winSpoils.gold === winCapGold && winSpoils.elixir === winCapElixir &&
      sWinner.save.resources.gold === winnerBefore.save.resources.gold &&
      sWinner.save.resources.elixir === winnerBefore.save.resources.elixir,
      { spoils: winSpoils, caps: [winCapGold, winCapElixir], res: sWinner.save.resources });
    check('поражение: в spoils floor(cap*0.25) по gold/elixir/dark, ресурсы не изменены, алмазы 0',
      loseSpoils.gold === Math.floor(capGold * 0.25) &&
      loseSpoils.elixir === Math.floor(capElixir * 0.25) &&
      loseSpoils.dark === Math.floor(loseCapDark * 0.25) &&
      loseSpoils.gems === 0 &&
      sLoser.save.resources.gold === goldBefore &&
      sLoser.save.resources.elixir === 0 &&
      sLoser.save.resources.gems === loserGemsBefore,
      { spoils: loseSpoils, caps: [capGold, capElixir, loseCapDark], res: sLoser.save.resources, gems: sLoser.save.resources.gems });
    check('flagged-участник не получил награду (ни spoils, ни ресурсы не изменились)',
      flaggedSpoils.gold === 0 && flaggedSpoils.elixir === 0 && flaggedSpoils.dark === 0 && flaggedSpoils.gems === 0 &&
      sFlagged.save.resources.gold === b1ResBefore.gold &&
      sFlagged.save.resources.elixir === b1ResBefore.elixir &&
      sFlagged.save.resources.gems === b1ResBefore.gems,
      { before: b1ResBefore, after: sFlagged.save.resources, spoils: flaggedSpoils });
    const winLedger = clanwarLedgerOf(w, AL);
    const loseLedger = clanwarLedgerOf(w, BL);
    const aoLedger = clanwarLedgerOf(w, AO);
    check('ledger наград: toFortress=true, суммы совпадают с начисленным в spoils',
      !!winLedger && !!winLedger.reward && winLedger.reward.toFortress === true &&
      winLedger.reward.gems === 25 && winLedger.reward.gold === winCapGold &&
      winLedger.reward.elixir === winCapElixir &&
      !!aoLedger && aoLedger.reward && aoLedger.reward.toFortress === true &&
      !!loseLedger && loseLedger.reward && loseLedger.reward.toFortress === true &&
      loseLedger.reward.gold === Math.floor(capGold * 0.25) &&
      loseLedger.reward.elixir === Math.floor(capElixir * 0.25) &&
      loseLedger.reward.gems === 0,
      { win: winLedger && winLedger.reward, lose: loseLedger && loseLedger.reward });
    check('lastWar.reward.toFortress=true у победителя и проигравшего',
      stWinner.json.lastWar && stWinner.json.lastWar.reward &&
      stWinner.json.lastWar.reward.toFortress === true &&
      stLoser.json.lastWar && stLoser.json.lastWar.reward &&
      stLoser.json.lastWar.reward.toFortress === true,
      { win: stWinner.json.lastWar && stWinner.json.lastWar.reward, lose: stLoser.json.lastWar && stLoser.json.lastWar.reward });
    check('рейтинг клана-победителя вырос, проигравшего упал',
      stWinner.json.clan.rating === 1050 && stLoser.json.clan.rating === 970,
      { win: stWinner.json.clan.rating, lose: stLoser.json.clan.rating });
    check('счётчики войн/побед/поражений обновлены',
      stWinner.json.clan.wars === 1 && stWinner.json.clan.wins === 1 && stWinner.json.clan.losses === 0 &&
      stLoser.json.clan.wars === 1 && stLoser.json.clan.wins === 0 && stLoser.json.clan.losses === 1,
      { win: stWinner.json.clan, lose: stLoser.json.clan });

    /* повторное завершение не дублирует награды */
    const stWinnerAgain = await w.state(AL);
    const sWinner2 = await w.saveOf(AL);
    const winSpoils2 = spoilsOfSave(sWinner2.save);
    check('повторное завершение сезона не дублирует награды',
      JSON.stringify(winSpoils2) === JSON.stringify(winSpoils) &&
      sWinner2.save.resources.gems === sWinner.save.resources.gems &&
      stWinnerAgain.json.lastWar.outcome === 'win' && stWinnerAgain.json.clan.rating === 1050,
      { spoils: winSpoils2, gems: sWinner2.save.resources.gems });

    /* рестарт после полной финализации + частичная финализация (ended=false) */
    const beforeRestart = {
      winSpoils: JSON.stringify(spoilsOfSave(sWinner.save)),
      loseSpoils: JSON.stringify(spoilsOfSave(sLoser.save)),
      winGems: sWinner.save.resources.gems,
      loseGems: sLoser.save.resources.gems,
      winRating: stWinner.json.clan.rating,
      loseRating: stLoser.json.clan.rating
    };
    let wNext = await w.restart();
    w = wNext;
    const rtState = await w.state(AL);
    const rtSave = await w.saveOf(AL);
    const rtLoser = await w.state(BL);
    const rtLoserSave = await w.saveOf(BL);
    check('рестарт после полной финализации: рейтинг/награды не дублируются',
      rtState.json.clan.rating === beforeRestart.winRating &&
      rtLoser.json.clan.rating === beforeRestart.loseRating &&
      JSON.stringify(spoilsOfSave(rtSave.save)) === beforeRestart.winSpoils &&
      JSON.stringify(spoilsOfSave(rtLoserSave.save)) === beforeRestart.loseSpoils &&
      rtSave.save.resources.gems === beforeRestart.winGems &&
      rtLoserSave.save.resources.gems === beforeRestart.loseGems,
      { winRating: rtState.json.clan.rating, loseRating: rtLoser.json.clan.rating, winSpoils: spoilsOfSave(rtSave.save), loseSpoils: spoilsOfSave(rtLoserSave.save), winGems: rtSave.save.resources.gems, loseGems: rtLoserSave.save.resources.gems });

    await w.close();
    const seasonFile = path.join(w.dir, 'clans', 'seasons', desc.seasonId + '.json');
    let seasonDoc = JSON.parse(fs.readFileSync(seasonFile, 'utf8'));
    seasonDoc.ended = false;
    seasonDoc.endedAt = 0;
    fs.writeFileSync(seasonFile, JSON.stringify(seasonDoc, null, 2));
    const wPart = await startWorld({}, w.dir);
    w = wPart;
    const partRating = await request(w.port, 'GET', '/clan/rating');
    const partState = await w.state(AL);
    const partSave = await w.saveOf(AL);
    check('рестарт после частичной финализации (ended=false) идемпотентен',
      partRating.status === 200 && partRating.json.ok &&
      partState.json.clan.rating === beforeRestart.winRating &&
      JSON.stringify(spoilsOfSave(partSave.save)) === beforeRestart.winSpoils &&
      partSave.save.resources.gems === beforeRestart.winGems,
      { rating: partState.json.clan.rating, spoils: spoilsOfSave(partSave.save), gems: partSave.save.resources.gems });
    const stNewSeason = await w.state(AL);
    check('в новом сезоне клан ещё не в войне',
      stNewSeason.json.war.entered === false && stNewSeason.json.war.phase === 'active', stNewSeason.json.war);
    await w.close();
  }

  /* ================================================================== */
  /* 6. Ничья, suspicious при входе, удаление данных, voided            */
  /* ================================================================== */
  {
    /* 6a. suspicious не попадает в ростер; ничья без рейтинга/наград */
    const w = await startWorld();
    clans._setNow(T0);
    const L = await w.mkPlayer('ЛидерНичьей', { gems: 60, th: 4 });
    const F = await w.mkPlayer('ФлагНичьей', { gems: 100, th: 4 });
    const N = await w.mkPlayer('БоецНичьей', { gems: 100, th: 4 });
    const BL = await w.mkPlayer('ВрагНичьей', { gems: 60, th: 4 });
    const cA = (await w.createClan(L, 'Клан Ничьей', 'DRAW')).json.clanId;
    const cB = (await w.createClan(BL, 'Клан Врага', 'DRAW2')).json.clanId;
    await w.joinByApply(L, cA, F);
    await w.joinByApply(L, cA, N);
    const stA = await w.state(L);
    const idsA = {};
    for (const m of stA.json.clan.members) idsA[m.name] = m.id;
    w.server.cloud.mutateMeta(F.player, function (rec) {
      rec.trust = { suspicious: true, flags: ['test_flag'], at: T0, rev: rec.rev };
      return { ok: true };
    });
    const flaggedEnter = await w.api(L, 'war/enter', { roster: [idsA[L.name], idsA[F.name]] });
    check('suspicious-участник не допускается в ростер войны',
      flaggedEnter.status >= 400 && flaggedEnter.json && flaggedEnter.json.ok === false &&
      ['member_unavailable', 'flagged'].indexOf(flaggedEnter.json.error) >= 0, flaggedEnter.json);
    const enterA = await w.api(L, 'war/enter', { roster: [idsA[L.name], idsA[N.name]] });
    check('клан без flagged входит в войну', enterA.status === 200 && enterA.json.ok && enterA.json.waiting === true, enterA.json);
    const stB = await w.state(BL);
    const enterB = await w.api(BL, 'war/enter', { roster: [stB.json.clan.members[0].id] });
    check('второй клан подобран для ничьей', enterB.status === 200 && enterB.json.ok && enterB.json.matched === true, enterB.json);
    const beforeL = await w.saveOf(L);
    const beforeBL = await w.saveOf(BL);
    const desc = clans.seasonDescriptor(T0);
    void desc;
    clans._setNow(desc.endsAt + 60 * 1000);
    await w.req('GET', '/clan/season');
    const stL = await w.state(L);
    const stBL = await w.state(BL);
    check('ничья: outcome=draw у обоих кланов',
      stL.json.lastWar && stL.json.lastWar.outcome === 'draw' &&
      stBL.json.lastWar && stBL.json.lastWar.outcome === 'draw',
      { a: stL.json.lastWar, b: stBL.json.lastWar });
    check('ничья не меняет рейтинг и не начисляет победы/поражения/алмазы',
      stL.json.clan.rating === 1000 && stBL.json.clan.rating === 1000 &&
      stL.json.clan.wars === 1 && stL.json.clan.wins === 0 && stL.json.clan.losses === 0 &&
      stBL.json.clan.wars === 1 && stBL.json.clan.wins === 0 && stBL.json.clan.losses === 0 &&
      (await w.saveOf(L)).save.resources.gems === beforeL.save.resources.gems &&
      (await w.saveOf(BL)).save.resources.gems === beforeBL.save.resources.gems,
      { a: stL.json.clan, b: stBL.json.clan });
    const drawSaveL = await w.saveOf(L);
    const drawSpoilsL = spoilsOfSave(drawSaveL.save);
    check('ничья не заполняет склады и spoils крепости',
      drawSaveL.save.resources.gold === beforeL.save.resources.gold &&
      drawSaveL.save.resources.elixir === beforeL.save.resources.elixir &&
      drawSpoilsL.gold === 0 && drawSpoilsL.elixir === 0 && drawSpoilsL.dark === 0 && drawSpoilsL.gems === 0,
      { before: beforeL.save.resources, after: drawSaveL.save.resources, spoils: drawSpoilsL });
    check('ничья: lastWar.reward.toFortress=true и нулевая награда',
      stL.json.lastWar && stL.json.lastWar.reward &&
      stL.json.lastWar.reward.toFortress === true &&
      stL.json.lastWar.reward.gold === 0 && stL.json.lastWar.reward.elixir === 0 &&
      stL.json.lastWar.reward.dark === 0 && stL.json.lastWar.reward.gems === 0,
      stL.json.lastWar && stL.json.lastWar.reward);
    await w.close();
  }

  {
    /* 6b. /save/delete: полная очистка, передача лидерства, удаление последнего */
    const w = await startWorld();
    clans._setNow(T0);
    const P1 = await w.mkPlayer('УдалЛидер', { gems: 60, th: 4 });
    const P2 = await w.mkPlayer('УдалОфицер', { gems: 100, th: 4 });
    const P3 = await w.mkPlayer('УдалБоец', { gems: 100, th: 4 });
    const P4 = await w.mkPlayer('ОстатокКлан', { gems: 100, th: 4 });
    const Q1 = await w.mkPlayer('ВрагУдал', { gems: 60, th: 4 });
    const Q2 = await w.mkPlayer('ВрагУдал2', { gems: 100, th: 4 });
    const P5 = await w.mkPlayer('ГостьУдал', { gems: 100, th: 4 });
    const cA = (await w.createClan(P1, 'Клан Удаления', 'DEL1')).json.clanId;
    const cB = (await w.createClan(Q1, 'Клан Врага Удал', 'DEL2')).json.clanId;
    for (const p of [P2, P3, P4]) await w.joinByApply(P1, cA, p);
    await w.joinByApply(Q1, cB, Q2);
    const stA = await w.state(P1);
    const idsA = {};
    for (const m of stA.json.clan.members) idsA[m.name] = m.id;
    await w.api(P1, 'role', { memberId: idsA[P2.name], role: 'officer' });
    await w.api(P5, 'apply', { clanId: cA, message: 'заявка гостя' });
    await w.api(P1, 'invite', { name: P5.name });
    await w.api(P1, 'chat', { text: 'Сообщение лидера' });

    const rosterA = stA.json.clan.members.map(m => m.id);
    const stB = await w.state(Q1);
    const rosterB = stB.json.clan.members.map(m => m.id);
    const enterA = await w.api(P1, 'war/enter', { roster: rosterA });
    const enterB = await w.api(Q1, 'war/enter', { roster: rosterB });
    check('клан для удаления вступил в войну', enterA.json.ok && enterB.json.ok && enterB.json.matched, { a: enterA.json, b: enterB.json });
    const warA = (await w.state(P1)).json.war;
    const mirsB = warA.match.defenders.map(d => d.mirrorId);
    const warB = (await w.state(Q1)).json.war;
    const mirsA = warB.match.defenders.map(d => d.mirrorId);
    const atk1 = await attack(w, P1, mirsB[0], 'delete_atk01', 3);
    const atk2 = await attack(w, P2, mirsB[1], 'delete_atk02', 2);
    const atkB = await attack(w, Q1, mirsA[0], 'delete_atkB1', 1);
    check('атаки перед финализацией для данных удаления', atk1.json.ok && atk2.json.ok && atkB.json.ok,
      { a1: atk1.json, a2: atk2.json, b: atkB.json });
    const desc = clans.seasonDescriptor(T0);
    clans._setNow(desc.endsAt + 60 * 1000);
    await request(w.port, 'GET', '/clan/season');
    const stAfterWar = await w.state(P2);
    check('сезон финализирован, награды записаны', stAfterWar.json.lastWar && stAfterWar.json.lastWar.outcome === 'win', stAfterWar.json.lastWar);

    const searchClansText = (key, name) => {
      const text = walkJsonText(path.join(w.dir, 'clans'));
      return { key: text.indexOf(key) >= 0, name: text.indexOf(name) >= 0 };
    };

    async function deletePlayer(p) {
      return request(w.port, 'POST', '/save/delete', { player: p.player, token: p.token });
    }

    const delP1 = await deletePlayer(P1);
    check('удаление данных лидера работает', delP1.status === 200 && delP1.json && delP1.json.ok === true, delP1.json);
    const P1leaks = searchClansText(P1.player, P1.name);
    check('/save/delete лидера: playerKey и имя удалены из всех clans/**/*.json',
      !P1leaks.key && !P1leaks.name, P1leaks);
    const stP2Leader = await w.state(P2);
    check('после удаления лидера лидерство передано офицеру',
      stP2Leader.json.role === 'leader' && stP2Leader.json.clan && stP2Leader.json.clan.members.every(m => m.name !== P1.name),
      { role: stP2Leader.json.role, members: stP2Leader.json.clan && stP2Leader.json.clan.members.map(m => m.name) });

    const delP5 = await deletePlayer(P5);
    check('удаление данных гостя (заявка/приглашение) работает', delP5.status === 200 && delP5.json.ok, delP5.json);
    const P5leaks = searchClansText(P5.player, P5.name);
    const stAfterP5 = await w.state(P2);
    check('/save/delete гостя: ключ/имя удалены, заявка и приглашение очищены',
      !P5leaks.key && !P5leaks.name &&
      !stAfterP5.json.applications.some(a => a.name === P5.name) &&
      !stAfterP5.json.invites.some(i => i.name === P5.name),
      { leaks: P5leaks, apps: stAfterP5.json.applications, invites: stAfterP5.json.invites });

    const delP2 = await deletePlayer(P2);
    check('удаление второго лидера работает', delP2.status === 200 && delP2.json.ok, delP2.json);
    const P2leaks = searchClansText(P2.player, P2.name);
    const stAfterP2 = await w.state(P4);
    check('/save/delete лидера #2: очистка и передача лидерства',
      !P2leaks.key && !P2leaks.name && stAfterP2.json.clan &&
      stAfterP2.json.clan.members.some(m => m.role === 'leader' && m.name !== P2.name),
      { leaks: P2leaks, role: stAfterP2.json.role });

    const delP3 = await deletePlayer(P3);
    check('удаление участника P3 работает', delP3.status === 200 && delP3.json.ok, delP3.json);
    const P3leaks = searchClansText(P3.player, P3.name);
    check('/save/delete участника: ключ/имя удалены',
      !P3leaks.key && !P3leaks.name, P3leaks);

    const clanFileA = path.join(w.dir, 'clans', 'clans', cA + '.json');
    const delP4 = await deletePlayer(P4);
    check('удаление последнего участника работает', delP4.status === 200 && delP4.json.ok, delP4.json);
    const P4leaks = searchClansText(P4.player, P4.name);
    check('/save/delete последнего участника: клан и файл удалены, ключ/имя очищены',
      !P4leaks.key && !P4leaks.name && !fs.existsSync(clanFileA), P4leaks);
    const listAfter = await request(w.port, 'GET', '/clan/list?q=' + encodeURIComponent('Удаления'));
    check('удалённый клан отсутствует в списке', listAfter.status === 200 && listAfter.json.clans.length === 0, listAfter.json);

    /* все удалённые ключи отсутствуют во всех файлах кланов (включая seasons) */
    const finalText = walkJsonText(path.join(w.dir, 'clans'));
    check('после удалений в clans/**/*.json нет ключей удалённых игроков',
      [P1, P2, P3, P4, P5].every(p => finalText.indexOf(p.player) < 0 &&
        finalText.indexOf(p.name) < 0));
    check('файлы кланов читаются как JSON', allJsonFiles(path.join(w.dir, 'clans')).every(f => {
      try { JSON.parse(fs.readFileSync(f, 'utf8')); return true; } catch (e) { return false; }
    }));
    await w.close();
  }

  {
    /* 6c. удаление последнего участника во время активной войны -> voided */
    const w = await startWorld();
    clans._setNow(T0);
    const X = await w.mkPlayer('УдалВойнаX', { gems: 60, th: 4 });
    const Y = await w.mkPlayer('ВрагВойнаY', { gems: 60, th: 4 });
    const crX = await w.createClan(X, 'Клан Исчезнет', 'VOID1');
    const crY = await w.createClan(Y, 'Клан Остаётся', 'VOID2');
    const cX = crX.json.clanId;
    await w.api(X, 'war/enter', { roster: [(await w.state(X)).json.clan.members[0].id] });
    const enterY = await w.api(Y, 'war/enter', { roster: [(await w.state(Y)).json.clan.members[0].id] });
    check('клан X и Y в активной войне', enterY.json.ok && enterY.json.matched === true, enterY.json);
    const seasonId = clans.seasonDescriptor(T0).seasonId;
    const seasonFile = path.join(w.dir, 'clans', 'seasons', seasonId + '.json');
    const beforeDoc = JSON.parse(fs.readFileSync(seasonFile, 'utf8'));
    const matchBefore = beforeDoc.matches.find(m => (m.aClanId === cX || m.bClanId === cX));
    check('матч X-Y создан', !!matchBefore && matchBefore.finalized !== true, matchBefore && matchBefore.id);
    const delX = await w.req('POST', '/save/delete', { player: X.player, token: X.token });
    check('удаление последнего участника X в войне работает', delX.status === 200 && delX.json.ok, delX.json);
    const afterDoc = JSON.parse(fs.readFileSync(seasonFile, 'utf8'));
    const matchAfter = afterDoc.matches.find(m => m.id === (matchBefore && matchBefore.id));
    check('матч с удалённым кланом помечен voided (не будет засчитан)',
      !matchAfter || matchAfter.voided === true, matchAfter);
    const stY = await w.state(Y);
    check('соперник видит voided-матч без активной атаки (canAttack=false)',
      !stY.json.war.match || stY.json.war.match.voided === true ||
      stY.json.war.match.finalized === true || stY.json.war.matched === false,
      stY.json.war && stY.json.war.match);
    const descVoid = clans.seasonDescriptor(T0);
    clans._setNow(descVoid.endsAt + 60 * 1000);
    await w.req('GET', '/clan/season');
    const afterSeasonDoc = JSON.parse(fs.readFileSync(seasonFile, 'utf8'));
    const matchFinal = afterSeasonDoc.matches.find(m => m.id === (matchBefore && matchBefore.id));
    const stYAfter = await w.state(Y);
    check('voided-матч при финализации не начисляет поражение/рейтинг/награды',
      !matchFinal || (matchFinal.voided === true && matchFinal.finalized === true &&
        matchFinal.winner === null) &&
      stYAfter.json.clan.rating === 1000 && stYAfter.json.clan.wars === 0 &&
      stYAfter.json.clan.losses === 0 && !stYAfter.json.lastWar,
      { match: matchFinal, clan: stYAfter.json.clan, lastWar: stYAfter.json.lastWar });
    const disbandY = await w.api(Y, 'disband', {});
    check('соперник может распустить клан после завершения voided-сезона',
      disbandY.status === 200 && disbandY.json.ok, disbandY.json);
    const txt = walkJsonText(path.join(w.dir, 'clans'));
    check('после удаления X ключ/имя X отсутствуют в clans/**/*.json',
      txt.indexOf(X.player) < 0 && txt.indexOf(X.name) < 0);
    await w.close();
  }

  /* ================================================================== */
  /* 7. mirror_limit: 10 атак на одно зеркало в день разными игроками   */
  /* ================================================================== */
  {
    const w = await startWorld();
    clans._setNow(T0);
    const AL = await w.mkPlayer('МирЛидер', { gems: 60, th: 4 });
    const attackers = [AL];
    const cA = (await w.createClan(AL, 'Клан Зеркал', 'MIR1')).json.clanId;
    for (let i = 0; i < 10; i++) {
      const p = await w.mkPlayer('МирАтак' + i, { gems: 100, th: 4 });
      await w.joinByApply(AL, cA, p);
      attackers.push(p);
    }
    const BL = await w.mkPlayer('МирЖертва', { gems: 60, th: 4 });
    const cB = (await w.createClan(BL, 'Клан Мишень', 'MIR2')).json.clanId;
    const stA = await w.state(AL);
    const rosterA = stA.json.clan.members.map(m => m.id);
    const stB = await w.state(BL);
    const enterA = await w.api(AL, 'war/enter', { roster: rosterA });
    const enterB = await w.api(BL, 'war/enter', { roster: [stB.json.clan.members[0].id] });
    check('11 бойцов против 1 зеркала: война создана',
      enterA.json.ok && enterB.json.ok && enterB.json.matched === true, { a: enterA.json, b: enterB.json });
    const warA = (await w.state(AL)).json.war;
    const mirrorId = warA.match.defenders[0].mirrorId;
    let success = 0, gotLimit = false, lastInfo = null;
    for (let i = 0; i < attackers.length; i++) {
      const rr = await attack(w, attackers[i], mirrorId, 'mirror_atk_' + i, 1);
      if (rr.status === 200 && rr.json && rr.json.ok === true) success++;
      else {
        lastInfo = rr.json;
        if (rr.status === 409 && rr.json && rr.json.error === 'mirror_limit') gotLimit = true;
      }
    }
    check('mirror_limit 10/день: 10 атак прошли, 11-я -> 409 mirror_limit',
      success === 10 && gotLimit, { success, gotLimit, lastInfo });
    const stAfter = await w.state(AL);
    check('очки и счётчик атак зеркала после mirror_limit',
      stAfter.json.war.match.pointsSelf === 10 &&
      stAfter.json.war.match.defenders[0].attacksToday === 10,
      stAfter.json.war.match);
    await w.close();
  }

  /* ================================================================== */
  /* 8. Kill switch: CLANS_DISABLED / CLAN_WAR_DISABLED                 */
  /* ================================================================== */
  {
    const wDis = await startWorld({ CLANS_DISABLED: '1' });
    clans._setNow(T0);
    const disState = await request(wDis.port, 'POST', '/clan/state', {});
    const disList = await request(wDis.port, 'GET', '/clan/list');
    check('CLANS_DISABLED=1: /clan/state -> 503 clans_disabled',
      isErr(disState, 'clans_disabled', [503]), disState.json);
    check('CLANS_DISABLED=1: /clan/list -> 503 clans_disabled',
      isErr(disList, 'clans_disabled', [503]), disList.json);
    await wDis.close();

    const wWar = await startWorld({ CLAN_WAR_DISABLED: '1' });
    clans._setNow(T0);
    const P = await wWar.mkPlayer('КиллВойна', { gems: 100, th: 4 });
    const cr = await wWar.createClan(P, 'Клан Без Войн', 'KILL');
    check('CLAN_WAR_DISABLED: клан создать можно', cr.json.ok, cr.json);
    const st = await wWar.state(P);
    check('CLAN_WAR_DISABLED: war.warDisabled=true', st.json.war.warDisabled === true, st.json.war);
    const mid = st.json.memberId;
    const disEnter = await wWar.api(P, 'war/enter', { roster: [mid] });
    const disTarget = await wWar.api(P, 'war/target', { mirrorId: 'x' });
    const disResult = await wWar.api(P, 'war/result', { mirrorId: 'x', attackId: 'attack_kill01', stars: 1 });
    const disSeason = await request(wWar.port, 'GET', '/clan/season');
    check('CLAN_WAR_DISABLED: war/enter -> 503 war_disabled', isErr(disEnter, 'war_disabled', [503]), disEnter.json);
    check('CLAN_WAR_DISABLED: war/target -> 503 war_disabled', isErr(disTarget, 'war_disabled', [503]), disTarget.json);
    check('CLAN_WAR_DISABLED: war/result -> 503 war_disabled', isErr(disResult, 'war_disabled', [503]), disResult.json);
    check('CLAN_WAR_DISABLED: /clan/season warDisabled=true',
      disSeason.status === 200 && disSeason.json.warDisabled === true, disSeason.json);
    await wWar.close();
  }

  /* ================================================================== */
  /* 9. Награды без крепости: fallback в save.resources                  */
  /* ================================================================== */
  {
    const w = await startWorld();
    clans._setNow(T0);
    const WL = await w.mkPlayer('ФолбэкПобеда', { gems: 60, th: 4, noFortress: true, gold: 0, elixir: 0 });
    const LL = await w.mkPlayer('ФолбэкПораж', { gems: 60, th: 4, noFortress: true, gold: 90000, elixir: 0 });
    const cW = (await w.createClan(WL, 'Клан Без Башни', 'FBL1')).json.clanId;
    const cL = (await w.createClan(LL, 'Клан Без Замка', 'FBL2')).json.clanId;
    const stW = await w.state(WL);
    const stL = await w.state(LL);
    const enterW = await w.api(WL, 'war/enter', { roster: stW.json.clan.members.map(m => m.id) });
    const enterL = await w.api(LL, 'war/enter', { roster: stL.json.clan.members.map(m => m.id) });
    check('fallback: матч без крепостей создан',
      enterW.status === 200 && enterW.json.ok && enterL.status === 200 && enterL.json.ok &&
      enterL.json.matched === true, { a: enterW.json, b: enterL.json });
    const warW = (await w.state(WL)).json.war;
    const mirW = warW.match.defenders[0].mirrorId;
    const atk = await attack(w, WL, mirW, 'fallback_atk01', 3);
    check('fallback: атака для победы засчитана', atk.status === 200 && atk.json.ok, atk.json);
    const beforeW = await w.saveOf(WL);
    const beforeL = await w.saveOf(LL);
    check('fallback: у игроков нет крепости',
      fortressOfSave(beforeW.save) === null && fortressOfSave(beforeL.save) === null);
    const desc = clans.seasonDescriptor(T0);
    clans._setNow(desc.endsAt + 60 * 1000);
    await w.req('GET', '/clan/season');
    const sW = await w.saveOf(WL);
    const sL = await w.saveOf(LL);
    const wCapGold = dailyPrize.storageCapacityOfSave(beforeW.save, 'gold');
    const wCapElixir = dailyPrize.storageCapacityOfSave(beforeW.save, 'elixir');
    const lCapGold = dailyPrize.storageCapacityOfSave(beforeL.save, 'gold');
    const lCapElixir = dailyPrize.storageCapacityOfSave(beforeL.save, 'elixir');
    check('fallback (победа): склады до 100% ёмкости, +25 алмазов в resources',
      sW.save.resources.gold === Math.max(beforeW.save.resources.gold, wCapGold) &&
      sW.save.resources.elixir === Math.max(beforeW.save.resources.elixir, wCapElixir) &&
      sW.save.resources.gems === beforeW.save.resources.gems + 25 &&
      fortressOfSave(sW.save) === null,
      { before: beforeW.save.resources, after: sW.save.resources, caps: [wCapGold, wCapElixir] });
    check('fallback (поражение): склады до max(текущий, min(cap, floor(cap*0.25))), алмазы не тронуты',
      sL.save.resources.gold === Math.max(beforeL.save.resources.gold, Math.min(lCapGold, Math.floor(lCapGold * 0.25))) &&
      sL.save.resources.elixir === Math.max(beforeL.save.resources.elixir, Math.min(lCapElixir, Math.floor(lCapElixir * 0.25))) &&
      sL.save.resources.gems === beforeL.save.resources.gems &&
      fortressOfSave(sL.save) === null,
      { before: beforeL.save.resources, after: sL.save.resources, caps: [lCapGold, lCapElixir] });
    const wLedger = clanwarLedgerOf(w, WL);
    const lLedger = clanwarLedgerOf(w, LL);
    check('fallback ledger: toFortress=false',
      !!wLedger && !!wLedger.reward && wLedger.reward.toFortress === false &&
      !!lLedger && !!lLedger.reward && lLedger.reward.toFortress === false,
      { win: wLedger && wLedger.reward, lose: lLedger && lLedger.reward });
    const stWAfter = await w.state(WL);
    const stLAfter = await w.state(LL);
    check('fallback lastWar.reward.toFortress=false',
      stWAfter.json.lastWar && stWAfter.json.lastWar.reward && stWAfter.json.lastWar.reward.toFortress === false &&
      stLAfter.json.lastWar && stLAfter.json.lastWar.reward && stLAfter.json.lastWar.reward.toFortress === false,
      { win: stWAfter.json.lastWar && stWAfter.json.lastWar.reward, lose: stLAfter.json.lastWar && stLAfter.json.lastWar.reward });
    await w.close();
  }

  /* ================================================================== */
  /* 10. Подкрепления: запрос, отмена, донат, заполнение крепости        */
  /* ================================================================== */
  {
    const w = await startWorld();
    let now = T0;
    clans._setNow(now);
    const advance = (ms) => { now += ms; clans._setNow(now); };
    check('тестовые юниты для подкреплений найдены',
      !!LIGHT_UNIT && !!MEDIUM_UNIT && MEDIUM_UNIT !== LIGHT_UNIT && MEDIUM_HOUSING >= 2,
      { light: LIGHT_UNIT, medium: MEDIUM_UNIT, h: MEDIUM_HOUSING });
    const donorArmy = {};
    donorArmy[LIGHT_UNIT] = FORTRESS_CAP - MEDIUM_HOUSING;
    donorArmy[MEDIUM_UNIT] = 1;
    const L = await w.mkPlayer('РукЛидер', { gems: 100, th: 4 });
    const R = await w.mkPlayer('РукПолучатель', { gems: 100, th: 4 });
    const D = await w.mkPlayer('РукДонор', { gems: 100, th: 4, army: donorArmy });
    const N = await w.mkPlayer('РукБезКрепости', { gems: 100, th: 4, noFortress: true });
    const X = await w.mkPlayer('РукЧужой', { gems: 100, th: 4 });
    const cid = (await w.createClan(L, 'Клан Рукопашной', 'REIN')).json.clanId;
    for (const p of [R, D, N]) await w.joinByApply(L, cid, p);

    const stL0 = await w.state(L);
    check('state.fortress: своя крепость, capacity=20, used=0, free=20',
      !!stL0.json.fortress && stL0.json.fortress.hasFortress === true &&
      stL0.json.fortress.capacity === FORTRESS_CAP && stL0.json.fortress.used === 0 &&
      stL0.json.fortress.free === FORTRESS_CAP && Array.isArray(stL0.json.fortress.garrison),
      stL0.json.fortress);
    const stN0 = await w.state(N);
    check('state.fortress без крепости: hasFortress=false, free=20, garrison=[]',
      !!stN0.json.fortress && stN0.json.fortress.hasFortress === false &&
      stN0.json.fortress.capacity === FORTRESS_CAP && stN0.json.fortress.used === 0 &&
      stN0.json.fortress.free === FORTRESS_CAP && stN0.json.fortress.garrison.length === 0,
      stN0.json.fortress);

    const outReq = await w.api(X, 'reinforce/request', {});
    check('reinforce/request: не участник клана -> 403 not_in_clan', isErr(outReq, 'not_in_clan', [403]), outReq.json);
    const nReq = await w.api(N, 'reinforce/request', {});
    check('reinforce/request без крепости -> 409 no_fortress', isErr(nReq, 'no_fortress', [409]), nReq.json);

    const r1 = await w.api(R, 'reinforce/request', {});
    check('reinforce/request успешен: requestId и свежий state',
      r1.status === 200 && r1.json.ok && typeof r1.json.requestId === 'string' &&
      r1.json.requestId.indexOf('msg_') === 0 && !!r1.json.state, r1.json);
    const rid1 = r1.json.requestId;
    const chatR1 = r1.json.state && r1.json.state.chat.find(m => m.id === rid1);
    check('state.chat: запрос kind=request, mine=true, open=true, remaining=20, без player-ключей',
      !!chatR1 && chatR1.kind === 'request' && chatR1.mine === true && chatR1.open === true &&
      chatR1.remaining === FORTRESS_CAP && chatR1.text === 'Просит подкрепление в Небесную крепость' &&
      r1.raw.indexOf(R.player) < 0 && r1.raw.indexOf('"player":') < 0, chatR1);
    const stOther1 = await w.state(L);
    const chatL1 = stOther1.json.chat.find(m => m.id === rid1);
    check('state.chat у соклановца: mine=false, open=true, remaining=20',
      !!chatL1 && chatL1.mine === false && chatL1.open === true && chatL1.remaining === FORTRESS_CAP, chatL1);
    check('state.chat не содержит player-ключей', stOther1.raw.indexOf('"player":') < 0);

    const chatText = await w.api(L, 'chat', { text: 'Привет, клан' });
    check('чат: текстовое сообщение отправлено', chatText.status === 200 && chatText.json.ok, chatText.json);
    const stText = await w.state(L);
    const textMsg = stText.json.chat.find(m => m.text === 'Привет, клан');
    check('state.chat: текст kind=text, mine=true, open=false, remaining=0',
      !!textMsg && textMsg.kind === 'text' && textMsg.mine === true &&
      textMsg.open === false && textMsg.remaining === 0 && stText.raw.indexOf(L.player) < 0, textMsg);

    const rDup = await w.api(R, 'reinforce/request', {});
    check('повторный запрос при открытом -> 409 already_requested с requestId',
      isErr(rDup, 'already_requested', [409]) && rDup.json.requestId === rid1, rDup.json);
    const cancelWrong = await w.api(R, 'reinforce/cancel', { requestId: 'msg_nope' });
    check('отмена несуществующего запроса -> 404 request_not_found',
      isErr(cancelWrong, 'request_not_found', [404]), cancelWrong.json);
    const cancel1 = await w.api(R, 'reinforce/cancel', { requestId: rid1 });
    const cancelChat = cancel1.json && cancel1.json.state && cancel1.json.state.chat.find(m => m.id === rid1);
    check('отмена запроса: closed=1 и state с open=false',
      cancel1.status === 200 && cancel1.json.ok && cancel1.json.closed === 1 &&
      !!cancelChat && cancelChat.open === false, cancel1.json);
    const rCd = await w.api(R, 'reinforce/request', {});
    check('повторный запрос в течение 60с -> 409 reinforce_cooldown с retryAt',
      isErr(rCd, 'reinforce_cooldown', [409]) && Number(rCd.json.retryAt) > now, rCd.json);
    advance(61 * 1000);
    const r2 = await w.api(R, 'reinforce/request', {});
    check('после 60с запрос снова успешен',
      r2.status === 200 && r2.json.ok && typeof r2.json.requestId === 'string', r2.json);
    const rid2 = r2.json.requestId;

    const donBadUnit = await w.api(D, 'reinforce/donate', { requestId: rid2, unitId: 'no_such_unit', count: 1 });
    check('donate: неизвестный unitId -> 400 bad_unit', isErr(donBadUnit, 'bad_unit', [400]), donBadUnit.json);
    const donBadCount0 = await w.api(D, 'reinforce/donate', { requestId: rid2, unitId: LIGHT_UNIT, count: 0 });
    const donBadCountBig = await w.api(D, 'reinforce/donate', { requestId: rid2, unitId: LIGHT_UNIT, count: 1001 });
    const donBadCountFrac = await w.api(D, 'reinforce/donate', { requestId: rid2, unitId: LIGHT_UNIT, count: 1.5 });
    check('donate: count вне 1..1000/дробный -> 400 bad_count',
      isErr(donBadCount0, 'bad_count', [400]) && isErr(donBadCountBig, 'bad_count', [400]) &&
      isErr(donBadCountFrac, 'bad_count', [400]),
      { a: donBadCount0.json, b: donBadCountBig.json, c: donBadCountFrac.json });
    const donSelf = await w.api(R, 'reinforce/donate', { requestId: rid2, unitId: LIGHT_UNIT, count: 1 });
    check('donate: в свой запрос -> 400 self_donate', isErr(donSelf, 'self_donate', [400]), donSelf.json);
    const donNoReq = await w.api(D, 'reinforce/donate', { requestId: 'msg_missing', unitId: LIGHT_UNIT, count: 1 });
    check('donate: неизвестный запрос -> 404 request_not_found', isErr(donNoReq, 'request_not_found', [404]), donNoReq.json);
    const donOutsider = await w.api(X, 'reinforce/donate', { requestId: rid2, unitId: LIGHT_UNIT, count: 1 });
    check('donate: не участник клана -> 403 not_in_clan', isErr(donOutsider, 'not_in_clan', [403]), donOutsider.json);

    let rSave = await w.saveOf(R);
    let dSave = await w.saveOf(D);
    check('до доната: гарнизон пуст, армия донора на месте',
      Object.keys(garrisonOfSave(rSave.save)).length === 0 &&
      dSave.save.army[LIGHT_UNIT] === FORTRESS_CAP - MEDIUM_HOUSING &&
      dSave.save.army[MEDIUM_UNIT] === 1,
      { g: garrisonOfSave(rSave.save), army: dSave.save.army });
    const over1 = await w.api(D, 'reinforce/donate', { requestId: rid2, unitId: MEDIUM_UNIT, count: 100 });
    check('donate: переполнение -> 409 fortress_full с remaining и maxCount',
      isErr(over1, 'fortress_full', [409]) && over1.json.remaining === FORTRESS_CAP &&
      over1.json.maxCount === Math.floor(FORTRESS_CAP / MEDIUM_HOUSING), over1.json);

    const don1 = await w.api(D, 'reinforce/donate', { requestId: rid2, unitId: LIGHT_UNIT, count: 2 });
    const don1Chat = don1.json && don1.json.state && don1.json.state.chat.find(m => m.id === rid2);
    check('donate успешен: списано у донора, добавлено в гарнизон, remaining=18, state свежий',
      don1.status === 200 && don1.json.ok && don1.json.donated &&
      don1.json.donated.unitId === LIGHT_UNIT && don1.json.donated.count === 2 &&
      don1.json.donated.housing === 2 && don1.json.remaining === FORTRESS_CAP - 2 &&
      don1.json.requestOpen === true && !!don1Chat && don1Chat.open === true &&
      don1Chat.remaining === FORTRESS_CAP - 2,
      don1.json);
    rSave = await w.saveOf(R);
    dSave = await w.saveOf(D);
    check('после доната: армия донора -2, гарнизон получателя 2',
      dSave.save.army[LIGHT_UNIT] === FORTRESS_CAP - MEDIUM_HOUSING - 2 &&
      garrisonOfSave(rSave.save)[LIGHT_UNIT] === 2,
      { army: dSave.save.army, g: garrisonOfSave(rSave.save) });
    const stR1 = await w.state(R);
    check('state.fortress получателя: used=2, free=18, garrison с housing',
      stR1.json.fortress.used === 2 && stR1.json.fortress.free === FORTRESS_CAP - 2 &&
      stR1.json.fortress.garrison.some(x => x.unitId === LIGHT_UNIT && x.count === 2 && x.housing === 1),
      stR1.json.fortress);

    const notEnough = await w.api(D, 'reinforce/donate', { requestId: rid2, unitId: LIGHT_UNIT, count: 18 });
    check('donate: не хватает войск -> 409 not_enough_troops', isErr(notEnough, 'not_enough_troops', [409]), notEnough.json);
    rSave = await w.saveOf(R);
    dSave = await w.saveOf(D);
    check('после not_enough_troops: армия и гарнизон без изменений',
      dSave.save.army[LIGHT_UNIT] === FORTRESS_CAP - MEDIUM_HOUSING - 2 &&
      garrisonOfSave(rSave.save)[LIGHT_UNIT] === 2 && !garrisonOfSave(rSave.save)[MEDIUM_UNIT],
      { army: dSave.save.army, g: garrisonOfSave(rSave.save) });

    const freeAfterFirst = FORTRESS_CAP - 2;
    const over2 = await w.api(D, 'reinforce/donate', {
      requestId: rid2, unitId: MEDIUM_UNIT, count: Math.floor(freeAfterFirst / MEDIUM_HOUSING) + 1
    });
    check('donate: частичное переполнение -> 409 fortress_full с remaining/maxCount',
      isErr(over2, 'fortress_full', [409]) && over2.json.remaining === freeAfterFirst &&
      over2.json.maxCount === Math.floor(freeAfterFirst / MEDIUM_HOUSING), over2.json);

    const don2 = await w.api(D, 'reinforce/donate', { requestId: rid2, unitId: MEDIUM_UNIT, count: 1 });
    const remAfter2 = FORTRESS_CAP - 2 - MEDIUM_HOUSING;
    check('donate среднего юнита: remaining уменьшился на housing, запрос ещё открыт',
      don2.status === 200 && don2.json.ok && don2.json.remaining === remAfter2 &&
      don2.json.requestOpen === true && don2.json.donated.housing === MEDIUM_HOUSING, don2.json);

    const fillCount = FORTRESS_CAP - 2 - MEDIUM_HOUSING;
    const don3 = await w.api(D, 'reinforce/donate', { requestId: rid2, unitId: LIGHT_UNIT, count: fillCount });
    const don3Chat = don3.json && don3.json.state && don3.json.state.chat.find(m => m.id === rid2);
    check('заполнение крепости до 20: remaining=0, requestOpen=false, запрос закрыт',
      don3.status === 200 && don3.json.ok && don3.json.remaining === 0 &&
      don3.json.requestOpen === false && !!don3Chat && don3Chat.open === false, don3.json);
    rSave = await w.saveOf(R);
    dSave = await w.saveOf(D);
    check('после заполнения: гарнизон 20 мест, у донора войска списаны (ключи удалены)',
      garrisonOfSave(rSave.save)[LIGHT_UNIT] === fillCount + 2 &&
      garrisonOfSave(rSave.save)[MEDIUM_UNIT] === 1 &&
      dSave.save.army[LIGHT_UNIT] === undefined && dSave.save.army[MEDIUM_UNIT] === undefined,
      { g: garrisonOfSave(rSave.save), army: dSave.save.army });
    const stRFull = await w.state(R);
    check('state.fortress после заполнения: used=20, free=0',
      stRFull.json.fortress.used === FORTRESS_CAP && stRFull.json.fortress.free === 0, stRFull.json.fortress);

    const rFull = await w.api(R, 'reinforce/request', {});
    check('request при заполненной крепости -> 409 fortress_full remaining=0',
      isErr(rFull, 'fortress_full', [409]) && rFull.json.remaining === 0, rFull.json);
    const donClosed = await w.api(D, 'reinforce/donate', { requestId: rid2, unitId: LIGHT_UNIT, count: 1 });
    check('donate в закрытый запрос -> 404 request_not_found',
      isErr(donClosed, 'request_not_found', [404]), donClosed.json);
    await w.close();
  }

  /* ================================================================== */
  /* 11. Подкрепления: leave/kick, истечение 24ч, no_fortress, flagged   */
  /* ================================================================== */
  {
    const w = await startWorld();
    let now = T0;
    clans._setNow(now);
    const advance = (ms) => { now += ms; clans._setNow(now); };
    const L = await w.mkPlayer('ЖизньЛидер', { gems: 100, th: 4 });
    const K = await w.mkPlayer('ЖизньКик', { gems: 100, th: 4 });
    const M = await w.mkPlayer('ЖизньВыход', { gems: 100, th: 4 });
    const E = await w.mkPlayer('ЖизньСрок', { gems: 100, th: 4 });
    const G = await w.mkPlayer('ЖизньБезКреп', { gems: 100, th: 4 });
    const D = await w.mkPlayer('ЖизньДонор', { gems: 100, th: 4, army: { [LIGHT_UNIT]: 5 } });
    const cid = (await w.createClan(L, 'Клан Жизни', 'LIFE')).json.clanId;
    for (const p of [K, M, E, G, D]) await w.joinByApply(L, cid, p);
    const clanFile = path.join(w.dir, 'clans', 'clans', cid + '.json');
    const readClan = () => JSON.parse(fs.readFileSync(clanFile, 'utf8'));

    const kReq = await w.api(K, 'reinforce/request', {});
    check('K создал запрос', kReq.status === 200 && kReq.json.ok, kReq.json);
    const ridK = kReq.json.requestId;
    const stL0 = await w.state(L);
    const kMemberId = stL0.json.clan.members.find(m => m.name === K.name).id;
    const kickK = await w.api(L, 'kick', { memberId: kMemberId });
    check('кик участника закрывает его открытый запрос',
      kickK.status === 200 && kickK.json.ok &&
      kickK.json.state && kickK.json.state.chat.find(m => m.id === ridK).open === false,
      kickK.json);
    const afterKickClan = readClan();
    const kMsg = afterKickClan.chat.find(m => m.id === ridK);
    check('kick: requestOpen=false/requestClosedAt сохранены в клане',
      !!kMsg && kMsg.requestOpen === false && kMsg.requestClosedAt === now, kMsg);

    const mReq = await w.api(M, 'reinforce/request', {});
    const ridM = mReq.json && mReq.json.requestId;
    const leaveM = await w.api(M, 'leave', {});
    const stAfterLeaveL = await w.state(L);
    const leaveChat = stAfterLeaveL.json.chat.find(m => m.id === ridM);
    check('выход участника закрывает его открытый запрос',
      mReq.status === 200 && leaveM.status === 200 && leaveM.json.ok &&
      leaveM.json.state && leaveM.json.state.clan === null &&
      !!leaveChat && leaveChat.open === false,
      { mReq: mReq.json, leave: leaveM.json, chat: leaveChat });
    const afterLeaveClan = readClan();
    const mMsg = afterLeaveClan.chat.find(m => m.id === ridM);
    check('leave: requestOpen=false/requestClosedAt сохранены в клане',
      !!mMsg && mMsg.requestOpen === false && mMsg.requestClosedAt === now, mMsg);

    const eReq = await w.api(E, 'reinforce/request', {});
    const ridE = eReq.json && eReq.json.requestId;
    check('E создал запрос для проверки 24ч', eReq.status === 200 && !!ridE, eReq.json);
    const tBeforeExpire = now;
    advance(24 * 3600 * 1000 + 1000);
    const stExp = await w.state(L);
    const expMsg = stExp.json.chat.find(m => m.id === ridE);
    check('открытый запрос старше 24ч закрывается прунингом',
      !!expMsg && expMsg.open === false && expMsg.remaining === 0, expMsg);
    const afterExpClan = readClan();
    const expStored = afterExpClan.chat.find(m => m.id === ridE);
    check('прунинг 24ч: requestOpen=false, requestClosedAt=t',
      !!expStored && expStored.requestOpen === false && expStored.requestClosedAt === now &&
      now - tBeforeExpire > 24 * 3600 * 1000, expStored);

    const lReq = await w.api(L, 'reinforce/request', {});
    check('лидер создал запрос', lReq.status === 200 && lReq.json.ok, lReq.json);
    const lCancel = await w.api(L, 'reinforce/cancel', {});
    check('отмена без requestId закрывает все открытые запросы игрока',
      lCancel.status === 200 && lCancel.json.ok && lCancel.json.closed === 1 &&
      lCancel.json.state.chat.find(m => m.id === lReq.json.requestId).open === false, lCancel.json);

    /* Получатель с крепостью на момент запроса, но без неё к моменту доната. */
    const gReq = await w.api(G, 'reinforce/request', {});
    const ridG = gReq.json && gReq.json.requestId;
    const gs = await w.saveOf(G);
    const gSave = gs.save;
    gSave.buildings = gSave.buildings.filter(b => !b || (b.type !== 'sky_fortress' && b.type !== 'clan_castle'));
    await w.setSave(G, gSave);
    const gDon = await w.api(D, 'reinforce/donate', { requestId: ridG, unitId: LIGHT_UNIT, count: 1 });
    check('donate получателю без крепости -> 409 no_fortress',
      isErr(gDon, 'no_fortress', [409]), gDon.json);
    const stAfterG = await w.state(L);
    const gMsg = stAfterG.json.chat.find(m => m.id === ridG);
    check('no_fortress закрывает запрос в чате', !!gMsg && gMsg.open === false, gMsg);

    /* flagged получатель: списание у донора откатывается. */
    const eReq2 = await w.api(E, 'reinforce/request', {});
    const ridE2 = eReq2.json && eReq2.json.requestId;
    check('E создал новый запрос после истечения', eReq2.status === 200 && !!ridE2, eReq2.json);
    w.server.cloud.mutateMeta(E.player, function (rec) {
      rec.trust = { suspicious: true, flags: ['test_flag'], at: now, rev: rec.rev };
      return { ok: true };
    });
    const dBefore = await w.saveOf(D);
    const eBefore = await w.saveOf(E);
    const flagRecDon = await w.api(D, 'reinforce/donate', { requestId: ridE2, unitId: LIGHT_UNIT, count: 2 });
    check('donate flagged-получателю -> 403 flagged',
      isErr(flagRecDon, 'flagged', [403]), flagRecDon.json);
    const dAfter = await w.saveOf(D);
    const eAfter = await w.saveOf(E);
    check('flagged-получатель: войска донора возвращены, гарнизон не изменился',
      dAfter.save.army[LIGHT_UNIT] === dBefore.save.army[LIGHT_UNIT] &&
      JSON.stringify(garrisonOfSave(eAfter.save)) === JSON.stringify(garrisonOfSave(eBefore.save)),
      { before: dBefore.save.army, after: dAfter.save.army, g: garrisonOfSave(eAfter.save) });

    w.server.cloud.mutateMeta(D.player, function (rec) {
      rec.trust = { suspicious: true, flags: ['test_flag'], at: now, rev: rec.rev };
      return { ok: true };
    });
    const flaggedDonor = await w.api(D, 'reinforce/donate', { requestId: ridE2, unitId: LIGHT_UNIT, count: 1 });
    check('flagged-донор не может донатить -> 403 flagged',
      isErr(flaggedDonor, 'flagged', [403]), flaggedDonor.json);
    await w.close();
  }

  } finally {
    for (const d of allDirs) {
      try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
    try { clans._resetForTests(); } catch (e) { /* ignore */ }
  }
  console.log('test_clans: ' + ok + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})().catch((e) => {
  console.error(e);
  try { clans._resetForTests(); } catch (e2) { /* ignore */ }
  process.exit(1);
});
