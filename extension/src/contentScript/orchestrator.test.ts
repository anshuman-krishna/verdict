// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { BUCKET_COUNT } from "../reputation/lookup";
import type { RulesDocument } from "../extract/rules";
import { localModelSet, type CombinerModel } from "../score/combine";
import { analyzePage, checkMoreDeeply, mergeReviews } from "./orchestrator";
import { directReviewsCache } from "../storage/reviewsCache";

const PRIORS = () => ({
  inputs: { organicPrior: [0.2, 0.2, 0.2, 0.2, 0.2], injectionKernel: [0, 0, 0, 0.5, 0.5] },
  key: null,
});

const MODEL: CombinerModel = {
  intercept: -1,
  coefficients: { "ratingDeconvolution.injectedShare": 3 },
  calibration: [],
};

function reviewsJson(count: number, ratingFor: (i: number) => number): string {
  const reviews = Array.from({ length: count }, (_, i) => ({
    rating: ratingFor(i),
    text: `body ${i} has enough distinguishing words to avoid near duplication`,
    date: `2024-01-${String((i % 25) + 1).padStart(2, "0")}`,
    verified: i % 2 === 0,
    reviewerId: `reviewer-${i}`,
  }));
  return JSON.stringify({ reviewsData: { reviews } });
}

function pageHtml(count: number, claimedRating: number | null = 4.6): string {
  const ratingSpan = claimedRating === null ? "" : `<span class="rating">${claimedRating}</span>`;
  return `
    <span class="title">A very good widget</span>
    ${ratingSpan}
    <script type="application/ld+json">${reviewsJson(count, (i) => (i < Math.round(count * 0.83) ? 5 : 1))}</script>
  `;
}

const RULES: RulesDocument = {
  version: 1,
  site: "amazon",
  locales: ["com"],
  fields: {
    title: { strategy: "selector", value: ".title" },
    claimedRating: { strategy: "selector", value: ".rating" },
    reviews: { strategy: "embedded-json", path: "$.reviewsData.reviews[*]" },
  },
};

function parse(html: string): ParentNode {
  const container = document.createElement("div");
  container.innerHTML = html;
  return container;
}

function deps(overrides: Partial<Parameters<typeof analyzePage>[2]> = {}) {
  return {
    rules: RULES,
    model: localModelSet(MODEL),
    priors: PRIORS,
    isHistoryEnabled: vi.fn().mockResolvedValue(true),
    saveHistory: vi.fn().mockResolvedValue(undefined),
    bootstrapResamples: 5,
    ...overrides,
  };
}

describe("the reviews behind the numbers", () => {
  const URL = "https://www.amazon.com/dp/B0BXYZ1234";

  it("reach the panel, with a model and without one", async () => {
    for (const model of [localModelSet(MODEL), null]) {
      const result = await analyzePage(parse(pageHtml(30)), URL, deps({ model }));
      expect(result?.outcome.status).toBe(model === null ? "no-model" : "ok");
      expect(result?.backing?.ratings?.observed).toHaveLength(5);
    }
  });

  it("are saved nowhere, and neither is anything a reviewer wrote", async () => {
    const saveHistory = vi.fn().mockResolvedValue(undefined);
    await analyzePage(parse(pageHtml(30)), URL, deps({ saveHistory }));
    expect(saveHistory).toHaveBeenCalledOnce();
    const saved = JSON.stringify(saveHistory.mock.calls[0]);
    expect(saved).not.toContain("backing");
    expect(saved).not.toContain("distinguishing words");
  });

  it("are not offered for a page with too little on it", async () => {
    const result = await analyzePage(parse(pageHtml(5)), URL, deps());
    expect(result?.outcome.status).toBe("not-enough-data");
    expect(result?.backing).toBeUndefined();
  });
});

