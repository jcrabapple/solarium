import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type {
  FilterAction,
  FilterContext,
  FilterResult,
  FilterV2,
  Status,
} from '../api/types';
import { useAppActions, useAppModals, useAppSession } from '../state/AppContext';
import { htmlToPlainText } from '../utils/html';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { FieldError, FormField } from './FormField';
import { LiveStatus } from './LiveStatus';
import { AccountName } from './RichText';
import '../styles/features/modals.css';

const ACTION_LABELS: Record<FilterAction, string> = {
  warn: 'Hide with warning',
  hide: 'Hide completely',
  blur: 'Blur media only',
};

const CONTEXT_LABELS: Record<FilterContext, string> = {
  home: 'Home',
  notifications: 'Notifications',
  public: 'Public',
  thread: 'Conversations',
  account: 'Profiles',
};

const DEFAULT_CREATE_CONTEXTS: FilterContext[] = [
  'home',
  'notifications',
  'public',
  'thread',
  'account',
];

const EXPIRATION_OPTIONS: Array<[string, string]> = [
  ['', 'Never expires'],
  ['1800', '30 minutes'],
  ['3600', '1 hour'],
  ['21600', '6 hours'],
  ['43200', '12 hours'],
  ['86400', '1 day'],
  ['604800', '7 days'],
];

function formatContexts(contexts: FilterContext[]): string {
  return contexts.map((ctx) => CONTEXT_LABELS[ctx] ?? ctx).join(', ');
}

function buildUpdatedStatusWithFilter(status: Status, filter: FilterV2): Status {
  const nextResult: FilterResult = {
    filter: {
      id: filter.id,
      title: filter.title,
      context: filter.context,
      expires_at: filter.expires_at,
      filter_action: filter.filter_action,
    },
    status_matches: [status.id],
  };
  const existing = (status.filtered ?? []).filter((entry) => entry.filter.id !== filter.id);
  return {
    ...status,
    filtered: [...existing, nextResult],
  };
}

