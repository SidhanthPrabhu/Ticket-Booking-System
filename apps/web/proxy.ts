import { NextResponse, type NextRequest } from 'next/server';

// Enforce strict host isolation on the hosted HTTPS Turnstile widget origin:
// the widget hostname serves ONLY /verification-widget and returns 404 for all other routes.
export function proxy(request: NextRequest) {
  const parent = URL.parse(process.env.APP_ORIGIN || 'http://localhost:3000');
  const widget = URL.parse(process.env.TURNSTILE_WIDGET_ORIGIN ?? '');
  if (
    parent &&
    widget &&
    widget.protocol === 'https:' &&
    parent.hostname !== widget.hostname &&
    request.headers.get('host') === widget.host &&
    request.nextUrl.pathname !== '/verification-widget'
  ) {
    return new NextResponse(null, { status: 404 });
  }
  return NextResponse.next();
}
