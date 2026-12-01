import { describe, expect, it } from "vitest";
import { oauth1Header, pct, signatureBaseString, hmacSha1B64 } from "../src/lib/oauth1";

// The worked example from X's "Creating a signature" docs
// (developer.x.com/en/docs/authentication/oauth-1-0a/creating-a-signature).
const keys = {
  consumerKey: "xvz1evFS4wEEPTGEFPHBog",
  consumerSecret: "kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw",
  token: "370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb",
  tokenSecret: "LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE",
};
const url = "https://api.twitter.com/1.1/statuses/update.json?include_entities=true";
const form = { status: "Hello Ladies + Gentlemen, a signed OAuth request!" };
const fixed = { nonce: "kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg", timestamp: "1318622958" };

describe("OAuth 1.0a", () => {
  it("percent-encodes per RFC 3986", () => {
    expect(pct("Ladies + Gentlemen")).toBe("Ladies%20%2B%20Gentlemen");
    expect(pct("An encoded string!")).toBe("An%20encoded%20string%21");
    expect(pct("Dogs, Cats & Mice")).toBe("Dogs%2C%20Cats%20%26%20Mice");
    expect(pct("☃")).toBe("%E2%98%83");
  });

  it("builds the documented signature base string", () => {
    const base = signatureBaseString("POST", url, [
      ["oauth_consumer_key", keys.consumerKey],
      ["oauth_nonce", fixed.nonce],
      ["oauth_signature_method", "HMAC-SHA1"],
      ["oauth_timestamp", fixed.timestamp],
      ["oauth_token", keys.token],
      ["oauth_version", "1.0"],
      ["status", form.status],
    ]);
    expect(base).toBe(
      "POST&https%3A%2F%2Fapi.twitter.com%2F1.1%2Fstatuses%2Fupdate.json&include_entities%3Dtrue%26oauth_consumer_key%3Dxvz1evFS4wEEPTGEFPHBog%26oauth_nonce%3DkYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg%26oauth_signature_method%3DHMAC-SHA1%26oauth_timestamp%3D1318622958%26oauth_token%3D370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb%26oauth_version%3D1.0%26status%3DHello%2520Ladies%2520%252B%2520Gentlemen%252C%2520a%2520signed%2520OAuth%2520request%2521"
    );
  });

  it("produces the documented signature hCtSmYh+iHYCEqBWrE7C7hYmtUk=", async () => {
    const header = await oauth1Header(keys, "POST", url, form, fixed);
    expect(header).toContain('oauth_signature="hCtSmYh%2BiHYCEqBWrE7C7hYmtUk%3D"');
    expect(header.startsWith("OAuth ")).toBe(true);
    expect(header).toContain(`oauth_consumer_key="${keys.consumerKey}"`);
  });

  it("HMAC-SHA1 matches RFC 2202 test case 2", async () => {
    expect(await hmacSha1B64("Jefe", "what do ya want for nothing?")).toBe("7/zfauXrL6LSdBbV8YTfnCWafHk=");
  });
});
