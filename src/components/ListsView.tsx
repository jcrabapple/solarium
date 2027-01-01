import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, List as ListIcon, Pencil, Plus, Search, Trash2, UserMinus, UserPlus, Users, X } from 'lucide-react';
import type { Account, List } from '../api/types';
import { useAppActions, useAppDirectory, useAppNavigation, useAppSession } from '../state/AppContext';
import { extractErrorMessage } from '../state/useAsyncViewState';
import { usePendingActions } from '../state/usePendingActions';
import { CollectionsView } from './CollectionsView';
import { OfflineBanner } from './OfflineBanner';
import { AccountName } from './RichText';
import { Avatar } from './Avatar';
import { FormField } from './FormField';
import { ViewErrorState } from './ViewErrorState';
import '../styles/features/notifications-profile.css';

const REPLIES_LABELS: Record<List['replies_policy'], string> = {
  list: 'Replies within list',
  followed: 'Replies to followed',
  none: 'No replies',
};

export const ListsView: React.FC = () => {
  const { client, capabilities } = useAppSession();
  const { lists, collections } = useAppDirectory();
  const { route } = useAppNavigation();
  const {
    navigate,
    openInspector,
    refreshLists,
    announce,
    confirm,
  } = useAppActions();

  const [filter, setFilter] = useState('');
  const [creating, setCreating] = useState(
    () => route?.view === 'lists' && Boolean(route.createList),
  );

  useEffect(() => {
    if (route?.view === 'lists' && route.createList) {
      setCreating(true);
    }
  }, [route]);
  const [title, setTitle] = useState('');
  const [repliesPolicy, setRepliesPolicy] = useState<List['replies_policy']>('list');
  const [exclusive, setExclusive] = useState(false);
  const pending = usePendingActions();

  // Edit list state
  const [editingListId, setEditingListId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editRepliesPolicy, setEditRepliesPolicy] = useState<List['replies_policy']>('list');
  const [editExclusive, setEditExclusive] = useState(false);

  // List members management state
  const [membersListId, setMembersListId] = useState<string | null>(null);
  const [members, setMembers] = useState<Account[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [memberQuery, setMemberQuery] = useState('');
  const [memberResults, setMemberResults] = useState<Account[]>([]);
  const [memberSearchError, setMemberSearchError] = useState<string | null>(null);
  const membersSeqRef = useRef(0);
  const searchSeqRef = useRef(0);
  const searchTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (searchTimerRef.current !== null) {
        window.clearTimeout(searchTimerRef.current);
      }
    };
  }, []);

  const q = filter.trim().toLowerCase();

  const filteredLists = useMemo(
    () => (q ? lists.filter((l) => l.title.toLowerCase().includes(q)) : lists),
    [lists, q],
  );

  const handleCreateList = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!client?.isAuthenticated || !title.trim()) return;
    await pending.run('create-list', async () => {
      try {
        const created = await client.createList({
          title: title.trim(),
          replies_policy: repliesPolicy,
          exclusive,
        });
        setTitle('');
        setRepliesPolicy('list');
        setExclusive(false);
        setCreating(false);
        await refreshLists();
        announce(`Created list “${created.title}”`);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Failed to create list');
      }
    });
  };

  const handleDeleteList = async (list: List) => {
    if (!client?.isAuthenticated) return;
    await pending.run(`delete-list:${list.id}`, async () => {
      const confirmed = await confirm({
        title: `Delete list “${list.title}”?`,
        description: 'This list will be deleted. Accounts in it will remain followed.',
        confirmLabel: 'Delete list',
        tone: 'danger',
      });
      if (!confirmed) return;
      try {
        await client.deleteList(list.id);
        if (editingListId === list.id) setEditingListId(null);
        if (membersListId === list.id) setMembersListId(null);
        await refreshLists();
        announce(`Deleted list “${list.title}”`);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Failed to delete list');
      }
    });
  };

  const startEditList = (list: List) => {
    if (editingListId === list.id) {
      setEditingListId(null);
      return;
    }
    setMembersListId(null);
    setEditingListId(list.id);
    setEditTitle(list.title);
    setEditRepliesPolicy(list.replies_policy);
    setEditExclusive(Boolean(list.exclusive));
  };

  const handleSaveEditList = async (e: React.SubmitEvent<HTMLFormElement>, listId: string) => {
    e.preventDefault();
    if (!client?.isAuthenticated || !editTitle.trim()) return;
    await pending.run(`edit-list:${listId}`, async () => {
      try {
        const updated = await client.updateList(listId, {
          title: editTitle.trim(),
          replies_policy: editRepliesPolicy,
          exclusive: editExclusive,
        });
        setEditingListId(null);
        await refreshLists();
        announce(`Updated list “${updated.title}”`);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Failed to update list');
      }
    });
  };

  const clearPendingMemberSearch = useCallback(() => {
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    searchSeqRef.current += 1;
  }, []);

  const loadMembers = useCallback(
    async (listId: string) => {
      if (!client) return;
      const seq = ++membersSeqRef.current;
      setLoadingMembers(true);
      setMembersError(null);
      try {
        const accs = await client.getListAccounts(listId);
        if (membersSeqRef.current !== seq) return;
        setMembers(accs);
      } catch (err) {
        if (membersSeqRef.current !== seq) return;
        setMembersError(extractErrorMessage(err, 'Could not load list members'));
      } finally {
        if (membersSeqRef.current === seq) {
          setLoadingMembers(false);
        }
      }
    },
    [client],
  );

  const toggleMembersPanel = async (listId: string) => {
    clearPendingMemberSearch();
    if (membersListId === listId) {
      membersSeqRef.current += 1;
      setMembersListId(null);
      setMembersError(null);
      setMemberSearchError(null);
      return;
    }
    setEditingListId(null);
    setMembersListId(listId);
    setMembers([]);
    setMembersError(null);
    setMemberQuery('');
    setMemberResults([]);
    setMemberSearchError(null);
    await loadMembers(listId);
  };

  const runSearchMembers = useCallback(
    async (rawQuery: string) => {
      const trimmed = rawQuery.trim();
      if (!client || !trimmed) {
        searchSeqRef.current += 1;
        setMemberResults([]);
        setMemberSearchError(null);
        return;
      }
      const seq = ++searchSeqRef.current;
      setMemberSearchError(null);
      try {
        const found = await client.searchAccounts(trimmed, { following: true, limit: 6 });
        if (searchSeqRef.current !== seq) return;
        setMemberResults(found);
      } catch (err) {
        if (searchSeqRef.current !== seq) return;
        setMemberResults([]);
        setMemberSearchError(extractErrorMessage(err, 'Could not search followed accounts'));
      }
    },
    [client],
  );

  const handleSearchMembers = (nextQuery: string) => {
    setMemberQuery(nextQuery);
    setMemberSearchError(null);
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    if (!client || !nextQuery.trim()) {
      searchSeqRef.current += 1;
      setMemberResults([]);
      return;
    }
    searchTimerRef.current = window.setTimeout(() => {
      searchTimerRef.current = null;
      void runSearchMembers(nextQuery);
    }, 200);
  };

  const handleAddMember = async (listId: string, acc: Account) => {
    if (!client) return;
    await pending.run(`add-member:${listId}:${acc.id}`, async () => {
      try {
        await client.addListAccounts(listId, [acc.id]);
        setMembers((prev) => (prev.some((m) => m.id === acc.id) ? prev : [...prev, acc]));
        setMemberQuery('');
        setMemberResults([]);
        announce(`Added @${acc.username} to list`);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Could not add account to list');
      }
    });
  };

  const handleRemoveMember = async (listId: string, acc: Account) => {
    if (!client) return;
    await pending.run(`remove-member:${listId}:${acc.id}`, async () => {
      try {
        await client.removeListAccounts(listId, [acc.id]);
        setMembers((prev) => prev.filter((m) => m.id !== acc.id));
        announce(`Removed @${acc.username} from list`);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Could not remove account from list');
      }
    });
  };

  const totalCount = lists.length + collections.length;

  return (
    <div>
      <header className="center-header">
        <div>
          <h1 className="center-header-title">
            <ListIcon size={20} color="var(--accent-text)" aria-hidden="true" />
            Lists &amp; Collections
          </h1>
          <div className="center-header-subtitle">
            {lists.length} {lists.length === 1 ? 'list' : 'lists'}
            {collections.length > 0
              ? ` • ${collections.length} ${collections.length === 1 ? 'collection' : 'collections'}`
              : ''}
          </div>
        </div>
        {client?.isAuthenticated && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setCreating((v) => !v)}
          >
            <Plus size={14} aria-hidden="true" />
            New List
          </button>
        )}
      </header>

      <OfflineBanner />

      {creating && (
        <form
          onSubmit={handleCreateList}
          className="collection-card"
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <h2 style={{ margin: 0, fontSize: '1rem' }}>Create a new List</h2>
          <div>
            <label htmlFor="list-title-input" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>
              List name
            </label>
            <input
              id="list-title-input"
              type="text"
              className="input"
              required
              placeholder="e.g. Close Friends, Tech News, Photography…"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <div>
              <label htmlFor="list-replies-policy" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
                Show replies to
              </label>
              <select
                id="list-replies-policy"
                className="select"
                style={{ width: 'auto' }}
                value={repliesPolicy}
                onChange={(e) => setRepliesPolicy(e.target.value as List['replies_policy'])}
              >
                <option value="list">Members of the list</option>
                <option value="followed">Any followed user</option>
                <option value="none">No one</option>
              </select>
            </div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', marginTop: 18 }}>
              <input
                type="checkbox"
                checked={exclusive}
                onChange={(e) => setExclusive(e.target.checked)}
              />
              Hide list members from Home timeline (Exclusive)
            </label>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-sm" onClick={() => setCreating(false)}>
              Cancel
            </button>
            <button
              type="submit"
              className={`btn btn-primary btn-sm ${pending.isPending('create-list') ? 'is-pending' : ''}`.trim()}
              disabled={!title.trim() || pending.isPending('create-list')}
              aria-busy={pending.isPending('create-list') || undefined}
            >
              {pending.isPending('create-list') ? 'Creating…' : 'Create List'}
            </button>
          </div>
        </form>
      )}

      {totalCount >= 5 && (
        <div style={{ padding: '14px 20px 2px' }}>
          <div className="search-box">
            <Search size={15} aria-hidden="true" />
            <label htmlFor="spaces-filter-input" className="sr-only">
              Filter lists and collections
            </label>
            <input
              id="spaces-filter-input"
              type="search"
              className="input"
              placeholder="Filter lists and collections…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
        </div>
      )}

      <div style={{ padding: '14px 20px 24px', display: 'flex', flexDirection: 'column', gap: 22 }}>
        <section aria-label="Lists">
          <h2 className="rail-section-title" style={{ marginBottom: 10 }}>
            <span>Lists ({filteredLists.length})</span>
          </h2>
          {filteredLists.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px 12px' }}>
              {lists.length === 0
                ? 'You don’t have any lists yet. Create one to group favorite accounts into dedicated timelines.'
                : 'No lists match your filter.'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {filteredLists.map((list) => (
                <div key={list.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="profile-field-row" style={{ gap: 10 }}>
                    <button
                      type="button"
                      title="Open list timeline"
                      onClick={() => navigate({ view: 'list', listId: list.id, title: list.title })}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        flex: 1,
                        minWidth: 0,
                        textAlign: 'left',
                        padding: '2px 0',
                      }}
                    >
                      <ListIcon size={17} color="var(--accent-text)" style={{ flexShrink: 0 }} aria-hidden="true" />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.94rem', color: 'var(--text-primary)' }}>
                          {list.title}
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 3 }}>
                          <span className="cap-chip">{REPLIES_LABELS[list.replies_policy] ?? list.replies_policy}</span>
                          {list.exclusive && <span className="cap-chip is-on">Exclusive</span>}
                        </div>
                      </div>
                      <ChevronRight size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} aria-hidden="true" />
                    </button>
                    {client?.isAuthenticated && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          aria-expanded={membersListId === list.id}
                          title={`Manage members of ${list.title}`}
                          aria-label={`Manage members of ${list.title}`}
                          onClick={() => void toggleMembersPanel(list.id)}
                        >
                          <Users size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          aria-expanded={editingListId === list.id}
                          title={`Edit list ${list.title}`}
                          aria-label={`Edit list ${list.title}`}
                          onClick={() => startEditList(list)}
                        >
                          <Pencil size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className={`btn btn-ghost btn-icon ${pending.isPending(`delete-list:${list.id}`) ? 'is-pending' : ''}`.trim()}
                          aria-label={`Delete list ${list.title}`}
                          disabled={pending.isPending(`delete-list:${list.id}`)}
                          aria-busy={pending.isPending(`delete-list:${list.id}`) || undefined}
                          onClick={() => void handleDeleteList(list)}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>

                  {editingListId === list.id && (
                    <form
                      onSubmit={(e) => void handleSaveEditList(e, list.id)}
                      className="profile-note-box"
                      style={{ marginTop: 0 }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <strong style={{ fontSize: '0.86rem' }}>Edit list</strong>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          aria-label="Close list editor"
                          onClick={() => setEditingListId(null)}
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </div>
                      <FormField compact label="Edit list name">
                        {({ id }) => (
                          <input
                            id={id}
                            type="text"
                            className="input"
                            required
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                          />
                        )}
                      </FormField>
                      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                        <FormField compact label="Edit replies policy">
                          {({ id }) => (
                            <select
                              id={id}
                              className="select"
                              style={{ width: 'auto' }}
                              value={editRepliesPolicy}
                              onChange={(e) => setEditRepliesPolicy(e.target.value as List['replies_policy'])}
                            >
                              <option value="list">Replies within list</option>
                              <option value="followed">Replies to followed</option>
                              <option value="none">No replies</option>
                            </select>
                          )}
                        </FormField>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem' }}>
                          <input
                            type="checkbox"
                            checked={editExclusive}
                            onChange={(e) => setEditExclusive(e.target.checked)}
                          />
                          Exclusive (hide members from Home)
                        </label>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                        <button type="button" className="btn btn-sm" onClick={() => setEditingListId(null)}>
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className={`btn btn-primary btn-sm ${pending.isPending(`edit-list:${list.id}`) ? 'is-pending' : ''}`.trim()}
                          disabled={pending.isPending(`edit-list:${list.id}`) || !editTitle.trim()}
                          aria-busy={pending.isPending(`edit-list:${list.id}`) || undefined}
                        >
                          {pending.isPending(`edit-list:${list.id}`) ? 'Saving…' : 'Save changes'}
                        </button>
                      </div>
                    </form>
                  )}

                  {membersListId === list.id && (
                    <div className="profile-note-box" style={{ marginTop: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <strong style={{ fontSize: '0.86rem' }}>Members of {list.title}</strong>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          aria-label="Close list members"
                          onClick={() => setMembersListId(null)}
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </div>
                      <div className="search-box">
                        <Search size={14} aria-hidden="true" />
                        <input
                          type="search"
                          className="input"
                          placeholder="Search followed accounts to add…"
                          aria-label={`Add account to ${list.title}`}
                          value={memberQuery}
                          onChange={(e) => handleSearchMembers(e.target.value)}
                        />
                      </div>
                      {memberSearchError && (
                        <ViewErrorState
                          variant="banner"
                          compact
                          message={memberSearchError}
                          onRetry={() => void runSearchMembers(memberQuery)}
                        />
                      )}
                      {memberResults.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {memberResults
                            .filter((r) => !members.some((m) => m.id === r.id))
                            .map((acc) => (
                              <div key={acc.id} className="profile-field-row" style={{ padding: '6px 10px' }}>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                                  <Avatar src={acc.avatar_static || acc.avatar} alt="" className="avatar avatar-sm" style={{ width: 24, height: 24 }} />
                                  <span style={{ fontWeight: 600, fontSize: '0.84rem' }}>
                                    <AccountName name={acc.display_name || acc.username} emojis={acc.emojis} />
                                  </span>
                                  <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>@{acc.acct}</span>
                                </span>
                                <button
                                  type="button"
                                  className={`btn btn-sm btn-primary ${pending.isPending(`add-member:${list.id}:${acc.id}`) ? 'is-pending' : ''}`.trim()}
                                  disabled={pending.isPending(`add-member:${list.id}:${acc.id}`)}
                                  aria-busy={pending.isPending(`add-member:${list.id}:${acc.id}`) || undefined}
                                  onClick={() => void handleAddMember(list.id, acc)}
                                >
                                  <UserPlus size={13} aria-hidden="true" />
                                  Add
                                </button>
                              </div>
                            ))}
                        </div>
                      )}
                      {loadingMembers ? (
                        <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Loading members…</div>
                      ) : membersError ? (
                        <ViewErrorState
                          variant="banner"
                          compact
                          message={membersError}
                          onRetry={() => void loadMembers(list.id)}
                        />
                      ) : members.length === 0 ? (
                        <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                          No accounts in this list yet. Search followed accounts above to add them.
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {members.map((acc) => (
                            <div key={acc.id} className="profile-field-row" style={{ padding: '6px 10px' }}>
                              <button
                                type="button"
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0, textAlign: 'left', padding: 0 }}
                                onClick={() => openInspector({ kind: 'profile', accountId: acc.id })}
                              >
                                <Avatar src={acc.avatar_static || acc.avatar} alt="" className="avatar avatar-sm" style={{ width: 24, height: 24 }} />
                                <span style={{ fontWeight: 600, fontSize: '0.84rem', color: 'var(--text-primary)' }}>
                                  <AccountName name={acc.display_name || acc.username} emojis={acc.emojis} />
                                </span>
                                <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>@{acc.acct}</span>
                              </button>
                              <button
                                type="button"
                                className={`btn btn-ghost btn-sm ${pending.isPending(`remove-member:${list.id}:${acc.id}`) ? 'is-pending' : ''}`.trim()}
                                aria-label={`Remove @${acc.username} from ${list.title}`}
                                disabled={pending.isPending(`remove-member:${list.id}:${acc.id}`)}
                                aria-busy={pending.isPending(`remove-member:${list.id}:${acc.id}`) || undefined}
                                onClick={() => void handleRemoveMember(list.id, acc)}
                              >
                                <UserMinus size={13} aria-hidden="true" />
                                Remove
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {(collections.length > 0 || capabilities.collections) && (
          <section aria-label="Collections">
            <h2 className="rail-section-title" style={{ marginBottom: 10 }}>
              <span>Collections ({collections.length})</span>
            </h2>
            <CollectionsView embedded flush filterQuery={q} />
          </section>
        )}
      </div>
    </div>
  );
};
