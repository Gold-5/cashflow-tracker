# Деплой CashFlow Tracker

Приложение состоит из двух частей:

- **frontend** — React + Vite, после `npm run build` лежит в `dist/`;
- **backend** — Express + встроенный SQLite (`node:sqlite`), запускается через `server/index.js`.

Для работы нужны одновременно обе части и **постоянный диск** для файла базы `cashflow.sqlite`. Поэтому обычный статический хостинг (Vercel с пресетом Vite, GitHub Pages, Netlify Static) не подойдёт: там не запустится API и негде постоянно хранить базу.

Ниже два готовых варианта:

1. **Render + постоянный диск** — быстрый запуск без администрирования сервера (рекомендуется для старта).
2. **VPS + Docker Compose + Caddy** — дешевле на длинной дистанции, полный контроль, автоматический HTTPS и бэкапы.

---

## Вариант 1. Render + постоянный диск

В репозитории уже есть файл [`render.yaml`](render.yaml) — Blueprint для Render.

### Что он создаёт

| Параметр | Значение |
| --- | --- |
| Сервис | Web Service `cashflow-tracker`, runtime Node |
| Регион | Frankfurt |
| Тариф | `0.5c-512mb` (платный, нужен для постоянного диска) |
| Build Command | `npm ci --include=dev && npm run build` |
| Start Command | `npm start` |
| Health Check | `/api/health` |
| Постоянный диск | `cashflow-data`, 1 ГБ, смонтирован в `/var/data` |
| База данных | `/var/data/cashflow.sqlite` |
| Демо-режим | `DEMO_MODE=0` — демо-кнопка скрыта, демо-аккаунт не создаётся |

### Шаги

