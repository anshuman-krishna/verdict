import type { Review } from "../extract/types";
import { bandFromProbability } from "./band";
import {
  applyModel,
  MEDIAN_FRACTION,
  partitionImputed,
  selectModel,
  signalsFor,
  type ModelSet,
} from "./combine";
import { bundledEmbeddingBackend, type EmbeddingBackend } from "./embeddingBackend";
import { buildEvidence, buildMeasuredEvidence } from "./evidence";
import { buildFeatureVector, type FeatureVector, type FeatureVectorInputs } from "./featureVector";
import { bootstrap, interquartileRange } from "./bootstrap";
import { generateSerial, type Measurements, type Report, type ReportProvenance } from "./report";

export type ReportOutcome =
  // the page parsed as a product url, and nothing on it could be read
  | { status: "unreadable" }
  | { status: "not-enough-data" }
  | { status: "missing-features"; missing: string[] }
  // what was measured, with nothing to say what it adds up to
  | { status: "no-model"; measurements: Measurements }
  | { status: "ok"; report: Report; featureVector: FeatureVector };

export interface BuildReportOptions {
  reviews: readonly Review[];
  seed: string;
  claimedRating: number;
  model: ModelSet | null;
  priors: FeatureVectorInputs;
  now?: () => number;
  random?: () => number;
  bootstrapResamples?: number;
  productText?: string;
  locale?: string;
  signatureCache?: WeakMap<Review, bigint[]>;
  embeddingCache?: WeakMap<Review, number[]>;
  embeddingBackend?: EmbeddingBackend;
  flaggedReviewerIds?: ReadonlySet<string>;
  // feature groups the platform never records, from the registry
  absentSignals?: readonly string[];
  provenance?: ProvenanceInputs;
}

export interface ProvenanceInputs {
  extensionVersion: string;
  rulesVersion: number;
  rulesSite: string;
  modelTrainedAt: number | null;
  modelDigest: string | null;
  priorsKey: string | null;
}

// what the model actually weighs, so a dispute can be answered signal by signal
function provenanceOf(
  inputs: ProvenanceInputs,
  model: { coefficients: Record<string, number> },
  embedding: string,
): ReportProvenance {
  return { ...inputs, embedding, signals: signalsFor(Object.keys(model.coefficients)) };
}

function estimatedInorganicShare(vector: FeatureVector): number {
  return vector.ratingDeconvolution?.injectedShare ?? 0;
}

function adjustedRating(reviews: readonly Review[], claimedRating: number, excludedCount: number): number {
  const rated = reviews.filter((review): review is Review & { rating: number } => review.rating !== null);
  if (rated.length === 0 || excludedCount === 0) {
    return claimedRating;
  }
  const kept = [...rated].sort((a, b) => b.rating - a.rating).slice(excludedCount);
  if (kept.length === 0) {
    return claimedRating;
  }
  const total = kept.reduce((sum, review) => sum + review.rating, 0);
  return total / kept.length;
}

export function buildReport(options: BuildReportOptions): ReportOutcome {
  const now = options.now ?? Date.now;
  const backend = options.embeddingBackend ?? bundledEmbeddingBackend();
  const priors: FeatureVectorInputs = {
    ...options.priors,
    textNearDuplicationSignatureCache: options.signatureCache ?? new WeakMap(),
    textNearDuplicationLinkCache: new WeakMap(),
    listingDriftEmbeddingCache: options.embeddingCache ?? new WeakMap(),
    embeddingBackend: backend,
    productText: options.productText ?? "",
    locale: options.locale,
    flaggedReviewerIds: options.flaggedReviewerIds,
  };
  const vector = buildFeatureVector(options.reviews, priors);

  if (!vector.meetsMinimumData) {
    return { status: "not-enough-data" };
  }
  if (options.model === null) {
    return {
      status: "no-model",
      measurements: {
        claimedRating: options.claimedRating,
        reviewCount: options.reviews.length,
        evidence: buildMeasuredEvidence(vector, options.priors.organicPrior),
        generatedAt: now(),
      },
    };
  }

  // picked once, so resamples cannot switch
  const model = selectModel(options.model, vector);
  const result = applyModel(vector, model, { impute: MEDIAN_FRACTION });
  if (result.status === "insufficient-data") {
    return { status: "not-enough-data" };
  }
  if (result.status === "missing-features") {
    return { status: "missing-features", missing: result.missing };
  }

  const random = options.random ?? Math.random;
  const samples = bootstrap(
    options.reviews,
    (sample) => {
      const sampleVector = buildFeatureVector(sample, priors);
      // drawn per resample, so it widens
      const sampleResult = applyModel(sampleVector, model, { impute: random() });
      return sampleResult.status === "ok" ? sampleResult.probability : null;
    },
    { resamples: options.bootstrapResamples, random },
  ).filter((value): value is number => value !== null);
  const confidence = samples.length > 0
    ? interquartileRange(samples)
    : { low: result.probability, high: result.probability };

  const inorganicShare = estimatedInorganicShare(vector);
  const excludedReviewCount = Math.min(
    options.reviews.length,
    Math.round(inorganicShare * options.reviews.length),
  );
  const generatedAt = now();
  const imputed = partitionImputed(result.imputed, options.absentSignals ?? []);

  const report: Report = {
    serial: generateSerial(options.seed, generatedAt),
    band: bandFromProbability(result.probability),
    probability: result.probability,
    claimedRating: options.claimedRating,
    adjustedRating: adjustedRating(options.reviews, options.claimedRating, excludedReviewCount),
    totalReviewCount: options.reviews.length,
    excludedReviewCount,
    estimatedInorganicShare: inorganicShare,
    confidence,
    evidence: buildEvidence(vector),
    unavailableSignals: imputed.unavailable,
    absentSignals: imputed.absent,
    generatedAt,
    ...(options.provenance === undefined
      ? {}
      : { provenance: provenanceOf(options.provenance, model, backend.identity) }),
  };

  return { status: "ok", report, featureVector: vector };
}
