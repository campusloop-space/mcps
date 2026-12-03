/**
 * Page views. Pure functions from data to HTML; handlers in app.ts do the I/O.
 * Landing is a persuasion page; dashboard, docs and consent are task pages.
 */
import { PROVIDERS } from "../providers";
import type { Provider } from "../providers/types";
import { CHEV, icon, networkIcon } from "./icons";
import { esc, field, flashHtml, page, urlBox } from "./layout";
import { snippetHtml, snippets } from "./snippets";

type Flash = { kind: "ok" | "bad"; text: string } | null;
type U = { email: string } | null;

export const TOTAL_TOOLS = PROVIDERS.reduce((n, p) => n + p.tools.length, 0);

/** What each network asks you to bring, in plain words. `dev` = needs your own developer app or token. */
const BRING: Record<string, { short: string; dev: boolean }> = {
  bluesky: { short: "Your handle and an app password", dev: false },
  reddit: { short: "Your own Reddit script app and login, or a refresh token", dev: true },
  threads: { short: "A long-lived access token from your Meta developer app", dev: true },
  x: { short: "Keys and tokens from your X developer app", dev: true },
  linkedin: { short: "An access token from your LinkedIn developer app", dev: true },
  instagram: { short: "A Graph API token for a business or creator account", dev: true },
  mastodon: { short: "Your server and an access token from its settings", dev: false },
  telegram: { short: "A bot token from @BotFather", dev: false },
  discord: { short: "A webhook URL from a channel's settings", dev: false },
};

const shortName = (p: Provider<any>) => p.name.replace(/ \(.*\)$/, "").replace(/ (bot|webhook)$/, "");

// ── Shared pieces ────────────────────────────────────────────────────────

export function signInForm(next = "", opts: { compact?: boolean; error?: string } = {}): string {
  return `<form class="signin" method="post" action="/login" id="signin" data-validate>
${opts.error ? flashHtml({ kind: "bad", text: opts.error }) : ""}
${field({ id: "email", name: "email", label: "Email", type: "email", required: true, autocomplete: "email", placeholder: "you@example.com", maxlength: 254 })}
<input type="hidden" name="next" value="${esc(next)}">
<button type="submit" data-busy="Sending link...">Email me a sign-in link</button>
${opts.compact ? "" : `<p class="hint">No password. We email you a link that works once.</p>`}
</form>`;
}

const SIGNIN_CSS = `
.signin{max-width:460px}
.signin .field{margin-bottom:12px}
.signin button{width:100%}
`;

// ── Landing ──────────────────────────────────────────────────────────────

/** One URL fanning out to every network: the product in one picture. */
function switchboard(base: string): string {
  const cols = [78, 196, 314];
  const rows = [70, 196, 322];
  const nodes = PROVIDERS.map((p, i) => {
    const x = cols[i % 3];
    const y = rows[Math.floor(i / 3)];
    return `<g class="node"><circle cx="${x}" cy="${y}" r="25"/><svg x="${x - 12}" y="${y - 12}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${networkIcon(p.id).replace(/^<svg[^>]*>|<\/svg>$/g, "")}</svg><text x="${x}" y="${y + 44}" text-anchor="middle">${esc(shortName(p))}</text><text class="n" x="${x}" y="${y + 61}" text-anchor="middle">${p.tools.length} tools</text></g>`;
  }).join("");
  const wires = rows
    .map((y) => `<path pathLength="1" d="M14 ${y - 40} H${cols[2]} ${cols.map((c) => `M${c} ${y - 40} V${y - 25}`).join(" ")}"/>`)
    .join("");
  return `<figure class="board" aria-label="One URL connects your AI client to ${PROVIDERS.length} networks">
${urlBox(`${base}/mcp`, "hero-url")}
<svg class="wires" viewBox="0 0 360 392" role="img" aria-label="${PROVIDERS.map((p) => `${shortName(p)}, ${p.tools.length} tools`).join("; ")}">
<path class="trunk" pathLength="1" d="M14 0 V${rows[2] - 40}"/>
<g class="wire">${wires}</g>${nodes}</svg>
</figure>`;
}

