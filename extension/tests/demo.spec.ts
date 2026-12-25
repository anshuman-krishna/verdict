import { describe, expect, it } from "vitest";
import { COPIES, ORDINARY, PHONE_CASE, SALE } from "../../site/src/data/demoListing";
import { countedReviews } from "../../site/src/lib/counted";
import { demoReviews, measure, type DemoChoices } from "../../site/src/lib/demo";
import { stacked } from "../../site/src/lib/demoReviews";
import { captionFor, remarkOn, UNMARKED } from "../../site/src/lib/demoWords";

const NOTHING: DemoChoices = { copies: false, phoneCase: false, sale: false };

function run(choices: Partial<DemoChoices> = {}) {
  const reviews = demoReviews({ ...NOTHING, ...choices });
  const { measurements, backing } = measure(reviews, 0);
  const valueOf = (signal: string) =>
    measurements.evidence.find((row) => row.signal === signal)?.value ?? null;
  // who added the reviews that a number is about, null for the ones that were always there
  const countedBy = (signal: keyof ReturnType<typeof countedReviews>) =>
    countedReviews(reviews)[signal].map((index) => reviews[index]!.addedBy);
  const remark = remarkOn({ ...NOTHING, ...choices }, measurements);
  return { reviews, measurements, backing, valueOf, countedBy, remark };
}

const percent = (share: number | null) => `${Math.round((share ?? NaN) * 100)}%`;

// the page says these things in words, so they had better stay true
describe("the demo listing", () => {
  it("is quiet before anything is done to it", () => {
    const { reviews, valueOf } = run();
    expect(reviews).toHaveLength(ORDINARY.length);
    expect(valueOf("arrival timing")).toBe(0);
    expect(valueOf("duplicate text")).toBe(0);
  });

  it("shows fourteen copies as one cluster, one burst and mostly unverified", () => {
    const { backing } = run({ copies: true });
    expect(backing.duplicates).toHaveLength(1);
    expect(backing.duplicates[0]?.size).toBe(COPIES.length);
    expect(backing.arrivals?.bursts).toHaveLength(1);
    expect(backing.verification?.inBursts.unverified).toBe(13);
  });

  it("shows an honest sale as a burst and nothing else", () => {
    const { backing, valueOf } = run({ sale: true });
    expect(backing.arrivals?.bursts.map((burst) => burst.count)).toEqual([SALE.length]);
    expect(backing.duplicates).toEqual([]);
    expect(backing.verification?.inBursts.unverified).toBe(0);
    expect(valueOf("verification pattern")).toBe(0);
  });

  it("tells the phone case by eleven in a row, not by the share", () => {
    const before = run();
    const after = run({ phoneCase: true });
    const share = after.valueOf("different product") ?? 0;
    expect(before.valueOf("different product")).toBeGreaterThan(0.5);
    expect(share - (before.valueOf("different product") ?? 0)).toBeLessThan(0.1);
    expect(after.reviews).toHaveLength(ORDINARY.length + PHONE_CASE.length);

    const { run: longest, excerpts } = after.backing.unnamed;
    expect(longest?.count).toBe(11);
    expect(before.backing.unnamed.run?.count ?? 0).toBeLessThan(11);
    const texts = PHONE_CASE.map(({ text }) => text);
    expect(excerpts.map(({ text }) => texts.includes(text ?? ""))).toEqual([true, true, true]);
  });

  it("measures no rating shape, since nobody has worked one out", () => {
    expect(run({ copies: true }).valueOf("rating shape")).toBeNull();
  });
});

describe("what the page says about each way to tick the boxes", () => {
  it("nothing: a high share of a quiet listing never names it", () => {
    const { remark, valueOf } = run();
    expect(remark).toContain(`"Different product" is at ${percent(valueOf("different product"))}`);
    expect(ORDINARY.some(({ text }) => text === "Tea tastes like tea again.")).toBe(true);
  });

  it("the copies: two rows at the same share, and a third that is about the same day", () => {
    const { remark, valueOf } = run({ copies: true });
    expect(remark).toContain(`Timing and duplicate text both come to ${percent(valueOf("arrival timing"))}`);
    expect(valueOf("duplicate text")).toBe(valueOf("arrival timing"));
    expect(remark).toContain(`unverified ${valueOf("verification pattern")?.toFixed(1)} times as often`);
  });

  it("the phone case: a share that is easy to miss", () => {
    const { remark, valueOf, backing } = run({ phoneCase: true });
    expect(remark).toContain(`"Different product" is at ${percent(valueOf("different product"))}`);
    expect(remark).toContain(`${percent(run().valueOf("different product"))} when nothing is wrong`);
    expect(remark).toContain("eleven reviews in a row");
    expect(backing.unnamed.run?.count).toBe(11);
  });

  it("the copies and the sale: two bursts, and only one of them repeats itself", () => {
    const { backing, countedBy, reviews } = run({ copies: true, sale: true });
    expect(backing.arrivals?.bursts).toHaveLength(2);
    expect(new Set(countedBy("duplicate text"))).toEqual(new Set(["copies"]));
    expect(countedBy("duplicate text")).toHaveLength(COPIES.length);
    const day = reviews.find(({ addedBy }) => addedBy === "sale")!.date;
    expect(new Date(day).toUTCString()).toMatch(/^Sun/);
  });

  it("the copies and the phone case: one is in three rows, the other only in the last", () => {
    const { countedBy, valueOf, backing } = run({ copies: true, phoneCase: true });
    for (const signal of ["arrival timing", "verification pattern", "duplicate text"] as const) {
      expect(countedBy(signal), signal).toContain("copies");
      expect(countedBy(signal), signal).not.toContain("phoneCase");
    }
    expect(countedBy("different product")).toContain("phoneCase");
    expect(valueOf("different product")).toBeLessThan(run().valueOf("different product")!);
    expect(backing.unnamed.run?.count).toBe(11);
  });

  it("the phone case and the sale: the harmless one is what shows", () => {
    const { remark, backing, valueOf } = run({ phoneCase: true, sale: true });
    expect(backing.arrivals?.bursts.map(({ count }) => count)).toEqual([SALE.length]);
    expect(remark).toContain(`${percent(valueOf("arrival timing"))} of the listing in one burst`);
    expect(valueOf("different product")! - run().valueOf("different product")!).toBeLessThan(0.1);
  });
});

describe("the chart and the list next to the panel", () => {
  const EVERYTHING = { copies: true, phoneCase: true, sale: true };
  const states = [...Array(8).keys()].map((bits) => ({
    copies: (bits & 1) > 0,
    phoneCase: (bits & 2) > 0,
    sale: (bits & 4) > 0,
  }));

  // the page holds all of them from the start, and a box only shows or hides its own
  it.each(states)("is one listing with parts left out: %o", (choices) => {
    const everything = demoReviews(EVERYTHING);
    const places = stacked(everything);
    const left = [...everything.keys()].filter((index) => {
      const { addedBy } = everything[index]!;
      return addedBy === null || choices[addedBy];
    });
    expect(demoReviews(choices)).toEqual(left.map((index) => everything[index]));
    expect(stacked(demoReviews(choices))).toEqual(left.map((index) => places[index]));
  });

  it("says what is marked, and only when something is", () => {
    expect(captionFor("duplicate text", 14)).toContain("the 14 that say nearly the same thing");
    expect(captionFor("duplicate text", 0)).toBe(UNMARKED);
    expect(captionFor("rating shape", 56)).toBe(UNMARKED);
    expect(captionFor(undefined, 0)).toBe(UNMARKED);
  });
});
