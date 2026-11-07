'use client';
import { useState } from 'react';
import { api } from './api';
import type { PolicyAnswer } from '../../../packages/contracts/src/policy';

export default function PolicyAssistant() {
  const [question, setQuestion] = useState(''),
    [answer, setAnswer] = useState<PolicyAnswer | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <section className="card policy-assistant" aria-labelledby="policy-heading">
      <h2 id="policy-heading">TicketFlow policy help</h2>
      <p>
        Ask about holds, limits or checkout. Answers show approved source passages. Live
        availability and booking actions use the existing booking flow.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          setAnswer(null);
          try {
            setAnswer(
              await api<PolicyAnswer>('/policies/questions', {
                method: 'POST',
                body: JSON.stringify({ question }),
              }),
            );
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Policy help is unavailable.');
          } finally {
            setBusy(false);
          }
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
        <p>Keep personal details, booking references and passwords out of your question.</p>
        <button type="submit" disabled={busy || !question.trim()}>
          {busy ? 'Finding policy passages…' : 'Ask about policies'}
        </button>
      </form>
      {error && <p role="alert">{error} Manual booking remains available.</p>}
      {answer && (
        <div aria-live="polite">
          <p role="status">{answer.message}</p>
          {answer.citations.length > 0 && (
            <p>
              Collection: {answer.collection_revision}. Source extracts; local model evaluation is
              pending.
            </p>
          )}
          {answer.citations.map((c) => (
            <article key={c.chunk_id} className="policy-passage">
              <h3>
                {c.title} — {c.heading}
              </h3>
              <blockquote>{c.passage}</blockquote>
              <a href={c.url} target="_blank" rel="noopener noreferrer">
                Read source and version — {c.policy_id}, revision {c.policy_revision}
              </a>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
