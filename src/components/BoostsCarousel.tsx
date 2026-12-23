import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Hash, MessageCircle, Quote, Repeat2, Star } from 'lucide-react';
import type { Status } from '../api/types';
import { formatCompactNumber, formatRelativeTime } from '../utils/html';
import { useAppActions, useAppCore } from '../state/AppContext';
import { AccountName, RichText } from './RichText';

interface BoostsCarouselProps {
  items: Status[];
  topicTagsById?: Map<string, string[]>;
  onStatusChange?: (updated: Status) => void;
}

interface BoostSlideProps {
  item: Status;
  topicTags?: string[];
  onStatusChange?: (updated: Status) => void;
}

const BoostSlide: React.FC<BoostSlideProps> = React.memo(({ item, topicTags, onStatusChange }) => {
  const { client, capabilities } = useAppCore();
  const { navigate, openInspector, openComposer, announce } = useAppActions();
  const [orig, setOrig] = useState<Status>(item.reblog ?? item);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    setOrig(item.reblog ?? item);
  }, [item]);

  const firstImg = orig.media_attachments.find(
    (m) => m.type === 'image' && (m.preview_url || m.url),
  );
  const canInteract = Boolean(client?.isAuthenticated);
  const canQuote =
    canInteract &&
    capabilities.quoteAuthoring &&
    orig.quote_approval?.current_user !== 'denied' &&
    orig.visibility !== 'private' &&
    orig.visibility !== 'direct';

  const syncUpdate = (updated: Status) => {
    const unwrapped = updated.reblog ?? updated;
    setOrig(unwrapped);
    onStatusChange?.(item.reblog ? { ...item, reblog: unwrapped } : unwrapped);
  };

  const handleBoost = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!client?.isAuthenticated || busyAction) return;
    setBusyAction('boost');
    try {
      const next = await client.reblogStatus(orig.id, !orig.reblogged);
      const unwrapped = next.reblog ?? next;
      syncUpdate(unwrapped);
      announce(unwrapped.reblogged ? 'Boosted post' : 'Unboosted post', false);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to update boost');
    } finally {
      setBusyAction(null);
    }
  };

  const handleFav = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!client?.isAuthenticated || busyAction) return;
    setBusyAction('fav');
    try {
      const next = await client.favouriteStatus(orig.id, !orig.favourited);
      syncUpdate(next);
      announce(next.favourited ? 'Favourited post' : 'Removed favourite', false);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to update favourite');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <article
      className="boosts-slide"
      role="listitem"
      tabIndex={0}
      onClick={() => openInspector({ kind: 'thread', statusId: orig.id })}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          openInspector({ kind: 'thread', statusId: orig.id });
        }
      }}
      style={{ cursor: 'pointer' }}
    >
      {topicTags && topicTags.length > 0 && (
        <div className="topic-reason-row" style={{ marginBottom: 0 }} onClick={(e) => e.stopPropagation()}>
          {topicTags.map((tag) => (
            <button
              key={tag}
              type="button"
              className="topic-reason-pill"
              onClick={() => navigate({ view: 'tag', tag })}
            >
              <Hash size={11} aria-hidden="true" />
              <span>{tag}</span>
            </button>
          ))}
        </div>
      )}

      <div style={{ fontSize: '0.75rem', color: 'var(--boost-color)', fontWeight: 600 }}>
        Boosted by <AccountName name={item.account.display_name || item.account.username} emojis={item.account.emojis} />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <img
          src={orig.account.avatar_static || orig.account.avatar}
          alt=""
          className="avatar avatar-sm"
          style={{ width: 28, height: 28 }}
        />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div
            style={{
              fontWeight: 700,
              fontSize: '0.86rem',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            <AccountName name={orig.account.display_name || orig.account.username} emojis={orig.account.emojis} />
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            {formatRelativeTime(orig.created_at)}
          </div>
        </div>
      </div>

      {orig.spoiler_text ? (
        <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
          CW: {orig.spoiler_text}
        </p>
      ) : (
        <div
          style={{
            fontSize: '0.86rem',
            color: 'var(--text-secondary)',
            display: '-webkit-box',
            WebkitLineClamp: firstImg ? 3 : 5,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          <RichText html={orig.content} emojis={orig.emojis} mentions={orig.mentions} />
        </div>
      )}

      {firstImg && (
        <img
          src={firstImg.preview_url || firstImg.url}
          alt={firstImg.description || ''}
          loading="lazy"
          style={{
            width: '100%',
            height: 92,
            objectFit: 'cover',
            borderRadius: 8,
            marginTop: 2,
          }}
        />
      )}

      <div className="boost-slide-actions" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="action-btn boost-action-btn"
          disabled={!canInteract}
          aria-label={`Reply (${orig.replies_count})`}
          onClick={() => openInspector({ kind: 'thread', statusId: orig.id, focusReply: true })}
        >
          <MessageCircle size={17} aria-hidden="true" />
          <span>{formatCompactNumber(orig.replies_count)}</span>
        </button>

        <button
          type="button"
          className={`action-btn boost-action-btn ${orig.reblogged ? 'is-boosted' : ''}`}
          disabled={!canInteract || orig.visibility === 'direct' || orig.visibility === 'private'}
          aria-pressed={Boolean(orig.reblogged)}
          aria-label={`Boost (${orig.reblogs_count})`}
          onClick={handleBoost}
        >
          <Repeat2 size={17} aria-hidden="true" />
          <span>{formatCompactNumber(orig.reblogs_count)}</span>
        </button>

        <button
          type="button"
          className={`action-btn boost-action-btn ${orig.favourited ? 'is-faved' : ''}`}
          disabled={!canInteract}
          aria-pressed={Boolean(orig.favourited)}
          aria-label={`Favourite (${orig.favourites_count})`}
          onClick={handleFav}
        >
          <Star size={17} fill={orig.favourited ? 'currentColor' : 'none'} aria-hidden="true" />
          <span>{formatCompactNumber(orig.favourites_count)}</span>
        </button>

        {capabilities.quoteAuthoring && (
          <button
            type="button"
            className="action-btn boost-action-btn"
            disabled={!canQuote}
            title={canQuote ? 'Quote this post' : 'Author disabled quotes on this post'}
            aria-label="Quote post"
            onClick={() => openComposer({ quoteStatus: orig })}
          >
            <Quote size={16} aria-hidden="true" />
          </button>
        )}
      </div>
    </article>
  );
});
BoostSlide.displayName = 'BoostSlide';

/**
 * Phanpy-inspired Boosts Carousel: groups boosts from a timeline batch into a calm,
 * scannable horizontal strip with direct Reply, Boost, Favourite, and Quote actions.
 */
const BoostsCarouselInner: React.FC<BoostsCarouselProps> = ({ items, topicTagsById, onStatusChange }) => {
  const trackRef = useRef<HTMLDivElement>(null);

  const scrollTrack = (dir: -1 | 1) => {
    trackRef.current?.scrollBy({ left: dir * 300, behavior: 'smooth' });
  };

  return (
    <section className="boosts-carousel" aria-label={`Grouped boosts carousel (${items.length} posts)`}>
      <div className="boosts-carousel-head">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Repeat2 size={15} aria-hidden="true" />
          {items.length} grouped boosts
        </span>
        <div style={{ display: 'inline-flex', gap: 4 }}>
          <button
            type="button"
            className="btn btn-icon btn-sm"
            aria-label="Scroll boosts left"
            onClick={() => scrollTrack(-1)}
          >
            <ChevronLeft size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-icon btn-sm"
            aria-label="Scroll boosts right"
            onClick={() => scrollTrack(1)}
          >
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div ref={trackRef} className="boosts-track" role="list">
        {items.map((item) => {
          const origId = (item.reblog ?? item).id;
          return (
            <BoostSlide
              key={item.id}
              item={item}
              topicTags={topicTagsById?.get(origId)}
              onStatusChange={onStatusChange}
            />
          );
        })}
      </div>
    </section>
  );
};

export const BoostsCarousel = React.memo(BoostsCarouselInner);
BoostsCarousel.displayName = 'BoostsCarousel';
