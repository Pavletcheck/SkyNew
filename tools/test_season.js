#!/usr/bin/env node
/* Тесты сезонного пропуска SkyNew (js/core/season.js):
 * детерминизм сезона по дате, бесплатная косметика без P2W,
 * прогресс/разблокировка/выбор титула, отсутствие влияния на экономику,
 * устойчивость к пустому/битому сейву, отсутствие чужих терминов.
 *
 * Запуск:
 *   node tools/test_season.js
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'js/core/season.js');

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

function freshSeason(win) {
  const ctx = win || {};
  if (!ctx.window) ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(FILE, 'utf8'), ctx, { filename: 'js/core/season.js' });
  return (ctx.window.Sky && ctx.window.Sky.Season) || (ctx.Sky && ctx.Sky.Season);
}

function clone(v) { return JSON.parse(JSON.stringify(v)); }

function richSave() {
  return {
    resources: { gold: 1234, elixir: 777, dark: 55, gems: 88 },
    xp: 4321,
    trophies: 260,
    stats: { attacks: 12, wins: 8 },
    pve: { stars: { 1: 3, 2: 2, 3: 1 } },
    achievements: { first: 1, second: true, third: 0 },
    buildings: [{ type: 'citadel', level: 3 }, { type: 'yadrostrel', level: 2 },
      { type: 'wall', level: 1 }, { type: 'wall', level: 1 }],
    daily: { day: '2026-12-17' },
    settings: { sound: true }
  };
}

const FORBIDDEN = [
  'clash', 'supercell', 'town hall', 'citadel', 'кристалл', 'эликсир'
];

function hasForbidden(text) {
  const s = String(text || '').toLowerCase();
  if (FORBIDDEN.some((w) => s.includes(w))) return true;
  if (/(^|[^a-z])th\d*([^a-z]|$)/i.test(s)) return true;
  if (/(^|[^a-z])xp([^a-z]|$)/i.test(s)) return true;
  if (/(^|[^a-z])coc([^a-z]|$)/i.test(s)) return true;
  return false;
}

/* ------------------------------------------------------------------ */

test('модуль грузится в Node и в браузерном vm, экспортирует Sky.Season', () => {
  const prevSky = globalThis.Sky;
  try {
    delete require.cache[require.resolve(FILE)];
    require(FILE);
    const viaRequire = globalThis.Sky && globalThis.Sky.Season;
    assert.ok(viaRequire);
    for (const fn of ['seasonInfo', 'progressFor', 'unlocked', 'selectedTitle', 'setTitle']) {
      assert.equal(typeof viaRequire[fn], 'function', fn);
    }
  } finally {
    if (prevSky === undefined) delete globalThis.Sky;
    else globalThis.Sky = prevSky;
  }
  const viaVm = freshSeason({});
  assert.ok(viaVm);
  assert.equal(typeof viaVm.seasonInfo, 'function');
  assert.equal(typeof viaVm.setTitle, 'function');
});

test('сезон детерминирован по дате: id, название, границы месяца', () => {
  const S = freshSeason({});
  const t = Date.UTC(2026, 11, 17, 12, 30);
  const a = S.seasonInfo(t);
  const b = S.seasonInfo(t);
  assert.deepEqual(a, b);
  assert.equal(a.id, '2026-12');
  assert.match(a.title, /^Сезон «[^»]+»$/);
  assert.equal(a.startsAt, Date.UTC(2026, 11, 1));
  assert.equal(a.endsAt, Date.UTC(2027, 0, 1));
  assert.ok(a.startsAt <= t && t < a.endsAt);

  // Внутри месяца — тот же сезон, на границе — следующий.
  assert.equal(S.seasonInfo(Date.UTC(2026, 11, 1, 0, 0, 1)).id, a.id);
  assert.equal(S.seasonInfo(Date.UTC(2027, 0, 1, 0, 0, 0)).id, '2027-01');
  assert.notEqual(S.seasonInfo(Date.UTC(2027, 0, 1, 0, 0, 0)).startsAt, a.startsAt);

  // Название меняется по месяцам, но остаётся своим.
  const names = new Set();
  for (let m = 0; m < 12; m++) {
    const info = S.seasonInfo(Date.UTC(2026, m, 15));
    assert.equal(info.id, '2026-' + (m < 9 ? '0' : '') + (m + 1));
    assert.equal(info.startsAt, Date.UTC(2026, m, 1));
    assert.equal(info.endsAt, Date.UTC(2026, m + 1, 1));
    names.add(info.title);
  }
  assert.ok(names.size >= 3, 'названия сезонов должны чередоваться');
  assert.equal(S.seasonInfo(Date.UTC(2026, 3, 10)).id, '2026-04');
});

