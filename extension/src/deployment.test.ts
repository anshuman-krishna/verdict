import { describe, expect, it } from "vitest";
import { CONTRIBUTION_ENDPOINT, httpsOrigin, REPUTATION_ENDPOINT, SITE_ORIGIN } from "./deployment";

describe("httpsOrigin", () => {
  it("reads an unset or empty variable as this build having none", () => {
    expect(httpsOrigin("WXT_SITE_ORIGIN", undefined)).toBeNull();
    expect(httpsOrigin("WXT_SITE_ORIGIN", "")).toBeNull();
  });

  it("takes a bare https origin", () => {
    expect(httpsOrigin("WXT_SITE_ORIGIN", "https://verdict.example")).toBe("https://verdict.example");
  });

  it("fails the build on anything else, rather than shipping one with no website", () => {
    for (const value of [
      "http://verdict.example",
      "https://verdict.example/",
      "https://verdict.example/history",
      "https://user@verdict.example",
      "https://*.example",
      "verdict.example",
    ]) {
      expect(() => httpsOrigin("WXT_SITE_ORIGIN", value), value).toThrow(/WXT_SITE_ORIGIN/);
    }
  });
});

it("derives both service endpoints from one origin", () => {
  expect(SITE_ORIGIN).toBe("https://verdict.example");
  expect(REPUTATION_ENDPOINT).toBe("https://api.verdict.example/v1/reputation/lookup");
  expect(CONTRIBUTION_ENDPOINT).toBe("https://api.verdict.example/v1/graph/contribute");
});
