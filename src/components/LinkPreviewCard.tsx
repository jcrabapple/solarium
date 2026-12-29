import React, { useEffect, useState } from 'react';
import { Globe } from 'lucide-react';
import type { PreviewCard } from '../api/types';
import { safeExternalUrl, safeHostname } from '../utils/html';
import { ResilientImage } from './ResilientImage';

export interface LinkPreviewCardProps {
  card: PreviewCard;
  compact?: boolean;
  stopPropagation?: boolean;
}

function getPreviewAspectRatio(width?: number, height?: number): string {
  if (
    typeof width === 'number' &&
    typeof height === 'number' &&
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0
  ) {
    return `${width} / ${height}`;
  }
  return '16 / 9';
}

export const LinkPreviewCard: React.FC<LinkPreviewCardProps> = ({
  card,
  compact = false,
  stopPropagation = false,
}) => {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [card.image]);

  const safeCardUrl = safeExternalUrl(card.url);
  const providerLabel = card.provider_name || safeHostname(card.url);
  const hasExplicitDimensions =
    typeof card.width === 'number' &&
    typeof card.height === 'number' &&
    Number.isFinite(card.width) &&
    Number.isFinite(card.height) &&
    card.width > 0 &&
    card.height > 0;
  const aspectRatio = getPreviewAspectRatio(card.width, card.height);

  const cardContent = (
    <>
      {card.image && !imageFailed && (
        <div className="preview-card-media" style={{ aspectRatio }}>
          <ResilientImage
            src={card.image}
            alt=""
            width={hasExplicitDimensions ? card.width : undefined}
            height={hasExplicitDimensions ? card.height : undefined}
            loading="lazy"
            className="preview-card-img-shell"
            imgClassName="preview-card-img"
            onError={() => setImageFailed(true)}
            renderError={() => null}
          />
        </div>
      )}
      <div className="preview-card-body">
        {card.image && imageFailed ? (
          <div className="preview-card-domain-badge" role="status" aria-live="polite">
            <Globe size={13} aria-hidden="true" />
            <span>{providerLabel}</span>
          </div>
        ) : (
          <div className="preview-card-provider">{providerLabel}</div>
        )}
        <div className="preview-card-title">{card.title}</div>
        {!compact && card.description && (
          <div className="preview-card-desc">{card.description}</div>
        )}
        {!compact && card.authors && card.authors.length > 0 && (
          <div className="preview-card-authors">
            <span>By {card.authors.map((a) => a.name).join(', ')}</span>
          </div>
        )}
      </div>
    </>
  );

  const handleClick = stopPropagation ? (e: React.MouseEvent) => e.stopPropagation() : undefined;

  if (safeCardUrl) {
    return (
      <a
        href={safeCardUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="preview-card"
        onClick={handleClick}
      >
        {cardContent}
      </a>
    );
  }

  return (
    <div className="preview-card" onClick={handleClick}>
      {cardContent}
    </div>
  );
};
