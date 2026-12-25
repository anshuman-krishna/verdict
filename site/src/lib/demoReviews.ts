import type { Review } from "../../../extension/src/extract/types";
import {
  COPIES,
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

// where each review goes in a chart of arrivals: days since the kettle's first one, and how many
// of the same day are under it
export function stacked(reviews: readonly ListedReview[]): { day: number; level: number }[] {
  const heights = new Map<number, number>();
  return reviews.map(({ date }) => {
    const day = (Date.parse(date) - FIRST_DAY) / MS_PER_DAY;
    const level = heights.get(day) ?? 0;
    heights.set(day, level + 1);
    return { day, level };
  });
}