describe("analyzePage", () => {
  it("returns null for a url that is not an amazon product page", async () => {
    const result = await analyzePage(parse(pageHtml(30)), "https://www.example.com/", deps());
    expect(result).toBeNull();
  });

  it("reports a product page it could not read, rather than staying silent about it", async () => {
    const result = await analyzePage(
      parse(`<script type="application/ld+json">${reviewsJson(30, () => 5)}</script>`),
      "https://www.amazon.com/dp/B0BXYZ1234",
      deps(),
    );

    expect(result?.outcome).toEqual({ status: "unreadable" });
    expect(result?.product).toBeNull();
    expect(result?.page.productId).toBe("B0BXYZ1234");
  });

  it("saves nothing to history for a page it could not read", async () => {
    const saveHistory = vi.fn();
    await analyzePage(
      parse("<div></div>"),
      "https://www.amazon.com/dp/B0BXYZ1234",
      deps({ isHistoryEnabled: async () => true, saveHistory }),
    );

    expect(saveHistory).not.toHaveBeenCalled();
  });

  it("tells the mount about it, so something is shown", async () => {
    const onStage = vi.fn();
    await analyzePage(parse("<div></div>"), "https://www.amazon.com/dp/B0BXYZ1234", deps(), {
      onStage,
    });

    expect(onStage).toHaveBeenCalledWith(
      expect.objectContaining({ result: expect.objectContaining({ product: null }) }),
    );
  });

  it("reports not-enough-data when the page has no claimed rating to adjust", async () => {
    const result = await analyzePage(
      parse(pageHtml(30, null)),
      "https://www.amazon.com/dp/B0BXYZ1234",
      deps(),
    );
    expect(result?.outcome).toEqual({ status: "not-enough-data" });
  });

  it("scores and saves history when history is enabled", async () => {
    const testDeps = deps();
    const result = await analyzePage(
      parse(pageHtml(30)),
      "https://www.amazon.com/dp/B0BXYZ1234",
      testDeps,
    );
    expect(result?.outcome.status).toBe("ok");
    expect(testDeps.saveHistory).toHaveBeenCalledOnce();
    expect(testDeps.saveHistory).toHaveBeenCalledWith(
      expect.objectContaining({ title: "A very good widget" }),
    );
  });

  it("does not save history when history is disabled", async () => {
    const testDeps = deps({ isHistoryEnabled: vi.fn().mockResolvedValue(false) });
    const result = await analyzePage(
      parse(pageHtml(30)),
      "https://www.amazon.com/dp/B0BXYZ1234",
      testDeps,
    );
    expect(result?.outcome.status).toBe("ok");
    expect(testDeps.saveHistory).not.toHaveBeenCalled();
  });
});