export const FilterPostModal: React.FC = () => {
  const { client } = useAppSession();
  const { closeFilterPostModal, bumpTimeline, announce } = useAppActions();
  const { filterPostTarget, confirmDialog } = useAppModals();
  const cardRef = useRef<HTMLDivElement>(null);
  const initialFocusRef = useRef<HTMLButtonElement>(null);
  const newNameInputRef = useRef<HTMLInputElement>(null);
  const actionErrorId = useId();

  const [filters, setFilters] = useState<FilterV2[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedFilterId, setSelectedFilterId] = useState<string>('');
  const [createMode, setCreateMode] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newAction, setNewAction] = useState<FilterAction>('warn');
  const [newExpiresIn, setNewExpiresIn] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const open = Boolean(filterPostTarget);
  useDialogFocusTrap(open, cardRef, initialFocusRef);

  const targetStatus = filterPostTarget?.status ?? null;

  useEffect(() => {
    if (!filterPostTarget || !client?.isAuthenticated) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setActionError(null);
    setCreateMode(false);
    setNewTitle('');
    setNewAction('warn');
    setNewExpiresIn('');
    setSelectedFilterId('');

    void client
      .getFilters()
      .then((loaded) => {
        if (cancelled) return;
        setFilters(loaded);
        if (loaded.length > 0) {
          const preferred =
            loaded.find(
              (f) => !f.statuses.some((s) => s.status_id === filterPostTarget.status.id),
            ) ?? loaded[0];
          setSelectedFilterId(preferred.id);
        } else {
          setCreateMode(true);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Failed to load content filters';
        setLoadError(message);
        announce(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [filterPostTarget, client, announce]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDialog) return;
        e.preventDefault();
        e.stopPropagation();
        closeFilterPostModal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, confirmDialog, closeFilterPostModal]);

  useEffect(() => {
    if (createMode && open) {
      window.requestAnimationFrame(() => {
        newNameInputRef.current?.focus();
      });
    }
  }, [createMode, open]);

  const previewText = useMemo(() => {
    if (!targetStatus) return '';
    const plain = htmlToPlainText(targetStatus.content).trim();
    if (!plain) return '(Media or poll post)';
    return plain.length > 140 ? `${plain.slice(0, 140).trimEnd()}…` : plain;
  }, [targetStatus]);

  if (!filterPostTarget || !targetStatus || !client?.isAuthenticated) return null;

  const toggleCreateMode = () => {
    setActionError(null);
    setCreateMode((prev) => !prev);
  };

  const handleSelectExisting = (filterId: string) => {
    setActionError(null);
    setSelectedFilterId(filterId);
    if (createMode) {
      setCreateMode(false);
    }
  };

  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    setActionError(null);

    if (createMode) {
      const trimmedTitle = newTitle.trim();
      if (!trimmedTitle) {
        setActionError('Enter a name for the new filter.');
        announce('Enter a name for the new filter.');
        newNameInputRef.current?.focus();
        return;
      }

      setSubmitting(true);
      let createdFilter: FilterV2 | null = null;
      try {
        createdFilter = await client.createFilter({
          title: trimmedTitle,
          context: DEFAULT_CREATE_CONTEXTS,
          filter_action: newAction,
          expires_in: newExpiresIn ? Number(newExpiresIn) : null,
        });
        await client.addFilterStatus(createdFilter.id, targetStatus.id);
        const updatedStatus = buildUpdatedStatusWithFilter(targetStatus, createdFilter);
        filterPostTarget.onApplied?.(updatedStatus);
        bumpTimeline();
        closeFilterPostModal();
        announce(`Created filter “${createdFilter.title}” and filtered post`);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : createdFilter
              ? 'Filter was created, but adding the post failed. Try applying again.'
              : 'Failed to create filter';
        if (createdFilter) {
          const savedFilter = createdFilter;
          setFilters((prev) => [savedFilter, ...prev.filter((f) => f.id !== savedFilter.id)]);
          setSelectedFilterId(savedFilter.id);
          setCreateMode(false);
        }
        setActionError(message);
        announce(message);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const chosen = filters.find((f) => f.id === selectedFilterId);
    if (!chosen) {
      setActionError('Select a filter or create a new one.');
      announce('Select a filter or create a new one.');
      return;
    }

    setSubmitting(true);
    try {
      await client.addFilterStatus(chosen.id, targetStatus.id);
      const updatedStatus = buildUpdatedStatusWithFilter(targetStatus, chosen);
      filterPostTarget.onApplied?.(updatedStatus);
      bumpTimeline();
      closeFilterPostModal();
      announce(`Added post to filter “${chosen.title}”`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to add post to filter';
      setActionError(message);
      announce(message);
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmit = createMode
    ? Boolean(newTitle.trim()) && !submitting
    : Boolean(selectedFilterId) && !loading && !submitting;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="filter-post-modal-title"
      onClick={closeFilterPostModal}
    >
      <div
        ref={cardRef}
        className="modal-card filter-modal-card"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="filter-modal-header">
          <h2 id="filter-post-modal-title" className="filter-modal-title">
            Filter this post
          </h2>
          <button
            ref={initialFocusRef}
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close filter dialog"
            onClick={closeFilterPostModal}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="filter-modal-form">
          <div className="filter-modal-body">
            <div className="filter-post-preview" data-testid="filter-post-preview">
              <strong className="filter-post-preview-author">
                <AccountName
                  name={targetStatus.account.display_name || `@${targetStatus.account.username}`}
                  emojis={targetStatus.account.emojis}
                />
              </strong>{' '}
              <span className="filter-post-preview-handle">@{targetStatus.account.acct}</span>{' '}
              <span className="filter-post-preview-sep" aria-hidden="true">
                —
              </span>{' '}
              <span>{previewText}</span>
            </div>

            {loadError && (
              <div className="filter-modal-error" role="alert">
                {loadError}
              </div>
            )}

            <FieldError
              id={actionErrorId}
              message={actionError}
              className="filter-modal-error"
            />

            <LiveStatus
              srOnly={!loading}
              className={loading ? 'filter-modal-status' : undefined}
            >
              {loading ? 'Loading your content filters…' : ''}
            </LiveStatus>

            {loading ? null : filters.length > 0 ? (
              <div className="filter-modal-section">
                <p id="filter-existing-label" className="filter-modal-section-label">
                  Add to an existing filter
                </p>
                <div
                  className="filter-option-list"
                  role="radiogroup"
                  aria-labelledby="filter-existing-label"
                >
                  {filters.map((filter) => {
                    const isSelected = !createMode && selectedFilterId === filter.id;
                    const alreadyFiltered = filter.statuses.some(
                      (entry) => entry.status_id === targetStatus.id,
                    );
                    return (
                      <label
                        key={filter.id}
                        className={`filter-option-card ${isSelected ? 'is-selected' : ''}`.trim()}
                      >
                        <span className="filter-option-meta">
                          <span className="filter-option-title">
                            {filter.title}
                            {alreadyFiltered && (
                              <span className="cap-chip" style={{ marginLeft: 6 }}>
                                Already added
                              </span>
                            )}
                          </span>
                          <span className="filter-option-sub">
                            {ACTION_LABELS[filter.filter_action] ?? filter.filter_action}
                            {filter.context.length > 0
                              ? ` · ${formatContexts(filter.context)}`
                              : ''}
                          </span>
                        </span>
                        <input
                          type="radio"
                          name="existing-filter"
                          value={filter.id}
                          checked={isSelected}
                          onChange={() => handleSelectExisting(filter.id)}
                          className="filter-option-radio"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : (
              !loadError && (
                <div className="filter-modal-status">
                  You don’t have any content filters yet. Create one below to filter this post.
                </div>
              )
            )}

            <div>
              <button
                type="button"
                className="filter-create-toggle"
                aria-expanded={createMode}
                aria-controls="inline-create-filter-form"
                onClick={toggleCreateMode}
              >
                <Plus size={14} aria-hidden="true" />
                <span>Create new filter</span>
              </button>

              {createMode && (
                <div id="inline-create-filter-form" className="filter-inline-create-form">
                  <FormField
                    id="filter-new-name"
                    label="Filter name"
                    labelClassName="filter-field-label"
                  >
                    {({ id }) => (
                      <input
                        ref={newNameInputRef}
                        id={id}
                        type="text"
                        className="input"
                        placeholder="e.g., Quiet Weekends"
                        aria-invalid={Boolean(createMode && actionError) || undefined}
                        aria-describedby={createMode && actionError ? actionErrorId : undefined}
                        value={newTitle}
                        onChange={(e) => {
                          setNewTitle(e.target.value);
                          if (actionError) setActionError(null);
                        }}
                        required={createMode}
                      />
                    )}
                  </FormField>
                  <div className="filter-inline-grid">
                    <div>
                      <label htmlFor="filter-new-action" className="filter-field-label">
                        Action
                      </label>
                      <select
                        id="filter-new-action"
                        className="select"
                        value={newAction}
                        onChange={(e) => setNewAction(e.target.value as FilterAction)}
                      >
                        <option value="warn">Hide with warning</option>
                        <option value="hide">Hide completely</option>
                        <option value="blur">Blur media only</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="filter-new-duration" className="filter-field-label">
                        Duration
                      </label>
                      <select
                        id="filter-new-duration"
                        className="select"
                        value={newExpiresIn}
                        onChange={(e) => setNewExpiresIn(e.target.value)}
                      >
                        {EXPIRATION_OPTIONS.map(([val, label]) => (
                          <option key={val || 'never'} value={val}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="filter-modal-footer">
            <button type="button" className="btn btn-sm" onClick={closeFilterPostModal}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={!canSubmit}>
              {submitting ? 'Applying…' : 'Apply filter'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
