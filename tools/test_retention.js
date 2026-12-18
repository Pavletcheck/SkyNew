#!/usr/bin/env node
/* SkyNew — тесты удержания: 7-дневная серия подарка дня, «Подарок возвращения»
 * (3+ дня по серверному времени, 30-дневный кулдаун, щит 4ч, 3 дела),
 * «Первая неделя» после обучения, аналитика/когорты, схема/облако.
 *
 * Запуск: node tools/test_retention.js
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const retention = require('../server/retention.js');
const economics = require('../server/economy.js');
const serverCosmetics = require('../server/cosmetics.js');
const analyticsServer = require('../server/analytics.js');
const eventsModule = require('../server/events.js');
const plausibility = require('../server/plausibility.js');
const metrics = require('../tools/metrics.js');
const { CloudStore } = require('../server/cloud.js');
const { createPaymentsServer } = require('../server/payments.js');

let pass = 0;
let fail = 0;
function ok(name, cond, info) {
  if (cond) { pass += 1; return true; }
  fail += 1;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
  return false;
}

const DAY_MS = 24 * 3600 * 1000;
const HOUR_MS = 3600 * 1000;

function makeSave(overrides) {
  const now = Date.now();
  const base = {
    v: 1,
    name: 'Игрок' + (1000000000 + Math.floor(Math.random() * 9000000000)),
    nameSet: true,
    playerId: crypto.randomBytes(16).toString('hex'),
    createdAt: now - 10 * DAY_MS,
    lastSeen: now,
    resources: { gold: 1000, elixir: 1000, dark: 0, gems: 0 },
    xp: 0,
    buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 1 }],
    nextUid: 2,
    obstacles: [],
    tutorial: 6,
    stats: {
      attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0,
      collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0,
      defenses: 0, buildersBought: 0
    },
    rewardLedger: {},
    xpAwards: {},
    pve: { stars: {}, best: {}, gemStars: {}, rewarded: {}, firstGems: {} }
  };
  return Object.assign(base, overrides || {});
}

/* ================================================================== */
/* 1. Каталог и чистые функции                                         */
/* ================================================================== */
function catalogTests() {
  const days = retention.DAILY_PRIZE_DAYS;
  const expected = [
    { day: 1, gems: 1, goldPct: 5, elixirPct: 5 },
    { day: 2, gems: 1, goldPct: 6, elixirPct: 6 },
    { day: 3, gems: 2, goldPct: 8, elixirPct: 8 },
    { day: 4, gems: 3, goldPct: 10, elixirPct: 10 },
    { day: 5, gems: 4, goldPct: 11, elixirPct: 11 },
    { day: 6, gems: 7, goldPct: 13, elixirPct: 13 },
    { day: 7, gems: 10, goldPct: 15, elixirPct: 15 }
  ];
  ok('каталог подарка дня: 7 дней, финальная таблица владельца',
    JSON.stringify(days) === JSON.stringify(expected), days);
  ok('в наградах подарка дня нет опыта, мрака и косметики',
    days.every((d) => d.cosmetic == null && d.xp == null && d.dark == null));
  ok('косметика удержания: badge_returner в allowlist, title_streak_keeper удалён',
    !serverCosmetics.isAllowed('title_streak_keeper') &&
    serverCosmetics.isAllowed('badge_returner', 'badge') &&
    serverCosmetics.ITEMS.filter((it) => it.source === 'retention')
      .every((it) => it.kind !== 'title'),
    serverCosmetics.ALLOWLIST);

  const onboardGems = retention.ONBOARD_STEPS.reduce((s, x) => s + x.reward.gems, 0);
  const onboardXp = retention.ONBOARD_STEPS.reduce((s, x) => s + x.reward.xp, 0);
  ok('первая неделя: 7 шагов и бюджет ≤40 алмазов',
    retention.ONBOARD_STEPS.length === 7 && onboardGems <= 40 && onboardGems >= 30 &&
    onboardXp > 0, { onboardGems, onboardXp });
  ok('первая неделя: шаги используют существующие счётчики',
    retention.ONBOARD_STEPS.every((s) =>
      ['collected', 'troopsTrained', 'attacks', 'wins', 'buildLevels', 'tasks'].includes(s.stat)));
  ok('возврат: 3 дела и награда 2–3 алмаза',
    retention.RETURN_QUESTS.length === 3 &&
    retention.RETURN_GIFT_REWARD.gems >= 2 && retention.RETURN_GIFT_REWARD.gems <= 3 &&
    retention.RETURN_SHIELD_HOURS === 4, retention.RETURN_GIFT_REWARD);

  ok('валидация additive-полей: мусор отклоняется',
    retention.validateSaveFields({ dailyPrize: { day: 99 } }) === 'save_bad_daily_prize' &&
    retention.validateSaveFields({ dailyPrize: { v: 1, lastDay: '2026-02-31', day: 1 } }) === 'save_bad_daily_prize' &&
    retention.validateSaveFields({ dailyPrize: { v: 1, lastDay: '2026-12-18', day: -1 } }) === 'save_bad_daily_prize' &&
    retention.validateSaveFields({ giftStreak: { day: 99 } }) === 'save_bad_gift_streak' &&
    retention.validateSaveFields({ returnGift: { active: 'yes' } }) === 'save_bad_return_gift' &&
    retention.validateSaveFields({ onboard: { step: 8 } }) === 'save_bad_onboard' &&
    retention.validateSaveFields({ onboard: { step: 7, base: { tasks: -1 } } }) === 'save_bad_onboard' &&
    retention.validateSaveFields({ dailyPrize: { v: 1, lastDay: '2026-12-18', day: 3 } }) === '' &&
    retention.validateSaveFields({ giftStreak: { v: 1, lastDay: '2026-12-18', day: 3, freezeAvailable: true } }) === '');

  const tNow = Date.parse('2026-12-18T10:00:00+03:00');
  const loginSpec = economics.resolveKey('login:2026-12-18:1', tNow);
  ok('resolveKey: login:<date>:<day> и канонические ключи',
    loginSpec.ok && loginSpec.kind === 'daily_prize' && loginSpec.key === 'login:2026-12-18:1' &&
    loginSpec.reward.gems === 1 && loginSpec.goldPct === 5 &&
    economics.resolveKey('login:2026-12-18:7', tNow).goldPct === 15 &&
    economics.resolveKey('login:2026-02-31:1', tNow).ok === false &&
    economics.resolveKey('login:2026-12-18:8', tNow).ok === false &&
    economics.resolveKey('onboard:7', tNow).reward.gems === 5 &&
    economics.resolveKey('return:gift:2026-12-18', tNow).shieldHours === 4 &&
    economics.resolveKey('return:quest:2026-12-18:collect', tNow).reward.gems === 1 &&
    economics.resolveKey('onboard:8', Date.now()).ok === false &&
    economics.resolveKey('streak:2026-12-18:3:f', tNow).ok === false);

  const plan0 = retention.deriveDailyPrizePlan(makeSave(), null, tNow);
  ok('план подарка дня на пустом сейве: день 1, без заморозки',
    plan0.nextDay === 1 && plan0.reset === false &&
    plan0.key === 'login:2026-12-18:1' && plan0.reward.gems === 1 &&
    plan0.reward.gold === 0 && plan0.reward.elixir === 0, plan0);
  ok('ключи login:* не считаются делами Совета/Приказа (снежинка council)',
    eventsModule.activitySnapshot({
      rewardLedger: {
        'login:2026-12-18:1': { at: 1, reward: { gems: 1, gold: 100, elixir: 100 } },
        'login:2026-12-17:1': { at: 1, reward: { gems: 1, gold: 100, elixir: 100 } }
      }
    }).tasks === 0 &&
    eventsModule.activitySnapshot({
      rewardLedger: { 'daily:2026-12-18:collect': { at: 1, reward: { gems: 2 } } }
    }).tasks === 1);

  const rec = { updated_at: new Date(Date.parse('2026-12-10T10:00:00Z')).toISOString() };
  const noted = retention.noteActivity(rec, Date.parse('2026-12-14T10:00:00Z'));
  ok('noteActivity: 4 дня отсутствия → окно возврата в записи',
    noted && rec.returnMeta && rec.returnMeta.absentMs >= 3 * DAY_MS && rec.returnMeta.claimedAt === 0, rec.returnMeta);
  const rec2 = { updated_at: new Date(Date.parse('2026-12-13T10:00:00Z')).toISOString() };
  ok('noteActivity: <3 дней — окна нет', !retention.noteActivity(rec2, Date.parse('2026-12-14T10:00:00Z')) && !rec2.returnMeta);

  /* Plausibility: честный офлайн-сейв не флагуется, прыжки/будущее/минус — да. */
  const goodSave = makeSave({
    buildings: [
      { uid: 1, type: 'citadel', x: 20, y: 20, level: 1 },
      { uid: 2, type: 'gold_barn', x: 17, y: 27, level: 1 },
      { uid: 3, type: 'ether_storage', x: 24, y: 27, level: 1 }
    ],
    nextUid: 4,
    rewardLedger: {
      'login:2026-12-17:1': { at: Date.parse('2026-12-17T10:00:00+03:00'), reward: { gems: 1, gold: 125, elixir: 125 } }
    },
    dailyPrize: { v: 1, lastDay: '2026-12-17', day: 1 }
  });
  const goodEval = plausibility.evaluateSave(goodSave, { nowMs: tNow });
  ok('plausibility: честный dailyPrize день 1 не помечен',
    goodEval.suspicious === false, goodEval);

  const jump = makeSave({
    rewardLedger: {},
    dailyPrize: { v: 1, lastDay: '2026-12-17', day: 7 }
  });
  const jumpEval = plausibility.evaluateSave(jump, { nowMs: tNow });
  ok('plausibility: day=7 без истории предыдущих дней помечен',
    jumpEval.suspicious === true && jumpEval.flags.includes('daily_prize_history'), jumpEval);

  const future = makeSave({
    rewardLedger: {},
    dailyPrize: { v: 1, lastDay: '2026-12-25', day: 1 }
  });
  const futureEval = plausibility.evaluateSave(future, { nowMs: tNow });
  ok('plausibility: будущая дата dailyPrize помечена',
    futureEval.suspicious === true && futureEval.flags.includes('daily_prize_future'), futureEval);

  const oldGood = makeSave({
    rewardLedger: {
      'streak:2026-12-17:1': { at: 1, reward: { gems: 2 } },
      'streak:2026-12-18:2:f': { at: 1, reward: { gems: 3 } }
    },
    giftStreak: { v: 1, lastDay: '2026-12-18', day: 2, freezeAvailable: false }
  });
  const oldGoodEval = plausibility.evaluateSave(oldGood, { nowMs: tNow });
  ok('plausibility: старый честный giftStreak v1 и streak:*:f не помечены',
    oldGoodEval.suspicious === false, oldGoodEval);
  const oldJump = makeSave({
    rewardLedger: {},
    giftStreak: { v: 1, lastDay: '2026-12-18', day: 7, freezeAvailable: true }
  });
  const oldJumpEval = plausibility.evaluateSave(oldJump, { nowMs: tNow });
  ok('plausibility: старый giftStreak day=7 без истории помечен',
    oldJumpEval.suspicious === true && oldJumpEval.flags.includes('gift_streak_history'), oldJumpEval);
}

