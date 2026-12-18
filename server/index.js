import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { DEMO_EMAIL, DEMO_PASSWORD, seedDemo } from './seed.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || '0.0.0.0';
const dbPath = process.env.DB_PATH || path.join(rootDir, 'data', 'cashflow.sqlite');
const staticDir = path.join(rootDir, 'dist');
const hasBuild = fs.existsSync(path.join(staticDir, 'index.html'));

const demoEnabled = process.env.DEMO_MODE !== '0';
const demoEmail = (process.env.DEMO_EMAIL || DEMO_EMAIL).toLowerCase();
const demoPassword = process.env.DEMO_PASSWORD || DEMO_PASSWORD;

// Если задан TURSO_DATABASE_URL, локальный сервер тоже работает с Turso; иначе — с файлом SQLite.
const tursoUrl = (process.env.TURSO_DATABASE_URL || '').trim();
const useTurso = tursoUrl.length > 0;
const db = useTurso
  ? await openDb({ url: tursoUrl, authToken: process.env.TURSO_AUTH_TOKEN || undefined })
  : await openDb(dbPath);
console.log(useTurso ? 'База данных: Turso (TURSO_DATABASE_URL)' : `База данных: ${dbPath}`);

if (!demoEnabled) {
  console.log('Демо-режим отключён (DEMO_MODE=0): демо-аккаунт не создаётся, кнопка демо-входа скрыта.');
} else if (process.env.SEED_DEMO !== '0') {
  const created = await seedDemo(db, { email: demoEmail, password: demoPassword });
  if (created) console.log(`Демо-аккаунт создан: ${demoEmail} / ${demoPassword}`);
}

const app = createApp(db, {
  staticDir: hasBuild ? staticDir : null,
  csp: hasBuild || process.env.NODE_ENV === 'production',
  demoEnabled,
  demoEmail,
  demoPassword,
});

const server = app.listen(port, host, () => {
  console.log(`CashFlow Tracker API запущен: http://localhost:${port}`);
  if (hasBuild) {
    console.log(`Сайт доступен: http://localhost:${port}`);
  } else {
    console.log('Production-сборка не найдена. Для разработки откройте http://localhost:5173');
  }
});

function shutdown() {
  server.close(async () => {
    try {
      await db.close();
    } catch {
      // База уже закрыта.
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
