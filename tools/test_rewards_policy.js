#!/usr/bin/env node
/* SkyNew — политика «половина фиксированных наград» (50%, минимум 1).
 *
 * Проверяет:
 *   - единое правило halfReward(n) = n > 0 ? max(1, floor(n / 2)) : 0;
 *   - серверные и клиентские каталоги совпадают и содержат ожидаемые суммы;
 *   - ежедневный приз входа (dailyPrize / DAILY_PRIZE_DAYS / login:*) НЕ изменён;
 *   - старые записи ledger (rewardLedger / record.economy.ledger) не
 *     пересчитываются и не помечаются античитом как подозрительные;
 *   - PvE/PvP/реклама/сундуки/удержание/событие/задания/уровни/лиги/достижения
 *     выдают уменьшенные награды, а минимум 1 алмаз сохранён.
 *
 * Запуск: node tools/test_rewards_policy.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Readable } = require('node:stream');

const root = path.join(__dirname, '..');
const economy = require('../server/economy.js');
const events = require('../server/events.js');
const nyAct = require('../server/ny_activities.js');
const retention = require('../server/retention.js');
const dailyPrize = require('../server/daily_prize.js');
const plausibility = require('../server/plausibility.js');

let pass = 0, fail = 0;
function ok(name, cond, info) {
  if (cond) { pass += 1; return true; }
  fail += 1;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
  return false;
}
function halfReward(n) {
  n = Math.floor(Number(n) || 0);
  return n > 0 ? Math.max(1, Math.floor(n / 2)) : 0;
}

/* ================================================================== */
/* Клиентское окружение (VM): State + каталоги + UI-данные            */
/* ================================================================== */
const store = {};
const ctx = {
  console: console,
  setTimeout: function () { return 0; },
  clearTimeout: function () {},
  setInterval: function () { return 0; },
  clearInterval: function () {},
  performance: { now: function () { return Date.now(); } },
  localStorage: {
    getItem: function (k) { return k in store ? store[k] : null; },
    setItem: function (k, v) { store[k] = String(v); },
    removeItem: function (k) { delete store[k]; }
  },
  document: { addEventListener: function () {}, getElementById: function () { return null; } },
  window: null
};
ctx.window = ctx;
vm.createContext(ctx);
ctx.Sky = {
  UI: { _icon: function () { return ''; }, toast: function () {} },
  Data: {}, Config: {}
};
const clientFiles = [
  'js/config.js', 'js/core/iso.js', 'js/core/bus.js', 'js/core/scenes.js',
  'js/core/save_schema.js', 'js/core/rewards.js',
  'js/data/buildings.js', 'js/data/traps.js', 'js/data/units.js',
  'js/data/citadel.js', 'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
  'js/pve/levels.js', 'js/core/state.js', 'js/core/cosmetics.js',
  'js/core/events.js', 'js/core/ny_activities.js', 'js/core/retention.js',
  'js/ui/achievements.js'
];
for (const rel of clientFiles) {
  vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), ctx, { filename: rel });
}
const Sky = ctx.window.Sky;
const S = Sky.State;
const R = Sky.Rewards;
const A = Sky.Achievements;
const E = Sky.Events;
const NA = Sky.NyActivities;

/* ================================================================== */
/* 1. halfReward: примеры из постановки                               */
/* ================================================================== */
{
  const cases = [[8, 4], [10, 5], [20, 10], [15, 7], [12, 6], [5, 2],
    [3, 1], [2, 1], [1, 1], [0, 0], [47, 23], [360, 180], [60, 30]];
  ok('halfReward: 8→4, 10→5, 15→7, 3→1, 1→1, 0→0',
    cases.every(function (c) { return halfReward(c[0]) === c[1]; }), cases);
}

