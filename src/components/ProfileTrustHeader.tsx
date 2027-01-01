import React from 'react';
import {
  Bot,
  Calendar,
  CheckCircle2,
  Info,
  Lock,
  Pencil,
  ShieldAlert,
  Users,
} from 'lucide-react';
import type { Account, Relationship } from '../api/types';
import { useAppPrefs, type SocialGraphTab } from '../state/AppContext';
import { AccountName, RichText } from './RichText';
import {
  ProfilePrimaryActions,
  ProfilePrivateNote,
  ProfileRelationshipToolbar,
} from './ProfileRelationshipExtras';
import { ListeningPill } from './ListeningPill';

const JOIN_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const THEME_SURFACE_HEX: Record<string, string> = {
  sunroom: '#28231c',
  'sunroom-light': '#fffdf6',
  dark: '#161922',
  light: '#ffffff',
  'high-contrast': '#0a0a0a',
};

export function formatJoinDate(iso?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return JOIN_DATE_FORMATTER.format(date);
}

export function parseHexColor(raw: string): [number, number, number] | null {
  const trimmed = raw.trim();
  const shortMatch = /^#([0-9a-f]{3})$/i.exec(trimmed);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('').map((ch) => parseInt(ch + ch, 16));
    return [r, g, b];
  }
  const fullMatch = /^#([0-9a-f]{6})$/i.exec(trimmed);
  if (fullMatch) {
    const hex = fullMatch[1];
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ];
  }
  return null;
}

function channelToLinear(channel: number): number {
  const s = channel / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function getRelativeLuminance([r, g, b]: [number, number, number]): number {
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b);
}

export function getContrastRatio(
  fg: [number, number, number],
  bg: [number, number, number],
): number {
  const l1 = getRelativeLuminance(fg);
  const l2 = getRelativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function resolveThemeKey(theme: string): string {
  if (theme !== 'system') return theme;
  if (typeof document !== 'undefined') {
    const applied = document.documentElement?.dataset?.theme;
    if (applied && applied in THEME_SURFACE_HEX) return applied;
  }
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: light)').matches
  ) {
    return 'sunroom-light';
  }
  return 'sunroom';
}

/**
 * Validates that a custom Mastodon server role hex color meets WCAG AA (4.5:1)
 * against the active theme surface; otherwise callers fall back to theme tokens.
 */
export function hasSufficientRoleContrast(
  color: string | null | undefined,
  theme = 'sunroom',
): boolean {
  if (!color) return false;
  const fg = parseHexColor(color);
  const resolvedTheme = resolveThemeKey(theme);
  const bg = parseHexColor(THEME_SURFACE_HEX[resolvedTheme] ?? THEME_SURFACE_HEX.sunroom);
  if (!fg || !bg) return false;
  return getContrastRatio(fg, bg) >= 4.5;
}

export function formatFamiliarFollowersSummary(accounts: Account[]): string {
  if (accounts.length === 0) return '';
  const nameOf = (a: Account) => a.display_name?.trim() || a.username || a.acct;
  if (accounts.length === 1) {
    return `Followed by ${nameOf(accounts[0])}`;
  }
  if (accounts.length === 2) {
    return `Followed by ${nameOf(accounts[0])} and ${nameOf(accounts[1])}`;
  }
  if (accounts.length === 3) {
    return `Followed by ${nameOf(accounts[0])}, ${nameOf(accounts[1])}, and ${nameOf(accounts[2])}`;
  }
  const remaining = accounts.length - 2;
  return `Followed by ${nameOf(accounts[0])}, ${nameOf(accounts[1])}, and ${remaining} others you follow`;
}

export interface ProfileTrustHeaderProps {
  account: Account;
  rel: Relationship | null;
  isMe: boolean;
  isAuthenticated: boolean;
  relationshipBusy: boolean;
  familiarFollowers?: Account[];
  compact?: boolean;
  onToggleFollow: () => void | Promise<void>;
  onToggleMute: () => void | Promise<void>;
  onToggleBlock: () => void | Promise<void>;
  onRelChange: (next: Relationship) => void;
  onEditProfile?: () => void;
  onOpenAccount: (account: Account) => void;
  onOpenSocialGraph?: (tab: SocialGraphTab) => void;
  activeSocialGraphTab?: SocialGraphTab | null;
  topActions?: React.ReactNode;
  children?: React.ReactNode;
}

