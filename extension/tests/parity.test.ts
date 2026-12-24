import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { DatePrecision } from "../src/extract/normalise";
import {
  applyModel,
  quantileValue,
  selectModel,
  type CombinerModel,
  type ModelSet,
} from "../src/score/combine";
import { buildFeatureVector } from "../src/score/featureVector";
import type { FeatureVector } from "../src/score/featureVector";
import { fromLexicon, hashedTerms } from "../src/score/embeddingBackend";
import { lexiconBytes, parseLexicon } from "../src/score/lexicon";
import { listingIdentityDrift } from "../src/score/listingDrift";
import { DEFAULT_INJECTION_KERNEL, DEFAULT_ORGANIC_PRIOR, priorsFor } from "../src/score/priors";
import { categoryKeys } from "../src/score/categoryKey";
import { ratingDeconvolution } from "../src/score/ratingDeconvolution";
import { reviewerGraphShare } from "../src/score/reviewerGraph";
import { detectTemporalBursts } from "../src/score/temporalBurst";
import { cosineSimilarity, embedText, hashTerms } from "../src/score/textEmbedding";
import {
  estimateJaccard,
  minhashSignature,
  shingle,
  textNearDuplication,
} from "../src/score/textNearDuplication";
import { verificationConcentration } from "../src/score/verificationConcentration";

const VECTORS_PATH = fileURLToPath(
  new URL("../../tests/parity/vectors.jsonl", import.meta.url),
);

const CONTINUOUS_TOLERANCE = 1e-6;

interface Vector {
  signal: string;
  input: Record<string, unknown>;
  expected: Record<string, unknown>;
}

function loadVectors(): Vector[] {
  const text = readFileSync(VECTORS_PATH, "utf-8");
  return text
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as Vector);
}

function assertClose(actual: unknown, expected: unknown, path: string): void {
  if (typeof expected === "number" && typeof actual === "number") {
    expect(Math.abs(actual - expected), `${path}: ${actual} vs ${expected}`).toBeLessThanOrEqual(
      CONTINUOUS_TOLERANCE,
    );
    return;
  }
  if (Array.isArray(expected) && Array.isArray(actual)) {
    expect(actual.length, `${path}.length`).toBe(expected.length);
    expected.forEach((value, i) => assertClose(actual[i], value, `${path}[${i}]`));
    return;
  }
  if (expected !== null && typeof expected === "object" && actual !== null && typeof actual === "object") {
    for (const key of Object.keys(expected)) {
      assertClose((actual as Record<string, unknown>)[key], (expected as Record<string, unknown>)[key], `${path}.${key}`);
    }
    return;
  }
  expect(actual, path).toEqual(expected);
}

describe("typescript signals against the shared parity vectors", () => {
  for (const [index, vector] of loadVectors().entries()) {
    it(`vector ${index}: ${vector.signal}`, () => {
      const actual = run(vector);
      assertClose(actual, vector.expected, vector.signal);
    });
  }
});

