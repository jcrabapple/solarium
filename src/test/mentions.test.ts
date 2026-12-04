import { describe, expect, it } from 'vitest';
import type { Account } from '../api/types';
import { findActiveMention, rankMentionCandidates } from '../components/MentionTextarea';
import type { MentionCandidate } from '../state/AppContext';

function makeAcc(id: string, username: string, displayName: string): Account {
  return {
    id,
    username,
    acct: `${username}@example.social`,
    display_name: displayName,
    locked: false,
    bot: false,
    created_at: '2025-01-01T00:00:00Z',
    note: '',
    url: `https://example.social/@${username}`,
    avatar: '',
    avatar_static: '',
    header: '',
    header_static: '',
    followers_count: 1,
    following_count: 1,
    statuses_count: 1,
    emojis: [],
    fields: [],
  };
}

describe('Mention autocomplete helpers', () => {
  it('detects active @mentions at caret and ignores email addresses', () => {
    expect(findActiveMention('Hey @el', 7)).toEqual({ start: 4, end: 7, query: 'el' });
    expect(findActiveMention('@', 1)).toEqual({ start: 0, end: 1, query: '' });
    expect(findActiveMention('Hi @josh@masto.byrd', 19)).toEqual({
      start: 3,
      end: 19,
      query: 'josh@masto.byrd',
    });
    expect(findActiveMention('Email me at foo@bar.com', 23)).toBeNull();
  });

  it('prioritizes mutuals, then following, then followers, then other accounts', () => {
    const candidates: MentionCandidate[] = [
      { account: makeAcc('4', 'alex_stranger', 'Alex Stranger'), following: false, followedBy: false },
      { account: makeAcc('3', 'alex_follower', 'Alex Follower'), following: false, followedBy: true },
      { account: makeAcc('2', 'alex_following', 'Alex Following'), following: true, followedBy: false },
      { account: makeAcc('1', 'alex_mutual', 'Alex Mutual'), following: true, followedBy: true },
    ];

    const ranked = rankMentionCandidates(candidates, 'alex');
    expect(ranked.map((r) => r.account.id)).toEqual(['1', '2', '3', '4']);
  });
});
