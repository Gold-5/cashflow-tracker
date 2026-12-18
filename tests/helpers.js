import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';

export async function startTestServer(options = {}) {
  const db = await openDb(':memory:');
  const app = createApp(db, { rateLimit: false, csp: false, ...options });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const context = {
    db,
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    async close() {
      await new Promise((resolve) => context.server.close(resolve));
      await context.db.close();
    },
  };
  return context;
}

export function makeClient(baseUrl) {
  let cookie = '';

  async function call(method, pathName, body, options = {}) {
    const headers = { ...(options.headers ?? {}) };
    if (cookie) headers.Cookie = cookie;
    let payload;
    if (options.raw !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = options.raw;
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const response = await fetch(baseUrl + pathName, { method, headers, body: payload });
    const setCookies = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);
    for (const cookieHeader of setCookies) {
      const pair = cookieHeader.split(';')[0];
      if (pair.startsWith('cft_session=')) {
        const value = pair.slice('cft_session='.length);
        cookie = value ? pair : '';
      }
    }
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    return { status: response.status, data, headers: response.headers, setCookies, cookie };
  }

  return {
    call,
    get: (pathName, options) => call('GET', pathName, undefined, options),
    post: (pathName, body, options) => call('POST', pathName, body, options),
    patch: (pathName, body, options) => call('PATCH', pathName, body, options),
    del: (pathName, body, options) => call('DELETE', pathName, body, options),
    getCookie: () => cookie,
  };
}

export async function register(client, overrides = {}) {
  const payload = { name: 'Анна', email: 'anna@example.com', password: 'password123', ...overrides };
  const response = await client.post('/api/auth/register', payload);
  assert.equal(response.status, 201, JSON.stringify(response.data));
  return response.data.user;
}

const pad = (value) => String(value).padStart(2, '0');

/** Дата внутри месяца со смещением относительно текущего (day ограничивается длиной месяца). */
export function localDate(offsetMonths = 0, day = 10) {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + offsetMonths, 1);
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const result = new Date(first.getFullYear(), first.getMonth(), Math.min(day, lastDay));
  return `${result.getFullYear()}-${pad(result.getMonth() + 1)}-${pad(result.getDate())}`;
}

export function monthStr(offsetMonths = 0) {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth() + offsetMonths, 1);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}
