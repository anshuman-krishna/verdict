import math
import threading
import time
from collections.abc import Callable
from typing import Annotated

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from pydantic.alias_generators import to_camel

from verdict_service.graph.contribution_store import ContributionEdge, ContributionEdgeStore
from verdict_service.metrics import MetricsRegistry

MAX_MINHASH_LENGTH = 128
MAX_EDGES_PER_BATCH = 500
# a 64 bit unsigned value is at most 20 decimal digits
MAX_MINHASH_DIGITS = 20
# weeks since the epoch, so 0 is 1970 and 5000 is well past any plausible review
MIN_WEEK_BUCKET = 0
MAX_WEEK_BUCKET = 5000
# bounds disk and recompute memory against floods
DEFAULT_MAX_RETAINED_EDGES = 2_000_000
CAPACITY_REFRESH_SECONDS = 60.0
RETRY_AFTER_SECONDS = 3600


Sha256Hex = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
# spelled as a range because \d also matches digits int() cannot read
MinhashEntry = Annotated[str, StringConstraints(pattern=rf"^[0-9]{{1,{MAX_MINHASH_DIGITS}}}$")]


class ContributionEdgeIn(BaseModel):
    # a field the wire format does not name is refused, so nothing extra can ride along
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")

    reviewer_hash: Sha256Hex
    product_hash: Sha256Hex
    star_rating: int = Field(ge=1, le=5)
    week_bucket: int = Field(ge=MIN_WEEK_BUCKET, le=MAX_WEEK_BUCKET)
    verified: bool | None = None
    minhash_signature: list[MinhashEntry] = Field(
        default_factory=list, max_length=MAX_MINHASH_LENGTH
    )


class ContributionBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    edges: list[ContributionEdgeIn] = Field(min_length=1, max_length=MAX_EDGES_PER_BATCH)


class ContributionResponse(BaseModel):
    accepted: int


class CapacityGuard:
    def __init__(
        self,
        store: ContributionEdgeStore,
        max_edges: int,
        now: Callable[[], float] = time.monotonic,
        refresh_seconds: float = CAPACITY_REFRESH_SECONDS,
    ) -> None:
        self._store = store
        self._max_edges = max_edges
        self._now = now
        self._refresh_seconds = refresh_seconds
        self._known = 0
        self._checked_at = -math.inf
        self._lock = threading.Lock()

    def has_room(self) -> bool:
        with self._lock:
            if self._now() - self._checked_at >= self._refresh_seconds:
                self._known = self._store.count()
                self._checked_at = self._now()
            return self._known < self._max_edges

    def record(self, accepted: int) -> None:
        with self._lock:
            self._known += accepted


def create_contribution_router(
    store: ContributionEdgeStore,
    now: Callable[[], float] = time.time,
    metrics: MetricsRegistry | None = None,
    capacity: CapacityGuard | None = None,
) -> APIRouter:
    router = APIRouter()

    @router.post("/v1/graph/contribute", response_model=ContributionResponse)
    def contribute(body: ContributionBatch) -> ContributionResponse:
        if capacity is not None and not capacity.has_room():
            if metrics is not None:
                metrics.record_contribution_refused()
            raise HTTPException(
                status_code=503,
                detail="at capacity, try again later",
                headers={"Retry-After": str(RETRY_AFTER_SECONDS)},
            )
        received_at = now()
        store.add_many(
            [
                ContributionEdge(
                    reviewer_hash=edge_in.reviewer_hash,
                    product_hash=edge_in.product_hash,
                    star_rating=edge_in.star_rating,
                    week_bucket=edge_in.week_bucket,
                    verified=edge_in.verified,
                    minhash_signature=edge_in.minhash_signature,
                    received_at=received_at,
                )
                for edge_in in body.edges
            ]
        )
        if capacity is not None:
            capacity.record(len(body.edges))
        if metrics is not None:
            metrics.record_contribution(len(body.edges))
        return ContributionResponse(accepted=len(body.edges))

    return router
