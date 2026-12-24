import { describe, expect, it } from "vitest";
import listings from "../../../tests/naming/listings.json";
import { SITES } from "../extract/sites";
import { compareWithTitle, LOCALE_LANGUAGES } from "./naming";

const KETTLE = "Fast Boil Electric Kettle 1.7L with Auto Shut Off for Tea and Coffee Kitchen & Dining";

function unnamed(title: string, texts: (string | null)[], locale?: string): number[] | null {
  return compareWithTitle(texts.map((text) => ({ text })), title, locale).unnamed;
}

describe("the small words", () => {
  it("do not make two texts agree about a product", () => {
    expect(unnamed(KETTLE, [
      "these headphones died after a week and the left ear sound was tinny",
      "case fits my phone with room for a card, buttons are stiff",
      "great hair dryer for travel",
      "perfect gift for my mother",
    ])).toEqual([0, 1, 2, 3]);
  });

  it("are the storefront's own, so a hat is only german for has where german is read", () => {
    expect(unnamed("Winter Hat", ["This hat itches after an hour."], "com")).toEqual([]);
    expect(unnamed("Van Roof Rack", ["Looks great on our old van."], "com")).toEqual([]);
    expect(unnamed("Hoes van leer", ["De kleur van de foto klopt niet."], "nl")).toEqual([0]);
  });

  it("leave a title of nothing else with nothing to compare", () => {
    expect(unnamed("With You", ["The kettle is good, the box smelled of glue."])).toBeNull();
    expect(unnamed("", ["The kettle is good, the box smelled of glue."])).toBeNull();
  });

  it("are listed for every locale the registry reads", () => {
    const locales = SITES.flatMap((site) => Object.keys(site.locales));
    expect(locales.filter((locale) => LOCALE_LANGUAGES[locale] === undefined)).toEqual([]);
  });
});

describe("a review that cannot say which product it is for", () => {
  it("is left out when it is two words of praise", () => {
    const reviews = ["works great", "good", "Five stars", "Exactly what I needed", "Great kettle"];
    expect(compareWithTitle(reviews.map((text) => ({ text })), KETTLE).compared).toEqual([]);
  });

  it("is left out when it says one thing over and over", () => {
    expect(compareWithTitle([{ text: "good good good good good" }], KETTLE).compared).toEqual([]);
  });

  it("is left out when its text was not kept", () => {
    expect(compareWithTitle([{ text: null }, { text: "" }], KETTLE).compared).toEqual([]);
  });

  it("is left out in a language the storefront does not use", () => {
    const spanish = [{ text: "El hervidor calienta muy rápido y no hace ruido." }];
    expect(compareWithTitle(spanish, KETTLE, "com").compared).toEqual([]);
    expect(compareWithTitle(spanish, KETTLE, "com.mx").compared).toEqual([0]);
  });

  it("is left out in english too, where the storefront is not", () => {
    const english = [{ text: "The kettle boils quickly and the handle stays cool." }];
    expect(compareWithTitle(english, "Wasserkocher Edelstahl", "de").compared).toEqual([]);
    expect(compareWithTitle(english, "Bouilloire Inox", "ca").compared).toEqual([0]);
  });
});

describe("one word for another", () => {
  it("takes an ending, whichever side has it", () => {
    expect(unnamed("Coffee Mug Set", ["These mugs are lovely and heavy."])).toEqual([]);
    expect(unnamed("Kettles and Teapots", ["The kettle leaks from its base."])).toEqual([]);
  });

  it("does not take a word that only happens to contain another", () => {
    expect(unnamed("Ionic Hair Dryer", ["The chair wobbles on carpet."])).toEqual([0]);
    expect(unnamed("Oak Side Table", ["Comfortable shoes, wore them all week."])).toEqual([0]);
    expect(unnamed("4 Port USB Hub", ["Customer support never answered my email."])).toEqual([0]);
  });

  it("takes two words written as one", () => {
    expect(unnamed("Ionic Hair Dryer", ["This hairdryer blew a fuse."])).toEqual([]);
    expect(unnamed("Hairdryer 1875W", ["The hair dryer blew a fuse."])).toEqual([]);
  });

  it("finds half of a compound where a language builds them", () => {
    expect(unnamed("Wasserkocher Edelstahl", ["Der Kocher ist leise und schnell."], "de")).toEqual([]);
    expect(unnamed("Handyhülle", ["Die Hülle passt perfekt."], "de")).toEqual([]);
  });

  it("does not mind a missing accent or full width letters", () => {
    expect(unnamed("Funda para móvil", ["El movil cabe perfecto, buena compra."], "es")).toEqual([]);
    expect(unnamed("ＵＳＢ Charger", ["My usb cable never fit this."])).toEqual([]);
  });

  it("ignores numbers, which two products can share", () => {
    expect(unnamed("Kettle 2 Pack", ["Stopped charging within 2 weeks."])).toEqual([0]);
  });

  it("reads japanese by whole borrowed words and pairs of the rest", () => {
    const kettle = "電気ケトル 1.7L ステンレス 注ぎやすい";
    expect(unnamed(kettle, ["ケトルの蓋が固くて開けにくいです。"], "co.jp")).toEqual([]);
    expect(unnamed("スマホケース 薄型 ブラック", ["最初の数日はプラスチックの匂いがしました。"], "co.jp"))
      .toEqual([0]);
    expect(unnamed("傘 メンズ 軽量", ["この傘は風で骨が折れました。"], "co.jp")).toEqual([]);
  });
});

it("answers again when the same review is asked about another title", () => {
  const review = { text: "The kettle is good, the box smelled strongly of glue." };
  expect(compareWithTitle([review], "Electric Kettle").unnamed).toEqual([]);
  expect(compareWithTitle([review], "Oak Side Table").unnamed).toEqual([0]);
  expect(compareWithTitle([review], "Electric Kettle").unnamed).toEqual([]);
});

// research/tests/test_naming.py counts the same listings and has to come to the same numbers
describe("the listings in tests/naming", () => {
  const counted = { right: 0, rightUnnamed: 0, wrong: 0, wrongUnnamed: 0 };
  for (const [locale, products] of Object.entries(listings.locales)) {
    for (const [own, { reviews }] of products.entries()) {
      for (const [other, { title }] of products.entries()) {
        const result = compareWithTitle(reviews.map((text) => ({ text })), title, locale);
        const side = own === other ? "right" : "wrong";
        counted[side] += result.compared.length;
        counted[`${side}Unnamed`] += result.unnamed?.length ?? 0;
      }
    }
  }

  it("let 22 of 1298 reviews of another product through, each on a word it does share", () => {
    expect(counted).toMatchObject({ wrong: 1298, wrongUnnamed: 1276 });
  });

  it("have two ordinary reviews in three that never name their product", () => {
    expect(counted).toMatchObject({ right: 226, rightUnnamed: 155 });
  });
});
