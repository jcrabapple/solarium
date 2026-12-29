import { AtSign, Globe, Lock, Unlock, type LucideIcon } from 'lucide-react';
import type { Visibility } from '../api/types';

export interface VisibilityOption {
  value: Visibility;
  label: string;
  badge: string;
  icon: LucideIcon;
}

export const VISIBILITY_OPTIONS: readonly VisibilityOption[] = [
  { value: 'public', label: 'Public', badge: 'Public', icon: Globe },
  { value: 'unlisted', label: 'Quiet public (Unlisted)', badge: 'Quiet public', icon: Unlock },
  { value: 'private', label: 'Followers only', badge: 'Followers only', icon: Lock },
  { value: 'direct', label: 'Mentioned people only', badge: 'Mentioned only', icon: AtSign },
] as const;

export const BOOST_VISIBILITY_OPTIONS: readonly VisibilityOption[] = VISIBILITY_OPTIONS.filter(
  (option) => option.value !== 'direct',
);

export function getVisibilityOption(visibility: Visibility): VisibilityOption {
  return VISIBILITY_OPTIONS.find((option) => option.value === visibility) ?? VISIBILITY_OPTIONS[0];
}
