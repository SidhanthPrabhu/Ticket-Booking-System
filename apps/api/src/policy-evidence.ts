import type { PolicyCitation } from '../../../packages/contracts/src/policy';

export interface ScoredPolicyCandidate {
  citation: PolicyCitation;
  relatedIds: string[];
  rrfScore: number;
  lexicalScore: number | null;
  cosineSimilarity: number | null;
}

export interface EvidenceSelectionOptions {
  maxChunks?: number;
  maxBytes?: number;
  minCosineSimilarity?: number;
  minLexicalScore?: number;
  relativeScoreFloor?: number;
}

export interface EvidenceSelectionResult {
  selected: PolicyCitation[];
  rejectedCount: number;
}

/**
 * Score-based evidence selector for Hybrid RRF retrieval.
 * Replaces hardcoded topic regex routing with domain-agnostic relevance gating,
 * relative-score pruning, related-chunk prerequisite resolution, and byte budgeting.
 */
export function selectRankedEvidence(
  candidates: ScoredPolicyCandidate[],
  options: EvidenceSelectionOptions = {},
): EvidenceSelectionResult {
  if (!candidates.length) return { selected: [], rejectedCount: 0 };

  const maxChunks = options.maxChunks ?? 5;
  const maxBytes = options.maxBytes ?? 3500;
  const minCosine = options.minCosineSimilarity ?? 0.2;
  const minLexical = options.minLexicalScore ?? 0.04;
  const relativeFloor = options.relativeScoreFloor ?? 0.55;

  const sorted = [...candidates].sort((a, b) => b.rrfScore - a.rrfScore);
  const top = sorted[0];

  // Gate the top candidate: when dense embeddings are present, require either a semantic match
  // above minCosine OR a strong lexical match backed by non-trivial semantic overlap. This
  // prevents single incidental keyword hits (e.g. "concert" in an out-of-scope query) from
  // bypassing abstention.
  const hasDense = top.cosineSimilarity !== null;
  const topPasses = hasDense
    ? (top.cosineSimilarity ?? 0) >= minCosine ||
      ((top.lexicalScore ?? 0) >= 0.45 && (top.cosineSimilarity ?? 0) >= minCosine * 0.65)
    : (top.lexicalScore ?? 0) >= minLexical;
  if (!topPasses) {
    return { selected: [], rejectedCount: candidates.length };
  }

  const byId = new Map(sorted.map((c) => [c.citation.chunk_id, c]));
  const chosen = new Map<string, PolicyCitation>();
  let bytes = 0;

  for (const item of sorted) {
    const isTop = item === top;
    const meetsRelative = item.rrfScore >= top.rrfScore * relativeFloor;
    const meetsSignal =
      (item.cosineSimilarity ?? 0) >= minCosine || (item.lexicalScore ?? 0) >= minLexical;
    if (!isTop && (!meetsRelative || !meetsSignal)) continue;

    const needed: (ScoredPolicyCandidate | undefined)[] = [
      item,
      ...item.relatedIds.map((id) => byId.get(id)),
    ];
    if (needed.some((c) => !c)) continue;

    const unique = [
      ...new Map(
        (needed as ScoredPolicyCandidate[]).map((c) => [c.citation.chunk_id, c.citation]),
      ).values(),
    ].filter((c) => !chosen.has(c.chunk_id));

    const addedBytes = unique.reduce((n, c) => n + Buffer.byteLength(c.passage), 0);
    if (chosen.size + unique.length > maxChunks || bytes + addedBytes > maxBytes) continue;

    for (const c of unique) chosen.set(c.chunk_id, c);
    bytes += addedBytes;
  }

  return {
    selected: [...chosen.values()],
    rejectedCount: candidates.length - chosen.size,
  };
}
