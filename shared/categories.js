export const EXPENSE_CATEGORIES = [
  { key: 'groceries', label: 'Продукты', color: '#2f9e6f' },
  { key: 'transport', label: 'Транспорт', color: '#4c7bd9' },
  { key: 'housing', label: 'Жильё', color: '#e07a3f' },
  { key: 'utilities', label: 'Коммуналка', color: '#d9aa3c' },
  { key: 'health', label: 'Здоровье', color: '#d9564a' },
  { key: 'entertainment', label: 'Развлечения', color: '#8f6ad8' },
  { key: 'education', label: 'Образование', color: '#2f9aa8' },
  { key: 'shopping', label: 'Покупки', color: '#d25f9b' },
  { key: 'travel', label: 'Путешествия', color: '#3b8fd4' },
  { key: 'restaurants', label: 'Кафе и рестораны', color: '#ef8a62' },
  { key: 'subscriptions', label: 'Подписки', color: '#7d9140' },
  { key: 'other', label: 'Прочее', color: '#8b9a94' },
];

export const INCOME_CATEGORIES = [
  { key: 'salary', label: 'Зарплата', color: '#2f9e6f' },
  { key: 'freelance', label: 'Фриланс', color: '#4c7bd9' },
  { key: 'investments', label: 'Инвестиции', color: '#8f6ad8' },
  { key: 'cashback', label: 'Кэшбэк', color: '#d9aa3c' },
  { key: 'gifts', label: 'Подарки', color: '#e07a3f' },
  { key: 'other', label: 'Прочее', color: '#8b9a94' },
];

export const CATEGORY_LABELS = Object.fromEntries(
  [...INCOME_CATEGORIES, ...EXPENSE_CATEGORIES].map((category) => [category.key, category.label]),
);

export function categoriesForType(type) {
  if (type === 'income') return INCOME_CATEGORIES;
  if (type === 'expense') return EXPENSE_CATEGORIES;
  return [];
}

export function categoryColor(type, key) {
  const list = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  return list.find((category) => category.key === key)?.color ?? '#8b9a94';
}

export function categoryLabel(type, key) {
  const list = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  return list.find((category) => category.key === key)?.label ?? key ?? '';
}
