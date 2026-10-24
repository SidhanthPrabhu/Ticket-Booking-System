import type { Configuration } from './index';

export interface LayoutOptions {
  seated: number;
  vip: number;
  standing: number;
  seatsPerRow: number;
  vipPrice: number;
  standardPrice: number;
  standingPrice: number;
  stageLabel: string;
}
const rowLabel = (index: number): string => {
  let result = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    result = String.fromCharCode(65 + ((n - 1) % 26)) + result;
  return result;
};
/** Each numbered row follows an arc facing the stage; IDs belong to a new draft only. */
export function arcLayout(
  o: LayoutOptions,
  makeId: () => string,
): Pick<
  Configuration,
  'map_width' | 'map_height' | 'stage_label' | 'stage_geometry' | 'tiers' | 'sections'
> {
  if (
    ![o.seated, o.vip, o.standing, o.seatsPerRow].every(Number.isInteger) ||
    o.seated < 0 ||
    o.seated > 1000 ||
    o.vip < 0 ||
    o.vip > o.seated ||
    o.standing < 0 ||
    o.standing > 1000000 ||
    o.seated + o.standing === 0 ||
    o.seatsPerRow < 4 ||
    o.seatsPerRow > 24
  )
    throw new Error(
      'Choose 0–1,000 numbered seats, VIP seats within that total, 4–24 seats per row, and at least one seat or standing place.',
    );
  const tiers: Configuration['tiers'] = [],
    sections: Configuration['sections'] = [];
  let nextRow = 0;
  for (const [count, label, sectionLabel, color, price] of [
    [o.vip, 'VIP', 'Front rows', '#8054bd', o.vipPrice],
    [o.seated - o.vip, 'Standard', 'Main seating', '#347dba', o.standardPrice],
  ] as const) {
    if (!count) continue;
    const tierId = makeId(),
      firstRow = nextRow;
    const seats: Configuration['sections'][number]['seats'] = [];
    for (let offset = 0; offset < count; offset += o.seatsPerRow) {
      const n = Math.min(o.seatsPerRow, count - offset),
        row = nextRow++;
      const span = Math.min(760, Math.max(0, n - 1) * 38);
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? 0.5 : i / (n - 1);
        seats.push({
          id: makeId(),
          row_label: rowLabel(row),
          seat_label: String(i + 1),
          x: Math.round(450 - span / 2 + span * t),
          y: Math.round(160 + row * 62 + 34 * (1 - (2 * t - 1) ** 2)),
        });
      }
    }
    tiers.push({ id: tierId, label, color_hex: color });
    sections.push({
      id: makeId(),
      pool_id: makeId(),
      tier_id: tierId,
      label: sectionLabel,
      allocation_mode: 'SEATED',
      unit_price_minor: price,
      currency: 'INR',
      capacity: count,
      seats,
      geometry: { x: 40, y: 140 + firstRow * 62, width: 820, height: (nextRow - firstRow) * 62 },
    });
  }
  const standingY = 160 + nextRow * 62;
  if (standingY + 130 > 10000)
    throw new Error('Increase seats per row to keep the layout within the supported map size.');
  if (o.standing) {
    const tierId = makeId();
    tiers.push({ id: tierId, label: 'Standing', color_hex: '#26867b' });
    sections.push({
      id: makeId(),
      pool_id: makeId(),
      tier_id: tierId,
      label: 'Open floor',
      allocation_mode: 'STANDING',
      unit_price_minor: o.standingPrice,
      currency: 'INR',
      capacity: o.standing,
      geometry: { x: 100, y: standingY, width: 700, height: 90 },
      seats: [],
    });
  }
  return {
    map_width: 900,
    map_height: standingY + (o.standing ? 130 : 40),
    stage_label: o.stageLabel,
    stage_geometry: { x: 270, y: 28, width: 360, height: 58 },
    tiers,
    sections,
  };
}