const LANDING_CSS = `
${SIGNIN_CSS}
.hero{display:grid;gap:40px;padding:48px 0 56px;align-items:center}
@media (min-width:920px){.hero{grid-template-columns:1.1fr .9fr;gap:64px;padding:72px 0 80px}}
.hero h1{max-width:16ch;margin-bottom:16px}
.hero .lead{margin-bottom:12px}
.who{font-size:15.5px;color:var(--ink);margin-bottom:28px;max-width:56ch}
.hero .alt{margin-top:16px;font-size:15.5px}
.hero .alt a{display:inline-flex;align-items:center;gap:6px;min-height:var(--tap)}
.hero .alt .ico{width:17px;height:17px}
.board{margin:0;max-width:430px;width:100%;justify-self:center}
.board .urlbox{background:var(--surface);border-color:var(--line-strong)}
.wires{display:block;width:100%;height:auto;overflow:visible;margin-top:-1px}
.wires>path,.wire path{fill:none;stroke:var(--line-strong);stroke-width:1.5}
.wires .trunk,.wires .wire path{stroke:var(--signal);stroke-dasharray:1;animation:draw 1.1s cubic-bezier(.16,1,.3,1) both}
.wires .wire path:nth-child(2){animation-delay:.18s}.wires .wire path:nth-child(3){animation-delay:.36s}
@keyframes draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
.node>circle{fill:var(--surface);stroke:var(--line-strong);stroke-width:1.5}
.node svg{color:var(--ink)}
.node text{font:600 14px var(--font);fill:var(--ink)}
.node text.n{font-weight:400;font-size:13px;fill:var(--muted);font-variant-numeric:tabular-nums}
section.band{padding:64px 0;border-top:1px solid var(--line)}
section.band>.wrap>p.lead{margin-bottom:28px}
.nets{list-style:none;margin:0;padding:0;display:grid;gap:0 32px}
@media (min-width:720px){.nets{grid-template-columns:1fr 1fr}}
@media (min-width:1040px){.nets{grid-template-columns:1fr 1fr 1fr}}
.nets li{display:grid;grid-template-columns:40px 1fr;gap:4px 14px;padding:18px 0;border-top:1px solid var(--line)}
.nets .tile{grid-row:span 4;width:40px;height:40px;border-radius:11px;background:var(--sunk);display:grid;place-items:center}
.nets .tile .ico{width:22px;height:22px}
.nets h3{display:flex;justify-content:space-between;gap:8px;align-items:baseline}
.nets h3 .num{font-size:15px;font-weight:500;color:var(--muted)}
.nets p{margin:0;font-size:15px;color:var(--muted)}
.nets .tag{font-size:13.5px;color:var(--ink)}
.nets .tag.easy{color:var(--ok)}
.nets code{font-size:13px}
.steps{list-style:none;margin:0;padding:0;display:grid;gap:28px;counter-reset:s}
@media (min-width:820px){.steps{grid-template-columns:repeat(3,1fr);gap:40px}}
.steps li{counter-increment:s;padding-top:18px;border-top:2px solid var(--ink)}
.steps li::before{content:counter(s);display:block;font-size:40px;font-weight:600;line-height:1;margin-bottom:14px;color:var(--signal);font-variant-numeric:tabular-nums}
.steps h3{margin-bottom:6px}
.steps p{color:var(--muted);margin:0;max-width:40ch}
.connect-note{color:var(--muted);font-size:15px;max-width:70ch}
.trust{display:grid;gap:28px}
@media (min-width:820px){.trust{grid-template-columns:repeat(3,1fr);gap:40px}}
.trust .ico{width:26px;height:26px;color:var(--accent);margin-bottom:10px}
.trust h3{margin-bottom:6px}
.trust p{color:var(--muted);margin:0}
.caveat{margin-top:32px;padding:16px 18px;border-radius:var(--radius-sm);background:var(--sunk);display:flex;gap:12px;align-items:flex-start;max-width:760px}
.caveat .ico{margin-top:2px;color:var(--signal)}
.caveat p{margin:0}
.faq{max-width:780px}
.faq details{border-top:1px solid var(--line)}
.faq details:last-child{border-bottom:1px solid var(--line)}
.faq summary{display:flex;gap:12px;justify-content:space-between;align-items:center;min-height:56px;padding:10px 0;font-weight:600;font-size:17px}
.faq summary:hover{color:var(--accent)}
.faq .a{padding:0 0 18px;color:var(--muted);max-width:68ch}
.faq .a p:last-child{margin:0}
.faq ul{margin:6px 0 10px;padding-left:20px}
.final{display:grid;gap:24px;align-items:center}
@media (min-width:820px){.final{grid-template-columns:1fr 420px;gap:64px}}
.final h2{max-width:20ch}
`;

