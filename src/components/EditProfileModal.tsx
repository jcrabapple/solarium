import React, { useEffect, useRef, useState } from 'react';
import { Plus, Save, Trash2, Upload, UserCog, X } from 'lucide-react';
import { useAppActions, useAppCore, useAppOverlays } from '../state/AppContext';
import { htmlToPlainText } from '../utils/html';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { FileUploadButton } from './FileUploadButton';

interface ProfileFieldDraft {
  name: string;
  value: string;
}

export const EditProfileModal: React.FC = () => {
  const { client, capabilities, currentAccount } = useAppCore();
  const { syncCurrentAccount, setEditProfileOpen, bumpTimeline, announce, confirm } = useAppActions();
  const { editProfileOpen, confirmDialog } = useAppOverlays();

  const cardRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const [displayName, setDisplayName] = useState(() => currentAccount?.display_name ?? '');
  const [note, setNote] = useState(() =>
    currentAccount ? (currentAccount.source?.note ?? htmlToPlainText(currentAccount.note)) : '',
  );
  const [locked, setLocked] = useState(() => Boolean(currentAccount?.locked));
  const [bot, setBot] = useState(() => Boolean(currentAccount?.bot));
  const [discoverable, setDiscoverable] = useState(
    () => currentAccount?.source?.discoverable ?? currentAccount?.discoverable ?? true,
  );
  const [indexable, setIndexable] = useState(
    () => currentAccount?.source?.indexable ?? currentAccount?.indexable ?? true,
  );
  const [hideCollections, setHideCollections] = useState(
    () => Boolean(currentAccount?.source?.hide_collections),
  );
  const [attributionDomains, setAttributionDomains] = useState(
    () => (currentAccount?.source?.attribution_domains ?? []).join(', '),
  );
  const [fields, setFields] = useState<ProfileFieldDraft[]>(() => {
    if (!currentAccount) return [];
    const srcFields =
      currentAccount.source?.fields ??
      currentAccount.fields.map((f) => ({ name: f.name, value: htmlToPlainText(f.value) }));
    return srcFields.map((f) => ({ name: f.name, value: f.value }));
  });
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarDescription, setAvatarDescription] = useState('');
  const [headerFile, setHeaderFile] = useState<File | null>(null);
  const [headerDescription, setHeaderDescription] = useState('');
  const [saving, setSaving] = useState(false);

  useDialogFocusTrap(editProfileOpen, cardRef, nameInputRef);

  useEffect(() => {
    if (!editProfileOpen || !currentAccount) return;
    setDisplayName(currentAccount.display_name ?? '');
    setNote(currentAccount.source?.note ?? htmlToPlainText(currentAccount.note));
    setLocked(Boolean(currentAccount.locked));
    setBot(Boolean(currentAccount.bot));
    setDiscoverable(currentAccount.source?.discoverable ?? currentAccount.discoverable ?? true);
    setIndexable(currentAccount.source?.indexable ?? currentAccount.indexable ?? true);
    setHideCollections(Boolean(currentAccount.source?.hide_collections));
    setAttributionDomains((currentAccount.source?.attribution_domains ?? []).join(', '));
    const srcFields =
      currentAccount.source?.fields ??
      currentAccount.fields.map((f) => ({ name: f.name, value: htmlToPlainText(f.value) }));
    setFields(srcFields.map((f) => ({ name: f.name, value: f.value })));
    setAvatarFile(null);
    setAvatarDescription('');
    setHeaderFile(null);
    setHeaderDescription('');
  }, [editProfileOpen, currentAccount]);

  useEffect(() => {
    if (!editProfileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDialog) return;
        e.preventDefault();
        e.stopPropagation();
        setEditProfileOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editProfileOpen, confirmDialog, setEditProfileOpen]);

  if (!editProfileOpen || !client?.isAuthenticated || !currentAccount) return null;

  const handleSave = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const domains = attributionDomains
        .split(/[\s,]+/)
        .map((d) => d.trim())
        .filter(Boolean);
      const updated = await client.updateCredentials({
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
      syncCurrentAccount(updated);
      bumpTimeline();
      setEditProfileOpen(false);
      announce('Profile updated');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveAvatar = async () => {
    const confirmed = await confirm({
      title: 'Remove profile avatar?',
      description: 'Your current profile avatar will be removed and replaced with the server default.',
      confirmLabel: 'Remove avatar',
      tone: 'danger',
    });
    if (!confirmed) return;
    setSaving(true);
    try {
      const updated = await client.deleteProfileAvatar();
      syncCurrentAccount(updated);
      setAvatarFile(null);
      announce('Removed profile avatar');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not remove avatar');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveHeader = async () => {
    const confirmed = await confirm({
      title: 'Remove profile header?',
      description: 'Your current profile header banner will be removed.',
      confirmLabel: 'Remove header',
      tone: 'danger',
    });
    if (!confirmed) return;
    setSaving(true);
    try {
      const updated = await client.deleteProfileHeader();
      syncCurrentAccount(updated);
      setHeaderFile(null);
      announce('Removed profile header');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not remove header');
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
      onClick={() => setEditProfileOpen(false)}
    >
      <div
        ref={cardRef}
        className="modal-card"
        style={{ maxWidth: 600, maxHeight: '90vh', overflowY: 'auto' }}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <h2 id="edit-profile-title" style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: 8 }}>
            <UserCog size={18} color="var(--accent-text)" aria-hidden="true" />
            <span>Edit Profile</span>
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close edit profile"
            onClick={() => setEditProfileOpen(false)}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label htmlFor="prof-display-name" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>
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
            <label htmlFor="prof-bio" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>
              Bio
            </label>
            <textarea
              id="prof-bio"
              className="textarea"
              style={{ minHeight: 88 }}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="profile-note-box" style={{ marginTop: 0 }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>Avatar</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <FileUploadButton
                  className="btn btn-sm"
                  accept="image/*"
                  disabled={saving}
                  ariaLabel={avatarFile ? `Choose avatar image (${avatarFile.name})` : 'Choose avatar image'}
                  onFilesSelected={(files) => setAvatarFile(files[0] ?? null)}
                >
                  <Upload size={13} aria-hidden="true" />
                  {avatarFile ? avatarFile.name.slice(0, 14) : 'Choose image'}
                </FileUploadButton>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={saving}
                  onClick={() => void handleRemoveAvatar()}
                >
                  <Trash2 size={13} aria-hidden="true" />
                  Remove
                </button>
              </div>
              <input
                type="text"
                className="input"
                placeholder="Avatar ALT description"
                aria-label="Avatar ALT description"
                value={avatarDescription}
                onChange={(e) => setAvatarDescription(e.target.value)}
              />
            </div>

            <div className="profile-note-box" style={{ marginTop: 0 }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>Header banner</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <FileUploadButton
                  className="btn btn-sm"
                  accept="image/*"
                  disabled={saving}
                  ariaLabel={
                    headerFile ? `Choose header banner image (${headerFile.name})` : 'Choose header banner image'
                  }
                  onFilesSelected={(files) => setHeaderFile(files[0] ?? null)}
                >
                  <Upload size={13} aria-hidden="true" />
                  {headerFile ? headerFile.name.slice(0, 14) : 'Choose image'}
                </FileUploadButton>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={saving}
                  onClick={() => void handleRemoveHeader()}
                >
                  <Trash2 size={13} aria-hidden="true" />
                  Remove
                </button>
              </div>
              <input
                type="text"
                className="input"
                placeholder="Header ALT description"
                aria-label="Header ALT description"
                value={headerDescription}
                onChange={(e) => setHeaderDescription(e.target.value)}
              />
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
                <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr auto', gap: 6 }}>
                  <input
                    type="text"
                    className="input"
                    placeholder="Label"
                    aria-label={`Field ${idx + 1} label`}
                    value={f.name}
                    onChange={(e) =>
                      setFields((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                      )
                    }
                  />
                  <input
                    type="text"
                    className="input"
                    placeholder="Content or https:// link"
                    aria-label={`Field ${idx + 1} value`}
                    value={f.value}
                    onChange={(e) =>
                      setFields((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item)),
                      )
                    }
                  />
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
            <label htmlFor="prof-attribution" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>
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

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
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

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
            <button type="button" className="btn btn-sm" onClick={() => setEditProfileOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              <Save size={14} aria-hidden="true" />
              {saving ? 'Saving…' : 'Save profile'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
