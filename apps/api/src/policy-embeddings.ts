import { createHash } from 'node:crypto';

export const EMBEDDING_DIMENSION = 768;
export const GEMINI_EMBEDDING_MODEL = 'gemini-embedding-001';
export const GEMINI_EMBEDDING_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_EMBEDDING_MODEL}:embedContent`;
export const GEMINI_BATCH_EMBEDDING_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_EMBEDDING_MODEL}:batchEmbedContents`;

export interface PolicyEmbedder {
  readonly modelId: string;
  readonly dimension: number;
  embedDocument(text: string): Promise<number[]>;
  embedDocuments?(texts: string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}

export function l2Normalize(values: ArrayLike<number>): number[] {
  let normSq = 0;
  for (let i = 0; i < values.length; i++) normSq += values[i] * values[i];
  const norm = Math.sqrt(normSq);
  if (!Number.isFinite(norm) || norm === 0) return Array.from({ length: values.length }, () => 0);
  const out = new Array<number>(values.length);
  for (let i = 0; i < values.length; i++) out[i] = values[i] / norm;
  return out;
}

export function toPgVector(values: number[]): string {
  if (values.length !== EMBEDDING_DIMENSION)
    throw new Error(`EMBEDDING_DIMENSION_MISMATCH:${values.length}`);
  const formatted = new Array<string>(values.length);
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) throw new Error('EMBEDDING_NON_FINITE');
    formatted[i] = Number(v.toFixed(6)).toString();
  }
  return `[${formatted.join(',')}]`;
}

export function contextualEmbeddingText(input: {
  scopeLabel: string;
  title: string;
  heading: string;
  text: string;
}): string {
  return `[Scope: ${input.scopeLabel} | Policy: ${input.title} | Section: ${input.heading}]\n${input.text}`;
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'do',
  'does',
  'for',
  'from',
  'has',
  'have',
  'how',
  'i',
  'if',
  'in',
  'is',
  'it',
  'its',
  'may',
  'my',
  'of',
  'on',
  'or',
  'that',
  'the',
  'their',
  'there',
  'these',
  'they',
  'this',
  'to',
  'was',
  'we',
  'what',
  'when',
  'where',
  'which',
  'who',
  'will',
  'with',
  'you',
  'your',
]);

