import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { localDate, makeClient, monthStr, register, startTestServer } from './helpers.js';

let ctx;

beforeEach(async () => {
  ctx = await startTestServer();
});

afterEach(async () => {
  await ctx.close();
});

async function createEntry(client, payload) {
  const response = await client.post('/api/transactions', payload);
  assert.equal(response.status, 201, JSON.stringify(response.data));
  return response.data.transaction;
}

describe('Обзор и аналитика', () => {
  test('сводка за выбранный месяц, сравнение с прошлым и график за 6 месяцев', async () => {
    const client = makeClient(ctx.baseUrl);
    await register(client);
    const [card] = (await client.get('/api/accounts')).data.accounts;

    const empty = await client.get('/api/dashboard');
    assert.equal(empty.status, 200);
    assert.equal(empty.data.summary.totalBalance, 0);
    assert.equal(empty.data.summary.income, 0);
    assert.equal(empty.data.summary.expense, 0);
    assert.equal(empty.data.summary.budget, null);
    assert.equal(empty.data.series.length, 6);
    assert.equal(empty.data.expensesByCategory.length, 0);
    assert.equal(empty.data.debts.remainingAmount, 0);
    assert.equal(empty.data.debts.top.length, 0);

    const month = monthStr(0);
    const previousMonth = monthStr(-1);
    const savings = (await client.post('/api/accounts', { name: 'Вклад', type: 'savings' })).data.account;

    await createEntry(client, { type: 'income', amount: 10_000_000, category: 'salary', note: 'Аванс', accountId: card.id, date: localDate(0, 1) });
    await createEntry(client, { type: 'expense', amount: 4_000_000, category: 'groceries', note: 'Продукты', accountId: card.id, date: localDate(0, 2) });
    await createEntry(client, { type: 'transfer', amount: 1_000_000, note: 'Себе на вклад', accountId: card.id, toAccountId: savings.id, date: localDate(0, 3) });
    await createEntry(client, { type: 'income', amount: 8_000_000, category: 'salary', note: 'Зарплата', accountId: card.id, date: localDate(-1, 15) });
    await createEntry(client, { type: 'expense', amount: 9_000_000, category: 'housing', note: 'Аренда', accountId: card.id, date: localDate(-1, 15) });

    const profile = await client.patch('/api/profile', { monthlyBudget: 5_000_000 });
    assert.equal(profile.status, 200);

    const dashboard = await client.get(`/api/dashboard?month=${month}`);
    assert.equal(dashboard.status, 200);
    const data = dashboard.data;
    assert.equal(data.month, month);
    assert.equal(data.summary.income, 10_000_000);
    assert.equal(data.summary.expense, 4_000_000);
    assert.equal(data.summary.net, 6_000_000);
    assert.equal(data.summary.prevIncome, 8_000_000);
    assert.equal(data.summary.prevExpense, 9_000_000);
    assert.equal(data.summary.budget, 5_000_000);
    // Доходы 8 + 10, расходы 9 + 4; переводы не влияют на общий баланс.
    assert.equal(data.summary.totalBalance, 5_000_000);
    assert.equal(data.accounts.length, 2);
    assert.deepEqual(data.series[data.series.length - 1], { month, income: 10_000_000, expense: 4_000_000 });
    assert.deepEqual(data.series[data.series.length - 2], { month: previousMonth, income: 8_000_000, expense: 9_000_000 });
    assert.equal(data.expensesByCategory.length, 1);
    assert.equal(data.expensesByCategory[0].category, 'groceries');
    assert.equal(data.expensesByCategory[0].label, 'Продукты');
    assert.equal(data.expensesByCategory[0].amount, 4_000_000);
    assert.equal(data.expensesByCategory[0].share, 100);
    assert.equal(data.recentTransactions.length, 5);
    assert.equal(data.recentTransactions[0].note, 'Себе на вклад');

    const past = await client.get(`/api/dashboard?month=${previousMonth}`);
    assert.equal(past.status, 200);
    assert.equal(past.data.summary.income, 8_000_000);
    assert.equal(past.data.summary.expense, 9_000_000);
    assert.equal(past.data.expensesByCategory[0].category, 'housing');
    assert.equal(past.data.series[past.data.series.length - 1].month, previousMonth);

    assert.equal((await client.get('/api/dashboard?month=2026-13')).status, 400);
    assert.equal((await client.get('/api/dashboard?month=bad')).status, 400);
  });

  test('аналитика за 6 и 12 месяцев: итоги, категории, крупнейшие расходы', async () => {
    const client = makeClient(ctx.baseUrl);
    await register(client);
    const [card] = (await client.get('/api/accounts')).data.accounts;
    const savings = (await client.post('/api/accounts', { name: 'Копилка', type: 'savings' })).data.account;

    const empty = await client.get('/api/analytics');
    assert.equal(empty.status, 200);
    assert.equal(empty.data.range, 6);
    assert.equal(empty.data.series.length, 6);
    assert.equal(empty.data.totals.income, 0);
    assert.equal(empty.data.totals.expense, 0);
    assert.equal(empty.data.totals.savingsRate, null);
    assert.equal(empty.data.expensesByCategory.length, 0);
    assert.equal(empty.data.largestExpenses.length, 0);

    await createEntry(client, { type: 'income', amount: 10_000_000, category: 'salary', note: 'Зарплата', accountId: card.id, date: localDate(-5, 5) });
    await createEntry(client, { type: 'income', amount: 2_000_000, category: 'freelance', note: 'Проект', accountId: card.id, date: localDate(-2, 10) });
    await createEntry(client, { type: 'expense', amount: 4_000_000, category: 'housing', note: 'Аренда', accountId: card.id, date: localDate(-5, 3) });
    await createEntry(client, { type: 'expense', amount: 6_000_000, category: 'travel', note: 'Отпуск', accountId: card.id, date: localDate(-2, 12) });
    await createEntry(client, { type: 'expense', amount: 1_000_000, category: 'groceries', note: 'Продукты', accountId: card.id, date: localDate(0, 2) });
    await createEntry(client, { type: 'transfer', amount: 500_000, note: 'Перевод', accountId: card.id, toAccountId: savings.id, date: localDate(0, 2) });

    const analytics = await client.get('/api/analytics?months=6');
    assert.equal(analytics.status, 200);
    assert.equal(analytics.data.range, 6);
    assert.equal(analytics.data.series.length, 6);
    assert.equal(analytics.data.totals.income, 12_000_000);
    assert.equal(analytics.data.totals.expense, 11_000_000);
    assert.equal(analytics.data.totals.net, 1_000_000);
    assert.equal(analytics.data.totals.avgIncome, 2_000_000);
    assert.equal(analytics.data.totals.avgExpense, 1_833_333);
    assert.ok(Math.abs(analytics.data.totals.savingsRate - 100 / 12) < 0.001);
    assert.equal(analytics.data.expensesByCategory.length, 3);
    assert.equal(analytics.data.expensesByCategory[0].category, 'travel');
    assert.equal(analytics.data.expensesByCategory[0].amount, 6_000_000);
    assert.ok(Math.abs(analytics.data.expensesByCategory[0].share - (6 / 11) * 100) < 0.001);
    assert.equal(analytics.data.largestExpenses.length, 3);
    assert.equal(analytics.data.largestExpenses[0].amount, 6_000_000);
    assert.equal(analytics.data.largestExpenses[0].note, 'Отпуск');
    assert.equal(analytics.data.incomeByCategory[0].category, 'salary');
    assert.ok(Math.abs(analytics.data.incomeByCategory[0].share - (10 / 12) * 100) < 0.001);

    const year = await client.get('/api/analytics?months=12');
    assert.equal(year.status, 200);
    assert.equal(year.data.series.length, 12);
    assert.equal(year.data.totals.income, 12_000_000);
    assert.equal(year.data.totals.avgIncome, 1_000_000);
    assert.equal((await client.get('/api/analytics?months=7')).status, 400);
  });
});
