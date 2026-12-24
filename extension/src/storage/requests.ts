import type { DatePrecision } from "../extract/normalise";
import { isSafeSiteId } from "../extract/remoteRules";
import { safeThumbnailUrl } from "../extract/sites";
import type { ContributionEdge } from "../graph/edge";
import { MAX_STAR_RATING, MIN_STAR_RATING } from "../graph/edge";
import { isUnambiguousDate, parseFeatureVector } from "../score/featureVector";
import { parseStoredReport } from "../score/report";
import { EMBEDDING_DIMENSIONS } from "../score/textEmbedding";
import { DEFAULT_NUM_PERMUTATIONS } from "../score/textNearDuplication";
import { parseReading } from "../watchlist/reading";
import { STORAGE_MESSAGE_TYPE, type HistoryDraft, type StorageRequest, type WatchDraft } from "./messages";
import type { StoredReview } from "./reviewsCodec";

// a storefront page that got the better of its renderer speaks with our content script's
// voice, so the worker reads every request as if a stranger had written it

export const MAX_REVIEWS_PER_REQUEST = 2_000;
export const MAX_TITLE_LENGTH = 300;
const MAX_PRODUCT_ID_LENGTH = 200;
const MAX_REVIEWER_ID_LENGTH = 512;
const MAX_PAGES_FETCHED = 1_000;
const MAX_WEEK_BUCKET = 1_000_000;

const SHA256_HEX = /^[0-9a-f]{64}$/;
// what a 64 bit value can be in decimal, so BigInt never meets a string it throws on
const MINHASH_VALUE = /^[0-9]{1,20}$/;
const DATE_PRECISIONS: ReadonlySet<unknown> = new Set<DatePrecision>([
  "exact",
  "day",
  "week",
  "month",
  "year",
]);

type Fields = Record<string, unknown>;

function fieldsOf(value: unknown): Fields | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : null;
}

export function isProductKey(value: unknown): value is string {
  return typeof value === "string" && SHA256_HEX.test(value);
}

function isTriState(value: unknown): value is boolean | null {
  return value === null || typeof value === "boolean";
}

function isWithin(value: unknown, low: number, high: number): value is number {
  return typeof value === "number" && value >= low && value <= high;
}

function isMinhash(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length === DEFAULT_NUM_PERMUTATIONS &&
    value.every((entry) => typeof entry === "string" && MINHASH_VALUE.test(entry))
  );
}

// bucket, count, bucket, count, in bucket order, as hashTerms writes it
function isTermCounts(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length % 2 === 0 &&
    value.length <= EMBEDDING_DIMENSIONS * 2 &&
    value.every((entry, index) =>
      Number.isSafeInteger(entry) && (index % 2 === 1 || isWithin(entry, 0, EMBEDDING_DIMENSIONS - 1))
    )
  );
}

// null as soon as one entry does not read, since our own code never sends a bad one
function parseEach<T>(value: unknown, parse: (entry: unknown) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length > MAX_REVIEWS_PER_REQUEST) {
    return null;
  }
  const parsed: T[] = [];
  for (const entry of value) {
    const item = parse(entry);
    if (item === null) {
      return null;
    }
    parsed.push(item);
  }
  return parsed;
}

function parseStoredReview(value: unknown): StoredReview | null {
  const fields = fieldsOf(value);
  if (fields === null) {
    return null;
  }
  const { rating, date, datePrecision, verified, reviewerId, textSignature, textTermCounts } = fields;
  if (
    !(rating === null || isWithin(rating, 0, MAX_STAR_RATING)) ||
    !(date === null || (typeof date === "string" && isUnambiguousDate(date))) ||
    !(datePrecision === undefined || DATE_PRECISIONS.has(datePrecision)) ||
    !isTriState(verified) ||
    !(reviewerId === null ||
      (typeof reviewerId === "string" && reviewerId.length <= MAX_REVIEWER_ID_LENGTH)) ||
    !(textSignature === null || isMinhash(textSignature)) ||
    !(textTermCounts === null || isTermCounts(textTermCounts))
  ) {
    return null;
  }
  return {
    rating,
    date,
    verified,
    reviewerId,
    textSignature,
    textTermCounts,
    ...(datePrecision === undefined ? {} : { datePrecision: datePrecision as DatePrecision }),
  };
}

