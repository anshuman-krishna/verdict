import json
from pathlib import Path

from verdict_research.features.naming import compare_with_title

KETTLE = "Fast Boil Electric Kettle 1.7L with Auto Shut Off for Tea and Coffee Kitchen & Dining"
LISTINGS = Path(__file__).parents[2] / "tests" / "naming" / "listings.json"


def unnamed(title: str, *texts: str, locale: str = "com") -> list[int] | None:
    return compare_with_title(list(texts), title, locale).unnamed


def compared(title: str, *texts: str | None, locale: str = "com") -> list[int]:
    return compare_with_title(list(texts), title, locale).compared


def test_small_words_do_not_make_two_texts_agree():
    assert unnamed(
        KETTLE,
        "these headphones died after a week and the left ear sound was tinny",
        "case fits my phone with room for a card, buttons are stiff",
        "great hair dryer for travel",
        "perfect gift for my mother",
    ) == [0, 1, 2, 3]


def test_small_words_are_the_storefronts_own():
    assert unnamed("Winter Hat", "This hat itches after an hour.") == []
    assert unnamed("Van Roof Rack", "Looks great on our old van.") == []
    assert unnamed("Hoes van leer", "De kleur van de foto klopt niet.", locale="nl") == [0]


def test_a_title_of_small_words_is_no_title():
    assert unnamed("With You", "The kettle is good, the box smelled of glue.") is None
    assert unnamed("", "The kettle is good, the box smelled of glue.") is None


def test_leaves_out_a_review_that_cannot_say_what_it_is_for():
    assert compared(KETTLE, "works great", "Five stars", "Great kettle", None, "") == []
    assert compared(KETTLE, "good good good good good") == []


def test_leaves_out_a_language_the_storefront_does_not_use():
    spanish = "El hervidor calienta muy rápido y no hace ruido."
    assert compared(KETTLE, spanish) == []
    assert compared(KETTLE, spanish, locale="com.mx") == [0]
    english = "The kettle boils quickly and the handle stays cool."
    assert compared("Wasserkocher Edelstahl", english, locale="de") == []
    assert compared("Bouilloire Inox", english, locale="ca") == [0]


def test_takes_an_ending_a_joined_word_and_a_compound():
    assert unnamed("Coffee Mug Set", "These mugs are lovely and heavy.") == []
    assert unnamed("Ionic Hair Dryer", "This hairdryer blew a fuse.") == []
    assert unnamed("Wasserkocher Edelstahl", "Der Kocher ist leise und schnell.", locale="de") == []
    assert unnamed("Funda para móvil", "El movil cabe perfecto, buena compra.", locale="es") == []


def test_does_not_take_a_word_that_only_happens_to_contain_another():
    assert unnamed("Ionic Hair Dryer", "The chair wobbles on carpet.") == [0]
    assert unnamed("Oak Side Table", "Comfortable shoes, wore them all week.") == [0]


def test_counts_the_shared_listings_as_the_extension_does():
    with open(LISTINGS, encoding="utf-8") as handle:
        locales = json.load(handle)["locales"]
    counted = {"right": [0, 0], "wrong": [0, 0]}
    for locale, products in locales.items():
        for own in products:
            for other in products:
                result = compare_with_title(own["reviews"], other["title"], locale)
                side = counted["right" if own is other else "wrong"]
                side[0] += len(result.compared)
                side[1] += len(result.unnamed or [])
    # the numbers in extension/src/score/naming.test.ts
    assert counted == {"right": [226, 155], "wrong": [1298, 1276]}
