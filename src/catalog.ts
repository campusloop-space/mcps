/**
 * Tool catalog for the router mode of /mcp.
 *
 * Listing every tool of every network on one endpoint does not scale: each
 * tool's name, description and JSON schema is sent to the model on every turn,
 * so 128 tools cost tens of thousands of tokens, make the model pick the wrong
 * tool more often, and break clients that cap the tool count (Cursor, some
 * OpenAI-based agents). Router mode exposes a fixed handful of meta-tools
 * instead (search, schema, run), the pattern Composio's meta-tools, GitHub's
 * dynamic toolsets and Anthropic's tool search use. Adding a network or a tool
 * changes the catalog, never the tool list the client sees.
 */
import { z } from "zod";
import type { Provider, ToolDef } from "./providers/types";

export interface CatalogEntry {
  /** Fully qualified name: <provider>_<tool>. */
  name: string;
  provider: string;
  providerName: string;
  tool: ToolDef;
  readOnly: boolean;
  destructive: boolean;
}

export function buildCatalog(providers: Provider<any>[]): CatalogEntry[] {
  return providers.flatMap((p) =>
    (p.tools as ToolDef[]).map((t) => ({
      name: `${p.id}_${t.name}`,
      provider: p.id,
      providerName: p.name,
      tool: t,
      readOnly: Boolean(t.readOnly),
      destructive: Boolean(t.destructive),
    }))
  );
}

/** Short words that carry no meaning for matching. */
const STOP = new Set(["a", "an", "the", "to", "of", "on", "in", "for", "my", "me", "and", "or", "with", "from", "by", "is", "it"]);

/** Common ways people describe an action, mapped to words tool names use. */
const SYNONYMS: Record<string, string[]> = {
  tweet: ["post", "create"],
  publish: ["post", "create"],
  write: ["post", "create"],
  share: ["post", "repost"],
  comment: ["reply", "comment"],
  dm: ["message", "dm", "conversation"],
  message: ["message", "dm"],
  find: ["search"],
  lookup: ["search", "get"],
  profile: ["profile", "whoami", "me"],
  account: ["profile", "whoami", "me"],
  stats: ["stats", "insights", "metrics"],
  analytics: ["insights", "stats"],
  remove: ["delete"],
  upvote: ["vote", "like"],
  favourite: ["like"],
  favorite: ["like"],
  feed: ["timeline", "feed"],
};

function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w));
}

/** Ranks tools for a plain-language query. Name hits weigh more than description hits. */
export function searchCatalog(
  catalog: CatalogEntry[],
  query: string,
  opts: { provider?: string; readOnly?: boolean; limit?: number } = {}
): CatalogEntry[] {
  const words = tokens(query).flatMap((w) => [w, ...(SYNONYMS[w] ?? [])]);
  const pool = catalog.filter(
    (e) => (!opts.provider || e.provider === opts.provider) && (opts.readOnly === undefined || e.readOnly === opts.readOnly)
  );
  if (words.length === 0) return pool.slice(0, opts.limit ?? 15);
  const scored = pool
    .map((e) => {
      const name = tokens(e.name);
      const desc = tokens(e.tool.description);
      let score = 0;
      for (const w of words) {
        if (w === e.provider || w === e.providerName.toLowerCase()) score += 4;
        if (name.includes(w)) score += 5;
        else if (name.some((n) => n.startsWith(w) || w.startsWith(n))) score += 2;
        if (desc.includes(w)) score += 1;
      }
      return { e, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name));
  return scored.slice(0, opts.limit ?? 15).map((s) => s.e);
}

export function toolJsonSchema(entry: CatalogEntry): unknown {
  return z.toJSONSchema(z.object(entry.tool.input), { unrepresentable: "any" });
}

/** Validates arguments against the tool's own schema; returns readable errors for the model. */
export function parseArgs(entry: CatalogEntry, args: unknown): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  const res = z.object(entry.tool.input).safeParse(args ?? {});
  if (res.success) return { ok: true, value: res.data as Record<string, unknown> };
  const issues = res.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
  return { ok: false, error: `Invalid arguments for ${entry.name}: ${issues}. Call get_tool_schema for the exact shape.` };
}
