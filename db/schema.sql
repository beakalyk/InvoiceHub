-- Application user accounts.
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Account-scoped dealer invoice register.
CREATE TABLE IF NOT EXISTS invoices (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category VARCHAR(80) NOT NULL,
  description VARCHAR(1000) NOT NULL,
  quantity NUMERIC(10,2) NOT NULL CHECK (quantity > 0),
  quote_ref VARCHAR(100),
  invoice_period CHAR(7) NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  currency CHAR(3) NOT NULL,
  fiscal_year INTEGER NOT NULL,
  quarter CHAR(2) NOT NULL CHECK (quarter IN ('Q1','Q2','Q3','Q4')),
  invoice_no VARCHAR(80) NOT NULL,
  invoice_date DATE NOT NULL,
  due_date DATE NOT NULL,
  settled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, invoice_no),
  CHECK (due_date >= invoice_date)
);
CREATE INDEX IF NOT EXISTS invoices_user_date_idx ON invoices(user_id, invoice_date DESC);

-- Single-use password reset tokens are persisted as SHA-256 digests, not raw tokens.
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS password_reset_tokens_user_idx ON password_reset_tokens(user_id);
