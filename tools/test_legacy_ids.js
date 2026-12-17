#!/usr/bin/env node
/* SkyNew — миграция легаси-id ассетов (до 20261217-4):
 * старые сейвы клиента и сервера должны загружаться без потери прогресса.
 * Запуск: node tools/test_legacy_ids.js
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL:', name, info === undefined ? '' : JSON.stringify(info));
}

const ctx = { console, Math, Date, Number, Object, Array, JSON, String, Map, Set };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['js/config.js', 'js/core/save_schema.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const Schema = ctx.window.Sky.SaveSchema;

function legacySave() {
  return {
    v: 1,
    name: 'Старый',
    playerId: 'b'.repeat(32),
    createdAt: 1,
    lastSeen: 1,
    lastDaily: 0,
    lastAd: 0,
    nextUid: 10,
    buildings: [
      { uid: 1, type: 'townhall', x: 20, y: 20, level: 3 },
      { uid: 2, type: 'archer_tower', x: 18, y: 18, level: 2 },
      { uid: 3, type: 'hidden_tesla', x: 22, y: 22, level: 1 },
      { uid: 4, type: 'spell_factory', x: 16, y: 16, level: 1 },
      { uid: 5, type: 'elixir_collector', x: 24, y: 24, level: 1 }
    ],
    resources: { gold: 1234, elixir: 567, dark: 0, gems: 55 },
    xp: 500,
    army: { hog: 4, goblin: 2, knight: 3 },
    training: [{ unitId: 'hog', count: 2, startAt: 1, endAt: 2 }],
    research: { levels: { hog: 2, goblin: 1 }, spells: { levels: { rage: 1 }, job: null } },
    presets: [{ name: 'Рецепт 1', army: { archer: 5, wall_breaker: 2 } }, null, null],
    achievements: { spell_factory: 1, th5: 1 },
    rewardLedger: {
      'ach:spell_factory': { at: 1, reward: { gems: 3, xp: 10 } },
      'level:2': { at: 2, reward: { gems: 5 } }
    },
    xpAwards: { 'ach:spell_factory': 1, 'build:1:2': 1 },
    quests: { claimed: { spell_factory: true, knights: true } },
    stats: {},
    obstacles: [],
    lastObstacle: 1
  };
}

/* Клиент: валидность старого сейва и миграция id/ключей. */
{
  const old = legacySave();
  ok('client: старый сейв проходит validate', Schema.validate(old) === true);
  const g = Schema.normalize(old);
  ok('client: normalize не падает', !!g);
  ok('client: здания переведены на новые id',
    g.buildings.map(b => b.type).join(',') === 'citadel,arbalest_tower,lightning_rod,spell_cauldron,cloud_catcher',
    g.buildings.map(b => b.type));
  ok('client: армия переведена', g.army.kavaleriya === 4 && g.army.skripun === 2 && g.army.knight === 3 && !g.army.hog,
    g.army);
  ok('client: очередь тренировки переведена', g.training[0].unitId === 'kavaleriya', g.training[0]);
  ok('client: исследования переведены', g.research.levels.kavaleriya === 2 && g.research.levels.skripun === 1 &&
    g.research.spells.levels.rage === 1, g.research);
  ok('client: пресеты переведены', g.presets[0].army.arbalest === 5 && g.presets[0].army.gromoboy === 2, g.presets);
  ok('client: достижение spell_factory мигрировано', g.achievements.spell_cauldron === 1 && g.achievements.th5 === 1 && !g.achievements.spell_factory, g.achievements);
  ok('client: rewardLedger ключ мигрирован, остальные сохранены',
    !!g.rewardLedger['ach:spell_cauldron'] && !!g.rewardLedger['level:2'] && !g.rewardLedger['ach:spell_factory'],
    Object.keys(g.rewardLedger));
  ok('client: xpAwards мигрированы', !!g.xpAwards['ach:spell_cauldron'] && !!g.xpAwards['build:1:2'] && !g.xpAwards['ach:spell_factory'], g.xpAwards);
  ok('client: quests.claimed мигрированы', g.quests.claimed.spell_cauldron === true && g.quests.claimed.knights === true, g.quests.claimed);
  ok('client: вложенные объекты старого сейва не испорчены', old.buildings[0].type === 'townhall' && old.army.hog === 4);
  ok('client: повторная нормализация идемпотентна', JSON.stringify(Schema.normalize(g)) === JSON.stringify(Schema.normalize(Schema.normalize(old))));
}

/* Сервер: CloudStore мигрирует старую запись при чтении и старый сейв при put. */
const { CloudStore } = require('../server/cloud.js');
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-legacy-'));
  const store = new CloudStore({ dir });
  const player = 'web:' + 'ab'.repeat(16);
  const token = 'cd'.repeat(32);
  store.register(player, token);
  const file = path.join(dir, crypto.createHash('sha256').update(player).digest('hex') + '.json');
  const legacy = legacySave();
  legacy.buildings = legacy.buildings.map(b => ({ uid: b.uid, type: b.type, x: b.x, y: b.y, level: b.level }));
  const record = {
    version: 1, player, rev: 3, updated_at: new Date().toISOString(),
    delivered: {}, revoked: {},
    economy: { ledger: { 'ach:spell_factory': { gems: 3, xp: 10, at: 1, key: 'ach:spell_factory' }, 'level:2': { gems: 5, at: 2 } } },
    save: legacy
  };
  fs.writeFileSync(file, JSON.stringify(record, null, 2));

  const peeked = store.peek(player);
  ok('server: peek мигрирует здания', peeked && peeked.save.buildings[0].type === 'citadel' &&
    peeked.save.buildings[2].type === 'lightning_rod', peeked && peeked.save.buildings.map(b => b.type));
  ok('server: peek мигрирует армию и журнал наград', peeked.save.army.kavaleriya === 4 &&
    !!peeked.save.rewardLedger['ach:spell_cauldron'], peeked.save.army);
  const meta = store.peekMeta(player);
  ok('server: peekMeta мигрирует record.economy.ledger', meta && meta.economy &&
    !!meta.economy.ledger['ach:spell_cauldron'] && !meta.economy.ledger['ach:spell_factory'],
    meta && meta.economy && Object.keys(meta.economy.ledger));
  const all = store.saves();
  ok('server: saves() отдаёт мигрированные сейвы', all.length === 1 && all[0].save.buildings[0].type === 'citadel' &&
    !!all[0].economy.ledger['ach:spell_cauldron'], all.map(r => r.save.buildings[0].type));
  const got = store.get(player);
  ok('server: get отдаёт мигрированный сейв', got.ok && got.save.buildings[0].type === 'citadel' &&
    got.save.army.kavaleriya === 4, got.save && got.save.buildings[0]);

  // Старый клиент пушит сейв со старыми id — сервер принимает и сохраняет новые.
  const p2 = 'web:' + 'ef'.repeat(16);
  store.register(p2, token);
  const legacy2 = legacySave();
  legacy2.name = 'Другой';
  const put = store.put(p2, 0, legacy2);
  ok('server: put старого сейва принимается', put.ok === true && put.rev === 1, put);
  const fresh = store.peek(p2);
  ok('server: после put на диске новые id', fresh && fresh.save.buildings[0].type === 'citadel' &&
    fresh.save.army.kavaleriya === 4 && !!fresh.save.rewardLedger['ach:spell_cauldron'],
    fresh && fresh.save.buildings[0]);
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('test_legacy_ids: ' + pass + ' passed, ' + fail + ' failed');
if (fail > 0) process.exit(1);