describe("analyzePage, reputation lookup (SPEC.md section 4, opt in)", () => {
  it("never calls fetch when no reputation deps are supplied at all", async () => {
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    const result = await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", deps());
    expect(result?.outcome.status).toBe("ok");
    expect(fetchImpl).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("does not call fetch when isEnabled resolves false", async () => {
    const fetchImpl = vi.fn();
    const testDeps = deps({
      reputation: { isEnabled: vi.fn().mockResolvedValue(false), endpoint: "https://x", salt: "s", fetchImpl },
    });
    await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", testDeps);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("looks up reviewer ids and appends a reviewer network evidence row when enabled", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ matches: {} }),
    });
    const testDeps = deps({
      reputation: {
        isEnabled: vi.fn().mockResolvedValue(true),
        endpoint: "https://api.verdict.example/v1/reputation/lookup",
        salt: "test-salt",
        fetchImpl,
        delay: () => Promise.resolve(),
      },
    });

    const result = await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", testDeps);

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.verdict.example/v1/reputation/lookup",
      expect.objectContaining({ method: "POST" }),
    );
    expect(result?.outcome.status).toBe("ok");
    if (result?.outcome.status !== "ok") {
      throw new Error("expected ok");
    }
    const row = result.outcome.report.evidence.find((r) => r.signal === "reviewer network");
    expect(row).toMatchObject({ strength: "weak", value: 0 });
  });

  it("scores with the reviewer graph model once the lookup has run", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ matches: {} }) });
    const models = {
      local: MODEL,
      reviewerGraph: { intercept: 9, coefficients: {}, calibration: [] },
    };
    const reputation = {
      isEnabled: vi.fn().mockResolvedValue(true),
      endpoint: "https://x",
      salt: "s",
      fetchImpl,
      delay: () => Promise.resolve(),
    };

    const withLookup = await analyzePage(
      parse(pageHtml(30)),
      "https://www.amazon.com/dp/B0BXYZ1234",
      deps({ model: models, reputation }),
    );
    const withoutLookup = await analyzePage(
      parse(pageHtml(30)),
      "https://www.amazon.com/dp/B0BXYZ1234",
      deps({ model: models }),
    );

    if (withLookup?.outcome.status !== "ok" || withoutLookup?.outcome.status !== "ok") {
      throw new Error("expected both to score");
    }
    expect(withLookup.outcome.report.band).not.toBe(withoutLookup.outcome.report.band);
  });

  it("still scores with the local model when the service does not answer", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("unreachable"));
    const testDeps = deps({
      reputation: {
        isEnabled: vi.fn().mockResolvedValue(true),
        endpoint: "https://x",
        salt: "s",
        fetchImpl,
        delay: () => Promise.resolve(),
      },
    });
    const result = await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", testDeps);
    expect(result?.outcome.status).toBe("ok");
  });

  it("saves the reviewer network row into the history entry too", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ matches: {} }) });
    const testDeps = deps({
      reputation: {
        isEnabled: vi.fn().mockResolvedValue(true),
        endpoint: "https://x",
        salt: "s",
        fetchImpl,
        delay: () => Promise.resolve(),
      },
    });
    await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", testDeps);
    const savedReport = vi.mocked(testDeps.saveHistory).mock.calls[0]?.[0]?.report as {
      evidence: { signal: string }[];
    };
    expect(savedReport.evidence.some((r) => r.signal === "reviewer network")).toBe(true);
  });
});

