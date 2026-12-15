import { createHmac, randomUUID } from 'node:crypto';
import {
  DEFAULT_TRUSTED_PROXY_HEADER,
  PROXY_CLIENT_IP_SIGNATURE_PREFIX,
} from '../../../../../packages/contracts/src';
import { extractEdgeClientIp, maxRequestBodyBytes, readBoundedBody } from '../../api-proxy-guards';
import { isWidgetOriginHost } from '../../host-isolation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'content-type',
  'cookie',
  'origin',
  'referer',
  'user-agent',
  'idempotency-key',
  'x-csrf-token',
  'x-human-verification',
] as const;

const FORWARDED_RESPONSE_HEADERS = [
  'content-type',
  'cache-control',
  'retry-after',
  'idempotency-replayed',
  'x-request-id',
  'x-api-instance',
  'x-catalog-cache',
  'x-rate-limit',
  'x-content-type-options',
  'vary',
] as const;

function proxyError(
  status: number,
  code: string,
  message: string,
  retryable: boolean,
  extraHeaders?: Record<string, string>,
): Response {
  const requestId = randomUUID();
  return Response.json(
    { request_id: requestId, error: { code, message, retryable } },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
        'X-Request-Id': requestId,
        ...extraHeaders,
      },
    },
  );
}

async function proxyApiRequest(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  if (isWidgetOriginHost(request.headers, process.env, true))
    return new Response(null, { status: 404 });

  const { path } = await context.params;
  if (
    !path.length ||
    path[0] !== 'v1' ||
    path.some((segment) => !segment || segment === '..' || segment === '.' || segment.includes('/'))
  ) {
    return proxyError(400, 'INVALID_REQUEST', 'Invalid API path.', false);
  }

  const upstreamBase = (process.env.API_INTERNAL_URL || 'http://api:3001').replace(/\/+$/, '');
  const incomingUrl = new URL(request.url);
  const targetUrl = `${upstreamBase}/api/${path.map(encodeURIComponent).join('/')}${incomingUrl.search}`;

  const upstreamHeaders = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) upstreamHeaders.set(name, value);
  }

  const proxySecret = (process.env.TRUSTED_PROXY_SECRET ?? '').trim();
  const proxyHeader = (
    process.env.TRUSTED_PROXY_HEADER || DEFAULT_TRUSTED_PROXY_HEADER
  ).toLowerCase();
  if (proxySecret.length >= 32) {
    const clientIp = extractEdgeClientIp(request.headers, process.env);
    if (clientIp) {
      const ts = Date.now();
      const sig = createHmac('sha256', proxySecret)
        .update(`${PROXY_CLIENT_IP_SIGNATURE_PREFIX}${clientIp}:${ts}`)
        .digest('hex');
      upstreamHeaders.set(proxyHeader, clientIp);
      upstreamHeaders.set('x-ticketflow-proxy-ts', String(ts));
      upstreamHeaders.set('x-ticketflow-proxy-sig', sig);
    }
  }

  const method = request.method.toUpperCase();
  const hasBody = !['GET', 'HEAD'].includes(method);
  let body: Uint8Array<ArrayBuffer> | undefined;
  if (hasBody) {
    let parsed: { body?: Uint8Array<ArrayBuffer>; tooLarge: boolean };
    try {
      parsed = await readBoundedBody(request, maxRequestBodyBytes(path));
    } catch {
      return proxyError(400, 'INVALID_REQUEST', 'Could not read request body.', false);
    }
    if (parsed.tooLarge) {
      return proxyError(413, 'INVALID_REQUEST', 'Request body is too large.', false);
    }
    body = parsed.body;
  }

  let upstream: Response;
  let responseBuffer: ArrayBuffer | null = null;
  try {
    upstream = await fetch(targetUrl, {
      method,
      headers: upstreamHeaders,
      body: body && body.byteLength > 0 ? body : undefined,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(55_000),
    });
    if (method !== 'HEAD' && ![204, 205, 304].includes(upstream.status)) {
      responseBuffer = await upstream.arrayBuffer();
    }
  } catch {
    return proxyError(
      503,
      'DEPENDENCY_UNAVAILABLE',
      'The API service is starting up or unavailable. Try again in a moment.',
      true,
      { 'Retry-After': '5' },
    );
  }

  const responseHeaders = new Headers();
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) responseHeaders.set(name, value);
  }
  const setCookies =
    typeof upstream.headers.getSetCookie === 'function' ? upstream.headers.getSetCookie() : [];
  for (const cookie of setCookies) responseHeaders.append('set-cookie', cookie);

  if (responseBuffer === null) {
    return new Response(null, { status: upstream.status, headers: responseHeaders });
  }
  return new Response(responseBuffer, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

function methodNotAllowed(): Response {
  return proxyError(405, 'INVALID_REQUEST', 'Method not allowed.', false, {
    Allow: 'GET, HEAD, POST, PUT',
  });
}

export const GET = proxyApiRequest;
export const HEAD = proxyApiRequest;
export const POST = proxyApiRequest;
export const PUT = proxyApiRequest;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
