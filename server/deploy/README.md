# Хостинг SkyNew на VPS reg.ru: игра и платежи на одном домене

Пошаговая инструкция: от пустого VPS до `https://game.example.com/`, где
открывается сама игра, а `https://game.example.com/vk/payments` принимает
уведомления ВКонтакте. GitHub Pages при этом можно оставить запасным каналом.

```
Интернет ──443──> Caddy (Let's Encrypt)
                    ├── /, /js/*, /assets3d/* ──> /var/www/skynew (статика игры)
                    ├── /vk/*, /pay/*, /clan/*, /health, /static/* ──> 127.0.0.1:8787
                    │                                 payments.js + clans.js (systemd, user skynew)
                    │                                 /var/lib/skynew-pay/*.json и clans/
                    └── /var/log/caddy/skynew.log
```

Caddy слушает только 80/443. Node.js слушает только loopback и из интернета
не виден. На одном домене живут и игра, и API — ВК открывает игру в iframe,
поэтому `X-Frame-Options` в шаблоне сознательно не выставляется.

Файлы в этой папке:

| Файл | Куда попадает |
|---|---|
| `install.sh` | запускается на VPS (и при обновлениях) |
| `Caddyfile` | `/etc/caddy/Caddyfile`, шаблон с `__DOMAIN__`, `__GAME_ROOT__`, `__EMAIL__` |
| `skynew-pay.service` | `/etc/systemd/system/skynew-pay.service` |
| `backup.sh` | `/usr/local/sbin/skynew-backup.sh` (`skynew-backup.timer`, 04:30) |
| `restore_check.sh` | `/usr/local/sbin/skynew-restore-check.sh` |
| `healthcheck.sh` | `/usr/local/sbin/skynew-healthcheck.sh` (`skynew-healthcheck.timer`, каждые 5 мин; `/health` + свежесть бэкапа ≤26 ч) |
| `alert.sh` | `/usr/local/sbin/skynew-alert.sh` (webhook для `OnFailure=`) |
| `skynew-backup.service`, `skynew-backup.timer` | `/etc/systemd/system/` (`OnFailure=skynew-alert@...`) |
| `skynew-healthcheck.service`, `skynew-healthcheck.timer` | `/etc/systemd/system/` |
| `skynew-alert@.service` | `/etc/systemd/system/` (шаблон алерта при падении unit) |

Что создаётся на сервере:

```
/var/www/skynew/                      статика игры, caddy:caddy, a+rX
/opt/skynew-pay/*.js                   ВСЕ server/*.js, root:root 0644 (бэкап .bak-<ts>)
/var/lib/skynew-pay/                  skynew:skynew 0750  (orders.json, players.json, web.json, cloud/, clans/)
/var/backups/skynew-pay/              архивы skynew-pay-*.tar.gz (600) + .sha256
/etc/skynew-pay.env                   root:root 0600
/etc/caddy/Caddyfile                  root:root 0644 (+ бэкап .bak-<дата>)
/etc/systemd/system/skynew-*.service|timer
/usr/local/sbin/skynew-{backup,restore-check,healthcheck}.sh
/var/log/caddy/skynew.log             access-лог, ротация 20 МиБ × 5
```

---

## 1. VPS в reg.ru

1. Панель reg.ru → **Облачные серверы / VPS** → создать сервер.
2. ОС — **Ubuntu 24.04 LTS** (чистая, без панели управления).
3. Тариф — минимальный: 1 vCPU, 1 ГБ RAM, 10 ГБ SSD. Игра статическая,
   Node.js обслуживает только платежи; для 264 МБ `dist/` хватает 10 ГБ,
   но если планируете хранить несколько версий — возьмите 20 ГБ.
4. SSH-доступ: добавьте свой публичный ключ (`~/.ssh/id_ed25519.pub`) при
   создании. Пароль root для SSH лучше не включать.
5. Запишите **публичный IP** сервера, например `203.0.113.10`.

