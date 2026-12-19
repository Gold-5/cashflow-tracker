import { useEffect } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  BriefcaseBusiness,
  ChartColumn,
  HandCoins,
  LayoutDashboard,
  LogOut,
  Settings,
  ShieldCheck,
  WalletCards,
} from 'lucide-react';
import { Logo } from './Logo.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { getInitials } from '../format.js';

const NAV_ITEMS = [
  { to: '/', label: 'Обзор', icon: LayoutDashboard, end: true },
  { to: '/operations', label: 'Операции', icon: ArrowLeftRight },
  { to: '/work', label: 'Работа', icon: BriefcaseBusiness },
  { to: '/debts', label: 'Долги', icon: HandCoins },
  { to: '/accounts', label: 'Счета', icon: WalletCards },
  { to: '/analytics', label: 'Аналитика', icon: ChartColumn },
];

const PAGE_TITLES = {
  '/': 'Обзор',
  '/operations': 'Операции',
  '/work': 'Работа',
  '/debts': 'Долги',
  '/accounts': 'Счета',
  '/analytics': 'Аналитика',
  '/settings': 'Настройки',
};

export function AppLayout() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const pageTitle = PAGE_TITLES[location.pathname] ?? 'Личный кабинет';
    document.title = `${pageTitle} — CashFlow Tracker`;
    window.scrollTo(0, 0);
  }, [location.pathname]);

  const initials = getInitials(user?.name);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
    toast.info('Вы вышли из аккаунта. Данные сохранены — войдите снова, чтобы продолжить.');
  };

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Боковая панель">
        <div className="sidebar-brand">
          <Logo variant="light" to="/" />
        </div>

        <p className="sidebar-caption">Личный кабинет</p>
        <nav className="sidebar-nav" aria-label="Основная навигация">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `side-link ${isActive ? 'is-active' : ''}`}>
                <Icon size={20} strokeWidth={2} aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-spacer" />

        <div className="sidebar-note">
          <span className="sidebar-note-icon" aria-hidden="true">
            <ShieldCheck size={17} />
          </span>
          <p>Все операции, счета и долги сохраняются в вашем аккаунте.</p>
        </div>

        <div className="sidebar-user">
          <span className="avatar" aria-hidden="true">
            {initials}
          </span>
          <div className="sidebar-user-info">
            <strong title={user?.name}>{user?.name}</strong>
            <span title={user?.email}>{user?.email}</span>
          </div>
          <NavLink to="/settings" className={({ isActive }) => `side-icon-btn ${isActive ? 'is-active' : ''}`} aria-label="Настройки" title="Настройки">
            <Settings size={18} />
          </NavLink>
          <button type="button" className="side-icon-btn" onClick={handleLogout} aria-label="Выйти из аккаунта" title="Выйти из аккаунта">
            <LogOut size={18} />
          </button>
        </div>
      </aside>

      <div className="app-frame">
        <header className="mobile-header">
          <Logo variant="dark" to="/" />
          <NavLink to="/settings" className={({ isActive }) => `avatar avatar--button ${isActive ? 'is-active' : ''}`} aria-label="Настройки профиля">
            {initials}
          </NavLink>
        </header>

        <main className="app-main">
          <div className="app-content">
            <Outlet />
          </div>
        </main>

        <nav className="bottom-nav" aria-label="Мобильная навигация">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `bottom-link ${isActive ? 'is-active' : ''}`}>
                <Icon size={21} strokeWidth={2} aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
