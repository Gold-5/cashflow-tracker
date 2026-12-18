import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  BriefcaseBusiness,
  BusFront,
  Clapperboard,
  CreditCard,
  Gift,
  GraduationCap,
  HeartPulse,
  House,
  Laptop,
  Lightbulb,
  Percent,
  PiggyBank,
  Plane,
  Shapes,
  ShoppingBag,
  ShoppingBasket,
  TrendingUp,
  Tv,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';

export const CURRENCY_CODES = ['RUB', 'USD', 'EUR', 'BYN', 'KZT', 'UAH', 'GEL', 'AMD', 'TRY', 'GBP', 'PLN', 'CZK', 'AED'];

export const ACCOUNT_TYPE_META = {
  card: { label: 'Карта', icon: CreditCard },
  cash: { label: 'Наличные', icon: Banknote },
  savings: { label: 'Накопления', icon: PiggyBank },
  other: { label: 'Другой', icon: Wallet },
};

export const ACCOUNT_COLORS = ['#1d7a5f', '#566bd4', '#d98b2b', '#c2554f', '#8f5bc7', '#2b8a9e', '#394b59', '#b8862e'];

export const TRANSACTION_TYPE_META = {
  income: { label: 'Доход', color: '#1d7a5f', soft: '#e7f4ee', icon: ArrowDownLeft },
  expense: { label: 'Расход', color: '#c9584d', soft: '#fcece9', icon: ArrowUpRight },
  transfer: { label: 'Перевод', color: '#4c6fb8', soft: '#eaf0fb', icon: ArrowLeftRight },
};

const EXPENSE_ICONS = {
  groceries: ShoppingBasket,
  transport: BusFront,
  housing: House,
  utilities: Lightbulb,
  health: HeartPulse,
  entertainment: Clapperboard,
  education: GraduationCap,
  shopping: ShoppingBag,
  travel: Plane,
  restaurants: UtensilsCrossed,
  subscriptions: Tv,
  other: Shapes,
};

const INCOME_ICONS = {
  salary: BriefcaseBusiness,
  freelance: Laptop,
  investments: TrendingUp,
  cashback: Percent,
  gifts: Gift,
  other: Shapes,
};

export function categoryIcon(type, key) {
  if (type === 'income') return INCOME_ICONS[key] ?? Shapes;
  if (type === 'transfer') return ArrowLeftRight;
  return EXPENSE_ICONS[key] ?? Shapes;
}

export const SORTED_CURRENCY_CODES = CURRENCY_CODES;

export { EXPENSE_CATEGORIES, INCOME_CATEGORIES, categoriesForType, categoryColor, categoryLabel, CATEGORY_LABELS } from '../shared/categories.js';
