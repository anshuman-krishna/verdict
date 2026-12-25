// happy-dom has no isolated worlds, so what only a real browser does is checked here
export const STOREFRONT_URL = "https://www.amazon.com/dp/B0SMOKETST";
// the origin `just browser-smoke` builds with, reserved so nothing real answers to it
export const SITE_URL = "https://verdict.example/";
export const EXTENSION_PAGES = ["popup.html", "options.html"];

const DAY_MS = 24 * 60 * 60 * 1000;

// synthetic schema.org markup, enough for the content script to reach a verdict, not a fixture
export function storefrontPage(reviewCount = 45) {
  const reviews = Array.from({ length: reviewCount }, (_, index) => ({
    "@type": "Review",
    author: { "@type": "Person", name: `reviewer ${index}` },
    datePublished: new Date(Date.UTC(2026, 0, 1) + index * 3 * DAY_MS).toISOString().slice(0, 10),
    reviewRating: { "@type": "Rating", ratingValue: String((index % 5) + 1), bestRating: "5" },
    reviewBody: `review number ${index} of a kettle`,
  }));
  const product = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: "smoke test kettle",
    aggregateRating: { "@type": "AggregateRating", ratingValue: "4.0", reviewCount: String(reviewCount) },
    review: reviews,
  };
  return `<!doctype html><html lang="en"><head><title>smoke test kettle</title>`
    + `<script type="application/ld+json">${JSON.stringify(product)}</script></head>`
    + `<body><h1>smoke test kettle</h1></body></html>`;
}

export const SITE_PAGE = `<!doctype html><html lang="en"><head><title>verdict</title></head><body></body></html>`;

export function storefrontProblems({ errors, mounted }) {
  const problems = errors.map((error) => `the storefront content script threw: ${error}`);
  if (mounted.length !== 1) {
    problems.push(
      `a product page should carry exactly one panel or notice, it carried ${mounted.length}`
        + (mounted.length > 0 ? ` (${mounted.join(", ")})` : ""),
    );
  }
  return problems;
}

// rules a storefront is free to write for its own page, every one of which matches our element too
export const INTRUSIVE_CSS = `
  * { letter-spacing: 3px; text-transform: uppercase; font-style: italic; line-height: 3; text-align: center; visibility: hidden; --ink: red; }
  body > * { margin: 40px !important; padding: 30px; max-width: 200px; opacity: 0.4; }
`;

export function restyleProblems({ before, after }) {
  return before === after ? [] : ["the storefront's own stylesheet or reading direction changed how ours looks"];
}

export function siteProblems({ errors, relay }) {
  const problems = errors.map((error) => `the presence content script threw: ${error}`);
  if (relay !== "true") {
    problems.push("the website never got the relay, so it cannot reach the extension");
  }
  return problems;
}

export function extensionPageProblems(page, { errors, lang, mainCount, headingCount }) {
  const problems = errors.map((error) => `${page} threw: ${error}`);
  if (!lang) {
    problems.push(`${page} declares no language`);
  }
  if (mainCount !== 1) {
    problems.push(`${page} has ${mainCount} main landmarks, it needs one`);
  }
  if (headingCount !== 1) {
    problems.push(`${page} has ${headingCount} top level headings, it needs one`);
  }
  return problems;
}

// a saved check with a sentence behind every row, since a build without a model never saves one
export function savedCheck(now) {
  const row = (signal, strength, detail) => ({ signal, strength, detail, value: 0.25 });
  return {
    timestamp: now,
    title: "smoke test kettle",
    thumbnailUrl: null,
    productKey: "smoke",
    report: {
      serial: "7F2A-0091",
      band: "mixed",
      probability: 0.25,
      claimedRating: 4.5,
      adjustedRating: 3.9,
      totalReviewCount: 56,
      excludedReviewCount: 14,
      estimatedInorganicShare: 0.25,
      confidence: { low: 0.19, high: 0.34 },
      evidence: [
        row("rating shape", "none", "No star ratings to compare against an expected shape."),
        row("arrival timing", "strong", "1 unusual arrival burst, covering about 25 percent of reviews."),
        row("verification pattern", "strong", "Unverified reviews are about 3.3x as common."),
        row("duplicate text", "moderate", "1 cluster of near duplicate text, about 25 percent of reviews with text."),
        row("different product", "weak", "23 of the 56 reviews share no word with the title."),
      ],
      unavailableSignals: [],
      absentSignals: [],
      generatedAt: now,
    },
  };
}

export function savedReportProblems({ errors, rows, cut }) {
  const problems = errors.map((error) => `a saved report in the popup threw: ${error}`);
  if (rows === 0) {
    problems.push("the popup did not open a saved report with rows to press");
  }
  for (const signal of cut) {
    problems.push(`in a saved report, what ${signal} opens is cut off by a box around it`);
  }
  return problems;
}

export function reopenProblems({ status, reopened, mountedAfter }) {
  const problems = [];
  if (status?.hidden !== true) {
    problems.push("after the reader closed it, the tab did not say a reading was hidden");
  }
  if (reopened?.reopened !== true) {
    problems.push("the tab did not bring the closed panel back when asked");
  }
  if (mountedAfter !== 1) {
    problems.push(`bringing the panel back left ${mountedAfter} panels or notices, it should leave one`);
  }
  return problems;
}
