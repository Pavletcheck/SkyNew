# Сервер платежей (магазин алмазов SkyNew): ВКонтакте и Prodamus

Минимальный сервер на Node.js 18+ без единой внешней зависимости: только
встроенные модули `http`, `crypto`, `fs`, `path`, `querystring`, `url`.
Продаёт алмазы за голоса ВКонтакте и принимает карты/СБП через Prodamus,
выдавая покупки на сервере, а не в браузере.

Сервер не трогает игру: клиентская часть (`js/`, `index.html`, `assets/`)
уже умеет вызывать `VKWebAppShowOrderBox` и забирать заказы из
`GET /vk/purchases`; здесь только серверная половина. Для Prodamus клиент
запрашивает ссылку `POST /pay/link` и читает заказы/подписку
`GET /pay/purchases`.

Два платёжных контура полностью разделены: VK пишет в `players.json` и
`orders.json`, Prodamus — в `web.json`. Балансы VK-игроков Prodamus не
меняет: клиент применяет `chargeable`-заказы из `/pay/purchases` сам.

## Структура

```
server/
  payments.js      # HTTP-сервер, роутер, хранилище (запускается напрямую)
  pvp.js           # реальные ПвП-атаки: GCM-токены, record.pvp, кубки
  clans.js         # кланы, заявки/приглашения, чат, рейтинг, сезонные войны и билеты
  cloud.js         # облачные сейвы, ревизии, выдача покупок
  analytics.js     # приём /e и серверные события (purchase/refund/charge/...)
  time.js          # серверное время: Москва UTC+3, день/ISO-неделя
  economy.js       # каталог наград и идемпотентные /economy/claim|sync (server-ledger)
  retention.js     # серия подарка дня, возврат (returnMeta), первая неделя
  events.js        # событие ny2026: окно МСК, strict eventNy26, baseline, награды
  ny_activities.js # сугробы/босс события ny2026: лимиты и валидация
  plausibility.js  # античит additive-полей/события/удержания → trust.suspicious
  snowball.js      # безопасные «снежки» между игроками (record.snowball)
  cosmetics.js     # allowlist косметики и безопасная публичная проекция
  .env.example     # переменные без секретов
  README.md        # этот файл
  deploy/          # готовый деплой на Ubuntu 24.04 (см. deploy/README.md)
    install.sh     # идемпотентная установка: все server/*.js, staging+rollback
    Caddyfile      # reverse proxy + автоматический HTTPS
    skynew-pay.service
    backup.sh      # tar.gz + sha256 + ротация + офсайт (BACKUP_REMOTE)
    restore_check.sh # проверка восстановимости архива во временном каталоге
    healthcheck.sh # /health + webhook-алерт (ALERT_WEBHOOK_URL)
    skynew-backup.service / skynew-backup.timer       # ежедневно 04:30
    skynew-healthcheck.service / skynew-healthcheck.timer # каждые 5 минут
    README.md      # пошагово под reg.ru
  data/            # создаётся автоматически, в .gitignore
    players.json   # балансы VK (кеш, пересчитывается из заказов)
    orders.json    # журнал заказов VK (источник истины)
    web.json       # журнал Prodamus: orders/pending/subscriptions
    cloud/         # облачные сейвы: tokens.json + <sha256(player)>.json
    clans/         # кланы: clans/<id>.json, seasons/<seasonId>.json, meta.json
  cloud.js         # хранилище облачных сейвов, ревизии, выдача покупок
tools/
  test_payments.js # тесты VK: node tools/test_payments.js
  test_prodamus.js # тесты Prodamus: node tools/test_prodamus.js
  test_cloud_saves.js # тесты облака: node tools/test_cloud_saves.js
```

## Быстрый старт

```bash
# Node 18+; внешние пакеты не нужны
export VK_APP_ID=12345678
export VK_APP_SECRET='защищённый ключ из настроек VK'
export PUBLIC_URL='http://localhost:8787'
export ALLOWED_ORIGINS='*'
# Prodamus (необязательно для локальной отладки VK):
export PRODAMUS_FORM_URL='https://skynew.payform.ru'
export PRODAMUS_SECRET='секретный ключ страницы'
export PRODAMUS_SUBSCRIPTION_ID='id подписки из кабинета'

node server/payments.js
# [payments] listening on http://0.0.0.0:8787
```

PowerShell:

```powershell
$env:VK_APP_ID='12345678'
$env:VK_APP_SECRET='...'
$env:PUBLIC_URL='http://localhost:8787'
node server/payments.js
```

Проверка:

```bash
curl -sS http://localhost:8787/health
# {"ok":true}
```

Node 20.6+ умеет читать env-файл сам:

```bash
node --env-file=server/.env server/payments.js
```

На Node 18 задайте переменные вручную (или через systemd `EnvironmentFile=`).

## Быстрый деплой на Ubuntu 24.04 (игра + платежи на одном домене)

Для VPS (reg.ru и любой другой) есть готовый набор: `server/deploy/`
с Caddy, systemd-юнитом и идемпотентным `install.sh`. Caddy отдаёт статику
игры из `/var/www/skynew`, а `/vk/*`, `/pay/*`, `/clan/*`, `/health`,
`/static/*` проксирует на `127.0.0.1:8787`. Полная инструкция —
[`server/deploy/README.md`](deploy/README.md).

Кратко, из корня проекта:

```bash
# локально: собрать игру и упаковать dist/
node tools/build_release.js --out dist --allow-large
tar -czf skynew-dist.tar.gz -C dist .

# локально: залить установщик и архив на VPS
ssh root@IP 'mkdir -p /tmp/skynew'
scp -r server root@IP:/tmp/skynew/
scp skynew-dist.tar.gz root@IP:/tmp/skynew/

# на VPS: пакеты, skynew-пользователь, /opt/skynew-pay, статика,
# systemd, Caddy, ufw; третий аргумент — архив игры
bash /tmp/skynew/server/deploy/install.sh game.example.com admin@example.com \
  /tmp/skynew/skynew-dist.tar.gz

# на VPS: секреты (editor, не export) и проверка
nano /etc/skynew-pay.env      # VK_APP_ID, VK_APP_SECRET, PUBLIC_URL,
                              # PRODAMUS_FORM_URL, PRODAMUS_SECRET,
                              # PRODAMUS_SUBSCRIPTION_ID, ALLOWED_ORIGINS
systemctl restart skynew-pay
curl -fsS https://game.example.com/health
```

