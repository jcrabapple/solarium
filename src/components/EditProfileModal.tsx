import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image as ImageIcon, Plus, Save, Trash2, Undo2, Upload, User, UserCog, X } from 'lucide-react';
import type { CredentialAccount } from '../api/types';
import { useAppActions, useAppModals, useAppSession } from '../state/AppContext';
import { htmlToPlainText } from '../utils/html';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { FileUploadButton } from './FileUploadButton';
import { FormField } from './FormField';
import '../styles/features/modals.css';
import '../styles/features/form-utilities.css';
import '../styles/features/notifications-profile.css';

interface ProfileFieldDraft {
  name: string;
  value: string;
}

interface ProfileFormSnapshot {
  displayName: string;
  note: string;
  locked: boolean;
  bot: boolean;
  discoverable: boolean;
  indexable: boolean;
  hideCollections: boolean;
  attributionDomains: string;
  fields: ProfileFieldDraft[];
  avatarDescription: string;
  headerDescription: string;
}

function buildSnapshotFromAccount(account: CredentialAccount | null): ProfileFormSnapshot {
  if (!account) {
    return {
      displayName: '',
      note: '',
      locked: false,
      bot: false,
      discoverable: true,
      indexable: true,
      hideCollections: false,
      attributionDomains: '',
      fields: [],
      avatarDescription: '',
      headerDescription: '',
    };
  }
  const srcFields =
    account.source?.fields ??
    account.fields.map((f) => ({ name: f.name, value: htmlToPlainText(f.value) }));
  return {
    displayName: account.display_name ?? '',
    note: account.source?.note ?? htmlToPlainText(account.note),
    locked: Boolean(account.locked),
    bot: Boolean(account.bot),
    discoverable: account.source?.discoverable ?? account.discoverable ?? true,
    indexable: account.source?.indexable ?? account.indexable ?? true,
    hideCollections: Boolean(account.source?.hide_collections),
    attributionDomains: (account.source?.attribution_domains ?? []).join(', '),
    fields: srcFields.map((f) => ({ name: f.name, value: f.value })),
    avatarDescription: '',
    headerDescription: '',
  };
}

function hasUsableMediaUrl(url?: string | null): boolean {
  return Boolean(url && !/\/missing\.png(?:$|\?)/.test(url));
}

function fieldsEqual(a: ProfileFieldDraft[], b: ProfileFieldDraft[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].name !== b[i].name || a[i].value !== b[i].value) return false;
  }
  return true;
}

