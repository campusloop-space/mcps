import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { listConnections, loadConnections, touchConnection, updateConnectionCreds } from "./db";
import type { AuthProps, Env } from "./env";
import { getProvider, PROVIDERS } from "./providers";
import type { Creds, Provider, ToolContext, ToolDef } from "./providers/types";

export const VERSION = "0.1.0";

/** Paths served as MCP endpoints: /mcp (all providers) and /<provider>/mcp. */
export function mcpScope(pathname: string): { scope: string | null } | null {
  const p = pathname.replace(/\/+$/, "");
  if (p === "/mcp") return { scope: null };
  const m = p.match(/^\/([a-z0-9-]+)\/mcp$/);
  if (m && getProvider(m[1])) return { scope: m[1] };
  return null;
}

function text(result: unknown) {
  return { content: [{ type: "text" as const, text: typeof result === "string" ? result : JSON.stringify(result, null, 2) ?? "null" }] };
}

function errorResult(error: unknown) {
  return { isError: true, content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }] };
}

/** Registers one provider's tools on a server. `creds` null means "not connected yet". */
export function registerProviderTools(
  server: McpServer,
  provider: Provider<any>,
  opts: { prefix: boolean; creds: Creds | null; save: (c: Creds) => Promise<void>; onUse?: () => void; publicUrl: string; fetchImpl?: typeof fetch }
): number {
  for (const t of provider.tools as ToolDef[]) {
    const name = opts.prefix ? `${provider.id}_${t.name}` : t.name;
    server.registerTool(
      name,
      {
        title: `${provider.name}: ${t.name.replace(/_/g, " ")}`,
        description: opts.prefix ? `[${provider.name}] ${t.description}` : t.description,
        inputSchema: t.input,
        annotations: { readOnlyHint: Boolean(t.readOnly), destructiveHint: Boolean(t.destructive), openWorldHint: true },
      },
      (async (args: Record<string, unknown>) => {
        if (!opts.creds) {
          return errorResult(`${provider.name} is not connected. Add your credentials at ${opts.publicUrl}/dashboard#${provider.id} and try again.`);
        }
        const ctx: ToolContext = {
          creds: { ...opts.creds },
          save: async (next) => {
            opts.creds = next;
            await opts.save(next);
          },
          fetch: opts.fetchImpl ?? ((input, init) => fetch(input, init)),
        };
        try {
          opts.onUse?.();
          return text(await t.run(args ?? {}, ctx));
        } catch (error) {
          return errorResult(error);
        }
      }) as never
    );
  }
  return provider.tools.length;
}

export async function buildServer(env: Env, auth: AuthProps, scope: string | null, waitUntil: (p: Promise<unknown>) => void): Promise<McpServer> {
  const server = new McpServer(
    { name: scope ? `campusloop-mcps-${scope}` : "campusloop-mcps", version: VERSION },
    {
      instructions: scope
        ? `Tools for the user's ${getProvider(scope)?.name} account, connected at ${env.PUBLIC_URL}.`
        : `Tools for the social accounts this user connected at ${env.PUBLIC_URL}. Tool names start with the provider (bluesky_, reddit_, threads_, x_ ...). Call hub_status to see what is connected.`,
    }
  );
  const conns = await loadConnections(env, auth.userId, scope ?? undefined);
  const byProvider = new Map(conns.map((c) => [c.provider, c]));
  // Always list every provider's tools. Clients such as Composio snapshot tools/list once at connect
  // time, so hiding unconnected providers left them with no tools. Unconnected tools return a
  // "connect at the dashboard" error when called.
  const providers = scope ? [getProvider(scope)!] : PROVIDERS;

  for (const p of providers) {
    const conn = byProvider.get(p.id);
    let touched = false;
    registerProviderTools(server, p, {
      prefix: !scope,
      creds: conn?.creds ?? null,
      publicUrl: env.PUBLIC_URL,
      save: async (next) => {
        const pending = updateConnectionCreds(env, auth.userId, p.id, next);
        waitUntil(pending);
        await pending;
      },
      onUse: () => {
        if (touched) return;
        touched = true;
        waitUntil(touchConnection(env, auth.userId, p.id).catch(() => undefined));
      },
    });
  }

  if (!scope) {
    server.registerTool(
      "hub_status",
      {
        title: "CampusLoop MCPs: status",
        description: "Which providers this account has connected, and where to connect more.",
        inputSchema: { verbose: z.boolean().optional() },
        annotations: { readOnlyHint: true },
      },
      async () => {
        const rows = await listConnections(env, auth.userId);
        return text({
          account: auth.email,
          connected: rows.map((r) => ({ provider: r.provider, account: r.account_label })),
          available: PROVIDERS.map((p) => p.id),
          dashboard: `${env.PUBLIC_URL}/dashboard`,
        });
      }
    );
  }
  return server;
}

export async function handleMcp(request: Request, env: Env, ctx: ExecutionContext, auth: AuthProps, scope: string | null): Promise<Response> {
  if (request.method === "GET" || request.method === "DELETE") {
    // Stateless server: no standalone SSE stream and no sessions to delete.
    return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed. POST JSON-RPC to this endpoint." }, id: null }), {
      status: 405,
      headers: { Allow: "POST", "Content-Type": "application/json" },
    });
  }
  const server = await buildServer(env, auth, scope, (p) => ctx.waitUntil(p));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
}
