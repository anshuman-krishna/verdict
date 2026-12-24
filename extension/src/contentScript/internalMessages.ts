import type { ReportOutcome } from "../score/buildReport";
import { parseFeatureVector } from "../score/featureVector";
import { parseMeasurements, parseStoredReport } from "../score/report";

export const ANALYSIS_RESULT_TYPE = "verdict:analysis-result";

export interface AnalysisResultMessage {
  type: typeof ANALYSIS_RESULT_TYPE;
  outcome: ReportOutcome | null;
}

const MAX_MISSING_SIGNALS = 16;

function parseOutcome(value: unknown): ReportOutcome | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const outcome = value as Record<string, unknown>;
  switch (outcome.status) {
    case "unreadable":
    case "not-enough-data":
      return { status: outcome.status };
    case "no-model": {
      const measurements = parseMeasurements(outcome.measurements);
      return measurements === null ? null : { status: "no-model", measurements };
    }
    case "missing-features":
      return Array.isArray(outcome.missing)
        ? {
          status: "missing-features",
          missing: outcome.missing
            .filter((name): name is string => typeof name === "string")
            .slice(0, MAX_MISSING_SIGNALS),
        }
        : null;
    case "ok": {
      const report = parseStoredReport(outcome.report);
      const featureVector = parseFeatureVector(outcome.featureVector);
      return report === null || featureVector === null
        ? null
        : { status: "ok", report, featureVector };
    }
    default:
      return null;
  }
}

// this one ends up on the toolbar and, for a check the website asked for, on the website.
// null when it is some other message, and an outcome that does not read is no outcome
export function parseAnalysisResult(value: unknown): AnalysisResultMessage | null {
  if (
    typeof value !== "object" ||
    value === null ||
    (value as Record<string, unknown>).type !== ANALYSIS_RESULT_TYPE
  ) {
    return null;
  }
  return {
    type: ANALYSIS_RESULT_TYPE,
    outcome: parseOutcome((value as Record<string, unknown>).outcome),
  };
}