export function landingView(base: string, user: U, flash: Flash): string {
  const providers = PROVIDERS;
  const names = providers.map(shortName);
  const nameList = `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const cta = user
    ? `<div class="row"><a class="btn" href="/dashboard">Open your dashboard ${icon("arrow")}</a><a class="btn ghost" href="/docs">Setup guide</a></div>`
    : `${signInForm("", { error: flash?.kind === "bad" ? flash.text : undefined })}<p class="alt"><a href="/docs">Read the setup guide first ${icon("arrow")}</a></p>`;

  const nets = providers
    .map((p) => {
      const b = BRING[p.id];
      return `<li><span class="tile">${networkIcon(p.id)}</span><h3>${esc(p.name)} <span class="num">${p.tools.length} tools</span></h3>
<p>${esc(b?.short ?? "Your own credentials")}</p>
<p class="tag${b && !b.dev ? " easy" : ""}">${b?.dev ? "Needs your own developer app" : "No developer app needed"}</p>
<p><code>/${p.id}/mcp</code></p></li>`;
    })
    .join("");

  const faq: [string, string][] = [
    [
      "Who can use it?",
      `<p>Anyone with an email address. It is built for developers, creators, social media managers, small teams and students alike. You do not need a college email or a CampusLoop account.</p>`,
    ],
    [
      "Do I need a developer account?",
      `<p>It depends on the network:</p><ul><li><b>Bluesky</b>: no. You need your handle and an app password.</li><li><b>Mastodon, Telegram and Discord</b>: no developer review. You make a token, bot or webhook in the app's own settings.</li><li><b>Reddit, Threads, X, LinkedIn and Instagram</b>: yes. You create your own developer app and paste its keys or tokens.</li></ul><p>The dashboard shows step-by-step instructions for each network.</p>`,
    ],
    [
      "Why can't I just click \"Log in with X\"?",
      `<p>Meta, LinkedIn and X review every app that posts on behalf of other people. Using your own keys skips that wait, keeps your own rate limits, and lets you revoke access at the network itself whenever you want.</p>`,
    ],
    [
      "Which AI clients work?",
      `<p>Any client that supports remote MCP servers over HTTP: Claude Code, Claude.ai, Claude Desktop, Codex, Cursor, VS Code, Windsurf, Composio and agent SDKs. Clients that only run local servers can use the <code>mcp-remote</code> bridge. See the <a href="/docs">setup guide</a>.</p>`,
    ],
    [
      "One URL or one per network?",
      `<p><code>/mcp</code> gives your client every network through five small tools that search the catalog and run what it needs, so adding networks never slows your AI down. Add <code>?networks=bluesky,reddit</code> to limit it, or use one network's own URL, such as <code>/reddit/mcp</code>, to list its tools directly. <a href="/docs#modes">How it works</a>.</p>`,
    ],
    [
      "Are there limits?",
      `<p>The networks set their own. For example, X's free tier allows about 500 posts a month and almost no reads, Threads allows 250 posts a day, and LinkedIn, Threads and Instagram tokens expire after 60 days. Each network's limits are listed when you connect it.</p>`,
    ],
    [
      "Can I run it myself?",
      `<p>Yes. The code is MIT licensed on <a href="https://github.com/campusloop-space/mcps">GitHub</a>, with steps to deploy your own copy on Cloudflare Workers.</p>`,
    ],
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "CampusLoop MCPs",
    url: `${base}/`,
    description: `Hosted MCP server for ${nameList}. ${TOTAL_TOOLS} tools for Claude, Codex, Cursor, VS Code and any MCP client.`,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Web",
    license: "https://opensource.org/licenses/MIT",
    sameAs: ["https://github.com/campusloop-space/mcps"],
    publisher: { "@type": "Organization", name: "CampusLoop", url: "https://campusloop.space" },
  };

  const body = `
<div class="wrap">
<section class="hero" aria-labelledby="hero-title">
<div>
<h1 id="hero-title">One MCP server for nine social networks</h1>
<p class="lead">Connect your ${nameList} accounts once. Then Claude, Codex, Cursor, VS Code or any MCP client can use ${TOTAL_TOOLS} tools through one URL.</p>
<p class="who">For developers, creators, social media managers, small teams and students. Sign in with any email.</p>
${cta}
</div>
${switchboard(base)}
</section>
</div>

<section class="band" aria-labelledby="nets-title"><div class="wrap">
<h2 id="nets-title">${providers.length} networks, ${TOTAL_TOOLS} tools</h2>
<p class="lead">Bluesky needs only an app password. The other networks need credentials you create yourself, like a developer app key or a bot token. The dashboard explains each one.</p>
<ul class="nets">${nets}</ul>
</div></section>

<section class="band" aria-labelledby="how-title"><div class="wrap">
<h2 id="how-title">How it works</h2>
<p class="lead">Three steps, once. After that your AI client sees the tools like any other.</p>
<ol class="steps">
<li><h3>Sign in with your email</h3><p>We send a one-time link. There is no password to remember.</p></li>
<li><h3>Connect your accounts</h3><p>Paste the credentials for the networks you use. Each one is tested before it is saved.</p></li>
<li><h3>Add one URL to your client</h3><p>Approve access with OAuth, or create an API key for scripts and servers.</p></li>
</ol>
</div></section>

<section class="band" aria-labelledby="connect-title" id="connect"><div class="wrap">
<h2 id="connect-title">Connect your client</h2>
<p class="connect-note">Pick your client and copy the snippet. Replace <code>mcps_YOUR_API_KEY</code> with a key from your dashboard, or leave the key out to sign in with OAuth where the client supports it.</p>
${snippetHtml(snippets(base, "/mcp"), "land")}
</div></section>

<section class="band" aria-labelledby="sec-title"><div class="wrap">
<h2 id="sec-title">Your keys stay yours</h2>
<p class="lead">You bring the credentials, and you can take them back at any time.</p>
<div class="trust">
<div>${icon("lock")}<h3>Encrypted at rest</h3><p>Credentials are encrypted with AES-256-GCM and tied to your account. API keys and sign-in tokens are stored only as hashes.</p></div>
<div>${icon("key")}<h3>Your own credentials</h3><p>Every post goes out through your own app password, token or developer app, with your own rate limits. There is no shared app in the middle.</p></div>
<div>${icon("unplug")}<h3>Revoke any time</h3><p>Disconnect a network to delete its credentials, revoke API keys from the dashboard, or revoke the token at the network itself.</p></div>
</div>
<div class="caveat">${icon("alert")}<p>Tools can post, reply and delete on your accounts. Destructive tools are marked so your client can ask before it runs them. The code is open on <a href="https://github.com/campusloop-space/mcps">GitHub</a>.</p></div>
</div></section>

<section class="band" aria-labelledby="faq-title"><div class="wrap">
<h2 id="faq-title">Questions</h2>
<div class="faq">${faq.map(([q, a]) => `<details><summary>${esc(q)}${CHEV}</summary><div class="a">${a}</div></details>`).join("")}</div>
</div></section>

<section class="band" aria-labelledby="final-title"><div class="wrap final">
<div><h2 id="final-title">Start with Bluesky</h2><p class="lead">It needs only an app password, so it is the quickest network to try. Add the others when you need them.</p></div>
<div>${user ? `<a class="btn" href="/dashboard#bluesky">Connect Bluesky ${icon("arrow")}</a>` : `<a class="btn" href="#signin">Sign in to get started ${icon("arrow")}</a>`}</div>
</div></section>`;

  return page("CampusLoop MCPs: one MCP server for Bluesky, Reddit, X and more", body, {
    user,
    flash: flash && !(flash.kind === "bad" && !user) ? flash : null,
    canonical: `${base}/`,
    description: `Hosted MCP server for ${nameList}. Bring your own accounts and use ${TOTAL_TOOLS} tools from Claude, Codex, Cursor, VS Code or any MCP client with one URL. Open to everyone.`,
    head: `<style>${LANDING_CSS}</style>\n<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>`,
  });
}

