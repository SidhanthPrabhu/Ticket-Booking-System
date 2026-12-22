import { test, expect } from '@playwright/test';
import { Database } from '../../apps/api/src/db';
import { reconcile } from '../../db/scripts/reconcile';
import type { ConciergeFilters } from '../../packages/contracts/src';

test('verification frame blocks provider code from the parent DOM and browser storage', async ({
  page,
}) => {
  await page.route(
    'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',
    (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `
      window.turnstile = { render(selector, options) {
        let domBlocked = false; let storageBlocked = false;
        try { void window.parent.document.body; } catch { domBlocked = true; }
          try { storageBlocked = window.localStorage.getItem('parent-only-fixture') !== 'parent-value'; } catch { storageBlocked = true; }
        options.callback(domBlocked && storageBlocked ? 'synthetic-isolation-passed' : 'synthetic-isolation-failed');
      } };`,
      }),
  );
  await page.goto('/');
  const result = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        window.localStorage.setItem('parent-only-fixture', 'parent-value');
        const widgetOrigin = 'http://127.0.0.1:3100';
        const frame = document.createElement('iframe');
        frame.sandbox.add('allow-scripts', 'allow-same-origin');
        frame.src = `${widgetOrigin}/verification-widget`;
        const timer = window.setTimeout(() => resolve('no-frame-response'), 8000);
        frame.onload = () =>
          frame.contentWindow!.postMessage(
            {
              type: 'ticketflow-widget-init',
              siteKey: 'synthetic-widget-test-key',
              action: 'hold',
              id: '11111111-1111-4111-8111-111111111111',
            },
            widgetOrigin,
          );
        window.addEventListener('message', (event) => {
          if (
            event.source === frame.contentWindow &&
            event.origin === widgetOrigin &&
            event.data?.type === 'ticketflow-widget-token'
          ) {
            window.clearTimeout(timer);
            resolve(event.data.value);
          }
        });
        document.body.append(frame);
      }),
  );
  expect(result).toBe('synthetic-isolation-passed');
});

test.skip(
  process.env.BROWSER_CONCIERGE_HOLDS !== 'on',
  'Requires the isolated concierge mock stack',
);

test('search, exact hold confirmation and verification lead to manual checkout', async ({
  page,
}) => {
  if (new URL(process.env.DATABASE_URL!).pathname !== '/ticketflow_m3_browser')
    throw new Error('Concierge browser tests require the disposable database.');
  const db = new Database();
  async function counts() {
    return (
      await db.query(
        'SELECT (SELECT count(*) FROM holds) AS holds, (SELECT count(*) FROM payment_attempts) AS payments',
      )
    ).rows[0];
  }
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/v1/concierge/filters', async (route) => {
      const response = await route.fetch();
      const filters: ConciergeFilters = await response.json();
      filters.events.push({ title: 'Fictional Pune Show', cities: ['Pune'] });
      await route.fulfill({ response, json: filters });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByLabel('Email', { exact: true }).fill('buyer2@example.test');
    await page.getByLabel('Password', { exact: true }).fill(process.env.SEED_BUYER_PASSWORD!);
    await page
      .getByRole('dialog', { name: 'Sign in to TicketFlow' })
      .getByRole('button', { name: 'Sign in', exact: true })
      .click();
    await page.getByRole('button', { name: 'Find tickets', exact: true }).click();
    const city = page.getByRole('combobox', { name: 'City' });
    const event = page.getByRole('combobox', { name: 'Event title' });
    await expect(city).toHaveValue('');
    await expect(event).toHaveValue('');
    await city.selectOption({ label: 'Bengaluru' });
    await event.selectOption({ label: 'An Evening in Motion' });
    await city.selectOption({ label: 'Pune' });
    await expect(event).toHaveValue('');
    await expect(event.locator('option')).toHaveText(['Any event', 'Fictional Pune Show']);
    await city.selectOption({ label: 'Bengaluru' });
    await event.selectOption({ label: 'An Evening in Motion' });
    await page.getByLabel('Seating', { exact: true }).selectOption('STANDING');
    await page.getByLabel('Tickets', { exact: true }).selectOption('2');
    await page.getByLabel('Total budget (₹)').fill('1500');
    await page.getByRole('button', { name: 'Find available tickets' }).press('Enter');
    await expect(page.getByRole('heading', { name: 'An Evening in Motion' })).toBeVisible();
    await expect(page.getByText('₹1,500 total', { exact: true })).toBeVisible();
    expect(await counts()).toEqual({ holds: 0, payments: 0 });
    await page.getByRole('button', { name: 'Review hold' }).press('Enter');
    const review = page.getByRole('dialog', { name: 'Confirm this hold' });
    await expect(review.getByText(/Open floor.*2 ticket/)).toBeVisible();
    expect(await counts()).toEqual({ holds: 0, payments: 0 });
    await review.getByRole('button', { name: 'Confirm hold' }).press('Enter');
    const verification = page.getByRole('dialog', { name: 'Verify this request' });
    await expect(verification).toBeVisible();
    expect(await counts()).toEqual({ holds: 0, payments: 0 });
    await verification.getByRole('button', { name: 'Complete verification' }).press('Enter');
    await expect(page.getByText(/Open floor · 2 tickets/)).toBeVisible();
    expect(await counts()).toEqual({ holds: 1, payments: 0 });
    expect(await reconcile(db)).toEqual({ consistent: true, violations: [] });
  } finally {
    await db.pool.end();
  }
});
