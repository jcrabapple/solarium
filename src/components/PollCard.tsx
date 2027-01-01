import React, { useState } from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import type { Poll } from '../api/types';
import { useAppActions, useAppSession } from '../state/AppContext';
import { AccountName } from './RichText';
import { SemanticGroup } from './SemanticGroup';
import { SemanticIcon } from './SemanticIcon';

interface PollCardProps {
  poll: Poll;
  onUpdated: (poll: Poll) => void;
}

export const PollCard: React.FC<PollCardProps> = ({ poll, onUpdated }) => {
  const { client } = useAppSession();
  const { announce } = useAppActions();
  const [selected, setSelected] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const showResults = poll.expired || Boolean(poll.voted) || !client?.isAuthenticated;
  const total = Math.max(1, poll.voters_count ?? poll.votes_count);

  const toggleChoice = (idx: number) => {
    if (poll.multiple) {
      setSelected((prev) => (prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]));
    } else {
      setSelected([idx]);
    }
  };

  const handleVote = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!client?.isAuthenticated || selected.length === 0) return;
    setSubmitting(true);
    try {
      const next = await client.votePoll(poll.id, selected);
      onUpdated(next);
      announce('Poll vote recorded');
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not submit vote');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="poll-card" onClick={(e) => e.stopPropagation()}>
      {showResults ? (
        <SemanticGroup label="Poll results" style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          {poll.options.map((opt, idx) => {
            const count = opt.votes_count ?? 0;
            const pct = poll.votes_count > 0 ? Math.round((count / total) * 100) : 0;
            const isOwn = poll.own_votes?.includes(idx);
            return (
              <div key={idx} className="poll-result-row">
                <div className="poll-result-bar" style={{ width: `${pct}%` }} aria-hidden="true" />
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: isOwn ? 700 : 500 }}>
                  {isOwn && (
                    <SemanticIcon
                      icon={CheckCircle2}
                      size={15}
                      color="var(--accent-text)"
                      label="Your vote"
                    />
                  )}
                  <AccountName name={opt.title} emojis={poll.emojis} />
                </span>
                <span style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{pct}%</span>
              </div>
            );
          })}
        </SemanticGroup>
      ) : (
        <form onSubmit={handleVote} style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          <div
            role={poll.multiple ? 'group' : 'radiogroup'}
            aria-label={poll.multiple ? 'Poll options (choose one or more)' : 'Poll options'}
            style={{ display: 'flex', flexDirection: 'column', gap: 7 }}
          >
            {poll.options.map((opt, idx) => {
              const picked = selected.includes(idx);
              return (
                <button
                  key={idx}
                  type="button"
                  role={poll.multiple ? 'checkbox' : 'radio'}
                  aria-checked={picked}
                  className={`poll-option-btn ${picked ? 'is-picked' : ''}`}
                  onClick={() => toggleChoice(idx)}
                >
                  {picked ? (
                    <CheckCircle2 size={16} color="var(--accent-text)" aria-hidden="true" />
                  ) : (
                    <Circle size={16} color="var(--text-muted)" aria-hidden="true" />
                  )}
                  <span>
                    <AccountName name={opt.title} emojis={poll.emojis} />
                  </span>
                </button>
              );
            })}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={selected.length === 0 || submitting}
            >
              {submitting ? 'Voting…' : 'Vote'}
            </button>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {poll.votes_count} votes
            </span>
          </div>
        </form>
      )}
      {showResults && (
        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', gap: 10 }}>
          <span>{poll.votes_count} votes</span>
          <span>•</span>
          <span>{poll.expired ? 'Final results' : 'Open poll'}</span>
        </div>
      )}
    </div>
  );
};
