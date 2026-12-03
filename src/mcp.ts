import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { listConnections, loadConnections, touchConnection, updateConnectionCreds } from "./db";
import type { AuthProps, Env } from "./env";
import { getProvider, PROVIDERS } from "./providers";
import { buildCatalog, type CatalogEntry, parseArgs, searchCatalog, toolJsonSchema } from "./catalog";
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

type Runner = (tool: ToolDef, args: Record<string, unknown>) => Promise<ReturnType<typeof text> | ReturnType<typeof errorResult>>;

/** Runs a provider's tools with the user's stored credentials (or a "connect first" error). */
export function makeRunner(
  provider: Provider<any>,
  opts: { creds: Creds | null; save: (c: Creds) => Promise<void>; onUse?: () => void; publicUrl: string; fetchImpl?: typeof fetch }
): Runner {
  return async (tool, args) => {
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
      return text(await tool.run(args ?? {}, ctx));
    } catch (error) {
      return errorResult(error);
    }
  };
}

/** Registers one provider's tools on a server. `creds` null means "not connected yet". */
export function registerProviderTools(
  server: McpServer,
  provider: Provider<any>,
  opts: {
    prefix: boolean;
    creds: Creds | null;
    save: (c: Creds) => Promise<void>;
    onUse?: () => void;
    publicUrl: string;
    fetchImpl?: typeof fetch;
    readOnlyOnly?: boolean;
  }
): number {
  const run = makeRunner(provider, opts);
  let count = 0;
  for (const t of provider.tools as ToolDef[]) {
    if (opts.readOnlyOnly && !t.readOnly) continue;
    count++;
    const name = opts.prefix ? `${provider.id}_${t.name}` : t.name;
    server.registerTool(
      name,
      {
        title: `${provider.name}: ${t.name.replace(/_/g, " ")}`,
        description: opts.prefix ? `[${provider.name}] ${t.description}` : t.description,
        inputSchema: t.input,
        annotations: { readOnlyHint: Boolean(t.readOnly), destructiveHint: Boolean(t.destructive), openWorldHint: true },
      },
      ((args: Record<string, unknown>) => run(t, args)) as never
    );
  }
  return count;
}

export type McpMode = "router" | "full";

export interface McpOptions {
  /** router: a fixed set of meta-tools (default for /mcp). full: every tool listed (default for /<provider>/mcp). */
  mode: McpMode;
  /** Limit /mcp to these provider ids. Empty means all. */
  networks: string[];
  /** Hide (full) or refuse (router) tools that change anything. */
  readOnly: boolean;
}

