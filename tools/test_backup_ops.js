#!/usr/bin/env node
/* SkyNew — тесты ops-скриптов: backup.sh (staging, исключение .tmp-*,
 * sha256, пустые данные), restore_check.sh (семантика балансов, ссылок
 * delivered/revoked, токенов, счётчиков, легаси/пустые данные) и
 * healthcheck.sh (свежесть бэкапа, alert webhook без секретов).
 *
 * Запуск: node tools/test_backup_ops.js
 */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const DEPLOY = path.join(ROOT, 'server', 'deploy');

let ok = 0;
let fail = 0;
function check(name, cond, info) {
  if (cond) { ok += 1; return; }
  fail += 1;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}
function sha256(text) { return crypto.createHash('sha256').update(String(text)).digest('hex'); }
function tmpDir(prefix) { return fs.mkdtempSync(path.join(os.tmpdir(), prefix || 'skynew-ops-test-')); }
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}
function findBash() {
  const candidates = [];
  if (process.env.BASH_BIN) candidates.push(process.env.BASH_BIN);
  if (process.platform === 'win32') {
    candidates.push('C:\\Program Files\\Git\\bin\\bash.exe');
    candidates.push('C:\\Program Files\\Git\\usr\\bin\\bash.exe');
    candidates.push('C:\\Windows\\System32\\bash.exe');
  } else {
    candidates.push('/bin/bash', '/usr/bin/bash');
  }
  candidates.push('bash');
  for (const c of candidates) {
    try {
      const r = spawnSync(c, ['-c', 'echo ok'], { encoding: 'utf8', timeout: 10000 });
      if (r.status === 0 && String(r.stdout).trim() === 'ok') return c;
    } catch (e) { /* next */ }
  }
  return '';
}

function runBash(bash, script, args, env) {
  return spawnSync(bash, [script].concat(args || []), {
    cwd: ROOT,
    env: Object.assign({}, process.env, env || {}),
    encoding: 'utf8',
    timeout: 120000
  });
}

function runBashAsync(bash, script, args, env, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(bash, [script].concat(args || []), {
      cwd: ROOT,
      env: Object.assign({}, process.env, env || {}),
      windowsHide: true
    });
    let stdout = '';
    let stderr = '';
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch (e) { /* ignore */ }
      finish({ status: -1, stdout, stderr: stderr + '\nтаймаут' });
    }, timeoutMs || 30000);
    child.stdout.on('data', (c) => { stdout += c.toString('utf8'); });
    child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
    child.on('error', (e) => finish({ status: -1, stdout, stderr: stderr + '\n' + e.message }));
    child.on('close', (code) => finish({ status: code == null ? -1 : code, stdout, stderr }));
  });
}

function listArchive(archive) {
  const r = spawnSync('tar', ['-tzf', archive], { encoding: 'utf8', timeout: 30000 });
  if (r.status !== 0) return '';
  return String(r.stdout || '');
}

function makeArchive(dir, archivePath) {
  const parent = path.dirname(dir);
  const base = path.basename(dir);
  const r = spawnSync('tar', ['-czf', archivePath, '-C', parent, base], { encoding: 'utf8', timeout: 30000 });
  return r.status === 0;
}