test('seasonInfo без аргумента и с битой датой не падает', () => {
  const S = freshSeason({});
  for (const arg of [undefined, null, NaN, 'not-a-date', {}, []]) {
    const info = S.seasonInfo(arg);
    assert.match(info.id, /^\d{4}-\d{2}$/);
    assert.ok(info.endsAt > info.startsAt);
    assert.match(info.title, /^Сезон «/);
  }
});

test('трек: 5–8 бесплатных косметических наград с порогами', () => {
  const S = freshSeason({});
  const info = S.seasonInfo(Date.UTC(2026, 11, 17));
  const items = info.items;
  assert.ok(Array.isArray(items));
  assert.ok(items.length >= 5 && items.length <= 8, 'items=' + items.length);
  assert.deepEqual(info.track, items);

  const ids = new Set();
  const titles = new Set();
  let prev = 0;
  for (const it of items) {
    assert.equal(typeof it.id, 'string');
    assert.ok(it.id.length > 0);
    assert.ok(!ids.has(it.id), 'дубль id ' + it.id);
    ids.add(it.id);
    assert.equal(it.cosmetic, true);
    assert.equal(typeof it.title, 'string');
    assert.ok(it.title.length > 0);
    assert.ok(!titles.has(it.title));
    titles.add(it.title);
    assert.equal(typeof it.desc, 'string');
    assert.ok(it.desc.length > 0);
    assert.equal(typeof it.icon, 'string');
    assert.ok(it.icon.length > 0);
    assert.ok(['title', 'badge', 'frame'].includes(it.kind), it.kind);
    assert.equal(typeof it.points, 'number');
    assert.ok(it.points > prev, 'пороги должны расти');
    assert.equal(it.threshold, it.points);
    prev = it.points;
    // Никаких ресурсов/валют/бонусов в описании награды.
    assert.equal(/(gems|gold|elixir|dark|алмаз|золот|опыт|xp|урон|брон|сила|бонус к добыче)/i.test(it.desc), false);
    assert.equal(/purchase|купить|цена|подписк/i.test(it.desc), false);
  }
  assert.ok(items.some((it) => it.kind === 'title'));
  assert.ok(items.some((it) => it.kind === 'badge'));
  assert.ok(items.some((it) => it.kind === 'frame'));
  assert.ok(items.some((it) => it.title === 'Ветер перемен'));
  assert.ok(items.some((it) => it.title === 'Хранитель неба'));
  assert.ok(items.some((it) => it.title === 'Гроза морей'));
});

