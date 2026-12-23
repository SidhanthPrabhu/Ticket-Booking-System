'use client';
import { useEffect, useState } from 'react';
import { api } from './api';
import { IconExternal } from './ui';
import type { PolicyAnswer, PolicyScopeOption } from '../../../packages/contracts/src/policy';

const GLOBAL_STARTER_QUESTIONS = [
  'How long does a ticket hold last?',
  'How many tickets can I buy for one show?',
  'Is a phone number required at checkout?',
  'What happens if payment finishes after a hold expires?',
];

const VENUE_STARTER_QUESTIONS = [
  'What bags or backpacks are allowed inside?',
  'Is wheelchair seating and step-free access available?',
  'Can I leave and re-enter the venue?',
  'Where can I park or arrive by transit?',
];

const EVENT_STARTER_QUESTIONS = [
  'What is the age requirement and ID policy for this event?',
  'What happens if I arrive late after the show starts?',
  'Is photography or phone recording allowed?',
  'What happens if the event is rescheduled?',
];

export default function PolicyAssistant({
  canAsk = true,
  onRequestSignIn,
}: {
  canAsk?: boolean;
  onRequestSignIn?: () => void;
}) {
  const [question, setQuestion] = useState('');
  const [scopes, setScopes] = useState<PolicyScopeOption[]>([]);
  const [selectedScopeKey, setSelectedScopeKey] = useState<string>('GLOBAL');
  const [answer, setAnswer] = useState<PolicyAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api<{ revision: string | null; scopes: PolicyScopeOption[] }>('/policies/scopes')
      .then((res) => {
        if (active && Array.isArray(res.scopes)) setScopes(res.scopes);
      })
      .catch(() => {
        /* Scopes are optional; global search remains available. */
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedScope =
    selectedScopeKey === 'GLOBAL'
      ? undefined
      : scopes.find((s) => `${s.kind}:${s.id}` === selectedScopeKey);

  const starterQuestions =
    selectedScope?.kind === 'VENUE'
      ? VENUE_STARTER_QUESTIONS
      : selectedScope?.kind === 'EVENT'
        ? EVENT_STARTER_QUESTIONS
        : GLOBAL_STARTER_QUESTIONS;

  const venueScopes = scopes.filter((s) => s.kind === 'VENUE');
  const eventScopes = scopes.filter((s) => s.kind === 'EVENT');

  async function submitQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    setQuestion(trimmed);
    setBusy(true);
    setError('');
    setAnswer(null);
    try {
      const payload = selectedScope
        ? { question: trimmed, scope: { kind: selectedScope.kind, id: selectedScope.id } }
        : { question: trimmed };
      setAnswer(
        await api<PolicyAnswer>('/policies/questions', {
          method: 'POST',
          body: JSON.stringify(payload),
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
        Hybrid lexical + semantic policy search over versioned platform, venue, and event rules.
        Every answer cites immutable source passages and abstains when no approved policy covers the
        question.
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
          <strong>Venue &amp; event policies</strong>
          <p>
            Select a venue or event below for scoped bag, accessibility, re-entry, and parking
            rules.
          </p>
        </div>
        <div>
          <strong>Simulated settlement</strong>
          <p>Payment and late-success compensation are simulated; no real money is charged.</p>
        </div>
      </div>
      {canAsk ? (
        <>
          {scopes.length > 0 && (
            <div className="field">
              <label htmlFor="policy-scope">Policy scope</label>
              <select
                id="policy-scope"
                value={selectedScopeKey}
                onChange={(e) => {
                  setSelectedScopeKey(e.target.value);
                  setAnswer(null);
                }}
                disabled={busy}
              >
                <option value="GLOBAL">All TicketFlow platform policies (Global)</option>
                {venueScopes.length > 0 && (
                  <optgroup label="Venues">
                    {venueScopes.map((s) => (
                      <option key={`${s.kind}:${s.id}`} value={`${s.kind}:${s.id}`}>
                        Venue: {s.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {eventScopes.length > 0 && (
                  <optgroup label="Events">
                    {eventScopes.map((s) => (
                      <option key={`${s.kind}:${s.id}`} value={`${s.kind}:${s.id}`}>
                        Event: {s.label}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          )}
          <div className="starter-chips" aria-label="Common policy questions">
            {starterQuestions.map((sample) => (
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
              placeholder={
                selectedScope
                  ? `Ask about ${selectedScope.label} or global TicketFlow policies…`
                  : 'How long does a ticket hold last?'
              }
            />
            <p className="small muted">
              Keep personal details, booking references and passwords out of your question.
            </p>
            <div>
              <button type="submit" className="primary" disabled={busy || !question.trim()}>
                {busy ? 'Searching policies…' : 'Ask about policies'}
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
                  Collection: {answer.collection_revision}
                  {answer.retrieval ? ` · Retrieval: ${answer.retrieval.strategy}` : ''}.{' '}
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
                    {c.title} — {c.heading} <span className="small muted">[{c.scope.kind}]</span>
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
