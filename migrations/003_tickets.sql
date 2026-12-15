CREATE TABLE tickets (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  event_id text NOT NULL REFERENCES events(id),
  user_id text REFERENCES users(id),
  buyer_email text NOT NULL,
  code text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
  checked_in boolean NOT NULL DEFAULT false,
  price_cents integer NOT NULL CHECK (price_cents > 0),
  card_last4 text NOT NULL,
  gateway_outcome text NOT NULL CHECK (gateway_outcome IN ('approve', 'decline')),
  gateway_resolve_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tickets_event_status_idx ON tickets (event_id, status);
CREATE INDEX tickets_user_idx ON tickets (user_id);
CREATE INDEX tickets_pending_due_idx ON tickets (gateway_resolve_at) WHERE status = 'pending';
