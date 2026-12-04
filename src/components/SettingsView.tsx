import React, { useEffect, useState } from 'react';
import { Accessibility, Palette, Save, ShieldCheck } from 'lucide-react';
import type { QuoteApprovalPolicy } from '../api/types';
import { useApp, type AccentName, type FontScale, type ThemeMode } from '../state/AppContext';

export const SettingsView: React.FC = () => {
  const { client, currentAccount, capabilities, prefs, updatePrefs, refreshSidebarData, announce } = useApp();

  const [quotePolicy, setQuotePolicy] = useState<QuoteApprovalPolicy>(
    currentAccount?.source?.quote_policy ?? 'public',
  );
  const [spoilerField, setSpoilerField] = useState(currentAccount?.source?.spoiler_field ?? '');
  const [allowRelays, setAllowRelays] = useState(currentAccount?.source?.allow_relays ?? true);
  const [saving, setSaving] = useState(false);

  // Re-sync when credentials finish loading or the active account changes
  useEffect(() => {
    setQuotePolicy(currentAccount?.source?.quote_policy ?? 'public');
    setSpoilerField(currentAccount?.source?.spoiler_field ?? '');
    setAllowRelays(currentAccount?.source?.allow_relays ?? true);
  }, [
    currentAccount?.id,
    currentAccount?.source?.quote_policy,
    currentAccount?.source?.spoiler_field,
    currentAccount?.source?.allow_relays,
  ]);

  const handleSaveServerPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client?.isAuthenticated) return;
    setSaving(true);
    try {
      await client.updateCredentials({
        source: {
          quote_policy: quotePolicy,
          spoiler_field: capabilities.isMastodon5 ? spoilerField : undefined,
          allow_relays: capabilities.relayControls ? allowRelays : undefined,
        },
      });
      await refreshSidebarData();
      announce('Saved Mastodon 5.0 account preferences');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to save server preferences');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <header className="center-header">
        <div>
          <h1 className="center-header-title">Settings &amp; Accessibility</h1>
          <div className="center-header-subtitle">Personalize reading comfort, themes, and Mastodon 5.0 controls</div>
        </div>
      </header>

      <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 22 }}>
        {/* Appearance */}
        <section className="rail-section" style={{ marginTop: 0 }}>
          <h2 className="rail-section-title">
            <span>Appearance</span>
            <Palette size={14} aria-hidden="true" />
          </h2>

          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: '0.84rem', fontWeight: 600, marginBottom: 8 }}>Theme</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(
                [
                  ['dark', 'Deep Ink Dark'],
                  ['light', 'Warm Paper Light'],
                  ['high-contrast', 'High Contrast (AAA)'],
                  ['system', 'Match System'],
                ] as Array<[ThemeMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={`btn btn-sm ${prefs.theme === mode ? 'btn-primary' : ''}`}
                  aria-pressed={prefs.theme === mode}
                  onClick={() => updatePrefs({ theme: mode })}
                >
                  {label}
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

        {/* Accessibility */}
        <section className="rail-section" style={{ marginTop: 0 }}>
          <h2 className="rail-section-title">
            <span>Accessibility &amp; Reading Comfort</span>
            <Accessibility size={14} aria-hidden="true" />
          </h2>

          <div className="toggle-row">
            <label htmlFor="pref-motion">Reduce motion and transitions</label>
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
        </section>

        {/* Mastodon 5.0 Account Controls */}
        {client?.isAuthenticated && (
          <form onSubmit={handleSaveServerPrefs} className="rail-section" style={{ marginTop: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 className="rail-section-title">
              <span>Mastodon 5.0 Account Controls (API v{capabilities.apiVersion})</span>
              <ShieldCheck size={14} aria-hidden="true" />
            </h2>

            <div>
              <label htmlFor="set-quote-policy" style={{ display: 'block', fontSize: '0.84rem', fontWeight: 600, marginBottom: 4 }}>
                Default Quote Post approval policy (FEP-044f)
              </label>
              <select
                id="set-quote-policy"
                className="select"
                value={quotePolicy}
                onChange={(e) => setQuotePolicy(e.target.value as QuoteApprovalPolicy)}
              >
                <option value="public">Anyone can quote my public posts</option>
                <option value="followers">Only followers can quote</option>
                <option value="nobody">No one can quote</option>
              </select>
            </div>

            {capabilities.isMastodon5 && (
              <div>
                <label htmlFor="set-spoiler-field" style={{ display: 'block', fontSize: '0.84rem', fontWeight: 600, marginBottom: 4 }}>
                  Default profile content-warning field (<code>source[spoiler_field]</code>)
                </label>
                <input
                  id="set-spoiler-field"
                  type="text"
                  className="input"
                  placeholder="Optional default spoiler/CW label"
                  value={spoilerField}
                  onChange={(e) => setSpoilerField(e.target.value)}
                />
              </div>
            )}

            {capabilities.relayControls && (
              <div className="toggle-row">
                <label htmlFor="set-relays">Allow sharing public posts with server relays (Mastodon 5.0)</label>
                <button
                  id="set-relays"
                  type="button"
                  role="switch"
                  aria-checked={allowRelays}
                  className="switch-btn"
                  onClick={() => setAllowRelays((v) => !v)}
                />
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
                <Save size={14} aria-hidden="true" />
                {saving ? 'Saving…' : 'Save server preferences'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
