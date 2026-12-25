import { describe, expect, it } from "vitest";
import { COPIES } from "../../site/src/data/demoListing";
import { countedReviews, SORTINGS } from "../../site/src/lib/counted";
import { measure } from "../../site/src/lib/demo";
import { demoReviews } from "../../site/src/lib/demoReviews";
import { layFloors } from "../../site/src/scene/floors";
import { sharedStart, underline, wrap } from "../../site/src/scene/pages";
import { Sheets, type Floor } from "../../site/src/scene/sheets";
import { storyAt } from "../../site/src/scene/story";
import { FLOATS, PAGE, ROWS, Strip, type Shape } from "../../site/src/scene/strip";
import { ENGLISH_TRANSLATOR } from "../src/i18n/translator";
import { measuredLabel } from "../src/ui/panel";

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

describe("the pages once they are torn apart and sorted", () => {
  const listing = demoReviews({ copies: true, phoneCase: false, sale: false });
  const oldestFirst = [...listing].reverse();
  const counted = countedReviews(oldestFirst);
  const floors = layFloors(oldestFirst, SORTINGS.map((signal) => counted[signal]));
  const all = floors.map((floor, index) => [SORTINGS[index]!, floor] as const);

  // every page, some way into a flight from one floor to another. null is the strip
  function flown(from: Floor | null, to: Floor | null, seconds: number) {
    const sheets = new Sheets(56, [0, -20]);
    const shape = { fold: 0.985, stir: 0, time: 0 };
    strip.update(shape);
    sheets.send(from, -Infinity);
    sheets.place(strip.rows, 0);
    strip.update(shape);
    sheets.send(to, 0);
    sheets.place(strip.rows, seconds);
    return Array.from({ length: 56 }, (_, page) => Array.from({ length: ROWS }, (_, row) => {
      const at = (page * ROWS + row) * FLOATS;
      const [x = 0, y = 0, z = 0, , , turn = 0] = strip.rows.subarray(at, at + 6);
      return { x, y, z, turn, light: strip.rows[at + 8]! };
    }));
  }

  it("counts the pages that the number beside them is about", () => {
    const { evidence } = measure(listing, 0).measurements;
    const label = (signal: string) => measuredLabel(evidence.find((row) => row.signal === signal)!, ENGLISH_TRANSLATOR);
    const share = (pages: readonly number[]) => `${Math.round((pages.length / listing.length) * 100)}%`;
    expect(label("arrival timing")).toBe(`${share(counted["arrival timing"])} in bursts`);
    expect(label("duplicate text")).toBe(`${share(counted["duplicate text"])} repeated`);
    expect(label("different product")).toBe(`${share(counted["different product"])} never name it`);
    expect(label("rating shape")).toBe("not measured");
    // nearly all of the busy day, and hardly any of the rest
    const inBurst = counted["verification pattern"].filter((page) => counted["arrival timing"].includes(page));
    expect([inBurst.length, counted["arrival timing"].length]).toEqual([13, 14]);
    expect(counted["verification pattern"].length - inBurst.length).toBeLessThan(4);
  });

  it.each(all)("has a place for every page and lights the ones it counts: %s", (signal, floor) => {
    expect(floor).toHaveLength(56);
    expect([...floor.keys()].filter((page) => floor[page]?.counted)).toEqual(counted[signal]);
  });

  it.each(all.filter(([signal]) => signal !== "duplicate text"))("puts no page on another one: %s", (_, floor) => {
    floor.forEach((one, page) => floor.slice(page + 1).forEach((other, next) => {
      const apart = Math.abs(one.x - other.x) > 1 || Math.abs(one.z - other.z) > PAGE;
      expect(apart, `${page} and ${page + 1 + next}`).toBe(true);
    }));
  });

  it("fans out the ones that are the same, each over the one before", () => {
    const fan = counted["duplicate text"].map((page) => floors[SORTINGS.indexOf("duplicate text")]![page]!);
    fan.slice(1).forEach((spot, index) => {
      expect(spot.x - fan[index]!.x).toBeGreaterThan(0.3);
      expect(spot.y).toBeGreaterThan(fan[index]!.y + 0.008);
    });
  });

  it.each([
    ["torn off", null, floors[0]!],
    ["sorted again", floors[0]!, floors[4]!],
    ["put back together", floors[4]!, null],
  ] as const)("stretches no page and drops none through the floor while they are %s", (_, from, to) => {
    for (let seconds = 0; seconds <= 1.9; seconds += 0.05) {
      flown(from, to, seconds).forEach((points, page) => {
        const length = points.slice(1).reduce((sum, point, row) => sum + between(point, points[row]!), 0);
        expect(Math.abs(length / PAGE - 1), `page ${page} after ${seconds}`).toBeLessThan(0.05);
        expect(Math.min(...points.map(({ y }) => y)), `page ${page} after ${seconds}`).toBeGreaterThan(0);
      });
    }
  });

  it("ends up where it was sent, and back in one piece", () => {
    flown(null, floors[1]!, 9).forEach((points, page) => {
      const spot = floors[1]![page]!;
      const middle = points[(ROWS - 1) / 2]!;
      expect(middle.x).toBeCloseTo(spot.x, 5);
      expect(middle.z).toBeCloseTo(spot.z - 20, 5);
      expect(middle.light).toBe(spot.counted ? 1 : 0);
    });
    const whole = flown(floors[1]!, null, 9).flat();
    for (let page = 1; page < 56; page += 1) {
      expect(between(whole[page * ROWS]!, whole[page * ROWS - 1]!)).toBeLessThan(1e-3);
    }
    expect(whole.every(({ light }) => light === 1)).toBe(true);
  });

  it("changes its mind in the air without a jump", () => {
    const sheets = new Sheets(56, [0, -20]);
    const at = (seconds: number) => {
      strip.update({ fold: 0.985, stir: 0, time: 0 });
      sheets.place(strip.rows, seconds);
      return strip.rows.slice();
    };
    sheets.send(floors[0]!, 0);
    const before = at(0.8);
    sheets.send(floors[3]!, 0.8);
    const after = at(0.8);
    for (let k = 0; k < before.length; k += FLOATS) {
      expect(Math.hypot(before[k]! - after[k]!, before[k + 1]! - after[k + 1]!, before[k + 2]! - after[k + 2]!)).toBeLessThan(0.12);
    }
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
