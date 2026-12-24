import type { Translator } from "../i18n/translator";
import type { Backing, Excerpt } from "../score/backing";
import type { EvidenceRow } from "../score/report";
import { evidenceDetail, signalLabel } from "../score/reportText";
import { escapeHtml } from "./escape";

// everything drawn here can be somebody else's words: a reviewer's, a seller's, or an older
// build's. all of it is escaped where it lands

function excerptMarkup(excerpt: Excerpt, t: Translator): string {
  const rating = excerpt.rating === null
    ? t.text("backing.noRating")
    : t.count("backing.ratings.stars", excerpt.rating);
  const date = excerpt.date === null ? t.text("backing.noDate") : t.day(excerpt.date);
  const words = excerpt.text === null
    ? `<p class="absent">${escapeHtml(t.text("backing.noText"))}</p>`
    // a review keeps whatever language and direction it was written in
    : `<blockquote dir="auto">${escapeHtml(excerpt.text)}</blockquote>`;
  return `<li>${words}<p class="source">${escapeHtml(`${rating}, ${date}`)}</p></li>`;
}

function excerptsMarkup(excerpts: readonly Excerpt[], t: Translator): string {
  return excerpts.length === 0
    ? ""
    : `<ul class="excerpts">${excerpts.map((entry) => excerptMarkup(entry, t)).join("")}</ul>`;
}

function percentWidth(share: number): string {
  return `${(Math.min(1, Math.max(0, share)) * 100).toFixed(1)}%`;
}

function ratingsMarkup(ratings: NonNullable<Backing["ratings"]>, t: Translator): string {
  const rows = ratings.observed
    .map((share, index) => {
      const mark = ratings.expected?.[index];
      return `
        <div class="stars-row">
          <dt>${escapeHtml(t.count("backing.ratings.stars", index + 1))}</dt>
          <dd class="track" aria-hidden="true">
            <span class="fill" style="width: ${percentWidth(share)}"></span>
            ${mark === undefined ? "" : `<span class="mark" style="left: ${percentWidth(mark)}"></span>`}
          </dd>
          <dd class="share">${t.text("measured.share", { percent: Math.round(share * 100) })}</dd>
        </div>`;
    })
    .reverse()
    .join("");
  return `<dl class="stars">${rows}</dl>${
    ratings.expected === null ? "" : `<p>${t.text("backing.ratings.expected")}</p>`
  }`;
}

const CHART_HEIGHT = 32;
const BAR_PITCH = 6;

function arrivalsMarkup(arrivals: NonNullable<Backing["arrivals"]>, t: Translator): string {
  const from = t.day(arrivals.from);
  const to = t.day(arrivals.to);
  const tallest = Math.max(...arrivals.bars.map((bar) => bar.count), 1);
  const bars = arrivals.bars
    .map((bar, index) => {
      if (bar.count === 0) {
        return "";
      }
      const height = Math.max(1, (bar.count / tallest) * CHART_HEIGHT);
      return `<rect class="${bar.burst ? "burst" : "quiet"}" x="${index * BAR_PITCH}" y="${
        (CHART_HEIGHT - height).toFixed(1)
      }" width="${BAR_PITCH - 1}" height="${height.toFixed(1)}" />`;
    })
    .join("");
  const bursts = arrivals.bursts
    .map((burst) => {
      const reviews = t.count("count.reviews", burst.count);
      return `<li>${
        escapeHtml(
          burst.from === burst.to
            ? t.text("backing.arrivals.day", { day: t.day(burst.from), reviews })
            : t.text("backing.arrivals.days", { from: t.day(burst.from), to: t.day(burst.to), reviews }),
        )
      }</li>`;
    })
    .join("");
  return `
    <svg
      class="arrivals"
      viewBox="0 0 ${arrivals.bars.length * BAR_PITCH} ${CHART_HEIGHT}"
      preserveAspectRatio="none"
      role="img"
      aria-label="${escapeHtml(t.count("backing.arrivals.alt", arrivals.daysPerBar, { from, to }))}"
    >${bars}</svg>
    <p class="span"><span>${escapeHtml(from)}</span><span>${escapeHtml(to)}</span></p>
    ${bursts === "" ? "" : `<ul class="bursts">${bursts}</ul>`}`;
}

function verificationMarkup(found: NonNullable<Backing["verification"]>, t: Translator): string {
  return `
    <p>${t.text("backing.verification.inBursts", { ...found.inBursts })}</p>
    <p>${t.text("backing.verification.everywhere", { ...found.everywhere })}</p>
    ${excerptsMarkup(found.excerpts, t)}`;
}

function backingMarkup(signal: string, backing: Backing | undefined, t: Translator): string {
  if (backing === undefined) {
    return "";
  }
  switch (signal) {
    case "rating shape":
      return backing.ratings === null ? "" : ratingsMarkup(backing.ratings, t);
    case "arrival timing":
      return backing.arrivals === null ? "" : arrivalsMarkup(backing.arrivals, t);
    case "verification pattern":
      return backing.verification === null ? "" : verificationMarkup(backing.verification, t);
    case "duplicate text":
      return backing.duplicates
        .map((cluster) =>
          `<p>${t.text("backing.duplicates", { count: cluster.size })}</p>${
            excerptsMarkup(cluster.excerpts, t)
          }`
        )
        .join("");
    case "different product": {
      const { excerpts, run } = backing.unnamed;
      const heading = run === null
        ? t.text("backing.unnamed")
        : t.text("backing.unnamed.run", {
          count: run.count,
          from: t.day(run.from),
          to: t.day(run.to),
        });
      return excerpts.length === 0 ? "" : `<p>${heading}</p>${excerptsMarkup(excerpts, t)}`;
    }
    default:
      // the reviewer network names no accounts, here or anywhere
      return "";
  }
}

export function evidenceRegister(
  rows: readonly EvidenceRow[],
  // the word or number a row shows while closed
  summarise: (row: EvidenceRow) => string,
  backing: Backing | undefined,
  t: Translator,
): string {
  return `
    <div class="register" role="list">
      ${
    rows
      .map((row, index) => `
        <div class="row" role="listitem">
          <button
            type="button"
            class="row-toggle"
            data-signal="${escapeHtml(row.signal)}"
            aria-expanded="false"
            aria-controls="evidence-detail-${index}"
          >
            <span class="signal">${escapeHtml(signalLabel(row.signal, t))}</span>
            <span class="strength">${escapeHtml(summarise(row))}</span>
          </button>
          <div class="detail" id="evidence-detail-${index}" hidden>
            <p class="sentence">${escapeHtml(evidenceDetail(row, t))}</p>
            ${backingMarkup(row.signal, backing, t)}
          </div>
        </div>`)
      .join("")
  }
    </div>`;
}

export function wireEvidenceRegister(root: ShadowRoot): void {
  for (const toggle of root.querySelectorAll<HTMLButtonElement>(".row-toggle")) {
    toggle.addEventListener("click", () =>
      setExpanded(root, toggle, toggle.getAttribute("aria-expanded") !== "true"));
  }
}

export function setExpanded(root: ShadowRoot, toggle: HTMLButtonElement, expanded: boolean): void {
  toggle.setAttribute("aria-expanded", String(expanded));
  const detail = root.getElementById(toggle.getAttribute("aria-controls") ?? "");
  if (detail !== null) {
    detail.hidden = !expanded;
  }
}