Проверка, что вы попали на чистую Ubuntu 24.04:

```bash
ssh root@203.0.113.10
lsb_release -ds        # Ubuntu 24.04.x LTS
```

Дальше все команды, кроме отмеченных, выполняются **на VPS от root**.
Домен `game.example.com` в примерах замените на свой.

## 2. DNS: A-запись

В панели reg.ru → **Домены** → ваш домен → **DNS-серверы и зона**:

| Тип | Имя | Значение | TTL |
|---|---|---|---|
| `A` | `game` | `203.0.113.10` | 300–3600 |

Если игра должна жить на корне домена, имя — `@`.

Если домен делегирован на DNS reg.ru, запись появится через несколько минут.
Проверка (с любого компьютера, не обязательно с VPS):

```bash
dig +short game.example.com     # должен вернуть 203.0.113.10
```

Сертификат Let's Encrypt выпускается только после того, как домен уже
указывает на этот сервер. `install.sh` умеет работать и до появления DNS:
он предупредит и не прервёт установку.

## 3. Собрать игру локально

С **локального компьютера**, из корня проекта.

```bash
# проверки (по желанию, но полезно)
node tools/validate_data.js
node tools/test_payments.js

# чистая сборка: только runtime, без tools/ и внутренних документов
node tools/build_release.js --out dist

# упаковать содержимое dist/ в архив (важно: -C dist .)
tar -czf skynew-dist.tar.gz -C dist .
```

`tools/build_release.js` возвращает код `2`, если `dist/` больше 100 МБ
(лимит Яндекс Игр). Сейчас сборка ~264 МБ, для VPS это нормально — в таком
случае соберите с флагом:

```bash
node tools/build_release.js --out dist --allow-large
```

Архив должен содержать `index.html` в корне. Проверить:

```bash
tar -tzf skynew-dist.tar.gz | head
# ./
# ./index.html
# ./js/...
```

## 4. Загрузить на VPS `server/` и архив игры

На VPS нужны два набора файлов: установщик (`server/`) и архив статики.

```bash
# локально, из корня проекта
ssh root@203.0.113.10 'mkdir -p /tmp/skynew'
scp -r server root@203.0.113.10:/tmp/skynew/
scp skynew-dist.tar.gz root@203.0.113.10:/tmp/skynew/
```

На сервере получится `/tmp/skynew/server/deploy/install.sh` и
`/tmp/skynew/skynew-dist.tar.gz` — именно такая раскладка (`<root>/server/...`)
нужна скрипту.

Альтернатива для `server/` без `scp` (нужен закоммиченный `server/`):

```bash
git archive --format=tar HEAD server \
  | ssh root@203.0.113.10 'mkdir -p /tmp/skynew && tar -x -C /tmp/skynew'
```

## 5. Запуск установки

```bash
ssh root@203.0.113.10
bash /tmp/skynew/server/deploy/install.sh \
  game.example.com admin@example.com /tmp/skynew/skynew-dist.tar.gz
```

Аргументы:

1. домен без схемы и слэшей;
2. e-mail для ACME-аккаунта Let's Encrypt (необязателен, но полезен:
   на него приходят письма об истечении сертификата);
3. источник игры: `tar.gz` или каталог `dist/` (необязателен).

То же самое через переменные окружения:

```bash
GAME_ARCHIVE=/tmp/skynew/skynew-dist.tar.gz \
  bash /tmp/skynew/server/deploy/install.sh game.example.com admin@example.com
```

или, если `dist/` уже лежит на VPS:

```bash
GAME_DIR=/tmp/skynew/dist \
  bash /tmp/skynew/server/deploy/install.sh game.example.com admin@example.com
```

Можно поменять корень статики (по умолчанию `/var/www/skynew`):

```bash
GAME_ROOT=/srv/skynew GAME_ARCHIVE=/tmp/skynew/skynew-dist.tar.gz \
  bash /tmp/skynew/server/deploy/install.sh game.example.com admin@example.com
```

