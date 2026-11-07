import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { z } from 'zod';

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
const id = z.string().regex(/^[a-z0-9][a-z0-9.-]{0,79}$/);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const source = z
  .object({
    path: z.string(),
    anchor: z.string().min(1),
    revision: z.string().regex(/^[0-9a-f]{40}$/),
    sha256: hash,
    decision: z.enum(['ADR-004', 'ADR-005', 'ADR-006', 'ADR-007']),
  })
  .strict();
const scope = z
  .object({
    kind: z.enum(['GLOBAL', 'EVENT', 'PERFORMANCE', 'VENUE']),
    id: z.string().uuid().nullable(),
  })
  .strict()
  .refine((s) => (s.kind === 'GLOBAL') === (s.id === null));
export const collectionSchema = z
  .object({
    revision: id,
    approval_ref: z.literal('D-05 accepted 2026-10-25'),
    configuration: z
      .object({
        chunker: z.literal('complete-rule-v1'),
        search: z.literal('postgres-english-or-v1'),
        evidence_byte_limit: z.literal(2500),
        max_chunks: z.literal(5),
      })
      .strict(),
    documents: z
      .array(
        z
          .object({
            policy_id: id,
            revision: z.number().int().positive(),
            title: z.string().min(1).max(160),
            language: z.literal('en'),
            audience: z.literal('PUBLIC_POLICY'),
            status: z.literal('published'),
            topic: id,
            scope,
            effective_from: z.string().datetime(),
            effective_to: z.string().datetime().nullable(),
            reviewed_at: z.string().datetime(),
            approval_ref: z.string().min(1),
            supersedes: z.array(id),
            provenance: z.array(source).min(1),
            chunks: z
              .array(
                z
                  .object({
                    id,
                    heading: z.string().min(1).max(160),
                    text: z.string().min(1),
                    sha256: hash,
                    related_ids: z.array(id),
                  })
                  .strict(),
              )
              .min(1),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
export type PolicyCollection = z.infer<typeof collectionSchema>;
const sources = {
  'ADR-004': 'docs/adr/004-seat-map-and-hybrid-inventory.md',
  'ADR-005': 'docs/adr/005-hold-payment-lifecycle.md',
  'ADR-006': 'docs/adr/006-profile-and-complete-schema.md',
  'ADR-007': 'docs/adr/007-event-studio-and-booking-contact.md',
} as const;

// Operator-only import. There is no HTTP publication/upload endpoint.
export async function loadCollection(root: string, filename: string): Promise<PolicyCollection> {
  const dir = await realpath(resolve(root, 'knowledge/policies'));
  const file = await realpath(resolve(dir, filename));
  if (!file.startsWith(dir + sep) || !file.endsWith('.json')) throw new Error('POLICY_PATH');
  const text = await readFile(file, 'utf8');
  if (Buffer.byteLength(text) > 200_000) throw new Error('POLICY_SIZE');
  const collection = collectionSchema.parse(JSON.parse(text));
  validateCollection(collection);
  for (const doc of collection.documents)
    for (const p of doc.provenance) {
      if (p.path !== sources[p.decision]) throw new Error('POLICY_SOURCE_NOT_ALLOWED');
      const path = await realpath(resolve(root, p.path));
      if (!path.startsWith((await realpath(root)) + sep)) throw new Error('POLICY_SOURCE_PATH');
      const sourceText = await readFile(path, 'utf8');
      if (sha256(sourceText) !== p.sha256) throw new Error('POLICY_SOURCE_HASH');
      const headings = [...sourceText.matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) =>
        m[1]
          .toLowerCase()
          .replace(/[^\w -]/g, '')
          .replace(/ /g, '-'),
      );
      if (!headings.includes(p.anchor)) throw new Error('POLICY_SOURCE_ANCHOR');
    }
  return collection;
}
export function validateCollection(input: PolicyCollection) {
  collectionSchema.parse(input);
  const ids = new Set<string>(),
    policies = new Set<string>();
  for (const d of input.documents) {
    if (policies.has(d.policy_id)) throw new Error('POLICY_DUPLICATE_REVISION');
    policies.add(d.policy_id);
    if (d.effective_to && Date.parse(d.effective_to) <= Date.parse(d.effective_from))
      throw new Error('POLICY_EFFECTIVE_INTERVAL');
    for (const c of d.chunks) {
      if (ids.has(c.id) || sha256(c.text) !== c.sha256) throw new Error('POLICY_CHUNK_HASH_OR_ID');
      ids.add(c.id);
      // Conservative UTF-8 byte bound rather than claiming an uninstalled model tokenizer.
      if (Buffer.byteLength(c.text) > 2000 || /[<>\u0000-\u0008\u200b-\u200f]/u.test(c.text))
        throw new Error('POLICY_UNSAFE_OR_LARGE_TEXT');
    }
  }
  for (const d of input.documents)
    for (const c of d.chunks)
      if (c.related_ids.some((x) => !ids.has(x))) throw new Error('POLICY_MISSING_RELATED');
  for (let i = 0; i < input.documents.length; i++)
    for (const b of input.documents.slice(i + 1)) {
      const a = input.documents[i];
      if (a.topic !== b.topic || a.scope.kind !== b.scope.kind || a.scope.id !== b.scope.id)
        continue;
      const end = (d: typeof a) => (d.effective_to ? Date.parse(d.effective_to) : Infinity);
      if (Date.parse(a.effective_from) < end(b) && Date.parse(b.effective_from) < end(a))
        throw new Error('POLICY_OVERLAPPING_AUTHORITY');
    }
}
