import { z } from 'zod';
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const IDEMPOTENCY_KEY_PATTERN = /^[\x20-\x7e]{16,128}$/;
export const AUTH_BODY_LIMIT_BYTES = 4 * 1024;
export const BUYER_BODY_LIMIT_BYTES = 64 * 1024;
export const ADMIN_BODY_LIMIT_BYTES = 1024 * 1024;
export const PROXY_CLIENT_IP_SIGNATURE_PREFIX = 'proxy-client-ip:v1:';
export const DEFAULT_TRUSTED_PROXY_HEADER = 'x-ticketflow-client-ip';
export const MAX_UNIT_PRICE_MINOR = 1_000_000_000;
export const MAX_TOTAL_MINOR = 6_000_000_000;

export function normalizeClientIp(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/^::ffff:(?=\d+\.)/, '');
}

export function isStrictAuthBodyPath(apiSubPath: string): boolean {
  return /^\/?v1\/auth\/(login|demo-buyer|verification\/(mock|turnstile))\/?$/i.test(apiSubPath);
}

export const uuid = z.string().uuid();
const quantity = z.number().int().min(1).max(6);
const money = z.number().int().min(0).max(MAX_TOTAL_MINOR);
const price = money.max(MAX_UNIT_PRICE_MINOR);
const label = (max: number) => z.string().trim().min(1).max(max);
export const profileInput = z
  .object({
    expected_profile_version: z.number().int().positive(),
    full_name: label(120),
    phone_e164: z.string().max(64).nullable(),
  })
  .strict();
export const loginInput = z
  .object({
    email: z
      .string()
      .trim()
      .regex(/^[\x21-\x7e]+$/, 'Use an ASCII email address.')
      .toLowerCase()
      .email()
      .max(254),
    password: z.string().min(1).max(256),
  })
  .strict();
const selectionInput = z
  .discriminatedUnion('mode', [
    z
      .object({ mode: z.literal('SEATED'), quantity, seat_ids: z.array(uuid).min(1).max(6) })
      .strict(),
    z.object({ mode: z.literal('STANDING'), quantity }).strict(),
  ])
  .superRefine((s, ctx) => {
    if (
      s.mode === 'SEATED' &&
      (new Set(s.seat_ids).size !== s.seat_ids.length || s.quantity !== s.seat_ids.length)
    )
      ctx.addIssue({ code: 'custom', message: 'Choose distinct seats matching quantity.' });
  });
export const holdInput = z
  .object({
    performance_id: uuid,
    pool_id: uuid,
    selection: selectionInput,
    expected_unit_price_minor: price,
    currency: z.literal('INR'),
  })
  .strict();
export const checkoutInput = z
  .object({
    expected_total_minor: money,
    currency: z.literal('INR'),
    expected_profile_version: z.number().int().positive(),
  })
  .strict();
export const versionInput = z
  .object({ expected_configuration_version: z.number().int().positive() })
  .strict();
const safeHttpUrl = z
  .string()
  .url()
  .max(2048)
  .refine((value) => {
    try {
      const protocol = new URL(value).protocol;
      return protocol === 'https:' || protocol === 'http:';
    } catch {
      return false;
    }
  }, 'Use an http or https URL.');
export const eventInput = z
  .object({
    title: label(200),
    description: z.string().trim().min(1).max(10000),
    category: z.enum(['MOVIE', 'STAND_UP', 'CONCERT']).default('CONCERT'),
    language: label(60).nullable().optional(),
    cover_image_url: safeHttpUrl.nullable().optional(),
  })
  .strict();
export const eventUpdateInput = eventInput.extend({
  expected_version: z.number().int().positive(),
});
export const promotionInput = z
  .object({
    expected_version: z.number().int().positive(),
    promoted: z.boolean(),
    sponsor_name: label(120).nullable(),
    promotion_priority: z.number().int().min(0).max(100),
  })
  .strict()
  .refine((v) => v.promoted || v.sponsor_name === null, 'A sponsor requires promotion.');
export const venueInput = z
  .object({
    name: label(160),
    address_line1: label(200),
    address_line2: label(200).nullable(),
    city: label(100),
    region: label(100).nullable(),
    postal_code: label(20).nullable(),
    country_code: z.string().regex(/^[A-Z]{2}$/),
    timezone: label(80),
    venue_type: z.enum(['AUDITORIUM', 'CINEMA', 'CLUB', 'OPEN_AIR']),
  })
  .strict();
export const venueUpdateInput = venueInput.extend({
  expected_version: z.number().int().positive(),
});
export type Venue = z.infer<typeof venueInput> & { id: string; version: number };
export const categoryLabels = {
  MOVIE: 'Movies',
  STAND_UP: 'Stand-up',
  CONCERT: 'Concerts',
} as const;
const geometryInput = z
  .object({
    x: z.number().min(0),
    y: z.number().min(0),
    width: z.number().positive(),
    height: z.number().positive(),
  })
  .strict();
const seat = z
  .object({
    id: uuid,
    row_label: label(20),
    seat_label: label(20),
    x: z.number().min(0),
    y: z.number().min(0),
  })
  .strict();
