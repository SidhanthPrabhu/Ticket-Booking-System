-- Up Migration
-- Apply the accepted nonblank convention to every required textual field.
-- Explicit table allowlist excludes migration metadata and future unrelated tables.
DO $$
DECLARE field record;
BEGIN
 FOR field IN SELECT table_name,column_name FROM information_schema.columns
  WHERE table_schema=current_schema() AND is_nullable='NO'
  AND data_type IN ('text','character varying','character')
  AND table_name=ANY(ARRAY['users','sessions','venues','events','performances','sections','tiers',
   'inventory_pools','performance_seats','holds','hold_items','bookings','booking_items',
   'payment_attempts','simulator_outcomes','payment_events','payment_event_conflicts',
   'compensations','idempotency_records','transition_history'])
 LOOP
  EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (length(btrim(%I)) > 0)',
   field.table_name,field.column_name || '_nonblank',field.column_name);
 END LOOP;
END $$;

-- Down Migration
DO $$
DECLARE item record;
BEGIN
 FOR item IN SELECT conrelid::regclass AS relation,conname FROM pg_constraint
  WHERE contype='c' AND connamespace=current_schema()::regnamespace AND conname LIKE '%\_nonblank' ESCAPE '\'
 LOOP
  EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',item.relation,item.conname);
 END LOOP;
END $$;
