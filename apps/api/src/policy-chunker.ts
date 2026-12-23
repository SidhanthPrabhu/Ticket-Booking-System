import { createHash } from 'node:crypto';
import { contextualEmbeddingText } from './policy-embeddings';

export interface MarkdownChunkOptions {
  policyId: string;
  revision: number;
  title: string;
  scopeLabel: string;
  maxBytes?: number;
  overlapSentences?: number;
}

export interface ChunkedPolicyPassage {
  id: string;
  heading: string;
  text: string;
  contextualText: string;
  sha256: string;
  related_ids: string[];
}

interface RawSection {
  heading: string;
  body: string;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'section'
  );
}

function splitSections(markdown: string, fallbackHeading: string): RawSection[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const sections: RawSection[] = [];
  let currentHeading = fallbackHeading;
  let buffer: string[] = [];

  const flush = () => {
    const body = buffer.join('\n').trim();
    if (body) sections.push({ heading: currentHeading, body });
    buffer = [];
  };

  for (const line of lines) {
    const headingMatch = /^#{2,3}\s+(.+?)\s*$/.exec(line);
    if (headingMatch) {
      flush();
      currentHeading = headingMatch[1].trim();
      continue;
    }
    if (/^#\s+/.test(line)) continue;
    buffer.push(line);
  }
  flush();
  return sections;
}

function splitSentences(text: string): string[] {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const sentences: string[] = [];
  for (const para of paragraphs) {
    const parts = para.split(/(?<=[.!?])\s+/).filter(Boolean);
    sentences.push(...parts);
  }
  return sentences;
}

function packSentences(sentences: string[], maxBytes: number, overlapSentences: number): string[] {
  const chunks: string[] = [];
  let i = 0;
  while (i < sentences.length) {
    const current: string[] = [];
    let bytes = 0;
    while (i < sentences.length) {
      const next = sentences[i];
      const nextBytes = Buffer.byteLength(next) + (current.length ? 1 : 0);
      if (current.length > 0 && bytes + nextBytes > maxBytes) break;
      current.push(next);
      bytes += nextBytes;
      i++;
    }
    chunks.push(current.join(' ').trim());
    if (i < sentences.length && overlapSentences > 0 && current.length > overlapSentences) {
      i -= overlapSentences;
    }
  }
  return chunks;
}

/**
 * Section-aware recursive Markdown chunker with sentence-boundary overlap and
 * Anthropic-style contextual headers for dense embedding indexing.
 */
export function chunkPolicyMarkdown(
  markdown: string,
  options: MarkdownChunkOptions,
): ChunkedPolicyPassage[] {
  const maxBytes = options.maxBytes ?? 900;
  const overlapSentences = options.overlapSentences ?? 1;
  const sections = splitSections(markdown, options.title);
  const usedIds = new Set<string>();
  const results: ChunkedPolicyPassage[] = [];

  for (const section of sections) {
    const sentences = splitSentences(section.body);
    if (!sentences.length) continue;
    const packed = packSentences(sentences, maxBytes, overlapSentences);
    const baseSlug = slugify(section.heading);

    packed.forEach((text, idx) => {
      const suffix = packed.length > 1 ? `${baseSlug}-${idx + 1}` : baseSlug;
      const prefix = `${options.policyId}.r${options.revision}.`;
      const maxSuffix = Math.max(1, 80 - prefix.length);
      let id = `${prefix}${suffix.slice(0, maxSuffix)}`;
      let disambiguator = 2;
      while (usedIds.has(id)) {
        const tag = `-${disambiguator++}`;
        const baseLimit = Math.max(1, 80 - prefix.length - tag.length);
        id = `${prefix}${suffix.slice(0, baseLimit)}${tag}`;
      }
      usedIds.add(id);
      results.push({
        id,
        heading: section.heading,
        text,
        contextualText: contextualEmbeddingText({
          scopeLabel: options.scopeLabel,
          title: options.title,
          heading: section.heading,
          text,
        }),
        sha256: sha256Hex(text),
        related_ids: [],
      });
    });
  }

  return results;
}
