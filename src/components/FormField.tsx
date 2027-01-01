import React, { useId } from 'react';
import { AlertTriangle } from 'lucide-react';
import '../styles/features/form-utilities.css';

export function mergeDescribedBy(
  ...ids: Array<string | null | undefined | false>
): string | undefined {
  const tokens: string[] = [];
  for (const id of ids) {
    if (!id) continue;
    for (const part of id.trim().split(/\s+/)) {
      if (part && !tokens.includes(part)) {
        tokens.push(part);
      }
    }
  }
  return tokens.length > 0 ? tokens.join(' ') : undefined;
}

export interface FieldErrorProps {
  id?: string;
  message?: string | null;
  className?: string;
  style?: React.CSSProperties;
}

export const FieldError: React.FC<FieldErrorProps> = ({
  id,
  message,
  className,
  style,
}) => {
  if (!message) return null;

  const classes = ['field-error', className].filter(Boolean).join(' ');

  return (
    <div id={id} role="alert" className={classes} style={style}>
      <AlertTriangle size={14} className="field-error-icon" aria-hidden="true" />
      <span className="field-error-message">{message}</span>
    </div>
  );
};

export interface FormFieldControlProps {
  id: string;
  labelId: string;
  errorId: string | undefined;
  hintId: string | undefined;
  ariaDescribedBy: string | undefined;
  ariaInvalid: true | undefined;
}

export interface FormFieldProps {
  id?: string;
  label: React.ReactNode;
  error?: string | null;
  hint?: React.ReactNode;
  hideLabel?: boolean;
  compact?: boolean;
  className?: string;
  labelClassName?: string;
  style?: React.CSSProperties;
  children: React.ReactNode | ((controlProps: FormFieldControlProps) => React.ReactNode);
}

export const FormField: React.FC<FormFieldProps> = ({
  id,
  label,
  error,
  hint,
  hideLabel = false,
  compact = false,
  className,
  labelClassName,
  style,
  children,
}) => {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const labelId = `${controlId}-label`;
  const errorId = error ? `${controlId}-error` : undefined;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const ariaDescribedBy = mergeDescribedBy(hintId, errorId);
  const ariaInvalid: true | undefined = error ? true : undefined;

  const wrapperClasses = ['form-field', compact ? 'is-compact' : '', className]
    .filter(Boolean)
    .join(' ');
  const labelClasses = [
    hideLabel ? 'sr-only' : 'form-field-label',
    labelClassName,
  ]
    .filter(Boolean)
    .join(' ');

  const content =
    typeof children === 'function'
      ? children({
          id: controlId,
          labelId,
          errorId,
          hintId,
          ariaDescribedBy,
          ariaInvalid,
        })
      : children;

  return (
    <div className={wrapperClasses} style={style}>
      <label id={labelId} htmlFor={controlId} className={labelClasses}>
        {label}
      </label>
      {content}
      {hint && (
        <div id={hintId} className="form-field-hint">
          {hint}
        </div>
      )}
      <FieldError id={errorId} message={error} />
    </div>
  );
};
