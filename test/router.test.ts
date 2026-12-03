import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { describe, expect, it } from "vitest";
import { buildCatalog, parseArgs, searchCatalog, toolJsonSchema } from "../src/catalog";
import { makeRunner, parseMcpOptions, registerRouterTools } from "../src/mcp";
import { PROVIDERS } from "../src/providers";
import { telegram } from "../src/providers/extras";
import { json, mockFetch } from "./helpers";

async function rpc(server: McpServer, body: unknown) {
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const res = await transport.handleRequest(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify(body),
    })
  );
  return res.json() as Promise<any>;
}

const catalog = buildCatalog(PROVIDERS);

describe("tool catalog", () => {
  it("covers every tool of every provider", () => {
    expect(catalog.length).toBe(PROVIDERS.reduce((n, p) => n + p.tools.length, 0));
  });

  it("finds the right tool from plain words", () => {
    expect(searchCatalog(catalog, "post on bluesky")[0].provider).toBe("bluesky");
    expect(searchCatalog(catalog, "post on bluesky").slice(0, 3).map((e) => e.name)).toContain("bluesky_create_post");
    expect(searchCatalog(catalog, "search", { provider: "reddit" }).every((e) => e.provider === "reddit")).toBe(true);
    expect(searchCatalog(catalog, "delete", { readOnly: true }).every((e) => e.readOnly)).toBe(true);
  });

  it("returns JSON schema and validates arguments", () => {
    const entry = catalog.find((e) => e.name === "bluesky_create_post")!;
    const schema = toolJsonSchema(entry) as { properties: Record<string, unknown>; required?: string[] };
    expect(schema.properties.text).toBeDefined();
    expect(schema.required).toContain("text");
    expect(parseArgs(entry, {}).ok).toBe(false);
    expect(parseArgs(entry, { text: "hi" }).ok).toBe(true);
  });

  it("reads endpoint options", () => {
    expect(parseMcpOptions(new URL("https://h/mcp"), null).mode).toBe("router");
    expect(parseMcpOptions(new URL("https://h/bluesky/mcp"), "bluesky").mode).toBe("full");
    const o = parseMcpOptions(new URL("https://h/mcp?mode=full&networks=bluesky,nope,reddit&readonly=1"), null);
    expect(o).toEqual({ mode: "full", networks: ["bluesky", "reddit"], readOnly: true });
  });
});

describe("router mode", () => {
  function server(readOnly = false) {
    const m = mockFetch([["POST https://api.telegram.org/botT0K/sendMessage", () => json({ ok: true, result: { message_id: 9 } })]]);
    const s = new McpServer({ name: "t", version: "1" });
    const runners = new Map([
      ["telegram", makeRunner(telegram, { creds: { bot_token: "T0K", default_chat_id: "@club" }, save: async () => {}, publicUrl: "https://h", fetchImpl: m.fetch })],
    ]);
    registerRouterTools(s, PROVIDERS, runners, new Map([["telegram", {}]]), { mode: "router", networks: [], readOnly }, "https://h");
    return s;
  }

  it("lists a fixed handful of tools however big the catalog is", async () => {
    const res = await rpc(server(), { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(res.result.tools.map((t: any) => t.name).sort()).toEqual(["get_tool_schema", "run_read_tool", "run_tool", "search_tools"]);
    const ro = await rpc(server(true), { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(ro.result.tools.map((t: any) => t.name)).not.toContain("run_tool");
  });

  it("searches, then runs a write tool only through run_tool", async () => {
    const send = catalog.find((e) => e.provider === "telegram" && !e.readOnly && /send/.test(e.name))!;
    const search = await rpc(server(), { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_tools", arguments: { query: "send telegram message" } } });
    expect(JSON.parse(search.result.content[0].text).tools.map((t: any) => t.name)).toContain(send.name);

    const blocked = await rpc(server(), { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "run_read_tool", arguments: { name: send.name, arguments: { text: "hi" } } } });
    expect(blocked.result.isError).toBe(true);

    const bad = await rpc(server(), { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "run_tool", arguments: { name: "nope_tool", arguments: {} } } });
    expect(bad.result.content[0].text).toMatch(/Unknown tool/);
  });
});

describe("router mode via buildServer wiring", () => {
  it("hides catalog tools from tools/list but still runs them by name", async () => {
    const { registerProviderTools, listOnly } = await import("../src/mcp");
    const build = () => {
      const m = mockFetch([["POST https://api.telegram.org/botT0K/sendMessage", () => json({ ok: true, result: { message_id: 9 } })]]);
      const s = new McpServer({ name: "t", version: "1" });
      const opts = { creds: { bot_token: "T0K", default_chat_id: "@club" }, save: async () => {}, publicUrl: "https://h", fetchImpl: m.fetch };
      registerRouterTools(s, [telegram], new Map([["telegram", makeRunner(telegram, opts)]]), new Map([["telegram", {}]]), { mode: "router", networks: [], readOnly: false }, "https://h");
      registerProviderTools(s, telegram, { ...opts, prefix: true });
      listOnly(s, new Set(["search_tools", "get_tool_schema", "run_read_tool", "run_tool"]));
      return s;
    };
    const list = await rpc(build(), { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(list.result.tools.length).toBe(4);
    const send = telegram.tools.find((t) => !t.readOnly && /send/.test(t.name))!;
    const call = await rpc(build(), { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: `telegram_${send.name}`, arguments: { text: "hi" } } });
    expect(call.result.isError).toBeFalsy();
  });
});