// General English concept groups for the deterministic local fallback embedder used in offline
// CI/tests when no Gemini API key is configured. Production deployments use GeminiPolicyEmbedder.
const CONCEPT_GROUPS: Record<string, string[]> = {
  concept_bag: [
    'bag',
    'bags',
    'backpack',
    'backpacks',
    'purse',
    'tote',
    'luggage',
    'suitcase',
    'cloakroom',
    'locker',
    'carry',
  ],
  concept_age: [
    'age',
    'ages',
    'child',
    'children',
    'kid',
    'kids',
    'minor',
    'minors',
    'underage',
    'adult',
    'guardian',
    'parent',
    'id',
    'identification',
    'rating',
  ],
  concept_accessibility: [
    'accessibility',
    'accessible',
    'wheelchair',
    'ramp',
    'elevator',
    'lift',
    'mobility',
    'companion',
    'disability',
    'step',
    'hearing',
    'caption',
    'asl',
  ],
  concept_reentry: [
    'reentry',
    're-entry',
    'reenter',
    're-enter',
    'reentering',
    're-entering',
    'leave',
    'exit',
    'return',
    'passout',
    'wristband',
    'wrist',
    'stamp',
  ],
  concept_food: [
    'food',
    'meal',
    'meals',
    'drink',
    'drinks',
    'beverage',
    'beverages',
    'water',
    'bottle',
    'bottles',
    'snacks',
    'alcohol',
    'bar',
    'concession',
    'refreshment',
    'refreshments',
  ],
  concept_parking: [
    'parking',
    'park',
    'car',
    'garage',
    'valet',
    'metro',
    'transit',
    'bus',
    'cab',
    'dropoff',
    'shuttle',
  ],
  concept_late_entry: [
    'late',
    'tardy',
    'doors',
    'open',
    'arrival',
    'arrive',
    'curtain',
    'blackout',
    'intermission',
    'ushers',
    'seated',
  ],
  concept_recording: [
    'photo',
    'photos',
    'photography',
    'camera',
    'cameras',
    'video',
    'recording',
    'record',
    'flash',
    'phone',
    'filming',
    'livestream',
  ],
  concept_refund: [
    'refund',
    'refunds',
    'reimburse',
    'reimbursement',
    'money',
    'cancel',
    'cancellation',
    'cancelled',
    'reschedule',
    'postponed',
    'postpone',
    'exchange',
    'credit',
    'compensation',
  ],
  concept_hold: [
    'hold',
    'holds',
    'reserve',
    'reserved',
    'reservation',
    'timer',
    'deadline',
    'expire',
    'expires',
    'expired',
    'expiry',
    'minutes',
    'extend',
    'duration',
  ],
  concept_limit: [
    'limit',
    'limits',
    'maximum',
    'max',
    'cap',
    'six',
    'seventh',
    'multiple',
    'cumulative',
    'account',
    'devices',
    'sessions',
  ],
  concept_seating: [
    'seat',
    'seats',
    'seated',
    'seating',
    'standing',
    'floor',
    'adjacent',
    'together',
    'section',
    'sections',
    'tier',
    'tiers',
    'vip',
    'numbered',
    'mix',
    'mixed',
  ],
  concept_payment: [
    'payment',
    'pay',
    'checkout',
    'card',
    'bank',
    'charge',
    'charged',
    'simulated',
    'attempt',
    'declined',
    'failed',
    'failure',
    'timeout',
    'pending',
    'unknown',
    'uncertain',
  ],
  concept_contact: [
    'phone',
    'mobile',
    'sms',
    'contact',
    'profile',
    'email',
    'snapshot',
    'name',
    'stale',
    'edit',
    'historical',
  ],
  concept_price: [
    'price',
    'prices',
    'pricing',
    'cost',
    'fee',
    'fees',
    'inr',
    'paise',
    'rupees',
    'currency',
    'total',
    'frozen',
  ],
  concept_safety: [
    'earplug',
    'earplugs',
    'volume',
    'sound',
    'strobe',
    'lights',
    'moshing',
    'crowd',
    'smoking',
    'vaping',
    'vape',
    'medical',
    'firstaid',
  ],
  concept_transfer: [
    'transfer',
    'transferable',
    'resale',
    'resell',
    'gifting',
    'gift',
    'mobile',
    'qr',
    'barcode',
    'screenshot',
    'print',
  ],
  concept_vip_merch: [
    'vip',
    'merchandise',
    'merch',
    'lounge',
    'early',
    'checkin',
    'check-in',
    'lanyard',
    'meet',
    'greet',
  ],
  concept_identity: [
    'ownership',
    'owner',
    'permission',
    'permissions',
    'admin',
    'administrator',
    'session',
    'credential',
    'reference',
    'identifier',
  ],
  concept_weather: [
    'weather',
    'rain',
    'rains',
    'rainy',
    'umbrella',
    'umbrellas',
    'poncho',
    'ponchos',
    'lightning',
    'outdoor',
    'open-air',
    'shine',
  ],
};

const TOKEN_TO_CONCEPTS = new Map<string, string[]>();
for (const [concept, words] of Object.entries(CONCEPT_GROUPS)) {
  for (const w of words) {
    const list = TOKEN_TO_CONCEPTS.get(w) ?? [];
    list.push(concept);
    TOKEN_TO_CONCEPTS.set(w, list);
  }
}

