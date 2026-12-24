import { describe, expect, it } from "vitest";
import {
  DEVELOPMENT_SITE_MATCH,
  isTrustedSiteOrigin,
  senderOrigin,
  siteMatches,
  withoutDevelopmentOrigins,
} from "./origins";

const SITE = "https://verdict.example";
const SITE_MATCH = `${SITE}/*`;

describe("isTrustedSiteOrigin", () => {
  it("trusts the production site in every build", () => {
    expect(isTrustedSiteOrigin("https://verdict.example", false, SITE)).toBe(true);
    expect(isTrustedSiteOrigin("https://verdict.example", true, SITE)).toBe(true);
  });

  it("trusts localhost on any port only in a development build", () => {
    expect(isTrustedSiteOrigin("http://localhost:4321", true, SITE)).toBe(true);
    expect(isTrustedSiteOrigin("http://localhost", true, SITE)).toBe(true);
    expect(isTrustedSiteOrigin("http://localhost:4321", false, SITE)).toBe(false);
    expect(isTrustedSiteOrigin("http://localhost", false, SITE)).toBe(false);
  });

  it("refuses another extension, which is how firefox reaches onMessageExternal", () => {
    expect(isTrustedSiteOrigin("moz-extension://1b2c3d", true, SITE)).toBe(false);
    expect(isTrustedSiteOrigin("chrome-extension://abcdefgh", true, SITE)).toBe(false);
  });

  it("refuses lookalikes, other schemes, and nothing at all", () => {
    for (const origin of [
      "http://verdict.example",
      "https://verdict.example.example",
      "https://evil.verdict.example",
      "https://verdict.example:8443",
      "https://localhost:4321",
      "http://localhost.example",
      "http://127.0.0.1:4321",
      "null",
      "",
      undefined,
    ]) {
      expect(isTrustedSiteOrigin(origin, true, SITE)).toBe(false);
    }
  });

  it("refuses a string that only parses to localhost", () => {
    expect(isTrustedSiteOrigin("http://localhost:4321/history", true, SITE)).toBe(false);
    expect(isTrustedSiteOrigin("http://user@localhost:4321", true, SITE)).toBe(false);
  });
});

describe("a build with no website", () => {
  it("trusts no origin at all in production, the usual hosts included", () => {
    for (const origin of [SITE, "https://verdict.tools", "http://localhost:4321", "null"]) {
      expect(isTrustedSiteOrigin(origin, false, null)).toBe(false);
    }
  });

  it("matches localhost only, which a production build then strips", () => {
    expect(siteMatches(null)).toEqual([DEVELOPMENT_SITE_MATCH]);
    const manifest = withoutDevelopmentOrigins({
      externally_connectable: { matches: siteMatches(null) },
      content_scripts: [{ matches: siteMatches(null) }],
    });
    expect(manifest).toEqual({ externally_connectable: { ids: [] }, content_scripts: [] });
  });
});

describe("senderOrigin", () => {
  it("prefers the origin the browser reports", () => {
    expect(senderOrigin({ origin: "https://verdict.example", url: "https://other.example/x" })).toBe(
      "https://verdict.example",
    );
  });

  it("falls back to the sender url, and gives up on nothing usable", () => {
    expect(senderOrigin({ url: "https://verdict.example/history?x=1" })).toBe("https://verdict.example");
    expect(senderOrigin({ origin: "", url: "not a url" })).toBeUndefined();
    expect(senderOrigin({})).toBeUndefined();
  });

  it("gives a page framed inside another site no origin, so it cannot be clicked into anything", () => {
    expect(senderOrigin({ origin: "https://verdict.example", frameId: 3 })).toBeUndefined();
    expect(senderOrigin({ url: "https://verdict.example/history", frameId: 1 })).toBeUndefined();
  });

  it("keeps the origin of a top level page", () => {
    expect(senderOrigin({ origin: "https://verdict.example", frameId: 0 })).toBe("https://verdict.example");
  });
});

describe("withoutDevelopmentOrigins", () => {
  it("drops localhost from externally_connectable and every content script", () => {
    const manifest = withoutDevelopmentOrigins({
      externally_connectable: { matches: [SITE_MATCH, DEVELOPMENT_SITE_MATCH] },
      content_scripts: [
        { matches: [SITE_MATCH, DEVELOPMENT_SITE_MATCH] },
        { matches: ["https://www.amazon.com/*"] },
      ],
    });

    expect(manifest.externally_connectable?.matches).toEqual([SITE_MATCH]);
    expect(manifest.content_scripts?.map((script) => script.matches)).toEqual([
      [SITE_MATCH],
      ["https://www.amazon.com/*"],
    ]);
  });

  it("removes a content script left matching nothing, which would match everything", () => {
    const manifest = withoutDevelopmentOrigins({
      content_scripts: [{ matches: [DEVELOPMENT_SITE_MATCH] }, { matches: ["https://www.amazon.com/*"] }],
    });
    expect(manifest.content_scripts).toEqual([{ matches: ["https://www.amazon.com/*"] }]);
  });

  it("leaves a manifest without either key alone", () => {
    expect(withoutDevelopmentOrigins({})).toEqual({});
  });
});
