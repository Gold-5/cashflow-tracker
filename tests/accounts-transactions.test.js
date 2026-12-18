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

async function createEntry(client, payload) {
  const response = await client.post('/api/transactions', payload);
  assert.equal(response.status, 201, JSON.stringify(response.data));
  return response.data.transaction;
}

describe('Счета и операции', () => {
  test('балансы счетов пересчитываются по доходам, расходам и переводам', async () => {
    const client = makeClient(ctx.baseUrl);
    await register(client);
    const accounts = (await client.get('/api/accounts')).data.accounts;
    const cardId = accounts[0].id;

    const cash = await client.post('/api/accounts', { name: 'Наличные', type: 'cash', color: '#D98B2B', initialBalance: 500000 });
    assert.equal(cash.status, 201);
    assert.equal(cash.data.account.balance, 500000);
    assert.equal(cash.data.account.color, '#d98b2b');
    const cashId = cash.data.account.id;

    const expense = await createEntry(client, {
      type: 'expense', amount: 2_500_000, category: 'groceries', note: 'Продукты', accountId: cardId, date: localDate(0, 5),
    });
    const transfer = await createEntry(client, {
      type: 'transfer', amount: 1_000_000, note: 'Снятие наличных', accountId: cardId, toAccountId: cashId, date: localDate(0, 6),
    });
    assert.equal(transfer.category, null);
    assert.equal(transfer.accountName, 'Основная карта');
    assert.equal(transfer.toAccountName, 'Наличные');
    await createEntry(client, {
      type: 'income', amount: 10_000_000, category: 'salary', note: 'Зарплата', accountId: cardId, date: localDate(0, 7),
    });

    let state = (await client.get('/api/accounts')).data;
    assert.equal(state.accounts.find((a) => a.id === cardId).balance, 6_500_000);
    assert.equal(state.accounts.find((a) => a.id === cashId).balance, 1_500_000);
    assert.equal(state.totalBalance, 8_000_000);
    assert.equal(state.accounts.find((a) => a.id === cardId).operationsCount, 3);

    // Исправление расхода на доход автоматически меняет баланс.
    const patched = await client.patch(`/api/transactions/${expense.id}`, {
      type: 'income', amount: 3_000_000, category: 'freelance', note: 'Оплата проекта', accountId: cardId, date: localDate(0, 5),
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.data.transaction.category, 'freelance');

    state = (await client.get('/api/accounts')).data;
    assert.equal(state.accounts.find((a) => a.id === cardId).balance, 12_000_000);
    assert.equal(state.totalBalance, 13_500_000);

    // Удаление перевода возвращает исходные балансы.
    assert.equal((await client.del(`/api/transactions/${transfer.id}`)).status, 200);
    state = (await client.get('/api/accounts')).data;
    assert.equal(state.accounts.find((a) => a.id === cardId).balance, 13_000_000);
    assert.equal(state.accounts.find((a) => a.id === cashId).balance, 500_000);

    // Перевод можно отредактировать: меняются счёт-получатель и сумма.
    const newTransfer = await createEntry(client, {
      type: 'transfer', amount: 1_000_000, accountId: cardId, toAccountId: cashId, date: localDate(0, 6),
    });
    const moved = await client.patch(`/api/transactions/${newTransfer.id}`, {
      type: 'transfer', amount: 2_000_000, accountId: cashId, toAccountId: cardId, date: localDate(0, 6), note: 'Возврат',
    });
    assert.equal(moved.status, 200);
    assert.equal(moved.data.transaction.accountId, cashId);
    assert.equal(moved.data.transaction.toAccountId, cardId);
    assert.equal(moved.data.transaction.category, null);
    state = (await client.get('/api/accounts')).data;
    assert.equal(state.totalBalance, 13_500_000);
    assert.equal(state.accounts.find((a) => a.id === cashId).balance, -1_500_000);
    assert.equal(state.accounts.find((a) => a.id === cardId).balance, 15_000_000);
  });

  test('валидация операций: суммы, даты, категории, счета и переводы', async () => {
    const client = makeClient(ctx.baseUrl);
    await register(client);
    const [card] = (await client.get('/api/accounts')).data.accounts;
    const second = (await client.post('/api/accounts', { name: 'Второй счёт', type: 'card', initialBalance: 0 })).data.account;

    const badPayloads = [
      [{ type: 'expense', amount: 100.5, category: 'groceries', accountId: card.id, date: localDate() }, /Сумма/],
      [{ type: 'expense', amount: 0, category: 'groceries', accountId: card.id, date: localDate() }, /больше нуля/],
      [{ type: 'expense', amount: -500, category: 'groceries', accountId: card.id, date: localDate() }, /отрицательн/],
      [{ type: 'expense', amount: 10 ** 15, category: 'groceries', accountId: card.id, date: localDate() }, /Слишком большая/],
      [{ type: 'expense', amount: '10000', category: 'groceries', accountId: card.id, date: localDate() }, /должно быть числом/],
      [{ type: 'expense', amount: 10000, category: 'unknown', accountId: card.id, date: localDate() }, /категорию/],
      [{ type: 'expense', amount: 10000, category: 'salary', accountId: card.id, date: localDate() }, /категорию/],
      [{ type: 'expense', amount: 10000, category: 'groceries', accountId: card.id, date: '2026-02-30' }, /дат/i],
      [{ type: 'expense', amount: 10000, category: 'groceries', accountId: 99999, date: localDate() }, /Счёт не найден/],
      [{ type: 'unknown', amount: 10000, category: 'groceries', accountId: card.id, date: localDate() }, /тип/],
      [{ type: 'transfer', amount: 10000, accountId: card.id, toAccountId: card.id, date: localDate() }, /отличаться/],
      [{ type: 'transfer', amount: 10000, accountId: card.id, date: localDate() }, /счёт, на который/],
      [{ type: 'expense', amount: 10000, category: 'groceries', accountId: card.id, date: localDate(), note: 'х'.repeat(201) }, /200/],
    ];
    for (const [payload, pattern] of badPayloads) {
      const response = await client.post('/api/transactions', payload);
      assert.equal(response.status, 400, JSON.stringify(payload));
      assert.match(response.data.message, pattern);
    }

    const valid = await createEntry(client, {
      type: 'transfer', amount: 10000, accountId: card.id, toAccountId: second.id, date: localDate(),
    });

    // Некорректное изменение не должно менять операцию.
    const badPatch = await client.patch(`/api/transactions/${valid.id}`, {
      type: 'income', amount: 10000, category: 'groceries', accountId: card.id, date: localDate(),
    });
    assert.equal(badPatch.status, 400);
    const unchanged = (await client.get('/api/transactions')).data.items[0];
    assert.equal(unchanged.type, 'transfer');
    assert.equal(unchanged.amount, 10000);

    // Смена типа на доход без корректной категории тоже отклоняется.
    const missingCategory = await client.patch(`/api/transactions/${valid.id}`, { type: 'income' });
    assert.equal(missingCategory.status, 400);
    assert.match(missingCategory.data.message, /категорию/);

    // Смена типа на доход с категорией работает.
    const toIncome = await client.patch(`/api/transactions/${valid.id}`, { type: 'income', category: 'cashback' });
    assert.equal(toIncome.status, 200);
    assert.equal(toIncome.data.transaction.type, 'income');
    assert.equal(toIncome.data.transaction.toAccountId, null);
  });

  test('фильтры, поиск по-русски и пагинация операций', async () => {
    const client = makeClient(ctx.baseUrl);
    await register(client);
    const [card] = (await client.get('/api/accounts')).data.accounts;
    const cash = (await client.post('/api/accounts', { name: 'Наличные', type: 'cash' })).data.account;

    const entries = [
      { type: 'income', amount: 5000000, category: 'salary', note: 'Зарплата за ноябрь', accountId: card.id, date: localDate(-1, 5) },
      { type: 'expense', amount: 1200000, category: 'groceries', note: 'Продукты в Ашане', accountId: cash.id, date: localDate(-1, 8) },
      { type: 'expense', amount: 300000, category: 'transport', note: 'Такси', accountId: card.id, date: localDate(0, 2) },
      { type: 'transfer', amount: 500000, note: 'Наличные на неделю', accountId: card.id, toAccountId: cash.id, date: localDate(0, 3) },
      { type: 'expense', amount: 250000, category: 'restaurants', note: 'Кофе с коллегами', accountId: card.id, date: localDate(0, 4) },
    ];
    for (const entry of entries) await createEntry(client, entry);

    const all = await client.get('/api/transactions?limit=2');
    assert.equal(all.status, 200);
    assert.equal(all.data.total, 5);
    assert.equal(all.data.items.length, 2);
    assert.equal(all.data.summary.count, 5);
    assert.equal(all.data.summary.income, 5000000);
    assert.equal(all.data.summary.expense, 1750000);
    assert.equal(all.data.summary.transfer, 500000);
    const page2 = await client.get('/api/transactions?limit=2&offset=2');
    assert.equal(page2.data.items.length, 2);
    assert.notEqual(page2.data.items[0].id, all.data.items[0].id);
    const page3 = await client.get('/api/transactions?limit=2&offset=4');
    assert.equal(page3.data.items.length, 1);

    // Поиск без учёта регистра, включая кириллицу и название категории.
    const search = await client.get('/api/transactions?search=' + encodeURIComponent('ашане'));
    assert.equal(search.data.total, 1);
    assert.equal(search.data.items[0].note, 'Продукты в Ашане');
    const byCategory = await client.get('/api/transactions?search=' + encodeURIComponent('продукты'));
    assert.equal(byCategory.data.total, 1);
    const byAccount = await client.get('/api/transactions?search=' + encodeURIComponent('наличные'));
    assert.equal(byAccount.data.total, 2);
    const missing = await client.get('/api/transactions?search=' + encodeURIComponent('ипотека'));
    assert.equal(missing.data.total, 0);
    assert.equal(missing.data.summary.count, 0);

    const onlyExpense = await client.get('/api/transactions?type=expense');
    assert.equal(onlyExpense.data.total, 3);
    assert.equal(onlyExpense.data.summary.expense, 1750000);
    assert.equal(onlyExpense.data.summary.income, 0);
    assert.equal((await client.get('/api/transactions?type=income')).data.total, 1);

    const byAccountFilter = await client.get(`/api/transactions?accountId=${cash.id}`);
    assert.equal(byAccountFilter.data.total, 2);
    assert.equal((await client.get('/api/transactions?category=transport')).data.total, 1);
    const byPeriod = await client.get(`/api/transactions?from=${localDate(-1, 1)}&to=${localDate(-1, 31)}`);
    assert.equal(byPeriod.data.total, 2);
    const combined = await client.get('/api/transactions?type=expense&search=' + encodeURIComponent('продукты'));
    assert.equal(combined.data.total, 1);

    assert.equal((await client.get('/api/transactions?type=boom')).status, 400);
    assert.equal((await client.get(`/api/transactions?from=${localDate(0, 5)}&to=${localDate(0, 1)}`)).status, 400);
    assert.equal((await client.get('/api/transactions?limit=500')).status, 400);
    assert.equal((await client.get('/api/transactions?offset=-1')).status, 400);
    assert.equal((await client.get('/api/transactions?from=not-a-date')).status, 400);
  });

  test('счета: нельзя удалить используемый или единственный счёт', async () => {
    const client = makeClient(ctx.baseUrl);
    await register(client);
    const [card] = (await client.get('/api/accounts')).data.accounts;

    const loneDelete = await client.del(`/api/accounts/${card.id}`);
    assert.equal(loneDelete.status, 409);
    assert.match(loneDelete.data.message, /единственный/);

    const empty = (await client.post('/api/accounts', { name: 'Пустой счёт', type: 'savings' })).data.account;
    await createEntry(client, { type: 'expense', amount: 10000, category: 'other', accountId: card.id, date: localDate() });
    assert.equal((await client.del(`/api/accounts/${card.id}`)).status, 409);
    assert.equal((await client.del(`/api/accounts/${empty.id}`)).status, 200);

    const renamed = await client.patch(`/api/accounts/${card.id}`, { name: 'Зарплатная карта', initialBalance: -50000 });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.data.account.name, 'Зарплатная карта');
    assert.equal(renamed.data.account.balance, -60000);

    for (const [payload, pattern] of [
      [{ name: '' }, /Название/],
      [{ name: 'Счёт', type: 'crypto' }, /тип/],
      [{ name: 'Счёт', color: 'red' }, /цвет/],
      [{ name: 'Счёт', initialBalance: 10.5 }, /числом/],
    ]) {
      const response = await client.post('/api/accounts', payload);
      assert.equal(response.status, 400, JSON.stringify(payload));
      assert.match(response.data.message, pattern);
    }
    assert.equal((await client.patch('/api/accounts/99999', { name: 'Чужой' })).status, 404);
    assert.equal((await client.del('/api/accounts/99999')).status, 404);
  });

  test('данные разных пользователей изолированы', async () => {
    const alice = makeClient(ctx.baseUrl);
    await register(alice, { name: 'Алиса', email: 'alice@example.com' });
    const aliceCard = (await alice.get('/api/accounts')).data.accounts[0];
    const aliceTx = await createEntry(alice, {
      type: 'expense', amount: 50000, category: 'groceries', accountId: aliceCard.id, date: localDate(), note: 'Секрет Алисы',
    });

    const bob = makeClient(ctx.baseUrl);
    await register(bob, { name: 'Борис', email: 'bob@example.com' });
    const bobAccounts = (await bob.get('/api/accounts')).data;
    assert.equal(bobAccounts.accounts.length, 1);
    assert.ok(!bobAccounts.accounts.some((account) => account.id === aliceCard.id));
    assert.equal((await bob.get('/api/transactions')).data.total, 0);
    assert.equal((await bob.get('/api/transactions?search=' + encodeURIComponent('Алисы'))).data.total, 0);

    assert.equal((await bob.patch(`/api/transactions/${aliceTx.id}`, { amount: 1 })).status, 404);
    assert.equal((await bob.del(`/api/transactions/${aliceTx.id}`)).status, 404);
    const useAlienAccount = await bob.post('/api/transactions', {
      type: 'expense', amount: 10000, category: 'groceries', accountId: aliceCard.id, date: localDate(),
    });
    assert.equal(useAlienAccount.status, 400);
    const useAlienToAccount = await bob.post('/api/transactions', {
      type: 'transfer', amount: 10000, accountId: bobAccounts.accounts[0].id, toAccountId: aliceCard.id, date: localDate(),
    });
    assert.equal(useAlienToAccount.status, 400);
    assert.equal((await bob.del(`/api/accounts/${aliceCard.id}`)).status, 404);
    assert.equal((await bob.patch(`/api/accounts/${aliceCard.id}`, { name: 'Взлом' })).status, 404);

    const aliceAgain = (await alice.get('/api/transactions')).data;
    assert.equal(aliceAgain.total, 1);
    assert.equal(aliceAgain.items[0].note, 'Секрет Алисы');
  });
});
