# Деплой CashFlow Tracker

Приложение состоит из двух частей:

- **frontend** — React + Vite, после `npm run build` лежит в `dist/`;
- **backend** — Express API + база данных. В репозитории один и тот же backend умеет работать:
  - с **Turso (libSQL)** — для бесплатного облачного деплоя на Vercel;
  - с **локальным файлом SQLite** — для запуска на своём компьютере, в Docker и на VPS.

## Бесплатный вариант: Vercel Hobby + Turso

Это основной и рекомендуемый способ. Сайт получает HTTPS-адрес вида `https://cashflow-tracker.vercel.app`, работает 24/7, не требует карты и не зависит от включённого компьютера. В бесплатные лимиты Vercel Hobby (для личных некоммерческих проектов) и Turso для личного финансового приложения укладывается с большим запасом.

### Как это устроено

- Vercel собирает Vite-фронтенд в `dist/` и раздаёт его как статику.
- Все запросы `/api/*` через `vercel.json` попадают в одну Vercel Function — `api/index.js`, которая запускает наш Express-сервер.
- Данные пользователей, сессии, счета, операции и долги хранятся в облачной базе **Turso** (SQLite-совместимый libSQL). Таблицы создаются автоматически при первом запросе.
- На Vercel демо-режим по умолчанию **выключен**: демо-кнопки нет, демо-аккаунт не создаётся, `/api/auth/demo` возвращает `403`.

### Шаг 1. Создай базу в Turso

