import { hashPassword } from './auth.js';
import { withTransaction } from './utils.js';

export const DEMO_EMAIL = 'demo@cashflow-tracker.ru';
export const DEMO_PASSWORD = 'demo1234';

const pad = (value) => String(value).padStart(2, '0');
const minor = (value) => Math.round(value * 100);

function formatDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Сеет демонстрационный аккаунт с реалистичной историей за 6 месяцев.
 * Даты считаются относительно текущего дня, поэтому графики всегда актуальны.
 */
export async function seedDemo(db, { email = DEMO_EMAIL, password = DEMO_PASSWORD } = {}) {
  const normalizedEmail = email.toLowerCase();
  const existing = await db.get('SELECT id FROM users WHERE email = ?', [normalizedEmail]);
  if (existing) return false;

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const nowIso = now.toISOString();

  const dateInMonth = (monthOffset, day) => {
    const first = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
    const year = first.getFullYear();
    const month = first.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const candidate = new Date(year, month, Math.min(day, daysInMonth));
    return formatDate(candidate > today ? today : candidate);
  };

  const futureDate = (monthsAhead, day = 15) => {
    const date = new Date(today.getFullYear(), today.getMonth() + monthsAhead, 1);
    date.setDate(Math.min(day, 28));
    return formatDate(date);
  };

  const offsets = [-5, -4, -3, -2, -1, 0];

  await withTransaction(db, async (tx) => {
    const passwordHash = hashPassword(password);
    const userResult = await tx.run(
      'INSERT INTO users (name, email, password_hash, currency, monthly_budget, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ['Амир', normalizedEmail, passwordHash, 'RUB', minor(80000), nowIso],
    );
    const userId = userResult.lastInsertRowid;

    const accounts = {};
    const accountRows = [
      ['card', 'Основная карта', 'card', '#1d7a5f', minor(18000)],
      ['cash', 'Наличные', 'cash', '#d98b2b', minor(6500)],
      ['savings', 'Накопительный счёт', 'savings', '#566bd4', minor(95000)],
    ];
    for (const [key, name, type, color, initial] of accountRows) {
      const result = await tx.run(
        'INSERT INTO accounts (user_id, name, type, color, initial_balance, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [userId, name, type, color, initial, nowIso],
      );
      accounts[key] = result.lastInsertRowid;
    }

    const addTx = async (type, amountMajor, category, note, accountKey, monthOffset, day, toAccountKey = null) => {
      await tx.run(
        'INSERT INTO transactions (user_id, type, amount, category, note, account_id, to_account_id, date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          userId,
          type,
          minor(amountMajor),
          category,
          note,
          accounts[accountKey],
          toAccountKey ? accounts[toAccountKey] : null,
          dateInMonth(monthOffset, day),
          nowIso,
        ],
      );
    };

    const utilities = [6300, 5900, 6800, 5100, 6200, 5600];
    const transport = [3200, 3800, 2600, 3400, 2900, 3600];
    const restaurants = [4200, 3600, 5100, 2900, 3900, 4600];
    const entertainment = [1800, 2200, 0, 3500, 1700, 2500];
    const groceriesA = [2200, 2600, 2100, 2400, 2300, 2500];
    const groceriesB = [3300, 2900, 3200, 2800, 3100, 2700];
    const freelance = [0, 18000, 0, 24000, 14000, 0];

    for (let index = 0; index < offsets.length; index += 1) {
      const offset = offsets[index];
      await addTx('income', 95000, 'salary', 'Зарплата', 'card', offset, 5);
      if (freelance[index] > 0) await addTx('income', freelance[index], 'freelance', 'Оплата за проект', 'card', offset, 17);

      await addTx('transfer', 15000, null, 'В накопительный счёт', 'card', offset, 6, 'savings');
      await addTx('transfer', 5000, null, 'Снятие наличных', 'card', offset, 2, 'cash');

      await addTx('expense', 32000, 'housing', 'Аренда квартиры', 'card', offset, 3);
      await addTx('expense', utilities[index], 'utilities', 'Коммунальные услуги', 'card', offset, 12);
      await addTx('expense', 990, 'subscriptions', 'Яндекс Плюс', 'card', offset, 8);
      await addTx('expense', transport[index], 'transport', 'Транспорт и такси', 'card', offset, 16);
      await addTx('expense', restaurants[index], 'restaurants', 'Кафе и рестораны', 'card', offset, 19);
      if (entertainment[index] > 0) await addTx('expense', entertainment[index], 'entertainment', 'Кино и досуг', 'card', offset, 22);

      await addTx('expense', groceriesA[index], 'groceries', 'Продукты', 'cash', offset, 6);
      await addTx('expense', groceriesB[index], 'groceries', 'Продукты на неделю', 'cash', offset, 20);

      if (index === 1) await addTx('expense', 5400, 'health', 'Аптека и врачи', 'card', offset, 14);
      if (index === 4) await addTx('expense', 3200, 'health', 'Стоматолог', 'card', offset, 11);
      if (index === 2) await addTx('expense', 7900, 'education', 'Курс по дизайну', 'card', offset, 10);
      if (index === 3) await addTx('expense', 12500, 'shopping', 'Кроссовки и одежда', 'card', offset, 24);
      if (index === 5) await addTx('expense', 6000, 'shopping', 'Дом и уют', 'card', offset, 21);
      if (index === 4) await addTx('expense', 22000, 'travel', 'Поездка в Казань', 'card', offset, 21);
    }

    const addDebt = async (title, creditor, totalMajor, dueDate, note, payments) => {
      const result = await tx.run(
        'INSERT INTO debts (user_id, title, creditor, total_amount, due_date, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [userId, title, creditor, minor(totalMajor), dueDate, note, nowIso],
      );
      const debtId = result.lastInsertRowid;
      for (const [monthOffset, day, amountMajor, paymentNote] of payments) {
        await tx.run('INSERT INTO debt_payments (debt_id, user_id, amount, date, note, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
          debtId,
          userId,
          minor(amountMajor),
          dateInMonth(monthOffset, day),
          paymentNote,
          nowIso,
        ]);
      }
    };

    await addDebt('Долг за ремонт', 'Игорь', 85000, futureDate(2, 15), 'Договорились закрыть частями, без процентов.', [
      [0, 7, 10000, 'Перевод Игорю'],
      [-2, 9, 20000, 'Перевод Игорю'],
      [-4, 12, 15000, 'Перевод Игорю'],
    ]);

    const furniturePayments = [12000, 10000, 15000, 8000, 12000, 10000];
    await addDebt(
      'Диван в рассрочку',
      'Фабрика «Уют»',
      120000,
      futureDate(1, 25),
      'Рассрочка без процентов и переплат. Платёж — 15-го числа.',
      offsets.map((offset, index) => [offset, 15, furniturePayments[index], 'Платёж по рассрочке']),
    );

    await addDebt('Долг брату', 'Брат', 60000, futureDate(4, 15), 'Без процентов. Верну частями, как договорились.', [
      [0, 8, 10000, 'Перевод брату'],
      [-2, 9, 10000, 'Перевод брату'],
      [-4, 12, 10000, 'Перевод брату'],
    ]);

    await addDebt('Ноутбук в рассрочку', 'Магазин «Технопарк»', 60000, null, 'Рассрочка без процентов, закрыта досрочно.', [
      [-3, 8, 20000, 'Платёж по рассрочке'],
      [-4, 8, 20000, 'Платёж по рассрочке'],
      [-5, 8, 20000, 'Платёж по рассрочке'],
    ]);
  });

  return true;
}