/* ================================================================== */
/* 2. Серверные сценарии через HTTP + fake clock                       */
/* ================================================================== */
async function serverTests() {
  const realNow = Date.now;
  let fakeNow = Date.parse('2026-12-18T10:00:00+03:00');
  Date.now = () => fakeNow;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-retention-'));
  const config = {
    VK_APP_ID: '51234567', VK_APP_SECRET: 'test-secret-retention-0123456789',
    PUBLIC_URL: 'https://pay.example.test', PORT: '0', DATA_DIR: dataDir,
    ALLOWED_ORIGINS: '*'
  };
  let server = null;
  let baseUrl = '';
  await new Promise((resolve, reject) => {
    server = createPaymentsServer(config);
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      baseUrl = 'http://127.0.0.1:' + server.address().port;
      resolve();
    });
  });

  async function req(urlPath, options) {
    const res = await fetch(baseUrl + urlPath, options);
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* ignore */ }
    return { status: res.status, json, text };
  }
  function postJson(urlPath, body) {
    return req(urlPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  }

  async function newPlayer(saveOverrides) {
    const player = 'web:' + crypto.randomBytes(16).toString('hex');
    const token = crypto.randomBytes(32).toString('hex');
    const auth = { player, token };
    const reg = await postJson('/save/register', auth);
    if (!reg.json || !reg.json.ok) throw new Error('register failed');
    const put = await postJson('/save/put', Object.assign({ rev: 0, save: makeSave(saveOverrides) }, auth));
    if (!put.json || !put.json.ok) throw new Error('initial put failed: ' + JSON.stringify(put.json));
    const api = {
      player, token, auth,
      async get() { return (await postJson('/save/get', auth)).json; },
      async putSave(mutator) {
        const g = await api.get();
        const save = g.save;
        mutator(save);
        const p = await postJson('/save/put', Object.assign({ rev: g.rev, save }, auth));
        if (!p.json || !p.json.ok) throw new Error('putSave failed: ' + JSON.stringify(p.json));
        return p.json;
      },
      async claim(key) {
        return postJson('/economy/claim', Object.assign({ key }, auth));
      }
    };
    return api;
  }

  try {
    /* ---------------- ежедневный приз входа: 7 дней подряд ---------------- */
    {
      const storageSave = {
        buildings: [
          { uid: 1, type: 'citadel', x: 20, y: 20, level: 1 },
          { uid: 2, type: 'gold_barn', x: 17, y: 27, level: 1 },
          { uid: 3, type: 'ether_storage', x: 24, y: 27, level: 1 }
        ],
        nextUid: 4
      };
      const p = await newPlayer(storageSave);
      let save = (await p.get()).save;
      const capGold = retention.dailyPrizeCapacity(save, 'gold');
      const capElixir = retention.dailyPrizeCapacity(save, 'elixir');
      ok('сервер: вместимость складов TH1 (склад 1 ур.) = 2500',
        capGold === 2500 && capElixir === 2500, { capGold, capElixir });

      const pcts = [5, 6, 8, 10, 11, 13, 15];
      const gemsByDay = [1, 1, 2, 3, 4, 7, 10];
      let plan = retention.deriveDailyPrizePlan(save, null, fakeNow);
      let r = await p.claim(plan.key);
      const day1Gold = Math.floor(2500 * 5 / 100);
      ok('день 1: 1 алмаз + 5% золота/эфира от склада, ключ login:D:1',
        r.status === 200 && r.json.ok === true && r.json.already === false &&
        r.json.reward.gems === 1 && r.json.reward.gold === day1Gold &&
        r.json.reward.elixir === day1Gold && r.json.reward.xp === 0 && r.json.reward.dark === 0 &&
        r.json.save.rewardLedger['login:2026-12-18:1'] &&
        r.json.save.dailyPrize.day === 1 && r.json.save.dailyPrize.lastDay === '2026-12-18' &&
        r.json.save.resources.gold === 1000 + day1Gold &&
        r.json.save.resources.elixir === 1000 + day1Gold,
        r.json && { reward: r.json.reward, dp: r.json.save && r.json.save.dailyPrize });

      const rec1 = server.cloud._read(p.player);
      ok('сервер: точная награда и запись в record.economy.ledger',
        rec1.economy && rec1.economy.ledger['login:2026-12-18:1'] &&
        rec1.economy.ledger['login:2026-12-18:1'].reward.gold === day1Gold,
        rec1.economy && rec1.economy.ledger);

      r = await p.claim(plan.key);
      ok('повторный claim в те же сутки → already с сохранённым reward и save',
        r.status === 200 && r.json.ok === true && r.json.already === true &&
        r.json.reward.gems === 1 && r.json.reward.gold === day1Gold &&
        r.json.reward.elixir === day1Gold && !!r.json.save, r.json);
      save = (await p.get()).save;
      ok('повторный claim: ресурсы не удвоились',
        save.resources.gems === 1 && save.resources.gold === 1000 + day1Gold &&
        save.resources.elixir === 1000 + day1Gold, save.resources);

      r = await p.claim('login:2026-12-18:2');
      ok('неверный день той же даты → 403 not_eligible',
        r.status === 403 && r.json.error === 'not_eligible', r.json);
      r = await p.claim('login:2026-12-17:2');
      ok('прошедшая дата → 403 not_eligible day',
        r.status === 403 && r.json.error === 'not_eligible' && r.json.reason === 'day', r.json);
      r = await p.claim('login:2026-12-19:1');
      ok('будущая дата → 403 not_eligible day',
        r.status === 403 && r.json.error === 'not_eligible' && r.json.reason === 'day', r.json);

      let gemsTotal = 1;
      let goldTotal = 1000 + day1Gold;
      let elixirTotal = 1000 + day1Gold;
      for (let day = 2; day <= 7; day++) {
        fakeNow += DAY_MS;
        save = (await p.get()).save;
        plan = retention.deriveDailyPrizePlan(save, server.cloud._read(p.player), fakeNow);
        if (plan.nextDay !== day || plan.reset) {
          ok('день ' + day + ': план совпадает', false, plan);
          break;
        }
        r = await p.claim(plan.key);
        const pct = pcts[day - 1];
        const addGold = Math.floor(2500 * pct / 100);
        const addGems = gemsByDay[day - 1];
        gemsTotal += addGems;
        goldTotal += addGold;
        elixirTotal += addGold;
        ok('день ' + day + ': ' + addGems + ' алм. + ' + pct + '% золота/эфира (' + addGold + ')',
          r.status === 200 && r.json.ok === true && r.json.already === false &&
          r.json.reward.gems === addGems && r.json.reward.gold === addGold &&
          r.json.reward.elixir === addGold && r.json.reward.xp === 0 &&
          r.json.save.dailyPrize.day === day &&
          r.json.save.resources.gems === gemsTotal &&
          r.json.save.resources.gold === goldTotal &&
          r.json.save.resources.elixir === elixirTotal,
          { day, reward: r.json && r.json.reward, dp: r.json && r.json.save && r.json.save.dailyPrize,
            res: r.json && r.json.save && r.json.save.resources });
      }
      const dayKey7 = retention.dayKeyOf(fakeNow);
      save = (await p.get()).save;
      ok('за 7 дней: 28 алмазов, 1700 золота и 1700 эфира, без титула/косметики',
        gemsTotal === 28 && goldTotal === 2700 && elixirTotal === 2700 &&
        save.xp === 0 && save.dailyPrize.day === 7 &&
        !!save.rewardLedger['login:' + dayKey7 + ':7'] &&
        !save.rewardLedger['login:' + dayKey7 + ':7'].meta?.cosmetic &&
        !(save.cosmetics && save.cosmetics.title_streak_keeper),
        { gemsTotal, goldTotal, elixirTotal, ledger: Object.keys(save.rewardLedger) });
      const rec7 = server.cloud._read(p.player);
      ok('record.economy.ledger: 7 ключей login:* с точными суммами',
        Object.keys(rec7.economy.ledger).filter((k) => k.indexOf('login:') === 0).length === 7 &&
        rec7.economy.ledger['login:' + dayKey7 + ':7'].reward.gems === 10 &&
        rec7.economy.ledger['login:' + dayKey7 + ':7'].reward.gold === 375);

      // После 7-го дня следующий день — новый цикл с дня 1.
      fakeNow += DAY_MS;
      save = (await p.get()).save;
      plan = retention.deriveDailyPrizePlan(save, server.cloud._read(p.player), fakeNow);
      r = await p.claim(plan.key);
      ok('после дня 7 новый цикл начинается с дня 1',
        r.status === 200 && plan.nextDay === 1 && plan.reset === true &&
        r.json.reward.gems === 1 && r.json.reward.gold === 125, plan);

      // Пропуск дня: сброс на день 1, ключ со днём 2 отклоняется.
      fakeNow += 2 * DAY_MS;
      save = (await p.get()).save;
      plan = retention.deriveDailyPrizePlan(save, server.cloud._read(p.player), fakeNow);
      const wrongKey = 'login:' + plan.today + ':2';
      r = await p.claim(wrongKey);
      ok('пропуск дня: день 2 после пропуска → 403 not_eligible streak',
        plan.nextDay === 1 && plan.reset === true && r.status === 403 &&
        r.json.error === 'not_eligible' && r.json.reason === 'streak', { plan, r: r.json });
      r = await p.claim(plan.key);
      ok('пропуск дня: новый цикл начислен с дня 1',
        r.status === 200 && r.json.reward.gems === 1 && r.json.save.dailyPrize.day === 1,
        r.json && r.json.save && r.json.save.dailyPrize);
    }

    /* ---------------- МСК-полночь, пустые склады, офлайн-сверка, подделка ---------------- */
    {
      fakeNow = Date.parse('2026-12-19T23:59:30+03:00');
      const p = await newPlayer({ buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 1 }], nextUid: 2 });
      let r = await p.claim('login:2026-12-19:1');
      ok('МСК-полночь: клейм за 30 с до полуночи — день 1, складов нет → 0 ресурсов, алмаз есть',
        r.status === 200 && r.json.reward.gems === 1 &&
        r.json.reward.gold === 0 && r.json.reward.elixir === 0, r.json && r.json.reward);
      r = await p.claim('login:2026-12-19:1');
      ok('МСК-полночь: повтор в те же сутки → already', r.status === 200 && r.json.already === true);
      fakeNow += 60 * 1000; // 00:00:30 следующего московского дня
      r = await p.claim('login:2026-12-20:1');
      ok('МСК-полночь: после полуночи старый день отклонён',
        r.status === 403 && r.json.error === 'not_eligible', r.json);
      r = await p.claim('login:2026-12-20:2');
      ok('МСК-полночь: в новые сутки доступен день 2',
        r.status === 200 && r.json.reward.gems === 1, r.json && r.json.reward);
    }

    /* Офлайн-фолбэк → sync без дубля и продолжение серии */
    {
      fakeNow = Date.parse('2026-12-18T10:00:00+03:00');
      const p = await newPlayer({
        buildings: [
          { uid: 1, type: 'citadel', x: 20, y: 20, level: 1 },
          { uid: 2, type: 'gold_barn', x: 17, y: 27, level: 1 },
          { uid: 3, type: 'ether_storage', x: 24, y: 27, level: 1 }
        ],
        nextUid: 4
      });
      const todayKey = retention.dayKeyOf(fakeNow);
      let save = (await p.get()).save;
      const reward = retention.dailyPrizeReward(1, save);
      await p.putSave((s) => {
        s.resources.gems += reward.gems;
        s.resources.gold += reward.gold;
        s.resources.elixir += reward.elixir;
        s.rewardLedger['login:' + todayKey + ':1'] = { at: fakeNow, reward: reward };
        s.dailyPrize = { v: 1, lastDay: todayKey, day: 1 };
      });
      const rec = server.cloud._read(p.player);
      ok('офлайн→sync: честный локальный клейм импортирован в record.economy.ledger без флага',
        rec.economy && rec.economy.ledger['login:' + todayKey + ':1'] &&
        !(rec.trust && rec.trust.suspicious), { trust: rec.trust, eco: rec.economy });
      let r = await p.claim('login:' + todayKey + ':1');
      ok('офлайн→sync: повторный claim → already, точные суммы не удваиваются',
        r.status === 200 && r.json.already === true &&
        r.json.reward.gems === reward.gems && r.json.reward.gold === reward.gold &&
        r.json.save.resources.gems === reward.gems &&
        r.json.save.resources.gold === 1000 + reward.gold,
        r.json && { already: r.json.already, reward: r.json.reward, res: r.json.save && r.json.save.resources });
      fakeNow += DAY_MS;
      const nextKey = 'login:' + retention.dayKeyOf(fakeNow) + ':2';
      r = await p.claim(nextKey);
      ok('офлайн→sync: на следующий день серия продолжается (день 2)',
        r.status === 200 && r.json.already === false && r.json.reward.gems === 1 &&
        r.json.reward.gold === Math.floor(2500 * 6 / 100), r.json && { status: r.status, j: r.json && r.json.error, reward: r.json && r.json.reward });
    }

    /* Поддельный день 7 без серии */
    {
      fakeNow = Date.parse('2026-12-18T10:00:00+03:00');
      const p = await newPlayer({
        buildings: [
          { uid: 1, type: 'citadel', x: 20, y: 20, level: 1 },
          { uid: 2, type: 'gold_barn', x: 17, y: 27, level: 1 },
          { uid: 3, type: 'ether_storage', x: 24, y: 27, level: 1 }
        ],
        nextUid: 4
      });
      const today = retention.dayKeyOf(fakeNow);
      const prev = retention.dailyPrizeInternals.addDaysKey(today, -1);
      let save = (await p.get()).save;
      const fakeReward = retention.dailyPrizeReward(7, save);
      await p.putSave((s) => {
        s.resources.gems += fakeReward.gems;
        s.resources.gold += fakeReward.gold;
        s.resources.elixir += fakeReward.elixir;
        s.rewardLedger['login:' + prev + ':7'] = { at: fakeNow - DAY_MS, reward: fakeReward };
        s.dailyPrize = { v: 1, lastDay: prev, day: 7 };
      });
      const rec = server.cloud._read(p.player);
      ok('подделка: day=7 без предыдущих дней помечен plausibility (daily_prize_history)',
        rec.trust && rec.trust.suspicious === true &&
        rec.trust.flags.includes('daily_prize_history') &&
        !(rec.economy && rec.economy.ledger['login:' + prev + ':7']),
        rec.trust);
      const spec7 = economics.resolveKey('login:' + today + ':7', fakeNow);
      const elig7 = retention.eligibility(spec7, save, fakeNow, { economy: { ledger: {} } });
      ok('подделка: сервер не выдаёт день 7 без серии в ledger',
        elig7.ok === false && elig7.error === 'not_eligible' && elig7.reason === 'streak', elig7);
      const before = (await p.get()).save.resources;
      const r = await p.claim('login:' + today + ':7');
      ok('подделка: HTTP claim отклонён (flagged), начисления нет',
        r.status === 403 && r.json.ok === false &&
        (r.json.error === 'flagged' || r.json.error === 'not_eligible'),
        r.json);
      const after = (await p.get()).save.resources;
      ok('подделка: ресурсы не изменились', JSON.stringify(after) === JSON.stringify(before));
    }

    /* Старые сейвы giftStreak v1 / streak:*:f */
    {
      fakeNow = Date.parse('2026-12-18T10:00:00+03:00');
      const p = await newPlayer();
      const today = retention.dayKeyOf(fakeNow);
      const prev = retention.dailyPrizeInternals.addDaysKey(today, -1);
      await p.putSave((s) => {
        s.giftStreak = { v: 1, lastDay: today, day: 2, freezeAvailable: false };
        s.rewardLedger['streak:' + prev + ':1'] = { at: fakeNow - DAY_MS, reward: { gems: 2 } };
        s.rewardLedger['streak:' + today + ':2:f'] = { at: fakeNow - HOUR_MS, reward: { gems: 3 } };
        delete s.dailyPrize;
      });
      const g = await p.get();
      ok('старый сейв: giftStreak v1 и streak:*:f читаются без ошибок, награды не откатываются',
        g.save.giftStreak.day === 2 && g.save.giftStreak.freezeAvailable === false &&
        !!g.save.rewardLedger['streak:' + today + ':2:f'] &&
        !!g.save.rewardLedger['streak:' + prev + ':1']);
      let r = await p.claim('streak:' + today + ':2:f');
      ok('старый ключ streak:*:f больше не выдаётся', r.status === 400 && r.json.ok === false, r.json);
      r = await p.claim('login:' + today + ':1');
      ok('новый приз на старом сейве стартует с дня 1', r.status === 200 && r.json.reward.gems === 1,
        r.json && { status: r.status, err: r.json && r.json.error, reward: r.json && r.json.reward });
    }

    /* ---------------- возврат ---------------- */
    fakeNow = Date.parse('2026-12-18T10:00:00+03:00');
    {
      const p = await newPlayer();
      const todayKey = retention.dayKeyOf(fakeNow);
      let g = await p.get();

      // Нет 3+ дней отсутствия: record.updated_at свежий, lastSeen старый не помогает.
      let rec = server.cloud._read(p.player);
      rec.updated_at = new Date(fakeNow - 1 * HOUR_MS).toISOString();
      server.cloud._write(p.player, rec);
      await p.putSave((s) => { s.lastSeen = fakeNow - 10 * DAY_MS; });
      let r = await p.claim('return:gift:' + todayKey);
      ok('возврат: без 3+ дней серверной тишины → 403 (lastSeen не учитывается)',
        r.status === 403 && r.json.error === 'not_eligible', r.json);

      // 4 дня отсутствия на сервере, хотя клиентский lastSeen свежий.
      rec = server.cloud._read(p.player);
      rec.updated_at = new Date(fakeNow - 4 * DAY_MS).toISOString();
      server.cloud._write(p.player, rec);
      await p.putSave((s) => { s.lastSeen = fakeNow; });
      rec = server.cloud._read(p.player);
      ok('возврат: cloud.put зафиксировал окно 4 дня по record.updated_at',
        rec.returnMeta && rec.returnMeta.absentMs >= 3 * DAY_MS, rec.returnMeta);

      r = await p.claim('return:gift:' + todayKey);
      const reward = r.json && r.json.reward;
      const sAfter = r.json && r.json.save;
      ok('возврат: подарок выдан — 3 алмаза, 30 опыта, метка, щит 4ч',
        r.status === 200 && r.json.ok === true && r.json.already === false &&
        reward.gems === 3 && reward.xp === 30 &&
        sAfter.returnGift.active === true && sAfter.returnGift.day === todayKey &&
        sAfter.shieldUntil === Math.floor(fakeNow) + 4 * HOUR_MS &&
        !!sAfter.rewardLedger['return:gift:' + todayKey], { reward, shield: sAfter && sAfter.shieldUntil });
      ok('возврат: косметика «Возвращенец» доступна по ledger (клиент проверит ниже)',
        !!sAfter.rewardLedger['return:gift:' + todayKey]);

      r = await p.claim('return:gift:' + todayKey);
      ok('возврат: повторно в тот же день → already, без дубля',
        r.status === 200 && r.json.ok === true && r.json.already === true);
      g = await p.get();
      ok('возврат: алмазы/опыт не удвоились', g.save.resources.gems === 3 && g.save.xp === 30,
        { gems: g.save.resources.gems, xp: g.save.xp });

      // Возвратные дела: сначала прогресс не выполнен.
      r = await p.claim('return:quest:' + todayKey + ':collect');
      ok('возвратное дело collect: без прогресса → 403',
        r.status === 403 && r.json.error === 'not_eligible', r.json);
      await p.putSave((s) => { s.stats.collected += 300; });
      r = await p.claim('return:quest:' + todayKey + ':collect');
      ok('возвратное дело collect: +1 алмаз и +15 опыта',
        r.status === 200 && r.json.ok === true && r.json.reward.gems === 1 &&
        r.json.reward.xp === 15 && r.json.save.rewardLedger['return:quest:' + todayKey + ':collect'], r.json && r.json.reward);
      r = await p.claim('return:quest:' + todayKey + ':collect');
      ok('возвратное дело collect повторно → already', r.status === 200 && r.json.already === true);
      await p.putSave((s) => { s.stats.troopsTrained += 3; });
      r = await p.claim('return:quest:' + todayKey + ':train');
      ok('возвратное дело train: выдано', r.status === 200 && r.json.reward.gems === 1, r.json && r.json.reward);
      await p.putSave((s) => { s.stats.wins += 1; });
      r = await p.claim('return:quest:' + todayKey + ':win');
      ok('возвратное дело win: выдано, все 3 дела закрывают возврат',
        r.status === 200 && r.json.ok === true && r.json.save.returnGift.active === false, r.json && r.json.save && r.json.save.returnGift);

      // 30-дневный кулдаун: новая тишина 4 дня, но с прошлого подарка прошло 29 дней.
      fakeNow += 29 * DAY_MS;
      rec = server.cloud._read(p.player);
      rec.updated_at = new Date(fakeNow - 4 * DAY_MS).toISOString();
      server.cloud._write(p.player, rec);
      await p.putSave(() => {});
      r = await p.claim('return:gift:' + retention.dayKeyOf(fakeNow));
      ok('возврат: не чаще 1 раза в 30 дней (29 дней → 403)',
        r.status === 403 && r.json.error === 'not_eligible', r.json);
      fakeNow += 2 * DAY_MS; // 31 день с прошлого возврата
      rec = server.cloud._read(p.player);
      rec.updated_at = new Date(fakeNow - 4 * DAY_MS).toISOString();
      server.cloud._write(p.player, rec);
      await p.putSave(() => {});
      r = await p.claim('return:gift:' + retention.dayKeyOf(fakeNow));
      ok('возврат: после 30 дней новый подарок за новую тишину снова доступен',
        r.status === 200 && r.json.ok === true && r.json.already === false &&
        r.json.reward.gems === 3, r.json && { status: r.status, err: r.json && r.json.error, reward: r.json && r.json.reward });
    }

    /* ---------------- возврат не укорачивает длинный щит ---------------- */
    {
      const p = await newPlayer();
      const g0 = await p.get();
      const longShield = Math.floor(fakeNow) + 10 * HOUR_MS;
      await p.putSave((s) => { s.shieldUntil = longShield; });
      const rec = server.cloud._read(p.player);
      rec.updated_at = new Date(fakeNow - 5 * DAY_MS).toISOString();
      server.cloud._write(p.player, rec);
      await p.putSave(() => {});
      const r = await p.claim('return:gift:' + retention.dayKeyOf(fakeNow));
      ok('возврат: существующий щит 10ч не укорачивается до 4ч',
        r.status === 200 && r.json.save.shieldUntil === longShield,
        { got: r.json && r.json.save && r.json.save.shieldUntil, want: longShield });
    }

    /* ---------------- первая неделя ---------------- */
    fakeNow = Date.parse('2026-12-18T10:00:00+03:00');
    {
      const p = await newPlayer();
      let g = await p.get();
      // Без onboard-поля сервер не выдаёт шаг.
      let r = await p.claim('onboard:1');
      ok('первая неделя: без onboard-поля → 403', r.status === 403 && r.json.error === 'not_eligible', r.json);

      // Инициализируем onboard как это делает клиент при загрузке.
      const base = makeSave().stats;
      await p.putSave((s) => {
        s.onboard = {
          v: 1, step: 0, startedAt: fakeNow, completedAt: 0, introShown: false,
          base: { collected: 0, troopsTrained: 0, attacks: 0, wins: 0, buildLevels: 1, tasks: 0 }
        };
      });
      r = await p.claim('onboard:1');
      ok('первая неделя: шаг 1 без прогресса → 403 progress',
        r.status === 403 && r.json.error === 'not_eligible' && r.json.reason === 'progress', r.json);
      r = await p.claim('onboard:2');
      ok('первая неделя: шаг 2 раньше шага 1 → 403 step',
        r.status === 403 && r.json.reason === 'step', r.json);

      const steps = [
        { n: 1, stat: 'collected', add: 200 },
        { n: 2, stat: 'troopsTrained', add: 3 },
        { n: 3, stat: 'attacks', add: 1 },
        { n: 4, stat: null, add: 1 }, // уровень здания: поднимем Цитадель
        { n: 5, stat: 'wins', add: 1 },
        { n: 6, stat: null, add: 1 }, // дело Совета: добавим daily-ключ в ledger
        { n: 7, stat: 'attacks', add: 2 }
      ];
      let gemsTotal = 0;
      let xpTotal = 0;
      for (const st of steps) {
        await p.putSave((s) => {
          if (st.stat) s.stats[st.stat] = (Number(s.stats[st.stat]) || 0) + st.add;
          else if (st.n === 4) s.buildings[0].level += 1;
          else if (st.n === 6) s.rewardLedger['daily:' + retention.dayKeyOf(fakeNow) + ':collect'] = {
            at: fakeNow, reward: { gems: 2 }
          };
        });
        if (st.n > 1) {
          const wrong = await p.claim('onboard:' + (st.n + 1));
          if (st.n < 7) {
            ok('первая неделя: шаг ' + (st.n + 1) + ' раньше шага ' + st.n + ' отклонён',
              wrong.status === 403 && wrong.json.reason === 'step', wrong.json);
          }
        }
        r = await p.claim('onboard:' + st.n);
        const def = retention.ONBOARD_STEPS[st.n - 1];
        gemsTotal += def.reward.gems;
        xpTotal += def.reward.xp;
        ok('первая неделя шаг ' + st.n + ': выдан и шаг сдвинут',
          r.status === 200 && r.json.ok === true && r.json.already === false &&
          r.json.reward.gems === def.reward.gems && r.json.reward.xp === def.reward.xp &&
          r.json.save.onboard.step === st.n &&
          (st.n < 7 || r.json.save.onboard.completedAt > 0),
          { status: r.status, err: r.json && r.json.error, reward: r.json && r.json.reward,
            onboard: r.json && r.json.save && r.json.save.onboard });
      }
      g = await p.get();
      ok('первая неделя: суммарно 32 алмаза и 110 опыта, повторно нельзя',
        gemsTotal === 32 && xpTotal === 110 && g.save.resources.gems === 32 && g.save.xp === 110 &&
        g.save.onboard.step === 7 && g.save.onboard.completedAt > 0,
        { gemsTotal, xpTotal, gems: g.save.resources.gems, xp: g.save.xp });
      r = await p.claim('onboard:7');
      ok('первая неделя: повторный шаг 7 → already', r.status === 200 && r.json.already === true);
      r = await p.claim('onboard:8');
      ok('первая неделя: шаг 8 не существует', r.status === 400 && /unknown_reward|bad_key/.test(r.json.error), r.json);

      // До обучения (tutorial < 6) шаги недоступны.
      const p2 = await newPlayer({ tutorial: 2 });
      await p2.putSave((s) => {
        s.stats.collected += 500;
        s.onboard = {
          v: 1, step: 0, startedAt: fakeNow, completedAt: 0, introShown: false,
          base: { collected: 0, troopsTrained: 0, attacks: 0, wins: 0, buildLevels: 1, tasks: 0 }
        };
      });
      r = await p2.claim('onboard:1');
      ok('первая неделя: при tutorial < 6 → 403 tutorial',
        r.status === 403 && r.json.reason === 'tutorial', r.json);
    }
  } finally {
    Date.now = realNow;
    if (server) await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

/* ================================================================== */
/* 3. Клиент: State + Retention + Cosmetics + SaveSchema (VM)          */
/* ================================================================== */
function clientTests() {
  const store = {};
  const nowRef = { value: Date.parse('2026-12-18T10:00:00+03:00') };
  const saved = [];
  const ctx = {
    console,
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    performance: { now: () => nowRef.value },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    },
    document: { addEventListener() {}, getElementById: () => null },
    window: null
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext('Date.now = function(){ return __nowRef.value; };', ctx);
  ctx.__nowRef = nowRef;
  const files = [
    'js/config.js', 'js/core/iso.js', 'js/core/bus.js', 'js/core/scenes.js',
    'js/core/names.js', 'js/core/save_schema.js', 'js/core/rewards.js',
    'js/data/buildings.js', 'js/data/traps.js', 'js/data/units.js', 'js/data/citadel.js',
    'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
    'js/pve/levels.js', 'js/core/state.js', 'js/core/cosmetics.js', 'js/core/retention.js'
  ];
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  const Sky = ctx.window.Sky;
  const S = Sky.State;
  const R = Sky.Retention;
  const C = Sky.Cosmetics;
  const Schema = Sky.SaveSchema;
  const tracked = [];
  Sky.Track = {
    event: function (name, props) { tracked.push({ name: name, props: props || {} }); return true; }
  };
  S.scheduleSave = function () { saved.push(1); return true; };
  const busEmit = Sky.Bus && Sky.Bus.emit ? Sky.Bus.emit.bind(Sky.Bus) : function () {};

  function fresh(opts) {
    opts = opts || {};
    S.newGame();
    const g = S.game;
    g.obstacles = [];
    g.lastObstacle = nowRef.value;
    g.resources = { gold: 0, elixir: 0, dark: 0, gems: 0 };
    g.xp = 0;
    g.stats = {
      attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0,
      collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0,
      defenders: 0, defenses: 0, buildersBought: 0
    };
    g.tutorial = opts.tutorial == null ? 6 : opts.tutorial;
    g.rewardLedger = {};
    g.xpAwards = {};
    g.lastDaily = 0;
    g.shieldUntil = 0;
    g.dailyPrize = { v: 1, lastDay: '', day: 0 };
    g.giftStreak = { v: 1, lastDay: '', day: 0, freezeAvailable: true };
    g.returnGift = {
      v: 1, active: false, day: '', lastClaimAt: 0, serverActiveAt: 0,
      base: { collected: 0, troopsTrained: 0, wins: 0 }
    };
    if (opts.onboard) S.ensureOnboard(true);
    tracked.length = 0;
    R._resetForTests();
    return g;
  }

  /* --- схема сейва --- */
  {
    const base = {
      v: '1', name: 'Атлант', playerId: 'a'.repeat(32), nextUid: 2,
      buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 1 }],
      resources: { gold: 10, elixir: 10, dark: 0, gems: 10 }, stats: {}, obstacles: []
    };
    const g = Schema.normalize(Object.assign({}, base, {
      dailyPrize: { v: 1, lastDay: '2026-12-18', day: '4' },
      giftStreak: { v: 1, lastDay: '2026-12-18', day: '4', freezeAvailable: 0 },
      returnGift: { v: 1, active: 1, day: '2026-12-18', lastClaimAt: '123', serverActiveAt: '-5', base: { collected: -3, troopsTrained: '4', wins: 2 } },
      onboard: { v: 1, step: '2', startedAt: '100', completedAt: 0, introShown: 1, base: { collected: '5', attacks: 1 } },
      oldField: { keep: true }
    }));
    ok('schema: additive-поля удержания нормализуются',
      g.dailyPrize && g.dailyPrize.v === 1 && g.dailyPrize.lastDay === '2026-12-18' &&
      g.dailyPrize.day === 4 &&
      g.giftStreak && g.giftStreak.lastDay === '2026-12-18' && g.giftStreak.day === 4 &&
      g.giftStreak.freezeAvailable === true &&
      g.returnGift && g.returnGift.active === false && g.returnGift.lastClaimAt === 123 &&
      g.returnGift.serverActiveAt === 0 && g.returnGift.base.collected === 0 &&
      g.returnGift.base.troopsTrained === 4 && g.returnGift.base.wins === 2 &&
      g.onboard && g.onboard.step === 2 && g.onboard.startedAt === 100 &&
      g.onboard.introShown === false && g.onboard.base.collected === 5 &&
      g.onboard.base.attacks === 1 && g.oldField && g.oldField.keep === true,
      { dp: g.dailyPrize, gs: g.giftStreak, rg: g.returnGift, ob: g.onboard });
    ok('schema: старый сейв без полей валиден',
      Schema.validate(base) && !Schema.normalize(base).giftStreak &&
      !Schema.normalize(base).dailyPrize);
    ok('schema: мусор в полях отклоняется',
      Schema.problem(Object.assign({}, base, { dailyPrize: { day: 99 } })) === 'bad_daily_prize' &&
      Schema.problem(Object.assign({}, base, { dailyPrize: { v: 1, lastDay: '2026-02-31', day: 1 } })) === 'bad_daily_prize' &&
      Schema.problem(Object.assign({}, base, { dailyPrize: { v: 1, lastDay: '2026-12-18', day: -1 } })) === 'bad_daily_prize' &&
      Schema.problem(Object.assign({}, base, { giftStreak: { day: 99 } })) === 'bad_gift_streak' &&
      Schema.problem(Object.assign({}, base, { returnGift: { active: 'x' } })) === 'bad_return_gift' &&
      Schema.problem(Object.assign({}, base, { onboard: { step: 8 } })) === 'bad_onboard' &&
      Schema.validate(Object.assign({}, base, {
        dailyPrize: { v: 1, lastDay: '2026-12-18', day: 2 },
        giftStreak: { v: 1, lastDay: '2026-12-18', day: 2, freezeAvailable: true },
        returnGift: { v: 1, active: true, day: '2026-12-18', lastClaimAt: 1, serverActiveAt: 2, base: { collected: 0, troopsTrained: 0, wins: 0 } },
        onboard: { v: 1, step: 3, startedAt: 1, completedAt: 0, introShown: false, base: { collected: 1, troopsTrained: 0, attacks: 0, wins: 0, buildLevels: 1, tasks: 0 } }
      })));
  }

  /* --- серверный и клиентский расчёт вместимости совпадают --- */
  {
    const cases = [];
    // TH1 без складов и со складами 1 ур.
    cases.push({ th: 1, barns: [], ethers: [] });
    cases.push({ th: 1, barns: [1], ethers: [1] });
    // TH3: склад 4 ур. (доступен на TH3)
    cases.push({ th: 3, barns: [4], ethers: [4] });
    // TH5: склады 6 ур.
    cases.push({ th: 5, barns: [6, 6], ethers: [6, 6] });
    // TH8: склады 8 ур. (225k)
    cases.push({ th: 8, barns: [8, 8, 8], ethers: [8, 8, 8] });
    // TH10: максимум 4×11 ур. = 8.5M
    cases.push({ th: 10, barns: [11, 11, 11, 11], ethers: [11, 11, 11, 11] });
    let uid = 1;
    let allMatch = true;
    const mismatch = [];
    for (const c of cases) {
      const buildings = [{ uid: uid++, type: 'citadel', x: 20, y: 20, level: c.th }];
      let bx = 0, by = 0;
      for (const lvl of c.barns) buildings.push({ uid: uid++, type: 'gold_barn', x: bx, y: by, level: lvl });
      for (const lvl of c.ethers) buildings.push({ uid: uid++, type: 'ether_storage', x: bx, y: by, level: lvl });
      const testSave = {
        v: 1, name: 'Тест', playerId: 'b'.repeat(32), nextUid: uid,
        buildings: buildings, resources: { gold: 0, elixir: 0, dark: 0, gems: 0 },
        stats: {}, obstacles: []
      };
      const prevGame = S.game;
      S.game = testSave;
      const cg = S.capacity('gold');
      const ce = S.capacity('elixir');
      S.game = prevGame;
      const sg = retention.dailyPrizeCapacity(testSave, 'gold');
      const se = retention.dailyPrizeCapacity(testSave, 'elixir');
      if (cg !== sg || ce !== se) {
        allMatch = false;
        mismatch.push({ c, cg, sg, ce, se });
      }
      const d1 = retention.dailyPrizeReward(1, testSave);
      const d7 = retention.dailyPrizeReward(7, testSave);
      if (d1.gold !== Math.floor(cg * 5 / 100) || d1.elixir !== Math.floor(ce * 5 / 100) ||
          d7.gold !== Math.floor(cg * 15 / 100) || d7.elixir !== Math.floor(ce * 15 / 100) ||
          d1.gems !== 1 || d7.gems !== 10) {
        allMatch = false;
        mismatch.push({ c, d1, d7 });
      }
    }
    ok('вместимость и награда дня: сервер == клиент на разных TH/складах',
      allMatch, mismatch);
  }

  /* --- офлайн-подарок дня: недельный цикл 7 дней --- */
  {
    nowRef.value = Date.parse('2026-12-18T10:00:00+03:00');
    const g = fresh();
    g.xp = 1001; // выше порога уровня, чтобы не вмешивались награды за уровень
    const pcts = [5, 6, 8, 10, 11, 13, 15];
    const gemsByDay = [1, 1, 2, 3, 4, 7, 10];
    const capGold = S.capacity('gold');
    const capElixir = S.capacity('elixir');
    ok('клиент: стартовые склады дают вместимость 2500/2500',
      capGold === 2500 && capElixir === 2500, { capGold, capElixir });
    let expectGems = 0;
    let expectGold = 0;
    let expectElixir = 0;
    for (let day = 1; day <= 7; day++) {
      if (day > 1) nowRef.value += DAY_MS;
      const info = R.dailyPrizeInfo();
      ok('клиент день ' + day + ': план',
        info.nextDay === day && info.claimedToday === false &&
        info.reset === false, info);
      const r = R.claimDailyGift();
      const addGold = Math.floor(capGold * pcts[day - 1] / 100);
      const addElixir = Math.floor(capElixir * pcts[day - 1] / 100);
      const addGems = gemsByDay[day - 1];
      expectGems += addGems;
      expectGold += addGold;
      expectElixir += addElixir;
      ok('клиент день ' + day + ': офлайн-начисление через ledger',
        r && r.ok === true && r.already === false && r.day === day &&
        r.gems === addGems && r.gold === addGold && r.elixir === addElixir &&
        g.resources.gems === expectGems && g.resources.gold === expectGold &&
        g.resources.elixir === expectElixir &&
        !!g.rewardLedger['login:' + info.today + ':' + day] &&
        g.rewardLedger['login:' + info.today + ':' + day].reward.gold === addGold &&
        g.dailyPrize.day === day && g.dailyPrize.lastDay === info.today,
        { r, res: g.resources, dp: g.dailyPrize, ledger: Object.keys(g.rewardLedger) });
    }
    ok('клиент: за 7 дней 28 алмазов, 1700 золота и 1700 эфира; титула/косметики нет',
      expectGems === 28 && expectGold === 1700 && expectElixir === 1700 &&
      g.resources.gems === 28 && g.resources.gold === 1700 && g.resources.elixir === 1700 &&
      !C.unlocked(g).includes('title_streak_keeper') &&
      !C.item('title_streak_keeper') &&
      !g.rewardLedger['login:' + R.dailyPrizeInfo().today + ':7'].meta?.cosmetic,
      { expectGems, expectGold, expectElixir, unlocked: C.unlocked(g) });
    const before = JSON.stringify(g.resources);
    const dup = S.claimDaily();
    const dup2 = R.claimDailyGift();
    ok('клиент: повторный claim в тот же день отклонён без начисления',
      dup.ok === false && dup2.ok === false && JSON.stringify(g.resources) === before);
    const ledgerBefore = JSON.stringify(g.rewardLedger);
    R.dailyPrizeInfo();
    ok('dailyPrizeInfo — чистое чтение', JSON.stringify(g.rewardLedger) === ledgerBefore);
    ok('клиент: таймер после клейма — до следующей московской полуночи',
      g.dailyPrize.lastDay === '2026-12-24' &&
      S.dailyAvailable() === false &&
      S.dailyLeft() > 0 && S.dailyLeft() <= 24 * 3600 &&
      R.dailyPrizeInfo().nextMidnight === Date.parse('2026-12-25T00:00:00+03:00'));
    // После дня 7 следующий день — новый цикл с дня 1.
    nowRef.value += DAY_MS;
    let r = R.claimDailyGift();
    ok('клиент: после дня 7 новый цикл (день 1, reset)',
      r.ok && r.day === 1 && r.gems === 1 && r.reset === true, r);
    // Пропуск дня — сброс на день 1.
    nowRef.value += 2 * DAY_MS;
    const plan = R.dailyPrizeInfo();
    ok('клиент: пропуск дня → план дня 1, reset',
      plan.nextDay === 1 && plan.reset === true && plan.gapDays === 2, plan);
    r = R.claimDailyGift();
    ok('клиент: после пропуска выдан день 1', r.ok && r.day === 1 && r.reset === true, r);
    ok('аналитика: daily_prize_claim с day/gems/gold/elixir/reset, без заморозки',
      tracked.some((e) => e.name === 'daily_prize_claim' && e.props.day === 1 &&
        e.props.gems === 1 && e.props.gold === 125 && e.props.elixir === 125 &&
        e.props.reset === true) &&
      !tracked.some((e) => e.name === 'streak_freeze_used'),
      tracked.map((e) => ({ n: e.name, p: e.props })));
  }

  /* --- время решения — через Sky.Economy.now()/offset --- */
  {
    nowRef.value = Date.parse('2026-12-18T23:30:00+03:00');
    const g = fresh();
    g.dailyPrize = { v: 1, lastDay: '2026-12-18', day: 1 };
    Sky.Economy = { now: function () { return nowRef.value + 2 * HOUR_MS; } };
    const info = R.dailyPrizeInfo();
    ok('клиент: день считается по Sky.Economy.now() (МСК после полуночи)',
      info.today === '2026-12-19' && info.claimedToday === false &&
      info.nextDay === 2, { today: info.today, next: info.nextDay });
    delete Sky.Economy;
  }

  /* --- старые сейвы: giftStreak v1 + streak:*:f загружаются без ошибок --- */
  {
    nowRef.value = Date.parse('2026-12-18T10:00:00+03:00');
    const g = fresh();
    g.giftStreak = { v: 1, lastDay: '2026-12-18', day: 2, freezeAvailable: false };
    g.rewardLedger['streak:2026-12-17:1'] = { at: nowRef.value - DAY_MS, reward: { gems: 2 } };
    g.rewardLedger['streak:2026-12-18:2:f'] = { at: nowRef.value - HOUR_MS, reward: { gems: 3 } };
    delete g.dailyPrize;
    S.save();
    S.game = null;
    S.load();
    const loaded = S.game;
    ok('клиент: старый сейв с giftStreak v1/streak:*:f загружен, dailyPrize добавлен по умолчанию',
      loaded && loaded.giftStreak && loaded.giftStreak.day === 2 &&
      loaded.giftStreak.freezeAvailable === false &&
      loaded.rewardLedger['streak:2026-12-18:2:f'] &&
      loaded.rewardLedger['streak:2026-12-17:1'] &&
      loaded.dailyPrize && loaded.dailyPrize.v === 1 &&
      loaded.dailyPrize.lastDay === '' && loaded.dailyPrize.day === 0,
      { gs: loaded && loaded.giftStreak, dp: loaded && loaded.dailyPrize });
    ok('клиент: старые награды не откатываются (запись streak:7 остаётся, удалённый титул не выдаётся)',
      !C.unlocked({ rewardLedger: { 'streak:2026-12-10:7': { at: 1, reward: { gems: 9 } } } })
        .includes('title_streak_keeper'));
    const r = R.claimDailyGift();
    ok('клиент: на старом сейве новый приз стартует с дня 1',
      r.ok && r.day === 1 && r.gems === 1 &&
      loaded.rewardLedger['login:2026-12-18:1'], { r, ledger: Object.keys(loaded.rewardLedger) });
  }

  /* --- офлайн подарок возвращения --- */
  {
    nowRef.value = Date.parse('2026-12-18T10:00:00+03:00');
    let g = fresh();
    g.lastSeen = nowRef.value; // свежий клиентский lastSeen не должен мешать
    g.returnGift.serverActiveAt = nowRef.value - 4 * DAY_MS;
    R.trackReturnVisit();
    ok('аналитика: return_visit с днями отсутствия',
      tracked.some((e) => e.name === 'return_visit' && e.props.days === 4),
      tracked.map((e) => ({ n: e.name, p: e.props })));
    let info = R.returnInfo();
    ok('клиент возврат: виден после 3+ дней по серверной метке',
      info.canClaim === true && info.absentDays === 4 && info.visible === true, info);
    let r = R.claimReturnGift();
    ok('клиент возврат: 3 алмаза, 30 опыта, щит 4ч, метка',
      r.ok && r.reward.gems === 3 && r.reward.xp === 30 &&
      g.resources.gems === 3 && g.xp === 30 &&
      g.shieldUntil === nowRef.value + 4 * HOUR_MS &&
      g.returnGift.active === true && g.returnGift.day === '2026-12-18' &&
      !!g.rewardLedger['return:gift:2026-12-18'] &&
      C.unlocked(g).includes('badge_returner'),
      { r, shieldUntil: g.shieldUntil, unlocked: C.unlocked(g) });
    ok('аналитика: return_gift_claim записан',
      tracked.some((e) => e.name === 'return_gift_claim' && e.props.gems === 3));
    const gemsAfter = g.resources.gems;
    r = R.claimReturnGift();
    ok('клиент возврат: повторно не начисляется', r.already === true && g.resources.gems === gemsAfter);
    info = R.returnInfo();
    ok('клиент возврат: дела видны, прогресс с нуля',
      info.active === true && info.quests.length === 3 &&
      info.quests.every((q) => q.progress === 0 && !q.ready), info.quests);
    r = R.claimReturnQuest('collect');
    ok('клиент возврат: дело без прогресса отклонено', r.ok === false && g.resources.gems === gemsAfter);
    g.stats.collected += 300;
    g.stats.troopsTrained += 3;
    g.stats.wins += 1;
    const q1 = R.claimReturnQuest('collect');
    const q2 = R.claimReturnQuest('train');
    const q3 = R.claimReturnQuest('win');
    ok('клиент возврат: 3 дела дают по +1 алмазу и закрывают возврат',
      q1.ok && q2.ok && q3.ok && g.resources.gems === gemsAfter + 3 &&
      g.returnGift.active === false &&
      tracked.filter((e) => e.name === 'return_quest_complete').length === 3,
      { q1, q2, q3, gems: g.resources.gems });
    ok('клиент возврат: повторное дело → already', R.claimReturnQuest('win').already === true);

    // Кулдаун 30 дней: свежая серверная метка + недавний lastClaimAt.
    nowRef.value += 5 * DAY_MS;
    g = fresh();
    g.returnGift.serverActiveAt = nowRef.value - 4 * DAY_MS;
    g.returnGift.lastClaimAt = nowRef.value - 5 * DAY_MS;
    info = R.returnInfo();
    ok('клиент возврат: 30-дневный кулдаун соблюдается', info.canClaim === false && info.cooldownLeftMs > 0, info);
    // Свежая серверная метка (<3 дней) — подарка нет, даже если lastSeen старый.
    g = fresh();
    g.lastSeen = nowRef.value - 10 * DAY_MS;
    g.returnGift.serverActiveAt = nowRef.value - 1 * DAY_MS;
    ok('клиент возврат: <3 дней по серверной метке → недоступно', R.returnInfo().canClaim === false);
    // Длинный щит не укорачивается.
    g = fresh();
    g.shieldUntil = nowRef.value + 10 * HOUR_MS;
    g.returnGift.serverActiveAt = nowRef.value - 4 * DAY_MS;
    r = R.claimReturnGift();
    ok('клиент возврат: длинный щит сохраняется', r.ok && g.shieldUntil === nowRef.value + 10 * HOUR_MS, g.shieldUntil);
  }

  /* --- первая неделя офлайн --- */
  {
    nowRef.value = Date.parse('2026-12-18T10:00:00+03:00');
    let g = fresh({ tutorial: 5 });
    ok('клиент первая неделя: до обучения не активна',
      R.onboardInfo().active === false && R.claimOnboardStep().ok === false);
    g = fresh({ tutorial: 6, onboard: true });
    g.xp = 1001;
    let info = R.onboardInfo();
    ok('клиент первая неделя: после обучения шаг 1 из 7',
      info.active === true && info.step === 1 && info.progress === 0 && info.ready === false, info);
    let r = R.claimOnboardStep();
    ok('клиент первая неделя: без прогресса нельзя', r.ok === false && g.resources.gems === 0);
    const steps = [
      { stat: 'collected', add: 200 },
      { stat: 'troopsTrained', add: 3 },
      { stat: 'attacks', add: 1 },
      { stat: null, add: 1 },
      { stat: 'wins', add: 1 },
      { stat: null, add: 1 },
      { stat: 'attacks', add: 2 }
    ];
    let gems = 0, xp = 1001;
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      if (st.stat) g.stats[st.stat] += st.add;
      else if (i === 3) g.buildings[0].level += 1;
      else if (i === 5) g.rewardLedger['daily:2026-12-18:collect'] = { at: nowRef.value, reward: { gems: 2 } };
      info = R.onboardInfo();
      const def = retention.ONBOARD_STEPS[i];
      gems += def.reward.gems;
      xp += def.reward.xp;
      r = R.claimOnboardStep();
      ok('клиент первая неделя шаг ' + (i + 1),
        info.active && info.step === i + 1 && info.ready === true &&
        r.ok && r.step === i + 1 && g.resources.gems === gems && g.xp === xp &&
        g.onboard.step === i + 1,
        { info, r, gems: g.resources.gems, xp: g.xp });
    }
    ok('клиент первая неделя: 32 алмаза и 110 опыта, завершение',
      gems === 32 && xp === 1111 && g.xp === 1111 && g.resources.gems === 32 &&
      g.onboard.step === 7 && g.onboard.completedAt > 0 &&
      R.onboardInfo().completed === true && R.onboardInfo().active === false);
    ok('клиент первая неделя: повторно нельзя', R.claimOnboardStep().ok === false &&
      g.resources.gems === 32);
    ok('аналитика: onboard_step ×7 и onboard_complete',
      tracked.filter((e) => e.name === 'onboard_step').length === 7 &&
      tracked.filter((e) => e.name === 'onboard_complete').length === 1,
      tracked.map((e) => e.name));
  }

  /* --- UI-интеграция: разметка карточек --- */
  {
    const gemsSrc = fs.readFileSync(path.join(ROOT, 'js/ui/gems.js'), 'utf8');
    const progressSrc = fs.readFileSync(path.join(ROOT, 'js/ui/progress_panel.js'), 'utf8');
    const indexSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    ok('gems.js: 7 ячеек подарка дня с алмазами и процентами, без заморозки',
      /gs-dp-cell/.test(gemsSrc) && /gs-dp-pct/.test(gemsSrc) &&
      /DAILY_PRIZE_DAYS/.test(gemsSrc) && /claimDailyGift/.test(gemsSrc) &&
      /Пропустил день/.test(gemsSrc) && /for \(let i = 1; i <= 7; i\+\+\)/.test(gemsSrc) &&
      !/Заморозка/.test(gemsSrc) && !/Math\.max\(2/.test(gemsSrc) &&
      !/freezeUsed/.test(gemsSrc) && !/20 \* HOUR/.test(gemsSrc));
    ok('progress_panel.js: компактная карточка «Первая неделя» и действие onboard-claim',
      /pg-onboard/.test(progressSrc) && /Первая неделя/.test(progressSrc) &&
      /data-pg-action="onboard-claim"/.test(progressSrc) &&
      /activeView === 'quests' \? onboardCardHTML\(\) : ''/.test(progressSrc) &&
      /if \(!info \|\| !info\.active \|\| info\.completed\) return ''/.test(progressSrc));
    ok('index.html: retention.js подключён с текущей версией, версия не менялась',
      indexSrc.includes('js/core/retention.js?v=20261218-3') &&
      JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8')).version === '20261218-3');
  }

  /* --- уведомление о первой неделе через очередь --- */
  {
    nowRef.value = Date.parse('2026-12-18T10:00:00+03:00');
    const g = fresh({ tutorial: 6, onboard: true });
    const queued = [];
    let modalCount = 0;
    Sky.UI = {
      enqueueNotice: function (opts) { queued.push(opts); return true; },
      modal: function (opts) { modalCount += 1; Sky._lastModal = opts; return { querySelector: function () { return null; } }; },
      openProgress: function () { return true; }
    };
    if (Sky.Scenes) Sky.Scenes.currentName = 'village';
    g.onboard.introShown = false;
    ok('уведомление первой недели: ставится в очередь UI.enqueueNotice',
      R.maybeShowOnboardIntro() === true && queued.length === 1 &&
      queued[0].id === 'onboard-first-week' && typeof queued[0].when === 'function' &&
      queued[0].when() === true, queued.map((q) => q.id));
    ok('уведомление первой недели: показ создаёт модалку и помечает introShown',
      queued[0].show() === true && modalCount === 1 && g.onboard.introShown === true &&
      Sky._lastModal && /Первая неделя/.test(Sky._lastModal.title));
    ok('уведомление первой недели: повторно не ставится',
      R.maybeShowOnboardIntro() === false);
    // Во время обучения уведомление не ставится.
    g.onboard.introShown = false;
    g.tutorial = 5;
    ok('уведомление первой недели: не поверх обучения', R.maybeShowOnboardIntro() === false);
    g.tutorial = 6;
    delete Sky.UI;
  }
}

/* ================================================================== */
/* 4. Welcome.js: блок возвращения в существующем окне                 */
/* ================================================================== */
function welcomeTests() {
  const src = fs.readFileSync(path.join(ROOT, 'js/ui/welcome.js'), 'utf8');
  ok('welcome: интеграция возврата и очереди', /UI\.enqueueNotice/.test(src) &&
    /welcome-back/.test(src) && /data-welcome-claim/.test(src) &&
    /Подарок возвращения/.test(src) && /Возвратные дела/.test(src));

  let lastModal = null;
  const toasts = [];
  let giftClaims = 0;
  let questClaims = 0;
  let modalListener = null;
  const panel = {
    querySelector: function (sel) {
      if (sel !== '.welcome-list') return null;
      return { addEventListener: function (type, fn) { if (type === 'click') modalListener = fn; } };
    }
  };
  let returnState = {
    visible: true, canClaim: true, active: false, absentDays: 4,
    shieldHours: 4,
    gift: { gems: 3, xp: 30, cosmetic: { kind: 'badge', id: 'badge_returner', title: 'Возвращенец' } },
    cosmetic: { kind: 'badge', id: 'badge_returner', title: 'Возвращенец' },
    quests: [
      { id: 'collect', title: 'Собери 300 ресурсов', progress: 300, goal: 300, ready: true, claimed: false, reward: { gems: 1, xp: 15 } },
      { id: 'train', title: 'Обучи 3 войска', progress: 1, goal: 3, ready: false, claimed: false, reward: { gems: 1, xp: 15 } },
      { id: 'win', title: 'Победи в 1 бою', progress: 0, goal: 1, ready: false, claimed: false, reward: { gems: 1, xp: 20 } }
    ]
  };
  const game = { tutorial: 6, offlineSummary: null };
  const sky = {
    Config: {}, Data: { buildings: {}, units: {} },
    Bus: { on() {}, emit() {} },
    Scenes: { currentName: 'village' },
    Track: { event() {} },
    State: {
      game: game,
      takeOfflineSummary: function () { const s = game.offlineSummary; game.offlineSummary = null; return s; },
      collectAllPreview: function () { return { total: 0 }; },
      collectAll: function () { return {}; },
      formatNumber: function (n) { return String(Math.round(Number(n) || 0)); }
    },
    Retention: {
      returnInfo: function () { return returnState; },
      claimReturnGift: function () {
        giftClaims += 1;
        returnState = Object.assign({}, returnState, { canClaim: false, giftClaimedToday: true, active: true, quests: returnState.quests });
        return { ok: true, already: false, reward: { gems: 3, xp: 30 } };
      },
      claimReturnQuest: function (id) {
        questClaims += 1;
        returnState = Object.assign({}, returnState, {
          visible: false, active: false,
          quests: returnState.quests.map(function (q) {
            return q.id === id ? Object.assign({}, q, { claimed: true, ready: false }) : q;
          })
        });
        return { ok: true, already: false, reward: { gems: 1, xp: 15 } };
      }
    },
    UI: {
      _style() {},
      modal(opts) { lastModal = opts; return panel; },
      enqueueNotice(opts) {
        if (!opts || typeof opts.show !== 'function') return false;
        if (typeof opts.when === 'function' && !opts.when()) return false;
        opts.show();
        return true;
      },
      toast(t, k, i) { toasts.push({ t, k, i }); },
      closeModal() {}
    }
  };
  const ctx = {
    console, setTimeout: () => 0, clearTimeout: () => {}, addEventListener: () => {},
    Sky: sky
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'js/ui/welcome.js' });
  ctx.Sky.Welcome.maybeShow();
  ok('welcome: показывается даже без offlineSummary, если есть подарок возвращения',
    !!lastModal && lastModal.title === 'Пока тебя не было' &&
    /Подарок возвращения/.test(lastModal.bodyHTML) &&
    /Возвратные дела/.test(lastModal.bodyHTML) &&
    /data-welcome-claim="gift"/.test(lastModal.bodyHTML) &&
    /data-welcome-claim="quest"/.test(lastModal.bodyHTML) &&
    /Забрать/.test(lastModal.bodyHTML), lastModal && lastModal.bodyHTML);
  ok('welcome: привязка inline-кнопок к возврату', typeof modalListener === 'function');
  if (modalListener) {
    const t = {
      disabled: false,
      closest: function () { return t; },
      getAttribute: function (k) {
        if (k === 'data-welcome-claim') return 'gift';
        return null;
      }
    };
    modalListener({ target: t, preventDefault() {}, stopPropagation() {} });
    ok('welcome: кнопка «Забрать» вызывает Retention.claimReturnGift и тост',
      giftClaims === 1 && toasts.some((x) => /Подарок возвращения/.test(x.t)), { giftClaims, toasts });
    ok('welcome: после подарка показываются возвратные дела',
      !!lastModal && /data-welcome-claim="quest"/.test(lastModal.bodyHTML) &&
      /Уже получен сегодня/.test(lastModal.bodyHTML));
    const tq = {
      disabled: false,
      closest: function () { return tq; },
      getAttribute: function (k) {
        if (k === 'data-welcome-claim') return 'quest';
        if (k === 'data-quest-id') return 'collect';
        return null;
      }
    };
    if (modalListener) modalListener({ target: tq, preventDefault() {}, stopPropagation() {} });
    ok('welcome: дело возврата забирается из окна', questClaims === 1, questClaims);
  }
}

