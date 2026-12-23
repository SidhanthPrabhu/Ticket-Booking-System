import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { z } from 'zod';
import { chunkPolicyMarkdown } from './policy-chunker';
import {
  renderEventCategoryPolicy,
  renderVenueTypePolicy,
  type LiveEventRecord,
  type LiveVenueRecord,
} from './policy-live-templates';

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
    decision: z.enum([
      'ADR-004',
      'ADR-005',
      'ADR-006',
      'ADR-007',
      'ADR-008',
      'VENUE_POLICY',
      'EVENT_POLICY',
    ]),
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
    approval_ref: z.string().regex(/^D-\d+\s+accepted\s+\d{4}-\d{2}-\d{2}/),
    configuration: z
      .object({
        chunker: z.enum(['complete-rule-v1', 'markdown-recursive-v2']),
        search: z.enum(['postgres-english-or-v1', 'postgres-hybrid-rrf-v2']),
        evidence_byte_limit: z.number().int().min(1000).max(6000),
        max_chunks: z.number().int().min(1).max(10),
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
      .max(500),
  })
  .strict();
export type PolicyCollection = z.infer<typeof collectionSchema>;
const adrSources: Record<string, string> = {
  'ADR-004': 'docs/adr/004-seat-map-and-hybrid-inventory.md',
  'ADR-005': 'docs/adr/005-hold-payment-lifecycle.md',
  'ADR-006': 'docs/adr/006-profile-and-complete-schema.md',
  'ADR-007': 'docs/adr/007-event-studio-and-booking-contact.md',
  'ADR-008': 'docs/adr/008-policy-question-answering.md',
};

export interface ScopedMarkdownSource {
  policy_id: string;
  topic: string;
  title: string;
  scopeKind: 'VENUE' | 'EVENT';
  scopeName: string;
  file: string;
}

export const SCOPED_POLICY_SOURCES: ScopedMarkdownSource[] = [
  {
    policy_id: 'venue-demo-hall',
    topic: 'venue-policies',
    title: 'TicketFlow Demo Hall Venue Policies',
    scopeKind: 'VENUE',
    scopeName: 'TicketFlow Demo Hall',
    file: 'knowledge/policies/sources/venue-ticketflow-demo-hall.md',
  },
  {
    policy_id: 'venue-picture-house',
    topic: 'venue-policies',
    title: 'The Picture House Venue Policies',
    scopeKind: 'VENUE',
    scopeName: 'The Picture House',
    file: 'knowledge/policies/sources/venue-the-picture-house.md',
  },
  {
    policy_id: 'venue-small-room',
    topic: 'venue-policies',
    title: 'The Small Room Venue Policies',
    scopeKind: 'VENUE',
    scopeName: 'The Small Room',
    file: 'knowledge/policies/sources/venue-the-small-room.md',
  },
  {
    policy_id: 'event-evening-in-motion',
    topic: 'event-policies',
    title: 'An Evening in Motion Event Policies',
    scopeKind: 'EVENT',
    scopeName: 'An Evening in Motion',
    file: 'knowledge/policies/sources/event-evening-in-motion.md',
  },
  {
    policy_id: 'event-midnight-on-the-coast',
    topic: 'event-policies',
    title: 'Midnight on the Coast Event Policies',
    scopeKind: 'EVENT',
    scopeName: 'Midnight on the Coast',
    file: 'knowledge/policies/sources/event-midnight-on-the-coast.md',
  },
  {
    policy_id: 'event-funny-side-of-friday',
    topic: 'event-policies',
    title: 'The Funny Side of Friday Event Policies',
    scopeKind: 'EVENT',
    scopeName: 'The Funny Side of Friday',
    file: 'knowledge/policies/sources/event-funny-side-of-friday.md',
  },
];

