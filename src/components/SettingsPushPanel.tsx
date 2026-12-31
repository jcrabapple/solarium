import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BellRing, CheckCircle2, RotateCcw, Send, ShieldAlert } from 'lucide-react';
import type { PushAlertType, PushPolicy, WebPushSubscription } from '../api/types';
import { useAppActions, useAppSession } from '../state/AppContext';
import {
  DEFAULT_PUSH_ALERTS,
  getBrowserNotificationPermission,
  getExistingBrowserPushSubscription,
  isBrowserPushSupported,
  mergePushAlerts,
  PUSH_ALERT_DEFINITIONS,
  showLocalTestNotification,
  subscribeBrowserPush,
  unsubscribeBrowserPush,
} from '../utils/push';

export const SettingsPushPanel: React.FC = () => {
  const { client, capabilities, currentAccount } = useAppSession();
  const { announce } = useAppActions();

  const [subscription, setSubscription] = useState<WebPushSubscription | null>(null);
  const [alerts, setAlerts] = useState<Record<PushAlertType, boolean>>({ ...DEFAULT_PUSH_ALERTS });
  const [policy, setPolicy] = useState<PushPolicy>('all');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [browserHasSub, setBrowserHasSub] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotificationPermission(),
  );

  const isDemo = client?.mode === 'demo';
  const pushSupported = isDemo || isBrowserPushSupported();
  const vapidKey = capabilities.vapidPublicKey;

  const load = useCallback(async () => {
    if (!client?.isAuthenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [sub, browserSub] = await Promise.all([
        client.getPushSubscription().catch(() => null),
        isDemo ? Promise.resolve(null) : getExistingBrowserPushSubscription().catch(() => null),
      ]);
      setSubscription(sub);
      setBrowserHasSub(Boolean(browserSub));
      if (sub) {
        setAlerts(mergePushAlerts(sub.alerts));
        setPolicy(sub.policy ?? 'all');
      } else {
        setAlerts({ ...DEFAULT_PUSH_ALERTS });
        setPolicy('all');
      }
      setPermission(getBrowserNotificationPermission());
    } finally {
      setLoading(false);
    }
  }, [client, isDemo]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!client?.isAuthenticated) return null;

  const pushEnabled = Boolean(subscription);

  const handleToggleMaster = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (pushEnabled) {
        await client.deletePushSubscription();
        if (!isDemo) {
          await unsubscribeBrowserPush().catch(() => {});
        }
        setSubscription(null);
        setBrowserHasSub(false);
        announce('Browser push notifications disabled');
      } else {
        let subPayload: { endpoint: string; keys: { p256dh: string; auth: string } };
        if (isDemo) {
          subPayload = {
            endpoint: 'https://push.solarium.demo/subscriptions/demo-browser',
            keys: { p256dh: 'DEMO_P256DH', auth: 'DEMO_AUTH' },
          };
        } else {
          if (!vapidKey) {
            throw new Error('Your server does not currently support browser notifications.');
          }
          subPayload = await subscribeBrowserPush(vapidKey);
        }
        const created = await client.createPushSubscription({
          subscription: {
            endpoint: subPayload.endpoint,
            standard: true,
            keys: subPayload.keys,
          },
          data: {
            policy,
            alerts,
          },
        });
        setSubscription(created);
        setAlerts(mergePushAlerts(created.alerts));
        setPolicy(created.policy ?? policy);
        setBrowserHasSub(!isDemo);
        setPermission(getBrowserNotificationPermission());
        announce('Browser push notifications enabled');
      }
    } catch (err) {
      setPermission(getBrowserNotificationPermission());
      announce(err instanceof Error ? err.message : 'Could not update push subscription');
    } finally {
      setBusy(false);
    }
  };

  const persistUpdate = async (
    nextAlerts: Record<PushAlertType, boolean>,
    nextPolicy: PushPolicy,
    prevAlerts: Record<PushAlertType, boolean>,
    prevPolicy: PushPolicy,
  ) => {
    if (!pushEnabled) return;
    setBusy(true);
    try {
      const updated = await client.updatePushSubscription({
        data: {
          policy: nextPolicy,
          alerts: nextAlerts,
        },
      });
      setSubscription(updated);
      setAlerts(mergePushAlerts(updated.alerts));
      setPolicy(updated.policy ?? nextPolicy);
    } catch (err) {
      setAlerts(prevAlerts);
      setPolicy(prevPolicy);
      announce(err instanceof Error ? err.message : 'Failed to update push preferences');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAlert = (type: PushAlertType) => {
    if (!pushEnabled || busy) return;
    const prevAlerts = alerts;
    const nextAlerts = { ...alerts, [type]: !alerts[type] };
    setAlerts(nextAlerts);
    void persistUpdate(nextAlerts, policy, prevAlerts, policy);
  };

  const handleChangePolicy = (nextPolicy: PushPolicy) => {
    if (!pushEnabled || busy) return;
    const prevPolicy = policy;
    setPolicy(nextPolicy);
    void persistUpdate(alerts, nextPolicy, alerts, prevPolicy);
  };

  const handleBulkAlerts = (mode: 'all' | 'none' | 'recommended') => {
    if (!pushEnabled || busy) return;
    const prevAlerts = alerts;
    let nextAlerts: Record<PushAlertType, boolean>;
    if (mode === 'recommended') {
      nextAlerts = { ...DEFAULT_PUSH_ALERTS };
    } else {
      nextAlerts = { ...alerts };
      for (const def of PUSH_ALERT_DEFINITIONS) {
        if (def.group === 'admin' && mode === 'all' && !currentAccount?.role) continue;
        nextAlerts[def.type] = mode === 'all';
      }
    }
    setAlerts(nextAlerts);
    void persistUpdate(nextAlerts, policy, prevAlerts, policy);
  };

  const handleTestNotification = async () => {
    try {
      if (isDemo && !isBrowserPushSupported()) {
        announce('Demo push notification delivered');
        return;
      }
      await showLocalTestNotification(
        'Solarium Test Notification',
        `Browser push notifications are working for @${currentAccount?.acct ?? 'your account'}.`,
      );
      announce('Sent test browser notification');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not show browser notification');
    }
  };

  const activityDefs = PUSH_ALERT_DEFINITIONS.filter((d) => d.group === 'activity');
  const systemDefs = PUSH_ALERT_DEFINITIONS.filter((d) => d.group === 'system');
  const adminDefs = PUSH_ALERT_DEFINITIONS.filter((d) => d.group === 'admin');
  const enabledCount = Object.values(alerts).filter(Boolean).length;

  return (
    <section className="rail-section" style={{ marginTop: 0 }}>
      <h2 className="rail-section-title">
        <span>Browser Push Notifications</span>
        <BellRing size={14} aria-hidden="true" />
      </h2>

      {loading ? (
        <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
          Checking push subscription status…
        </div>
      ) : (
        <>
          {!isDemo && !pushSupported && (
            <div className="state-banner" style={{ margin: '0 0 12px' }} role="alert">
              <AlertTriangle size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>
                Browser notifications are not available here. Try opening Solarium over a secure (HTTPS) connection in a supported browser.
              </span>
            </div>
          )}

          {!isDemo && pushSupported && !vapidKey && (
            <div className="state-banner" style={{ margin: '0 0 12px' }} role="alert">
              <AlertTriangle size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>
                Your server has not enabled browser notifications yet. You can still check notifications directly inside Solarium.
              </span>
            </div>
          )}

          {!isDemo && permission === 'denied' && (
            <div className="state-banner" style={{ margin: '0 0 12px' }} role="alert">
              <ShieldAlert size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>
                Notifications are blocked in your browser settings for this site. Allow notifications in browser permissions, then enable below.
              </span>
            </div>
          )}

          <div className="toggle-row" style={{ marginBottom: pushEnabled ? 10 : 0 }}>
            <div>
              <label htmlFor="push-master-toggle" style={{ fontWeight: 700, display: 'block' }}>
                Enable browser push notifications
              </label>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {pushEnabled
                  ? `Active (${enabledCount} alert types enabled)`
                  : 'Receive desktop or mobile alerts even when Solarium is in the background'}
              </div>
            </div>
            <button
              id="push-master-toggle"
              type="button"
              role="switch"
              aria-checked={pushEnabled}
              disabled={busy || (!pushEnabled && (!pushSupported || (!isDemo && !vapidKey)))}
              className="switch-btn"
              onClick={() => void handleToggleMaster()}
            />
          </div>

          {pushEnabled && (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-surface-elevated)',
                  border: '1px solid var(--border-subtle)',
                  marginBottom: 14,
                  fontSize: '0.8rem',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--boost-color)', fontWeight: 600 }}>
                  <CheckCircle2 size={14} aria-hidden="true" />
                  {isDemo
                    ? 'Subscribed (Demo mode)'
                    : browserHasSub
                      ? 'Subscribed on this browser'
                      : 'Server subscription active'}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void handleTestNotification()}
                >
                  <Send size={13} aria-hidden="true" />
                  Send test alert
                </button>
              </div>

              <div style={{ marginBottom: 16 }}>
                <label
                  htmlFor="push-policy-select"
                  style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}
                >
                  Who can send push notifications
                </label>
                <select
                  id="push-policy-select"
                  className="select"
                  disabled={busy}
                  value={policy}
                  onChange={(e) => handleChangePolicy(e.target.value as PushPolicy)}
                >
                  <option value="all">Anyone</option>
                  <option value="followed">Only people I follow</option>
                  <option value="follower">Only my followers</option>
                  <option value="none">No one (pause push alerts)</option>
                </select>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                  marginBottom: 10,
                }}
              >
                <span style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                  Notification types to push
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => handleBulkAlerts('all')}
                  >
                    All on
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => handleBulkAlerts('none')}
                  >
                    All off
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => handleBulkAlerts('recommended')}
                  >
                    <RotateCcw size={12} aria-hidden="true" />
                    Recommended
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div>
                  <div style={{ fontSize: '0.76rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)', marginBottom: 4 }}>
                    Activity &amp; Conversations
                  </div>
                  {activityDefs.map((def) => (
                    <div key={def.type} className="toggle-row">
                      <div style={{ paddingRight: 10 }}>
                        <label htmlFor={`push-alert-${def.type}`} style={{ fontWeight: 600, display: 'block' }}>
                          {def.label}
                        </label>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          {def.description}
                        </div>
                      </div>
                      <button
                        id={`push-alert-${def.type}`}
                        type="button"
                        role="switch"
                        aria-checked={Boolean(alerts[def.type])}
                        disabled={busy}
                        className="switch-btn"
                        onClick={() => handleToggleAlert(def.type)}
                      />
                    </div>
                  ))}
                </div>

                <div>
                  <div style={{ fontSize: '0.76rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)', marginBottom: 4 }}>
                    Collections &amp; Server Notices
                  </div>
                  {systemDefs.map((def) => (
                    <div key={def.type} className="toggle-row">
                      <div style={{ paddingRight: 10 }}>
                        <label htmlFor={`push-alert-${def.type}`} style={{ fontWeight: 600, display: 'block' }}>
                          {def.label}
                        </label>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          {def.description}
                        </div>
                      </div>
                      <button
                        id={`push-alert-${def.type}`}
                        type="button"
                        role="switch"
                        aria-checked={Boolean(alerts[def.type])}
                        disabled={busy}
                        className="switch-btn"
                        onClick={() => handleToggleAlert(def.type)}
                      />
                    </div>
                  ))}
                </div>

                <div>
                  <div style={{ fontSize: '0.76rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)', marginBottom: 4 }}>
                    Moderator &amp; Admin Alerts
                  </div>
                  {adminDefs.map((def) => (
                    <div key={def.type} className="toggle-row">
                      <div style={{ paddingRight: 10 }}>
                        <label htmlFor={`push-alert-${def.type}`} style={{ fontWeight: 600, display: 'block' }}>
                          {def.label}
                        </label>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          {def.description}
                        </div>
                      </div>
                      <button
                        id={`push-alert-${def.type}`}
                        type="button"
                        role="switch"
                        aria-checked={Boolean(alerts[def.type])}
                        disabled={busy}
                        className="switch-btn"
                        onClick={() => handleToggleAlert(def.type)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
};
