export function normalizeHostHeader(
  raw: string | null | undefined,
  protocol: string,
): string | null {
  const value = (raw ?? '').trim();
  if (!value || /[\s,\\/@?#]/.test(value)) return null;
  try {
    const parsed = new URL(`${protocol}//${value}`);
    if (parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') return null;
    return parsed.host;
  } catch {
    return null;
  }
}

export function isWidgetOriginHost(
  headers: Headers,
  env: Record<string, string | undefined> = process.env,
  httpsOnly = false,
): boolean {
  const parent = URL.parse(env.APP_ORIGIN || 'http://localhost:3000');
  const widget = URL.parse(env.TURNSTILE_WIDGET_ORIGIN ?? '');
  if (!parent || !widget || parent.hostname === widget.hostname) return false;
  if (httpsOnly && widget.protocol !== 'https:') return false;

  const host = normalizeHostHeader(headers.get('host'), widget.protocol);
  if (host === widget.host) return true;
  if (widget.protocol === 'https:') {
    const forwardedHost = normalizeHostHeader(
      headers.get('x-forwarded-host')?.split(',')[0],
      widget.protocol,
    );
    if (forwardedHost === widget.host) return true;
  }
  return false;
}

export function buildMainAppCsp(env: Record<string, string | undefined> = process.env): string {
  const widget = URL.parse(env.TURNSTILE_WIDGET_ORIGIN ?? '');
  const frameSrc =
    widget && (widget.protocol === 'https:' || widget.protocol === 'http:')
      ? widget.origin
      : "'none'";
  const scriptSrc =
    env.NODE_ENV === 'development'
      ? "'self' 'unsafe-inline' 'unsafe-eval'"
      : "'self' 'unsafe-inline'";
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "img-src 'self' data: https://image.tmdb.org https://upload.wikimedia.org",
    "style-src 'self' 'unsafe-inline'",
    `script-src ${scriptSrc}`,
    "connect-src 'self'",
    `frame-src ${frameSrc}`,
  ].join('; ');
}

export function isHttpsAppOrigin(env: Record<string, string | undefined> = process.env): boolean {
  return URL.parse(env.APP_ORIGIN || '')?.protocol === 'https:';
}