**API-only режим.** Если третий аргумент и `GAME_ARCHIVE`/`GAME_DIR` не
переданы, скрипт ставит только сервер платежей и предупреждает, что статика
не установлена. Уже развёрнутая статика при этом не трогается. Это удобно,
когда игру обновляют отдельно или хостинг игры ещё не готов.

Что делает скрипт:

- ставит `nodejs` (≥ 18; если в репозитории старее — NodeSource 22 без
  интерактивных вопросов), `caddy`, `curl`, `ca-certificates`, `ufw`;
- создаёт системного пользователя `skynew` (`/usr/sbin/nologin`);
- создаёт `/opt/skynew-pay`, `/var/lib/skynew-pay`;
- создаёт `/etc/skynew-pay.env` из `server/.env.example` с правами 600 и
  сразу подставляет `PUBLIC_URL=https://game.example.com` и
  `DATA_DIR=/var/lib/skynew-pay` (существующий файл **не** перезаписывает);
- копирует **все** `server/*.js` (`payments.js`, `cloud.js`, `pvp.js`,
  `analytics.js`, `time.js`, `economy.js` и будущие модули) через staging
  `/opt/skynew-pay.new-<pid>`: старый каталог сохраняется как
  `/opt/skynew-pay.bak-<ts>`, затем атомарная замена; при ошибке бэкап
  возвращается. Env и `/var/lib/skynew-pay` не трогаются;
- ставит systemd unit/timer (`skynew-pay`, `skynew-healthcheck.timer`,
  `skynew-backup.timer`) и ops-скрипты в `/usr/local/sbin/`
  (`skynew-backup.sh`, `skynew-restore-check.sh`, `skynew-healthcheck.sh`);
- распаковывает архив игры (или копирует каталог) в `GAME_ROOT`, проверяет
  наличие `index.html`, выставляет `caddy:caddy` и `a+rX`; подменяет статику
  целиком, чтобы не оставалось старых файлов;
- открывает в ufw 22/80/443 и включает фаервол (до старта Caddy, чтобы
  прошёл выпуск сертификата);
- подставляет домен и `GAME_ROOT` в Caddyfile, делает бэкап старого,
  проверяет `caddy validate` и перезапускает Caddy;
- поднимает `skynew-pay`, включает таймеры (`enable --now`), проверяет
  `http://127.0.0.1:8787/health`;
- запускает smoke-тест: `skynew-backup.sh` (создаёт первый бэкап) и
  `skynew-restore-check.sh` (распаковка во временный каталог + проверка
  JSON). Если backup/restore_check упал — установка уже завершена, но
  выводится явное предупреждение и скрипт завершается с кодом 1 (исправьте
  причину и запустите оба скрипта вручную);
- если DNS уже указывает на VPS, дополнительно проверяет
  `https://game.example.com/` и `/health`. Если DNS ещё не готов —
  предупреждает и завершается успешно.

Скрипт идемпотентный: его можно запускать повторно, env, данные и уже
установленная статика (если игра не передана) не теряются. Секретов он не
создаёт и не печатает, SSH-конфиг не трогает.

Если в конце видите `Установка завершена` и `{"ok":true}` — сервер жив.

## 6. Заполнить `/etc/skynew-pay.env`

```bash
nano /etc/skynew-pay.env
chmod 600 /etc/skynew-pay.env
```

