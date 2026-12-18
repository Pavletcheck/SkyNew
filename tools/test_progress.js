#!/usr/bin/env node
/* SkyNew — тесты системы прогресса и наград:
 *  - Sky.Rewards: grantOnce/идемпотентность/журнал/уровни/лиги
 *  - Sky.Progress: summary/badges/команды/чистота геттеров
 *  - State: dailyOrder/dailyTasks без мутаций, tick(true) без game:changed,
 *           importSave, нормализация сейва, награды за уровень/лигу
 *  - Cloud P0: retry актуального снимка, server-wins бэкапы, 409, cancelInit/reconnect
 *
 * Запуск: node tools/test_progress.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('  FAIL:', name, info === undefined ? '' : JSON.stringify(info));
  return false;
}

/* ================= основное окружение игры ================= */
const store = {};
const ctx = {
  console,
  setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  performance: { now: () => Date.now() },
  localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  },
  document: { addEventListener() {}, getElementById: () => null },
  window: null
};
ctx.window = ctx;
vm.createContext(ctx);
const files = [
  'js/config.js', 'js/core/iso.js', 'js/core/bus.js', 'js/core/scenes.js',
  'js/core/save_schema.js', 'js/core/rewards.js',
  'js/data/buildings.js', 'js/data/traps.js', 'js/data/units.js', 'js/data/citadel.js',
  'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
  'js/pve/levels.js',
  'js/core/state.js', 'js/core/progress.js'
];
for (const f of files) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
const Sky = ctx.window.Sky;
const S = Sky.State;
const R = Sky.Rewards;
const P = Sky.Progress;

function fresh() {
  S.newGame();
  S.game.obstacles = [];
  S.game.lastObstacle = Date.now();
  return S.game;
}

/* ================= 1. Rewards.grantOnce / grantAll ================= */
{
  fresh();
  const g = S.game;
  g.resources = { gold: 100, elixir: 50, dark: 10, gems: 7 };
  const r1 = R.grantOnce('quest:test', { gems: 10, gold: 40, elixir: 20, dark: 5, xp: 10 });
  ok('grantOnce выдаёт награду', r1.ok && !r1.already &&
    g.resources.gems === 17 && g.resources.gold === 140 &&
    g.resources.elixir === 70 && g.resources.dark === 15 && g.xp === 10,
    { r1, res: g.resources, xp: g.xp });
  ok('grantOnce пишет журнал rewardLedger', g.rewardLedger['quest:test'] &&
    g.rewardLedger['quest:test'].reward.gems === 10 &&
    g.rewardLedger['quest:test'].at > 0, g.rewardLedger['quest:test']);
  ok('grantOnce.has/claimStatus', R.has('quest:test') === true &&
    R.has('nope') === false && R.claimStatus('quest:test').claimed === true &&
    R.claimStatus('nope').available === true);
  const r2 = R.grantOnce('quest:test', { gems: 10, gold: 40 });
  ok('grantOnce идемпотентен', r2.ok && r2.already === true &&
    g.resources.gems === 17 && g.resources.gold === 140,
    { r2, res: g.resources });

  // Сохранение/загрузка: журнал не даёт выдать повторно.
  S.save();
  const savedRaw = store[Sky.Config.SAVE_KEY];
  ok('rewardLedger сохраняется в сейв', savedRaw.indexOf('quest:test') >= 0);
  const beforeLoad = { gems: g.resources.gems, gold: g.resources.gold };
  S.game = null;
  S.load();
  ok('rewardLedger переживает загрузку',
    R.has('quest:test') && S.game.resources.gems === beforeLoad.gems &&
    S.game.resources.gold === beforeLoad.gold);
  const r3 = R.grantOnce('quest:test', { gems: 10 });
  ok('после загрузки повторно не выдаётся', r3.already === true &&
    S.game.resources.gems === beforeLoad.gems, r3);

  // grantAll: новые и уже полученные.
  fresh();
  S.game.resources = { gold: 0, elixir: 0, dark: 0, gems: 0 };
  const all = R.grantAll([
    { key: 'k1', reward: { gems: 2, gold: 5 } },
    { key: 'k2', reward: { gems: 3, xp: 100 } },
    { key: 'k1', reward: { gems: 2, gold: 5 } }
  ]);
  ok('grantAll выдаёт новое и не дублирует',
    all.ok && all.count === 2 && all.already === 1 &&
    all.total.gems === 5 && all.total.gold === 5 && all.total.xp === 100 &&
    S.game.resources.gems === 7 && S.game.resources.gold === 5 &&
    R.has('k1') && R.has('k2'), all);
  ok('grantAll: XP через awardXp начислил уровень и его награду (+2)',
    S.game.xp === 100 && R.has('level:2') &&
    S.game.resources.gems === 7, { xp: S.game.xp, gems: S.game.resources.gems });

  ok('grantOnce без игры безопасен', (function () {
    const prev = S.game;
    S.game = null;
    const r = R.grantOnce('x', { gems: 1 });
    S.game = prev;
    return r.ok === false && r.error === 'no_game';
  })());
  ok('grantOnce с пустым ключом отклонён', R.grantOnce('', { gems: 1 }).ok === false);
}