describe("analyzePage, graph contribution (PRIVACY.md section 5, opt in)", () => {
  it("never enqueues anything when no graph contribution deps are supplied at all", async () => {
    const result = await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", deps());
    expect(result?.outcome.status).toBe("ok");
  });

  it("does not enqueue when isEnabled resolves false", async () => {
    const enqueue = vi.fn().mockResolvedValue(undefined);
    const testDeps = deps({
      graphContribution: { isEnabled: vi.fn().mockResolvedValue(false), salt: "s", enqueue },
    });
    await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", testDeps);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("builds and enqueues one edge per review with enough fields, when enabled", async () => {
    const enqueue = vi.fn().mockResolvedValue(undefined);
    const testDeps = deps({
      graphContribution: { isEnabled: vi.fn().mockResolvedValue(true), salt: "test-salt", enqueue },
    });

    const result = await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", testDeps);

    expect(result?.outcome.status).toBe("ok");
    expect(enqueue).toHaveBeenCalledOnce();
    const [edges] = enqueue.mock.calls[0] as [{ reviewerHash: string; starRating: number }[]];
    expect(edges).toHaveLength(30);
    expect(edges[0]?.reviewerHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("never enqueues the review text itself, only fields PRIVACY.md section 5 names", async () => {
    const enqueue = vi.fn().mockResolvedValue(undefined);
    const testDeps = deps({
      graphContribution: { isEnabled: vi.fn().mockResolvedValue(true), salt: "test-salt", enqueue },
    });

    await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", testDeps);

    const serialized = JSON.stringify(enqueue.mock.calls[0]?.[0]);
    expect(serialized).not.toContain("distinguishing words");
    expect(serialized).not.toContain("A very good widget");
  });
});

describe("mergeReviews", () => {
  it("drops a fetched review sharing a reviewer id and date with an existing one", () => {
    const existing = [{ rating: 5, text: "a", date: "2024-01-01", verified: true, reviewerId: "r1" }];
    const fetched = [
      { rating: 5, text: "a duplicate copy", date: "2024-01-01", verified: true, reviewerId: "r1" },
      { rating: 1, text: "b", date: "2024-01-02", verified: false, reviewerId: "r2" },
    ];
    expect(mergeReviews(existing, fetched)).toEqual([existing[0], fetched[1]]);
  });

  it("keeps reviews with no reviewer id or date, since they cannot be matched", () => {
    const existing = [{ rating: 5, text: "a", date: null, verified: null, reviewerId: null }];
    const fetched = [{ rating: 4, text: "b", date: null, verified: null, reviewerId: null }];
    expect(mergeReviews(existing, fetched)).toHaveLength(2);
  });
});

describe("checkMoreDeeply", () => {
  it("fetches additional pages, merges them in, and re-scores", async () => {
    const page = { site: "amazon" as const, locale: "com", productId: "B0BXYZ1234" };
    const product = {
      title: "A very good widget",
      category: null,
      claimedRating: 4.6,
      reviewCount: null,
      site: "amazon" as const,
      locale: "com",
      url: "https://www.amazon.com/dp/B0BXYZ1234",
      thumbnailUrl: null,
    };
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      text: () => Promise.resolve(`<script type="application/ld+json">${reviewsJson(30, (i) => (i < 25 ? 5 : 1))}</script>`),
    });

    const testDeps = deps();
    const result = await checkMoreDeeply(page, product, [], testDeps, {
      maxPages: 1,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      delay: () => Promise.resolve(),
      cache: directReviewsCache,
    });

    // SPEC.md section 9: the reader's own session, so nothing overrides the credentials
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://www.amazon.com/product-reviews/B0BXYZ1234/?pageNumber=1",
      { signal: expect.any(AbortSignal) },
    );
    expect(result.reviews).toHaveLength(30);
    expect(result.outcome.status).toBe("ok");
  });

  it("reports how far it read, so the caller knows whether a deeper pass exists", async () => {
    const page = { site: "amazon" as const, locale: "com", productId: "B0DEPTH0001" };
    const product = {
      title: "A very good widget",
      category: null,
      claimedRating: 4.6,
      reviewCount: null,
      site: "amazon" as const,
      locale: "com",
      url: "https://www.amazon.com/dp/B0DEPTH0001",
      thumbnailUrl: null,
    };
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve("") });

    const result = await checkMoreDeeply(page, product, [], deps(), {
      maxPages: 4,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      delay: () => Promise.resolve(),
      cache: directReviewsCache,
    });

    expect(result.fetch).toEqual({ pagesFetched: 1, maxPages: 4, stoppedBecause: "exhausted" });
  });

  describe("when the storefront does not hand the page over", () => {
    const page = { site: "amazon" as const, locale: "com", productId: "B0DEPTH0002" };
    const product = {
      title: "A very good widget",
      category: null,
      claimedRating: 4.6,
      reviewCount: null,
      site: "amazon" as const,
      locale: "com",
      url: "https://www.amazon.com/dp/B0DEPTH0002",
      thumbnailUrl: null,
    };

    function readWith(fetchImpl: unknown, pageTimeoutMs?: number) {
      return checkMoreDeeply(page, product, [], deps(), {
        maxPages: 4,
        pageTimeoutMs,
        fetchImpl: fetchImpl as typeof fetch,
        delay: () => Promise.resolve(),
        cache: directReviewsCache,
      });
    }

    it("reads a throttled page as a failure worth retrying, not as the last page", async () => {
      const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 503, text: () => Promise.resolve("") });

      const result = await readWith(fetchImpl);

      expect(result.fetch?.stoppedBecause).toBe("failed");
    });

    it("reads a page that is not there as having run out", async () => {
      const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 404, text: () => Promise.resolve("") });

      const result = await readWith(fetchImpl);

      expect(result.fetch?.stoppedBecause).toBe("exhausted");
    });

    it("gives up on a page that never answers, and aborts the request", async () => {
      let aborted = false;
      const fetchImpl = vi.fn((_url: string, init?: RequestInit) =>
        new Promise<Response>(() => {
          init?.signal?.addEventListener("abort", () => {
            aborted = true;
          });
        })
      );

      const result = await readWith(fetchImpl, 10);

      expect(result.fetch?.stoppedBecause).toBe("failed");
      expect(aborted).toBe(true);
    });

    it("gives up on a body that trickles past the deadline", async () => {
      const fetchImpl = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: () => new Promise<string>(() => {}),
      });

      const result = await readWith(fetchImpl, 10);

      expect(result.fetch?.stoppedBecause).toBe("failed");
    });
  });
});

