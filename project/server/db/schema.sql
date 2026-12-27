CREATE TABLE IF NOT EXISTS tickets (
  id serial PRIMARY KEY,
  subject text NOT NULL,
  body text NOT NULL,
  customer text NOT NULL,
  category text,
  route text,
  status text NOT NULL DEFAULT 'new',
  priority text NOT NULL DEFAULT 'normal',
  confidence numeric,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS proposals (
  id serial PRIMARY KEY,
  ticket_id integer NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  category text NOT NULL,
  priority text NOT NULL,
  status text NOT NULL,
  route text NOT NULL,
  confidence numeric,
  reply_draft text NOT NULL,
  decision_provider text NOT NULL,
  reply_provider text NOT NULL,
  origin text NOT NULL CHECK (origin IN ('ai', 'manual')),
  proposal_status text NOT NULL DEFAULT 'pending' CHECK (proposal_status IN ('pending', 'confirmed', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);

CREATE TABLE IF NOT EXISTS audit_log (
  id serial PRIMARY KEY,
  ticket_id integer REFERENCES tickets(id) ON DELETE SET NULL,
  proposal_id integer REFERENCES proposals(id) ON DELETE SET NULL,
  action text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