```dotenv
VK_APP_ID=12345678
VK_APP_SECRET=защищённый_ключ_из_настроек_VK
PUBLIC_URL=https://game.example.com
PORT=8787
DATA_DIR=/var/lib/skynew-pay
ALLOWED_ORIGINS=https://game.example.com
# Опционально:
# KILL_VK_PAYMENTS=1        # выключить приём новых VK-платежей (refunded работает)
# KILL_WEB_PAYMENTS=1       # /pay/link -> 503 payments_disabled (webhook/refund работает)
# TELEGRAM_BOT_TOKEN=...    # токен @BotFather для проверки initData Telegram Mini Apps
# TELEGRAM_AUTH_MAX_AGE_SEC=86400  # срок жизни auth_date в initData (сек)
# MIN_FREE_MB=64            # порог свободного диска для /health (disk_low)
# ANALYTICS_DISABLED=1      # не писать серверные события аналитики
# ALERT_WEBHOOK_URL=https://hooks.example/...  # алерты skynew-healthcheck.sh
# BACKUP_REMOTE=backup@host:/srv/skynew-backups  # офсайт-копия (rsync/cp)
# BACKUP_KEEP_DAYS=14
# PVP_TOKEN_SECRET=...      # отдельный секрет GCM-токенов PvP
# CLANS_DISABLED=1          # /clan/* -> 503 clans_disabled (данные не удаляются)
# CLAN_WAR_DISABLED=1       # только войны: /clan/war/* -> 503 war_disabled
# NY_EVENT_DISABLED=1       # kill switch события ny2026 (fail-closed)
# NY_EVENT_TEST=1 / NY_EVENT_NOW=2026-12-25T12:00:00+03:00  # ТОЛЬКО dev/test,
#                           # в production игнорируются (не задавать на VPS)
```

- `VK_APP_ID` — ID приложения/игры (Настройки → адрес приложения).
- `VK_APP_SECRET` — **защищённый ключ** (Настройки → Работа с API →
  защищённый ключ). Не пересылайте его в чатах, не коммитьте, не вставляйте
  в историю shell (`export` оставляет след). Только редактор.
- `PUBLIC_URL` — без слэша на конце; из него строится
  `photo_url = {PUBLIC_URL}/static/gem.png`.
- `DATA_DIR` — именно `/var/lib/skynew-pay`, иначе systemd не даст писать
  (`ProtectSystem=strict` + `ReadWritePaths`). Внутри него кланы хранятся в
  `DATA_DIR/clans/` (`clans/*.json`, `seasons/*.json`, `meta.json`).
- `ALLOWED_ORIGINS` — домен, с которого открывается игра. Так как игра и API
  теперь на одном домене, это `https://game.example.com`. В проде `*`
  оставлять не нужно.

`EnvironmentFile` читается systemd при старте: после правки env **обязателен**
`systemctl restart skynew-pay`, иначе изменения не подхватятся.

## 7. Проверка после установки

```bash
systemctl restart skynew-pay
systemctl status skynew-pay --no-pager

curl -fsS  http://127.0.0.1:8787/health     # {"ok":true} — локально
curl -fsS  https://game.example.com/health  # то же самое через Caddy
curl -fsS  http://127.0.0.1:8787/time       # {ok, now, dayKey, weekKey, event}
curl -fsS  http://127.0.0.1:8787/leaderboard
curl -fsS  http://127.0.0.1:8787/payments/status
curl -sSI  https://game.example.com/        # 200, HSTS, nosniff, Cache-Control: no-cache
curl -sSI  https://game.example.com/js/main.js   # Cache-Control: public, max-age=3600
curl -sSI  https://game.example.com/assets3d/manifest.json | grep -i cache
```

`/health` проверяет запись в `/var/lib/skynew-pay` и свободное место
(`MIN_FREE_MB`, по умолчанию 64 МБ). Ошибки: `503 data_dir_unwritable` и
`503 disk_low` с `freeMb`/`minFreeMb`; результат кэшируется ~5 секунд.

Таймеры:

```bash
systemctl list-timers 'skynew-*' --all
systemctl status skynew-healthcheck.timer skynew-backup.timer --no-pager
journalctl -u skynew-backup -n 50 --no-pager
journalctl -u skynew-healthcheck -n 50 --no-pager
```