/** Reads ?mode=, ?networks= and ?readonly= from the endpoint URL. */
export function parseMcpOptions(url: URL, scope: string | null): McpOptions {
  const modeParam = url.searchParams.get("mode");
  const mode: McpMode = modeParam === "full" || modeParam === "router" ? modeParam : scope ? "full" : "router";
  const networks = (url.searchParams.get("networks") ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((id) => id && getProvider(id));
  const ro = url.searchParams.get("readonly");
  return { mode, networks, readOnly: ro === "1" || ro === "true" };
}

export async function buildServer(
  env: Env,
  auth: AuthProps,
  scope: string | null,
  waitUntil: (p: Promise<unknown>) => void,
  options: McpOptions = { mode: scope ? "full" : "router", networks: [], readOnly: false }
): Promise<McpServer> {
  const providers = scope
    ? [getProvider(scope)!]
    : options.networks.length
      ? PROVIDERS.filter((p) => options.networks.includes(p.id))
      : PROVIDERS;
  const router = options.mode === "router";
  const label = scope ? getProvider(scope)?.name : "social";

  const server = new McpServer(
    { name: scope ? `campusloop-mcps-${scope}` : "campusloop-mcps", version: VERSION },
    {
      instructions: router
        ? `Tools for the user's ${label} accounts connected at ${env.PUBLIC_URL}. Networks: ${providers.map((p) => p.id).join(", ")}. ` +
          "Workflow: search_tools with what you want to do, get_tool_schema for the tool you picked, then run_read_tool (read-only tools) or run_tool (anything that posts, edits or deletes). hub_status shows what is connected."
        : scope
          ? `Tools for the user's ${label} account, connected at ${env.PUBLIC_URL}.`
          : `Tools for the social accounts this user connected at ${env.PUBLIC_URL}. Tool names start with the provider (bluesky_, reddit_, threads_, x_ ...). Call hub_status to see what is connected.`,
    }
  );
  const conns = await loadConnections(env, auth.userId, scope ?? undefined);
  const byProvider = new Map(conns.map((c) => [c.provider, c]));

  const runners = new Map<string, Runner>();
  for (const p of providers) {
    const conn = byProvider.get(p.id);
    let touched = false;
    const runnerOpts = {
      creds: conn?.creds ?? null,
      publicUrl: env.PUBLIC_URL,
      save: async (next: Creds) => {
        const pending = updateConnectionCreds(env, auth.userId, p.id, next);
        waitUntil(pending);
        await pending;
      },
      onUse: () => {
        if (touched) return;
        touched = true;
        waitUntil(touchConnection(env, auth.userId, p.id).catch(() => undefined));
      },
    };
    if (router) runners.set(p.id, makeRunner(p, runnerOpts));
    // Full mode lists every provider's tools. Router mode registers them too, but hides them from
    // tools/list (see hideFromList below): clients such as Composio snapshot tools/list once at
    // connect time and keep calling tools by name, so those names must keep working.
    // Unconnected tools return a "connect at the dashboard" error when called.
    registerProviderTools(server, p, { ...runnerOpts, prefix: !scope, readOnlyOnly: options.readOnly });
  }

  if (router) registerRouterTools(server, providers, runners, byProvider, options, env.PUBLIC_URL);

  if (!scope || router) {
    server.registerTool(
      "hub_status",
      {
        title: "CampusLoop MCPs: status",
        description: "Which networks this account has connected, how many tools each has, and where to connect more.",
        inputSchema: { verbose: z.boolean().optional() },
        annotations: { readOnlyHint: true },
      },
      async () => {
        const rows = await listConnections(env, auth.userId);
        const connected = new Set(rows.map((r) => r.provider));
        return text({
          account: auth.email,
          connected: rows.map((r) => ({ provider: r.provider, account: r.account_label })),
          networks: providers.map((p) => ({ id: p.id, name: p.name, tools: p.tools.length, connected: connected.has(p.id) })),
          dashboard: `${env.PUBLIC_URL}/dashboard`,
        });
      }
    );
  }
  if (router) listOnly(server, new Set(["search_tools", "get_tool_schema", "run_read_tool", "run_tool", "hub_status"]));
  return server;
}

/**
 * Router mode: tools/list returns only the meta-tools, while every catalog tool stays callable
 * by name. Wraps the SDK's own tools/list handler so schemas and annotations stay identical.
 */
export function listOnly(server: McpServer, visible: Set<string>) {
  const proto = server.server as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<any>> };
  const original = proto._requestHandlers.get("tools/list");
  if (!original) return;
  proto._requestHandlers.set("tools/list", async (req, extra) => {
    const res = await original(req, extra);
    return { ...res, tools: (res.tools as { name: string }[]).filter((t) => visible.has(t.name)) };
  });
}

