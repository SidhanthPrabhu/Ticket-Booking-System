import { test, expect, type Page } from '@playwright/test';
import { Database } from '../../apps/api/src/db';
import { reconcile } from '../../db/scripts/reconcile';

test.skip(process.env.BROWSER_CONCIERGE_HOLDS !== 'on', 'Requires the isolated concierge stack');

async function findTickets(page: Page, email: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(process.env.SEED_BUYER_PASSWORD!);
  await page
    .getByRole('dialog', { name: 'Sign in to TicketFlow' })
    .getByRole('button', { name: 'Sign in', exact: true })
    .press('Enter');
  await page.getByRole('button', { name: 'Find tickets', exact: true }).click();
  await page.getByRole('combobox', { name: 'City' }).selectOption({ label: 'Bengaluru' });
  await page
    .getByRole('combobox', { name: 'Event title' })
    .selectOption({ label: 'An Evening in Motion' });
  await page.getByRole('combobox', { name: 'Seating' }).selectOption('STANDING');
  await page.getByRole('button', { name: 'Find available tickets' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'An Evening in Motion' })).toBeVisible();
}

test('two buyers sharing the Next.js proxy can sign in and find tickets', async ({ browser }) => {
  if (new URL(process.env.DATABASE_URL!).pathname !== '/ticketflow_m3_browser')
    throw new Error('Local M7 verification requires the disposable browser database.');
  const db = new Database();
  const [first, second] = await Promise.all([browser.newPage(), browser.newPage()]);
  try {
    await Promise.all([
      findTickets(first, 'buyer@example.test'),
      findTickets(second, 'buyer2@example.test'),
    ]);
    const { rows } = await db.query(
      `SELECT scope, count(*)::int AS subjects, sum(admitted)::int AS admissions
       FROM request_budget_windows WHERE scope IN ('login_source', 'login_source_account')
       GROUP BY scope ORDER BY scope`,
    );
    expect(rows).toEqual([
      { scope: 'login_source', subjects: 1, admissions: 2 },
      { scope: 'login_source_account', subjects: 2, admissions: 2 },
    ]);
    expect(await reconcile(db)).toEqual({ consistent: true, violations: [] });
  } finally {
    await Promise.all([first.close(), second.close(), db.pool.end()]);
  }
});

test('verification announces the widget outcome and returns focus when canceled', async ({
  page,
}) => {
  let challengeCount = 0;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/v1/concierge/holds', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body.error?.code === 'VERIFICATION_REQUIRED') {
      const nonce = challengeCount++
        ? '22222222-2222-4222-8222-222222222222'
        : '11111111-1111-4111-8111-111111111111';
      body.error.details.widget = {
        nonce,
        origin: 'http://127.0.0.1:3100',
        site_key: 'synthetic-widget-test-key',
      };
    }
    await route.fulfill({ response, json: body });
  });
  await page.route(
    'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',
    (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `window.turnstile = { render(selector, options) {
        const control = document.createElement('button');
        control.textContent = 'Synthetic verification';
        control.onclick = () => options.cData.startsWith('1')
          ? options['expired-callback']() : options.callback('synthetic-token');
        document.querySelector(selector).append(control);
      } };`,
      }),
  );
  await findTickets(page, 'buyer@example.test');
  const review = page.getByRole('button', { name: 'Review hold' });
  await review.press('Enter');
  await page.getByRole('button', { name: 'Confirm hold', exact: true }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Verify this request' });
  const close = dialog.getByRole('button', { name: 'Close Verify this request' });
  const retry = dialog.getByRole('button', { name: 'Start verification again' });
  const confirm = dialog.getByRole('button', { name: 'Continue', exact: true });
  const widget = dialog
    .frameLocator('iframe[title="Cloudflare verification"]')
    .getByRole('button', { name: 'Synthetic verification' });

  await expect(dialog).toHaveAccessibleDescription(
    'Complete Cloudflare verification to continue. Active hold timers continue running during verification.',
  );
  await expect(dialog.getByRole('heading', { name: 'Verify this request' })).toBeFocused();
  await expect(widget).toBeVisible();
  await close.focus();
  await page.keyboard.press('Tab');
  await expect(widget).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('Start verification again');
  await expect(confirm).toBeDisabled();
  await page.keyboard.press('Tab');
  await expect(retry).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect.poll(() => challengeCount).toBe(2);
  await retry.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(widget).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('status')).toHaveText('Verification complete. Choose Continue.');
  await expect(confirm).toBeEnabled();
  await page.keyboard.press('Tab');
  await expect(retry).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(review).toBeFocused();
});
