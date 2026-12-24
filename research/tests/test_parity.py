import base64
import json
from pathlib import Path

from verdict_research.features.embedding_backend import from_lexicon, hashed_terms
from verdict_research.features.feature_vector import (
    FeatureVector,
    FeatureVectorInputs,
    build_feature_vector,
)
from verdict_research.features.lexicon import parse_lexicon
from verdict_research.features.listing_drift import (
    ListingDriftResult,
    ReviewForDrift,
    listing_identity_drift,
)
from verdict_research.features.priors import (
    DEFAULT_INJECTION_KERNEL,
    DEFAULT_ORGANIC_PRIOR,
    category_keys,
    priors_for,
)
from verdict_research.features.rating_deconvolution import (
    RatingDeconvolutionResult,
    rating_deconvolution,
)
from verdict_research.features.reviewer_graph import (
    ReviewerGraphResult,
    ReviewForReviewerGraph,
    reviewer_graph_share,
)
from verdict_research.features.temporal_burst import (
    Burst,
    TemporalBurstResult,
    detect_temporal_bursts,
)
from verdict_research.features.text_embedding import (
    cosine_similarity,
    embed_text,
    hash_terms,
)
from verdict_research.features.text_near_duplication import (
    ReviewForNearDuplication,
    TextNearDuplicationResult,
    estimate_jaccard,
    minhash_signature,
    shingle,
    text_near_duplication,
)
from verdict_research.features.verification_concentration import (
    ReviewForVerification,
    VerificationConcentrationResult,
    verification_concentration,
)
from verdict_research.model.combine import (
    CalibrationPoint,
    CombinerModel,
    ModelSet,
    apply_model,
    quantile_value,
    select_model,
)
from verdict_research.schema import Review

VECTORS_PATH = Path(__file__).parent.parent.parent / "tests" / "parity" / "vectors.jsonl"
CONTINUOUS_TOLERANCE = 1e-6


def load_vectors():
    with open(VECTORS_PATH) as f:
        return [json.loads(line) for line in f if line.strip()]


def assert_close(actual, expected, path):
    if isinstance(expected, bool) or isinstance(actual, bool):
        assert actual == expected, f"{path}: {actual} vs {expected}"
        return
    if isinstance(expected, int | float) and isinstance(actual, int | float):
        assert abs(actual - expected) <= CONTINUOUS_TOLERANCE, f"{path}: {actual} vs {expected}"
        return
    if isinstance(expected, list) and isinstance(actual, list):
        assert len(actual) == len(expected), f"{path}.length"
        for i, value in enumerate(expected):
            assert_close(actual[i], value, f"{path}[{i}]")
        return
    if isinstance(expected, dict) and isinstance(actual, dict):
        for key in expected:
            assert_close(actual.get(key), expected[key], f"{path}.{key}")
        return
    assert actual == expected, f"{path}: {actual} vs {expected}"


def _drift(result: ListingDriftResult) -> dict:
    return {
        "offTopicShare": result.off_topic_share,
        "offTopicCount": result.off_topic_count,
        "meanDistance": result.mean_distance,
        "driftStatistic": result.drift_statistic,
        "comparedCount": result.compared_count,
        "changePoint": None
        if result.change_point is None
        else {"day": result.change_point.day, "afterCount": result.change_point.after_count},
    }


def _feature_vector(fv: dict) -> FeatureVector:
    rating = fv["ratingDeconvolution"]
    burst = fv["temporalBurst"]
    verification = fv["verificationConcentration"]
    duplication = fv["textNearDuplication"]
    drift = fv["listingDrift"]
    graph = fv.get("reviewerGraph")
    return FeatureVector(
        meets_minimum_data=fv["meetsMinimumData"],
        rating_deconvolution=RatingDeconvolutionResult(
            injected_share=rating["injectedShare"], residual_error=rating["residualError"]
        )
        if rating is not None
        else None,
        temporal_burst=TemporalBurstResult(
            bursts=[Burst(b["startDay"], b["endDay"], b["reviewCount"]) for b in burst["bursts"]],
            burst_fraction=burst["burstFraction"],
            burst_count=burst["burstCount"],
            largest_burst_share=burst["largestBurstShare"],
        )
        if burst is not None
        else None,
        verification_concentration=VerificationConcentrationResult(
            lift=verification["lift"], base_count=verification["baseCount"]
        )
        if verification is not None
        else None,
        text_near_duplication=TextNearDuplicationResult(
            duplicate_review_share=duplication["duplicateReviewShare"],
            cluster_count=duplication["clusterCount"],
            largest_cluster_share=duplication["largestClusterShare"],
        ),
        listing_drift=ListingDriftResult(
            off_topic_share=drift["offTopicShare"],
            off_topic_count=drift["offTopicCount"],
            mean_distance=drift["meanDistance"],
            change_point=None,
            drift_statistic=drift["driftStatistic"],
            compared_count=drift["comparedCount"],
        ),
        reviewer_graph=None
        if graph is None
        else ReviewerGraphResult(
            flagged_review_share=graph["flaggedReviewShare"],
            flagged_review_count=graph["flaggedReviewCount"],
            flagged_reviewer_count=graph["flaggedReviewerCount"],
            known_reviewer_count=graph["knownReviewerCount"],
            identified_review_count=graph["identifiedReviewCount"],
        ),
    )