// ── Docs ─────────────────────────────────────────────────────────────────

const DOCS_CSS = `
.doc{padding-top:40px}
.doc h1{margin-bottom:12px}
.doc h2{margin-top:52px;padding-top:4px}
.doc .lead{margin-bottom:20px}
.toc{display:flex;flex-wrap:wrap;gap:4px 18px;margin:0 0 8px;padding:0;list-style:none;font-size:15.5px}
.toc a{display:inline-flex;align-items:center;min-height:var(--tap)}
.auth{display:grid;gap:16px;margin:16px 0}
@media (min-width:720px){.auth{grid-template-columns:1fr 1fr}}
.auth h3{margin-bottom:6px}
.auth p{margin:0;color:var(--muted)}
.endpoints .nm{display:inline-flex;align-items:center;gap:10px;font-weight:500}
.endpoints .ico{width:18px;height:18px}
.ref details{border-top:1px solid var(--line)}
.ref details:last-child{border-bottom:1px solid var(--line)}
.ref summary{display:flex;align-items:center;gap:12px;min-height:56px;font-weight:600;font-size:17px}
.ref summary .num{margin-left:auto;font-weight:400;color:var(--muted);font-size:15px}
.ref dl{margin:0 0 18px;display:grid;gap:10px}
.ref dt code{font-size:14px}
.ref dd{margin:2px 0 0;color:var(--muted);font-size:15px}
.scroll{overflow-x:auto}
`;

