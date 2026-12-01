import { AuthorizationError } from "@cloudflare/workers-oauth-provider";
import {
  consumeLoginToken,
  createLoginToken,
  createSession,
  deleteConnection,
  deleteSession,
  insertApiKey,
  listApiKeys,
  listConnections,
  loadConnections,
  revokeApiKey,
  saveConnection,
  SESSION_DAYS,
  upsertUser,
  userForSession,
  type User,
} from "./db";
import { sendEmail } from "./email";
import type { Env } from "./env";
import { newApiKey } from "./lib/crypto";
import { oauthStack } from "./oauth";
import { getProvider, PROVIDERS } from "./providers";
import type { Creds, Provider } from "./providers/types";
import { esc, html, page } from "./ui/layout";
import { snippetHtml, snippets } from "./ui/snippets";

const COOKIE = "__Host-mcps_session";

function cookieValue(req: Request, name: string): string | null {
  const raw = req.headers.get("Cookie") ?? "";
  for (const part of raw.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}

async function currentUser(req: Request, env: Env): Promise<User | null> {
  const token = cookieValue(req, COOKIE);
  return token ? userForSession(env, token) : null;
}

function redirect(location: string, headers: HeadersInit = {}): Response {
  const h = new Headers(headers);
  h.set("Location", location);
  return new Response(null, { status: 303, headers: h });
}

/** Same-origin check for every state-changing form post. */
function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("Origin");
  if (!origin) return req.headers.get("Sec-Fetch-Site") === "same-origin" || !req.headers.get("Sec-Fetch-Site");
  return origin === new URL(req.url).origin;
}

function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return "/dashboard";
  return next;
}

const flashFrom = (url: URL) => {
  const ok = url.searchParams.get("ok");
  const err = url.searchParams.get("err");
  if (err) return { kind: "bad" as const, text: err.slice(0, 400) };
  if (ok) return { kind: "ok" as const, text: ok.slice(0, 400) };
  return null;
};

// ── Pages ────────────────────────────────────────────────────────────────

function providerList(): string {
  return `<div class="grid">${PROVIDERS.map(
    (p) => `<div class="card"><div class="spread"><h3>${esc(p.name)}</h3><span class="pill">${p.tools.length} tools</span></div><p class="small muted">${esc(p.blurb)}</p><code class="small">/${p.id}/mcp</code></div>`
  ).join("")}</div>`;
}

function signInForm(next = ""): string {
  return `<form class="card" method="post" action="/login" id="signin">
<label for="email">Email</label>
<input id="email" type="email" name="email" required autocomplete="email" placeholder="you@college.edu">
<input type="hidden" name="next" value="${esc(next)}">
<p class="small muted">We email you a one-time sign-in link. No password.</p>
<button type="submit">Email me a sign-in link</button>
</form>`;
}

function landing(env: Env, user: User | null, flash: ReturnType<typeof flashFrom>): string {
  const total = PROVIDERS.reduce((n, p) => n + p.tools.length, 0);
  return page(
    "CampusLoop MCPs: hosted MCP servers for social networks",
    `<h1>MCP servers for the networks the big hubs skip</h1>
<p class="lead">Bluesky, Reddit, Threads, X, LinkedIn, Instagram, Mastodon, Telegram and Discord as remote MCP servers. Connect your own accounts once, then use ${total} tools from Claude, Codex, Cursor, VS Code, Composio or any MCP client.</p>
${user ? `<p><a class="btn" href="/dashboard">Open your dashboard</a></p>` : signInForm()}
<h2>How it works</h2>
<div class="card"><ol>
<li>Sign in with your email.</li>
<li>Paste credentials for the networks you use. Each one is tested before it is saved, then stored encrypted.</li>
<li>Add <code>${esc(env.PUBLIC_URL)}/mcp</code> to your AI client. Sign in with OAuth, or use an API key.</li>
</ol></div>
<h2>Providers</h2>
<p class="muted">Each provider also has its own endpoint if you want only its tools. The combined <code>/mcp</code> endpoint prefixes tool names, like <code>bluesky_create_post</code>.</p>
${providerList()}
<h2>Why bring your own credentials?</h2>
<p class="muted">Meta, LinkedIn and X review every app that posts on behalf of users. With your own app keys or tokens you skip that wait, keep your own rate limits, and can revoke access at the source any time.</p>`,
    { user, flash }
  );
}

