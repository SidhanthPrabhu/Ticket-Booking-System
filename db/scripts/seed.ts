import { randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { Database } from '../../apps/api/src/db';
import { Catalog } from '../../apps/api/src/catalog';
export async function seed(db: Database) {
  const buyer = process.env.SEED_BUYER_PASSWORD,
    admin = process.env.SEED_ADMIN_PASSWORD;
  if (
    !buyer ||
    !admin ||
    buyer.startsWith('REPLACE_') ||
    admin.startsWith('REPLACE_') ||
    buyer.length < 12 ||
    admin.length < 12
  )
    throw new Error('Supply local seed passwords of at least 12 characters.');
  const accounts = [
    ['buyer@example.test', 'Demo Buyer', buyer, 'BUYER'],
    ['buyer2@example.test', 'Second Buyer', buyer, 'BUYER'],
    ['admin@example.test', 'Demo Admin', admin, 'ADMIN'],
  ];
  for (const [email, name, password, role] of accounts) {
    if ((await db.query('SELECT id FROM users WHERE email=$1', [email])).rowCount) continue;
    const hash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    await db.query(
      'INSERT INTO users(id,email,full_name,password_hash,role) VALUES($1,$2,$3,$4,$5) ON CONFLICT(email) DO NOTHING',
      [randomUUID(), email, name, hash, role],
    );
  }
  const adminId = (await db.query("SELECT id FROM users WHERE email='admin@example.test'")).rows[0]
    .id;
  let venueId = (
    await db.query(
      "SELECT id FROM venues WHERE name='TicketFlow Demo Hall' ORDER BY created_at LIMIT 1",
    )
  ).rows[0]?.id;
  if (!venueId) {
    venueId = randomUUID();
    await db.query(
      `INSERT INTO venues(id,name,address_line1,city,country_code,timezone,created_by) VALUES($1,'TicketFlow Demo Hall','1 Example Avenue','Bengaluru','IN','Asia/Kolkata',$2)`,
      [venueId, adminId],
    );
  }
  // Seed catalog once. Reruns preserve all existing allocations, snapshots and prices.
  const catalog = new Catalog(db);
  const existing = (
    await db.query(
      "SELECT id FROM events WHERE title='An Evening in Motion' ORDER BY created_at LIMIT 1",
    )
  ).rows[0];
  if (existing) {
    const performance = (
      await db.query(
        'SELECT id,status,configuration_version FROM performances WHERE event_id=$1 ORDER BY created_at LIMIT 1',
        [existing.id],
      )
    ).rows[0];
    if (performance) {
      if (performance.status === 'DRAFT')
        await catalog.publish(performance.id, {
          expected_configuration_version: performance.configuration_version,
        });
      return;
    }
  }
  const event =
    existing ??
    (await catalog.createEvent(adminId, {
      title: 'An Evening in Motion',
      description:
        'A fictional live music evening for exploring TicketFlow. Choose numbered VIP seats or a place in the standing section.',
      category: 'Live music',
      language: 'English',
    }));
  const tier = randomUUID(),
    standingTier = randomUUID();
  const time = Date.now();
  const config = {
    venue_id: venueId,
    label: 'Evening show',
    starts_at: new Date(time + 30 * 86400000).toISOString(),
    ends_at: new Date(time + 30 * 86400000 + 7200000).toISOString(),
    sales_open_at: new Date(time - 86400000).toISOString(),
    sales_close_at: new Date(time + 29 * 86400000).toISOString(),
    map_width: 800,
    map_height: 540,
    stage_label: 'STAGE',
    stage_geometry: { x: 220, y: 20, width: 360, height: 65 },
    tiers: [
      {
        id: tier,
        label: 'VIP',
        description: 'Numbered seats close to the stage',
        color_hex: '#8e58ba',
      },
      { id: standingTier, label: 'Standing', color_hex: '#26867b' },
    ],
    sections: [
      {
        id: randomUUID(),
        label: 'Front rows',
        allocation_mode: 'SEATED',
        geometry: { x: 100, y: 120, width: 600, height: 230 },
        pool_id: randomUUID(),
        tier_id: tier,
        unit_price_minor: 150000,
        currency: 'INR',
        capacity: 24,
        seats: Array.from({ length: 24 }, (_, i) => ({
          id: randomUUID(),
          row_label: ['A', 'B', 'C'][Math.floor(i / 8)],
          seat_label: String((i % 8) + 1),
          x: 150 + (i % 8) * 70,
          y: 160 + Math.floor(i / 8) * 70,
        })),
      },
      {
        id: randomUUID(),
        label: 'Open floor',
        allocation_mode: 'STANDING',
        geometry: { x: 100, y: 390, width: 600, height: 100 },
        pool_id: randomUUID(),
        tier_id: standingTier,
        unit_price_minor: 75000,
        currency: 'INR',
        capacity: 40,
        seats: [],
      },
    ],
  };
  const p = await catalog.configure(adminId, event.id, null, config);
  await catalog.publish(p.id, { expected_configuration_version: 1 });
}
if (require.main === module) {
  const db = new Database();
  seed(db)
    .then(() => console.log('Demo seed ready (existing data preserved).'))
    .finally(() => db.pool.end())
    .catch(() => {
      console.error('SEED_FAILED: check local credentials and migrated database.');
      process.exitCode = 1;
    });
}
