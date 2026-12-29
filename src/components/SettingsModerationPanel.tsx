import React, { useCallback, useEffect, useState } from 'react';
import { Globe, ShieldBan, VolumeX } from 'lucide-react';
import type { Account, MutedAccount } from '../api/types';
import { useAppActions, useAppCore } from '../state/AppContext';
import { usePendingActions } from '../state/usePendingActions';
import { formatFullDate } from '../utils/html';
import { AccountName } from './RichText';

export const SettingsModerationPanel: React.FC = () => {
  const { client } = useAppCore();
  const { openInspector, bumpTimeline, announce } = useAppActions();

  const [blocks, setBlocks] = useState<Account[]>([]);
  const [blocksNext, setBlocksNext] = useState<string | null>(null);
  const [mutes, setMutes] = useState<MutedAccount[]>([]);
  const [mutesNext, setMutesNext] = useState<string | null>(null);
  const [domains, setDomains] = useState<string[]>([]);
  const [domainInput, setDomainInput] = useState('');
  const [loading, setLoading] = useState(true);
  const pending = usePendingActions();

  const load = useCallback(async () => {
    if (!client?.isAuthenticated) return;
    setLoading(true);
    try {
      const [b, m, d] = await Promise.all([
        client.getBlocks({ limit: 40 }).catch(() => ({ items: [], nextMaxId: null })),
        client.getMutes({ limit: 40 }).catch(() => ({ items: [], nextMaxId: null })),
        client.getDomainBlocks({ limit: 100 }).catch(() => ({ items: [], nextMaxId: null })),
      ]);
      setBlocks(b.items);
      setBlocksNext(b.nextMaxId);
      setMutes(m.items);
      setMutesNext(m.nextMaxId);
      setDomains(d.items);
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!client?.isAuthenticated) return null;

  const handleUnblock = async (acc: Account) => {
    await pending.run(`unblock:${acc.id}`, async () => {
      try {
        await client.blockAccount(acc.id, false);
        setBlocks((prev) => prev.filter((a) => a.id !== acc.id));
        bumpTimeline();
        announce(`Unblocked @${acc.acct}`);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Failed to unblock account');
      }
    });
  };

  const handleUnmute = async (acc: MutedAccount) => {
    await pending.run(`unmute:${acc.id}`, async () => {
      try {
        await client.muteAccount(acc.id, false);
        setMutes((prev) => prev.filter((a) => a.id !== acc.id));
        bumpTimeline();
        announce(`Unmuted @${acc.acct}`);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Failed to unmute account');
      }
    });
  };

  const handleBlockDomain = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const clean = domainInput.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!clean) return;
    await pending.run('block-domain', async () => {
      try {
        await client.blockDomain(clean);
        setDomains((prev) => (prev.includes(clean) ? prev : [clean, ...prev]));
        setDomainInput('');
        bumpTimeline();
        announce(`Blocked domain ${clean}`);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Failed to block domain');
      }
    });
  };

  const handleUnblockDomain = async (domain: string) => {
    await pending.run(`unblock-domain:${domain}`, async () => {
      try {
        await client.unblockDomain(domain);
        setDomains((prev) => prev.filter((d) => d !== domain));
        bumpTimeline();
        announce(`Unblocked domain ${domain}`);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Failed to unblock domain');
      }
    });
  };

  const handleLoadMoreMutes = async () => {
    if (!mutesNext) return;
    await pending.run('load-more-mutes', async () => {
      try {
        const more = await client.getMutes({ max_id: mutesNext, limit: 40 });
        setMutes((prev) => [...prev, ...more.items]);
        setMutesNext(more.nextMaxId);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Failed to load more muted accounts');
      }
    });
  };

  const handleLoadMoreBlocks = async () => {
    if (!blocksNext) return;
    await pending.run('load-more-blocks', async () => {
      try {
        const more = await client.getBlocks({ max_id: blocksNext, limit: 40 });
        setBlocks((prev) => [...prev, ...more.items]);
        setBlocksNext(more.nextMaxId);
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Failed to load more blocked accounts');
      }
    });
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
        {mutes.length === 0 ? (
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
                <button
                  type="button"
                  className={`btn btn-sm ${pending.isPending(`unmute:${acc.id}`) ? 'is-pending' : ''}`.trim()}
                  disabled={pending.isPending(`unmute:${acc.id}`)}
                  aria-busy={pending.isPending(`unmute:${acc.id}`) || undefined}
                  onClick={() => void handleUnmute(acc)}
                >
                  Unmute
                </button>
              </div>
            ))}
            {mutesNext && (
              <button
                type="button"
                className={`btn btn-sm ${pending.isPending('load-more-mutes') ? 'is-pending' : ''}`.trim()}
                disabled={pending.isPending('load-more-mutes')}
                aria-busy={pending.isPending('load-more-mutes') || undefined}
                onClick={() => void handleLoadMoreMutes()}
              >
                {pending.isPending('load-more-mutes') ? 'Loading more muted accounts…' : 'Load more muted accounts'}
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
        {blocks.length === 0 ? (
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
                <button
                  type="button"
                  className={`btn btn-sm ${pending.isPending(`unblock:${acc.id}`) ? 'is-pending' : ''}`.trim()}
                  disabled={pending.isPending(`unblock:${acc.id}`)}
                  aria-busy={pending.isPending(`unblock:${acc.id}`) || undefined}
                  onClick={() => void handleUnblock(acc)}
                >
                  Unblock
                </button>
              </div>
            ))}
            {blocksNext && (
              <button
                type="button"
                className={`btn btn-sm ${pending.isPending('load-more-blocks') ? 'is-pending' : ''}`.trim()}
                disabled={pending.isPending('load-more-blocks')}
                aria-busy={pending.isPending('load-more-blocks') || undefined}
                onClick={() => void handleLoadMoreBlocks()}
              >
                {pending.isPending('load-more-blocks') ? 'Loading more blocked accounts…' : 'Load more blocked accounts'}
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
          <button
            type="submit"
            className={`btn btn-sm ${pending.isPending('block-domain') ? 'is-pending' : ''}`.trim()}
            disabled={!domainInput.trim() || pending.isPending('block-domain')}
            aria-busy={pending.isPending('block-domain') || undefined}
          >
            Block domain
          </button>
        </form>
        {domains.length === 0 ? (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>No blocked domains.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {domains.map((dom) => (
              <div key={dom} className="profile-field-row">
                <span style={{ fontWeight: 600, fontSize: '0.86rem' }}>{dom}</span>
                <button
                  type="button"
                  className={`btn btn-sm ${pending.isPending(`unblock-domain:${dom}`) ? 'is-pending' : ''}`.trim()}
                  disabled={pending.isPending(`unblock-domain:${dom}`)}
                  aria-busy={pending.isPending(`unblock-domain:${dom}`) || undefined}
                  onClick={() => void handleUnblockDomain(dom)}
                >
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
