import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  ChartColumn,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  HandCoins,
  PartyPopper,
  Plus,
  ReceiptText,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  WalletCards,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import {
  TRANSACTION_TYPE_META,
  categoryColor,
  categoryIcon,
  categoryLabel,
} from '../constants.js';
import {
  addMonthsToMonth,
  currentMonthLocal,
  formatDateLong,
  formatMoney,
  formatPercent,
  formatSmartMoney,
  hexToRgba,
  monthLabel,
  pluralize,
  relativeDayLabel,
} from '../format.js';
import { CashflowChart, CashflowLegend, DonutChart } from '../components/Charts.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { Skeleton } from '../components/Loaders.jsx';
import { TransactionFormModal } from '../components/TransactionFormModal.jsx';

function greetingForHour(hour) {
  if (hour >= 5 && hour < 12) return 'Доброе утро';
  if (hour >= 12 && hour < 18) return 'Добрый день';
  if (hour >= 18 && hour < 23) return 'Добрый вечер';
  return 'Доброй ночи';
}

function collapseCategories(items, max = 5) {
  if (items.length <= max) return items;
  const head = items.slice(0, max);
  const rest = items.slice(max);
  const amount = rest.reduce((sum, item) => sum + item.amount, 0);
  const share = rest.reduce((sum, item) => sum + item.share, 0);
  return [...head, { category: '__rest', label: 'Остальные категории', color: '#b7c3bd', amount, share }];
}

