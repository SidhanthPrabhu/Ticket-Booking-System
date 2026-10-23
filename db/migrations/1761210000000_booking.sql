-- Up Migration
CREATE TABLE users (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 full_name varchar(120) NOT NULL CHECK(length(trim(full_name))>0),
 email varchar(254) NOT NULL UNIQUE CHECK(email=lower(trim(email)) AND email ~ '^[^ @]+@[^ @]+\.[^ @]+$'),
 phone_e164 varchar(16) CHECK(phone_e164 ~ '^\+[1-9][0-9]{1,14}$'), password_hash text NOT NULL,
 role text NOT NULL CHECK(role IN ('BUYER','ADMIN')), account_status text NOT NULL DEFAULT 'ACTIVE' CHECK(account_status IN ('ACTIVE','DISABLED')),
 profile_version integer NOT NULL DEFAULT 1 CHECK(profile_version>0), last_login_at timestamptz, updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE sessions (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), user_id uuid NOT NULL REFERENCES users,
 token_hash text NOT NULL UNIQUE, csrf_token_hash text NOT NULL, expires_at timestamptz NOT NULL,
 revoked_at timestamptz, updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), CHECK(expires_at>created_at)
);
CREATE INDEX ON sessions(user_id); CREATE INDEX ON sessions(expires_at);
CREATE TABLE venues (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), name varchar(160) NOT NULL CHECK(length(trim(name))>0),
 address_line1 varchar(200) NOT NULL, address_line2 varchar(200), city varchar(100) NOT NULL, region varchar(100), postal_code varchar(20),
 country_code char(2) NOT NULL CHECK(country_code ~ '^[A-Z]{2}$'), timezone varchar(80) NOT NULL,
 created_by uuid NOT NULL REFERENCES users, updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE events (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), title varchar(200) NOT NULL CHECK(length(trim(title))>0),
 description text NOT NULL, category varchar(60), language varchar(60), cover_image_url text,
 created_by uuid NOT NULL REFERENCES users, updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE performances (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), event_id uuid NOT NULL REFERENCES events,
 venue_id uuid NOT NULL REFERENCES venues, label varchar(120), starts_at timestamptz NOT NULL, ends_at timestamptz,
 sales_open_at timestamptz NOT NULL, sales_close_at timestamptz NOT NULL, status text NOT NULL CHECK(status IN ('DRAFT','PUBLISHED')),
 configuration_version integer NOT NULL DEFAULT 1 CHECK(configuration_version>0), map_width numeric NOT NULL CHECK(map_width>0),
 map_height numeric NOT NULL CHECK(map_height>0), stage_label varchar(80) NOT NULL, stage_geometry jsonb NOT NULL,
 venue_snapshot jsonb, published_at timestamptz, created_by uuid NOT NULL REFERENCES users, updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(sales_open_at<sales_close_at AND sales_close_at<=starts_at), CHECK(ends_at IS NULL OR ends_at>starts_at),
 CHECK((status='DRAFT' AND published_at IS NULL) OR (status='PUBLISHED' AND published_at IS NOT NULL AND venue_snapshot IS NOT NULL AND
 jsonb_typeof(venue_snapshot)='object' AND venue_snapshot ?& ARRAY['name','address_line1','city','country_code','timezone']))
);
CREATE INDEX ON performances(event_id); CREATE INDEX ON performances(venue_id);
CREATE TABLE sections (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), performance_id uuid NOT NULL REFERENCES performances,
 label varchar(80) NOT NULL CHECK(length(trim(label))>0), allocation_mode text NOT NULL CHECK(allocation_mode IN ('SEATED','STANDING')),
 geometry jsonb NOT NULL, display_order integer NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(performance_id,label), UNIQUE(id,performance_id,allocation_mode)
);
CREATE TABLE tiers (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), performance_id uuid NOT NULL REFERENCES performances,
 label varchar(80) NOT NULL CHECK(length(trim(label))>0), description varchar(400), color_hex char(7) NOT NULL CHECK(color_hex ~ '^#[0-9a-fA-F]{6}$'),
 display_order integer NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(performance_id,label), UNIQUE(id,performance_id)
);
CREATE TABLE inventory_pools (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), performance_id uuid NOT NULL REFERENCES performances,
 section_id uuid NOT NULL UNIQUE, tier_id uuid NOT NULL, allocation_mode text NOT NULL CHECK(allocation_mode IN ('SEATED','STANDING')),
 unit_price_minor bigint NOT NULL CHECK(unit_price_minor BETWEEN 0 AND 1000000000), currency char(3) NOT NULL CHECK(currency='INR'),
 capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 1000000), available integer NOT NULL CHECK(available>=0), held integer NOT NULL DEFAULT 0 CHECK(held>=0),
 confirmed integer NOT NULL DEFAULT 0 CHECK(confirmed>=0), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(capacity=available+held+confirmed), FOREIGN KEY(section_id,performance_id,allocation_mode) REFERENCES sections(id,performance_id,allocation_mode),
 FOREIGN KEY(tier_id,performance_id) REFERENCES tiers(id,performance_id), UNIQUE(id,performance_id,allocation_mode), UNIQUE(id,allocation_mode)
);
CREATE INDEX ON inventory_pools(performance_id); CREATE INDEX ON inventory_pools(tier_id);
CREATE TABLE performance_seats (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), pool_id uuid NOT NULL,
 allocation_mode text NOT NULL DEFAULT 'SEATED' CHECK(allocation_mode='SEATED'), row_label varchar(20) NOT NULL, seat_label varchar(20) NOT NULL,
 x numeric NOT NULL, y numeric NOT NULL, display_order integer NOT NULL DEFAULT 0,
 state text NOT NULL DEFAULT 'AVAILABLE' CHECK(state IN ('AVAILABLE','HELD','BOOKED')), current_hold_id uuid,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(pool_id,allocation_mode) REFERENCES inventory_pools(id,allocation_mode), UNIQUE(pool_id,row_label,seat_label), UNIQUE(id,pool_id),
 CHECK((state='AVAILABLE')=(current_hold_id IS NULL))
);
CREATE INDEX ON performance_seats(current_hold_id);
CREATE TABLE holds (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), buyer_id uuid NOT NULL REFERENCES users, performance_id uuid NOT NULL,
 pool_id uuid NOT NULL, allocation_mode text NOT NULL CHECK(allocation_mode IN ('SEATED','STANDING')), quantity smallint NOT NULL CHECK(quantity BETWEEN 1 AND 6),
 state text NOT NULL CHECK(state IN ('ACTIVE','CHECKOUT_PENDING','CONFIRMED','EXPIRED','RELEASED')),
 unit_price_minor bigint NOT NULL CHECK(unit_price_minor BETWEEN 0 AND 1000000000), subtotal_minor bigint NOT NULL, fee_minor bigint NOT NULL DEFAULT 0 CHECK(fee_minor=0),
 total_minor bigint NOT NULL, currency char(3) NOT NULL CHECK(currency='INR'), expires_at timestamptz NOT NULL, checkout_started_at timestamptz,
 confirmed_at timestamptz, expired_at timestamptz, released_at timestamptz, release_reason varchar(60), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(pool_id,performance_id,allocation_mode) REFERENCES inventory_pools(id,performance_id,allocation_mode),
 CHECK(subtotal_minor=unit_price_minor*quantity AND total_minor=subtotal_minor+fee_minor), CHECK(expires_at>created_at),
 CHECK((state='CONFIRMED')=(confirmed_at IS NOT NULL)), CHECK((state='EXPIRED')=(expired_at IS NOT NULL)),
 CHECK((state='RELEASED')=(released_at IS NOT NULL)), CHECK((state='RELEASED')=(release_reason IS NOT NULL)),
 CHECK(state NOT IN ('CHECKOUT_PENDING','CONFIRMED') OR checkout_started_at IS NOT NULL),
 CHECK(state<>'ACTIVE' OR checkout_started_at IS NULL),
 UNIQUE(id,pool_id), UNIQUE(id,pool_id,allocation_mode), UNIQUE(id,buyer_id,performance_id,pool_id)
);
CREATE UNIQUE INDEX one_live_hold ON holds(buyer_id,performance_id) WHERE state IN ('ACTIVE','CHECKOUT_PENDING');
CREATE INDEX hold_expiry ON holds(expires_at) WHERE state IN ('ACTIVE','CHECKOUT_PENDING');
CREATE INDEX ON holds(pool_id); CREATE INDEX ON holds(performance_id);
ALTER TABLE performance_seats ADD FOREIGN KEY(current_hold_id,pool_id) REFERENCES holds(id,pool_id);
CREATE TABLE hold_items (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), hold_id uuid NOT NULL, pool_id uuid NOT NULL,
 allocation_mode text NOT NULL, performance_seat_id uuid, quantity smallint NOT NULL CHECK(quantity BETWEEN 1 AND 6),
 section_label_snapshot varchar(80) NOT NULL, tier_label_snapshot varchar(80) NOT NULL, row_label_snapshot varchar(20), seat_label_snapshot varchar(20),
 FOREIGN KEY(hold_id,pool_id,allocation_mode) REFERENCES holds(id,pool_id,allocation_mode), FOREIGN KEY(performance_seat_id,pool_id) REFERENCES performance_seats(id,pool_id),
 CHECK((allocation_mode='SEATED' AND performance_seat_id IS NOT NULL AND row_label_snapshot IS NOT NULL AND seat_label_snapshot IS NOT NULL AND quantity=1)
 OR (allocation_mode='STANDING' AND performance_seat_id IS NULL AND row_label_snapshot IS NULL AND seat_label_snapshot IS NULL)),
 UNIQUE(hold_id,performance_seat_id), UNIQUE(id,hold_id)
);
CREATE UNIQUE INDEX one_standing_item ON hold_items(hold_id) WHERE performance_seat_id IS NULL;
CREATE INDEX ON hold_items(pool_id); CREATE INDEX ON hold_items(performance_seat_id);
CREATE TABLE bookings (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), booking_reference varchar(32) NOT NULL UNIQUE,
 hold_id uuid NOT NULL UNIQUE, buyer_id uuid NOT NULL, performance_id uuid NOT NULL, pool_id uuid NOT NULL,
 status text NOT NULL CHECK(status IN ('PENDING','CONFIRMED','FAILED','EXPIRED')), quantity smallint NOT NULL CHECK(quantity BETWEEN 1 AND 6),
 unit_price_minor bigint NOT NULL CHECK(unit_price_minor BETWEEN 0 AND 1000000000), subtotal_minor bigint NOT NULL,
 fee_minor bigint NOT NULL DEFAULT 0 CHECK(fee_minor=0), total_minor bigint NOT NULL, currency char(3) NOT NULL CHECK(currency='INR'),
 contact_name varchar(120) NOT NULL CHECK(length(trim(contact_name))>0), contact_email varchar(254) NOT NULL,
 contact_phone_e164 varchar(16) CHECK(contact_phone_e164 ~ '^\+[1-9][0-9]{1,14}$'), contact_profile_version integer NOT NULL CHECK(contact_profile_version>0),
 performance_snapshot jsonb NOT NULL, confirmed_at timestamptz, failed_at timestamptz, expired_at timestamptz, failure_reason varchar(60),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), FOREIGN KEY(hold_id,buyer_id,performance_id,pool_id) REFERENCES holds(id,buyer_id,performance_id,pool_id),
 CHECK(subtotal_minor=unit_price_minor*quantity AND total_minor=subtotal_minor+fee_minor),
 CHECK((status='CONFIRMED')=(confirmed_at IS NOT NULL)), CHECK((status='FAILED')=(failed_at IS NOT NULL)),
 CHECK((status='EXPIRED')=(expired_at IS NOT NULL)), CHECK((status='FAILED')=(failure_reason IS NOT NULL)), UNIQUE(id,hold_id)
);
CREATE INDEX ON bookings(buyer_id,created_at DESC,id DESC); CREATE INDEX ON bookings(performance_id); CREATE INDEX ON bookings(pool_id);
CREATE TABLE booking_items (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), booking_id uuid NOT NULL, hold_id uuid NOT NULL,
 hold_item_id uuid NOT NULL UNIQUE, quantity smallint NOT NULL CHECK(quantity BETWEEN 1 AND 6),
 unit_price_minor bigint NOT NULL CHECK(unit_price_minor BETWEEN 0 AND 1000000000), line_total_minor bigint NOT NULL,
 section_label varchar(80) NOT NULL, tier_label varchar(80) NOT NULL, row_label varchar(20), seat_label varchar(20),
 FOREIGN KEY(booking_id,hold_id) REFERENCES bookings(id,hold_id), FOREIGN KEY(hold_item_id,hold_id) REFERENCES hold_items(id,hold_id),
 CHECK(line_total_minor=unit_price_minor*quantity)
);
CREATE INDEX ON booking_items(booking_id); CREATE INDEX ON booking_items(hold_id);
CREATE TABLE payment_attempts (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), hold_id uuid NOT NULL UNIQUE, booking_id uuid NOT NULL UNIQUE,
 provider text NOT NULL CHECK(provider='SIMULATOR'), provider_reference varchar(100) NOT NULL UNIQUE,
 status text NOT NULL CHECK(status IN ('PENDING','SUCCEEDED','FAILED')), amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 0 AND 6000000000),
 currency char(3) NOT NULL CHECK(currency='INR'), started_at timestamptz NOT NULL, succeeded_at timestamptz, failed_at timestamptz,
 failure_code varchar(60), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), FOREIGN KEY(booking_id,hold_id) REFERENCES bookings(id,hold_id),
 CHECK((status='SUCCEEDED')=(succeeded_at IS NOT NULL)), CHECK((status='FAILED')=(failed_at IS NOT NULL)), CHECK((status='FAILED')=(failure_code IS NOT NULL))
);
CREATE INDEX pending_attempts ON payment_attempts(started_at) WHERE status='PENDING';
CREATE TABLE simulator_outcomes (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), attempt_id uuid NOT NULL UNIQUE REFERENCES payment_attempts,
 provider_event_id varchar(120) NOT NULL UNIQUE, scenario_code varchar(60) NOT NULL, outcome text NOT NULL CHECK(outcome IN ('SUCCEEDED','FAILED')),
 amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 0 AND 6000000000), currency char(3) NOT NULL CHECK(currency='INR'),
 due_at timestamptz NOT NULL, first_delivered_at timestamptz, delivery_attempts integer NOT NULL DEFAULT 0 CHECK(delivery_attempts>=0),
 last_delivery_error_code varchar(60), updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX due_outcomes ON simulator_outcomes(due_at) WHERE first_delivered_at IS NULL;
