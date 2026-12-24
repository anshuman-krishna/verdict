import { describe, expect, it } from "vitest";
import { COPIES, ORDINARY, PHONE_CASE, SALE } from "../../site/src/data/demoListing";
import { demoReviews, measure, type DemoChoices } from "../../site/src/lib/demo";

const NOTHING: DemoChoices = { copies: false, phoneCase: false, sale: false };

function run(choices: Partial<DemoChoices> = {}) {
  const reviews = demoReviews({ ...NOTHING, ...choices });
  const { measurements, backing } = measure(reviews, 0);
  const valueOf = (signal: string) =>
    measurements.evidence.find((row) => row.signal === signal)?.value ?? null;
  return { reviews, measurements, backing, valueOf };
}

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
