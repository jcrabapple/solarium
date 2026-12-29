import React, { useCallback, useEffect, useState } from 'react';
import { Globe, ShieldBan, VolumeX } from 'lucide-react';
import type { Account, MutedAccount } from '../api/types';
import { useAppActions, useAppCore } from '../state/AppContext';
import { extractErrorMessage } from '../state/useAsyncViewState';
import { formatFullDate } from '../utils/html';
import { AccountName } from './RichText';
import { ViewErrorState } from './ViewErrorState';

export const SettingsModerationPanel: React.FC = () => {
  const { client } = useAppCore();
  const { openInspector, bumpTimeline, announce } = useAppActions();

  const [blocks, setBlocks] = useState<Account[]>([]);
  const [blocksNext, setBlocksNext] = useState<string | null>(null);
  const [blocksError, setBlocksError] = useState<string | null>(null);
  const [blocksRetrying, setBlocksRetrying] = useState(false);
  const [blocksMoreLoading, setBlocksMoreLoading] = useState(false);
  const [blocksMoreError, setBlocksMoreError] = useState<string | null>(null);

  const [mutes, setMutes] = useState<MutedAccount[]>([]);
  const [mutesNext, setMutesNext] = useState<string | null>(null);
  const [mutesError, setMutesError] = useState<string | null>(null);
  const [mutesRetrying, setMutesRetrying] = useState(false);
  const [mutesMoreLoading, setMutesMoreLoading] = useState(false);
  const [mutesMoreError, setMutesMoreError] = useState<string | null>(null);

  const [domains, setDomains] = useState<string[]>([]);
  const [domainsError, setDomainsError] = useState<string | null>(null);
  const [domainsRetrying, setDomainsRetrying] = useState(false);
  const [domainInput, setDomainInput] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!client?.isAuthenticated) return;
    setLoading(true);
    setBlocksError(null);
    setMutesError(null);
    setDomainsError(null);
    setBlocksMoreError(null);
    setMutesMoreError(null);
    try {
      const [blocksRes, mutesRes, domainsRes] = await Promise.allSettled([
        client.getBlocks({ limit: 40 }),
        client.getMutes({ limit: 40 }),
        client.getDomainBlocks({ limit: 100 }),
      ]);

      if (blocksRes.status === 'fulfilled') {
        setBlocks(blocksRes.value.items);
        setBlocksNext(blocksRes.value.nextMaxId);
      } else {
        setBlocksError(extractErrorMessage(blocksRes.reason, 'Failed to load blocked accounts'));
      }

      if (mutesRes.status === 'fulfilled') {
        setMutes(mutesRes.value.items);
        setMutesNext(mutesRes.value.nextMaxId);
      } else {
        setMutesError(extractErrorMessage(mutesRes.reason, 'Failed to load muted accounts'));
      }

      if (domainsRes.status === 'fulfilled') {
        setDomains(domainsRes.value.items);
      } else {
        setDomainsError(extractErrorMessage(domainsRes.reason, 'Failed to load blocked domains'));
      }
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const retryMutes = useCallback(async () => {
    if (!client?.isAuthenticated) return;
    setMutesRetrying(true);
    setMutesError(null);
    try {
      const res = await client.getMutes({ limit: 40 });
      setMutes(res.items);
      setMutesNext(res.nextMaxId);
    } catch (err) {
      setMutesError(extractErrorMessage(err, 'Failed to load muted accounts'));
    } finally {
      setMutesRetrying(false);
    }
  }, [client]);

  const retryBlocks = useCallback(async () => {
    if (!client?.isAuthenticated) return;
    setBlocksRetrying(true);
    setBlocksError(null);
    try {
      const res = await client.getBlocks({ limit: 40 });
      setBlocks(res.items);
      setBlocksNext(res.nextMaxId);
    } catch (err) {
      setBlocksError(extractErrorMessage(err, 'Failed to load blocked accounts'));
    } finally {
      setBlocksRetrying(false);
    }
  }, [client]);

  const retryDomains = useCallback(async () => {
    if (!client?.isAuthenticated) return;
    setDomainsRetrying(true);
    setDomainsError(null);
    try {
      const res = await client.getDomainBlocks({ limit: 100 });
      setDomains(res.items);
    } catch (err) {
      setDomainsError(extractErrorMessage(err, 'Failed to load blocked domains'));
    } finally {
      setDomainsRetrying(false);
    }
  }, [client]);

  const handleLoadMoreMutes = useCallback(async () => {
    if (!client?.isAuthenticated || !mutesNext || mutesMoreLoading) return;
    setMutesMoreLoading(true);
    setMutesMoreError(null);
    try {
      const more = await client.getMutes({ max_id: mutesNext, limit: 40 });
      setMutes((prev) => [...prev, ...more.items]);
      setMutesNext(more.nextMaxId);
    } catch (err) {
      setMutesMoreError(extractErrorMessage(err, 'Failed to load more muted accounts'));
    } finally {
      setMutesMoreLoading(false);
    }
  }, [client, mutesNext, mutesMoreLoading]);

  const handleLoadMoreBlocks = useCallback(async () => {
    if (!client?.isAuthenticated || !blocksNext || blocksMoreLoading) return;
    setBlocksMoreLoading(true);
    setBlocksMoreError(null);
    try {
      const more = await client.getBlocks({ max_id: blocksNext, limit: 40 });
      setBlocks((prev) => [...prev, ...more.items]);
      setBlocksNext(more.nextMaxId);
    } catch (err) {
      setBlocksMoreError(extractErrorMessage(err, 'Failed to load more blocked accounts'));
    } finally {
      setBlocksMoreLoading(false);
    }
  }, [client, blocksNext, blocksMoreLoading]);

  if (!client?.isAuthenticated) return null;

  const handleUnblock = async (acc: Account) => {
    try {
      await client.blockAccount(acc.id, false);
      setBlocks((prev) => prev.filter((a) => a.id !== acc.id));
      bumpTimeline();
      announce(`Unblocked @${acc.acct}`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to unblock account');
    }
  };

  const handleUnmute = async (acc: MutedAccount) => {
    try {
      await client.muteAccount(acc.id, false);
      setMutes((prev) => prev.filter((a) => a.id !== acc.id));
      bumpTimeline();
      announce(`Unmuted @${acc.acct}`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to unmute account');
    }
  };

  const handleBlockDomain = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const clean = domainInput.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!clean) return;
    try {
      await client.blockDomain(clean);
      setDomains((prev) => (prev.includes(clean) ? prev : [clean, ...prev]));
      setDomainInput('');
      bumpTimeline();
      announce(`Blocked domain ${clean}`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to block domain');
    }
  };

  const handleUnblockDomain = async (domain: string) => {
    try {
      await client.unblockDomain(domain);
      setDomains((prev) => prev.filter((d) => d !== domain));
      bumpTimeline();
      announce(`Unblocked domain ${domain}`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to unblock domain');
    }
  };

  if (loading) {
    return (
      <div className="rail-section" style={{ marginTop: 0 }}>
        <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>Loading moderation lists…</div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Muted Accounts */}
      <section className="rail-section" style={{ marginTop: 0 }}>
        <h2 className="rail-section-title">
          <span>Muted Accounts ({mutes.length})</span>
          <VolumeX size={14} aria-hidden="true" />
        </h2>
        {mutesRetrying ? (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>Loading muted accounts…</div>
        ) : mutesError ? (
          <ViewErrorState
            variant="banner"
            compact
            message={mutesError}
            onRetry={() => void retryMutes()}
          />
        ) : mutes.length === 0 ? (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>No muted accounts.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {mutes.map((acc) => (
              <div key={acc.id} className="profile-field-row" style={{ gap: 10 }}>
                <button
                  type="button"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: 0, textAlign: 'left', flex: 1, minWidth: 0 }}
                  onClick={() => openInspector({ kind: 'profile', accountId: acc.id })}
                >
                  <img src={acc.avatar_static || acc.avatar} alt="" className="avatar avatar-sm" style={{ width: 28, height: 28 }} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                      <AccountName name={acc.display_name || acc.username} emojis={acc.emojis} />
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      @{acc.acct}
                      {acc.mute_expires_at ? ` • Expires ${formatFullDate(acc.mute_expires_at)}` : ''}
                    </div>
                  </div>
                </button>
                <button type="button" className="btn btn-sm" onClick={() => void handleUnmute(acc)}>
                  Unmute
                </button>
              </div>
            ))}
            {mutesMoreError && (
              <ViewErrorState
                variant="banner"
                compact
                message={mutesMoreError}
                onRetry={() => void handleLoadMoreMutes()}
              />
            )}
            {mutesNext && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={mutesMoreLoading}
                onClick={() => void handleLoadMoreMutes()}
              >
                {mutesMoreLoading ? 'Loading more muted accounts…' : 'Load more muted accounts'}
              </button>
            )}
          </div>
        )}
      </section>

      {/* Blocked Accounts */}
      <section className="rail-section" style={{ marginTop: 0 }}>
        <h2 className="rail-section-title">
          <span>Blocked Accounts ({blocks.length})</span>
          <ShieldBan size={14} aria-hidden="true" />
        </h2>
        {blocksRetrying ? (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>Loading blocked accounts…</div>
        ) : blocksError ? (
          <ViewErrorState
            variant="banner"
            compact
            message={blocksError}
            onRetry={() => void retryBlocks()}
          />
        ) : blocks.length === 0 ? (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>No blocked accounts.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {blocks.map((acc) => (
              <div key={acc.id} className="profile-field-row" style={{ gap: 10 }}>
                <button
                  type="button"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: 0, textAlign: 'left', flex: 1, minWidth: 0 }}
                  onClick={() => openInspector({ kind: 'profile', accountId: acc.id })}
                >
                  <img src={acc.avatar_static || acc.avatar} alt="" className="avatar avatar-sm" style={{ width: 28, height: 28 }} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                      <AccountName name={acc.display_name || acc.username} emojis={acc.emojis} />
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>@{acc.acct}</div>
                  </div>
                </button>
                <button type="button" className="btn btn-sm" onClick={() => void handleUnblock(acc)}>
                  Unblock
                </button>
              </div>
            ))}
            {blocksMoreError && (
              <ViewErrorState
                variant="banner"
                compact
                message={blocksMoreError}
                onRetry={() => void handleLoadMoreBlocks()}
              />
            )}
            {blocksNext && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={blocksMoreLoading}
                onClick={() => void handleLoadMoreBlocks()}
              >
                {blocksMoreLoading ? 'Loading more blocked accounts…' : 'Load more blocked accounts'}
              </button>
            )}
          </div>
        )}
      </section>

      {/* Blocked Domains */}
      <section className="rail-section" style={{ marginTop: 0 }}>
        <h2 className="rail-section-title">
          <span>Blocked Domains ({domains.length})</span>
          <Globe size={14} aria-hidden="true" />
        </h2>
        <form onSubmit={handleBlockDomain} style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          <input
            type="text"
            className="input"
            placeholder="example.social"
            aria-label="Domain to block"
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
          />
          <button type="submit" className="btn btn-sm" disabled={!domainInput.trim()}>
            Block domain
          </button>
        </form>
        {domainsRetrying ? (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>Loading blocked domains…</div>
        ) : domainsError ? (
          <ViewErrorState
            variant="banner"
            compact
            message={domainsError}
            onRetry={() => void retryDomains()}
          />
        ) : domains.length === 0 ? (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>No blocked domains.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {domains.map((dom) => (
              <div key={dom} className="profile-field-row">
                <span style={{ fontWeight: 600, fontSize: '0.86rem' }}>{dom}</span>
                <button type="button" className="btn btn-sm" onClick={() => void handleUnblockDomain(dom)}>
                  Unblock
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
