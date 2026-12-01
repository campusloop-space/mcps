import { esc } from "./layout";

export interface Snippet {
  id: string;
  title: string;
  body: string; // HTML
}

/** Copy-paste setup for each client. `key` is a real key right after creation, else a placeholder. */
export function snippets(base: string, endpoint: string, key = "mcps_YOUR_API_KEY"): Snippet[] {
  const url = `${base}${endpoint}`;
  const name = endpoint === "/mcp" ? "campusloop" : `campusloop-${endpoint.split("/")[1]}`;
  const pre = (s: string) => `<pre><code>${esc(s)}</code></pre>`;
  return [
    {
      id: "claude-code",
      title: "Claude Code",
      body: `<p>Sign in with OAuth (a browser window opens the first time you use it, or run <code>/mcp</code>):</p>
${pre(`claude mcp add --transport http ${name} ${url}`)}
<p>Or with an API key:</p>
${pre(`claude mcp add --transport http ${name} ${url} \\\n  --header "Authorization: Bearer ${key}"`)}`,
    },
    {
      id: "claude-ai",
      title: "Claude.ai and Claude Desktop",
      body: `<p>Open <b>Settings, Connectors, Add custom connector</b>. Name it CampusLoop MCPs and paste this URL, then click <b>Connect</b> and approve on this site:</p>${pre(url)}`,
    },
    {
      id: "codex",
      title: "OpenAI Codex (CLI and IDE)",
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
      title: "VS Code (Copilot agent mode)",
      body: `<p>Add to <code>.vscode/mcp.json</code> or run <b>MCP: Add Server</b> and choose HTTP. Leave out <code>headers</code> to sign in with OAuth.</p>
${pre(JSON.stringify({ servers: { [name]: { type: "http", url, headers: { Authorization: `Bearer ${key}` } } } }, null, 2))}`,
    },
    {
      id: "windsurf",
      title: "Windsurf, Zed, Cline and other IDEs",
      body: `<p>Any client that supports remote MCP takes the URL plus the header. For clients that only run local (stdio) servers, use the <code>mcp-remote</code> bridge:</p>
${pre(JSON.stringify({ mcpServers: { [name]: { command: "npx", args: ["-y", "mcp-remote", url, "--header", "Authorization:Bearer ${CAMPUSLOOP_MCPS_KEY}"], env: { CAMPUSLOOP_MCPS_KEY: key } } } }, null, 2))}`,
    },
    {
      id: "composio",
      title: "Composio and agent frameworks",
      body: `<p>Wherever Composio (or LangChain, the OpenAI Agents SDK, Vercel AI SDK, Mastra...) accepts a remote MCP server, use Streamable HTTP with this URL and header. Keep Composio's own MCP server for the apps it covers and add this one next to it for the networks below.</p>
${pre(`URL:    ${url}\nHeader: Authorization: Bearer ${key}\nTransport: streamable-http`)}
<p>Python example with the official MCP SDK:</p>
${pre(`from mcp import ClientSession\nfrom mcp.client.streamable_http import streamablehttp_client\n\nasync with streamablehttp_client("${url}", headers={"Authorization": "Bearer ${key}"}) as (r, w, _):\n    async with ClientSession(r, w) as s:\n        await s.initialize()\n        print(await s.list_tools())`)}`,
    },
    {
      id: "curl",
      title: "curl (to test)",
      body: pre(
        `curl -s ${url} \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -H "Accept: application/json, text/event-stream" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`
      ),
    },
  ];
}

export function snippetHtml(list: Snippet[]): string {
  return list.map((s) => `<details class="card" id="snip-${s.id}"><summary>${esc(s.title)}</summary>${s.body}</details>`).join("\n");
}
