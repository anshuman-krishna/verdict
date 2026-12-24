// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { Holdings } from "../storage/holdings";
import { platformLabel, renderOptions } from "./optionsPage";

function callbacks() {
  return {
    onToggleAnalysis: vi.fn(),
    onTogglePlatform: vi.fn(),
    onToggleHistory: vi.fn(),
    onToggleReputationLookup: vi.fn(),
    onToggleGraphContribution: vi.fn(),
    onExportJson: vi.fn(),
    onExportCsv: vi.fn(),
    onDeleteAll: vi.fn(),
    onClearCache: vi.fn(),
    onClearWatchlist: vi.fn(),
    onClearQueue: vi.fn(),
    onAcknowledgePolicy: vi.fn(),
    onImport: vi.fn(),
  };
}

const NOTHING_HELD: Holdings = {
  checks: 0,
  watched: 0,
  cachedProducts: 0,
  oldestCachedAt: null,
  queuedContributions: 0,
  nextContributionAt: null,
};

const ONE_CHECK: Holdings = { ...NOTHING_HELD, checks: 1 };

function state(overrides: Partial<Parameters<typeof renderOptions>[1]> = {}) {
  return {
    analysisEnabled: true,
    serviceAvailable: true,
    siteAvailable: true,
    historyEnabled: true,
    reputationLookupEnabled: false,
    graphContributionEnabled: false,
    holdings: NOTHING_HELD,
    ...overrides,
  };
}

