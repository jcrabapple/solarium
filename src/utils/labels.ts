import type { FilterAction, FilterContext, Visibility } from '../api/types';
import { getVisibilityOption, VISIBILITY_OPTIONS } from '../constants/visibility';
import { formatFullDate } from './html';

export interface FilterActionOption {
  value: FilterAction;
  label: string;
}

export interface FilterContextOption {
  value: FilterContext;
  label: string;
}

export const FILTER_ACTION_OPTIONS: readonly FilterActionOption[] = [
  { value: 'warn', label: 'Hide with warning' },
  { value: 'blur', label: 'Blur media only' },
  { value: 'hide', label: 'Hide completely' },
] as const;

export const FILTER_CONTEXT_OPTIONS: readonly FilterContextOption[] = [
  { value: 'home', label: 'Home & Lists' },
  { value: 'notifications', label: 'Notifications' },
  { value: 'public', label: 'Public timelines' },
  { value: 'thread', label: 'Conversations' },
  { value: 'account', label: 'Profiles' },
] as const;

export const CONTENT_WARNING_PREFIX = 'Content warning:';

const FILTER_ACTION_LABELS = new Map<string, string>(
  FILTER_ACTION_OPTIONS.map((option) => [option.value, option.label]),
);

const FILTER_CONTEXT_LABELS = new Map<string, string>(
  FILTER_CONTEXT_OPTIONS.map((option) => [option.value, option.label]),
);

const KNOWN_VISIBILITIES = new Set<string>(VISIBILITY_OPTIONS.map((option) => option.value));

/**
 * Converts an unknown or future backend enum key (e.g. `local_only`, `mute-replies`)
 * into a readable capitalized label without crashing or returning blank text.
 */
export function formatEnumFallback(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = raw.trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function formatFilterAction(action: string | null | undefined): string {
  const normalized = action?.trim().toLowerCase() ?? '';
  if (!normalized) return FILTER_ACTION_OPTIONS[0].label;
  return FILTER_ACTION_LABELS.get(normalized) ?? formatEnumFallback(action);
}

export function formatFilterContext(context: string | null | undefined): string {
  const normalized = context?.trim().toLowerCase() ?? '';
  if (!normalized) return '';
  return FILTER_CONTEXT_LABELS.get(normalized) ?? formatEnumFallback(context);
}

export function formatFilterContexts(contexts: readonly string[] | null | undefined): string {
  if (!contexts || contexts.length === 0) return 'None';
  const labels = contexts.map((ctx) => formatFilterContext(ctx)).filter(Boolean);
  return labels.length > 0 ? labels.join(', ') : 'None';
}

export function formatVisibilityBadge(visibility: string | null | undefined): string {
  const normalized = visibility?.trim().toLowerCase() ?? '';
  if (!normalized) return getVisibilityOption('public').badge;
  if (KNOWN_VISIBILITIES.has(normalized)) {
    return getVisibilityOption(normalized as Visibility).badge;
  }
  return formatEnumFallback(visibility);
}

export function formatScheduledTimestamp(raw: string | null | undefined): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return '';
  const formatted = formatFullDate(trimmed);
  return formatted === 'Invalid Date' ? trimmed : formatted;
}

export function formatContentWarning(spoilerText: string | null | undefined): string {
  const trimmed = spoilerText?.trim() ?? '';
  if (!trimmed) return '';
  return `${CONTENT_WARNING_PREFIX} ${trimmed}`;
}
