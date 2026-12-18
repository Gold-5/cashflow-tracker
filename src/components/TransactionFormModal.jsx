import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, CircleAlert, LoaderCircle } from 'lucide-react';
import { Modal } from './Modal.jsx';
import { apiPatch, apiPost } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  TRANSACTION_TYPE_META,
  categoriesForType,
  categoryColor,
  categoryIcon,
  categoryLabel,
} from '../constants.js';
import {
  amountToInput,
  currencySymbol,
  formatSmartMoney,
  parseAmountInput,
  sanitizeAmountInput,
  todayLocal,
} from '../format.js';

const TYPE_ORDER = ['expense', 'income', 'transfer'];

export function TransactionFormModal({ open, onClose, accounts = [], transaction = null, onSaved }) {
  const { user } = useAuth();
  const currency = user.currency;

  const [type, setType] = useState('expense');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [category, setCategory] = useState('groceries');
  const [date, setDate] = useState(todayLocal());
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const nextType = transaction?.type ?? 'expense';
    const nextAccount = transaction?.accountId ?? accounts[0]?.id ?? '';
    const nextTo =
      transaction?.toAccountId ?? accounts.find((account) => String(account.id) !== String(nextAccount))?.id ?? '';
    setType(nextType);
    setAmount(transaction ? amountToInput(transaction.amount) : '');
    setAccountId(nextAccount ? String(nextAccount) : '');
    setToAccountId(nextTo ? String(nextTo) : '');
    setCategory(transaction?.category ?? (nextType === 'income' ? 'salary' : 'groceries'));
    setDate(transaction?.date ?? todayLocal());
    setNote(transaction?.note ?? '');
    setErrors({});
    setServerError('');
    setSaving(false);
  }, [open, transaction, accounts]);

  const selectedAccount = accounts.find((account) => String(account.id) === String(accountId)) ?? null;
  const selectedToAccount = accounts.find((account) => String(account.id) === String(toAccountId)) ?? null;
  const categories = categoriesForType(type);
  const transferUnavailable = accounts.length < 2;

  const clearError = (key) => {
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
    if (serverError) setServerError('');
  };

  const handleTypeChange = (nextType) => {
    if (nextType === type) return;
    if (nextType === 'transfer' && transferUnavailable) return;
    setType(nextType);
    setErrors({});
    setServerError('');
    if (nextType === 'transfer') {
      if (accountId && toAccountId && accountId === toAccountId) {
        const other = accounts.find((account) => String(account.id) !== String(accountId));
        setToAccountId(other ? String(other.id) : '');
      }
    } else {
      setCategory(nextType === 'income' ? 'salary' : 'groceries');
    }
  };

  const handleAccountChange = (event) => {
    const value = event.target.value;
    if (type === 'transfer' && value === toAccountId) {
      setToAccountId(accountId);
    }
    setAccountId(value);
    clearError('accountId');
    clearError('toAccountId');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const nextErrors = {};

    const amountMinor = parseAmountInput(amount, { allowZero: true });
    if (!amount.trim()) nextErrors.amount = 'Укажите сумму';
    else if (amountMinor === null) nextErrors.amount = 'Введите корректную сумму: например, 1500 или 1500,50';
    else if (amountMinor === 0) nextErrors.amount = 'Сумма должна быть больше нуля';

    if (!selectedAccount) nextErrors.accountId = 'Выберите счёт';

    if (type === 'transfer') {
      if (transferUnavailable) nextErrors.toAccountId = 'Для перевода нужны два разных счёта';
      else if (!selectedToAccount) nextErrors.toAccountId = 'Выберите счёт, на который перевести деньги';
      else if (String(selectedAccount?.id) === String(selectedToAccount.id)) nextErrors.toAccountId = 'Счета для перевода должны отличаться';
    } else if (!categories.some((item) => item.key === category)) {
      nextErrors.category = 'Выберите категорию';
    }

    if (!date) nextErrors.date = 'Укажите дату';
    if (note.trim().length > 200) nextErrors.note = 'Комментарий не должен превышать 200 символов';

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload = {
      type,
      amount: amountMinor,
      accountId: Number(accountId),
      date,
      note: note.trim(),
      ...(type === 'transfer' ? { toAccountId: Number(toAccountId), category: null } : { category, toAccountId: null }),
    };

    setSaving(true);
    setServerError('');
    try {
      const data = transaction
        ? await apiPatch(`/transactions/${transaction.id}`, payload)
        : await apiPost('/transactions', payload);
      onSaved(data.transaction, transaction ? 'updated' : 'created');
    } catch (requestError) {
      setServerError(requestError.message || 'Не удалось сохранить операцию. Попробуйте ещё раз.');
    } finally {
      setSaving(false);
    }
  };

  const balanceOnAccount = selectedAccount ? selectedAccount.balance : null;

  return (
    <Modal
      open={open}
      onClose={saving ? () => {} : onClose}
      title={transaction ? 'Редактировать операцию' : 'Новая операция'}
      description="Доход, расход или перевод между своими счетами."
      size="md"
    >
      <form className="modal-form" onSubmit={handleSubmit} noValidate>
        <div className="modal-form-body form-stack">
          {serverError ? (
            <div className="form-alert form-alert--error" role="alert">
              <CircleAlert size={18} aria-hidden="true" />
              <span>{serverError}</span>
            </div>
          ) : null}

          <div className="type-toggle" role="group" aria-label="Тип операции">
            {TYPE_ORDER.map((key) => {
              const meta = TRANSACTION_TYPE_META[key];
              const Icon = meta.icon;
              const selected = type === key;
              const disabled = key === 'transfer' && transferUnavailable;
              return (
                <button
                  key={key}
                  type="button"
                  className={`type-toggle-btn type-toggle-btn--${key} ${selected ? 'is-selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => handleTypeChange(key)}
                  disabled={disabled}
                  title={disabled ? 'Для перевода нужны два счёта' : undefined}
                >
                  <Icon size={17} aria-hidden="true" />
                  {meta.label}
                </button>
              );
            })}
          </div>
          {transferUnavailable ? (
            <p className="form-inline-hint">
              Для перевода между счетами нужны два счёта.{' '}
              <Link to="/accounts" onClick={onClose}>
                Добавить счёт
              </Link>
            </p>
          ) : null}

          <label className={`form-field ${errors.amount ? 'has-error' : ''}`}>
            <span className="field-label">Сумма</span>
            <span className="amount-input-wrap">
              <input
                type="text"
                inputMode="decimal"
                className="amount-input"
                value={amount}
                onChange={(event) => {
                  setAmount(sanitizeAmountInput(event.target.value));
                  clearError('amount');
                }}
                placeholder="0"
                autoComplete="off"
                data-autofocus
                aria-invalid={Boolean(errors.amount)}
              />
              <span className="amount-suffix">{currencySymbol(currency)}</span>
            </span>
            {errors.amount ? <span className="field-error">{errors.amount}</span> : null}
          </label>

          <div className={`form-row ${type === 'transfer' ? '' : 'form-row--single'}`.trim()}>
            <label className={`form-field ${errors.accountId ? 'has-error' : ''}`}>
              <span className="field-label">
                {type === 'expense' ? 'С какого счёта' : type === 'income' ? 'На какой счёт' : 'Откуда перевести'}
              </span>
              <select
                value={accountId}
                onChange={handleAccountChange}
                aria-invalid={Boolean(errors.accountId)}
              >
                {accounts.length === 0 ? <option value="">Нет счетов</option> : null}
                {accounts.map((account) => (
                  <option key={account.id} value={String(account.id)}>
                    {account.name}
                  </option>
                ))}
              </select>
              {errors.accountId ? (
                <span className="field-error">{errors.accountId}</span>
              ) : balanceOnAccount !== null ? (
                <span className="field-hint">Остаток: {formatSmartMoney(balanceOnAccount, currency)}</span>
              ) : null}
            </label>

            {type === 'transfer' ? (
              <label className={`form-field ${errors.toAccountId ? 'has-error' : ''}`}>
                <span className="field-label">Куда перевести</span>
                <select
                  value={toAccountId}
                  onChange={(event) => {
                    setToAccountId(event.target.value);
                    clearError('toAccountId');
                  }}
                  aria-invalid={Boolean(errors.toAccountId)}
                >
                  <option value="">Выберите счёт</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={String(account.id)} disabled={String(account.id) === String(accountId)}>
                      {account.name}
                    </option>
                  ))}
                </select>
                {errors.toAccountId ? (
                  <span className="field-error">{errors.toAccountId}</span>
                ) : selectedToAccount ? (
                  <span className="field-hint">Остаток: {formatSmartMoney(selectedToAccount.balance, currency)}</span>
                ) : null}
              </label>
            ) : null}
          </div>

          {type === 'transfer' ? (
            <p className="form-note">Перевод между своими счетами не считается доходом или расходом и не меняет общий баланс.</p>
          ) : (
            <div className={`form-field ${errors.category ? 'has-error' : ''}`}>
              <span className="field-label">Категория</span>
              <div className="category-picker" role="radiogroup" aria-label="Категория операции">
                {categories.map((item) => {
                  const Icon = categoryIcon(type, item.key);
                  const selected = category === item.key;
                  const color = categoryColor(type, item.key);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`category-option ${selected ? 'is-selected' : ''}`}
                      style={selected ? { borderColor: color, backgroundColor: `${color}14`, color: '#12251f' } : undefined}
                      onClick={() => {
                        setCategory(item.key);
                        clearError('category');
                      }}
                    >
                      <Icon size={16} style={{ color: selected ? color : undefined }} aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
              {errors.category ? <span className="field-error">{errors.category}</span> : null}
            </div>
          )}

          <div className="form-row">
            <label className={`form-field ${errors.date ? 'has-error' : ''}`}>
              <span className="field-label">Дата</span>
              <input
                type="date"
                value={date}
                onChange={(event) => {
                  setDate(event.target.value);
                  clearError('date');
                }}
                aria-invalid={Boolean(errors.date)}
              />
              {errors.date ? <span className="field-error">{errors.date}</span> : null}
            </label>
            <label className={`form-field ${errors.note ? 'has-error' : ''}`}>
              <span className="field-label">
                Комментарий <span className="field-optional">необязательно</span>
              </span>
              <input
                type="text"
                value={note}
                onChange={(event) => {
                  setNote(event.target.value);
                  clearError('note');
                }}
                placeholder={
                  type === 'transfer'
                    ? 'Например, снятие наличных'
                    : type === 'income'
                      ? 'Например, зарплата за месяц'
                      : 'Например, продукты на неделю'
                }
                maxLength={200}
                aria-invalid={Boolean(errors.note)}
              />
              {errors.note ? <span className="field-error">{errors.note}</span> : null}
            </label>
          </div>
        </div>

        <div className="modal-form-footer">
          <button type="button" className="btn btn--secondary" onClick={onClose} disabled={saving}>
            Отмена
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving || accounts.length === 0}>
            {saving ? <LoaderCircle size={18} className="spin" aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}
            {saving ? 'Сохраняем…' : transaction ? 'Сохранить изменения' : 'Добавить операцию'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
