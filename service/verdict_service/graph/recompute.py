import logging
import time
from collections.abc import Callable

from verdict_service.api.store import FlaggedHashStore
from verdict_service.graph.contribution_store import ContributionEdgeStore
from verdict_service.graph.pipeline import flagged_hashes_with_sanitation

RETENTION_SECONDS = 90 * 24 * 60 * 60

logger = logging.getLogger("verdict_service.recompute")


def recompute_flagged_hashes(
    contribution_store: ContributionEdgeStore,
    flagged_store: FlaggedHashStore,
    now: Callable[[], float] = time.time,
    retention_seconds: float = RETENTION_SECONDS,
) -> int:
    """Recompute communities from currently retained edges and fold any
    newly flagged hashes into flagged_store.

    Only ever adds. A flag outlives the 90 days its edges are kept for, so a
    run over whatever edges are left today must not lift it. That would be
    forgetting, not deciding, which is why flagged_store has no remove.

    Returns how many hashes this run flagged, retained or not.
    """
    cutoff = now() - retention_seconds
    edges = contribution_store.list_since(cutoff)
    flagged, sanitised = flagged_hashes_with_sanitation(edges)
    # counts only, so a run that quietly discards most of its input is visible
    logger.info(
        "recompute: %d edges in, %d scored, %d repeated, %d contradicted, %d over degree",
        len(edges),
        sanitised.accepted,
        sanitised.duplicates,
        sanitised.conflicts,
        sanitised.over_degree,
    )
    add_many = getattr(flagged_store, "add_many", None)
    if callable(add_many):
        add_many(list(flagged))
    else:
        for full_hash in flagged:
            flagged_store.add(full_hash)
    return len(flagged)
