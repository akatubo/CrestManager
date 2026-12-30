-- Migration: 0006_account_security
-- Idempotent.
--   - case-insensitive unique emails
--   - private storage for identity documents
--   - password reset tokens, login attempt counters, session table

BEGIN;

-- Two accounts whose emails differ only by case need a person to decide which
-- one to keep, so stop with a clear message instead of guessing.
DO $$
DECLARE clashes INTEGER;
BEGIN
  SELECT COUNT(*) INTO clashes FROM (
    SELECT 1 FROM users GROUP BY lower(trim(email)) HAVING COUNT(*) > 1
  ) d;
  IF clashes > 0 THEN
    RAISE EXCEPTION '% email address(es) are used by more than one account (differing only by case or spaces). Find them with: SELECT lower(trim(email)), array_agg(id) FROM users GROUP BY 1 HAVING COUNT(*) > 1;', clashes;
  END IF;
END $$;

UPDATE users SET email = lower(trim(email)) WHERE email <> lower(trim(email));
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_uniq ON users (lower(email));

CREATE TABLE IF NOT EXISTS kyc_documents (
  user_id VARCHAR PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  content_type TEXT NOT NULL,
  data BYTEA NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token_hash VARCHAR PRIMARY KEY,
  user_id VARCHAR NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS password_reset_tokens_user_idx ON password_reset_tokens (user_id);

CREATE TABLE IF NOT EXISTS auth_throttle (
  key VARCHAR PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at TIMESTAMPTZ NOT NULL
);

-- Same shape connect-pg-simple would create on first use.
CREATE TABLE IF NOT EXISTS session (
  sid VARCHAR NOT NULL COLLATE "default" PRIMARY KEY,
  sess JSON NOT NULL,
  expire TIMESTAMP(6) NOT NULL
);
CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON session (expire);

COMMIT;
