import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';
import { DEMO_EMAIL, DEMO_PASSWORD, seedDemo } from '../server/seed.js';

let appPromise = null;

async function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const url = process.env.TURSO_DATABASE_URL;
      if (!url) throw new Error('Не задана переменная окружения TURSO_DATABASE_URL');

      const db = await openDb({ url, authToken: process.env.TURSO_AUTH_TOKEN });
      const demoEnabled = process.env.DEMO_MODE === '1';
      const demoEmail = (process.env.DEMO_EMAIL || DEMO_EMAIL).toLowerCase();
      const demoPassword = process.env.DEMO_PASSWORD || DEMO_PASSWORD;

      if (demoEnabled) {
        try {
          await seedDemo(db, { email: demoEmail, password: demoPassword });
        } catch (error) {
          console.error('[vercel] Не удалось подготовить демо-аккаунт:', error?.message || error);
        }
      }

      return createApp(db, {
        secureCookies: process.env.COOKIE_SECURE !== '0',
        trustProxy: true,
        demoEnabled,
        demoEmail,
        demoPassword,
      });
    })().catch((error) => {
      appPromise = null;
      throw error;
    });
  }
  return appPromise;
}

/**
 * Единая Vercel Function для всего API (/api/*).
 * В тёплом инстансе приложение и подключение к Turso переиспользуются между запросами.
 */
export default async function handler(req, res) {
  try {
    const app = await getApp();
    return app(req, res);
  } catch (error) {
    console.error('[vercel] Ошибка инициализации приложения:', error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ message: 'Сервер временно недоступен. Проверьте настройки базы данных.' }));
    }
    return undefined;
  }
}
