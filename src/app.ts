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
import { getProvider } from "./providers";
import type { Creds, Provider } from "./providers/types";
import { esc, FAVICON_SVG, html } from "./ui/layout";
import { checkEmailView, consentView, dashboardView, docsView, landingView, messageView, signInToConnectView, verifyView } from "./ui/pages";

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

async function dashboard(env: Env, user: User, flash: ReturnType<typeof flashFrom>, flashFor: string | null, newKey?: { key: string; name: string }): Promise<string> {
  const [conns, keys] = await Promise.all([listConnections(env, user.id), listApiKeys(env, user.id)]);
  return dashboardView(env.PUBLIC_URL, user, conns, keys, flash, flashFor, newKey);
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
  return html(checkEmailView(email));
}

/** GET shows a button so link scanners in mail apps cannot use up the token. */
function verifyPage(url: URL): Response {
  const token = url.searchParams.get("token") ?? "";
  return html(verifyView(token));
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
        return html(messageView("Authorization error: CampusLoop MCPs", "This connection request is not valid", e.description || "Start connecting again from your AI client."), { status: 400 });
      }
      throw e;
    }
    if (!user) {
      const url = new URL(req.url);
      return html(signInToConnectView(url.pathname + url.search));
    }
    const details = await oauth.describeConsent(request);
    const consent = await oauth.beginConsent(request);
    const conns = await listConnections(env, user.id);
    const connected = conns.map((c) => ({ id: c.provider, name: getProvider(c.provider)?.name ?? c.provider }));
    const res = html(consentView(user, details, consent.handle, connected));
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
  if (path === "/robots.txt") return new Response(`User-agent: *\nAllow: /\nDisallow: /dashboard\nDisallow: /authorize\nSitemap: ${env.PUBLIC_URL}/sitemap.xml\n`, { headers: { "Content-Type": "text/plain" } });
  if (path === "/favicon.ico" || path === "/favicon.svg")
    return new Response(FAVICON_SVG, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" } });
  if (path === "/sitemap.xml")
    return new Response(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${env.PUBLIC_URL}/</loc></url><url><loc>${env.PUBLIC_URL}/docs</loc></url></urlset>`,
      { headers: { "Content-Type": "application/xml" } }
    );

  if (method === "POST" && !sameOrigin(req)) return new Response("Cross-site request refused", { status: 403 });

  const user = await currentUser(req, env);

  if (path === "/authorize") return authorizePage(req, env, user);
  if (path === "/" && method === "GET") return html(landingView(env.PUBLIC_URL, user, flashFrom(url)));
  if (path === "/docs" && method === "GET") return html(docsView(env.PUBLIC_URL, user));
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
  if (!user) return html(messageView("Not found: CampusLoop MCPs", "Page not found", "This page does not exist, or you need to sign in to see it."), { status: 404 });

  if (path === "/dashboard" && method === "GET") return html(await dashboard(env, user, flashFrom(url), url.searchParams.get("p")));

  if (path === "/keys" && method === "POST") {
    const form = await req.formData();
    const name = String(form.get("name") ?? "").trim().slice(0, 60) || "API key";
    const key = newApiKey();
    await insertApiKey(env, user.id, name, key);
    return html(await dashboard(env, user, null, null, { key, name }));
  }
  const revoke = path.match(/^\/keys\/([\w-]+)\/revoke$/);
  if (revoke && method === "POST") {
    await revokeApiKey(env, user.id, revoke[1]);
    return redirect(`/dashboard?ok=${encodeURIComponent("API key revoked.")}`);
  }

  const conn = path.match(/^\/connections\/([a-z0-9-]+)(?:\/(test|delete))?$/);
  if (conn && method === "POST") {
    const p = getProvider(conn[1]);
    if (!p) return html(messageView("Not found: CampusLoop MCPs", "Unknown network", "That network is not supported.", user), { status: 404 });
    const back = (q: string) => redirect(`/dashboard?${q}&p=${p.id}#${p.id}`);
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

  return html(messageView("Not found: CampusLoop MCPs", "Page not found", "This page does not exist.", user), { status: 404 });
}
