/** Small providers: Mastodon, Telegram bots and Discord webhooks. */
import { z } from "zod";
import { readJson, toolFor, type Provider } from "./types";

// ── Mastodon ─────────────────────────────────────────────────────────────

type MastoCreds = { instance: string; access_token: string };

function mastoBase(c: MastoCreds): string {
  const host = c.instance.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return `https://${host}`;
}

async function masto(ctx: { creds: MastoCreds; fetch: typeof fetch }, method: string, path: string, opts: { query?: Record<string, unknown>; json?: unknown } = {}) {
  const url = new URL(mastoBase(ctx.creds) + path);
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (v === undefined || v === "") continue;
    if (Array.isArray(v)) for (const item of v) url.searchParams.append(`${k}[]`, String(item));
    else url.searchParams.set(k, String(v));
  }
  const res = await ctx.fetch(url.toString(), {
    method,
    headers: { Authorization: `Bearer ${ctx.creds.access_token}`, ...(opts.json !== undefined && { "Content-Type": "application/json" }) },
    body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined,
  });
  return readJson(res, `Mastodon ${method} ${path}`);
}

const slimStatus = (s: any) => ({
  id: s.id,
  url: s.url,
  account: s.account?.acct,
  text: String(s.content ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
  created_at: s.created_at,
  replies: s.replies_count,
  boosts: s.reblogs_count,
  favourites: s.favourites_count,
});

const mt = toolFor<MastoCreds>();
const mlimit = z.number().int().min(1).max(40).optional();

export const mastodon: Provider<MastoCreds> = {
  id: "mastodon",
  name: "Mastodon",
  blurb: "Post, reply, boost, search and read notifications on any Mastodon (fediverse) server.",
  setup: `On your server open <b>Preferences, Development, New application</b>, keep scopes read and write, save, and copy <b>Your access token</b>.`,
  fields: [
    { key: "instance", label: "Server", required: true, placeholder: "mastodon.social" },
    { key: "access_token", label: "Access token", type: "password", required: true },
  ],
  async test(ctx) {
    const me = await masto(ctx, "GET", "/api/v1/accounts/verify_credentials");
    return { label: `@${me.acct}@${mastoBase(ctx.creds).slice(8)}` };
  },
  tools: [
    mt({
      name: "me",
      description: "Your Mastodon account.",
      input: {},
      readOnly: true,
      run: async (_a, ctx) => {
        const a = await masto(ctx, "GET", "/api/v1/accounts/verify_credentials");
        return { id: a.id, acct: a.acct, name: a.display_name, followers: a.followers_count, following: a.following_count, posts: a.statuses_count, url: a.url };
      },
    }),
    mt({
      name: "post",
      description: "Publish a status (500 characters on most servers).",
      input: {
        text: z.string().min(1),
        in_reply_to_id: z.string().optional(),
        visibility: z.enum(["public", "unlisted", "private", "direct"]).optional(),
        spoiler_text: z.string().optional().describe("Content warning"),
        language: z.string().optional(),
      },
      run: async ({ text, in_reply_to_id, visibility, spoiler_text, language }, ctx) =>
        slimStatus(await masto(ctx, "POST", "/api/v1/statuses", { json: { status: text, in_reply_to_id, visibility, spoiler_text, language } })),
    }),
    mt({
      name: "delete_post",
      description: "Delete one of your statuses.",
      input: { id: z.string() },
      destructive: true,
      run: async ({ id }, ctx) => slimStatus(await masto(ctx, "DELETE", `/api/v1/statuses/${id}`)),
    }),
    mt({
      name: "boost",
      description: "Boost (reblog) a status.",
      input: { id: z.string() },
      run: async ({ id }, ctx) => slimStatus(await masto(ctx, "POST", `/api/v1/statuses/${id}/reblog`)),
    }),
    mt({
      name: "favourite",
      description: "Favourite a status.",
      input: { id: z.string() },
      run: async ({ id }, ctx) => slimStatus(await masto(ctx, "POST", `/api/v1/statuses/${id}/favourite`)),
    }),
    mt({
      name: "search",
      description: "Search statuses, accounts and hashtags (full-text status search depends on the server).",
      input: { q: z.string().min(1), type: z.enum(["accounts", "hashtags", "statuses"]).optional(), limit: mlimit, resolve: z.boolean().optional() },
      readOnly: true,
      run: async ({ q, type, limit, resolve }, ctx) => {
        const r = await masto(ctx, "GET", "/api/v2/search", { query: { q, type, limit: limit ?? 20, resolve } });
        return { accounts: r.accounts?.map((a: any) => ({ id: a.id, acct: a.acct, name: a.display_name })), hashtags: r.hashtags?.map((h: any) => h.name), statuses: r.statuses?.map(slimStatus) };
      },
    }),
    mt({
      name: "timeline",
      description: "Home, local, public or hashtag timeline.",
      input: { kind: z.enum(["home", "local", "public", "tag"]).optional(), tag: z.string().optional(), limit: mlimit, max_id: z.string().optional() },
      readOnly: true,
      run: async ({ kind, tag, limit, max_id }, ctx) => {
        const k = kind ?? "home";
        const path = k === "tag" ? `/api/v1/timelines/tag/${encodeURIComponent((tag ?? "").replace(/^#/, ""))}` : k === "home" ? "/api/v1/timelines/home" : "/api/v1/timelines/public";
        return (await masto(ctx, "GET", path, { query: { limit: limit ?? 20, max_id, local: k === "local" ? true : undefined } })).map(slimStatus);
      },
    }),
    mt({
      name: "get_context",
      description: "A status with its ancestors and replies.",
      input: { id: z.string() },
      readOnly: true,
      run: async ({ id }, ctx) => {
        const [status, c] = await Promise.all([masto(ctx, "GET", `/api/v1/statuses/${id}`), masto(ctx, "GET", `/api/v1/statuses/${id}/context`)]);
        return { status: slimStatus(status), ancestors: c.ancestors.map(slimStatus), descendants: c.descendants.map(slimStatus) };
      },
    }),
    mt({
      name: "notifications",
      description: "Mentions, follows, boosts and favourites.",
      input: { limit: mlimit, types: z.array(z.enum(["mention", "follow", "reblog", "favourite", "status", "poll", "update"])).optional() },
      readOnly: true,
      run: async ({ limit, types }, ctx) =>
        (await masto(ctx, "GET", "/api/v1/notifications", { query: { limit: limit ?? 20, types } })).map((n: any) => ({
          id: n.id,
          type: n.type,
          from: n.account?.acct,
          status: n.status ? slimStatus(n.status) : undefined,
          at: n.created_at,
        })),
    }),
    mt({
      name: "follow",
      description: "Follow an account by id (find ids with search).",
      input: { account_id: z.string() },
      run: async ({ account_id }, ctx) => masto(ctx, "POST", `/api/v1/accounts/${account_id}/follow`),
    }),
  ],
};

// ── Telegram bot ─────────────────────────────────────────────────────────

type TgCreds = { bot_token: string; default_chat_id?: string };

async function tg(ctx: { creds: TgCreds; fetch: typeof fetch }, method: string, params: Record<string, unknown> = {}) {
  const body: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") body[k] = v;
  const res = await ctx.fetch(`https://api.telegram.org/bot${ctx.creds.bot_token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data: any = await res.json().catch(() => null);
  if (!data?.ok) throw new Error(`Telegram ${method} failed: ${data?.description ?? `HTTP ${res.status}`}`);
  return data.result;
}

const tt = toolFor<TgCreds>();
const chat = z.string().optional().describe("Chat id or @channelusername (default: the one saved with the connection)");
const chatOf = (c: TgCreds, v?: string) => {
  const id = v || c.default_chat_id;
  if (!id) throw new Error("Give chat_id or save a default chat id on the dashboard.");
  return id;
};

export const telegram: Provider<TgCreds> = {
  id: "telegram",
  name: "Telegram bot",
  blurb: "Send messages and photos to groups and channels through your own Telegram bot.",
  setup: `Message <a href="https://t.me/BotFather" target="_blank" rel="noopener">@BotFather</a>, send /newbot and copy the token. Add the bot to your group or as an admin of your channel. A channel's chat id is its @username; for groups, send a message and call <code>get_updates</code>.`,
  fields: [
    { key: "bot_token", label: "Bot token", type: "password", required: true },
    { key: "default_chat_id", label: "Default chat id (optional)", placeholder: "@mychannel or -100123..." },
  ],
  async test(ctx) {
    const me = await tg(ctx, "getMe");
    return { label: `@${me.username}` };
  },
  tools: [
    tt({ name: "get_me", description: "The bot's own account.", input: {}, readOnly: true, run: async (_a, ctx) => tg(ctx, "getMe") }),
    tt({
      name: "send_message",
      description: "Send a text message (HTML or MarkdownV2 formatting optional).",
      input: { chat_id: chat, text: z.string().min(1).max(4096), parse_mode: z.enum(["HTML", "MarkdownV2"]).optional(), disable_preview: z.boolean().optional(), reply_to_message_id: z.number().int().optional() },
      run: async ({ chat_id, text, parse_mode, disable_preview, reply_to_message_id }, ctx) =>
        tg(ctx, "sendMessage", {
          chat_id: chatOf(ctx.creds, chat_id),
          text,
          parse_mode,
          link_preview_options: disable_preview ? { is_disabled: true } : undefined,
          reply_parameters: reply_to_message_id ? { message_id: reply_to_message_id } : undefined,
        }),
    }),
    tt({
      name: "send_photo",
      description: "Send a photo by public URL with an optional caption.",
      input: { chat_id: chat, photo_url: z.string().url(), caption: z.string().max(1024).optional(), parse_mode: z.enum(["HTML", "MarkdownV2"]).optional() },
      run: async ({ chat_id, photo_url, caption, parse_mode }, ctx) => tg(ctx, "sendPhoto", { chat_id: chatOf(ctx.creds, chat_id), photo: photo_url, caption, parse_mode }),
    }),
    tt({
      name: "edit_message",
      description: "Edit the text of a message the bot sent.",
      input: { chat_id: chat, message_id: z.number().int(), text: z.string().min(1).max(4096), parse_mode: z.enum(["HTML", "MarkdownV2"]).optional() },
      run: async ({ chat_id, message_id, text, parse_mode }, ctx) => tg(ctx, "editMessageText", { chat_id: chatOf(ctx.creds, chat_id), message_id, text, parse_mode }),
    }),
    tt({
      name: "delete_message",
      description: "Delete a message.",
      input: { chat_id: chat, message_id: z.number().int() },
      destructive: true,
      run: async ({ chat_id, message_id }, ctx) => tg(ctx, "deleteMessage", { chat_id: chatOf(ctx.creds, chat_id), message_id }),
    }),
    tt({
      name: "pin_message",
      description: "Pin a message in a chat.",
      input: { chat_id: chat, message_id: z.number().int(), silent: z.boolean().optional() },
      run: async ({ chat_id, message_id, silent }, ctx) => tg(ctx, "pinChatMessage", { chat_id: chatOf(ctx.creds, chat_id), message_id, disable_notification: silent }),
    }),
    tt({
      name: "get_updates",
      description: "Recent messages sent to the bot (only works when no webhook is set). Useful to find chat ids.",
      input: { limit: z.number().int().min(1).max(100).optional(), offset: z.number().int().optional() },
      readOnly: true,
      run: async ({ limit, offset }, ctx) => tg(ctx, "getUpdates", { limit: limit ?? 20, offset }),
    }),
    tt({
      name: "get_chat",
      description: "Info about a chat or channel, including member count.",
      input: { chat_id: chat },
      readOnly: true,
      run: async ({ chat_id }, ctx) => {
        const id = chatOf(ctx.creds, chat_id);
        const [info, members] = await Promise.all([tg(ctx, "getChat", { chat_id: id }), tg(ctx, "getChatMemberCount", { chat_id: id }).catch(() => undefined)]);
        return { ...info, member_count: members };
      },
    }),
  ],
};

// ── Discord webhook ──────────────────────────────────────────────────────

type DiscordCreds = { webhook_url: string };

function hookUrl(c: DiscordCreds, suffix = "", wait = false): string {
  const url = new URL(c.webhook_url.trim() + suffix);
  if (!/^(canary\.|ptb\.)?discord(app)?\.com$/.test(url.hostname) || !url.pathname.includes("/api/webhooks/")) {
    throw new Error("Not a Discord webhook URL");
  }
  if (wait) url.searchParams.set("wait", "true");
  return url.toString();
}

const dt = toolFor<DiscordCreds>();
const embed = z.object({
  title: z.string().max(256).optional(),
  description: z.string().max(4096).optional(),
  url: z.string().url().optional(),
  color: z.number().int().optional(),
  image_url: z.string().url().optional(),
});

export const discord: Provider<DiscordCreds> = {
  id: "discord",
  name: "Discord webhook",
  blurb: "Post announcements and embeds into a Discord channel through a webhook.",
  setup: `In Discord open <b>Server Settings, Integrations, Webhooks, New Webhook</b>, pick the channel and click <b>Copy Webhook URL</b>.`,
  fields: [{ key: "webhook_url", label: "Webhook URL", type: "password", required: true, placeholder: "https://discord.com/api/webhooks/..." }],
  async test(ctx) {
    const info = await readJson(await ctx.fetch(hookUrl(ctx.creds)), "Discord webhook");
    return { label: `#${info.name ?? "webhook"} (${info.channel_id})` };
  },
  tools: [
    dt({
      name: "send_message",
      description: "Post a message (max 2000 characters) with optional embeds.",
      input: { content: z.string().max(2000).optional(), username: z.string().max(80).optional(), avatar_url: z.string().url().optional(), embeds: z.array(embed).max(10).optional() },
      run: async ({ content, username, avatar_url, embeds }, ctx) => {
        if (!content && !embeds?.length) throw new Error("Give content or at least one embed.");
        const res = await ctx.fetch(hookUrl(ctx.creds, "", true), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content,
            username,
            avatar_url,
            allowed_mentions: { parse: [] },
            embeds: embeds?.map(({ image_url, ...e }: z.infer<typeof embed>) => ({ ...e, ...(image_url && { image: { url: image_url } }) })),
          }),
        });
        const m = await readJson(res, "Discord send");
        return { id: m.id, channel_id: m.channel_id };
      },
    }),
    dt({
      name: "edit_message",
      description: "Edit a message this webhook sent.",
      input: { message_id: z.string(), content: z.string().max(2000) },
      run: async ({ message_id, content }, ctx) => {
        const res = await ctx.fetch(hookUrl(ctx.creds, `/messages/${message_id}`), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
        });
        const m = await readJson(res, "Discord edit");
        return { id: m.id };
      },
    }),
    dt({
      name: "delete_message",
      description: "Delete a message this webhook sent.",
      input: { message_id: z.string() },
      destructive: true,
      run: async ({ message_id }, ctx) => {
        const res = await ctx.fetch(hookUrl(ctx.creds, `/messages/${message_id}`), { method: "DELETE" });
        if (!res.ok) await readJson(res, "Discord delete");
        return "Deleted.";
      },
    }),
  ],
};
