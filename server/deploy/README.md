# Деплой сервера платежей SkyNew на Ubuntu 24.04 (VPS reg.ru)

Пошаговая инструкция: от пустого VPS до рабочего HTTPS-эндпоинта
`https://pay.домен/vk/payments`, который принимает уведомления ВКонтакте.

```
Интернет ──443──> Caddy (сертификат Let's Encrypt) ──> 127.0.0.1:8787
                                                        payments.js (systemd, user skynew)
                                                        /var/lib/skynew-pay/*.json
```

Caddy слушает только 80/443, Node.js — только loopback. Наружу торчит один
процесс, у него нет root-прав, файловая система смонтирована read-only кроме
каталога данных.

Файлы в этой папке:

| Файл | Куда попадает |
|---|---|
| `install.sh` | запускается один раз (и при обновлениях) с VPS |
| `Caddyfile` | `/etc/caddy/Caddyfile`, шаблон с `__DOMAIN__` |
| `skynew-pay.service` | `/etc/systemd/system/skynew-pay.service` |

Что создаётся на сервере:

```
/opt/skynew-pay/payments.js          root:root 0644
/var/lib/skynew-pay/                 skynew:skynew 0750  (orders.json, players.json)
/etc/skynew-pay.env                  root:root 0600
/etc/caddy/Caddyfile                 root:root 0644 (+ бэкап .bak-<дата>)
/etc/systemd/system/skynew-pay.service
```

---

## 1. VPS в reg.ru

1. Панель reg.ru → **Облачные серверы / VPS** → создать сервер.
2. ОС — **Ubuntu 24.04 LTS** (чистая, без панели управления).
3. Тариф — минимальный: 1 vCPU, 1 ГБ RAM, 10 ГБ SSD хватает с запасом
   (Node.js + Caddy + JSON-файлы; платежей у игры немного).
4. SSH-доступ: добавьте свой публичный ключ (`~/.ssh/id_ed25519.pub`) при
   создании. Пароль root для SSH лучше не включать.
5. Запишите **публичный IP** сервера, например `203.0.113.10`.

Проверка, что вы попали на чистую Ubuntu 24.04:

```bash
ssh root@203.0.113.10
lsb_release -ds        # Ubuntu 24.04.x LTS
```

Дальше все команды, кроме отмеченных, выполняются **на VPS от root**.

## 2. DNS: A-запись

В панели reg.ru → **Домены** → ваш домен → **DNS-серверы и зона**:

| Тип | Имя | Значение | TTL |
|---|---|---|---|
| `A` | `pay` | `203.0.113.10` | 300–3600 |

Если домен делегирован на DNS reg.ru, запись появится через несколько минут.
Проверка (с любого компьютера, не обязательно с VPS):

```bash
dig +short pay.example.com     # должен вернуть 203.0.113.10
```

Сертификат Let's Encrypt выпускается только после того, как домен уже
указывает на этот сервер. Если A-записи ещё нет, Caddy будет повторять
попытки сам — но лучше сначала DNS, потом установка.

## 3. Загрузить `server/` на VPS

С **локального компьютера**, из корня проекта.

Вариант А — `scp` (проще, файлы не обязаны быть в git):

```bash
ssh root@203.0.113.10 'mkdir -p /tmp/skynew'
scp -r server root@203.0.113.10:/tmp/skynew/
```

Вариант Б — `git archive` (нужен закоммиченный `server/`):

```bash
git archive --format=tar HEAD server \
  | ssh root@203.0.113.10 'mkdir -p /tmp/skynew && tar -x -C /tmp/skynew'
```

В обоих случаях на сервере получится `/tmp/skynew/server/deploy/install.sh` —
именно такая раскладка (`<root>/server/...`) нужна скрипту.

## 4. Запуск установки

```bash
ssh root@203.0.113.10
bash /tmp/skynew/server/deploy/install.sh pay.example.com admin@example.com
```

Второй аргумент — e-mail для ACME-аккаунта Let's Encrypt (необязателен, но
полезен: на него приходят письма об истечении сертификата).

Что делает скрипт:

- ставит `nodejs` (≥ 18; если в репозитории старее — NodeSource 22 без
  интерактивных вопросов), `caddy`, `curl`, `ca-certificates`, `ufw`;
