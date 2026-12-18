import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ChartColumn,
  CircleAlert,
  Eye,
  EyeOff,
  HandCoins,
  LoaderCircle,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserRound,
  WalletCards,
} from 'lucide-react';
import { api } from '../api.js';
import { Logo } from '../components/Logo.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

const FEATURES = [
  { icon: WalletCards, title: 'Все счета вместе', text: 'Карта, наличные и накопления с реальным балансом.' },
  { icon: HandCoins, title: 'Долги без процентов', text: 'Рассрочки и долги перед близкими — без ставок и переплат.' },
  { icon: ChartColumn, title: 'Понятная аналитика', text: 'Видно, куда уходят деньги и сколько остаётся.' },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[a-zA-Zа-яА-Я]{2,}$/;

export function AuthPage({ mode = 'login' }) {
  const isLogin = mode === 'login';
  const { login, register, loginDemo } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from?.pathname || '/';

  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [pending, setPending] = useState(null);
  const [demoEnabled, setDemoEnabled] = useState(false);

  useEffect(() => {
    document.title = `${isLogin ? 'Вход' : 'Регистрация'} — CashFlow Tracker`;
    setForm({ name: '', email: '', password: '' });
    setFieldErrors({});
    setError('');
    setShowPassword(false);
    setPending(null);
  }, [isLogin]);

  useEffect(() => {
    let active = true;
    api('/auth/config')
      .then((config) => {
        if (active) setDemoEnabled(Boolean(config?.demoEnabled));
      })
      .catch(() => {
        if (active) setDemoEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const updateField = (key) => (event) => {
    const { value } = event.target;
    setForm((current) => ({ ...current, [key]: value }));
    if (fieldErrors[key]) setFieldErrors((current) => ({ ...current, [key]: undefined }));
    if (error) setError('');
  };

  const validate = () => {
    const errors = {};
    if (!isLogin && form.name.trim().length < 2) errors.name = 'Введите имя — минимум 2 символа';
    if (!EMAIL_PATTERN.test(form.email.trim())) errors.email = 'Введите корректный email, например name@mail.ru';
    if (isLogin && !form.password) errors.password = 'Введите пароль';
    if (!isLogin && form.password.length < 8) errors.password = 'Пароль должен содержать минимум 8 символов';
    return errors;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (pending) return;
    const errors = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setPending('form');
    setError('');
    try {
      if (isLogin) {
        const user = await login(form.email.trim(), form.password);
        toast.success(`С возвращением, ${user.name.split(' ')[0]}!`);
      } else {
        await register(form.name.trim(), form.email.trim(), form.password);
        toast.success('Аккаунт создан. Добро пожаловать в CashFlow Tracker!');
      }
      navigate(redirectTo, { replace: true });
    } catch (requestError) {
      setError(requestError.message || 'Не удалось выполнить вход. Попробуйте ещё раз.');
    } finally {
      setPending(null);
    }
  };

  const handleDemo = async () => {
    if (pending || !demoEnabled) return;
    setPending('demo');
    setError('');
    try {
      await loginDemo();
      toast.success('Демо-кабинет открыт. Осмотритесь — данные можно менять.');
      navigate('/', { replace: true });
    } catch (requestError) {
      setError(requestError.message || 'Не удалось открыть демо-кабинет.');
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="auth-page">
      <section className="auth-showcase" aria-label="О сервисе CashFlow Tracker">
        <div className="auth-orbit auth-orbit--one" aria-hidden="true" />
        <div className="auth-orbit auth-orbit--two" aria-hidden="true" />
        <div className="auth-glow" aria-hidden="true" />

        <div className="auth-showcase-top">
          <Logo variant="light" to="/" />
          <span className="auth-badge">Личные финансы без процентов и риба</span>
        </div>

        <div className="auth-showcase-main">
          <p className="auth-eyebrow">
            <span aria-hidden="true" />
            Просто о ваших деньгах
          </p>
          <h1 className="auth-title">
            Деньги под контролем.
            <span>Долги — на виду.</span>
          </h1>
          <p className="auth-lead">
            CashFlow Tracker собирает счета, операции и долги в одном месте. Вы всегда знаете, сколько у вас есть, куда уходят
            деньги и сколько осталось выплатить. Только беспроцентные долги и рассрочки — без ставок и риба.
          </p>

          <div className="auth-snapshot" aria-hidden="true">
            <div className="snapshot-head">
              <div>
                <span className="snapshot-label">Общий баланс</span>
                <strong className="snapshot-amount">367 060 ₽</strong>
              </div>
              <span className="snapshot-trend">
                <TrendingUp size={13} />
                +12,4%
              </span>
            </div>
            <div className="snapshot-chart">
              {[38, 52, 46, 68, 60, 82].map((height, index) => (
                <span key={height + index} className={index === 5 ? 'is-last' : ''} style={{ height: `${height}%` }} />
              ))}
            </div>
            <div className="snapshot-legend">
              <span>
                <i className="snapshot-dot snapshot-dot--income" />
                Доходы <b>95 000 ₽</b>
              </span>
              <span>
                <i className="snapshot-dot snapshot-dot--debt" />
                Долги <b>123 000 ₽</b>
              </span>
            </div>
          </div>

          <ul className="auth-features">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <li key={feature.title}>
                  <span className="auth-feature-icon" aria-hidden="true">
                    <Icon size={18} />
                  </span>
                  <div>
                    <strong>{feature.title}</strong>
                    <span>{feature.text}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="auth-showcase-foot">Личный кабинет помнит ваши данные: счета, операции, долги и настройки.</p>
      </section>

      <section className="auth-panel">
        <div className="auth-mobile-brand">
          <Logo variant="dark" to="/" />
          <span className="auth-mobile-tag">Личные финансы без процентов и риба</span>
        </div>

        <div className="auth-card">
          <div className="auth-tabs" role="tablist" aria-label="Вход и регистрация">
            <Link to="/login" className={isLogin ? 'is-active' : ''} aria-current={isLogin ? 'page' : undefined} replace>
              Войти
            </Link>
            <Link to="/register" className={!isLogin ? 'is-active' : ''} aria-current={!isLogin ? 'page' : undefined} replace>
              Регистрация
            </Link>
          </div>

          <div className="auth-card-head">
            <h2>{isLogin ? 'Вход в личный кабинет' : 'Начните вести финансы'}</h2>
            <p>
              {isLogin
                ? 'Введите email и пароль — все ваши данные уже на месте.'
                : 'Создайте аккаунт, чтобы сохранять операции и следить за долгами.'}
            </p>
          </div>

          {error ? (
            <div className="form-alert form-alert--error" role="alert">
              <CircleAlert size={18} aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            {!isLogin ? (
              <label className={`form-field ${fieldErrors.name ? 'has-error' : ''}`}>
                <span className="field-label">Имя</span>
                <span className="input-wrap">
                  <UserRound size={18} className="input-icon" aria-hidden="true" />
                  <input
                    type="text"
                    name="name"
                    value={form.name}
                    onChange={updateField('name')}
                    placeholder="Как к вам обращаться"
                    autoComplete="name"
                    maxLength={60}
                    aria-invalid={Boolean(fieldErrors.name)}
                  />
                </span>
                {fieldErrors.name ? <span className="field-error">{fieldErrors.name}</span> : null}
              </label>
            ) : null}

            <label className={`form-field ${fieldErrors.email ? 'has-error' : ''}`}>
              <span className="field-label">Email</span>
              <span className="input-wrap">
                <Mail size={18} className="input-icon" aria-hidden="true" />
                <input
                  type="email"
                  name="email"
                  value={form.email}
                  onChange={updateField('email')}
                  placeholder="name@example.com"
                  autoComplete="email"
                  inputMode="email"
                  maxLength={254}
                  aria-invalid={Boolean(fieldErrors.email)}
                />
              </span>
              {fieldErrors.email ? <span className="field-error">{fieldErrors.email}</span> : null}
            </label>

            <label className={`form-field ${fieldErrors.password ? 'has-error' : ''}`}>
              <span className="field-label">Пароль</span>
              <span className="input-wrap input-wrap--action">
                <LockKeyhole size={18} className="input-icon" aria-hidden="true" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  value={form.password}
                  onChange={updateField('password')}
                  placeholder={isLogin ? 'Ваш пароль' : 'Минимум 8 символов'}
                  autoComplete={isLogin ? 'current-password' : 'new-password'}
                  maxLength={128}
                  aria-invalid={Boolean(fieldErrors.password)}
                />
                <button
                  type="button"
                  className="input-action"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  title={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </span>
              {fieldErrors.password ? <span className="field-error">{fieldErrors.password}</span> : null}
            </label>

            <button type="submit" className="btn btn--primary btn--lg btn--full auth-submit" disabled={Boolean(pending)}>
              {pending === 'form' ? <LoaderCircle size={19} className="spin" aria-hidden="true" /> : null}
              <span>{pending === 'form' ? 'Подождите…' : isLogin ? 'Войти в кабинет' : 'Создать аккаунт'}</span>
              {pending !== 'form' ? <ArrowRight size={18} aria-hidden="true" /> : null}
            </button>
          </form>

          {isLogin ? (
            demoEnabled ? (
              <>
                <div className="auth-divider">
                  <span>или</span>
                </div>
                <button type="button" className="btn btn--secondary btn--lg btn--full auth-demo-btn" onClick={handleDemo} disabled={Boolean(pending)}>
                  {pending === 'demo' ? <LoaderCircle size={18} className="spin" aria-hidden="true" /> : <Sparkles size={18} aria-hidden="true" />}
                  <span>{pending === 'demo' ? 'Открываем демо…' : 'Открыть демо-кабинет'}</span>
                </button>
                <p className="auth-demo-hint">Готовый пример с операциями и долгами — можно всё попробовать без регистрации.</p>
              </>
            ) : null
          ) : (
            <p className="auth-register-hint">После регистрации вы сразу попадёте в личный кабинет. Это займёт меньше минуты.</p>
          )}

          <div className="auth-remember">
            <ShieldCheck size={17} aria-hidden="true" />
            <span>Мы запомним вас на 30 дней: при следующем визите данные и настройки будут на месте.</span>
          </div>
        </div>

        <footer className="auth-footer">© {new Date().getFullYear()} CashFlow Tracker · Учёт личных финансов и беспроцентных долгов</footer>
      </section>
    </div>
  );
}
