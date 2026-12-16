/* SkyNew — глобальная конфигурация */
(function () {
  window.Sky = window.Sky || {};

  /* Локальный запуск (tools/dev_server.js) и тестовый поддомен работают
     на своём origin: API-запросы идут туда же, а не на прод. Иначе локальная
     игра писала бы тестовые сейвы в боевую базу. */
  const HOST = (window.location && location.hostname) || '';
  const IS_LOCAL = HOST === 'localhost' || HOST === '127.0.0.1' || HOST === '::1';
  const IS_TEST = /^test\./.test(HOST);
  const SAME_ORIGIN_API = (IS_LOCAL || IS_TEST) && location.protocol !== 'file:'
    ? location.origin
    : '';

  Sky.Config = {
    VERSION: 1,
    SAVE_KEY: 'skyname_save_v1',
    GRID: 44,
    MAX_TH: 10,

    TILE_W: 64,
    TILE_H: 40,

    // Все таймеры сжаты: 1 день стройки ≈ 2.9 часа игры
    TIME_SCALE: 0.12,
    // Ресурсы добываются базовыми темпами (единицы в час)
    PRODUCTION_MULT: 1,

    MIN_ZOOM: 0.28,
    MAX_ZOOM: 2.2,
    // Стартовый зум деревни: fit по bbox построек + 2 клетки.
    // Минимум держит базу крупно (как в классике жанра), максимум не даёт
    // крошечной базе превратиться в один гигантский спрайт.
    FIT_ZOOM: { MAX: 1.25, MIN_MOBILE: 0.7, MIN_DESKTOP: 0.8, MOBILE_WIDTH: 700 },

    BATTLE_TIME: 180,
    LOOT_PERCENT: 0.2,

    /* Платежи. url — адрес API без слэша на конце; enabled — общий выключатель.
       В ВК покупки идут за голоса (VKWebAppShowOrderBox) — vk:true.
       На standalone-сайте карты/СБП через Prodamus ещё не настроены — web:false:
       кнопки и подписка «Небесный пропуск» не показываются. */
    PAYMENTS: {
      url: SAME_ORIGIN_API || 'https://skynew.space',
      enabled: true,
      /* Локально VK-покупки выключены: реальные голоса не тратим. */
      vk: !(IS_LOCAL || IS_TEST),
      web: false
    },

    /* Публичный канал поддержки (правила ВК 2.4.1). Замените на почту
       или сообщество ВК. */
    SUPPORT_URL: 'mailto:support@skynew.space',

    /* Отладочная панель в релиз не входит. Здесь хранится только
       SHA-256-хеш локального пароля разработчика (сам пароль в репозитории
       не хранится). Чтобы сменить — замените хеш. */
    DEBUG_PASSWORD_HASH: '2e3a1aa155f5766c43c285ea3bfa63ee9b6420448663a2ed1676d009cdb48495',

    COLORS: {
      grass1: '#6fae4f',
      grass2: '#66a447',
      grassDark: '#5b9440',
      grid: 'rgba(30,70,25,0.16)',
      water: '#3f7fbf',
      gold: '#f6c945',
      elixir: '#3FB8FF',
      elixirLight: '#9FE6FF',
      dark: '#5b3f8f',
      gems: '#5fd6ff',
      ui: '#1b2333',
      ui2: '#232e45',
      ui3: '#2e3b57',
      accent: '#ffcf57',
      danger: '#e5533d',
      ok: '#54c96b',
      text: '#f3f6ff',
      textDim: '#a9b6cf'
    }
  };
})();
