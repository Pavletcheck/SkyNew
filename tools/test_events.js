#!/usr/bin/env node
/* Тесты события «Зимний караван / Снежные маяки» (ny2026):
 *   node tools/test_events.js
 *
 * Проверяем:
 *  - окно/фазы по Москве и kill switch (NY_EVENT_DISABLED/NY_EVENT_NOW);
 *  - 25 Снежных дверей: будущие нельзя, пропущенные можно до 18.01,
 *    повторно не начисляются, /time отдаёт состояние события;
 *  - трек «Снежные маяки»: снимок статистики, пороги, отрицательные
 *    дельты, extraPoints, повторный claim;
 *  - коллекцию «Снежинки архипелага», «Небесную летопись 2026»;
 *  - косметику: allowlist, выбор title/badge/frame, публичную проекцию
 *    в PvP/рейтинге, отсутствие чужих данных;
 *  - офлайн-фолбэк и синхронизацию с серверным ledger без двойного начисления;
 *  - save_schema/cloud, аналитику, отсутствие чужих терминов.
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
const serverCosmetics = require('../server/cosmetics.js');
const cloudModule = require('../server/cloud.js');
const pvp = require('../server/pvp.js');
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
function iso(ms) { return new Date(ms).toISOString(); }

function makeSave(overrides) {
  const now = Date.parse('2026-12-20T12:00:00+03:00');
  const base = {
    v: 1,
    name: 'Игрок' + (1000000000 + Math.floor(Math.random() * 9000000000)),
    nameSet: true,
    createdAt: now - 10 * 24 * 3600 * 1000,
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

function loadClientEventStack(game) {
  const ctx = netCtx();
  vm.createContext(ctx);
  const files = [
    'js/core/rewards.js',
    'js/core/season.js',
    'js/core/cosmetics.js',
    'js/core/events.js'
  ];
  for (const rel of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }
  ctx.Sky.State = {
    game: game,
    changed: function () {},
    scheduleSave: function () {},
    awardXp: function (amount) { game.xp = (Number(game.xp) || 0) + (Number(amount) || 0); },
    playerLevel: function (xp) {
      let v = Math.max(0, Math.floor(Number(xp) || 0));
      let lv = 1;
      while (lv < 99 && v >= 25 * (lv + 1) * (lv + 1) + 25 * (lv + 1) - 50) lv++;
      return lv;
    },
    thLevel: function () {
      let best = 1;
      for (const b of (game.buildings || [])) if (b && b.type === 'citadel') best = Math.max(best, Number(b.level) || 1);
      return best;
    }
  };
  ctx.Sky.Bus = {
    on: function () {},
    emit: function () {}
  };
  return ctx;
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

  try {
    /* ================================================================ */
    /* 1. Каталог и окно по Москве                                      */
    /* ================================================================ */
    ok('id события ny2026', events.EVENT_ID === 'ny2026' && events.CATALOG.id === 'ny2026');
    ok('25 дверей с 20.12 по 13.01',
      events.doors.length === 25 &&
      events.doors[0].dayKey === '2026-12-20' &&
      events.doors[24].dayKey === '2027-01-13');
    const doorGems = events.doors.reduce((s, d) => s + d.reward.gems, 0);
    const doorXp = events.doors.reduce((s, d) => s + d.reward.xp, 0);
    const doorCos = events.doors.filter((d) => d.cosmetic);
    ok('двери: 25 алмазов (по 1), 250 опыта, 3 косметических предмета',
      doorGems === 25 && doorXp === 250 && doorCos.length === 3,
      { doorGems, doorXp, doorCos: doorCos.map((d) => d.cosmetic) });
    ok('двери: косметика — только метки/рамки, без титулов',
      doorCos.length === 3 &&
      doorCos.every((d) => ['badge', 'frame'].includes(d.cosmetic.kind)) &&
      doorCos.some((d) => d.n === 25 && d.cosmetic.kind === 'badge' &&
        d.cosmetic.id === 'badge_ny_winter_guest' && d.cosmetic.title === 'Зимний гость'));
    ok('двери: ресурсы скромные',
      events.doors.reduce((s, d) => s + d.reward.gold, 0) <= 1000 &&
      events.doors.reduce((s, d) => s + d.reward.elixir, 0) <= 1000 &&
      events.doors.reduce((s, d) => s + d.reward.dark, 0) <= 100);

    const thresholds = events.track.map((t) => t.threshold);
    ok('трек: 9 тиров 40..1100',
      JSON.stringify(thresholds) === JSON.stringify([40, 100, 180, 280, 400, 540, 700, 880, 1100]));
    const trackGems = events.track.reduce((s, t) => s + t.reward.gems, 0);
    const trackXp = events.track.reduce((s, t) => s + t.reward.xp, 0);
    const trackCos = events.track.filter((t) => t.cosmetic);
    ok('трек: 9 алмазов (по 1), 178 опыта, 4–5 косметических предметов',
      trackGems === 9 && trackXp === 178 &&
      trackCos.length >= 4 && trackCos.length <= 5,
      { trackGems, trackXp, cos: trackCos.length });
    ok('трек: тир 2 — метка «Хранитель зимних огней», тир 6 — рамка «Легенда Зимнего каравана»',
      trackCos.every((t) => t.cosmetic.kind !== 'title') &&
      trackCos.some((t) => t.tier === 2 && t.cosmetic.id === 'badge_ny_keeper' &&
        t.cosmetic.kind === 'badge' && t.cosmetic.title === 'Хранитель зимних огней') &&
      trackCos.some((t) => t.tier === 6 && t.cosmetic.id === 'frame_ny_legend' &&
        t.cosmetic.kind === 'frame' && t.cosmetic.title === 'Легенда Зимнего каравана'));
    ok('снежинки: 6 детерминированных условий + завершение',
      events.snowflakes.length === 6 &&
      events.snowflakes.every((s) => s.reward.gems === 1 && s.reward.xp > 0) &&
      !!events.snowAll.cosmetic);
    ok('летопись: 5 алмазов + метка «Летописец 2026»',
      events.yearbook.reward.gems === 5 &&
      events.yearbook.cosmetic.kind === 'badge' &&
      events.yearbook.cosmetic.title === 'Летописец 2026');
    ok('снежинка yearbook_share не дублирует метку «Летописец 2026»',
      events.snowflakes.some((s) => s.id === 'yearbook_share' && s.title === 'Летопись острова') &&
      events.snowflakes.every((s) => s.title !== 'Летописец' &&
        s.title !== events.yearbook.cosmetic.title));

    const T = (s) => Date.parse(s);
    const phases = [
      ['2026-12-19T23:59:59+03:00', 'upcoming'],
      ['2026-12-20T09:59:59+03:00', 'upcoming'],
      ['2026-12-20T10:00:00+03:00', 'active'],
      ['2026-12-31T23:59:59+03:00', 'active'],
      ['2027-01-01T00:00:00+03:00', 'active'],
      ['2027-01-14T23:59:59+03:00', 'active'],
      ['2027-01-15T00:00:00+03:00', 'catchup'],
      ['2027-01-18T23:59:59+03:00', 'catchup'],
      ['2027-01-19T00:00:00+03:00', 'ended']
    ];
    for (const [when, expected] of phases) {
      const st = events.eventState(T(when));
      ok('фаза ' + when + ' → ' + expected,
        st.phase === expected && st.enabled === true && st.id === 'ny2026', st);
    }
    ok('МСК день на границе 31.12 → 01.01',
      events.eventState(T('2026-12-31T23:59:59+03:00')).dayKey === '2026-12-31' &&
      events.eventState(T('2027-01-01T00:00:01+03:00')).dayKey === '2027-01-01');

    /* тестовые часы через env: только NY_EVENT_TEST=1 и не production */
    process.env.NY_EVENT_TEST = '1';
    process.env.NY_EVENT_NOW = '2027-01-16T12:00:00+03:00';
    ok('NY_EVENT_NOW в тестовом режиме двигает фазу', events.eventState().phase === 'catchup');
    process.env.NODE_ENV = 'production';
    events._resetForTests();
    ok('в production NY_EVENT_NOW игнорируется', events.eventState().phase !== 'catchup');
    delete process.env.NODE_ENV;
    delete process.env.NY_EVENT_TEST;
    delete process.env.NY_EVENT_NOW;

    /* kill switch */
    process.env.NY_EVENT_DISABLED = '1';
    const disabledState = events.eventState(T('2026-12-25T12:00:00+03:00'));
    ok('kill switch: фаза disabled, enabled:false',
      disabledState.phase === 'disabled' && disabledState.enabled === false, disabledState);
    ok('kill switch: resolveKey отклоняет event_disabled',
      events.resolveKey('event:ny26:door:1', T('2026-12-25T12:00:00+03:00')).error === 'event_disabled');
    delete process.env.NY_EVENT_DISABLED;

    /* ================================================================ */
    /* 2. Сервер + HTTP: /time, двери, трек, снежинки, летопись        */
    /* ================================================================ */
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-events-'));
    const config = {
      VK_APP_ID: '51234567', VK_APP_SECRET: 'test-secret-events-0123456789',
      PUBLIC_URL: 'https://pay.example.test', PORT: '0', DATA_DIR: dataDir,
      ALLOWED_ORIGINS: '*'
    };
    let server = null;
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
      return { status: res.status, json, text };
    }
    async function newPlayer(save) {
      const player = 'web:' + hex(16);
      const token = hex(32);
      let r = await req('/save/register', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ player, token })
      });
      if (!r.json || !r.json.ok) throw new Error('register failed');
      r = await req('/save/put', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ player, token, rev: 0, save })
      });
      if (!r.json || !r.json.ok) throw new Error('put failed: ' + JSON.stringify(r.json));
      return {
        player, token, rev: r.json.rev,
        claim: async function (body) {
          const rr = await req('/economy/claim', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(Object.assign({ player, token }, body))
          });
          if (rr.json && rr.json.ok && Number.isFinite(Number(rr.json.rev))) this.rev = rr.json.rev;
          return rr;
        },
        put: async function (s) {
          const rr = await req('/save/put', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ player, token, rev: this.rev, save: s })
          });
          if (rr.json && rr.json.ok) this.rev = rr.json.rev;
          return rr;
        },
        get: async function () {
          const rr = await req('/save/get', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ player, token })
          });
          return rr.json;
        }
      };
    }
    function setNow(ms) { events._setNow(ms); }

    try {
      /* /time и /economy/time отдают event */
      setNow(T('2026-12-20T10:00:00+03:00'));
      let r = await req('/time');
      ok('/time: поле event с фазой active', r.status === 200 && r.json.event &&
        r.json.event.id === 'ny2026' && r.json.event.phase === 'active' &&
        r.json.event.dayKey === '2026-12-20', r.json && r.json.event);
      r = await req('/economy/time');
      ok('/economy/time: тоже отдаёт event', r.status === 200 && r.json.event &&
        r.json.event.id === 'ny2026', r.json && r.json.event);
      process.env.NY_EVENT_DISABLED = '1';
      r = await req('/time');
      ok('/time при kill switch: event disabled', r.status === 200 &&
        r.json.event && r.json.event.enabled === false && r.json.event.phase === 'disabled');
      delete process.env.NY_EVENT_DISABLED;

      /* ---------- двери: будущую нельзя, повторную нельзя ---------- */
      const p1 = await newPlayer(makeSave({ name: 'ИгрокДвери0001' }));
      let cl = await p1.claim({ key: 'event:ny26:door:1' });
      ok('дверь 1 в 20.12 10:00 открывается', cl.status === 200 && cl.json.ok === true &&
        cl.json.already === false && cl.json.reward.gems === events.doors[0].reward.gems, cl.json);
      let got = await p1.get();
      const afterDoor1 = clone(got.save);
      ok('дверь 1: ledger и снимок сохранены', !!afterDoor1.rewardLedger['event:ny26:door:1'] &&
        !!afterDoor1.eventNy26 && !!afterDoor1.eventNy26.base, afterDoor1.eventNy26);
      const gemsAfterDoor1 = afterDoor1.resources.gems;

      cl = await p1.claim({ key: 'event:ny26:door:1' });
      ok('дверь 1 повторно: already, без начисления', cl.status === 200 && cl.json.ok === true &&
        cl.json.already === true && cl.json.reward.gems === events.doors[0].reward.gems, cl.json);
      got = await p1.get();
      ok('повторная дверь не изменила алмазы', got.save.resources.gems === gemsAfterDoor1,
        { before: gemsAfterDoor1, after: got.save.resources.gems });

      cl = await p1.claim({ key: 'event:ny26:door:2' });
      ok('будущую дверь 2 нельзя в 20.12', cl.status === 403 && cl.json.ok === false &&
        cl.json.error === 'not_eligible' && cl.json.reason === 'door_future', cl.json);

      /* kill switch отклоняет приём наград */
      process.env.NY_EVENT_DISABLED = '1';
      cl = await p1.claim({ key: 'event:ny26:door:2' });
      ok('kill switch: claim отклонён', cl.status >= 400 && cl.json.ok === false &&
        cl.json.error === 'event_disabled', cl.json);
      got = await p1.get();
      ok('kill switch: ничего не начислено', got.save.resources.gems === gemsAfterDoor1);
      delete process.env.NY_EVENT_DISABLED;

      /* 31.12 → 01.01 и догон пропущенных до 18.01 */
      setNow(T('2027-01-16T12:00:00+03:00'));
      let state = events.eventState();
      ok('16.01 — фаза догона', state.phase === 'catchup');
      for (let n = 2; n <= 25; n++) {
        cl = await p1.claim({ key: 'event:ny26:door:' + n });
        if (!cl.json || cl.json.ok !== true || cl.json.already !== false) {
          ok('догон двери ' + n, false, cl.json);
        }
      }
      got = await p1.get();
      const doorsOpened = Object.keys(got.save.rewardLedger).filter((k) => k.indexOf('event:ny26:door:') === 0).length;
      ok('в догон открыты все 25 дверей', doorsOpened === 25, doorsOpened);
      ok('суммарно начислено 25 алмазов за двери',
        got.save.resources.gems === gemsAfterDoor1 + (doorGems - events.doors[0].reward.gems),
        { gems: got.save.resources.gems, expected: gemsAfterDoor1 + doorGems - events.doors[0].reward.gems });
      cl = await p1.claim({ key: 'event:ny26:door:25' });
      ok('повторная дверь 25 в догон — already', cl.status === 200 && cl.json.already === true, cl.json);

      /* после 18.01 двери недоступны */
      setNow(T('2027-01-19T00:00:01+03:00'));
      const pEnded = await newPlayer(makeSave({ name: 'ИгрокДвери0002' }));
      cl = await pEnded.claim({ key: 'event:ny26:door:1' });
      ok('после 18.01 claim отклонён (ended)', cl.status >= 400 && cl.json.ok === false, cl.json);
      ok('после 18.01 resolveKey ended',
        events.resolveKey('event:ny26:door:1').reason === 'event_ended');

      /* ---------- трек: снимок, пороги, отрицательные дельты ---------- */
      setNow(T('2026-12-21T12:00:00+03:00'));
      const trackSave = makeSave({ name: 'ИгрокТрек00001' });
      const pTrack = await newPlayer(trackSave);
      got = await pTrack.get();
      ok('сервер создал снимок старта при первом сохранении',
        !!got.save.eventNy26 && typeof got.save.eventNy26.base.attacks === 'number');
      cl = await pTrack.claim({ key: 'event:ny26:track:1' });
      ok('тир 1 без активности недоступен', cl.status === 403 && cl.json.reason === 'points', cl.json);

      const progressed = clone(got.save);
      progressed.stats.attacks = 10; // 10*2=20
      progressed.stats.wins = 5;     // 5*4=20 → ровно 40
      r = await pTrack.put(progressed);
      ok('сохранение с активностью принято', r.status === 200 && r.json.ok === true, r.json);
      cl = await pTrack.claim({ key: 'event:ny26:track:1' });
      ok('тир 1 (40) ровно на пороге забирается',
        cl.status === 200 && cl.json.ok === true &&
        cl.json.reward.gems === events.track[0].reward.gems, cl.json);
      got = await pTrack.get();
      const gemsTrack1 = got.save.resources.gems;
      cl = await pTrack.claim({ key: 'event:ny26:track:1' });
      ok('тир 1 повторно — already, без начисления', cl.status === 200 &&
        cl.json.already === true, cl.json);
      cl = await pTrack.claim({ key: 'event:ny26:track:2' });
      ok('тир 2 (100) пока недоступен', cl.status === 403 && cl.json.reason === 'points', cl.json);

      /* отрицательные/поддельные дельты не добавляют очки */
      const negSave = makeSave({
        name: 'ИгрокНегатив01',
        stats: { attacks: 2, wins: 1, pvpWins: 0, pveStars: 0, pve3: 0 },
        eventNy26: { v: 1, at: Date.now(), base: { attacks: 50, wins: 20, pvpWins: 5, pveStars: 10, pve3: 2, buildLevels: 10, tasks: 5 }, extraPoints: 0, shared: false, intro: false }
      });
      ok('отрицательные дельты дают 0 очков', events.pointsFor(negSave, T('2026-12-21T12:00:00+03:00')) === 0,
        events.pointsInfo(negSave, T('2026-12-21T12:00:00+03:00')));

      /* extraPoints: кламп и валидация */
      const extraSave = makeSave({ name: 'ИгрокРезерв0001' });
      events.ensureBaseline(extraSave, T('2026-12-21T12:00:00+03:00'));
      extraSave.eventNy26.extraPoints = 120;
      ok('extraPoints добавляются к очкам',
        events.pointsFor(extraSave, T('2026-12-21T12:00:00+03:00')) === 120);
      extraSave.eventNy26.extraPoints = 999;
      ok('validateEventState отклоняет extraPoints > 400',
        events.validateEventState(extraSave.eventNy26) === false);
      const pBad = await newPlayer(makeSave({ name: 'ИгрокПлохой0001' }));
      const badSave = clone((await pBad.get()).save);
      badSave.eventNy26 = clone(got.save.eventNy26);
      badSave.eventNy26.extraPoints = 999;
      r = await pBad.put(badSave);
      ok('cloud.put отклоняет сейв с extraPoints > 400', r.status === 400 &&
        r.json.error === 'save_bad_event', r.json);

      /* трек: много активности → несколько тиров, канонический ключ */
      const maxSave = clone(got.save);
      maxSave.stats.attacks = 200;
      maxSave.stats.wins = 100;
      const maxStars = {};
      for (let id = 1; id <= 10; id++) maxStars[id] = 3;
      maxSave.pve = { stars: maxStars, best: {}, gemStars: {}, rewarded: {}, firstGems: {} };
      /* Легальный максимум TH10 (сумма уровней 28 — как старый фикстур с
         citadel 30, но без нарушения лимитов античита). */
      maxSave.buildings = [
        { uid: 1, type: 'citadel', x: 20, y: 20, level: 10, upTo: null, upEnd: null },
        { uid: 2, type: 'yadrostrel', x: 0, y: 0, level: 10, upTo: null, upEnd: null },
        { uid: 3, type: 'arbalest_tower', x: 4, y: 0, level: 8, upTo: null, upEnd: null }
      ];
      maxSave.nextUid = 4;
      maxSave.rewardLedger = Object.assign({}, maxSave.rewardLedger);
      for (let i = 1; i <= 12; i++) {
        maxSave.rewardLedger['daily:2026-12-21:t' + i] = { at: 1, reward: { gems: 2 } };
      }
      r = await pTrack.put(maxSave);
      ok('сейв с максимумом активности сохранён', r.status === 200 && r.json.ok === true, r.json);
      const ptsMax = events.pointsFor(maxSave, T('2026-12-21T12:00:00+03:00'));
      ok('очки трека считаются с капами (достижим 1100)', ptsMax >= 900 && ptsMax <= 1360, ptsMax);
      cl = await pTrack.claim({ key: 'event:ny26:track:3' });
      ok('тир 3 забирается после активности', cl.status === 200 && cl.json.ok === true, cl.json);
      const t4 = events.track[3];
      const alias = events.resolveKey('event:ny26:track:' + t4.threshold);
      ok('ключ-порог канонизируется в номер тира', alias.ok && alias.key === 'event:ny26:track:' + t4.tier && alias.tier === 4,
        alias && alias.key);
      cl = await pTrack.claim({ key: 'event:ny26:track:' + t4.threshold });
      ok('тир 4 по порогу/алиасу забирается', cl.status === 200 && cl.json.ok === true, cl.json);

      /* ---------- снежинки ---------- */
      setNow(T('2026-12-22T12:00:00+03:00'));
      const pSnow = await newPlayer(makeSave({ name: 'ИгрокСнег00001' }));
      got = await pSnow.get();
      const snowSave = clone(got.save);
      // открываем дверь 1 через claim (условие снежинки door)
      cl = await pSnow.claim({ key: 'event:ny26:door:1' });
      ok('снежинка: дверь открыта для условия', cl.status === 200 && cl.json.ok === true);
      cl = await pSnow.claim({ key: 'event:ny26:snow:door' });
      ok('снежинка door забирается после двери', cl.status === 200 && cl.json.ok === true &&
        cl.json.reward.gems === 1, cl.json);
      cl = await pSnow.claim({ key: 'event:ny26:snow:door' });
      ok('снежинка door повторно — already', cl.status === 200 && cl.json.already === true, cl.json);
      cl = await pSnow.claim({ key: 'event:ny26:snow:arena' });
      ok('снежинка arena без победы недоступна', cl.status === 403, cl.json);
      cl = await pSnow.claim({ key: 'event:ny26:snow:all' });
      ok('завершение снежинок без 6 ключей недоступно', cl.status === 403 && cl.json.reason === 'snowflakes', cl.json);

      const snowFull = clone((await pSnow.get()).save);
      snowFull.stats.pvpWins = 1;
      snowFull.pve = { stars: { 1: 3 }, best: {}, gemStars: {}, rewarded: {}, firstGems: {} };
      snowFull.buildings[0].level = 3;
      snowFull.eventNy26.shared = true;
      snowFull.rewardLedger = clone(snowFull.rewardLedger);
      snowFull.rewardLedger['daily:2026-12-22:collect'] = { at: 1, reward: { gems: 2 } };
      snowFull.rewardLedger['daily:2026-12-22:train'] = { at: 1, reward: { gems: 2 } };
      snowFull.rewardLedger['order:2026-12-22:raid'] = { at: 1, reward: { gems: 12 } };
      r = await pSnow.put(snowFull);
      ok('сейв со всеми условиями снежинок принят', r.status === 200 && r.json.ok === true, r.json);
      for (const id of ['arena', 'star3', 'council', 'build', 'yearbook_share']) {
        cl = await pSnow.claim({ key: 'event:ny26:snow:' + id });
        ok('снежинка ' + id + ' забирается', cl.status === 200 && cl.json.ok === true && cl.json.reward.gems === 1, cl.json);
      }
      cl = await pSnow.claim({ key: 'event:ny26:snow:all' });
      ok('завершение снежинок: рамка/титул без новой валюты', cl.status === 200 &&
        cl.json.ok === true && cl.json.reward.gems === 0, cl.json);
      got = await pSnow.get();
      ok('в сейве 6 снежинок + завершение', Object.keys(got.save.rewardLedger)
        .filter((k) => k.indexOf('event:ny26:snow:') === 0).length === 7);

      /* ---------- летопись ---------- */
      cl = await pSnow.claim({ key: 'event:ny26:yearbook' });
      ok('летопись забирается один раз: +5 алмазов', cl.status === 200 &&
        cl.json.ok === true && cl.json.reward.gems === 5, cl.json);
      const gemsYb = (await pSnow.get()).save.resources.gems;
      cl = await pSnow.claim({ key: 'event:ny26:yearbook' });
      ok('летопись повторно — already', cl.status === 200 && cl.json.already === true, cl.json);
      got = await pSnow.get();
      ok('повторная летопись не начислила алмазы', got.save.resources.gems === gemsYb);

      /* ---------- косметика: публичные проекции и владение ---------- */
      const pvpSave = makeSave({
        name: 'ИгрокПвп000001',
        trophies: 500,
        rewardLedger: {
          'event:ny26:track:2': { at: 1, reward: { gems: 1 } },
          'event:ny26:yearbook': { at: 1, reward: { gems: 5 } },
          'event:ny26:snow:all': { at: 1, reward: { gems: 0 } }
        },
        cosmetics: {
          title: 'title_wind',
          badge: 'badge_ny_chronicler',
          frame: 'frame_ny_archipelago',
          evil: 'u:12345'
        }
      });
      pvpSave.cosmetics.title_evil = 'magic';
      const pvpRec = { player: 'vk:987654', save: pvpSave, rev: 1 };
      const pub = pvp.publicOpponent(pvpRec, Date.now(), config);
      ok('PvP publicOpponent: только allowlist-косметика, полученная игроком',
        pub.cosmetics && pub.cosmetics.title && pub.cosmetics.title.id === 'title_wind' &&
        pub.cosmetics.badge && pub.cosmetics.badge.id === 'badge_ny_chronicler' &&
        pub.cosmetics.badge.title === 'Летописец 2026' &&
        pub.cosmetics.frame && pub.cosmetics.frame.id === 'frame_ny_archipelago' &&
        !pub.cosmetics.evil && !pub.cosmetics.title_evil, pub.cosmetics);
      ok('PvP publicOpponent: нет внутреннего ключа игрока',
        !JSON.stringify(pub).includes('vk:987654') && !JSON.stringify(pub).includes('987654'));
      const fakeCosSave = makeSave({
        name: 'ИгрокПодделка01', trophies: 0,
        stats: { attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0,
          collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0, defenses: 0, buildersBought: 0 },
        rewardLedger: {},
        cosmetics: { title: 'title_keeper', badge: 'badge_ny_keeper', frame: 'frame_ny_frost' }
      });
      ok('publicProjection: неполученные предметы не показываются (сезон/событие)',
        Object.keys(serverCosmetics.publicProjection(fakeCosSave)).length === 0 &&
        Object.keys(pvp.publicOpponent({ player: 'vk:2', save: fakeCosSave, rev: 1 }, Date.now(), config).cosmetics).length === 0,
        serverCosmetics.publicProjection(fakeCosSave));
      const earnedSeasonSave = makeSave({
        name: 'ИгрокСезон00001',
        trophies: 2000,
        stats: { attacks: 10, wins: 10, stars: 0, lootGold: 0, lootElixir: 0,
          collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0, defenses: 0, buildersBought: 0 },
        pve: { stars: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3 }, best: {}, gemStars: {}, rewarded: {}, firstGems: {} },
        achievements: { a: 1, b: 1, c: 1 },
        cosmetics: { title: 'title_keeper', badge: 'badge_scout', frame: 'frame_sky' }
      });
      ok('publicProjection: сезонные предметы показываются при достигнутом пороге',
        serverCosmetics.seasonProgress(earnedSeasonSave) >= 200 &&
        serverCosmetics.publicProjection(earnedSeasonSave).title.id === 'title_keeper' &&
        serverCosmetics.publicProjection(earnedSeasonSave).badge.id === 'badge_scout' &&
        serverCosmetics.publicProjection(earnedSeasonSave).frame.id === 'frame_sky',
        serverCosmetics.publicProjection(earnedSeasonSave));
      const legacySave = makeSave({ name: 'ИгрокЛегаси001', cosmetics: { title: 'Небесная рамка', badge: 'unknown_evil' } });
      const pubLegacy = pvp.publicOpponent({ player: 'vk:1', save: legacySave, rev: 1 }, Date.now(), config);
      ok('PvP publicOpponent: чужие/старые id не протекают', Object.keys(pubLegacy.cosmetics).length === 0, pubLegacy.cosmetics);
      const oldIdSave = makeSave({
        name: 'ИгрокСтарыйИд1',
        rewardLedger: { 'event:ny26:track:2': { at: 1, reward: { gems: 1 } } },
        cosmetics: { title: 'title_ny_lights', badge: 'badge_ny_keeper' }
      });
      ok('старые id косметики не протекают; старый ledger-ключ открывает новую метку',
        !serverCosmetics.publicProjection(oldIdSave).title &&
        serverCosmetics.publicProjection(oldIdSave).badge.id === 'badge_ny_keeper');
      const retFake = makeSave({
        name: 'ИгрокВозврат001',
        cosmetics: { badge: 'badge_returner' }
      });
      const retReal = makeSave({
        name: 'ИгрокВозврат002',
        rewardLedger: { 'return:gift:2026-12-20': { at: 1, reward: { gems: 3 } } },
        cosmetics: { badge: 'badge_returner' }
      });
      ok('publicProjection: метка возвращения только по ключу return:gift:*',
        !serverCosmetics.publicProjection(retFake).badge &&
        serverCosmetics.publicProjection(retReal).badge &&
        serverCosmetics.publicProjection(retReal).badge.id === 'badge_returner');
      ok('allowlist клиента и сервера совпадает по составу',
        serverCosmetics.ALLOWLIST.length >= 20 &&
        serverCosmetics.ITEMS.every((it) => serverCosmetics.isAllowed(it.id, it.kind)));
      ok('allowlist: source заполнен для всех предметов',
        serverCosmetics.ITEMS.every((it) => serverCosmetics.SOURCES.includes(it.source)) &&
        serverCosmetics.item('title_rating_week_storm').source === 'rating' &&
        serverCosmetics.item('title_wind').source === 'season' &&
        serverCosmetics.item('badge_ny_keeper').source === 'event' &&
        serverCosmetics.item('badge_returner').source === 'retention');
      ok('allowlist: титулы только сезон/рейтинг, событие без титулов',
        serverCosmetics.ITEMS.filter((it) => it.kind === 'title')
          .every((it) => it.source === 'season' || it.source === 'rating') &&
        serverCosmetics.ITEMS.filter((it) => it.source === 'event')
          .every((it) => it.kind !== 'title') &&
        serverCosmetics.ITEMS.filter((it) => it.source === 'retention')
          .every((it) => it.kind !== 'title'));
      ok('allowlist: сезонные и новогодние id, без старых title_ny_* и title_streak_keeper',
        serverCosmetics.isAllowed('title_wind', 'title') &&
        serverCosmetics.isAllowed('badge_ny_keeper', 'badge') &&
        !serverCosmetics.isAllowed('badge_ny_chronicler', 'title') &&
        !serverCosmetics.isAllowed('title_ny_lights') &&
        !serverCosmetics.isAllowed('title_ny_winter_guest') &&
        !serverCosmetics.isAllowed('title_ny_legend') &&
        !serverCosmetics.isAllowed('title_ny_metel') &&
        !serverCosmetics.isAllowed('title_streak_keeper'));
      ok('названия косметики не дублируются; рейтинговые не пересекаются с сезонными',
        new Set(serverCosmetics.ITEMS.map((it) => it.title)).size === serverCosmetics.ITEMS.length &&
        serverCosmetics.labelOf('title_rating_week_storm') === 'Герой недели' &&
        serverCosmetics.labelOf('badge_rating_week_wind') === 'Знамя недели' &&
        serverCosmetics.labelOf('title_wind') === 'Ветер перемен' &&
        serverCosmetics.labelOf('title_keeper') === 'Хранитель неба' &&
        serverCosmetics.labelOf('title_storm') === 'Гроза морей');

      /* рейтинг: /leaderboard отдаёт безопасную косметику только полученного */
      const pBoard = await newPlayer(makeSave({
        name: 'ИгрокРейтинг01', trophies: 999,
        rewardLedger: { 'event:ny26:track:2': { at: 1, reward: { gems: 1 } } },
        cosmetics: { badge: 'badge_ny_keeper', frame: 'frame_evil' }
      }));
      r = await req('/leaderboard?limit=20');
      const me = r.json && Array.isArray(r.json.players)
        ? r.json.players.find((p) => p.name === 'ИгрокРейтинг01') : null;
      ok('/leaderboard: косметика из allowlist и только полученная',
        !!me && me.cosmetics && me.cosmetics.badge &&
        me.cosmetics.badge.id === 'badge_ny_keeper' &&
        me.cosmetics.badge.title === 'Хранитель зимних огней' &&
        !me.cosmetics.frame && !me.cosmetics.title, me && me.cosmetics);

      /* ================================================================ */
      /* 3. Клиент: косметика, офлайн-фолбэк, синхронизация с ledger      */
      /* ================================================================ */
      const clientSave = makeSave({
        name: 'ИгрокКлиент01',
        stats: { attacks: 12, wins: 8, stars: 0, lootGold: 0, lootElixir: 0, collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0, defenses: 0, buildersBought: 0 },
        rewardLedger: {
          'event:ny26:door:1': { at: 1, reward: { gems: 1 } },
          'event:ny26:door:7': { at: 1, reward: { gems: 2 } },
          'event:ny26:track:1': { at: 1, reward: { gems: 1 } },
          'event:ny26:track:2': { at: 1, reward: { gems: 1 } },
          'event:ny26:door:14': { at: 1, reward: { gems: 2 } },
          'event:ny26:door:25': { at: 1, reward: { gems: 3 } },
          'event:ny26:track:4': { at: 1, reward: { gems: 2 } },
          'event:ny26:track:6': { at: 1, reward: { gems: 2 } },
          'event:ny26:track:8': { at: 1, reward: { gems: 2 } },
          'event:ny26:snow:all': { at: 1, reward: { gems: 0 } },
          'event:ny26:yearbook': { at: 1, reward: { gems: 5 } }
        }
      });
      const cctx = loadClientEventStack(clientSave);
      const C = cctx.Sky.Cosmetics;
      const CE = cctx.Sky.Events;
      ok('клиент: Cosmetics.ALLOWLIST совпадает с сервером',
        C.ALLOWLIST.length === serverCosmetics.ALLOWLIST.length &&
        serverCosmetics.ALLOWLIST.every((id) => C.ALLOWLIST.includes(id)),
        { client: C.ALLOWLIST.length, server: serverCosmetics.ALLOWLIST.length });
      ok('клиент и сервер: паритет allowlist по id/kind/title/source',
        JSON.stringify(C.items().map((it) => [it.id, it.kind, it.title, it.source])) ===
        JSON.stringify(serverCosmetics.ITEMS.map((it) => [it.id, it.kind, it.title, it.source])));
      ok('клиент: открытая косметика включает сезон и событие (новые id)',
        C.unlocked(clientSave).includes('title_wind') &&
        C.unlocked(clientSave).includes('frame_ny_archipelago') &&
        C.unlocked(clientSave).includes('badge_ny_chronicler') &&
        C.unlocked(clientSave).includes('frame_ny_legend') &&
        C.unlocked(clientSave).includes('badge_ny_keeper') &&
        C.unlocked(clientSave).includes('badge_ny_winter_guest'));
      const beforeSel = clone(clientSave);
      let selRes = C.select(clientSave, 'badge', 'badge_ny_keeper');
      ok('клиент: можно выбрать открытую метку', selRes.ok && clientSave.cosmetics.badge === 'badge_ny_keeper');
      selRes = C.select(clientSave, 'frame', 'frame_ny_legend');
      ok('клиент: можно выбрать открытую рамку', selRes.ok && clientSave.cosmetics.frame === 'frame_ny_legend');
      selRes = C.select(clientSave, 'title', 'title_wind');
      ok('клиент: можно выбрать открытый сезонный титул', selRes.ok && clientSave.cosmetics.title === 'title_wind');
      selRes = C.select(clientSave, 'title', 'badge_ny_keeper');
      ok('клиент: событийная метка не выбирается как титул', selRes.ok === false && selRes.error === 'bad_kind', selRes);
      ok('клиент: выбор сохраняет тип и не даёт бонусов',
        clientSave.resources.gems === beforeSel.resources.gems &&
        clientSave.stats.attacks === beforeSel.stats.attacks &&
        clientSave.xp === beforeSel.xp);
      selRes = C.select(clientSave, 'title', 'title_keeper'); // сезонный титул ещё не открыт
      ok('клиент: закрытый предмет не выбирается', selRes.ok === false && selRes.error === 'locked', selRes);
      selRes = C.select(clientSave, 'title', 'title_evil_unknown');
      ok('клиент: чужой id отклоняется', selRes.ok === false && selRes.error === 'unknown', selRes);
      const sel = C.selected(clientSave);
      ok('клиент: selected возвращает все три типа',
        sel.title === 'title_wind' && sel.badge === 'badge_ny_keeper' && sel.frame === 'frame_ny_legend', sel);
      const oldSelSave = makeSave({
        name: 'ИгрокСтарыйВыбор',
        cosmetics: { title: 'title_ny_lights', badge: 'title_ny_metel', frame: 'frame_ny_legacy' }
      });
      ok('клиент: старые/неизвестные выбранные id игнорируются без поломки',
        JSON.stringify(C.selected(oldSelSave)) === JSON.stringify({ title: null, badge: null, frame: null }) &&
        Object.keys(C.publicProjection(oldSelSave)).length === 0);
      const fakeClientSave = makeSave({
        name: 'КлиентПодделка1',
        stats: { attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0,
          collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0, defenses: 0, buildersBought: 0 },
        rewardLedger: {},
        cosmetics: { title: 'title_keeper', badge: 'badge_ny_keeper', frame: 'frame_ny_legend' }
      });
      ok('клиент: publicProjection не показывает неполученное',
        Object.keys(C.publicProjection(fakeClientSave)).length === 0);
      selRes = C.select(clientSave, 'badge', null);
      ok('клиент: снятие выбранной метки', selRes.ok && !C.selected(clientSave).badge);
      ok('клиент: fromPublic отбрасывает неизвестные id',
        Object.keys(C.fromPublic({ title: { id: 'title_evil', title: 'Взлом' }, badge: 'badge_ny_chronicler', frame: 'x' }))
          .join(',') === 'badge');

      /* офлайн-фолбэк: дверь 2 доступна в 21.12, дверь 3 — будущая */
      const offlineSave = makeSave({ name: 'ИгрокОфлайн001', rewardLedger: {}, stats: { attacks: 0, wins: 0 } });
      const octx = loadClientEventStack(offlineSave);
      const OEv = octx.Sky.Events;
      const activeNow = T('2026-12-21T12:00:00+03:00');
      OEv._setStateForTests({
        id: 'ny2026', enabled: true, phase: 'active', now: activeNow,
        dayKey: '2026-12-21', startsAt: events.STARTS_AT, endsAt: events.ENDS_AT,
        catchupEndsAt: events.CATCHUP_ENDS_AT
      }, Date.now());
      const gemsBeforeOffline = offlineSave.resources.gems;
      let rf = await OEv.claimDoor(3);
      ok('клиент офлайн: будущую дверь нельзя', rf.ok === false && rf.error === 'door_future', rf);
      rf = await OEv.claimDoor(2);
      ok('клиент офлайн: дверь 2 начислена через Rewards.grantOnce',
        rf.ok === true && rf.already === false && offlineSave.rewardLedger['event:ny26:door:2'] &&
        offlineSave.resources.gems === gemsBeforeOffline + events.doors[1].reward.gems, rf);
      rf = await OEv.claimDoor(2);
      ok('клиент офлайн: повторно дверь 2 — already', rf.ok === true && rf.already === true &&
        offlineSave.resources.gems === gemsBeforeOffline + events.doors[1].reward.gems, rf);
      ok('клиент офлайн: baseline создан', !!offlineSave.eventNy26 && !!offlineSave.eventNy26.base);
      const yb = OEv.yearbook(offlineSave);
      const ybText = OEv.yearbookText(offlineSave);
      ok('клиент: летопись из реальных полей сейва (без выдумки и чужих имён)',
        yb && yb.days >= 1 && yb.citadel === 2 && yb.battles === offlineSave.stats.attacks &&
        yb.resources.gems === offlineSave.resources.gems &&
        ybText.indexOf('Небесная летопись 2026') === 0 &&
        ybText.indexOf(offlineSave.name) < 0, { yb, ybText });
      let visualFired = null;
      OEv.onVisual('doorOpen', function (p) { visualFired = p && p.n; });
      rf = await OEv.claimDoor(1);
      ok('клиент: визуальный хук doorOpen вызван', visualFired === 1 && rf.ok === true, { visualFired, rf });
      ok('клиент: points совпадает с серверным расчётом',
        (function () {
          const s = clone(offlineSave);
          s.stats.attacks = 7; s.stats.wins = 3; s.buildings[0].level = 4;
          return OEv.points(s) === events.pointsFor(s, activeNow);
        })());

      /* синхронизация: локальный rewardLedger не доказательство для сервера;
         прямой серверный claim выдаёт награду только по условиям/дате. */
      events._setNow(activeNow);
      const pSync = await newPlayer(offlineSave);
      // дверь 2 сегодня доступна: сервер игнорирует локальный ключ и выдаёт по условию
      rf = await pSync.claim({ key: 'event:ny26:door:2' });
      ok('офлайн→сервер: локальный ledger не даёт already — выдача по условиям',
        rf.status === 200 && rf.json.ok === true && rf.json.already === false &&
        rf.json.reward.gems === events.doors[1].reward.gems, rf.json);
      let syncSave = (await pSync.get()).save;
      ok('офлайн→сервер: серверный claim начислил ровно одну награду по каталогу',
        syncSave.resources.gems === offlineSave.resources.gems + events.doors[1].reward.gems &&
        !!syncSave.rewardLedger['event:ny26:door:2'],
        { server: syncSave.resources.gems, local: offlineSave.resources.gems });
      rf = await pSync.claim({ key: 'event:ny26:door:2' });
      ok('офлайн→сервер: повторный claim после серверной выдачи — already',
        rf.status === 200 && rf.json.ok === true && rf.json.already === true, rf.json);
      rf = await pSync.claim({ key: 'event:ny26:door:1' });
      ok('офлайн→сервер: дверь 1 тоже выдаётся по условию (не already из локального ledger)',
        rf.status === 200 && rf.json.ok === true && rf.json.already === false, rf.json);
      syncSave = (await pSync.get()).save;
      const gemsAfterServerClaim = syncSave.resources.gems;
      // подставляем серверный сейв в клиент и пробуем локальный fallback
      octx.Sky.State.game = syncSave;
      const OEv2 = octx.Sky.Events;
      rf = await OEv2.claimDoor(1);
      ok('сервер→клиент: дверь 1 уже в ledger — already', rf.ok === true && rf.already === true &&
        syncSave.resources.gems === gemsAfterServerClaim, rf);
      // новая дверь на сервере (чистый сейв) начисляется один раз
      const pFresh = await newPlayer(makeSave({ name: 'ИгрокНовый00001' }));
      rf = await pFresh.claim({ key: 'event:ny26:door:1' });
      ok('сервер начисляет новую дверь 1 на чистом сейве', rf.status === 200 &&
        rf.json.ok === true && rf.json.already === false, rf.json);
      syncSave = (await pFresh.get()).save;
      const gemsFresh = syncSave.resources.gems;
      rf = await pFresh.claim({ key: 'event:ny26:door:1' });
      ok('повторный claim на сервере — already', rf.status === 200 && rf.json.already === true);
      syncSave = (await pFresh.get()).save;
      ok('повторный claim не изменил алмазы', syncSave.resources.gems === gemsFresh);

      /* kill switch на клиенте: fail-closed, без эффектов и начислений */
      const killSave = makeSave({ name: 'ИгрокКлиентКилл', rewardLedger: {} });
      const kctx = loadClientEventStack(killSave);
      const KEv = kctx.Sky.Events;
      KEv._setStateForTests({
        id: 'ny2026', enabled: false, phase: 'disabled', now: activeNow, dayKey: '2026-12-21'
      }, Date.now());
      ok('клиент kill switch: state disabled', KEv.state().enabled === false && KEv.state().phase === 'disabled');
      const gemsKill = killSave.resources.gems;
      rf = await KEv.claimDoor(1);
      ok('клиент kill switch: дверь не открывается', rf.ok === false && killSave.resources.gems === gemsKill);
      ok('клиент kill switch: нет доступных наград',
        KEv.readySummary().ready === 0 && KEv.claimableKeys().length === 0);

      /* ================================================================ */
      /* 4. SaveSchema / cloud: additive-поле eventNy26                  */
      /* ================================================================ */
      const sctx = netCtx();
      vm.createContext(sctx);
      vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/save_schema.js'), 'utf8'), sctx, { filename: 'js/core/save_schema.js' });
      const Schema = sctx.Sky.SaveSchema;
      const rawSave = makeSave({
        name: 'ИгрокСхема00001',
        eventNy26: {
          v: 1, at: Date.now(),
          base: { attacks: 5, wins: 2, pvpWins: 1, pveStars: 3, pve3: 1, buildLevels: 4, tasks: 2 },
          extraPoints: 120, shared: true, intro: true, junk: 1
        }
      });
      ok('save_schema: eventNy26 проходит validate', Schema.validate(rawSave));
      const norm = Schema.normalize(rawSave);
      ok('save_schema: base и флаги сохраняются',
        norm.eventNy26 && norm.eventNy26.extraPoints === 120 &&
        norm.eventNy26.base.attacks === 5 && norm.eventNy26.shared === true &&
        norm.eventNy26.intro === true && !('junk' in norm.eventNy26), norm.eventNy26);
      const clampRaw = clone(rawSave);
      clampRaw.eventNy26.extraPoints = 999;
      ok('save_schema: normalize клампит extraPoints 400, validate отклоняет > 400',
        Schema.normalize(clampRaw).eventNy26.extraPoints === 400 &&
        Schema.validate(clampRaw) === false && Schema.problem(clampRaw) === 'bad_event');
      const badEv = clone(rawSave);
      badEv.eventNy26.extraPoints = 401;
      ok('save_schema: extraPoints > 400 отклоняется', Schema.validate(badEv) === false &&
        Schema.problem(badEv) === 'bad_event');
      const badEv2 = clone(rawSave);
      badEv2.eventNy26.shared = 'yes';
      ok('save_schema: невалидный shared отклоняется', Schema.validate(badEv2) === false);
      ok('cloud.saveProblem зеркалит проверку eventNy26',
        cloudModule.saveProblem(badEv) === 'save_bad_event' &&
        cloudModule.saveProblem(rawSave) === '');
      const oldSave = makeSave({ name: 'ИгрокСтарый0001' });
      delete oldSave.eventNy26;
      const normOld = Schema.normalize(oldSave);
      ok('save_schema: старый сейв без eventNy26 не ломается', normOld && !('eventNy26' in normOld));

      /* ================================================================ */
      /* 5. Аналитика и отсутствие чужих терминов                        */
      /* ================================================================ */
      const newEvents = [
        'event_open', 'advent_open', 'event_track_view', 'event_track_claim',
        'event_yearbook_open', 'event_yearbook_share', 'event_collection_unlock',
        'cosmetic_select'
      ];
      ok('аналитика: серверный словарь содержит новые события',
        newEvents.every((n) => analytics.EVENT_NAMES.has(n)));
      ok('аналитика: сервер принимает новые события без PII',
        newEvents.every((n) => !!analytics.sanitizeEvent({ name: n, props: { day: 3, late: 1, tier: 2, kind: 'badge', id: 'door' } }, Date.now())));
      const clientAnalytics = fs.readFileSync(path.join(ROOT, 'js/core/analytics.js'), 'utf8');
      ok('аналитика: клиентский словарь содержит новые события',
        newEvents.every((n) => new RegExp('\\b' + n + '\\s*:\\s*1').test(clientAnalytics)));

      const FORBIDDEN = [/clash/i, /supercell/i, /town\s*hall/i, /\bth\d*\b/i, /кристалл/i, /эликсир/i, /\bxp\b/i, /\bcoc\b/i];
      const visible = [];
      for (const d of events.doors) {
        if (d.cosmetic) visible.push(d.cosmetic.title);
      }
      for (const t of events.track) {
        if (t.cosmetic) visible.push(t.cosmetic.title);
      }
      for (const s of events.snowflakes) visible.push(s.title, s.desc);
      visible.push(events.snowAll.title, events.yearbook.title, events.yearbook.cosmetic.title);
      for (const it of serverCosmetics.ITEMS) visible.push(it.title);
      let forbiddenHit = null;
      for (const text of visible) {
        for (const re of FORBIDDEN) {
          if (re.test(text)) { forbiddenHit = text + ':' + re; break; }
        }
        if (forbiddenHit) break;
      }
      const newFiles = [
        'server/events.js', 'server/cosmetics.js', 'js/core/events.js', 'js/core/cosmetics.js',
        'js/ui/events.js', 'css/events.css'
      ];
      const FORBIDDEN_SRC = [/clash/i, /supercell/i, /town\s*hall/i, /кристалл/i, /эликсир/i];
      for (const rel of newFiles) {
        if (forbiddenHit) break;
        const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
        for (const re of FORBIDDEN_SRC) {
          if (re.test(src)) { forbiddenHit = rel + ':' + re; break; }
        }
      }
      ok('нет чужих терминов/брендов в новых файлах и названиях', !forbiddenHit, forbiddenHit);

      const uiEventsSrc = fs.readFileSync(path.join(ROOT, 'js/ui/events.js'), 'utf8');
      const welcomeSrc = fs.readFileSync(path.join(ROOT, 'js/ui/welcome.js'), 'utf8');
      ok('UI: приветствие события идёт через UI.enqueueNotice (event-ny26-intro)',
        /UI\.enqueueNotice\s*\(/.test(uiEventsSrc) && /event-ny26-intro/.test(uiEventsSrc));
      ok('UI: «Пока тебя не было» содержит строку и кнопку события',
        /welcome-ny26/.test(welcomeSrc) && /openEvent/.test(welcomeSrc) && /В событие/.test(welcomeSrc));
      ok('UI: сетка дверей, трек, снежинки и летопись в окне события',
        /ev-door-grid/.test(uiEventsSrc) && /ev-tab|data-ev-tab/.test(uiEventsSrc) &&
        /data-ev-action="tier"/.test(uiEventsSrc) && /snow-all/.test(uiEventsSrc) &&
        /yearbook-share/.test(uiEventsSrc));
      ok('UI: заложены хуки визуала (onVisual/emitVisual/body-класс)',
        typeof CE.onVisual === 'function' && typeof CE.emitVisual === 'function' &&
        /sky-event-active/.test(uiEventsSrc));
      const profileSrc = fs.readFileSync(path.join(ROOT, 'js/ui/profile.js'), 'utf8');
      ok('UI: в профиле есть выбор косметики title/badge/frame и источник',
        /data-cosmetic/.test(profileSrc) && /unlockedByKind/.test(profileSrc) &&
        /cosmeticSourceLabel/.test(profileSrc) && /cosmeticTitleWithSource/.test(profileSrc) &&
        /'сезон'/.test(profileSrc) && /'рейтинг'/.test(profileSrc) &&
        /'событие'/.test(profileSrc) && /'удержание'/.test(profileSrc));
      const evUiSrc2 = fs.readFileSync(path.join(ROOT, 'js/ui/events.js'), 'utf8');
      const battleSrc = fs.readFileSync(path.join(ROOT, 'js/battle/battle.js'), 'utf8');
      const stateSrc2 = fs.readFileSync(path.join(ROOT, 'js/core/state.js'), 'utf8');
      ok('UI: событие/бой показывают метку «Покоритель Метели», без старых титулов',
        /метка «Покоритель Метели»/.test(evUiSrc2) &&
        /метка «Покоритель Метели»/.test(battleSrc) &&
        !/титул «Покоритель Метели»/.test(evUiSrc2) &&
        !/титул «Покоритель Метели»/.test(battleSrc) &&
        /Летопись острова/.test(evUiSrc2) &&
        !/Летописец 2026»/.test(evUiSrc2.replace(/метка «Летописец 2026»/g, '')));
      ok('клиент: в серии подарка дня нет старого титула, возврат остаётся меткой',
        !/title_streak_keeper/.test(stateSrc2) &&
        /badge_returner/.test(stateSrc2));
      ok('API: Progress учитывает готовые награды события',
        /eventRewardsInfo/.test(fs.readFileSync(path.join(ROOT, 'js/core/progress.js'), 'utf8')) &&
        /eventReady/.test(fs.readFileSync(path.join(ROOT, 'js/core/progress.js'), 'utf8')));

      const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
      ok('index.html подключает новые модули и стили',
        indexHtml.includes('js/core/cosmetics.js') && indexHtml.includes('js/core/events.js') &&
        indexHtml.includes('js/ui/events.js') && indexHtml.includes('css/events.css'));
      ok('index.html: версия не менялась', (indexHtml.match(/\?v=20261218-4/g) || []).length > 20);
      ok('PAYMENTS.web остаётся false',
        /web:\s*false/.test(fs.readFileSync(path.join(ROOT, 'js/config.js'), 'utf8')));
    } finally {
      if (server) await new Promise((resolve) => server.close(resolve));
      events._resetForTests();
    }
  } finally {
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

  console.log('test_events: ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
