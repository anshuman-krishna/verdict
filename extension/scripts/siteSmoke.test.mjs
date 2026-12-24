import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { contrast, decodePng, headersFor, readColour, spread, worstContrast } from "./siteSmoke.mjs";

function chunk(type, body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body, Buffer.alloc(4)]);
}

// rows are [filter, ...bytes]
function png(width, height, rows) {
  const size = Buffer.alloc(13);
  size.writeUInt32BE(width, 0);
  size.writeUInt32BE(height, 4);
  size.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", size),
    chunk("IDAT", deflateSync(Buffer.from(rows.flat()))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("reading a screenshot", () => {
  it("undoes every filter", () => {
    const picture = decodePng(png(2, 5, [
      [0, 10, 20, 30, 40, 50, 60],
      [1, 10, 20, 30, 30, 30, 30],
      [2, 1, 1, 1, 1, 1, 1],
      [3, 5, 10, 15, 15, 15, 15],
      [4, 0, 0, 0, 0, 0, 0],
    ]));
    const row = (y) => [...picture.data.subarray(y * 6, y * 6 + 6)];
    expect(row(0)).toEqual([10, 20, 30, 40, 50, 60]);
    expect(row(1)).toEqual([10, 20, 30, 40, 50, 60]);
    expect(row(2)).toEqual([11, 21, 31, 41, 51, 61]);
    expect(row(3)).toEqual([10, 20, 30, 40, 50, 60]);
    expect(row(4)).toEqual([10, 20, 30, 40, 50, 60]);
  });

  it("finds the worst place behind some words, not the average one", () => {
    const white = [255, 255, 255];
    const grey = [120, 120, 120];
    const rows = Array.from({ length: 20 }, () => [0, ...Array.from({ length: 20 }, (_, x) => (x < 10 ? white : grey)).flat()]);
    const picture = decodePng(png(20, 20, rows));
    const box = (left, right) => [{ left, right, top: 0, bottom: 20 }];
    expect(worstContrast(picture, box(0, 9), "rgb(0, 0, 0)")).toBeCloseTo(21, 5);
    expect(worstContrast(picture, box(0, 20), "rgb(0, 0, 0)")).toBeLessThan(5);
    expect(spread(picture)).toBe(405);
  });

  it("knows black on white is 21 to 1", () => {
    expect(contrast(readColour("rgb(0, 0, 0)"), readColour("rgb(255, 255, 255)"))).toBeCloseTo(21, 5);
  });
});

describe("the headers a page is served with", () => {
  const rules = "/*\n  X-One: 1\n\n# a note\n/rules/*\n  X-Two: a: b\n";

  it("takes every rule whose path matches", () => {
    expect(headersFor(rules, "/")).toEqual([["X-One", "1"]]);
    expect(headersFor(rules, "/rules/amazon.json")).toEqual([["X-One", "1"], ["X-Two", "a: b"]]);
  });
});
