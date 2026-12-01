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

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    try {
      const stack = oauthStack(env);
      const resource = resourceFor(stack, url.pathname);
      if (resource) return await resource.fetch(request, env, ctx);
      if (url.pathname.startsWith("/.well-known/") || url.pathname.startsWith("/oauth/")) return await stack.as.fetch(request, env, ctx);
      return await app(request, env);
    } catch (error) {
      console.error("unhandled", url.pathname, error);
      return new Response("Something went wrong. Try again.", { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
