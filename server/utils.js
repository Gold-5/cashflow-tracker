export class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.fields = fields;
  }
}

export const MAX_AMOUNT_MINOR = 100_000_000_000_000; // 1 трлн в основных единицах
export const ALLOWED_CURRENCIES = [
  'RUB', 'USD', 'EUR', 'BYN', 'KZT', 'UAH', 'GEL', 'AMD', 'TRY', 'GBP', 'PLN', 'CZK', 'AED',
];
export const ACCOUNT_TYPES = ['card', 'cash', 'savings', 'other'];
export const TRANSACTION_TYPES = ['income', 'expense', 'transfer'];

const pad = (value) => String(value).padStart(2, '0');

export function todayStr(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function currentMonth(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

export function addMonths(month, delta) {
  const [year, mon] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, mon - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`;
}

export function lastMonths(endMonth, count) {
  const months = [];
  for (let i = count - 1; i >= 0; i -= 1) months.push(addMonths(endMonth, -i));
  return months;
}

export function isMonthStr(value) {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && Number(value.slice(0, 4)) >= 2000 && Number(value.slice(0, 4)) <= 2100;
}

export function isValidDateStr(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 2000 || year > 2100) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function parseId(value, entity = 'Запись') {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, `${entity} не найдена`);
  return id;
}

export function requireString(value, label, { min = 1, max = 200, required = true } = {}) {
  if (value === undefined || value === null) {
    if (required) throw new HttpError(400, `Поле «${label}» обязательно`);
    return '';
  }
  if (typeof value !== 'string') throw new HttpError(400, `Поле «${label}» должно быть строкой`);
  const trimmed = value.trim();
  if (required && trimmed.length < min) {
    throw new HttpError(400, trimmed.length === 0 ? `Поле «${label}» обязательно` : `Поле «${label}» слишком короткое`);
  }
  if (trimmed.length > max) throw new HttpError(400, `Поле «${label}» не должно превышать ${max} символов`);
  return trimmed;
}

export function optionalString(value, label, max) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new HttpError(400, `Поле «${label}» должно быть строкой`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new HttpError(400, `Поле «${label}» не должно превышать ${max} символов`);
  return trimmed;
}

export function requireAmount(value, label, { allowZero = false, allowNegative = false } = {}) {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new HttpError(400, `Поле «${label}» должно быть числом`);
  }
  if (!Number.isSafeInteger(value) || Math.abs(value) > MAX_AMOUNT_MINOR) {
    throw new HttpError(400, `Слишком большая сумма в поле «${label}»`);
  }
  if (value === 0 && !allowZero) throw new HttpError(400, `Поле «${label}» должно быть больше нуля`);
  if (value < 0 && !allowNegative) throw new HttpError(400, `Поле «${label}» не может быть отрицательным`);
  return value;
}

export function requireDate(value, label = 'Дата', { required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (!required) return null;
    throw new HttpError(400, `Укажите поле «${label}»`);
  }
  if (!isValidDateStr(value)) throw new HttpError(400, `Некорректная дата в поле «${label}»`);
  return value;
}

export function normalizeEmail(value) {
  if (typeof value !== 'string') throw new HttpError(400, 'Укажите email');
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[a-zA-Zа-яА-Я]{2,}$/.test(email)) {
    throw new HttpError(400, 'Укажите корректный email');
  }
  return email;
}

export function validatePassword(value, label = 'Пароль') {
  if (typeof value !== 'string') throw new HttpError(400, `Укажите ${label.toLowerCase()}`);
  if (value.length < 8) throw new HttpError(400, `${label} должен содержать минимум 8 символов`);
  if (value.length > 128) throw new HttpError(400, `${label} слишком длинный`);
  return value;
}

export function publicUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    currency: row.currency,
    monthlyBudget: row.monthly_budget ?? null,
    createdAt: row.created_at,
  };
}

export function mapAccount(row) {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    color: row.color,
    initialBalance: row.initial_balance,
    balance: row.balance ?? row.initial_balance,
    operationsCount: row.operations_count ?? 0,
    createdAt: row.created_at,
  };
}

export function mapTransaction(row) {
  return {
    id: row.id,
    type: row.type,
    amount: row.amount,
    category: row.category ?? null,
    note: row.note ?? '',
    accountId: row.account_id,
    accountName: row.account_name ?? '',
    toAccountId: row.to_account_id ?? null,
    toAccountName: row.to_account_name ?? null,
    date: row.date,
    createdAt: row.created_at,
  };
}

export function mapPayment(row) {
  return {
    id: row.id,
    debtId: row.debt_id,
    amount: row.amount,
    date: row.date,
    note: row.note ?? '',
    createdAt: row.created_at,
  };
}

export function mapDebt(row, payments = []) {
  const paidAmount = payments.reduce((sum, payment) => sum + payment.amount, 0);
  const remainingAmount = Math.max(row.total_amount - paidAmount, 0);
  const isClosed = remainingAmount === 0;
  return {
    id: row.id,
    title: row.title,
    creditor: row.creditor ?? '',
    totalAmount: row.total_amount,
    paidAmount,
    remainingAmount,
    progress: row.total_amount > 0 ? Math.min(100, Math.round((paidAmount / row.total_amount) * 10000) / 100) : 0,
    dueDate: row.due_date ?? null,
    note: row.note ?? '',
    createdAt: row.created_at,
    isClosed,
    lastPaymentDate: payments.length > 0 ? payments[0].date : null,
    payments,
  };
}

export function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Исходная ошибка важнее ошибки отката.
    }
    throw error;
  }
}