`install.sh` создаёт `/etc/skynew-pay.env` из `.env.example` (600),
копирует **все** `server/*.js` в `/opt/skynew-pay` со staging
(`/opt/skynew-pay.new-<pid>`) и бэкапом (`/opt/skynew-pay.bak-<ts>`),
создаёт `/var/lib/skynew-pay` (владелец `skynew`), ставит unit/timer
(`skynew-pay`, `skynew-healthcheck.timer`, `skynew-backup.timer`) и
ops-скрипты в `/usr/local/sbin/`, распаковывает игру в `/var/www/skynew`
(`caddy:caddy`, `a+rX`), подставляет домен и корень статики в
`/etc/caddy/Caddyfile` (с бэкапом), включает ufw (22/80/443), проверяет
`/health` и прогоняет smoke-тест бэкапа/`restore_check` (при его ошибке
установка завершается с кодом 1 и предупреждением). Env, данные и уже
установленная статика при повторном запуске не перезаписываются.

Бэкапы: `/usr/local/sbin/skynew-backup.sh` → `/var/backups/skynew-pay`
(tar.gz + sha256, ротация 14 дней, офсайт через `BACKUP_REMOTE`/rsync);
скрипт включает `DATA_DIR/clans/**` и проверяет структуру кланов/сезонов
перед упаковкой, `/usr/local/sbin/skynew-restore-check.sh` проверяет свежий
архив во временном каталоге (включая клановые инварианты: уникальные
nameKey/tagKey, один лидер, валидные player-ключи, ссылки matchId).
Healthcheck: `skynew-healthcheck.timer` каждые 5 минут
(`/usr/local/sbin/skynew-healthcheck.sh`, алерт через `ALERT_WEBHOOK_URL`).
Kill switch: `KILL_VK_PAYMENTS=1` / `KILL_WEB_PAYMENTS=1`, для кланов —
`CLANS_DISABLED=1` / `CLAN_WAR_DISABLED=1`. Публичные
эндпоинты: `/time`, `/leaderboard`, `/payments/status`, `/clan/list`,
`/clan/rating`, `/clan/season`; `/health` проверяет запись `DATA_DIR` и
свободное место (`MIN_FREE_MB`, ошибки `data_dir_unwritable`/`disk_low`).

Без архива игры (`GAME_ARCHIVE`/`GAME_DIR`) скрипт ставит только API и
предупреждает, что статика не установлена — установка не падает. Вручную
остаются DNS A-запись, секреты, настройки ВК («Размещение» и «Платежи»)
и тестовая покупка.

## Переменные окружения

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `VK_APP_ID` | — | ID приложения/игры. Сверяется с `app_id` уведомлений и `vk_app_id` у `/vk/purchases`. Без него проверка app_id отключена. |
| `VK_APP_SECRET` | — | Защищённый ключ. **Обязателен**: без него уведомления получают 500, а `/vk/purchases` — 500. |
| `PUBLIC_URL` | — | Публичный HTTPS-адрес сервера без слэша. Из него строится `photo_url = {PUBLIC_URL}/static/gem.png`. Пусто — `photo_url` не отдаётся. |
| `PORT` | `8787` | Порт HTTP-сервера. |
| `DATA_DIR` | `server/data` | Папка `players.json` / `orders.json` / `web.json`. Относительный путь считается от текущего каталога. |
| `ALLOWED_ORIGINS` | `*` | CORS: `*` или список origin через запятую. В проде сузить (см. ниже). |
| `HOST` | `0.0.0.0` | Необязательный адрес прослушивания. |
| `PRODAMUS_FORM_URL` | — | Ссылка платёжной страницы Prodamus, например `https://skynew.payform.ru` (хвостовой `/` отбрасывается). Без неё `/pay/link` → 503. |
| `PRODAMUS_SECRET` | — | Секретный ключ страницы. Им подписываются ссылки и проверяются уведомления. Без него `/pay/link` → 503, webhook отклоняется. |
| `PRODAMUS_SYS` | — | Необязательный код интеграции от поддержки Prodamus. Если задан — передаётся в платёжной ссылке. |
| `PRODAMUS_SUBSCRIPTION_ID` | — | ID подписки из кабинета Prodamus. Обязателен для `sku: "sub_sky"` (иначе `/pay/link` → 503). |
| `PRODAMUS_TEST_MODE` | `0` | `1` — принимать демо-подпись `PRODAMUS_SECRET + "demo"` и помечать заказы `test`. Только для тестового стенда. |
| `PVP_TOKEN_SECRET` | — | Секрет шифрования PvP-токенов соперника (AES-256-GCM). Пусто — берётся `VK_APP_SECRET`/`PRODAMUS_SECRET` или случайный секрет процесса. |
| `KILL_VK_PAYMENTS` | `0` | `1` — kill switch новых VK-платежей: `chargeable` отклоняется VK-совместимым `error` (200, `critical:false`), `refunded` и облако продолжают работать. |
| `KILL_WEB_PAYMENTS` | `0` | `1` — kill switch новых Prodamus-платежей: `/pay/link` → `503 {ok:false,error:"payments_disabled"}`; webhook уже созданных платежей/возвратов и `/pay/purchases` работают. |
| `CLANS_DISABLED` | `0` | `1` — аварийно отключить все `/clan/*`: маршруты отвечают `503 {ok:false,error:"clans_disabled"}` (данные в `DATA_DIR/clans` не удаляются). |
| `CLAN_WAR_DISABLED` | `0` | `1` — отключить только войны кланов: `/clan/state` показывает `war.warDisabled:true`, `/clan/war/enter|target|result` → `503 {ok:false,error:"war_disabled"}`; кланы/чат/рейтинг работают. |
| `TELEGRAM_BOT_TOKEN` | — | Токен игрового Telegram-бота из @BotFather для проверки `initData` Mini Apps. Без него `/tg/auth` и `tg:`-авторизация отвечают `503 not_configured`. Только сервер, в клиент не попадает. |
| `TELEGRAM_AUTH_MAX_AGE_SEC` | `86400` | Максимальный возраст `auth_date` в `initData` (секунды) для Telegram Mini Apps. |
| `MIN_FREE_MB` | `64` | Минимальный свободный объём диска для `/health`. Меньше — `503 {ok:false,error:"disk_low",freeMb,minFreeMb}`. |
| `ANALYTICS_DISABLED` | `0` | `1` — не писать серверные события аналитики (`purchase`/`refund`/`charge`/подписки). Платежи работают. |
| `METRICS_TOKEN` | — | Токен для `GET /metrics` (`X-Metrics-Token` или `Authorization: Bearer`). Если задан — обязателен. Без него `/metrics` доступен только напрямую с loopback (без proxy-заголовков); снаружи Caddy отдаёт 404. |
| `BACKUP_DIR` | `/var/backups/skynew-pay` | Каталог бэкапов для показателя свежести в `/metrics` (`backup.lastBackupAt`, `backupAgeSeconds`). Если недоступен — `backup.available:false`. |
| `MAX_BACKUP_AGE_HOURS` | `26` | Для `skynew-healthcheck.sh`: максимальный возраст последнего бэкапа; старее — ошибка/алерт (`0` отключает проверку). |
| `NY_EVENT_DISABLED` | `0` | `1` — kill switch события «Зимний караван / Снежные маяки» (`ny2026`): `/time` отдаёт `event.phase=disabled`, награды `event:ny26:*` отклоняются, клиент прячет эффекты. |
| `NY_EVENT_TEST` / `NY_EVENT_NOW` | — | Только dev/тесты: при `NY_EVENT_TEST=1` и `NODE_ENV!=production` фиксируют серверное время события (ISO/ms). В проде `NY_EVENT_NOW` игнорируется. |

