/* SkyNew — глобальная конфигурация */
(function () {
  window.Sky = window.Sky || {};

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
       В ВК покупки идут за голоса (VKWebAppShowOrderBox). На standalone-сайте
       (id='local') тот же сервер создаёт ссылку Prodamus: карты и СБП, плюс
       подписка «Небесный пропуск». Включать после проверки подписи, выдачи
       заказов и заполнения реквизитов в legal.html. */
    PAYMENTS: {
      url: '',
      enabled: false
    },

    /* Публичный канал поддержки (правила ВК 2.4.1). Замените на почту
       или сообщество ВК. */
    SUPPORT_URL: 'mailto:support@skynew.space',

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
