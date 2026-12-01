/**
 * Bluesky provider, ported from CampusLoop's stdio MCP (mcp/bluesky).
 * Logs in with a handle + app password. The session (access/refresh JWTs) is cached
 * in the encrypted credentials because Bluesky rate-limits logins (30 per 5 minutes).
 */
import { AtpAgent, type AtpSessionData, RichText } from "@atproto/api";
import { z } from "zod";
import { toolFor, type Provider, type ToolContext } from "./types";

type BskyCreds = { handle: string; app_password: string; service?: string; session?: AtpSessionData };
type Ctx = ToolContext<BskyCreds>;

const UA = "CampusLoopMCPs/1.0 (+https://mcps.campusloop.space)";
const agents = new WeakMap<object, Promise<AtpAgent>>();

export function getAgent(ctx: Ctx): Promise<AtpAgent> {
  let p = agents.get(ctx);
  if (!p) {
    p = login(ctx);
    agents.set(ctx, p);
  }
  return p;
}

async function login(ctx: Ctx): Promise<AtpAgent> {
  const { handle, app_password } = ctx.creds;
  if (!handle || !app_password) throw new Error("Bluesky needs a handle and an app password.");
  const agent = new AtpAgent({
    service: ctx.creds.service || "https://bsky.social",
    persistSession: (_evt, session) => {
      if (session) {
        ctx.creds = { ...ctx.creds, session };
        ctx.save(ctx.creds).catch(() => undefined);
      }
    },
  });
  const saved = ctx.creds.session;
  if (saved && (saved.handle === handle.replace(/^@/, "") || saved.email === handle)) {
    try {
      await agent.resumeSession(saved);
      return agent;
    } catch {
      // Expired refresh token: fall through to a fresh login.
    }
  }
  await agent.login({ identifier: handle.replace(/^@/, ""), password: app_password });
  return agent;
}

async function chatAgent(ctx: Ctx): Promise<AtpAgent> {
  return (await getAgent(ctx)).withProxy("bsky_chat", "did:web:api.bsky.chat") as AtpAgent;
}

async function myDid(ctx: Ctx): Promise<string> {
  const agent = await getAgent(ctx);
  if (!agent.session) throw new Error("Not logged in");
  return agent.session.did;
}

