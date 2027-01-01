import React from 'react';
import type { LucideIcon, LucideProps } from 'lucide-react';

export interface SemanticIconProps
  extends Omit<LucideProps, 'aria-label' | 'aria-hidden' | 'role'> {
  /** Meaningful Lucide icon component to render with an accessible name. */
  icon: LucideIcon;
  /** Accessible name exposed via `aria-label` alongside `role="img"`. */
  label: string;
}

/**
 * Renders a meaningful Lucide SVG icon with `role="img"` and `aria-label`
 * so assistive technologies reliably announce its purpose (WCAG 2.2 SC 1.1.1 & 4.1.2).
 */
export const SemanticIcon: React.FC<SemanticIconProps> = ({
  icon: Icon,
  label,
  ...props
}) => <Icon role="img" aria-label={label} focusable="false" {...props} />;