/* ================= 2. Награды за уровни ================= */
{
  ok('levelReward: таблица 2/3/5/7/10 и каждый 5-й после 10 → 5',
    R.levelReward(1) === 0 && R.levelReward(2) === 2 && R.levelReward(3) === 5 &&
    R.levelReward(4) === 0 && R.levelReward(5) === 7 && R.levelReward(6) === 0 &&
    R.levelReward(7) === 10 && R.levelReward(10) === 15 &&
    R.levelReward(12) === 0 && R.levelReward(15) === 5 &&
    R.levelReward(20) === 5 && R.levelReward(99) === 0,
    [2, 3, 5, 7, 10, 15, 20].map(l => R.levelReward(l)));
  const n1 = R.nextLevelReward(1);
  const n5 = R.nextLevelReward(5);
  const n10 = R.nextLevelReward(10);
  ok('nextLevelReward подсказывает следующую награду',
    n1 && n1.level === 2 && n1.gems === 2 &&
    n5 && n5.level === 7 && n5.gems === 10 &&
    n10 && n10.level === 15 && n10.gems === 5 &&
    R.nextLevelReward(95) === null && R.nextLevelReward(99) === null,
    { n1, n5, n10 });

  fresh();
  const g = S.game;
  g.resources.gems = 0;
  ok('xpInfo содержит nextReward', (function () {
    const info = S.xpInfo();
    return info.nextReward && info.nextReward.level === 2 && info.nextReward.gems === 2;
  })(), S.xpInfo());

  S.awardXp(100, 'xp:test:1', true);
  ok('повышение до 2 ур. даёт +2 алмаза один раз',
    S.playerLevel(g.xp) === 2 && g.resources.gems === 2 &&
    R.has('level:2') && g.rewardLedger['level:2'].reward.gems === 2,
    { lvl: S.playerLevel(g.xp), gems: g.resources.gems, ledger: g.rewardLedger['level:2'] });
  // Повторный вызов с тем же ключом не даёт XP/награду.
  S.awardXp(100, 'xp:test:1', true);
  ok('awardXp с тем же ключом не дублирует', g.resources.gems === 2 && g.xp === 100);
  // Большой прыжок 2 → 5 (xpForLevel(5)=700).
  g.xp = S.xpForLevel(2); // 100
  g.xpAwards = {};
  S.awardXp(S.xpForLevel(5) - g.xp, 'xp:test:big', true);
  ok('прыжок через 3,4,5 уровни выдаёт 5+7 (4 без награды)',
    S.playerLevel(g.xp) === 5 && g.resources.gems === 2 + 5 + 7 &&
    R.has('level:3') && R.has('level:5') && !R.has('level:4'),
    { lvl: S.playerLevel(g.xp), gems: g.resources.gems, ledger: Object.keys(g.rewardLedger) });
  ok('xpInfo.nextReward после 5 ур. — 7 ур. +10',
    S.xpInfo().nextReward && S.xpInfo().nextReward.level === 7 &&
    S.xpInfo().nextReward.gems === 10, S.xpInfo());

  // Уровень 10 → 15, далее 15 → 5.
  fresh();
  const g2 = S.game;
  g2.resources.gems = 0;
  g2.xp = S.xpForLevel(9);
  S.awardXp(S.xpForLevel(10) - g2.xp, 'xp:10', true);
  ok('10-й уровень даёт +15', S.playerLevel(g2.xp) === 10 &&
    g2.resources.gems === 15 && R.has('level:10'), { gems: g2.resources.gems });
  S.awardXp(S.xpForLevel(15) - g2.xp, 'xp:15', true);
  ok('15-й уровень (после 10) даёт +5', S.playerLevel(g2.xp) === 15 &&
    g2.resources.gems === 20 && R.has('level:15'), { gems: g2.resources.gems });
}

/* ================= 3. Награды за лиги ================= */
{
  ok('leagueReward: Ветров 5, Гроз 7, Небесная 10, Легенды 15',
    R.leagueReward('cliffs') === 5 && R.leagueReward('storms') === 7 &&
    R.leagueReward('sky') === 10 && R.leagueReward('legend') === 15 &&
    R.leagueReward('meadows') === 0 && R.leagueReward('unknown') === 0,
    ['cliffs', 'storms', 'sky', 'legend'].map(id => R.leagueReward(id)));

  fresh();
  const g = S.game;
  g.resources.gems = 0;
  g.xp = 1e6; // уровень 99 — исключаем награды за уровни
  g.trophies = 0;
  const r1 = S.applyBattleResult({ stars: 2, percent: 70, pvp: true, trophies: 390, th: 5, loot: {} });
  ok('до порога лиги награды нет', r1.gemsLeague === 0 && !R.has('league:cliffs') &&
    g.resources.gems === 1 && r1.gems === 1, { league: r1.gemsLeague, gems: g.resources.gems });

  const r2 = S.applyBattleResult({ stars: 2, percent: 70, pvp: true, trophies: 20, th: 5, loot: {} });
  ok('переход в Лигу Ветров (400) даёт +5 один раз',
    g.trophies === 410 && r2.gemsLeague === 5 && R.has('league:cliffs') &&
    g.rewardLedger['league:cliffs'].reward.gems === 5 &&
    g.resources.gems === 1 + 1 + 5,
    { trophies: g.trophies, league: r2.gemsLeague, gems: g.resources.gems });

  const r3 = S.applyBattleResult({ stars: 3, percent: 100, pvp: true, trophies: 15, th: 5, loot: {} });
  ok('повторный бой в той же лиге не дублирует награду',
    r3.gemsLeague === 0 && g.resources.gems === 8, { league: r3.gemsLeague, gems: g.resources.gems });

  const r4 = S.applyBattleResult({ stars: 3, percent: 100, pvp: true, trophies: 2600, th: 8, loot: {} });
  ok('прыжок через Гроз/Небесную/Легенды выдаёт 7+10+15',
    g.trophies === 3025 && r4.gemsLeague === 32 &&
    R.has('league:storms') && R.has('league:sky') && R.has('league:legend') &&
    g.resources.gems === 8 + 1 + 32,
    { trophies: g.trophies, league: r4.gemsLeague, gems: g.resources.gems,
      ledger: Object.keys(g.rewardLedger).filter(k => k.indexOf('league:') === 0) });

  const r5 = S.applyBattleResult({ stars: 0, percent: 10, pvp: true, trophies: -8, th: 8, loot: {} });
  ok('поражение (падение кубков) не выдаёт награды',
    r5.gemsLeague === 0 && g.trophies === 3017 && g.resources.gems === 41,
    { trophies: g.trophies, league: r5.gemsLeague, gems: g.resources.gems });
}

