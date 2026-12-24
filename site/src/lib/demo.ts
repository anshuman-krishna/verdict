import type { Review } from "../../../extension/src/extract/types";
import { buildBacking, type Backing } from "../../../extension/src/score/backing";
import { buildReport } from "../../../extension/src/score/buildReport";
import { bundledEmbeddingBackend } from "../../../extension/src/score/embeddingBackend";
import { priorsFor } from "../../../extension/src/score/priors";
import type { Measurements } from "../../../extension/src/score/report";
import {
  COPIES,
  LISTING,
  ORDINARY,
  PHONE_CASE,
  SALE,
  type DemoReview,
} from "../data/demoListing";

export interface DemoChoices {
  copies: boolean;
  phoneCase: boolean;
  sale: boolean;
}

export type Addition = keyof DemoChoices;

export interface ListedReview extends Review {
  date: string;
  rating: number;
  text: string;
  addedBy: Addition | null;
}

const FIRST_DAY = Date.UTC(2026, 2, 2);
const MS_PER_DAY = 86_400_000;

const ADDITIONS: Record<Addition, readonly DemoReview[]> = {
  copies: COPIES,
  phoneCase: PHONE_CASE,
  sale: SALE,
};

function listed(reviews: readonly DemoReview[], addedBy: Addition | null): ListedReview[] {
  return reviews.map((review) => ({
    rating: review.rating,
    text: review.text,
    date: new Date(FIRST_DAY + review.day * MS_PER_DAY).toISOString().slice(0, 10),
    verified: review.unverified !== true,
    reviewerId: null,
    addedBy,
  }));
}

// newest first, the way a storefront lists them
export function demoReviews(choices: DemoChoices): ListedReview[] {
  const added = (Object.keys(ADDITIONS) as Addition[])
    .filter((addition) => choices[addition])
    .flatMap((addition) => listed(ADDITIONS[addition], addition));
  return [...listed(ORDINARY, null), ...added].sort((a, b) => b.date.localeCompare(a.date));
}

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