1. Открой [Render Dashboard](https://dashboard.render.com/) → **New +** → **Blueprint**.
2. Выбери репозиторий `Gold-5/cashflow-tracker` (при необходимости подключи GitHub).
3. Render прочитает `render.yaml` и покажет создаваемый сервис. Подтверди создание и привяжи платёжный способ, если попросит.
4. Дождись окончания деплоя. Сайт будет доступен по адресу вида `https://cashflow-tracker.onrender.com` (или по имени сервиса, которое предложит Render).
5. Открой сайт и нажми **«Регистрация»** — создай свой аккаунт. Демо-кнопки на публичном сайте не будет.
6. Проверь health-check: `https://<твой-адрес>.onrender.com/api/health` должен вернуть `{"status":"ok"}`.

> **Важно:** на бесплатном тарифе Render постоянные диски недоступны, а сервис засыпает. Для сохранности финансовых данных нужен платный инстанс с диском. Актуальные цены и названия тарифов смотри в Render Dashboard.

### Если создаёшь сервис вручную, без Blueprint

- **New +** → **Web Service** → репозиторий `Gold-5/cashflow-tracker`.
- Runtime: **Node**, регион: **Frankfurt**.
- Build Command: `npm ci --include=dev && npm run build`
- Start Command: `npm start`
- Health Check Path: `/api/health`
- Environment Variables:
  - `NODE_VERSION=22.20.0`
  - `NODE_ENV=production`
  - `DB_PATH=/var/data/cashflow.sqlite`
  - `COOKIE_SECURE=1`
  - `TRUST_PROXY=1`
  - `DEMO_MODE=0`
- **Add Disk**: Name `cashflow-data`, Mount Path `/var/data`, Size `1 GB`.

### Обновления и резервные копии на Render

- Обновление: просто сделай `git push` в `main` — Render пересоберёт и перезапустит сервис. База на диске сохранится.
- Резервная копия: в Render Shell выполни `npm run backup` — копия появится в `/var/data/backups/cashflow-*.sqlite`. Файл можно скачать через Shell и хранить у себя. Для регулярных внешних копий лучше настроить отдельный cron/хранилище.

---

## Вариант 2. VPS + Docker Compose + Caddy

В репозитории есть всё необходимое:

- `Dockerfile` — многоступенчатая сборка: Vite-сборка + минимальный runtime-образ на Node 22;
- `docker-compose.yml` — приложение и Caddy;
- `Caddyfile` — автоматический HTTPS и reverse proxy на приложение;
- `.env.example` — шаблон настроек;
- `scripts/backup-db.mjs` — безопасная резервная копия SQLite через `VACUUM INTO`.

### Что понадобится

- VPS с Ubuntu 24.04 (или похожим Linux), 1 ГБ RAM достаточно;
- домен, A-запись которого указывает на IP сервера;
- открытые порты `80/tcp`, `443/tcp` (и `443/udp` для HTTP/3);
- установленные Docker и плагин Docker Compose.

### Установка на сервер

```bash
# 1. Docker (если ещё не установлен) — по официальной инструкции https://docs.docker.com/engine/install/
#    На Ubuntu удобно:
curl -fsSL https://get.docker.com | sh

# 2. Код проекта
git clone https://github.com/Gold-5/cashflow-tracker.git
cd cashflow-tracker

# 3. Настройки
cp .env.example .env
nano .env
```

В `.env` укажи свой домен:

```env
DOMAIN=finance.example.com
DEMO_MODE=0
COOKIE_SECURE=1
TRUST_PROXY=1
BACKUP_KEEP_DAYS=14
```

Запуск:

```bash
docker compose up -d --build
docker compose ps
curl https://finance.example.com/api/health
```

Caddy автоматически получит сертификат Let's Encrypt и будет проксировать HTTPS на контейнер `app:3001`. Наружу открыты только порты 80/443; сам Node-сервер доступен только внутри Docker-сети.

### Что происходит с данными

- База лежит в именованном volume `cashflow_data`, путь внутри контейнера — `/data/cashflow.sqlite`.
- При обновлении контейнера данные сохраняются.
- Демо-режим по умолчанию выключен (`DEMO_MODE=0`). Если нужно включить его на тестовом стенде — поставь `DEMO_MODE=1` и перезапусти: `docker compose up -d`.

### Обновление приложения

```bash
git pull
docker compose up -d --build
```

### Логи и диагностика

```bash
docker compose logs -f app
docker compose logs -f caddy
docker compose ps
```

### Резервные копии

Создать копию базы (без остановки сайта):

```bash
docker compose exec app npm run backup
```

Файл появится внутри volume в `/data/backups/cashflow-YYYYMMDD-...Z.sqlite`. Старые копии старше `BACKUP_KEEP_DAYS` дней удаляются автоматически. Скопировать копии на хост:

```bash
mkdir -p backups
docker compose cp app:/data/backups ./backups
```

Пример cron на сервере (ежедневно в 03:00):

```cron
0 3 * * * cd /opt/cashflow-tracker && docker compose exec -T app npm run backup && docker compose cp app:/data/backups ./backups >/dev/null 2>&1
```

### Восстановление из копии

Останови приложение, замени файл базы в volume и запусти снова:

```bash
docker compose stop app

docker compose run --rm --no-deps --user root \
  -v "$(pwd)/backups:/restore:ro" app \
  sh -c 'rm -f /data/cashflow.sqlite-wal /data/cashflow.sqlite-shm && cp /restore/cashflow-XXXX.sqlite /data/cashflow.sqlite && chown node:node /data/cashflow.sqlite'

docker compose start app
```

Вместо `cashflow-XXXX.sqlite` подставь имя нужного файла из `backups/`.

---

## Переменные окружения

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `PORT` | `3001` | Порт приложения |
| `HOST` | `0.0.0.0` | Интерфейс прослушивания |
| `DB_PATH` | `data/cashflow.sqlite` | Путь к файлу SQLite |
| `COOKIE_SECURE` | выкл. | `1` — cookie только для HTTPS (обязательно для публичного сайта) |
| `TRUST_PROXY` | выкл. | `1` — доверять `X-Forwarded-*` от Render/Caddy |
| `DEMO_MODE` | вкл. | `0` — полностью отключить демо-режим: кнопка скрыта, `/api/auth/demo` возвращает 403, демо-аккаунт не создаётся. Для публичного сайта ставь `0` |
| `SEED_DEMO` | вкл. | `0` — не создавать демо-аккаунт заранее (если `DEMO_MODE` включён, он появится при нажатии кнопки демо-входа) |
| `DEMO_EMAIL`, `DEMO_PASSWORD` | см. README | Переопределить демо-учётные данные при первом создании |
| `BACKUP_KEEP_DAYS` | `0` (Docker: `14`) | Сколько дней хранить резервные копии, созданные `npm run backup` |

---

## Почему не Vercel и не SQL Server

- **Vercel с пресетом Vite** разворачивает только статику. Express-сервер и `/api/*` не запустятся, а SQLite негде постоянно хранить. Чтобы использовать Vercel, нужно переписать backend под Vercel Functions и подключить внешнюю БД (Turso/libSQL, Neon и т. п.).
- **MS SQL Server + SSMS** не нужны для личного финансового приложения. SSMS — это программа управления SQL Server, а не хостинг. Переход на SQL Server потребовал бы переписать слой БД и арендовать доступный из интернета сервер БД. Текущая SQLite-база отлично работает на VPS или Render с постоянным диском.

---

## Чек-лист после публикации

- [ ] `https://<домен>/api/health` возвращает `{"status":"ok"}`.
- [ ] Сайт открывается по HTTPS, в браузере нет предупреждений сертификата.
- [ ] На странице входа нет демо-кнопки (`DEMO_MODE=0`).
- [ ] Зарегистрирован личный аккаунт, добавлена тестовая операция.
- [ ] После перезапуска сервиса/обновления данные сохраняются.
- [ ] Настроены резервные копии и проверено восстановление из копии.
- [ ] Пароль от аккаунта — уникальный и надёжный.
