import { describe, expect, it } from "vitest";
import { COPIES } from "../../site/src/data/demoListing";
import { demoReviews } from "../../site/src/lib/demoReviews";
import { sharedStart, underline, wrap } from "../../site/src/scene/pages";
import { storyAt } from "../../site/src/scene/story";
import { FLOATS, PAGE, ROWS, Strip, type Shape } from "../../site/src/scene/strip";

const REPEAT = [33, 46] as const;
const strip = new Strip(56, REPEAT);
const FOLDS = [0, 0.24, 0.62, 0.985, 1];

function rows(shape: Partial<Shape>) {
  strip.update({ fold: 0, stir: 0, time: 0, ...shape });
  return Array.from({ length: 56 * ROWS }, (_, row) => {
    const at = row * FLOATS;
    const [x = 0, y = 0, z = 0] = strip.rows.subarray(at, at + 3);
    return { x, y, z };
  });
}

const between = (a: { x: number; y: number; z: number }, b: typeof a) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe("the printout on the front page behaves like paper", () => {
  it.each(FOLDS)("keeps every page its own length, folded %s of the way", (fold) => {
    const points = rows({ fold, stir: 1, time: 2 });
    for (let page = 0; page < 56; page += 1) {
      let length = 0;
      for (let row = 1; row < ROWS; row += 1) {
        length += between(points[page * ROWS + row]!, points[page * ROWS + row - 1]!);
      }
      expect(Math.abs(length / PAGE - 1), `page ${page}`).toBeLessThan(0.05);
    }
  });

  it.each(FOLDS)("tears nowhere and stays above the floor, folded %s of the way", (fold) => {
    const points = rows({ fold, stir: 1, time: 5 });
    for (let page = 1; page < 56; page += 1) {
      expect(between(points[page * ROWS]!, points[page * ROWS - 1]!), `before page ${page}`).toBeLessThan(1e-3);
    }
    expect(Math.min(...points.map(({ y }) => y))).toBeGreaterThan(0);
  });

  it("puts the fourteen on top of one another when it is shut", () => {
    const points = rows({ fold: 1 });
    const pile = points.slice(REPEAT[0] * ROWS, (REPEAT[1] + 1) * ROWS).map(({ z }) => z);
    expect(Math.max(...pile) - Math.min(...pile)).toBeLessThan(PAGE * 1.2);
  });
});

describe("what is printed on it", () => {
  const texts = COPIES.map(({ text }) => text);

  it("fits on the page", () => {
    for (const { text } of demoReviews({ copies: true, phoneCase: true, sale: true })) {
      const lines = wrap(text);
      expect(lines.length).toBeLessThanOrEqual(4);
      expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(35);
      expect(lines.join(" ")).toBe(text);
    }
  });

  it("underlines what the copies share and leaves their endings alone", () => {
    const shared = sharedStart(texts);
    expect(texts[0]?.slice(0, shared)).toMatch(/you will not regret it$/);
    const strokes = underline(texts[1]!, shared, 10);
    expect(strokes).toHaveLength(wrap(texts[1]!).length);
    const lastLine = wrap(texts[1]!).at(-1)!;
    const last = strokes.at(-1)!;
    expect((last.to - last.from) * 64).toBeCloseTo(lastLine.length - "!!".length, 5);
  });

  // the front page says these in words
  it("ends the way the page says it does", () => {
    for (const ending of [" Thanks", " 10/10", " Wow"]) {
      expect(texts.filter((text) => text.endsWith(ending))).toHaveLength(2);
    }
    const reviews = demoReviews({ copies: true, phoneCase: false, sale: false });
    const day = reviews.find(({ addedBy }) => addedBy === "copies")!.date;
    expect(reviews.filter(({ date }) => date === day)).toHaveLength(COPIES.length);
    expect(COPIES.every(({ rating }) => rating === 5)).toBe(true);
  });
});

describe("where in the story somebody is", () => {
  const middles = [400, 1500, 2600, 3700];

  it("is a whole number at a stop and in between on the way", () => {
    expect(middles.map((middle) => storyAt(middles, middle))).toEqual([0, 1, 2, 3]);
    expect(storyAt(middles, 950)).toBeCloseTo(0.5);
  });

  it("neither starts early nor runs past the end", () => {
    expect(storyAt(middles, 0)).toBe(0);
    expect(storyAt(middles, 9000)).toBe(3);
    expect(storyAt([], 100)).toBe(0);
  });
});
