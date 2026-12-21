/* Кланы: создание/заявки/роли/чат/рейтинг/сезонные войны/награды.
 * node tools/test_clans.js */
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createPaymentsServer } = require('../server/payments.js');
const clans = require('../server/clans.js');

let ok = 0, fail = 0;
function check(name, cond, info) {
  if (cond) { ok++; return; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}
function hex(n) { return crypto.randomBytes(n).toString('hex'); }
function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-clans-')); }
function request(port, method, pathname, body) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const req = http.request({
      host: '127.0.0.1', port, method, path: pathname,
      headers: data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}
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
  return {
    v: 1, name: o.name || ('Игрок' + Math.floor(Math.random() * 1e9)),
    playerId: 'p' + now, avatar: '', nameSet: true, nameEdits: 0, namePromptDone: false,
    createdAt: now, lastSeen: now, nextUid: 9,
    resources: { gold: o.gold == null ? 0 : o.gold, elixir: o.elixir == null ? 0 : o.elixir, dark: 0, gems: o.gems == null ? 100 : o.gems },
    xp: 0, xpAwards: {}, builders: 2, lastDaily: 0, lastAd: 0, adDay: '', adCount: 0,
    obstacles: [], lastObstacle: now,
    buildings: [
      { uid: 1, type: 'citadel', x: 20, y: 20, level: th, upTo: null, upEnd: null },
      { uid: 2, type: 'gold_barn', x: 16, y: 16, level: 1, upTo: null, upEnd: null },
      { uid: 3, type: 'ether_storage', x: 24, y: 16, level: 1, upTo: null, upEnd: null },
      { uid: 5, type: 'airship', x: 20, y: 26, level: 1, upTo: null, upEnd: null },
      { uid: 6, type: 'training_yard', x: 12, y: 12, level: 1, upTo: null, upEnd: null },
      { uid: 7, type: 'heroes_hall', x: 26, y: 26, level: 1, upTo: null, upEnd: null },
      { uid: 8, type: 'wall', x: 10, y: 10, level: 1, upTo: null, upEnd: null }
    ],
    army: {}, training: [], heroes: {}, spells: {}, spellQueue: [],
    research: { levels: {}, spells: { levels: {}, migrated: true }, job: null },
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

(async function main() {
  const dir = tmpDir();
  const server = createPaymentsServer({
    PORT: '0', HOST: '127.0.0.1', DATA_DIR: dir,
    VK_APP_ID: '51234567', VK_APP_SECRET: 'clan-test-secret',
    TELEGRAM_BOT_TOKEN: '', ALLOWED_ORIGINS: '*',
    ANALYTICS_DISABLED: '1', MIN_FREE_MB: '0'
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;

  async function mkPlayer(name, o) {
    const player = 'web:' + hex(16);
    const token = hex(32);
    let r = await request(port, 'POST', '/save/register', { player, token });
    if (r.status !== 200) throw new Error('register ' + r.status);
    r = await request(port, 'POST', '/save/put', { player, token, rev: 0, save: mkSave(Object.assign({ name }, o || {})) });
    if (r.status !== 200) throw new Error('put ' + r.status + ' ' + r.raw);
    return { player, token, name, rev: r.json.rev };
  }
  async function saveOf(p) {
    const r = await request(port, 'POST', '/save/get', { player: p.player, token: p.token });
    return r.json;
  }
  async function setSave(p, save) {
    const g = await saveOf(p);
    const r = await request(port, 'POST', '/save/put', { player: p.player, token: p.token, rev: g.rev, save });
    if (r.status !== 200) throw new Error('setSave ' + r.status + ' ' + r.raw);
    p.rev = r.json.rev;
    return g;
  }
  function auth(p) { return { player: p.player, token: p.token }; }
  async function clanApi(p, pathname, body) {
    return request(port, 'POST', '/clan/' + pathname, Object.assign(auth(p), body || {}));
  }

  const t0 = Date.parse('2026-12-21T12:00:00+03:00');
  clans._setNow(t0);

  const A = await mkPlayer('Альфа', { gems: 60, th: 4 });
  const B = await mkPlayer('Браво', { gems: 100, th: 5 });
  const C = await mkPlayer('Чарли', { gems: 100, th: 4 });
  const D = await mkPlayer('Дельта', { gems: 100, th: 4 });
  const low = await mkPlayer('Новичок', { gems: 100, th: 3 });
  const poor = await mkPlayer('Бедный', { gems: 20, th: 4 });

  /* ---- авторизация/валидация/создание ---- */
  {
    const r0 = await request(port, 'POST', '/clan/state', {});
    check('клановый API требует авторизацию', r0.status === 403 && r0.json && r0.json.ok === false, r0.status);
    const rLow = await clanApi(low, 'create', { name: 'Низкая Цитадель', tag: 'LOW' });
    check('создание клана: нужна Цитадель 4', rLow.status === 400 && rLow.json.error === 'need_citadel', rLow.json);
    const rPoor = await clanApi(poor, 'create', { name: 'Без Алмазов', tag: 'P0OR' });
    check('создание клана: нужно 50 алмазов', rPoor.status === 400 && rPoor.json.error === 'need_gems', rPoor.json);
    const rBad = await clanApi(B, 'create', { name: 'a', tag: 'X' });
    check('создание: невалидное имя/тег отклоняется', rBad.status === 400, rBad.json);
    const rLink = await clanApi(B, 'create', { name: 'Клан http://vk.com', tag: 'SKY2' });
    check('создание: ссылки/запрещённые имена отклоняются', rLink.status === 400, rLink.json);
    const rTag = await clanApi(B, 'create', { name: 'Норм Клан', tag: 'ADM' });
    check('создание: зарезервированный тег отклоняется', rTag.status === 400 && rTag.json.error === 'tag_reserved', rTag.json);
  }

  /* ---- создание клана A, списание 50 алмазов ---- */
  let clanAId = '';
  {
    const r = await clanApi(A, 'create', { name: 'Небесные Волки', tag: 'WOLF', description: 'Дружный клан' });
    check('создание клана успешно', r.status === 200 && r.json.ok === true && !!r.json.clanId, r.json);
    clanAId = r.json.clanId;
    const s = await saveOf(A);
    check('за создание списано 50 алмазов (60 -> 10)', s.save.resources.gems === 10, s.save.resources.gems);
    check('лидер созданного клана — создатель, роль leader',
      r.json.state && r.json.state.clan && r.json.state.clan.members.length === 1 &&
      r.json.state.role === 'leader' && r.json.state.clan.members[0].role === 'leader',
      r.json.state && r.json.state.role);
    check('публичный ответ не содержит player-ключей',
      r.raw.indexOf('web:') < 0 && r.raw.indexOf(A.player) < 0 && r.raw.indexOf(A.token) < 0);
    const dup = await clanApi(B, 'create', { name: 'Небесные Волки', tag: 'WOLF2' });
    check('дубликат названия клана отклоняется', dup.status === 409 && dup.json.error === 'name_taken', dup.json);
    const dupTag = await clanApi(B, 'create', { name: 'Другие Волки', tag: 'WOLF' });
    check('дубликат тега клана отклоняется', dupTag.status === 409 && dupTag.json.error === 'tag_taken', dupTag.json);
  }

  /* ---- заявки, сообщение, принятие, роли ---- */
  let appB = '';
  {
    const r = await clanApi(B, 'apply', { clanId: clanAId, message: 'Привет! Хочу в клан' });
    check('заявка с сообщением отправляется', r.status === 200 && r.json.ok, r.json);
    appB = r.json.applicationId;
    const rDup = await clanApi(B, 'apply', { clanId: clanAId, message: 'ещё раз' });
    check('повторная заявка в тот же клан отклоняется', rDup.status === 409 && rDup.json.error === 'already_applied', rDup.json);
    const stA = await clanApi(A, 'state');
    check('лидер видит заявку с сообщением и именем',
      stA.json.applications.length === 1 && stA.json.applications[0].message === 'Привет! Хочу в клан' &&
      stA.json.applications[0].name === 'Браво', stA.json.applications);
    const stB = await clanApi(B, 'state');
    check('обычный игрок не видит заявки клана (не участник)', stB.json.applications.length === 0 && stB.json.clan === null, stB.json.applications);
    const accept = await clanApi(A, 'accept', { applicationId: appB });
    check('лидер принимает заявку', accept.status === 200 && accept.json.ok, accept.json);
    const stB2 = await clanApi(B, 'state');
    check('принятый игрок в клане с ролью member', stB2.json.role === 'member' && stB2.json.clan.members.length === 2, stB2.json.role);
    const stA2 = await clanApi(A, 'state');
    check('в составе клана нет внутренних ключей', stA2.raw.indexOf('web:') < 0 && stA2.raw.indexOf(A.player) < 0 && stA2.raw.indexOf(B.player) < 0);
  }

  /* ---- чат и фильтрация ---- */
  {
    const r = await clanApi(B, 'chat', { text: 'Привет всем!' });
    check('участник пишет в общий чат', r.status === 200 && r.json.ok && r.json.message.text === 'Привет всем!', r.json);
    clans._setNow(t0 + 2000);
    const rLink = await clanApi(B, 'chat', { text: 'заходи на http://vk.com/x' });
    check('ссылка в чате отклоняется', rLink.status === 400 && rLink.json.error === 'message_forbidden', rLink.json);
    const rForbid = await clanApi(A, 'chat', { text: 'тут мат хуй' });
    check('запрещённые слова в чате отклоняются', rForbid.status === 400 && rForbid.json.error === 'message_forbidden', rForbid.json);
    const st = await clanApi(A, 'state');
    check('чат виден участникам без player-ключей',
      st.json.chat.length === 1 && st.json.chat[0].text === 'Привет всем!' &&
      st.raw.indexOf(A.player) < 0 && st.raw.indexOf('"player":') < 0, st.json.chat);
  }

  /* ---- офицеры/кик/лидер/передача ---- */
  {
    const stA = await clanApi(A, 'state');
    const mB = stA.json.clan.members.find(m => m.name === 'Браво');
    check('у участника есть публичный memberId', !!mB && /^m_[a-f0-9]+$/.test(mB.id), mB);
    const promote = await clanApi(A, 'role', { memberId: mB.id, role: 'officer' });
    check('лидер назначает офицера', promote.status === 200 && promote.json.ok, promote.json);
    const chat2 = await clanApi(A, 'chat', { text: 'Офицер на связи' });
    check('офицер/лидер может писать', chat2.status === 200, chat2.json);
    // третий игрок C подаёт заявку и офицер её принимает
    const applyC = await clanApi(C, 'apply', { clanId: clanAId, message: 'Меня возьмите' });
    const accC = await clanApi(B, 'accept', { applicationId: applyC.json.applicationId });
    check('офицер может принимать заявки', accC.status === 200 && accC.json.ok, accC.json);
    const stA2 = await clanApi(A, 'state');
    const mB2 = stA2.json.clan.members.find(m => m.name === 'Браво');
    const mC = stA2.json.clan.members.find(m => m.name === 'Чарли');
    const offRole = await clanApi(B, 'role', { memberId: mC.id, role: 'officer' });
    check('офицер не может назначать офицеров', offRole.status === 403 && offRole.json.error === 'not_leader', offRole.json);
    const offKickLeader = await clanApi(B, 'kick', { memberId: stA2.json.memberId || stA2.json.clan.members.find(m => m.role === 'leader').id });
    check('офицер не может исключить лидера', offKickLeader.status === 403, offKickLeader.json);
    const offKick = await clanApi(B, 'kick', { memberId: mC.id });
    check('офицер может исключить обычного участника', offKick.status === 200 && offKick.json.ok, offKick.json);
    const rejoin = await clanApi(C, 'apply', { clanId: clanAId });
    check('после исключения действует кулдаун на вступление', rejoin.status === 409 && rejoin.json.error === 'cooldown', rejoin.json);
    const transfer = await clanApi(A, 'transfer', { memberId: mB2.id });
    check('лидер передаёт лидерство', transfer.status === 200 && transfer.json.ok, transfer.json);
    const stA3 = await clanApi(A, 'state');
    const stB3 = await clanApi(B, 'state');
    check('после передачи: B — лидер, A — офицер',
      stB3.json.role === 'leader' && stA3.json.role === 'officer', { a: stA3.json.role, b: stB3.json.role });
  }

  /* ---- приглашение/создание второго клана и война ---- */
  let clanBId = '';
  {
    clans._setNow(t0 + 5000);
    // B — лидер клана A; создадим клан B игроком D
    const r = await clanApi(D, 'create', { name: 'Грозовые Птицы', tag: 'BIRD', description: 'Война!' });
    check('второй клан создан', r.status === 200 && r.json.ok, r.json);
    clanBId = r.json.clanId;
    const applyB = await clanApi(B, 'apply', { clanId: clanBId, message: 'вступить' });
    // B в клане A, не может подать заявку
    check('игрок из одного клана не может подать заявку в другой', applyB.status === 403 || applyB.status === 409, applyB.json);
    // примем A в клан B? A пока в клане A; создадим игрока E для клана B
    const E = await mkPlayer('Эхо', { gems: 100, th: 4 });
    const extras = [];
    for (const nm of ['Фокстрот', 'Гамма', 'Харитон']) {
      const ex = await mkPlayer(nm, { gems: 100, th: 4 });
      const ap = await clanApi(ex, 'apply', { clanId: clanBId, message: 'в строй' });
      const ac = await clanApi(D, 'accept', { applicationId: ap.json.applicationId });
      if (ac.status !== 200 || !ac.json.ok) throw new Error('extra join failed');
      extras.push(ex);
    }
    const applyE = await clanApi(E, 'apply', { clanId: clanBId, message: 'второй' });
    const accE = await clanApi(D, 'accept', { applicationId: applyE.json.applicationId });
    check('второй клан набирает участников (5 бойцов)', accE.status === 200 && accE.json.ok, accE.json);
    // сохранить для дальнейших проверок
    global.__testPlayers = { A, B, C, D, E, extras, clanAId, clanBId };
  }
  const { A: PA, B: PB, D: PD, E: PE, clanAId: cA, clanBId: cB } = global.__testPlayers;

  /* обновим сейв B, чтобы у него был TH4 (он уже 5) */
  {
    const stA = await clanApi(PA, 'state');
    const leaderA = stA.json.clan.members.find(m => m.role === 'leader');
    const offA = stA.json.clan.members.find(m => m.role === 'officer');
    // Для войны нужен лидер/офицер; в клане A лидер B, офицер A
    const rosterA = [leaderA.id, offA.id].filter(Boolean);
    const enter1 = await clanApi(PA, 'war/enter', { roster: rosterA });
    check('клан A входит в войну и ждёт соперника', enter1.status === 200 && enter1.json.ok && enter1.json.waiting === true, enter1.json);
    const stB = await clanApi(PD, 'state');
    const rosterB = stB.json.clan.members.map(m => m.id);
    const enter2 = await clanApi(PD, 'war/enter', { roster: rosterB });
    check('кланы подобраны в пару при входе второго', enter2.status === 200 && enter2.json.ok && enter2.json.matched === true, enter2.json);
    const stA2 = await clanApi(PA, 'state');
    const war = stA2.json.war;
    check('матч создан, зеркала соперника доступны', war.matched && war.match && war.match.defenders.length === 5 &&
      war.match.opponent.tag === 'BIRD', war.match && { defenders: war.match.defenders.length, opp: war.match.opponent });
    check('зеркала не раскрывают player-ключи', stA2.raw.indexOf('web:') < 0);

    /* зеркало заморожено: улучшим башню/ратушу в сейве PD и проверим старый th/mirror */
    const beforeTarget = await clanApi(PA, 'war/target', { mirrorId: war.match.defenders[0].mirrorId });
    check('цель зеркала отдаётся для боя', beforeTarget.status === 200 && beforeTarget.json.ok && beforeTarget.json.opponent.buildings.length >= 2, beforeTarget.json);
    const mirThBefore = beforeTarget.json.opponent.th;
    const gD = await saveOf(PD);
    gD.save.buildings.find(b => b.type === 'citadel').level = 6;
    gD.save.name = 'НовоеИмя';
    await request(port, 'POST', '/save/put', { player: PD.player, token: PD.token, rev: gD.rev, save: gD.save });
    const afterTarget = await clanApi(PA, 'war/target', { mirrorId: war.match.defenders[0].mirrorId });
    check('зеркало заморожено: улучшение базы после старта войны не меняет зеркало',
      afterTarget.status === 200 && afterTarget.json.opponent.th === mirThBefore &&
      afterTarget.json.opponent.name !== 'НовоеИмя', { before: mirThBefore, after: afterTarget.json.opponent && afterTarget.json.opponent.th, name: afterTarget.json.opponent && afterTarget.json.opponent.name });

    /* результат боя, лимиты, идемпотентность */
    const mirrorId = war.match.defenders[0].mirrorId;
    const res1 = await clanApi(PA, 'war/result', { mirrorId, attackId: 'attack_0001', stars: 3 });
    check('результат войны засчитан (3★ = 3 очка)', res1.status === 200 && res1.json.ok && res1.json.points === 3 && res1.json.pointsSelf === 3, res1.json);
    const dupRes = await clanApi(PA, 'war/result', { mirrorId, attackId: 'attack_0001', stars: 3 });
    check('повтор attackId идемпотентен (очки не удваиваются)', dupRes.status === 200 && dupRes.json.duplicate === true, dupRes.json);
    const pairRes = await clanApi(PA, 'war/result', { mirrorId, attackId: 'attack_0002', stars: 2 });
    check('повторная атака того же зеркала в тот же день запрещена', pairRes.status === 409 && pairRes.json.error === 'pair_limit', pairRes.json);
    const stAfter = await clanApi(PA, 'state');
    check('очки клана обновлены', stAfter.json.war.match.pointsSelf === 3 && stAfter.json.war.match.myStats.points === 3 &&
      stAfter.json.war.match.attacksToday === 1, stAfter.json.war.match);

    /* дневной лимит атак (5) */
    for (let i = 1; i < 5; i++) {
      const mir = war.match.defenders[i].mirrorId;
      const rr = await clanApi(PA, 'war/result', { mirrorId: mir, attackId: 'attack_001' + i, stars: 1 });
      if (i === 1) check('вторая цель доступна в тот же день', rr.status === 200 && rr.json.ok, rr.json);
      else if (rr.status !== 200 || !rr.json.ok) { check('цель ' + i + ' доступна в тот же день', false, rr.json); }
    }
    const over = await clanApi(PA, 'war/result', { mirrorId, attackId: 'attack_9999', stars: 1 });
    check('дневной лимит 5 атак работает', over.status === 409 && over.json.error === 'attack_limit', over.json);
  }

  /* ---- рейтинг и список ---- */
  {
    const list = await request(port, 'GET', '/clan/list?q=' + encodeURIComponent('волк'));
    check('поиск клана по названию', list.status === 200 && list.json.ok && list.json.clans.length === 1 &&
      list.json.clans[0].id === cA && list.json.clans[0].members === 2, list.json);
    const rating = await request(port, 'GET', '/clan/rating');
    check('рейтинг кланов доступен публично', rating.status === 200 && rating.json.clans.length === 2 &&
      rating.json.clans.every(c => c.rank > 0 && typeof c.rating === 'number'), rating.json);
    check('рейтинг не раскрывает player-ключи', rating.raw.indexOf('web:') < 0 && rating.raw.indexOf('vk:') < 0 && rating.raw.indexOf('tg:') < 0);
  }

  /* ---- окончание сезона: победитель/проигравший, награды, рейтинг ---- */
  {
    const before = await saveOf(PD); // клан B (проигрывает 0:5)
    const gDBefore = before.save.trophies;
    const desc = clans.seasonDescriptor(t0 + 5000);
    clans._setNow(desc.endsAt + 60 * 1000);
    const endState = await request(port, 'GET', '/clan/season');
    check('новый сезон начался после окончания 10-дневного', endState.status === 200 && endState.json.seasonId !== desc.seasonId &&
      endState.json.startsAt === desc.endsAt, { old: desc, now: endState.json });
    // запрос состояния игрока клана A (лидер B? будем смотреть от PA/ PB)
    const stWinner = await clanApi(PB, 'state');
    const stLoser = await clanApi(PD, 'state');
    check('у победителя зафиксирован результат win', stWinner.json.lastWar && stWinner.json.lastWar.outcome === 'win', stWinner.json.lastWar);
    check('у проигравшего зафиксирован результат lose', stLoser.json.lastWar && stLoser.json.lastWar.outcome === 'lose', stLoser.json.lastWar);
    // награды: победитель получил 25 алмазов и полные склады; проигравший 25% складов
    const sWinner = await saveOf(PB); // PB в клане A (лидер) — участник ростера
    const sLoser = await saveOf(PD);
    const dailyPrize = require('../server/daily_prize.js');
    const winCapGold = dailyPrize.storageCapacityOfSave(sWinner.save, 'gold');
    const winCapElixir = dailyPrize.storageCapacityOfSave(sWinner.save, 'elixir');
    const loseCapGold = dailyPrize.storageCapacityOfSave(sLoser.save, 'gold');
    const loseCapElixir = dailyPrize.storageCapacityOfSave(sLoser.save, 'elixir');
    check('победитель получил +25 алмазов', sWinner.save.resources.gems === 125, sWinner.save.resources.gems);
    check('победителю заполнены склады на 100% ёмкости',
      sWinner.save.resources.gold === winCapGold && sWinner.save.resources.elixir === winCapElixir,
      { gold: sWinner.save.resources.gold, elixir: sWinner.save.resources.elixir, caps: [winCapGold, winCapElixir] });
    check('проигравший получил 25% от вместимости складов',
      sLoser.save.resources.gold === Math.floor(loseCapGold * 0.25) &&
      sLoser.save.resources.elixir === Math.floor(loseCapElixir * 0.25),
      { gold: sLoser.save.resources.gold, elixir: sLoser.save.resources.elixir, caps: [loseCapGold, loseCapElixir] });
    check('рейтинг клана-победителя вырос, проигравшего упал',
      stWinner.json.clan.rating === 1050 && stLoser.json.clan.rating === 970,
      { win: stWinner.json.clan.rating, lose: stLoser.json.clan.rating });
    // повторный запрос не начисляет награды второй раз
    const again = await clanApi(PB, 'state');
    const sWinner2 = await saveOf(PB);
    check('повторное завершение сезона не дублирует награды', sWinner2.save.resources.gems === 125 && again.json.lastWar.outcome === 'win', sWinner2.save.resources.gems);
    // в следующем сезоне можно снова вступить в войну
    const stNew = await clanApi(PA, 'state');
    check('в новом сезоне клан ещё не в войне', stNew.json.war.entered === false && stNew.json.war.phase === 'active', stNew.json.war);
  }

  /* ---- удаление данных игрока вычищает из клана ---- */
  {
    const stB = await clanApi(PB, 'state');
    const m = stB.json.clan.members.find(x => x.name === 'Эхо');
    // E в клане B; удалим данные E через /save/delete
    const del = await request(port, 'POST', '/save/delete', { player: PE.player, token: PE.token });
    check('удаление данных игрока работает', del.status === 200 && del.json && del.json.ok === true, del.json);
    const stB2 = await clanApi(PD, 'state');
    check('удалённый игрок исчез из состава клана',
      stB2.json.clan.members.length === 4 && stB2.json.clan.members.every(x => x.name !== 'Эхо') &&
      stB2.json.clan.members.some(x => x.role === 'leader'), stB2.json.clan.members.map(x => x.name));
  }

  /* ---- приглашение игрока лидером/офицером ---- */
  {
    const Inv = await mkPlayer('Зета', { gems: 100, th: 4 });
    const inv = await clanApi(PD, 'invite', { name: 'Зета' });
    check('лидер приглашает игрока по имени', inv.status === 200 && inv.json.ok && !!inv.json.inviteId, inv.json);
    const stInv = await clanApi(Inv, 'state');
    check('приглашённый видит приглашение в клан',
      stInv.json.clan === null && stInv.json.invites.length === 1 &&
      stInv.json.invites[0].clan.tag === 'BIRD' && stInv.raw.indexOf(Inv.player) < 0,
      stInv.json.invites);
    const acc = await clanApi(Inv, 'invite-accept', { inviteId: stInv.json.invites[0].id });
    check('принятие приглашения вступает в клан', acc.status === 200 && acc.json.ok, acc.json);
    const stInv2 = await clanApi(Inv, 'state');
    check('после принятия приглашения игрок в клане', stInv2.json.clan && stInv2.json.clan.tag === 'BIRD' && stInv2.json.role === 'member', stInv2.json.role);
    const invAgain = await clanApi(PD, 'invite', { name: 'Зета' });
    check('нельзя пригласить игрока, который уже в клане', invAgain.status === 409 && invAgain.json.error === 'player_in_clan', invAgain.json);
    const invUnknown = await clanApi(PD, 'invite', { name: 'Несуществующий' });
    check('приглашение несуществующего игрока отклоняется', invUnknown.status === 404 || invUnknown.status === 400, invUnknown.json);
  }

  await new Promise((resolve) => server.close(resolve));
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  clans._resetForTests();
  console.log('test_clans: ' + ok + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); clans._resetForTests(); process.exit(1); });

