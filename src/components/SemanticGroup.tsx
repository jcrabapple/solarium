import React from 'react';

export interface SemanticGroupProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, 'role' | 'aria-label'> {
  /** Accessible name for the semantic group (`role="group"`). */
  label: string;
}

/**
 * Named grouping container that pairs `role="group"` with `aria-label`,
 * avoiding prohibited `aria-label` attributes on generic `<div>` elements (ARIA 1.2).
 */
export const SemanticGroup: React.FC<SemanticGroupProps> = ({ label, children, ...rest }) => (
  <div role="group" aria-label={label} {...rest}>
    {children}
  </div>
);

export interface SemanticListProps
  extends Omit<React.HTMLAttributes<HTMLUListElement>, 'aria-label'> {
  /** Accessible name for the semantic unordered list (`<ul>`). */
  label: string;
}

/**
 * Named native `<ul>` container for lists that require an accessible name.
 */
export const SemanticList: React.FC<SemanticListProps> = ({ label, children, ...rest }) => (
  <ul aria-label={label} {...rest}>
    {children}
  </ul>
);
