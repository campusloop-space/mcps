import { z } from "zod";
import { readJson, toolFor, type Provider, type ToolContext } from "./types";

type LinkedInCreds = { access_token: string; person_urn?: string; api_version?: string; name?: string };
type Ctx = ToolContext<LinkedInCreds>;

export const LINKEDIN_API = "https://api.linkedin.com";
export const DEFAULT_LI_VERSION = "202510";

function headers(ctx: Ctx, json = true): Record<string, string> {
  return {
    Authorization: `Bearer ${ctx.creds.access_token}`,
    "LinkedIn-Version": ctx.creds.api_version || DEFAULT_LI_VERSION,
    "X-Restli-Protocol-Version": "2.0.0",
    ...(json && { "Content-Type": "application/json" }),
  };
}

async function personUrn(ctx: Ctx): Promise<string> {
  if (ctx.creds.person_urn) return ctx.creds.person_urn;
  const me = await readJson(await ctx.fetch(`${LINKEDIN_API}/v2/userinfo`, { headers: { Authorization: `Bearer ${ctx.creds.access_token}` } }), "LinkedIn userinfo");
  const urn = `urn:li:person:${me.sub}`;
  const next = { ...ctx.creds, person_urn: urn, name: me.name };
  ctx.creds = next;
  await ctx.save(next);
  return urn;
}

export function buildPost(author: string, text: string, opts: { visibility?: string; article?: { source: string; title?: string; description?: string }; imageUrn?: string; altText?: string }) {
  const post: Record<string, unknown> = {
    author,
    commentary: escapeLittleText(text),
    visibility: opts.visibility ?? "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  };
  if (opts.article) post.content = { article: { source: opts.article.source, title: opts.article.title ?? opts.article.source, description: opts.article.description } };
  if (opts.imageUrn) post.content = { media: { id: opts.imageUrn, altText: opts.altText } };
  return post;
}

/**
 * LinkedIn's "little text" format treats these characters as markup; escape them so
 * text posts verbatim, then turn #words back into real hashtags.
 */
export function escapeLittleText(s: string): string {
  return s
    .replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`)
    .replace(/\\#((?:[\p{L}\p{N}]|\\_)+)/gu, (_m, tag: string) => `{hashtag|\\#|${tag.replace(/\\_/g, "_")}}`);
}

async function createPost(ctx: Ctx, body: unknown) {
  const res = await ctx.fetch(`${LINKEDIN_API}/rest/posts`, { method: "POST", headers: headers(ctx), body: JSON.stringify(body) });
  await readJson(res, "LinkedIn create post");
  const urn = res.headers.get("x-restli-id") ?? "";
  return { urn, url: urn ? `https://www.linkedin.com/feed/update/${urn}/` : undefined };
}

const tool = toolFor<LinkedInCreds>();
const authorInput = z.string().optional().describe("Post as an organization: urn:li:organization:123 (needs w_organization_social). Default: you.");

export const linkedin: Provider<LinkedInCreds> = {
  id: "linkedin",
  name: "LinkedIn",
  blurb: "Share text, link and image posts on your LinkedIn profile or page.",
  setup: `Create an app at <a href="https://www.linkedin.com/developers/apps" target="_blank" rel="noopener">linkedin.com/developers</a>, add the products <b>Share on LinkedIn</b> and <b>Sign In with LinkedIn using OpenID Connect</b>, then generate a token with scopes <code>openid profile w_member_social</code> using the
<a href="https://www.linkedin.com/developers/tools/oauth/token-generator" target="_blank" rel="noopener">OAuth token generator</a>. Tokens last 60 days.`,
  notes: ["LinkedIn tokens expire after 60 days; paste a fresh one here when it does.", "Without the openid scope, fill in your person URN (urn:li:person:...)."],
  fields: [
    { key: "access_token", label: "Access token", type: "password", required: true },
    { key: "person_urn", label: "Person URN (optional)", placeholder: "urn:li:person:abc123" },
    { key: "api_version", label: "LinkedIn-Version header (optional)", placeholder: DEFAULT_LI_VERSION },
  ],
  async test(ctx) {
    const urn = await personUrn(ctx);
    return { label: ctx.creds.name || urn, creds: ctx.creds };
  },
  tools: [
    tool({
      name: "me",
      description: "Your LinkedIn identity (OpenID userinfo: name, email, person URN).",
      input: {},
      readOnly: true,
      run: async (_a, ctx) => {
        const me = await readJson(await ctx.fetch(`${LINKEDIN_API}/v2/userinfo`, { headers: { Authorization: `Bearer ${ctx.creds.access_token}` } }), "LinkedIn userinfo");
        return { ...me, person_urn: `urn:li:person:${me.sub}` };
      },
    }),
    tool({
      name: "create_post",
      description: "Publish a text post, optionally with a link preview (article).",
      input: {
        text: z.string().min(1).max(3000),
        link: z.string().url().optional(),
        link_title: z.string().optional(),
        link_description: z.string().optional(),
        visibility: z.enum(["PUBLIC", "CONNECTIONS"]).optional(),
        author: authorInput,
      },
      run: async ({ text, link, link_title, link_description, visibility, author }, ctx) =>
        createPost(
          ctx,
          buildPost(author ?? (await personUrn(ctx)), text, {
            visibility,
            article: link ? { source: link, title: link_title, description: link_description } : undefined,
          })
        ),
    }),
    tool({
      name: "create_image_post",
      description: "Publish a post with one image from a public URL.",
      input: { text: z.string().min(1).max(3000), image_url: z.string().url(), alt_text: z.string().optional(), visibility: z.enum(["PUBLIC", "CONNECTIONS"]).optional(), author: authorInput },
      run: async ({ text, image_url, alt_text, visibility, author }, ctx) => {
        const owner = author ?? (await personUrn(ctx));
        const init = await readJson(
          await ctx.fetch(`${LINKEDIN_API}/rest/images?action=initializeUpload`, {
            method: "POST",
            headers: headers(ctx),
            body: JSON.stringify({ initializeUploadRequest: { owner } }),
          }),
          "LinkedIn image init"
        );
        const img = await ctx.fetch(image_url);
        if (!img.ok) throw new Error(`Could not download image (HTTP ${img.status})`);
        const up = await ctx.fetch(init.value.uploadUrl, { method: "PUT", headers: { Authorization: `Bearer ${ctx.creds.access_token}` }, body: await img.arrayBuffer() });
        if (!up.ok) throw new Error(`LinkedIn image upload failed (HTTP ${up.status})`);
        return createPost(ctx, buildPost(owner, text, { visibility, imageUrn: init.value.image, altText: alt_text }));
      },
    }),
    tool({
      name: "delete_post",
      description: "Delete a post by its URN (urn:li:share:... or urn:li:ugcPost:...).",
      input: { urn: z.string() },
      destructive: true,
      run: async ({ urn }, ctx) => {
        const res = await ctx.fetch(`${LINKEDIN_API}/rest/posts/${encodeURIComponent(urn)}`, { method: "DELETE", headers: headers(ctx, false) });
        if (!res.ok && res.status !== 204) await readJson(res, "LinkedIn delete post");
        return "Deleted.";
      },
    }),
  ],
};