1. Зарегистрируйся в [Turso](https://turso.tech/) (удобно через GitHub) и создай базу, например `cashflow-tracker` в ближайшем к тебе регионе.
2. В дашборде базы скопируй **Database URL** — он начинается с `libsql://...`.
3. Создай **Auth Token** для этой базы (кнопка создания токена в дашборде или `turso db tokens create cashflow-tracker` в Turso CLI) и скопируй его.

Если пользуешься Turso CLI, те же шаги выглядят так:

```bash
turso db create cashflow-tracker
turso db show cashflow-tracker --url
turso db tokens create cashflow-tracker
```

Сохрани два значения:

```text
TURSO_DATABASE_URL=libsql://cashflow-tracker-<...>.turso.io
TURSO_AUTH_TOKEN=<токен>
```

> Токен — секрет. Не коммить его в Git и не вставляй во frontend-код.

### Шаг 2. Подключи репозиторий к Vercel

1. Открой [Vercel Dashboard](https://vercel.com/new) → **Add New…** → **Project**.
2. Выбери репозиторий **`Gold-5/cashflow-tracker`**.
3. Настройки проекта:
   - **Framework Preset:** `Vite`
   - **Root Directory:** `./`
   - **Build Command:** `npm run build` (уже указан в `vercel.json`)
   - **Output Directory:** `dist` (уже указан в `vercel.json`)
4. Раскрой **Environment Variables** и добавь для окружения **Production** (и при желании для Preview):

   | Переменная | Значение | Обязательна |
   | --- | --- | --- |
   | `TURSO_DATABASE_URL` | `libsql://...` из Turso | Да |
   | `TURSO_AUTH_TOKEN` | токен из Turso | Да |
   | `DEMO_MODE` | `0` | Нет — на Vercel демо и так выключен без `1` |
   | `COOKIE_SECURE` | `1` | Нет — на Vercel cookie Secure включены по умолчанию |

   `DB_PATH`, `PORT`, `HOST`, `TRUST_PROXY` на Vercel задавать не нужно: файл базы не используется, порт выдаёт Vercel, а доверие прокси включено в `api/index.js`.

5. Нажми **Deploy**.

> Если проект уже был создан на Vercel раньше без переменных окружения: открой **Project → Settings → Environment Variables**, добавь `TURSO_DATABASE_URL` и `TURSO_AUTH_TOKEN`, сохрани, затем зайди в **Deployments → ⋯ → Redeploy**. Изменения env применяются только после нового деплоя.

### Шаг 3. Проверь сайт

1. Открой выданный Vercel адрес (`https://<проект>.vercel.app`).
2. Проверь API: `https://<проект>.vercel.app/api/health` должен вернуть `{"status":"ok"}`.
3. Нажми **«Регистрация»**, создай свой аккаунт и добавь первую операцию.
4. Проверь, что после перезагрузки страницы, выхода и повторного входа данные и сессия сохраняются.
5. Открой, например, `/operations` и обнови страницу — прямой заход на внутренние маршруты работает благодаря rewrites в `vercel.json`.

### Частые вопросы по Vercel + Turso

- **Почему раньше Vercel не работал, а теперь будет?** Раньше в репозитории не было Vercel Function и внешней БД: Vercel раздавал только статику. Теперь добавлены `api/index.js` (Express как функция), `vercel.json` (маршрутизация API и SPA) и слой работы с Turso через `@libsql/client`.
- **Что с демо-режимом?** На Vercel он выключен по умолчанию. Для теста на превью можно добавить `DEMO_MODE=1` в переменные и сделать Redeploy — демо-аккаунт создастся при первом запросе. Для публичного сайта оставляй `DEMO_MODE=0` или не задавай переменную.
- **Как обновлять сайт?** `git push` в `main` — Vercel автоматически пересоберёт проект. Данные в Turso сохранятся.
- **Резервные копии.** Для Turso делай периодические выгрузки/бэкапы средствами Turso (дашборд/CLI) или сохраняй экспорт данных. Для локального файла SQLite используй `npm run backup`.
- **Лимиты бесплатных тарифов** Vercel Hobby и Turso могут меняться. Vercel Hobby предназначен для личных некоммерческих проектов; для коммерческой нагрузки понадобятся платные тарифы.

### Локальная разработка после перехода на Turso

Локально Turso не обязателен: сервер по умолчанию работает с файлом `data/cashflow.sqlite` через тот же libSQL-клиент.

```bash
npm start          # http://localhost:3001, файл data/cashflow.sqlite, демо включено
npm run dev        # frontend :5173 + API :3001
npm test           # 20 API-тестов на in-memory libSQL
npm run test:e2e   # сквозные тесты в Chrome/Edge (сначала npm run build)
```

Чтобы локальный сервер работал с облачной базой Turso, задай перед запуском:

```powershell
# PowerShell
$env:TURSO_DATABASE_URL = "libsql://..."
$env:TURSO_AUTH_TOKEN = "..."
npm start
```

```bash
# Linux / macOS
TURSO_DATABASE_URL="libsql://..." TURSO_AUTH_TOKEN="..." npm start
```

---

## Альтернативы (если Vercel не подходит)

Эти варианты остаются в репозитории и работают с локальным файлом SQLite. Они требуют платный сервер/диск, поэтому для бесплатного деплоя используй вариант выше.

### Render + постоянный диск

Файл [`render.yaml`](render.yaml) создаёт Web Service `cashflow-tracker` (Node, Frankfurt, план `0.5c-512mb`), постоянный диск 1 ГБ в `/var/data` и health-check `/api/health`.

1. Render Dashboard → **New +** → **Blueprint** → репозиторий `Gold-5/cashflow-tracker`.
2. Подтверди создание сервиса и привяжи платёжный способ (постоянный диск недоступен на бесплатном тарифе).
3. После деплоя открой сайт, зарегистрируй аккаунт и проверь `/api/health`.

Render передаёт в сервис `DB_PATH=/var/data/cashflow.sqlite`, `DEMO_MODE=0`, `COOKIE_SECURE=1`, `TRUST_PROXY=1` — сервер использует локальный файл на диске, Turso не нужен.

### VPS + Docker Compose + Caddy

В репозитории есть `Dockerfile`, `docker-compose.yml`, `Caddyfile`, `.env.example` и `scripts/backup-db.mjs`.

```bash
git clone https://github.com/Gold-5/cashflow-tracker.git
cd cashflow-tracker
cp .env.example .env
nano .env                # укажи DOMAIN=finance.example.com и при необходимости DEMO_MODE=1
docker compose up -d --build
curl https://finance.example.com/api/health
```

- Caddy автоматически получает HTTPS-сертификат Let's Encrypt.
- База хранится в volume `cashflow_data` по пути `/data/cashflow.sqlite`.
- Демо-режим по умолчанию выключен (`DEMO_MODE=0`).
- Обновление: `git pull && docker compose up -d --build`.

**Резервная копия на VPS:**

```bash
docker compose exec app npm run backup
mkdir -p backups
docker compose cp app:/data/backups ./backups
```

**Восстановление на VPS:**

```bash
docker compose stop app

docker compose run --rm --no-deps --user root \
  -v "$(pwd)/backups:/restore:ro" app \
  sh -c 'rm -f /data/cashflow.sqlite-wal /data/cashflow.sqlite-shm && cp /restore/cashflow-XXXX.sqlite /data/cashflow.sqlite && chown node:node /data/cashflow.sqlite'

docker compose start app
```

---

## Переменные окружения

| Переменная | По умолчанию | Где используется | Назначение |
| --- | --- | --- | --- |
| `TURSO_DATABASE_URL` | — | Vercel, локально (опционально) | URL базы Turso (`libsql://...`). Если задан на Vercel — обязателен |
| `TURSO_AUTH_TOKEN` | — | Vercel, локально (опционально) | Токен доступа к Turso |
| `DB_PATH` | `data/cashflow.sqlite` | локально, Docker, Render, VPS | Путь к локальному файлу SQLite, если Turso не используется |
| `PORT` | `3001` | локально, Docker, Render, VPS | Порт приложения |
| `HOST` | `0.0.0.0` | локально, Docker, Render, VPS | Интерфейс прослушивания |
| `COOKIE_SECURE` | выкл. (на Vercel — вкл.) | все | `1` — cookie только для HTTPS |
| `TRUST_PROXY` | выкл. (на Vercel — вкл.) | локально, Docker, Render, VPS | `1` — доверять `X-Forwarded-*` от прокси |
| `DEMO_MODE` | вкл. локально; выкл. на Vercel | все | `0` — полностью отключить демо-режим; `1` на Vercel — включить |
| `SEED_DEMO` | вкл. | локально, Docker, Render, VPS | `0` — не создавать демо-аккаунт заранее |
| `DEMO_EMAIL`, `DEMO_PASSWORD` | см. README | все | Переопределить демо-учётные данные |
| `BACKUP_DIR`, `BACKUP_KEEP_DAYS` | `data/backups`, `0` (Docker: `14`) | локальный файл / VPS | Куда и сколько дней хранить резервные копии `npm run backup` |

---

## Чек-лист после публикации на Vercel

- [ ] `https://<проект>.vercel.app/api/health` возвращает `{"status":"ok"}`.
- [ ] На странице входа нет демо-кнопки (если `DEMO_MODE` не равен `1`).
- [ ] Регистрация создаёт аккаунт, письмо с подтверждением не требуется.
- [ ] Операции, счета, долги и настройки сохраняются после перезагрузки и повторного входа.
- [ ] Прямое открытие `/operations`, `/debts` и других внутренних страниц не даёт 404.
- [ ] `TURSO_DATABASE_URL` и `TURSO_AUTH_TOKEN` не попали в Git и не видны в коде фронтенда.
- [ ] Настроены резервные копии данных Turso.
- [ ] Пароль от аккаунта — уникальный и надёжный.