def _model(data: dict) -> CombinerModel:
    return CombinerModel(
        intercept=data["intercept"],
        coefficients=data["coefficients"],
        calibration=[CalibrationPoint(p["x"], p["y"]) for p in data["calibration"]],
        feature_quantiles=data.get("featureQuantiles", {}),
    )


def _combined(result) -> dict:
    if result.status == "ok":
        return {
            "status": result.status,
            "rawProbability": result.raw_probability,
            "probability": result.probability,
            "imputed": result.imputed,
        }
    if result.status == "missing-features":
        return {"status": result.status, "missing": result.missing}
    return {"status": result.status}


def run(vector: dict):
    signal = vector["signal"]
    data = vector["input"]

    if signal == "ratingDeconvolution":
        result = rating_deconvolution(
            data["observed"], data["organicPrior"], data["injectionKernel"]
        )
        return {"injectedShare": result.injected_share, "residualError": result.residual_error}

    if signal == "verificationConcentration":
        reviews = [
            ReviewForVerification(
                rating=r["rating"], verified=r["verified"], inside_burst=r["insideBurst"]
            )
            for r in data["reviews"]
        ]
        result = verification_concentration(reviews)
        return {"lift": result.lift, "baseCount": result.base_count}

    if signal == "temporalBurst":
        result = detect_temporal_bursts(data["dailyCounts"], data["windowDays"], data["percentile"])
        return {
            "bursts": [
                {"startDay": b.start_day, "endDay": b.end_day, "reviewCount": b.review_count}
                for b in result.bursts
            ],
            "burstFraction": result.burst_fraction,
            "burstCount": result.burst_count,
            "largestBurstShare": result.largest_burst_share,
        }

    if signal == "textNearDuplication":
        reviews = [ReviewForNearDuplication(text=r["text"]) for r in data["reviews"]]
        result = text_near_duplication(reviews)
        return {
            "duplicateReviewShare": result.duplicate_review_share,
            "clusterCount": result.cluster_count,
            "largestClusterShare": result.largest_cluster_share,
        }

    if signal == "textNearDuplicationEstimatedJaccard":
        signature_a = minhash_signature(shingle(data["textA"], 5), data["numPermutations"])
        signature_b = minhash_signature(shingle(data["textB"], 5), data["numPermutations"])
        return {"estimatedJaccard": estimate_jaccard(signature_a, signature_b)}

    if signal == "categoryKeys":
        return {"keys": category_keys(data["category"])}

    if signal == "categoryPriors":
        resolved = priors_for(data["category"])
        return {
            "key": resolved.key,
            "organicPrior": resolved.inputs.organic_prior,
            "injectionKernel": resolved.inputs.injection_kernel,
        }

    if signal == "sharedPriors":
        result = rating_deconvolution(
            data["observed"], DEFAULT_ORGANIC_PRIOR, DEFAULT_INJECTION_KERNEL
        )
        return {"injectedShare": result.injected_share, "residualError": result.residual_error}

    if signal == "textEmbeddingTermCounts":
        return {"termCounts": hash_terms(data["text"], data["dimensions"])}

    if signal == "textEmbeddingCosine":
        a = embed_text(data["textA"])
        b = embed_text(data["textB"])
        product = embed_text(data["productText"])
        return {
            "aWithProduct": cosine_similarity(a, product),
            "bWithProduct": cosine_similarity(b, product),
            "aWithB": cosine_similarity(a, b),
        }

    if signal == "lexiconEmbedding":
        table = parse_lexicon(base64.b64decode(data["lexicon"]))
        if table is None:
            return {"dimensions": None, "vector": None}
        backend = from_lexicon(table, "parity")
        return {"dimensions": backend.dimensions, "vector": backend.embed(data["text"])}

    if signal == "listingDrift":
        result = listing_identity_drift(
            [ReviewForDrift(text=r["text"]) for r in data["reviews"]],
            data["days"],
            data["productText"],
            locale=data.get("locale", "com"),
        )
        return _drift(result)

    if signal == "reviewerGraph":
        result = reviewer_graph_share(
            [ReviewForReviewerGraph(reviewer_id=i) for i in data["reviewerIds"]],
            set(data["flagged"]),
        )
        return {
            "flaggedReviewShare": result.flagged_review_share,
            "flaggedReviewCount": result.flagged_review_count,
            "flaggedReviewerCount": result.flagged_reviewer_count,
            "knownReviewerCount": result.known_reviewer_count,
            "identifiedReviewCount": result.identified_review_count,
        }

    if signal == "featureVector":
        reviews = [
            Review(
                rating=r["rating"],
                text=r["text"],
                date=r["date"],
                verified=r["verified"],
                reviewer_id=r["reviewerId"],
                date_precision=r.get("datePrecision"),
            )
            for r in data["reviews"]
        ]
        result = build_feature_vector(
            reviews,
            FeatureVectorInputs(
                organic_prior=data["organicPrior"],
                injection_kernel=data["injectionKernel"],
                product_text=data.get("productText", ""),
                # these vectors pin the arithmetic, not whatever table a build happens to bundle
                embedding_backend=hashed_terms(),
                flagged_reviewer_ids=(
                    None
                    if data.get("flaggedReviewerIds") is None
                    else set(data["flaggedReviewerIds"])
                ),
            ),
        )
        return {
            "meetsMinimumData": result.meets_minimum_data,
            "ratingDeconvolution": {
                "injectedShare": result.rating_deconvolution.injected_share,
                "residualError": result.rating_deconvolution.residual_error,
            }
            if result.rating_deconvolution is not None
            else None,
            "temporalBurst": {
                "burstFraction": result.temporal_burst.burst_fraction,
                "burstCount": result.temporal_burst.burst_count,
                "largestBurstShare": result.temporal_burst.largest_burst_share,
            }
            if result.temporal_burst is not None
            else None,
            "verificationConcentration": {
                "lift": result.verification_concentration.lift,
                "baseCount": result.verification_concentration.base_count,
            }
            if result.verification_concentration is not None
            else None,
            "textNearDuplication": {
                "duplicateReviewShare": result.text_near_duplication.duplicate_review_share,
                "clusterCount": result.text_near_duplication.cluster_count,
                "largestClusterShare": result.text_near_duplication.largest_cluster_share,
            },
            "listingDrift": _drift(result.listing_drift),
            "reviewerGraph": None
            if result.reviewer_graph is None
            else {
                "flaggedReviewShare": result.reviewer_graph.flagged_review_share,
                "flaggedReviewCount": result.reviewer_graph.flagged_review_count,
                "flaggedReviewerCount": result.reviewer_graph.flagged_reviewer_count,
                "knownReviewerCount": result.reviewer_graph.known_reviewer_count,
                "identifiedReviewCount": result.reviewer_graph.identified_review_count,
            },
        }

    if signal == "combine":
        result = apply_model(
            _feature_vector(data["featureVector"]), _model(data["model"]), impute=data.get("impute")
        )
        return _combined(result)

    if signal == "selectModel":
        feature_vector = _feature_vector(data["featureVector"])
        graph_model = data["models"]["reviewerGraph"]
        models = ModelSet(
            local=_model(data["models"]["local"]),
            reviewer_graph=None if graph_model is None else _model(graph_model),
        )
        model = select_model(models, feature_vector)
        selected = "reviewerGraph" if model is models.reviewer_graph else "local"
        return {"selected": selected, **_combined(apply_model(feature_vector, model))}

    if signal == "quantileValue":
        return {"value": quantile_value(data["quantiles"], data["fraction"])}

    raise ValueError(f"unknown signal in parity vectors: {signal}")


VECTORS = load_vectors()


def test_python_signals_against_the_shared_parity_vectors():
    for index, vector in enumerate(VECTORS):
        actual = run(vector)
        assert_close(actual, vector["expected"], f"vector {index}: {vector['signal']}")
