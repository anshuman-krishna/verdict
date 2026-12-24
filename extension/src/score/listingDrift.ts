import { hashedTerms, type EmbeddingBackend } from "./embeddingBackend";
import { cosineSimilarity, EMBEDDING_DIMENSIONS, tokenize } from "./textEmbedding";

export interface ReviewForDrift {
  text: string | null;
}

export interface ListingDriftOptions {
  dimensions?: number;
  backend?: EmbeddingBackend;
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
  comparedCount: number;
}

export const MINIMUM_CHANGE_POINT_REVIEWS = 12;
export const MINIMUM_SEGMENT_REVIEWS = 5;

export const MINIMUM_REPORTABLE_DRIFT = 0.5;

// chance alone beats all of these about one time in a hundred
export const CHANGE_POINT_SHUFFLES = 99;

const SHORTEST_STEM = 4;

// kana, han and hangul, where a word does not end at a space
const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

function wordsOf(text: string): string[] {
  return tokenize(text).flatMap((token) => {
    if (!UNSPACED.test(token)) {
      return [token];
    }
    const characters = [...token];
    return characters.length === 1
      ? characters
      : characters.slice(1).map((character, before) => `${characters[before]}${character}`);
  });
}

// "kettles" names a kettle, and so does a german "kocher" under the title "wasserkocher"
function isSameWord(a: string, b: string): boolean {
  const [stem, word] = a.length < b.length ? [a, b] : [b, a];
  return word.length === stem.length
    ? word === stem
    : word.includes(stem) && [...stem].length >= SHORTEST_STEM;
}

export interface TitleComparison {
  // a review read on an earlier visit kept no words, so it is not one of these
  comparedCount: number;
  // positions of the reviews that use no word of the title, null when there is no title
  offTopic: number[] | null;
}

// a hash is fair to an average and unfair to one review. in 256 buckets two unrelated words
// meet often enough to put a kettle review on the wrong side, so this compares the words
export function compareWithTitle(
  reviews: readonly ReviewForDrift[],
  productText: string,
): TitleComparison {
  const title = [...new Set(wordsOf(productText))];
  const offTopic: number[] = [];
  let comparedCount = 0;
  for (const [position, review] of reviews.entries()) {
    const words = wordsOf(review.text ?? "");
    if (words.length === 0) {
      continue;
    }
    comparedCount++;
    if (!words.some((word) => title.some((other) => isSameWord(word, other)))) {
      offTopic.push(position);
    }
  }
  return { comparedCount, offTopic: title.length === 0 ? null : offTopic };
}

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

export function listingIdentityDrift(
  reviews: readonly ReviewForDrift[],
  days: readonly (number | null)[],
  productText: string,
  options: ListingDriftOptions = {},
): ListingDriftResult {
  const backend = options.backend ?? hashedTerms(options.dimensions ?? EMBEDDING_DIMENSIONS);
  const embedded: { embedding: number[]; day: number | null }[] = [];
  for (const [position, review] of reviews.entries()) {
    const embedding = embeddingFor(review, backend, options.embeddingCache);
    if (embedding !== null) {
      embedded.push({ embedding, day: days[position] ?? null });
    }
  }

  const product = backend.embed(productText);
  let meanDistance: number | null = null;
  if (product !== null && embedded.length > 0) {
    let total = 0;
    for (const entry of embedded) {
      total += 1 - cosineSimilarity(entry.embedding, product);
    }
    meanDistance = total / embedded.length;
  }
  const { comparedCount, offTopic } = compareWithTitle(reviews, productText);

  const dated = embedded
    .filter((entry): entry is { embedding: number[]; day: number } => entry.day !== null)
    .sort((a, b) => a.day - b.day);
  const { changePoint, driftStatistic } = centroidChangePoint(dated);

  return {
    offTopicShare: offTopic === null || comparedCount === 0 ? null : offTopic.length / comparedCount,
    offTopicCount: offTopic?.length ?? 0,
    meanDistance,
    changePoint,
    driftStatistic,
    comparedCount,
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