export function docsView(base: string, user: U): string {
  const body = `<div class="wrap narrow doc">
<h1>Setup guide</h1>
<p class="lead">Add one URL to your AI client and it can use every network you have connected.</p>
${urlBox(`${base}/mcp`, "docs-url")}
<p class="hint">Want only one network? Use its own URL, such as <code>${esc(base)}/bluesky/mcp</code>.</p>
<ul class="toc" aria-label="On this page"><li><a href="#auth">Sign in or use a key</a></li><li><a href="#clients">Client setup</a></li><li><a href="#endpoints">Endpoints</a></li><li><a href="#tools">Tool reference</a></li></ul>

<h2 id="auth">Sign in or use a key</h2>
<div class="auth">
<div class="panel"><h3>OAuth</h3><p>Paste the URL into a client that supports MCP sign-in, such as Claude.ai, Claude Code, Cursor, VS Code or Codex. It registers itself and sends you here to approve.</p></div>
<div class="panel"><h3>API key</h3><p>Create one on your <a href="/dashboard">dashboard</a> and send it as <code>Authorization: Bearer mcps_...</code>. Best for scripts, servers and Composio.</p></div>
</div>

<h2 id="clients">Client setup</h2>
${snippetHtml(snippets(base, "/mcp"), "docs")}

<h2 id="endpoints">Endpoints</h2>
<div class="scroll"><table class="table endpoints"><thead><tr><th>Network</th><th>URL path</th><th class="r">Tools</th></tr></thead><tbody>
<tr><td><span class="nm">All networks</span></td><td><code>/mcp</code></td><td class="r">5 (finds and runs all ${TOTAL_TOOLS})</td></tr>
${PROVIDERS.map((p) => `<tr><td><span class="nm">${networkIcon(p.id)}${esc(p.name)}</span></td><td><code>/${p.id}/mcp</code></td><td class="r">${p.tools.length}</td></tr>`).join("")}
</tbody></table></div>
<p class="hint">A single network's URL lists that network's tools directly.</p>

<h3 id="modes">Why /mcp shows only 5 tools</h3>
<p>Every tool an MCP server lists is sent to the AI model on every turn. ${TOTAL_TOOLS} tools would cost tens of thousands of tokens per message, make the model pick the wrong tool more often, and go over the tool limit of some clients. So <code>/mcp</code> lists five tools and keeps the rest in a catalog:</p>
<div class="scroll"><table class="table"><thead><tr><th>Tool</th><th>What it does</th></tr></thead><tbody>
<tr><td><code>search_tools</code></td><td>Finds tools from plain words, like "reply to a reddit comment"</td></tr>
<tr><td><code>get_tool_schema</code></td><td>Shows the exact arguments of the tools you picked</td></tr>
<tr><td><code>run_read_tool</code></td><td>Runs a tool that only reads. Your client can allow it without asking.</td></tr>
<tr><td><code>run_tool</code></td><td>Runs a tool that posts, edits or deletes. Your client asks you first.</td></tr>
<tr><td><code>hub_status</code></td><td>Which networks you connected</td></tr>
</tbody></table></div>
<p>Adding networks never changes this list. Options, added to the URL:</p>
<div class="scroll"><table class="table"><thead><tr><th>Option</th><th>Effect</th></tr></thead><tbody>
<tr><td><code>?networks=bluesky,reddit</code></td><td>Only these networks</td></tr>
<tr><td><code>?readonly=1</code></td><td>No tool can post, edit or delete</td></tr>
<tr><td><code>?mode=full</code></td><td>List every tool directly, named like <code>reddit_search</code>. Best with few networks, or clients that load tools on demand.</td></tr>
</tbody></table></div>

<h2 id="tools">Tool reference</h2>
<div class="ref">${PROVIDERS.map(
    (p) => `<details id="tools-${p.id}"><summary>${CHEV}${networkIcon(p.id)}${esc(p.name)}<span class="num">${p.tools.length} tools</span></summary><dl>${p.tools
      .map((t) => `<div><dt><code>${esc(t.name)}</code></dt><dd>${esc(t.description)}</dd></div>`)
      .join("")}</dl></details>`
  ).join("")}</div>
</div>`;
  return page("Setup guide: CampusLoop MCPs", body, {
    user,
    current: "/docs",
    canonical: `${base}/docs`,
    description: `Connect Claude Code, Claude.ai, Codex, Cursor, VS Code or Composio to CampusLoop MCPs. Copy-paste setup and the full list of ${TOTAL_TOOLS} tools.`,
    head: `<style>${DOCS_CSS}</style>`,
  });
}

// ── Dashboard ────────────────────────────────────────────────────────────

