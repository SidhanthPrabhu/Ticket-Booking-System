#!/usr/bin/env node
// Post-deploy HTTPS smoke and security-boundary verification for M9 Option A.
// Prints sanitized JSON checks only (never logs cookies, tokens, or secrets).

import { setTimeout as sleep } from 'node:timers/promises';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key.startsWith('--') && i + 1 < argv.length) {
      args[key.slice(2)] = argv[++i];
    }
  }
  return args;
}

function normalizeOrigin(value, label) {
  if (!value) throw new Error(`Missing required --${label}`);
  const parsed = URL.parse(value);
  if (!parsed || parsed.protocol !== 'https:' || parsed.origin !== value.replace(/\/+$/, '')) {
    throw new Error(`--${label} must be a clean https:// origin (got ${value})`);
  }
  return parsed.origin;
}

async function fetchWithColdStartRetry(url, options = {}, attempts = 4) {
  let lastError;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(30_000),
        ...options,
      });
      if ([502, 503, 504].includes(res.status) && i < attempts - 1) {
        await sleep(8_000);
        continue;
      }
      return res;
    } catch (error) {
      lastError = error;
      if (i < attempts - 1) await sleep(8_000);
    }
  }
  throw lastError ?? new Error(`Request failed for ${url}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const appOrigin = normalizeOrigin(args['app-origin'], 'app-origin');
  const widgetOrigin = normalizeOrigin(args['widget-origin'], 'widget-origin');
  const apiOrigin = args['api-origin'] ? normalizeOrigin(args['api-origin'], 'api-origin') : null;

  if (new URL(appOrigin).hostname === new URL(widgetOrigin).hostname) {
    throw new Error('--widget-origin must have a distinct hostname from --app-origin');
  }

  const results = [];
  const record = (name, ok, detail) => {
    results.push({ name, ok, detail });
  };

  // 1. App shell & security headers
  const home = await fetchWithColdStartRetry(`${appOrigin}/`);
  const xcto = home.headers.get('x-content-type-options');
  const xfo = home.headers.get('x-frame-options');
  const refPol = home.headers.get('referrer-policy');
  record(
    'app_shell_security_headers',
    home.status === 200 &&
      xcto === 'nosniff' &&
      xfo === 'DENY' &&
      refPol === 'strict-origin-when-cross-origin',
    { status: home.status, xcto, xfo, refPol },
  );

  // 2. Proxied readiness probe (handles Render Free cold start)
  const ready = await fetchWithColdStartRetry(`${appOrigin}/api/v1/health/ready`);
  record('api_ready_via_app_proxy', ready.status === 200, { status: ready.status });

  // 3. CSRF bootstrap sets HttpOnly, Secure, SameSite=Lax cookies
  const csrf = await fetchWithColdStartRetry(`${appOrigin}/api/v1/auth/csrf`);
  const setCookies =
    typeof csrf.headers.getSetCookie === 'function' ? csrf.headers.getSetCookie() : [];
  const hasBootstrap = setCookies.some(
    (c) =>
      c.startsWith('tf_bootstrap=') &&
      /;\s*HttpOnly/i.test(c) &&
      /;\s*Secure/i.test(c) &&
      /;\s*SameSite=Lax/i.test(c),
  );
  const csrfBody = csrf.status === 200 ? await csrf.json().catch(() => ({})) : {};
  record(
    'csrf_secure_cookies',
    csrf.status === 200 && hasBootstrap && Boolean(csrfBody.csrf_token),
    {
      status: csrf.status,
      cookie_count: setCookies.length,
      demo_mode: Boolean(csrfBody.demo_mode),
      environment_label: csrfBody.environment_label ?? null,
    },
  );

  // 4. Published catalog reachable through same-origin proxy
  const events = await fetchWithColdStartRetry(`${appOrigin}/api/v1/events`);
  const eventsBody = events.status === 200 ? await events.json().catch(() => ({})) : {};
  record(
    'published_catalog_available',
    events.status === 200 && Array.isArray(eventsBody.items) && eventsBody.items.length > 0,
    {
      status: events.status,
      event_count: Array.isArray(eventsBody.items) ? eventsBody.items.length : 0,
    },
  );

  // 5. Widget origin serves strict CSP sandbox ONLY on /verification-widget
  const widgetPage = await fetchWithColdStartRetry(`${widgetOrigin}/verification-widget`);
  const csp = widgetPage.headers.get('content-security-policy') ?? '';
  record(
    'widget_origin_csp_sandbox',
    widgetPage.status === 200 &&
      csp.includes('sandbox allow-scripts allow-same-origin') &&
      csp.includes(`frame-ancestors ${appOrigin}`),
    { status: widgetPage.status, has_csp: Boolean(csp) },
  );

  // 6. Strict cross-host isolation (wrong host -> 404)
  const widgetOnApp = await fetchWithColdStartRetry(`${appOrigin}/verification-widget`);
  const rootOnWidget = await fetchWithColdStartRetry(`${widgetOrigin}/`);
  const apiOnWidget = await fetchWithColdStartRetry(`${widgetOrigin}/api/v1/events`);
  record(
    'cross_host_isolation_404',
    widgetOnApp.status === 404 && rootOnWidget.status === 404 && apiOnWidget.status === 404,
    {
      widget_on_app: widgetOnApp.status,
      root_on_widget: rootOnWidget.status,
      api_on_widget: apiOnWidget.status,
    },
  );

  // 7. Cross-origin CSRF rejection on direct API origin (when supplied)
  if (apiOrigin) {
    const directReady = await fetchWithColdStartRetry(`${apiOrigin}/api/v1/health/ready`);
    const badOrigin = await fetchWithColdStartRetry(`${apiOrigin}/api/v1/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://untrusted.example.invalid',
        'x-ticketflow-client-ip': '203.0.113.99',
      },
      body: JSON.stringify({ email: 'buyer@example.test', password: 'wrong-password-123' }),
    });
    record(
      'direct_api_rejects_foreign_origin',
      directReady.status === 200 && badOrigin.status === 403,
      { direct_ready: directReady.status, foreign_origin_status: badOrigin.status },
    );
  }

  const passed = results.every((r) => r.ok);
  console.log(JSON.stringify({ passed, appOrigin, widgetOrigin, apiOrigin, results }, null, 2));
  process.exitCode = passed ? 0 : 1;
}

main().catch((error) => {
  console.error(
    JSON.stringify({
      passed: false,
      error: error instanceof Error ? error.message : 'SMOKE_CHECK_FAILED',
    }),
  );
  process.exitCode = 1;
});