`skynew-healthcheck.timer` запускает `/usr/local/sbin/skynew-healthcheck.sh`
каждые 5 минут; проверяет `/health` и свежесть последнего бэкапа
(`BACKUP_DIR`, по умолчанию `/var/backups/skynew-pay`; старше
`MAX_BACKUP_AGE_HOURS=26` ч — ошибка). При ошибке — запись в journal и (если
задан `ALERT_WEBHOOK_URL` в `/etc/skynew-pay.env`) POST JSON `{"text":"..."}`;
URL и секреты в лог не попадают. `skynew-backup.timer` делает бэкап ежедневно
в 04:30 (`Persistent=true`); у `skynew-pay.service`, `skynew-backup.service` и
таймера настроен `OnFailure=skynew-alert@...` (шаблон
`skynew-alert@.service` → `/usr/local/sbin/skynew-alert.sh`), который также
шлёт webhook при падении unit.

Наблюдаемость: `GET /metrics` (JSON) закрыт токеном `METRICS_TOKEN` (если
задан) или доступен только напрямую с loopback; Caddy отвечает на публичный
`/metrics` 404. Метрики: запросы по статусам/эндпоинтам (5xx/409/429;
клановые маршруты агрегируются в `/clan/*`), задержки/перцентили,
event-loop lag, память, uptime, число/размер сейвов и аналитики/кланов,
свежесть бэкапа. Без имён игроков и секретов. `/health` по-прежнему
проверяет запись в `DATA_DIR` (включая кланы) и свободное место.
Кланы: `CLANS_DISABLED=1` отключает `/clan/*` (`503 clans_disabled`),
`CLAN_WAR_DISABLED=1` — только войны (`503 war_disabled`).

Заголовки не должны содержать `X-Frame-Options` — иначе ВК не покажет игру.

Логи:

```bash
journalctl -u skynew-pay -f           # приложение
journalctl -u caddy -n 50 --no-pager  # выпуск сертификата, прокси
tail -f /var/log/caddy/skynew.log     # access-лог (JSON), ротация 20 МиБ × 5
```

Первые 1–2 минуты после установки Caddy выпускает сертификат. Если в
`journalctl -u caddy` видно `obtaining certificate` и ошибки DNS — проверьте
A-запись (п. 2) и что порты 80/443 открыты снаружи.

## 8. ВКонтакте: «Размещение»

1. <https://dev.vk.com/ru/admin/apps-list> → ваше приложение/игра →
   **Настройки** → **Размещение**.
2. Заполните:

   | Поле | Значение |
   |---|---|
   | Web | `https://game.example.com/` |
   | Мобильная версия сайта | `https://game.example.com/` |
   | Мобильное приложение | пусто (нативного приложения нет) |
   | Режим разработки | `https://game.example.com/?debug=1` |

3. Убедитесь, что домен в настройках совпадает с `ALLOWED_ORIGINS`, иначе
   браузер заблокирует запросы к `/vk/purchases`.

VK Bridge подгружается автоматически, если в URL есть `vk_*`
(`vk_app_id`, `vk_user_id`, `vk_platform`): отдельный `<script>` не нужен.

## 9. ВКонтакте: «Платежи»

1. В том же приложении: **Платежи** → **URL для платёжных уведомлений
   ВКонтакте**:
   `https://game.example.com/vk/payments`
2. **Версия API**: `5.132` или новее (иначе не придут уведомления о
   возвратах `refunded`).
3. **Тестировщики платежей**: добавьте администраторов приложения. У каждого
   тестировщика должно быть **минимум 1 голос** на счету — без явного
   добавления в список тестирование недоступно даже полным админам.