/* ================================================================== */
/* 5. Аналитика и метрики на синтетических JSONL                       */
/* ================================================================== */
function analyticsAndMetricsTests() {
  const newEvents = [
    'return_visit', 'welcome_back_open', 'return_gift_claim',
    'return_quest_complete', 'daily_prize_claim', 'login_streak_claim',
    'onboard_step', 'onboard_complete'
  ];
  ok('словари аналитики: новые события на сервере',
    newEvents.every((n) => analyticsServer.EVENT_NAMES.has(n)),
    newEvents.filter((n) => !analyticsServer.EVENT_NAMES.has(n)));
  ok('словари аналитики: мёртвая streak_freeze_used удалена',
    !analyticsServer.EVENT_NAMES.has('streak_freeze_used'));
  const clientSrc = fs.readFileSync(path.join(ROOT, 'js/core/analytics.js'), 'utf8');
  ok('словарь клиента содержит новые события',
    newEvents.every((n) => new RegExp('\\b' + n + '\\s*:\\s*1').test(clientSrc)),
    newEvents.filter((n) => !new RegExp('\\b' + n + '\\s*:\\s*1').test(clientSrc)));
  ok('клиентский словарь без streak_freeze_used',
    !/\bstreak_freeze_used\s*:\s*1/.test(clientSrc));
  const metricsSrc = fs.readFileSync(path.join(ROOT, 'tools/metrics.js'), 'utf8');
  ok('metrics.js: нет мёртвой заморозки, есть метрика дня 7 и сбросов',
    !/streakFreezeUsedEvents/.test(metricsSrc) && /dailyPrize/.test(metricsSrc) &&
    /reachedDay7Players/.test(metricsSrc) && /resetEvents/.test(metricsSrc));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-metrics-ret-'));
  const empty = metrics.collect(dir);
  ok('metrics: пустые данные не роняют и дают нули',
    empty.retention && empty.retention.players === 0 &&
    empty.retention.cohorts.d1.rate === 0 && empty.retention.cohorts.d7.rate === 0 &&
    empty.retention.funnel.firstBattleRate === 0 &&
    empty.retention.returns.shareAfter3Plus === 0 &&
    empty.retention.streaks.activeShare7 === 0 &&
    empty.retention.dailyPrize.claimEvents === 0 &&
    empty.retention.dailyPrize.reachedDay7Players === 0 &&
    empty.retention.dailyPrize.resetEvents === 0,
    empty.retention);

  const adir = path.join(dir, 'analytics');
  fs.mkdirSync(adir, { recursive: true });
  const A = 'a'.repeat(32);
  const B = 'b'.repeat(32);
  const C = 'c'.repeat(32);
  const D0 = Date.parse('2026-12-01T10:00:00Z');
  const lines = [];
  function ev(cid, name, offsetDays, props, hour) {
    return JSON.stringify({
      ts: D0 + offsetDays * DAY_MS + (hour || 0) * HOUR_MS,
      name: name, cid: cid, sid: '0123456789abcdef', props: props || {}
    });
  }
  // A: первый день 1 дек; активен 0,1,2,3,7,14; туториал пройден, бой и победа;
  // возврат после 4 дней, серия 7, первая неделя пройдена.
  for (const off of [0, 1, 2, 3, 7, 14]) {
    lines.push(ev(A, 'session_start', off, { new: off === 0, first_open: off === 0, tut: 6, platform: 'vk' }));
  }
  lines.push(ev(A, 'tutorial_step', 0, { step: 6, platform: 'vk' }));
  lines.push(ev(A, 'battle_start', 1, { mode: 'pve', platform: 'vk' }));
  lines.push(ev(A, 'battle_end', 1, { mode: 'pve', stars: 2, win: true, platform: 'vk' }));
  lines.push(ev(A, 'return_visit', 4, { days: 4, event_active: true, platform: 'vk' }));
  lines.push(ev(A, 'daily_prize_claim', 1, { day: 1, gems: 1, gold: 425000, elixir: 425000, reset: false, platform: 'vk' }));
  lines.push(ev(A, 'daily_prize_claim', 6, { day: 7, gems: 10, gold: 1275000, elixir: 1275000, reset: false, platform: 'vk' }));
  lines.push(ev(A, 'onboard_step', 7, { step: 7, gems: 5, xp: 25, platform: 'vk' }));
  lines.push(ev(A, 'onboard_complete', 7, { steps: 7, platform: 'vk' }));
  // B: первый день 1 дек; 8 дней подряд (серия 7+), но без туториала/боя.
  for (let off = 0; off <= 7; off++) {
    lines.push(ev(B, 'session_start', off, { new: off === 0, first_open: off === 0, tut: 1, platform: 'web' }));
  }
  lines.push(ev(B, 'daily_prize_claim', 2, { day: 3, gems: 2, gold: 118000, elixir: 118000, reset: false, platform: 'web' }));
  // C: первый день 10 дек; 2 дня подряд; туториал пройден, бой без победы.
  lines.push(ev(C, 'session_start', 9, { new: true, first_open: true, tut: 6, platform: 'web' }));
  lines.push(ev(C, 'session_start', 10, { new: false, first_open: false, tut: 6, platform: 'web' }));
  lines.push(ev(C, 'battle_start', 10, { mode: 'ai', platform: 'web' }));
  lines.push(ev(C, 'daily_prize_claim', 10, { day: 1, gems: 1, gold: 0, elixir: 0, reset: true, platform: 'web' }));
  // Битая строка не должна ломать метрики.
  lines.push('{broken json');
  fs.writeFileSync(path.join(adir, '2026-12-01.jsonl'), lines.join('\n') + '\n');
  // Активность A на +17 (18 дек) задаёт maxDataDay=17: D14 успевает созреть для A/B,
  // но не для C (первый день 10 дек + 14 = 24 дек).
  fs.writeFileSync(path.join(adir, '2026-12-18.jsonl'),
    ev(A, 'session_start', 17, { new: false, first_open: false, tut: 6, platform: 'vk' }) + '\n');

  const data = metrics.collect(dir);
  const r = data.retention;
  ok('metrics: когорты D1/D3/D7/D14 посчитаны (новые игроки по cid)',
    r.players === 3 &&
    r.cohorts.d1.eligible === 3 && r.cohorts.d1.retained === 3 && r.cohorts.d1.rate === 1 &&
    r.cohorts.d3.eligible === 3 && r.cohorts.d3.retained === 2 && Math.abs(r.cohorts.d3.rate - 0.6667) < 0.001 &&
    r.cohorts.d7.eligible === 3 && r.cohorts.d7.retained === 2 && Math.abs(r.cohorts.d7.rate - 0.6667) < 0.001 &&
    r.cohorts.d14.eligible === 2 && r.cohorts.d14.retained === 1 && r.cohorts.d14.rate === 0.5,
    r.cohorts);
  ok('metrics: когорты по дате первого открытия в cohortsByDay',
    r.cohortsByDay['2026-12-01'] && r.cohortsByDay['2026-12-01'].size === 2 &&
    r.cohortsByDay['2026-12-01'].d14.rate === 0.5 &&
    r.cohortsByDay['2026-12-10'] && r.cohortsByDay['2026-12-10'].size === 1 &&
    r.cohortsByDay['2026-12-10'].d14.eligible === 0 &&
    r.cohortsByDay['2026-12-10'].d3.retained === 0,
    r.cohortsByDay);
  ok('metrics: воронка туториала/первого боя/победы',
    r.funnel.players === 3 && r.funnel.tutorialStarted === 3 &&
    r.funnel.tutorialCompleted === 2 && r.funnel.firstBattle === 2 &&
    r.funnel.firstWin === 1 && r.funnel.tutorialStepEvents >= 1,
    r.funnel);
  ok('metrics: доля возвратов после 3+ дней',
    r.returns.multiDayPlayers === 3 && r.returns.returned3PlusPlayers === 1 &&
    r.returns.shareAfter3Plus === 0.3333 && r.returns.returnVisit3Events === 1,
    r.returns);
  ok('metrics: доживаемость до дня 7 и сбросы подарка дня',
    r.dailyPrize.claimEvents === 4 && r.dailyPrize.playersClaimed === 3 &&
    r.dailyPrize.reachedDay3Players === 2 && r.dailyPrize.reachedDay7Players === 1 &&
    Math.abs(r.dailyPrize.day7ReachRate - 0.3333) < 0.001 &&
    r.dailyPrize.resetEvents === 1 && r.dailyPrize.resetPlayers === 1 &&
    r.streaks.activeStreak3Players === 2 && r.streaks.activeStreak7Players === 1 &&
    r.streaks.claimDay3Players === 2 && r.streaks.claimDay7Players === 1 &&
    r.streaks.dailyPrizeClaimEvents === 4 &&
    !('streakFreezeUsedEvents' in r.streaks),
    r.dailyPrize);
  ok('metrics: первая неделя и отсутствие PII/cid в выводе',
    r.onboard.startedPlayers === 1 && r.onboard.completedPlayers === 1 &&
    r.onboard.completeEvents === 1 &&
    JSON.stringify(data).indexOf(A) < 0 && JSON.stringify(data).indexOf(B) < 0 &&
    JSON.stringify(data).indexOf(C) < 0,
    r.onboard);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

/* ================================================================== */
/* 6. Облако: additive-поля и валидация                                */
/* ================================================================== */
function cloudTests() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-cloud-ret-'));
  const cloud = new CloudStore({ dir });
  const player = 'web:' + crypto.randomBytes(16).toString('hex');
  const base = makeSave();
  ok('cloud: старый сейв без полей удержания принимается',
    cloud.put(player, 0, base).ok === true);
  const g1 = cloud.get(player);
  const save = JSON.parse(JSON.stringify(g1.save));
  const today = retention.dayKeyOf(Date.now());
  const prev = retention.dailyPrizeInternals.addDaysKey(today, -1);
  save.dailyPrize = { v: 1, lastDay: today, day: 2 };
  save.rewardLedger['login:' + prev + ':1'] = { at: Date.now() - DAY_MS, reward: { gems: 1, gold: 0, elixir: 0 } };
  save.rewardLedger['login:' + today + ':2'] = { at: Date.now(), reward: { gems: 1, gold: 0, elixir: 0 } };
  save.giftStreak = { v: 1, lastDay: today, day: 2, freezeAvailable: false };
  save.rewardLedger['streak:' + prev + ':1'] = { at: Date.now() - DAY_MS, reward: { gems: 2 } };
  save.rewardLedger['streak:' + today + ':2:f'] = { at: Date.now(), reward: { gems: 3 } };
  save.returnGift = { v: 1, active: true, day: '2026-12-18', lastClaimAt: 1000, serverActiveAt: 1000, base: { collected: 1, troopsTrained: 2, wins: 3 } };
  save.onboard = { v: 1, step: 4, startedAt: 100, completedAt: 0, introShown: true, base: { collected: 1, troopsTrained: 2, attacks: 3, wins: 4, buildLevels: 5, tasks: 6 } };
  const put2 = cloud.put(player, g1.rev, save);
  ok('cloud: валидные additive-поля (dailyPrize, giftStreak v1, returnGift, onboard) сохраняются',
    put2.ok === true, put2);
  const g2 = cloud.get(player);
  ok('cloud: additive-поля читаются обратно, старые ключи streak:*:f сохранены',
    g2.save.dailyPrize.day === 2 && g2.save.dailyPrize.lastDay === today &&
    g2.save.giftStreak.day === 2 && g2.save.returnGift.active === true &&
    g2.save.onboard.step === 4 && g2.save.onboard.introShown === true &&
    !!g2.save.rewardLedger['streak:' + today + ':2:f']);
  const bad0 = JSON.parse(JSON.stringify(g2.save)); bad0.dailyPrize = { day: 99 };
  ok('cloud: битый dailyPrize отклоняется', cloud.put(player, g2.rev, bad0).error === 'save_bad_daily_prize');
  const bad0b = JSON.parse(JSON.stringify(g2.save)); bad0b.dailyPrize = { v: 1, lastDay: '2026-02-31', day: 1 };
  ok('cloud: dailyPrize с несуществующей датой отклоняется',
    cloud.put(player, g2.rev, bad0b).error === 'save_bad_daily_prize');
  const bad1 = JSON.parse(JSON.stringify(g2.save)); bad1.giftStreak = { day: 99 };
  ok('cloud: битый giftStreak отклоняется', cloud.put(player, g2.rev, bad1).error === 'save_bad_gift_streak');
  const bad2 = JSON.parse(JSON.stringify(g2.save)); bad2.returnGift = { active: 'x' };
  ok('cloud: битый returnGift отклоняется', cloud.put(player, g2.rev, bad2).error === 'save_bad_return_gift');
  const bad3 = JSON.parse(JSON.stringify(g2.save)); bad3.onboard = { step: 9 };
  ok('cloud: битый onboard отклоняется', cloud.put(player, g2.rev, bad3).error === 'save_bad_onboard');
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

(async function main() {
  try { catalogTests(); } catch (e) { fail += 1; console.log('  FAIL: catalogTests threw ' + (e && e.stack || e)); }
  try { await serverTests(); } catch (e) { fail += 1; console.log('  FAIL: serverTests threw ' + (e && e.stack || e)); }
  try { clientTests(); } catch (e) { fail += 1; console.log('  FAIL: clientTests threw ' + (e && e.stack || e)); }
  try { welcomeTests(); } catch (e) { fail += 1; console.log('  FAIL: welcomeTests threw ' + (e && e.stack || e)); }
  try { analyticsAndMetricsTests(); } catch (e) { fail += 1; console.log('  FAIL: metricsTests threw ' + (e && e.stack || e)); }
  try { cloudTests(); } catch (e) { fail += 1; console.log('  FAIL: cloudTests threw ' + (e && e.stack || e)); }
  console.log('test_retention: ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