/* ================================================================== */
/* 2. Уровни, лиги, достижения, дела, приказы, квесты                  */
/* ================================================================== */
{
  const levelExpected = { 2: 2, 3: 5, 5: 7, 7: 10, 10: 15 };
  let levelsOk = true;
  for (let l = 1; l <= 99; l++) {
    const want = levelExpected[l] != null ? levelExpected[l]
      : (l > 10 && l % 5 === 0 ? 5 : 0);
    if (economy.levelReward(l) !== want || R.levelReward(l) !== want) {
      levelsOk = false; break;
    }
  }
  ok('уровни: 2→2, 3→5, 5→7, 7→10, 10→15, каждый 5-й после 10 → 5 (сервер=клиент)',
    levelsOk && economy.levelReward(15) === 5 && economy.levelReward(95) === 5 &&
    economy.levelReward(99) === 0 && R.levelReward(20) === 5);
  ok('уровни: клиентское зеркало LEVEL_REWARDS совпадает с сервером',
    JSON.stringify(R.LEVEL_REWARDS) === JSON.stringify({ 2: 2, 3: 5, 5: 7, 7: 10, 10: 15 }));
  const ecoFallback = fs.readFileSync(path.join(root, 'js/core/economy.js'), 'utf8');
  ok('уровни: fallback в js/core/economy.js обновлён (2/5/7/10/15 и 5 после 10)',
    /if \(level === 2\) return 2;/.test(ecoFallback) &&
    /if \(level === 3\) return 5;/.test(ecoFallback) &&
    /if \(level === 5\) return 7;/.test(ecoFallback) &&
    /if \(level === 7\) return 10;/.test(ecoFallback) &&
    /if \(level === 10\) return 15;/.test(ecoFallback) &&
    /level % 5 === 0\) return 5;/.test(ecoFallback) &&
    !/if \(level === 2\) return 5;/.test(ecoFallback));

  const leaguesExpected = {
    meadows: 0, cliffs: 5, storms: 7, sky: 10, legend: 15
  };
  let leaguesOk = R.leagues.length === 5;
  for (const l of R.leagues) {
    const srv = economy.catalog.leagueById[l.id];
    if (!srv || srv.gems !== leaguesExpected[l.id] || l.reward !== leaguesExpected[l.id] ||
        R.leagueReward(l.id) !== leaguesExpected[l.id]) {
      leaguesOk = false; break;
    }
  }
  ok('лиги: Бриз 0, Ветров 5, Гроз 7, Небесная 10, Легенды 15 (сервер=клиент)',
    leaguesOk && R.leagueReward('cliffs') === 5 && R.leagueReward('storms') === 7 &&
    R.leagueReward('sky') === 10 && R.leagueReward('legend') === 15);

  const oldAch = {
    th5: [9, 10], th8: [12, 10], th10: [16, 10],
    battles10: [3, 10], wins10: [3, 10], wins30: [7, 10], stars100: [7, 10],
    perfect: [6, 10], repel1: [2, 10], repel10: [5, 10], repel50: [8, 10],
    gold10k: [2, 10], gold100k: [3, 10], gold1m: [7, 10], elix100k: [3, 10],
    troops50: [2, 10], troops250: [3, 10], army_full: [5, 10],
    spell_cauldron: [3, 10], hero1: [3, 10], obst10: [2, 10], obst50: [3, 10],
    build25: [3, 10], builder1: [5, 10]
  };
  S.newGame();
  let achOk = A.list.length === 24 && economy.catalog.achievementList.length === 24;
  let achGems = 0, achXp = 0;
  for (const a of A.list) {
    const srv = economy.catalog.achievements[a.id];
    const old = oldAch[a.id];
    if (!srv || !old) { achOk = false; break; }
    if (a.reward !== halfReward(old[0]) || srv.gems !== halfReward(old[0]) ||
        srv.xp !== halfReward(old[1])) { achOk = false; break; }
    achGems += a.reward;
    achXp += srv.xp;
  }
  ok('достижения: 24 шт., алмазы/опыт = halfReward старых, сервер=клиент',
    achOk && achGems === 53 && achXp === 120 && A.totalReward === 53,
    { achOk: achOk, gems: achGems, xp: achXp, total: A.totalReward });

  const daily = S._dailyDefs(false);
  const weekly = S._dailyDefs(true);
  const orders = S._dailyOrderDefs();
  let dailyOk = daily.length === 3 && weekly.length === 1 && orders.length === 3;
  for (const d of daily) {
    const srv = economy.catalog.daily[d.id];
    if (!srv || srv.gems !== d.reward || d.reward !== (d.id === 'win' ? 1 : 1)) dailyOk = false;
  }
  for (const d of weekly) {
    const srv = economy.catalog.weekly[d.id];
    if (!srv || srv.gems !== d.reward || d.reward !== 4) dailyOk = false;
  }
  ok('дела Совета: 3 дневных по 1 алмазу, недельное 4 (сервер=клиент)',
    dailyOk && economy.catalog.daily.collect.gems === 1 &&
    economy.catalog.daily.train.gems === 1 && economy.catalog.daily.win.gems === 1 &&
    economy.catalog.weekly.battles.gems === 4);

  const orderExpected = {
    raid: { gems: 6, gold: 1250 },
    build: { gems: 5, elixir: 1250 },
    harvest: { gems: 4, gold: 750 }
  };
  let orderOk = true;
  for (const d of orders) {
    const srv = economy.catalog.orders[d.id];
    const exp = orderExpected[d.id];
    if (!srv || !exp || srv.gems !== d.reward || srv.gems !== exp.gems ||
        !d.bonus || !srv.bonus || srv.bonus.currency !== d.bonus.currency ||
        srv.bonus.amount !== d.bonus.amount || d.bonus.amount !== exp[d.bonus.currency]) {
      orderOk = false; break;
    }
    const spec = economy.rewardForKey('order:' + economy.serverDayKey(economy.serverNow()) + ':' + d.id);
    if (!spec || spec.gems !== exp.gems || spec[d.bonus.currency] !== exp[d.bonus.currency]) {
      orderOk = false; break;
    }
  }
  ok('приказ дня: 6/5/4 алмаза + 1250/1250/750 ресурсов (сервер=клиент=orderRewardSpec)',
    orderOk && economy.catalog.orders.raid.bonus.amount === 1250 &&
    economy.catalog.orders.harvest.bonus.amount === 750);

  const qCtx = {
    console: console, setTimeout: function () { return 0; }, clearTimeout: function () {},
    document: { readyState: 'loading', addEventListener: function () {}, getElementById: function () { return null; } },
    window: null,
    Sky: {
      State: {
        game: {
          tutorial: 6, quests: { claimed: {} }, buildings: [], army: {},
          attackLog: [], resources: { gems: 0 }, stats: {}, xp: 0
        }
      },
      UI: { openProgress: function () {} }
    }
  };
  qCtx.window = qCtx;
  vm.createContext(qCtx);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/ui/quests.js'), 'utf8'), qCtx,
    { filename: 'js/ui/quests.js' });
  const qlist = qCtx.Sky.Quests.list();
  const qExpected = [5, 5, 5, 7, 12];
  ok('обучающие квесты: 5/5/5/7/12 = 34 алмаза (вместо 70)',
    qlist.length === 5 && qlist.every(function (q, i) { return q.reward === qExpected[i]; }) &&
    qlist.reduce(function (s, q) { return s + q.reward; }, 0) === 34,
    qlist.map(function (q) { return q.reward; }));
}