describe("analyzePage, staged results (SPEC.md section 13, 400ms first paint)", () => {
  function stagedDeps(overrides = {}) {
    return deps({
      reputation: {
        isEnabled: vi.fn().mockResolvedValue(true),
        endpoint: "https://api.verdict.example/v1/reputation/lookup",
        salt: "test-salt",
        fetchImpl: vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ matches: {} }) }),
        delay: () => Promise.resolve(),
      },
      ...overrides,
    });
  }

  it("emits a scorable result before the reputation lookup is even sent", async () => {
    const sent: string[] = [];
    const testDeps = stagedDeps({
      reputation: {
        isEnabled: vi.fn().mockResolvedValue(true),
        endpoint: "https://x",
        salt: "s",
        delay: () => Promise.resolve(),
        fetchImpl: vi.fn().mockImplementation(() => {
          sent.push("lookup");
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ matches: {} }) });
        }),
      },
    });
    const order: string[] = [];
    await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", testDeps, {
      onStage: (stage) => order.push(stage.pending.length > 0 ? "provisional" : "final"),
    });

    expect(order).toEqual(["provisional", "final"]);
    expect(sent.length).toBeGreaterThan(0);
  });

  it("pads every lookup request it sends to the full bucket count", async () => {
    const bodies: string[] = [];
    const testDeps = stagedDeps({
      reputation: {
        isEnabled: vi.fn().mockResolvedValue(true),
        endpoint: "https://x",
        salt: "s",
        delay: () => Promise.resolve(),
        fetchImpl: vi.fn().mockImplementation((_url: string, init: RequestInit) => {
          bodies.push(init.body as string);
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ matches: {} }) });
        }),
      },
    });
    await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", testDeps);

    expect(bodies.length).toBeGreaterThan(0);
    for (const body of bodies) {
      expect((JSON.parse(body) as { prefixes: string[] }).prefixes).toHaveLength(BUCKET_COUNT);
    }
  });

  it("names the reviewer network as what the provisional estimate is still missing", async () => {
    const pending: string[][] = [];
    await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", stagedDeps(), {
      onStage: (stage) => pending.push(stage.pending),
    });

    expect(pending[0]).toEqual(["reviewer network"]);
    expect(pending[1]).toEqual([]);
  });

  it("emits one final stage and nothing provisional when no lookup will run", async () => {
    const pending: string[][] = [];
    await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", deps(), {
      onStage: (stage) => pending.push(stage.pending),
    });

    expect(pending).toEqual([[]]);
  });

  it("still reports a page with no claimed rating, rather than going quiet", async () => {
    const pending: string[][] = [];
    const result = await analyzePage(
      parse(pageHtml(30, null)),
      "https://www.amazon.com/dp/B0BXYZ1234",
      deps(),
      { onStage: (stage) => pending.push(stage.pending) },
    );

    expect(result?.outcome.status).toBe("not-enough-data");
    expect(pending).toEqual([[]]);
  });

  it("saves one history entry, not one per stage", async () => {
    const saveHistory = vi.fn().mockResolvedValue(undefined);
    await analyzePage(
      parse(pageHtml(30)),
      "https://www.amazon.com/dp/B0BXYZ1234",
      stagedDeps({ saveHistory }),
      { onStage: () => {} },
    );

    expect(saveHistory).toHaveBeenCalledOnce();
  });

  it("announces the page before any scoring, so a slow read can be reported", async () => {
    const recognised: string[] = [];
    await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", deps(), {
      onRecognised: (page) => recognised.push(page.productId),
    });

    expect(recognised).toEqual(["B0BXYZ1234"]);
  });

  it("says nothing at all about a page that is not a product page", async () => {
    const onRecognised = vi.fn();
    await analyzePage(parse(pageHtml(30)), "https://www.example.com/", deps(), { onRecognised });

    expect(onRecognised).not.toHaveBeenCalled();
  });
});

