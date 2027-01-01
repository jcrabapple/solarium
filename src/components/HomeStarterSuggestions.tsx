import React, { useCallback, useRef, useState } from 'react';
import type { Account, Relationship, Suggestion } from '../api/types';
import { useAppActions, useAppSession } from '../state/AppContext';
import { useAsyncViewState } from '../state/useAsyncViewState';
import { CardSkeleton } from './Skeleton';
import { SuggestionCard } from './SuggestionCard';

export interface HomeStarterSuggestionsProps {
  heading: string;
  detail: string;
}

export const HomeStarterSuggestions: React.FC<HomeStarterSuggestionsProps> = ({
  heading,
  detail,
}) => {
  const { client } = useAppSession();
  const { navigate, announce } = useAppActions();

  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [relationships, setRelationships] = useState<Record<string, Relationship>>({});
  const [followBusy, setFollowBusy] = useState<Record<string, boolean>>({});
  const suggestionsRef = useRef<Suggestion[]>(suggestions);
  suggestionsRef.current = suggestions;

  const canFetch = Boolean(client?.isAuthenticated && typeof client.getSuggestions === 'function');

  const suggestionsState = useAsyncViewState(
    async () => {
      if (!client || !client.isAuthenticated || typeof client.getSuggestions !== 'function') {
        return { suggestions: [] as Suggestion[], relationships: {} as Record<string, Relationship> };
      }
      const nextSuggestions = (await client.getSuggestions({ limit: 5 })).slice(0, 5);
      const ids = nextSuggestions.map((item) => item.account.id);
      let relMap: Record<string, Relationship> = {};
      if (ids.length > 0 && typeof client.getRelationships === 'function') {
        try {
          const rels = await client.getRelationships(ids);
          relMap = Object.fromEntries(rels.map((r) => [r.id, r]));
        } catch {
          // Non-fatal: render suggestions with default relationship state
        }
      }
      return { suggestions: nextSuggestions, relationships: relMap };
    },
    [client],
    {
      enabled: canFetch,
      onSuccess: (result) => {
        setSuggestions(result.suggestions);
        setRelationships(result.relationships);
      },
      onError: () => {
        // Gracefully ignore 404/405/501 or transient errors on the empty Home starter card
        setSuggestions([]);
      },
    },
  );

  const handleFollowToggle = useCallback(
    async (account: Account) => {
      if (!client?.isAuthenticated) return;
      const currentRel = relationships[account.id];
      const nextFollow = !(currentRel?.following || currentRel?.requested);
      const displayName = account.display_name || account.username;

      setFollowBusy((prev) => ({ ...prev, [account.id]: true }));
      try {
        const updated = await client.followAccount(account.id, nextFollow);
        setRelationships((prev) => ({ ...prev, [account.id]: updated }));
        announce(
          updated.following
            ? `Following ${displayName}`
            : updated.requested
              ? `Follow request sent to ${displayName}`
              : `Unfollowed ${displayName}`,
        );
      } catch (err) {
        announce(err instanceof Error ? err.message : 'Could not update follow status');
      } finally {
        setFollowBusy((prev) => ({ ...prev, [account.id]: false }));
      }
    },
    [client, relationships, announce],
  );

  const handleDismiss = useCallback(
    async (account: Account) => {
      if (!client?.isAuthenticated) return;
      const displayName = account.display_name || account.username;
      const prevList = suggestionsRef.current;
      const removedIndex = prevList.findIndex((item) => item.account.id === account.id);
      if (removedIndex === -1) return;
      const removedItem = prevList[removedIndex];

      setSuggestions((prev) => prev.filter((item) => item.account.id !== account.id));
      announce(`Dismissed suggestion for ${displayName}`);

      try {
        await client.dismissSuggestion(account.id);
      } catch {
        setSuggestions((prev) => {
          if (prev.some((item) => item.account.id === account.id)) return prev;
          const next = [...prev];
          const insertAt = Math.min(removedIndex, next.length);
          next.splice(insertAt, 0, removedItem);
          return next;
        });
        announce(`Could not dismiss suggestion for ${displayName}. Please try again.`);
      }
    },
    [client, announce],
  );

  const handleOpenProfile = useCallback(
    (accountId: string) => {
      navigate({ view: 'profile', accountId });
    },
    [navigate],
  );

  return (
    <div className="home-empty-starter">
      <div className="home-empty-starter-intro">
        <p style={{ margin: 0, fontWeight: 600 }}>{heading}</p>
        <p style={{ marginTop: 6, fontSize: '0.86rem', color: 'var(--text-muted)' }}>
          {detail}
        </p>
      </div>

      <section className="home-starter-card" aria-label="Who to follow">
        <div className="home-starter-card-header">
          <div>
            <h2 className="home-starter-card-title">Who to follow</h2>
            <p className="home-starter-card-subtitle">
              Follow a few accounts to populate your Home timeline.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => navigate({ view: 'explore', tab: 'suggestions' })}
          >
            Explore more people
          </button>
        </div>

        {canFetch && suggestionsState.loading ? (
          <CardSkeleton count={3} variant="card" lines={2} label="Loading suggested accounts" />
        ) : suggestions.length > 0 ? (
          <div className="explore-suggestions-list">
            {suggestions.map((item) => (
              <SuggestionCard
                key={item.account.id}
                suggestion={item}
                relationship={relationships[item.account.id]}
                followBusy={Boolean(followBusy[item.account.id])}
                compact
                onFollowToggle={(acc) => void handleFollowToggle(acc)}
                onDismiss={(acc) => void handleDismiss(acc)}
                onOpenProfile={handleOpenProfile}
              />
            ))}
          </div>
        ) : (
          <div
            className="home-starter-card-footer"
            style={{ justifyContent: 'space-between', alignItems: 'center' }}
          >
            <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              Browse personalized suggestions and trending posts in Explore.
            </span>
          </div>
        )}
      </section>
    </div>
  );
};
