import React from 'react';
import { useAppActions, useAppPrefs, type UserPreferences } from '../state/AppContext';

export type LensFilterKey = 'hideBoosts' | 'hideReplies' | 'onlyMedia';

export interface ActiveLensFilter {
  key: LensFilterKey;
  label: string;
}

export function getActiveLensFilters(
  prefs: Pick<UserPreferences, 'hideBoosts' | 'hideReplies' | 'onlyMedia'>,
): ActiveLensFilter[] {
  const active: ActiveLensFilter[] = [];
  if (prefs.hideBoosts) {
    active.push({ key: 'hideBoosts', label: 'Hiding boosts' });
  }
  if (prefs.hideReplies) {
    active.push({ key: 'hideReplies', label: 'Hiding replies' });
  }
  if (prefs.onlyMedia) {
    active.push({ key: 'onlyMedia', label: 'Media only' });
  }
  return active;
}

interface ActiveFilterBarProps {
  /** Optional leading chips (e.g. active hashtag subset chips in TopicsView). */
  leadingChips?: React.ReactNode;
  /** Optional trailing action button (e.g. "Edit filters" in TopicsView). */
  trailingAction?: React.ReactNode;
  /** Accessible label for the filter bar region. */
  ariaLabel?: string;
}

export const ActiveFilterBar: React.FC<ActiveFilterBarProps> = React.memo(({
  leadingChips,
  trailingAction,
  ariaLabel = 'Active timeline filters',
}) => {
  const { prefs } = useAppPrefs();
  const { updatePrefs, announce } = useAppActions();

  const activeFilters = getActiveLensFilters(prefs);
  const hasLeading = Boolean(leadingChips);

  if (activeFilters.length === 0 && !hasLeading) {
    return null;
  }

  const handleRemoveFilter = (filter: ActiveLensFilter) => {
    updatePrefs({ [filter.key]: false });
    announce(`Removed ${filter.label} filter`);
  };

  const handleClearAll = () => {
    updatePrefs({ hideBoosts: false, hideReplies: false, onlyMedia: false });
    announce('Cleared all timeline filters');
  };

  return (
    <div className="active-filter-bar" role="region" aria-label={ariaLabel}>
      <div className="active-filter-chips">
        {leadingChips}
        {activeFilters.map((filter) => (
          <span key={filter.key} className="active-filter-chip">
            <span>{filter.label}</span>
            <button
              type="button"
              className="active-filter-chip-remove"
              aria-label={`Remove ${filter.label} filter`}
              onClick={() => handleRemoveFilter(filter)}
            >
              <span aria-hidden="true">×</span>
            </button>
          </span>
        ))}
      </div>
      <div className="active-filter-actions">
        {activeFilters.length > 0 && (
          <button
            type="button"
            className="active-filter-clear"
            onClick={handleClearAll}
          >
            Clear filters
          </button>
        )}
        {trailingAction}
      </div>
    </div>
  );
});
ActiveFilterBar.displayName = 'ActiveFilterBar';
