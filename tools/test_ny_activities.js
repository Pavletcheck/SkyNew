#!/usr/bin/env node
/* Тесты новогодних активностей «Снежные сугробы» и «Остров Метели» (ny2026):
 *   node tools/test_ny_activities.js
 *
 * Проверяем:
 *   - детерминизм 3 сугробов в день (день+игрок), свободные клетки, не в buildings;
 *   - снятие сугроба при стройке без блокировки слота;
 *   - 10-й/20-й/30-й сугроб: +1 алмаз, кап 3, идемпотентность ledger и офлайн-фолбэк;
 *   - catchup/kill switch/даты: новые сугробы не спавнятся, награды догоняются;
 *   - босс «Остров Метели»: окно 25.12–14.01, catchup-награда, kill switch;
 *   - детерминированная раскладка по Цитадели, 50 уровней/150 звёзд не меняются;
 *   - первое 3★ даёт 5 алмазов и 30 опыта + метку «Покоритель Метели» один раз,
 *     повторы без алмазов, pve.stars/достижения/гейт Цитадели не тронуты;
 *   - additive-схема/облако, аналитика, UI-хуки и отсутствие чужих терминов.
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const events = require('../server/events.js');
const nyAct = require('../server/ny_activities.js');
const serverCosmetics = require('../server/cosmetics.js');
const cloudModule = require('../server/cloud.js');
const analytics = require('../server/analytics.js');
const { createPaymentsServer } = require('../server/payments.js');

let pass = 0;
let fail = 0;
function ok(name, cond, info) {
  if (cond) { pass += 1; return true; }
  fail += 1;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
  return false;
}
function hex(n) { return crypto.randomBytes(n).toString('hex'); }
function clone(v) { return JSON.parse(JSON.stringify(v)); }
const T = (s) => Date.parse(s);
const DAY_MS = 24 * 3600 * 1000;

function makeSave(overrides) {
  const now = T('2026-12-20T12:00:00+03:00');
  const base = {
    v: 1,
    name: 'Игрок' + (1000000000 + Math.floor(Math.random() * 9000000000)),
    nameSet: true,
    createdAt: now - 10 * DAY_MS,
    lastSeen: now,
    playerId: hex(16),
    resources: { gold: 500, elixir: 500, dark: 0, gems: 100 },
    xp: 0,
    xpAwards: {},
    buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 2, upTo: null, upEnd: null }],
    nextUid: 2,
    obstacles: [],
    trophies: 120,
    builders: 2,
    stats: {
      attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0,
      collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0,
      defenses: 0, buildersBought: 0
    },
    pve: { stars: {}, best: {}, gemStars: {}, rewarded: {}, firstGems: {} },
    achievements: {},
    rewardLedger: {},
    daily: { day: '', week: '', tasks: {}, weekly: {} },
    dailyOrder: { day: '', id: null, base: 0, claimed: false },
    gemOrders: {}
  };
  return Object.assign(base, overrides || {});
}

function netCtx() {
  const store = new Map();
  const ctx = {
    console: { log: function () {}, warn: function () {}, error: function () {}, info: function () {} },
    localStorage: {
      getItem: function (k) { return store.has(k) ? store.get(k) : null; },
      setItem: function (k, v) { store.set(k, String(v)); },
      removeItem: function (k) { store.delete(k); }
    },
    navigator: { language: 'ru-RU', onLine: true },
    document: {
      readyState: 'complete', hidden: false,
      documentElement: { lang: 'ru' },
      body: { classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } } },
      querySelector: function () { return null; },
      getElementById: function () { return null; },
      addEventListener: function () {}
    },
    location: { origin: 'http://localhost', hostname: 'localhost', search: '' },
    addEventListener: function () {},
    setTimeout: function () { return 0; },
    clearTimeout: function () {},
    setInterval: function () { return 0; },
    clearInterval: function () {},
    requestAnimationFrame: function () { return 0; }
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  return ctx;
}

const CLIENT_FILES = [
  'js/config.js', 'js/core/bus.js', 'js/core/iso.js', 'js/core/scenes.js',
  'js/data/buildings.js', 'js/data/traps.js', 'js/data/units.js', 'js/data/citadel.js',
  'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
  'js/core/save_schema.js', 'js/core/rewards.js', 'js/core/season.js', 'js/core/cosmetics.js',
  'js/core/state.js', 'js/core/events.js', 'js/core/ny_activities.js',
  'js/pve/levels.js', 'js/pve/layouts_data.js', 'js/pve/layouts.js', 'js/pve/campaign.js',
  'js/battle/enemybase.js'
];

function loadFullClient() {
  const store = {};
  const ctx = {
    console: console,
    setTimeout: setTimeout, clearTimeout: clearTimeout,
    setInterval: function () { return 0; }, clearInterval: function () {},
    performance: { now: function () { return Date.now(); } },
    localStorage: {
      getItem: function (k) { return k in store ? store[k] : null; },
      setItem: function (k, v) { store[k] = String(v); },
      removeItem: function (k) { delete store[k]; }
    },
    document: { addEventListener: function () {}, getElementById: function () { return null; }, createElement: function () { return null; } },
    window: null
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const rel of CLIENT_FILES) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }
  const sceneCalls = [];
  ctx.Sky.Scenes.go = function (name, params) {
    sceneCalls.push({ name: name, params: params });
    return { ok: true };
  };
  const trackCalls = [];
  ctx.Sky.Track = {
    event: function (name, props) { trackCalls.push({ name: name, props: props || {} }); }
  };
  return { ctx: ctx, Sky: ctx.Sky, sceneCalls: sceneCalls, trackCalls: trackCalls, store: store };
}

function mskDay(ms) {
  return new Date(Number(ms) + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

async function main() {
  const savedEnv = {
    disabled: process.env.NY_EVENT_DISABLED,
    test: process.env.NY_EVENT_TEST,
    now: process.env.NY_EVENT_NOW,
    nodeEnv: process.env.NODE_ENV
  };
  delete process.env.NY_EVENT_DISABLED;
  delete process.env.NY_EVENT_TEST;
  delete process.env.NY_EVENT_NOW;
  events._resetForTests();

  let server = null;
  const tmpDirs = [];

  try {
    /* ================================================================ */
    /* 1. Сервер: каталог, схема, облако                               */
    /* ================================================================ */
    ok('каталог: 3 сугроба, шаг 10, алмазы 10/20/30',
      events.CATALOG.drifts.perDay === 3 && events.CATALOG.drifts.step === 10 &&
      JSON.stringify(events.CATALOG.drifts.milestones) === JSON.stringify([10, 20, 30]) &&
      events.CATALOG.drifts.points === nyAct.DRIFT_POINTS &&
      events.CATALOG.drifts.xp === nyAct.DRIFT_XP);
    ok('каталог: босс с 18.12, награда 5 алмазов и 30 опыта + метка',
      events.CATALOG.boss.startsAt === T('2026-12-18T00:00:00+03:00') &&
      events.CATALOG.boss.reward.gems === 5 && events.CATALOG.boss.reward.xp === 30 &&
      events.CATALOG.boss.cosmetic.kind === 'badge' &&
      events.CATALOG.boss.cosmetic.id === 'badge_ny_metel' &&
      events.CATALOG.boss.cosmetic.title === 'Покоритель Метели' &&
      serverCosmetics.isAllowed('badge_ny_metel', 'badge') &&
      !serverCosmetics.isAllowed('title_ny_metel'));

    events._setNow(T('2026-12-25T12:00:00+03:00'));
    const sDriftKey = events.resolveKey('event:ny26:drift:10', T('2026-12-21T12:00:00+03:00'));
    ok('сервер: ключ drift:10 → +1 алмаз',
      sDriftKey.ok && sDriftKey.kind === 'event_drift' && sDriftKey.key === 'event:ny26:drift:10' &&
      sDriftKey.reward.gems === 1 && sDriftKey.milestone === 10, sDriftKey);
    ok('сервер: drift:20/30 валидны, drift:40/15 отклоняются',
      events.resolveKey('event:ny26:drift:20').ok &&
      events.resolveKey('event:ny26:drift:30').ok &&
      events.resolveKey('event:ny26:drift:40').error === 'unknown_reward' &&
      events.resolveKey('event:ny26:drift:15').error === 'unknown_reward');
    const sBossKey = events.resolveKey('event:ny26:boss', T('2026-12-25T12:00:00+03:00'));
    ok('сервер: ключ event:ny26:boss → 5 алмазов, 30 опыта, косметика',
      sBossKey.ok && sBossKey.kind === 'event_boss' && sBossKey.key === 'event:ny26:boss' &&
      sBossKey.reward.gems === 5 && sBossKey.reward.xp === 30 &&
      sBossKey.cosmetic && sBossKey.cosmetic.id === 'badge_ny_metel' &&
      sBossKey.cosmetic.kind === 'badge' &&
      sBossKey.cosmetic.title === 'Покоритель Метели', sBossKey);

    const goodEvSave = makeSave({
      eventNy26: {
        v: 1, at: 1,
        base: { attacks: 0, wins: 0, pvpWins: 0, pveStars: 0, pve3: 0, buildLevels: 1, tasks: 0 },
        extraPoints: 30, shared: false, intro: false,
        drifts: { day: '2026-12-21', cells: [[1, 2], [3, 4], [5, 6]], cleared: [0, 2], total: 11 },
        boss: { stars: 3, best: 100, attempts: 4, last: 123 }
      }
    });
    ok('сервер: валидный eventNy26 с drifts/boss проходит validate/cloud',
      events.validateEventState(goodEvSave.eventNy26) === true &&
      cloudModule.saveProblem(goodEvSave) === '');
    const badDrift1 = clone(goodEvSave);
    badDrift1.eventNy26.drifts.cells = [[1, 2], [3, 4], [5, 6], [7, 8]];
    ok('сервер: >3 сугробов отклоняется', cloudModule.saveProblem(badDrift1) === 'save_bad_event');
    const badDrift2 = clone(goodEvSave);
    badDrift2.eventNy26.drifts.total = -1;
    ok('сервер: отрицательный total сугробов отклоняется', cloudModule.saveProblem(badDrift2) === 'save_bad_event');
    const badDrift3 = clone(goodEvSave);
    badDrift3.eventNy26.drifts.cleared = [0, 0];
    ok('сервер: дубли cleared отклоняются', cloudModule.saveProblem(badDrift3) === 'save_bad_event');
    const badBoss1 = clone(goodEvSave);
    badBoss1.eventNy26.boss.stars = 4;
    ok('сервер: boss.stars > 3 отклоняется', cloudModule.saveProblem(badBoss1) === 'save_bad_event');
    const badBoss2 = clone(goodEvSave);
    badBoss2.eventNy26.boss.attempts = '3';
    ok('сервер: строка в boss.attempts отклоняется', cloudModule.saveProblem(badBoss2) === 'save_bad_event');
    const oldSave = makeSave();
    delete oldSave.eventNy26;
    ok('сервер: старый сейв без eventNy26 принимается', cloudModule.saveProblem(oldSave) === '');

    /* ================================================================ */
    /* 2. Сервер HTTP: ledger сугробов и босса, окна, kill switch       */
    /* ================================================================ */
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-nyact-'));
    tmpDirs.push(dataDir);
    const config = {
      VK_APP_ID: '51234567', VK_APP_SECRET: 'test-secret-nyact-0123456789',
      PUBLIC_URL: 'https://pay.example.test', PORT: '0', DATA_DIR: dataDir,
      ALLOWED_ORIGINS: '*'
    };
    let baseUrl = '';
    server = createPaymentsServer(config);
    await new Promise((resolve, reject) => {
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
      try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
      return { status: res.status, json: json, text: text };
    }
    async function newPlayer(save) {
      const player = 'web:' + hex(16);
      const token = hex(32);
      let r = await req('/save/register', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ player: player, token: token })
      });
      if (!r.json || !r.json.ok) throw new Error('register failed');
      r = await req('/save/put', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ player: player, token: token, rev: 0, save: save })
      });
      if (!r.json || !r.json.ok) throw new Error('put failed: ' + JSON.stringify(r.json));
      return {
        player: player, token: token, rev: r.json.rev,
        claim: async function (body) {
          const rr = await req('/economy/claim', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(Object.assign({ player: player, token: token }, body))
          });
          if (rr.json && rr.json.ok && Number.isFinite(Number(rr.json.rev))) this.rev = rr.json.rev;
          return rr;
        },
        put: async function (s) {
          const rr = await req('/save/put', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ player: player, token: token, rev: this.rev, save: s })
          });
          if (rr.json && rr.json.ok) this.rev = rr.json.rev;
          return rr;
        },
        get: async function () {
          const rr = await req('/save/get', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ player: player, token: token })
          });
          return rr.json;
        }
      };
    }

    try {
      events._setNow(T('2026-12-24T12:00:00+03:00'));
      const pDrift = await newPlayer(makeSave({ name: 'ИгрокСугроб0001' }));
      let cl = await pDrift.claim({ key: 'event:ny26:drift:10' });
      ok('HTTP: drift:10 без 10 сугробов отклонён (drift_total)',
        cl.status === 403 && cl.json.ok === false && cl.json.reason === 'drift_total', cl.json);
      let gs = (await pDrift.get()).save;
      gs.eventNy26.drifts.total = 10;
      let r = await pDrift.put(gs);
      ok('HTTP: сейв с drifts.total=10 принят', r.status === 200 && r.json.ok === true, r.json);
      const gemsBefore = gs.resources.gems;
      cl = await pDrift.claim({ key: 'event:ny26:drift:10' });
      ok('HTTP: drift:10 начисляет +1 алмаз один раз',
        cl.status === 200 && cl.json.ok === true && cl.json.already === false &&
        cl.json.reward.gems === 1, cl.json);
      gs = (await pDrift.get()).save;
      ok('HTTP: ledger drift:10 и +1 алмаз в сейве',
        gs.rewardLedger['event:ny26:drift:10'] && gs.resources.gems === gemsBefore + 1);
      const gemsAfter10 = gs.resources.gems;
      cl = await pDrift.claim({ key: 'event:ny26:drift:10' });
      ok('HTTP: повторный drift:10 — already, без начисления',
        cl.status === 200 && cl.json.already === true && cl.json.reward.gems === 1, cl.json);
      gs = (await pDrift.get()).save;
      ok('HTTP: повтор drift:10 не изменил баланс', gs.resources.gems === gemsAfter10);

      // total=30: можно забрать 20 и 30, но не 40 (кап 3)
      events._setNow(T('2026-12-30T12:00:00+03:00'));
      gs.eventNy26.drifts.total = 30;
      r = await pDrift.put(gs);
      ok('HTTP: сейв с drifts.total=30 принят', r.status === 200);
      cl = await pDrift.claim({ key: 'event:ny26:drift:20' });
      ok('HTTP: drift:20 начислен', cl.status === 200 && cl.json.ok && cl.json.reward.gems === 1, cl.json);
      cl = await pDrift.claim({ key: 'event:ny26:drift:30' });
      ok('HTTP: drift:30 начислен', cl.status === 200 && cl.json.ok && cl.json.reward.gems === 1, cl.json);
      gs = (await pDrift.get()).save;
      ok('HTTP: кап 3 алмаза за сугробы (итого +3)',
        gs.resources.gems === gemsBefore + 3, { got: gs.resources.gems, want: gemsBefore + 3 });
      cl = await pDrift.claim({ key: 'event:ny26:drift:40' });
      ok('HTTP: drift:40 не существует (кап 3)',
        cl.status === 400 && cl.json.ok === false && cl.json.error === 'unknown_reward', cl.json);

      // босс: до старта события нельзя, без 3★ нельзя, с 3★ — один раз
      events._setNow(T('2026-12-17T12:00:00+03:00'));
      const pBoss = await newPlayer(makeSave({
        name: 'ИгрокМетель0001',
        resources: { gold: 500, elixir: 500, dark: 0, gems: 5 },
        xp: 0,
        eventNy26: {
          v: 1, at: 1,
          base: { attacks: 0, wins: 0, pvpWins: 0, pveStars: 0, pve3: 0, buildLevels: 1, tasks: 0 },
          extraPoints: 0, shared: false, intro: false,
          drifts: { day: '', cells: [], cleared: [], total: 0 },
          boss: { stars: 0, best: 0, attempts: 0, last: 0 }
        }
      }));
      events._setNow(T('2026-12-17T12:00:00+03:00'));
      cl = await pBoss.claim({ key: 'event:ny26:boss' });
      ok('HTTP: до старта события награда босса отклонена (event_upcoming)',
        cl.status >= 400 && cl.json.ok === false && cl.json.error === 'not_eligible' &&
        (cl.status === 400 || cl.json.reason === 'event_upcoming'), cl.json);
      events._setNow(T('2026-12-25T12:00:00+03:00'));
      let bs = (await pBoss.get()).save;
      bs.eventNy26.boss = { stars: 2, best: 60, attempts: 1, last: T('2026-12-25T00:00:00+03:00') };
      r = await pBoss.put(bs);
      ok('HTTP: сейв с boss.stars=2 принят', r.status === 200);
      cl = await pBoss.claim({ key: 'event:ny26:boss' });
      ok('HTTP: босс без 3★ отклонён (boss_stars)',
        cl.status === 403 && cl.json.reason === 'boss_stars', cl.json);
      bs.eventNy26.boss = { stars: 3, best: 100, attempts: 2, last: T('2026-12-25T00:00:00+03:00') };
      r = await pBoss.put(bs);
      ok('HTTP: сейв с boss.stars=3 принят', r.status === 200);
      const bossBeforeGems = bs.resources.gems;
      const bossBeforeXp = bs.xp;
      cl = await pBoss.claim({ key: 'event:ny26:boss' });
      ok('HTTP: первое 3★ босса — +5 алмазов и 30 опыта',
        cl.status === 200 && cl.json.ok === true && cl.json.already === false &&
        cl.json.reward.gems === 5 && cl.json.reward.xp === 30, cl.json);
      bs = (await pBoss.get()).save;
      ok('HTTP: ledger boss и начисление 5 алмазов/30 опыта',
        !!bs.rewardLedger['event:ny26:boss'] &&
        bs.resources.gems === bossBeforeGems + 5 && bs.xp === bossBeforeXp + 30,
        { gems: bs.resources.gems, xp: bs.xp, ledger: bs.rewardLedger['event:ny26:boss'] });
      const bossGemsAfter = bs.resources.gems;
      cl = await pBoss.claim({ key: 'event:ny26:boss' });
      ok('HTTP: повторный босс — already, без алмазов',
        cl.status === 200 && cl.json.already === true && cl.json.reward.gems === 5, cl.json);
      bs = (await pBoss.get()).save;
      ok('HTTP: повтор босса не изменил алмазы', bs.resources.gems === bossGemsAfter);

      // catchup 15–18.01: награда за заработанные 3★ доступна
      events._setNow(T('2027-01-16T12:00:00+03:00'));
      const pCatch = await newPlayer(makeSave({
        name: 'ИгрокДогон00001',
        resources: { gold: 500, elixir: 500, dark: 0, gems: 0 },
        eventNy26: {
          v: 1, at: 1,
          base: { attacks: 0, wins: 0, pvpWins: 0, pveStars: 0, pve3: 0, buildLevels: 1, tasks: 0 },
          extraPoints: 0, shared: false, intro: false,
          drifts: { day: '', cells: [], cleared: [], total: 10 },
          boss: { stars: 3, best: 100, attempts: 2, last: 1 }
        }
      }));
      cl = await pCatch.claim({ key: 'event:ny26:boss' });
      ok('HTTP: в догон 16.01 награда за 3★ забирается',
        cl.status === 200 && cl.json.ok === true && cl.json.reward.gems === 5, cl.json);
      const cs = (await pCatch.get()).save;
      ok('HTTP: в догон косметика/ledger босса сохранены',
        !!cs.rewardLedger['event:ny26:boss'] && cs.resources.gems === 5);

      // kill switch
      process.env.NY_EVENT_DISABLED = '1';
      cl = await pBoss.claim({ key: 'event:ny26:boss' });
      ok('HTTP: kill switch отклоняет босса', cl.status >= 400 && cl.json.error === 'event_disabled', cl.json);
      cl = await pDrift.claim({ key: 'event:ny26:drift:10' });
      ok('HTTP: kill switch отклоняет сугроб', cl.status >= 400 && cl.json.error === 'event_disabled', cl.json);
      ok('сервер: kill switch resolveKey event_disabled',
        events.resolveKey('event:ny26:boss').error === 'event_disabled');
      delete process.env.NY_EVENT_DISABLED;

      // невалидный сейв с drifts отклоняется облаком по HTTP
      events._setNow(T('2026-12-25T12:00:00+03:00'));
      const pBad = await newPlayer(makeSave({ name: 'ИгрокПлохойСугр' }));
      const bad = (await pBad.get()).save;
      bad.eventNy26.drifts.cells = [[1, 2], [1, 2], [3, 4]];
      r = await pBad.put(bad);
      ok('HTTP: облако отклоняет сейв с дублем клеток сугробов',
        r.status === 400 && r.json.error === 'save_bad_event', r.json);
    } finally {
      if (server) await new Promise((resolve) => server.close(resolve));
      server = null;
      events._resetForTests();
    }

    /* ================================================================ */
    /* 3. Клиент: сугробы, детерминизм, стройка, офлайн-ledger          */
    /* ================================================================ */
    const C = loadFullClient();
    const Sky = C.Sky;
    const S = Sky.State;
    const E = Sky.Events;
    const NA = Sky.NyActivities;
    const Schema = Sky.SaveSchema;
    const Pve = Sky.Pve;

    function setClientNow(ms, phaseOverride, enabled) {
      const now = Number(ms);
      const raw = {
        id: 'ny2026', enabled: enabled !== false,
        phase: phaseOverride || undefined,
        now: now, dayKey: mskDay(now),
        startsAt: events.STARTS_AT, endsAt: events.ENDS_AT, catchupEndsAt: events.CATCHUP_ENDS_AT
      };
      if (!raw.phase) {
        raw.phase = enabled === false ? 'disabled' : (now < events.STARTS_AT ? 'upcoming' : (now <= events.ENDS_AT ? 'active' : (now <= events.CATCHUP_ENDS_AT ? 'catchup' : 'ended')));
      }
      E._setStateForTests(raw, Date.now());
    }
    function freshGame(opts) {
      const o = opts || {};
      S.newGame();
      const g = S.game;
      g.obstacles = [];
      g.lastObstacle = Date.now();
      g.playerId = o.playerId || 'a'.repeat(32);
      g.eventNy26 = undefined;
      g.rewardLedger = {};
      g.xpAwards = {};
      g.resources.gems = 0;
      g.resources.gold = 1000000;
      g.resources.elixir = 1000000;
      g.xp = o.xp != null ? o.xp : 247450; // 99 уровень: без лишних level-up алмазов
      g.army = o.army || {};
      g.training = [];
      g.pve = { stars: {}, best: {}, gemStars: {}, rewarded: {}, firstGems: {} };
      g.achievements = {};
      g.stats.attacks = 0; g.stats.wins = 0; g.stats.stars = 0;
      E._resetForTests();
      setClientNow(o.now != null ? o.now : T('2026-12-20T12:00:00+03:00'));
      return g;
    }

    {
      const g = freshGame();
      const day = '2026-12-20';
      const a = NA.generateDriftCells(g, day);
      const b = NA.generateDriftCells(clone(g), day);
      ok('клиент: 3 сугроба в день', a.length === 3 && JSON.stringify(a) === JSON.stringify(b), { a, b });
      const G = Sky.Config.GRID;
      ok('клиент: клетки в пределах поля и уникальны',
        a.every((c) => c[0] >= 0 && c[1] >= 0 && c[0] < G && c[1] < G) &&
        new Set(a.map((c) => c[0] + ',' + c[1])).size === 3);
      const occ = NA.occupiedMask(g);
      ok('клиент: сугробы не на зданиях/препятствиях',
        a.every((c) => !occ[c[1] * G + c[0]]));
      ok('клиент: Цитадель (4×4) не перекрыта',
        a.every((c) => !(c[0] >= 20 && c[0] < 24 && c[1] >= 20 && c[1] < 24)),
        a);
      // добавим препятствие в одну из клеток и проверим, что она не выбирается
      const freeTarget = { x: 0, y: 0 };
      if (a.some((c) => c[0] === 0 && c[1] === 0)) {
        freeTarget.x = 1; freeTarget.y = 0;
      }
      g.obstacles = [{ uid: 9999, kind: 'rock', x: a[0][0], y: a[0][1], end: null }];
      const c2 = NA.generateDriftCells(g, day);
      ok('клиент: препятствие исключает клетку из сугробов',
        c2.every((c) => !(c[0] === a[0][0] && c[1] === a[0][1])), { blocked: a[0], c2 });
      g.obstacles = [];
      const cOtherDay = NA.generateDriftCells(g, '2026-12-21');
      ok('клиент: сид зависит от дня', JSON.stringify(a) !== JSON.stringify(cOtherDay));
      g.playerId = 'b'.repeat(32);
      const cOtherPlayer = NA.generateDriftCells(g, day);
      ok('клиент: сид зависит от игрока', JSON.stringify(a) !== JSON.stringify(cOtherPlayer));
      ok('клиент: детерминизм не зависит от окружения', JSON.stringify(NA.generateDriftCells(clone(g), day)) === JSON.stringify(cOtherPlayer));
    }

    {
      const g = freshGame();
      setClientNow(T('2026-12-20T12:00:00+03:00'));
      const dr0 = E.syncDrifts();
      ok('клиент: syncDrifts создаёт 3 клетки и день',
        dr0.day === '2026-12-20' && dr0.cells.length === 3 &&
        dr0.cleared.length === 0 && dr0.total === 0 && !!g.eventNy26.drifts,
        g.eventNy26 && g.eventNy26.drifts);
      ok('клиент: сугробы не попадают в g.buildings',
        g.buildings.every((b) => b.type !== 'drift' && b.type !== 'snowdrift'));
      const info0 = E.drifts();
      ok('клиент: drifts() отдаёт сегодня 0/3, всего 0, следующий 10',
        info0.clearedToday === 0 && info0.perDay === 3 && info0.total === 0 &&
        info0.nextMilestone === 10 && info0.canClearToday === true, info0);

      const gems0 = g.resources.gems;
      const points0 = g.eventNy26.extraPoints;
      const xp0 = g.xp;
      const r1 = E.clearDrift(0);
      ok('клиент: расчистка даёт +3 очка трека и +2 опыта',
        r1.ok && r1.points === 3 && r1.xp === 2 &&
        g.eventNy26.extraPoints === points0 + 3 && g.xp === xp0 + 2 &&
        r1.total === 1 && r1.todayCleared === 1, r1);
      const again = E.clearDrift(0);
      ok('клиент: повторный тап по сугробу не начисляет',
        again.ok === false && again.error === 'already_cleared' &&
        g.eventNy26.extraPoints === points0 + 3 && g.xp === xp0 + 2, again);
      E.clearDrift(1); E.clearDrift(2);
      ok('клиент: за день снято 3 сугроба',
        E.drifts().clearedToday === 3 && E.drifts().canClearToday === false &&
        g.eventNy26.drifts.total === 3);
      ok('клиент: 4-й сугроб в тот же день не существует',
        E.clearDrift(3).ok === false && E.drifts().total === 3);

      // 10 дней подряд: 30 сугробов, алмазы на 10/20/30, кап 3
      let lastResult = null;
      for (let day = 1; day < 10; day++) {
        const ms = T('2026-12-20T12:00:00+03:00') + day * DAY_MS;
        setClientNow(ms);
        const synced = E.syncDrifts();
        if (synced.cleared.length !== 0) ok('клиент: новый день сбрасывает cleared', false, synced);
        for (let i = 0; i < 3; i++) lastResult = E.clearDrift(i);
      }
      await Promise.resolve();
      ok('клиент: всего 30 сугробов, 3 алмаза (10/20/30)',
        g.eventNy26.drifts.total === 30 && g.resources.gems === gems0 + 3,
        { total: g.eventNy26.drifts.total, gems: g.resources.gems });
      ok('клиент: ledger содержит drift:10/20/30',
        !!g.rewardLedger['event:ny26:drift:10'] &&
        !!g.rewardLedger['event:ny26:drift:20'] &&
        !!g.rewardLedger['event:ny26:drift:30'] &&
        !g.rewardLedger['event:ny26:drift:40']);
      ok('клиент: очки трека = 90, опыт = 60',
        g.eventNy26.extraPoints === 90 && g.xp === xp0 + 60,
        { ep: g.eventNy26.extraPoints, xp: g.xp });
      const gemsAfter30 = g.resources.gems;
      const milAlready = await E.claimDriftMilestone(10);
      ok('клиент: повторный claimDriftMilestone(10) — already',
        milAlready.ok === true && milAlready.already === true && g.resources.gems === gemsAfter30, milAlready);
      const milBad = await E.claimDriftMilestone(40);
      ok('клиент: milestone 40 отклонён', milBad.ok === false && milBad.error === 'unknown_reward');

      // ещё 10 сугробов: 31..40 — новых алмазов нет (кап 3)
      setClientNow(T('2026-12-29T12:00:00+03:00') + DAY_MS * 2);
      E.syncDrifts();
      for (let i = 0; i < 3; i++) E.clearDrift(i);
      await Promise.resolve();
      ok('клиент: после 30-го алмазы за сугробы не растут',
        g.resources.gems === gemsAfter30, { gems: g.resources.gems });
      // кламп extraPoints 400 (новый день, чтобы сугроб ещё был)
      setClientNow(T('2027-01-01T12:00:00+03:00'));
      E.syncDrifts();
      g.eventNy26.extraPoints = 399;
      E.clearDrift(0);
      ok('клиент: extraPoints клампится до 400', g.eventNy26.extraPoints === 400);

      // стройка на клетке сугроба: не блокирует, сугроб исчезает, слот не теряется
      setClientNow(T('2027-01-02T12:00:00+03:00'));
      const gs2 = E.syncDrifts();
      const cell = gs2.cells[0];
      const totalBeforeBuild = gs2.total;
      const placementsBefore = g.buildings.length;
      ok('клиент: canPlace не блокируется сугробом', S.canPlace('wall', cell[0], cell[1]) === true);
      const pr = S.place('wall', cell[0], cell[1], true);
      ok('клиент: здание ставится на клетку с сугробом (не блокирует)',
        pr.ok === true && g.buildings.length === placementsBefore + 1, pr);
      const infoAfterBuild = E.drifts();
      ok('клиент: сугроб на клетке стройки считается убранным',
        infoAfterBuild.cells[0].cleared === true &&
        infoAfterBuild.total === totalBeforeBuild + 1, infoAfterBuild);
      ok('клиент: сугроб не попал в g.buildings',
        g.buildings.filter((b) => b.x === cell[0] && b.y === cell[1]).length === 1 &&
        g.buildings.filter((b) => b.x === cell[0] && b.y === cell[1])[0].type === 'wall');
      const maxed = S.maxedBuildingsForTH();
      const gate = S.citadelGate(Math.min(10, S.thLevel() + 1));
      ok('клиент: сугробы не влияют на maxedBuildings/цитадель-гейт',
        typeof maxed === 'number' && gate && typeof gate.ok === 'boolean' &&
        Object.keys((g.pve && g.pve.stars) || {}).length === 0);
    }

    {
      // catchup: новые не спавнятся, награда догоняется; kill switch
      const g = freshGame();
      setClientNow(T('2027-01-16T12:00:00+03:00'));
      const info = E.drifts();
      ok('клиент catchup: фаза catchup, сугробы не спавнятся',
        info.phase === 'catchup' && info.active === false && info.canClear === false &&
        info.canClearToday === false, info);
      const r = E.clearDrift(0);
      ok('клиент catchup: расчистка недоступна', r.ok === false && r.error === 'event_catchup', r);
      // догон награды: total=30, last milestone не получен
      E.ensureBaseline(g);
      g.eventNy26.drifts = { day: '2027-01-14', cells: [[1, 1], [2, 2], [3, 3]], cleared: [], total: 30 };
      const r3 = await E.claimDriftMilestone(30);
      ok('клиент catchup: награда за 30-й сугроб догоняется',
        r3.ok === true && !!g.rewardLedger['event:ny26:drift:30'] && g.resources.gems === 1, r3);
      ok('клиент catchup: readySummary/claimableKeys видят награды',
        E.claimableKeys(g).some((k) => k.key === 'event:ny26:drift:20') &&
        E.readySummary(g).ready >= 2, E.readySummary(g));

      setClientNow(T('2026-12-20T12:00:00+03:00'), 'disabled', false);
      const ki = E.drifts();
      ok('клиент kill switch: сугробы disabled', ki.phase === 'disabled' && ki.active === false &&
        ki.cells.length === 0 && ki.canClear === false, ki);
      const kr = await E.claimDriftMilestone(10);
      ok('клиент kill switch: награда drift не выдаётся', kr.ok === false && g.resources.gems === 1, kr);
    }

    {
      // P2-3: в catchup/ended стройка/снос не увеличивают drifts.total и не дают очки/опыт.
      const driftsSeed = { day: '2027-01-14', cells: [[5, 5], [6, 6], [7, 7]], cleared: [], total: 5 };
      const gCatch = freshGame();
      setClientNow(T('2027-01-16T12:00:00+03:00'));
      E.ensureBaseline(gCatch);
      gCatch.eventNy26.extraPoints = 15;
      gCatch.xp = 100;
      gCatch.eventNy26.drifts = clone(driftsSeed);
      const cRes = E.onBuildingPlaced(5, 5, 1, 1);
      ok('catchup onBuildingPlaced: сугроб убран, total/очки/опыт не растут',
        cRes === 1 && gCatch.eventNy26.drifts.total === 5 &&
        gCatch.eventNy26.extraPoints === 15 && gCatch.xp === 100 &&
        gCatch.eventNy26.drifts.cleared.indexOf(0) >= 0,
        { cRes, dr: gCatch.eventNy26.drifts, ep: gCatch.eventNy26.extraPoints, xp: gCatch.xp });

      const gEnd = freshGame();
      setClientNow(T('2027-01-19T12:00:00+03:00'));
      gEnd.eventNy26 = {
        v: 1, at: T('2027-01-14T12:00:00+03:00'),
        base: { attacks: 0, wins: 0, pvpWins: 0, pveStars: 0, pve3: 0, buildLevels: 1, tasks: 0 },
        extraPoints: 15, shared: false, intro: false,
        drifts: clone(driftsSeed),
        boss: { stars: 0, best: 0, attempts: 0, last: 0 }
      };
      gEnd.xp = 100;
      const eRes = E.onBuildingPlaced(6, 6, 1, 1);
      ok('ended onBuildingPlaced: сугроб убран, total/очки/опыт не растут',
        eRes === 1 && gEnd.eventNy26.drifts.total === 5 &&
        gEnd.eventNy26.extraPoints === 15 && gEnd.xp === 100,
        { eRes, dr: gEnd.eventNy26.drifts, ep: gEnd.eventNy26.extraPoints, xp: gEnd.xp });
    }

    /* ================================================================ */
    /* 4. Клиент: босс «Остров Метели»                                  */
    /* ================================================================ */
    {
      freshGame({ army: { knight: 2 } });
      const g = S.game;
      setClientNow(T('2026-12-17T12:00:00+03:00'));
      let bi = E.boss();
      ok('босс: до старта события недоступен (upcoming)',
        bi.available === false && bi.windowState === 'upcoming' && bi.mapVisible === false, bi);
      let st = E.startBoss();
      ok('босс: startBoss до старта события отклонён', st.ok === false && st.error === 'event_upcoming', st);

      setClientNow(T('2026-12-25T12:00:00+03:00'));
      bi = E.boss();
      ok('босс: 18.12+ доступен, окно и карта видны',
        bi.available === true && bi.windowState === 'active' && bi.mapVisible === true &&
        bi.reward.gems === 5 && bi.reward.xp === 30 && bi.cosmetic.title === 'Покоритель Метели', bi);
      const thNow = S.thLevel();
      st = E.startBoss();
      ok('босс: startBoss запускает бой с виртуальным уровнем',
        st.ok === true && C.sceneCalls.length === 1 && C.sceneCalls[0].name === 'battle' &&
        C.sceneCalls[0].params.pve && C.sceneCalls[0].params.pve.eventBoss === 'ny2026' &&
        C.sceneCalls[0].params.th === thNow && C.sceneCalls[0].params.pve.id === 900 + thNow &&
        g.eventNy26.boss.attempts === 1, { st, calls: C.sceneCalls });
      ok('босс: 50 уровней Похода и 150 звёзд не изменились',
        Sky.PveData.list.length === 50 && Sky.PveData.totalStars === 150 &&
        Object.keys(Sky.PveData.levels).length === 50 && !Sky.PveData.levels[st.level.id]);
      ok('босс: звёзды/флаги босса отдельно от pve.stars',
        g.eventNy26.boss && g.eventNy26.boss.stars === 0 &&
        Object.keys(g.pve.stars).length === 0);

      // детерминированная раскладка и масштабирование по Цитадели
      const lvA = NA.buildBossLevel(thNow);
      const lvB = NA.buildBossLevel(thNow);
      ok('босс: уровень детерминирован по Цитадели',
        JSON.stringify(lvA) === JSON.stringify(lvB) && lvA.eventBoss === 'ny2026' &&
        lvA.th === thNow && lvA.params === 5 && lvA.role === 'boss');
      const baseA = Pve.generate(lvA);
      const baseB = Pve.generate(clone(lvB));
      ok('босс: раскладка PveLayouts детерминирована',
        !!baseA && !!baseB &&
        JSON.stringify(baseA.buildings) === JSON.stringify(baseB.buildings) &&
        JSON.stringify(baseA.walls) === JSON.stringify(baseB.walls) &&
        JSON.stringify(baseA.traps) === JSON.stringify(baseB.traps) &&
        baseA.buildings.some((b) => b.type === 'citadel'), baseA && baseA.meta);
      ok('босс: лут в бою нулевой (без фарма ресурсов)',
        baseA.loot.gold === 0 && baseA.loot.elixir === 0 && baseA.loot.dark === 0, baseA.loot);
      const oldTh = S.thLevel();
      const cit = g.buildings.find((b) => b.type === 'citadel');
      cit.level = 7; cit.upTo = null; cit.upEnd = null;
      const lv7 = NA.buildBossLevel(S.thLevel());
      ok('босс: сложность масштабируется по Цитадели',
        S.thLevel() === 7 && lv7.th === 7 && lv7.id === 907 && lv7.seed !== lvA.seed,
        { oldTh, nowTh: S.thLevel(), lv7 });
      const base7 = Pve.generate(lv7);
      ok('босс: раскладка для Цитадели 7 строится', !!base7 && base7.buildings.length > 0);
      cit.level = oldTh; cit.upTo = null; cit.upEnd = null;

      // перезапуск и результаты: 2★ без алмазов, первое 3★ — 5 алмазов + метка
      const gemsStart = g.resources.gems;
      const xpStart = g.xp;
      const lvForBattle = st.level;
      const res2 = {
        stars: 2, percent: 80, pvp: false, pveId: lvForBattle.id, th: lvForBattle.th,
        loot: { gold: 0, elixir: 0, dark: 0 }, levelName: 'Остров Метели'
      };
      S.applyBattleResult(res2);
      const br2 = E.onBossBattleResult(res2);
      ok('босс: 2★ не даёт алмазов и награды',
        br2 && br2.first === false && br2.stars === 2 && br2.bestStars === 2 &&
        g.eventNy26.boss.stars === 2 && !g.rewardLedger['event:ny26:boss'] &&
        g.resources.gems === gemsStart, { br2, gems: g.resources.gems });
      ok('босс: 2★ не пишет pve.stars/gemStars',
        Object.keys(g.pve.stars).length === 0 && Object.keys(g.pve.gemStars).length === 0 &&
        Object.keys(g.pve.firstGems).length === 0 && Object.keys(g.pve.rewarded).length === 0,
        g.pve);
      ok('босс: звёзды/проценты в pve.best не попали',
        Object.keys(g.pve.best).length === 0, g.pve.best);

      // второй бой 3★
      const st2 = E.startBoss();
      ok('босс: повторный запуск увеличивает попытку', st2.ok && g.eventNy26.boss.attempts === 2, st2);
      const xpBeforeBoss3 = g.xp;
      const res3 = {
        stars: 3, percent: 100, pvp: false, pveId: st2.level.id, th: st2.level.th,
        loot: { gold: 0, elixir: 0, dark: 0 }, levelName: 'Остров Метели'
      };
      S.applyBattleResult(res3);
      const br3 = E.onBossBattleResult(res3);
      await Promise.resolve();
      ok('босс: первое 3★ — праздничный флаг first и награда',
        br3 && br3.first === true && br3.stars === 3 && br3.bestStars === 3 &&
        br3.firstReward && br3.firstReward.gems === 5 && br3.firstReward.xp === 30,
        br3);
      ok('босс: ledger event:ny26:boss и +5 алмазов один раз',
        !!g.rewardLedger['event:ny26:boss'] &&
        g.rewardLedger['event:ny26:boss'].reward.gems === 5 &&
        g.resources.gems === gemsStart + 5,
        { gems: g.resources.gems, ledger: g.rewardLedger['event:ny26:boss'] });
      ok('босс: опыт за бой и награду начислен',
        br3 && g.xp > xpBeforeBoss3 + 30, { before: xpBeforeBoss3, after: g.xp });
      ok('босс: метка «Покоритель Метели» открыта и выбирается',
        Sky.Cosmetics.unlocked(g).includes('badge_ny_metel') &&
        Sky.Cosmetics.item('badge_ny_metel').kind === 'badge' &&
        Sky.Cosmetics.select(g, 'badge', 'badge_ny_metel').ok === true &&
        g.cosmetics.badge === 'badge_ny_metel');
      ok('босс: pve.stars/50 уровней/150 звёзд/достижения не тронуты',
        Object.keys(g.pve.stars).length === 0 && Sky.PveData.list.length === 50 &&
        Sky.PveData.totalStars === 150 && Object.keys(g.achievements).length === 0 &&
        Pve.totalStars() === 0,
        { stars: g.pve.stars, total: Pve.totalStars(), ach: g.achievements });
      const gateAfterBoss = S.citadelGate(Math.min(10, S.thLevel() + 1));
      ok('босс: гейт Цитадели не изменился',
        gateAfterBoss && gateAfterBoss.stars === 0 && !String(gateAfterBoss.error || '').includes('Метел'));

      // повтор 3★: без алмазов
      const gemsAfterFirst3 = g.resources.gems;
      const st3 = E.startBoss();
      const res3b = {
        stars: 3, percent: 100, pvp: false, pveId: st3.level.id, th: st3.level.th,
        loot: { gold: 0, elixir: 0, dark: 0 }, levelName: 'Остров Метели'
      };
      S.applyBattleResult(res3b);
      const br3b = E.onBossBattleResult(res3b);
      await Promise.resolve();
      ok('босс: повтор 3★ не даёт алмазов и first=false',
        br3b && br3b.first === false && br3b.stars === 3 &&
        g.resources.gems === gemsAfterFirst3 && g.eventNy26.boss.attempts === 3,
        { br3b, gems: g.resources.gems });

      // обычный PvE-бой после босса не сломан
      const resNormal = {
        stars: 3, percent: 100, pvp: false, pveId: 1, th: 1,
        loot: { gold: 0, elixir: 0, dark: 0 }, levelName: 'Лагерь', regionName: 'Зелёные луга'
      };
      S.applyBattleResult(resNormal);
      const prNormal = Pve.onBattleResult(1, resNormal);
      ok('босс: обычный PvE-бой после босса работает как раньше',
        prNormal && prNormal.first === true && Pve.stars(1) === 3 &&
        g.pve.stars[1] === 3 && resNormal.gems >= 2 && !g.pve.stars[901], { prNormal, pve: g.pve });

      // аналитика: старт/финал и сугробы без PII
      const names = C.trackCalls.map((x) => x.name);
      ok('аналитика клиента: drift_clear/drift_claim/event_boss_start/event_boss_end',
        names.includes('drift_clear') && names.includes('drift_claim') &&
        names.includes('event_boss_start') && names.includes('event_boss_end') &&
        C.trackCalls.some((x) => x.name === 'event_boss_end' && x.props &&
          x.props.stars === 3 && x.props.win === 1 && x.props.attempt >= 1 && typeof x.props.th === 'number') &&
        C.trackCalls.some((x) => x.name === 'drift_clear' && x.props && typeof x.props.total === 'number'),
        names);
      ok('аналитика клиента: в props нет PII/playerId',
        C.trackCalls.every((x) => !Object.keys(x.props || {}).some((k) =>
          /name|player|token|avatar|email|ip/i.test(k))));
    }

    {
      // catchup и kill switch босса + claimable/«Забрать всё»
      const g = freshGame({ army: { knight: 1 } });
      setClientNow(T('2026-12-25T12:00:00+03:00'));
      E.ensureBaseline(g);
      for (let n = 1; n <= 25; n++) g.rewardLedger['event:ny26:door:' + n] = { at: 1, reward: { gems: 0 } };
      g.rewardLedger['event:ny26:yearbook'] = { at: 1, reward: { gems: 5 } };
      g.rewardLedger['event:ny26:snow:door'] = { at: 1, reward: { gems: 1 } };
      g.eventNy26.boss = { stars: 3, best: 100, attempts: 2, last: 1 };
      g.eventNy26.drifts = { day: '2026-12-25', cells: [[1, 1], [2, 2], [3, 3]], cleared: [], total: 10 };
      const keys = E.claimableKeys(g);
      ok('клиент: claimableKeys видят drift:10 и boss',
        keys.some((k) => k.key === 'event:ny26:drift:10') &&
        keys.some((k) => k.key === 'event:ny26:boss'), keys);
      const sum = E.readySummary(g);
      ok('клиент: readySummary суммирует новые награды',
        sum.ready >= 2 && sum.gems >= 6 && sum.bossStars === 3 &&
        sum.bossReady === true && sum.driftsTotal === 10, sum);
      const all = E.claimAllReady({ localOnly: true });
      await Promise.resolve();
      ok('клиент: «Забрать всё» забирает drift:10 и boss',
        all.ok === true && all.count >= 2 &&
        !!g.rewardLedger['event:ny26:drift:10'] && !!g.rewardLedger['event:ny26:boss'] &&
        g.resources.gems === 6, { all, gems: g.resources.gems });

      setClientNow(T('2027-01-16T12:00:00+03:00'));
      const bi = E.boss();
      ok('босс catchup: бой закрыт, карта/догон доступны',
        bi.available === false && bi.windowState === 'catchup' && bi.mapVisible === true, bi);
      const st = E.startBoss();
      ok('босс catchup: startBoss отклонён (boss_closed)',
        st.ok === false && st.error === 'boss_closed', st);
      delete g.rewardLedger['event:ny26:boss'];
      if (g.xpAwards) delete g.xpAwards['event:ny26:boss'];
      const bc = E.boss();
      ok('босс catchup: награда за 3★ готова к догону', bc.ready === true);
      const cl = await E.claimBossReward();
      ok('босс catchup: claimBossReward офлайн-фолбэк выдаёт награду',
        cl.ok === true && !!g.rewardLedger['event:ny26:boss'] &&
        g.resources.gems === 11, { cl, gems: g.resources.gems });

      setClientNow(T('2026-12-25T12:00:00+03:00'), 'disabled', false);
      const kb = E.boss();
      ok('босс kill switch: disabled', kb.available === false && kb.ready === false &&
        kb.mapVisible === false && kb.windowState === 'disabled', kb);
      const ks = E.startBoss();
      ok('босс kill switch: startBoss отклонён', ks.ok === false && ks.error === 'event_disabled', ks);

      // пустая армия
      const gNoArmy = freshGame({ army: {} });
      setClientNow(T('2026-12-25T12:00:00+03:00'));
      const stNo = E.startBoss();
      ok('босс: без войск startBoss отклонён (army)', stNo.ok === false && stNo.error === 'army', stNo);
      void gNoArmy;
    }

    /* ================================================================ */
    /* 5. SaveSchema / облако / аналитика / UI / термины                */
    /* ================================================================ */
    {
      const schemaSave = makeSave({
        name: 'ИгрокСхемаАкт01',
        eventNy26: {
          v: 1, at: Date.now(),
          base: { attacks: 0, wins: 0, pvpWins: 0, pveStars: 0, pve3: 0, buildLevels: 1, tasks: 0 },
          extraPoints: 25, shared: false, intro: false,
          drifts: { day: '2026-12-21', cells: [[1, 2], [3, 4], [5, 6]], cleared: [1], total: 10 },
          boss: { stars: 2, best: 85, attempts: 3, last: 1234 },
          junk: 1
        }
      });
      ok('save_schema: drifts/boss проходят validate', Schema.validate(schemaSave));
      const norm = Schema.normalize(schemaSave);
      ok('save_schema: drifts/boss сохраняются в normalize',
        norm.eventNy26.drifts.total === 10 && norm.eventNy26.drifts.cells.length === 3 &&
        norm.eventNy26.drifts.cleared[0] === 1 && norm.eventNy26.boss.stars === 2 &&
        norm.eventNy26.boss.attempts === 3 && !('junk' in norm.eventNy26), norm.eventNy26);
      const bad1 = clone(schemaSave);
      bad1.eventNy26.drifts.cells = [[1, 2], [3, 4], [5, 6], [7, 8]];
      ok('save_schema: >3 сугробов отклоняется', Schema.validate(bad1) === false && Schema.problem(bad1) === 'bad_event');
      const bad2 = clone(schemaSave);
      bad2.eventNy26.boss.stars = 4;
      ok('save_schema: boss.stars=4 отклоняется', Schema.validate(bad2) === false);
      const bad3 = clone(schemaSave);
      bad3.eventNy26.drifts.cleared = [0, 3];
      ok('save_schema: cleared вне 0..2 отклоняется', Schema.validate(bad3) === false);
      ok('cloud.saveProblem зеркалит проверку drifts/boss',
        cloudModule.saveProblem(bad1) === 'save_bad_event' &&
        cloudModule.saveProblem(bad2) === 'save_bad_event' &&
        cloudModule.saveProblem(schemaSave) === '');
      const oldSave = makeSave({ name: 'ИгрокСтарыйАкт01' });
      delete oldSave.eventNy26;
      const normOld = Schema.normalize(oldSave);
      ok('save_schema: старый сейв без eventNy26 не ломается', normOld && !('eventNy26' in normOld));
      const clampSave = clone(schemaSave);
      clampSave.eventNy26.drifts.cells = [[1, 2], [3, 4], [5, 6], [7, 8]];
      clampSave.eventNy26.boss.attempts = 200000;
      const normClamp = Schema.normalize(clampSave);
      ok('save_schema: normalize обрезает лишние клетки и attempts',
        normClamp.eventNy26.drifts.cells.length === 3 && normClamp.eventNy26.boss.attempts === 100000);
    }

    {
      const newEvents = ['drift_clear', 'drift_claim', 'event_boss_start', 'event_boss_end'];
      ok('аналитика: серверный словарь содержит новые события',
        newEvents.every((n) => analytics.EVENT_NAMES.has(n)));
      ok('аналитика: сервер принимает новые события без PII',
        newEvents.every((n) => !!analytics.sanitizeEvent({
          name: n, props: { th: 5, stars: 3, win: 1, attempt: 2, milestone: 10, total: 30 }
        }, Date.now())));
      const clientAnalytics = fs.readFileSync(path.join(ROOT, 'js/core/analytics.js'), 'utf8');
      ok('аналитика: клиентский словарь содержит новые события',
        newEvents.every((n) => new RegExp('\\b' + n + '\\s*:\\s*1').test(clientAnalytics)));

      const uiEvents = fs.readFileSync(path.join(ROOT, 'js/ui/events.js'), 'utf8');
      const css = fs.readFileSync(path.join(ROOT, 'css/events.css'), 'utf8');
      const village = fs.readFileSync(path.join(ROOT, 'js/village/village.js'), 'utf8');
      const battle = fs.readFileSync(path.join(ROOT, 'js/battle/battle.js'), 'utf8');
      const campaign = fs.readFileSync(path.join(ROOT, 'js/pve/campaign.js'), 'utf8');
      const stateSrc = fs.readFileSync(path.join(ROOT, 'js/core/state.js'), 'utf8');
      const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
      ok('UI: вкладка «Активности» с сугробами и боссом',
        /activities/.test(uiEvents) && /Снежные сугробы/.test(uiEvents) &&
        /Сугробы сегодня/.test(uiEvents) && /Остров Метели/.test(uiEvents) &&
        /Покоритель Метели/.test(uiEvents) && /data-ev-action="drift-go"/.test(uiEvents) &&
        /data-ev-action="boss-start"/.test(uiEvents) && /data-ev-action="boss-map"/.test(uiEvents) &&
        /openBossModal/.test(uiEvents));
      ok('UI: стили новых активностей и кнопки на карте',
        /\.ev-act-drifts/.test(css) && /\.ev-act-boss/.test(css) &&
        /\.pve-event-boss/.test(css) && /\.pve-boss-first/.test(css));
      ok('деревня: сугробы рисуются и расчищаются тапом, не трогая здания',
        /NyVillage/.test(village) && /tryClearAt/.test(village) && /drawDrift/.test(village));
      ok('стройка: хук onBuildingPlaced в State.place/move',
        (stateSrc.match(/onBuildingPlaced/g) || []).length >= 2);
      ok('бой: событие-босс обрабатывается отдельно, PvP-хук не вызывается',
        /onBossBattleResult/.test(battle) && /isEventBoss/.test(battle) &&
        /Событие-босс|событие-босс|bossEvent/.test(battle) && /В событие/.test(battle) &&
        /Повторить/.test(battle));
      ok('карта Похода: кнопка «Остров Метели» без изменения 50 уровней',
        /pve-event-boss/.test(campaign) && /event-boss/.test(campaign) && /openBossModal/.test(campaign));
      ok('index.html подключает новые модули с прежней версией',
        indexHtml.includes('js/core/ny_activities.js?v=20261218-36') &&
        indexHtml.includes('js/ui/ny_village.js?v=20261218-36') &&
        !/\?v=(?!20261218-36)/.test(indexHtml));
      ok('версия не менялась', JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8')).version === '20261218-36');

      const FORBIDDEN = [/clash/i, /supercell/i, /town\s*hall/i, /\bth\d*\b/i, /кристалл/i, /эликсир/i, /\bxp\b/i, /\bcoc\b/i];
      const FORBIDDEN_SRC = [/clash/i, /supercell/i, /town\s*hall/i, /кристалл/i, /эликсир/i, /\bcoc\b/i];
      const newFiles = [
        'server/ny_activities.js', 'js/core/ny_activities.js', 'js/ui/ny_village.js',
        'js/ui/events.js', 'css/events.css'
      ];
      let hit = null;
      for (const rel of newFiles) {
        const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
        for (const re of FORBIDDEN_SRC) {
          if (re.test(src)) { hit = rel + ':' + re; break; }
        }
        if (hit) break;
      }
      ok('нет чужих терминов/брендов в новых и изменённых файлах события', !hit, hit);
      const visible = events.CATALOG.boss.cosmetic.title + ' Покоритель Метели Снежные сугробы Остров Метели';
      ok('видимые названия без чужих терминов',
        FORBIDDEN.every((re) => !re.test(visible)));
    }
  } finally {
    if (server) {
      try { await new Promise((resolve) => server.close(resolve)); } catch (e) { /* ignore */ }
    }
    for (const d of tmpDirs) {
      try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
    if (savedEnv.disabled === undefined) delete process.env.NY_EVENT_DISABLED;
    else process.env.NY_EVENT_DISABLED = savedEnv.disabled;
    if (savedEnv.test === undefined) delete process.env.NY_EVENT_TEST;
    else process.env.NY_EVENT_TEST = savedEnv.test;
    if (savedEnv.now === undefined) delete process.env.NY_EVENT_NOW;
    else process.env.NY_EVENT_NOW = savedEnv.now;
    if (savedEnv.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedEnv.nodeEnv;
    events._resetForTests();
  }

  console.log('test_ny_activities: ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
