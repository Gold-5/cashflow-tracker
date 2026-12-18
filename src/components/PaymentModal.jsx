import { useEffect, useState } from 'react';
import { Check, CheckCircle2, CircleAlert, LoaderCircle } from 'lucide-react';
import { Modal } from './Modal.jsx';
import { apiPatch, apiPost } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  amountToInput,
  currencySymbol,
  formatMoney,
  formatPercent,
  formatSmartMoney,
  parseAmountInput,
  sanitizeAmountInput,
  todayLocal,
} from '../format.js';

export function PaymentModal({ open, onClose, debt = null, payment = null, onSaved }) {
  const { user } = useAuth();
  const currency = user.currency;

  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayLocal());
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAmount(payment ? amountToInput(payment.amount) : '');
    setDate(payment?.date ?? todayLocal());
    setNote(payment?.note ?? '');
    setErrors({});
    setServerError('');
    setSaving(false);
  }, [open, debt, payment]);

  const maxAvailable = debt ? debt.remainingAmount + (payment?.amount ?? 0) : 0;
  const parsed = parseAmountInput(amount, { allowZero: true });
  const afterPayment = maxAvailable - (parsed ?? 0);
  const hasAmount = Boolean(amount.trim()) && parsed !== null;
  const isOver = hasAmount && afterPayment < 0;

  const clearError = (key) => {
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
    if (serverError) setServerError('');
  };

  const setQuickAmount = (value) => {
    setAmount(amountToInput(value));
    clearError('amount');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving || !debt) return;
    const nextErrors = {};

    const amountMinor = parseAmountInput(amount, { allowZero: true });
    if (!amount.trim()) nextErrors.amount = 'Укажите сумму платежа';
    else if (amountMinor === null) nextErrors.amount = 'Введите корректную сумму: например, 5000 или 5000,50';
    else if (amountMinor === 0) nextErrors.amount = 'Сумма платежа должна быть больше нуля';
    else if (amountMinor > maxAvailable) {
      nextErrors.amount = `Сумма больше доступного остатка. Максимум: ${formatMoney(maxAvailable, currency)}`;
    }

    if (!date) nextErrors.date = 'Укажите дату платежа';
    if (note.trim().length > 200) nextErrors.note = 'Комментарий не должен превышать 200 символов';

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload = { amount: amountMinor, date, note: note.trim() };
    setSaving(true);
    setServerError('');
    try {
      const data = payment
        ? await apiPatch(`/debts/${debt.id}/payments/${payment.id}`, payload)
        : await apiPost(`/debts/${debt.id}/payments`, payload);
      onSaved(data.debt, { mode: payment ? 'updated' : 'created' });
    } catch (requestError) {
      setServerError(requestError.message || 'Не удалось сохранить платёж. Попробуйте ещё раз.');
    } finally {
      setSaving(false);
    }
  };

  if (!debt) return null;

  const half = Math.floor(maxAvailable / 2);
  const quarter = Math.floor(maxAvailable / 4);

  return (
    <Modal
      open={open}
      onClose={saving ? () => {} : onClose}
      title={payment ? 'Редактировать платёж' : 'Внести платёж'}
      description={
        payment
          ? 'После сохранения остаток и прогресс долга пересчитаются.'
          : 'Можно погасить часть долга или закрыть его полностью.'
      }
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

          <div className="payment-summary">
            <div className="payment-summary-head">
              <div>
                <span className="payment-summary-label">Долг</span>
                <strong>{debt.title}</strong>
              </div>
              <span className="badge badge--warning">Осталось {formatSmartMoney(debt.remainingAmount, currency)}</span>
            </div>
            <div className="progress" aria-hidden="true">
              <span className="progress-bar progress-bar--brand" style={{ width: `${Math.min(Math.max(debt.progress, 0), 100)}%` }} />
            </div>
            <div className="payment-summary-foot">
              <span>Выплачено {formatPercent(debt.progress)}</span>
              <span>
                {formatSmartMoney(debt.paidAmount, currency)} из {formatSmartMoney(debt.totalAmount, currency)}
              </span>
            </div>
          </div>

          <div className={`form-field ${errors.amount ? 'has-error' : ''}`}>
            <label className="field-label" htmlFor="payment-amount">
              Сумма платежа
            </label>
            <span className="amount-input-wrap">
              <input
                id="payment-amount"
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
            {!payment && maxAvailable > 0 ? (
              <div className="quick-amounts" aria-label="Быстрый выбор суммы">
                <button type="button" className="quick-amount" onClick={() => setQuickAmount(maxAvailable)}>
                  Весь остаток
                </button>
                {half > 0 ? (
                  <button type="button" className="quick-amount" onClick={() => setQuickAmount(half)}>
                    50%
                  </button>
                ) : null}
                {quarter > 0 ? (
                  <button type="button" className="quick-amount" onClick={() => setQuickAmount(quarter)}>
                    25%
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <div
            className={`payment-preview ${isOver ? 'is-error' : hasAmount && afterPayment === 0 ? 'is-success' : ''}`.trim()}
            aria-live="polite"
          >
            {!amount.trim() ? (
              <span>Введите сумму — здесь появится остаток после платежа.</span>
            ) : parsed === null ? (
              <span>Введите корректную сумму, чтобы увидеть остаток.</span>
            ) : isOver ? (
              <>
                <CircleAlert size={18} aria-hidden="true" />
                <span>Превышает доступную сумму на {formatMoney(-afterPayment, currency)}</span>
              </>
            ) : afterPayment === 0 ? (
              <>
                <CheckCircle2 size={18} aria-hidden="true" />
                <span>Долг будет полностью погашен</span>
              </>
            ) : (
              <>
                <span>{payment ? 'Остаток после изменения' : 'Остаток после платежа'}</span>
                <strong>{formatMoney(afterPayment, currency)}</strong>
              </>
            )}
          </div>

          <div className="form-row">
            <label className={`form-field ${errors.date ? 'has-error' : ''}`}>
              <span className="field-label">Дата платежа</span>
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
                placeholder="Например, платёж за декабрь"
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
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? <LoaderCircle size={18} className="spin" aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}
            {saving ? 'Сохраняем…' : payment ? 'Сохранить изменения' : 'Внести платёж'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