describe("renderOptions", () => {
  it("names the page with one top level heading", () => {
    const container = document.createElement("div");
    renderOptions(container, state({}), callbacks());
    expect([...container.querySelectorAll("h1")].map((heading) => heading.textContent)).toEqual(["verdict"]);
  });

  it("reflects the current history toggle state", () => {
    const container = document.createElement("div");
    renderOptions(container, state({ historyEnabled: true }), callbacks());
    expect(container.querySelector<HTMLInputElement>(".history-toggle")?.checked).toBe(true);
  });

  it("reflects a disabled history toggle state", () => {
    const container = document.createElement("div");
    renderOptions(container, state({ historyEnabled: false }), callbacks());
    expect(container.querySelector<HTMLInputElement>(".history-toggle")?.checked).toBe(false);
  });

  it("calls onToggleHistory with the new checked state", () => {
    const container = document.createElement("div");
    const cbs = callbacks();
    renderOptions(container, state({ historyEnabled: false }), cbs);

    const toggle = container.querySelector<HTMLInputElement>(".history-toggle") as HTMLInputElement;
    toggle.checked = true;
    toggle.dispatchEvent(new Event("change"));

    expect(cbs.onToggleHistory).toHaveBeenCalledWith(true);
  });

  it("reflects the current reputation lookup toggle state", () => {
    const container = document.createElement("div");
    renderOptions(container, state({ reputationLookupEnabled: true }), callbacks());
    expect(container.querySelector<HTMLInputElement>(".reputation-toggle")?.checked).toBe(true);
  });

  it("calls onToggleReputationLookup with the new checked state", () => {
    const container = document.createElement("div");
    const cbs = callbacks();
    renderOptions(container, state(), cbs);

    const toggle = container.querySelector<HTMLInputElement>(".reputation-toggle") as HTMLInputElement;
    toggle.checked = true;
    toggle.dispatchEvent(new Event("change"));

    expect(cbs.onToggleReputationLookup).toHaveBeenCalledWith(true);
  });

  it("calls onExportJson and onExportCsv when clicked", () => {
    const container = document.createElement("div");
    const cbs = callbacks();
    renderOptions(container, state({ holdings: ONE_CHECK }), cbs);

    container.querySelector<HTMLButtonElement>(".export-json")?.click();
    container.querySelector<HTMLButtonElement>(".export-csv")?.click();

    expect(cbs.onExportJson).toHaveBeenCalledOnce();
    expect(cbs.onExportCsv).toHaveBeenCalledOnce();
  });

  it("requires a second click on delete all checks before calling onDeleteAll", () => {
    const container = document.createElement("div");
    const cbs = callbacks();
    renderOptions(container, state({ holdings: ONE_CHECK }), cbs);

    const button = container.querySelector<HTMLButtonElement>(".delete-all");
    button?.click();
    expect(cbs.onDeleteAll).not.toHaveBeenCalled();
    expect(button?.textContent).toBe("Confirm delete");

    button?.click();
    expect(cbs.onDeleteAll).toHaveBeenCalledOnce();
  });

  it("offers only the import while there is no check to export or delete", () => {
    const container = document.createElement("div");
    renderOptions(container, state(), callbacks());

    expect(container.querySelector(".export-json")).toBeNull();
    expect(container.querySelector(".export-csv")).toBeNull();
    expect(container.querySelector(".delete-all")).toBeNull();
    expect(container.querySelector(".import-history")).not.toBeNull();
  });

  it("mentions the check page only in a build that has a website", () => {
    const container = document.createElement("div");

    renderOptions(container, state({ siteAvailable: true }), callbacks());
    expect(container.textContent).toContain("the check page on the website");

    renderOptions(container, state({ siteAvailable: false }), callbacks());
    expect(container.textContent).not.toContain("website");
  });

  it("leaves the keyboard on a switch that was just flipped", () => {
    const container = document.createElement("div");
    document.body.append(container);
    renderOptions(container, state(), callbacks());
    container.querySelector<HTMLElement>(".analysis-toggle")?.focus();

    renderOptions(container, state({ analysisEnabled: false }), callbacks());

    expect(document.activeElement).toBe(container.querySelector(".analysis-toggle"));
    container.remove();
  });

  describe("graph contribution, disclosure before consent", () => {
    it("reflects the current toggle state", () => {
      const container = document.createElement("div");
      renderOptions(container, state({ graphContributionEnabled: true }), callbacks());
      expect(container.querySelector<HTMLInputElement>(".contribution-toggle")?.checked).toBe(true);
    });

    it("starts with the disclosure hidden", () => {
      const container = document.createElement("div");
      renderOptions(container, state(), callbacks());
      expect(container.querySelector<HTMLElement>(".disclosure")?.hidden).toBe(true);
    });

    it("checking the box reveals the disclosure instead of calling back immediately", () => {
      const container = document.createElement("div");
      const cbs = callbacks();
      renderOptions(container, state(), cbs);

      const toggle = container.querySelector<HTMLInputElement>(".contribution-toggle") as HTMLInputElement;
      toggle.checked = true;
      toggle.dispatchEvent(new Event("change"));

      expect(cbs.onToggleGraphContribution).not.toHaveBeenCalled();
      expect(container.querySelector<HTMLElement>(".disclosure")?.hidden).toBe(false);
    });

    it("only calls onToggleGraphContribution(true) after Confirm, not merely checking the box", () => {
      const container = document.createElement("div");
      const cbs = callbacks();
      renderOptions(container, state(), cbs);

      const toggle = container.querySelector<HTMLInputElement>(".contribution-toggle") as HTMLInputElement;
      toggle.checked = true;
      toggle.dispatchEvent(new Event("change"));
      container.querySelector<HTMLButtonElement>(".contribution-confirm")?.click();

      expect(cbs.onToggleGraphContribution).toHaveBeenCalledWith(true);
      expect(container.querySelector<HTMLElement>(".disclosure")?.hidden).toBe(true);
    });

    it("Cancel hides the disclosure and unchecks the box without calling back", () => {
      const container = document.createElement("div");
      const cbs = callbacks();
      renderOptions(container, state(), cbs);

      const toggle = container.querySelector<HTMLInputElement>(".contribution-toggle") as HTMLInputElement;
      toggle.checked = true;
      toggle.dispatchEvent(new Event("change"));
      container.querySelector<HTMLButtonElement>(".contribution-cancel")?.click();

      expect(cbs.onToggleGraphContribution).not.toHaveBeenCalled();
      expect(toggle.checked).toBe(false);
      expect(container.querySelector<HTMLElement>(".disclosure")?.hidden).toBe(true);
    });

    it("unchecking an enabled box calls back immediately, with no disclosure to show", () => {
      const container = document.createElement("div");
      const cbs = callbacks();
      renderOptions(container, state({ graphContributionEnabled: true }), cbs);

      const toggle = container.querySelector<HTMLInputElement>(".contribution-toggle") as HTMLInputElement;
      toggle.checked = false;
      toggle.dispatchEvent(new Event("change"));

      expect(cbs.onToggleGraphContribution).toHaveBeenCalledWith(false);
    });
  });
});

