import { fail } from './db';

export async function verifyTurnstile(
  secret: string,
  token: string,
  expected: {
    hostname: string;
    action: string;
    id: string;
    now: number;
  },
) {
  let value: unknown;
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(3500),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, response: token, idempotency_key: expected.id }),
    });
    if (!response.ok) throw new Error('Siteverify unavailable');
    value = await response.json();
  } catch {
    fail(
      503,
      'VERIFICATION_UNAVAILABLE',
      'Verification is temporarily unavailable. Start verification again.',
    );
  }
  if (
    !value ||
    typeof value !== 'object' ||
    !('success' in value) ||
    typeof value.success !== 'boolean'
  )
    fail(
      503,
      'VERIFICATION_UNAVAILABLE',
      'Verification is temporarily unavailable. Start verification again.',
    );
  const result = value as Record<string, unknown>;
  if (
    Array.isArray(result['error-codes']) &&
    result['error-codes'].some((code) =>
      ['internal-error', 'invalid-input-secret', 'missing-input-secret'].includes(code),
    )
  )
    fail(
      503,
      'VERIFICATION_UNAVAILABLE',
      'Verification is temporarily unavailable. Start verification again.',
    );
  const solved = typeof result.challenge_ts === 'string' ? Date.parse(result.challenge_ts) : NaN;
  if (
    !result.success ||
    result.hostname !== expected.hostname ||
    result.action !== expected.action ||
    result.cdata !== expected.id ||
    !Number.isFinite(solved) ||
    solved < expected.now - 300_000 ||
    solved > expected.now + 30_000
  )
    fail(403, 'VERIFICATION_INVALID', 'Start verification again.');
}
