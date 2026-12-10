# Сервер платежей ВКонтакте (магазин алмазов SkyNew)

Минимальный сервер на Node.js 18+ без единой внешней зависимости: только
встроенные модули `http`, `crypto`, `fs`, `path`, `querystring`, `url`.
Продаёт четыре набора алмазов за голоса ВКонтакте и выдаёт их на сервере,
а не в браузере.

Сервер не трогает игру: клиентская часть (`js/`, `index.html`, `assets/`)
уже умеет вызывать `VKWebAppShowOrderBox` и забирать заказы из
`GET /vk/purchases`; здесь только серверная половина.

## Структура

```
server/
  payments.js      # HTTP-сервер, хранилище, подписи (запускается напрямую)
  .env.example     # переменные без секретов
  README.md        # этот файл
  deploy/          # готовый деплой на Ubuntu 24.04 (см. deploy/README.md)
    install.sh     # идемпотентная установка на VPS
    Caddyfile      # reverse proxy + автоматический HTTPS
    skynew-pay.service
    README.md      # пошагово под reg.ru
  data/            # создаётся автоматически, в .gitignore
    players.json   # балансы (кеш, пересчитывается из заказов)
    orders.json    # журнал заказов (источник истины)
tools/
  test_payments.js # тесты: node tools/test_payments.js
```

## Быстрый старт

```bash
# Node 18+; внешние пакеты не нужны
export VK_APP_ID=12345678
export VK_APP_SECRET='защищённый ключ из настроек VK'
export PUBLIC_URL='http://localhost:8787'
export ALLOWED_ORIGINS='*'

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
игры из `/var/www/skynew`, а `/vk/*`, `/health`, `/static/*` проксирует на
`127.0.0.1:8787`. Полная инструкция —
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
nano /etc/skynew-pay.env      # VK_APP_ID, VK_APP_SECRET, ALLOWED_ORIGINS
systemctl restart skynew-pay
curl -fsS https://game.example.com/health
```

`install.sh` создаёт `/etc/skynew-pay.env` из `.env.example` (600),
`/opt/skynew-pay/payments.js`, `/var/lib/skynew-pay` (владелец `skynew`),
распаковывает игру в `/var/www/skynew` (`caddy:caddy`, `a+rX`), ставит unit,
подставляет домен и корень статики в `/etc/caddy/Caddyfile` (с бэкапом),
включает ufw (22/80/443) и проверяет `/health`. Env, данные и уже
установленная статика при повторном запуске не перезаписываются.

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
| `DATA_DIR` | `server/data` | Папка `players.json` / `orders.json`. Относительный путь считается от текущего каталога. |
| `ALLOWED_ORIGINS` | `*` | CORS: `*` или список origin через запятую. В проде сузить (см. ниже). |
| `HOST` | `0.0.0.0` | Необязательный адрес прослушивания. |

Секреты не хардкодятся, не логируются, полные `sig`/`sign` в логи не пишутся.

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

### `GET /health`

```json
{ "ok": true }
```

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

## Подписи: два разных алгоритма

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

- Запись атомарная: `*.tmp-<pid>-<random>` → `fsync` → `rename`.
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
node tools/test_payments.js
```

Скрипт поднимает сервер на свободном порту (`listen(0)`) с временным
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
Description=SkyNew VK payments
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