test('в названиях и описаниях нет чужих терминов', () => {
  const S = freshSeason({});
  for (let m = 0; m < 24; m++) {
    const info = S.seasonInfo(Date.UTC(2026, m, 5));
    assert.equal(hasForbidden(info.title), false, info.title);
    for (const it of info.items) {
      assert.equal(hasForbidden(it.id), false, it.id);
      assert.equal(hasForbidden(it.title), false, it.title);
      assert.equal(hasForbidden(it.desc), false, it.desc);
      assert.equal(hasForbidden(it.icon), false, it.icon);
    }
  }
  const src = fs.readFileSync(FILE, 'utf8');
  assert.equal(hasForbidden(src.replace(/\/\*[\s\S]*?\*\//g, '')), false);
});

test('progressFor: считает из безопасных полей и не мутирует сейв', () => {
  const S = freshSeason({});
  const save = richSave();
  const before = clone(save);
  // Глубоко замораживаем: любая запись бросит исключение в strict-режиме.
  (function deepFreeze(o) {
    if (!o || typeof o !== 'object') return o;
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
    return o;
  })(save);
  const fresh = S.progressFor(save);
  assert.equal(Number.isInteger(fresh), true);
  assert.ok(fresh > 0);
  assert.equal(S.progressFor(save), fresh, 'детерминированно');
  assert.deepEqual(clone(save), before);
  assert.deepEqual(S.unlocked(save), S.unlocked(save));
});

test('progressFor: больше активности — больше очков и наград', () => {
  const S = freshSeason({});
  const empty = { resources: {}, stats: {}, pve: { stars: {} }, achievements: {}, buildings: [] };
  assert.equal(S.progressFor(empty), 0);
  assert.equal(S.unlocked(empty).length, 0);

  const a = richSave();
  const b = clone(a);
  b.stats.attacks += 5;
  b.stats.wins += 2;
  b.pve.stars[4] = 3;
  b.trophies += 100;
  b.achievements.more = 1;
  b.buildings.push({ type: 'wall', level: 1 });
  assert.ok(S.progressFor(b) > S.progressFor(a));

  assert.ok(S.unlocked(a).length >= 1);
  const item0 = S.seasonInfo(Date.UTC(2026, 11, 17)).items[0];
  assert.ok(S.unlocked(a).includes(item0.id));
});

test('unlocked: выдаёт ровно награды с достигнутым порогом', () => {
  const S = freshSeason({});
  const info = S.seasonInfo(Date.UTC(2026, 11, 17));
  const maxed = richSave();
  maxed.stats.attacks = 1000;
  maxed.stats.wins = 1000;
  maxed.trophies = 5000;
  maxed.pve.stars = { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3 };
  maxed.achievements = { a: 1, b: 1, c: 1, d: 1, e: 1 };
  maxed.buildings = new Array(60).fill({ type: 'wall', level: 1 });
  const ids = S.unlocked(maxed);
  assert.deepEqual(ids, info.items.map((it) => it.id));

  // Ровно порог первой награды даёт только её.
  const rare = { stats: { attacks: 10 }, pve: {}, achievements: {}, buildings: [] };
  const pts = S.progressFor(rare);
  assert.equal(pts, Math.min(150, 20));
  const first = info.items[0];
  assert.ok(S.unlocked(rare).includes(first.id));
  // Не мутирует сейв.
  const before = clone(rare);
  S.unlocked(rare);
  assert.deepEqual(rare, before);
});

test('setTitle: только разблокированный титул; рамки/метки и мусор отклоняются', () => {
  const S = freshSeason({});
  const info = S.seasonInfo(Date.UTC(2026, 11, 17));
  const save = richSave();
  const points = S.progressFor(save);
  const title = info.items.find((it) => it.kind === 'title');
  assert.ok(title && points >= title.points, 'в тестовом сейве титул должен быть открыт');

  const res = S.setTitle(save, title.id);
  assert.deepEqual(clone(res), { ok: true, title: title.id });
  assert.equal(save.cosmetics.title, title.id);
  assert.equal(S.selectedTitle(save), title.id);

  const lockedTitle = info.items.find((it) => it.kind === 'title' && it.points > points);
  if (lockedTitle) {
    const bad = S.setTitle(save, lockedTitle.id);
    assert.equal(bad.ok, false);
    assert.equal(typeof bad.error, 'string');
    assert.equal(save.cosmetics.title, title.id, 'неудачный выбор не меняет титул');
  }

  const frame = info.items.find((it) => it.kind === 'frame');
  const nf = S.setTitle(save, frame.id);
  assert.equal(nf.ok, false);
  assert.equal(typeof nf.error, 'string');
  assert.equal(save.cosmetics.title, title.id);

  assert.equal(S.setTitle(save, 'nope').ok, false);
  assert.equal(S.setTitle(save, 123).ok, false);
  assert.equal(S.setTitle(save, '__proto__').ok, false);
  assert.equal(save.cosmetics.title, title.id);
});

test('setTitle: очистка выбора удаляет только cosmetics.title', () => {
  const S = freshSeason({});
  const info = S.seasonInfo(Date.UTC(2026, 11, 17));
  const title = info.items.find((it) => it.kind === 'title');
  const save = richSave();
  save.stats.wins = 100;
  S.setTitle(save, title.id);
  assert.equal(S.selectedTitle(save), title.id);

  const cleared = S.setTitle(save, null);
  assert.equal(cleared.ok, true);
  assert.equal(cleared.title, null);
  assert.equal(S.selectedTitle(save), null);
  assert.equal(Object.prototype.hasOwnProperty.call(save, 'cosmetics'), false);
});

test('setTitle: мутирует только cosmetics, экономика и статистика не меняются', () => {
  const S = freshSeason({});
  const info = S.seasonInfo(Date.UTC(2026, 11, 17));
  const title = info.items.find((it) => it.kind === 'title');
  const save = richSave();
  save.stats.wins = 100;
  const before = clone(save);

  const res = S.setTitle(save, title.id);
  assert.equal(res.ok, true);

  // Все поля, кроме cosmetics, идентичны.
  const after = clone(save);
  delete after.cosmetics;
  assert.deepEqual(after, before);
  assert.deepEqual(clone(save.cosmetics), { title: title.id });

  // Повторный выбор/снятие не создают ресурсов и не трогают их.
  S.setTitle(save, null);
  const afterClear = clone(save);
  assert.deepEqual(afterClear, before);
  assert.equal(save.resources.gems, before.resources.gems);
  assert.equal(save.xp, before.xp);
  assert.equal(save.trophies, before.trophies);
});

test('selectedTitle: только известный титул, иначе null', () => {
  const S = freshSeason({});
  const info = S.seasonInfo(Date.UTC(2026, 11, 17));
  const title = info.items.find((it) => it.kind === 'title');
  const frame = info.items.find((it) => it.kind === 'frame');

  assert.equal(S.selectedTitle(null), null);
  assert.equal(S.selectedTitle(undefined), null);
  assert.equal(S.selectedTitle({}), null);
  assert.equal(S.selectedTitle({ cosmetics: null }), null);
  assert.equal(S.selectedTitle({ cosmetics: [] }), null);
  assert.equal(S.selectedTitle({ cosmetics: { title: 'unknown' } }), null);
  assert.equal(S.selectedTitle({ cosmetics: { title: frame.id } }), null);
  assert.equal(S.selectedTitle({ cosmetics: { title: 42 } }), null);
  assert.equal(S.selectedTitle({ cosmetics: { title: title.id } }), title.id);
});

test('selectedTitle согласуется с общим Sky.Cosmetics.selected (включая рейтинговый)', () => {
  const ctx = {};
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(FILE, 'utf8'), ctx, { filename: 'js/core/season.js' });
  ctx.Sky.Cosmetics = {
    selected: function (save) {
      return { title: save && save.cosmetics ? save.cosmetics.title : null, badge: null, frame: null };
    }
  };
  assert.equal(ctx.Sky.Season.selectedTitle({ cosmetics: { title: 'title_rating_week_storm' } }),
    'title_rating_week_storm');
  assert.equal(ctx.Sky.Season.selectedTitle({ cosmetics: { title: 'title_wind' } }), 'title_wind');
  ctx.Sky.Cosmetics.selected = function () { return { title: null, badge: null, frame: null }; };
  assert.equal(ctx.Sky.Season.selectedTitle({ cosmetics: { title: 'title_wind' } }), null);
});

test('устойчивость к пустому и битому save', () => {
  const S = freshSeason({});
  const broken = [
    null, undefined, 0, 'x', [], {},
    { stats: null, pve: null, achievements: 5, buildings: 'x', trophies: 'NaN' },
    { stats: { attacks: -5, wins: 'abc' }, pve: { stars: { 1: 'bad', 2: -3, 3: 99 } },
      achievements: [1, 0, null], buildings: null, trophies: -100 },
    { game: null },
    { game: {} }
  ];
  for (const save of broken) {
    assert.doesNotThrow(() => {
      const p = S.progressFor(save);
      assert.ok(Number.isInteger(p) && p >= 0);
      assert.ok(Array.isArray(S.unlocked(save)));
      S.selectedTitle(save);
    });
  }
  assert.equal(S.progressFor(null), 0);
  assert.equal(S.unlocked(null).length, 0);
  assert.equal(S.selectedTitle(null), null);

  assert.equal(S.setTitle(null, 'title_wind').ok, false);
  assert.equal(S.setTitle(undefined, 'title_wind').ok, false);
  assert.equal(S.setTitle([], 'title_wind').ok, false);
  const empty = {};
  const r = S.setTitle(empty, 'title_wind');
  assert.equal(r.ok, false, 'на пустом сейве титул ещё не открыт');
  assert.equal(Object.prototype.hasOwnProperty.call(empty, 'cosmetics'), false);
  assert.equal(S.selectedTitle({ cosmetics: { title: 'title_wind' } }), 'title_wind');
});

test('progressFor принимает обёртку { game: save }', () => {
  const S = freshSeason({});
  const inner = richSave();
  const wrapped = { game: inner };
  assert.equal(S.progressFor(wrapped), S.progressFor(inner));
  const title = S.seasonInfo(Date.UTC(2026, 11, 17)).items.find((it) => it.kind === 'title');
  inner.stats.wins = 100;
  assert.equal(S.setTitle(wrapped, title.id).ok, true);
  assert.equal(inner.cosmetics.title, title.id);
});

test('модуль не использует сеть, таймеры и покупки', () => {
  const src = fs.readFileSync(FILE, 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  for (const banned of ['fetch', 'XMLHttpRequest', 'sendBeacon', 'WebSocket',
    'localStorage', 'sessionStorage', 'setTimeout', 'setInterval',
    'payment', 'buyItem', 'createWebPayment', 'resources.gems', 'resources.gold']) {
    assert.equal(code.includes(banned), false, 'не должно быть ' + banned);
  }
  // В vm без сети и таймеров API работает.
  const ctx = { window: {} };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const info = ctx.Sky.Season.seasonInfo(Date.UTC(2026, 11, 17));
  assert.equal(info.id, '2026-12');
  assert.equal(ctx.Sky.Season.progressFor({ stats: { attacks: 3 } }), 6);
});

/* ------------------------------------------------------------------ */

function main() {
  let passed = 0;
  const failed = [];
  for (const item of tests) {
    try {
      item.fn();
      passed += 1;
      console.log('ok ' + passed + ' - ' + item.name);
    } catch (err) {
      failed.push({ name: item.name, err });
      console.error('not ok - ' + item.name);
      console.error('  ' + String(err && err.stack ? err.stack : err).replace(/\n/g, '\n  '));
    }
  }
  console.log('');
  console.log('Итог: ' + passed + ' ok, ' + failed.length + ' fail');
  if (failed.length > 0) process.exitCode = 1;
}

main();
