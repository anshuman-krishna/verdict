import { hasTimelineDate, type Review } from "../extract/types";
import {
  buildDailyCounts,
  buildRatingHistogram,
  deriveDayIndices,
  deriveInsideBurst,
  isFlatPrior,
  type FeatureVectorInputs,
} from "./featureVector";
import { compareWithTitle } from "./naming";
import { detectTemporalBursts, type Burst } from "./temporalBurst";
import { duplicateClusters } from "./textNearDuplication";

// what a reader sees when they ask which reviews a number came from. it is made of other
// people's words, so it lives in the page that already shows them and is never stored or sent

export interface Excerpt {
  rating: number | null;
  date: string | null;
  // null for a review read on an earlier visit, whose text was not kept
  text: string | null;
}

export interface RatingBacking {
  // share of each star, one star first
  observed: number[];
  // what the category usually looks like, null while nobody has estimated it
  expected: readonly number[] | null;
}

export interface ArrivalBacking {
  from: string;
  to: string;
  daysPerBar: number;
  bars: { count: number; burst: boolean }[];
  bursts: { from: string; to: string; count: number }[];
}

export interface VerificationBacking {
  inBursts: { unverified: number; known: number };
  everywhere: { unverified: number; known: number };
  excerpts: Excerpt[];
}

export interface UnnamedBacking {
  excerpts: Excerpt[];
  // the longest unbroken run of them, null when it is no longer than the excerpts
  run: { from: string; to: string; count: number } | null;
}

export interface Backing {
  ratings: RatingBacking | null;
  arrivals: ArrivalBacking | null;
  verification: VerificationBacking | null;
  duplicates: { size: number; excerpts: Excerpt[] }[];
  unnamed: UnnamedBacking;
}

export const MAX_EXCERPTS = 3;
const MAX_CLUSTERS = 2;
const MAX_BURSTS = 3;
const MAX_BARS = 60;
const MAX_EXCERPT_LENGTH = 160;
const MS_PER_DAY = 86_400_000;

function shorten(text: string): string {
  const flat = text.replaceAll(/\s+/g, " ").trim();
  if (flat.length <= MAX_EXCERPT_LENGTH) {
    return flat;
  }
  const cut = flat.slice(0, MAX_EXCERPT_LENGTH);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > MAX_EXCERPT_LENGTH / 2 ? lastSpace : undefined)}…`;
}

function excerpt(review: Review): Excerpt {
  return {
    rating: review.rating,
    // a month is all "2 months ago" ever said, so it is not dressed up as a day
    date: hasTimelineDate(review) ? review.date : null,
    text: review.text === null || review.text === "" ? null : shorten(review.text),
  };
}

function excerptsAt(reviews: readonly Review[], positions: readonly number[]): Excerpt[] {
  return positions.slice(0, MAX_EXCERPTS).map((position) => excerpt(reviews[position] as Review));
}

function isoDay(day: number): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

function arrivals(
  dailyCounts: readonly number[],
  minDay: number,
  bursts: readonly Burst[],
): ArrivalBacking {
  const daysPerBar = Math.ceil(dailyCounts.length / MAX_BARS);
  const bars = Array.from({ length: Math.ceil(dailyCounts.length / daysPerBar) }, (_, bar) => {
    const start = bar * daysPerBar;
    const end = start + daysPerBar - 1;
    return {
      count: dailyCounts.slice(start, end + 1).reduce((total, count) => total + count, 0),
      burst: bursts.some((burst) => burst.startDay <= end && burst.endDay >= start),
    };
  });
  return {
    from: isoDay(minDay),
    to: isoDay(minDay + dailyCounts.length - 1),
    daysPerBar,
    bars,
    bursts: [...bursts]
      .sort((a, b) => b.reviewCount - a.reviewCount)
      .slice(0, MAX_BURSTS)
      .map((burst) => ({
        from: isoDay(minDay + burst.startDay),
        to: isoDay(minDay + burst.endDay),
        count: burst.reviewCount,
      })),
  };
}

function verification(
  reviews: readonly Review[],
  insideBurst: readonly boolean[],
): VerificationBacking | null {
  const known = [...reviews.keys()].filter((i) => (reviews[i] as Review).verified !== null);
  const isUnverified = (i: number): boolean => (reviews[i] as Review).verified === false;
  const fiveStarInBursts = known.filter((i) => insideBurst[i] === true && reviews[i]?.rating === 5);
  if (fiveStarInBursts.length === 0) {
    return null;
  }
  const unverified = fiveStarInBursts.filter(isUnverified);
  return {
    inBursts: { unverified: unverified.length, known: fiveStarInBursts.length },
    everywhere: { unverified: known.filter(isUnverified).length, known: known.length },
    excerpts: excerptsAt(reviews, unverified),
  };
}

// most reviews of a kettle never say kettle, so three picked anywhere say little. reviews of
// another product come one after another, so the longest run is where they would be
function unnamed(reviews: readonly Review[], inputs: FeatureVectorInputs): UnnamedBacking {
  const comparison = compareWithTitle(reviews, inputs.productText ?? "", inputs.locale);
  const positions = comparison.unnamed ?? [];
  const days = deriveDayIndices(reviews);
  const dayOf = (position: number): number => days[position] as number;
  const oldestFirst = comparison.compared
    .filter((position) => days[position] !== null)
    .sort((a, b) => dayOf(a) - dayOf(b));

  const isUnnamed = new Set(positions);
  let run: number[] = [];
  let longest: number[] = [];
  for (const position of oldestFirst) {
    run = isUnnamed.has(position) ? [...run, position] : [];
    longest = run.length > longest.length ? run : longest;
  }
  if (longest.length <= MAX_EXCERPTS) {
    return { excerpts: excerptsAt(reviews, positions), run: null };
  }
  // from its middle, since a run can start or end in ordinary reviews that happen to touch it
  const middle = Math.floor((longest.length - MAX_EXCERPTS) / 2);
  return {
    excerpts: excerptsAt(reviews, longest.slice(middle)),
    run: {
      from: isoDay(dayOf(longest[0] as number)),
      to: isoDay(dayOf(longest.at(-1) as number)),
      count: longest.length,
    },
  };
}

// takes what the scorer took, caches included, so it adds no hashing of its own
export function buildBacking(reviews: readonly Review[], inputs: FeatureVectorInputs): Backing {
  const observed = buildRatingHistogram(reviews);
  const daily = buildDailyCounts(reviews);
  const bursts = daily === null
    ? []
    : detectTemporalBursts(daily.dailyCounts, inputs.windowDays, inputs.percentile).bursts;
  const { clusters } = duplicateClusters(reviews, {
    signatureCache: inputs.textNearDuplicationSignatureCache,
    linkCache: inputs.textNearDuplicationLinkCache,
  });

  return {
    ratings: observed === null
      ? null
      : { observed, expected: isFlatPrior(inputs.organicPrior) ? null : inputs.organicPrior },
    arrivals: daily === null ? null : arrivals(daily.dailyCounts, daily.minDay, bursts),
    verification: daily === null
      ? null
      : verification(reviews, deriveInsideBurst(reviews, daily.minDay, bursts)),
    duplicates: clusters.slice(0, MAX_CLUSTERS).map((cluster) => ({
      size: cluster.length,
      excerpts: excerptsAt(reviews, cluster),
    })),
    unnamed: unnamed(reviews, inputs),
  };
}