function docsPage(env: Env, user: User | null): string {
  return page(
    "Connect guide · CampusLoop MCPs",
    `<h1>Connect your AI client</h1>
<p class="lead">One URL for every connected network: <code>${esc(env.PUBLIC_URL)}/mcp</code>. Or one URL per network, such as <code>${esc(env.PUBLIC_URL)}/bluesky/mcp</code>.</p>
<p>Two ways to authenticate:</p>
<ul>
<li><b>OAuth</b>: paste the URL into a client that supports MCP OAuth (Claude.ai, Claude Code, Cursor, VS Code, Codex). It registers itself and sends you here to approve.</li>
<li><b>API key</b>: create one on the <a href="/dashboard">dashboard</a> and send it as <code>Authorization: Bearer mcps_...</code>. Best for scripts, servers and Composio.</li>
</ul>
${snippetHtml(snippets(env.PUBLIC_URL, "/mcp"))}
<h2>Endpoints</h2>
<table><tr><th>Provider</th><th>Endpoint</th><th>Tools</th></tr>
<tr><td>All connected</td><td><code>/mcp</code></td><td>prefixed, plus hub_status</td></tr>
${PROVIDERS.map((p) => `<tr><td>${esc(p.name)}</td><td><code>/${p.id}/mcp</code></td><td>${p.tools.length}</td></tr>`).join("")}
</table>
<h2>Tool reference</h2>
${PROVIDERS.map((p) => `<details class="card"><summary>${esc(p.name)} (${p.tools.length})</summary><ul class="small">${p.tools.map((t) => `<li><code>${esc(t.name)}</code> ${esc(t.description)}</li>`).join("")}</ul></details>`).join("")}`,
    { user }
  );
}

