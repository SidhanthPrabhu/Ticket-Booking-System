import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Database, Row, history, now, nonterminal } from './db';
import { Booking } from './booking';
import { parse, digest } from './identity';
const eventInput = z
  .object({
    event_id: z.string().min(1).max(120),
    attempt_reference: z.string().min(1).max(120),
    outcome: z.enum(['SUCCEEDED', 'FAILED']),
    amount_minor: z.number().int().min(0).max(6_000_000_000),
    currency: z.string().regex(/^[A-Z]{3}$/),
  })
  .strict();
export type PaymentEvent = z.infer<typeof eventInput>;
@Injectable()
export class Recovery {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Booking) private readonly booking: Booking,
  ) {}
  // Internal service only. There is intentionally no HTTP route for payment delivery.
  async receive(value: unknown) {
    const input = parse(eventInput, value);
    const hash = digest(JSON.stringify(input));
    return this.db.transaction(async (c) => {
      const a = (
        await c.query('SELECT id,status FROM payment_attempts WHERE provider_reference=$1', [
          input.attempt_reference,
        ])
      ).rows[0];
      const ledger = a
        ? (await c.query('SELECT * FROM simulator_outcomes WHERE attempt_id=$1', [a.id])).rows[0]
        : null;
      const valid =
        a &&
        ledger &&
        ledger.outcome === input.outcome &&
        ledger.amount_minor === input.amount_minor &&
        ledger.currency === input.currency &&
        (ledger.provider_event_id === input.event_id || a.status === input.outcome);
      const eventId = randomUUID(),
        state = valid ? 'PENDING' : 'QUARANTINED',
        reason = !a ? 'UNKNOWN_ATTEMPT' : 'SIMULATOR_MISMATCH';
      const inserted = await c.query(
        `INSERT INTO payment_events(id,provider,event_id,claimed_attempt_reference,resolved_attempt_id,payload_hash,outcome,amount_minor,currency,processing_state,received_at,quarantined_at,reason_code)
    VALUES($1,'SIMULATOR',$2,$3,$4,$5,$6,$7,$8,$9,clock_timestamp(),CASE WHEN $9='QUARANTINED' THEN clock_timestamp() END,CASE WHEN $9='QUARANTINED' THEN $10 END) ON CONFLICT(provider,event_id) DO NOTHING`,
        [
          eventId,
          input.event_id,
          input.attempt_reference,
          a?.id ?? null,
          hash,
          input.outcome,
          input.amount_minor,
          input.currency,
          state,
          reason,
        ],
      );
      const saved = (
        await c.query(
          "SELECT * FROM payment_events WHERE provider='SIMULATOR' AND event_id=$1 FOR UPDATE",
          [input.event_id],
        )
      ).rows[0];
      if (saved.payload_hash !== hash) {
        await c.query(
          `INSERT INTO payment_event_conflicts(id,original_event_id,observed_payload_hash,observed_attempt_reference,observed_outcome,observed_amount_minor,observed_currency,reason_code) VALUES($1,$2,$3,$4,$5,$6,$7,'EVENT_ID_CONFLICT') ON CONFLICT(original_event_id,observed_payload_hash) DO NOTHING`,
          [
            randomUUID(),
            saved.id,
            hash,
            input.attempt_reference,
            input.outcome,
            input.amount_minor,
            input.currency,
          ],
        );
        return { id: saved.id, conflict: true };
      }
      if (inserted.rowCount)
        await history(
          c,
          'PAYMENT_EVENT',
          saved.id,
          null,
          state,
          state === 'PENDING' ? 'INBOX_RECEIVED' : reason,
        );
      return { id: saved.id, conflict: false };
    });
  }
  async deliver(outcomeId: string) {
    const out = (
      await this.db.query(
        'SELECT o.*,a.provider_reference FROM simulator_outcomes o JOIN payment_attempts a ON a.id=o.attempt_id WHERE o.id=$1 AND o.due_at<=clock_timestamp() AND o.first_delivered_at IS NULL',
        [outcomeId],
      )
    ).rows[0];
    if (!out) return;
    await this.receive({
      event_id: out.provider_event_id,
      attempt_reference: out.provider_reference,
      outcome: out.outcome,
      amount_minor: out.amount_minor,
      currency: out.currency,
    });
    await this.db.checkpoint('delivery.received');
    // Receipt committed first; a crash here causes harmless redelivery.
    await this.db.query(
      'UPDATE simulator_outcomes SET first_delivered_at=coalesce(first_delivered_at,clock_timestamp()),delivery_attempts=delivery_attempts+1,last_delivery_error_code=NULL,updated_at=clock_timestamp() WHERE id=$1',
      [out.id],
    );
  }
  async process(eventId: string) {
    const root = (
      await this.db.query(
        `SELECT a.hold_id FROM payment_events e JOIN payment_attempts a ON a.id=e.resolved_attempt_id WHERE e.id=$1 AND e.processing_state='PENDING'`,
        [eventId],
      )
    ).rows[0];
    if (!root) return;
    return this.db.transaction(async (c) => {
      const f = await this.booking.lockFlow(c, root.hold_id);
      const e = (await c.query('SELECT * FROM payment_events WHERE id=$1 FOR UPDATE', [eventId]))
        .rows[0];
      if (e.processing_state !== 'PENDING') return;
      const ledger = (
        await c.query('SELECT * FROM simulator_outcomes WHERE attempt_id=$1', [f.attempt!.id])
      ).rows[0];
      const time = await this.db.decisionTime(c),
        a = f.attempt!,
        actor = { eventId: e.id };
      const mismatch =
        e.claimed_attempt_reference !== a.provider_reference ||
        e.resolved_attempt_id !== a.id ||
        !ledger ||
        ledger.outcome !== e.outcome ||
        ledger.amount_minor !== e.amount_minor ||
        ledger.currency !== e.currency ||
        a.amount_minor !== e.amount_minor ||
        a.currency !== e.currency ||
        (a.status !== 'PENDING' && a.status !== e.outcome);
      if (mismatch) {
        await c.query(
          "UPDATE payment_events SET processing_state='QUARANTINED',quarantined_at=$1,reason_code='SIMULATOR_MISMATCH',processing_attempts=processing_attempts+1,updated_at=$1 WHERE id=$2",
          [time, e.id],
        );
        await history(
          c,
          'PAYMENT_EVENT',
          e.id,
          'PENDING',
          'QUARANTINED',
          'SIMULATOR_MISMATCH',
          actor,
        );
        return;
      }
      if (nonterminal(f.hold.state) && time >= f.hold.expires_at)
        await this.booking.changeHold(c, f, 'EXPIRED', time, 'DEADLINE_REACHED', actor);
      if (a.status === 'PENDING') {
        const success = e.outcome === 'SUCCEEDED';
        await c.query(
          `UPDATE payment_attempts SET status=$1,succeeded_at=$2,failed_at=$3,failure_code=$4,updated_at=$5 WHERE id=$6`,
          [
            e.outcome,
            success ? time : null,
            success ? null : time,
            success ? null : 'SIMULATED_DECLINE',
            time,
            a.id,
          ],
        );
        await history(c, 'PAYMENT_ATTEMPT', a.id, 'PENDING', e.outcome, 'SIMULATOR_OUTCOME', actor);
        await this.db.checkpoint('payment.attemptWritten', c);
        if (f.hold.state === 'CHECKOUT_PENDING')
          await this.booking.changeHold(
            c,
            f,
            success ? 'CONFIRMED' : 'RELEASED',
            time,
            success ? 'PAYMENT_SUCCEEDED' : 'SIMULATED_DECLINE',
            actor,
          );
        else if (success) {
          const cid = randomUUID();
          await c.query(
            `INSERT INTO compensations(id,attempt_id,state,reason_code,amount_minor,currency,simulator_reference) VALUES($1,$2,'REQUIRED','LATE_SUCCESS',$3,$4,$5)`,
            [cid, a.id, a.amount_minor, a.currency, `comp-${a.id}`],
          );
          await history(c, 'COMPENSATION', cid, null, 'REQUIRED', 'LATE_SUCCESS', actor);
        }
      }
      await c.query(
        "UPDATE payment_events SET processing_state='PROCESSED',processed_at=$1,processing_attempts=processing_attempts+1,last_error_code=NULL,updated_at=$1 WHERE id=$2",
        [time, e.id],
      );
      await history(c, 'PAYMENT_EVENT', e.id, 'PENDING', 'PROCESSED', 'OUTCOME_APPLIED', actor);
    });
  }
  async compensate(compensationId: string) {
    const root = (
      await this.db.query(
        `SELECT a.hold_id FROM compensations c JOIN payment_attempts a ON a.id=c.attempt_id WHERE c.id=$1 AND c.state='REQUIRED'`,
        [compensationId],
      )
    ).rows[0];
    if (!root) return;
    await this.db.transaction(async (c) => {
      const f = await this.booking.lockFlow(c, root.hold_id);
      const comp = (
        await c.query('SELECT * FROM compensations WHERE id=$1 FOR UPDATE', [compensationId])
      ).rows[0];
      if (comp.state !== 'REQUIRED') return;
      if (
        f.attempt?.status !== 'SUCCEEDED' ||
        comp.amount_minor !== f.attempt.amount_minor ||
        comp.currency !== f.attempt.currency
      )
        throw new Error('COMPENSATION_INVARIANT');
      const time = await this.db.decisionTime(c);
      await c.query(
        "UPDATE compensations SET state='COMPLETED',completed_at=$1,processing_attempts=processing_attempts+1,last_error_code=NULL,updated_at=$1 WHERE id=$2",
        [time, comp.id],
      );
      await history(c, 'COMPENSATION', comp.id, 'REQUIRED', 'COMPLETED', 'SIMULATED_COMPENSATION');
    });
  }
  async tick() {
    let errors = 0;
    const scan = async (sql: string, work: (id: string) => Promise<unknown>) => {
      const rows = (await this.db.query(sql)).rows;
      await this.db.checkpoint('worker.scanned', undefined, { ids: rows.map((row) => row.id) });
      for (const row of rows) {
        try {
          await work(row.id);
        } catch (e: any) {
          errors++;
          console.error(
            JSON.stringify({
              component: 'worker',
              resource_id: row.id,
              code: e.code || 'RECOVERY_ERROR',
            }),
          );
        }
      }
    };
    // Independent bounded scans prevent a backlog in one category from starving others.
    await scan(
      "SELECT id FROM holds WHERE state IN ('ACTIVE','CHECKOUT_PENDING') AND expires_at<=clock_timestamp() ORDER BY expires_at,id LIMIT 100",
      (id) => this.booking.expireHold(id),
    );
    await scan(
      'SELECT id FROM simulator_outcomes WHERE first_delivered_at IS NULL AND due_at<=clock_timestamp() ORDER BY due_at,id LIMIT 100',
      (id) => this.deliver(id),
    );
    await scan(
      "SELECT id FROM payment_events WHERE processing_state='PENDING' ORDER BY received_at,id LIMIT 100",
      (id) => this.process(id),
    );
    await scan(
      "SELECT id FROM compensations WHERE state='REQUIRED' ORDER BY created_at,id LIMIT 100",
      (id) => this.compensate(id),
    );
    return { errors };
  }
  async operations() {
    return this.db.transaction(async (c) => {
      const tables = [
        [
          'overdue_holds',
          'holds',
          "state IN ('ACTIVE','CHECKOUT_PENDING') AND expires_at<=clock_timestamp()",
          'expires_at',
        ],
        ['pending_events', 'payment_events', "processing_state='PENDING'", 'received_at'],
        ['required_compensations', 'compensations', "state='REQUIRED'", 'created_at'],
        [
          'undelivered_outcomes',
          'simulator_outcomes',
          'first_delivered_at IS NULL AND due_at<=clock_timestamp()',
          'due_at',
        ],
        ['quarantined_events', 'payment_events', "processing_state='QUARANTINED'", 'received_at'],
      ];
      const result: Row = {};
      for (const [name, table, where, age] of tables)
        result[name] = (
          await c.query(
            `SELECT count(*)::int AS count,greatest(0,extract(epoch FROM clock_timestamp()-min(${age})))::float8 AS oldest_age_seconds FROM ${table} WHERE ${where}`,
          )
        ).rows[0];
      return result;
    }, true);
  }
}
