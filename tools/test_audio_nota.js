/* Аудио из Nota DAW (MCP): музыка, звуки войск и UI в assets/audio. */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
let pass = 0, fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}

const idx = JSON.parse(read('assets/audio/index.json'));
const SFX = ['sword','bow','staff','heal','golem','dragon','beast','cavalry','pick','horn','spirit','frost','giant'];
const musicNames = ['music_menu', 'music_battle'];
const UI = ['click','open','close','toggle','error'];
const UNIT_IDS = ['knight','arbalest','velikan','skripun','gromoboy','dirizhablik','charoplet',
  'tselitel','sky_serpent','lancer','young_serpent','zemlekop','bes','kavaleriya','vihrevaya',
  'stone_guard','zaklinatelnitsa','flame_hound','valunshchik','frost_guard','strazh','ohotnica',
  'iskrozhrets','klinok','grozoderzhets'];

ok('index.json: sampleRate 44100 и каналы sfx mono / music stereo',
  idx.sampleRate === 44100 && idx.channels && idx.channels.sfx === 1 && idx.channels.music === 2,
  { sr: idx.sampleRate, ch: idx.channels });

let sfxOk = true, sfxBad = [];
for (const name of SFX) {
  const e = (idx.sfx || []).find(x => x && x.name === name);
  if (!e) { sfxOk = false; sfxBad.push({ name, missing: true }); continue; }
  for (const ext of ['ogg', 'mp3']) {
    const f = path.join(ROOT, 'assets/audio/sfx', name + '.' + ext);
    if (!fs.existsSync(f) || fs.statSync(f).size < 1500) { sfxOk = false; sfxBad.push({ name, ext }); }
  }
  if (!(e.duration > 0.2 && e.duration <= 3.0) || !(e.peakDb <= -1 && e.peakDb >= -6)) {
    sfxOk = false; sfxBad.push({ name, dur: e.duration, peak: e.peakDb });
  }
}
ok('звуки войск из Nota: 13 общих SFX, OGG+MP3 на месте, нормализованы по пику/длительности',
  sfxOk, sfxBad.slice(0, 8));

let musOk = true, musBad = [];
for (const name of musicNames) {
  const e = (idx.music || []).find(x => x && x.name === name);
  if (!e) { musOk = false; musBad.push({ name, missing: true }); continue; }
  for (const ext of ['ogg', 'mp3']) {
    const f = path.join(ROOT, 'assets/audio/music', name + '.' + ext);
    if (!fs.existsSync(f) || fs.statSync(f).size < 700 * 1024) { musOk = false; musBad.push({ name, ext, size: fs.existsSync(f) ? fs.statSync(f).size : 0 }); }
  }
  if (!(e.duration >= 60 && e.duration <= 95) || !(e.lufs <= -15 && e.lufs >= -21)) {
    musOk = false; musBad.push({ name, dur: e.duration, lufs: e.lufs });
  }
}
ok('музыка из Nota: новые menu/battle (OGG+MP3, 60-95 c, LUFS около -17.5..-18)',
  musOk, musBad);