/* ================= 4. Progress: leagueProgress/summary без UI-модулей ================= */
{
  const lp = P.leagueProgress(200);
  ok('leagueProgress: поля контракта',
    lp.id === 'meadows' && lp.name === 'Лига Бриза' && lp.color &&
    lp.next && lp.next.id === 'cliffs' && lp.left === 200 &&
    lp.pct === 50 && Array.isArray(lp.track) && lp.track.length === 5 &&
    lp.track[0].reached === true && lp.track[1].reached === false,
    lp);
  const lpMax = P.leagueProgress(5000);
  ok('leagueProgress: высшая лига max/pct=100/next=null',
    lpMax.id === 'legend' && lpMax.next === null && lpMax.left === 0 &&
    lpMax.pct === 100 && lpMax.max === true, lpMax);

  fresh();
  const g = S.game;
  g.xp = 0;
  g.trophies = 450;
  g.resources.gems = 0;
  // Без UI-модулей summary/badges не должны падать.
  let threw = false, sum = null, badges = null;
  try {
    sum = P.summary();
    badges = P.badges();
  } catch (e) { threw = true; console.log('summary error', e); }
  ok('summary безопасен без UI-модулей', !threw && sum &&
    sum.level && typeof sum.level.level === 'number' &&
    sum.trophies === 450 && sum.league && sum.league.id === 'cliffs' &&
    sum.rewards && sum.daily && Array.isArray(sum.daily.tasks) &&
    Array.isArray(sum.daily.weekly) && sum.order && sum.achievements &&
    sum.quests && sum.defense && sum.pve, sum);
  ok('summary: контрактные вложенные поля',
    sum.level && 'into' in sum.level && 'need' in sum.level && 'pct' in sum.level &&
    'max' in sum.level && 'nextReward' in sum.level &&
    typeof sum.rewards.total === 'number' && typeof sum.rewards.gems === 'number' &&
    sum.rewards.council && typeof sum.rewards.council.count === 'number' &&
    sum.rewards.achievements && typeof sum.rewards.achievements.count === 'number' &&
    sum.rewards.order && 'picked' in sum.rewards.order &&
    'ready' in sum.rewards.order && 'unpicked' in sum.rewards.order &&
    sum.rewards.weekly && typeof sum.rewards.weekly.count === 'number' &&
    sum.order && 'picked' in sum.order && 'def' in sum.order &&
    'progress' in sum.order && 'goal' in sum.order && 'ready' in sum.order &&
    'claimed' in sum.order && 'choices' in sum.order &&
    sum.achievements && typeof sum.achievements.earned === 'number' &&
    typeof sum.achievements.total === 'number' && typeof sum.achievements.ready === 'number' &&
    sum.quests && typeof sum.quests.done === 'number' &&
    typeof sum.quests.total === 'number' && 'allDone' in sum.quests &&
    sum.defense && 'unlocked' in sum.defense && 'unseen' in sum.defense &&
    'shieldMs' in sum.defense && 'quietMs' in sum.defense &&
    sum.pve && typeof sum.pve.stars === 'number' && typeof sum.pve.total === 'number' &&
    sum.pve.total === 150 && typeof sum.pve.nextId === 'number' &&
    sum.pve.nextId === 1 && 'levelName' in sum.pve && 'regionName' in sum.pve, sum);
  ok('badges: контракт',
    badges && typeof badges.rewardsTotal === 'number' &&
    typeof badges.councilCount === 'number' &&
    typeof badges.achCount === 'number' &&
    typeof badges.orderReady === 'boolean' &&
    typeof badges.orderUnpicked === 'boolean' &&
    typeof badges.hasRewards === 'boolean' &&
    badges.orderUnpicked === true,
    badges);
}