function simpleStem(token: string): string {
  if (token.length <= 3) return token;
  if (token.endsWith('ies') && token.length > 4) return token.slice(0, -3) + 'y';
  if (token.endsWith('ing') && token.length > 5) return token.slice(0, -3);
  if (token.endsWith('ed') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('es') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('s') && !token.endsWith('ss') && token.length > 3) return token.slice(0, -1);
  return token;
}

function hashFeature(feature: string): { index: number; sign: number } {
  const digest = createHash('sha256').update(feature).digest();
  const raw = digest.readUInt32BE(0);
  const sign = (digest[4] & 1) === 0 ? 1 : -1;
  return { index: raw % EMBEDDING_DIMENSION, sign };
}

function addWeighted(vec: Float64Array, feature: string, weight: number) {
  const { index, sign } = hashFeature(feature);
  vec[index] += sign * weight;
}

export class LocalFeatureEmbedder implements PolicyEmbedder {
  readonly modelId = 'local-feature-hash-768-v1';
  readonly dimension = EMBEDDING_DIMENSION;

  private embed(text: string): number[] {
    const vec = new Float64Array(EMBEDDING_DIMENSION);
    const normalized = text.toLowerCase().replace(/[^a-z0-9-]+/g, ' ');
    const tokens = normalized
      .split(/\s+/)
      .map((t) => t.replace(/^-+|-+$/g, ''))
      .filter((t) => t.length > 1 && !STOP_WORDS.has(t));

    const seenConcepts = new Set<string>();
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const stem = simpleStem(tok);
      addWeighted(vec, `tok:${tok}`, 2.0);
      addWeighted(vec, `stem:${stem}`, 1.5);

      if (i + 1 < tokens.length) {
        addWeighted(vec, `bi:${stem}_${simpleStem(tokens[i + 1])}`, 1.2);
      }

      const padded = `<${tok}>`;
      for (let j = 0; j <= padded.length - 3; j++) {
        addWeighted(vec, `c3:${padded.slice(j, j + 3)}`, 0.15);
      }
      if (padded.length >= 4) {
        for (let j = 0; j <= padded.length - 4; j++) {
          addWeighted(vec, `c4:${padded.slice(j, j + 4)}`, 0.2);
        }
      }

      const concepts = TOKEN_TO_CONCEPTS.get(tok) ?? TOKEN_TO_CONCEPTS.get(stem);
      if (concepts) {
        for (const c of concepts) {
          if (!seenConcepts.has(c)) {
            seenConcepts.add(c);
            addWeighted(vec, `syn:${c}`, 4.5);
          }
        }
      }
    }

    return l2Normalize(vec);
  }

  async embedDocument(text: string): Promise<number[]> {
    return this.embed(text);
  }

  async embedQuery(text: string): Promise<number[]> {
    return this.embed(text);
  }
}

export class GeminiPolicyEmbedder implements PolicyEmbedder {
  readonly modelId = GEMINI_EMBEDDING_MODEL;
  readonly dimension = EMBEDDING_DIMENSION;

  constructor(
    private readonly apiKey: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    if (!apiKey || apiKey.length > 512 || /[\r\n]/.test(apiKey))
      throw new Error('INVALID_EMBEDDING_PROVIDER_CONFIGURATION');
  }

  private async request(
    text: string,
    taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY',
  ): Promise<number[]> {
    const trimmed = text.trim().slice(0, 4000);
    if (!trimmed) throw new Error('EMPTY_EMBEDDING_INPUT');
    const response = await this.fetcher(GEMINI_EMBEDDING_ENDPOINT, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
      body: JSON.stringify({
        model: `models/${GEMINI_EMBEDDING_MODEL}`,
        content: { parts: [{ text: trimmed }] },
        taskType,
        outputDimensionality: EMBEDDING_DIMENSION,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`EMBEDDING_HTTP_${response.status}`);
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('EMBEDDING_NO_BODY');
    const parts: Uint8Array[] = [];
    let bytes = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.length;
        if (bytes > 65_536) {
          await reader.cancel();
          throw new Error('EMBEDDING_RESPONSE_BOUND');
        }
        parts.push(part.value);
      }
    } finally {
      reader.releaseLock();
    }
    const raw = JSON.parse(Buffer.concat(parts).toString('utf8')) as {
      embedding?: { values?: unknown };
    };
    const values = raw.embedding?.values;
    if (!Array.isArray(values) || values.length !== EMBEDDING_DIMENSION)
      throw new Error('EMBEDDING_INVALID_VECTOR');
    const nums = values.map(Number);
    if (nums.some((n) => !Number.isFinite(n))) throw new Error('EMBEDDING_NON_FINITE');
    return l2Normalize(nums);
  }

