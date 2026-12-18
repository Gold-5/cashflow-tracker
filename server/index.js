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

const db = openDb(dbPath);
if (process.env.SEED_DEMO !== '0') {
  const demoEmail = (process.env.DEMO_EMAIL || DEMO_EMAIL).toLowerCase();
  const demoPassword = process.env.DEMO_PASSWORD || DEMO_PASSWORD;
  const created = seedDemo(db, { email: demoEmail, password: demoPassword });
  if (created) console.log(`Демо-аккаунт создан: ${demoEmail} / ${demoPassword}`);
}

const app = createApp(db, {
  staticDir: fs.existsSync(path.join(staticDir, 'index.html')) ? staticDir : null,
});

const server = app.listen(port, host, () => {
  console.log(`CashFlow Tracker API запущен: http://localhost:${port}`);
  if (fs.existsSync(path.join(staticDir, 'index.html'))) {
    console.log(`Сайт доступен: http://localhost:${port}`);
  } else {
    console.log('Production-сборка не найдена. Для разработки откройте http://localhost:5173');
  }
});

function shutdown() {
  server.close(() => {
    try {
      db.close();
    } catch {
      // База уже закрыта.
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