function parseContributionEdge(value: unknown): ContributionEdge | null {
  const fields = fieldsOf(value);
  if (fields === null) {
    return null;
  }
  const { reviewerHash, productHash, starRating, weekBucket, verified, minhashSignature } = fields;
  if (
    !isProductKey(reviewerHash) ||
    !isProductKey(productHash) ||
    !Number.isInteger(starRating) ||
    !isWithin(starRating, MIN_STAR_RATING, MAX_STAR_RATING) ||
    !Number.isInteger(weekBucket) ||
    !isWithin(weekBucket, 0, MAX_WEEK_BUCKET) ||
    !isTriState(verified) ||
    !(isMinhash(minhashSignature) ||
      (Array.isArray(minhashSignature) && minhashSignature.length === 0))
  ) {
    return null;
  }
  return { reviewerHash, productHash, starRating, weekBucket, verified, minhashSignature };
}

function thumbnailOf(value: unknown): string | null {
  return safeThumbnailUrl(typeof value === "string" ? value : null);
}

function parseHistoryDraft(value: unknown): HistoryDraft | null {
  const fields = fieldsOf(value);
  if (fields === null || typeof fields.title !== "string") {
    return null;
  }
  const report = parseStoredReport(fields.report);
  const featureVector = parseFeatureVector(fields.featureVector);
  if (report === null || featureVector === null) {
    return null;
  }
  return {
    title: fields.title.slice(0, MAX_TITLE_LENGTH),
    thumbnailUrl: thumbnailOf(fields.thumbnailUrl),
    report,
    featureVector,
    productKey: isProductKey(fields.productKey) ? fields.productKey : null,
  };
}

function parseWatchDraft(value: unknown): WatchDraft | null {
  const fields = fieldsOf(value);
  if (fields === null) {
    return null;
  }
  const { productKey, site, title } = fields;
  const reading = parseReading(fields.reading);
  if (
    !isProductKey(productKey) ||
    typeof site !== "string" ||
    !isSafeSiteId(site) ||
    typeof title !== "string" ||
    reading === null
  ) {
    return null;
  }
  return {
    productKey,
    site,
    title: title.slice(0, MAX_TITLE_LENGTH),
    thumbnailUrl: thumbnailOf(fields.thumbnailUrl),
    reading,
  };
}

interface Listing {
  productId: string;
  site: string;
}

function parseListing({ productId, site }: Fields): Listing | null {
  return typeof productId === "string" &&
      productId !== "" &&
      productId.length <= MAX_PRODUCT_ID_LENGTH &&
      typeof site === "string" &&
      isSafeSiteId(site)
    ? { productId, site }
    : null;
}

const type = STORAGE_MESSAGE_TYPE;

// null for anything this build would not have sent itself
export function parseStorageRequest(message: unknown): StorageRequest | null {
  const fields = fieldsOf(message);
  if (fields === null || fields.type !== type) {
    return null;
  }
  const { op, site, productKey } = fields;
  switch (op) {
    case "settings":
      return { type, op };
    case "analysis-allowed":
    case "rules":
      return typeof site === "string" && isSafeSiteId(site) ? { type, op, site } : null;
    case "history-of-product":
    case "watch-remove":
      return isProductKey(productKey) ? { type, op, productKey } : null;
    case "history-add": {
      const entry = parseHistoryDraft(fields.entry);
      return entry === null ? null : { type, op, entry };
    }
    case "contribution-enqueue": {
      const edges = parseEach(fields.edges, parseContributionEdge);
      return edges === null ? null : { type, op, edges };
    }
    case "watch-add": {
      const listing = parseWatchDraft(fields.listing);
      return listing === null ? null : { type, op, listing };
    }
    case "watch-check": {
      const reading = parseReading(fields.reading);
      return isProductKey(productKey) && reading !== null
        ? { type, op, productKey, reading }
        : null;
    }
    case "reviews-get": {
      const listing = parseListing(fields);
      return listing === null ? null : { type, op, ...listing };
    }
    case "reviews-put": {
      const listing = parseListing(fields);
      const reviews = parseEach(fields.reviews, parseStoredReview);
      const { pagesFetched } = fields;
      return listing !== null &&
          reviews !== null &&
          Number.isInteger(pagesFetched) &&
          isWithin(pagesFetched, 0, MAX_PAGES_FETCHED)
        ? { type, op, ...listing, reviews, pagesFetched, exhausted: fields.exhausted === true }
        : null;
    }
    default:
      return null;
  }
}
