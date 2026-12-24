import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { countQueuedContributions, enqueueContributionEdges } from "../graph/queue";
import { getGraphContributionEnabled, getReputationLookupEnabled } from "../storage/settings";
import { setServiceFeature } from "./serviceFeatures";

const SERVICE = ["https://api.verdict.example/*"];

function permissions(granted = true) {
  return {
    request: vi.fn().mockResolvedValue(granted),
    remove: vi.fn().mockResolvedValue(true),
  };
}

describe.each([
  { feature: "reputation", stored: getReputationLookupEnabled },
  { feature: "contribution", stored: getGraphContributionEnabled },
] as const)("setServiceFeature, $feature", ({ feature, stored }) => {
  it("requests the permission and persists true when it is granted", async () => {
    const permissionApi = permissions();
    const setEnabled = vi.fn().mockResolvedValue(undefined);

    await expect(setServiceFeature(feature, true, { permissionApi, setEnabled })).resolves.toBe(true);

    expect(permissionApi.request).toHaveBeenCalledWith(SERVICE);
    expect(setEnabled).toHaveBeenCalledWith(true);
    expect(permissionApi.remove).not.toHaveBeenCalled();
  });

  it("does not persist true, and reports false, when the permission is denied", async () => {
    const setEnabled = vi.fn();
    const result = await setServiceFeature(feature, true, {
      permissionApi: permissions(false),
      setEnabled,
    });
    expect(result).toBe(false);
    expect(setEnabled).not.toHaveBeenCalled();
  });

  it("releases the permission when neither feature needs it any more", async () => {
    const permissionApi = permissions();
    const setEnabled = vi.fn().mockResolvedValue(undefined);

    const result = await setServiceFeature(feature, false, {
      permissionApi,
      setEnabled,
      isOtherEnabled: async () => false,
    });

    expect(result).toBe(false);
    expect(setEnabled).toHaveBeenCalledWith(false);
    expect(permissionApi.remove).toHaveBeenCalledWith(SERVICE);
  });

  it("keeps the permission while the other feature still needs it", async () => {
    const permissionApi = permissions();
    const setEnabled = vi.fn().mockResolvedValue(undefined);

    await setServiceFeature(feature, false, {
      permissionApi,
      setEnabled,
      isOtherEnabled: async () => true,
    });

    expect(setEnabled).toHaveBeenCalledWith(false);
    expect(permissionApi.remove).not.toHaveBeenCalled();
  });

  it("writes the real setting when nothing is injected", async () => {
    await setServiceFeature(feature, true, { permissionApi: permissions() });
    await expect(stored()).resolves.toBe(true);
  });

  it("asks for nothing in a build with no service, and cannot be turned on", async () => {
    const permissionApi = permissions();
    const setEnabled = vi.fn();
    const options = { permissionApi, setEnabled, serviceOrigin: null };

    await expect(setServiceFeature(feature, true, options)).resolves.toBe(false);
    expect(permissionApi.request).not.toHaveBeenCalled();
    expect(setEnabled).not.toHaveBeenCalled();
  });

  it("can still be turned off in a build with no service", async () => {
    const permissionApi = permissions();
    const setEnabled = vi.fn().mockResolvedValue(undefined);

    await setServiceFeature(feature, false, { permissionApi, setEnabled, serviceOrigin: null });

    expect(setEnabled).toHaveBeenCalledWith(false);
    expect(permissionApi.remove).not.toHaveBeenCalled();
  });
});

describe("the contribution queue when the setting changes", () => {
  it("empties the real queue, so nothing held back for its delay survives the opt out", async () => {
    await enqueueContributionEdges([
      {
        reviewerHash: "a".repeat(64),
        productHash: "b".repeat(64),
        starRating: 5,
        weekBucket: 2800,
        verified: true,
        minhashSignature: [],
      },
    ]);
    expect(await countQueuedContributions()).toBeGreaterThan(0);

    await setServiceFeature("contribution", false, { permissionApi: permissions() });

    expect(await countQueuedContributions()).toBe(0);
  });

  it("leaves the queue alone when contribution is being turned on", async () => {
    const clearQueue = vi.fn().mockResolvedValue(undefined);
    await setServiceFeature("contribution", true, { permissionApi: permissions(), clearQueue });
    expect(clearQueue).not.toHaveBeenCalled();
  });

  it("leaves the queue alone when only lookups are turned off", async () => {
    const clearQueue = vi.fn().mockResolvedValue(undefined);
    await setServiceFeature("reputation", false, { permissionApi: permissions(), clearQueue });
    expect(clearQueue).not.toHaveBeenCalled();
  });
});
