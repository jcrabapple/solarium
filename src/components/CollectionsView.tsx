import React, { useCallback, useEffect, useState } from 'react';
import { FolderHeart, Plus, Trash2, Users } from 'lucide-react';
import type { Collection } from '../api/types';
import { useApp } from '../state/AppContext';

interface CollectionsViewProps {
  embedded?: boolean;
}

export const CollectionsView: React.FC<CollectionsViewProps> = ({ embedded = false }) => {
  const { client, capabilities, openInspector, refreshSidebarData, announce } = useApp();
  const [items, setItems] = useState<Collection[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const load = useCallback(async () => {
    if (!client) return;
    setLoading(true);
    try {
      const list = await client.getCollections();
      setItems(list);
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client || !name.trim()) return;
    try {
      const created = await client.createCollection({
        name: name.trim(),
        description: description.trim(),
        discoverable: true,
      });
      setItems((prev) => [created, ...prev]);
      setName('');
      setDescription('');
      setCreating(false);
      await refreshSidebarData();
      announce(`Created collection “${created.name}”`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to create collection');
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
              Mastodon 4.6 / 5.0 Curated Discovery • Limit {items.length}/{capabilities.maxCollections} (max {capabilities.maxItemsPerCollection} accounts each)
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
            This server runs API v{capabilities.apiVersion}. Collections require Mastodon 4.6+ (API v10+).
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
        <div className="empty-state" role="status">
          Loading collections…
        </div>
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
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label={`Delete collection ${col.name}`}
                  onClick={async () => {
                    await client?.deleteCollection(col.id);
                    setItems((prev) => prev.filter((c) => c.id !== col.id));
                    await refreshSidebarData();
                    announce(`Deleted collection “${col.name}”`);
                  }}
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Users size={14} aria-hidden="true" />
                  {col.items_count} / {capabilities.maxItemsPerCollection} accounts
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
