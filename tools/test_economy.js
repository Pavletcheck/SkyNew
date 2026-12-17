#!/usr/bin/env node
/* SkyNew — тесты серверной и клиентской экономики наград.
 *
 * Запуск: node tools/test_economy.js
 *
 * Проверяет:
 *   (а) server/economy.js через createPaymentsServer: claim level/league/
 *       achievement/daily/weekly/order, идемпотентность, чужие/неавторизованные
 *       запросы, batch sync, персистентность после перезапуска, /time,
 *       /leaderboard, VK-подпись;
 *   (б) паритет серверного каталога с клиентскими rewards.js/achievements.js
 *       и State._dailyDefs/_dailyOrderDefs;
 *   (в) клиент Sky.Economy: локальный fallback, mocked fetch claim/sync/time/
 *       leaderboard, применение server save к State;
 *   (г) рендер рейтинга/сезона в хабе без падений при отсутствии данных.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
const { createPaymentsServer } = require('../server/payments.js');
const cloudModule = require('../server/cloud.js');
const timeModule = require('../server/time.js');
const economy = require('../server/economy.js');

let pass = 0;
let fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
  return false;
}

const APP_ID = '51234567';
const SECRET = 'test-secret-economy-0123456789';

/* ================================================================== */
/* (а) Серверная часть                                                 */
/* ================================================================== */

function makeInitialSave(overrides) {
  const now = timeModule.serverNow();
  const day = timeModule.serverDayKey(now);
  const week = timeModule.serverWeekKey(now);
  const base = {
    v: 1,
    name: 'Тест',
    resources: { gold: 1000, elixir: 1000, dark: 0, gems: 100 },
    xp: 100,
    buildings: [{ uid: 1, type: 'townhall', x: 10, y: 10, level: 5 }],
    nextUid: 2,
    obstacles: [],
    trophies: 450,
    builders: 3,
    stats: {
      attacks: 10, wins: 10, stars: 0, lootGold: 12000, lootElixir: 0,
      collected: 300, spellsUsed: 0, troopsTrained: 5, obstacles: 0,
      defenses: 0, buildersBought: 0
    },
    pve: { stars: { 1: 3, 2: 3, 3: 3 }, best: {}, gemStars: {}, rewarded: {}, firstGems: {} },
    raidsRepelled: 1,
    heroes: {},
    army: {},
    training: [],
    achievements: {},
    rewardLedger: {},
    xpAwards: {},
    daily: {
      day: day,
      week: week,
      tasks: {
        collect: { progress: 300, claimed: false, base: 0 },
        train: { progress: 5, claimed: false, base: 0 },
        win: { progress: 1, claimed: false, base: 9 }
      },
      weekly: {
        battles: { progress: 5, claimed: false, base: 5 }
      }
    },
    dailyOrder: { day: day, id: 'raid', base: 0, claimed: false }
  };
  return Object.assign(base, overrides || {});
}

