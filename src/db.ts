import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { decryptJson, encryptJson, randomToken, sha256Hex } from "./lib/crypto";
import type { Env } from "./env";

type Sql = NeonQueryFunction<false, false>;

const clients = new Map<string, Sql>();

export function db(env: Env): Sql {
  let sql = clients.get(env.DATABASE_URL);
  if (!sql) {
    sql = neon(env.DATABASE_URL);
    clients.set(env.DATABASE_URL, sql);
  }
  return sql;
}

export interface User {
  id: string;
  email: string;
}

export interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  created_at: string;
  last_used_at: string | null;
}

export interface ConnectionRow {
  provider: string;
  account_label: string | null;
  updated_at: string;
  last_used_at: string | null;
}

const newId = () => randomToken(12);

// ── Users & sessions ─────────────────────────────────────────────────────

export async function upsertUser(env: Env, email: string): Promise<User> {
  const sql = db(env);
  const rows = (await sql`
    INSERT INTO mcps.users (id, email, last_login_at) VALUES (${newId()}, ${email}, now())
    ON CONFLICT (email) DO UPDATE SET last_login_at = now()
    RETURNING id, email`) as User[];
  return rows[0];
}

export async function getUser(env: Env, id: string): Promise<User | null> {
  const rows = (await db(env)`SELECT id, email FROM mcps.users WHERE id = ${id}`) as User[];
  return rows[0] ?? null;
}

export async function createLoginToken(env: Env, email: string, nextPath: string | null): Promise<string | null> {
  const sql = db(env);
  const recent = (await sql`
    SELECT count(*)::int AS n FROM mcps.login_tokens
    WHERE email = ${email} AND created_at > now() - interval '1 hour'`) as { n: number }[];
  if ((recent[0]?.n ?? 0) >= 5) return null;
  const token = randomToken(32);
  await sql`
    INSERT INTO mcps.login_tokens (token_hash, email, next_path, expires_at)
    VALUES (${await sha256Hex(token)}, ${email}, ${nextPath}, now() + interval '20 minutes')`;
  return token;
}

export async function consumeLoginToken(env: Env, token: string): Promise<{ email: string; next_path: string | null } | null> {
  const rows = (await db(env)`
    UPDATE mcps.login_tokens SET used_at = now()
    WHERE token_hash = ${await sha256Hex(token)} AND used_at IS NULL AND expires_at > now()
    RETURNING email, next_path`) as { email: string; next_path: string | null }[];
  return rows[0] ?? null;
}

export const SESSION_DAYS = 30;

export async function createSession(env: Env, userId: string): Promise<string> {
  const token = randomToken(32);
  await db(env)`
    INSERT INTO mcps.sessions (id_hash, user_id, expires_at)
    VALUES (${await sha256Hex(token)}, ${userId}, now() + make_interval(days => ${SESSION_DAYS}))`;
  return token;
}

export async function userForSession(env: Env, token: string): Promise<User | null> {
  const rows = (await db(env)`
    SELECT u.id, u.email FROM mcps.sessions s JOIN mcps.users u ON u.id = s.user_id
    WHERE s.id_hash = ${await sha256Hex(token)} AND s.expires_at > now()`) as User[];
  return rows[0] ?? null;
}

export async function deleteSession(env: Env, token: string): Promise<void> {
  await db(env)`DELETE FROM mcps.sessions WHERE id_hash = ${await sha256Hex(token)}`;
}

// ── API keys ─────────────────────────────────────────────────────────────

export async function insertApiKey(env: Env, userId: string, name: string, key: string): Promise<void> {
  await db(env)`
    INSERT INTO mcps.api_keys (id, user_id, name, key_prefix, key_hash)
    VALUES (${newId()}, ${userId}, ${name}, ${key.slice(0, 12)}, ${await sha256Hex(key)})`;
}