describe("a build with no reviewer network", () => {
  it("offers neither switch and says nothing is sent", () => {
    const container = document.createElement("div");
    renderOptions(container, state({ serviceAvailable: false }), callbacks());
    expect(container.querySelector(".reputation-toggle")).toBeNull();
    expect(container.querySelector(".contribution-toggle")).toBeNull();
    expect(container.textContent?.replaceAll(/\s+/g, " ")).toContain("nothing here is ever sent");
  });
});

describe("the history loss notice", () => {
  it("warns that uninstalling deletes history, beside the export buttons", () => {
    const container = document.createElement("div");
    renderOptions(container, state({ holdings: ONE_CHECK }), callbacks());
    const section = container.querySelector(".setting:last-of-type");
    expect(section?.textContent).toContain("Uninstalling Verdict deletes it");
    expect(section?.querySelector(".export-json")).not.toBeNull();
  });
});

describe("what this browser is holding", () => {
  const NOW = Date.parse("2026-03-01T12:00:00Z");

  function held(overrides: Partial<Holdings> = {}) {
    return state({ holdings: { ...NOTHING_HELD, ...overrides }, now: NOW });
  }

  it("says plainly when it is holding nothing", () => {
    const container = document.createElement("div");
    renderOptions(container, held(), callbacks());

    const text = container.querySelector(".holdings")?.textContent ?? "";
    expect(text).toContain("No checks saved.");
    expect(text).toContain("No review pages held.");
    expect(text).toContain("Nothing waiting to be sent.");
  });

  it("counts the checks it has saved", () => {
    const container = document.createElement("div");
    renderOptions(container, held({ checks: 1204 }), callbacks());
    expect(container.querySelector(".holdings")?.textContent).toContain("1,204 checks saved");
  });

  it("counts the listings it has cached, and when the oldest was read", () => {
    const container = document.createElement("div");
    renderOptions(
      container,
      held({ cachedProducts: 3, oldestCachedAt: NOW - 2 * 86_400_000 }),
      callbacks(),
    );

    const text = container.querySelector(".holdings")?.textContent ?? "";
    expect(text).toContain("3 listings held, without review text.");
    expect(text).toContain("read 2 days ago");
  });

  it("says how much is queued and when the first of it leaves", () => {
    const container = document.createElement("div");
    renderOptions(
      container,
      held({ queuedContributions: 42, nextContributionAt: NOW + 2 * 60 * 60 * 1000 }),
      callbacks(),
    );

    const text = container.querySelector(".holdings")?.textContent ?? "";
    expect(text).toContain("42 hashed rows waiting to be sent.");
    expect(text).toContain("in about 2 hours");
  });

  it("clears the cached review pages when asked", () => {
    const container = document.createElement("div");
    const cbs = callbacks();
    renderOptions(container, held({ cachedProducts: 3 }), cbs);

    container.querySelector<HTMLButtonElement>(".clear-cache")?.click();

    expect(cbs.onClearCache).toHaveBeenCalledOnce();
  });

  it("clears what is waiting to be sent when asked", () => {
    const container = document.createElement("div");
    const cbs = callbacks();
    renderOptions(container, held({ queuedContributions: 42 }), cbs);

    container.querySelector<HTMLButtonElement>(".clear-queue")?.click();

    expect(cbs.onClearQueue).toHaveBeenCalledOnce();
  });

  it("offers no button to clear something it is not holding", () => {
    const container = document.createElement("div");
    renderOptions(container, held(), callbacks());

    expect(container.querySelector(".clear-watchlist")).toBeNull();
    expect(container.querySelector(".clear-cache")).toBeNull();
    expect(container.querySelector(".clear-queue")).toBeNull();
  });

  it("leaves the queue out of a build with nowhere to send it, unless something is in it", () => {
    const container = document.createElement("div");

    renderOptions(container, { ...held(), serviceAvailable: false }, callbacks());
    expect(container.querySelector(".holdings")?.textContent).not.toContain("Waiting to be sent");

    renderOptions(container, { ...held({ queuedContributions: 3 }), serviceAvailable: false }, callbacks());
    expect(container.querySelector(".clear-queue")).not.toBeNull();
  });
});

