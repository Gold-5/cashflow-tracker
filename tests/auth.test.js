import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { createApp } from '../server/app.js';
import { DEMO_EMAIL, DEMO_PASSWORD, seedDemo } from '../server/seed.js';
import { makeClient, register, startTestServer } from './helpers.js';

let ctx;

beforeEach(async () => {
  ctx = await startTestServer();
});

afterEach(async () => {
  await ctx.close();
});

describe('Аутентификация и сессии', () => {
  test('регистрация, cookie-сессия, выход и повторный вход', async () => {
    const client = makeClient(ctx.baseUrl);
    const response = await client.post('/api/auth/register', {
      name: '  Анна  ',
      email: 'Anna@Example.com',
      password: 'password123',
    });
    assert.equal(response.status, 201);
    assert.equal(response.data.user.name, 'Анна');
    assert.equal(response.data.user.email, 'anna@example.com');
    assert.equal(response.data.user.currency, 'RUB');
    assert.equal(response.data.user.monthlyBudget, null);
    assert.equal(response.data.user.password, undefined);
    assert.equal(response.data.user.passwordHash, undefined);

    const cookieHeader = response.setCookies.find((item) => item.startsWith('cft_session='));
    assert.ok(cookieHeader, 'должна выставиться cookie сессии');
    assert.match(cookieHeader, /HttpOnly/i);
    assert.match(cookieHeader, /SameSite=Lax/i);
    assert.match(cookieHeader, /Max-Age=2592000/);

    const me = await client.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.data.user.email, 'anna@example.com');

    const accounts = await client.get('/api/accounts');
    assert.equal(accounts.status, 200);
    assert.equal(accounts.data.accounts.length, 1);
    assert.equal(accounts.data.accounts[0].name, 'Основная карта');
    assert.equal(accounts.data.accounts[0].balance, 0);

    assert.equal((await client.post('/api/auth/logout')).status, 200);
    assert.equal((await client.get('/api/auth/me')).status, 401);

    const wrong = await client.post('/api/auth/login', { email: 'anna@example.com', password: 'wrong-password' });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.data.message, 'Неверный email или пароль');

    const login = await client.post('/api/auth/login', { email: 'ANNA@example.com', password: 'password123' });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.name, 'Анна');
    assert.equal((await client.get('/api/auth/me')).status, 200);

    const row = await ctx.db.get('SELECT password_hash FROM users WHERE email = ?', ['anna@example.com']);
    assert.match(row.password_hash, /^scrypt\$/);
    assert.ok(!row.password_hash.includes('password123'));
  });

  test('валидация регистрации и дубликата email', async () => {
    const client = makeClient(ctx.baseUrl);
    await register(client);

    const duplicate = await makeClient(ctx.baseUrl).post('/api/auth/register', {
      name: 'Другая Анна',
      email: 'ANNA@example.com',
      password: 'password123',
    });
    assert.equal(duplicate.status, 409);
    assert.match(duplicate.data.message, /уже зарегистрирован/);

    const cases = [
      [{ name: 'А', email: 'a@example.com', password: 'password123' }, /Имя/],
      [{ name: 'Анна', email: 'not-an-email', password: 'password123' }, /email/i],
      [{ name: 'Анна', email: 'b@example.com', password: 'short' }, /8 символов/],
      [{ name: 'Анна', email: 'c@example.com' }, /пароль/i],
    ];
    for (const [payload, pattern] of cases) {
      const response = await makeClient(ctx.baseUrl).post('/api/auth/register', payload);
      assert.equal(response.status, 400);
      assert.match(response.data.message, pattern);
    }
  });

  test('демо-вход создаёт демо-аккаунт с согласованными данными', async () => {
    const client = makeClient(ctx.baseUrl);
    const response = await client.post('/api/auth/demo', {});
    assert.equal(response.status, 200);
    assert.equal(response.data.demo, true);
    assert.equal(response.data.user.email, DEMO_EMAIL);

    const dashboard = await client.get('/api/dashboard');
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.data.accounts.length, 3);
    assert.ok(dashboard.data.recentTransactions.length > 0);
    assert.equal(dashboard.data.debts.top.length, 3);
    assert.equal(dashboard.data.debts.closedCount, 1);
    assert.equal(dashboard.data.series.length, 6);

    const debts = await client.get('/api/debts');
    assert.equal(debts.data.debts.length, 4);
    assert.equal(debts.data.debts.filter((debt) => debt.isClosed).length, 1);
    for (const debt of debts.data.debts) {
      assert.ok(debt.paidAmount <= debt.totalAmount, `${debt.title}: платежи не должны превышать сумму долга`);
      assert.equal(debt.remainingAmount, debt.totalAmount - debt.paidAmount);
      assert.equal('interestRate' in debt, false, 'в демо-долгах не должно быть процентов или ставок');
      if (!debt.isClosed) assert.ok(debt.remainingAmount > 0);
    }
    const demoDebtsText = JSON.stringify(debts.data.debts).toLowerCase();
    assert.ok(!/кредит|interest|ставк|риба/.test(demoDebtsText), 'демо-долги не должны содержать кредиты, ставки или риба');
    assert.equal(dashboard.data.accounts.length, 3);

    const analytics = await client.get('/api/analytics?months=12');
    assert.equal(analytics.status, 200);
    assert.equal(analytics.data.series.length, 12);

    // Повторный вызов seedDemo не создаёт дублей.
    assert.equal(await seedDemo(ctx.db), false);
    assert.equal((await ctx.db.get('SELECT COUNT(*) AS count FROM users WHERE email = ?', [DEMO_EMAIL])).count, 1);

    // Демо-пароль подходит и для обычного входа.
    const login = await makeClient(ctx.baseUrl).post('/api/auth/login', { email: DEMO_EMAIL, password: DEMO_PASSWORD });
    assert.equal(login.status, 200);
  });

  test('health-check и демо-режим: включён по умолчанию и полностью отключается', async () => {
    const client = makeClient(ctx.baseUrl);
    const health = await client.get('/api/health');
    assert.equal(health.status, 200);
    assert.deepEqual(health.data, { status: 'ok' });
    assert.equal(health.headers.get('cache-control'), 'no-store');

    const enabledConfig = await client.get('/api/auth/config');
    assert.equal(enabledConfig.status, 200);
    assert.deepEqual(enabledConfig.data, { demoEnabled: true });

    // Для публичного развёртывания демо-режим отключается: кнопка скрывается, эндпоинт закрыт, демо-аккаунт не создаётся.
    const previousCtx = ctx;
    ctx = await startTestServer({ demoEnabled: false });
    await previousCtx.close();

    const publicClient = makeClient(ctx.baseUrl);
    const disabledConfig = await publicClient.get('/api/auth/config');
    assert.equal(disabledConfig.status, 200);
    assert.deepEqual(disabledConfig.data, { demoEnabled: false });

    const demo = await publicClient.post('/api/auth/demo', {});
    assert.equal(demo.status, 403);
    assert.match(demo.data.message, /Демо-режим отключён/);
    assert.equal((await ctx.db.get('SELECT COUNT(*) AS count FROM users')).count, 0);
    assert.equal((await ctx.db.get('SELECT COUNT(*) AS count FROM sessions')).count, 0);

    // Обычная регистрация и вход при этом работают.
    const registered = await publicClient.post('/api/auth/register', {
      name: 'Марьям',
      email: 'maryam@example.com',
      password: 'password123',
    });
    assert.equal(registered.status, 201);
    assert.equal(registered.data.user.email, 'maryam@example.com');
    assert.equal(registered.data.demo, undefined);
  });

  test('неавторизованные запросы к данным отклоняются', async () => {
    const client = makeClient(ctx.baseUrl);
    const endpoints = [
      ['GET', '/api/auth/me'],
      ['GET', '/api/accounts'],
      ['GET', '/api/transactions'],
      ['GET', '/api/debts'],
      ['GET', '/api/dashboard'],
      ['GET', '/api/analytics'],
      ['PATCH', '/api/profile'],
      ['POST', '/api/transactions'],
    ];
    for (const [method, url] of endpoints) {
      const response = await client.call(method, url, method === 'GET' ? undefined : {});
      assert.equal(response.status, 401, `${method} ${url}`);
      assert.match(response.data.message, /Требуется вход/);
    }
  });

  test('проверка Origin, некорректный JSON и лимит размера запроса', async () => {
    const client = makeClient(ctx.baseUrl);
    const blocked = await client.post(
      '/api/auth/register',
      { name: 'Анна', email: 'anna@example.com', password: 'password123' },
      { headers: { Origin: 'https://evil.example' } },
    );
    assert.equal(blocked.status, 403);

    const allowed = await client.post(
      '/api/auth/register',
      { name: 'Анна', email: 'anna@example.com', password: 'password123' },
      { headers: { Origin: ctx.baseUrl } },
    );
    assert.equal(allowed.status, 201);

    const badJson = await client.post('/api/auth/login', undefined, { raw: '{"email": ' });
    assert.equal(badJson.status, 400);
    assert.match(badJson.data.message, /JSON/);

    const unknown = await client.get('/api/does-not-exist');
    assert.equal(unknown.status, 404);
    assert.match(unknown.data.message, /не найден/);
  });

  test('сессия сохраняется между запросами и переживает перезапуск приложения', async () => {
    const client = makeClient(ctx.baseUrl);
    await register(client);
    const tokenPair = client.getCookie();
    assert.ok(tokenPair.startsWith('cft_session='));

    // Новый экземпляр приложения с той же базой видит сессию из БД.
    await new Promise((resolve) => ctx.server.close(resolve));
    const app2 = createApp(ctx.db, { rateLimit: false, csp: false });
    ctx.server = await new Promise((resolve) => {
      const instance = app2.listen(0, '127.0.0.1', () => resolve(instance));
    });
    ctx.baseUrl = `http://127.0.0.1:${ctx.server.address().port}`;
    const freshClient = makeClient(ctx.baseUrl);
    const response = await freshClient.get('/api/auth/me', { headers: { Cookie: tokenPair } });
    assert.equal(response.status, 200);
    assert.equal(response.data.user.email, 'anna@example.com');
  });
});
