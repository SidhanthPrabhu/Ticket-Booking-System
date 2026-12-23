import { Inject, Injectable } from '@nestjs/common';
import { randomUUID, randomBytes } from 'node:crypto';
import { Database, Client, Row, DomainError, fail, history, now, nonterminal } from './db';
import { parse, digest } from './identity';
import { id, page, paginated } from './catalog';
import { holdInput, checkoutInput, IDEMPOTENCY_KEY_PATTERN } from '../../../packages/contracts/src';
import { RequestBudgets } from './request-budgets';
import { HumanVerification, VerificationContext } from './human-verification';
export interface Outcome {
  status: number;
  body: Row;
  replayed?: boolean;
}
type HoldContext = VerificationContext & { approval?: { id: string; expires: number } };
interface Flow {
  user: Row;
  pool: Row;
  hold: Row;
  seats: Row[];
  attempt?: Row;
  booking?: Row;
}
@Injectable()
export class Booking {
  constructor(
    @Inject(Database) readonly db: Database,
    @Inject(RequestBudgets) private readonly budgets = new RequestBudgets(db),
    @Inject(HumanVerification) private readonly verification = new HumanVerification(db),
  ) {}
  async ownedHold(buyerId: string, holdId: string) {
    id(holdId);
    if (
      !(await this.db.query('SELECT id FROM holds WHERE id=$1 AND buyer_id=$2', [holdId, buyerId]))
        .rowCount
    )
      fail(404, 'NOT_FOUND', 'Hold not found.');
  }
  async lockFlow(c: Client, holdId: string): Promise<Flow> {
    const root = (await c.query('SELECT buyer_id,pool_id FROM holds WHERE id=$1', [holdId]))
      .rows[0];
    if (!root) fail(404, 'NOT_FOUND', 'Hold not found.');
    await this.db.checkpoint('flow.beforeBuyer', c, { holdId });
    const user = (
      await c.query('SELECT * FROM users WHERE id=$1 FOR NO KEY UPDATE', [root.buyer_id])
    ).rows[0];
    const pool = (
      await c.query('SELECT * FROM inventory_pools WHERE id=$1 FOR UPDATE', [root.pool_id])
    ).rows[0];
    const hold = (await c.query('SELECT * FROM holds WHERE id=$1 FOR UPDATE', [holdId])).rows[0];
    const seats = (
      await c.query(
        'SELECT * FROM performance_seats WHERE current_hold_id=$1 ORDER BY id FOR UPDATE',
        [holdId],
      )
    ).rows;
    const attempt = (
      await c.query('SELECT * FROM payment_attempts WHERE hold_id=$1 FOR UPDATE', [holdId])
    ).rows[0];
    const booking = (await c.query('SELECT * FROM bookings WHERE hold_id=$1 FOR UPDATE', [holdId]))
      .rows[0];
    await this.db.checkpoint('flow.locked', c, { holdId });
    return { user, pool, hold, seats, attempt, booking };
  }
  async changeHold(
    c: Client,
    f: Flow,
    to: 'EXPIRED' | 'RELEASED' | 'CONFIRMED',
    time: Date,
    reason: string,
    actor?: { userId?: string; requestId?: string; eventId?: string },
  ) {
    const h = f.hold;
    if (!nonterminal(h.state)) return;
    const confirm = to === 'CONFIRMED';
    await c.query(
      `UPDATE inventory_pools SET held=held-$1,available=available+$2,confirmed=confirmed+$3,updated_at=$4 WHERE id=$5`,
      [h.quantity, confirm ? 0 : h.quantity, confirm ? h.quantity : 0, time, h.pool_id],
    );
    await c.query(
      `UPDATE performance_seats SET state=$1,current_hold_id=$2,updated_at=$3 WHERE current_hold_id=$4`,
      [confirm ? 'BOOKED' : 'AVAILABLE', confirm ? h.id : null, time, h.id],
    );
    await this.db.checkpoint('hold.inventoryWritten', c, { holdId: h.id });
    await c.query(
      `UPDATE holds SET state=$1,confirmed_at=$2,expired_at=$3,released_at=$4,release_reason=$5,updated_at=$6 WHERE id=$7`,
      [
        to,
        confirm ? time : null,
        to === 'EXPIRED' ? time : null,
        to === 'RELEASED' ? time : null,
        to === 'RELEASED' ? reason : null,
        time,
        h.id,
      ],
    );
    await history(c, 'HOLD', h.id, h.state, to, reason, actor);
    h.state = to;
    if (f.booking?.status === 'PENDING') {
      const state = confirm ? 'CONFIRMED' : to === 'EXPIRED' ? 'EXPIRED' : 'FAILED';
      await c.query(
        `UPDATE bookings SET status=$1,confirmed_at=$2,expired_at=$3,failed_at=$4,failure_reason=$5,updated_at=$6 WHERE id=$7`,
        [
          state,
          state === 'CONFIRMED' ? time : null,
          state === 'EXPIRED' ? time : null,
          state === 'FAILED' ? time : null,
          state === 'FAILED' ? reason : null,
          time,
          f.booking.id,
        ],
      );
      await history(c, 'BOOKING', f.booking.id, 'PENDING', state, reason, actor);
      f.booking.status = state;
    }
  }
  async expireHold(holdId: string) {
    return this.db.transaction(async (c) => {
      const f = await this.lockFlow(c, holdId);
      const time = await this.db.decisionTime(c);
      if (nonterminal(f.hold.state) && time >= f.hold.expires_at)
        await this.changeHold(c, f, 'EXPIRED', time, 'DEADLINE_REACHED');
    });
  }
  private error(e: DomainError, requestId: string): Outcome {
    return {
      status: e.status,
      body: {
        request_id: requestId,
        error: {
          code: e.code,
          message: e.message,
          retryable: e.status === 503,
          ...(e.details ? { details: e.details } : {}),
        },
      },
    };
  }
  async idempotent(
    buyerId: string,
    operation: string,
    key: string,
    input: unknown,
    requestId: string,
    work: (c: Client) => Promise<Outcome>,
    proofContext?: HoldContext,
  ): Promise<Outcome> {
    if (!IDEMPOTENCY_KEY_PATTERN.test(key))
      fail(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Use a 16–128 character Idempotency-Key.');
    const approval = proofContext?.approval;
    const fingerprint = digest(
      JSON.stringify({ api: 1, operation, input, approval_id: approval?.id }),
    );
    try {
      return await this.db.transaction(async (c) => {
        await this.db.checkpoint('idempotency.beforeReserve', c, { operation, key });
        await c.query(
          'INSERT INTO idempotency_records(id,buyer_id,operation,key,request_fingerprint) VALUES($1,$2,$3,$4,$5) ON CONFLICT(buyer_id,operation,key) DO NOTHING',
          [randomUUID(), buyerId, operation, key, fingerprint],
        );
        const record = (
          await c.query(
            'SELECT * FROM idempotency_records WHERE buyer_id=$1 AND operation=$2 AND key=$3 FOR UPDATE',
            [buyerId, operation, key],
          )
        ).rows[0];
        await this.db.checkpoint('idempotency.beforeBuyer', c, { operation, key });
        const buyer = (
          await c.query('SELECT role,account_status FROM users WHERE id=$1 FOR NO KEY UPDATE', [
            buyerId,
          ])
        ).rows[0];
        if (buyer?.account_status !== 'ACTIVE')
          fail(401, 'UNAUTHENTICATED', 'Sign in to continue.');
        if (buyer.role !== 'BUYER') fail(403, 'FORBIDDEN', 'Buyer access required.');
        if (record.request_fingerprint !== fingerprint)
          return this.error(
            new DomainError(
              409,
              'IDEMPOTENCY_CONFLICT',
              'This key was already used for different request fields.',
            ),
            requestId,
          );
        if (record.completed_at)
          return { status: record.response_status, body: record.response_body, replayed: true };
        if (approval && (await this.db.decisionTime(c)).getTime() >= approval.expires)
          fail(409, 'CONCIERGE_APPROVAL_EXPIRED', 'Search again and confirm current tickets.');
        if (approval) {
          const consumed = await c.query(
            'INSERT INTO consumed_concierge_approvals (id, expires_at) VALUES ($1, $2) ON CONFLICT DO NOTHING',
            [approval.id, new Date(approval.expires)],
          );
          if (!consumed.rowCount)
            fail(409, 'CONCIERGE_APPROVAL_USED', 'Search again and confirm current tickets.');
        }
        // A denial rolls back the unfinished key. Committed outcomes above always remain replayable.
        if (operation === 'CREATE_HOLD') {
          const admitted = await this.budgets.booking(c, 'hold', buyerId);
          await this.verification.require(
            c,
            'hold',
            proofContext,
            JSON.stringify([key, fingerprint]),
            admitted >= 5 || approval !== undefined,
          );
        }
        if (operation === 'CHECKOUT') await this.budgets.booking(c, 'checkout', buyerId);
        let result: Outcome;
        try {
          result = await work(c);
        } catch (e) {
          if (!(e instanceof DomainError) || e.status >= 500) throw e;
          result = this.error(e, requestId);
        }
        result.body = { ...result.body, request_id: requestId };
        await c.query(
          'UPDATE idempotency_records SET response_status=$1,response_body=$2,completed_at=clock_timestamp() WHERE id=$3',
          [result.status, JSON.stringify(result.body), record.id],
        );
        return result;
      });
    } catch (error) {
      if (
        operation === 'CREATE_HOLD' &&
        error instanceof DomainError &&
        error.code === 'VERIFICATION_REQUIRED'
      ) {
        await this.budgets.challenge('hold', buyerId);
      }
      throw error;
    }
  }
  async create(
    buyerId: string,
    key: string,
    body: unknown,
    requestId: string,
    proofContext?: HoldContext,
  ) {
    const input = parse(holdInput, body, 'INVALID_SELECTION');
    if (input.selection.mode === 'SEATED') input.selection.seat_ids.sort();
    // Targeted cleanup is a complete transaction using the same worker locking path.
    // It happens before a new allocation transaction, so no two pools are locked out of order.
    const overdue = (
      await this.db.query(
        "SELECT id FROM holds WHERE buyer_id=$1 AND performance_id=$2 AND state IN ('ACTIVE','CHECKOUT_PENDING') AND expires_at<=clock_timestamp()",
        [buyerId, input.performance_id],
      )
    ).rows;
    for (const h of overdue) await this.expireHold(h.id);
    const allocate = async (c: Client): Promise<Outcome> => {
      const pool = (
        await c.query('SELECT * FROM inventory_pools WHERE id=$1 FOR UPDATE', [input.pool_id])
      ).rows[0];
      if (
        !pool ||
        pool.performance_id !== input.performance_id ||
        pool.allocation_mode !== input.selection.mode
      )
        fail(422, 'INVALID_SELECTION', 'Selection must belong to one pool and performance.');
      const p = (await c.query('SELECT * FROM performances WHERE id=$1', [input.performance_id]))
        .rows[0];
      if (p.status !== 'PUBLISHED') fail(404, 'NOT_FOUND', 'Performance not found.');
      const selected =
        input.selection.mode === 'SEATED'
          ? (
              await c.query(
                'SELECT * FROM performance_seats WHERE pool_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE',
                [pool.id, input.selection.seat_ids],
              )
            ).rows
          : [];
      if (input.selection.mode === 'SEATED' && selected.length !== input.selection.quantity)
        fail(422, 'INVALID_SELECTION', 'Every seat must belong to this pool.');
      await this.db.checkpoint('create.locked', c);
      const time = await this.db.decisionTime(c);
      if (proofContext?.approval && time.getTime() >= proofContext.approval.expires)
        fail(409, 'CONCIERGE_APPROVAL_EXPIRED', 'Search again and confirm current tickets.');
      if (time < p.sales_open_at || time >= p.sales_close_at || time >= p.starts_at)
        fail(410, 'SALES_CLOSED', 'Sales are closed for this performance.');
      if (
        pool.unit_price_minor !== input.expected_unit_price_minor ||
        pool.currency !== input.currency
      )
        fail(409, 'TERMS_CHANGED', 'Refresh the current ticket price.');
      if (
        (
          await c.query(
            "SELECT id FROM holds WHERE buyer_id=$1 AND performance_id=$2 AND state IN ('ACTIVE','CHECKOUT_PENDING')",
            [buyerId, p.id],
          )
        ).rowCount
      )
        fail(409, 'ACTIVE_HOLD_EXISTS', 'Resume or release your current hold first.');
      const purchased = (
        await c.query(
          "SELECT coalesce(sum(quantity),0)::int AS n FROM holds WHERE buyer_id=$1 AND performance_id=$2 AND state IN ('CONFIRMED','ACTIVE','CHECKOUT_PENDING')",
          [buyerId, p.id],
        )
      ).rows[0].n;
      if (purchased + input.selection.quantity > 6)
        fail(409, 'PURCHASE_LIMIT_EXCEEDED', 'The limit is six tickets per buyer per performance.');
      const unavailable = selected.filter((s) => s.state !== 'AVAILABLE');
      if (unavailable.length)
        fail(409, 'SEATS_UNAVAILABLE', 'Some selected seats are no longer available.', {
          unavailable_seat_ids: unavailable.map((s) => s.id),
        });
      if (pool.available < input.selection.quantity)
        fail(409, 'INSUFFICIENT_CAPACITY', 'The requested quantity is no longer available.');
      const labels = (
        await c.query(
          'SELECT s.label AS section_label,t.label AS tier_label FROM sections s JOIN tiers t ON t.id=$1 WHERE s.id=$2',
          [pool.tier_id, pool.section_id],
        )
      ).rows[0];
      const holdId = randomUUID(),
        expires = new Date(Math.min(time.getTime() + 600000, p.starts_at.getTime())),
        total = pool.unit_price_minor * input.selection.quantity;
      await c.query(
        `INSERT INTO holds(id,created_at,buyer_id,performance_id,pool_id,allocation_mode,quantity,state,unit_price_minor,subtotal_minor,total_minor,currency,expires_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,'ACTIVE',$8,$9,$9,$10,$11,$2)`,
        [
          holdId,
          time,
          buyerId,
          p.id,
          pool.id,
          pool.allocation_mode,
          input.selection.quantity,
          pool.unit_price_minor,
          total,
          pool.currency,
          expires,
        ],
      );
      for (const s of selected.length ? selected : [null])
        await c.query(
          `INSERT INTO hold_items(id,hold_id,pool_id,allocation_mode,performance_seat_id,quantity,section_label_snapshot,tier_label_snapshot,row_label_snapshot,seat_label_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            randomUUID(),
            holdId,
            pool.id,
            pool.allocation_mode,
            s?.id ?? null,
            s ? 1 : input.selection.quantity,
            labels.section_label,
            labels.tier_label,
            s?.row_label ?? null,
            s?.seat_label ?? null,
          ],
        );
      if (selected.length)
        await c.query(
          "UPDATE performance_seats SET state='HELD',current_hold_id=$1,updated_at=$2 WHERE id=ANY($3::uuid[])",
          [holdId, time, selected.map((s) => s.id)],
        );
      await this.db.checkpoint('create.seatsWritten', c, { holdId });
      await c.query(
        'UPDATE inventory_pools SET available=available-$1,held=held+$1,updated_at=$2 WHERE id=$3',
        [input.selection.quantity, time, pool.id],
      );
      await history(c, 'HOLD', holdId, null, 'ACTIVE', 'BUYER_RESERVED', {
        userId: buyerId,
        requestId,
      });
      await this.db.checkpoint('create.allocated', c, { holdId });
      return {
        status: 201,
        body: {
          hold_id: holdId,
          performance_id: p.id,
          pool_id: pool.id,
          stored_state: 'ACTIVE',
          effective_state: 'ACTIVE',
          allocation_cleanup_pending: false,
          selection: input.selection,
          ...labels,
          unit_price_minor: pool.unit_price_minor,
          total_minor: total,
          currency: pool.currency,
          created_at: time,
          expires_at: expires,
          server_now: time,
          booking_id: null,
          attempt_id: null,
          status_url: `/api/v1/holds/${holdId}`,
        },
      };
    };
    return this.idempotent(buyerId, 'CREATE_HOLD', key, input, requestId, allocate, proofContext);
  }
  async release(buyerId: string, holdId: string, key: string, body: unknown, requestId: string) {
    await this.ownedHold(buyerId, holdId);
    parse(requireEmpty, body);
    return this.idempotent(
      buyerId,
      'RELEASE_HOLD',
      key,
      { hold_id: holdId },
      requestId,
      async (c) => {
        const f = await this.lockFlow(c, holdId);
        const time = await this.db.decisionTime(c);
        if (nonterminal(f.hold.state) && time >= f.hold.expires_at)
          await this.changeHold(c, f, 'EXPIRED', time, 'DEADLINE_REACHED', {
            userId: buyerId,
            requestId,
          });
        if (f.hold.state === 'ACTIVE')
          await this.changeHold(c, f, 'RELEASED', time, 'BUYER_RELEASED', {
            userId: buyerId,
            requestId,
          });
        else if (!['RELEASED', 'EXPIRED'].includes(f.hold.state))
          fail(409, 'INVALID_STATE', 'A hold can only be released before checkout.');
        return {
          status: 200,
          body: {
            hold_id: holdId,
            stored_state: f.hold.state,
            effective_state: f.hold.state,
            expires_at: f.hold.expires_at,
            server_now: time,
          },
        };
      },
    );
  }
  async checkout(buyerId: string, holdId: string, key: string, body: unknown, requestId: string) {
    await this.ownedHold(buyerId, holdId);
    const input = parse(checkoutInput, body);
    return this.idempotent(
      buyerId,
      'CHECKOUT',
      key,
      { hold_id: holdId, ...input },
      requestId,
      async (c) => {
        const f = await this.lockFlow(c, holdId),
          h = f.hold,
          time = await this.db.decisionTime(c);
        if (nonterminal(h.state) && time >= h.expires_at)
          await this.changeHold(c, f, 'EXPIRED', time, 'DEADLINE_REACHED', {
            userId: buyerId,
            requestId,
          });
        if (h.state === 'EXPIRED')
          fail(410, 'HOLD_EXPIRED', 'The hold expired. Select tickets again.');
        if (h.total_minor !== input.expected_total_minor || h.currency !== input.currency)
          fail(409, 'TERMS_CHANGED', 'Checkout terms do not match the held price.');
        if (f.attempt && ['CHECKOUT_PENDING', 'CONFIRMED'].includes(h.state))
          return { status: 202, body: this.checkoutResponse(f, time) };
        if (h.state !== 'ACTIVE') fail(409, 'INVALID_STATE', 'This hold cannot enter checkout.');
        if (f.user.profile_version !== input.expected_profile_version)
          fail(409, 'PROFILE_CHANGED', 'Contact information changed; review it before checkout.');
        if (!f.user.phone_e164)
          fail(422, 'PHONE_REQUIRED', 'Add a valid international phone number before booking.');
        const p = (
          await c.query(
            'SELECT p.*,e.title FROM performances p JOIN events e ON e.id=p.event_id WHERE p.id=$1',
            [h.performance_id],
          )
        ).rows[0];
        const labels = (
          await c.query(
            'SELECT section_label_snapshot,tier_label_snapshot FROM hold_items WHERE hold_id=$1 LIMIT 1',
            [h.id],
          )
        ).rows[0];
        const snapshot = {
          event_title: p.title,
          starts_at: p.starts_at,
          ends_at: p.ends_at,
          venue: p.venue_snapshot,
          stage_label: p.stage_label,
          section_label: labels.section_label_snapshot,
          tier_label: labels.tier_label_snapshot,
          configuration_version: p.configuration_version,
        };
        const bookingId = randomUUID(),
          attemptId = randomUUID(),
          reference = `TF-${randomBytes(10).toString('hex').toUpperCase()}`;
        await c.query(
          `INSERT INTO bookings(id,booking_reference,hold_id,buyer_id,performance_id,pool_id,status,quantity,unit_price_minor,subtotal_minor,total_minor,currency,contact_name,contact_email,contact_phone_e164,contact_profile_version,performance_snapshot) VALUES($1,$2,$3,$4,$5,$6,'PENDING',$7,$8,$9,$9,$10,$11,$12,$13,$14,$15)`,
          [
            bookingId,
            reference,
            h.id,
            buyerId,
            h.performance_id,
            h.pool_id,
            h.quantity,
            h.unit_price_minor,
            h.total_minor,
            h.currency,
            f.user.full_name,
            f.user.email,
            f.user.phone_e164,
            f.user.profile_version,
            JSON.stringify(snapshot),
          ],
        );
        await c.query(
          `INSERT INTO booking_items(id,booking_id,hold_id,hold_item_id,quantity,unit_price_minor,line_total_minor,section_label,tier_label,row_label,seat_label) SELECT gen_random_uuid(),$1,hold_id,id,quantity,$2::bigint,quantity*$2::bigint,section_label_snapshot,tier_label_snapshot,row_label_snapshot,seat_label_snapshot FROM hold_items WHERE hold_id=$3`,
          [bookingId, h.unit_price_minor, h.id],
        );
        await c.query(
          `INSERT INTO payment_attempts(id,hold_id,booking_id,provider,provider_reference,status,amount_minor,currency,started_at) VALUES($1,$2,$3,'SIMULATOR',$4,'PENDING',$5,$6,$7)`,
          [attemptId, h.id, bookingId, `sim-${attemptId}`, h.total_minor, h.currency, time],
        );
        const scenario = process.env.SIMULATOR_SCENARIO || 'success';
        if (!['success', 'failure', 'late_success'].includes(scenario))
          throw new Error('INVALID_SIMULATOR_CONFIGURATION');
        const due =
          scenario === 'late_success'
            ? new Date(h.expires_at.getTime() + 1000)
            : new Date(time.getTime() + 1000);
        await c.query(
          `INSERT INTO simulator_outcomes(id,attempt_id,provider_event_id,scenario_code,outcome,amount_minor,currency,due_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            randomUUID(),
            attemptId,
            `event-${attemptId}`,
            scenario,
            scenario === 'failure' ? 'FAILED' : 'SUCCEEDED',
            h.total_minor,
            h.currency,
            due,
          ],
        );
        await c.query(
          "UPDATE holds SET state='CHECKOUT_PENDING',checkout_started_at=$1,updated_at=$1 WHERE id=$2",
          [time, h.id],
        );
        const actor = { userId: buyerId, requestId };
        await history(c, 'HOLD', h.id, 'ACTIVE', 'CHECKOUT_PENDING', 'BUYER_CHECKOUT', actor);
        await history(c, 'BOOKING', bookingId, null, 'PENDING', 'BUYER_CHECKOUT', actor);
        await history(
          c,
          'PAYMENT_ATTEMPT',
          attemptId,
          null,
          'PENDING',
          'SIMULATOR_SCHEDULED',
          actor,
        );
        f.hold.state = 'CHECKOUT_PENDING';
        f.booking = { id: bookingId, booking_reference: reference, status: 'PENDING' };
        f.attempt = { id: attemptId, status: 'PENDING' };
        return { status: 202, body: this.checkoutResponse(f, time) };
      },
    );
  }
  private checkoutResponse(f: Flow, time: Date) {
    return {
      hold_id: f.hold.id,
      booking_id: f.booking!.id,
      booking_reference: f.booking!.booking_reference,
      attempt_id: f.attempt!.id,
      booking_status: f.booking!.status,
      payment_status: f.attempt!.status,
      expires_at: f.hold.expires_at,
      server_now: time,
      status_url: `/api/v1/bookings/${f.booking!.id}`,
    };
  }
  async getHold(buyerId: string, holdId: string) {
    id(holdId);
    return this.db.transaction(async (c) => {
      const h = (
        await c.query(
          `SELECT h.id AS hold_id,h.performance_id,h.pool_id,h.allocation_mode,h.quantity,h.state AS stored_state,h.created_at,h.expires_at,h.unit_price_minor,h.total_minor,h.currency,b.id AS booking_id,a.id AS attempt_id FROM holds h LEFT JOIN bookings b ON b.hold_id=h.id LEFT JOIN payment_attempts a ON a.hold_id=h.id WHERE h.id=$1 AND h.buyer_id=$2`,
          [holdId, buyerId],
        )
      ).rows[0];
      if (!h) fail(404, 'NOT_FOUND', 'Hold not found.');
      const time = await now(c),
        items = (
          await c.query(
            'SELECT performance_seat_id,section_label_snapshot,tier_label_snapshot FROM hold_items WHERE hold_id=$1 ORDER BY performance_seat_id',
            [holdId],
          )
        ).rows;
      const cleanup = nonterminal(h.stored_state) && time >= h.expires_at;
      return {
        hold_id: h.hold_id,
        performance_id: h.performance_id,
        pool_id: h.pool_id,
        stored_state: h.stored_state,
        effective_state: cleanup ? 'EXPIRED' : h.stored_state,
        allocation_cleanup_pending: cleanup,
        created_at: h.created_at,
        expires_at: h.expires_at,
        unit_price_minor: h.unit_price_minor,
        total_minor: h.total_minor,
        currency: h.currency,
        booking_id: h.booking_id,
        attempt_id: h.attempt_id,
        server_now: time,
        section_label: items[0].section_label_snapshot,
        tier_label: items[0].tier_label_snapshot,
        selection:
          h.allocation_mode === 'SEATED'
            ? {
                mode: 'SEATED',
                quantity: h.quantity,
                seat_ids: items.map((t) => t.performance_seat_id),
              }
            : { mode: 'STANDING', quantity: h.quantity },
        status_url: `/api/v1/holds/${holdId}`,
      };
    }, true);
  }
  async getBooking(buyerId: string, bookingId: string) {
    id(bookingId);
    return this.db.transaction(async (c) => {
      const b = (
        await c.query(
          `SELECT b.id AS booking_id,b.booking_reference,b.hold_id,b.status AS booking_status,b.quantity,b.unit_price_minor,b.total_minor,b.currency,b.contact_name,b.contact_email,b.contact_phone_e164,b.contact_profile_version,b.performance_snapshot,b.created_at,a.id AS attempt_id,a.status AS payment_status,c.state AS compensation_status,h.state AS stored_hold_state,h.expires_at FROM bookings b JOIN holds h ON h.id=b.hold_id JOIN payment_attempts a ON a.booking_id=b.id LEFT JOIN compensations c ON c.attempt_id=a.id WHERE b.id=$1 AND b.buyer_id=$2`,
          [bookingId, buyerId],
        )
      ).rows[0];
      if (!b) fail(404, 'NOT_FOUND', 'Booking not found.');
      const time = await now(c),
        cleanup = nonterminal(b.stored_hold_state) && time >= b.expires_at;
      return {
        ...b,
        effective_hold_state: cleanup ? 'EXPIRED' : b.stored_hold_state,
        effective_booking_status:
          cleanup && b.booking_status === 'PENDING' ? 'EXPIRED' : b.booking_status,
        resolution_pending:
          b.payment_status === 'PENDING' || b.compensation_status === 'REQUIRED' || cleanup,
        allocation_cleanup_pending: cleanup,
        server_now: time,
        items: (
          await c.query(
            'SELECT id,quantity,unit_price_minor,line_total_minor,section_label,tier_label,row_label,seat_label FROM booking_items WHERE booking_id=$1 ORDER BY id',
            [bookingId],
          )
        ).rows,
        status_url: `/api/v1/bookings/${bookingId}`,
      };
    }, true);
  }
  async listBookings(buyerId: string, query: Record<string, any>) {
    const { limit, cursor } = page(query);
    return paginated(
      (
        await this.db.query(
          `SELECT id,booking_reference,status,quantity,total_minor,currency,created_at,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at FROM bookings WHERE buyer_id=$1 AND ($2::timestamptz IS NULL OR (created_at,id)<($2,$3::uuid)) ORDER BY created_at DESC,id DESC LIMIT $4`,
          [buyerId, cursor?.created_at ?? null, cursor?.id ?? null, limit + 1],
        )
      ).rows,
      limit,
    );
  }
}
import { z } from 'zod';
const requireEmpty = z.object({}).strict();
