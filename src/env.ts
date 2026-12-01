export interface Env {
  /** Neon Postgres connection string. Tables live in the `mcps` schema. */
  DATABASE_URL: string;
  /** 32 random bytes, base64. Encrypts provider credentials (AES-GCM). */
  ENCRYPTION_KEY: string;
  /** Cloudflare account + token for the Email Sending REST API (magic links). */
  CLOUDFLARE_ACCOUNT_ID?: string;
  EMAIL_API_TOKEN?: string;
  EMAIL_FROM?: string;
  /** Public origin, e.g. https://mcps.campusloop.space */
  PUBLIC_URL: string;
  OAUTH_KV: KVNamespace;
}

/** Props attached to every authenticated MCP request (OAuth grant or API key). */
export interface AuthProps {
  userId: string;
  email: string;
  via: "oauth" | "api_key";
  [key: string]: unknown;
}
