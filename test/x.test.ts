import { describe, expect, it } from "vitest";
import { tweetId, x } from "../src/providers/x";
import { ctxFor, json, mockFetch, toolOf } from "./helpers";

const creds = { consumer_key: "ck", consumer_secret: "cs", access_token: "at", access_token_secret: "ats" };

describe("x provider", () => {
  it("parses tweet ids and URLs", () => {
    expect(tweetId("https://x.com/jack/status/20")).toBe("20");
    expect(tweetId("https://twitter.com/a/statuses/123?s=1")).toBe("123");
    expect(tweetId(" 99 ")).toBe("99");
    expect(() => tweetId("nope")).toThrow();
  });

  it("posts a reply with a signed OAuth 1.0a header and a JSON body", async () => {
    const m = mockFetch([["POST https://api.x.com/2/tweets", () => json({ data: { id: "555", text: "hi" } }, { status: 201 })]]);
    const { ctx } = ctxFor({ ...creds, username: "me" }, m.fetch);
    const out: any = await toolOf(x, "create_post").run({ text: "hi", replyTo: "https://x.com/a/status/42" }, ctx);
    expect(out.url).toBe("https://x.com/me/status/555");
    const call = m.calls[0];
    expect(JSON.parse(call.body!)).toEqual({ text: "hi", reply: { in_reply_to_tweet_id: "42" } });
    expect(call.headers.authorization).toMatch(/^OAuth /);
    for (const k of ["oauth_consumer_key=\"ck\"", "oauth_token=\"at\"", "oauth_signature_method=\"HMAC-SHA1\"", "oauth_signature=", "oauth_nonce=", "oauth_timestamp="]) {
      expect(call.headers.authorization).toContain(k);
    }
  });

  it("looks up and caches the user id before liking", async () => {
    const m = mockFetch([
      ["GET https://api.x.com/2/users/me", () => json({ data: { id: "7", username: "me" } })],
      ["POST https://api.x.com/2/users/7/likes", () => json({ data: { liked: true } })],
    ]);
    const { ctx, saved } = ctxFor(creds, m.fetch);
    expect(await toolOf(x, "like").run({ tweet: "100" }, ctx)).toEqual({ data: { liked: true } });
    expect(JSON.parse(m.calls[1].body!)).toEqual({ tweet_id: "100" });
    expect(saved[0]).toMatchObject({ user_id: "7", username: "me" });
  });

  it("signs query parameters for search", async () => {
    const m = mockFetch([[/^GET https:\/\/api\.x\.com\/2\/tweets\/search\/recent\?/, () => json({ data: [] })]]);
    const { ctx } = ctxFor(creds, m.fetch);
    await toolOf(x, "search_recent").run({ query: "campus lang:en" }, ctx);
    const u = new URL(m.calls[0].url);
    expect(u.searchParams.get("query")).toBe("campus lang:en");
    expect(u.searchParams.get("max_results")).toBe("10");
  });

  it("surfaces API errors with status", async () => {
    const m = mockFetch([["GET https://api.x.com/2/users/me", () => json({ title: "Too Many Requests" }, { status: 429 })]]);
    const { ctx } = ctxFor(creds, m.fetch);
    await expect(x.test(ctx)).rejects.toThrow(/HTTP 429/);
  });
});