export async function listApiKeys(env: Env, userId: string): Promise<ApiKeyRow[]> {
  return (await db(env)`
    SELECT id, name, key_prefix, created_at, last_used_at FROM mcps.api_keys
    WHERE user_id = ${userId} AND revoked_at IS NULL ORDER BY created_at DESC`) as ApiKeyRow[];
}

export async function revokeApiKey(env: Env, userId: string, id: string): Promise<void> {
  await db(env)`UPDATE mcps.api_keys SET revoked_at = now() WHERE id = ${id} AND user_id = ${userId}`;
}

export async function userForApiKey(env: Env, key: string): Promise<(User & { key_id: string }) | null> {
  const rows = (await db(env)`
    UPDATE mcps.api_keys k SET last_used_at = now()
    FROM mcps.users u
    WHERE k.key_hash = ${await sha256Hex(key)} AND k.revoked_at IS NULL AND u.id = k.user_id
    RETURNING u.id, u.email, k.id AS key_id`) as (User & { key_id: string })[];
  return rows[0] ?? null;
}

// ── Provider connections ─────────────────────────────────────────────────

const aad = (userId: string, provider: string) => `${userId}:${provider}`;

export async function saveConnection(
  env: Env,
  userId: string,
  provider: string,
  creds: Record<string, unknown>,
  label: string | null
): Promise<void> {
  const enc = await encryptJson(env.ENCRYPTION_KEY, creds, aad(userId, provider));
  await db(env)`
    INSERT INTO mcps.connections (id, user_id, provider, account_label, enc_creds)
    VALUES (${newId()}, ${userId}, ${provider}, ${label}, ${enc})
    ON CONFLICT (user_id, provider) DO UPDATE
      SET enc_creds = EXCLUDED.enc_creds, account_label = EXCLUDED.account_label, updated_at = now()`;
}

/** Re-encrypts credentials after a token refresh, keeping the label. */
export async function updateConnectionCreds(env: Env, userId: string, provider: string, creds: Record<string, unknown>): Promise<void> {
  const enc = await encryptJson(env.ENCRYPTION_KEY, creds, aad(userId, provider));
  await db(env)`
    UPDATE mcps.connections SET enc_creds = ${enc}, updated_at = now()
    WHERE user_id = ${userId} AND provider = ${provider}`;
}

export async function listConnections(env: Env, userId: string): Promise<ConnectionRow[]> {
  return (await db(env)`
    SELECT provider, account_label, updated_at, last_used_at FROM mcps.connections
    WHERE user_id = ${userId} ORDER BY provider`) as ConnectionRow[];
}

export async function loadConnections(
  env: Env,
  userId: string,
  provider?: string
): Promise<{ provider: string; label: string | null; creds: Record<string, unknown> }[]> {
  const sql = db(env);
  const rows = (provider
    ? await sql`SELECT provider, account_label, enc_creds FROM mcps.connections WHERE user_id = ${userId} AND provider = ${provider}`
    : await sql`SELECT provider, account_label, enc_creds FROM mcps.connections WHERE user_id = ${userId}`) as {
    provider: string;
    account_label: string | null;
    enc_creds: string;
  }[];
  const out = [];
  for (const r of rows) {
    try {
      const creds = await decryptJson<Record<string, unknown>>(env.ENCRYPTION_KEY, r.enc_creds, aad(userId, r.provider));
      out.push({ provider: r.provider, label: r.account_label, creds });
    } catch {
      // Undecryptable row (key rotated?): skip it rather than fail the whole request.
    }
  }
  return out;
}

export async function touchConnection(env: Env, userId: string, provider: string): Promise<void> {
  await db(env)`UPDATE mcps.connections SET last_used_at = now() WHERE user_id = ${userId} AND provider = ${provider}`;
}

export async function deleteConnection(env: Env, userId: string, provider: string): Promise<void> {
  await db(env)`DELETE FROM mcps.connections WHERE user_id = ${userId} AND provider = ${provider}`;
}

export async function deleteUser(env: Env, userId: string): Promise<void> {
  await db(env)`DELETE FROM mcps.users WHERE id = ${userId}`;
}
