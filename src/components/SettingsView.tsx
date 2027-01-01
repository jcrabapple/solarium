import React, { useCallback, useEffect, useRef, useState } from 'react';
import { OfflineBanner } from './OfflineBanner';
import {
  Accessibility,
  AlertCircle,
  Bell,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  GitCommitHorizontal,
  Info,
  Loader2,
  Music,
  Palette,
  RotateCcw,
  Server,
  Sliders,
  SlidersHorizontal,
  Sun,
  Upload,
  UserCog,
} from 'lucide-react';
import type { CredentialAccount, QuoteApprovalPolicy, UserAccountPreferences, Visibility } from '../api/types';
import { THEME_OPTIONS } from '../constants/themes';
import { BOOST_VISIBILITY_OPTIONS, VISIBILITY_OPTIONS } from '../constants/visibility';
import { FileUploadButton } from './FileUploadButton';
import { LanguagePicker } from './LanguagePicker';
import {
  useAppActions,
  useAppDraftCount,
  useAppNavigation,
  useAppPrefs,
  useAppSession,
  type AccentName,
  type DefaultNotifTab,
  type FontScale,
  type NewPostsBehavior,
  type TimeFormatMode,
} from '../state/AppContext';
import { APP_COMMIT, GITHUB_REPO_URL, getCommitUrl } from '../utils/buildInfo';
import { SettingsFiltersPanel } from './SettingsFiltersPanel';
import { SettingsModerationPanel } from './SettingsModerationPanel';
import { SettingsPushPanel } from './SettingsPushPanel';
import { TabBar } from './TabBar';
import '../styles/features/settings.css';
import '../styles/features/form-utilities.css';

type SettingsTab = 'preferences' | 'notifications' | 'account' | 'filters' | 'moderation' | 'about';

interface AccountServerPrefs {
  defaultPrivacy: Visibility;
  defaultSensitive: boolean;
  defaultLanguage: string;
  quotePolicy: QuoteApprovalPolicy;
  locked: boolean;
  discoverable: boolean;
  indexable: boolean;
  hideCollections: boolean;
}

function deriveAccountServerPrefs(
  currentAccount: CredentialAccount | null,
  serverPreferences: UserAccountPreferences | null,
): AccountServerPrefs {
  return {
    defaultPrivacy:
      (serverPreferences?.['posting:default:visibility'] as Visibility | undefined) ??
      currentAccount?.source?.privacy ??
      'public',
    defaultSensitive: Boolean(
      serverPreferences?.['posting:default:sensitive'] ?? currentAccount?.source?.sensitive,
    ),
    defaultLanguage: String(
      serverPreferences?.['posting:default:language'] ?? currentAccount?.source?.language ?? '',
    ),
    quotePolicy:
      (serverPreferences?.['posting:default:quote_policy'] as QuoteApprovalPolicy | undefined) ??
      currentAccount?.source?.quote_policy ??
      'public',
    locked: Boolean(currentAccount?.locked),
    discoverable: currentAccount?.source?.discoverable ?? currentAccount?.discoverable ?? true,
    indexable: currentAccount?.source?.indexable ?? currentAccount?.indexable ?? true,
    hideCollections: Boolean(currentAccount?.source?.hide_collections),
  };
}

const SettingsDraftsButton: React.FC = () => {
  const { draftCount } = useAppDraftCount();
  const { setDraftsModalOpen } = useAppActions();

  return (
    <button
      type="button"
      className="btn btn-sm"
      aria-label={draftCount > 0 ? `Manage drafts (${draftCount})` : 'Manage drafts'}
      onClick={() => setDraftsModalOpen(true)}
    >
      <FileText size={14} aria-hidden="true" />
      <span>Manage drafts</span>
      {draftCount > 0 && (
        <span className="rail-count-pill is-on" aria-hidden="true">
          {draftCount}
        </span>
      )}
    </button>
  );
};

