import { z } from "zod";
import { readJson, toolFor, type Provider, type ToolContext } from "./types";

type ThreadsCreds = { access_token: string; user_id?: string; username?: string };
type Ctx = ToolContext<ThreadsCreds>;

export const THREADS_API = "https://graph.threads.net/v1.0";
const POST_FIELDS = "id,text,permalink,timestamp,media_type,media_url,shortcode,is_quote_post,has_replies,username";

export async function threads(ctx: Ctx, method: "GET" | "POST" | "DELETE", path: string, params: Record<string, string | number | boolean | undefined> = {}) {
  const url = new URL(THREADS_API + path);
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === "") continue;
    if (method === "POST") form.set(k, String(v));
    else url.searchParams.set(k, String(v));
  }
  url.searchParams.set("access_token", ctx.creds.access_token);
  const res = await ctx.fetch(url.toString(), {
    method,
    headers: method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : undefined,
    body: method === "POST" ? form.toString() : undefined,
  });
  return readJson(res, `Threads ${method} ${path}`);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Polls a media container until Threads finishes processing it (images/videos). */
export async function waitForContainer(ctx: Ctx, id: string, opts = { tries: 10, delayMs: 3000 }): Promise<void> {
  for (let i = 0; i < opts.tries; i++) {
    const s = await threads(ctx, "GET", `/${id}`, { fields: "status,error_message" });
    if (s.status === "FINISHED" || s.status === "PUBLISHED") return;
    if (s.status === "ERROR" || s.status === "EXPIRED") throw new Error(`Threads container ${id} ${s.status}: ${s.error_message ?? ""}`);
    await wait(opts.delayMs);
  }
  throw new Error(`Threads container ${id} is still processing; try publish_container later with this id.`);
}

/** Two-step publish: create a container, wait if it has media, then publish it. */
export async function publish(
  ctx: Ctx,
  container: Record<string, string | number | boolean | undefined>,
  opts: { poll?: boolean; delayMs?: number } = {}
): Promise<{ id: string; permalink?: string; container_id: string }> {
  const created = await threads(ctx, "POST", "/me/threads", container);
  if (opts.poll) await waitForContainer(ctx, created.id, { tries: 10, delayMs: opts.delayMs ?? 3000 });
  const published = await threads(ctx, "POST", "/me/threads_publish", { creation_id: created.id });
  let permalink: string | undefined;
  try {
    permalink = (await threads(ctx, "GET", `/${published.id}`, { fields: "permalink" })).permalink;
  } catch {
    // Permalink is a nicety.
  }
  return { id: published.id, permalink, container_id: created.id };
}

const tool = toolFor<ThreadsCreds>();
const limit = z.number().int().min(1).max(100).optional();
const after = z.string().optional().describe("Pagination cursor (paging.cursors.after)");
const postId = z.string().describe("Threads media id");
const extras = {
  reply_control: z.enum(["everyone", "accounts_you_follow", "mentioned_only", "parent_post_author_only", "followers_only"]).optional(),
  topic_tag: z.string().optional().describe("One topic tag for the post (no #)"),
};