- создаёт системного пользователя `skynew` (`/usr/sbin/nologin`);
- создаёт `/opt/skynew-pay`, `/var/lib/skynew-pay`;
- создаёт `/etc/skynew-pay.env` из `server/.env.example` с правами 600 и
  сразу подставляет `PUBLIC_URL=https://pay.example.com` и
  `DATA_DIR=/var/lib/skynew-pay` (существующий файл **не** перезаписывает);
- копирует `payments.js` и unit;
- открывает в ufw 22/80/443 и включает фаервол (до старта Caddy, чтобы
  прошёл выпуск сертификата);
- подставляет домен в Caddyfile, делает бэкап старого, проверяет
  `caddy validate` и перезапускает Caddy;
- поднимает `skynew-pay` и проверяет `http://127.0.0.1:8787/health`.

Скрипт идемпотентный: его можно запускать повторно, env и данные не
потеряются. Секретов он не создаёт и не печатает, SSH-конфиг не трогает.

Если в конце видите `Установка завершена` и `{"ok":true}` — сервер жив.

## 5. Заполнить `/etc/skynew-pay.env`

```bash
nano /etc/skynew-pay.env
chmod 600 /etc/skynew-pay.env
```

```dotenv
VK_APP_ID=12345678
VK_APP_SECRET=защищённый_ключ_из_настроек_VK
PUBLIC_URL=https://pay.example.com
PORT=8787
DATA_DIR=/var/lib/skynew-pay
ALLOWED_ORIGINS=https://pavletcheck.github.io
```

- `VK_APP_ID` — ID приложения/игры (Настройки → адрес приложения).
- `VK_APP_SECRET` — **защищённый ключ** (Настройки → Работа с API →
  защищённый ключ). Не пересылайте его в чатах, не коммитьте, не вставляйте
  в историю shell (`export` оставляет след). Только редактор.
- `PUBLIC_URL` — без слэша на конце; из него строится
  `photo_url = {PUBLIC_URL}/static/gem.png`.
- `DATA_DIR` — именно `/var/lib/skynew-pay`, иначе systemd не даст писать
  (`ProtectSystem=strict` + `ReadWritePaths`).
- `ALLOWED_ORIGINS` — домен, с которого открывается игра. В проде `*`
  оставлять не нужно. Значение берите из DevTools → Network → Request
  Headers → `Origin`.

`EnvironmentFile` читается systemd при старте: после правки env **обязателен**
`systemctl restart skynew-pay`, иначе изменения не подхватятся.

## 6. Перезапуск, логи, health

```bash
systemctl restart skynew-pay
systemctl status skynew-pay --no-pager
curl -fsS http://127.0.0.1:8787/health        # {"ok":true}
curl -fsS https://pay.example.com/health      # то же самое, но через Caddy
curl -fsSI https://pay.example.com/health     # заголовки: HSTS, nosniff, нет Server
```

Логи:

```bash
journalctl -u skynew-pay -f          # приложение
journalctl -u caddy -n 50 --no-pager # выпуск сертификата, прокси
tail -f /var/log/caddy/skynew-pay.log # access-лог (JSON)
```

Первые 1–2 минуты после установки Caddy выпускает сертификат. Если в
`journalctl -u caddy` видно `obtaining certificate` и ошибки DNS — проверьте
A-запись (п. 2) и что порты 80/443 открыты снаружи.

## 7. Настройка в кабинете ВК

1. <https://dev.vk.com/ru/admin/apps-list> → ваше приложение/игра.
2. **Платежи** → **URL для платёжных уведомлений ВКонтакте**:
   `https://pay.example.com/vk/payments`
3. **Версия API**: `5.132` или новее (иначе не придут уведомления о
   возвратах `refunded`).
4. **Тестировщики платежей**: добавьте администраторов приложения. У каждого
   тестировщика должно быть **минимум 1 голос** на счету — без явного
   добавления в список тестирование недоступно даже полным админам.
5. В настройках приложения укажите публичный URL игры — с этого домена
   клиент ходит в `/vk/purchases` (см. `ALLOWED_ORIGINS`).
