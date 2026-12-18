import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeftRight,
  CircleAlert,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  WalletCards,
} from 'lucide-react';
import { api, apiDelete } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { ACCOUNT_TYPE_META } from '../constants.js';
import { formatMoney, formatSmartMoney, hexToRgba, pluralize } from '../format.js';
import { AccountFormModal } from '../components/AccountFormModal.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { Skeleton } from '../components/Loaders.jsx';

function AccountsSkeleton() {
  return (
    <div className="accounts-skeleton" role="status" aria-label="Загрузка счетов">
      <div className="card skeleton-accounts-total">
        <Skeleton width={190} height={14} />
        <Skeleton width={280} height={40} style={{ marginTop: 18 }} />
        <Skeleton width={230} height={13} style={{ marginTop: 18 }} />
      </div>
      <div className="accounts-grid">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="card skeleton-panel">
            <div className="skeleton-debt-card-head">
              <Skeleton width={46} height={46} radius={15} />
              <div style={{ flex: 1 }}>
                <Skeleton width="55%" height={18} />
                <Skeleton width="32%" height={12} style={{ marginTop: 10 }} />
              </div>
            </div>
            <Skeleton width="68%" height={32} style={{ marginTop: 28 }} />
            <Skeleton width="90%" height={13} style={{ marginTop: 26 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AccountsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const currency = user.currency;

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [accountModal, setAccountModal] = useState({ open: false, account: null });
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!data) setLoading(true);
    api('/accounts')
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError('');
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError.message || 'Не удалось загрузить счета. Попробуйте ещё раз.');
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

  const openCreate = () => setAccountModal({ open: true, account: null });
  const openEdit = (account) => setAccountModal({ open: true, account });
  const closeModal = () => setAccountModal({ open: false, account: null });

  const handleSaved = (_account, mode) => {
    closeModal();
    toast.success(mode === 'created' ? 'Счёт добавлен' : 'Счёт обновлён');
    refresh();
  };

  const requestDelete = (account) => {
    if (data.accounts.length <= 1) {
      toast.info('Нельзя удалить единственный счёт — сначала добавьте новый.');
      return;
    }
    if (account.operationsCount > 0) {
      toast.info('По счёту есть операции. Удалите или перенесите их, а затем удалите счёт.');
      return;
    }
    setDeleteTarget(account);
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await apiDelete(`/accounts/${deleteTarget.id}`);
      setDeleteTarget(null);
      toast.success('Счёт удалён');
      refresh();
    } catch (requestError) {
      toast.error(requestError.message || 'Не удалось удалить счёт.');
    } finally {
      setDeleting(false);
    }
  };

  const accounts = data?.accounts ?? [];
  const totalBalance = data?.totalBalance ?? 0;

  return (
    <div className="page accounts-page">
      <header className="page-head">
        <div className="page-head-text">
          <h1 className="page-title">Счета</h1>
          <p className="page-subtitle">Карта, наличные и накопления — баланс каждого счёта считается автоматически.</p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn btn--primary" onClick={openCreate}>
            <Plus size={18} aria-hidden="true" />
            Добавить счёт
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

      {!data && loading ? <AccountsSkeleton /> : null}

      {!data && !loading && error ? (
        <div className="card state-card">
          <span className="state-card-icon state-card-icon--error" aria-hidden="true">
            <CircleAlert size={28} />
          </span>
          <h2>Не удалось загрузить счета</h2>
          <p>{error}</p>
          <button type="button" className="btn btn--primary" onClick={refresh}>
            <RefreshCw size={17} aria-hidden="true" />
            Попробовать снова
          </button>
        </div>
      ) : null}

      {data ? (
        accounts.length === 0 ? (
          <div className="card panel-card">
            <EmptyState
              icon={WalletCards}
              title="Счетов пока нет"
              text="Добавьте карту, наличные или накопительный счёт, чтобы учитывать деньги."
              action={
                <button type="button" className="btn btn--primary" onClick={openCreate}>
                  <Plus size={17} aria-hidden="true" />
                  Добавить счёт
                </button>
              }
            />
          </div>
        ) : (
          <>
            <section className="card accounts-total" aria-label="Сумма на всех счетах">
              <div className="accounts-total-main">
                <span className="eyebrow">Средства на всех счетах</span>
                <strong className={`accounts-total-value ${totalBalance < 0 ? 'is-negative' : ''}`}>
                  {formatMoney(totalBalance, currency)}
                </strong>
                <p>
                  {accounts.length} {pluralize(accounts.length, 'счёт', 'счёта', 'счетов')} в учёте · балансы обновляются после каждой
                  операции
                </p>
              </div>
              <div className="accounts-total-badge" aria-hidden="true">
                <span className="accounts-total-icon">
                  <WalletCards size={26} />
                </span>
                <span className="accounts-total-badge-text">Ваши деньги</span>
              </div>
            </section>

            <div className="accounts-grid">
              {accounts.map((account) => {
                const meta = ACCOUNT_TYPE_META[account.type] ?? ACCOUNT_TYPE_META.other;
                const Icon = meta.icon;
                const operationsLabel = `${account.operationsCount} ${pluralize(account.operationsCount, 'операция', 'операции', 'операций')}`;
                return (
                  <article key={account.id} className="card account-card" style={{ '--account-color': account.color }}>
                    <div className="account-card-head">
                      <div className="account-identity">
                        <span
                          className="account-icon"
                          style={{ backgroundColor: hexToRgba(account.color, 0.14), color: account.color }}
                          aria-hidden="true"
                        >
                          <Icon size={22} />
                        </span>
                        <div className="account-name-block">
                          <h3>{account.name}</h3>
                          <span>{meta.label}</span>
                        </div>
                      </div>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="icon-btn icon-btn--sm"
                          onClick={() => openEdit(account)}
                          aria-label={`Редактировать счёт «${account.name}»`}
                          title="Редактировать"
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn--sm icon-btn--danger"
                          onClick={() => requestDelete(account)}
                          aria-label={`Удалить счёт «${account.name}»`}
                          title="Удалить"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>

                    <div className="account-balance-block">
                      <span>Текущий баланс</span>
                      <strong className={account.balance < 0 ? 'is-negative' : ''}>{formatMoney(account.balance, currency)}</strong>
                    </div>

                    <div className="account-card-foot">
                      <span>Начальный остаток: {formatSmartMoney(account.initialBalance, currency)}</span>
                      <span>{operationsLabel}</span>
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="info-note">
              <span className="info-note-icon" aria-hidden="true">
                <Info size={18} />
              </span>
              <p>
                Баланс счёта = начальный остаток + доходы − расходы − переводы. Чтобы перевести деньги между своими счетами, добавьте
                операцию с типом{' '}
                <Link to="/operations" className="text-link">
                  «Перевод»
                </Link>
                . Счёт с операциями удалить нельзя — сначала удалите или перенесите их.
              </p>
              <span className="info-note-decoration" aria-hidden="true">
                <ArrowLeftRight size={22} />
              </span>
            </div>
          </>
        )
      ) : null}

      <AccountFormModal
        open={accountModal.open}
        onClose={closeModal}
        account={accountModal.account}
        onSaved={handleSaved}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
        title="Удалить счёт?"
        description={deleteTarget ? `Счёт «${deleteTarget.name}» будет удалён. Это действие нельзя отменить.` : ''}
        confirmLabel="Удалить счёт"
        loading={deleting}
      />
    </div>
  );
}