/* ================================================================== */
/* 3. Новогоднее событие (сервер + клиент)                            */
/* ================================================================== */
{
  const srv = events.CATALOG;
  const cli = E.catalog();
  const doorGemsSrv = srv.doors.reduce(function (s, d) { return s + d.reward.gems; }, 0);
  const doorGemsCli = cli.doors.reduce(function (s, d) { return s + d.reward.gems; }, 0);
  const doorXpSrv = srv.doors.reduce(function (s, d) { return s + d.reward.xp; }, 0);
  const doorGold = srv.doors.reduce(function (s, d) { return s + d.reward.gold; }, 0);
  const doorElix = srv.doors.reduce(function (s, d) { return s + d.reward.elixir; }, 0);
  const doorDark = srv.doors.reduce(function (s, d) { return s + d.reward.dark; }, 0);
  ok('двери: 25 шт., алмазы 1 каждая (сумма 25), опыт 10 (250), ресурсы 150/150/15',
    doorGemsSrv === 25 && doorGemsCli === 25 && doorXpSrv === 250 &&
    doorGold === 300 && doorElix === 300 && doorDark === 15 &&
    srv.doors.every(function (d) { return d.reward.gems === 1 && d.reward.xp === 10; }),
    { doorGemsSrv: doorGemsSrv, doorXpSrv: doorXpSrv, doorGold: doorGold, doorElix: doorElix, doorDark: doorDark });

  const trackGemsSrv = srv.track.reduce(function (s, t) { return s + t.reward.gems; }, 0);
  const trackGemsCli = cli.track.reduce(function (s, t) { return s + t.reward.gems; }, 0);
  const trackXpSrv = srv.track.reduce(function (s, t) { return s + t.reward.xp; }, 0);
  ok('трек: 9 тиров, 9 алмазов, 178 опыта (halfReward по тирам), сервер=клиент',
    trackGemsSrv === 9 && trackGemsCli === 9 && trackXpSrv === 178 &&
    srv.track.every(function (t, i) {
      return t.reward.gems === cli.track[i].reward.gems &&
        t.reward.xp === cli.track[i].reward.xp &&
        t.reward.xp === [10, 12, 15, 17, 20, 22, 25, 27, 30][i];
    }), { trackGemsSrv: trackGemsSrv, trackXpSrv: trackXpSrv });

  ok('снежинки: 6 шт. по 1 алмазу и 10 опыта; завершение 0 алмазов и 25 опыта',
    srv.snowflakes.length === 6 &&
    srv.snowflakes.every(function (s, i) {
      return s.reward.gems === 1 && s.reward.xp === 10 &&
        cli.snowflakes[i].reward.xp === 10;
    }) &&
    srv.snowAll.reward.gems === 0 && srv.snowAll.reward.xp === 25 &&
    cli.snowAll.reward.xp === 25 &&
    srv.snowAll.cosmetic && cli.snowAll.cosmetic);

  ok('летопись: 5 алмазов и 25 опыта (сервер=клиент), косметика на месте',
    srv.yearbook.reward.gems === 5 && srv.yearbook.reward.xp === 25 &&
    cli.yearbook.reward.gems === 5 && cli.yearbook.reward.xp === 25 &&
    srv.yearbook.cosmetic.id === 'badge_ny_chronicler' &&
    cli.yearbook.cosmetic.id === 'badge_ny_chronicler');
  ok('клиентский claimableKeys: летопись оценивается в 5 алмазов',
    S.newGame() && (function () {
      S.game.tutorial = 6;
      const now = Date.parse('2026-12-22T12:00:00+03:00');
      E._setStateForTests({
        id: 'ny2026', enabled: true, phase: 'active', now: now, dayKey: '2026-12-22',
        startsAt: events.CATALOG.startsAt, endsAt: events.CATALOG.endsAt,
        catchupEndsAt: events.CATALOG.catchupEndsAt
      }, Date.now());
      const yb = E.claimableKeys(S.game).find(function (k) { return k.key === 'event:ny26:yearbook'; });
      E._resetForTests();
      return !!yb && yb.gems === 5;
    })());

  const bossSrv = events.CATALOG.boss.reward;
  ok('босс «Остров Метели»: 5 алмазов и 30 опыта (сервер=клиент), метка косметическая',
    bossSrv.gems === 5 && bossSrv.xp === 30 &&
    nyAct.BOSS_REWARD.gems === 5 && nyAct.BOSS_REWARD.xp === 30 &&
    NA.BOSS_REWARD.gems === 5 && NA.BOSS_REWARD.xp === 30 &&
    events.CATALOG.boss.cosmetic.title === 'Покоритель Метели');
  ok('сугробы: DRIFT_XP 2 (клиент=сервер), очки трека 3 и +1 алмаз за 10/20/30 не тронуты',
    nyAct.DRIFT_XP === 2 && nyAct.DRIFT_POINTS === 3 &&
    JSON.stringify(nyAct.DRIFT_MILESTONES) === JSON.stringify([10, 20, 30]) &&
    (function () {
      S.newGame();
      const now = Date.parse('2026-12-21T12:00:00+03:00');
      E._setStateForTests({
        id: 'ny2026', enabled: true, phase: 'active', now: now, dayKey: '2026-12-21',
        startsAt: events.CATALOG.startsAt, endsAt: events.CATALOG.endsAt,
        catchupEndsAt: events.CATALOG.catchupEndsAt
      }, Date.now());
      const info = E.drifts();
      E._resetForTests();
      return info && info.xpPerClear === 2 && info.pointsPerClear === 3;
    })());
}

