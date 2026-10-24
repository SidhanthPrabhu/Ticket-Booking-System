'use client';
import type { Availability, MapView } from '../../../packages/contracts/src';
export default function SeatMap({
  map,
  availability,
  poolId,
  selected = [],
  onSeat,
  preview = false,
}: {
  map: MapView;
  availability?: Availability | null;
  poolId?: string;
  selected?: string[];
  onSeat?: (id: string) => void;
  preview?: boolean;
}) {
  const states = new Map(availability?.seats.map((s) => [s.id, s.state]) ?? []);
  // Legacy published layouts retain their stored coordinates and inventory IDs.
  // A visual arc within each existing row makes those layouts readable without rewriting sold inventory.
  const rows = new Map<string, typeof map.seats>();
  map.seats.forEach((s) => {
    const key = `${s.pool_id}:${s.row_label}`;
    rows.set(key, [...(rows.get(key) || []), s]);
  });
  const projected = new Map<string, number>();
  rows.forEach((row) => {
    if (row.length < 3 || !row.every((s) => s.y === row[0].y)) return;
    const sorted = [...row].sort((a, b) => a.x - b.x);
    sorted.forEach((s, i) => {
      const t = i / (sorted.length - 1);
      projected.set(s.id, s.y + 24 * (1 - (2 * t - 1) ** 2));
    });
  });
  return (
    <div
      className="map-scroll"
      tabIndex={0}
      aria-label={preview ? 'Seating layout preview' : 'Seat map. Scroll to see all rows.'}
    >
      <div
        className="seat-map"
        style={{ width: '100%', minWidth: 720, aspectRatio: `${map.map_width}/${map.map_height}` }}
      >
        <svg viewBox={`0 0 ${map.map_width} ${map.map_height}`} aria-hidden="true">
          <rect {...map.stage_geometry} rx="26" fill="#e2e5df" />
          <text
            x={map.stage_geometry.x + map.stage_geometry.width / 2}
            y={map.stage_geometry.y + map.stage_geometry.height / 2 + 5}
            textAnchor="middle"
            className="stage-label"
          >
            {map.stage_label}
          </text>
          {map.pools
            .filter((p) => p.allocation_mode === 'STANDING')
            .map((p) => (
              <g key={p.id}>
                <rect
                  {...p.geometry}
                  rx="20"
                  fill={p.color_hex}
                  fillOpacity=".12"
                  stroke={p.color_hex}
                  strokeDasharray="6 6"
                />
                <text
                  x={p.geometry.x + p.geometry.width / 2}
                  y={p.geometry.y + p.geometry.height / 2}
                  textAnchor="middle"
                  className="stage-label"
                >
                  {p.section_label} · {p.capacity} places
                </text>
              </g>
            ))}
        </svg>
        {map.seats.map((s) => {
          const p = map.pools.find((p) => p.id === s.pool_id)!;
          const state = states.get(s.id) || 'AVAILABLE',
            chosen = selected.includes(s.id),
            outside = !!poolId && s.pool_id !== poolId;
          return (
            <button
              key={s.id}
              type="button"
              className={`seat ${chosen ? 'chosen' : ''} ${state !== 'AVAILABLE' ? 'unavailable' : ''} ${outside ? 'outside-tier' : ''}`}
              style={{
                left: `${(s.x / map.map_width) * 100}%`,
                top: `${((projected.get(s.id) ?? s.y) / map.map_height) * 100}%`,
                borderColor: p.color_hex,
                color: chosen ? 'white' : p.color_hex,
                background: chosen ? p.color_hex : undefined,
              }}
              disabled={preview || state !== 'AVAILABLE' || outside}
              aria-pressed={chosen}
              aria-label={`${p.tier_label} row ${s.row_label} seat ${s.seat_label}, ${chosen ? 'selected' : state.toLowerCase()}`}
              onClick={() => onSeat?.(s.id)}
            >
              {state === 'AVAILABLE' ? `${s.row_label}${s.seat_label}` : '×'}
            </button>
          );
        })}
      </div>
    </div>
  );
}
