import { z } from "zod";
import { readJson, toolFor, type Provider, type ToolContext } from "./types";

type RedditCreds = {
  client_id: string;
  client_secret: string;
  username?: string;
  password?: string;
  refresh_token?: string;
  access_token?: string;
  expires_at?: number;
};
type Ctx = ToolContext<RedditCreds>;

export const REDDIT_TOKEN_URL = "https://www.reddit.com/api/v1/access_token";
export const REDDIT_API = "https://oauth.reddit.com";

export function userAgent(creds: RedditCreds): string {
  return `web:space.campusloop.mcps:v0.1 (by /u/${creds.username || "campusloop-mcps"})`;
}

/** Gets an access token with the password grant or a refresh token, cached in the stored creds. */
export async function redditToken(ctx: Ctx, force = false): Promise<string> {
  const c = ctx.creds;
  if (!force && c.access_token && (c.expires_at ?? 0) > Date.now() + 60_000) return c.access_token;
  const form = new URLSearchParams();
  if (c.refresh_token) {
    form.set("grant_type", "refresh_token");
    form.set("refresh_token", c.refresh_token);
  } else if (c.username && c.password) {
    form.set("grant_type", "password");
    form.set("username", c.username);
    form.set("password", c.password);
  } else {
    throw new Error("Reddit needs either username + password or a refresh token.");
  }
  const res = await ctx.fetch(REDDIT_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${c.client_id}:${c.client_secret ?? ""}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": userAgent(c),
    },
    body: form.toString(),
  });
  const body = await readJson(res, "Reddit token");
  if (!body?.access_token) throw new Error(`Reddit token failed: ${JSON.stringify(body).slice(0, 300)}`);
  const next = { ...c, access_token: body.access_token as string, expires_at: Date.now() + (Number(body.expires_in) || 3600) * 1000 };
  ctx.creds = next;
  await ctx.save(next);
  return next.access_token;
}

export async function reddit(ctx: Ctx, method: "GET" | "POST", path: string, params: Record<string, string | number | boolean | undefined> = {}) {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") clean[k] = String(v);
  const call = async (token: string) => {
    const url = new URL(REDDIT_API + path);
    if (method === "GET") {
      url.searchParams.set("raw_json", "1");
      for (const [k, v] of Object.entries(clean)) url.searchParams.set(k, v);
    }
    return ctx.fetch(url.toString(), {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "User-Agent": userAgent(ctx.creds),
        ...(method === "POST" && { "Content-Type": "application/x-www-form-urlencoded" }),
      },
      body: method === "POST" ? new URLSearchParams({ api_type: "json", ...clean }).toString() : undefined,
    });
  };
  let res = await call(await redditToken(ctx));
  if (res.status === 401) res = await call(await redditToken(ctx, true));
  const body = await readJson(res, `Reddit ${method} ${path}`);
  const errors = body?.json?.errors;
  if (Array.isArray(errors) && errors.length) throw new Error(`Reddit: ${errors.map((e: unknown[]) => e.join(" ")).join("; ")}`);
  return body;
}

/** Accepts t3_ fullname, bare id or a reddit.com permalink and returns the t3_ fullname. */
export function postFullname(input: string): string {
  const s = input.trim();
  if (/^t[13]_\w+$/.test(s)) return s;
  const m = s.match(/comments\/(\w+)/);
  if (m) return `t3_${m[1]}`;
  if (/^\w+$/.test(s)) return `t3_${s}`;
  throw new Error(`Not a Reddit post id or URL: ${input}`);
}

function slimPost(d: any) {
  return {
    id: d.name,
    subreddit: d.subreddit,
    title: d.title,
    author: d.author,
    score: d.score,
    comments: d.num_comments,
    url: `https://www.reddit.com${d.permalink}`,
    link: d.is_self ? undefined : d.url,
    text: d.selftext ? String(d.selftext).slice(0, 2000) : undefined,
    created: d.created_utc ? new Date(d.created_utc * 1000).toISOString() : undefined,
    flair: d.link_flair_text ?? undefined,
  };
}