/** Accepts an at:// URI or a bsky.app post URL and returns the at:// URI. */
export async function toAtUri(ctx: Ctx | null, input: string): Promise<string> {
  if (input.startsWith("at://")) return input;
  const m = input.match(/bsky\.app\/profile\/([^/]+)\/post\/([^/?#]+)/);
  if (!m) throw new Error(`Not a post URI or bsky.app URL: ${input}`);
  let did = m[1];
  if (!did.startsWith("did:")) {
    if (!ctx) throw new Error("Handle resolution needs a session");
    did = (await (await getAgent(ctx)).resolveHandle({ handle: did })).data.did;
  }
  return `at://${did}/app.bsky.feed.post/${m[2]}`;
}

export function webUrl(uri: string, handle?: string): string {
  const m = uri.match(/^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/(.+)$/);
  return m ? `https://bsky.app/profile/${handle ?? m[1]}/post/${m[2]}` : uri;
}

async function postRef(ctx: Ctx, input: string): Promise<{ uri: string; cid: string }> {
  const agent = await getAgent(ctx);
  const uri = await toAtUri(ctx, input);
  const post = (await agent.getPosts({ uris: [uri] })).data.posts[0];
  if (!post) throw new Error(`Post not found: ${uri}`);
  return { uri: post.uri, cid: post.cid };
}

async function uploadImageFromUrl(ctx: Ctx, url: string): Promise<{ blob: unknown; mime: string } | null> {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) return null;
  const mime = (res.headers.get("content-type") || "image/jpeg").split(";")[0];
  if (!mime.startsWith("image/")) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > 976_000) return null; // Bluesky rejects image blobs over ~1 MB.
  const up = await (await getAgent(ctx)).uploadBlob(bytes, { encoding: mime });
  return { blob: up.data.blob, mime };
}

function decode(s: string): string {
  return s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
}

async function fetchPageMeta(url: string) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  const html = res.ok ? await res.text() : "";
  const meta = (prop: string) => {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`, "i");
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, "i");
    return decode(html.match(re)?.[1] ?? html.match(re2)?.[1] ?? "");
  };
  const image = meta("og:image");
  return {
    title: meta("og:title") || decode(html.match(/<title>([^<]*)<\/title>/i)?.[1] ?? "") || url,
    description: meta("og:description") || meta("description"),
    image: image ? new URL(image, url).toString() : null,
  };
}

interface ComposeInput {
  text: string;
  replyTo?: string;
  quote?: string;
  linkCard?: string;
  imageUrls?: string[];
  imageAlts?: string[];
  langs?: string[];
}

async function compose(ctx: Ctx, input: ComposeInput) {
  const agent = await getAgent(ctx);
  const rt = new RichText({ text: input.text });
  await rt.detectFacets(agent);
  if (rt.graphemeLength > 300) throw new Error(`Post is ${rt.graphemeLength} characters; the limit is 300.`);
  const record: Record<string, unknown> = { text: rt.text, facets: rt.facets, langs: input.langs ?? ["en"], createdAt: new Date().toISOString() };

  if (input.replyTo) {
    const parent = await postRef(ctx, input.replyTo);
    const thread = await agent.getPostThread({ uri: parent.uri, depth: 0, parentHeight: 0 });
    const node = thread.data.thread as { post?: { record?: { reply?: { root?: { uri: string; cid: string } } } } };
    record.reply = { root: node.post?.record?.reply?.root ?? parent, parent };
  }

  let media: Record<string, unknown> | undefined;
  if (input.imageUrls?.length) {
    const images = [];
    for (const [i, url] of input.imageUrls.slice(0, 4).entries()) {
      const up = await uploadImageFromUrl(ctx, url);
      if (up) images.push({ image: up.blob, alt: input.imageAlts?.[i] ?? "" });
    }
    if (images.length) media = { $type: "app.bsky.embed.images", images };
  } else if (input.linkCard) {
    const page = await fetchPageMeta(input.linkCard);
    const external: Record<string, unknown> = { uri: input.linkCard, title: page.title.slice(0, 300), description: page.description.slice(0, 1000) };
    if (page.image) {
      const thumb = await uploadImageFromUrl(ctx, page.image).catch(() => null);
      if (thumb) external.thumb = thumb.blob;
    }
    media = { $type: "app.bsky.embed.external", external };
  }

  if (input.quote) {
    const quoted = await postRef(ctx, input.quote);
    record.embed = media ? { $type: "app.bsky.embed.recordWithMedia", record: { record: quoted }, media } : { $type: "app.bsky.embed.record", record: quoted };
  } else if (media) {
    record.embed = media;
  }

  const res = await agent.post(record as Parameters<AtpAgent["post"]>[0]);
  return { uri: res.uri, cid: res.cid, url: webUrl(res.uri, agent.session?.handle) };
}

function slimPost(p: any) {
  return {
    uri: p.uri,
    cid: p.cid,
    url: webUrl(p.uri, p.author?.handle),
    author: p.author?.handle,
    text: p.record?.text,
    createdAt: p.record?.createdAt,
    likes: p.likeCount,
    reposts: p.repostCount,
    replies: p.replyCount,
    quotes: p.quoteCount,
    liked: Boolean(p.viewer?.like),
    reposted: Boolean(p.viewer?.repost),
  };
}

function slimActor(a: any) {
  return {
    did: a.did,
    handle: a.handle,
    name: a.displayName,
    description: a.description,
    followers: a.followersCount,
    following: a.followsCount,
    posts: a.postsCount,
    youFollow: Boolean(a.viewer?.following),
    followsYou: Boolean(a.viewer?.followedBy),
  };
}

const tool = toolFor<BskyCreds>();
const limit = z.number().int().min(1).max(100).optional().describe("Max items (1-100)");
const cursor = z.string().optional().describe("Pagination cursor from a previous call");
const actor = z.string().describe("Handle (alice.bsky.social) or DID");
const post = z.string().describe("Post at:// URI or https://bsky.app/profile/.../post/... URL");

export const bluesky: Provider<BskyCreds> = {
  id: "bluesky",
  name: "Bluesky",
  blurb: "Full Bluesky toolkit: posts, threads, replies, search, feeds, follows, lists, notifications and DMs.",
  setup: `Create an app password at <a href="https://bsky.app/settings/app-passwords" target="_blank" rel="noopener">bsky.app, Settings, Privacy and security, App passwords</a>. Tick <b>Allow access to your direct messages</b> if you want the DM tools. Never use your main password.`,
  notes: ["Bluesky limits logins to 30 per 5 minutes; the session is cached so normal use stays far below that."],
  fields: [
    { key: "handle", label: "Handle", required: true, placeholder: "you.bsky.social" },
    { key: "app_password", label: "App password", type: "password", required: true, placeholder: "xxxx-xxxx-xxxx-xxxx" },
    { key: "service", label: "PDS / service URL (optional)", placeholder: "https://bsky.social" },
  ],
  async test(ctx) {
    const agent = await getAgent(ctx);
    return { label: `@${agent.session?.handle ?? ctx.creds.handle}`, creds: { ...ctx.creds, session: agent.session } };
  },
  tools: [
    // Account
    tool({ name: "whoami", description: "The logged-in account's profile and counts.", input: {}, readOnly: true, run: async (_a, ctx) => slimActor((await (await getAgent(ctx)).getProfile({ actor: await myDid(ctx) })).data) }),
    tool({ name: "get_profile", description: "Any account's profile.", input: { actor }, readOnly: true, run: async ({ actor }, ctx) => slimActor((await (await getAgent(ctx)).getProfile({ actor })).data) }),
    tool({
      name: "update_profile",
      description: "Update the account's display name, bio, avatar or banner (image URLs).",
      input: { displayName: z.string().max(64).optional(), description: z.string().max(256).optional(), avatarUrl: z.string().url().optional(), bannerUrl: z.string().url().optional() },
      run: async ({ displayName, description, avatarUrl, bannerUrl }, ctx) => {
        const agent = await getAgent(ctx);
        const avatar = avatarUrl ? await uploadImageFromUrl(ctx, avatarUrl) : null;
        const banner = bannerUrl ? await uploadImageFromUrl(ctx, bannerUrl) : null;
        await agent.upsertProfile((old) => ({
          ...old,
          ...(displayName !== undefined && { displayName }),
          ...(description !== undefined && { description }),
          ...(avatar && { avatar: avatar.blob as never }),
          ...(banner && { banner: banner.blob as never }),
        }));
        return "Profile updated.";
      },
    }),
    // Posting
    tool({
      name: "create_post",
      description: "Publish a post (max 300 characters). Links, @mentions and #hashtags become clickable. Optional reply, quote, link card or up to 4 images.",
      input: {
        text: z.string().min(1),
        replyTo: post.optional(),
        quote: post.optional(),
        linkCard: z.string().url().optional().describe("URL to show as a preview card"),
        imageUrls: z.array(z.string().url()).max(4).optional(),
        imageAlts: z.array(z.string()).max(4).optional(),
        langs: z.array(z.string()).optional().describe('Language codes, default ["en"]'),
      },
      run: async (args, ctx) => compose(ctx, args),
    }),
    tool({
      name: "create_thread",
      description: "Publish a thread: each item becomes a reply to the one before. A link card can go on the first post.",
      input: { posts: z.array(z.string().min(1)).min(2).max(10), linkCard: z.string().url().optional() },
      run: async ({ posts, linkCard }, ctx) => {
        const out = [];
        let parent: string | undefined;
        for (const [i, text] of posts.entries()) {
          const res = await compose(ctx, { text, replyTo: parent, linkCard: i === 0 ? linkCard : undefined });
          out.push(res.url);
          parent = res.uri;
        }
        return out;
      },
    }),
    tool({
      name: "delete_post",
      description: "Delete one of your own posts.",
      input: { post },
      destructive: true,
      run: async ({ post }, ctx) => {
        await (await getAgent(ctx)).deletePost(await toAtUri(ctx, post));
        return "Deleted.";
      },
    }),
    tool({
      name: "like",
      description: "Like a post.",
      input: { post },
      run: async ({ post }, ctx) => {
        const ref = await postRef(ctx, post);
        return (await (await getAgent(ctx)).like(ref.uri, ref.cid)).uri;
      },
    }),
    tool({
      name: "unlike",
      description: "Remove your like from a post.",
      input: { post },
      run: async ({ post }, ctx) => {
        const agent = await getAgent(ctx);
        const view = (await agent.getPosts({ uris: [await toAtUri(ctx, post)] })).data.posts[0];
        if (!view?.viewer?.like) return "Not liked.";
        await agent.deleteLike(view.viewer.like);
        return "Unliked.";
      },
    }),
    tool({
      name: "repost",
      description: "Repost a post.",
      input: { post },
      run: async ({ post }, ctx) => {
        const ref = await postRef(ctx, post);
        return (await (await getAgent(ctx)).repost(ref.uri, ref.cid)).uri;
      },
    }),
    tool({
      name: "unrepost",
      description: "Undo a repost.",
      input: { post },
      run: async ({ post }, ctx) => {
        const agent = await getAgent(ctx);
        const view = (await agent.getPosts({ uris: [await toAtUri(ctx, post)] })).data.posts[0];
        if (!view?.viewer?.repost) return "Not reposted.";
        await agent.deleteRepost(view.viewer.repost);
        return "Repost removed.";
      },
    }),
    // Reading
    tool({
      name: "get_timeline",
      description: "Your home timeline.",
      input: { limit, cursor },
      readOnly: true,
      run: async ({ limit, cursor }, ctx) => {
        const res = await (await getAgent(ctx)).getTimeline({ limit: limit ?? 30, cursor });
        return { cursor: res.data.cursor, posts: res.data.feed.map((f) => slimPost(f.post)) };
      },
    }),
    tool({
      name: "get_author_feed",
      description: "Posts by one account.",
      input: { actor, limit, cursor, filter: z.enum(["posts_with_replies", "posts_no_replies", "posts_with_media", "posts_and_author_threads"]).optional() },
      readOnly: true,
      run: async ({ actor, limit, cursor, filter }, ctx) => {
        const res = await (await getAgent(ctx)).getAuthorFeed({ actor, limit: limit ?? 30, cursor, filter });
        return { cursor: res.data.cursor, posts: res.data.feed.map((f) => slimPost(f.post)) };
      },
    }),
    tool({
      name: "get_post_thread",
      description: "A post with its replies.",
      input: { post, depth: z.number().int().min(0).max(10).optional() },
      readOnly: true,
      run: async ({ post, depth }, ctx) => {
        const res = await (await getAgent(ctx)).getPostThread({ uri: await toAtUri(ctx, post), depth: depth ?? 3 });
        const walk = (node: any): any => (node?.post ? { ...slimPost(node.post), replies: (node.replies ?? []).map(walk) } : { blocked: true });
        return walk(res.data.thread);
      },
    }),
    tool({
      name: "get_posts",
      description: "Fetch up to 25 posts by URI or URL, with their counts.",
      input: { posts: z.array(z.string()).min(1).max(25) },
      readOnly: true,
      run: async ({ posts }, ctx) => {
        const uris = await Promise.all(posts.map((p: string) => toAtUri(ctx, p)));
        return (await (await getAgent(ctx)).getPosts({ uris })).data.posts.map(slimPost);
      },
    }),
    tool({
      name: "get_likes",
      description: "Who liked a post.",
      input: { post, limit, cursor },
      readOnly: true,
      run: async ({ post, limit, cursor }, ctx) => {
        const res = await (await getAgent(ctx)).getLikes({ uri: await toAtUri(ctx, post), limit: limit ?? 50, cursor });
        return { cursor: res.data.cursor, actors: res.data.likes.map((l) => slimActor(l.actor)) };
      },
    }),
    tool({
      name: "get_reposted_by",
      description: "Who reposted a post.",
      input: { post, limit, cursor },
      readOnly: true,
      run: async ({ post, limit, cursor }, ctx) => {
        const res = await (await getAgent(ctx)).getRepostedBy({ uri: await toAtUri(ctx, post), limit: limit ?? 50, cursor });
        return { cursor: res.data.cursor, actors: res.data.repostedBy.map(slimActor) };
      },
    }),
    tool({
      name: "get_quotes",
      description: "Posts that quote a post.",
      input: { post, limit, cursor },
      readOnly: true,
      run: async ({ post, limit, cursor }, ctx) => {
        const res = await (await getAgent(ctx)).app.bsky.feed.getQuotes({ uri: await toAtUri(ctx, post), limit: limit ?? 50, cursor });
        return { cursor: res.data.cursor, posts: res.data.posts.map(slimPost) };
      },
    }),
    tool({
      name: "search_posts",
      description: "Search public posts. Supports Bluesky syntax like from:handle, #tag, lang:en.",
      input: { q: z.string(), sort: z.enum(["top", "latest"]).optional(), limit, cursor, since: z.string().optional().describe("ISO date") },
      readOnly: true,
      run: async ({ q, sort, limit, cursor, since }, ctx) => {
        const res = await (await getAgent(ctx)).app.bsky.feed.searchPosts({ q, sort, limit: limit ?? 25, cursor, since });
        return { cursor: res.data.cursor, hits: res.data.hitsTotal, posts: res.data.posts.map(slimPost) };
      },
    }),
    tool({
      name: "search_users",
      description: "Search accounts by name, handle or bio.",
      input: { q: z.string(), limit, cursor },
      readOnly: true,
      run: async ({ q, limit, cursor }, ctx) => {
        const res = await (await getAgent(ctx)).searchActors({ q, limit: limit ?? 25, cursor });
        return { cursor: res.data.cursor, actors: res.data.actors.map(slimActor) };
      },
    }),
    tool({
      name: "get_feed",
      description: "Read a custom feed by its at:// feed generator URI.",
      input: { feed: z.string(), limit, cursor },
      readOnly: true,
      run: async ({ feed, limit, cursor }, ctx) => {
        const res = await (await getAgent(ctx)).app.bsky.feed.getFeed({ feed, limit: limit ?? 30, cursor });
        return { cursor: res.data.cursor, posts: res.data.feed.map((f) => slimPost(f.post)) };
      },
    }),
    tool({
      name: "search_feeds",
      description: "Find custom feeds by keyword (e.g. 'students', 'india').",
      input: { q: z.string(), limit },
      readOnly: true,
      run: async ({ q, limit }, ctx) => {
        const res = await (await getAgent(ctx)).app.bsky.unspecced.getPopularFeedGenerators({ query: q, limit: limit ?? 20 });
        return res.data.feeds.map((f) => ({ uri: f.uri, name: f.displayName, description: f.description, likes: f.likeCount }));
      },
    }),
    tool({
      name: "get_trending_topics",
      description: "Topics trending on Bluesky right now.",
      input: {},
      readOnly: true,
      run: async (_a, ctx) => (await (await getAgent(ctx)).app.bsky.unspecced.getTrendingTopics({})).data,
    }),
    // Social graph
    tool({
      name: "follow",
      description: "Follow an account.",
      input: { actor },
      run: async ({ actor }, ctx) => {
        const agent = await getAgent(ctx);
        const { did } = (await agent.getProfile({ actor })).data;
        return (await agent.follow(did)).uri;
      },
    }),
    tool({
      name: "unfollow",
      description: "Unfollow an account.",
      input: { actor },
      run: async ({ actor }, ctx) => {
        const agent = await getAgent(ctx);
        const prof = (await agent.getProfile({ actor })).data;
        if (!prof.viewer?.following) return "Not following.";
        await agent.deleteFollow(prof.viewer.following);
        return "Unfollowed.";
      },
    }),
    tool({
      name: "get_followers",
      description: "An account's followers (default: you).",
      input: { actor: actor.optional(), limit, cursor },
      readOnly: true,
      run: async ({ actor, limit, cursor }, ctx) => {
        const res = await (await getAgent(ctx)).getFollowers({ actor: actor ?? (await myDid(ctx)), limit: limit ?? 50, cursor });
        return { cursor: res.data.cursor, actors: res.data.followers.map(slimActor) };
      },
    }),
    tool({
      name: "get_follows",
      description: "Accounts someone follows (default: you).",
      input: { actor: actor.optional(), limit, cursor },
      readOnly: true,
      run: async ({ actor, limit, cursor }, ctx) => {
        const res = await (await getAgent(ctx)).getFollows({ actor: actor ?? (await myDid(ctx)), limit: limit ?? 50, cursor });
        return { cursor: res.data.cursor, actors: res.data.follows.map(slimActor) };
      },
    }),
    tool({
      name: "get_suggested_follows",
      description: "Accounts similar to a given account, or general suggestions.",
      input: { actor: actor.optional(), limit },
      readOnly: true,
      run: async ({ actor, limit }, ctx) => {
        const agent = await getAgent(ctx);
        if (actor) return (await agent.app.bsky.graph.getSuggestedFollowsByActor({ actor })).data.suggestions.map(slimActor);
        return (await agent.getSuggestions({ limit: limit ?? 25 })).data.actors.map(slimActor);
      },
    }),
    tool({
      name: "mute",
      description: "Mute an account.",
      input: { actor },
      run: async ({ actor }, ctx) => {
        await (await getAgent(ctx)).mute(actor);
        return "Muted.";
      },
    }),
    tool({
      name: "unmute",
      description: "Unmute an account.",
      input: { actor },
      run: async ({ actor }, ctx) => {
        await (await getAgent(ctx)).unmute(actor);
        return "Unmuted.";
      },
    }),
    tool({
      name: "block",
      description: "Block an account.",
      input: { actor },
      run: async ({ actor }, ctx) => {
        const agent = await getAgent(ctx);
        const { did } = (await agent.getProfile({ actor })).data;
        return (await agent.app.bsky.graph.block.create({ repo: await myDid(ctx) }, { subject: did, createdAt: new Date().toISOString() })).uri;
      },
    }),
    tool({
      name: "unblock",
      description: "Unblock an account.",
      input: { actor },
      run: async ({ actor }, ctx) => {
        const agent = await getAgent(ctx);
        const blockUri = (await agent.getProfile({ actor })).data.viewer?.blocking;
        if (!blockUri) return "Not blocked.";
        await agent.app.bsky.graph.block.delete({ repo: await myDid(ctx), rkey: blockUri.split("/").pop() as string });
        return "Unblocked.";
      },
    }),
    // Lists
    tool({
      name: "create_list",
      description: "Create a curated list (e.g. 'Indian college clubs') or a moderation list.",
      input: { name: z.string().max(64), description: z.string().max(300).optional(), purpose: z.enum(["curate", "moderation"]).optional() },
      run: async ({ name, description, purpose }, ctx) => {
        const agent = await getAgent(ctx);
        const res = await agent.app.bsky.graph.list.create(
          { repo: await myDid(ctx) },
          { name, description, purpose: purpose === "moderation" ? "app.bsky.graph.defs#modlist" : "app.bsky.graph.defs#curatelist", createdAt: new Date().toISOString() }
        );
        return res.uri;
      },
    }),
    tool({
      name: "add_to_list",
      description: "Add an account to one of your lists.",
      input: { list: z.string().describe("List at:// URI"), actor },
      run: async ({ list, actor }, ctx) => {
        const agent = await getAgent(ctx);
        const { did } = (await agent.getProfile({ actor })).data;
        return (await agent.app.bsky.graph.listitem.create({ repo: await myDid(ctx) }, { list, subject: did, createdAt: new Date().toISOString() })).uri;
      },
    }),
    tool({
      name: "get_lists",
      description: "Lists created by an account (default: you).",
      input: { actor: actor.optional() },
      readOnly: true,
      run: async ({ actor }, ctx) => {
        const res = await (await getAgent(ctx)).app.bsky.graph.getLists({ actor: actor ?? (await myDid(ctx)) });
        return res.data.lists.map((l) => ({ uri: l.uri, name: l.name, purpose: l.purpose, items: l.listItemCount }));
      },
    }),
    // Notifications
    tool({
      name: "get_notifications",
      description: "Your notifications: likes, reposts, follows, mentions, replies, quotes.",
      input: { limit, cursor, unreadOnly: z.boolean().optional() },
      readOnly: true,
      run: async ({ limit, cursor, unreadOnly }, ctx) => {
        const res = await (await getAgent(ctx)).listNotifications({ limit: limit ?? 40, cursor });
        const items = res.data.notifications
          .filter((n) => !unreadOnly || !n.isRead)
          .map((n) => ({ reason: n.reason, from: n.author.handle, uri: n.uri, text: (n.record as { text?: string })?.text, subject: n.reasonSubject, read: n.isRead, at: n.indexedAt }));
        return { cursor: res.data.cursor, notifications: items };
      },
    }),
    tool({ name: "count_unread_notifications", description: "Number of unread notifications.", input: {}, readOnly: true, run: async (_a, ctx) => (await (await getAgent(ctx)).countUnreadNotifications()).data.count }),
    tool({
      name: "mark_notifications_read",
      description: "Mark all notifications as read.",
      input: {},
      run: async (_a, ctx) => {
        await (await getAgent(ctx)).updateSeenNotifications();
        return "Marked read.";
      },
    }),
    // Direct messages
    tool({
      name: "list_conversations",
      description: "Your DM conversations (the app password needs DM access).",
      input: { limit, cursor },
      readOnly: true,
      run: async ({ limit, cursor }, ctx) => {
        const res = await (await chatAgent(ctx)).chat.bsky.convo.listConvos({ limit: limit ?? 30, cursor });
        return {
          cursor: res.data.cursor,
          convos: res.data.convos.map((c) => ({ id: c.id, members: c.members.map((m) => m.handle), unread: c.unreadCount, last: (c.lastMessage as { text?: string } | undefined)?.text })),
        };
      },
    }),
    tool({
      name: "get_messages",
      description: "Messages in one DM conversation.",
      input: { convoId: z.string(), limit, cursor },
      readOnly: true,
      run: async ({ convoId, limit, cursor }, ctx) => {
        const res = await (await chatAgent(ctx)).chat.bsky.convo.getMessages({ convoId, limit: limit ?? 30, cursor });
        return { cursor: res.data.cursor, messages: res.data.messages.map((m: any) => ({ id: m.id, from: m.sender?.did, text: m.text, at: m.sentAt })) };
      },
    }),
    tool({
      name: "send_dm",
      description: "Send a direct message to an account (only works if they accept DMs from you). Use for replies to people who wrote first, not cold outreach.",
      input: { actor, text: z.string().min(1).max(1000) },
      run: async ({ actor, text }, ctx) => {
        const chat = await chatAgent(ctx);
        const { did } = (await (await getAgent(ctx)).getProfile({ actor })).data;
        const convo = await chat.chat.bsky.convo.getConvoForMembers({ members: [did] });
        const res = await chat.chat.bsky.convo.sendMessage({ convoId: convo.data.convo.id, message: { text } });
        return { convoId: convo.data.convo.id, messageId: res.data.id };
      },
    }),
    // Growth helper
    tool({
      name: "post_stats",
      description: "Engagement on your recent posts, best first.",
      input: { limit },
      readOnly: true,
      run: async ({ limit }, ctx) => {
        const res = await (await getAgent(ctx)).getAuthorFeed({ actor: await myDid(ctx), limit: limit ?? 50, filter: "posts_no_replies" });
        const score = (p: ReturnType<typeof slimPost>) => (p.likes ?? 0) + (p.reposts ?? 0) * 2 + (p.replies ?? 0);
        return res.data.feed.map((f) => slimPost(f.post)).sort((a, b) => score(b) - score(a));
      },
    }),
  ],
};
