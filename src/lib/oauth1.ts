/**
 * OAuth 1.0a request signing (HMAC-SHA1) with WebCrypto, as used by the X API.
 * https://developer.x.com/en/docs/authentication/oauth-1-0a/creating-a-signature
 */
import { toB64 } from "./crypto";

export interface OAuth1Keys {
  consumerKey: string;
  consumerSecret: string;
  token: string;
  tokenSecret: string;
}

/** RFC 3986 percent-encoding (stricter than encodeURIComponent). */
export function pct(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function signatureBaseString(method: string, url: string, params: [string, string][]): string {
  const u = new URL(url);
  const base = `${u.protocol}//${u.host}${u.pathname}`;
  const all: [string, string][] = [...params];
  for (const [k, v] of u.searchParams) all.push([k, v]);
  const encoded = all.map(([k, v]) => [pct(k), pct(v)] as const).sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1));
  const paramString = encoded.map(([k, v]) => `${k}=${v}`).join("&");
  return `${method.toUpperCase()}&${pct(base)}&${pct(paramString)}`;
}

export async function hmacSha1B64(key: string, data: string): Promise<string> {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  return toB64(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}

/**
 * Builds the Authorization header. `formParams` are x-www-form-urlencoded body
 * params (they are signed); JSON bodies are not part of the signature.
 */
export async function oauth1Header(
  keys: OAuth1Keys,
  method: string,
  url: string,
  formParams: Record<string, string> = {},
  fixed?: { nonce: string; timestamp: string }
): Promise<string> {
  const oauth: Record<string, string> = {
    oauth_consumer_key: keys.consumerKey,
    oauth_nonce: fixed?.nonce ?? crypto.randomUUID().replace(/-/g, ""),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: fixed?.timestamp ?? String(Math.floor(Date.now() / 1000)),
    oauth_token: keys.token,
    oauth_version: "1.0",
  };
  const base = signatureBaseString(method, url, [...Object.entries(oauth), ...Object.entries(formParams)]);
  const signingKey = `${pct(keys.consumerSecret)}&${pct(keys.tokenSecret)}`;
  oauth.oauth_signature = await hmacSha1B64(signingKey, base);
  return (
    "OAuth " +
    Object.keys(oauth)
      .sort()
      .map((k) => `${pct(k)}="${pct(oauth[k])}"`)
      .join(", ")
  );
}
