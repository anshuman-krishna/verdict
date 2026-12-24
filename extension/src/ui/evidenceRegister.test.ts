// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { newTranslator } from "../i18n/translator";
import type { Backing } from "../score/backing";
import { SIGNAL_NAMES } from "../score/combine";
import type { EvidenceRow, Measurements } from "../score/report";
import { createPanelElement, getPanelShadowRootForTesting, measuredLabel, type VerdictPanelElement } from "./panel";

const NOW = Date.UTC(2026, 2, 1);

function row(signal: string, value: number | null, detail = "a sentence"): EvidenceRow {
  return { signal, strength: "weak", detail, value };
}

function measured(evidence: EvidenceRow[]): Measurements {
  return { claimedRating: 4.6, reviewCount: 142, evidence, generatedAt: NOW };
}

const EMPTY: Backing = {
  ratings: null,
  arrivals: null,
  verification: null,
  duplicates: [],
  unnamed: { excerpts: [], run: null },
};

function draw(
  evidence: EvidenceRow[],
  backing?: Backing,
  translator?: ReturnType<typeof newTranslator>,
): { panel: VerdictPanelElement; root: ShadowRoot } {
  const panel = createPanelElement(document);
  document.body.appendChild(panel);
  panel.renderMeasurements(measured(evidence), NOW, { backing, translator });
  return { panel, root: getPanelShadowRootForTesting(panel) };
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("a panel with nothing to score with", () => {
  it("says so, and shows no band, no adjusted rating and no rosette", () => {
    const { root } = draw([row("arrival timing", 0.2)]);
    expect(root.querySelector(".measured h2")?.textContent).toBe("Measured, not scored");
    expect(root.querySelector(".measured .summary")?.textContent).toBe("142 reviews read, 4.6 claimed.");
    expect(root.querySelector(".rosette, .adjusted, .specimen-strip")).toBeNull();
  });

  it("puts the number on each row and says what it counts, not a word nobody calibrated", () => {
    expect(measuredLabel(row("arrival timing", 0.214))).toBe("21% in bursts");
    expect(measuredLabel(row("verification pattern", 1.84))).toBe("1.8x unverified");
    expect(measuredLabel(row("different product", 0.66))).toBe("66% never name it");
    expect(measuredLabel(row("rating shape", null))).toBe("not measured");
  });

  it("has a unit for every signal there is", () => {
    for (const signal of Object.values(SIGNAL_NAMES)) {
      expect(measuredLabel(row(signal, 0.5)), signal).not.toMatch(/^[\d.]+[%x]$/);
    }
  });

  it("asks for a copy and says whether there was one", () => {
    const { panel, root } = draw([]);
    const onCopy = vi.fn();
    panel.addEventListener("verdict:copy", onCopy);
    const button = root.querySelector<HTMLButtonElement>(".copy");
    button?.click();
    expect(onCopy).toHaveBeenCalledOnce();
    panel.showCopied(false);
    expect(button?.textContent).toBe("could not copy");
    panel.showCopied(true);
    expect(button?.textContent).toBe("copied");
  });

  it("lets the keyboard out, since the page behind it is still in use", () => {
    const { panel, root } = draw([row("arrival timing", 0.2)]);
    const last = [...root.querySelectorAll("button")].at(-1) as HTMLButtonElement;
    last.focus();
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    panel.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
  });
});

describe("the reviews behind a row", () => {
  it("quotes them inside the row they belong to, closed until asked for", () => {
    const { root } = draw([row("duplicate text", 0.1), row("different product", 0)], {
      ...EMPTY,
      duplicates: [{
        size: 8,
        excerpts: [{ rating: 5, date: "2026-01-14", text: "best kettle ever" }],
      }],
    });
    const [first, second] = root.querySelectorAll<HTMLElement>(".detail");
    expect(first?.hidden).toBe(true);
    root.querySelector<HTMLButtonElement>(".row-toggle")?.click();
    expect(first?.hidden).toBe(false);
    expect(first?.textContent).toContain("8 reviews that read almost the same:");
    expect(first?.querySelector("blockquote")?.textContent).toBe("best kettle ever");
    expect(first?.querySelector(".source")?.textContent).toBe("5 stars, Jan 14, 2026");
    expect(second?.querySelector(".excerpts")).toBeNull();
  });

  it("says how long the longest run of unnamed reviews is, and when", () => {
    const { root } = draw([row("different product", 0.6)], {
      ...EMPTY,
      unnamed: {
        excerpts: [{ rating: 5, date: "2026-01-03", text: "Fits my phone." }],
        run: { from: "2026-01-01", to: "2026-02-03", count: 11 },
      },
    });
    expect(root.querySelector(".detail")?.textContent).toContain(
      "The longest run of them is 11, from Jan 1, 2026 to Feb 3, 2026.",
    );
    expect(root.querySelector("blockquote")?.textContent).toBe("Fits my phone.");
  });

  it("treats a review as text, whatever is written in it", () => {
    const { root } = draw([row("different product", 0.1)], {
      ...EMPTY,
      unnamed: {
        excerpts: [{ rating: null, date: null, text: `<img src=x onerror="alert(1)">` }],
        run: null,
      },
    });
    expect(root.querySelector("img")).toBeNull();
    expect(root.querySelector("blockquote")?.textContent).toBe(`<img src=x onerror="alert(1)">`);
  });

  it("says why a review read on an earlier visit has no words", () => {
    const { root } = draw([row("duplicate text", 0.1)], {
      ...EMPTY,
      duplicates: [{ size: 2, excerpts: [{ rating: 5, date: null, text: null }] }],
    });
    expect(root.querySelector("blockquote")).toBeNull();
    expect(root.querySelector(".absent")?.textContent).toContain("earlier visit");
    expect(root.querySelector(".source")?.textContent).toBe("5 stars, no exact date");
  });

  it("marks the burst on the timeline and names its day in words", () => {
    const { root } = draw([row("arrival timing", 0.2)], {
      ...EMPTY,
      arrivals: {
        from: "2026-01-01",
        to: "2026-01-04",
        daysPerBar: 1,
        bars: [
          { count: 1, burst: false },
          { count: 0, burst: false },
          { count: 9, burst: true },
          { count: 1, burst: false },
        ],
        bursts: [{ from: "2026-01-03", to: "2026-01-03", count: 9 }],
      },
    });
    expect(root.querySelectorAll(".arrivals rect")).toHaveLength(3);
    expect(root.querySelectorAll(".arrivals .burst")).toHaveLength(1);
    expect(root.querySelector(".bursts li")?.textContent).toBe("Jan 3, 2026: 9 reviews");
    expect(root.querySelector(".arrivals")?.getAttribute("aria-label")).toBe(
      "Reviews per day from Jan 1, 2026 to Jan 4, 2026",
    );
  });

  it("draws the usual shape only when it has been given one", () => {
    const observed = [0.1, 0, 0.1, 0.2, 0.6];
    const without = draw([row("rating shape", null)], { ...EMPTY, ratings: { observed, expected: null } });
    expect(without.root.querySelectorAll(".stars-row")).toHaveLength(5);
    expect(without.root.querySelectorAll(".mark")).toHaveLength(0);
    const given = draw([row("rating shape", 0.1)], {
      ...EMPTY,
      ratings: { observed, expected: [0.05, 0.05, 0.1, 0.2, 0.6] },
    });
    expect(given.root.querySelectorAll(".mark")).toHaveLength(5);
  });

  it("prints a storefront's date as that date, whatever the reader's clock says", () => {
    expect(newTranslator("en-GB").day("2026-01-01")).toBe("1 Jan 2026");
  });
});
