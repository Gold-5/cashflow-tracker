import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { makeClient, register, startTestServer } from './helpers.js';

let ctx;

beforeEach(async () => {
  ctx = await startTestServer();
});

afterEach(async () => {
  await ctx.close();
});

describe('Долги и платежи', () => {
  test('частичные платежи, прогресс, закрытие и переоткрытие долга', async () => {
    const client = makeClient(ctx.baseUrl);
    await register(client);
    const created = await client.post('/api/debts', {
      title: 'Беспроцентный долг на ремонт',
      creditor: 'Игорь',
      totalAmount: 10_000_000,
      dueDate: '2030-01-15',
      note: 'Платёж 10-го числа',
    });
    assert.equal(created.status, 201);
    const debt = created.data.debt;
    assert.equal(debt.paidAmount, 0);
    assert.equal(debt.remainingAmount, 10_000_000);
    assert.equal(debt.isClosed, false);
    assert.equal(debt.progress, 0);
    assert.equal('interestRate' in debt, false, 'API не должно содержать ставку или проценты');
    assert.equal(debt.creditor, 'Игорь');
    assert.equal(debt.dueDate, '2030-01-15');

    const pay1 = await client.post(`/api/debts/${debt.id}/payments`, { amount: 3_000_000, date: '2026-10-10', note: 'Октябрь' });
    assert.equal(pay1.status, 201);
    assert.equal(pay1.data.debt.paidAmount, 3_000_000);
    assert.equal(pay1.data.debt.remainingAmount, 7_000_000);
    assert.equal(pay1.data.debt.progress, 30);
    assert.equal(pay1.data.debt.payments.length, 1);
    const pay1Id = pay1.data.debt.payments[0].id;

    const pay2 = await client.post(`/api/debts/${debt.id}/payments`, { amount: 2_500_000, date: '2026-11-10', note: 'Ноябрь' });
    assert.equal(pay2.status, 201);
    assert.equal(pay2.data.debt.paidAmount, 5_500_000);
    assert.equal(pay2.data.debt.progress, 55);
    assert.deepEqual(pay2.data.debt.payments.map((p) => p.date), ['2026-11-10', '2026-10-10']);
    const pay2Id = pay2.data.debt.payments.find((p) => p.date === '2026-11-10').id;

    // Переплата запрещена, остаток не меняется.
    const overpay = await client.post(`/api/debts/${debt.id}/payments`, { amount: 4_500_001, date: '2026-12-10' });
    assert.equal(overpay.status, 400);
    assert.match(overpay.data.message, /больше оставшегося остатка/);
    assert.equal((await client.get('/api/debts')).data.debts[0].paidAmount, 5_500_000);

    // Платёж ровно на остаток закрывает долг.
    const finalPayment = await client.post(`/api/debts/${debt.id}/payments`, { amount: 4_500_000, date: '2026-12-10', note: 'Закрытие' });
    assert.equal(finalPayment.status, 201);
    assert.equal(finalPayment.data.debt.isClosed, true);
    assert.equal(finalPayment.data.debt.remainingAmount, 0);
    assert.equal(finalPayment.data.debt.progress, 100);
    const finalPaymentId = finalPayment.data.debt.payments.find((p) => p.date === '2026-12-10').id;

    const afterClose = await client.post(`/api/debts/${debt.id}/payments`, { amount: 100, date: '2026-12-11' });
    assert.equal(afterClose.status, 409);
    assert.match(afterClose.data.message, /уже полностью погашен/);

    // Увеличение суммы долга снова открывает его.
    const increased = await client.patch(`/api/debts/${debt.id}`, { totalAmount: 12_000_000 });
    assert.equal(increased.status, 200);
    assert.equal(increased.data.debt.isClosed, false);
    assert.equal(increased.data.debt.remainingAmount, 2_000_000);
    assert.ok(Math.abs(increased.data.debt.progress - 83.3333) < 0.01);

    // Сумма долга не может стать меньше уже выплаченного.
    const tooSmall = await client.patch(`/api/debts/${debt.id}`, { totalAmount: 9_999_999 });
    assert.equal(tooSmall.status, 400);
    assert.match(tooSmall.data.message, /меньше суммы уже внесённых платежей/);

    // Редактирование платежа с контролем переплаты.
    const editOver = await client.patch(`/api/debts/${debt.id}/payments/${pay1Id}`, { amount: 5_000_001 });
    assert.equal(editOver.status, 400);
    const edited = await client.patch(`/api/debts/${debt.id}/payments/${pay1Id}`, { amount: 4_000_000, note: 'Октябрь, доплата' });
    assert.equal(edited.status, 200);
    assert.equal(edited.data.debt.paidAmount, 11_000_000);
    assert.equal(edited.data.debt.remainingAmount, 1_000_000);
    assert.equal(edited.data.debt.payments.find((p) => p.id === pay1Id).note, 'Октябрь, доплата');
    assert.equal(edited.data.debt.payments.find((p) => p.id === pay1Id).amount, 4_000_000);

    // Удаление платежа возвращает остаток и снова открывает долг.
    const reopened = await client.del(`/api/debts/${debt.id}/payments/${finalPaymentId}`);
    assert.equal(reopened.status, 200);
    assert.equal(reopened.data.debt.paidAmount, 6_500_000);
    assert.equal(reopened.data.debt.remainingAmount, 5_500_000);
    assert.equal(reopened.data.debt.isClosed, false);

    const removed = await client.del(`/api/debts/${debt.id}/payments/${pay2Id}`);
    assert.equal(removed.status, 200);
    assert.equal(removed.data.debt.payments.length, 1);

    // Редактирование основных полей долга.
    const renamed = await client.patch(`/api/debts/${debt.id}`, {
      title: 'Ремонт квартиры', creditor: '', dueDate: '', note: '',
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.data.debt.title, 'Ремонт квартиры');
    assert.equal(renamed.data.debt.creditor, '');
    assert.equal('interestRate' in renamed.data.debt, false);
    assert.equal(renamed.data.debt.dueDate, null);
    assert.equal(renamed.data.debt.paidAmount, 4_000_000);

    // Удаление долга удаляет и его платежи.
    assert.equal((await client.del(`/api/debts/${debt.id}`)).status, 200);
    assert.equal((await client.get('/api/debts')).data.debts.length, 0);
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS count FROM debt_payments').get().count, 0);
  });

  test('валидация долгов и платежей', async () => {
    const client = makeClient(ctx.baseUrl);
    await register(client);
    const badDebts = [
      [{ totalAmount: 1000 }, /Название/],
      [{ title: 'Долг', totalAmount: 0 }, /больше нуля/],
      [{ title: 'Долг', totalAmount: 100.5 }, /числом/],
      [{ title: 'Долг', totalAmount: 1000, dueDate: '2026-13-01' }, /дат/i],
      [{ title: 'Долг', totalAmount: 1000, note: 'х'.repeat(301) }, /300/],
    ];
    for (const [payload, pattern] of badDebts) {
      const response = await client.post('/api/debts', payload);
      assert.equal(response.status, 400, JSON.stringify(payload));
      assert.match(response.data.message, pattern);
    }

    // Даже если клиент пришлёт ставку или проценты, сервер их игнорирует: приложение ведёт только беспроцентные долги.
    const debt = (await client.post('/api/debts', {
      title: 'Долг', totalAmount: 1_000_000, interestRate: 15, rate: 15, percent: 15,
    })).data.debt;
    assert.equal('interestRate' in debt, false);
    assert.equal('rate' in debt, false);
    assert.equal('percent' in debt, false);
    assert.equal(debt.dueDate, null);
    assert.equal(ctx.db.prepare("SELECT COUNT(*) AS count FROM pragma_table_info('debts') WHERE name LIKE '%interest%' OR name LIKE '%rate%'").get().count, 0);
    const cases = [
      [{ amount: 0 }, /больше нуля/],
      [{ amount: -100 }, /отрицательн/],
      [{ amount: 100.5 }, /числом/],
      [{ amount: 1000, date: '2026-02-31' }, /дат/i],
      [{ amount: 1000, note: 'х'.repeat(201) }, /200/],
      [{ amount: 1_000_001 }, /больше оставшегося остатка/],
    ];
    for (const [payload, pattern] of cases) {
      const response = await client.post(`/api/debts/${debt.id}/payments`, payload);
      assert.equal(response.status, 400, JSON.stringify(payload));
      assert.match(response.data.message, pattern);
    }
    assert.equal((await client.post('/api/debts/99999/payments', { amount: 1000 })).status, 404);
    assert.equal((await client.patch('/api/debts/99999', { title: 'Чужой' })).status, 404);
    assert.equal((await client.del('/api/debts/99999')).status, 404);
    assert.equal((await client.del(`/api/debts/${debt.id}/payments/99999`)).status, 404);

    // Платёж без даты получает сегодняшнюю дату.
    const paid = await client.post(`/api/debts/${debt.id}/payments`, { amount: 500_000 });
    assert.equal(paid.status, 201);
    assert.match(paid.data.debt.payments[0].date, /^\d{4}-\d{2}-\d{2}$/);
  });

  test('чужой долг и его платежи недоступны', async () => {
    const alice = makeClient(ctx.baseUrl);
    await register(alice, { email: 'alice@example.com' });
    const debt = (await alice.post('/api/debts', { title: 'Долг Алисы', totalAmount: 5_000_000 })).data.debt;
    const withPayment = (await alice.post(`/api/debts/${debt.id}/payments`, { amount: 1_000_000 })).data.debt;
    const paymentId = withPayment.payments[0].id;

    const bob = makeClient(ctx.baseUrl);
    await register(bob, { email: 'bob@example.com' });
    assert.equal((await bob.get('/api/debts')).data.debts.length, 0);
    assert.equal((await bob.post(`/api/debts/${debt.id}/payments`, { amount: 100 })).status, 404);
    assert.equal((await bob.patch(`/api/debts/${debt.id}`, { title: 'Взлом' })).status, 404);
    assert.equal((await bob.del(`/api/debts/${debt.id}`)).status, 404);
    assert.equal((await bob.patch(`/api/debts/${debt.id}/payments/${paymentId}`, { amount: 1 })).status, 404);
    assert.equal((await bob.del(`/api/debts/${debt.id}/payments/${paymentId}`)).status, 404);

    const aliceDebt = (await alice.get('/api/debts')).data.debts[0];
    assert.equal(aliceDebt.title, 'Долг Алисы');
    assert.equal(aliceDebt.paidAmount, 1_000_000);
  });
});
