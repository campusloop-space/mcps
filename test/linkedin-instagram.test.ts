import { describe, expect, it } from "vitest";
import { instagram } from "../src/providers/instagram";
import { buildPost, escapeLittleText, linkedin } from "../src/providers/linkedin";
import { ctxFor, json, mockFetch, toolOf } from "./helpers";

describe("linkedin provider", () => {
  it("escapes little-text markup but keeps hashtags", () => {
    expect(escapeLittleText("Hi (all) @you *bold*")).toBe("Hi \\(all\\) \\@you \\*bold\\*");
    expect(escapeLittleText("Join #campus_life now")).toBe("Join {hashtag|\\#|campus_life} now");
  });

  it("creates a link post as the member and returns the post URN", async () => {
    const m = mockFetch([
      ["GET https://api.linkedin.com/v2/userinfo", () => json({ sub: "abc", name: "Asha" })],
      ["POST https://api.linkedin.com/rest/posts", () => new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:9" } })],
    ]);
    const { ctx } = ctxFor({ access_token: "tok" }, m.fetch);
    const out: any = await toolOf(linkedin, "create_post").run({ text: "New event", link: "https://campusloop.space/events" }, ctx);
    expect(out.urn).toBe("urn:li:share:9");
    const post = m.calls[1];
    expect(post.headers["linkedin-version"]).toMatch(/^\d{6}$/);
    expect(post.headers["x-restli-protocol-version"]).toBe("2.0.0");
    const body = JSON.parse(post.body!);
    expect(body.author).toBe("urn:li:person:abc");
    expect(body.content.article.source).toBe("https://campusloop.space/events");
    expect(body.lifecycleState).toBe("PUBLISHED");
  });

  it("buildPost defaults to public main feed", () => {
    const p: any = buildPost("urn:li:person:x", "t", {});
    expect(p.visibility).toBe("PUBLIC");
    expect(p.distribution.feedDistribution).toBe("MAIN_FEED");
  });
});

describe("instagram provider", () => {
  it("publishes an image via container + media_publish", async () => {
    const m = mockFetch([
      ["POST https://graph.instagram.com/v23.0/17841/media_publish", () => json({ id: "m1" })],
      ["POST https://graph.instagram.com/v23.0/17841/media", () => json({ id: "c1" })],
      [/^GET https:\/\/graph\.instagram\.com\/v23\.0\/c1\?/, () => json({ status_code: "FINISHED" })],
      [/^GET https:\/\/graph\.instagram\.com\/v23\.0\/m1\?/, () => json({ permalink: "https://instagram.com/p/x" })],
    ]);
    const { ctx } = ctxFor({ access_token: "tok", ig_user_id: "17841" }, m.fetch);
    const out = await toolOf(instagram, "publish_image").run({ image_url: "https://img/x.jpg", caption: "hi" }, ctx);
    expect(out).toEqual({ id: "m1", permalink: "https://instagram.com/p/x" });
    const create = new URLSearchParams(m.calls[0].body!);
    expect(create.get("image_url")).toBe("https://img/x.jpg");
    expect(create.get("caption")).toBe("hi");
    expect(new URLSearchParams(m.calls[2].body!).get("creation_id")).toBe("c1");
  });

  it("uses graph.facebook.com when chosen", async () => {
    const m = mockFetch([[/^GET https:\/\/graph\.facebook\.com\/v23\.0\/99\?/, () => json({ username: "club" })]]);
    const { ctx } = ctxFor({ access_token: "tok", ig_user_id: "99", host: "graph.facebook.com" }, m.fetch);
    expect(await instagram.test(ctx)).toMatchObject({ label: "@club" });
  });
});
