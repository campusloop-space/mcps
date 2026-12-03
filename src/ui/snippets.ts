import { codeBlock, esc } from "./layout";

export interface Snippet {
  id: string;
  title: string;
  body: string; // HTML
}

/** Copy-paste setup for each client. `key` is a real key right after creation, else a placeholder. */
export function snippets(base: string, endpoint: string, key = "mcps_YOUR_API_KEY"): Snippet[] {
  const url = `${base}${endpoint}`;
  const name = endpoint === "/mcp" ? "campusloop" : `campusloop-${endpoint.split("/")[1]}`;
  const pre = codeBlock;
  return [
    {
      id: "claude-code",
      title: "Claude Code",
      body: `<p>Run this once. The first time a tool runs, a browser window opens so you can approve access (or run <code>/mcp</code> inside Claude Code).</p>
${pre(`claude mcp add --transport http ${name} ${url}`)}
<p>Or use an API key instead of signing in:</p>
${pre(`claude mcp add --transport http ${name} ${url} \\\n  --header "Authorization: Bearer ${key}"`)}`,
    },
    {
      id: "claude-ai",
      title: "Claude.ai",
      body: `<p>Works in Claude.ai and Claude Desktop. Open <b>Settings</b>, then <b>Connectors</b>, then <b>Add custom connector</b>. Name it CampusLoop MCPs, paste this URL, click <b>Connect</b> and approve on this site.</p>${pre(url)}`,
    },
    {
      id: "codex",
      title: "Codex",
      body: `<p>Add to <code>~/.codex/config.toml</code>, then set the key in your shell (<code>export CAMPUSLOOP_MCPS_KEY=${esc(key)}</code>):</p>
${pre(`[mcp_servers.${name}]\nurl = "${url}"\nbearer_token_env_var = "CAMPUSLOOP_MCPS_KEY"`)}
<p>For OAuth instead of a key, leave out <code>bearer_token_env_var</code> and run <code>codex mcp login ${esc(name)}</code>.</p>`,
    },
    {
      id: "cursor",
      title: "Cursor",
      body: `<p>Add to <code>~/.cursor/mcp.json</code> (or <code>.cursor/mcp.json</code> in a project). Leave out <code>headers</code> to sign in with OAuth.</p>
${pre(JSON.stringify({ mcpServers: { [name]: { url, headers: { Authorization: `Bearer ${key}` } } } }, null, 2))}`,
    },
    {
      id: "vscode",
      title: "VS Code",
      body: `<p>Add to <code>.vscode/mcp.json</code> or run <b>MCP: Add Server</b> and choose HTTP. Leave out <code>headers</code> to sign in with OAuth.</p>
${pre(JSON.stringify({ servers: { [name]: { type: "http", url, headers: { Authorization: `Bearer ${key}` } } } }, null, 2))}`,
    },
    {
      id: "windsurf",
      title: "Other clients",
      body: `<p>Any client that supports remote MCP takes the URL plus the header. For clients that only run local (stdio) servers, use the <code>mcp-remote</code> bridge:</p>
${pre(JSON.stringify({ mcpServers: { [name]: { command: "npx", args: ["-y", "mcp-remote", url, "--header", "Authorization:Bearer ${CAMPUSLOOP_MCPS_KEY}"], env: { CAMPUSLOOP_MCPS_KEY: key } } } }, null, 2))}`,
    },
    {
      id: "composio",
      title: "Composio and SDKs",
      body: `<p>Wherever Composio (or LangChain, the OpenAI Agents SDK, Vercel AI SDK, Mastra...) accepts a remote MCP server, use Streamable HTTP with this URL and header. Keep Composio's own MCP server for the apps it covers and add this one next to it for the networks below.</p>
${pre(`URL:    ${url}\nHeader: Authorization: Bearer ${key}\nTransport: streamable-http`)}
<p>Python example with the official MCP SDK:</p>
${pre(`from mcp import ClientSession\nfrom mcp.client.streamable_http import streamablehttp_client\n\nasync with streamablehttp_client("${url}", headers={"Authorization": "Bearer ${key}"}) as (r, w, _):\n    async with ClientSession(r, w) as s:\n        await s.initialize()\n        print(await s.list_tools())`)}`,
    },
    {
      id: "curl",
      title: "curl",
      body: pre(
        `curl -s ${url} \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -H "Accept: application/json, text/event-stream" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`
      ),
    },
  ];
}

/** Client setup as tabs. Without JavaScript the panels stack, each under its own heading. */
export function snippetHtml(list: Snippet[], prefix = "snip"): string {
  const tabs = list
    .map((s, i) => `<button type="button" role="tab" id="${prefix}-tab-${s.id}" aria-controls="${prefix}-${s.id}" aria-selected="${i === 0}"${i === 0 ? "" : ' tabindex="-1"'}>${esc(s.title)}</button>`)
    .join("");
  const panels = list
    .map((s) => `<section role="tabpanel" id="${prefix}-${s.id}" aria-labelledby="${prefix}-tab-${s.id}" tabindex="0"><h3 class="tabhead">${esc(s.title)}</h3>${s.body}</section>`)
    .join("\n");
  return `<div class="tabs"><div role="tablist" aria-label="MCP client">${tabs}</div>${panels}</div>`;
}