function slimComment(d: any, depth: number): any {
  return {
    id: d.name,
    author: d.author,
    score: d.score,
    text: d.body,
    created: d.created_utc ? new Date(d.created_utc * 1000).toISOString() : undefined,
    replies:
      depth > 0 && d.replies?.data?.children
        ? d.replies.data.children.filter((c: any) => c.kind === "t1").map((c: any) => slimComment(c.data, depth - 1))
        : undefined,
  };
}

const listing = (body: any) => ({
  after: body?.data?.after ?? null,
  posts: (body?.data?.children ?? []).filter((c: any) => c.kind === "t3").map((c: any) => slimPost(c.data)),
});

const tool = toolFor<RedditCreds>();
const limit = z.number().int().min(1).max(100).optional().describe("Max items (1-100)");
const after = z.string().optional().describe("Pagination: the `after` value from a previous call");
const sub = z.string().describe("Subreddit name without r/");
const thing = z.string().describe("Post or comment fullname (t3_xxx / t1_xxx) or post URL");

export const redditProvider: Provider<RedditCreds> = {
  id: "reddit",
  name: "Reddit",
  blurb: "Search, read threads, post, comment, reply, vote and check your inbox on Reddit.",
  setup: `Go to <a href="https://www.reddit.com/prefs/apps" target="_blank" rel="noopener">reddit.com/prefs/apps</a>, click <b>create another app</b>, choose <b>script</b>, and use any redirect URI (e.g. https://mcps.campusloop.space/). The client id is the short string under the app name; the secret is labelled <b>secret</b>.
Enter your Reddit username and password (the account must be listed as a developer of the app), or a refresh token instead of the password. Accounts with two-factor login need a refresh token.`,
  notes: [
    "Reddit requires approval for new API apps under its Responsible Builder Policy. If token requests fail with 401/403, request API access from Reddit first.",
    "Free API limit: about 100 requests per minute per account. Follow each subreddit's rules on self-promotion.",
  ],
  fields: [
    { key: "client_id", label: "Client ID", required: true },
    { key: "client_secret", label: "Client secret", type: "password", required: true },
    { key: "username", label: "Reddit username", placeholder: "without u/" },
    { key: "password", label: "Reddit password", type: "password", help: "Used only to fetch tokens (password grant). Leave empty if you use a refresh token." },
    { key: "refresh_token", label: "Refresh token (optional)", type: "password" },
  ],
  async test(ctx) {
    const me = await reddit(ctx, "GET", "/api/v1/me");
    return { label: `u/${me.name}`, creds: { ...ctx.creds, username: ctx.creds.username || me.name } };
  },
  tools: [
    tool({
      name: "me",
      description: "Your Reddit account: name, karma, inbox count.",
      input: {},
      readOnly: true,
      run: async (_a, ctx) => {
        const me = await reddit(ctx, "GET", "/api/v1/me");
        return { name: me.name, link_karma: me.link_karma, comment_karma: me.comment_karma, inbox_count: me.inbox_count, created: me.created_utc };
      },
    }),
    tool({
      name: "search",
      description: "Search posts across Reddit or inside one subreddit.",
      input: {
        q: z.string().min(1),
        subreddit: sub.optional(),
        sort: z.enum(["relevance", "hot", "top", "new", "comments"]).optional(),
        t: z.enum(["hour", "day", "week", "month", "year", "all"]).optional().describe("Time window for sort=top"),
        limit,
        after,
      },
      readOnly: true,
      run: async ({ q, subreddit, sort, t, limit, after }, ctx) =>
        listing(
          await reddit(ctx, "GET", subreddit ? `/r/${subreddit}/search` : "/search", {
            q,
            sort,
            t,
            limit: limit ?? 25,
            after,
            restrict_sr: subreddit ? "true" : undefined,
            type: "link",
          })
        ),
    }),
    tool({
      name: "subreddit_posts",
      description: "Posts in a subreddit by hot, new, top or rising.",
      input: { subreddit: sub, sort: z.enum(["hot", "new", "top", "rising"]).optional(), t: z.enum(["hour", "day", "week", "month", "year", "all"]).optional(), limit, after },
      readOnly: true,
      run: async ({ subreddit, sort, t, limit, after }, ctx) =>
        listing(await reddit(ctx, "GET", `/r/${subreddit}/${sort ?? "hot"}`, { t, limit: limit ?? 25, after })),
    }),
    tool({
      name: "subreddit_info",
      description: "About a subreddit: description, subscribers and posting rules.",
      input: { subreddit: sub },
      readOnly: true,
      run: async ({ subreddit }, ctx) => {
        const [about, rules] = await Promise.all([
          reddit(ctx, "GET", `/r/${subreddit}/about`),
          reddit(ctx, "GET", `/r/${subreddit}/about/rules`).catch(() => null),
        ]);
        const d = about.data;
        return {
          name: d.display_name,
          title: d.title,
          description: d.public_description,
          subscribers: d.subscribers,
          active: d.accounts_active,
          over18: d.over18,
          submission_type: d.submission_type,
          rules: rules?.rules?.map((r: any) => ({ name: r.short_name, description: r.description })),
        };
      },
    }),
    tool({
      name: "read_thread",
      description: "A post with its comment tree.",
      input: { post: thing, depth: z.number().int().min(0).max(8).optional(), limit, sort: z.enum(["confidence", "top", "new", "controversial", "old", "qa"]).optional() },
      readOnly: true,
      run: async ({ post, depth, limit, sort }, ctx) => {
        const id = postFullname(post).slice(3);
        const body = await reddit(ctx, "GET", `/comments/${id}`, { depth: depth ?? 3, limit: limit ?? 50, sort });
        const p = body?.[0]?.data?.children?.[0]?.data;
        const comments = (body?.[1]?.data?.children ?? []).filter((c: any) => c.kind === "t1").map((c: any) => slimComment(c.data, depth ?? 3));
        return { post: p ? slimPost(p) : null, comments };
      },
    }),
    tool({
      name: "user_posts",
      description: "Recent posts and comments by a user (default: you).",
      input: { username: z.string().optional(), kind: z.enum(["overview", "submitted", "comments"]).optional(), limit, after },
      readOnly: true,
      run: async ({ username, kind, limit, after }, ctx) => {
        const name = username ?? (await reddit(ctx, "GET", "/api/v1/me")).name;
        const body = await reddit(ctx, "GET", `/user/${name}/${kind ?? "overview"}`, { limit: limit ?? 25, after });
        return {
          after: body?.data?.after ?? null,
          items: (body?.data?.children ?? []).map((c: any) => (c.kind === "t3" ? { type: "post", ...slimPost(c.data) } : { type: "comment", ...slimComment(c.data, 0), post: c.data.link_permalink })),
        };
      },
    }),
    tool({
      name: "submit_text",
      description: "Create a text (self) post in a subreddit.",
      input: { subreddit: sub, title: z.string().min(1).max(300), text: z.string().optional(), flair_id: z.string().optional(), nsfw: z.boolean().optional(), spoiler: z.boolean().optional() },
      run: async ({ subreddit, title, text, flair_id, nsfw, spoiler }, ctx) => {
        const res = await reddit(ctx, "POST", "/api/submit", { sr: subreddit, kind: "self", title, text: text ?? "", flair_id, nsfw, spoiler, resubmit: true });
        return res?.json?.data ?? res;
      },
    }),
    tool({
      name: "submit_link",
      description: "Create a link post in a subreddit.",
      input: { subreddit: sub, title: z.string().min(1).max(300), url: z.string().url(), flair_id: z.string().optional(), nsfw: z.boolean().optional() },
      run: async ({ subreddit, title, url, flair_id, nsfw }, ctx) => {
        const res = await reddit(ctx, "POST", "/api/submit", { sr: subreddit, kind: "link", title, url, flair_id, nsfw, resubmit: true });
        return res?.json?.data ?? res;
      },
    }),
    tool({
      name: "comment",
      description: "Comment on a post (Markdown supported).",
      input: { post: thing, text: z.string().min(1) },
      run: async ({ post, text }, ctx) => {
        const res = await reddit(ctx, "POST", "/api/comment", { thing_id: postFullname(post), text });
        const c = res?.json?.data?.things?.[0]?.data;
        return c ? { id: c.name, url: c.permalink ? `https://www.reddit.com${c.permalink}` : undefined } : res;
      },
    }),
    tool({
      name: "reply",
      description: "Reply to a comment (t1_ id) or a private message.",
      input: { parent: z.string().describe("Comment fullname t1_xxx or message fullname t4_xxx"), text: z.string().min(1) },
      run: async ({ parent, text }, ctx) => {
        const res = await reddit(ctx, "POST", "/api/comment", { thing_id: parent.trim(), text });
        const c = res?.json?.data?.things?.[0]?.data;
        return c ? { id: c.name, url: c.permalink ? `https://www.reddit.com${c.permalink}` : undefined } : res;
      },
    }),
    tool({
      name: "vote",
      description: "Upvote (1), downvote (-1) or clear (0) a vote on a post or comment.",
      input: { thing, dir: z.union([z.literal(1), z.literal(0), z.literal(-1)]) },
      run: async ({ thing, dir }, ctx) => {
        await reddit(ctx, "POST", "/api/vote", { id: thing.startsWith("t1_") ? thing : postFullname(thing), dir });
        return "Voted.";
      },
    }),
    tool({
      name: "delete",
      description: "Delete one of your posts or comments.",
      input: { thing },
      destructive: true,
      run: async ({ thing }, ctx) => {
        await reddit(ctx, "POST", "/api/del", { id: thing.startsWith("t1_") ? thing : postFullname(thing) });
        return "Deleted.";
      },
    }),
    tool({
      name: "inbox",
      description: "Your inbox: replies, mentions and messages.",
      input: { box: z.enum(["inbox", "unread", "messages", "comments", "selfreply", "mentions"]).optional(), limit, after },
      readOnly: true,
      run: async ({ box, limit, after }, ctx) => {
        const body = await reddit(ctx, "GET", `/message/${box ?? "inbox"}`, { limit: limit ?? 25, after });
        return {
          after: body?.data?.after ?? null,
          items: (body?.data?.children ?? []).map((c: any) => ({
            id: c.data.name,
            type: c.data.was_comment ? "comment" : "message",
            from: c.data.author,
            subject: c.data.subject,
            text: c.data.body,
            subreddit: c.data.subreddit,
            context: c.data.context ? `https://www.reddit.com${c.data.context}` : undefined,
            unread: c.data.new,
            created: c.data.created_utc ? new Date(c.data.created_utc * 1000).toISOString() : undefined,
          })),
        };
      },
    }),
    tool({
      name: "mark_read",
      description: "Mark inbox items as read (fullnames), or everything if none given.",
      input: { ids: z.array(z.string()).optional() },
      run: async ({ ids }, ctx) => {
        if (ids?.length) await reddit(ctx, "POST", "/api/read_message", { id: ids.join(",") });
        else await reddit(ctx, "POST", "/api/read_all_messages");
        return "Marked read.";
      },
    }),
    tool({
      name: "send_message",
      description: "Send a private message to a user.",
      input: { to: z.string().describe("Username without u/"), subject: z.string().min(1).max(100), text: z.string().min(1) },
      run: async ({ to, subject, text }, ctx) => {
        await reddit(ctx, "POST", "/api/compose", { to: to.replace(/^u\//, ""), subject, text });
        return "Sent.";
      },
    }),
  ],
};


