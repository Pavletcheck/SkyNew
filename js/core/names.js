/* SkyNew — правила имён игроков: генерация, проверка символов/длины и
 * запрещённых слов. Дублируется на сервере (server/names.js), сервер —
 * источник истины по уникальности имён (POST /save/name-check и /save/put).
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const N = root.Sky.Names = root.Sky.Names || {};

  const MIN_LEN = 2;
  const MAX_LEN = 16;
  const PREFIX = 'Игрок';

  /* Стебли запрещённых слов (мат, оскорбления, славы) — проверяются как
     подстроки после нормализации (регистр, leet, повторы, разделители). */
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

  N.MIN_LEN = MIN_LEN;
  N.MAX_LEN = MAX_LEN;
  N.FORBIDDEN = FORBIDDEN;
  N.normalizeName = normalizeName;
  N.hasForbidden = hasForbidden;

  N.validateName = function (raw) {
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
  };

  N.nameKey = function (raw) {
    return normalizeName(raw).toLowerCase().replace(/ё/g, 'е');
  };

  N.randomPlayerName = function (rand) {
    function digit() {
      if (typeof rand === 'function') {
        const v = Number(rand());
        if (Number.isFinite(v)) return Math.floor(Math.abs(v) * 10) % 10;
      }
      try {
        const c = root.crypto || (typeof crypto !== 'undefined' ? crypto : null);
        if (c && typeof c.getRandomValues === 'function') {
          const a = new Uint8Array(1);
          c.getRandomValues(a);
          return a[0] % 10;
        }
      } catch (e) { /* fallback ниже */ }
      return Math.floor(Math.random() * 10);
    }
    let out = PREFIX + String(1 + (digit() % 9));
    for (let i = 0; i < 9; i++) out += String(digit());
    return out;
  };

  N.errorText = function (res) {
    if (!res) return 'Не удалось проверить имя';
    if (res.error) return String(res.error);
    const code = res.code || res.reason || '';
    if (code === 'name_taken' || code === 'taken') return 'Это имя уже занято';
    if (code === 'name_forbidden' || code === 'forbidden') return 'Это имя запрещено';
    if (code === 'name_length' || code === 'length') return 'Имя: от 2 до 16 символов';
    if (code === 'name_chars' || code === 'chars') return 'Только буквы, цифры, пробел и дефис';
    return 'Не удалось проверить имя';
  };

  function apiBase() {
    const cfg = (root.Sky && root.Sky.Config && root.Sky.Config.PAYMENTS) || {};
    const url = cfg.url ? String(cfg.url).replace(/\/+$/, '') : '';
    if (url) return url;
    try { return (root.location && root.location.origin) ? String(root.location.origin) : ''; }
    catch (e) { return ''; }
  }

  /* Асинхронная проверка: запрещённые слова/формат локально, уникальность —
     на сервере (/save/name-check с той же авторизацией, что /save/get).
     Без облака/сети имя не меняем, чтобы не создать дубль. */
  N.checkAvailable = function (raw, opts) {
    const v = N.validateName(raw);
    if (!v.ok) {
      return Promise.resolve({ ok: false, available: false, code: v.code, reason: v.code, error: v.error });
    }
    const C = root.Sky && root.Sky.Cloud;
    const auth = C && typeof C.authPayload === 'function' ? C.authPayload() : null;
    const base = apiBase();
    if (!auth || !base || typeof fetch !== 'function') {
      return Promise.resolve({
        ok: false, available: false, offline: true, code: 'offline',
        error: 'Не удалось проверить имя — нет связи с облаком'
      });
    }
    const body = Object.assign({ name: v.name }, auth);
    const options = opts || {};
    const timeoutMs = Math.max(1000, Math.min(15000, Number(options.timeoutMs) || 6000));
    let controller = null;
    try { controller = new AbortController(); } catch (e) { controller = null; }
    const timer = controller ? setTimeout(function () { try { controller.abort(); } catch (e) { /* ignore */ } }, timeoutMs) : null;
    const init = {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    };
    if (controller) init.signal = controller.signal;
    return fetch(base + '/save/name-check', init).then(function (res) {
      if (timer) clearTimeout(timer);
      return res.json().catch(function () { return {}; }).then(function (json) {
        if (res.status === 200 && json && json.ok === true) {
          if (json.available === true) return { ok: true, available: true, name: v.name };
          return {
            ok: false, available: false,
            code: json.reason || json.code || 'name_taken',
            reason: json.reason || json.code || 'name_taken',
            error: json.error || N.errorText(json)
          };
        }
        if (res.status === 400 || res.status === 403) {
          return { ok: false, available: false, code: 'auth', error: json && json.error === 'not_configured'
            ? 'Проверка имени временно недоступна' : 'Не удалось проверить имя — войдите в аккаунт' };
        }
        return { ok: false, available: false, code: 'server', error: 'Сервер не ответил — попробуйте позже' };
      });
    }).catch(function () {
      if (timer) clearTimeout(timer);
      return { ok: false, available: false, offline: true, code: 'offline',
        error: 'Не удалось проверить имя — проверьте соединение' };
    });
  };
})();
