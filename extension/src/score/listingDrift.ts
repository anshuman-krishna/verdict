import { hashedTerms, type EmbeddingBackend } from "./embeddingBackend";
import { cosineSimilarity, EMBEDDING_DIMENSIONS } from "./textEmbedding";

export interface ReviewForDrift {
  text: string | null;
}

export interface ListingDriftOptions {
  dimensions?: number;
  backend?: EmbeddingBackend;
  offTopicDistance?: number;
  embeddingCache?: WeakMap<ReviewForDrift, number[]>;
}

export interface ChangePoint {
  day: number;
  afterCount: number;
}

export interface ListingDriftResult {
  offTopicShare: number | null;
  offTopicCount: number;
  meanDistance: number | null;
  changePoint: ChangePoint | null;
  driftStatistic: number;
  embeddedCount: number;
}

export const DEFAULT_OFF_TOPIC_DISTANCE = 1;

export const MINIMUM_CHANGE_POINT_REVIEWS = 12;
export const MINIMUM_SEGMENT_REVIEWS = 5;

export const MINIMUM_REPORTABLE_DRIFT = 0.5;

// chance alone beats all of these about one time in a hundred
export const CHANGE_POINT_SHUFFLES = 99;

const ABSENT: ListingDriftResult = {
  offTopicShare: null,
  offTopicCount: 0,
  meanDistance: null,
  changePoint: null,
  driftStatistic: 0,
  embeddedCount: 0,
};

function embeddingFor(
  review: ReviewForDrift,
  backend: EmbeddingBackend,
  cache: WeakMap<ReviewForDrift, number[]> | undefined,
): number[] | null {
  const cached = cache?.get(review);
  if (cached !== undefined && cached.length === backend.dimensions) {
    return cached;
  }
  if (review.text === null || review.text.length === 0) {
    return null;
  }
  const embedding = backend.embed(review.text);
  if (embedding !== null) {
    cache?.set(review, embedding);
  }
  return embedding;
}

interface EmbeddedReview {
  position: number;
  embedding: number[];
}

function embedReviews(
  reviews: readonly ReviewForDrift[],
  backend: EmbeddingBackend,
  options: ListingDriftOptions,
): EmbeddedReview[] {
  const embedded: EmbeddedReview[] = [];
  for (const [position, review] of reviews.entries()) {
    const embedding = embeddingFor(review, backend, options.embeddingCache);
    if (embedding !== null) {
      embedded.push({ position, embedding });
    }
  }
  return embedded;
}

function backendOf(options: ListingDriftOptions): EmbeddingBackend {
  return options.backend ?? hashedTerms(options.dimensions ?? EMBEDDING_DIMENSIONS);
}

// positions of the reviews offTopicCount counts
export function offTopicReviews(
  reviews: readonly ReviewForDrift[],
  productText: string,
  options: ListingDriftOptions = {},
): number[] {
  const backend = backendOf(options);
  const product = backend.embed(productText);
  if (product === null) {
    return [];
  }
  const offTopicDistance = options.offTopicDistance ?? DEFAULT_OFF_TOPIC_DISTANCE;
  return embedReviews(reviews, backend, options)
    .filter(({ embedding }) => 1 - cosineSimilarity(embedding, product) >= offTopicDistance)
    .map(({ position }) => position);
}

