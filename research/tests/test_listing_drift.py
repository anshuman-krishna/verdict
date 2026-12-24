from verdict_research.features.listing_drift import (
    MINIMUM_CHANGE_POINT_REVIEWS,
    MINIMUM_REPORTABLE_DRIFT,
    ChangePoint,
    ReviewForDrift,
    centroid_change_point,
    compare_with_title,
    listing_identity_drift,
)
from verdict_research.features.text_embedding import embed_text

KNIFE = "stainless steel kitchen knife set"


def knife_review(index: int) -> ReviewForDrift:
    return ReviewForDrift(
        text=f"the kitchen knife set holds an edge, sharp stainless steel, review {index}"
    )


def cable_review(index: int) -> ReviewForDrift:
    return ReviewForDrift(
        text=f"charging cable arrived quickly and my phone battery fills fast, note {index}"
    )


def days(count: int, start: int = 20000) -> list[int | None]:
    return [start + i for i in range(count)]


def test_reports_nothing_when_no_review_carries_text():
    result = listing_identity_drift(
        [ReviewForDrift(text=None), ReviewForDrift(text="")], [None, None], KNIFE
    )
    assert result.off_topic_share is None
    assert result.mean_distance is None
    assert result.compared_count == 0
    assert result.change_point is None


def test_counts_no_review_as_off_topic_when_every_one_matches():
    reviews = [knife_review(i) for i in range(20)]
    result = listing_identity_drift(reviews, days(20), KNIFE)
    assert result.off_topic_count == 0
    assert result.off_topic_share == 0
    assert result.mean_distance < 1


def test_counts_reviews_that_share_nothing_with_the_listing():
    reviews = [knife_review(i) for i in range(10)] + [cable_review(0)]
    result = listing_identity_drift(reviews, days(11), KNIFE)
    assert result.off_topic_count == 1
    assert abs(result.off_topic_share - 1 / 11) < 1e-12


def test_leaves_off_topic_share_none_without_product_text_and_still_runs_the_change_point():
    reviews = [knife_review(i) for i in range(12)] + [cable_review(i) for i in range(12)]
    result = listing_identity_drift(reviews, days(24), "")
    assert result.off_topic_share is None
    assert result.off_topic_count == 0
    assert result.change_point is not None


TITLE = "Stovetop kettle, 1.7 litre, brushed steel Kitchen"


def uses_none_of(title: str, *texts: str) -> list[int] | None:
    return compare_with_title([ReviewForDrift(text=text) for text in texts], title)[1]


def test_never_says_a_review_shares_no_word_when_it_does():
    # each of these hashed into a bucket that cancelled the word out
    assert uses_none_of(
        TITLE,
        "The kettle is good, the box smelled strongly of glue. Rinse it a few times first.",
        "Good weight, good pour, good price. The steel cleans easily.",
        "Brushed finish hides fingerprints.",
        "Tea tastes like tea again.",
    ) == [3]


def test_takes_a_plural_or_a_compound_for_the_word_inside_it():
    assert uses_none_of(TITLE, "He has opinions about kettles.") == []
    assert uses_none_of("Edelstahl Wasserkocher", "Toller Kocher, sehr leise.") == []


def test_wants_a_short_word_whole():
    assert uses_none_of("pan set", "Panic buying, had to reset it twice.") == [0]
    assert uses_none_of("pan set", "Best pan I own.") == []


def test_compares_pairs_of_characters_where_there_are_no_spaces():
    assert uses_none_of(
        "ステンレス製やかん 1.7L", "このやかんは最高です", "充電ケーブルがすぐ壊れた"
    ) == [1]


def test_does_not_compare_a_review_whose_text_was_not_kept():
    reviews = [ReviewForDrift(None), ReviewForDrift(""), ReviewForDrift("Great kettle")]
    assert compare_with_title(reviews, TITLE) == (1, [])
    assert compare_with_title(reviews, "") == (1, None)


def test_dates_the_change_point_at_the_first_review_of_the_later_segment():
    reviews = [knife_review(i) for i in range(15)] + [cable_review(i) for i in range(15)]
    result = listing_identity_drift(reviews, days(30), KNIFE)
    assert result.change_point == ChangePoint(day=20015, after_count=15)
    assert result.drift_statistic > 0.9


def test_dates_nothing_on_a_listing_that_never_changed_subject():
    result = listing_identity_drift([knife_review(i) for i in range(30)], days(30), KNIFE)
    assert result.change_point is None
    assert result.drift_statistic < MINIMUM_REPORTABLE_DRIFT


def test_orders_by_date_rather_than_by_position():
    ordered = [knife_review(i) for i in range(15)] + [cable_review(i) for i in range(15)]
    ordered_days = days(30)
    indices = list(reversed(range(30)))
    shuffled = [ordered[i] for i in indices]
    shuffled_days = [ordered_days[i] for i in indices]
    assert (
        listing_identity_drift(shuffled, shuffled_days, KNIFE).change_point
        == listing_identity_drift(ordered, ordered_days, KNIFE).change_point
    )


def test_finds_no_change_point_below_the_minimum():
    count = MINIMUM_CHANGE_POINT_REVIEWS - 1
    reviews = [knife_review(i) for i in range(count // 2)] + [
        cable_review(i) for i in range(count - count // 2)
    ]
    result = listing_identity_drift(reviews, days(count), KNIFE)
    assert result.change_point is None
    assert result.drift_statistic == 0


def test_ignores_undated_reviews_in_the_change_point_but_still_measures_distance():
    reviews = [knife_review(i) for i in range(20)]
    result = listing_identity_drift(reviews, [None] * 20, KNIFE)
    assert result.compared_count == 20
    assert result.change_point is None


def test_centroid_change_point_finds_no_drift_when_every_embedding_is_the_same():
    embedding = embed_text("one and the same")
    dated = [(embedding, 20000 + i) for i in range(20)]
    change_point, statistic = centroid_change_point(dated)
    assert change_point is None
    assert abs(statistic) < 1e-12


def test_does_not_mistake_short_varied_reviews_for_a_change_of_product():
    texts = [
        "Pours without dribbling, which is all I wanted.",
        "Good present for my dad.",
        "Whistle fell off after a month.",
        "No complaints since spring.",
        "Heavier than it looks.",
        "Slower than electric but nicer.",
        "Arrived dented, seller replaced it.",
        "Fits our shallow cupboard.",
        "Tea tastes better.",
        "Rust around the spout by week six.",
        "Took it camping twice.",
        "Handle rattles near boiling.",
        "Looks right on the old cooker.",
        "Burned my hand on the lid.",
        "Second one we have bought.",
        "Simple and solid.",
    ]
    reviews = [ReviewForDrift(text=text) for text in texts]

    result = listing_identity_drift(reviews, days(len(reviews)), "stovetop kettle")

    assert result.drift_statistic > MINIMUM_REPORTABLE_DRIFT
    assert result.change_point is None