export const EditProfileModal: React.FC = () => {
  const { client, capabilities, currentAccount } = useAppSession();
  const { syncCurrentAccount, setEditProfileOpen, bumpTimeline, announce, confirm } = useAppActions();
  const { editProfileOpen, confirmDialog } = useAppModals();

  const cardRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);

  const [initialSnapshot, setInitialSnapshot] = useState<ProfileFormSnapshot>(() =>
    buildSnapshotFromAccount(currentAccount),
  );
  const [displayName, setDisplayName] = useState(() => initialSnapshot.displayName);
  const [note, setNote] = useState(() => initialSnapshot.note);
  const [locked, setLocked] = useState(() => initialSnapshot.locked);
  const [bot, setBot] = useState(() => initialSnapshot.bot);
  const [discoverable, setDiscoverable] = useState(() => initialSnapshot.discoverable);
  const [indexable, setIndexable] = useState(() => initialSnapshot.indexable);
  const [hideCollections, setHideCollections] = useState(() => initialSnapshot.hideCollections);
  const [attributionDomains, setAttributionDomains] = useState(() => initialSnapshot.attributionDomains);
  const [fields, setFields] = useState<ProfileFieldDraft[]>(() =>
    initialSnapshot.fields.map((f) => ({ ...f })),
  );
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [avatarDescription, setAvatarDescription] = useState('');
  const [removeAvatarPending, setRemoveAvatarPending] = useState(false);

  const [headerFile, setHeaderFile] = useState<File | null>(null);
  const [headerPreviewUrl, setHeaderPreviewUrl] = useState<string | null>(null);
  const [headerDescription, setHeaderDescription] = useState('');
  const [removeHeaderPending, setRemoveHeaderPending] = useState(false);

  const [saving, setSaving] = useState(false);

  useDialogFocusTrap(editProfileOpen, cardRef, nameInputRef);

  // Hydrate form fields only when transitioning from closed to open; ignore mid-session currentAccount updates.
  useEffect(() => {
    if (!editProfileOpen) {
      wasOpenRef.current = false;
      setAvatarFile(null);
      setHeaderFile(null);
      setRemoveAvatarPending(false);
      setRemoveHeaderPending(false);
      return;
    }
    if (wasOpenRef.current || !currentAccount) return;
    wasOpenRef.current = true;
    const snapshot = buildSnapshotFromAccount(currentAccount);
    setInitialSnapshot(snapshot);
    setDisplayName(snapshot.displayName);
    setNote(snapshot.note);
    setLocked(snapshot.locked);
    setBot(snapshot.bot);
    setDiscoverable(snapshot.discoverable);
    setIndexable(snapshot.indexable);
    setHideCollections(snapshot.hideCollections);
    setAttributionDomains(snapshot.attributionDomains);
    setFields(snapshot.fields.map((f) => ({ ...f })));
    setAvatarFile(null);
    setAvatarDescription('');
    setRemoveAvatarPending(false);
    setHeaderFile(null);
    setHeaderDescription('');
    setRemoveHeaderPending(false);
  }, [editProfileOpen, currentAccount]);

  // Create and revoke object URLs for locally selected avatar & header previews.
  useEffect(() => {
    if (!avatarFile) {
      setAvatarPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(avatarFile);
    setAvatarPreviewUrl(url);
    return () => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    };
  }, [avatarFile]);

  useEffect(() => {
    if (!headerFile) {
      setHeaderPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(headerFile);
    setHeaderPreviewUrl(url);
    return () => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    };
  }, [headerFile]);

  const hasCredentialChanges = useMemo(() => {
    return (
      displayName !== initialSnapshot.displayName ||
      note !== initialSnapshot.note ||
      locked !== initialSnapshot.locked ||
      bot !== initialSnapshot.bot ||
      discoverable !== initialSnapshot.discoverable ||
      indexable !== initialSnapshot.indexable ||
      hideCollections !== initialSnapshot.hideCollections ||
      attributionDomains !== initialSnapshot.attributionDomains ||
      !fieldsEqual(fields, initialSnapshot.fields) ||
      avatarDescription !== initialSnapshot.avatarDescription ||
      headerDescription !== initialSnapshot.headerDescription ||
      avatarFile !== null ||
      headerFile !== null
    );
  }, [
    displayName,
    note,
    locked,
    bot,
    discoverable,
    indexable,
    hideCollections,
    attributionDomains,
    fields,
    avatarDescription,
    headerDescription,
    avatarFile,
    headerFile,
    initialSnapshot,
  ]);

  const isDirty = hasCredentialChanges || removeAvatarPending || removeHeaderPending;

  const attemptClose = useCallback(async () => {
    if (saving || confirmDialog) return;
    if (isDirty) {
      const confirmed = await confirm({
        title: 'Discard unsaved changes?',
        description: 'Your unsaved profile edits and staged media changes will be lost.',
        confirmLabel: 'Discard changes',
        cancelLabel: 'Keep editing',
        tone: 'danger',
      });
      if (!confirmed) return;
    }
    setEditProfileOpen(false);
  }, [saving, confirmDialog, isDirty, confirm, setEditProfileOpen]);

  useEffect(() => {
    if (!editProfileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDialog) return;
        e.preventDefault();
        e.stopPropagation();
        void attemptClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editProfileOpen, confirmDialog, attemptClose]);

  if (!editProfileOpen || !client?.isAuthenticated || !currentAccount) return null;

  const currentAvatarUrl = hasUsableMediaUrl(currentAccount.avatar_static || currentAccount.avatar)
    ? (currentAccount.avatar_static || currentAccount.avatar)
    : null;
  const currentHeaderUrl = hasUsableMediaUrl(currentAccount.header_static || currentAccount.header)
    ? (currentAccount.header_static || currentAccount.header)
    : null;

  const handleSelectAvatar = (selectedFiles: File[]) => {
    const file = selectedFiles[0] ?? null;
    setAvatarFile(file);
    if (file) setRemoveAvatarPending(false);
  };

  const handleSelectHeader = (selectedFiles: File[]) => {
    const file = selectedFiles[0] ?? null;
    setHeaderFile(file);
    if (file) setRemoveHeaderPending(false);
  };

  const handleStageRemoveAvatar = () => {
    setAvatarFile(null);
    if (currentAvatarUrl) {
      setRemoveAvatarPending(true);
    }
  };

  const handleUndoRemoveAvatar = () => {
    setRemoveAvatarPending(false);
  };

  const handleStageRemoveHeader = () => {
    setHeaderFile(null);
    if (currentHeaderUrl) {
      setRemoveHeaderPending(true);
    }
  };

  const handleUndoRemoveHeader = () => {
    setRemoveHeaderPending(false);
  };

  const handleSave = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving || !isDirty) return;
    setSaving(true);
    let latestAccount: CredentialAccount | null = null;
    try {
      if (hasCredentialChanges) {
        const domains = attributionDomains
          .split(/[\s,]+/)
          .map((d) => d.trim())
          .filter(Boolean);
        latestAccount = await client.updateCredentials({
          display_name: displayName,
          note,
          locked,
          bot,
          discoverable,
          indexable,
          hide_collections: hideCollections,
          attribution_domains: domains,
          fields_attributes: fields.slice(0, capabilities.maxProfileFields),
          ...(avatarFile ? { avatar: avatarFile } : {}),
          ...(avatarDescription.trim() ? { avatar_description: avatarDescription.trim() } : {}),
          ...(headerFile ? { header: headerFile } : {}),
          ...(headerDescription.trim() ? { header_description: headerDescription.trim() } : {}),
        });
        // Update baseline snapshot immediately for already-saved fields in case a subsequent media deletion fails.
        setInitialSnapshot({
          displayName,
          note,
          locked,
          bot,
          discoverable,
          indexable,
          hideCollections,
          attributionDomains,
          fields: fields.map((f) => ({ ...f })),
          avatarDescription: '',
          headerDescription: '',
        });
        setAvatarFile(null);
        setAvatarDescription('');
        setHeaderFile(null);
        setHeaderDescription('');
      }

      if (removeAvatarPending) {
        try {
          latestAccount = await client.deleteProfileAvatar();
          setRemoveAvatarPending(false);
        } catch (err) {
          if (latestAccount) {
            syncCurrentAccount(latestAccount);
            bumpTimeline();
          }
          announce(err instanceof Error ? err.message : 'Could not remove avatar');
          return;
        }
      }

      if (removeHeaderPending) {
        try {
          latestAccount = await client.deleteProfileHeader();
          setRemoveHeaderPending(false);
        } catch (err) {
          if (latestAccount) {
            syncCurrentAccount(latestAccount);
            bumpTimeline();
          }
          announce(err instanceof Error ? err.message : 'Could not remove header');
          return;
        }
      }

      if (latestAccount) {
        syncCurrentAccount(latestAccount);
        bumpTimeline();
      }
      setEditProfileOpen(false);
      announce('Profile updated');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-profile-title"
      onClick={() => void attemptClose()}
    >
      <div
        ref={cardRef}
        className="modal-card edit-profile-modal-card"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="edit-profile-title" className="edit-profile-title">
            <UserCog size={18} color="var(--accent-text)" aria-hidden="true" />
            <span>Edit Profile</span>
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close edit profile"
            disabled={saving}
            onClick={() => void attemptClose()}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form className="modal-form" onSubmit={handleSave}>
          <div className="modal-body">
            <div>
              <label htmlFor="prof-display-name" className="edit-profile-label">
                Display name
              </label>
              <input
                ref={nameInputRef}
                id="prof-display-name"
                type="text"
                className="input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="prof-bio" className="edit-profile-label">
                Bio
              </label>
              <textarea
                id="prof-bio"
                className="textarea"
                style={{ minHeight: 82 }}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>

            <div className="edit-profile-media-grid">
              <div className="profile-note-box edit-profile-media-card" data-media-card="avatar">
                <div className="edit-profile-media-title">Avatar</div>

                <div className="edit-profile-avatar-preview-row">
                  {removeAvatarPending ? (
                    <>
                      <div className="edit-profile-avatar-placeholder" aria-hidden="true">
                        <User size={16} />
                      </div>
                      <span className="edit-profile-media-status">Will remove on save</span>
                    </>
                  ) : avatarPreviewUrl ? (
                    <>
                      <img
                        src={avatarPreviewUrl}
                        alt="Selected avatar preview"
                        className="edit-profile-avatar-thumb"
                      />
                      <span className="edit-profile-media-filename" title={avatarFile?.name}>
                        {avatarFile?.name}
                      </span>
                    </>
                  ) : currentAvatarUrl ? (
                    <>
                      <img
                        src={currentAvatarUrl}
                        alt="Current avatar preview"
                        className="edit-profile-avatar-thumb"
                      />
                      <span className="edit-profile-media-status">Current avatar</span>
                    </>
                  ) : (
                    <>
                      <div className="edit-profile-avatar-placeholder" aria-hidden="true">
                        <User size={16} />
                      </div>
                      <span className="edit-profile-media-status">No avatar set</span>
                    </>
                  )}
                </div>

                <div className="edit-profile-media-actions">
                  <FileUploadButton
                    className="btn btn-sm"
                    accept="image/*"
                    disabled={saving}
                    ariaLabel={avatarFile ? `Choose avatar image (${avatarFile.name})` : 'Choose avatar image'}
                    onFilesSelected={handleSelectAvatar}
                  >
                    <Upload size={13} aria-hidden="true" />
                    {avatarFile ? avatarFile.name.slice(0, 14) : 'Choose image'}
                  </FileUploadButton>
                  {removeAvatarPending ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm edit-profile-undo-btn"
                      aria-label="Undo avatar removal"
                      disabled={saving}
                      onClick={handleUndoRemoveAvatar}
                    >
                      <Undo2 size={13} aria-hidden="true" />
                      Undo
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label="Remove avatar"
                      disabled={saving || (!avatarFile && !currentAvatarUrl)}
                      onClick={handleStageRemoveAvatar}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      Remove
                    </button>
                  )}
                </div>

                <FormField compact label="Avatar ALT description">
                  {({ id }) => (
                    <input
                      id={id}
                      type="text"
                      className="input"
                      placeholder="Avatar ALT description"
                      value={avatarDescription}
                      onChange={(e) => setAvatarDescription(e.target.value)}
                    />
                  )}
                </FormField>
              </div>

              <div className="profile-note-box edit-profile-media-card" data-media-card="header">
                <div className="edit-profile-media-title">Header banner</div>

                {removeHeaderPending ? (
                  <div className="edit-profile-header-placeholder">
                    <ImageIcon size={15} aria-hidden="true" />
                    <span>Will remove on save</span>
                  </div>
                ) : headerPreviewUrl ? (
                  <img
                    src={headerPreviewUrl}
                    alt="Selected header banner preview"
                    className="edit-profile-header-thumb"
                  />
                ) : currentHeaderUrl ? (
                  <img
                    src={currentHeaderUrl}
                    alt="Current header banner preview"
                    className="edit-profile-header-thumb"
                  />
                ) : (
                  <div className="edit-profile-header-placeholder">
                    <ImageIcon size={15} aria-hidden="true" />
                    <span>No header image</span>
                  </div>
                )}

                <div className="edit-profile-media-actions edit-profile-header-actions">
                  <div className="edit-profile-media-actions-group">
                    <FileUploadButton
                      className="btn btn-sm"
                      accept="image/*"
                      disabled={saving}
                      ariaLabel={
                        headerFile ? `Choose header banner image (${headerFile.name})` : 'Choose header banner image'
                      }
                      onFilesSelected={handleSelectHeader}
                    >
                      <Upload size={13} aria-hidden="true" />
                      {headerFile ? headerFile.name.slice(0, 14) : 'Choose image'}
                    </FileUploadButton>
                    {removeHeaderPending ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm edit-profile-undo-btn"
                        aria-label="Undo header removal"
                        disabled={saving}
                        onClick={handleUndoRemoveHeader}
                      >
                        <Undo2 size={13} aria-hidden="true" />
                        Undo
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label="Remove header"
                        disabled={saving || (!headerFile && !currentHeaderUrl)}
                        onClick={handleStageRemoveHeader}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        Remove
                      </button>
                    )}
                  </div>
                  {headerFile && (
                    <span className="edit-profile-media-filename" title={headerFile.name}>
                      {headerFile.name}
                    </span>
                  )}
                </div>

                <FormField compact label="Header ALT description">
                  {({ id }) => (
                    <input
                      id={id}
                      type="text"
                      className="input"
                      placeholder="Header ALT description"
                      value={headerDescription}
                      onChange={(e) => setHeaderDescription(e.target.value)}
                    />
                  )}
                </FormField>
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Profile metadata fields ({fields.length}/{capabilities.maxProfileFields})
                </span>
                {fields.length < capabilities.maxProfileFields && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setFields((prev) => [...prev, { name: '', value: '' }])}
                  >
                    <Plus size={13} aria-hidden="true" />
                    Add field
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {fields.map((f, idx) => (
                  <div key={idx} className="form-grid-field-row">
                    <FormField compact label={`Field ${idx + 1} label`}>
                      {({ id }) => (
                        <input
                          id={id}
                          type="text"
                          className="input"
                          placeholder="Label"
                          value={f.name}
                          onChange={(e) =>
                            setFields((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                            )
                          }
                        />
                      )}
                    </FormField>
                    <FormField compact label={`Field ${idx + 1} value`}>
                      {({ id }) => (
                        <input
                          id={id}
                          type="text"
                          className="input"
                          placeholder="Content or https:// link"
                          value={f.value}
                          onChange={(e) =>
                            setFields((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item)),
                            )
                          }
                        />
                      )}
                    </FormField>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      aria-label={`Remove field ${idx + 1}`}
                      onClick={() => setFields((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="prof-attribution" className="edit-profile-label">
                Author attribution domains (comma-separated)
              </label>
              <input
                id="prof-attribution"
                type="text"
                className="input"
                placeholder="e.g. example.org, blog.example.org"
                value={attributionDomains}
                onChange={(e) => setAttributionDomains(e.target.value)}
              />
            </div>

            <div className="form-grid-2col">
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: '0.82rem' }}>
                <input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
                Require follow approvals
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: '0.82rem' }}>
                <input type="checkbox" checked={discoverable} onChange={(e) => setDiscoverable(e.target.checked)} />
                Discoverable in directory
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: '0.82rem' }}>
                <input type="checkbox" checked={indexable} onChange={(e) => setIndexable(e.target.checked)} />
                Allow search engine indexing
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: '0.82rem' }}>
                <input type="checkbox" checked={hideCollections} onChange={(e) => setHideCollections(e.target.checked)} />
                Hide collections on profile
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: '0.82rem' }}>
                <input type="checkbox" checked={bot} onChange={(e) => setBot(e.target.checked)} />
                Automated / bot account
              </label>
            </div>
          </div>

          <footer className="modal-footer edit-profile-footer">
            <span className="edit-profile-dirty-label" role="status" aria-live="polite">
              {isDirty ? 'Unsaved changes' : ''}
            </span>
            <div className="modal-footer-actions">
              <button
                type="button"
                className="btn btn-sm"
                disabled={saving}
                onClick={() => void attemptClose()}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={saving || !isDirty}
              >
                <Save size={14} aria-hidden="true" />
                {saving ? 'Saving…' : 'Save profile'}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
};