const tier = z
  .object({
    id: uuid,
    label: label(80),
    description: z.string().max(400).nullable().optional(),
    color_hex: z.string().regex(/^#[\da-fA-F]{6}$/),
  })
  .strict();
const section = z
  .object({
    id: uuid,
    label: label(80),
    allocation_mode: z.enum(['SEATED', 'STANDING']),
    geometry: geometryInput,
    pool_id: uuid,
    tier_id: uuid,
    unit_price_minor: price,
    currency: z.literal('INR'),
    capacity: z.number().int().min(1).max(1_000_000),
    seats: z.array(seat).max(5000),
  })
  .strict();
export const configurationInput = z
  .object({
    venue_id: uuid,
    label: label(120).nullable().optional(),
    starts_at: z.string().datetime({ offset: true }),
    ends_at: z.string().datetime({ offset: true }).nullable().optional(),
    sales_open_at: z.string().datetime({ offset: true }),
    sales_close_at: z.string().datetime({ offset: true }),
    map_width: z.number().positive().max(10000),
    map_height: z.number().positive().max(10000),
    stage_label: label(80),
    stage_geometry: geometryInput,
    tiers: z.array(tier).min(1).max(50),
    sections: z.array(section).min(1).max(50),
  })
  .strict();
export type Configuration = z.infer<typeof configurationInput>;
export type HoldInput = z.infer<typeof holdInput>;
export const conciergeInput = z
  .object({
    event: label(100).optional(),
    event_title: label(200).optional(),
    city: label(100).optional(),
    category: z.enum(['MOVIE', 'STAND_UP', 'CONCERT']).optional(),
    date: z.iso.date().optional(),
    max_total_minor: money.optional(),
    quantity,
    seating: z.enum(['ANY', 'STANDING', 'SEATED', 'CONSECUTIVE']),
  })
  .strict();
export type ConciergeInput = z.infer<typeof conciergeInput>;
export interface ConciergeFilters {
  events: { title: string; cities: string[] }[];
}
export interface TicketOption {
  event_id: string;
  event_title: string;
  performance_label: string | null;
  starts_at: string;
  venue: string;
  city: string;
  timezone: string;
  tier: string;
  section: string;
  request: HoldInput;
  seats: { row_label: string; seat_label: string }[];
  total_minor: number;
  proposal: string | null;
}
export interface ConciergeResult {
  options: TicketOption[];
  checked_at: string;
  limited: boolean;
}
export interface Profile {
  id: string;
  role: 'BUYER' | 'ADMIN';
  full_name: string;
  email: string;
  phone_e164: string | null;
  profile_version: number;
}
export interface ApiError {
  request_id: string;
  error: { code: string; message: string; retryable: boolean; details?: Record<string, unknown> };
}
export interface EventSummary {
  id: string;
  title: string;
  description: string;
  category: keyof typeof categoryLabels;
  language?: string | null;
  cover_image_url?: string | null;
  promoted: boolean;
  sponsor_name: string | null;
  promotion_priority: number;
  version: number;
  next_starts_at?: string | null;
  from_price_minor?: number | null;
  city?: string | null;
}
export interface PoolView {
  id: string;
  section_id: string;
  tier_id: string;
  section_label: string;
  tier_label: string;
  color_hex: string;
  allocation_mode: 'SEATED' | 'STANDING';
  unit_price_minor: number;
  currency: 'INR';
  capacity: number;
  geometry: { x: number; y: number; width: number; height: number };
}
export interface SeatView {
  id: string;
  pool_id: string;
  row_label: string;
  seat_label: string;
  x: number;
  y: number;
}
export interface MapView {
  performance_id: string;
  layout_version: number;
  map_width: number;
  map_height: number;
  stage_label: string;
  stage_geometry: { x: number; y: number; width: number; height: number };
  pools: PoolView[];
  seats: SeatView[];
}
export interface Availability {
  server_now: string;
  snapshot_at: string;
  pools: { id: string; available: number; held: number; confirmed: number }[];
  seats: { id: string; state: 'AVAILABLE' | 'HELD' | 'BOOKED' }[];
}
export interface HoldView {
  hold_id: string;
  performance_id: string;
  pool_id: string;
  stored_state: string;
  effective_state: string;
  allocation_cleanup_pending: boolean;
  expires_at: string;
  created_at: string;
  server_now: string;
  total_minor: number;
  unit_price_minor: number;
  currency: 'INR';
  selection: z.infer<typeof selectionInput>;
  section_label: string;
  tier_label: string;
  booking_id: string | null;
  attempt_id: string | null;
  status_url: string;
}
export interface BookingView {
  booking_id: string;
  booking_reference: string;
  hold_id: string;
  booking_status: string;
  effective_booking_status: string;
  payment_status: string;
  compensation_status: string | null;
  resolution_pending: boolean;
  expires_at: string;
  server_now: string;
  quantity: number;
  total_minor: number;
  currency: 'INR';
  contact_name: string;
  contact_email: string;
  contact_phone_e164: string | null;
  performance_snapshot: Record<string, unknown>;
  items: {
    id: string;
    quantity: number;
    row_label: string | null;
    seat_label: string | null;
    section_label: string;
    tier_label: string;
    line_total_minor: number;
  }[];
  status_url: string;
}
