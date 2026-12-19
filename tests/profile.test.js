import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { localDate, makeClient, register, startTestServer } from './helpers.js';

let ctx;

beforeEach(async () => {
  ctx = await startTestServer();
});

afterEach(async () => {
  await ctx.close();
});

describe('Настройки, безопасность и удаление аккаунта', () => {
  test('профиль: имя, валюта, бюджет и валидация', async () => {
    const client = makeClient(ctx.baseUrl);
    await register(client);

    const ok = await client.patch('/api/profile', { name: 'Анна Петрова', currency: 'USD', monthlyBudget: 250000 });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.user.name, 'Анна Петрова');
    assert.equal(ok.data.user.currency, 'USD');
    assert.equal(ok.data.user.monthlyBudget, 250000);

    const cleared = await client.patch('/api/profile', { monthlyBudget: null });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.user.monthlyBudget, null);
    assert.equal(cleared.data.user.currency, 'USD');
    assert.equal((await client.get('/api/auth/me')).data.user.name, 'Анна Петрова');

    const cases = [
      [{ name: 'А' }, /Имя/],
      [{ currency: 'XYZ' }, /валюту/],
      [{ monthlyBudget: 0 }, /больше нуля/],
      [{ monthlyBudget: -100 }, /отрицательн/],
      [{ monthlyBudget: 10.5 }, /числом/],
    ];
    for (const [payload, pattern] of cases) {
      const response = await client.patch('/api/profile', payload);
      assert.equal(response.status, 400, JSON.stringify(payload));
      assert.match(response.data.message, pattern);
    }
  });

  test('смена пароля завершает сессии на других устройствах', async () => {
    const first = makeClient(ctx.baseUrl);
    await register(first);
    const second = makeClient(ctx.baseUrl);
    assert.equal((await second.post('/api/auth/login', { email: 'anna@example.com', password: 'password123' })).status, 200);
    assert.equal((await second.get('/api/auth/me')).status, 200);

    const wrongCurrent = await first.post('/api/profile/password', {
      currentPassword: 'wrong-password',
      newPassword: 'newpassword123',
    });
    assert.equal(wrongCurrent.status, 400);
    assert.match(wrongCurrent.data.message, /Текущий пароль/);

    const tooShort = await first.post('/api/profile/password', {
      currentPassword: 'password123',
      newPassword: 'short',
    });
    assert.equal(tooShort.status, 400);
    assert.match(tooShort.data.message, /8 символов/);

    const same = await first.post('/api/profile/password', {
      currentPassword: 'password123',
      newPassword: 'password123',
    });
    assert.equal(same.status, 400);
    assert.match(same.data.message, /отличаться/);

    const changed = await first.post('/api/profile/password', {
      currentPassword: 'password123',
      newPassword: 'newpassword123',
    });
    assert.equal(changed.status, 200);
    assert.match(changed.data.message, /Пароль изменён/);

    // Текущая сессия остаётся, вторая — завершается.
    assert.equal((await first.get('/api/auth/me')).status, 200);
    assert.equal((await second.get('/api/auth/me')).status, 401);

    // Старый пароль больше не подходит, новый — подходит.
    const oldLogin = await makeClient(ctx.baseUrl).post('/api/auth/login', { email: 'anna@example.com', password: 'password123' });
    assert.equal(oldLogin.status, 401);
    const newLogin = await makeClient(ctx.baseUrl).post('/api/auth/login', { email: 'anna@example.com', password: 'newpassword123' });
    assert.equal(newLogin.status, 200);
  });

  test('удаление аккаунта требует пароль и очищает все данные пользователя', async () => {
    const client = makeClient(ctx.baseUrl);
    const user = await register(client);
    const card = (await client.get('/api/accounts')).data.accounts[0];
    assert.equal((await client.post('/api/transactions', {
      type: 'income', amount: 9_000_000, category: 'salary', accountId: card.id, date: localDate(0, 5),
    })).status, 201);
    const debt = (await client.post('/api/debts', { title: 'Долг', totalAmount: 1_000_000 })).data.debt;
    assert.equal((await client.post(`/api/debts/${debt.id}/payments`, { amount: 250_000 })).status, 201);
    assert.equal((await client.patch('/api/work/settings', { hourlyRate: 50000 })).status, 200);
    assert.equal((await client.post('/api/work/entries', { date: localDate(0, 2), minutes: 480 })).status, 201);

    const other = makeClient(ctx.baseUrl);
    await register(other, { name: 'Борис', email: 'boris@example.com' });
    assert.equal((await other.post('/api/transactions', {
      type: 'expense', amount: 5000, category: 'other', accountId: (await other.get('/api/accounts')).data.accounts[0].id, date: localDate(0, 2),
    })).status, 201);

    const wrong = await client.del('/api/profile', { password: 'wrong-password' });
    assert.equal(wrong.status, 400);
    assert.equal((await client.get('/api/auth/me')).status, 200);

    const removed = await client.del('/api/profile', { password: 'password123' });
    assert.equal(removed.status, 200);
    assert.equal((await client.get('/api/auth/me')).status, 401);
    assert.equal((await client.post('/api/auth/login', { email: 'anna@example.com', password: 'password123' })).status, 401);

    const countFor = async (table) => (await ctx.db.get(`SELECT COUNT(*) AS count FROM ${table} WHERE user_id = ?`, [user.id])).count;
    assert.equal(await countFor('accounts'), 0);
    assert.equal(await countFor('transactions'), 0);
    assert.equal(await countFor('debts'), 0);
    assert.equal(await countFor('debt_payments'), 0);
    assert.equal(await countFor('work_entries'), 0);
    assert.equal(await countFor('work_settings'), 0);
    assert.equal(await countFor('sessions'), 0);

    // Данные другого пользователя не затронуты.
    const borisSession = await other.get('/api/auth/me');
    assert.equal(borisSession.status, 200);
    assert.equal((await other.get('/api/transactions')).data.total, 1);
  });
});