/* ================================================================== */
/* 4. Удержание, реклама, PvE/PvP                                     */
/* ================================================================== */
{
  ok('возврат: подарок 1 алмаз / 15 опыта; 3 дела по 1 алмазу (опыт 7/7/10)',
    retention.RETURN_GIFT_REWARD.gems === 1 && retention.RETURN_GIFT_REWARD.xp === 15 &&
    retention.RETURN_QUESTS.length === 3 &&
    JSON.stringify(retention.RETURN_QUESTS.map(function (q) { return [q.reward.gems, q.reward.xp]; })) ===
      JSON.stringify([[1, 7], [1, 7], [1, 10]]));
  ok('первая неделя: 7 шагов, 14 алмазов и 53 опыта',
    retention.ONBOARD_STEPS.length === 7 &&
    retention.ONBOARD_STEPS.reduce(function (s, x) { return s + x.reward.gems; }, 0) === 14 &&
    retention.ONBOARD_STEPS.reduce(function (s, x) { return s + x.reward.xp; }, 0) === 53 &&
    JSON.stringify(retention.ONBOARD_STEPS.map(function (x) { return x.reward.gems; })) ===
      JSON.stringify([2, 2, 2, 2, 2, 2, 2]) &&
    JSON.stringify(retention.ONBOARD_STEPS.map(function (x) { return x.reward.xp; })) ===
      JSON.stringify([5, 5, 7, 7, 7, 10, 12]));

  S.newGame();
  S.game.tutorial = 6;
  S.game.returnGift = {
    v: 1, active: true, day: '2026-12-20', lastClaimAt: 0, serverActiveAt: 0,
    base: { collected: 0, troopsTrained: 0, wins: 0 }
  };
  const nowMs = Date.parse('2026-12-20T12:00:00+03:00');
  const retInfo = S.returnInfo(nowMs);
  ok('клиент удержания: gift 1/15 и дела 1/7,1/7,1/10',
    retInfo.gift && retInfo.gift.gems === 1 && retInfo.gift.xp === 15 &&
    JSON.stringify(retInfo.quests.map(function (q) { return [q.reward.gems, q.reward.xp]; })) ===
      JSON.stringify([[1, 7], [1, 7], [1, 10]]),
    retInfo.gift && { gift: retInfo.gift, quests: retInfo.quests });
  S.game.onboard = {
    v: 1, step: 0, startedAt: 1, completedAt: 0, introShown: false,
    base: { collected: 0, troopsTrained: 0, attacks: 0, wins: 0, buildLevels: 1, tasks: 0 }
  };
  const obInfo = S.onboardInfo(nowMs);
  ok('клиент первая неделя: шаг 1 — 2 алмаза и 5 опыта',
    obInfo.step === 1 && obInfo.reward && obInfo.reward.gems === 2 && obInfo.reward.xp === 5,
    obInfo.reward);

  S.newGame();
  S.game.resources.gems = 0;
  S.game.adDay = '';
  S.game.lastAd = 0;
  const adRes = S.claimAd();
  ok('реклама: claimAd даёт +1 алмаз (лимит 5/день и кулдаун 1ч не тронуты)',
    adRes.ok === true && adRes.gems === 1 && S.game.resources.gems === 1 &&
    S.AD_DAILY_LIMIT === 5 &&
    /AD_DAILY_LIMIT = 5/.test(fs.readFileSync(path.join(root, 'js/ui/gems.js'), 'utf8')) &&
    /adReward = 1/.test(fs.readFileSync(path.join(root, 'js/ui/gems.js'), 'utf8')) &&
    /watchAd\('small', 2,/.test(fs.readFileSync(path.join(root, 'js/ui/gems.js'), 'utf8')) &&
    /watchAd\('big', 4,/.test(fs.readFileSync(path.join(root, 'js/ui/gems.js'), 'utf8')) &&
    /reward: 2, ready: smallReady/.test(fs.readFileSync(path.join(root, 'js/ui/gems.js'), 'utf8')) &&
    /reward: 4, ready: bigReady/.test(fs.readFileSync(path.join(root, 'js/ui/gems.js'), 'utf8')),
    { adRes: adRes, gems: S.game.resources.gems });

  const pveLv = Sky.PveData.levels;
  let pveFirstOk = true;
  for (let id = 1; id <= Sky.PveData.total; id++) {
    const lv = pveLv[id];
    if (!lv || lv.firstReward.gems !== 1) { pveFirstOk = false; break; }
  }
  ok('PvE: firstReward.gems = 1 на всех 50 уровнях (боссы 3→1)',
    pveFirstOk && pveLv[1].firstReward.gems === 1 && pveLv[5].firstReward.gems === 1);

  S.newGame();
  S.game.obstacles = [];
  S.game.resources.gems = 0;
  S.game.pve = { stars: {}, best: {}, gemStars: {}, rewarded: {}, firstGems: {}, current: 1 };
  const r1 = S.applyBattleResult({ stars: 2, percent: 60, pvp: true, trophies: 20, loot: {} });
  ok('PvP: 2★ дают 1 алмаз (halfReward(2)), не 2', r1.gems === 1 && r1.gemsStars === 1, r1);
  S.game.xp = 0;
  const pvp1 = S.applyBattleResult({ stars: 1, percent: 50, pvp: true, trophies: 5, loot: {} });
  const pvp3 = S.applyBattleResult({ stars: 3, percent: 100, pvp: true, trophies: 5, loot: {} });
  ok('PvP: 1★/3★ тоже по 1 алмазу за бой (не больше 1)',
    pvp1.gems === 1 && pvp3.gems === 1, { pvp1: pvp1.gems, pvp3: pvp3.gems });

  S.newGame();
  S.game.obstacles = [];
  S.game.resources.gems = 0;
  S.game.xp = 0;
  S.game.pve = { stars: {}, best: {}, gemStars: {}, rewarded: {}, firstGems: {}, current: 1 };
  const first = S.applyBattleResult({ stars: 3, percent: 100, pvp: false, pveId: 1, loot: {} });
  ok('PvE: первое 3★ обычного уровня — 1 за звёзды + 1 за первое = 2 (было 4)',
    first.gemsStars === 1 && first.gemsFirst === 1 && first.gems === 2 && S.amount('gems') === 2,
    { stars: first.gemsStars, first: first.gemsFirst, total: first.gems, bal: S.amount('gems'), xp: S.game.xp, ledger: S.game.rewardLedger });
  S.game.pve.stars[1] = 3;
  const repeat = S.applyBattleResult({ stars: 3, percent: 100, pvp: false, pveId: 1, loot: {} });
  ok('PvE: повтор 3★ даёт 0', repeat.gems === 0 && S.amount('gems') === 2,
    { gems: repeat.gems, bal: S.amount('gems') });

  S.game.pve.stars[2] = 0;
  S.game.pve.current = 2;
  const stair1 = S.applyBattleResult({ stars: 1, percent: 40, pvp: false, pveId: 2, loot: {} });
  S.game.pve.stars[2] = 1;
  const stair3 = S.applyBattleResult({ stars: 3, percent: 100, pvp: false, pveId: 2, loot: {} });
  ok('PvE: 1★→3★ уровня 2 суммарно дают 1 алмаз за звёзды (не 2-3)',
    stair1.gemsStars === 1 && stair1.gemsFirst === 1 &&
    stair3.gemsStars === 0 && stair3.gemsFirst === 0,
    { stair1: stair1.gemsStars, first1: stair1.gemsFirst, stair3: stair3.gemsStars });

  S.newGame();
  S.game.obstacles = [{ uid: 99, kind: 'rock', x: 0, y: 0, end: Date.now() - 1 }];
  S.game.resources.gems = 0;
  S.tick(true);
  ok('уборка препятствия: +1 алмаз (минимум 1 сохранён)',
    S.game.resources.gems === 1 && S.game.stats.obstacles === 1,
    { gems: S.game.resources.gems, obs: S.game.stats.obstacles });
}

/* ================================================================== */
/* 5. dailyPrize не изменён                                           */
/* ================================================================== */
{
  const expected = [
    { day: 1, gems: 1, goldPct: 5, elixirPct: 5 },
    { day: 2, gems: 1, goldPct: 6, elixirPct: 6 },
    { day: 3, gems: 2, goldPct: 8, elixirPct: 8 },
    { day: 4, gems: 3, goldPct: 10, elixirPct: 10 },
    { day: 5, gems: 4, goldPct: 11, elixirPct: 11 },
    { day: 6, gems: 7, goldPct: 13, elixirPct: 13 },
    { day: 7, gems: 10, goldPct: 15, elixirPct: 15 }
  ];
  ok('dailyPrize (сервер): финальная таблица владельца без уменьшения',
    JSON.stringify(dailyPrize.DAYS) === JSON.stringify(expected) &&
    JSON.stringify(retention.DAILY_PRIZE_DAYS) === JSON.stringify(expected));
  S.newGame();
  S.game.tutorial = 6;
  S.game.dailyPrize = { v: 1, lastDay: '2026-12-17', day: 6 };
  const plan = S.dailyPrizePlan(Date.parse('2026-12-18T10:00:00+03:00'));
  ok('dailyPrize (клиент): день 7 — 10 алмазов, 15% золота/эфира (не уменьшено)',
    plan.nextDay === 7 && plan.reward.gems === 10 &&
    plan.goldPct === 15 && plan.elixirPct === 15 &&
    plan.key === 'login:2026-12-18:7',
    { reward: plan.reward, goldPct: plan.goldPct, elixirPct: plan.elixirPct, key: plan.key });
  const srcGems = fs.readFileSync(path.join(root, 'js/ui/gems.js'), 'utf8');
  ok('gems.js: таблица DAILY_PRIZE_DAYS не уменьшена',
    /\{ day: 7, gems: 10, goldPct: 15, elixirPct: 15 \}/.test(srcGems) &&
    /\{ day: 5, gems: 4, goldPct: 11, elixirPct: 11 \}/.test(srcGems));
}

/* ================================================================== */
/* 6. Совместимость: старые ledger-записи не пересчитываются          */
/* ================================================================== */
async function legacyLedgerTests() {
  /* Клиент: загрузка сейва со старыми суммами не меняет ledger. */
  S.newGame();
  const oldSave = JSON.parse(JSON.stringify(S.game));
  oldSave.rewardLedger = {
    'level:2': { at: 1, reward: { gems: 5, gold: 0, elixir: 0, dark: 0, xp: 0 } },
    'ach:th5': { at: 2, reward: { gems: 9, xp: 10 } },
    'event:ny26:door:3': { at: 3, reward: { gems: 2, xp: 20 } },
    'daily:2026-12-20:collect': { at: 4, reward: { gems: 2 } }
  };
  store[Sky.Config.SAVE_KEY] = JSON.stringify(oldSave);
  S.game = null;
  S.load();
  ok('клиент: старые rewardLedger-суммы сохраняются при load без пересчёта',
    S.game && S.game.rewardLedger['level:2'].reward.gems === 5 &&
    S.game.rewardLedger['ach:th5'].reward.gems === 9 &&
    S.game.rewardLedger['ach:th5'].reward.xp === 10 &&
    S.game.rewardLedger['event:ny26:door:3'].reward.gems === 2 &&
    S.game.rewardLedger['daily:2026-12-20:collect'].reward.gems === 2,
    S.game && S.game.rewardLedger);

  /* Сервер: старые ledger-записи отдаются как already со старой суммой,
     новые награды по ним не пересчитываются. */
  const now = Date.parse('2026-12-22T12:00:00+03:00');
  events._setNow(now);
  try {
    const player = 'web:' + 'a'.repeat(32);
    const token = 'b'.repeat(64);
    const save = {
      v: 1, name: 'СтарыйСейв', xp: 100, trophies: 0,
      resources: { gold: 1000, elixir: 1000, dark: 0, gems: 100 },
      buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 1 }],
      stats: {}, pve: { stars: {} }, rewardLedger: {}, xpAwards: {}
    };
    const record = {
      rev: 1,
      updated_at: new Date(now).toISOString(),
      economy: {
        ledger: {
          'level:2': { at: 1, reward: { gems: 5, gold: 0, elixir: 0, dark: 0, xp: 0 }, kind: 'level', id: '2' },
          'event:ny26:door:3': { at: 2, reward: { gems: 2, gold: 0, elixir: 0, dark: 0, xp: 20 }, kind: 'event_door', id: 'door:3' }
        }
      }
    };
    const cloud = {
      maxBytes: 1024 * 1024,
      authWeb: function () { return { ok: true, player: player }; },
      peekMeta: function () { return { rev: record.rev, economy: record.economy, updated_at: record.updated_at }; },
      peek: function () { return { rev: record.rev, save: record.save }; },
      update: function (p, mutate) {
        const res = mutate(record.save, record);
        if (!res || res.ok !== true) return res || { ok: false, error: 'update_failed' };
        record.rev += 1;
        return { ok: true, rev: record.rev, result: res };
      }
    };
    record.save = save;

    async function claimKey(key) {
      const body = JSON.stringify({ player: player, token: token, key: key });
      const req = Readable.from([Buffer.from(body, 'utf8')]);
      req.method = 'POST';
      let status = 0;
      let raw = '';
      const res = {
        writeHead: function (s) { if (!status) status = s; },
        end: function (b) { raw = raw || (b ? Buffer.from(b).toString('utf8') : ''); }
      };
      const url = { pathname: '/economy/claim', searchParams: new URLSearchParams() };
      const handled = await economy.handleEconomyRequest(req, res, url, {}, cloud, null, {});
      let json = null;
      try { json = raw ? JSON.parse(raw) : null; } catch (e) { json = null; }
      return { handled: handled, status: status, json: json };
    }

    let r = await claimKey('event:ny26:door:3');
    ok('сервер: старая запись event:ny26:door:3 → already, старая сумма 2/20 (новая 1/10)',
      r.handled === true && r.status === 200 && r.json && r.json.ok === true &&
      r.json.already === true && r.json.reward.gems === 2 && r.json.reward.xp === 20,
      { handled: r.handled, status: r.status, json: r.json });
    r = await claimKey('level:2');
    ok('сервер: старая запись level:2 → already, старая сумма 5 (новая 2)',
      r.handled === true && r.status === 200 && r.json && r.json.ok === true &&
      r.json.already === true && r.json.reward.gems === 5,
      { handled: r.handled, status: r.status, json: r.json });
    ok('сервер: ledger не перезаписан и не уменьшен',
      record.economy.ledger['event:ny26:door:3'].reward.gems === 2 &&
      record.economy.ledger['level:2'].reward.gems === 5 &&
      record.save.resources.gems === 100, record.economy.ledger);
    ok('сервер: новые награды каталога всё равно уменьшены',
      economy.rewardForKey('event:ny26:door:3').gems === 1 &&
      economy.rewardForKey('event:ny26:door:3').xp === 10 &&
      economy.rewardForKey('level:2').gems === 2);
  } finally {
    events._resetForTests();
  }

  /* plausibility: старые суммы в ledger не помечаются как читерские. */
  const nowMs = Date.parse('2026-12-25T12:00:00+03:00');
  const oldSaveCheck = {
    v: 1, name: 'СтарыйИгрок', nameSet: true, playerId: 'c'.repeat(32),
    createdAt: nowMs - 30 * 86400000, lastSeen: nowMs,
    resources: { gold: 1000, elixir: 1000, dark: 0, gems: 100 },
    xp: 100, tutorial: 6, nextUid: 2, builders: 2, trophies: 400,
    buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 1 }],
    obstacles: [],
    stats: {
      attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0,
      collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0,
      defenses: 0, buildersBought: 0
    },
    pve: { stars: {}, best: {}, gemStars: {}, rewarded: {}, firstGems: {} },
    xpAwards: {},
    rewardLedger: {
      'event:ny26:door:3': { at: nowMs - 3 * 86400000, reward: { gems: 2, xp: 20 } },
      'event:ny26:yearbook': { at: nowMs - 3 * 86400000, reward: { gems: 10, xp: 50 } },
      'level:2': { at: nowMs - 2 * 86400000, reward: { gems: 5 } },
      'ach:th5': { at: nowMs - 2 * 86400000, reward: { gems: 9, xp: 10 } },
      'return:gift:2026-12-20': { at: nowMs - 5 * 86400000, reward: { gems: 3, xp: 30 } },
      'return:quest:2026-12-20:collect': { at: nowMs - 5 * 86400000, reward: { gems: 1, xp: 15 } },
      'onboard:1': { at: nowMs - 6 * 86400000, reward: { gems: 4, xp: 10 } },
      'daily:2026-12-24:collect': { at: nowMs - 86400000, reward: { gems: 2 } },
      'order:2026-12-24:raid': { at: nowMs - 86400000, reward: { gems: 12, gold: 2500 } }
    }
  };
  const pl = plausibility.evaluateSave(oldSaveCheck, { nowMs: nowMs });
  ok('plausibility: честный старый сейв со старыми наградами не помечен',
    pl.suspicious === false && pl.flags.length === 0, pl);
}

(async function main() {
  try {
    await legacyLedgerTests();
  } catch (err) {
    fail += 1;
    console.log('  FAIL: legacyLedgerTests threw: ' + (err && err.stack ? err.stack : err));
  }
  if (fail) {
    console.log('\ntest_rewards_policy: ' + pass + ' passed, ' + fail + ' failed');
    process.exit(1);
  }
  console.log('test_rewards_policy: ' + pass + ' passed, 0 failed');
})();
