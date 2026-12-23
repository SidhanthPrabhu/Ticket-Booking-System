import { z } from 'zod';

export const POLICY_SLUG_PATTERN = /^[a-z0-9][a-z0-9.-]{0,79}$/;

export const policyQuestionInput = z
  .object({
    question: z.string().trim().min(1).max(1000),
    scope: z
      .object({
        kind: z.enum(['EVENT', 'PERFORMANCE', 'VENUE']),
        id: z.string().uuid(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type PolicyQuestion = z.infer<typeof policyQuestionInput>;
export interface PolicyCitation {
  chunk_id: string;
  policy_id: string;
  policy_revision: number;
  collection_revision: string;
  title: string;
  heading: string;
  passage: string;
  content_hash: string;
  effective_from: string;
  effective_to: string | null;
  scope: { kind: string; id: string | null };
  sources: { path: string; anchor: string; revision: string; sha256: string; decision: string }[];
  url: string;
}
export interface PolicyScopeOption {
  kind: 'VENUE' | 'EVENT' | 'PERFORMANCE';
  id: string;
  label: string;
  chunk_count: number;
}
export interface PolicyRetrievalInfo {
  strategy: 'hybrid-rrf' | 'lexical' | 'vector';
  embedding_model: string | null;
  candidates_considered: number;
}
export interface PolicyAnswer {
  outcome: 'ANSWER' | 'ABSTAIN' | 'CLARIFY' | 'UNAVAILABLE';
  mode: 'EXTRACTIVE' | 'SYNTHESIZED';
  reason: string;
  message: string;
  collection_revision: string | null;
  claims: { text: string; citation_ids: string[] }[];
  citations: PolicyCitation[];
  navigation: { label: string; url: string }[];
  retrieval?: PolicyRetrievalInfo;
}
