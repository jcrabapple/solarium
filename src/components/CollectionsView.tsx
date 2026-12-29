import React, { useState } from 'react';
import { FolderHeart, Pencil, Plus, Trash2, Users } from 'lucide-react';
import type { Collection } from '../api/types';
import { useAppActions, useAppCore } from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
import { CardSkeleton } from './Skeleton';
import { ViewErrorState } from './ViewErrorState';

interface CollectionsViewProps {
  embedded?: boolean;
}

export const CollectionsView: React.FC<CollectionsViewProps> = ({ embedded = false }) => {
  const { client, currentAccount, capabilities } = useAppCore();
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

  const canLoadCollections = Boolean(client && capabilities.collections && currentAccount?.id);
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
    try {
      const created = await client.createCollection({
        name: name.trim(),
        description: description.trim(),
        tag_name: tagName.trim().replace(/^#/, '') || undefined,
        language: language.trim() || undefined,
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
    setEditLanguage(col.language ?? '');
    setEditDiscoverable(col.discoverable ?? true);
  };

  const handleSaveEdit = async (e: React.SubmitEvent<HTMLFormElement>, colId: string) => {
    e.preventDefault();
    if (!client || !editName.trim()) return;
    try {
      const updated = await client.updateCollection(colId, {
        name: editName.trim(),
        description: editDescription.trim(),
        tag_name: editTagName.trim().replace(/^#/, '') || undefined,
        language: editLanguage.trim() || undefined,
        discoverable: editDiscoverable,
      });
      setItems((prev) => prev.map((c) => (c.id === colId ? updated : c)));
      setEditingId(null);
      await refreshCollections();
      announce(`Updated collection “${updated.name}”`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to update collection');
    }
  };

  return (
    <div>
      {embedded ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '14px 20px 4px',
            flexWrap: 'wrap',
          }}
        >
          <div className="center-header-subtitle">
            Curated Discovery • Limit {items.length}/{capabilities.maxCollections} (max {capabilities.maxItemsPerCollection} accounts each)
          </div>
          {capabilities.collections && client?.isAuthenticated && (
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
      ) : (
        <header className="center-header">
          <div>
            <h1 className="center-header-title">Collections</h1>
            <div className="center-header-subtitle">
              Curated Discovery • Limit {items.length}/{capabilities.maxCollections} (max {capabilities.maxItemsPerCollection} accounts each)
            </div>
          </div>
          {capabilities.collections && client?.isAuthenticated && (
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

      {!capabilities.collections && (
        <div className="state-banner">
          <span>
            Your server does not support Collections yet. Collections require Mastodon 4.6 or newer.
          </span>
        </div>
      )}

      {creating && (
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
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: 10 }}>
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
            <div>
              <label htmlFor="col-lang" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
                Language
              </label>
              <input
                id="col-lang"
                type="text"
                className="input"
                placeholder="en"
                maxLength={8}
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
              />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-sm" onClick={() => setCreating(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={!name.trim()}>
              Create Collection
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <CardSkeleton count={3} variant="card" lines={3} label="Loading collections" />
      ) : loadError ? (
        <ViewErrorState message={loadError} onRetry={collectionsState.retry} />
      ) : items.length === 0 ? (
        <div className="empty-state">
          No collections yet. Create one to curate and share favorite accounts.
        </div>
      ) : (
        <div>
          {items.map((col) => (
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
                    className="btn btn-ghost btn-icon"
                    aria-label={`Delete collection ${col.name}`}
                    onClick={async () => {
                      const confirmed = await confirm({
                        title: `Delete collection “${col.name}”?`,
                        description: 'This collection will be permanently deleted and cannot be undone.',
                        confirmLabel: 'Delete collection',
                        tone: 'danger',
                      });
                      if (!confirmed) {
                        return;
                      }
                      try {
                        await client?.deleteCollection(col.id);
                        setItems((prev) => prev.filter((c) => c.id !== col.id));
                        await refreshCollections();
                        announce(`Deleted collection “${col.name}”`);
                      } catch (err) {
                        announce(err instanceof Error ? err.message : 'Failed to delete collection');
                      }
                    }}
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
                  <input
                    type="text"
                    className="input"
                    required
                    aria-label="Collection name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                  />
                  <textarea
                    className="textarea"
                    style={{ minHeight: 60 }}
                    aria-label="Collection description"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                  />
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 100px', gap: 8 }}>
                    <input
                      type="text"
                      className="input"
                      placeholder="Hashtag (optional)"
                      aria-label="Collection hashtag"
                      value={editTagName}
                      onChange={(e) => setEditTagName(e.target.value)}
                    />
                    <input
                      type="text"
                      className="input"
                      placeholder="en"
                      maxLength={8}
                      aria-label="Collection language"
                      value={editLanguage}
                      onChange={(e) => setEditLanguage(e.target.value)}
                    />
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
                    <button type="submit" className="btn btn-primary btn-sm" disabled={!editName.trim()}>
                      Save changes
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
                  onClick={() => openInspector({ kind: 'collection', collectionId: col.id })}
                >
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
