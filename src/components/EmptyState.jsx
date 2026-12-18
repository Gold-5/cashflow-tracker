import { Inbox } from 'lucide-react';

export function EmptyState({ icon: Icon = Inbox, title, text, action, compact = false, className = '' }) {
  return (
    <div className={`empty-state ${compact ? 'empty-state--compact' : ''} ${className}`.trim()}>
      <span className="empty-state-icon" aria-hidden="true">
        <Icon size={compact ? 22 : 26} strokeWidth={1.9} />
      </span>
      <h3 className="empty-state-title">{title}</h3>
      {text ? <p className="empty-state-text">{text}</p> : null}
      {action ? <div className="empty-state-action">{action}</div> : null}
    </div>
  );
}
