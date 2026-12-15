import { Inject, Injectable } from '@nestjs/common';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import {
  conciergeInput,
  ConciergeFilters,
  ConciergeResult,
  holdInput,
  HoldInput,
  uuid,
} from '../../../packages/contracts/src';
import { Database, fail } from './db';
import { parse } from './identity';
import { HumanVerification } from './human-verification';

type Candidate = {
  event_id: string;
  event_title: string;
  performance_label: string | null;
  starts_at: Date;
  venue: string;
  city: string;
  timezone: string;
  tier: string;
  section: string;
  performance_id: string;
  pool_id: string;
  allocation_mode: 'SEATED' | 'STANDING';
  unit_price_minor: number;
  currency: 'INR';
};
type OpenSeat = { id: string; pool_id: string; row_label: string; seat_label: string };
const proposalInput = z
  .object({ proposal: z.string().max(2400), approved: z.literal(true) })
  .strict();
const proposalContent = z
  .object({
    id: uuid,
    actor: z.string().regex(/^[0-9a-f]{64}$/),
    expires: z.number().int(),
    request: holdInput,
  })
  .strict();

function consecutiveSeats(seats: OpenSeat[], quantity: number) {
  const rows = new Map<string, Map<number, OpenSeat>>();
  for (const seat of seats) {
    if (!/^\d{1,12}$/.test(seat.seat_label)) continue;
    const numbers = rows.get(seat.row_label) ?? new Map<number, OpenSeat>();
    const number = Number(seat.seat_label);
    if (!numbers.has(number)) numbers.set(number, seat);
    rows.set(seat.row_label, numbers);
  }
  for (const row of rows.values()) {
    for (const number of row.keys()) {
      const group = Array.from({ length: quantity }, (_, index) => row.get(number + index));
      if (group.every((seat): seat is OpenSeat => seat !== undefined)) return group;
    }
  }
  return [];
}

