import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal.jsx';

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  children,
  confirmLabel = 'Удалить',
  cancelLabel = 'Отмена',
  tone = 'danger',
  loading = false,
  confirmDisabled = false,
  icon: Icon = AlertTriangle,
}) {
  return (
    <Modal open={open} onClose={loading ? () => {} : onClose} title={title} size="sm">
      <div className={`confirm-content confirm-content--${tone}`}>
        <span className="confirm-icon" aria-hidden="true">
          <Icon size={24} strokeWidth={2} />
        </span>
        <div className="confirm-text">
          {description ? <p>{description}</p> : null}
          {children}
        </div>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn--secondary" onClick={onClose} disabled={loading}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className={`btn ${tone === 'danger' ? 'btn--danger' : 'btn--primary'}`}
          onClick={onConfirm}
          disabled={loading || confirmDisabled}
        >
          {loading ? 'Подождите…' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