Секреты не хардкодятся, не логируются, полные `sig`/`sign`/`Sign` в логи не
пишутся.

## Эндпоинты

### `POST /vk/payments`

Уведомления VK, тело `application/x-www-form-urlencoded`, UTF-8.
Лимит тела — 256 КБ. Подпись `sig` проверяется у **каждого** уведомления
(так требует документация VK), а не только у `order_status_change`.

| `notification_type` | Поведение |
|---|---|
| `get_item`, `get_item_test` | По `item` вернуть описание товара из каталога. |
| `order_status_change`, `order_status_change_test` | `chargeable` — записать заказ и начислить алмазы; `refunded` — откатить. |
| любой другой | HTTP 400, `error_code: 11`. |

Неверная подпись — HTTP 403, `error_code: 10`. Неизвестный товар — HTTP 200
с объектом `error` (`error_code: 20`), как ждёт VK.

Ответ на `get_item`:

```json
{
  "response": {
    "item_id": "gems_80",
    "title": "80 алмазов",
    "price": 15,
    "photo_url": "https://pay.example.com/static/gem.png",
    "discount": 0,
    "expiration": 3600
  }
}
```

`price` — в голосах, не в рублях. `title` ≤ 48 символов. `expiration` —
кеш на стороне VK, 3600 секунд (допустимо 600…604800).

Ответ на `order_status_change`:

```json
{ "response": { "order_id": 900001, "app_order_id": 1 } }
```

`order_id` — ID заказа VK, `app_order_id` — уникальный целочисленный ID
заказа внутри сервера (по нему VK сможет отменить заказ).

### `GET /vk/auth`

Проверка подписи launch-параметров (правила ВК 1.2.2). Query — все `vk_*`
и `sign`. Успех: `{ "ok": true, "user_id": 42 }`. Ошибки: 403
`invalid_sign` / `bad_app` / `missing_sign`, 503 `not_configured`.
Клиент вызывает при старте; неверная подпись блокирует запуск.

### `GET /vk/purchases`

Заказы пользователя для клиента игры. Query — параметры запуска VK целиком
(`vk_*` + `sign`), проверяется `sign` и `vk_app_id`.

```bash
GET /vk/purchases?vk_app_id=12345678&vk_user_id=42&vk_platform=desktop_web&...&sign=...
```

Успех:

```json
{
  "ok": true,
  "orders": [
    {
      "order_id": 900001,
      "item": "gems_80",
      "gems": 80,
      "status": "chargeable",
      "created_at": "2026-12-10T05:00:00.000Z"
    }
  ],
  "balance": 80
}
```

Ошибки: 403 `{ok:false,error:"invalid_sign"|"invalid_app"}`, 400
`{ok:false,error:"invalid_user"}`, 500 `{ok:false,error:"not_configured"}`.
Отдаются и `refunded`-заказы: клиент берёт только `chargeable`, а сервер
уже откатил баланс.

### `POST /pay/link`

Создаёт ссылку на оплату Prodamus (карты/СБП) для игрока. Тело — JSON:

```json
{ "player": "0123456789abcdef0123456789abcdef", "sku": "gems_80" }
```

`player` — 32 hex-символа (ID игрока в игре), `sku` — только из каталога
(цена и количество из запроса **не принимаются**):

| `sku` | Алмазов | Рублей |
|---|---:|---:|
| `gems_80` | 80 | 99 |
| `gems_240` | 240 | 249 |
| `gems_600` | 600 | 549 |
| `gems_1500` | 1500 | 1199 |
| `sub_sky` | 300 (первое списание), далее 200 | 249 / мес |

Успех: `{"ok":true,"url":"https://..."}` — редирект на эту ссылку.

Сервер сам формирует данные формы (`do=link`, `order_id`, `customer_extra`,
`_param_player`, `products`, `urlReturn`, `urlSuccess`, `urlNotification`,
`currency=rub`; для подписки — `subscription=PRODAMUS_SUBSCRIPTION_ID`),
подписывает их и делает GET на `PRODAMUS_FORM_URL`, возвращая текст ответа.
Pending-заказ сохраняется по `order_id` (`web-<base36 time>-<6 hex>`), чтобы
webhook восстановил `sku`.

Ошибки: 400 `bad_json`/`invalid_player`/`unknown_sku`, 503
`not_configured` (нет `PRODAMUS_FORM_URL` / `PRODAMUS_SECRET` / `PUBLIC_URL`,
а для `sub_sky` — ещё и `PRODAMUS_SUBSCRIPTION_ID`), 502
`prodamus_unavailable`/`bad_response` (форма недоступна или вернула не ссылку).

### `GET /pay/purchases`

```bash
GET /pay/purchases?player=0123456789abcdef0123456789abcdef
```

```json
{
  "ok": true,
  "orders": [
    { "order_id": "web-...", "item": "gems_80", "gems": 80,
      "status": "chargeable", "created_at": "2026-12-12T10:00:00.000Z" }
  ],
  "subscription": { "active": true, "plan": "sub_sky",
                    "next_payment": "2027-01-12", "payment_num": 2 }
}
```

`subscription` — `null`, если подписки нет. Заказы — только этого игрока,
новые сверху, до 500. Неверный `player` → 400 `invalid_player`.

### `POST /pay/prodamus/webhook`

Уведомления Prodamus. Тело — `application/x-www-form-urlencoded` (в том числе
bracket-ключи вида `subscription[payment_num]=1`), подпись — в заголовке
`Sign`. Ответ при успешной проверке подписи — ровно `success` и HTTP 200;
любой не-200 Prodamus повторит.

| `payment_status` | Поведение |
|---|---|
| `success` | Начислить алмазы по каталогу (для подписки 300 при первом списании, 200 при продлении). |
| `order_canceled`, `order_denied` | Подтвердить 200, ничего не начислять. |
| прочее | Подтвердить 200 и записать в лог. |

- Игрок: `_param_player` или `customer_extra`; если пусто — по
  `subscription.id` находится сохранённая привязка.
- `sku`: pending по `order_num`, иначе привязка подписки, иначе `sub_sky`
  при наличии `subscription`. Неизвестный `sku` → 200, лог, без начисления.