// --- индивидуальные наборы звуков юнитов ---
let unitOk = true, unitBad = [];
let unitFiles = 0;
for (const id of UNIT_IDS) {
  for (const part of ['attack', 'spawn', 'death']) {
    const name = 'u_' + id + '_' + part;
    const e = (idx.sfx || []).find(x => x && x.name === name);
    if (!e) { unitOk = false; unitBad.push({ name, missing: true }); continue; }
    for (const ext of ['ogg', 'mp3']) {
      const f = path.join(ROOT, 'assets/audio/sfx', name + '.' + ext);
      if (!fs.existsSync(f) || fs.statSync(f).size < 1200) { unitOk = false; unitBad.push({ name, ext }); }
      else unitFiles++;
    }
    const maxDur = part === 'attack' ? 1.2 : (part === 'spawn' ? 1.3 : 1.15);
    const minDur = part === 'attack' ? 0.4 : (part === 'spawn' ? 0.6 : 0.45);
    if (!(e.duration >= minDur && e.duration <= maxDur) || !(e.peakDb <= -1) || !(e.rmsDb <= -14.5 && e.rmsDb >= -20.5)) {
      unitOk = false; unitBad.push({ name, dur: e.duration, peak: e.peakDb, rms: e.rmsDb });
    }
  }
}
let walkGone = true;
for (const id of UNIT_IDS) {
  if ((idx.sfx || []).some(x => x && x.name === 'u_' + id + '_walk')) walkGone = false;
  for (const ext of ['ogg', 'mp3']) {
    if (fs.existsSync(path.join(ROOT, 'assets/audio/sfx', 'u_' + id + '_walk.' + ext))) walkGone = false;
  }
}
ok('каждый из 25 юнитов (20 войск + 5 героев) имеет свои attack/spawn/death (75 звуков, OGG+MP3); шагов нет',
  unitOk && unitFiles === 150 && walkGone, { files: unitFiles, walkGone, bad: unitBad.slice(0, 8) });

let uiOk = true, uiBad = [];
for (const name of UI) {
  const e = (idx.sfx || []).find(x => x && x.name === name);
  if (!e) { uiOk = false; uiBad.push({ name, missing: true }); continue; }
  for (const ext of ['ogg', 'mp3']) {
    const f = path.join(ROOT, 'assets/audio/sfx', name + '.' + ext);
    if (!fs.existsSync(f) || fs.statSync(f).size < 1200) { uiOk = false; uiBad.push({ name, ext }); }
  }
  if (!(e.duration > 0.15 && e.duration <= 0.6) || !(e.rmsDb <= -12.5 && e.rmsDb >= -17.5)) {
    uiOk = false; uiBad.push({ name, dur: e.duration, rms: e.rmsDb });
  }
}
ok('кнопки: click/open/close/toggle/error пересобраны в Nota, OGG+MP3, длиннее 0.15 с и выровнены по громкости',
  uiOk, uiBad);

const audio = read('js/audio.js');
ok('audio.js: файловый SFX реально подключён к графу (src.connect(g) в _startBuffer)',
  /A\._startBuffer\s*=\s*function[\s\S]*?src\.buffer\s*=\s*buf[\s\S]*?src\.connect\(g\)[\s\S]*?out\.connect\(A\.buses\.sfx\)/.test(audio));
ok('audio.js: старые 13 SFX и фолбэк-синтез сохранены',
  SFX.every(n => new RegExp('\\b' + n + ':\\s*\\{\\s*file:\\s*\'sfx/' + n + '\'').test(audio)) &&
  SFX.every(n => audio.includes("case '" + n + "'")));

