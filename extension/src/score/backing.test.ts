import { describe, expect, it } from "vitest";
import type { Review } from "../extract/types";
import { syntheticReviews } from "../perf/syntheticLoad";
import { buildBacking, MAX_EXCERPTS } from "./backing";
import { buildFeatureVector } from "./featureVector";
import { DEFAULT_PRIORS } from "./priors";

function review(overrides: Partial<Review> = {}): Review {
  return { rating: 5, text: null, date: null, verified: true, reviewerId: null, ...overrides };
}

function on(day: number): string {
  return new Date(Date.UTC(2026, 0, day)).toISOString().slice(0, 10);
}

const KETTLE = { ...DEFAULT_PRIORS, productText: "stovetop kettle kitchen" };

// one a day, then eight unverified five stars saying the same thing on one day
const QUIET = syntheticReviews({ count: 40, duplicateShare: 0 }).map(({ text }, day) =>
  review({ rating: 4, date: on(day + 1), text }));
const COPIED = Array.from({ length: 8 }, () =>
  review({ date: on(45), verified: false, text: "Best kettle ever, my whole family loves it, buy two!" }));

describe("buildBacking", () => {
  it("agrees with the numbers the scorer reports for the same reviews", () => {
    for (const reviews of [[...QUIET, ...COPIED], syntheticReviews({ count: 200, seed: 7 })]) {
      const vector = buildFeatureVector(reviews, KETTLE);
      const backing = buildBacking(reviews, KETTLE);
      expect(backing.arrivals?.bars.reduce((total, bar) => total + bar.count, 0)).toBe(reviews.length);
      expect(backing.duplicates[0]?.size ?? 0).toBe(
        Math.round(vector.textNearDuplication.largestClusterShare * reviews.length),
      );
      expect(backing.offTopic.length).toBe(
        Math.min(MAX_EXCERPTS, vector.listingDrift.offTopicCount),
      );
      expect(backing.arrivals?.bursts.length).toBe(
        Math.min(3, vector.temporalBurst?.burstCount ?? 0),
      );
    }
  });

  it("names the day a burst happened and who in it was unverified", () => {
    const backing = buildBacking([...QUIET, ...COPIED], KETTLE);
    expect(backing.arrivals?.bursts).toEqual([{ from: on(45), to: on(45), count: 8 }]);
    expect(backing.verification).toMatchObject({
      inBursts: { unverified: 8, known: 8 },
      everywhere: { unverified: 8, known: 48 },
    });
    expect(backing.verification?.excerpts[0]?.text).toBe(COPIED[0]?.text);
  });

  it("quotes a few of each and never all of them", () => {
    const backing = buildBacking([...QUIET, ...COPIED], KETTLE);
    expect(backing.duplicates[0]?.size).toBe(8);
    expect(backing.duplicates[0]?.excerpts).toHaveLength(MAX_EXCERPTS);
  });

  it("cuts a long review at a word", () => {
    const text = "wonderful ".repeat(100);
    const [cluster] = buildBacking([review({ text }), review({ text })], KETTLE).duplicates;
    expect(cluster?.excerpts[0]?.text).toMatch(/^(wonderful )+wonderful…$/);
    expect(cluster?.excerpts[0]?.text?.length).toBeLessThan(170);
  });

  it("does not turn a month into a day", () => {
    const vague = review({ text: "same words here again", date: "2026-02-01", datePrecision: "month" });
    const [cluster] = buildBacking([vague, { ...vague }], KETTLE).duplicates;
    expect(cluster?.excerpts[0]?.date).toBeNull();
  });

  it("offers an expected shape only once somebody has estimated one", () => {
    expect(buildBacking(QUIET, KETTLE).ratings?.expected).toBeNull();
    const organicPrior = [0.05, 0.05, 0.1, 0.2, 0.6];
    expect(buildBacking(QUIET, { ...KETTLE, organicPrior }).ratings?.expected).toEqual(organicPrior);
  });

  it("widens the bars rather than drawing a year of them", () => {
    const year = [review({ date: "2025-01-01" }), review({ date: "2025-12-31" })];
    const arrivals = buildBacking(year, KETTLE).arrivals;
    expect(arrivals?.daysPerBar).toBe(7);
    expect(arrivals?.bars.length).toBeLessThanOrEqual(60);
    expect(arrivals?.bars.at(-1)?.count).toBe(1);
  });

  it("has nothing to show for no reviews", () => {
    expect(buildBacking([], KETTLE)).toEqual({
      ratings: null,
      arrivals: null,
      verification: null,
      duplicates: [],
      offTopic: [],
    });
  });
});