// Operator-only import. There is no HTTP publication/upload endpoint.
export async function loadCollection(root: string, filename: string): Promise<PolicyCollection> {
  const dir = await realpath(resolve(root, 'knowledge/policies'));
  const file = await realpath(resolve(dir, filename));
  if (!file.startsWith(dir + sep) || !file.endsWith('.json')) throw new Error('POLICY_PATH');
  const text = await readFile(file, 'utf8');
  if (Buffer.byteLength(text) > 500_000) throw new Error('POLICY_SIZE');
  const collection = collectionSchema.parse(JSON.parse(text));
  validateCollection(collection);
  const rootReal = await realpath(root);
  for (const doc of collection.documents)
    for (const p of doc.provenance) {
      if (p.decision in adrSources) {
        if (p.path !== adrSources[p.decision]) throw new Error('POLICY_SOURCE_NOT_ALLOWED');
      } else if (!p.path.startsWith('knowledge/policies/sources/') || !p.path.endsWith('.md')) {
        throw new Error('POLICY_SOURCE_NOT_ALLOWED');
      }
      const path = await realpath(resolve(root, p.path));
      if (!path.startsWith(rootReal + sep)) throw new Error('POLICY_SOURCE_PATH');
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

export interface LiveCatalogLookup {
  listLiveVenues(): Promise<LiveVenueRecord[]>;
  listLiveEvents(): Promise<LiveEventRecord[]>;
  currentDocuments?: PolicyCollection['documents'];
  embeddingModel?: string;
}

function makeSlugId(prefix: string, name: string, uuid: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28) || 'item';
  return `${prefix}-${slug}-${uuid.slice(0, 8)}`;
}

/**
 * Compiles a hybrid v2 policy collection by combining:
 * 1. ADR-verified global TicketFlow platform rules (ticketflow-v1.json)
 * 2. Hand-authored Markdown overrides for known venues/events (knowledge/policies/sources/*.md)
 * 3. Live PostgreSQL venues & events (e.g., TMDB/MusicBrainz synced or Admin Event Studio records)
 *    rendered via venue-type (CINEMA/CLUB/AUDITORIUM/OPEN_AIR) and event-category templates.
 */
export async function loadHybridCollection(
  root: string,
  lookup: LiveCatalogLookup,
  revision = 'auto',
): Promise<PolicyCollection> {
  const base = await loadCollection(root, 'ticketflow-v1.json');
  const rootReal = await realpath(root);
  const documents = [...base.documents];
  const effectiveFrom = '2026-10-25T00:00:00.000Z';

  const adr008Path = 'docs/adr/008-policy-question-answering.md';
  const adr008Text = await readFile(await realpath(resolve(root, adr008Path)), 'utf8');
  const adr008Hash = sha256(adr008Text);
  const adr008Heading = /^#\s+(.+)$/m.exec(adr008Text)?.[1] ?? 'ADR-008';
  const adr008Anchor = adr008Heading
    .toLowerCase()
    .replace(/[^\w -]/g, '')
    .replace(/ /g, '-');

  const overrideByKey = new Map(
    SCOPED_POLICY_SOURCES.map((src) => [`${src.scopeKind}:${src.scopeName}`, src]),
  );
  const previousByPolicyId = new Map(
    (lookup.currentDocuments ?? []).map((doc) => [doc.policy_id, doc]),
  );
  const usedPolicyIds = new Set(documents.map((d) => d.policy_id));

  const buildDynamicDoc = (
    policyId: string,
    markdown: string,
    meta: {
      title: string;
      topic: string;
      scope: { kind: 'VENUE' | 'EVENT'; id: string };
      scopeLabel: string;
      approval_ref: string;
      provenance: PolicyCollection['documents'][number]['provenance'];
    },
  ): PolicyCollection['documents'][number] | null => {
    const buildWithRev = (
      rev: number,
      supersedes: string[],
    ): PolicyCollection['documents'][number] | null => {
      const chunks = chunkPolicyMarkdown(markdown, {
        policyId,
        revision: rev,
        title: meta.title,
        scopeLabel: meta.scopeLabel,
        maxBytes: 900,
        overlapSentences: 1,
      });
      if (!chunks.length) return null;
      return {
        policy_id: policyId,
        revision: rev,
        title: meta.title,
        language: 'en',
        audience: 'PUBLIC_POLICY',
        status: 'published',
        topic: meta.topic,
        scope: meta.scope,
        effective_from: effectiveFrom,
        effective_to: null,
        reviewed_at: effectiveFrom,
        approval_ref: meta.approval_ref,
        supersedes,
        provenance: meta.provenance,
        chunks: chunks.map((c) => ({
          id: c.id,
          heading: c.heading,
          text: c.text,
          sha256: c.sha256,
          related_ids: c.related_ids,
        })),
      };
    };

    const prev = previousByPolicyId.get(policyId);
    const baseRev = prev ? prev.revision : 1;
    const baseSupersedes = prev ? [...prev.supersedes] : [];
    const candidate = buildWithRev(baseRev, baseSupersedes);
    if (!candidate) return null;
    if (prev && canonical(prev) !== canonical(candidate)) {
      const retiredId = `${prev.policy_id}.r${prev.revision}`;
      const nextSupersedes = baseSupersedes.includes(retiredId)
        ? baseSupersedes
        : [...baseSupersedes, retiredId];
      return buildWithRev(prev.revision + 1, nextSupersedes);
    }
    return candidate;
  };

  const appendOverride = async (src: ScopedMarkdownSource, scopeId: string) => {
    const absPath = await realpath(resolve(root, src.file));
    if (!absPath.startsWith(rootReal + sep)) throw new Error('POLICY_SOURCE_PATH');
    const markdown = await readFile(absPath, 'utf8');
    const fileHash = sha256(markdown);
    const titleHeading = /^#\s+(.+)$/m.exec(markdown)?.[1] ?? src.title;
    const anchor = titleHeading
      .toLowerCase()
      .replace(/[^\w -]/g, '')
      .replace(/ /g, '-');
    const doc = buildDynamicDoc(src.policy_id, markdown, {
      title: src.title,
      topic: src.topic,
      scope: { kind: src.scopeKind, id: scopeId },
      scopeLabel: `${src.scopeKind}:${src.scopeName}`,
      approval_ref: `D-08 accepted 2026-12-23; ${src.scopeKind.toLowerCase()} policy for ${src.scopeName}`,
      provenance: [
        {
          path: src.file,
          anchor,
          revision: '0000000000000000000000000000000000000000',
          sha256: fileHash,
          decision: src.scopeKind === 'VENUE' ? 'VENUE_POLICY' : 'EVENT_POLICY',
        },
      ],
    });
    if (!doc) return;
    usedPolicyIds.add(src.policy_id);
    documents.push(doc);
  };

  const liveVenues = await lookup.listLiveVenues();
  for (const venue of liveVenues) {
    const override = overrideByKey.get(`VENUE:${venue.name}`);
    if (override && !usedPolicyIds.has(override.policy_id)) {
      await appendOverride(override, venue.id);
      continue;
    }
    const policyId = makeSlugId('venue', venue.name, venue.id);
    if (usedPolicyIds.has(policyId)) continue;
    const title = `${venue.name} Venue Policies`.slice(0, 160);
    const markdown = renderVenueTypePolicy(venue);
    const doc = buildDynamicDoc(policyId, markdown, {
      title,
      topic: 'venue-policies',
      scope: { kind: 'VENUE', id: venue.id },
      scopeLabel: `VENUE:${venue.name}`,
      approval_ref: `D-08 accepted 2026-12-23; live ${venue.venue_type.toLowerCase()} venue policy`,
      provenance: [
        {
          path: adr008Path,
          anchor: adr008Anchor,
          revision: '0000000000000000000000000000000000000000',
          sha256: adr008Hash,
          decision: 'ADR-008',
        },
      ],
    });
    if (!doc) continue;
    usedPolicyIds.add(policyId);
    documents.push(doc);
  }

  const liveEvents = await lookup.listLiveEvents();
  for (const event of liveEvents) {
    const override = overrideByKey.get(`EVENT:${event.title}`);
    if (override && !usedPolicyIds.has(override.policy_id)) {
      await appendOverride(override, event.id);
      continue;
    }
    const policyId = makeSlugId('event', event.title, event.id);
    if (usedPolicyIds.has(policyId)) continue;
    const title = `${event.title} Event Policies`.slice(0, 160);
    const markdown = renderEventCategoryPolicy(event);
    const doc = buildDynamicDoc(policyId, markdown, {
      title,
      topic: 'event-policies',
      scope: { kind: 'EVENT', id: event.id },
      scopeLabel: `EVENT:${event.title}`,
      approval_ref: `D-08 accepted 2026-12-23; live ${event.category.toLowerCase()} event policy`,
      provenance: [
        {
          path: adr008Path,
          anchor: adr008Anchor,
          revision: '0000000000000000000000000000000000000000',
          sha256: adr008Hash,
          decision: 'ADR-008',
        },
      ],
    });
    if (!doc) continue;
    usedPolicyIds.add(policyId);
    documents.push(doc);
  }

  const revisionSeed = lookup.embeddingModel
    ? { documents, embeddingModel: lookup.embeddingModel }
    : documents;
  const resolvedRevision =
    revision === 'auto' ? `ticketflow-v2-${sha256(canonical(revisionSeed)).slice(0, 8)}` : revision;

  const collection: PolicyCollection = {
    revision: resolvedRevision,
    approval_ref: 'D-08 accepted 2026-12-23',
    configuration: {
      chunker: 'markdown-recursive-v2',
      search: 'postgres-hybrid-rrf-v2',
      evidence_byte_limit: 3500,
      max_chunks: 5,
    },
    documents,
  };
  validateCollection(collection);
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
