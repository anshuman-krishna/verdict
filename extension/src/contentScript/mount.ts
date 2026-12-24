import { browser } from "wxt/browser";
import { DEFAULT_MAX_PAGES, NO_REVIEWS_CACHE, type FetchProgress } from "../extract/fetchReviewPages";
import { canFetchReviewPages, reviewPageCap } from "../extract/sites";
import type { ProductSnapshot } from "../extract/types";
import { ENGLISH_TRANSLATOR, type Translator } from "../i18n/translator";
import { measurementsAsText } from "../score/measurementsText";
import { signalLabel } from "../score/reportText";
import { ISSUES_URL, STATUS_URL } from "../siteLinks";
import { rosetteInputFromReport } from "../ui/rosetteInputFromReport";
import {
  createNoticeElement,
  type NoticeLink,
  type NoticeState,
  type VerdictNoticeElement,
} from "../ui/notice";
import {
  createPanelElement,
  type FullReportDetail,
  type VerdictPanelElement,
  type WatchDetail,
} from "../ui/panel";
import { NOT_WATCHED, type WatchStatus } from "../storage/watchlist";
import { readingFromReport } from "../watchlist/reading";
import {
  checkMoreDeeply,
  type AnalysisResult,
  type CheckMoreDeeplyOptions,
  type OrchestratorDeps,
} from "./orchestrator";

// a page rule on every element reaches ours too, and beats what the shadow root says about it
const PINNED = [
  ["all", "initial"],
  ["position", "fixed"],
  ["bottom", "16px"],
  ["right", "16px"],
  ["z-index", "2147483647"],
] as const;

function pinToCorner(element: HTMLElement): void {
  for (const [property, value] of PINNED) {
    element.style.setProperty(property, value, "important");
  }
}

function defaultOpenTab(url: string): void {
  window.open(url, "_blank");
}

interface MountedPanel {
  element: VerdictPanelElement;
  // the same panel is redrawn as a reading settles, so what the reader opened stays open
  show: (result: AnalysisResult, pending: readonly string[]) => void;
}

function mountPanel(
  document: Document,
  deps: OrchestratorDeps,
  openTab: (url: string) => void,
  t: Translator,
  onClose: () => void = () => {},
): MountedPanel {
  const panel = createPanelElement(document);
  let shown: AnalysisResult | null = null;
  let shownPending: readonly string[] = [];
  // nothing saved is a state too, as long as saving is possible
  let watch = deps.watchToggle === undefined ? undefined : NOT_WATCHED;

  const draw = (): void => {
    const outcome = shown?.outcome;
    if (outcome?.status === "ok") {
      panel.render(outcome.report, rosetteInputFromReport(outcome.report), Date.now(), {
        pending: shownPending,
        previousChecks: shown?.previousChecks,
        backing: shown?.backing,
        watch,
        translator: t,
      });
    } else if (outcome?.status === "no-model") {
      panel.renderMeasurements(outcome.measurements, Date.now(), {
        backing: shown?.backing,
        translator: t,
      });
    }
  };

  panel.addEventListener("verdict:close", () => {
    panel.remove();
    onClose();
  });
  panel.addEventListener("verdict:watch", (event) => {
    const { watching } = (event as CustomEvent<WatchDetail>).detail;
    if (shown !== null) {
      void toggleWatch(shown, watching, deps).then((status) => {
        watch = status ?? watch;
        draw();
      }, () => {});
    }
  });
  panel.addEventListener("verdict:full-report", (event) => {
    const { serial } = (event as CustomEvent<FullReportDetail>).detail;
    const suffix = serial === "" ? "" : `#${encodeURIComponent(serial)}`;
    openTab(`${browser.runtime.getURL("/popup.html")}${suffix}`);
  });
  panel.addEventListener("verdict:copy", () => {
    if (shown?.outcome.status === "no-model" && shown.product !== null) {
      const { title, url } = shown.product;
      navigator.clipboard
        .writeText(measurementsAsText(shown.outcome.measurements, title, url))
        .then(() => panel.showCopied(true), () => panel.showCopied(false));
    }
  });
  pinToCorner(panel);
  document.body.appendChild(panel);

  return {
    element: panel,
    show: (result, pending) => {
      shown = result;
      shownPending = pending;
      watch = result.watch ?? watch;
      draw();
    },
  };
}

async function toggleWatch(
  { outcome, product, productKey, page }: AnalysisResult,
  watching: boolean,
  deps: OrchestratorDeps,
): Promise<WatchStatus | undefined> {
  if (outcome.status !== "ok" || product === null || productKey === undefined) {
    return undefined;
  }
  return deps.watchToggle?.({
    watching,
    productKey,
    site: page.site,
    title: product.title,
    thumbnailUrl: product.thumbnailUrl,
    reading: readingFromReport(outcome.report, outcome.featureVector),
  });
}