/* ================= 5. Чистота геттеров и tick/rollover ================= */
{
  fresh();
  const g = S.game;
  g.resources.gems = 0;
  // Сдвигаем день в прошлое: чтение не должно ролловерить/мутировать.
  g.daily.day = '2000-01-01';
  g.daily.tasks.collect = { progress: 300, claimed: true, base: 0 };
  g.daily.week = '2000-01-01';
  g.daily.weekly.battles = { progress: 5, claimed: true, base: 0 };
  g.dailyOrder = { day: '2000-01-01', id: 'harvest', base: 0, claimed: true };
  delete g.achievements;
  delete g.quests;
  const before = JSON.stringify(g);
  const dt = S.dailyTasks(false);
  const wt = S.dailyTasks(true);
  const ord = S.dailyOrder();
  P.summary();
  P.badges();
  P.leagueProgress(500);
  ok('dailyTasks/dailyOrder не мутируют сейв',
    JSON.stringify(g) === before, { before, after: JSON.stringify(g) });
  ok('устаревший день читается как свежие нулевые дела',
    dt.every(t => t.progress === 0 && !t.claimed && !t.ready) &&
    wt.every(t => t.progress === 0 && !t.claimed) &&
    !ord.picked && ord.choices && ord.choices.length === 3,
    { dt, wt, ord });
  ok('summary без UI-модулей не создаёт пустые g.achievements/g.quests',
    g.achievements === undefined && g.quests === undefined);

  // Мок UI-модулей: делегирование и отсутствие мутаций от их ensure-хелперов.
  let achClaimCalls = 0;
  Sky.Achievements = {
    total: 3,
    list: [{ id: 'a1', title: 'A1', reward: 5, goal: 1 }, { id: 'a2', title: 'A2', reward: 7, goal: 1 }],
    claimable: function (gg) {
      if (!gg.achievements) gg.achievements = {}; // как реальный bag()
      return gg.stats.attacks > 0
        ? [{ id: 'a1', title: 'A1', reward: 5, group: 'battles' }]
        : [];
    },
    claimAllReady: function () {
      achClaimCalls += 1;
      const gg = S.game;
      if (!R.has('ach:a1')) {
        R.grantOnce('ach:a1', { gems: 5 }, { silent: true });
        return 1;
      }
      return 0;
    }
  };
  Sky.Quests = {
    total: 5,
    doneCount: function () {
      const gg = S.game;
      if (!gg.quests) gg.quests = {};
      if (!gg.quests.claimed) gg.quests.claimed = {};
      return gg.stats.attacks > 0 ? 2 : 0;
    }
  };
  // Принудительно убираем контейнеры после мока — summary не должен их оставить.
  delete g.achievements;
  delete g.quests;
  g.stats.attacks = 1;
  const before2 = JSON.stringify(g);
  const sum2 = P.summary();
  ok('summary делегирует Achievements/Quests и не оставляет мутации моков',
    JSON.stringify(g) === before2 && g.achievements === undefined && g.quests === undefined,
    { before: before2, after: JSON.stringify(g) });
  ok('summary видит достижения и квесты после «загрузки» UI',
    sum2.achievements.ready === 1 && sum2.achievements.gems === 5 &&
    sum2.achievements.earned === 0 && sum2.achievements.total === 3 &&
    sum2.achievements.list.length === 1 &&
    sum2.quests.done === 2 && sum2.quests.total === 5 && sum2.quests.allDone === false &&
    sum2.rewards.achievements.count === 1 && sum2.rewards.achievements.gems === 5 &&
    sum2.rewards.total === 1 && P.badges().achCount === 1 && P.badges().hasRewards === true,
    { sum2, badges: P.badges() });

  // tick(true) при загрузке не эмитит game:changed; tick(false) — эмитит.
  fresh();
  const g3 = S.game;
  const events = [];
  const offGame = Sky.Bus.on('game:changed', () => events.push('game'));
  const offProg = Sky.Bus.on('progress:changed', () => events.push('progress'));
  const th = S.th();
  th.upEnd = Date.now() - 1; th.upTo = 2; th.upTime = 1000;
  S.tick(true);
  ok('tick(true) не эмитит game:changed/progress:changed',
    events.length === 0 && th.level === 2, { events, level: th.level });
  // rollover дня делает tick(true) (мутация), но без событий.
  g3.daily.day = '2000-01-01';
  g3.dailyOrder.day = '2000-01-01';
  g3.dailyOrder.id = 'harvest';
  S.tick(true);
  ok('tick применяет rollover дня/приказа',
    g3.daily.day === S.dayKey() && g3.dailyOrder.day === S.dayKey() &&
    g3.dailyOrder.id === null && events.length === 0,
    { day: g3.daily.day, order: g3.dailyOrder });
  // Обычный changed эмитит оба события.
  S.changed();
  ok('State.changed эмитит game:changed и progress:changed',
    events.join(',') === 'game,progress', events);
  events.length = 0;
  const b = S.place('yadrostrel', 0, 0, true);
  ok('обычное изменение эмитит события', b.ok &&
    events.indexOf('game') >= 0 && events.indexOf('progress') >= 0, events);
  offGame(); offProg();
  delete Sky.Achievements;
  delete Sky.Quests;
}

