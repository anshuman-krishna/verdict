import math
from dataclasses import dataclass

from verdict_research.features.embedding_backend import EmbeddingBackend, hashed_terms
from verdict_research.features.text_embedding import (
    EMBEDDING_DIMENSIONS,
    cosine_similarity,
)

DEFAULT_OFF_TOPIC_DISTANCE = 1.0

MINIMUM_CHANGE_POINT_REVIEWS = 12
MINIMUM_SEGMENT_REVIEWS = 5

MINIMUM_REPORTABLE_DRIFT = 0.5

# chance alone beats all of these about one time in a hundred
CHANGE_POINT_SHUFFLES = 99


@dataclass
class ReviewForDrift:
    text: str | None


@dataclass
class ChangePoint:
    day: int
    after_count: int


@dataclass
class ListingDriftResult:
    off_topic_share: float | None
    off_topic_count: int
    mean_distance: float | None
    change_point: ChangePoint | None
    drift_statistic: float
    embedded_count: int


_ABSENT = ListingDriftResult(
    off_topic_share=None,
    off_topic_count=0,
    mean_distance=None,
    change_point=None,
    drift_statistic=0.0,
    embedded_count=0,
)


def listing_identity_drift(
    reviews: list[ReviewForDrift],
    days: list[int | None],
    product_text: str,
    dimensions: int = EMBEDDING_DIMENSIONS,
    off_topic_distance: float = DEFAULT_OFF_TOPIC_DISTANCE,
    backend: EmbeddingBackend | None = None,
) -> ListingDriftResult:
    resolved = hashed_terms(dimensions) if backend is None else backend
    embedded: list[tuple[list[float], int | None]] = []
    for index, review in enumerate(reviews):
        if review.text is None or review.text == "":
            continue
        embedding = resolved.embed(review.text)
        if embedding is not None:
            embedded.append((embedding, days[index]))
    if not embedded:
        return _ABSENT

    product = resolved.embed(product_text)
    off_topic_count = 0
    mean_distance = None
    if product is not None:
        total = 0.0
        for embedding, _ in embedded:
            distance = 1 - cosine_similarity(embedding, product)
            total += distance
            if distance >= off_topic_distance:
                off_topic_count += 1
        mean_distance = total / len(embedded)

    dated = sorted(
        ((embedding, day) for embedding, day in embedded if day is not None),
        key=lambda entry: entry[1],
    )
    change_point, drift_statistic = centroid_change_point(dated)

    return ListingDriftResult(
        off_topic_share=None if product is None else off_topic_count / len(embedded),
        off_topic_count=off_topic_count,
        mean_distance=mean_distance,
        change_point=change_point,
        drift_statistic=drift_statistic,
        embedded_count=len(embedded),
    )


def _widest_split(embeddings: list[list[float]], total: list[float]) -> tuple[float, int]:
    """How far apart the average wording gets at the split that separates it most."""
    count = len(embeddings)
    before = [0.0] * len(total)
    widest = 0.0
    index = -1
    for k in range(1, count - MINIMUM_SEGMENT_REVIEWS + 1):
        dot = 0.0
        before_squares = 0.0
        after_squares = 0.0
        for i, value in enumerate(embeddings[k - 1]):
            before_value = before[i] + value
            after_value = total[i] - before_value
            before[i] = before_value
            dot += before_value * after_value
            before_squares += before_value * before_value
            after_squares += after_value * after_value
        if k < MINIMUM_SEGMENT_REVIEWS or before_squares == 0 or after_squares == 0:
            continue
        distance = 1 - dot / math.sqrt(before_squares * after_squares)
        if distance > widest:
            widest = distance
            index = k
    return widest, index


def _is_order_dependent(embeddings: list[list[float]], total: list[float], distance: float) -> bool:
    # short reviews of one product differ enough that some split always looks wide. it is only
    # a change if putting the same reviews in any other order does not split as widely
    shuffled = list(embeddings)
    state = len(shuffled)
    for _ in range(CHANGE_POINT_SHUFFLES):
        for i in range(len(shuffled) - 1, 0, -1):
            # the same generator as the extension, or the two would disagree on close calls
            state = (state * 1_664_525 + 1_013_904_223) % 2**32
            j = int(state / 2**32 * (i + 1))
            shuffled[i], shuffled[j] = shuffled[j], shuffled[i]
        if _widest_split(shuffled, total)[0] >= distance:
            return False
    return True


def centroid_change_point(
    dated: list[tuple[list[float], int]],
) -> tuple[ChangePoint | None, float]:
    if len(dated) < MINIMUM_CHANGE_POINT_REVIEWS:
        return None, 0.0
    embeddings = [embedding for embedding, _ in dated]
    # added up in order rather than with sum(), whose correction the extension does not have
    total = [0.0] * len(embeddings[0])
    for embedding in embeddings:
        for i, value in enumerate(embedding):
            total[i] += value

    distance, index = _widest_split(embeddings, total)
    if (
        index < 0
        or distance < MINIMUM_REPORTABLE_DRIFT
        or not _is_order_dependent(embeddings, total, distance)
    ):
        return None, distance
    return ChangePoint(day=dated[index][1], after_count=len(dated) - index), distance
