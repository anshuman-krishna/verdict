import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  canonicalJson,
  loadRules,
  loadRulesForEverySite,
  optionsForSite,
  refreshRules,
  trustedRules,
  trustedRulesForEverySite,
  type SignedRulesEnvelope,
} from "./rulesLoader";
import type { RulesDocument } from "./rules";
import { STANDARD_FIELDS, withStandardFallback } from "./standardRules";
import { setPref } from "../storage/prefs";

const FIELDS = { title: { strategy: "selector", value: "h1" } } as const;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

async function generateKeypair(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
}

async function sign(rules: RulesDocument, privateKey: CryptoKey): Promise<string> {
  const data = new TextEncoder().encode(canonicalJson(rules));
  const signatureBytes = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    privateKey,
    data,
  );
  return bytesToBase64(new Uint8Array(signatureBytes));
}

function bundledDefault(): RulesDocument {
  return { version: 1, site: "example", locales: ["com"], fields: FIELDS };
}

let cacheKeyCounter = 0;
function freshCacheKey(): string {
  cacheKeyCounter += 1;
  return `rulesLoader.test.${cacheKeyCounter}`;
}

describe("canonicalJson", () => {
  it("hand computed: sorts keys regardless of insertion order", () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });

  it("hand computed: sorts nested object keys, but keeps array order", () => {
    expect(canonicalJson({ z: [{ b: 1, a: 2 }], a: 1 })).toBe('{"a":1,"z":[{"a":2,"b":1}]}');
  });
});

describe("loadRules", () => {
  it("returns the fetched rules when the signature verifies", async () => {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const rules: RulesDocument = { version: 2, site: "example", locales: ["com"], fields: FIELDS };
    const envelope: SignedRulesEnvelope = { rules, signature: await sign(rules, keyPair.privateKey) };

    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => envelope,
    });

    const result = await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey: freshCacheKey(),
      fetchImpl,
    });

    expect(result).toEqual(rules);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("caches a verified fetch and does not fetch again within the ttl", async () => {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const rules: RulesDocument = { version: 2, site: "example", locales: ["com"], fields: FIELDS };
    const envelope: SignedRulesEnvelope = { rules, signature: await sign(rules, keyPair.privateKey) };
    const cacheKey = freshCacheKey();

    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => envelope });
    let now = 1_000_000;

    const first = await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey,
      fetchImpl,
      now: () => now,
    });
    expect(first).toEqual(rules);

    now += 60_000;
    const second = await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey,
      fetchImpl,
      now: () => now,
    });

    expect(second).toEqual(rules);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("falls back to the bundled default when the signature does not verify", async () => {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const signedRules: RulesDocument = { version: 2, site: "example", locales: ["com"], fields: FIELDS };
    const signature = await sign(signedRules, keyPair.privateKey);
    const tamperedRules: RulesDocument = { ...signedRules, version: 99 };
    const envelope: SignedRulesEnvelope = { rules: tamperedRules, signature };

    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => envelope });
    const fallback = bundledDefault();

    const result = await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: fallback,
      cacheKey: freshCacheKey(),
      fetchImpl,
    });

    expect(result).toEqual(fallback);
  });

  it("falls back to the bundled default when the response is not ok", async () => {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) });
    const fallback = bundledDefault();

    const result = await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: fallback,
      cacheKey: freshCacheKey(),
      fetchImpl,
    });

    expect(result).toEqual(fallback);
  });

  it("falls back to the bundled default when the fetch throws", async () => {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const fetchImpl = vi.fn().mockRejectedValue(new Error("network down"));
    const fallback = bundledDefault();

    const result = await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: fallback,
      cacheKey: freshCacheKey(),
      fetchImpl,
    });

    expect(result).toEqual(fallback);
  });

  it("falls back to the bundled default rather than hanging when the fetch never resolves", async () => {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const fallback = bundledDefault();
    const fetchImpl: typeof fetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );

    const result = await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: fallback,
      cacheKey: freshCacheKey(),
      fetchImpl,
      fetchTimeoutMs: 10,
    });

    expect(result).toEqual(fallback);
  });

  it("keeps the newer document it already had rather than accepting a rollback", async () => {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const cacheKey = freshCacheKey();
    let now = 1_000_000;

    const newerRules: RulesDocument = { version: 5, site: "example", locales: ["com"], fields: FIELDS };
    const newerEnvelope: SignedRulesEnvelope = {
      rules: newerRules,
      signature: await sign(newerRules, keyPair.privateKey),
    };

    await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey,
      fetchImpl: vi.fn().mockResolvedValue({ ok: true, json: async () => newerEnvelope }),
      now: () => now,
    });
    now += 25 * 60 * 60 * 1000;

    const olderRules: RulesDocument = { version: 3, site: "example", locales: ["com"], fields: FIELDS };
    const olderEnvelope: SignedRulesEnvelope = {
      rules: olderRules,
      signature: await sign(olderRules, keyPair.privateKey),
    };
    const fallback = bundledDefault();

    const result = await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: fallback,
      cacheKey,
      fetchImpl: vi.fn().mockResolvedValue({ ok: true, json: async () => olderEnvelope }),
      now: () => now,
    });

    // a replayed older release must not cost this install what it already trusts
    expect(result).toEqual(newerRules);
  });

  it("refuses a validly signed document for another site served under this one", async () => {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const cacheKey = freshCacheKey();
    const otherSite: RulesDocument = { version: 9, site: "elsewhere", locales: ["com"], fields: FIELDS };
    const envelope: SignedRulesEnvelope = {
      rules: otherSite,
      signature: await sign(otherSite, keyPair.privateKey),
    };
    const problems: string[] = [];
    const fallback = bundledDefault();

    const result = await loadRules({
      url: "https://verdict.example/rules/example.json",
      publicKeyJwk,
      bundledDefault: fallback,
      cacheKey,
      fetchImpl: vi.fn().mockResolvedValue({ ok: true, json: async () => envelope }),
      onProblems: (lines) => problems.push(...lines),
    });

    expect(result).toEqual(fallback);
    expect(problems).toEqual(["the fetched document is for elsewhere, not example"]);
    expect(await trustedRules({ url: "", publicKeyJwk, bundledDefault: fallback, cacheKey })).toEqual(
      fallback,
    );
  });

  it("does not serve a cached document for another site, whatever its version", async () => {
    const cacheKey = freshCacheKey();
    const otherSite: RulesDocument = { version: 99, site: "elsewhere", locales: ["com"], fields: FIELDS };
    await setPref(cacheKey, { rules: otherSite, fetchedAt: Date.now() });
    const fallback = bundledDefault();

    const result = await trustedRules({
      url: "",
      publicKeyJwk: {},
      bundledDefault: fallback,
      cacheKey,
    });

    expect(result).toEqual(fallback);
  });
});