const DASH_CSS = `
.dash{padding-top:36px}
.dash>header{margin-bottom:24px}
.dash h1{font-size:clamp(28px,3.6vw,36px);margin-bottom:6px}
.dash h2{margin:44px 0 6px}
.dash .sub{color:var(--muted);margin:0 0 14px;max-width:68ch}
.meter{display:flex;gap:4px;margin:10px 0 0}
.meter span{height:6px;flex:1;border-radius:3px;background:var(--line)}
.meter span.on{background:var(--ok)}
.empty{display:flex;gap:14px;align-items:flex-start;padding:18px;border:1px dashed var(--line-strong);border-radius:var(--radius);margin:16px 0 0}
.empty h3{margin-bottom:4px}
.empty p{color:var(--muted);margin:0 0 12px}
.netlist{list-style:none;margin:0;padding:0;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius)}
.netlist>li{padding:18px 20px;border-top:1px solid var(--line);scroll-margin-top:16px}
.netlist>li:first-child{border-top:0}
.net-head{display:grid;grid-template-columns:44px 1fr;gap:4px 14px;align-items:start}
.net-head .tile{grid-row:span 2;width:44px;height:44px;border-radius:12px;background:var(--sunk);display:grid;place-items:center}
.net-head .tile .ico{width:24px;height:24px}
.net-head h3{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}
.net-head p{margin:0;color:var(--muted);font-size:15px}
.net-meta{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:14px;color:var(--muted);margin-top:4px}
.net-actions{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 0 58px}
@media (max-width:560px){.net-actions{margin-left:0}.net-actions>*{flex:1}.net-actions button{width:100%}}
.netlist details{margin:12px 0 0 58px}
@media (max-width:560px){.netlist details{margin-left:0}}
.netlist summary{display:inline-flex;align-items:center;gap:8px;min-height:var(--tap);padding:0 14px 0 10px;border:1px solid var(--line-strong);border-radius:var(--radius-sm);font-weight:600}
.netlist summary:hover{background:var(--sunk)}
.netlist li.off summary{background:var(--accent-soft);border-color:transparent;color:var(--accent)}
.netlist li.off summary .chev{color:var(--accent)}
.netlist li.off summary:hover{border-color:var(--accent);background:var(--accent-soft)}
.netlist details[open] summary{margin-bottom:14px}
.setup{background:var(--sunk);border-radius:var(--radius-sm);padding:14px 16px;margin:0 0 18px;font-size:15px}
.setup p{margin:0}
.setup ul{margin:10px 0 0;padding-left:18px;color:var(--muted)}
.creds{max-width:520px}
.netlist .flash{margin:14px 0 0 58px}
@media (max-width:560px){.netlist .flash{margin-left:0}}
.newkey{padding:18px;border-radius:var(--radius);background:var(--ok-soft);border:1px solid color-mix(in srgb,var(--ok) 40%,transparent);margin:12px 0}
.newkey h3{margin-bottom:4px}
.newkey .urlbox{background:var(--surface);margin-top:10px}
.keys{margin-top:12px}
.keys .table td:last-child{text-align:right}
.keyform{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-start;margin-top:18px}
.keyform .field{flex:1 1 260px;margin:0}
.keyform button{margin-top:29px}
@media (max-width:600px){
  .keys .table thead{display:none}
  .keys .table tr{display:grid;grid-template-columns:1fr auto;gap:2px 12px;padding:12px 0;border-bottom:1px solid var(--line)}
  .keys .table td{border:0;padding:0}
  .keys .table td:last-child{grid-row:1/span 3;grid-column:2;align-self:center}
  .keyform button{margin-top:0;width:100%}
}
`;

interface Conn {
  account_label: string | null;
  updated_at: string;
}
interface KeyRow {
  id: string;
  name: string;
  key_prefix: string;
  last_used_at: string | null;
}

