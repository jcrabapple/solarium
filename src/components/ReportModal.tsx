import React, { useEffect, useRef, useState } from 'react';
import { Flag } from 'lucide-react';
import type { InstanceRule, ReportCategory } from '../api/types';
import { useAppActions, useAppModals, useAppSession } from '../state/AppContext';
import { htmlToPlainText } from '../utils/html';
import { ModalShell } from './ModalShell';
import { AccountName } from './RichText';
import '../styles/features/modals.css';

export const ReportModal: React.FC = () => {
  const { client } = useAppSession();
  const { closeReportModal, announce } = useAppActions();
  const { reportTarget } = useAppModals();
  const selectRef = useRef<HTMLSelectElement>(null);

  const [category, setCategory] = useState<ReportCategory>('spam');
  const [rules, setRules] = useState<InstanceRule[]>([]);
  const [selectedRuleIds, setSelectedRuleIds] = useState<Set<string>>(new Set());
  const [comment, setComment] = useState('');
  const [forward, setForward] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!reportTarget) return;
    setCategory(reportTarget.status ? 'violation' : 'spam');
    setSelectedRuleIds(new Set());
    setComment('');
    setForward(reportTarget.account.acct.includes('@'));
    if (client) {
      void client
        .getInstanceRules()
        .then(setRules)
        .catch(() => setRules([]));
    }
  }, [reportTarget, client]);

  if (!reportTarget || !client?.isAuthenticated) return null;

  const { account, status } = reportTarget;
  const isRemote = account.acct.includes('@');

  const toggleRule = (ruleId: string) => {
    setSelectedRuleIds((prev) => {
      const next = new Set(prev);
      if (next.has(ruleId)) next.delete(ruleId);
      else next.add(ruleId);
      return next;
    });
  };

  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await client.createReport({
        account_id: account.id,
        category,
        comment: comment.trim() || undefined,
        forward: isRemote ? forward : false,
        status_ids: status ? [status.id] : undefined,
        rule_ids:
          category === 'violation' && selectedRuleIds.size > 0
            ? Array.from(selectedRuleIds)
            : undefined,
      });
      closeReportModal();
      announce(`Submitted report for @${account.acct}`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to submit report');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      onClose={closeReportModal}
      titleId="report-modal-title"
      icon={<Flag size={18} color="var(--danger-color)" aria-hidden="true" />}
      title={
        <span>
          Report <AccountName name={account.display_name || `@${account.username}`} emojis={account.emojis} />
        </span>
      }
      subtitle={`@${account.acct}`}
      closeLabel="Close report dialog"
      initialFocusRef={selectRef}
      onSubmit={handleSubmit}
      footer={
        <div className="modal-footer-actions">
          <button type="button" className="btn btn-sm" onClick={closeReportModal}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
            {submitting ? 'Submitting…' : 'Submit report'}
          </button>
        </div>
      }
    >
      {status && (
        <div
          style={{
            padding: 10,
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-surface-elevated)',
            border: '1px solid var(--border-subtle)',
            fontSize: '0.84rem',
            color: 'var(--text-secondary)',
          }}
        >
          {htmlToPlainText(status.content).slice(0, 200) || '(Media or poll post)'}
        </div>
      )}

      <div>
        <label htmlFor="report-category" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>
          Reason for report
        </label>
        <select
          ref={selectRef}
          id="report-category"
          className="select"
          value={category}
          onChange={(e) => setCategory(e.target.value as ReportCategory)}
        >
          <option value="spam">Spam or unsolicited promotion</option>
          <option value="violation">Breaks server rules</option>
          <option value="legal">Illegal content</option>
          <option value="other">Other issue</option>
        </select>
      </div>

      {category === 'violation' && rules.length > 0 && (
        <fieldset style={{ border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', padding: 10, margin: 0 }}>
          <legend style={{ fontSize: '0.8rem', fontWeight: 600, padding: '0 4px' }}>
            Which server rules were broken?
          </legend>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {rules.map((rule) => (
              <label key={rule.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: '0.82rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={selectedRuleIds.has(rule.id)}
                  onChange={() => toggleRule(rule.id)}
                  style={{ marginTop: 3 }}
                />
                <span>{rule.text}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <div>
        <label htmlFor="report-comment" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 4 }}>
          Additional context for moderators (optional)
        </label>
        <textarea
          id="report-comment"
          className="textarea"
          style={{ minHeight: 84 }}
          placeholder="Explain what happened or include links…"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </div>

      {isRemote && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem' }}>
          <input
            type="checkbox"
            checked={forward}
            onChange={(e) => setForward(e.target.checked)}
          />
          <span>Forward an anonymized copy of this report to {account.acct.split('@')[1]}</span>
        </label>
      )}
    </ModalShell>
  );
};