function makeDataFixture(dir, mutate) {
  const player = 'web:' + 'a'.repeat(32);
  const tokenHash = sha256('token-secret-value-not-logged');
  const token = 'b'.repeat(64);
  writeJson(path.join(dir, 'orders.json'), {
    version: 1, seq: 3,
    orders: {
      '9001': { order_id: 9001, app_order_id: 1, user_id: 42, item: 'gems_80', gems: 80, price: 15, status: 'chargeable', created_at: '2026-12-10T05:00:00.000Z' },
      '9002': { order_id: 9002, app_order_id: 2, user_id: 43, item: 'gems_240', gems: 240, price: 39, status: 'chargeable', created_at: '2026-12-10T05:00:00.000Z' },
      '9003': { order_id: 9003, app_order_id: 3, user_id: 43, item: 'gems_240', gems: 240, price: 39, status: 'refunded', created_at: '2026-12-10T05:00:00.000Z' }
    }
  });
  writeJson(path.join(dir, 'players.json'), {
    version: 1,
    players: {
      '42': { vk_user_id: 42, balance: 80 },
      '43': { vk_user_id: 43, balance: 240 } // при refunded-only после пересчёта ожидается 0? см. mutate
    }
  });
  /* Refunded-заказ в реальных данных заменяет chargeable, поэтому для
     второго пользователя оставим только chargeable-заказ, а возврат — по
     первому (он становится refunded). Итог: user 43 = 240, user 42 = 0. */
  writeJson(path.join(dir, 'orders.json'), {
    version: 1, seq: 2,
    orders: {
      '9001': { order_id: 9001, app_order_id: 1, user_id: 42, item: 'gems_80', gems: 80, price: 15, status: 'refunded', created_at: '2026-12-10T05:00:00.000Z' },
      '9002': { order_id: 9002, app_order_id: 2, user_id: 43, item: 'gems_240', gems: 240, price: 39, status: 'chargeable', created_at: '2026-12-10T05:00:00.000Z' }
    }
  });
  writeJson(path.join(dir, 'players.json'), {
    version: 1,
    players: {
      '42': { vk_user_id: 42, balance: 0 },
      '43': { vk_user_id: 43, balance: 240 }
    }
  });
  writeJson(path.join(dir, 'web.json'), {
    version: 1,
    orders: {
      'web-1': { order_id: 'web-1', player: player.slice(4), item: 'gems_80', gems: 80, status: 'chargeable' }
    },
    pending: {},
    subscriptions: {}
  });
  writeJson(path.join(dir, 'cloud', 'tokens.json'), {
    version: 1,
    players: {
      [player]: { token_hash: tokenHash, created_at: '2026-12-10T05:00:00.000Z' }
    }
  });
  writeJson(path.join(dir, 'cloud', sha256(player) + '.json'), {
    version: 1, player: player, rev: 3, updated_at: '2026-12-11T05:00:00.000Z',
    delivered: { 'web-1': '1765000000000' },
    revoked: {},
    save: {
      v: 1, name: 'Тест', nextUid: 2,
      buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 2 }],
      resources: { gold: 100, elixir: 100, dark: 0, gems: 10 },
      trophies: 10, xp: 0
    }
  });
  writeJson(path.join(dir, 'cloud', 'legacy.json'), {
    version: 1, player: 'vk:555', rev: 1, updated_at: '2026-12-11T05:00:00.000Z',
    delivered: { '9002': '1765000000001' },
    revoked: { '9001': { gems: 80, applied: 0, delivered: false, at: '2026-12-11T05:00:00.000Z' } },
    save: {
      v: 1, name: 'Легаси', nextUid: 2,
      buildings: [{ uid: 1, type: 'townhall', x: 20, y: 20, level: 1 }],
      resources: { gold: 0, elixir: 0, dark: 0, gems: 0 }
    }
  });
  fs.mkdirSync(path.join(dir, 'analytics'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'analytics', '2026-12-18.jsonl'),
    JSON.stringify({ ts: 1, name: 'session_start', props: {} }) + '\n');
  /* Кланы: валидные клан/сезон/meta (DATA_DIR/clans). */
  writeJson(path.join(dir, 'clans', 'clans', 'c_aaaa1111.json'), {
    version: 1, id: 'c_aaaa1111', name: 'Тестовые Волки', tag: 'TWLF',
    nameKey: 'тестовые волки', tagKey: 'TWLF', description: 'Клан для бэкапа',
    joinMode: 'applications', createdAt: 1765000000000, updatedAt: 1765000000000,
    rating: 1000, wars: 0, wins: 0, losses: 0,
    members: [
      { id: 'm_a1', player: player, name: 'Тест', role: 'leader', joinedAt: 1, lastChatAt: 0 },
      { id: 'm_a2', player: 'vk:555', name: 'Легаси', role: 'member', joinedAt: 2, lastChatAt: 0 }
    ],
    applications: [], invites: [], chat: [], history: []
  });
  writeJson(path.join(dir, 'clans', 'clans', 'c_bbbb2222.json'), {
    version: 1, id: 'c_bbbb2222', name: 'Второй Клан', tag: 'TWO2',
    nameKey: 'второй клан', tagKey: 'TWO2', description: '', joinMode: 'applications',
    createdAt: 1765000000001, updatedAt: 1765000000001,
    rating: 1000, wars: 0, wins: 0, losses: 0,
    members: [
      { id: 'm_b1', player: 'vk:777', name: 'Лидер2', role: 'leader', joinedAt: 1, lastChatAt: 0 },
      { id: 'm_b2', player: 'vk:778', name: 'Офицер2', role: 'officer', joinedAt: 2, lastChatAt: 0 }
    ],
    applications: [], invites: [], chat: [], history: []
  });
  writeJson(path.join(dir, 'clans', 'seasons', 's20261215.json'), {
    version: 1, seasonId: 's20261215', startsAt: 1765000000000, endsAt: 1766000000000,
    ended: false, endedAt: 0, matchSeq: 1,
    entries: {
      c_aaaa1111: { clanId: 'c_aaaa1111', enteredAt: 1765000000000, matchId: 'w_ab12cd34',
        roster: [{ memberId: 'm_a1', player: player, name: 'Тест' }, { memberId: 'm_a2', player: 'vk:555', name: 'Легаси' }] },
      c_bbbb2222: { clanId: 'c_bbbb2222', enteredAt: 1765000000000, matchId: 'w_ab12cd34',
        roster: [{ memberId: 'm_b1', player: 'vk:777', name: 'Лидер2' }, { memberId: 'm_b2', player: 'vk:778', name: 'Офицер2' }] }
    },
    matches: [{
      id: 'w_ab12cd34', aClanId: 'c_aaaa1111', bClanId: 'c_bbbb2222',
      startedAt: 1765000000000, finishedAt: 0, finalized: false, winner: null,
      pointsA: 0, pointsB: 0, matchSeq: 1,
      rosters: {
        a: [{ memberId: 'm_a1', player: player, name: 'Тест', mirrorId: 'd_1' },
            { memberId: 'm_a2', player: 'vk:555', name: 'Легаси', mirrorId: 'd_2' }],
        b: [{ memberId: 'm_b1', player: 'vk:777', name: 'Лидер2', mirrorId: 'd_3' },
            { memberId: 'm_b2', player: 'vk:778', name: 'Офицер2', mirrorId: 'd_4' }]
      },
      mirrors: {
        a: [{ mirrorId: 'd_1', player: player, name: 'Тест', th: 4, buildings: [{ type: 'citadel', x: 1, y: 1, level: 4 }] }],
        b: [{ mirrorId: 'd_3', player: 'vk:777', name: 'Лидер2', th: 4, buildings: [{ type: 'citadel', x: 1, y: 1, level: 4 }] }]
      },
      participants: { [player]: { side: 'a' }, 'vk:777': { side: 'b' } },
      attackIds: {}, mirrorDay: {}, log: [], rewards: {}
    }]
  });
  writeJson(path.join(dir, 'clans', 'meta.json'), {
    version: 1, cooldowns: { 'vk:999': 1765000000000 }
  });
  if (mutate) mutate(dir);
  return { player, token };
}

