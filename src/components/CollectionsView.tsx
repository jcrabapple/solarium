import React, { useMemo, useState } from 'react';
import { FolderHeart, PanelRight, Pencil, Plus, Trash2, Users } from 'lucide-react';
import type { Collection } from '../api/types';
import { useAppActions, useAppSession } from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
import { usePendingActions } from '../state/usePendingActions';
import { normalizeLanguageCode } from '../utils/languages';
import { LanguagePicker } from './LanguagePicker';
import { FormField } from './FormField';
import { CardSkeleton } from './Skeleton';
import { ViewErrorState } from './ViewErrorState';
import '../styles/features/form-utilities.css';
import '../styles/features/notifications-profile.css';

interface CollectionsViewProps {
  embedded?: boolean;
  flush?: boolean;
  filterQuery?: string;
}

export const CollectionsView: React.FC<CollectionsViewProps> = ({
  embedded = false,
  flush = false,
  filterQuery = '',
}) => {
  const { client, currentAccount, capabilities } = useAppSession();
  const { openInspector, refreshCollections, announce, confirm } = useAppActions();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [tagName, setTagName] = useState('');
  const [language, setLanguage] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editTagName, setEditTagName] = useState('');
  const [editLanguage, setEditLanguage] = useState('');
  const [editDiscoverable, setEditDiscoverable] = useState(true);
  const pending = usePendingActions();

  const isAuthenticated = Boolean(client?.isAuthenticated && currentAccount?.id);
  const canLoadCollections = Boolean(isAuthenticated && capabilities.collections);
  const collectionsState = useAsyncViewState<Collection[]>(
    async () => {
      if (!client || !capabilities.collections || !currentAccount?.id) return [];
      return client.getCollections(currentAccount.id);
    },
    [client, capabilities.collections, currentAccount?.id],
    {
      enabled: canLoadCollections,
      fallbackError: 'Failed to load collections',
      initialData: [],
    },
  );

  const items = canLoadCollections ? (collectionsState.data ?? []) : [];
  const loading = canLoadCollections && collectionsState.loading;
  const loadError = canLoadCollections ? collectionsState.error : null;
  const setItems = (updater: (prev: Collection[]) => Collection[]) => {
    collectionsState.setData((prev) => updater(prev ?? []));
  };

  const handleCreate = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!client || !name.trim()) return;
    await pending.run('create-collection', async () => {
      try {
        const created = await client.createCollection({
          name: name.trim(),
          description: description.trim(),
          tag_name: tagName.trim().replace(/^#/, '') || undefined,
          language: normalizeLanguageCode(language) || undefined,
          discoverable: true,
        });
        setItems((prev) => [created, ...prev]);
        setName('');
        setDescription('');
        setTagName('');
        setLanguage('');
        setCreating(false);
        await refreshCollections();
        announce(`Created collection “${created.name}”`);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Failed to create collection');
      }
    });
  };

  const startEdit = (col: Collection) => {
    if (editingId === col.id) {
      setEditingId(null);
      return;
    }
    setEditingId(col.id);
    setEditName(col.name);
    setEditDescription(col.description ?? '');
    setEditTagName(col.tag?.name ?? '');
    setEditLanguage(normalizeLanguageCode(col.language));
    setEditDiscoverable(col.discoverable ?? true);
  };

  const handleSaveEdit = async (e: React.SubmitEvent<HTMLFormElement>, colId: string) => {
    e.preventDefault();
    if (!client || !editName.trim()) return;
    await pending.run(`edit-collection:${colId}`, async () => {
      try {
        const updated = await client.updateCollection(colId, {
          name: editName.trim(),
          description: editDescription.trim(),
          tag_name: editTagName.trim().replace(/^#/, '') || undefined,
          language: normalizeLanguageCode(editLanguage) || undefined,
          discoverable: editDiscoverable,
        });
        setItems((prev) => prev.map((c) => (c.id === colId ? updated : c)));
        setEditingId(null);
        await refreshCollections();
        announce(`Updated collection “${updated.name}”`);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Failed to update collection');
      }
    });
  };

  const handleDeleteCollection = async (col: Collection) => {
    if (!client) return;
    await pending.run(`delete-collection:${col.id}`, async () => {
      const confirmed = await confirm({
        title: `Delete collection “${col.name}”?`,
        description: 'This collection will be permanently deleted and cannot be undone.',
        confirmLabel: 'Delete collection',
        tone: 'danger',
      });
      if (!confirmed) return;
      try {
        await client.deleteCollection(col.id);
        setItems((prev) => prev.filter((c) => c.id !== col.id));
        if (editingId === col.id) setEditingId(null);
        await refreshCollections();
        announce(`Deleted collection “${col.name}”`);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Failed to delete collection');
      }
    });
  };

  const normalizedQuery = filterQuery.trim().toLowerCase();
  const visibleItems = useMemo(
    () =>
      normalizedQuery
        ? items.filter(
            (c) =>
              c.name.toLowerCase().includes(normalizedQuery) ||
              (c.description ?? '').toLowerCase().includes(normalizedQuery),
          )
        : items,
    [items, normalizedQuery],
  );

  return (
    <div className={flush ? 'collections-embedded-flush' : undefined}>
      {embedded ? (
        isAuthenticated && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: flush ? '0 0 8px' : '14px 20px 4px',
              flexWrap: 'wrap',
            }}
          >
            <div className="center-header-subtitle">
              Curated Discovery • Limit {items.length}/{capabilities.maxCollections} (max {capabilities.maxItemsPerCollection} accounts each)
            </div>
            {capabilities.collections && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setCreating((v) => !v)}
              >
                <Plus size={14} aria-hidden="true" />
                New Collection
              </button>
            )}
          </div>
        )
      ) : (
        <header className="center-header">
          <div>
            <h1 className="center-header-title">Collections</h1>
            {isAuthenticated && (
              <div className="center-header-subtitle">
                Curated Discovery • Limit {items.length}/{capabilities.maxCollections} (max {capabilities.maxItemsPerCollection} accounts each)
              </div>
            )}
          </div>
          {capabilities.collections && isAuthenticated && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setCreating((v) => !v)}
            >
              <Plus size={14} aria-hidden="true" />
              New Collection
            </button>
          )}
        </header>
      )}

      {isAuthenticated && !capabilities.collections && (
        <div className="state-banner">
          <span>
            Your server does not support Collections yet. Collections require Mastodon 4.6 or newer.
          </span>
        </div>
      )}

      {isAuthenticated && creating && (
        <form onSubmit={handleCreate} className="collection-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: '1rem' }}>Create a consent-based Collection</h2>
          <div>
            <label htmlFor="col-name" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>
              Collection name
            </label>
            <input
              id="col-name"
              type="text"
              className="input"
              required
              placeholder="e.g. Accessible Web Engineers"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="col-desc" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>
              Description
            </label>
            <textarea
              id="col-desc"
              className="textarea"
              style={{ minHeight: 72 }}
              placeholder="Describe who belongs in this curated group…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="form-grid-tag-lang">
            <div>
              <label htmlFor="col-tag" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
                Topic hashtag (optional)
              </label>
              <input
                id="col-tag"
                type="text"
                className="input"
                placeholder="e.g. Accessibility"
                value={tagName}
                onChange={(e) => setTagName(e.target.value)}
              />
            </div>
            <FormField id="col-lang" label="Language" compact>
              {({ id, labelId }) => (
                <LanguagePicker
                  id={id}
                  ariaLabelledBy={labelId}
                  value={language}
                  onChange={setLanguage}
                  allowAuto
                  autoLabel="Any language"
                  align="end"
                  dialogLabel="Select collection language"
                />
              )}
            </FormField>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-sm" onClick={() => setCreating(false)}>
              Cancel
            </button>
            <button
              type="submit"
              className={`btn btn-primary btn-sm ${pending.isPending('create-collection') ? 'is-pending' : ''}`.trim()}
              disabled={!name.trim() || pending.isPending('create-collection')}
              aria-busy={pending.isPending('create-collection') || undefined}
            >
              {pending.isPending('create-collection') ? 'Creating…' : 'Create Collection'}
            </button>
          </div>
        </form>
      )}

      {!isAuthenticated ? (
        <div className="empty-state" style={flush ? { padding: '24px 12px' } : undefined}>
          Sign in to view and manage your personal collections.
        </div>
      ) : loading ? (
        <CardSkeleton count={3} variant="card" lines={3} label="Loading collections" />
      ) : loadError ? (
        <ViewErrorState message={loadError} onRetry={collectionsState.retry} />
      ) : visibleItems.length === 0 ? (
        <div className="empty-state" style={flush ? { padding: '24px 12px' } : undefined}>
          {items.length === 0
            ? 'No collections yet. Create one to curate and share favorite accounts.'
            : 'No collections match your filter.'}
        </div>
      ) : (
        <div>
          {visibleItems.map((col) => (
            <article key={col.id} className="collection-card">
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <FolderHeart size={18} color="var(--accent)" aria-hidden="true" />
                    <h2 style={{ margin: 0, fontSize: '1.08rem' }}>{col.name}</h2>
                  </div>
                  {col.description && (
                    <p style={{ margin: '6px 0 0', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                      {col.description}
                    </p>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label={`Edit collection ${col.name}`}
                    onClick={() => startEdit(col)}
                  >
                    <Pencil size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`btn btn-ghost btn-icon ${pending.isPending(`delete-collection:${col.id}`) ? 'is-pending' : ''}`.trim()}
                    aria-label={`Delete collection ${col.name}`}
                    disabled={pending.isPending(`delete-collection:${col.id}`)}
                    aria-busy={pending.isPending(`delete-collection:${col.id}`) || undefined}
                    onClick={() => void handleDeleteCollection(col)}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {editingId === col.id && (
                <form
                  onSubmit={(e) => void handleSaveEdit(e, col.id)}
                  className="profile-note-box"
                  style={{ marginTop: 10 }}
                >
                  <FormField compact label="Collection name">
                    {({ id }) => (
                      <input
                        id={id}
                        type="text"
                        className="input"
                        required
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                      />
                    )}
                  </FormField>
                  <FormField compact label="Collection description">
                    {({ id }) => (
                      <textarea
                        id={id}
                        className="textarea"
                        style={{ minHeight: 60 }}
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                      />
                    )}
                  </FormField>
                  <div className="form-grid-tag-lang">
                    <FormField compact label="Collection hashtag">
                      {({ id }) => (
                        <input
                          id={id}
                          type="text"
                          className="input"
                          placeholder="Hashtag (optional)"
                          value={editTagName}
                          onChange={(e) => setEditTagName(e.target.value)}
                        />
                      )}
                    </FormField>
                    <FormField compact label="Collection language">
                      {({ id, labelId }) => (
                        <LanguagePicker
                          id={id}
                          ariaLabelledBy={labelId}
                          value={editLanguage}
                          onChange={setEditLanguage}
                          allowAuto
                          autoLabel="Any language"
                          align="end"
                          dialogLabel="Select collection language"
                        />
                      )}
                    </FormField>
                  </div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem' }}>
                    <input
                      type="checkbox"
                      checked={editDiscoverable}
                      onChange={(e) => setEditDiscoverable(e.target.checked)}
                    />
                    Discoverable on profile &amp; search
                  </label>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                    <button type="button" className="btn btn-sm" onClick={() => setEditingId(null)}>
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className={`btn btn-primary btn-sm ${pending.isPending(`edit-collection:${col.id}`) ? 'is-pending' : ''}`.trim()}
                      disabled={!editName.trim() || pending.isPending(`edit-collection:${col.id}`)}
                      aria-busy={pending.isPending(`edit-collection:${col.id}`) || undefined}
                    >
                      {pending.isPending(`edit-collection:${col.id}`) ? 'Saving…' : 'Save changes'}
                    </button>
                  </div>
                </form>
              )}

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Users size={14} aria-hidden="true" />
                  {col.item_count ?? col.items_count ?? 0} / {capabilities.maxItemsPerCollection} accounts
                  {col.tag?.name && <span className="cap-chip">#{col.tag.name}</span>}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  title="Opens collection in right inspector"
                  onClick={() => openInspector({ kind: 'collection', collectionId: col.id })}
                >
                  <PanelRight size={13} aria-hidden="true" />
                  Inspect members
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