function providerCard(p: Provider<any>, conn: { account_label: string | null; updated_at: string } | undefined): string {
  const fields = p.fields
    .map(
      (f) => `<label for="${p.id}-${f.key}">${esc(f.label)}${f.required ? "" : ' <span class="muted small">(optional)</span>'}</label>
<input id="${p.id}-${f.key}" name="${esc(f.key)}" type="${f.type === "password" ? "password" : f.type === "url" ? "url" : "text"}" ${f.required ? "required" : ""} autocomplete="off" spellcheck="false" placeholder="${esc(f.placeholder ?? "")}">
${f.help ? `<div class="small muted">${esc(f.help)}</div>` : ""}`
    )
    .join("");
  const notes = p.notes?.length ? `<ul class="notes">${p.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : "";
  return `<div class="card" id="${p.id}">
<div class="spread"><h3>${esc(p.name)}</h3>${conn ? `<span class="pill ok">Connected: ${esc(conn.account_label ?? "yes")}</span>` : `<span class="pill">Not connected</span>`}</div>
<p class="small muted">${esc(p.blurb)} Endpoint: <code>/${p.id}/mcp</code>, ${p.tools.length} tools.</p>
${
  conn
    ? `<div class="row"><form class="inline" method="post" action="/connections/${p.id}/test"><button class="ghost" type="submit">Test connection</button></form>
<form class="inline" method="post" action="/connections/${p.id}/delete"><button class="danger" type="submit">Disconnect</button></form></div>`
    : ""
}
<details${conn ? "" : ""}><summary>${conn ? "Replace credentials" : "Connect"}</summary>
<p class="small">${p.setup}</p>${notes}
<form method="post" action="/connections/${p.id}">${fields}<p><button type="submit">Test and save</button></p></form>
</details>
</div>`;
}

async function dashboard(env: Env, user: User, flash: ReturnType<typeof flashFrom>, newKey?: { key: string; name: string }): Promise<string> {
  const [conns, keys] = await Promise.all([listConnections(env, user.id), listApiKeys(env, user.id)]);
  const byId = new Map(conns.map((c) => [c.provider, c]));
  const connected = PROVIDERS.filter((p) => byId.has(p.id));
  const keyBlock = newKey
    ? `<div class="flash ok"><b>New API key "${esc(newKey.name)}".</b> Copy it now; it will not be shown again.<p class="key"><code id="newkey">${esc(newKey.key)}</code></p><button type="button" onclick="navigator.clipboard.writeText(document.getElementById('newkey').textContent);this.textContent='Copied'">Copy key</button></div>`
    : "";
  return page(
    "Dashboard · CampusLoop MCPs",
    `<h1>Your MCP hub</h1>
<p class="muted">Signed in as ${esc(user.email)}. ${connected.length} of ${PROVIDERS.length} providers connected.</p>
<div class="card"><b>Your MCP URL</b><pre><code>${esc(env.PUBLIC_URL)}/mcp</code></pre><p class="small muted">Tools from every connected provider, prefixed by provider name. Per-provider URLs are shown on each card.</p></div>

<h2>API keys</h2>
${keyBlock}
<div class="card">
${
  keys.length
    ? `<table><tr><th>Name</th><th>Key</th><th>Last used</th><th></th></tr>${keys
        .map(
          (k) => `<tr><td>${esc(k.name)}</td><td><code>${esc(k.key_prefix)}…</code></td><td class="small">${k.last_used_at ? esc(new Date(k.last_used_at).toISOString().slice(0, 16).replace("T", " ")) : "never"}</td>
<td><form class="inline" method="post" action="/keys/${esc(k.id)}/revoke"><button class="danger" type="submit">Revoke</button></form></td></tr>`
        )
        .join("")}</table>`
    : `<p class="muted small">No keys yet. OAuth clients (Claude.ai, Claude Code, Cursor) do not need one.</p>`
}
<form method="post" action="/keys" class="row" style="margin-top:12px"><input type="text" name="name" placeholder="Key name, e.g. Cursor laptop" maxlength="60" style="flex:1;min-width:180px"><button type="submit">Create API key</button></form>
</div>

<h2>Providers</h2>
${PROVIDERS.map((p) => providerCard(p, byId.get(p.id))).join("")}

<h2>Connect a client</h2>
${snippetHtml(snippets(env.PUBLIC_URL, "/mcp", newKey?.key))}`,
    { user, flash }
  );
}

// ── Handlers ─────────────────────────────────────────────────────────────

async function handleLogin(req: Request, env: Env): Promise<Response> {
  const form = await req.formData();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const next = safeNext(String(form.get("next") ?? "") || null);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return redirect(`/?err=${encodeURIComponent("Enter a valid email address.")}#signin`);
  const token = await createLoginToken(env, email, next);
  if (!token) return redirect(`/?err=${encodeURIComponent("Too many sign-in emails. Try again in an hour.")}#signin`);
  const link = `${env.PUBLIC_URL}/auth/verify?token=${encodeURIComponent(token)}`;
  const sent = await sendEmail(
    env,
    email,
    "Your CampusLoop MCPs sign-in link",
    `Sign in to CampusLoop MCPs:\n\n${link}\n\nThe link works once and expires in 20 minutes. If you did not ask for it, ignore this email.`,
    `<p>Sign in to CampusLoop MCPs:</p><p><a href="${esc(link)}">Sign in</a></p><p style="color:#666">The link works once and expires in 20 minutes. If you did not ask for it, ignore this email.</p>`
  );
  if (!sent) return redirect(`/?err=${encodeURIComponent("We could not send the email. Try again in a minute.")}#signin`);
  return html(page("Check your email · CampusLoop MCPs", `<h1>Check your email</h1><p class="lead">We sent a sign-in link to <b>${esc(email)}</b>. It expires in 20 minutes.</p>`));
}

/** GET shows a button so link scanners in mail apps cannot use up the token. */
function verifyPage(url: URL): Response {
  const token = url.searchParams.get("token") ?? "";
  return html(
    page(
      "Sign in · CampusLoop MCPs",
      `<h1>Sign in</h1><form class="card" method="post" action="/auth/verify"><input type="hidden" name="token" value="${esc(token)}"><p>Continue to your CampusLoop MCPs dashboard.</p><button type="submit">Sign in</button></form>`
    )
  );
}

