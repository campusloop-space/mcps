import type { Creds, ToolContext } from "../src/providers/types";

export interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

type Responder = (call: Call) => Response | Promise<Response>;

/** A fetch stand-in that records calls and answers from a route table (first match wins). */
export function mockFetch(routes: [RegExp | string, Responder][]) {
  const calls: Call[] = [];
  const fn = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((v, k) => (headers[k] = v));
    const body = init.body == null ? null : typeof init.body === "string" ? init.body : "[binary]";
    const call = { url, method: (init.method ?? "GET").toUpperCase(), headers, body };
    calls.push(call);
    const key = `${call.method} ${url}`;
    for (const [pattern, respond] of routes) {
      if (typeof pattern === "string" ? key.startsWith(pattern) : pattern.test(key)) return respond(call);
    }
    return new Response(JSON.stringify({ error: `no mock for ${key}` }), { status: 599 });
  };
  return { fetch: fn as typeof fetch, calls };
}

export const json = (data: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(data), { ...init, headers: { "Content-Type": "application/json", ...(init.headers ?? {}) } });

export function ctxFor<C extends Creds>(creds: C, f: typeof fetch) {
  const saved: C[] = [];
  const ctx: ToolContext<C> = {
    creds,
    save: async (next) => {
      saved.push(next);
    },
    fetch: f,
  };
  return { ctx, saved };
}

export function toolOf(provider: { tools: { name: string; run: (a: any, c: any) => Promise<unknown> }[] }, name: string) {
  const t = provider.tools.find((x) => x.name === name);
  if (!t) throw new Error(`no tool ${name}`);
  return t;
}