/** The fixed meta-tools of router mode. Their count never grows with the catalog. */
export function registerRouterTools(
  server: McpServer,
  providers: Provider<any>[],
  runners: Map<string, Runner>,
  connected: Map<string, unknown>,
  options: McpOptions,
  publicUrl: string
) {
  const catalog = buildCatalog(providers);
  const byName = new Map(catalog.map((e) => [e.name, e]));
  const ids = providers.map((p) => p.id);
  const network = z.string().optional().describe(`Only this network: ${ids.join(", ")}`);

  const find = (name: string) => {
    const entry = byName.get(name) ?? byName.get(name.replace(/^([a-z0-9]+)[.:/]/, "$1_"));
    if (!entry) throw new Error(`Unknown tool "${name}". Use search_tools to find the exact name.`);
    return entry;
  };

  server.registerTool(
    "search_tools",
    {
      title: "Search tools",
      description:
        "Find tools by what you want to do, e.g. 'post on bluesky', 'reddit comments on a thread', 'reply to a threads post'. Returns tool names, what they do, whether they are read-only, and whether the network is connected.",
      inputSchema: {
        query: z.string().describe("What you want to do, in plain words. Empty lists tools."),
        network,
        readOnly: z.boolean().optional().describe("true: only read-only tools; false: only tools that change something"),
        limit: z.number().int().min(1).max(50).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ query, network: net, readOnly, limit }: { query: string; network?: string; readOnly?: boolean; limit?: number }) => {
      const hits = searchCatalog(catalog, query, { provider: net, readOnly: options.readOnly ? true : readOnly, limit: limit ?? 12 });
      return text({
        tools: hits.map((e) => ({
          name: e.name,
          network: e.provider,
          description: e.tool.description,
          readOnly: e.readOnly,
          destructive: e.destructive,
          connected: connected.has(e.provider),
          runWith: e.readOnly ? "run_read_tool" : "run_tool",
        })),
        next: hits.length ? "Call get_tool_schema with the names you want, then run them." : "No match. Try other words or set network.",
      });
    }
  );

  server.registerTool(
    "get_tool_schema",
    {
      title: "Get tool schema",
      description: "JSON Schema of the arguments for one or more tools found with search_tools.",
      inputSchema: { names: z.array(z.string()).min(1).max(10) },
      annotations: { readOnlyHint: true },
    },
    async ({ names }: { names: string[] }) => {
      try {
        return text(
          names.map((n) => {
            const e = find(n);
            return { name: e.name, description: e.tool.description, readOnly: e.readOnly, destructive: e.destructive, input: toolJsonSchema(e) };
          })
        );
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  const runShape = {
    name: z.string().describe("Tool name from search_tools, e.g. bluesky_search_posts"),
    arguments: z.record(z.string(), z.unknown()).optional().describe("Arguments matching get_tool_schema"),
  };
  const runWith = async (name: string, args: unknown, mustBeReadOnly: boolean) => {
    let entry: CatalogEntry;
    try {
      entry = find(name);
    } catch (error) {
      return errorResult(error);
    }
    if (mustBeReadOnly && !entry.readOnly) {
      return errorResult(`${entry.name} changes data. Call it with run_tool so the user can approve it.`);
    }
    if (options.readOnly && !entry.readOnly) {
      return errorResult(`This endpoint is read-only (?readonly=1). ${entry.name} is not allowed here.`);
    }
    const parsed = parseArgs(entry, args);
    if (!parsed.ok) return errorResult(parsed.error);
    const run = runners.get(entry.provider);
    if (!run) return errorResult(`${entry.providerName} is not available on this endpoint. Connect it at ${publicUrl}/dashboard.`);
    return run(entry.tool, parsed.value);
  };

  server.registerTool(
    "run_read_tool",
    {
      title: "Run a read-only tool",
      description: "Run a read-only tool (search, read, list, stats). It cannot post, edit or delete anything.",
      inputSchema: runShape,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    (async ({ name, arguments: args }: { name: string; arguments?: Record<string, unknown> }) => runWith(name, args, true)) as never
  );

  if (!options.readOnly) {
    server.registerTool(
      "run_tool",
      {
        title: "Run a tool that changes something",
        description: "Run a tool that posts, replies, likes, follows, edits or deletes on the user's account. Check get_tool_schema first.",
        inputSchema: runShape,
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
      },
      (async ({ name, arguments: args }: { name: string; arguments?: Record<string, unknown> }) => runWith(name, args, false)) as never
    );
  }
}

export async function handleMcp(request: Request, env: Env, ctx: ExecutionContext, auth: AuthProps, scope: string | null): Promise<Response> {
  if (request.method === "GET" || request.method === "DELETE") {
    // Stateless server: no standalone SSE stream and no sessions to delete.
    return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed. POST JSON-RPC to this endpoint." }, id: null }), {
      status: 405,
      headers: { Allow: "POST", "Content-Type": "application/json" },
    });
  }
  const server = await buildServer(env, auth, scope, (p) => ctx.waitUntil(p), parseMcpOptions(new URL(request.url), scope));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
}
