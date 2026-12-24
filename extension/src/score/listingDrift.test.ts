import { describe, expect, it } from "vitest";
import { fromLexicon, hashedTerms } from "./embeddingBackend";
import { parseLexicon, type Lexicon } from "./lexicon";
import {
  centroidChangePoint,
  compareWithTitle,
  listingIdentityDrift,
  MINIMUM_CHANGE_POINT_REVIEWS,
  MINIMUM_REPORTABLE_DRIFT,
  type ReviewForDrift,
} from "./listingDrift";
import { embedText } from "./textEmbedding";

const KNIFE = "stainless steel kitchen knife set";

function knifeReview(index: number): ReviewForDrift {
  return { text: `the kitchen knife set holds an edge, sharp stainless steel, review ${index}` };
}

function cableReview(index: number): ReviewForDrift {
  return { text: `charging cable arrived quickly and my phone battery fills fast, note ${index}` };
}

function days(count: number, from = 20000): (number | null)[] {
  return Array.from({ length: count }, (_, i) => from + i);
}

describe("listingIdentityDrift", () => {
  it("reports nothing when no review carries text", () => {
    const result = listingIdentityDrift([{ text: null }, { text: "" }], [null, null], KNIFE);
    expect(result.offTopicShare).toBeNull();
    expect(result.meanDistance).toBeNull();
    expect(result.comparedCount).toBe(0);
    expect(result.changePoint).toBeNull();
  });

  it("counts no review as off topic when every one matches the listing", () => {
    const reviews = Array.from({ length: 20 }, (_, i) => knifeReview(i));
    const result = listingIdentityDrift(reviews, days(20), KNIFE);
    expect(result.offTopicCount).toBe(0);
    expect(result.offTopicShare).toBe(0);
    expect(result.meanDistance).toBeLessThan(1);
  });

  it("counts reviews that share nothing with the listing", () => {
    const reviews = [...Array.from({ length: 10 }, (_, i) => knifeReview(i)), cableReview(0)];
    const result = listingIdentityDrift(reviews, days(11), KNIFE);
    expect(result.offTopicCount).toBe(1);
    expect(result.offTopicShare).toBeCloseTo(1 / 11, 12);
  });

  it("leaves offTopicShare null when there is no product text, and still runs the change point", () => {
    const reviews = [
      ...Array.from({ length: 12 }, (_, i) => knifeReview(i)),
      ...Array.from({ length: 12 }, (_, i) => cableReview(i)),
    ];
    const result = listingIdentityDrift(reviews, days(24), "");
    expect(result.offTopicShare).toBeNull();
    expect(result.offTopicCount).toBe(0);
    expect(result.changePoint).not.toBeNull();
  });

  it("dates the change point at the first review of the later segment", () => {
    const reviews = [
      ...Array.from({ length: 15 }, (_, i) => knifeReview(i)),
      ...Array.from({ length: 15 }, (_, i) => cableReview(i)),
    ];
    const result = listingIdentityDrift(reviews, days(30, 20000), KNIFE);
    expect(result.changePoint?.day).toBe(20015);
    expect(result.changePoint?.afterCount).toBe(15);
    expect(result.driftStatistic).toBeGreaterThan(0.9);
  });

  it("dates nothing on a listing that never changed subject", () => {
    const steady = Array.from({ length: 30 }, (_, i) => knifeReview(i));
    const result = listingIdentityDrift(steady, days(30), KNIFE);
    expect(result.changePoint).toBeNull();
    expect(result.driftStatistic).toBeLessThan(MINIMUM_REPORTABLE_DRIFT);
  });

  it("orders by date rather than by position, so a shuffled set gives the same change point", () => {
    const ordered = [
      ...Array.from({ length: 15 }, (_, i) => knifeReview(i)),
      ...Array.from({ length: 15 }, (_, i) => cableReview(i)),
    ];
    const orderedDays = days(30);
    const indices = ordered.map((_, i) => i).reverse();
    const shuffled = indices.map((i) => ordered[i] as ReviewForDrift);
    const shuffledDays = indices.map((i) => orderedDays[i] as number);
    expect(listingIdentityDrift(shuffled, shuffledDays, KNIFE).changePoint).toEqual(
      listingIdentityDrift(ordered, orderedDays, KNIFE).changePoint,
    );
  });

  it("finds no change point below the minimum, however different the two halves are", () => {
    const count = MINIMUM_CHANGE_POINT_REVIEWS - 1;
    const reviews = [
      ...Array.from({ length: Math.floor(count / 2) }, (_, i) => knifeReview(i)),
      ...Array.from({ length: Math.ceil(count / 2) }, (_, i) => cableReview(i)),
    ];
    const result = listingIdentityDrift(reviews, days(count), KNIFE);
    expect(result.changePoint).toBeNull();
    expect(result.driftStatistic).toBe(0);
  });

  it("ignores undated reviews in the change point but still measures their distance", () => {
    const reviews = Array.from({ length: 20 }, (_, i) => knifeReview(i));
    const undated = new Array<number | null>(20).fill(null);
    const result = listingIdentityDrift(reviews, undated, KNIFE);
    expect(result.meanDistance).not.toBeNull();
    expect(result.changePoint).toBeNull();
  });

  it("measures a cached review from its seeded embedding, and does not guess at its words", () => {
    const withText = Array.from({ length: 20 }, (_, i) => knifeReview(i));
    const stripped: ReviewForDrift[] = withText.map(() => ({ text: null }));
    const cache = new WeakMap<ReviewForDrift, number[]>();
    stripped.forEach((review, i) => {
      cache.set(review, embedText((withText[i] as ReviewForDrift).text as string) as number[]);
    });
    expect(listingIdentityDrift(stripped, days(20), KNIFE, { embeddingCache: cache })).toEqual({
      ...listingIdentityDrift(withText, days(20), KNIFE),
      comparedCount: 0,
      offTopicCount: 0,
      offTopicShare: null,
    });
  });

  it("ignores a seeded embedding of the wrong width", () => {
    const review: ReviewForDrift = { text: null };
    const cache = new WeakMap<ReviewForDrift, number[]>([[review, [1, 0, 0]]]);
    expect(listingIdentityDrift([review], [null], KNIFE, { embeddingCache: cache }).meanDistance)
      .toBeNull();
  });
});

