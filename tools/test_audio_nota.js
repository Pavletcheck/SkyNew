/* Аудио из Nota DAW (MCP): музыка menu/battle и звуки войск в assets/audio. */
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
ok('звуки войск из Nota: 13 SFX, OGG+MP3 на месте, нормализованы по пику/длительности',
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
ok('музыка из Nota: новые menu/battle (OGG+MP3, 60–95 c, LUFS около -17.5..-18)',
  musOk, musBad);

const audio = read('js/audio.js');
ok('audio.js: все 13 звуков войск в MANIFEST и PRELOAD_BATTLE, фолбэк-синтез есть',
  SFX.every(n => new RegExp('\\b' + n + ':\\s*\\{\\s*file:\\s*\'sfx/' + n + '\'').test(audio)) &&
  (audio.match(/PRELOAD_BATTLE\s*=\s*\[[\s\S]*?\]/) || [''])[0].length > 0 &&
  SFX.every(n => (audio.match(/PRELOAD_BATTLE\s*=\s*\[[\s\S]*?\]/) || [''])[0].includes("'" + n + "'")) &&
  SFX.every(n => audio.includes("case '" + n + "'")));
ok('audio.js: громкость звуков войск поднята (gain >= 1.0), чтобы слышались поверх музыки',
  SFX.every(n => {
    const m = audio.match(new RegExp('\\b' + n + ':\\s*\\{[^}]*gain:\\s*([0-9.]+)'));
    return m && Number(m[1]) >= 1.0;
  }));


const battle = read('js/battle/battle.js');
const units = ['knight','arbalest','skripun','velikan','gromoboy','dirizhablik','charoplet','tselitel',
  'lancer','zemlekop','vihrevaya','stone_guard','frost_guard','valunshchik','sky_serpent','young_serpent',
  'bes','flame_hound','kavaleriya','zaklinatelnitsa','strazh','ohotnica','iskrozhrets','klinok','grozoderzhets'];
const mapBlock = (battle.match(/const UNIT_SFX\s*=\s*\{[\s\S]*?\};/) || [''])[0];
ok('battle.js: у каждого из 20 войск и 5 героев есть свой звук атаки/голоса',
  units.every(id => new RegExp('\\b' + id + ':').test(mapBlock)) &&
  /Math\.random\(\) < 0\.45\) sfx\(unitSfxName\(u\)\)/.test(battle) &&
  /Math\.random\(\) < 0\.40\) sfx\(unitSfxName\(u\)\)/.test(battle) &&
  /sfx\(firstDrop \? 'horn' : 'deploy'\)/.test(battle));

if (fail) {
  console.log('test_audio_nota: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(1);
}
console.log('test_audio_nota: ' + pass + ' passed, 0 failed');
