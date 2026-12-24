import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BAND_COLORS, type Band } from "../score/report";

type Rgb = [number, number, number];

const TOKENS = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");
const POPUP = readFileSync(new URL("../entrypoints/popup/style.css", import.meta.url), "utf8");

function rgb(hex: string): Rgb {
  return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as Rgb;
}

// a row is drawn on paper, and on raised paper while the pointer is over it. light comes first in
// the file, dark second
function papers(theme: 0 | 1): Rgb[] {
  return ["paper", "paper-raised"].map((name) => {
    const found = [...TOKENS.matchAll(new RegExp(`--${name}: (#[0-9a-f]{6});`, "g"))][theme];
    return rgb(found?.[1] ?? "");
  });
}

// what the popup's dark theme does to these colours, by the matrix css defines for saturate()
function lifted(color: Rgb): Rgb {
  const [, brightness, saturate] = /brightness\(([\d.]+)\) saturate\(([\d.]+)\)/.exec(POPUP) ?? [];
  const s = Number(saturate);
  const [r, g, b] = color.map((channel) => Math.min(1, channel * Number(brightness))) as Rgb;
  const grey = 0.213 * r + 0.715 * g + 0.072 * b;
  return [r, g, b].map((channel) => Math.min(1, Math.max(0, grey + s * (channel - grey)))) as Rgb;
}

function luminance(color: Rgb): number {
  const [r, g, b] = color.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  ) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

describe.each(Object.keys(BAND_COLORS) as Band[])("the word %s in the popup", (band) => {
  const ink = rgb(BAND_COLORS[band]);

  it("can be read on light paper", () => {
    for (const paper of papers(0)) {
      expect(contrast(ink, paper)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("can be read on dark paper", () => {
    for (const paper of papers(1)) {
      expect(contrast(lifted(ink), paper)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