describe("the privacy notice", () => {
  const CHANGE = {
    version: 4,
    effectiveAt: Date.UTC(2026, 5, 1),
    summary: "Reputation lookups will batch across tabs.",
  };

  it("is absent when nothing has changed", () => {
    const container = document.createElement("div");
    renderOptions(container, state(), callbacks());
    expect(container.querySelector(".policy-notice")).toBeNull();
  });

  it("sits above the switches it is about", () => {
    const container = document.createElement("div");
    renderOptions(container, state({ pendingPolicyChanges: [CHANGE] }), callbacks());
    const notice = container.querySelector(".policy-notice");
    const firstSetting = container.querySelector(".setting");
    if (notice === null || firstSetting === null) {
      throw new Error("the notice and the settings should both be rendered");
    }
    const position = notice.compareDocumentPosition(firstSetting);
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("acknowledges on request", () => {
    const container = document.createElement("div");
    const cbs = callbacks();
    renderOptions(container, state({ pendingPolicyChanges: [CHANGE] }), cbs);
    container.querySelector<HTMLButtonElement>(".policy-ack")?.click();
    expect(cbs.onAcknowledgePolicy).toHaveBeenCalledTimes(1);
  });
});

describe("importing history", () => {
  it("offers an import next to the exports", () => {
    const container = document.createElement("div");
    renderOptions(container, state(), callbacks());
    expect(container.querySelector(".import-history")).not.toBeNull();
  });

  it("says that csv cannot come back in", () => {
    const container = document.createElement("div");
    renderOptions(container, state(), callbacks());
    expect(container.textContent).toContain("CSV is for spreadsheets and cannot be imported");
  });

  it("accepts only json, so a csv is not offered in the picker", () => {
    const container = document.createElement("div");
    renderOptions(container, state(), callbacks());
    const input = container.querySelector<HTMLInputElement>(".import-file");
    expect(input?.accept).toBe("application/json,.json");
  });

  it("hands the chosen file to the callback", () => {
    const container = document.createElement("div");
    const cbs = callbacks();
    renderOptions(container, state(), cbs);
    const input = container.querySelector<HTMLInputElement>(".import-file");
    if (input === null) {
      throw new Error("no file input");
    }
    const file = new File(["[]"], "verdict-history.json", { type: "application/json" });
    Object.defineProperty(input, "files", { value: [file] });
    input.dispatchEvent(new Event("change"));
    expect(cbs.onImport).toHaveBeenCalledWith(file);
  });

  it("says nothing when no file was chosen", () => {
    const container = document.createElement("div");
    const cbs = callbacks();
    renderOptions(container, state(), cbs);
    const input = container.querySelector<HTMLInputElement>(".import-file");
    input?.dispatchEvent(new Event("change"));
    expect(cbs.onImport).not.toHaveBeenCalled();
  });

  it("shows nothing until an import has run", () => {
    const container = document.createElement("div");
    renderOptions(container, state(), callbacks());
    expect(container.querySelector(".import-result")).toBeNull();
  });

  it("reports the result where a screen reader will announce it", () => {
    const container = document.createElement("div");
    renderOptions(container, state({ importMessage: "Added 23 checks." }), callbacks());
    const result = container.querySelector(".import-result");
    expect(result?.textContent).toContain("Added 23 checks.");
    expect(result?.getAttribute("role")).toBe("status");
  });

  it("escapes a message rather than rendering it", () => {
    const container = document.createElement("div");
    renderOptions(container, state({ importMessage: "<img src=x onerror=alert(1)>" }), callbacks());
    expect(container.querySelector(".import-result img")).toBeNull();
  });
});

describe("the watchlist on the options page", () => {
  it("says what watching means while nothing is watched", () => {
    const container = document.createElement("div");
    renderOptions(container, state(), callbacks());
    const holdings = container.querySelector(".holdings")?.textContent ?? "";
    expect(holdings).toContain("Nothing watched.");
  });

  it("counts what is watched, and offers to let go of all of it", () => {
    const container = document.createElement("div");
    const cbs = callbacks();
    renderOptions(container, state({ holdings: { ...NOTHING_HELD, watched: 3 } }), cbs);
    expect(container.querySelector(".holdings")?.textContent).toContain("3 listings watched.");

    container.querySelector<HTMLButtonElement>(".clear-watchlist")?.click();

    expect(cbs.onClearWatchlist).toHaveBeenCalledOnce();
  });
});

describe("the switch that stops verdict reading anything", () => {
  const platforms = [
    { id: "amazon", label: "Amazon", paused: false },
    { id: "google-maps", label: "Google Maps", paused: true },
  ];

  it("reflects the current state", () => {
    const container = document.createElement("div");
    renderOptions(container, state({ analysisEnabled: false }), callbacks());
    expect(container.querySelector<HTMLInputElement>(".analysis-toggle")?.checked).toBe(false);
  });

  it("calls onToggleAnalysis with the new state", () => {
    const container = document.createElement("div");
    const cbs = callbacks();
    renderOptions(container, state({ analysisEnabled: true }), cbs);

    const toggle = container.querySelector<HTMLInputElement>(".analysis-toggle") as HTMLInputElement;
    toggle.checked = false;
    toggle.dispatchEvent(new Event("change"));

    expect(cbs.onToggleAnalysis).toHaveBeenCalledWith(false);
  });

  it("shows a box per platform, ticked for the ones it reads", () => {
    const container = document.createElement("div");
    renderOptions(container, state({ platforms }), callbacks());

    const boxes = container.querySelectorAll<HTMLInputElement>(".platform-toggle");
    expect([...boxes].map((box) => [box.dataset.site, box.checked])).toEqual([
      ["amazon", true],
      ["google-maps", false],
    ]);
  });

  it("says nothing about where when the build reads one platform", () => {
    const container = document.createElement("div");
    renderOptions(container, state({ platforms: [platforms[0]!] }), callbacks());
    expect(container.querySelector(".platforms")).toBeNull();
  });

  it("reports unticking a platform as pausing it", () => {
    const container = document.createElement("div");
    const cbs = callbacks();
    renderOptions(container, state({ platforms }), cbs);

    const box = container.querySelector<HTMLInputElement>(".platform-toggle") as HTMLInputElement;
    box.checked = false;
    box.dispatchEvent(new Event("change"));

    expect(cbs.onTogglePlatform).toHaveBeenCalledWith("amazon", true);
  });

  it("leaves the platforms alone while nothing is being read at all", () => {
    const container = document.createElement("div");
    renderOptions(container, state({ analysisEnabled: false, platforms }), callbacks());
    const boxes = container.querySelectorAll<HTMLInputElement>(".platform-toggle");
    expect([...boxes].every((box) => box.disabled)).toBe(true);
  });
});

describe("platformLabel", () => {
  it("names a platform the way a reader would write it", () => {
    expect(platformLabel("amazon")).toBe("Amazon");
    expect(platformLabel("google-maps")).toBe("Google Maps");
  });
});
