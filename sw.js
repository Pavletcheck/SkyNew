/* SkyNew — минимальный service worker без кэширования.
 *
 * Нужен для установки PWA (иконка на домашнем экране / установка на Android),
 * но ничего не кэширует и не перехватывает ответы: сеть и офлайн-логика игры
 * остаются полностью на условном коде приложения. Старые версии файлов из-за
 * SW появиться не могут.
 */
'use strict';

self.addEventListener('install', function () {
  try { self.skipWaiting(); } catch (e) { /* ignore */ }
});

self.addEventListener('activate', function (event) {
  try {
    if (event && typeof event.waitUntil === 'function') {
      event.waitUntil(self.clients.claim());
    } else {
      self.clients.claim();
    }
  } catch (e) { /* ignore */ }
});

/* Пустой обработчик fetch: браузер сам идёт в сеть, ничего не кэшируем
 * и не вызываем respondWith(). Нужен для installability в старых Chromium. */
self.addEventListener('fetch', function () {
  /* сеть по умолчанию — без respondWith */
});
