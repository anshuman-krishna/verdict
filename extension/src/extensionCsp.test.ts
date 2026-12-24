import { describe, expect, it } from "vitest";
import { extensionPagesCsp } from "./extensionCsp";
import { SITES, storefrontHosts, type SiteDefinition } from "./extract/sites";

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy.split("; ").map((directive) => {
      const [name = "", ...sources] = directive.split(" ");
      return [name, sources];
    }),
  );
}

describe("extensionPagesCsp", () => {
  it("allows no request at all in a build with no website and no service", () => {
    expect(directives(extensionPagesCsp([])).get("connect-src")).toEqual(["'none'"]);
  });

  it("allows requests to the origins this build was given and to nothing else", () => {
    const origins = ["https://verdict.example", "https://api.verdict.example"];
    expect(directives(extensionPagesCsp(origins)).get("connect-src")).toEqual(origins);
  });

  it("runs only what the package carries", () => {
    const policy = directives(extensionPagesCsp([]));
    expect(policy.get("default-src")).toEqual(["'none'"]);
    expect(policy.get("script-src")).toEqual(["'self'"]);
    expect(policy.get("style-src")).toEqual(["'self'"]);
  });

  it("loads a picture from a storefront this build ships for, or from its cdn, and nowhere else", () => {
    const amazon = SITES.find((site) => site.id === "amazon") as SiteDefinition;
    const sites = [
      { ...amazon, imageHosts: ["cdn.example"] },
      { ...amazon, id: "unfinished", status: "draft" as const, imageHosts: ["draft.example"] },
    ];
    const images = directives(extensionPagesCsp([], sites)).get("img-src");
    expect(images).toEqual([
      "'self'",
      ...storefrontHosts([amazon]).map((host) => `https://${host}`),
      "https://*.cdn.example",
    ]);
  });
});
