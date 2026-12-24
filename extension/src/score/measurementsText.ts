import { ENGLISH_TRANSLATOR } from "../i18n/translator";
import type { Measurements } from "./report";

// english whatever the reader's language, like the exported report, so two people comparing
// the same page are reading the same words
export function measurementsAsText(measured: Measurements, title: string, url: string): string {
  return [
    title,
    url,
    `read ${new Date(measured.generatedAt).toISOString().slice(0, 10)}, ` +
    `${ENGLISH_TRANSLATOR.count("count.reviews", measured.reviewCount)}, ` +
    `${ENGLISH_TRANSLATOR.decimal(measured.claimedRating, 1)} claimed`,
    "",
    ...measured.evidence.map((row) => `${row.signal}: ${row.detail}`),
    "",
    "Counted by Verdict on one page. No model scored it and nothing here is a judgement.",
    "",
  ].join("\n");
}