async function handleVerify(req: Request, env: Env): Promise<Response> {
  const form = await req.formData();
  const row = await consumeLoginToken(env, String(form.get("token") ?? ""));
  if (!row) return redirect(`/?err=${encodeURIComponent("That link has expired or was already used. Request a new one.")}#signin`);
  const user = await upsertUser(env, row.email);
  const session = await createSession(env, user.id);
  return redirect(safeNext(row.next_path), {
    "Set-Cookie": `${COOKIE}=${session}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`,
  });
}

function credsFromForm(p: Provider<any>, form: FormData): Creds {
  const creds: Creds = {};
  for (const f of p.fields) {
    const v = String(form.get(f.key) ?? "").trim();
    if (v) creds[f.key] = v;
    else if (f.required) throw new Error(`${f.label} is required.`);
  }
  return creds;
}

async function testProvider(p: Provider<any>, creds: Creds): Promise<{ label: string; creds: Creds }> {
  let latest = creds;
  const ctx = {
    creds,
    save: async (next: Creds) => {
      latest = next;
    },
    fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
  };
  const res = await p.test(ctx as never);
  return { label: res.label, creds: (res.creds as Creds | undefined) ?? { ...latest, ...ctx.creds } };
}

async function authorizePage(req: Request, env: Env, user: User | null): Promise<Response> {
  const oauth = oauthStack(env).as.getOAuthApi(env);
  if (req.method === "GET") {
    let request;
    try {
      request = await oauth.parseAuthRequest(req);
    } catch (e) {
      if (e instanceof AuthorizationError) {
        if (e.redirectTo) return Response.redirect(e.redirectTo, 302);
        return html(page("Authorization error", `<h1>Authorization error</h1><p>${esc(e.description)}</p>`), { status: 400 });
      }
      throw e;
    }
    if (!user) {
      const url = new URL(req.url);
      return html(
        page(
          "Sign in to connect · CampusLoop MCPs",
          `<h1>Sign in to connect your AI client</h1><p class="lead">An app wants to use your CampusLoop MCPs tools. Sign in first; the link brings you back here.</p>${signInForm(url.pathname + url.search)}`
        )
      );
    }
    const details = await oauth.describeConsent(request);
    const consent = await oauth.beginConsent(request);
    const conns = await listConnections(env, user.id);
    const name = esc(details.clientName || "An MCP client");
    const body = `<h1>Allow ${name} to use your tools?</h1>
<div class="card">
<p>${details.clientDomain ? `Published by <b>${esc(details.clientDomain)}</b>.` : "This app registered itself; its name is not verified."} Access goes to <b>${esc(details.redirectHost)}</b>.</p>
${details.redirectIsLoopback ? "<p><b>This sends access to an app on your computer.</b> Continue only if you just started connecting from it.</p>" : ""}
<p>It will be able to call tools for: ${conns.length ? conns.map((c) => `<b>${esc(getProvider(c.provider)?.name ?? c.provider)}</b>`).join(", ") : "no providers yet (connect some on your dashboard)"}, as ${esc(user.email)}. Tools can post and delete on your behalf.</p>
<form method="post" action="/authorize">
<input type="hidden" name="handle" value="${esc(consent.handle)}">
${details.scope.map((s) => `<input type="hidden" name="scope" value="${esc(s)}">`).join("")}
<div class="row"><button name="decision" value="approve" type="submit">Allow</button><button class="ghost" name="decision" value="deny" type="submit">Deny</button></div>
</form></div>`;
    const res = html(page(`Authorize ${details.clientName}`, body, { user }));
    consent.headers.forEach((v, k) => res.headers.append(k, v));
    return res;
  }

  // POST
  if (!user) return redirect("/?err=" + encodeURIComponent("Sign in again to approve."));
  const form = await req.formData();
  const handle = String(form.get("handle") ?? "");
  if (form.get("decision") !== "approve") {
    const denied = await oauth.denyConsent(req, handle);
    return new Response(null, { status: 302, headers: denied.headers });
  }
  const scopes = form.getAll("scope").map(String);
  const approved = await oauth.approveConsent(req, handle, { scope: scopes.length ? scopes : ["mcp"] });
  const { redirectTo } = await oauth.completeAuthorization({
    request: approved.request,
    userId: user.id,
    metadata: { email: user.email },
    scope: approved.request.scope?.length ? approved.request.scope : ["mcp"],
    props: { userId: user.id, email: user.email },
  });
  approved.headers.set("Location", redirectTo);
  return new Response(null, { status: 302, headers: approved.headers });
}

