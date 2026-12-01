import { z } from "zod";
import { oauth1Header } from "../lib/oauth1";
import { readJson, toolFor, str, type Provider, type ToolContext } from "./types";

type XCreds = {
  consumer_key: string;
  consumer_secret: string;
  access_token: string;
  access_token_secret: string;
  user_id?: string;
  username?: string;
};
type Ctx = ToolContext<XCreds>;

export const X_API = "https://api.x.com/2";

const TWEET_FIELDS = "created_at,public_metrics,conversation_id,in_reply_to_user_id,author_id,referenced_tweets,lang";

export async function xRequest(ctx: Ctx, method: string, path: string, opts: { query?: Record<string, string | undefined>; json?: unknown } = {}) {
  const url = new URL(X_API + path);
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== "") url.searchParams.set(k, v);
  const c = ctx.creds;
  const auth = await oauth1Header(
    { consumerKey: str(c.consumer_key), consumerSecret: str(c.consumer_secret), token: str(c.access_token), tokenSecret: str(c.access_token_secret) },
    method,
    url.toString()
  );
  const res = await ctx.fetch(url.toString(), {
    method,
    headers: { Authorization: auth, ...(opts.json !== undefined && { "Content-Type": "application/json" }) },
    body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined,
  });
  const body = await readJson(res, `X ${method} ${path}`);
  return body;
}

async function myId(ctx: Ctx): Promise<string> {
  if (ctx.creds.user_id) return ctx.creds.user_id;
  const me = await xRequest(ctx, "GET", "/users/me");
  const next = { ...ctx.creds, user_id: me.data.id, username: me.data.username };
  await ctx.save(next);
  ctx.creds = next;
  return me.data.id;
}

/** Accepts a tweet id or an x.com / twitter.com status URL. */
export function tweetId(input: string): string {
  const m = input.match(/status(?:es)?\/(\d+)/);
  if (m) return m[1];
  if (/^\d+$/.test(input.trim())) return input.trim();
  throw new Error(`Not a tweet id or URL: ${input}`);
}

const tool = toolFor<XCreds>();
const tweet = z.string().describe("Tweet id or https://x.com/user/status/... URL");
const max = z.number().int().min(5).max(100).optional().describe("Max results (5-100)");
const pagination = z.string().optional().describe("pagination_token / next_token from a previous call");

