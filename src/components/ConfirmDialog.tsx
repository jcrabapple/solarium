import React, { useEffect, useId, useRef } from 'react';
import { AlertTriangle, HelpCircle } from 'lucide-react';
import { useAppActions, useAppModals, type ConfirmDialogState } from '../state/AppContext';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import '../styles/features/modals.css';

interface ConfirmDialogContentProps {
  dialog: ConfirmDialogState;
  onResolve: (confirmed: boolean) => void;
}

const ConfirmDialogContent: React.FC<ConfirmDialogContentProps> = ({ dialog, onResolve }) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  const isDanger = dialog.tone === 'danger';
  const initialFocusRef = isDanger ? cancelBtnRef : confirmBtnRef;

  useDialogFocusTrap(true, cardRef, initialFocusRef);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      onResolve(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onResolve]);

  return (
    <div
      className="modal-backdrop confirm-dialog-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={dialog.description ? descriptionId : undefined}
      onClick={() => onResolve(false)}
    >
      <div
        ref={cardRef}
        className="modal-card confirm-dialog-card"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="confirm-dialog-header">
          <span
            className={`confirm-dialog-icon${isDanger ? ' is-danger' : ''}`}
            aria-hidden="true"
          >
            {isDanger ? <AlertTriangle size={18} /> : <HelpCircle size={18} />}
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 id={titleId} className="confirm-dialog-title">
              {dialog.title}
            </h2>
            {dialog.description && (
              <p id={descriptionId} className="confirm-dialog-description">
                {dialog.description}
              </p>
            )}
          </div>
        </div>

        <div className="confirm-dialog-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn"
            onClick={() => onResolve(false)}
          >
            {dialog.cancelLabel}
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            className={isDanger ? 'btn btn-danger' : 'btn btn-primary'}
            onClick={() => onResolve(true)}
          >
            {dialog.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const ConfirmDialog: React.FC = () => {
  const { confirmDialog } = useAppModals();
  const { resolveConfirm } = useAppActions();

  if (!confirmDialog) return null;

  return <ConfirmDialogContent key={confirmDialog.id} dialog={confirmDialog} onResolve={resolveConfirm} />;
};