- Идемпотентность: ключ `order_id` (+ `:payment_num` у подписки); повтор
  не начисляет второй раз.
- События `deactivation`/`finish` (`subscription.action_code`/`type` или
  `notification_code`) выключают подписку (`active:false`).
- Неверная подпись / битая форма → 400. Без `PRODAMUS_SECRET` → 500.

### `GET /save/get`

Облачный сейв — источник истины. Для сайта авторизация по `player` + `token`,
для ВК — по подписанным `vk_*` + `sign`.

```bash
GET /save/get?player=web%3A0123456789abcdef0123456789abcdef&token=<64hex>
GET /save/get?vk_app_id=...&vk_user_id=...&vk_platform=web&sign=...
```

```json
{ "ok": true, "rev": 12, "updated_at": "2026-12-13T10:00:00.000Z",
  "save": { "v": 1, "buildings": [], "resources": { "gems": 180 } },
  "credited": 80 }
```

Перед выдачей сервер вплавляет оплаченные заказы в сейв (см. ниже),
поэтому `credited` — сколько алмазов добавлено именно сейчас. Нет сейва →
`save: null, rev: 0`.

### `POST /save/put`

```json
{ "player": "web:<32hex>", "token": "<64hex>", "rev": 12, "save": { ... } }
```

Для ВК вместо `player/token` передаются `vk_*` + `sign`. Ответ:
`{ "ok": true, "rev": 13, "credited": 0, "orders": [] }`.
Если `rev` не совпадает с сервером → `409 {ok:false,error:"conflict",rev}`;
клиент обязан перечитать `/save/get`. Лимит — `CLOUD_MAX_BYTES` (512 КиБ).

### `POST /save/register`

Только сайт: `{ "player": "web:<32hex>", "token": "<64hex>" }`. Создаёт
идентичность; повтор с тем же токеном идемпотентен, другой токен → 403.

**Покупки в облачном сейве.** Заказы VK и Prodamus перед выдачей сейва
добавляются в `resources.gems`, их ID пишутся в `gemOrders` и в серверный
журнал `delivered`. Повторная выдача невозможна, даже если клиент пришлёт
старый сейв без `gemOrders`. Поэтому после включения облака клиентский
`applyGemOrders` — только страховка, истина на сервере.

### `POST /save/delete`

Удаление данных игрока по требованию (правила ВК 1.1.10). Авторизация как у
`/save/put`. Удаляет сейв и токен сайта, обезличивает покупки
(`player/user_id = null`), сохраняя записи для бухгалтерии. Ответ
`{ "ok": true }`.

**Лимиты.** `/vk/auth`, `/vk/purchases` — 60/мин, `/pay/link` — 15/мин,
`/save/*` — 300/мин, `/save/delete` — 10/мин на IP (правила ВК 1.2.6).
Превышение → `429 {ok:false,error:"rate_limited"}`.

### `GET /health`

```json
{ "ok": true }
```

Проверяет, что `DATA_DIR` реально доступен на запись (создаёт/удаляет
временный файл) и что свободного места не меньше `MIN_FREE_MB` (64 МБ по
умолчанию, через `fs.statfsSync`). Результат кэшируется ~5 секунд, чтобы
Caddy/мониторинг не дёргали диск на каждый запрос; ошибки пишутся в лог
только при смене состояния. Успех — ровно `200 {"ok":true}`. Ошибки:

- `503 {"ok":false,"error":"data_dir_unwritable"}` — каталог данных не пишется;
- `503 {"ok":false,"error":"disk_low","freeMb":N,"minFreeMb":M}` — мало места.

### `GET /time`

Публичный (лимит 120/мин на IP, `Cache-Control: no-store`):

```json
{ "ok": true, "now": 1765900000000, "dayKey": "2026-12-17", "weekKey": "2026-W51" }
```

`dayKey` — `YYYY-MM-DD` по Москве (UTC+3, без DST); `weekKey` — ISO-неделя
`YYYY-Www` по понедельникам/четвергу.

### `GET /leaderboard`

Публичный (лимит 60/мин на IP, `no-store`): топ-50 из облачных сейвов,
только публичные поля `{rank,name,th,trophies,xp,league}` (имя обрезано до
32 символов, без player-ключей/токенов/ресурсов). Ответ:
`{ok:true, updatedAt, players:[...]}`.

### `GET /payments/status`

`{ "ok": true, "vk": true, "web": true }` — `true` означает, что приём
новых платежей канала включён (`KILL_*` не выставлены). `no-store`, лимит
60/мин на IP.

### `/economy/*`

Маршрут монтируется в `server/payments.js` до `/save/*` (лимит 120/мин на
IP) и лениво подключает `server/economy.js`: если модуля/обработчика нет —
`503 {"ok":false,"error":"not_available"}`; если
`handleEconomyRequest(req, res, url, config, cloud, store, cors)` вернул
`true` — ответ уже отправлен, иначе `404 not_found`.

### Кланы и войны кланов (`/clan/*`)

Обработчик — `server/clans.js` (монтируется в `payments.js`, лимит
120/мин на IP). Авторизация — как у `/save/*` и `/pvp/*`: web
(`player`+`token`), VK (`vk_*`+`sign`) или Telegram (`tg.initData`);
player-ключи и токены наружу не отдаются. Публичные `GET /clan/list`,
`GET /clan/rating`, `GET /clan/season`; остальные маршруты — `POST` JSON:
`/clan/state|create|apply|accept|reject|invite|invite-accept|invite-decline|leave|kick|role|transfer|disband|settings|chat|war/enter|war/cancel|war/target|war/result`.

Хранение — `DATA_DIR/clans`: `clans/<clanId>.json` (состав, роли, заявки,
приглашения, чат, история), `seasons/<seasonId>.json` (пары, зеркала,
очки, награды, билеты) и `meta.json` (кулдауны входа/выхода).

Ограничения: до 100 участников и 12 офицеров в клане; название от 3 до 24
символов и тег 2–5; создание — Цитадель 4 и 50 алмазов. Заявок — до 50 на
клан и 3 активных на игрока; чат — сообщения до 200 символов, не чаще
одного в 1.5с, история 50 последних, ссылки/контакты/`<>`/мат запрещены
(включая разделители внутри ссылок). Выход/исключение — кулдаун 24ч
(проверяется и при `apply`, `accept`, `invite-accept`). Название и тег
меняются раз в 7 дней и только при реальной смене; описание — отдельно и
атомарно. Во время активной войны запрещены leave/kick/disband, а
удаление клана помечает матч `voided` без начисления поражения сопернику.
Война длится 10 дней: до 20 участников ростера, 5 атак в день на игрока,
1 атака на зеркало в день на игрока и 10 атак на зеркало в день суммарно.
`/clan/war/target` выдаёт одноразовый билет `ticketId` (`t_...`, TTL 2ч),
`/clan/war/result` требует его и идемпотентен по `attackId`; ошибки
`bad_ticket`/`ticket_expired`/`not_in_war`/`not_in_roster`/`pair_limit`/
`attack_limit`/`mirror_limit`/`bad_stars`. Победа: +25 алмазов и склады на
100% ёмкости участникам ростера, поражение: склады дозаполняются до 25%
ёмкости (`max(текущий, floor(cap*0.25))`), рейтинг клана ±50/30, ничья
рейтинг не меняет; аккаунты с `trust.suspicious` в ростер и награды не
попадают. `/save/delete` полностью вычищает игрока из кланов, заявок,
приглашений, чата, сезонов и наград (с передачей лидерства).

