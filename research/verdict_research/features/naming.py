import json
import math
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path

from verdict_research.features.text_embedding import tokenize

_WORDS_PATH = Path(__file__).parents[3] / "schema" / "function-words.json"

with open(_WORDS_PATH, encoding="utf-8") as _handle:
    _REGISTRY = json.load(_handle)

_SMALL_WORDS = {
    language: frozenset(entry["words"].split(" "))
    for language, entry in _REGISTRY["languages"].items()
}

# "works great" is about a kettle as much as about anything else
FEWEST_WORDS = 3

_LONGEST_ENDING = 3

_HAN = re.compile("[\u3400-\u9fff]")
_KATAKANA = re.compile("[\u30a0-\u30ff]")
# kana, han and hangul, where a word does not end at a space
_UNSPACED = re.compile("[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]")
_RUNS = re.compile("[\u30a0-\u30ff]+|[^\u30a0-\u30ff]+")
_ACCENTS = re.compile("[\u0300-\u036f]")


def _languages_of(locale: str) -> list[str]:
    return _REGISTRY["locales"].get(locale, ["en"])


def _compounds_in(languages: list[str]) -> float:
    return min(_REGISTRY["languages"][name].get("compounds", math.inf) for name in languages)


# a borrowed word is written in katakana from end to end. the rest is read in pairs of
# characters, which is close enough to words to tell a kettle from a chair
def _unspaced_words_of(token: str) -> list[str]:
    words = []
    for run in _RUNS.findall(token):
        if _KATAKANA.search(run) or len(run) == 1:
            words.append(run)
        else:
            words.extend(run[i : i + 2] for i in range(len(run) - 1))
    return words


def _words_of(text: str) -> list[str]:
    words = []
    # sellers write titles in full width letters, and in the bold ones that are really symbols
    for token in tokenize(unicodedata.normalize("NFKC", text)):
        words.extend(_unspaced_words_of(token) if _UNSPACED.search(token) else [token])
    return words


# "movil" is how half of spain types "móvil"
def _without_accents(word: str) -> str:
    return unicodedata.normalize("NFC", _ACCENTS.sub("", unicodedata.normalize("NFD", word)))


def _is_number(word: str) -> bool:
    return all(unicodedata.category(character)[0] == "N" for character in word)


def _own_words(words: list[str], small_words_of: list[str]) -> list[str]:
    return [
        _without_accents(word)
        for word in words
        if (len(word) > 1 or _HAN.search(word))
        and not _is_number(word)
        and not any(word in _SMALL_WORDS[name] for name in small_words_of)
    ]


# two small words of another language and fewer of this storefront's
def _is_in_another_language(words: list[str], languages: list[str]) -> bool:
    distinct = set(words)
    here = max(len(distinct & _SMALL_WORDS[name]) for name in languages)
    return any(len(distinct & small) > max(here, 1) for small in _SMALL_WORDS.values())


# "hairdryer" is a hair dryer
def _with_joined(words: list[str]) -> list[str]:
    return [*words, *(words[i] + words[i + 1] for i in range(len(words) - 1))]


# "kettles" are a kettle, and a german "kocher" is a "wasserkocher". anywhere else a word inside
# a longer one is chance, the "hair" in "chair" or the "table" in "comfortable"
def _is_same_word(a: str, b: str, compounds: float) -> bool:
    stem, word = (a, b) if len(a) < len(b) else (b, a)
    if stem == word:
        return True
    if _UNSPACED.search(stem):
        # a lone character in a title is a whole word, and a review only ever shows it in a pair
        if len(stem) == 1:
            return stem in word
        return len(stem) >= compounds and (word.startswith(stem) or word.endswith(stem))
    ending = word[len(stem) :]
    is_inflected = (
        word.startswith(stem)
        and len(ending) <= _LONGEST_ENDING
        and len(stem) >= (3 if ending == "s" else 4)
    )
    return is_inflected or (
        len(stem) >= compounds and (word.startswith(stem) or word.endswith(stem))
    )


@dataclass
class TitleComparison:
    # positions of the reviews that say enough to tell. one read on an earlier visit kept no text,
    # two words of praise fit any product, and one in another language shares no word with anything
    compared: list[int]
    # which of those use no word of the title, none when the title has none to use
    unnamed: list[int] | None


def compare_with_title(
    texts: list[str | None], product_text: str, locale: str = "com"
) -> TitleComparison:
    languages = _languages_of(locale)
    # a title can be in english anywhere
    small_words_of = [*languages, "en"]
    compounds = _compounds_in(languages)
    title = set(_with_joined(_own_words(_words_of(product_text), small_words_of)))
    compared = []
    unnamed = []
    for position, text in enumerate(texts):
        words = _words_of(text or "")
        own = _own_words(words, small_words_of)
        if len(set(own)) < FEWEST_WORDS or _is_in_another_language(words, languages):
            continue
        compared.append(position)
        if not any(
            _is_same_word(word, other, compounds) for word in _with_joined(own) for other in title
        ):
            unnamed.append(position)
    return TitleComparison(compared=compared, unnamed=unnamed if title else None)
