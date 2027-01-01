import React from 'react';

export interface LiveStatusProps
  extends Omit<React.HTMLAttributes<HTMLElement>, 'role' | 'aria-live' | 'aria-atomic'> {
  /** Underlying element tag to render (defaults to `div`). */
  as?: 'div' | 'span' | 'p';
  /** Visually hide the live region with `.sr-only` while keeping screen reader announcements active. */
  srOnly?: boolean;
  /** Whether assistive technologies should announce the entire region atomically (defaults to `true`). */
  atomic?: boolean;
  children?: React.ReactNode;
}

/**
 * Shared polite live-region primitive for dynamic status messages (WCAG 2.2 SC 4.1.3 / ARIA22).
 * Keep mounted before updating `children` so screen readers reliably announce transitions.
 */
export const LiveStatus: React.FC<LiveStatusProps> = ({
  as = 'div',
  srOnly = false,
  atomic = true,
  className,
  children,
  ...rest
}) => {
  const Component = as;
  const mergedClassName = [srOnly ? 'sr-only' : '', className].filter(Boolean).join(' ') || undefined;

  return (
    <Component
      role="status"
      aria-live="polite"
      aria-atomic={atomic ? 'true' : 'false'}
      className={mergedClassName}
      {...rest}
    >
      {children}
    </Component>
  );
};
