// Client-only retry behavior: this does not substitute for PostgreSQL/transport race evidence.
const response = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let fetchMock: jest.SpyInstance;
beforeEach(() => {
  jest.resetModules();
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  fetchMock = jest.spyOn(globalThis, 'fetch');
});
afterEach(() => fetchMock.mockRestore());
test('uncertain request retains its exact key across expired auth and CSRF renewal', async () => {
  const { domain, pending } = await import('../apps/web/app/api');
  fetchMock
    .mockResolvedValueOnce(response(200, { csrf_token: 'initial-csrf' }))
    .mockRejectedValueOnce(new TypeError('Network response lost'));
  await expect(domain('/holds', { selection: 'fixture' })).rejects.toThrow('Network response lost');
  const original = pending();
  expect(original?.key).toBeDefined();
  fetchMock.mockResolvedValueOnce(
    response(401, { error: { code: 'UNAUTHENTICATED', message: 'Sign in.', retryable: false } }),
  );
  await expect(domain('/holds', { selection: 'fixture' })).rejects.toMatchObject({
    code: 'UNAUTHENTICATED',
  });
  expect(pending()).toEqual(original);
  fetchMock
    .mockResolvedValueOnce(response(200, { csrf_token: 'renewed-csrf' }))
    .mockResolvedValueOnce(response(201, { hold_id: 'existing-hold' }));
  await expect(domain('/holds', { selection: 'fixture' })).resolves.toEqual({
    hold_id: 'existing-hold',
  });
  expect(pending()).toBeNull();
  const mutations = fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST');
  expect(mutations).toHaveLength(3);
  for (const [, options] of mutations)
    expect((options!.headers as Record<string, string>)['Idempotency-Key']).toBe(original!.key);
});
test('definitive business rejection ends a pending action; logout refreshes the pre-login CSRF flow', async () => {
  const { domain, pending, api } = await import('../apps/web/app/api');
  fetchMock
    .mockResolvedValueOnce(response(200, { csrf_token: 'session-csrf' }))
    .mockResolvedValueOnce(
      response(409, {
        error: { code: 'SEATS_UNAVAILABLE', message: 'Choose again.', retryable: false },
      }),
    );
  await expect(domain('/holds', { selection: 'fixture' })).rejects.toMatchObject({
    code: 'SEATS_UNAVAILABLE',
  });
  expect(pending()).toBeNull();
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await api('/auth/logout', { method: 'POST', body: '{}' });
  fetchMock
    .mockResolvedValueOnce(response(200, { csrf_token: 'bootstrap-csrf' }))
    .mockResolvedValueOnce(
      response(200, { user: { id: 'fixture' }, csrf_token: 'new-session-csrf' }),
    );
  await api('/auth/login', { method: 'POST', body: '{}' });
  expect(fetchMock.mock.calls.at(-2)?.[0]).toBe('/api/v1/auth/csrf');
  expect(
    (fetchMock.mock.calls.at(-1)?.[1]?.headers as Record<string, string>)['X-CSRF-Token'],
  ).toBe('bootstrap-csrf');
});

test('paise remain exact in displayed and entered INR prices', async () => {
  const { rupees, paise } = await import('../apps/web/app/api');
  expect(rupees(75050)).toBe('₹750.50');
  expect(rupees(150000)).toBe('₹1,500');
  expect(paise('750.50')).toBe(75050);
  expect(() => paise('750.005')).toThrow('at most two decimal places');
});

test('verification resumes the same key and keeps proof out of pending storage', async () => {
  const { domain, pending } = await import('../apps/web/app/api');
  const selection = { selection: 'fixture' };
  fetchMock
    .mockResolvedValueOnce(response(200, { csrf_token: 'fixture-csrf' }))
    .mockResolvedValueOnce(
      response(403, {
        error: {
          code: 'VERIFICATION_REQUIRED',
          message: 'Verify.',
          retryable: false,
          details: { challenge: 'fixture-challenge' },
        },
      }),
    )
    .mockRejectedValueOnce(new TypeError('Network response lost'))
    .mockResolvedValueOnce(response(201, { hold_id: 'persisted' }));
  await expect(domain('/holds', selection)).rejects.toMatchObject({
    code: 'VERIFICATION_REQUIRED',
    details: { challenge: 'fixture-challenge' },
  });
  const original = pending();
  await expect(domain('/holds', selection, 'fixture-proof')).rejects.toThrow(
    'Network response lost',
  );
  expect(pending()).toEqual(original);
  expect(sessionStorage.getItem('tf_pending')).not.toContain('fixture-proof');
  await expect(domain('/holds', selection)).resolves.toEqual({ hold_id: 'persisted' });
  const mutations = fetchMock.mock.calls.slice(1).map(([, options]) => options.headers);
  expect(mutations.map((headers) => headers['Idempotency-Key'])).toEqual(
    Array(3).fill(original?.key),
  );
  expect(mutations.map((headers) => headers['X-Human-Verification'])).toEqual([
    undefined,
    'fixture-proof',
    undefined,
  ]);
});

test('uncertain hold keeps its exact key through rate rejection before replay', async () => {
  const { domain, pending } = await import('../apps/web/app/api');
  fetchMock
    .mockResolvedValueOnce(response(200, { csrf_token: 'csrf' }))
    .mockRejectedValueOnce(new TypeError('Response lost'));
  await expect(domain('/holds', { selection: 'fixture' })).rejects.toThrow('Response lost');
  const original = pending();
  fetchMock.mockResolvedValueOnce(
    response(429, {
      error: { code: 'RATE_LIMITED', message: 'Wait before retrying.', retryable: false },
    }),
  );
  await expect(domain('/holds', { selection: 'fixture' })).rejects.toMatchObject({
    code: 'RATE_LIMITED',
  });
  expect(pending()).toEqual(original);
  fetchMock.mockResolvedValueOnce(response(201, { hold_id: 'previously-committed-hold' }));
  await expect(domain('/holds', { selection: 'fixture' })).resolves.toEqual({
    hold_id: 'previously-committed-hold',
  });
  expect(pending()).toBeNull();
  const calls = fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST');
  expect(calls).toHaveLength(3);
  for (const [, options] of calls)
    expect((options!.headers as Record<string, string>)['Idempotency-Key']).toBe(original!.key);
});