describe("what an install falls back to once it trusts a fetched document", () => {
  async function withCachedVersion(version: number): Promise<{
    cacheKey: string;
    publicKeyJwk: JsonWebKey;
    rules: RulesDocument;
    at: number;
  }> {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const cacheKey = freshCacheKey();
    const at = 1_000_000;
    const rules: RulesDocument = { version, site: "example", locales: ["com"], fields: FIELDS };
    const envelope: SignedRulesEnvelope = {
      rules,
      signature: await sign(rules, keyPair.privateKey),
    };
    await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey,
      fetchImpl: vi.fn().mockResolvedValue({ ok: true, json: async () => envelope }),
      now: () => at,
    });
    return { cacheKey, publicKeyJwk, rules, at };
  }

  it("keeps serving it when the network is down, rather than dropping to bundled", async () => {
    const { cacheKey, publicKeyJwk, rules, at } = await withCachedVersion(5);

    const result = await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey,
      fetchImpl: vi.fn().mockRejectedValue(new Error("network down")),
      now: () => at + 25 * 60 * 60 * 1000,
    });

    expect(result).toEqual(rules);
  });

  it("keeps serving it when the refresh answers with an error", async () => {
    const { cacheKey, publicKeyJwk, rules, at } = await withCachedVersion(5);

    const result = await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey,
      fetchImpl: vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }),
      now: () => at + 25 * 60 * 60 * 1000,
    });

    expect(result).toEqual(rules);
  });

  it("keeps serving it when the refresh is signed by the wrong key", async () => {
    const { cacheKey, publicKeyJwk, rules, at } = await withCachedVersion(5);
    const other = await generateKeypair();
    const forged: RulesDocument = { version: 9, site: "example", locales: ["com"], fields: FIELDS };
    const envelope: SignedRulesEnvelope = {
      rules: forged,
      signature: await sign(forged, other.privateKey),
    };

    const result = await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey,
      fetchImpl: vi.fn().mockResolvedValue({ ok: true, json: async () => envelope }),
      now: () => at + 25 * 60 * 60 * 1000,
    });

    expect(result).toEqual(rules);
  });

  it("refreshes again rather than holding a document a backwards clock made look fresh", async () => {
    const { cacheKey, publicKeyJwk, at } = await withCachedVersion(5);
    const fetchImpl = vi.fn().mockRejectedValue(new Error("network down"));

    await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey,
      fetchImpl,
      now: () => at - 60 * 60 * 1000,
    });

    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});

