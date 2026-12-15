'use client';
import type { ApiError } from '../../../packages/contracts/src';
let csrf = '';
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
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (options.method && options.method !== 'GET' && !csrf) {
    const result = await api<{ csrf_token: string }>('/auth/csrf');
    csrf = result.csrf_token;
  }
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(options.method && options.method !== 'GET' ? { 'X-CSRF-Token': csrf } : {}),
      ...options.headers,
    },
  });
  const body = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) {
    const e = (body as ApiError).error;
    if (['UNAUTHENTICATED', 'CSRF_REJECTED'].includes(e?.code)) csrf = '';
    throw new RequestError(
      e?.code || 'REQUEST_FAILED',
      e?.message || 'The request failed.',
      e?.retryable || response.status >= 500,
      e?.details,
    );
  }
  if (path === '/auth/logout') csrf = '';
  if (body.csrf_token) csrf = body.csrf_token;
  return body as T;
}
export interface Pending {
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
export async function domain<T>(path: string, body: unknown, proof?: string): Promise<T> {
  const old = pending();
  if (old && (old.path !== path || JSON.stringify(old.body) !== JSON.stringify(body)))
    throw new RequestError(
      'OUTCOME_UNCERTAIN',
      'Retry the pending request before changing your selection.',
    );
  const operation = old ?? { path, body, key: crypto.randomUUID() };
  sessionStorage.setItem('tf_pending', JSON.stringify(operation));
  try {
    const result = await api<T>(path, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: {
        'Idempotency-Key': operation.key,
        ...(proof ? { 'X-Human-Verification': proof } : {}),
      },
    });
    sessionStorage.removeItem('tf_pending');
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
      sessionStorage.removeItem('tf_pending');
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

export function paise(value: string): number {
  if (!/^\d+(\.\d{1,2})?$/.test(value))
    throw new RequestError('INVALID_PRICE', 'Enter a price with at most two decimal places.');
  const [whole, fraction = ''] = value.split('.');
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(result) || result > 1_000_000_000)
    throw new RequestError('INVALID_PRICE', 'Price exceeds the supported range.');
  return result;
}
