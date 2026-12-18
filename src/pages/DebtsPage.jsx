import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  HandCoins,
  History,
  PartyPopper,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { api, apiDelete } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import {
  formatDateLong,
  formatMoney,
  formatPercent,
  formatSmartMoney,
  parseDate,
  pluralize,
  todayLocal,
} from '../format.js';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { DebtFormModal } from '../components/DebtFormModal.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { Skeleton } from '../components/Loaders.jsx';
import { PaymentModal } from '../components/PaymentModal.jsx';

const FILTERS = [
  { key: 'active', label: 'Активные' },
  { key: 'closed', label: 'Погашенные' },
  { key: 'all', label: 'Все' },
];

function dueMeta(debt) {
  if (!debt.dueDate) return null;
  const readable = formatDateLong(debt.dueDate, { year: false });
  if (debt.isClosed) return { label: `до ${readable}`, tone: 'muted' };
  const diff = Math.round((parseDate(debt.dueDate).getTime() - parseDate(todayLocal()).getTime()) / 86_400_000);
  if (diff < 0) return { label: `просрочено на ${-diff} ${pluralize(-diff, 'день', 'дня', 'дней')}`, tone: 'danger' };
  if (diff === 0) return { label: 'срок сегодня', tone: 'warning' };
  if (diff <= 7) return { label: `осталось ${diff} ${pluralize(diff, 'день', 'дня', 'дней')}`, tone: 'warning' };
  return { label: `до ${readable}`, tone: 'muted' };
}

function DebtsSkeleton() {
  return (
    <div className="debts-skeleton" role="status" aria-label="Загрузка долгов">
      <div className="card skeleton-panel">
        <div className="skeleton-debt-overview">
          <div>
            <Skeleton width={190} height={14} />
            <Skeleton width={260} height={38} style={{ marginTop: 16 }} />
            <Skeleton width={220} height={13} style={{ marginTop: 16 }} />
          </div>
          <div>
            <Skeleton width="100%" height={16} />
            <Skeleton width="100%" height={10} radius={999} style={{ marginTop: 18 }} />
            <Skeleton width="80%" height={32} style={{ marginTop: 22 }} />
          </div>
        </div>
      </div>
      {Array.from({ length: 2 }).map((_, index) => (
        <div key={index} className="card skeleton-panel">
          <div className="skeleton-debt-card-head">
            <Skeleton width={44} height={44} radius={14} />
            <div style={{ flex: 1 }}>
              <Skeleton width="38%" height={18} />
              <Skeleton width="55%" height={12} style={{ marginTop: 10 }} />
            </div>
          </div>
          <Skeleton width="100%" height={62} radius={16} style={{ marginTop: 22 }} />
          <Skeleton width="100%" height={10} radius={999} style={{ marginTop: 20 }} />
          <Skeleton width="46%" height={38} radius={12} style={{ marginTop: 22 }} />
        </div>
      ))}
    </div>
  );
}