export async function app(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  const method = req.method;

  if (path === "/health") return Response.json({ ok: true });
  if (path === "/robots.txt") return new Response("User-agent: *\nAllow: /\nDisallow: /dashboard\nDisallow: /authorize\n", { headers: { "Content-Type": "text/plain" } });
  if (path === "/favicon.ico") return new Response(null, { status: 204 });

  if (method === "POST" && !sameOrigin(req)) return new Response("Cross-site request refused", { status: 403 });

  const user = await currentUser(req, env);

  if (path === "/authorize") return authorizePage(req, env, user);
  if (path === "/" && method === "GET") return html(landing(env, user, flashFrom(url)));
  if (path === "/docs" && method === "GET") return html(docsPage(env, user));
  if (path === "/login" && method === "POST") return handleLogin(req, env);
  if (path === "/auth/verify" && method === "GET") return verifyPage(url);
  if (path === "/auth/verify" && method === "POST") return handleVerify(req, env);
  if (path === "/logout" && method === "POST") {
    const token = cookieValue(req, COOKIE);
    if (token) await deleteSession(env, token);
    return redirect("/", { "Set-Cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });
  }

  if (path === "/dashboard" || path.startsWith("/keys") || path.startsWith("/connections")) {
    if (!user) return method === "GET" ? redirect("/#signin") : new Response("Sign in first", { status: 401 });
  }
  if (!user) return html(page("Not found", "<h1>Not found</h1>"), { status: 404 });

  if (path === "/dashboard" && method === "GET") return html(await dashboard(env, user, flashFrom(url)));

  if (path === "/keys" && method === "POST") {
    const form = await req.formData();
    const name = String(form.get("name") ?? "").trim().slice(0, 60) || "API key";
    const key = newApiKey();
    await insertApiKey(env, user.id, name, key);
    return html(await dashboard(env, user, null, { key, name }));
  }
  const revoke = path.match(/^\/keys\/([\w-]+)\/revoke$/);
  if (revoke && method === "POST") {
    await revokeApiKey(env, user.id, revoke[1]);
    return redirect(`/dashboard?ok=${encodeURIComponent("API key revoked.")}`);
  }

  const conn = path.match(/^\/connections\/([a-z0-9-]+)(?:\/(test|delete))?$/);
  if (conn && method === "POST") {
    const p = getProvider(conn[1]);
    if (!p) return html(page("Not found", "<h1>Unknown provider</h1>"), { status: 404 });
    const back = (q: string) => redirect(`/dashboard?${q}#${p.id}`);
    if (conn[2] === "delete") {
      await deleteConnection(env, user.id, p.id);
      return back(`ok=${encodeURIComponent(`${p.name} disconnected and its credentials deleted.`)}`);
    }
    try {
      let creds: Creds;
      if (conn[2] === "test") {
        const stored = (await loadConnections(env, user.id, p.id))[0];
        if (!stored) throw new Error("Not connected.");
        creds = stored.creds;
      } else {
        creds = credsFromForm(p, await req.formData());
      }
      const tested = await testProvider(p, creds);
      await saveConnection(env, user.id, p.id, tested.creds, tested.label);
      return back(`ok=${encodeURIComponent(`${p.name} works: ${tested.label}`)}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return back(`err=${encodeURIComponent(`${p.name}: ${msg}`.slice(0, 350))}`);
    }
  }

  return html(page("Not found", "<h1>Not found</h1>", { user }), { status: 404 });
}
