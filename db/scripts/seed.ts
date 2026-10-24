import { randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { Database } from '../../apps/api/src/db';
import { Catalog } from '../../apps/api/src/catalog';
import { arcLayout } from '../../packages/contracts/src/layout';
async function seedCore(db: Database) {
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
      category: 'CONCERT',
      language: 'English',
    }));
  const time = Date.now();
  const config = {
    venue_id: venueId,
    label: 'Evening show',
    starts_at: new Date(time + 30 * 86400000).toISOString(),
    ends_at: new Date(time + 30 * 86400000 + 7200000).toISOString(),
    sales_open_at: new Date(time - 86400000).toISOString(),
    sales_close_at: new Date(time + 29 * 86400000).toISOString(),
    ...arcLayout(
      {
        seated: 24,
        vip: 24,
        standing: 40,
        seatsPerRow: 8,
        vipPrice: 150000,
        standardPrice: 100000,
        standingPrice: 75000,
        stageLabel: 'STAGE',
      },
      randomUUID,
    ),
  };
  const p = await catalog.configure(adminId, event.id, null, config);
  await catalog.publish(p.id, { expected_configuration_version: 1 });
}
export async function seed(db: Database, extras = false) {
  await seedCore(db);
  if (!extras) return;
  const catalog = new Catalog(db),
    adminId = (await db.query("SELECT id FROM users WHERE email='admin@example.test'")).rows[0].id;
  for (const sample of [
    {
      title: 'Midnight on the Coast',
      category: 'MOVIE',
      description:
        'A fictional big-screen story of unexpected journeys and finding your way home. Settle in for an evening at the movies.',
      venue: 'The Picture House',
      type: 'CINEMA',
      seated: 72,
      vip: 16,
      standing: 0,
      price: 45000,
    },
    {
      title: 'The Funny Side of Friday',
      category: 'STAND_UP',
      description:
        'A fictional night of sharp observations, everyday absurdities and very good company. Pull up a seat and laugh a little louder.',
      venue: 'The Small Room',
      type: 'CLUB',
      seated: 48,
      vip: 12,
      standing: 0,
      price: 80000,
    },
  ]) {
    if ((await db.query('SELECT id FROM events WHERE title=$1', [sample.title])).rowCount) continue;
    let venue = (await db.query('SELECT id FROM venues WHERE name=$1', [sample.venue])).rows[0];
    if (!venue)
      venue = await catalog.saveVenue(adminId, null, {
        name: sample.venue,
        address_line1: '2 Fictional Lane',
        address_line2: null,
        city: 'Bengaluru',
        region: 'Karnataka',
        postal_code: '560001',
        country_code: 'IN',
        timezone: 'Asia/Kolkata',
        venue_type: sample.type,
      });
    const e = await catalog.createEvent(adminId, {
      title: sample.title,
      description: sample.description,
      category: sample.category,
      language: 'English',
    });
    const now = Date.now(),
      starts = now + 35 * 86400000;
    const p = await catalog.configure(adminId, e.id, null, {
      venue_id: venue.id,
      label: 'Evening show',
      starts_at: new Date(starts).toISOString(),
      ends_at: new Date(starts + 7200000).toISOString(),
      sales_open_at: new Date(now - 86400000).toISOString(),
      sales_close_at: new Date(starts - 60000).toISOString(),
      ...arcLayout(
        {
          seated: sample.seated,
          vip: sample.vip,
          standing: sample.standing,
          seatsPerRow: 12,
          vipPrice: sample.price + 20000,
          standardPrice: sample.price,
          standingPrice: sample.price,
          stageLabel: sample.category === 'MOVIE' ? 'SCREEN' : 'STAGE',
        },
        randomUUID,
      ),
    });
    await catalog.publish(p.id, { expected_configuration_version: 1 });
    if (sample.category === 'MOVIE')
      await catalog.promote(e.id, {
        expected_version: 1,
        promoted: true,
        sponsor_name: null,
        promotion_priority: 10,
      });
  }
}
if (require.main === module) {
  const db = new Database();
  seed(db, true)
    .then(() => console.log('Demo seed ready (existing data preserved).'))
    .finally(() => db.pool.end())
    .catch(() => {
      console.error('SEED_FAILED: check local credentials and migrated database.');
      process.exitCode = 1;
    });
}
