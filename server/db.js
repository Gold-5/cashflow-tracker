import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'RUB',
  monthly_budget INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'card',
  color TEXT NOT NULL DEFAULT '#1d7a5f',
  initial_balance INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_accounts_user ON accounts(user_id);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  category TEXT,
  note TEXT NOT NULL DEFAULT '',
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  to_account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions(user_id, date);
CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(account_id);
CREATE INDEX IF NOT EXISTS idx_transactions_to_account ON transactions(to_account_id);

CREATE TABLE IF NOT EXISTS debts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  creditor TEXT NOT NULL DEFAULT '',
  total_amount INTEGER NOT NULL CHECK (total_amount > 0),
  due_date TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_debts_user ON debts(user_id);

CREATE TABLE IF NOT EXISTS debt_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  debt_id INTEGER NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_debt_payments_debt ON debt_payments(debt_id);
CREATE INDEX IF NOT EXISTS idx_debt_payments_user ON debt_payments(user_id);

CREATE TABLE IF NOT EXISTS work_settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  hourly_rate INTEGER NOT NULL CHECK (hourly_rate > 0),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS work_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  minutes INTEGER NOT NULL CHECK (minutes > 0 AND minutes <= 1440),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (user_id, date)
);
CREATE INDEX IF NOT EXISTS idx_work_entries_user_date ON work_entries(user_id, date);
`;

const REMOTE_URL = /^(libsql|https?|wss?):/i;

function resolveLocalUrl(input) {
  if (input === ':memory:' || input === 'file::memory:') return input;
  let filePath = input.startsWith('file:') ? input.slice('file:'.length) : input;
  if (filePath === ':memory:') return ':memory:';
  const absolute = path.resolve(filePath);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  return `file:${absolute.replace(/\\/g, '/')}`;
}

function wrapExecutor(executor) {
  return {
    async get(sql, args = []) {
      const result = await executor.execute({ sql, args });
      return result.rows.length > 0 ? { ...result.rows[0] } : undefined;
    },
    async all(sql, args = []) {
      const result = await executor.execute({ sql, args });
      return result.rows.map((row) => ({ ...row }));
    },
    async run(sql, args = []) {
      const result = await executor.execute({ sql, args });
      return {
        changes: Number(result.rowsAffected ?? 0),
        lastInsertRowid: result.lastInsertRowid === undefined || result.lastInsertRowid === null ? 0 : Number(result.lastInsertRowid),
      };
    },
  };
}

/**
 * Открывает базу данных через libSQL-клиент.
 *
 * Поддерживаются:
 *  - удалённая Turso: `{ url: 'libsql://...', authToken: '...' }` (или https://...);
 *  - локальный файл: `'data/cashflow.sqlite'` / `'file:...'`;
 *  - база в памяти: `':memory:'` (используется в тестах).
 *
 * Возвращает объект с async-методами get/all/run, транзакциями и close().
 */
export async function openDb(config = {}) {
  const isString = typeof config === 'string';
  const rawUrl = isString ? config : config?.url;
  const authToken = isString ? undefined : config?.authToken;
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('Не задан адрес базы данных: укажите TURSO_DATABASE_URL или DB_PATH');
  }

  const remote = REMOTE_URL.test(rawUrl);
  const url = remote ? rawUrl : resolveLocalUrl(rawUrl);
  const client = createClient({ url, ...(authToken ? { authToken } : {}) });

  try {
    // Внешние ключи важны для каскадного удаления; некоторые SQLite-совместимые сервисы игнорируют PRAGMA.
    await client.execute('PRAGMA foreign_keys = ON');
  } catch {
    // Продолжаем: Turso/libSQL включает поддержку внешних ключей на стороне сервиса.
  }
  await client.executeMultiple(SCHEMA);

  return {
    ...wrapExecutor(client),
    async transaction(fn) {
      const tx = await client.transaction('write');
      try {
        const result = await fn(wrapExecutor(tx));
        await tx.commit();
        return result;
      } catch (error) {
        try {
          await tx.rollback();
        } catch {
          // Исходная ошибка важнее ошибки отката.
        }
        throw error;
      } finally {
        try {
          tx.close();
        } catch {
          // Транзакция уже закрыта.
        }
      }
    },
    async close() {
      try {
        await client.close();
      } catch {
        // Клиент уже закрыт.
      }
    },
  };
}
