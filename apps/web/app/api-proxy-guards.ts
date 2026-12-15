import { isIP } from 'node:net';

const AUTH_BODY_LIMIT_BYTES = 4 * 1024;
const BUYER_BODY_LIMIT_BYTES = 64 * 1024;
const ADMIN_BODY_LIMIT_BYTES = 1024 * 1024;

function normalizeIp(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/^::ffff:(?=\d+\.)/, '');
}

// Only read a platform-guaranteed edge client IP header to prevent attackers from spoofing
// X-Forwarded-For / X-Real-IP / X-Vercel-Forwarded-For and having the proxy HMAC-sign it.
export function extractEdgeClientIp(
  headers: Headers,
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  let headerName: string | undefined;
  if (env.VERCEL === '1') {
    headerName = 'x-vercel-forwarded-for';
  } else {
    const configured = (env.EDGE_CLIENT_IP_HEADER ?? '').trim().toLowerCase();
    if (configured && /^[a-z0-9-]+$/.test(configured)) headerName = configured;
  }
  if (!headerName) return undefined;
  const raw = headers.get(headerName);
  if (!raw) return undefined;
  const candidate = normalizeIp(raw.split(',')[0]);
  return isIP(candidate) !== 0 ? candidate : undefined;
}

export function maxRequestBodyBytes(path: string[]): number {
  const joined = path.join('/').toLowerCase();
  if (/^v1\/auth\/(login|demo-buyer|verification\/(mock|turnstile))$/.test(joined))
    return AUTH_BODY_LIMIT_BYTES;
  if (joined.startsWith('v1/admin/')) return ADMIN_BODY_LIMIT_BYTES;
  return BUYER_BODY_LIMIT_BYTES;
}

export async function readBoundedBody(
  request: Request,
  maxBytes: number,
): Promise<{ body?: Uint8Array<ArrayBuffer>; tooLarge: boolean }> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) return { tooLarge: true };
  }
  if (!request.body) return { tooLarge: false };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { tooLarge: true };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) return { tooLarge: false };
  const merged = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { body: merged, tooLarge: false };
}
