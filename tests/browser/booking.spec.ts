import { test, expect, Page, request } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Database } from '../../apps/api/src/db';
import { reconcile } from '../../db/scripts/reconcile';
let fixtureTitle = '';
const browserOrigin = new URL(process.env.BROWSER_BASE_URL || 'http://localhost:3000').origin;
test.afterEach(async () => {
  if (process.env.BROWSER_RECONCILE !== 'true') return;
  if (new URL(process.env.DATABASE_URL!).pathname !== '/ticketflow_m3_browser')
    throw new Error('Browser reconciliation requires the disposable browser database.');
  const db = new Database();
  try {
    expect(await reconcile(db)).toEqual({ consistent: true, violations: [] });
  } finally {
    await db.pool.end();
  }
});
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
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page
    .getByRole('dialog', { name: 'Sign in to TicketFlow' })
    .getByRole('button', { name: 'Sign in', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
}
async function showMap(page: Page) {
  await page.getByRole('button', { name: new RegExp(fixtureTitle) }).click();
  await expect(page.getByRole('dialog', { name: 'Choose your spot' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Choose your spot' })).toBeInViewport();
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
  await expect(page.getByText('Available', { exact: true })).toBeVisible();
  await expect(page.getByText('Selected', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'artifacts/m2-seat-map.png', fullPage: false });
  await page.getByRole('button', { name: 'Reserve tickets' }).click();
  await expect(page.getByText(/Front rows · 1 ticket/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Front rows · 1 ticket/)).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Review your reservation' })).toBeVisible();
  await page.getByLabel('Phone number', { exact: true }).fill('+14155552671');
  await page.getByRole('button', { name: 'Confirm contact & simulate payment' }).click();
  await expect(page).toHaveURL(/\/bookings\//);
  await expect(page.getByRole('heading', { name: 'Booking confirmed.' })).toBeVisible();
  const reference = await page.getByRole('heading', { name: /^TF-/ }).textContent();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Booking confirmed.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^TF-/ })).toHaveText(reference!);
  await page.screenshot({ path: 'artifacts/m2-confirmed-booking.png', fullPage: true });
});
test('standing quantity reaches a persisted booking', async ({ page }) => {
  await signIn(page, 'buyer2@example.test', process.env.SEED_BUYER_PASSWORD!);
  await showMap(page);
  await page.getByRole('button', { name: /Standing · Open floor/ }).click();
  await page.getByLabel('Number of tickets').selectOption('3');
  await page.getByRole('button', { name: 'Reserve tickets' }).click();
  await expect(page.getByText(/Open floor · 3 tickets/)).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Review your reservation' })).toBeVisible();
  await page.getByLabel('Phone number', { exact: true }).fill('+14155552671');
  await page.getByRole('button', { name: 'Confirm contact & simulate payment' }).click();
  await expect(page.getByRole('heading', { name: 'Booking confirmed.' })).toBeVisible();
  await expect(page.getByText('3 standing tickets', { exact: false })).toBeVisible();
});
test('admin creates, edits and publishes a draft from the basic UI', async ({ page }) => {
  await signIn(page, 'admin@example.test', process.env.SEED_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Manage events' }).click();
  await expect(page.getByRole('heading', { name: 'Box office studio' })).toBeVisible();
  const title = `Browser review ${Date.now()}`;
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByLabel('Description', { exact: true }).fill('Fictional M2 browser fixture.');
  await page.getByRole('button', { name: 'Create event', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Event created. Add a performance next.');
  const start = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 16);
  await page.getByLabel('Starts (your local time)').fill(start);
  await page.getByRole('button', { name: 'Create draft performance' }).click();
  await expect(page.getByText('DRAFT · VERSION 1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit layout & schedule' }).click();
  await page.getByLabel('Performance label', { exact: true }).fill('Reviewed evening');
  await page.getByRole('button', { name: 'Save layout & schedule' }).click();
  await expect(page.getByText('DRAFT · VERSION 2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Publish performance' }).click();
  await page
    .getByRole('dialog', { name: 'Confirm performance publication' })
    .getByRole('button', { name: 'Confirm & publish' })
    .click();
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
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Sign in to TicketFlow' })).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill('buyer@example.test');
  await page.getByLabel('Password', { exact: true }).fill(process.env.SEED_BUYER_PASSWORD!);
  await page
    .getByRole('dialog', { name: 'Sign in to TicketFlow' })
    .getByRole('button', { name: 'Sign in', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
});

test('event dialogs trap focus, close with Escape and return focus to the event', async ({
  page,
}) => {
  let releaseMap!: () => void;
  const mapGate = new Promise<void>((resolve) => {
    releaseMap = resolve;
  });
  await page.route('**/api/v1/performances/*/map', async (route) => {
    await mapGate;
    await route.continue();
  });
  await page.goto('/');
  const card = page.getByRole('button', { name: new RegExp(fixtureTitle) });
  await card.click();
  const dialog = page.getByRole('dialog', { name: 'Choose your spot' });
  await expect(dialog).toBeVisible();
  try {
    const close = dialog.getByRole('button', { name: 'Close Choose your spot' });
    await close.focus();
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(close).toBeFocused();
  } finally {
    releaseMap();
  }
  await expect(dialog.getByRole('combobox', { name: 'Performance', exact: true })).toBeEnabled();
  await page.keyboard.press('Tab');
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(card).toBeFocused();
});
test('admin can inspect booking contacts, promote an event and open its sponsored banner', async ({
  page,
}) => {
  // Create this test's own booking so the operator view does not depend on earlier cases.
  await signIn(page, 'buyer@example.test', process.env.SEED_BUYER_PASSWORD!);
  await showMap(page);
  await page
    .getByRole('button', { name: /VIP row A seat \d+, available/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Reserve tickets' }).click();
  await page.getByLabel('Phone number', { exact: true }).fill('+14155552671');
  await page.getByRole('button', { name: 'Confirm contact & simulate payment' }).click();
  await expect(page.getByRole('heading', { name: 'Booking confirmed.' })).toBeVisible();
  const reference = (await page.getByRole('heading', { name: /^TF-/ }).textContent())!;
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await signIn(page, 'admin@example.test', process.env.SEED_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Manage events', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Event', exact: true })
    .selectOption({ label: `${fixtureTitle} · Concerts` });
  await page.getByRole('button', { name: 'Booking desk', exact: true }).click();
  await page.getByLabel('Search buyers or reference').fill(reference);
  await page.getByRole('button', { name: 'View bookings', exact: true }).click();
  await expect(page.locator('.desk-booking')).toHaveCount(1);
  await page.locator('.desk-booking summary').first().click();
  await expect(
    page.locator('.desk-detail:visible').getByRole('link', { name: '+14155552671' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Event studio', exact: true }).click();
  await page.getByLabel('Feature this event').check();
  await page.getByLabel('Sponsor name (optional)').fill('Example sponsor (demo)');
  await page.getByLabel('Banner priority').fill('100');
  await page.getByRole('button', { name: 'Save promotion' }).click();
  await expect(page.getByRole('status')).toContainText('Promotion saved');
  try {
    await page.getByRole('button', { name: 'Discover', exact: true }).click();
    await expect(
      page.getByText('Sponsored · Example sponsor (demo)', { exact: true }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: `Get tickets for ${fixtureTitle}`, exact: true })
      .click();
    await expect(page.getByRole('dialog', { name: 'Choose your spot' })).toBeVisible();
    await page.screenshot({ path: 'artifacts/event-studio-seating.png', fullPage: false });
    await page.keyboard.press('Escape');
  } finally {
    const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
    const events = await (await page.request.get('/api/v1/admin/events?limit=100')).json();
    const event = events.items.find((e: any) => e.title === fixtureTitle);
    const response = await page.request.put(`/api/v1/admin/events/${event.id}/promotion`, {
      headers: { Origin: browserOrigin, 'X-CSRF-Token': csrf.csrf_token },
      data: {
        expected_version: event.version,
        promoted: false,
        sponsor_name: null,
        promotion_priority: 0,
      },
    });
    expect(response.ok()).toBe(true);
  }
});
test('admin adds a venue and configures flexible movie seating with an arc preview', async ({
  page,
}) => {
  await signIn(page, 'admin@example.test', process.env.SEED_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Manage events', exact: true }).click();
  await page.getByRole('button', { name: 'Venues', exact: true }).click();
  const venue = `Studio cinema ${Date.now()}`;
  await page.getByLabel('Venue name', { exact: true }).fill(venue);
  await page.getByLabel('Street address', { exact: true }).fill('10 Fictional Road');
  await page.getByLabel('City', { exact: true }).fill('Pune');
  await page.getByRole('combobox', { name: 'Venue type', exact: true }).selectOption('CINEMA');
  await page.getByRole('button', { name: 'Save venue', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Venue saved');
  await page.getByLabel('Search venues').fill(venue);
  await page.getByRole('button', { name: 'Use this venue', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill(`A browser movie ${Date.now()}`);
  await page
    .getByLabel('Description', { exact: true })
    .fill('Fictional movie studio acceptance fixture.');
  await page.getByRole('combobox', { name: 'Category', exact: true }).selectOption('MOVIE');
  await page.getByRole('button', { name: 'Create event', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Event created');
  await page
    .getByLabel('Starts (your local time)')
    .fill(new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 16));
  await page.getByLabel('Total numbered seats', { exact: true }).fill('37');
  await page.getByLabel('VIP seats', { exact: true }).fill('9');
  await page.getByLabel('Standing capacity', { exact: true }).fill('0');
  await expect(page.getByLabel('Seating layout preview').locator('button.seat')).toHaveCount(37);
  await page.getByRole('button', { name: 'Create draft performance' }).click();
  await expect(page.locator('.draft')).toContainText('Front rows: 9');
  await expect(page.locator('.draft')).toContainText('Main seating: 28');
  await page.getByRole('button', { name: 'Publish performance' }).click();
  await page
    .getByRole('dialog', { name: 'Confirm performance publication' })
    .getByRole('button', { name: 'Confirm & publish' })
    .click();
  await expect(page.locator('.draft')).toContainText('PUBLISHED');
  await page.getByRole('button', { name: 'Discover', exact: true }).click();
  await page.getByRole('button', { name: 'Movies', exact: true }).click();
  await expect(page.locator('.event-grid .event-card').first()).toContainText('A browser movie');
  await page.screenshot({ path: 'artifacts/event-studio-discovery.png', fullPage: true });
});

test('C-35 stale selected seat loses to another buyer, refreshes and allows a new selection', async ({
  page,
}) => {
  const competitor = await request.newContext({ baseURL: browserOrigin });
  const bootstrap = await (await competitor.get('/api/v1/auth/csrf')).json();
  const login = await competitor.post('/api/v1/auth/login', {
    headers: { Origin: browserOrigin, 'X-CSRF-Token': bootstrap.csrf_token },
    data: { email: 'buyer2@example.test', password: process.env.SEED_BUYER_PASSWORD },
  });
  expect(login.status()).toBe(200);
  const csrf = (await login.json()).csrf_token;
  let competingHold = '';
  let competed = false;
  await page.route('**/api/v1/holds', async (route) => {
    if (!competed && route.request().method() === 'POST') {
      competed = true;
      const winner = await competitor.post('/api/v1/holds', {
        headers: { Origin: browserOrigin, 'X-CSRF-Token': csrf, 'Idempotency-Key': randomUUID() },
        data: route.request().postDataJSON(),
      });
      expect(winner.status()).toBe(201);
      competingHold = (await winner.json()).hold_id;
    }
    await route.continue();
  });
  try {
    await signIn(page, 'buyer@example.test', process.env.SEED_BUYER_PASSWORD!);
    await showMap(page);
    const candidate = page.getByRole('button', { name: /VIP row A seat \d+, available/ }).first();
    const label = (await candidate.getAttribute('aria-label'))!.split(',')[0];
    await candidate.click();
    await page.getByRole('button', { name: 'Reserve tickets' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Choose your spot' }).getByRole('alert'),
    ).toContainText('Some selected seats are no longer available.');
    await expect(page.getByRole('dialog', { name: 'Choose your spot' })).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp('^' + label + ',') })).toBeDisabled();
    await page.getByRole('button', { name: 'Clear selection', exact: true }).click();
    await page
      .getByRole('button', { name: /VIP row A seat \d+, available/ })
      .first()
      .click();
    await page.getByRole('button', { name: 'Reserve tickets' }).click();
    await expect(page.getByRole('dialog', { name: 'Review your reservation' })).toBeVisible();
    await page.getByRole('button', { name: 'Release reservation', exact: true }).click();
  } finally {
    if (competingHold)
      expect(
        (
          await competitor.post(`/api/v1/holds/${competingHold}/release`, {
            headers: {
              Origin: browserOrigin,
              'X-CSRF-Token': csrf,
              'Idempotency-Key': randomUUID(),
            },
            data: {},
          })
        ).status(),
      ).toBe(200);
    await competitor.dispose();
  }
});
