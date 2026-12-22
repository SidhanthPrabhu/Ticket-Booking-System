'use client';
import { useState } from 'react';
import { api } from './api';
import { IconExternal } from './ui';
import type { PolicyAnswer } from '../../../packages/contracts/src/policy';

const STARTER_QUESTIONS = [
  'How long does a ticket hold last?',
  'How many tickets can I buy for one show?',
  'Is a phone number required at checkout?',
  'What happens if payment finishes after a hold expires?',
];

export default function PolicyAssistant({
  canAsk = true,
  onRequestSignIn,
}: {
  canAsk?: boolean;
  onRequestSignIn?: () => void;
}) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<PolicyAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submitQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    setQuestion(trimmed);
    setBusy(true);
    setError('');
    setAnswer(null);
    try {
      setAnswer(
        await api<PolicyAnswer>('/policies/questions', {
          method: 'POST',
          body: JSON.stringify({ question: trimmed }),
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Policy help is unavailable.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel policy-assistant" aria-labelledby="policy-heading">
      <h1 id="policy-heading">TicketFlow policy help</h1>
      <p className="muted">
        Key box-office rules and versioned policy citations. Every answer cites immutable source
        passages and abstains when no approved policy covers the question.
      </p>
      <div className="policy-highlights" aria-label="Key booking rules">
        <div>
          <strong>10-minute seat holds</strong>
          <p>Holds follow the server clock and cannot be extended by refreshing or verification.</p>
        </div>
        <div>
          <strong>6-ticket limit per show</strong>
          <p>Confirmed tickets and active holds count together toward the 6-ticket cap.</p>
        </div>
        <div>
          <strong>Immutable contact snapshot</strong>
          <p>Checkout requires a phone number with country code and saves it with the booking.</p>
        </div>
        <div>
          <strong>Simulated settlement</strong>
          <p>Payment and late-success compensation are simulated; no real money is charged.</p>
        </div>
      </div>
      {canAsk ? (
        <>
          <div className="starter-chips" aria-label="Common policy questions">
            {STARTER_QUESTIONS.map((sample) => (
              <button
                key={sample}
                type="button"
                className="starter-chip"
                disabled={busy}
                onClick={() => void submitQuestion(sample)}
              >
                {sample}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitQuestion(question);
            }}
          >
            <label htmlFor="policy-question">Policy question</label>
            <textarea
              id="policy-question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              required
              maxLength={1000}
              rows={3}
              placeholder="How long does a ticket hold last?"
            />
            <p className="small muted">
              Keep personal details, booking references and passwords out of your question.
            </p>
            <div>
              <button type="submit" className="primary" disabled={busy || !question.trim()}>
                {busy ? 'Finding policy passages…' : 'Ask about policies'}
              </button>
            </div>
          </form>
          {error && (
            <p role="alert" className="alert">
              {error} Manual booking remains available.
            </p>
          )}
          {answer && (
            <div aria-live="polite">
              <p role="status">{answer.message}</p>
              {answer.citations.length > 0 && (
                <p className="small muted">
                  Collection: {answer.collection_revision}.{' '}
                  {answer.mode === 'SYNTHESIZED'
                    ? 'Grounded synthesis verified against the approved source passages below.'
                    : 'Verified source passages with immutable revision links.'}
                </p>
              )}
              {answer.mode === 'SYNTHESIZED' && answer.claims.length > 0 && (
                <div className="policy-summary">
                  <h2>Grounded summary</h2>
                  <ul>
                    {answer.claims.map((claim, index) => (
                      <li key={index}>
                        {claim.text}{' '}
                        <span className="small muted">[{claim.citation_ids.join(', ')}]</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {answer.citations.map((c) => (
                <article key={c.chunk_id} className="policy-passage">
                  <h3>
                    {c.title} — {c.heading}
                  </h3>
                  <blockquote>{c.passage}</blockquote>
                  <a href={c.url} target="_blank" rel="noopener noreferrer">
                    Read source and version — {c.policy_id}, revision {c.policy_revision}
                    <IconExternal />
                  </a>
                </article>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="demo-callout">
          <p className="small muted">
            Sign in with a buyer account to ask custom policy questions and inspect cited passages.
          </p>
          {onRequestSignIn && (
            <div>
              <button type="button" className="primary" onClick={onRequestSignIn}>
                Sign in to ask a policy question
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