export const SettingsView: React.FC = () => {
  const {
    client,
    activeSession,
    instanceInfo,
    currentAccount,
    serverPreferences,
    capabilities,
  } = useAppSession();
  const { route } = useAppNavigation();
  const { prefs, hasServerPrefOverride } = useAppPrefs();
  const {
    syncCurrentAccount,
    updatePrefs,
    setServerPrefOverrideEnabled,
    exportPrefsJson,
    importPrefsJson,
    resetPrefs,
    setEditProfileOpen,
    setScheduledModalOpen,
    setMobileMenuOpen,
    announce,
    confirm,
  } = useAppActions();

  const [tab, setTab] = useState<SettingsTab>(
    route.view === 'settings' && route.tab ? route.tab : 'preferences',
  );
  const [fediScrobbleOpen, setFediScrobbleOpen] = useState<boolean>(() => Boolean(prefs.fediscrobbleEnabled));

  useEffect(() => {
    if (route.view === 'settings') {
      setTab(route.tab ?? 'preferences');
    }
  }, [route]);

  const initialAccountPrefs = deriveAccountServerPrefs(currentAccount, serverPreferences);
  const [accountPrefs, setAccountPrefs] = useState<AccountServerPrefs>(initialAccountPrefs);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);

  const committedAccountPrefsRef = useRef<AccountServerPrefs>(initialAccountPrefs);
  const latestAccountPrefsRef = useRef<AccountServerPrefs>(initialAccountPrefs);
  const lastFailedSnapshotRef = useRef<AccountServerPrefs | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const saveSeqRef = useRef(0);
  const inFlightCountRef = useRef(0);
  const mountedRef = useRef(true);
  const clientRef = useRef(client);
  clientRef.current = client;

  // Re-sync when credentials or server preferences load/change externally
  useEffect(() => {
    if (saveTimerRef.current !== null || inFlightCountRef.current > 0) return;
    const derived = deriveAccountServerPrefs(currentAccount, serverPreferences);
    committedAccountPrefsRef.current = derived;
    latestAccountPrefsRef.current = derived;
    setAccountPrefs(derived);
  }, [currentAccount, serverPreferences]);

  const commitServerPrefs = useCallback(
    async (snapshot: AccountServerPrefs) => {
      const activeClient = clientRef.current;
      if (!activeClient?.isAuthenticated) return;
      const seq = ++saveSeqRef.current;
      inFlightCountRef.current += 1;
      if (mountedRef.current) {
        setSyncStatus('saving');
        setSyncError(null);
      }
      try {
        const updated = await activeClient.updateCredentials({
          locked: snapshot.locked,
          discoverable: snapshot.discoverable,
          indexable: snapshot.indexable,
          hide_collections: snapshot.hideCollections,
          source: {
            privacy: snapshot.defaultPrivacy,
            sensitive: snapshot.defaultSensitive,
            language: snapshot.defaultLanguage.trim(),
            quote_policy: snapshot.quotePolicy,
          },
        });
        syncCurrentAccount(updated);
        if (seq === saveSeqRef.current) {
          const normalized: AccountServerPrefs = {
            ...snapshot,
            defaultLanguage: snapshot.defaultLanguage.trim(),
          };
          committedAccountPrefsRef.current = normalized;
          lastFailedSnapshotRef.current = null;
          if (mountedRef.current) {
            setSyncStatus('saved');
            setSyncError(null);
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to save account preferences';
        if (seq === saveSeqRef.current) {
          lastFailedSnapshotRef.current = snapshot;
          latestAccountPrefsRef.current = committedAccountPrefsRef.current;
          if (mountedRef.current) {
            setAccountPrefs(committedAccountPrefsRef.current);
            setSyncStatus('error');
            setSyncError(message);
          }
          announce(`Failed to save account preferences: ${message}`);
        }
      } finally {
        inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
      }
    },
    [syncCurrentAccount, announce],
  );

  const flushPendingServerPrefs = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      void commitServerPrefs(latestAccountPrefsRef.current);
    }
  }, [commitServerPrefs]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        void commitServerPrefs(latestAccountPrefsRef.current);
      }
    };
  }, [commitServerPrefs]);

  const scheduleServerPrefsSave = useCallback(
    (patch: Partial<AccountServerPrefs>, delayMs = 400) => {
      if (!clientRef.current?.isAuthenticated) return;
      const next: AccountServerPrefs = { ...latestAccountPrefsRef.current, ...patch };
      latestAccountPrefsRef.current = next;
      setAccountPrefs(next);
      setSyncStatus('saving');
      setSyncError(null);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void commitServerPrefs(latestAccountPrefsRef.current);
      }, delayMs);
    },
    [commitServerPrefs],
  );

  const handleRetryServerPrefs = useCallback(() => {
    const failed = lastFailedSnapshotRef.current;
    if (!failed) return;
    latestAccountPrefsRef.current = failed;
    setAccountPrefs(failed);
    void commitServerPrefs(failed);
  }, [commitServerPrefs]);

  const handleSelectTab = useCallback(
    (nextTab: SettingsTab) => {
      if (tab === 'account' && nextTab !== 'account') {
        flushPendingServerPrefs();
      }
      setTab(nextTab);
    },
    [tab, flushPendingServerPrefs],
  );

  const handleOpenTimelineLens = useCallback(() => {
    if (window.innerWidth <= 1180) {
      setMobileMenuOpen(true);
    }
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('solarium:open-timeline-lens'));
    }, 0);
  }, [setMobileMenuOpen]);

  const handleExportPrefs = () => {
    const json = exportPrefsJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'solarium-preferences.json';
    a.click();
    URL.revokeObjectURL(url);
    announce('Exported preferences JSON');
  };

  const handleImportPrefs = async (files: File[] | FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importPrefsJson(text);
      announce('Imported preferences');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Invalid preferences file');
    }
  };

  const authed = Boolean(client?.isAuthenticated);
  const tabs: Array<[SettingsTab, string]> = [
    ['preferences', 'Preferences'],
    ['notifications', 'Notifications'],
    ...(authed
      ? ([
          ['account', 'Account & Defaults'],
          ['filters', 'Filters'],
          ['moderation', 'Moderation'],
        ] as Array<[SettingsTab, string]>)
      : []),
    ['about', 'About & Diagnostics'],
  ];

  const serverOrigin =
    activeSession?.instance && activeSession.mode !== 'demo'
      ? `https://${activeSession.instance}`
      : null;

  return (
    <div>
      <header className="center-header">
        <div>
          <h1 className="center-header-title">Settings &amp; Accessibility</h1>
          <div className="center-header-subtitle">
            Personalize reading comfort, account defaults, filters, and safety
          </div>
        </div>
      </header>

      <OfflineBanner />

      <TabBar
        items={tabs.map(([id, label]) => ({ id, label }))}
        activeId={tab}
        onSelect={handleSelectTab}
        ariaLabel="Settings sections"
        idPrefix="settings"
      />

      <div
        id={`settings-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`settings-tab-${tab}`}
        style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 22 }}
      >
        {tab === 'preferences' && (
          <>
            {/* Appearance */}
            <section className="rail-section" style={{ marginTop: 0 }}>
              <h2 className="rail-section-title">
                <span>Appearance</span>
                <Palette size={14} aria-hidden="true" />
              </h2>

              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: '0.84rem', fontWeight: 600, marginBottom: 8 }}>Theme</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {THEME_OPTIONS.map(({ mode, label, icon: Icon }) => (
                    <button
                      key={mode}
                      type="button"
                      className={`btn btn-sm ${prefs.theme === mode ? 'btn-primary' : ''}`}
                      aria-pressed={prefs.theme === mode}
                      onClick={() => updatePrefs({ theme: mode })}
                    >
                      <Icon size={14} aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: '0.84rem', fontWeight: 600, marginBottom: 8 }}>Accent color</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(['terracotta', 'indigo', 'forest', 'plum', 'amber'] as AccentName[]).map((accent) => (
                    <button
                      key={accent}
                      type="button"
                      className={`btn btn-sm ${prefs.accent === accent ? 'btn-primary' : ''}`}
                      aria-pressed={prefs.accent === accent}
                      style={{ textTransform: 'capitalize' }}
                      onClick={() => updatePrefs({ accent })}
                    >
                      {accent}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '0.84rem', fontWeight: 600, marginBottom: 8 }}>Typography scale</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {(
                    [
                      ['sm', 'Compact'],
                      ['md', 'Standard'],
                      ['lg', 'Large / Comfortable'],
                    ] as Array<[FontScale, string]>
                  ).map(([scale, label]) => (
                    <button
                      key={scale}
                      type="button"
                      className={`btn btn-sm ${prefs.fontScale === scale ? 'btn-primary' : ''}`}
                      aria-pressed={prefs.fontScale === scale}
                      onClick={() => updatePrefs({ fontScale: scale })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Accessibility & Reading */}
            <section className="rail-section" style={{ marginTop: 0 }}>
              <h2 className="rail-section-title">
                <span>Accessibility &amp; Reading</span>
                <Accessibility size={14} aria-hidden="true" />
              </h2>

              <div className="toggle-row">
                <label htmlFor="pref-os-motion">Follow OS reduced-motion setting</label>
                <button
                  id="pref-os-motion"
                  type="button"
                  role="switch"
                  aria-checked={prefs.followSystemMotion}
                  className="switch-btn"
                  onClick={() => updatePrefs({ followSystemMotion: !prefs.followSystemMotion })}
                />
              </div>
              <div className="toggle-row">
                <label htmlFor="pref-motion">Always reduce motion and transitions</label>
                <button
                  id="pref-motion"
                  type="button"
                  role="switch"
                  aria-checked={prefs.reduceMotion}
                  className="switch-btn"
                  onClick={() => updatePrefs({ reduceMotion: !prefs.reduceMotion })}
                />
              </div>
              <div className="toggle-row">
                <label htmlFor="pref-keyboard-shortcuts">Enable single-character keyboard shortcuts</label>
                <button
                  id="pref-keyboard-shortcuts"
                  type="button"
                  role="switch"
                  aria-checked={prefs.enableKeyboardShortcuts}
                  className="switch-btn"
                  onClick={() => updatePrefs({ enableKeyboardShortcuts: !prefs.enableKeyboardShortcuts })}
                />
              </div>
              <div className="toggle-row">
                <label htmlFor="pref-alt">Remind me when images are missing ALT text</label>
                <button
                  id="pref-alt"
                  type="button"
                  role="switch"
                  aria-checked={prefs.requireAltReminder}
                  className="switch-btn"
                  onClick={() => updatePrefs({ requireAltReminder: !prefs.requireAltReminder })}
                />
              </div>
              <div className="toggle-row">
                <label htmlFor="pref-always-alt">Always show ALT text captions under media</label>
                <button
                  id="pref-always-alt"
                  type="button"
                  role="switch"
                  aria-checked={prefs.alwaysShowAltText}
                  className="switch-btn"
                  onClick={() => updatePrefs({ alwaysShowAltText: !prefs.alwaysShowAltText })}
                />
              </div>
              <div className="toggle-row">
                <label htmlFor="pref-cw">Automatically expand content warnings</label>
                <button
                  id="pref-cw"
                  type="button"
                  role="switch"
                  aria-checked={prefs.autoExpandCW}
                  className="switch-btn"
                  onClick={() => updatePrefs({ autoExpandCW: !prefs.autoExpandCW })}
                />
              </div>
              <div className="toggle-row">
                <label htmlFor="pref-autoplay-gifs">Autoplay animated GIFs</label>
                <button
                  id="pref-autoplay-gifs"
                  type="button"
                  role="switch"
                  aria-checked={prefs.autoplayGifs}
                  className="switch-btn"
                  onClick={() => updatePrefs({ autoplayGifs: !prefs.autoplayGifs })}
                />
              </div>
              <div className="toggle-row">
                <label htmlFor="pref-always-translate">Always offer Translate button (even for untagged posts)</label>
                <button
                  id="pref-always-translate"
                  type="button"
                  role="switch"
                  aria-checked={prefs.alwaysOfferTranslate}
                  className="switch-btn"
                  onClick={() => updatePrefs({ alwaysOfferTranslate: !prefs.alwaysOfferTranslate })}
                />
              </div>

              <div className="form-grid-2col" style={{ marginTop: 12 }}>
                <div>
                  <label htmlFor="pref-time-format" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
                    Timestamp format
                  </label>
                  <select
                    id="pref-time-format"
                    className="select"
                    value={prefs.timeFormat}
                    onChange={(e) => updatePrefs({ timeFormat: e.target.value as TimeFormatMode })}
                  >
                    <option value="relative">Relative (5m, 2h)</option>
                    <option value="24h">Absolute 24-hour</option>
                    <option value="12h">Absolute 12-hour</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="pref-translate-lang" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
                    Translation target language
                  </label>
                  <LanguagePicker
                    id="pref-translate-lang"
                    value={prefs.translationTargetLang}
                    onChange={(code) => updatePrefs({ translationTargetLang: code })}
                    allowAuto
                    autoLabel="Auto (account or browser)"
                    dialogLabel="Select translation target language"
                  />
                </div>
              </div>
            </section>

            {/* Timeline Behavior */}
            <section className="rail-section" style={{ marginTop: 0 }}>
              <div className="rail-section-title" style={{ alignItems: 'center' }}>
                <h2 style={{ margin: 0, fontSize: 'inherit', fontWeight: 'inherit', letterSpacing: 'inherit', textTransform: 'inherit' }}>
                  Timeline Behavior
                </h2>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ fontSize: '0.74rem', textTransform: 'none', letterSpacing: 0, color: 'var(--accent-text)' }}
                  onClick={handleOpenTimelineLens}
                >
                  <SlidersHorizontal size={13} aria-hidden="true" />
                  <span>Open Timeline Lens</span>
                </button>
              </div>

              <div className="toggle-row">
                <label htmlFor="pref-infinite-scroll">Infinite scroll on timelines</label>
                <button
                  id="pref-infinite-scroll"
                  type="button"
                  role="switch"
                  aria-checked={prefs.infiniteScroll}
                  className="switch-btn"
                  onClick={() => updatePrefs({ infiniteScroll: !prefs.infiniteScroll })}
                />
              </div>
              <div className="toggle-row">
                <label htmlFor="pref-streaming">Live timeline &amp; notification streaming</label>
                <button
                  id="pref-streaming"
                  type="button"
                  role="switch"
                  aria-checked={prefs.streamingEnabled}
                  className="switch-btn"
                  onClick={() => updatePrefs({ streamingEnabled: !prefs.streamingEnabled })}
                />
              </div>
              <div className="toggle-row">
                <label htmlFor="pref-confirm-boost">Confirm before boosting a post</label>
                <button
                  id="pref-confirm-boost"
                  type="button"
                  role="switch"
                  aria-checked={prefs.confirmBeforeBoost}
                  className="switch-btn"
                  onClick={() => updatePrefs({ confirmBeforeBoost: !prefs.confirmBeforeBoost })}
                />
              </div>
              <div className="toggle-row">
                <div className="toggle-row-label">
                  <label htmlFor="pref-catchup-enabled">Enable Catch-up digest</label>
                  <span id="pref-catchup-enabled-note" className="toggle-row-note">
                    Turn off to hide Catch-up from navigation and Home, disable /catchup, and clear saved snapshots.
                  </span>
                </div>
                <button
                  id="pref-catchup-enabled"
                  type="button"
                  role="switch"
                  aria-checked={prefs.catchupEnabled}
                  aria-describedby="pref-catchup-enabled-note"
                  className="switch-btn"
                  onClick={() => updatePrefs({ catchupEnabled: !prefs.catchupEnabled })}
                />
              </div>
              <div className="toggle-row">
                <div className="toggle-row-label">
                  <label htmlFor="pref-home-marker-enabled">Track unread Home posts since last visit</label>
                  <span id="pref-home-marker-enabled-note" className="toggle-row-note">
                    Show the “unread posts since your last visit” banner, unread divider, and synced Home reading position.
                  </span>
                </div>
                <button
                  id="pref-home-marker-enabled"
                  type="button"
                  role="switch"
                  aria-checked={prefs.homeMarkerEnabled}
                  aria-describedby="pref-home-marker-enabled-note"
                  className="switch-btn"
                  onClick={() => updatePrefs({ homeMarkerEnabled: !prefs.homeMarkerEnabled })}
                />
              </div>

              <div className="form-grid-2col" style={{ marginTop: 12 }}>
                <div>
                  <label htmlFor="pref-boost-vis" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
                    Default boost visibility
                  </label>
                  <select
                    id="pref-boost-vis"
                    className="select"
                    value={prefs.defaultBoostVisibility}
                    onChange={(e) => updatePrefs({ defaultBoostVisibility: e.target.value as Visibility })}
                  >
                    {BOOST_VISIBILITY_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="pref-new-posts" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
                    New streamed posts
                  </label>
                  <select
                    id="pref-new-posts"
                    className="select"
                    value={prefs.newPostsBehavior}
                    onChange={(e) => updatePrefs({ newPostsBehavior: e.target.value as NewPostsBehavior })}
                  >
                    <option value="bar">Show “New posts” bar</option>
                    <option value="auto">Insert automatically</option>
                  </select>
                </div>
              </div>
            </section>

            {/* Music listening status (collapsible; collapsed by default when disabled) */}
            <section className="rail-section is-collapsible" style={{ marginTop: 0 }}>
              <button
                type="button"
                className="rail-collapse-btn"
                aria-expanded={fediScrobbleOpen}
                aria-controls="settings-fediscrobble-body"
                onClick={() => setFediScrobbleOpen((open) => !open)}
              >
                <span className="rail-collapse-label">
                  <Music size={14} aria-hidden="true" />
                  <span>Music listening status</span>
                </span>
                <span className="rail-collapse-meta">
                  <span className={`rail-count-pill ${prefs.fediscrobbleEnabled ? 'is-on' : ''}`}>
                    {prefs.fediscrobbleEnabled ? 'On' : 'Off'}
                  </span>
                  {fediScrobbleOpen ? (
                    <ChevronDown size={14} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={14} aria-hidden="true" />
                  )}
                </span>
              </button>

              {fediScrobbleOpen && (
                <div id="settings-fediscrobble-body" className="rail-collapse-body" style={{ paddingTop: 12 }}>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0 0 12px', lineHeight: 1.45 }}>
                    Shows what people were listening to when they posted, plus live Now Playing on profiles, using
                    music tracker links on their profile. Requests go directly to each author’s linked music server
                    and are never sent for direct messages.
                  </p>

                  <div className="toggle-row">
                    <label htmlFor="pref-fediscrobble-enabled">Show music listening status</label>
                    <button
                      id="pref-fediscrobble-enabled"
                      type="button"
                      role="switch"
                      aria-checked={prefs.fediscrobbleEnabled}
                      className="switch-btn"
                      onClick={() => updatePrefs({ fediscrobbleEnabled: !prefs.fediscrobbleEnabled })}
                    />
                  </div>

                  {prefs.fediscrobbleEnabled && (
                    <>
                      <div className="toggle-row">
                        <label htmlFor="pref-fediscrobble-posts">Show music status on posts</label>
                        <button
                          id="pref-fediscrobble-posts"
                          type="button"
                          role="switch"
                          aria-checked={prefs.fediscrobbleShowOnPosts}
                          className="switch-btn"
                          onClick={() => updatePrefs({ fediscrobbleShowOnPosts: !prefs.fediscrobbleShowOnPosts })}
                        />
                      </div>

                      {prefs.fediscrobbleShowOnPosts && (
                        <div className="toggle-row">
                          <label htmlFor="pref-fediscrobble-original-only">
                            Only show on new posts (hide on replies and quote posts)
                          </label>
                          <button
                            id="pref-fediscrobble-original-only"
                            type="button"
                            role="switch"
                            aria-checked={prefs.fediscrobbleOriginalPostsOnly}
                            className="switch-btn"
                            onClick={() =>
                              updatePrefs({ fediscrobbleOriginalPostsOnly: !prefs.fediscrobbleOriginalPostsOnly })
                            }
                          />
                        </div>
                      )}

                      <div className="toggle-row">
                        <label htmlFor="pref-fediscrobble-profiles">Show live “Listening now” on profiles</label>
                        <button
                          id="pref-fediscrobble-profiles"
                          type="button"
                          role="switch"
                          aria-checked={prefs.fediscrobbleShowOnProfiles}
                          className="switch-btn"
                          onClick={() =>
                            updatePrefs({ fediscrobbleShowOnProfiles: !prefs.fediscrobbleShowOnProfiles })
                          }
                        />
                      </div>

                      <div className="toggle-row">
                        <label htmlFor="pref-fediscrobble-artwork">Show album cover artwork</label>
                        <button
                          id="pref-fediscrobble-artwork"
                          type="button"
                          role="switch"
                          aria-checked={prefs.fediscrobbleShowArtwork}
                          className="switch-btn"
                          onClick={() => updatePrefs({ fediscrobbleShowArtwork: !prefs.fediscrobbleShowArtwork })}
                        />
                      </div>

                      <div className="toggle-row">
                        <label htmlFor="pref-fediscrobble-following-only">
                          Only show for accounts I follow (and myself)
                        </label>
                        <button
                          id="pref-fediscrobble-following-only"
                          type="button"
                          role="switch"
                          aria-checked={prefs.fediscrobbleFollowingOnly}
                          className="switch-btn"
                          onClick={() =>
                            updatePrefs({ fediscrobbleFollowingOnly: !prefs.fediscrobbleFollowingOnly })
                          }
                        />
                      </div>

                      <div className="toggle-row">
                        <label htmlFor="pref-fediscrobble-verified-only">
                          Only trust verified profile links
                        </label>
                        <button
                          id="pref-fediscrobble-verified-only"
                          type="button"
                          role="switch"
                          aria-checked={prefs.fediscrobbleRequireVerified}
                          className="switch-btn"
                          onClick={() =>
                            updatePrefs({ fediscrobbleRequireVerified: !prefs.fediscrobbleRequireVerified })
                          }
                        />
                      </div>
                    </>
                  )}
                </div>
              )}
            </section>

            {/* Per-Server Overrides & Backup */}
            <section className="rail-section" style={{ marginTop: 0 }}>
              <h2 className="rail-section-title">
                <span>Settings Backup &amp; Per-Server Options</span>
                <Sliders size={14} aria-hidden="true" />
              </h2>
              {activeSession?.instance && (
                <div className="toggle-row" style={{ marginBottom: 12 }}>
                  <label htmlFor="pref-server-override">
                    Use separate preference overrides for <strong>{activeSession.instance}</strong>
                  </label>
                  <button
                    id="pref-server-override"
                    type="button"
                    role="switch"
                    aria-checked={hasServerPrefOverride}
                    className="switch-btn"
                    onClick={() => {
                      const next = !hasServerPrefOverride;
                      setServerPrefOverrideEnabled(next);
                      announce(
                        next
                          ? `Enabled per-server preferences for ${activeSession.instance}`
                          : `Reverted ${activeSession.instance} to global preferences`,
                      );
                    }}
                  />
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-sm" onClick={handleExportPrefs}>
                  <Download size={14} aria-hidden="true" />
                  Export settings
                </button>
                <FileUploadButton
                  className="btn btn-sm"
                  accept="application/json,.json"
                  onFilesSelected={(files) => void handleImportPrefs(files)}
                >
                  <Upload size={14} aria-hidden="true" />
                  Import settings
                </FileUploadButton>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ color: 'var(--danger-color)', marginLeft: 'auto' }}
                  onClick={async () => {
                    const confirmed = await confirm({
                      title: 'Reset all preferences?',
                      description: 'All Solarium appearance, timeline, and accessibility preferences will be restored to their defaults.',
                      confirmLabel: 'Reset preferences',
                      tone: 'danger',
                    });
                    if (!confirmed) return;
                    resetPrefs();
                    announce('Preferences reset to defaults');
                  }}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  Reset defaults
                </button>
              </div>
            </section>
          </>
        )}

        {tab === 'notifications' && (
          <>
            {authed && <SettingsPushPanel />}

            {/* Notifications & Muting Defaults */}
            <section className="rail-section" style={{ marginTop: 0 }}>
              <h2 className="rail-section-title">
                <span>Notifications &amp; Muting Defaults</span>
                <Bell size={14} aria-hidden="true" />
              </h2>
              <div className="form-grid-2col" style={{ marginBottom: 10 }}>
                <div>
                  <label htmlFor="pref-notif-tab" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
                    Default Notifications tab
                  </label>
                  <select
                    id="pref-notif-tab"
                    className="select"
                    value={prefs.defaultNotifTab}
                    onChange={(e) => updatePrefs({ defaultNotifTab: e.target.value as DefaultNotifTab })}
                  >
                    <option value="all">All</option>
                    <option value="mentions">Mentions</option>
                    <option value="quotes">Quotes</option>
                    <option value="requests">Requests</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="pref-mute-dur" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 4 }}>
                    Default mute duration
                  </label>
                  <select
                    id="pref-mute-dur"
                    className="select"
                    value={prefs.defaultMuteDuration}
                    onChange={(e) => updatePrefs({ defaultMuteDuration: Number(e.target.value) })}
                  >
                    <option value={0}>Indefinitely</option>
                    <option value={1800}>30 minutes</option>
                    <option value={3600}>1 hour</option>
                    <option value={21600}>6 hours</option>
                    <option value={86400}>24 hours</option>
                    <option value={604800}>7 days</option>
                  </select>
                </div>
              </div>
              <div className="toggle-row">
                <label htmlFor="pref-mute-notifs">Mute notifications from muted accounts by default</label>
                <button
                  id="pref-mute-notifs"
                  type="button"
                  role="switch"
                  aria-checked={prefs.defaultMuteNotifications}
                  className="switch-btn"
                  onClick={() => updatePrefs({ defaultMuteNotifications: !prefs.defaultMuteNotifications })}
                />
              </div>
            </section>
          </>
        )}

        {tab === 'account' && authed && (
          <>
            {/* Quick Profile & Scheduled Shortcuts */}
            <section className="rail-section" style={{ marginTop: 0 }}>
              <h2 className="rail-section-title">
                <span>Profile &amp; Queue</span>
                <UserCog size={14} aria-hidden="true" />
              </h2>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setEditProfileOpen(true)}
                >
                  <UserCog size={14} aria-hidden="true" />
                  Edit profile &amp; fields
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setScheduledModalOpen(true)}
                >
                  <CalendarClock size={14} aria-hidden="true" />
                  Manage scheduled posts
                </button>
                <SettingsDraftsButton />
              </div>
            </section>

            {/* Server-Synced Account & Posting Defaults (auto-saved immediately) */}
            <section
              className="rail-section"
              style={{ marginTop: 0, display: 'flex', flexDirection: 'column', gap: 12 }}
              aria-label="Posting and account controls"
            >
              <div className="rail-section-title" style={{ marginBottom: 0 }}>
                <h2 style={{ margin: 0, fontSize: 'inherit', fontWeight: 'inherit', letterSpacing: 'inherit', textTransform: 'inherit' }}>
                  Posting &amp; Account Controls
                </h2>
                <span
                  className={`settings-sync-status ${syncStatus === 'error' ? 'is-error' : ''}`}
                  role="status"
                  aria-live="polite"
                >
                  {syncStatus === 'saving' ? (
                    <>
                      <Loader2 size={13} className="spin-icon" aria-hidden="true" />
                      <span>Saving…</span>
                    </>
                  ) : syncStatus === 'error' ? (
                    <>
                      <AlertCircle size={13} aria-hidden="true" />
                      <span>Save failed</span>
                    </>
                  ) : (
                    <>
                      <Check size={13} aria-hidden="true" />
                      <span>All changes saved</span>
                    </>
                  )}
                </span>
              </div>

              {syncStatus === 'error' && syncError && (
                <div className="settings-sync-error" role="alert">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <AlertCircle size={15} style={{ flexShrink: 0 }} aria-hidden="true" />
                    <span>Couldn’t save changes: {syncError}</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={handleRetryServerPrefs}
                  >
                    Retry
                  </button>
                </div>
              )}

              <div className="form-grid-2col">
                <div>
                  <label htmlFor="set-default-privacy" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>
                    Default post privacy
                  </label>
                  <select
                    id="set-default-privacy"
                    className="select"
                    value={accountPrefs.defaultPrivacy}
                    onChange={(e) =>
                      scheduleServerPrefsSave({ defaultPrivacy: e.target.value as Visibility })
                    }
                  >
                    {VISIBILITY_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="set-default-lang" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>
                    Default post language
                  </label>
                  <LanguagePicker
                    id="set-default-lang"
                    value={accountPrefs.defaultLanguage}
                    onChange={(code) => scheduleServerPrefsSave({ defaultLanguage: code }, 0)}
                    allowAuto
                    autoLabel="Auto (account or browser)"
                    dialogLabel="Select default post language"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="set-quote-policy" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>
                  Default Quote Post approval policy
                </label>
                <select
                  id="set-quote-policy"
                  className="select"
                  value={accountPrefs.quotePolicy}
                  onChange={(e) =>
                    scheduleServerPrefsSave({ quotePolicy: e.target.value as QuoteApprovalPolicy })
                  }
                >
                  <option value="public">Anyone can quote my public posts</option>
                  <option value="followers">Only followers can quote</option>
                  <option value="nobody">No one can quote</option>
                </select>
              </div>

              <div className="toggle-row">
                <label htmlFor="set-sensitive">Always mark media as sensitive</label>
                <button
                  id="set-sensitive"
                  type="button"
                  role="switch"
                  aria-checked={accountPrefs.defaultSensitive}
                  className="switch-btn"
                  onClick={() =>
                    scheduleServerPrefsSave({ defaultSensitive: !accountPrefs.defaultSensitive })
                  }
                />
              </div>
              <div className="toggle-row">
                <label htmlFor="set-locked">Require follow approvals (locked account)</label>
                <button
                  id="set-locked"
                  type="button"
                  role="switch"
                  aria-checked={accountPrefs.locked}
                  className="switch-btn"
                  onClick={() => scheduleServerPrefsSave({ locked: !accountPrefs.locked })}
                />
              </div>
              <div className="toggle-row">
                <label htmlFor="set-discoverable">List account in server profile directory</label>
                <button
                  id="set-discoverable"
                  type="button"
                  role="switch"
                  aria-checked={accountPrefs.discoverable}
                  className="switch-btn"
                  onClick={() =>
                    scheduleServerPrefsSave({ discoverable: !accountPrefs.discoverable })
                  }
                />
              </div>
              <div className="toggle-row">
                <label htmlFor="set-indexable">Allow search engines to index public posts</label>
                <button
                  id="set-indexable"
                  type="button"
                  role="switch"
                  aria-checked={accountPrefs.indexable}
                  className="switch-btn"
                  onClick={() => scheduleServerPrefsSave({ indexable: !accountPrefs.indexable })}
                />
              </div>
              {capabilities.collections && (
                <div className="toggle-row">
                  <label htmlFor="set-hide-collections">Hide collections from profile</label>
                  <button
                    id="set-hide-collections"
                    type="button"
                    role="switch"
                    aria-checked={accountPrefs.hideCollections}
                    className="switch-btn"
                    onClick={() =>
                      scheduleServerPrefsSave({ hideCollections: !accountPrefs.hideCollections })
                    }
                  />
                </div>
              )}
            </section>

            {serverOrigin && (
              <section className="rail-section" style={{ marginTop: 0 }}>
                <h2 className="rail-section-title">
                  <span>Server-Hosted Account Pages</span>
                  <ExternalLink size={14} aria-hidden="true" />
                </h2>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {[
                    ['/oauth/authorized_applications', 'Authorized apps'],
                    ['/settings/export', 'Export data'],
                    ['/settings/import', 'Import lists & follows'],
                    ['/settings/delete', 'Delete account'],
                  ].map(([path, label]) => (
                    <a
                      key={path}
                      href={`${serverOrigin}${path}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-sm"
                    >
                      {label}
                      <ExternalLink size={12} aria-hidden="true" />
                    </a>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {tab === 'filters' && authed && <SettingsFiltersPanel />}
        {tab === 'moderation' && authed && <SettingsModerationPanel />}

        {tab === 'about' && (
          <>
            {/* Connected Server & Diagnostics */}
            <section className="rail-section" style={{ marginTop: 0 }} aria-label="Connected server diagnostics">
              <h2 className="rail-section-title">
                <span>Connected Server</span>
                <Server size={14} aria-hidden="true" />
              </h2>
              <dl className="diag-list">
                <div className="diag-row">
                  <dt>Server</dt>
                  <dd>{instanceInfo?.domain || activeSession?.instance || 'Not connected'}</dd>
                </div>
                <div className="diag-row">
                  <dt>Mastodon version</dt>
                  <dd>{capabilities.serverVersion}</dd>
                </div>
                <div className="diag-row">
                  <dt>API version</dt>
                  <dd>API v{capabilities.apiVersion}</dd>
                </div>
              </dl>

              <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 6 }}>Server capabilities</div>
                <div className="capability-grid" style={{ marginTop: 0 }}>
                  {(
                    [
                      ['Mastodon 5.0 (API v12)', capabilities.isMastodon5],
                      ['Quote Posts', capabilities.quoteAuthoring],
                      ['Collections', capabilities.collections],
                      ['Grouped Notifications', capabilities.groupedNotifications],
                      ['Account State', capabilities.accountState],
                      ['Translation', capabilities.translation],
                    ] as Array<[string, boolean]>
                  ).map(([label, supported]) => (
                    <span
                      key={label}
                      className={`cap-chip ${supported ? 'is-on' : ''}`}
                      title={`${label}: ${supported ? 'Supported' : 'Not supported'}`}
                    >
                      {label}
                      <span className="sr-only">{supported ? ' (supported)' : ' (not supported)'}</span>
                    </span>
                  ))}
                </div>
              </div>
            </section>

            {/* About Solarium & Build Info */}
            <section className="rail-section" style={{ marginTop: 0 }} aria-label="About Solarium">
              <h2 className="rail-section-title">
                <span>About Solarium</span>
                <Sun size={14} aria-hidden="true" />
              </h2>
              <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', margin: '0 0 14px', lineHeight: 1.5 }}>
                Solarium is an open-source web client for Mastodon and the Fediverse, released under the MIT license.
              </p>

              <dl className="diag-list">
                <div className="diag-row">
                  <dt>Build commit</dt>
                  <dd>
                    <span className="rail-about-commit">
                      <GitCommitHorizontal size={13} aria-hidden="true" />
                      {getCommitUrl() ? (
                        <a
                          href={getCommitUrl()!}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`View commit ${APP_COMMIT} on GitHub`}
                        >
                          <code>{APP_COMMIT}</code>
                        </a>
                      ) : (
                        <code>{APP_COMMIT}</code>
                      )}
                    </span>
                  </dd>
                </div>
              </dl>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
                <a
                  href={GITHUB_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-sm"
                >
                  <Info size={13} aria-hidden="true" />
                  GitHub repository
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
                <a
                  href={`${GITHUB_REPO_URL}/issues`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-sm"
                >
                  Report an issue
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
};