4. Для выплат: <https://cashout.vk.com/> и модерация
   (<https://dev.vk.com/ru/games/monetization/withdrawal/overview>).

Проверить, что VK видит сервер, можно тестовым `get_item` из
[`server/README.md`](../README.md#проверка-через-curl) — подставьте
`URL=https://game.example.com`.

## 10. Тестовая покупка

Пока приложение не прошло модерацию, все платежи идут в тестовом режиме:

1. Откройте `https://game.example.com/` от имени тестировщика (у него
   ≥ 1 голос) — можно прямо через VK.
2. Купите набор алмазов (например, `gems_80` за 15 голосов).
3. Проверьте заказ на сервере:

   ```bash
   journalctl -u skynew-pay -n 50 --no-pager | grep chargeable
   # chargeable order=... user=... item=gems_80 test=1
   ```

4. `GET /vk/purchases` с параметрами запуска вашего клиента должен вернуть
   `{"ok":true,"orders":[...],"balance":80}`.
5. Повторная отправка того же `order_status_change` не должна начислять
   алмазы дважды (идемпотентность).

Тестовые голоса не списываются. Если `chargeable` в логе нет — проверьте
`VK_APP_SECRET` (403 `invalid_sign` в access-логе означает неверный ключ) и
что URL уведомлений указан без слэша на конце.

## 11. Включить платежи в игре

Только **после** успешной тестовой покупки, в `js/config.js`:

```js
PAYMENTS: {
  url: 'https://game.example.com',
  enabled: true
}
```

`enabled: false` — безопасное состояние по умолчанию: сервер можно держать
поднятым, а кнопку покупки не показывать.

Затем пересоберите `dist/` и обновите **либо только `js/config.js`, либо
всю статику**:

```bash
# вариант 1: только конфиг
node tools/build_release.js --out dist --allow-large
scp dist/js/config.js root@203.0.113.10:/var/www/skynew/js/config.js
ssh root@203.0.113.10 'chown caddy:caddy /var/www/skynew/js/config.js && chmod 644 /var/www/skynew/js/config.js'

# вариант 2: полная пересборка и повторная установка (см. п. 12)
tar -czf skynew-dist.tar.gz -C dist .
scp skynew-dist.tar.gz root@203.0.113.10:/tmp/skynew/
ssh root@203.0.113.10 \
  'GAME_ARCHIVE=/tmp/skynew/skynew-dist.tar.gz bash /tmp/skynew/server/deploy/install.sh game.example.com admin@example.com'
```

После замены `index.html` и `config.js` достаточно обновить страницу; полный
`Cache-Control: no-cache` на `index.html` гарантирует, что браузер не
закеширует старую версию. `js/*` кешируется на час — при жёстком обновлении
используйте Ctrl+F5.

## 12. Обновление игры

Статика заменяется целиком, данные платежей не трогаются:

```bash
# локально: проверки и сборка (server/economy/events/retention/plausibility входят в server/*.js)
node tools/run_all_tests.js --validate
node tools/build_release.js --out dist --allow-large
tar -czf skynew-dist.tar.gz -C dist .
scp skynew-dist.tar.gz root@203.0.113.10:/tmp/skynew/

# на VPS: повторный install.sh с архивом (env и /var/lib/skynew-pay сохраняются)
GAME_ARCHIVE=/tmp/skynew/skynew-dist.tar.gz \
  bash /tmp/skynew/server/deploy/install.sh game.example.com admin@example.com
```

`install.sh` распаковывает архив в staging-каталог, проверяет `index.html`,
подменяет `/var/www/skynew` и выставляет владельца/права. Старые файлы не
остаются. Если передать не архив, а каталог — используйте `GAME_DIR`.

Обновление только серверного кода (без статики):

```bash
scp server/payments.js root@203.0.113.10:/opt/skynew-pay/payments.js
ssh root@203.0.113.10 'systemctl restart skynew-pay && curl -fsS http://127.0.0.1:8787/health'
```

Если менялся сам `server/` (`install.sh`, `Caddyfile`, unit), залейте его
заново, как в п. 4 — `/tmp` может очиститься после перезагрузки VPS.

Повторный `install.sh` без архива игры — тоже безопасный вариант: он
обновит API, Caddyfile и unit, а статику оставит как есть.

## 13. Бэкап данных, логи, firewall

`orders.json` — источник истины (балансы пересчитываются из него при старте),
`players.json` — кеш. Бэкапится весь `/var/lib/skynew-pay` (включая
`web.json`, `cloud/` и `clans/`). `backup.sh` делает staging-снимок без `.tmp-*`/
`.health-*`/мусора, проверяет целостность JSON до упаковки (включая
`clans/clans/*.json`, `clans/seasons/*.json` и `clans/meta.json`: id/name/tag,
members/роли, один leader, seasonId/matches, ссылки entries[].matchId), пишет `.sha256`
и атомарно публикует архив. `restore_check.sh` дополнительно проверяет
семантику: балансы VK = chargeable − refunded, ссылки `delivered`/`revoked`
на существующие заказы, наличие токенов у web-сейвов, `seq`/счётчики, а для
кланов — уникальность nameKey/tagKey, одного leader в клане, валидные
player-ключи, отсутствие дублей игроков между кланами и ссылки
`entries[].matchId` на существующий match; пустые и легаси-данные без
`clans/` допускаются, ошибки возвращают ненулевой код.

```bash
# вручную (также ставится в /usr/local/sbin/skynew-backup.sh):
/usr/local/sbin/skynew-backup.sh
# архив skynew-pay-YYYYmmdd-HHMMSS.tar.gz (chmod 600) + .sha256 в /var/backups/skynew-pay
# ротация старше BACKUP_KEEP_DAYS (по умолчанию 14 дней)

# проверка восстановимости (во временный каталог, /var/lib/skynew-pay не трогает):
/usr/local/sbin/skynew-restore-check.sh
/usr/local/sbin/skynew-restore-check.sh --archive /var/backups/skynew-pay/skynew-pay-YYYYmmdd-HHMMSS.tar.gz
```

Офсайт задаётся переменной `BACKUP_REMOTE` в `/etc/skynew-pay.env`:

- `BACKUP_REMOTE=backup@backup.example:/srv/skynew-backups/` — через `rsync`
  (должен быть установлен; каталог на приёмнике должен существовать);
- `BACKUP_REMOTE=/mnt/backup/skynew` — локальный/смонтированный каталог
  (`rsync`, иначе `cp`).

Если `BACKUP_REMOTE` задан, но копирование не удалось — `backup.sh`
завершается с кодом 1 (локальный архив при этом уже создан). Секреты в
логи не печатаются. Таймер `skynew-backup.timer` запускает скрипт
ежедневно в 04:30 (`Persistent=true`), `skynew-healthcheck.timer` —
проверку `/health` каждые 5 минут. Ставить cron больше не нужно.

Восстановление:

```bash
systemctl stop skynew-pay
tar -xzf /var/backups/skynew-pay/skynew-pay-YYYYmmdd-HHMMSS.tar.gz -C /var/lib
chown -R skynew:skynew /var/lib/skynew-pay
systemctl start skynew-pay
curl -fsS http://127.0.0.1:8787/health
```

Копию бэкапов стоит забирать с VPS (`BACKUP_REMOTE`) — на том же диске они
не спасут от потери сервера.

Kill switch платежей (env-файл + `systemctl restart skynew-pay`):

- `KILL_VK_PAYMENTS=1` — новые `chargeable` VK не начисляются (VK получает
  `error`), `refunded` продолжает откатывать баланс;
- `KILL_WEB_PAYMENTS=1` — `/pay/link` → `503 {ok:false,error:"payments_disabled"}`,
  уже созданные web-платежи и возвраты через webhook продолжают работать,
  `/pay/purchases` работает. Проверка статуса: `GET /payments/status`
  (`{"ok":true,"vk":true,"web":true}`, `true` — приём новых включён).
- `CLANS_DISABLED=1` — все `/clan/*` отвечают `503 clans_disabled` (данные
  кланов в `/var/lib/skynew-pay/clans` сохраняются);
- `CLAN_WAR_DISABLED=1` — отключаются только войны (`/clan/war/*` →
  `503 war_disabled`, в `/clan/state` `war.warDisabled:true`), кланы/чат/
  рейтинг продолжают работать.

Логи:

```bash
journalctl -u skynew-pay -f            # API
journalctl -u caddy -n 50 --no-pager   # сертификат, прокси
tail -f /var/log/caddy/skynew.log      # access-лог, JSON
du -sh /var/log/caddy                  # ротация 20 МиБ × 5 на файл
```

Firewall: `install.sh` включает ufw (22, 80, 443). Порт 8787 снаружи закрыт —
к Node.js ходит только Caddy, открывать его нельзя.

```bash
ufw status numbered
```

Опционально fail2ban (SSH-конфиг не меняет):

```bash
apt-get install -y fail2ban
systemctl enable --now fail2ban
fail2ban-client status sshd
```

## 14. GitHub Pages как запасной канал

Pages можно оставить: он собирается из того же `dist/` через
`.github/workflows/pages.yml` и полезен как витрина или резервный вход.
Правила простые:

- **ВК указывает на VPS-домен** (`https://game.example.com/`), а не на Pages.
- `PAYMENTS.url` в `js/config.js` — тоже VPS-домен: API живёт там.
- Если включены платежи, сборка для Pages тоже будет обращаться к VPS API;
  это нормально, пока CORS (`ALLOWED_ORIGINS`) включает домен Pages:
  `ALLOWED_ORIGINS=https://game.example.com,https://pavletcheck.github.io`.
- Pages-версия не требует VPS для самой игры, но покупки без VPS не работают.

Ничего в workflow менять не нужно: он по-прежнему публикует `dist/`.

## Диагностика

| Симптом | Причина и что смотреть |
|---|---|
| `502 Bad Gateway` на `/vk/*` | сервис не запущен: `systemctl status skynew-pay`, `journalctl -u skynew-pay -n 50` |
| `404` на `/` | статика не установлена: проверьте `/var/www/skynew/index.html` и `GAME_ROOT` в `/etc/caddy/Caddyfile` |
| `403` на статике | права: `chown -R caddy:caddy /var/www/skynew && chmod -R a+rX /var/www/skynew` |
| игра не открывается в iframe ВК | в ответе есть `X-Frame-Options`/`frame-ancestors`: уберите их из Caddyfile и `systemctl reload caddy` |
| `curl: (60) SSL certificate problem` | сертификат ещё не выпущен или DNS не тот: `journalctl -u caddy -n 50` |
| `403 invalid_sign` в логе | неверный `VK_APP_SECRET` или он не подхвачен: правка env → `systemctl restart skynew-pay` |
| `500 not_configured` | `VK_APP_SECRET` пуст |
| `404` на `/vk/payments` | не тот домен/путь в настройках ВК |
| `EACCES` при записи JSON | `DATA_DIR` не `/var/lib/skynew-pay` или неверный владелец: `ls -la /var/lib/skynew-pay` |
| сервис падает каждые 3 с | `journalctl -u skynew-pay -n 100 --no-pager`; `RestartSec=3` — штатный перезапуск |

## Безопасность: короткий чек-лист

- [ ] `VK_APP_SECRET` только в `/etc/skynew-pay.env` (600) и в кабинете ВК.
- [ ] `ALLOWED_ORIGINS` сужен до домена игры (и Pages, если он нужен), не `*`.
- [ ] Порт 8787 не открыт в ufw и не проброшен в reg.ru.
- [ ] SSH — по ключу, пароль root отключён (один раз вручную,
      `install.sh` SSH-конфиг не трогает).
- [ ] Бэкап `/var/lib/skynew-pay` по cron + копия вне VPS.
- [ ] `js/config.js → PAYMENTS.enabled: true` включается только после
      успешной тестовой покупки и модерации.
- [ ] В Caddyfile нет реальных доменов и секретов — только плейсхолдеры,
      которые подставляет `install.sh`.