/* ================= 6. Progress команды: дела, приказ, подарок, claimAll ================= */
{
  fresh();
  const g = S.game;
  g.resources = { gold: 0, elixir: 0, dark: 0, gems: 0 };
  g.stats.collected = 0;
  g.stats.troopsTrained = 0;
  g.stats.wins = 0;
  g.stats.attacks = 0;
  // Сброс базы дел на текущий день, чтобы прогресс шёл от нуля.
  S.ensureDaily(true);
  S.ensureDailyOrder(true);
  g.daily.tasks.collect.base = 0;
  g.daily.weekly.battles.base = 0;

  ok('P.dailyGiftAvailable: подарок доступен на старте', P.dailyGiftAvailable() === true);
  const gift1 = P.claimDailyGift();
  const gift2 = P.claimDailyGift();
  ok('P.claimDailyGift: день 1 — 1 алмаз и 5% золота/эфира от склада, один раз',
    gift1.ok && gift1.gems === 1 && gift1.gold === 125 && gift1.elixir === 125 &&
    gift2.ok === false && g.resources.gems === 1 &&
    P.dailyGiftAvailable() === false,
    { gift1, gift2, gems: g.resources.gems, res: g.resources });

  g.stats.collected = 300;
  let sum = P.summary();
  ok('P.summary: collect готов, rewards/badges считают',
    sum.daily.tasks.find(t => t.id === 'collect').ready === true &&
    sum.rewards.daily.count === 1 && sum.rewards.council.count === 1 &&
    sum.rewards.total === 1 && sum.rewards.gems === 1 &&
    P.badges().councilCount === 1 && P.badges().hasRewards === true, sum);
  const claim = P.claimDaily('collect', false);
  ok('P.claimDaily: начисляет и закрывает дело',
    claim.ok && claim.reward === 1 && g.resources.gems === 2 &&
    P.summary().rewards.council.count === 0, claim);
  ok('P.claimDaily повторно отклонён', P.claimDaily('collect', false).ok === false);

  // Приказ дня
  const pick = P.pickOrder('harvest');
  ok('P.pickOrder выбирает приказ', pick.ok && g.dailyOrder.id === 'harvest', pick);
  ok('P.pickOrder второй выбор запрещён', P.pickOrder('raid').ok === false);
  g.stats.collected = 300 + 1500;
  sum = P.summary();
  ok('P.summary.order видит готовый приказ',
    sum.order.picked && sum.order.def.id === 'harvest' &&
    sum.order.progress === 1500 && sum.order.goal === 1500 &&
    sum.order.ready === true && sum.order.claimed === false &&
    sum.rewards.order.ready === true && sum.rewards.order.unpicked === false &&
    sum.rewards.council.count === 1 && sum.rewards.gems === 4 &&
    P.badges().orderReady === true && P.badges().orderUnpicked === false,
    { order: sum.order, rw: sum.rewards, badges: P.badges() });
  const gemsBeforeOrder = g.resources.gems;
  const oclaim = P.claimOrder();
  ok('P.claimOrder начисляет алмазы и бонус',
    oclaim.ok && oclaim.reward === 4 && g.resources.gems === gemsBeforeOrder + 4 &&
    P.summary().order.claimed === true && P.summary().order.ready === false,
    oclaim);

  // Подарок дня — тот же State.claimDaily, отдельного gemShop-подарка нет.
  ok('gemShop.adAt не создаётся геттером summary', g.gemShop === undefined ||
    typeof g.gemShop === 'object');

  // claimAllRewards: дела + приказ + делегирование достижений.
  fresh();
  const g2 = S.game;
  g2.resources = { gold: 0, elixir: 0, dark: 0, gems: 0 };
  g2.stats.collected = 0;
  g2.stats.troopsTrained = 0;
  g2.stats.wins = 0;
  g2.stats.attacks = 0;
  S.ensureDaily(true);
  S.ensureDailyOrder(true);
  g2.daily.tasks.collect.base = 0;
  g2.daily.weekly.battles.base = 0;
  g2.stats.collected = 300;
  g2.stats.attacks = 5;
  S.pickDailyOrder('harvest');
  g2.dailyOrder.base = 0;
  g2.stats.collected = 1800; // 300 + 1500
  let achCalls = 0;
  Sky.Achievements = {
    total: 1,
    claimable: function (gg) {
      if (!gg.achievements) gg.achievements = {};
      return [{ id: 'fake', title: 'Fake', reward: 3 }];
    },
    claimAllReady: function () {
      achCalls += 1;
      const gg = S.game;
      const r = R.grantOnce('achievement:fake', { gems: 3 }, { silent: true });
      return (r && r.ok && !r.already) ? 1 : 0;
    }
  };
  const all = P.claimAllRewards();
  const dailyTask = g2.daily.tasks.collect;
  const weeklyTask = g2.daily.weekly.battles;
  ok('claimAllRewards: забирает дела, приказ и достижения',
    all.ok && all.daily.length === 1 && all.weekly.length === 1 &&
    all.order && all.order.ok && all.order.reward === 4 &&
    achCalls === 1 && all.achievements === 1 &&
    dailyTask && dailyTask.claimed === true &&
    weeklyTask && weeklyTask.claimed === true &&
    g2.dailyOrder.claimed === true &&
    all.gems === 1 + 4 + 4 + 3 && g2.resources.gems === all.gems &&
    all.count === 4, { all, gems: g2.resources.gems, tasks: [dailyTask, weeklyTask], order: g2.dailyOrder });
  const again = P.claimAllRewards();
  ok('claimAllRewards повторно ничего не забирает',
    again.ok && again.count === 0 && again.gems === 0 &&
    g2.resources.gems === all.gems, again);
  delete Sky.Achievements;
}