export function DebtsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const currency = user.currency;

  const [debts, setDebts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [filter, setFilter] = useState('active');
  const [expanded, setExpanded] = useState(() => new Set());
  const [debtModal, setDebtModal] = useState({ open: false, debt: null });
  const [paymentModal, setPaymentModal] = useState({ open: false, debt: null, payment: null });
  const [deleteDebtTarget, setDeleteDebtTarget] = useState(null);
  const [deletePaymentTarget, setDeletePaymentTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!debts) setLoading(true);
    api('/debts')
      .then((result) => {
        if (cancelled) return;
        setDebts(result.debts);
        setError('');
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError.message || 'Не удалось загрузить долги. Попробуйте ещё раз.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  const refresh = useCallback(() => setReloadKey((value) => value + 1), []);

  const { activeDebts, closedDebts, summary } = useMemo(() => {
    const list = debts ?? [];
    const base = { totalAmount: 0, paidAmount: 0, remainingAmount: 0, activeCount: 0, closedCount: 0, progress: 0 };
    for (const debt of list) {
      base.totalAmount += debt.totalAmount;
      base.paidAmount += debt.paidAmount;
      base.remainingAmount += debt.remainingAmount;
      if (debt.isClosed) base.closedCount += 1;
    }
    base.activeCount = list.length - base.closedCount;
    base.progress = base.totalAmount > 0 ? Math.min(100, Math.round((base.paidAmount / base.totalAmount) * 10000) / 100) : 0;

    const active = list
      .filter((debt) => !debt.isClosed)
      .sort(
        (a, b) =>
          (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31') ||
          b.remainingAmount - a.remainingAmount ||
          b.id - a.id,
      );
    const closed = list
      .filter((debt) => debt.isClosed)
      .sort((a, b) => (b.lastPaymentDate ?? '').localeCompare(a.lastPaymentDate ?? '') || b.id - a.id);
    return { activeDebts: active, closedDebts: closed, summary: base };
  }, [debts]);

  const counts = { active: summary.activeCount, closed: summary.closedCount, all: (debts ?? []).length };
  const visibleDebts = filter === 'active' ? activeDebts : filter === 'closed' ? closedDebts : [...activeDebts, ...closedDebts];

  const toggleHistory = (id) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openCreateDebt = () => setDebtModal({ open: true, debt: null });
  const closeDebtModal = () => setDebtModal({ open: false, debt: null });
  const openEditDebt = (debt) => setDebtModal({ open: true, debt });
  const openPayment = (debt) => setPaymentModal({ open: true, debt, payment: null });
  const openEditPayment = (debt, payment) => setPaymentModal({ open: true, debt, payment });
  const closePaymentModal = () => setPaymentModal({ open: false, debt: null, payment: null });

  const handleDebtSaved = (updatedDebt, mode) => {
    closeDebtModal();
    toast.success(mode === 'created' ? 'Долг добавлен' : 'Долг обновлён');
    if (mode === 'created' || (filter === 'closed' && !updatedDebt.isClosed)) setFilter('active');
    refresh();
  };

  const handlePaymentSaved = (updatedDebt, { mode }) => {
    const sourceDebt = paymentModal.debt;
    closePaymentModal();
    setExpanded((current) => new Set(current).add(updatedDebt.id));
    if (updatedDebt.isClosed && !sourceDebt?.isClosed) {
      toast.success(`Долг «${updatedDebt.title}» полностью погашен! 🎉`);
    } else if (updatedDebt.isClosed) {
      toast.success('Платёж обновлён. Долг остаётся полностью погашенным.');
    } else if (mode === 'created') {
      toast.success(`Платёж внесён. Осталось выплатить ${formatMoney(updatedDebt.remainingAmount, currency)}.`);
    } else {
      toast.success(`Платёж обновлён. Осталось выплатить ${formatMoney(updatedDebt.remainingAmount, currency)}.`);
    }
    refresh();
  };

  const handleDeleteDebt = async () => {
    if (!deleteDebtTarget || deleting) return;
    setDeleting(true);
    try {
      await apiDelete(`/debts/${deleteDebtTarget.id}`);
      const removedId = deleteDebtTarget.id;
      setDeleteDebtTarget(null);
      setExpanded((current) => {
        const next = new Set(current);
        next.delete(removedId);
        return next;
      });
      toast.success('Долг и история его платежей удалены.');
      refresh();
    } catch (requestError) {
      toast.error(requestError.message || 'Не удалось удалить долг.');
    } finally {
      setDeleting(false);
    }
  };

  const handleDeletePayment = async () => {
    if (!deletePaymentTarget || deleting) return;
    setDeleting(true);
    const { debt, payment } = deletePaymentTarget;
    try {
      const result = await apiDelete(`/debts/${debt.id}/payments/${payment.id}`);
      setDeletePaymentTarget(null);
      if (filter === 'closed' && result?.debt && !result.debt.isClosed) setFilter('all');
      toast.success('Платёж удалён. Остаток долга пересчитан.');
      refresh();
    } catch (requestError) {
      toast.error(requestError.message || 'Не удалось удалить платёж.');
    } finally {
      setDeleting(false);
    }
  };

  const hasDebts = Boolean(debts && debts.length > 0);
  const showInitialSkeleton = !debts && loading;

  return (
    <div className="page debts-page">
      <header className="page-head">
        <div className="page-head-text">
          <h1 className="page-title">Долги</h1>
          <p className="page-subtitle">
            Беспроцентные долги и рассрочки: вносите платежи частями и следите, как остаток тает с каждым взносом.
          </p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn btn--primary" onClick={openCreateDebt}>
            <Plus size={18} aria-hidden="true" />
            Добавить долг
          </button>
        </div>
      </header>

      {error && debts ? (
        <div className="form-alert form-alert--error inline-alert" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="btn btn--secondary btn--sm" onClick={refresh}>
            <RefreshCw size={15} aria-hidden="true" />
            Повторить
          </button>
        </div>
      ) : null}

      {showInitialSkeleton ? <DebtsSkeleton /> : null}

      {!debts && !loading && error ? (
        <div className="card state-card">
          <span className="state-card-icon state-card-icon--error" aria-hidden="true">
            <CircleAlert size={28} />
          </span>
          <h2>Не удалось загрузить долги</h2>
          <p>{error}</p>
          <button type="button" className="btn btn--primary" onClick={refresh}>
            <RefreshCw size={17} aria-hidden="true" />
            Попробовать снова
          </button>
        </div>
      ) : null}

      {debts && !hasDebts && !error ? (
        <section className="card debt-empty">
          <span className="debt-empty-art" aria-hidden="true">
            <HandCoins size={38} strokeWidth={1.8} />
          </span>
          <h2>Долгов пока нет</h2>
          <p>
            Если появится долг перед близкими или рассрочка без процентов — добавьте его. CashFlow Tracker будет считать
            остаток, хранить историю платежей и показывать, сколько уже погашено.
          </p>
          <button type="button" className="btn btn--primary btn--lg" onClick={openCreateDebt}>
            <Plus size={19} aria-hidden="true" />
            Добавить первый долг
          </button>
          <div className="debt-steps">
            <div className="debt-step">
              <span className="debt-step-number">1</span>
              <strong>Добавьте долг</strong>
              <p>Укажите сумму, кому вы должны, и срок. Дату можно не заполнять.</p>
            </div>
            <div className="debt-step">
              <span className="debt-step-number">2</span>
              <strong>Вносите платежи</strong>
              <p>Частями или полностью: каждый платёж сохраняется в истории.</p>
            </div>
            <div className="debt-step">
              <span className="debt-step-number">3</span>
              <strong>Следите за прогрессом</strong>
              <p>Остаток и прогресс погашения пересчитываются автоматически.</p>
            </div>
          </div>
        </section>
      ) : null}

      {debts && hasDebts && !error ? (
        <>
          <section className="card debt-overview" aria-label="Общий обзор долгов">
            <div className="debt-overview-main">
              <span className="eyebrow">Общий остаток по долгам</span>
              <strong className="debt-overview-total">{formatMoney(summary.remainingAmount, currency)}</strong>
              <p className="debt-overview-caption">
                Выплачено {formatMoney(summary.paidAmount, currency)} из {formatMoney(summary.totalAmount, currency)}
              </p>
            </div>
            <div className="debt-overview-side">
              <div className="debt-overview-progress-head">
                <span>Прогресс погашения</span>
                <strong>{formatPercent(summary.progress)}</strong>
              </div>
              <div className="progress progress--lg" aria-hidden="true">
                <span className="progress-bar progress-bar--brand" style={{ width: `${summary.progress}%` }} />
              </div>
              <div className="debt-overview-stats">
                <div>
                  <span>Активных</span>
                  <strong>{summary.activeCount}</strong>
                </div>
                <div>
                  <span>Погашено</span>
                  <strong>{summary.closedCount}</strong>
                </div>
                <div>
                  <span>Всего долгов</span>
                  <strong>{debts.length}</strong>
                </div>
              </div>
            </div>
          </section>

          <div className="debt-toolbar">
            <div className="tabs-pills" role="tablist" aria-label="Фильтр долгов">
              {FILTERS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.key}
                  className={`tab-pill ${filter === tab.key ? 'is-active' : ''}`}
                  onClick={() => setFilter(tab.key)}
                >
                  {tab.label}
                  <span className="tab-count">{counts[tab.key]}</span>
                </button>
              ))}
            </div>
          </div>

          {visibleDebts.length === 0 ? (
            filter === 'active' ? (
              <div className="card panel-card">
                <EmptyState
                  icon={PartyPopper}
                  title="Все долги погашены!"
                  text="Активных долгов не осталось. Можно добавить новый долг или посмотреть историю погашенных."
                  action={
                    <div className="button-row">
                      <button type="button" className="btn btn--primary" onClick={openCreateDebt}>
                        <Plus size={17} aria-hidden="true" />
                        Добавить долг
                      </button>
                      {summary.closedCount > 0 ? (
                        <button type="button" className="btn btn--secondary" onClick={() => setFilter('closed')}>
                          Погашенные долги
                        </button>
                      ) : null}
                    </div>
                  }
                />
              </div>
            ) : (
              <div className="card panel-card">
                <EmptyState
                  compact
                  icon={History}
                  title="Погашенных долгов пока нет"
                  text="Когда вы полностью закроете долг, он появится в этой вкладке."
                />
              </div>
            )
          ) : (
            <div className="debt-list">
              {visibleDebts.map((debt) => {
                const due = dueMeta(debt);
                const isExpanded = expanded.has(debt.id);
                return (
                  <article key={debt.id} className={`card debt-card ${debt.isClosed ? 'is-closed' : ''}`}>
                    <div className="debt-card-head">
                      <div className="debt-title-wrap">
                        <span className="debt-icon" aria-hidden="true">
                          <HandCoins size={21} />
                        </span>
                        <div className="debt-title-block">
                          <div className="debt-title-line">
                            <h3>{debt.title}</h3>
                            <span className={`badge ${debt.isClosed ? 'badge--success' : 'badge--warning'}`}>
                              {debt.isClosed ? 'Погашен' : 'Активен'}
                            </span>
                          </div>
                          <div className="debt-meta">
                            {debt.creditor ? (
                              <span>
                                <Building2 size={14} aria-hidden="true" />
                                {debt.creditor}
                              </span>
                            ) : null}
                            {due ? (
                              <span className={`debt-due debt-due--${due.tone}`}>
                                <CalendarClock size={14} aria-hidden="true" />
                                {due.label}
                              </span>
                            ) : null}
                            <span className="debt-halal-note">
                              <BadgeCheck size={14} aria-hidden="true" />
                              Без процентов
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="debt-percent" aria-label={`Погашено ${formatPercent(debt.progress)}`}>
                        <strong>{formatPercent(debt.progress)}</strong>
                        <span>погашено</span>
                      </div>
                    </div>

                    <div className="debt-finances">
                      <div className="debt-finance debt-finance--remaining">
                        <span>Осталось выплатить</span>
                        <strong>{formatMoney(debt.remainingAmount, currency)}</strong>
                      </div>
                      <div className="debt-finance">
                        <span>Выплачено</span>
                        <strong className="text-income">{formatSmartMoney(debt.paidAmount, currency)}</strong>
                      </div>
                      <div className="debt-finance">
                        <span>Общая сумма</span>
                        <strong>{formatSmartMoney(debt.totalAmount, currency)}</strong>
                      </div>
                    </div>

                    <div
                      className="progress progress--lg debt-progress"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={debt.progress}
                      aria-label={`Прогресс погашения долга «${debt.title}»`}
                    >
                      <span
                        className={`progress-bar ${debt.isClosed ? 'progress-bar--success' : 'progress-bar--brand'}`}
                        style={{ width: `${debt.progress}%` }}
                      />
                    </div>

                    {debt.note ? <p className="debt-note">{debt.note}</p> : null}

                    <div className="debt-actions">
                      <div className="debt-actions-main">
                        {!debt.isClosed ? (
                          <button type="button" className="btn btn--primary btn--sm" onClick={() => openPayment(debt)}>
                            <Plus size={16} aria-hidden="true" />
                            Внести платёж
                          </button>
                        ) : (
                          <span className="debt-closed-note">
                            <CheckCircle2 size={17} aria-hidden="true" />
                            Долг полностью погашен
                          </span>
                        )}
                        <button type="button" className="btn btn--secondary btn--sm" onClick={() => openEditDebt(debt)}>
                          <Pencil size={15} aria-hidden="true" />
                          Изменить
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm debt-delete-btn"
                          onClick={() => setDeleteDebtTarget(debt)}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                          Удалить
                        </button>
                      </div>
                      <button
                        type="button"
                        className={`btn btn--ghost btn--sm history-toggle ${isExpanded ? 'is-open' : ''}`}
                        onClick={() => toggleHistory(debt.id)}
                        aria-expanded={isExpanded}
                        aria-controls={`history-${debt.id}`}
                      >
                        <History size={16} aria-hidden="true" />
                        История платежей ({debt.payments.length})
                        <ChevronDown size={16} className="history-chevron" aria-hidden="true" />
                      </button>
                    </div>

                    {isExpanded ? (
                      <div className="payment-history" id={`history-${debt.id}`}>
                        {debt.payments.length === 0 ? (
                          <p className="history-empty">Платежей пока нет. Внесите первый — он появится здесь.</p>
                        ) : (
                          <ul className="payment-list">
                            {debt.payments.map((payment) => (
                              <li key={payment.id} className="payment-item">
                                <span className="payment-check" aria-hidden="true">
                                  <Check size={15} />
                                </span>
                                <div className="payment-info">
                                  <strong>{payment.note || 'Платёж в счёт долга'}</strong>
                                  <span>{formatDateLong(payment.date)}</span>
                                </div>
                                <span className="payment-amount">{formatSmartMoney(payment.amount, currency)}</span>
                                <div className="row-actions">
                                  <button
                                    type="button"
                                    className="icon-btn icon-btn--sm"
                                    onClick={() => openEditPayment(debt, payment)}
                                    aria-label="Редактировать платёж"
                                    title="Редактировать платёж"
                                  >
                                    <Pencil size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn icon-btn--sm icon-btn--danger"
                                    onClick={() => setDeletePaymentTarget({ debt, payment })}
                                    aria-label="Удалить платёж"
                                    title="Удалить платёж"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : null}

      <DebtFormModal open={debtModal.open} onClose={closeDebtModal} debt={debtModal.debt} onSaved={handleDebtSaved} />
      <PaymentModal
        open={paymentModal.open}
        onClose={closePaymentModal}
        debt={paymentModal.debt}
        payment={paymentModal.payment}
        onSaved={handlePaymentSaved}
      />

      <ConfirmDialog
        open={Boolean(deleteDebtTarget)}
        onClose={() => {
          if (!deleting) setDeleteDebtTarget(null);
        }}
        onConfirm={handleDeleteDebt}
        title="Удалить долг?"
        description={
          deleteDebtTarget
            ? `Долг «${deleteDebtTarget.title}» и вся история его платежей (${deleteDebtTarget.payments.length}) будут удалены безвозвратно.`
            : ''
        }
        confirmLabel="Удалить долг"
        loading={deleting}
      />

      <ConfirmDialog
        open={Boolean(deletePaymentTarget)}
        onClose={() => {
          if (!deleting) setDeletePaymentTarget(null);
        }}
        onConfirm={handleDeletePayment}
        title="Удалить платёж?"
        description={
          deletePaymentTarget
            ? `Платёж на ${formatMoney(deletePaymentTarget.payment.amount, currency)} от ${formatDateLong(deletePaymentTarget.payment.date)} будет удалён, а остаток долга «${deletePaymentTarget.debt.title}» пересчитается.`
            : ''
        }
        confirmLabel="Удалить платёж"
        loading={deleting}
      />
    </div>
  );
}