export function listingIdentityDrift(
  reviews: readonly ReviewForDrift[],
  days: readonly (number | null)[],
  productText: string,
  options: ListingDriftOptions = {},
): ListingDriftResult {
  const backend = backendOf(options);
  const offTopicDistance = options.offTopicDistance ?? DEFAULT_OFF_TOPIC_DISTANCE;

  const embedded = embedReviews(reviews, backend, options);
  if (embedded.length === 0) {
    return ABSENT;
  }

  const product = backend.embed(productText);
  let offTopicCount = 0;
  let meanDistance: number | null = null;
  if (product !== null) {
    let total = 0;
    for (const entry of embedded) {
      const distance = 1 - cosineSimilarity(entry.embedding, product);
      total += distance;
      if (distance >= offTopicDistance) {
        offTopicCount++;
      }
    }
    meanDistance = total / embedded.length;
  }

  const dated = embedded
    .map(({ position, embedding }) => ({ embedding, day: days[position] ?? null }))
    .filter((entry): entry is { embedding: number[]; day: number } => entry.day !== null)
    .sort((a, b) => a.day - b.day);
  const { changePoint, driftStatistic } = centroidChangePoint(dated);

  return {
    offTopicShare: product === null ? null : offTopicCount / embedded.length,
    offTopicCount,
    meanDistance,
    changePoint,
    driftStatistic,
    embeddedCount: embedded.length,
  };
}

// how far apart the average wording gets at the split that separates it most
function widestSplit(
  embeddings: readonly (readonly number[])[],
  total: readonly number[],
): { distance: number; index: number } {
  const count = embeddings.length;
  const before = new Array<number>(total.length).fill(0);
  const widest = { distance: 0, index: -1 };
  for (let k = 1; k <= count - MINIMUM_SEGMENT_REVIEWS; k++) {
    const embedding = embeddings[k - 1] as readonly number[];
    let dot = 0;
    let beforeSquares = 0;
    let afterSquares = 0;
    for (let i = 0; i < before.length; i++) {
      const beforeValue = (before[i] as number) + (embedding[i] as number);
      const afterValue = (total[i] as number) - beforeValue;
      before[i] = beforeValue;
      dot += beforeValue * afterValue;
      beforeSquares += beforeValue * beforeValue;
      afterSquares += afterValue * afterValue;
    }
    if (k < MINIMUM_SEGMENT_REVIEWS || beforeSquares === 0 || afterSquares === 0) {
      continue;
    }
    const distance = 1 - dot / Math.sqrt(beforeSquares * afterSquares);
    if (distance > widest.distance) {
      widest.distance = distance;
      widest.index = k;
    }
  }
  return widest;
}

// seeded by the number of reviews, so one page gets one answer and python gets the same one
function seededShuffle<T>(items: T[]): () => void {
  let state = items.length;
  return () => {
    for (let i = items.length - 1; i > 0; i--) {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      const j = Math.floor((state / 2 ** 32) * (i + 1));
      [items[i], items[j]] = [items[j] as T, items[i] as T];
    }
  };
}

// short reviews of one product differ enough that some split always looks wide. it is only a
// change if putting the same reviews in any other order does not split as widely
function isOrderDependent(
  embeddings: readonly (readonly number[])[],
  total: readonly number[],
  distance: number,
): boolean {
  const shuffled = [...embeddings];
  const shuffle = seededShuffle(shuffled);
  for (let round = 0; round < CHANGE_POINT_SHUFFLES; round++) {
    shuffle();
    if (widestSplit(shuffled, total).distance >= distance) {
      return false;
    }
  }
  return true;
}

export function centroidChangePoint(
  dated: readonly { embedding: number[]; day: number }[],
): { changePoint: ChangePoint | null; driftStatistic: number } {
  if (dated.length < MINIMUM_CHANGE_POINT_REVIEWS) {
    return { changePoint: null, driftStatistic: 0 };
  }
  const embeddings = dated.map((entry) => entry.embedding);
  const total = new Array<number>((embeddings[0] as number[]).length).fill(0);
  for (const embedding of embeddings) {
    for (let i = 0; i < total.length; i++) {
      total[i] = (total[i] as number) + (embedding[i] as number);
    }
  }

  const { distance, index } = widestSplit(embeddings, total);
  const changed = index >= 0 && distance >= MINIMUM_REPORTABLE_DRIFT &&
    isOrderDependent(embeddings, total, distance);
  return {
    changePoint: changed
      ? { day: (dated[index] as { day: number }).day, afterCount: dated.length - index }
      : null,
    driftStatistic: distance,
  };
}