@Injectable()
export class Concierge {
  readonly holds = process.env.CONCIERGE_HOLDS === 'on';
  private readonly secret = process.env.CSRF_SECRET ?? '';

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(HumanVerification) verification: HumanVerification,
  ) {
    if (this.holds && !verification.enabled)
      throw new Error('Concierge holds require configured human verification.');
  }

  private signature(value: string) {
    return createHmac('sha256', this.secret).update(`concierge:hold:v1:${value}`).digest('hex');
  }

  private offer(actor: string, expires: number, request: HoldInput) {
    const value = Buffer.from(
      JSON.stringify({
        id: randomUUID(),
        actor: this.signature(`actor:${actor}`),
        expires,
        request,
      }),
    ).toString('base64url');
    return `${value}.${this.signature(value)}`;
  }

  approved(actor: string, body: unknown) {
    if (!this.holds) fail(404, 'NOT_FOUND', 'Resource not found.');
    const { proposal } = parse(proposalInput, body);
    const invalid = () =>
      fail(403, 'CONCIERGE_APPROVAL_INVALID', 'Search again and confirm a current option.');
    const match = /^([\w-]+)\.([\da-f]{64})$/.exec(proposal);
    if (!match) return invalid();
    const [, payload, signature] = match;
    if (!timingSafeEqual(Buffer.from(signature), Buffer.from(this.signature(payload))))
      return invalid();
    let content: z.infer<typeof proposalContent>;
    try {
      content = proposalContent.parse(JSON.parse(Buffer.from(payload, 'base64url').toString()));
    } catch {
      return invalid();
    }
    const expectedActor = this.signature(`actor:${actor}`);
    if (!timingSafeEqual(Buffer.from(content.actor), Buffer.from(expectedActor))) return invalid();
    return { request: content.request, approval: { id: content.id, expires: content.expires } };
  }

  async filters(): Promise<ConciergeFilters> {
    return this.db.transaction(async (c) => {
      const { rows: events } = await c.query<ConciergeFilters['events'][number]>(
        `SELECT e.title, array_agg(DISTINCT p.venue_snapshot->>'city' ORDER BY p.venue_snapshot->>'city') AS cities
         FROM performances p JOIN events e ON e.id = p.event_id
         WHERE p.status = 'PUBLISHED' AND p.sales_open_at <= statement_timestamp()
           AND p.sales_close_at > statement_timestamp() AND p.starts_at > statement_timestamp()
         GROUP BY e.title ORDER BY lower(e.title), e.title`,
      );
      return { events };
    }, true);
  }

  async options(actor: string, body: unknown): Promise<ConciergeResult> {
    const input = parse(conciergeInput, body);
    const mode = input.seating === 'CONSECUTIVE' ? 'SEATED' : input.seating;
    return this.db.transaction(async (c) => {
      const checked: Date = (await c.query('SELECT clock_timestamp() AS checked')).rows[0].checked;
      const candidates: Candidate[] = (
        await c.query<Candidate>(
          `SELECT e.id AS event_id, e.title AS event_title, p.label AS performance_label, p.starts_at,
                p.venue_snapshot->>'name' AS venue, p.venue_snapshot->>'city' AS city,
                p.venue_snapshot->>'timezone' AS timezone, t.label AS tier, s.label AS section,
                p.id AS performance_id, i.id AS pool_id, i.allocation_mode, i.unit_price_minor, i.currency
         FROM performances p JOIN events e ON e.id = p.event_id
         JOIN inventory_pools i ON i.performance_id = p.id
         JOIN sections s ON s.id = i.section_id JOIN tiers t ON t.id = i.tier_id
         WHERE p.status = 'PUBLISHED' AND p.sales_open_at <= $1 AND p.sales_close_at > $1 AND p.starts_at > $1
           AND i.available >= $2 AND ($3::bigint IS NULL OR i.unit_price_minor * $2 <= $3)
           AND ($4::text IS NULL OR strpos(lower(e.title), lower($4)) > 0)
           AND ($5::text IS NULL OR lower(p.venue_snapshot->>'city') = lower($5))
           AND ($6::text IS NULL OR e.category = $6)
           AND ($7::date IS NULL OR (p.starts_at AT TIME ZONE (p.venue_snapshot->>'timezone'))::date = $7)
           AND ($8::text = 'ANY' OR i.allocation_mode = $8)
           AND ($9::text IS NULL OR e.title = $9)
         ORDER BY p.starts_at, i.unit_price_minor, e.title, i.id LIMIT 25`,
          [
            checked,
            input.quantity,
            input.max_total_minor ?? null,
            input.event ?? null,
            input.city ?? null,
            input.category ?? null,
            input.date ?? null,
            mode,
            input.event_title ?? null,
          ],
        )
      ).rows;
      const inspected = candidates.slice(0, 24);
      const seated = inspected.filter((candidate) => candidate.allocation_mode === 'SEATED');
      const availableByPool = new Map<string, OpenSeat[]>();
      if (seated.length) {
        const rows = (
          await c.query<OpenSeat>(
            `SELECT seat.* FROM unnest($1::uuid[]) AS candidate(pool_id)
           CROSS JOIN LATERAL (
             SELECT id, pool_id, row_label, seat_label, display_order FROM performance_seats
             WHERE pool_id = candidate.pool_id AND state = 'AVAILABLE'
             ORDER BY display_order, id LIMIT $2
           ) AS seat ORDER BY seat.pool_id, seat.display_order, seat.id`,
            [
              seated.map((candidate) => candidate.pool_id),
              input.seating === 'CONSECUTIVE' ? 5000 : input.quantity,
            ],
          )
        ).rows;
        for (const seat of rows) {
          const pool = availableByPool.get(seat.pool_id) ?? [];
          pool.push(seat);
          availableByPool.set(seat.pool_id, pool);
        }
      }
      const options: ConciergeResult['options'] = [];
      for (const candidate of inspected) {
        const open = availableByPool.get(candidate.pool_id) ?? [];
        const seats =
          input.seating === 'CONSECUTIVE' && input.quantity > 1
            ? consecutiveSeats(open, input.quantity)
            : open.slice(0, input.quantity);
        if (candidate.allocation_mode === 'SEATED' && seats.length !== input.quantity) continue;
        const {
          performance_id,
          pool_id,
          allocation_mode,
          unit_price_minor,
          currency,
          starts_at,
          ...publicFields
        } = candidate;
        const request: HoldInput = {
          performance_id,
          pool_id,
          expected_unit_price_minor: unit_price_minor,
          currency,
          selection:
            allocation_mode === 'STANDING'
              ? { mode: 'STANDING', quantity: input.quantity }
              : {
                  mode: 'SEATED',
                  quantity: input.quantity,
                  seat_ids: seats.map((seat) => seat.id),
                },
        };
        options.push({
          ...publicFields,
          starts_at: starts_at.toISOString(),
          request,
          seats: seats.map(({ row_label, seat_label }) => ({ row_label, seat_label })),
          total_minor: input.quantity * unit_price_minor,
          proposal: this.holds ? this.offer(actor, checked.getTime() + 120_000, request) : null,
        });
        if (options.length === 7) break;
      }
      return {
        options: options.slice(0, 6),
        checked_at: checked.toISOString(),
        limited: options.length > 6 || candidates.length > 24,
      };
    }, true);
  }

  async cleanup() {
    if (!this.holds) return;
    await this.db.transaction((c) =>
      c.query(`WITH expired AS (
      SELECT id FROM consumed_concierge_approvals WHERE expires_at <= statement_timestamp()
      ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED
    ) DELETE FROM consumed_concierge_approvals a USING expired e WHERE a.id = e.id`),
    );
  }
}
