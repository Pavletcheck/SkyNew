#!/usr/bin/env node
/* SkyNew — CLI-сводка по данным сервера (без секретов и PII).
 *
 * Запуск:
 *   node tools/metrics.js [--dir <DATA_DIR>] [--json]
 *
 * DATA_DIR по умолчанию: ENV DATA_DIR или server/data.
 * Читает:
 *   analytics/*.jsonl   — события клиента и сервера (purchase/refund/charge/...)
 *   orders.json         — журнал заказов VK (голоса)
 *   web.json            — журнал заказов Prodamus (рубли)
 *   cloud/*.json        — облачные сейвы (число сохранений)
 *
 * Ошибки чтения/битые строки не роняют CLI: попадают в поле errors.
 */
'use strict';

const fs = require('fs');
const path = require('path');

function parseArgs(argv) {
  const out = { dir: '', json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = String(argv[i]);
    if (arg === '--json') out.json = true;
    else if (arg === '--dir' && i + 1 < argv.length) {
      out.dir = String(argv[++i]);
    } else if (arg.indexOf('--dir=') === 0) {
      out.dir = arg.slice(6);
    } else if (arg === '--help' || arg === '-h') {
      out.help = true;
    }
  }
  return out;
}

function readJsonSafe(file, errors) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    if (!raw.trim()) return null;
    return JSON.parse(raw);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    errors.push('не прочитан ' + path.basename(file) + ': ' + (err && err.message ? err.message : String(err)));
    return null;
  }
}

function loadCatalogs() {
  try {
    const pay = require('../server/payments.js');
    return {
      vk: pay.CATALOG || {},
      web: pay.PRODAMUS_CATALOG || {}
    };
  } catch (err) {
    return { vk: {}, web: {} };
  }
}

function collect(dir) {
  const errors = [];
  const catalog = loadCatalogs();

  /* ---------- аналитика ---------- */
  const analytics = {
    files: 0,
    events: 0,
    malformed: 0,
    byName: {},
    topEvents: [],
    activeClients: 0,
    firstAt: null,
    lastAt: null
  };
  const analyticsDir = path.join(dir, 'analytics');
  const clientIds = new Set();
  let files = [];
  try {
    files = fs.readdirSync(analyticsDir).filter((name) => /\.jsonl$/i.test(name)).sort();
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      errors.push('analytics/: ' + (err && err.message ? err.message : String(err)));
    }
    files = [];
  }
  for (const name of files) {
    analytics.files += 1;
    let raw;
    try {
      raw = fs.readFileSync(path.join(analyticsDir, name), 'utf8');
    } catch (err) {
      errors.push('analytics/' + name + ': ' + (err && err.message ? err.message : String(err)));
      continue;
    }
    const lines = raw.split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      let item;
      try {
        item = JSON.parse(line);
      } catch (err) {
        analytics.malformed += 1;
        continue;
      }
      if (!item || typeof item !== 'object' || typeof item.name !== 'string' || !item.name) {
        analytics.malformed += 1;
        continue;
      }
      const evName = item.name.trim().toLowerCase();
      analytics.events += 1;
      analytics.byName[evName] = (analytics.byName[evName] || 0) + 1;
      if (typeof item.ts === 'number' && isFinite(item.ts)) {
        if (analytics.firstAt == null || item.ts < analytics.firstAt) analytics.firstAt = item.ts;
        if (analytics.lastAt == null || item.ts > analytics.lastAt) analytics.lastAt = item.ts;
      }
      if (typeof item.cid === 'string' && /^[a-f0-9]{32}$/.test(item.cid)) {
        clientIds.add(item.cid);
      }
    }
  }
  analytics.activeClients = clientIds.size;
  analytics.topEvents = Object.keys(analytics.byName)
    .map((name) => ({ name: name, count: analytics.byName[name] }))
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1))
    .slice(0, 10);

  /* ---------- заказы VK (голоса) ---------- */
  const vk = {
    orders: 0,
    chargeable: 0,
    refunded: 0,
    other: 0,
    gemsChargeable: 0,
    gemsRefunded: 0,
    votesChargeable: 0,
    votesRefunded: 0
  };
  const ordersDoc = readJsonSafe(path.join(dir, 'orders.json'), errors);
  const ordersObj = ordersDoc && ordersDoc.orders && typeof ordersDoc.orders === 'object'
    ? ordersDoc.orders : {};
  for (const key of Object.keys(ordersObj)) {
    const order = ordersObj[key];
    if (!order || typeof order !== 'object') continue;
    vk.orders += 1;
    const cat = catalog.vk[order.item] || {};
    const gems = Math.max(0, Math.floor(Number(order.gems != null ? order.gems : cat.gems) || 0));
    const price = Math.max(0, Math.floor(Number(order.price != null ? order.price : cat.price) || 0));
    if (order.status === 'chargeable') {
      vk.chargeable += 1;
      vk.gemsChargeable += gems;
      vk.votesChargeable += price;
    } else if (order.status === 'refunded') {
      vk.refunded += 1;
      vk.gemsRefunded += gems;
      vk.votesRefunded += price;
    } else {
      vk.other += 1;
    }
  }

  /* ---------- Prodamus (рубли) ---------- */
  const web = {
    orders: 0,
    chargeable: 0,
    refunded: 0,
    other: 0,
    gemsChargeable: 0,
    gemsRefunded: 0,
    rubChargeable: 0,
    rubRefunded: 0,
    subscriptionsActive: 0,
    subscriptionsTotal: 0
  };
  const webDoc = readJsonSafe(path.join(dir, 'web.json'), errors);
  const webOrders = webDoc && webDoc.orders && typeof webDoc.orders === 'object'
    ? webDoc.orders : {};
  for (const key of Object.keys(webOrders)) {
    const order = webOrders[key];
    if (!order || typeof order !== 'object') continue;
    web.orders += 1;
    const cat = catalog.web[order.item] || {};
    const gems = Math.max(0, Math.floor(Number(order.gems != null ? order.gems : cat.gems) || 0));
    const price = Math.max(0, Math.floor(Number(order.price != null ? order.price : cat.price) || 0));
    if (order.status === 'chargeable') {
      web.chargeable += 1;
      web.gemsChargeable += gems;
      web.rubChargeable += price;
    } else if (order.status === 'refunded') {
      web.refunded += 1;
      web.gemsRefunded += gems;
      web.rubRefunded += price;
    } else {
      web.other += 1;
    }
  }
  const subs = webDoc && webDoc.subscriptions && typeof webDoc.subscriptions === 'object'
    ? webDoc.subscriptions : {};
  for (const key of Object.keys(subs)) {
    const rec = subs[key];
    if (!rec || typeof rec !== 'object') continue;
    web.subscriptionsTotal += 1;
    if (rec.active !== false) web.subscriptionsActive += 1;
  }

  /* ---------- облачные сейвы и игроки ---------- */
  const cloud = { files: 0, saves: 0, valid: 0, malformed: 0 };
  const cloudDir = path.join(dir, 'cloud');
  let cloudFiles = [];
  try {
    cloudFiles = fs.readdirSync(cloudDir).filter((name) => /\.json$/i.test(name) && name !== 'tokens.json');
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      errors.push('cloud/: ' + (err && err.message ? err.message : String(err)));
    }
    cloudFiles = [];
  }
  for (const name of cloudFiles) {
    cloud.files += 1;
    let rec;
    try {
      rec = JSON.parse(fs.readFileSync(path.join(cloudDir, name), 'utf8'));
    } catch (err) {
      cloud.malformed += 1;
      continue;
    }
    if (!rec || typeof rec !== 'object' || !rec.save || typeof rec.save !== 'object') {
      cloud.malformed += 1;
      continue;
    }
    cloud.valid += 1;
    if (Array.isArray(rec.save.buildings) && rec.save.buildings.length) cloud.saves += 1;
  }

  const playersDoc = readJsonSafe(path.join(dir, 'players.json'), errors);
  const vkPlayers = playersDoc && playersDoc.players && typeof playersDoc.players === 'object'
    ? Object.keys(playersDoc.players).length : 0;

  return {
    dir: dir,
    generatedAt: new Date().toISOString(),
    analytics: analytics,
    vk: vk,
    web: web,
    cloud: cloud,
    players: { vk: vkPlayers },
    errors: errors
  };
}

