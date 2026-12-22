'use client';
import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import type { Availability, MapView } from '../../../packages/contracts/src';
import { tierColor } from './ui';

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
  onSeat?: (id: string, seatPoolId: string) => void;
  preview?: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const states = new Map(availability?.seats.map((s) => [s.id, s.state]) ?? []);
  const poolsById = new Map(map.pools.map((p) => [p.id, p]));

  const { projected, seatWidthPct, seatHeightPct, minCanvasWidth } = useMemo(() => {
    const rows = new Map<string, typeof map.seats>();
    map.seats.forEach((s) => {
      const key = `${s.pool_id}:${s.row_label}`;
      rows.set(key, [...(rows.get(key) || []), s]);
    });
    const proj = new Map<string, number>();
    rows.forEach((row) => {
      if (row.length < 3 || !row.every((s) => s.y === row[0].y)) return;
      const sorted = [...row].sort((a, b) => a.x - b.x);
      sorted.forEach((s, i) => {
        const t = i / (sorted.length - 1);
        proj.set(s.id, s.y + 24 * (1 - (2 * t - 1) ** 2));
      });
    });

    // Compute exact horizontal & vertical clearances so curved seats never collide.
    let minDx = 38;
    let minDy = 34;
    const positions = map.seats.map((s) => ({ x: s.x, y: proj.get(s.id) ?? s.y }));
    for (let i = 0; i < positions.length; i++) {
      for (let j = i + 1; j < positions.length; j++) {
        const dx = Math.abs(positions[i].x - positions[j].x);
        const dy = Math.abs(positions[i].y - positions[j].y);
        if (dy < 16 && dx > 4) minDx = Math.min(minDx, dx);
        if (dx < 26 && dy > 10) minDy = Math.min(minDy, dy);
      }
    }

    const seatUnitsW = Math.max(22, Math.min(34, minDx * 0.84));
    const seatUnitsH = Math.max(20, Math.min(28, minDy * 0.72));
    const wPct = (seatUnitsW / map.map_width) * 100;
    const hPct = (seatUnitsH / map.map_height) * 100;
    // Ensure a 26px minimum seat button never exceeds its allocated percentage slot.
    const requiredWidth = Math.ceil((26 / wPct) * 100);
    return {
      projected: proj,
      seatWidthPct: wPct,
      seatHeightPct: hPct,
      minCanvasWidth: Math.max(660, Math.min(920, requiredWidth)),
    };
  }, [map]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollWidth > el.clientWidth) {
      el.scrollLeft = Math.round((el.scrollWidth - el.clientWidth) / 2);
    }
  }, [map.performance_id, map.map_width, map.seats.length]);

  const mapStyle = {
    width: '100%',
    minWidth: minCanvasWidth,
    aspectRatio: `${map.map_width}/${map.map_height}`,
    '--seat-w': `${seatWidthPct.toFixed(3)}%`,
    '--seat-h': `${seatHeightPct.toFixed(3)}%`,
  } as CSSProperties;

  return (
    <div
      ref={scrollRef}
      className="map-scroll"
      role="region"
      tabIndex={0}
      aria-label={preview ? 'Seating layout preview' : 'Seat map. Scroll or pan to view all rows.'}
    >
      <div className={`seat-map ${preview ? 'seat-map-preview' : ''}`} style={mapStyle}>
        <svg viewBox={`0 0 ${map.map_width} ${map.map_height}`} aria-hidden="true">
          <rect {...map.stage_geometry} rx="10" className="stage-rect" />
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
            .map((p) => {
              const color = tierColor(p.color_hex, p.tier_label);
              return (
                <g key={p.id}>
                  <rect
                    {...p.geometry}
                    rx="10"
                    fill={color}
                    fillOpacity=".1"
                    stroke={color}
                    strokeWidth="1.5"
                    strokeDasharray="6 6"
                  />
                  <text
                    x={p.geometry.x + p.geometry.width / 2}
                    y={p.geometry.y + p.geometry.height / 2 + 4}
                    textAnchor="middle"
                    className="standing-label"
                  >
                    {p.section_label} · {p.capacity} places
                  </text>
                </g>
              );
            })}
        </svg>
        {map.seats.map((s) => {
          const p = poolsById.get(s.pool_id)!;
          const color = tierColor(p.color_hex, p.tier_label);
          const state = states.get(s.id) || 'AVAILABLE';
          const chosen = selected.includes(s.id);
          const outside = !!poolId && s.pool_id !== poolId;
          const seatStyle = {
            left: `${(s.x / map.map_width) * 100}%`,
            top: `${((projected.get(s.id) ?? s.y) / map.map_height) * 100}%`,
            '--tier-color': color,
          } as CSSProperties;
          return (
            <button
              key={s.id}
              type="button"
              className={`seat ${chosen ? 'chosen' : ''} ${state !== 'AVAILABLE' ? 'unavailable' : ''} ${outside ? 'outside-tier' : ''}`}
              style={seatStyle}
              disabled={preview || state !== 'AVAILABLE'}
              aria-pressed={chosen}
              aria-label={`${p.tier_label} row ${s.row_label} seat ${s.seat_label}, ${chosen ? 'selected' : state.toLowerCase()}${outside && state === 'AVAILABLE' ? ` (switches to ${p.tier_label})` : ''}`}
              onClick={() => onSeat?.(s.id, s.pool_id)}
            >
              {state === 'AVAILABLE' ? `${s.row_label}${s.seat_label}` : '×'}
            </button>
          );
        })}
      </div>
    </div>
  );
}