describe("what a refresh looks like on the wire", () => {
  it("carries no cookie, no referer, and no cached copy", async () => {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) });

    await refreshRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey: freshCacheKey(),
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://verdict.example/rules.json",
      expect.objectContaining({
        credentials: "omit",
        referrer: "",
        referrerPolicy: "no-referrer",
        cache: "no-store",
      }),
    );
  });
});

describe("trustedRules", () => {
  it("touches the network not at all, so no page waits on it", async () => {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const fetchImpl = vi.fn();

    const result = await trustedRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey: freshCacheKey(),
      fetchImpl,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result).toEqual(bundledDefault());
  });

  it("prefers a cached document once one has been verified", async () => {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const cacheKey = freshCacheKey();
    const rules: RulesDocument = { version: 4, site: "example", locales: ["com"], fields: FIELDS };
    const envelope: SignedRulesEnvelope = {
      rules,
      signature: await sign(rules, keyPair.privateKey),
    };
    const options = {
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey,
    };
    await refreshRules({
      ...options,
      fetchImpl: vi.fn().mockResolvedValue({ ok: true, json: async () => envelope }),
    });

    await expect(trustedRules(options)).resolves.toEqual(rules);
  });

  it("prefers a newer bundled document after an update ships", async () => {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const cacheKey = freshCacheKey();
    const rules: RulesDocument = { version: 2, site: "example", locales: ["com"], fields: FIELDS };
    const envelope: SignedRulesEnvelope = {
      rules,
      signature: await sign(rules, keyPair.privateKey),
    };
    await refreshRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey,
      fetchImpl: vi.fn().mockResolvedValue({ ok: true, json: async () => envelope }),
    });

    const shipped: RulesDocument = { version: 7, site: "example", locales: ["com"], fields: FIELDS };
    await expect(
      trustedRules({
        url: "https://verdict.example/rules.json",
        publicKeyJwk,
        bundledDefault: shipped,
        cacheKey,
      }),
    ).resolves.toEqual(shipped);
  });
});

describe("loadRules against a signed but malformed document", () => {
  async function envelopeFor(rules: unknown): Promise<{
    envelope: SignedRulesEnvelope;
    publicKeyJwk: JsonWebKey;
  }> {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const signature = await sign(rules as RulesDocument, keyPair.privateKey);
    return { envelope: { rules: rules as RulesDocument, signature }, publicKeyJwk };
  }

  it("falls back to the bundled rules rather than trusting the shape", async () => {
    const { envelope, publicKeyJwk } = await envelopeFor({
      version: 9,
      site: "example",
      locales: ["com"],
      fields: "not an object",
    });
    const bundled = bundledDefault();

    const result = await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundled,
      cacheKey: freshCacheKey(),
      fetchImpl: async () => ({ ok: true, json: async () => envelope }) as unknown as Response,
    });
    expect(result).toBe(bundled);
  });

  it("refuses a document that would extract nothing", async () => {
    const { envelope, publicKeyJwk } = await envelopeFor({
      version: 9,
      site: "example",
      locales: ["com"],
      fields: {},
    });
    const bundled = bundledDefault();

    const result = await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundled,
      cacheKey: freshCacheKey(),
      fetchImpl: async () => ({ ok: true, json: async () => envelope }) as unknown as Response,
    });
    expect(result).toBe(bundled);
  });

  it("caches nothing when the document is refused, so it is retried", async () => {
    const { envelope, publicKeyJwk } = await envelopeFor({
      version: 9,
      site: "example",
      locales: ["com"],
      fields: {},
    });
    const fetchImpl = vi.fn(
      async () => ({ ok: true, json: async () => envelope }) as unknown as Response,
    );
    const cacheKey = freshCacheKey();
    const options = {
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey,
      fetchImpl,
    };

    await loadRules(options);
    await loadRules(options);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("keeps a document whose unusable field is only one of several", async () => {
    const { envelope, publicKeyJwk } = await envelopeFor({
      version: 9,
      site: "example",
      locales: ["com"],
      fields: {
        title: { strategy: "selector", value: "h1" },
        reviews: { strategy: "unheard-of" },
      },
    });

    const result = await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey: freshCacheKey(),
      fetchImpl: async () => ({ ok: true, json: async () => envelope }) as unknown as Response,
    });
    expect(Object.keys(result.fields)).toEqual(["title"]);
  });
});

