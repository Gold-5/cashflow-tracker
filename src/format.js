export const MAX_AMOUNT_MINOR = 99_999_999_999_999;

const moneyFormatters = new Map();

function moneyFormatter(currency, decimals) {
  const key = `${currency}:${decimals}`;
  if (!moneyFormatters.has(key)) {
    moneyFormatters.set(
      key,
      new Intl.NumberFormat('ru-RU', {
        style: 'currency',
        currency,
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }),
    );
  }
  return moneyFormatters.get(key);
}

/** Форматирует сумму в копейках/центах в строку вида «12 345,50 ₽». */
export function formatMoney(minor, currency = 'RUB', { decimals = 2 } = {}) {
  const value = (Number(minor) || 0) / 100;
  return moneyFormatter(currency, decimals).format(value);
}

/** Для списков и подписей: целые суммы без «,00», дробные — с копейками. */
export function formatSmartMoney(minor, currency = 'RUB') {
  const value = Number(minor) || 0;
  return formatMoney(value, currency, { decimals: value % 100 === 0 ? 0 : 2 });
}

export function currencySymbol(currency = 'RUB') {
  try {
    const part = new Intl.NumberFormat('ru-RU', { style: 'currency', currency }).formatToParts(0).find((item) => item.type === 'currency');
    return part?.value ?? currency;
  } catch {
    return currency;
  }
}

export function currencyName(currency) {
  try {
    return new Intl.DisplayNames(['ru'], { type: 'currency' }).of(currency) ?? currency;
  } catch {
    return currency;
  }
}

export function formatCompactNumber(minor, { withCurrency = false, currency = 'RUB' } = {}) {
  const value = Math.abs(Number(minor) || 0) / 100;
  const sign = minor < 0 ? '−' : '';
  const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
  let result;
  if (value >= 1_000_000_000) result = `${number.format(value / 1_000_000_000)} млрд`;
  else if (value >= 1_000_000) result = `${number.format(value / 1_000_000)} млн`;
  else if (value >= 1_000) result = `${number.format(value / 1_000)} тыс.`;
  else result = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(value);
  return `${sign}${result}${withCurrency ? ` ${currencySymbol(currency)}` : ''}`;
}

export function formatCompactMoney(minor, currency = 'RUB') {
  return formatCompactNumber(minor, { withCurrency: true, currency });
}

const pad = (value) => String(value).padStart(2, '0');

export function todayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function currentMonthLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
}

export function parseDate(dateStr) {
  const [year, month, day] = String(dateStr).split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function formatDateShort(dateStr) {
  if (!dateStr) return '';
  const date = parseDate(dateStr);
  return new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
}

export function formatDateLong(dateStr, { year = true } = {}) {
  if (!dateStr) return '';
  const date = parseDate(dateStr);
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: year ? 'numeric' : undefined }).format(date);
}

export function formatDayMonth(dateStr) {
  if (!dateStr) return '';
  const date = parseDate(dateStr);
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(date).replace('.', '');
}

export function capitalize(text) {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function monthLabel(month, { short = false, year = true } = {}) {
  const [y, m] = String(month).split('-').map(Number);
  const date = new Date(y, m - 1, 1);
  const raw = new Intl.DateTimeFormat('ru-RU', { month: short ? 'short' : 'long', year: year ? 'numeric' : undefined }).format(date);
  return capitalize(raw.replace(/\s*г\.$/, '').replace(/\.$/, ''));
}

export function addMonthsToMonth(month, delta) {
  const [year, mon] = month.split('-').map(Number);
  const date = new Date(year, mon - 1 + delta, 1);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

export function formatPercent(value, digits = 0) {
  const number = Number(value) || 0;
  return `${number.toLocaleString('ru-RU', { maximumFractionDigits: digits, minimumFractionDigits: digits })}%`;
}

/** Переводит минуты в человекочитаемую длительность: 450 → «7 ч 30 мин», 480 → «8 ч». */
export function formatDuration(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) return `${rest} мин`;
  if (rest === 0) return `${hours} ч`;
  return `${hours} ч ${rest} мин`;
}

/** Минуты → значение для поля ввода: 480 → «8», 450 → «7:30». */
export function durationToInput(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? String(hours) : `${hours}:${String(rest).padStart(2, '0')}`;
}

/** Разбирает «8», «7,5», «7.5» или «7:30» в минуты. Возвращает null при ошибке. */
export function parseHoursToMinutes(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!text) return null;
  const colonMatch = text.match(/^(\d{1,2}):(\d{1,2})$/);
  if (colonMatch) {
    const hours = Number(colonMatch[1]);
    const mins = Number(colonMatch[2]);
    if (mins > 59) return null;
    const total = hours * 60 + mins;
    return total > 0 && total <= 1440 ? total : null;
  }
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(text)) return null;
  const hours = Number(text);
  if (!Number.isFinite(hours)) return null;
  const total = Math.round(hours * 60);
  return total > 0 && total <= 1440 ? total : null;
}

