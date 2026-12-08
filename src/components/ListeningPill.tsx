import React, { useEffect, useMemo, useState } from 'react';
import { Music } from 'lucide-react';
import type { AccountField } from '../api/types';
import {
  FediScrobbleClient,
  discoverFediScrobbleProfile,
  type ListeningTrack,
} from '../utils/fediscrobble';

const sharedClient = new FediScrobbleClient({ windowSeconds: 300, batchDelayMs: 25 });

interface ListeningPillProps {
  fields: AccountField[] | null | undefined;
  /** Optional bio HTML (`account.note`) fallback if FediScrobble is linked in the user's bio. */
  note?: string | null;
  /** Pass `status.created_at` for post-time listening pill, or omit for live profile Now Playing. */
  timestamp?: string | null;
  /** Compact variant for timeline post cards vs. slightly larger profile banner pill. */
  variant?: 'post' | 'profile';
  /** Optional override client for testing. */
  client?: FediScrobbleClient;
}

export const ListeningPill: React.FC<ListeningPillProps> = ({
  fields,
  note,
  timestamp,
  variant = 'post',
  client = sharedClient,
}) => {
  const profile = useMemo(() => discoverFediScrobbleProfile(fields, { note }), [fields, note]);
  const [track, setTrack] = useState<ListeningTrack | null>(null);

  useEffect(() => {
    if (!profile) {
      setTrack(null);
      return;
    }

    let cancelled = false;
    const promise = timestamp
      ? client.getListeningAt(profile, timestamp)
      : client.getNowPlaying(profile);

    void promise.then((result) => {
      if (!cancelled) {
        setTrack(result);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [client, profile, timestamp]);

  if (!track || !track.track || !track.artist) {
    return null;
  }

  const label = `${track.artist} — ${track.track}`;
  const titleText = track.album ? `${label} (${track.album})` : label;
  const safeCover = track.cover_url && /^https?:\/\//i.test(track.cover_url) ? track.cover_url : null;

  return (
    <div
      className={`listening-pill-wrap is-${variant}`}
      onClick={(e) => e.stopPropagation()}
    >
      <a
        href={track.url}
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
        {track.live && <span className="listening-pill-live-dot" aria-hidden="true" />}
        <span className="listening-pill-text">
          {variant === 'profile' && <span className="listening-pill-prefix">Listening now · </span>}
          <strong className="listening-pill-artist">{track.artist}</strong>
          <span className="listening-pill-sep"> — </span>
          <span className="listening-pill-track">{track.track}</span>
        </span>
      </a>
    </div>
  );
};
