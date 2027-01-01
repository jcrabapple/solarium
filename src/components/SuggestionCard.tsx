import React from 'react';
import { X } from 'lucide-react';
import type { Account, Relationship, Suggestion, SuggestionSource } from '../api/types';
import { Avatar } from './Avatar';
import { AccountName, RichText } from './RichText';

export function formatSuggestionSource(
  source: SuggestionSource,
  sources?: SuggestionSource[],
): string {
  const primary = source || sources?.[0] || '';
  switch (primary) {
    case 'staff':
    case 'featured':
      return 'Featured by staff';
    case 'global':
    case 'most_followed':
      return 'Popular on server';
    case 'past_interactions':
    case 'most_interactions':
      return 'From your past interactions';
    case 'similar_to_recently_followed':
      return 'Similar to people you follow';
    case 'friends_of_friends':
      return 'Followed by people you follow';
    default:
      return 'Recommended for you';
  }
}

export interface SuggestionCardProps {
  suggestion: Suggestion;
  relationship?: Relationship;
  followBusy?: boolean;
  compact?: boolean;
  onFollowToggle: (account: Account) => void;
  onDismiss: (account: Account) => void;
  onOpenProfile: (accountId: string) => void;
}

export const SuggestionCard: React.FC<SuggestionCardProps> = React.memo(
  ({
    suggestion,
    relationship,
    followBusy = false,
    compact = false,
    onFollowToggle,
    onDismiss,
    onOpenProfile,
  }) => {
    const { account, source, sources } = suggestion;
    const displayName = account.display_name || account.username;
    const sourceLabel = formatSuggestionSource(source, sources);
    const isFollowing = Boolean(relationship?.following);
    const isRequested = Boolean(relationship?.requested);
    const followLabel = isFollowing ? 'Following' : isRequested ? 'Requested' : 'Follow';
    const hasBio = Boolean(account.note && account.note.replace(/<[^>]+>/g, '').trim().length > 0);

    return (
      <article className={`suggestion-card${compact ? ' suggestion-card-compact' : ''}`}>
        <button
          type="button"
          className="suggestion-card-avatar-btn"
          aria-label={`View profile of ${displayName}`}
          onClick={() => onOpenProfile(account.id)}
        >
          <Avatar
            src={account.avatar_static || account.avatar}
            className="avatar suggestion-card-avatar"
            alt=""
          />
        </button>

        <div className="suggestion-card-body">
          <div className="suggestion-card-header">
            <div className="suggestion-card-identity">
              <div className="suggestion-card-name-row">
                <button
                  type="button"
                  className="suggestion-card-name-btn"
                  onClick={() => onOpenProfile(account.id)}
                >
                  <AccountName name={displayName} emojis={account.emojis} />
                </button>
                <span className="suggestion-card-handle">@{account.acct}</span>
              </div>
              <div className="suggestion-card-source">{sourceLabel}</div>
            </div>

            <div className="suggestion-card-actions">
              <button
                type="button"
                className={`btn btn-sm ${isFollowing || isRequested ? '' : 'btn-primary'} ${followBusy ? 'is-pending' : ''}`.trim()}
                aria-pressed={isFollowing || isRequested}
                aria-busy={followBusy || undefined}
                disabled={followBusy}
                onClick={() => onFollowToggle(account)}
              >
                {followLabel}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm suggestion-dismiss-btn"
                aria-label={`Dismiss suggestion for ${displayName}`}
                title="Dismiss suggestion"
                onClick={() => onDismiss(account)}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          </div>

          {hasBio && (
            <RichText
              html={account.note}
              emojis={account.emojis}
              className="suggestion-card-bio"
            />
          )}
        </div>
      </article>
    );
  },
);

SuggestionCard.displayName = 'SuggestionCard';