function DeltaNote({ current, previous, positiveIsGood, emptyPast, emptyNow, currency, periodLabel = 'к прошлому месяцу' }) {
  if (!previous) {
    return (
      <span className="metric-footnote">
        {current > 0 ? emptyPast : emptyNow}
      </span>
    );
  }
  const diff = ((current - previous) / previous) * 100;
  const rounded = Math.abs(diff) < 0.05 ? 0 : diff;
  const isGood = rounded === 0 ? null : rounded > 0 === positiveIsGood;
  const Icon = rounded >= 0 ? TrendingUp : TrendingDown;
  return (
    <div className="metric-delta">
      <span className={`delta-badge ${isGood === null ? 'is-neutral' : isGood ? 'is-good' : 'is-bad'}`}>
        <Icon size={14} aria-hidden="true" />
        {formatPercent(Math.abs(rounded), 1)}
      </span>
      <span className="metric-footnote">{periodLabel}</span>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="dashboard-skeleton" aria-label="Загрузка данных обзора" role="status">
      <div className="summary-grid">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="card skeleton-summary-card">
            <Skeleton width="45%" height={14} />
            <Skeleton width="70%" height={32} style={{ marginTop: 20 }} />
            <Skeleton width="90%" height={12} style={{ marginTop: 22 }} />
          </div>
        ))}
      </div>
      <div className="dash-columns">
        <div className="dash-col">
          <div className="card skeleton-panel">
            <Skeleton width="36%" height={18} />
            <Skeleton width="100%" height={230} radius={16} style={{ marginTop: 22 }} />
          </div>
          <div className="card skeleton-panel">
            <Skeleton width="32%" height={18} />
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} width="100%" height={52} radius={14} style={{ marginTop: 14 }} />
            ))}
          </div>
        </div>
        <div className="dash-col">
          <div className="card skeleton-panel">
            <Skeleton width="50%" height={18} />
            <Skeleton width={180} height={180} radius={999} style={{ margin: '28px auto 20px' }} />
            <Skeleton width="100%" height={14} />
            <Skeleton width="86%" height={14} style={{ marginTop: 12 }} />
          </div>
          <div className="card skeleton-panel">
            <Skeleton width="48%" height={18} />
            <Skeleton width="76%" height={30} style={{ marginTop: 22 }} />
            {Array.from({ length: 2 }).map((_, index) => (
              <Skeleton key={index} width="100%" height={56} radius={14} style={{ marginTop: 14 }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const toast = useToast();
  const currency = user.currency;
  const currentMonth = currentMonthLocal();

  const [month, setMonth] = useState(currentMonth);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [txModal, setTxModal] = useState({ open: false, transaction: null });

  useEffect(() => {
    let cancelled = false;
    if (!data) setLoading(true);
    api(`/dashboard?month=${month}`)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError('');
      })
      .catch((requestError) => {
        if (cancelled) return;
        setError(requestError.message || 'Не удалось загрузить обзор. Попробуйте ещё раз.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, reloadKey]);

  const refresh = useCallback(() => setReloadKey((value) => value + 1), []);

  const changeMonth = (delta) => {
    const next = addMonthsToMonth(month, delta);
    if (next > currentMonth) return;
    setData(null);
    setLoading(true);
    setError('');
    setMonth(next);
  };

  const openCreate = () => setTxModal({ open: true, transaction: null });
  const openEdit = (transaction) => setTxModal({ open: true, transaction });
  const closeModal = () => setTxModal({ open: false, transaction: null });

  const handleSaved = (transaction, mode) => {
    closeModal();
    toast.success(mode === 'created' ? 'Операция добавлена' : 'Операция обновлена');
    refresh();
  };

  const hour = new Date().getHours();
  const firstName = user.name.trim().split(/\s+/)[0] || user.name;
  const isCurrentMonth = month === currentMonth;

  return (
    <div className="page dashboard-page">
      <header className="page-head">
        <div className="page-head-text">
          <h1 className="page-title">
            {greetingForHour(hour)}, {firstName}!
          </h1>
          <p className="page-subtitle">Коротко о том, как идут ваши финансы.</p>
        </div>
        <div className="page-head-actions">
          <div className="month-switcher" role="group" aria-label="Выбор месяца">
            <button type="button" className="icon-btn" onClick={() => changeMonth(-1)} aria-label="Предыдущий месяц">
              <ChevronLeft size={18} />
            </button>
            <span className="month-switcher-label" aria-live="polite">
              {monthLabel(month).replace(/\s*г\.$/, '')}
            </span>
            <button
              type="button"
              className="icon-btn"
              onClick={() => changeMonth(1)}
              disabled={month >= currentMonth}
              aria-label="Следующий месяц"
            >
              <ChevronRight size={18} />
            </button>
          </div>
          <button type="button" className="btn btn--primary" onClick={openCreate}>
            <Plus size={18} aria-hidden="true" />
            Добавить операцию
          </button>
        </div>
      </header>

      {error && data ? (
        <div className="form-alert form-alert--error inline-alert" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="btn btn--secondary btn--sm" onClick={refresh}>
            <RefreshCw size={15} aria-hidden="true" />
            Повторить
          </button>
        </div>
      ) : null}

      {!data && loading ? <DashboardSkeleton /> : null}

      {!data && !loading && error ? (
        <div className="card state-card">
          <span className="state-card-icon state-card-icon--error" aria-hidden="true">
            <CircleAlert size={28} />
          </span>
          <h2>Не удалось загрузить обзор</h2>
          <p>{error}</p>
          <button type="button" className="btn btn--primary" onClick={refresh}>
            <RefreshCw size={17} aria-hidden="true" />
            Попробовать снова
          </button>
        </div>
      ) : null}

      {data ? (
        <div className="dashboard-content">
          {(() => {
            const { summary, series, expensesByCategory, debts, recentTransactions, accounts } = data;
            const hasSeries = series.some((item) => item.income > 0 || item.expense > 0);
            const categoryItems = collapseCategories(expensesByCategory, 5);
            const budget = summary.budget;
            const budgetShare = budget ? (summary.expense / budget) * 100 : 0;
            const budgetOver = budget !== null && summary.expense > budget;
            const hasDebts = debts.totalAmount > 0;
            const activeAccounts = accounts.slice(0, 3);
            const extraAccounts = accounts.length - activeAccounts.length;

            return (
              <>
                <section className="summary-grid" aria-label="Ключевые показатели">
                  <article className="card balance-card">
                    <div className="balance-card-head">
                      <div>
                        <span className="balance-label">Общий баланс</span>
                        <span className="balance-caption">На всех счетах</span>
                      </div>
                      <span className="balance-icon" aria-hidden="true">
                        <WalletCards size={20} />
                      </span>
                    </div>
                    <div className={`balance-value ${summary.totalBalance < 0 ? 'is-negative' : ''}`}>
                      {formatMoney(summary.totalBalance, currency)}
                    </div>
                    {accounts.length > 0 ? (
                      <div className="balance-accounts">
                        {activeAccounts.map((account) => (
                          <span key={account.id} className="balance-account-chip">
                            <i style={{ backgroundColor: account.color }} aria-hidden="true" />
                            {account.name}
                          </span>
                        ))}
                        {extraAccounts > 0 ? <span className="balance-account-more">+{extraAccounts}</span> : null}
                      </div>
                    ) : (
                      <span className="balance-caption">Добавьте первый счёт, чтобы учитывать деньги</span>
                    )}
                  </article>

                  <article className="card metric-card">
                    <div className="metric-top">
                      <span className="metric-label">Доходы за месяц</span>
                      <span className="metric-icon metric-icon--income" aria-hidden="true">
                        <ArrowDownLeft size={19} />
                      </span>
                    </div>
                    <div className="metric-value text-income">{formatMoney(summary.income, currency)}</div>
                    <div className="metric-footer">
                      <DeltaNote
                        current={summary.income}
                        previous={summary.prevIncome}
                        positiveIsGood
                        emptyPast="В прошлом месяце доходов не было"
                        emptyNow="Доходов в этом месяце пока нет"
                        currency={currency}
                      />
                    </div>
                  </article>

                  <article className="card metric-card">
                    <div className="metric-top">
                      <span className="metric-label">Расходы за месяц</span>
                      <span className="metric-icon metric-icon--expense" aria-hidden="true">
                        <ArrowUpRight size={19} />
                      </span>
                    </div>
                    <div className="metric-value">{formatMoney(summary.expense, currency)}</div>
                    <div className="metric-footer">
                      {budget ? (
                        <div className="budget-mini">
                          <div className="budget-mini-head">
                            <span className={budgetOver ? 'text-expense' : ''}>
                              {budgetOver ? `Бюджет превышен на ${formatSmartMoney(summary.expense - budget, currency)}` : `${formatPercent(budgetShare)} бюджета`}
                            </span>
                            <span className="metric-footnote">из {formatSmartMoney(budget, currency)}</span>
                          </div>
                          <div className="progress" aria-hidden="true">
                            <span
                              className={`progress-bar ${budgetOver ? 'progress-bar--danger' : budgetShare > 85 ? 'progress-bar--warning' : 'progress-bar--brand'}`}
                              style={{ width: `${Math.min(Math.max(budgetShare, 0), 100)}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="metric-delta metric-delta--wrap">
                          <DeltaNote
                            current={summary.expense}
                            previous={summary.prevExpense}
                            positiveIsGood={false}
                            emptyPast="В прошлом месяце расходов не было"
                            emptyNow="Расходов в этом месяце пока нет"
                            currency={currency}
                          />
                          <span className="metric-footnote">
                            Бюджет не задан ·{' '}
                            <Link to="/settings" className="text-link">
                              Настроить
                            </Link>
                          </span>
                        </div>
                      )}
                    </div>
                  </article>

                  <article className="card metric-card metric-card--debts">
                    <div className="metric-top">
                      <span className="metric-label">Долги</span>
                      <span className="metric-icon metric-icon--debt" aria-hidden="true">
                        <HandCoins size={19} />
                      </span>
                    </div>
                    {hasDebts ? (
                      <>
                        <div className="metric-value">{formatMoney(debts.remainingAmount, currency)}</div>
                        <div className="metric-footer">
                          <div className="budget-mini">
                            <div className="budget-mini-head">
                              <span>{formatPercent(debts.progress)} выплачено</span>
                              <span className="metric-footnote">
                                {debts.activeCount} {pluralize(debts.activeCount, 'активный долг', 'активных долга', 'активных долгов')}
                              </span>
                            </div>
                            <div className="progress" aria-hidden="true">
                              <span className="progress-bar progress-bar--gold" style={{ width: `${debts.progress}%` }} />
                            </div>
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="metric-value metric-value--muted">{formatMoney(0, currency)}</div>
                        <div className="metric-footer">
                          <span className="metric-footnote">
                            {debts.closedCount > 0 ? `Все долги погашены. Закрыто: ${debts.closedCount}.` : 'Долгов нет — отличный результат.'}
                          </span>
                        </div>
                      </>
                    )}
                  </article>
                </section>

                <div className="dash-columns">
                  <div className="dash-col">
                    <section className="card panel-card cashflow-card">
                      <div className="panel-head">
                        <div>
                          <h2 className="panel-title">Движение денег</h2>
                          <p className="panel-subtitle">Доходы и расходы за последние 6 месяцев</p>
                        </div>
                        <CashflowLegend />
                      </div>
                      {hasSeries ? (
                        <CashflowChart series={series} currency={currency} />
                      ) : (
                        <EmptyState
                          compact
                          icon={ChartColumn}
                          title="Пока нет данных для графика"
                          text="Добавьте доход или расход — здесь появится динамика по месяцам."
                          action={
                            <button type="button" className="btn btn--primary btn--sm" onClick={openCreate}>
                              <Plus size={16} aria-hidden="true" />
                              Добавить операцию
                            </button>
                          }
                        />
                      )}
                    </section>

                    <section className="card panel-card recent-card">
                      <div className="panel-head">
                        <div>
                          <h2 className="panel-title">Последние операции</h2>
                          <p className="panel-subtitle">Нажмите на операцию, чтобы изменить её</p>
                        </div>
                        <Link to="/operations" className="text-link panel-link">
                          Все операции
                          <ArrowRight size={15} aria-hidden="true" />
                        </Link>
                      </div>
                      {recentTransactions.length === 0 ? (
                        <EmptyState
                          icon={ReceiptText}
                          title="Операций пока нет"
                          text="Добавьте первый доход или расход — он появится здесь."
                          action={
                            <button type="button" className="btn btn--primary btn--sm" onClick={openCreate}>
                              <Plus size={16} aria-hidden="true" />
                              Добавить операцию
                            </button>
                          }
                        />
                      ) : (
                        <div className="tx-list">
                          {recentTransactions.map((tx) => {
                            const Icon = categoryIcon(tx.type, tx.category);
                            const color = tx.type === 'transfer' ? '#4c6fb8' : categoryColor(tx.type, tx.category);
                            const title = tx.type === 'transfer' ? 'Перевод' : categoryLabel(tx.type, tx.category);
                            const subtitle =
                              tx.type === 'transfer'
                                ? `${tx.accountName} → ${tx.toAccountName}`
                                : tx.accountName;
                            const prefix = tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : '';
                            return (
                              <button
                                key={tx.id}
                                type="button"
                                className="tx-row"
                                onClick={() => openEdit(tx)}
                                title="Нажмите, чтобы изменить операцию"
                              >
                                <span className="tx-icon" style={{ backgroundColor: hexToRgba(color, 0.13), color }} aria-hidden="true">
                                  <Icon size={18} />
                                </span>
                                <span className="tx-main">
                                  <span className="tx-title">{title}</span>
                                  <span className="tx-sub">
                                    {subtitle}
                                    {tx.note ? ` · ${tx.note}` : ''}
                                  </span>
                                </span>
                                <span className="tx-side">
                                  <span className={`tx-amount tx-amount--${tx.type}`}>
                                    {prefix}
                                    {formatSmartMoney(tx.amount, currency)}
                                  </span>
                                  <span className="tx-date" title={tx.date}>
                                    {relativeDayLabel(tx.date)}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  </div>

                  <div className="dash-col">
                    <section className="card panel-card categories-card">
                      <div className="panel-head">
                        <div>
                          <h2 className="panel-title">Расходы по категориям</h2>
                          <p className="panel-subtitle">Структура трат за выбранный месяц</p>
                        </div>
                      </div>
                      {expensesByCategory.length === 0 ? (
                        <EmptyState
                          compact
                          icon={ReceiptText}
                          title="Расходов за этот месяц нет"
                          text="Добавьте расход — здесь появится структура трат по категориям."
                        />
                      ) : (
                        <div className="donut-card-body">
                          <DonutChart data={categoryItems} total={summary.expense} currency={currency} />
                          <ul className="category-legend" aria-label="Расходы по категориям">
                            {categoryItems.map((item) => (
                              <li key={item.category}>
                                <span className="category-legend-label">
                                  <i style={{ backgroundColor: item.color }} aria-hidden="true" />
                                  {item.label}
                                </span>
                                <span className="category-legend-value">
                                  <strong>{formatSmartMoney(item.amount, currency)}</strong>
                                  <span>{formatPercent(item.share)}</span>
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </section>

                    <section className="card panel-card debts-preview-card">
                      <div className="panel-head">
                        <div>
                          <h2 className="panel-title">Долги под контролем</h2>
                          <p className="panel-subtitle">Остаток и прогресс погашения</p>
                        </div>
                        <Link to="/debts" className="text-link panel-link">
                          Все долги
                          <ArrowRight size={15} aria-hidden="true" />
                        </Link>
                      </div>
                      {debts.activeCount === 0 ? (
                        <EmptyState
                          compact
                          icon={PartyPopper}
                          title="Активных долгов нет"
                          text={
                            debts.closedCount > 0
                              ? `Закрыто долгов: ${debts.closedCount}. Так держать!`
                              : 'Когда появится долг, добавьте его — прогресс платежей будет здесь.'
                          }
                          action={
                            <Link to="/debts" className="btn btn--secondary btn--sm">
                              Перейти к долгам
                            </Link>
                          }
                        />
                      ) : (
                        <>
                          <div className="debt-overview-mini">
                            <div>
                              <span className="debt-overview-label">Осталось выплатить</span>
                              <strong className="debt-overview-value">{formatMoney(debts.remainingAmount, currency)}</strong>
                            </div>
                            <span className="percent-pill">{formatPercent(debts.progress)} выплачено</span>
                          </div>
                          <div className="progress" aria-hidden="true">
                            <span className="progress-bar progress-bar--brand" style={{ width: `${debts.progress}%` }} />
                          </div>
                          <div className="debt-mini-list">
                            {debts.top.map((debt) => (
                              <Link key={debt.id} to="/debts" className="debt-mini" title="Открыть долги">
                                <div className="debt-mini-top">
                                  <div className="debt-mini-name">
                                    <strong>{debt.title}</strong>
                                    <span>
                                      {[debt.creditor, debt.dueDate ? `до ${formatDateLong(debt.dueDate, { year: false })}` : '']
                                        .filter(Boolean)
                                        .join(' · ') || 'Без срока'}
                                    </span>
                                  </div>
                                  <span className="debt-mini-amount">{formatSmartMoney(debt.remainingAmount, currency)}</span>
                                </div>
                                <div className="debt-mini-progress">
                                  <div className="progress" aria-hidden="true">
                                    <span className="progress-bar progress-bar--gold" style={{ width: `${debt.progress}%` }} />
                                  </div>
                                  <span>{formatPercent(debt.progress)}</span>
                                </div>
                              </Link>
                            ))}
                          </div>
                          <div className="debt-mini-summary">
                            <span>
                              Выплачено {formatSmartMoney(debts.paidAmount, currency)} из {formatSmartMoney(debts.totalAmount, currency)}
                            </span>
                            <span>
                              {debts.activeCount} {pluralize(debts.activeCount, 'активный', 'активных', 'активных')}
                            </span>
                          </div>
                        </>
                      )}
                    </section>
                  </div>
                </div>

                <TransactionFormModal
                  open={txModal.open}
                  onClose={closeModal}
                  accounts={accounts}
                  transaction={txModal.transaction}
                  onSaved={handleSaved}
                />
              </>
            );
          })()}
        </div>
      ) : null}
    </div>
  );
}
