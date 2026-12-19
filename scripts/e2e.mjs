import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shotsDir = path.join(rootDir, 'screenshots');
fs.mkdirSync(shotsDir, { recursive: true });

const PORT = 3177;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const dbPath = path.join(os.tmpdir(), `cashflow-e2e-${Date.now()}.sqlite`);

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error('Не найден Chrome/Edge. Укажите CHROME_PATH.');
  return found;
}

async function waitForServer(url, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Сервер ещё запускается.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Сервер не ответил по адресу ${url}`);
}

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: rootDir,
  env: {
    ...process.env,
    PORT: String(PORT),
    DB_PATH: dbPath,
    TURSO_DATABASE_URL: '',
    TURSO_AUTH_TOKEN: '',
    SEED_DEMO: '1',
    DEMO_MODE: '1',
    NODE_ENV: 'production',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverLog = '';
server.stdout.on('data', (chunk) => {
  serverLog += chunk.toString();
});
server.stderr.on('data', (chunk) => {
  serverLog += chunk.toString();
});

const browserErrors = [];
let browser;

const shot = async (page, name, { fullPage = false } = {}) => {
  await page.screenshot({ path: path.join(shotsDir, name), fullPage });
};

async function waitText(page, text, { exact = false, timeout = 12000 } = {}) {
  const locator = page.getByText(text, { exact }).first();
  await locator.waitFor({ state: 'visible', timeout });
  return locator;
}

async function waitToast(page, text) {
  const toast = page.locator('.toast-message').filter({ hasText: text }).last();
  await toast.waitFor({ state: 'visible', timeout: 10000 });
  return toast;
}

async function waitLocatorText(page, selector, text, timeout = 8000) {
  await page.waitForFunction(
    ({ selector, text: expected }) => {
      const element = document.querySelector(selector);
      return Boolean(element) && element.innerText.replace(/[\u00A0\u202F]/g, ' ').includes(expected);
    },
    { selector, text },
    { timeout },
  );
}

async function modal(page) {
  const node = page.locator('.modal');
  await node.waitFor({ state: 'visible', timeout: 8000 });
  // Даём окну завершить анимацию появления, чтобы клики не приходились на движущийся футер.
  await page.waitForTimeout(320);
  return node;
}

async function closeModal(page) {
  const node = page.locator('.modal');
  await node.waitFor({ state: 'hidden', timeout: 8000 });
}

async function assertNoOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.clientWidth + 1,
    `${label}: горизонтальное переполнение ${metrics.scrollWidth} > ${metrics.clientWidth}`,
  );
}

function attachErrorCollectors(page, label) {
  page.on('pageerror', (error) => {
    browserErrors.push(`[${label}] pageerror: ${error.message}`);
  });
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (/status of 401|Failed to load resource: the server responded with a status of 401/i.test(text)) return;
    browserErrors.push(`[${label}] console: ${text}`);
  });
}

async function loginDemo(page) {
  await page.goto(`${BASE_URL}/login`);
  await waitText(page, 'Вход в личный кабинет');
  await page.getByRole('button', { name: 'Открыть демо-кабинет' }).click();
  await page.waitForFunction(() => location.pathname === '/');
  await waitText(page, 'Общий баланс');
}

async function desktopDemoFlow() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
  const page = await context.newPage();
  attachErrorCollectors(page, 'desktop-demo');

  // 1. Вход и обзор
  await page.goto(`${BASE_URL}/login`);
  await waitText(page, 'Вход в личный кабинет');
  await page.getByRole('button', { name: 'Открыть демо-кабинет' }).waitFor({ state: 'visible' });
  await assertNoOverflow(page, 'login desktop');
  await page.waitForTimeout(150);
  await shot(page, '01-login-desktop.png');
  await page.getByRole('button', { name: 'Открыть демо-кабинет' }).click();
  await page.waitForFunction(() => location.pathname === '/');
  await waitText(page, 'Общий баланс');
  await page.locator('.recharts-surface').first().waitFor({ state: 'visible' });
  await page.waitForTimeout(500);
  await assertNoOverflow(page, 'dashboard desktop');
  await shot(page, '02-dashboard-desktop.png', { fullPage: true });
  console.log('✓ Вход в демо-кабинет и обзор (desktop 1440)');

  const sidebar = page.locator('.sidebar');
  await sidebar.getByRole('link', { name: 'Операции', exact: true }).click();
  await waitText(page, 'По выбранным фильтрам');
  await page.locator('.tx-table').waitFor({ state: 'visible' });
  await assertNoOverflow(page, 'operations desktop');
  await shot(page, '03-operations-desktop.png');
  console.log('✓ Страница операций: таблица и фильтры');

  // 2. Добавление операции
  await page.locator('.page-head').getByRole('button', { name: 'Добавить операцию' }).click();
  let dialog = await modal(page);
  assert.equal(await dialog.getByRole('button', { name: 'Расход' }).getAttribute('aria-pressed'), 'true');
  await dialog.locator('.amount-input').fill('1234,50');
  await dialog.locator('input[placeholder="Например, продукты на неделю"]').fill('E2E тестовая покупка');
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Добавить операцию' }).click();
  await closeModal(page);
  await waitToast(page, 'Операция добавлена');
  await waitText(page, 'E2E тестовая покупка');
  const tableText = await page.locator('.tx-table').innerText();
  assert.match(tableText, /1\s234,50/);
  assert.match(await page.locator('.filter-summary-count').innerText(), /Найдено: 75/);

  // 3. Поиск и редактирование
  const searchInput = page.getByRole('searchbox', { name: 'Поиск по операциям' });
  await searchInput.fill('E2E');
  await page.locator('.filter-summary-count').filter({ hasText: 'Найдено: 1' }).waitFor({ state: 'visible' });
  assert.match(await page.locator('.tx-table').innerText(), /E2E тестовая покупка/);
  await page.locator('.tx-table').getByTitle('Редактировать').click();
  dialog = await modal(page);
  await dialog.locator('.amount-input').fill('2000');
  await dialog.getByRole('radio', { name: 'Развлечения' }).click();
  await dialog.locator('input[placeholder="Например, продукты на неделю"]').fill('E2E изменённая покупка');
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Сохранить изменения' }).click();
  await closeModal(page);
  await waitToast(page, 'Операция обновлена');
  await waitText(page, 'E2E изменённая покупка');
  const editedTableText = await page.locator('.tx-table').innerText();
  assert.match(editedTableText, /Развлечения/);
  assert.match(editedTableText, /2\s000/);
  assert.equal(await page.locator('.tx-table tbody tr').count(), 1);

  // 4. Удаление операции
  await page.locator('.tx-table').getByTitle('Удалить').click();
  dialog = await modal(page);
  assert.equal((await dialog.locator('.modal-title').innerText()).trim(), 'Удалить операцию?');
  await dialog.locator('.modal-actions').getByRole('button', { name: 'Удалить операцию' }).click();
  await closeModal(page);
  await waitToast(page, 'Операция удалена');
  await waitText(page, 'Ничего не найдено');
  await page.getByRole('button', { name: 'Сбросить фильтры' }).click();
  await page.locator('.filter-summary-count').filter({ hasText: 'Найдено: 74' }).waitFor({ state: 'visible' });
  assert.equal(await page.getByText('E2E изменённая покупка').count(), 0);
  console.log('✓ Операции: создание, поиск, редактирование и удаление');

  // 5. Долги: создание, частичные платежи, переплата, закрытие, редактирование и удаление платежа
  await sidebar.getByRole('link', { name: 'Долги', exact: true }).click();
  await waitText(page, 'Общий остаток по долгам');
  await page.waitForTimeout(400);
  await assertNoOverflow(page, 'debts desktop');
  await shot(page, '04-debts-desktop.png');
  await page.locator('.page-head').getByRole('button', { name: 'Добавить долг' }).click();
  dialog = await modal(page);
  await dialog.getByLabel(/Название долга/).fill('E2E Тестовый долг');
  await dialog.getByLabel(/Кому вы должны/).fill('Тестовый продавец');
  await dialog.getByLabel(/Общая сумма долга/).fill('10000');
  assert.equal(await dialog.getByLabel(/Ставка|Проценты|% годовых/).count(), 0, 'В форме долга не должно быть ставки или процентов');
  assert.match(await dialog.locator('.form-note').innerText(), /беспроцентные долги и рассрочки/);
  await dialog.getByLabel(/Заметка/).fill('Проверка платежей');
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Добавить долг' }).click();
  await closeModal(page);
  await waitToast(page, 'Долг добавлен');
  const debtCard = page.locator('.debt-card').filter({ hasText: 'E2E Тестовый долг' });
  await debtCard.waitFor({ state: 'visible' });
  let debtText = await debtCard.innerText();
  assert.match(debtText, /Активен/);
  assert.match(debtText, /10\s000,00/);
  assert.match(debtText, /0%/);
  assert.match(debtText, /Тестовый продавец/);
  assert.match(debtText, /Без процентов/);
  assert.ok(!/ставк|кредит|interest/i.test(debtText), 'В карточке долга не должно быть ставок или кредитов');

  await debtCard.getByRole('button', { name: 'Внести платёж' }).click();
  dialog = await modal(page);
  assert.equal((await dialog.locator('.modal-title').innerText()).trim(), 'Внести платёж');
  await dialog.locator('.amount-input').fill('2500');
  assert.match(await dialog.locator('.payment-preview').innerText(), /Остаток после платежа/);
  assert.match(await dialog.locator('.payment-preview').innerText(), /7\s500,00/);
  await dialog.getByRole('button', { name: '50%' }).click();
  assert.match(await dialog.locator('.payment-preview').innerText(), /5\s000,00/);
  await dialog.locator('.amount-input').fill('2500');
  await dialog.locator('input[placeholder="Например, платёж за декабрь"]').fill('Первый платёж');
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Внести платёж' }).click();
  await closeModal(page);
  await waitToast(page, 'Платёж внесён');
  await page.waitForTimeout(250);
  debtText = await debtCard.innerText();
  assert.match(debtText, /25%/);
  assert.match(debtText, /7\s500,00/);
  assert.match(debtText, /История платежей \(1\)/);
  assert.match(debtText, /Первый платёж/);
  await shot(page, '05-debt-payment-desktop.png');

  // Редактирование платежа
  await debtCard.locator('.payment-item').filter({ hasText: 'Первый платёж' }).getByTitle('Редактировать платёж').click();
  dialog = await modal(page);
  assert.equal((await dialog.locator('.modal-title').innerText()).trim(), 'Редактировать платёж');
  await dialog.locator('.amount-input').fill('4000');
  assert.match(await dialog.locator('.payment-preview').innerText(), /Остаток после изменения/);
  assert.match(await dialog.locator('.payment-preview').innerText(), /6\s000,00/);
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Сохранить изменения' }).click();
  await closeModal(page);
  await waitToast(page, 'Платёж обновлён');
  await page.waitForTimeout(250);
  debtText = await debtCard.innerText();
  assert.match(debtText, /40%/);
  assert.match(debtText, /6\s000,00/);

  // Переплата и полное погашение
  await debtCard.getByRole('button', { name: 'Внести платёж' }).click();
  dialog = await modal(page);
  await dialog.locator('.amount-input').fill('7000');
  assert.match(await dialog.locator('.payment-preview').innerText(), /Превышает доступную сумму на 1\s000,00/);
  await dialog.locator('input[placeholder="Например, платёж за декабрь"]').fill('Закрывающий платёж');
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Внести платёж' }).click();
  await dialog.locator('.field-error').filter({ hasText: 'Сумма больше доступного остатка' }).waitFor({ state: 'visible' });
  await dialog.locator('.amount-input').fill('6000');
  assert.match(await dialog.locator('.payment-preview').innerText(), /Долг будет полностью погашен/);
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Внести платёж' }).click();
  await closeModal(page);
  await waitToast(page, 'полностью погашен');
  await page.waitForTimeout(300);

  // В активных долг исчез — переключаемся на «Все» и проверяем статус
  await page.locator('.tabs-pills').getByRole('tab', { name: /Все/ }).click();
  await debtCard.waitFor({ state: 'visible' });
  debtText = await debtCard.innerText();
  assert.match(debtText, /Погашен/);
  assert.match(debtText, /100%/);
  assert.match(debtText, /Долг полностью погашен/);
  assert.equal(await debtCard.getByRole('button', { name: 'Внести платёж' }).count(), 0);
  await shot(page, '06-debt-closed-desktop.png');

  // Удаление закрывающего платежа возвращает долг в активные
  const closingRow = debtCard.locator('.payment-item').filter({ hasText: 'Закрывающий платёж' });
  await closingRow.getByTitle('Удалить платёж').click();
  dialog = await modal(page);
  assert.equal((await dialog.locator('.modal-title').innerText()).trim(), 'Удалить платёж?');
  await dialog.locator('.modal-actions').getByRole('button', { name: 'Удалить платёж' }).click();
  await closeModal(page);
  await waitToast(page, 'Платёж удалён');
  await page.waitForTimeout(350);
  debtText = await debtCard.innerText();
  assert.match(debtText, /Активен/);
  assert.match(debtText, /40%/);
  assert.match(debtText, /6\s000,00/);

  // Удаление долга
  await debtCard.getByRole('button', { name: 'Удалить', exact: true }).click();
  dialog = await modal(page);
  assert.equal((await dialog.locator('.modal-title').innerText()).trim(), 'Удалить долг?');
  await dialog.locator('.modal-actions').getByRole('button', { name: 'Удалить долг' }).click();
  await closeModal(page);
  await waitToast(page, 'Долг и история его платежей удалены');
  await page.waitForTimeout(350);
  assert.equal(await debtCard.count(), 0);
  await page.locator('.tabs-pills').getByRole('tab', { name: /Активные/ }).click();
  await waitText(page, 'Диван в рассрочку');
  console.log('✓ Долги: частичные платежи, прогресс, переплата, закрытие и удаление');

  // 6. Счета
  await sidebar.getByRole('link', { name: 'Счета', exact: true }).click();
  await waitText(page, 'Средства на всех счетах');
  await page.waitForTimeout(300);
  await assertNoOverflow(page, 'accounts desktop');
  await shot(page, '07-accounts-desktop.png');
  await page.locator('.page-head').getByRole('button', { name: 'Добавить счёт' }).click();
  dialog = await modal(page);
  await dialog.getByLabel(/Название счёта/).fill('E2E Копилка');
  await dialog.getByRole('radio', { name: 'Накопления' }).click();
  await dialog.getByRole('radio', { name: 'Цвет #8f5bc7' }).click();
  await dialog.getByLabel(/Начальный остаток/).fill('1500,50');
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Добавить счёт' }).click();
  await closeModal(page);
  await waitToast(page, 'Счёт добавлен');
  let accountCard = page.locator('.account-card').filter({ hasText: 'E2E Копилка' });
  await accountCard.waitFor({ state: 'visible' });
  let accountText = await accountCard.innerText();
  assert.match(accountText, /Накопления/);
  assert.match(accountText, /1\s500,50/);
  assert.match(accountText, /0 операций/);

  await accountCard.getByRole('button', { name: /Редактировать счёт/ }).click();
  dialog = await modal(page);
  await dialog.getByLabel(/Название счёта/).fill('E2E Копилка +');
  await dialog.getByLabel(/Начальный остаток/).fill('2000');
  assert.match(await dialog.innerText(), /Баланс после сохранения/);
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Сохранить изменения' }).click();
  await closeModal(page);
  await waitToast(page, 'Счёт обновлён');
  accountCard = page.locator('.account-card').filter({ hasText: 'E2E Копилка +' });
  await accountCard.waitFor({ state: 'visible' });
  accountText = await accountCard.innerText();
  assert.match(accountText, /2\s000,00/);

  await accountCard.getByRole('button', { name: /Удалить счёт/ }).click();
  dialog = await modal(page);
  assert.equal((await dialog.locator('.modal-title').innerText()).trim(), 'Удалить счёт?');
  await dialog.locator('.modal-actions').getByRole('button', { name: 'Удалить счёт' }).click();
  await closeModal(page);
  await waitToast(page, 'Счёт удалён');
  await page.waitForTimeout(350);
  assert.equal(await accountCard.count(), 0);

  // Счёт с операциями удалить нельзя — показываем понятное уведомление
  const mainCard = page.locator('.account-card').filter({ hasText: 'Основная карта' });
  await mainCard.getByRole('button', { name: /Удалить счёт/ }).click();
  await waitToast(page, 'По счёту есть операции');
  await page.waitForTimeout(250);
  assert.equal(await page.locator('.modal').count(), 0);
  console.log('✓ Счета: создание, редактирование, удаление и защита от удаления используемого счёта');

  // 7. Аналитика
  await sidebar.getByRole('link', { name: 'Аналитика', exact: true }).click();
  await waitText(page, 'Норма сбережений');
  await page.locator('.analytics-kpis').waitFor({ state: 'visible' });
  await page.waitForTimeout(500);
  await assertNoOverflow(page, 'analytics desktop');
  const analyticsBody = await page.locator('.analytics-content').innerText();
  assert.ok(!analyticsBody.includes('subscriptions'), 'Категория подписок должна иметь русскую подпись');
  assert.match(analyticsBody, /Подписки/);
  const yAxisBox = await page.locator('.analytics-chart-card .recharts-yAxis').boundingBox();
  const cardBox = await page.locator('.analytics-chart-card').boundingBox();
  assert.ok(yAxisBox && cardBox && yAxisBox.x >= cardBox.x - 1, 'Ось Y не должна выходить за карточку');
  await shot(page, '08-analytics-desktop.png', { fullPage: true });

  const rangeResponse = page.waitForResponse((response) => response.url().includes('/api/analytics?months=12') && response.ok());
  await page.getByRole('button', { name: '12 месяцев' }).click();
  await rangeResponse;
  await page.locator('.analytics-skeleton').waitFor({ state: 'hidden' });
  await waitText(page, 'Норма сбережений');
  await page.waitForTimeout(400);
  assert.equal(await page.getByRole('button', { name: '12 месяцев' }).getAttribute('aria-pressed'), 'true');
  await assertNoOverflow(page, 'analytics 12 months desktop');
  console.log('✓ Аналитика: 6 и 12 месяцев, русские категории, ось Y в пределах карточки');

  await context.close();
}

async function freshUserFlow() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
  const page = await context.newPage();
  attachErrorCollectors(page, 'fresh-user');
  const email = `maria.${Date.now()}@example.com`;
  const password = 'testpass123';

  await page.goto(`${BASE_URL}/login`);
  await waitText(page, 'Вход в личный кабинет');
  await page.getByRole('link', { name: 'Регистрация', exact: true }).click();
  await waitText(page, 'Начните вести финансы');
  await page.locator('input[name="name"]').fill('Мария');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await page.waitForFunction(() => location.pathname === '/');
  await waitText(page, 'Операций пока нет');
  assert.match(await page.locator('.page-title').innerText(), /Мария/);
  await page.waitForTimeout(300);
  await shot(page, '09-empty-dashboard-desktop.png', { fullPage: true });
  console.log('✓ Регистрация нового пользователя и пустой кабинет');

  // Доход 50 000
  await page.locator('.page-head').getByRole('button', { name: 'Добавить операцию' }).click();
  let dialog = await modal(page);
  await dialog.getByRole('button', { name: 'Доход', exact: true }).click();
  await dialog.locator('.amount-input').fill('50000');
  await dialog.getByLabel(/Комментарий/).fill('Зарплата');
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Добавить операцию' }).click();
  await closeModal(page);
  await waitToast(page, 'Операция добавлена');
  await page.waitForTimeout(350);

  // Расход 10 000 (жильё)
  await page.locator('.page-head').getByRole('button', { name: 'Добавить операцию' }).click();
  dialog = await modal(page);
  await dialog.locator('.amount-input').fill('10000');
  await dialog.getByRole('radio', { name: 'Жильё' }).click();
  await dialog.getByLabel(/Комментарий/).fill('Аренда');
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Добавить операцию' }).click();
  await closeModal(page);
  await waitToast(page, 'Операция добавлена');
  await page.waitForTimeout(500);
  let summaryText = await page.locator('.summary-grid').innerText();
  assert.match(summaryText, /50\s000,00/);
  assert.match(summaryText, /10\s000,00/);
  assert.match(summaryText, /40\s000,00/);

  // Долг 30 000 и первый платёж 10 000
  const sidebar = page.locator('.sidebar');
  await sidebar.getByRole('link', { name: 'Долги', exact: true }).click();
  await waitText(page, 'Долгов пока нет');
  await page.locator('.debt-empty').getByRole('button', { name: 'Добавить первый долг' }).click();
  dialog = await modal(page);
  await dialog.getByLabel(/Название долга/).fill('Долг Марии');
  await dialog.getByLabel(/Кому вы должны/).fill('Друг');
  await dialog.getByLabel(/Общая сумма долга/).fill('30000');
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Добавить долг' }).click();
  await closeModal(page);
  await waitToast(page, 'Долг добавлен');
  const card = page.locator('.debt-card').filter({ hasText: 'Долг Марии' });
  await card.waitFor({ state: 'visible' });
  await card.getByRole('button', { name: 'Внести платёж' }).click();
  dialog = await modal(page);
  await dialog.locator('.amount-input').fill('10000');
  await dialog.getByLabel(/Комментарий/).fill('Первый взнос');
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Внести платёж' }).click();
  await closeModal(page);
  await waitToast(page, 'Платёж внесён');
  await page.waitForTimeout(350);
  const debtText = await card.innerText();
  assert.match(debtText, /33%/);
  assert.match(debtText, /20\s000,00/);
  assert.match(debtText, /Первый взнос/);
  await shot(page, '10-debt-first-payment-desktop.png');

  // Настройки: имя и бюджет
  await sidebar.locator('a[aria-label="Настройки"]').click();
  await waitText(page, 'Профиль и валюта');
  await page.getByLabel(/^Имя/).fill('Мария Иванова');
  await page.getByLabel(/Бюджет расходов на месяц/).fill('40000');
  const saveButton = page.getByRole('button', { name: 'Сохранить изменения' });
  assert.equal(await saveButton.isDisabled(), false);
  await saveButton.click();
  await waitToast(page, 'Настройки сохранены');
  await page.waitForTimeout(250);
  assert.equal(await saveButton.isDisabled(), true);

  // Перезагрузка страницы: сессия и данные сохраняются
  await page.reload();
  await waitText(page, 'Профиль и валюта');
  assert.equal(new URL(page.url()).pathname, '/settings');
  assert.equal(await page.getByLabel(/^Имя/).inputValue(), 'Мария Иванова');
  assert.equal(await page.getByLabel(/Бюджет расходов на месяц/).inputValue(), '40000');

  await sidebar.getByRole('link', { name: 'Обзор', exact: true }).click();
  await waitText(page, 'Общий баланс');
  await page.waitForTimeout(500);
  const persistedSummary = await page.locator('.summary-grid').innerText();
  assert.match(await page.locator('.page-title').innerText(), /Мария/);
  assert.match(persistedSummary, /40\s000,00/);
  assert.match(persistedSummary, /50\s000,00/);
  assert.match(persistedSummary, /10\s000,00/);
  assert.match(persistedSummary, /25% бюджета/);
  assert.match(persistedSummary, /20\s000,00/);
  assert.match(persistedSummary, /33% выплачено/);
  const bodyText = await page.locator('.dashboard-content').innerText();
  assert.match(bodyText, /Аренда/);
  assert.match(bodyText, /Долг Марии/);

  await page.reload();
  await waitText(page, 'Общий баланс');
  await page.waitForTimeout(500);
  const afterReloadSummary = await page.locator('.summary-grid').innerText();
  assert.match(afterReloadSummary, /40\s000,00/);
  assert.match(afterReloadSummary, /25% бюджета/);
  assert.match(afterReloadSummary, /20\s000,00/);
  await shot(page, '11-user-dashboard-persisted-desktop.png', { fullPage: true });

  // Выход и защита маршрута
  await sidebar.getByRole('button', { name: 'Выйти из аккаунта' }).click();
  await page.waitForFunction(() => location.pathname === '/login');
  await waitText(page, 'Вход в личный кабинет');
  await page.goto(`${BASE_URL}/`);
  await page.waitForFunction(() => location.pathname === '/login');
  await waitText(page, 'Вход в личный кабинет');

  // Неверный пароль, затем успешный вход
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill('wrong-password');
  await page.getByRole('button', { name: 'Войти в кабинет' }).click();
  await waitText(page, 'Неверный email или пароль');
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: 'Войти в кабинет' }).click();
  await page.waitForFunction(() => location.pathname === '/');
  await waitText(page, 'Общий баланс');
  await page.waitForTimeout(500);
  assert.match(await page.locator('.page-title').innerText(), /Мария/);
  const afterLoginSummary = await page.locator('.summary-grid').innerText();
  assert.match(afterLoginSummary, /40\s000,00/);
  assert.match(afterLoginSummary, /25% бюджета/);
  assert.match(afterLoginSummary, /20\s000,00/);
  console.log('✓ Новый пользователь: данные, настройки и сессия сохраняются после перезагрузки, выхода и повторного входа');

  // Смена пароля и вход с новым паролем
  await sidebar.locator('a[aria-label="Настройки"]').click();
  await waitText(page, 'Профиль и валюта');
  await page.getByLabel(/Текущий пароль/).fill(password);
  await page.getByLabel(/^Новый пароль/).fill('newtestpass456');
  await page.getByLabel(/Повторите новый пароль/).fill('newtestpass456');
  await page.getByRole('button', { name: 'Изменить пароль' }).click();
  await waitToast(page, 'Пароль изменён');
  await sidebar.getByRole('button', { name: 'Выйти из аккаунта' }).click();
  await page.waitForFunction(() => location.pathname === '/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: 'Войти в кабинет' }).click();
  await waitText(page, 'Неверный email или пароль');
  await page.locator('input[name="password"]').fill('newtestpass456');
  await page.getByRole('button', { name: 'Войти в кабинет' }).click();
  await page.waitForFunction(() => location.pathname === '/');
  await waitText(page, 'Общий баланс');
  console.log('✓ Смена пароля: старый пароль больше не подходит, новый работает');

  await context.close();
}

async function workFlow() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
  const page = await context.newPage();
  attachErrorCollectors(page, 'work');
  const email = `work.${Date.now()}@example.com`;

  await page.goto(`${BASE_URL}/register`);
  await waitText(page, 'Начните вести финансы');
  await page.locator('input[name="name"]').fill('Тимур');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill('testpass123');
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await page.waitForFunction(() => location.pathname === '/');
  await waitText(page, 'Операций пока нет');

  const sidebar = page.locator('.sidebar');
  await sidebar.getByRole('link', { name: 'Работа', exact: true }).click();
  await waitText(page, 'Укажите ставку за час');
  await waitText(page, 'Пока нет отработанных дней');
  await page.waitForTimeout(300);
  await assertNoOverflow(page, 'work empty desktop');
  await shot(page, '20-work-empty-desktop.png');
  console.log('✓ Работа: пустая страница и баннер «Укажите ставку за час»');

  // Указываем ставку 500 ₽/час
  await page.locator('.work-rate-banner').getByRole('button', { name: 'Указать ставку' }).click();
  let dialog = await modal(page);
  assert.equal((await dialog.locator('.modal-title').innerText()).trim(), 'Ставка за час');
  await dialog.locator('#work-rate').fill('500');
  assert.match((await dialog.locator('.payment-preview').innerText()).replace(/[\u00A0\u202F]/g, ' '), /4 000,00/);
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Указать ставку' }).click();
  await closeModal(page);
  await waitToast(page, 'Ставка сохранена');
  await page.locator('.work-rate-banner').waitFor({ state: 'hidden' });
  await waitLocatorText(page, '.work-rate-card', '500');
  console.log('✓ Работа: ставка за час сохранена');

  // Первый рабочий день — 8 часов
  await page.locator('.page-head').getByRole('button', { name: 'Добавить день' }).click();
  dialog = await modal(page);
  assert.equal((await dialog.locator('.modal-title').innerText()).trim(), 'Новый рабочий день');
  await dialog.locator('#work-hours').fill('8');
  assert.match((await dialog.locator('.payment-preview').innerText()).replace(/[\u00A0\u202F]/g, ' '), /4 000,00/);
  await dialog.locator('input[placeholder="Например, ночная смена"]').fill('Дневная смена');
  await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Добавить день' }).click();
  await closeModal(page);
  await waitToast(page, 'Рабочий день добавлен');
  await waitLocatorText(page, '.work-earnings-card', '4 000,00');
  let earningsText = (await page.locator('.work-earnings-card').innerText()).replace(/[\u00A0\u202F]/g, ' ');
  assert.match(earningsText, /8 ч/);
  assert.match(earningsText, /1 рабочий день/);
  await page.locator('.work-entry').filter({ hasText: 'Дневная смена' }).waitFor({ state: 'visible' });

  const today = await page.evaluate(() => {
    const date = new Date();
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  });
  const firstOfMonth = `${today.slice(0, 8)}01`;
  const hasSecondDay = firstOfMonth !== today;

  if (hasSecondDay) {
    // Второй рабочий день — 7:30 (7 ч 30 мин)
    await page.locator('.page-head').getByRole('button', { name: 'Добавить день' }).click();
    dialog = await modal(page);
    await dialog.locator('input[type="date"]').fill(firstOfMonth);
    await dialog.getByRole('button', { name: '7:30', exact: true }).click();
    assert.match((await dialog.locator('.payment-preview').innerText()).replace(/[\u00A0\u202F]/g, ' '), /3 750,00/);
    await dialog.locator('input[placeholder="Например, ночная смена"]').fill('Ночная смена');
    await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Добавить день' }).click();
    await closeModal(page);
    await waitToast(page, 'Рабочий день добавлен');
    await waitLocatorText(page, '.work-earnings-card', '7 750,00');
    earningsText = (await page.locator('.work-earnings-card').innerText()).replace(/[\u00A0\u202F]/g, ' ');
    assert.match(earningsText, /15 ч 30 мин/);
    assert.match(earningsText, /2 рабочих дня/);
    assert.equal(await page.locator('.work-entry').count(), 2);
    await page.locator('.work-chart-card .recharts-bar-rectangle').first().waitFor({ state: 'visible' });
    await page.waitForTimeout(4500);
    await assertNoOverflow(page, 'work filled desktop');
    await shot(page, '21-work-filled-desktop.png', { fullPage: true });

    // Редактируем второй день: 7:30 → 9 часов
    await page.locator('.work-entry').filter({ hasText: 'Ночная смена' }).getByTitle('Редактировать').click();
    dialog = await modal(page);
    assert.equal((await dialog.locator('.modal-title').innerText()).trim(), 'Редактировать рабочий день');
    assert.equal(await dialog.locator('#work-hours').inputValue(), '7:30');
    await dialog.locator('#work-hours').fill('9');
    await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Сохранить изменения' }).click();
    await closeModal(page);
    await waitToast(page, 'Запись обновлена');
    await waitLocatorText(page, '.work-earnings-card', '8 500,00');
    await waitLocatorText(page, '.work-earnings-card', '17 ч');
    await page.locator('.work-entry').filter({ hasText: 'Ночная смена' }).filter({ hasText: '9 ч' }).waitFor({ state: 'visible' });

    // Меняем ставку на 600 ₽/час — заработок пересчитывается
    await page.locator('.work-rate-card').getByRole('button', { name: 'Изменить' }).click();
    dialog = await modal(page);
    assert.equal((await dialog.locator('.modal-title').innerText()).trim(), 'Изменить ставку за час');
    await dialog.locator('#work-rate').fill('600');
    assert.match((await dialog.locator('.payment-preview').innerText()).replace(/[\u00A0\u202F]/g, ' '), /4 800,00/);
    await dialog.locator('.modal-form-footer').getByRole('button', { name: 'Сохранить ставку' }).click();
    await closeModal(page);
    await waitToast(page, 'Заработок пересчитан');
    await waitLocatorText(page, '.work-earnings-card', '10 200,00');
    await waitLocatorText(page, '.work-earnings-card', '17 ч');

    // Удаляем второй день
    await page.locator('.work-entry').filter({ hasText: 'Ночная смена' }).getByTitle('Удалить').click();
    dialog = await modal(page);
    assert.equal((await dialog.locator('.modal-title').innerText()).trim(), 'Удалить рабочий день?');
    await dialog.locator('.modal-actions').getByRole('button', { name: 'Удалить запись' }).click();
    await closeModal(page);
    await waitToast(page, 'Запись удалена');
    await waitLocatorText(page, '.work-earnings-card', '4 800,00');
    await waitLocatorText(page, '.work-earnings-card', '1 рабочий день');
    await page.waitForTimeout(350);
    assert.equal(await page.locator('.work-entry').count(), 1);
    console.log('✓ Работа: 2 дня с разными часами, редактирование, пересчёт при смене ставки и удаление');
  } else {
    console.log('✓ Работа: ставка и первый рабочий день (второй день пропущен — сегодня 1-е число)');
  }

  await context.close();
}

async function mobileFlow() {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'ru-RU',
  });
  const page = await context.newPage();
  attachErrorCollectors(page, 'mobile');

  await page.goto(`${BASE_URL}/login`);
  await waitText(page, 'Вход в личный кабинет');
  await page.getByRole('button', { name: 'Открыть демо-кабинет' }).waitFor({ state: 'visible' });
  await assertNoOverflow(page, 'login mobile');
  await page.waitForTimeout(150);
  await shot(page, '12-login-mobile.png', { fullPage: true });
  await page.getByRole('button', { name: 'Открыть демо-кабинет' }).click();
  await page.waitForFunction(() => location.pathname === '/');
  await waitText(page, 'Общий баланс');
  await page.locator('.recharts-surface').first().waitFor({ state: 'visible' });
  await page.waitForTimeout(500);
  await assertNoOverflow(page, 'dashboard mobile');
  await shot(page, '13-dashboard-mobile.png', { fullPage: true });
  assert.ok(await page.locator('.bottom-nav').isVisible(), 'На мобильном должна быть нижняя навигация');
  assert.equal(await page.locator('.sidebar').isVisible(), false);
  console.log('✓ Мобильный обзор (390×844): без горизонтального переполнения');

  const bottomNav = page.locator('.bottom-nav');
  await bottomNav.getByRole('link', { name: 'Операции', exact: true }).click();
  await waitText(page, 'По выбранным фильтрам');
  await page.locator('.tx-mobile-card').first().waitFor({ state: 'visible' });
  await assertNoOverflow(page, 'operations mobile');
  assert.equal(await page.locator('.tx-table').isVisible(), false);
  await page.waitForTimeout(350);
  await shot(page, '14-operations-mobile.png', { fullPage: true });

  // Мобильное модальное окно новой операции
  await page.locator('.page-head').getByRole('button', { name: 'Добавить операцию' }).click();
  let dialog = await modal(page);
  await page.waitForTimeout(350);
  const modalBox = await dialog.boundingBox();
  assert.ok(modalBox && modalBox.x >= 0 && modalBox.x + modalBox.width <= 391, 'Модальное окно должно помещаться по ширине');
  assert.ok(modalBox.height <= 844, 'Модальное окно должно помещаться по высоте');
  await shot(page, '15-operation-modal-mobile.png');
  await dialog.getByRole('button', { name: 'Закрыть окно' }).click();
  await closeModal(page);

  await bottomNav.getByRole('link', { name: 'Долги', exact: true }).click();
  await waitText(page, 'Общий остаток по долгам');
  await page.waitForTimeout(350);
  await assertNoOverflow(page, 'debts mobile');
  await shot(page, '16-debts-mobile.png', { fullPage: true });
  const firstDebt = page.locator('.debt-card').first();
  await firstDebt.getByRole('button', { name: 'Внести платёж' }).click();
  dialog = await modal(page);
  await page.waitForTimeout(300);
  const payBox = await dialog.boundingBox();
  assert.ok(payBox && payBox.x >= 0 && payBox.x + payBox.width <= 391 && payBox.height <= 844, 'Окно платежа должно помещаться на экране');
  await shot(page, '17-payment-modal-mobile.png');
  await dialog.getByRole('button', { name: 'Отмена' }).click();
  await closeModal(page);

  await bottomNav.getByRole('link', { name: 'Счета', exact: true }).click();
  await waitText(page, 'Средства на всех счетах');
  await page.waitForTimeout(300);
  await assertNoOverflow(page, 'accounts mobile');

  await bottomNav.getByRole('link', { name: 'Аналитика', exact: true }).click();
  await waitText(page, 'Норма сбережений');
  await page.locator('.analytics-kpis').waitFor({ state: 'visible' });
  await page.waitForTimeout(550);
  await assertNoOverflow(page, 'analytics mobile');
  await shot(page, '18-analytics-mobile.png', { fullPage: true });

  await bottomNav.getByRole('link', { name: 'Работа', exact: true }).click();
  await waitText(page, 'Укажите ставку за час');
  await page.waitForTimeout(350);
  await assertNoOverflow(page, 'work mobile');
  await shot(page, '23-work-mobile.png', { fullPage: true });

  await page.locator('.mobile-header').getByRole('link', { name: 'Настройки профиля' }).click();
  await waitText(page, 'Профиль и валюта');
  await page.waitForTimeout(300);
  await assertNoOverflow(page, 'settings mobile');
  await shot(page, '19-settings-mobile.png', { fullPage: true });
  await page.waitForTimeout(200);
  console.log('✓ Мобильные страницы и модальные окна: переполнения нет');
  await context.close();
}

try {
  await waitForServer(`${BASE_URL}/login`);
  browser = await chromium.launch({ executablePath: findChrome(), headless: true });
  await desktopDemoFlow();
  await freshUserFlow();
  await workFlow();
  await mobileFlow();
  if (browserErrors.length > 0) {
    throw new Error(`Ошибки в браузере:\n${browserErrors.join('\n')}`);
  }
  console.log('\nВсе E2E-проверки пройдены. Скриншоты: screenshots/');
} catch (error) {
  console.error('\nE2E FAILED:', error?.stack || error);
  if (browserErrors.length > 0) console.error('Ошибки браузера:\n' + browserErrors.join('\n'));
  if (serverLog) console.error('Лог сервера:\n' + serverLog.slice(-2000));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  server.kill();
  await new Promise((resolve) => setTimeout(resolve, 400));
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(dbPath + suffix, { force: true });
    } catch {
      // Файл мог не создаться.
    }
  }
}
