import { z } from "zod";
import { readJson, toolFor, type Provider, type ToolContext } from "./types";

type IgCreds = { access_token: string; ig_user_id?: string; host?: string; graph_version?: string; username?: string };
type Ctx = ToolContext<IgCreds>;

export const DEFAULT_GRAPH_VERSION = "v23.0";

function base(c: IgCreds): string {
  const host = c.host === "graph.facebook.com" ? "graph.facebook.com" : "graph.instagram.com";
  return `https://${host}/${c.graph_version || DEFAULT_GRAPH_VERSION}`;
}

export async function ig(ctx: Ctx, method: "GET" | "POST" | "DELETE", path: string, params: Record<string, string | number | boolean | undefined> = {}) {
  const url = new URL(base(ctx.creds) + path);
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
  return readJson(res, `Instagram ${method} ${path}`);
}

async function userId(ctx: Ctx): Promise<string> {
  if (ctx.creds.ig_user_id) return ctx.creds.ig_user_id;
  const me = await ig(ctx, "GET", "/me", { fields: "user_id,username" });
  const id = String(me.user_id ?? me.id);
  const next = { ...ctx.creds, ig_user_id: id, username: me.username };
  ctx.creds = next;
  await ctx.save(next);
  return id;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitForMedia(ctx: Ctx, id: string, tries = 20, delayMs = 3000): Promise<void> {
  for (let i = 0; i < tries; i++) {
    const s = await ig(ctx, "GET", `/${id}`, { fields: "status_code,status" });
    if (s.status_code === "FINISHED" || s.status_code === "PUBLISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error(`Instagram container ${id} ${s.status_code}: ${s.status ?? ""}`);
    await wait(delayMs);
  }
  throw new Error(`Instagram container ${id} is still processing; call publish_container with it later.`);
}

async function publishContainer(ctx: Ctx, creationId: string) {
  const uid = await userId(ctx);
  const res = await ig(ctx, "POST", `/${uid}/media_publish`, { creation_id: creationId });
  let permalink: string | undefined;
  try {
    permalink = (await ig(ctx, "GET", `/${res.id}`, { fields: "permalink" })).permalink;
  } catch {
    // optional
  }
  return { id: res.id, permalink };
}

const tool = toolFor<IgCreds>();
const limit = z.number().int().min(1).max(100).optional();
const after = z.string().optional().describe("Pagination cursor (paging.cursors.after)");
const MEDIA_FIELDS = "id,caption,media_type,media_url,permalink,timestamp,like_count,comments_count,thumbnail_url";

export const instagram: Provider<IgCreds> = {
  id: "instagram",
  name: "Instagram",
  blurb: "Publish images, carousels and reels, read and reply to comments, and see insights for a professional account.",
  setup: `Needs an Instagram <b>Business or Creator</b> account. Create an app at <a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener">developers.facebook.com</a> with the <b>Instagram API</b> use case (Instagram Login), add your account as a tester, and generate a token in the app dashboard with
instagram_business_basic, instagram_business_content_publish, instagram_business_manage_comments and instagram_business_manage_insights. That token works with host graph.instagram.com.
If you use Facebook Login instead, pick host graph.facebook.com and fill in the Instagram business account id.`,
  notes: ["Instagram allows 100 API-published posts per 24 hours.", "Media must be at a public URL (JPEG for images). Tokens last 60 days."],
  fields: [
    { key: "access_token", label: "Access token", type: "password", required: true },
    { key: "ig_user_id", label: "Instagram user id (optional with Instagram Login)" },
    { key: "host", label: "API host", placeholder: "graph.instagram.com", help: "graph.instagram.com (Instagram Login) or graph.facebook.com (Facebook Login)" },
    { key: "graph_version", label: "Graph API version (optional)", placeholder: DEFAULT_GRAPH_VERSION },
  ],
  async test(ctx) {
    const uid = await userId(ctx);
    const me = await ig(ctx, "GET", `/${uid}`, { fields: "username" });
    return { label: `@${me.username}`, creds: { ...ctx.creds, ig_user_id: uid, username: me.username } };
  },
  tools: [
    tool({
      name: "profile",
      description: "Your account: username, bio, followers, media count.",
      input: {},
      readOnly: true,
      run: async (_a, ctx) =>
        ig(ctx, "GET", `/${await userId(ctx)}`, { fields: "id,username,name,biography,followers_count,follows_count,media_count,profile_picture_url,website" }),
    }),
    tool({
      name: "list_media",
      description: "Your recent posts with like and comment counts.",
      input: { limit, after },
      readOnly: true,
      run: async ({ limit, after }, ctx) => ig(ctx, "GET", `/${await userId(ctx)}/media`, { fields: MEDIA_FIELDS, limit: limit ?? 25, after }),
    }),
    tool({
      name: "publish_image",
      description: "Publish a single image post from a public JPEG URL.",
      input: { image_url: z.string().url(), caption: z.string().max(2200).optional(), alt_text: z.string().optional() },
      run: async ({ image_url, caption, alt_text }, ctx) => {
        const c = await ig(ctx, "POST", `/${await userId(ctx)}/media`, { image_url, caption, alt_text });
        await waitForMedia(ctx, c.id, 10, 2000);
        return publishContainer(ctx, c.id);
      },
    }),
    tool({
      name: "publish_carousel",
      description: "Publish a carousel of 2-10 images/videos from public URLs.",
      input: { items: z.array(z.object({ image_url: z.string().url().optional(), video_url: z.string().url().optional() })).min(2).max(10), caption: z.string().max(2200).optional() },
      run: async ({ items, caption }, ctx) => {
        const uid = await userId(ctx);
        const children: string[] = [];
        for (const it of items) {
          const c = await ig(ctx, "POST", `/${uid}/media`, {
            is_carousel_item: true,
            image_url: it.image_url,
            video_url: it.video_url,
            media_type: it.video_url ? "VIDEO" : undefined,
          });
          children.push(c.id);
        }
        for (const id of children) await waitForMedia(ctx, id);
        const parent = await ig(ctx, "POST", `/${uid}/media`, { media_type: "CAROUSEL", children: children.join(","), caption });
        await waitForMedia(ctx, parent.id);
        return publishContainer(ctx, parent.id);
      },
    }),
    tool({
      name: "publish_reel",
      description: "Publish a reel from a public video URL (MP4). Processing can take a minute or more.",
      input: { video_url: z.string().url(), caption: z.string().max(2200).optional(), share_to_feed: z.boolean().optional(), cover_url: z.string().url().optional() },
      run: async ({ video_url, caption, share_to_feed, cover_url }, ctx) => {
        const c = await ig(ctx, "POST", `/${await userId(ctx)}/media`, { media_type: "REELS", video_url, caption, share_to_feed, cover_url });
        await waitForMedia(ctx, c.id, 25, 4000);
        return publishContainer(ctx, c.id);
      },
    }),
    tool({
      name: "publish_container",
      description: "Publish a media container that was still processing earlier.",
      input: { container_id: z.string() },
      run: async ({ container_id }, ctx) => publishContainer(ctx, container_id),
    }),
    tool({
      name: "get_comments",
      description: "Comments on one of your posts, with replies.",
      input: { media_id: z.string(), limit, after },
      readOnly: true,
      run: async ({ media_id, limit, after }, ctx) =>
        ig(ctx, "GET", `/${media_id}/comments`, { fields: "id,text,username,timestamp,like_count,replies{id,text,username,timestamp}", limit: limit ?? 50, after }),
    }),
    tool({
      name: "reply_comment",
      description: "Reply to a comment on your post.",
      input: { comment_id: z.string(), message: z.string().min(1).max(2200) },
      run: async ({ comment_id, message }, ctx) => ig(ctx, "POST", `/${comment_id}/replies`, { message }),
    }),
    tool({
      name: "comment",
      description: "Add a top-level comment on one of your posts.",
      input: { media_id: z.string(), message: z.string().min(1).max(2200) },
      run: async ({ media_id, message }, ctx) => ig(ctx, "POST", `/${media_id}/comments`, { message }),
    }),
    tool({
      name: "hide_comment",
      description: "Hide or unhide a comment on your post.",
      input: { comment_id: z.string(), hide: z.boolean() },
      run: async ({ comment_id, hide }, ctx) => ig(ctx, "POST", `/${comment_id}`, { hide }),
    }),
    tool({
      name: "media_insights",
      description: "Reach, views, likes, comments, saves and shares for a post.",
      input: { media_id: z.string(), metrics: z.string().optional().describe("Comma list, default reach,views,likes,comments,saved,shares") },
      readOnly: true,
      run: async ({ media_id, metrics }, ctx) => ig(ctx, "GET", `/${media_id}/insights`, { metric: metrics ?? "reach,views,likes,comments,saved,shares" }),
    }),
    tool({
      name: "account_insights",
      description: "Account totals over a period: reach, views, profile views, follower changes.",
      input: {
        metrics: z.string().optional().describe("Default reach,views,accounts_engaged,total_interactions,follows_and_unfollows,profile_links_taps"),
        period: z.enum(["day", "week", "days_28"]).optional(),
        since: z.string().optional().describe("Unix time"),
        until: z.string().optional(),
      },
      readOnly: true,
      run: async ({ metrics, period, since, until }, ctx) =>
        ig(ctx, "GET", `/${await userId(ctx)}/insights`, {
          metric: metrics ?? "reach,views,accounts_engaged,total_interactions,follows_and_unfollows,profile_links_taps",
          period: period ?? "day",
          metric_type: "total_value",
          since,
          until,
        }),
    }),
    tool({
      name: "publishing_limit",
      description: "API posts used in the last 24 hours (limit 100).",
      input: {},
      readOnly: true,
      run: async (_a, ctx) => ig(ctx, "GET", `/${await userId(ctx)}/content_publishing_limit`, { fields: "quota_usage,config" }),
    }),
    tool({
      name: "hashtag_top_media",
      description: "Top or recent public posts for a hashtag (Facebook Login host only; 30 unique hashtags per week).",
      input: { hashtag: z.string().describe("Without #"), recent: z.boolean().optional(), limit },
      readOnly: true,
      run: async ({ hashtag, recent, limit }, ctx) => {
        const uid = await userId(ctx);
        const found = await ig(ctx, "GET", "/ig_hashtag_search", { user_id: uid, q: hashtag.replace(/^#/, "") });
        const id = found?.data?.[0]?.id;
        if (!id) return [];
        return ig(ctx, "GET", `/${id}/${recent ? "recent_media" : "top_media"}`, {
          user_id: uid,
          fields: "id,caption,media_type,permalink,timestamp,like_count,comments_count",
          limit: limit ?? 25,
        });
      },
    }),
  ],
};