### Серверные события аналитики

### Серверные события аналитики

`server/analytics.js → appendServerEvent(config, name, props)` пишет
событие в тот же дневной `analytics/YYYY-MM-DD.jsonl` с `cid:"server"`,
`sid:"server"` и обычной очисткой props. `payments.js` вызывает его при
VK `chargeable`/`refunded` (`purchase`/`refund`), Prodamus
`webCharge`/`webRefund` (`charge`/`refund`) и активации/отмене подписки
(`subscription_activate`/`subscription_cancel`). Недоступный каталог или
`ANALYTICS_DISABLED=1` не ломают платёж — только warning в лог.

### `GET /metrics`

Защищённый JSON без PII/секретов/query-параметров. Доступ: при заданном
`METRICS_TOKEN` — только с заголовком `X-Metrics-Token: <token>` или
`Authorization: Bearer <token>`; без токена — только прямой loopback-запрос
(запросы с `X-Forwarded-For`/`X-Real-IP`/`Forwarded` считаются внешними).
Снаружи Caddy отвечает на `/metrics` 404. Содержит: счётчики запросов по
статусам и нормализованным эндпоинтам (`requests.byStatus`, `byEndpoint`,
включая `/clan/*`, `errors5xx`, `conflict409`, `rateLimited429`), гистограмму/перцентили
задержек (`latencyMs`), `eventLoopLagMs`, `memory`, `uptimeSeconds`,
`cloud`/`analytics`/`data` (число и размеры сейвов/данных) и
`backup.lastBackupAt`/`backupAgeSeconds` (если каталог бэкапов доступен).

### `GET /static/gem.png`

Встроенная PNG 75×75 для `photo_url`. Можно отдавать картинку и с другого
хостинга, тогда `PUBLIC_URL` должен указывать на него.

### CORS

`OPTIONS` отвечает 204 с `Access-Control-Allow-Methods: GET, POST, OPTIONS`
и `Access-Control-Allow-Headers: Content-Type, Accept`. При `ALLOWED_ORIGINS=*`
заголовок `Access-Control-Allow-Origin: *`; при списке — только для
совпавшего origin (плюс `Vary: Origin`), иначе CORS-заголовков нет, а
`OPTIONS` получает 403.

## Точные поля VK

Проверено по официальной документации (декабрь 2026):

- <https://dev.vk.com/ru/api/payments/overview>
- <https://dev.vk.com/ru/api/payments/virtual-goods/vk>
- <https://dev.vk.com/ru/api/payments/notifications/vk>
- <https://dev.vk.com/ru/api/payments/notifications/get-item>
- <https://dev.vk.com/ru/api/payments/notifications/order-status-change>
- <https://dev.vk.com/ru/bridge/VKWebAppShowOrderBox>

### `get_item` — запрос

`app_id`, `item`, `lang`, `notification_type`, `order_id`, `receiver_id`,
`user_id`, `version`, `site` (`VK` для ВКонтакте), `sig`. Обязательные для
нас — `item`, `notification_type`, `sig`, `app_id`, `user_id`.

### `order_status_change` — запрос

`app_id`, `date` (unix-секунды), `item`, `item_discount`, `item_id`
(внутренний ID товара у VK), `item_photo_url`, `item_price`, `item_title`,
`notification_type`, `order_id`, `receiver_id`, `status`, `user_id`,
`version`, `sig`.

Статусы: `chargeable` (пользователь подтвердил оплату; после успешного
ответа VK переводит голоса на счёт приложения) и `refunded` (возврат;
VK переводит голоса обратно пользователю). `refunded` доступен с версии
API `5.132`.

**Цена и количество алмазов берутся только из каталога сервера** по `item`.
`item_price`, `item_title` и `item_discount` из уведомления — справочные,
им нельзя доверять при выдаче.

### Каталог

| `item` | Алмазов | Голосов |
|---|---:|---:|
| `gems_80` | 80 | 15 |
| `gems_240` | 240 | 39 |
| `gems_600` | 600 | 89 |
| `gems_1500` | 1500 | 199 |

## Подписи: три разных алгоритма

### `sig` платёжных уведомлений — MD5

1. URL-декодировать значения (формат PHP: `+` → пробел, `%XX` → байт).
2. Отсортировать все параметры, кроме `sig`, по имени.
3. Склеить `k=v` **без разделителей**.
4. Дописать защищённый ключ.
5. `MD5`, сравнить с `sig` (hex, регистр не важен).

Реализация: `notificationSignature()` в `server/payments.js`.
Официальный пример: <https://dev.vk.com/ru/api/payments/notifications/vk#Подпись параметров>.

### `sign` параметров запуска — HMAC-SHA256

1. Взять только параметры с префиксом `vk_`.
2. Отсортировать по имени ключа.
3. Собрать `k=encodeURIComponent(v)` через `&` (пробел → `%20`, запятая → `%2C`).
4. `HMAC-SHA256` с защищённым ключом.
5. `base64url` без `=` (`+`→`-`, `/`→`_`, убрать хвостовые `=`).
6. Сравнить с `sign`.

Реализация: `launchSignature()`.
Официальный пример: <https://dev.vk.com/ru/development/launch/launch-params-sign>.
Алгоритм проверен на эталонном URL из документации: результат совпадает с
`sign=htQFduJpLxz7ribXRZpDFUH-XEUhC9rBPTJkjUFEkRA` (см. также пункт 4
в разделе о расхождениях).

Это **не** `sig` уведомлений: там MD5 и другой порядок склейки. Не перепутайте.

### Подпись Prodamus — HMAC-SHA256 от JSON

1. Все значения привести к строкам.
2. Рекурсивно отсортировать ключи объектов по алфавиту (массивы сохраняют
   порядок).
3. `JSON.stringify`.
4. Экранировать все `/` как `\/`.
5. `HMAC-SHA256` с секретом страницы → hex.

