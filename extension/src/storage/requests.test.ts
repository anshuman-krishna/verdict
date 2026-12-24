import { describe, expect, it } from "vitest";
import { buildFeatureVector } from "../score/featureVector";
import { EMBEDDING_DIMENSIONS } from "../score/textEmbedding";
import { STORAGE_MESSAGE_TYPE } from "./messages";
import { MAX_REVIEWS_PER_REQUEST, MAX_TITLE_LENGTH, parseStorageRequest } from "./requests";
import { toStored } from "./reviewsCodec";

const KEY = "a".repeat(64);

const REPORT = {
  serial: "7F2A-0091",
  band: "mixed",
  probability: 0.4,
  claimedRating: 4.6,
  adjustedRating: 3.9,
  totalReviewCount: 100,
  excludedReviewCount: 12,
  estimatedInorganicShare: 0.12,
  confidence: { low: 0.1, high: 0.2 },
  evidence: [],
  unavailableSignals: [],
  absentSignals: [],
  generatedAt: 1_772_000_000_000,
};
const ENTRY = {
  title: "a kettle",
  thumbnailUrl: null,
  report: REPORT,
  featureVector: buildFeatureVector([], { organicPrior: [], injectionKernel: [] }),
  productKey: KEY,
};
const REVIEW = toStored({
  rating: 5,
  text: "boils water, which is all I asked of it",
  date: "2026-01-01",
  verified: true,
  reviewerId: "r-1",
});
const EDGE = {
  reviewerHash: KEY,
  productHash: "b".repeat(64),
  starRating: 5,
  weekBucket: 2_800,
  verified: null,
  minhashSignature: REVIEW.textSignature,
};
const READING = {
  at: 1_772_000_000_000,
  band: "mixed",
  probability: 0.4,
  claimedRating: 4.6,
  adjustedRating: 3.9,
  totalReviewCount: 100,
  features: { "temporalBurst.burstCount": 2 },
};

function parse(op: string, fields: Record<string, unknown> = {}) {
  return parseStorageRequest({ type: STORAGE_MESSAGE_TYPE, op, ...fields });
}

const putReviews = (review: Record<string, unknown>) =>
  parse("reviews-put", { productId: "p", site: "amazon", reviews: [review], pagesFetched: 1 });

describe("what the content script really sends", () => {
  it("reads every op back as it was written", () => {
    const listing = { productKey: KEY, site: "amazon", title: "a kettle", thumbnailUrl: null, reading: READING };
    for (const [op, fields] of Object.entries({
      settings: {},
      "analysis-allowed": { site: "amazon" },
      rules: { site: "google-maps" },
      "history-add": { entry: ENTRY },
      "history-of-product": { productKey: KEY },
      "contribution-enqueue": { edges: [EDGE, { ...EDGE, minhashSignature: [] }] },
      "watch-add": { listing },
      "watch-remove": { productKey: KEY },
      "watch-check": { productKey: KEY, reading: READING },
      "reviews-get": { productId: "B0ABCDEF12", site: "amazon" },
      "reviews-put": {
        productId: "B0ABCDEF12",
        site: "amazon",
        reviews: [REVIEW, { ...REVIEW, datePrecision: "month" }],
        pagesFetched: 5,
        exhausted: true,
      },
    })) {
      expect(parse(op, fields), op).toEqual({ type: STORAGE_MESSAGE_TYPE, op, ...fields });
    }
  });

  it("drops a field nobody named rather than storing it", () => {
    const parsed = putReviews({ ...REVIEW, text: "the review itself" });
    expect(JSON.stringify(parsed)).not.toContain("the review itself");
  });

  it("cuts a title to what a list can show", () => {
    expect(parse("history-add", { entry: { ...ENTRY, title: "x".repeat(10_000) } }))
      .toMatchObject({ entry: { title: "x".repeat(MAX_TITLE_LENGTH) } });
  });

  it("keeps no thumbnail from a host the storefronts do not serve images from", () => {
    expect(parse("history-add", { entry: { ...ENTRY, thumbnailUrl: "https://evil.example/a.gif" } }))
      .toMatchObject({ entry: { thumbnailUrl: null } });
  });
});

describe("what it never sends", () => {
  it("refuses a message of another type, an op of another build and no op at all", () => {
    expect(parseStorageRequest(null)).toBeNull();
    expect(parseStorageRequest({ type: "verdict:history:list" })).toBeNull();
    expect(parse("settings-set", { historyEnabled: true })).toBeNull();
    expect(parseStorageRequest({ type: STORAGE_MESSAGE_TYPE })).toBeNull();
  });

  it("refuses a product key that is not a hash", () => {
    for (const productKey of ["", "k1", KEY.toUpperCase(), `${KEY}0`, 7, null]) {
      expect(parse("history-of-product", { productKey })).toBeNull();
      expect(parse("watch-remove", { productKey })).toBeNull();
      expect(parse("watch-check", { productKey, reading: READING })).toBeNull();
    }
  });

  it("refuses a report or a vector that does not read", () => {
    expect(parse("history-add", { entry: { ...ENTRY, report: { band: "mixed" } } })).toBeNull();
    expect(parse("history-add", { entry: { ...ENTRY, featureVector: {} } })).toBeNull();
    expect(parse("history-add", {})).toBeNull();
  });

  it("refuses more reviews than any listing read can hold", () => {
    const reviews = new Array(MAX_REVIEWS_PER_REQUEST + 1).fill(REVIEW);
    expect(parse("reviews-put", { productId: "p", site: "amazon", reviews, pagesFetched: 1 })).toBeNull();
    expect(parse("contribution-enqueue", { edges: new Array(MAX_REVIEWS_PER_REQUEST + 1).fill(EDGE) }))
      .toBeNull();
  });

  it("refuses a cached review the scorer would throw on later", () => {
    for (const bad of [
      { rating: "5" },
      { rating: 11 },
      { rating: Number.NaN },
      { date: "yesterday" },
      { date: "2026-13-45" },
      { datePrecision: "hour" },
      { verified: "yes" },
      { reviewerId: "r".repeat(1_000) },
      { textSignature: ["1", "2"] },
      { textSignature: new Array(128).fill("0x1f") },
      { textTermCounts: [1, 2, 3] },
      { textTermCounts: [EMBEDDING_DIMENSIONS, 1] },
      { textTermCounts: ["1", "1"] },
      { textTermCounts: new Array(EMBEDDING_DIMENSIONS * 2 + 2).fill(1) },
    ]) {
      expect(putReviews({ ...REVIEW, ...bad }), JSON.stringify(bad).slice(0, 60)).toBeNull();
    }
  });

  it("refuses an edge the service would refuse, before it can spoil a batch", () => {
    for (const bad of [
      { reviewerHash: "someone@example.com" },
      { starRating: 4.5 },
      { starRating: 0 },
      { weekBucket: -1 },
      { weekBucket: 1.5 },
      { minhashSignature: ["1"] },
    ]) {
      expect(parse("contribution-enqueue", { edges: [{ ...EDGE, ...bad }] }), JSON.stringify(bad))
        .toBeNull();
    }
  });

  it("refuses a page count that is not a count", () => {
    for (const pagesFetched of [-1, 1.5, "2", undefined, 1e9]) {
      expect(parse("reviews-put", { productId: "p", site: "amazon", reviews: [], pagesFetched }))
        .toBeNull();
    }
  });
});
