import { selectRankedEvidence, type ScoredPolicyCandidate } from '../apps/api/src/policy-evidence';
import { chunkPolicyMarkdown } from '../apps/api/src/policy-chunker';
import {
  EMBEDDING_DIMENSION,
  LocalFeatureEmbedder,
  toPgVector,
} from '../apps/api/src/policy-embeddings';
import type { PolicyCitation } from '../packages/contracts/src/policy';

function makeCandidate(
  chunkId: string,
  policyId: string,
  rrfScore: number,
  cosineSimilarity: number | null,
  lexicalScore: number | null,
  passage = 'Approved policy passage text.',
  relatedIds: string[] = [],
): ScoredPolicyCandidate {
  return {
    citation: {
      chunk_id: chunkId,
      policy_id: policyId,
      policy_revision: 1,
      collection_revision: 'ticketflow-v2',
      title: policyId,
      heading: 'Rule',
      passage,
      content_hash: '0'.repeat(64),
      effective_from: '2026-10-25T00:00:00.000Z',
      effective_to: null,
      scope: { kind: 'GLOBAL', id: null },
      sources: [],
      url: `/policies/ticketflow-v2/${chunkId}`,
    } as PolicyCitation,
    relatedIds,
    rrfScore,
    cosineSimilarity,
    lexicalScore,
  };
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

test('selectRankedEvidence prunes weak trailing noise relative to top hybrid RRF hit', () => {
  const result = selectRankedEvidence([
    makeCandidate('ticket-limit.r1.rule', 'ticket-limit', 0.038, 0.52, 0.25),
    makeCandidate('hold-deadline.r1.rule', 'hold-deadline', 0.015, 0.14, 0.02),
    makeCandidate('checkout-contact.r1.rule', 'checkout-contact', 0.011, 0.08, 0.01),
  ]);
  expect(result.selected.map((c) => c.policy_id)).toEqual(['ticket-limit']);
  expect(result.rejectedCount).toBe(2);
});

test('selectRankedEvidence abstains when top candidate falls below semantic and lexical floors', () => {
  const result = selectRankedEvidence([
    makeCandidate('hold-release.r1.rule', 'hold-release', 0.016, 0.09, 0.01),
  ]);
  expect(result.selected).toEqual([]);
  expect(result.rejectedCount).toBe(1);
});

test('selectRankedEvidence retains strong multi-chunk evidence and resolves related prerequisites', () => {
  const result = selectRankedEvidence([
    makeCandidate('failed-payment.r1.rule', 'failed-payment', 0.036, 0.48, 0.2, 'Failed payment.', [
      'payment-attempt.r1.rule',
    ]),
    makeCandidate('payment-attempt.r1.rule', 'payment-attempt', 0.031, 0.41, 0.18, 'One attempt.'),
    makeCandidate('pricing.r1.rule', 'pricing', 0.01, 0.05, 0.01, 'Pricing.'),
  ]);
  expect(result.selected.map((c) => c.policy_id)).toEqual(['failed-payment', 'payment-attempt']);
});

test('selectRankedEvidence enforces UTF-8 evidence byte budget without truncating passages', () => {
  const big = 'A'.repeat(2000);
  const result = selectRankedEvidence(
    [
      makeCandidate('a.r1.rule', 'a', 0.04, 0.6, 0.3, big),
      makeCandidate('b.r1.rule', 'b', 0.039, 0.58, 0.28, big),
    ],
    { maxBytes: 3000 },
  );
  expect(result.selected.map((c) => c.policy_id)).toEqual(['a']);
});

test('chunkPolicyMarkdown splits sections, overlaps long rules, and builds contextual headers', () => {
  const md = `# Demo Venue

## Bags and Cloakroom
Small bags are allowed. Backpacks must be checked at the foyer cloakroom.

## Long Section
First sentence explains entry doors. Second sentence explains late seating rules. Third sentence explains intermission holds. Fourth sentence explains standing zones.`;

  const chunks = chunkPolicyMarkdown(md, {
    policyId: 'venue-demo',
    revision: 1,
    title: 'Demo Venue Policies',
    scopeLabel: 'VENUE:Demo Venue',
    maxBytes: 110,
    overlapSentences: 1,
  });

  expect(chunks.length).toBeGreaterThanOrEqual(3);
  expect(chunks[0].heading).toBe('Bags and Cloakroom');
  expect(chunks[0].contextualText).toContain(
    '[Scope: VENUE:Demo Venue | Policy: Demo Venue Policies | Section: Bags and Cloakroom]',
  );
  expect(chunks[0].sha256).toMatch(/^[0-9a-f]{64}$/);
  // Sentence overlap ensures continuity across split chunks of Long Section.
  const longChunks = chunks.filter((c) => c.heading === 'Long Section');
  expect(longChunks.length).toBeGreaterThan(1);
  expect(longChunks[1].text).toContain('Second sentence');
});

test('chunkPolicyMarkdown disambiguates duplicate long headings without exceeding 80-char IDs', () => {
  const md = `# Long Policy

## Accessibility, Captions, Companion Seating and Step-Free Entry Guidance
First section body.

## Accessibility, Captions, Companion Seating and Step-Free Entry Guidance
Second section body.`;

  const chunks = chunkPolicyMarkdown(md, {
    policyId: 'venue-extremely-long-example-venue-name-12345678',
    revision: 1,
    title: 'Long Policy',
    scopeLabel: 'VENUE:Long',
  });
  expect(chunks).toHaveLength(2);
  expect(new Set(chunks.map((c) => c.id)).size).toBe(2);
  expect(chunks.every((c) => c.id.length <= 80)).toBe(true);
});

test('LocalFeatureEmbedder produces unit-length 768-dim vectors with semantic alignment', async () => {
  const embedder = new LocalFeatureEmbedder();
  const docBags = await embedder.embedDocument(
    'Small purses are allowed; backpacks and luggage must be checked at the cloakroom.',
  );
  const docParking = await embedder.embedDocument(
    'Underground garage parking costs INR 100 with EV charging near Lift Core A.',
  );
  const queryBags = await embedder.embedQuery('Can I bring a rucksack or carry tote inside?');

  expect(docBags).toHaveLength(EMBEDDING_DIMENSION);
  expect(cosine(docBags, docBags)).toBeCloseTo(1, 5);
  expect(cosine(queryBags, docBags)).toBeGreaterThan(cosine(queryBags, docParking));
  expect(toPgVector(docBags).startsWith('[')).toBe(true);
});
