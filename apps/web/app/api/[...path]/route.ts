import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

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
  'x-request-id',
] as const;

const FORWARDED_RESPONSE_HEADERS = [
  'content-type',
  'cache-control',
  'retry-after',
  'x-request-id',
  'x-api-instance',
  'x-catalog-cache',
  'x-content-type-options',
  'vary',
  'location',
] as const;

function normalizeIp(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/^::ffff:(?=\d+\.)/, '');
}

function extractEdgeClientIp(headers: Headers): string | undefined {
  for (const name of ['x-vercel-forwarded-for', 'x-real-ip', 'x-forwarded-for']) {
    const raw = headers.get(name);
    if (!raw) continue;
    const candidate = normalizeIp(raw.split(',')[0]);
    if (isIP(candidate) !== 0) return candidate;
  }
  return undefined;
}

function isIsolatedHttpsWidgetHost(request: Request): boolean {
  const parent = URL.parse(process.env.APP_ORIGIN || 'http://localhost:3000');
  const widget = URL.parse(process.env.TURNSTILE_WIDGET_ORIGIN ?? '');
  return Boolean(
    parent &&
    widget &&
    widget.protocol === 'https:' &&
    parent.hostname !== widget.hostname &&
    request.headers.get('host') === widget.host,
  );
}

async function proxyApiRequest(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  if (isIsolatedHttpsWidgetHost(request)) return new Response(null, { status: 404 });

  const { path } = await context.params;
  if (!path.length || path.some((segment) => segment === '..' || segment === '.')) {
    return Response.json(
      { error: { code: 'INVALID_REQUEST', message: 'Invalid API path.', retryable: false } },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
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
  const proxyHeader = (process.env.TRUSTED_PROXY_HEADER || 'x-ticketflow-client-ip').toLowerCase();
  if (proxySecret.length >= 32) {
    const clientIp = extractEdgeClientIp(request.headers);
    if (clientIp) {
      const ts = Date.now();
      const sig = createHmac('sha256', proxySecret)
        .update(`proxy-client-ip:v1:${clientIp}:${ts}`)
        .digest('hex');
      upstreamHeaders.set(proxyHeader, clientIp);
      upstreamHeaders.set('x-ticketflow-proxy-ts', String(ts));
      upstreamHeaders.set('x-ticketflow-proxy-sig', sig);
    }
  }

  const hasBody = !['GET', 'HEAD'].includes(request.method.toUpperCase());
  const body = hasBody ? await request.arrayBuffer() : undefined;

  let upstream: Response;
  try {
    upstream = await fetch(targetUrl, {
      method: request.method,
      headers: upstreamHeaders,
      body: body && body.byteLength > 0 ? body : undefined,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(55_000),
    });
  } catch {
    return Response.json(
      {
        error: {
          code: 'DEPENDENCY_UNAVAILABLE',
          message: 'The API service is starting up or unavailable. Try again in a moment.',
          retryable: true,
        },
      },
      { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' } },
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

  if (upstream.status === 204 || upstream.status === 304) {
    return new Response(null, { status: upstream.status, headers: responseHeaders });
  }
  return new Response(await upstream.arrayBuffer(), {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export const GET = proxyApiRequest;
export const HEAD = proxyApiRequest;
export const POST = proxyApiRequest;
export const PUT = proxyApiRequest;
export const PATCH = proxyApiRequest;
export const DELETE = proxyApiRequest;
export const OPTIONS = proxyApiRequest;
