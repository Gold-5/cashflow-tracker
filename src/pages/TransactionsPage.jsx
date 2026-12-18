import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Pencil,
  Plus,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  WalletCards,
  X,
} from 'lucide-react';
import { api, apiDelete } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  TRANSACTION_TYPE_META,
  categoriesForType,
  categoryColor,
  categoryIcon,
  categoryLabel,
} from '../constants.js';
import { formatDateShort, formatSmartMoney, hexToRgba } from '../format.js';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { Skeleton } from '../components/Loaders.jsx';
import { TransactionFormModal } from '../components/TransactionFormModal.jsx';

const PAGE_SIZE = 10;
const ALL_CATEGORIES = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES.filter((item) => item.key !== 'other')];
const EMPTY_FILTERS = { search: '', type: '', accountId: '', category: '', from: '', to: '' };

function CategoryCell({ transaction }) {
  const Icon = categoryIcon(transaction.type, transaction.category);
  const color = transaction.type === 'transfer' ? '#4c6fb8' : categoryColor(transaction.type, transaction.category);
  const title = transaction.type === 'transfer' ? 'Перевод' : categoryLabel(transaction.type, transaction.category);
  const subtitle = transaction.note || (transaction.type === 'transfer' ? 'Между своими счетами' : 'Без комментария');
  return (
    <div className="tx-category">
      <span className="tx-cat-icon" style={{ backgroundColor: hexToRgba(color, 0.13), color }} aria-hidden="true">
        <Icon size={18} />
      </span>
      <div className="tx-cat-text">
        <strong>{title}</strong>
        <span title={subtitle}>{subtitle}</span>
      </div>
    </div>
  );
}

function AccountCell({ transaction }) {
  if (transaction.type === 'transfer') {
    return (
      <span className="tx-account-transfer">
        <span>{transaction.accountName}</span>
        <ArrowRight size={14} aria-hidden="true" />
        <span>{transaction.toAccountName}</span>
      </span>
    );
  }
  return (
    <span className="tx-account-name">
      <WalletCards size={15} aria-hidden="true" />
      {transaction.accountName}
    </span>
  );
}

function AmountCell({ transaction, currency }) {
  const prefix = transaction.type === 'income' ? '+' : transaction.type === 'expense' ? '−' : '';
  return (
    <span className={`tx-amount tx-amount--${transaction.type}`}>
      {prefix}
      {formatSmartMoney(transaction.amount, currency)}
    </span>
  );
}

