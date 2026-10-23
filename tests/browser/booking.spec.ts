import { test, expect, Page, request } from '@playwright/test';
import { randomUUID } from 'node:crypto';
let fixtureTitle = '';
const browserOrigin = new URL(process.env.BROWSER_BASE_URL || 'http://localhost:3000').origin;
test.beforeAll(async () => {
  const context = await request.newContext({
    baseURL: process.env.BROWSER_BASE_URL || 'http://localhost:3000',
  });
  const token = await (await context.get('/api/v1/auth/csrf')).json();
  const login = await context.post('/api/v1/auth/login', {
    headers: { Origin: browserOrigin, 'X-CSRF-Token': token.csrf_token },
    data: { email: 'admin@example.test', password: process.env.SEED_ADMIN_PASSWORD },
  });
  expect(login.ok()).toBe(true);
  const identity = await login.json(),
    headers = { Origin: browserOrigin, 'X-CSRF-Token': identity.csrf_token };
  const events = await (await context.get('/api/v1/admin/events?limit=100')).json(),
    source = events.items.find((e: any) => e.title === 'An Evening in Motion');
  const performances = await (
    await context.get(`/api/v1/admin/events/${source.id}/performances`)
  ).json();
  const { id, status, configuration_version, ...cfg } = performances.items[0];
  const tierIds = cfg.tiers.map((t: any) => t.id);
  cfg.tiers = cfg.tiers.map((t: any) => ({ ...t, id: randomUUID() }));
  cfg.sections = cfg.sections.map((s: any) => ({
    ...s,
    id: randomUUID(),
    pool_id: randomUUID(),
    tier_id: cfg.tiers[tierIds.indexOf(s.tier_id)].id,
    seats: s.seats.map((v: any) => ({ ...v, id: randomUUID() })),
  }));
  fixtureTitle = `Browser booking ${Date.now()}`;
  const created = await context.post('/api/v1/admin/events', {
    headers,
    data: { title: fixtureTitle, description: 'Fictional repeatable browser booking fixture.' },
  });
  expect(created.status()).toBe(201);
  const event = await created.json();
  const configured = await context.post(`/api/v1/admin/events/${event.id}/performances`, {
    headers,
    data: cfg,
  });
  expect(configured.status()).toBe(201);
  const performance = await configured.json();
  expect(
    (
      await context.post(`/api/v1/admin/performances/${performance.id}/publish`, {
        headers,
        data: { expected_configuration_version: 1 },
      })
    ).status(),
  ).toBe(200);
  await context.dispose();
});
async function signIn(page: Page, email: string, password: string) {
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
}
async function showMap(page: Page) {
  await page.getByRole('button', { name: new RegExp(fixtureTitle) }).click();
  await expect(page.getByRole('heading', { name: 'Choose your spot' })).toBeVisible();
}
test('C-36 keyboard seat selection → contact checkout → worker confirmation → refresh', async ({
  page,
}) => {
  await signIn(page, 'buyer@example.test', process.env.SEED_BUYER_PASSWORD!);
  await showMap(page);
  const candidate = page.getByRole('button', { name: /VIP row A seat \d+, available/ }).first();
  const label = (await candidate.getAttribute('aria-label'))!.split(',')[0];
  const seat = page.getByRole('button', { name: new RegExp('^' + label + ',') });
  await seat.focus();
  await page.keyboard.press('Space');
  await expect(seat).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('□ Available', { exact: true })).toBeVisible();
  await expect(page.getByText('▣ Selected', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'artifacts/m2-seat-map.png', fullPage: true });
  await page.getByRole('button', { name: 'Reserve tickets' }).click();
  await expect(page.getByRole('heading', { name: /Front rows · 1 ticket/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: /Front rows · 1 ticket/ })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm contact & simulate payment' }).click();
  await expect(page).toHaveURL(/\/bookings\//);
  await expect(page.getByRole('heading', { name: 'You have a place.' })).toBeVisible();
  const reference = await page.getByRole('heading', { name: /^TF-/ }).textContent();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'You have a place.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^TF-/ })).toHaveText(reference!);
  await page.screenshot({ path: 'artifacts/m2-confirmed-booking.png', fullPage: true });
});
test('standing quantity reaches a persisted booking', async ({ page }) => {
  await signIn(page, 'buyer2@example.test', process.env.SEED_BUYER_PASSWORD!);
  await showMap(page);
  await page.getByRole('button', { name: /Standing · Open floor/ }).click();
  await page.getByLabel('Number of tickets').selectOption('3');
  await page.getByRole('button', { name: 'Reserve tickets' }).click();
  await expect(page.getByRole('heading', { name: /Open floor · 3 ticket/ })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm contact & simulate payment' }).click();
  await expect(page.getByRole('heading', { name: 'You have a place.' })).toBeVisible();
  await expect(page.getByText('3 standing ticket(s)', { exact: false })).toBeVisible();
});
test('admin creates, edits and publishes a draft from the basic UI', async ({ page }) => {
  await signIn(page, 'admin@example.test', process.env.SEED_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Manage events' }).click();
  await expect(page.getByRole('heading', { name: 'Bring the next moment to life.' })).toBeVisible();
  const title = `Browser review ${Date.now()}`;
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByLabel('Description', { exact: true }).fill('Fictional M2 browser fixture.');
  await page.getByRole('button', { name: 'Create event', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Event created. Add a performance next.');
  const start = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 16);
  await page.getByLabel('Starts (your local time)').fill(start);
  await page.getByRole('button', { name: 'Create draft performance' }).click();
  await expect(page.getByText('DRAFT · VERSION 1', { exact: true })).toBeVisible();
  await page.getByLabel('Performance label').fill('Reviewed evening');
  await page.getByRole('button', { name: 'Save draft changes' }).click();
  await expect(page.getByText('DRAFT · VERSION 2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Publish performance' }).click();
  await expect(page.getByText('PUBLISHED · VERSION 2', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publish performance' })).toHaveCount(0);
});
test('map and quantity controls fit a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await showMap(page);
  await expect(page.getByRole('button', { name: /VIP row A seat \d+/ }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('logout then login renews the pre-login CSRF flow in the same page', async ({ page }) => {
  await signIn(page, 'buyer@example.test', process.env.SEED_BUYER_PASSWORD!);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to TicketFlow' })).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill(process.env.SEED_BUYER_PASSWORD!);
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
});
