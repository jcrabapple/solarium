import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Filter, Pencil, Plus, Trash2, X } from 'lucide-react';
import { DEFAULT_TOPICS_CONCURRENCY, isAbortError } from '../api/client';
import type { FilterAction, FilterContext, FilterStatus, FilterV2, Status } from '../api/types';
import { useAppActions, useAppSession } from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
import { htmlToPlainText } from '../utils/html';
import {
  FILTER_ACTION_OPTIONS,
  FILTER_CONTEXT_OPTIONS,
  formatFilterAction,
  formatFilterContexts,
  formatScheduledTimestamp,
} from '../utils/labels';
import { LiveStatus } from './LiveStatus';
import { ViewErrorState } from './ViewErrorState';
import '../styles/features/settings.css';
import '../styles/features/form-utilities.css';
import '../styles/features/notifications-profile.css';

const STATUS_PREVIEW_CONCURRENCY = DEFAULT_TOPICS_CONCURRENCY;

const EXPIRATION_OPTIONS: Array<[string, string]> = [
  ['', 'Never expires'],
  ['1800', '30 minutes'],
  ['3600', '1 hour'],
  ['21600', '6 hours'],
  ['43200', '12 hours'],
  ['86400', '1 day'],
  ['604800', '7 days'],
];

export const SettingsFiltersPanel: React.FC = () => {
  const { client } = useAppSession();
  const { bumpTimeline, announce, confirm } = useAppActions();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [contexts, setContexts] = useState<Set<FilterContext>>(new Set(['home', 'public']));
  const [action, setAction] = useState<FilterAction>('warn');
  const [expiresIn, setExpiresIn] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [wholeWord, setWholeWord] = useState(true);
  const [saving, setSaving] = useState(false);
  const [expandedFilterIds, setExpandedFilterIds] = useState<Set<string>>(new Set());
  const [removingStatusIds, setRemovingStatusIds] = useState<Set<string>>(new Set());
  const [statusPreviews, setStatusPreviews] = useState<Record<string, Status | 'unavailable'>>({});
  const formRef = useRef<HTMLFormElement | null>(null);
  const previewQueueRef = useRef<string[]>([]);
  const inFlightPreviewIdsRef = useRef<Set<string>>(new Set());
  const settledPreviewIdsRef = useRef<Set<string>>(new Set());
  const pendingPreviewUpdatesRef = useRef<Map<string, Status | 'unavailable'>>(new Map());
  const flushScheduledRef = useRef(false);
  const activeWorkersRef = useRef(0);
  const previewAbortControllerRef = useRef<AbortController | null>(null);
  const prevClientRef = useRef(client);

  useEffect(() => {
    const controller = new AbortController();
    previewAbortControllerRef.current = controller;

    if (prevClientRef.current !== client) {
      prevClientRef.current = client;
      settledPreviewIdsRef.current.clear();
      setStatusPreviews({});
    }

    return () => {
      controller.abort();
      if (previewAbortControllerRef.current === controller) {
        previewAbortControllerRef.current = null;
      }
      previewQueueRef.current = [];
      inFlightPreviewIdsRef.current.clear();
      pendingPreviewUpdatesRef.current.clear();
      flushScheduledRef.current = false;
      activeWorkersRef.current = 0;
    };
  }, [client]);

  const filtersState = useAsyncViewState<FilterV2[]>(
    async () => {
      if (!client?.isAuthenticated) return [];
      return client.getFilters();
    },
    [client],
    {
      enabled: Boolean(client?.isAuthenticated),
      fallbackError: 'Failed to load filters',
      initialData: [],
    },
  );

  const filters = filtersState.data ?? [];
  const loading = filtersState.loading;
  const loadError = filtersState.error;
  const setFilters = (updater: (prev: FilterV2[]) => FilterV2[]) => {
    filtersState.setData((prev) => updater(prev ?? []));
  };

  if (!client?.isAuthenticated) return null;

  const focusForm = () => {
    window.requestAnimationFrame(() => {
      formRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    });
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
  };

  const openCreate = () => {
    setEditingId(null);
    setTitle('');
    setContexts(new Set(['home', 'public']));
    setAction('warn');
    setExpiresIn('');
    setKeywordsText('');
    setWholeWord(true);
    setFormOpen(true);
    focusForm();
  };

  const openEdit = (f: FilterV2) => {
    setEditingId(f.id);
    setTitle(f.title);
    setContexts(new Set(f.context));
    setAction(f.filter_action);
    setExpiresIn('');
    setKeywordsText(f.keywords.map((k) => k.keyword).join('\n'));
    setWholeWord(f.keywords[0]?.whole_word ?? true);
    setFormOpen(true);
    focusForm();
  };

  const toggleContext = (ctx: FilterContext) => {
    setContexts((prev) => {
      const next = new Set(prev);
      if (next.has(ctx)) next.delete(ctx);
      else next.add(ctx);
      return next;
    });
  };

  const handleSave = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!title.trim() || contexts.size === 0 || saving) return;
    setSaving(true);
    try {
      const lines = Array.from(
        new Set(
          keywordsText
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean),
        ),
      );
      if (editingId) {
        const existing = filters.find((f) => f.id === editingId);
        const existingByKw = new Map(
          (existing?.keywords ?? []).map((k) => [k.keyword.toLowerCase(), k]),
        );
        const nextSet = new Set(lines.map((l) => l.toLowerCase()));
        const keywords_attributes: Array<{
          id?: string;
          keyword?: string;
          whole_word?: boolean;
          _destroy?: boolean;
        }> = [];
        for (const k of existing?.keywords ?? []) {
          if (!nextSet.has(k.keyword.toLowerCase())) {
            keywords_attributes.push({ id: k.id, _destroy: true });
          } else if (k.whole_word !== wholeWord) {
            keywords_attributes.push({ id: k.id, keyword: k.keyword, whole_word: wholeWord });
          }
        }
        for (const line of lines) {
          if (!existingByKw.has(line.toLowerCase())) {
            keywords_attributes.push({ keyword: line, whole_word: wholeWord });
          }
        }
        const updated = await client.updateFilter(editingId, {
          title: title.trim(),
          context: Array.from(contexts),
          filter_action: action,
          expires_in: expiresIn ? Number(expiresIn) : undefined,
          keywords_attributes,
        });
        setFilters((prev) => prev.map((f) => (f.id === editingId ? updated : f)));
        announce(`Updated filter “${updated.title}”`);
      } else {
        const created = await client.createFilter({
          title: title.trim(),
          context: Array.from(contexts),
          filter_action: action,
          expires_in: expiresIn ? Number(expiresIn) : null,
          keywords_attributes: lines.map((keyword) => ({ keyword, whole_word: wholeWord })),
        });
        setFilters((prev) => [created, ...prev]);
        announce(`Created filter “${created.title}”`);
      }
      setFormOpen(false);
      setEditingId(null);
      bumpTimeline();
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to save filter');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (f: FilterV2) => {
    const confirmed = await confirm({
      title: `Delete filter “${f.title}”?`,
      description: 'Posts matching this filter will no longer be hidden or warned.',
      confirmLabel: 'Delete filter',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      await client.deleteFilter(f.id);
      setFilters((prev) => prev.filter((item) => item.id !== f.id));
      bumpTimeline();
      announce(`Deleted filter “${f.title}”`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to delete filter');
    }
  };

  const schedulePreviewFlush = (controller: AbortController) => {
    if (flushScheduledRef.current) return;
    flushScheduledRef.current = true;
    queueMicrotask(() => {
      if (controller.signal.aborted || previewAbortControllerRef.current !== controller) {
        return;
      }
      flushScheduledRef.current = false;
      if (pendingPreviewUpdatesRef.current.size === 0) return;
      const batch = Object.fromEntries(pendingPreviewUpdatesRef.current);
      pendingPreviewUpdatesRef.current.clear();
      setStatusPreviews((prev) => ({ ...prev, ...batch }));
    });
  };

  const runPreviewWorker = async (controller: AbortController) => {
    const { signal } = controller;
    try {
      while (!signal.aborted) {
        const statusId = previewQueueRef.current.shift();
        if (!statusId) break;
        try {
          const st = await client.getStatus(statusId, { signal });
          inFlightPreviewIdsRef.current.delete(statusId);
          if (signal.aborted || previewAbortControllerRef.current !== controller) {
            break;
          }
          settledPreviewIdsRef.current.add(statusId);
          pendingPreviewUpdatesRef.current.set(statusId, st);
          schedulePreviewFlush(controller);
        } catch (err) {
          inFlightPreviewIdsRef.current.delete(statusId);
          if (signal.aborted || previewAbortControllerRef.current !== controller || isAbortError(err)) {
            if (signal.aborted || previewAbortControllerRef.current !== controller) break;
            continue;
          }
          settledPreviewIdsRef.current.add(statusId);
          pendingPreviewUpdatesRef.current.set(statusId, 'unavailable');
          schedulePreviewFlush(controller);
        }
      }
    } finally {
      if (previewAbortControllerRef.current === controller) {
        activeWorkersRef.current = Math.max(0, activeWorkersRef.current - 1);
      }
    }
  };

  const enqueueStatusPreviews = (statuses: FilterStatus[]) => {
    const controller = previewAbortControllerRef.current;
    if (!controller || controller.signal.aborted) return;

    for (const entry of statuses) {
      const statusId = entry.status_id;
      if (
        settledPreviewIdsRef.current.has(statusId) ||
        inFlightPreviewIdsRef.current.has(statusId)
      ) {
        continue;
      }
      inFlightPreviewIdsRef.current.add(statusId);
      previewQueueRef.current.push(statusId);
    }

    while (
      activeWorkersRef.current < STATUS_PREVIEW_CONCURRENCY &&
      previewQueueRef.current.length > 0
    ) {
      activeWorkersRef.current += 1;
      void runPreviewWorker(controller);
    }
  };

  const toggleFilteredStatuses = (f: FilterV2) => {
    const willExpand = !expandedFilterIds.has(f.id);
    setExpandedFilterIds((prev) => {
      const next = new Set(prev);
      if (willExpand) next.add(f.id);
      else next.delete(f.id);
      return next;
    });
    if (willExpand && f.statuses.length > 0) {
      enqueueStatusPreviews(f.statuses);
    }
  };

  const handleRemoveFilteredStatus = async (filter: FilterV2, entry: FilterStatus) => {
    if (removingStatusIds.has(entry.id)) return;
    setRemovingStatusIds((prev) => new Set(prev).add(entry.id));
    try {
      await client.deleteFilterStatus(entry.id);
      setFilters((prev) =>
        prev.map((item) =>
          item.id === filter.id
            ? { ...item, statuses: item.statuses.filter((s) => s.id !== entry.id) }
            : item,
        ),
      );
      bumpTimeline();
      announce(`Removed filtered post from “${filter.title}”`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to remove filtered post');
    } finally {
      setRemovingStatusIds((prev) => {
        const next = new Set(prev);
        next.delete(entry.id);
        return next;
      });
    }
  };

  const renderForm = () => (
    <form
      ref={formRef}
      onSubmit={handleSave}
      className="profile-note-box"
      style={{ marginBottom: editingId ? 0 : 14 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <strong style={{ fontSize: '0.88rem' }}>{editingId ? 'Edit filter' : 'Create content filter'}</strong>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label="Close filter form"
          onClick={closeForm}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      <div>
        <label htmlFor="flt-title" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
          Title
        </label>
        <input
          id="flt-title"
          type="text"
          className="input"
          required
          placeholder="e.g. Spoilers, Politics"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="form-grid-2col">
        <div>
          <label htmlFor="flt-action" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
            Action
          </label>
          <select
            id="flt-action"
            className="select"
            value={action}
            onChange={(e) => setAction(e.target.value as FilterAction)}
          >
            {FILTER_ACTION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="flt-expires" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
            Duration
          </label>
          <select
            id="flt-expires"
            className="select"
            value={expiresIn}
            onChange={(e) => setExpiresIn(e.target.value)}
          >
            {EXPIRATION_OPTIONS.map(([val, label]) => (
              <option key={val || 'never'} value={val}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <div style={{ fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>Apply in contexts</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {FILTER_CONTEXT_OPTIONS.map(({ value: ctx, label }) => (
            <label key={ctx} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.8rem' }}>
              <input
                type="checkbox"
                checked={contexts.has(ctx)}
                onChange={() => toggleContext(ctx)}
              />
              {label}
            </label>
          ))}
        </div>
      </div>
      <div>
        <label htmlFor="flt-keywords" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
          Keywords or phrases (one per line)
        </label>
        <textarea
          id="flt-keywords"
          className="textarea"
          style={{ minHeight: 72 }}
          placeholder={'spoiler\nseason finale'}
          value={keywordsText}
          onChange={(e) => setKeywordsText(e.target.value)}
        />
      </div>
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8rem' }}>
        <input
          type="checkbox"
          checked={wholeWord}
          onChange={(e) => setWholeWord(e.target.checked)}
        />
        Match whole words only
      </label>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
        <button type="button" className="btn btn-sm" onClick={closeForm}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn btn-primary btn-sm"
          disabled={saving || !title.trim() || contexts.size === 0}
        >
          {saving ? 'Saving…' : 'Save filter'}
        </button>
      </div>
    </form>
  );

  return (
    <section className="rail-section" style={{ marginTop: 0 }}>
      <div className="rail-section-title">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Filter size={14} aria-hidden="true" />
          Content Filters
        </span>
        <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
          <Plus size={13} aria-hidden="true" />
          New Filter
        </button>
      </div>

      {formOpen && !editingId && renderForm()}

      {(() => {
        const statusMessage = loading
          ? 'Loading filters…'
          : !loadError && filters.length === 0
            ? 'No content filters configured yet.'
            : '';
        return (
          <LiveStatus
            srOnly={!statusMessage}
            style={statusMessage ? { fontSize: '0.84rem', color: 'var(--text-muted)' } : undefined}
          >
            {statusMessage}
          </LiveStatus>
        );
      })()}

      {loading ? null : loadError ? (
        <ViewErrorState
          variant="banner"
          compact
          message={loadError}
          onRetry={filtersState.retry}
        />
      ) : filters.length === 0 ? null : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {filters.map((f) =>
            formOpen && editingId === f.id ? (
              <div key={f.id} data-editing-filter-id={f.id}>
                {renderForm()}
              </div>
            ) : (
              <div key={f.id} className="profile-field-row" style={{ gap: 10, alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{f.title}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 2 }}>
                    Action: <strong>{formatFilterAction(f.filter_action)}</strong> • Contexts: {formatFilterContexts(f.context)}
                    {f.expires_at ? ` • Expires ${formatScheduledTimestamp(f.expires_at)}` : ''}
                    {` • ${f.statuses.length} filtered ${f.statuses.length === 1 ? 'post' : 'posts'}`}
                  </div>
                  {f.keywords.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                      {f.keywords.map((kw) => (
                        <span key={kw.id} className="cap-chip">
                          {kw.keyword}
                        </span>
                      ))}
                    </div>
                  )}
                  {f.statuses.length > 0 && (
                    <div style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="filter-statuses-toggle"
                        aria-expanded={expandedFilterIds.has(f.id)}
                        aria-controls={`filter-statuses-${f.id}`}
                        onClick={() => toggleFilteredStatuses(f)}
                      >
                        {expandedFilterIds.has(f.id) ? (
                          <ChevronDown size={13} aria-hidden="true" />
                        ) : (
                          <ChevronRight size={13} aria-hidden="true" />
                        )}
                        <span>
                          Filtered posts ({f.statuses.length})
                        </span>
                      </button>
                      {expandedFilterIds.has(f.id) && (
                        <div
                          id={`filter-statuses-${f.id}`}
                          className="filter-statuses-list"
                        >
                          {f.statuses.map((entry) => {
                            const preview = statusPreviews[entry.status_id];
                            const removing = removingStatusIds.has(entry.id);
                            const previewSummary =
                              preview && preview !== 'unavailable'
                                ? `${preview.account.display_name || `@${preview.account.username}`} (@${preview.account.acct}): ${htmlToPlainText(preview.content).slice(0, 90) || '(Media or poll post)'}`
                                : `Post #${entry.status_id}`;
                            return (
                              <div key={entry.id} className="filter-status-row">
                                <span className="filter-status-summary">{previewSummary}</span>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  disabled={removing}
                                  aria-label={`Remove filtered post ${entry.status_id} from ${f.title}`}
                                  onClick={() => void handleRemoveFilteredStatus(f, entry)}
                                >
                                  {removing ? 'Removing…' : 'Remove'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label={`Edit filter ${f.title}`}
                    onClick={() => openEdit(f)}
                  >
                    <Pencil size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label={`Delete filter ${f.title}`}
                    onClick={() => void handleDelete(f)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ),
          )}
        </div>
      )}
    </section>
  );
};
