import registry from "../../../schema/function-words.json";
import { tokenize } from "./textEmbedding";

interface Language {
  words: string;
  compounds?: number;
}

const LANGUAGES = registry.languages as Readonly<Record<string, Language>>;
export const LOCALE_LANGUAGES = registry.locales as Readonly<Record<string, readonly string[]>>;

const SMALL_WORDS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries(LANGUAGES).map(([id, { words }]) => [id, new Set(words.split(" "))]),
);

// "works great" is about a kettle as much as about anything else
export const FEWEST_WORDS = 3;

const LONGEST_ENDING = 3;

const NUMBER = /^\p{N}+$/u;
const HAN = /[\u3400-\u9fff]/;
const KATAKANA = /[\u30a0-\u30ff]/;
// kana, han and hangul, where a word does not end at a space
const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

interface Storefront {
  languages: readonly string[];
  // whose small words to look past. a title can be in english anywhere
  smallWordsOf: readonly string[];
  compounds: number;
}

function storefrontFor(locale: string): Storefront {
  const languages = LOCALE_LANGUAGES[locale] ?? ["en"];
  return {
    languages,
    smallWordsOf: [...new Set([...languages, "en"])],
    compounds: Math.min(...languages.map((id) => LANGUAGES[id]?.compounds ?? Infinity)),
  };
}

// a borrowed word is written in katakana from end to end. the rest is read in pairs of
// characters, which is close enough to words to tell a kettle from a chair
function unspacedWordsOf(token: string): string[] {
  return (token.match(/[\u30a0-\u30ff]+|[^\u30a0-\u30ff]+/g) ?? []).flatMap((run) => {
    const characters = [...run];
    return KATAKANA.test(run) || characters.length === 1
      ? [run]
      : characters.slice(1).map((character, before) => `${characters[before]}${character}`);
  });
}

function wordsOf(text: string): string[] {
  // sellers write titles in full width letters, and in the bold ones that are really symbols
  return tokenize(text.normalize("NFKC")).flatMap((token) =>
    UNSPACED.test(token) ? unspacedWordsOf(token) : [token]
  );
}

// "movil" is how half of spain types "móvil"
function withoutAccents(word: string): string {
  return word.normalize("NFD").replaceAll(/[\u0300-\u036f]/g, "").normalize("NFC");
}

function ownWords(words: readonly string[], smallWordsOf: readonly string[]): string[] {
  return words
    .filter((word) =>
      (word.length > 1 || HAN.test(word)) && !NUMBER.test(word) &&
      !smallWordsOf.some((id) => SMALL_WORDS.get(id)?.has(word))
    )
    .map(withoutAccents);
}

// two small words of another language and fewer of this storefront's
function isInAnotherLanguage(words: readonly string[], languages: readonly string[]): boolean {
  const distinct = [...new Set(words)];
  const used = (id: string): number =>
    distinct.filter((word) => SMALL_WORDS.get(id)?.has(word)).length;
  const here = Math.max(...languages.map(used));
  return [...SMALL_WORDS.keys()].some((id) => used(id) > Math.max(here, 1));
}

// "hairdryer" is a hair dryer
function withJoined(words: readonly string[]): string[] {
  return [...words, ...words.slice(1).map((word, before) => `${words[before]}${word}`)];
}

// "kettles" are a kettle, and a german "kocher" is a "wasserkocher". anywhere else a word inside
// a longer one is chance, the "hair" in "chair" or the "table" in "comfortable"
function isSameWord(a: string, b: string, compounds: number): boolean {
  const [stem, word] = a.length < b.length ? [a, b] : [b, a];
  if (stem === word) {
    return true;
  }
  if (UNSPACED.test(stem)) {
    // a lone character in a title is a whole word, and a review only ever shows it in a pair
    return stem.length === 1
      ? word.includes(stem)
      : stem.length >= compounds && (word.startsWith(stem) || word.endsWith(stem));
  }
  const ending = word.slice(stem.length);
  const isInflected = word.startsWith(stem) && ending.length <= LONGEST_ENDING &&
    stem.length >= (ending === "s" ? 3 : 4);
  return isInflected ||
    stem.length >= compounds && (word.startsWith(stem) || word.endsWith(stem));
}

export interface ReviewText {
  text: string | null;
}

export interface TitleComparison {
  // positions of the reviews that say enough to tell. one read on an earlier visit kept no text,
  // two words of praise fit any product, and one in another language shares no word with anything
  compared: number[];
  // which of those use no word of the title, null when the title has none to use
  unnamed: number[] | null;
}

// a resample holds the same reviews over and over
const answers = new WeakMap<ReviewText, { asked: string; names: boolean | null }>();

export function compareWithTitle(
  reviews: readonly ReviewText[],
  productText: string,
  locale = "com",
): TitleComparison {
  const { languages, smallWordsOf, compounds } = storefrontFor(locale);
  const title = [...new Set(withJoined(ownWords(wordsOf(productText), smallWordsOf)))];
  const asked = `${locale} ${productText}`;

  const names = (review: ReviewText): boolean | null => {
    const known = answers.get(review);
    if (known?.asked === asked) {
      return known.names;
    }
    const words = wordsOf(review.text ?? "");
    const own = ownWords(words, smallWordsOf);
    const answer = new Set(own).size < FEWEST_WORDS || isInAnotherLanguage(words, languages)
      ? null
      : withJoined(own).some((word) => title.some((other) => isSameWord(word, other, compounds)));
    answers.set(review, { asked, names: answer });
    return answer;
  };

  const compared: number[] = [];
  const unnamed: number[] = [];
  for (const [position, review] of reviews.entries()) {
    const answer = names(review);
    if (answer === null) {
      continue;
    }
    compared.push(position);
    if (!answer) {
      unnamed.push(position);
    }
  }
  return { compared, unnamed: title.length === 0 ? null : unnamed };
}
