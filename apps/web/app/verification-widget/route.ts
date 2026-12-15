import { randomBytes } from 'node:crypto';
import { isWidgetOriginHost } from '../host-isolation';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  const parent = URL.parse(process.env.APP_ORIGIN || 'http://localhost:3000');
  if (!parent || !isWidgetOriginHost(request.headers, process.env, false))
    return new Response(null, { status: 404 });
  const widget = URL.parse(process.env.TURNSTILE_WIDGET_ORIGIN ?? '');
  const nonce = randomBytes(16).toString('base64');
  return new Response(
    `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Verification widget</title></head>
<body style="margin:0"><div id="widget"></div><script nonce="${nonce}">
  const parentOrigin = ${JSON.stringify(parent.origin)};
  const send = (type, value) => window.parent.postMessage({ type, value }, parentOrigin);
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || event.origin !== parentOrigin || event.data?.type !== 'ticketflow-widget-init') return;
    const { siteKey, action, id } = event.data;
    if (!/^[\\w-]{20,100}$/.test(siteKey) || !['login', 'hold'].includes(action) || !/^[\\da-f-]{36}$/.test(id)) return;
    if (document.querySelector('script[src]')) return;
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.onload = () => {
      try {
        window.turnstile.render('#widget', {
          sitekey: siteKey, action, cData: id, size: 'flexible', 'response-field': false,
          callback: (token) => send('ticketflow-widget-token', token),
          'error-callback': () => send('ticketflow-widget-error'),
          'expired-callback': () => send('ticketflow-widget-error'),
          'timeout-callback': () => send('ticketflow-widget-error'),
        });
      } catch { send('ticketflow-widget-error'); }
    };
    script.onerror = () => send('ticketflow-widget-error');
    document.head.append(script);
  });
</script></body></html>`,
    {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        ...(widget?.protocol === 'https:'
          ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' }
          : {}),
        'Content-Security-Policy': `sandbox allow-scripts allow-same-origin; default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors ${parent.origin}; script-src 'nonce-${nonce}' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src https://challenges.cloudflare.com; style-src 'unsafe-inline'`,
      },
    },
  );
}
