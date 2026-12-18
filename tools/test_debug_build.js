#!/usr/bin/env node
/* Проверка защиты релиза от debug-бэкдора:
 *  - index.html не подключает js/debug.js;
 *  - в js/config.js, README.md нет старого пароля/хеша и ?debug=1;
 *  - tools/build_release.js исключает js/debug.js и содержит guard. */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const OLD_PASSWORD = 'SkyNew-Dev-2026';
const OLD_HASH = 'b0786d4feb813253ba2f4ec4ff3e7471f1ef498cf496490897db2a4ff2d4b414';

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

const index = read('index.html');
assert.ok(!/js\/debug\.js/i.test(index), 'index.html не должен подключать js/debug.js');
assert.ok(!index.includes('?debug=1'), 'index.html не должен содержать ?debug=1');

const config = read('js/config.js');
assert.ok(!config.includes(OLD_PASSWORD), 'js/config.js: найден старый пароль');
assert.ok(!config.includes(OLD_HASH), 'js/config.js: найден старый хеш');
assert.ok(!config.includes('?debug=1'), 'js/config.js: найдена строка ?debug=1');
const m = config.match(/DEBUG_PASSWORD_HASH\s*:\s*'([0-9a-f]{64})'/);
assert.ok(m, 'js/config.js: DEBUG_PASSWORD_HASH должен быть SHA-256 (64 hex)');
assert.notStrictEqual(m[1], OLD_HASH, 'js/config.js: хеш не должен совпадать со старым');

const readme = read('README.md');
assert.ok(!readme.includes(OLD_PASSWORD), 'README.md: найден старый пароль');
assert.ok(!readme.includes(OLD_HASH), 'README.md: найден старый хеш');
assert.ok(!readme.includes('?debug=1'), 'README.md: найдена инструкция ?debug=1');

const build = read('tools/build_release.js');
assert.ok(/RELEASE_EXCLUDES/.test(build) && /'js\/debug\.js'/.test(build),
  'build_release.js должен исключать js/debug.js из релиза');
assert.ok(/OLD_DEBUG_PASSWORD/.test(build) && /OLD_DEBUG_HASH/.test(build),
  'build_release.js должен содержать guard на старый пароль/хеш');
assert.ok(/debug\.js/.test(build) && /запрещён debug-бэкдор/.test(build),
  'build_release.js должен падать, если debug.js попал в dist');
assert.ok(/stripDebugSecretsFromDist/.test(build) && /DEBUG_PASSWORD_HASH/.test(build),
  'build_release.js должен вырезать DEBUG_PASSWORD_HASH из dist/js/config.js');
assert.ok(/в dist\/js\/config\.js остался DEBUG_PASSWORD_HASH/.test(build),
  'build_release.js должен падать, если DEBUG_PASSWORD_HASH остался в dist/js/config.js');
assert.ok(/stripDebugSecretsFromDist\(outDir\)/.test(build),
  'build_release.js должен вызывать stripDebugSecretsFromDist до проверок');
assert.ok(/DEBUG_PASSWORD_HASH\s*:\s*'[0-9a-f]{64}'/.test(config),
  'debug-режим в исходниках/dev должен сохранить DEBUG_PASSWORD_HASH');

console.log('test_debug_build: OK');
