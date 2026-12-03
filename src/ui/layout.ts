import { icon, LOGO } from "./icons";

export function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const FONT_CSS = "https://fonts.googleapis.com/css2?family=Familjen+Grotesk:wght@400;500;600;700&display=swap";

const CSS = `
:root{
  color-scheme:light dark;
  --bg:#f5f2ea;--surface:#fffdf8;--sunk:#efebe1;--ink:#17150f;--muted:#5c574d;--line:#e2dccf;--line-strong:#cbc3b2;
  --accent:#2944c4;--accent-hover:#1f37a6;--accent-ink:#ffffff;--accent-soft:#e5e9fb;
  --signal:#d9541f;--ok:#17704a;--ok-soft:#e1f2e8;--bad:#b3261e;--bad-soft:#fbe7e4;
  --font:"Familjen Grotesk",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
  --mono:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;
  --radius:14px;--radius-sm:9px;--tap:44px;
}
@media (prefers-color-scheme:dark){:root{
  --bg:#121110;--surface:#1a1916;--sunk:#201e1b;--ink:#efebe3;--muted:#aaa397;--line:#2d2b27;--line-strong:#423e38;
  --accent:#93a6ff;--accent-hover:#b0bdff;--accent-ink:#0d1130;--accent-soft:#1e2445;
  --signal:#ff8650;--ok:#62d19c;--ok-soft:#14291f;--bad:#ff9087;--bad-soft:#32171a;
}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-padding-top:16px;scrollbar-color:var(--line-strong) transparent}
body{margin:0;background:var(--bg);color:var(--ink);font:400 16.5px/1.55 var(--font);caret-color:var(--accent)}
::selection{background:var(--accent);color:var(--accent-ink)}
a{color:var(--accent);text-underline-offset:3px;text-decoration-thickness:1px}
a:hover{color:var(--accent-hover)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:6px}
.skip{position:absolute;left:-999px;top:8px;background:var(--surface);padding:10px 14px;border-radius:8px;z-index:9}
.skip:focus{left:8px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.wrap{max-width:1120px;margin:0 auto;padding:0 20px}
.wrap.narrow{max-width:880px}
@media (max-width:420px){.wrap{padding:0 16px}}
main{padding:12px 0 72px}
h1,h2,h3{font-weight:600;letter-spacing:-0.02em;text-wrap:balance;margin:0}
h1{font-size:clamp(30px,4.6vw,44px);line-height:1.08}
h2{font-size:clamp(23px,2.8vw,30px);line-height:1.15;margin:0 0 10px}
h3{font-size:18px;line-height:1.3}
p{margin:0 0 12px}
.lead{font-size:clamp(17px,1.9vw,19.5px);color:var(--muted);max-width:62ch}
.muted{color:var(--muted)}
.small{font-size:14.5px}
.num{font-variant-numeric:tabular-nums}

/* header and footer */
.top{border-bottom:1px solid var(--line)}
.top .wrap{display:flex;justify-content:space-between;align-items:center;gap:12px;min-height:64px}
.brand{display:inline-flex;align-items:center;gap:10px;font-weight:700;font-size:17px;color:var(--ink);text-decoration:none;min-height:var(--tap)}
.brand:hover{color:var(--ink)}
.logo{width:28px;height:28px;flex:none}
.top nav{display:flex;align-items:center;gap:4px}
.top nav a,.linkbtn{display:inline-flex;align-items:center;min-height:var(--tap);padding:0 12px;border-radius:var(--radius-sm);color:var(--ink);text-decoration:none;font:inherit;font-size:15.5px;font-weight:500;background:none;border:0;cursor:pointer}
.top nav a:hover,.linkbtn:hover{background:var(--sunk);color:var(--ink)}
.top nav a[aria-current=page]{font-weight:600;background:var(--sunk)}
.top nav a.cta{background:var(--ink);color:var(--bg);font-weight:600;margin-left:4px}
.top nav a.cta:hover{background:var(--accent);color:var(--accent-ink)}
@media (max-width:520px){.brand span{display:none}.top nav a,.linkbtn{padding:0 10px;font-size:15px}}
footer.site{border-top:1px solid var(--line);color:var(--muted);font-size:14.5px}
footer.site .wrap{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:4px 28px;padding-top:20px;padding-bottom:32px}
footer.site p{margin:0}
footer.site nav{display:flex;flex-wrap:wrap;gap:0 20px}
footer.site a{color:var(--muted);display:inline-flex;align-items:center;gap:6px;min-height:var(--tap)}
footer.site a:hover{color:var(--ink)}

/* controls */
.btn,button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:var(--tap);padding:0 18px;border-radius:var(--radius-sm);border:1px solid var(--accent);background:var(--accent);color:var(--accent-ink);font:inherit;font-weight:600;font-size:16px;cursor:pointer;text-decoration:none;transition:background .15s,border-color .15s,color .15s}
.btn:hover,button:hover{background:var(--accent-hover);border-color:var(--accent-hover);color:var(--accent-ink)}
.btn.ghost,button.ghost{background:transparent;color:var(--ink);border-color:var(--line-strong)}
.btn.ghost:hover,button.ghost:hover{background:var(--sunk);color:var(--ink);border-color:var(--line-strong)}
button.danger{background:transparent;border-color:var(--line-strong);color:var(--bad)}
button.danger:hover{background:var(--bad-soft);border-color:var(--bad);color:var(--bad)}
button[aria-busy=true]{opacity:.7;cursor:progress}
.ico{width:20px;height:20px;flex:none}
.btn .ico,button .ico{width:18px;height:18px}
form.inline{display:inline}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.spread{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.field{margin:0 0 16px}
label{display:block;font-size:15px;font-weight:600;margin:0 0 6px}
label .opt{font-weight:400;color:var(--muted)}
.hint{font-size:14px;color:var(--muted);margin:6px 0 0}
input[type=text],input[type=email],input[type=password],input[type=url]{width:100%;min-height:var(--tap);padding:10px 12px;border:1px solid var(--line-strong);border-radius:var(--radius-sm);background:var(--surface);color:var(--ink);font:inherit;font-size:16px}
input::placeholder{color:var(--muted);opacity:.8}
input:focus-visible{outline:2px solid var(--accent);outline-offset:0;border-color:var(--accent);border-radius:var(--radius-sm)}
input[aria-invalid=true]{border-color:var(--bad)}
.err{display:flex;gap:6px;align-items:flex-start;color:var(--bad);font-size:14.5px;margin:6px 0 0}
.err:empty{display:none}
.err .ico{width:17px;height:17px;margin-top:2px}

/* surfaces */
.panel{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:20px}
.flash{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-radius:var(--radius-sm);margin:16px 0;background:var(--sunk);border:1px solid var(--line)}
.flash.ok{background:var(--ok-soft);border-color:color-mix(in srgb,var(--ok) 40%,transparent)}
.flash.ok .ico{color:var(--ok)}
.flash.bad{background:var(--bad-soft);border-color:color-mix(in srgb,var(--bad) 40%,transparent)}
.flash.bad .ico{color:var(--bad)}
.flash .ico{margin-top:2px}
.flash p{margin:0;overflow-wrap:anywhere}
.pill{display:inline-flex;align-items:center;gap:6px;font-size:13.5px;line-height:1;padding:6px 10px;border-radius:999px;background:var(--sunk);color:var(--muted);white-space:nowrap}
.pill.ok{background:var(--ok-soft);color:var(--ok)}
.pill.ok::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}

/* code */
code,pre,kbd{font-family:var(--mono);font-size:.88em}
:not(pre)>code{background:var(--sunk);padding:2px 6px;border-radius:6px;overflow-wrap:anywhere}
.code{position:relative;margin:10px 0 14px}
.code pre{margin:0;background:var(--sunk);border:1px solid var(--line);border-radius:var(--radius-sm);padding:14px 16px;overflow-x:auto;white-space:pre;font-size:13.5px;line-height:1.6}
.js .code pre{padding-right:104px}
@media (max-width:600px){.js .code pre{padding-right:16px;padding-top:50px}}
.code .copy,.urlbox .copy{display:none;min-height:36px;padding:0 10px;font-size:14px;font-weight:500;background:var(--surface);color:var(--ink);border-color:var(--line-strong)}
.code .copy{position:absolute;top:6px;right:6px}
.js .code .copy,.js .urlbox .copy{display:inline-flex}
.code .copy:hover,.urlbox .copy:hover{background:var(--bg);color:var(--ink);border-color:var(--ink)}
.copy.done{color:var(--ok)!important;border-color:var(--ok)!important}
.urlbox{display:flex;align-items:center;gap:8px;background:var(--sunk);border:1px solid var(--line);border-radius:var(--radius-sm);padding:4px 4px 4px 14px;min-height:52px}
.urlbox code{background:none!important;padding:0!important;font-size:15px;flex:1;min-width:0;overflow-wrap:anywhere}
@media (max-width:420px){.urlbox code{font-size:14px}}
.urlbox .copy{min-height:var(--tap)}

/* tabs: without JS every panel shows with its own heading */
.tabs [role=tablist]{display:none}
.js .tabs [role=tablist]{display:flex;gap:2px;overflow-x:auto;border-bottom:1px solid var(--line);scrollbar-width:thin}
.tabs [role=tab]{background:none;border:0;border-bottom:2px solid transparent;border-radius:0;color:var(--muted);font-weight:500;font-size:15.5px;padding:0 12px;white-space:nowrap;margin-bottom:-1px}
.tabs [role=tab]:hover{color:var(--ink);background:none;border-color:transparent;border-bottom-color:var(--line-strong)}
.tabs [role=tab][aria-selected=true]{color:var(--ink);border-bottom-color:var(--accent);font-weight:600}
.tabs [role=tab]:focus-visible{outline-offset:-2px}
.tabs [role=tabpanel]{padding:16px 0 0}
.tabs h3.tabhead{margin:22px 0 6px}
.js .tabs h3.tabhead{display:none}
.js .tabs:not(.ready) section+section{display:none}
.tabs [role=tabpanel] p{max-width:72ch}

/* tables */
.table{width:100%;border-collapse:collapse;font-size:15px}
.table th{font-weight:600;color:var(--muted);font-size:13.5px;text-align:left;padding:8px 10px;border-bottom:1px solid var(--line-strong)}
.table td{padding:10px;border-bottom:1px solid var(--line);vertical-align:middle;font-variant-numeric:tabular-nums}
.table .r{text-align:right}

details>summary{cursor:pointer;list-style:none}
details>summary::-webkit-details-marker{display:none}
.chev{width:18px;height:18px;transition:transform .2s cubic-bezier(.2,.8,.2,1);flex:none;color:var(--muted)}
details[open]>summary .chev{transform:rotate(90deg)}

@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;

/** Copy buttons, tabs, inline validation and pending state. Progressive: every page works without it. */
const SCRIPT = `(()=>{
const d=document;
const COPY=${JSON.stringify(icon("copy"))},OK=${JSON.stringify(icon("check"))},ALERT=${JSON.stringify(icon("alert"))};
d.addEventListener('click',async e=>{
  const b=e.target.closest('[data-copy]');if(!b)return;
  const src=b.getAttribute('data-copy');
  const el=src?d.getElementById(src):b.parentElement.querySelector('pre');
  if(!el)return;
  try{await navigator.clipboard.writeText(el.textContent.trim());b.innerHTML=OK+'Copied';b.classList.add('done')}
  catch(_){b.textContent='Press Ctrl+C';const r=d.createRange();r.selectNodeContents(el);const s=getSelection();s.removeAllRanges();s.addRange(r)}
  clearTimeout(b._t);b._t=setTimeout(()=>{b.innerHTML=COPY+'Copy';b.classList.remove('done')},1800);
});
d.querySelectorAll('.tabs').forEach(t=>{
  const tabs=[...t.querySelectorAll('[role=tab]')];
  const pick=(tab,focus)=>{tabs.forEach(x=>{const on=x===tab;x.setAttribute('aria-selected',on);x.tabIndex=on?0:-1;d.getElementById(x.getAttribute('aria-controls')).hidden=!on});if(focus)tab.focus()};
  tabs.forEach((tab,i)=>{
    tab.addEventListener('click',()=>pick(tab));
    tab.addEventListener('keydown',e=>{const k=e.key;let j=-1;if(k==='ArrowRight')j=(i+1)%tabs.length;else if(k==='ArrowLeft')j=(i-1+tabs.length)%tabs.length;else if(k==='Home')j=0;else if(k==='End')j=tabs.length-1;if(j>=0){e.preventDefault();pick(tabs[j],true)}});
  });
  if(tabs[0])pick(tabs[0]);t.classList.add('ready');
});
d.querySelectorAll('form[data-confirm]').forEach(f=>f.addEventListener('submit',e=>{if(!confirm(f.dataset.confirm))e.preventDefault()}));
const openHash=()=>{const h=location.hash.slice(1);const el=h&&d.getElementById(h);const det=el&&el.querySelector('details');if(det)det.open=true};openHash();addEventListener('hashchange',openHash);
const msg=i=>{const v=i.validity,l=i.dataset.label||'This field';
  if(v.valueMissing)return l+' is required.';
  if(v.typeMismatch&&i.type==='email')return 'Enter a full email address, like you@example.com.';
  if(v.typeMismatch&&i.type==='url')return 'Enter a full URL that starts with https://.';
  if(v.tooLong)return l+' is too long.';
  return i.validationMessage};
const show=i=>{const box=d.getElementById(i.id+'-err');const bad=!i.checkValidity();
  i.setAttribute('aria-invalid',bad);if(box)box.innerHTML=bad?ALERT+'<span>'+msg(i)+'</span>':''};
d.querySelectorAll('form[data-validate]').forEach(f=>{
  f.noValidate=true;
  const ins=[...f.querySelectorAll('input:not([type=hidden])')];
  ins.forEach(i=>{i.addEventListener('blur',()=>{if(i.value)show(i)});i.addEventListener('input',()=>{if(i.getAttribute('aria-invalid')==='true')show(i)})});
  f.addEventListener('submit',e=>{ins.forEach(show);const first=ins.find(i=>!i.checkValidity());if(first){e.preventDefault();first.focus();return}
    const b=e.submitter||f.querySelector('button[type=submit]');if(b&&b.dataset.busy){b.setAttribute('aria-busy','true');b.textContent=b.dataset.busy}});
});
addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
})();`;

export interface PageOpts {
  user?: { email: string } | null;
  flash?: { kind: "ok" | "bad"; text: string } | null;
  /** Meta description for search and link previews. */
  description?: string;
  /** Absolute canonical URL. Set only on public, indexable pages. */
  canonical?: string;
  /** Keep signed-in and one-off pages out of search results. */
  noindex?: boolean;
  /** Extra tags for <head>, such as JSON-LD. Trusted, built by us. */
  head?: string;
  /** Path of the current page, to mark the active nav link. */
  current?: string;
  /** Narrow column for reading and task pages. */
  narrow?: boolean;
}

const DEFAULT_DESCRIPTION =
  "Hosted MCP server for Bluesky, Reddit, Threads, X, LinkedIn, Instagram, Mastodon, Telegram and Discord. Add your own accounts, then connect Claude, Codex, Cursor or any MCP client with one URL.";

export function flashHtml(flash: { kind: "ok" | "bad"; text: string }): string {
  return `<div class="flash ${flash.kind}" role="${flash.kind === "bad" ? "alert" : "status"}">${icon(flash.kind === "bad" ? "alert" : "check")}<p>${esc(flash.text)}</p></div>`;
}

/** A multi-line code sample with a copy button. */
export function codeBlock(text: string): string {
  return `<div class="code"><pre><code>${esc(text)}</code></pre><button class="copy" type="button" data-copy aria-label="Copy code">${icon("copy")}Copy</button></div>`;
}

/** A single value with a copy button, like an MCP URL. */
export function urlBox(text: string, id: string): string {
  const breakable = esc(text).replace(/(?<=[^/:])\//g, "<wbr>/").replace(/\./g, ".<wbr>");
  return `<div class="urlbox"><code id="${esc(id)}">${breakable}</code><button class="copy" type="button" data-copy="${esc(id)}" aria-label="Copy ${esc(text)}">${icon("copy")}Copy</button></div>`;
}

/** A labelled input with hint and inline error slot. */
export function field(f: { id: string; name: string; label: string; type?: string; required?: boolean; optional?: boolean; placeholder?: string; hint?: string; autocomplete?: string; maxlength?: number; value?: string }): string {
  const describedBy = [f.hint ? `${f.id}-hint` : "", `${f.id}-err`].filter(Boolean).join(" ");
  const plain = f.label.replace(/\s*\(optional[^)]*\)\s*$/i, "");
  const optNote = f.label.match(/\((optional[^)]*)\)\s*$/i)?.[1];
  return `<div class="field"><label for="${esc(f.id)}">${esc(plain)}${f.optional || optNote ? ` <span class="opt">(${esc(optNote ?? "optional")})</span>` : ""}</label>