function createNotice(document: Document): VerdictNoticeElement {
  const notice = createNoticeElement(document);
  pinToCorner(notice);
  document.body.appendChild(notice);
  notice.addEventListener("verdict:close", () => notice.remove());
  return notice;
}

// a dead end always points somewhere, the status page where this build has one
function helpLink(t: Translator): NoticeLink {
  return STATUS_URL === null
    ? { label: t.text("notice.reportLink"), href: ISSUES_URL }
    : { label: t.text("notice.statusLink"), href: STATUS_URL };
}

export function unreadableState(t: Translator = ENGLISH_TRANSLATOR): NoticeState {
  return {
    message: t.text("notice.unreadable"),
    link: helpLink(t),
  };
}

export function missingSignalsState(
  missing: readonly string[],
  t: Translator = ENGLISH_TRANSLATOR,
): NoticeState {
  const named = missing.map((signal) => signalLabel(signal, t)).join(", ");
  return {
    message: t.text("notice.missingSignals", { signals: named }),
    link: helpLink(t),
  };
}

export function notEnoughReviewsMessage(
  reviewCount: number,
  t: Translator = ENGLISH_TRANSLATOR,
): string {
  return t.text("notice.notEnoughReviews", { reviews: t.count("count.reviews", reviewCount) });
}

// a platform whose reviews only ever arrive with the page has no deeper read to offer
export function pageOnlyMessage(
  result: AnalysisResult,
  t: Translator = ENGLISH_TRANSLATOR,
): string {
  return t.text("notice.pageOnly", {
    reviews: t.count("count.reviews", result.reviews.length),
  });
}

// better to say there is nothing more than offer a button that reads nothing
export function everyPageReadMessage(
  result: AnalysisResult,
  t: Translator = ENGLISH_TRANSLATOR,
): string {
  const pagesRead = result.fetch?.pagesFetched ?? 0;
  const reach = result.fetch?.stoppedBecause === "complete"
    ? t.text("notice.reachOwnCeiling")
    : t.text("notice.reachEveryPage");
  return t.text("notice.everyPageRead", {
    reviews: t.count("count.reviews", result.reviews.length),
    pages: t.count("count.pages", pagesRead),
    reach,
  });
}

// five pages on the first ask, the storefront's own ceiling on the second
export function nextReadDepth(
  result: AnalysisResult,
  checkOptions: CheckMoreDeeplyOptions,
): number | null {
  if (!canFetchReviewPages(result.page.site)) {
    return null;
  }
  const cap = Math.max(reviewPageCap(result.page.site), DEFAULT_MAX_PAGES);
  const read = result.fetch;
  if (read === undefined) {
    return Math.min(checkOptions.maxPages ?? DEFAULT_MAX_PAGES, cap);
  }
  // a run that ran out of pages has nothing deeper to reach for
  if (read.stoppedBecause === "exhausted" || read.stoppedBecause === "repeated") {
    return null;
  }
  // a storefront that stopped answering is worth asking again, at the same depth
  if (read.stoppedBecause === "failed") {
    return read.maxPages;
  }
  return read.maxPages >= cap ? null : cap;
}

function mountPlainNotice(document: Document, state: NoticeState, t: Translator): VerdictNoticeElement {
  const notice = createNotice(document);
  notice.render(state, t);
  return notice;
}

function mountNotEnoughDataNotice(
  document: Document,
  result: AnalysisResult,
  product: ProductSnapshot,
  deps: OrchestratorDeps,
  checkOptions: CheckMoreDeeplyOptions,
  openTab: (url: string) => void,
  t: Translator,
): VerdictNoticeElement {
  const maxPages = nextReadDepth(result, checkOptions);
  if (maxPages === null) {
    const message = canFetchReviewPages(result.page.site)
      ? everyPageReadMessage(result, t)
      : pageOnlyMessage(result, t);
    return mountPlainNotice(document, { message }, t);
  }

  const notice = createNotice(document);
  const message = notEnoughReviewsMessage(result.reviews.length, t);
  const label = t.text("notice.checkMoreDeeply");
  const pendingLabel = t.text("notice.checkingMoreDeeply");

  const renderIdle = (): void => {
    notice.render({
      message,
      action: { label, pendingLabel, onClick: () => void runCheck() },
    }, t);
  };

  const runCheck = async (): Promise<void> => {
    notice.render({
      message,
      busy: true,
      action: { label, pendingLabel, onClick: () => {} },
      progress: startingProgressLine(maxPages, t),
    }, t);
    try {
      const next = await checkMoreDeeply(result.page, product, result.reviews, deps, {
        ...checkOptions,
        maxPages,
        onProgress: (progress) => notice.updateProgress(progressLine(progress, t)),
        // gone from the page means the reader navigated away or closed it
        stillWanted: () => notice.isConnected,
      });
      if (!notice.isConnected) {
        return;
      }
      notice.remove();
      mountResult(document, next, deps, { ...checkOptions, maxPages }, openTab, t);
    } catch {
      renderIdle();
    }
  };

  renderIdle();
  return notice;
}

