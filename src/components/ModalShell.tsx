import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useAppModals } from '../state/AppContext';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import '../styles/features/modals.css';

export interface ModalShellProps {
  open?: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  headerActions?: React.ReactNode;
  closeLabel?: string;
  titleId?: string;
  footer?: React.ReactNode;
  asForm?: boolean;
  onSubmit?: React.ComponentProps<'form'>['onSubmit'];
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  backdropClassName?: string;
  cardClassName?: string;
  cardStyle?: React.CSSProperties;
  cardId?: string;
  children: React.ReactNode;
}

const ModalShellContent: React.FC<Omit<ModalShellProps, 'open'>> = ({
  onClose,
  title,
  subtitle,
  icon,
  headerActions,
  closeLabel = 'Close dialog',
  titleId,
  footer,
  asForm,
  onSubmit,
  initialFocusRef,
  backdropClassName,
  cardClassName,
  cardStyle,
  cardId,
  children,
}) => {
  const modals = useAppModals();
  const hasConfirmDialog = Boolean(modals?.confirmDialog);
  const cardRef = useRef<HTMLDivElement>(null);
  const generatedTitleId = useId();
  const resolvedTitleId = titleId ?? generatedTitleId;

  useDialogFocusTrap(true, cardRef, initialFocusRef);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (hasConfirmDialog) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hasConfirmDialog, onClose]);

  const useFormWrapper = Boolean(asForm || onSubmit);
  const bodyAndFooter = (
    <>
      <div className="modal-body">{children}</div>
      {footer ? <footer className="modal-footer">{footer}</footer> : null}
    </>
  );

  return (
    <div
      className={backdropClassName ? `modal-backdrop ${backdropClassName}` : 'modal-backdrop'}
      role="dialog"
      aria-modal="true"
      aria-labelledby={resolvedTitleId}
      onClick={onClose}
    >
      <div
        ref={cardRef}
        id={cardId}
        className={cardClassName ? `modal-card ${cardClassName}` : 'modal-card'}
        style={cardStyle}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-header-main">
            {icon ? (
              <span className="modal-header-icon" aria-hidden="true">
                {icon}
              </span>
            ) : null}
            <div className="modal-header-titles">
              <h2 id={resolvedTitleId} className="modal-title">
                {title}
              </h2>
              {subtitle ? <div className="modal-subtitle">{subtitle}</div> : null}
            </div>
          </div>
          <div className="modal-header-actions">
            {headerActions}
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label={closeLabel}
              onClick={onClose}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        {useFormWrapper ? (
          <form className="modal-form" onSubmit={onSubmit}>
            {bodyAndFooter}
          </form>
        ) : (
          bodyAndFooter
        )}
      </div>
    </div>
  );
};

export const ModalShell: React.FC<ModalShellProps> = ({ open = true, ...props }) => {
  if (!open) return null;
  return <ModalShellContent {...props} />;
};