describe("mergeReviews, anonymous reviews", () => {
  it("drops a refetched anonymous review, so plumbing cannot read as duplicate text", () => {
    const anonymous = { rating: 5, text: "great", date: "2024-01-01", verified: true, reviewerId: null };
    expect(mergeReviews([anonymous], [{ ...anonymous }])).toHaveLength(1);
  });

  it("keeps an anonymous review that differs in any visible field", () => {
    const anonymous = { rating: 5, text: "great", date: "2024-01-01", verified: true, reviewerId: null };
    expect(mergeReviews([anonymous], [{ ...anonymous, rating: 4 }])).toHaveLength(2);
    expect(mergeReviews([anonymous], [{ ...anonymous, text: "good" }])).toHaveLength(2);
  });

  it("still trusts the reviewer id over the text when both reviews carry one", () => {
    const first = { rating: 5, text: "great", date: "2024-01-01", verified: true, reviewerId: "r1" };
    const second = { ...first, reviewerId: "r2" };
    expect(mergeReviews([first], [second])).toHaveLength(2);
  });
});

describe("analyzePage, a report survives its own bookkeeping", () => {
  it("still returns the report when the history write throws", async () => {
    const testDeps = deps({ saveHistory: vi.fn().mockRejectedValue(new Error("quota")) });
    const result = await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", testDeps);
    expect(result?.outcome.status).toBe("ok");
  });

  it("still returns the report when the contribution queue throws", async () => {
    const testDeps = deps({
      graphContribution: {
        isEnabled: vi.fn().mockResolvedValue(true),
        salt: "s",
        enqueue: vi.fn().mockRejectedValue(new Error("blocked")),
      },
    });
    const result = await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", testDeps);
    expect(result?.outcome.status).toBe("ok");
  });

  it("still saves history when the contribution queue throws first", async () => {
    const saveHistory = vi.fn().mockResolvedValue(undefined);
    const testDeps = deps({
      saveHistory,
      graphContribution: {
        isEnabled: vi.fn().mockResolvedValue(true),
        salt: "s",
        enqueue: vi.fn().mockRejectedValue(new Error("blocked")),
      },
    });
    await analyzePage(parse(pageHtml(30)), "https://www.amazon.com/dp/B0BXYZ1234", testDeps);
    expect(saveHistory).toHaveBeenCalledOnce();
  });
});

const PRODUCT_URL = "https://www.amazon.com/dp/B0BXYZ1234";

function productDocument(): ParentNode {
  return parse(pageHtml(40));
}

