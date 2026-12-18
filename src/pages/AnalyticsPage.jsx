import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChartColumn,
  ChartPie,
  CircleAlert,
  Coins,
  Percent,
  ReceiptText,
  RefreshCw,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { categoryColor, categoryIcon, categoryLabel } from '../constants.js';
import {
  formatDateLong,
  formatMoney,
  formatPercent,
  formatSmartMoney,
  hexToRgba,
  monthLabel,
} from '../format.js';
import { CashflowChart, CashflowLegend, DonutChart } from '../components/Charts.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { Skeleton } from '../components/Loaders.jsx';

const RANGE_OPTIONS = [6, 12];

function formatShare(share) {
  return formatPercent(share, share > 0 && share < 10 ? 1 : 0);
}

function formatSignedMoney(minor, currency) {
  if (minor === 0) return formatMoney(0, currency);
  return `${minor > 0 ? '+' : '−'}${formatMoney(Math.abs(minor), currency)}`;
}

function AnalyticsSkeleton() {
  return (
    <div className="analytics-skeleton" role="status" aria-label="Загрузка аналитики">
      <div className="analytics-kpis">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="card skeleton-summary-card">
            <Skeleton width="52%" height={14} />
            <Skeleton width="72%" height={32} style={{ marginTop: 20 }} />
            <Skeleton width="88%" height={12} style={{ marginTop: 22 }} />
          </div>
        ))}
      </div>
      <div className="analytics-main-grid">
        <div className="card skeleton-panel">
          <Skeleton width="36%" height={18} />
          <Skeleton width="100%" height={290} radius={16} style={{ marginTop: 26 }} />
        </div>
        <div className="card skeleton-panel">
          <Skeleton width="54%" height={18} />
          <Skeleton width={200} height={200} radius={999} style={{ margin: '30px auto 22px' }} />
          <Skeleton width="100%" height={14} />
          <Skeleton width="84%" height={14} style={{ marginTop: 12 }} />
        </div>
      </div>
      <div className="analytics-bottom-grid">
        {Array.from({ length: 2 }).map((_, index) => (
          <div key={index} className="card skeleton-panel">
            <Skeleton width="44%" height={18} />
            {Array.from({ length: 3 }).map((__, row) => (
              <Skeleton key={row} width="100%" height={46} radius={14} style={{ marginTop: 16 }} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function AnalyticsPage() {
  const { user } = useAuth();
  const currency = user.currency;

  const [range, setRange] = useState(6);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api(`/analytics?months=${range}`)
      .then((result) => {
        if (cancelled) return;
        setData(result);
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError.message || 'Не удалось загрузить аналитику. Попробуйте ещё раз.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [range, reloadKey]);

  const refresh = useCallback(() => setReloadKey((value) => value + 1), []);

  const firstMonth = data?.series[0]?.month;
  const lastMonth = data?.series[data.series.length - 1]?.month;

  return (
    <div className="page analytics-page">
      <header className="page-head">
        <div className="page-head-text">
          <h1 className="page-title">Аналитика</h1>
          <p className="page-subtitle">Посмотрите, откуда приходят деньги, на что они уходят и сколько остаётся.</p>
        </div>
        <div className="page-head-actions">
          <div className="range-toggle" role="group" aria-label="Период аналитики">
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                className={range === option ? 'is-active' : ''}
                aria-pressed={range === option}
                onClick={() => setRange(option)}
              >
                {option} месяцев
              </button>
            ))}
          </div>
        </div>
      </header>

      {loading ? <AnalyticsSkeleton /> : null}

      {!loading && error ? (
        <div className="card state-card">
          <span className="state-card-icon state-card-icon--error" aria-hidden="true">
            <CircleAlert size={28} />
          </span>
          <h2>Не удалось загрузить аналитику</h2>
          <p>{error}</p>
          <button type="button" className="btn btn--primary" onClick={refresh}>
            <RefreshCw size={17} aria-hidden="true" />
            Попробовать снова
          </button>
        </div>
      ) : null}

      {!loading && !error && data ? (
        <div className="analytics-content">
          <section className="analytics-kpis" aria-label="Ключевые показатели за период">
            <article className="card kpi-card">
              <div className="kpi-top">
                <span className="kpi-label">Средний доход в месяц</span>
                <span className="kpi-icon kpi-icon--income" aria-hidden="true">
                  <ArrowDownLeft size={19} />
                </span>
              </div>
              <strong className="kpi-value text-income">{formatMoney(data.totals.avgIncome, currency)}</strong>
              <span className="kpi-footnote">Всего за период: {formatSmartMoney(data.totals.income, currency)}</span>
            </article>

            <article className="card kpi-card">
              <div className="kpi-top">
                <span className="kpi-label">Средние расходы в месяц</span>
                <span className="kpi-icon kpi-icon--expense" aria-hidden="true">
                  <ArrowUpRight size={19} />
                </span>
              </div>
              <strong className="kpi-value">{formatMoney(data.totals.avgExpense, currency)}</strong>
              <span className="kpi-footnote">Всего за период: {formatSmartMoney(data.totals.expense, currency)}</span>
            </article>

            <article className="card kpi-card">
              <div className="kpi-top">
                <span className="kpi-label">Чистый поток</span>
                <span className="kpi-icon kpi-icon--net" aria-hidden="true">
                  <Coins size={19} />
                </span>
              </div>
              <strong className={`kpi-value ${data.totals.net > 0 ? 'text-income' : data.totals.net < 0 ? 'text-expense' : 'text-muted'}`}>
                {formatSignedMoney(data.totals.net, currency)}
              </strong>
              <span className="kpi-footnote">Доходы минус расходы за период</span>
            </article>

            <article className="card kpi-card">
              <div className="kpi-top">
                <span className="kpi-label">Норма сбережений</span>
                <span className="kpi-icon kpi-icon--rate" aria-hidden="true">
                  <Percent size={19} />
                </span>
              </div>
              <strong
                className={`kpi-value ${
                  data.totals.savingsRate === null ? 'text-muted' : data.totals.savingsRate >= 0 ? 'text-income' : 'text-expense'
                }`}
              >
                {data.totals.savingsRate === null ? '—' : formatPercent(data.totals.savingsRate, 1)}
              </strong>
              <span className="kpi-footnote">
                {data.totals.savingsRate === null
                  ? 'Нет доходов за период — показатель не рассчитан'
                  : 'Доля дохода, которая осталась после расходов'}
              </span>
            </article>
          </section>

          <div className="analytics-main-grid">
            <section className="card panel-card analytics-chart-card">
              <div className="panel-head">
                <div>
                  <h2 className="panel-title">Доходы и расходы</h2>
                  <p className="panel-subtitle">
                    {firstMonth && lastMonth
                      ? `${monthLabel(firstMonth).replace(/\s*г\.$/, '')} — ${monthLabel(lastMonth, { year: false })}`
                      : 'Динамика по месяцам'}
                  </p>
                </div>
                <CashflowLegend />
              </div>
              {data.series.some((item) => item.income > 0 || item.expense > 0) ? (
                <CashflowChart series={data.series} currency={currency} fill />
              ) : (
                <EmptyState
                  icon={ChartColumn}
                  title="Недостаточно данных для графика"
                  text="Добавьте доходы или расходы за выбранный период — здесь появится динамика по месяцам."
                />
              )}
            </section>

            <section className="card panel-card analytics-donut-card">
              <div className="panel-head">
                <div>
                  <h2 className="panel-title">Структура расходов</h2>
                  <p className="panel-subtitle">Куда уходят деньги за период</p>
                </div>
              </div>
              {data.expensesByCategory.length === 0 ? (
                <EmptyState
                  compact
                  icon={ChartPie}
                  title="Расходов за период нет"
                  text="Добавьте расход — здесь появится распределение трат по категориям."
                />
              ) : (
                <div className="donut-layout">
                  <DonutChart data={data.expensesByCategory} total={data.totals.expense} currency={currency} height={236} />
                  <ul className="category-legend category-legend--scroll" aria-label="Расходы по категориям за период">
                    {data.expensesByCategory.map((item) => (
                      <li key={item.category}>
                        <span className="category-legend-label">
                          <i style={{ backgroundColor: item.color }} aria-hidden="true" />
                          {item.label}
                        </span>
                        <span className="category-legend-value">
                          <strong>{formatSmartMoney(item.amount, currency)}</strong>
                          <span>{formatShare(item.share)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          </div>

          <div className="analytics-bottom-grid">
            <section className="card panel-card">
              <div className="panel-head">
                <div>
                  <h2 className="panel-title">Структура доходов</h2>
                  <p className="panel-subtitle">Откуда приходят деньги за период</p>
                </div>
              </div>
              {data.incomeByCategory.length === 0 ? (
                <EmptyState
                  compact
                  icon={ArrowDownLeft}
                  title="Доходов за период нет"
                  text="Добавьте доход, чтобы увидеть, из каких источников он складывается."
                />
              ) : (
                <ul className="income-structure">
                  {data.incomeByCategory.map((item) => (
                    <li key={item.category} className="income-row">
                      <div className="income-row-head">
                        <span className="income-row-label">
                          <i style={{ backgroundColor: item.color }} aria-hidden="true" />
                          {item.label}
                        </span>
                        <span className="income-row-value">
                          <strong>{formatSmartMoney(item.amount, currency)}</strong>
                          <span>{formatShare(item.share)}</span>
                        </span>
                      </div>
                      <div className="progress" aria-hidden="true">
                        <span className="progress-bar" style={{ width: `${Math.min(item.share, 100)}%`, backgroundColor: item.color }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card panel-card">
              <div className="panel-head">
                <div>
                  <h2 className="panel-title">Крупнейшие расходы</h2>
                  <p className="panel-subtitle">Самые заметные траты за период</p>
                </div>
              </div>
              {data.largestExpenses.length === 0 ? (
                <EmptyState
                  compact
                  icon={ReceiptText}
                  title="Расходов за период нет"
                  text="Здесь появятся самые крупные траты за выбранные месяцы."
                />
              ) : (
                <ul className="top-expense-list">
                  {data.largestExpenses.map((expense) => {
                    const Icon = categoryIcon('expense', expense.category);
                    const color = categoryColor('expense', expense.category);
                    return (
                      <li key={expense.id} className="top-expense-item">
                        <span className="tx-cat-icon" style={{ backgroundColor: hexToRgba(color, 0.13), color }} aria-hidden="true">
                          <Icon size={18} />
                        </span>
                        <div className="top-expense-info">
                          <strong>{expense.note || categoryLabel('expense', expense.category)}</strong>
                          <span>
                            {categoryLabel('expense', expense.category)} · {formatDateLong(expense.date, { year: false })}
                          </span>
                        </div>
                        <span className="top-expense-amount">
                          −{formatSmartMoney(expense.amount, currency)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>
      ) : null}
    </div>
  );
}