Реализация: `prodamusSignature()`. Проверка webhook — `prodamusVerify()`:
подпись из заголовка `Sign` сравнивается через `timingSafeEqual`. При
`PRODAMUS_TEST_MODE=1` дополнительно принимается подпись ключом
`PRODAMUS_SECRET + "demo"` (такой заказ помечается `test: true`).

Форма уведомления разбирается `parseBracketForm()` в nested-объект, а ссылка
собирается `flattenForm()`; обе функции экспортируются для тестов.

## Хранение и идемпотентность

`orders.json` — источник истины:

```json
{
  "version": 1,
  "seq": 1,
  "orders": {
    "900001": {
      "order_id": 900001,
      "app_order_id": 1,
      "user_id": 42,
      "item": "gems_80",
      "gems": 80,
      "price": 15,
      "status": "chargeable",
      "test": false,
      "site": "VK",
      "receiver_id": 42,
      "vk_item_id": "...",
      "created_at": "2026-12-10T05:00:00.000Z",
      "updated_at": "2026-12-10T05:00:00.000Z"
    }
  }
}
```

`players.json` — кеш баланса:

```json
{ "version": 1, "players": { "42": { "vk_user_id": 42, "balance": 80, "created_at": "...", "updated_at": "..." } } }
```

`web.json` — отдельный журнал Prodamus (с VK-файлами не пересекается):

```json
{
  "version": 1,
  "orders": {
    "web-abc-1f2e3d": {
      "order_id": "web-abc-1f2e3d",
      "player": "0123456789abcdef0123456789abcdef",
      "item": "gems_80",
      "gems": 80,
      "status": "chargeable",
      "kind": "gems",
      "test": false,
      "subscription_id": null,
      "payment_num": null,
      "created_at": "...",
      "updated_at": "..."
    }
  },
  "pending": {
    "web-abc-1f2e3d": { "player": "...", "sku": "gems_80", "kind": "gems", "created_at": "..." }
  },
  "subscriptions": {
    "0123456789abcdef0123456789abcdef": {
      "active": true, "plan": "sub_sky", "subscription_id": "...",
      "next_payment": "2027-01-12", "payment_num": 2,
      "created_at": "...", "updated_at": "..."
    }
  }
}
```

- `orders` — ключ идемпотентности: `order_id` (+ `:payment_num` у подписки);
  повторный webhook возвращает существующий заказ без второго начисления.
- `pending` — заказы, ожидающие webhook; старше 30 дней вычищаются.
- `subscriptions` — привязка игрока к подписке Prodamus (по ней webhook
  находит игрока и `sku`, если Prodamus не вернул `_param_player`).
- Запись `web.json` атомарная, тем же способом, что и `orders.json`:
  `*.tmp-<pid>-<random>` → `fsync` → `rename`. VK-балансы (`players.json`)
  Prodamus не меняет — это разные контуры.
- При старте балансы пересчитываются из заказов (`chargeable` +gems,
  `refunded` −gems с зажимом на нуле). Поэтому сбой между записями двух
  файлов не приводит к расхождению.
- `chargeable` по уже известному `order_id` — успешный ответ без повторного
  начисления (даже если заказ уже `refunded`).
- `refunded` по уже возвращённому заказу — успех без повторного списания;
  баланс не уходит в минус (`max(0, balance - gems)`).
- `refunded` по неизвестному заказу — успех и предупреждение в лог:
  списывать нечего, но пользователю нельзя блокировать возврат.
- Сервер рассчитан на **один процесс**. Для нескольких инстансов нужна
  общая БД (JSON-файлы не дают межпроцессной блокировки).
- Возврат откатывает **серверный** баланс. Клиент сейчас применяет только
  `chargeable` (`js/core/state.js`, `applyGemOrders`) и не удаляет алмазы
  из локального сейва при `refunded` — это ограничение клиента, серверная
  часть возврата реализована и не уходит в минус.

## Проверка через curl

Ниже — bash (Git Bash/WSL тоже подойдут). `VK_APP_SECRET` и `URL` задайте
в окружении.

### `get_item`

```bash
URL=http://localhost:8787
export VK_APP_SECRET='...'

BODY='app_id=12345678&item=gems_80&lang=ru_RU&notification_type=get_item&order_id=1&receiver_id=42&user_id=42&version=5.132&site=VK'
SIG=$(node -e '
const c = require("crypto");
const p = Object.fromEntries(new URLSearchParams(process.argv[1]));
const s = Object.keys(p).sort().map(k => k + "=" + p[k]).join("") + process.argv[2];
console.log(c.createHash("md5").update(s).digest("hex"));
' "$BODY" "$VK_APP_SECRET")

curl -sS -X POST "$URL/vk/payments" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data "$BODY&sig=$SIG"
```

Ожидаемый ответ — `{"response":{"item_id":"gems_80","title":"80 алмазов","price":15,...}}`.

### `order_status_change` → `chargeable`

```bash
BODY='app_id=12345678&date=1765000000&item=gems_80&item_price=15&notification_type=order_status_change&order_id=900001&receiver_id=42&status=chargeable&user_id=42&version=5.132&site=VK'
SIG=$(node -e '
const c = require("crypto");
const p = Object.fromEntries(new URLSearchParams(process.argv[1]));
const s = Object.keys(p).sort().map(k => k + "=" + p[k]).join("") + process.argv[2];
console.log(c.createHash("md5").update(s).digest("hex"));
' "$BODY" "$VK_APP_SECRET")

curl -sS -X POST "$URL/vk/payments" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data "$BODY&sig=$SIG"
# {"response":{"order_id":900001,"app_order_id":1}}
```

Повторите запрос — ответ будет тем же, баланс не изменится. Замените
`status=chargeable` на `status=refunded` (и пересчитайте `sig`) — баланс
вернётся к нулю.

### `/vk/purchases`

```bash
QUERY=$(VK_APP_ID=12345678 VK_APP_SECRET="$VK_APP_SECRET" node -e '
const c = require("crypto");
const p = {
  vk_access_token_settings: "",
  vk_app_id: process.env.VK_APP_ID,
  vk_are_notifications_enabled: "1",
  vk_is_app_user: "1",
  vk_language: "ru",
  vk_platform: "desktop_web",
  vk_user_id: "42"
};
const base = Object.keys(p).sort().map(k => k + "=" + encodeURIComponent(p[k])).join("&");
const sign = c.createHmac("sha256", process.env.VK_APP_SECRET)
  .update(base).digest("base64")
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
console.log(base + "&sign=" + sign);
')

curl -sS "$URL/vk/purchases?$QUERY"
# {"ok":true,"orders":[...],"balance":80}
```

Для ручной проверки подписи достаточно того набора `vk_*`, который вы сами
отправили: сервер подписывает ровно присланные `vk_*`. В реальном клиенте
приходят все параметры запуска — клиент отправляет их целиком.

## Тесты