export function TransactionsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const currency = user.currency;

  const [accounts, setAccounts] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [txModal, setTxModal] = useState({ open: false, transaction: null });
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api('/accounts')
      .then((result) => {
        if (!cancelled) setAccounts(result.accounts);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(filters.search.trim());
      setPage(0);
    }, 320);
    return () => clearTimeout(timer);
  }, [filters.search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');

    const params = new URLSearchParams();
    params.set('limit', String(PAGE_SIZE));
    params.set('offset', String(page * PAGE_SIZE));
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (filters.type) params.set('type', filters.type);
    if (filters.accountId) params.set('accountId', filters.accountId);
    if (filters.category) params.set('category', filters.category);
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);

    api(`/transactions?${params.toString()}`)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError.message || 'Не удалось загрузить операции. Попробуйте ещё раз.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, filters.type, filters.accountId, filters.category, filters.from, filters.to, page, reloadKey]);

  const refresh = useCallback(() => setReloadKey((value) => value + 1), []);

  const hasFilters = Boolean(
    filters.search.trim() || filters.type || filters.accountId || filters.category || filters.from || filters.to,
  );

  const categoryOptions =
    filters.type === 'income'
      ? INCOME_CATEGORIES
      : filters.type === 'expense'
        ? EXPENSE_CATEGORIES
        : filters.type === 'transfer'
          ? []
          : ALL_CATEGORIES;

  const updateFilter = (key, value) => {
    setFilters((current) => {
      const next = { ...current, [key]: value };
      if (key === 'type') {
        const allowed =
          value === 'income'
            ? INCOME_CATEGORIES
            : value === 'expense'
              ? EXPENSE_CATEGORIES
              : value === 'transfer'
                ? []
                : ALL_CATEGORIES;
        if (next.category && !allowed.some((item) => item.key === next.category)) next.category = '';
      }
      return next;
    });
    setPage(0);
  };

  const handleSearchChange = (value) => {
    updateFilter('search', value);
    if (value === '') setDebouncedSearch('');
  };

  const resetFilters = () => {
    setFilters(EMPTY_FILTERS);
    setDebouncedSearch('');
    setPage(0);
  };

  const openCreate = () => setTxModal({ open: true, transaction: null });
  const openEdit = (transaction) => setTxModal({ open: true, transaction });
  const closeModal = () => setTxModal({ open: false, transaction: null });

  const handleSaved = (transaction, mode) => {
    closeModal();
    toast.success(mode === 'created' ? 'Операция добавлена' : 'Операция обновлена');
    if (mode === 'created') setPage(0);
    refresh();
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await apiDelete(`/transactions/${deleteTarget.id}`);
      const wasLastOnPage = data?.items.length === 1;
      setDeleteTarget(null);
      toast.success('Операция удалена. Баланс счетов обновлён.');
      if (wasLastOnPage && page > 0) setPage((current) => current - 1);
      else refresh();
    } catch (requestError) {
      toast.error(requestError.message || 'Не удалось удалить операцию.');
    } finally {
      setDeleting(false);
    }
  };

  const total = data?.total ?? 0;
  const offset = page * PAGE_SIZE;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + (data?.items.length ?? 0), total);
  const showSkeleton = !data && loading;
  const showContent = Boolean(data) && !error;

  const goToPage = (nextPage) => {
    if (nextPage < 0 || nextPage >= totalPages || nextPage === page) return;
    setPage(nextPage);
  };

  return (
    <div className="page transactions-page">
      <header className="page-head">
        <div className="page-head-text">
          <h1 className="page-title">Операции</h1>
          <p className="page-subtitle">Все доходы, расходы и переводы — с поиском и удобными фильтрами.</p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn btn--primary" onClick={openCreate}>
            <Plus size={18} aria-hidden="true" />
            Добавить операцию
          </button>
        </div>
      </header>

      <section className="filters-card card" aria-label="Фильтры операций">
        <div className="filters-row">
          <label className="filter-field filter-field--search">
            <span className="filter-label">Поиск</span>
            <span className="search-input-wrap">
              <Search size={17} className="search-input-icon" aria-hidden="true" />
              <input
                type="search"
                value={filters.search}
                onChange={(event) => handleSearchChange(event.target.value)}
                placeholder="Заметка или категория"
                aria-label="Поиск по операциям"
                maxLength={100}
              />
              {filters.search ? (
                <button type="button" className="search-clear" onClick={() => handleSearchChange('')} aria-label="Очистить поиск">
                  <X size={15} />
                </button>
              ) : null}
            </span>
          </label>

          <label className="filter-field">
            <span className="filter-label">Тип</span>
            <span className="select-wrap">
              <select value={filters.type} onChange={(event) => updateFilter('type', event.target.value)} aria-label="Тип операции">
                <option value="">Все типы</option>
                {Object.entries(TRANSACTION_TYPE_META).map(([key, meta]) => (
                  <option key={key} value={key}>
                    {meta.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </span>
          </label>

          <label className="filter-field">
            <span className="filter-label">Счёт</span>
            <span className="select-wrap">
              <select value={filters.accountId} onChange={(event) => updateFilter('accountId', event.target.value)} aria-label="Счёт">
                <option value="">Все счета</option>
                {accounts.map((account) => (
                  <option key={account.id} value={String(account.id)}>
                    {account.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </span>
          </label>

          <label className="filter-field">
            <span className="filter-label">Категория</span>
            <span className="select-wrap">
              <select
                value={filters.category}
                onChange={(event) => updateFilter('category', event.target.value)}
                disabled={filters.type === 'transfer'}
                aria-label="Категория"
              >
                <option value="">{filters.type === 'transfer' ? 'Без категории' : 'Все категории'}</option>
                {categoryOptions.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </span>
          </label>

          <div className="filter-field filter-field--dates">
            <span className="filter-label">Период</span>
            <div className="date-range">
              <input
                type="date"
                value={filters.from}
                onChange={(event) => updateFilter('from', event.target.value)}
                aria-label="Дата начала"
                max={filters.to || undefined}
              />
              <span aria-hidden="true">—</span>
              <input
                type="date"
                value={filters.to}
                onChange={(event) => updateFilter('to', event.target.value)}
                aria-label="Дата окончания"
                min={filters.from || undefined}
              />
            </div>
          </div>

          <button type="button" className="btn btn--ghost filter-reset" onClick={resetFilters} disabled={!hasFilters}>
            <RotateCcw size={16} aria-hidden="true" />
            Сбросить
          </button>
        </div>
      </section>

      {showSkeleton ? (
        <>
          <div className="card filter-summary skeleton-summary">
            <Skeleton width={190} height={16} />
            <div className="filter-summary-grid">
              {Array.from({ length: 3 }).map((_, index) => (
                <Skeleton key={index} width="80%" height={30} />
              ))}
            </div>
          </div>
          <div className="card table-card">
            <div className="table-skeleton">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="table-skeleton-row">
                  <Skeleton width={78} height={14} />
                  <Skeleton width="36%" height={18} />
                  <Skeleton width="18%" height={14} />
                  <Skeleton width={100} height={18} />
                </div>
              ))}
            </div>
          </div>
        </>
      ) : null}

      {!showSkeleton ? (
        <>
          <section className={`card filter-summary ${loading ? 'is-refreshing' : ''}`.trim()} aria-label="Итоги по выбранным фильтрам">
            <div className="filter-summary-head">
              <span className="filter-summary-title">По выбранным фильтрам</span>
              <span className="filter-summary-count">Найдено: {total}</span>
            </div>
            <div className="filter-summary-grid">
              <div className="summary-metric">
                <span className="summary-metric-icon summary-metric-icon--income" aria-hidden="true">
                  <ArrowDownLeft size={18} />
                </span>
                <div>
                  <span className="summary-metric-label">Доходы</span>
                  <strong className="text-income">+{formatSmartMoney(data?.summary.income ?? 0, currency)}</strong>
                </div>
              </div>
              <div className="summary-metric">
                <span className="summary-metric-icon summary-metric-icon--expense" aria-hidden="true">
                  <ArrowUpRight size={18} />
                </span>
                <div>
                  <span className="summary-metric-label">Расходы</span>
                  <strong className="text-expense">−{formatSmartMoney(data?.summary.expense ?? 0, currency)}</strong>
                </div>
              </div>
              <div className="summary-metric">
                <span className="summary-metric-icon summary-metric-icon--transfer" aria-hidden="true">
                  <ArrowLeftRight size={18} />
                </span>
                <div>
                  <span className="summary-metric-label">Переводы</span>
                  <strong>{formatSmartMoney(data?.summary.transfer ?? 0, currency)}</strong>
                </div>
              </div>
            </div>
          </section>

          <section className={`card table-card ${loading && data ? 'is-refreshing' : ''}`.trim()} aria-label="Список операций">
            {error ? (
              <div className="state-card state-card--embedded">
                <span className="state-card-icon state-card-icon--error" aria-hidden="true">
                  <CircleAlert size={26} />
                </span>
                <h2>Не удалось загрузить операции</h2>
                <p>{error}</p>
                <div className="state-card-actions">
                  <button type="button" className="btn btn--primary" onClick={refresh}>
                    <RefreshCw size={16} aria-hidden="true" />
                    Попробовать снова
                  </button>
                  {hasFilters ? (
                    <button type="button" className="btn btn--secondary" onClick={resetFilters}>
                      Сбросить фильтры
                    </button>
                  ) : null}
                </div>
              </div>
            ) : data && data.items.length === 0 ? (
              hasFilters ? (
                <EmptyState
                  icon={Search}
                  title="Ничего не найдено"
                  text="Попробуйте изменить запрос или сбросить фильтры — возможно, операция есть в другом периоде."
                  action={
                    <button type="button" className="btn btn--secondary" onClick={resetFilters}>
                      <RotateCcw size={16} aria-hidden="true" />
                      Сбросить фильтры
                    </button>
                  }
                />
              ) : (
                <EmptyState
                  icon={ReceiptText}
                  title="Операций пока нет"
                  text="Добавьте первый доход или расход — он появится в этом списке, а баланс счетов пересчитается автоматически."
                  action={
                    <button type="button" className="btn btn--primary" onClick={openCreate}>
                      <Plus size={17} aria-hidden="true" />
                      Добавить операцию
                    </button>
                  }
                />
              )
            ) : data ? (
              <>
                <div className="table-wrap">
                  <table className="tx-table">
                    <thead>
                      <tr>
                        <th scope="col">Дата</th>
                        <th scope="col">Категория и комментарий</th>
                        <th scope="col">Счёт</th>
                        <th scope="col" className="tx-table-amount">
                          Сумма
                        </th>
                        <th scope="col" aria-label="Действия" />
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((transaction) => (
                        <tr key={transaction.id}>
                          <td>
                            <time dateTime={transaction.date} className="tx-date-cell">
                              {formatDateShort(transaction.date)}
                            </time>
                          </td>
                          <td>
                            <CategoryCell transaction={transaction} />
                          </td>
                          <td>
                            <AccountCell transaction={transaction} />
                          </td>
                          <td className="tx-table-amount">
                            <AmountCell transaction={transaction} currency={currency} />
                          </td>
                          <td>
                            <div className="row-actions">
                              <button
                                type="button"
                                className="icon-btn icon-btn--sm"
                                onClick={() => openEdit(transaction)}
                                aria-label={`Редактировать операцию: ${categoryLabel(transaction.type, transaction.category) || 'Перевод'}`}
                                title="Редактировать"
                              >
                                <Pencil size={16} />
                              </button>
                              <button
                                type="button"
                                className="icon-btn icon-btn--sm icon-btn--danger"
                                onClick={() => setDeleteTarget(transaction)}
                                aria-label={`Удалить операцию: ${categoryLabel(transaction.type, transaction.category) || 'Перевод'}`}
                                title="Удалить"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="tx-mobile-list">
                  {data.items.map((transaction) => (
                    <article key={transaction.id} className="tx-mobile-card">
                      <div className="tx-mobile-top">
                        <CategoryCell transaction={transaction} />
                        <AmountCell transaction={transaction} currency={currency} />
                      </div>
                      <div className="tx-mobile-bottom">
                        <div className="tx-mobile-meta">
                          <span className="tx-date-cell">{formatDateShort(transaction.date)}</span>
                          <AccountCell transaction={transaction} />
                        </div>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="icon-btn icon-btn--sm"
                            onClick={() => openEdit(transaction)}
                            aria-label="Редактировать операцию"
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn--sm icon-btn--danger"
                            onClick={() => setDeleteTarget(transaction)}
                            aria-label="Удалить операцию"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>

                <div className="table-footer">
                  <span className="table-footer-info">
                    {total === 0 ? 'Нет операций' : `Показаны ${rangeStart}–${rangeEnd} из ${total}`}
                  </span>
                  <div className="pagination" aria-label="Постраничная навигация">
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => goToPage(page - 1)}
                      disabled={page <= 0 || loading}
                      aria-label="Предыдущая страница"
                    >
                      <ChevronLeft size={16} aria-hidden="true" />
                      Назад
                    </button>
                    <span className="pagination-info">
                      Страница {page + 1} из {totalPages}
                    </span>
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => goToPage(page + 1)}
                      disabled={page >= totalPages - 1 || loading}
                      aria-label="Следующая страница"
                    >
                      Вперёд
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </>
            ) : null}
          </section>
        </>
      ) : null}

      <TransactionFormModal
        open={txModal.open}
        onClose={closeModal}
        accounts={accounts}
        transaction={txModal.transaction}
        onSaved={handleSaved}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
        title="Удалить операцию?"
        description={
          deleteTarget
            ? `Операция «${categoryLabel(deleteTarget.type, deleteTarget.category) || 'Перевод'}» на сумму ${formatSmartMoney(deleteTarget.amount, currency)} будет удалена безвозвратно. Баланс счетов пересчитается автоматически.`
            : ''
        }
        confirmLabel="Удалить операцию"
        loading={deleting}
      />
    </div>
  );
}
