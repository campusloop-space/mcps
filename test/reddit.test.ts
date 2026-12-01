import { describe, expect, it } from "vitest";
import { postFullname, redditProvider } from "../src/providers/reddit";
import { ctxFor, json, mockFetch, toolOf } from "./helpers";

const creds = { client_id: "cid", client_secret: "csec", username: "alice", password: "pw" };

describe("reddit provider", () => {
  it("normalises post ids", () => {
    expect(postFullname("https://www.reddit.com/r/test/comments/abc123/title/")).toBe("t3_abc123");
    expect(postFullname("t1_zz")).toBe("t1_zz");
    expect(postFullname("abc")).toBe("t3_abc");
  });

  it("gets a token with the password grant, then calls the API with it", async () => {
    const m = mockFetch([
      ["POST https://www.reddit.com/api/v1/access_token", () => json({ access_token: "T1", expires_in: 3600, token_type: "bearer" })],
      [/^GET https:\/\/oauth\.reddit\.com\/api\/v1\/me/, () => json({ name: "alice", link_karma: 1, comment_karma: 2, inbox_count: 0 })],
    ]);
    const { ctx, saved } = ctxFor({ ...creds }, m.fetch);
    const me: any = await toolOf(redditProvider, "me").run({}, ctx);
    expect(me.name).toBe("alice");
    const tok = m.calls[0];
    expect(tok.headers.authorization).toBe(`Basic ${btoa("cid:csec")}`);
    const form = new URLSearchParams(tok.body!);
    expect(form.get("grant_type")).toBe("password");
    expect(form.get("username")).toBe("alice");
    expect(tok.headers["user-agent"]).toContain("/u/alice");
    expect(m.calls[1].headers.authorization).toBe("Bearer T1");
    expect((saved[0] as any).access_token).toBe("T1");
  });

  it("reuses a cached token and refreshes once on 401", async () => {
    let apiCalls = 0;
    const m = mockFetch([
      ["POST https://www.reddit.com/api/v1/access_token", () => json({ access_token: "FRESH", expires_in: 3600 })],
      [/^GET https:\/\/oauth\.reddit\.com\/api\/v1\/me/, (c) => (++apiCalls === 1 ? json({ message: "Unauthorized" }, { status: 401 }) : json({ name: c.headers.authorization }))],
    ]);
    const { ctx } = ctxFor({ ...creds, access_token: "OLD", expires_at: Date.now() + 3_600_000 }, m.fetch);
    const me: any = await toolOf(redditProvider, "me").run({}, ctx);
    expect(me.name).toBe("Bearer FRESH");
    expect(m.calls.map((c) => c.method)).toEqual(["GET", "POST", "GET"]);
  });

  it("uses the refresh_token grant when given one", async () => {
    const m = mockFetch([
      ["POST https://www.reddit.com/api/v1/access_token", () => json({ access_token: "T2", expires_in: 3600 })],
      ["POST https://oauth.reddit.com/api/submit", () => json({ json: { errors: [], data: { url: "https://reddit.com/r/x/comments/1", name: "t3_1" } } })],
    ]);
    const { ctx } = ctxFor({ client_id: "cid", client_secret: "s", refresh_token: "R" }, m.fetch);
    const out: any = await toolOf(redditProvider, "submit_text").run({ subreddit: "test", title: "Hi", text: "body" }, ctx);
    expect(out.name).toBe("t3_1");
    expect(new URLSearchParams(m.calls[0].body!).get("grant_type")).toBe("refresh_token");
    const submit = new URLSearchParams(m.calls[1].body!);
    expect(submit.get("sr")).toBe("test");
    expect(submit.get("kind")).toBe("self");
    expect(submit.get("api_type")).toBe("json");
  });

  it("reports Reddit form errors", async () => {
    const m = mockFetch([
      ["POST https://www.reddit.com/api/v1/access_token", () => json({ access_token: "T", expires_in: 3600 })],
      ["POST https://oauth.reddit.com/api/comment", () => json({ json: { errors: [["RATELIMIT", "you are doing that too much", "ratelimit"]] } })],
    ]);
    const { ctx } = ctxFor({ ...creds }, m.fetch);
    await expect(toolOf(redditProvider, "comment").run({ post: "abc", text: "hey" }, ctx)).rejects.toThrow(/RATELIMIT/);
  });

  it("reads a thread with nested comments", async () => {
    const m = mockFetch([
      ["POST https://www.reddit.com/api/v1/access_token", () => json({ access_token: "T", expires_in: 3600 })],
      [
        /^GET https:\/\/oauth\.reddit\.com\/comments\/abc\?/,
        () =>
          json([
            { data: { children: [{ kind: "t3", data: { name: "t3_abc", title: "Post", permalink: "/r/x/comments/abc/", is_self: true, selftext: "hi" } }] } },
            { data: { children: [{ kind: "t1", data: { name: "t1_c", body: "nice", author: "bob", replies: { data: { children: [{ kind: "t1", data: { name: "t1_d", body: "thx" } }] } } } }] } },
          ]),
      ],
    ]);
    const { ctx } = ctxFor({ ...creds }, m.fetch);
    const out: any = await toolOf(redditProvider, "read_thread").run({ post: "https://www.reddit.com/r/x/comments/abc/post/" }, ctx);
    expect(out.post.title).toBe("Post");
    expect(out.comments[0].replies[0].text).toBe("thx");
  });
});
