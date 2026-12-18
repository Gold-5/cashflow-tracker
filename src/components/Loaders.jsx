import { LoaderCircle } from 'lucide-react';
import { Logo } from './Logo.jsx';

export function FullPageLoader({ label = 'Загружаем ваши финансы…' }) {
  return (
    <div className="page-loader" role="status" aria-live="polite">
      <div className="page-loader-brand">
        <Logo variant="dark" to="/" />
      </div>
      <div className="page-loader-status">
        <LoaderCircle size={18} className="spin" aria-hidden="true" />
        <span>{label}</span>
      </div>
    </div>
  );
}

export function InlineLoader({ label = 'Загрузка…' }) {
  return (
    <span className="inline-loader" role="status">
      <LoaderCircle size={16} className="spin" aria-hidden="true" />
      {label}
    </span>
  );
}

export function Skeleton({ width, height, radius, className = '', style }) {
  return (
    <span
      className={`skeleton ${className}`.trim()}
      style={{ width, height, borderRadius: radius, ...style }}
      aria-hidden="true"
    />
  );
}
