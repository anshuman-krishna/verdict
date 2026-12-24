import { browser } from "wxt/browser";
import { analyzePage, type OrchestratorDeps } from "../contentScript/orchestrator";
import { createProgressiveMount, MOUNTED_SELECTOR, removeMountedElements } from "../contentScript/mount";
import { answerPanelRequest, isPanelRequest } from "../contentScript/panelMessages";
import { callIfSlower, FIRST_PAINT_BUDGET_MS } from "../contentScript/deadline";
import { browserUrlWatcher } from "../contentScript/navigation";
import { createSession } from "../contentScript/session";
import { ANALYSIS_RESULT_TYPE, type AnalysisResultMessage } from "../contentScript/internalMessages";
import { startingRules } from "../extract/bundledRules";
import { contentScriptMatches, localeForHost, siteForHost, subjectOf } from "../extract/sites";
import { translatorForBrowser } from "../i18n/locale";
import { forSubject } from "../i18n/translator";
import { CONTRIBUTION_ENDPOINT, REPUTATION_ENDPOINT } from "../deployment";
import { REPUTATION_SALT } from "../reputation/salt";
import { BUNDLED_MODEL, BUNDLED_MODEL_IDENTITY } from "../score/model";
import { priorsFor } from "../score/priors";
import {
  isAnalysisAllowed,
  queueContributionEdges,
  readChecksOfProduct,
  readRules,
  readSettings,
  recordWatchedCheckVia,
  reviewsCacheVia,
  saveHistoryEntry,
  unwatchListingVia,
  watchListingVia,
} from "../storage/viaBackground";

const CONTENT_SCRIPT_MATCHES = contentScriptMatches();

export default defineContentScript({
  matches: CONTENT_SCRIPT_MATCHES,
  runAt: "document_idle",
  async main() {
    // the host decides which storefront's rules apply, before anything is parsed
    const site = siteForHost(location.hostname);
    if (site === null) {
      return;
    }
    // turned off, or paused on this platform, means nothing is read and nothing is drawn
    if (!(await isAnalysisAllowed(site.id))) {
      return;
    }
    // everything stored lives in the extension, never in the storefront's own origin
    const rules = await readRules(site.id, startingRules(site.id));
    // the reader's own language where we have one, and the platform's as the last guess
    const translator = forSubject(
      translatorForBrowser(localeForHost(location.hostname)),
      subjectOf(site.id),
    );

    const deps: OrchestratorDeps = {
      rules,
      model: BUNDLED_MODEL,
      priors: priorsFor,
      provenance: {
        extensionVersion: browser.runtime.getManifest().version,
        modelTrainedAt: BUNDLED_MODEL_IDENTITY.trainedAt,
        modelDigest: BUNDLED_MODEL_IDENTITY.digest,
      },
      isHistoryEnabled: async () => (await readSettings()).historyEnabled,
      saveHistory: (entry) => saveHistoryEntry(entry),
      previousChecks: (productKey) => readChecksOfProduct(productKey),
      recordWatchedCheck: (productKey, reading) => recordWatchedCheckVia(productKey, reading),
      watchToggle: ({ watching, ...listing }) =>
        watching ? watchListingVia(listing) : unwatchListingVia(listing.productKey),
      reputation: REPUTATION_ENDPOINT === null ? undefined : {
        isEnabled: async () => (await readSettings()).reputationLookupEnabled,
        endpoint: REPUTATION_ENDPOINT,
        salt: REPUTATION_SALT,
      },
      graphContribution: CONTRIBUTION_ENDPOINT === null ? undefined : {
        isEnabled: async () => (await readSettings()).graphContributionEnabled,
        salt: REPUTATION_SALT,
        enqueue: async (edges) => {
          await queueContributionEdges(edges);
        },
      },
    };

    const checkOptions = { cache: reviewsCacheVia() };

    const session = createSession({
      createMount: () =>
        createProgressiveMount(document, deps, checkOptions, undefined, translator),
      // a panel describing the listing we just left is worse than no panel
      teardown: () => removeMountedElements(document),
      analyse: async (href, mount) => {
        let finish = (): void => {};
        const settled = new Promise<void>((resolve) => {
          finish = resolve;
        });
        try {
          return await analyzePage(document, href, deps, {
            // armed only for product pages
            onRecognised: () => callIfSlower(settled, FIRST_PAINT_BUDGET_MS, mount.waiting),
            onStage: (stage) => mount.show(stage.result, stage.pending),
          });
        } finally {
          finish();
        }
      },
      report: (outcome) => {
        const message: AnalysisResultMessage = { type: ANALYSIS_RESULT_TYPE, outcome };
        browser.runtime.sendMessage(message).catch(() => {
        });
      },
    });

    // the popup asks whether a closed panel can come back, and brings it back
    browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (sender.id !== browser.runtime.id || !isPanelRequest(message)) {
        return undefined;
      }
      sendResponse(answerPanelRequest(message, {
        hasReading: session.hasReading,
        isShowing: () => document.querySelector(MOUNTED_SELECTOR) !== null,
        reopen: session.reopen,
      }));
      return undefined;
    });

    // the first read needs no settling, document_idle already waited
    await session.visit(location.href, { settleMs: 0 });
    browserUrlWatcher((href) => void session.visit(href));
  },
});