/** Оставляет в поле ввода часов только цифры и один разделитель (запятую или двоеточие). */
export function sanitizeHoursInput(value) {
  const text = String(value ?? '').replace(/[^\d:.,]/g, '').replace(/\./g, ',');
  if (text.includes(':')) {
    const [hoursPart, ...rest] = text.split(':');
    return `${hoursPart.replace(/[^\d]/g, '').slice(0, 2)}:${rest.join('').replace(/[^\d]/g, '').slice(0, 2)}`;
  }
  if (text.includes(',')) {
    const [hoursPart, ...rest] = text.split(',');
    return `${hoursPart.replace(/[^\d]/g, '').slice(0, 2)},${rest.join('').replace(/[^\d]/g, '').slice(0, 2)}`;
  }
  return text.replace(/[^\d]/g, '').slice(0, 2);
}

export function pluralize(count, one, few, many) {
  const abs = Math.abs(count) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last > 1 && last < 5) return few;
  if (last === 1) return one;
  return many;
}

/** Преобразует введённую пользователем сумму (в рублях/долларах) в копейки/центы. */
export function parseAmountInput(raw, { allowNegative = false, allowZero = true } = {}) {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.replace(/[\s\u00A0\u202F]/g, '').replace(/,/g, '.');
  if (allowNegative && cleaned.startsWith('-')) cleaned = `-${cleaned.slice(1).replace(/-/g, '')}`;
  if (!cleaned) return null;
  const pattern = allowNegative ? /^-?\d{1,12}(\.\d{1,2})?$/ : /^\d{1,12}(\.\d{1,2})?$/;
  if (!pattern.test(cleaned)) return null;
  const negative = cleaned.startsWith('-');
  const digits = negative ? cleaned.slice(1) : cleaned;
  const [integerPart, fractionPart = ''] = digits.split('.');
  const minor = Number(integerPart) * 100 + Number((fractionPart + '00').slice(0, 2));
  if (!Number.isSafeInteger(minor) || minor > MAX_AMOUNT_MINOR) return null;
  if (!allowZero && minor === 0) return null;
  return negative ? -minor : minor;
}

/** Оставляет в поле ввода только цифры, одну запятую и не больше двух знаков после неё. */
export function sanitizeAmountInput(value, { allowNegative = false } = {}) {
  let text = String(value ?? '').replace(/[^\d.,-]/g, '').replace(/\./g, ',');
  const negative = allowNegative && text.startsWith('-');
  text = text.replace(/-/g, '');
  const commaIndex = text.indexOf(',');
  if (commaIndex !== -1) {
    const integerPart = text.slice(0, commaIndex).replace(/,/g, '').slice(0, 12);
    const fractionPart = text.slice(commaIndex + 1).replace(/,/g, '').slice(0, 2);
    text = `${integerPart || '0'},${fractionPart}`;
  } else {
    text = text.slice(0, 12);
  }
  return `${negative ? '-' : ''}${text}`;
}

/** Переводит копейки в строку для поля ввода: 125050 → «1250,50», 120000 → «1200». */
export function amountToInput(minor, { allowNegative = false } = {}) {
  if (minor === null || minor === undefined) return '';
  const negative = Number(minor) < 0;
  if (negative && !allowNegative) return '';
  const abs = Math.abs(Number(minor));
  const integerPart = Math.floor(abs / 100);
  const fractionPart = abs % 100;
  return `${negative ? '-' : ''}${integerPart}${fractionPart ? `,${String(fractionPart).padStart(2, '0')}` : ''}`;
}

export function hexToRgba(hex, alpha) {
  if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return `rgba(29, 122, 95, ${alpha})`;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getInitials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  if (parts.length === 0) return 'Л';
  return parts.map((part) => part[0].toLocaleUpperCase('ru')).join('');
}

export function relativeDayLabel(dateStr) {
  if (!dateStr) return '';
  const today = todayLocal();
  if (dateStr === today) return 'Сегодня';
  const [y, m, d] = today.split('-').map(Number);
  const yesterday = new Date(y, m - 1, d - 1);
  const yesterdayStr = `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`;
  if (dateStr === yesterdayStr) return 'Вчера';
  return formatDayMonth(dateStr);
}
