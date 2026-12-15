import { NextResponse, type NextRequest } from 'next/server';
import { buildMainAppCsp, isHttpsAppOrigin, isWidgetOriginHost } from './app/host-isolation';

// Enforce strict host isolation on the hosted HTTPS Turnstile widget origin:
// the widget hostname serves ONLY /verification-widget and returns 404 for all other routes.
// Also attach dynamic main-app CSP (allowing the configured widget iframe origin) and HSTS on HTTPS.
export function proxy(request: NextRequest) {
  if (
    isWidgetOriginHost(request.headers, process.env, true) &&
    request.nextUrl.pathname !== '/verification-widget'
  ) {
    return new NextResponse(null, { status: 404 });
  }

  const response = NextResponse.next();
  if (request.nextUrl.pathname !== '/verification-widget') {
    response.headers.set('Content-Security-Policy', buildMainAppCsp(process.env));
    if (isHttpsAppOrigin(process.env)) {
      response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
