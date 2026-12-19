import { useEffect, useState } from 'react';
import { Check, CircleAlert, LoaderCircle } from 'lucide-react';
import { Modal } from './Modal.jsx';
import { apiPatch } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  amountToInput,
  currencySymbol,
  formatMoney,
  formatSmartMoney,
  parseAmountInput,
  sanitizeAmountInput,
} from '../format.js';

export function RateModal({ open, onClose, hourlyRate = null, onSaved }) {
  const { user } = useAuth();
  const currency = user.currency;

  const [rate, setRate] = useState('');
  const [error, setError] = useState('');
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRate(hourlyRate !== null ? amountToInput(hourlyRate) : '');
    setError('');
    setServerError('');
    setSaving(false);
  }, [open, hourlyRate]);

  const parsedRate = parseAmountInput(rate, { allowZero: true });
  const exampleEarnings = parsedRate && parsedRate > 0 ? Math.round((480 * parsedRate) / 60) : null;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!rate.trim()) {
      setError('Укажите ставку за час');
      return;
    }
    const parsed = parseAmountInput(rate, { allowZero: true });
    if (parsed === null) {
      setError('Введите корректную сумму: например, 500 или 500,50');
      return;
    }
    if (parsed === 0) {
      setError('Ставка должна быть больше нуля');
      return;
    }

    setSaving(true);
    setServerError('');
    try {
      const data = await apiPatch('/work/settings', { hourlyRate: parsed });
      onSaved(data.hourlyRate);
    } catch (requestError) {
      setServerError(requestError.message || 'Не удалось сохранить ставку. Попробуйте ещё раз.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => {} : onClose}
      title={hourlyRate !== null ? 'Изменить ставку за час' : 'Ставка за час'}
      description="Заработок считается автоматически: отработанные часы × ставка за час."
      size="sm"
    >
      <form className="modal-form" onSubmit={handleSubmit} noValidate>
        <div className="modal-form-body form-stack">
          {serverError ? (
            <div className="form-alert form-alert--error" role="alert">
              <CircleAlert size={18} aria-hidden="true" />
              <span>{serverError}</span>
            </div>
          ) : null}

          <div className={`form-field ${error ? 'has-error' : ''}`}>
            <label className="field-label" htmlFor="work-rate">
              Ваша ставка за 1 час
            </label>
            <span className="amount-input-wrap">
              <input
                id="work-rate"
                type="text"
                inputMode="decimal"
                className="amount-input"
                value={rate}
                onChange={(event) => {
                  setRate(sanitizeAmountInput(event.target.value));
                  if (error) setError('');
                  if (serverError) setServerError('');
                }}
                placeholder="0"
                autoComplete="off"
                data-autofocus
                aria-invalid={Boolean(error)}
              />
              <span className="amount-suffix">{currencySymbol(currency)}</span>
            </span>
            {error ? <span className="field-error">{error}</span> : null}
          </div>

          <div className={`payment-preview ${exampleEarnings !== null ? 'is-success' : ''}`.trim()}>
            {exampleEarnings !== null ? (
              <>
                <span>Пример: 8 часов работы</span>
                <strong>{formatMoney(exampleEarnings, currency)}</strong>
              </>
            ) : hourlyRate !== null ? (
              <>
                <span>Сейчас ставка</span>
                <strong>{formatSmartMoney(hourlyRate, currency)} / ч</strong>
              </>
            ) : (
              <span>Введите сумму — покажем, сколько получится, например, за 8 часов.</span>
            )}
          </div>

          <p className="field-hint">
            {hourlyRate !== null
              ? 'Новая ставка применится ко всем внесённым дням — заработок за каждый месяц пересчитается автоматически.'
              : 'Ставку можно изменить в любой момент — весь заработок пересчитается автоматически.'}
          </p>
        </div>

        <div className="modal-form-footer">
          <button type="button" className="btn btn--secondary" onClick={onClose} disabled={saving}>
            Отмена
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? <LoaderCircle size={18} className="spin" aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}
            {saving ? 'Сохраняем…' : hourlyRate !== null ? 'Сохранить ставку' : 'Указать ставку'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
