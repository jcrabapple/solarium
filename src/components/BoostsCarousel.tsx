import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight, Repeat2 } from 'lucide-react';
import type { Status } from '../api/types';
import { formatRelativeTime } from '../utils/html';
import { useApp } from '../state/AppContext';
import { RichText } from './RichText';

interface BoostsCarouselProps {
  items: Status[];
}

/**
 * Phanpy-inspired Boosts Carousel: groups consecutive boosts into a calm,
 * scannable horizontal strip so boosts stay discoverable without flooding the center column.
 */
export const BoostsCarousel: React.FC<BoostsCarouselProps> = ({ items }) => {
  const { openInspector } = useApp();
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
          const orig = item.reblog ?? item;
          const firstImg = orig.media_attachments.find((m) => m.type === 'image' && (m.preview_url || m.url));
          return (
            <article
              key={item.id}
              className="boosts-slide"
              role="listitem"
              onClick={() => openInspector({ kind: 'thread', statusId: orig.id })}
              style={{ cursor: 'pointer' }}
            >
              <div style={{ fontSize: '0.75rem', color: 'var(--boost-color)', fontWeight: 600 }}>
                Boosted by {item.account.display_name || item.account.username}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <img
                  src={orig.account.avatar_static || orig.account.avatar}
                  alt=""
                  className="avatar avatar-sm"
                  style={{ width: 28, height: 28 }}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.86rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {orig.account.display_name || orig.account.username}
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
                  <RichText html={orig.content} emojis={orig.emojis} />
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
              <button
                type="button"
                className="btn btn-sm"
                style={{ marginTop: 'auto', alignSelf: 'flex-start' }}
                onClick={(e) => {
                  e.stopPropagation();
                  openInspector({ kind: 'thread', statusId: orig.id });
                }}
              >
                Inspect post
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
};
