/* SkyNew — ПвЕ-кампания: данные 100 уровней (10 регионов × 10 уровней)
   Только данные и детерминированные расчёты. API кампании — в campaign.js. */
(function () {
  'use strict';
  window.Sky = window.Sky || {};

  /* ================================================================
     Регионы: 1–10 → Цитадель 1…10
     ================================================================ */
  const REGIONS = [
    {
      th: 1, name: 'Зелёные луга', accent: '#7ddf6a',
      levels: ['Лагерь', 'Тропинка', 'Мостик', 'Роща', 'Холмик', 'Ручей', 'Мельница', 'Ферма', 'Дозор', 'Ворота']
    },
    {
      th: 2, name: 'Каменные холмы', accent: '#d8c08a',
      levels: ['Утёс', 'Каменоломня', 'Овраг', 'Валуны', 'Ущелье', 'Терраса', 'Шахта', 'Скалолаз', 'Гребень', 'Крепость']
    },
    {
      th: 3, name: 'Лесной край', accent: '#5fbf7a',
      levels: ['Опушка', 'Чаща', 'Поляна', 'Дубы', 'Мшистый', 'Корни', 'Грибница', 'Хижина', 'Тропа зверя', 'Сердце леса']
    },
    {
      th: 4, name: 'Песчаные дюны', accent: '#f0cf7a',
      levels: ['Бархан', 'Оазис', 'Караван', 'Пески', 'Скарабей', 'Мираж', 'Пирамида', 'Колодец', 'Буря', 'Сокровищница']
    },
    {
      th: 5, name: 'Кристальные скалы', accent: '#8fe8ff',
      levels: ['Кристалл', 'Пещера', 'Сияние', 'Грани', 'Самоцвет', 'Шахта', 'Радуга', 'Призма', 'Гейзер', 'Сокровище']
    },
    {
      th: 6, name: 'Огненные горы', accent: '#ff9a5c',
      levels: ['Подножие', 'Лава', 'Кузница', 'Пепел', 'Вулкан', 'Огненный мост', 'Тлеющий', 'Магма', 'Жерло', 'Пламя']
    },
    {
      th: 7, name: 'Ледяные пики', accent: '#bfe8ff',
      levels: ['Снега', 'Ледник', 'Сосулька', 'Мороз', 'Пик', 'Лавина', 'Прорубь', 'Белый ветер', 'Айсберг', 'Стужа']
    },
    {
      th: 8, name: 'Грозовой архипелаг', accent: '#b08cff',
      levels: ['Молния', 'Гром', 'Шторм', 'Волны', 'Маяк', 'Риф', 'Буря', 'Гроза', 'Водоворот', 'Громовой зал']
    },
    {
      th: 9, name: 'Лунные острова', accent: '#cfd8ff',
      levels: ['Звёздный мыс', 'Полумесяц', 'Сумрак', 'Ночная тропа', 'Серебряный бор', 'Комета', 'Туман', 'Грёзы', 'Лунный свет', 'Затмение']
    },
    {
      th: 10, name: 'Небесная цитадель', accent: '#ffe08a',
      levels: ['Небесные врата', 'Облачный сад', 'Парящий мост', 'Гнездо ветра', 'Звёздный храм', 'Лунный трон', 'Гром-птица', 'Крылья неба', 'Солнечный шпиль', 'Небесный трон']
    }
  ];

  /* Архетипы баз. Реализацию раскладок добавит js/pve/layouts.js,
     здесь только детерминированный выбор для каждого уровня. */
  const ARCHETYPES = ['ring', 'open', 'twin', 'corner', 'core', 'maze'];

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* Вместимость складов Цитадели нужного уровня (фолбэк — геометрия). */
  function capOf(th, cur) {
    const rows = Sky.Data && Sky.Data.townHall && Sky.Data.townHall.levels;
    const row = rows && rows[Math.min(rows.length - 1, Math.max(0, th - 1))];
    const cap = row && row.storageCap && row.storageCap[cur];
    if (cap) return cap;
    return Math.round(2500 * Math.pow(2.4, th - 1));
  }

  function roundTo(n, step) {
    return Math.max(step, Math.round(n / step) * step);
  }

  /* Детерминированное зерно базы: одинаковое на всех устройствах. */
  function seedOf(id, th) {
    let s = (Math.imul(id, 2654435761) ^ Math.imul(th, 3266489917) ^ 0x9E3779B9) >>> 0;
    if (s === 0) s = 7919;
    return s;
  }

  const list = [];
  const levels = {};

  for (let i = 0; i < REGIONS.length; i++) {
    const region = REGIONS[i];
    const th = region.th;
    const capGold = capOf(th, 'gold');
    const capElixir = capOf(th, 'elixir');
    const capDark = th >= 7 ? capOf(th, 'dark') : 0;

    for (let k = 0; k < 10; k++) {
      const id = i * 10 + k + 1;
      const rng = mulberry32(Math.imul(id, 97) + 13);
      // Внутри региона награда плавно растёт: 0.85 → 1.12
      const growth = 0.85 + k * 0.03;
      const jitter = 0.94 + rng() * 0.12;

      const gold = roundTo(capGold * 0.12 * growth * jitter, 10);
      const elixir = roundTo(capElixir * 0.11 * growth * jitter, 10);

      const level = {
        id,
        th,
        region: i + 1,
        regionName: region.name,
        params: k + 1,
        name: region.levels[k],
        archetypeId: ARCHETYPES[(id * 5 + th * 3) % ARCHETYPES.length],
        seed: seedOf(id, th),
        /* Ориентир лута на карте; фактический лут считает сцена боя. */
        loot: {
          gold: roundTo(capGold * 0.16 * growth, 10),
          elixir: roundTo(capElixir * 0.15 * growth, 10),
          dark: capDark ? roundTo(capDark * 0.02, 10) : 0
        },
        /* Награда только за первое прохождение (звёзды > 0). */
        firstReward: {
          gold,
          elixir,
          gems: id % 10 === 0 ? 10 : 3
        }
      };

      list.push(level);
      levels[id] = level;
    }
  }

  Sky.PveData = {
    regions: REGIONS,
    archetypes: ARCHETYPES,
    levels,
    list,
    totalStars: list.length * 3
  };
})();