ok('audio.js: UNIT_IDS = 25, манифест u_<id>_attack/spawn/death генерируется, есть A.has',
  UNIT_IDS.every(id => new RegExp("'" + id + "'").test(audio)) &&
  /UNIT_PARTS\s*=\s*\{[\s\S]*?attack:[\s\S]*?spawn:[\s\S]*?death:/.test(audio) &&
  !/UNIT_PARTS\s*=\s*\{[\s\S]*?walk:/.test(audio) &&
  /MANIFEST\[key\]\s*=\s*\{\s*file:\s*'sfx\/'\s*\+\s*key/.test(audio) &&
  /A\.has\s*=\s*function/.test(audio));

ok('audio.js: боевой прелоад экономит ресурсы — база + только войска/герои из состояния, UI в PRELOAD_CORE',
  /const PRELOAD_BATTLE\s*=\s*\[[\s\S]*?\]/.test(audio) &&
  /function battlePreloadList\(\)/.test(audio) &&
  /A\.preload\(battlePreloadList\(\)\)/.test(audio) &&
  /A\.battlePreloadList\s*=\s*battlePreloadList/.test(audio) &&
  /out\.push\('u_' \+ id \+ '_attack', 'u_' \+ id \+ '_spawn', 'u_' \+ id \+ '_death'\)/.test(audio) &&
  !/PRELOAD_BATTLE\s*=\s*\[[\s\S]*?\]\.concat\(UNIT_IDS\.map/.test(audio) &&
  UI.every(n => new RegExp("'" + n + "'\\.?\\s*,?").test((audio.match(/PRELOAD_CORE\s*=\s*\[[\s\S]*?\]/) || [''])[0])) &&
  UI.every(n => {
    const m = audio.match(new RegExp('\\b' + n + ':\\s*\\{[^}]*gain:\\s*([0-9.]+)'));
    return m && Number(m[1]) >= 0.9;
  }));

ok('audio.js: защита от двойных кликов и лагов на слабом устройстве',
  /document\.addEventListener\('click',[\s\S]*?\},\s*true\)/.test(audio) &&
  /_lastUiAt/.test(audio) &&
  /A\.isLowPower\s*=\s*function/.test(audio) &&
  /_live\s*>=/.test(audio) &&
  /workerCount\s*=\s*A\.isLowPower\(\)\s*\?\s*1\s*:\s*3/.test(audio));

ok('audio.js: громкость звуков войск поднята (attack/spawn gain >= 1.0), UI клики громкие',
  /attack:\s*\{\s*gain:\s*(1\.[0-9]+|1)/.test(audio) &&
  /spawn:\s*\{\s*gain:\s*(1\.[0-9]+|1)/.test(audio) &&
  /death:\s*\{\s*gain:\s*(1\.[0-9]+|1)/.test(audio) &&
  UI.every(n => {
    const m = audio.match(new RegExp('\\b' + n + ':\\s*\\{[^}]*gain:\\s*([0-9.]+)'));
    return m && Number(m[1]) >= 0.9;
  }));

ok('audio.js: фолбэк для u_<id>_attack/spawn/death и глобальный клик по кнопкам без дублей',
  /\^u_\(\[a-z0-9_\]\+\)_\(attack\|spawn\|death\)\$/.test(audio) &&
  /UNIT_SFX_FAMILY/.test(audio) &&
  /BTN_SEL/.test(audio) && /document\.addEventListener\('click'/.test(audio) && /_lastAnyAt/.test(audio));

const battle = read('js/battle/battle.js');
ok('battle.js: unitSfxName(u, part) использует u_<id>_<part> с проверкой Sky.Audio.has и фолбэк',
  /function unitSfxName\(u, part\)/.test(battle) &&
  /'u_' \+ id \+ '_' \+ part/.test(battle) &&
  /Sky\.Audio\.has\(key\)/.test(battle) &&
  UNIT_IDS.every(id => new RegExp('\\b' + id + ':').test((battle.match(/const UNIT_SFX\s*=\s*\{[\s\S]*?\};/) || [''])[0])));

ok('battle.js: атака каждый раз, появление и гибель вызывают персональные звуки; шагов нет',
  (battle.match(/sfx\(unitSfxName\(u, 'attack'\)\)/g) || []).length >= 3 &&
  !/Math\.random\(\)[^\n]*sfx\(unitSfxName/.test(battle) &&
  /sfx\(unitSfxName\(u, 'spawn'\)\)/.test(battle) &&
  /u\.dead = true;\s*sfx\(unitSfxName\(u, 'death'\)\)/.test(battle) &&
  !/tickUnitWalkSfx/.test(battle) &&
  !/unitSfxName\(u, 'walk'\)/.test(battle) &&
  !/u_[a-z0-9_]+_walk/.test(battle + audio) &&
  /sfx\(unitSfxName\(u, 'spawn'\)\);[\s\S]{0,80}if \(firstDrop\) sfx\('horn'\)/.test(battle));

if (fail) {
  console.log('test_audio_nota: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_audio_nota: ' + pass + ' passed, 0 failed');
