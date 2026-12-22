import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { Database } from '../../apps/api/src/db';
import { reconcile } from '../../db/scripts/reconcile';

test.skip(process.env.BROWSER_HUMAN_VERIFICATION !== 'mock', 'Requires the isolated mock stack');

test('keyboard verification resumes login and the exact hold on a narrow screen', async ({
  page,
}) => {
  if (new URL(process.env.DATABASE_URL!).pathname !== '/ticketflow_m3_browser')
    throw new Error('Verification requires the disposable browser database.');
  const origin = new URL(process.env.BROWSER_BASE_URL!).origin;
  const db = new Database();
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    const email = 'buyer@example.test';
    const bootstrap = await (await page.request.get('/api/v1/auth/csrf')).json();
    for (let index = 0; index < 3; index++) {
      const failed = await page.request.post('/api/v1/auth/login', {
        headers: { Origin: origin, 'X-CSRF-Token': bootstrap.csrf_token },
        data: { email, password: 'fictional-wrong-password' },
      });
      expect(failed.status()).toBe(401);
    }
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(process.env.SEED_BUYER_PASSWORD!);
    await page
      .getByRole('dialog', { name: 'Sign in to TicketFlow' })
      .getByRole('button', { name: 'Sign in', exact: true })
      .press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Verify this request' });
    const confirm = dialog.getByRole('button', { name: 'Complete verification' });
    await expect(confirm).toBeInViewport();
    await dialog.getByRole('button', { name: 'Close Verify this request' }).focus();
    await page.keyboard.press('Tab');
    await expect(confirm).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();

    const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
    const { performance_id, unit_price_minor, currency } = (
      await db.query(
        "SELECT performance_id, unit_price_minor, currency FROM inventory_pools WHERE allocation_mode = 'STANDING' LIMIT 1",
      )
    ).rows[0];
    for (let index = 0; index < 4; index++) {
      const response = await page.request.post('/api/v1/holds', {
        headers: {
          Origin: origin,
          'X-CSRF-Token': csrf.csrf_token,
          'Idempotency-Key': randomUUID(),
        },
        data: {
          performance_id,
          pool_id: randomUUID(),
          expected_unit_price_minor: unit_price_minor,
          currency,
          selection: { mode: 'STANDING', quantity: 1 },
        },
      });
      expect(response.status()).toBe(422);
    }
    await page
      .getByRole('button', { name: /An Evening in Motion/ })
      .first()
      .click();
    await page.getByRole('button', { name: /Standing · Open floor/ }).click();
    const reserve = page.getByRole('button', { name: 'Reserve tickets', exact: false });
    await reserve.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(reserve).toBeEnabled();
    await page.getByLabel('Number of tickets').selectOption('2');

    const initialRequest = page.waitForRequest(
      (r) => r.method() === 'POST' && r.url().endsWith('/api/v1/holds'),
    );
    await reserve.press('Enter');
    const initial = await initialRequest;
    await expect(confirm).toBeVisible();
    const retryRequest = page.waitForRequest(
      (r) => r.method() === 'POST' && r.url().endsWith('/api/v1/holds'),
    );
    await confirm.press('Enter');
    const retry = await retryRequest;
    expect(retry.headers()['idempotency-key']).toBe(initial.headers()['idempotency-key']);
    expect(retry.postDataJSON()).toEqual(initial.postDataJSON());
    await expect(page.getByText(/Open floor · 2 tickets/)).toBeVisible();
    expect((await db.query('SELECT count(*) AS n FROM payment_attempts')).rows[0].n).toBe(0);
    expect(await reconcile(db)).toEqual({ consistent: true, violations: [] });
  } finally {
    await db.pool.end();
  }
});
