import { Link } from 'react-router-dom';

export function LogoMark({ size = 38 }) {
  return (
    <span className="logo-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 64 64" width={size} height={size} focusable="false">
        <rect width="64" height="64" rx="18" fill="var(--accent)" />
        <rect x="15" y="37" width="8.5" height="14" rx="4.25" fill="#0f2a23" />
        <rect x="27.75" y="29" width="8.5" height="22" rx="4.25" fill="#0f2a23" />
        <rect x="40.5" y="18" width="8.5" height="33" rx="4.25" fill="#0f2a23" />
      </svg>
    </span>
  );
}

export function Logo({ variant = 'dark', to = '/', onClick, className = '' }) {
  return (
    <Link to={to} onClick={onClick} className={`logo logo--${variant} ${className}`.trim()} aria-label="CashFlow Tracker — на главную">
      <LogoMark />
      <span className="logo-text">
        <span className="logo-name">
          CashFlow<span className="logo-dot">.</span>
        </span>
        <span className="logo-tag">Tracker</span>
      </span>
    </Link>
  );
}
