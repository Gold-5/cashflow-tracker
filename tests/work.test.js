import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { localDate, makeClient, monthStr, register, startTestServer } from './helpers.js';

let ctx;

beforeEach(async () => {
  ctx = await startTestServer();
});

afterEach(async () => {
  await ctx.close();
});

async function setRate(client, hourlyRate) {
  const response = await client.patch('/api/work/settings', { hourlyRate });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  return response.data;
}

async function addEntry(client, payload) {
  const response = await client.post('/api/work/entries', payload);
  assert.equal(response.status, 201, JSON.stringify(response.data));
  return response.data.entry;
}

test('работа: ставка за час, рабочие дни и расчёт заработка за месяц', async () => {
  const anonymous = makeClient(ctx.baseUrl);
  assert.equal((await anonymous.get('/api/work')).status, 401);
  assert.equal((await anonymous.patch('/api/work/settings', { hourlyRate: 50000 })).status, 401);
  assert.equal((await anonymous.post('/api/work/entries', { date: localDate(0, 1), minutes: 480 })).status, 401);

  const client = makeClient(ctx.baseUrl);
  await register(client);

  const empty = await client.get(`/api/work?month=${monthStr(0)}`);
  assert.equal(empty.status, 200);
  assert.equal(empty.data.month, monthStr(0));
  assert.equal(empty.data.hourlyRate, null);
  assert.deepEqual(empty.data.entries, []);
  assert.deepEqual(empty.data.summary, {
    totalMinutes: 0,
    workDays: 0,
    earnings: null,
    avgMinutesPerDay: 0,
    avgEarningsPerDay: null,
  });
  assert.equal((await client.get('/api/work?month=2026-13')).status, 400);

  // Часы можно учитывать и до указания ставки — заработок появится после её сохранения.
  const first = await addEntry(client, { date: localDate(0, 1), minutes: 480, note: 'Первая смена' });
  assert.equal(first.date, localDate(0, 1));
  assert.equal(first.minutes, 480);
  assert.equal(first.note, 'Первая смена');
  assert.equal(first.earnings, null);

  assert.deepEqual(await setRate(client, 50000), { hourlyRate: 50000 });
  let current = (await client.get(`/api/work?month=${monthStr(0)}`)).data;
  assert.equal(current.hourlyRate, 50000);
  assert.equal(current.entries.length, 1);
  assert.equal(current.entries[0].earnings, 400000); // 8 ч × 500 ₽ = 4 000 ₽
  assert.equal(current.summary.totalMinutes, 480);
  assert.equal(current.summary.workDays, 1);
  assert.equal(current.summary.earnings, 400000);
  assert.equal(current.summary.avgMinutesPerDay, 480);
  assert.equal(current.summary.avgEarningsPerDay, 400000);

  // Второй день — 7 ч 30 мин (450 минут), плюс запись в прошлом месяце.
  const second = await addEntry(client, { date: localDate(0, 2), minutes: 450, note: 'Вторая смена' });
  assert.equal(second.earnings, 375000);
  const previous = await addEntry(client, { date: localDate(-1, 15), minutes: 600, note: 'Прошлый месяц' });
  assert.equal(previous.earnings, 500000);

  current = (await client.get(`/api/work?month=${monthStr(0)}`)).data;
  assert.equal(current.entries.length, 2);
  assert.deepEqual(current.entries.map((entry) => entry.date), [localDate(0, 2), localDate(0, 1)]);
  assert.equal(current.summary.totalMinutes, 930);
  assert.equal(current.summary.workDays, 2);
  assert.equal(current.summary.earnings, 775000);
  assert.equal(current.summary.avgMinutesPerDay, 465);
  assert.equal(current.summary.avgEarningsPerDay, 387500);

  const past = (await client.get(`/api/work?month=${monthStr(-1)}`)).data;
  assert.equal(past.entries.length, 1);
  assert.equal(past.entries[0].date, localDate(-1, 15));
  assert.equal(past.summary.totalMinutes, 600);
  assert.equal(past.summary.workDays, 1);
  assert.equal(past.summary.earnings, 500000);

  // Новая ставка пересчитывает заработок всех внесённых дней.
  await setRate(client, 60000);
  current = (await client.get(`/api/work?month=${monthStr(0)}`)).data;
  assert.equal(current.hourlyRate, 60000);
  assert.equal(current.summary.earnings, 930000);
  assert.equal(current.summary.avgEarningsPerDay, 465000);
  assert.equal(current.entries.find((entry) => entry.date === localDate(0, 1)).earnings, 480000);
  assert.equal(current.entries.find((entry) => entry.date === localDate(0, 2)).earnings, 450000);
});

