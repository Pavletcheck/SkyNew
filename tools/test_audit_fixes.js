#!/usr/bin/env node
/* Регрессионные тесты закрытия критических находок аудита (P0/P1/P2):
 *   P0-1 strict eventNy26/base, серверный baseline, plausibility/trust;
 *   P0-2 серверный ledger как источник истины (event/retention), forged keys;
 *   P0-3 legacy opponent в /pvp/result (доп. в test_pvp);
 *   P1-1 окно возврата (returnMeta) переживает save/put и reload;
 *   P1-3 SW не кэширует legal.html как index (доп. в test_pwa_offline);
 *   P2-1/P2-2/P2-3 applyServerSave additive, ёлка/blockPan, catchup-сугробы;
 *   P2 UI: HUD «Награды» → событие, event_disabled, вкладки/таймеры, loader.
 *
 * Запуск: node tools/test_audit_fixes.js
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const events = require('../server/events.js');
const nyAct = require('../server/ny_activities.js');
const retention = require('../server/retention.js');
const plausibility = require('../server/plausibility.js');
const cloudModule = require('../server/cloud.js');
const { CloudStore, saveProblem } = cloudModule;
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
const HOUR_MS = 3600 * 1000;

function fullBase(over) {
  return Object.assign({
    attacks: 0, wins: 0, pvpWins: 0, pveStars: 0, pve3: 0, buildLevels: 1, tasks: 0
  }, over || {});
}

function makeSave(overrides) {
  const now = T('2026-12-25T12:00:00+03:00');
  const base = {
    v: 1,
    name: 'Игрок' + (1000000000 + Math.floor(Math.random() * 9000000000)),
    nameSet: true,
    createdAt: now - 10 * DAY_MS,
    lastSeen: now,
    playerId: hex(16),
    resources: { gold: 1000, elixir: 1000, dark: 0, gems: 100 },
    xp: 0,
    xpAwards: {},
    buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 2, upTo: null, upEnd: null }],
    nextUid: 2,
    obstacles: [],
    trophies: 120,
    builders: 2,
    tutorial: 6,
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

function validEvent(over) {
  return Object.assign({
    v: 1, at: T('2026-12-25T12:00:00+03:00'),
    base: fullBase(),
    extraPoints: 0, shared: false, intro: false,
    drifts: { day: '', cells: [], cleared: [], total: 0 },
    boss: { stars: 0, best: 0, attempts: 0, last: 0 }
  }, over || {});
}

function netCtx() {
  const store = new Map();
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    localStorage: {
      getItem(k) { return store.has(k) ? store.get(k) : null; },
      setItem(k, v) { store.set(k, String(v)); },
      removeItem(k) { store.delete(k); }
    },
    navigator: { language: 'ru-RU', onLine: true },
    document: {
      readyState: 'complete', hidden: false, documentElement: { lang: 'ru' },
      body: { classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } },
      querySelector() { return null; }, getElementById() { return null; },
      addEventListener() {}, removeEventListener() {}
    },
    location: { origin: 'http://localhost', hostname: 'localhost', search: '' },
    addEventListener() {}, removeEventListener() {},
    setTimeout() { return 0; }, clearTimeout() {},
    setInterval() { return 0; }, clearInterval() {},
    requestAnimationFrame() { return 0; }
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  return ctx;
}

function loadClientEventStack(game) {
  const ctx = netCtx();
  vm.createContext(ctx);
  for (const rel of ['js/core/rewards.js', 'js/core/cosmetics.js', 'js/core/events.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }
  ctx.Sky.State = {
    game: game,
    changed() {}, scheduleSave() {},
    awardXp(amount) { game.xp = (Number(game.xp) || 0) + (Number(amount) || 0); },
    playerLevel(xp) { return xp > 0 ? 2 : 1; },
    thLevel() { return 2; }
  };
  ctx.Sky.Bus = { on() {}, emit() {} };
  return ctx;
}

function loadClientRetentionState() {
  const store = {};
  const nowRef = { value: T('2026-12-25T10:00:00+03:00') };
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    setTimeout() { return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
    performance: { now() { return nowRef.value; } },
    localStorage: {
      getItem(k) { return k in store ? store[k] : null; },
      setItem(k, v) { store[k] = String(v); },
      removeItem(k) { delete store[k]; }
    },
    document: { addEventListener() {}, getElementById() { return null; } },
    window: null
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  ctx.__nowRef = nowRef;
  vm.runInContext('Date.now = function(){ return __nowRef.value; };', ctx);
  const files = [
    'js/config.js', 'js/core/iso.js', 'js/core/bus.js', 'js/core/scenes.js',
    'js/core/names.js', 'js/core/save_schema.js', 'js/core/rewards.js',
    'js/data/buildings.js', 'js/data/traps.js', 'js/data/units.js', 'js/data/citadel.js',
    'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
    'js/pve/levels.js', 'js/core/state.js', 'js/core/cosmetics.js', 'js/core/retention.js'
  ];
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return { ctx, Sky: ctx.Sky, State: ctx.Sky.State, Retention: ctx.Sky.Retention, nowRef };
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
  const realNow = Date.now;

  try {
    /* ================================================================ */
    /* 1. P0-1: strict eventNy26, base, schema, plausibility            */
    /* ================================================================ */
    {
      ok('events strict: валидный eventNy26 с полным base проходит',
        events.validateEventState(validEvent()) === true);
      const badBaseCases = [
        ['base:{}', { base: {} }],
        ['частичный base', { base: { attacks: 0 } }],
        ['base строка', { base: 'x' }],
        ['base строка в поле', { base: fullBase({ attacks: '1' }) }],
        ['base отрицательный', { base: fullBase({ wins: -1 }) }],
        ['base NaN', { base: fullBase({ tasks: NaN }) }],
        ['base дробный', { base: fullBase({ pveStars: 1.5 }) }],
        ['нет base', { base: undefined }]
      ];
      for (const [label, patch] of badBaseCases) {
        const ev = validEvent(patch);
        if (patch.base === undefined) delete ev.base;
        ok('events strict отклоняет ' + label, events.validateEventState(ev) === false);
        const sv = makeSave({ eventNy26: ev });
        ok('cloud.saveProblem отклоняет ' + label, saveProblem(sv) === 'save_bad_event');
      }
      ok('events strict отклоняет extraPoints > 400 / < 0 / строку / дробное',
        events.validateEventState(validEvent({ extraPoints: 401 })) === false &&
        events.validateEventState(validEvent({ extraPoints: -1 })) === false &&
        events.validateEventState(validEvent({ extraPoints: '10' })) === false &&
        events.validateEventState(validEvent({ extraPoints: 1.5 })) === false &&
        events.validateEventState(validEvent({ extraPoints: 400 })) === true);
      ok('events strict отклоняет drifts.total < 0 и > разумного',
        events.validateEventState(validEvent({ drifts: { total: -1 } })) === false &&
        events.validateEventState(validEvent({ drifts: { total: nyAct.MAX_DRIFTS_TOTAL + 1 } })) === false &&
        events.validateEventState(validEvent({ drifts: { total: 30 } })) === true);
      ok('events strict отклоняет boss.stars > 3 и attempts строку',
        events.validateEventState(validEvent({ boss: { stars: 4 } })) === false &&
        events.validateEventState(validEvent({ boss: { attempts: '3' } })) === false);
      ok('events strict отклоняет shared не-boolean',
        events.validateEventState(validEvent({ shared: 'yes' })) === false);

      /* client save_schema зеркалит строгую проверку base */
      const sctx = netCtx();
      vm.createContext(sctx);
      vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/save_schema.js'), 'utf8'), sctx,
        { filename: 'js/core/save_schema.js' });
      const Schema = sctx.Sky.SaveSchema;
      const schemaBad = makeSave({ eventNy26: validEvent({ base: {} }) });
      ok('save_schema: base:{} отклоняется validate/problem',
        Schema.validate(schemaBad) === false && Schema.problem(schemaBad) === 'bad_event');
      ok('save_schema: normalize не превращает base:{} в нули (отбрасывает eventNy26)',
        Schema.normalize(schemaBad).eventNy26 === undefined);
      const schemaPartial = makeSave({ eventNy26: validEvent({ base: { attacks: 1 } }) });
      ok('save_schema: частичный base отклоняется', Schema.validate(schemaPartial) === false);
      ok('save_schema: полный base проходит',
        Schema.validate(makeSave({ eventNy26: validEvent() })) === true);
    }

    /* ------------------------------------------------------------------ */
    /* Plausibility: forged vs honest                                     */
    /* ------------------------------------------------------------------ */
    {
      const eventNow = T('2026-12-26T12:00:00+03:00');
      const honest = makeSave({
        name: 'ЧестныйСобытие',
        stats: {
          attacks: 20, wins: 10, stars: 3, lootGold: 0, lootElixir: 0,
          collected: 100, spellsUsed: 0, troopsTrained: 50, obstacles: 0,
          defenses: 0, buildersBought: 0
        },
        pve: { stars: { 1: 3 }, best: { 1: 100 }, gemStars: {}, rewarded: {}, firstGems: {} },
        buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 3, upTo: null, upEnd: null }],
        rewardLedger: {
          'daily:2026-12-26:collect': { at: eventNow - 1000, reward: { gems: 2 } },
          'login:2026-12-25:1': { at: eventNow - 2 * DAY_MS, reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 0 } },
          'login:2026-12-26:2': { at: eventNow - 1000, reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 0 } }
        },
        eventNy26: validEvent({
          at: eventNow - 1000,
          base: fullBase({ attacks: 10, wins: 5, buildLevels: 1 }),
          extraPoints: 6, shared: true, intro: true,
          drifts: { day: '2026-12-26', cells: [[1, 1], [2, 2], [3, 3]], cleared: [0], total: 2 },
          boss: { stars: 1, best: 60, attempts: 1, last: eventNow - 2000 }
        }),
        returnGift: {
          v: 1, active: true, day: '2026-12-26', lastClaimAt: eventNow - 1000,
          serverActiveAt: eventNow - 1000, base: { collected: 50, troopsTrained: 10, wins: 5 }
        },
        onboard: {
          v: 1, step: 2, startedAt: eventNow - 5000, completedAt: 0, introShown: true,
          base: { collected: 10, troopsTrained: 5, attacks: 3, wins: 2, buildLevels: 1, tasks: 0 }
        },
        dailyPrize: { v: 1, lastDay: '2026-12-26', day: 2 },
        holidayTree: { x: 5, y: 5 }
      });
      events._setNow(eventNow);
      const honestRes = plausibility.evaluateSave(honest, { nowMs: eventNow });
      ok('plausibility: честный сейв события/удержания не помечен',
        honestRes.suspicious === false && honestRes.flags.length === 0, honestRes);

      const legacy = makeSave({ name: 'ЛегасиБезПолей' });
      delete legacy.eventNy26; delete legacy.returnGift; delete legacy.onboard;
      delete legacy.giftStreak; delete legacy.dailyPrize; delete legacy.holidayTree;
      ok('plausibility: легаси без новых полей не помечен',
        plausibility.evaluateSave(legacy, { nowMs: eventNow }).suspicious === false);

      const forgeBaseEmpty = makeSave({ eventNy26: validEvent({ base: {} }) });
      ok('plausibility: base:{} помечается event_base',
        plausibility.evaluateSave(forgeBaseEmpty, { nowMs: eventNow }).flags.includes('event_base'));

      const forgeExtra = clone(honest);
      forgeExtra.eventNy26.extraPoints = 400;
      const feRes = plausibility.evaluateSave(forgeExtra, { nowMs: eventNow });
      ok('plausibility: extraPoints=400 при drifts.total=2 помечается',
        feRes.flags.includes('event_extra_points'), feRes);

      const forgeDrift = clone(legacy);
      forgeDrift.eventNy26 = validEvent({
        at: T('2026-12-21T12:00:00+03:00'),
        drifts: { day: '2026-12-21', cells: [], cleared: [], total: 30 }
      });
      const fdRes = plausibility.evaluateSave(forgeDrift, { nowMs: T('2026-12-21T12:00:00+03:00') });
      ok('plausibility: drifts.total=30 на 2-й день помечается event_drifts_spike',
        fdRes.flags.includes('event_drifts_spike'), fdRes);

      const forgeBoss = clone(legacy);
      forgeBoss.eventNy26 = validEvent({
        at: T('2026-12-21T12:00:00+03:00'),
        boss: { stars: 3, best: 100, attempts: 1, last: T('2026-12-21T12:00:00+03:00') }
      });
      const fbRes = plausibility.evaluateSave(forgeBoss, { nowMs: T('2026-12-17T12:00:00+03:00') });
      ok('plausibility: boss.stars=3 до старта босса помечается event_boss',
        fbRes.flags.includes('event_boss'), fbRes);

      const forgeShared = clone(legacy);
      forgeShared.eventNy26 = validEvent({
        at: T('2026-12-17T12:00:00+03:00'), shared: true
      });
      const fsRes = plausibility.evaluateSave(forgeShared, { nowMs: T('2026-12-17T12:00:00+03:00') });
      ok('plausibility: shared=true вне окна события помечается event_shared',
        fsRes.flags.includes('event_shared'), fsRes);

      const forgeLedger = clone(legacy);
      forgeLedger.rewardLedger = {
        'streak:2099-01-01:6': { at: 1, reward: { gems: 5 } },
        'event:ny26:door:99': { at: 1, reward: { gems: 1 } },
        'onboard:9': { at: 1, reward: { gems: 1 } }
      };
      const flRes = plausibility.evaluateSave(forgeLedger, { nowMs: eventNow });
      ok('plausibility: будущие/невалидные ключи rewardLedger помечаются',
        flRes.flags.includes('reward_ledger_future') && flRes.flags.includes('reward_ledger_bad'),
        flRes);

      const forgeRet = clone(legacy);
      forgeRet.returnGift = {
        v: 1, active: true, day: '', lastClaimAt: 0, serverActiveAt: 0,
        base: { collected: 999999, troopsTrained: 0, wins: 0 }
      };
      forgeRet.onboard = {
        v: 1, step: 2, startedAt: eventNow, completedAt: eventNow, introShown: false,
        base: { collected: 0, troopsTrained: 0, attacks: 0, wins: 0, buildLevels: 50, tasks: 0 }
      };
      forgeRet.holidayTree = { x: 99, y: 0 };
      const frRes = plausibility.evaluateSave(forgeRet, { nowMs: eventNow });
      ok('plausibility: битые returnGift/onboard/holidayTree помечаются',
        frRes.flags.includes('return_gift') && frRes.flags.includes('onboard') &&
        frRes.flags.includes('holiday_tree'), frRes);
    }

    /* ------------------------------------------------------------------ */
    /* Серверный baseline: cloud.put сохраняет/фиксирует, не принимает    */
    /* ------------------------------------------------------------------ */
    {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-audit-baseline-'));
      const fakeNow = T('2026-12-26T12:00:00+03:00');
      events._setNow(fakeNow);
      const cloud = new CloudStore({ dir, now: () => fakeNow, reconcileMs: 0 });
      const player = 'web:' + hex(16);
      const p1 = makeSave({
        name: 'БазаТест1',
        stats: { attacks: 10, wins: 4, stars: 0, lootGold: 0, lootElixir: 0, collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0, defenses: 0, buildersBought: 0 },
        buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 4, upTo: null, upEnd: null }]
      });
      delete p1.eventNy26;
      const put1 = cloud.put(player, 0, p1);
      ok('baseline: первый put в окне события принимается', put1.ok === true && put1.rev === 1, put1);
      const got1 = cloud.get(player).save;
      ok('baseline: сервер создал снимок по своим часам (base/at)',
        got1.eventNy26 && got1.eventNy26.base.attacks === 10 &&
        got1.eventNy26.base.buildLevels === 4 && got1.eventNy26.at === fakeNow,
        got1.eventNy26);

      const p2 = clone(got1);
      p2.stats.attacks = 20;
      p2.eventNy26.base = fullBase({ attacks: 0, wins: 0, buildLevels: 1, tasks: 0 });
      const put2 = cloud.put(player, 1, p2);
      ok('baseline: изменённый base не принимается как новый baseline',
        put2.ok === true, put2);
      const rec2 = cloud._read(player);
      ok('baseline: сохранён серверный baseline, попытка помечена trust',
        rec2.save.eventNy26.base.attacks === 10 &&
        rec2.trust && rec2.trust.suspicious === true &&
        rec2.trust.flags.includes('event_baseline_changed'),
        { base: rec2.save.eventNy26.base, trust: rec2.trust });

      const p3 = clone(rec2.save);
      p3.stats.attacks = 22;
      const put3 = cloud.put(player, 2, p3);
      const rec3 = cloud._read(player);
      ok('baseline: исправленный сейв с тем же baseline снимает trust',
        put3.ok === true && !rec3.trust && rec3.save.eventNy26.base.attacks === 10,
        { put3, trust: rec3.trust });

      const bad = clone(rec3.save);
      bad.eventNy26.base = {};
      const badPut = cloud.put(player, 3, bad);
      ok('baseline: base:{} отклоняется cloud.put (save_bad_event)',
        badPut.ok === false && badPut.error === 'save_bad_event', badPut);

      /* При отсутствии серверного baseline снимок берётся из текущего сейва */
      const p2player = 'web:' + hex(16);
      const freshWithEvent = makeSave({
        name: 'БазаТест2',
        stats: { attacks: 7, wins: 2, stars: 0, lootGold: 0, lootElixir: 0, collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0, defenses: 0, buildersBought: 0 },
        eventNy26: validEvent({ base: fullBase({ attacks: 0 }), at: fakeNow })
      });
      const putFresh = cloud.put(p2player, 0, freshWithEvent);
      const recFresh = cloud._read(p2player);
      ok('baseline: без прежнего baseline сервер фиксирует снимок сам',
        putFresh.ok === true && recFresh.save.eventNy26.base.attacks === 7 &&
        !recFresh.trust, recFresh.trust);

      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }

    /* ================================================================ */
    /* 2. HTTP-сервер: claim/trust, forged ledger, retention returnMeta */
    /* ================================================================ */
    let fakeNow = T('2026-12-21T12:00:00+03:00');
    Date.now = () => fakeNow;
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-audit-http-'));
    const config = {
      VK_APP_ID: '51234567', VK_APP_SECRET: 'test-secret-audit-0123456789',
      PUBLIC_URL: 'https://pay.example.test', PORT: '0', DATA_DIR: dataDir,
      ALLOWED_ORIGINS: '*'
    };
    let server = createPaymentsServer(config);
    let baseUrl = '';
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
      return { status: res.status, json, text };
    }
    function postJson(urlPath, body, extraHeaders) {
      return req(urlPath, {
        method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json' }, extraHeaders || {}),
        body: JSON.stringify(body)
      });
    }
    async function newPlayer(save) {
      const player = 'web:' + hex(16);
      const token = hex(32);
      const auth = { player, token };
      const reg = await postJson('/save/register', auth);
      if (!reg.json || !reg.json.ok) throw new Error('register failed');
      const put = await postJson('/save/put', Object.assign({ rev: 0, save }, auth));
      if (!put.json || !put.json.ok) throw new Error('initial put failed: ' + JSON.stringify(put.json));
      return {
        player, token, auth, rev: put.json.rev,
        async get() { return postJson('/save/get', auth); },
        async put(s) {
          const rr = await postJson('/save/put', Object.assign({ rev: this.rev, save: s }, auth));
          if (rr.json && rr.json.ok) this.rev = rr.json.rev;
          return rr;
        },
        async putMutate(fn) {
          const g = await this.get();
          const s = g.json.save;
          fn(s);
          return this.put(s);
        },
        async claim(body) {
          const rr = await postJson('/economy/claim', Object.assign({}, auth, body));
          if (rr.json && rr.json.ok && Number.isFinite(Number(rr.json.rev)) && !rr.json.already) this.rev = rr.json.rev;
          return rr;
        }
      };
    }

    try {
      /* ---------- P0-1/P0-2: поддельный rewardLedger не даёт already/наград ---------- */
      fakeNow = T('2026-12-19T12:00:00+03:00');
      events._setNow(fakeNow);
      {
        const p = await newPlayer(makeSave({
          name: 'ФейкЛеджер1',
          resources: { gold: 1000, elixir: 1000, dark: 0, gems: 100 },
          rewardLedger: {
            'event:ny26:door:2': { at: fakeNow, reward: { gems: 1, xp: 20 } },
            'event:ny26:door:3': { at: fakeNow, reward: { gems: 2, xp: 20 } },
            'streak:2026-12-18:1': { at: T('2026-12-18T10:00:00+03:00'), reward: { gems: 1, xp: 5 } }
          }
        }));
        const trustRec = server.cloud._read(p.player).trust;
        ok('forged ledger (валидные по форме ключи) не помечается автоматически', !trustRec, trustRec);

        let r = await p.claim({ key: 'event:ny26:door:2' });
        ok('поддельный event-ключ (доступная дверь): не already, выдача по условию',
          r.status === 200 && r.json.ok === true && r.json.already === false &&
          r.json.reward.gems === events.doors[1].reward.gems, r.json);
        let g = await p.get();
        ok('после выдачи по условию алмазов ровно +1 (локальный ledger не удвоил)',
          g.json.save.resources.gems === 101, g.json.save.resources.gems);

        r = await p.claim({ key: 'event:ny26:door:3' });
        ok('поддельный будущий event-ключ отклонён по дате (не already)',
          r.status === 403 && r.json.error === 'not_eligible' && r.json.reason === 'door_future', r.json);

        r = await p.claim({ key: 'streak:2026-12-20:6' });
        ok('старый ключ streak больше не поддерживается (не already)',
          r.status === 400 && r.json.ok === false && !r.json.already && r.json.error === 'bad_key', r.json);

        const loginToday = retention.dayKeyOf(retention.serverNow());
        r = await p.claim({ key: 'login:' + loginToday + ':1' });
        ok('честный daily login сегодня: сервер ведёт день 1 с серверного ledger',
          r.status === 200 && r.json.ok === true && r.json.already === false &&
          r.json.reward.gems === 1, r.json);

        /* onboard: поддельные onboard:1..6 не считаются историей сервера */
        const pOb = await newPlayer(makeSave({
          name: 'ФейкОнборд1',
          stats: { attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0, collected: 300, spellsUsed: 0, troopsTrained: 10, obstacles: 0, defenses: 0, buildersBought: 0 },
          rewardLedger: {
            'onboard:1': { at: fakeNow, reward: { gems: 4 } },
            'onboard:2': { at: fakeNow, reward: { gems: 4 } },
            'onboard:3': { at: fakeNow, reward: { gems: 4 } },
            'onboard:4': { at: fakeNow, reward: { gems: 5 } },
            'onboard:5': { at: fakeNow, reward: { gems: 5 } },
            'onboard:6': { at: fakeNow, reward: { gems: 5 } }
          }
        }));
        await pOb.putMutate((s) => {
          s.onboard = {
            v: 1, step: 1, startedAt: fakeNow, completedAt: 0, introShown: false,
            base: { collected: 0, troopsTrained: 0, attacks: 0, wins: 0, buildLevels: 1, tasks: 0 }
          };
        });
        let ro = await pOb.claim({ key: 'onboard:2' });
        ok('поддельные onboard:1..6 не дают пройти шаг 2 (нет серверного onboard:1)',
          ro.status === 403 && ro.json.error === 'not_eligible' && ro.json.reason === 'step', ro.json);

        const pOb2 = await newPlayer(makeSave({
          name: 'ФейкОнборд2',
          stats: { attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0, collected: 300, spellsUsed: 0, troopsTrained: 10, obstacles: 0, defenses: 0, buildersBought: 0 },
          rewardLedger: { 'onboard:1': { at: fakeNow, reward: { gems: 4 } } }
        }));
        await pOb2.putMutate((s) => {
          s.onboard = {
            v: 1, step: 0, startedAt: fakeNow, completedAt: 0, introShown: false,
            base: { collected: 0, troopsTrained: 0, attacks: 0, wins: 0, buildLevels: 1, tasks: 0 }
          };
        });
        ro = await pOb2.claim({ key: 'onboard:1' });
        ok('поддельный onboard:1 не даёт already — сервер выдаёт шаг 1 по условиям',
          ro.status === 200 && ro.json.ok === true && ro.json.already === false &&
          ro.json.reward.gems === retention.ONBOARD_STEPS[0].reward.gems, ro.json);

        /* поддельные будущие/невалидные ключи → trust.suspicious → claim 403 flagged */
        const pBad = await newPlayer(makeSave({
          name: 'ФейкКлючи1',
          rewardLedger: {
            'streak:2099-01-01:6': { at: fakeNow, reward: { gems: 5 } },
            'event:ny26:door:99': { at: fakeNow, reward: { gems: 1 } }
          }
        }));
        const recBad = server.cloud._read(pBad.player);
        ok('будущие/невалидные ключи помечают запись trust.suspicious',
          !!(recBad.trust && recBad.trust.suspicious &&
            recBad.trust.flags.includes('reward_ledger_future') &&
            recBad.trust.flags.includes('reward_ledger_bad')), recBad.trust);
        r = await pBad.claim({ key: 'event:ny26:door:1' });
        ok('помеченная запись не получает награду (403 flagged)',
          r.status === 403 && r.json.error === 'flagged', r.json);
      }

      /* ---------- доверие к eventNy26 additive через HTTP ---------- */
      {
        const pExtra = await newPlayer(makeSave({
          name: 'ЧитЭкстра0001',
          eventNy26: validEvent({
            at: fakeNow,
            drifts: { day: '', cells: [], cleared: [], total: 30 },
            extraPoints: 400
          })
        }));
        let rec = server.cloud._read(pExtra.player);
        ok('extraPoints=400 помечается event_extra_points',
          !!(rec.trust && rec.trust.flags.includes('event_extra_points')), rec.trust);
        let r = await pExtra.claim({ key: 'event:ny26:door:1' });
        ok('claim с поддельным extraPoints → 403 flagged', r.status === 403 && r.json.error === 'flagged', r.json);

        const pDriftCheat = await newPlayer(makeSave({
          name: 'ЧитСугробы001',
          eventNy26: validEvent({
            at: fakeNow,
            drifts: { day: '2026-12-21', cells: [], cleared: [], total: 30 }
          })
        }));
        rec = server.cloud._read(pDriftCheat.player);
        ok('drifts.total=30 на 21.12 помечается event_drifts_spike',
          !!(rec.trust && rec.trust.flags.includes('event_drifts_spike')), rec.trust);
        r = await pDriftCheat.claim({ key: 'event:ny26:door:1' });
        ok('claim с поддельным drifts.total → 403 flagged', r.status === 403 && r.json.error === 'flagged', r.json);

        fakeNow = T('2026-12-17T12:00:00+03:00');
        events._setNow(fakeNow);
        const pBossCheat = await newPlayer(makeSave({
          name: 'ЧитБосс000001',
          eventNy26: validEvent({
            at: fakeNow,
            boss: { stars: 3, best: 100, attempts: 1, last: fakeNow }
          })
        }));
        rec = server.cloud._read(pBossCheat.player);
        ok('boss.stars=3 до старта босса помечается event_boss',
          !!(rec.trust && rec.trust.flags.includes('event_boss')), rec.trust);

        const pSharedCheat = await newPlayer(makeSave({
          name: 'ЧитШаринг0001',
          eventNy26: validEvent({ at: fakeNow, shared: true })
        }));
        rec = server.cloud._read(pSharedCheat.player);
        ok('shared=true вне окна события помечается event_shared',
          !!(rec.trust && rec.trust.flags.includes('event_shared')), rec.trust);

        fakeNow = T('2026-12-18T12:00:00+03:00');
        events._setNow(fakeNow);
        r = await pBossCheat.claim({ key: 'event:ny26:door:1' });
        ok('claim с поддельным boss.stars → 403 flagged', r.status === 403 && r.json.error === 'flagged', r.json);
        r = await pSharedCheat.claim({ key: 'event:ny26:door:1' });
        ok('claim с поддельным shared вне окна отклонён (flagged/not_eligible)',
          r.status >= 400 && r.json.ok === false &&
          (r.json.error === 'flagged' || r.json.error === 'not_eligible'),
          { r: r.json, trust: server.cloud._read(pSharedCheat.player).trust });
        const gShared = await pSharedCheat.get();
        ok('поддельный shared не начислил награду', gShared.json.save.resources.gems === 100);
        fakeNow = T('2026-12-21T12:00:00+03:00');
        events._setNow(fakeNow);
      }

      /* ---------- P0-2: dailyPrizeAlready/onboardClaims/validate ---------- */
      {
        const saveFake = makeSave({
          rewardLedger: {
            'login:2026-12-20:1': { at: fakeNow, reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 0 } },
            'onboard:1': { at: fakeNow, reward: { gems: 4 } }
          }
        });
        const dpSpec = { ok: true, kind: 'daily_prize', key: 'login:2026-12-20:1', reward: { gems: 1 } };
        ok('dailyPrizeAlready игнорирует локальный save.rewardLedger',
          retention.dailyPrizeAlready(dpSpec, saveFake, null) === null);
        ok('onboardClaims игнорирует локальный save.rewardLedger',
          Object.keys(retention.onboardClaims(saveFake, null)).length === 0);
        const recLedger = {
          economy: {
            ledger: {
              'login:2026-12-20:1': { at: T('2026-12-20T10:00:00+03:00'), reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 0 } },
              'login:2099-01-01:2': { at: T('2026-12-20T10:00:00+03:00'), reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 0 } },
              'onboard:1': { at: T('2026-12-20T10:00:00+03:00'), reward: { gems: 4 } }
            }
          }
        };
        const parsedDp = retention.dailyPrizeAlready(dpSpec, makeSave(), recLedger);
        ok('dailyPrizeAlready: читает серверный ledger', !!parsedDp && parsedDp.gems === 1, parsedDp);
        const obClaims = retention.onboardClaims(makeSave(), recLedger);
        ok('onboardClaims: читает только серверный ledger', obClaims[1] === true && !obClaims[2], obClaims);

        ok('validateSaveFields: согласованность новых полей',
          retention.validateSaveFields({ giftStreak: { v: 1, lastDay: '', day: 2 } }) === 'save_bad_gift_streak' &&
          retention.validateSaveFields({ returnGift: { v: 1, active: true, day: '', lastClaimAt: 0 } }) === 'save_bad_return_gift' &&
          retention.validateSaveFields({ onboard: { v: 1, step: 2, startedAt: 1, completedAt: 5 } }) === 'save_bad_onboard' &&
          retention.validateSaveFields({ onboard: { v: 1, step: 1, startedAt: 1, completedAt: 0, base: { collected: 0 } } }) === 'save_bad_onboard',
          'bad fields accepted');
      }

      /* ---------- P1-1: returnMeta переживает put/reload, claim/expiry/cooldown ---------- */
      {
        fakeNow = T('2026-12-25T10:00:00+03:00');
        events._setNow(fakeNow);
        const p = await newPlayer(makeSave({ name: 'ВозвратТест01' }));
        let rec = server.cloud._read(p.player);
        rec.updated_at = new Date(fakeNow - 4 * DAY_MS).toISOString();
        server.cloud._write(p.player, rec);

        let g = await p.get();
        ok('P1-1: /save/get отдаёт returnMeta окна возврата (4 дня отсутствия)',
          g.json.returnMeta && g.json.returnMeta.absentMs >= 3 * DAY_MS &&
          g.json.returnMeta.claimedAt === 0, g.json.returnMeta);
        const meta = server.cloud.peekMeta(p.player);
        ok('P1-1: peekMeta тоже содержит returnMeta', !!meta && !!meta.returnMeta &&
          meta.returnMeta.absentMs >= 3 * DAY_MS, meta && meta.returnMeta);

        // Игрок что-то сохраняет (put), не забирая подарок.
        const s = clone(g.json.save);
        s.lastSeen = fakeNow;
        let put = await p.put(s);
        ok('P1-1: put фиксирует returnMeta и не теряет окно',
          put.status === 200 && put.json.ok === true &&
          put.json.returnMeta && put.json.returnMeta.absentMs >= 3 * DAY_MS &&
          put.json.returnMeta.claimedAt === 0, put.json);

        // Новый клиент/перезагрузка: /save/get снова отдаёт окно возврата.
        const todayKey = retention.dayKeyOf(fakeNow);
        g = await p.get();
        ok('P1-1: после save/put и reload окно возврата всё ещё активно',
          g.json.returnMeta && g.json.returnMeta.absentMs >= 3 * DAY_MS &&
          g.json.returnMeta.claimedAt === 0 &&
          (fakeNow - g.json.returnMeta.at) <= 7 * DAY_MS, g.json.returnMeta);

        const cl = await p.claim({ key: 'return:gift:' + todayKey });
        ok('P1-1: подарок возвращения забирается (1 алмаз, 15 опыта, щит 4ч)',
          cl.status === 200 && cl.json.ok === true && cl.json.already === false &&
          cl.json.reward.gems === 1 && cl.json.reward.xp === 15 &&
          cl.json.save.returnGift.active === true &&
          cl.json.save.shieldUntil === fakeNow + 4 * HOUR_MS, cl.json);
        rec = server.cloud._read(p.player);
        ok('P1-1: после claim returnMeta.claimedAt обновлён',
          rec.returnMeta && rec.returnMeta.claimedAt === fakeNow, rec.returnMeta);
        g = await p.get();
        ok('P1-1: после claim окно помечено claimedAt',
          g.json.returnMeta && g.json.returnMeta.claimedAt === fakeNow, g.json.returnMeta);
        const gemsAfter = g.json.save.resources.gems;
        const cl2 = await p.claim({ key: 'return:gift:' + todayKey });
        ok('P1-1: повторный claim подарка — already без начисления',
          cl2.status === 200 && cl2.json.already === true, cl2.json);
        g = await p.get();
        ok('P1-1: алмазы не удвоились', g.json.save.resources.gems === gemsAfter);

        // 30-дневный кулдаун: новая тишина 4 дня через 20 дней после claim.
        fakeNow += 20 * DAY_MS;
        rec = server.cloud._read(p.player);
        rec.updated_at = new Date(fakeNow - 4 * DAY_MS).toISOString();
        server.cloud._write(p.player, rec);
        const g20 = await p.putMutate((sv) => { sv.lastSeen = fakeNow; });
        void g20;
        const clCool = await p.claim({ key: 'return:gift:' + retention.dayKeyOf(fakeNow) });
        ok('P1-1: 30-дневный кулдаун соблюдается (20 дней → 403 cooldown)',
          clCool.status === 403 && clCool.json.error === 'not_eligible' &&
          clCool.json.reason === 'cooldown', clCool.json);

        // Истечение 7-дневного окна: окно не продлевается задним числом.
        fakeNow = T('2027-01-20T10:00:00+03:00');
        const pExp = await newPlayer(makeSave({ name: 'ВозвратИстёк1' }));
        rec = server.cloud._read(pExp.player);
        rec.updated_at = new Date(fakeNow - 4 * DAY_MS).toISOString();
        server.cloud._write(pExp.player, rec);
        await pExp.putMutate((sv) => { sv.lastSeen = fakeNow; });
        rec = server.cloud._read(pExp.player);
        const metaAt = rec.returnMeta && rec.returnMeta.at;
        ok('P1-1 (expiry): окно зафиксировано на возврате', metaAt === fakeNow, rec.returnMeta);
        fakeNow += 1 * DAY_MS;
        await pExp.putMutate((sv) => { sv.lastSeen = fakeNow; }); // активность внутри окна
        fakeNow += 8 * DAY_MS;
        const gExp = await pExp.get();
        ok('P1-1 (expiry): истёкшее окно не продлевается при get',
          gExp.json.returnMeta && gExp.json.returnMeta.at === metaAt &&
          fakeNow - gExp.json.returnMeta.at > 7 * DAY_MS, gExp.json.returnMeta);
        const clExp = await pExp.claim({ key: 'return:gift:' + retention.dayKeyOf(fakeNow) });
        ok('P1-1 (expiry): после 7 дней подарок недоступен (expired)',
          clExp.status === 403 && clExp.json.error === 'not_eligible' &&
          clExp.json.reason === 'expired', clExp.json);
      }
    } finally {
      if (server) await new Promise((resolve) => server.close(resolve));
      events._resetForTests();
      Date.now = realNow;
      try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }

    /* ================================================================ */
    /* 3. Клиент: P1-1 returnInfo с returnMeta, P2-1 applyServerSave    */
    /* ================================================================ */
    {
      const c = loadClientRetentionState();
      const S = c.State;
      const R = c.Retention;
      const now = T('2026-12-25T10:00:00+03:00');
      c.nowRef.value = now;
      S.newGame();
      const g = S.game;
      g.tutorial = 6;
      g.lastSeen = now;
      g.returnGift.serverActiveAt = now; // локальная метка свежая (после put/updated_at)
      c.Sky.Cloud = {
        serverActivityAt: now,
        returnMeta: { at: now - 1000, absentMs: 4 * DAY_MS, claimedAt: 0, dayKey: '2026-12-25' }
      };
      let info = R.returnInfo(now);
      ok('P1-1 client: server returnMeta сохраняет видимость подарка после reload',
        info.canClaim === true && info.visible === true && info.absentDays >= 4, info);

      c.Sky.Cloud.returnMeta = { at: now - 1000, absentMs: 4 * DAY_MS, claimedAt: now, dayKey: '2026-12-25' };
      info = R.returnInfo(now);
      ok('P1-1 client: после claim (claimedAt) подарок не предлагается',
        info.canClaim === false && info.giftClaimedToday === true, info);

      c.Sky.Cloud.returnMeta = { at: now - 8 * DAY_MS, absentMs: 4 * DAY_MS, claimedAt: 0, dayKey: '2026-12-17' };
      info = R.returnInfo(now);
      ok('P1-1 client: истёкшее окно скрыто', info.canClaim === false && info.visible === false, info);

      c.Sky.Cloud.returnMeta = { at: now - 1000, absentMs: 4 * DAY_MS, claimedAt: 0, dayKey: '2026-12-25' };
      g.returnGift.lastClaimAt = now - 20 * DAY_MS;
      info = R.returnInfo(now);
      ok('P1-1 client: 30-дневный кулдаун блокирует подарок',
        info.canClaim === false && info.cooldownLeftMs > 0, info);
      g.returnGift.lastClaimAt = now - 31 * DAY_MS;
      info = R.returnInfo(now);
      ok('P1-1 client: после 30 дней подарок снова доступен', info.canClaim === true, info);
    }

    {
      /* P2-1: applyServerSave переносит additive-поля, включая holidayTree/dailyPrize */
      let fetchImpl = null;
      const calls = [];
      const stateGame = {
        resources: { gold: 0, elixir: 0, dark: 0, gems: 0 }, xp: 0,
        rewardLedger: {}, xpAwards: {}, achievements: {},
        daily: { day: '', week: '', tasks: {}, weekly: {} },
        dailyOrder: { day: '', id: null, base: 0, claimed: false }
      };
      const cloud = {
        enabled: true, mode: 'web', rev: 1, offline: false, conflict: false,
        authPayload() { return { player: 'web:' + 'a'.repeat(32), token: 'b'.repeat(64) }; },
        flush() { return Promise.resolve({ ok: true }); }
      };
      const ctx = {
        console: { log() {}, warn() {}, error() {}, info() {} },
        setTimeout, clearTimeout,
        fetch(url, init) {
          const body = init && init.body ? JSON.parse(init.body) : null;
          calls.push({ url, body });
          return Promise.resolve({
            status: 200,
            json: () => Promise.resolve(fetchImpl())
          });
        },
        window: null
      };
      ctx.window = ctx;
      ctx.Sky = {
        Config: { PAYMENTS: { url: 'http://server.test' } },
        Bus: { on() { return function () {}; }, emit() {} },
        Cloud: cloud,
        State: {
          game: stateGame, changed() {}, scheduleSave() {},
          playerLevel() { return 1; }
        },
        Rewards: { grantOnce() { return { ok: true }; } }
      };
      vm.createContext(ctx);
      vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/economy.js'), 'utf8'), ctx,
        { filename: 'js/core/economy.js' });
      const CE = ctx.Sky.Economy;
      fetchImpl = () => ({
        ok: true, already: false, key: 'level:2', reward: { gems: 2 }, rev: 2,
        save: {
          resources: { gold: 1, elixir: 2, dark: 3, gems: 50 },
          xp: 100, rewardLedger: {}, xpAwards: {}, achievements: {},
          holidayTree: { x: 7, y: 8 },
          eventNy26: validEvent(),
          returnGift: { v: 1, active: true, day: '2026-12-25', lastClaimAt: 1, serverActiveAt: 1, base: { collected: 0, troopsTrained: 0, wins: 0 } },
          onboard: { v: 1, step: 1, startedAt: 1, completedAt: 0, introShown: false, base: { collected: 0, troopsTrained: 0, attacks: 0, wins: 0, buildLevels: 1, tasks: 0 } },
          dailyPrize: { v: 1, lastDay: '2026-12-25', day: 2 }
        }
      });
      await CE.claim('level', 2);
      ok('P2-1: applyServerSave переносит holidayTree/additive/dailyPrize',
        stateGame.holidayTree && stateGame.holidayTree.x === 7 && stateGame.holidayTree.y === 8 &&
        !!stateGame.eventNy26 && stateGame.returnGift && stateGame.returnGift.active === true &&
        stateGame.onboard && stateGame.onboard.step === 1 &&
        stateGame.dailyPrize && stateGame.dailyPrize.day === 2 &&
        stateGame.dailyPrize.lastDay === '2026-12-25' &&
        stateGame.resources.gems === 50,
        { ht: stateGame.holidayTree, dp: stateGame.dailyPrize, gems: stateGame.resources.gems });
    }

    {
      /* P2: event_disabled вместо event_ended при disabled/нет конфига */
      const save = makeSave({ name: 'КлиентКилл' });
      const c = loadClientEventStack(save);
      const E = c.Sky.Events;
      const now = T('2026-12-21T12:00:00+03:00');
      E._setStateForTests({ id: 'ny2026', enabled: false, phase: 'disabled', now, dayKey: '2026-12-21' }, Date.now());
      let r = await E.claimDoor(1);
      ok('client disabled: claimDoor → event_disabled', r.ok === false && r.error === 'event_disabled', r);
      r = await E.claimTier(1);
      ok('client disabled: claimTier → event_disabled', r.ok === false && r.error === 'event_disabled', r);
      E._setStateForTests({ id: 'ny2026', enabled: true, phase: 'upcoming', now: T('2026-12-17T12:00:00+03:00') }, Date.now());
      r = await E.claimDoor(1);
      ok('client upcoming: claimDoor → event_upcoming', r.ok === false && r.error === 'event_upcoming', r);
      E._setStateForTests({ id: 'ny2026', enabled: true, phase: 'ended', now: T('2027-01-20T12:00:00+03:00') }, Date.now());
      r = await E.claimDoor(1);
      ok('client ended: claimDoor → event_ended', r.ok === false && r.error === 'event_ended', r);
    }

    {
      /* Честный офлайн-клейм + клиентская синхронизация не дублируется:
         локальный ledger исключает ключ из claimableKeys/claimAll. */
      const save = makeSave({ name: 'ОфлайнСинк1', rewardLedger: {} });
      const c = loadClientEventStack(save);
      const E = c.Sky.Events;
      const now = T('2026-12-21T12:00:00+03:00');
      E._setStateForTests({
        id: 'ny2026', enabled: true, phase: 'active', now, dayKey: '2026-12-21',
        startsAt: events.STARTS_AT, endsAt: events.ENDS_AT, catchupEndsAt: events.CATCHUP_ENDS_AT
      }, Date.now());
      const gemsBefore = save.resources.gems;
      const claimed = await E.claimDoor(2);
      ok('offline claim: дверь 2 начислена локально один раз',
        claimed.ok === true && claimed.already === false && claimed.offline === true &&
        save.resources.gems === gemsBefore + events.doors[1].reward.gems &&
        !!save.rewardLedger['event:ny26:door:2'], claimed);
      const claimable = E.claimableKeys(save);
      ok('offline→sync: уже полученная локально дверь не попадает в claimableKeys',
        !claimable.some((x) => x.key === 'event:ny26:door:2'), claimable.map((x) => x.key));
      const again = await E.claimDoor(2);
      ok('offline→sync: повторный клиентский claim — already без второго начисления',
        again.ok === true && again.already === true &&
        save.resources.gems === gemsBefore + events.doors[1].reward.gems, again);
    }

    /* ================================================================ */
    /* 4. P2 UI / таймеры / документация (статические/поведенческие)    */
    /* ================================================================ */
    {
      const hud = fs.readFileSync(path.join(ROOT, 'js/ui/hud.js'), 'utf8');
      ok('P2 HUD: ёлочка сезона отдельно от «Наград», открывает окно события',
        /data-hud-season/.test(hud) && /data-season-badge/.test(hud) &&
        /ICON\('tree'\)/.test(hud) && /UI\.openEvent\('doors',\s*\{\s*from:\s*'hud-tree'\s*\}\)/.test(hud) &&
        /seasonStatus\(\)/.test(hud) &&
        !/target\s*=\s*'now'/.test(hud) && !/eventN/.test(hud) &&
        /has-reward/.test(hud) && /data-season-badge/.test(hud));
      ok('P2 HUD: награды события больше не считаются в кнопке «Награды»',
        /Сезон и событие живут в отдельном окне ёлочки/.test(hud) &&
        /let target = 'rewards'/.test(hud) &&
        !/событие:\s*' \+ eventN/.test(hud) &&
        /total: council \+ achievements \+ orderReady/.test(hud));

      const uiEvents = fs.readFileSync(path.join(ROOT, 'js/ui/events.js'), 'utf8');
      ok('P2 UI окна сезона: сводка, сезонная вкладка и выбор косметики',
        /data-ev-sec="overview"/.test(uiEvents) && /data-ev-sec="season"/.test(uiEvents) &&
        /data-ev-action="season-select"/.test(uiEvents) && /label: 'Сезон'/.test(uiEvents) &&
        /normalizeTab/.test(uiEvents) && /'season'/.test(uiEvents) &&
        /selectSeasonTitle/.test(uiEvents) && /afterAction\(\);/.test(uiEvents));
      ok('P2 UI окна сезона: карточка события убрана из хаба «Награды»',
        !/eventCardHTML|seasonCardHTML|pg-event|pg-season/.test(
          fs.readFileSync(path.join(ROOT, 'js/ui/progress_panel.js'), 'utf8')) &&
        !/pg-event|pg-season/.test(fs.readFileSync(path.join(ROOT, 'css/events.css'), 'utf8')) &&
        !/pg-season/.test(fs.readFileSync(path.join(ROOT, 'css/progress.css'), 'utf8')));
      ok('P2 UI события: ARIA вкладок и клавиатура (стрелки/Home/End)',
        /role="tabpanel"/.test(uiEvents) && /aria-controls="ev-panel"/.test(uiEvents) &&
        /aria-labelledby="ev-tab-/.test(uiEvents) && /tabindex="' \+ \(on \? '0' : '-1'\)/.test(uiEvents) &&
        /onBodyKeydown/.test(uiEvents) && /ArrowRight/.test(uiEvents) &&
        /ArrowLeft/.test(uiEvents) && /key === 'Home'/.test(uiEvents) && /key === 'End'/.test(uiEvents));
      ok('P2 UI события: таймер intro очищается (clearInterval/stopIntroTimer)',
        /stopIntroTimer/.test(uiEvents) && /clearInterval\(introTimer\)/.test(uiEvents) &&
        /stopIntroTimer\(\);/.test(uiEvents));

      const prof = fs.readFileSync(path.join(ROOT, 'js/ui/profile.js'), 'utf8');
      ok('P2 profile: nameOfferTimer ограничен и очищается',
        /stopNameOfferTimer/.test(prof) && /clearInterval\(nameOfferTimer\)/.test(prof) &&
        /nameOfferTicks\s*>=\s*80/.test(prof));

      const airship = fs.readFileSync(path.join(ROOT, 'js/ui/airship.js'), 'utf8');
      ok('P2 airship: fail-closed без конфига события и приветствие 31.12–01.01',
        /if \(!E\.hasConfig\(\)\) return true;/.test(airship) &&
        /st\.phase === 'upcoming'\) return true;/.test(airship) &&
        /getUTCMonth\(\) === 11 && d\.getUTCDate\(\) === 31/.test(airship));

      const fx = fs.readFileSync(path.join(ROOT, 'js/core/holiday_fx.js'), 'utf8');
      ok('P2 loader: fail-closed без /time и quality low/allows(decor,snow)',
        /if \(!E\.hasConfig\(\)\) return true;/.test(fx) &&
        /qAllows\('decor'\) && qAllows\('snow'\) && qLevel\(\) !== 'low'/.test(fx));
      const fxSrc = fs.readFileSync(path.join(ROOT, 'js/core/holiday_fx.js'), 'utf8');
      const fxCtx = netCtx();
      fxCtx.Date = Date;
      vm.createContext(fxCtx);
      // Минимальная проверка isNewYearGreeting без DOM-зависимостей.
      const isoFn = fxSrc.match(/function isNewYearGreeting\(ms\)[\s\S]*?\n  \}/);
      ok('P2 greeting: функция isNewYearGreeting найдена', !!isoFn);
      if (isoFn) {
        const helper = 'function mskParts(ms){var d=new Date(Number(ms)+3*3600*1000);return {y:d.getUTCFullYear(),mo:d.getUTCMonth()+1,day:d.getUTCDate()};}\n' + isoFn[0];
        const fn = vm.runInNewContext('(function(){' + helper + '; return isNewYearGreeting;})()', { Date });
        ok('P2 greeting: только 31.12–01.01, не весь декабрь',
          fn(T('2026-12-26T12:00:00+03:00')) === false &&
          fn(T('2026-12-31T12:00:00+03:00')) === true &&
          fn(T('2027-01-01T12:00:00+03:00')) === true &&
          fn(T('2027-01-02T00:00:00+03:00')) === false &&
          fn(T('2027-01-14T12:00:00+03:00')) === false);
      }

      const readme = fs.readFileSync(path.join(ROOT, 'server/README.md'), 'utf8');
      const deploy = fs.readFileSync(path.join(ROOT, 'server/deploy/README.md'), 'utf8');
      ok('docs: NY_EVENT_DISABLED/NY_EVENT_TEST/NY_EVENT_NOW и новые модули описаны',
        readme.includes('NY_EVENT_DISABLED') && readme.includes('NY_EVENT_TEST') &&
        readme.includes('NY_EVENT_NOW') && readme.includes('retention.js') &&
        readme.includes('plausibility.js') && readme.includes('run_all_tests.js --validate') &&
        deploy.includes('NY_EVENT_DISABLED') && deploy.includes('NY_EVENT_TEST') &&
        deploy.includes('NY_EVENT_NOW') && deploy.includes('run_all_tests.js --validate'));
    }
  } finally {
    Date.now = realNow;
    events._resetForTests();
    if (savedEnv.disabled === undefined) delete process.env.NY_EVENT_DISABLED;
    else process.env.NY_EVENT_DISABLED = savedEnv.disabled;
    if (savedEnv.test === undefined) delete process.env.NY_EVENT_TEST;
    else process.env.NY_EVENT_TEST = savedEnv.test;
    if (savedEnv.now === undefined) delete process.env.NY_EVENT_NOW;
    else process.env.NY_EVENT_NOW = savedEnv.now;
    if (savedEnv.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedEnv.nodeEnv;
  }

  console.log('test_audit_fixes: ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