async function main() {
  /* ================= 1. Статические проверки deploy ================= */
  {
    const required = ['backup.sh', 'restore_check.sh', 'healthcheck.sh', 'alert.sh',
      'skynew-alert@.service', 'skynew-backup.service', 'skynew-backup.timer',
      'skynew-pay.service', 'skynew-healthcheck.service', 'Caddyfile'];
    check('deploy: новые ops-файлы на месте', required.every((f) => fs.existsSync(path.join(DEPLOY, f))),
      required.filter((f) => !fs.existsSync(path.join(DEPLOY, f))));
    const backup = fs.readFileSync(path.join(DEPLOY, 'backup.sh'), 'utf8');
    check('backup.sh: staging, исключения .tmp, проверка до упаковки, sha256 и атомарность',
      backup.indexOf('mktemp -d') >= 0 && backup.indexOf('--exclude=') >= 0 &&
        backup.indexOf('.tmp-*') >= 0 && backup.indexOf('validate_snapshot') >= 0 &&
        backup.indexOf('tar -czf "$TMP_ARCHIVE"') >= 0 &&
        backup.indexOf('sha256sum') >= 0 && backup.indexOf('mv -f') >= 0);
    const restore = fs.readFileSync(path.join(DEPLOY, 'restore_check.sh'), 'utf8');
    check('restore_check.sh: семантические проверки и понятные ошибки',
      restore.indexOf('chargeable') >= 0 && restore.indexOf('refunded') >= 0 &&
        restore.indexOf('delivered') >= 0 && restore.indexOf('revoked') >= 0 &&
        restore.indexOf('token_hash') >= 0 && restore.indexOf('несуществующий заказ') >= 0);
    const health = fs.readFileSync(path.join(DEPLOY, 'healthcheck.sh'), 'utf8');
    check('healthcheck.sh: проверка свежести бэкапа (26 ч по умолчанию)',
      health.indexOf('MAX_BACKUP_AGE_HOURS') >= 0 && health.indexOf('26') >= 0 &&
        health.indexOf('BACKUP_DIR') >= 0 && health.indexOf('backup FAILED') >= 0 &&
        health.indexOf('ALERT_WEBHOOK_URL') >= 0);
    const payUnit = fs.readFileSync(path.join(DEPLOY, 'skynew-pay.service'), 'utf8');
    const bUnit = fs.readFileSync(path.join(DEPLOY, 'skynew-backup.service'), 'utf8');
    const bTimer = fs.readFileSync(path.join(DEPLOY, 'skynew-backup.timer'), 'utf8');
    const alertUnit = fs.readFileSync(path.join(DEPLOY, 'skynew-alert@.service'), 'utf8');
    check('systemd: OnFailure для pay/backup/timer и шаблон alert-сервиса',
      payUnit.indexOf('OnFailure=skynew-alert@') >= 0 &&
        bUnit.indexOf('OnFailure=skynew-alert@') >= 0 &&
        bTimer.indexOf('OnFailure=skynew-alert@') >= 0 &&
        alertUnit.indexOf('skynew-alert.sh') >= 0);
    const install = fs.readFileSync(path.join(DEPLOY, 'install.sh'), 'utf8');
    check('install.sh: ставит alert.sh и skynew-alert@.service',
      install.indexOf('alert.sh') >= 0 && install.indexOf('skynew-alert@.service') >= 0 &&
        install.indexOf('skynew-alert.sh') >= 0);
  }

  const bash = findBash();
  if (!bash) {
    console.log('  WARN: bash не найден — функциональные тесты скриптов пропущены');
    console.log('test_backup_ops: ' + ok + ' ok, ' + fail + ' fail (частично)');
    if (fail > 0) process.exit(1);
    return;
  }

  /* ================= 2. Backup: staging, исключения, sha256 ================= */
  const backupDir = tmpDir('skynew-bkp-dir-');
  const dataDir = tmpDir('skynew-data-');
  makeDataFixture(dataDir, (d) => {
    fs.writeFileSync(path.join(d, 'orders.json.tmp-123-abcd'), '{"broken"');
    fs.writeFileSync(path.join(d, 'cloud', 'x.json.tmp-999-ffff'), '{broken');
    fs.writeFileSync(path.join(d, 'cloud', '.tmp-partial'), '{broken');
    fs.writeFileSync(path.join(d, '.health-1-abcdef'), 'ok');
    fs.writeFileSync(path.join(d, '.DS_Store'), 'junk');
  });
  const b1 = runBash(bash, path.join(DEPLOY, 'backup.sh'), [], {
    DATA_DIR: dataDir, BACKUP_DIR: backupDir, BACKUP_KEEP_DAYS: '14'
  });
  check('backup.sh: валидный DATA_DIR -> exit 0', b1.status === 0, { status: b1.status, out: b1.stdout, err: b1.stderr });
  const archives = fs.readdirSync(backupDir).filter((n) => /^skynew-pay-\d{8}-\d{6}\.tar\.gz$/.test(n));
  check('backup.sh: создан архив и .sha256', archives.length === 1 &&
    fs.existsSync(path.join(backupDir, archives[0] + '.sha256')), archives);
  let archive = archives.length ? path.join(backupDir, archives[0]) : '';
  if (archive) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
    const shaText = fs.readFileSync(archive + '.sha256', 'utf8');
    check('backup.sh: sha256 совпадает с файлом', shaText.indexOf(hash) === 0 &&
      shaText.indexOf(path.basename(archive)) >= 0, { hash, shaText: shaText.trim() });
    const listing = listArchive(archive);
    check('backup.sh: архив содержит данные (включая clans) и исключает tmp/мусор',
      listing.indexOf('orders.json') >= 0 && listing.indexOf('cloud/tokens.json') >= 0 &&
        listing.indexOf('analytics/2026-12-18.jsonl') >= 0 &&
        listing.indexOf('clans/clans/c_aaaa1111.json') >= 0 &&
        listing.indexOf('clans/seasons/s20261215.json') >= 0 &&
        listing.indexOf('clans/meta.json') >= 0 &&
        listing.indexOf('.tmp-') < 0 && listing.indexOf('.health-') < 0 &&
        listing.indexOf('.DS_Store') < 0,
      listing.slice(0, 500));
  }
  const noTmpLeft = fs.readdirSync(backupDir).every((n) => !/\.tmp[.-]/.test(n));
  check('backup.sh: не оставляет временных файлов в BACKUP_DIR', noTmpLeft, fs.readdirSync(backupDir));

  /* restore_check на валидном архиве. */
  const r1 = archive ? runBash(bash, path.join(DEPLOY, 'restore_check.sh'),
    ['--archive', archive], {}) : { status: -1 };
  check('restore_check: валидный архив -> exit 0', r1.status === 0,
    { status: r1.status, out: r1.stdout, err: r1.stderr });

  /* Битый sha256. */
  if (archive) {
    const badShaDir = tmpDir('skynew-sha-');
    const copy = path.join(badShaDir, path.basename(archive));
    fs.copyFileSync(archive, copy);
    fs.writeFileSync(copy + '.sha256', '0'.repeat(64) + '  ' + path.basename(copy) + '\n');
    const rSha = runBash(bash, path.join(DEPLOY, 'restore_check.sh'), ['--archive', copy], {});
    check('restore_check: несовпадение sha256 -> ненулевой код и понятная ошибка',
      rSha.status !== 0 && /sha256/i.test(rSha.stderr || ''), { status: rSha.status, err: rSha.stderr });
    try { fs.rmSync(badShaDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }

  /* Пустой DATA_DIR: backup добавляет базовые файлы, restore_check проходит. */
  const emptyData = tmpDir('skynew-empty-data-');
  const emptyBackupDir = tmpDir('skynew-empty-bkp-');
  const bEmpty = runBash(bash, path.join(DEPLOY, 'backup.sh'), [], {
    DATA_DIR: emptyData, BACKUP_DIR: emptyBackupDir
  });
  const emptyArchives = fs.readdirSync(emptyBackupDir).filter((n) => /\.tar\.gz$/.test(n));
  const emptyArchive = emptyArchives.length ? path.join(emptyBackupDir, emptyArchives[0]) : '';
  check('backup.sh: пустой DATA_DIR -> валидный архив с базовыми файлами',
    bEmpty.status === 0 && !!emptyArchive &&
      listArchive(emptyArchive).indexOf('orders.json') >= 0,
    { status: bEmpty.status, err: bEmpty.stderr });
  if (emptyArchive) {
    const rEmpty = runBash(bash, path.join(DEPLOY, 'restore_check.sh'), ['--archive', emptyArchive], {});
    check('restore_check: пустой/легаси архив -> exit 0', rEmpty.status === 0,
      { status: rEmpty.status, out: rEmpty.stdout, err: rEmpty.stderr });
  }

  /* DATA_DIR только с кланами: HAS_DATA видит clans/**, пустые orders не добавляются. */
  {
    const clansOnly = tmpDir('skynew-clans-only-');
    const clansOnlyBkp = tmpDir('skynew-clans-only-bkp-');
    writeJson(path.join(clansOnly, 'clans', 'clans', 'c_only0001.json'), {
      version: 1, id: 'c_only0001', name: 'Один Клан', tag: 'ONE1',
      nameKey: 'один клан', tagKey: 'ONE1',
      members: [{ id: 'm_1', player: 'vk:12345', name: 'Лидер', role: 'leader' }],
      applications: [], invites: [], chat: []
    });
    const bClansOnly = runBash(bash, path.join(DEPLOY, 'backup.sh'), [], {
      DATA_DIR: clansOnly, BACKUP_DIR: clansOnlyBkp
    });
    const coNames = fs.readdirSync(clansOnlyBkp).filter((n) => /\.tar\.gz$/.test(n));
    const coArch = coNames.length ? path.join(clansOnlyBkp, coNames[0]) : '';
    const coListing = coArch ? listArchive(coArch) : '';
    check('backup.sh: clans/** учитывается в HAS_DATA (без пустых orders/players)',
      bClansOnly.status === 0 && coListing.indexOf('clans/clans/c_only0001.json') >= 0 &&
        coListing.indexOf('orders.json') < 0,
      { status: bClansOnly.status, err: bClansOnly.stderr, listing: coListing.slice(0, 300) });
    if (coArch) {
      const rCo = runBash(bash, path.join(DEPLOY, 'restore_check.sh'), ['--archive', coArch], {});
      check('restore_check: архив только с кланами -> exit 0', rCo.status === 0,
        { status: rCo.status, out: rCo.stdout, err: rCo.stderr });
    }
    try { fs.rmSync(clansOnly, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    try { fs.rmSync(clansOnlyBkp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }

  /* ================= 3. restore_check: семантические нарушения ================= */
  function fixtureArchive(label, mutate) {
    const dir = tmpDir('skynew-restore-' + label + '-');
    const bdir = tmpDir('skynew-restore-bkp-');
    makeDataFixture(dir, mutate);
    const r = runBash(bash, path.join(DEPLOY, 'backup.sh'), [], {
      DATA_DIR: dir, BACKUP_DIR: bdir
    });
    const names = fs.readdirSync(bdir).filter((n) => /\.tar\.gz$/.test(n));
    return { dir, bdir, archive: names.length ? path.join(bdir, names[0]) : '', backupRes: r };
  }
  function expectRestoreFail(label, fixture, pattern) {
    if (!fixture.archive) {
      check('restore_check (' + label + '): архив создан', false, {
        status: fixture.backupRes.status, err: fixture.backupRes.stderr
      });
      return;
    }
    const r = runBash(bash, path.join(DEPLOY, 'restore_check.sh'), ['--archive', fixture.archive], {});
    check('restore_check (' + label + '): ошибка и ненулевой код',
      r.status !== 0 && new RegExp(pattern, 'i').test((r.stderr || '') + (r.stdout || '')),
      { status: r.status, out: r.stdout, err: r.stderr });
    try { fs.rmSync(fixture.dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    try { fs.rmSync(fixture.bdir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }

  expectRestoreFail('битый баланс',
    fixtureArchive('balance', (d) => {
      writeJson(path.join(d, 'players.json'), {
        version: 1, players: { '42': { vk_user_id: 42, balance: 0 }, '43': { vk_user_id: 43, balance: 10 } }
      });
    }), 'баланс');

  expectRestoreFail('delivered на несуществующий заказ',
    fixtureArchive('delivered', (d) => {
      const player = 'web:' + 'a'.repeat(32);
      const file = path.join(d, 'cloud', sha256(player) + '.json');
      const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
      rec.delivered['missing-order-777'] = '1';
      writeJson(file, rec);
    }), 'несуществующий заказ');

  expectRestoreFail('revoked на несуществующий заказ',
    fixtureArchive('revoked', (d) => {
      const file = path.join(d, 'cloud', 'legacy.json');
      const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
      rec.revoked = { 'missing-order-888': { gems: 1 } };
      writeJson(file, rec);
    }), 'несуществующий заказ');

  expectRestoreFail('web-сейв без токена',
    fixtureArchive('notoken', (d) => {
      writeJson(path.join(d, 'cloud', 'tokens.json'), { version: 1, players: {} });
    }), 'токен');

  expectRestoreFail('битый token_hash',
    fixtureArchive('badtoken', (d) => {
      const player = 'web:' + 'a'.repeat(32);
      writeJson(path.join(d, 'cloud', 'tokens.json'), {
        version: 1, players: { [player]: { token_hash: 'xyz' } }
      });
    }), 'token_hash');

  expectRestoreFail('seq меньше app_order_id',
    fixtureArchive('seq', (d) => {
      const file = path.join(d, 'orders.json');
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      doc.seq = 1;
      writeJson(file, doc);
    }), 'seq');

  /* Кланы: backup и restore_check должны ловить битые структуры и инварианты. */
  function expectBackupClanFail(label, mutate, pattern) {
    const dir = tmpDir('skynew-bkp-clan-' + label + '-');
    const bdir = tmpDir('skynew-bkp-clan-out-');
    makeDataFixture(dir, mutate);
    const res = runBash(bash, path.join(DEPLOY, 'backup.sh'), [], { DATA_DIR: dir, BACKUP_DIR: bdir });
    const out = (res.stderr || '') + (res.stdout || '');
    check('backup.sh (' + label + '): плохие данные клана -> fail',
      res.status !== 0 && new RegExp(pattern, 'i').test(out),
      { status: res.status, out: res.stdout, err: res.stderr });
    const archives = fs.existsSync(bdir) ? fs.readdirSync(bdir).filter((n) => /\.tar\.gz$/.test(n)) : [];
    check('backup.sh (' + label + '): архив не публикуется при ошибке', archives.length === 0, archives);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    try { fs.rmSync(bdir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
  function expectedRestoreClanFail(label, mutate, pattern) {
    const dir = tmpDir('skynew-manual-clan-' + label + '-');
    const outDir = tmpDir('skynew-manual-clan-arch-');
    makeDataFixture(dir, mutate);
    const ar = path.join(outDir, 'skynew-pay-20261218-000000.tar.gz');
    const made = makeArchive(dir, ar);
    if (!made) {
      check('restore_check (' + label + '): ручной архив создан', false);
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
      try { fs.rmSync(outDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
      return;
    }
    const r = runBash(bash, path.join(DEPLOY, 'restore_check.sh'), ['--archive', ar], {});
    check('restore_check (' + label + '): ошибка и ненулевой код',
      r.status !== 0 && new RegExp(pattern, 'i').test((r.stderr || '') + (r.stdout || '')),
      { status: r.status, out: r.stdout, err: r.stderr });
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    try { fs.rmSync(outDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
  const mutateBrokenClanJson = (d) => {
    fs.writeFileSync(path.join(d, 'clans', 'clans', 'c_broken.json'), '{broken json');
  };
  const mutateTwoLeaders = (d) => {
    const file = path.join(d, 'clans', 'clans', 'c_aaaa1111.json');
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    rec.members[1].role = 'leader';
    writeJson(file, rec);
  };
  const mutateBrokenMatchRef = (d) => {
    const file = path.join(d, 'clans', 'seasons', 's20261215.json');
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    rec.entries.c_aaaa1111.matchId = 'w_missing99';
    writeJson(file, rec);
  };
  const mutateBadPlayerKey = (d) => {
    const file = path.join(d, 'clans', 'clans', 'c_aaaa1111.json');
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    rec.members[0].player = 'web:ZZZ';
    writeJson(file, rec);
  };
  expectBackupClanFail('битый JSON клана', mutateBrokenClanJson, 'битый JSON|clans');
  expectedRestoreClanFail('битый JSON клана', mutateBrokenClanJson, 'JSON|clans');
  expectBackupClanFail('дубль лидера', mutateTwoLeaders, 'leader|clans');
  expectedRestoreClanFail('дубль лидера', mutateTwoLeaders, 'leader');
  expectBackupClanFail('битая ссылка matchId', mutateBrokenMatchRef, 'match|clans/seasons');
  expectedRestoreClanFail('битая ссылка matchId', mutateBrokenMatchRef, 'match');
  expectBackupClanFail('некорректный player-ключ', mutateBadPlayerKey, 'player|clans');
  expectedRestoreClanFail('некорректный player-ключ', mutateBadPlayerKey, 'player');
  expectedRestoreClanFail('игрок в двух кланах', (d) => {
    const file = path.join(d, 'clans', 'clans', 'c_bbbb2222.json');
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    rec.members[0].player = 'web:' + 'a'.repeat(32);
    writeJson(file, rec);
  }, 'двух кланах|дубл');
  expectedRestoreClanFail('дубль tagKey', (d) => {
    const file = path.join(d, 'clans', 'clans', 'c_bbbb2222.json');
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    rec.tagKey = 'TWLF';
    rec.tag = 'TWLF';
    writeJson(file, rec);
  }, 'tagKey');

  /* Битый JSON в архиве (создаём архив вручную, минуя валидатор backup). */
  {
    const badDir = tmpDir('skynew-badjson-');
    fs.mkdirSync(path.join(badDir, 'skynew-pay'), { recursive: true });
    fs.writeFileSync(path.join(badDir, 'skynew-pay', 'orders.json'), '{broken');
    fs.writeFileSync(path.join(badDir, 'skynew-pay', 'players.json'), '{"version":1,"players":{}}');
    const ar = path.join(badDir, 'skynew-pay-20261218-000000.tar.gz');
    makeArchive(path.join(badDir, 'skynew-pay'), ar);
    const rBad = runBash(bash, path.join(DEPLOY, 'restore_check.sh'), ['--archive', ar], {});
    check('restore_check: битый JSON -> ненулевой код и понятная ошибка',
      rBad.status !== 0 && /JSON/i.test(rBad.stderr || ''), { status: rBad.status, err: rBad.stderr });
    try { fs.rmSync(badDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }

  /* Легаси-данные: orders/players пустые, web без pending/subscriptions, cloud без delivered/revoked. */
  {
    const legDir = tmpDir('skynew-legacy-');
    const legBkp = tmpDir('skynew-legacy-bkp-');
    writeJson(path.join(legDir, 'orders.json'), { version: 1, seq: 0, orders: {} });
    writeJson(path.join(legDir, 'players.json'), { version: 1, players: {} });
    writeJson(path.join(legDir, 'web.json'), { version: 1, orders: {} });
    writeJson(path.join(legDir, 'cloud', 'legacy.json'), {
      version: 1, player: 'vk:1', rev: 1,
      save: { v: 1, buildings: [{ uid: 1, type: 'townhall', x: 1, y: 1, level: 1 }], nextUid: 2, resources: { gold: 0, elixir: 0, dark: 0, gems: 0 } }
    });
    const bLeg = runBash(bash, path.join(DEPLOY, 'backup.sh'), [], {
      DATA_DIR: legDir, BACKUP_DIR: legBkp
    });
    const names = fs.readdirSync(legBkp).filter((n) => /\.tar\.gz$/.test(n));
    const legArch = names.length ? path.join(legBkp, names[0]) : '';
    const rLeg = legArch ? runBash(bash, path.join(DEPLOY, 'restore_check.sh'), ['--archive', legArch], {}) : { status: -1 };
    check('restore_check: пустые/легаси-данные не валят проверку',
      bLeg.status === 0 && rLeg.status === 0, { b: bLeg.stderr, r: rLeg.stderr, out: rLeg.stdout });
    try { fs.rmSync(legDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    try { fs.rmSync(legBkp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    try { fs.rmSync(emptyData, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    try { fs.rmSync(emptyBackupDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }

  /* ================= 4. healthcheck.sh: health + свежесть + webhook ================= */
  {
    let healthCode = 200;
    const alerts = [];
    const web = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        alerts.push(Buffer.concat(chunks).toString('utf8'));
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('ok');
      });
    });
    await new Promise((resolve) => web.listen(0, '127.0.0.1', resolve));
    const webPort = web.address().port;
    const health = http.createServer((req, res) => {
      res.writeHead(healthCode, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(healthCode === 200 ? { ok: true } : { ok: false, error: 'disk_low' }));
    });
    await new Promise((resolve) => health.listen(0, '127.0.0.1', resolve));
    const healthPort = health.address().port;

    const hcBkp = tmpDir('skynew-hc-bkp-');
    const recent = path.join(hcBkp, 'skynew-pay-20261218-040000.tar.gz');
    fs.writeFileSync(recent, 'fake');
    const now = Date.now();
    fs.utimesSync(recent, new Date(now), new Date(now));
    const secretUrl = 'http://127.0.0.1:' + webPort + '/hook?token=SUPER-SECRET-TOKEN';
    const baseEnv = {
      HEALTH_URL: 'http://127.0.0.1:' + healthPort + '/health',
      BACKUP_DIR: hcBkp,
      ALERT_WEBHOOK_URL: secretUrl,
      MAX_BACKUP_AGE_HOURS: '26',
      HEALTH_TIMEOUT: '3'
    };
    const hcOk = await runBashAsync(bash, path.join(DEPLOY, 'healthcheck.sh'), [], baseEnv);
    check('healthcheck: свежий бэкап и /health ok -> exit 0',
      hcOk.status === 0, { status: hcOk.status, out: hcOk.stdout, err: hcOk.stderr });

    const old = new Date(now - 30 * 3600 * 1000);
    fs.utimesSync(recent, old, old);
    const before = alerts.length;
    const hcOld = await runBashAsync(bash, path.join(DEPLOY, 'healthcheck.sh'), [], baseEnv);
    check('healthcheck: старый бэкап (>26ч) -> exit 1, alert webhook, без утечки URL-секрета',
      hcOld.status !== 0 && alerts.length === before + 1 &&
        /backup FAILED/.test(alerts[alerts.length - 1] || '') &&
        (hcOld.stdout + hcOld.stderr).indexOf('SUPER-SECRET-TOKEN') < 0 &&
        (alerts[alerts.length - 1] || '').indexOf('SUPER-SECRET-TOKEN') < 0,
      { status: hcOld.status, alert: alerts[alerts.length - 1], err: hcOld.stderr });

    fs.rmSync(recent, { force: true });
    const hcMissing = await runBashAsync(bash, path.join(DEPLOY, 'healthcheck.sh'), [], baseEnv);
    check('healthcheck: нет бэкапов -> exit 1 и alert',
      hcMissing.status !== 0 && /backup FAILED/.test(alerts[alerts.length - 1] || ''),
      { status: hcMissing.status, alert: alerts[alerts.length - 1] });

    // Восстанавливаем свежий бэкап и ломаем /health.
    fs.writeFileSync(recent, 'fake');
    fs.utimesSync(recent, new Date(now), new Date(now));
    healthCode = 503;
    const hcBadHealth = await runBashAsync(bash, path.join(DEPLOY, 'healthcheck.sh'), [], baseEnv);
    check('healthcheck: /health 503 -> exit 1 и alert',
      hcBadHealth.status !== 0 && /health FAILED/.test(alerts[alerts.length - 1] || ''),
      { status: hcBadHealth.status, alert: alerts[alerts.length - 1] });

    await new Promise((resolve) => health.close(resolve));
    await new Promise((resolve) => web.close(resolve));
    try { fs.rmSync(hcBkp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }

  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  try { fs.rmSync(backupDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }

  console.log('test_backup_ops: ' + ok + ' ok, ' + fail + ' fail');
  if (fail > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
