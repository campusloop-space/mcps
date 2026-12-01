import { describe, expect, it } from "vitest";
import { threadsProvider } from "../src/providers/threads";
import { ctxFor, json, mockFetch, toolOf } from "./helpers";

describe("threads provider", () => {
  it("publishes text in two steps: container then threads_publish", async () => {
    const m = mockFetch([
      ["POST https://graph.threads.net/v1.0/me/threads_publish", () => json({ id: "post1" })],
      ["POST https://graph.threads.net/v1.0/me/threads", () => json({ id: "cont1" })],
      ["GET https://graph.threads.net/v1.0/post1", () => json({ permalink: "https://www.threads.net/@me/post/abc" })],
    ]);
    const { ctx } = ctxFor({ access_token: "tok" }, m.fetch);
    const out: any = await toolOf(threadsProvider, "publish_text").run({ text: "Hello campus" }, ctx);
    expect(out).toEqual({ id: "post1", permalink: "https://www.threads.net/@me/post/abc", container_id: "cont1" });
    const create = m.calls[0];
    expect(new URL(create.url).searchParams.get("access_token")).toBe("tok");
    const form = new URLSearchParams(create.body!);
    expect(form.get("media_type")).toBe("TEXT");
    expect(form.get("text")).toBe("Hello campus");
    expect(new URLSearchParams(m.calls[1].body!).get("creation_id")).toBe("cont1");
  });

  it("waits for an image container to finish before publishing", async () => {
    let polls = 0;
    const m = mockFetch([
      ["POST https://graph.threads.net/v1.0/me/threads_publish", () => json({ id: "p2" })],
      ["POST https://graph.threads.net/v1.0/me/threads", () => json({ id: "c2" })],
      [/^GET https:\/\/graph\.threads\.net\/v1\.0\/c2\?/, () => json({ status: ++polls < 2 ? "IN_PROGRESS" : "FINISHED" })],
      [/^GET https:\/\/graph\.threads\.net\/v1\.0\/p2\?/, () => json({ permalink: "x" })],
    ]);
    const { ctx } = ctxFor({ access_token: "tok" }, m.fetch);
    const { publish } = await import("../src/providers/threads");
    const out = await publish(ctx, { media_type: "IMAGE", image_url: "https://img/x.jpg" }, { poll: true, delayMs: 1 });
    expect(out.id).toBe("p2");
    expect(polls).toBe(2);
    const order = m.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`);
    expect(order).toEqual(["POST /v1.0/me/threads", "GET /v1.0/c2", "GET /v1.0/c2", "POST /v1.0/me/threads_publish", "GET /v1.0/p2"]);
  });

  it("stops on a failed container", async () => {
    const m = mockFetch([
      ["POST https://graph.threads.net/v1.0/me/threads", () => json({ id: "c3" })],
      [/^GET https:\/\/graph\.threads\.net\/v1\.0\/c3\?/, () => json({ status: "ERROR", error_message: "bad image" })],
    ]);
    const { ctx } = ctxFor({ access_token: "tok" }, m.fetch);
    await expect(toolOf(threadsProvider, "publish_image").run({ image_url: "https://img/x.jpg" }, ctx)).rejects.toThrow(/bad image/);
    expect(m.calls.some((c) => c.url.includes("threads_publish"))).toBe(false);
  });

  it("replies with reply_to_id", async () => {
    const m = mockFetch([
      ["POST https://graph.threads.net/v1.0/me/threads_publish", () => json({ id: "r1" })],
      ["POST https://graph.threads.net/v1.0/me/threads", () => json({ id: "c4" })],
      ["GET", () => json({})],
    ]);
    const { ctx } = ctxFor({ access_token: "tok" }, m.fetch);
    await toolOf(threadsProvider, "reply").run({ reply_to_id: "parent9", text: "thanks!" }, ctx);
    expect(new URLSearchParams(m.calls[0].body!).get("reply_to_id")).toBe("parent9");
  });

  it("refresh_token saves the new token", async () => {
    const m = mockFetch([["GET https://graph.threads.net/refresh_access_token", () => json({ access_token: "new", expires_in: 5184000 })]]);
    const { ctx, saved } = ctxFor({ access_token: "old" }, m.fetch);
    expect(await toolOf(threadsProvider, "refresh_token").run({}, ctx)).toEqual({ expires_in_days: 60 });
    expect(saved[0].access_token).toBe("new");
    expect(new URL(m.calls[0].url).searchParams.get("grant_type")).toBe("th_refresh_token");
  });
});