export const x: Provider<XCreds> = {
  id: "x",
  name: "X (Twitter)",
  blurb: "Post, reply, quote, like, repost and search on X with your own developer app keys.",
  setup: `Create a project and app at <a href="https://developer.x.com/en/portal/dashboard" target="_blank" rel="noopener">developer.x.com</a>.
In the app's <b>User authentication settings</b> set permissions to <b>Read and write</b>, then under <b>Keys and tokens</b> copy the API Key and Secret (consumer keys) and generate an Access Token and Secret for your account. Regenerate the access token after changing permissions.`,
  notes: [
    "The X Free tier allows about 500 posts per month and very few reads (search, timelines, mentions may return 429 or 403). Reading tools need the Basic tier or pay-per-use credits.",
    "Requests are signed with OAuth 1.0a using your keys; we never see your X password.",
  ],
  fields: [
    { key: "consumer_key", label: "API Key (consumer key)", required: true },
    { key: "consumer_secret", label: "API Key Secret", type: "password", required: true },
    { key: "access_token", label: "Access Token", required: true },
    { key: "access_token_secret", label: "Access Token Secret", type: "password", required: true },
  ],
  async test(ctx) {
    const me = await xRequest(ctx, "GET", "/users/me");
    return { label: `@${me.data.username}`, creds: { ...ctx.creds, user_id: me.data.id, username: me.data.username } };
  },
  tools: [
    tool({
      name: "me",
      description: "The authenticated X account (id, username, name, counts).",
      input: {},
      readOnly: true,
      run: async (_a, ctx) => xRequest(ctx, "GET", "/users/me", { query: { "user.fields": "description,public_metrics,created_at,verified" } }),
    }),
    tool({
      name: "create_post",
      description: "Publish a post (tweet). Max 280 characters on non-Premium accounts.",
      input: {
        text: z.string().min(1),
        replyTo: tweet.optional().describe("Reply to this tweet"),
        quote: tweet.optional().describe("Quote this tweet"),
      },
      run: async ({ text, replyTo, quote }, ctx) => {
        const body: Record<string, unknown> = { text };
        if (replyTo) body.reply = { in_reply_to_tweet_id: tweetId(replyTo) };
        if (quote) body.quote_tweet_id = tweetId(quote);
        const res = await xRequest(ctx, "POST", "/tweets", { json: body });
        const user = (ctx).creds.username ?? "i";
        return { id: res.data.id, text: res.data.text, url: `https://x.com/${user}/status/${res.data.id}` };
      },
    }),
    tool({
      name: "reply",
      description: "Reply to a tweet.",
      input: { tweet, text: z.string().min(1) },
      run: async ({ tweet, text }, ctx) =>
        (await xRequest(ctx, "POST", "/tweets", { json: { text, reply: { in_reply_to_tweet_id: tweetId(tweet) } } })).data,
    }),
    tool({
      name: "quote",
      description: "Quote a tweet with your own text.",
      input: { tweet, text: z.string().min(1) },
      run: async ({ tweet, text }, ctx) => (await xRequest(ctx, "POST", "/tweets", { json: { text, quote_tweet_id: tweetId(tweet) } })).data,
    }),
    tool({
      name: "create_thread",
      description: "Publish a thread: each item replies to the previous one.",
      input: { posts: z.array(z.string().min(1)).min(2).max(15) },
      run: async ({ posts }, ctx) => {
        const ids: string[] = [];
        for (const text of posts) {
          const body: Record<string, unknown> = { text };
          if (ids.length) body.reply = { in_reply_to_tweet_id: ids[ids.length - 1] };
          ids.push((await xRequest(ctx, "POST", "/tweets", { json: body })).data.id);
        }
        return ids;
      },
    }),
    tool({
      name: "delete_post",
      description: "Delete one of your tweets.",
      input: { tweet },
      destructive: true,
      run: async ({ tweet }, ctx) => xRequest(ctx, "DELETE", `/tweets/${tweetId(tweet)}`),
    }),
    tool({
      name: "like",
      description: "Like a tweet.",
      input: { tweet },
      run: async ({ tweet }, ctx) => xRequest(ctx, "POST", `/users/${await myId(ctx)}/likes`, { json: { tweet_id: tweetId(tweet) } }),
    }),
    tool({
      name: "unlike",
      description: "Remove your like from a tweet.",
      input: { tweet },
      run: async ({ tweet }, ctx) => xRequest(ctx, "DELETE", `/users/${await myId(ctx)}/likes/${tweetId(tweet)}`),
    }),
    tool({
      name: "repost",
      description: "Repost (retweet) a tweet.",
      input: { tweet },
      run: async ({ tweet }, ctx) => xRequest(ctx, "POST", `/users/${await myId(ctx)}/retweets`, { json: { tweet_id: tweetId(tweet) } }),
    }),
    tool({
      name: "unrepost",
      description: "Undo a repost.",
      input: { tweet },
      run: async ({ tweet }, ctx) => xRequest(ctx, "DELETE", `/users/${await myId(ctx)}/retweets/${tweetId(tweet)}`),
    }),
    tool({
      name: "get_post",
      description: "Fetch a tweet with its metrics.",
      input: { tweet },
      readOnly: true,
      run: async ({ tweet }, ctx) =>
        xRequest(ctx, "GET", `/tweets/${tweetId(tweet)}`, { query: { "tweet.fields": TWEET_FIELDS, expansions: "author_id", "user.fields": "username" } }),
    }),
    tool({
      name: "search_recent",
      description: "Search tweets from the last 7 days. Supports X query operators (from:, #tag, -is:retweet, lang:en). Needs a paid tier.",
      input: { query: z.string().min(1).max(512), max, next_token: pagination, sort_order: z.enum(["recency", "relevancy"]).optional() },
      readOnly: true,
      run: async ({ query, max, next_token, sort_order }, ctx) =>
        xRequest(ctx, "GET", "/tweets/search/recent", {
          query: {
            query,
            max_results: String(max ?? 10),
            next_token,
            sort_order,
            "tweet.fields": TWEET_FIELDS,
            expansions: "author_id",
            "user.fields": "username,name",
          },
        }),
    }),
    tool({
      name: "get_user",
      description: "Look up an account by username.",
      input: { username: z.string().describe("Username without @") },
      readOnly: true,
      run: async ({ username }, ctx) =>
        xRequest(ctx, "GET", `/users/by/username/${encodeURIComponent(username.replace(/^@/, ""))}`, {
          query: { "user.fields": "description,public_metrics,created_at,verified,url" },
        }),
    }),
    tool({
      name: "user_timeline",
      description: "Recent tweets by a user (default: you).",
      input: { username: z.string().optional(), max, pagination_token: pagination, exclude: z.array(z.enum(["replies", "retweets"])).optional() },
      readOnly: true,
      run: async ({ username, max, pagination_token, exclude }, ctx) => {
        const c = ctx;
        const id = username
          ? (await xRequest(c, "GET", `/users/by/username/${encodeURIComponent(username.replace(/^@/, ""))}`)).data.id
          : await myId(c);
        return xRequest(c, "GET", `/users/${id}/tweets`, {
          query: { max_results: String(max ?? 10), pagination_token, exclude: exclude?.join(","), "tweet.fields": TWEET_FIELDS },
        });
      },
    }),
    tool({
      name: "mentions",
      description: "Tweets that mention you.",
      input: { max, pagination_token: pagination, since_id: z.string().optional() },
      readOnly: true,
      run: async ({ max, pagination_token, since_id }, ctx) =>
        xRequest(ctx, "GET", `/users/${await myId(ctx)}/mentions`, {
          query: { max_results: String(max ?? 10), pagination_token, since_id, "tweet.fields": TWEET_FIELDS, expansions: "author_id", "user.fields": "username" },
        }),
    }),
  ],
};