export const threadsProvider: Provider<ThreadsCreds> = {
  id: "threads",
  name: "Threads",
  blurb: "Publish text, image and carousel posts, reply, quote, read replies and insights on Threads.",
  setup: `Create an app at <a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener">developers.facebook.com</a> with the <b>Access the Threads API</b> use case. Add your Threads account as a tester (Threads app: Settings, Account, Website permissions, Invites), then generate a user token in the app's <b>Threads API</b> settings or with the
<a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noopener">Graph API Explorer</a> (host graph.threads.net) with scopes threads_basic, threads_content_publish, threads_manage_replies, threads_read_replies, threads_manage_insights and optionally threads_keyword_search.
Exchange it for a long-lived token (60 days); the <code>refresh_token</code> tool extends it.`,
  notes: ["Threads allows 250 posts and 1000 replies per 24 hours.", "Keyword search needs the threads_keyword_search permission; without app review it only finds your own posts."],
  fields: [{ key: "access_token", label: "Long-lived Threads access token", type: "password", required: true }],
  async test(ctx) {
    const me = await threads(ctx, "GET", "/me", { fields: "id,username" });
    return { label: `@${me.username}`, creds: { ...ctx.creds, user_id: me.id, username: me.username } };
  },
  tools: [
    tool({
      name: "me",
      description: "Your Threads profile.",
      input: {},
      readOnly: true,
      run: async (_a, ctx) => threads(ctx, "GET", "/me", { fields: "id,username,name,threads_profile_picture_url,threads_biography,is_verified" }),
    }),
    tool({
      name: "publish_text",
      description: "Publish a text post (max 500 characters). A link in the text gets a preview; link_attachment sets it explicitly.",
      input: { text: z.string().min(1).max(500), link_attachment: z.string().url().optional(), quote_post_id: z.string().optional(), ...extras },
      run: async ({ text, link_attachment, quote_post_id, reply_control, topic_tag }, ctx) =>
        publish(ctx, { media_type: "TEXT", text, link_attachment, quote_post_id, reply_control, topic_tag }),
    }),
    tool({
      name: "publish_image",
      description: "Publish an image post from a public image URL (JPEG/PNG), with optional text.",
      input: { image_url: z.string().url(), text: z.string().max(500).optional(), alt_text: z.string().optional(), ...extras },
      run: async ({ image_url, text, alt_text, reply_control, topic_tag }, ctx) =>
        publish(ctx, { media_type: "IMAGE", image_url, text, alt_text, reply_control, topic_tag }, { poll: true }),
    }),
    tool({
      name: "publish_video",
      description: "Publish a video post from a public video URL. Processing can take a minute.",
      input: { video_url: z.string().url(), text: z.string().max(500).optional(), ...extras },
      run: async ({ video_url, text, reply_control, topic_tag }, ctx) =>
        publish(ctx, { media_type: "VIDEO", video_url, text, reply_control, topic_tag }, { poll: true, delayMs: 5000 }),
    }),
    tool({
      name: "publish_carousel",
      description: "Publish a carousel of 2-20 images/videos from public URLs.",
      input: {
        items: z.array(z.object({ image_url: z.string().url().optional(), video_url: z.string().url().optional() })).min(2).max(20),
        text: z.string().max(500).optional(),
        ...extras,
      },
      run: async ({ items, text, reply_control, topic_tag }, ctx) => {
        const children: string[] = [];
        for (const it of items) {
          const c = await threads(ctx, "POST", "/me/threads", {
            media_type: it.video_url ? "VIDEO" : "IMAGE",
            image_url: it.image_url,
            video_url: it.video_url,
            is_carousel_item: true,
          });
          children.push(c.id);
        }
        for (const id of children) await waitForContainer(ctx, id);
        return publish(ctx, { media_type: "CAROUSEL", children: children.join(","), text, reply_control, topic_tag }, { poll: true });
      },
    }),
    tool({
      name: "publish_container",
      description: "Publish a container created earlier that was still processing.",
      input: { container_id: z.string() },
      run: async ({ container_id }, ctx) => threads(ctx, "POST", "/me/threads_publish", { creation_id: container_id }),
    }),
    tool({
      name: "reply",
      description: "Reply to a Threads post or reply.",
      input: { reply_to_id: postId, text: z.string().min(1).max(500), image_url: z.string().url().optional() },
      run: async ({ reply_to_id, text, image_url }, ctx) =>
        publish(ctx, { media_type: image_url ? "IMAGE" : "TEXT", text, image_url, reply_to_id }, { poll: Boolean(image_url) }),
    }),
    tool({
      name: "list_threads",
      description: "Your recent posts with like/reply counts.",
      input: { limit, after, since: z.string().optional().describe("ISO date or unix time"), until: z.string().optional() },
      readOnly: true,
      run: async ({ limit, after, since, until }, ctx) => threads(ctx, "GET", "/me/threads", { fields: POST_FIELDS, limit: limit ?? 25, after, since, until }),
    }),
    tool({
      name: "get_post",
      description: "One Threads post.",
      input: { id: postId },
      readOnly: true,
      run: async ({ id }, ctx) => threads(ctx, "GET", `/${id}`, { fields: POST_FIELDS }),
    }),
    tool({
      name: "get_replies",
      description: "Direct replies to a post, or the whole conversation.",
      input: { id: postId, conversation: z.boolean().optional().describe("true = all nested replies"), reverse: z.boolean().optional() },
      readOnly: true,
      run: async ({ id, conversation, reverse }, ctx) =>
        threads(ctx, "GET", `/${id}/${conversation ? "conversation" : "replies"}`, {
          fields: "id,text,username,permalink,timestamp,has_replies,hide_status,root_post,replied_to",
          reverse: reverse ?? false,
        }),
    }),
    tool({
      name: "my_replies",
      description: "Replies you have posted.",
      input: { limit, after },
      readOnly: true,
      run: async ({ limit, after }, ctx) => threads(ctx, "GET", "/me/replies", { fields: "id,text,permalink,timestamp,replied_to", limit: limit ?? 25, after }),
    }),
    tool({
      name: "hide_reply",
      description: "Hide or unhide a reply to one of your posts.",
      input: { reply_id: postId, hide: z.boolean() },
      run: async ({ reply_id, hide }, ctx) => threads(ctx, "POST", `/${reply_id}/manage_reply`, { hide }),
    }),
    tool({
      name: "post_insights",
      description: "Views, likes, replies, reposts, quotes and shares of a post.",
      input: { id: postId },
      readOnly: true,
      run: async ({ id }, ctx) => threads(ctx, "GET", `/${id}/insights`, { metric: "views,likes,replies,reposts,quotes,shares" }),
    }),
    tool({
      name: "account_insights",
      description: "Account totals: views, likes, replies, reposts, quotes, followers.",
      input: { since: z.string().optional().describe("Unix time"), until: z.string().optional() },
      readOnly: true,
      run: async ({ since, until }, ctx) =>
        threads(ctx, "GET", "/me/threads_insights", { metric: "views,likes,replies,reposts,quotes,followers_count", since, until }),
    }),
    tool({
      name: "keyword_search",
      description: "Search public posts by keyword or topic tag (needs threads_keyword_search).",
      input: { q: z.string().min(1), search_type: z.enum(["TOP", "RECENT"]).optional(), search_mode: z.enum(["KEYWORD", "TAG"]).optional(), limit },
      readOnly: true,
      run: async ({ q, search_type, search_mode, limit }, ctx) =>
        threads(ctx, "GET", "/keyword_search", { q, search_type, search_mode, limit: limit ?? 25, fields: "id,text,username,permalink,timestamp,media_type" }),
    }),
    tool({
      name: "delete_post",
      description: "Delete one of your posts.",
      input: { id: postId },
      destructive: true,
      run: async ({ id }, ctx) => threads(ctx, "DELETE", `/${id}`),
    }),
    tool({
      name: "publishing_limit",
      description: "How many posts and replies you can still publish in the current 24h window.",
      input: {},
      readOnly: true,
      run: async (_a, ctx) => threads(ctx, "GET", "/me/threads_publishing_limit", { fields: "quota_usage,config,reply_quota_usage,reply_config" }),
    }),
    tool({
      name: "refresh_token",
      description: "Extend the long-lived access token by 60 days (token must be at least 24h old). The new token is saved automatically.",
      input: {},
      run: async (_a, ctx) => {
        const url = new URL("https://graph.threads.net/refresh_access_token");
        url.searchParams.set("grant_type", "th_refresh_token");
        url.searchParams.set("access_token", ctx.creds.access_token);
        const body = await readJson(await ctx.fetch(url.toString()), "Threads token refresh");
        await ctx.save({ ...ctx.creds, access_token: body.access_token });
        return { expires_in_days: Math.round(Number(body.expires_in) / 86400) };
      },
    }),
  ],
};
