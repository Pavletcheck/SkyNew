/* SkyNew — серверные правила имён (зеркало js/core/names.js).
 * Используется /save/name-check и проверкой смены имени в CloudStore.put.
 */
'use strict';

const crypto = require('crypto');

const MIN_LEN = 2;
const MAX_LEN = 16;
const PREFIX = 'Игрок';

const FORBIDDEN = [
  'хуй', 'хуе', 'хуё', 'хуя', 'хуи', 'huy', 'hui',
  'пизд', 'pizd',
  'бляд', 'блят', 'blyad', 'blyat',
  'ебан', 'ебат', 'ебал', 'ебу', 'еби', 'ебл', 'yeban', 'yebat', 'ebal', 'ebat',
  'сука', 'сучк', 'suka', 'suchk',
  'мудак', 'мудил', 'mudak', 'mudil',
  'долбоеб', 'dolboeb', 'пидор', 'пидар', 'pidor', 'гандон', 'гондон', 'gandon',
  'залуп', 'zalup', 'манда', 'manda', 'мразь', 'mraz', 'ублюд', 'ublyud', 'шлюх', 'shlyuh',
  'нацист', 'natsist', 'фашист', 'fashist',
  'дурак', 'идиот', 'дебил', 'кретин',
  'fuck', 'fuk', 'shit', 'bitch', 'cunt', 'dick', 'pussy', 'whore', 'slut',
  'nigger', 'nigga', 'faggot', 'asshole', 'motherfuck', 'hitler', 'nazi', 'pedo'
];

function normalizeName(raw) {
  return String(raw == null ? '' : raw)
    .replace(/\u00a0/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function foldCheck(raw) {
  let t = normalizeName(raw).toLowerCase().replace(/ё/g, 'е');
  t = t
    .replace(/@/g, 'a').replace(/\$/g, 's').replace(/!/g, 'i')
    .replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e')
    .replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't');
  const letters = t.replace(/[^a-zа-я]/g, '');
  const squeeze = letters.replace(/(.)\1+/g, '$1');
  const look = letters
    .replace(/a/g, 'а').replace(/c/g, 'с').replace(/e/g, 'е')
    .replace(/h/g, 'н').replace(/k/g, 'к').replace(/m/g, 'м')
    .replace(/o/g, 'о').replace(/p/g, 'р').replace(/t/g, 'т')
    .replace(/x/g, 'х').replace(/y/g, 'у');
  const squeezeLook = look.replace(/(.)\1+/g, '$1');
  return [t.replace(/[^a-zа-я0-9]/g, ''), letters, squeeze, look, squeezeLook];
}

const FOLDED = FORBIDDEN.map(function (w) {
  const f = foldCheck(w);
  return f[2] || w;
}).filter(function (w) { return w && w.length >= 3; });

function hasForbidden(raw) {
  const variants = foldCheck(raw);
  for (let i = 0; i < FOLDED.length; i++) {
    const stem = FOLDED[i];
    for (let j = 0; j < variants.length; j++) {
      if (variants[j] && variants[j].indexOf(stem) >= 0) return true;
    }
  }
  return false;
}

function validateName(raw) {
  const name = normalizeName(raw);
  if (name.length < MIN_LEN || name.length > MAX_LEN) {
    return { ok: false, code: 'name_length', error: 'Имя: от 2 до 16 символов', name: name };
  }
  if (!/^[А-Яа-яЁёA-Za-z0-9 -]+$/.test(name)) {
    return { ok: false, code: 'name_chars', error: 'Только буквы, цифры, пробел и дефис', name: name };
  }
  if (hasForbidden(name)) {
    return { ok: false, code: 'name_forbidden', error: 'Это имя запрещено', name: name };
  }
  return { ok: true, code: '', error: '', name: name };
}

function nameKey(raw) {
  return normalizeName(raw).toLowerCase().replace(/ё/g, 'е');
}

function randomPlayerName() {
  const first = 1 + crypto.randomInt(9);
  let out = PREFIX + String(first);
  for (let i = 0; i < 9; i++) out += String(crypto.randomInt(10));
  return out;
}

module.exports = {
  MIN_LEN,
  MAX_LEN,
  FORBIDDEN,
  normalizeName,
  hasForbidden,
  validateName,
  nameKey,
  randomPlayerName
};
