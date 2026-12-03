/**
 * CampusLoop MCPs: hosted MCP servers for social networks, on one Cloudflare Worker.
 *
 *   /mcp, /<provider>/mcp           MCP (Streamable HTTP), OAuth 2.1 or `Bearer mcps_...` API key
 *   /.well-known/*, /oauth/*         OAuth authorization server (DCR, CIMD, PKCE) and resource metadata
 *   /, /docs, /dashboard, /authorize Web UI: sign in, connect providers, API keys, consent
 */
import { app } from "./app";
import type { Env } from "./env";
import { oauthStack, resourceFor } from "./oauth";

/**
 * Makes MCP requests from lenient clients (Composio, some proxies) acceptable:
 * - the transport rejects anything that does not accept both JSON and SSE, so we add both;
 * - an API key may arrive as `x-api-key` instead of `Authorization: Bearer` (never in the URL: URLs get logged).
 */
function compatRequest(request: Request): Request {
  if (request.method !== "POST") return request;
  const headers = new Headers(request.headers);
  headers.set("Accept", "application/json, text/event-stream");
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (!headers.get("Authorization")) {
    const key = headers.get("x-api-key");
    if (key?.startsWith("mcps_")) headers.set("Authorization", `Bearer ${key}`);
  }
  return new Request(request, { headers });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    try {
      const stack = oauthStack(env);
      const resource = resourceFor(stack, url.pathname);
      if (resource) return await resource.fetch(compatRequest(request), env, ctx);
      if (url.pathname.startsWith("/.well-known/") || url.pathname.startsWith("/oauth/")) return await stack.as.fetch(request, env, ctx);
      return await app(request, env);
    } catch (error) {
      console.error("unhandled", url.pathname, error);
      return new Response("Something went wrong. Try again.", { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