async function serverTests() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skyname-economy-'));
  const config = {
    VK_APP_ID: APP_ID, VK_APP_SECRET: SECRET,
    PUBLIC_URL: 'https://pay.example.test',
    PORT: '0', DATA_DIR: dataDir, ALLOWED_ORIGINS: '*'
  };
  let server = null;
  let baseUrl = '';

  function listen() {
    return new Promise((resolve, reject) => {
      server = createPaymentsServer(config);
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        baseUrl = 'http://127.0.0.1:' + server.address().port;
        resolve();
      });
    });
  }
  function close() {
    return new Promise((resolve) => {
      if (!server) return resolve();
      server.close(() => { server = null; resolve(); });
    });
  }
  async function req(urlPath, options) {
    const res = await fetch(baseUrl + urlPath, options);
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* not json */ }
    return { status: res.status, text, json };
  }
  function postJson(urlPath, body, rawBody) {
    return req(urlPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: rawBody != null ? rawBody : JSON.stringify(body)
    });
  }

  const playerHex = crypto.randomBytes(16).toString('hex');
  const token = crypto.randomBytes(32).toString('hex');
  const player = 'web:' + playerHex;
  const auth = { player: player, token: token };

  await listen();

  try {
    /* --- регистрация и стартовый сейв --- */
    let r = await postJson('/save/register', auth);
    ok('регистрация web-игрока', r.status === 200 && r.json && r.json.ok === true, r);
    r = await postJson('/save/put', Object.assign({ rev: 0, save: makeInitialSave() }, auth));
    ok('/save/put стартового сейва', r.status === 200 && r.json.ok === true && r.json.rev === 1, r);

    async function getSave() {
      const g = await postJson('/save/get', auth);
      return g;
    }
    async function putSave(mutate) {
      const g = await getSave();
      const save = g.json.save;
      mutate(save);
      const p = await postJson('/save/put', Object.assign({ rev: g.json.rev, save: save }, auth));
      return p;
    }
    function gemsOf(save) { return save.resources.gems; }

    /* --- /time и /economy/state --- */
    r = await req('/time');
    ok('GET /time отдаёт серверное время Москвы',
      r.status === 200 && r.json.ok === true && Number.isFinite(r.json.now) &&
      /^\d{4}-\d{2}-\d{2}$/.test(r.json.dayKey) && /^\d{4}-W\d{2}$/.test(r.json.weekKey), r.json);
    r = await postJson('/economy/state', auth);
    ok('/economy/state: rev, now, dayKey, weekKey, ledger',
      r.status === 200 && r.json.ok === true && r.json.rev === 1 &&
      Number.isFinite(r.json.now) && typeof r.json.dayKey === 'string' &&
      typeof r.json.weekKey === 'string' && r.json.ledger && typeof r.json.ledger === 'object' &&
      Array.isArray(r.json.keys), r.json);

    /* --- авторизация и мусор --- */
    r = await postJson('/economy/claim', {});
    ok('claim без авторизации → 400 bad_player', r.status === 400 && r.json.error === 'bad_player', r);
    r = await postJson('/economy/claim', {}, '{broken');
    ok('claim с битым JSON → 400 bad_json', r.status === 400 && r.json.error === 'bad_json', r);
    r = await postJson('/economy/claim', { player: player, token: '0'.repeat(64), key: 'level:2' });
    ok('claim с чужим токеном → 403 token_mismatch',
      r.status === 403 && r.json.error === 'token_mismatch', r);
    r = await postJson('/economy/claim', { player: 'web:' + 'a'.repeat(32), token: '1'.repeat(64), key: 'level:2' });
    ok('claim незарегистрированного → 403 not_registered',
      r.status === 403 && r.json.error === 'not_registered', r);
    r = await postJson('/economy/claim', Object.assign({ key: 'level:99' }, auth));
    ok('неизвестная награда → 400 (key)', r.status === 400 && r.json.ok === false &&
      /bad_key|unknown_reward/.test(r.json.error), r);
    r = await postJson('/economy/claim', Object.assign({ kind: 'level', id: 4 }, auth));
    ok('уровень без награды → 400 unknown_reward',
      r.status === 400 && r.json.error === 'unknown_reward', r);
    r = await postJson('/economy/claim', Object.assign({ kind: 'nonsense', id: 1 }, auth));
    ok('неизвестный kind → 400 bad_key', r.status === 400 && r.json.error === 'bad_key', r);

    /* --- условия не выполнены --- */
    r = await postJson('/economy/claim', Object.assign({ key: 'level:10' }, auth));
    ok('level:10 при xp=100 → 403 not_eligible',
      r.status === 403 && r.json.error === 'not_eligible', r);
    r = await postJson('/economy/claim', Object.assign({ kind: 'league', id: 'legend' }, auth));
    ok('league:legend при 450 кубках → 403 not_eligible',
      r.status === 403 && r.json.error === 'not_eligible', r);
    r = await postJson('/economy/claim', Object.assign({ kind: 'achievement', id: 'th10' }, auth));
    ok('достижение th10 при Цитадели 5 → 403 not_eligible',
      r.status === 403 && r.json.error === 'not_eligible', r);
    r = await postJson('/economy/claim', Object.assign({ key: 'daily:2000-01-01:collect' }, auth));
    ok('старая дата daily → 403 not_eligible',
      r.status === 403 && r.json.error === 'not_eligible', r);
    r = await postJson('/economy/claim', Object.assign({ kind: 'order', id: 'harvest' }, auth));
    ok('чужой приказ (выбран raid) → 403 not_eligible',
      r.status === 403 && r.json.error === 'not_eligible', r);
    let g = await getSave();
    ok('неудачные claim не меняют сейв и ревизию (rev=1, gems=100)',
      g.json.rev === 1 && gemsOf(g.json.save) === 100, { rev: g.json.rev, gems: g.json.save.resources.gems });

    /* --- валидные награды по одной --- */
    async function claim(body) {
      const res = await postJson('/economy/claim', Object.assign({}, auth, body));
      return res;
    }
    r = await claim({ kind: 'level', id: 2 });
    ok('claim level:2 → +5 алмазов, rev=2',
      r.status === 200 && r.json.ok === true && r.json.already === false &&
      r.json.key === 'level:2' && r.json.reward.gems === 5 && r.json.rev === 2 &&
      r.json.save && gemsOf(r.json.save) === 105, { status: r.status, json: r.json && r.json.rev });
    r = await claim({ kind: 'league', id: 'cliffs' });
    ok('claim league:cliffs → +10 алмазов',
      r.status === 200 && r.json.ok === true && r.json.reward.gems === 10 &&
      gemsOf(r.json.save) === 115 && r.json.rev === 3, r.json && r.json.reward);
    r = await claim({ kind: 'achievement', id: 'th5' });
    ok('claim ach:th5 → +9 алмазов, +10 опыта, флаг достижения',
      r.status === 200 && r.json.ok === true && r.json.reward.gems === 9 &&
      r.json.reward.xp === 10 && gemsOf(r.json.save) === 124 &&
      r.json.save.xp === 110 && r.json.save.achievements.th5 > 0 &&
      r.json.save.xpAwards['ach:th5'] === 1 &&
      r.json.save.rewardLedger['ach:th5'].reward.gems === 9, r.json && r.json.save && r.json.save.xp);
    r = await claim({ kind: 'daily', id: 'collect' });
    const dayKey = timeModule.serverDayKey(timeModule.serverNow());
    ok('claim daily collect → +2 алмазов, слот claimed',
      r.status === 200 && r.json.ok === true && r.json.reward.gems === 2 &&
      gemsOf(r.json.save) === 126 && r.json.save.daily.tasks.collect.claimed === true &&
      r.json.key === 'daily:' + dayKey + ':collect', r.json && r.json.key);
    const weekKey = timeModule.serverWeekKey(timeModule.serverNow());
    r = await claim({ kind: 'weekly', id: 'battles' });
    ok('claim weekly battles → +8 алмазов, слот claimed',
      r.status === 200 && r.json.ok === true && r.json.reward.gems === 8 &&
      gemsOf(r.json.save) === 134 && r.json.save.daily.weekly.battles.claimed === true &&
      r.json.key === 'weekly:' + weekKey + ':battles', r.json && r.json.key);
    r = await claim({ kind: 'order', id: 'raid' });
    ok('claim order raid → +12 алмазов и +2500 золота',
      r.status === 200 && r.json.ok === true && r.json.reward.gems === 12 &&
      r.json.reward.gold === 2500 && gemsOf(r.json.save) === 146 &&
      r.json.save.resources.gold === 3500 && r.json.save.dailyOrder.claimed === true &&
      r.json.key === 'order:' + dayKey + ':raid', r.json && r.json.reward);
    const revAfterClaims = r.json.rev;
    ok('ревизия выросла на каждую реальную выдачу (6 наград → rev=7)', revAfterClaims === 7, revAfterClaims);

    g = await getSave();
    const saveAfter = g.json.save;
    ok('save после claim: xp 110, ledger ключей 6, achievements.th5',
      saveAfter.xp === 110 &&
      Object.keys(saveAfter.rewardLedger).length === 6 &&
      !!saveAfter.rewardLedger['level:2'] && !!saveAfter.rewardLedger['league:cliffs'] &&
      !!saveAfter.rewardLedger['daily:' + dayKey + ':collect'] &&
      !!saveAfter.rewardLedger['weekly:' + weekKey + ':battles'] &&
      !!saveAfter.rewardLedger['order:' + dayKey + ':raid'] &&
      !!saveAfter.achievements.th5, Object.keys(saveAfter.rewardLedger));

    /* --- идемпотентность и подделка награды --- */
    r = await claim({ key: 'level:2' });
    ok('повторный claim level:2 → already:true, без rev и без начисления',
      r.status === 200 && r.json.ok === true && r.json.already === true &&
      r.json.reward.gems === 5 && r.json.rev === revAfterClaims, r.json);
    r = await claim({ key: 'level:2', reward: { gems: 999999 } });
    ok('подделка reward в запросе игнорируется',
      r.status === 200 && r.json.already === true && r.json.reward.gems === 5, r.json);
    g = await getSave();
    ok('после повторов баланс и rev не изменились',
      g.json.rev === revAfterClaims && gemsOf(g.json.save) === 146, { rev: g.json.rev, gems: gemsOf(g.json.save) });

    /* --- state: журнал серверный + клиентский --- */
    r = await postJson('/economy/state', auth);
    ok('/economy/state отдаёт серверный ledger',
      r.status === 200 && r.json.ok === true && r.json.rev === revAfterClaims &&
      r.json.ledger['level:2'] && r.json.ledger['level:2'].server === true &&
      r.json.ledger['ach:th5'].reward.xp === 10, r.json && r.json.keys);

    /* --- чужой игрок --- */
    const token2 = crypto.randomBytes(32).toString('hex');
    const player2 = 'web:' + crypto.randomBytes(16).toString('hex');
    await postJson('/save/register', { player: player2, token: token2 });
    await postJson('/save/put', { player: player2, token: token2, rev: 0, save: makeInitialSave({ xp: 0, name: 'Чужой' }) });
    r = await postJson('/economy/claim', { player: player2, token: token, key: 'level:2' });
    ok('чужой токен для player2 → 403 token_mismatch',
      r.status === 403 && r.json.error === 'token_mismatch', r);
    const g2 = await postJson('/save/get', { player: player2, token: token2 });
    ok('чужой сейв не изменился (gems=100, rev=1)',
      g2.json.rev === 1 && g2.json.save.resources.gems === 100,
      { rev: g2.json.rev, gems: g2.json.save.resources.gems });

    /* --- VK-авторизация --- */
    const vkParams = { vk_user_id: '777001', vk_app_id: APP_ID };
    const vkSign = cloudModule.launchSignature(vkParams, SECRET);
    const vk = Object.assign({}, vkParams, { sign: vkSign });
    r = await postJson('/save/put', { vk: vk, rev: 0, save: makeInitialSave({ name: 'ВК Тест', xp: 100 }) });
    ok('/save/put по VK-подписи', r.status === 200 && r.json.ok === true, r);
    r = await postJson('/economy/claim', { vk: vk, kind: 'level', id: 2 });
    ok('claim по VK-подписи выдаёт level:2',
      r.status === 200 && r.json.ok === true && r.json.reward.gems === 5 &&
      r.json.save.resources.gems === 105, r);
    r = await postJson('/economy/claim', { vk: { vk_user_id: '777001', vk_app_id: APP_ID, sign: 'bad' }, key: 'level:2' });
    ok('claim с плохой VK-подписью → 403 bad_sign',
      r.status === 403 && r.json.error === 'bad_sign', r);

    /* --- batch sync --- */
    const put = await putSave((save) => {
      save.stats.attacks = 20;
      save.stats.wins = 12;
      save.rewardLedger['quest:local'] = { at: Date.now(), reward: { gems: 10 } };
    });
    ok('подготовка save для sync', put.status === 200 && put.json.ok === true, put);
    const revBeforeSync = put.json.rev;
    const syncBody = Object.assign({
      claims: [
        { kind: 'achievement', id: 'battles10', reward: { gems: 9999 } },
        { kind: 'achievement', id: 'wins10' },
        { kind: 'daily', id: 'train' },
        { key: 'nope:1' },
        { kind: 'achievement', id: 'battles10' }
      ]
    }, auth);
    r = await postJson('/economy/sync', syncBody);
    ok('sync обрабатывает пакет последовательно',
      r.status === 200 && r.json.ok === true && Array.isArray(r.json.results) &&
      r.json.results.length === 5 &&
      r.json.results[0].ok === true && r.json.results[0].already === false &&
      r.json.results[0].reward.gems === 3 && r.json.results[0].reward.xp === 10 &&
      r.json.results[1].ok === true && r.json.results[1].already === false &&
      r.json.results[2].ok === true && r.json.results[2].already === false &&
      r.json.results[2].reward.gems === 2 &&
      r.json.results[3].ok === false &&
      r.json.results[4].ok === true && r.json.results[4].already === true, r.json);
    ok('sync увеличивает rev один раз и начисляет 3+3+2=8 алмазов',
      r.json.rev === revBeforeSync + 1 &&
      gemsOf(r.json.save) === 154 && r.json.save.xp === 130 &&
      r.json.save.achievements.battles10 > 0 && r.json.save.achievements.wins10 > 0 &&
      r.json.save.daily.tasks.train.claimed === true, {
        rev: r.json.rev, expected: revBeforeSync + 1,
        gems: r.json.save && gemsOf(r.json.save), xp: r.json.save && r.json.save.xp
      });
    const revAfterSync = r.json.rev;
    r = await postJson('/economy/sync', syncBody);
    ok('повторный sync: всё already/ошибки, rev не растёт',
      r.status === 200 && r.json.ok === true && r.json.rev === revAfterSync &&
      r.json.results[0].already === true && r.json.results[1].already === true &&
      r.json.results[2].already === true && r.json.results[3].ok === false &&
      r.json.results[4].already === true, r.json && r.json.results);

    r = await postJson('/economy/state', auth);
    ok('/economy/state объединяет серверный и клиентский ledger',
      r.status === 200 && r.json.ledger['quest:local'] &&
      r.json.ledger['quest:local'].server === false &&
      r.json.ledger['ach:battles10'] && r.json.ledger['ach:battles10'].server === true, r.json.keys);

    r = await postJson('/economy/sync', Object.assign({ claims: 'bad' }, auth));
    ok('sync с не-массивом claims → 400 bad_claims',
      r.status === 400 && r.json.ok === false, r);

    /* --- лидерборд --- */
    r = await req('/leaderboard');
    ok('GET /leaderboard: рейтинг игроков без секретов',
      r.status === 200 && r.json.ok === true && Array.isArray(r.json.players) &&
      r.json.players.length >= 2 &&
      r.json.players.every(p => Number.isFinite(p.rank) && p.name && p.th >= 1 && Number.isFinite(p.trophies)) &&
      r.text.indexOf(token) < 0 && r.text.indexOf(token2) < 0 &&
      r.text.indexOf('web:') < 0, r.json && r.json.players && r.json.players.slice(0, 2));

    /* --- персистентность после перезапуска --- */
    const stateBefore = await postJson('/economy/state', auth);
    const gBefore = await getSave();
    await close();
    await listen();
    r = await postJson('/economy/state', auth);
    ok('после перезапуска сервера state/ledger сохранились',
      r.status === 200 && r.json.rev === stateBefore.json.rev &&
      r.json.ledger['level:2'] && r.json.ledger['ach:battles10'] &&
      r.json.ledger['ach:th5'].reward.gems === 9, r.json && r.json.keys);
    r = await postJson('/economy/claim', Object.assign({ key: 'level:2' }, auth));
    ok('повторный claim после перезапуска → already:true, rev не вырос',
      r.status === 200 && r.json.ok === true && r.json.already === true &&
      r.json.reward.gems === 5 && r.json.rev === stateBefore.json.rev, r.json);
    const gAfter = await getSave();
    ok('сейв после перезапуска совпадает (gems=154, rev)',
      gAfter.json.rev === gBefore.json.rev && gemsOf(gAfter.json.save) === 154,
      { rev: gAfter.json.rev, gems: gemsOf(gAfter.json.save) });

    /* --- проверка, что сервер не ломает сейв: поля на месте --- */
    ok('save валиден после всех изменений (cloud.saveProblem === "")',
      cloudModule.saveProblem(gAfter.json.save) === '', cloudModule.saveProblem(gAfter.json.save));

    /* --- /economy/* при отсутствии авторизации --- */
    r = await postJson('/economy/state', { player: 'bad', token: 'x' });
    ok('/economy/state с плохим player → 400 bad_player',
      r.status === 400 && r.json.error === 'bad_player', r);
  } finally {
    await close();
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

/* ================================================================== */
/* (б) Паритет каталогов с клиентом                                    */
/* ================================================================== */

function parityTests() {
  const ctx = {
    console: console,
    setTimeout: function () { return 0; },
    clearTimeout: function () {},
    setInterval: function () { return 0; },
    clearInterval: function () {},
    window: null
  };
  ctx.window = ctx;
  let calls = 0;
  ctx.Sky = {
    Config: { VERSION: 1, MAX_TH: 10, GRID: 44, SAVE_KEY: 'k', COLORS: {} },
    Bus: { on: function () { return function () {}; }, emit: function () {} },
    UI: { toast: function () {}, _icon: function () { return ''; } },
    Data: { buildings: { townhall: { name: 'Цитадель' } }, units: {} },
    State: null
  };
  vm.createContext(ctx);
  for (const f of ['js/core/rewards.js', 'js/ui/achievements.js', 'js/core/state.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
  }
  const Sky = ctx.Sky;
  const R = Sky.Rewards;
  const A = Sky.Achievements;
  const S = Sky.State;

  ok('клиент: rewards/achievements загружены', !!R && !!A && A.total === 24, A && A.total);

  let levelsOk = true;
  for (let l = 1; l <= 99; l++) {
    if (R.levelReward(l) !== economy.levelReward(l)) { levelsOk = false; break; }
  }
  const serverLevelKeys = Object.keys(economy.catalog.levels).map(Number).filter(n => economy.catalog.levels[n] > 0);
  let clientLevelKeys = [];
  for (let l = 1; l <= 99; l++) if (R.levelReward(l) > 0) clientLevelKeys.push(l);
  ok('паритет уровней 1..99 (награды и набор)',
    levelsOk && serverLevelKeys.join(',') === clientLevelKeys.join(','),
    { server: serverLevelKeys.length, client: clientLevelKeys.length });

  let leaguesOk = R.leagues.length === economy.catalog.leagues.length;
  for (const l of R.leagues) {
    const s = economy.catalog.leagueById[l.id];
    if (!s || s.min !== l.min || (s.gems || 0) !== (l.reward || 0)) { leaguesOk = false; break; }
  }
  ok('паритет лиг (id/порог/награда)', leaguesOk, economy.catalog.leagueById);

  let achOk = A.list.length === Object.keys(economy.catalog.achievements).length;
  let achSum = 0;
  for (const a of A.list) {
    const s = economy.catalog.achievements[a.id];
    if (!s || s.gems !== a.reward || s.goal !== a.goal || s.xp !== 10) {
      achOk = false; break;
    }
    achSum += a.reward;
  }
  ok('паритет 24 достижений (id/награда/цель/+10 опыта)',
    achOk && achSum === 122 && A.totalReward === achSum, { achOk: achOk, sum: achSum });

  const daily = S._dailyDefs(false);
  const weekly = S._dailyDefs(true);
  const orders = S._dailyOrderDefs();
  let dailyOk = daily.length === Object.keys(economy.catalog.daily).length;
  for (const d of daily) {
    const sd = economy.catalog.daily[d.id];
    if (!sd || sd.goal !== d.goal || sd.gems !== d.reward || sd.stat !== d.stat) { dailyOk = false; break; }
  }
  let weeklyOk = weekly.length === Object.keys(economy.catalog.weekly).length;
  for (const d of weekly) {
    const sd = economy.catalog.weekly[d.id];
    if (!sd || sd.goal !== d.goal || sd.gems !== d.reward || sd.stat !== d.stat) { weeklyOk = false; break; }
  }
  let orderOk = orders.length === Object.keys(economy.catalog.orders).length;
  for (const d of orders) {
    const sd = economy.catalog.orders[d.id];
    if (!sd || sd.goal !== d.goal || sd.gems !== d.reward || sd.stat !== d.stat) { orderOk = false; break; }
    if (d.bonus) {
      const bonus = sd.bonus;
      if (!bonus || bonus.currency !== d.bonus.currency || bonus.amount !== d.bonus.amount) {
        orderOk = false; break;
      }
    }
  }
  ok('паритет заданий Совета (дневные/недельные)', dailyOk && weeklyOk, { dailyOk, weeklyOk });
  ok('паритет приказа дня (награды/бонусы)', orderOk, economy.catalog.orders);

  let xpOk = true;
  for (let l = 1; l <= 99; l++) {
    if (S.xpForLevel(l) !== economy.xpForLevel(l)) { xpOk = false; break; }
  }
  for (const xp of [0, 50, 100, 249, 250, 700, 10000, 1000000000]) {
    if (S.playerLevel(xp) !== economy.playerLevel(xp)) { xpOk = false; break; }
  }
  ok('паритет формулы уровня/опыта', xpOk);

  /* rewardForKey / eligibility: чистые функции */
  ok('rewardForKey: level:2 → 5 алмазов', economy.rewardForKey('level:2').gems === 5);
  ok('rewardForKey: ach:th5 → 9 алмазов и 10 опыта',
    economy.rewardForKey('ach:th5').gems === 9 && economy.rewardForKey('ach:th5').xp === 10);
  ok('rewardForKey: мусор → null',
    economy.rewardForKey('nope') === null && economy.rewardForKey('level:4') === null);

  const testSave = makeInitialSave({ xp: 100, trophies: 450, builders: 3 });
  ok('eligibility: level:2 при xp=100 → ok', economy.eligibility('level:2', testSave).ok === true);
  ok('eligibility: level:10 при xp=100 → not_eligible',
    economy.eligibility('level:10', testSave).ok === false &&
    economy.eligibility('level:10', testSave).error === 'not_eligible');
  ok('eligibility: league:cliffs при 450 → ok',
    economy.eligibility('league:cliffs', testSave).ok === true);
  ok('eligibility: ach:builder1 при builders=3 → ok',
    economy.eligibility('ach:builder1', testSave).ok === true);
  ok('eligibility: ach:army_full без армии → not_eligible',
    economy.eligibility('ach:army_full', makeInitialSave({ army: {}, training: [], buildings: [{ uid: 1, type: 'townhall', x: 0, y: 0, level: 5 }, { uid: 2, type: 'army_camp', x: 2, y: 2, level: 1 }] })).ok === false);
  ok('eligibility: ach:army_full с полной армией → ok',
    economy.eligibility('ach:army_full', makeInitialSave({
      army: { knight: 20 },
      buildings: [{ uid: 1, type: 'townhall', x: 0, y: 0, level: 5 }, { uid: 2, type: 'army_camp', x: 2, y: 2, level: 1 }]
    })).ok === true);
}

/* ================================================================== */
/* (в) Клиент Sky.Economy                                              */
/* ================================================================== */

async function clientTests() {
  const mkResponse = (status, json) => ({
    status: status,
    json: async function () { return json; }
  });

  /* --- контекст без сети/облака: локальный fallback --- */
  const ctx = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    fetch: undefined,
    window: null
  };
  ctx.window = ctx;
  ctx.Sky = {
    Config: { PAYMENTS: { url: 'http://127.0.0.1:1' } },
    Bus: { on: function () { return function () {}; }, emit: function () {} },
    Cloud: { enabled: false },
    State: {
      game: null, changed: 0,
      playerLevel: function (xp) { let l = 1; while (l < 99 && xp >= 25 * (l + 1) * (l + 1) + 25 * (l + 1) - 50) l++; return l; },
      save: function () {}, changed_: function () {}
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/core/economy.js'), 'utf8'), ctx, { filename: 'js/core/economy.js' });
  const Eco = ctx.Sky.Economy;

  ok('клиент: Economy загружен, ready()=false без облака/сети', !!Eco && Eco.ready() === false);
  ok('клиент: tryClaim без сети синхронно вызывает localFn',
    Eco.tryClaim('level', 2, function () { return { ok: true, local: true }; }).local === true);
  const offlineClaim = await Eco.claim('level', 2);
  ok('клиент: claim без сети → ok:false offline',
    offlineClaim && offlineClaim.ok === false && offlineClaim.error === 'offline');
  const offlineBoard = await Eco.leaderboard(20);
  ok('клиент: leaderboard без сети → ok:false offline/players[]',
    offlineBoard && offlineBoard.ok === false && Array.isArray(offlineBoard.players) &&
    offlineBoard.players.length === 0);
  ok('клиент: dayKey/weekKey без синхронизации — локальные строки',
    /^\d{4}-\d{2}-\d{2}$/.test(Eco.dayKey()) && typeof Eco.weekKey() === 'string');

  /* --- контекст с замоканным fetch и облаком --- */
  let fetchCalls = [];
  let fetchImpl = async function () { return mkResponse(500, {}); };
  function fetchStub(url, init) {
    let body = null;
    try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) { body = null; }
    fetchCalls.push({ url: String(url), method: (init && init.method) || 'GET', body: body });
    return fetchImpl(String(url), init);
  }
  const game = {
    resources: { gold: 100, elixir: 100, dark: 0, gems: 100 },
    xp: 100,
    rewardLedger: {},
    xpAwards: {},
    achievements: {},
    daily: { day: '2026-12-17', week: '2026-W51', tasks: {}, weekly: {} },
    dailyOrder: { day: '2026-12-17', id: 'raid', base: 0, claimed: false },
    lastSeen: 1
  };
  const state = {
    game: game,
    changedCount: 0,
    changed: function () { this.changedCount++; },
    save: function () {},
    scheduleSave: function () {},
    playerLevel: function (xp) { let l = 1; while (l < 99 && xp >= 25 * (l + 1) * (l + 1) + 25 * (l + 1) - 50) l++; return l; }
  };
  const cloud = {
    enabled: true,
    mode: 'web',
    rev: 3,
    offline: false,
    conflict: false,
    authPayload: function () { return { player: 'web:' + 'a'.repeat(32), token: 'b'.repeat(64) }; },
    flush: function () { return Promise.resolve({ ok: true }); }
  };
  const Ctx = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    fetch: fetchStub,
    window: null
  };
  Ctx.window = Ctx;
  Ctx.Sky = {
    Config: { PAYMENTS: { url: 'http://server.test' } },
    Bus: { on: function () { return function () {}; }, emit: function () {} },
    Cloud: cloud,
    State: state,
    Rewards: {
      has: function (key) { return !!(game.rewardLedger && game.rewardLedger[key]); },
      grantOnce: function (key, reward) {
        if (game.rewardLedger[key]) return { ok: true, already: true, reward: reward };
        game.rewardLedger[key] = { at: Date.now(), reward: reward };
        game.resources.gems += reward.gems || 0;
        return { ok: true, already: false, reward: reward };
      }
    }
  };
  vm.createContext(Ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/core/economy.js'), 'utf8'), Ctx, { filename: 'js/core/economy.js' });
  const CE = Ctx.Sky.Economy;

  ok('клиент: ready()=true при облаке и авторизации', CE.ready() === true);
  ok('клиент: authPayload проксирует Sky.Cloud.authPayload',
    CE.authPayload() && CE.authPayload().player === 'web:' + 'a'.repeat(32));

  /* syncTime GET /time */
  const serverNow = Date.now() + 3600 * 1000;
  fetchCalls = [];
  fetchImpl = async function (url) {
    if (url.indexOf('/time') >= 0) {
      return mkResponse(200, {
        ok: true, now: serverNow,
        dayKey: timeModule.serverDayKey(serverNow),
        weekKey: timeModule.serverWeekKey(serverNow)
      });
    }
    return mkResponse(404, {});
  };
  const timeOk = await CE.syncTime(true);
  ok('клиент: syncTime GET /time включает серверное время',
    timeOk === true && CE.timeSynced() === true &&
    Math.abs(CE.now() - Date.now() - 3600 * 1000) < 5000,
    { timeOk: timeOk, synced: CE.timeSynced() });
  ok('клиент: dayKey/weekKey после syncTime (Москва/ISO)',
    CE.dayKey() === timeModule.serverDayKey(CE.now()) &&
    CE.weekKey() === timeModule.serverWeekKey(CE.now()),
    { day: CE.dayKey(), week: CE.weekKey() });
  // вернём локальное время для дальнейших тестов необязательно
  CE._resetForTests();

  /* claim online: применяет server save, ledger, rev */
  game.resources = { gold: 100, elixir: 100, dark: 0, gems: 100 };
  game.xp = 100;
  game.rewardLedger = {};
  game.xpAwards = {};
  game.achievements = {};
  cloud.rev = 3;
  fetchCalls = [];
  fetchImpl = async function (url, init) {
    if (url.indexOf('/economy/claim') >= 0) {
      return mkResponse(200, {
        ok: true, already: false, key: 'level:2',
        reward: { gems: 5 }, rev: 9,
        save: {
          resources: { gold: 100, elixir: 100, dark: 0, gems: 105 },
          xp: 100,
          rewardLedger: { 'level:2': { at: 123, reward: { gems: 5 } } },
          xpAwards: {},
          achievements: {},
          daily: game.daily,
          dailyOrder: game.dailyOrder
        }
      });
    }
    return mkResponse(500, {});
  };
  const claimRes = await CE.claim('level', 2);
  ok('клиент: claim шлёт player/token/kind/id без reward',
    fetchCalls.length === 1 && fetchCalls[0].url.indexOf('/economy/claim') >= 0 &&
    fetchCalls[0].body.player === 'web:' + 'a'.repeat(32) &&
    fetchCalls[0].body.token === 'b'.repeat(64) &&
    fetchCalls[0].body.kind === 'level' && fetchCalls[0].body.id === 2 &&
    !('reward' in fetchCalls[0].body), fetchCalls[0] && fetchCalls[0].body);
  ok('клиент: claim применяет server save (gems=105, ledger, rev=9)',
    claimRes.ok === true && claimRes.already === false &&
    game.resources.gems === 105 &&
    !!game.rewardLedger['level:2'] &&
    cloud.rev === 9 && state.changedCount > 0,
    { gems: game.resources.gems, rev: cloud.rev, ledger: Object.keys(game.rewardLedger) });

  /* already:true без save — не начисляет повторно, помечает ledger */
  fetchCalls = [];
  fetchImpl = async function (url) {
    if (url.indexOf('/economy/claim') >= 0) {
      return mkResponse(200, {
        ok: true, already: true, key: 'ach:th5',
        reward: { gems: 9, xp: 10 }, rev: 9
      });
    }
    return mkResponse(500, {});
  };
  const alreadyRes = await CE.claim('achievement', 'th5');
  ok('клиент: already:true не начисляет повторно, но помечает достижение',
    alreadyRes.ok === true && alreadyRes.already === true &&
    game.resources.gems === 105 &&
    !!game.rewardLedger['ach:th5'] && !!game.achievements.th5,
    { gems: game.resources.gems, ledger: Object.keys(game.rewardLedger) });

  /* validation error не запускает локальный fallback */
  fetchCalls = [];
  fetchImpl = async function (url) {
    if (url.indexOf('/economy/claim') >= 0) {
      return mkResponse(403, { ok: false, error: 'not_eligible', reason: 'level' });
    }
    return mkResponse(500, {});
  };
  let localCalls = 0;
  const badRes = await CE.tryClaim('level', 10, function () { localCalls++; return { ok: true, local: true }; });
  ok('клиент: ошибка валидации (403) не вызывает localFn',
    badRes && badRes.ok === false && badRes.network === false &&
    badRes.error === 'not_eligible' && localCalls === 0, { badRes, localCalls });

  /* сетевая ошибка → локальный fallback */
  fetchCalls = [];
  fetchImpl = async function () { throw new Error('network down'); };
  localCalls = 0;
  const netRes = await CE.tryClaim('achievement', 'builder1', function () {
    localCalls++;
    return 1;
  });
  ok('клиент: сетевая ошибка → локальный fallback localFn',
    localCalls === 1 && netRes && (netRes._fallback === true) &&
    (netRes.result === 1), { netRes, localCalls });
  CE._resetForTests();

  /* claimAll (/economy/sync): санитайз и применение save */
  game.resources = { gold: 0, elixir: 0, dark: 0, gems: 10 };
  game.rewardLedger = {};
  cloud.rev = 4;
  fetchCalls = [];
  fetchImpl = async function (url, init) {
    if (url.indexOf('/economy/sync') >= 0) {
      return mkResponse(200, {
        ok: true, rev: 12,
        results: [
          { key: 'ach:builder1', kind: 'achievement', id: 'builder1', ok: true, already: false, reward: { gems: 5, xp: 10 } },
          { key: 'ach:th5', kind: 'achievement', id: 'th5', ok: true, already: false, reward: { gems: 9, xp: 10 } }
        ],
        save: {
          resources: { gold: 0, elixir: 0, dark: 0, gems: 24 },
          xp: 120,
          rewardLedger: {
            'ach:builder1': { at: 1, reward: { gems: 5, xp: 10 } },
            'ach:th5': { at: 2, reward: { gems: 9, xp: 10 } }
          },
          xpAwards: { 'ach:builder1': 1, 'ach:th5': 1 },
          achievements: { builder1: 1, th5: 2 },
          daily: game.daily,
          dailyOrder: game.dailyOrder
        }
      });
    }
    return mkResponse(500, {});
  };
  const syncRes = await CE.claimAll([
    { kind: 'achievement', id: 'builder1', reward: { gems: 99999 } },
    { kind: 'achievement', id: 'th5' }
  ]);
  const sentClaims = fetchCalls[0] && fetchCalls[0].body && fetchCalls[0].body.claims;
  ok('клиент: claimAll шлёт только kind/id (без reward)',
    Array.isArray(sentClaims) && sentClaims.length === 2 &&
    !('reward' in sentClaims[0]), sentClaims);
  ok('клиент: claimAll применяет save (gems=24, xp=120, achievement-флаги)',
    syncRes.ok === true && syncRes.results.length === 2 &&
    game.resources.gems === 24 && game.xp === 120 &&
    !!game.rewardLedger['ach:builder1'] && !!game.rewardLedger['ach:th5'] &&
    !!game.achievements.builder1 && cloud.rev === 12,
    { gems: game.resources.gems, xp: game.xp, rev: cloud.rev });

  /* leaderboard: 404 → fallback /economy/leaderboard, нормализация */
  fetchCalls = [];
  fetchImpl = async function (url) {
    if (url.indexOf('/leaderboard') >= 0 && url.indexOf('/economy/leaderboard') < 0) {
      return mkResponse(404, {});
    }
    if (url.indexOf('/economy/leaderboard') >= 0) {
      return mkResponse(200, {
        ok: true, updatedAt: '2026-12-17T00:00:00Z',
        players: [{ rank: 1, name: 'Альфа', th: 7, trophies: 2500, xp: 500, league: 'Лига Гроз' }]
      });
    }
    return mkResponse(500, {});
  };
  const board = await CE.leaderboard(20);
  ok('клиент: leaderboard грузит топ и нормализует поля',
    board.ok === true && board.players.length === 1 &&
    board.players[0].name === 'Альфа' && board.players[0].th === 7 &&
    board.players[0].trophies === 2500 && board.players[0].rank === 1,
    board);
  ok('клиент: leaderboard пробует /leaderboard, затем /economy/leaderboard',
    fetchCalls.length >= 2 &&
    fetchCalls[0].url.indexOf('/leaderboard?limit=20') >= 0 &&
    fetchCalls[1].url.indexOf('/economy/leaderboard?limit=20') >= 0,
    fetchCalls.map(c => c.url));

  /* ошибка leaderboard → офлайн-ответ */
  fetchImpl = async function () { throw new Error('offline'); };
  const offBoard = await CE.leaderboard(20);
  ok('клиент: leaderboard при сетевой ошибке → offline', offBoard.ok === false && offBoard.offline === true);
}

/* ================================================================== */
/* (г) UI: рейтинг и сезон в хабе «Прогресс»                           */
/* ================================================================== */

class FakeEl {
  constructor(tag) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.style = {};
    this.dataset = {};
    this.attrs = {};
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
    this.scrollTop = 0;
    this._children = [];
    this._classes = new Set();
    this._listeners = {};
    this.isConnected = true;
    this._inner = '';
    const self = this;
    this.classList = {
      add: function (c) { self._classes.add(c); },
      remove: function (c) { self._classes.delete(c); },
      contains: function (c) { return self._classes.has(c); },
      toggle: function (c, force) {
        const on = force === undefined ? !self._classes.has(c) : !!force;
        if (on) self._classes.add(c); else self._classes.delete(c);
        return on;
      }
    };
  }
  get className() { return Array.from(this._classes).join(' '); }
  set className(v) { this._classes = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
  get innerHTML() { return this._inner; }
  set innerHTML(html) { this._inner = String(html || ''); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
  appendChild(el) { this._children.push(el); if (el) el.parentNode = this; return el; }
  removeChild(el) { this._children = this._children.filter(function (x) { return x !== el; }); return el; }
  contains() { return false; }
  focus() {}
  querySelector(sel) {
    if (sel === '.modal-body') return this._body || null;
    return null;
  }
  querySelectorAll() { return []; }
}

async function uiTests() {
  const toasts = [];
  let lastPanel = null;
  let lastBody = null;
  const document = {
    readyState: 'complete',
    head: { appendChild() {} },
    documentElement: { appendChild() {} },
    body: new FakeEl('body'),
    activeElement: null,
    addEventListener() {},
    getElementById() { return null; },
    querySelector() { return null; },
    createElement(tag) { return new FakeEl(tag); }
  };
  const busHandlers = {};
  const game = {
    name: 'Вождь', avatar: '', xp: 100,
    resources: { gems: 0, gold: 0, elixir: 0, dark: 0 },
    buildings: [{ type: 'townhall', level: 5, uid: 1 }],
    stats: { attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0, troopsTrained: 0, obstacles: 0 },
    pve: { stars: {} },
    trophies: 0, builders: 2,
    achievements: {}, rewardLedger: {}, xpAwards: {},
    dailyOrder: { day: '', id: null, base: 0, claimed: false },
    cosmos: null
  };
  const state = {
    game: game,
    formatNumber: function (n) { return String(Math.floor(Number(n) || 0)); },
    xpInfo: function () { return { level: 2, xp: 100, into: 0, need: 150, pct: 0, max: false }; },
    dailyTasks: function () { return []; },
    dailyClaimableCount: function () { return 0; },
    dailyOrder: function () { return { picked: false, choices: [] }; },
    dailyRefresh: function () {},
    dailyClaim: function () { return { ok: false }; },
    claimDailyOrder: function () { return { ok: false }; },
    thLevel: function () { return 5; },
    citadelGate: function () { return { targetTH: 6, bossId: 25, need: 3, stars: 3, starsNeed: 3, maxed: 3, maxedNeed: 3, ok: true, enforced: true }; },
    changed: function () {},
    armyCap: function () { return 0; },
    armyUsed: function () { return 0; },
    trainingUsed: function () { return 0; },
    spellFactoryLevel: function () { return 0; },
    heroLevel: function () { return 0; }
  };
  const Sky = {
    Config: { MAX_TH: 10 },
    State: state,
    Data: { buildings: { townhall: { name: 'Цитадель' } }, units: {} },
    Bus: {
      on: function (name, fn) { (busHandlers[name] = busHandlers[name] || []).push(fn); },
      emit: function (name, e) { (busHandlers[name] || []).forEach(function (fn) { fn(e); }); }
    },
    UI: {
      _icon: function (id) { return '<svg><use href="#i-' + id + '"/></svg>'; },
      toast: function (text, kind) { toasts.push({ text: text, kind: kind }); },
      refresh: function () {},
      _progressRefresh: function () {},
      closeModal: function () {},
      modal: function (opts) {
        const panel = new FakeEl('div');
        panel.className = 'modal panel';
        const body = new FakeEl('div');
        body.className = 'modal-body';
        body._inner = String(opts.bodyHTML || '');
        panel._body = body;
        lastPanel = panel;
        lastBody = body;
        return panel;
      }
    }
  };
  const ctx = {
    window: null, console: console, document: document, Sky: Sky,
    setTimeout: function (fn) { try { fn(); } catch (e) { /* ignore */ } return 0; },
    clearTimeout: function () {},
    requestAnimationFrame: function (fn) { try { fn(); } catch (e) { /* ignore */ } return 0; },
    addEventListener: function () {}
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ['js/core/rewards.js', 'js/core/progress.js', 'js/ui/achievements.js', 'js/ui/progress_panel.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
  }
  function html() { return (lastBody && lastBody.innerHTML) || ''; }
  function click(attrs) {
    const t = {
      disabled: false,
      closest: function () { return t; },
      getAttribute: function (k) { return k in attrs ? attrs[k] : null; }
    };
    if (!lastBody || !lastBody._listeners.click || !lastBody._listeners.click[0]) {
      ok('UI: обработчик клика привязан', false);
      return;
    }
    lastBody._listeners.click[0]({ target: t, preventDefault() {}, stopPropagation() {} });
  }

  /* сезон не загружен — секция не показывается */
  Sky.UI.openProgress('rewards');
  ok('UI: без Sky.Season секция сезона не рисуется и ничего не падает',
    html().length > 0 && html().indexOf('data-pg-sec="season"') < 0);

  /* рейтинг без данных/экономики */
  Sky.UI.openProgress('now');
  let h = html();
  ok('UI: секция «Рейтинг» в «Сейчас» рисуется без данных',
    h.indexOf('data-pg-sec="leaderboard"') >= 0 && h.indexOf('Рейтинг') >= 0 &&
    h.indexOf('data-pg-action="lb-refresh"') >= 0);
  click({ 'data-pg-action': 'lb-refresh' });
  h = html();
  ok('UI: без Sky.Economy рейтинг пишет «недоступен офлайн»',
    h.indexOf('Рейтинг недоступен офлайн') >= 0);

  /* рейтинг с замоканным Sky.Economy */
  Sky.Economy = {
    leaderboard: function () {
      return Promise.resolve({
        ok: true,
        players: [
          { rank: 1, name: 'Альфа', th: 7, trophies: 2500 },
          { rank: 2, name: 'Бета', th: 5, trophies: 1200 }
        ]
      });
    }
  };
  click({ 'data-pg-action': 'lb-refresh' });
  ok('UI: во время загрузки рейтинг показывает «Загружаем»', html().indexOf('Загружаем рейтинг') >= 0);
  await Promise.resolve();
  await Promise.resolve();
  h = html();
  ok('UI: рейтинг показывает топ (место, имя, Цитадель, кубки)',
    h.indexOf('Альфа') >= 0 && h.indexOf('Бета') >= 0 &&
    h.indexOf('Цитадель 7') >= 0 && h.indexOf('2500') >= 0 &&
    h.indexOf('data-rank="1"') >= 0, h.slice(-600));

  /* сезон: рендер, выбор и снятие титула */
  Sky.Season = {
    number: 3,
    items: [
      { id: 'sky_wind', title: 'Ветер небес', desc: 'За активность сезона' },
      { id: 'storm_lord', title: 'Повелитель гроз', desc: 'За достижения' }
    ],
    unlocked: function (save) { return save && save.trophies >= 1000 ? ['sky_wind'] : ['sky_wind']; },
    trackFor: function () { return { value: 4, goal: 10 }; }
  };
  game.trophies = 1200;
  Sky.UI.openProgress('rewards');
  h = html();
  ok('UI: сезон показывает номер, прогресс и бесплатные титулы',
    h.indexOf('Сезон 3') >= 0 && h.indexOf('Ветер небес') >= 0 &&
    h.indexOf('Повелитель гроз') >= 0 && h.indexOf('4 / 10') >= 0 &&
    h.indexOf('data-pg-action="season-select"') >= 0, h.slice(-800));
  click({ 'data-pg-action': 'season-select', 'data-id': 'sky_wind' });
  ok('UI: выбор титула сохраняется в g.cosmetics.title',
    game.cosmetics && game.cosmetics.title === 'sky_wind',
    game.cosmetics);
  h = html();
  ok('UI: выбранный титул показывается как активный (кнопка «Снять»)',
    h.indexOf('Снять') >= 0 && h.indexOf('Сейчас выбран') >= 0);
  click({ 'data-pg-action': 'season-select', 'data-id': 'sky_wind' });
  ok('UI: повторный клик снимает титул',
    !game.cosmetics || !game.cosmetics.title, game.cosmetics);

  /* закрытый титул нельзя выбрать */
  click({ 'data-pg-action': 'season-select', 'data-id': 'storm_lord' });
  ok('UI: закрытый титул не выбирается',
    !game.cosmetics || !game.cosmetics.title);

  /* сезон с пустым списком не падает */
  Sky.Season = { number: 4, items: [], unlocked: function () { return []; }, trackFor: function () { return null; } };
  Sky.UI.openProgress('rewards');
  ok('UI: сезон с пустым списком рисуется без ошибок',
    html().indexOf('Сезон 4') >= 0);

  /* реальный js/core/season.js: сезон, прогресс активности, выбор/снятие титула */
  delete Sky.Season;
  vm.runInContext(fs.readFileSync(path.join(root, 'js/core/season.js'), 'utf8'), ctx, { filename: 'js/core/season.js' });
  const realSeason = Sky.Season;
  const seasonMeta = realSeason.seasonInfo();
  const titleItem = seasonMeta.items.find(function (it) { return it.kind === 'title'; });
  game.stats.attacks = 100;
  game.stats.wins = 50;
  game.pve = { stars: { 1: 3, 2: 3, 3: 3 } };
  game.trophies = 2000;
  game.buildings = Array.from({ length: 9 }, function (_, i) { return { uid: i + 1, type: i ? 'mine' : 'townhall', level: 2 }; });
  delete game.cosmetics;
  Sky.UI.closeModal();
  Sky.UI.openProgress('rewards');
  h = html();
  ok('UI: реальный сезон рендерит номер, активность и титулы',
    h.indexOf('Сезон ' + seasonMeta.number) >= 0 &&
    h.indexOf(titleItem.title) >= 0 &&
    h.indexOf('Активность:') >= 0 &&
    h.indexOf('pg-season') >= 0, h.slice(-600));
  click({ 'data-pg-action': 'season-select', 'data-id': titleItem.id });
  ok('UI: реальный Season.setTitle сохраняет титул в g.cosmetics.title',
    game.cosmetics && game.cosmetics.title === titleItem.id, game.cosmetics);
  click({ 'data-pg-action': 'season-select', 'data-id': titleItem.id });
  ok('UI: реальный Season.setTitle снимает титул и чистит cosmetics',
    !game.cosmetics || !game.cosmetics.title, game.cosmetics);
}

(async function main() {
  try {
    await serverTests();
  } catch (err) {
    fail++;
    console.log('  FAIL: serverTests threw: ' + (err && err.stack ? err.stack : err));
  }
  try {
    parityTests();
  } catch (err) {
    fail++;
    console.log('  FAIL: parityTests threw: ' + (err && err.stack ? err.stack : err));
  }
  try {
    await clientTests();
  } catch (err) {
    fail++;
    console.log('  FAIL: clientTests threw: ' + (err && err.stack ? err.stack : err));
  }
  try {
    await uiTests();
  } catch (err) {
    fail++;
    console.log('  FAIL: uiTests threw: ' + (err && err.stack ? err.stack : err));
  }
  if (fail) {
    console.log('\ntest_economy: ' + pass + ' passed, ' + fail + ' failed');
    process.exit(1);
  }
  console.log('test_economy: ' + pass + ' passed, 0 failed');
})();