function providerItem(p: Provider<any>, conn: Conn | undefined, flash: Flash): string {
  const fields = p.fields
    .map((f) =>
      field({
        id: `${p.id}-${f.key}`,
        name: f.key,
        label: f.label,
        type: f.type === "password" ? "password" : f.type === "url" ? "url" : "text",
        required: f.required,
        optional: !f.required,
        placeholder: f.placeholder,
        hint: f.help,
      })
    )
    .join("");
  const notes = p.notes?.length ? `<ul>${p.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : "";
  const status = conn ? `<span class="pill ok">Connected as ${esc(conn.account_label ?? "your account")}</span>` : `<span class="pill">Not connected</span>`;
  const actions = conn
    ? `<div class="net-actions"><form class="inline" method="post" action="/connections/${p.id}/test" data-validate><button class="ghost" type="submit" data-busy="Testing...">Test connection</button></form>
<form class="inline" method="post" action="/connections/${p.id}/delete" data-confirm="Disconnect ${esc(p.name)}? Its saved credentials will be deleted."><button class="danger" type="submit">Disconnect</button></form></div>`
    : "";
  const open = flash?.kind === "bad" ? " open" : "";
  return `<li id="${p.id}" class="${conn ? "on" : "off"}">
<div class="net-head"><span class="tile">${networkIcon(p.id)}</span><h3>${esc(p.name)} ${status}</h3>
<div><p>${esc(p.blurb)}</p><div class="net-meta"><span class="num">${p.tools.length} tools</span><span>Own URL: <code>/${p.id}/mcp</code></span></div></div></div>
${flash ? flashHtml(flash) : ""}
${actions}
<details${open}><summary>${CHEV}${conn ? "Replace credentials" : `Connect ${esc(shortName(p))}`}</summary>
<div class="setup"><p>${p.setup}</p>${notes}</div>
<form class="creds" method="post" action="/connections/${p.id}" data-validate>${fields}<button type="submit" data-busy="Testing...">Test and save</button></form>
</details>
</li>`;
}

export function dashboardView(
  base: string,
  user: { email: string },
  conns: (Conn & { provider: string })[],
  keys: KeyRow[],
  flash: Flash,
  flashFor: string | null,
  newKey?: { key: string; name: string }
): string {
  const byId = new Map(conns.map((c) => [c.provider, c]));
  const connected = PROVIDERS.filter((p) => byId.has(p.id));
  const topFlash = flash && !(flashFor && PROVIDERS.some((p) => p.id === flashFor)) ? flash : null;
  const ordered = [...PROVIDERS].sort((a, b) => Number(byId.has(b.id)) - Number(byId.has(a.id)));

  const empty = connected.length
    ? ""
    : `<div class="empty">${networkIcon("bluesky")}<div><h3>Connect your first network</h3><p>Bluesky is the quickest. It needs only your handle and an app password.</p><a class="btn" href="#bluesky">Connect Bluesky</a></div></div>`;

  const keyBlock = newKey
    ? `<div class="newkey" role="status"><h3>API key "${esc(newKey.name)}" created</h3><p class="small">Copy it now. For your safety it will not be shown again.</p>${urlBox(newKey.key, "newkey")}</div>`
    : "";

  const keyTable = keys.length
    ? `<div class="keys"><table class="table"><thead><tr><th>Name</th><th>Key</th><th>Last used</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${keys
        .map(
          (k) => `<tr><td><b>${esc(k.name)}</b></td><td><code>${esc(k.key_prefix)}...</code></td><td class="muted small">${
            k.last_used_at ? `Used ${esc(new Date(k.last_used_at).toISOString().slice(0, 16).replace("T", " "))} UTC` : "Never used"
          }</td>
<td><form class="inline" method="post" action="/keys/${esc(k.id)}/revoke" data-confirm="Revoke ${esc(k.name)}? Clients using it will stop working."><button class="danger" type="submit">Revoke</button></form></td></tr>`
        )
        .join("")}</tbody></table></div>`
    : `<div class="empty">${icon("key")}<div><h3>No API keys yet</h3><p>Clients that sign in with OAuth (Claude.ai, Claude Code, Cursor, VS Code) do not need one. Create a key for scripts, servers and Composio.</p></div></div>`;

  const body = `<div class="wrap narrow dash">
<header>
<h1>Your hub</h1>
<p class="sub">Signed in as <b>${esc(user.email)}</b>. <span class="num">${connected.length} of ${PROVIDERS.length}</span> networks connected.</p>
<div class="meter" aria-hidden="true">${PROVIDERS.map((p) => `<span class="${byId.has(p.id) ? "on" : ""}"></span>`).join("")}</div>
</header>
${topFlash ? flashHtml(topFlash) : ""}

<h2 id="url">Your MCP URL</h2>
<p class="sub">Add this to your AI client. It includes tools from every network you connect, named like <code>bluesky_create_post</code>. <a href="#clients">Setup for each client</a></p>
${urlBox(`${base}/mcp`, "dash-url")}
${empty}

<h2 id="networks">Networks</h2>
<p class="sub">Credentials are tested before they are saved, then stored encrypted. Disconnecting deletes them.</p>
<ul class="netlist">${ordered.map((p) => providerItem(p, byId.get(p.id), flashFor === p.id ? flash : null)).join("")}</ul>

<h2 id="keys">API keys</h2>
<p class="sub">For clients that cannot sign in with OAuth. Send as <code>Authorization: Bearer mcps_...</code>.</p>
${keyBlock}
${keyTable}
<form method="post" action="/keys" class="keyform" data-validate>
${field({ id: "key-name", name: "name", label: "Key name", optional: true, placeholder: "Cursor on my laptop", maxlength: 60, hint: "Helps you tell keys apart later." })}
<button type="submit" data-busy="Creating...">Create API key</button>
</form>

<h2 id="clients">Connect a client</h2>
<p class="sub">${newKey ? "These snippets already include your new key." : "Replace <code>mcps_YOUR_API_KEY</code> with a key, or leave it out to sign in with OAuth."}</p>
${snippetHtml(snippets(base, "/mcp", newKey?.key), "dash")}
</div>`;
  return page("Dashboard: CampusLoop MCPs", body, { user, current: "/dashboard", noindex: true, narrow: true, head: `<style>${DASH_CSS}</style>` });
}

// ── Sign-in, consent and small pages ─────────────────────────────────────

const SMALL_CSS = `
${SIGNIN_CSS}
.task{max-width:560px;padding:56px 0 0}
.task h1{font-size:clamp(28px,4vw,36px);margin-bottom:12px}
.task .lead{margin-bottom:24px}
.task ul.tips{color:var(--muted);padding-left:20px;margin:0 0 24px}
.task ul.tips li{margin-bottom:6px}
.consent dl{margin:0 0 18px}
.consent dt{font-size:14px;color:var(--muted);margin-top:14px}
.consent dt:first-child{margin-top:0}
.consent dd{margin:2px 0 0;font-weight:500;overflow-wrap:anywhere}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
.chip{display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border-radius:999px;background:var(--sunk);font-size:14.5px}
.chip .ico{width:16px;height:16px}
.warn{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-radius:var(--radius-sm);background:var(--sunk);margin:0 0 18px;font-size:15px}
.warn .ico{color:var(--signal);margin-top:1px}
.warn p{margin:0}
.decide{display:flex;gap:10px;flex-wrap:wrap}
.decide button{flex:1 1 160px}
`;

const small = (title: string, body: string, opts: { user?: U; flash?: Flash } = {}) =>
  page(title, `<div class="wrap"><div class="task">${body}</div></div>`, { ...opts, noindex: true, head: `<style>${SMALL_CSS}</style>` });

export function checkEmailView(email: string): string {
  return small(
    "Check your email: CampusLoop MCPs",
    `<h1>Check your email</h1>
<p class="lead">We sent a sign-in link to <b>${esc(email)}</b>. It works once and expires in 20 minutes.</p>
<ul class="tips"><li>Open the link on this device to stay signed in here.</li><li>Nothing after a minute? Check your spam or promotions folder.</li></ul>
<a class="btn ghost" href="/#signin">Use a different email</a>`
  );
}

export function verifyView(token: string): string {
  return small(
    "Sign in: CampusLoop MCPs",
    `<h1>Finish signing in</h1><p class="lead">Continue to your CampusLoop MCPs dashboard.</p>
<form method="post" action="/auth/verify" data-validate><input type="hidden" name="token" value="${esc(token)}"><button type="submit" data-busy="Signing in...">Sign in</button></form>`
  );
}

export function signInToConnectView(next: string): string {
  return small(
    "Sign in to connect: CampusLoop MCPs",
    `<h1>Sign in to connect your AI client</h1><p class="lead">An app wants to use your CampusLoop MCPs tools. Sign in first. The email link brings you back here to approve.</p>${signInForm(next)}`
  );
}

export function consentView(
  user: { email: string },
  d: { clientName?: string; clientDomain?: string; redirectHost: string; redirectIsLoopback: boolean; scope: string[] },
  handle: string,
  connected: { id: string; name: string }[]
): string {
  const name = esc(d.clientName || "An MCP client");
  const nets = connected.length
    ? `<div class="chips">${connected.map((c) => `<span class="chip">${networkIcon(c.id)}${esc(c.name)}</span>`).join("")}</div>`
    : `<span class="muted">None yet. You can allow now and connect networks later on your <a href="/dashboard">dashboard</a>.</span>`;
  return small(
    `Allow ${d.clientName || "MCP client"}: CampusLoop MCPs`,
    `<h1>Allow ${name} to use your tools?</h1>
<div class="panel consent">
<dl>
<dt>App</dt><dd>${name} ${d.clientDomain ? `<span class="muted">from ${esc(d.clientDomain)}</span>` : `<span class="muted">(registered itself, name not verified)</span>`}</dd>
<dt>Access is sent to</dt><dd><code>${esc(d.redirectHost)}</code></dd>
<dt>Your account</dt><dd>${esc(user.email)}</dd>
<dt>Networks it can use</dt><dd>${nets}</dd>
</dl>
${d.redirectIsLoopback ? `<div class="warn">${icon("alert")}<p><b>This sends access to an app on your computer.</b> Continue only if you just started connecting from it.</p></div>` : ""}
<div class="warn">${icon("alert")}<p>Its tools can post, reply and delete on these accounts. You can revoke access by disconnecting a network.</p></div>
<form method="post" action="/authorize">
<input type="hidden" name="handle" value="${esc(handle)}">
${d.scope.map((s) => `<input type="hidden" name="scope" value="${esc(s)}">`).join("")}
<div class="decide"><button name="decision" value="approve" type="submit">Allow</button><button class="ghost" name="decision" value="deny" type="submit">Deny</button></div>
</form>
</div>`,
    { user }
  );
}

export function messageView(title: string, heading: string, text: string, user: U = null): string {
  return small(
    title,
    `<h1>${esc(heading)}</h1><p class="lead">${esc(text)}</p><div class="row"><a class="btn" href="${user ? "/dashboard" : "/"}">${user ? "Go to your dashboard" : "Go to the home page"}</a><a class="btn ghost" href="/docs">Setup guide</a></div>`,
    { user }
  );
}