test('работа: редактирование, удаление, конфликт дат и валидация', async () => {
  const client = makeClient(ctx.baseUrl);
  await register(client);
  await setRate(client, 40000);

  const entry1 = await addEntry(client, { date: localDate(0, 3), minutes: 480, note: 'День 1' });
  const entry2 = await addEntry(client, { date: localDate(0, 4), minutes: 360, note: 'День 2' });
  assert.equal(entry1.earnings, 320000);
  assert.equal(entry2.earnings, 240000);

  // Одна запись на дату.
  const duplicate = await client.post('/api/work/entries', { date: localDate(0, 3), minutes: 100 });
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.data.message, /уже есть запись/);

  // Редактирование часов и комментария.
  const edited = await client.patch(`/api/work/entries/${entry1.id}`, { minutes: 510, note: 'День 1 обновлён' });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.entry.minutes, 510);
  assert.equal(edited.data.entry.note, 'День 1 обновлён');
  assert.equal(edited.data.entry.earnings, 340000);

  let current = (await client.get(`/api/work?month=${monthStr(0)}`)).data;
  assert.equal(current.summary.totalMinutes, 870);
  assert.equal(current.summary.earnings, 580000);
  assert.equal(current.summary.workDays, 2);
  assert.equal(current.summary.avgMinutesPerDay, 435);
  assert.equal(current.summary.avgEarningsPerDay, 290000);

  // Перенос на занятую дату запрещён, на свободную — разрешён.
  const conflict = await client.patch(`/api/work/entries/${entry2.id}`, { date: localDate(0, 3) });
  assert.equal(conflict.status, 409);
  assert.match(conflict.data.message, /уже есть запись/);

  const moved = await client.patch(`/api/work/entries/${entry2.id}`, { date: localDate(0, 5) });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.entry.date, localDate(0, 5));
  assert.equal(moved.data.entry.minutes, 360);
  assert.equal(moved.data.entry.earnings, 240000);

  current = (await client.get(`/api/work?month=${monthStr(0)}`)).data;
  assert.deepEqual(current.entries.map((entry) => entry.date), [localDate(0, 5), localDate(0, 3)]);
  assert.equal(current.summary.totalMinutes, 870);
  assert.equal(current.summary.earnings, 580000);

  // Валидация.
  for (const [payload, status, pattern] of [
    [{ date: localDate(0, 6), minutes: 0 }, 400, /больше нуля/],
    [{ date: localDate(0, 6), minutes: -30 }, 400, /больше нуля/],
    [{ date: localDate(0, 6), minutes: 1441 }, 400, /24 часов/],
    [{ date: localDate(0, 6), minutes: 60.5 }, 400, /целым числом/],
    [{ date: localDate(0, 6), minutes: '480' }, 400, /целым числом/],
    [{ date: '2026-02-31', minutes: 480 }, 400, /дат/i],
    [{ date: localDate(0, 6), minutes: 480, note: 'х'.repeat(201) }, 400, /200/],
  ]) {
    const response = await client.post('/api/work/entries', payload);
    assert.equal(response.status, status, JSON.stringify(payload));
    assert.match(response.data.message, pattern);
  }
  for (const [payload, pattern] of [
    [{ hourlyRate: 0 }, /больше нуля/],
    [{ hourlyRate: -500 }, /отрицательн/],
    [{ hourlyRate: 100.5 }, /числом/],
    [{ hourlyRate: '50000' }, /числом/],
  ]) {
    const response = await client.patch('/api/work/settings', payload);
    assert.equal(response.status, 400, JSON.stringify(payload));
    assert.match(response.data.message, pattern);
  }

  assert.equal((await client.patch('/api/work/entries/99999', { minutes: 60 })).status, 404);
  assert.equal((await client.del('/api/work/entries/99999')).status, 404);
  assert.equal((await client.patch(`/api/work/entries/${entry1.id}`, { minutes: 1441 })).status, 400);
  assert.equal((await client.patch(`/api/work/entries/${entry1.id}`, { note: 'х'.repeat(201) })).status, 400);

  // Удаление записи пересчитывает итоги месяца.
  assert.equal((await client.del(`/api/work/entries/${entry1.id}`)).status, 200);
  current = (await client.get(`/api/work?month=${monthStr(0)}`)).data;
  assert.equal(current.entries.length, 1);
  assert.equal(current.entries[0].id, entry2.id);
  assert.equal(current.summary.totalMinutes, 360);
  assert.equal(current.summary.workDays, 1);
  assert.equal(current.summary.earnings, 240000);
  assert.equal(current.summary.avgMinutesPerDay, 360);
});

test('работа: данные и настройки разных пользователей изолированы', async () => {
  const alice = makeClient(ctx.baseUrl);
  await register(alice, { name: 'Алиса', email: 'alice@example.com' });
  await setRate(alice, 50000);
  const aliceEntry = await addEntry(alice, { date: localDate(0, 2), minutes: 420, note: 'Смена Алисы' });

  const bob = makeClient(ctx.baseUrl);
  await register(bob, { name: 'Борис', email: 'bob@example.com' });

  const bobInitial = (await bob.get(`/api/work?month=${monthStr(0)}`)).data;
  assert.equal(bobInitial.hourlyRate, null);
  assert.deepEqual(bobInitial.entries, []);

  assert.equal((await bob.patch(`/api/work/entries/${aliceEntry.id}`, { minutes: 60 })).status, 404);
  assert.equal((await bob.del(`/api/work/entries/${aliceEntry.id}`)).status, 404);

  // Своя ставка и своя запись на ту же дату.
  await setRate(bob, 70000);
  const bobEntry = await addEntry(bob, { date: localDate(0, 2), minutes: 240, note: 'Смена Бориса' });
  assert.notEqual(bobEntry.id, aliceEntry.id);
  assert.equal(bobEntry.earnings, 280000);

  const bobWork = (await bob.get(`/api/work?month=${monthStr(0)}`)).data;
  assert.equal(bobWork.hourlyRate, 70000);
  assert.equal(bobWork.entries.length, 1);
  assert.equal(bobWork.entries[0].note, 'Смена Бориса');
  assert.equal(bobWork.summary.totalMinutes, 240);
  assert.equal(bobWork.summary.earnings, 280000);

  const aliceWork = (await alice.get(`/api/work?month=${monthStr(0)}`)).data;
  assert.equal(aliceWork.hourlyRate, 50000);
  assert.equal(aliceWork.entries.length, 1);
  assert.equal(aliceWork.entries[0].note, 'Смена Алисы');
  assert.equal(aliceWork.summary.totalMinutes, 420);
  assert.equal(aliceWork.summary.earnings, 350000);
});
