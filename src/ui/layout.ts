export function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const CSS = `
:root{--bg:#fbfaf7;--fg:#1d1b18;--muted:#6b665e;--card:#fff;--line:#e6e1d8;--accent:#2d5bd7;--accent-fg:#fff;--ok:#1f7a4d;--bad:#b42318;--code:#f3f0ea}
@media (prefers-color-scheme:dark){:root{--bg:#141311;--fg:#ece8e1;--muted:#a39d93;--card:#1c1b18;--line:#2f2d29;--accent:#7f9cff;--accent-fg:#0d0f1a;--ok:#5ccf93;--bad:#ff8a80;--code:#24221f}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--accent)}
main{max-width:820px;margin:0 auto;padding:24px 16px 64px}
header.top{display:flex;justify-content:space-between;align-items:center;gap:12px;max-width:820px;margin:0 auto;padding:16px}
header.top a.brand{font-weight:700;text-decoration:none;color:var(--fg)}
header.top nav{display:flex;gap:14px;align-items:center;font-size:15px}
h1{font-size:30px;line-height:1.2;margin:8px 0 12px}
h2{font-size:21px;margin:36px 0 10px}
h3{font-size:17px;margin:0}
p.lead{font-size:18px;color:var(--muted);margin-top:0}
.muted{color:var(--muted)}
.small{font-size:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin:12px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.spread{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
label{display:block;font-size:14px;font-weight:600;margin:10px 0 4px}
input[type=text],input[type=email],input[type=password],input[type=url]{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg);font:inherit}
button,.btn{display:inline-block;padding:9px 16px;border-radius:8px;border:1px solid var(--accent);background:var(--accent);color:var(--accent-fg);font:inherit;font-weight:600;cursor:pointer;text-decoration:none}
button.ghost,.btn.ghost{background:transparent;color:var(--accent)}
button.danger{background:transparent;border-color:var(--bad);color:var(--bad)}
form.inline{display:inline}
code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13.5px}
code{background:var(--code);padding:1px 5px;border-radius:5px}
pre{background:var(--code);padding:12px;border-radius:8px;overflow-x:auto;white-space:pre;margin:8px 0}
.pill{display:inline-block;font-size:12.5px;padding:2px 8px;border-radius:999px;border:1px solid var(--line);color:var(--muted)}
.pill.ok{border-color:var(--ok);color:var(--ok)}
.flash{padding:12px 14px;border-radius:8px;margin:12px 0;border:1px solid var(--line);background:var(--card)}
.flash.ok{border-color:var(--ok)}
.flash.bad{border-color:var(--bad)}
details{border-top:1px solid var(--line);padding-top:8px;margin-top:10px}
details summary{cursor:pointer;font-weight:600}
ul.notes{padding-left:18px;margin:8px 0;color:var(--muted);font-size:14px}
.key{word-break:break-all;font-size:15px}
table{width:100%;border-collapse:collapse;font-size:14px}
td,th{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line)}
footer{max-width:820px;margin:0 auto;padding:24px 16px;color:var(--muted);font-size:14px}
`;

const ICON =
  "data:image/svg+xml," +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#2d5bd7"/><path d="M9 21V11l7 6 7-6v10" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`);

export function page(title: string, body: string, opts: { user?: { email: string } | null; flash?: { kind: "ok" | "bad"; text: string } | null } = {}): string {
  const nav = opts.user
    ? `<a href="/dashboard">Dashboard</a><a href="/docs">Connect guide</a><form class="inline" method="post" action="/logout"><button class="ghost" type="submit">Sign out</button></form>`
    : `<a href="/docs">Connect guide</a><a href="/#signin">Sign in</a>`;
  const flash = opts.flash ? `<div class="flash ${opts.flash.kind}" role="status">${esc(opts.flash.text)}</div>` : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="Hosted MCP servers for Bluesky, Reddit, Threads, X, LinkedIn, Instagram, Mastodon, Telegram and Discord. Bring your own credentials, connect from Claude, Codex, Cursor or Composio.">
<link rel="icon" href="${ICON}">
<style>${CSS}</style>
</head>
<body>
<header class="top"><a class="brand" href="/">CampusLoop MCPs</a><nav>${nav}</nav></header>
<main>${flash}${body}</main>
<footer>A <a href="https://campusloop.space">CampusLoop</a> project. Open source at <a href="https://github.com/campusloop-space/mcps">github.com/campusloop-space/mcps</a>.</footer>
</body>
</html>`;
}

export function html(body: string, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "same-origin");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; form-action 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'; script-src 'unsafe-inline'");
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", "no-store");
  return new Response(body, { ...init, headers });
}
