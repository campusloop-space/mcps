import { describe, expect, it } from "vitest";
import { decryptJson, encryptJson, newApiKey, sha256Hex, toB64 } from "../src/lib/crypto";

const key = toB64(crypto.getRandomValues(new Uint8Array(32)));

describe("crypto", () => {
  it("round-trips credentials with AES-GCM", async () => {
    const enc = await encryptJson(key, { token: "secret" }, "u1:x");
    expect(enc.startsWith("v1.")).toBe(true);
    expect(enc).not.toContain("secret");
    expect(await decryptJson(key, enc, "u1:x")).toEqual({ token: "secret" });
  });

  it("refuses ciphertext moved to another user or provider", async () => {
    const enc = await encryptJson(key, { token: "secret" }, "u1:x");
    await expect(decryptJson(key, enc, "u2:x")).rejects.toThrow();
  });

  it("rejects a short key", async () => {
    await expect(encryptJson(toB64(new Uint8Array(16)), {}, "a")).rejects.toThrow(/32 bytes/);
  });

  it("makes API keys with a prefix and hashes them", async () => {
    const k = newApiKey();
    expect(k).toMatch(/^mcps_[A-Za-z0-9_-]{40}$/);
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
