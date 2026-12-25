import type { Measurements } from "../../../extension/src/score/report";
import type { DemoChoices } from "./demoReviews";

// what there is to see in the numbers, for each way the boxes can be ticked. every claim in here
// is held against the measurements in demo.spec.ts

export function remarkOn({ copies, phoneCase, sale }: DemoChoices, { evidence }: Measurements): string {
  const valueOf = (signal: string) => evidence.find((row) => row.signal === signal)?.value ?? 0;
  const percent = (signal: string) => `${Math.round(valueOf(signal) * 100)}%`;

  if (copies && phoneCase && sale) {
    return "Three things happened, and no row names any of them. A row only counts, and shows you the reviews it counted. That is why there is no score either. Adding the rows up takes a model, and nobody has trained one yet.";
  }
  if (copies && sale) {
    return "Two bursts, and the timing row can't tell them apart. Duplicate text still counts the fourteen and none of the twelve. That is the row that knows a pile of copies from a busy Sunday.";
  }
  if (copies && phoneCase) {
    return `The copies are in three of the rows. The phone case is only in the last one, and not in its number. Open "different product", and eleven reviews in a row never name a kettle.`;
  }
  if (phoneCase && sale) {
    return `What stands out is the harmless part, with ${percent("arrival timing")} of the listing in one burst. The phone case sits in the last row, behind a number that is about as high on an honest kettle.`;
  }
  if (copies) {
    return `Fourteen reviews, one day, one sentence. Timing and duplicate text both come to ${percent("duplicate text")}, and five star reviews from that day are unverified ${valueOf("verification pattern").toFixed(1)} times as often as the listing as a whole.`;
  }
  if (phoneCase) {
    return `"Different product" is at ${percent("different product")}. It is at 55% when nothing is wrong, so you could miss it. Open the row, and eleven reviews in a row never name a kettle. The ones it quotes are about a phone.`;
  }
  if (sale) {
    return "Twelve people bought it on the same day because it was half price. Timing reports a burst, just as it does for the copies, and the two rows under it stay at nothing. A burst says that people came together. It doesn't say why.";
  }
  return `Nothing arrived together and nothing repeats. "Different product" is at ${percent("different product")} all the same, because people write "Tea tastes like tea again" and never mention the kettle.`;
}

const MARKED: Record<string, string> = {
  "arrival timing": "that came on a day far busier than the weeks before it",
  "verification pattern": "that have five stars and are unverified",
  "duplicate text": "that say nearly the same thing as another one",
  "different product": "that never use a word from the title",
};

export const UNMARKED = "One sheet is one review, on the day it arrived.";

export function captionFor(signal: string | undefined, count: number): string {
  return signal === undefined || count === 0 || MARKED[signal] === undefined
    ? UNMARKED
    : `Marked, here and in the list: the ${count} ${MARKED[signal]}.`;
}
