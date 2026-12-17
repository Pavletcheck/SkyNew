#!/usr/bin/env node
/* SkyNew — единый раннер тестов.
 *
 * Запуск:
 *   node tools/run_all_tests.js
 *   node tools/run_all_tests.js --parallel
 *   node tools/run_all_tests.js --validate
 *   node tools/run_all_tests.js --filter pvp --timeout 60000
 *
 * Находит все tools/test_*.js (включая новые), запускает каждый отдельным
 * процессом Node с таймаутом, печатает сводку и возвращает ненулевой код при
 * любой ошибке/таймауте. --validate дополнительно запускает validate_data.js.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TOOLS_DIR = path.join(ROOT, 'tools');
const DEFAULT_TIMEOUT_MS = 180000;
const MAX_OUTPUT_CHARS = 12000;

function parseArgs(argv) {
  const opts = {
    parallel: false,
    validate: false,
    filter: '',
    timeoutMs: DEFAULT_TIMEOUT_MS,
    list: false,
    help: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = String(argv[i]);
    if (arg === '--parallel') opts.parallel = true;
    else if (arg === '--validate' || arg === '--with-validate') opts.validate = true;
    else if (arg === '--list') opts.list = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--filter' && i + 1 < argv.length) opts.filter = String(argv[++i]);
    else if (arg.indexOf('--filter=') === 0) opts.filter = arg.slice(9);
    else if (arg === '--timeout' && i + 1 < argv.length) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n > 0) opts.timeoutMs = Math.floor(n);
    } else if (arg.indexOf('--timeout=') === 0) {
      const n = Number(arg.slice(10));
      if (Number.isFinite(n) && n > 0) opts.timeoutMs = Math.floor(n);
    } else {
      throw new Error('Неизвестный аргумент: ' + arg);
    }
  }
  return opts;
}

function discoverTests() {
  let names = [];
  try {
    names = fs.readdirSync(TOOLS_DIR);
  } catch (err) {
    throw new Error('не удалось прочитать tools/: ' + err.message);
  }
  return names
    .filter((name) => /^test_.*\.js$/.test(name))
    .sort()
    .map((name) => path.join(TOOLS_DIR, name));
}

function clip(text) {
  const s = String(text || '');
  if (s.length <= MAX_OUTPUT_CHARS) return s;
  return '…(начало обрезано)…\n' + s.slice(s.length - MAX_OUTPUT_CHARS);
}

function runOne(label, file, opts) {
  return new Promise((resolve) => {
    const started = Date.now();
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    let child;
    try {
      child = spawn(process.execPath, [file], {
        cwd: ROOT,
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      });
    } catch (err) {
      resolve({
        label: label,
        ok: false,
        code: -1,
        ms: Date.now() - started,
        stdout: '',
        stderr: String(err && err.stack ? err.stack : err)
      });
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch (e) { /* ignore */ }
    }, opts.timeoutMs);
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > MAX_OUTPUT_CHARS * 4) stdout = stdout.slice(-MAX_OUTPUT_CHARS * 4);
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > MAX_OUTPUT_CHARS * 4) stderr = stderr.slice(-MAX_OUTPUT_CHARS * 4);
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        label: label,
        ok: false,
        code: -1,
        ms: Date.now() - started,
        stdout: stdout,
        stderr: stderr + '\n' + String(err && err.message ? err.message : err)
      });
    });
    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        label: label,
        ok: !timedOut && code === 0,
        code: code == null ? -1 : code,
        signal: signal || null,
        timedOut: timedOut,
        ms: Date.now() - started,
        stdout: stdout,
        stderr: stderr
      });
    });
  });
}

async function runSequential(items, opts) {
  const results = [];
  for (const item of items) {
    process.stdout.write('… ' + item.label + '\n');
    const res = await runOne(item.label, item.file, opts);
    results.push(res);
    if (res.ok) {
      process.stdout.write('ok   ' + res.label + ' (' + res.ms + ' ms)\n');
    } else {
      process.stdout.write('FAIL ' + res.label + ' (' + res.ms + ' ms' +
        (res.timedOut ? ', таймаут ' + opts.timeoutMs + ' ms' : ', код ' + res.code) + ')\n');
      if (res.stdout && res.stdout.trim()) {
        process.stdout.write('--- stdout ' + res.label + ' ---\n' + clip(res.stdout).trimEnd() + '\n');
      }
      if (res.stderr && res.stderr.trim()) {
        process.stdout.write('--- stderr ' + res.label + ' ---\n' + clip(res.stderr).trimEnd() + '\n');
      }
    }
  }
  return results;
}

async function runParallel(items, opts) {
  return Promise.all(items.map(async (item) => {
    const res = await runOne(item.label, item.file, opts);
    if (res.ok) {
      process.stdout.write('ok   ' + res.label + ' (' + res.ms + ' ms)\n');
    } else {
      process.stdout.write('FAIL ' + res.label + ' (' + res.ms + ' ms' +
        (res.timedOut ? ', таймаут ' + opts.timeoutMs + ' ms' : ', код ' + res.code) + ')\n');
      if (res.stdout && res.stdout.trim()) {
        process.stdout.write('--- stdout ' + res.label + ' ---\n' + clip(res.stdout).trimEnd() + '\n');
      }
      if (res.stderr && res.stderr.trim()) {
        process.stdout.write('--- stderr ' + res.label + ' ---\n' + clip(res.stderr).trimEnd() + '\n');
      }
    }
    return res;
  }));
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write('run_all_tests: ' + err.message + '\n');
    process.exit(1);
    return;
  }
  if (opts.help) {
    process.stdout.write(
      'Использование: node tools/run_all_tests.js [--parallel] [--validate] ' +
      '[--filter SUBSTR] [--timeout MS] [--list]\n'
    );
    return;
  }
  let items = discoverTests().map((file) => ({
    file: file,
    label: path.basename(file)
  }));
  if (opts.filter) {
    items = items.filter((item) => item.label.indexOf(opts.filter) >= 0);
  }
  if (opts.validate) {
    items.unshift({ file: path.join(TOOLS_DIR, 'validate_data.js'), label: 'validate_data.js' });
  }
  if (opts.list) {
    for (const item of items) process.stdout.write(item.label + '\n');
    return;
  }
  if (!items.length) {
    process.stderr.write('run_all_tests: не найдено ни одного теста\n');
    process.exit(1);
    return;
  }

  process.stdout.write('SkyNew: запуск ' + items.length + ' набор(ов) тестов' +
    (opts.parallel ? ' (параллельно)' : '') + ', таймаут ' + opts.timeoutMs + ' ms\n');
  const started = Date.now();
  const results = opts.parallel
    ? await runParallel(items, opts)
    : await runSequential(items, opts);
  const totalMs = Date.now() - started;
  const failed = results.filter((r) => !r.ok);
  const passed = results.length - failed.length;
  process.stdout.write('\nИтого: ' + passed + ' ok, ' + failed.length + ' fail, ' +
    totalMs + ' ms\n');
  if (failed.length) {
    process.stdout.write('Провалены: ' + failed.map((r) => r.label).join(', ') + '\n');
    process.exit(1);
  }
}

main().catch((err) => {
  process.stderr.write('run_all_tests: ' + (err && err.stack ? err.stack : String(err)) + '\n');
  process.exit(1);
});
