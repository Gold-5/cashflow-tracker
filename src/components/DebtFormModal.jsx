import { useEffect, useState } from 'react';
import { Check, CircleAlert, Info, LoaderCircle } from 'lucide-react';
import { Modal } from './Modal.jsx';
import { apiPatch, apiPost } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  amountToInput,
  currencySymbol,
  formatMoney,
  parseAmountInput,
  sanitizeAmountInput,
} from '../format.js';

export function DebtFormModal({ open, onClose, debt = null, onSaved }) {
  const { user } = useAuth();
  const currency = user.currency;

  const [title, setTitle] = useState('');
  const [creditor, setCreditor] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(debt?.title ?? '');
    setCreditor(debt?.creditor ?? '');
    setTotalAmount(debt ? amountToInput(debt.totalAmount) : '');
    setDueDate(debt?.dueDate ?? '');
    setNote(debt?.note ?? '');
    setErrors({});
    setServerError('');
    setSaving(false);
  }, [open, debt]);

  const clearError = (key) => {
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
    if (serverError) setServerError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const nextErrors = {};

    if (title.trim().length === 0) nextErrors.title = 'Введите название долга';
    else if (title.trim().length > 80) nextErrors.title = 'Название не должно превышать 80 символов';
    if (creditor.trim().length > 80) nextErrors.creditor = 'Не более 80 символов';

    const totalMinor = parseAmountInput(totalAmount, { allowZero: true });
    if (!totalAmount.trim()) nextErrors.totalAmount = 'Укажите сумму долга';
    else if (totalMinor === null) nextErrors.totalAmount = 'Введите корректную сумму: например, 50000 или 50000,50';
    else if (totalMinor === 0) nextErrors.totalAmount = 'Сумма долга должна быть больше нуля';
    else if (debt && totalMinor < debt.paidAmount) {
      nextErrors.totalAmount = `Сумма не может быть меньше уже выплаченной (${formatMoney(debt.paidAmount, currency)})`;
    }

    if (note.trim().length > 300) nextErrors.note = 'Заметка не должна превышать 300 символов';

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload = {
      title: title.trim(),
      creditor: creditor.trim(),
      totalAmount: totalMinor,
      dueDate: dueDate || null,
      note: note.trim(),
    };

    setSaving(true);
    setServerError('');
    try {
      const data = debt ? await apiPatch(`/debts/${debt.id}`, payload) : await apiPost('/debts', payload);
      onSaved(data.debt, debt ? 'updated' : 'created');
    } catch (requestError) {
      setServerError(requestError.message || 'Не удалось сохранить долг. Попробуйте ещё раз.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => {} : onClose}
      title={debt ? 'Редактировать долг' : 'Новый долг'}
      description={
        debt
          ? 'Изменение общей суммы автоматически пересчитает остаток.'
          : 'Зафиксируйте сумму — дальше остаток будет уменьшаться с каждым платежом.'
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

          <label className={`form-field ${errors.title ? 'has-error' : ''}`}>
            <span className="field-label">Название долга</span>
            <input
              type="text"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                clearError('title');
              }}
              placeholder="Например, Долг за ремонт или Диван в рассрочку"
              maxLength={80}
              data-autofocus
              aria-invalid={Boolean(errors.title)}
            />
            {errors.title ? <span className="field-error">{errors.title}</span> : null}
          </label>

          <div className="form-row">
            <label className={`form-field ${errors.creditor ? 'has-error' : ''}`}>
              <span className="field-label">
                Кому вы должны <span className="field-optional">необязательно</span>
              </span>
              <input
                type="text"
                value={creditor}
                onChange={(event) => {
                  setCreditor(event.target.value);
                  clearError('creditor');
                }}
                placeholder="Магазин, продавец или имя"
                maxLength={80}
                aria-invalid={Boolean(errors.creditor)}
              />
              {errors.creditor ? <span className="field-error">{errors.creditor}</span> : null}
            </label>

            <label className={`form-field ${errors.totalAmount ? 'has-error' : ''}`}>
              <span className="field-label">Общая сумма долга</span>
              <span className="amount-input-wrap amount-input-wrap--compact">
                <input
                  type="text"
                  inputMode="decimal"
                  value={totalAmount}
                  onChange={(event) => {
                    setTotalAmount(sanitizeAmountInput(event.target.value));
                    clearError('totalAmount');
                  }}
                  placeholder="0"
                  autoComplete="off"
                  aria-invalid={Boolean(errors.totalAmount)}
                />
                <span className="amount-suffix">{currencySymbol(currency)}</span>
              </span>
              {errors.totalAmount ? (
                <span className="field-error">{errors.totalAmount}</span>
              ) : debt ? (
                <span className="field-hint">
                  Выплачено {formatMoney(debt.paidAmount, currency)}, остаток {formatMoney(debt.remainingAmount, currency)}.
                </span>
              ) : (
                <span className="field-hint">Полная сумма, которую нужно выплатить.</span>
              )}
            </label>
          </div>

          <div className="form-row">
            <label className="form-field">
              <span className="field-label">
                Дата погашения <span className="field-optional">необязательно</span>
              </span>
              <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
              <span className="field-hint">Плановая дата — поможет не пропустить срок.</span>
            </label>

            <div className="form-note form-note--aside">
              <Info size={17} aria-hidden="true" />
              <span>
                CashFlow Tracker ведёт только беспроцентные долги и рассрочки. Ставки, проценты и риба не рассчитываются.
              </span>
            </div>
          </div>

          <label className={`form-field ${errors.note ? 'has-error' : ''}`}>
            <span className="field-label">
              Заметка <span className="field-optional">необязательно</span>
            </span>
            <textarea
              rows={3}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                clearError('note');
              }}
              placeholder="Условия, дата ежемесячного платежа, договорённости"
              maxLength={300}
              aria-invalid={Boolean(errors.note)}
            />
            {errors.note ? <span className="field-error">{errors.note}</span> : null}
          </label>
        </div>

        <div className="modal-form-footer">
          <button type="button" className="btn btn--secondary" onClick={onClose} disabled={saving}>
            Отмена
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? <LoaderCircle size={18} className="spin" aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}
            {saving ? 'Сохраняем…' : debt ? 'Сохранить изменения' : 'Добавить долг'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