6. Для выплат: <https://cashout.vk.com/> и модерация
   (<https://dev.vk.com/ru/games/monetization/withdrawal/overview>).

Проверить, что VK видит сервер, можно тестовым `get_item` из
[`server/README.md`](../README.md#проверка-через-curl) — но подставьте
`URL=https://pay.example.com`.

## 8. Тестовая покупка

Пока приложение не прошло модерацию, все платежи идут в тестовом режиме:

1. Откройте игру от имени тестировщика (у него ≥ 1 голос).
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

## 9. Включить платежи в игре

Только **после** успешной тестовой покупки, в `js/config.js`:

```js
PAYMENTS: {
  url: 'https://pay.example.com',
  enabled: true
}
```

`enabled: false` — безопасное состояние по умолчанию: сервер можно держать
поднятым, а кнопку покупки не показывать. Включайте после модерации и
проверки реального списания.

---

## Обновление сервера

Повторный `scp` + установка (идемпотентно, env и данные сохраняются):

```bash
# локально
scp -r server root@203.0.113.10:/tmp/skynew/
# на VPS
bash /tmp/skynew/server/deploy/install.sh pay.example.com admin@example.com
```

Быстрый вариант, если менялся только код:

```bash
scp server/payments.js root@203.0.113.10:/opt/skynew-pay/payments.js
ssh root@203.0.113.10 'systemctl restart skynew-pay && curl -fsS http://127.0.0.1:8787/health'
```

Перед обновлением полезно снять бэкап (см. ниже). Каталог
`/var/lib/skynew-pay` при обновлениях не удаляйте — это единственная копия
заказов.

## Бэкап данных

`orders.json` — источник истины (балансы пересчитываются из него при старте),
`players.json` — кеш. Бэкапить нужно `/var/lib/skynew-pay` целиком.

```bash
tar -czf /root/skynew-data-$(date +%F).tar.gz -C /var/lib skynew-pay
```

Ежедневно в 04:00, хранить 14 дней:

```bash
cat >/etc/cron.d/skynew-backup <<'EOF'
0 4 * * * root tar -czf /root/skynew-data-$(date +\%F).tar.gz -C /var/lib skynew-pay && find /root -name 'skynew-data-*.tar.gz' -mtime +14 -delete
EOF
```

Восстановление:

```bash
systemctl stop skynew-pay
tar -xzf /root/skynew-data-2026-12-10.tar.gz -C /var/lib
chown -R skynew:skynew /var/lib/skynew-pay
systemctl start skynew-pay
```

Копию бэкапов стоит забирать с VPS (`scp`) — на том же диске они не спасут
от потери сервера.

## Firewall и fail2ban

`install.sh` уже включает ufw: 22 (SSH), 80, 443. Проверить/поправить:

```bash
ufw status numbered
ufw allow 443/tcp
```

Порт 8787 снаружи закрыт — это правильно, к Node.js ходит только Caddy.
Открывать его в интернет нельзя.

Опционально — fail2ban (защита SSH от перебора; SSH-конфиг не меняет):

```bash
apt-get install -y fail2ban
systemctl enable --now fail2ban
fail2ban-client status sshd
```

Для Caddy отдельный фильтр не обязателен, но полезен: access-лог
`/var/log/caddy/skynew-pay.log` в JSON. Можно ограничиться rate limiting на
стороне приложения/провайдера, если начнётся флуд.

## Диагностика

| Симптом | Причина и что смотреть |
|---|---|
| `502 Bad Gateway` | сервис не запущен: `systemctl status skynew-pay`, `journalctl -u skynew-pay -n 50` |
| `curl: (60) SSL certificate problem` | сертификат ещё не выпущен или DNS не тот: `journalctl -u caddy -n 50` |
| `403 invalid_sign` в логе | неверный `VK_APP_SECRET` или он не подхвачен: правка env → `systemctl restart skynew-pay` |
| `500 not_configured` | `VK_APP_SECRET` пуст |
| `404` на `/vk/payments` | не тот домен/путь в настройках ВК |
| `EACCES` при записи JSON | `DATA_DIR` не `/var/lib/skynew-pay` или неверный владелец: `ls -la /var/lib/skynew-pay` |
| сервис падает каждые 3 с | `journalctl -u skynew-pay -n 100 --no-pager`; `RestartSec=3` — это штатный перезапуск |

## Безопасность: короткий чек-лист

- [ ] `VK_APP_SECRET` только в `/etc/skynew-pay.env` (600) и в кабинете ВК.
- [ ] `ALLOWED_ORIGINS` сужен до домена игры, не `*`.
- [ ] Порт 8787 не открыт в ufw и не проброшен в reg.ru.
- [ ] SSH — по ключу, пароль root отключён (делается один раз вручную,
      `install.sh` SSH-конфиг не трогает).
- [ ] Бэкап `/var/lib/skynew-pay` по cron + копия вне VPS.
- [ ] `js/config.js → PAYMENTS.enabled: true` включается только после
      успешной тестовой покупки и модерации.
