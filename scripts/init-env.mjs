import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const databasePassword = randomBytes(24).toString('hex');
const values = {
  POSTGRES_USER: 'ticketflow',
  POSTGRES_DB: 'ticketflow',
  POSTGRES_PASSWORD: databasePassword,
  DATABASE_URL: `postgres://ticketflow:${databasePassword}@db:5432/ticketflow`,
  APP_ORIGIN: 'http://localhost:3000',
  CSRF_SECRET: randomBytes(32).toString('hex'),
  SEED_BUYER_PASSWORD: randomBytes(20).toString('base64url'),
  SEED_ADMIN_PASSWORD: randomBytes(20).toString('base64url'),
  COOKIE_SECURE: 'false',
  SIMULATOR_SCENARIO: 'success',
};
try {
  writeFileSync(
    '.env',
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}\n`)
      .join(''),
    { flag: 'wx', mode: 0o600 },
  );
  console.log(
    'Created local .env. View it locally for the seeded demo passwords; keep it out of Git.',
  );
} catch (error) {
  if (error.code === 'EEXIST') {
    console.log('Existing .env preserved.');
  } else throw error;
}
