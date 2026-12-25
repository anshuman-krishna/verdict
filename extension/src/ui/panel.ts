import type { MessageId } from "../i18n/messages";
import { ENGLISH_TRANSLATOR, type Translator } from "../i18n/translator";
import type { Backing } from "../score/backing";
import type { EvidenceRow, Measurements, Report } from "../score/report";
import { bandLabel, signalLabels, strengthLabel } from "../score/reportText";
import type { PreviousCheck } from "../storage/history";
import type { WatchStatus } from "../storage/watchlist";
import { changeLines } from "../watchlist/text";
import { escapeHtml } from "./escape";
import { evidenceRegister, setExpanded, wireEvidenceRegister } from "./evidenceRegister";
import PANEL_CSS from "./panel.css?raw";
import { rosetteParams, rosettePath, type RosetteInput } from "./rosette";
import DESIGN_TOKENS_CSS from "./tokens.css?raw";

const shadowRoots = new WeakMap<HTMLElement, ShadowRoot>();

export function getPanelShadowRootForTesting(panel: VerdictPanelElement): ShadowRoot {
  const root = shadowRoots.get(panel);
  if (root === undefined) {
    throw new Error("panel has not been constructed");
  }
  return root;
}

const ROSETTE_DRAW_MS = 700;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia !== undefined
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;
}

function relativeCheckedTime(generatedAt: number, now: number, t: Translator): string {
  const elapsedMs = now - generatedAt;
  if (elapsedMs < 60_000) {
    return t.text("panel.checkedJustNow");
  }
  const minutes = Math.round(elapsedMs / 60_000);
  if (minutes < 60) {
    return t.count("panel.checkedMinutes", minutes);
  }
  const hours = Math.round(minutes / 60);
  return hours < 48
    ? t.count("panel.checkedHours", hours)
    : t.count("panel.checkedDays", Math.floor(hours / 24));
}

function joinSignals(signals: readonly string[], t: Translator): string {
  return t.join(signalLabels(signals, t));
}

function confidenceLine(report: Report, t: Translator = ENGLISH_TRANSLATOR): string {
  const low = Math.round(report.confidence.low * 100);
  const high = Math.round(report.confidence.high * 100);
  const estimate = low === high
    ? t.text("confidence.point", { percent: low })
    : t.text("confidence.range", { low, high });
  const lines = [estimate];
  if (report.absentSignals.length > 0) {
    lines.push(t.text("confidence.absent", { signals: joinSignals(report.absentSignals, t) }));
  }
  if (report.unavailableSignals.length > 0) {
    lines.push(
      t.text("confidence.unavailable", { signals: joinSignals(report.unavailableSignals, t) }),
    );
  }
  return lines.join(" ");
}

export interface FullReportDetail {
  serial: string;
}

const MS_PER_DAY = 86_400_000;

function daysAgo(then: number, now: number, t: Translator): string {
  const days = Math.floor((now - then) / MS_PER_DAY);
  if (days < 1) {
    return t.text("when.earlierToday");
  }
  if (days === 1) {
    return t.text("when.yesterday");
  }
  if (days < 30) {
    return t.count("when.days", days);
  }
  return t.count("when.months", Math.round(days / 30));
}

// what changed since last time is the thing worth a sentence, not the count of visits
export function previouslyLine(
  report: Report,
  previous: PreviousCheck | undefined,
  now: number,
  t: Translator = ENGLISH_TRANSLATOR,
): string | null {
  if (previous === undefined) {
    return null;
  }
  const when = daysAgo(previous.timestamp, now, t);
  if (previous.band === null) {
    return t.text("previously.unknown", { when });
  }
  const band = bandLabel(previous.band, t);
  return previous.band === report.band
    ? t.text("previously.same", { when, band })
    : t.text("previously.changed", { when, band });
}

export interface WatchDetail {
  // the state the reader asked for, not the one it was in
  watching: boolean;
}

