import { describe, expect, it } from "vitest";
import { buildFeatureVector } from "../score/featureVector";
import { parseAnalysisResult } from "./internalMessages";

const REPORT = {
  serial: "7F2A-0091",
  band: "mixed",
  probability: 0.4,
  claimedRating: 4.6,
  adjustedRating: 3.9,
  totalReviewCount: 100,
  excludedReviewCount: 12,
  estimatedInorganicShare: 0.12,
  confidence: { low: 0.1, high: 0.2 },
  evidence: [],
  unavailableSignals: [],
  absentSignals: [],
  generatedAt: 1_772_000_000_000,
};
const VECTOR = buildFeatureVector([], { organicPrior: [], injectionKernel: [] });

function outcomeOf(outcome: unknown) {
  return parseAnalysisResult({ type: "verdict:analysis-result", outcome })?.outcome;
}

describe("parseAnalysisResult", () => {
  it("is null for any other message", () => {
    for (const other of [{ type: "verdict:history:list" }, null, "verdict:analysis-result", undefined]) {
      expect(parseAnalysisResult(other)).toBeNull();
    }
  });

  it("carries every outcome the scorer has", () => {
    for (const status of ["unreadable", "not-enough-data", "no-model"]) {
      expect(outcomeOf({ status })).toEqual({ status });
    }
    expect(outcomeOf({ status: "missing-features", missing: ["duplicate text"] })).toEqual({
      status: "missing-features",
      missing: ["duplicate text"],
    });
    expect(outcomeOf({ status: "ok", report: REPORT, featureVector: VECTOR })).toMatchObject({
      status: "ok",
      report: { band: "mixed", serial: "7F2A-0091" },
    });
  });

  it("keeps nothing beside what the outcome is made of", () => {
    expect(outcomeOf({ status: "no-model", reviews: ["somebody's words"] })).toEqual({
      status: "no-model",
    });
  });

  it("reads an outcome it does not know, or half of one, as no outcome", () => {
    for (const bad of [
      null,
      "ok",
      { status: "perfect" },
      { status: "missing-features" },
      { status: "ok" },
      { status: "ok", report: { ...REPORT, band: "constructor" }, featureVector: VECTOR },
      { status: "ok", report: REPORT, featureVector: { meetsMinimumData: true } },
    ]) {
      expect(outcomeOf(bad)).toBeNull();
    }
  });
});