  embedDocument(text: string): Promise<number[]> {
    return this.request(text, 'RETRIEVAL_DOCUMENT');
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    if (!texts.length) return [];
    const results: number[][] = [];
    const batchSize = 40;
    for (let offset = 0; offset < texts.length; offset += batchSize) {
      const slice = texts.slice(offset, offset + batchSize);
      const requests = slice.map((text) => {
        const trimmed = text.trim().slice(0, 4000);
        if (!trimmed) throw new Error('EMPTY_EMBEDDING_INPUT');
        return {
          model: `models/${GEMINI_EMBEDDING_MODEL}`,
          content: { parts: [{ text: trimmed }] },
          taskType: 'RETRIEVAL_DOCUMENT',
          outputDimensionality: EMBEDDING_DIMENSION,
        };
      });
      let response!: Response;
      for (let attempt = 0; attempt < 3; attempt++) {
        response = await this.fetcher(GEMINI_BATCH_EMBEDDING_ENDPOINT, {
          method: 'POST',
          redirect: 'error',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
          body: JSON.stringify({ requests }),
          signal: AbortSignal.timeout(25_000),
        });
        if (response.status === 429 && attempt < 2) {
          const retryHeader = Number(response.headers.get('retry-after'));
          await response.body?.cancel();
          const waitMs =
            Number.isFinite(retryHeader) && retryHeader > 0
              ? Math.min(retryHeader * 1000, 70_000)
              : 62_000;
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          continue;
        }
        break;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`EMBEDDING_HTTP_${response.status}`);
      }
      const reader = response.body?.getReader();
      if (!reader) throw new Error('EMBEDDING_NO_BODY');
      const parts: Uint8Array[] = [];
      let bytes = 0;
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          bytes += part.value.length;
          if (bytes > 4 * 1024 * 1024) {
            await reader.cancel();
            throw new Error('EMBEDDING_RESPONSE_BOUND');
          }
          parts.push(part.value);
        }
      } finally {
        reader.releaseLock();
      }
      const raw = JSON.parse(Buffer.concat(parts).toString('utf8')) as {
        embeddings?: { values?: unknown }[];
      };
      if (!Array.isArray(raw.embeddings) || raw.embeddings.length !== slice.length)
        throw new Error('EMBEDDING_INVALID_BATCH');
      for (const item of raw.embeddings) {
        const values = item?.values;
        if (!Array.isArray(values) || values.length !== EMBEDDING_DIMENSION)
          throw new Error('EMBEDDING_INVALID_VECTOR');
        const nums = values.map(Number);
        if (nums.some((n) => !Number.isFinite(n))) throw new Error('EMBEDDING_NON_FINITE');
        results.push(l2Normalize(nums));
      }
    }
    return results;
  }

  embedQuery(text: string): Promise<number[]> {
    return this.request(text, 'RETRIEVAL_QUERY');
  }
}

export function createPolicyEmbedder(): PolicyEmbedder {
  const mode = process.env.POLICY_EMBEDDINGS;
  const apiKey = process.env.GEMINI_API_KEY;
  if (mode === 'gemini' || (mode !== 'local' && apiKey && process.env.NODE_ENV !== 'test')) {
    if (apiKey) return new GeminiPolicyEmbedder(apiKey);
  }
  return new LocalFeatureEmbedder();
}
