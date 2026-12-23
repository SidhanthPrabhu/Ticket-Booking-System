import { notFound } from 'next/navigation';
import {
  POLICY_SLUG_PATTERN,
  type PolicyCitation,
} from '../../../../../../packages/contracts/src/policy';

export const dynamic = 'force-dynamic';
export default async function PolicyPassage({
  params,
}: {
  params: Promise<{ revision: string; chunk: string }>;
}) {
  const { revision, chunk } = await params;
  if (!POLICY_SLUG_PATTERN.test(revision) || !POLICY_SLUG_PATTERN.test(chunk)) notFound();
  let record: { citation: PolicyCitation; historical: boolean } | null = null;
  let missing = false;
  try {
    const apiBase = (process.env.API_INTERNAL_URL || 'http://api:3001').replace(/\/+$/, '');
    const response = await fetch(`${apiBase}/api/v1/policies/${revision}/${chunk}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 404) missing = true;
    else if (response.ok) record = await response.json();
  } catch {
    /* No secrets or raw requests in rendering errors. */
  }
  if (missing) notFound();

  const header = (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <header className="header">
        <a className="brand" href="/">
          <span className="brand-mark" aria-hidden="true">
            t
          </span>
          ticketflow
        </a>
        <nav aria-label="Policy navigation">
          <a className="nav-back" href="/?tab=policies">
            Back to policy help
          </a>
        </nav>
      </header>
    </>
  );

  if (!record)
    return (
      <>
        {header}
        <main id="main-content" className="panel policy-evidence">
          <h1>Policy passage unavailable</h1>
          <p>Try again later. Manual booking is still available.</p>
          <a className="primary" href="/">
            Return to TicketFlow
          </a>
        </main>
      </>
    );
  const c = record.citation;
  return (
    <>
      {header}
      <main id="main-content" className="panel policy-evidence">
        <span className="badge">
          {record.historical
            ? 'Historical policy evidence — do not use as current policy.'
            : 'Published policy evidence'}
        </span>
        <h1 style={{ marginTop: 12 }}>{c.title}</h1>
        <h2>{c.heading}</h2>
        <blockquote>{c.passage}</blockquote>
        <p className="small muted">
          Policy {c.policy_id}, revision {c.policy_revision} · Collection {c.collection_revision}.
          Effective from {c.effective_from}
          {c.effective_to ? ` until ${c.effective_to}` : ''} · Scope: {c.scope.kind}.
        </p>
        <details className="provenance-drawer">
          <summary>Approved source provenance &amp; checksums</summary>
          <p className="small" style={{ marginTop: 12 }}>
            Passage SHA-256: <code>{c.content_hash}</code>
          </p>
          {c.sources.map((s) => (
            <p className="small" key={`${s.path}:${s.anchor}`}>
              <strong>{s.decision}</strong>:{' '}
              <code>
                {s.path}#{s.anchor}
              </code>
              <br />
              Git revision <code>{s.revision}</code>
              <br />
              SHA-256 <code>{s.sha256}</code>
            </p>
          ))}
        </details>
      </main>
    </>
  );
}