describe("loadRules reporting what it had to drop", () => {
  async function envelopeFor(rules: unknown): Promise<{
    envelope: SignedRulesEnvelope;
    publicKeyJwk: JsonWebKey;
  }> {
    const keyPair = await generateKeypair();
    const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    return {
      envelope: { rules: rules as RulesDocument, signature: await sign(rules as RulesDocument, keyPair.privateKey) },
      publicKeyJwk,
    };
  }

  it("names each field it discarded", async () => {
    const { envelope, publicKeyJwk } = await envelopeFor({
      version: 9,
      site: "example",
      locales: ["com"],
      fields: { title: { strategy: "selector", value: "h1" }, reviews: { strategy: "unheard-of" } },
    });
    const problems: string[][] = [];

    await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey: freshCacheKey(),
      fetchImpl: async () => ({ ok: true, json: async () => envelope }) as unknown as Response,
      onProblems: (lines) => problems.push([...lines]),
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]?.[0]).toMatch(/reviews/);
  });

  it("says so when the whole document is refused", async () => {
    const { envelope, publicKeyJwk } = await envelopeFor({
      version: 9,
      site: "example",
      locales: ["com"],
      fields: {},
    });
    const problems: string[][] = [];

    await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey: freshCacheKey(),
      fetchImpl: async () => ({ ok: true, json: async () => envelope }) as unknown as Response,
      onProblems: (lines) => problems.push([...lines]),
    });
    expect(problems[0]?.[0]).toMatch(/not a rules document/);
  });

  it("says nothing when every field was usable", async () => {
    const { envelope, publicKeyJwk } = await envelopeFor({
      version: 9,
      site: "example",
      locales: ["com"],
      fields: { title: { strategy: "selector", value: "h1" } },
    });
    const problems: string[][] = [];

    await loadRules({
      url: "https://verdict.example/rules.json",
      publicKeyJwk,
      bundledDefault: bundledDefault(),
      cacheKey: freshCacheKey(),
      fetchImpl: async () => ({ ok: true, json: async () => envelope }) as unknown as Response,
      onProblems: (lines) => problems.push([...lines]),
    });
    expect(problems).toEqual([]);
  });
});

describe("rules across every site", () => {
  const ONE: RulesDocument = { version: 3, site: "one", locales: ["com"], fields: {} };
  const TWO: RulesDocument = { version: 7, site: "two", locales: ["com"], fields: {} };
  const BUNDLED = { one: ONE, two: TWO };

  it("gives each site its own url and its own cache entry", () => {
    const first = optionsForSite("one", { bundled: BUNDLED });
    const second = optionsForSite("two", { bundled: BUNDLED });
    expect(first.url).not.toBe(second.url);
    expect(first.cacheKey).not.toBe(second.cacheKey);
    expect(first.bundledDefault).toBe(ONE);
  });

  it("falls back to rules that read nothing for a site this build does not carry", () => {
    const options = optionsForSite("three", { bundled: BUNDLED });
    expect(options.bundledDefault).toEqual({
      version: 0,
      site: "three",
      locales: [],
      fields: {},
    });
  });

  it("loads every site in one pass", async () => {
    const rules = await trustedRulesForEverySite(["one", "two"], { bundled: BUNDLED });
    expect(Object.keys(rules).sort()).toEqual(["one", "two"]);
    expect(rules.two?.version).toBe(7);
  });

  it("does not let one site failing take the others with it", async () => {
    const rules = await trustedRulesForEverySite(["one", "NOT A SITE ID"], { bundled: BUNDLED });
    expect(rules.one?.version).toBe(3);
    expect(rules["NOT A SITE ID"]?.version).toBe(0);
    expect(rules["NOT A SITE ID"]?.site).toBe("NOT A SITE ID");
  });

  it("hands the extractor the standard underneath whatever the site declares", () => {
    expect(withStandardFallback(ONE).fields.title).toBe(STANDARD_FIELDS.title);
    // the document that gets cached and version compared stays the one that was signed
    expect(ONE.fields).toEqual({});
  });

  it("reads nothing from the network on the trusted path", async () => {
    const fetchImpl = vi.fn(() => {
      throw new Error("the trusted path must not fetch");
    });
    await expect(
      trustedRulesForEverySite(["one", "two"], { bundled: BUNDLED, fetchImpl }),
    ).resolves.toBeTruthy();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("refreshes every site against its own ttl", async () => {
    const fetched: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      fetched.push(url);
      return new Response("nope", { status: 404 });
    });
    await loadRulesForEverySite(["one", "two"], {
      bundled: BUNDLED,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetched).toHaveLength(2);
    expect(fetched.some((url) => url.endsWith("/one.json"))).toBe(true);
    expect(fetched.some((url) => url.endsWith("/two.json"))).toBe(true);
  });
});
