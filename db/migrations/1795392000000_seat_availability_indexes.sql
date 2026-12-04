-- Forward migration: covering and partial indexes for seat availability and concierge lookups.
-- Addresses the M4 read-path full-scan bottleneck on performance_seats without changing booking rules.
CREATE INDEX IF NOT EXISTS performance_seats_pool_availability_idx
  ON performance_seats (pool_id, id) INCLUDE (state);

CREATE INDEX IF NOT EXISTS performance_seats_pool_available_order_idx
  ON performance_seats (pool_id, display_order, id)
  WHERE state = 'AVAILABLE';