function run(vector: Vector): unknown {
  switch (vector.signal) {
    case "ratingDeconvolution": {
      const { observed, organicPrior, injectionKernel } = vector.input as {
        observed: number[];
        organicPrior: number[];
        injectionKernel: number[];
      };
      return ratingDeconvolution(observed, organicPrior, injectionKernel);
    }
    case "verificationConcentration": {
      const { reviews } = vector.input as {
        reviews: { rating: number | null; verified: boolean | null; insideBurst: boolean }[];
      };
      return verificationConcentration(reviews);
    }
    case "temporalBurst": {
      const { dailyCounts, windowDays, percentile } = vector.input as {
        dailyCounts: number[];
        windowDays: number;
        percentile: number;
      };
      return detectTemporalBursts(dailyCounts, windowDays, percentile);
    }
    case "textNearDuplication": {
      const { reviews } = vector.input as { reviews: { text: string | null }[] };
      return textNearDuplication(reviews);
    }
    case "textNearDuplicationEstimatedJaccard": {
      const { textA, textB, numPermutations } = vector.input as {
        textA: string;
        textB: string;
        numPermutations: number;
      };
      const signatureA = minhashSignature(shingle(textA, 5), numPermutations);
      const signatureB = minhashSignature(shingle(textB, 5), numPermutations);
      return { estimatedJaccard: estimateJaccard(signatureA, signatureB) };
    }
    case "categoryKeys": {
      const { category } = vector.input as { category: string | null };
      return { keys: categoryKeys(category) };
    }
    case "categoryPriors": {
      const { category } = vector.input as { category: string | null };
      const resolved = priorsFor(category);
      return {
        key: resolved.key,
        organicPrior: resolved.inputs.organicPrior,
        injectionKernel: resolved.inputs.injectionKernel,
      };
    }
    case "sharedPriors": {
      const { observed } = vector.input as { observed: number[] };
      return ratingDeconvolution(
        observed,
        DEFAULT_ORGANIC_PRIOR,
        DEFAULT_INJECTION_KERNEL,
      );
    }
    case "textEmbeddingTermCounts": {
      const { text, dimensions } = vector.input as { text: string; dimensions: number };
      return { termCounts: hashTerms(text, dimensions) };
    }
    case "textEmbeddingCosine": {
      const { textA, textB, productText } = vector.input as {
        textA: string;
        textB: string;
        productText: string;
      };
      const a = embedText(textA) as number[];
      const b = embedText(textB) as number[];
      const product = embedText(productText) as number[];
      return {
        aWithProduct: cosineSimilarity(a, product),
        bWithProduct: cosineSimilarity(b, product),
        aWithB: cosineSimilarity(a, b),
      };
    }
    case "lexiconEmbedding": {
      const { lexicon, text } = vector.input as { lexicon: string; text: string };
      const parsed = parseLexicon(lexiconBytes(lexicon) as Uint8Array);
      if (parsed === null) {
        return { dimensions: null, vector: null };
      }
      const backend = fromLexicon(parsed, "parity");
      return { dimensions: backend.dimensions, vector: backend.embed(text) };
    }
    case "listingDrift": {
      const { reviews, days, productText, locale } = vector.input as {
        reviews: { text: string | null }[];
        days: (number | null)[];
        productText: string;
        locale?: string;
      };
      return listingIdentityDrift(reviews, days, productText, { locale });
    }
    case "reviewerGraph": {
      const { reviewerIds, flagged } = vector.input as {
        reviewerIds: (string | null)[];
        flagged: string[];
      };
      return reviewerGraphShare(
        reviewerIds.map((reviewerId) => ({ reviewerId })),
        new Set(flagged),
      );
    }
    case "featureVector": {
      const { reviews, organicPrior, injectionKernel, productText, flaggedReviewerIds } = vector.input as {
        reviews: {
          rating: number | null;
          text: string | null;
          date: string | null;
          datePrecision?: DatePrecision;
          verified: boolean | null;
          reviewerId: string | null;
        }[];
        organicPrior: number[];
        injectionKernel: number[];
        productText?: string;
        flaggedReviewerIds?: string[];
      };
      const result = buildFeatureVector(reviews, {
        organicPrior,
        injectionKernel,
        productText,
        // these vectors pin the arithmetic, not whatever table a build happens to bundle
        embeddingBackend: hashedTerms(),
        flaggedReviewerIds: flaggedReviewerIds === undefined
          ? undefined
          : new Set(flaggedReviewerIds),
      });
      return {
        meetsMinimumData: result.meetsMinimumData,
        ratingDeconvolution: result.ratingDeconvolution,
        temporalBurst: result.temporalBurst !== null
          ? {
            burstFraction: result.temporalBurst.burstFraction,
            burstCount: result.temporalBurst.burstCount,
            largestBurstShare: result.temporalBurst.largestBurstShare,
          }
          : null,
        verificationConcentration: result.verificationConcentration,
        textNearDuplication: result.textNearDuplication,
        listingDrift: result.listingDrift,
        reviewerGraph: result.reviewerGraph,
      };
    }
    case "combine": {
      const { featureVector, model, impute } = vector.input as {
        featureVector: FeatureVector;
        model: CombinerModel;
        impute?: number;
      };
      return applyModel(featureVector, model, { impute });
    }
    case "selectModel": {
      const { featureVector, models } = vector.input as {
        featureVector: FeatureVector;
        models: ModelSet;
      };
      const model = selectModel(models, featureVector);
      const selected = model === models.reviewerGraph ? "reviewerGraph" : "local";
      return { selected, ...applyModel(featureVector, model) };
    }
    case "quantileValue": {
      const { quantiles, fraction } = vector.input as { quantiles: number[]; fraction: number };
      return { value: quantileValue(quantiles, fraction) };
    }
    default:
      throw new Error(`unknown signal in parity vectors: ${vector.signal}`);
  }
}
