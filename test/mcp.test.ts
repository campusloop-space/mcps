import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { describe, expect, it } from "vitest";
import { mcpScope, registerProviderTools } from "../src/mcp";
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

describe("MCP layer", () => {
  it("routes endpoints", () => {
    expect(mcpScope("/mcp")).toEqual({ scope: null });
    expect(mcpScope("/bluesky/mcp/")).toEqual({ scope: "bluesky" });
    expect(mcpScope("/nope/mcp")).toBeNull();
  });

  it("every provider has unique tool names and a credential form", () => {
    for (const p of PROVIDERS) {
      const names = p.tools.map((t) => t.name);
      expect(new Set(names).size).toBe(names.length);
      expect(p.fields.some((f) => f.required)).toBe(true);
      for (const n of names) expect(`${p.id}_${n}`).toMatch(/^[a-z0-9_]{1,64}$/);
    }
  });

  it("lists prefixed tools and runs one over Streamable HTTP", async () => {
    const m = mockFetch([["POST https://api.telegram.org/botT0K/sendMessage", (c) => json({ ok: true, result: { message_id: 5, echo: JSON.parse(c.body!) } })]]);
    const server = new McpServer({ name: "t", version: "1" });
    registerProviderTools(server, telegram, { prefix: true, creds: { bot_token: "T0K", default_chat_id: "@club" }, save: async () => {}, publicUrl: "https://h", fetchImpl: m.fetch });
    const init = await rpc(server, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } });
    expect(init.result.serverInfo.name).toBe("t");

    const server2 = new McpServer({ name: "t", version: "1" });
    registerProviderTools(server2, telegram, { prefix: true, creds: { bot_token: "T0K", default_chat_id: "@club" }, save: async () => {}, publicUrl: "https://h", fetchImpl: m.fetch });
    const list = await rpc(server2, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    const names = list.result.tools.map((t: any) => t.name);
    expect(names).toContain("telegram_send_message");
    const getMe = list.result.tools.find((t: any) => t.name === "telegram_get_me");
    expect(getMe.annotations.readOnlyHint).toBe(true);

    const server3 = new McpServer({ name: "t", version: "1" });
    registerProviderTools(server3, telegram, { prefix: true, creds: { bot_token: "T0K", default_chat_id: "@club" }, save: async () => {}, publicUrl: "https://h", fetchImpl: m.fetch });
    const call = await rpc(server3, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "telegram_send_message", arguments: { text: "hello" } } });
    const out = JSON.parse(call.result.content[0].text);
    expect(out.echo).toEqual({ chat_id: "@club", text: "hello" });
  });

  it("explains how to connect when credentials are missing", async () => {
    const server = new McpServer({ name: "t", version: "1" });
    registerProviderTools(server, telegram, { prefix: false, creds: null, save: async () => {}, publicUrl: "https://hub" });
    const call = await rpc(server, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_me", arguments: {} } });
    expect(call.result.isError).toBe(true);
    expect(call.result.content[0].text).toContain("https://hub/dashboard#telegram");
  });
});
