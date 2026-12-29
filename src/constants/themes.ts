import { BookOpen, Contrast, Monitor, Moon, MoonStar, Sun, type LucideIcon } from 'lucide-react';
import type { ThemeMode } from '../state/AppContext';

export interface ThemeOption {
  mode: ThemeMode;
  label: string;
  icon: LucideIcon;
}

export const THEME_OPTIONS: readonly ThemeOption[] = [
  { mode: 'sunroom', label: 'Sunroom Dusk', icon: Moon },
  { mode: 'sunroom-light', label: 'Sunroom Daylight', icon: Sun },
  { mode: 'dark', label: 'Deep Ink Dark', icon: MoonStar },
  { mode: 'light', label: 'Warm Paper Light', icon: BookOpen },
  { mode: 'high-contrast', label: 'High Contrast (AAA)', icon: Contrast },
  { mode: 'system', label: 'Match System', icon: Monitor },
] as const;

export function getThemeOption(mode: ThemeMode): ThemeOption {
  return THEME_OPTIONS.find((option) => option.mode === mode) ?? THEME_OPTIONS[0];
}
