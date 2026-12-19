import { useEffect, useState } from 'react';
import { Check, CircleAlert, LoaderCircle } from 'lucide-react';
import { Modal } from './Modal.jsx';
import { apiPatch, apiPost } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  durationToInput,
  formatMoney,
  parseHoursToMinutes,
  sanitizeHoursInput,
  todayLocal,
} from '../format.js';

const QUICK_HOURS = ['4', '6', '8', '10'];

export function WorkEntryModal({ open, onClose, entry = null, hourlyRate = null, onSaved }) {
  const { user } = useAuth();
  const currency = user.currency;

  const [date, setDate] = useState(todayLocal());
  const [hours, setHours] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDate(entry?.date ?? todayLocal());
    setHours(entry ? durationToInput(entry.minutes) : '');
    setNote(entry?.note ?? '');
    setErrors({});
    setServerError('');
    setSaving(false);
  }, [open, entry]);

  const clearError = (key) => {
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
    if (serverError) setServerError('');
  };

  const parsedMinutes = parseHoursToMinutes(hours);
  const previewEarnings = parsedMinutes && hourlyRate !== null ? Math.round((parsedMinutes * hourlyRate) / 60) : null;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const nextErrors = {};

    if (!date) nextErrors.date = 'Укажите дату';
    else if (date > todayLocal()) nextErrors.date = 'Нельзя указать будущую дату';

    const minutes = parseHoursToMinutes(hours);
    if (!hours.trim()) nextErrors.hours = 'Укажите количество часов';
    else if (minutes === null) nextErrors.hours = 'Введите от 0 до 24 часов: например, 8 или 7:30';
    if (note.trim().length > 200) nextErrors.note = 'Комментарий не должен превышать 200 символов';

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload = { date, minutes, note: note.trim() };
    setSaving(true);
    setServerError('');
    try {
      const data = entry
        ? await apiPatch(`/work/entries/${entry.id}`, payload)
        : await apiPost('/work/entries', payload);
      onSaved(data.entry, entry ? 'updated' : 'created');
    } catch (requestError) {
      setServerError(requestError.message || 'Не удалось сохранить рабочий день. Попробуйте ещё раз.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => {} : onClose}
      title={entry ? 'Редактировать рабочий день' : 'Новый рабочий день'}
      description="Укажите дату и сколько часов вы отработали — заработок посчитается автоматически."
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

          <div className={`form-field ${errors.hours ? 'has-error' : ''}`}>
            <label className="field-label" htmlFor="work-hours">
              Отработано часов
            </label>
            <span className="amount-input-wrap">
              <input
                id="work-hours"
                type="text"
                inputMode="decimal"
                className="amount-input"
                value={hours}
                onChange={(event) => {
                  setHours(sanitizeHoursInput(event.target.value));
                  clearError('hours');
                }}
                placeholder="8 или 7:30"
                autoComplete="off"
                data-autofocus
                aria-invalid={Boolean(errors.hours)}
              />
              <span className="amount-suffix">ч</span>
            </span>
            {errors.hours ? <span className="field-error">{errors.hours}</span> : null}
            <div className="quick-amounts" aria-label="Быстрый выбор часов">
              {QUICK_HOURS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className="quick-amount"
                  onClick={() => {
                    setHours(value);
                    clearError('hours');
                  }}
                >
                  {value} ч
                </button>
              ))}
              <button
                type="button"
                className="quick-amount"
                onClick={() => {
                  setHours('7:30');
                  clearError('hours');
                }}
              >
                7:30
              </button>
            </div>
            <span className="field-hint">
              Можно вводить дробно: 7,5 — это 7 часов 30 минут, или в формате 7:30.
            </span>
          </div>

          <div
            className={`payment-preview ${
              previewEarnings !== null ? 'is-success' : ''
            }`.trim()}
            aria-live="polite"
          >
            {hourlyRate === null ? (
              <span>Ставка за час не указана — заработок появится после её сохранения.</span>
            ) : previewEarnings !== null ? (
              <>
                <span>Заработок за этот день</span>
                <strong>{formatMoney(previewEarnings, currency)}</strong>
              </>
            ) : (
              <span>Введите часы — здесь появится заработок за день.</span>
            )}
          </div>

          <div className="form-row">
            <label className={`form-field ${errors.date ? 'has-error' : ''}`}>
              <span className="field-label">Дата</span>
              <input
                type="date"
                value={date}
                max={todayLocal()}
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
                placeholder="Например, ночная смена"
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
            {saving ? 'Сохраняем…' : entry ? 'Сохранить изменения' : 'Добавить день'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