<input id="${esc(f.id)}" name="${esc(f.name)}" type="${esc(f.type ?? "text")}"${f.required ? " required" : ""} data-label="${esc(plain)}" autocomplete="${esc(f.autocomplete ?? "off")}" spellcheck="false" aria-describedby="${describedBy}"${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ""}${f.maxlength ? ` maxlength="${f.maxlength}"` : ""}${f.value ? ` value="${esc(f.value)}"` : ""}>
${f.hint ? `<p class="hint" id="${esc(f.id)}-hint">${esc(f.hint)}</p>` : ""}<p class="err" id="${esc(f.id)}-err" aria-live="polite"></p></div>`;
}

export function page(title: string, body: string, opts: PageOpts = {}): string {
  const cur = (href: string) => (opts.current === href ? ' aria-current="page"' : "");
  const nav = opts.user
    ? `<a href="/dashboard"${cur("/dashboard")}>Dashboard</a><a href="/docs"${cur("/docs")}>Docs</a><form class="inline" method="post" action="/logout"><button class="linkbtn" type="submit">Sign out</button></form>`
    : `<a href="/docs"${cur("/docs")}>Docs</a><a class="cta" href="/#signin">Sign in</a>`;
  const flash = opts.flash ? `<div class="wrap${opts.narrow ? " narrow" : ""}">${flashHtml(opts.flash)}</div>` : "";
  const description = opts.description ?? DEFAULT_DESCRIPTION;
  const social = opts.canonical
    ? `<link rel="canonical" href="${esc(opts.canonical)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="CampusLoop MCPs">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(opts.canonical)}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${opts.noindex ? `<meta name="robots" content="noindex">\n` : ""}${social}
<meta name="theme-color" content="#f5f2ea" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#121110" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONT_CSS}">
<script>document.documentElement.classList.add('js')</script>
<style>${CSS}</style>
${opts.head ?? ""}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap"><a class="brand" href="/" aria-label="CampusLoop MCPs home">${LOGO}<span>CampusLoop MCPs</span></a><nav aria-label="Main">${nav}</nav></div></header>
${flash}
<main id="main">${body}</main>
<footer class="site"><div class="wrap"><p>Open source. Part of <a href="https://campusloop.space/products">CampusLoop</a>.</p><nav aria-label="Footer"><a href="/docs">Docs</a><a href="https://campusloop.space/products">CampusLoop products</a><a href="https://github.com/campusloop-space/mcps">${icon("github")}GitHub</a></nav></div></footer>
<script>${SCRIPT}</script>
</body>
</html>`;
}

export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#2944c4"/><path d="M9 21.5V10.5l7 6.2 7-6.2v11" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export function html(body: string, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "same-origin");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; form-action 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'; script-src 'unsafe-inline'"
  );
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", "no-store");
  return new Response(body, { ...init, headers });
}
