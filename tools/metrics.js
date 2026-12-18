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
  const DAY_MS = 24 * 3600 * 1000;
  const cidStats = new Map();
  let maxDataDay = null;
  const retentionCounters = {
    returnVisit3Events: 0,
    returnGiftClaimEvents: 0,
    welcomeBackOpenEvents: 0,
    dailyPrizeClaimEvents: 0,
    dailyPrizeResetEvents: 0,
    onboardStepEvents: 0,
    onboardCompleteEvents: 0,
    tutorialStepEvents: 0
  };
  const tutorialStepEventCounts = {};
  function cidEntry(cid) {
    let e = cidStats.get(cid);
    if (!e) {
      e = {
        firstTs: 0, lastTs: 0, days: new Set(),
        maxTutorial: 0, tutorialStarted: false,
        battles: 0, wins: 0,
        returnVisit3: false, returned3ByGap: false,
        maxDailyPrizeDay: 0, dailyPrizeResets: 0, dailyPrizeStarted: false,
        maxOnboardStep: 0, onboardComplete: false
      };
      cidStats.set(cid, e);
    }
    return e;
  }
  function toNum(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  }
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
      let ts = typeof item.ts === 'number' && isFinite(item.ts) && item.ts > 0 ? item.ts : NaN;
      if (!Number.isFinite(ts)) {
        const m = /^(\d{4}-\d{2}-\d{2})/.exec(name);
        if (m) {
          const fallback = Date.parse(m[1] + 'T00:00:00Z');
          if (Number.isFinite(fallback)) ts = fallback;
        }
      }
      if (Number.isFinite(ts)) {
        if (analytics.firstAt == null || ts < analytics.firstAt) analytics.firstAt = ts;
        if (analytics.lastAt == null || ts > analytics.lastAt) analytics.lastAt = ts;
      }
      const props = (item.props && typeof item.props === 'object' && !Array.isArray(item.props))
        ? item.props : {};
      if (evName === 'tutorial_step') {
        retentionCounters.tutorialStepEvents += 1;
        const step = toNum(props.step);
        if (Number.isFinite(step)) {
          const key = String(Math.floor(step));
          tutorialStepEventCounts[key] = (tutorialStepEventCounts[key] || 0) + 1;
        }
      } else if (evName === 'return_visit') {
        if (toNum(props.days) >= 3) retentionCounters.returnVisit3Events += 1;
      } else if (evName === 'return_gift_claim') {
        retentionCounters.returnGiftClaimEvents += 1;
      } else if (evName === 'welcome_back_open') {
        retentionCounters.welcomeBackOpenEvents += 1;
      } else if (evName === 'daily_prize_claim') {
        retentionCounters.dailyPrizeClaimEvents += 1;
        if (props.reset === true) retentionCounters.dailyPrizeResetEvents += 1;
      } else if (evName === 'onboard_step') {
        retentionCounters.onboardStepEvents += 1;
      } else if (evName === 'onboard_complete') {
        retentionCounters.onboardCompleteEvents += 1;
      }
      if (typeof item.cid === 'string' && /^[a-f0-9]{32}$/.test(item.cid)) {
        clientIds.add(item.cid);
        if (Number.isFinite(ts)) {
          const c = cidEntry(item.cid);
          if (!c.firstTs || ts < c.firstTs) c.firstTs = ts;
          if (ts > c.lastTs) c.lastTs = ts;
          const dayNum = Math.floor(ts / DAY_MS);
          c.days.add(dayNum);
          if (maxDataDay == null || dayNum > maxDataDay) maxDataDay = dayNum;
          if (evName === 'session_start') {
            const tut = toNum(props.tut);
            if (Number.isFinite(tut)) {
              if (tut >= 1) c.tutorialStarted = true;
              if (tut > c.maxTutorial) c.maxTutorial = Math.floor(tut);
            }
          } else if (evName === 'tutorial_step') {
            const step = toNum(props.step);
            if (Number.isFinite(step)) {
              c.tutorialStarted = true;
              if (step > c.maxTutorial) c.maxTutorial = Math.floor(step);
            }
          } else if (evName === 'battle_start') {
            c.battles += 1;
          } else if (evName === 'battle_end') {
            c.battles += 1;
            const stars = toNum(props.stars);
            if (props.win === true || (Number.isFinite(stars) && stars > 0)) c.wins += 1;
          } else if (evName === 'return_visit') {
            if (toNum(props.days) >= 3) c.returnVisit3 = true;
          } else if (evName === 'return_gift_claim') {
            if (toNum(props.days) >= 3) c.returnVisit3 = true;
          } else if (evName === 'daily_prize_claim') {
            c.dailyPrizeStarted = true;
            const day = toNum(props.day);
            if (Number.isFinite(day) && day > c.maxDailyPrizeDay) {
              c.maxDailyPrizeDay = Math.min(7, Math.floor(day));
            }
            if (props.reset === true) c.dailyPrizeResets += 1;
          } else if (evName === 'onboard_step') {
            const step = toNum(props.step);
            if (Number.isFinite(step)) {
              const n = Math.floor(step);
              if (n > c.maxOnboardStep) c.maxOnboardStep = n;
              if (n >= 7) c.onboardComplete = true;
            }
          } else if (evName === 'onboard_complete') {
            c.onboardComplete = true;
          }
        }
      }
    }
  }
  analytics.activeClients = clientIds.size;
  analytics.topEvents = Object.keys(analytics.byName)
    .map((name) => ({ name: name, count: analytics.byName[name] }))
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1))
    .slice(0, 10);

  /* ---------- удержание: когорты, воронка, возвраты, серии ---------- */
  function round4(v) { return Math.round(v * 10000) / 10000; }
  function rateOf(part, whole) { return whole > 0 ? round4(part / whole) : 0; }

  const firstDays = new Map();
  let players = 0;
  let tutorialStarted = 0;
  let tutorialCompleted = 0;
  let firstBattle = 0;
  let firstWin = 0;
  let multiDayPlayers = 0;
  let gap3PlusPlayers = 0;
  let returned3PlusPlayers = 0;
  let activeStreak3Players = 0;
  let activeStreak7Players = 0;
  let dailyPrizePlayers = 0;
  let dailyPrizeDay3Players = 0;
  let dailyPrizeDay7Players = 0;
  let dailyPrizeResetPlayers = 0;
  let onboardStartedPlayers = 0;
  let onboardCompletedPlayers = 0;
  const dayGroups = new Map();

  for (const c of cidStats.values()) {
    players += 1;
    if (c.tutorialStarted) tutorialStarted += 1;
    if (c.maxTutorial >= 6) tutorialCompleted += 1;
    if (c.battles > 0) firstBattle += 1;
    if (c.wins > 0) firstWin += 1;
    if (c.days.size >= 2) multiDayPlayers += 1;

    const sortedDays = Array.from(c.days).sort((a, b) => a - b);
    let gap3 = false;
    let run = 0;
    let bestRun = 0;
    let prev = null;
    for (const d of sortedDays) {
      if (prev != null) {
        const diff = d - prev;
        if (diff >= 3) gap3 = true;
        if (diff === 1) run += 1; else run = 1;
      } else {
        run = 1;
      }
      if (run > bestRun) bestRun = run;
      prev = d;
    }
    if (gap3) gap3PlusPlayers += 1;
    if (c.returnVisit3 || gap3) returned3PlusPlayers += 1;
    if (bestRun >= 3) activeStreak3Players += 1;
    if (bestRun >= 7) activeStreak7Players += 1;
    if (c.dailyPrizeStarted || c.maxDailyPrizeDay > 0) dailyPrizePlayers += 1;
    if (c.maxDailyPrizeDay >= 3) dailyPrizeDay3Players += 1;
    if (c.maxDailyPrizeDay >= 7) dailyPrizeDay7Players += 1;
    if (c.dailyPrizeResets > 0) dailyPrizeResetPlayers += 1;
    if (c.maxOnboardStep >= 1) onboardStartedPlayers += 1;
    if (c.onboardComplete) onboardCompletedPlayers += 1;

    if (c.firstTs > 0) {
      const fd = Math.floor(c.firstTs / DAY_MS);
      firstDays.set(fd, (firstDays.get(fd) || 0) + 1);
      if (!dayGroups.has(fd)) dayGroups.set(fd, []);
      dayGroups.get(fd).push(c);
    }
  }

  const COHORT_DAYS = [1, 3, 7, 14];
  const cohorts = {};
  for (const n of COHORT_DAYS) {
    let eligible = 0;
    let retained = 0;
    for (const c of cidStats.values()) {
      if (!(c.firstTs > 0)) continue;
      const fd = Math.floor(c.firstTs / DAY_MS);
      if (maxDataDay == null || maxDataDay < fd + n) continue;
      eligible += 1;
      if (c.days.has(fd + n)) retained += 1;
    }
    cohorts['d' + n] = {
      eligible: eligible,
      retained: retained,
      rate: rateOf(retained, eligible)
    };
  }
  const cohortsByDay = {};
  const dayKeys = Array.from(dayGroups.keys()).sort((a, b) => a - b);
  for (const fd of dayKeys) {
    const list = dayGroups.get(fd);
    const key = new Date(fd * DAY_MS).toISOString().slice(0, 10);
    const row = { size: list.length };
    for (const n of COHORT_DAYS) {
      const matured = maxDataDay != null && maxDataDay >= fd + n;
      let retained = 0;
      for (const c of list) if (c.days.has(fd + n)) retained += 1;
      row['d' + n] = {
        eligible: matured ? list.length : 0,
        retained: matured ? retained : 0,
        rate: matured ? rateOf(retained, list.length) : 0
      };
    }
    cohortsByDay[key] = row;
  }

  const retention = {
    players: players,
    newPlayers: firstDays.size ? players : 0,
    cohorts: cohorts,
    cohortsByDay: cohortsByDay,
    funnel: {
      players: players,
      tutorialStarted: tutorialStarted,
      tutorialCompleted: tutorialCompleted,
      tutorialCompletedRate: rateOf(tutorialCompleted, players),
      tutorialStepEvents: retentionCounters.tutorialStepEvents,
      tutorialSteps: tutorialStepEventCounts,
      firstBattle: firstBattle,
      firstBattleRate: rateOf(firstBattle, players),
      firstWin: firstWin,
      firstWinRate: rateOf(firstWin, players)
    },
    returns: {
      multiDayPlayers: multiDayPlayers,
      gap3PlusPlayers: gap3PlusPlayers,
      returned3PlusPlayers: returned3PlusPlayers,
      shareAfter3Plus: rateOf(returned3PlusPlayers, multiDayPlayers),
      returnVisit3Events: retentionCounters.returnVisit3Events,
      returnGiftClaims: retentionCounters.returnGiftClaimEvents,
      welcomeBackOpens: retentionCounters.welcomeBackOpenEvents
    },
    dailyPrize: {
      claimEvents: retentionCounters.dailyPrizeClaimEvents,
      resetEvents: retentionCounters.dailyPrizeResetEvents,
      playersClaimed: dailyPrizePlayers,
      reachedDay3Players: dailyPrizeDay3Players,
      reachedDay7Players: dailyPrizeDay7Players,
      day7ReachRate: rateOf(dailyPrizeDay7Players, dailyPrizePlayers),
      resetPlayers: dailyPrizeResetPlayers
    },
    streaks: {
      activeStreak3Players: activeStreak3Players,
      activeStreak7Players: activeStreak7Players,
      activeShare3: rateOf(activeStreak3Players, players),
      activeShare7: rateOf(activeStreak7Players, players),
      claimDay3Players: dailyPrizeDay3Players,
      claimDay7Players: dailyPrizeDay7Players,
      claimShare3: rateOf(dailyPrizeDay3Players, players),
      claimShare7: rateOf(dailyPrizeDay7Players, players),
      dailyPrizeClaimEvents: retentionCounters.dailyPrizeClaimEvents
    },
    onboard: {
      startedPlayers: onboardStartedPlayers,
      completedPlayers: onboardCompletedPlayers,
      completionRate: rateOf(onboardCompletedPlayers, onboardStartedPlayers),
      stepEvents: retentionCounters.onboardStepEvents,
      completeEvents: retentionCounters.onboardCompleteEvents
    }
  };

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
    retention: retention,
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
  if (data.retention) {
    const r = data.retention;
    const c = r.cohorts || {};
    lines.push('  удержание: игроков ' + r.players +
      ', D1 ' + (c.d1 ? (c.d1.retained + '/' + c.d1.eligible + ' = ' + Math.round(c.d1.rate * 100) + '%') : '0') +
      ', D3 ' + (c.d3 ? (c.d3.retained + '/' + c.d3.eligible + ' = ' + Math.round(c.d3.rate * 100) + '%') : '0') +
      ', D7 ' + (c.d7 ? (c.d7.retained + '/' + c.d7.eligible + ' = ' + Math.round(c.d7.rate * 100) + '%') : '0') +
      ', D14 ' + (c.d14 ? (c.d14.retained + '/' + c.d14.eligible + ' = ' + Math.round(c.d14.rate * 100) + '%') : '0'));
    const f = r.funnel || {};
    lines.push('  воронка: туториал ' + f.tutorialCompleted + '/' + f.players +
      ', первый бой ' + f.firstBattle + '/' + f.players +
      ', первая победа ' + f.firstWin + '/' + f.players);
    const ret = r.returns || {};
    lines.push('  возвраты 3+ дней: ' + ret.returned3PlusPlayers + '/' + ret.multiDayPlayers +
      ' (' + Math.round((ret.shareAfter3Plus || 0) * 100) + '%)');
    const s = r.streaks || {};
    const dp = r.dailyPrize || {};
    lines.push('  серии: 3+ дней ' + s.activeStreak3Players + ', 7+ дней ' + s.activeStreak7Players);
    lines.push('  подарок дня: клеймов ' + (dp.claimEvents || 0) +
      ', до дня 3 ' + (dp.reachedDay3Players || 0) + '/' + (dp.playersClaimed || 0) +
      ', до дня 7 ' + (dp.reachedDay7Players || 0) + '/' + (dp.playersClaimed || 0) +
      ', сбросов ' + (dp.resetEvents || 0) + ' (игроков ' + (dp.resetPlayers || 0) + ')');
    const ob = r.onboard || {};
    lines.push('  первая неделя: начали ' + ob.startedPlayers + ', прошли ' + ob.completedPlayers);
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