function printHuman(data) {
  const lines = [];
  lines.push('SkyNew metrics — ' + data.dir);
  lines.push('Сформировано: ' + data.generatedAt);
  lines.push('');
  lines.push('Аналитика: файлов ' + data.analytics.files + ', событий ' + data.analytics.events +
    ', битых строк ' + data.analytics.malformed +
    ', активных клиентов ' + data.analytics.activeClients);
  if (data.analytics.firstAt != null) {
    lines.push('  период: ' + new Date(data.analytics.firstAt).toISOString() +
      ' .. ' + new Date(data.analytics.lastAt).toISOString());
  }
  if (data.analytics.topEvents.length) {
    lines.push('  события по именам:');
    for (const item of data.analytics.topEvents) {
      lines.push('    ' + item.name + ': ' + item.count);
    }
  }
  lines.push('');
  lines.push('VK (голоса): заказов ' + data.vk.orders +
    ' (chargeable ' + data.vk.chargeable + ', refunded ' + data.vk.refunded +
    ', прочих ' + data.vk.other + ')');
  lines.push('  начислено: ' + data.vk.gemsChargeable + ' алм. / ' + data.vk.votesChargeable + ' голосов');
  lines.push('  возвращено: ' + data.vk.gemsRefunded + ' алм. / ' + data.vk.votesRefunded + ' голосов');
  lines.push('');
  lines.push('Prodamus (рубли): заказов ' + data.web.orders +
    ' (chargeable ' + data.web.chargeable + ', refunded ' + data.web.refunded +
    ', прочих ' + data.web.other + ')');
  lines.push('  начислено: ' + data.web.gemsChargeable + ' алм. / ' + data.web.rubChargeable + ' ₽');
  lines.push('  возвращено: ' + data.web.gemsRefunded + ' алм. / ' + data.web.rubRefunded + ' ₽');
  lines.push('  подписки: активных ' + data.web.subscriptionsActive +
    ' из ' + data.web.subscriptionsTotal);
  lines.push('');
  lines.push('Облако: сохранений ' + data.cloud.saves + ' (валидных записей ' +
    data.cloud.valid + ', битых ' + data.cloud.malformed + ')');
  lines.push('Игроки VK в players.json: ' + data.players.vk);
  if (data.errors.length) {
    lines.push('');
    lines.push('Предупреждения чтения (' + data.errors.length + '):');
    for (const err of data.errors.slice(0, 20)) lines.push('  - ' + err);
  }
  process.stdout.write(lines.join('\n') + '\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write('Использование: node tools/metrics.js [--dir <DATA_DIR>] [--json]\n');
    return;
  }
  const base = process.env.DATA_DIR
    ? path.resolve(process.cwd(), process.env.DATA_DIR)
    : path.join(__dirname, '..', 'server', 'data');
  const dir = args.dir ? path.resolve(process.cwd(), args.dir) : base;
  const data = collect(dir);
  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + '\n');
  else printHuman(data);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    process.stderr.write('metrics: ' + (err && err.stack ? err.stack : String(err)) + '\n');
    process.exitCode = 1;
  }
}

module.exports = { collect, parseArgs };
