import type { Review } from "../../../extension/src/extract/types";
import { buildDailyCounts, deriveInsideBurst } from "../../../extension/src/score/featureVector";
import { compareWithTitle } from "../../../extension/src/score/naming";
import { priorsFor } from "../../../extension/src/score/priors";
import { detectTemporalBursts } from "../../../extension/src/score/temporalBurst";
import { duplicateClusters } from "../../../extension/src/score/textNearDuplication";
import { LISTING } from "../data/demoListing";

// the order the front page has them in. the one that isn't measured comes last
export const SORTINGS = [
  "arrival timing",
  "verification pattern",
  "duplicate text",
  "different product",
  "rating shape",
] as const;

// which reviews each number is about, asked of the code that made the number. the build runs
// this and the page only gets the answers
export function countedReviews(reviews: readonly Review[]): Record<(typeof SORTINGS)[number], number[]> {
  const everything = [...reviews.keys()];
  const { windowDays, percentile } = priorsFor(LISTING.category).inputs;
  const daily = buildDailyCounts(reviews);
  const bursts = daily === null ? [] : detectTemporalBursts(daily.dailyCounts, windowDays, percentile).bursts;
  const inBurst = deriveInsideBurst(reviews, daily?.minDay ?? 0, bursts);
  return {
    "arrival timing": everything.filter((page) => inBurst[page]),
    "verification pattern": everything.filter((page) => reviews[page]?.rating === 5 && reviews[page]?.verified === false),
    "duplicate text": duplicateClusters(reviews, {}).clusters.flat().sort((a, b) => a - b),
    "different product": compareWithTitle(reviews, `${LISTING.title} ${LISTING.category}`).unnamed ?? [],
    "rating shape": everything,
  };
}
