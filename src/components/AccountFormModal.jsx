import { useEffect, useState } from 'react';
import { Check, CircleAlert, LoaderCircle } from 'lucide-react';
import { Modal } from './Modal.jsx';
import { apiPatch, apiPost } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  ACCOUNT_COLORS,
  ACCOUNT_TYPE_META,
} from '../constants.js';
import {
  amountToInput,
  currencySymbol,
  formatMoney,
  parseAmountInput,
  sanitizeAmountInput,
} from '../format.js';

export function AccountFormModal({ open, onClose, account = null, onSaved }) {
  const { user } = useAuth();
  const currency = user.currency;

  const [name, setName] = useState('');
  const [type, setType] = useState('card');
  const [color, setColor] = useState(ACCOUNT_COLORS[0]);
  const [initialBalance, setInitialBalance] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(account?.name ?? '');
    setType(account?.type ?? 'card');
    setColor(account?.color ?? ACCOUNT_COLORS[0]);
    setInitialBalance(account ? amountToInput(account.initialBalance, { allowNegative: true }) : '');
    setErrors({});
    setServerError('');
    setSaving(false);
  }, [open, account]);

  const parsedInitial = initialBalance.trim() === '' ? 0 : parseAmountInput(initialBalance, { allowNegative: true, allowZero: true });
  const previewBalance =
    account && parsedInitial !== null
      ? account.balance - account.initialBalance + parsedInitial
      : null;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const nextErrors = {};
    if (name.trim().length === 0) nextErrors.name = 'Введите название счёта';
    else if (name.trim().length > 40) nextErrors.name = 'Название не должно превышать 40 символов';
    const initialMinor = initialBalance.trim() === '' ? 0 : parseAmountInput(initialBalance, { allowNegative: true, allowZero: true });
    if (initialMinor === null) nextErrors.initialBalance = 'Введите корректную сумму: например, 15000 или 2500,50';
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setSaving(true);
    setServerError('');
    const payload = { name: name.trim(), type, color, initialBalance: initialMinor };
    try {
      const data = account
        ? await apiPatch(`/accounts/${account.id}`, payload)
        : await apiPost('/accounts', payload);
      onSaved(data.account, account ? 'updated' : 'created');
    } catch (requestError) {
      setServerError(requestError.message || 'Не удалось сохранить счёт. Попробуйте ещё раз.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => {} : onClose}
      title={account ? 'Редактировать счёт' : 'Новый счёт'}
      description={account ? 'Изменения сразу отразятся на общем балансе.' : 'Добавьте карту, наличные или накопительный счёт.'}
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

          <label className={`form-field ${errors.name ? 'has-error' : ''}`}>
            <span className="field-label">Название счёта</span>
            <input
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (errors.name) setErrors((current) => ({ ...current, name: undefined }));
              }}
              placeholder="Например, Основная карта"
              maxLength={40}
              data-autofocus
              aria-invalid={Boolean(errors.name)}
            />
            {errors.name ? <span className="field-error">{errors.name}</span> : null}
          </label>

          <div className="form-field">
            <span className="field-label">Тип счёта</span>
            <div className="type-picker" role="radiogroup" aria-label="Тип счёта">
              {Object.entries(ACCOUNT_TYPE_META).map(([key, meta]) => {
                const Icon = meta.icon;
                const selected = type === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`type-option ${selected ? 'is-selected' : ''}`}
                    onClick={() => setType(key)}
                  >
                    <Icon size={18} aria-hidden="true" />
                    <span>{meta.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="form-field">
            <span className="field-label">Цвет счёта</span>
            <div className="color-picker" role="radiogroup" aria-label="Цвет счёта">
              {ACCOUNT_COLORS.map((swatch) => {
                const selected = color.toLowerCase() === swatch.toLowerCase();
                return (
                  <button
                    key={swatch}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={`Цвет ${swatch}`}
                    className={`color-swatch ${selected ? 'is-selected' : ''}`}
                    style={{ backgroundColor: swatch }}
                    onClick={() => setColor(swatch)}
                  >
                    {selected ? <Check size={16} strokeWidth={3} aria-hidden="true" /> : null}
                  </button>
                );
              })}
            </div>
          </div>

          <label className={`form-field ${errors.initialBalance ? 'has-error' : ''}`}>
            <span className="field-label">Начальный остаток</span>
            <span className="amount-input-wrap amount-input-wrap--compact">
              <input
                type="text"
                inputMode="decimal"
                value={initialBalance}
                onChange={(event) => {
                  setInitialBalance(sanitizeAmountInput(event.target.value, { allowNegative: true }));
                  if (errors.initialBalance) setErrors((current) => ({ ...current, initialBalance: undefined }));
                }}
                placeholder="0"
                autoComplete="off"
                aria-invalid={Boolean(errors.initialBalance)}
              />
              <span className="amount-suffix">{currencySymbol(currency)}</span>
            </span>
            {errors.initialBalance ? (
              <span className="field-error">{errors.initialBalance}</span>
            ) : (
              <span className="field-hint">
                {account && previewBalance !== null
                  ? `Баланс после сохранения: ${formatMoney(previewBalance, currency)}.`
                  : 'Сумма на счёте на старте учёта. Дальше баланс считается по доходам, расходам и переводам.'}
              </span>
            )}
          </label>
        </div>

        <div className="modal-form-footer">
          <button type="button" className="btn btn--secondary" onClick={onClose} disabled={saving}>
            Отмена
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? <LoaderCircle size={18} className="spin" aria-hidden="true" /> : null}
            {saving ? 'Сохраняем…' : account ? 'Сохранить изменения' : 'Добавить счёт'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
