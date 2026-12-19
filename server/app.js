import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import {
  SESSION_COOKIE,
  createSession,
  destroySession,
  hashPassword,
  hashToken,
  sessionCookieOptions,
  verifyPassword,
} from './auth.js';
import { DEMO_EMAIL, DEMO_PASSWORD, seedDemo } from './seed.js';
import { categoriesForType, CATEGORY_LABELS, categoryColor, categoryLabel } from '../shared/categories.js';
import {
  ACCOUNT_TYPES,
  ALLOWED_CURRENCIES,
  HttpError,
  TRANSACTION_TYPES,
  addMonths,
  currentMonth,
  isMonthStr,
  lastMonths,
  mapAccount,
  mapDebt,
  mapPayment,
  mapTransaction,
  normalizeEmail,
  optionalString,
  parseId,
  publicUser,
  requireAmount,
  requireDate,
  requireString,
  todayStr,
  validatePassword,
  withTransaction,
} from './utils.js';

const DUMMY_PASSWORD_HASH = hashPassword('cashflow-dummy-password-for-timing');
const DEFAULT_ACCOUNT = { name: 'Основная карта', type: 'card', color: '#1d7a5f' };

function bodyOf(req) {
  return req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
}

function createRateLimiter({ windowMs, max, enabled }) {
  const buckets = new Map();
  return (req, res, next) => {
    if (!enabled) return next();
    const key = req.ip || 'local';
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (buckets.size > 5000) {
      for (const [bucketKey, value] of buckets) {
        if (value.resetAt <= now) buckets.delete(bucketKey);
      }
    }
    if (bucket.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      return res.status(429).json({ message: 'Слишком много попыток. Попробуйте немного позже.' });
    }
    return next();
  };
}

