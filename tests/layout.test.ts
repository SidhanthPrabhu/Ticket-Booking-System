import { randomUUID } from 'node:crypto';
import { arcLayout } from '../packages/contracts/src/layout';
import { validateConfiguration } from '../apps/api/src/catalog';
const base = {
  seated: 63,
  vip: 11,
  standing: 100,
  seatsPerRow: 12,
  vipPrice: 150000,
  standardPrice: 90000,
  standingPrice: 50000,
  stageLabel: 'STAGE',
};
test('arc layouts preserve exact capacity, distinct IDs and valid bounds across small, large and standing-only venues', () => {
  for (const options of [
    base,
    { ...base, seated: 1, vip: 0, standing: 0 },
    { ...base, seated: 1000, vip: 377, seatsPerRow: 24 },
    { ...base, seated: 0, vip: 0 },
  ]) {
    const layout = arcLayout(options, randomUUID),
      now = Date.now();
    const cfg = validateConfiguration({
      ...layout,
      venue_id: randomUUID(),
      starts_at: new Date(now + 86400000).toISOString(),
      sales_open_at: new Date(now).toISOString(),
      sales_close_at: new Date(now + 3600000).toISOString(),
    });
    expect(cfg.sections.flatMap((s) => s.seats)).toHaveLength(options.seated);
    expect(cfg.sections.reduce((n, s) => n + s.capacity, 0)).toBe(
      options.seated + options.standing,
    );
    const vip = cfg.tiers.find((t) => t.label === 'VIP');
    expect(
      cfg.sections.filter((s) => s.tier_id === vip?.id).reduce((n, s) => n + s.capacity, 0),
    ).toBe(options.vip);
  }
});
test('invalid tier counts and excessively tall layouts fail before persistence', () => {
  for (const options of [
    { ...base, vip: 64 },
    { ...base, seated: 0, vip: 0, standing: 0 },
    { ...base, seated: 1000, vip: 0, seatsPerRow: 4 },
  ])
    expect(() => arcLayout(options, randomUUID)).toThrow();
});
