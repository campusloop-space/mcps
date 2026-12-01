-- CampusLoop MCPs. Everything lives in its own schema so it never touches
-- the tables of any other app that shares the database.
CREATE SCHEMA IF NOT EXISTS mcps;

CREATE TABLE IF NOT EXISTS mcps.users (
  id            text PRIMARY KEY,
  email         text NOT NULL UNIQUE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz,
  note          text
);

-- One-time sign-in links. Only the SHA-256 of the token is stored.
CREATE TABLE IF NOT EXISTS mcps.login_tokens (
  token_hash  text PRIMARY KEY,
  email       text NOT NULL,
  next_path   text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);
CREATE INDEX IF NOT EXISTS login_tokens_email_idx ON mcps.login_tokens (email, created_at);

CREATE TABLE IF NOT EXISTS mcps.sessions (
  id_hash     text PRIMARY KEY,
  user_id     text NOT NULL REFERENCES mcps.users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON mcps.sessions (user_id);

CREATE TABLE IF NOT EXISTS mcps.api_keys (
  id            text PRIMARY KEY,
  user_id       text NOT NULL REFERENCES mcps.users(id) ON DELETE CASCADE,
  name          text NOT NULL,
  key_prefix    text NOT NULL,
  key_hash      text NOT NULL UNIQUE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);
CREATE INDEX IF NOT EXISTS api_keys_user_idx ON mcps.api_keys (user_id);

-- Provider credentials, AES-GCM encrypted with the Worker secret ENCRYPTION_KEY.
CREATE TABLE IF NOT EXISTS mcps.connections (
  id             text PRIMARY KEY,
  user_id        text NOT NULL REFERENCES mcps.users(id) ON DELETE CASCADE,
  provider       text NOT NULL,
  account_label  text,
  enc_creds      text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  last_used_at   timestamptz,
  UNIQUE (user_id, provider)
);