export function createApp(db, options = {}) {
  const app = express();
  const secureCookies = options.secureCookies ?? process.env.COOKIE_SECURE === '1';
  const rateLimitEnabled = options.rateLimit ?? true;
  const staticDir = options.staticDir ?? null;
  const enableCsp = options.csp ?? process.env.NODE_ENV === 'production';
  const trustProxy = options.trustProxy ?? process.env.TRUST_PROXY === '1';
  const demoEnabled = options.demoEnabled ?? process.env.DEMO_MODE !== '0';
  const demoEmail = (options.demoEmail ?? DEMO_EMAIL).toLowerCase();
  const demoPassword = options.demoPassword ?? DEMO_PASSWORD;

  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (enableCsp) {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      );
    }
    next();
  });

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // Защита от межсайтовых изменяющих запросов: Origin должен совпадать с хостом API.
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (!origin) return next();
    try {
      if (new URL(origin).host !== req.headers.host) return next(new HttpError(403, 'Запрос отклонён: недопустимый источник'));
    } catch {
      return next(new HttpError(403, 'Запрос отклонён: недопустимый источник'));
    }
    return next();
  });

  app.use('/api', (req, res, next) => {
    if (['POST', 'PATCH', 'PUT'].includes(req.method) && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body))) {
      req.body = {};
    }
    next();
  });

  // ---------- Служебные маршруты ----------
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/auth/config', (_req, res) => {
    res.json({ demoEnabled });
  });

  // ---------- Сессии и аутентификация ----------
  async function readAuth(req) {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token || typeof token !== 'string') return null;
    const tokenHash = hashToken(token);
    const row = await db.get(
      `SELECT s.token_hash, s.expires_at, u.id, u.name, u.email, u.password_hash, u.currency, u.monthly_budget, u.created_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
      [tokenHash],
    );
    if (!row) return null;
    if (Date.parse(row.expires_at) <= Date.now()) {
      await db.run('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
      return null;
    }
    return { user: row, tokenHash };
  }

  app.use('/api', async (req, _res, next) => {
    req.auth = await readAuth(req);
    next();
  });

  function requireAuth(req, _res, next) {
    if (!req.auth) return next(new HttpError(401, 'Требуется вход в аккаунт'));
    req.user = req.auth.user;
    req.userId = req.user.id;
    return next();
  }

  function setSessionCookie(res, token) {
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions(secureCookies));
  }

  function clearSessionCookie(res) {
    res.clearCookie(SESSION_COOKIE, {
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookies,
      path: '/',
    });
  }

  async function startSession(res, userId) {
    const { token } = await createSession(db, userId);
    setSessionCookie(res, token);
  }

  const authLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 30, enabled: rateLimitEnabled });
  const demoLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 60, enabled: rateLimitEnabled });

  app.post('/api/auth/register', authLimiter, async (req, res) => {
    const body = bodyOf(req);
    const name = requireString(body.name, 'Имя', { min: 2, max: 60 });
    const email = normalizeEmail(body.email);
    const password = validatePassword(body.password);

    if (await db.get('SELECT id FROM users WHERE email = ?', [email])) {
      throw new HttpError(409, 'Пользователь с таким email уже зарегистрирован');
    }

    const passwordHash = hashPassword(password);
    const nowIso = new Date().toISOString();
    const { userId, token } = await withTransaction(db, async (tx) => {
      const result = await tx.run(
        'INSERT INTO users (name, email, password_hash, currency, monthly_budget, created_at) VALUES (?, ?, ?, ?, NULL, ?)',
        [name, email, passwordHash, 'RUB', nowIso],
      );
      const id = result.lastInsertRowid;
      await tx.run('INSERT INTO accounts (user_id, name, type, color, initial_balance, created_at) VALUES (?, ?, ?, ?, 0, ?)', [
        id,
        DEFAULT_ACCOUNT.name,
        DEFAULT_ACCOUNT.type,
        DEFAULT_ACCOUNT.color,
        nowIso,
      ]);
      const session = await createSession(tx, id);
      return { userId: id, token: session.token };
    });

    setSessionCookie(res, token);
    const user = await db.get('SELECT * FROM users WHERE id = ?', [userId]);
    res.status(201).json({ user: publicUser(user) });
  });

  app.post('/api/auth/login', authLimiter, async (req, res) => {
    const body = bodyOf(req);
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!password) throw new HttpError(400, 'Введите пароль');

    const user = await db.get('SELECT * FROM users WHERE email = ?', [email]);
    const passwordOk = verifyPassword(password, user?.password_hash ?? DUMMY_PASSWORD_HASH);
    if (!user || !passwordOk) throw new HttpError(401, 'Неверный email или пароль');

    await startSession(res, user.id);
    res.json({ user: publicUser(user) });
  });

  app.post('/api/auth/demo', demoLimiter, async (req, res) => {
    if (!demoEnabled) throw new HttpError(403, 'Демо-режим отключён');
    let user = await db.get('SELECT * FROM users WHERE email = ?', [demoEmail]);
    if (!user) {
      await seedDemo(db, { email: demoEmail, password: demoPassword });
      user = await db.get('SELECT * FROM users WHERE email = ?', [demoEmail]);
    }
    if (!user) throw new HttpError(503, 'Демо-аккаунт временно недоступен');
    await startSession(res, user.id);
    res.json({ user: publicUser(user), demo: true });
  });

  app.post('/api/auth/logout', async (req, res) => {
    if (req.auth) await destroySession(db, req.auth.tokenHash);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: publicUser(req.user) });
  });

  // ---------- Профиль и настройки ----------
  app.patch('/api/profile', requireAuth, async (req, res) => {
    const body = bodyOf(req);
    let name = req.user.name;
    let currency = req.user.currency;
    let monthlyBudget = req.user.monthly_budget ?? null;

    if (body.name !== undefined) name = requireString(body.name, 'Имя', { min: 2, max: 60 });
    if (body.currency !== undefined) {
      if (!ALLOWED_CURRENCIES.includes(body.currency)) throw new HttpError(400, 'Выберите валюту из списка');
      currency = body.currency;
    }
    if (body.monthlyBudget !== undefined) {
      if (body.monthlyBudget === null || body.monthlyBudget === '') monthlyBudget = null;
      else monthlyBudget = requireAmount(body.monthlyBudget, 'Бюджет на месяц');
    }

    await db.run('UPDATE users SET name = ?, currency = ?, monthly_budget = ? WHERE id = ?', [name, currency, monthlyBudget, req.userId]);
    const updated = await db.get('SELECT * FROM users WHERE id = ?', [req.userId]);
    res.json({ user: publicUser(updated) });
  });

  app.post('/api/profile/password', requireAuth, async (req, res) => {
    const body = bodyOf(req);
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = validatePassword(body.newPassword, 'Новый пароль');
    if (!verifyPassword(currentPassword, req.user.password_hash)) throw new HttpError(400, 'Текущий пароль указан неверно');
    if (currentPassword === newPassword) throw new HttpError(400, 'Новый пароль должен отличаться от текущего');

    const newHash = hashPassword(newPassword);
    await withTransaction(db, async (tx) => {
      await tx.run('UPDATE users SET password_hash = ? WHERE id = ?', [newHash, req.userId]);
      await tx.run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', [req.userId, req.auth.tokenHash]);
    });
    res.json({ message: 'Пароль изменён. Сессии на других устройствах завершены.' });
  });

  app.delete('/api/profile', requireAuth, async (req, res) => {
    const body = bodyOf(req);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!verifyPassword(password, req.user.password_hash)) throw new HttpError(400, 'Пароль указан неверно');
    await db.run('DELETE FROM users WHERE id = ?', [req.userId]);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // ---------- Счета ----------
  const ACCOUNT_SELECT = `
    SELECT a.*,
      a.initial_balance
      + COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.user_id = a.user_id AND t.account_id = a.id AND t.type = 'income'), 0)
      - COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.user_id = a.user_id AND t.account_id = a.id AND t.type = 'expense'), 0)
      - COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.user_id = a.user_id AND t.account_id = a.id AND t.type = 'transfer'), 0)
      + COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.user_id = a.user_id AND t.to_account_id = a.id AND t.type = 'transfer'), 0)
      AS balance,
      (SELECT COUNT(*) FROM transactions t WHERE t.user_id = a.user_id AND (t.account_id = a.id OR t.to_account_id = a.id)) AS operations_count
    FROM accounts a`;

  async function getAccounts(userId, accountId = null) {
    const rows = accountId !== null
      ? await db.all(`${ACCOUNT_SELECT} WHERE a.user_id = ? AND a.id = ?`, [userId, accountId])
      : await db.all(`${ACCOUNT_SELECT} WHERE a.user_id = ? ORDER BY a.id ASC`, [userId]);
    return rows.map(mapAccount);
  }

  async function accountBelongs(accountId, userId) {
    return Boolean(await db.get('SELECT id FROM accounts WHERE id = ? AND user_id = ?', [accountId, userId]));
  }

  function parseAccountFields(body, existing = null) {
    const name = body.name !== undefined || !existing ? requireString(body.name, 'Название счёта', { min: 1, max: 40 }) : existing.name;
    let type = existing?.type ?? 'card';
    if (body.type !== undefined) {
      if (!ACCOUNT_TYPES.includes(body.type)) throw new HttpError(400, 'Выберите тип счёта из списка');
      type = body.type;
    }
    let color = existing?.color ?? DEFAULT_ACCOUNT.color;
    if (body.color !== undefined) {
      if (typeof body.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(body.color)) throw new HttpError(400, 'Некорректный цвет счёта');
      color = body.color.toLowerCase();
    }
    let initialBalance = existing?.initial_balance ?? 0;
    if (body.initialBalance !== undefined) {
      initialBalance = requireAmount(body.initialBalance, 'Начальный остаток', { allowZero: true, allowNegative: true });
    }
    return { name, type, color, initialBalance };
  }

  app.get('/api/accounts', requireAuth, async (req, res) => {
    const accounts = await getAccounts(req.userId);
    res.json({ accounts, totalBalance: accounts.reduce((sum, account) => sum + account.balance, 0) });
  });

  app.post('/api/accounts', requireAuth, async (req, res) => {
    const fields = parseAccountFields(bodyOf(req));
    const countRow = await db.get('SELECT COUNT(*) AS count FROM accounts WHERE user_id = ?', [req.userId]);
    if (countRow.count >= 30) throw new HttpError(400, 'Достигнут лимит: не более 30 счетов');
    const result = await db.run(
      'INSERT INTO accounts (user_id, name, type, color, initial_balance, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [req.userId, fields.name, fields.type, fields.color, fields.initialBalance, new Date().toISOString()],
    );
    const account = (await getAccounts(req.userId, result.lastInsertRowid))[0];
    res.status(201).json({ account });
  });

  app.patch('/api/accounts/:id', requireAuth, async (req, res) => {
    const id = parseId(req.params.id, 'Счёт');
    const existing = (await getAccounts(req.userId, id))[0];
    if (!existing) throw new HttpError(404, 'Счёт не найден');
    const fields = parseAccountFields(bodyOf(req), {
      name: existing.name,
      type: existing.type,
      color: existing.color,
      initial_balance: existing.initialBalance,
    });
    await db.run('UPDATE accounts SET name = ?, type = ?, color = ?, initial_balance = ? WHERE id = ? AND user_id = ?', [
      fields.name,
      fields.type,
      fields.color,
      fields.initialBalance,
      id,
      req.userId,
    ]);
    res.json({ account: (await getAccounts(req.userId, id))[0] });
  });

  app.delete('/api/accounts/:id', requireAuth, async (req, res) => {
    const id = parseId(req.params.id, 'Счёт');
    const existing = (await getAccounts(req.userId, id))[0];
    if (!existing) throw new HttpError(404, 'Счёт не найден');
    const totalRow = await db.get('SELECT COUNT(*) AS count FROM accounts WHERE user_id = ?', [req.userId]);
    if (totalRow.count <= 1) throw new HttpError(409, 'Нельзя удалить единственный счёт — сначала добавьте новый');
    if (existing.operationsCount > 0) {
      throw new HttpError(409, 'По счёту есть операции. Удалите или перенесите их, а затем удалите счёт');
    }
    await db.run('DELETE FROM accounts WHERE id = ? AND user_id = ?', [id, req.userId]);
    res.json({ ok: true });
  });

  // ---------- Операции ----------
  const TRANSACTION_SELECT = `
    SELECT t.*, a.name AS account_name, ta.name AS to_account_name
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN accounts ta ON ta.id = t.to_account_id`;

  async function getTransaction(userId, id) {
    const row = await db.get(`${TRANSACTION_SELECT} WHERE t.user_id = ? AND t.id = ?`, [userId, id]);
    return row ? mapTransaction(row) : null;
  }

  async function parseTransactionFields(body, userId, existing = null) {
    const type = body.type !== undefined ? body.type : existing?.type;
    if (!TRANSACTION_TYPES.includes(type)) throw new HttpError(400, 'Выберите тип операции');

    let amount;
    if (body.amount !== undefined) amount = requireAmount(body.amount, 'Сумма');
    else if (existing) amount = existing.amount;
    else throw new HttpError(400, 'Поле «Сумма» обязательно');

    let accountId;
    if (body.accountId !== undefined) {
      if (!Number.isInteger(body.accountId) || body.accountId <= 0) throw new HttpError(400, 'Выберите счёт');
      accountId = body.accountId;
    } else if (existing) accountId = existing.account_id;
    else throw new HttpError(400, 'Выберите счёт');
    if (!(await accountBelongs(accountId, userId))) throw new HttpError(400, 'Счёт не найден');

    let toAccountId = null;
    let category = null;
    if (type === 'transfer') {
      const rawTo = body.toAccountId !== undefined ? body.toAccountId : existing?.to_account_id;
      if (!Number.isInteger(rawTo) || rawTo <= 0) throw new HttpError(400, 'Выберите счёт, на который перевести деньги');
      if (rawTo === accountId) throw new HttpError(400, 'Счета для перевода должны отличаться');
      if (!(await accountBelongs(rawTo, userId))) throw new HttpError(400, 'Счёт для перевода не найден');
      toAccountId = rawTo;
    } else {
      const rawCategory = body.category !== undefined ? body.category : existing?.category;
      if (typeof rawCategory !== 'string' || !categoriesForType(type).some((item) => item.key === rawCategory)) {
        throw new HttpError(400, 'Выберите категорию операции');
      }
      category = rawCategory;
    }

    const date = body.date !== undefined ? requireDate(body.date, 'Дата') : existing?.date ?? todayStr();
    const note = body.note !== undefined ? optionalString(body.note, 'Комментарий', 200) : existing?.note ?? '';
    return { type, amount, category, note, accountId, toAccountId, date };
  }

  app.get('/api/transactions', requireAuth, async (req, res) => {
    const where = ['t.user_id = ?'];
    const params = [req.userId];
    const query = req.query;

    if (query.type !== undefined && query.type !== '') {
      if (!TRANSACTION_TYPES.includes(query.type)) throw new HttpError(400, 'Некорректный тип операции');
      where.push('t.type = ?');
      params.push(query.type);
    }
    if (query.accountId !== undefined && query.accountId !== '') {
      const accountId = Number(query.accountId);
      if (!Number.isInteger(accountId) || accountId <= 0) throw new HttpError(400, 'Некорректный счёт в фильтре');
      where.push('(t.account_id = ? OR t.to_account_id = ?)');
      params.push(accountId, accountId);
    }
    if (query.category !== undefined && query.category !== '') {
      if (typeof query.category !== 'string' || query.category.length > 40) throw new HttpError(400, 'Некорректная категория в фильтре');
      where.push('t.category = ?');
      params.push(query.category);
    }
    let from = null;
    let to = null;
    if (query.from !== undefined && query.from !== '') {
      from = requireDate(query.from, 'Дата начала');
      where.push('t.date >= ?');
      params.push(from);
    }
    if (query.to !== undefined && query.to !== '') {
      to = requireDate(query.to, 'Дата окончания');
      where.push('t.date <= ?');
      params.push(to);
    }
    if (from && to && from > to) throw new HttpError(400, 'Дата начала не может быть позже даты окончания');

    let search = '';
    if (query.search !== undefined && query.search !== '') {
      if (typeof query.search !== 'string' || query.search.length > 100) throw new HttpError(400, 'Слишком длинный поисковый запрос');
      search = query.search.trim().toLocaleLowerCase('ru');
    }

    const limit = query.limit === undefined ? 10 : Number(query.limit);
    const offset = query.offset === undefined ? 0 : Number(query.offset);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new HttpError(400, 'Некорректный параметр limit');
    if (!Number.isInteger(offset) || offset < 0) throw new HttpError(400, 'Некорректный параметр offset');

    let rows = (await db.all(`${TRANSACTION_SELECT} WHERE ${where.join(' AND ')} ORDER BY t.date DESC, t.id DESC`, params)).map(mapTransaction);

    if (search) {
      rows = rows.filter((item) =>
        [item.note, categoryLabel(item.type, item.category), item.accountName, item.toAccountName ?? '']
          .some((value) => value.toLocaleLowerCase('ru').includes(search)),
      );
    }

    const summary = { income: 0, expense: 0, transfer: 0, count: rows.length };
    for (const item of rows) summary[item.type] += item.amount;

    res.json({ items: rows.slice(offset, offset + limit), total: rows.length, limit, offset, summary });
  });

  app.post('/api/transactions', requireAuth, async (req, res) => {
    const fields = await parseTransactionFields(bodyOf(req), req.userId);
    const result = await db.run(
      'INSERT INTO transactions (user_id, type, amount, category, note, account_id, to_account_id, date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        req.userId,
        fields.type,
        fields.amount,
        fields.category,
        fields.note,
        fields.accountId,
        fields.toAccountId,
        fields.date,
        new Date().toISOString(),
      ],
    );
    res.status(201).json({ transaction: await getTransaction(req.userId, result.lastInsertRowid) });
  });

  app.patch('/api/transactions/:id', requireAuth, async (req, res) => {
    const id = parseId(req.params.id, 'Операция');
    const existing = await db.get('SELECT * FROM transactions WHERE id = ? AND user_id = ?', [id, req.userId]);
    if (!existing) throw new HttpError(404, 'Операция не найдена');
    const fields = await parseTransactionFields(bodyOf(req), req.userId, existing);
    await db.run(
      'UPDATE transactions SET type = ?, amount = ?, category = ?, note = ?, account_id = ?, to_account_id = ?, date = ? WHERE id = ? AND user_id = ?',
      [fields.type, fields.amount, fields.category, fields.note, fields.accountId, fields.toAccountId, fields.date, id, req.userId],
    );
    res.json({ transaction: await getTransaction(req.userId, id) });
  });

  app.delete('/api/transactions/:id', requireAuth, async (req, res) => {
    const id = parseId(req.params.id, 'Операция');
    const existing = await db.get('SELECT id FROM transactions WHERE id = ? AND user_id = ?', [id, req.userId]);
    if (!existing) throw new HttpError(404, 'Операция не найдена');
    await db.run('DELETE FROM transactions WHERE id = ? AND user_id = ?', [id, req.userId]);
    res.json({ ok: true });
  });

  // ---------- Долги ----------
  async function getDebts(userId, debtId = null) {
    const debtRows = debtId === null
      ? await db.all('SELECT * FROM debts WHERE user_id = ?', [userId])
      : await db.all('SELECT * FROM debts WHERE user_id = ? AND id = ?', [userId, debtId]);
    const paymentRows = debtId === null
      ? await db.all('SELECT * FROM debt_payments WHERE user_id = ? ORDER BY date DESC, id DESC', [userId])
      : await db.all('SELECT * FROM debt_payments WHERE user_id = ? AND debt_id = ? ORDER BY date DESC, id DESC', [userId, debtId]);

    const paymentsByDebt = new Map();
    for (const row of paymentRows) {
      const payment = mapPayment(row);
      if (!paymentsByDebt.has(payment.debtId)) paymentsByDebt.set(payment.debtId, []);
      paymentsByDebt.get(payment.debtId).push(payment);
    }

    return debtRows
      .map((row) => mapDebt(row, paymentsByDebt.get(row.id) ?? []))
      .sort((a, b) => Number(a.isClosed) - Number(b.isClosed) || b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
  }

  function parseDebtFields(body, existing = null) {
    const title = body.title !== undefined || !existing
      ? requireString(body.title, 'Название долга', { min: 1, max: 80 })
      : existing.title;
    const creditor = body.creditor !== undefined
      ? optionalString(body.creditor, 'Кому вы должны', 80)
      : existing?.creditor ?? '';
    let totalAmount;
    if (body.totalAmount !== undefined) totalAmount = requireAmount(body.totalAmount, 'Сумма долга');
    else if (existing) totalAmount = existing.total_amount;
    else throw new HttpError(400, 'Поле «Сумма долга» обязательно');
    let dueDate = existing?.due_date ?? null;
    if (body.dueDate !== undefined) {
      dueDate = body.dueDate === null || body.dueDate === '' ? null : requireDate(body.dueDate, 'Дата погашения');
    }
    const note = body.note !== undefined
      ? optionalString(body.note, 'Заметка', 300)
      : existing?.note ?? '';
    return { title, creditor, totalAmount, dueDate, note };
  }

  app.get('/api/debts', requireAuth, async (req, res) => {
    res.json({ debts: await getDebts(req.userId) });
  });

  app.post('/api/debts', requireAuth, async (req, res) => {
    const fields = parseDebtFields(bodyOf(req));
    const result = await db.run(
      'INSERT INTO debts (user_id, title, creditor, total_amount, due_date, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req.userId, fields.title, fields.creditor, fields.totalAmount, fields.dueDate, fields.note, new Date().toISOString()],
    );
    res.status(201).json({ debt: (await getDebts(req.userId, result.lastInsertRowid))[0] });
  });

  app.patch('/api/debts/:id', requireAuth, async (req, res) => {
    const id = parseId(req.params.id, 'Долг');
    const existing = await db.get('SELECT * FROM debts WHERE id = ? AND user_id = ?', [id, req.userId]);
    if (!existing) throw new HttpError(404, 'Долг не найден');
    const paidRow = await db.get('SELECT COALESCE(SUM(amount), 0) AS paid FROM debt_payments WHERE debt_id = ? AND user_id = ?', [id, req.userId]);
    const fields = parseDebtFields(bodyOf(req), existing);
    if (fields.totalAmount < paidRow.paid) {
      throw new HttpError(400, 'Сумма долга не может быть меньше суммы уже внесённых платежей');
    }
    await db.run('UPDATE debts SET title = ?, creditor = ?, total_amount = ?, due_date = ?, note = ? WHERE id = ? AND user_id = ?', [
      fields.title,
      fields.creditor,
      fields.totalAmount,
      fields.dueDate,
      fields.note,
      id,
      req.userId,
    ]);
    res.json({ debt: (await getDebts(req.userId, id))[0] });
  });

  app.delete('/api/debts/:id', requireAuth, async (req, res) => {
    const id = parseId(req.params.id, 'Долг');
    const existing = await db.get('SELECT id FROM debts WHERE id = ? AND user_id = ?', [id, req.userId]);
    if (!existing) throw new HttpError(404, 'Долг не найден');
    await db.run('DELETE FROM debts WHERE id = ? AND user_id = ?', [id, req.userId]);
    res.json({ ok: true });
  });

  app.post('/api/debts/:id/payments', requireAuth, async (req, res) => {
    const debtId = parseId(req.params.id, 'Долг');
    const body = bodyOf(req);
    const amount = requireAmount(body.amount, 'Сумма платежа');
    const date = body.date !== undefined && body.date !== '' ? requireDate(body.date, 'Дата платежа') : todayStr();
    const note = optionalString(body.note, 'Комментарий', 200);

    await withTransaction(db, async (tx) => {
      const debt = await tx.get('SELECT * FROM debts WHERE id = ? AND user_id = ?', [debtId, req.userId]);
      if (!debt) throw new HttpError(404, 'Долг не найден');
      const paidRow = await tx.get('SELECT COALESCE(SUM(amount), 0) AS paid FROM debt_payments WHERE debt_id = ? AND user_id = ?', [debtId, req.userId]);
      const remaining = Math.max(debt.total_amount - paidRow.paid, 0);
      if (remaining <= 0) throw new HttpError(409, 'Этот долг уже полностью погашен');
      if (amount > remaining) throw new HttpError(400, 'Сумма платежа больше оставшегося остатка долга');
      await tx.run('INSERT INTO debt_payments (debt_id, user_id, amount, date, note, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
        debtId,
        req.userId,
        amount,
        date,
        note,
        new Date().toISOString(),
      ]);
    });

    res.status(201).json({ debt: (await getDebts(req.userId, debtId))[0] });
  });

  app.patch('/api/debts/:debtId/payments/:paymentId', requireAuth, async (req, res) => {
    const debtId = parseId(req.params.debtId, 'Долг');
    const paymentId = parseId(req.params.paymentId, 'Платёж');
    const body = bodyOf(req);

    await withTransaction(db, async (tx) => {
      const debt = await tx.get('SELECT * FROM debts WHERE id = ? AND user_id = ?', [debtId, req.userId]);
      if (!debt) throw new HttpError(404, 'Долг не найден');
      const payment = await tx.get('SELECT * FROM debt_payments WHERE id = ? AND debt_id = ? AND user_id = ?', [paymentId, debtId, req.userId]);
      if (!payment) throw new HttpError(404, 'Платёж не найден');
      const amount = body.amount !== undefined ? requireAmount(body.amount, 'Сумма платежа') : payment.amount;
      const date = body.date !== undefined ? requireDate(body.date, 'Дата платежа') : payment.date;
      const note = body.note !== undefined ? optionalString(body.note, 'Комментарий', 200) : payment.note;
      const otherPaidRow = await tx.get(
        'SELECT COALESCE(SUM(amount), 0) AS paid FROM debt_payments WHERE debt_id = ? AND user_id = ? AND id <> ?',
        [debtId, req.userId, paymentId],
      );
      if (otherPaidRow.paid + amount > debt.total_amount) {
        throw new HttpError(400, 'Сумма платежей превысит общую сумму долга');
      }
      await tx.run('UPDATE debt_payments SET amount = ?, date = ?, note = ? WHERE id = ? AND user_id = ?', [amount, date, note, paymentId, req.userId]);
    });

    res.json({ debt: (await getDebts(req.userId, debtId))[0] });
  });

  app.delete('/api/debts/:debtId/payments/:paymentId', requireAuth, async (req, res) => {
    const debtId = parseId(req.params.debtId, 'Долг');
    const paymentId = parseId(req.params.paymentId, 'Платёж');
    const payment = await db.get('SELECT id FROM debt_payments WHERE id = ? AND debt_id = ? AND user_id = ?', [paymentId, debtId, req.userId]);
    if (!payment) throw new HttpError(404, 'Платёж не найден');
    await db.run('DELETE FROM debt_payments WHERE id = ? AND user_id = ?', [paymentId, req.userId]);
    res.json({ debt: (await getDebts(req.userId, debtId))[0] });
  });

  // ---------- Обзор ----------
  async function monthTotals(userId, month) {
    const start = `${month}-01`;
    const end = `${addMonths(month, 1)}-01`;
    return db.get(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expense
       FROM transactions WHERE user_id = ? AND date >= ? AND date < ?`,
      [userId, start, end],
    );
  }

  async function seriesForMonths(userId, monthsList) {
    const start = `${monthsList[0]}-01`;
    const end = `${addMonths(monthsList[monthsList.length - 1], 1)}-01`;
    const rows = await db.all(
      `SELECT substr(date, 1, 7) AS month,
              COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income,
              COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expense
       FROM transactions
       WHERE user_id = ? AND date >= ? AND date < ?
       GROUP BY substr(date, 1, 7)`,
      [userId, start, end],
    );
    const byMonth = new Map(rows.map((row) => [row.month, row]));
    return monthsList.map((month) => ({
      month,
      income: byMonth.get(month)?.income ?? 0,
      expense: byMonth.get(month)?.expense ?? 0,
    }));
  }

  app.get('/api/dashboard', requireAuth, async (req, res) => {
    const month = req.query.month === undefined || req.query.month === '' ? currentMonth() : req.query.month;
    if (!isMonthStr(month)) throw new HttpError(400, 'Некорректный месяц. Ожидается формат ГГГГ-ММ');
    const previousMonth = addMonths(month, -1);
    const accounts = await getAccounts(req.userId);
    const totalBalance = accounts.reduce((sum, account) => sum + account.balance, 0);
    const totals = await monthTotals(req.userId, month);
    const previous = await monthTotals(req.userId, previousMonth);
    const series = await seriesForMonths(req.userId, lastMonths(month, 6));

    const categoryRows = await db.all(
      `SELECT category, SUM(amount) AS amount FROM transactions
       WHERE user_id = ? AND type = 'expense' AND date >= ? AND date < ?
       GROUP BY category ORDER BY amount DESC`,
      [req.userId, `${month}-01`, `${addMonths(month, 1)}-01`],
    );
    const totalExpense = totals.expense;
    const expensesByCategory = categoryRows.map((row) => ({
      category: row.category,
      label: CATEGORY_LABELS[row.category] ?? row.category ?? 'Прочее',
      color: categoryColor('expense', row.category),
      amount: row.amount,
      share: totalExpense > 0 ? (row.amount / totalExpense) * 100 : 0,
    }));

    const debts = await getDebts(req.userId);
    const debtTotals = debts.reduce(
      (acc, debt) => {
        acc.totalAmount += debt.totalAmount;
        acc.paidAmount += debt.paidAmount;
        acc.remainingAmount += debt.remainingAmount;
        if (debt.isClosed) acc.closedCount += 1;
        return acc;
      },
      { totalAmount: 0, paidAmount: 0, remainingAmount: 0, closedCount: 0 },
    );
    const activeDebts = debts
      .filter((debt) => !debt.isClosed)
      .sort((a, b) => b.remainingAmount - a.remainingAmount || a.id - b.id);
    const stripPayments = ({ payments: _payments, ...rest }) => rest;

    const recent = (await db.all(`${TRANSACTION_SELECT} WHERE t.user_id = ? ORDER BY t.date DESC, t.id DESC LIMIT 8`, [req.userId])).map(mapTransaction);

    res.json({
      month,
      accounts,
      summary: {
        totalBalance,
        income: totals.income,
        expense: totals.expense,
        net: totals.income - totals.expense,
        prevIncome: previous.income,
        prevExpense: previous.expense,
        budget: req.user.monthly_budget ?? null,
      },
      series,
      expensesByCategory,
      debts: {
        totalAmount: debtTotals.totalAmount,
        paidAmount: debtTotals.paidAmount,
        remainingAmount: debtTotals.remainingAmount,
        progress: debtTotals.totalAmount > 0 ? Math.min(100, Math.round((debtTotals.paidAmount / debtTotals.totalAmount) * 10000) / 100) : 0,
        activeCount: activeDebts.length,
        closedCount: debtTotals.closedCount,
        top: activeDebts.slice(0, 3).map(stripPayments),
      },
      recentTransactions: recent,
    });
  });

  // ---------- Аналитика ----------
  app.get('/api/analytics', requireAuth, async (req, res) => {
    const range = req.query.months === undefined || req.query.months === '' ? 6 : Number(req.query.months);
    if (![6, 12].includes(range)) throw new HttpError(400, 'Доступны периоды 6 или 12 месяцев');
    const endMonth = currentMonth();
    const monthsList = lastMonths(endMonth, range);
    const start = `${monthsList[0]}-01`;
    const end = `${addMonths(endMonth, 1)}-01`;
    const series = await seriesForMonths(req.userId, monthsList);

    const totals = series.reduce((acc, item) => ({ income: acc.income + item.income, expense: acc.expense + item.expense }), {
      income: 0,
      expense: 0,
    });
    const net = totals.income - totals.expense;

    const expenseRows = await db.all(
      `SELECT category, SUM(amount) AS amount FROM transactions
       WHERE user_id = ? AND type = 'expense' AND date >= ? AND date < ?
       GROUP BY category ORDER BY amount DESC`,
      [req.userId, start, end],
    );
    const incomeRows = await db.all(
      `SELECT category, SUM(amount) AS amount FROM transactions
       WHERE user_id = ? AND type = 'income' AND date >= ? AND date < ?
       GROUP BY category ORDER BY amount DESC`,
      [req.userId, start, end],
    );

    const expensesByCategory = expenseRows.map((row) => ({
      category: row.category,
      label: CATEGORY_LABELS[row.category] ?? row.category ?? 'Прочее',
      color: categoryColor('expense', row.category),
      amount: row.amount,
      share: totals.expense > 0 ? (row.amount / totals.expense) * 100 : 0,
    }));
    const incomeByCategory = incomeRows.map((row) => ({
      category: row.category,
      label: CATEGORY_LABELS[row.category] ?? row.category ?? 'Прочее',
      color: categoryColor('income', row.category),
      amount: row.amount,
      share: totals.income > 0 ? (row.amount / totals.income) * 100 : 0,
    }));

    const largestExpenses = (
      await db.all(
        `${TRANSACTION_SELECT} WHERE t.user_id = ? AND t.type = 'expense' AND t.date >= ? AND t.date < ? ORDER BY t.amount DESC, t.date DESC LIMIT 5`,
        [req.userId, start, end],
      )
    ).map(mapTransaction);

    res.json({
      range,
      endMonth,
      series,
      totals: {
        income: totals.income,
        expense: totals.expense,
        net,
        avgIncome: Math.round(totals.income / range),
        avgExpense: Math.round(totals.expense / range),
        savingsRate: totals.income > 0 ? (net / totals.income) * 100 : null,
      },
      expensesByCategory,
      incomeByCategory,
      largestExpenses,
    });
  });

  // ---------- Работа и часы ----------
  function workEntryEarnings(minutes, hourlyRate) {
    if (hourlyRate === null || hourlyRate === undefined) return null;
    return Math.round((minutes * hourlyRate) / 60);
  }

  function mapWorkEntry(row, hourlyRate) {
    return {
      id: row.id,
      date: row.date,
      minutes: row.minutes,
      note: row.note ?? '',
      earnings: workEntryEarnings(row.minutes, hourlyRate),
      createdAt: row.created_at,
    };
  }

  function requireWorkMinutes(value) {
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      throw new HttpError(400, 'Количество минут должно быть целым числом');
    }
    if (value <= 0) throw new HttpError(400, 'Количество часов должно быть больше нуля');
    if (value > 1440) throw new HttpError(400, 'За один день нельзя указать больше 24 часов');
    return value;
  }

  async function getWorkRate(userId) {
    const row = await db.get('SELECT hourly_rate FROM work_settings WHERE user_id = ?', [userId]);
    return row?.hourly_rate ?? null;
  }

  async function getWorkEntry(userId, id, hourlyRate) {
    const row = await db.get('SELECT * FROM work_entries WHERE id = ? AND user_id = ?', [id, userId]);
    return row ? mapWorkEntry(row, hourlyRate) : null;
  }

  app.get('/api/work', requireAuth, async (req, res) => {
    const month = req.query.month === undefined || req.query.month === '' ? currentMonth() : req.query.month;
    if (!isMonthStr(month)) throw new HttpError(400, 'Некорректный месяц. Ожидается формат ГГГГ-ММ');
    const hourlyRate = await getWorkRate(req.userId);
    const rows = await db.all(
      'SELECT * FROM work_entries WHERE user_id = ? AND date >= ? AND date < ? ORDER BY date DESC, id DESC',
      [req.userId, `${month}-01`, `${addMonths(month, 1)}-01`],
    );
    const entries = rows.map((row) => mapWorkEntry(row, hourlyRate));
    const totalMinutes = entries.reduce((sum, entry) => sum + entry.minutes, 0);
    const workDays = entries.length;
    const earnings = hourlyRate === null ? null : entries.reduce((sum, entry) => sum + entry.earnings, 0);
    res.json({
      month,
      hourlyRate,
      summary: {
        totalMinutes,
        workDays,
        earnings,
        avgMinutesPerDay: workDays > 0 ? Math.round(totalMinutes / workDays) : 0,
        avgEarningsPerDay: workDays > 0 && earnings !== null ? Math.round(earnings / workDays) : null,
      },
      entries,
    });
  });

  app.patch('/api/work/settings', requireAuth, async (req, res) => {
    const hourlyRate = requireAmount(bodyOf(req).hourlyRate, 'Ставка за час');
    await db.run(
      'INSERT INTO work_settings (user_id, hourly_rate, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET hourly_rate = excluded.hourly_rate, updated_at = excluded.updated_at',
      [req.userId, hourlyRate, new Date().toISOString()],
    );
    res.json({ hourlyRate });
  });

  app.post('/api/work/entries', requireAuth, async (req, res) => {
    const body = bodyOf(req);
    const date = requireDate(body.date, 'Дата');
    const minutes = requireWorkMinutes(body.minutes);
    const note = optionalString(body.note, 'Комментарий', 200);
    const existing = await db.get('SELECT id FROM work_entries WHERE user_id = ? AND date = ?', [req.userId, date]);
    if (existing) throw new HttpError(409, 'За этот день уже есть запись. Отредактируйте её.');
    const result = await db.run('INSERT INTO work_entries (user_id, date, minutes, note, created_at) VALUES (?, ?, ?, ?, ?)', [
      req.userId,
      date,
      minutes,
      note,
      new Date().toISOString(),
    ]);
    const hourlyRate = await getWorkRate(req.userId);
    res.status(201).json({ entry: await getWorkEntry(req.userId, result.lastInsertRowid, hourlyRate) });
  });

  app.patch('/api/work/entries/:id', requireAuth, async (req, res) => {
    const id = parseId(req.params.id, 'Запись');
    const body = bodyOf(req);
    const existing = await db.get('SELECT * FROM work_entries WHERE id = ? AND user_id = ?', [id, req.userId]);
    if (!existing) throw new HttpError(404, 'Запись не найдена');
    const date = body.date !== undefined ? requireDate(body.date, 'Дата') : existing.date;
    const minutes = body.minutes !== undefined ? requireWorkMinutes(body.minutes) : existing.minutes;
    const note = body.note !== undefined ? optionalString(body.note, 'Комментарий', 200) : existing.note;
    if (date !== existing.date) {
      const conflict = await db.get('SELECT id FROM work_entries WHERE user_id = ? AND date = ? AND id <> ?', [req.userId, date, id]);
      if (conflict) throw new HttpError(409, 'За этот день уже есть запись. Отредактируйте её.');
    }
    await db.run('UPDATE work_entries SET date = ?, minutes = ?, note = ? WHERE id = ? AND user_id = ?', [date, minutes, note, id, req.userId]);
    const hourlyRate = await getWorkRate(req.userId);
    res.json({ entry: await getWorkEntry(req.userId, id, hourlyRate) });
  });

  app.delete('/api/work/entries/:id', requireAuth, async (req, res) => {
    const id = parseId(req.params.id, 'Запись');
    const existing = await db.get('SELECT id FROM work_entries WHERE id = ? AND user_id = ?', [id, req.userId]);
    if (!existing) throw new HttpError(404, 'Запись не найдена');
    await db.run('DELETE FROM work_entries WHERE id = ? AND user_id = ?', [id, req.userId]);
    res.json({ ok: true });
  });

  // Неизвестные API-маршруты — только JSON 404.
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Метод API не найден')));

  // ---------- Статика production-сборки ----------
  if (staticDir) {
    app.use(
      express.static(staticDir, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' || !req.accepts('html')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      return res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  // ---------- Обработка ошибок ----------
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ message: err.message, ...(err.fields ? { fields: err.fields } : {}) });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ message: 'Некорректный JSON в запросе' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ message: 'Слишком большой запрос' });
    const errorCode = String(err?.code ?? '');
    const errorMessage = String(err?.message ?? '');
    if (errorCode === 'ERR_SQLITE_CONSTRAINT_UNIQUE' || /UNIQUE constraint failed/i.test(errorMessage)) {
      return res.status(409).json({ message: 'Такая запись уже существует' });
    }
    console.error('[server error]', err);
    if (res.headersSent) return undefined;
    return res.status(500).json({ message: 'Что-то пошло не так. Попробуйте ещё раз.' });
  });

  return app;
}
