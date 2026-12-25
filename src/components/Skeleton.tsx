import React from 'react';

export interface SkeletonLineProps {
  width?: string | number;
  height?: string | number;
  radius?: string;
  className?: string;
  style?: React.CSSProperties;
}

export const SkeletonLine: React.FC<SkeletonLineProps> = ({
  width = '100%',
  height = 12,
  radius,
  className,
  style,
}) => (
  <span
    aria-hidden="true"
    className={['skeleton-block', 'skeleton-line', className].filter(Boolean).join(' ')}
    style={{
      width,
      height,
      borderRadius: radius,
      ...style,
    }}
  />
);

export interface StatusSkeletonProps {
  count?: number;
  compact?: boolean;
  showMedia?: boolean;
  label?: string;
  className?: string;
}

export const StatusSkeleton: React.FC<StatusSkeletonProps> = ({
  count = 3,
  compact = false,
  showMedia = false,
  label = 'Loading posts',
  className,
}) => (
  <div
    className={['skeleton-stack', className].filter(Boolean).join(' ')}
    role="status"
    aria-busy="true"
    aria-label={label}
  >
    {Array.from({ length: count }, (_, idx) => (
      <div
        key={idx}
        className={`status-card skeleton-status-card${compact ? ' is-compact' : ''}`}
        aria-hidden="true"
      >
        <div className="status-header">
          <span
            className={`skeleton-block skeleton-circle ${compact ? 'skeleton-avatar-sm' : 'skeleton-avatar'}`}
          />
          <div className="skeleton-status-content">
            <div className="skeleton-status-meta">
              <SkeletonLine width={idx % 2 === 0 ? '34%' : '42%'} height={13} />
              <SkeletonLine width={idx % 2 === 0 ? '24%' : '18%'} height={11} />
            </div>
            <div className="skeleton-lines">
              <SkeletonLine width="96%" height={12} />
              <SkeletonLine width={idx % 2 === 0 ? '84%' : '76%'} height={12} />
              {!compact && <SkeletonLine width={idx % 2 === 0 ? '58%' : '66%'} height={12} />}
            </div>
            {showMedia && idx === 0 && <div className="skeleton-block skeleton-media" />}
            <div className="skeleton-status-actions">
              <SkeletonLine width={40} height={14} radius="var(--radius-pill)" />
              <SkeletonLine width={40} height={14} radius="var(--radius-pill)" />
              <SkeletonLine width={40} height={14} radius="var(--radius-pill)" />
              <SkeletonLine width={24} height={14} radius="var(--radius-pill)" />
            </div>
          </div>
        </div>
      </div>
    ))}
  </div>
);

export interface CardSkeletonProps {
  count?: number;
  variant?: 'card' | 'row' | 'compact';
  showAvatar?: boolean;
  lines?: number;
  label?: string;
  className?: string;
}

export const CardSkeleton: React.FC<CardSkeletonProps> = ({
  count = 3,
  variant = 'card',
  showAvatar = false,
  lines = 2,
  label = 'Loading content',
  className,
}) => {
  const itemClass =
    variant === 'row'
      ? 'skeleton-row'
      : variant === 'compact'
        ? 'skeleton-compact-row'
        : 'skeleton-card';

  const lineWidths = ['72%', '92%', '58%', '80%'];

  return (
    <div
      className={['skeleton-stack', variant === 'card' ? 'skeleton-card-stack' : '', className]
        .filter(Boolean)
        .join(' ')}
      role="status"
      aria-busy="true"
      aria-label={label}
    >
      {Array.from({ length: count }, (_, idx) => (
        <div key={idx} className={itemClass} aria-hidden="true">
          {showAvatar && (
            <span
              className={`skeleton-block skeleton-circle ${
                variant === 'compact' ? 'skeleton-avatar-xs' : 'skeleton-avatar-sm'
              }`}
            />
          )}
          <div className="skeleton-card-body">
            {Array.from({ length: lines }, (_, lineIdx) => (
              <SkeletonLine
                key={lineIdx}
                width={lineWidths[(idx + lineIdx) % lineWidths.length]}
                height={lineIdx === 0 ? (variant === 'compact' ? 12 : 14) : 11}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

export interface ProfileHeaderSkeletonProps {
  compact?: boolean;
  label?: string;
  className?: string;
}

export const ProfileHeaderSkeleton: React.FC<ProfileHeaderSkeletonProps> = ({
  compact = false,
  label = 'Loading profile',
  className,
}) => (
  <div
    className={['skeleton-profile-header', compact ? 'is-compact' : '', className]
      .filter(Boolean)
      .join(' ')}
    role="status"
    aria-busy="true"
    aria-label={label}
  >
    <div className="skeleton-block skeleton-profile-banner" aria-hidden="true" />
    <div className="profile-meta-box" aria-hidden="true">
      <div className="profile-top-row">
        <span className="skeleton-block skeleton-circle skeleton-profile-avatar" />
        <SkeletonLine width={96} height={32} radius="var(--radius-pill)" />
      </div>
      <div className="skeleton-lines" style={{ marginTop: 8 }}>
        <SkeletonLine width="44%" height={18} />
        <SkeletonLine width="30%" height={12} />
      </div>
      <div className="skeleton-lines" style={{ marginTop: 14 }}>
        <SkeletonLine width="92%" height={12} />
        <SkeletonLine width="70%" height={12} />
      </div>
      <div className="skeleton-profile-stats">
        <SkeletonLine width={68} height={13} />
        <SkeletonLine width={78} height={13} />
        <SkeletonLine width={82} height={13} />
      </div>
    </div>
  </div>
);
