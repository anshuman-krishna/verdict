import { describe, expect, it } from "vitest";
import { dataCollectionPermissions, servicePermissions } from "./dataCollection";

const ORIGINS = ["https://api.verdict.example/*"];

describe("what the firefox manifest says is collected", () => {
  it("says none, and offers nothing, in a build with no service to send to", () => {
    expect(dataCollectionPermissions(null)).toEqual({ required: ["none"] });
  });

  it("still requires none in a build with a service, and leaves the rest to be asked for", () => {
    const declared = dataCollectionPermissions("https://api.verdict.example");
    expect(declared.required).toEqual(["none"]);
    expect(declared.optional).not.toHaveLength(0);
  });
});

describe("what switching the reviewer network on asks for", () => {
  it("asks firefox for exactly the data the manifest named as optional", () => {
    expect(servicePermissions(ORIGINS, true)).toEqual({
      origins: ORIGINS,
      data_collection: dataCollectionPermissions("https://api.verdict.example").optional,
    });
  });

  it("mentions only the host to chrome, which refuses a request it does not know", () => {
    expect(servicePermissions(ORIGINS, false)).toEqual({ origins: ORIGINS });
  });
});