```bash
node tools/test_payments.js   # VK: get_item, подписи, chargeable/refunded, /health
node tools/test_prodamus.js   # Prodamus: ссылки, webhook, подписка
node tools/test_pvp.js        # PvP: GCM-токены, record.pvp, лимиты, кубки, outbox
node tools/test_server_ops.js # /health /time /leaderboard kill switch аналитика metrics deploy
node tools/test_analytics.js  # аналитика
node tools/test_cloud_saves.js # облачные сейвы
node tools/test_retention.js   # удержание/возврат/onboard и returnMeta
node tools/test_events.js      # событие ny2026: окно, baseline, награды, античит
node tools/test_anticheat_saves.js # правдоподобность/trust.suspicious
node tools/run_all_tests.js --validate # все тесты + validate_data
node tools/metrics.js         # CLI-сводка: node tools/metrics.js [--dir server/data] [--json]
```

Перед деплоем: `node tools/run_all_tests.js --validate` (включая
`test_events`/`test_retention`/`test_anticheat_saves`/`test_pvp`), затем
`node tools/build_release.js --out dist --allow-large`. `NY_EVENT_TEST` /
`NY_EVENT_NOW` — только для dev/тестов (при `NODE_ENV=production` игнорируются);
в проде для аварийного отключения события используйте `NY_EVENT_DISABLED=1`.

`tools/metrics.js` читает `analytics/*.jsonl`, `orders.json`, `web.json` и
`cloud/*.json` (по умолчанию `server/data` или ENV `DATA_DIR`) и печатает
сводку по событиям, покупкам/возвратам VK (голоса) и Prodamus (рубли),
подпискам и сохранениям; `--json` — машинный вывод. Битые строки/файлы не
роняют CLI, а попадают в счётчики/`errors`.

`test_payments.js` поднимает сервер на свободном порту (`listen(0)`) с временным
`DATA_DIR`, прогоняет 22 проверки и удаляет данные:

- `createPaymentsServer` принимает уже нормализованный конфиг и не теряет
  `appSecret`/`appId` (регрессия на двойную нормализацию);
- `sign` параметров запуска сверяется с эталоном из доков VK, `sig`
  уведомления — с эталонным MD5 (без разделителей);
- `get_item` для всех четырёх наборов (цены 15/39/89/199, `title` ≤ 48),
  `get_item_test`, неизвестный товар → `error_code 20`;
- декодирование PHP-строк в подписи (пробел и `+`);
- неверный `sig` → 403 / `error_code 10`, неизвестный тип → 400;
- `chargeable` начисляет 80 алмазов, повторный `chargeable` идемпотентен;
- `refunded` откатывает баланс, повторный возврат не уводит в минус;
- неизвестный `refunded` — успех без изменения баланса;
- `chargeable` с неизвестным `item` не начисляет ничего;
- `/vk/purchases` с верным `sign`, с битым `sign`, с чужим `vk_app_id`,
  с подменённым `vk_user_id`;
- изоляция балансов, `/health`, CORS, PNG, перезапуск сервера с тем же
  `DATA_DIR`.

`test_prodamus.js` поднимает сервер и фейковую Prodamus-форму, которая
запоминает query и возвращает ссылку:

- подпись детерминирована, совпадает с независимой реализацией, корректно
  экранирует `/` и не зависит от порядка ключей;
- `parseBracketForm`/`flattenForm` сохраняют вложенность и массивы;
- `/pay/link` для набора: url, `signature`, `order_id`, `_param_player`,
  `products[0][sku]`, `products[0][price]=99`, повтор даёт новый `order_id`;
- подписка передаёт `subscription`, а не `products`;
- webhook с верным `Sign` начисляет 80, повтор идемпотентен, неверный
  `Sign` → 400, `order_canceled` → 200 без начисления;
- `/pay/purchases` отдаёт `chargeable`-заказ и `subscription: null`;
- подписка: первое списание 300, продление 200, деактивация → `active:false`;
- `PRODAMUS_TEST_MODE=1`: демо-подпись принимается, заказ `test`;
- без `PRODAMUS_SECRET` `/pay/link` → 503; неверные `player`/`sku` → 400.

## Деплой HTTPS

VK требует публичный HTTPS с валидным сертификатом: callback URL должен
открываться снаружи, self-signed не подойдёт. Сервер слушает HTTP на
`127.0.0.1:8787`, снаружи — reverse proxy.

Готовые файлы и пошаговая инструкция для Ubuntu 24.04 — в
[`server/deploy/README.md`](deploy/README.md). Ниже — ручной вариант, если
деплой делается не через `install.sh`.

### Caddy (проще всего, сертификат сам)

`/etc/caddy/Caddyfile`:

```
pay.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:8787
}
```

```bash
sudo systemctl reload caddy
```

### nginx

```nginx
server {
    listen 80;
    server_name pay.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name pay.example.com;

    ssl_certificate     /etc/letsencrypt/live/pay.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/pay.example.com/privkey.pem;

    client_max_body_size 1m;

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 30s;
    }
}
```

### systemd

```ini
[Unit]
Description=SkyNew payments (VK + Prodamus)
After=network.target

[Service]
WorkingDirectory=/srv/skyname
EnvironmentFile=/srv/skyname/server/.env
ExecStart=/usr/bin/node server/payments.js
Restart=always
User=skyname

[Install]
WantedBy=multi-user.target
```

Проверка после деплоя:

```bash
curl -sS https://pay.example.com/health
```

Данные (`server/data/`) — на постоянном диске, с бэкапом. При обновлении
кода папку не удалять.

## Настройка в кабинете ВК

