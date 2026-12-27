import React, { useEffect, useMemo, useState } from 'react';
import { Music } from 'lucide-react';
import type { AccountField } from '../api/types';
import type { IMastodonClient } from '../api/client';
import {
  FediScrobbleClient,
  discoverFediScrobbleProfile,
  parsePublicHttpsUrl,
  shouldShowPostListeningPill,
  type ListeningTrack,
  type StatusEligibilityInput,
} from '../utils/fediscrobble';

const sharedClient = new FediScrobbleClient({ windowSeconds: 300, batchDelayMs: 25 });

const FOLLOWING_CACHE_TTL_MS = 5 * 60 * 1000;
const followingCache = new Map<string, { value: boolean; expiresAt: number }>();
const followingInFlight = new Map<string, Promise<boolean>>();

async function resolveIsFollowing(
  sessionKey: string,
  accountId: string,
  mastodonClient: IMastodonClient,
): Promise<boolean> {
  const key = `${sessionKey}::${accountId}`;
  const cached = followingCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }
  const existing = followingInFlight.get(key);
  if (existing) return existing;

  const pending = mastodonClient
    .getRelationships([accountId])
    .then((rels) => {
      const value = Boolean(rels[0]?.following);
      followingCache.set(key, { value, expiresAt: Date.now() + FOLLOWING_CACHE_TTL_MS });
      return value;
    })
    .catch(() => false)
    .finally(() => {
      followingInFlight.delete(key);
    });

  followingInFlight.set(key, pending);
  return pending;
}

export interface ListeningPillProps {
  fields: AccountField[] | null | undefined;
  /** Optional bio HTML (`account.note`) fallback if FediScrobble is linked in the user's bio. */
  note?: string | null;
  /** Pass `status.created_at` for post-time listening pill, or omit for live profile Now Playing. */
  timestamp?: string | null;
  /** Compact variant for timeline post cards vs. slightly larger profile banner pill. */
  variant?: 'post' | 'profile';
  /** Master enabled flag (zero network requests when false). Default: true */
  enabled?: boolean;
  /** Optional status metadata used to skip DMs and replies/quotes when `originalPostsOnly` is on. */
  status?: StatusEligibilityInput | null;
  /** When true, only render post pills on original top-level posts (hide on replies & quote posts). */
  originalPostsOnly?: boolean;
  /** When false, skip remote album cover artwork and use the local music note icon. Default: true */
  showArtwork?: boolean;
  /** When true, only trust Mastodon rel="me" verified metadata fields (ignores bios & unverified links). */
  requireVerified?: boolean;
  /** When true, only query FediScrobble for the current user and accounts they follow. */
  followingOnly?: boolean;
  /** Author account ID (used with `mastodonClient` if `followingOnly` is true and relationship isn't known). */
  accountId?: string;
  /** Caller-provided following status (true for own account or already-loaded relationship). */
  isKnownFollowing?: boolean;
  /** Active session ID for scoping the following-relationship cache. */
  sessionKey?: string;
  /** Authenticated Mastodon client for lazy relationship checks when `followingOnly` is enabled. */
  mastodonClient?: IMastodonClient | null;
  /** Optional override client for testing. */
  client?: FediScrobbleClient;
}

export const ListeningPill: React.FC<ListeningPillProps> = ({
  fields,
  note,
  timestamp,
  variant = 'post',
  enabled = true,
  status,
  originalPostsOnly = false,
  showArtwork = true,
  requireVerified = false,
  followingOnly = false,
  accountId,
  isKnownFollowing,
  sessionKey = 'default',
  mastodonClient,
  client = sharedClient,
}) => {
  const postEligible = useMemo(() => {
    if (!enabled) return false;
    if (variant === 'post' && status) {
      return shouldShowPostListeningPill(status, {
        enabled: true,
        showOnPosts: true,
        originalPostsOnly,
      });
    }
    return true;
  }, [enabled, variant, status, originalPostsOnly]);

  const profile = useMemo(() => {
    if (!postEligible) return null;
    return discoverFediScrobbleProfile(fields, { note, requireVerified });
  }, [postEligible, fields, note, requireVerified]);

  const [track, setTrack] = useState<ListeningTrack | null>(null);

  useEffect(() => {
    if (!profile) {
      setTrack(null);
      return;
    }

    let cancelled = false;

    const run = async () => {
      if (followingOnly) {
        if (isKnownFollowing === false) {
          if (!cancelled) setTrack(null);
          return;
        }
        if (isKnownFollowing !== true) {
          if (!accountId || !mastodonClient?.isAuthenticated) {
            if (!cancelled) setTrack(null);
            return;
          }
          const allowed = await resolveIsFollowing(sessionKey, accountId, mastodonClient);
          if (cancelled || !allowed) {
            if (!cancelled) setTrack(null);
            return;
          }
        }
      }

      const result = timestamp
        ? await client.getListeningAt(profile, timestamp)
        : await client.getNowPlaying(profile);

      if (!cancelled) {
        setTrack(result);
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [
    client,
    profile,
    timestamp,
    followingOnly,
    isKnownFollowing,
    accountId,
    sessionKey,
    mastodonClient,
  ]);

  if (!postEligible || !track || !track.track || !track.artist) {
    return null;
  }

  const label = `${track.artist} — ${track.track}`;
  const titleText = track.album ? `${label} (${track.album})` : label;
  const safeHref =
    (track.url ? parsePublicHttpsUrl(track.url)?.href : null) ??
    (profile?.profileUrl ? parsePublicHttpsUrl(profile.profileUrl)?.href : null) ??
    '#';
  const safeCover =
    showArtwork && track.cover_url ? (parsePublicHttpsUrl(track.cover_url)?.href ?? null) : null;

  return (
    <div
      className={`listening-pill-wrap is-${variant}`}
      onClick={(e) => e.stopPropagation()}
    >
      <a
        href={safeHref}
        target="_blank"
        rel="noopener noreferrer"
        className={`listening-pill is-${variant}`}
        aria-label={track.live ? `Listening now to ${label}` : `Listening to ${label} when posted`}
        title={titleText}
      >
        {safeCover ? (
          <img src={safeCover} alt="" className="listening-pill-cover" loading="lazy" />
        ) : (
          <span className="listening-pill-icon" aria-hidden="true">
            <Music size={12} />
          </span>
        )}
        {variant === 'profile' && track.live && (
          <span className="listening-pill-live-dot" aria-hidden="true" />
        )}
        <span className="listening-pill-text">
          {variant === 'profile' ? (
            <span className="listening-pill-prefix">Listening now · </span>
          ) : (
            <span className="listening-pill-post-prefix">Listening to: </span>
          )}
          <strong className="listening-pill-artist">{track.artist}</strong>
          <span className="listening-pill-sep"> — </span>
          <span className="listening-pill-track">{track.track}</span>
        </span>
      </a>
    </div>
  );
};
