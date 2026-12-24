import type { Review } from "../../../extension/src/extract/types";
import { buildBacking, type Backing } from "../../../extension/src/score/backing";
import { buildReport } from "../../../extension/src/score/buildReport";
import { bundledEmbeddingBackend } from "../../../extension/src/score/embeddingBackend";
import { priorsFor } from "../../../extension/src/score/priors";
import type { Measurements } from "../../../extension/src/score/report";
import { LISTING } from "../data/demoListing";

export { demoReviews, type Addition, type DemoChoices, type ListedReview } from "./demoReviews";

export interface Measured {
  measurements: Measurements;
  backing: Backing;
}

// what the extension does with a page once it has read one, minus the page
export function measure(reviews: readonly Review[], now: number): Measured {
  const productText = `${LISTING.title} ${LISTING.category}`;
  const priors = priorsFor(LISTING.category).inputs;
  const outcome = buildReport({
    reviews,
    seed: LISTING.title,
    claimedRating: LISTING.claimedRating,
    productText,
    // the demo stays a measurement even once a model exists, made up reviews deserve no score
    model: null,
    priors,
    now: () => now,
  });
  if (outcome.status !== "no-model") {
    throw new Error(`the demo listing came out as ${outcome.status}`);
  }
  return {
    measurements: outcome.measurements,
    backing: buildBacking(reviews, {
      ...priors,
      productText,
      embeddingBackend: bundledEmbeddingBackend(),
    }),
  };
}
