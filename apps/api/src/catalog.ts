import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database, Client, fail, Row } from './db';
import { parse } from './identity';
import {
  configurationInput,
  eventInput,
  eventUpdateInput,
  promotionInput,
  venueInput,
  venueUpdateInput,
  Configuration,
  versionInput,
  uuid,
} from '../../../packages/contracts/src';
import { z } from 'zod';
export function id(value: string) {
  return parse(uuid, value);
}
export function page(query: Record<string, any>) {
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    fail(400, 'INVALID_REQUEST', 'Page limit must be between 1 and 100.');
  let cursor: { created_at: string; id: string } | null = null;
  if (query.cursor !== undefined) {
    if (typeof query.cursor !== 'string' || query.cursor.length > 512)
      fail(400, 'INVALID_REQUEST', 'Invalid page cursor.');
    try {
      cursor = z
        .object({ created_at: z.string().datetime(), id: uuid })
        .strict()
        .parse(JSON.parse(Buffer.from(query.cursor, 'base64url').toString()));
    } catch {
      fail(400, 'INVALID_REQUEST', 'Invalid page cursor.');
    }
  }
  return { limit, cursor };
}
export function paginated(rows: Row[], limit: number) {
  const more = rows.length > limit,
    items = rows.slice(0, limit),
    last = items.at(-1);
  return {
    items: items.map(({ cursor_created_at, ...item }) => item),
    next_cursor:
      more && last
        ? Buffer.from(
            JSON.stringify({
              created_at: last.cursor_created_at ?? new Date(last.created_at).toISOString(),
              id: last.id,
            }),
          ).toString('base64url')
        : null,
  };
}
export function validateConfiguration(value: unknown): Configuration {
  const c = parse(configurationInput, value, 'INVALID_CONFIGURATION');
  // Persist API schedule values at millisecond precision, matching the DB decision-time adapter.
  c.starts_at = new Date(c.starts_at).toISOString();
  c.sales_open_at = new Date(c.sales_open_at).toISOString();
  c.sales_close_at = new Date(c.sales_close_at).toISOString();
  if (c.ends_at) c.ends_at = new Date(c.ends_at).toISOString();
  const bad = (msg: string) => fail(422, 'INVALID_CONFIGURATION', msg);
  if (
    !(
      Date.parse(c.sales_open_at) < Date.parse(c.sales_close_at) &&
      Date.parse(c.sales_close_at) <= Date.parse(c.starts_at)
    ) ||
    (c.ends_at && Date.parse(c.ends_at) <= Date.parse(c.starts_at))
  )
    bad('Invalid sales or performance schedule.');
  const bounds = (r: { x: number; y: number; width: number; height: number }) =>
    r.x + r.width <= c.map_width && r.y + r.height <= c.map_height;
  if (!bounds(c.stage_geometry) || c.sections.some((s) => !bounds(s.geometry)))
    bad('Map geometry exceeds the map bounds.');
  const ids = [
    ...c.tiers.map((t) => t.id),
    ...c.sections.flatMap((s) => [s.id, s.pool_id, ...s.seats.map((t) => t.id)]),
  ];
  if (new Set(ids).size !== ids.length) bad('Configuration IDs must be distinct.');
  if (
    new Set(c.tiers.map((t) => t.label)).size !== c.tiers.length ||
    new Set(c.sections.map((s) => s.label)).size !== c.sections.length
  )
    bad('Tier and section labels must be distinct.');
  for (const s of c.sections) {
    if (!c.tiers.some((t) => t.id === s.tier_id))
      bad('A pool tier must belong to this performance.');
    if (
      (s.allocation_mode === 'SEATED' && s.seats.length !== s.capacity) ||
      (s.allocation_mode === 'STANDING' && s.seats.length)
    )
      bad('Seat count must match seated capacity; standing pools have no seats.');
    if (
      new Set(s.seats.map((t) => JSON.stringify([t.row_label, t.seat_label]))).size !==
      s.seats.length
    )
      bad('Seat labels must be distinct within a pool.');
    if (
      s.seats.some(
        (t) =>
          t.x > c.map_width ||
          t.y > c.map_height ||
          t.x < s.geometry.x ||
          t.x > s.geometry.x + s.geometry.width ||
          t.y < s.geometry.y ||
          t.y > s.geometry.y + s.geometry.height,
      )
    )
      bad('Seat coordinates must be inside their section.');
  }
  return c;
}
@Injectable()
export class Catalog {
  constructor(@Inject(Database) private readonly db: Database) {}
  async events(query: Record<string, any>, admin = false) {
    const { limit, cursor } = page(query);
    const filter = parse(
      z.object({
        category: z.enum(['MOVIE', 'STAND_UP', 'CONCERT']).optional(),
        q: z.string().trim().max(100).optional(),
      }),
      query,
    );
    const rows = (
      await this.db.query(
        `SELECT e.id,e.created_at,to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at,e.title,e.description,e.category,e.language,e.cover_image_url,e.promoted,e.sponsor_name,e.promotion_priority,e.version,
   (SELECT min(p.starts_at) FROM performances p WHERE p.event_id=e.id AND p.status='PUBLISHED' AND p.starts_at>clock_timestamp()) AS next_starts_at,
   (SELECT min(ip.unit_price_minor) FROM inventory_pools ip JOIN performances p ON p.id=ip.performance_id WHERE p.event_id=e.id AND p.status='PUBLISHED' AND p.starts_at>clock_timestamp()) AS from_price_minor,
   (SELECT p.venue_snapshot->>'city' FROM performances p WHERE p.event_id=e.id AND p.status='PUBLISHED' ORDER BY p.starts_at DESC LIMIT 1) AS city FROM events e
   WHERE ($1::boolean OR EXISTS(SELECT 1 FROM performances p WHERE p.event_id=e.id AND p.status='PUBLISHED'))
   AND ($5::text IS NULL OR e.category=$5)
   AND ($6::text IS NULL OR strpos(lower(e.title || ' ' || e.description),lower($6))>0 OR EXISTS(SELECT 1 FROM performances p WHERE p.event_id=e.id AND p.status='PUBLISHED' AND strpos(lower(coalesce(p.venue_snapshot->>'city','') || ' ' || coalesce(p.venue_snapshot->>'name','')),lower($6))>0))
   AND ($2::timestamptz IS NULL OR (e.created_at,e.id)<($2,$3::uuid)) ORDER BY e.created_at DESC,e.id DESC LIMIT $4`,
        [
          admin,
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          limit + 1,
          filter.category ?? null,
          filter.q ?? null,
        ],
      )
    ).rows;
    return paginated(rows, limit);
  }
  async event(eventId: string) {
    id(eventId);
    const e = (
      await this.db.query(
        `SELECT id,title,description,category,language,cover_image_url,promoted,sponsor_name,promotion_priority,version FROM events WHERE id=$1 AND EXISTS(SELECT 1 FROM performances WHERE event_id=$1 AND status='PUBLISHED')`,
        [eventId],
      )
    ).rows[0];
    if (!e) fail(404, 'NOT_FOUND', 'Event not found.');
    const performances = (
      await this.db.query(
        `SELECT id,label,starts_at,ends_at,sales_open_at,sales_close_at,venue_snapshot,configuration_version AS layout_version FROM performances WHERE event_id=$1 AND status='PUBLISHED' ORDER BY starts_at,id`,
        [eventId],
      )
    ).rows;
    return { ...e, performances };
  }
  async map(performanceId: string) {
    id(performanceId);
    return this.db.transaction(async (c) => {
      const p = (
        await c.query(
          `SELECT id AS performance_id,configuration_version AS layout_version,map_width,map_height,stage_label,stage_geometry FROM performances WHERE id=$1 AND status='PUBLISHED'`,
          [performanceId],
        )
      ).rows[0];
      if (!p) fail(404, 'NOT_FOUND', 'Performance not found.');
      const pools = (
        await c.query(
          `SELECT p.id,p.section_id,p.tier_id,p.allocation_mode,p.unit_price_minor,p.currency,p.capacity,s.label AS section_label,s.geometry,t.label AS tier_label,t.color_hex
    FROM inventory_pools p JOIN sections s ON s.id=p.section_id JOIN tiers t ON t.id=p.tier_id WHERE p.performance_id=$1 ORDER BY s.display_order,p.id`,
          [performanceId],
        )
      ).rows;
      const seats = (
        await c.query(
          `SELECT s.id,s.pool_id,s.row_label,s.seat_label,s.x,s.y FROM performance_seats s JOIN inventory_pools p ON p.id=s.pool_id WHERE p.performance_id=$1 ORDER BY s.display_order,s.id`,
          [performanceId],
        )
      ).rows;
      return { ...p, pools, seats };
    }, true);
  }
  async availability(performanceId: string) {
    id(performanceId);
    return this.db.transaction(async (c) => {
      if (
        !(
          await c.query("SELECT id FROM performances WHERE id=$1 AND status='PUBLISHED'", [
            performanceId,
          ])
        ).rowCount
      )
        fail(404, 'NOT_FOUND', 'Performance not found.');
      const clock = (await c.query('SELECT clock_timestamp() AS time')).rows[0].time;
      const pools = (
        await c.query(
          'SELECT id,available,held,confirmed FROM inventory_pools WHERE performance_id=$1 ORDER BY id',
          [performanceId],
        )
      ).rows;
      const poolIds = pools.map((pool) => pool.id);
      const seats = poolIds.length
        ? (
            await c.query(
              'SELECT id,state FROM performance_seats WHERE pool_id = ANY($1::uuid[]) ORDER BY id',
              [poolIds],
            )
          ).rows
        : [];
      return {
        server_now: clock,
        snapshot_at: clock,
        pools,
        seats,
      };
    }, true);
  }
  async createEvent(userId: string, body: unknown) {
    const e = parse(eventInput, body);
    const eventId = randomUUID();
    await this.db.query(
      'INSERT INTO events(id,title,description,category,language,cover_image_url,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [
        eventId,
        e.title,
        e.description,
        e.category ?? null,
        e.language ?? null,
        e.cover_image_url ?? null,
        userId,
      ],
    );
    return {
      id: eventId,
      ...e,
      version: 1,
      promoted: false,
      sponsor_name: null,
      promotion_priority: 0,
    };
  }
  async configure(
    userId: string,
    eventId: string | null,
    performanceId: string | null,
    body: unknown,
  ) {
    let expected: number | null = null;
    let raw = body;
    if (performanceId) {
      const combined = configurationInput
        .extend({ expected_configuration_version: z.number().int().positive() })
        .strict();
      const parsed = parse(combined, body, 'INVALID_CONFIGURATION');
      expected = parsed.expected_configuration_version;
      const { expected_configuration_version, ...rest } = parsed;
      raw = rest;
      id(performanceId);
    } else if (eventId) id(eventId);
    const cfg = validateConfiguration(raw);
    const pid = performanceId ?? randomUUID();
    try {
      return await this.db.transaction(async (c) => {
        if (performanceId) {
          const old = (await c.query('SELECT * FROM performances WHERE id=$1 FOR UPDATE', [pid]))
            .rows[0];
          if (!old) fail(404, 'NOT_FOUND', 'Performance not found.');
          if (old.status !== 'DRAFT' || old.configuration_version !== expected)
            fail(
              409,
              'CONFIGURATION_CONFLICT',
              'Reload the draft; published configuration is frozen.',
            );
          await c.query(
            'DELETE FROM performance_seats WHERE pool_id IN (SELECT id FROM inventory_pools WHERE performance_id=$1)',
            [pid],
          );
          await c.query('DELETE FROM inventory_pools WHERE performance_id=$1', [pid]);
          await c.query('DELETE FROM sections WHERE performance_id=$1', [pid]);
          await c.query('DELETE FROM tiers WHERE performance_id=$1', [pid]);
        } else if (!(await c.query('SELECT id FROM events WHERE id=$1', [eventId])).rowCount)
          fail(404, 'NOT_FOUND', 'Event not found.');
        if (!(await c.query('SELECT id FROM venues WHERE id=$1', [cfg.venue_id])).rowCount)
          fail(422, 'INVALID_CONFIGURATION', 'Select a venue from the directory.');
        const values = [
          cfg.venue_id,
          cfg.label ?? null,
          cfg.starts_at,
          cfg.ends_at ?? null,
          cfg.sales_open_at,
          cfg.sales_close_at,
          cfg.map_width,
          cfg.map_height,
          cfg.stage_label,
          JSON.stringify(cfg.stage_geometry),
        ];
        if (performanceId)
          await c.query(
            `UPDATE performances SET venue_id=$1,label=$2,starts_at=$3,ends_at=$4,sales_open_at=$5,sales_close_at=$6,map_width=$7,map_height=$8,stage_label=$9,stage_geometry=$10,configuration_version=configuration_version+1,updated_at=clock_timestamp() WHERE id=$11`,
            [...values, pid],
          );
        else
          await c.query(
            `INSERT INTO performances(venue_id,label,starts_at,ends_at,sales_open_at,sales_close_at,map_width,map_height,stage_label,stage_geometry,id,event_id,created_by,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'DRAFT')`,
            [...values, pid, eventId, userId],
          );
        await this.insertLayout(c, pid, cfg);
        return {
          id: pid,
          configuration_version: expected === null ? 1 : expected + 1,
          status: 'DRAFT',
        };
      });
    } catch (e: any) {
      if (['23505', '23503', '23514'].includes(e.code))
        fail(422, 'INVALID_CONFIGURATION', 'Configuration IDs or relationships conflict.');
      throw e;
    }
  }
  private async insertLayout(c: Client, pid: string, cfg: Configuration) {
    for (const [i, t] of cfg.tiers.entries())
      await c.query(
        'INSERT INTO tiers(id,performance_id,label,description,color_hex,display_order) VALUES($1,$2,$3,$4,$5,$6)',
        [t.id, pid, t.label, t.description ?? null, t.color_hex, i],
      );
    for (const [i, s] of cfg.sections.entries()) {
      await c.query(
        'INSERT INTO sections(id,performance_id,label,allocation_mode,geometry,display_order) VALUES($1,$2,$3,$4,$5,$6)',
        [s.id, pid, s.label, s.allocation_mode, JSON.stringify(s.geometry), i],
      );
      await c.query(
        'INSERT INTO inventory_pools(id,performance_id,section_id,tier_id,allocation_mode,unit_price_minor,currency,capacity,available) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)',
        [
          s.pool_id,
          pid,
          s.id,
          s.tier_id,
          s.allocation_mode,
          s.unit_price_minor,
          s.currency,
          s.capacity,
        ],
      );
      if (s.seats.length) {
        await c.query(
          `INSERT INTO performance_seats(id,pool_id,row_label,seat_label,x,y,display_order)
           SELECT * FROM unnest($1::uuid[],$2::uuid[],$3::text[],$4::text[],$5::numeric[],$6::numeric[],$7::int[])`,
          [
            s.seats.map((t) => t.id),
            s.seats.map(() => s.pool_id),
            s.seats.map((t) => t.row_label),
            s.seats.map((t) => t.seat_label),
            s.seats.map((t) => t.x),
            s.seats.map((t) => t.y),
            s.seats.map((_, j) => j),
          ],
        );
      }
    }
  }
  async publish(performanceId: string, body: unknown) {
    id(performanceId);
    const input = parse(versionInput, body);
    return this.db.transaction(async (c) => {
      const p = (
        await c.query('SELECT * FROM performances WHERE id=$1 FOR UPDATE', [performanceId])
      ).rows[0];
      if (!p) fail(404, 'NOT_FOUND', 'Performance not found.');
      if (p.configuration_version !== input.expected_configuration_version)
        fail(409, 'CONFIGURATION_CONFLICT', 'Configuration version changed.');
      if (p.status === 'PUBLISHED')
        return { id: p.id, configuration_version: p.configuration_version, status: p.status };
      const sections = (await c.query('SELECT id FROM sections WHERE performance_id=$1', [p.id]))
        .rows;
      const pools = (
        await c.query(
          `SELECT p.*, (SELECT count(*)::int FROM performance_seats s WHERE s.pool_id=p.id) AS seats FROM inventory_pools p WHERE performance_id=$1`,
          [p.id],
        )
      ).rows;
      if (
        !sections.length ||
        sections.length !== pools.length ||
        pools.some(
          (q) =>
            q.available !== q.capacity ||
            q.held ||
            q.confirmed ||
            (q.allocation_mode === 'SEATED' ? q.seats !== q.capacity : q.seats !== 0),
        )
      )
        fail(422, 'INVALID_CONFIGURATION', 'Every section needs valid initial inventory.');
      // Re-read the entire persisted draft and apply the same shape, bounds and membership checks at publication.
      const tiers = (
        await c.query('SELECT id,label,description,color_hex FROM tiers WHERE performance_id=$1', [
          p.id,
        ])
      ).rows;
      const sectionRows = (
        await c.query(
          'SELECT id,label,allocation_mode,geometry FROM sections WHERE performance_id=$1',
          [p.id],
        )
      ).rows;
      const sectionById = new Map(sectionRows.map((row) => [row.id, row]));
      const poolIds = pools.map((q) => q.id);
      const seatRows = poolIds.length
        ? (
            await c.query(
              'SELECT id,pool_id,row_label,seat_label,x,y FROM performance_seats WHERE pool_id = ANY($1::uuid[]) ORDER BY display_order,id',
              [poolIds],
            )
          ).rows
        : [];
      const seatsByPool = new Map<string, Row[]>();
      for (const { pool_id, ...seat } of seatRows) {
        const list = seatsByPool.get(pool_id) ?? [];
        list.push(seat);
        seatsByPool.set(pool_id, list);
      }
      const savedSections = pools.map((q) => ({
        ...sectionById.get(q.section_id),
        pool_id: q.id,
        tier_id: q.tier_id,
        unit_price_minor: q.unit_price_minor,
        currency: q.currency,
        capacity: q.capacity,
        seats: seatsByPool.get(q.id) ?? [],
      }));
      validateConfiguration({
        venue_id: p.venue_id,
        label: p.label,
        starts_at: p.starts_at.toISOString(),
        ends_at: p.ends_at?.toISOString() ?? null,
        sales_open_at: p.sales_open_at.toISOString(),
        sales_close_at: p.sales_close_at.toISOString(),
        map_width: p.map_width,
        map_height: p.map_height,
        stage_label: p.stage_label,
        stage_geometry: p.stage_geometry,
        tiers,
        sections: savedSections,
      });
      const v = (
        await c.query(
          'SELECT name,address_line1,address_line2,city,region,postal_code,country_code,timezone FROM venues WHERE id=$1',
          [p.venue_id],
        )
      ).rows[0];
      await c.query(
        "UPDATE performances SET status='PUBLISHED',published_at=clock_timestamp(),venue_snapshot=$1,updated_at=clock_timestamp() WHERE id=$2",
        [JSON.stringify(v), p.id],
      );
      return { id: p.id, configuration_version: p.configuration_version, status: 'PUBLISHED' };
    });
  }
  async venues(query: Record<string, any>) {
    const { limit, cursor } = page(query);
    return paginated(
      (
        await this.db.query(
          `SELECT id,created_at,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at,name,address_line1,address_line2,city,region,postal_code,country_code,timezone,venue_type,version FROM venues WHERE ($1::timestamptz IS NULL OR (created_at,id)<($1,$2::uuid)) ORDER BY created_at DESC,id DESC LIMIT $3`,
          [cursor?.created_at ?? null, cursor?.id ?? null, limit + 1],
        )
      ).rows,
      limit,
    );
  }

  async promotions() {
    const items = (
      await this.db
        .query(`SELECT e.id,e.title,e.description,e.category,e.language,e.cover_image_url,e.promoted,e.sponsor_name,e.promotion_priority,e.version,
      (SELECT min(p.starts_at) FROM performances p WHERE p.event_id=e.id AND p.status='PUBLISHED' AND p.starts_at>clock_timestamp()) AS next_starts_at,
      (SELECT min(ip.unit_price_minor) FROM inventory_pools ip JOIN performances p ON p.id=ip.performance_id WHERE p.event_id=e.id AND p.status='PUBLISHED' AND p.starts_at>clock_timestamp()) AS from_price_minor,
      (SELECT p.venue_snapshot->>'city' FROM performances p WHERE p.event_id=e.id AND p.status='PUBLISHED' ORDER BY p.starts_at DESC LIMIT 1) AS city
      FROM events e WHERE e.promoted AND EXISTS(SELECT 1 FROM performances p WHERE p.event_id=e.id AND p.status='PUBLISHED' AND p.starts_at>clock_timestamp())
      ORDER BY e.promotion_priority DESC,e.created_at DESC,e.id DESC LIMIT 6`)
    ).rows;
    return { items };
  }
  async adminRecord(kind: 'events' | 'venues', recordId: string) {
    id(recordId);
    const fields =
      kind === 'events'
        ? 'id,title,description,category,language,cover_image_url,promoted,sponsor_name,promotion_priority,version'
        : 'id,name,address_line1,address_line2,city,region,postal_code,country_code,timezone,venue_type,version';
    const record = (await this.db.query(`SELECT ${fields} FROM ${kind} WHERE id=$1`, [recordId]))
      .rows[0];
    if (!record) fail(404, 'NOT_FOUND', 'Record not found.');
    return record;
  }
  async updateEvent(eventId: string, body: unknown) {
    id(eventId);
    const e = parse(eventUpdateInput, body);
    const result = await this.db.query(
      `UPDATE events SET title=$1,description=$2,category=$3,language=$4,cover_image_url=$5,version=version+1,updated_at=clock_timestamp()
      WHERE id=$6 AND version=$7 RETURNING id,version`,
      [
        e.title,
        e.description,
        e.category,
        e.language ?? null,
        e.cover_image_url ?? null,
        eventId,
        e.expected_version,
      ],
    );
    if (!result.rowCount)
      fail(409, 'EVENT_CONFLICT', 'Event changed or is unavailable. Reload before saving.');
    return result.rows[0];
  }
  async promote(eventId: string, body: unknown) {
    id(eventId);
    const e = parse(promotionInput, body);
    const result = await this.db.query(
      `UPDATE events SET promoted=$1,sponsor_name=$2,promotion_priority=$3,version=version+1,updated_at=clock_timestamp()
      WHERE id=$4 AND version=$5 RETURNING id,version,promoted,sponsor_name,promotion_priority`,
      [e.promoted, e.sponsor_name, e.promotion_priority, eventId, e.expected_version],
    );
    if (!result.rowCount)
      fail(409, 'EVENT_CONFLICT', 'Event changed or is unavailable. Reload before saving.');
    return result.rows[0];
  }
  async saveVenue(userId: string, venueId: string | null, body: unknown) {
    const v = parse(venueId ? venueUpdateInput : venueInput, body);
    if (venueId) id(venueId);
    try {
      new Intl.DateTimeFormat('en', { timeZone: v.timezone }).format();
    } catch {
      fail(422, 'INVALID_VENUE', 'Use a valid IANA timezone, for example Asia/Kolkata.');
    }
    const values = [
      v.name,
      v.address_line1,
      v.address_line2,
      v.city,
      v.region,
      v.postal_code,
      v.country_code,
      v.timezone,
      v.venue_type,
    ];
    const result = venueId
      ? await this.db.query(
          `UPDATE venues SET name=$1,address_line1=$2,address_line2=$3,city=$4,region=$5,postal_code=$6,country_code=$7,timezone=$8,venue_type=$9,version=version+1,updated_at=clock_timestamp()
      WHERE id=$10 AND version=$11 RETURNING *`,
          [...values, venueId, 'expected_version' in v ? v.expected_version : 0],
        )
      : await this.db.query(
          `INSERT INTO venues(name,address_line1,address_line2,city,region,postal_code,country_code,timezone,venue_type,id,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
          [...values, randomUUID(), userId],
        );
    if (!result.rowCount)
      fail(409, 'VENUE_CONFLICT', 'Venue changed or is unavailable. Reload before saving.');
    return result.rows[0];
  }
  async eventBookings(eventId: string, query: Record<string, any>) {
    id(eventId);
    const { limit, cursor } = page(query);
    const f = parse(
      z.object({
        performance_id: uuid.optional(),
        status: z.enum(['PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED']).optional(),
        q: z.string().trim().max(100).optional(),
      }),
      query,
    );
    return this.db.transaction(async (c) => {
      if (!(await c.query('SELECT id FROM events WHERE id=$1', [eventId])).rowCount)
        fail(404, 'NOT_FOUND', 'Event not found.');
      if (
        f.performance_id &&
        !(
          await c.query('SELECT id FROM performances WHERE id=$1 AND event_id=$2', [
            f.performance_id,
            eventId,
          ])
        ).rowCount
      )
        fail(422, 'INVALID_REQUEST', 'Performance does not belong to this event.');
      const summary = (
        await c.query(
          `SELECT count(*)::int AS bookings,
        count(*) FILTER(WHERE b.status='PENDING')::int AS pending,
        count(*) FILTER(WHERE b.status='CONFIRMED')::int AS confirmed,
        coalesce(sum(b.quantity) FILTER(WHERE b.status='CONFIRMED'),0)::int AS confirmed_tickets,
        coalesce(sum(b.total_minor) FILTER(WHERE b.status='CONFIRMED'),0)::bigint AS confirmed_total_minor
        FROM bookings b JOIN performances p ON p.id=b.performance_id WHERE p.event_id=$1 AND ($2::uuid IS NULL OR p.id=$2)`,
          [eventId, f.performance_id ?? null],
        )
      ).rows[0];
      const rows = (
        await c.query(
          `SELECT b.id,b.created_at,to_char(b.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at,b.booking_reference,b.buyer_id,b.status,b.quantity,b.total_minor,
        b.contact_name,b.contact_email,b.contact_phone_e164,b.performance_snapshot,p.label AS performance_label,p.starts_at,p.id AS performance_id,
        a.status AS payment_status,co.state AS compensation_status,
        (SELECT jsonb_agg(jsonb_build_object('section',i.section_label,'tier',i.tier_label,'row',i.row_label,'seat',i.seat_label,'quantity',i.quantity) ORDER BY i.row_label,i.seat_label) FROM booking_items i WHERE i.booking_id=b.id) AS items
        FROM bookings b JOIN performances p ON p.id=b.performance_id LEFT JOIN payment_attempts a ON a.booking_id=b.id LEFT JOIN compensations co ON co.attempt_id=a.id
        WHERE p.event_id=$1 AND ($2::uuid IS NULL OR p.id=$2) AND ($3::text IS NULL OR b.status=$3)
        AND ($4::text IS NULL OR strpos(lower(b.booking_reference || ' ' || b.contact_name || ' ' || b.contact_email || ' ' || coalesce(b.contact_phone_e164,'')),lower($4))>0)
        AND ($5::timestamptz IS NULL OR (b.created_at,b.id)<($5,$6::uuid)) ORDER BY b.created_at DESC,b.id DESC LIMIT $7`,
          [
            eventId,
            f.performance_id ?? null,
            f.status ?? null,
            f.q ?? null,
            cursor?.created_at ?? null,
            cursor?.id ?? null,
            limit + 1,
          ],
        )
      ).rows;
      return { ...paginated(rows, limit), summary };
    }, true);
  }

  async configurations(eventId: string) {
    id(eventId);
    if (!(await this.db.query('SELECT id FROM events WHERE id=$1', [eventId])).rowCount)
      fail(404, 'NOT_FOUND', 'Event not found.');
    return this.db.transaction(async (c) => {
      const performances = (
        await c.query(
          'SELECT id,label,status,configuration_version,venue_id,starts_at,ends_at,sales_open_at,sales_close_at,map_width,map_height,stage_label,stage_geometry FROM performances WHERE event_id=$1 ORDER BY created_at,id',
          [eventId],
        )
      ).rows;
      const perfIds = performances.map((p) => p.id);
      if (!perfIds.length) return { items: [] };
      const tierRows = (
        await c.query(
          'SELECT id,performance_id,label,description,color_hex FROM tiers WHERE performance_id = ANY($1::uuid[]) ORDER BY display_order',
          [perfIds],
        )
      ).rows;
      const sectionRows = (
        await c.query(
          `SELECT s.id,s.performance_id,s.label,s.allocation_mode,s.geometry,p.id AS pool_id,p.tier_id,p.unit_price_minor,p.currency,p.capacity
           FROM sections s JOIN inventory_pools p ON p.section_id=s.id
           WHERE s.performance_id = ANY($1::uuid[]) ORDER BY s.display_order`,
          [perfIds],
        )
      ).rows;
      const poolIds = sectionRows.map((s) => s.pool_id);
      const seatRows = poolIds.length
        ? (
            await c.query(
              'SELECT id,pool_id,row_label,seat_label,x,y FROM performance_seats WHERE pool_id = ANY($1::uuid[]) ORDER BY display_order',
              [poolIds],
            )
          ).rows
        : [];
      const tiersByPerf = new Map<string, Row[]>();
      for (const { performance_id, ...tier } of tierRows) {
        const list = tiersByPerf.get(performance_id) ?? [];
        list.push(tier);
        tiersByPerf.set(performance_id, list);
      }
      const seatsByPool = new Map<string, Row[]>();
      for (const { pool_id, ...seat } of seatRows) {
        const list = seatsByPool.get(pool_id) ?? [];
        list.push(seat);
        seatsByPool.set(pool_id, list);
      }
      const sectionsByPerf = new Map<string, Row[]>();
      for (const { performance_id, ...section } of sectionRows) {
        section.seats = seatsByPool.get(section.pool_id) ?? [];
        const list = sectionsByPerf.get(performance_id) ?? [];
        list.push(section);
        sectionsByPerf.set(performance_id, list);
      }
      for (const p of performances) {
        p.tiers = tiersByPerf.get(p.id) ?? [];
        p.sections = sectionsByPerf.get(p.id) ?? [];
      }
      return { items: performances };
    }, true);
  }
}
