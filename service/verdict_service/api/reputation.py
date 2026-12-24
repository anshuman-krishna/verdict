from typing import Annotated

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from verdict_service.api.store import FlaggedHashStore
from verdict_service.metrics import MetricsRegistry

PREFIX_LENGTH = 4
BUCKET_COUNT = 32

HashPrefix = Annotated[str, StringConstraints(pattern=rf"^[0-9a-f]{{{PREFIX_LENGTH}}}$")]


class ReputationLookupRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    prefixes: list[HashPrefix] = Field(min_length=BUCKET_COUNT, max_length=BUCKET_COUNT)

    @field_validator("prefixes")
    @classmethod
    def refuse_repeats(cls, value: list[str]) -> list[str]:
        # a repeated prefix is a missing decoy, and 32 of one names the real bucket
        if len(set(value)) != BUCKET_COUNT:
            raise ValueError(f"prefixes must be {BUCKET_COUNT} distinct entries")
        return value


class ReputationLookupResponse(BaseModel):
    matches: dict[str, list[str]]


def create_reputation_router(
    store: FlaggedHashStore, metrics: MetricsRegistry | None = None
) -> APIRouter:
    router = APIRouter()

    @router.post("/v1/reputation/lookup", response_model=ReputationLookupResponse)
    def lookup(body: ReputationLookupRequest) -> ReputationLookupResponse:
        if metrics is not None:
            metrics.record_lookup()
        return ReputationLookupResponse(
            matches={prefix: store.matches(prefix) for prefix in body.prefixes}
        )

    return router