export const ProfileTrustHeader: React.FC<ProfileTrustHeaderProps> = ({
  account,
  rel,
  isMe,
  isAuthenticated,
  relationshipBusy,
  familiarFollowers = [],
  compact = false,
  onToggleFollow,
  onToggleMute,
  onToggleBlock,
  onRelChange,
  onEditProfile,
  onOpenAccount,
  onOpenSocialGraph,
  activeSocialGraphTab = null,
  topActions,
  children,
}) => {
  const { prefs } = useAppPrefs();
  const joinDate = formatJoinDate(account.created_at);
  const movedTarget = account.moved ?? null;
  const hasNoticeBanner = Boolean(movedTarget || account.suspended);
  const roles = (account.roles ?? []).filter((r) => r.name?.trim());
  const visibleFamiliar = familiarFollowers.slice(0, 3);
  const familiarSummary = formatFamiliarFollowersSummary(familiarFollowers);

  const headerSrc = account.header_static || account.header;
  const showHeaderBanner = Boolean(account.header && !/\/missing\.png(?:$|\?)/.test(headerSrc));

  return (
    <div>
      {showHeaderBanner && (
        <img
          src={headerSrc}
          alt=""
          className={compact ? 'profile-banner is-compact' : 'profile-banner'}
        />
      )}

      <div className={compact ? 'profile-meta-box is-compact' : 'profile-meta-box'}>
        {movedTarget && (
          <div
            className="profile-moved-banner"
            role="status"
            aria-label={`Account moved to @${movedTarget.acct}`}
          >
            <div className="profile-moved-banner-text">
              <Info size={15} aria-hidden="true" className="profile-moved-icon" />
              <span>
                Account moved to{' '}
                <strong className="profile-moved-handle">@{movedTarget.acct}</strong>
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm profile-moved-action"
              aria-label={`Go to new profile @${movedTarget.acct}`}
              onClick={() => onOpenAccount(movedTarget)}
            >
              Go to new profile
            </button>
          </div>
        )}

        {account.suspended && (
          <div
            className="profile-suspended-banner"
            role="status"
            aria-label="This account has been suspended"
          >
            <ShieldAlert size={15} aria-hidden="true" />
            <span>This account has been suspended.</span>
          </div>
        )}

        <div
          className={`profile-top-row ${compact ? 'is-compact' : ''} ${
            !showHeaderBanner || hasNoticeBanner ? 'no-banner-overlap' : ''
          }`.trim()}
        >
          <img
            src={account.avatar_static || account.avatar}
            alt=""
            className={compact ? 'avatar profile-avatar-compact' : 'avatar avatar-lg'}
          />
          <div className={compact ? 'profile-top-actions is-compact' : 'profile-top-actions'}>
            {topActions}
            {!compact && isMe && isAuthenticated && onEditProfile && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={onEditProfile}
              >
                <Pencil size={14} aria-hidden="true" />
                Edit profile
              </button>
            )}
            {!isMe && rel && isAuthenticated && (
              <ProfilePrimaryActions
                account={account}
                rel={rel}
                busy={relationshipBusy}
                onToggleFollow={onToggleFollow}
                compact={compact}
              />
            )}
          </div>
        </div>

        <div className="profile-name-row">
          {compact ? (
            <div className="profile-display-name is-compact">
              <AccountName name={account.display_name || account.username} emojis={account.emojis} />
            </div>
          ) : (
            <h2 className="profile-display-name">
              <AccountName name={account.display_name || account.username} emojis={account.emojis} />
            </h2>
          )}

          {(account.locked || account.bot || account.group || account.suspended || roles.length > 0) && (
            <div className="profile-badges" aria-label="Account badges">
              {account.locked && (
                <span
                  className="profile-badge"
                  title="Private account — follow requests require approval"
                  aria-label="Private account"
                >
                  <Lock size={11} aria-hidden="true" />
                  Private
                </span>
              )}
              {account.bot && (
                <span
                  className="profile-badge"
                  title="Automated account"
                  aria-label="Automated account"
                >
                  <Bot size={11} aria-hidden="true" />
                  Automated
                </span>
              )}
              {account.group && (
                <span
                  className="profile-badge"
                  title="Group account"
                  aria-label="Group account"
                >
                  <Users size={11} aria-hidden="true" />
                  Group
                </span>
              )}
              {account.suspended && (
                <span
                  className="profile-badge is-suspended"
                  title="Suspended account"
                  aria-label="Suspended account"
                >
                  Suspended
                </span>
              )}
              {roles.map((role) => {
                const useCustomColor = hasSufficientRoleContrast(role.color, prefs.theme);
                return (
                  <span
                    key={role.id || role.name}
                    className="profile-badge profile-role-badge"
                    style={
                      useCustomColor
                        ? { color: role.color, borderColor: role.color }
                        : undefined
                    }
                    title={`Server role: ${role.name}`}
                    aria-label={`Role: ${role.name}`}
                  >
                    {role.name}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <div className={compact ? 'profile-handle is-compact' : 'profile-handle'}>
          @{account.acct}
        </div>

        {!isMe && rel && isAuthenticated && (
          <ProfileRelationshipToolbar
            account={account}
            rel={rel}
            onRelChange={onRelChange}
            onToggleMute={onToggleMute}
            onToggleBlock={onToggleBlock}
            busy={relationshipBusy}
            compact={compact}
          />
        )}

        <div className={compact ? 'profile-bio is-compact' : 'profile-bio'}>
          <RichText html={account.note} emojis={account.emojis} />
        </div>

        {prefs.fediscrobbleEnabled && prefs.fediscrobbleShowOnProfiles && (
          <ListeningPill
            fields={account.fields}
            note={account.note}
            variant="profile"
            showArtwork={prefs.fediscrobbleShowArtwork}
            requireVerified={prefs.fediscrobbleRequireVerified}
            followingOnly={prefs.fediscrobbleFollowingOnly}
            isKnownFollowing={isMe ? true : rel ? rel.following : false}
          />
        )}

        <div className={compact ? 'profile-stats-row is-compact' : 'profile-stats-row'}>
          {onOpenSocialGraph ? (
            <button
              type="button"
              className={`profile-stat-btn ${activeSocialGraphTab === 'following' ? 'is-active' : ''}`.trim()}
              aria-label={`View ${account.following_count} accounts ${account.display_name || account.username} follows`}
              aria-pressed={activeSocialGraphTab === 'following'}
              onClick={() => onOpenSocialGraph('following')}
            >
              <strong className="profile-stat-value">{account.following_count}</strong> following
            </button>
          ) : (
            <span>
              <strong className="profile-stat-value">{account.following_count}</strong> following
            </span>
          )}
          {onOpenSocialGraph ? (
            <button
              type="button"
              className={`profile-stat-btn ${activeSocialGraphTab === 'followers' ? 'is-active' : ''}`.trim()}
              aria-label={`View ${account.followers_count} followers of ${account.display_name || account.username}`}
              aria-pressed={activeSocialGraphTab === 'followers'}
              onClick={() => onOpenSocialGraph('followers')}
            >
              <strong className="profile-stat-value">{account.followers_count}</strong> followers
            </button>
          ) : (
            <span>
              <strong className="profile-stat-value">{account.followers_count}</strong> followers
            </span>
          )}
          {!compact && (
            <span>
              <strong className="profile-stat-value">{account.statuses_count}</strong> posts
            </span>
          )}
          {joinDate && (
            <span className="profile-joined">
              <Calendar size={13} aria-hidden="true" />
              <time dateTime={account.created_at}>Joined {joinDate}</time>
            </span>
          )}
        </div>

        {familiarFollowers.length > 0 && (
          <div className="profile-familiar-followers" aria-label={familiarSummary}>
            <div className="profile-familiar-avatars" aria-hidden="true">
              {visibleFamiliar.map((follower) => (
                <img
                  key={follower.id}
                  src={follower.avatar_static || follower.avatar}
                  alt=""
                  className="profile-familiar-avatar"
                />
              ))}
            </div>
            <span className="profile-familiar-text">{familiarSummary}</span>
          </div>
        )}

        {account.fields.length > 0 && (
          <div className="profile-fields">
            {account.fields.map((f, i) => (
              <div
                key={i}
                className="profile-field-row"
                style={compact ? { fontSize: '0.8rem' } : undefined}
              >
                <span style={{ color: 'var(--text-muted)', fontWeight: compact ? 500 : 600 }}>
                  {f.name}
                </span>
                <span className={f.verified_at ? 'verified-badge' : ''}>
                  {f.verified_at && (
                    <CheckCircle2
                      size={compact ? 13 : 14}
                      aria-label={compact ? 'Verified link' : 'Verified'}
                    />
                  )}
                  <RichText html={f.value} emojis={account.emojis} />
                </span>
              </div>
            ))}
          </div>
        )}

        {!isMe && rel && (
          <ProfilePrivateNote account={account} rel={rel} onRelChange={onRelChange} />
        )}

        {children}
      </div>
    </div>
  );
};