describe("what analyzePage remembers about a listing", () => {
  it("saves the product as a hash, never as a url or an id", async () => {
    const saveHistory = vi.fn().mockResolvedValue(undefined);
    const testDeps = { ...deps(), isHistoryEnabled: async () => true, saveHistory };

    await analyzePage(productDocument(), PRODUCT_URL, testDeps);

    const saved = saveHistory.mock.calls[0]?.[0] as { productKey: string };
    expect(saved.productKey).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(saved)).not.toContain("B0BXYZ1234");
    expect(JSON.stringify(saved)).not.toContain("amazon.com");
  });

  it("gives the same listing the same key on a second visit", async () => {
    const saveHistory = vi.fn().mockResolvedValue(undefined);
    const testDeps = { ...deps(), isHistoryEnabled: async () => true, saveHistory };

    await analyzePage(productDocument(), PRODUCT_URL, testDeps);
    await analyzePage(productDocument(), PRODUCT_URL, testDeps);

    const [first, second] = saveHistory.mock.calls.map((call) => call[0].productKey);
    expect(first).toBe(second);
  });

  it("asks what it read about this listing before, using that same key", async () => {
    const previousChecks = vi.fn().mockResolvedValue([]);
    const saveHistory = vi.fn().mockResolvedValue(undefined);
    const testDeps = { ...deps(), isHistoryEnabled: async () => true, saveHistory, previousChecks };

    await analyzePage(productDocument(), PRODUCT_URL, testDeps);

    expect(previousChecks).toHaveBeenCalledWith(saveHistory.mock.calls[0]?.[0].productKey);
  });

  it("carries what it read before out with the result", async () => {
    const earlier = [{ timestamp: 1, band: "clean" as const, adjustedRating: 4.4 }];
    const testDeps = { ...deps(), previousChecks: async () => earlier };

    const result = await analyzePage(productDocument(), PRODUCT_URL, testDeps);

    expect(result?.previousChecks).toEqual(earlier);
  });

  it("still reports when the lookup fails, rather than losing the analysis", async () => {
    const testDeps = {
      ...deps(),
      previousChecks: async () => {
        throw new Error("storage is gone");
      },
    };

    const result = await analyzePage(productDocument(), PRODUCT_URL, testDeps);

    expect(result?.outcome).toBeDefined();
    expect(result?.previousChecks).toEqual([]);
  });

  it("asks nothing when no lookup was wired in", async () => {
    const result = await analyzePage(productDocument(), PRODUCT_URL, deps());
    expect(result?.previousChecks).toEqual([]);
  });
});

describe("a build that carries no rules for the site", () => {
  const noFields: RulesDocument = { ...RULES, fields: {} };

  it("renders nothing, rather than claiming this page could not be read", async () => {
    const result = await analyzePage(
      productDocument(),
      PRODUCT_URL,
      deps({ rules: noFields }),
    );

    expect(result).toBeNull();
  });

  it("still reports a page it could not read once there are rules to run", async () => {
    const result = await analyzePage(parse("<div></div>"), PRODUCT_URL, deps());
    expect(result?.outcome).toEqual({ status: "unreadable" });
  });
});

describe("a listing on the watchlist", () => {
  const WATCHED = {
    watching: true,
    entry: null,
    changes: [{ kind: "band" as const, from: "clean", to: "mixed" }],
  };

  it("is checked against what it read when it was saved", async () => {
    const recordWatchedCheck = vi.fn().mockResolvedValue(WATCHED);

    const result = await analyzePage(
      parse(pageHtml(30)),
      "https://www.amazon.com/dp/B0BXYZ1234",
      deps({ recordWatchedCheck }),
    );

    expect(result?.watch).toEqual(WATCHED);
    const [productKey, reading] = recordWatchedCheck.mock.calls[0] ?? [];
    expect(productKey).toBe(result?.productKey);
    expect(productKey).not.toContain("B0BXYZ1234");
    expect(reading).toMatchObject({ band: expect.any(String), totalReviewCount: expect.any(Number) });
  });

  it("records nothing for a page that produced no report", async () => {
    const recordWatchedCheck = vi.fn();

    const result = await analyzePage(
      parse("<div></div>"),
      "https://www.amazon.com/dp/B0BXYZ1234",
      deps({ recordWatchedCheck }),
    );

    expect(recordWatchedCheck).not.toHaveBeenCalled();
    expect(result?.watch).toBeUndefined();
  });

  it("still shows the report when the watchlist cannot be written", async () => {
    const recordWatchedCheck = vi.fn().mockRejectedValue(new Error("no room"));

    const result = await analyzePage(
      parse(pageHtml(30)),
      "https://www.amazon.com/dp/B0BXYZ1234",
      deps({ recordWatchedCheck }),
    );

    expect(result?.outcome.status).toBe("ok");
    expect(result?.watch).toEqual({ watching: false, entry: null, changes: [] });
  });

  it("is not consulted at all by a build with no watchlist port", async () => {
    const result = await analyzePage(
      parse(pageHtml(30)),
      "https://www.amazon.com/dp/B0BXYZ1234",
      deps(),
    );

    expect(result?.watch).toEqual({ watching: false, entry: null, changes: [] });
  });
});