// what has moved since the reader saved it, which is the whole point of saving it
export function watchLines(
  status: WatchStatus | undefined,
  now: number,
  t: Translator = ENGLISH_TRANSLATOR,
): string[] {
  if (status === undefined || !status.watching || status.entry === null) {
    return [];
  }
  const when = daysAgo(status.entry.savedAt, now, t);
  if (status.changes.length === 0) {
    return [t.text("watch.nothing", { when })];
  }
  return [t.text("watch.since", { when }), ...changeLines(status.changes, t)];
}

export interface PanelRenderOptions {
  pending?: readonly string[];
  now?: number;
  previousChecks?: readonly PreviousCheck[];
  watch?: WatchStatus;
  translator?: Translator;
  // the reviews behind each row, where the page they came from is still open
  backing?: Backing;
}

function pendingLine(
  pending: readonly string[],
  t: Translator = ENGLISH_TRANSLATOR,
): string {
  return t.text("pending.line", { signals: joinSignals(pending, t) });
}

// what a reader was doing in the panel, so a staged re-render does not throw it away
interface PanelInteraction {
  expanded: Set<string>;
  focused: string | null;
}

const PANEL_CONTROLS = ["close", "watch-toggle", "full-report", "copy"];

function controlKey(element: Element): string | null {
  if (element.classList.contains("row-toggle")) {
    return `row:${element.getAttribute("data-signal") ?? ""}`;
  }
  return PANEL_CONTROLS.find((name) => element.classList.contains(name)) ?? null;
}

function rememberInteraction(root: ShadowRoot): PanelInteraction {
  const expanded = new Set<string>();
  for (const toggle of root.querySelectorAll(".row-toggle[aria-expanded=\"true\"]")) {
    const key = controlKey(toggle);
    if (key !== null) {
      expanded.add(key);
    }
  }
  const active = root.activeElement;
  return { expanded, focused: active === null ? null : controlKey(active) ?? "close" };
}

function restoreInteraction(root: ShadowRoot, interaction: PanelInteraction): void {
  for (const toggle of root.querySelectorAll<HTMLButtonElement>(".row-toggle")) {
    const key = controlKey(toggle);
    if (key !== null && interaction.expanded.has(key)) {
      setExpanded(root, toggle, true);
    }
  }
  if (interaction.focused === null) {
    return;
  }
  const controls = Array.from(root.querySelectorAll<HTMLElement>("button"));
  // a control the new report no longer has hands focus to close, never back to the page
  const target = controls.find((control) => controlKey(control) === interaction.focused) ??
    root.querySelector<HTMLElement>("button.close");
  target?.focus();
}

// the number itself where nothing has calibrated a word for it
// a bare 66% next to "different product" reads as an accusation, so each one says what it counts
const COUNTED: Record<string, MessageId> = {
  "rating shape": "measured.ratingShape",
  "arrival timing": "measured.arrivalTiming",
  "duplicate text": "measured.duplicateText",
  "different product": "measured.differentProduct",
  "reviewer network": "measured.reviewerNetwork",
};

export function measuredLabel(row: EvidenceRow, t: Translator = ENGLISH_TRANSLATOR): string {
  if (row.value === null) {
    return t.text("measured.none");
  }
  return row.signal === "verification pattern"
    ? t.text("measured.verification", { lift: t.decimal(row.value, 1) })
    : t.text(COUNTED[row.signal] ?? "measured.share", { percent: Math.round(row.value * 100) });
}

const PANEL_TAG = "verdict-panel";

export type VerdictPanelElement =
  & HTMLElement
  & Pick<PanelController, "render" | "renderMeasurements" | "showCopied" | "openRows">;

// a content script has no custom element registry, so the host is a plain element
export function createPanelElement(document: Document): VerdictPanelElement {
  const host = document.createElement(PANEL_TAG);
  const controller = new PanelController(host);
  return Object.assign(host, {
    render: controller.render.bind(controller),
    renderMeasurements: controller.renderMeasurements.bind(controller),
    showCopied: controller.showCopied.bind(controller),
    openRows: controller.openRows.bind(controller),
  });
}

