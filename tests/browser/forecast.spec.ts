import { test, expect, type Page } from '@playwright/test';
import { Database } from '../../apps/api/src/db';
import { reconcile } from '../../db/scripts/reconcile';
import report from '../../docs/testing/m8/forecast-v1.json';

async function signIn(page: Page, role: 'admin' | 'buyer') {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(`${role}@example.test`);
  await page
    .getByLabel('Password', { exact: true })
    .fill((role === 'admin' ? process.env.SEED_ADMIN_PASSWORD : process.env.SEED_BUYER_PASSWORD)!);
  await page
    .getByRole('dialog', { name: 'Sign in to TicketFlow' })
    .getByRole('button', { name: 'Sign in', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
}

test.afterEach(async () => {
  if (process.env.BROWSER_RECONCILE !== 'true') return;
  if (new URL(process.env.DATABASE_URL!).pathname !== '/ticketflow_m3_browser')
    throw new Error('Forecast browser reconciliation requires the disposable test database.');
  const db = new Database();
  try {
    expect(await reconcile(db)).toEqual({ consistent: true, violations: [] });
  } finally {
    await db.pool.end();
  }
});

test('admin can compare fictional forecast results across cohorts on a narrow screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'admin');
  await page.getByRole('button', { name: 'Manage events' }).click();
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/') && request.method() !== 'GET')
      writes.push(request.method());
  });
  await page.getByRole('button', { name: 'Forecasts' }).press('Enter');
  const panel = page.getByRole('region', { name: 'Seven-day ticket sales forecast' });
  await expect(
    panel.getByText('All sales shown here are fictional.', { exact: false }),
  ).toBeVisible();
  await expect(panel.getByRole('status')).toContainText(`${report.holdout.windows} forecasts`);
  const errors = panel.getByRole('table', { name: 'Forecast errors in tickets' });
  const format = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
  await expect(errors.getByRole('row', { name: /Nearest historical events/ })).toContainText(
    format.format(report.holdout.candidate.mae),
  );
  await panel.getByRole('combobox', { name: 'Evaluation cohort' }).selectOption('stress');
  await expect(panel.getByRole('status')).toContainText(`${report.stress.windows} forecasts`);
  await expect(errors.getByRole('row', { name: /Nearest historical events/ })).toContainText(
    format.format(report.stress.candidate.mae),
  );
  await panel.getByText('Mean absolute error by event type and sales age').press('Enter');
  await expect(panel.getByRole('rowheader', { name: 'After 21 days on sale' })).toBeVisible();
  expect(await panel.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(390);
  expect(writes).toEqual([]);
});

test('buyer navigation keeps forecasting in the admin workspace', async ({ page }) => {
  await signIn(page, 'buyer');
  await page.getByRole('button', { name: 'Find tickets' }).click();
  await expect(page.getByRole('heading', { name: 'Find tickets' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Manage events' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Forecasts' })).toHaveCount(0);
});
