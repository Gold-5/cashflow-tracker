import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  CircleAlert,
  Info,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  ShieldCheck,
  Trash2,
  UserRound,
} from 'lucide-react';
import { apiDelete, apiPatch, apiPost } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { CURRENCY_CODES } from '../constants.js';
import {
  amountToInput,
  currencyName,
  currencySymbol,
  parseAmountInput,
  sanitizeAmountInput,
} from '../format.js';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';

export function SettingsPage() {
  const { user, updateUser, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [name, setName] = useState(user.name);
  const [currency, setCurrency] = useState(user.currency);
  const [budget, setBudget] = useState(user.monthlyBudget !== null ? amountToInput(user.monthlyBudget) : '');
  const [profileErrors, setProfileErrors] = useState({});
  const [profileError, setProfileError] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordErrors, setPasswordErrors] = useState({});
  const [passwordError, setPasswordError] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  const budgetMinor = budget.trim() === '' ? null : parseAmountInput(budget, { allowZero: true });
  const profileDirty =
    name.trim() !== user.name ||
    currency !== user.currency ||
    (budget.trim() === '' ? user.monthlyBudget !== null : budgetMinor !== user.monthlyBudget);

  const currencyChanged = currency !== user.currency;

  const handleProfileSubmit = async (event) => {
    event.preventDefault();
    if (savingProfile) return;
    const errors = {};
    if (name.trim().length < 2) errors.name = 'Имя должно содержать минимум 2 символа';
    else if (name.trim().length > 60) errors.name = 'Имя не должно превышать 60 символов';
    if (budget.trim() !== '') {
      if (budgetMinor === null) errors.budget = 'Введите корректную сумму: например, 80000 или 80000,50';
      else if (budgetMinor === 0) errors.budget = 'Бюджет должен быть больше нуля. Чтобы убрать лимит, оставьте поле пустым.';
    }
    if (Object.keys(errors).length > 0) {
      setProfileErrors(errors);
      return;
    }

    setSavingProfile(true);
    setProfileError('');
    try {
      const data = await apiPatch('/profile', {
        name: name.trim(),
        currency,
        monthlyBudget: budget.trim() === '' ? null : budgetMinor,
      });
      updateUser(data.user);
      setName(data.user.name);
      setCurrency(data.user.currency);
      setBudget(data.user.monthlyBudget !== null ? amountToInput(data.user.monthlyBudget) : '');
      setProfileErrors({});
      toast.success('Настройки сохранены');
    } catch (requestError) {
      setProfileError(requestError.message || 'Не удалось сохранить настройки. Попробуйте ещё раз.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordSubmit = async (event) => {
    event.preventDefault();
    if (savingPassword) return;
    const errors = {};
    if (!currentPassword) errors.currentPassword = 'Введите текущий пароль';
    if (newPassword.length < 8) errors.newPassword = 'Новый пароль должен содержать минимум 8 символов';
    else if (newPassword === currentPassword) errors.newPassword = 'Новый пароль должен отличаться от текущего';
    if (!confirmPassword) errors.confirmPassword = 'Повторите новый пароль';
    else if (confirmPassword !== newPassword) errors.confirmPassword = 'Пароли не совпадают';
    if (Object.keys(errors).length > 0) {
      setPasswordErrors(errors);
      return;
    }

    setSavingPassword(true);
    setPasswordError('');
    try {
      const data = await apiPost('/profile/password', { currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordErrors({});
      toast.success(data.message || 'Пароль изменён');
    } catch (requestError) {
      setPasswordError(requestError.message || 'Не удалось изменить пароль. Попробуйте ещё раз.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
    toast.info('Вы вышли из аккаунта. Данные сохранены — войдите снова, чтобы продолжить.');
  };

  const openDeleteDialog = () => {
    setDeletePassword('');
    setDeleteError('');
    setDeleteOpen(true);
  };

  const handleDeleteAccount = async () => {
    if (deleting) return;
    if (!deletePassword) {
      setDeleteError('Введите пароль, чтобы подтвердить удаление аккаунта.');
      return;
    }
    setDeleting(true);
    setDeleteError('');
    try {
      await apiDelete('/profile', { password: deletePassword });
      setDeleteOpen(false);
      await logout();
      navigate('/login', { replace: true });
      toast.success('Аккаунт и все данные удалены.');
    } catch (requestError) {
      setDeleteError(requestError.message || 'Не удалось удалить аккаунт. Попробуйте ещё раз.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="page settings-page">
      <header className="page-head">
        <div className="page-head-text">
          <h1 className="page-title">Настройки</h1>
          <p className="page-subtitle">Профиль, валюта, бюджет и безопасность аккаунта.</p>
        </div>
      </header>

      <div className="settings-container">
        <section className="card settings-card">
          <div className="settings-card-head">
            <span className="settings-card-icon" aria-hidden="true">
              <UserRound size={21} />
            </span>
            <div>
              <h2>Профиль и валюта</h2>
              <p>Имя, валюта отображения сумм и бюджет расходов на месяц.</p>
            </div>
          </div>

          {profileError ? (
            <div className="form-alert form-alert--error" role="alert">
              <CircleAlert size={18} aria-hidden="true" />
              <span>{profileError}</span>
            </div>
          ) : null}

          <form className="settings-form" onSubmit={handleProfileSubmit} noValidate>
            <div className="form-row">
              <label className={`form-field ${profileErrors.name ? 'has-error' : ''}`}>
                <span className="field-label">Имя</span>
                <input
                  type="text"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    if (profileErrors.name) setProfileErrors((current) => ({ ...current, name: undefined }));
                  }}
                  maxLength={60}
                  autoComplete="name"
                  aria-invalid={Boolean(profileErrors.name)}
                />
                {profileErrors.name ? <span className="field-error">{profileErrors.name}</span> : null}
              </label>

              <label className="form-field">
                <span className="field-label">Email</span>
                <input type="email" value={user.email} disabled readOnly />
                <span className="field-hint">Email используется для входа в аккаунт.</span>
              </label>
            </div>

            <div className="form-row">
              <label className="form-field">
                <span className="field-label">Валюта</span>
                <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
                  {CURRENCY_CODES.map((code) => (
                    <option key={code} value={code}>
                      {code} — {currencyName(code)}
                    </option>
                  ))}
                </select>
                <span className="field-hint">Все суммы в кабинете будут показаны в этой валюте.</span>
              </label>

              <label className={`form-field ${profileErrors.budget ? 'has-error' : ''}`}>
                <span className="field-label">
                  Бюджет расходов на месяц <span className="field-optional">необязательно</span>
                </span>
                <span className="amount-input-wrap amount-input-wrap--compact">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={budget}
                    onChange={(event) => {
                      setBudget(sanitizeAmountInput(event.target.value));
                      if (profileErrors.budget) setProfileErrors((current) => ({ ...current, budget: undefined }));
                    }}
                    placeholder="Например, 80000"
                    autoComplete="off"
                    aria-invalid={Boolean(profileErrors.budget)}
                  />
                  <span className="amount-suffix">{currencySymbol(currency)}</span>
                </span>
                {profileErrors.budget ? (
                  <span className="field-error">{profileErrors.budget}</span>
                ) : (
                  <span className="field-hint">Используется в обзоре для контроля расходов. Оставьте пустым, чтобы убрать бюджет.</span>
                )}
              </label>
            </div>

            {currencyChanged ? (
              <div className="form-note">
                <Info size={17} aria-hidden="true" />
                <span>
                  Суммы не конвертируются: изменится только обозначение валюты. Например, 1 000 ₽ станет 1 000 $.
                </span>
              </div>
            ) : null}

            <div className="settings-form-footer">
              <button type="submit" className="btn btn--primary" disabled={savingProfile || !profileDirty}>
                {savingProfile ? <LoaderCircle size={18} className="spin" aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}
                {savingProfile ? 'Сохраняем…' : 'Сохранить изменения'}
              </button>
            </div>
          </form>
        </section>

        <section className="card settings-card">
          <div className="settings-card-head">
            <span className="settings-card-icon" aria-hidden="true">
              <LockKeyhole size={21} />
            </span>
            <div>
              <h2>Безопасность</h2>
              <p>Смена пароля. После неё сессии на других устройствах завершатся.</p>
            </div>
          </div>

          {passwordError ? (
            <div className="form-alert form-alert--error" role="alert">
              <CircleAlert size={18} aria-hidden="true" />
              <span>{passwordError}</span>
            </div>
          ) : null}

          <form className="settings-form" onSubmit={handlePasswordSubmit} noValidate>
            <div className="form-row form-row--three">
              <label className={`form-field ${passwordErrors.currentPassword ? 'has-error' : ''}`}>
                <span className="field-label">Текущий пароль</span>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(event) => {
                    setCurrentPassword(event.target.value);
                    if (passwordErrors.currentPassword) setPasswordErrors((current) => ({ ...current, currentPassword: undefined }));
                  }}
                  autoComplete="current-password"
                  placeholder="Введите текущий пароль"
                  aria-invalid={Boolean(passwordErrors.currentPassword)}
                />
                {passwordErrors.currentPassword ? <span className="field-error">{passwordErrors.currentPassword}</span> : null}
              </label>

              <label className={`form-field ${passwordErrors.newPassword ? 'has-error' : ''}`}>
                <span className="field-label">Новый пароль</span>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(event) => {
                    setNewPassword(event.target.value);
                    if (passwordErrors.newPassword) setPasswordErrors((current) => ({ ...current, newPassword: undefined }));
                  }}
                  autoComplete="new-password"
                  placeholder="Минимум 8 символов"
                  aria-invalid={Boolean(passwordErrors.newPassword)}
                />
                {passwordErrors.newPassword ? (
                  <span className="field-error">{passwordErrors.newPassword}</span>
                ) : (
                  <span className="field-hint">Минимум 8 символов.</span>
                )}
              </label>

              <label className={`form-field ${passwordErrors.confirmPassword ? 'has-error' : ''}`}>
                <span className="field-label">Повторите новый пароль</span>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => {
                    setConfirmPassword(event.target.value);
                    if (passwordErrors.confirmPassword) setPasswordErrors((current) => ({ ...current, confirmPassword: undefined }));
                  }}
                  autoComplete="new-password"
                  placeholder="Ещё раз"
                  aria-invalid={Boolean(passwordErrors.confirmPassword)}
                />
                {passwordErrors.confirmPassword ? <span className="field-error">{passwordErrors.confirmPassword}</span> : null}
              </label>
            </div>

            <div className="settings-form-footer">
              <button type="submit" className="btn btn--primary" disabled={savingPassword}>
                {savingPassword ? <LoaderCircle size={18} className="spin" aria-hidden="true" /> : <LockKeyhole size={17} aria-hidden="true" />}
                {savingPassword ? 'Меняем пароль…' : 'Изменить пароль'}
              </button>
            </div>
          </form>
        </section>

        <section className="card settings-session">
          <div className="settings-session-text">
            <span className="settings-session-icon" aria-hidden="true">
              <ShieldCheck size={22} />
            </span>
            <div>
              <strong>Сессия на этом устройстве</strong>
              <p>Вы остаётесь в аккаунте 30 дней. Выйдите, если пользуетесь общим компьютером.</p>
            </div>
          </div>
          <button type="button" className="btn btn--secondary" onClick={handleLogout}>
            <LogOut size={17} aria-hidden="true" />
            Выйти из аккаунта
          </button>
        </section>

        <section className="card settings-card settings-card--danger">
          <div className="settings-card-head">
            <span className="settings-card-icon settings-card-icon--danger" aria-hidden="true">
              <Trash2 size={21} />
            </span>
            <div>
              <h2>Удаление аккаунта</h2>
              <p>Безвозвратное удаление аккаунта и всех связанных данных.</p>
            </div>
          </div>
          <div className="danger-row">
            <div>
              <strong>Удалить аккаунт и все данные</strong>
              <span>Счета, операции, долги и история платежей будут удалены безвозвратно. Восстановить их не получится.</span>
            </div>
            <button type="button" className="btn btn--danger-outline" onClick={openDeleteDialog}>
              <Trash2 size={16} aria-hidden="true" />
              Удалить аккаунт
            </button>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => {
          if (!deleting) setDeleteOpen(false);
        }}
        onConfirm={handleDeleteAccount}
        title="Удалить аккаунт?"
        description="Все счета, операции, долги и история платежей будут удалены безвозвратно. Это действие нельзя отменить."
        confirmLabel="Удалить аккаунт навсегда"
        cancelLabel="Оставить аккаунт"
        loading={deleting}
      >
        <label className={`form-field ${deleteError ? 'has-error' : ''}`}>
          <span className="field-label">Введите пароль для подтверждения</span>
          <input
            type="password"
            value={deletePassword}
            onChange={(event) => {
              setDeletePassword(event.target.value);
              if (deleteError) setDeleteError('');
            }}
            placeholder="Ваш пароль"
            autoComplete="current-password"
            data-autofocus
            aria-invalid={Boolean(deleteError)}
          />
        </label>
        {deleteError ? (
          <div className="form-alert form-alert--error" role="alert">
            <CircleAlert size={18} aria-hidden="true" />
            <span>{deleteError}</span>
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