1. <https://dev.vk.com/ru/admin/apps-list> → ваше приложение/игра → **Настройки**.
2. Раздел **Платежи** (для игр: <https://dev.vk.com/ru/games/settings/payments/setting-up>,
   для мини-приложений: <https://dev.vk.com/ru/mini-apps/settings/payments/setting-up>).
3. **URL для платёжных уведомлений ВКонтакте**:
   `https://pay.example.com/vk/payments`.
4. **Версия API**: `5.132` или новее — иначе не придут уведомления о
   возвратах (`refunded`).
5. **Тестировщики платежей**: добавить администраторов приложения, у каждого
   должен быть минимум 1 голос на счету. Без явного добавления в этот список
   тестирование недоступно даже полным администраторам.
6. В настройках приложения указать публичный URL игры — с этого домена
   клиент делает запросы к `/vk/purchases` (см. CORS).
7. Для вывода денег — регистрация в <https://cashout.vk.com/> и модерация
   (<https://dev.vk.com/ru/games/monetization/withdrawal/overview>).

## Тестовые платежи

- Пока игра/мини-приложение не прошли модерацию и не попали в каталог,
  все платежи идут в тестовом режиме автоматически.
- VK присылает `get_item_test` и `order_status_change_test` — сервер
  обрабатывает их теми же обработчиками (флаг `test: true` в заказе).
- Тестовые голоса не списываются, но у тестировщика должен быть хотя бы
  один голос.
- Проверка: откройте игру от имени тестировщика, купите набор, затем
  `GET /vk/purchases` должен показать заказ, а в логе сервера — строку
  `chargeable ... test=1`.
- Реальные платежи включаются после модерации и попадания в каталог.

## Правила VK (кратко)

Источник: <https://dev.vk.com/ru/games/monetization/digital-goods>,
<https://dev.vk.com/ru/api/payments/virtual-goods/vk>.

- Только голоса ВКонтакте (в Одноклассниках — ОКи). Принимать деньги
  картой/на стороннем сайте нельзя.
- Не более **3 000 голосов в день** на пользователя в одном приложении;
  лимит можно попросить увеличить через поддержку.
- Ориентир партнёрской ставки — **1 голос ≈ 3 ₽**; актуальный курс и
  условия выплат смотрите в кабинете выплат, он меняется.
- Товар выдаёт **сервер** и только после `chargeable`. VK переводит голоса
  на счёт приложения лишь после успешного ответа сервера.
- На кнопке покупки должно быть указано количество голосов.
- Возвраты инициирует только поддержка VK; сервер обязан откатить товар
  по `refunded`.
- Виртуальные ценности нельзя переносить между играми.

## Безопасность и ограничения

- `VK_APP_SECRET` — только в env/секрет-хранилище, не в коде и не в git.
- В логи попадают тип уведомления, `order_id`, `user_id`, товар, статус;
  секрет и полные подписи не логируются.
- CORS в проде сузить: `ALLOWED_ORIGINS=https://game.example.com`.
  Origin — домен, с которого реально открывается игра (ваш URL из настроек
  приложения), а не `vk.com`; точное значение видно в DevTools → Network →
  Request Headers.
- Сервер не проверяет `item_price`/`item_title` из уведомления — только
  каталог. Это защита от подмены цены.
- Нет rate limiting: при публичном доступе поставьте лимиты на reverse
  proxy (например, `limit_req` в nginx) или в фаерволе.
- Один процесс на `DATA_DIR`. Для горизонтального масштабирования нужна
  БД и распределённая идемпотентность.

## Расхождения и странности в документации VK

Зафиксировано, чтобы не переизобретать поведение:

1. **`sig` ≠ `sign`.** Уведомления подписываются MD5, параметры запуска —
   HMAC-SHA256 + base64url. В тексте документации это разнесено по разным
   страницам, легко перепутать.
2. **`orders_status_change` vs `order_status_change`.** В обзорной статье
   проскакивает `orders_status_change`, но реальный `notification_type` и
   примеры — `order_status_change` (единственное число). Реализовано
   единственное число.
3. **`refund` vs `refunded`.** В примере кода на JS стоит `case 'refund'`,
   а в таблице параметров — `refunded`. Сервер принимает оба значения,
   но хранит и отдаёт `refunded`; это безопасно, потому что оба означают
   возврат.
4. **Пример подписи запуска на PHP в документации неверен.** Для одного и
   того же URL PHP-пример ожидает `exTIBPYTrAKDTHLLm2AwJkmcVcvFCzQUNyoa6wAjvW6k`,
   а JS-пример — `htQFduJpLxz7ribXRZpDFUH-XEUhC9rBPTJkjUFEkRA`. Проверка
   HMAC по тексту документации (пробел `%20`, запятая `%2C`,
   `encodeURIComponent`) даёт второе значение. Реализовано по тексту и
   JS-референсу VK; PHP-пример устарел.
5. **`VKWebAppShowOrderBox`.** В таблице результата написано «`order_id`
   возвращается, если `status = true`», хотя поля `status` нет — есть
   `success`. Клиент проверяет `success`, сервер на это не влияет.
6. **`get_item.discount`.** В примере стоит `discount: 3`, в описании —
   скидка в голосах (1…1000 и меньше `price`). Мы всегда отдаём `0`.
7. **`receiver_id` vs `user_id`.** Документация предупреждает, что они
   могут разойтись в будущем; по текущей постановке алмазы начисляются
   `user_id`, `receiver_id` сохраняется в заказе для аудита.

## Что осталось сделать в кабинете ВК и на хостинге

- [ ] Выделить домен/поддомен под платежи, выпустить TLS-сертификат.
- [ ] Задеплоить `server/payments.js` (systemd/Docker), задать env из
      `.env.example`, проверить `https://.../health`.
- [ ] Прописать `https://.../vk/payments` в **Платежи → URL для платёжных
      уведомлений**, версию API `5.132`.
- [ ] Добавить тестировщиков платежей (админы с ≥1 голосом).
- [ ] Прогнать тестовую покупку, проверить `get_item_test`,
      `order_status_change_test`, `/vk/purchases`.
- [ ] Сузить `ALLOWED_ORIGINS` до домена игры.
- [ ] Включить бэкап `server/data/` и мониторинг логов/`/health`.
- [ ] Пройти модерацию, зарегистрироваться в кабинете выплат
      (<https://cashout.vk.com/>), после модерации включить реальные платежи.
- [ ] В клиенте (`js/config.js`) задать `PAYMENTS.url` и `PAYMENTS.enabled:
      true` — это единственная правка игры, которую делает владелец игры,
      а не этот сервер.

## Что осталось сделать в кабинете Prodamus

- [ ] Создать платёжную страницу (например, `skynew.payform.ru`) и записать
      её адрес в `PRODAMUS_FORM_URL` (без хвостового `/`).
- [ ] Взять секретный ключ страницы → `PRODAMUS_SECRET`. Это же значение
      проверяет подпись уведомлений, поэтому ключ не менять без перезапуска.
- [ ] Запросить в поддержке код интеграции → `PRODAMUS_SYS` (необязательно).
- [ ] Создать подписку на 249 ₽/мес и записать её ID в
      `PRODAMUS_SUBSCRIPTION_ID`.
- [ ] Включить уведомления и указать URL
      `https://<домен>/pay/prodamus/webhook`; подпись должна приходить в
      заголовке `Sign`.
- [ ] В Caddy уже проксируется `/pay/*`; проверить, что webhook открывается
      снаружи по HTTPS и отвечает `success`.
- [ ] Прогнать тестовую оплату картой и СБП. На стенде можно включить
      `PRODAMUS_TEST_MODE=1`, чтобы принимать демо-подпись; в проде — `0`.
- [ ] После оплаты проверить `GET /pay/purchases?player=...`: заказ
      `chargeable`, у подписки — `active`, `next_payment`, `payment_num`.
- [ ] Проверить продление и деактивацию подписки (событие `deactivation` →
      `active:false`) на тестовом платеже.