export function startingProgressLine(
  maxPages: number,
  t: Translator = ENGLISH_TRANSLATOR,
): string {
  return t.count("notice.readingUpTo", maxPages);
}

export function progressLine(
  progress: FetchProgress,
  t: Translator = ENGLISH_TRANSLATOR,
): string {
  return t.text("notice.progress", {
    read: progress.pagesFetched,
    total: progress.maxPages,
    reviews: t.count("count.reviews", progress.reviewCount),
  });
}

export function mountResult(
  document: Document,
  result: AnalysisResult,
  deps: OrchestratorDeps,
  checkOptions: CheckMoreDeeplyOptions = { cache: NO_REVIEWS_CACHE },
  openTab: (url: string) => void = defaultOpenTab,
  t: Translator = ENGLISH_TRANSLATOR,
): HTMLElement | null {
  const outcome = result.outcome;
  if (outcome.status === "ok" || outcome.status === "no-model") {
    const panel = mountPanel(document, deps, openTab, t);
    panel.show(result, []);
    return panel.element;
  }
  if (outcome.status === "unreadable") {
    return mountPlainNotice(document, unreadableState(t), t);
  }
  if (outcome.status === "missing-features") {
    return mountPlainNotice(document, missingSignalsState(outcome.missing, t), t);
  }
  if (result.product !== null) {
    return mountNotEnoughDataNotice(document, result, result.product, deps, checkOptions, openTab, t);
  }
  return null;
}

// our own tag names, so this cannot miss one and cannot touch anything of the page's
export const MOUNTED_SELECTOR = "verdict-panel, verdict-notice";

export function removeMountedElements(document: Document): void {
  for (const element of document.querySelectorAll(MOUNTED_SELECTOR)) {
    element.remove();
  }
}

export interface ProgressiveMount {
  waiting: () => void;
  show: (result: AnalysisResult, pending: readonly string[]) => void;
  settle: () => void;
}

export function createProgressiveMount(
  document: Document,
  deps: OrchestratorDeps,
  checkOptions: CheckMoreDeeplyOptions = { cache: NO_REVIEWS_CACHE },
  openTab: (url: string) => void = defaultOpenTab,
  t: Translator = ENGLISH_TRANSLATOR,
): ProgressiveMount {
  let panel: MountedPanel | null = null;
  let waitingNotice: VerdictNoticeElement | null = null;
  // settling replays the last stage, so a result notice is replaced, never stacked
  let resultNotice: HTMLElement | null = null;
  let dismissed = false;
  let shown: AnalysisResult | null = null;

  const clearWaiting = (): void => {
    waitingNotice?.remove();
    waitingNotice = null;
  };

  const mounted: ProgressiveMount = {
    waiting: () => {
      if (dismissed || panel !== null || waitingNotice !== null) {
        return;
      }
      const notice = createNoticeElement(document);
      pinToCorner(notice);
      document.body.appendChild(notice);
      notice.addEventListener("verdict:close", () => {
        dismissed = true;
        clearWaiting();
      });
      notice.render({ message: t.text("notice.reading"), busy: true }, t);
      waitingNotice = notice;
    },

    settle: () => {
      if (shown !== null) {
        mounted.show(shown, []);
      }
      clearWaiting();
    },

    show: (result, pending) => {
      // a closed panel stays closed, and so does a notice the reader closed or a deeper read replaced
      if (dismissed || (resultNotice !== null && !resultNotice.isConnected)) {
        return;
      }
      shown = result;
      if (result.outcome.status === "ok" || result.outcome.status === "no-model") {
        clearWaiting();
        resultNotice?.remove();
        resultNotice = null;
        panel ??= mountPanel(document, deps, openTab, t, () => {
          dismissed = true;
          panel = null;
        });
        panel.show(result, pending);
        return;
      }
      if (pending.length > 0) {
        return;
      }
      clearWaiting();
      resultNotice?.remove();
      resultNotice = mountResult(document, result, deps, checkOptions, openTab, t);
    },
  };
  return mounted;
}
