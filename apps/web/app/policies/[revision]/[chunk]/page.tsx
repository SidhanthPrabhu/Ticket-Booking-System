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
  if (!record)
    return (
      <main>
        <h1>Policy passage unavailable</h1>
        <p>Try again later. Manual booking is still available.</p>
        <a href="/">Return to TicketFlow</a>
      </main>
    );
  const c = record.citation;
  return (
    <main className="card policy-assistant">
      <a href="/">Return to TicketFlow</a>
      <h1>{c.title}</h1>
      <p>
        {record.historical
          ? 'Historical policy evidence — do not use as current policy.'
          : 'Published policy evidence'}
      </p>
      <h2>{c.heading}</h2>
      <blockquote>{c.passage}</blockquote>
      <p>
        Policy {c.policy_id}, revision {c.policy_revision}; collection {c.collection_revision}.
      </p>
      <p>
        Effective from {c.effective_from}
        {c.effective_to ? ` until ${c.effective_to}` : ''}. Scope: {c.scope.kind}.
      </p>
      <p>
        Passage SHA-256: <code>{c.content_hash}</code>
      </p>
      <h2>Approved source provenance</h2>
      {c.sources.map((s) => (
        <p key={`${s.path}:${s.anchor}`}>
          {s.decision}: {s.path}#{s.anchor}
          <br />
          Git revision {s.revision}
          <br />
          SHA-256 {s.sha256}
        </p>
      ))}
    </main>
  );
}
