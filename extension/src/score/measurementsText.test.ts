import { expect, it } from "vitest";
import { measurementsAsText } from "./measurementsText";

it("reads as what was counted, and claims nothing more", () => {
  const text = measurementsAsText(
    {
      claimedRating: 4.6,
      reviewCount: 142,
      evidence: [{ signal: "arrival timing", strength: "weak", detail: "Nothing unusual.", value: 0 }],
      generatedAt: Date.UTC(2026, 2, 1),
    },
    "a stovetop kettle",
    "https://www.amazon.com/dp/B0ABCDEF12",
  );
  expect(text).toBe(
    `a stovetop kettle
https://www.amazon.com/dp/B0ABCDEF12
read 2026-03-01, 142 reviews, 4.6 claimed

arrival timing: Nothing unusual.

Counted by Verdict on one page. No model scored it and nothing here is a judgement.
`,
  );
});