class PanelController {
  private readonly root: ShadowRoot;
  private translator = ENGLISH_TRANSLATOR;

  constructor(private readonly host: HTMLElement) {
    this.root = host.attachShadow({ mode: "closed" });
    shadowRoots.set(host, this.root);
    host.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        this.announce("verdict:close");
      }
    });
  }

  render(
    report: Report,
    rosetteInput: RosetteInput,
    now: number = Date.now(),
    options: PanelRenderOptions = {},
  ): void {
    const t = options.translator ?? ENGLISH_TRANSLATOR;
    const pending = options.pending ?? [];
    const previously = previouslyLine(report, options.previousChecks?.[0], now, t);
    const watching = options.watch?.watching === true;
    const watch = watchLines(options.watch, now, t);
    // without a status there is no watchlist behind the button
    const watchButton = options.watch === undefined
      ? ""
      : `<button type="button" class="watch-toggle" aria-pressed="${watching}">${
        t.text(watching ? "watch.remove" : "watch.add")
      }</button>`;

    const params = rosetteParams(rosetteInput);
    const band = bandLabel(report.band, t);
    const kept = report.totalReviewCount - report.excludedReviewCount;
    const reducedMotion = prefersReducedMotion();
    const { low, high } = report.confidence;

    this.draw(
      `
        <div class="headline">
          <svg class="rosette" viewBox="-50 -50 100 100" role="img" aria-labelledby="rosette-alt">
            <title id="rosette-alt">${t.text("panel.rosetteAlt", {
        band,
        percent: Math.round(report.estimatedInorganicShare * 100),
      })}</title>
            <path
              d="${rosettePath(params, 44)}"
              fill="none"
              stroke="${params.strokeColor}"
              stroke-width="1.5"
              class="rosette-path${reducedMotion ? " no-motion" : ""}"
            />
          </svg>
          <dl class="figures">
            <div>
              <dd class="adjusted">${t.decimal(report.adjustedRating, 1)}</dd>
              <dt>${t.text("panel.adjusted")}</dt>
            </div>
            <div>
              <dd class="claimed">${t.decimal(report.claimedRating, 1)}</dd>
              <dt>${t.text("panel.claimed")}</dt>
            </div>
          </dl>
        </div>

        <p class="summary">${t.text("panel.summary", {
        band,
        excluded: report.excludedReviewCount,
        total: report.totalReviewCount,
      })}</p>

        <div class="specimen-strip" role="img" aria-label="${t.text("panel.stripAlt", {
        kept,
        excluded: report.excludedReviewCount,
      })}">
          <div class="kept" style="flex-grow: ${kept}"></div>
          <div class="excluded" style="flex-grow: ${report.excludedReviewCount}"></div>
        </div>
        <div class="specimen-labels">
          <span>${t.count("panel.kept", kept)}</span>
          <span>${t.count("panel.excluded", report.excludedReviewCount)}</span>
        </div>

        <div class="interval" role="img" aria-label="${escapeHtml(confidenceLine(report, t))}">
          <div
            class="interval-span"
            style="margin-left: ${(low * 100).toFixed(2)}%; width: ${Math.max(high - low, 0.005) * 100}%"
          ></div>
        </div>
        <p class="interval-note">${escapeHtml(confidenceLine(report, t))}</p>
        ${previously === null ? "" : `<p class="previously">${escapeHtml(previously)}</p>`}
        ${
        watch.length === 0
          ? ""
          : `<div class="watch">${watch.map((line) => `<p>${escapeHtml(line)}</p>`).join("")}</div>`
      }
        ${
        pending.length === 0
          ? ""
          : `<p class="pending" role="status">${escapeHtml(pendingLine(pending, t))}</p>`
      }

        <section class="evidence">
          <h2>${t.text("panel.evidence")}</h2>
          ${evidenceRegister(report.evidence, (row) => strengthLabel(row.strength, t), options.backing, t)}
        </section>`,
      `
        <span class="checked">${relativeCheckedTime(report.generatedAt, now, t)}</span>
        ${watchButton}
        <button type="button" class="full-report">${t.text("panel.fullReport")}</button>`,
      t,
    );

    this.onClick(".watch-toggle", () =>
      this.announce<WatchDetail>("verdict:watch", { watching: !watching }));
    // the serial names which stored report to open, so the button lands on this one
    this.onClick(".full-report", () =>
      this.announce<FullReportDetail>("verdict:full-report", { serial: report.serial }));
    if (!reducedMotion) {
      this.animateDraw();
    }
  }

  renderMeasurements(
    measured: Measurements,
    now: number = Date.now(),
    options: Pick<PanelRenderOptions, "translator" | "backing"> = {},
  ): void {
    const t = options.translator ?? ENGLISH_TRANSLATOR;
    this.draw(
      `
        <div class="measured">
          <h2>${t.text("measured.heading")}</h2>
          <p class="summary">${t.text("measured.summary", {
        reviews: t.count("count.reviews", measured.reviewCount),
        rating: t.decimal(measured.claimedRating, 1),
      })}</p>
          <p class="why">${t.text("measured.why")}</p>
        </div>
        <section class="evidence">
          ${evidenceRegister(measured.evidence, (row) => measuredLabel(row, t), options.backing, t)}
        </section>`,
      `
        <span class="checked">${relativeCheckedTime(measured.generatedAt, now, t)}</span>
        <button type="button" class="copy" aria-live="polite">${t.text("measured.copy")}</button>`,
      t,
    );
    this.onClick(".copy", () => this.announce("verdict:copy"));
  }

  showCopied(succeeded: boolean): void {
    const button = this.root.querySelector(".copy");
    if (button !== null) {
      button.textContent = this.translator.text(
        succeeded ? "measured.copied" : "measured.copyFailed",
      );
    }
  }

  // by signal, from the top
  openRows(): string[] {
    return [...this.root.querySelectorAll<HTMLElement>(".row-toggle[aria-expanded=\"true\"]")]
      .flatMap(({ dataset }) => dataset.signal ?? []);
  }

  private draw(body: string, footer: string, t: Translator): void {
    this.translator = t;
    const interaction = rememberInteraction(this.root);
    this.root.innerHTML = `
      <style>${DESIGN_TOKENS_CSS}${PANEL_CSS}</style>
      <div class="panel" role="region" lang="${escapeHtml(t.language)}" dir="ltr" aria-label="${
      t.text("panel.regionLabel")
    }">
        <header>
          <span class="wordmark">verdict</span>
          <button type="button" class="close" aria-label="${t.text("panel.close")}">&times;</button>
        </header>
        <div class="body">${body}</div>
        <footer>${footer}</footer>
      </div>`;
    this.onClick(".close", () => this.announce("verdict:close"));
    wireEvidenceRegister(this.root);
    restoreInteraction(this.root, interaction);
  }

  private onClick(selector: string, listener: () => void): void {
    this.root.querySelector(selector)?.addEventListener("click", listener);
  }

  private announce<Detail>(name: string, detail?: Detail): void {
    this.host.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true, detail }));
  }

  private animateDraw(): void {
    const path = this.root.querySelector<SVGPathElement>(".rosette-path");
    if (path === null || typeof path.getTotalLength !== "function") {
      return;
    }
    const length = path.getTotalLength();
    path.style.strokeDasharray = `${length}`;
    path.style.strokeDashoffset = `${length}`;
    path.style.transition = `stroke-dashoffset ${ROSETTE_DRAW_MS}ms ease-out`;
    requestAnimationFrame(() => {
      path.style.strokeDashoffset = "0";
    });
  }
}