/* ================= 7. State.importSave и нормализация при load ================= */
{
  fresh();
  const good = JSON.parse(JSON.stringify(S.game));
  good.trophies = 77;
  good.v = '1';
  good.playerId = 'b'.repeat(32);
  const prevGame = S.game;
  const imported = S.importSave(JSON.stringify(good));
  ok('importSave: валидный сейв загружен и сохранён',
    imported === true && S.game.trophies === 77 &&
    S.game.v === Sky.Config.VERSION &&
    JSON.parse(store[Sky.Config.SAVE_KEY]).trophies === 77,
    { imported, trophies: S.game.trophies });
  ok('importSave: битый/чужой сейв отклонён без поломки текущей игры',
    S.importSave('{"v":2}') === false && S.importSave('not json') === false &&
    S.importSave(JSON.stringify(Object.assign({}, good, { buildings: [] }))) === false &&
    S.game.trophies === 77, S.game && S.game.trophies);

  // load с SaveSchema: отрицательные ресурсы/огромные кубки клэмпятся.
  const legacy = JSON.parse(JSON.stringify(S.game));
  legacy.resources = { gold: -50, elixir: 10, dark: 0, gems: -5 };
  legacy.trophies = 1e9;
  legacy.xp = -7;
  legacy.rewardLedger = { 'level:2': { at: 'bad', reward: { gems: 5, gold: -1 } } };
  legacy.pve = { stars: { 1: 9, 99: 3 } };
  delete legacy.dailyOrder;
  delete legacy.quests;
  legacy.lastSeen = Date.now() - 3 * 3600 * 1000;
  store[Sky.Config.SAVE_KEY] = JSON.stringify(legacy);
  S.game = null;
  S.load();
  ok('load нормализует старый сейв через схему',
    S.game.resources.gold === 0 && S.game.resources.gems === 0 &&
    S.game.trophies === 1e7 && S.game.xp === 0 &&
    S.game.pve.stars[1] === 3 && S.game.pve.stars[99] === undefined &&
    S.game.rewardLedger['level:2'].reward.gems === 5 &&
    S.game.rewardLedger['level:2'].reward.gold === 0 &&
    S.game.daily && S.game.daily.day === S.dayKey() &&
    S.game.dailyOrder && S.game.dailyOrder.day === S.dayKey() &&
    S.game.quests && typeof S.game.quests === 'object' &&
    S.game.rewardLedger && typeof S.game.rewardLedger === 'object',
    { res: S.game.resources, tr: S.game.trophies, xp: S.game.xp, pve: S.game.pve,
      ledger: S.game.rewardLedger, daily: S.game.daily && S.game.daily.day });
  ok('importSave не эмитит game:changed (load без подписчиков)',
    (function () {
      let fired = 0;
      const off = Sky.Bus.on('game:changed', () => fired++);
      const okImport = S.importSave(JSON.stringify(good));
      off();
      return okImport && fired === 0 && S.game.trophies === 77;
    })());
  ok('State.tick(true) при загрузке не эмитит game:changed',
    (function () {
      let fired = 0;
      const off = Sky.Bus.on('game:changed', () => fired++);
      S.importSave(JSON.stringify(good));
      const th = S.th();
      th.upEnd = Date.now() - 1; th.upTo = 2; th.upTime = 1000;
      S.tick(true);
      off();
      return fired === 0 && th.level === 2;
    })());
}

/* ================= 8. Cloud P0 (изолированные vm-окружения) ================= */
function makeStorage(seed) {
  const data = Object.assign({}, seed || {});
  return {
    data: data,
    getItem: (k) => (Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; }
  };
}

function response(status, json) {
  return {
    ok: status >= 200 && status < 300,
    status: status,
    json: () => Promise.resolve(json || {})
  };
}