describe("compareWithTitle", () => {
  const TITLE = "Stovetop kettle, 1.7 litre, brushed steel Kitchen";
  const usesNoneOf = (title: string, ...texts: (string | null)[]) =>
    compareWithTitle(texts.map((text) => ({ text })), title).offTopic;

  it("never says a review shares no word when it does", () => {
    // each of these hashed into a bucket that cancelled the word out
    expect(usesNoneOf(
      TITLE,
      "The kettle is good, the box smelled strongly of glue. Rinse it a few times first.",
      "Good weight, good pour, good price. The steel cleans easily.",
      "Brushed finish hides fingerprints.",
      "Tea tastes like tea again.",
    )).toEqual([3]);
  });

  it("takes a plural or a compound for the word inside it", () => {
    expect(usesNoneOf(TITLE, "He has opinions about kettles.")).toEqual([]);
    expect(usesNoneOf("Edelstahl Wasserkocher", "Toller Kocher, sehr leise.")).toEqual([]);
  });

  it("wants a short word whole", () => {
    expect(usesNoneOf("pan set", "Panic buying, had to reset it twice.")).toEqual([0]);
    expect(usesNoneOf("pan set", "Best pan I own.")).toEqual([]);
  });

  it("compares pairs of characters where there are no spaces", () => {
    expect(usesNoneOf(
      "ステンレス製やかん 1.7L",
      "このやかんは最高です",
      "充電ケーブルがすぐ壊れた",
    )).toEqual([1]);
  });

  it("does not count a review whose text was not kept", () => {
    expect(compareWithTitle([{ text: null }, { text: "" }, { text: "Great kettle" }], TITLE)).toEqual({
      comparedCount: 1,
      offTopic: [],
    });
  });

  it("has no answer without a title", () => {
    expect(compareWithTitle([{ text: "Great kettle" }], "")).toEqual({
      comparedCount: 1,
      offTopic: null,
    });
  });
});

describe("centroidChangePoint", () => {
  it("finds no drift when every embedding is the same", () => {
    const embedding = embedText("one and the same") as number[];
    const dated = Array.from({ length: 20 }, (_, i) => ({ embedding, day: 20000 + i }));
    const result = centroidChangePoint(dated);
    expect(result.changePoint).toBeNull();
    expect(result.driftStatistic).toBeCloseTo(0, 12);
  });

  it("leaves no room for a split when every candidate is inside a minimum segment", () => {
    const embedding = embedText("one and the same") as number[];
    const dated = Array.from({ length: 11 }, (_, i) => ({ embedding, day: 20000 + i }));
    expect(centroidChangePoint(dated)).toEqual({ changePoint: null, driftStatistic: 0 });
  });
});

describe("the embedding backend it is handed", () => {
  const TABLE = "VkxFWAEABAADAAAABAIBPBMAAABrZXR0bGUKc3RvdmUKZmlsdGVyfwAAAAB/AAAAAH8A";

  function threeAxes() {
    const bytes = Uint8Array.from(atob(TABLE), (character) => character.charCodeAt(0));
    return fromLexicon(parseLexicon(bytes) as Lexicon, "kettles-3d");
  }

  it("is what embeds the reviews and the listing alike", () => {
    const reviews = [{ text: "kettle" }, { text: "kettle kettle" }];

    const result = listingIdentityDrift(reviews, [1, 2], "kettle", {
      backend: threeAxes(),
    });

    expect(result.meanDistance).toBeCloseTo(0, 12);
  });

  it("leaves a review it cannot embed out of the average", () => {
    const reviews = [{ text: "kettle" }, { text: "sprocket flange" }];

    expect(listingIdentityDrift(reviews, [1, 2], "kettle", { backend: threeAxes() }).meanDistance)
      .toBeCloseTo(0, 12);
  });

  it("reads a listing it cannot embed as no distance at all, rather than a far one", () => {
    const result = listingIdentityDrift([{ text: "kettle" }], [1], "sprocket", {
      backend: threeAxes(),
    });

    expect(result.meanDistance).toBeNull();
  });

  it("hashes the terms when it is handed nothing, as it always has", () => {
    const reviews = [knifeReview(1), knifeReview(2), cableReview(3)];

    expect(listingIdentityDrift(reviews, days(3), KNIFE)).toEqual(
      listingIdentityDrift(reviews, days(3), KNIFE, { backend: hashedTerms() }),
    );
  });

  it("does not mistake short varied reviews for a change of product", () => {
    const reviews = [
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
    ].map((text) => ({ text }));

    const result = listingIdentityDrift(reviews, days(reviews.length), "stovetop kettle");

    expect(result.driftStatistic).toBeGreaterThan(MINIMUM_REPORTABLE_DRIFT);
    expect(result.changePoint).toBeNull();
  });
});
