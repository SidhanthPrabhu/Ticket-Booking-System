import { Database } from '../../apps/api/src/db';
// One consistent snapshot; report discrepancies rather than guessing a repair.
export async function reconcile(db: Database) {
  return db.transaction(async (c) => {
    const violations = (
      await c.query(`
 WITH RECURSIVE entities AS (
 SELECT 'HOLD' AS kind,id,state FROM holds
 UNION ALL SELECT 'BOOKING',id,status FROM bookings
 UNION ALL SELECT 'PAYMENT_ATTEMPT',id,status FROM payment_attempts
 UNION ALL SELECT 'PAYMENT_EVENT',id,processing_state FROM payment_events
 UNION ALL SELECT 'COMPENSATION',id,state FROM compensations
 ), audit AS (
 SELECT id AS history_id,target_kind AS kind,coalesce(hold_id,booking_id,payment_attempt_id,payment_event_id,compensation_id) AS id,
 from_state,to_state FROM transition_history
 ), chains AS (
 SELECT kind,id,to_state,ARRAY[history_id] AS path FROM audit WHERE from_state IS NULL
 UNION ALL SELECT a.kind,a.id,a.to_state,c.path||a.history_id FROM chains c JOIN audit a
 ON a.kind=c.kind AND a.id=c.id AND a.from_state=c.to_state WHERE NOT a.history_id=ANY(c.path)
 ), audit_counts AS (
 SELECT kind,id,count(*) AS total,count(*) FILTER(WHERE from_state IS NULL) AS roots FROM audit GROUP BY kind,id
 ), reachable AS (
 SELECT DISTINCT kind,id,unnest(path) AS history_id FROM chains
 ), reachable_counts AS (
 SELECT kind,id,count(*) AS total FROM reachable GROUP BY kind,id
 ), complete AS (
 SELECT DISTINCT c.kind,c.id,c.to_state FROM chains c JOIN audit_counts a ON a.kind=c.kind AND a.id=c.id WHERE cardinality(c.path)=a.total
 )
 SELECT 'history_current' AS invariant,e.id FROM entities e LEFT JOIN complete c ON c.kind=e.kind AND c.id=e.id AND c.to_state=e.state WHERE c.id IS NULL
 UNION ALL SELECT 'history_chain',e.id FROM entities e LEFT JOIN audit_counts a ON a.kind=e.kind AND a.id=e.id LEFT JOIN reachable_counts r ON r.kind=e.kind AND r.id=e.id
 WHERE coalesce(a.roots,0)<>1 OR coalesce(r.total,0)<>coalesce(a.total,0)
 UNION ALL SELECT 'history_duplicate',id FROM audit GROUP BY kind,id,from_state,to_state HAVING count(*)>1
 UNION ALL SELECT 'history_transition',id FROM audit WHERE NOT coalesce((
 (kind='HOLD' AND ((from_state IS NULL AND to_state='ACTIVE') OR (from_state='ACTIVE' AND to_state IN ('CHECKOUT_PENDING','RELEASED','EXPIRED')) OR (from_state='CHECKOUT_PENDING' AND to_state IN ('CONFIRMED','RELEASED','EXPIRED')))) OR
 (kind='BOOKING' AND ((from_state IS NULL AND to_state='PENDING') OR (from_state='PENDING' AND to_state IN ('CONFIRMED','FAILED','EXPIRED')))) OR
 (kind='PAYMENT_ATTEMPT' AND ((from_state IS NULL AND to_state='PENDING') OR (from_state='PENDING' AND to_state IN ('SUCCEEDED','FAILED')))) OR
 (kind='PAYMENT_EVENT' AND ((from_state IS NULL AND to_state IN ('PENDING','QUARANTINED')) OR (from_state='PENDING' AND to_state IN ('PROCESSED','QUARANTINED')))) OR
 (kind='COMPENSATION' AND ((from_state IS NULL AND to_state='REQUIRED') OR (from_state='REQUIRED' AND to_state='COMPLETED')))),false)
 UNION ALL SELECT 'pool_allocation',p.id FROM inventory_pools p WHERE
 p.held<>(SELECT coalesce(sum(h.quantity),0) FROM holds h WHERE h.pool_id=p.id AND h.state IN ('ACTIVE','CHECKOUT_PENDING')) OR
 p.confirmed<>(SELECT coalesce(sum(h.quantity),0) FROM holds h WHERE h.pool_id=p.id AND h.state='CONFIRMED')
 UNION ALL SELECT 'seat_counters',p.id FROM inventory_pools p WHERE p.allocation_mode='SEATED' AND
 (p.capacity<>(SELECT count(*) FROM performance_seats s WHERE s.pool_id=p.id) OR
 p.available<>(SELECT count(*) FROM performance_seats s WHERE s.pool_id=p.id AND s.state='AVAILABLE') OR
 p.held<>(SELECT count(*) FROM performance_seats s WHERE s.pool_id=p.id AND s.state='HELD') OR
 p.confirmed<>(SELECT count(*) FROM performance_seats s WHERE s.pool_id=p.id AND s.state='BOOKED'))
 UNION ALL SELECT 'seat_owner',s.id FROM performance_seats s JOIN holds h ON h.id=s.current_hold_id WHERE
 (s.state='HELD' AND h.state NOT IN ('ACTIVE','CHECKOUT_PENDING')) OR (s.state='BOOKED' AND h.state<>'CONFIRMED') OR
 NOT EXISTS(SELECT 1 FROM hold_items hi WHERE hi.hold_id=h.id AND hi.performance_seat_id=s.id)
 UNION ALL SELECT 'hold_items',h.id FROM holds h WHERE h.quantity<>(SELECT coalesce(sum(i.quantity),0) FROM hold_items i WHERE i.hold_id=h.id)
 OR (h.allocation_mode='SEATED' AND h.state IN ('ACTIVE','CHECKOUT_PENDING','CONFIRMED') AND h.quantity<>(SELECT count(*) FROM performance_seats s WHERE s.current_hold_id=h.id))
 UNION ALL SELECT 'booking_terms',b.id FROM bookings b JOIN holds h ON h.id=b.hold_id WHERE b.quantity<>h.quantity OR b.total_minor<>h.total_minor OR b.unit_price_minor<>h.unit_price_minor OR b.currency<>h.currency
 OR b.quantity<>(SELECT coalesce(sum(i.quantity),0) FROM booking_items i WHERE i.booking_id=b.id) OR b.total_minor<>(SELECT coalesce(sum(i.line_total_minor),0) FROM booking_items i WHERE i.booking_id=b.id)
 UNION ALL SELECT 'confirmation',b.id FROM bookings b JOIN holds h ON h.id=b.hold_id JOIN payment_attempts a ON a.booking_id=b.id WHERE
 (b.status='CONFIRMED' AND (h.state<>'CONFIRMED' OR a.status<>'SUCCEEDED')) OR (h.state='CONFIRMED' AND b.status<>'CONFIRMED') OR (b.status='PENDING' AND h.state<>'CHECKOUT_PENDING')
 UNION ALL SELECT 'missing_booking',h.id FROM holds h WHERE h.state IN ('CHECKOUT_PENDING','CONFIRMED') AND NOT EXISTS(SELECT 1 FROM bookings b WHERE b.hold_id=h.id)
 UNION ALL SELECT 'booking_item_terms',i.id FROM booking_items i JOIN bookings b ON b.id=i.booking_id JOIN hold_items hi ON hi.id=i.hold_item_id WHERE i.unit_price_minor<>b.unit_price_minor OR i.quantity<>hi.quantity OR i.section_label<>hi.section_label_snapshot OR i.tier_label<>hi.tier_label_snapshot OR i.row_label IS DISTINCT FROM hi.row_label_snapshot OR i.seat_label IS DISTINCT FROM hi.seat_label_snapshot
 UNION ALL SELECT 'terminal_booking',b.id FROM bookings b JOIN holds h ON h.id=b.hold_id JOIN payment_attempts a ON a.booking_id=b.id WHERE (b.status='FAILED' AND h.state<>'RELEASED') OR (b.status='EXPIRED' AND h.state<>'EXPIRED') OR (a.status='FAILED' AND b.status NOT IN ('FAILED','EXPIRED'))
 UNION ALL SELECT 'payment_terms',a.id FROM payment_attempts a JOIN bookings b ON b.id=a.booking_id JOIN simulator_outcomes o ON o.attempt_id=a.id WHERE a.amount_minor<>b.total_minor OR a.currency<>b.currency OR o.amount_minor<>a.amount_minor OR o.currency<>a.currency
 UNION ALL SELECT 'missing_attempt',b.id FROM bookings b WHERE NOT EXISTS(SELECT 1 FROM payment_attempts a WHERE a.booking_id=b.id)
 UNION ALL SELECT 'missing_outcome',a.id FROM payment_attempts a WHERE NOT EXISTS(SELECT 1 FROM simulator_outcomes o WHERE o.attempt_id=a.id)
 UNION ALL SELECT 'missing_compensation',a.id FROM payment_attempts a JOIN bookings b ON b.id=a.booking_id WHERE a.status='SUCCEEDED' AND b.status<>'CONFIRMED' AND NOT EXISTS(SELECT 1 FROM compensations c WHERE c.attempt_id=a.id)
 UNION ALL SELECT 'compensation_terms',x.id FROM compensations x JOIN payment_attempts a ON a.id=x.attempt_id JOIN bookings b ON b.id=a.booking_id WHERE a.status<>'SUCCEEDED' OR b.status='CONFIRMED' OR x.amount_minor<>a.amount_minor OR x.currency<>a.currency
 UNION ALL SELECT 'unfinished_idempotency',id FROM idempotency_records WHERE completed_at IS NULL
 UNION ALL SELECT 'buyer_limit',min(h.id::text)::uuid FROM holds h WHERE h.state IN ('ACTIVE','CHECKOUT_PENDING','CONFIRMED') GROUP BY h.buyer_id,h.performance_id HAVING sum(h.quantity)>6
 `)
    ).rows;
    return { consistent: violations.length === 0, violations };
  }, true);
}
if (require.main === module) {
  const db = new Database();
  reconcile(db)
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
      if (!result.consistent) process.exitCode = 1;
    })
    .finally(() => db.pool.end())
    .catch(() => {
      console.error('RECONCILIATION_FAILED');
      process.exitCode = 1;
    });
}
