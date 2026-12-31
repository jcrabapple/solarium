import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Hash, MessageCircle, Quote, Repeat2, Star } from 'lucide-react';
import type { Status } from '../api/types';
import { formatRelativeTime } from '../utils/html';
import { useAppActions, useAppSession } from '../state/AppContext';
import { useOptimisticStatusActions } from '../state/useOptimisticStatusActions';
import { AccountName, RichText } from './RichText';
import { Avatar } from './Avatar';
import { StatusActionButton } from './StatusActionButton';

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
  const { client, capabilities, isOnline } = useAppSession();
  const offline = isOnline === false;
  const { navigate, openInspector, openComposer, openGuestInteraction, announce, confirm, getPrefs } =
    useAppActions();
  const [orig, setOrig] = useState<Status>(item.reblog ?? item);

  useEffect(() => {
    setOrig(item.reblog ?? item);
  }, [item]);

  const firstImg = orig.media_attachments.find(
    (m) => m.type === 'image' && (m.preview_url || m.url),
  );
  const canInteract = Boolean(client?.isAuthenticated);
  const boostAllowed = orig.visibility !== 'direct' && orig.visibility !== 'private';
  const quoteApproval = orig.quote_approval;
  const quoteAllowed =
    capabilities.quoteAuthoring &&
    (canInteract
      ? quoteApproval?.current_user !== 'denied'
      : !quoteApproval ||
        quoteApproval.automatic.includes(orig.visibility) ||
        quoteApproval.manual.includes(orig.visibility)) &&
    orig.visibility !== 'private' &&
    orig.visibility !== 'direct';

  const syncUpdate = (updated: Status) => {
    const unwrapped = updated.reblog ?? updated;
    setOrig(unwrapped);
    onStatusChange?.(item.reblog ? { ...item, reblog: unwrapped } : unwrapped);
  };

  const { isPending, performBoost, handleFav } = useOptimisticStatusActions({
    status: orig,
    client,
    syncUpdate,
    announce,
    isOnline: !offline,
    confirmBoost: confirm
      ? (sourceStatus) => {
          if (!getPrefs?.().confirmBeforeBoost) return true;
          return confirm({
            title: 'Boost post?',
            description: `Boost this post by @${sourceStatus.account.acct} to your followers?`,
            confirmLabel: 'Boost post',
            tone: 'default',
          });
        }
      : undefined,
  });

  const handleBoost = (e: React.MouseEvent) => {
    e.stopPropagation();
    void performBoost(getPrefs?.().defaultBoostVisibility);
  };

  const authorLabel = orig.account.display_name || orig.account.username;

  return (
    <article className="boosts-slide stretched-card">
      <button
        type="button"
        className="stretched-card-trigger"
        aria-label={`Open boosted post by ${authorLabel} (@${orig.account.acct})`}
        onClick={() => openInspector({ kind: 'thread', statusId: orig.id })}
      />
      {topicTags && topicTags.length > 0 && (
        <div className="topic-reason-row" style={{ marginBottom: 0 }}>
          {topicTags.map((tag) => (
            <button
              key={tag}
              type="button"
              className="topic-reason-pill stretched-card-interactive"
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
        <Avatar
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

      <div className="boost-slide-actions">
        <StatusActionButton
          label="Reply"
          count={orig.replies_count}
          className="boost-action-btn"
          icon={<MessageCircle size={17} aria-hidden="true" />}
          onClick={() => {
            if (!canInteract) {
              openGuestInteraction({ action: 'reply', status: orig });
              return;
            }
            openInspector({ kind: 'thread', statusId: orig.id, focusReply: true });
          }}
        />

        <StatusActionButton
          label="Boost"
          count={orig.reblogs_count}
          className={[
            'boost-action-btn',
            orig.reblogged ? 'is-boosted' : '',
            canInteract && offline ? 'is-offline-guarded' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          disabled={!boostAllowed}
          ariaDisabled={canInteract && offline}
          title={canInteract && offline ? 'Paused while offline' : undefined}
          pending={isPending('boost')}
          pressed={Boolean(orig.reblogged)}
          icon={<Repeat2 size={17} aria-hidden="true" />}
          onClick={
            canInteract
              ? handleBoost
              : () => openGuestInteraction({ action: 'boost', status: orig })
          }
        />

        <StatusActionButton
          label="Favorite"
          count={orig.favourites_count}
          className={[
            'boost-action-btn',
            orig.favourited ? 'is-faved' : '',
            canInteract && offline ? 'is-offline-guarded' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          ariaDisabled={canInteract && offline}
          title={canInteract && offline ? 'Paused while offline' : undefined}
          pending={isPending('fav')}
          pressed={Boolean(orig.favourited)}
          icon={<Star size={17} fill={orig.favourited ? 'currentColor' : 'none'} aria-hidden="true" />}
          onClick={
            canInteract
              ? handleFav
              : () => openGuestInteraction({ action: 'favourite', status: orig })
          }
        />

        {capabilities.quoteAuthoring && (
          <StatusActionButton
            label="Quote"
            className="boost-action-btn"
            disabled={!quoteAllowed}
            title={
              !quoteAllowed
                ? 'Author disabled quotes on this post'
                : canInteract
                  ? 'Quote this post'
                  : 'Sign in or interact to quote this post'
            }
            icon={<Quote size={16} aria-hidden="true" />}
            onClick={() => {
              if (!canInteract) {
                openGuestInteraction({ action: 'quote', status: orig });
                return;
              }
              openComposer({ quoteStatus: orig });
            }}
          />
        )}
      </div>
    </article>
  );
});
BoostSlide.displayName = 'BoostSlide';

/**
 * Phanpy-inspired Boosts Carousel: groups boosts from a timeline batch into a calm,
 * scannable horizontal strip with direct Reply, Boost, Favorite, and Quote actions.
 */
const BoostsCarouselInner: React.FC<BoostsCarouselProps> = ({ items, topicTagsById, onStatusChange }) => {
  const trackRef = useRef<HTMLUListElement>(null);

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

      <ul ref={trackRef} className="boosts-track">
        {items.map((item) => {
          const origId = (item.reblog ?? item).id;
          return (
            <li key={item.id} className="boosts-slide-item">
              <BoostSlide
                item={item}
                topicTags={topicTagsById?.get(origId)}
                onStatusChange={onStatusChange}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
};

function areBoostCarouselPropsEqual(
  prev: BoostsCarouselProps,
  next: BoostsCarouselProps,
): boolean {
  if (prev.topicTagsById !== next.topicTagsById || prev.onStatusChange !== next.onStatusChange) {
    return false;
  }
  if (prev.items === next.items) return true;
  if (prev.items.length !== next.items.length) return false;
  for (let i = 0; i < prev.items.length; i += 1) {
    if (prev.items[i] !== next.items[i]) return false;
  }
  return true;
}

export const BoostsCarousel = React.memo(BoostsCarouselInner, areBoostCarouselPropsEqual);
BoostsCarousel.displayName = 'BoostsCarousel';