CREATE TABLE payment_events (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), provider text NOT NULL CHECK(provider='SIMULATOR'),
 event_id varchar(120) NOT NULL, claimed_attempt_reference varchar(120) NOT NULL, resolved_attempt_id uuid REFERENCES payment_attempts,
 payload_hash char(64) NOT NULL CHECK(payload_hash ~ '^[0-9a-f]{64}$'), outcome text NOT NULL CHECK(outcome IN ('SUCCEEDED','FAILED')),
 amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 0 AND 6000000000), currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 processing_state text NOT NULL CHECK(processing_state IN ('PENDING','PROCESSED','QUARANTINED')), received_at timestamptz NOT NULL,
 processed_at timestamptz, quarantined_at timestamptz, reason_code varchar(60), processing_attempts integer NOT NULL DEFAULT 0 CHECK(processing_attempts>=0),
 last_error_code varchar(60), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(provider,event_id),
 CHECK(processing_state='QUARANTINED' OR resolved_attempt_id IS NOT NULL), CHECK((processing_state='PROCESSED')=(processed_at IS NOT NULL)),
 CHECK((processing_state='QUARANTINED')=(quarantined_at IS NOT NULL)), CHECK((processing_state='QUARANTINED')=(reason_code IS NOT NULL))
);
CREATE INDEX pending_events ON payment_events(received_at) WHERE processing_state='PENDING'; CREATE INDEX ON payment_events(resolved_attempt_id);
CREATE TABLE payment_event_conflicts (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), original_event_id uuid NOT NULL REFERENCES payment_events,
 observed_payload_hash char(64) NOT NULL CHECK(observed_payload_hash ~ '^[0-9a-f]{64}$'), observed_attempt_reference varchar(120) NOT NULL,
 observed_outcome text NOT NULL CHECK(observed_outcome IN ('SUCCEEDED','FAILED')), observed_amount_minor bigint NOT NULL CHECK(observed_amount_minor BETWEEN 0 AND 6000000000),
 observed_currency char(3) NOT NULL CHECK(observed_currency ~ '^[A-Z]{3}$'), reason_code varchar(60) NOT NULL, UNIQUE(original_event_id,observed_payload_hash)
);
CREATE TABLE compensations (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), attempt_id uuid NOT NULL UNIQUE REFERENCES payment_attempts,
 state text NOT NULL CHECK(state IN ('REQUIRED','COMPLETED')), reason_code varchar(60) NOT NULL, amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 0 AND 6000000000),
 currency char(3) NOT NULL CHECK(currency='INR'), simulator_reference varchar(120) NOT NULL UNIQUE, completed_at timestamptz,
 processing_attempts integer NOT NULL DEFAULT 0 CHECK(processing_attempts>=0), last_error_code varchar(60), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((state='COMPLETED')=(completed_at IS NOT NULL))
);
CREATE INDEX required_compensations ON compensations(created_at) WHERE state='REQUIRED';
CREATE TABLE idempotency_records (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), buyer_id uuid NOT NULL REFERENCES users,
 operation text NOT NULL CHECK(operation IN ('CREATE_HOLD','CHECKOUT','RELEASE_HOLD')), key varchar(128) NOT NULL CHECK(length(key) BETWEEN 16 AND 128 AND key ~ '^[ -~]+$'),
 request_fingerprint char(64) NOT NULL CHECK(request_fingerprint ~ '^[0-9a-f]{64}$'), response_status smallint, response_body jsonb, completed_at timestamptz,
 UNIQUE(buyer_id,operation,key), CHECK((response_status IS NULL AND response_body IS NULL AND completed_at IS NULL) OR
 (response_status BETWEEN 200 AND 499 AND response_body IS NOT NULL AND completed_at IS NOT NULL))
);
CREATE TABLE transition_history (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 target_kind text NOT NULL CHECK(target_kind IN ('HOLD','BOOKING','PAYMENT_ATTEMPT','COMPENSATION','PAYMENT_EVENT')),
 hold_id uuid REFERENCES holds, booking_id uuid REFERENCES bookings, payment_attempt_id uuid REFERENCES payment_attempts,
 compensation_id uuid REFERENCES compensations, payment_event_id uuid REFERENCES payment_events,
 actor_kind text NOT NULL CHECK(actor_kind IN ('USER','WORKER','SIMULATOR')), actor_user_id uuid REFERENCES users,
 from_state varchar(40), to_state varchar(40) NOT NULL, reason_code varchar(60) NOT NULL, request_id uuid, source_payment_event_id uuid REFERENCES payment_events,
 CHECK(num_nonnulls(hold_id,booking_id,payment_attempt_id,compensation_id,payment_event_id)=1),
 CHECK(CASE target_kind WHEN 'HOLD' THEN hold_id IS NOT NULL WHEN 'BOOKING' THEN booking_id IS NOT NULL
 WHEN 'PAYMENT_ATTEMPT' THEN payment_attempt_id IS NOT NULL WHEN 'COMPENSATION' THEN compensation_id IS NOT NULL WHEN 'PAYMENT_EVENT' THEN payment_event_id IS NOT NULL END),
 CHECK((actor_kind='USER')=(actor_user_id IS NOT NULL))
);
CREATE INDEX ON transition_history(hold_id,created_at,id) WHERE hold_id IS NOT NULL;
CREATE INDEX ON transition_history(booking_id,created_at,id) WHERE booking_id IS NOT NULL;
CREATE INDEX ON transition_history(payment_attempt_id,created_at,id) WHERE payment_attempt_id IS NOT NULL;
CREATE INDEX ON transition_history(compensation_id,created_at,id) WHERE compensation_id IS NOT NULL;
CREATE INDEX ON transition_history(payment_event_id,created_at,id) WHERE payment_event_id IS NOT NULL;
CREATE INDEX ON transition_history(actor_user_id); CREATE INDEX ON transition_history(source_payment_event_id);

-- Down Migration
-- Deliberately irreversible: transactional history must not be silently dropped.
SELECT 1/0;
