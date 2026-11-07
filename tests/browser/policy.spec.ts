import { test, expect, Page } from '@playwright/test';
import { Database } from '../../apps/api/src/db';
import { reconcile } from '../../db/scripts/reconcile';

test.beforeEach(async ({ page }) => {
  test.skip(
    process.env.BROWSER_POLICY_TESTS !== 'true',
    'Run against the isolated M6 stack with a published collection.',
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill('buyer@example.test');
  await page.getByLabel('Password', { exact: true }).fill(process.env.SEED_BUYER_PASSWORD!);
  await page
    .getByRole('dialog', { name: 'Welcome to TicketFlow' })
    .getByRole('button', { name: 'Sign in →', exact: true })
    .click();
  await page.getByRole('button', { name: 'Policy help', exact: true }).click();
});
test.afterEach(async () => {
  if (process.env.BROWSER_POLICY_TESTS !== 'true') return;
  if (new URL(process.env.DATABASE_URL!).pathname !== '/ticketflow_m3_browser')
    throw new Error('Disposable browser DB required');
  const db = new Database();
  try {
    expect(await reconcile(db)).toEqual({ consistent: true, violations: [] });
  } finally {
    await db.pool.end();
  }
});
async function ask(page: Page, question: string) {
  await page.getByLabel('Policy question', { exact: true }).fill(question);
  await page.getByRole('button', { name: 'Ask about policies', exact: true }).click();
}
test('policy question returns cited extracts and exact public source version', async ({ page }) => {
  await ask(page, 'Is a phone required for new checkout?');
  await expect(
    page.getByText('Relevant approved policy passages are shown below.', { exact: false }),
  ).toBeVisible();
  const link = page.getByRole('link', { name: /Read source and version — checkout-contact/ });
  await expect(link).toBeVisible();
  const target = await link.getAttribute('href');
  await page.screenshot({ path: 'artifacts/m6/policy-help.png', fullPage: true });
  await page.goto(target!);
  await expect(
    page.getByRole('heading', { name: 'Checkout contact requirements', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Published policy evidence', { exact: true })).toBeVisible();
  await expect(
    page.getByText('Phone required for new checkout; unverified contact', { exact: true }),
  ).toBeVisible();
});
test('missing policy abstains; no model, hold or payment call is made', async ({ page }) => {
  const mutations: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/holds|checkout|11434/.test(r.url())) mutations.push(r.url());
  });
  await ask(page, 'Does the venue allow backpacks?');
  await expect(
    page.getByText("I don't have an approved venue or commercial policy for that.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /Read source and version/ })).toHaveCount(0);
  expect(mutations).toEqual([]);
  await page.getByRole('button', { name: 'Discover', exact: true }).click();
  await expect(page.getByRole('button', { name: /An Evening in Motion/ })).toBeVisible();
});
test('Q&A unavailable leaves manual discovery usable', async ({ page }) => {
  await page.route('**/api/v1/policies/questions', (r) =>
    r.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        error: {
          code: 'DEPENDENCY_UNAVAILABLE',
          message: 'Policy database unavailable.',
          retryable: true,
        },
      }),
    }),
  );
  await ask(page, 'Hold duration?');
  await expect(
    page.getByRole('region', { name: 'TicketFlow policy help' }).getByRole('alert'),
  ).toContainText('Manual booking remains available.');
  await page.getByRole('button', { name: 'Discover', exact: true }).click();
  await expect(page.getByRole('button', { name: /An Evening in Motion/ })).toBeVisible();
});

test('policy help rejects unsupported topics and shows focused ticket-limit evidence', async ({
  page,
}) => {
  await ask(
    page,
    'One confirmed ticket and five tickets in a live hold: can an account acquire a seventh?',
  );
  await expect(
    page.getByRole('link', { name: /Read source and version — ticket-limit/ }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /Read source and version/ })).toHaveCount(1);
  await ask(page, 'May visitors bring umbrellas inside the auditorium?');
  await expect(
    page.getByText("I don't have enough approved policy evidence to answer that.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /Read source and version/ })).toHaveCount(0);
});