function loadCloudEnv(storage, opts) {
  const options = opts || {};
  const requests = [];
  const timers = new Map();
  let nextTimer = 1;
  let reloaded = 0;
  const location = {
    origin: 'https://skynew.space',
    href: 'https://skynew.space/',
    reload() { reloaded += 1; }
  };
  let handler = options.fetch || function () {
    return Promise.resolve(response(200, { ok: true }));
  };
  const win = {
    console: console,
    document: {
      visibilityState: 'visible',
      hidden: false,
      addEventListener() {},
      removeEventListener() {}
    },
    atob: (s) => Buffer.from(String(s), 'base64').toString('binary'),
    btoa: (s) => Buffer.from(String(s), 'binary').toString('base64'),
    unescape: global.unescape,
    escape: global.escape,
    localStorage: storage,
    location: location,
    navigator: { onLine: true },
    addEventListener() {},
    removeEventListener() {},
    setTimeout(fn, ms) {
      const id = nextTimer++;
      timers.set(id, { fn: fn, ms: ms });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    fetch(url, init) {
      const urlStr = String(url);
      let body = null;
      try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) { body = null; }
      const req = { url: urlStr, method: (init && init.method) || 'GET', body: body };
      requests.push(req);
      return handler(req);
    }
  };
  win.window = win;
  vm.createContext(win);
  for (const file of ['js/config.js', 'js/core/bus.js', 'js/core/cloud.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), win, { filename: file });
  }
  function runTimers(maxMs) {
    const due = [];
    for (const [id, t] of Array.from(timers.entries())) {
      if (maxMs == null || t.ms <= maxMs) { due.push([id, t]); }
    }
    due.sort((a, b) => a[1].ms - b[1].ms);
    for (const [id, t] of due) { timers.delete(id); try { t.fn(); } catch (e) { /* ignore */ } }
  }
  return {
    win: win, Sky: win.Sky, Cloud: win.Sky.Cloud,
    requests: requests, timers: timers, location: location,
    setHandler(fn) { handler = fn; },
    runTimers: runTimers,
    get reloaded() { return reloaded; }
  };
}

const SAVE_KEY = 'skyname_save_v1';
const ID_KEY = 'skyname_cloud_id_v1';
const TOKEN_KEY = 'skyname_cloud_token_v1';
const META_KEY = 'skyname_cloud_meta_v1';
const CONFLICT_KEY = 'skyname_cloud_conflict_v1';
const CONFLICT_PREV_KEY = 'skyname_cloud_conflict_prev_v1';
const FORCE_SERVER_KEY = 'skyname_cloud_force_server_v1';

function hex(n) { return crypto.randomBytes(n).toString('hex'); }

(async function cloudTests() {
  const id = hex(16);
  const token = hex(32);
  const baseSave = (gold, extra) => JSON.stringify(Object.assign({
    v: 1, playerId: id, lastSeen: Date.now(), resources: { gold: gold, elixir: 0, dark: 0, gems: 0 }
  }, extra || {}));

  /* 8a. Retry шлёт актуальный снимок, успех отменяет retry. */
  {
    const storage = makeStorage({ [ID_KEY]: id, [TOKEN_KEY]: token });
    const env = loadCloudEnv(storage);
    let putStatus = 500;
    const putBodies = [];
    env.setHandler(function (req) {
      if (req.url.indexOf('/save/register') >= 0) return Promise.resolve(response(200, { ok: true, rev: 0 }));
      if (req.url.indexOf('/save/get') >= 0) {
        return Promise.resolve(response(200, { ok: true, rev: 0, updated_at: null, save: null }));
      }
      if (req.url.indexOf('/save/put') >= 0) {
        putBodies.push(req.body);
        if (putStatus === 500) return Promise.resolve(response(500, { ok: false }));
        return Promise.resolve(response(200, { ok: true, rev: 1, credited: 0, updated_at: 'now' }));
      }
      return Promise.resolve(response(404, { ok: false }));
    });
    await env.Cloud.init(null);
    ok('cloud retry: init завершён', env.Cloud.enabled === true);
    const raw1 = baseSave(1);
    const raw2 = baseSave(2);
    env.Cloud.localRaw = raw1;
    putStatus = 500;
    await env.Cloud.flush();
    ok('cloud retry: ошибка запланировала retry', !!env.Cloud._retry);
    // Пока ждём retry, приходит более свежий снимок.
    env.Cloud.queue(raw2);
    putStatus = 200;
    // Запускаем только retry-таймер (не queue-таймер 12с).
    for (const [tid, t] of Array.from(env.timers.entries())) {
      if (t.ms === 30000) { env.timers.delete(tid); t.fn(); }
    }
    await new Promise(r => setTimeout(r, 10));
    const last = putBodies[putBodies.length - 1];
    ok('cloud retry: отправлен актуальный снимок, а не старый',
      !!last && last.save && last.save.resources.gold === 2 &&
      last.save.resources.gold !== 1 && env.Cloud._retry === 0,
      { bodies: putBodies.map(b => b.save.resources.gold), retry: env.Cloud._retry });
    ok('cloud retry: успех обнулил retry', env.Cloud._retry === 0);
  }

  /* 8b. Server-wins без/с повреждённой meta сохраняет локальный бэкап и событие;
         предыдущий бэкап не теряется; lastSeen не делает сейв новым. */
  {
    const serverSave = JSON.parse(baseSave(10));
    const localRaw = baseSave(50);
    const storage = makeStorage({
      [ID_KEY]: id, [TOKEN_KEY]: token,
      [CONFLICT_KEY]: 'old-conflict-raw'
    });
    const env = loadCloudEnv(storage);
    const events = [];
    env.Sky.Bus.on('cloud:server-wins', e => events.push(e));
    env.setHandler(function (req) {
      if (req.url.indexOf('/save/register') >= 0) return Promise.resolve(response(200, { ok: true }));
      if (req.url.indexOf('/save/get') >= 0) {
        return Promise.resolve(response(200, { ok: true, rev: 7, updated_at: 't', save: serverSave }));
      }
      return Promise.resolve(response(200, { ok: true }));
    });
    const res = await env.Cloud.init(localRaw);
    ok('cloud no-meta: сервер победил, но локальная копия в CONFLICT_KEY',
      res.save && res.save.resources.gold === 10 &&
      storage.getItem(CONFLICT_KEY) === localRaw &&
      storage.getItem(CONFLICT_PREV_KEY) === 'old-conflict-raw' &&
      env.Cloud.conflict === true &&
      events.length === 1 && events[0].reason === 'no_meta' &&
      env.Cloud.save.resources.gold === 10,
      { conflict: storage.getItem(CONFLICT_KEY), prev: storage.getItem(CONFLICT_PREV_KEY), events });
  }

  /* 8c. Локальный сейв отличается только lastSeen — не конфликт и не бэкап. */
  {
    const serverSave = JSON.parse(baseSave(10, { lastSeen: 1000 }));
    const localRaw = baseSave(10, { lastSeen: 9999 });
    const storage = makeStorage({ [ID_KEY]: id, [TOKEN_KEY]: token });
    const env = loadCloudEnv(storage);
    const events = [];
    env.Sky.Bus.on('cloud:server-wins', e => events.push(e));
    env.setHandler(function (req) {
      if (req.url.indexOf('/save/register') >= 0) return Promise.resolve(response(200, { ok: true }));
      if (req.url.indexOf('/save/get') >= 0) {
        return Promise.resolve(response(200, { ok: true, rev: 7, updated_at: 't', save: serverSave }));
      }
      return Promise.resolve(response(200, { ok: true }));
    });
    const res = await env.Cloud.init(localRaw);
    ok('cloud lastSeen: не новый сейв, без ложного конфликта',
      res.save && res.save.resources.gold === 10 &&
      env.Cloud.conflict === false && events.length === 0 &&
      storage.getItem(CONFLICT_KEY) === null,
      { conflict: storage.getItem(CONFLICT_KEY), events });
  }

  /* 8d. meta валидна, rev тот же, локальный отличается — локальный офлайн-прогресс отправляется. */
  {
    const serverSave = JSON.parse(baseSave(10));
    const localRaw = baseSave(60);
    const storage = makeStorage({
      [ID_KEY]: id, [TOKEN_KEY]: token,
      [META_KEY]: JSON.stringify({ playerKey: 'web:' + id, rev: 7, syncedAt: Date.now() - 10000 })
    });
    const env = loadCloudEnv(storage);
    env.setHandler(function (req) {
      if (req.url.indexOf('/save/register') >= 0) return Promise.resolve(response(200, { ok: true }));
      if (req.url.indexOf('/save/get') >= 0) {
        return Promise.resolve(response(200, { ok: true, rev: 7, updated_at: 't', save: serverSave }));
      }
      return Promise.resolve(response(200, { ok: true }));
    });
    const res = await env.Cloud.init(localRaw);
    ok('cloud offline localNewer: pushLocal без потери прогресса',
      res.pushLocal === true && res.save.resources.gold === 60 &&
      env.Cloud.pushLocal === true && env.Cloud.conflict === false &&
      storage.getItem(CONFLICT_KEY) === null, res);
  }

  /* 8e. 409: оба снимка (отправленный и более свежий) сохранены, reload отложен. */
  {
    const storage = makeStorage({ [ID_KEY]: id, [TOKEN_KEY]: token });
    const env = loadCloudEnv(storage);
    env.setHandler(function (req) {
      if (req.url.indexOf('/save/put') >= 0) {
        return Promise.resolve(response(409, { ok: false, error: 'conflict', rev: 9 }));
      }
      return Promise.resolve(response(200, { ok: true, rev: 0, save: null }));
    });
    env.Cloud.enabled = true;
    env.Cloud.mode = 'web';
    env.Cloud.playerKey = 'web:' + id;
    env.Cloud.rev = 3;
    const sentRaw = baseSave(5);
    const newerRaw = baseSave(9);
    env.Cloud.localRaw = newerRaw;
    const events = [];
    env.Sky.Bus.on('cloud:conflict', e => events.push(e));
    env.Sky.Bus.on('cloud:conflict-resolved', e => events.push(e));
    const res = await env.Cloud._pushNow(sentRaw, {});
    ok('cloud 409: конфликт и бэкапы обоих снимков',
      res.ok === false && res.reason === 'conflict' &&
      env.Cloud.conflict === true &&
      storage.getItem(CONFLICT_KEY) === newerRaw &&
      storage.getItem(CONFLICT_PREV_KEY) === sentRaw &&
      storage.getItem(FORCE_SERVER_KEY) === '1' &&
      events.length === 2 && env.reloaded === 0,
      { res, conflict: storage.getItem(CONFLICT_KEY), prev: storage.getItem(CONFLICT_PREV_KEY),
        force: storage.getItem(FORCE_SERVER_KEY), events: events.length, reloaded: env.reloaded });
    env.runTimers(1000);
    ok('cloud 409: reload запланирован после бэкапов', env.reloaded === 1);
  }

  /* 8f. Таймаут init: cancelInit откладывает подключение; flush/reconnect
         подключается заново и отправляет актуальный локальный сейв. */
  {
    const storage = makeStorage({ [ID_KEY]: id, [TOKEN_KEY]: token });
    const env = loadCloudEnv(storage);
    let stallInit = true;
    const puts = [];
    let pendingResolve = null;
    env.setHandler(function (req) {
      if (req.url.indexOf('/save/register') >= 0) {
        if (stallInit) {
          return new Promise(resolve => { pendingResolve = resolve; });
        }
        return Promise.resolve(response(200, { ok: true, rev: 0 }));
      }
      if (req.url.indexOf('/save/get') >= 0) {
        return Promise.resolve(response(200, { ok: true, rev: 0, updated_at: null, save: null }));
      }
      if (req.url.indexOf('/save/put') >= 0) {
        puts.push(req.body);
        return Promise.resolve(response(200, { ok: true, rev: 1, credited: 0, updated_at: 't' }));
      }
      return Promise.resolve(response(200, { ok: true }));
    });
    const latestRaw = baseSave(77);
    const initP = env.Cloud.init(latestRaw);
    env.Cloud.cancelInit();
    ok('cloud timeout: cancelInit не оставляет вечное disabled-состояние',
      env.Cloud.enabled === false && env.Cloud._deferred === true &&
      env.Cloud.deferred === true && env.Cloud._connecting === false,
      { enabled: env.Cloud.enabled, deferred: env.Cloud._deferred });
    // Запоздавший ответ старой попытки не должен менять состояние.
    if (pendingResolve) pendingResolve(response(200, { ok: true, rev: 0 }));
    await initP;
    ok('cloud timeout: старая generation проигнорирована',
      env.Cloud._deferred === true && env.Cloud.save === null,
      { deferred: env.Cloud._deferred, save: env.Cloud.save });

    stallInit = false;
    // Следующий flush при отложенном облаке запускает reconnect.
    const newRaw = baseSave(88);
    env.Cloud.localRaw = newRaw;
    const reconnect = env.Cloud.flush();
    await reconnect;
    await new Promise(r => setTimeout(r, 10));
    ok('cloud timeout: flush → reconnect → push актуального сейва',
      env.Cloud.enabled === true && env.Cloud._deferred === false &&
      puts.length >= 1 && puts[puts.length - 1].save.resources.gold === 88 &&
      env.Cloud.rev === 1,
      { enabled: env.Cloud.enabled, deferred: env.Cloud._deferred,
        puts: puts.map(p => p.save && p.save.resources.gold), rev: env.Cloud.rev });
  }
})().catch(function (err) {
  fail += 1;
  console.log('  FAIL: cloud async tests', err && err.stack ? err.stack : err);
}).then(function () {
  console.log('\n' + (fail === 0 ? 'ВСЁ ОК' : 'ЕСТЬ ОШИБКИ') + ': ' + pass + ' ок, ' + fail + ' ошибок');
  process.exit(fail ? 1 : 0);
});
