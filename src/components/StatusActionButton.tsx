import React from 'react';
import { formatCompactNumber } from '../utils/html';

export interface StatusActionButtonProps {
  label: string;
  icon: React.ReactNode;
  count?: number;
  hideZeroCount?: boolean;
  className?: string;
  pressed?: boolean;
  disabled?: boolean;
  title?: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

export const StatusActionButton: React.FC<StatusActionButtonProps> = ({
  label,
  icon,
  count,
  hideZeroCount = false,
  className,
  pressed,
  disabled,
  title,
  onClick,
}) => {
  const showCount = typeof count === 'number' && (!hideZeroCount || count > 0);
  const classes = className ? `action-btn ${className}` : 'action-btn';

  return (
    <button
      type="button"
      className={classes}
      disabled={disabled}
      aria-pressed={pressed}
      title={title}
      onClick={onClick}
    >
      {icon}
      <span className="sr-only">{label}</span>
      {showCount && (
        <>
          {' '}
          <span>{formatCompactNumber(count)}</span>
        </>
      )}
    </button>
  );
};
