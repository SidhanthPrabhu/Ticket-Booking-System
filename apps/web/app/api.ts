'use client';
import { MAX_UNIT_PRICE_MINOR, type ApiError } from '../../../packages/contracts/src';
let csrf = '';
let csrfPending: Promise<string> | null = null;
export class RequestError extends Error {
  constructor(
    public code: string,
    message: string,
    public retryable = false,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}
async function ensureCsrf(): Promise<string> {
  if (csrf) return csrf;
  if (!csrfPending) {
    csrfPending = api<{ csrf_token: string }>('/auth/csrf')
      .then((result) => {
        csrf = result.csrf_token;
        return csrf;
      })
      .finally(() => {
        csrfPending = null;
      });
  }
  return csrfPending;
}
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const isMutation = method !== 'GET' && method !== 'HEAD';
  const token = isMutation ? await ensureCsrf() : '';
  const extraHeaders: Record<string, string> = {};
  if (options.headers instanceof Headers) {
    options.headers.forEach((value, key) => {
      extraHeaders[key] = value;
    });
  } else if (Array.isArray(options.headers)) {
    for (const [key, value] of options.headers) extraHeaders[key] = value;
  } else if (options.headers) {
    Object.assign(extraHeaders, options.headers);
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(isMutation ? { 'X-CSRF-Token': token } : {}),
    ...extraHeaders,
  };
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
  });
  const body = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) {
    const e = body && typeof body === 'object' ? (body as ApiError).error : undefined;
    if (
      (e?.code && ['UNAUTHENTICATED', 'CSRF_REJECTED'].includes(e.code)) ||
      (!e && [401, 403].includes(response.status))
    )
      csrf = '';
    throw new RequestError(
      e?.code || 'REQUEST_FAILED',
      e?.message || 'The request failed.',
      e?.retryable || response.status >= 500,
      e?.details,
    );
  }
  if (path === '/auth/logout') csrf = '';
  if (
    body &&
    typeof body === 'object' &&
    'csrf_token' in body &&
    typeof (body as { csrf_token?: unknown }).csrf_token === 'string'
  )
    csrf = (body as { csrf_token: string }).csrf_token;
  return body as T;
}
interface Pending {
  path: string;
  body: unknown;
  key: string;
}
export function pending(): Pending | null {
  try {
    return JSON.parse(sessionStorage.getItem('tf_pending') || 'null');
  } catch {
    return null;
  }
}
export function clearPending() {
  try {
    sessionStorage.removeItem('tf_pending');
  } catch {
    /* Storage may be restricted in sandboxed/private contexts. */
  }
}
export async function domain<T>(path: string, body: unknown, proof?: string): Promise<T> {
  const old = pending();
  if (old && (old.path !== path || JSON.stringify(old.body) !== JSON.stringify(body)))
    throw new RequestError(
      'OUTCOME_UNCERTAIN',
      'Retry the pending request before changing your selection.',
    );
  const operation = old ?? { path, body, key: crypto.randomUUID() };
  try {
    sessionStorage.setItem('tf_pending', JSON.stringify(operation));
  } catch {
    /* Continue with in-memory key if sessionStorage write fails. */
  }
  try {
    const result = await api<T>(path, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: {
        'Idempotency-Key': operation.key,
        ...(proof ? { 'X-Human-Verification': proof } : {}),
      },
    });
    clearPending();
    return result;
  } catch (e) {
    // Auth, CSRF or rate rejection cannot resolve a prior request whose response was lost.
    if (
      e instanceof RequestError &&
      !e.retryable &&
      ![
        'UNAUTHENTICATED',
        'FORBIDDEN',
        'CSRF_REJECTED',
        'RATE_LIMITED',
        'VERIFICATION_REQUIRED',
      ].includes(e.code)
    )
      clearPending();
    throw e;
  }
}
export const rupees = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: value % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value / 100);
export const showTime = (value: string, zone = 'Asia/Kolkata') =>
  new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: zone,
  }).format(new Date(value));

export function paise(value: string, maxMinor = MAX_UNIT_PRICE_MINOR): number {
  if (!/^\d+(\.\d{1,2})?$/.test(value))
    throw new RequestError('INVALID_PRICE', 'Enter a price with at most two decimal places.');
  const [whole, fraction = ''] = value.split('.');
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(result) || result > maxMinor)
    throw new RequestError('INVALID_PRICE', 'Price exceeds the supported range.');
  return result;
}
